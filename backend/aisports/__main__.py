"""Команды сервера: python -m aisports <команда>."""
from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import Connection, select, text
from sqlalchemy.orm import Session

from . import accounts, demo
from .audit import OPERATOR, record
from .config import ConfigError, _read, database_url, load_settings, parse_data_key
from .crypto import Vault, b64u
from .errors import ApiError
from .models import ROLES, Membership, Team, User
from .services import Services, check_key, make_engine
from .teamdata import TeamData
from .teams import create_team

ROOT = Path(__file__).resolve().parent.parent
APP_ROLE = "aisports_app"


def grant_app_role(conn: Connection, password: str) -> None:
    """Отдельная учётная запись базы для сервера: данные — да, схема — нет, журнал аудита — только добавлять."""
    driver: Any = conn.connection.driver_connection
    # В запрос идёт только отпечаток SCRAM: сам пароль не попадёт ни в тексты ошибок, ни в журнал PostgreSQL
    verifier = driver.pgconn.encrypt_password(password.encode(), APP_ROLE.encode(), b"scram-sha-256").decode()
    exists = conn.scalar(text("SELECT 1 FROM pg_roles WHERE rolname = :r"), {"r": APP_ROLE})
    conn.exec_driver_sql(f"{'ALTER' if exists else 'CREATE'} ROLE {APP_ROLE} LOGIN PASSWORD '{verifier}'")
    for sql in (
        f"GRANT USAGE ON SCHEMA public TO {APP_ROLE}",
        f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {APP_ROLE}",
        f"REVOKE UPDATE, DELETE ON audit_events, key_check FROM {APP_ROLE}",
        f"REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM {APP_ROLE}",
    ):
        conn.exec_driver_sql(sql)


def migrate() -> None:
    """Обновить схему. Работает от имени владельца базы (ASP_DB_OWNER), сервер — от имени aisports_app."""
    vault = Vault(parse_data_key(_read("ASP_DATA_KEY")))
    engine = make_engine(database_url("ASP_DB_OWNER", "ASP_DB_OWNER_PASSWORD"))
    with engine.begin() as conn:
        conn.execute(text("SELECT pg_advisory_xact_lock(727401)"))  # две миграции сразу не запустятся
        config = Config(ROOT / "alembic.ini")
        config.attributes["connection"] = conn
        command.upgrade(config, "head")
        grant_app_role(conn, _read("ASP_DB_PASSWORD"))
        with Session(conn) as db:
            check_key(db, vault, create=True)
            db.flush()
    print("База готова")


def _link(origin: str, token: str) -> str:
    return f"{origin}/app#join={token}"


def _team(db: Session, public_id: str) -> Team:
    team = db.scalar(select(Team).where(Team.public_id == public_id))
    if team is None:
        raise ConfigError(f"Команды {public_id} нет. Список: python -m aisports teams")
    return team


def add_team(svc: Services, args: argparse.Namespace) -> None:
    with svc.sessions() as db:
        team = create_team(db, svc.vault, args.name, args.sport)
        record(db, team.id, OPERATOR, "team.created")
        roles = [r for r in ROLES if r in args.roles.split(",")]
        user, token = accounts.add_member(db, team, OPERATOR, args.admin_name, args.admin_email, roles)
        if args.demo:
            data = TeamData(db, svc.vault, team).lock()
            demo.fill(data, datetime.now(demo.ZONE).date())
            data.finish()
        db.commit()
        print(f"Команда «{team.name}»: {team.public_id}")
        if token:
            print(f"Ссылка для первого входа ({user.email}, действует 72 часа):\n{_link(svc.settings.origin, token)}")
        else:
            print(f"{user.email}: учётная запись уже есть, вход — со своим паролем")


def list_teams(svc: Services, _: argparse.Namespace) -> None:
    with svc.sessions() as db:
        for team in db.scalars(select(Team).order_by(Team.id)):
            print(f"{team.public_id}  «{team.name}»  с {team.created_at:%d.%m.%Y}")
            for user, m in db.execute(select(User, Membership).join(Membership, Membership.user_id == User.id)
                                      .where(Membership.team_id == team.id).order_by(User.id)):
                state = "" if m.active else " — доступ закрыт"
                state += "" if user.password_hash else " — пароль ещё не задан"
                print(f"    {user.email}  {', '.join(m.roles)}{state}")


def password_link(svc: Services, args: argparse.Namespace) -> None:
    with svc.sessions() as db:
        user = accounts.by_email(db, args.email)
        if user is None:
            raise ConfigError(f"Учётной записи {args.email} нет")
        token, expires = accounts.issue_link(db, user, None)
        for team, _ in accounts.teams_of(db, user.id):
            record(db, team.id, OPERATOR, "password.link", name=user.name)
        db.commit()
        print(f"Ссылка для пароля (до {expires:%d.%m.%Y %H:%M} UTC):\n{_link(svc.settings.origin, token)}")


def delete_team(svc: Services, args: argparse.Namespace) -> None:
    with svc.sessions() as db:
        team = _team(db, args.team)
        if args.confirm != team.name:
            raise ConfigError(f"Чтобы удалить команду со всеми данными, добавьте: --confirm '{team.name}'")
        users = [u for u in db.scalars(select(User).join(Membership, Membership.user_id == User.id)
                                       .where(Membership.team_id == team.id))]
        db.delete(team)
        db.flush()
        for user in users:
            if not accounts.teams_exist(db, user.id):
                db.delete(user)
        db.commit()
        print(f"Удалено: «{team.name}»")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m aisports", description="Сервер AI Sports")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("gen-key", help="напечатать новый ключ шифрования данных")
    sub.add_parser("migrate", help="создать или обновить таблицы")
    p = sub.add_parser("serve", help="запустить сервер")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8800)
    p = sub.add_parser("add-team", help="создать команду и её первого сотрудника")
    p.add_argument("--name", required=True)
    p.add_argument("--sport", default="")
    p.add_argument("--admin-name", required=True)
    p.add_argument("--admin-email", required=True)
    p.add_argument("--roles", default="admin", help="через запятую: " + ",".join(ROLES))
    p.add_argument("--demo", action="store_true", help="заполнить вымышленными спортсменами с историей за два месяца")
    sub.add_parser("teams", help="команды и сотрудники")
    p = sub.add_parser("password-link", help="одноразовая ссылка для нового пароля")
    p.add_argument("--email", required=True)
    p = sub.add_parser("delete-team", help="удалить команду со всеми данными")
    p.add_argument("--team", required=True)
    p.add_argument("--confirm", default="")
    args = parser.parse_args(argv)

    try:
        if args.command == "gen-key":
            print(b64u(os.urandom(32)))
        elif args.command == "migrate":
            migrate()
        elif args.command == "serve":
            from .main import serve

            serve(args.host, args.port)
        else:
            if args.command == "add-team":
                args.admin_email = TypeAdapter(accounts.Email).validate_python(args.admin_email)
                if "admin" not in args.roles.split(","):
                    raise ConfigError("Первому сотруднику нужна роль admin: --roles admin,doctor")
            svc = Services.create(load_settings())
            with svc.sessions() as db:
                check_key(db, svc.vault)
            {"add-team": add_team, "teams": list_teams, "password-link": password_link,
             "delete-team": delete_team}[args.command](svc, args)
    except (ConfigError, ApiError, ValidationError) as e:
        print(f"Ошибка: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
