"""Чек-ины: телефон шифрует ответ кодом сайта (asp-crypto.js), сервер принимает."""
from __future__ import annotations

import time
from typing import Any

import pytest

from .conftest import Browser, Team, athlete, node, patch, today

NAME = "Ахметов Данияр"
ANSWERS = {"readiness": 8, "fatigue": 2, "soreness": 1, "sleepq": 4, "stress": 5, "mood": 4, "sleeph": 7.5,
           "rpe": 7, "dur": 90, "note": "Всё хорошо 👍"}


@pytest.fixture
def doctor(team: Team) -> Browser:
    b = team.join("all", ["doctor", "psych", "coach", "admin"])
    b.send(athlete("p1", NAME), athlete("p2", "Ким Артём"))
    return b


def links(b: Browser, *ids: str) -> list[str]:
    return [x["hash"] for x in b.on_team("POST", "/invites", {"athletes": list(ids or ["p1"])})]


def seal(link: str, *replies: dict[str, Any]) -> list[dict[str, Any]]:
    return node("checkin.js", [{"hash": link, "reply": r} for r in replies])


def reply(day: str | None = None, ts: int | None = None, **answers: Any) -> dict[str, Any]:
    return {"d": day or today(), "ts": ts or int(time.time() * 1000), "r": answers or ANSWERS}


def test_checkin_arrives_in_the_cabinet(doctor: Browser, guest: Browser) -> None:
    sealed = seal(links(doctor)[0], reply(ts=1_800_000_000_000 - 10**11))[0]
    assert sealed["name"] == NAME  # телефон поздоровается по имени
    before = doctor.state()
    assert guest.call("POST", "/checkins", sealed["body"], 201) == {"status": "accepted"}
    news = doctor.state(before["rev"], before["view"])["records"]["p1"]
    assert news[today()] == {
        "readiness": 8, "fatigue": 4, "soreness": 5, "sleep_quality": 4, "stress": 1, "mood": 4, "sleep_hours": 7.5,
        "note": "Всё хорошо 👍", "src": "athlete", "ci_ts": 1_800_000_000_000 - 10**11}
    assert news[today(1)] == {"srpe": 630, "rpe": 7, "sessions": 1, "src": "athlete"}
    assert doctor.audit()[0]["text"].startswith(f"Получен чек-ин: {NAME}")
    # повторная отправка безопасна
    assert guest.call("POST", "/checkins", sealed["body"], 200) == {"status": "duplicate"}
    assert doctor.state()["rev"] == before["rev"] + 1


def test_correction_updates_and_stale_reply_does_not(doctor: Browser, guest: Browser) -> None:
    now = int(time.time() * 1000)
    first, fixed, rest = seal(links(doctor)[0], reply(ts=now - 2000, readiness=3, mood=2),
                              reply(ts=now, readiness=6), reply(today(1), now, readiness=5, rpe=0, dur=0))
    guest.call("POST", "/checkins", fixed["body"], 201)
    guest.call("POST", "/checkins", first["body"], 200)  # старый ответ дошёл позже нового
    assert doctor.day("p1", today())["readiness"] == 6
    doctor.send(patch("p1", today(2), srpe=300, sessions=2, hi=50))
    guest.call("POST", "/checkins", rest["body"], 201)  # «вчера был отдых»
    assert doctor.day("p1", today(2)) == {"srpe": 0, "rpe": 0, "sessions": 0, "hi": 50, "src": "athlete"}


def test_forged_and_misdirected_replies(app: Any, doctor: Browser, guest: Browser) -> None:
    first, second = links(doctor, "p1", "p2")
    mine = seal(first, reply(readiness=9))[0]["body"]
    assert guest.fails("POST", "/checkins", {**mine, "athlete": "p2"}, 400) == "bad_checkin"
    assert guest.fails("POST", "/checkins", {**mine, "blob": "A" * 60}, 400) == "bad_checkin"
    assert guest.fails("POST", "/checkins", {**mine, "blob": "A" * 39}, 422) == "invalid"
    assert guest.fails("POST", "/checkins", {**mine, "athlete": "p9"}, 404) == "unknown_link"
    assert guest.fails("POST", "/checkins", {**mine, "team": "AAAAAAAA"}, 404) == "unknown_link"
    inner = seal(second, {**reply(readiness=9), "a": "p1"})[0]["body"]
    assert guest.fails("POST", "/checkins", inner, 400) == "bad_checkin"
    for answers in ({"readiness": 11}, {"readiness": 5, "mood": 9}, {"mood": 3}, {"readiness": 5, "admin": True}):
        assert guest.fails("POST", "/checkins", seal(first, reply(**answers))[0]["body"], 400) == "bad_checkin"
    for day, ts in ((today(61), None), (today(-3), None), (today(), int(time.time() * 1000) + 3 * 86_400_000)):
        assert guest.fails("POST", "/checkins", seal(first, reply(day, ts, readiness=5))[0]["body"], 422) == "bad_day"
    assert doctor.state()["records"] == {}


def test_new_team_key_revokes_links(doctor: Browser, guest: Browser) -> None:
    old = seal(links(doctor)[0], reply())[0]["body"]
    issued = doctor.state()["team"]["linkKeyAt"]
    doctor.on_team("POST", "/link-key", status=204)
    assert doctor.state()["team"]["linkKeyAt"] > issued
    assert guest.fails("POST", "/checkins", old, 404) == "unknown_link"
    guest.call("POST", "/checkins", seal(links(doctor)[0], reply())[0]["body"], 201)


def test_removed_athlete_link_stops_working(doctor: Browser, guest: Browser) -> None:
    body = seal(links(doctor)[0], reply())[0]["body"]
    doctor.send({"op": "athlete.delete", "id": "p1"})
    assert guest.fails("POST", "/checkins", body, 404) == "unknown_link"


def test_flood_from_one_link_is_limited(doctor: Browser, guest: Browser) -> None:
    now = int(time.time() * 1000)
    link, other = links(doctor, "p1", "p2")
    bodies = [x["body"] for x in seal(link, *(reply(ts=now + i, readiness=5) for i in range(31)))]
    for body in bodies[:30]:
        guest.call("POST", "/checkins", body, 201)
    assert guest.fails("POST", "/checkins", bodies[30], 429) == "too_many"
    guest.call("POST", "/checkins", seal(other, reply())[0]["body"], 201)  # остальных это не задевает


def test_invites_never_reveal_the_team_key(doctor: Browser) -> None:
    """Из ссылки одного спортсмена нельзя получить ссылку другого: общий ключ сервер не отдаёт."""
    keys = {h.split(".")[3] for h in links(doctor, "p1", "p2")}
    assert len(keys) == 2
    assert "key" not in str(doctor.state()["team"]).replace("linkKeyAt", "")
    assert doctor.audit()[0]["text"] == "Выданы ссылки на чек-ин: 2 спортсмена"
