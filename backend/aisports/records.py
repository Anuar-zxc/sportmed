"""Запись спортсмена за день: допустимые значения, правка по полям и что из неё видит каждая роль.

Поля и диапазоны — те же, что в кабинете (REC_NUM в app.js). Усталость, боль и стресс хранятся
перевёрнутыми: 5 — хорошо.
"""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainValidator, ValidationError

LOAD_FIELDS = frozenset({"srpe", "hi", "sessions", "strength", "rpe"})
ANSWER_FIELDS = frozenset({"mood", "stress"})
ANSWERED = ("readiness", "fatigue", "soreness", "sleep_quality", "stress", "mood")  # есть хоть одно — чек-ин был
# Индексы рисков заболеваний, которые браслет присылает после ЭКГ, — медицинская информация
ECG_RISKS = frozenset({"heartRisk", "myocarditis", "chd", "atherosclerosis"})
STAFF_ROLES = frozenset({"doctor", "coach", "psych"})
ATHLETE = "athlete"  # не роль сотрудника, а сам спортсмен в приложении: видит только свои данные


def _between(lo: float, hi: float) -> PlainValidator:
    def check(v: Any) -> int | float:
        # NaN не проходит сравнение, True — это не 1
        if isinstance(v, bool) or not isinstance(v, int | float) or not lo <= v <= hi:
            raise ValueError(f"нужно число от {lo:g} до {hi:g}")
        return v

    return PlainValidator(check)


Score = Annotated[int | float, _between(1, 5)]
Ten = Annotated[int | float, _between(0, 10)]
Hours = Annotated[int | float, _between(0, 24)]
Percent = Annotated[int | float, _between(0, 100)]
Load = Annotated[int | float, _between(0, 5000)]
Count = Annotated[int | float, _between(0, 6)]
Steps = Annotated[int | float, _between(0, 200_000)]
Millis = Annotated[int | float, _between(0, 1e14)]
Reading = Annotated[int | float, _between(0, 1000)]  # пульс, интервалы ЭКГ, HRV
Index = Annotated[int | float, _between(1, 99)]


class _Strict(BaseModel):
    """Незнакомое поле — ошибка: лучше отказать, чем молча потерять данные."""

    model_config = ConfigDict(extra="forbid")


class Rhythm(_Strict):
    code: Annotated[int | float, _between(0, 255)]
    level: Annotated[int | float, _between(1, 3)]


class EcgAssessment(_Strict):
    rhythm: Annotated[list[Rhythm], Field(max_length=20)] | None = None
    stress: Index | None = None
    fatigue: Index | None = None
    heartRisk: Index | None = None
    myocarditis: Index | None = None
    chd: Index | None = None
    atherosclerosis: Index | None = None


class Ecg(_Strict):
    hr: Reading | None = None
    rmssd: Reading | None = None
    sdnn: Reading | None = None
    qt: Reading | None = None
    qrs: Reading | None = None
    assessment: EcgAssessment | None = None


class BandDay(_Strict):
    steps: Steps | None = None
    wornHours: Hours | None = None
    restingHr: Reading | None = None
    nightHr: Reading | None = None
    nightSpo2: Percent | None = None
    nightSpo2Min: Percent | None = None
    nightHrvIndex: Reading | None = None
    nightTemp: Annotated[int | float, _between(0, 60)] | None = None
    readAt: Millis | None = None


class Band(_Strict):
    day: BandDay | None = None
    ecg: Ecg | None = None
    hr: Reading | None = None
    spo2: Percent | None = None
    hrv: Reading | None = None
    ts: Millis | None = None
    steps: Steps | None = None
    battery: Percent | None = None
    device: str | None = Field(default=None, max_length=80)
    source: str | None = Field(default=None, max_length=40)


class DayData(_Strict):
    readiness: Ten | None = None
    fatigue: Score | None = None
    soreness: Score | None = None
    sleep_quality: Score | None = None
    stress: Score | None = None
    mood: Score | None = None
    sleep_hours: Annotated[int | float, _between(0, 16)] | None = None
    srpe: Load | None = None
    hi: Load | None = None
    sessions: Count | None = None
    strength: Count | None = None
    rpe: Ten | None = None
    note: str | None = Field(default=None, max_length=300)
    src: Literal["athlete", "import"] | None = None
    edited: Annotated[int | float, _between(0, 1)] | None = None
    ci_ts: Millis | None = None
    band: Band | None = None


class InvalidRecord(ValueError):
    """Недопустимое значение; текст можно показать пользователю."""


def clean(data: Mapping[str, Any]) -> dict[str, Any]:
    """Проверить запись целиком и убрать пустые поля."""
    try:
        out = DayData.model_validate(data).model_dump(exclude_none=True)
    except ValidationError as e:
        first = e.errors(include_url=False, include_input=False)[0]
        where = ".".join(str(p) for p in first["loc"])
        raise InvalidRecord(f"{where}: {first['msg']}") from e
    if not out.get("band"):
        out.pop("band", None)
    # Только служебные отметки без данных — это пустая запись
    return {} if out.keys() <= {"src", "edited", "ci_ts"} else out


def patch(record: Mapping[str, Any], changes: Mapping[str, Any]) -> dict[str, Any]:
    """Изменить отдельные поля; None удаляет поле.

    band правится по своим ключам (day, ecg, hr…), каждый ключ заменяется целиком. Остальные поля
    записи не трогаем — в том числе те, которых автор правки не видит.
    """
    out = dict(record)
    for key, value in changes.items():
        if key == "band" and isinstance(value, Mapping):
            band = dict(out.get("band") or {})
            for k, v in value.items():
                if v is None:
                    band.pop(k, None)
                else:
                    band[k] = v
            out["band"] = band
        elif value is None:
            out.pop(key, None)
        else:
            out[key] = value
    return clean(out)


# ---------- кто что видит ----------
def hidden_fields(roles: Iterable[str]) -> frozenset[str]:
    """Поля, которые сервер не отдаёт сотруднику с такими ролями.

    Настроение и стресс — только психолог (остальным — обобщённый статус), заметка спортсмена —
    врач и психолог (в ней пишут и о боли), нагрузка — врач и тренер.

    Сам спортсмен настроение, стресс и заметку обратно не получает: код для входа ему выдаёт врач или тренер,
    и тот, кто ввёл бы этот код вместо спортсмена, прочитал бы скрытое от него.
    """
    r = frozenset(roles)
    hidden: frozenset[str] = frozenset()
    if "psych" not in r:
        hidden |= ANSWER_FIELDS
    if not r & {"doctor", "psych"}:
        hidden |= {"note"}
    if not r & {"doctor", "coach", ATHLETE}:
        hidden |= LOAD_FIELDS
    return hidden


def visible(record: Mapping[str, Any], roles: Iterable[str]) -> dict[str, Any]:
    r = frozenset(roles)
    if not r & (STAFF_ROLES | {ATHLETE}):
        # Администратору — только был ли чек-ин
        return {"ci": True} if any(record.get(k) is not None for k in ANSWERED) else {}
    hidden = hidden_fields(r)
    out = {k: v for k, v in record.items() if k not in hidden}
    assessment = ((out.get("band") or {}).get("ecg") or {}).get("assessment")
    if assessment and "doctor" not in r:
        safe = {k: v for k, v in assessment.items() if k not in ECG_RISKS}
        out["band"] = {**out["band"], "ecg": {**out["band"]["ecg"], "assessment": safe}}
    return out


def groups(fields: Iterable[str]) -> list[str]:
    """Какие части записи затронуты — для журнала аудита, без самих значений."""
    names = set()
    for f in fields:
        if f in LOAD_FIELDS:
            names.add("нагрузка")
        elif f == "band":
            names.add("браслет")
        elif f == "note":
            names.add("заметка")
        elif f not in ("src", "edited", "ci_ts"):
            names.add("самочувствие")
    return sorted(names)
