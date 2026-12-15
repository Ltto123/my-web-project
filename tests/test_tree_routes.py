"""心愿树接口回归。每个用例独立建库，使用进程内 ASGI 客户端。"""
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
from io import BytesIO
from math import hypot
import os
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, PngImagePlugin
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
with patch.dict(os.environ, {"JWT_SECRET_KEY": "tree-standalone-test-only"}):
    from backend import models, tree_routes
    from backend.auth import create_access_token


API = "/api/v1/trees"
SAMPLE = {"kind": "puppy", "x": 0.25, "y": 0.73, "nickname": "小狗"}


def image(color="green", fmt="PNG", size=(24, 24)):
    payload = BytesIO()
    info = PngImagePlugin.PngInfo()
    info.add_text("label", "private-metadata")
    Image.new("RGBA", size, color).save(payload, fmt, pnginfo=info)
    return f"data:image/{fmt.lower()};base64,{base64.b64encode(payload.getvalue()).decode()}"


def pixel(raw):
    with Image.open(BytesIO(raw)) as im:
        return im.convert("RGB").getpixel((0, 0))


class WishTreeTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.page = Path(folder.name, "index.html")
        self.page.write_text("<title>心愿圣诞树</title>", encoding="utf-8")
        self.engine = create_engine(
            "sqlite:///" + Path(folder.name, "tree.db").as_posix(), connect_args={"check_same_thread": False}
        )
        self.addCleanup(self.engine.dispose)
        event.listen(self.engine, "connect", models._set_sqlite_pragma)
        models.Base.metadata.create_all(self.engine)
        self.session = sessionmaker(bind=self.engine, autoflush=False)
        with self.session() as db:
            for name in ("alice", "bob"):
                db.add(models.UserModel(username=name, email=f"{name}@local", password_hash="unused"))
            db.commit()
        self.alice = {"Authorization": "Bearer " + create_access_token(1)}
        self.bob = {"Authorization": "Bearer " + create_access_token(2)}

        def test_db():
            with self.session() as db:
                yield db

        app = FastAPI()
        app.include_router(tree_routes.router)
        app.dependency_overrides[models.get_db] = test_db
        tree_routes._buckets.clear()
        self.client = self.enterContext(TestClient(app))

    def read(self, response):
        self.assertEqual(response.status_code, 200, response.text[:200])
        self.assertEqual(response.json()["code"], 0)
        self.assertIn("no-store", response.headers["cache-control"])
        return response.json()["data"]

    def create(self, **values):
        tree = self.read(self.client.post(API, headers=self.alice, json={"name": "圣诞夜", **values}))
        return f"{API}/{tree['code']}", tree

    def test_primary_tree_is_per_account_and_falls_back_without_publishing(self):
        with patch.object(tree_routes, "_now", side_effect=iter(range(90))):
            first, original = self.create()
            second, another = self.create(members_only=True)
            third, _ = self.create()
        self.assertTrue(original["primary"])
        self.assertFalse(another["primary"])
        self.assertTrue(self.read(self.client.post(API, headers=self.bob, json={}))["primary"])

        def mine():
            return self.read(self.client.get(API, headers=self.alice))

        trees = mine()
        self.assertEqual(trees[0]["path"], original["path"])
        self.assertTrue(next(t for t in trees if t["code"] == another["code"])["members_only"])
        # 旧树无需先补写设置，就能找回最早一棵树。
        with self.session() as db:
            self.assertIsNone(db.get(models.WishTreePreferencesModel, 1))
        self.assertEqual(self.client.patch(second, headers=self.bob, json={"primary": True}).status_code, 403)
        self.assertTrue(self.read(self.client.patch(second, headers=self.alice, json={"primary": True}))["primary"])
        self.assertFalse(self.read(self.client.get(second, headers=self.bob))["primary"])
        self.assertEqual(mine()[0]["code"], another["code"])
        selected, _ = self.create(primary=True)
        self.assertEqual(sum(t["primary"] for t in mine()), 1)
        self.assertEqual(mine()[0]["code"], selected.split("/")[-1])
        self.assertIsNone(self.read(self.client.get(API + "/featured")))
        self.read(self.client.delete(selected, headers=self.alice))
        self.assertEqual(mine()[0]["path"], original["path"])
        self.read(self.client.delete(first, headers=self.alice))
        self.assertEqual(mine()[0]["code"], another["code"])
        self.read(self.client.delete(second, headers=self.alice))
        with self.session() as db:
            self.assertEqual(db.query(models.WishTreeMembersOnlyModel).count(), 0)
        self.assertEqual(mine()[0]["code"], third.split("/")[-1])

    @patch.object(tree_routes, "BLOG_OWNER_USERNAME", "alice")
    def test_featured_is_opt_in_exclusive_and_independent_of_primary(self):
        def featured():
            return self.read(self.client.get(API + "/featured"))

        self.assertIsNone(featured())
        original, a = self.create()
        self.assertTrue(a["can_feature"])
        self.assertIsNone(featured())
        self.assertEqual(self.client.post(API, headers=self.bob, json={"featured": True}).status_code, 403)
        other = self.read(self.client.post(API, headers=self.bob, json={}))
        self.assertFalse(other["can_feature"])
        self.assertEqual(self.client.patch(API + "/" + other["code"], headers=self.bob,
                                           json={"featured": True}).status_code, 403)
        second, b = self.create(featured=True, invitation="仅详情可见", items=[SAMPLE])
        self.assertFalse(b["primary"])
        self.assertTrue(b["featured"])
        self.assertEqual(featured(), {key: b[key] for key in ("name", "scene", "path", "code")})
        public = self.read(self.client.get(second))
        self.assertTrue(public["featured"])
        self.assertFalse(public["can_feature"] or public["authenticated"])
        for name in ("", "bob"):
            with patch.object(tree_routes, "BLOG_OWNER_USERNAME", name):
                self.assertIsNone(featured())
        self.assertEqual(self.client.patch(second, headers=self.bob, json={"featured": False}).status_code, 403)
        self.read(self.client.patch(original, headers=self.alice, json={"featured": True}))
        self.assertEqual(featured()["code"], a["code"])
        self.assertFalse(self.read(self.client.get(second))["featured"])
        self.read(self.client.patch(second, headers=self.alice, json={"featured": False}))
        self.assertEqual(featured()["code"], a["code"])
        self.read(self.client.patch(original, headers=self.alice, json={"featured": False}))
        self.assertIsNone(featured())
        self.read(self.client.patch(second, headers=self.alice, json={"featured": True}))
        self.read(self.client.delete(second, headers=self.alice))
        self.assertIsNone(featured())

    def test_member_policy_preflight_and_second_check(self):
        url, tree = self.create(members_only=True)
        self.assertTrue(tree["members_only"])
        self.assertFalse(self.read(self.client.get(url))["authenticated"])
        self.assertTrue(self.read(self.client.get(url, headers=self.bob))["authenticated"])
        with patch.object(tree_routes, "_prepare", side_effect=AssertionError("未登录不应解码")):
            for headers in (None, {"Authorization": "Bearer invalid"}):
                self.assertEqual(self.client.post(url + "/items", json=SAMPLE, headers=headers).status_code, 401)
        visitor = self.read(self.client.post(url + "/items", json=SAMPLE, headers=self.bob))
        self.assertIn("undo_token", visitor)
        self.read(self.client.patch(url, headers=self.alice, json={"accepting": False}))
        for headers in (None, self.bob):
            self.assertEqual(self.client.post(url + "/items", json=SAMPLE, headers=headers).status_code, 403)
        self.assertNotIn("undo_token", self.read(self.client.post(url + "/items", json=SAMPLE, headers=self.alice)))
        self.read(self.client.patch(url, headers=self.alice, json={"accepting": True, "members_only": False}))
        self.assertFalse(self.read(self.client.get(url))["members_only"])
        prepare = tree_routes._prepare

        def change_rule(data):
            with self.session() as db:
                db.add(models.WishTreeMembersOnlyModel(tree_code=tree["code"]))
                db.commit()
            return prepare(data)

        with patch.object(tree_routes, "_prepare", side_effect=change_rule):
            self.assertEqual(self.client.post(url + "/items", json=SAMPLE).status_code, 401)
        self.assertEqual(len(self.read(self.client.get(url))["items"]), 2)

    def test_guest_privacy_and_single_use_withdrawal(self):
        url, _ = self.create()
        elsewhere, _ = self.create()
        private = self.read(self.client.post(url + "/items", json={**SAMPLE, "message": "我写的悄悄话"}))
        token = private["undo_token"]
        self.assertEqual(len(token), 43)
        self.assertTrue(private["private"])
        self.assertNotEqual(private["nickname"], SAMPLE["nickname"])
        gift = self.read(self.client.post(url + "/items", json={**SAMPLE, "gift": image()}, headers=self.bob))
        self.assertTrue(gift["private"])
        for headers in (None, self.alice, self.bob):
            reply = self.client.get(url, headers=headers)
            self.assertNotIn(token, reply.text)
            self.assertNotIn("undo_token", reply.text)
            for item in self.read(reply)["items"]:
                self.assertEqual(item["nickname"] == SAMPLE["nickname"], headers == self.alice)
        with self.session() as db:
            receipt = db.get(models.WishItemWithdrawalModel, private["id"])
            self.assertEqual(receipt.digest, hashlib.sha256(token.encode()).digest())
        self.read(self.client.patch(url, headers=self.alice, json={"accepting": False}))
        addr = url + "/items/" + private["id"] + "/withdraw"
        self.assertEqual(self.client.post(addr.replace(url, elsewhere), json={"token": token}).status_code, 404)
        self.assertEqual(self.client.post(addr, json={"token": gift["undo_token"]}).status_code, 403)
        self.assertEqual(self.client.post(addr, json={}).status_code, 422)
        self.assertEqual(self.client.post(addr, json={"token": "坏凭据"}).status_code, 422)
        self.read(self.client.post(addr, json={"token": token}))
        self.assertEqual(self.client.post(addr, json={"token": token}).status_code, 404)
        self.assertEqual([o["id"] for o in self.read(self.client.get(url))["items"]], [gift["id"]])
        self.read(self.client.delete(url, headers=self.alice))
        with self.session() as db:
            self.assertEqual(db.query(models.WishItemWithdrawalModel).count(), 0)

    @patch.object(tree_routes, "BLOG_OWNER_USERNAME", "alice")
    def test_owner_deletion_cleans_options_and_receipts(self):
        url, _ = self.create(primary=True, featured=True, members_only=True)
        self.read(self.client.post(url + "/items", headers=self.bob, json=SAMPLE))
        with self.session() as db:
            db.delete(db.get(models.UserModel, 1))
            db.commit()
            for model in (models.WishTreeModel, models.WishItemModel, models.WishTreePreferencesModel,
                          models.WishTreeMembersOnlyModel, models.WishItemWithdrawalModel):
                self.assertEqual(db.query(model).count(), 0)
            self.assertIsNotNone(db.get(models.UserModel, 2))
        self.assertIsNone(self.read(self.client.get(API + "/featured")))

    def test_create_invite_append_only_owner_edits(self):
        self.assertEqual(self.client.post(API, json={}).status_code, 401)
        self.assertEqual(self.client.get(API).status_code, 401)
        url, tree = self.create(items=[SAMPLE], invitation="挂个小挂件吧", seed=4294967295)
        self.assertRegex(tree["path"], r"^/t/[A-Za-z0-9_-]{12}$")
        self.assertTrue(tree["owner"])
        self.assertFalse(self.read(self.client.get(url))["owner"])
        self.assertEqual(self.client.get("/t/badcode").status_code, 404)
        with patch.object(tree_routes, "PAGE", self.page):
            page = self.client.get(tree["path"])
        self.assertEqual(page.status_code, 200)
        self.assertEqual(page.text, self.page.read_text(encoding="utf-8"))
        self.assertEqual(page.headers["referrer-policy"], "no-referrer")
        visitor = self.read(self.client.post(url + "/items", json={**SAMPLE, "message": "圣诞快乐！"}))
        self.assertNotIn("message", visitor)
        self.assertEqual(len(self.read(self.client.get(url))["items"]), 2)
        self.assertEqual(self.read(self.client.get(API, headers=self.bob)), [])
        mine = self.read(self.client.get(API, headers=self.alice))
        self.assertEqual(mine[0]["count"], 2)
        self.assertNotIn("items", mine[0])
        addr = url + "/items/" + visitor["id"]
        for path, patch_data in ((url, {"name": "改名"}), (addr, {"x": 0.6})):
            self.assertEqual(self.client.patch(path, headers=self.bob, json=patch_data).status_code, 403)
            self.assertEqual(self.client.delete(path, headers=self.bob).status_code, 403)
            self.assertEqual(self.client.delete(path).status_code, 401)
        moved = self.read(self.client.patch(addr, headers=self.alice, json={"x": 0.8, "rotation": 3}))
        self.assertEqual((moved["x"], moved["y"], moved["rotation"]), (0.8, SAMPLE["y"], 3))
        updated = self.read(self.client.patch(url, headers=self.alice, json={"accepting": False, "scene": "night"}))
        self.assertEqual(updated["name"], tree["name"])
        self.assertEqual(updated["seed"], tree["seed"])
        self.assertEqual(updated["scene"], "night")
        self.assertEqual(self.client.post(url + "/items", json=SAMPLE).status_code, 403)
        self.read(self.client.post(url + "/items", json=SAMPLE, headers=self.alice))
        self.read(self.client.delete(addr, headers=self.alice))
        self.assertEqual(self.client.post(addr + "/open", json={}).status_code, 404)
        self.read(self.client.delete(url, headers=self.alice))
        self.assertEqual(self.client.get(url).status_code, 404)
        with self.session() as db:
            self.assertEqual(db.query(models.WishItemModel).count(), 0)

    def test_sealed_private_quest_and_public_picture(self):
        now = 1798100000000
        letter = {
            **SAMPLE, "anonymous": True, "private": True, "unlock_at": now + 500,
            "message": "秘密祝福", "question": "那天喝了什么？", "hint": "是绿色的",
            "answer": "抹茶", "choices": ["抹茶", "芒果"], "image": image("red"), "gift": image("blue"),
        }
        with patch.object(tree_routes, "_now", return_value=now):
            url, tree = self.create(items=[letter])
            item = tree["items"][0]
            self.assertTrue(item["locked"] and item["has_gift"] and item["has_question"])
            addr = url + "/items/" + item["id"]
            public = self.client.get(item["image"])
            self.assertEqual(pixel(public.content), (255, 0, 0))
            self.assertNotIn(b"private-metadata", public.content)
            self.assertEqual(public.headers["x-content-type-options"], "nosniff")
            for headers in (None, self.alice, self.bob):
                view = self.client.get(url, headers=headers)
                for secret in ("nickname", "answer", "message", "hint", "question"):
                    self.assertNotIn(letter[secret], view.text)
                r = self.client.post(addr + "/open", headers=headers, json={"answer": "抹茶"})
                self.assertEqual(r.status_code, 423 if headers == self.alice else 403)
        with patch.object(tree_routes, "_now", return_value=now + 500):
            self.assertFalse(self.read(self.client.get(url))["items"][0]["can_open"])
            self.assertEqual(self.client.post(addr + "/open", headers=self.bob, json={"answer": "抹茶"}).status_code, 403)
            unlocked = self.read(self.client.get(url, headers=self.alice))["items"][0]
            self.assertEqual(unlocked["choices"], letter["choices"])
            self.assertNotIn("answer", unlocked)
            self.assertNotIn("gift", unlocked)
            self.assertEqual(self.client.post(addr + "/open", headers=self.alice, json={"answer": "芒果"}).status_code, 400)
            reward = self.read(self.client.post(addr + "/open", headers=self.alice, json={"answer": "抹茶"}))
            self.assertEqual(reward["message"], letter["message"])
            self.assertEqual(pixel(base64.b64decode(reward["gift"].split(",")[1])), (0, 0, 255))
        with self.session() as db:
            row = db.get(models.WishItemModel, item["id"])
            self.assertEqual(row.nickname, "匿名")
            self.assertNotEqual(row.answer_digest, letter["answer"].encode())

    def test_valid_webp_and_free_text_answer(self):
        url, _ = self.create()
        payload = {**SAMPLE, "image": image("red", "WEBP"), "message": "Hi", "private": False,
                   "question": "口令", "answer": "HoHoHo"}
        item = self.read(self.client.post(url + "/items", json=payload))
        picture = self.client.get(item["image"])
        self.assertEqual(picture.headers["content-type"], "image/webp")
        self.assertGreater(pixel(picture.content)[0], 220)
        cached = {"If-None-Match": picture.headers["etag"]}
        self.assertEqual(self.client.get(item["image"], headers=cached).status_code, 304)
        addr = url + "/items/" + item["id"] + "/open"
        self.assertEqual(self.client.post(addr, json={}).status_code, 400)
        self.assertEqual(self.read(self.client.post(addr, json={"answer": " hohoho "}))["message"], "Hi")
        other, _ = self.create()
        self.assertEqual(self.client.post(addr.replace(url, other), json={"answer": "hohoho"}).status_code, 404)
        self.assertEqual(self.client.get(item["image"].replace(url, other)).status_code, 404)
        self.read(self.client.delete(url, headers=self.alice))
        self.assertEqual(self.client.get(item["image"], headers=cached).status_code, 404)

    def test_reject_bad_inputs_no_partial_publish(self):
        invalid = [
            {"kind": "bad.html"}, {"private": 2}, {"x": -1}, {"scale": 11}, {"rotation": 361},
            {"unlock_at": -1}, {"message": "超" * 501}, {"question": "?"}, {"answer": "123"},
            {"question": "?", "choices": ["A", "B"], "answer": "C"},
            {"question": "?", "choices": ["A", "a"], "answer": "A"},
            {"gift": "javascript:bad"}, {"image": "data:image/png;base64,?"}, {"image": image(size=(385, 1))},
            {"image": image().replace("image/png", "image/webp")},
            {"image": "data:image/png;base64," + base64.b64encode(b"<svg/>").decode()},
        ]
        for change in invalid:
            with self.subTest(field=list(change)):
                body = {"name": "tree", "items": [SAMPLE, {**SAMPLE, **change}]}
                self.assertEqual(self.client.post(API, headers=self.alice, json=body).status_code, 422)
        self.assertEqual(self.read(self.client.get(API, headers=self.alice)), [])
        url, _ = self.create()
        chunks = iter([b'{"kind":"star"}', b" " * 280 * 1024])
        self.assertEqual(self.client.post(url + "/items", content=chunks).status_code, 413)
        self.assertEqual(self.client.post(url + "/items", content=b'{"kind":"star","x":NaN}').status_code, 422)
        self.assertEqual(self.read(self.client.get(url))["items"], [])

    def test_concurrent_appends_capacity_and_rate_limit(self):
        url, _ = self.create()
        with patch.object(tree_routes, "MAX_TREE_ITEMS", 4):
            with ThreadPoolExecutor(max_workers=5) as pool:
                results = list(pool.map(lambda i: self.client.post(url + "/items", json={**SAMPLE, "x": .25 + i/10}), range(5)))
        self.assertEqual(sorted(r.status_code for r in results), [200, 200, 200, 200, 409])
        rows = self.read(self.client.get(url))["items"]
        self.assertEqual(len({row["x"] for row in rows}), 4)
        item = self.read(self.client.post(url + "/items", json={**SAMPLE, "question": "密码", "answer": "1234"}))
        addr = url + "/items/" + item["id"] + "/open"
        for _ in range(12):
            self.assertEqual(self.client.post(addr, json={}).status_code, 400)
        self.assertEqual(self.client.post(addr, json={}).status_code, 429)

    def test_preflight_rejects_before_decoding_or_hashing(self):
        closed, _ = self.create(accepting=False)
        full, _ = self.create(items=[SAMPLE])
        data = {**SAMPLE, "image": image(), "question": "猜猜看", "answer": "圣诞快乐"}
        with patch.object(tree_routes, "_prepare", side_effect=AssertionError("不应处理图片和答案")):
            self.assertEqual(self.client.post(closed + "/items", json=data).status_code, 403)
            with patch.object(tree_routes, "MAX_TREE_ITEMS", 1):
                self.assertEqual(self.client.post(full + "/items", json=data).status_code, 409)
            with patch.object(tree_routes, "MAX_TREES_PER_OWNER", 2):
                r = self.client.post(API, headers=self.alice, json={"items": [data]})
                self.assertEqual(r.status_code, 409)

    def test_pause_after_preflight_is_respected(self):
        url, tree = self.create()
        prepare = tree_routes._prepare

        def pause_while_preparing(data):
            with self.session() as db:
                db.get(models.WishTreeModel, tree["code"]).accepting = False
                db.commit()
            return prepare(data)

        with patch.object(tree_routes, "_prepare", side_effect=pause_while_preparing):
            self.assertEqual(self.client.post(url + "/items", json=SAMPLE).status_code, 403)
        self.assertEqual(self.read(self.client.get(url))["items"], [])

    def test_two_friends_pick_the_same_branch_and_owner_can_move_back(self):
        url, _ = self.create()
        ready = threading.Barrier(2, timeout=5)
        prepare = tree_routes._prepare

        def simultaneous(data):
            item = prepare(data)
            ready.wait()
            return item

        with patch.object(tree_routes, "_prepare", side_effect=simultaneous):
            with ThreadPoolExecutor(max_workers=2) as pool:
                requests = [pool.submit(self.client.post, url + "/items", json={**SAMPLE, "scale": s})
                            for s in (0.55, 2.1)]
                results = [self.read(request.result()) for request in requests]
        stored = self.read(self.client.get(url))["items"]
        for result in results:
            self.assertTrue(result.pop("undo_token"))
        self.assertCountEqual(results, stored)
        distances = [hypot(p["x"] - SAMPLE["x"], p["y"] - SAMPLE["y"]) for p in stored]
        self.assertEqual(min(distances), 0)
        self.assertAlmostEqual(max(distances), (0.55 + 2.1) * .036, places=5)
        second = stored[distances.index(max(distances))]
        moved = self.read(self.client.patch(url + "/items/" + second["id"], headers=self.alice,
                                           json={"x": SAMPLE["x"], "y": SAMPLE["y"]}))
        self.assertEqual((moved["x"], moved["y"]), (SAMPLE["x"], SAMPLE["y"]))

    def test_corners_and_partial_moves_stay_on_tree(self):
        url, tree = self.create(items=[{**SAMPLE, "x": 0, "y": 0}])
        first = tree["items"][0]
        self.assertAlmostEqual(first["y"], .285 + .051 * .6)
        self.assertAlmostEqual(first["x"], .5 - (.075 + first["y"] * .42 - .051 * .52))

        guest = self.read(self.client.post(url + "/items", json={**SAMPLE, "x": 1, "y": 1, "rotation": 18}))
        self.assertAlmostEqual(guest["y"], .859 - .051 * .45)
        self.assertAlmostEqual(guest["x"], .5 + .419 - .051 * .45)
        address = url + "/items/" + guest["id"]
        # 只改大小也要按原坐标重新限位，移到树梢时可用的宽度会变窄。
        larger = self.read(self.client.patch(address, headers=self.alice, json={"scale": 3}))
        radius = .051 * 3
        self.assertAlmostEqual(larger["y"], .859 - radius * .45)
        self.assertAlmostEqual(larger["x"], .5 + (.075 + larger["y"] * .42 - radius * .52))
        moved = self.read(self.client.patch(address, headers=self.alice, json={"y": 0}))
        self.assertAlmostEqual(moved["y"], .285 + radius * .6)
        self.assertAlmostEqual(moved["x"], .5 + (.075 + moved["y"] * .42 - radius * .52))
        self.assertEqual((moved["scale"], moved["rotation"]), (3, 18))
        self.assertCountEqual(self.read(self.client.get(url))["items"], [first, moved])

    def test_initial_batch_moves_only_colliding_items_within_canopy(self):
        row = {**SAMPLE, "x": .5, "y": .35, "rotation": -12}
        payload = [{**row, "scale": s} for s in (2.1, .55, 1, .7, 1.3, .9)]
        _, tree = self.create(items=payload)
        placed = tree["items"]
        self.assertEqual(len(placed), len(payload))
        self.assertEqual((placed[0]["x"], placed[0]["y"]), (.5, .35))
        for i, pos in enumerate(placed):
            self.assertEqual(pos["rotation"], -12)
            radius = .051 * pos["scale"]
            self.assertTrue(.285 + radius * .6 <= pos["y"] <= .859 - radius * .45)
            half = min(.419 - radius * .45, .075 + pos["y"] * .42 - radius * .52)
            self.assertLessEqual(abs(pos["x"] - .5), half + 1e-10)
            for other in placed[:i]:
                self.assertGreaterEqual(hypot(pos["x"] - other["x"], pos["y"] - other["y"]),
                                        (pos["scale"] + other["scale"]) * .036)


if __name__ == "__main__":
    unittest.main()
