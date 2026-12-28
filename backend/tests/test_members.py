"""Сотрудники: приглашения, роли, последний администратор, работа в двух командах."""
from __future__ import annotations

from typing import Any

import pytest
from sqlalchemy import Engine, text

from .conftest import PASSWORD, Browser, Team


@pytest.fixture
def admin(team: Team) -> Browser:
    return team.join("admin")


def invite(admin: Browser, email: str, roles: list[str]) -> dict[str, Any]:
    return admin.on_team("POST", "/members", {"name": "Асель К.", "email": email, "roles": roles}, 201)


def test_invited_member_sets_password_once(app: Any, team: Team, admin: Browser) -> None:
    email = team.email("new")
    member = invite(admin, f" {email} ", ["psych", "coach"])
    b, token = Browser(app), member["link"]
    b.sign_in(email, "", 401)  # до первого пароля войти нельзя
    assert b.call("POST", "/password-links/lookup", {"token": token}) == {
        "purpose": "invite", "name": "Асель К.", "email": email, "teams": ["Барсы"]}
    redeem = {"token": token, "password": PASSWORD}
    assert b.fails("POST", "/password-links/redeem", {**redeem, "password": "1234567890"}, 422) == "weak_password"
    me = b.call("POST", "/password-links/redeem", redeem, 201)
    assert me["teams"][0]["roles"] == ["coach", "psych"]
    b.team = team.id
    b.state()
    assert b.fails("POST", "/password-links/redeem", redeem, 404) == "unknown_link"
    row = next(m for m in admin.on_team("GET", "/members") if m["email"] == email)
    assert (row["joined"], row["active"]) == (True, True)
    assert row["lastSeen"]


def test_password_link_expires_and_new_one_replaces_old(app: Any, team: Team, admin: Browser, owner: Engine) -> None:
    member = invite(admin, team.email("new"), ["coach"])
    path = f"/members/{member['id']}/password-link"
    second = admin.on_team("POST", path, status=201)["link"]
    guest = Browser(app)
    assert guest.fails("POST", "/password-links/lookup", {"token": member["link"]}, 404) == "unknown_link"
    guest.call("POST", "/password-links/lookup", {"token": second})
    with owner.begin() as conn:
        conn.execute(text("UPDATE password_links SET expires_at = now() WHERE user_id = :u"), {"u": member["id"]})
    assert guest.fails("POST", "/password-links/redeem", {"token": second, "password": PASSWORD}, 404) == "unknown_link"


def test_reset_link_signs_out_other_browsers(app: Any, team: Team, admin: Browser) -> None:
    coach = team.join("coach")
    uid = coach.call("GET", "/session")["user"]["id"]
    link = admin.on_team("POST", f"/members/{uid}/password-link", status=201)["link"]
    coach.state()  # сама ссылка доступ не закрывает
    new = Browser(app)
    assert new.call("POST", "/password-links/lookup", {"token": link})["purpose"] == "reset"
    new.call("POST", "/password-links/redeem", {"token": link, "password": "новый пароль тренера"}, 201)
    coach.on_team("GET", "/state", status=401)


@pytest.mark.parametrize("who", ["doctor", "coach", "psych"])
def test_only_admin_manages(team: Team, who: str) -> None:
    b = team.join(who)
    uid = b.call("GET", "/session")["user"]["id"]
    for method, path, body in (
        ("GET", "/members", None),
        ("POST", "/members", {"name": "Х", "email": "x@sport.test", "roles": ["admin"]}),
        ("PATCH", f"/members/{uid}", {"roles": ["admin"]}),
        ("DELETE", f"/members/{uid}", None),
        ("POST", f"/members/{uid}/password-link", None),
        ("GET", "/audit", None),
        ("PATCH", "", {"name": "Другое имя"}),
        ("POST", "/link-key", None),
    ):
        assert b.on_team(method, path, body, 403)["error"]["code"] == "forbidden", path


def test_last_admin_stays(team: Team, admin: Browser) -> None:
    uid = admin.call("GET", "/session")["user"]["id"]
    invite(admin, team.email("second"), ["admin"])  # приглашён, но пароля ещё нет — не считается
    for method, body in (("PATCH", {"roles": ["coach"]}), ("PATCH", {"active": False}), ("DELETE", None)):
        assert admin.on_team(method, f"/members/{uid}", body, 409)["error"]["code"] == "last_admin"
    third = team.join("third", ["admin"]).call("GET", "/session")["user"]["id"]
    admin.on_team("PATCH", f"/members/{third}", {"active": False}, 204)  # доступ закрыт — тоже не считается
    assert admin.on_team("DELETE", f"/members/{uid}", None, 409)["error"]["code"] == "last_admin"
    admin.on_team("PATCH", f"/members/{third}", {"active": True}, 204)
    admin.on_team("PATCH", f"/members/{uid}", {"roles": ["coach"]}, 204)
    admin.on_team("GET", "/members", status=403)  # новые права действуют сразу


def test_blocked_and_removed_members_lose_access_at_once(app: Any, team: Team, admin: Browser) -> None:
    coach = team.join("coach")
    uid = coach.call("GET", "/session")["user"]["id"]
    admin.on_team("PATCH", f"/members/{uid}", {"active": False}, 204)
    coach.on_team("GET", "/state", status=401)
    again = Browser(app)
    assert again.sign_in(team.email("coach"))["teams"] == []
    admin.on_team("PATCH", f"/members/{uid}", {"active": True}, 204)
    again.team = team.id
    again.state()
    admin.on_team("DELETE", f"/members/{uid}", status=204)
    again.on_team("GET", "/state", status=401)
    again.sign_in(team.email("coach"), status=401)  # учётная запись больше нигде не нужна — удалена
    assert admin.on_team("DELETE", f"/members/{uid}", status=404)["error"]["code"] == "no_member"
    texts = [e["text"] for e in admin.audit()]
    assert "Удалён сотрудник: Coach" in texts


def test_person_in_two_teams(app: Any, team: Team, admin: Browser) -> None:
    """Администратор одной команды не может получить доступ к другой через общего сотрудника."""
    rival = Team(app, "Соперники")
    rival_admin = rival.join("admin")
    shared = team.join("coach")
    added = invite(rival_admin, team.email("coach"), ["doctor"])
    assert added["link"] is None  # у человека уже есть пароль
    assert added["name"] == "Coach"
    uid = added["id"]
    for method, path, body in (("POST", f"/members/{uid}/password-link", None),
                               ("PATCH", f"/members/{uid}", {"name": "Подмена"})):
        assert rival_admin.on_team(method, path, body, 409)["error"]["code"] == "shared_account"
    assert {t["name"] for t in shared.call("GET", "/session")["teams"]} == {"Барсы", "Соперники"}
    rival_admin.on_team("DELETE", f"/members/{uid}", status=204)
    shared.state()  # в первой команде всё по-прежнему
    assert admin.on_team("GET", "/members")[1]["roles"] == ["coach"]


def test_blocked_in_one_of_two_teams(app: Any, team: Team, admin: Browser) -> None:
    other = Team(app, "Вторая")
    coach = team.join("coach")
    in_other = other.join("coach", email=team.email("coach"))
    uid = coach.call("GET", "/session")["user"]["id"]
    admin.on_team("PATCH", f"/members/{uid}", {"active": False}, 204)
    assert coach.on_team("GET", "/state", status=404)["error"]["code"] == "no_team"
    assert coach.on_team("POST", "/changes", {"ops": []}, 404)["error"]["code"] == "no_team"
    in_other.state()  # во второй команде работает как прежде
    assert [t["name"] for t in coach.call("GET", "/session")["teams"]] == ["Вторая"]


def test_pending_invite_elsewhere_gives_no_link(app: Any, team: Team, admin: Browser) -> None:
    email = team.email("new")
    first = invite(admin, email, ["doctor"])
    rival_admin = Team(app, "Соперники").join("admin")
    assert invite(rival_admin, email.upper(), ["coach"])["link"] is None
    Browser(app).call("POST", "/password-links/lookup", {"token": first["link"]})  # первая ссылка действует


def test_bad_member_data(team: Team, admin: Browser) -> None:
    for body in ({"name": "", "email": "a@sport.test", "roles": ["coach"]},
                 {"name": "А", "email": "не почта", "roles": ["coach"]},
                 {"name": "А", "email": "a@sport.test", "roles": []},
                 {"name": "А", "email": "a@sport.test", "roles": ["owner"]}):
        admin.on_team("POST", "/members", body, 422)
    twice = {"name": "А", "email": team.email("admin").upper(), "roles": ["coach"]}
    assert admin.on_team("POST", "/members", twice, 409)["error"]["code"] == "already_member"


def test_rename_team(team: Team, admin: Browser) -> None:
    rev = admin.state()["rev"]
    admin.on_team("PATCH", "", {"name": "  Снежные барсы "}, 204)
    state = admin.state(rev, "admin")
    assert state["team"]["name"] == "Снежные барсы"
    assert admin.audit()[0]["text"] == "Команда переименована: «Барсы» → «Снежные барсы»"
