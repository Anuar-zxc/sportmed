/* Вход: разбор телефона и пароля, регистрация, коды, восстановление, Google, удаление аккаунта.
 * По умолчанию — на учебном сервере; на настоящем Supabase Auth: AUTH_URL=… npm test (нужен GET /_inbox?to=…). */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { errorText, normalizeEmail, normalizePhone, passwordProblem, showLogin } from '../src/data/authText.ts';
import { createAuth, describeUser } from '../src/data/authApi.ts';
import { startStub } from './auth-stub.mjs';

let base, stub;
before(async () => { if (process.env.AUTH_URL) base = process.env.AUTH_URL; else { stub = await startStub(); base = stub.url; } });
after(() => stub?.close());

const all = [];
const phoneOf = () => ({ phone: '+7701' + String(Math.floor(1e6 + Math.random() * 9e6)) });
const mailOf = () => ({ email: `u${Date.now()}${Math.floor(Math.random() * 1e4)}@example.com` });
function make(map = new Map()) {
  const a = createAuth({ url: base, storage: { getItem: async (k) => map.get(k) ?? null, setItem: async (k, v) => { map.set(k, v); }, removeItem: async (k) => { map.delete(k); } } });
  all.push(a);
  return Object.assign(a, { map });
}
after(() => Promise.all(all.map((a) => a.client.stopAutoRefresh())));
const inbox = async (l) => (await (await fetch(`${base}/_inbox?to=${encodeURIComponent(l.phone ?? l.email)}`)).json()).code;
const user = async (a) => (await a.client.getSession()).data.session?.user;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('телефон и почта приводятся к одному виду', () => {
  for (const t of ['8 701 123 45 67', '+7 (701) 123-45-67', '77011234567', '7011234567']) assert.equal(normalizePhone(t), '+77011234567', t);
  assert.equal(normalizePhone('+44 20 7946 0958'), '+442079460958');
  for (const t of ['', '701', '+7701123456', '123456789', '9011234567']) assert.equal(normalizePhone(t), null, t);
  assert.equal(normalizeEmail(' Aidar@Club.KZ '), 'aidar@club.kz');
  for (const t of ['aidar', 'a@b', 'a b@c.kz']) assert.equal(normalizeEmail(t), null, t);
  assert.equal(showLogin({ phone: '+77011234567' }), '+7 701 123 45 67');
});

test('слабые пароли не проходят', () => {
  for (const p of ['short', '11111111', '12345678', 'я'.repeat(40)]) assert.ok(passwordProblem(p), p);
  assert.ok(passwordProblem('87011234567', { phone: '+77011234567' }));
  assert.equal(passwordProblem('горный велосипед'), null);
  assert.equal(passwordProblem('bike-in-May'), null);
});

for (const [name, mk] of [['телефон', phoneOf], ['почта', mailOf]]) {
  test(`${name}: регистрация с кодом, вход, неверный пароль, восстановление`, async () => {
    const l = mk(), a = make();
    assert.deepEqual(await a.signUp(l, 'first-password'), { ok: true, next: 'code' });
    assert.equal(await user(a), undefined, 'до кода входа нет');
    const early = await a.signIn(l, 'first-password');
    assert.deepEqual(early, { ok: true, next: 'code' }, 'не подтвердил — снова просим код');
    const bad = await a.verify(l, '000000', 'signup');
    assert.equal(errorText(bad.error), 'Код неверный или устарел. Запросите новый');
    assert.deepEqual(await a.verify(l, await inbox(l), 'signup'), { ok: true });
    const me = describeUser(await user(a));
    assert.equal(me.phone || me.email, l.phone ?? l.email);

    const b = make();
    const wrong = await b.signIn(l, 'wrong-password');
    assert.equal(errorText(wrong.error), 'Неверный логин или пароль');
    assert.deepEqual(await b.signIn(l, 'first-password'), { ok: true, next: 'in' });

    if (process.env.AUTH_URL) await wait(1200); // на сервере стоит пауза между кодами
    const c = make();
    assert.deepEqual(await c.recover(l), { ok: true });
    assert.deepEqual(await c.verify(l, await inbox(l), 'recovery'), { ok: true });
    assert.equal(errorText((await c.setPassword('first-password')).error), 'Это ваш прежний пароль. Придумайте новый');
    assert.deepEqual(await c.setPassword('second-password'), { ok: true });
    assert.equal((await make().signIn(l, 'first-password')).ok, false, 'старый пароль больше не подходит');
    assert.deepEqual(await make().signIn(l, 'second-password'), { ok: true, next: 'in' });
  });
}

test('восстановление не выдаёт, есть ли такой аккаунт', async () => {
  assert.deepEqual(await make().recover(phoneOf()), { ok: true });
  assert.deepEqual(await make().recover(mailOf()), { ok: true });
});

test('Google: вход через страницу, отмена, повторный вход в тот же аккаунт', async () => {
  const follow = (accept) => async (url) => {
    if (process.env.AUTH_URL) return accept ? followReal(url) : null;
    const html = await (await fetch(url)).text();
    return html.match(accept ? /href="([^"]+code=[^"]+)"/ : /href="([^"]+error=[^"]+)"/)[1];
  };
  const p = process.env.AUTH_PROVIDER ?? 'google', a = make(), b = make();
  assert.equal((await a.oauth(p, 'sportmed://auth/callback', follow(false))).error.code, 'cancelled');
  assert.equal(errorText({ code: 'cancelled' }), '');
  assert.deepEqual(await a.oauth(p, 'sportmed://auth/callback', follow(true)), { ok: true });
  assert.deepEqual(await b.oauth(p, 'sportmed://auth/callback', follow(true)), { ok: true });
  assert.equal((await user(a)).id, (await user(b)).id);
});
async function followReal(url) {
  for (let i = 0; i < 6; i++) {
    const loc = (await fetch(url, { redirect: 'manual' })).headers.get('location');
    if (loc.startsWith('sportmed://')) return loc;
    url = loc;
  }
}

test('вход переживает перезапуск, выход и удаление аккаунта', async () => {
  const l = phoneOf(), a = make();
  await a.signUp(l, 'first-password');
  await a.verify(l, await inbox(l), 'signup');
  assert.ok(await user(make(a.map)), 'после перезапуска вход на месте');
  await a.signOut();
  assert.equal(a.map.size, 0, 'после выхода ничего не остаётся');
  assert.equal((await a.deleteAccount()).ok, false);
  await a.signIn(l, 'first-password');
  assert.deepEqual(await a.deleteAccount(), { ok: true });
  assert.equal((await make().signIn(l, 'first-password')).ok, false, 'аккаунта больше нет');
});

test('нет связи — понятный текст', async () => {
  const a = createAuth({ url: 'http://127.0.0.1:1', storage: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } });
  all.push(a);
  assert.equal(errorText((await a.signIn({ email: 'a@b.kz' }, 'whatever-1')).error), 'Нет связи с сервером. Проверьте интернет');
});

test('без интернета: вход не теряется, а выход стирает ключи', async () => {
  const l = phoneOf(), a = make();
  await a.signUp(l, 'first-password');
  await a.verify(l, await inbox(l), 'signup');
  const saved = JSON.parse(a.map.get('sportmed-auth'));
  const map = new Map([['sportmed-auth', JSON.stringify({ ...saved, expires_at: 1 })]]); // вход пора обновить, а сети нет
  const off = createAuth({ url: 'http://127.0.0.1:1', storage: { getItem: async (k) => map.get(k) ?? null, setItem: async (k, v) => { map.set(k, v); }, removeItem: async (k) => { map.delete(k); } } });
  all.push(off);
  let out = false; off.client.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') out = true; });
  await off.client.getSession();
  assert.ok(map.has('sportmed-auth') && !out, 'без сети не выкидываем из аккаунта');
  await off.signOut();
  assert.equal(map.has('sportmed-auth'), false);
});

test('какие способы входа включены', async () => {
  const m = await make().methods();
  assert.ok(m.phone && m.email && m.signup);
});
