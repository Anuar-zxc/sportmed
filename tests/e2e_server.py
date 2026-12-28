"""Сквозные тесты кабинета, подключённого к серверу: настоящие API, PostgreSQL и браузер.

  ASP_TEST_DB=postgresql://владелец:пароль@127.0.0.1:55432/postgres python tests/e2e_server.py [часть имени теста]

Каждый запуск создаёт свою базу и удаляет её в конце. API берётся из backend/; его интерпретатор —
ASP_PYTHON, иначе backend/.venv, иначе текущий.
"""
from __future__ import annotations

import atexit
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import date, timedelta
from pathlib import Path

import playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests"))
import server  # noqa: E402

if not os.environ.get("ASP_TEST_DB"):
    sys.exit("Нужна переменная ASP_TEST_DB: адрес PostgreSQL для тестов (см. начало файла)")
VENV = ROOT / "backend" / ".venv" / "bin" / "python"
PY = os.environ.get("ASP_PYTHON") or (str(VENV) if VENV.exists() else sys.executable)
PASS = "очень-длинный пароль 7"


# ------------------------------------------------------------------ сервер данных
def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _environment() -> dict[str, str]:
    m = re.fullmatch(r"postgresql://([^:]+):([^@]*)@([^:/]+):(\d+)/\w+", os.environ["ASP_TEST_DB"])
    assert m, "ASP_TEST_DB: ожидается postgresql://владелец:пароль@адрес:порт/база"
    return {
        **os.environ, "ASP_DB_OWNER": m[1], "ASP_DB_OWNER_PASSWORD": m[2], "ASP_DB_HOST": m[3], "ASP_DB_PORT": m[4],
        "ASP_DB_NAME": "aisports_e2e_" + secrets.token_hex(4),
        # роль aisports_app одна на весь PostgreSQL: пароль тот же, что в backend/tests/conftest.py
        "ASP_DB_USER": "aisports_app", "ASP_DB_PASSWORD": "тест'%s\"\\",
        "ASP_DATA_KEY": secrets.token_urlsafe(32), "ASP_ORIGIN": BASE, "PYTHONDONTWRITEBYTECODE": "1",
    }


CREATE = """
import os, sys, psycopg
from aisports.__main__ import main
with psycopg.connect(os.environ["ASP_TEST_DB"], autocommit=True) as conn:
    conn.execute('CREATE DATABASE "%s"' % os.environ["ASP_DB_NAME"])
    conn.execute("SELECT pg_advisory_lock(727402)")
    sys.exit(main(["migrate"]))
"""
SQL = """
import os, sys, psycopg
with psycopg.connect(os.environ["ASP_TEST_DB"].rsplit("/", 1)[0] + "/" + sys.argv[1], autocommit=True) as conn:
    conn.execute(sys.argv[2])
"""


def backend(*args: str) -> str:
    run = subprocess.run([PY, *args], cwd=ROOT / "backend", env=ENV, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stdout + run.stderr
    return run.stdout


def sql(query: str) -> None:
    """Подсмотреть или сдвинуть время в обход сервера."""
    backend("-c", SQL, ENV["ASP_DB_NAME"], query)


API_PORT = _free_port()
WEB, BASE = server.start(0, f"127.0.0.1:{API_PORT}")
ENV = _environment()
backend("-c", CREATE)
API = subprocess.Popen([PY, "-m", "aisports", "serve", "--port", str(API_PORT)], cwd=ROOT / "backend", env=ENV)


@atexit.register
def _stop() -> None:
    API.terminate()
    API.wait(20)
    backend("-c", SQL, "postgres", f'DROP DATABASE "{ENV["ASP_DB_NAME"]}" WITH (FORCE)')


os.environ["E2E_BASE"] = BASE
import a11y  # noqa: E402
import e2e  # noqa: E402

e2e.TESTS.clear()
test, Page = e2e.test, e2e.Page


# ------------------------------------------------------------------ помощники
class Person:
    """Сотрудник без браузера: готовит команду к тесту и проверяет, что лежит на сервере."""

    def __init__(self, email: str, team: str = "") -> None:
        self.email, self.team, self.cookie = email, team, ""

    def call(self, method: str, path: str, body=None):
        req = urllib.request.Request(BASE + "/api/v1" + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"X-ASP-Client": "test", "Content-Type": "application/json", "Cookie": self.cookie})
        with urllib.request.urlopen(req, timeout=30) as res:
            if res.headers.get("Set-Cookie"):
                self.cookie = res.headers["Set-Cookie"].split(";")[0]
            raw = res.read()
        return json.loads(raw) if raw else None

    def redeem(self, token: str) -> Person:
        me = self.call("POST", "/password-links/redeem", {"token": token, "password": PASS})
        self.team = self.team or me["teams"][0]["id"]
        return self

    def state(self) -> dict:
        return self.call("GET", f"/teams/{self.team}/state")

    def send(self, *ops: dict) -> None:
        out = self.call("POST", f"/teams/{self.team}/changes", {"ops": ops})
        assert out["rejected"] == [], out["rejected"]

    def day(self, athlete: str, iso: str) -> dict:
        return self.state()["records"].get(athlete, {}).get(iso) or {}


class Phone:
    """Приложение на телефоне: код меняет на ключ и дальше ходит только с ним."""

    def __init__(self, code: str, device="iPhone 15") -> None:
        self.key = ""
        self.me = self.call("POST", "/session", {"code": code, "device": device})
        self.key = self.me["key"]

    def call(self, method: str, path: str, body=None):
        req = urllib.request.Request(BASE + "/api/v1/app" + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + self.key} if self.key else {})})
        with urllib.request.urlopen(req, timeout=30) as res:
            raw = res.read()
        return json.loads(raw) if raw else None

    def refused(self, method: str, path: str, body=None) -> str:
        """Код отказа сервера."""
        try:
            self.call(method, path, body)
        except urllib.error.HTTPError as e:
            return json.loads(e.read())["error"]["code"]
        raise AssertionError("сервер должен был отказать")

    def consent(self, **given: bool) -> dict:
        return self.call("PUT", "/consents", {"personal": True, "health": True, "adult": True, **given})

    def checkin(self, **answers) -> dict:
        return self.call("POST", "/checkins", {"day": iso(), "sent": int(time.time() * 1000), "answers": answers})


class Team:
    def __init__(self, name="Барыс", staff=("admin", "doctor", "coach", "psych"), athletes=("Асанов", "Беков")) -> None:
        tag = secrets.token_hex(3)
        self.name = name
        self.link = self.create(name, f"admin-{tag}@team.test")
        self.people = {"admin": Person(f"admin-{tag}@team.test").redeem(self.link.split("#join=")[1])}
        self.id = self.people["admin"].team
        for role in staff:
            if role != "admin":
                email = f"{role}-{tag}@team.test"
                token = self.people["admin"].call("POST", f"/teams/{self.id}/members", {"name": NAMES[role], "email": email, "roles": [role]})["link"]
                self.people[role] = Person(email, self.id).redeem(token)
        if athletes:
            self["admin"].send(*[{"op": "athlete.put", "id": f"a{i + 1}", "name": n, "pos": "нападающий", "num": i + 1} for i, n in enumerate(athletes)])

    @staticmethod
    def create(name: str, email: str, roles="admin") -> str:
        out = backend("-m", "aisports", "add-team", "--name", name, "--admin-name", NAMES["admin"], "--admin-email", email, "--roles", roles)
        return re.search(r"https?://\S+#join=\S+", out)[0]

    def __getitem__(self, role: str) -> Person:
        return self.people[role]

    def open(self, b, role: str, path="/app", mobile=False) -> Page:
        """Кабинет сотрудника, который уже вошёл на этом устройстве."""
        pg = Page(b, mobile=mobile, no_profile=True)
        name, _, value = self[role].cookie.partition("=")
        pg.ctx.add_cookies([{"name": name, "value": value, "url": BASE}])
        pg.go(path, 0)
        return ready(pg)


NAMES = {"admin": "Айгуль Админова", "doctor": "Дана Докторова", "coach": "Тимур Тренеров", "psych": "Полина Психологова"}


def ready(pg: Page) -> Page:
    pg.p.wait_for_selector("#welcome", state="detached", timeout=15000)
    return pg


def sign_in(pg: Page, email: str, password=PASS) -> Page:
    pg.p.fill("#si-email", email)
    pg.p.fill("#si-pass", password)
    pg.p.click('#wc-form button[type="submit"]')
    return pg


def expect(pg: Page, *errors: str) -> None:
    """Ответы сервера, которых тест ждал: убираем их из списка ошибок страницы."""
    for e in errors:
        found = [x for x in pg.errors if x.startswith(e)]
        assert found, f"ждали «{e}», а были: {pg.errors}"
        pg.errors = [x for x in pg.errors if x not in found]


def sync(pg: Page) -> None:
    """Не ждать 20 секунд: кабинет спрашивает сервер и тогда, когда вкладку снова открыли."""
    pg.p.evaluate("document.dispatchEvent(new Event('visibilitychange'))")


def until(what, message: str, seconds: float = 10):
    end = time.time() + seconds
    while time.time() < end:
        got = what()
        if got:
            return got
        time.sleep(0.1)
    raise AssertionError(message)


def wait_text(pg: Page, sel: str, text: str, seconds: float = 10) -> None:
    """Ждёт текст, который виден на экране: у спрятанного блока текст может быть старым."""
    shown = "sel => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(e => e.innerText).join(' ')"
    until(lambda: text in pg.p.evaluate(shown, sel), f"не дождались «{text}» в {sel}", seconds)


def visible_pages(pg: Page) -> list[str]:
    return pg.p.evaluate("() => [...document.querySelectorAll('.nav-item[data-route]')].filter(a => !a.hidden).map(a => a.dataset.route)")


def iso(offset=0) -> str:
    return (date.today() - timedelta(days=offset)).isoformat()


def close(*pages: Page) -> None:
    for pg in pages:
        pg.check_clean()
        pg.close()


# ------------------------------------------------------------------ тесты

@test
def invite_first_team_and_sign_in(b):
    """Первый вход по личной ссылке: пароль, пустая команда, состав, выход и вход по паролю."""
    email = f"first-{secrets.token_hex(3)}@team.test"
    link = Team.create("Новая команда", email, "admin,doctor")
    pg = Page(b, no_profile=True).go(link[len(BASE):], 300)
    pg.p.wait_for_selector("#jn-pass")
    assert "#" not in pg.p.url and "Здравствуйте, Айгуль" in pg.text("#welcome") and "Новая команда" in pg.text("#welcome")
    assert pg.p.input_value("#jn-email") == email
    pg.p.fill("#jn-pass", "коротко")
    pg.p.click('#wc-form button[type="submit"]')
    wait_text(pg, "#welcome [data-err]", "10")
    expect(pg, "http 422")
    # пароль можно посмотреть перед сохранением
    pg.p.fill("#jn-pass", PASS)
    pg.p.click("[data-eye]")
    assert pg.p.get_attribute("#jn-pass", "type") == "text"
    pg.p.click('#wc-form button[type="submit"]')
    ready(pg)
    assert pg.text("#tc-name") == "Новая команда" and pg.text("#me-name") == NAMES["admin"]
    # врач и администратор в одном лице: сначала роль врача, состава ещё нет
    wait_text(pg, "#view", "пока нет спортсменов")
    pg.p.fill("#srv-roster", "Спортсмен-01; нападающий; 7\nСпортсмен-02; вратарь; 7\nСпортсмен-03")
    pg.p.click('#srv-roster-form button[type="submit"]')
    wait_text(pg, "#tc-sub", "3 спортсмена")
    wait_text(pg, "#view", "С чего начать")
    pg.go("/app#/athletes", 300)
    ready(pg)
    assert "Спортсмен-01" in pg.text() and "№ 7" in pg.text() and "№ 1" in pg.text(), "повторный номер должен замениться свободным"
    # выход: данных команды на странице не остаётся
    pg.p.click('[data-action="profile"]')
    pg.p.click('[data-srv="signout"]')
    pg.p.wait_for_selector("#si-email")
    assert "Спортсмен-01" not in pg.p.content() and pg.p.evaluate("Object.keys(localStorage).filter(k => k.indexOf('asp_out') === 0).length") == 0
    # ссылка одноразовая
    pg.p.goto("about:blank")
    pg.p.goto(link)
    wait_text(pg, "#welcome", "Эта ссылка уже использована или устарела")
    expect(pg, "http 404")
    # неверный пароль и вход
    sign_in(pg, email, "не тот пароль")
    wait_text(pg, "#welcome [data-err]", "Неверн")
    expect(pg, "http 401")
    ready(sign_in(pg, email.upper()))
    wait_text(pg, "#view", "Спортсмен-01")
    # сотрудника помнят после перезагрузки
    pg.p.reload()
    ready(pg)
    wait_text(pg, "#view", "Спортсмен-01")
    close(pg)


@test
def every_page_opens_for_every_role(b):
    """Все разделы открываются в каждой роли, лишние скрыты, данных не для этой роли на странице нет."""
    t = Team()
    t["psych"].send({"op": "record.patch", "athlete": "a1", "day": iso(), "set": {"readiness": 4, "mood": 2, "stress": 2, "sleep_quality": 4, "soreness": 3, "fatigue": 3, "sleep_hours": 7.5, "note": "тянет бедро"}})
    t["doctor"].send(*[{"op": "record.patch", "athlete": "a1", "day": iso(i), "set": {"srpe": 300 + i, "rpe": 5, "sessions": 1}} for i in range(1, 25)])
    menus = {
        "doctor": ["overview", "athletes", "twin", "medical", "band", "analytics", "recommendations", "reports", "about", "models", "settings", "help"],
        "coach": ["overview", "athletes", "twin", "band", "analytics", "recommendations", "reports", "about", "models", "settings", "help"],
        "psych": ["overview", "athletes", "twin", "recommendations", "reports", "about", "models", "settings", "help"],
        "admin": ["admin", "about", "settings", "help"],
    }
    for role, menu in menus.items():
        pg = t.open(b, role)
        assert sorted(visible_pages(pg)) == sorted(menu), (role, visible_pages(pg))
        for page in menu:
            pg.go(f"/app#/{page}", 120)
            text = pg.text()
            assert "Не удалось отобразить" not in text and "undefined" not in text and "NaN" not in text, f"{role} · {page}: {text[:300]}"
            assert "только на этом устройстве" not in text and "только в этом браузере" not in text, f"{role} · {page}: обещание про браузер неверно"
        if role != "admin":
            pg.go("/app#/twin/a1", 200)
            text = pg.text()
            assert ("тянет бедро" in text) == (role in ("doctor", "psych")), f"{role}: заметка"
            assert ("Настроение 2/5" in text) == (role == "psych"), f"{role}: настроение"
            assert ("не давал согласия" in text) == (role == "coach"), f"{role}: статус без согласия"
            assert pg.p.locator("canvas.live-canvas").count() == 0, "у реального спортсмена не должно быть нарисованного пульса"
        close(pg)


@test
def admin_manages_staff(b):
    """Администратор добавляет сотрудника, передаёт ссылку, меняет роли, закрывает доступ и удаляет."""
    t = Team(staff=("admin",))
    pg = t.open(b, "admin")
    wait_text(pg, "#view", NAMES["admin"])
    email = f"new-{secrets.token_hex(3)}@team.test"
    pg.p.click('[data-srv="member-add"]')
    pg.p.click('#modal-root button[type="submit"]')
    wait_text(pg, "#modal-root [data-err]", "имя")
    pg.p.fill("#mb-name", "Марат <b>Массажистов</b>")
    pg.p.fill("#mb-email", email)
    pg.p.click('#modal-root button[type="submit"]')
    wait_text(pg, "#modal-root [data-err]", "роль")
    pg.p.check('[name="mb-role"][value="coach"]')
    pg.p.click('#modal-root button[type="submit"]')
    pg.p.wait_for_selector("#ln-url")
    link = pg.p.input_value("#ln-url")
    assert link.startswith(BASE + "/app#join=")
    pg.p.click('#modal-root .modal-foot [data-close]')
    wait_text(pg, "#view", "ждёт пароля")
    assert pg.p.locator("#view td b b").count() == 0, "имя должно выводиться как текст"
    # новый сотрудник: свой браузер, своя роль
    his = Page(b, no_profile=True).go(link[len(BASE):], 200)
    his.p.fill("#jn-pass", PASS)
    his.p.click('#wc-form button[type="submit"]')
    ready(his)
    assert "admin" not in visible_pages(his) and his.text("#me-role") == "Главный тренер"
    his.p.click('[data-action="profile"]')
    assert his.p.locator(".popover [data-role]").count() == 1, "в меню только назначенные роли"
    his.p.keyboard.press("Escape")
    # роли меняются без перезагрузки кабинета
    row = pg.p.locator("#view tr", has_text=email)
    until(lambda: (sync(pg), row.count())[1] == 1, "сотрудник не появился в списке")
    row.locator('[data-srv="member-edit"]').click()
    pg.p.check('[name="mb-role"][value="psych"]')
    pg.p.click('#modal-root button[type="submit"]')
    pg.p.wait_for_selector("#modal-root", state="detached")
    sync(his)
    his.p.click('[data-action="profile"]')
    until(lambda: his.p.locator(".popover [data-role]").count() == 2 or (his.p.keyboard.press("Escape"), sync(his), his.p.wait_for_timeout(300), his.p.click('[data-action="profile"]'), False)[4], "вторая роль не появилась")
    # доступ закрыли — кабинет сотрудника закрывается сам, даже если открыто меню
    pg.p.locator("#view tr", has_text=email).locator(".switch").click()
    wait_text(pg, ".toasts", "Доступ закрыт")
    sync(his)
    his.p.wait_for_selector("#si-email")
    assert "Асанов" not in his.p.content()
    expect(his, "http 401")
    # удаление
    pg.p.wait_for_timeout(300)
    pg.p.locator("#view tr", has_text=email).locator('[data-srv="member-remove"]').click()
    pg.p.click('#modal-root button[type="submit"]')
    until(lambda: pg.p.locator("#view tr", has_text=email).count() == 0, "сотрудник остался в списке")
    # себя лишить прав нельзя: в команде должен остаться администратор
    pg.p.locator("#view tr", has_text="— вы").locator('[data-srv="member-edit"]').click()
    pg.p.uncheck('[name="mb-role"][value="admin"]')
    pg.p.check('[name="mb-role"][value="doctor"]')
    pg.p.click('#modal-root button[type="submit"]')
    wait_text(pg, "#modal-root [data-err]", "администратор")
    expect(pg, "http 409")
    pg.p.keyboard.press("Escape")
    # всё это есть в журнале
    wait_text(pg, ".audit-list", "Массажистов")
    with pg.p.expect_download() as dl:
        pg.p.click('[data-action="audit-export"]')
    assert "Массажистов" in Path(dl.value.path()).read_text(encoding="utf-8-sig")
    close(his, pg)


@test
def checkin_arrives_by_itself(b):
    """Спортсмен отвечает с телефона — ответ сам появляется у специалистов, каждый видит своё."""
    t = Team()
    doc, psy = t.open(b, "doctor", "/app#/twin/a1"), t.open(b, "psych", "/app#/twin/a1")
    doc.p.click('[data-action="athlete-link"]')
    doc.p.wait_for_selector("#modal-root .invite-grid, #modal-root input[readonly], #modal-root canvas, #modal-root svg")
    link = doc.p.evaluate("() => [...document.querySelectorAll('#modal-root input')].map(i => i.value).find(v => v.indexOf('/checkin#') > 0)")
    assert link and "браузер" not in doc.text("#modal-root")
    doc.p.keyboard.press("Escape")
    ph = Page(b, mobile=True, no_profile=True)
    ph.go(link[len(BASE):], 300)
    assert "#" not in ph.p.url and "Асанов" in ph.text("#ci-hello") and ph.text("#ci-submit") == "Отправить ответ"
    ph.p.click('[data-scale="readiness"] button[data-v="3"]')
    ph.p.click('[data-scale="fatigue"] button[data-v="4"]')
    ph.p.click('[data-scale="mood"] button[data-v="2"]')
    ph.p.fill("#ci-sleeph", "7,5")
    ph.p.fill("#ci-rpe", "6")
    ph.p.fill("#ci-dur", "80")
    ph.p.fill("#ci-note", "Тянет бедро")
    ph.p.click("#ci-submit")
    wait_text(ph, "#ci-done", "Ответ отправлен")
    assert not ph.p.is_visible("#ci-tg"), "когда ответ дошёл, пересылать его не нужно"
    rec = t["psych"].day("a1", iso())
    assert (rec["readiness"], rec["fatigue"], rec["mood"], rec["sleep_hours"], rec["note"], rec["src"]) == (3, 2, 2, 7.5, "Тянет бедро", "athlete")
    assert t["doctor"].day("a1", iso(1))["srpe"] == 480 and "mood" not in t["doctor"].day("a1", iso())
    sync(doc), sync(psy)
    wait_text(doc, ".toasts", "Новый чек-ин: Асанов")
    wait_text(doc, "#view", "Тянет бедро")
    assert "Настроение 2/5" not in doc.text() and "Стресс и настроение" not in doc.text(), "врачу — без ответов о настроении и их вклада"
    wait_text(psy, "#view", "Настроение 2/5")
    assert "Стресс и настроение" in psy.text() and "Тренировочная нагрузка" not in psy.text(), "психологу — без нагрузки"
    # исправленный ответ заменяет прежний
    ph.p.click("#ci-again")
    ph.p.click('[data-scale="readiness"] button[data-v="8"]')
    ph.p.click("#ci-submit")
    wait_text(ph, "#ci-done", "Ответ отправлен")
    assert t["psych"].day("a1", iso())["readiness"] == 8
    close(ph, doc, psy)


def code_in(pg: Page, athlete="") -> str:
    """Код, который кабинет показал на экране."""
    row = pg.p.locator("#modal-root .link-row", has_text=athlete) if athlete else pg.p.locator("#modal-root")
    row.locator(".app-code").wait_for()
    return row.locator(".app-code").inner_text()


@test
def athletes_get_codes_for_the_app(b):
    """Тренер выдаёт коды для приложения и отключает потерянный телефон; администратор кодов не видит."""
    t = Team(athletes=("Асанов", "Беков", "Каримов"))
    pg = t.open(b, "coach", "/app#/settings")
    pg.p.click('[data-srv="phones"]')
    wait_text(pg, "#ph-list", "Не подключён")
    asanov = pg.p.locator("#modal-root .link-row", has_text="Асанов")
    asanov.locator('[data-ph="issue"]').click()
    code = code_in(pg, "Асанов")
    assert re.fullmatch(r"[2-9A-HJ-NP-Z]{3} [2-9A-HJ-NP-Z]{3}", code), code
    assert pg.p.evaluate("document.activeElement.dataset.ph") == "copy", "после выдачи фокус — на кнопке «Копировать»"
    pg.ctx.grant_permissions(["clipboard-read", "clipboard-write"])
    asanov.locator('[data-ph="copy"]').click()
    wait_text(pg, ".toasts", "отправьте его лично")
    assert code.replace(" ", "") in pg.p.evaluate("navigator.clipboard.readText()")
    # код вводят как видят: с пробелом и строчными буквами
    phone = Phone(code.lower())
    assert phone.me["role"] == "athlete" and phone.me["athlete"]["name"] == "Асанов"
    pg.p.keyboard.press("Escape")
    # с карточки спортсмена — то же окно, только про него
    pg.go("/app#/twin/a1", 200)
    pg.p.click('[data-srv="phones"]')
    wait_text(pg, "#ph-list", "iPhone 15 · на связи сегодня")
    assert "Беков" not in pg.text("#modal-root")
    pg.p.click('[data-ph="off"]')
    wait_text(pg, "#modal-root", "Асанов выйдет из приложения")
    pg.p.click('#modal-root button[type="submit"]')
    wait_text(pg, "#ph-list", "Не подключён")
    assert phone.refused("GET", "/session") == "signed_out"
    pg.p.keyboard.press("Escape")
    # всем сразу
    pg.go("/app#/settings", 200)
    pg.p.click('[data-srv="phones"]')
    pg.p.click('[data-ph="all"]')
    wait_text(pg, "#ph-list", "Код действует до")
    assert pg.p.locator("#modal-root .app-code").count() == 3 and pg.p.locator('[data-ph="all"]').count() == 0
    pg.p.click('[data-ph="copy-all"]')
    wait_text(pg, ".toasts", "Раздайте коды лично")
    assert pg.p.evaluate("navigator.clipboard.readText()").count("\n") == 2
    pg.p.keyboard.press("Escape")
    pg.p.click('[data-srv="phones"]')
    wait_text(pg, "#ph-list", "Код выдан, действует до")
    assert pg.p.locator("#modal-root .app-code").count() == 0, "код показан один раз"
    pg.p.keyboard.press("Escape")
    adm = t.open(b, "admin", "/app#/settings")
    adm.p.click('[data-srv="phones"]')
    wait_text(adm, "#ph-list", "Код выдан, действует до")
    assert adm.p.locator('[data-ph="issue"], [data-ph="all"]').count() == 0 and "Коды выдают врач и тренер" in adm.text("#modal-root")
    adm.p.keyboard.press("Escape")
    adm.go("/app#/admin", 200)
    wait_text(adm, ".audit-list", "Телефон отключён от приложения: Асанов")
    psy = t.open(b, "psych", "/app#/twin/a1")
    assert psy.p.locator('[data-srv="phones"]').count() == 0 and "Решение на сегодня" not in psy.text()
    close(pg, adm, psy)


@test
def staff_connects_own_phone(b):
    """Врач подключает свой телефон по коду из меню профиля и отключает его."""
    t = Team()
    pg = t.open(b, "doctor")
    pg.p.click('[data-action="profile"]')
    pg.p.click('[data-srv="own-phone"]')
    wait_text(pg, "#op-box", "Телефон не подключён")
    pg.p.click("#op-code")
    phone = Phone(code_in(pg), "Pixel 9")
    assert phone.me["role"] == "staff" and [x["roles"] for x in phone.me["teams"]] == [["doctor"]]
    assert len(phone.call("GET", f"/teams/{t.id}/state")["athletes"]) == 2
    pg.p.keyboard.press("Escape")
    pg.p.click('[data-action="profile"]')
    pg.p.click('[data-srv="own-phone"]')
    wait_text(pg, "#op-box", "Pixel 9")
    pg.p.click("#op-off")
    wait_text(pg, "#op-box", "Телефон не подключён")
    assert phone.refused("GET", f"/teams/{t.id}/state") == "signed_out"
    pg.p.keyboard.press("Escape")
    adm = t.open(b, "admin")
    adm.p.click('[data-action="profile"]')
    adm.p.wait_for_selector('[data-srv="password"]')
    assert adm.p.locator('[data-srv="own-phone"]').count() == 0, "администратору в приложении делать нечего"
    adm.p.keyboard.press("Escape")
    close(pg, adm)


@test
def decision_reaches_the_athlete(b):
    """Решение на день: тренер принял, спортсмен увидел, врач изменил — тренер больше не меняет."""
    t = Team()
    phone = Phone(t["coach"].call("POST", f"/teams/{t.id}/app-codes", {"athletes": ["a1"]})["a1"]["code"])

    def decided():
        days = phone.call("GET", "/state")["clearances"].get("a1", {})
        return {day: (c["status"], c["comment"]) for day, c in days.items()}

    coach, doc = t.open(b, "coach", "/app#/twin/a1"), t.open(b, "doctor", "/app#/athletes")
    wait_text(coach, ".clearance", "Пока не принято")
    coach.p.click('[data-srv="clearance"]')
    coach.p.click('#modal-root button[type="submit"]')
    wait_text(coach, "#modal-root [data-err]", "Выберите решение")
    coach.p.check('[name="cl-status"][value="light"]')
    coach.p.fill("#cl-comment", "Без <b>спринтов</b>")
    coach.p.click('#modal-root button[type="submit"]')
    wait_text(coach, ".clearance", "Снизить нагрузку")
    until(lambda: decided() == {iso(): ("light", "Без <b>спринтов</b>")}, "спортсмен не увидел решение")
    until(lambda: (sync(coach), "Тимур Тренеров (главный тренер)" in coach.text(".clearance"))[1], "имя и роль ставит сервер")
    assert coach.p.locator(".clearance b b").count() == 0, "комментарий должен выводиться как текст"
    # врач меняет решение из карточки в списке
    with doc.p.expect_response(lambda r: "/state?" in r.url):
        sync(doc)
    doc.p.click('tr[data-open="a1"]')
    wait_text(doc, ".drawer .clearance", "Без <b>спринтов</b>")
    doc.p.click('.drawer [data-srv="clearance"]')
    assert doc.p.is_checked('[name="cl-status"][value="light"]') and doc.p.input_value("#cl-comment") == "Без <b>спринтов</b>"
    doc.p.check('[name="cl-status"][value="rest"]')
    doc.p.fill("#cl-comment", "")
    doc.p.click('#modal-root button[type="submit"]')
    until(lambda: decided() == {iso(): ("rest", None)}, "спортсмен не увидел новое решение")
    until(lambda: (sync(coach), "изменить может только врач" in coach.text(".clearance"))[1], "тренер не увидел решение врача")
    assert coach.p.locator('[data-srv="clearance"]').count() == 0
    # вчерашний срез: решения не было — блока нет
    coach.p.click('[data-action="date"]')
    coach.p.click('.popover [data-offset="1"]')
    wait_text(coach, "#view", "Сегодняшнее состояние")
    assert coach.p.locator(".clearance").count() == 0
    # врач убрал решение
    doc.go("/app#/twin/a1", 200)
    doc.p.click('[data-srv="clearance"]')
    doc.p.check('[name="cl-status"][value=""]')
    doc.p.click('#modal-root button[type="submit"]')
    wait_text(doc, ".clearance", "Пока не принято")
    until(lambda: decided() == {}, "отменённое решение осталось у спортсмена")
    close(coach, doc)


@test
def consents_given_in_the_app(b):
    """Согласия из приложения: несовершеннолетнему нужна отметка администратора, отзыв виден сразу."""
    t = Team()
    codes = t["doctor"].call("POST", f"/teams/{t.id}/app-codes", {"athletes": ["a1", "a2"]})
    adult, minor = Phone(codes["a1"]["code"]), Phone(codes["a2"]["code"])
    adult.consent()
    assert minor.consent(adult=False) == {"personal": True, "health": False, "adult": False}
    assert minor.refused("POST", "/checkins", {"day": iso(), "sent": 1, "answers": {"mood": 3}}) == "consent_required"
    adm = t.open(b, "admin", "/app#/admin")
    asanov, bekov = (adm.p.locator('section[aria-labelledby="rs-title"] tr', has_text=n) for n in ("Асанов", "Беков"))
    assert "получено" in asanov.inner_text() and "нужно от родителя" in bekov.inner_text()
    adm.p.select_option("#consent-select", "a1")
    wait_text(adm, "#view", "Согласие на данные о здоровье спортсмен дал в приложении")
    adm.p.select_option("#consent-select", "a2")
    wait_text(adm, "#view", "указал, что ему нет 18 лет")
    adm.p.locator('[data-consent="health"]').locator("xpath=..").click()
    until(lambda: minor.call("GET", "/session")["consents"]["health"], "отметка администратора не дошла до приложения")
    minor.checkin(mood=4, sleep_quality=5)
    until(lambda: (sync(adm), "есть" in bekov.inner_text())[1], "чек-ин из приложения не виден администратору")
    # спортсмен передумал
    adult.consent(personal=False, health=False)
    until(lambda: (sync(adm), "отозвано" in asanov.inner_text())[1], "отзыв согласия не виден")
    adm.p.click('[data-action="notifications"]')
    adm.p.locator(".notif-item", has_text="Согласие отозвано: Асанов").click()
    wait_text(adm, "#view", "отозвал согласие в приложении")
    close(adm)


@test
def checkin_waits_on_the_phone_without_network(b):
    """Нет связи — ответ ждёт в телефоне и уходит сам; старая ссылка говорит, что делать."""
    t = Team(staff=("admin", "psych"))
    link = BASE + "/checkin#" + t["psych"].call("POST", f"/teams/{t.id}/invites", {"athletes": ["a1"]})[0]["hash"]
    ph = Page(b, mobile=True, no_profile=True)
    ph.go(link[len(BASE):], 300)

    def answer(score: int) -> None:
        ph.p.click(f'[data-scale="readiness"] button[data-v="{score}"]')
        ph.p.click("#ci-submit")

    ph.ctx.set_offline(True)
    answer(5)
    wait_text(ph, "#ci-done", "Нет связи")
    assert ph.p.is_visible("#ci-tg") and "app#ci=" in ph.p.evaluate("decodeURIComponent(document.getElementById('ci-tg').href)")
    assert t["psych"].day("a1", iso()) == {}
    ph.ctx.set_offline(False)
    wait_text(ph, "#ci-done", "Ответ отправлен")
    assert t["psych"].day("a1", iso())["readiness"] == 5
    # сервер лёг; страницу закрыли и открыли позже
    WEB.api_down = True
    ph.p.click("#ci-again")
    answer(6)
    wait_text(ph, "#ci-done", "Нет связи")
    expect(ph, "http 502")
    stored = ph.p.evaluate("localStorage.getItem('asp_ci_wait')")
    assert "readiness" not in stored and len(json.loads(stored)) == 1, "в телефоне ждёт только шифротекст"
    WEB.api_down = False
    ph.p.reload()
    wait_text(ph, "#ci-status", "отправлен")
    assert t["psych"].day("a1", iso())["readiness"] == 6 and ph.p.evaluate("localStorage.getItem('asp_ci_wait')") is None
    # ключ сменили: телефон объясняет, а не молчит
    t["admin"].call("POST", f"/teams/{t.id}/link-key")
    answer(7)
    wait_text(ph, "#ci-err", "Попросите у специалиста новую")
    expect(ph, "http 4")
    assert t["psych"].day("a1", iso())["readiness"] == 6
    close(ph)


@test
def two_people_edit_at_once(b):
    """Двое правят одного спортсмена: правки не затирают друг друга, скрытые поля не трогаются."""
    t = Team()
    t["psych"].send({"op": "record.patch", "athlete": "a1", "day": iso(), "set": {"readiness": 6, "mood": 1, "stress": 1, "note": "личное"}})
    doc, coach = t.open(b, "doctor", "/app#/athletes"), t.open(b, "coach", "/app#/athletes")
    # тренер вносит нагрузку всей команде
    coach.p.click('[data-action="team-load"]')
    coach.p.fill('[data-tl-rpe="a1"]', "7"); coach.p.fill('[data-tl-min="a1"]', "90")
    coach.p.fill('[data-tl-rpe="a2"]', "4"); coach.p.fill('[data-tl-min="a2"]', "60")
    # врач тем временем заполняет чек-ин того же спортсмена и того же дня
    doc.go("/app#/twin/a1", 200)
    doc.p.click('[data-action="checkin"]')
    assert doc.p.locator("#ci-mood, #ci-stress, #ci-motivation").count() == 0, "врач не заполняет то, чего не видит"
    assert doc.p.input_value("#ci-readiness") == "6", "ответ за сегодня должен быть подставлен"
    doc.p.fill("#ci-sleeph", "8")
    doc.p.evaluate("() => { const r = document.getElementById('ci-readiness'); r.value = 9; r.dispatchEvent(new Event('input')); }")
    doc.p.click('#ci-form button[type="submit"]')
    wait_text(doc, ".toasts", "Чек-ин сохранён")
    coach.p.click('#modal-root button[type="submit"]')
    coach.p.wait_for_selector("#modal-root", state="detached")

    def merged() -> bool:
        r = {**t["psych"].day("a1", iso()), **t["doctor"].day("a1", iso())}
        return (r.get("srpe"), r.get("readiness"), r.get("sleep_hours"), r.get("mood"), r.get("stress")) == (630, 9, 8, 1, 1)
    until(merged, f"правки не слились: {t['psych'].day('a1', iso())} {t['doctor'].day('a1', iso())}")
    # повторное сохранение той же формы ничего не меняет
    t["doctor"].send({"op": "record.patch", "athlete": "a2", "day": iso(), "set": {"srpe": 247, "rpe": 7, "sessions": 2}})
    sync(coach)
    coach.p.wait_for_timeout(500)
    before = t["doctor"].state()["records"]
    coach.p.click('[data-action="team-load"]')
    coach.p.click('#modal-root button[type="submit"]')
    coach.p.wait_for_selector("#modal-root", state="detached")
    coach.p.wait_for_timeout(600)
    assert t["doctor"].state()["records"] == before, "нетронутые строки «Нагрузки дня» не должны меняться"
    # психолог не видит нагрузку и не может её внести
    psy = t.open(b, "psych", "/app#/overview")
    assert psy.p.locator('[data-action="team-load"]').count() == 0
    close(doc, coach, psy)


@test
def edits_survive_lost_connection(b):
    """Связь пропала: правка остаётся на экране, ждёт в браузере и уходит после перезагрузки."""
    t = Team(staff=("admin", "doctor"))
    pg = t.open(b, "doctor", "/app#/athletes")

    def load(rpe: str) -> None:
        pg.p.click('[data-action="team-load"]')
        pg.p.fill('[data-tl-rpe="a1"]', rpe); pg.p.fill('[data-tl-min="a1"]', "60")
        pg.p.click('#modal-root button[type="submit"]')
        pg.p.wait_for_selector("#modal-root", state="detached")

    WEB.api_down = True
    load("5")
    wait_text(pg, "#sync-pill", "Нет связи с сервером. 1 правка сохранена")
    expect(pg, "http 502")
    # перезагрузка без сервера: данных нет, но сказано, что правки целы
    pg.p.reload()
    wait_text(pg, "#welcome", "Правки, которые не успели отправиться, сохранены")
    expect(pg, "http 502")
    WEB.api_down = False
    pg.p.click('#wc-form button[type="submit"]')
    ready(pg)
    until(lambda: t["doctor"].day("a1", iso()).get("srpe") == 300, "правка не ушла после восстановления связи")
    until(lambda: pg.p.evaluate("Object.keys(localStorage).filter(k => k.indexOf('asp_out') === 0).length") == 0, "очередь не очистилась")
    assert pg.p.locator("#sync-pill").count() == 0
    close(pg)


@test
def session_ends_politely(b):
    """Сеанс закончился: страница очищается, но недописанная форма не пропадает."""
    t = Team(staff=("admin", "doctor"))
    pg = t.open(b, "doctor", "/app#/twin/a1")
    pg.p.click('[data-action="checkin"]')
    pg.p.fill("#ci-note", "важное наблюдение")
    sql("DELETE FROM sessions")
    sync(pg)
    pg.p.wait_for_timeout(700)
    assert pg.p.input_value("#ci-note") == "важное наблюдение", "форму закрыли под руками"
    pg.p.click('#ci-form button[type="submit"]')
    pg.p.wait_for_selector("#si-email")
    assert "Сеанс закончился" in pg.text("#welcome") and "правка" in pg.text("#welcome") and "Асанов" not in pg.p.content()
    expect(pg, "http 401")
    ready(sign_in(pg, t["doctor"].email))
    person = Person(t["doctor"].email, t.id)
    person.call("POST", "/session", {"email": person.email, "password": PASS})
    until(lambda: person.day("a1", iso()).get("note") == "важное наблюдение", "правка не дошла после входа")
    close(pg)


@test
def moves_team_from_browser(b):
    """Команда, которая велась в браузере, переносится целиком — с замерами браслета, без перезаписи."""
    t = Team(staff=("admin", "doctor"), athletes=())
    band = {"hr": 61, "hrv": 48, "ts": 1.7e12, "device": "E500", "day": {"steps": 8000, "restingHr": 52}, "ecg": {"hr": 60, "assessment": {"stress": 20, "rhythm": [{"code": 0, "level": 1}]}}}
    local = {"v": 1, "team": {"name": "Из браузера", "sport": "Футбол", "created": 1, "id": "old-team", "key": "k" * 43},
             "athletes": [{"id": "p1", "name": "Перенесённый", "pos": "вратарь", "num": 3}, {"id": "p2", "name": "Второй", "pos": "", "num": None}],
             "records": {"p1": {iso(2): {"readiness": 7, "srpe": 400, "band": band}, iso(3): {"mood": 4}}}, "consents": {"p1": {"health": True}}, "staff": {"doctor": "Имя"}}
    pg = Page(b, no_profile=True)
    pg.ctx.add_init_script(f"if (!localStorage.getItem('asp_pilot_v1') && !sessionStorage.getItem('seeded')) {{ sessionStorage.setItem('seeded', '1'); localStorage.setItem('asp_pilot_v1', {json.dumps(json.dumps(local, ensure_ascii=False))}); }}")
    pg.go("/app", 200)
    assert "Перенесённый" not in pg.p.content()
    ready(sign_in(pg, t["doctor"].email))
    pg.p.click('[data-srv="import"]')
    wait_text(pg, "#modal-root", "«Из браузера» — в этом браузере")
    pg.p.click("#im-local")
    wait_text(pg, "#bk-out", "Готово.")
    pg.p.click("#im-forget")
    assert pg.p.evaluate("localStorage.getItem('asp_pilot_v1')") is None
    wait_text(pg, "#view", "Перенесённый")
    rec = t["doctor"].day("p1", iso(2))
    assert rec["readiness"] == 7 and rec["band"]["day"]["steps"] == 8000 and rec["band"]["ecg"]["assessment"]["stress"] == 20 and rec["band"]["device"] == "E500", rec
    assert t["admin"].state()["consents"]["p1"]["health"] is True
    # файл резервной копии: то, что уже есть на сервере, не меняется
    local["records"]["p1"][iso(2)]["readiness"] = 1
    local["records"]["p1"][iso(4)] = {"readiness": 5}
    f = Path(tempfile.mkdtemp()) / "copy.json"
    f.write_text(json.dumps({**local, "app": "ai-sports-pilot"}, ensure_ascii=False), encoding="utf-8")
    pg.go("/app#/settings", 200)
    pg.p.click('[data-srv="import"]')
    pg.p.set_input_files("#bk-file", str(f))
    wait_text(pg, "#bk-out", "не изменены")
    assert t["doctor"].day("p1", iso(2))["readiness"] == 7 and t["doctor"].day("p1", iso(4))["readiness"] == 5
    close(pg)


@test
def demo_without_account(b):
    """Демо открывается без входа и ничего не отправляет; из него можно войти в команду и вернуться."""
    t = Team(staff=("admin", "coach"))
    pg = Page(b, no_profile=True)
    calls: list[str] = []
    pg.p.on("request", lambda r: calls.append(r.method + " " + r.url[len(BASE):]) if "/api/" in r.url else None)
    pg.go("/app", 200)
    pg.p.click('[data-srv="guest"]')
    ready(pg)
    assert "вымышленные" in pg.text("#tc-sub") and "Асанов" not in pg.p.content()
    calls.clear()
    pg.p.click('[data-action="checkin"]') if pg.p.locator('[data-action="checkin"]').count() else pg.go("/app#/twin", 200).p.click('[data-action="checkin"]')
    pg.p.click('#ci-form button[type="submit"]')
    wait_text(pg, ".toasts", "Чек-ин сохранён")
    for page in ("overview", "athletes", "admin", "settings", "help"):
        pg.go(f"/app#/{page}", 150)
        assert "Не удалось отобразить" not in pg.text()
    assert calls == [], calls
    pg.p.reload()
    ready(pg)
    # вход из демо и возврат
    pg.p.click('[data-action="workspace"]')
    pg.p.click('.popover [data-srv="signin"]')
    ready(sign_in(pg, t["coach"].email))
    assert pg.text("#tc-name") == t.name
    pg.p.click('[data-action="workspace"]')
    pg.p.click('.popover [data-srv="demo"]')
    until(lambda: "Демо" in pg.text("#tc-name"), "не переключилось на демо")
    pg.p.click('[data-action="workspace"]')
    pg.p.click('.popover [data-srv="team"]')
    until(lambda: pg.text("#tc-name") == t.name, "не вернулось в команду")
    close(pg)


@test
def journal_edits_and_deletion(b):
    """Журнал записей: правка, перенос на другой день вместе со скрытыми полями, удаление; удаление спортсмена."""
    t = Team()
    t["psych"].send({"op": "record.patch", "athlete": "a1", "day": iso(3), "set": {"readiness": 6, "mood": 2}},
                    {"op": "record.patch", "athlete": "a1", "day": iso(5), "set": {"readiness": 5}})
    pg = t.open(b, "coach", "/app#/twin/a1")
    edit = f'[data-jid="a1"][data-jedit="{iso(3)}"]'
    pg.p.click(edit)
    assert pg.p.locator("#je-mood, #je-note").count() == 0
    # занятый день не затирается
    pg.p.fill('#modal-root input[type="date"]', iso(5))
    pg.p.click('#modal-root button[type="submit"]')
    wait_text(pg, "#modal-root", "За эту дату уже есть запись")
    pg.p.fill('#modal-root input[type="date"]', iso(4))
    pg.p.click('#modal-root button[type="submit"]')
    pg.p.wait_for_selector("#modal-root", state="detached")
    until(lambda: t["psych"].day("a1", iso(4)).get("mood") == 2 and not t["psych"].day("a1", iso(3)), "день перенёсся не целиком")
    pg.p.click(f'[data-jid="a1"][data-jdel="{iso(4)}"]')
    assert "других" in pg.text("#modal-root") or "другие" in pg.text("#modal-root")
    pg.p.click('#modal-root .btn-danger')
    until(lambda: not t["psych"].day("a1", iso(4)), "день не удалился")
    # тренер удалить спортсмена не может, врач — может, с подтверждением
    pg.go("/app#/athletes", 200)
    pg.p.click('tr[data-open="a1"]')
    assert pg.p.locator("#drawer-root [data-remove]").count() == 0
    doc = t.open(b, "doctor", "/app#/athletes")
    doc.p.click('tr[data-open="a1"]')
    doc.p.click("#drawer-root [data-remove]")
    assert "Удалить Асанов" in doc.text("#modal-root")
    doc.p.click('#modal-root button[type="submit"]')
    until(lambda: [a["id"] for a in t["doctor"].state()["athletes"]] == ["a2"], "спортсмен не удалился")
    close(pg, doc)


@test
def no_statistics_no_question(b):
    """На сайте с сервером статистики нет: баннер сам не появляется, «Настройки cookie» это объясняют."""
    ctx = b.new_context(viewport={"width": 1440, "height": 960})
    p = ctx.new_page()
    asked: list[str] = []
    p.on("request", lambda r: asked.append(r.url) if "/_vercel/" in r.url else None)
    for path in ("/", "/cookies"):
        p.goto(BASE + path)
        p.wait_for_timeout(1500)
        assert p.locator(".cookie").count() == 0, path
    p.click("[data-cookie-reset]")
    p.wait_for_selector(".cookie.show")
    text = p.inner_text(".cookie")
    assert "Статистики посещений и рекламы на этом сайте нет" in text and p.locator("#cookie-analytics").count() == 0, text
    until(lambda: p.evaluate("document.activeElement.textContent") == "Понятно", "фокус должен перейти на кнопку")
    p.keyboard.press("Enter")
    p.wait_for_selector(".cookie.show", state="detached")
    assert p.evaluate("localStorage.getItem('asp_consent')") is None and asked == [], asked
    ctx.close()


# ------------------------------------------------------------------ приложение
STUBS = {  # вместо модулей телефона: защищённое хранилище — в памяти
    "expo-secure-store": """const saved = exports.saved = new Map();
exports.getItemAsync = async k => saved.get(k) ?? null;
exports.setItemAsync = async (k, v) => void saved.set(k, v);
exports.deleteItemAsync = async k => void saved.delete(k);""",
    "react-native": "exports.Platform = { OS: 'ios' };",
}


@test
def app_client_works(b):
    """Готовый файл для приложения (backend/app-client.ts) делает всё, что обещает backend/APP.md."""
    out = backend("-m", "aisports", "add-team", "--name", "Проба", "--admin-name", NAMES["admin"],
                  "--admin-email", f"demo-{secrets.token_hex(3)}@team.test", "--roles", "admin,doctor,coach", "--demo")
    boss = Person("").redeem(re.search(r"#join=(\S+)", out)[1])
    codes = boss.call("POST", f"/teams/{boss.team}/app-codes", {"athletes": ["demo-12"]})
    given = {"team": boss.team, "athlete": codes["demo-12"]["code"], "doctor": boss.call("POST", "/session/phone")["code"],
             "lab": json.loads((ROOT / "tests" / "fixtures" / "e500lab-history-sample.json").read_text(encoding="utf-8"))}
    with tempfile.TemporaryDirectory() as tmp:
        data = Path(tmp) / "mobile" / "src" / "data"
        data.mkdir(parents=True)
        shutil.copy(ROOT / "backend" / "app-client.ts", data / "server.ts")
        for name in ("models.js", "model.js", "data.js", "asp-server.js", "band.js"):
            shutil.copy(ROOT / name, tmp)
        for name, code in STUBS.items():
            module = Path(tmp) / "mobile" / "node_modules" / name
            module.mkdir(parents=True)
            (module / "index.js").write_text(code, encoding="utf-8")
        node = next((Path(playwright.__file__).parent / "driver").glob("node*"))  # системный Node бывает без поддержки .ts
        run = subprocess.run([node, ROOT / "tests" / "app_client.mjs", tmp, json.dumps(given)],
                             env={**os.environ, "EXPO_PUBLIC_API_URL": BASE}, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-3000:]
    # что осталось на сервере после отзыва согласия: ответы целы, врач видит всё, тренировка записана за вчера
    today, yesterday = boss.day("demo-12", iso()), boss.day("demo-12", iso(1))
    assert today["note"] == "Спал хорошо" and today["band"]["ecg"]["assessment"]["heartRisk"] == 7, today
    assert (yesterday["srpe"], yesterday["rpe"], yesterday["sessions"]) == (630, 7, 1), yesterday
    assert boss.state()["consents"]["demo-12"]["health"] is False


# ------------------------------------------------------------------ доступность (axe-core, обе темы)
def filled_team() -> Team:
    t = Team()
    days = range(40)
    t["psych"].send(*[{"op": "record.patch", "athlete": "a1", "day": iso(i), "set": {"readiness": 4 + i % 5, "fatigue": 2 + i % 3, "soreness": 3, "sleep_quality": 4, "mood": 2 + i % 3, "stress": 2 + i % 2, "sleep_hours": 7.5, "note": "Плохо спал" if i == 0 else None}} for i in days])
    t["doctor"].send(*[{"op": "record.patch", "athlete": "a1", "day": iso(i), "set": {"srpe": 300 + 20 * (i % 7), "rpe": 5, "sessions": 1}} for i in days])
    t["admin"].send({"op": "consent.set", "athlete": "a1", "kind": "coach", "given": True})
    return t


def axe(pg: Page, screen: str) -> None:
    """Экран без нарушений WCAG 2.1 AA — и без предупреждений — в светлой и тёмной теме."""
    code = a11y.axe_source()
    if code is None:
        return
    pg.p.emulate_media(reduced_motion="reduce")
    for theme in ("light", "dark"):
        pg.p.evaluate("t => document.documentElement.setAttribute('data-theme', t)", theme)
        pg.p.wait_for_timeout(350)
        pg.p.evaluate(code + ";0")
        found = pg.p.evaluate("tags => axe.run(document, {runOnly: {type: 'tag', values: tags}})", a11y.TAGS)["violations"]
        assert not found, f"{screen} [{theme}]: " + "; ".join(f"{v['id']} — {n['html'][:150]} {n.get('failureSummary', '')[:200]}" for v in found for n in v["nodes"][:3])
    pg.p.evaluate("document.documentElement.setAttribute('data-theme', 'light')")


@test
def accessible_entrance(b):
    """Вход, личная ссылка и «нет связи» — на компьютере и на телефоне."""
    link = Team.create("Новая", f"a11y-{secrets.token_hex(3)}@team.test")
    for mobile in (False, True):
        kind = "телефон" if mobile else "компьютер"
        pg = Page(b, mobile=mobile, no_profile=True).go("/app", 300)
        pg.p.wait_for_selector("#si-email")
        pg.p.wait_for_timeout(200)
        assert pg.p.evaluate("document.activeElement.id") == ("wc-title" if mobile else "si-email")
        assert pg.p.evaluate("document.getElementById('wc-title').getBoundingClientRect().top") > 0, "заголовок должен быть на экране"
        pg.p.click('#wc-form button[type="submit"]')
        wait_text(pg, "#welcome [data-err]", "Введите почту")
        axe(pg, f"вход, {kind}")
        pg.p.goto("about:blank")
        pg.p.goto(link)
        pg.p.wait_for_selector("#jn-pass")
        axe(pg, f"личная ссылка, {kind}")
        WEB.api_down = True
        pg.p.goto(BASE + "/app")
        wait_text(pg, "#welcome", "Нет связи с сервером")
        axe(pg, f"нет связи, {kind}")
        WEB.api_down = False
        expect(pg, "http 502")
        close(pg)


@test
def accessible_admin(b):
    """Экраны администратора: сотрудники, окна, пустая команда, телефон."""
    t = filled_team()
    pg = t.open(b, "admin")
    wait_text(pg, "#view", NAMES["coach"])
    axe(pg, "администрирование")
    pg.p.click('[data-srv="member-add"]')
    pg.p.click('#modal-root button[type="submit"]')
    wait_text(pg, "#modal-root [data-err]", "имя")
    axe(pg, "новый сотрудник")
    pg.p.keyboard.press("Escape")
    pg.p.locator("#view tr", has_text=NAMES["coach"]).locator('[data-srv="member-link"]').click()
    if pg.p.locator("#ln-url").count() == 0:
        pg.p.click('#modal-root button[type="submit"]')
    pg.p.wait_for_selector("#ln-url")
    axe(pg, "одноразовая ссылка")
    pg.p.keyboard.press("Escape")
    pg.go("/app#/settings", 200)
    axe(pg, "настройки администратора")
    # согласия из приложения: дано, нужен родитель, отозвано
    codes = t["doctor"].call("POST", f"/teams/{t.id}/app-codes", {"athletes": ["a1", "a2"]})
    adult, minor = (Phone(codes[a]["code"]) for a in ("a1", "a2"))
    adult.consent()
    minor.consent(adult=False)
    pg.go("/app#/admin", 200)
    sync(pg)
    for athlete, text in (("a1", "спортсмен дал в приложении"), ("a2", "ему нет 18 лет")):
        pg.p.select_option("#consent-select", athlete)
        wait_text(pg, "#view", text)
        axe(pg, f"согласия: {text}")
    adult.consent(personal=False, health=False)
    pg.p.select_option("#consent-select", "a1")
    sync(pg)
    wait_text(pg, "#view", "отозвал согласие в приложении")
    axe(pg, "согласие отозвано")
    small = t.open(b, "admin", mobile=True)
    wait_text(small, "#view", NAMES["coach"])
    axe(small, "администрирование, телефон")
    empty = Team(staff=("admin", "doctor"), athletes=())
    first = empty.open(b, "admin")
    first.p.wait_for_selector("#srv-roster")
    axe(first, "пустая команда")
    close(pg, small, first)


def sections(b, t: Team, role: str, *pages: str) -> Page:
    pg = t.open(b, role)
    for page in pages:
        pg.go(f"/app#/{page}", 200)
        axe(pg, f"{role} · {page}")
    return pg


@test
def accessible_staff_pages(b):
    """Разделы врача и строка «нет связи»."""
    pg = sections(b, filled_team(), "doctor", "overview", "athletes", "twin/a1", "medical", "recommendations", "settings", "help")
    WEB.api_down = True
    sync(pg)
    pg.p.wait_for_selector("#sync-pill")
    axe(pg, "нет связи")
    WEB.api_down = False
    expect(pg, "http 502")
    close(pg)


@test
def accessible_coach_and_psychologist(b):
    """Разделы, которые у тренера и психолога выглядят иначе, чем у врача."""
    t = filled_team()
    close(sections(b, t, "coach", "twin/a1", "reports"), sections(b, t, "psych", "overview", "twin/a1"))


@test
def accessible_athlete_windows(b):
    """Окна спортсмена: чек-ин, ссылка, решение, код, запись, карточка; перенос команды."""
    pg = filled_team().open(b, "doctor", "/app#/twin/a1")
    for button, name in (('[data-action="checkin"]', "чек-ин"), ('[data-action="athlete-link"]', "ссылка спортсмена"), ('[data-srv="clearance"]', "решение на день"), ('[data-srv="phones"]', "код для приложения"), (f'[data-jedit="{iso(1)}"]', "запись журнала"), (f'[data-jdel="{iso(1)}"]', "удаление записи")):
        pg.p.click(button)
        pg.p.wait_for_selector("#modal-root")
        pg.p.wait_for_timeout(300)
        axe(pg, name)
        pg.p.keyboard.press("Escape")
    pg.go("/app#/settings", 200)
    pg.p.click('[data-srv="import"]')
    axe(pg, "перенос команды")
    pg.p.keyboard.press("Escape")
    pg.go("/app#/athletes", 200)
    pg.p.click('tr[data-open="a1"]')
    axe(pg, "карточка спортсмена")
    pg.p.keyboard.press("Escape")
    close(pg)


@test
def accessible_app_windows(b):
    """Окна приложения: коды команды, подключённые телефоны, свой телефон."""
    pg = filled_team().open(b, "doctor", "/app#/settings")
    pg.p.click('[data-srv="phones"]')
    pg.p.click('[data-ph="all"]')
    code = code_in(pg, "Асанов")
    axe(pg, "коды для всей команды")
    Phone(code)
    pg.p.keyboard.press("Escape")
    pg.p.click('[data-srv="phones"]')
    wait_text(pg, "#ph-list", "iPhone 15 · на связи сегодня")
    axe(pg, "телефоны команды")
    pg.p.keyboard.press("Escape")
    for shown in ("Телефон не подключён", "Pixel 9"):
        pg.p.click('[data-action="profile"]')
        pg.p.click('[data-srv="own-phone"]')
        wait_text(pg, "#op-box", shown)
        axe(pg, f"свой телефон: {shown}")
        pg.p.click("#op-code")
        code = code_in(pg)
        axe(pg, "код для своего телефона")
        Phone(code, "Pixel 9")
        pg.p.keyboard.press("Escape")
    close(pg)


@test
def accessible_phone(b):
    """Страница чек-ина на телефоне: форма, ожидание связи, отправленный ответ."""
    t = Team(staff=("admin", "psych"))
    ph = Page(b, mobile=True, no_profile=True)
    ph.go("/checkin#" + t["psych"].call("POST", f"/teams/{t.id}/invites", {"athletes": ["a1"]})[0]["hash"], 300)
    axe(ph, "форма чек-ина")
    ph.p.click('[data-scale="readiness"] button[data-v="7"]')
    ph.ctx.set_offline(True)
    ph.p.click("#ci-submit")
    wait_text(ph, "#ci-done", "Нет связи")
    axe(ph, "ответ ждёт связи")
    ph.ctx.set_offline(False)
    wait_text(ph, "#ci-done", "Ответ отправлен")
    axe(ph, "ответ отправлен")
    close(ph)


if __name__ == "__main__":
    for _ in range(100):
        try:
            Person("").call("GET", "/health")
            break
        except urllib.error.HTTPError:
            if API.poll() is not None:
                sys.exit("API не запустился, см. ошибку выше")
            time.sleep(0.1)
    e2e.main()
