"""Данные команды: кто что видит, правки по полям, синхронизация, журнал, шифрование."""
from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest
from sqlalchemy import Engine, text

from .conftest import Browser, Team, athlete, patch, today

SECRET = "потянул заднюю поверхность бедра"
ECG = {"hr": 58, "rmssd": 61, "assessment": {"stress": 30, "heartRisk": 12, "chd": 9}}
DAY = {"readiness": 7, "fatigue": 4, "soreness": 3, "sleep_quality": 4, "stress": 2, "mood": 3, "sleep_hours": 7.5,
       "srpe": 420, "hi": 60, "sessions": 1, "strength": 0, "rpe": 6, "note": SECRET,
       "band": {"day": {"restingHr": 48, "steps": 9000}, "ecg": ECG, "hr": 61}}


@pytest.fixture
def staff(team: Team) -> dict[str, Browser]:
    people = {who: team.join(who) for who in ("doctor", "coach", "psych", "admin")}
    everything = team.join("all", ["doctor", "psych", "coach", "admin"])
    everything.send(athlete(), athlete("p2", "Ким Артём"), patch("p1", today(), **DAY))
    return {**people, "all": everything}


# ---------- кто что видит ----------
def test_each_role_sees_only_its_part(staff: dict[str, Browser]) -> None:
    def seen(who: str) -> dict[str, Any]:
        return staff[who].day("p1", today())

    assert seen("all") == DAY
    assert DAY.keys() - seen("doctor").keys() == {"mood", "stress"}
    assert seen("doctor")["band"]["ecg"] == ECG
    assert DAY.keys() - seen("coach").keys() == {"mood", "stress", "note"}
    assert DAY.keys() - seen("psych").keys() == {"srpe", "hi", "sessions", "strength", "rpe"}
    for who in ("coach", "psych"):  # индексы риска заболеваний — только врачу
        assert seen(who)["band"]["ecg"]["assessment"] == {"stress": 30}
    assert seen("admin") == {"ci": True}
    assert staff["coach"].state()["hidden"] == ["mood", "note", "stress"]


def test_role_limits_hold_in_every_answer(staff: dict[str, Browser]) -> None:
    """Скрытые значения не проскакивают ни в одном ответе — даже в ответе на собственную правку."""
    for who in ("coach", "admin"):
        b = staff[who]
        answers = [b.state(), b.state(1, who)]
        if who == "coach":
            answers.append(b.on_team("POST", "/changes", {"ops": [patch("p1", today(), srpe=430)], "since": 1}))
        for body in answers:
            body.get("state", body).pop("hidden")  # список скрытых полей: названия, не значения
            raw = json.dumps(body, ensure_ascii=False)
            for hidden in (SECRET, '"mood"', '"stress": 2', "heartRisk"):
                assert hidden not in raw
    assert "consents" not in staff["doctor"].state()
    assert "derived" not in staff["admin"].state()


def test_coach_gets_status_only_with_consent(staff: dict[str, Browser]) -> None:
    iso = today()
    assert staff["doctor"].state()["derived"]["p1"][iso]["status"] == "attention"  # стресс 2 из 5
    before = staff["coach"].state()
    assert before["derived"]["p1"][iso].keys() == {"fc"}
    staff["admin"].send({"op": "consent.set", "athlete": "p1", "kind": "coach", "given": True})
    after = staff["coach"].state(before["rev"], before["view"])  # согласие доходит само, без перезагрузки
    assert after["derived"]["p1"][iso].keys() == {"fc", "status", "mental"}
    staff["admin"].send({"op": "consent.set", "athlete": "p1", "kind": "coach", "given": False})
    assert staff["coach"].state()["derived"]["p1"][iso].keys() == {"fc"}


def test_forecast_gives_no_clue_to_hidden_answers(staff: dict[str, Browser]) -> None:
    """Вклад стресса и настроения в прогноз видит только психолог, вклад нагрузки — врач и тренер."""
    def forecast(who: str) -> dict[str, Any]:
        return staff[who].state()["derived"]["p1"][today()]["fc"]

    full = forecast("all")
    assert all(full["g"])
    for who, hidden in (("doctor", 3), ("coach", 3), ("psych", 4)):
        assert forecast(who) == {  # остальное — с точностью экрана: по точным числам ответ можно вычислить
            **{k: round(full[k], 1) for k in ("v", "lo", "hi")}, "p": round(full["p"], 2),
            "g": [None if i == hidden else round(g, 1) for i, g in enumerate(full["g"])]}


# ---------- правки ----------
def test_two_people_edit_one_day(staff: dict[str, Browser]) -> None:
    """Правят разные поля одной записи — сохраняется и то и другое."""
    staff["coach"].send(patch("p1", today(), srpe=500))
    staff["psych"].send(patch("p1", today(), mood=5))
    staff["doctor"].send(patch("p1", today(), note=None))
    now = staff["all"].day("p1", today())
    assert (now["srpe"], now["mood"], now["readiness"]) == (500, 5, 7)
    assert "note" not in now


def test_band_is_merged_by_parts(staff: dict[str, Browser]) -> None:
    staff["doctor"].send(patch("p1", today(), band={"hr": 64, "ecg": None}))
    assert staff["all"].day("p1", today())["band"] == {"day": DAY["band"]["day"], "hr": 64}
    staff["doctor"].send(patch("p1", today(), band=None))
    assert "band" not in staff["all"].day("p1", today())


def test_hidden_fields_survive_a_move_and_an_edit(staff: dict[str, Browser]) -> None:
    """Врач не видит настроение и стресс, но перенос записи на другую дату их не теряет."""
    staff["doctor"].send({"op": "record.move", "athlete": "p1", "day": today(), "to": today(3)},
                         patch("p1", today(3), readiness=8))
    assert staff["all"].day("p1", today()) is None
    assert staff["all"].day("p1", today(3)) == {**DAY, "readiness": 8}


def test_delete_record(staff: dict[str, Browser]) -> None:
    old = staff["psych"].state()
    staff["doctor"].send({"op": "record.delete", "athlete": "p1", "day": today()})
    assert staff["psych"].state(old["rev"], old["view"])["records"] == {"p1": {today(): None}}
    assert staff["psych"].state()["records"] == {}
    # запись только со служебными отметками — тоже пустая
    staff["doctor"].send(patch("p1", today(), readiness=5), patch("p1", today(), readiness=None, edited=1))
    assert staff["doctor"].state()["records"] == {}


@pytest.mark.parametrize("fields", [
    {"readiness": 11}, {"readiness": -1}, {"readiness": True}, {"readiness": "7"}, {"sleep_hours": 17},
    {"mood": 0}, {"weight": 80}, {"note": "я" * 301}, {"band": {"day": {"unknown": 1}}}, {"band": 5},
    {"band": {"ecg": {"assessment": {"rhythm": {"code": 1, "level": 9}}}}}, {"src": "hacker"},
])
def test_bad_values_are_refused(staff: dict[str, Browser], fields: dict[str, Any]) -> None:
    assert staff["all"].refused(patch("p1", today(), **fields), patch("p2", today(), readiness=6)) == ["invalid"]
    assert staff["all"].day("p1", today()) == DAY
    assert staff["all"].day("p2", today()) == {"readiness": 6}  # остальные правки той же отправки сохранены


def test_refusals(staff: dict[str, Browser]) -> None:
    doctor = staff["doctor"]
    assert doctor.refused(patch("p1", today(), ci_ts=1)) == ["forbidden"]  # «ответил сам спортсмен» не подделать
    assert doctor.refused(patch("p1", today(), src="athlete")) == ["forbidden"]
    assert doctor.refused(patch("p1", today(-5), readiness=5)) == ["bad_day"]
    assert doctor.refused(patch("p1", "1999-12-31", readiness=5)) == ["bad_day"]
    assert doctor.refused(patch("p9", today(), readiness=5)) == ["no_athlete"]
    assert doctor.refused({"op": "consent.set", "athlete": "p1", "kind": "coach", "given": True}) == ["forbidden"]
    assert doctor.refused({"op": "drop.table"}, 5, None, {"op": "athlete.put", "id": "a b", "name": "x"}) == [
        "invalid"] * 4
    admin = staff["admin"]
    assert admin.refused(patch("p1", today(), readiness=5)) == ["forbidden"]
    assert admin.refused({"op": "record.delete", "athlete": "p1", "day": today()}) == ["forbidden"]
    for who in ("coach", "psych"):
        assert staff[who].refused({"op": "athlete.delete", "id": "p1"}) == ["forbidden"]


def test_athlete_edit_and_delete(staff: dict[str, Browser]) -> None:
    staff["coach"].send(athlete("p1", "Ахметов Данияр Б.", num=None))
    assert staff["doctor"].state()["athletes"][0] == {"id": "p1", "name": "Ахметов Данияр Б.", "pos": "mf", "num": None}
    remove = {"op": "athlete.delete", "id": "p1"}
    state = staff["doctor"].send(remove, remove)  # повтор после обрыва связи — не ошибка
    assert [a["id"] for a in state["athletes"]] == ["p2"]
    assert state["records"] == {}
    texts = [e["text"] for e in staff["admin"].audit()]
    assert "Спортсмен удалён из состава вместе с записями (1 день)" in texts
    assert "Изменён профиль спортсмена: спортсмен удалён" in texts  # имя из журнала ушло вместе со спортсменом
    assert not any("Ахметов" in t for t in texts)


def test_team_size_limit(team: Team) -> None:
    doctor = team.join("doctor")
    doctor.send(*(athlete(f"p{i}", f"Спортсмен {i}") for i in range(60)))
    assert doctor.refused(athlete("p60", "Лишний")) == ["team_full"]
    body = {"athletes": [{"id": "p61", "name": "Лишний"}]}
    assert doctor.on_team("POST", "/import", body, 409)["error"]["code"] == "team_full"


# ---------- решения ----------
def test_decisions(staff: dict[str, Browser]) -> None:
    psych, coach, doctor = staff["psych"], staff["coach"], staff["doctor"]
    state = coach.send({"op": "decision.set", "id": "load-p1", "status": "accepted"},
                       {"op": "decision.set", "id": "team-food", "status": "declined"})
    assert state["decisions"]["load-p1"]["status"] == "accepted"
    assert state["decisions"]["load-p1"]["by"] == "Coach (главный тренер)"
    assert psych.state()["decisions"] == {}  # решения по нагрузке психолог не видит
    assert psych.refused({"op": "decision.set", "id": "load-p1", "status": None}) == ["forbidden"]
    assert coach.refused({"op": "decision.set", "id": "hrv-p1", "status": "accepted"}) == ["forbidden"]
    for bad in ("load", "team-food-p1", "нет-p1", "load-p9"):
        assert doctor.refused({"op": "decision.set", "id": bad, "status": "accepted"})[0] in ("invalid", "no_athlete")
    assert "load-p1" not in doctor.send({"op": "decision.set", "id": "load-p1", "status": None})["decisions"]


def test_same_decision_after_a_week_is_a_new_one(staff: dict[str, Browser], owner: Engine) -> None:
    """Решение действует неделю. Повтор той же правки ничего не меняет, а принятое заново обновляет дату."""
    accept = {"op": "decision.set", "id": "load-p1", "status": "accepted"}
    first = staff["coach"].send(accept)["decisions"]["load-p1"]
    assert staff["doctor"].send(accept)["decisions"]["load-p1"] == first
    with owner.begin() as db:
        db.execute(text("UPDATE decisions SET decided_at = decided_at - interval '8 days'"))
    again = staff["doctor"].send(accept)["decisions"]["load-p1"]
    assert again["by"] == "Doctor (спортивный врач)" and again["ts"] >= first["ts"]


# ---------- синхронизация ----------
def test_incremental_sync(staff: dict[str, Browser]) -> None:
    doctor, psych = staff["doctor"], staff["psych"]
    first = doctor.state()
    assert first["full"] is True
    doctor.state(first["rev"], first["view"], status=204)  # ничего нового
    psych.send(patch("p2", today(1), readiness=4))
    news = doctor.state(first["rev"], first["view"])
    assert news["full"] is False
    assert news["records"] == {"p2": {today(1): {"readiness": 4}}}
    assert news["derived"].keys() == {"p2"}
    assert news["rev"] == first["rev"] + 1
    # повтор той же правки ничего не меняет
    assert psych.send(patch("p2", today(1), readiness=4))["rev"] == news["rev"]
    # номер из другой базы (восстановили из копии) или другие права — полное состояние
    assert doctor.state(10_000, first["view"])["full"] is True
    assert doctor.state(first["rev"], "coach")["full"] is True


def test_answer_to_changes_contains_other_peoples_work(staff: dict[str, Browser]) -> None:
    doctor = staff["doctor"]
    first = doctor.state()
    staff["psych"].send(patch("p2", today(1), readiness=4))
    out = doctor.on_team("POST", "/changes", {"ops": [patch("p1", today(1), readiness=9)], "since": first["rev"],
                                              "view": first["view"]})
    assert out["state"]["records"] == {"p1": {today(1): {"readiness": 9}}, "p2": {today(1): {"readiness": 4}}}


def test_parallel_changes_are_not_lost(app: Any, team: Team) -> None:
    team.join("doctor").send(athlete())
    people = [team.join(f"d{i}", ["doctor"]) for i in range(6)]

    def work(n: int) -> list[int]:
        return [people[n].send(patch("p1", today(n * 5 + k), readiness=k + 1))["rev"] for k in range(5)]

    with ThreadPoolExecutor(6) as pool:
        revs = [r for part in pool.map(work, range(6)) for r in part]
    assert len(set(revs)) == 30  # у каждой отправки свой номер
    assert len(people[0].state()["records"]["p1"]) == 30


# ---------- перенос из браузера ----------
def test_import_only_adds(staff: dict[str, Browser]) -> None:
    body = {
        "athletes": [{"id": "p1", "name": "Другое имя"}, {"id": "p7", "name": "Новый Игрок", "pos": "gk", "num": 1}],
        "records": {
            "p1": {today(): {"readiness": 1}, today(1): {"readiness": 5, "band": {"day": {"steps": 100}}}},
            "p7": {today(2): {"readiness": 6, "src": "athlete", "ci_ts": 5}, today(3): {"readiness": 99}, "вчера": {}},
            "p8": {today(): {"readiness": 5}},
        },
        "consents": {"p7": {"coach": True, "unknown": True}},
    }
    result = staff["doctor"].on_team("POST", "/import", body)
    assert result == {"athletes": 1, "days": 2, "kept": 1, "skipped": 3}
    state = staff["all"].state()
    assert [a["name"] for a in state["athletes"]] == ["Ахметов Данияр", "Ким Артём", "Новый Игрок"]
    assert state["records"]["p1"][today()] == DAY  # что уже есть в базе, перенос не меняет
    assert state["records"]["p1"][today(1)]["band"] == {"day": {"steps": 100}}
    assert state["records"]["p7"] == {today(2): {"readiness": 6, "src": "athlete", "ci_ts": 5}}
    assert state["consents"] == {"p7": {"coach": True}}
    again = staff["doctor"].on_team("POST", "/import", body)
    assert again == {"athletes": 0, "days": 0, "kept": 3, "skipped": 3}
    assert staff["all"].state()["rev"] == state["rev"]
    assert staff["coach"].on_team("POST", "/import", body, 403)["error"]["code"] == "forbidden"


# ---------- журнал ----------
def test_audit_has_facts_but_no_values(staff: dict[str, Browser], team: Team, owner: Engine) -> None:
    staff["doctor"].on_team("POST", "/reports", {"type": "risk"}, 204, **{"X-ASP-Role": "doctor"})
    staff["coach"].send(patch("p1", today(), srpe=77.5), patch("p2", today(), srpe=77.5))
    items = staff["admin"].audit()
    assert items[0]["text"] == "Изменены записи: 2 спортсмена · 1 день (нагрузка)"
    assert (items[0]["by"], items[0]["role"]) == ("Coach", "Главный тренер")
    assert items[1]["text"] == "Выгрузка: Риски и прогнозы моделей"
    page = staff["admin"].on_team("GET", "/audit?limit=2")
    rest = staff["admin"].on_team("GET", f"/audit?limit=500&before={page['next']}")
    assert page["items"] + rest["items"] == items
    assert rest["next"] is None
    with owner.connect() as conn:
        raw = " ".join(str(r) for r in conn.execute(text("SELECT code, meta, actor_name FROM audit_events")))
    for secret in ("77.5", SECRET, "Ахметов", "Ким"):
        assert secret not in raw


def test_acting_role_in_audit(staff: dict[str, Browser]) -> None:
    b = staff["all"]
    b.on_team("POST", "/changes", {"ops": [patch("p1", today(), mood=4)]}, **{"X-ASP-Role": "psych"})
    assert b.audit()[0]["role"] == "Спортивный психолог"
    staff["coach"].on_team("POST", "/changes", {"ops": [patch("p1", today(), hi=4)]}, **{"X-ASP-Role": "doctor"})
    assert b.audit()[0]["role"] == "Главный тренер"  # чужую роль в журнал не записать


# ---------- хранение ----------
def test_database_holds_no_readable_health_data(staff: dict[str, Browser], team: Team, owner: Engine) -> None:
    with owner.connect() as conn:
        tables = conn.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).scalars().all()
        dump = "\n".join(str(r) for t in tables for r in conn.execute(text(f"SELECT * FROM {t}")))  # noqa: S608
    raw = dump.encode("utf-8", "ignore")
    for secret in ("Ахметов", "Данияр", SECRET, "readiness", "srpe", "heartRisk"):
        assert secret not in dump
        assert secret.encode().hex() not in dump
        assert secret.encode() not in raw


def test_records_cannot_be_swapped_in_the_database(app: Any, team: Team, owner: Engine) -> None:
    """Шифротекст привязан к своей строке: переставить записи местами прямо в базе не получится."""
    doctor = team.join("doctor")
    doctor.send(athlete(), athlete("p2", "Ким Артём"), patch("p1", today(), readiness=9),
                patch("p2", today(), readiness=2))
    with owner.begin() as conn:
        conn.execute(text(
            "UPDATE day_records r SET payload = o.payload FROM day_records o, teams t WHERE t.public_id = :t "
            "AND r.team_id = t.id AND o.team_id = t.id AND r.day = o.day AND r.athlete_id <> o.athlete_id"),
            {"t": team.id})
    doctor.http._transport.raise_server_exceptions = False  # pyright: ignore
    assert doctor.on_team("GET", "/state", status=500)["error"]["code"] == "internal"
