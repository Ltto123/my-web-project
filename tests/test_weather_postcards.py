"""使用独立临时 SQLite 和进程内 ASGI 客户端测试天气明信片。"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


API = "/api/v1/weather/cards"
SCENE = {
    "hour": 17.25, "daylight": 0.29, "direction": 45, "sun": 0, "cloud": 94, "sunset": 15,
    "stars": 0, "moon": 20, "rainbow": 0, "rain": 0, "snow": 71.5,
    "cover": 44, "wind": 36, "fog": 11, "haze": 0, "lightning": 0,
    "leaves": 0, "petals": 0, "aurora": 0, "meteors": 3, "flies": 0,
    "lanterns": 2, "dust": 0, "blueSnow": 5, "lotus": 0,
    "season": "winter", "sound": "auto",
}
CARD = {"text": "杭州下雪了。分你一点我这里的冬天。", "scene": SCENE}


class WeatherCardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # 避免在收集测试时用内存连接覆盖其他套件的临时文件数据库。
        with patch.dict(os.environ, DATABASE_URL="sqlite:///:memory:", PYTHON_DOTENV_DISABLED="1"):
            from backend import models, postcard_routes, weather_postcards
        cls.models, cls.cards, cls.postcards = models, weather_postcards, postcard_routes

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        engine = create_engine("sqlite:///" + Path(folder.name, "cards.db").as_posix(),
                               connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        event.listen(engine, "connect", self.models._set_sqlite_pragma)
        self.models.Base.metadata.create_all(engine)
        self.session = sessionmaker(bind=engine, autoflush=False)

        def test_db():
            with self.session() as db:
                yield db

        app = FastAPI()
        app.include_router(self.postcards.router)
        app.include_router(self.cards.router)
        app.dependency_overrides[self.models.get_db] = test_db
        self.client = self.enterContext(TestClient(app))

    def data(self, response):
        self.assertEqual(response.status_code, 200, response.text[:100])
        self.assertIn("no-store", response.headers["cache-control"])
        self.assertEqual(response.json()["code"], 0)
        return response.json()["data"]

    def share(self, card):
        data = self.data(self.client.post(API, json=card))
        code = data["code"]
        self.assertRegex(code, r"^[A-Za-z0-9_-]{12}$")
        self.assertEqual(data, {"code": code, "path": f"/#weather-card={code}"})
        return code

    def test_read_exact_scene_and_preserve_old_links(self):
        code = self.share(CARD)
        for update in ({"hour": 24}, {"daylight": 0}, {"season": "summer"}, {"sound": "thunder"},
                       {"direction": 360, "fog": 100}):
            with self.subTest(update=update):
                variant = {**CARD, "scene": {**SCENE, **update}}
                other = self.share(variant)
                self.assertNotEqual(code, other)
                self.assertEqual(self.data(self.client.get(f"{API}/{other}")), variant)
        self.assertEqual(self.data(self.client.get(f"{API}/{code}")), CARD)
        self.assertEqual(self.client.put(f"{API}/{code}", json=CARD).status_code, 405)
        for bad in ["bad", "a" * 13, "bad.12345678", "not_a_card__"]:
            self.assertEqual(self.client.get(f"{API}/{bad}").status_code, 404)

    def test_isolated_from_regular_postcards(self):
        # 即使两类卡片的短码碰巧相同，也不能相互覆盖或返回另一份数据。
        old = {"text": "明信片", "effect": 2, "scene": 4, "sound": 1, "post_id": 0}
        old_code = self.client.post("/api/v1/postcards", json=old).json()["data"]["code"]
        with patch.object(self.cards.secrets, "token_urlsafe", return_value=old_code):
            self.assertEqual(self.share(CARD), old_code)
        self.assertEqual(self.data(self.client.get(f"/api/v1/postcards/{old_code}")), old)
        self.assertEqual(self.data(self.client.get(f"{API}/{old_code}")), CARD)

    def test_missing_daylight_uses_the_same_default_as_explicit_half(self):
        scene = SCENE.copy()
        del scene["daylight"]
        code = self.share({**CARD, "scene": scene})
        normal = {**CARD, "scene": {**scene, "daylight": 0.5}}
        self.assertEqual(self.share(normal), code)
        self.assertEqual(self.data(self.client.get(f"{API}/{code}")), normal)

    def test_invalid_input_no_storage_or_details(self):
        invalid = [
            {**CARD, "text": text}
            for text in ("", "🌨" * 61, " \u3000", "\u200d", "\ufeff", "a\x00b", "a\nb",
                         "a\u2028b", "a\u202eb", "a\u0085b", None, 8)
        ]
        invalid.extend([{**CARD, "user_id": 8}, {**CARD, "scene": {}}, {"scene": SCENE}])
        for key, value in (
            ("hour", 24.01), ("direction", -1), ("direction", 361), ("wind", True),
            ("daylight", 1.1), ("daylight", -1), ("daylight", "0.7"),
            ("snow", "1"), ("blueSnow", 101), ("lightning", -1), ("sun", float("nan")),
            ("rain", float("inf")), ("sound", "audio.mp3"), ("season", "sky"),
            ("user", "hidden"), ("temp", 1), ("audio", "data:audio/mpeg;base64,"),
        ):
            invalid.append({**CARD, "scene": {**SCENE, key: value}})
        for card in invalid:
            with self.subTest(card=card):
                response = self.client.post(API, content=json.dumps(card))
                self.assertEqual(response.status_code, 422)
                self.assertNotIn("hidden", response.text)
        with self.session() as db:
            self.assertEqual(db.query(self.cards.WeatherPostcardModel).count(), 0)

    def test_bounded_request_accepts_escaped_emoji(self):
        card = {**CARD, "text": "🌨" * 60}
        raw = json.dumps(card).encode()
        self.assertEqual(self.client.post(API, content=iter([raw, b" " * 2048])).status_code, 413)
        code = self.data(self.client.post(API, content=raw))["code"]
        self.assertEqual(self.data(self.client.get(f"{API}/{code}")), card)

    def test_parallel_creation_reuses_snapshot_even_when_rate_limited(self):
        alternate = {"scene": dict(reversed({**SCENE, "cover": 44.0}.items())), "text": CARD["text"]}
        with patch.object(self.cards, "MAX_NEW_PER_MINUTE", 1), ThreadPoolExecutor(4) as pool:
            codes = list(pool.map(self.share, [CARD, alternate] * 2))
            self.assertEqual(len(set(codes)), 1)
            blocked = self.client.post(API, json={**CARD, "text": "另一张"})
            self.assertEqual(blocked.status_code, 429)
            self.assertEqual(blocked.headers["retry-after"], "60")
            self.assertEqual(self.share(CARD), codes[0])
            with self.session() as db:
                self.assertEqual(db.query(self.cards.WeatherPostcardModel).count(), 1)

    def test_collision_never_overwrites_previous_card(self):
        code = self.share(CARD)
        with patch.object(self.cards.secrets, "token_urlsafe", return_value=code):
            self.assertEqual(self.client.post(API, json={**CARD, "text": "第二版"}).status_code, 503)
        self.assertEqual(self.data(self.client.get(f"{API}/{code}")), CARD)


if __name__ == "__main__":
    unittest.main()
