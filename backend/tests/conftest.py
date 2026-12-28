"""Тесты идут на настоящем PostgreSQL: каждый запуск создаёт свою базу и удаляет её в конце.

ASP_TEST_DB=postgresql://владелец:пароль@127.0.0.1:55432/postgres python -m pytest
"""
from __future__ import annotations

import itertools
import json
import os
import subprocess
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any, ClassVar

import httpx2 as httpx
import psycopg
import pytest
from sqlalchemy import Engine
from sqlalchemy.engine import make_url
from starlette.testclient import TestClient

from aisports import accounts
from aisports.__main__ import main
from aisports.audit import OPERATOR
from aisports.config import database_url, load_settings
from aisports.crypto import b64u
from aisports.main import create_app
from aisports.services import Services, make_engine
from aisports.teams import create_team

REPO = Path(__file__).resolve().parents[2]
ORIGIN = "https://sport.test"
PASSWORD = "очень-длинный пароль 7"
_ip = itertools.count(1)


def today(offset: int = 0) -> str:
    return (datetime.now(UTC).date() - timedelta(days=offset)).isoformat()


def node(script: str, data: Any) -> Any:
    """Запустить tests/js/<script> на настоящих файлах сайта: вход и выход — JSON."""
    run = subprocess.run(["node", str(Path(__file__).parent / "js" / script), str(REPO)], input=json.dumps(data),
                         capture_output=True, text=True, timeout=60, check=False)
    assert run.returncode == 0, run.stderr[-2000:]
    return json.loads(run.stdout)


@contextmanager
def exclusive() -> Iterator[None]:
    """Роль aisports_app — одна на весь сервер базы: параллельные запуски тестов меняют её по очереди."""
    with psycopg.connect(os.environ["ASP_TEST_DB"], autocommit=True) as conn:
        conn.execute("SELECT pg_advisory_lock(727402)")
        yield


@pytest.fixture(scope="session")
def database() -> Iterator[None]:
    server = os.environ.get("ASP_TEST_DB")
    if not server:
        pytest.exit("Нужна переменная ASP_TEST_DB: адрес PostgreSQL для тестов (см. tests/conftest.py)", 2)
    url, name = make_url(server), f"aisports_test_{uuid.uuid4().hex[:8]}"
    os.environ.update(
        ASP_DB_HOST=url.host or "127.0.0.1", ASP_DB_PORT=str(url.port or 5432), ASP_DB_NAME=name,
        ASP_DB_OWNER=url.username or "", ASP_DB_OWNER_PASSWORD=url.password or "",
        ASP_DB_USER="aisports_app", ASP_DB_PASSWORD="тест'%s\"\\", ASP_DATA_KEY=b64u(os.urandom(32)),
        ASP_ORIGIN=ORIGIN,
    )
    with psycopg.connect(server, autocommit=True) as conn:
        conn.execute(f'CREATE DATABASE "{name}"')  # pyright: ignore[reportArgumentType]
        try:
            with exclusive():
                assert main(["migrate"]) == 0
            yield
        finally:
            conn.execute(f'DROP DATABASE "{name}" WITH (FORCE)')  # pyright: ignore[reportArgumentType]


@pytest.fixture(scope="session")
def owner(database: None) -> Iterator[Engine]:
    """Подключение владельца базы: подсмотреть или сдвинуть время в обход сервера."""
    engine = make_engine(database_url("ASP_DB_OWNER", "ASP_DB_OWNER_PASSWORD"))
    yield engine
    engine.dispose()


@pytest.fixture(scope="session")
def app(database: None) -> Iterator[Any]:
    # Дешёвый argon2: настоящие параметры проверяет test_operations.py
    app = create_app(replace(load_settings(), argon2=(1, 8, 1)))
    with TestClient(app):
        yield app


class Client:
    """Один человек со своего адреса."""

    root = "/api/v1"
    headers: ClassVar[dict[str, str]] = {}

    def __init__(self, app: Any, ip: str | None = None) -> None:
        n = next(_ip)
        self.http = TestClient(app, base_url=ORIGIN, headers=self.headers,
                               client=(ip or f"10.1.{n // 250}.{n % 250 + 1}", 40000))
        self.team = ""

    def call(self, method: str, path: str, body: Any = None, status: int = 200, **headers: str) -> Any:
        r: httpx.Response = self.http.request(method, f"{self.root}{path}", json=body, headers=headers)
        assert r.status_code == status, f"{method} {path}: {r.status_code} {r.text[:500]}"
        return r.json() if r.content else None

    def fails(self, method: str, path: str, body: Any = None, status: int = 400) -> str:
        """Запрос должен быть отклонён; возвращает код ошибки."""
        error = self.call(method, path, body, status)["error"]
        assert error["message"]
        return error["code"]


class Phone(Client):
    """Приложение на телефоне: без cookie и заголовков кабинета, только ключ."""

    root = "/api/v1/app"

    def sign_in(self, code: str, device: str = "iPhone 15") -> Any:
        me = self.call("POST", "/session", {"code": code, "device": device}, 201)
        self.http.headers["Authorization"] = f"Bearer {me.pop('key')}"
        return me

    def agree(self, adult: bool = True, health: bool = True) -> Any:
        return self.call("PUT", "/consents", {"personal": True, "health": health, "adult": adult, "version": "1.4"})

    def day(self, day: str) -> Any:
        state = self.call("GET", "/state")
        return state["records"].get(state["athletes"][0]["id"], {}).get(day)


class Browser(Client):
    """Сотрудник в кабинете."""

    headers: ClassVar[dict[str, str]] = {"X-ASP-Client": "test", "Origin": ORIGIN}

    def sign_in(self, email: str, password: str = PASSWORD, status: int = 201) -> Any:
        return self.call("POST", "/session", {"email": email, "password": password}, status)

    # ---------- данные команды ----------
    def on_team(self, method: str, path: str, body: Any = None, status: int = 200, **headers: str) -> Any:
        return self.call(method, f"/teams/{self.team}{path}", body, status, **headers)

    def state(self, since: int = 0, view: str = "", status: int = 200) -> Any:
        return self.on_team("GET", f"/state?since={since}&view={view.replace('+', '%2B')}", status=status)

    def send(self, *ops: dict[str, Any]) -> Any:
        """Правки, которые должны быть приняты. Возвращает новое состояние."""
        out = self.on_team("POST", "/changes", {"ops": ops})
        assert out["rejected"] == []
        return out["state"]

    def refused(self, *ops: dict[str, Any]) -> list[str]:
        return [x["code"] for x in self.on_team("POST", "/changes", {"ops": ops})["rejected"]]

    def day(self, athlete: str, day: str) -> Any:
        return self.state()["records"].get(athlete, {}).get(day)

    def audit(self) -> list[dict[str, Any]]:
        return self.on_team("GET", "/audit")["items"]

    def code_for(self, athlete: str = "p1") -> str:
        """Код для приложения спортсмена."""
        return self.on_team("POST", "/app-codes", {"athletes": [athlete]}, 201)[athlete]["code"]

    def own_code(self) -> str:
        return self.call("POST", "/session/phone", status=201)["code"]


class Team:
    """Новая команда: сотрудники с паролем и помощники для тестов."""

    def __init__(self, app: Any, name: str = "Барсы") -> None:
        self.app, self.name = app, name
        self.svc: Services = app.state.services
        with self.svc.sessions() as db:
            self.id = create_team(db, self.svc.vault, name).public_id
            db.commit()
        self.key = uuid.uuid4().hex[:6]

    def email(self, who: str) -> str:
        return f"{who}-{self.key}@sport.test"

    def join(self, who: str, roles: list[str] | None = None, email: str | None = None) -> Browser:
        """Сотрудник с паролем, уже вошедший в кабинет. По умолчанию роль — это его имя."""
        from sqlalchemy import select

        from aisports.models import Team as TeamRow

        email = email or self.email(who)
        with self.svc.sessions() as db:
            row = db.scalars(select(TeamRow).where(TeamRow.public_id == self.id)).one()
            user, _ = accounts.add_member(db, row, OPERATOR, who.title(), email, roles or [who])
            if user.password_hash is None:
                accounts.set_password(db, self.svc, user, PASSWORD)
            db.commit()
        browser = Browser(self.app)
        browser.team = self.id
        browser.sign_in(email)
        return browser


@pytest.fixture
def team(app: Any) -> Team:
    return Team(app)


@pytest.fixture
def guest(app: Any) -> Browser:
    return Browser(app)


def athlete(public_id: str = "p1", name: str = "Ахметов Данияр", **extra: Any) -> dict[str, Any]:
    return {"op": "athlete.put", "id": public_id, "name": name, "pos": "mf", "num": 8, **extra}


def patch(public_id: str, day: str | date, **fields: Any) -> dict[str, Any]:
    return {"op": "record.patch", "athlete": public_id, "day": str(day), "set": fields}
