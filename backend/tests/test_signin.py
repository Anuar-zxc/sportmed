"""Вход, сессии, пароль, защита от подбора и от чужих сайтов."""
from __future__ import annotations

from typing import Any

import pytest
from sqlalchemy import Engine, text

from .conftest import ORIGIN, PASSWORD, Browser, Team


def shift(owner: Engine, sql: str, **params: Any) -> None:
    """Сдвинуть время в базе вместо ожидания."""
    with owner.begin() as conn:
        conn.execute(text(sql), params)


def test_sign_in_and_out(app: Any, team: Team) -> None:
    team.join("doctor", ["doctor", "admin"])
    b = Browser(app)
    assert b.call("GET", "/session") == {"user": None, "teams": []}
    me = b.sign_in("  " + team.email("doctor").upper())  # регистр и пробелы в почте не важны
    assert me["user"]["name"] == "Doctor"
    assert me["teams"] == [{"id": team.id, "name": "Барсы", "roles": ["doctor", "admin"]}]
    assert b.call("GET", "/session") == me

    stolen = dict(b.http.cookies)
    b.call("DELETE", "/session", status=204)
    assert b.call("GET", "/session")["user"] is None
    b.http.cookies.update(stolen)  # выход закрывает сессию на сервере, а не только стирает cookie
    assert b.call("GET", "/session")["user"] is None


def test_cookie_and_headers(app: Any, team: Team) -> None:
    team.join("doctor")
    r = Browser(app).http.post("/api/v1/session", json={"email": team.email("doctor"), "password": PASSWORD})
    cookie = r.headers["set-cookie"].lower()
    assert cookie.startswith("__host-asp_session=")
    for part in ("httponly", "secure", "samesite=strict", "path=/"):
        assert part in cookie
    assert "domain=" not in cookie
    assert r.headers["cache-control"] == "no-store"


def test_wrong_password_and_unknown_email_look_the_same(app: Any, team: Team) -> None:
    team.join("doctor")
    b = Browser(app)
    wrong = b.sign_in(team.email("doctor"), "не тот пароль", 401)
    assert wrong == b.sign_in("nobody@sport.test", "не тот пароль", 401)
    assert wrong["error"]["code"] == "bad_credentials"


def test_guessing_is_limited(app: Any, team: Team, owner: Engine) -> None:
    team.join("doctor")
    email, attacker = team.email("doctor"), Browser(app, "10.9.0.1")
    for _ in range(5):
        attacker.sign_in(email, "наугад-наугад", 401)
    assert attacker.sign_in(email, PASSWORD, 429)["error"]["code"] == "too_many"
    r = attacker.http.post("/api/v1/session", json={"email": email, "password": PASSWORD})
    assert int(r.headers["retry-after"]) > 0
    Browser(app, "10.9.0.2").sign_in(email)  # владелец с другого адреса войти может
    shift(owner, "UPDATE login_failures SET at = at - interval '16 minutes' WHERE ip = '10.9.0.1'")
    attacker.sign_in(email)


def test_guessing_from_many_addresses_and_many_emails(app: Any, team: Team) -> None:
    team.join("doctor")
    email = team.email("doctor")
    for i in range(20):
        Browser(app, f"10.9.1.{i + 1}").sign_in(email, "наугад-наугад", 401)
    Browser(app, "10.9.1.99").sign_in(email, "наугад-наугад", 429)
    sprayer = Browser(app, "10.9.2.1")
    for i in range(50):
        sprayer.sign_in(f"someone{i}@sport.test", "наугад-наугад", 401)
    sprayer.sign_in("someone-else@sport.test", "наугад-наугад", 429)


def test_failed_attempts_are_forgotten_in_a_day(app: Any, team: Team, owner: Engine) -> None:
    """В политике конфиденциальности обещано: IP-адрес неудачного входа хранится около суток."""
    team.join("doctor")
    ip = "10.9.0.77"
    Browser(app, ip).sign_in("nobody@sport.test", "наугад-наугад", 401)
    count = text("SELECT count(*) FROM login_failures WHERE ip = CAST(:ip AS inet)")
    shift(owner, "UPDATE login_failures SET at = at - interval '23 hours' WHERE ip = CAST(:ip AS inet)", ip=ip)
    Browser(app).sign_in(team.email("doctor"))
    with owner.connect() as conn:
        assert conn.scalar(count, {"ip": ip}) == 1
    shift(owner, "UPDATE login_failures SET at = at - interval '2 hours' WHERE ip = CAST(:ip AS inet)", ip=ip)
    Browser(app).sign_in(team.email("doctor"))
    with owner.connect() as conn:
        assert conn.scalar(count, {"ip": ip}) == 0


@pytest.mark.parametrize("headers", [
    {"Origin": ORIGIN},  # без своего заголовка: так запрос отправила бы форма с чужого сайта
    {"Origin": "https://evil.test", "X-ASP-Client": "1"},
    {"Origin": "null", "X-ASP-Client": "1"},
])
def test_other_sites_cannot_act(app: Any, team: Team, headers: dict[str, str]) -> None:
    b = team.join("doctor", ["doctor", "admin"])
    b.http.headers.pop("origin")
    b.http.headers.pop("x-asp-client")
    for method, path, body in (("POST", "/changes", {"ops": []}), ("PATCH", "", {"name": "Взлом"})):
        r = b.http.request(method, f"/api/v1/teams/{team.id}{path}", json=body, headers=headers)
        assert (r.status_code, r.json()["error"]["code"]) == (403, "bad_origin")
    assert b.http.get("/api/v1/session").json()["teams"][0]["name"] == "Барсы"


def test_idle_session_closes_and_polling_does_not_prolong_it(team: Team, owner: Engine) -> None:
    b = team.join("doctor")
    back = ("UPDATE sessions SET last_seen_at = last_seen_at - interval '{}' FROM users "
            "WHERE users.id = user_id AND users.email = :e")
    shift(owner, back.format("11 hours"), e=team.email("doctor"))
    b.on_team("GET", "/state", **{"X-ASP-Poll": "1"})  # фоновый опрос — сессия жива, но не продлевается
    shift(owner, back.format("2 hours"), e=team.email("doctor"))
    assert b.on_team("GET", "/state", status=401)["error"]["code"] == "signed_out"

    b.sign_in(team.email("doctor"))
    shift(owner, back.format("11 hours"), e=team.email("doctor"))
    b.state()  # действие пользователя продлевает
    shift(owner, back.format("2 hours"), e=team.email("doctor"))
    b.state()


def test_session_has_absolute_limit(team: Team, owner: Engine) -> None:
    b = team.join("doctor")
    shift(owner, "UPDATE sessions SET expires_at = now() - interval '1 second' FROM users "
                 "WHERE users.id = user_id AND users.email = :e", e=team.email("doctor"))
    b.on_team("GET", "/state", status=401)


def test_change_password(app: Any, team: Team) -> None:
    b = team.join("doctor", ["doctor", "admin"])
    other = Browser(app)
    other.team = team.id
    other.sign_in(team.email("doctor"))
    new = "совсем другой пароль"
    assert b.fails("PUT", "/session/password", {"current": "не тот", "password": new}, 401) == "bad_credentials"
    for weak in ("короткий", "qwerty12345", "aaaaaaaaaaaa", team.email("doctor")):
        assert b.fails("PUT", "/session/password", {"current": PASSWORD, "password": weak}, 422) == "weak_password"
    b.call("PUT", "/session/password", {"current": PASSWORD, "password": new}, 204)
    b.state()
    other.on_team("GET", "/state", status=401)  # остальные кабинеты закрылись
    Browser(app).sign_in(team.email("doctor"), PASSWORD, 401)
    Browser(app).sign_in(team.email("doctor"), new)
    texts = [e["text"] for e in b.audit()]
    assert texts.count("Пароль изменён") == 1
    assert texts.count("Вход в кабинет") == 3  # смена пароля — не вход


def test_errors_have_one_format(guest: Browser, team: Team) -> None:
    assert guest.fails("GET", "/nothing", status=404) == "not_found"
    assert guest.fails("PUT", "/session", {}, 405) == "method_not_allowed"
    assert guest.fails("POST", "/session", {"email": "x"}, 422) == "invalid"
    r = guest.http.post("/api/v1/session", json={"email": "x", "password": "s" * 201})
    assert r.status_code == 422
    assert "sss" not in r.text  # присланный пароль в ответ об ошибке не попадает


def test_health(guest: Browser) -> None:
    assert guest.call("GET", "/health") == {"status": "ok"}
