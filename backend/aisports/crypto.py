"""Шифрование: данные в базе и ссылки чек-ина.

В базе. Ключ сервера хранится вне базы и вне её резервных копий. Из него выводятся отдельные ключи
для каждой задачи. Каждое значение привязано к своей строке (AAD): шифротекст одного дня или
спортсмена нельзя переставить в другую строку.

Ссылки. Формат тот же, что в asp-crypto.js: ключ команды → HKDF-SHA256 → ключ спортсмена → AES-256-GCM.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
from typing import Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

NONCE = 12
VERSION = b"\x01"


class SealError(ValueError):
    """Значение не расшифровать: чужой ключ, чужая строка или повреждение."""


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def unb64u(text: str) -> bytes:
    if not re.fullmatch(r"[A-Za-z0-9_-]*", text):
        raise ValueError("не base64url")
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _hkdf(key: bytes, salt: bytes, info: bytes) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=salt, info=info).derive(key)


class Vault:
    """Шифрование значений, которые лежат в базе."""

    def __init__(self, master: bytes) -> None:
        self._data = AESGCM(_hkdf(master, b"aisports-db", b"data-v1"))
        self._index = _hkdf(master, b"aisports-db", b"index-v1")

    def seal(self, data: bytes, aad: str) -> bytes:
        nonce = os.urandom(NONCE)
        return VERSION + nonce + self._data.encrypt(nonce, data, aad.encode())

    def open(self, blob: bytes, aad: str) -> bytes:
        if blob[:1] != VERSION:
            raise SealError("неизвестная версия шифрования")
        try:
            return self._data.decrypt(blob[1 : 1 + NONCE], blob[1 + NONCE :], aad.encode())
        except InvalidTag as e:
            raise SealError("не удалось расшифровать") from e

    def seal_json(self, value: Any, aad: str) -> bytes:
        return self.seal(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode(), aad)

    def open_json(self, blob: bytes, aad: str) -> Any:
        return json.loads(self.open(blob, aad))

    def index(self, text: str) -> bytes:
        """Отпечаток для поиска по значению, которое не хочется хранить открытым (почта в попытках входа)."""
        return hmac.new(self._index, text.encode(), hashlib.sha256).digest()


# ---------- ссылки чек-ина (asp-crypto.js) ----------
def athlete_link_key(team_key: str, link_id: str, athlete_id: str) -> str:
    return b64u(_hkdf(unb64u(team_key), f"asp-team:{link_id}".encode(), f"asp-checkin-v1:{athlete_id}".encode()))


def _checkin_aad(link_id: str, athlete_id: str) -> bytes:
    return f"asp-checkin-v1|{link_id}|{athlete_id}".encode()


def open_checkin(key: str, blob: str, link_id: str, athlete_id: str) -> Any:
    raw = unb64u(blob)
    if len(raw) < NONCE + 17:
        raise SealError("ответ слишком короткий")
    try:
        text = AESGCM(unb64u(key)).decrypt(raw[:NONCE], raw[NONCE:], _checkin_aad(link_id, athlete_id))
    except InvalidTag as e:
        raise SealError("не удалось расшифровать ответ") from e
    return json.loads(text)


def seal_checkin(key: str, payload: Any, link_id: str, athlete_id: str) -> str:
    nonce = os.urandom(NONCE)
    text = json.dumps(payload, ensure_ascii=False).encode()
    return b64u(nonce + AESGCM(unb64u(key)).encrypt(nonce, text, _checkin_aad(link_id, athlete_id)))


def invite_hash(team_key: str, link_id: str, athlete_id: str, name: str) -> str:
    """Часть ссылки после «#»: checkin#v1.<команда>.<спортсмен>.<ключ>.<имя>."""
    key = athlete_link_key(team_key, link_id, athlete_id)
    return f"v1.{link_id}.{athlete_id}.{key}.{b64u(name[:60].encode())}"
