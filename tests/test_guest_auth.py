"""用独立 SQLite 和真实登录接口验证访客、密码、旧令牌失效与并发。"""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

import bcrypt
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
API = "/api/v1/auth/"
TREES = "/api/v1/trees"
ORIGINAL = "old-42"
PHRASE = "小小的信鸽在十月送来了三封蓝色信件"


class GuestAuthTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # main 导入时会执行建表与任务恢复，即使其他套件已导入 models 也不能碰真实数据库。
        bootstrap = create_engine("sqlite:///:memory:")
        cls.addClassCleanup(bootstrap.dispose)
        with patch.dict(os.environ, JWT_SECRET_KEY="isolated-passphrase-test-key",
                        PYTHON_DOTENV_DISABLED="1", DATABASE_URL="sqlite:///:memory:"):
            from backend import models, auth, auth_limits
            with patch.object(models, "engine", bootstrap), patch.object(models, "SessionLocal", sessionmaker(bootstrap)):
                from backend import main
        cls.main, cls.models, cls.auth, cls.limits = main, models, auth, auth_limits

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        engine = create_engine("sqlite:///" + Path(temp.name, "users.db").as_posix(),
                               connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        event.listen(engine, "connect", self.models._set_sqlite_pragma)
        self.models.Base.metadata.create_all(engine)
        self.db = sessionmaker(engine, autoflush=False)

        def local_db():
            with self.db() as db:
                yield db

        self.enterContext(patch.dict(self.main.app.dependency_overrides, {self.models.get_db: local_db}))
        self.enterContext(patch.dict(self.limits._attempts, clear=True))
        # 仍用真实 bcrypt 验证口令，降低仅本用例的计算成本。
        self.enterContext(patch.object(bcrypt, "gensalt", return_value=bcrypt.gensalt(rounds=4)))
        self.client = self.enterContext(TestClient(self.main.app))

    @staticmethod
    def headers(token):
        return {"Authorization": "Bearer " + token}

    def register(self, password=ORIGINAL, username="tester"):
        result = self.client.post(API + "register", json={"username": username, "password": password}).json()
        self.assertEqual(result["code"], 0)
        return result["data"]["user_id"]

    def login(self, password=ORIGINAL, username="tester"):
        return self.client.post(API + "login", json={"username": username, "password": password})

    def change(self, token, current=ORIGINAL, new=PHRASE):
        return self.client.post(API + "change-password", headers=self.headers(token),
                                json={"current_password": current, "new_password": new})

    def device(self, base="https://blog.ltto123.com"):
        return self.enterContext(TestClient(
            self.main.app, base_url=base, headers={"Origin": base, "X-Guest-Intent": "1"}))

    def guest(self, client, action="", *, token=None, body=None):
        return client.post(API + "guest" + action, headers=self.headers(token) if token else {}, json=body or {})

    def create_guest(self, client, nickname="小鹿"):
        result = self.guest(client, body={"nickname": nickname})
        self.assertEqual(result.status_code, 200)
        self.assertIn("no-store", result.headers["cache-control"])
        session = result.json()["data"]
        self.assertEqual(set(session), {"token", "user_id", "username", "is_guest", "charm"})
        self.assertIs(session["is_guest"], True)
        return session

    def transfer(self, client, session):
        response = self.guest(client, "/transfer", token=session["token"])
        self.assertIn("no-store", response.headers["cache-control"])
        info = response.json()["data"]
        self.assertEqual(info["expires_in"], 300)
        self.assertRegex(info["code"], r"^[0-9]{8}$")
        return info["code"]

    def redeem(self, client, code):
        return self.guest(client, "/redeem", body={"code": code})

    def test_guest_strict_origin_and_cookie_scope(self):
        for base in ("https://blog.ltto123.com", "http://127.0.0.1:12345"):
            client = self.device(base)
            path = API + "guest"
            for headers in ({"Origin": "https://other.example"}, {"Origin": "null"}, {"Origin": ""},
                            {"X-Guest-Intent": "0"}, {"Sec-Fetch-Site": "cross-site"}):
                self.assertEqual(client.post(path, json={"nickname": "小鹿"}, headers=headers).status_code, 403)
            res = self.guest(client, body={"nickname": "小鹿" if base.startswith("https:") else "小猫"})
            cookie = res.headers["set-cookie"].lower()
            self.assertIn("httponly", cookie)
            self.assertIn("samesite=lax", cookie)
            self.assertIn("path=/api/v1/auth/", cookie)
            self.assertIn("max-age=15552000", cookie)
            self.assertEqual("; secure" in cookie, base.startswith("https:"))
            self.assertNotIn("cookie", client.get(TREES).request.headers)
            self.assertEqual(client.post(path + "/resume", headers={"Origin": "https://bad.example"},
                                         json={}).status_code, 403)
            self.assertEqual(self.guest(client, "/resume").status_code, 200)
        remote = self.device("http://blog.ltto123.com")
        self.assertEqual(self.guest(remote, body={"nickname": "小兔"}).status_code, 403)
        self.assertEqual(self.client.post(API + "guest/resume", json={}).status_code, 403)

    def test_guest_cannot_take_existing_or_reserved_name(self):
        client = self.device()
        for name in ("a", "空" * 21, "  ", "名 字", "姓\n名", "\n姓名", "看\u200b不见"):
            self.assertEqual(self.guest(client, body={"nickname": name}).status_code, 422)
            legacy = self.client.post(API + "register", json={"username": name, "password": ORIGINAL})
            self.assertEqual(legacy.status_code, 422)
        with patch.object(self.main.guest_routes, "BLOG_OWNER_USERNAME", "Ltto123"), \
                patch.object(self.main, "BLOG_OWNER_USERNAME", "Ltto123"):
            for name in ("Ltto123", "ltto123", "Ｌｔｔｏ１２３", "   Ltto123", "Ltto_123"):
                self.assertEqual(self.guest(client, body={"nickname": name}).json()["code"], 10002)
                legacy = self.client.post(API + "register", json={"username": name, "password": ORIGINAL})
                self.assertEqual(legacy.json()["code"], 10002)
        self.register(username="  tester　")
        self.assertEqual(self.login().json()["code"], 0)
        self.assertEqual(self.guest(client, body={"nickname": "tester"}).json()["code"], 10002)
        guest = self.create_guest(client, " 小鹿　")
        self.assertEqual(guest["username"], "小鹿")
        duplicate = self.guest(self.device(), body={"nickname": "小鹿"})
        self.assertEqual(duplicate.json()["code"], 10002)
        self.assertNotIn("set-cookie", duplicate.headers)
        self.assertEqual(self.guest(client, body={"nickname": "小狗"}).status_code, 409)
        self.assertEqual(self.guest(client, "/resume").json()["data"]["user_id"], guest["user_id"])

    def test_charm_never_authenticates_and_cookie_only_stored_as_hash(self):
        client = self.device()
        info = self.create_guest(client)
        self.assertTrue(info["charm"])
        self.assertNotIn(info["charm"], str(jwt.get_unverified_claims(info["token"])))
        self.assertEqual(set(jwt.get_unverified_claims(info["token"])), {"sub", "sv", "exp", "did"})
        self.assertEqual(self.client.get(TREES, headers=self.headers(info["token"])).status_code, 200)
        for password in (info["charm"], self.auth.GUEST_PASSWORD, ORIGINAL):
            self.assertEqual(self.login(password, info["username"]).json()["code"], 10004)
        self.assertEqual(self.change(info["token"], info["charm"]).status_code, 403)
        self.assertEqual(self.guest(client, "/resume").json()["data"]["charm"], info["charm"])
        secret = client.cookies[self.main.guest_routes.COOKIE]
        with self.db() as db:
            device = db.query(self.models.GuestDeviceModel).one()
            self.assertNotIn(secret, info["token"])
            self.assertEqual(len(device.token_hash), 32)
            self.assertNotIn(secret.encode(), device.token_hash)
            self.assertEqual(db.get(self.models.UserModel, info["user_id"]).password_hash, self.auth.GUEST_PASSWORD)
            device.expires_at = 1
            db.commit()
        self.assertEqual(self.guest(client, "/resume").status_code, 401)
        self.assertEqual(self.client.get(TREES, headers=self.headers(info["token"])).status_code, 401)

    def test_transfer_replay_expiry_and_independent_device_logout(self):
        source, destination = self.device(), self.device()
        first = self.create_guest(source)
        with patch.object(self.main.guest_routes.secrets, "randbelow", return_value=123):
            invalidated = self.transfer(source, first)
            self.assertEqual(invalidated, "00000123")
        code = self.transfer(source, first)
        self.assertEqual(self.redeem(destination, invalidated).status_code, 400)
        second = self.redeem(destination, code).json()["data"]
        self.assertEqual((first["user_id"], first["charm"]), (second["user_id"], second["charm"]))
        self.assertNotEqual(first["token"], second["token"])
        self.assertEqual(self.redeem(self.device(), code).status_code, 400)
        self.assertEqual(self.guest(source, "/resume").status_code, 200)
        self.assertEqual(self.guest(source, "/leave").json()["code"], 0)
        self.assertNotIn(self.main.guest_routes.COOKIE, source.cookies)
        self.assertEqual(self.guest(source, "/resume").status_code, 401)
        self.assertEqual(self.client.get(TREES, headers=self.headers(first["token"])).status_code, 401)
        self.assertEqual(self.guest(destination, "/resume").status_code, 200)
        expired = self.transfer(destination, second)
        with self.db() as db:
            db.query(self.models.GuestTransferModel).one().expires_at = 1
            db.commit()
        self.assertEqual(self.redeem(source, expired).status_code, 400)
        recover = self.transfer(destination, second)
        self.guest(destination, "/leave")
        self.assertEqual(self.redeem(source, recover).json()["data"]["user_id"], first["user_id"])

    def test_logout_by_bearer_after_clearing_cookie(self):
        client = self.device()
        guest = self.create_guest(client)
        cookie_name = self.main.guest_routes.COOKIE
        old_secret = client.cookies[cookie_name]
        client.cookies.clear()
        self.assertEqual(self.guest(client, "/leave", token=guest["token"]).json()["code"], 0)
        self.assertEqual(self.client.get(TREES, headers=self.headers(guest["token"])).status_code, 401)
        client.cookies.set(cookie_name, old_secret)
        self.assertEqual(self.guest(client, "/resume").status_code, 401)

    def test_logout_bearer_does_not_revoke_other_cookie(self):
        a, b, c = self.device(), self.device(), self.device()
        first = self.create_guest(a)
        second = self.redeem(b, self.transfer(a, first)).json()["data"]
        third = self.create_guest(c, "小羊")
        for bearer, client, expected in ((first, b, second), (second, c, third)):
            result = self.guest(client, "/leave", token=bearer["token"])
            self.assertNotIn("set-cookie", result.headers)
            self.assertEqual(self.client.get(TREES, headers=self.headers(bearer["token"])).status_code, 401)
            self.assertEqual(self.guest(client, "/resume").json()["data"]["user_id"], expected["user_id"])
            self.assertEqual(self.client.get(TREES, headers=self.headers(expected["token"])).status_code, 200)
        self.assertEqual(self.guest(c, "/leave", token=third["token"]).json()["code"], 0)
        self.assertNotIn(self.main.guest_routes.COOKIE, c.cookies)

    def test_redeem_is_serialized_rate_limited_and_protects_local_guest(self):
        first, another = self.device(), self.device()
        source = self.create_guest(first)
        existing = self.create_guest(another, "小猫")
        code = self.transfer(first, source)
        self.assertEqual(self.redeem(another, code).status_code, 409)
        conflict = self.guest(another, "/upgrade", token=source["token"], body={"password": PHRASE})
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(self.guest(another, "/resume").json()["data"]["user_id"], existing["user_id"])
        clients = [self.device(), self.device()]
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda client: self.redeem(client, code), clients))
        self.assertCountEqual([item.status_code for item in results], [200, 400])
        with patch.object(self.limits, "_REDEEM_LIMIT", 3):
            self.assertEqual(self.redeem(self.device(), code).status_code, 429)
        for bad in ("１２３４５６７８", "123", 12345678, "123456789"):
            rejected = self.redeem(another, bad)
            self.assertEqual(rejected.status_code, 422)
            self.assertNotIn(str(bad), rejected.text)

    def test_racing_guest_creation_and_upgrade_have_one_winner(self):
        clients = [self.device(), self.device()]
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda c: self.guest(c, body={"nickname": "小鹿"}).json(), clients))
        self.assertCountEqual([r["code"] for r in results], [0, 10002])
        winner = next(i for i, r in enumerate(results) if r["code"] == 0)
        session = results[winner]["data"]
        peer = self.redeem(clients[1 - winner], self.transfer(clients[winner], session)).json()["data"]
        barrier = threading.Barrier(2, timeout=5)
        original = self.auth.hash_password

        def hold(password):
            value = original(password)
            barrier.wait()
            return value

        def upgrade(index):
            token = session["token"] if index == winner else peer["token"]
            return self.guest(clients[index], "/upgrade", token=token, body={"password": PHRASE + str(index)})

        with patch.object(self.auth, "hash_password", hold), ThreadPoolExecutor(2) as pool:
            upgraded = list(pool.map(upgrade, [0, 1]))
        self.assertCountEqual([r.status_code for r in upgraded], [200, 401])
        for i in range(2):
            self.assertEqual(self.login(PHRASE + str(i), "小鹿").json()["code"] == 0, upgraded[i].status_code == 200)

    def test_short_password_rules_for_registration_upgrade_and_change(self):
        client = self.device()
        guest = self.create_guest(client, "小鹿")
        self.register("abc123")
        ordinary = self.login("abc123").json()["data"]
        for bad in ("abc12", "      ", "abc\n123", "abc\r123", "abc\x00123", "密" * 24 + "a"):
            responses = (
                self.client.post(API + "register", json={"username": "new_user", "password": bad}),
                self.guest(client, "/upgrade", token=guest["token"], body={"password": bad}),
                self.change(ordinary["token"], "abc123", bad),
            )
            for response in responses:
                self.assertEqual(response.status_code, 422)
                self.assertNotIn(bad, response.text)
                if bad == "abc12":
                    self.assertIn("6 个字符", response.json()["detail"])
        upgraded = self.guest(client, "/upgrade", token=guest["token"], body={"password": "P4ss90"}).json()["data"]
        self.assertEqual((upgraded["username"], upgraded["user_id"]), ("小鹿", guest["user_id"]))
        login = self.login("P4ss90", "小鹿").json()["data"]
        self.assertEqual(self.change(login["token"], "P4ss90", "abc789").json()["code"], 0)
        self.assertNotEqual(self.login("P4ss90", "小鹿").json()["code"], 0)
        self.assertEqual(self.login("abc789", "小鹿").json()["data"]["user_id"], guest["user_id"])

    def test_upgrade_keeps_identity_and_invalidates_all_devices(self):
        first, second = self.device(), self.device()
        a = self.create_guest(first)
        b = self.redeem(second, self.transfer(first, a)).json()["data"]
        outstanding = self.transfer(first, a)
        for invalid in ("short", "密" * 25):
            rejected = self.guest(first, "/upgrade", token=a["token"], body={"password": invalid})
            self.assertEqual(rejected.status_code, 422)
            self.assertNotIn(invalid, rejected.text)
        self.assertEqual(self.guest(first, "/upgrade", body={"password": PHRASE}).status_code, 401)
        res = self.guest(first, "/upgrade", token=a["token"], body={"password": PHRASE})
        self.assertIn("no-store", res.headers["cache-control"])
        upgraded = res.json()["data"]
        self.assertIs(upgraded["is_guest"], False)
        for key in ("username", "user_id", "charm"):
            self.assertEqual(upgraded[key], a[key])
        self.assertNotIn(self.main.guest_routes.COOKIE, first.cookies)
        for device, info in [(first, a), (second, b)]:
            self.assertEqual(self.guest(device, "/resume").status_code, 401)
            self.assertEqual(self.client.get(TREES, headers=self.headers(info["token"])).status_code, 401)
        self.assertEqual(self.redeem(self.device(), outstanding).status_code, 400)
        self.assertEqual(self.client.get(TREES, headers=self.headers(upgraded["token"])).status_code, 200)
        self.assertEqual(self.guest(first, "/transfer", token=upgraded["token"]).status_code, 403)
        login = self.login(PHRASE, a["username"]).json()["data"]
        self.assertEqual(login["charm"], a["charm"])
        self.assertIs(login["is_guest"], False)
        changed = self.change(login["token"], PHRASE, PHRASE + "！").json()["data"]
        self.assertEqual(changed["charm"], a["charm"])
        with self.db() as db:
            self.assertEqual(db.query(self.models.GuestDeviceModel).count(), 0)
            self.assertEqual(db.query(self.models.GuestTransferModel).count(), 0)
            self.assertFalse(db.get(self.models.GuestProfileModel, a["user_id"]).is_guest)

    def test_switch_to_password_login_clears_prior_guest_and_delete_cascades(self):
        self.register()
        client = self.device()
        guest = self.create_guest(client)
        self.transfer(client, guest)
        signed = client.post(API + "login", json={"username": "tester", "password": ORIGINAL}).json()["data"]
        self.assertIs(signed["is_guest"], False)
        self.assertEqual(signed["charm"], "")
        self.assertEqual(self.guest(client, "/resume").status_code, 401)
        self.assertEqual(self.client.get(TREES, headers=self.headers(guest["token"])).status_code, 401)
        other = self.create_guest(client, "小猫")
        with self.db() as db:
            for uid in (guest["user_id"], other["user_id"]):
                db.delete(db.get(self.models.UserModel, uid))
            db.commit()
            for model in (self.models.GuestProfileModel, self.models.GuestDeviceModel, self.models.GuestTransferModel):
                self.assertEqual(db.query(model).count(), 0)

    def test_legacy_user_and_tokens_until_first_change(self):
        with self.db() as db:
            user = self.models.UserModel(username="tester", email="tester@local",
                                         password_hash=self.main.hash_password(ORIGINAL))
            db.add(user)
            db.commit()
            uid = user.id
        legacy = self.auth.create_access_token(uid)
        self.assertNotIn("sv", jwt.get_unverified_claims(legacy))
        self.assertEqual(self.client.get(TREES, headers=self.headers(legacy)).status_code, 200)
        ordinary = self.device()
        self.assertEqual(self.guest(ordinary, "/transfer", token=legacy).status_code, 403)
        self.assertEqual(self.guest(ordinary, "/upgrade", token=legacy, body={"password": PHRASE}).status_code, 403)
        other = self.login().json()["data"]["token"]
        changed = self.change(legacy)
        self.assertEqual(changed.status_code, 200)
        self.assertIn("no-store", changed.headers["cache-control"])
        info = changed.json()["data"]
        self.assertEqual((info["user_id"], info["username"]), (uid, "tester"))
        token = info["token"]
        self.assertEqual(set(jwt.get_unverified_claims(token)), {"sub", "exp", "sv"})
        for old in (legacy, other):
            self.assertEqual(self.client.get(TREES, headers=self.headers(old)).status_code, 401)
            self.assertEqual(self.change(old, PHRASE).status_code, 401)
        self.assertEqual(self.client.get(TREES, headers=self.headers(token)).status_code, 200)
        self.assertNotEqual(self.login().json()["code"], 0)
        self.assertEqual(self.login(PHRASE).json()["code"], 0)

    def test_register_exact_bytes_change_twice_and_reject_reused_user_id(self):
        password = "海" * 20 + "🌙" * 3
        self.assertEqual(len(password.encode()), 72)
        uid = self.register(password)
        token = self.login(password).json()["data"]["token"]
        another = self.register(username="another")
        peer = self.login(username="another").json()["data"]["token"]
        self.assertNotEqual(uid, another)
        first = self.change(token, password).json()["data"]["token"]
        second = self.change(first, PHRASE, password).json()["data"]["token"]
        self.assertNotEqual(first, second)
        for old in (token, first):
            self.assertEqual(self.client.get(TREES, headers=self.headers(old)).status_code, 401)
        self.assertEqual(self.client.get(TREES, headers=self.headers(peer)).status_code, 200)
        self.assertEqual(self.login(password).json()["code"], 0)
        with self.db() as db:
            db.delete(db.get(self.models.UserModel, another))
            db.commit()
            self.assertIsNone(db.get(self.models.UserSessionVersionModel, another))
        self.assertEqual(another, self.register(username="other"))
        self.assertEqual(self.client.get(TREES, headers=self.headers(peer)).status_code, 401)

    def test_invalid_credentials_and_validation_redaction(self):
        self.register(PHRASE)
        token = self.login(PHRASE).json()["data"]["token"]
        self.assertEqual(self.change("", PHRASE).status_code, 401)
        self.assertEqual(self.change(token, "incorrect-old").status_code, 403)
        self.assertEqual(self.change(token, PHRASE, PHRASE).status_code, 422)
        for bad in ("短密码", "密" * 25, " "*16, PHRASE + "\n"):
            response = self.change(token, PHRASE, bad)
            self.assertEqual(response.status_code, 422)
            self.assertNotIn(PHRASE, response.text)
            self.assertNotIn(bad, response.text)
        for route in ("login", "register"):
            response = self.client.post(API + route, json={"username": "tester", "password": PHRASE * 3})
            self.assertEqual(response.status_code, 422)
            self.assertNotIn(PHRASE, response.text)
        malformed = self.client.post(API + "change-password", headers=self.headers(token),
                                     content=b'{"current_password":"secret-unclosed')
        self.assertEqual(malformed.status_code, 422)
        self.assertNotIn("secret-unclosed", malformed.text)
        self.assertEqual(self.login(PHRASE).json()["code"], 0)

    def test_failed_logins_and_changes_share_bounded_counter(self):
        self.register()
        self.register(username="another")
        token = self.login().json()["data"]["token"]
        with patch.object(self.limits, "_ACCOUNT_LIMIT", 2):
            self.assertNotEqual(self.login("wrong").json()["code"], 0)
            self.assertEqual(self.change(token, "incorrect").status_code, 403)
            self.assertEqual(self.login().status_code, 429)
            self.assertEqual(self.change(token).status_code, 429)
            self.assertEqual(self.login(username="another").json()["code"], 0)
            with patch.object(self.limits, "_MAX_KEYS", 4):
                for i in range(8):
                    self.login(username=f"unknown-{i}")
                self.assertLessEqual(len(self.limits._attempts), 4)

    def test_single_line_rule_only_for_new_secrets(self):
        for password in (" " * 15, "a\rbcd123", "a\nbcd123", "a\x00bcd123"):
            response = self.client.post(API + "register", json={"username": "tester", "password": password})
            self.assertEqual(response.status_code, 422)
        legacy = " " * 15
        with self.db() as db:
            db.add(self.models.UserModel(username="tester", email="tester@local",
                                         password_hash=self.main.hash_password(legacy)))
            db.commit()
        token = self.login(legacy).json()["data"]["token"]
        self.assertEqual(self.change(token, legacy).status_code, 200)

    def test_bad_change_body_does_not_open_database(self):
        def unexpected_db():
            self.fail("请求体校验通过前不应申请数据库会话")

        with patch.dict(self.main.app.dependency_overrides, {self.models.get_db: unexpected_db}):
            response = self.client.post(API + "change-password", content=b"x" * 4097)
            self.assertEqual(response.status_code, 413)

    def test_inflight_reservation_at_last_attempt_and_cleanup(self):
        self.register()
        started, release = threading.Event(), threading.Event()
        original = self.main.verify_password

        def slow_verify(password, hashed):
            if password == ORIGINAL:
                started.set()
                self.assertTrue(release.wait(timeout=5))
            return original(password, hashed)

        with patch.object(self.limits, "_ACCOUNT_LIMIT", 2):
            self.assertNotEqual(self.login("wrong").json()["code"], 0)
            with patch.object(self.main, "verify_password", slow_verify), ThreadPoolExecutor(1) as pool:
                first = pool.submit(self.login)
                try:
                    self.assertTrue(started.wait(timeout=5))
                    self.assertEqual(self.login("wrong").status_code, 429)
                finally:
                    release.set()
                self.assertEqual(first.result().json()["code"], 0)
            self.assertFalse(self.limits._inflight)
            self.assertNotIn(("user", "tester"), self.limits._attempts)
            before = self.limits._attempts.copy()
            with patch.object(self.main, "verify_password", side_effect=RuntimeError("test")):
                with self.assertRaises(RuntimeError):
                    self.login()
            self.assertFalse(self.limits._inflight)
            self.assertEqual(self.limits._attempts, before)
            self.assertEqual(self.login().json()["code"], 0)

    def test_concurrent_changes_have_one_winner(self):
        self.register()
        token = self.login().json()["data"]["token"]
        phrases = [PHRASE + "甲", PHRASE + "乙"]
        barrier = threading.Barrier(2, timeout=5)
        original = self.main.hash_password

        def synchronized_hash(password):
            result = original(password)
            barrier.wait()
            return result

        with patch.object(self.main, "hash_password", synchronized_hash), ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda phrase: self.change(token, new=phrase), phrases))
        self.assertCountEqual([r.status_code for r in results], [200, 409])
        for phrase, result in zip(phrases, results):
            self.assertEqual(self.login(phrase).json()["code"] == 0, result.status_code == 200)


if __name__ == "__main__":
    unittest.main()
