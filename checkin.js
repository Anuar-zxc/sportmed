/* Утренний чек-ин спортсмена: заполнение на телефоне и шифрованный ответ специалисту.
   Без сервера ответ уходит ссылкой в мессенджере: ключ и ответ живут только в части ссылки после «#».
   Если в asp-config.js указан адрес API, зашифрованный ответ отправляется в кабинет команды сам;
   нет связи — ждёт в телефоне и уходит, когда она появится. */
(function () {
  'use strict';
  var C = window.ASPCrypto;
  var KEY = 'asp_ci_invite';
  var API = (window.ASP_CONFIG && window.ASP_CONFIG.api) || '';
  var WAIT = 'asp_ci_wait';          // ответы, которые ещё не дошли до сервера: только шифротекст
  var $ = function (s) { return document.querySelector(s); };
  var form = $('#ci-form'), done = $('#ci-done'), errBox = $('#ci-error');
  var okCrypto = !!(C && window.crypto && crypto.subtle);
  var inv = okCrypto ? C.parseInvite(location.hash) : null;
  if (inv) {
    // ссылка запоминается только на этом телефоне — чтобы открывать чек-ин с главного экрана
    try { localStorage.setItem(KEY, location.hash.replace(/^#/, '')); } catch (e) { /* noop */ }
    // убрать ключ из адресной строки и истории браузера после чтения
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* noop */ }
  } else if (okCrypto) {
    try { inv = C.parseInvite('#' + (localStorage.getItem(KEY) || '')); } catch (e) { inv = null; }
  }

  if (!inv) {
    errBox.hidden = false;
    if (!okCrypto) $('#ci-error-text').textContent = 'Браузер не поддерживает шифрование. Откройте ссылку в актуальном Chrome, Safari или Firefox.';
    return;
  }
  var forget = $('#ci-forget');
  if (forget) forget.addEventListener('click', function () {
    try { localStorage.removeItem(KEY); localStorage.removeItem(WAIT); } catch (e) { /* noop */ }
    location.reload();
  });

  var hour = new Date().getHours();
  var greet = hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  $('#ci-hello').textContent = greet + (inv.name ? ', ' + inv.name : '') + '!';
  form.hidden = false;
  if (API) {
    $('#ci-lead').textContent = 'Минута на ответы — и специалисты команды увидят, как вы сегодня. Настроение и стресс видит только психолог.';
    $('#ci-submit').textContent = 'Отправить ответ';
  }

  var answers = {}, day = 0, replyUrl = '';
  form.querySelectorAll('[data-scale]').forEach(function (fs) {
    var key = fs.getAttribute('data-scale'), lo = +fs.getAttribute('data-min'), hi = +fs.getAttribute('data-max');
    var box = fs.querySelector('.ci-scale');
    for (var v = lo; v <= hi; v++) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = String(v);
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false'); b.dataset.v = String(v);
      box.appendChild(b);
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      box.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); });
      answers[key] = +b.dataset.v;
    });
  });
  form.querySelectorAll('[data-day]').forEach(function (b) {
    b.addEventListener('click', function () {
      day = +b.dataset.day;
      form.querySelectorAll('[data-day]').forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); });
    });
  });
  var rest = $('#ci-rest'), train = $('#ci-train');
  rest.addEventListener('change', function () { train.hidden = rest.checked; });

  function num(id, lo, hi, label) {
    var el = $(id), v = String(el.value).trim().replace(',', '.');
    if (v === '') { el.removeAttribute('aria-invalid'); return null; }
    var x = Number(v);
    if (!(x >= lo && x <= hi)) { el.setAttribute('aria-invalid', 'true'); el.focus(); throw new Error(label + ': от ' + lo + ' до ' + hi); }
    el.removeAttribute('aria-invalid'); return x;
  }
  function isoDay(offset) {
    var d = new Date(); d.setDate(d.getDate() - offset);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('#ci-err'); err.textContent = '';
    if (answers.readiness == null) { err.textContent = 'Отметьте готовность к тренировке — это главный вопрос.'; form.querySelector('[data-scale="readiness"] button').focus(); return; }
    var sleeph, rpe, dur;
    try {
      sleeph = num('#ci-sleeph', 0, 16, 'Сон');
      if (!rest.checked) { rpe = num('#ci-rpe', 0, 10, 'Тяжесть'); dur = num('#ci-dur', 0, 600, 'Минуты'); }
    } catch (ex) { err.textContent = 'Проверьте поле «' + ex.message + '».'; return; }
    if (!rest.checked && ((rpe == null) !== (dur == null))) { err.textContent = 'Для вчерашней тренировки укажите и тяжесть, и минуты — или отметьте «Был день отдыха».'; return; }
    var r = { readiness: answers.readiness };
    ['fatigue', 'soreness', 'sleepq', 'stress', 'mood'].forEach(function (k) { if (answers[k] != null) r[k] = answers[k]; });
    if (sleeph != null) r.sleeph = sleeph;
    if (rest.checked) { r.rpe = 0; r.dur = 0; } else if (dur != null) { r.rpe = rpe; r.dur = dur; }
    var note = $('#ci-note').value.trim().slice(0, 300);
    if (note) r.note = note;
    var payload = { v: 1, t: inv.teamId, a: inv.athleteId, d: isoDay(day), ts: Date.now(), r: r };
    var btn = $('#ci-submit'); btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    C.seal(inv.key, payload, C.aadFor(inv.teamId, inv.athleteId)).then(function (blob) {
      var base = location.origin + (/\.html$/.test(location.pathname) ? '/app.html' : '/app');
      replyUrl = base + '#ci=' + inv.teamId + '.' + inv.athleteId + '.' + blob;
      var text = 'Чек-ин' + (inv.name ? ' · ' + inv.name : '') + ' · ' + payload.d;
      $('#ci-tg').href = 'https://t.me/share/url?url=' + encodeURIComponent(replyUrl) + '&text=' + encodeURIComponent(text);
      $('#ci-wa').href = 'https://wa.me/?text=' + encodeURIComponent(text + '\n' + replyUrl);
      $('#ci-share').hidden = !navigator.share;
      if (!API) finish();
      var shareBtn = $('#ci-share');
      shareBtn.onclick = function () { navigator.share({ title: text, text: text, url: replyUrl }).catch(function () { /* отменено */ }); };
      $('#ci-copy').onclick = function () {
        (navigator.clipboard ? navigator.clipboard.writeText(replyUrl) : Promise.reject()).then(function () {
          $('#ci-copied').textContent = 'Скопировано. Вставьте в чат со специалистом.';
        }).catch(function () { window.prompt('Скопируйте ссылку-ответ:', replyUrl); });
      };
      if (API) return deliver({ team: inv.teamId, athlete: inv.athleteId, day: payload.d, blob: blob });
    }).catch(function () { err.textContent = 'Не удалось зашифровать ответ. Обновите страницу и попробуйте ещё раз.'; })
      .then(function () { btn.disabled = false; btn.removeAttribute('aria-busy'); });
  });
  function finish() { form.hidden = true; done.hidden = false; window.scrollTo(0, 0); }
  $('#ci-again').addEventListener('click', function () { done.hidden = true; form.hidden = false; $('#ci-copied').textContent = ''; });

  /* ---------- Отправка на сервер ---------- */
  if (!API) return;
  var waiting = [], sending = null;
  try { waiting = JSON.parse(localStorage.getItem(WAIT) || '[]'); if (!Array.isArray(waiting)) waiting = []; } catch (e) { waiting = []; }
  function keep() { try { if (waiting.length) localStorage.setItem(WAIT, JSON.stringify(waiting)); else localStorage.removeItem(WAIT); } catch (e) { /* останется в памяти, пока открыта страница */ } }
  function dayName(iso) { return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(new Date(iso + 'T12:00:00')); }
  /* sent — сервер принял, wait — нет связи, refused — ответ не примут и при повторе */
  function post(item) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
    return fetch(API + '/checkins', {
      method: 'POST', cache: 'no-store', signal: ctl ? ctl.signal : undefined,
      headers: { 'Content-Type': 'application/json', 'X-ASP-Client': 'checkin' },
      body: JSON.stringify({ team: item.team, athlete: item.athlete, blob: item.blob })
    }).then(function (res) {
      if (res.status === 200 || res.status === 201) return { state: 'sent' };
      if (res.status >= 500) return { state: 'wait' };
      return res.json().then(function (d) { return d.error || {}; }, function () { return {}; }).then(function (er) {
        if (res.status === 429 && er.code !== 'too_many') return { state: 'wait' };        // занят веб-сервер: вся команда отвечает из одной сети
        return { state: 'refused', message: er.message || 'Сервер не принял ответ. Сообщите специалисту.' };
      });
    }).catch(function () { return { state: 'wait' }; }).then(function (r) { clearTimeout(t); return r; });
  }
  /* Отправить всё, что ждёт, по порядку. Возвращает итог по каждому ответу: {<день>: итог} */
  function flush() {
    if (sending) return sending;
    var out = {};
    sending = waiting.slice().reduce(function (p, item) {
      return p.then(function () { return post(item); }).then(function (r) {
        out[item.day] = r;
        if (r.state !== 'wait') { waiting = waiting.filter(function (x) { return x !== item; }); keep(); }
      });
    }, Promise.resolve()).then(function () { sending = null; return out; });
    return sending;
  }
  function screen(title, text, links) {
    $('#ci-done-title').textContent = title; $('#ci-done-text').textContent = text;
    done.querySelector('.ci-ok').hidden = links; done.querySelector('.ci-actions').hidden = !links; $('#ci-copied').textContent = '';
    finish();
  }
  var shown = '';                 // ответ за какой день сейчас на экране ожидания
  function sentScreen() { shown = ''; screen('Ответ отправлен', 'Специалисты уже видят его в кабинете. Хорошего дня!', false); }
  function deliver(item) {
    // исправленный ответ за тот же день заменяет прежний, если тот ещё не ушёл
    waiting = waiting.filter(function (x) { return x.team !== item.team || x.athlete !== item.athlete || x.day !== item.day; }).concat(item).slice(-14);
    keep();
    return Promise.resolve(sending).then(flush).then(function (out) {
      var r = out[item.day] || { state: 'wait' };
      if (r.state === 'sent') sentScreen();
      else if (r.state === 'refused') $('#ci-err').textContent = r.message;
      else {
        shown = item.day;
        screen('Нет связи', 'Ответ сохранён в телефоне и отправится сам, когда появится интернет: оставьте страницу открытой или зайдите на неё позже. Если это срочно, перешлите ответ специалисту сообщением — внутри зашифрованные данные.', true);
      }
    });
  }
  function retry() {
    if (!waiting.length || sending) return;
    flush().then(function (out) {
      var days = Object.keys(out), ok = days.filter(function (d) { return out[d].state === 'sent'; }), bad = days.filter(function (d) { return out[d].state === 'refused'; });
      if (shown && out[shown] && out[shown].state === 'sent') sentScreen();
      if (bad.length) $('#ci-status').textContent = 'Ответ за ' + dayName(bad[0]) + ' не принят. ' + out[bad[0]].message;
      else if (ok.length) $('#ci-status').textContent = 'Ответ за ' + ok.map(dayName).join(', ') + ' отправлен.';
    });
  }
  window.addEventListener('online', retry);
  setInterval(retry, 30000);
  retry();
})();
