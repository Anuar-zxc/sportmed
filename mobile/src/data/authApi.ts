/* Вход через Supabase Auth: телефон или почта с паролем, коды подтверждения, Google и Apple.
 * Сервер — свой, адрес приходит снаружи. Здесь нет React Native: тот же код проверяют тесты на настоящем сервере. */
import { AuthClient, type SupportedStorage, type User } from '@supabase/auth-js';
import type { AuthErr, Login } from './authText';

export type Provider = 'google' | 'apple';
export type Methods = { phone: boolean; email: boolean; google: boolean; apple: boolean; signup: boolean };
export type Purpose = 'signup' | 'recovery';
export type Result = { ok: true } | { ok: false; error: AuthErr };
/** code — нужен код подтверждения, in — вошли. */
export type Step = { ok: true; next: 'in' | 'code' } | { ok: false; error: AuthErr };
/** Открывает страницу входа и возвращает адрес, на который она вернулась; null — человек закрыл окно. */
export type OpenPage = (url: string, redirectTo: string) => Promise<string | null>;

const STORE = 'sportmed-auth';
export function createAuth({ url, key, storage, debug }: { url: string; key?: string; storage: SupportedStorage; debug?: boolean }) {
  const base = url.replace(/\/+$/, '');
  const headers: Record<string, string> = key ? { apikey: key, Authorization: `Bearer ${key}` } : {};
  const client = new AuthClient({ url: `${base}/auth/v1`, headers, storage, storageKey: STORE, flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, debug });
  const done = (error: AuthErr | null): Result => (error ? { ok: false, error } : { ok: true });

  async function signOut(): Promise<void> {
    await client.signOut({ scope: 'local' }).catch(() => undefined);
    await storage.removeItem(STORE);
  }
  async function resend(login: Login, purpose: Purpose): Promise<Result> {
    if (purpose === 'recovery') return recover(login);
    const { error } = await client.resend('phone' in login ? { type: 'sms', phone: login.phone } : { type: 'signup', email: login.email });
    return done(error);
  }
  async function recover(login: Login): Promise<Result> {
    const { error } = 'phone' in login
      ? await client.signInWithOtp({ phone: login.phone, options: { shouldCreateUser: false } })
      : await client.resetPasswordForEmail(login.email);
    /* Нет такого номера: не говорим об этом, иначе можно узнать, кто пользуется приложением. */
    if (error && (error.code === 'otp_disabled' || error.code === 'user_not_found')) return { ok: true };
    return done(error);
  }

  return {
    client,
    /** Какие способы входа включены на сервере. */
    async methods(): Promise<Methods> {
      const r = await fetch(`${base}/auth/v1/settings`, { headers });
      if (!r.ok) throw new Error('settings ' + r.status);
      const s = await r.json() as { external?: Record<string, boolean>; disable_signup?: boolean };
      const on = (k: string) => !!s.external?.[k];
      return { phone: on('phone'), email: on('email'), google: on('google'), apple: on('apple'), signup: !s.disable_signup };
    },
    async signIn(login: Login, password: string): Promise<Step> {
      const { error } = await client.signInWithPassword({ ...login, password });
      if (!error) return { ok: true, next: 'in' };
      if (error.code === 'phone_not_confirmed' || error.code === 'email_not_confirmed') {
        const sent = await resend(login, 'signup');
        /* Код уже ушёл меньше минуты назад — он ещё действует. */
        if (sent.ok || /rate_limit/.test(sent.error.code ?? '')) return { ok: true, next: 'code' };
        return sent;
      }
      return { ok: false, error };
    },
    async signUp(login: Login, password: string): Promise<Step> {
      const { data, error } = await client.signUp({ ...login, password });
      if (error) return { ok: false, error };
      return { ok: true, next: data.session ? 'in' : 'code' };
    },
    resend,
    recover,
    async verify(login: Login, token: string, purpose: Purpose): Promise<Result> {
      const { error } = 'phone' in login
        ? await client.verifyOtp({ phone: login.phone, token, type: 'sms' })
        : await client.verifyOtp({ email: login.email, token, type: purpose === 'recovery' ? 'recovery' : 'signup' });
      return done(error);
    },
    /** Новый пароль; на других телефонах придётся войти заново. */
    async setPassword(password: string): Promise<Result> {
      const { error } = await client.updateUser({ password });
      if (error) return { ok: false, error };
      await client.signOut({ scope: 'others' }).catch(() => undefined);
      return { ok: true };
    },
    async oauth(provider: Provider, redirectTo: string, open: OpenPage): Promise<Result> {
      const { data, error } = await client.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true, queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined } });
      if (error || !data.url) return { ok: false, error: error ?? {} };
      const back = await open(data.url, redirectTo);
      if (!back) return { ok: false, error: { code: 'cancelled' } };
      const q = new URLSearchParams(back.split('?')[1]?.split('#')[0] ?? '');
      const code = q.get('code');
      if (!code) return { ok: false, error: q.get('error') === 'access_denied' ? { code: 'cancelled' } : { code: q.get('error_code') ?? undefined, message: q.get('error_description') ?? undefined } };
      const ex = await client.exchangeCodeForSession(code);
      return done(ex.error);
    },
    /** Выход на этом телефоне. Без интернета сервер не ответит, но ключи стираем всё равно. */
    signOut,
    /** Удаляет аккаунт на сервере (функция delete_my_account из server/delete_account.sql). */
    async deleteAccount(): Promise<Result> {
      const { data, error } = await client.getSession();
      if (error || !data.session) return { ok: false, error: error ?? { code: 'session_not_found' } };
      try {
        const r = await fetch(`${base}/rest/v1/rpc/delete_my_account`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` }, body: '{}' });
        if (!r.ok) return { ok: false, error: { status: r.status } };
      } catch (e) { return { ok: false, error: { message: 'network ' + String(e) } }; }
      await signOut();
      return { ok: true };
    },
  };
}

/** Как показать аккаунт в профиле и чем в него вошли. */
export function describeUser(u: User): { id: string; phone: string; email: string; via: string } {
  return { id: u.id, phone: u.phone ? '+' + u.phone.replace(/^\+/, '') : '', email: u.email ?? '', via: String(u.app_metadata?.provider ?? '') };
}
