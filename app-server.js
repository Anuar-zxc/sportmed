/* AI Sports — кабинет, подключённый к серверу: вход, команда, сотрудники, журнал.
   Работает только там, где в asp-config.js указан адрес API. app.js передаёт сюда свои помощники (A)
   и обращается к экранам ниже; обмен данными — в asp-server.js. */
(function () {
  'use strict';
  window.ASPServerUI = function (A) {
    var esc = A.esc, icon = A.icon, num = A.num, plural = A.plural, toast = A.toast, ROLES = A.ROLES;
    var ORDER = ['doctor', 'coach', 'psych', 'admin'];
    var SCOPE = { doctor: 'готовность, нагрузка, риск, браслет и ЭКГ, заметки', coach: 'готовность, нагрузка и риск — без ЭКГ-индексов и заметок', psych: 'ответы чек-ина полностью, без нагрузки', admin: 'сотрудники, согласия и журнал — без показателей здоровья' };
    var typed = 0, adm;
    var S = window.ASPServer.create({
      api: A.api,
      role: function () { return A.isPilot() ? A.state.role : ''; },
      busy: busy, writing: writing, onData: onData, onStatus: paintStatus, onLost: onLost, onRejected: onRejected
    });
    function resetAdmin() { adm = { members: null, audit: null, next: null, at: 0, error: '' }; }
    resetAdmin();

    /* ======================= Общее ======================= */
    function roles() { return A.pilot && A.pilot.roles ? ORDER.filter(function (r) { return A.pilot.roles.indexOf(r) > -1; }) : []; }
    function has(r) { return roles().indexOf(r) > -1; }
    function hidden(field) { return !!A.pilot && A.pilot.hidden.indexOf(field) > -1; }
    function clampRole() { var r = roles(); if (r.length && r.indexOf(A.state.role) < 0) { A.state.role = r[0]; A.save(); } }
    function firstName(n) { return String(n || '').trim().split(' ')[0]; }
    function count(n, one, few, many) { return num(n) + ' ' + plural(n, one, few, many); }
    function people(n) { return count(n, 'спортсмен', 'спортсмена', 'спортсменов'); }
    function edits(n) { return count(n, 'правка', 'правки', 'правок'); }
    function note(text, cls, ic) { return '<div class="note ' + (cls || '') + '">' + icon(ic || 'info', 'icon-sm') + '<span>' + text + '</span></div>'; }
    function errText(e) { return e && (e.name === 'Error' || e.name === 'ServerError') ? e.message : 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.'; }
    function field(id, label, type, attrs, hint) {
      var pass = type === 'password';
      return '<div class="field"><label for="' + id + '">' + label + '</label>' + (pass ? '<span class="pass-box">' : '') +
        '<input class="input" id="' + id + '" type="' + type + '" ' + (attrs || '') + (hint ? ' aria-describedby="' + id + '-hint"' : '') + '>' +
        (pass ? '<button class="pass-eye" type="button" data-eye="' + id + '" aria-pressed="false">Показать</button></span>' : '') +
        (hint ? '<span class="muted" id="' + id + '-hint" style="font-size:12.5px">' + hint + '</span>' : '') + '</div>';
    }
    var ERR = '<span class="err" data-err role="alert"></span>';
    /* Отправка формы: кнопка занята, пока идёт запрос; ошибка — над кнопкой */
    function onSubmit(f, run) {
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var btn = f.querySelector('[type="submit"]'), err = f.querySelector('[data-err]');
        if (btn.hasAttribute('aria-busy')) return;
        if (err) err.textContent = '';
        // не disabled: у отключённой кнопки пропадает фокус, и Esc с Tab перестают работать в окне
        btn.setAttribute('aria-disabled', 'true'); btn.setAttribute('aria-busy', 'true');
        Promise.resolve().then(run).catch(function (x) { if (err) err.textContent = errText(x); }).then(function () { btn.removeAttribute('aria-disabled'); btn.removeAttribute('aria-busy'); });
      });
    }
    function value(id) { return document.getElementById(id).value; }
    function dialog(ic, title, sub, body, submit, run, cls) {
      return A.openModal('<div class="modal-head"><span class="mi" style="background:var(--ice-soft);color:var(--ice)">' + icon(ic) + '</span><div><h2 id="modal-title">' + title + '</h2>' + (sub ? '<p>' + sub + '</p>' : '') + '</div></div>' +
        '<form class="modal-body" novalidate>' + body + ERR +
        '<div class="modal-foot" style="margin-top:4px"><button class="btn btn-ghost" type="button" data-close>Отмена</button><button class="btn ' + (cls || 'btn-primary') + '" type="submit">' + submit + '</button></div></form>', {
        focus: 'form input:not([hidden]), form select, form textarea, form button',
        mount: function (m) { onSubmit(m.querySelector('form'), run); }
      });
    }
    /* Запрос от имени сотрудника. Если сеанс закончился, экран входа откроется сам, когда закроют окно */
    function api(method, path, body) {
      return S.onTeam(method, path, body).catch(function (e) { if (e.code === 'signed_out' || e.code === 'no_team') S.sync(); throw e; });
    }

    document.addEventListener('click', function (e) {
      var eye = e.target.closest('[data-eye]');
      if (eye) {
        var inp = document.getElementById(eye.getAttribute('data-eye')), show = inp.type === 'password';
        inp.type = show ? 'text' : 'password'; eye.textContent = show ? 'Скрыть' : 'Показать'; eye.setAttribute('aria-pressed', String(show));
        return;
      }
      var b = e.target.closest('[data-srv]');
      if (b && ACTIONS[b.getAttribute('data-srv')]) { A.closePopover(); ACTIONS[b.getAttribute('data-srv')](b.getAttribute('data-id')); }
    });
    document.addEventListener('input', function () { typed = Date.now(); });

    /* ======================= Экран входа ======================= */
    var DEMO = '<button class="btn btn-ghost btn-block" type="button" data-srv="guest">' + icon('spark', 'icon-sm') + 'Посмотреть демо без входа</button>';
    var TERMS = '<p class="wc-foot">Входя, вы принимаете <a href="/terms">условия использования</a> и <a href="/privacy">политику конфиденциальности</a>. Платформа не является медицинским изделием.</p>';
    function loading(text) { A.openWelcome('<h1 id="wc-title">Открываю кабинет</h1><p class="wc-sub" role="status">' + text + '</p>'); }
    /* На телефоне фокус в поле открывает клавиатуру и уводит заголовок с экрана, поэтому там его получает заголовок */
    function focusIn(id) {
      var touch = window.matchMedia('(pointer: coarse)').matches;
      setTimeout(function () {
        var el = document.getElementById(touch ? 'wc-title' : id);
        if (!el) return;
        if (touch) el.tabIndex = -1;
        el.focus({ preventScroll: touch });
      }, 80);
    }

    function signInScreen(msg) {
      var f = A.openWelcome('<h1 id="wc-title">Вход в кабинет</h1>' +
        '<p class="wc-sub">Для врача, тренера, психолога и администратора команды.</p>' + (msg ? note(esc(msg), 'warn', 'info') : '') +
        field('si-email', 'Почта', 'email', 'autocomplete="username" inputmode="email" maxlength="254" required') +
        field('si-pass', 'Пароль', 'password', 'autocomplete="current-password" maxlength="200" required') + ERR +
        '<button class="btn btn-primary btn-lg btn-block" type="submit">Войти</button>' + DEMO +
        '<p class="wc-sub" style="margin:0;font-size:13.5px">Нет пароля или забыли его? Попросите администратора команды прислать личную ссылку.</p>' + TERMS);
      onSubmit(f, function () {
        var email = value('si-email').trim(), pass = value('si-pass');
        if (!email || !pass) throw new Error('Введите почту и пароль');
        return S.signIn(email, pass).then(function () { return enter(true); });
      });
      focusIn('si-email');
    }
    /* Личная ссылка администратора: первый пароль или новый взамен забытого */
    function joinScreen(token) {
      loading('Проверяю ссылку…');
      S.call('POST', '/password-links/lookup', { token: token }).then(function (r) {
        var teams = r.teams.map(function (t) { return '«' + esc(t) + '»'; }).join(', ');
        var f = A.openWelcome('<h1 id="wc-title">Здравствуйте, ' + esc(firstName(r.name)) + '!</h1>' +
          '<p class="wc-sub">' + (r.purpose === 'invite' ? 'Вам открыт доступ к кабинету команды ' + teams + '. Придумайте пароль — дальше вы будете входить по почте и паролю.' : 'Придумайте новый пароль. На других устройствах кабинет закроется — там нужно будет войти заново.') + '</p>' +
          field('jn-email', 'Почта для входа', 'email', 'value="' + esc(r.email) + '" readonly autocomplete="username"') +
          field('jn-pass', 'Новый пароль', 'password', 'autocomplete="new-password" maxlength="200" required', 'От 10 символов. Удобно взять фразу из нескольких слов.') + ERR +
          '<button class="btn btn-primary btn-lg btn-block" type="submit">Сохранить и войти</button><button class="btn btn-ghost btn-block" type="button" data-srv="restart">Вернуться ко входу</button>' + TERMS);
        onSubmit(f, function () { return S.redeem(token, value('jn-pass')).then(function () { return enter(true); }); });
        focusIn('jn-pass');
      }, function (e) {
        if (S.isNet(e)) offlineScreen(function () { joinScreen(token); });
        else signInScreen('Эта ссылка уже использована или устарела. Если пароль ещё не задан, попросите администратора прислать новую.');
      });
    }
    var again = null;
    function offlineScreen(retry) {
      var waits = false;
      again = retry;
      try { for (var i = 0; i < localStorage.length; i++) if (localStorage.key(i).indexOf('asp_out_v1|') === 0) waits = true; } catch (e) { /* хранилище запрещено */ }
      var f = A.openWelcome('<h1 id="wc-title">Нет связи с сервером</h1>' +
        '<p class="wc-sub">Данные команды хранятся на сервере, поэтому без интернета кабинет не открыть.' + (waits ? ' Правки, которые не успели отправиться, сохранены в этом браузере и уйдут, когда связь появится.' : '') + '</p>' +
        '<button class="btn btn-primary btn-lg btn-block" type="submit">Попробовать ещё раз</button>' + DEMO);
      f.addEventListener('submit', function (e) { e.preventDefault(); if (again) { var go = again; again = null; go(); } });
    }
    window.addEventListener('online', function () { if (again) { var go = again; again = null; go(); } });
    function noTeamScreen() {
      A.openWelcome('<h1 id="wc-title">Нет доступа к команде</h1><p class="wc-sub">Вы вошли как ' + esc(S.user.email) + ', но доступ к командам закрыт. Обратитесь к администратору команды.</p>' +
        '<button class="btn btn-primary btn-lg btn-block" type="button" data-srv="signout">Выйти</button>' + DEMO);
    }

    function guestFlag(on) { try { if (on) sessionStorage.setItem('asp_guest', '1'); else sessionStorage.removeItem('asp_guest'); } catch (e) { /* noop */ } }
    function isGuest() { try { return sessionStorage.getItem('asp_guest') === '1'; } catch (e) { return false; } }
    function guest() {
      again = null; guestFlag(true);
      A.state.ws = 'demo'; A.save(); A.rebuild(); A.render(); A.closeWelcome();
    }
    function enter(hello) {
      again = null; guestFlag(false);
      if (!S.teams.length) { noTeamScreen(); return null; }
      var last = S.teams.filter(function (t) { return t.id === A.state.team; })[0];
      return openTeam((last || S.teams[0]).id, hello);
    }
    function openTeam(id, hello) {
      loading('Загружаю данные команды…');
      A.leaveTeam(); resetAdmin();
      return S.open(id).then(function (p) {
        if (!p) return;
        A.state.team = id; A.state.ws = 'pilot'; A.save();
        A.pilot = p; clampRole(); A.rebuild(); A.render(); A.closeWelcome(); paintStatus();
        if (hello) toast('Здравствуйте, ' + firstName(S.user.name) + '!');
      }, function (e) {
        if (e.code === 'signed_out') signInScreen();
        else if (e.code === 'no_team') { S.teams = S.teams.filter(function (t) { return t.id !== id; }); enter(hello); }
        else offlineScreen(function () { openTeam(id, hello); });
      });
    }
    function start() {
      if (incoming() === 'join') return;
      if (isGuest()) { guest(); return; }
      loading('Проверяю вход…');
      S.me().then(function (r) { if (r.user) enter(); else signInScreen(); }, function () { offlineScreen(start); });
    }
    /* Ссылки, которые открывают кабинет: #join= — задать пароль, #ci= — ответ спортсмена */
    function incoming() {
      var j = /^#join=([A-Za-z0-9_-]{20,100})$/.exec(location.hash), ci = /^#ci=/.test(location.hash), rep = ci && A.CX.parseReply(location.hash);
      if (!j && !ci) return '';
      history.replaceState(null, '', location.pathname);        // секрет не остаётся в адресной строке и истории
      if (j) { joinScreen(j[1]); return 'join'; }
      if (!rep) toast('Ссылка чек-ина повреждена', 'alert');
      else sendReplies([rep]).then(function (r) { toast(r.ok ? 'Чек-ин сохранён' : r.dup ? 'Этот чек-ин уже сохранён' : r.errors[0], r.errors.length ? 'alert' : ''); });
      return 'ci';
    }

    /* ======================= События синхронизации ======================= */
    function busy() {
      if (A.overlayOpen()) return true;
      var f = document.activeElement, roster = document.getElementById('srv-roster');
      return !!(roster && roster.value.trim()) || (A.view.contains(f) && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) && Date.now() - typed < 10000);
    }
    /* Недописанную форму экран входа не закрывает. Но открытое меню, карточка или форма, о которой забыли, не держат данные на экране */
    function writing() {
      var roster = document.getElementById('srv-roster');
      return Date.now() - typed < 600000 && !!(document.getElementById('modal-root') || (roster && roster.value.trim()));
    }
    function onData() {
      var was = A.pilot;
      A.pilot = S.pilot; adm.at = 0;
      if (A.state.ws !== 'pilot' || !was) return;       // сотрудник смотрит демо или команда ещё открывается
      clampRole(); A.refresh();
      var names = freshCheckins(was, S.pilot);
      if (names.length && !document.hidden) toast(names.length === 1 ? 'Новый чек-ин: ' + names[0] : 'Новых чек-инов: ' + names.length);
    }
    function freshCheckins(was, now) {
      var days = [-1, 0, 1].map(function (d) { var x = new Date(); x.setDate(x.getDate() + d); return A.isoOf(x); });
      return now.athletes.filter(function (a) {
        var o = was.records[a.id] || {}, n = now.records[a.id] || {};
        return days.some(function (d) { return n[d] && n[d].ci_ts && n[d].ci_ts !== (o[d] || {}).ci_ts; });
      }).map(function (a) { return a.name; });
    }
    function statusText() {
      if (!S.online) return 'нет связи';
      return S.sending() ? 'сохраняю…' : 'данные на сервере';
    }
    function paintStatus() {
      var pill = document.getElementById('sync-pill'), n = S.unsent();
      A.paintTeam();
      if (!A.isPilot() || S.online) { if (pill) { pill.remove(); document.documentElement.style.removeProperty('--pill'); } return; }
      if (!pill) { pill = document.createElement('div'); pill.id = 'sync-pill'; pill.className = 'sync-pill'; pill.setAttribute('role', 'status'); document.body.appendChild(pill); }
      pill.innerHTML = icon('alert', 'icon-sm') + '<span>' + (n ? 'Нет связи с сервером. ' + edits(n) + ' ' + plural(n, 'сохранена', 'сохранены', 'сохранено') + ' в этом браузере и ' + plural(n, 'уйдёт', 'уйдут', 'уйдёт') + ', когда связь появится' : 'Нет связи с сервером. Показаны последние загруженные данные') + '</span>';
      document.documentElement.style.setProperty('--pill', pill.offsetHeight + 8 + 'px');      // всплывающие сообщения встают над этой строкой
    }
    function onRejected(list) {
      toast(list.length === 1 ? 'Не сохранено: ' + list[0].message : 'Не сохранено правок: ' + list.length + '. ' + list[0].message, 'alert');
    }
    function onLost(code) {
      A.leaveTeam(); paintStatus();
      if (code === 'signed_out') { var n = S.unsent(); signInScreen('Сеанс закончился. Войдите снова' + (n ? ' — ' + edits(n) + ' ' + plural(n, 'отправится', 'отправятся', 'отправится') + ' после входа.' : '.')); return; }
      toast('Доступ к этой команде закрыт', 'alert');
      loading('Проверяю доступ…');
      S.me().then(function (r) { if (r.user) enter(); else signInScreen(); }, function () { offlineScreen(start); });
    }
    /* Вкладку оставили открытой на ночь: «сегодня» должно стать новым днём */
    setInterval(function () { if (A.isPilot() && !busy() && A.isoOf(new Date()) !== A.isoOf(A.model.today)) A.refresh(); }, 60000);

    /* ======================= Выход, пароль, команда ======================= */
    function signOut() {
      if (!S.user) { signInScreen(); return; }
      var leave = function () { return S.signOut().then(function () { A.leaveTeam(); paintStatus(); location.hash = '#/overview'; signInScreen(); }); };
      var fail = function (e) { if (e && e.code === 'signed_out') { onLost('signed_out'); return; } toast(errText(e), 'alert'); };
      if (!S.unsent()) { leave().catch(fail); return; }
      S.flush().then(leave).catch(function () {
        var n = S.unsent();
        dialog('alert', 'Выйти без отправки?', edits(n) + ' ещё не ' + plural(n, 'дошла', 'дошли', 'дошло') + ' до сервера. Если выйти сейчас, они пропадут.', '', 'Выйти и потерять правки', leave, 'btn-danger');
      });
    }
    function passwordModal() {
      dialog('lock', 'Сменить пароль', 'На других устройствах кабинет закроется',
        '<input type="email" value="' + esc(S.user.email) + '" autocomplete="username" readonly hidden>' +
        field('pw-old', 'Текущий пароль', 'password', 'autocomplete="current-password" maxlength="200" required') +
        field('pw-new', 'Новый пароль', 'password', 'autocomplete="new-password" maxlength="200" required', 'От 10 символов. Удобно взять фразу из нескольких слов.'),
        'Сменить пароль', function () {
          return S.call('PUT', '/session/password', { current: value('pw-old'), password: value('pw-new') }).then(function () { A.closeModal(); toast('Пароль изменён'); }, function (e) {
            throw e.code === 'bad_credentials' ? new Error('Текущий пароль неверный') : e;
          });
        });
    }
    function renameModal() {
      dialog('users', 'Название команды', '', field('rn-name', 'Название', 'text', 'maxlength="60" required value="' + esc(A.pilot.team.name) + '"'), 'Сохранить', function () {
        var name = value('rn-name').replace(/\s+/g, ' ').trim();
        if (!name) throw new Error('Укажите название');
        return api('PATCH', '', { name: name }).then(function () { S.team().name = name; A.closeModal(); toast('Команда переименована'); return S.sync(); });
      });
    }
    function rotateModal() {
      dialog('shield', 'Сменить ключ ссылок?', 'Все выданные ссылки на чек-ин перестанут работать. Новые ссылки нужно будет разослать заново.', '', 'Сменить ключ', function () {
        return api('POST', '/link-key').then(function () { A.closeModal(); toast('Ключ сменён. Разошлите новые ссылки.'); return S.sync(); });
      }, 'btn-danger');
    }

    /* ======================= Чек-ины ======================= */
    /* Личные ссылки: сервер отдаёт готовую часть после «#», ключ команды кабинету не нужен */
    function invites(list) {
      return S.flush().then(function () { return api('POST', '/invites', { athletes: list.map(function (a) { return a.id; }) }); }).then(function (rows) {
        var by = {};
        rows.forEach(function (r) { by[r.athlete] = r.hash; });
        return list.map(function (a) { return by[a.id] ? A.checkinBase() + '#' + by[a.id] : ''; });
      });
    }
    /* Ответы, которые спортсмен прислал сообщением: проверяет и сохраняет их сервер */
    function sendReplies(list) {
      var out = { ok: 0, dup: 0, errors: [] };
      function one(r, tries) {
        return S.call('POST', '/checkins', { team: r.teamId, athlete: r.athleteId, blob: r.blob }).then(function (x) { out[x.status === 'duplicate' ? 'dup' : 'ok']++; }, function (e) {
          if (e.status === 429 && tries) return new Promise(function (go) { setTimeout(go, 1500); }).then(function () { return one(r, tries - 1); });
          out.errors.push(errText(e));
        });
      }
      return list.reduce(function (p, r) { return p.then(function () { return one(r, 4); }); }, Promise.resolve()).then(function () { S.sync(); return out; });
    }
    function inboxModal() {
      dialog('brain', 'Ответы из мессенджера', 'Обычно чек-ин приходит в кабинет сам. Если спортсмен прислал ответ ссылкой — вставьте сообщение сюда, можно сразу несколько',
        '<div class="field"><label for="ib-text">Ссылки-ответы</label><textarea class="textarea mono" id="ib-text" rows="6" placeholder="https://…/app#ci=…"></textarea></div><div id="ib-out" aria-live="polite"></div>',
        'Сохранить ответы', function () {
          var list = A.CX.parseReplies(value('ib-text'));
          if (!list.length) throw new Error('Не нашёл ни одной ссылки чек-ина. Скопируйте сообщение спортсмена целиком.');
          return sendReplies(list).then(function (r) {
            var parts = [];
            if (r.ok) parts.push('сохранено: ' + r.ok);
            if (r.dup) parts.push('уже были в журнале: ' + r.dup);
            if (r.errors.length) parts.push('не принято: ' + r.errors.length + ' — ' + r.errors.filter(function (x, i, l) { return l.indexOf(x) === i; }).join(' '));
            document.getElementById('ib-out').innerHTML = note('Ответов найдено: ' + list.length + '. ' + esc(parts.join('; ')), r.errors.length ? 'warn' : 'ok-note', r.errors.length ? 'alert' : 'check');
            if (r.ok || r.dup) document.getElementById('ib-text').value = '';
          });
        });
    }

    /* ======================= Состав ======================= */
    function addRoster(text) {
      var r = A.parseRoster(text);
      if (!r.list.length) throw new Error('Добавьте хотя бы одного спортсмена: имя или код от 2 символов');
      A.pilot.athletes = A.pilot.athletes.concat(A.rosterAthletes(r.list, A.pilot.athletes));
      A.savePilot(); A.rebuild(); A.render();
      toast('В составе ' + people(A.pilot.athletes.length) + (r.errs.length ? '. Пропущено строк: ' + r.errs.length : ''));
    }
    function setupHtml() {
      return '<div class="page-head"><div><h1>Состав команды</h1><p>В команде «' + esc(A.pilot.team.name) + '» пока нет спортсменов. Добавьте их, и кабинет заработает.</p></div></div>' + setupPanels() + A.footerStrip();
    }
    function setupPanels() {
      return '<div class="grid g-main" style="align-items:start"><section class="panel"><div class="panel-head"><div><h2>Добавить спортсменов</h2><p>Один спортсмен в строке: «код или имя; позиция; номер». Позиция и номер необязательны</p></div></div>' +
        '<form class="panel-body" id="srv-roster-form" novalidate style="display:flex;flex-direction:column;gap:12px"><div class="field"><label class="sr-only" for="srv-roster">Состав — один спортсмен в строке</label><textarea class="textarea" id="srv-roster" rows="8" placeholder="Спортсмен-01; нападающий; 7&#10;Спортсмен-02; вратарь; 1&#10;Спортсмен-03"></textarea></div>' + ERR +
        '<button class="btn btn-primary" type="submit" style="align-self:flex-start">' + icon('check', 'icon-sm') + 'Добавить в состав</button>' +
        note('Рекомендуем коды вместо фамилий: так в системе не будет лишних персональных данных. До внесения данных получите письменное согласие спортсмена.', '', 'shield') + '</form></section>' +
        (canImport() ? '<section class="panel"><div class="panel-head"><div><h2>Команда уже велась в браузере?</h2><p>Состав, история и согласия переносятся целиком</p></div></div><div class="panel-body" style="display:flex;flex-direction:column;gap:12px;align-items:flex-start"><p class="muted" style="margin:0;font-size:13.5px">Подойдёт команда, сохранённая в этом браузере, или файл резервной копии с другого устройства.</p><button class="btn btn-ghost" type="button" data-srv="import">' + icon('upload', 'icon-sm') + 'Перенести команду</button></div></section>' : '') + '</div>';
    }
    function mountSetup() {
      var f = document.getElementById('srv-roster-form');
      if (f) onSubmit(f, function () { addRoster(value('srv-roster')); });
    }
    function removeAthlete(a) {
      var days = Object.keys(A.pilot.records[a.id] || {}).length;
      dialog('trash', 'Удалить ' + esc(a.short) + '?', 'Профиль и ' + count(days, 'день записей', 'дня записей', 'дней записей') + ' будут удалены у всей команды. Вернуть их сможет только администратор сервера из резервной копии.', '', 'Удалить', function () {
        A.pilot.athletes = A.pilot.athletes.filter(function (x) { return x.id !== a.id; });
        delete A.pilot.records[a.id];
        A.savePilot(); A.rebuild(); A.closeAll(); A.render(); toast('Спортсмен удалён из состава');
      }, 'btn-danger');
    }

    /* ----- перенос команды, которая велась в браузере ----- */
    function canImport() { return has('admin') || has('doctor'); }
    function teamSize(t) { return Object.keys(t.records).reduce(function (n, k) { return n + Object.keys(t.records[k]).length; }, 0); }
    function importModal() {
      var mine = A.loadLocalTeam();
      if (mine) mine = A.sanitizeBackup(Object.assign({}, mine, { app: 'ai-sports-pilot' }));
      A.openModal('<div class="modal-head"><span class="mi" style="background:var(--ice-soft);color:var(--ice)">' + icon('upload') + '</span><div><h2 id="modal-title">Перенести команду</h2><p>В «' + esc(A.pilot.team.name) + '». Дни, которые уже есть на сервере, не изменятся</p></div></div>' +
        '<div class="modal-body">' +
        (mine ? '<div class="sys-row"><span class="grow"><b>«' + esc(mine.team.name) + '» — в этом браузере</b><span>' + people(mine.athletes.length) + ' · ' + count(teamSize(mine), 'запись', 'записи', 'записей') + '</span></span><button class="btn btn-primary btn-sm" type="button" id="im-local">Перенести</button></div>' : '') +
        A.restoreHtml('Из файла резервной копии') +
        note('Имена, журнал и ссылки из браузера не переносятся: у сотрудников теперь свои учётные записи, а спортсменам нужно разослать новые ссылки на чек-ин.') + '</div>', {
        mount: function (m) {
          var out = m.querySelector('#bk-out');
          function send(p, local) {
            out.innerHTML = note('Переношу: ' + people(p.athletes.length) + '…');
            S.flush().then(function () { return api('POST', '/import', { athletes: p.athletes, records: p.records, consents: p.consents }); }).then(function (r) {
              out.innerHTML = note('<b>Готово.</b> Добавлено: ' + people(r.athletes) + ', ' + count(r.days, 'день записей', 'дня записей', 'дней записей') + '.' + (r.kept ? ' Уже были на сервере и не изменены: ' + num(r.kept) + '.' : '') + (r.skipped ? ' Пропущено из-за недопустимых значений: ' + num(r.skipped) + '.' : '') + ' Теперь раздайте спортсменам новые ссылки.', r.skipped ? 'warn' : 'ok-note', r.skipped ? 'alert' : 'check') +
                (local ? '<button class="btn btn-ghost btn-block" type="button" id="im-forget" style="margin-top:10px">' + icon('trash', 'icon-sm') + 'Удалить копию из этого браузера</button>' : '');
              var fg = out.querySelector('#im-forget');
              if (fg) fg.addEventListener('click', function () { A.forgetLocalTeam(); A.closeModal(); toast('Копия удалена из браузера. Данные — на сервере.'); });
              return S.sync();
            }).catch(function (e) { out.innerHTML = note(esc(errText(e)), 'warn', 'alert'); });
          }
          A.mountRestore(m, send);
          var b = m.querySelector('#im-local');
          if (b) b.addEventListener('click', function () { b.disabled = true; send(mine, true); });
        }
      });
    }

    /* ======================= Администрирование ======================= */
    function loadAdmin() {
      var team = S.teamId;
      adm.at = Date.now();
      Promise.all([api('GET', '/members'), api('GET', '/audit?limit=60')]).then(function (r) {
        if (team !== S.teamId) return;
        adm.members = r[0]; adm.audit = r[1].items; adm.next = r[1].next; adm.error = ''; adm.at = Date.now();
        repaint();
      }, function (e) { adm.error = errText(e); repaint(); });
    }
    var later = 0;
    function repaint() {
      clearTimeout(later);
      if (A.current.page !== 'admin' || !A.isPilot()) return;
      if (busy()) later = setTimeout(repaint, 400); else A.render(true);
    }
    function changed(p, msg) { return p.then(function () { A.closeModal(); adm.at = 0; loadAdmin(); if (msg) toast(msg); return S.sync(); }); }
    function member(id) { return (adm.members || []).filter(function (m) { return String(m.id) === String(id); })[0]; }

    function membersPanel() {
      var list = adm.members, wait = '<tr><td colspan="5"><div class="empty">' + icon(adm.error ? 'alert' : 'refresh') + esc(adm.error || 'Загружаю список…') + '</div></td></tr>';
      return '<section class="panel" aria-labelledby="mb-title"><div class="panel-head"><div><h2 id="mb-title">Сотрудники и роли</h2><p>Каждый входит под своей почтой и паролем. Роль определяет, какие данные видны</p></div><button class="btn btn-primary btn-sm" type="button" data-srv="member-add">' + icon('plus', 'icon-sm') + 'Добавить</button></div>' +
        '<div class="table-wrap"><table class="table staff-table"><caption class="sr-only">Сотрудники команды</caption><thead><tr><th scope="col">Сотрудник</th><th scope="col">Роли</th><th scope="col">Был в кабинете</th><th scope="col">Доступ</th><th scope="col"><span class="sr-only">Действия</span></th></tr></thead><tbody>' +
        (list ? list.map(function (u) {
          var me = u.id === S.user.id;
          return '<tr tabindex="-1" style="cursor:default"' + (u.active ? '' : ' class="staff-off"') + '><td><span class="person"><span class="avatar ' + A.avClass('u' + u.id) + '">' + esc(A.initialsOf(u.name)) + '</span><span><b>' + esc(u.name) + (me ? ' <span class="muted">— вы</span>' : '') + '</b><span>' + esc(u.email) + '</span></span></span></td>' +
            '<td><span class="chips">' + u.roles.map(function (r) { return '<span class="badge plain mute">' + ROLES[r].title + '</span>'; }).join('') + '</span></td>' +
            '<td class="muted" style="font-size:13px">' + (!u.joined ? '<span class="badge warn plain">ждёт пароля</span>' : u.lastSeen ? A.fmtTime.format(new Date(u.lastSeen)) : '—') + '</td>' +
            '<td><span class="switch"><input type="checkbox" data-srv-active="' + u.id + '" ' + (u.active ? 'checked' : '') + (me ? ' disabled' : '') + ' aria-label="Доступ: ' + esc(u.name) + '"><span class="track"></span></span></td>' +
            '<td class="j-actions"><button class="icon-btn" type="button" data-srv="member-edit" data-id="' + u.id + '" aria-label="Изменить: ' + esc(u.name) + '">' + icon('sliders') + '</button>' +
            (me ? '' : '<button class="icon-btn" type="button" data-srv="member-link" data-id="' + u.id + '" aria-label="Ссылка для пароля: ' + esc(u.name) + '">' + icon('link') + '</button><button class="icon-btn" type="button" data-srv="member-remove" data-id="' + u.id + '" aria-label="Удалить: ' + esc(u.name) + '">' + icon('trash') + '</button>') + '</td></tr>';
        }).join('') : wait) + '</tbody></table></div>' +
        '<div class="panel-foot"><span>' + icon('lock', 'icon-sm') + ' Администратор управляет доступом, но не видит показатели здоровья</span></div></section>';
    }
    function rosterPanel() {
      var today = A.isoOf(new Date());
      return '<section class="panel" aria-labelledby="rs-title"><div class="panel-head"><div><h2 id="rs-title">Состав <span class="badge plain mute">' + A.pilot.athletes.length + '</span></h2><p>Только состав и отметки о чек-инах, без ответов спортсменов</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-ghost btn-sm" type="button" data-action="team-links">' + icon('link', 'icon-sm') + 'Ссылки на чек-ин</button><button class="btn btn-ghost btn-sm" type="button" data-srv="roster-add">' + icon('plus', 'icon-sm') + 'Добавить</button></div></div>' +
        '<div class="table-wrap"><table class="table"><caption class="sr-only">Состав команды</caption><thead><tr><th scope="col">Спортсмен</th><th scope="col">Номер</th><th scope="col">Чек-ин сегодня</th><th scope="col">Согласие</th><th scope="col"><span class="sr-only">Действия</span></th></tr></thead><tbody>' +
        A.model.athletes.map(function (a) {
          var r = (A.pilot.records[a.id] || {})[today];
          return '<tr tabindex="-1" style="cursor:default"><td><span class="person">' + A.avatar(a) + '<span><b>' + esc(a.short) + '</b><span>' + esc(a.posName) + '</span></span></span></td><td class="num">' + (a.num == null ? '—' : esc(a.num)) + '</td>' +
            '<td>' + (checked(r) ? '<span class="badge ok plain">есть</span>' : '<span class="badge mute plain">нет</span>') + '</td><td>' + CONSENT_BADGE[consentState(a.id)] + '</td>' +
            '<td class="j-actions"><button class="icon-btn" type="button" data-srv="athlete-remove" data-id="' + a.id + '" aria-label="Удалить: ' + esc(a.short) + '">' + icon('trash') + '</button></td></tr>';
        }).join('') + '</tbody></table></div></section>';
    }
    var CONSENT_BADGE = {
      given: '<span class="badge ok plain">получено</span>', '': '<span class="badge warn plain">нет отметки</span>',
      parent: '<span class="badge warn plain">нужно от родителя</span>', withdrawn: '<span class="badge bad plain">отозвано</span>'
    };
    /* Согласие на данные о здоровье. Спортсмен мог дать или отозвать его сам, в приложении */
    function consentState(id) {
      var c = (A.pilot.consents || {})[id] || {}, own = A.pilot.ownConsents[id] || {};
      if ((own.personal && !c.personal) || (own.health && !c.health && c.adult)) return 'withdrawn';
      return c.health ? 'given' : c.personal && !c.adult ? 'parent' : '';
    }
    function consentNote(id) {
      var st = consentState(id), own = A.pilot.ownConsents[id] || {}, at = A.fmtTime.format(new Date(own.health || own.personal || 0));
      return st === 'given' && own.health ? note('Согласие на данные о здоровье спортсмен дал в приложении: ' + at + '.', 'ok-note', 'check')
        : st === 'parent' ? note('В приложении спортсмен указал, что ему нет 18 лет. Получите письменное согласие родителя и включите «Данные о здоровье». До этого сервер не принимает его данные из приложения.', 'warn', 'alert')
          : st === 'withdrawn' ? note('Спортсмен отозвал согласие в приложении: ' + at + '. Удалите его из состава — вместе с профилем удалятся все записи.', 'warn', 'alert') : '';
    }
    /* Администратору сервер отдаёт только отметку, что чек-ин был */
    function checked(r) { return !!r && (r.ci || r.readiness != null); }

    function adminHtml() {
      var ath = A.pilot.athletes, n = ath.length, list = adm.members || [], mv = A.modelVersion(), f = A.state.auditFilter || 'all';
      var filled = 0, days = [];
      for (var i = 0; i < 7; i++) { var d = new Date(); d.setDate(d.getDate() - i); days.push(A.isoOf(d)); }
      ath.forEach(function (a) { days.forEach(function (iso) { if (checked((A.pilot.records[a.id] || {})[iso])) filled++; }); });
      var coverage = n ? Math.round(filled / (n * 7) * 100) : 0, health = ath.filter(function (a) { return A.consentOf(a.id, 'health'); }).length;
      var shown = (adm.audit || []).filter(function (e) { return A.auditMatch(e, f); });
      function kpi(title, ic, cls, val, foot) { return '<article class="panel kpi"><div class="kpi-top"><span>' + title + '</span><span class="kpi-ic ' + cls + '">' + icon(ic, 'icon-sm') + '</span></div><div class="kpi-mid"><span class="kpi-val">' + val + '</span></div><div class="kpi-foot">' + foot + '</div></article>'; }
      function sys(t, sub, cls, badge, btn) { return '<div class="sys-row"><span class="grow"><b>' + t + '</b><span>' + sub + '</span></span>' + (btn || '') + (badge ? '<span class="badge ' + cls + '">' + badge + '</span>' : '') + '</div>'; }
      return A.pageHead('admin', '<button class="btn btn-ghost" type="button" data-action="audit-export">' + icon('download') + '<span class="lbl">Журнал в CSV</span></button>') +
        '<div class="grid g-4">' +
          kpi('Спортсмены', 'users', 'i', n, '<span class="delta flat">' + num(A.recordCount()) + '</span>записей в базе') +
          kpi('Чек-ины за 7 дней', 'brain', 'm', coverage + '<small>%</small>', '<span class="delta ' + (coverage >= 70 ? 'up' : 'down') + '">' + filled + ' из ' + n * 7 + '</span>ожидаемых ответов') +
          kpi('Согласия на данные', 'shield', 'v', health + '<small>/ ' + n + '</small>', '<span class="delta ' + (health === n ? 'up' : 'down') + '">' + (n - health) + '</span>без отметки о согласии') +
          kpi('Сотрудники', 'admin', 'o', adm.members ? list.filter(function (u) { return u.active; }).length : '…', '<span class="delta flat">' + list.filter(function (u) { return !u.joined; }).length + '</span>ещё не задали пароль') +
        '</div>' +
        membersPanel() + (n ? '' : setupPanels()) +
        '<div class="grid ' + (n ? 'g-main' : '') + '">' + (n ? rosterPanel() : '') +
          '<section class="panel" aria-labelledby="sc-title"><div class="panel-head"><div><h2 id="sc-title">Безопасность и данные</h2><p>Рабочее пространство «' + esc(A.pilot.team.name) + '»</p></div></div><div class="panel-body" style="display:flex;flex-direction:column;gap:10px">' +
            sys('Название', esc(A.pilot.team.name) + (A.pilot.team.sport ? ' · ' + esc(A.pilot.team.sport) : ''), '', '', '<button class="btn btn-quiet btn-sm" type="button" data-srv="rename">Изменить</button>') +
            sys('Хранение', 'База на сервере. Профили и записи спортсменов зашифрованы, доступ — по ролям', 'ok', 'Сервер') +
            sys('Ключ ссылок чек-ина', 'Создан ' + A.agoText(A.pilot.team.linkKeyAt), 'ok', 'Активен', '<button class="btn btn-quiet btn-sm" type="button" data-action="rotate-key">Сменить</button>') +
            sys('Перенос из браузера', 'Команда из этого браузера или файла резервной копии', '', '', '<button class="btn btn-quiet btn-sm" type="button" data-srv="import">Перенести</button>') +
            sys('Модели ИИ v' + mv, 'Прогноз готовности считает сервер, риск травмы — браузер', 'ok', 'Активно') +
          '</div></section></div>' +
        '<div class="grid g-main"><section class="panel" aria-labelledby="au-title"><div class="panel-head"><div><h2 id="au-title">Журнал аудита</h2><p>Кто, что и когда сделал. Записи ведёт сервер, изменить или очистить их из кабинета нельзя</p></div></div>' +
          '<div class="table-tools"><div class="left">' + A.auditSeg(f) + '</div></div>' +
          '<div class="audit-list">' + (shown.map(A.auditRow).join('') || '<div class="empty">' + icon(adm.audit ? 'search' : 'refresh') + (adm.audit ? 'В этой категории среди загруженных событий ничего нет.' : esc(adm.error || 'Загружаю журнал…')) + '</div>') + '</div>' +
          '<div class="panel-foot"><span>Показано ' + shown.length + '</span>' + (adm.next ? '<button class="btn btn-ghost btn-sm" type="button" data-srv="audit-more">Показать ещё</button>' : '<span>Это весь журнал</span>') + '</div></section>' +
          A.consentPanel() + '</div>' + A.footerStrip();
    }
    function mountAdmin() {
      mountSetup();
      if (Date.now() - adm.at > 15000) loadAdmin();
      A.view.querySelectorAll('[data-srv-active]').forEach(function (el) {
        el.addEventListener('change', function () {
          var u = member(el.getAttribute('data-srv-active')), on = el.checked;
          changed(api('PATCH', '/members/' + u.id, { active: on }), (on ? 'Доступ открыт: ' : 'Доступ закрыт: ') + u.name).catch(function (e) { el.checked = !on; toast(errText(e), 'alert'); });
        });
      });
    }
    function moreAudit() {
      api('GET', '/audit?limit=200&before=' + adm.next).then(function (r) { adm.audit = adm.audit.concat(r.items); adm.next = r.next; repaint(); }).catch(function (e) { toast(errText(e), 'alert'); });
    }
    function exportAudit() {
      var all = [];
      (function page(before) {
        return api('GET', '/audit?limit=1000' + (before ? '&before=' + before : '')).then(function (r) { all = all.concat(r.items); return r.next && all.length < 100000 ? page(r.next) : null; });
      })().then(function () { A.saveAudit(all); report('audit'); }).catch(function (e) { toast(errText(e), 'alert'); });
    }

    /* ----- сотрудники ----- */
    function rolesField(on) {
      return '<fieldset class="field role-checks"><legend class="label">Роли</legend>' + ORDER.map(function (r) {
        return '<label class="check"><input type="checkbox" name="mb-role" value="' + r + '"' + (on.indexOf(r) > -1 ? ' checked' : '') + '><span><b>' + ROLES[r].title + '</b><span class="muted">' + SCOPE[r] + '</span></span></label>';
      }).join('') + '</fieldset>';
    }
    function pickedRoles() {
      var r = Array.prototype.map.call(document.querySelectorAll('[name="mb-role"]:checked'), function (x) { return x.value; });
      if (!r.length) throw new Error('Отметьте хотя бы одну роль');
      return r;
    }
    function staffName() { var v = value('mb-name').replace(/\s+/g, ' ').trim(); if (v.length < 2) throw new Error('Укажите имя и фамилию'); return v; }
    function memberAdd() {
      dialog('users', 'Новый сотрудник', 'Доступ только к команде «' + esc(A.pilot.team.name) + '»',
        field('mb-name', 'Имя и фамилия', 'text', 'maxlength="60" autocomplete="off" required placeholder="Например, Асель Жумабаева"') +
        field('mb-email', 'Почта для входа', 'email', 'maxlength="254" autocomplete="off" required placeholder="name@team.kz"') + rolesField([]),
        'Добавить', function () {
          var body = { name: staffName(), email: value('mb-email').trim(), roles: pickedRoles() };
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) throw new Error('Проверьте почту: похоже, в адресе опечатка');
          return api('POST', '/members', body).then(function (r) {
            loadAdmin();
            if (r.link) linkModal(r.name, r.link, true);
            else { A.closeModal(); toast('Доступ открыт: ' + r.name + ' входит под своим паролем'); }
          });
        });
    }
    function linkModal(name, token, first) {
      var url = location.origin + location.pathname + '#join=' + token;
      A.openModal('<div class="modal-head"><span class="mi" style="background:var(--ice-soft);color:var(--ice)">' + icon('link') + '</span><div><h2 id="modal-title">Ссылка для ' + (first ? 'первого входа' : 'нового пароля') + '</h2><p>' + esc(name) + '</p></div></div>' +
        '<div class="modal-body">' + note('Отправьте ссылку лично: кто её откроет, тот и задаст пароль. Она работает один раз и действует ' + (first ? '3 дня' : 'сутки') + '. Письмо кабинет сам не отправляет.', '', 'shield') +
        '<div class="field"><label for="ln-url">Ссылка</label><input class="input mono" id="ln-url" readonly value="' + esc(url) + '"></div></div>' +
        '<div class="modal-foot"><button class="btn btn-ghost" type="button" data-close>Готово</button><button class="btn btn-primary" type="button" id="ln-copy">' + icon('link', 'icon-sm') + 'Скопировать ссылку</button></div>', {
        focus: '#ln-copy',
        mount: function (m) {
          m.querySelector('#ln-copy').addEventListener('click', function () { A.copyText(url, 'Ссылка скопирована — отправьте её лично'); });
          m.querySelector('#ln-url').addEventListener('focus', function () { this.select(); });
        }
      });
    }
    function memberEdit(id) {
      var u = member(id); if (!u) return;
      dialog('sliders', 'Сотрудник', esc(u.email), field('mb-name', 'Имя и фамилия', 'text', 'maxlength="60" autocomplete="off" required value="' + esc(u.name) + '"') + rolesField(u.roles), 'Сохранить', function () {
        return changed(api('PATCH', '/members/' + u.id, { name: staffName(), roles: pickedRoles() }).then(function () { if (u.id === S.user.id) S.user.name = staffName(); }), 'Сохранено');
      });
    }
    function memberLink(id) {
      var u = member(id); if (!u) return;
      dialog('link', 'Выдать ссылку для пароля?', esc(u.name), note(u.joined ? 'По ссылке сотрудник задаст новый пароль. Старый пароль работает, пока новый не задан.' : 'Сотрудник ещё не задал пароль. Прежняя ссылка перестанет работать.'), 'Выдать ссылку', function () {
        return api('POST', '/members/' + u.id + '/password-link').then(function (r) { loadAdmin(); linkModal(u.name, r.link, !u.joined); });
      });
    }
    function memberRemove(id) {
      var u = member(id); if (!u) return;
      dialog('trash', 'Удалить сотрудника?', esc(u.name) + ' потеряет доступ к команде. Его записи в журнале аудита останутся.', '', 'Удалить', function () { return changed(api('DELETE', '/members/' + u.id), 'Сотрудник удалён: ' + u.name); }, 'btn-danger');
    }

    /* ======================= Приложение на телефоне ======================= */
    function issues(r) { return r === 'doctor' || r === 'coach'; }       // кому сервер разрешает выдавать коды и входить в приложение
    function untilText(ms) { return 'действует до ' + A.fmtTime.format(new Date(ms)); }
    function codeHtml(code) { return '<b class="app-code">' + code.slice(0, 3) + ' ' + code.slice(3) + '</b>'; }
    function phoneText(p) { return esc(p.device) + ' · на связи ' + A.agoText(p.seen); }
    function modalHead(ic, title, sub) { return '<div class="modal-head"><span class="mi" style="background:var(--ice-soft);color:var(--ice)">' + icon(ic) + '</span><div><h2 id="modal-title">' + title + '</h2><p>' + sub + '</p></div></div>'; }

    /* Телефоны спортсменов: кто вошёл, кому выдан код. Код показываем один раз — на сервере остаётся только его отпечаток */
    function phonesModal(id) {
      var list = id ? [A.byId(id)] : A.model.athletes, may = roles().some(issues), phones = null, codes = {};
      A.openModal(modalHead('phone', 'Вход в приложение', id ? esc(list[0].short) : 'По личному коду, один раз на каждом телефоне') +
        '<div class="modal-body"><div id="ph-list"><p class="muted" role="status" style="margin:0">Загружаю…</p></div>' +
        note(may ? 'Отправьте код лично спортсмену: кто его введёт, тот увидит показатели этого спортсмена и сможет отвечать за него. Когда спортсмен войдёт с нового телефона, прежний отключится.' : 'Коды выдают врач и тренер: по коду открываются показатели здоровья. Администратор может отключить потерянный телефон.', '', 'shield') + '</div>' +
        '<div class="modal-foot" id="ph-foot"><button class="btn btn-ghost" type="button" data-close>Готово</button></div>', {
        cls: id ? '' : 'wide', focus: '.modal-close',
        mount: function (m) {
          var box = m.querySelector('#ph-list'), foot = m.querySelector('#ph-foot');
          function row(a) {
            var p = phones[a.id] || {}, c = codes[a.id], used = p.device || p.codeUntil;
            function b(act, cls, text) { return '<button class="btn ' + cls + ' btn-sm" type="button" data-ph="' + act + '" data-id="' + esc(a.id) + '" aria-label="' + text + ': ' + esc(a.short) + '">' + text + '</button>'; }
            return '<div class="link-row"><span class="person">' + A.avatar(a) + '<span><b>' + esc(a.short) + '</b><span>' + (c ? 'Код ' + untilText(c.expires) : p.device ? phoneText(p) : p.codeUntil ? 'Код выдан, ' + untilText(p.codeUntil) : 'Не подключён') + '</span></span></span>' +
              '<span class="link-actions">' + (c ? codeHtml(c.code) + b('copy', 'btn-ghost', 'Копировать') : (may ? b('issue', 'btn-ghost', used ? 'Новый код' : 'Выдать код') : '') + (used ? b('off', 'btn-quiet', p.device ? 'Отключить' : 'Отменить код') : '')) + '</span></div>';
          }
          function draw() {
            var free = list.filter(function (a) { return !(phones[a.id] || {}).device && !codes[a.id]; }), shown = list.filter(function (a) { return codes[a.id]; });
            box.innerHTML = '<div class="links-list">' + list.map(row).join('') + '</div>';
            foot.innerHTML = (id ? '' : (may && free.length ? '<button class="btn btn-ghost" type="button" data-ph="all">Выдать код всем без телефона (' + free.length + ')</button>' : '') +
              (shown.length > 1 ? '<button class="btn btn-ghost" type="button" data-ph="copy-all">' + icon('link', 'icon-sm') + 'Скопировать список</button>' : '')) + '<button class="btn btn-primary" type="button" data-close>Готово</button>';
          }
          function issue(ids) {
            // новый спортсмен мог ещё не дойти до сервера
            return S.flush().then(function () { return api('POST', '/app-codes', { athletes: ids }); }).then(function (r) {
              Object.keys(r).forEach(function (k) { codes[k] = r[k]; });
              draw();
              var next = box.querySelector('[data-ph="copy"][data-id="' + ids[0] + '"]');
              if (next) next.focus();
            });
          }
          m.addEventListener('click', function (e) {
            var btn = e.target.closest('[data-ph]'), act = btn && btn.getAttribute('data-ph'), aid = btn && btn.getAttribute('data-id'), a = aid && A.byId(aid), ids;
            if (!btn || btn.hasAttribute('aria-busy')) return;
            if (act === 'copy') { A.copyText('AI Sports: ваш код для входа в приложение — ' + codes[aid].code + '. Код ' + untilText(codes[aid].expires) + ' и подходит только вам, никому его не передавайте.', 'Сообщение с кодом скопировано — отправьте его лично'); return; }
            if (act === 'copy-all') { A.copyText(list.filter(function (x) { return codes[x.id]; }).map(function (x) { return x.short + ' — ' + codes[x.id].code; }).join('\n'), 'Список скопирован. Раздайте коды лично, не в общий чат'); return; }
            if (act === 'off') {
              dialog('phone', phones[aid].device ? 'Отключить телефон?' : 'Отменить код?', esc(a.short) + (phones[aid].device ? ' выйдет из приложения. Чтобы войти снова, понадобится новый код.' : ': выданный код перестанет работать.'), '', phones[aid].device ? 'Отключить' : 'Отменить код', function () {
                return api('DELETE', '/phones/' + encodeURIComponent(aid)).then(function () { phonesModal(id); toast(phones[aid].device ? 'Телефон отключён' : 'Код отменён'); });
              }, 'btn-danger');
              return;
            }
            ids = act === 'all' ? list.filter(function (x) { return !(phones[x.id] || {}).device && !codes[x.id]; }).map(function (x) { return x.id; }) : [aid];
            btn.setAttribute('aria-busy', 'true');
            issue(ids).catch(function (x) { btn.removeAttribute('aria-busy'); toast(errText(x), 'alert'); });
          });
          api('GET', '/phones').then(function (r) { phones = r; draw(); }).catch(function (x) { box.innerHTML = note(esc(errText(x)), 'warn', 'alert'); });
        }
      });
    }
    /* Свой телефон. Код создаёт только сам сотрудник: по нему открывается то же, что он видит в кабинете */
    function ownPhoneModal() {
      function own(method) { return S.call(method, '/session/phone').catch(function (e) { if (e.code === 'signed_out') S.sync(); throw e; }); }
      A.openModal(modalHead('phone', 'Приложение на вашем телефоне', 'В нём видно то же, что и в кабинете') +
        '<div class="modal-body"><div id="op-box" aria-live="polite" style="display:flex;flex-direction:column;gap:14px"></div></div>' +
        '<div class="modal-foot"><button class="btn btn-ghost" type="button" data-close>Закрыть</button><button class="btn btn-primary" type="button" id="op-code">Показать код</button></div>', {
        focus: '#op-code',
        mount: function (m) {
          var box = m.querySelector('#op-box'), btn = m.querySelector('#op-code');
          function fail(x) { box.innerHTML = note(esc(errText(x)), 'warn', 'alert'); }
          function draw(p) {
            box.innerHTML = p.device ? '<div class="sys-row"><span class="grow"><b>' + esc(p.device) + '</b><span>На связи ' + A.agoText(p.seen) + '</span></span><button class="btn btn-quiet btn-sm" type="button" id="op-off">Отключить</button></div>' : '<p class="muted" style="margin:0">Телефон не подключён. Откройте приложение, нажмите здесь «Показать код» и введите его на телефоне.</p>';
            if (p.device) box.querySelector('#op-off').addEventListener('click', function () { own('DELETE').then(function () { return own('GET'); }).then(function (r) { draw(r); btn.focus(); toast('Телефон отключён'); }).catch(fail); });
          }
          btn.addEventListener('click', function () {
            own('POST').then(function (r) {
              box.innerHTML = '<p class="app-code-big">' + codeHtml(r.code) + '</p>' + note('Введите код в приложении. Он ' + untilText(r.expires) + ' и подходит один раз. Никому его не показывайте: по нему открываются данные команды.', '', 'shield');
              btn.textContent = 'Показать новый код';
            }).catch(fail);
          });
          own('GET').then(function (r) { if (!box.innerHTML) draw(r); }, fail);
        }
      });
    }
    function phoneButton(a) { return roles().some(issues) ? '<button class="btn btn-ghost btn-sm" type="button" data-srv="phones" data-id="' + esc(a.id) + '">' + icon('phone', 'icon-sm') + 'Код для приложения</button>' : ''; }

    /* ======================= Решение на день ======================= */
    var VERDICTS = [['ok', 'Допущен', 'Тренируется по плану', 'ok'], ['light', 'Снизить нагрузку', 'Тренируется легче остальных', 'warn'], ['rest', 'Отдых', 'Сегодня не тренируется', 'info'], ['doctor', 'К врачу', 'Сначала осмотр врача', 'bad']];
    function clearanceHtml(a) {
      var today = !A.state.offset, day = A.isoOf(A.asOf()), c = (A.pilot.clearances[a.id] || {})[day], v = c && VERDICTS.filter(function (x) { return x[0] === c.status; })[0];
      if (!issues(A.state.role) || (!c && !today)) return '';
      var locked = c && c.byDoctor && !has('doctor');
      return '<div class="clearance"><div class="grow"><b>Решение на ' + (today ? 'сегодня' : 'этот день') + '</b>' +
        (c ? '<p><span class="badge ' + v[3] + '">' + v[1] + '</span>' + (c.comment ? '<span>' + esc(c.comment) + '</span>' : '') + '</p><p class="muted">' + esc(c.by) + ' · ' + A.fmtTime.format(new Date(c.ts)) + (locked ? ' · изменить может только врач' : '') + '</p>'
          : '<p class="muted">Пока не принято. Спортсмен увидит его в приложении</p>') + '</div>' +
        (today && !locked ? '<button class="btn btn-ghost btn-sm" type="button" data-srv="clearance" data-id="' + esc(a.id) + '">' + (c ? 'Изменить' : 'Принять решение') + '</button>' : '') + '</div>';
    }
    function clearanceModal(id) {
      var a = A.byId(id), day = A.isoOf(A.model.today), was = (A.pilot.clearances[id] || {})[day];
      A.closeAll();
      dialog('check', 'Решение на сегодня', esc(a.short), '<fieldset class="field role-checks"><legend class="label">Решение</legend>' + VERDICTS.concat(was ? [['', 'Без решения', 'Убрать принятое решение']] : []).map(function (x) {
        return '<label class="check"><input type="radio" name="cl-status" value="' + x[0] + '"' + (was && was.status === x[0] ? ' checked' : '') + '><span><b>' + x[1] + '</b><span class="muted">' + x[2] + '</span></span></label>';
      }).join('') + '</fieldset><div class="field"><label for="cl-comment">Комментарий, если нужен</label><textarea class="textarea" id="cl-comment" rows="2" maxlength="300" aria-describedby="cl-hint" placeholder="Например: без спринтов">' + esc((was && was.comment) || '') + '</textarea><span class="muted" id="cl-hint" style="font-size:12.5px">Решение и комментарий увидят спортсмен, врач и тренер</span></div>', 'Сохранить', function () {
        var pick = document.querySelector('[name="cl-status"]:checked'), days = A.pilot.clearances[id] = A.pilot.clearances[id] || {};
        if (!pick) throw new Error('Выберите решение');
        if (pick.value) days[day] = { status: pick.value, comment: value('cl-comment').trim() || null, by: S.user.name, ts: Date.now() }; else delete days[day];
        A.savePilot(); A.closeModal(); A.render(true); toast(pick.value ? 'Решение сохранено: ' + a.short : 'Решение убрано: ' + a.short);
      });
    }

    /* ======================= Меню и настройки ======================= */
    function workspaceMenu() {
      var demo = !A.isPilot();
      function item(attrs, ic, cls, title, sub, on) { return '<button class="menu-item" type="button" role="menuitemradio" aria-checked="' + on + '" ' + attrs + '><span class="ws-ic ' + cls + '">' + icon(ic, 'icon-sm') + '</span><span><b style="font-weight:600">' + title + '</b><span class="sub">' + sub + '</span></span>' + (on ? icon('check', 'icon-sm tick') : '') + '</button>'; }
      return '<h3>Рабочее пространство</h3>' +
        S.teams.map(function (t) { return item('data-srv="team" data-id="' + esc(t.id) + '"', 'users', 'i', esc(t.name), t.roles.map(function (r) { return ROLES[r].title.toLowerCase(); }).join(', '), !demo && t.id === S.teamId); }).join('') +
        (S.user ? '' : '<button class="menu-item" type="button" role="menuitem" data-srv="signin"><span class="ws-ic i">' + icon('users', 'icon-sm') + '</span><span><b style="font-weight:600">Войти в свою команду</b><span class="sub">По почте и паролю</span></span></button>') +
        item('data-srv="demo"', 'spark', '', 'Демо-команда', '24 вымышленных спортсмена', demo);
    }
    function profileItems() {
      function item(act, ic, t) { return '<button class="menu-item" type="button" role="menuitem" data-srv="' + act + '">' + icon(ic, 'icon-sm') + t + '</button>'; }
      return S.user ? (S.teams.some(function (t) { return t.roles.some(issues); }) ? item('own-phone', 'phone', 'Приложение на телефоне') : '') + item('password', 'lock', 'Сменить пароль') +
        item('signout', 'logout', 'Выйти (' + esc(firstName(S.user.name)) + ')') : item('signin', 'users', 'Войти в свою команду');
    }
    function toDemo() { if (!A.isPilot()) return; A.state.ws = 'demo'; A.save(); A.rebuild(); A.render(); paintStatus(); toast('Рабочее пространство: демо-команда'); }
    function toTeam(id) {
      if (A.isPilot() && id === S.teamId) return;
      if (id !== S.teamId || !S.pilot) {
        (S.unsent() ? S.flush().catch(function () { /* правки остались в этом браузере и уйдут, когда команду откроют снова */ }) : Promise.resolve()).then(function () { openTeam(id); });
        return;
      }
      A.state.ws = 'pilot'; A.pilot = S.pilot; clampRole(); A.save(); A.rebuild(); A.render(); paintStatus();
      toast('Рабочее пространство: ' + A.pilot.team.name);
    }
    function teamPanel() {
      if (!S.user) {
        return '<section class="panel"><div class="panel-head"><div><h2>Моя команда</h2><p>Вы смотрите демо без входа</p></div></div><div class="panel-body"><p class="muted" style="margin:0 0 14px;font-size:13.5px">В кабинете команды — реальный состав, утренние чек-ины с телефона, нагрузка и прогнозы. Данные хранятся на сервере, каждый сотрудник видит только своё. Доступ открывает администратор команды.</p><button class="btn btn-primary" type="button" data-srv="signin">' + icon('users', 'icon-sm') + 'Войти в свою команду</button></div></section>';
      }
      var p = S.pilot, b = function (act, ic, t, cls) { return '<button class="btn ' + (cls || 'btn-ghost') + ' btn-sm" type="button" ' + act + '>' + icon(ic, 'icon-sm') + t + '</button>'; };
      return '<section class="panel"><div class="panel-head"><div><h2>Моя команда</h2><p>' + (p ? '«' + esc(p.team.name) + '» · данные на сервере' : 'Команда не открыта') + '</p></div>' + (A.isPilot() ? '<span class="badge ice plain">' + icon('users', 'icon-sm') + 'Активно</span>' : '') + '</div><div class="panel-body">' +
        (p ? '<div class="kv" style="margin-bottom:14px"><div><span>Спортсменов</span><b>' + p.athletes.length + '</b></div><div><span>Записей</span><b>' + num(teamSize(p)) + '</b></div></div>' : '') +
        '<div style="display:flex;flex-wrap:wrap;gap:8px">' +
        (A.isPilot()
          ? (p.athletes.length ? b('data-action="team-links"', 'link', 'Ссылки на чек-ин') + (has('psych') && roles().length === 1 ? '' : b('data-srv="phones"', 'phone', 'Вход в приложение')) : '') + b('data-action="inbox"', 'brain', 'Ответы из мессенджера') +
            (has('doctor') || has('coach') || has('psych') ? b('data-action="pilot-import"', 'upload', 'Импорт истории CSV') : '') + (canImport() ? b('data-srv="import"', 'upload', 'Перенести команду из браузера') : '') +
            (has('admin') ? b('data-action="rotate-key"', 'shield', 'Сменить ключ ссылок', 'btn-quiet') : '') + b('data-srv="demo"', 'spark', 'Перейти в демо')
          : S.teams.map(function (t) { return b('data-srv="team" data-id="' + esc(t.id) + '"', 'users', 'Открыть «' + esc(t.name) + '»', 'btn-primary'); }).join('')) +
        b('data-srv="password"', 'lock', 'Сменить пароль') + b('data-srv="signout"', 'logout', 'Выйти', 'btn-quiet') + '</div></div></section>';
    }
    function report(type) { api('POST', '/reports', { type: type }).catch(function () { /* отметка в журнале не должна мешать выгрузке */ }); }

    var ACTIONS = {
      guest: guest, signin: function () { signInScreen(); }, restart: start, signout: signOut, password: passwordModal, demo: toDemo, team: toTeam,
      rename: renameModal, 'import': importModal, 'member-add': memberAdd, 'member-edit': memberEdit, 'member-link': memberLink, 'member-remove': memberRemove,
      'audit-more': moreAudit, phones: phonesModal, 'own-phone': ownPhoneModal, clearance: clearanceModal,
      'athlete-remove': function (id) { removeAthlete(A.byId(id)); },
      'roster-add': function () {
        dialog('users', 'Добавить в состав', 'Один спортсмен в строке: «код или имя; позиция; номер»', '<div class="field"><label class="sr-only" for="ra-text">Новые спортсмены</label><textarea class="textarea" id="ra-text" rows="6" placeholder="Спортсмен-01; нападающий; 7"></textarea></div>', 'Добавить', function () { addRoster(value('ra-text')); A.closeModal(); });
      }
    };

    return {
      sync: S, start: start, incoming: incoming, signOut: signOut, roles: roles, has: has, hidden: hidden,
      canRemove: function () { return has('doctor') || has('admin'); },
      statusText: statusText, errText: errText, invites: invites, inboxModal: inboxModal, rotateModal: rotateModal, removeAthlete: removeAthlete, report: report,
      setupHtml: setupHtml, mountSetup: mountSetup, adminHtml: adminHtml, mountAdmin: mountAdmin, exportAudit: exportAudit,
      workspaceMenu: workspaceMenu, profileItems: profileItems, teamPanel: teamPanel,
      phoneButton: phoneButton, clearanceHtml: clearanceHtml, consentNote: consentNote, consentState: consentState
    };
  };
})();
