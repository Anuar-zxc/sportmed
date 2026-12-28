/* Учебный сервер входа: повторяет нужную часть Supabase Auth в памяти. Для тестов и симулятора, не для людей.
 * Запуск: node test/auth-stub.mjs [порт]. Последний код для логина: GET /_inbox?to=… */
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

export function startStub(port = 0) {
  const users = [], inbox = new Map(), refresh = new Map(), flows = new Map();
  const find = (b) => users.find((u) => (b.email ? u.email === b.email : u.phone === String(b.phone ?? '').replace('+', '')));
  const code = (to) => { const c = String(Math.floor(100000 + Math.random() * 900000)); inbox.set(String(to).replace('+', ''), c); return c; };
  const pub = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email ?? '', phone: u.phone ?? '', app_metadata: { provider: u.via, providers: [u.via] }, user_metadata: {}, identities: [], created_at: u.at });
  const session = (u) => {
    const exp = Math.floor(Date.now() / 1000) + 3600, r = randomUUID();
    refresh.set(r, u.id);
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, exp, role: 'authenticated', session_id: r })}.${b64('stub')}`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: r, user: pub(u) };
  };
  const who = (req) => { try { return users.find((u) => u.id === JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url')).sub); } catch { return undefined; } };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), p = url.pathname;
    let raw = ''; for await (const c of req) raw += c;
    const b = raw ? JSON.parse(raw) : {};
    const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }); res.end(o == null ? '' : JSON.stringify(o)); };
    const fail = (s, error_code, msg = error_code) => send(s, { code: s, error_code, msg });
    if (req.method === 'OPTIONS') return send(204);
    if (p === '/_inbox') return send(200, { code: inbox.get(url.searchParams.get('to').replace('+', '')) ?? null });
    if (p === '/rest/v1/rpc/delete_my_account') {
      const u = who(req); if (!u) return fail(401, 'bad_jwt');
      users.splice(users.indexOf(u), 1); return send(204);
    }
    switch (`${req.method} ${p.replace('/auth/v1', '')}`) {
      case 'GET /settings': return send(200, { external: { phone: true, email: true, google: true, apple: true }, disable_signup: false });
      case 'POST /signup': {
        if (b.password.length < 8) return fail(422, 'weak_password');
        const old = find(b);
        if (old?.ok) return b.phone ? fail(422, 'user_already_exists') : send(200, pub({ ...old, id: randomUUID() })); // почта: сервер не выдаёт, что аккаунт есть
        const u = old ?? { id: randomUUID(), at: new Date().toISOString() };
        Object.assign(u, { email: b.email, phone: b.phone?.replace('+', ''), password: b.password, via: b.email ? 'email' : 'phone', ok: false });
        if (!old) users.push(u);
        code(b.email ?? b.phone); return send(200, pub(u));
      }
      case 'POST /resend': { const u = find(b); if (u && !u.ok) code(b.email ?? b.phone); return send(200, {}); }
      case 'POST /otp': { if (!find(b)?.ok) return fail(422, 'otp_disabled'); code(b.phone); return send(200, {}); }
      case 'POST /recover': { if (find(b)) code(b.email); return send(200, {}); }
      case 'POST /verify': {
        const to = String(b.email ?? b.phone).replace('+', ''), u = find(b);
        if (!u || inbox.get(to) !== b.token) return fail(403, 'otp_expired');
        inbox.delete(to); u.ok = true; return send(200, session(u));
      }
      case 'POST /token': {
        const g = url.searchParams.get('grant_type');
        if (g === 'password') {
          const u = find(b);
          if (!u || u.password !== b.password) return fail(400, 'invalid_credentials');
          return u.ok ? send(200, session(u)) : fail(400, b.email ? 'email_not_confirmed' : 'phone_not_confirmed');
        }
        if (g === 'refresh_token') { const u = users.find((x) => x.id === refresh.get(b.refresh_token)); refresh.delete(b.refresh_token); return u ? send(200, session(u)) : fail(400, 'refresh_token_not_found'); }
        const f = flows.get(b.auth_code); flows.delete(b.auth_code);
        if (!f || createHash('sha256').update(b.code_verifier).digest('base64url') !== f.challenge) return fail(400, 'bad_code_verifier');
        return send(200, session(f.user));
      }
      case 'GET /authorize': {
        const email = 'google-user@example.com', to = url.searchParams.get('redirect_to'), c = randomUUID();
        if (url.searchParams.get('code_challenge_method') !== 's256') return fail(400, 'validation_failed');
        let u = find({ email });
        if (!u) { u = { id: randomUUID(), at: new Date().toISOString(), email, via: url.searchParams.get('provider'), ok: true }; users.push(u); }
        flows.set(c, { user: u, challenge: url.searchParams.get('code_challenge') });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(`<meta name=viewport content="width=device-width"><h1>Test sign-in</h1><p><a href="${to}?code=${c}">Continue</a></p><p><a href="${to}?error=access_denied">Deny</a></p>`);
      }
      case 'GET /user': { const u = who(req); return u ? send(200, pub(u)) : fail(401, 'bad_jwt'); }
      case 'PUT /user': {
        const u = who(req); if (!u) return fail(401, 'bad_jwt');
        if (b.password === u.password) return fail(422, 'same_password');
        u.password = b.password; return send(200, pub(u));
      }
      case 'POST /logout': return send(204);
      default: return fail(404, 'not_found');
    }
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } })));
}

if (process.argv[1]?.endsWith('auth-stub.mjs')) startStub(Number(process.argv[2] ?? 9998)).then((s) => console.log('auth stub', s.url));
