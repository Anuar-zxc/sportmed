/* Учебный сервер команды: повторяет /api/v1/app/… в памяти, люди вымышлены. Для симулятора, где настоящий сервер
 * не поднять. Настоящий — backend/, с ним приложение проверяют по backend/APP.md.
 * Запуск: node test/server-stub.mjs [порт]. Коды: ATH222 — спортсмен (18+), KJD222 — без согласия родителя,
 * STF222 — врач и тренер, CCH222 — только тренер. GET /_kick?id=a1 — отключить телефон, /_dump — что пришло. */
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const DAY = 864e5, iso = (t) => { const d = new Date(t); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const today = () => iso(Date.now());
const team = { id: 'team1', name: 'Барсы' };
const athletes = [['a1', 'Сериков Айдар'], ['a2', 'Белов Кирилл'], ['a3', 'Громов Илья']].map(([id, name], i) => ({ id, name, pos: 'mf', num: i + 1 }));
const records = {}, clearances = {}, consents = { a1: { personal: false, health: false, adult: false }, a2: { personal: false, health: false, adult: false } }, phones = new Map();
let rev = 1;
athletes.forEach((a, i) => {
  records[a.id] = {};
  for (let k = 24; k >= (i === 0 ? 1 : 0); k--) {
    const low = i === 1 && k === 0;
    records[a.id][iso(Date.now() - k * DAY)] = {
      readiness: low ? 3 : 7 + (k % 2), fatigue: low ? 2 : 4, soreness: low ? 2 : 4, sleep_quality: 4, sleep_hours: low ? 5.5 : 7.5, srpe: k % 3 ? 480 : 0, rpe: k % 3 ? 6 : 0, sessions: k % 3 ? 1 : 0, src: 'athlete',
      band: { day: { steps: 6000 + 300 * k, wornHours: 22, restingHr: 56 + (k % 3), nightSpo2: 97, nightTemp: 36.3, readAt: Date.now() }, ...(i === 2 && k === 1 ? { hrv: 60, ts: Date.now() - DAY, ecg: { hr: 64, rmssd: 60, sdnn: 55, qt: 384, qrs: 86, assessment: { rhythm: [{ code: 13, level: 1 }] } } } : {}) },
    };
  }
});
const PEOPLE = { ATH222: { athlete: 'a1' }, KJD222: { athlete: 'a2' }, STF222: { user: { id: 7, name: 'Омарова Дана' }, roles: ['doctor', 'coach'] }, CCH222: { user: { id: 8, name: 'Ким Олег' }, roles: ['coach'] } };
const meOf = (p) => (p.athlete ? { role: 'athlete', team, athlete: athletes.find((a) => a.id === p.athlete), consents: consents[p.athlete] } : { role: 'staff', user: p.user, teams: [{ ...team, roles: p.roles }] });
const seen = (rec, p) => {
  const { stress: _s, mood: _m, note, ...r } = rec;
  return p.athlete || !p.roles.includes('doctor') ? r : { ...r, ...(note ? { note } : {}) };
};

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), p = url.pathname;
  let raw = ''; for await (const c of req) raw += c;
  const b = raw ? JSON.parse(raw) : {};
  const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }); res.end(o == null ? '' : JSON.stringify(o)); };
  const fail = (s, code, message) => send(s, { error: { code, message } });
  if (req.method === 'OPTIONS') return send(204);
  if (p === '/_kick') { for (const [k, v] of phones) if (v.athlete === url.searchParams.get('id')) phones.delete(k); return send(200, {}); }
  if (p === '/_dump') return send(200, { records: Object.fromEntries(Object.entries(records).map(([id, d]) => [id, { [today()]: d[today()] ?? null, [iso(Date.now() - DAY)]: d[iso(Date.now() - DAY)] ?? null }])), clearances, consents });
  const at = p.replace('/api/v1/app', '');
  if (req.method === 'POST' && at === '/session') {
    const who = PEOPLE[String(b.code).toUpperCase()];
    if (!who) return fail(404, 'unknown_code', 'Такой код не найден. Проверьте его у врача или тренера.');
    for (const [k, v] of phones) if (v === who) phones.delete(k);
    const key = randomUUID(); phones.set(key, who);
    return send(201, { key, ...meOf(who) });
  }
  const key = (req.headers.authorization ?? '').slice(7), me = phones.get(key);
  if (!me) return fail(401, 'signed_out', 'Войдите по коду от врача или тренера');
  const need = () => { const c = consents[me.athlete]; return c.personal && c.health ? false : (fail(403, 'consent_required', c.personal && !c.adult ? 'Нужно согласие родителя. Передайте его администратору команды.' : 'Сначала разрешите сбор данных в разделе «Согласия»'), true); };
  const state = (ids) => (Number(url.searchParams.get('since')) === rev ? send(204) : send(200, {
    rev, view: 'v', full: true, team, hidden: [], decisions: {}, consents: {}, ownConsents: {}, derived: {}, athletes: athletes.filter((a) => ids.includes(a.id)),
    records: Object.fromEntries(ids.map((id) => [id, Object.fromEntries(Object.entries(records[id]).map(([d, r]) => [d, seen(r, me)]))])), clearances: Object.fromEntries(ids.map((id) => [id, clearances[id] ?? {}])),
  }));
  if (at === '/session') { if (req.method === 'DELETE') { phones.delete(key); return send(204); } return send(200, meOf(me)); }
  if (at === '/consents') { consents[me.athlete] = { personal: b.personal, health: b.health && b.adult, adult: b.adult }; return send(200, consents[me.athlete]); }
  if (at === '/checkins') {
    if (need()) return undefined;
    const mine = records[me.athlete]; mine[b.day] = { ...mine[b.day], ...b.answers, src: 'athlete', ci_ts: b.sent };
    if (b.training) { const y = iso(new Date(b.day + 'T12:00').getTime() - DAY); mine[y] = { ...mine[y], srpe: Math.round(b.training.minutes * b.training.rpe), rpe: b.training.rpe, sessions: b.training.minutes ? 1 : 0 }; }
    rev++; return send(201, { status: 'accepted' });
  }
  if (at === '/band') { if (need()) return undefined; for (const [d, x] of Object.entries(b.days)) { const r = (records[me.athlete][d] ??= {}); r.band = { ...r.band, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v != null)) }; } rev++; return send(200, { changed: 1 }); }
  if (at === '/state') return state([me.athlete]);
  if (at === `/teams/${team.id}/state`) return state(athletes.map((a) => a.id));
  const m = at.match(/\/clearances\/(\w+)\/([\d-]+)$/);
  if (m && req.method === 'PUT') {
    const was = clearances[m[1]]?.[m[2]], doctor = me.roles.includes('doctor');
    if (was?.byDoctor && !doctor) return fail(409, 'doctor_decided', 'На этот день решение принял врач — изменить его может только врач');
    (clearances[m[1]] ??= {})[m[2]] = b.status ? { status: b.status, comment: b.comment || null, by: `${me.user.name} (${doctor ? 'врач' : 'тренер'})`, byDoctor: doctor, ts: Date.now() } : undefined;
    rev++; return send(204);
  }
  return fail(404, 'not_found', 'Нет такого адреса');
}).listen(Number(process.argv[2] ?? 9996), '127.0.0.1', function ready() { console.log('server stub', this.address().port); });
