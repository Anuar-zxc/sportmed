"""Таблицы. Схему создают миграции (migrations/), здесь — то же самое для запросов.

Имена и показатели спортсменов лежат зашифрованными (LargeBinary, см. crypto.Vault): в дампе базы
видны только служебные коды, даты и сотрудники команды.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, ClassVar

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    LargeBinary,
    MetaData,
    SmallInteger,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, INET, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

ROLES = ("doctor", "coach", "psych", "admin")
STAFF_CONSENTS = ("health", "coach", "research")  # отмечает администратор команды
CONSENTS = (*STAFF_CONSENTS, "personal", "adult")  # последние два спортсмен отмечает в приложении
CLEARANCES = ("ok", "light", "rest", "doctor")
DECISION_RULES = ("load", "model", "low", "sleep", "self", "hrv", "crp", "vitd", "team-food")
AUDIT_KINDS = ("role", "staff", "consent", "access", "decision", "checkin", "athlete", "data", "report", "system")


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "%(table_name)s_%(column_0_N_name)s_idx",
            "uq": "%(table_name)s_%(column_0_N_name)s_key",
            "ck": "%(table_name)s_%(constraint_name)s_check",
            "fk": "%(table_name)s_%(column_0_N_name)s_fkey",
            "pk": "%(table_name)s_pkey",
        }
    )
    type_annotation_map: ClassVar[dict[Any, Any]] = {
        str: Text, int: BigInteger, bytes: LargeBinary, datetime: DateTime(timezone=True),
    }


def _pk() -> Mapped[int]:
    return mapped_column(BigInteger, Identity(always=True), primary_key=True)


def _now() -> Mapped[datetime]:
    return mapped_column(server_default=func.now())


class Team(Base):
    __tablename__ = "teams"
    __table_args__ = (
        CheckConstraint("public_id ~ '^[A-Za-z0-9_-]{8,40}$'", name="public_id"),
        CheckConstraint("length(name) BETWEEN 1 AND 60", name="name"),
        CheckConstraint("length(sport) <= 40", name="sport"),
        CheckConstraint("link_id ~ '^[A-Za-z0-9_-]{4,40}$'", name="link_id"),
    )
    id: Mapped[int] = _pk()
    public_id: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]
    sport: Mapped[str] = mapped_column(server_default="")
    # Ссылки на чек-ин: код команды в ссылке и ключ, из которого выводятся ключи спортсменов
    link_id: Mapped[str] = mapped_column(unique=True)
    link_key: Mapped[bytes]
    link_key_at: Mapped[datetime] = _now()
    # Номер последнего изменения: кабинеты спрашивают «что нового после N»
    rev: Mapped[int] = mapped_column(server_default=text("0"))
    created_at: Mapped[datetime] = _now()


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("length(email) BETWEEN 3 AND 254", name="email"),
        CheckConstraint("length(name) BETWEEN 1 AND 60", name="name"),
        Index("users_email_key", func.lower(text("email")), unique=True),
    )
    id: Mapped[int] = _pk()
    email: Mapped[str]
    name: Mapped[str]
    password_hash: Mapped[str | None]  # NULL — приглашение ещё не принято
    password_set_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = _now()


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (
        CheckConstraint(
            f"cardinality(roles) >= 1 AND roles <@ ARRAY[{', '.join(repr(r) for r in ROLES)}]::text[]", name="roles"
        ),
    )
    team_id: Mapped[int] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    roles: Mapped[list[str]] = mapped_column(ARRAY(Text))
    active: Mapped[bool] = mapped_column(server_default=text("true"))
    created_at: Mapped[datetime] = _now()


class LoginSession(Base):
    __tablename__ = "sessions"
    id: Mapped[int] = _pk()
    token_hash: Mapped[bytes] = mapped_column(unique=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = _now()
    last_seen_at: Mapped[datetime] = _now()
    expires_at: Mapped[datetime] = mapped_column(index=True)


class Phone(Base):
    """Доступ к приложению: у человека один телефон. Код вводят один раз, дальше телефон входит со своим ключом."""

    __tablename__ = "phones"
    __table_args__ = (
        CheckConstraint("num_nonnulls(athlete_id, user_id) = 1", name="owner"),
        CheckConstraint("num_nulls(code_hash, code_expires_at) IN (0, 2)", name="code"),
        CheckConstraint("num_nulls(key_hash, device, connected_at, last_seen_at) IN (0, 4)", name="key"),
        CheckConstraint("length(device) BETWEEN 1 AND 60", name="device"),
    )
    id: Mapped[int] = _pk()
    athlete_id: Mapped[int | None] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), unique=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    code_hash: Mapped[bytes | None] = mapped_column(unique=True)
    code_expires_at: Mapped[datetime | None]
    key_hash: Mapped[bytes | None] = mapped_column(unique=True)
    device: Mapped[str | None]
    connected_at: Mapped[datetime | None]
    last_seen_at: Mapped[datetime | None]


class PasswordLink(Base):
    """Одноразовая ссылка: первый пароль или новый взамен забытого."""

    __tablename__ = "password_links"
    __table_args__ = (CheckConstraint("purpose IN ('invite', 'reset')", name="purpose"),)
    id: Mapped[int] = _pk()
    token_hash: Mapped[bytes] = mapped_column(unique=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str]
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = _now()
    expires_at: Mapped[datetime]


class LoginFailure(Base):
    """Неудачные входы за последние сутки — для ограничения перебора паролей и кодов приложения."""

    __tablename__ = "login_failures"
    __table_args__ = (
        Index("login_failures_email_key_at_idx", "email_key", "at"),
        Index("login_failures_ip_at_idx", "ip", "at"),
    )
    id: Mapped[int] = _pk()
    email_key: Mapped[bytes]
    ip: Mapped[str] = mapped_column(INET)
    at: Mapped[datetime] = _now()


class Athlete(Base):
    __tablename__ = "athletes"
    __table_args__ = (
        CheckConstraint("public_id ~ '^[A-Za-z0-9_-]{1,40}$'", name="public_id"),
        UniqueConstraint("team_id", "public_id"),
        UniqueConstraint("team_id", "id"),  # цель составных внешних ключей: спортсмен именно этой команды
    )
    id: Mapped[int] = _pk()
    team_id: Mapped[int] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"))
    public_id: Mapped[str]
    profile: Mapped[bytes]  # {name, pos, num}
    rev: Mapped[int]  # последнее изменение профиля, согласий или любой записи спортсмена
    created_at: Mapped[datetime] = _now()


class DayRecord(Base):
    """Все данные спортсмена за один день. payload = NULL — запись удалена (кабинетам нужно об этом узнать)."""

    __tablename__ = "day_records"
    __table_args__ = (
        ForeignKeyConstraint(["team_id", "athlete_id"], ["athletes.team_id", "athletes.id"], ondelete="CASCADE"),
        CheckConstraint("day >= DATE '2000-01-01'", name="day"),
        Index("day_records_team_id_rev_idx", "team_id", "rev"),
        Index("day_records_team_id_athlete_id_idx", "team_id", "athlete_id"),
    )
    athlete_id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    team_id: Mapped[int]
    payload: Mapped[bytes | None]
    rev: Mapped[int]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class Consent(Base):
    __tablename__ = "consents"
    __table_args__ = (
        CheckConstraint(_in("kind", CONSENTS), name="kind"),
        CheckConstraint("length(version) <= 20", name="version"),
    )
    athlete_id: Mapped[int] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(primary_key=True)
    given: Mapped[bool]
    by_athlete: Mapped[bool] = mapped_column(server_default=text("false"))  # сам, в приложении
    version: Mapped[str | None]  # редакция текста, который спортсмен принял в приложении
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class Clearance(Base):
    """Решение врача или тренера на день. status = NULL — решение отменено (кабинетам нужно об этом узнать)."""

    __tablename__ = "clearances"
    __table_args__ = (
        ForeignKeyConstraint(["team_id", "athlete_id"], ["athletes.team_id", "athletes.id"], ondelete="CASCADE"),
        CheckConstraint(_in("status", CLEARANCES), name="status"),
        Index("clearances_team_id_rev_idx", "team_id", "rev"),
        Index("clearances_team_id_athlete_id_idx", "team_id", "athlete_id"),
    )
    athlete_id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    team_id: Mapped[int]
    status: Mapped[str | None]
    comment: Mapped[bytes | None]
    decided_by: Mapped[str]  # имя и должность на момент решения
    by_doctor: Mapped[bool]
    decided_at: Mapped[datetime] = _now()
    rev: Mapped[int]


class Decision(Base):
    """Решение специалиста по рекомендации."""

    __tablename__ = "decisions"
    __table_args__ = (
        ForeignKeyConstraint(["team_id", "athlete_id"], ["athletes.team_id", "athletes.id"], ondelete="CASCADE"),
        UniqueConstraint("team_id", "athlete_id", "rule", postgresql_nulls_not_distinct=True),
        CheckConstraint(_in("rule", DECISION_RULES), name="rule"),
        CheckConstraint("status IN ('accepted', 'declined')", name="status"),
        CheckConstraint("(rule = 'team-food') = (athlete_id IS NULL)", name="target"),
    )
    id: Mapped[int] = _pk()
    team_id: Mapped[int] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"))
    athlete_id: Mapped[int | None]
    rule: Mapped[str]
    status: Mapped[str]
    decided_by: Mapped[str]  # имя и должность на момент решения
    decided_at: Mapped[datetime] = _now()


class AuditEvent(Base):
    """Журнал аудита. Сервер только добавляет строки: права на изменение и удаление у него нет (см. cli.migrate).

    Имя спортсмена сюда не пишется — только ссылка на строку: после удаления спортсмена в журнале
    остаётся сам факт без имени.
    """

    __tablename__ = "audit_events"
    __table_args__ = (
        CheckConstraint(_in("kind", AUDIT_KINDS), name="kind"),
        CheckConstraint("jsonb_typeof(meta) = 'object'", name="meta"),
        Index("audit_events_team_id_id_idx", "team_id", "id"),
        Index("audit_events_athlete_id_at_idx", "athlete_id", "at"),
    )
    id: Mapped[int] = _pk()
    team_id: Mapped[int] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"))
    at: Mapped[datetime] = _now()
    kind: Mapped[str]
    code: Mapped[str]
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    actor_name: Mapped[str]
    actor_role: Mapped[str]
    athlete_id: Mapped[int | None] = mapped_column(ForeignKey("athletes.id", ondelete="SET NULL"))
    meta: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))


class KeyCheck(Base):
    """Одна зашифрованная строка: по ней сервер при запуске узнаёт, что ключ подходит к этой базе."""

    __tablename__ = "key_check"
    __table_args__ = (CheckConstraint("id = 1", name="single"),)
    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    sealed: Mapped[bytes]
