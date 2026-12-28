/* Проверка синхронизации кабинета (asp-server.js) без браузера: несколько «вкладок» и простой сервер,
   у которого можно оборвать связь до запроса или потерять ответ.
   Запуск: node --test tests/sync.test.js */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'asp-server.js'), 'utf8');
const T = 'team1', DAY = '2026-12-20', DAY2 = '2026-12-21';
const copy = (x) => JSON.parse(JSON.stringify(x));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what) {
  for (let i = 0; i < 400; i++) { if (fn()) return; await tick(5); }
  assert.fail('не дождались: ' + (what || fn));
}

/* Хранилище и замки, общие для вкладок одного браузера */
function browser() {
  const m = new Map(), held = new Set();
  return {
    m, held,
    localStorage: { get length() { return m.size; }, key: (i) => [...m.keys()][i], getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } },
    navigator: { locks: { request: (name) => { held.add(name); }, query: async () => ({ held: [...held].map((name) => ({ name })) }) } }
  };
}
function load(extra) {
  const ctx = vm.createContext(Object.assign({ setTimeout, clearTimeout, AbortController, console }, extra));
  vm.runInContext(CODE, ctx);
  return ctx.ASPServer;
}
const { diff, applyOp, same } = load({});

/* Сервер: те же правила, что в backend/ — номер изменения, видимые поля, отказы */
function server() {
  const teams = {}, srv = { view: 'admin+doctor', teams, requests: [], idle: [], refuse: null, down: false, loseReply: 0, signedOut: false, lag: () => 0 };
  srv.team = (id) => teams[id] || (teams[id] = { rev: 1, athletes: [], records: {}, revs: {}, decisions: {}, consents: {}, clearances: {}, clearRevs: {}, ownConsents: {} });
  function state(t, since, hidden) {
    const full = !(since > 0 && since <= t.rev), records = {};
    for (const a of t.athletes) for (const d of Object.keys(t.revs[a.id] || {})) {
      const r = (t.records[a.id] || {})[d];
      if (full ? !r : t.revs[a.id][d] <= since) continue;
      (records[a.id] = records[a.id] || {})[d] = r ? Object.fromEntries(Object.entries(r).filter(([k]) => !hidden.includes(k))) : null;
    }
    const clearances = {};
    for (const [id, days] of Object.entries(t.clearRevs)) for (const [d, rev] of Object.entries(days)) {
      const c = (t.clearances[id] || {})[d];
      if (full ? c : rev > since) (clearances[id] = clearances[id] || {})[d] = c || null;
    }
    return copy({ rev: t.rev, view: srv.view, full, team: { id: T, name: 'Команда' }, hidden, athletes: t.athletes, records, decisions: t.decisions, consents: t.consents, ownConsents: t.ownConsents, clearances, derived: {} });
  }
  srv.write = (id, ops) => {           // правки мимо проверяемой вкладки
    const t = srv.team(id), rejected = [];
    t.rev++;
    ops.forEach((o, i) => {
      if (srv.refuse && srv.refuse(o)) return rejected.push({ i, code: 'forbidden', message: 'Нельзя' });
      applyOp(t, copy(o), 'Сервер');
      if (o.op.startsWith('record.')) for (const d of [o.day, o.to].filter(Boolean)) (t.revs[o.athlete] = t.revs[o.athlete] || {})[d] = t.rev;
      if (o.op === 'clearance.set') (t.clearRevs[o.athlete] = t.clearRevs[o.athlete] || {})[o.day] = t.rev;
    });
    return rejected;
  };
  srv.fetch = (hidden = []) => async (url, opt) => {
    srv.requests.push(opt.method + ' ' + url);
    if (url.includes('/state?')) srv.idle.push('X-ASP-Poll' in opt.headers);
    await tick();
    if (srv.down) throw new TypeError('fetch failed');
    // ответ готовится сразу, а доходит с задержкой — как в жизни, ответы могут прийти не по порядку
    const reply = async (status, body) => {
      const text = body === undefined ? '' : JSON.stringify(body);
      await tick(srv.lag(opt.method, url));
      return { ok: status < 400, status, text: async () => text };
    };
    const body = opt.body && JSON.parse(opt.body);
    if (url === '/api/session') {
      if (opt.method === 'POST') srv.signedOut = false;
      if (opt.method === 'DELETE') { srv.signedOut = true; return reply(204); }
      return reply(200, { user: srv.signedOut ? null : { id: 'u1', name: 'Врач' }, teams: [{ id: T, name: 'Команда', roles: ['doctor'] }] });
    }
    if (srv.signedOut) return reply(401, { error: { code: 'signed_out', message: 'Войдите' } });
    const [, id, rest] = /^\/api\/teams\/(\w+)\/(.*)$/.exec(url), t = srv.team(id);
    if (rest.startsWith('changes')) {
      const rejected = srv.write(id, body.ops);
      if (srv.loseReply) { srv.loseReply--; throw new TypeError('connection reset'); }
      return reply(200, { rejected, state: state(t, body.since, hidden) });
    }
    const since = +(/since=(\d+)/.exec(rest) || [])[1];
    return since === t.rev ? reply(204) : reply(200, state(t, since, hidden));
  };
  return srv;
}
async function tab(srv, opt = {}) {
  const b = opt.browser || browser(), log = { data: 0, lost: [], rejected: [], status: 0 };
  const lib = load({ fetch: srv.fetch(opt.hidden), localStorage: b.localStorage, navigator: b.navigator, ...opt.page });
  const s = lib.create({ api: '/api', role: () => 'doctor', busy: () => !!opt.busy, writing: () => !!opt.writing, onData: () => log.data++, onStatus: () => log.status++, onLost: (c) => log.lost.push(c), onRejected: (r) => log.rejected.push(...r) });
  await s.me();
  if (opt.open !== false) await s.open(T);
  return { s, log, b, opt, rec: (id, d) => (s.pilot.records[id] = s.pilot.records[id] || {})[d] || (s.pilot.records[id][d] = {}) };
}
function seeded() {
  const srv = server();
  srv.write(T, [{ op: 'athlete.put', id: 'a1', name: 'Первый', pos: '', num: 7 }, { op: 'athlete.put', id: 'a2', name: 'Второй', pos: '', num: null },
    { op: 'record.patch', athlete: 'a1', day: DAY, set: { readiness: 7, fatigue: 4, mood: 2, src: 'athlete', ci_ts: 5 } }]);
  return srv;
}

test('правки: только изменённые поля', () => {
  const base = { athletes: [{ id: 'a', name: 'А', pos: '', num: null }], records: { a: { [DAY]: { readiness: 7, mood: 3, src: 'athlete', ci_ts: 5, band: { hr: 60, ecg: { hr: 61, assessment: { stress: 30, rhythm: [{ code: 1, level: 1 }] } } } } } }, decisions: { 'load-a': { status: 'accepted', ts: 1, by: 'х' } }, consents: {} };
  const now = copy(base), r = now.records.a[DAY];
  assert.equal(diff(base, now).length, 0);
  r.band = { ecg: { assessment: { rhythm: [{ level: 1, code: 1 }], stress: 30 }, hr: 61 }, hr: 60 };       // другой порядок ключей
  r.note = null; r.sleep_hours = undefined; now.decisions['load-a'].ts = 99;
  assert.equal(diff(base, now).length, 0);
  Object.assign(r, { readiness: 8, mood: null, edited: 1, src: 'athlete', ci_ts: 9 });
  r.band.hr = 72; r.band.spo2 = 98;
  now.athletes[0].num = 10; now.consents = { a: { health: true, coach: false } }; delete now.decisions['load-a'];
  assert.deepEqual(copy(diff(base, now)), [
    { op: 'athlete.put', id: 'a', name: 'А', pos: '', num: 10 },
    { op: 'record.patch', athlete: 'a', day: DAY, set: { readiness: 8, mood: null, band: { hr: 72, spo2: 98 }, edited: 1 } },
    { op: 'consent.set', athlete: 'a', kind: 'health', given: true },
    { op: 'decision.set', id: 'load-a', status: null }]);
});

test('решение действует неделю: принятое заново уходит на сервер, даже если оно прежнее', () => {
  const at = (ts) => ({ athletes: [], records: {}, consents: {}, decisions: { 'load-a': { status: 'accepted', ts } } }), week = 7 * 864e5;
  assert.deepEqual(copy(diff(at(1e12), at(1e12 + week))), [{ op: 'decision.set', id: 'load-a', status: 'accepted' }]);
  assert.equal(diff(at(1e12), at(1e12 + 60000)).length, 0, 'часы сервера и браузера расходятся');
});

test('решение на день: уходит статус и комментарий, а не время и имя', () => {
  const at = (c) => ({ athletes: [{ id: 'a', name: 'А', pos: '', num: null }], records: {}, consents: {}, decisions: {}, clearances: c ? { a: { [DAY]: c } } : undefined });
  const light = { status: 'light', comment: 'Без спринтов', by: 'Врач', ts: 5 }, set = (status, comment) => ({ op: 'clearance.set', athlete: 'a', day: DAY, status, comment });
  assert.equal(diff(at(light), at({ ...light, by: 'Врач (спортивный врач)', ts: 9 })).length, 0);
  assert.deepEqual(copy(diff(at(), at(light))), [set('light', 'Без спринтов')]);
  assert.deepEqual(copy(diff(at(light), at({ ...light, comment: '' }))), [set('light', null)]);
  assert.deepEqual(copy(diff(at(light), at())), [set(null, null)]);
});

test('правки: применённая разница даёт то же состояние (случайные команды)', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const rec = () => { const r = {}; for (const k of ['readiness', 'mood', 'srpe', 'note']) if (rnd(2)) r[k] = k === 'note' ? 'т' + rnd(9) : rnd(9); if (!rnd(3)) r.band = { hr: 50 + rnd(9), day: { steps: rnd(9) } }; return r; };
  for (let n = 0; n < 300; n++) {
    const make = () => {
      const t = { athletes: [], records: {}, decisions: {}, consents: {}, clearances: {}, ownConsents: {} };
      for (const id of ['a', 'b', 'c']) if (rnd(4)) {
        t.athletes.push({ id, name: id + rnd(2), pos: '', num: rnd(3) || null }); t.records[id] = {};
        for (const d of [DAY, DAY2]) if (rnd(3)) { const r = rec(); if (Object.keys(r).length) t.records[id][d] = r; }
        if (rnd(2)) t.decisions['load-' + id] = { status: rnd(2) ? 'accepted' : 'declined' };
        if (rnd(2)) t.consents[id] = { health: !!rnd(2) };
        if (rnd(2)) t.clearances[id] = { [rnd(2) ? DAY : DAY2]: { status: rnd(2) ? 'rest' : 'light', comment: rnd(2) ? 'к' + rnd(3) : null } };
      }
      return t;
    };
    const was = make(), now = make(), t = copy(was);
    was.athletes.forEach((a) => { const c = now.consents[a.id]; if (was.consents[a.id] && now.athletes.some((x) => x.id === a.id)) now.consents[a.id] = Object.assign({}, was.consents[a.id], c); });
    diff(was, now).forEach((o) => applyOp(t, copy(o)));
    const norm = (x) => { x = copy(x); x.athletes.sort((p, q) => (p.id < q.id ? -1 : 1)); Object.keys(x.records).forEach((k) => { if (!Object.keys(x.records[k]).length) delete x.records[k]; }); Object.values(x.decisions).forEach((d) => { delete d.ts; delete d.by; }); return x; };
    assert.ok(same(norm(t), norm(now)), JSON.stringify([was, now, t]));
  }
});

test('двое правят один день: сохраняются поля обоих', async () => {
  const srv = seeded(), one = await tab(srv), two = await tab(srv), shown = one.log.data;
  one.rec('a1', DAY).fatigue = 2; one.s.save();
  two.rec('a1', DAY).readiness = 9; two.s.save();
  await one.s.flush(); await two.s.flush(); await one.s.sync();
  for (const t of [one, two]) assert.deepEqual([t.rec('a1', DAY).fatigue, t.rec('a1', DAY).readiness], [2, 9]);
  assert.equal(one.log.data, shown + 1, 'своя правка уже на экране — перерисовка только из-за чужой');
});

test('уже отправленная правка не уходит повторно и не затирает чужую', async () => {
  const srv = seeded(), one = await tab(srv), two = await tab(srv);
  one.rec('a1', DAY).fatigue = 2; one.s.save(); await one.s.flush();
  await two.s.sync(); two.rec('a1', DAY).fatigue = 5; two.s.save(); await two.s.flush();
  one.rec('a1', DAY).readiness = 1; one.s.save(); await one.s.flush();
  assert.deepEqual([srv.team(T).records.a1[DAY].fatigue, srv.team(T).records.a1[DAY].readiness], [5, 1]);
  assert.equal(one.rec('a1', DAY).fatigue, 5);
});

test('решение на день видят остальные; отменённое исчезает, не принятое сервером возвращается', async () => {
  const srv = seeded(), doctor = await tab(srv), coach = await tab(srv), set = (t, c) => { t.s.pilot.clearances.a1 = c ? { [DAY]: c } : {}; t.s.save(); return t.s.flush(); };
  await set(doctor, { status: 'rest', comment: 'Температура' });
  assert.equal(doctor.s.pilot.clearances.a1[DAY].by, 'Сервер', 'имя и время ставит сервер');
  srv.write(T, [{ op: 'record.patch', athlete: 'a2', day: DAY, set: { readiness: 4 } }]);
  await coach.s.sync();
  assert.deepEqual([coach.s.pilot.clearances.a1[DAY].status, coach.s.pilot.clearances.a1[DAY].comment], ['rest', 'Температура']);
  srv.refuse = (o) => o.op === 'clearance.set';
  await set(coach, { status: 'cleared' });
  assert.equal(coach.log.rejected.length, 1); assert.equal(coach.s.pilot.clearances.a1[DAY].status, 'rest');
  srv.refuse = null; await set(doctor, null); await coach.s.sync();
  assert.deepEqual(copy([doctor.s.pilot.clearances.a1, coach.s.pilot.clearances.a1]), [{}, {}]);
  await set(doctor, { status: 'rest' }); srv.write(T, [{ op: 'athlete.delete', id: 'a1' }]); await doctor.s.sync(); await doctor.s.open(T);
  assert.deepEqual(copy(doctor.s.pilot.clearances), {});
});

test('согласие из приложения: видно, что его дал спортсмен, пока администратор не поставит свою отметку', async () => {
  const srv = seeded(), admin = await tab(srv), t = srv.team(T);
  t.consents.a1 = { personal: true, health: true }; t.ownConsents.a1 = { personal: 5, health: 5 }; t.rev++;
  await admin.s.sync();
  assert.deepEqual(copy(admin.s.pilot.ownConsents), { a1: { personal: 5, health: 5 } });
  srv.down = true; admin.s.pilot.consents.a1.health = false; admin.s.save(); await until(() => !admin.s.online);
  assert.equal(admin.s.unsent(), 1); srv.down = false;
  await admin.s.sync(); await admin.s.flush();
  assert.deepEqual(copy([t.consents.a1, admin.s.pilot.ownConsents.a1]), [{ personal: true, health: false }, { personal: 5 }]);
});

test('другой сотрудник удалил день и спортсмена: у нас они тоже исчезают', async () => {
  const srv = seeded(), one = await tab(srv);
  srv.write(T, [{ op: 'record.delete', athlete: 'a1', day: DAY }, { op: 'athlete.delete', id: 'a2' }]);
  await one.s.sync();
  assert.deepEqual(copy([one.s.pilot.records.a1, one.s.pilot.athletes.map((a) => a.id)]), [{}, ['a1']]);
});

test('ответ на опрос пришёл позже ответа на правку: старое не возвращается', async () => {
  const srv = seeded(), one = await tab(srv);
  srv.write(T, [{ op: 'record.patch', athlete: 'a2', day: DAY, set: { readiness: 4 } }]);
  srv.lag = (method) => (method === 'GET' ? 60 : 0);
  const poll = one.s.sync(); await tick(10);
  one.rec('a1', DAY).fatigue = 1; one.s.pilot.athletes[0].num = 99; one.s.save(); await one.s.flush();
  assert.equal(one.rec('a1', DAY).fatigue, 1); assert.equal(one.rec('a2', DAY).readiness, 4);
  await poll;
  assert.deepEqual([one.rec('a1', DAY).fatigue, one.s.pilot.athletes[0].num], [1, 99]);
});

test('скрытые поля остаются на сервере, даже если день у себя стёрли', async () => {
  const srv = seeded(), coach = await tab(srv, { hidden: ['mood'] });
  assert.equal('mood' in coach.rec('a1', DAY), false);
  delete coach.s.pilot.records.a1[DAY]; coach.s.save(); await coach.s.flush();
  assert.deepEqual(copy(srv.team(T).records.a1[DAY]), { mood: 2, src: 'athlete', ci_ts: 5 });
  coach.s.op({ op: 'record.delete', athlete: 'a1', day: DAY }); delete coach.s.pilot.records.a1[DAY]; coach.s.save(); await coach.s.flush();
  assert.equal(srv.team(T).records.a1[DAY], undefined);
});

test('удаление дня уходит сразу, а не со следующим опросом', async () => {
  const srv = seeded(), one = await tab(srv);
  one.s.op({ op: 'record.delete', athlete: 'a1', day: DAY }); delete one.s.pilot.records.a1[DAY]; one.s.save();
  await until(() => !srv.team(T).records.a1[DAY], 'день удалён на сервере');
  const n = srv.requests.length;
  one.s.save(); await tick(20);
  assert.equal(srv.requests.length, n, 'сохранять нечего — запроса нет');
});

test('ответ потерялся: правка отправлена ещё раз и не задвоилась', async () => {
  const srv = seeded(), one = await tab(srv);
  srv.loseReply = 1;
  one.s.op({ op: 'record.move', athlete: 'a1', day: DAY, to: DAY2 });
  one.s.pilot.records.a1 = { [DAY2]: Object.assign(copy(one.rec('a1', DAY)), { note: 'перенёс' }) };
  one.s.save();
  await until(() => !one.s.online);
  assert.equal(one.s.unsent(), 2);
  await one.s.sync(); await one.s.flush();
  assert.deepEqual(Object.keys(srv.team(T).records.a1), [DAY2]);
  assert.equal(srv.team(T).records.a1[DAY2].note, 'перенёс');
  assert.equal(srv.team(T).records.a1[DAY2].mood, 2);
  assert.ok(one.s.online);
});

test('без связи: правки ждут в браузере и уходят из новой вкладки', async () => {
  const srv = seeded(), one = await tab(srv);
  srv.down = true;
  one.rec('a1', DAY).fatigue = 1; one.s.save();
  one.rec('a2', DAY).readiness = 5; one.s.save();
  await until(() => !one.s.online);
  await assert.rejects(one.s.flush(), /Нет связи/);
  assert.equal(one.rec('a2', DAY).readiness, 5);
  one.s.close(); one.b.held.clear(); srv.down = false;               // вкладку закрыли
  assert.equal([...one.b.m.keys()].length, 1);
  assert.ok(!/Первый|mood/.test([...one.b.m.values()].join()), 'в браузере лежат только сами правки');
  const two = await tab(srv, { browser: one.b });
  assert.equal(two.rec('a1', DAY).fatigue, 1);
  await two.s.flush();
  assert.equal(srv.team(T).records.a1[DAY].fatigue, 1); assert.equal(srv.team(T).records.a2[DAY].readiness, 5);
  assert.equal(one.b.m.size, 0);
});

test('очередь открытой вкладки другая вкладка не забирает; повреждённая не мешает работать', async () => {
  const srv = seeded(), one = await tab(srv);
  srv.down = true; one.rec('a1', DAY).fatigue = 1; one.s.save(); await until(() => !one.s.online);
  one.b.m.set('asp_out_v1|u1|' + T + '|broken', '{"ops":[null,{"op":"record.patch"},5]}'); one.b.m.set('asp_out_v1|u1|' + T + '|bad2', '{');
  srv.down = false;
  const two = await tab(srv, { browser: one.b });
  assert.equal(two.s.unsent(), 0); assert.equal(two.rec('a1', DAY).fatigue, 4);
  await one.s.sync(); await one.s.flush(); await two.s.sync();
  assert.equal(two.rec('a1', DAY).fatigue, 1); assert.equal(one.b.m.size, 0);
});

test('сменили команду, пока правка в пути: ничего не теряется и не путается', async () => {
  const srv = seeded(), one = await tab(srv);
  srv.write('team2', [{ op: 'athlete.put', id: 'b1', name: 'Другой', pos: '', num: null }]);
  srv.lag = (method, url) => (method === 'GET' ? 0 : url.includes(T) ? 60 : 100);
  one.rec('a1', DAY).fatigue = 1; one.s.save(); await tick(5);
  await one.s.open('team2');
  one.rec('b1', DAY).readiness = 3; one.s.save(); await tick(75);              // ответ первой команды пришёл, второй — ещё нет
  assert.deepEqual(copy(one.s.pilot.athletes.map((a) => a.id)), ['b1']); assert.equal(one.s.unsent(), 1); assert.ok(one.s.sending());
  one.rec('b1', DAY).fatigue = 2; one.s.save();
  await one.s.flush();
  assert.deepEqual(copy(srv.team('team2').records.b1[DAY]), { readiness: 3, fatigue: 2 });
  await one.s.open(T); await one.s.flush();
  assert.equal(srv.team(T).records.a1[DAY].fatigue, 1); assert.equal(one.b.m.size, 0);
  srv.lag = (method, url) => (url.includes('team2') ? 60 : 0);
  const late = one.s.open('team2'), last = one.s.open(T);
  assert.equal((await last).athletes[0].id, 'a1'); assert.equal(await late, null);
  one.rec('a2', DAY).fatigue = 3; one.s.save(); await one.s.flush();
  assert.deepEqual(copy(one.s.pilot.records), copy(srv.team(T).records));
});

test('сменили команду, пока ответ на опрос в пути: данные прежней команды не попадают в новую', async () => {
  const srv = seeded(), one = await tab(srv);
  srv.write('team2', [{ op: 'athlete.put', id: 'b1', name: 'Другой', pos: '', num: null }]);
  srv.write(T, [{ op: 'record.patch', athlete: 'a1', day: DAY2, set: { readiness: 1 } }]);
  srv.lag = (method, url) => (url.includes(T) ? 60 : 0);
  one.s.sync(); await tick(5);
  await one.s.open('team2'); await tick(90);
  assert.deepEqual(copy(one.s.pilot.athletes.map((a) => a.id)), ['b1']);
  assert.deepEqual(copy(one.s.pilot.records), {});
});

test('забытая открытая вкладка не продлевает сеанс: опрос без действий помечен', async () => {
  const on = {}, srv = seeded();
  const page = { document: { hidden: false, addEventListener: (n, f) => { on[n] = f; } }, addEventListener: () => {}, setInterval: () => 0 };
  const one = await tab(srv, { page });
  await one.s.sync(); await one.s.sync();
  assert.deepEqual(srv.idle, [true, true]);
  await tick(5); on.pointerdown(); await one.s.sync(); await tick(5); await one.s.sync();
  assert.deepEqual(srv.idle, [true, true, false, true]);
});

test('пока открыта форма, чужие правки не подменяют данные и не затираются', async () => {
  const srv = seeded(), one = await tab(srv);
  one.opt.busy = true;
  srv.write(T, [{ op: 'record.patch', athlete: 'a1', day: DAY, set: { fatigue: 5, note: 'чужая' } }]);
  const before = one.log.data;
  await one.s.sync();
  assert.equal(one.rec('a1', DAY).fatigue, 4); assert.equal(one.log.data, before);
  one.rec('a1', DAY).readiness = 1; one.opt.busy = false; one.s.save();       // форму сохранили
  await one.s.flush();
  assert.deepEqual([srv.team(T).records.a1[DAY].fatigue, srv.team(T).records.a1[DAY].note, srv.team(T).records.a1[DAY].readiness], [5, 'чужая', 1]);
  assert.equal(one.rec('a1', DAY).fatigue, 5);
  const n = one.log.data; await one.s.sync(); assert.equal(one.log.data, n, 'ничего нового — экран не перерисовывается');
});

test('отказ сервера: сообщение и возврат к его данным', async () => {
  const srv = seeded(), one = await tab(srv);
  srv.refuse = (o) => o.op === 'record.patch' && 'readiness' in o.set;
  one.rec('a1', DAY).readiness = 1; one.rec('a2', DAY).fatigue = 3; one.s.save(); await one.s.flush();
  assert.equal(one.log.rejected.length, 1); assert.equal(one.log.rejected[0].op.athlete, 'a1');
  assert.equal(one.rec('a1', DAY).readiness, 7); assert.equal(one.rec('a2', DAY).fatigue, 3);
});

test('сеанс закончился: правки дождались нового входа', async () => {
  const srv = seeded(), one = await tab(srv);
  srv.signedOut = true;
  one.rec('a1', DAY).fatigue = 1; one.s.save();
  await until(() => one.log.lost.length);
  assert.deepEqual(one.log.lost, ['signed_out']); assert.equal(one.s.pilot, null); assert.equal(one.s.unsent(), 1);
  one.s.save(); await one.s.sync();                                              // без данных ничего не ломается
  await one.s.signIn('a@b', 'x'); await one.s.open(T); await one.s.flush();
  assert.equal(srv.team(T).records.a1[DAY].fatigue, 1);
  srv.down = true; one.rec('a1', DAY).fatigue = 2; one.s.save(); await until(() => !one.s.online);
  await assert.rejects(one.s.signOut()); assert.equal(one.s.unsent(), 1, 'без связи выйти нельзя — и правки на месте');
  srv.down = false; await one.s.signOut();
  assert.equal(one.s.user, null); assert.equal(one.b.m.size, 0, 'после выхода в браузере ничего не остаётся');
});

test('сеанс закончился, пока открыта форма: она не исчезает, экран входа — после неё', async () => {
  const srv = seeded(), one = await tab(srv);
  assert.deepEqual(copy(one.s.pilot.roles), ['admin', 'doctor']);
  srv.signedOut = true; one.opt.busy = one.opt.writing = true;
  await one.s.sync();
  assert.deepEqual(one.log.lost, []); assert.equal(one.rec('a1', DAY).fatigue, 4);
  one.rec('a1', DAY).fatigue = 2; one.s.save();                                  // форму сохранили — сервер ответил «войдите»
  await until(() => one.log.lost.length);
  assert.equal(one.s.unsent(), 1);
  await one.s.signIn('a@b', 'x'); await one.s.open(T); one.opt.busy = one.opt.writing = false; await one.s.flush();
  assert.equal(srv.team(T).records.a1[DAY].fatigue, 2);
  srv.signedOut = true; one.opt.busy = true; await one.s.sync();
  assert.deepEqual(one.log.lost, ['signed_out', 'signed_out'], 'открыто только меню или карточка — вход просим сразу');
});

test('большая правка уходит частями; год данных для 40 человек обрабатывается быстро', async () => {
  const srv = server(), ops = [], bandDay = { steps: 9000, wornHours: 20, restingHr: 50 };
  for (let i = 0; i < 40; i++) ops.push({ op: 'athlete.put', id: 'p' + i, name: 'Игрок ' + i, pos: '', num: i });
  srv.write(T, ops);
  const one = await tab(srv), start = Date.UTC(2026, 0, 1);
  for (let i = 0; i < 40; i++) for (let d = 0; d < 365; d++) one.s.pilot.records['p' + i] = Object.assign(one.s.pilot.records['p' + i] || {}, { [new Date(start + d * 864e5).toISOString().slice(0, 10)]: { readiness: d % 10, fatigue: 3, soreness: 3, sleep_hours: 7.5, srpe: 400, hi: 60, sessions: 1, band: { day: bandDay } } });
  one.s.save(); await one.s.flush();
  assert.equal(srv.requests.filter((r) => /changes/.test(r)).length, 4);
  assert.equal(Object.keys(srv.team(T).records.p39).length, 365);
  const t0 = performance.now();
  one.rec('p1', '2026-05-05').fatigue = 1; one.s.save(); await one.s.flush();
  const ms = performance.now() - t0;
  console.log('    одна правка в большой команде: ' + Math.round(ms) + ' мс');
  assert.ok(ms < 1500);
});
