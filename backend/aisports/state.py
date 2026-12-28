"""Что получает кабинет: данные команды, отфильтрованные по ролям сотрудника.

Кабинет помнит номер последнего изменения (since) и получает только то, что появилось после него.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import select

from . import clearances, records
from .changes import DECISION_ROLES
from .forecast import derive, trimmed
from .models import Athlete, Consent, DayRecord, Decision
from .services import Services
from .teamdata import TeamData, millis


def view_name(roles: frozenset[str]) -> str:
    """Набор прав. Если он сменился, кабинет загружает всё заново: видимые поля стали другими."""
    return "+".join(sorted(roles))


def build(svc: Services, data: TeamData, roles: frozenset[str], since: int, view: str,
          only: Athlete | None = None) -> dict[str, Any]:
    """only — ответ для приложения спортсмена: та же форма, но в команде он один."""
    team = data.team
    # since > rev бывает после восстановления базы из копии
    full = view != view_name(roles) or not 0 < since <= team.rev
    after = 0 if full else since
    athletes = {only.public_id: only} if only else data.athletes
    names = {a.id: public_id for public_id, a in athletes.items()}

    query = select(DayRecord).where(DayRecord.team_id == team.id)
    if only:
        query = query.where(DayRecord.athlete_id == only.id)
    query = query.where(DayRecord.payload.is_not(None)) if full else query.where(DayRecord.rev > after)
    days: dict[str, dict[str, Any]] = {}
    loaded: dict[int, dict[date, dict[str, Any]]] = defaultdict(dict)
    for row in data.db.scalars(query):
        if row.athlete_id not in names:
            continue  # спортсмена добавили уже после чтения состава — придёт в следующий раз
        value = loaded[row.athlete_id][row.day] = data.unseal(row)
        shown = records.visible(value, roles) if value else None
        days.setdefault(names[row.athlete_id], {})[row.day.isoformat()] = shown

    out: dict[str, Any] = {
        "rev": team.rev,
        "view": view_name(roles),
        "full": full,
        "team": {"id": team.public_id, "name": team.name, "sport": team.sport, "created": millis(team.created_at),
                 "linkKeyAt": millis(team.link_key_at)},
        "hidden": sorted(records.hidden_fields(roles)),
        "athletes": [{"id": k, **data.profile(a)} for k, a in athletes.items()],
        "records": days,
        "decisions": _decisions(data, roles, names),
    }
    if roles & (clearances.ROLES | {records.ATHLETE}):
        out["clearances"] = clearances.load(data, names, after)
    consents = _consents(data, names)
    if "admin" in roles:
        out["consents"] = {a: {k: c.given for k, c in kinds.items()} for a, kinds in consents.items()}
        # Что спортсмен отметил сам в приложении и когда
        out["ownConsents"] = own = {}
        for a, kinds in consents.items():
            if times := {k: millis(c.updated_at) for k, c in kinds.items() if c.by_athlete}:
                own[a] = times
    if roles & (records.STAFF_ROLES | {records.ATHLETE}):
        changed = [a for a in athletes.values() if a.rev > after]
        out["derived"] = _derived(svc, data, roles, changed, loaded if full else {}, consents)
    return out


def _decisions(data: TeamData, roles: frozenset[str], names: dict[int, str]) -> dict[str, Any]:
    out = {}
    for d in data.db.scalars(select(Decision).where(Decision.team_id == data.team.id)):
        if roles & DECISION_ROLES[d.rule] and (d.athlete_id is None or d.athlete_id in names):
            key = d.rule if d.athlete_id is None else f"{d.rule}-{names[d.athlete_id]}"
            out[key] = {"status": d.status, "ts": millis(d.decided_at), "by": d.decided_by}
    return out


def _consents(data: TeamData, names: dict[int, str]) -> dict[str, dict[str, Consent]]:
    out: dict[str, dict[str, Consent]] = {}
    rows = data.db.scalars(
        select(Consent).join(Athlete, Athlete.id == Consent.athlete_id).where(Athlete.team_id == data.team.id))
    for c in rows:
        if c.athlete_id in names:
            out.setdefault(names[c.athlete_id], {})[c.kind] = c
    return out


def _derived(svc: Services, data: TeamData, roles: frozenset[str], athletes: list[Athlete],
             loaded: dict[int, dict[date, dict[str, Any]]], consents: dict[str, dict[str, Consent]]) -> dict[str, Any]:
    today = datetime.now(UTC).date()

    def compute(a: Athlete) -> dict[str, dict[str, Any]]:
        rows = loaded.get(a.id)
        if rows is None:
            found = data.db.scalars(select(DayRecord).where(
                DayRecord.team_id == data.team.id, DayRecord.athlete_id == a.id, DayRecord.payload.is_not(None)))
            rows = {row.day: data.unseal(row) for row in found}
        return derive(rows, today, svc.model.predict)

    hidden = records.hidden_fields(roles)

    def shown(day: dict[str, Any], summary: bool) -> dict[str, Any]:
        out = dict(day) if summary else {k: v for k, v in day.items() if k == "fc"}
        if "fc" in out:
            out["fc"] = trimmed(out["fc"], hidden)
        return out

    out = {}
    for a in athletes:
        value = svc.derived.get(a.id, a.rev, today, lambda a=a: compute(a))
        # Обобщённый статус уходит тренеру только с согласия спортсмена (матрица доступа)
        shared = consents.get(a.public_id, {}).get("coach")
        summary = bool(roles & {"doctor", "psych"}) or ("coach" in roles and shared is not None and shared.given)
        out[a.public_id] = {d: v for d, day in value.items() if (v := shown(day, summary))}
    return out
