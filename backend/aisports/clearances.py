"""Решение на день: допущен, снизить нагрузку, отдых или к врачу. Принимают врач и тренер, видит и сам спортсмен."""
from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import select

from .audit import Actor, record
from .errors import Rejected
from .models import Athlete, Clearance
from .teamdata import TeamData, millis

ROLES = frozenset({"doctor", "coach"})  # кто решает и видит в кабинете
COMMENT_MAX = 300
SHOWN = timedelta(days=30)


def _aad(athlete_id: int, day: date) -> str:
    return f"clearance|{athlete_id}|{day}"


def put(data: TeamData, a: Athlete, day: date, status: str | None, comment: str | None,
        roles: frozenset[str], actor: Actor) -> None:
    """Принять или отменить (status = None) решение. Решение врача меняет только врач."""
    today = datetime.now(UTC).date()
    if not today - timedelta(days=1) <= day <= today + timedelta(days=2):
        raise Rejected("bad_day", "Решение можно принять на сегодня или на завтра")
    row = data.db.get(Clearance, (a.id, day))
    if status is None:
        comment = None
    if (row.status, _comment(data, row)) == (status, comment) if row else status is None:
        return  # повтор той же отправки
    if row and row.status and row.by_doctor and "doctor" not in roles:
        raise Rejected("doctor_decided", "На этот день решение принял врач — изменить его может только врач")
    row = row or Clearance(athlete_id=a.id, day=day, team_id=data.team.id)
    row.status, row.by_doctor = status, "doctor" in roles
    row.comment = data.vault.seal(comment.encode(), _aad(a.id, day)) if comment else None
    row.decided_by, row.decided_at = f"{actor.name} ({actor.role.lower()})", datetime.now(UTC)
    row.rev, data.changed = data.rev, True
    data.db.add(row)
    data.db.flush()
    record(data.db, data.team.id, actor, "clearance", a.id, day=day.isoformat(), status=status or "cleared")


def _comment(data: TeamData, row: Clearance) -> str | None:
    return data.vault.open(row.comment, _aad(row.athlete_id, row.day)).decode() if row.comment else None


def load(data: TeamData, names: dict[int, str], after: int) -> dict[str, dict[str, Any]]:
    """Решения последнего месяца, изменённые после номера after. Отменённое — null."""
    query = select(Clearance).where(
        Clearance.team_id == data.team.id, Clearance.athlete_id.in_(names), Clearance.rev > after,
        Clearance.day >= datetime.now(UTC).date() - SHOWN)
    if not after:
        query = query.where(Clearance.status.is_not(None))
    out: dict[str, dict[str, Any]] = {}
    for row in data.db.scalars(query):
        out.setdefault(names[row.athlete_id], {})[row.day.isoformat()] = {
            "status": row.status, "comment": _comment(data, row), "by": row.decided_by, "byDoctor": row.by_doctor,
            "ts": millis(row.decided_at),
        } if row.status else None
    return out
