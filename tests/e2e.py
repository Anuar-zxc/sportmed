"""Сквозные тесты AI Sports в настоящем браузере (Playwright + Chromium).

Запуск:  python tests/e2e.py            — все тесты
         python tests/e2e.py pilot      — только тесты, в имени которых есть «pilot»
Сервер поднимается сам и отдаёт заголовки из vercel.json (CSP и т. д.), как в продакшене.
Зависимость одна: pip install playwright && python -m playwright install chromium
"""
from __future__ import annotations

import json
import os
import re
import sys
import tempfile
import time
import traceback
import urllib.parse
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server  # noqa: E402

if os.environ.get("E2E_BASE"):  # прогон против развёрнутого сайта: E2E_BASE=https://sportmed-eight.vercel.app
    SRV, BASE = None, os.environ["E2E_BASE"].rstrip("/")
else:
    SRV, BASE = server.start(0)
EXE = os.environ.get("PW_CHROMIUM") or (("/opt/pw-browsers/chromium") if Path("/opt/pw-browsers/chromium").exists() else None)

TESTS = []
ROUTE_READY = """(p) => {
  const sel = '[data-route="' + p + '"]';
  return !document.querySelector(sel) || !!document.querySelector(sel + '[aria-current="page"]');
}"""
OPEN = []  # открытые страницы — для скриншота при падении
ART = Path(__file__).resolve().parent / "artifacts"


def test(fn):
    TESTS.append(fn)
    return fn


CONSENT_JS = "try{localStorage.getItem('asp_consent')||localStorage.setItem('asp_consent',JSON.stringify({v:2,necessary:true,analytics:false,ts:Date.now()}))}catch(e){}"

class Page:
    """Страница с учётом ошибок: любая ошибка JS или нарушение CSP валит тест."""

    def __init__(self, browser, mobile=False, no_profile=False):
        opts = dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True) if mobile else dict(viewport={"width": 1440, "height": 960})
        self.ctx = browser.new_context(accept_downloads=True, **opts)
        # согласие на cookie заранее — баннер не перекрывает кнопки
        self.ctx.add_init_script(CONSENT_JS)
        if not no_profile:  # профиль специалиста уже введён — иначе кабинет показывает экран входа
            self.ctx.add_init_script("try{var s=JSON.parse(localStorage.getItem('asp_app_v1')||'{}');if(!s.profile){s.profile={name:'Тест Тестов',role:'doctor',ts:1};s.ui=2;s.theme='light';localStorage.setItem('asp_app_v1',JSON.stringify(s))}}catch(e){}")
        self.p = self.ctx.new_page()
        OPEN.append(self)
        self.errors = []
        self.p.on("pageerror", lambda e: self.errors.append("pageerror: " + str(e)))
        self.p.on("console", self._console)
        self.p.on("response", self._response)

    def _response(self, r):
        u = r.url
        if r.status >= 400 and u.startswith(BASE) and "/gf/" not in u and "/nope-404" not in u and "/_vercel/" not in u:
            self.errors.append(f"http {r.status}: {u[len(BASE):]}")

    def _console(self, m):
        if m.type != "error":
            return
        t = m.text
        # шрифты /gf/ проксируются только на Vercel; HTTP-ошибки ловит _response
        if "Failed to load resource" in t:
            return
        self.errors.append("console: " + t)

    def go(self, path, wait=500):
        self.p.goto(BASE + path)
        self.p.wait_for_load_state("domcontentloaded")
        if "#/" in path:  # смена только «#» не перезагружает страницу — ждём, пока роутер отрисует раздел
            page = path.split("#/")[1].split("/")[0]
            self.p.wait_for_function(ROUTE_READY, arg=page, timeout=10000)
        self.p.wait_for_timeout(wait)
        return self

    def text(self, sel="#view"):
        return self.p.inner_text(sel)

    def check_clean(self):
        assert not self.errors, "ошибки в консоли:\n  " + "\n  ".join(self.errors[:10])

    def close(self):
        if self in OPEN:
            OPEN.remove(self)
        self.ctx.close()


def create_pilot(pg: Page, roster="Спортсмен A; нападающий; 7\nСпортсмен B; вратарь; 1"):
    pg.go("/app#/settings")
    pg.p.click('[data-action="pilot-create"]')
    pg.p.fill("#pw-name", "Тестовая команда")
    pg.p.fill("#pw-roster", roster)
    pg.p.click('#pw-form button[type="submit"]')
    pg.p.wait_for_function("() => !!document.getElementById('tc-name') && document.getElementById('tc-name').textContent.indexOf('Тестовая команда') >= 0", timeout=10000)
    pg.p.wait_for_selector("#modal-root .modal", state="detached", timeout=10000) if pg.p.locator("#modal-root .modal").count() else None


def make_reply(browser, invite, readiness="3"):
    ph = Page(browser, mobile=True)
    ph.p.goto(invite)
    ph.p.wait_for_timeout(400)
    assert "#" not in ph.p.url, "ключ должен убираться из адресной строки"
    ph.p.click(f'[data-scale="readiness"] button[data-v="{readiness}"]')
    ph.p.click('[data-scale="fatigue"] button[data-v="4"]')
    ph.p.fill("#ci-sleeph", "7,5")
    ph.p.fill("#ci-rpe", "6")
    ph.p.fill("#ci-dur", "80")
    ph.p.click("#ci-submit")
    ph.p.wait_for_timeout(500)
    href = ph.p.get_attribute("#ci-tg", "href")
    reply = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)["url"][0]
    ph.check_clean()
    ph.close()
    return reply


# ------------------------------------------------------------------ тесты

@test
def landing_and_legal_pages(b):
    pg = Page(b)
    for path, must in [("/", "AI Sports"), ("/privacy", "Редакция"), ("/terms", "Редакция"), ("/cookies", "asp_pilot_v1"), ("/consent", "Редакция"), ("/nope-404", "")]:
        pg.go(path, 300)
        if must:
            assert must in pg.text("body"), f"{path}: нет «{must}»"
    pg.check_clean()
    pg.close()


@test
def science_and_journal_pages(b):
    """«Наука» и журнал: каждая ссылка на источник ведёт в список, источники пронумерованы по порядку,
    у каждого есть DOI, разметка schema.org читается, внутренние ссылки живые."""
    pg = Page(b)
    pages = ["/science", "/journal", "/journal/hrv", "/journal/overtraining", "/journal/acwr"]
    for path in pages:
        pg.go(path, 250)
        info = pg.p.evaluate("""() => {
          const cites = [...document.querySelectorAll('sup.cite a')].map(a => a.getAttribute('href'));
          const refs = [...document.querySelectorAll('ol.refs > li')];
          const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent));
          const firstSeen = []; cites.forEach(h => { if (!firstSeen.includes(h)) firstSeen.push(h); });
          return { cites, firstSeen, refIds: refs.map(r => '#' + r.id), doi: refs.every(r => r.querySelector('a[href^="https://doi.org/10."]')),
                   types: ld.flatMap(x => (x['@graph'] || [x]).map(n => n['@type'])), h1: document.querySelectorAll('h1').length,
                   links: [...document.querySelectorAll('main a[href^="/"]')].map(a => a.getAttribute('href').split('#')[0]) };
        }""")
        assert info["h1"] == 1, path
        assert "BreadcrumbList" in info["types"], (path, info["types"])
        if path != "/journal":
            assert info["cites"], path
            assert sorted(set(info["cites"])) == sorted(info["refIds"]), (path, "ссылки на источники и список не совпадают")
            assert info["firstSeen"] == info["refIds"], (path, "источники пронумерованы не по порядку упоминания")
            assert info["doi"], path
            assert "Article" in info["types"] and "FAQPage" in info["types"], (path, info["types"])
        for href in set(info["links"]) - {""}:
            if href.startswith(("/app", "/gf/")):
                continue
            st = pg.p.evaluate("(u) => fetch(u, {method: 'HEAD'}).then(r => r.status)", href)  # через браузер: тот же прокси, что у страницы
            assert st == 200, (path, href, st)
    assert pg.p.locator("ol.refs > li").count() >= 5
    pg.go("/science", 200)
    assert pg.p.locator("ol.refs > li").count() == 41
    pg.check_clean()
    pg.close()


@test
def demo_cabinet_all_pages_render(b):
    pg = Page(b)
    for page in ["overview", "athletes", "twin", "medical", "analytics", "models", "recs", "reports", "about", "admin", "settings", "help"]:
        pg.go("/app#/" + page, 350)
        v = pg.text()
        assert "Не удалось отобразить" not in v, page
        assert len(v) > 200, f"{page}: пустая страница"
    pg.check_clean()
    pg.close()


@test
def crypto_roundtrip_and_tamper(b):
    pg = Page(b).go("/checkin", 300)
    res = pg.p.evaluate("""async () => {
      const C = window.ASPCrypto, k = C.randomKey();
      const ak = await C.deriveAthleteKey(k, 'team1', 'ath1');
      const ak2 = await C.deriveAthleteKey(k, 'team1', 'ath2');
      const blob = await C.seal(ak, {x: 1, s: 'тест'}, C.aadFor('team1', 'ath1'));
      const back = await C.open(ak, blob, C.aadFor('team1', 'ath1'));
      let wrongAad = false, wrongKey = false;
      try { await C.open(ak, blob, C.aadFor('team1', 'ath2')); } catch (e) { wrongAad = true; }
      try { await C.open(ak2, blob, C.aadFor('team1', 'ath1')); } catch (e) { wrongKey = true; }
      const inv = C.parseInvite('#' + C.inviteHash('team1', 'ath1', ak, 'Имя'));
      return {back, wrongAad, wrongKey, distinct: ak !== ak2, inv};
    }""")
    assert res["back"] == {"x": 1, "s": "тест"}
    assert res["wrongAad"] and res["wrongKey"] and res["distinct"]
    assert res["inv"]["name"] == "Имя" and res["inv"]["athleteId"] == "ath1"
    # страница без приглашения показывает понятную ошибку
    assert "Ссылка не работает" in pg.text("body")
    pg.close()


@test
def pilot_checkin_link_full_flow(b):
    doc = Page(b)
    create_pilot(doc)
    doc.go("/app#/twin")
    doc.p.click('[data-action="athlete-link"]')
    doc.p.wait_for_timeout(400)
    invite = doc.p.input_value("#inv-url")
    assert "/checkin#v1." in invite
    assert doc.p.locator(".qr-box svg").count() == 1, "нет QR-кода"
    doc.p.keyboard.press("Escape")

    reply = make_reply(b, invite)
    assert "/app#ci=" in reply

    # врач открывает ответ
    doc.p.goto(reply)
    doc.p.wait_for_timeout(800)
    assert "1 ответ готов" in doc.text("#modal-root")
    doc.p.click("#rp-save")
    doc.p.wait_for_timeout(400)
    doc.go("/app#/twin")
    j = doc.text(".journal-table")
    assert "спортсмен" in j and "3/10" in j and "7,5 ч" in j, j

    # тот же ответ повторно — пропускается
    doc.p.goto(reply)
    doc.p.wait_for_timeout(800)
    assert "уже в журнале" in doc.text("#modal-root")
    doc.p.keyboard.press("Escape")

    # подделанный ответ — отклоняется
    bad = reply[:-6] + ("A" if reply[-6] != "A" else "B") + reply[-5:]
    doc.p.goto(bad)
    doc.p.wait_for_timeout(800)
    assert "Не удалось расшифровать" in doc.text("#modal-root")
    doc.p.keyboard.press("Escape")

    # пачка ответов из переписки: мусор игнорируется
    reply2 = make_reply(b, invite, readiness="8")
    doc.go("/app#/overview")
    doc.p.click('.page-actions [data-action="inbox"]')
    doc.p.fill("#ib-text", "сообщение\n" + reply2 + "\nещё текст https://example.com")
    doc.p.click("#ib-go")
    doc.p.wait_for_timeout(800)
    assert "1 ответ готов" in doc.text("#modal-root") and "заменит запись" in doc.text("#modal-root")
    doc.p.click("#rp-save")
    doc.p.wait_for_timeout(300)

    # смена ключа — старые ссылки перестают работать
    doc.go("/app#/settings")
    doc.p.click('[data-action="rotate-key"]')
    doc.p.click("#rk-go")
    doc.p.wait_for_timeout(300)
    doc.p.goto(reply2)
    doc.p.wait_for_timeout(800)
    assert "ключ был сменён" in doc.text("#modal-root")
    doc.check_clean()
    doc.close()


@test
def pilot_journal_edit_and_delete(b):
    pg = Page(b)
    create_pilot(pg)
    pg.go("/app#/twin")
    pg.p.click('.panel-head [data-jedit]')
    pg.p.wait_for_timeout(200)
    pg.p.fill("#je-readiness", "11")
    pg.p.click('#je-form button[type="submit"]')
    assert "от 0 до 10" in pg.text("#je-err")
    pg.p.fill("#je-readiness", "6")
    pg.p.fill("#je-fatigue", "2")
    pg.p.fill("#je-srpe", "450")
    pg.p.click('#je-form button[type="submit"]')
    pg.p.wait_for_timeout(300)
    j = pg.text(".journal-table")
    assert "6/10" in j and "2/5" in j and "450" in j and "правка" in j, j
    pg.p.click(".journal-table [data-jdel]")
    pg.p.wait_for_timeout(200)
    pg.p.click("#modal-root .btn-danger")
    pg.p.wait_for_timeout(300)
    assert pg.p.locator(".journal-table").count() == 0 or "6/10" not in pg.text(".journal-table")
    pg.check_clean()
    pg.close()


@test
def pilot_backup_encrypted_roundtrip(b):
    pg = Page(b)
    create_pilot(pg)
    pg.go("/app#/settings")
    pg.p.click('[data-action="pilot-backup"]')
    pg.p.fill("#bk-pass", "верный-пароль-123")
    with pg.p.expect_download() as dl:
        pg.p.click("#bk-save")
    path = Path(tempfile.mkdtemp()) / "backup.enc.json"
    dl.value.save_as(path)
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["enc"] == "AES-GCM" and "Спортсмен" not in path.read_text(encoding="utf-8"), "копия должна быть зашифрована"
    pg.p.keyboard.press("Escape")
    # новое устройство: данных нет — восстановление из окна «Моя команда»
    pg.p.evaluate("""() => { localStorage.removeItem('asp_pilot_v1'); const s = JSON.parse(localStorage.getItem('asp_app_v1') || '{}'); s.ws = 'demo'; localStorage.setItem('asp_app_v1', JSON.stringify(s)); }""")
    pg.go("/app#/settings")
    pg.p.reload()
    pg.p.wait_for_timeout(500)
    pg.p.click('[data-action="pilot-create"]')
    pg.p.click(".restore-box summary")
    pg.p.fill("#bk-restore-pass", "неверный")
    pg.p.set_input_files("#bk-file", str(path))
    pg.p.wait_for_timeout(1500)
    assert "проверьте пароль" in pg.text("#bk-out")
    pg.p.fill("#bk-restore-pass", "верный-пароль-123")
    pg.p.set_input_files("#bk-file", str(path))
    pg.p.wait_for_timeout(1500)
    pg.go("/app#/athletes")
    assert "Спортсмен A" in pg.text() and "Тестовая команда" in pg.text("#tc-name")
    # испорченный файл — понятная ошибка, данные не трогаются
    bad = Path(tempfile.mkdtemp()) / "bad.json"
    bad.write_text(json.dumps({"app": "ai-sports-pilot", "team": {"name": "X"}, "athletes": [{"id": "<img src=x>"}], "records": {}}), encoding="utf-8")
    pg.go("/app#/settings")
    pg.p.click('[data-action="pilot-backup"]')
    pg.p.set_input_files("#bk-file", str(bad))
    pg.p.wait_for_timeout(600)
    assert "повреждён" in pg.text("#bk-out")
    pg.p.keyboard.press("Escape")
    assert "Тестовая команда" in pg.text("#tc-name")
    pg.check_clean()
    pg.close()


@test
def pilot_staff_admin_and_consents(b):
    pg = Page(b)
    create_pilot(pg)
    pg.go("/app#/settings")
    pg.p.click('[data-action="staff"]')
    pg.p.fill("#st-doctor", "Ербол Сапаров")
    pg.p.click('#st-form button[type="submit"]')
    pg.p.wait_for_timeout(200)
    assert pg.text("#me-name") == "Ербол Сапаров" and pg.text("#me-initials") == "ЕС"
    pg.p.click('[data-role-set="admin"]')
    pg.go("/app#/admin")
    v = pg.text()
    assert "Безопасность и данные" in v and "demo.team" not in v and "Касымова" not in v
    pg.p.click('input[data-consent="health"]')
    pg.p.wait_for_timeout(200)
    assert "Согласие «Данные о здоровье»" in pg.text(".audit-list")
    pg.check_clean()
    pg.close()


@test
def print_report_and_offline(b):
    pg = Page(b)
    create_pilot(pg)
    pg.go("/app#/twin")
    pg.p.emulate_media(media="print")
    assert pg.p.is_visible(".print-head") and not pg.p.is_visible(".sidebar")
    pg.p.emulate_media(media="screen")
    pg.p.wait_for_function("() => navigator.serviceWorker.ready.then(() => true)", timeout=8000)
    pg.p.reload()
    pg.p.wait_for_timeout(800)
    pg.ctx.set_offline(True)
    pg.p.reload()
    pg.p.wait_for_timeout(800)
    assert "Цифровой двойник" in pg.text(), "кабинет должен открываться без сети"
    pg.ctx.set_offline(False)
    pg.close()


@test
def mobile_no_horizontal_scroll(b):
    pg = Page(b, mobile=True)
    for path in ["/", "/app#/overview", "/app#/twin", "/app#/settings", "/checkin", "/privacy"]:
        pg.go(path, 400)
        w = pg.p.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
        pg.p.evaluate("() => window.scrollTo(400, 0)")
        assert pg.p.evaluate("() => window.scrollX") == 0, f"{path}: горизонтальная прокрутка {w}"
    pg.check_clean()
    pg.close()


@test
def reports_pdf_and_csv(b):
    pg = Page(b).go("/app#/reports", 500)
    for k in ["team", "risk", "pilot"]:
        with pg.p.expect_download() as dl:
            pg.p.click(f'[data-pdf="{k}"]')
        path = Path(tempfile.mkdtemp()) / "r.pdf"
        dl.value.save_as(path)
        data = path.read_bytes()
        assert dl.value.suggested_filename.endswith(".pdf") and data.startswith(b"%PDF-1.4") and data.rstrip().endswith(b"%%EOF"), k
        assert data.count(b"/Type /Page ") >= 1 and len(data) > 50_000, k
        with pg.p.expect_download() as dl:
            pg.p.click(f'[data-download="{k}"]')
        assert dl.value.suggested_filename.endswith(".csv")
    # общее окно «Создать отчёт» (на страницах с данными; на самой странице отчётов кнопки нет): по умолчанию PDF
    assert pg.p.locator('[data-action="report"]').count() == 0
    pg.go("/app#/overview", 500)
    pg.p.click('[data-action="report"]')
    with pg.p.expect_download() as dl:
        pg.p.click("#rep-go")
    assert dl.value.suggested_filename.endswith(".pdf")
    pg.check_clean()
    pg.close()


@test
def welcome_sign_in_and_out(b):
    pg = Page(b, no_profile=True).go("/app#/overview", 600)
    assert pg.p.is_visible("#welcome") and "Добро пожаловать" in pg.text("#welcome")
    pg.p.click('[data-way="demo"]')  # без имени — ошибка
    assert "Укажите имя" in pg.text("#wc-err")
    pg.p.fill("#wc-name", "Ербол Сапаров")
    pg.p.click('label.wc-role:has-text("Главный тренер")')
    pg.p.click('[data-way="demo"]')
    pg.p.wait_for_selector("#welcome", state="detached", timeout=5000)
    assert pg.text("#me-name") == "Ербол Сапаров" and pg.text("#me-role") == "Главный тренер"
    pg.p.reload(); pg.p.wait_for_timeout(800)
    assert pg.p.locator("#welcome").count() == 0, "после входа экран приветствия не показывается"
    assert pg.p.locator(".today-main.mg b").count() >= 1 and pg.p.locator("canvas.live-canvas").count() == 1
    # выход
    pg.p.click('[data-action="profile"]'); pg.p.click('[data-action="signout"]'); pg.p.wait_for_timeout(300)
    assert pg.p.is_visible("#welcome")
    # вход с созданием команды открывает окно «Моя команда»
    pg.p.fill("#wc-name", "Айгерим Нурланова"); pg.p.click('[data-way="pilot"]'); pg.p.wait_for_timeout(900)
    assert pg.p.locator("#pw-form").count() == 1
    pg.check_clean()
    pg.close()


@test
def roles_menu_and_report_button(b):
    """Меню и обзор зависят от роли: психолог не видит риск травмы и аналитику, администратор попадает в свой раздел,
    кнопка «Создать отчёт» только там, где есть данные; «Как работает ИИ» — простыми словами, техника под раскрывашкой."""
    pg = Page(b).go("/app#/overview", 600)
    visible = lambda: pg.p.evaluate("() => [...document.querySelectorAll('.nav-item[data-route]')].filter(a => !a.hidden).map(a => a.dataset.route)")

    def as_role(role, hash_):  # смена роли в хранилище + полная загрузка с нужным адресом (смена одного «#» страницу не перезагружает)
        pg.p.evaluate("(r) => { const s = JSON.parse(localStorage.getItem('asp_app_v1')); s.role = r; localStorage.setItem('asp_app_v1', JSON.stringify(s)); }", role)
        pg.p.goto("about:blank")
        pg.p.goto(BASE + "/app#/" + hash_); pg.p.wait_for_load_state("domcontentloaded")
        pg.p.wait_for_function("() => document.querySelector('.nav-item[aria-current=\"page\"]')", timeout=10000); pg.p.wait_for_timeout(300)


@test
def statistics_only_after_consent(b):
    """Без сервера (Vercel): статистика загружается только после «Принять все» и отключается отказом."""
    ctx = b.new_context(viewport={"width": 1440, "height": 960})
    ctx.route("**/_vercel/**", lambda r: r.fulfill(status=200, content_type="application/javascript", body=""))
    p = ctx.new_page()
    asked = []
    p.on("request", lambda r: asked.append(r.url) if "/_vercel/" in r.url else None)
    saved = "() => JSON.parse(localStorage.getItem('asp_consent') || '{}').analytics"
    p.goto(BASE + "/")
    p.wait_for_selector(".cookie.show")
    assert "Vercel Web Analytics" in p.text_content(".cookie") and asked == [], "до ответа статистики быть не должно"
    p.click('.cookie [data-act="necessary"]')
    assert p.evaluate(saved) is False
    p.goto(BASE + "/cookies")
    p.wait_for_timeout(1500)
    assert p.locator(".cookie.show").count() == 0 and asked == [], "ответ уже дан: не спрашиваем и не считаем"
    p.click("[data-cookie-reset]")
    with p.expect_request("**/_vercel/insights/script.js"):
        p.click('.cookie.show [data-act="all"]')
    assert p.evaluate(saved) is True
    asked.clear()
    with p.expect_request("**/_vercel/insights/script.js"):
        p.goto(BASE + "/")
    # отзыв: страница перезагружается уже без статистики
    p.locator("[data-cookie-settings]").first.click()
    p.wait_for_selector(".cookie.show.expanded")
    asked.clear()
    with p.expect_navigation():
        p.click('.cookie [data-act="necessary"]')
    p.wait_for_timeout(1500)
    assert p.evaluate(saved) is False and asked == [], "после отказа статистики быть не должно"
    ctx.close()


@test
def landing_motion_and_banners(b):
    """Баннеры на месте; появление, счётчики и прогресс работают; при «уменьшении движения» всё видно сразу;
    нет горизонтальной прокрутки на планшете и ноутбуке."""
    pg = Page(b).go("/", 900)
    for sel in (".ribbons .r1 .track", "#band.band-dark .bd-img", ".shot-stage .shot", ".proof-stats", "#app .app-banner .device", ".cta-glow"):
        assert pg.p.locator(sel).count() >= 1, sel
    assert pg.p.locator(".rv").count() > 10, "элементы ниже экрана не подготовлены к появлению"
    h = pg.p.evaluate("document.documentElement.scrollHeight")
    for y in range(0, h, 700):
        pg.p.evaluate("(y) => window.scrollTo(0, y)", y); pg.p.wait_for_timeout(120)
    pg.p.wait_for_timeout(2600)
    assert pg.p.locator(".rv:not(.in)").count() == 0, "не появилось: " + str(pg.p.evaluate("[...document.querySelectorAll('.rv:not(.in)')].map(e => e.className + ' @' + Math.round(e.getBoundingClientRect().top + scrollY))"))
    assert pg.text(".proof-stats li:first-child b").replace("\u00a0", " ").strip() == "42 766"
    assert "×1,8" in pg.text(".proof-stats")
    assert pg.p.evaluate("getComputedStyle(document.querySelector('.read-progress i')).transform") != "none"
    assert pg.p.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "горизонтальная прокрутка"
    pg.check_clean()
    pg.close()
    # без движения: ничего не прячется, числа сразу финальные
    ctx = b.new_context(viewport={"width": 1280, "height": 860}, reduced_motion="reduce")
    ctx.add_init_script(CONSENT_JS)
    p = ctx.new_page(); p.goto(BASE + "/"); p.wait_for_timeout(500)
    assert p.locator(".rv").count() == 0
    assert "42" in p.inner_text(".proof-stats li:first-child b")
    ctx.close()
    for w in (768, 1024):
        ctx = b.new_context(viewport={"width": w, "height": 900}); ctx.add_init_script(CONSENT_JS)
        p = ctx.new_page(); p.goto(BASE + "/"); p.wait_for_timeout(500)
        assert p.evaluate("document.documentElement.scrollWidth") <= w, f"горизонтальная прокрутка на {w}px"
        ctx.close()


@test
def landing_sandbox(b):
    """«Попробуйте ИИ»: модели грузятся только у раздела, сценарии и ползунки меняют прогноз осмысленно."""
    pg = Page(b).go("/", 600)
    loaded = "() => performance.getEntriesByType('resource').some(e => e.name.endsWith('/models.js'))"
    assert not pg.p.evaluate(loaded), "модели загружены сразу, а не по мере прокрутки"
    pg.p.locator("#try").scroll_into_view_if_needed()
    pg.p.wait_for_function("() => document.querySelector('[data-sandbox].ready')", timeout=15000)
    num = lambda sel: float(pg.text(sel).replace("−", "-").replace(",", ".").split()[0])
    base = num('[data-o="ready"]')
    assert 6 < base < 8.5, base
    pg.p.click('[data-preset="heavy"]'); pg.p.wait_for_timeout(250)
    heavy = num('[data-o="ready"]')
    assert heavy < base - 1, (base, heavy)
    assert pg.p.get_attribute('[data-preset="heavy"]', "aria-pressed") == "true"
    assert "Нагрузка за 7 дней" in pg.text('[data-o="factors"]'), pg.text('[data-o="factors"]')
    pg.p.click('[data-preset="poorSleep"]'); pg.p.wait_for_timeout(250)
    rows = pg.p.evaluate("[...document.querySelectorAll('[data-o=\"groups\"] li')].map(li => li.innerText)")
    worst = min(rows, key=lambda r: float(r.split()[-1].replace("−", "-").replace(",", ".")))
    assert worst.startswith("Сон"), rows
    # клавиатура: стрелка на ползунке меняет значение и сбрасывает выбранный сценарий
    pg.p.click('[data-preset="normal"]'); pg.p.wait_for_timeout(200)
    pg.p.focus("#sx-sleepH")
    for _ in range(4):
        pg.p.keyboard.press("ArrowRight")
    pg.p.wait_for_timeout(250)
    assert num('[data-o="ready"]') > base, "больше сна — готовность должна вырасти"
    assert pg.p.locator('.sbx-presets [aria-pressed="true"]').count() == 0
    assert pg.p.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    pg.check_clean()
    pg.close()
    m = Page(b, mobile=True).go("/", 400)
    m.p.locator("#try").scroll_into_view_if_needed()
    m.p.wait_for_function("() => document.querySelector('[data-sandbox].ready')", timeout=15000)
    assert m.p.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "горизонтальная прокрутка на телефоне"
    m.check_clean()
    m.close()


@test
def landing_cost_calculator(b):
    """Калькулятор стоимости травм: значения по умолчанию UEFA, пересчёт от ползунков и валюты, сценарий."""
    pg = Page(b).go("/", 400)
    pg.p.locator("#cost").scroll_into_view_if_needed(); pg.p.wait_for_timeout(700)
    t = lambda k: pg.text('[data-r="%s"]' % k).replace("\u00a0", " ")
    assert t("cost") == "100 млн ₸", t("cost")
    assert t("inj") == "50" and t("days") == "1 000" and t("out") == "3,3", (t("inj"), t("days"), t("out"))
    assert pg.p.locator('[data-r="squad"] i').count() == 25 and pg.p.locator('[data-r="squad"] i.out').count() == 3
    assert "10 млн ₸" in t("save") and "100 игроко-дней" in t("save"), t("save")
    pg.p.evaluate("(() => { const i = document.getElementById('roi-players'); i.value = 30; i.dispatchEvent(new Event('input', {bubbles: true})); })()")
    pg.p.wait_for_timeout(700)
    assert t("inj") == "60" and pg.p.locator('[data-r="squad"] i').count() == 30
    pg.p.select_option("#roi-cur", "USD"); pg.p.wait_for_timeout(700)
    assert pg.p.input_value("#roi-cost") == "200" and t("cost").endswith("$"), t("cost")
    pg.p.fill("#roi-cost", "1000"); pg.p.wait_for_timeout(700)
    assert t("cost") == "1,2 млн $", t("cost")
    pg.p.focus("#roi-cut")
    for _ in range(2):
        pg.p.keyboard.press("ArrowRight")
    pg.p.wait_for_timeout(300)
    assert "20%" in pg.text('output[for="roi-cut"]') and "240 тыс. $" in t("save"), t("save")
    assert pg.p.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    pg.check_clean()
    pg.close()


@test
def landing_lead_form(b):
    """Заявка: ошибки у пустых полей, затем готовое письмо и запасной путь — копирование текста."""
    pg = Page(b).go("/", 300)
    pg.ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
    pg.p.locator("#contact").scroll_into_view_if_needed()
    pg.p.click("#lead-form button[type=submit]")
    assert pg.p.get_attribute("#f-name", "aria-invalid") == "true"
    assert pg.p.evaluate("document.activeElement.id") == "f-name"
    assert "согласие" in pg.text("#e-consent")
    pg.p.fill("#f-name", "Айгерим Тестова"); pg.p.fill("#f-org", "ФК Тест"); pg.p.fill("#f-email", "coach@example.org")
    pg.p.check("#f-consent")
    pg.p.click("#lead-form button[type=submit]"); pg.p.wait_for_timeout(300)
    assert "Письмо с заявкой готово" in pg.text("#form-status")
    assert pg.p.get_attribute("#form-status .fs-actions a", "href").startswith("mailto:")
    pg.p.click("#form-status .fs-actions button"); pg.p.wait_for_timeout(300)
    assert "Скопировано" in pg.text("#form-status .fs-done")
    clip = pg.p.evaluate("navigator.clipboard.readText()")
    assert "Тема: Заявка на пилот — ФК Тест" in clip and "coach@example.org" in clip and "Айгерим Тестова" in clip, clip
    pg.check_clean()
    pg.close()


FAKE_E500_JS = r"""
(() => {
  // Имитация браслета E500: отвечает теми же пакетами, что настоящий браслет прислал 18.11.2026
  const H = s => Uint8Array.from(s.match(/../g).map(x => parseInt(x, 16)));
  const listeners = [];
  window.__bandTx = [];
  let hrTimer = null, spTimer = null, ecgTimer = null, k = 0;
  function push(hexs) { const v = H(hexs.padEnd(40, '0')); const dv = new DataView(v.buffer); setTimeout(() => listeners.forEach(f => f({ target: { value: dv } })), 40); }
  const notify = { addEventListener: (t, f) => listeners.push(f), removeEventListener: (t, f) => { const i = listeners.indexOf(f); if (i > -1) listeners.splice(i, 1); }, startNotifications: () => Promise.resolve() };
  // История (DF): записи «тег-длина-значение» блоками по 20-байтным пакетам, CRC-16/MODBUS — как у E500
  function crc(a) { let c = 0xFFFF; for (const x of a) { c ^= x; for (let j = 0; j < 8; j++) c = c & 1 ? (c >>> 1) ^ 0xA001 : c >>> 1; } return c & 0xFFFF; }
  const toHex = a => a.map(n => n.toString(16).padStart(2, '0')).join('');
  function rec(d, h, m, o) {
    const hrv = [0]; for (let i = 0; i < 50; i++) hrv.push(o.hrv ? 60 + (i % 2 ? 4 : 0) : 0xFF);
    const sp = [o.spo2 || 0, 0, 0, 0, 0]; while (sp.length < 30) sp.push(0);
    let r = [0xB1, 4, d.getMonth() + 1, d.getDate(), h, m, 0xB2, 10, (o.steps || 0) >> 8, (o.steps || 0) & 255, 0, 0, 0, 0, 0, 0, 0x33, 1, 0xB4, 5, o.hr || 0, 0, 0, 0, 0, 0xB7, 51].concat(hrv, [0xB9, 30], sp);
    if (o.temp) { const t = Math.round(o.temp * 10); r = r.concat([0xC3, 4, 0x5e, 0x01, t & 255, t >> 8]); }
    return r;
  }
  function historyDay(day) {
    const d = new Date(); d.setDate(d.getDate() - day);
    const recs = [];
    if (day === 1) {
      for (let i = 0; i < 42; i++) { const h = Math.floor(i / 6), m = (i % 6) * 10; recs.push(rec(d, h, m, { hr: h === 5 && m === 0 ? 190 : 52 + (i % 4), spo2: 96 + (i % 2), hrv: true, temp: 36.4 })); }
      for (let i = 0; i < 6; i++) recs.push(rec(d, 10, i * 10, { steps: 800, hr: 95 }));
    }
    let n = 0;
    recs.forEach(r => {
      n++;
      const c = crc(r), parts = Math.ceil(r.length / 16);
      push(toHex([0xDF, n & 255, n >> 8, 0, recs.length & 255, recs.length >> 8, parts, day, 0, 0, r.length, c & 255, c >> 8, 20]));
      for (let p = 0; p < parts; p++) push(toHex([0xDF, n & 255, n >> 8, p + 1].concat(r.slice(p * 16, p * 16 + 16))));
    });
    push('dfffff01');
  }
  const settings = { 0: 'b802010101010000000002020200000002000000', 1: 'b802000002010002000201020101000000000001' };
  const write = { writeValueWithResponse: (b) => {
    const x = Array.from(b).map(n => n.toString(16).padStart(2, '0')).join(''); window.__bandTx.push(x);
    if (b[0] === 0xA1) ['a701000202020100061401020000000100060301', 'a700030400030000030005010001020b05000102', 'a702000100000105010000000100000401020203', 'a702010000000000000000000001000000000004', settings[0], settings[1], 'a10000061729007305000001890a2ceafd0c0000'].forEach(push);
    if (b[0] === 0xB8 && b[1] === 1) { settings[b[19]] = 'b802' + x.slice(4); push(x); }   // браслет подтверждает запись тем же пакетом
    if (b[0] === 0xDF) historyDay(b[3]);
    // ЭКГ: частота, 3 секунды без контакта, затем пульс; итог — пакеты настоящего браслета 05.12.2026
    if (b[0] === 0x93 && b[2] === 1) {
      const hh = n => n.toString(16).padStart(2, '0'); let i = 0;
      push('93010100f401f401');
      ecgTimer = setInterval(() => {
        i++;
        if (i <= 3) push('93010101000000ff0000000001010000000000' + hh(i));
        else if (i <= 12) push('9301010100' + hh(70 + i % 3) + hh(73) + hh(28 + i) + '5050' + '00000000' + '7001' + '000000' + hh(i * 8));
        else { clearInterval(ecgTimer); ['93010105010500040000000000000049001f7401', '930101050205232a350f02010322030101010303', '9301010503050202010302020201020302010303', '9301010504050201010203030201030340003d00', '9301010505050000010049000000520000000000', '9301010400'].forEach(push); }
      }, 150);
    }
    if (b[0] === 0x93 && b[2] === 2) clearInterval(ecgTimer);
    if (b[0] === 0xE0) push('e000000' + b[1]);
    if (b[0] === 0xA0) push('a000000063016301');
    if (b[0] === 0xA8) push('a800000d0500');
    if (b[0] === 0xD0 && b[1] === 1) { push('d000'); hrTimer = setInterval(() => push('d0' + (62 + (k++ % 5)).toString(16)), 150); }
    if (b[0] === 0xD0 && b[1] === 0) clearInterval(hrTimer);
    if (b[0] === 0x80 && b[1] === 1) { spTimer = setInterval(() => push('8001006' + (k++ % 2) + '00640000'), 150); }
    if (b[0] === 0x80 && b[1] === 2) clearInterval(spTimer);
    return Promise.resolve();
  } };
  const svc = { getCharacteristic: (u) => Promise.resolve(u.startsWith('f0080002') ? notify : write) };
  const gone = [];
  const dev = window.__bandDevice = { name: 'E500', id: 'fake', addEventListener: (t, f) => { if (!gone.includes(f)) gone.push(f); }, removeEventListener() {}, gatt: { connected: true, connect() { this.connected = true; return Promise.resolve({ getPrimaryService: () => Promise.resolve(svc) }); }, disconnect() { this.connected = false; clearInterval(hrTimer); gone.slice().forEach(f => f({ target: dev })); } } };
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: (o) => { window.__bandFilter = o; return Promise.resolve(dev); } }, configurable: true });
})();
"""


@test
def band_page_web_bluetooth(b):
    """Браслет: подключение по Web Bluetooth (имитация E500), авторизация, заряд, шаги, замер пульса, сохранение в профиль."""
    pg = Page(b)
    pg.ctx.add_init_script(FAKE_E500_JS)
    create_pilot(pg)
    pg.go("/app#/band", 300)
    assert "Браслет E500" in pg.text()
    assert pg.p.is_disabled('[data-measure="hr"]')
    pg.p.click("#band-connect")
    pg.p.wait_for_function("() => document.getElementById('band-status').textContent === 'Подключён'", timeout=8000)
    pg.p.wait_for_function("() => document.querySelector('[data-b=steps]').textContent !== '—'", timeout=5000)
    assert pg.text('[data-b="fw"]') == "00.73.05", pg.text('[data-b="fw"]')
    assert pg.text('[data-b="bat"]') == "99%" and pg.text('[data-b="steps"]').replace(" ", " ") == "3 333"
    assert "№ 5929 · 89:0A:2C:EA:FD:0C" in pg.text("#band-dev-sub"), pg.text("#band-dev-sub")
    tx = pg.p.evaluate("window.__bandTx")
    assert tx[0].startswith("a1000000") and len(tx[0]) == 40, tx
    assert pg.p.evaluate("window.__bandFilter.optionalServices[0]") == "f0080001-0451-4000-b000-000000000000"
    # короткий замер пульса через тот же модуль, что и кнопки
    pg.p.evaluate("() => { window.ASPBand.measure('hr', 2).then(r => { window.__hr = r; }); return 1; }")
    pg.p.wait_for_function("() => !document.getElementById('band-live').hidden", timeout=3000)
    pg.p.wait_for_function("() => window.__hr", timeout=6000)
    r = pg.p.evaluate("window.__hr")
    assert 62 <= r["value"] <= 66 and r["n"] >= 5, r
    tx = pg.p.evaluate("window.__bandTx")
    assert any(x.startswith("d001") for x in tx) and "d000" in tx, tx
    assert all(x[:2] in ("a1", "a0", "a8", "d0", "80", "89") for x in tx), tx
    # кнопкой: замер сохраняется в профиль выбранного спортсмена
    pg.p.evaluate("window.ASPBand.KINDS.hr.seconds = 2")
    pg.p.click('[data-measure="hr"]')
    pg.p.wait_for_function("() => document.querySelectorAll('#band-results tbody tr').length >= 2", timeout=8000)
    assert "Спортсмен A" in pg.text("#band-results")
    rec = pg.p.evaluate("(() => { const p = JSON.parse(localStorage.getItem('asp_pilot_v1') || 'null') || JSON.parse(Object.keys(localStorage).filter(k => k.includes('pilot')).map(k => localStorage.getItem(k))[0]); const r = Object.values(p.records)[0]; return Object.values(r)[0].band; })()")
    assert rec and 62 <= rec["hr"] <= 66 and rec["steps"] == 3333 and rec["battery"] == 99, rec
    # E500 по пакету возможностей: 3 дня истории, HRV только ночной — кнопка HRV выключена сразу
    assert "3 дня" in pg.text("#band-caps") and "разовый HRV снимается через ЭКГ" in pg.text("#band-caps"), pg.text("#band-caps")
    assert pg.p.locator('[data-measure="hrv"]').count() == 0 and not pg.p.is_disabled('[data-measure="ecg"]')
    assert "не поддерживает" in pg.p.evaluate("() => window.ASPBand.measure('hrv', 3).then(() => 'ok', e => e.message)")
    # ЭКГ кнопкой: подсказка про палец, затем итог браслета — пульс, HRV (rMSSD) в мс, QT и QRS
    pg.p.click('[data-measure="ecg"]')
    pg.p.wait_for_function("() => /металлической части/.test(document.getElementById('band-hint').textContent)", timeout=3000)
    pg.p.wait_for_function("() => /ЭКГ/.test(document.getElementById('band-results').textContent)", timeout=8000)
    rt = pg.text("#band-results")
    assert "HRV 82 мс" in rt and "QT 372 мс" in rt and "QRS 64 мс" in rt and "SDNN 73 мс" in rt, rt
    # оценка браслета — только с пометкой «не диагноз» и советом к врачу; индексы рисков видит врач
    assert "Анализ браслета — не диагноз" in rt and "консультация врача" in rt and "могут быть неточными" in rt, rt
    assert "степень лёгкая (код производителя 13)" in rt and "риск миокардита 15" in rt and "усталость 53" in rt, rt
    ecg = pg.p.evaluate("(() => { const p = JSON.parse(localStorage.getItem('asp_pilot_v1')); const r = Object.values(p.records)[0]; return Object.values(r).map(x => x.band).filter(x => x && x.ecg)[0]; })()")
    assert ecg["ecg"]["rmssd"] == 82 and ecg["ecg"]["hr"] == 73 and ecg["hrv"] == 82, ecg
    assert ecg["ecg"]["assessment"]["rhythm"] == [{"code": 13, "level": 1}] and ecg["ecg"]["assessment"]["stress"] == 42, ecg
    assert "9301010000000000000000000000000000000000" in pg.p.evaluate("window.__bandTx")   # старт ЭКГ без кривой
    # SpO2 — как у настоящего браслета: 96–97 %
    pg.p.evaluate("() => { window.ASPBand.measure('spo2', 2).then(r => { window.__sp = r; }); return 1; }")
    pg.p.wait_for_function("() => window.__sp", timeout=6000)
    assert pg.p.evaluate("window.__sp.value") in (96, 97)
    assert not pg.p.is_disabled('[data-measure="hr"]')
    # история: браслет сообщил, что ночные HRV и температура выключены (как настоящие E500 из коробки)
    assert pg.p.is_visible("#band-night"), "нет подсказки про выключенные ночные замеры"
    pg.p.click("#band-history")
    pg.p.wait_for_function("() => document.querySelectorAll('#band-hist .band-day').length === 1", timeout=15000)
    h = pg.text("#band-hist")
    assert "все блоки прошли проверку" in h and "Отброшено замеров пульса со сбоем: 1" in h, h
    assert "36,4" in h and "Пульс покоя" in h and "4800" in re.sub(r"\s", "", h), h
    H = pg.p.evaluate("window.ASPBand.state().history")
    s = H["days"][0]["summary"]
    assert s["restingHr"] == 52 and s["nightHrvIndex"] == 40 and s["nightTemp"] == 36.4 and s["hrArtifacts"] == 1 and s["nightSpo2Min"] == 96, s
    assert pg.p.locator("#band-hist svg.band-chart circle.hr").count() >= 8
    day = pg.p.evaluate("(() => { const p = JSON.parse(localStorage.getItem('asp_pilot_v1')); const r = Object.values(p.records)[0]; return Object.values(r).map(x => x.band && x.band.day).filter(Boolean); })()")
    assert len(day) == 1 and day[0]["restingHr"] == 52 and day[0]["steps"] == 4800, day
    # включение ночных замеров: ровно два пакета записи, байты из пакетов браслета
    pg.p.click("#band-night-on")
    pg.p.wait_for_function("() => document.getElementById('band-night').hidden", timeout=6000)
    tx = pg.p.evaluate("window.__bandTx")
    b8 = [x for x in tx if x.startswith("b8")]
    assert b8 == ["b801010101010000000002020100000002000000", "b801000001010002000201020101000000000001"], b8
    assert all(x[:2] in ("a1", "a0", "a8", "d0", "80", "89", "df", "e0", "b8", "93") for x in tx), tx
    assert pg.p.evaluate("window.ASPBand.state().settings.autoTemp") == "on"
    pg.go("/app#/twin", 300)
    assert "Браслет," in pg.text() and "пульс покоя 52" in pg.text() and "HRV по ЭКГ (rMSSD) 82 мс" in pg.text(), pg.text()
    assert "анализ браслета: браслет отметил возможное отклонение ритма" in pg.text() and "нужна консультация врача" in pg.text()
    pg.check_clean()
    pg.close()


@test
def mobile_menu_and_no_horizontal_scroll(b):
    """Телефон: меню главной открывается на весь экран (раньше backdrop-filter шапки сжимал его до 48 px), нигде нет прокрутки вбок."""
    pg = Page(b, mobile=True)
    pg.go("/", 400)
    pg.p.mouse.wheel(0, 900)
    pg.p.wait_for_timeout(200)
    pg.p.click(".burger")
    pg.p.wait_for_timeout(350)
    m = pg.p.evaluate("() => { const r = document.getElementById('mobile-menu').getBoundingClientRect(); return { top: r.top, h: r.height, vh: innerHeight }; }")
    assert m["h"] > m["vh"] * 0.8 and m["top"] < 80, m
    assert pg.p.is_visible('#mobile-menu a[href="#pilot"]')
    pg.p.click('#mobile-menu a[href="#pilot"]')
    assert pg.p.get_attribute(".burger", "aria-expanded") == "false"
    wide = lambda: pg.p.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide() <= 0, "главная шире экрана"
    for path in ["/science", "/journal", "/investors", "/checkin"]:
        pg.go(path, 300)
        assert wide() <= 0, path + " шире экрана"
    pg.check_clean()
    pg.close()
    # кабинет: экран входа (браслет не наезжает на логотип) и все разделы демо
    pg = Page(b, mobile=True, no_profile=True)
    pg.go("/app", 500)
    br, st = pg.p.evaluate("() => [document.querySelector('.wc-brand').getBoundingClientRect().bottom, document.querySelector('.wc-cards').getBoundingClientRect().top]")
    assert st >= br, (br, st)
    pg.close()
    pg = Page(b, mobile=True)
    for r in ["overview", "athletes", "twin", "band", "analytics", "medical", "recommendations", "reports", "models", "settings", "admin", "help", "about"]:
        pg.go("/app#/" + r, 300)
        assert wide() <= 0, r + " шире экрана"
    pg.check_clean()
    pg.close()


@test
def band_import_e500lab_file(b):
    """Файл E500 Lab с Mac (настоящие пакеты браслета SINO, 05.12.2026) → история в разделе «Браслет» и в профиле спортсмена."""
    pg = Page(b)
    create_pilot(pg)
    pg.go("/app#/band", 300)
    fx = Path(__file__).parent / "fixtures" / "e500lab-history-sample.json"
    pg.p.set_input_files("#band-file", str(fx))
    pg.p.wait_for_function("() => document.querySelectorAll('#band-hist .band-day').length === 1", timeout=5000)
    h = pg.text("#band-hist")
    assert "Из файла E500 Lab" in h and "SINO (E500) 00.73.05" in h and "все блоки прошли проверку" in h, h
    assert "Сон записан (1 пакет)" in h and "36,7" in h, h
    assert pg.text("#band-status") == "Из файла" and pg.text('[data-b="name"]') == "SINO" and pg.text('[data-b="bat"]') == "76%"
    rec = pg.p.evaluate("(() => { const p = JSON.parse(localStorage.getItem('asp_pilot_v1')); const r = Object.values(p.records)[0]; return r['2026-12-05'] && r['2026-12-05'].band; })()")
    assert rec and rec["day"]["nightTemp"] == 36.7 and rec["day"]["nightSpo2"] == 97 and rec["battery"] == 76, rec
    assert rec["device"] == "SINO (E500) 00.73.05" and rec["source"] == "E500 Lab", rec
    # чужой JSON — понятная ошибка, ничего не сохраняется
    bad = Path(tempfile.mkdtemp()) / "other.json"
    bad.write_text(json.dumps({"tool": "other"}), encoding="utf-8")
    pg.p.set_input_files("#band-file", str(bad))
    pg.p.wait_for_timeout(400)
    assert "Это не файл E500 Lab" in pg.text("body")
    pg.check_clean()
    pg.close()


@test
def band_page_without_bluetooth(b):
    """Без Web Bluetooth (Safari, iPhone): понятное объяснение, кнопка неактивна, ошибок нет."""
    pg = Page(b)
    pg.ctx.add_init_script("Object.defineProperty(navigator, 'bluetooth', { value: undefined, configurable: true });")
    pg.go("/app#/band", 300)
    assert "Chrome" in pg.text() and pg.p.is_disabled("#band-connect")
    # разбор истории браслета (DF): заголовок блока, подпакеты, CRC-16/MODBUS, поля «тег-длина-значение»
    res = pg.p.evaluate("""() => {
      const B = window.ASPBand;
      const rec = [0xB1,4, 12,4, 3,15, 0xB2,10, 0,120, 0,0, 0,80, 0,35, 1,1, 0xB4,5, 58,57,59,60,58, 0xB9,10, 97,96,97,98,97, 0,0,0,0,0, 0xC3,4, 0x6a,0x01, 0x6c,0x01];
      const crc = B.crc16(Uint8Array.from(rec));
      const pk = [[0xDF,1,0,0,1,0,3,0,0,0,rec.length,crc & 255,crc >> 8,20,0,0,0,0,0,0]];
      for (let i = 0; i < rec.length; i += 16) { const p = [0xDF,1,0,pk.length].concat(rec.slice(i, i + 16)); while (p.length < 20) p.push(0); pk.push(p); }
      pk.push([0xDF,0xFF,0xFF,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]);
      const bad = pk.map(p => p.slice()); bad[1][6] ^= 1;   // испорченный подпакет — блок должен отброситься по CRC
      const d = B.decodeDay(pk.map(p => Uint8Array.from(p)), 0, new Date(2026, 11, 4, 9, 0));
      const d2 = B.decodeDay(bad.map(p => Uint8Array.from(p)), 0, new Date(2026, 11, 4, 9, 0));
      const r = d.records[0];
      return { crc: B.crc16(new TextEncoder().encode('123456789')), n: d.records.length, steps: r.steps, hr: r.hr, spo2: r.spo2, temp: r.temp, h: new Date(r.t).getHours(), m: new Date(r.t).getMinutes(), bad: d2.records.length, badBlocks: d2.badBlocks };
    }""")
    assert res == {"crc": 0x4B37, "n": 1, "steps": 120, "hr": [58, 57, 59, 60, 58], "spo2": [97, 96, 97, 98, 97], "temp": 36.4, "h": 3, "m": 15, "bad": 0, "badBlocks": 1}, res
    pg.check_clean()
    pg.close()


@test
def landing_band_scene(b):
    pg = Page(b).go("/", 800)
    assert pg.p.locator(".bs-photo img").count() == 1 and pg.p.evaluate("document.querySelector('.bs-photo img').naturalWidth") > 0
    assert pg.p.locator(".bs-chip").count() == 5 and "Один браслет снимает все измерения" in pg.text("#band")
    pg.check_clean()
    pg.close()


SEED_PILOT_JS = """([n, days]) => {
  const p = JSON.parse(localStorage.getItem('asp_pilot_v1')), iso = d => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  p.athletes = []; p.records = {};
  for (let i = 0; i < n; i++) { const id = 'p' + i; p.athletes.push({id, name: 'Код ' + i, pos: 'fw', num: i + 1}); const r = p.records[id] = {};
    for (let k = 0; k < days; k++) { const d = new Date(); d.setDate(d.getDate() - k);
      r[iso(d)] = {srpe: k % 7 === 3 ? 0 : 400 + (k * 37 + i * 11) % 200, rpe: 6, sessions: 1, readiness: 5 + (k + i) % 4, fatigue: 3, soreness: 3, sleep_quality: 4, stress: 3, mood: 4, sleep_hours: 7.5}; } }
  localStorage.setItem('asp_pilot_v1', JSON.stringify(p));
}"""


@test
def cabinet_no_memory_leak(b):
    """Переходы по разделам не копят обработчики и старые страницы в памяти."""
    pg = Page(b)
    pg.go("/app#/overview", 800)
    c = pg.p.context.new_cdp_session(pg.p)
    c.send("Performance.enable")

    def lap():
        for r in ("overview", "athletes", "twin", "band", "analytics", "overview"):
            pg.p.evaluate("h => { location.hash = h }", "#/" + r)
            pg.p.wait_for_timeout(120)
        pg.p.wait_for_timeout(1200)
        c.send("HeapProfiler.collectGarbage")
        c.send("HeapProfiler.collectGarbage")
        m = {x["name"]: x["value"] for x in c.send("Performance.getMetrics")["metrics"]}
        return m["Nodes"], m["JSEventListeners"]
    lap()
    n1, l1 = lap()
    for _ in range(4):
        n2, l2 = lap()
    assert l2 <= l1 and n2 <= n1 * 1.05, f"утечка: узлы {n1} → {n2}, обработчики {l1} → {l2}"
    pg.check_clean()
    pg.close()


@test
def pilot_big_team_is_fast(b):
    """60 спортсменов и год записей: раздел открывается без подвисания."""
    pg = Page(b)
    create_pilot(pg)
    pg.p.evaluate(SEED_PILOT_JS, [60, 365])
    pg.go("/app#/settings")
    pg.p.reload()
    pg.p.wait_for_selector("#view h1", timeout=15000)
    ms = pg.p.evaluate("""async () => { const o = {}; for (const r of ['overview', 'athletes', 'twin', 'analytics', 'reports', 'overview']) { const t = performance.now(); location.hash = '#/' + r; await new Promise(f => setTimeout(() => requestAnimationFrame(f), 0)); o[r] = Math.round(performance.now() - t); } return o; }""")
    print("        ", ms)
    assert max(ms.values()) < 1500, ms
    pg.go("/app#/athletes", 300)
    pg.p.fill("#ath-q", "код 17")
    assert "Показано 1 из 60" in pg.text("#ath-shown") and pg.p.evaluate("document.activeElement.id") == "ath-q"
    pg.check_clean()
    pg.close()


@test
def pilot_two_tabs_keep_data(b):
    """Две вкладки: запись из второй не затирается сохранением из первой."""
    pg = Page(b)
    create_pilot(pg)
    pg.go("/app#/overview", 300)
    p2 = pg.ctx.new_page()
    p2.goto(BASE + "/app#/overview")
    p2.wait_for_selector('[data-action="team-load"]')
    p2.click('[data-action="team-load"]')
    p2.locator("[data-tl-rpe]").first.fill("7")
    p2.locator("[data-tl-min]").first.fill("60")
    p2.click('#tl-form button[type="submit"]')
    p2.wait_for_timeout(400)
    pg.p.click('[data-action="staff"]') if pg.p.locator('[data-action="staff"]').count() else pg.go("/app#/settings", 300).p.click('[data-action="staff"]')
    pg.p.fill("#st-coach", "Тренер Тестов")
    pg.p.click('#st-form button[type="submit"]')
    pg.p.wait_for_timeout(300)
    d = pg.p.evaluate("JSON.parse(localStorage.getItem('asp_pilot_v1'))")
    loads = [r.get("srpe") for a in d["records"].values() for r in a.values()]
    assert 420 in loads and d["staff"]["coach"] == "Тренер Тестов", (loads, d.get("staff"))
    pg.check_clean()
    pg.close()


@test
def pilot_backup_keeps_band_data(b):
    """Данные браслета переживают копию и восстановление; лишние поля отбрасываются."""
    pg = Page(b)
    create_pilot(pg)
    band = {"hr": 64, "spo2": 97, "hrv": 82, "steps": 3333, "battery": 90, "ts": 1, "device": "SINO (E500)", "evil": "<img>",
            "ecg": {"hr": 73, "rmssd": 82, "sdnn": 73, "qt": 372, "qrs": 64, "assessment": {"rhythm": [{"code": 11, "level": 1}], "stress": 40}},
            "day": {"steps": 5000, "restingHr": 55, "nightTemp": 36.4, "wornHours": 20}}
    today = pg.p.evaluate("""(band) => { const p = JSON.parse(localStorage.getItem('asp_pilot_v1')), d = new Date(), iso = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); p.records[p.athletes[0].id] = {[iso]: {band}}; localStorage.setItem('asp_pilot_v1', JSON.stringify(p)); return iso; }""", band)
    pg.p.reload()
    pg.go("/app#/settings")
    pg.p.click('[data-action="pilot-backup"]')
    with pg.p.expect_download() as dl:
        pg.p.click("#bk-save")
    path = Path(tempfile.mkdtemp()) / "b.json"
    dl.value.save_as(path)
    pg.p.set_input_files("#bk-file", str(path))
    pg.p.wait_for_selector("#modal-root", state="detached")
    got = pg.p.evaluate("(iso) => { const p = JSON.parse(localStorage.getItem('asp_pilot_v1')); return p.records[p.athletes[0].id][iso].band; }", today)
    want = {k: v for k, v in band.items() if k != "evil"}
    assert got == want, got
    pg.check_clean()
    pg.close()


@test
def roles_do_not_leak_data(b):
    """Матрица доступа соблюдается везде: карточка, двойник, отчёты, поиск."""
    pg = Page(b)

    def role(r):
        pg.p.evaluate("r => { const s = JSON.parse(localStorage.getItem('asp_app_v1')); s.role = r; localStorage.setItem('asp_app_v1', JSON.stringify(s)); }", r)
        pg.p.reload()
        pg.p.wait_for_selector("#view h1")
    pg.go("/app#/overview")
    role("psych")
    for path in ("overview", "athletes", "twin/a03", "reports"):
        pg.go("/app#/" + path, 300)
        t = pg.text()
        assert "Риск травмы" not in t and "Запас по травме" not in t and "Риск перегрузки" not in t, f"психолог видит риск на {path}"
    pg.go("/app#/athletes", 200).p.locator("tr[data-open]").first.click()
    assert "Риск · 7 дн." not in pg.text(".drawer")
    role("coach")
    for path in ("overview", "athletes", "analytics", "recommendations", "twin/a11", "twin/a13"):
        pg.go("/app#/" + path, 300)
        t = pg.text()
        assert "СРБ" not in t and "Дефицит витамина" not in t and "воспалени" not in t.lower().replace("воспалительн", ""), f"тренер видит анализы на {path}"
    role("admin")
    pg.p.keyboard.press("Control+k")
    pg.p.fill("#cmdk-q", "Жаксылыков")
    assert "Ничего не найдено" in pg.text("#cmdk-list")
    pg.check_clean()
    pg.close()


@test
def pilot_remove_athlete_and_empty_team(b):
    """Удаление спортсмена подтверждается; пустой состав не ломает разделы; битая ссылка не роняет кабинет."""
    pg = Page(b)
    create_pilot(pg, "Спортсмен A")
    pg.go("/app#/athletes", 300).p.locator("tr[data-open]").first.click()
    pg.p.click("[data-remove]")
    pg.p.click("#modal-root [data-close].btn")
    assert len(pg.p.evaluate("JSON.parse(localStorage.getItem('asp_pilot_v1')).athletes")) == 1
    pg.p.locator("tr[data-open]").first.click()
    pg.p.click("[data-remove]")
    pg.p.click("#ra-go")
    assert pg.p.evaluate("JSON.parse(localStorage.getItem('asp_pilot_v1')).athletes") == []
    for r in ("overview", "athletes", "twin", "medical", "band", "analytics", "recommendations", "reports", "settings"):
        pg.go("/app#/" + r, 200)
        assert "Не удалось отобразить" not in pg.text(), r
    pg.p.evaluate("location.hash = '#/twin/%E0%A4%A'")
    pg.p.wait_for_timeout(300)
    assert "Цифровой двойник" in pg.text()
    pg.check_clean()
    pg.close()


@test
def band_lost_connection_during_measure(b):
    """Связь пропала во время замера: замер завершается, повторное подключение работает."""
    pg = Page(b)
    pg.ctx.add_init_script(FAKE_E500_JS)
    pg.go("/app#/band", 300)
    pg.p.click("#band-connect")
    pg.p.wait_for_function("() => document.getElementById('band-status').textContent === 'Подключён'", timeout=8000)
    pg.p.wait_for_timeout(1500)
    pg.p.evaluate("() => { window.__done = false; window.ASPBand.measure('hr', 30).then(r => { window.__done = r === null; }); return 1; }")
    pg.p.wait_for_timeout(600)
    pg.p.evaluate("() => window.__bandDevice.gatt.disconnect()")
    pg.p.wait_for_function("() => window.__done === true", timeout=3000)
    assert "потеряна" in pg.text("#band-err") and pg.p.is_visible("#band-connect")
    pg.p.click("#band-connect")
    pg.p.wait_for_function("() => document.getElementById('band-status').textContent === 'Подключён'", timeout=8000)
    pg.check_clean()
    pg.close()


@test
def theme_toggle_whole_site(b):
    """Тёмная тема: включается в шапке лендинга, держится после перезагрузки, на других страницах и в кабинете."""
    for mobile in (False, True):
        pg = Page(b, mobile=mobile)
        theme = lambda: pg.p.evaluate("() => document.documentElement.getAttribute('data-theme')")
        pg.go("/", 300)
        assert theme() == "light"
        pg.p.click(".theme-toggle")
        assert theme() == "dark"
        assert pg.p.evaluate("() => getComputedStyle(document.body).backgroundColor") == "rgb(14, 15, 18)"
        assert pg.p.evaluate("() => document.querySelector('meta[name=theme-color]').content") == "#0e0f12"
        for path in ("/", "/science", "/privacy", "/checkin", "/app#/overview"):
            pg.go(path, 300)
            assert theme() == "dark", path
            assert pg.p.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), path
        # в кабинете тема меняется и с телефона — через меню профиля
        pg.p.click("[data-action='profile']")
        pg.p.click(".menu-item[data-action='theme']")
        assert theme() == "light" and not pg.p.query_selector(".menu-item[data-action='theme']")
        pg.p.click("[data-action='profile']")
        pg.p.click(".menu-item[data-action='theme']")
        assert theme() == "dark"
        pg.go("/checkin", 300)
        pg.p.click(".theme-toggle")
        pg.go("/", 300)
        assert theme() == "light"
        pg.check_clean()
        pg.close()

    pg = Page(b, no_profile=True)  # первый визит: выбор темы на сайте не ломает вход в кабинет
    pg.go("/", 300)
    pg.p.click(".theme-toggle")
    pg.go("/app", 300)
    assert pg.p.evaluate("() => document.documentElement.getAttribute('data-theme')") == "dark"
    pg.check_clean()
    pg.close()


def main():
    flt = sys.argv[1] if len(sys.argv) > 1 else ""
    todo = [t for t in TESTS if flt in t.__name__]
    failed = 0
    with sync_playwright() as pw:
        b = pw.chromium.launch(**({"executable_path": EXE} if EXE else {}))
        for t in todo:
            t0 = time.time()
            try:
                t(b)
                print(f"  ok    {t.__name__}  ({time.time() - t0:.1f} с)")
            except Exception as e:  # noqa: BLE001
                failed += 1
                print(f"  FAIL  {t.__name__}: {e}")
                traceback.print_exc(limit=3)
                ART.mkdir(exist_ok=True)
                for i, pg in enumerate(list(OPEN)):
                    try:
                        pg.p.screenshot(path=str(ART / f"{t.__name__}-{i}.png"), full_page=True)
                        (ART / f"{t.__name__}-{i}.txt").write_text(pg.p.url + "\n" + "\n".join(pg.errors) + "\n\n" + pg.p.inner_text("body"), encoding="utf-8")
                    except Exception:  # noqa: BLE001
                        pass
            finally:
                for pg in list(OPEN):
                    try:
                        pg.close()
                    except Exception:  # noqa: BLE001
                        pass
        b.close()
    if SRV:
        SRV.shutdown()
    print(f"\n{len(todo) - failed} из {len(todo)} тестов пройдено")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
