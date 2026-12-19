"""天气明信片只保存分享时的画面参数和留言，收件人无需查询天气服务。"""
from datetime import datetime, timedelta, timezone
import hashlib
import re
import secrets
from typing import Annotated, Literal
import unicodedata

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import Column, DateTime, LargeBinary, String, Text
from sqlalchemy.orm import Session

from backend.models import Base, begin_serialized_write, get_db
from backend.schemas import HttpResponseSchema


router = APIRouter(prefix="/api/v1/weather/cards")
CODE = re.compile(r"[A-Za-z0-9_-]{12}")
MAX_BODY_BYTES = 2048
MAX_NEW_PER_MINUTE = 24


class WeatherPostcardModel(Base):
    __tablename__ = "weather_postcards"
    __table_args__ = {"sqlite_with_rowid": False}

    code = Column(String(12), primary_key=True)
    fingerprint = Column(LargeBinary(32), nullable=False, unique=True)
    payload = Column(Text, nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False, index=True)


Intensity = Annotated[float, Field(ge=0, le=100)]


class WeatherScene(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)

    hour: float = Field(ge=0, le=24)
    # 冻结分享当天的日照强度，季节变换后收件人依旧能看到同一时刻的天色。
    daylight: float = Field(default=0.5, ge=0, le=1)
    direction: float = Field(ge=0, le=360)
    sun: Intensity
    cloud: Intensity
    sunset: Intensity
    stars: Intensity
    moon: Intensity
    rainbow: Intensity
    rain: Intensity
    snow: Intensity
    cover: Intensity
    wind: Intensity
    fog: Intensity
    haze: Intensity
    lightning: Intensity
    leaves: Intensity
    petals: Intensity
    aurora: Intensity
    meteors: Intensity
    flies: Intensity
    lanterns: Intensity
    dust: Intensity
    blueSnow: Intensity
    lotus: Intensity
    season: Literal["art", "spring", "summer", "autumn", "winter"]
    sound: Literal["auto", "window", "eaves", "leaf", "lake", "thunder"]


class WeatherPostcard(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    text: str = Field(min_length=1, max_length=60)
    scene: WeatherScene

    @field_validator("text")
    @classmethod
    def single_line(cls, value: str) -> str:
        # 支持组合表情的零宽连接符，拒绝不可见控制字符、换行和文字方向覆盖。
        visible = value.replace("\u200d", "")
        if not visible.strip() or any(unicodedata.category(c) in {"Cc", "Cf", "Zl", "Zp"} for c in visible):
            raise ValueError("请写一行留言。")
        return value


async def _read_card(request: Request) -> WeatherPostcard:
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_BODY_BYTES:
            raise HTTPException(413, "天气明信片内容过大。")
        raw.extend(chunk)
    try:
        return WeatherPostcard.model_validate_json(raw)
    except ValidationError:
        raise HTTPException(422, "请检查留言和天气选项。") from None


def _request_schema():
    # 手动按流限长时，要把嵌套模型内联到 OpenAPI 请求体中。
    schema = WeatherPostcard.model_json_schema()
    schema["properties"]["scene"] = schema.pop("$defs")["WeatherScene"]
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema}}}}


def _link(code: str):
    return HttpResponseSchema(code=0, msg="success", data={"code": code, "path": f"/#weather-card={code}"})


@router.post("", response_model=HttpResponseSchema, openapi_extra=_request_schema())
def share_weather_card(
    response: Response, card: WeatherPostcard = Depends(_read_card), db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "private, no-store"
    # 校验后的字段顺序固定，不因 JSON 键顺序或 1 / 1.0 的差异重复保存。
    payload = card.model_dump_json()
    digest = hashlib.sha256(payload.encode("utf-8")).digest()
    begin_serialized_write(db)
    table = WeatherPostcardModel
    existing = db.query(table.code).filter_by(fingerprint=digest).scalar()
    if existing:
        db.rollback()
        return _link(existing)

    # 仅限制新写入，按创建时间索引查找最近一分钟的第 N 张。
    since = datetime.now(timezone.utc) - timedelta(minutes=1)
    recent = db.query(table.created_at).filter(table.created_at >= since)
    if recent.offset(MAX_NEW_PER_MINUTE - 1).first() is not None:
        raise HTTPException(429, "分享太频繁了，请稍后重试。", headers={"Retry-After": "60"})
    for _ in range(4):
        code = secrets.token_urlsafe(9)
        if db.get(table, code) is None:
            db.add(table(code=code, fingerprint=digest, payload=payload))
            db.commit()
            return _link(code)
    raise HTTPException(503, "暂时无法生成短链接，请重试。")


@router.get("/{code}", response_model=HttpResponseSchema)
def read_weather_card(code: str, response: Response, db: Session = Depends(get_db)):
    row = db.get(WeatherPostcardModel, code) if CODE.fullmatch(code) else None
    if row is None:
        raise HTTPException(404, "没有找到这张天气明信片，请确认链接是否完整。")
    response.headers["Cache-Control"] = "private, no-store"
    return HttpResponseSchema(code=0, msg="success", data=WeatherPostcard.model_validate_json(row.payload))
