"""Shared authentication, password hashing, phone normalization, and TOTP helpers."""
from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
import time

from fastapi import HTTPException


def normalise_phone(raw: str) -> str:
    digits = re.sub(r"\D", "", raw)
    if digits.startswith("0"):
        digits = "25" + digits
    if not re.fullmatch(r"2507[2389]\d{7}", digits):
        raise HTTPException(400, "Enter a Rwandan mobile number, like 078 123 4567")
    return digits


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}${key.hex()}"


def check_password(password: str, stored: str) -> bool:
    salt = bytes.fromhex(stored.split("$")[0])
    return hmac.compare_digest(hash_password(password, salt), stored)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def totp_code(secret: str, timestamp: float | None = None) -> str:
    padded = secret + "=" * (-len(secret) % 8)
    key = base64.b32decode(padded)
    counter = int((timestamp or time.time()) // 30)
    digest = hmac.new(key, counter.to_bytes(8, "big"), hashlib.sha1).digest()
    offset = digest[-1] & 15
    value = int.from_bytes(digest[offset:offset + 4], "big") & 0x7FFFFFFF
    return f"{value % 1_000_000:06d}"


def verify_totp(secret: str, code: str, timestamp: float | None = None) -> bool:
    now = timestamp or time.time()
    return any(
        hmac.compare_digest(totp_code(secret, now + step * 30), code)
        for step in (-1, 0, 1)
    )
