"""Общее для запросов: настройки, база, ключи, модель. Создаётся один раз при запуске."""
from __future__ import annotations

import threading
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from typing import Any

from sqlalchemy import Engine, create_engine, select
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session, sessionmaker

from .config import ConfigError, Settings
from .crypto import SealError, Vault
from .forecast import ReadinessModel
from .models import KeyCheck
from .security import Passwords

Derived = dict[str, dict[str, Any]]


class DerivedCache:
    """Прогнозы по спортсмену. Ключ — номер его последнего изменения и сегодняшняя дата."""

    def __init__(self, size: int = 2000) -> None:
        self._items: OrderedDict[int, tuple[int, date, Derived]] = OrderedDict()
        self._size, self._lock = size, threading.Lock()

    def get(self, athlete_id: int, rev: int, today: date, compute: Callable[[], Derived]) -> Derived:
        with self._lock:
            hit = self._items.get(athlete_id)
            if hit and hit[:2] == (rev, today):
                self._items.move_to_end(athlete_id)
                return hit[2]
        value = compute()
        with self._lock:
            self._items[athlete_id] = (rev, today, value)
            self._items.move_to_end(athlete_id)
            while len(self._items) > self._size:
                self._items.popitem(last=False)
        return value


def make_engine(url: URL) -> Engine:
    return create_engine(
        url,
        pool_size=10,
        max_overflow=5,
        pool_pre_ping=True,
        hide_parameters=True,  # значения запросов не попадают в тексты ошибок и логи
        connect_args={"options": "-c statement_timeout=20000 -c lock_timeout=10000 "
                                 "-c idle_in_transaction_session_timeout=30000 -c timezone=UTC"},
    )


@dataclass
class Services:
    settings: Settings
    engine: Engine
    vault: Vault
    passwords: Passwords
    model: ReadinessModel
    sessions: sessionmaker[Session]
    derived: DerivedCache = field(default_factory=DerivedCache)

    @classmethod
    def create(cls, settings: Settings) -> Services:
        engine = make_engine(settings.database_url)
        return cls(settings, engine, Vault(settings.data_key), Passwords(settings.argon2),
                   ReadinessModel(settings.model_path), sessionmaker(engine, expire_on_commit=False))


KEY_CHECK = ("aisports", "key-check")


def check_key(db: Session, vault: Vault, create: bool = False) -> None:
    """Не даём работать с чужим ключом: новые записи легли бы в базу так, что старый ключ их не откроет."""
    row = db.scalar(select(KeyCheck))
    if row is None:
        if not create:
            raise ConfigError("База не подготовлена: выполните `python -m aisports migrate`")
        db.add(KeyCheck(id=1, sealed=vault.seal(KEY_CHECK[0].encode(), KEY_CHECK[1])))
        return
    try:
        vault.open(row.sealed, KEY_CHECK[1])
    except SealError as e:
        raise ConfigError("ASP_DATA_KEY не подходит к этой базе: данные зашифрованы другим ключом") from e
