"""限制单进程的密码验算并发和短时间内的认证请求。"""
from collections import Counter, OrderedDict
from contextlib import contextmanager
from math import ceil
import threading
import time

from fastapi import HTTPException, Request


_slots = threading.BoundedSemaphore(2)
_lock = threading.Lock()
_attempts = OrderedDict()
_inflight = Counter()
_WINDOW = 60
_MAX_KEYS = 2048
_ACCOUNT_LIMIT = 8
_HOST_LIMIT = 120
_REGISTER_LIMIT = 16
_REDEEM_LIMIT = 6
_TRANSFER_LIMIT = 6


def _record_attempt(key, now):
    end, count = _attempts.get(key, (0, 0))
    if end <= now:
        end, count = now + _WINDOW, 0
    _attempts[key] = end, count + 1
    _attempts.move_to_end(key)
    while len(_attempts) > _MAX_KEYS:
        _attempts.popitem(last=False)


def _limit_actions(*keys):
    with _lock:
        now = time.monotonic()
        for key, limit in keys:
            end, count = _attempts.get(key, (0, 0))
            if end > now and count >= limit:
                raise HTTPException(429, "操作过于频繁，请稍后再试。",
                                    headers={"Retry-After": str(ceil(end - now))})
        for key, _ in keys:
            _record_attempt(key, now)


def limit_registration(request: Request):
    _limit_actions((("register", request.client.host if request.client else ""), _REGISTER_LIMIT))


def limit_redeem(request: Request):
    _limit_actions((("redeem", request.client.host if request.client else ""), _REDEEM_LIMIT),
                   (("redeem-global",), 60))


def limit_transfer(user_id: int):
    _limit_actions((("transfer", user_id), _TRANSFER_LIMIT))


@contextmanager
def password_slot():
    # 小实例只同时执行两次 bcrypt；不要让大量请求长期占住线程池。
    if not _slots.acquire(timeout=1):
        raise HTTPException(429, "登录请求较多，请稍后再试。", headers={"Retry-After": "2"})
    try:
        yield
    finally:
        _slots.release()


def verify_attempt(request: Request, username: str | None, verify) -> bool:
    # 登录和改密码共用失败计数。共享出口下的其他账号仍可正常登录。
    host = request.client.host if request.client else ""
    keys = [(("host", host), _HOST_LIMIT)]
    if username is not None:
        keys.append((("user", username), _ACCOUNT_LIMIT))
    with password_slot():
        with _lock:
            now = time.monotonic()
            for key, limit in keys:
                end, count = _attempts.get(key, (0, 0))
                if (count if end > now else 0) + _inflight[key] >= limit:
                    raise HTTPException(429, "尝试次数过多，请稍后再试。",
                                        headers={"Retry-After": str(max(1, ceil(end - now)))})
            # 验证中的占位与可淘汰的失败记录分开，数量受 bcrypt 并发上限约束。
            for key, _ in keys:
                _inflight[key] += 1
        valid = None
        try:
            valid = bool(verify())
            return valid
        finally:
            with _lock:
                for key, _ in keys:
                    _inflight[key] -= 1
                    if not _inflight[key]:
                        del _inflight[key]
                if valid:
                    _attempts.pop(("user", username), None)
                elif valid is False:
                    now = time.monotonic()
                    for key, _ in keys:
                        _record_attempt(key, now)
