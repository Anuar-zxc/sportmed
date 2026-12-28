"""Приложение: согласия, чек-ины, браслет, свои данные спортсмена и решение на день."""
from __future__ import annotations

import json
import time
from typing import Any

import pytest
from sqlalchemy import Engine, text

from .conftest import Browser, Phone, Team, athlete, node, patch, today

NOW = int(time.time() * 1000)
ANSWERS = {"readiness": 7, "sleep_quality": 4, "fatigue": 3, "soreness": 2, "stress": 4, "mood": 5,
           "sleep_hours": 7.5, "note": "Тянет голень"}
ECG = {"hr": 73, "rmssd": 82, "sdnn": 73, "qt": 372, "qrs": 64, "assessment": {
    "rhythm": [{"code": 13, "level": 1}], "stress": 40, "fatigue": 30, "heartRisk": 12, "myocarditis": 15, "chd": 9,
    "atherosclerosis": 7}}


def checkin(day: str = "", sent: int = NOW, training: dict[str, Any] | None = None, **answers: Any) -> dict[str, Any]:
    out = {"day": day or today(), "sent": sent, "answers": answers or ANSWERS}
    return {**out, "training": training} if training else out


@pytest.fixture
def doctor(team: Team) -> Browser:
    b = team.join("doctor", ["doctor", "admin"])
    b.send(athlete(), athlete("p2", "Сериков Алихан"))
    return b


@pytest.fixture
def phone(app: Any, doctor: Browser) -> Phone:
    p = Phone(app)
    p.sign_in(doctor.code_for())
    return p


# ---------- согласия ----------
def test_nothing_is_accepted_without_consent(phone: Phone, doctor: Browser) -> None:
    band = {"days": {today(): {"day": {"steps": 4800}}}}
    for path, body in (("/checkins", checkin()), ("/band", band)):
        assert phone.fails("POST", path, body, 403) == "consent_required"
    phone.call("GET", "/state")  # своё видно всегда
    assert phone.agree() == {"personal": True, "health": True, "adult": True}
    phone.call("POST", "/checkins", checkin(), 201)
    phone.call("POST", "/band", band)

    state = doctor.state()
    assert state["consents"]["p1"] == {"personal": True, "health": True, "adult": True}
    assert set(state["ownConsents"]) == {"p1"}
    assert abs(state["ownConsents"]["p1"]["health"] - time.time() * 1000) < 60_000
    texts = [e["text"] for e in doctor.audit()]
    assert "Согласие «Данные о здоровье» — Ахметов Данияр: дано (редакция 1.4)" in texts
    rev, events = doctor.state()["rev"], len(texts)
    phone.agree()  # повтор ничего не меняет
    phone.call("PUT", "/consents", {"personal": True, "health": True, "adult": True})
    assert (doctor.state()["rev"], len(doctor.audit())) == (rev, events)

    phone.call("PUT", "/consents", {"personal": False, "health": False, "adult": True})
    assert phone.fails("POST", "/checkins", checkin(sent=NOW + 1), 403) == "consent_required"
    assert {e["text"] for e in doctor.audit()[:len(doctor.audit()) - events]} == {
        f"Согласие «{title}» — Ахметов Данияр: отозвано" for title in ("Персональные данные", "Данные о здоровье")}
    assert doctor.state()["consents"]["p1"]["health"] is False
    assert doctor.day("p1", today())["readiness"] == 7  # уже сохранённое удаляет команда


def test_minor_needs_a_parent(phone: Phone, doctor: Browser) -> None:
    assert phone.agree(adult=False) == {"personal": True, "health": False, "adult": False}
    refusal = phone.call("POST", "/checkins", checkin(), 403)["error"]
    assert refusal["code"] == "consent_required"
    assert "родител" in refusal["message"]
    assert doctor.state()["consents"]["p1"]["adult"] is False

    doctor.send({"op": "consent.set", "athlete": "p1", "kind": "health", "given": True})  # подпись родителя получена
    assert phone.agree(adult=False)["health"] is True
    phone.call("POST", "/checkins", checkin(), 201)
    assert "health" not in doctor.state()["ownConsents"]["p1"]

    assert phone.agree(adult=False, health=False)["health"] is False
    assert phone.agree(adult=False)["health"] is False  # отозвал — вернуть может снова только администратор
    assert phone.agree(adult=True)["health"] is True
    assert phone.agree(adult=False)["health"] is False  # согласие, данное «взрослым», ребёнку не засчитывается


def test_admin_cannot_answer_for_the_athlete(doctor: Browser) -> None:
    for kind in ("personal", "adult"):
        assert doctor.refused({"op": "consent.set", "athlete": "p1", "kind": kind, "given": True}) == ["invalid"]


# ---------- чек-ин ----------
def test_checkin_is_stored_as_is(phone: Phone, doctor: Browser, team: Team) -> None:
    psych = team.join("psych")
    phone.agree()
    assert phone.call("POST", "/checkins", checkin(training={"minutes": 90, "rpe": 7}), 201) == {"status": "accepted"}
    saved = psych.day("p1", today())
    assert saved == {**ANSWERS, "src": "athlete", "ci_ts": NOW}
    assert doctor.day("p1", today(1)) == {"srpe": 630, "rpe": 7, "sessions": 1, "src": "athlete"}
    event = doctor.audit()[0]
    assert (event["text"][:29], event["role"]) == ("Получен чек-ин: Ахметов Данияр"[:29], "Приложение · iPhone 15")

    assert phone.call("POST", "/checkins", checkin(), 200) == {"status": "duplicate"}
    assert phone.call("POST", "/checkins", checkin(sent=NOW - 1, mood=1), 200) == {"status": "duplicate"}
    phone.call("POST", "/checkins", checkin(sent=NOW + 1, mood=2), 201)  # поправил один ответ — остальные на месте
    assert psych.day("p1", today()) == {**saved, "mood": 2, "ci_ts": NOW + 1}


def test_app_and_link_store_the_same(phone: Phone, doctor: Browser, team: Team) -> None:
    """В приложении 5 — хорошо, на странице /checkin усталость, боль и стресс — наоборот."""
    phone.agree()
    phone.call("POST", "/checkins", checkin(training={"minutes": 45, "rpe": 6.5}), 201)
    link = doctor.on_team("POST", "/invites", {"athletes": ["p2"]})[0]["hash"]
    web = {"readiness": 7, "sleepq": 4, "fatigue": 3, "soreness": 4, "stress": 2, "mood": 5, "sleeph": 7.5,
           "note": "Тянет голень", "dur": 45, "rpe": 6.5}
    sent = node("checkin.js", [{"hash": link, "reply": {"d": today(), "ts": NOW, "r": web}}])[0]
    doctor.call("POST", "/checkins", sent["body"], 201)
    records = team.join("psych").state()["records"]
    assert records["p1"][today()] == records["p2"][today()]
    mine = doctor.state()["records"]
    assert mine["p1"] == mine["p2"]


def test_checkin_without_readiness(phone: Phone, doctor: Browser, team: Team) -> None:
    """В приложении этого вопроса пока нет: ответ принимаем, для прогноза он не годится."""
    phone.agree()
    phone.call("POST", "/checkins", checkin(sleep_quality=4, fatigue=3), 201)
    assert team.join("admin").day("p1", today()) == {"ci": True}
    assert doctor.state()["derived"]["p1"][today()] == {"status": "ok", "mental": 80}
    phone.call("POST", "/checkins", checkin(sent=NOW + 1, readiness=8), 201)
    assert "fc" in doctor.state()["derived"]["p1"][today()]


@pytest.mark.parametrize("body", [
    checkin(note="только заметка"), checkin(fatigue=0), checkin(mood=6), checkin(readiness=11), checkin(mood=True),
    checkin(motivation=4), checkin(mood=4, sleep_hours=17), checkin(training={"minutes": 601, "rpe": 5}),
    checkin(training={"minutes": 60}), checkin(sent=10**18), {**checkin(), "athlete": "p2"},
    {**checkin(), "day": "28.12.2026"},
])
def test_bad_checkins_are_refused(phone: Phone, body: dict[str, Any]) -> None:
    phone.agree()
    assert phone.fails("POST", "/checkins", body, 422) == "invalid"


def test_checkin_window_and_daily_limit(phone: Phone, doctor: Browser) -> None:
    phone.agree()
    for day in (today(61), today(-2)):
        assert phone.fails("POST", "/checkins", checkin(day), 422) == "bad_day"
    assert phone.fails("POST", "/checkins", checkin(sent=NOW + 2 * 86_400_000), 422) == "bad_day"
    phone.call("POST", "/checkins", checkin(today(60)), 201)
    for i in range(29):
        phone.call("POST", "/checkins", checkin(sent=NOW + i), 201)
    assert phone.fails("POST", "/checkins", checkin(sent=NOW + 100), 429) == "too_many"
    assert phone.call("POST", "/checkins", checkin(sent=NOW + 28), 200) == {"status": "duplicate"}
    assert doctor.day("p1", today())["ci_ts"] == NOW + 28


# ---------- браслет ----------
def test_band_parts_complement_each_other(phone: Phone, doctor: Browser, team: Team) -> None:
    phone.agree()
    night = {"steps": 4800, "wornHours": 22.5, "restingHr": 57, "nightSpo2": 97, "nightTemp": 36.2, "readAt": NOW}
    morning = {"day": {"steps": 900, "readAt": NOW}, "device": "E500 1.2"}
    history = {"days": {today(1): {"day": night}, today(): morning}}
    assert phone.call("POST", "/band", history) == {"changed": 2}
    assert phone.call("POST", "/band", history) == {"changed": 0}
    ecg = {"ecg": ECG, "hrv": 82, "ts": NOW, "battery": 75}
    phone.call("POST", "/band", {"days": {today(): ecg}})
    assert doctor.day("p1", today())["band"] == {**morning, **ecg}
    assert [e["text"] for e in doctor.audit()].count("Получены данные браслета: Ахметов Данияр") == 1

    for who in (team.join("coach"), team.join("psych")):  # оценки риска болезней — только врачу
        assessment = who.day("p1", today())["band"]["ecg"]["assessment"]
        assert set(assessment) == {"rhythm", "stress", "fatigue"}


def test_late_band_data_does_not_replace_newer(phone: Phone, doctor: Browser) -> None:
    """Накопленное без сети приходит в любом порядке."""
    phone.agree()
    phone.call("POST", "/band", {"days": {today(): {"hr": 60, "ts": NOW, "day": {"steps": 9000, "readAt": NOW}}}})
    late = {"hr": 99, "spo2": 96, "ts": NOW - 5000, "day": {"steps": 100, "readAt": NOW - 5000}}
    phone.call("POST", "/band", {"days": {today(): late}})
    assert doctor.day("p1", today())["band"] == {
        "hr": 60, "spo2": 96, "ts": NOW, "day": {"steps": 9000, "readAt": NOW}}


@pytest.mark.parametrize("days", [
    {}, {"2026-13-01": {"hr": 60, "ts": NOW}}, {today(): {"hr": 60}}, {today(): {"ecg": ECG}},
    {today(): {"hr": -1, "ts": 1}}, {today(): {"day": {"sleep": 7}}}, {today(-5): {"day": {"steps": 1}}},
    {today(i): {"battery": 1} for i in range(32)},
])
def test_bad_band_data_is_refused(phone: Phone, days: dict[str, Any]) -> None:
    phone.agree()
    assert phone.fails("POST", "/band", {"days": days}, 422) in ("invalid", "bad_day")


# ---------- свои данные ----------
def test_athlete_sees_only_own_data(phone: Phone, doctor: Browser, team: Team) -> None:
    psych = team.join("psych")
    psych.send(patch("p1", today(), stress=1, mood=2, readiness=6, note="секрет"), patch("p2", today(), readiness=3))
    doctor.send(patch("p1", today(), srpe=300, band={"ecg": ECG, "ts": NOW}),
                {"op": "decision.set", "id": "load-p1", "status": "accepted"})
    state = phone.call("GET", "/state")
    assert [a["id"] for a in state["athletes"]] == ["p1"]
    mine = state["records"]["p1"][today()]
    assert (mine["readiness"], mine["srpe"]) == (6, 300)
    # Ввести код вместо спортсмена может тот, кто его выдал: скрытое от врача и тренера сюда не попадает
    assert not mine.keys() & {"stress", "mood", "note"}
    assert set(mine["band"]["ecg"]["assessment"]) == {"rhythm", "stress", "fatigue"}
    assert state["hidden"] == ["mood", "note", "stress"]
    forecast = state["derived"]["p1"][today()]
    assert set(forecast) == {"fc"}
    assert forecast["fc"]["g"][3] is None
    assert forecast["fc"]["v"] == round(forecast["fc"]["v"], 1)
    assert state["decisions"] == {}
    assert "consents" not in state
    text_ = json.dumps(state, ensure_ascii=False)
    for foreign in ("p2", "Сериков", "секрет", "heartRisk", "Doctor"):
        assert foreign not in text_


def test_state_is_incremental(phone: Phone, doctor: Browser) -> None:
    first = phone.call("GET", "/state")
    assert (first["full"], first["view"]) == (True, "athlete")
    since = f"/state?view=athlete&since={first['rev']}"
    phone.call("GET", since, status=204)
    doctor.send(patch("p2", today(), readiness=3))  # чужое изменение номер двигает, но данных не приносит
    second = phone.call("GET", since)
    assert (second["full"], second["records"], second["derived"]) == (False, {}, {})
    doctor.send(patch("p1", today(), readiness=5))
    assert phone.call("GET", since)["records"] == {"p1": {today(): {"readiness": 5}}}


def test_staff_phone_gets_what_the_cabinet_gets(app: Any, team: Team, doctor: Browser) -> None:
    coach = team.join("coach")
    doctor.send(patch("p1", today(), readiness=6, note="секрет", mood=2, srpe=300))
    phone = Phone(app)
    phone.sign_in(coach.own_code())
    path = f"/teams/{team.id}/state"
    state = phone.call("GET", path)
    assert state == coach.state()
    phone.call("GET", f"{path}?since={state['rev']}&view=coach", status=204)
    phone.sign_in(doctor.own_code())
    assert not phone.call("GET", path).keys() & {"consents", "ownConsents"}  # врач и администратор в одном лице


# ---------- решение на день ----------
def test_clearance_reaches_the_athlete(app: Any, phone: Phone, team: Team, doctor: Browser, owner: Engine) -> None:
    coach, psych, admin = team.join("coach"), team.join("psych"), team.join("admin")
    boss = Phone(app)
    boss.sign_in(coach.own_code())
    url = f"/teams/{team.id}/clearances/p1/{today()}"
    boss.call("PUT", url, {"status": "light", "comment": "  Заменить бег на велосипед "}, 204)
    shown = phone.call("GET", "/state")["clearances"]["p1"][today()]
    assert abs(shown.pop("ts") - time.time() * 1000) < 60_000
    assert shown == {"status": "light", "comment": "Заменить бег на велосипед", "by": "Coach (главный тренер)",
                     "byDoctor": False}
    assert coach.state()["clearances"] == phone.call("GET", "/state")["clearances"]
    assert "clearances" not in psych.state()
    assert "clearances" not in admin.state()
    day = ".".join(reversed(today().split("-")))
    assert doctor.audit()[0]["text"] == f"Решение на {day}: Ахметов Данияр — снизить нагрузку"  # без комментария
    with owner.connect() as conn:
        raw = conn.scalar(text("SELECT comment FROM clearances ORDER BY rev DESC LIMIT 1"))
    assert "велосипед".encode() not in raw

    events, rev = len(doctor.audit()), coach.state()["rev"]
    boss.call("PUT", url, {"status": "light", "comment": "Заменить бег на велосипед"}, 204)  # повтор
    assert (len(doctor.audit()), coach.state()["rev"]) == (events, rev)

    since = coach.state()["rev"]
    boss.call("PUT", url, {"status": None}, 204)
    assert coach.state(since, "coach")["clearances"] == {"p1": {today(): None}}
    assert phone.call("GET", "/state")["clearances"] == {}
    assert doctor.audit()[0]["text"] == f"Решение на {day}: Ахметов Данияр — решение отменено"


def test_doctor_has_the_last_word(app: Any, team: Team, doctor: Browser) -> None:
    coach = team.join("coach")

    def decide(status: str | None, day: str = "") -> dict[str, Any]:
        return {"op": "clearance.set", "athlete": "p1", "day": day or today(), "status": status}

    coach.send(decide("ok"))
    doctor.send(decide("doctor"))
    assert coach.refused(decide("ok")) == ["doctor_decided"]
    assert coach.refused(decide(None)) == ["doctor_decided"]
    boss = Phone(app)
    boss.sign_in(coach.own_code())
    url = f"/teams/{team.id}/clearances/p1/"
    assert boss.fails("PUT", url + today(), {"status": "ok"}, 409) == "doctor_decided"
    assert coach.state()["clearances"]["p1"][today()]["status"] == "doctor"
    doctor.send(decide(None))
    coach.send(decide("rest"))

    coach.send(decide("light", today(-1)))
    for day in (today(2), today(-3)):
        assert coach.refused(decide("ok", day)) == ["bad_day"]
        assert boss.fails("PUT", url + day, {"status": "ok"}, 422) == "bad_day"
    assert boss.fails("PUT", url + today(), {"status": "injured"}, 422) == "invalid"
    assert boss.fails("PUT", url + today(), {"status": "ok", "comment": "я" * 301}, 422) == "invalid"
    assert boss.fails("PUT", f"/teams/{team.id}/clearances/p9/{today()}", {"status": "ok"}, 404) == "no_athlete"
    assert team.join("psych").refused(decide("ok")) == ["forbidden"]
    assert team.join("admin").refused(decide("ok")) == ["forbidden"]
