"""Схема, права в базе, ключ шифрования и команды сервера."""
from __future__ import annotations

import os

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Engine, text
from sqlalchemy.exc import ProgrammingError

from aisports.__main__ import main
from aisports.config import ConfigError, load_settings
from aisports.crypto import b64u
from aisports.models import Base
from aisports.security import Passwords, password_problem
from aisports.services import make_engine

from .conftest import PASSWORD, Browser, Team, athlete, exclusive, patch, today


def test_models_match_migrations(owner: Engine) -> None:
    with owner.connect() as conn:
        context = MigrationContext.configure(conn, opts={"compare_server_default": True})
        assert compare_metadata(context, Base.metadata) == []


def test_migrate_can_be_repeated(database: None) -> None:
    with exclusive():
        assert main(["migrate"]) == 0


@pytest.mark.parametrize("sql", [
    "UPDATE audit_events SET code = 'signin'", "DELETE FROM audit_events", "TRUNCATE audit_events",
    "UPDATE key_check SET sealed = ''", "DROP TABLE teams", "CREATE TABLE extra (i int)",
    "UPDATE alembic_version SET version_num = '0'",
])
def test_server_account_is_limited(app: object, sql: str) -> None:
    """Даже взломанный сервер не перепишет журнал аудита."""
    engine = make_engine(load_settings().database_url)
    with pytest.raises(ProgrammingError, match=r"permission denied|must be owner"), engine.begin() as conn:
        conn.execute(text(sql))
    engine.dispose()


def test_wrong_data_key_stops_the_server(database: None, monkeypatch: pytest.MonkeyPatch,
                                         capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.setenv("ASP_DATA_KEY", b64u(os.urandom(32)))
    assert main(["teams"]) == 1
    assert "не подходит к этой базе" in capsys.readouterr().err
    with exclusive():
        assert main(["migrate"]) == 1


def test_settings_are_checked(database: None, monkeypatch: pytest.MonkeyPatch) -> None:
    for name, bad in (("ASP_DATA_KEY", "abc"), ("ASP_ORIGIN", "http://sport.test")):
        with monkeypatch.context() as m, pytest.raises(ConfigError, match=name):
            m.setenv(name, bad)
            load_settings()


def test_new_team_from_command_line(app: object, capsys: pytest.CaptureFixture[str]) -> None:
    args = ["add-team", "--name", "Командная", "--admin-name", "Айгерим", "--admin-email"]
    assert main([*args, "не почта"]) == 1
    assert main([*args, "cli@sport.test", "--roles", "doctor"]) == 1
    assert main([*args, "cli@sport.test", "--roles", "admin,doctor"]) == 0
    out = capsys.readouterr().out
    team_id = out.split(": ")[1].split("\n")[0]
    assert team_id.isalnum()  # «--team -8pp…» команда не поняла бы
    token = out.rsplit("#join=", 1)[1].strip()
    b = Browser(app)
    b.team = team_id
    me = b.call("POST", "/password-links/redeem", {"token": token, "password": PASSWORD}, 201)
    assert me["teams"] == [{"id": team_id, "name": "Командная", "roles": ["doctor", "admin"]}]
    b.send(athlete(), patch("p1", today(), readiness=5))

    assert main(["password-link", "--email", "CLI@sport.test"]) == 0
    assert "#join=" in capsys.readouterr().out
    assert main(["password-link", "--email", "nobody@sport.test"]) == 1
    assert main(["teams"]) == 0
    assert "cli@sport.test  doctor, admin\n" in capsys.readouterr().out
    assert main(["delete-team", "--team", team_id]) == 1  # без подтверждения не удаляет
    b.state()
    assert main(["delete-team", "--team", team_id, "--confirm", "Командная"]) == 0
    b.on_team("GET", "/state", status=401)


def test_deleting_a_team_keeps_people_from_other_teams(app: object, team: Team) -> None:
    other = Team(app, "Вторая")
    both = team.join("coach")
    other.join("coach", email=team.email("coach"))
    assert main(["delete-team", "--team", other.id, "--confirm", "Вторая"]) == 0
    both.state()


def test_password_rules() -> None:
    assert password_problem("правильный пароль", "a@b.kz") is None
    for bad in ("123456789", "Password123", "1111111111", "abababababab", "someone@b.kz"):
        assert password_problem(bad, "someone@b.kz"), bad


def test_password_hash_uses_production_settings() -> None:
    hasher = Passwords(load_settings().argon2 if "ASP_ORIGIN" in os.environ else (3, 65536, 4))
    stored = hasher.hash(PASSWORD)
    assert stored.startswith("$argon2id$v=19$m=65536,t=3,p=4$")
    assert hasher.verify(stored, PASSWORD)
    assert not hasher.verify(stored, PASSWORD + "!")
    assert not hasher.verify(None, PASSWORD)
