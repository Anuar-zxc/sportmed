"""Данные команды: состояние, правки, ссылки на чек-ин, перенос, журнал."""
from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import audit, importing, phones, state
from ..access import Access, Db, Svc, TeamAccess
from ..changes import Changes, PublicId, Title
from ..crypto import invite_hash
from ..errors import ApiError
from ..models import AuditEvent, Phone
from ..records import STAFF_ROLES
from ..teamdata import TeamData, link_key, millis
from ..teams import rotate_link_key

router = APIRouter(prefix="/teams/{team_id}", tags=["Команда"])
View = Annotated[str, Field(max_length=40)]


class ChangeSet(BaseModel):
    since: int = 0
    view: View = ""
    ops: Annotated[list[Any], Field(max_length=5000)]


class TeamPatch(BaseModel):
    name: Title


class AthleteList(BaseModel):
    athletes: Annotated[list[PublicId], Field(min_length=1, max_length=60)]


class ReportEvent(BaseModel):
    type: Literal["team", "risk", "pilot", "print", "audit"]


def _fresh(db: Db, svc: Svc, access: TeamAccess, since: int, view: str) -> dict[str, Any]:
    return state.build(svc, TeamData(db, svc.vault, access.team), access.roles, since, view)


@router.get("/state", responses={204: {"description": "Ничего не изменилось"}})
def read_state(
    access: Access, db: Db, svc: Svc, since: int = 0, view: Annotated[str, Query(max_length=40)] = ""
) -> Any:
    """Данные команды. С since — только то, что изменилось после этого номера; 204 — изменений нет."""
    if since == access.team.rev and view == state.view_name(access.roles):
        return Response(status_code=204)
    return _fresh(db, svc, access, since, view)


@router.post("/changes")
def apply_changes(body: ChangeSet, access: Access, db: Db, svc: Svc) -> dict[str, Any]:
    """Сохранить правки. В ответе — отказы по отдельным правкам и всё новое после since."""
    data = TeamData(db, svc.vault, access.team).lock()
    rejected = Changes(data, access.roles, access.actor).apply(body.ops)
    db.commit()
    return {"rejected": rejected, "state": _fresh(db, svc, access, body.since, body.view)}


@router.patch("", status_code=204)
def rename_team(body: TeamPatch, access: Access, db: Db, svc: Svc) -> None:
    access.need("admin")
    data = TeamData(db, svc.vault, access.team).lock()
    if access.team.name != body.name:
        audit.record(db, access.team.id, access.actor, "team.renamed", was=access.team.name, name=body.name)
        access.team.name = body.name
        data.changed = True
        data.finish()
    db.commit()


@router.post("/invites")
def issue_invites(body: AthleteList, access: Access, db: Db, svc: Svc) -> list[dict[str, str]]:
    """Личные ссылки на чек-ин (часть после «#»). Ключ команды сервер не отдаёт никому."""
    data = TeamData(db, svc.vault, access.team)
    key, out, last = link_key(svc.vault, access.team), [], None
    for public_id in body.athletes:
        a = data.athletes.get(public_id)
        if a is not None:
            last = a
            name = data.profile(a)["name"]
            out.append({"athlete": public_id, "hash": invite_hash(key, access.team.link_id, public_id, name)})
    if not out or last is None:
        raise ApiError(404, "no_athlete", "Спортсмена уже нет в составе")
    audit.record(db, access.team.id, access.actor, "links.issued", last.id if len(out) == 1 else None, n=len(out))
    db.commit()
    return out


@router.post("/link-key", status_code=204)
def rotate_links(access: Access, db: Db, svc: Svc) -> None:
    """Сменить ключ ссылок: все выданные ссылки на чек-ин перестают работать."""
    access.need("admin")
    data = TeamData(db, svc.vault, access.team).lock()
    rotate_link_key(svc.vault, access.team)
    audit.record(db, access.team.id, access.actor, "links.rotated")
    data.changed = True
    data.finish()
    db.commit()


# ---------- приложение спортсмена ----------
@router.get("/phones")
def list_phones(access: Access, db: Db, svc: Svc) -> dict[str, dict[str, Any]]:
    """Кто из спортсменов вошёл в приложение и кому выдан код."""
    access.need("doctor", "coach", "admin")
    data = TeamData(db, svc.vault, access.team)
    ids = {a.id: public_id for public_id, a in data.athletes.items()}
    found = {p.athlete_id: p for p in db.scalars(select(Phone).where(Phone.athlete_id.in_(ids)))}
    return {public_id: phones.info(found.get(row_id)) for row_id, public_id in ids.items()}


@router.post("/app-codes", status_code=201)
def issue_app_codes(body: AthleteList, access: Access, db: Db, svc: Svc) -> dict[str, dict[str, Any]]:
    """Личные коды для входа в приложение. По коду открываются данные о здоровье, поэтому администратор без
    роли врача или тренера выдать его не может: иначе он прочитал бы то, чего не видит в кабинете."""
    access.need(*phones.APP_ROLES)
    data = TeamData(db, svc.vault, access.team).lock()
    chosen = [data.athletes[i] for i in dict.fromkeys(body.athletes) if i in data.athletes]
    if not chosen:
        raise ApiError(404, "no_athlete", "Спортсмена уже нет в составе")
    out = {}
    for a in chosen:
        code, expires = phones.issue_code(db, svc, a)
        out[a.public_id] = {"code": code, "expires": millis(expires)}
    audit.record(db, access.team.id, access.actor, "app.codes", chosen[0].id if len(chosen) == 1 else None,
                 n=len(chosen))
    db.commit()
    return out


@router.delete("/phones/{athlete}", status_code=204)
def disconnect_phone(athlete: PublicId, access: Access, db: Db, svc: Svc) -> None:
    """Отключить телефон спортсмена и погасить его код."""
    access.need("doctor", "coach", "admin")
    a = TeamData(db, svc.vault, access.team).athletes.get(athlete)
    if a and phones.disconnect(db, a):
        audit.record(db, access.team.id, access.actor, "app.disconnected", a.id)
        db.commit()


@router.post("/import")
def import_team(body: importing.ImportBody, access: Access, db: Db, svc: Svc) -> dict[str, int]:
    """Перенести команду из браузера или из файла копии. Дни, которые уже есть в базе, не меняются."""
    access.need("admin", "doctor")
    result = importing.run(TeamData(db, svc.vault, access.team).lock(), body, access.actor)
    db.commit()
    return result


@router.post("/reports", status_code=204)
def log_report(body: ReportEvent, access: Access, db: Db) -> None:
    """Отметить выгрузку в журнале: файл собирает браузер, сервер об этом иначе не узнает."""
    access.need(*(STAFF_ROLES | {"admin"}))
    audit.record(db, access.team.id, access.actor, "report", type=body.type)
    db.commit()


@router.get("/audit")
def read_audit(access: Access, db: Db, svc: Svc, before: int | None = None,
               limit: Annotated[int, Query(ge=1, le=1000)] = 200) -> dict[str, Any]:
    """Журнал аудита, новые события первыми. Следующая страница — before=next."""
    access.need("admin")
    query = select(AuditEvent).where(AuditEvent.team_id == access.team.id)
    if before is not None:
        query = query.where(AuditEvent.id < before)
    rows = list(db.scalars(query.order_by(AuditEvent.id.desc()).limit(limit + 1)))
    data = TeamData(db, svc.vault, access.team)
    names = {a.id: data.profile(a)["name"] for a in data.athletes.values()}
    return {
        "items": [{"id": e.id, "ts": millis(e.at), "kind": e.kind, "by": e.actor_name, "role": e.actor_role,
                   "text": audit.render(e, names.get(e.athlete_id) if e.athlete_id else None)} for e in rows[:limit]],
        "next": rows[limit - 1].id if len(rows) > limit else None,
    }
