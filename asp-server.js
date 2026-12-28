/* AI Sports — связь кабинета с сервером: вход, данные команды, отправка правок.
   Работает только там, где в asp-config.js указан адрес API; иначе кабинет хранит всё в браузере.

   Кабинет, как и раньше, меняет рабочую копию команды и вызывает savePilot(). Здесь копия сравнивается
   с тем, что пользователь видел (seen), и на сервер уходят только изменённые поля — поэтому двое
   сотрудников не затирают правки друг друга. Недошедшие правки ждут в очереди (outbox) и в localStorage
   этого браузера, пока не появится связь. Сами данные команды в браузере не сохраняются. */
(function (global) {
  'use strict';
  var CHUNK = 4000;                 // правок в одном запросе (сервер принимает до 5000)
  var POLL = 20000;                 // как часто спрашивать, что изменили другие
  var OUT = 'asp_out_v1|';          // очередь в localStorage: asp_out_v1|<сотрудник>|<команда>|<вкладка>
  var SERVICE = { src: 1, edited: 1, ci_ts: 1 };

  /* ======================= Сравнение и правки ======================= */
  function empty(v) { return v == null || v !== v; }
  function isObj(v) { return v !== null && typeof v === 'object'; }
  /* Равенство без учёта порядка ключей; null и отсутствие поля — одно и то же */
  function same(a, b) {
    if (empty(a) || empty(b)) return empty(a) && empty(b);
    if (!isObj(a) || !isObj(b)) return a === b;
    if (Array.isArray(a) || Array.isArray(b)) {
      return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every(function (x, i) { return same(x, b[i]); });
    }
    var k;
    for (k in a) if (!same(a[k], b[k])) return false;
    for (k in b) if (!(k in a) && !empty(b[k])) return false;
    return true;
  }
  function keysOf(a, b) { return Object.keys(Object.assign({}, a, b)); }
  function cloneRec(r) {
    var out = Object.assign({}, r);
    if (out.band) out.band = JSON.parse(JSON.stringify(out.band));
    return out;
  }
  function cloneTeam(t) {
    var records = {};
    Object.keys(t.records).forEach(function (id) {
      var days = records[id] = {}, from = t.records[id];
      Object.keys(from).forEach(function (d) { days[d] = cloneRec(from[d]); });
    });
    function flat(o) { var out = {}; Object.keys(o || {}).forEach(function (k) { out[k] = Object.assign({}, o[k]); }); return out; }
    var clearances = {};
    Object.keys(t.clearances || {}).forEach(function (id) { clearances[id] = flat(t.clearances[id]); });
    return {
      v: 1, server: true, roles: t.view ? t.view.split('+') : t.roles || [],
      team: Object.assign({}, t.team), records: records, hidden: t.hidden || [], derived: t.derived || {},
      athletes: t.athletes.map(function (a) { return Object.assign({}, a); }), decisions: flat(t.decisions), consents: flat(t.consents),
      clearances: clearances, ownConsents: flat(t.ownConsents)
    };
  }
  /* Что изменилось в записи за день. band сравнивается по частям (day, ecg, hr…): часть заменяется целиком */
  function diffRecord(was, now) {
    var set = {}, n = 0;
    was = was || {}; now = now || {};
    keysOf(was, now).forEach(function (k) {
      if (same(was[k], now[k])) return;
      if (k === 'ci_ts' || (k === 'src' && now.src === 'athlete')) return;   // эти отметки ставит только сервер
      if (SERVICE[k] && empty(now[k])) return;                               // пустую запись сервер уберёт сам
      var v = empty(now[k]) ? null : now[k];
      if (k === 'band' && v && was.band) {
        v = {};
        keysOf(was.band, now.band).forEach(function (p) { if (!same(was.band[p], now.band[p])) v[p] = empty(now.band[p]) ? null : now.band[p]; });
      }
      set[k] = v; n++;
    });
    return n ? set : null;
  }
  function diff(was, now) {
    var ops = [], before = {}, after = {};
    was.athletes.forEach(function (a) { before[a.id] = a; });
    now.athletes.forEach(function (a) {
      after[a.id] = a;
      var b = before[a.id];
      if (!b || b.name !== a.name || (b.pos || '') !== (a.pos || '') || !same(b.num, a.num)) {
        ops.push({ op: 'athlete.put', id: a.id, name: a.name, pos: a.pos || '', num: empty(a.num) ? null : a.num });
      }
    });
    now.athletes.forEach(function (a) {
      var o = was.records[a.id] || {}, n = now.records[a.id] || {};
      keysOf(o, n).sort().forEach(function (day) {
        var set = diffRecord(o[day], n[day]);
        if (set) ops.push({ op: 'record.patch', athlete: a.id, day: day, set: set });
      });
      var c0 = (was.consents || {})[a.id] || {}, c1 = (now.consents || {})[a.id] || {};
      Object.keys(c1).forEach(function (k) { if (!!c1[k] !== !!c0[k]) ops.push({ op: 'consent.set', athlete: a.id, kind: k, given: !!c1[k] }); });
      var v0 = (was.clearances || {})[a.id] || {}, v1 = (now.clearances || {})[a.id] || {};
      keysOf(v0, v1).sort().forEach(function (day) {
        var x = v0[day] || {}, y = v1[day] || {};
        if (!same(x.status, y.status) || !same(x.comment, y.comment)) ops.push({ op: 'clearance.set', athlete: a.id, day: day, status: y.status || null, comment: y.comment || null });
      });
    });
    Object.keys(before).forEach(function (id) { if (!after[id]) ops.push({ op: 'athlete.delete', id: id }); });
    var d0 = was.decisions || {}, d1 = now.decisions || {};
    keysOf(d0, d1).forEach(function (id) {
      var o = d0[id] || {}, n = d1[id] || {};
      // решение действует неделю, потом его принимают заново — возможно, то же самое; секунды расходятся сами: часы сервера и браузера разные
      if (!same(o.status, n.status) || (n.status && n.ts - o.ts > 36e5)) ops.push({ op: 'decision.set', id: id, status: n.status || null });
    });
    return ops;
  }
  function putRecord(t, id, day, r) {
    var days = t.records[id] = t.records[id] || {};
    if (Object.keys(r).some(function (k) { return !SERVICE[k]; })) days[day] = r; else delete days[day];
  }
  /* Та же правка на стороне браузера: чтобы видеть своё, пока сервер отвечает */
  function applyOp(t, o, by) {
    var r, days;
    if (o.op === 'athlete.put') {
      var a = t.athletes.filter(function (x) { return x.id === o.id; })[0];
      if (!a) { a = { id: o.id }; t.athletes.push(a); }
      a.name = o.name; a.pos = o.pos; a.num = o.num;
    } else if (o.op === 'athlete.delete') {
      t.athletes = t.athletes.filter(function (x) { return x.id !== o.id; });
      delete t.records[o.id]; delete t.consents[o.id]; delete t.clearances[o.id];
      Object.keys(t.decisions).forEach(function (k) { if (k.slice(k.indexOf('-') + 1) === o.id) delete t.decisions[k]; });
    } else if (o.op === 'record.patch') {
      r = cloneRec((t.records[o.athlete] || {})[o.day] || {});
      Object.keys(o.set).forEach(function (k) {
        var v = o.set[k];
        if (k === 'band' && v) {
          r.band = r.band || {};
          Object.keys(v).forEach(function (p) { if (v[p] === null) delete r.band[p]; else r.band[p] = v[p]; });
        } else if (v === null) delete r[k]; else r[k] = v;
      });
      putRecord(t, o.athlete, o.day, r);
    } else if (o.op === 'record.delete') {
      if (t.records[o.athlete]) delete t.records[o.athlete][o.day];
    } else if (o.op === 'record.move') {
      days = t.records[o.athlete] || {};
      if (days[o.day] && o.to !== o.day) { days[o.to] = days[o.day]; delete days[o.day]; }
    } else if (o.op === 'consent.set') {
      (t.consents[o.athlete] = t.consents[o.athlete] || {})[o.kind] = o.given;
      if (t.ownConsents[o.athlete]) delete t.ownConsents[o.athlete][o.kind];       // теперь это отметка администратора, а не спортсмена
    } else if (o.op === 'decision.set') {
      if (o.status) t.decisions[o.id] = { status: o.status, ts: Date.now(), by: by || '' }; else delete t.decisions[o.id];
    } else if (o.op === 'clearance.set') {
      days = t.clearances[o.athlete] = t.clearances[o.athlete] || {};
      if (o.status) days[o.day] = { status: o.status, comment: o.comment || null, by: by || '', ts: Date.now() }; else delete days[o.day];
    }
  }
  /* Ответ сервера → подтверждённое состояние. Значения абсолютные, поэтому повтор безопасен */
  function merge(base, st) {
    if (st.full || !base) {
      return {
        rev: st.rev, view: st.view, team: st.team, hidden: st.hidden, athletes: st.athletes, records: st.records, decisions: st.decisions,
        consents: st.consents || {}, ownConsents: st.ownConsents || {}, clearances: st.clearances || {}, derived: st.derived || {}
      };
    }
    var alive = {};
    ['rev', 'view', 'team', 'hidden', 'athletes', 'decisions'].forEach(function (k) { base[k] = st[k]; });
    base.consents = st.consents || {}; base.ownConsents = st.ownConsents || {};
    // по дням приходит только изменившееся; null — день стёрт
    ['records', 'clearances'].forEach(function (part) {
      Object.keys(st[part] || {}).forEach(function (id) {
        var days = base[part][id] = base[part][id] || {}, fresh = st[part][id];
        Object.keys(fresh).forEach(function (d) { if (fresh[d]) days[d] = fresh[d]; else delete days[d]; });
      });
    });
    Object.keys(st.derived || {}).forEach(function (id) { base.derived[id] = st.derived[id]; });
    st.athletes.forEach(function (a) { alive[a.id] = 1; });
    [base.records, base.derived, base.clearances].forEach(function (m) { Object.keys(m).forEach(function (id) { if (!alive[id]) delete m[id]; }); });
    return base;
  }

  /* ======================= Связь ======================= */
  function ServerError(status, code, message) { this.status = status; this.code = code; this.message = message; }
  ServerError.prototype = Object.create(Error.prototype);
  ServerError.prototype.name = 'ServerError';
  function isNet(e) { return !(e instanceof ServerError) || e.status >= 500 || e.status === 429; }

  /* opts: api, role() — от чьего имени работает сотрудник, busy() — открыты ли у него окно, меню или поле ввода,
     writing() — есть ли недописанная форма,
     onData() — рабочая копия заменена, onStatus() — сменилась связь или очередь,
     onLost(code) — сеанс закончился или доступ закрыт, onRejected([{message}]) */
  function create(opts) {
    var S = { user: null, teams: [], teamId: null, pilot: null, online: true, sentAt: null };
    var base = null, seen = null, outbox = [], sending = false, asking = false, stale = false, retry = 0, timer = null, active = 0, polled = 0;
    var epoch = 0;                  // растёт при смене команды: ответы на прежние запросы уже ни к чему не относятся
    var tab = Math.random().toString(36).slice(2, 12), store = null;
    try { store = global.localStorage; } catch (e) { /* хранилище запрещено — очередь живёт до закрытия вкладки */ }
    // Пока вкладка открыта, она держит замок: чужую живую очередь другая вкладка не заберёт
    var locks = global.navigator && global.navigator.locks;
    if (locks) locks.request('asp-tab|' + tab, function () { return new Promise(function () { /* до закрытия вкладки */ }); });

    function call(method, path, body, headers) {
      var ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var h = Object.assign({ 'X-ASP-Client': 'web', 'X-ASP-Role': (opts.role && opts.role()) || '' }, headers);
      var json = body === undefined ? undefined : JSON.stringify(body);
      if (json) h['Content-Type'] = 'application/json';
      var t = ctl && setTimeout(function () { ctl.abort(); }, 45000 + (json ? json.length / 20 : 0));   // перенос команды — мегабайты по медленной сети
      return global.fetch(opts.api + path, {
        method: method, headers: h, body: json, credentials: 'same-origin', cache: 'no-store', signal: ctl ? ctl.signal : undefined
      }).then(function (res) {
        if (res.status === 204) return null;
        return res.text().then(function (text) {
          var data = null;
          try { data = JSON.parse(text); } catch (e) { /* страница ошибки веб-сервера, а не ответ API */ }
          if (res.ok && data !== null) return data;
          var er = (data && data.error) || {};
          throw new ServerError(res.ok ? 502 : res.status, er.code || 'http_' + res.status, er.message || (res.status === 429 ? 'Слишком много запросов. Подождите минуту.' : 'Сервер временно недоступен. Попробуйте ещё раз.'));
        });
      }).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
    }
    function onTeam(method, path, body, headers) { return call(method, '/teams/' + S.teamId + path, body, headers); }
    function status() { if (opts.onStatus) opts.onStatus(); }
    function setOnline(on) { if (S.online !== on) { S.online = on; status(); } }

    /* ---------- очередь ---------- */
    function key(t) { return OUT + S.user.id + '|' + S.teamId + '|' + (t || tab); }
    function persist() {
      if (!store || !S.user || !S.teamId) return;
      try { if (outbox.length) store.setItem(key(), JSON.stringify({ at: Date.now(), ops: outbox })); else store.removeItem(key()); }
      catch (e) { /* место кончилось: правки остаются в памяти и уйдут, пока вкладка открыта */ }
    }
    /* Забрать правки вкладок, которые закрыли без связи */
    function adopt() {
      var prefix = OUT + S.user.id + '|' + S.teamId + '|', found = [];
      if (!store) return Promise.resolve();
      for (var i = 0; i < store.length; i++) if (store.key(i).indexOf(prefix) === 0) found.push(store.key(i));
      if (!found.length) return Promise.resolve();
      return (locks && locks.query ? locks.query() : Promise.resolve({ held: [] })).then(function (q) {
        var live = {};
        q.held.forEach(function (l) { live[l.name] = 1; });
        found.map(function (k) {
          var v = null, id = k.slice(prefix.length);
          try { v = JSON.parse(store.getItem(k)); } catch (e) { /* повреждённая запись */ }
          if (id !== tab && live['asp-tab|' + id]) return null;
          return { k: k, at: (v && v.at) || 0, ops: ((v && Array.isArray(v.ops) && v.ops) || []).filter(function (o) { return o && o.op && (o.op !== 'record.patch' || isObj(o.set)); }) };
        }).filter(Boolean).sort(function (a, b) { return a.at - b.at; }).forEach(function (x) {
          outbox = outbox.concat(x.ops);
          store.removeItem(x.k);
        });
        persist();
      });
    }

    /* ---------- рабочая копия ---------- */
    function show() {
      var next = cloneTeam(base);
      stale = false;
      outbox.forEach(function (o) { applyOp(next, o, S.user.name); });
      if (S.pilot && same(S.pilot, next)) return;          // на экране уже то же самое
      S.pilot = next;
      seen = cloneTeam(next);
      if (opts.onData) opts.onData();
    }
    /* Чужие изменения не подменяют данные под открытой формой: иначе её сохранение вернуло бы старые значения */
    function settle() { if (stale && base && !(opts.busy && opts.busy())) show(); }
    function take(st) {
      if (!st || !S.teamId || (base && !st.full && st.rev < base.rev)) return;
      base = merge(base, st);
      stale = true;
      settle();
    }
    function lost(code) { base = seen = S.pilot = null; stale = false; if (opts.onLost) opts.onLost(code); }
    function failed(e, poll) {
      if (e instanceof ServerError && e.code === 'signed_out') {
        if (poll && opts.writing && opts.writing()) return;      // экран входа появится, когда форму сохранят, закроют или забудут
        S.user = null; lost('signed_out'); return;
      }
      if (e instanceof ServerError && e.code === 'no_team') { lost('no_team'); return; }
      setOnline(false);
      clearTimeout(timer);
      retry = Math.min(60000, retry ? retry * 2 : 4000);
      timer = setTimeout(function () { S.sync(); }, retry);
    }

    function send() {
      if (sending || !outbox.length || !base) return;
      var part = outbox.slice(0, CHUNK), at = epoch;
      sending = true; status();
      onTeam('POST', '/changes', { since: base.rev, view: base.view, ops: part }).then(function (res) {
        if (at !== epoch) return;
        sending = false; retry = 0; S.online = true; S.sentAt = Date.now();
        outbox = outbox.slice(part.length); persist();
        if (res.rejected.length && opts.onRejected) opts.onRejected(res.rejected.map(function (x) { return { message: x.message, code: x.code, op: part[x.i] }; }));
        take(res.state); status(); send();
      }, function (e) {
        if (at !== epoch) return;
        sending = false;
        if (!isNet(e) && e.code !== 'signed_out' && e.code !== 'no_team') {
          // сервер не принял запрос целиком: повтор не поможет, а очередь встала бы навсегда
          outbox = outbox.slice(part.length); persist(); stale = true; settle(); status();
          if (opts.onRejected) opts.onRejected([{ message: e.message, code: e.code }]);
          return;
        }
        failed(e); status();
      });
    }

    S.call = call;
    S.onTeam = onTeam;
    S.isNet = isNet;
    S.unsent = function () { return outbox.length; };
    S.sending = function () { return sending; };
    /* Сравнить рабочую копию с тем, что видел пользователь, и отправить разницу */
    S.save = function () {
      if (!S.pilot) return;
      diff(seen, S.pilot).forEach(function (o) { applyOp(seen, o, S.user.name); outbox.push(o); });
      if (outbox.length) { persist(); send(); }           // в очереди могут быть и действия из op()
    };
    /* Действие, которое нельзя выразить разницей полей: удалить день целиком или перенести его. Затем — save() */
    S.op = function (o) { applyOp(seen, o, S.user.name); outbox.push(o); persist(); };
    /* Обещание: все правки дошли. Отклоняется, если связи нет */
    S.flush = function () {
      var t0 = Date.now(), tried = false;
      return new Promise(function (resolve, reject) {
        (function wait() {
          if (base && !outbox.length && !sending) return resolve();
          if (!base || Date.now() - t0 > 20000 || (tried && !sending && !S.online)) return reject(new Error('Нет связи с сервером. Попробуйте ещё раз.'));
          tried = true; send(); setTimeout(wait, 40);
        })();
      });
    };
    /* Отправить, что накопилось; если нечего — спросить, что нового */
    S.sync = function () {
      if (!base || sending || asking) return Promise.resolve();
      if (outbox.length) { send(); return Promise.resolve(); }
      var at = epoch, idle = active <= polled;       // с прошлого раза пользователь ничего не делал
      polled = Date.now(); asking = true;
      return onTeam('GET', '/state?since=' + base.rev + '&view=' + encodeURIComponent(base.view), undefined, idle ? { 'X-ASP-Poll': '1' } : {}).then(function (st) {
        if (at !== epoch) return;
        asking = false; retry = 0; setOnline(true); take(st);
      }, function (e) { if (at === epoch) { asking = false; failed(e, true); } });
    };

    /* ---------- вход и команда ---------- */
    function me(r) { S.user = r.user; S.teams = r.teams; return r; }
    S.me = function () { return call('GET', '/session').then(me); };
    S.signIn = function (email, password) { return call('POST', '/session', { email: email, password: password }).then(me); };
    S.redeem = function (token, password) { return call('POST', '/password-links/redeem', { token: token, password: password }).then(me); };
    S.signOut = function () {
      return call('DELETE', '/session').then(function () {
        outbox = []; persist();
        S.close(); S.user = null; S.teams = [];
      });
    };
    S.open = function (id) {
      S.close();
      var at = epoch;
      S.teamId = id;
      return onTeam('GET', '/state').then(function (st) {
        if (at !== epoch) return null;
        base = merge(null, st);
        return adopt().then(function () {
          if (at !== epoch) return null;
          retry = 0; show(); status(); send();
          return S.pilot;
        });
      });
    };
    /* Правки в очереди остаются в localStorage и уйдут, когда команду откроют снова */
    S.close = function () {
      epoch++; clearTimeout(timer);
      base = seen = S.pilot = S.teamId = null;
      outbox = []; sending = asking = stale = false; S.online = true;
    };
    S.team = function () { return S.teams.filter(function (t) { return t.id === S.teamId; })[0] || null; };

    if (global.document) {
      ['pointerdown', 'keydown'].forEach(function (n) { global.document.addEventListener(n, function () { active = Date.now(); }, { passive: true, capture: true }); });
      global.document.addEventListener('visibilitychange', function () { if (!global.document.hidden) S.sync(); });
      global.addEventListener('online', function () { retry = 0; S.sync(); });
      setInterval(function () { if (!global.document.hidden && S.online) S.sync(); }, POLL);
      setInterval(settle, 700);
    }
    return S;
  }

  global.ASPServer = { create: create, diff: diff, applyOp: applyOp, merge: merge, same: same, ServerError: ServerError };
})(typeof window !== 'undefined' ? window : globalThis);
