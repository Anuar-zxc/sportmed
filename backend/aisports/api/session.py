"""Вход, выход и пароль."""
from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import accounts, phones
from ..access import CurrentUser, Db, MaybeUser, Svc, client_ip, close_session, open_session
from ..errors import ApiError
from ..models import Phone, User
from ..security import PASSWORD_MAX
from ..teamdata import millis

router = APIRouter(tags=["Вход"])
Password = Annotated[str, Field(max_length=PASSWORD_MAX)]
Token = Annotated[str, Field(min_length=20, max_length=100)]


class SignIn(BaseModel):
    email: Annotated[str, Field(max_length=254)]
    password: Password


class LinkToken(BaseModel):
    token: Token


class NewPassword(LinkToken):
    password: Password


class ChangePassword(BaseModel):
    current: Password
    password: Password


def _me(db: Session, user: User | None) -> dict[str, Any]:
    if user is None:
        return {"user": None, "teams": []}
    return {
        "user": {"id": user.id, "name": user.name, "email": user.email},
        "teams": [{"id": t.public_id, "name": t.name, "roles": m.roles} for t, m in accounts.teams_of(db, user.id)],
    }


@router.get("/session")
def read_session(user: MaybeUser, db: Db) -> dict[str, Any]:
    """Кто вошёл. Без входа — user: null, а не ошибка."""
    return _me(db, user)


@router.post("/session", status_code=201)
def sign_in(body: SignIn, request: Request, response: Response, db: Db, svc: Svc) -> dict[str, Any]:
    user = accounts.sign_in(db, svc, body.email, body.password, client_ip(request), response)
    return _me(db, user)


@router.delete("/session", status_code=204)
def sign_out(user: MaybeUser, request: Request, response: Response, db: Db, svc: Svc) -> None:
    if user is not None:
        accounts.log_everywhere(db, user, "signout")
    close_session(db, svc, request, response)
    db.commit()


@router.put("/session/password", status_code=204)
def change_password(
    body: ChangePassword, user: CurrentUser, request: Request, response: Response, db: Db, svc: Svc
) -> None:
    """Сменить свой пароль. Остальные открытые кабинеты закроются."""
    # Проверка текущего пароля считается попыткой входа: украденная сессия не поможет его подобрать
    accounts.check_password(db, svc, user.email, body.current, client_ip(request))
    accounts.set_password(db, svc, user, body.password)
    open_session(db, svc, user, response)
    accounts.log_everywhere(db, user, "password.changed")
    db.commit()


# ---------- свой телефон ----------
@router.get("/session/phone")
def read_own_phone(user: CurrentUser, db: Db) -> dict[str, Any]:
    return phones.info(db.scalar(select(Phone).where(Phone.user_id == user.id)))


@router.post("/session/phone", status_code=201)
def issue_own_code(user: CurrentUser, db: Db, svc: Svc) -> dict[str, Any]:
    """Код, чтобы войти в приложение со своего телефона. Создать его может только сам сотрудник."""
    if not phones.teams_of(db, user.id):
        raise ApiError(403, "forbidden", "Приложением пользуются врач и тренер")
    code, expires = phones.issue_code(db, svc, user)
    phones.log_staff(db, user, "app.code")
    db.commit()
    return {"code": code, "expires": millis(expires)}


@router.delete("/session/phone", status_code=204)
def disconnect_own_phone(user: CurrentUser, db: Db) -> None:
    if phones.disconnect(db, user):
        phones.log_staff(db, user, "app.signout")
    db.commit()


@router.post("/password-links/lookup")
def look_up_link(body: LinkToken, db: Db) -> dict[str, Any]:
    """Чья это ссылка — показать до ввода пароля. Секрет в теле запроса, чтобы он не попал в журналы веб-сервера."""
    link, user = accounts.find_link(db, body.token)
    return {"purpose": link.purpose, "name": user.name, "email": user.email,
            "teams": [t.name for t, _ in accounts.teams_of(db, user.id)]}


@router.post("/password-links/redeem", status_code=201)
def redeem_link(body: NewPassword, response: Response, db: Db, svc: Svc) -> dict[str, Any]:
    """Задать пароль по ссылке и сразу войти."""
    _, user = accounts.find_link(db, body.token)
    accounts.set_password(db, svc, user, body.password)
    open_session(db, svc, user, response)
    accounts.log_everywhere(db, user, "password.set")
    db.commit()
    return _me(db, user)
