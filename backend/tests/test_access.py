"""Чужая команда недоступна ни по одному адресу API — в том числе по тем, которые появятся позже."""
from __future__ import annotations

from typing import Any

import pytest

from .conftest import Browser, Phone, Team, athlete


def team_routes(app: Any) -> list[tuple[str, str]]:
    return [(method.upper(), path.removeprefix("/api/v1"))
            for path, methods in app.openapi()["paths"].items() if "{team_id}" in path for method in methods]


DAY = "2026-12-28"
BODIES = {
    "/changes": {"ops": []}, "": {"name": "Взлом"}, "/invites": {"athletes": ["p1"]}, "/reports": {"type": "team"},
    "/import": {"athletes": [{"id": "p9", "name": "Чужой"}]},
    "/members": {"name": "Чужой", "email": "x@sport.test", "roles": ["admin"]}, "/members/{user_id}": {"name": "Чужой"},
    "/app-codes": {"athletes": ["p1"]}, "/clearances/{athlete}/{day}": {"status": "ok"},
}


@pytest.fixture
def victim(app: Any) -> tuple[Team, Browser]:
    team = Team(app, "Чужая")
    admin = team.join("admin", ["admin", "doctor"])
    admin.send(athlete())
    return team, admin


def test_every_team_route_is_closed(app: Any, victim: tuple[Team, Browser], team: Team) -> None:
    target, admin = victim
    uid = admin.call("GET", "/session")["user"]["id"]
    before = admin.state()
    stranger = team.join("stranger", ["admin", "doctor", "coach", "psych"])
    phone = Phone(app)
    phone.sign_in(stranger.own_code())
    routes = team_routes(app)
    assert len(routes) >= 18
    for method, path in routes:
        # Адреса приложения проверяет телефон чужого врача, остальные — его кабинет
        client, guest = (phone, Phone(app)) if path.startswith("/app/") else (stranger, Browser(app))
        path = path.removeprefix("/app")
        url = path.format(team_id=target.id, user_id=uid, athlete="p1", day=DAY)
        body = BODIES.get(path.removeprefix("/teams/{team_id}"))
        assert client.fails(method, url, body, 404) == "no_team", path
        assert guest.fails(method, url, body, 401) == "signed_out", path
    assert stranger.fails("GET", "/teams/AAAAAAAAAAAA/state", status=404) == "no_team"  # как несуществующая
    assert admin.state() == before


def test_foreign_member_and_athlete_ids(victim: tuple[Team, Browser], team: Team) -> None:
    """В своей команде чужие коды не работают."""
    _, their_admin = victim
    foreign = their_admin.call("GET", "/session")["user"]["id"]
    mine = team.join("admin", ["admin", "doctor"])
    for method, path in (("DELETE", ""), ("PATCH", ""), ("POST", "/password-link")):
        r = mine.on_team(method, f"/members/{foreign}{path}", {"active": False} if method == "PATCH" else None, 404)
        assert r["error"]["code"] == "no_member"
    assert mine.on_team("POST", "/invites", {"athletes": ["p1"]}, 404)["error"]["code"] == "no_athlete"
    assert mine.refused({"op": "record.delete", "athlete": "p1", "day": "2026-01-01"}) == ["no_athlete"]
