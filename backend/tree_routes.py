"""心愿圣诞树。只有短码和挂件外观可分享，拆信时再检查权限、时间、答案。"""
import base64
from collections import OrderedDict
import hashlib
from io import BytesIO
from math import sqrt
import os
from pathlib import Path
import re
import secrets
import threading
import time

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import ValidationError
from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.auth import get_current_user
from backend.models import (
    UserModel, WishItemModel, WishItemWithdrawalModel, WishTreeMembersOnlyModel,
    WishTreeModel, WishTreePreferencesModel, begin_serialized_write, get_db,
)
from backend.schemas import (
    HttpResponseSchema, ItemPosition, MAX_TREE_IMAGE_BYTES, MAX_TREE_ITEMS,
    TreeCreateInput, TreeItemInput, TreeOpenInput, TreeSettings, TreeWithdrawInput,
)


ROOT = "/api/v1/trees"
PAGE = Path(__file__).resolve().parents[1] / "frontend" / "games" / "tree" / "index.html"
CODE = re.compile(r"[a-zA-Z0-9_-]{12}")
MAX_TREES_PER_OWNER = 24
MAX_IMAGE_SIDE = 384
BLOG_OWNER_USERNAME = os.getenv("BLOG_OWNER_USERNAME", "").strip()
TREE_OPTIONS = {"primary", "featured", "members_only"}
NO_STORE = {"Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer"}
_buckets = OrderedDict()
_bucket_lock = threading.Lock()
# 只允许两个请求同时进行缩略图解码或答案计算，以免占满小型实例。
_work_slots = threading.BoundedSemaphore(2)


def _now():
    return time.time_ns() // 1_000_000


def _limit(request: Request, action: str, per_minute: int, scope=""):
    # 每个进程只保留固定数量的短期计数。以接入层给出的客户端地址为准。
    key = (request.client.host if request.client else "", action, scope)
    now = time.monotonic()
    with _bucket_lock:
        start, count = _buckets.get(key, (now, 0))
        if now - start >= 60:
            start, count = now, 0
        if count >= per_minute:
            raise HTTPException(429, "操作太频繁了，请稍后再试。", headers={"Retry-After": "60"})
        _buckets[key] = (start, count + 1)
        _buckets.move_to_end(key)
        if len(_buckets) > 2048:
            _buckets.popitem(last=False)


def _body(model, max_bytes=4096):
    # 不依赖 Content-Length，流式请求和带图片的批量发布也受限制。
    async def read(request: Request):
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > max_bytes:
                raise HTTPException(413, "内容太大了，请减少图片或压缩后再试。")
            raw.extend(chunk)
        try:
            return model.model_validate_json(raw)
        except ValidationError:
            # 默认校验错误会回显答案、正文和整张图片。
            raise HTTPException(422, "请检查树名、挂件位置、文字和答题设置。") from None
    return read


def _logged_in(user: UserModel | None = Depends(get_current_user)):
    if not user:
        raise HTTPException(401, "请先登录。")
    return user


def _no_cache(response: Response):
    response.headers.update(NO_STORE)


router = APIRouter(dependencies=[Depends(_no_cache)])


def _ok(data=None):
    return HttpResponseSchema(code=0, msg="success", data=data)


def _tree(db, code, owner=None):
    tree = db.get(WishTreeModel, code) if CODE.fullmatch(code) else None
    if tree is None:
        raise HTTPException(404, "找不到这棵树了，请核对链接。")
    if owner is not None and tree.owner_id != owner.id:
        raise HTTPException(403, "只有树主能这样做。")
    return tree


def _item(db, code, item_id):
    row = db.get(WishItemModel, item_id) if CODE.fullmatch(item_id) else None
    if row is None or row.tree_code != code:
        raise HTTPException(404, "找不到这枚挂件。")
    return row


def _clean_image(data):
    """仅接收两种静态小图，完整解码后重写，丢弃定位、注释等元数据。"""
    if not data:
        return None
    prefix, _, encoded = data.partition(",")
    fmt = {"data:image/png;base64": "PNG", "data:image/webp;base64": "WEBP"}.get(prefix)
    if not fmt:
        raise HTTPException(422, "挂件请使用 PNG 或 WebP 静态图。")
    try:
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > MAX_TREE_IMAGE_BYTES:
            raise HTTPException(413, "图片不能超过 96 KiB。")
        with Image.open(BytesIO(raw), formats=[fmt]) as source:
            if max(source.size) > MAX_IMAGE_SIDE or getattr(source, "n_frames", 1) != 1:
                raise HTTPException(422, "请使用不超过 384 × 384 像素的静态小图。")
            pixels = source.convert("RGBA")
        pixels.info.clear()
        out = BytesIO()
        if fmt == "PNG":
            pixels.save(out, "PNG", compress_level=4)
        if fmt == "WEBP" or out.tell() > MAX_TREE_IMAGE_BYTES:
            out = BytesIO()
            pixels.save(out, "WEBP", quality=85, method=2)
        if out.tell() > MAX_TREE_IMAGE_BYTES:
            raise HTTPException(413, "图片太大了，请缩小后再试。")
        return out.getvalue()
    except (OSError, ValueError, SyntaxError, EOFError, Image.DecompressionBombError):
        raise HTTPException(422, "无法识别图片，请重新制作挂件。") from None


def _media(raw):
    return "image/png" if raw.startswith(b"\x89PNG") else "image/webp"


def _digest(item_id, answer):
    # 每个挂件有独立的随机 ID，作为盐值。既不保留明文，也不依赖登录密钥的生命周期。
    with _work_slots:
        return hashlib.pbkdf2_hmac("sha256", answer.casefold().encode(), item_id.encode(), 120_000)


def _prepare(data):
    # 处理图片和答案时不占用 SQLite 写锁。
    item_id = secrets.token_urlsafe(9)
    with _work_slots:
        image = _clean_image(data.image)
        gift = _clean_image(data.gift)
    return WishItemModel(
        id=item_id, created_at=_now(), kind=data.kind,
        position=data.model_dump(include=set(ItemPosition.model_fields)),
        nickname="匿名" if data.anonymous else data.nickname or "朋友",
        anonymous=data.anonymous, private=data.private, unlock_at=data.unlock_at or None,
        question=data.question, choices=data.choices, hint=data.hint,
        has_message=bool(data.message), has_image=bool(data.image), has_gift=bool(data.gift),
        image=image, gift=gift, message=data.message,
        answer_digest=_digest(item_id, data.answer) if data.answer else None,
    )


def _check_owner_capacity(db, owner_id):
    if db.query(WishTreeModel).filter_by(owner_id=owner_id).count() >= MAX_TREES_PER_OWNER:
        raise HTTPException(409, f"名下已有 {MAX_TREES_PER_OWNER} 棵树，请先整理旧树。")


def _check_accepting(db, code, user_id):
    tree = _tree(db, code)
    owner = user_id == tree.owner_id
    if not tree.accepting and not owner:
        raise HTTPException(403, "树主暂停了新挂件。")
    if user_id is None and db.get(WishTreeMembersOnlyModel, code):
        raise HTTPException(401, "树主设置了登录后才能添加挂件。")
    return owner


def _can_feature(user):
    return bool(BLOG_OWNER_USERNAME and user.username == BLOG_OWNER_USERNAME)


def _featured_tree(db):
    # 每次按当前博主身份校验，未配置博主、未主动展示或已删除时都不公开。
    if not BLOG_OWNER_USERNAME:
        return None
    prefs = WishTreePreferencesModel
    return (db.query(WishTreeModel)
            .join(prefs, prefs.featured_code == WishTreeModel.code)
            .join(UserModel, UserModel.id == prefs.owner_id)
            .filter(UserModel.username == BLOG_OWNER_USERNAME, WishTreeModel.owner_id == prefs.owner_id)
            .one_or_none())


def _owner_choices(db, user):
    prefs = db.get(WishTreePreferencesModel, user.id)
    primary = prefs and prefs.primary_code
    if not primary:
        # 旧账号或主树已删除时回到最早一棵。读取列表不写库。
        primary = (db.query(WishTreeModel.code).filter_by(owner_id=user.id)
                   .order_by(WishTreeModel.created_at, WishTreeModel.code).limit(1).scalar())
    return primary, prefs.featured_code if prefs and _can_feature(user) else None


def _set_options(db, tree, user, data):
    # 只在已核验归属的写事务内调用。未提及的选项保持不变。
    if "members_only" in data.model_fields_set:
        rule = db.get(WishTreeMembersOnlyModel, tree.code)
        if data.members_only and not rule:
            db.add(WishTreeMembersOnlyModel(tree_code=tree.code))
        elif not data.members_only and rule:
            db.delete(rule)
    if data.primary or "featured" in data.model_fields_set:
        if data.featured and not _can_feature(user):
            raise HTTPException(403, "只有博主可以在站内展示圣诞树。")
        prefs = db.get(WishTreePreferencesModel, user.id)
        if not prefs and (data.primary or data.featured):
            prefs = WishTreePreferencesModel(owner_id=user.id)
            db.add(prefs)
        if data.primary:
            prefs.primary_code = tree.code
        if data.featured:
            prefs.featured_code = tree.code
        elif "featured" in data.model_fields_set and prefs and prefs.featured_code == tree.code:
            prefs.featured_code = None
    db.flush()


def _check_item_capacity(count):
    if count >= MAX_TREE_ITEMS:
        raise HTTPException(409, "这棵树已经挂满啦。")


def _canopy_rows(radius):
    return .285 + radius * .6, .859 - radius * .45


def _canopy_columns(radius, y):
    half = min(.419 - radius * .45, .075 + y * .42 - radius * .52)
    return .5 - half, .5 + half


def _bound_position(pos):
    """与 stage.js 的 bound 保持一致。先算高度，再按该高度的树冠宽度限位。"""
    radius = .051 * pos["scale"]
    low, high = _canopy_rows(radius)
    y = min(high, max(low, pos["y"]))
    left, right = _canopy_columns(radius, y)
    return {**pos, "x": min(right, max(left, pos["x"])), "y": y}


def _free_position(pos, occupied):
    """先把新挂件限制在树冠内，仅在明显遮挡时才寻找空位。"""
    pos = _bound_position(pos)
    x, y, scale = pos["x"], pos["y"], pos["scale"]
    circles = [(p["x"], p["y"], ((p["scale"] + scale) * .036) ** 2) for p in occupied]
    if all((x - cx) ** 2 + (y - cy) ** 2 >= r2 for cx, cy, r2 in circles):
        return pos

    # 先试原高度，再每约 6 像素找一排树枝。
    radius = .051 * scale
    low, high = _canopy_rows(radius)
    rows = [y] + [low + (high - low) * i / 96 for i in range(97)]
    best = None
    for row in rows:
        dy2 = (row - y) ** 2
        if best and dy2 > best[0]:
            continue
        left, right = _canopy_columns(radius, row)
        # 按从左到右合并这一排被占的区间，取每段空隙中最接近原位置的点。
        blocked = []
        for cx, cy, r2 in circles:
            span2 = r2 - (row - cy) ** 2
            if span2 > 0:
                span = sqrt(span2 + 1e-10)
                blocked.append((cx - span, cx + span))
        for start, end in sorted(blocked) + [(right, right)]:
            if left <= start:
                column = max(left, min(x, start, right))
                distance = (column - x) ** 2 + dy2
                if not best or distance < best[0] - 1e-12:
                    best = distance, column, row
            left = max(left, end)
            if left > right:
                break
    if not best:
        raise HTTPException(409, "树枝上没有足够的空位，请缩小挂件再试。")
    return {**pos, "x": best[1], "y": best[2]}


def _describe_item(row, owner, now):
    locked = bool(row.unlock_at and row.unlock_at > now)
    can_open = not row.private or owner
    visible = can_open and not locked
    nickname = row.nickname if can_open else "朋友"
    return {
        "id": row.id, "kind": row.kind, **row.position,
        "created_at": row.created_at, "nickname": "匿名" if row.anonymous else nickname,
        "anonymous": row.anonymous,
        "private": row.private, "unlock_at": row.unlock_at, "locked": locked, "can_open": can_open,
        "image": f"{ROOT}/{row.tree_code}/items/{row.id}/image" if row.has_image else None,
        "has_message": row.has_message, "has_gift": row.has_gift, "has_question": bool(row.question),
        "question": row.question if visible else "", "choices": row.choices if visible else [],
        "hint": row.hint if visible else "",
    }


def _describe_tree(tree, user, members_only, primary, featured):
    owner = bool(user and user.id == tree.owner_id)
    return {
        "code": tree.code, "path": f"/t/{tree.code}", "name": tree.name,
        "scene": tree.scene, "seed": tree.seed, "invitation": tree.invitation,
        "accepting": tree.accepting, "owner": owner, "created_at": tree.created_at, "now": _now(),
        "authenticated": bool(user), "members_only": members_only,
        "primary": owner and tree.code == primary, "featured": tree.code == featured,
        "can_feature": owner and _can_feature(user),
    }


def _full_tree(db, tree, user):
    if user and user.id == tree.owner_id:
        primary, featured = _owner_choices(db, user)
    else:
        shown = _featured_tree(db)
        primary, featured = None, shown and shown.code
    members_only = bool(db.get(WishTreeMembersOnlyModel, tree.code))
    data = _describe_tree(tree, user, members_only, primary, featured)
    items = db.query(WishItemModel).filter_by(tree_code=tree.code).order_by(WishItemModel.created_at)
    data["items"] = [_describe_item(item, data["owner"], data["now"]) for item in items]
    return _ok(data)


@router.get("/t/{code}", include_in_schema=False)
def tree_page(code: str):
    if not CODE.fullmatch(code):
        raise HTTPException(404, "圣诞树链接不完整。")
    return FileResponse(PAGE, headers={**NO_STORE, "X-Robots-Tag": "noindex, nofollow"})


@router.get(ROOT)
def list_trees(user: UserModel = Depends(_logged_in), db: Session = Depends(get_db)):
    primary, featured = _owner_choices(db, user)
    trees = (db.query(WishTreeModel, WishTreeMembersOnlyModel.tree_code, func.count(WishItemModel.id))
             .outerjoin(WishTreeMembersOnlyModel, WishTreeMembersOnlyModel.tree_code == WishTreeModel.code)
             .outerjoin(WishItemModel, WishItemModel.tree_code == WishTreeModel.code)
             .filter(WishTreeModel.owner_id == user.id)
             .group_by(WishTreeModel.code)
             .order_by((WishTreeModel.code == primary).desc(), WishTreeModel.created_at.desc()))
    return _ok([{**_describe_tree(tree, user, bool(rule), primary, featured), "count": count}
                for tree, rule, count in trees])


@router.get(ROOT + "/featured")
def featured_tree(db: Session = Depends(get_db)):
    tree = _featured_tree(db)
    if not tree:
        return _ok()
    return _ok({"code": tree.code, "path": f"/t/{tree.code}", "name": tree.name, "scene": tree.scene})


@router.post(ROOT)
def create_tree(
    request: Request, user: UserModel = Depends(_logged_in),
    data: TreeCreateInput = Depends(_body(TreeCreateInput, 4 * 1024 * 1024)),
    db: Session = Depends(get_db),
):
    _limit(request, "create", 8)
    if data.featured and not _can_feature(user):
        raise HTTPException(403, "只有博主可以在站内展示圣诞树。")
    owner_id = user.id
    _check_owner_capacity(db, owner_id)
    db.rollback()  # 处理图片及批量布局时释放连接，实际写入前再查一次。
    items = [_prepare(item) for item in data.items]
    positions = []
    for item in items:
        item.position = _free_position(item.position, positions)
        positions.append(item.position)
    begin_serialized_write(db)
    _check_owner_capacity(db, owner_id)
    for _ in range(4):
        code = secrets.token_urlsafe(9)
        if db.get(WishTreeModel, code) is None:
            break
    else:
        raise HTTPException(503, "暂时无法生成邀请链接，请重试。")
    fields = data.model_dump(exclude=TREE_OPTIONS | {"items"})
    tree = WishTreeModel(code=code, owner_id=owner_id, created_at=_now(), **fields)
    db.add(tree)
    db.flush()
    for item in items:
        item.tree_code = code
    db.add_all(items)
    _set_options(db, tree, user, data)
    result = _full_tree(db, tree, user)
    db.commit()
    return result


@router.get(ROOT + "/{code}")
def get_tree(code: str, user: UserModel | None = Depends(get_current_user), db: Session = Depends(get_db)):
    return _full_tree(db, _tree(db, code), user)


@router.patch(ROOT + "/{code}")
def set_tree(
    code: str, user: UserModel = Depends(_logged_in),
    data: TreeSettings = Depends(_body(TreeSettings)), db: Session = Depends(get_db),
):
    begin_serialized_write(db)
    tree = _tree(db, code, user)
    for field, value in data.model_dump(exclude_unset=True, exclude=TREE_OPTIONS).items():
        setattr(tree, field, value)
    _set_options(db, tree, user, data)
    result = _full_tree(db, tree, user)
    db.commit()
    return result


@router.delete(ROOT + "/{code}")
def remove_tree(code: str, user: UserModel = Depends(_logged_in), db: Session = Depends(get_db)):
    begin_serialized_write(db)
    db.delete(_tree(db, code, user))
    db.commit()
    return _ok()


@router.post(ROOT + "/{code}/items")
def add_item(
    code: str, request: Request, data: TreeItemInput = Depends(_body(TreeItemInput, 280 * 1024)),
    user: UserModel | None = Depends(get_current_user), db: Session = Depends(get_db),
):
    _limit(request, "add", 30)
    user_id = user.id if user else None
    _check_accepting(db, code, user_id)
    positions = db.query(WishItemModel.position).filter_by(tree_code=code)
    _check_item_capacity(positions.count())
    db.rollback()
    item = _prepare(data)
    begin_serialized_write(db)
    # 同时选中一根树枝时，第二位只挪动自己的挂件。锁内只读取坐标。
    owner = _check_accepting(db, code, user_id)
    if not owner and "private" not in data.model_fields_set and (item.has_message or item.has_gift):
        item.private = True
    occupied = [position for position, in positions]
    _check_item_capacity(len(occupied))
    item.position = _free_position(item.position, occupied)
    item.tree_code = code
    db.add(item)
    result = _describe_item(item, owner, _now())
    if not owner:
        # 随机凭据只交给提交者一次，撤回不授予查看或其他管理权限。
        token = secrets.token_urlsafe(32)
        db.flush()
        db.add(WishItemWithdrawalModel(item_id=item.id, digest=hashlib.sha256(token.encode()).digest()))
        result["undo_token"] = token
    db.commit()
    return _ok(result)


@router.post(ROOT + "/{code}/items/{item_id}/withdraw")
def withdraw_item(
    code: str, item_id: str, request: Request,
    data: TreeWithdrawInput = Depends(_body(TreeWithdrawInput)), db: Session = Depends(get_db),
):
    _limit(request, "withdraw", 30)
    begin_serialized_write(db)
    item = _item(db, code, item_id)
    receipt = db.get(WishItemWithdrawalModel, item_id)
    if not receipt or not secrets.compare_digest(receipt.digest, hashlib.sha256(data.token.encode()).digest()):
        raise HTTPException(403, "无法撤回，请用送出挂件时的浏览器重试。")
    db.delete(item)
    db.commit()
    return _ok()


@router.patch(ROOT + "/{code}/items/{item_id}")
def move_item(
    code: str, item_id: str, user: UserModel = Depends(_logged_in),
    data: ItemPosition = Depends(_body(ItemPosition)), db: Session = Depends(get_db),
):
    begin_serialized_write(db)
    _tree(db, code, user)
    item = _item(db, code, item_id)
    # 树主可以主动叠放。部分更新也应按合并后的实际大小和坐标限位。
    item.position = _bound_position({**item.position, **data.model_dump(exclude_unset=True)})
    result = _describe_item(item, True, _now())
    db.commit()
    return _ok(result)


@router.delete(ROOT + "/{code}/items/{item_id}")
def remove_item(code: str, item_id: str, user: UserModel = Depends(_logged_in), db: Session = Depends(get_db)):
    begin_serialized_write(db)
    _tree(db, code, user)
    db.delete(_item(db, code, item_id))
    db.commit()
    return _ok()


@router.get(ROOT + "/{code}/items/{item_id}/image")
def item_image(code: str, item_id: str, request: Request, db: Session = Depends(get_db)):
    image = db.query(WishItemModel.image).filter_by(tree_code=code, id=item_id, has_image=True)
    # 挂件图不可改写。复访只确认该图仍存在，无需重新发送、解码或读取整块图片。
    etag = f'"{item_id}"'
    headers = {"ETag": etag, "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff"}
    if request.headers.get("if-none-match") == etag and db.query(image.exists()).scalar():
        return Response(status_code=304, headers=headers)
    raw = image.scalar()
    if raw is None:
        raise HTTPException(404, "挂件没有自制图片。")
    return Response(raw, media_type=_media(raw), headers=headers)


@router.post(ROOT + "/{code}/items/{item_id}/open")
def open_item(
    code: str, item_id: str, request: Request, data: TreeOpenInput = Depends(_body(TreeOpenInput)),
    user: UserModel | None = Depends(get_current_user), db: Session = Depends(get_db),
):
    tree = _tree(db, code)
    item = _item(db, code, item_id)
    if item.private and (not user or user.id != tree.owner_id):
        raise HTTPException(403, "这封信只有树主能打开。")
    if item.unlock_at and item.unlock_at > _now():
        raise HTTPException(423, "还没到拆信时间。")
    if item.question:
        _limit(request, "answer", 60)
        _limit(request, "guess", 12, item.id)
        if not data.answer or not secrets.compare_digest(_digest(item.id, data.answer), item.answer_digest):
            raise HTTPException(400, "还没猜对，再试一次吧。")
    gift = item.gift
    return _ok({
        "message": item.message,
        "gift": f"data:{_media(gift)};base64,{base64.b64encode(gift).decode()}" if gift else None,
    })
