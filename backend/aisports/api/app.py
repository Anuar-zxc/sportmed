"""Приложение на телефоне. Все адреса здесь принимают ключ телефона, cookie кабинета они не читают.

Описание для разработчика приложения — backend/APP.md.
"""
from __future__ import annotations

from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request, Response
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy.orm import Session

from .. import bands, checkins, clearances, consents, phones, records, state
from ..access import Db, Svc, client_ip
from ..audit import record
from ..changes import PublicId, Verdict
from ..errors import ApiError, Rejected
from ..models import Athlete
from ..phones import AnyPhone, AthleteAccess, AthletePhone, Login, StaffPhone
from ..services import Services
from ..teamdata import TeamData

router = APIRouter(prefix="/app", tags=["Приложение"])
Since = Annotated[int, Query(ge=0)]
View = Annotated[str, Query(max_length=40)]


def _code(value: str) -> str:
    code = "".join(value.split()).replace("-", "").upper()
    if len(code) != 6:
        raise ValueError("в коде 6 символов")
    return code


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Code(_Body):
    code: Annotated[str, StringConstraints(max_length=20), AfterValidator(_code)]
    device: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)] = "Телефон"


class OwnConsents(_Body):
    personal: bool
    health: bool
    adult: bool
    version: Annotated[str, StringConstraints(strip_whitespace=True, max_length=20)] | None = None


class Answers(_Body):
    """Как в записи за день: 5 — хорошо, то есть нет усталости, боли и стресса."""

    readiness: records.Ten | None = None
    sleep_quality: records.Score | None = None
    fatigue: records.Score | None = None
    soreness: records.Score | None = None
    stress: records.Score | None = None
    mood: records.Score | None = None
    sleep_hours: Annotated[float, Field(ge=0, le=16)] | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None

    @model_validator(mode="after")
    def _not_empty(self) -> Answers:
        if all(getattr(self, k) is None for k in records.ANSWERED):
            raise ValueError("нет ни одного ответа")
        return self


class Training(_Body):
    minutes: checkins.Minutes
    rpe: records.Ten


class AppCheckin(_Body):
    day: date
    sent: checkins.Millis
    answers: Answers
    training: Training | None = None


class AppBand(records.Band):
    @model_validator(mode="after")
    def _has_time(self) -> AppBand:
        if self.ts is None and any(v is not None for v in (self.hr, self.spo2, self.hrv, self.ecg)):
            raise ValueError("к замеру нужно время ts")
        return self


class BandDays(_Body):
    days: Annotated[dict[date, AppBand], Field(min_length=1, max_length=31)]


# ---------- вход ----------
def _me(db: Session, svc: Services, login: Login) -> dict[str, Any]:
    if login.athlete and login.team:
        profile = TeamData(db, svc.vault, login.team).profile(login.athlete)
        return {"role": "athlete", "team": {"id": login.team.public_id, "name": login.team.name},
                "athlete": {"id": login.athlete.public_id, **profile}, "consents": consents.given(db, login.athlete)}
    user = login.user
    assert user is not None  # noqa: S101 — владельцев у телефона ровно один (phones_owner_check)
    return {"role": "staff", "user": {"id": user.id, "name": user.name},
            "teams": [{"id": t.public_id, "name": t.name, "roles": roles} for t, roles in phones.teams_of(db, user.id)]}


@router.post("/session", status_code=201)
def sign_in(body: Code, request: Request, db: Db, svc: Svc) -> dict[str, Any]:
    """Обменять код на ключ телефона. Ключ показывается один раз: в базе остаётся только его отпечаток."""
    key, phone = phones.connect(db, svc, body.code, body.device, client_ip(request))
    login = phones.owner(db, phone)
    if login.athlete and login.team:
        record(db, login.team.id, phones.athlete_actor(phone), "app.connected", login.athlete.id, device=body.device)
    elif login.user:
        phones.log_staff(db, login.user, "app.signin", device=body.device)
    db.commit()
    return {"key": key, **_me(db, svc, login)}


@router.get("/session")
def read_session(login: AnyPhone, db: Db, svc: Svc) -> dict[str, Any]:
    """Кто вошёл. 401 — телефон отключили: сотрите ключ и покажите экран с кодом."""
    return _me(db, svc, login)


@router.delete("/session", status_code=204)
def sign_out(login: AnyPhone, db: Db) -> None:
    if login.athlete and login.team:
        phones.disconnect(db, login.athlete)
        record(db, login.team.id, phones.athlete_actor(login.phone), "app.disconnected", login.athlete.id)
    elif login.user:
        phones.disconnect(db, login.user)
        phones.log_staff(db, login.user, "app.signout")
    db.commit()


# ---------- спортсмен ----------
def _own(db: Session, svc: Services, me: AthleteAccess) -> tuple[TeamData, Athlete]:
    """Закрыть команду на запись. Спортсмена могли удалить, пока запрос ждал своей очереди."""
    data = TeamData(db, svc.vault, me.team).lock()
    athlete = data.athletes.get(me.athlete.public_id)
    if athlete is None:
        raise ApiError(401, "signed_out", "Войдите по коду от врача или тренера")
    return data, athlete


@router.get("/state", responses={204: {"description": "Ничего не изменилось"}})
def read_own_state(me: AthletePhone, db: Db, svc: Svc, since: Since = 0, view: View = "") -> Any:
    """Свои данные. Форма ответа — как у команды, но спортсмен в ней один."""
    roles = frozenset({records.ATHLETE})
    if since == me.team.rev and view == state.view_name(roles):
        return Response(status_code=204)
    return state.build(svc, TeamData(db, svc.vault, me.team), roles, since, view, only=me.athlete)


@router.put("/consents")
def set_consents(body: OwnConsents, me: AthletePhone, db: Db, svc: Svc) -> dict[str, bool]:
    """Разрешить сбор данных или отозвать разрешение. В ответе — что действует: health несовершеннолетнего
    остаётся false, пока администратор не отметит согласие родителя."""
    data, athlete = _own(db, svc, me)
    consents.save(data, athlete, body.model_dump(exclude={"version"}), body.version or None, me.actor)
    db.commit()
    return consents.given(db, athlete)


@router.post("/checkins", status_code=201, responses={200: {"description": "Этот ответ уже принят"}})
def post_checkin(body: AppCheckin, me: AthletePhone, response: Response, db: Db, svc: Svc) -> dict[str, str]:
    """Утренний чек-ин. Повторная отправка безопасна."""
    data, athlete = _own(db, svc, me)
    consents.need(db, athlete)
    answers = {k: v for k, v in body.answers.model_dump(exclude_none=True).items() if v != ""}
    training = body.training
    reply = checkins.Checkin(body.day, body.sent, answers, training.minutes if training else None,
                             training.rpe if training else None)
    status = checkins.accept(data, athlete, reply, me.actor)
    db.commit()
    if status == "duplicate":
        response.status_code = 200
    return {"status": status}


@router.post("/band")
def post_band(body: BandDays, me: AthletePhone, db: Db, svc: Svc) -> dict[str, int]:
    """Замеры браслета по дням. Части записи (day, ecg, hr…) дополняют друг друга; повтор безопасен."""
    data, athlete = _own(db, svc, me)
    consents.need(db, athlete)
    changed = bands.save(data, athlete, body.days, me.actor)
    db.commit()
    return {"changed": changed}


# ---------- врач и тренер ----------
@router.get("/teams/{team_id}/state", responses={204: {"description": "Ничего не изменилось"}})
def read_team_state(access: StaffPhone, db: Db, svc: Svc, since: Since = 0, view: View = "") -> Any:
    """Данные команды: те же, что получает кабинет для этой роли."""
    if since == access.team.rev and view == state.view_name(access.roles):
        return Response(status_code=204)
    return state.build(svc, TeamData(db, svc.vault, access.team), access.roles, since, view)


@router.put("/teams/{team_id}/clearances/{athlete}/{day}", status_code=204)
def set_clearance(athlete: PublicId, day: date, body: Verdict, access: StaffPhone, db: Db, svc: Svc) -> None:
    """Решение на день. Его увидит спортсмен."""
    data = TeamData(db, svc.vault, access.team).lock()
    a = data.athletes.get(athlete)
    if a is None:
        raise ApiError(404, "no_athlete", "Спортсмена уже нет в составе")
    try:
        clearances.put(data, a, day, body.status, body.comment or None, access.roles, access.actor)
    except Rejected as e:
        raise ApiError(409 if e.code == "doctor_decided" else 422, e.code, e.message) from e
    data.finish()
    db.commit()
