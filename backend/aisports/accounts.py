"""Учётные записи: вход, пароли, одноразовые ссылки, состав сотрудников команды."""
from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Response
from pydantic import AfterValidator, StringConstraints
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .access import actor_for, open_session
from .audit import Actor, record
from .errors import ApiError
from .models import LoginFailure, LoginSession, Membership, PasswordLink, Phone, Team, User
from .security import new_token, password_problem, token_hash
from .services import Services

LINK_TTL = {"invite": timedelta(hours=72), "reset": timedelta(hours=24)}
WINDOW = timedelta(minutes=15)
# Неудачных попыток за 15 минут: с одного адреса к одной почте, к одной почте отовсюду, с одного адреса ко всем
MAX_PAIR, MAX_EMAIL, MAX_IP = 5, 20, 50


def _email(value: str) -> str:
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]{2,}", value):
        raise ValueError("похоже, в адресе опечатка")
    return value


Email = Annotated[str, StringConstraints(strip_whitespace=True, max_length=254), AfterValidator(_email)]


def by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(func.lower(User.email) == func.lower(email.strip())))


def teams_of(db: Session, user_id: int) -> list[tuple[Team, Membership]]:
    rows = db.execute(select(Team, Membership).join(Membership, Membership.team_id == Team.id)
                      .where(Membership.user_id == user_id, Membership.active).order_by(Team.id))
    return [(team, membership) for team, membership in rows]


def log_everywhere(db: Session, user: User, code: str) -> None:
    """Событие учётной записи видят администраторы всех её команд."""
    for team, membership in teams_of(db, user.id):
        record(db, team.id, actor_for(user, frozenset(membership.roles)), code)


# ---------- вход ----------
def throttle(db: Session, key: bytes, ip: str, max_pair: int, max_key: int) -> None:
    """Остановить перебор. key — что подбирают: отпечаток почты или общий на все коды приложения."""
    now = datetime.now(UTC)
    db.execute(delete(LoginFailure).where(LoginFailure.at < now - timedelta(days=1)))
    since = now - WINDOW
    recent = LoginFailure.at > since
    same_key, same_ip = LoginFailure.email_key == key, LoginFailure.ip == ip
    pair, total, address = db.execute(select(
        func.count().filter(same_key, same_ip), func.count().filter(same_key), func.count().filter(same_ip),
    ).where(recent, same_key | same_ip)).one()
    if pair >= max_pair or total >= max_key or address >= MAX_IP:
        raise ApiError(429, "too_many", "Слишком много попыток входа. Подождите 15 минут.",
                       retry_after=int(WINDOW.total_seconds()))


def check_password(db: Session, svc: Services, email: str, password: str, ip: str) -> User:
    """Проверить почту и пароль. Неудача записывается сразу: подбор ограничен, в том числе и для вошедшего."""
    key = svc.vault.index(email.strip().lower())
    throttle(db, key, ip, MAX_PAIR, MAX_EMAIL)
    user = by_email(db, email)
    if not svc.passwords.verify(user.password_hash if user else None, password) or user is None:
        db.add(LoginFailure(email_key=key, ip=ip))
        if user is not None:
            log_everywhere(db, user, "signin.failed")
        db.commit()
        raise ApiError(401, "bad_credentials", "Неверная почта или пароль")
    db.execute(delete(LoginFailure).where(LoginFailure.email_key == key, LoginFailure.ip == ip))
    if user.password_hash and svc.passwords.outdated(user.password_hash):
        user.password_hash = svc.passwords.hash(password)
    return user


def sign_in(db: Session, svc: Services, email: str, password: str, ip: str, response: Response) -> User:
    user = check_password(db, svc, email, password, ip)
    open_session(db, svc, user, response)
    log_everywhere(db, user, "signin")
    db.commit()
    return user


# ---------- пароли ----------
def close_everywhere(db: Session, user: User) -> None:
    """Закрыть все открытые кабинеты сотрудника и отключить его телефон."""
    db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
    db.execute(delete(Phone).where(Phone.user_id == user.id))


def set_password(db: Session, svc: Services, user: User, password: str) -> None:
    """Новый пароль закрывает все открытые кабинеты, отключает телефон и гасит выданные ссылки."""
    problem = password_problem(password, user.email)
    if problem:
        raise ApiError(422, "weak_password", problem)
    user.password_hash = svc.passwords.hash(password)
    user.password_set_at = datetime.now(UTC)
    close_everywhere(db, user)
    db.execute(delete(PasswordLink).where(PasswordLink.user_id == user.id))


def issue_link(db: Session, user: User, created_by: int | None) -> tuple[str, datetime]:
    """Одноразовая ссылка для пароля. Прежние ссылки этого человека перестают действовать."""
    purpose = "reset" if user.password_hash else "invite"
    token, digest = new_token()
    expires = datetime.now(UTC) + LINK_TTL[purpose]
    db.execute(delete(PasswordLink).where(PasswordLink.user_id == user.id))
    db.add(PasswordLink(token_hash=digest, user_id=user.id, purpose=purpose, created_by=created_by, expires_at=expires))
    return token, expires


def find_link(db: Session, token: str) -> tuple[PasswordLink, User]:
    row = db.execute(
        select(PasswordLink, User).join(User, User.id == PasswordLink.user_id)
        .where(PasswordLink.token_hash == token_hash(token), PasswordLink.expires_at > datetime.now(UTC))
        .with_for_update(of=PasswordLink)
    ).one_or_none()
    if row is None:
        raise ApiError(404, "unknown_link", "Ссылка уже использована или устарела. Попросите у администратора новую.")
    return row[0], row[1]


# ---------- сотрудники ----------
def in_other_teams(db: Session, user_id: int, team_id: int) -> bool:
    return bool(db.scalar(select(func.count()).where(Membership.user_id == user_id, Membership.team_id != team_id)))


def ensure_own_account(db: Session, user: User, team: Team) -> None:
    """Иначе администратор одной команды сменил бы пароль человеку из другой и вошёл бы туда."""
    if in_other_teams(db, user.id, team.id):
        raise ApiError(409, "shared_account",
                       "Сотрудник работает и в другой команде: имя и пароль меняет он сам или оператор сервера")


def ensure_admin_remains(db: Session, team: Team, without: int) -> None:
    others = db.scalar(select(func.count(Membership.user_id)).join(User, User.id == Membership.user_id).where(
        Membership.team_id == team.id, Membership.user_id != without, Membership.active,
        Membership.roles.contains(["admin"]), User.password_hash.is_not(None)))
    if not others:
        raise ApiError(409, "last_admin", "Это единственный администратор команды — сначала назначьте другого")


def add_member(
    db: Session, team: Team, actor: Actor, name: str, email: str, roles: list[str]
) -> tuple[User, str | None]:
    """Добавить сотрудника. Ссылка для пароля нужна только новой учётной записи."""
    user = by_email(db, email)
    if user is None:
        user = User(email=email, name=name)
        db.add(user)
        db.flush()
    elif db.get(Membership, (team.id, user.id)):
        raise ApiError(409, "already_member", "Сотрудник с такой почтой уже есть в команде")
    db.add(Membership(team_id=team.id, user_id=user.id, roles=roles))
    db.flush()
    token = None
    if user.password_hash is None and not in_other_teams(db, user.id, team.id):
        token, _ = issue_link(db, user, actor.id)
    record(db, team.id, actor, "member.added", name=user.name, roles=roles)
    return user, token


def remove_member(db: Session, team: Team, actor: Actor, user: User) -> None:
    ensure_admin_remains(db, team, user.id)
    record(db, team.id, actor, "member.removed", name=user.name)
    db.execute(delete(Membership).where(Membership.team_id == team.id, Membership.user_id == user.id))
    if not teams_exist(db, user.id):
        db.delete(user)  # больше нигде не работает — учётная запись не нужна; в журнале остаётся имя


def teams_exist(db: Session, user_id: int) -> bool:
    return bool(db.scalar(select(func.count()).where(Membership.user_id == user_id)))
