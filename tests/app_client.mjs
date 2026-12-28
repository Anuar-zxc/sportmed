/* Выполняет backend/app-client.ts так, как его использует приложение, с настоящим сервером.
   Запускает tests/e2e_server.py, тест app_client_works. Аргументы: папка, где файлы лежат как в приложении,
   и JSON {athlete, doctor, team, lab} — коды входа, команда и файл замеров браслета. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = process.argv[2], given = JSON.parse(process.argv[3]);
const file = join(dir, 'mobile/src/data/server.ts');
globalThis.require = createRequire(file);
let opened = 0;
const openApp = () => import(pathToFileURL(file) + '?' + ++opened);     // память чистая, хранилище телефона — прежнее
const online = globalThis.fetch;
const network = (on) => { globalThis.fetch = on ? online : async () => { throw new TypeError('Network request failed'); }; };
const saved = globalThis.require('expo-secure-store').saved;

// ---------- вход и согласия ----------
let app = await openApp();
assert.equal(await app.restore(), null);
await assert.rejects(app.signIn('AAAAAA', 'iPhone 15'), { status: 404, code: 'unknown_code' });
const me = await app.signIn(given.athlete, 'iPhone 15');
assert.equal(me.role, 'athlete');
assert.deepEqual(me.consents, { personal: false, health: false, adult: false });

const answers = { readiness: 8, sleep_quality: 4, fatigue: 3, soreness: 4, stress: 5, mood: 4, sleep_hours: 7.5, note: 'Спал хорошо' };
const training = { minutes: 90, rpe: 7 };
await assert.rejects(app.sendCheckin(answers, training), { status: 403, code: 'consent_required' });
assert.deepEqual(await app.setConsents({ personal: true, health: true, adult: true }, '1.4'), { personal: true, health: true, adult: true });
assert.equal(await app.sendWaiting(), true);      // ответ дождался согласия и ушёл
const today = app.localDay();
let state = await app.loadState();
assert.equal(state.records[me.athlete.id][today].readiness, 8);

// ---------- без связи: ответ ждёт в телефоне и уходит после перезапуска приложения ----------
network(false);
assert.equal(await app.sendCheckin({ ...answers, readiness: 6 }, training), false);
app = await openApp();
const offline = await app.restore();
assert.equal(offline.athlete.name, me.athlete.name);
assert.equal(offline.consents.health, true);
assert.equal(await app.sendWaiting(), false);
network(true);
assert.equal(await app.sendWaiting(), true);
assert.deepEqual([...saved.keys()], ['sportmed.login']);      // отправленного в телефоне не остаётся

// ---------- данные и показатели ----------
state = await app.loadState(state);
assert.equal(state.records[me.athlete.id][today].readiness, 6);
assert.equal(await app.loadState(state), state);      // нового нет — объект тот же
let [mine] = app.numbers(state);
assert.equal(mine.now.readiness, 60);
assert.equal(mine.days.length, 84);
assert.equal(mine.days.at(-2).load, 630);

// ---------- браслет: история и замеры, повтор ничего не меняет ----------
globalThis.require('../../../band.js');
const day = 864e5, band = globalThis.ASPBand.importLab({
  ...given.lab, finished: new Date().toISOString(), summary_hr: { value: 58 },
  ecg_result: { bpm: 61, hrv_index: 40, qt_ms: 380, qrs_ms: 90, sdnn_ms: 52, rmssd_ms: 48, band_assessment: { rhythm: [{ code: 13, level: 1 }], heart_risk: 7, stress: 30 } },
});
band.results.unshift({ kind: 'spo2', value: 97, t: Date.now() - 9 * day }, { kind: 'spo2', value: 95, t: Date.now() - 9 * day - 6e4 });
await app.sendBand(band);
const { rev } = (state = await app.loadState(state));
await app.sendBand(band);
assert.equal((await app.loadState()).rev, rev);
const now = state.records[me.athlete.id][today].band;
assert.deepEqual([now.hr, now.hrv, now.ecg.qt, now.ecg.assessment.stress, now.battery], [58, 48, 380, 30, 76]);
assert.equal(now.ecg.assessment.heartRisk, undefined);      // индексы рисков видит только врач
const worn = Object.values(state.records[me.athlete.id]).map((r) => r.band?.day).filter(Boolean);
assert.ok(worn.some((d) => d.nightTemp === 36.7 && d.nightSpo2 === 97), JSON.stringify(worn));
assert.equal(state.records[me.athlete.id][app.localDay(Date.now() - 9 * day)].band.spo2, 97);      // поздний замер важнее

// ---------- врач на своём телефоне ----------
const athletePhone = [...saved];
const doctor = await app.signIn(given.doctor, 'Pixel 9');
assert.equal(doctor.role, 'staff');
assert.deepEqual(doctor.teams.find((t) => t.id === given.team).roles, ['doctor', 'coach']);
let team = await app.loadState(undefined, given.team);
const everyone = app.numbers(team);
assert.ok(everyone.length > 10 && everyone.some((a) => a.now.status === 'attention' && a.now.signal));
assert.equal(everyone.find((a) => a.id === me.athlete.id).now.readiness, 60);
await app.decide(given.team, me.athlete.id, today, 'rest', 'Выспаться');
team = await app.loadState(team, given.team);
assert.equal(team.clearances[me.athlete.id][today].status, 'rest');
assert.equal(team.athletes.length, everyone.length);
await app.signOut();
assert.equal(saved.size, 0);
await assert.rejects(app.loadState(), { status: 401, code: 'signed_out' });

// ---------- спортсмен видит решение; отзыв согласия и выход ----------
athletePhone.forEach(([k, v]) => saved.set(k, v));
app = await openApp();
assert.equal((await app.restore()).athlete.id, me.athlete.id);
state = await app.loadState(state);
assert.deepEqual([state.clearances[me.athlete.id][today].status, state.clearances[me.athlete.id][today].comment], ['rest', 'Выспаться']);
await app.setConsents({ personal: false, health: false, adult: true }, '1.4');
await assert.rejects(app.sendBand(band), { status: 403, code: 'consent_required' });
await app.signOut();
assert.equal(await app.restore(), null);
console.log('ok');
