"""访客用随机设备凭据续期，彩蛋只作展示，所有业务归属仍以 users.id 为准。"""
import hashlib
import hmac
import os
import re
import secrets
import time
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from backend import auth, auth_limits, schemas
from backend.auth import auth_body, auth_docs
from backend.models import (
    GuestDeviceModel as Device,
    GuestProfileModel as Profile,
    GuestTransferModel as Transfer,
    UserModel as User,
    UserSessionVersionModel as Version,
    begin_serialized_write, get_db,
)

BLOG_OWNER_USERNAME = os.getenv("BLOG_OWNER_USERNAME", "").strip()
COOKIE = "blog_guest_device"
COOKIE_PATH = "/api/v1/auth/"
DEVICE_SECONDS = 180 * 86400
TRANSFER_SECONDS = 300


def _same_origin(request: Request):
    origin = f"{request.url.scheme}://{request.url.netloc}"
    local = request.url.hostname in {"localhost", "127.0.0.1", "::1"}
    return (request.url.scheme == "https" or local) and request.headers.getlist("origin") == [origin]


async def _require_intent(request: Request):
    # 独立于站点的宽松 CORS 策略。只使用 ASGI 已解析的协议，不信任客户端转发头。
    if (not _same_origin(request) or request.headers.getlist("x-guest-intent") != ["1"]
            or request.headers.get("sec-fetch-site", "same-origin") != "same-origin"):
        raise HTTPException(403, "请在本站操作。")


router = APIRouter(prefix="/api/v1/auth/guest", dependencies=[Depends(_require_intent)])


def _charm() -> str:
    animal = secrets.choice("小狗 小猫 企鹅 海獭 小鹿 小兔 熊猫 柯基 海豹 松鼠 水豚 小熊".split())
    line = secrets.choice("不加冰 要半糖 去看海 偷喝奶茶 躲进云朵 正在发呆 赶月亮 踩着星星 先睡啦".split())
    return animal + line


def _cookie_options(request):
    return dict(path=COOKIE_PATH, secure=request.url.scheme == "https", httponly=True, samesite="lax")


def _device_hash(secret):
    return hashlib.sha256(secret.encode()).digest()


def _current_device(request, db):
    secret = request.cookies.get(COOKIE, "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", secret):
        return None
    return db.query(Device).filter(Device.token_hash == _device_hash(secret),
                                   Device.expires_at > int(time.time())).first()


def _check_switch(device, uid=None):
    if device and device.user_id != uid:
        raise HTTPException(409, "本机已记住另一位访客，请点「找回本机身份」。")


def _start_device(request, response, db, uid, device=None):
    now = int(time.time())
    if device is None:
        db.query(Device).filter(Device.expires_at <= now).delete(synchronize_session=False)
        secret = secrets.token_urlsafe(32)
        device = Device(id=uuid.uuid4().hex, user_id=uid, token_hash=_device_hash(secret))
        db.add(device)
    else:
        secret = request.cookies[COOKIE]
    # 同一设备续期时保留随机令牌，避免两个标签页同时恢复时互相挤掉。
    device.expires_at = now + DEVICE_SECONDS
    user = db.get(User, uid)
    profile = db.get(Profile, uid)
    version = db.get(Version, uid)
    if not profile or not profile.is_guest or not version or user.password_hash != auth.GUEST_PASSWORD:
        raise HTTPException(401, "本机身份已失效。")
    result = auth.issued_session(response, uid, user.username, version.version, "登录成功", profile.charm, device.id)
    db.commit()
    response.set_cookie(COOKIE, secret, max_age=DEVICE_SECONDS, **_cookie_options(request))
    return result


def forget_device(request, response, db):
    if COOKIE in request.cookies:
        db.query(Device).filter_by(token_hash=_device_hash(request.cookies[COOKIE])).delete(synchronize_session=False)
        db.commit()
    response.delete_cookie(COOKIE, **_cookie_options(request))


def forget_on_login(request, response, db):
    # 登录正式账号后，不能再次从同一浏览器的旧 Cookie 误恢复访客。
    if COOKIE in request.cookies and ("origin" not in request.headers or _same_origin(request)):
        forget_device(request, response, db)


def _require_guest(request, db):
    user = auth.get_current_user(request.headers.get("authorization"), db)
    if user is None:
        raise HTTPException(401, "请先登录。")
    profile = db.get(Profile, user.id)
    if not profile or not profile.is_guest:
        raise HTTPException(403, "此操作仅适用于访客。")
    _check_switch(_current_device(request, db), user.id)
    return user, profile


def _code_hash(code):
    return hmac.digest(auth.SECRET_KEY.encode(), b"blog/guest-transfer/v1\x00" + code.encode(), "sha256")


@router.post("", openapi_extra=auth_docs(schemas.GuestCreateSchema))
def create_guest(
    request: Request, response: Response,
    payload: schemas.GuestCreateSchema = Depends(auth_body(schemas.GuestCreateSchema)),
    db: Session = Depends(get_db),
):
    auth_limits.limit_registration(request)
    begin_serialized_write(db)
    if auth.name_taken(db, payload.nickname, BLOG_OWNER_USERNAME):
        return auth.duplicate_name()
    _check_switch(_current_device(request, db))
    user = User(username=payload.nickname, email=f"{payload.nickname}@local", password_hash=auth.GUEST_PASSWORD)
    db.add(user)
    db.flush()
    db.add(Profile(user_id=user.id, charm=_charm()))
    db.add(Version(user_id=user.id, version=uuid.uuid4().hex))
    db.flush()
    return _start_device(request, response, db, user.id)


_empty = [Depends(auth_body(schemas.GuestActionSchema))]


@router.post("/resume", dependencies=_empty)
def resume(request: Request, response: Response, db: Session = Depends(get_db)):
    begin_serialized_write(db)
    device = _current_device(request, db)
    if not device:
        raise HTTPException(401, "没有找到本机身份，请重新登录。")
    return _start_device(request, response, db, device.user_id, device)


@router.post("/leave", dependencies=_empty)
def leave(request: Request, response: Response, db: Session = Depends(get_db)):
    session = auth.bearer_session(request.headers.get("authorization"))
    if session and session[2]:
        uid, _, did = session
        begin_serialized_write(db)
        cookie_device = _current_device(request, db)
        clear = cookie_device is not None and cookie_device.id == did and cookie_device.user_id == uid
        # 即使浏览器清掉 Cookie 仍能精准撤销当前令牌。跨标签页换号时保留另一台设备。
        db.query(Device).filter_by(id=did, user_id=uid).delete(synchronize_session=False)
        db.commit()
        if clear:
            response.delete_cookie(COOKIE, **_cookie_options(request))
    else:
        forget_device(request, response, db)
    response.headers["Cache-Control"] = "private, no-store"
    return schemas.HttpResponseSchema(code=0, msg="本机已退出")


@router.post("/transfer", dependencies=_empty)
def transfer(request: Request, response: Response, db: Session = Depends(get_db)):
    begin_serialized_write(db)
    user, _ = _require_guest(request, db)
    auth_limits.limit_transfer(user.id)
    now = int(time.time())
    db.query(Transfer).filter(Transfer.expires_at <= now).delete(synchronize_session=False)
    for _ in range(8):
        code = f"{secrets.randbelow(100_000_000):08d}"
        digest = _code_hash(code)
        if not db.query(Transfer.user_id).filter_by(code_hash=digest).first():
            break
    else:
        raise HTTPException(503, "暂时无法生成换设备码，请稍后再试。")
    db.merge(Transfer(user_id=user.id, code_hash=digest, expires_at=now + TRANSFER_SECONDS))
    db.commit()
    response.headers["Cache-Control"] = "private, no-store"
    return schemas.HttpResponseSchema(code=0, msg="请在新设备输入", data={"code": code, "expires_in": TRANSFER_SECONDS})


@router.post("/redeem", openapi_extra=auth_docs(schemas.GuestRedeemSchema))
def redeem(
    request: Request, response: Response,
    payload: schemas.GuestRedeemSchema = Depends(auth_body(schemas.GuestRedeemSchema)),
    db: Session = Depends(get_db),
):
    auth_limits.limit_redeem(request)
    # 读取、消费和授权新设备同一事务，重复提交只能成功一次。
    begin_serialized_write(db)
    invitation = db.query(Transfer).filter(Transfer.code_hash == _code_hash(payload.code),
                                           Transfer.expires_at > int(time.time())).first()
    if not invitation:
        raise HTTPException(400, "换设备码不正确或已过期。")
    device = _current_device(request, db)
    _check_switch(device, invitation.user_id)
    db.delete(invitation)
    return _start_device(request, response, db, invitation.user_id, device)


@router.post("/upgrade", openapi_extra=auth_docs(schemas.GuestUpgradeSchema))
def upgrade(
    request: Request, response: Response,
    payload: schemas.GuestUpgradeSchema = Depends(auth_body(schemas.GuestUpgradeSchema)),
    db: Session = Depends(get_db),
):
    _require_guest(request, db)
    db.rollback()
    password_hash = auth.hash_password(payload.password)
    begin_serialized_write(db)
    # 计算 bcrypt 时不占数据库连接。取得写锁后再核验，防止旧设备撤销后仍能升级。
    user, profile = _require_guest(request, db)
    user.password_hash = password_hash
    profile.is_guest = False
    version = uuid.uuid4().hex
    db.get(Version, user.id).version = version
    db.query(Device).filter_by(user_id=user.id).delete(synchronize_session=False)
    db.query(Transfer).filter_by(user_id=user.id).delete(synchronize_session=False)
    result = auth.issued_session(response, user.id, user.username, version, "密码已设置", profile.charm)
    db.commit()
    response.delete_cookie(COOKIE, **_cookie_options(request))
    return result
