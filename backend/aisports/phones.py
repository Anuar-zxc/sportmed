"""Приложение на телефоне: одноразовые коды входа, ключи телефонов и кто с какого телефона обращается.

Код из 6 символов спортсмену выдаёт врач или тренер, себе сотрудник создаёт его в своём кабинете. По коду
телефон один раз получает длинный случайный ключ и дальше присылает его в заголовке Authorization.
Адреса приложения (/app/…) принимают только этот ключ, адреса кабинета — только cookie.
"""
from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import Depends, Request
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from . import accounts
from .access import Db, TeamAccess, find_team
from .audit import Actor, record
from .errors import ApiError
from .models import Athlete, LoginFailure, Phone, Team, User
from .security import new_token, token_hash
from .services import Services
from .teamdata import millis

ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # без 0 и O, 1 и I: их путают
ATHLETE_CODE, STAFF_CODE = timedelta(hours=72), timedelta(minutes=10)
RETRY = timedelta(minutes=10)  # столько код живёт после входа: ответ мог не дойти до телефона
ATHLETE_IDLE, STAFF_IDLE = timedelta(days=90), timedelta(days=30)  # столько телефон может не выходить на связь
APP_ROLES = frozenset({"doctor", "coach"})  # остальным ролям в приложении делать нечего
# Неверных кодов за 15 минут: с одного адреса (вся команда бывает в одной сети) и со всех вместе
MAX_PAIR, MAX_TOTAL = 30, 200


def _code_hash(svc: Services, code: str) -> bytes:
    """Код короткий, поэтому отпечаток — с ключом сервера: по дампу базы код не подобрать."""
    return svc.vault.index(f"app-code|{code}")


def issue_code(db: Session, svc: Services, owner: Athlete | User) -> tuple[str, datetime]:
    """Новый код вместо прежнего. Уже подключённый телефон работает, пока новый не войдёт по коду."""
    staff = isinstance(owner, User)
    code = "".join(secrets.choice(ALPHABET) for _ in range(6))
    expires = datetime.now(UTC) + (STAFF_CODE if staff else ATHLETE_CODE)
    column = Phone.user_id if staff else Phone.athlete_id
    values = {"code_hash": _code_hash(svc, code), "code_expires_at": expires}
    db.execute(insert(Phone).values({column.key: owner.id, **values})
               .on_conflict_do_update(index_elements=[column], set_=values))
    return code, expires


def connect(db: Session, svc: Services, code: str, device: str, ip: str) -> tuple[str, Phone]:
    """Обменять код на ключ. Прежний телефон этого человека отключается."""
    guesses = svc.vault.index("app-code")
    accounts.throttle(db, guesses, ip, MAX_PAIR, MAX_TOTAL)
    now = datetime.now(UTC)
    phone = db.scalar(select(Phone).where(Phone.code_hash == _code_hash(svc, code), Phone.code_expires_at > now)
                      .with_for_update())
    if phone is None or phone.code_expires_at is None or (phone.user_id and not teams_of(db, phone.user_id)):
        db.add(LoginFailure(email_key=guesses, ip=ip))
        db.commit()
        raise ApiError(404, "unknown_code", "Такой код не найден. Проверьте его у врача или тренера.")
    key, phone.key_hash = new_token()
    phone.device, phone.connected_at, phone.last_seen_at = device, now, now
    phone.code_expires_at = min(phone.code_expires_at, now + RETRY)
    return key, phone


def disconnect(db: Session, owner: Athlete | User) -> bool:
    """Отключить телефон и погасить код. False — отключать было нечего."""
    column = Phone.user_id if isinstance(owner, User) else Phone.athlete_id
    return db.scalar(delete(Phone).where(column == owner.id).returning(Phone.id)) is not None


def teams_of(db: Session, user_id: int) -> list[tuple[Team, list[str]]]:
    """Команды, которые сотрудник видит в приложении, и его роли в них."""
    found = [(team, [r for r in m.roles if r in APP_ROLES]) for team, m in accounts.teams_of(db, user_id)]
    return [(team, roles) for team, roles in found if roles]


def info(phone: Phone | None) -> dict[str, Any]:
    """Что показать в кабинете: подключённый телефон и до какого времени действует выданный код (сам код — нет)."""
    now = datetime.now(UTC)
    out: dict[str, Any] = {"device": None, "since": None, "seen": None, "codeUntil": None}
    if phone is None:
        return out
    if phone.connected_at and phone.last_seen_at and now - phone.last_seen_at <= _idle(phone):
        out.update(device=phone.device, since=millis(phone.connected_at), seen=millis(phone.last_seen_at))
    # Только что использованный код ещё действует несколько минут — для списка он уже не важен
    if phone.code_expires_at and phone.code_expires_at > now and not (
            phone.connected_at and phone.code_expires_at <= phone.connected_at + RETRY):
        out["codeUntil"] = millis(phone.code_expires_at)
    return out


# ---------- кто обращается ----------
def _idle(phone: Phone) -> timedelta:
    return STAFF_IDLE if phone.user_id else ATHLETE_IDLE


@dataclass(frozen=True)
class Login:
    phone: Phone
    user: User | None = None
    athlete: Athlete | None = None
    team: Team | None = None  # команда спортсмена


def owner(db: Session, phone: Phone) -> Login:
    if phone.user_id:
        return Login(phone, user=db.get_one(User, phone.user_id))
    athlete = db.get_one(Athlete, phone.athlete_id)
    return Login(phone, athlete=athlete, team=db.get_one(Team, athlete.team_id))


def _login(request: Request, db: Db) -> Login:
    scheme, _, key = request.headers.get("authorization", "").partition(" ")
    now = datetime.now(UTC)
    phone = None
    if scheme.lower() == "bearer" and key:
        phone = db.scalar(select(Phone).where(Phone.key_hash == token_hash(key.strip())))
    if phone is None or phone.last_seen_at is None or now - phone.last_seen_at > _idle(phone):
        raise ApiError(401, "signed_out", "Войдите по коду от врача или тренера")
    if now - phone.last_seen_at > timedelta(minutes=1):
        db.execute(update(Phone).where(Phone.id == phone.id).values(last_seen_at=now))
        db.commit()
    return owner(db, phone)


AnyPhone = Annotated[Login, Depends(_login)]


@dataclass(frozen=True)
class AthleteAccess:
    team: Team
    athlete: Athlete
    actor: Actor


def athlete_actor(phone: Phone) -> Actor:
    return Actor(None, "Спортсмен", f"Приложение · {phone.device}")


def _athlete_only(login: AnyPhone) -> AthleteAccess:
    if login.athlete is None or login.team is None:
        raise ApiError(403, "forbidden", "Это может сделать только спортсмен")
    return AthleteAccess(login.team, login.athlete, athlete_actor(login.phone))


AthletePhone = Annotated[AthleteAccess, Depends(_athlete_only)]


def _staff_only(team_id: str, request: Request, login: AnyPhone, db: Db) -> TeamAccess:
    if login.user is None:
        raise ApiError(403, "forbidden", "Это могут делать только врач и тренер")
    return find_team(db, login.user, team_id, request.headers.get("x-asp-role"), APP_ROLES)


StaffPhone = Annotated[TeamAccess, Depends(_staff_only)]


def log_staff(db: Session, user: User, code: str, **meta: Any) -> None:
    """Вход и выход сотрудника в приложении видят администраторы команд, которые он в нём открывает."""
    for team, roles in teams_of(db, user.id):
        record(db, team.id, accounts.actor_for(user, frozenset(roles)), code, **meta)
