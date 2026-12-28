"""Приём утренних чек-инов со страницы /checkin.

Спортсмен входит не по паролю, а по личной ссылке: телефон шифрует ответ ключом из неё, сервер
выводит тот же ключ и проверяет подпись. Подделать ответ без ссылки нельзя, а сменив ключ команды,
можно отозвать все ссылки сразу.
"""
from __future__ import annotations

import math
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import records
from .audit import ATHLETE, record
from .crypto import SealError, athlete_link_key, open_checkin
from .errors import ApiError
from .models import Athlete, AuditEvent, Team
from .records import Score, Ten
from .services import Services
from .teamdata import TeamData, link_key

MAX_PER_DAY = 30  # чек-инов от одного спортсмена за сутки: исправления — да, поток — нет


class Answers(BaseModel):
    model_config = ConfigDict(extra="forbid")

    readiness: Ten
    fatigue: Score | None = None
    soreness: Score | None = None
    sleepq: Score | None = None
    stress: Score | None = None
    mood: Score | None = None
    sleeph: Annotated[float, Field(ge=0, le=16)] | None = None
    rpe: Ten | None = None
    dur: Annotated[float, Field(ge=0, le=600)] | None = None
    note: Annotated[str, Field(max_length=300)] | None = None


class Reply(BaseModel):
    v: int
    t: str
    a: str
    d: date
    ts: Annotated[int, Field(ge=0)]
    r: Answers


def _bad_link() -> ApiError:
    return ApiError(404, "unknown_link", "Ссылка больше не действует. Попросите у специалиста новую.")


def accept(db: Session, svc: Services, link_id: str, athlete_id: str, blob: str) -> str:
    """Проверить и сохранить ответ. Возвращает accepted или duplicate."""
    team = db.scalar(select(Team).where(Team.link_id == link_id))
    if team is None:
        raise _bad_link()
    athlete = db.scalar(select(Athlete).where(Athlete.team_id == team.id, Athlete.public_id == athlete_id))
    if athlete is None:
        raise _bad_link()
    try:
        key = athlete_link_key(link_key(svc.vault, team), link_id, athlete_id)
        reply = Reply.model_validate(open_checkin(key, blob, link_id, athlete_id))
        if (reply.v, reply.t, reply.a) != (1, link_id, athlete_id):
            raise ValueError("ответ для другой ссылки")
    except (SealError, ValidationError, ValueError) as e:
        raise ApiError(400, "bad_checkin", "Ответ повреждён. Откройте свою ссылку ещё раз и повторите.") from e

    now = datetime.now(UTC)
    sent = datetime.fromtimestamp(reply.ts / 1000, UTC)
    recently = now.date() - timedelta(days=60) <= reply.d <= now.date() + timedelta(days=1)
    if not recently or sent > now + timedelta(days=1):
        raise ApiError(422, "bad_day", "Дата ответа вне допустимого окна. Проверьте дату на телефоне.")
    recent = db.scalar(select(func.count()).where(
        AuditEvent.athlete_id == athlete.id, AuditEvent.code == "checkin", AuditEvent.at > now - timedelta(days=1)))
    if (recent or 0) >= MAX_PER_DAY:
        raise ApiError(429, "too_many", "Слишком много ответов за сутки. Попробуйте завтра.", retry_after=3600)

    data = TeamData(db, svc.vault, team).lock()
    athlete = data.athletes.get(athlete_id)
    if athlete is None:  # удалили, пока проверяли ответ
        raise _bad_link()
    current = data.read(athlete, reply.d)
    if current.get("ci_ts", -1) >= reply.ts:
        return "duplicate"
    _store(data, athlete, reply, current)
    record(db, team.id, ATHLETE, "checkin", athlete.id, day=reply.d.isoformat())
    data.finish()
    return "accepted"


def _store(data: TeamData, a: Athlete, reply: Reply, current: dict[str, Any]) -> None:
    """Те же правила, что applyReply в app.js: новый ответ дополняет запись, тренировка — за вчера."""
    r = reply.r
    changes: dict[str, Any] = {"readiness": r.readiness, "src": "athlete", "edited": None, "ci_ts": reply.ts}
    for key, value in (("mood", r.mood), ("sleep_quality", r.sleepq), ("sleep_hours", r.sleeph), ("note", r.note)):
        if value not in (None, ""):
            changes[key] = value
    for key, value in (("stress", r.stress), ("soreness", r.soreness), ("fatigue", r.fatigue)):
        if value is not None:
            changes[key] = 6 - value  # в базе 5 — хорошо
    data.write(a, reply.d, records.patch(current, changes))
    if r.dur is None:
        return
    yesterday = reply.d - timedelta(days=1)
    was = data.read(a, yesterday)
    rpe = r.rpe or 0
    data.write(a, yesterday, records.patch(was, {
        "srpe": math.floor(rpe * r.dur + 0.5),
        "rpe": rpe if r.dur > 0 else 0,
        "sessions": max(1, was.get("sessions") or 0) if r.dur > 0 else 0,
        "src": was.get("src") or "athlete",
    }))
