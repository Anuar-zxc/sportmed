"""Вымышленная команда и расчёты приложения на её данных кодом сайта."""
from __future__ import annotations

from datetime import datetime
from typing import Any

import pytest

from aisports.__main__ import main
from aisports.demo import NAMES, ZONE

from .conftest import PASSWORD, Browser, Phone, node


def test_app_shows_the_same_numbers_as_the_cabinet(app: Any, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["add-team", "--name", "Пример", "--admin-name", "Разработчик", "--admin-email", "demo@sport.test",
                 "--roles", "admin,doctor,coach", "--demo"]) == 0
    out = capsys.readouterr().out
    boss = Browser(app)
    boss.team = out.split(": ")[1].split("\n")[0]
    link = {"token": out.rsplit("#join=", 1)[1].strip(), "password": PASSWORD}
    boss.call("POST", "/password-links/redeem", link, 201)

    staff, own = Phone(app), Phone(app)
    staff.sign_in(boss.own_code())
    own.sign_in(boss.code_for("demo-01"))
    today = datetime.now(ZONE).date().isoformat()
    states = [boss.state(), staff.call("GET", f"/teams/{boss.team}/state"), own.call("GET", "/state")]
    cabinet, team, mine = node("app.js", [{"state": s, "today": today} for s in states])
    assert team == cabinet
    assert len(team) == len(NAMES)

    sick, overloaded, silent = (team[f"demo-0{i}"] for i in (1, 2, 3))
    assert {"rhr", "temp"} <= set(sick["kinds"])
    assert sick["status"] == "attention"
    assert sick["signal"] == "Пульс покоя и температура выше нормы — возможное начало болезни"
    assert "load" in overloaded["kinds"]
    assert silent["readiness"] is None
    assert sum(a["status"] == "ready" for a in team.values()) >= 4
    assert sum(a["tomorrow"] is not None for a in team.values()) == 7  # восемь ответили бы, но один молчит

    # Спортсмену сервер отдаёт прогноз с точностью, с которой он показывается, остальное — те же числа
    assert list(mine) == ["demo-01"]
    assert mine["demo-01"] == {**sick, "tomorrow": round(sick["tomorrow"], 1)}
    assert boss.state()["clearances"]["demo-01"][today]["status"] == "light"
    assert boss.audit()[-1]["text"] == "Команда создана"
