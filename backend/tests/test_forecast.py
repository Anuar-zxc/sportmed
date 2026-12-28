"""Прогноз готовности и статус чек-ина на сервере совпадают с расчётом в браузере."""
from __future__ import annotations

import random
from datetime import date, timedelta
from typing import Any

import pytest

from aisports.config import REPO_MODEL
from aisports.forecast import FORECAST_DAYS, ReadinessModel, derive

from .conftest import node

GROUPS = ["Самооценка готовности", "Усталость и болезненность", "Сон", "Стресс и настроение", "Тренировочная нагрузка"]
TODAY = date(2026, 12, 25)


def history(seed: int, days: int, gaps: float) -> dict[date, dict[str, Any]]:
    """Правдоподобная история с пропусками: дни без чек-ина, без тренировки, с частью ответов."""
    rnd = random.Random(seed)  # noqa: S311
    out: dict[date, dict[str, Any]] = {}
    for back in range(days):
        r: dict[str, Any] = {}
        if rnd.random() > gaps:
            r["readiness"] = rnd.randint(1, 10)
            for k in ("fatigue", "soreness", "sleep_quality", "stress", "mood"):
                if rnd.random() > gaps:
                    r[k] = rnd.randint(1, 5)
            if rnd.random() > gaps:
                r["sleep_hours"] = round(rnd.uniform(4, 10), 1)
        if rnd.random() > gaps:
            r["srpe"] = rnd.choice([0, 0, rnd.randint(100, 900), 400])
        if r:
            out[TODAY - timedelta(days=back)] = r
    return out


@pytest.mark.parametrize("gaps", [0.0, 0.1, 0.5])
def test_same_as_browser(gaps: float) -> None:
    spans = [1, 3, 6, 8, 15, 29, 60, 84, 85, 130, 300, 419]
    teams = {f"p{i}": history(int(gaps * 100) * 100 + i, n, gaps) for i, n in enumerate(spans)}
    teams["flat"] = {TODAY - timedelta(days=i): {"readiness": 5, "srpe": 300} for i in range(20)}  # нулевой разброс
    browser = node("forecast.js", {"today": TODAY.isoformat(), "records": {
        a: {d.isoformat(): r for d, r in days.items()} for a, days in teams.items()}})
    model = ReadinessModel(REPO_MODEL)
    compared = 0
    for a, days in teams.items():
        server = derive(days, TODAY, model.predict)
        assert server.keys() == browser[a].keys()
        for iso, theirs in browser[a].items():
            ours = server[iso]
            assert (ours["status"], ours["mental"]) == (theirs["status"], theirs["mental"]), (a, iso)
            fc = theirs["fc"]
            if (TODAY - date.fromisoformat(iso)).days >= FORECAST_DAYS or fc is None:
                continue
            assert ours["fc"]["g"] == pytest.approx([v for _, v in fc["g"]], abs=1e-3)
            assert [n for n, _ in fc["g"]] == GROUPS
            for key, places in (("v", 1e-3), ("lo", 1e-3), ("hi", 1e-3), ("p", 1e-4)):
                assert ours["fc"][key] == pytest.approx(fc[key], abs=places), (a, iso, key)
            compared += 1
    assert compared > 60
