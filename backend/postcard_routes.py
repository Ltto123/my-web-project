"""有链接即可读的明信片。只在主动分享时写入，卡片发布后不可覆盖。"""
from datetime import datetime, timedelta, timezone
import hashlib
import re
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import ValidationError
from sqlalchemy.orm import Session

from backend.models import PostcardModel, begin_serialized_write, get_db
from backend.schemas import HttpResponseSchema, PostcardSchema


router = APIRouter()
CODE = re.compile(r"[a-zA-Z0-9_-]{12}")
MAX_NEW_PER_MINUTE = 60
MAX_BODY_BYTES = 2048


async def _read_card(request: Request) -> PostcardSchema:
    # 限制匿名写入的实际体积，兼容分块上传。即使 60 个表情全部 Unicode 转义也绰绰有余。
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_BODY_BYTES:
            raise HTTPException(413, "明信片内容过大。")
        raw.extend(chunk)
    try:
        return PostcardSchema.model_validate_json(raw)
    except ValidationError:
        raise HTTPException(422, "请检查文字和明信片选项。") from None


def _link(code: str) -> HttpResponseSchema:
    return HttpResponseSchema(code=0, msg="success", data={"code": code, "path": f"/c/{code}"})


@router.post("/api/v1/postcards", response_model=HttpResponseSchema, openapi_extra={
    "requestBody": {"required": True, "content": {"application/json": {"schema": PostcardSchema.model_json_schema()}}}
})
def create_postcard(card: PostcardSchema = Depends(_read_card), db: Session = Depends(get_db)):
    payload = card.model_dump_json()
    fingerprint = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    # 与博客其他写操作共用 SQLite 的短事务，避免同时分享生成两条记录。
    begin_serialized_write(db)
    existing = db.query(PostcardModel.code).filter_by(fingerprint=fingerprint).scalar()
    if existing:
        db.rollback()
        return _link(existing)

    since = datetime.now(timezone.utc) - timedelta(minutes=1)
    recent = db.query(PostcardModel.created_at).filter(PostcardModel.created_at >= since)
    if recent.offset(MAX_NEW_PER_MINUTE - 1).first() is not None:
        raise HTTPException(429, "分享太频繁了，请稍后重试。", headers={"Retry-After": "60"})
    for _ in range(4):
        code = secrets.token_urlsafe(9)
        if db.get(PostcardModel, code) is None:
            db.add(PostcardModel(code=code, fingerprint=fingerprint, payload=payload))
            db.commit()
            return _link(code)
    raise HTTPException(503, "暂时无法生成短链接，请重试。")


@router.get("/api/v1/postcards/{code}", response_model=HttpResponseSchema)
def read_postcard(code: str, response: Response, db: Session = Depends(get_db)):
    row = db.get(PostcardModel, code) if CODE.fullmatch(code) else None
    if row is None:
        raise HTTPException(404, "没有找到这张明信片，请确认链接是否完整。")
    response.headers["Cache-Control"] = "private, no-store"
    return HttpResponseSchema(code=0, msg="success", data=PostcardSchema.model_validate_json(row.payload))


@router.get("/c/{code}", include_in_schema=False)
def open_postcard(code: str):
    # 回到站点根目录加载现有首页，保留相对资源路径，短码不随页面的其他请求发送。
    if not CODE.fullmatch(code):
        raise HTTPException(404, "明信片链接不完整。")
    return RedirectResponse(f"/#c={code}", status_code=302, headers={"Referrer-Policy": "no-referrer"})
