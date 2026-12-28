"""Перенос команды, которая велась в браузере, в базу.

Перенос только добавляет: дни, которые в базе уже есть, не меняются. Поэтому его можно повторить.
"""
from __future__ import annotations

from datetime import date
from typing import Annotated, Any

from pydantic import BaseModel, Field, ValidationError

from . import records
from .audit import Actor, record
from .changes import Profile, PublicId, Rejected, check_day
from .errors import ApiError
from .models import Consent
from .teamdata import MAX_ATHLETES, TeamData


class ImportedAthlete(Profile):
    id: PublicId


class ImportBody(BaseModel):
    athletes: Annotated[list[ImportedAthlete], Field(min_length=1, max_length=MAX_ATHLETES)]
    records: dict[PublicId, dict[str, Any]] = Field(default_factory=dict)
    consents: dict[PublicId, dict[str, bool]] = Field(default_factory=dict)


def _parse_day(text: str) -> date | None:
    try:
        day = date.fromisoformat(text)
        check_day(day)
    except (ValueError, Rejected):
        return None
    return day


def run(data: TeamData, body: ImportBody, actor: Actor) -> dict[str, int]:
    new = [a for a in body.athletes if a.id not in data.athletes]
    if len(data.athletes) + len({a.id for a in new}) > MAX_ATHLETES:
        raise ApiError(409, "team_full", f"В команде может быть до {MAX_ATHLETES} спортсменов")
    for a in new:
        if a.id not in data.athletes:
            data.put_athlete(a.id, a.model_dump(exclude={"id"}))

    kept = saved = skipped = 0
    for public_id, days in body.records.items():
        athlete = data.athletes.get(public_id)
        if athlete is None:
            skipped += len(days)
            continue
        parsed = {d: raw for text, raw in days.items() if (d := _parse_day(text))}
        skipped += len(days) - len(parsed)
        data.prefetch((athlete.id, d) for d in parsed)
        for day, raw in parsed.items():
            if data.read(athlete, day):
                kept += 1
                continue
            try:
                saved += data.write(athlete, day, records.clean(raw))
            except (records.InvalidRecord, ValidationError, TypeError):
                skipped += 1
    for public_id, kinds in body.consents.items():
        athlete = data.athletes.get(public_id)
        for kind, given in kinds.items():
            if athlete and kind in ("health", "coach", "research") and not data.db.get(Consent, (athlete.id, kind)):
                data.db.add(Consent(athlete_id=athlete.id, kind=kind, given=given))
                data.touch(athlete)
    if data.changed:
        record(data.db, data.team.id, actor, "team.imported", athletes=len(new), days=saved)
        data.finish()
    return {"athletes": len(new), "days": saved, "kept": kept, "skipped": skipped}
