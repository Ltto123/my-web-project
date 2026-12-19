"""西湖天气。一个固定坐标，全站按需复用一份短期快照，无数据库和常驻任务。"""
import asyncio
from datetime import datetime, timedelta, timezone
import json
import math
import os
import re
import time

import httpx
from fastapi import APIRouter, Request, Response

from backend.schemas import HttpResponseSchema


router = APIRouter()
HANGZHOU = timezone(timedelta(hours=8))
LAT, LON = "30.25", "120.15"
METEO = "https://api.open-meteo.com/v1/forecast"
Q_ATTRIBUTION = "https://developer.qweather.com/attribution.html"
CURRENT_TTL = 30 * 60
HOURLY_TTL = 60 * 60
DAILY_TTL = 6 * 3600
RETRY_IN = 120
MAX_AGE = timedelta(hours=6)
# 只处理上游故障，勿吞掉任务取消。
SOURCE_ERRORS = (httpx.HTTPError, OSError, ValueError, KeyError, TypeError, OverflowError, RecursionError)

# 不同提供方的现象编码不可混用。雾、霾和雨雪看天气代码，不从温湿度猜测。
WMO_CODES = {
    "clear": (0,), "partly": (1,), "cloudy": (2,), "overcast": (3,), "fog": (45, 48),
    "rain": (51, 53, 55, 61, 63, 65), "ice": (56, 57, 66, 67),
    "snow": (71, 73, 75, 77, 85, 86), "showers": (80, 81, 82), "storm": (95, 96, 99),
}
Q_CODES = {
    "clear": (100,), "partly": (102, 103), "cloudy": (101,), "overcast": (104,),
    "showers": (300, 301), "storm": (302, 303, 304), "ice": (313,),
    "rain": (*range(305, 313), *range(314, 319), 399),
    "snow": (400, 401, 402, 403, 407, 408, 409, 410, 499), "sleet": (404, 405, 406),
    "fog": (500, 501, 509, 510, 514, 515), "haze": (502, 511, 512, 513),
}


def _now():
    return datetime.now(HANGZHOU).replace(tzinfo=None)


def _local(value):
    """转为杭州本地时间，Open-Meteo 按请求时区返回无偏移时间。"""
    date = datetime.fromisoformat(value)
    if date.tzinfo:
        date = date.astimezone(HANGZHOU).replace(tzinfo=None)
    return date.isoformat(timespec="minutes")


def _num(value, factor=1):
    if type(value) not in (int, float) or not math.isfinite(value) or abs(value) > 10_000_000:
        return None
    return round(value * factor, 3)


def _pct(value, factor=1):
    result = _num(value, factor)
    return result if result is not None and 0 <= result <= 100 else None


def _kind(code, table):
    return next((kind for kind, codes in table.items() if code in codes), "unknown")


def _object(item):
    if not isinstance(item, dict):
        raise ValueError("天气响应格式异常")
    return item


def _measure(item, key, multiplier=1):
    return _num(_object(item.get(key) or {}).get("value"), multiplier)


def _tables(payload, key):
    # Open-Meteo 按列返回；可选列缺失时按时间戳保留该行，其余数值视为未知。
    table = _object(payload[key])
    times = table["time"]
    if not isinstance(times, list) or len(times) > 96:
        raise ValueError("天气时间轴异常")
    for i in range(len(times)):
        yield {k: col[i] for k, col in table.items() if isinstance(col, list) and i < len(col)}


VARIABLES = (
    "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,precipitation,"
    "rain,snowfall,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,"
    "precipitation_probability,visibility,pressure_msl,uv_index"
)


def _meteo_point(row):
    value = _object(row).get
    condition = _kind(value("weather_code"), WMO_CODES)
    rain, snow = _num(value("rain")) or 0, _num(value("snowfall")) or 0
    if condition in ("rain", "showers", "snow") and rain > 0 and snow > 0:
        condition = "sleet"
    return {
        "time": _local(row["time"]), "condition": condition,
        "temp": _num(value("temperature_2m")), "feels": _num(value("apparent_temperature")),
        "humidity": _pct(value("relative_humidity_2m")), "wind": _num(value("wind_speed_10m")),
        "direction": _num(value("wind_direction_10m")), "gust": _num(value("wind_gusts_10m")),
        "cloud": _pct(value("cloud_cover")), "precip": _num(value("precipitation")),
        "precipMinutes": _num(value("interval", 3600), 1 / 60),
        "probability": _pct(value("precipitation_probability")),
        "visibility": _num(value("visibility"), .001), "pressure": _num(value("pressure_msl")),
        "uv": _num(value("uv_index")),
    }


def _q_point(row):
    value = _object(row).get
    wind = _object(value("wind") or {})
    precip = _object(value("precipitation") or {})
    condition = _kind(int(_object(value("condition") or {}).get("code") or 999), Q_CODES)
    if precip.get("type") == "mixed":
        condition = "sleet"
    return {
        "time": _local(value("validTime") or value("forecastTime")), "condition": condition,
        "temp": _measure(row, "temperature"), "feels": _measure(row, "feelsLike"),
        "humidity": _pct(value("humidity"), 100), "cloud": _pct(value("cloudCover"), 100),
        "wind": _measure(wind, "speed"), "gust": _measure(row, "windGust"),
        "direction": _num(_object(wind.get("direction") or {}).get("degree")),
        "precip": _measure(precip, "amount"), "precipMinutes": 60,
        "probability": _pct(precip.get("probability"), 100),
        "visibility": _measure(row, "visibility", .001),
        "pressure": _measure(row, "pressure"), "uv": _num(value("uvIndex")),
    }


def _day(date, low, high, rise, setting):
    return {
        "date": _local(date)[:10], "min": _num(low), "max": _num(high),
        "sunrise": _local(rise) if rise else None, "sunset": _local(setting) if setting else None,
    }


async def _fetch(client, url, params, headers=None):
    # 固定来源，不接受访客提供的 URL。禁用跳转，限制解压后可读取的数据量。
    async with client.stream("GET", url, params=params, headers=headers, follow_redirects=False) as reply:
        reply.raise_for_status()
        buf = bytearray()
        async for chunk in reply.aiter_bytes(chunk_size=16384):
            if len(buf) + len(chunk) > 256 * 1024:
                raise ValueError("天气数据过大")
            buf.extend(chunk)
        return _object(json.loads(buf))


async def _open_meteo(client, forecast, days):
    # 不使用任何和风凭据。当前天气是模式估计，非实测站数据。
    params = {"latitude": LAT, "longitude": LON, "timezone": "Asia/Shanghai",
              "wind_speed_unit": "ms", "forecast_days": 3, "current": VARIABLES}
    if forecast:
        params["hourly"] = VARIABLES
    if days:
        params["daily"] = "temperature_2m_min,temperature_2m_max,sunrise,sunset"
    data = await _fetch(client, METEO, params)
    result = {"source": "Open-Meteo", "sourceUrl": "https://open-meteo.com/",
              "current": _meteo_point(data["current"])}
    if forecast:
        result["hourly"] = [_meteo_point(row) for row in _tables(data, "hourly")]
    if days:
        result["daily"] = [_day(row["time"], row.get("temperature_2m_min"), row.get("temperature_2m_max"),
                                row.get("sunrise"), row.get("sunset")) for row in _tables(data, "daily")]
    return result


async def _qweather(client, host, key, forecast, days):
    if not re.fullmatch(r"[a-z0-9-]+\.qweatherapi\.com", host):
        raise ValueError("无效的和风专属主机")
    endpoints = {"current": {}}
    if forecast:
        # 为网络异常时的历史缓存预留几小时，界面始终只展示未来 24 小时。
        endpoints["hourly"] = {"hours": 32}
    if days:
        endpoints["daily"] = {"days": 3}
    requests = [_fetch(client, f"https://{host}/weather/v1/{kind}/{LAT}/{LON}",
                       {**params, "localTime": "true", "lang": "zh"}, {"X-QW-Api-Key": key})
                for kind, params in endpoints.items()]
    responses = await asyncio.gather(*requests, return_exceptions=True)
    for result in responses:
        if isinstance(result, BaseException):
            raise result
    data = dict(zip(endpoints, responses))
    result = {"source": "和风天气", "sourceUrl": Q_ATTRIBUTION, "current": _q_point(data["current"])}
    # 固定可点击来源。各端点另有声明时，跟着相应的缓存保留原文，交给页面作纯文本展示。
    result["_credits"] = {}
    for kind, document in data.items():
        credits = _object(document.get("metadata") or {}).get("attributions") or []
        if not isinstance(credits, list) or not all(isinstance(item, str) for item in credits):
            raise ValueError("天气归因信息异常")
        result["_credits"][kind] = credits
    if forecast:
        result["hourly"] = [_q_point(row) for row in data["hourly"]["hours"]]
    if days:
        result["daily"] = []
        for row in data["daily"]["days"]:
            astro = _object(_object(row).get("astro") or {})
            result["daily"].append(_day(
                row["forecastStartTime"], _measure(row, "temperatureMin"),
                _measure(row, "temperatureMax"), astro.get("sunrise"), astro.get("sunset")))
    return result


def _check_timeline(rows, key, step):
    # 只在刷新时检查一次，避免缺失或重复时段导致 24 小时播放错位。
    if not rows:
        raise ValueError("空天气时间轴")
    previous = None
    for row in rows:
        instant = datetime.fromisoformat(row[key])
        if instant.minute or (previous is not None and instant - previous != step):
            raise ValueError("天气时间轴不连续")
        previous = instant


def _window(data, now, stale=False):
    """缓存期间也按杭州自然小时、自然日滑动截取，不能把过去的预报标为未来。"""
    current = data["current"]
    observed = current["time"]
    age = now - datetime.fromisoformat(observed)
    if current["temp"] is None or age > MAX_AGE or age < -timedelta(minutes=20):
        raise ValueError("无可用的当前天气")
    today = now.date().isoformat()
    moment = now.isoformat(timespec="minutes")
    hours = [row for row in data["hourly"] if row["time"] > moment][:24]
    days = [day for day in data["daily"] if day["date"] >= today][:2]
    if not stale and (len(hours) != 24 or len(days) != 2 or days[0]["date"] != today or
                      datetime.fromisoformat(hours[0]["time"]) > now + timedelta(hours=1)):
        raise ValueError("天气预报不完整")
    credits = data.get("_credits", {})
    return {"source": data["source"], "sourceUrl": data["sourceUrl"],
            "attributions": list(dict.fromkeys(item for values in credits.values() for item in values)),
            "current": current, "observedAt": observed, "stale": stale or age > timedelta(hours=1),
            "hourly": hours, "daily": days}


class WeatherCache:
    """每个应用进程一个固定大小的缓存，首位用户更新，其他协程共享结果。"""

    def __init__(self):
        self.lock = asyncio.Lock()
        self.snapshot = None
        self.refresh_at = self.hourly_at = self.daily_at = 0
        self.failed = False

    async def _load(self, now, tick):
        host = os.getenv("QWEATHER_API_HOST", "").lower().strip().removeprefix("https://").rstrip("/")
        key = os.getenv("QWEATHER_API_KEY", "").strip()
        providers = ("和风天气", "Open-Meteo") if host and key else ("Open-Meteo",)
        async with httpx.AsyncClient(timeout=httpx.Timeout(4, connect=3)) as client:
            for provider in providers:
                old = self.snapshot if self.snapshot and self.snapshot["source"] == provider else {}
                hours = not old or tick >= self.hourly_at
                days = not old or tick >= self.daily_at or old["daily"][0]["date"] != now.date().isoformat()
                try:
                    async with asyncio.timeout(5):
                        updates = (await _qweather(client, host, key, hours, days) if provider == "和风天气"
                                   else await _open_meteo(client, hours, days))
                    if hours:
                        _check_timeline(updates["hourly"], "time", timedelta(hours=1))
                    if days:
                        _check_timeline(updates["daily"], "date", timedelta(days=1))
                    data = {**old, **updates}
                    data["_credits"] = {**old.get("_credits", {}), **updates.get("_credits", {})}
                    result = _window(data, now)
                except SOURCE_ERRORS:
                    continue
                self.snapshot = data
                if hours:
                    self.hourly_at = tick + HOURLY_TTL
                if days:
                    self.daily_at = tick + DAILY_TTL
                self.refresh_at = min(tick + CURRENT_TTL, self.hourly_at, self.daily_at)
                self.failed = False
                return result
        raise ValueError("上游不可用")

    async def read(self):
        async with self.lock:
            tick, now = time.monotonic(), _now()
            if tick >= self.refresh_at:
                try:
                    return await self._load(now, tick)
                except SOURCE_ERRORS:
                    # 无缓存、超时和上游限流一律短暂退避。避免每名访客都重试。
                    self.refresh_at = tick + RETRY_IN
                    self.failed = True
            if self.snapshot:
                try:
                    return _window(self.snapshot, now, self.failed)
                except ValueError:
                    pass
            return None


@router.get("/api/v1/weather/hangzhou", response_model=HttpResponseSchema)
async def hangzhou_weather(request: Request, response: Response):
    state = request.app.state
    if not hasattr(state, "hangzhou_weather"):
        state.hangzhou_weather = WeatherCache()
    data = await state.hangzhou_weather.read()
    if data is None:
        response.status_code = 503
        response.headers.update({"Cache-Control": "no-store", "Retry-After": str(RETRY_IN)})
        return HttpResponseSchema(code=503, msg="暂时无法获取杭州天气，请稍后再试。")
    response.headers["Cache-Control"] = "public, max-age=60"
    return HttpResponseSchema(code=0, msg="success", data=data)
