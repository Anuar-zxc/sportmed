"""Изменения из кабинета. Кабинет присылает не всё состояние, а список правок по полям.

Так двое сотрудников могут одновременно править одного спортсмена, а правки, сделанные без сети,
не затирают чужие. Каждая правка проверяется отдельно: отказ по одной не мешает остальным.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, TypeAdapter, ValidationError
from sqlalchemy import select

from . import clearances, records
from .audit import Actor, record
from .errors import Rejected
from .models import Athlete, Consent, Decision
from .teamdata import MAX_ATHLETES, TeamData, check_day

PublicId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,40}$")]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]

ROSTER_ROLES = frozenset({"doctor", "coach", "psych", "admin"})
REMOVE_ROLES = frozenset({"doctor", "admin"})
# Кто принимает решение по рекомендации — и кто его видит (owner в buildRecs, app.js)
DECISION_ROLES = {
    "load": {"doctor", "coach"}, "model": {"doctor", "coach"}, "low": {"doctor", "coach"},
    "sleep": {"doctor", "coach", "psych"}, "self": {"doctor", "coach", "psych"},
    "hrv": {"doctor"}, "crp": {"doctor"}, "vitd": {"doctor"}, "team-food": {"doctor", "coach"},
}
# В кабинете решение действует неделю, затем его принимают заново. День — запас на разницу часов
DECISION_STANDS = timedelta(days=6)


class _Op(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Profile(_Op):
    name: Title
    pos: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] = ""
    num: Annotated[int, Field(ge=0, le=999)] | None = None


class AthletePut(Profile):
    op: Literal["athlete.put"]
    id: PublicId


class AthleteDelete(_Op):
    op: Literal["athlete.delete"]
    id: PublicId


class RecordPatch(_Op):
    op: Literal["record.patch"]
    athlete: PublicId
    day: date
    set: dict[str, Any]


class RecordDelete(_Op):
    op: Literal["record.delete"]
    athlete: PublicId
    day: date


class RecordMove(_Op):
    op: Literal["record.move"]
    athlete: PublicId
    day: date
    to: date


class ConsentSet(_Op):
    op: Literal["consent.set"]
    athlete: PublicId
    kind: Literal["health", "coach", "research"]
    given: bool


class DecisionSet(_Op):
    op: Literal["decision.set"]
    id: Annotated[str, StringConstraints(max_length=60)]
    status: Literal["accepted", "declined"] | None


class Verdict(_Op):
    """Решение на день — общее для кабинета и приложения. status = null отменяет решение."""

    status: Literal["ok", "light", "rest", "doctor"] | None
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=clearances.COMMENT_MAX)] | None = None


class ClearanceSet(Verdict):
    op: Literal["clearance.set"]
    athlete: PublicId
    day: date


Op = Annotated[
    AthletePut | AthleteDelete | RecordPatch | RecordDelete | RecordMove | ConsentSet | DecisionSet | ClearanceSet,
    Field(discriminator="op"),
]
_OP: TypeAdapter[Op] = TypeAdapter(Op)


class Changes:
    def __init__(self, data: TeamData, roles: frozenset[str], actor: Actor) -> None:
        self.data, self.roles, self.actor = data, roles, actor
        self._added: list[Athlete] = []
        self._edited: dict[tuple[str, date], set[str]] = defaultdict(set)

    def apply(self, raw: list[Any]) -> list[dict[str, Any]]:
        """Применить правки по порядку. Возвращает отказы: [{i, code, message}]."""
        ops = [self._parse(x) for x in raw]
        self._prefetch(ops)
        rejected = []
        for i, op in enumerate(ops):
            try:
                self._one(op)
            except Rejected as e:
                rejected.append({"i": i, "code": e.code, "message": e.message})
            except records.InvalidRecord as e:
                rejected.append({"i": i, "code": "invalid", "message": f"Недопустимое значение: {e}"})
        self._audit()
        self.data.finish()
        return rejected

    @staticmethod
    def _parse(raw: Any) -> Op | Rejected:
        try:
            return _OP.validate_python(raw)
        except ValidationError as e:
            first = e.errors(include_url=False, include_input=False)[0]
            return Rejected("invalid", f"Неверная правка: {'.'.join(str(p) for p in first['loc'])} — {first['msg']}")

    def _prefetch(self, ops: list[Op | Rejected]) -> None:
        keys = set()
        for op in ops:
            if isinstance(op, RecordPatch | RecordDelete | RecordMove) and op.athlete in self.data.athletes:
                a = self.data.athletes[op.athlete]
                keys.add((a.id, op.day))
                if isinstance(op, RecordMove):
                    keys.add((a.id, op.to))
        self.data.prefetch(keys)

    def _need(self, allowed: frozenset[str] | set[str]) -> None:
        if not self.roles & allowed:
            raise Rejected("forbidden", "Для этого действия не хватает прав")

    def _athlete(self, public_id: str) -> Athlete:
        a = self.data.athletes.get(public_id)
        if a is None:
            raise Rejected("no_athlete", "Спортсмена уже нет в составе")
        return a

    def _log(self, code: str, a: Athlete | None = None, **meta: Any) -> None:
        record(self.data.db, self.data.team.id, self.actor, code, a.id if a else None, **meta)

    def _one(self, op: Op | Rejected) -> None:
        if isinstance(op, Rejected):
            raise op
        elif isinstance(op, AthletePut):
            self._put_athlete(op)
        elif isinstance(op, AthleteDelete):
            self._need(REMOVE_ROLES)
            if op.id in self.data.athletes:  # повтор после обрыва связи — не ошибка
                self._log("athlete.removed", days=self.data.delete_athlete(self.data.athletes[op.id]))
        elif isinstance(op, ConsentSet):
            self._consent(op)
        elif isinstance(op, DecisionSet):
            self._decision(op)
        elif isinstance(op, ClearanceSet):
            self._need(clearances.ROLES)
            clearances.put(self.data, self._athlete(op.athlete), op.day, op.status, op.comment or None,
                           self.roles, self.actor)
        else:
            self._need(records.STAFF_ROLES)
            check_day(op.day)
            a = self._athlete(op.athlete)
            if isinstance(op, RecordPatch):
                self._patch(a, op)
            elif isinstance(op, RecordMove):
                self._move(a, op)
            elif self.data.write(a, op.day, {}):
                self._log("record.deleted", a, day=op.day.isoformat())

    def _put_athlete(self, op: AthletePut) -> None:
        self._need(ROSTER_ROLES)
        profile = {"name": op.name, "pos": op.pos, "num": op.num}
        current = self.data.athletes.get(op.id)
        if current is None:
            if len(self.data.athletes) >= MAX_ATHLETES:
                raise Rejected("team_full", f"В команде может быть до {MAX_ATHLETES} спортсменов")
            self._added.append(self.data.put_athlete(op.id, profile))
        elif self.data.profile(current) != profile:
            self.data.put_athlete(op.id, profile)
            self._log("athlete.changed", current)

    def _patch(self, a: Athlete, op: RecordPatch) -> None:
        # Отметки «ответ спортсмена» и время чек-ина ставит только приём чек-инов
        if "ci_ts" in op.set or op.set.get("src") == "athlete":
            raise Rejected("forbidden", "Источник записи менять нельзя")
        if self.data.write(a, op.day, records.patch(self.data.read(a, op.day), op.set)):
            self._edited[a.public_id, op.day].update(op.set)

    def _move(self, a: Athlete, op: RecordMove) -> None:
        check_day(op.to)
        source = self.data.read(a, op.day)
        if source and op.to != op.day:
            self.data.write(a, op.to, source)
            self.data.write(a, op.day, {})
            self._log("record.moved", a, day=op.day.isoformat(), to=op.to.isoformat())

    def _consent(self, op: ConsentSet) -> None:
        self._need({"admin"})
        a = self._athlete(op.athlete)
        row = self.data.db.get(Consent, (a.id, op.kind))
        if row is not None and row.given == op.given:
            return
        row = row or Consent(athlete_id=a.id, kind=op.kind)
        row.given, row.by_athlete, row.version = op.given, False, None
        self.data.db.add(row)
        self.data.db.flush()
        self.data.touch(a)
        self._log("consent", a, kind=op.kind, given=op.given)

    def _decision(self, op: DecisionSet) -> None:
        rule, _, target = op.id.partition("-")
        if op.id == "team-food":
            rule, target = op.id, ""
        if rule not in DECISION_ROLES or (rule != "team-food") != bool(target):
            raise Rejected("invalid", "Неизвестная рекомендация")
        self._need(DECISION_ROLES[rule])
        a = self._athlete(target) if target else None
        db, team = self.data.db, self.data.team
        row = db.scalar(select(Decision).where(
            Decision.team_id == team.id, Decision.rule == rule,
            Decision.athlete_id == a.id if a else Decision.athlete_id.is_(None)))
        now = datetime.now(UTC)
        if op.status == (row.status if row else None) and (row is None or now - row.decided_at < DECISION_STANDS):
            return  # повтор той же правки
        if op.status is None:
            db.delete(row)
        else:
            row = row or Decision(team_id=team.id, athlete_id=a.id if a else None, rule=rule)
            row.status, row.decided_at = op.status, now
            row.decided_by = f"{self.actor.name} ({self.actor.role.lower()})"
            db.add(row)
        db.flush()
        self.data.changed = True
        self._log("decision", a, rule=rule, status=op.status or "cleared")

    def _audit(self) -> None:
        """Однотипные правки одной отправки — одной строкой журнала."""
        alive = self.data.athletes
        if self._added:
            only = self._added[0] if len(self._added) == 1 and self._added[0].public_id in alive else None
            self._log("athlete.added", only, n=len(self._added))
        if self._edited:
            fields = records.groups(set().union(*self._edited.values()))
            people = {a for a, _ in self._edited}
            days = {d for _, d in self._edited}
            if len(self._edited) == 1:
                self._log("records.changed", alive.get(people.pop()), day=days.pop().isoformat(), groups=fields)
            else:
                self._log("records.changed", athletes=len(people), days=len(days), groups=fields)
