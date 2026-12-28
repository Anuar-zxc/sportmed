"""Вымышленная команда: посмотреть кабинет и разрабатывать приложение без настоящих спортсменов.

python -m aisports add-team … --demo
"""
from __future__ import annotations

import random
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from . import clearances, records
from .audit import Actor
from .models import Consent
from .teamdata import TeamData, millis

NAMES = (
    ("Асанов Тимур", "fw"), ("Белов Кирилл", "mf"), ("Валиев Рустам", "df"), ("Громов Илья", "gk"),
    ("Даулетов Арман", "mf"), ("Ермеков Санжар", "df"), ("Жаксылыков Нурлан", "fw"), ("Зорин Максим", "mf"),
    ("Искаков Ерлан", "df"), ("Климов Артём", "fw"), ("Лесбеков Аслан", "mf"), ("Морозов Денис", "gk"),
)
DAYS = 60
ZONE = timezone(timedelta(hours=5))  # время Казахстана: замеры — утром по местным часам
DOCTOR = Actor(None, "Алия Касымова", "Спортивный врач")  # тоже вымышлена, как в демо сайта
SICK, OVERLOADED, SILENT, RHYTHM = 0, 1, 2, 3  # номера спортсменов, у которых есть что показать


def fill(data: TeamData, today: date) -> None:
    """Состав, история за два месяца, согласия и решение на сегодня. Каждый запуск даёт одни и те же числа."""
    rng = random.Random(7)  # noqa: S311 — не секрет, а повторяемый пример
    for i, (name, pos) in enumerate(NAMES):
        a = data.put_athlete(f"demo-{i + 1:02}", {"name": name, "pos": pos, "num": i + 1})
        norm = {"hr": rng.randint(48, 60), "temp": rng.uniform(36.0, 36.5), "sleep": rng.uniform(7.0, 8.2),
                "form": rng.uniform(6.5, 8.2)}
        for back in range(DAYS, -1, -1):
            if i == SILENT and back < 3:
                continue
            day = today - timedelta(days=back)
            data.write(a, day, records.clean(_day(rng, i, day, back, norm)))
        if i < len(NAMES) - 2:  # двое без согласий: на них проверяют, как спортсмен даёт их в приложении
            data.db.add_all(Consent(athlete_id=a.id, kind=kind, given=True) for kind in ("health", "coach"))
    first = data.athletes["demo-01"]
    clearances.put(data, first, today, "light", "Без спринтов. Вечером измерить температуру ещё раз",
                   frozenset({"doctor"}), DOCTOR)


def _score(rng: random.Random, middle: float) -> int:
    return max(1, min(5, round(rng.gauss(middle, 0.6))))


def _day(rng: random.Random, i: int, day: date, back: int, norm: dict[str, float]) -> dict[str, Any]:
    """Один день. Тренировка — вечером, поэтому за сегодня её ещё нет."""
    ill = max(0, 3 - back) if i == SICK else 0  # от 1 до 3: последние три дня всё хуже
    tired = i == OVERLOADED and back < 8
    sleep = round(norm["sleep"] - 0.7 * ill - (0.8 if tired else 0) + rng.uniform(-0.6, 0.6), 1)
    out: dict[str, Any] = {}
    morning = millis(datetime.combine(day, time(7, rng.randint(5, 55)), ZONE))
    answered = rng.random() < 0.92 if back else i < 8  # четверо сегодня ещё не ответили
    if answered:
        middle = 4 - 0.7 * ill - (1.2 if tired else 0)
        out.update(
            readiness=max(1, min(10, round(rng.gauss(norm["form"], 0.8) - 1.4 * ill - (2 if tired else 0)))),
            sleep_quality=_score(rng, middle), fatigue=_score(rng, middle), soreness=_score(rng, middle),
            stress=_score(rng, 4), mood=_score(rng, middle), sleep_hours=sleep, src="athlete", ci_ts=morning)
    if back:
        rest = day.weekday() == 6 or rng.random() < 0.1
        minutes, rpe = rng.choice((60, 75, 90)), rng.randint(4, 7)
        if tired:
            minutes, rpe = 110, 8
        load = 0 if rest else minutes * rpe
        out.update(srpe=load, rpe=0 if rest else rpe, sessions=0 if rest else 1,
                   hi=0 if rest else round(minutes * (0.3 if tired else 0.15)))
    if back <= 21:
        pulse = norm["hr"] + rng.randint(-2, 2) + 3 * ill
        out["band"] = {"device": "E500", "battery": rng.randint(35, 95), "day": {
            "steps": rng.randint(4000, 14000) if back else rng.randint(300, 1500),
            "wornHours": round(rng.uniform(19, 23.5), 1) if back else 7.5,
            "restingHr": pulse, "nightHr": pulse + 3, "nightHrvIndex": rng.randint(45, 75) - 6 * ill,
            "nightSpo2": rng.randint(95, 98), "nightSpo2Min": rng.randint(90, 94),
            "nightTemp": round(norm["temp"] + 0.25 * ill + rng.uniform(-0.1, 0.1), 1), "readAt": morning}}
        if (answered and rng.random() < 0.5) or (i == RHYTHM and back == 1):
            rmssd = rng.randint(50, 95) - 8 * ill
            rhythm = [{"code": 13, "level": 1}] if i == RHYTHM and back == 1 else []
            out["band"].update(hrv=rmssd, ts=morning, ecg={
                "hr": pulse + rng.randint(6, 14), "rmssd": rmssd, "sdnn": rmssd - rng.randint(4, 12),
                "qt": rng.randint(360, 400), "qrs": rng.randint(60, 90),
                "assessment": {"rhythm": rhythm, "stress": rng.randint(20, 60), "fatigue": rng.randint(20, 60),
                               "heartRisk": rng.randint(5, 20), "myocarditis": rng.randint(5, 20),
                               "chd": rng.randint(5, 20), "atherosclerosis": rng.randint(5, 20)}})
    return out
