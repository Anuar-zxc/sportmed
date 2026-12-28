"""Согласия, которые спортсмен даёт сам в приложении.

personal и health он принимает, adult — подтверждает, что ему есть 18 лет. За несовершеннолетнего согласие даёт
родитель: письменный документ получает команда, а health отмечает администратор в кабинете.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from .audit import Actor, record
from .errors import ApiError
from .models import Athlete, Consent
from .teamdata import TeamData

OWN = ("personal", "health", "adult")


def given(db: Session, athlete: Athlete) -> dict[str, bool]:
    found = set(db.scalars(select(Consent.kind).where(Consent.athlete_id == athlete.id, Consent.given)))
    return {kind: kind in found for kind in OWN}


def need(db: Session, athlete: Athlete) -> None:
    """Без согласия данные из приложения не принимаем."""
    c = given(db, athlete)
    if c["personal"] and c["health"]:
        return
    if c["personal"] and not c["adult"]:
        raise ApiError(403, "consent_required", "Нужно согласие родителя. Передайте его администратору команды.")
    raise ApiError(403, "consent_required", "Сначала разрешите сбор данных в разделе «Согласия»")


def save(data: TeamData, athlete: Athlete, wanted: dict[str, bool], version: str | None, actor: Actor) -> None:
    """version — редакция текста, который спортсмен видел. Новая редакция — новое согласие, даже если ответ тот же."""
    rows = {c.kind: c for c in data.db.scalars(select(Consent).where(Consent.athlete_id == athlete.id))}
    for kind in OWN:
        row, value = rows.get(kind), wanted[kind]
        if kind == "health" and value and not wanted["adult"]:
            if row is not None and row.given and not row.by_athlete:
                continue  # родитель уже согласился, это отметил администратор
            value = False
        was = row is not None and row.given
        if row is not None and row.by_athlete and value == was and version in (None, row.version):
            continue
        if row is None and not value and kind != "adult":
            continue  # не давал и не даёт — отзывать нечего
        row = row or Consent(athlete_id=athlete.id, kind=kind)
        row.given, row.by_athlete, row.version = value, True, version or row.version
        data.db.add(row)
        data.touch(athlete)
        if value or was:
            record(data.db, data.team.id, actor, "consent", athlete.id, kind=kind, given=value,
                   **({"version": version} if version else {}))
    data.db.flush()
    data.finish()
