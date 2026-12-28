"""Сотрудники команды. Всё здесь — только для администратора."""
from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import accounts
from ..access import Access, Db, TeamAccess
from ..accounts import Email
from ..audit import record
from ..changes import Title
from ..errors import ApiError
from ..models import ROLES, LoginSession, Membership, Team, User
from ..state import millis

router = APIRouter(prefix="/teams/{team_id}/members", tags=["Сотрудники"])
Roles = Annotated[list[Literal["doctor", "coach", "psych", "admin"]], Field(min_length=1, max_length=4)]


def _admin(access: Access, db: Db) -> TeamAccess:
    access.need("admin")
    # Изменения состава идут по очереди: иначе два администратора могли бы одновременно снять друг друга
    db.refresh(access.team, with_for_update=True)
    return access


Admin = Annotated[TeamAccess, Depends(_admin)]


class NewMember(BaseModel):
    name: Title
    email: Email
    roles: Roles


class MemberPatch(BaseModel):
    name: Title | None = None
    roles: Roles | None = None
    active: bool | None = None


def _sorted(roles: Roles) -> list[str]:
    return [r for r in ROLES if r in roles]


def _find(db: Session, team: Team, user_id: int) -> tuple[Membership, User]:
    row = db.execute(select(Membership, User).join(User, User.id == Membership.user_id)
                     .where(Membership.team_id == team.id, Membership.user_id == user_id)).one_or_none()
    if row is None:
        raise ApiError(404, "no_member", "Сотрудника уже нет в команде")
    return row[0], row[1]


@router.get("")
def list_members(access: Access, db: Db) -> list[dict[str, Any]]:
    access.need("admin")
    seen = (select(LoginSession.user_id, func.max(LoginSession.last_seen_at).label("at"))
            .group_by(LoginSession.user_id).subquery())
    rows = db.execute(select(User, Membership, seen.c.at).join(Membership, Membership.user_id == User.id)
                      .outerjoin(seen, seen.c.user_id == User.id)
                      .where(Membership.team_id == access.team.id).order_by(Membership.created_at, User.id))
    return [{"id": u.id, "name": u.name, "email": u.email, "roles": m.roles, "active": m.active,
             "joined": u.password_hash is not None, "lastSeen": millis(at) if at else None} for u, m, at in rows]


@router.post("", status_code=201)
def add_member(body: NewMember, access: Admin, db: Db) -> dict[str, Any]:
    """Добавить сотрудника. link — одноразовый код для первого пароля; null, если учётная запись уже есть."""
    user, token = accounts.add_member(db, access.team, access.actor, body.name, body.email, _sorted(body.roles))
    db.commit()
    return {"id": user.id, "name": user.name, "link": token}


@router.patch("/{user_id}", status_code=204)
def change_member(user_id: int, body: MemberPatch, access: Admin, db: Db) -> None:
    membership, user = _find(db, access.team, user_id)
    team = access.team
    if body.name is not None and body.name != user.name:
        accounts.ensure_own_account(db, user, team)
        record(db, team.id, access.actor, "member.renamed", was=user.name, name=body.name)
        user.name = body.name
    if body.roles is not None and _sorted(body.roles) != membership.roles:
        if "admin" not in body.roles:
            accounts.ensure_admin_remains(db, team, user.id)
        membership.roles = _sorted(body.roles)
        record(db, team.id, access.actor, "member.roles", name=user.name, roles=membership.roles)
    if body.active is not None and body.active != membership.active:
        if not body.active:
            accounts.ensure_admin_remains(db, team, user.id)
        membership.active = body.active
        record(db, team.id, access.actor, "member.unblocked" if body.active else "member.blocked", name=user.name)
        db.flush()
        if not accounts.teams_of(db, user.id):
            db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
    db.commit()


@router.delete("/{user_id}", status_code=204)
def remove_member(user_id: int, access: Admin, db: Db) -> None:
    _, user = _find(db, access.team, user_id)
    accounts.remove_member(db, access.team, access.actor, user)
    db.commit()


@router.post("/{user_id}/password-link", status_code=201)
def issue_password_link(user_id: int, access: Admin, db: Db) -> dict[str, Any]:
    """Одноразовая ссылка: первый пароль или новый взамен забытого."""
    _, user = _find(db, access.team, user_id)
    accounts.ensure_own_account(db, user, access.team)
    token, expires = accounts.issue_link(db, user, access.user.id)
    record(db, access.team.id, access.actor, "password.link", name=user.name)
    db.commit()
    return {"link": token, "expires": millis(expires)}
