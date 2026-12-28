"""Приложение: коды входа, ключи телефонов и границы между приложением и кабинетом."""
from __future__ import annotations

import hashlib
from typing import Any

import pytest
from sqlalchemy import Engine, text

from .conftest import PASSWORD, Browser, Phone, Team, athlete, today


def shift(owner: Engine, column: str, days: float, whose: str = "athlete_id") -> None:
    """Сдвинуть время в базе вместо ожидания."""
    with owner.begin() as conn:
        conn.execute(text(f"UPDATE phones SET {column} = {column} - make_interval(secs => :s) "  # noqa: S608
                          f"WHERE {whose} = (SELECT max({whose}) FROM phones)"), {"s": days * 86400})


@pytest.fixture
def doctor(team: Team) -> Browser:
    b = team.join("doctor", ["doctor", "admin"])
    b.send(athlete(), athlete("p2", "Сериков Алихан"))
    return b


def test_athlete_signs_in_by_code(app: Any, doctor: Browser, team: Team) -> None:
    issued = doctor.on_team("POST", "/app-codes", {"athletes": ["p1", "p2", "p1"]}, 201)
    assert set(issued) == {"p1", "p2"}
    code = issued["p1"]["code"]
    assert len(code) == 6
    assert not set(code) & set("01IO")

    phone = Phone(app)
    me = phone.sign_in(f" {code[:3].lower()}-{code[3:]} ", "Pixel 9")  # как человек перепишет с экрана
    assert me == {
        "role": "athlete", "team": {"id": team.id, "name": "Барсы"},
        "athlete": {"id": "p1", "name": "Ахметов Данияр", "pos": "mf", "num": 8},
        "consents": {"personal": False, "health": False, "adult": False},
    }
    assert phone.call("GET", "/session") == me
    listed = doctor.on_team("GET", "/phones")
    assert listed["p1"]["device"] == "Pixel 9"
    assert listed["p1"]["since"] <= listed["p1"]["seen"]
    assert listed["p1"]["codeUntil"] is None
    assert (listed["p2"]["device"], listed["p2"]["codeUntil"]) == (None, issued["p2"]["expires"])
    log = [(e["text"], e["role"]) for e in doctor.audit()[:2]]
    assert log == [("Телефон подключён к приложению: Ахметов Данияр · Pixel 9", "Приложение · Pixel 9"),
                   ("Выданы коды для приложения: 2 спортсмена", "Спортивный врач")]


def test_code_works_once(app: Any, doctor: Browser, owner: Engine) -> None:
    code = doctor.code_for()
    first, second = Phone(app), Phone(app)
    first.sign_in(code)
    second.sign_in(code)  # ответ на первый вход мог не дойти: несколько минут код ещё действует
    assert first.fails("GET", "/session", status=401) == "signed_out"  # но телефон у спортсмена один
    second.call("GET", "/session")
    shift(owner, "code_expires_at", 10.1 / 1440)
    assert Phone(app).fails("POST", "/session", {"code": code}, 404) == "unknown_code"
    second.call("GET", "/session")


def test_new_code_replaces_the_old_one(app: Any, doctor: Browser) -> None:
    old = doctor.code_for()
    phone = Phone(app)
    phone.sign_in(old)
    unused, fresh = doctor.code_for(), doctor.code_for()
    assert Phone(app).fails("POST", "/session", {"code": unused}, 404) == "unknown_code"
    phone.call("GET", "/session")  # старый телефон работает, пока новый не вошёл
    Phone(app).sign_in(fresh)
    assert phone.fails("GET", "/session", status=401) == "signed_out"


def test_code_expires(app: Any, doctor: Browser, owner: Engine) -> None:
    code = doctor.code_for()
    shift(owner, "code_expires_at", 2.9)
    assert doctor.on_team("GET", "/phones")["p1"]["codeUntil"]
    shift(owner, "code_expires_at", 0.2)
    assert doctor.on_team("GET", "/phones")["p1"]["codeUntil"] is None
    assert Phone(app).fails("POST", "/session", {"code": code}, 404) == "unknown_code"


def test_guessing_is_limited(app: Any, doctor: Browser, owner: Engine) -> None:
    code = doctor.code_for()
    for _ in range(30):
        assert Phone(app, "10.9.1.1").fails("POST", "/session", {"code": "222222"}, 404) == "unknown_code"
    assert Phone(app, "10.9.1.1").fails("POST", "/session", {"code": code}, 429) == "too_many"
    with owner.begin() as conn:  # остальные попытки — с других адресов
        conn.execute(text("INSERT INTO login_failures (email_key, ip) SELECT email_key, ('10.9.2.' || g)::inet "
                          "FROM (SELECT email_key FROM login_failures WHERE ip = '10.9.1.1' LIMIT 1) k, "
                          "generate_series(1, 170) g"))
    assert Phone(app).fails("POST", "/session", {"code": code}, 429) == "too_many"
    with owner.begin() as conn:
        conn.execute(text("UPDATE login_failures SET at = at - interval '16 minutes'"))
    Phone(app).sign_in(code)


def test_secrets_are_not_stored(app: Any, doctor: Browser, owner: Engine) -> None:
    code = doctor.code_for()
    key = Phone(app).call("POST", "/session", {"code": code}, 201)["key"]
    assert len(key) >= 40
    with owner.connect() as conn:
        dump = conn.execute(text("SELECT code_hash, key_hash, phones::text FROM phones ORDER BY id DESC LIMIT 1")).one()
    assert dump.key_hash == hashlib.sha256(key.encode()).digest()
    assert dump.code_hash != hashlib.sha256(code.encode()).digest()  # шесть символов без ключа сервера перебрали бы
    assert code not in dump[2]


def test_who_issues_codes(app: Any, doctor: Browser, team: Team) -> None:
    coach, psych, admin = team.join("coach"), team.join("psych"), team.join("admin")
    Phone(app).sign_in(coach.code_for())
    for who in (psych, admin):  # иначе они прочитали бы в приложении то, чего не видят в кабинете
        assert who.on_team("POST", "/app-codes", {"athletes": ["p1"]}, 403)["error"]["code"] == "forbidden"
    assert psych.on_team("GET", "/phones", status=403)["error"]["code"] == "forbidden"
    assert doctor.on_team("POST", "/app-codes", {"athletes": ["p9"]}, 404)["error"]["code"] == "no_athlete"


def test_phone_can_be_disconnected(app: Any, doctor: Browser, team: Team) -> None:
    admin = team.join("admin")
    phone = Phone(app)
    phone.sign_in(doctor.code_for())
    code = doctor.code_for()
    admin.on_team("DELETE", "/phones/p1", status=204)  # украденный телефон отключит и администратор
    assert phone.fails("GET", "/state", status=401) == "signed_out"
    assert Phone(app).fails("POST", "/session", {"code": code}, 404) == "unknown_code"
    events = len(admin.audit())
    admin.on_team("DELETE", "/phones/p1", status=204)  # повтор ничего не меняет
    assert len(admin.audit()) == events

    phone.sign_in(doctor.code_for())
    phone.call("DELETE", "/session", status=204)
    assert phone.fails("GET", "/session", status=401) == "signed_out"
    assert admin.audit()[0]["text"] == "Телефон отключён от приложения: Ахметов Данияр"

    phone.sign_in(doctor.code_for())
    doctor.send({"op": "athlete.delete", "id": "p1"})
    assert phone.fails("GET", "/state", status=401) == "signed_out"


def test_forgotten_phone_signs_out(app: Any, doctor: Browser, owner: Engine) -> None:
    phone = Phone(app)
    phone.sign_in(doctor.code_for())
    shift(owner, "last_seen_at", 89)
    phone.call("GET", "/session")  # и срок пошёл заново
    shift(owner, "last_seen_at", 89)
    phone.call("GET", "/session")
    shift(owner, "last_seen_at", 90.1)
    assert phone.fails("GET", "/session", status=401) == "signed_out"
    assert doctor.on_team("GET", "/phones")["p1"]["device"] is None

    phone.sign_in(doctor.own_code())
    shift(owner, "last_seen_at", 30.1, "user_id")
    assert phone.fails("GET", "/session", status=401) == "signed_out"


# ---------- врач и тренер ----------
def test_staff_sign_in_with_their_own_code(app: Any, doctor: Browser, team: Team, owner: Engine) -> None:
    phone = Phone(app)
    me = phone.sign_in(doctor.own_code())
    # Права администратора на телефоне не действуют: он всегда в кармане и входит без пароля
    assert me == {"role": "staff", "user": {"id": me["user"]["id"], "name": "Doctor"},
                  "teams": [{"id": team.id, "name": "Барсы", "roles": ["doctor"]}]}
    assert phone.call("GET", f"/teams/{team.id}/state")["view"] == "doctor"
    assert doctor.call("GET", "/session/phone")["device"] == "iPhone 15"
    log = [e["text"] for e in doctor.audit()[:2]]
    assert log == ["Вход в приложение · iPhone 15", "Создан код для своего телефона"]

    code = doctor.own_code()
    shift(owner, "code_expires_at", 10.1 / 1440, "user_id")
    assert Phone(app).fails("POST", "/session", {"code": code}, 404) == "unknown_code"
    doctor.call("DELETE", "/session/phone", status=204)
    assert phone.fails("GET", "/session", status=401) == "signed_out"
    assert doctor.call("GET", "/session/phone")["device"] is None
    for who in ("psych", "admin"):
        assert team.join(who).fails("POST", "/session/phone", status=403) == "forbidden"


def test_losing_access_reaches_the_phone(app: Any, doctor: Browser, team: Team) -> None:
    coach = team.join("coach")
    uid = coach.call("GET", "/session")["user"]["id"]
    phone = Phone(app)
    phone.sign_in(coach.own_code())
    state = f"/teams/{team.id}/state"

    doctor.on_team("PATCH", f"/members/{uid}", {"roles": ["psych"]}, 204)
    assert phone.fails("GET", state, status=404) == "no_team"
    assert phone.call("GET", "/session")["teams"] == []
    doctor.on_team("PATCH", f"/members/{uid}", {"roles": ["coach"]}, 204)
    phone.call("GET", state)

    coach.call("PUT", "/session/password", {"current": PASSWORD, "password": "другой длинный пароль"}, 204)
    assert phone.fails("GET", state, status=401) == "signed_out"  # новый пароль отключает и телефон

    for change, back in (({"roles": ["psych"]}, {"roles": ["coach"]}), ({"active": False}, {"active": True})):
        code = coach.own_code()
        doctor.on_team("PATCH", f"/members/{uid}", change, 204)
        assert phone.fails("POST", "/session", {"code": code}, 404) == "unknown_code", change
        doctor.on_team("PATCH", f"/members/{uid}", back, 204)


# ---------- границы ----------
def test_app_and_cabinet_are_separate(app: Any, doctor: Browser, team: Team) -> None:
    phone = Phone(app)
    phone.sign_in(doctor.own_code())
    key = phone.http.headers["Authorization"]

    b = Browser(app)
    b.http.headers["Authorization"] = key
    assert b.call("GET", "/session")["user"] is None  # ключ телефона не открывает кабинет ни в заголовке…
    b.http.cookies.set("__Host-asp_session", key.removeprefix("Bearer "), domain="sport.test")
    assert b.call("GET", "/session")["user"] is None  # …ни вместо cookie
    assert b.fails("GET", f"/teams/{team.id}/members", status=401) == "signed_out"

    cookie = doctor.http.cookies["__Host-asp_session"]
    doctor.http.headers["Authorization"] = f"Bearer {cookie}"
    assert doctor.fails("GET", "/app/session", status=401) == "signed_out"  # и наоборот
    del doctor.http.headers["Authorization"]
    assert doctor.fails("GET", "/app/session", status=401) == "signed_out"


def test_athlete_and_staff_have_different_addresses(app: Any, doctor: Browser, team: Team) -> None:
    athlete_phone, staff_phone = Phone(app), Phone(app)
    athlete_phone.sign_in(doctor.code_for())
    staff_phone.sign_in(doctor.own_code())
    assert athlete_phone.fails("GET", f"/teams/{team.id}/state", status=403) == "forbidden"
    assert athlete_phone.fails("PUT", f"/teams/{team.id}/clearances/p1/{today()}", {"status": "ok"}, 403) == "forbidden"
    checkin = {"day": today(), "sent": 1, "answers": {"mood": 5}}
    consents = {"personal": True, "health": True, "adult": True}
    for method, path, body in (("GET", "/state", None), ("PUT", "/consents", consents), ("POST", "/checkins", checkin),
                               ("POST", "/band", {"days": {today(): {"day": {"steps": 1}}}})):
        assert staff_phone.fails(method, path, body, 403) == "forbidden", path


def test_every_app_address_needs_a_key(app: Any) -> None:
    guest = Phone(app)
    paths = {p.removeprefix("/api/v1/app"): list(m) for p, m in app.openapi()["paths"].items() if "/app/" in p}
    assert len(paths) >= 7
    for path, methods in paths.items():
        for method in methods:
            if (method, path) != ("post", "/session"):
                url = path.format(team_id="AAAAAAAAAAAA", athlete="p1", day=today())
                body = {"status": "ok"} if "clearances" in path else None
                assert guest.fails(method.upper(), url, body, 401) == "signed_out", path


def test_browser_preview_of_the_app(app: Any, doctor: Browser) -> None:
    """Разработчик смотрит приложение на localhost: браузер должен пропустить запросы, но без cookie."""
    phone = Phone(app)
    ask = {"Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type"}
    for origin, allowed in (("http://localhost:8081", True), ("http://127.0.0.1:19006", True),
                            ("https://localhost:8081", False), ("http://localhost.evil.test", False),
                            ("https://evil.test", False)):
        r = phone.http.options("/api/v1/app/consents", headers={"Origin": origin, **ask})
        assert (r.headers.get("access-control-allow-origin") == origin) is allowed, origin
        assert "access-control-allow-credentials" not in r.headers
    r = phone.http.post("/api/v1/app/session", json={"code": doctor.code_for()}, headers={"Origin": "http://localhost:8081"})
    assert r.status_code == 201
    assert r.headers["access-control-allow-origin"] == "http://localhost:8081"
    r = phone.http.get("/api/v1/app/session", headers={"Origin": "http://localhost:8081"})  # и в ошибках тоже
    assert (r.status_code, r.headers["access-control-allow-origin"]) == (401, "http://localhost:8081")
    r = phone.http.get("/api/v1/session", headers={"Origin": "http://localhost:8081"})  # кабинет — только своему сайту
    assert r.status_code == 200 and "access-control-allow-origin" not in r.headers
