"""Данные команды внутри одной транзакции: спортсмены и записи по дням, расшифровка и запись."""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .crypto import Vault
from .errors import Rejected
from .models import Athlete, DayRecord, Team

MAX_ATHLETES = 60
Key = tuple[int, date]


def millis(t: datetime) -> int:
    return int(t.timestamp() * 1000)


def check_day(day: date) -> None:
    if not date(2000, 1, 1) <= day <= datetime.now(UTC).date() + timedelta(days=2):
        raise Rejected("bad_day", f"Дата {day:%d.%m.%Y} вне допустимого диапазона")


def link_key(vault: Vault, team: Team) -> str:
    return vault.open(team.link_key, f"link-key|{team.public_id}").decode()


def seal_link_key(vault: Vault, public_id: str, key: str) -> bytes:
    return vault.seal(key.encode(), f"link-key|{public_id}")


class TeamData:
    """Для записи вызывайте lock(): изменения одной команды идут строго по очереди и получают номер rev."""

    def __init__(self, db: Session, vault: Vault, team: Team) -> None:
        self.db, self.vault, self.team = db, vault, team
        self.changed = False
        self._athletes: dict[str, Athlete] | None = None
        self._rows: dict[Key, DayRecord] = {}
        self._open: dict[Key, dict[str, Any]] = {}

    def lock(self) -> TeamData:
        self.db.refresh(self.team, with_for_update=True)
        self.rev = self.team.rev + 1
        return self

    def finish(self) -> None:
        if self.changed:
            self.team.rev = self.rev

    # ---------- спортсмены ----------
    @property
    def athletes(self) -> dict[str, Athlete]:
        if self._athletes is None:
            rows = self.db.scalars(select(Athlete).where(Athlete.team_id == self.team.id).order_by(Athlete.id))
            self._athletes = {a.public_id: a for a in rows}
        return self._athletes

    def _aad(self, public_id: str) -> str:
        return f"athlete|{self.team.id}|{public_id}"

    def profile(self, a: Athlete) -> dict[str, Any]:
        return self.vault.open_json(a.profile, self._aad(a.public_id))

    def put_athlete(self, public_id: str, profile: dict[str, Any]) -> Athlete:
        a = self.athletes.get(public_id)
        sealed = self.vault.seal_json(profile, self._aad(public_id))
        if a is None:
            a = Athlete(team_id=self.team.id, public_id=public_id, profile=sealed, rev=self.rev)
            self.db.add(a)
            self.db.flush()  # номер строки нужен для привязки записей
            self.athletes[public_id] = a
        else:
            a.profile, a.rev = sealed, self.rev
        self.changed = True
        return a

    def touch(self, a: Athlete) -> None:
        a.rev = self.rev
        self.changed = True

    def delete_athlete(self, a: Athlete) -> int:
        """Удалить спортсмена со всеми записями, согласиями и решениями. Возвращает число дней с данными."""
        self.db.flush()
        days = self.db.scalar(
            select(func.count()).where(DayRecord.athlete_id == a.id, DayRecord.payload.is_not(None))) or 0
        for key in [k for k in self._rows if k[0] == a.id]:
            self.db.expunge(self._rows.pop(key))
            self._open.pop(key, None)
        self.db.execute(delete(Athlete).where(Athlete.id == a.id))
        del self.athletes[a.public_id]
        self.changed = True
        return days

    # ---------- записи по дням ----------
    def prefetch(self, keys: Iterable[Key]) -> None:
        wanted = set(keys) - self._open.keys()
        if not wanted:
            return
        days = [d for _, d in wanted]
        rows = self.db.scalars(select(DayRecord).where(
            DayRecord.team_id == self.team.id, DayRecord.athlete_id.in_({a for a, _ in wanted}),
            DayRecord.day.between(min(days), max(days))))
        for row in rows:
            key = (row.athlete_id, row.day)
            if key not in self._open:
                self._rows[key], self._open[key] = row, self.unseal(row)
        for key in wanted:
            self._open.setdefault(key, {})

    def unseal(self, row: DayRecord) -> dict[str, Any]:
        return self.vault.open_json(row.payload, f"record|{row.athlete_id}|{row.day}") if row.payload else {}

    def read(self, a: Athlete, day: date) -> dict[str, Any]:
        self.prefetch([(a.id, day)])
        return self._open[a.id, day]

    def write(self, a: Athlete, day: date, record: Mapping[str, Any]) -> bool:
        """Сохранить запись; пустая — удалить. False, если ничего не изменилось."""
        if self.read(a, day) == record:
            return False
        key = (a.id, day)
        sealed = self.vault.seal_json(record, f"record|{a.id}|{day}") if record else None
        row = self._rows.get(key)
        if row is None:
            row = DayRecord(athlete_id=a.id, day=day, team_id=self.team.id)
            self.db.add(row)
            self._rows[key] = row
        row.payload, row.rev = sealed, self.rev
        self._open[key] = dict(record)
        self.touch(a)
        return True
