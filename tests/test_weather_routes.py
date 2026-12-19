"""天气接口使用模拟供应商和独立 FastAPI 应用，不接触实际数据库和网络。"""
import asyncio
from datetime import datetime, timedelta
import os
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
import httpx

from backend import weather_routes as weather


NOW = datetime(2026, 12, 19, 23, 45)
URL = "/api/v1/weather/hangzhou"


def _times(start, count, step):
    return [(start + step * n).isoformat(timespec="minutes") for n in range(count)]


def _meteo(now=NOW):
    midnight = now.replace(hour=0, minute=0)
    return {
        "current": {"time": now.isoformat(timespec="minutes"), "interval": 900, "temperature_2m": 0,
                    "apparent_temperature": -2, "relative_humidity_2m": 84, "weather_code": 71,
                    "visibility": 1450, "wind_direction_10m": 315, "wind_speed_10m": 2.2,
                    "precipitation": .2, "pressure_msl": 1001, "cloud_cover": 93},
        "hourly": {"time": _times(midnight, 72, timedelta(hours=1)), "temperature_2m": [0] * 72,
                   "weather_code": [73] * 72, "rain": [.1] * 72, "snowfall": [.3] * 72,
                   "precipitation_probability": [75] * 72},
        "daily": {"time": [d[:10] for d in _times(midnight, 3, timedelta(days=1))],
                  "temperature_2m_min": [-1, 2, 1], "temperature_2m_max": [3, 5, 7],
                  "sunrise": _times(midnight.replace(hour=6, minute=30), 3, timedelta(days=1)),
                  "sunset": _times(midnight.replace(hour=17, minute=20), 3, timedelta(days=1))},
    }


def _qweather(now=NOW):
    point = {"condition": {"code": "502"}, "temperature": {"value": 5}, "humidity": .78,
             "wind": {"direction": {"degree": 180}, "speed": {"value": 0}},
             "precipitation": {"amount": {"value": 0}, "probability": .2},
             "visibility": {"value": 2450}, "cloudCover": .08, "uvIndex": 1}
    midnight = now.replace(hour=0, minute=0) - timedelta(hours=8)
    return {
        "current": {**point, "validTime": (now - timedelta(hours=8)).isoformat() + "Z"},
        "hourly": {"hours": [{**point, "forecastTime": t + "Z"} for t in _times(
            (now - timedelta(hours=8)).replace(minute=0), 26, timedelta(hours=1))]},
        "daily": {"days": [{"forecastStartTime": t + "Z",
                            "temperatureMin": {"value": -1}, "temperatureMax": {"value": 5},
                            "astro": {"sunrise": (datetime.fromisoformat(t) + timedelta(hours=7)).isoformat() + "Z"}}
                           for t in _times(midnight, 3, timedelta(days=1))]},
    }


class WeatherTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.now = NOW
        self.tick = 10_000
        self.handler = lambda req: httpx.Response(200, json=_meteo(self.now))
        self.enterContext(patch.dict(os.environ, QWEATHER_API_HOST="", QWEATHER_API_KEY=""))
        self.enterContext(patch.object(weather, "_now", side_effect=lambda: self.now))
        self.enterContext(patch.object(weather, "time")).monotonic.side_effect = lambda: self.tick
        original = httpx.AsyncClient

        async def send(request):
            self.calls.append(request)
            return self.handler(request)

        def mock(**kw):
            return original(transport=httpx.MockTransport(send), trust_env=False, **kw)

        self.enterContext(patch.object(weather.httpx, "AsyncClient", side_effect=mock))
        app = FastAPI()
        app.include_router(weather.router)
        self.client = self.enterContext(TestClient(app))

    def data(self, url=URL):
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["code"], 0)
        return response.json()["data"]

    def advance(self, minutes):
        self.tick += minutes * 60
        self.now += timedelta(minutes=minutes)

    def prefer_qweather(self):
        os.environ.update(QWEATHER_API_HOST="abc123.qweatherapi.com", QWEATHER_API_KEY="sample-test-key")

    def test_west_lake_only_and_units(self):
        data = self.data(URL + "?latitude=0&longitude=0&host=https://example.org")
        self.assertEqual(len(self.calls), 1)
        request = self.calls[0]
        self.assertEqual(request.url.host, "api.open-meteo.com")
        self.assertEqual(request.url.params["latitude"], weather.LAT)
        self.assertEqual(request.url.params["longitude"], weather.LON)
        self.assertEqual(request.url.params["wind_speed_unit"], "ms")
        self.assertEqual(request.url.params["timezone"], "Asia/Shanghai")
        self.assertNotIn("X-QW-Api-Key", request.headers)
        self.assertEqual(data["source"], "Open-Meteo")
        self.assertFalse(data["stale"])
        self.assertEqual(data["observedAt"], "2026-12-19T23:45")
        self.assertEqual(data["current"], {
            "time": "2026-12-19T23:45", "temp": 0, "feels": -2, "condition": "snow",
            "wind": 2.2, "direction": 315, "gust": None, "visibility": 1.45, "pressure": 1001,
            "humidity": 84, "precip": .2, "precipMinutes": 15, "probability": None, "cloud": 93, "uv": None,
        })
        self.assertEqual(len(data["hourly"]), 24)
        self.assertEqual(data["hourly"][0]["time"], "2026-12-20T00:00")
        self.assertEqual(data["hourly"][-1]["time"], "2026-12-20T23:00")
        self.assertEqual(data["hourly"][0]["condition"], "sleet")
        self.assertEqual(data["hourly"][0]["probability"], 75)
        self.assertEqual(data["hourly"][0]["precipMinutes"], 60)
        self.assertEqual(data["daily"][1]["sunrise"], "2026-12-20T06:30")

    def test_cached_midnight_rollover_and_expiry(self):
        self.data()
        self.advance(20)
        tomorrow = self.data()
        self.assertEqual(tomorrow["daily"][0]["date"], "2026-12-20")
        self.assertEqual(tomorrow["hourly"][0]["time"], "2026-12-20T01:00")
        self.assertEqual(len(self.calls), 1)
        self.advance(10)
        self.data()
        self.assertNotIn("hourly", self.calls[1].url.params)
        self.assertIn("daily", self.calls[1].url.params)
        self.advance(30)
        self.data()
        self.assertIn("hourly", self.calls[2].url.params)
        self.assertNotIn("daily", self.calls[2].url.params)

    def test_qweather_host_header_units_timezone_and_sources(self):
        self.prefer_qweather()

        def qweather(req):
            self.assertEqual(req.url.host, "abc123.qweatherapi.com")
            self.assertEqual(req.headers["X-QW-Api-Key"], "sample-test-key")
            self.assertNotIn("sample-test-key", str(req.url))
            kind = req.url.path.split("/")[3]
            data = _qweather(self.now)[kind]
            data["metadata"] = {"attributions": [weather.Q_ATTRIBUTION, "来源-" + kind]}
            return httpx.Response(200, json=data)

        self.handler = qweather
        data = self.data()
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(data["source"], "和风天气")
        self.assertNotIn("sample-test-key", str(data))
        self.assertEqual(data["observedAt"], "2026-12-19T23:45")
        self.assertEqual(data["current"]["condition"], "haze")
        self.assertEqual(data["current"]["visibility"], 2.45)
        self.assertEqual(data["current"]["wind"], 0)
        self.assertEqual(data["current"]["humidity"], 78)
        self.assertEqual(data["current"]["cloud"], 8)
        self.assertEqual(data["hourly"][0]["probability"], 20)
        self.assertEqual(data["daily"][0]["date"], "2026-12-19")
        self.assertEqual(data["daily"][0]["sunrise"], "2026-12-19T07:00")
        self.assertEqual(data["attributions"], [weather.Q_ATTRIBUTION, "来源-current", "来源-hourly", "来源-daily"])
        self.advance(31)
        self.assertEqual(self.data()["attributions"], data["attributions"])
        self.assertEqual(len(self.calls), 5)  # 次日刷新实况和日预报，逐时数据尚有效。

    def test_fallback_does_not_forward_credentials(self):
        self.prefer_qweather()
        self.handler = lambda req: (httpx.Response(403) if req.url.host.endswith(".qweatherapi.com")
                                    else httpx.Response(200, json=_meteo()))
        self.assertEqual(self.data()["source"], "Open-Meteo")
        self.assertNotIn("X-QW-Api-Key", self.calls[-1].headers)
        self.assertNotIn("sample-test-key", str(self.calls[-1].url))

    def test_invalid_host_cannot_receive_key(self):
        self.prefer_qweather()
        os.environ.update(QWEATHER_API_HOST="abc.qweatherapi.com@untrusted.example")
        self.assertEqual(self.data()["source"], "Open-Meteo")
        self.assertEqual(len(self.calls), 1)
        self.assertNotIn("X-QW-Api-Key", self.calls[0].headers)

    def test_failure_is_bounded_and_no_simulated_weather(self):
        self.handler = lambda req: httpx.Response(200, json={"current": {}})
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["code"], 503)
        self.assertIsNone(response.json()["data"])
        self.assertIn("Retry-After", response.headers)
        self.assertEqual(self.client.get(URL).status_code, 503)
        self.assertEqual(len(self.calls), 1)
        self.advance(3)
        self.handler = lambda req: httpx.Response(200, json=_meteo(self.now))
        self.assertFalse(self.data()["stale"])

    def test_outage_expires_stale_result(self):
        fresh = self.data()

        def timeout(req):
            raise httpx.ReadTimeout("upstream timeout")

        self.handler = timeout
        self.advance(31)
        cached = self.data()
        self.assertTrue(cached["stale"])
        self.assertEqual(cached["observedAt"], fresh["observedAt"])
        self.advance(330)
        self.assertEqual(self.client.get(URL).status_code, 503)

    def test_time_checks_and_bad_forecast_keep_last_valid_snapshot(self):
        trusted = self.data()
        self.advance(61)
        invalid = _meteo(self.now)
        invalid["hourly"]["time"][2] = invalid["hourly"]["time"][1]
        self.handler = lambda req: httpx.Response(200, json=invalid)
        stale = self.data()
        self.assertTrue(stale["stale"])
        self.assertEqual(stale["current"], trusted["current"])
        self.assertEqual(stale["hourly"][0]["time"], "2026-12-20T01:00")
        self.advance(3)
        self.handler = lambda req: httpx.Response(200, json=_meteo(self.now))
        self.assertFalse(self.data()["stale"])

    def test_unknown_data_stays_unknown(self):
        payload = _meteo()
        payload["current"].update(relative_humidity_2m=101, cloud_cover=-5, weather_code=777)
        self.handler = lambda req: httpx.Response(200, json=payload)
        point = self.data()["current"]
        self.assertIsNone(point["humidity"])
        self.assertIsNone(point["cloud"])
        self.assertEqual(point["condition"], "unknown")

    def test_future_weather_is_not_presented_as_now(self):
        payload = _meteo()
        payload["current"]["time"] = (NOW + timedelta(hours=4)).isoformat()
        self.handler = lambda req: httpx.Response(200, json=payload)
        self.assertEqual(self.client.get(URL).status_code, 503)

    def test_single_flight(self):
        async def concurrent():
            shared = weather.WeatherCache()
            rows = await asyncio.gather(*(shared.read() for _ in range(30)))
            self.assertEqual(len(self.calls), 1)
            self.assertTrue(all(row and row["observedAt"] == rows[0]["observedAt"] for row in rows))
        asyncio.run(concurrent())

    def test_equal_humidity_does_not_guess_fog_or_haze(self):
        for code, expected in ((0, "clear"), (1, "partly"), (2, "cloudy"), (3, "overcast"), (45, "fog"),
                               (65, "rain"), (85, "snow"), (67, "ice"), (81, "showers"), (99, "storm"),
                               (999, "unknown")):
            row = weather._meteo_point({"time": NOW.isoformat(), "weather_code": code, "relative_humidity_2m": 95})
            self.assertEqual(row["condition"], expected)
        for code, expected in ((404, "sleet"), (501, "fog"), (511, "haze"), (303, "storm"), (999, "unknown")):
            row = weather._q_point({"validTime": NOW.isoformat(), "humidity": .95, "condition": {"code": str(code)}})
            self.assertEqual(row["condition"], expected)


if __name__ == "__main__":
    unittest.main()
