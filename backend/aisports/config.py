"""Настройки сервера: только переменные окружения.

Секреты можно передать файлом: вместо ASP_DB_PASSWORD — ASP_DB_PASSWORD_FILE (так работают секреты Docker).
"""
from __future__ import annotations

import base64
import binascii
import os
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy.engine import URL

REPO_MODEL = Path(__file__).resolve().parents[2] / "ml" / "models" / "readiness_model.json"


class ConfigError(RuntimeError):
    """Сервер нельзя запускать с такими настройками."""


def _read(name: str, default: str | None = None) -> str:
    path = os.environ.get(f"{name}_FILE")
    if path:
        try:
            return Path(path).read_text(encoding="utf-8").strip()
        except OSError as e:
            raise ConfigError(f"{name}_FILE: не удалось прочитать {path} ({e.strerror})") from e
    value = os.environ.get(name, default)
    if value is None:
        raise ConfigError(f"Не задана переменная {name} (или {name}_FILE)")
    return value


def parse_data_key(text: str) -> bytes:
    """Ключ шифрования данных: 32 случайных байта в base64url (создаёт `python -m aisports gen-key`)."""
    try:
        key = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except (binascii.Error, ValueError) as e:
        raise ConfigError("ASP_DATA_KEY: ожидается base64url") from e
    if len(key) != 32:
        raise ConfigError(f"ASP_DATA_KEY: нужно 32 байта, получено {len(key)}")
    return key


@dataclass(frozen=True)
class Settings:
    database_url: URL
    data_key: bytes = field(repr=False)
    origin: str
    model_path: Path = REPO_MODEL
    docs: bool = False
    # argon2id: итерации, память в КиБ, потоки (RFC 9106, профиль с малой памятью)
    argon2: tuple[int, int, int] = (3, 65536, 4)

    @property
    def secure(self) -> bool:
        return self.origin.startswith("https://")

    @property
    def cookie_name(self) -> str:
        # __Host-: браузер примет такую cookie только по HTTPS, без Domain и с Path=/
        return "__Host-asp_session" if self.secure else "asp_session"


def database_url(user_var: str = "ASP_DB_USER", password_var: str = "ASP_DB_PASSWORD") -> URL:  # noqa: S107
    return URL.create(
        "postgresql+psycopg",
        username=_read(user_var),
        password=_read(password_var, ""),
        host=_read("ASP_DB_HOST", "127.0.0.1"),
        port=int(_read("ASP_DB_PORT", "5432")),
        database=_read("ASP_DB_NAME", "aisports"),
    )


def load_settings() -> Settings:
    origin = _read("ASP_ORIGIN").rstrip("/")
    if not origin.startswith(("https://", "http://127.0.0.1", "http://localhost")):
        raise ConfigError("ASP_ORIGIN: нужен https:// (http:// — только для 127.0.0.1)")
    return Settings(
        database_url=database_url(),
        data_key=parse_data_key(_read("ASP_DATA_KEY")),
        origin=origin,
        model_path=Path(_read("ASP_MODEL_PATH", str(REPO_MODEL))),
        docs=_read("ASP_DOCS", "0") == "1",
    )
