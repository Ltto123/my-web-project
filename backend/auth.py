"""
JWT 鉴权模块：签发 token、验证 token、依赖注入获取当前用户
"""
import os
import time
import unicodedata
from datetime import datetime, timedelta, timezone

import bcrypt
from jose import JWTError, jwt
from fastapi import Depends, Header, HTTPException, Request, Response
from pydantic import ValidationError
from sqlalchemy.orm import Session
from typing import Optional

from backend.models import get_db
from backend import models, schemas
from backend.auth_limits import password_slot

# 缺少密钥时拒绝启动，避免所有实例共用源码中的公开签名密钥。
SECRET_KEY = os.getenv("JWT_SECRET_KEY", "").strip()
if not SECRET_KEY or SECRET_KEY == "blog-dev-secret-key-change-in-production":
    raise RuntimeError("请配置独立的 JWT_SECRET_KEY 后再启动服务")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = 24
GUEST_PASSWORD = "!"  # 禁用密码登录的占位值，绝不作为 bcrypt 哈希使用。


def create_access_token(user_id: int, session_version: Optional[str] = None, device_id: str | None = None) -> str:
    """会话版本是独立随机数，不能由密码或 bcrypt 哈希推算。"""
    expire = datetime.now(timezone.utc) + timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)
    payload = {
        "sub": str(user_id),  # sub = subject，标准 JWT 字段
        "exp": expire,
    }
    if session_version is not None:
        payload["sv"] = session_version
    if device_id is not None:
        payload["did"] = device_id
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def _decode_session(token: str) -> Optional[tuple[int, Optional[str], Optional[str]]]:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM], options={"require_exp": True})
        user_id = int(payload.get("sub", 0))
        version = payload.get("sv")
        if "sv" in payload and (not isinstance(version, str) or len(version) != 32):
            return None
        device = payload.get("did")
        if "did" in payload and (not version or not isinstance(device, str) or len(device) != 32):
            return None
        return (user_id, version, device) if 0 < user_id <= 2**63 - 1 else None
    except (JWTError, ValueError, TypeError):
        return None


def decode_access_token(token: str) -> Optional[int]:
    """仅解析通过签名和有效期校验的用户 ID。鉴权还需要 get_current_user 核验会话版本。"""
    session = _decode_session(token)
    return session[0] if session else None


def bearer_session(authorization: Optional[str]):
    parts = authorization.split() if authorization else []
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return _decode_session(parts[1])


def get_current_user(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> Optional[models.UserModel]:
    """
    FastAPI 依赖注入函数。
    从请求头 Authorization: Bearer <token> 中解析出当前用户。
    如果没有带 token 或 token 无效，返回 None（允许匿名访问）。
    """
    session = bearer_session(authorization)
    if session is None:
        return None

    # 没有 sv 的旧 JWT 只匹配尚未改密码的老账号。访客额外核验设备是否仍有效。
    user_id, version, device_id = session
    versions = models.UserSessionVersionModel
    users = models.UserModel
    query = (db.query(users).outerjoin(versions, versions.user_id == users.id)
             .filter(users.id == user_id, versions.version == version))
    if device_id is not None:
        devices = models.GuestDeviceModel
        query = query.join(devices, devices.user_id == users.id).filter(
            devices.id == device_id, devices.expires_at > int(time.time()), users.password_hash == GUEST_PASSWORD)
    else:
        query = query.filter(users.password_hash != GUEST_PASSWORD)
    return query.first()


def issued_session(response: Response, user_id: int, username: str, version: Optional[str],
                   message: str, charm: str = "", device_id: str | None = None):
    response.headers["Cache-Control"] = "private, no-store"
    return schemas.HttpResponseSchema(code=0, msg=message, data={
        "token": create_access_token(user_id, version, device_id), "user_id": user_id,
        "username": username, "is_guest": device_id is not None, "charm": charm or "",
    })


def hash_password(password: str) -> str:
    with password_slot():
        return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str) -> bool:
    return password_hash != GUEST_PASSWORD and bcrypt.checkpw(password.encode(), password_hash.encode())


def _owner_name_key(name: str) -> str:
    name = unicodedata.normalize("NFKC", name).casefold()
    return "".join(c for c in name if c.isalnum()) or name.strip()


def name_taken(db, username, owner):
    # 博主尚未注册时也保留名字及全角、大小写、分隔符变体。
    if owner and _owner_name_key(username) == _owner_name_key(owner):
        return True
    return db.query(models.UserModel.id).filter_by(username=username).first() is not None


def duplicate_name():
    return schemas.HttpResponseSchema(code=10002, msg="这个名字已被使用，请换个名字。")


def auth_body(schema):
    # 请求体限长，校验失败也不能在 422 的 input 字段里回显密码或换设备码。
    async def parse(request: Request):
        raw = bytearray()
        async for part in request.stream():
            if len(raw) + len(part) > 4096:
                raise HTTPException(413, "请求内容过长。")
            raw.extend(part)
        try:
            return schema.model_validate_json(raw)
        except ValidationError as exc:
            error = exc.errors(include_input=False, include_context=False)[0]
            if schema is schemas.GuestCreateSchema:
                message = "昵称需为 2 到 20 个字符，不能包含空格或换行。"
            elif schema is schemas.GuestRedeemSchema:
                message = "请输入 8 位数字换设备码。"
            elif error["loc"] == ("username",):
                message = "用户名需为 3 到 20 个字符，不能包含空格或换行。"
            elif error["type"] == "value_error":
                message = "密码需为单行有效文字，UTF-8 长度最多 72 字节。"
            elif error["loc"] == ("new_password",) or schema is schemas.GuestUpgradeSchema:
                message = "新密码至少需要 6 个字符。"
            elif schema is schemas.UserRegisterSchema:
                message = "用户名需为 3 到 20 个字符，密码至少 6 个字符。"
            else:
                message = "请检查输入格式。"
            raise HTTPException(422, message) from None
    return parse


def auth_docs(schema):
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema.model_json_schema()}}}}
