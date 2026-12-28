"""Кто обращается и к чему у него есть доступ. Каждый запрос к данным идёт через team_access."""
from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Depends, Request, Response
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from .audit import ROLE_TITLES, Actor
from .errors import ApiError
from .models import ROLES, LoginSession, Membership, Team, User
from .security import new_token, token_hash
from .services import Services

SESSION_IDLE = timedelta(hours=12)  # без действий пользователя
SESSION_MAX = timedelta(days=7)  # с момента входа, даже если работать без перерыва


def _services(request: Request) -> Services:
    return request.app.state.services


Svc = Annotated[Services, Depends(_services)]


def _db(svc: Svc) -> Iterator[Session]:
    with svc.sessions() as db:
        yield db


Db = Annotated[Session, Depends(_db)]


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "0.0.0.0"  # noqa: S104


# ---------- вход ----------
def open_session(db: Session, svc: Services, user: User, response: Response) -> None:
    token, digest = new_token()
    now = datetime.now(UTC)
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now))
    db.add(LoginSession(token_hash=digest, user_id=user.id, last_seen_at=now, expires_at=now + SESSION_MAX))
    response.set_cookie(svc.settings.cookie_name, token, max_age=int(SESSION_MAX.total_seconds()), path="/",
                        secure=svc.settings.secure, httponly=True, samesite="strict")


def close_session(db: Session, svc: Services, request: Request, response: Response) -> None:
    token = request.cookies.get(svc.settings.cookie_name)
    if token:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))
    response.delete_cookie(svc.settings.cookie_name, path="/", secure=svc.settings.secure, httponly=True,
                           samesite="strict")


def find_user(request: Request, db: Db, svc: Svc) -> User | None:
    token = request.cookies.get(svc.settings.cookie_name)
    if not token:
        return None
    now = datetime.now(UTC)
    row = db.execute(
        select(LoginSession, User).join(User, User.id == LoginSession.user_id).where(
            LoginSession.token_hash == token_hash(token),
            LoginSession.expires_at > now,
            LoginSession.last_seen_at > now - SESSION_IDLE,
        )
    ).one_or_none()
    if row is None:
        return None
    session, user = row
    # Фоновый опрос открытой вкладки — не действие: забытый кабинет закроется сам
    if "x-asp-poll" not in request.headers and now - session.last_seen_at > timedelta(minutes=1):
        db.execute(update(LoginSession).where(LoginSession.id == session.id).values(last_seen_at=now))
        db.commit()
    return user


MaybeUser = Annotated[User | None, Depends(find_user)]


def _require_user(user: MaybeUser) -> User:
    if user is None:
        raise ApiError(401, "signed_out", "Войдите в кабинет")
    return user


CurrentUser = Annotated[User, Depends(_require_user)]


# ---------- команда ----------
@dataclass(frozen=True)
class TeamAccess:
    team: Team
    user: User
    roles: frozenset[str]
    actor: Actor

    def need(self, *roles: str) -> None:
        if not self.roles.intersection(roles):
            who = " или ".join(ROLE_TITLES[r].lower() for r in roles)
            raise ApiError(403, "forbidden", f"Это может сделать только {who}")


def actor_for(user: User, roles: frozenset[str], acting: str | None = None) -> Actor:
    role = acting if acting in roles else next(r for r in ROLES if r in roles)
    return Actor(user.id, user.name, ROLE_TITLES[role])


def find_team(db: Session, user: User, team_id: str, acting: str | None,
              allowed: frozenset[str] = frozenset(ROLES)) -> TeamAccess:
    """Команда и права сотрудника в ней. allowed — какие роли здесь действуют: в приложении не все."""
    row = db.execute(
        select(Team, Membership).join(Membership, Membership.team_id == Team.id).where(
            Team.public_id == team_id, Membership.user_id == user.id, Membership.active)
    ).one_or_none()
    roles = frozenset(row[1].roles) & allowed if row else frozenset[str]()
    if row is None or not roles:
        # Чужая команда и несуществующая неотличимы
        raise ApiError(404, "no_team", "Команда не найдена или доступ закрыт")
    return TeamAccess(row[0], user, roles, actor_for(user, roles, acting))


def _team_access(team_id: str, request: Request, user: CurrentUser, db: Db) -> TeamAccess:
    return find_team(db, user, team_id, request.headers.get("x-asp-role"))


Access = Annotated[TeamAccess, Depends(_team_access)]
