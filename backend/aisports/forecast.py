"""Прогноз готовности на завтра и обобщённый статус чек-ина — считает сервер.

Модели нужны настроение и стресс, а их видит только психолог. Поэтому врач и тренер получают готовый
прогноз, а не ответы. Расчёт повторяет model.js и data.js один в один (проверка — tests/test_forecast.py).
"""
from __future__ import annotations

import json
import math
from collections.abc import Callable, Iterable, Mapping, Sequence, Set
from datetime import date, timedelta
from pathlib import Path
from typing import Any

NAN = math.nan
WELLNESS = ("fatigue", "mood", "readiness", "sleep_duration", "sleep_quality", "soreness", "stress")
GROUPS = (
    ("readiness", "readiness3", "readiness_base"),
    ("fatigue", "fatigue3", "soreness", "soreness3"),
    ("sleep_duration", "sleep_quality"),
    ("stress", "mood"),
    ("srpe_today", "srpe7_rel", "acwr_srpe", "monotony7_srpe"),
)
# Из каких полей записи складывается вклад каждой группы
SOURCES = ({"readiness"}, {"fatigue", "soreness"}, {"sleep_hours", "sleep_quality"}, {"stress", "mood"}, {"srpe"})
MIN_SPAN, MAX_SPAN = 84, 420  # столько дней истории берёт кабинет (data.js)
FORECAST_DAYS = 16  # кабинет показывает прогноз на срез не старше 14 дней

Record = Mapping[str, Any]


def _known(values: Iterable[float]) -> list[float]:
    return [v for v in values if v == v]


def _mean(values: Iterable[float]) -> float:
    a = _known(values)
    return sum(a) / len(a) if a else NAN


def _std(values: Iterable[float]) -> float:
    a = _known(values)
    if len(a) < 2:
        return NAN
    m = sum(a) / len(a)
    return math.sqrt(sum((v - m) * (v - m) for v in a) / len(a))


def _ratio(a: float, b: float) -> float:
    return a / b if a == a and b == b and b > 0 else NAN


def _window(a: Sequence[float], start: int, end: int) -> Sequence[float]:
    return a[max(0, start) : end]


def series(records: Mapping[date, Record], today: date) -> dict[str, list[float]]:
    """Дневные ряды от первой записи (окно — от 84 до 420 дней, как в кабинете) до завтра включительно.

    Завтра — потому что у спортсмена уже может быть следующий день: сервер живёт по UTC.
    """
    first = max(min(records, default=today), today - timedelta(days=MAX_SPAN - 1))
    first = min(first, today - timedelta(days=MIN_SPAN - 1))
    days = [records.get(first + timedelta(days=i)) or {} for i in range((today - first).days + 2)]

    def column(key: str) -> list[float]:
        return [float(r[key]) if r.get(key) is not None else NAN for r in days]

    out = {k: column("sleep_hours" if k == "sleep_duration" else k) for k in WELLNESS}
    out["srpe"] = column("srpe")
    return out


def features(s: Mapping[str, Sequence[float]], t: int) -> dict[str, float]:
    f: dict[str, float] = {k: s[k][t] for k in WELLNESS}
    for k in ("readiness", "fatigue", "soreness"):
        f[k + "3"] = _mean(_window(s[k], t - 2, t + 1))
    past = _known(s["readiness"][:t])
    f["readiness_base"] = _mean(past) if len(past) >= 7 else NAN
    load = s["srpe"]
    f["srpe_today"] = load[t]
    week, month, everything = _window(load, t - 6, t + 1), _window(load, t - 27, t + 1), load[: t + 1]
    enough = len(_known(week)) >= 4
    week_mean = _mean(week) if enough else NAN
    f["srpe7_rel"] = _ratio(week_mean, _mean(everything) if len(_known(everything)) >= 14 else NAN)
    f["acwr_srpe"] = _ratio(week_mean, _mean(month) if len(_known(month)) >= 14 else NAN)
    week_std = _std(week) if enough else NAN
    if week_std > 0:
        f["monotony7_srpe"] = min(week_mean / week_std, 10.0)
    else:
        f["monotony7_srpe"] = 10.0 if week_mean > 0 else NAN
    return f


class ReadinessModel:
    def __init__(self, path: Path) -> None:
        m = json.loads(path.read_text(encoding="utf-8"))
        self.names: list[str] = m["features"]
        self._reg, self._clf = m["reg"], m["clf"]
        self._cal, self._pi = m["clf_calibration"], m["pi80_residual"]

    def _raw(self, x: Sequence[float]) -> float:
        out: float = self._clf["base"]
        for tr in self._clf["trees"]:
            f, k = tr["f"], 0
            while f[k] != -1:
                v = x[f[k]]
                left = tr["m"][k] if v != v else v <= tr["t"][k]
                k = tr["l"][k] if left else tr["r"][k]
            out += tr["v"][k]
        return out

    def predict(self, f: Mapping[str, float]) -> dict[str, Any]:
        x = [f[n] for n in self.names]
        r = self._reg
        y, contribution = r["intercept"], {}
        for name, v, w, fill, mean in zip(self.names, x, r["w"], r["fill"], r["mean"], strict=True):
            value = v if v == v else fill
            y += w * value
            contribution[name] = w * (value - mean)
        low = 1 / (1 + math.exp(-(self._cal["a"] * self._raw(x) + self._cal["b"])))

        def clamp(v: float) -> float:
            return round(max(0.0, min(10.0, v)), 4)

        return {
            "v": clamp(y),
            "lo": clamp(y + self._pi[0]),
            "hi": clamp(y + self._pi[1]),
            "p": round(low, 5),
            "g": [round(sum(contribution[k] for k in g), 4) for g in GROUPS],
        }


def trimmed(fc: Mapping[str, Any], hidden: Set[str]) -> Mapping[str, Any]:
    """Прогноз для сотрудника, которому видны не все ответы.

    Вклад скрытых полей не отдаём, остальное — с точностью, с которой его показывает кабинет: веса модели
    открыты, и по точным числам скрытый ответ легко вычислить.
    """
    if not any(s & hidden for s in SOURCES):
        return fc
    return {
        **{k: round(fc[k], 1) for k in ("v", "lo", "hi")},
        "p": round(fc["p"], 2),
        "g": [None if s & hidden else round(g, 1) for g, s in zip(fc["g"], SOURCES, strict=True)],
    }


def status(r: Record) -> str:
    """Обобщённый статус вместо ответов: нужен ли разговор с психологом (checkinStatus в app.js)."""

    def at_most(key: str, limit: float) -> bool:
        return r.get(key) is not None and r[key] <= limit

    bad = at_most("stress", 2) or at_most("mood", 2) or at_most("readiness", 4) or at_most("fatigue", 2)
    return "attention" if bad else "ok"


def mental(r: Record) -> int | None:
    parts = [r[k] for k in ("mood", "stress", "sleep_quality") if r.get(k) is not None]
    return math.floor(sum(parts) / len(parts) / 5 * 100 + 0.5) if parts else None


def derive(
    records: Mapping[date, Record], today: date, predict: Callable[[Mapping[str, float]], dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    """Производные по дням: status и mental — за каждый чек-ин, fc — прогноз за последние дни."""
    out: dict[str, dict[str, Any]] = {}
    answered = ("readiness", "fatigue", "soreness", "sleep_quality", "stress", "mood")
    for day, r in records.items():
        if any(r.get(k) is not None for k in answered):
            out[day.isoformat()] = {"status": status(r), "mental": mental(r)}
    s = series(records, today)
    n = len(s["readiness"])
    for back in range(FORECAST_DAYS + 1):
        t = n - 1 - back
        if s["readiness"][t] == s["readiness"][t]:
            out[(today + timedelta(days=1 - back)).isoformat()]["fc"] = predict(features(s, t))
    return out
