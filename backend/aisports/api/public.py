"""Без входа: приём чек-инов и проверка, что сервер жив."""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Response
from pydantic import BaseModel, StringConstraints
from sqlalchemy import text

from .. import checkins
from ..access import Db, Svc

router = APIRouter()


class CheckinBody(BaseModel):
    team: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{4,40}$")]
    athlete: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,40}$")]
    blob: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{40,4000}$")]


@router.post("/checkins", status_code=201, tags=["Чек-ин"], responses={200: {"description": "Этот ответ уже принят"}})
def post_checkin(body: CheckinBody, response: Response, db: Db, svc: Svc) -> dict[str, str]:
    """Зашифрованный ответ спортсмена. Повторная отправка безопасна."""
    status = checkins.accept_link(db, svc, body.team, body.athlete, body.blob)
    db.commit()
    if status == "duplicate":
        response.status_code = 200
    return {"status": status}


@router.get("/health", tags=["Служебное"])
def health(db: Db) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok"}
