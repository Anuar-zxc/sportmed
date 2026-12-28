/* Аккаунт на этом телефоне. Адрес сервера — в .env (см. server/README.md). Пока его нет,
 * приложение честно говорит об этом и работает без аккаунта: данные остаются на телефоне. */
import { Alert, AppState, Platform } from 'react-native';
import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { authStorage } from './authStorage';
import { createAuth, describeUser, type Methods, type Provider, type Purpose, type Result } from './authApi';
import { errorText, type Login } from './authText';
import { deleteMyData } from './myData';
import { persisted } from './persisted';

const URL_ = process.env.EXPO_PUBLIC_AUTH_URL ?? '';
const KEY = process.env.EXPO_PUBLIC_AUTH_KEY ?? '';
export const authReady = !!URL_;
const api = authReady ? createAuth({ url: URL_, key: KEY || undefined, storage: authStorage }) : null;

/** Кто вошёл. Копия хранится отдельно от входа: без интернета приложение должно открываться. */
export type Account = { id: string; phone: string; email: string; via: string };
const EMPTY: Account = { id: '', phone: '', email: '', via: '' };
export const accountStore = persisted<Account>('account', EMPTY);
/* Чьи записи лежат на телефоне. Выход их не стирает, поэтому чужой аккаунт не должен их увидеть. */
const ownerStore = persisted<{ id: string }>('owner', { id: '' });

/** Можно ли показывать разделы: вошли в аккаунт — или сервера ещё нет. */
export const useSignedIn = () => { const a = accountStore.use(); return !authReady || !!a.id; };

let leaving = false; // удаляем аккаунт сами: экран сменит профиль
/** Логин, для которого ждём код: в адрес экрана не кладём — это личные данные. */
let pending: { login: Login; purpose: Purpose } | null = null;
export const getPending = () => pending;

if (api) {
  const { client } = api;
  Promise.all([accountStore.ready, ownerStore.ready]).then(async () => {
    /* Keychain переживает удаление приложения. Поставили заново — вход начинаем с нуля. */
    if (!accountStore.get().id) await api.signOut();
    client.onAuthStateChange((event) => {
      /* Сервер закрыл вход: сменили пароль на другом телефоне или удалили аккаунт. */
      if (event === 'SIGNED_OUT' && !leaving && accountStore.get().id) { accountStore.set(EMPTY); router.replace('/auth'); }
    });
  }).catch(() => undefined);
  if (Platform.OS !== 'web') AppState.addEventListener('change', (s) => { if (s === 'active') client.startAutoRefresh(); else client.stopAutoRefresh(); });
}

const ask = (title: string, text: string, ok: string) => new Promise<boolean>((res) => Alert.alert(title, text, [
  { text: 'Отмена', style: 'cancel', onPress: () => res(false) },
  { text: ok, style: 'destructive', onPress: () => res(true) },
], { onDismiss: () => res(false) }));

/** Завершает вход: запоминает аккаунт и открывает приложение. */
async function enter(): Promise<string> {
  const { data } = await api!.client.getSession();
  if (!data.session) return errorText({});
  const me = describeUser(data.session.user);
  const owner = ownerStore.get().id;
  if (owner && owner !== me.id) {
    if (!(await ask('На телефоне записи другого аккаунта', 'Чтобы войти, их нужно стереть с этого телефона. Вернуть их не получится.', 'Стереть и войти'))) { await api!.signOut(); return ''; }
    await deleteMyData();
  }
  ownerStore.set({ id: me.id });
  accountStore.set(me);
  pending = null;
  if (router.canDismiss()) router.dismissAll();
  router.replace('/');
  return '';
}

/* Ниже — действия экранов. Возвращают текст ошибки; пустая строка — всё хорошо или человек передумал. */
const NO_SERVER = errorText({ code: 'no_server' });
const toCode = (login: Login, purpose: Purpose) => { pending = { login, purpose }; router.push('/auth/code'); return ''; };

export async function signIn(login: Login, password: string): Promise<string> {
  if (!api) return NO_SERVER;
  const r = await api.signIn(login, password);
  if (!r.ok) return errorText(r.error);
  return r.next === 'in' ? enter() : toCode(login, 'signup');
}
export async function signUp(login: Login, password: string): Promise<string> {
  if (!api) return NO_SERVER;
  const r = await api.signUp(login, password);
  if (!r.ok) return errorText(r.error);
  return r.next === 'in' ? enter() : toCode(login, 'signup');
}
export async function recover(login: Login): Promise<string> {
  if (!api) return NO_SERVER;
  const r = await api.recover(login);
  return r.ok ? toCode(login, 'recovery') : errorText(r.error);
}
export async function resend(): Promise<string> {
  if (!api || !pending) return NO_SERVER;
  const r = await api.resend(pending.login, pending.purpose);
  return r.ok ? '' : errorText(r.error);
}
export async function verify(code: string): Promise<string> {
  if (!api || !pending) return NO_SERVER;
  const { login, purpose } = pending;
  const r = await api.verify(login, code, purpose);
  if (!r.ok) return errorText(r.error);
  if (purpose === 'signup') return enter();
  router.replace('/auth/password');
  return '';
}
export async function setPassword(password: string): Promise<string> {
  if (!api) return NO_SERVER;
  const r = await api.setPassword(password);
  if (!r.ok) return errorText(r.error);
  if (!accountStore.get().id) return enter();
  pending = null;
  Alert.alert('Пароль изменён', 'На других телефонах нужно войти заново.');
  router.dismissTo('/');
  return '';
}
export async function oauth(provider: Provider): Promise<string> {
  if (!api) return NO_SERVER;
  const r = await api.oauth(provider, Linking.createURL('/auth/callback', { scheme: 'sportmed' }), async (url, back) => {
    const res = await WebBrowser.openAuthSessionAsync(url, back);
    return res.type === 'success' ? res.url : null;
  });
  return r.ok ? enter() : errorText(r.error);
}
export async function signOut() {
  accountStore.set(EMPTY);
  await api?.signOut();
}
/** Удаляет аккаунт на сервере. С телефона записи стираем только после этого. */
export async function deleteAccount(): Promise<Result> {
  if (!api || !accountStore.get().id) return { ok: true };
  leaving = true;
  try { return await api.deleteAccount(); } finally { leaving = false; }
}
/** Что показать на экране входа. Нет сервера — все способы, чтобы экран можно было посмотреть. */
export async function loadMethods(): Promise<Methods | null> {
  if (!api) return { phone: true, email: true, google: true, apple: true, signup: true };
  try { return await api.methods(); } catch { return null; }
}
