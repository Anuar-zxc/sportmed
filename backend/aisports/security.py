"""Пароли и одноразовые секреты."""
from __future__ import annotations

import hashlib
import secrets
import threading

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

PASSWORD_MIN = 10
PASSWORD_MAX = 200

# Самые частые пароли длиной от 10 символов: их пробуют первыми
COMMON = frozenset({
    "1234567890", "0123456789", "0987654321", "1111111111", "0000000000", "1234512345", "12345678910",
    "123456789a", "1q2w3e4r5t", "qwertyuiop", "qwerty1234", "qwerty12345", "qwerty123456", "asdfghjkl1",
    "password12", "password123", "password1234", "passw0rd123", "iloveyou12", "administrator", "admin12345",
    "admin123456", "welcome123", "letmein123", "йцукенгшщз", "пароль1234", "пароль12345", "парольпароль",
    "sportmed123", "aisports123",
})


def password_problem(password: str, email: str) -> str | None:
    """Почему пароль не подходит (текст для пользователя) или None."""
    if len(password) < PASSWORD_MIN:
        return f"Пароль — от {PASSWORD_MIN} символов"
    if len(password) > PASSWORD_MAX:
        return f"Пароль — до {PASSWORD_MAX} символов"
    low = password.casefold().strip()
    if low in COMMON or len(set(low)) < 4:
        return "Такой пароль легко подобрать — придумайте другой"
    if low in (email.casefold(), email.casefold().split("@")[0]):
        return "Пароль не должен совпадать с почтой"
    return None


class Passwords:
    """argon2id. Одновременно считается не больше двух хешей: каждый занимает 64 МБ памяти."""

    def __init__(self, params: tuple[int, int, int]) -> None:
        time_cost, memory_cost, parallelism = params
        self._hasher = PasswordHasher(time_cost=time_cost, memory_cost=memory_cost, parallelism=parallelism)
        self._slots = threading.BoundedSemaphore(2)
        self._dummy = self._hasher.hash(secrets.token_hex(16))

    def hash(self, password: str) -> str:
        with self._slots:
            return self._hasher.hash(password)

    def verify(self, stored: str | None, password: str) -> bool:
        """Для несуществующей почты считаем хеш-пустышку: по времени ответа не узнать, есть ли учётная запись."""
        with self._slots:
            try:
                self._hasher.verify(stored or self._dummy, password)
            except (VerificationError, InvalidHashError):
                return False
        return stored is not None

    def outdated(self, stored: str) -> bool:
        return self._hasher.check_needs_rehash(stored)


def new_token() -> tuple[str, bytes]:
    """Секрет для cookie или ссылки и его отпечаток. В базу попадает только отпечаток."""
    token = secrets.token_urlsafe(32)
    return token, token_hash(token)


def token_hash(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()
