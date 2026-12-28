"""Приём утренних чек-инов: со страницы /checkin и из приложения.

Страница /checkin входа не требует: телефон шифрует ответ ключом из личной ссылки, сервер выводит тот же
ключ и проверяет подпись. Подделать ответ без ссылки нельзя, а сменив ключ команды, можно отозвать все
ссылки сразу. Приложение присылает ответ со своим ключом входа (phones.py).
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import records
from .audit import LINK, Actor, record
from .crypto import SealError, athlete_link_key, open_checkin
from .errors import ApiError
from .models import Athlete, AuditEvent, Team
from .records import Score, Ten
from .services import Services
from .teamdata import TeamData, link_key

MAX_PER_DAY = 30  # чек-инов от одного спортсмена за сутки: исправления — да, поток — нет
Minutes = Annotated[float, Field(ge=0, le=600)]
Millis = Annotated[int, Field(ge=0, le=10**14)]


@dataclass(frozen=True)
class Checkin:
    """Ответ в том виде, в каком он лежит в базе: самочувствие от 1 до 5, где 5 — хорошо."""

    day: date
    sent: int  # когда спортсмен нажал «Отправить», мс: более старый ответ не затрёт новый
    answers: dict[str, Any]
    minutes: float | None = None  # вчерашняя тренировка; None — не спрашивали, 0 — день отдыха
    rpe: float | None = None


def accept(data: TeamData, athlete: Athlete, reply: Checkin, actor: Actor) -> str:
    """Проверить даты и сохранить. Возвращает accepted или duplicate. data уже закрыта на запись (lock)."""
    now = datetime.now(UTC)
    recently = now.date() - timedelta(days=60) <= reply.day <= now.date() + timedelta(days=1)
    if not recently or datetime.fromtimestamp(reply.sent / 1000, UTC) > now + timedelta(days=1):
        raise ApiError(422, "bad_day", "Дата ответа вне допустимого окна. Проверьте дату на телефоне.")
    current = data.read(athlete, reply.day)
    if current.get("ci_ts", -1) >= reply.sent:
        return "duplicate"
    recent = data.db.scalar(select(func.count()).where(
        AuditEvent.athlete_id == athlete.id, AuditEvent.code == "checkin", AuditEvent.at > now - timedelta(days=1)))
    if (recent or 0) >= MAX_PER_DAY:
        raise ApiError(429, "too_many", "Слишком много ответов за сутки. Попробуйте завтра.", retry_after=3600)
    _store(data, athlete, reply, current)
    record(data.db, data.team.id, actor, "checkin", athlete.id, day=reply.day.isoformat())
    data.finish()
    return "accepted"


def _store(data: TeamData, a: Athlete, reply: Checkin, current: dict[str, Any]) -> None:
    """Те же правила, что applyReply в app.js: новый ответ дополняет запись, тренировка — за вчера."""
    data.write(a, reply.day, records.patch(current, {
        **reply.answers, "src": "athlete", "edited": None, "ci_ts": reply.sent}))
    if reply.minutes is None:
        return
    yesterday = reply.day - timedelta(days=1)
    was = data.read(a, yesterday)
    trained, rpe = reply.minutes > 0, reply.rpe or 0
    data.write(a, yesterday, records.patch(was, {
        "srpe": math.floor(rpe * reply.minutes + 0.5),
        "rpe": rpe if trained else 0,
        "sessions": max(1, was.get("sessions") or 0) if trained else 0,
        "src": was.get("src") or "athlete",
    }))


# ---------- страница /checkin ----------
class Answers(BaseModel):
    """Шкалы страницы: у усталости, боли и стресса 5 — плохо."""

    model_config = ConfigDict(extra="forbid")

    readiness: Ten
    fatigue: Score | None = None
    soreness: Score | None = None
    sleepq: Score | None = None
    stress: Score | None = None
    mood: Score | None = None
    sleeph: Annotated[float, Field(ge=0, le=16)] | None = None
    rpe: Ten | None = None
    dur: Minutes | None = None
    note: Annotated[str, Field(max_length=300)] | None = None

    def stored(self) -> dict[str, Any]:
        out: dict[str, Any] = {"readiness": self.readiness, "mood": self.mood, "sleep_quality": self.sleepq,
                               "sleep_hours": self.sleeph, "note": self.note}
        for key, value in (("stress", self.stress), ("soreness", self.soreness), ("fatigue", self.fatigue)):
            out[key] = None if value is None else 6 - value
        return {k: v for k, v in out.items() if v not in (None, "")}


class Reply(BaseModel):
    v: int
    t: str
    a: str
    d: date
    ts: Millis
    r: Answers


def _bad_link() -> ApiError:
    return ApiError(404, "unknown_link", "Ссылка больше не действует. Попросите у специалиста новую.")


def accept_link(db: Session, svc: Services, link_id: str, athlete_id: str, blob: str) -> str:
    """Расшифровать ответ по личной ссылке и сохранить."""
    team = db.scalar(select(Team).where(Team.link_id == link_id))
    if team is None:
        raise _bad_link()
    if db.scalar(select(Athlete.id).where(Athlete.team_id == team.id, Athlete.public_id == athlete_id)) is None:
        raise _bad_link()
    try:
        key = athlete_link_key(link_key(svc.vault, team), link_id, athlete_id)
        reply = Reply.model_validate(open_checkin(key, blob, link_id, athlete_id))
        if (reply.v, reply.t, reply.a) != (1, link_id, athlete_id):
            raise ValueError("ответ для другой ссылки")
    except (SealError, ValidationError, ValueError) as e:
        raise ApiError(400, "bad_checkin", "Ответ повреждён. Откройте свою ссылку ещё раз и повторите.") from e

    data = TeamData(db, svc.vault, team).lock()
    athlete = data.athletes.get(athlete_id)
    if athlete is None:  # удалили, пока проверяли ответ
        raise _bad_link()
    checkin = Checkin(reply.d, reply.ts, reply.r.stored(), reply.r.dur, reply.r.rpe)
    return accept(data, athlete, checkin, LINK)
