"""Замеры браслета E500, которые присылает приложение. Формат — тот же, что сохраняет кабинет (раздел «Браслет»)."""
from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import exists, select

from . import records
from .audit import Actor, record
from .errors import ApiError, Rejected
from .models import Athlete, AuditEvent
from .teamdata import TeamData, check_day


def save(data: TeamData, athlete: Athlete, days: Mapping[date, records.Band], actor: Actor) -> int:
    """Дополнить записи по дням. Возвращает, сколько дней изменилось; повтор той же отправки ничего не меняет."""
    data.prefetch((athlete.id, day) for day in days)
    changed = 0
    for day, band in days.items():
        try:
            check_day(day)
        except Rejected as e:
            raise ApiError(422, e.code, e.message) from e
        current = data.read(athlete, day)
        fresh = _newer(current.get("band") or {}, band.model_dump(exclude_none=True))
        if fresh:
            changed += data.write(athlete, day, records.patch(current, {"band": fresh}))
    if changed:
        _log_once_a_day(data, athlete, actor)
        data.finish()
    return changed


def _newer(was: Mapping[str, Any], now: Mapping[str, Any]) -> dict[str, Any]:
    """Приложение досылает накопленное без сети: более ранний замер не должен затереть более поздний."""

    def older(a: Mapping[str, Any], b: Mapping[str, Any], key: str) -> bool:
        return key in a and a[key] < b.get(key, 0)

    out = dict(now)
    if older(out.get("day") or {}, was.get("day") or {}, "readAt"):
        del out["day"]
    if older(out, was, "ts"):
        out = {k: v for k, v in out.items() if k == "day" or k not in was}
    return out


def _log_once_a_day(data: TeamData, athlete: Athlete, actor: Actor) -> None:
    """Браслет синхронизируется много раз в день — журналу хватит одной строки."""
    midnight = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    seen = data.db.scalar(select(exists().where(
        AuditEvent.athlete_id == athlete.id, AuditEvent.code == "band", AuditEvent.at >= midnight)))
    if not seen:
        record(data.db, data.team.id, actor, "band", athlete.id)
