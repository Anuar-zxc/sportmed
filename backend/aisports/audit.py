"""Журнал аудита: кто, что и когда сделал. События пишет сам сервер, а не браузер.

Значения показателей и имена спортсменов в журнал не попадают. Имя подставляется при чтении.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from sqlalchemy.orm import Session

from .models import AuditEvent

ROLE_TITLES = {
    "doctor": "Спортивный врач", "coach": "Главный тренер", "psych": "Спортивный психолог", "admin": "Администратор",
}
CONSENT_TITLES = {
    "health": "Данные о здоровье", "coach": "Передача тренеру", "research": "Обезличенное использование",
    "personal": "Персональные данные", "adult": "Есть 18 лет",
}
# Категория вместо названия рекомендации: администратору не нужны медицинские подробности
RULE_TITLES = {
    "load": "Нагрузка", "model": "Нагрузка", "low": "Готовность", "sleep": "Восстановление", "self": "Самочувствие",
    "hrv": "Медицина", "crp": "Медицина", "vitd": "Питание", "team-food": "Питание",
}
REPORT_TITLES = {
    "team": "Состояние команды", "risk": "Риски и прогнозы моделей", "pilot": "Результаты пилота",
    "print": "Печать страницы", "audit": "Журнал аудита",
}
DECISION_TITLES = {"accepted": "Согласована рекомендация", "declined": "Отклонена рекомендация",
                   "cleared": "Отменено решение по рекомендации"}
CLEARANCE_TITLES = {"ok": "допущен", "light": "снизить нагрузку", "rest": "отдых", "doctor": "к врачу",
                    "cleared": "решение отменено"}


@dataclass(frozen=True)
class Actor:
    id: int | None
    name: str
    role: str


LINK = Actor(None, "Спортсмен", "Чек-ин по ссылке")
OPERATOR = Actor(None, "Оператор сервера", "Командная строка")


def roles_text(roles: list[str]) -> str:
    return ", ".join(ROLE_TITLES[r].lower() for r in roles)


def _n(n: int, one: str, few: str, many: str) -> str:
    form = many
    if n % 10 == 1 and n % 100 != 11:
        form = one
    elif 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        form = few
    return f"{n} {form}"


def _athletes(n: int) -> str:
    return _n(n, "спортсмен", "спортсмена", "спортсменов")


def _days(n: int) -> str:
    return _n(n, "день", "дня", "дней")


def _day(iso: str) -> str:
    return ".".join(reversed(iso.split("-")))


def _records(m: dict[str, Any], a: str) -> str:
    what = f" ({', '.join(m['groups'])})" if m.get("groups") else ""
    if "day" in m:
        return f"Изменена запись: {a} · {_day(m['day'])}{what}"
    return f"Изменены записи: {_athletes(m['athletes'])} · {_days(m['days'])}{what}"


Render = Callable[[dict[str, Any], str], str]
EVENTS: dict[str, tuple[str, Render]] = {
    "signin": ("role", lambda m, a: "Вход в кабинет"),
    "signin.failed": ("role", lambda m, a: "Неудачная попытка входа"),
    "signout": ("role", lambda m, a: "Выход из кабинета"),
    "password.set": ("staff", lambda m, a: "Пароль задан по одноразовой ссылке"),
    "password.changed": ("staff", lambda m, a: "Пароль изменён"),
    "password.link": ("staff", lambda m, a: f"Выдана ссылка для пароля: {m['name']}"),
    "member.added": ("staff", lambda m, a: f"Добавлен сотрудник: {m['name']} ({roles_text(m['roles'])})"),
    "member.roles": ("staff", lambda m, a: f"Изменены роли: {m['name']} — {roles_text(m['roles'])}"),
    "member.renamed": ("staff", lambda m, a: f"Изменено имя сотрудника: {m['was']} → {m['name']}"),
    "member.blocked": ("staff", lambda m, a: f"Закрыт доступ: {m['name']}"),
    "member.unblocked": ("staff", lambda m, a: f"Открыт доступ: {m['name']}"),
    "member.removed": ("staff", lambda m, a: f"Удалён сотрудник: {m['name']}"),
    "athlete.added": ("athlete", lambda m, a: f"Добавлен спортсмен: {a}" if m["n"] == 1
                      else f"Добавлены в состав: {_athletes(m['n'])}"),
    "athlete.changed": ("athlete", lambda m, a: f"Изменён профиль спортсмена: {a}"),
    "athlete.removed": ("athlete", lambda m, a: f"Спортсмен удалён из состава вместе с записями ({_days(m['days'])})"),
    "records.changed": ("data", _records),
    "record.deleted": ("data", lambda m, a: f"Удалена запись: {a} · {_day(m['day'])}"),
    "record.moved": ("data", lambda m, a: f"Запись перенесена: {a} · {_day(m['day'])} → {_day(m['to'])}"),
    "team.imported": ("data", lambda m, a: f"Команда перенесена из браузера: {_athletes(m['athletes'])} · "
                                           f"{_n(m['days'], 'запись', 'записи', 'записей')}"),
    "consent": ("consent", lambda m, a: f"Согласие «{CONSENT_TITLES[m['kind']]}» — {a}: "
                                        f"{'дано' if m['given'] else 'отозвано'}"
                                        + (f" (редакция {m['version']})" if m.get("version") else "")),
    "decision": ("decision", lambda m, a: f"{DECISION_TITLES[m['status']]} ({RULE_TITLES[m['rule']]})"
                                          + (f" · {a}" if m["rule"] != "team-food" else "")),
    "clearance": ("decision", lambda m, a: f"Решение на {_day(m['day'])}: {a} — {CLEARANCE_TITLES[m['status']]}"),
    "app.codes": ("access", lambda m, a: f"Выдан код для приложения: {a}" if m["n"] == 1
                  else f"Выданы коды для приложения: {_athletes(m['n'])}"),
    "app.connected": ("access", lambda m, a: f"Телефон подключён к приложению: {a} · {m['device']}"),
    "app.disconnected": ("access", lambda m, a: f"Телефон отключён от приложения: {a}"),
    "app.code": ("access", lambda m, a: "Создан код для своего телефона"),
    "app.signin": ("role", lambda m, a: f"Вход в приложение · {m['device']}"),
    "app.signout": ("role", lambda m, a: "Выход из приложения"),
    "links.issued": ("access", lambda m, a: f"Выдана ссылка на чек-ин: {a}" if m["n"] == 1
                     else f"Выданы ссылки на чек-ин: {_athletes(m['n'])}"),
    "links.rotated": ("access", lambda m, a: "Ключ ссылок на чек-ин сменён — старые ссылки отозваны"),
    "checkin": ("checkin", lambda m, a: f"Получен чек-ин: {a} · {_day(m['day'])}"),
    "band": ("data", lambda m, a: f"Получены данные браслета: {a}"),
    "report": ("report", lambda m, a: f"Выгрузка: {REPORT_TITLES[m['type']]}"),
    "team.created": ("system", lambda m, a: "Команда создана"),
    "team.renamed": ("system", lambda m, a: f"Команда переименована: «{m['was']}» → «{m['name']}»"),
}


def record(db: Session, team_id: int, actor: Actor, code: str, athlete_id: int | None = None, **meta: Any) -> None:
    db.add(AuditEvent(team_id=team_id, kind=EVENTS[code][0], code=code, actor_id=actor.id, actor_name=actor.name,
                      actor_role=actor.role, athlete_id=athlete_id, meta=meta))


def render(e: AuditEvent, athlete: str | None) -> str:
    return EVENTS[e.code][1](e.meta, athlete or "спортсмен удалён")
