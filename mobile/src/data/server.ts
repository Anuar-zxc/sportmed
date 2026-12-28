/* Связь приложения с сервером команды: вход по коду, согласия, чек-ин, браслет, данные экранов, решение на день.
 * Скопируйте файл в mobile/src/data/server.ts: пути к файлам сайта ниже рассчитаны на это место.
 * Описание — backend/APP.md. Тест app_client_works в tests/e2e_server.py выполняет этот файл с настоящим сервером. */
/* eslint-disable @typescript-eslint/no-require-imports */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// ---------- что присылает и принимает сервер ----------
export type Consents = { personal: boolean; health: boolean; adult: boolean };
export type Athlete = { id: string; name: string; pos: string; num: number | null };
export type AthleteMe = { role: 'athlete'; team: { id: string; name: string }; athlete: Athlete; consents: Consents };
export type StaffMe = {
  role: 'staff';
  user: { id: number; name: string };
  teams: { id: string; name: string; roles: ('doctor' | 'coach')[] }[];
};
export type Me = AthleteMe | StaffMe;

/** Ответы чек-ина. В шкалах 1–5 пятёрка — всегда хорошо: нет усталости, боли, стресса. */
export type Answers = {
  readiness: number; // 0–10, «Насколько вы готовы к нагрузке?» — на ней строятся готовность и прогноз
  sleep_quality?: number;
  fatigue?: number;
  soreness?: number;
  stress?: number;
  mood?: number;
  sleep_hours?: number; // 0–16
  note?: string; // до 300 знаков; видят врач и психолог
};
/** Вчерашняя тренировка: минуты 0–600 и тяжесть 0–10. День отдыха — { minutes: 0, rpe: 0 }. */
export type Training = { minutes: number; rpe: number };

export type Verdict = 'ok' | 'light' | 'rest' | 'doctor';
export type Decision = { status: Verdict; comment: string | null; by: string; byDoctor: boolean; ts: number };
export type Ecg = { hr: number; rmssd?: number; sdnn?: number; qt?: number; qrs?: number; assessment?: object };
export type BandRecord = {
  day?: Partial<Record<(typeof SUMMARY)[number] | 'readAt', number>>;
  ecg?: Ecg;
  hr?: number;
  spo2?: number;
  hrv?: number;
  ts?: number;
  steps?: number;
  battery?: number;
  device?: string;
};
export type DayRecord = Partial<Omit<Answers, 'stress' | 'mood' | 'note'>> & {
  srpe?: number; // нагрузка: минуты × тяжесть
  rpe?: number;
  sessions?: number;
  band?: BandRecord;
};
export type State = {
  rev: number;
  view: string;
  team: { id: string; name: string };
  athletes: Athlete[];
  records: Record<string, Record<string, DayRecord>>; // спортсмен → дата → запись
  clearances: Record<string, Record<string, Decision>>; // спортсмен → дата → решение
};

// ---------- запросы ----------
const API = `${process.env.EXPO_PUBLIC_API_URL}/api/v1/app`; // адрес — в mobile/.env

/** Отказ сервера: message можно показать человеку, code — проверять в программе. status 0 — нет связи. */
export class ServerError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 30_000);
  const headers: Record<string, string> = body ? { 'Content-Type': 'application/json' } : {};
  if (login) headers.Authorization = `Bearer ${login.key}`;
  let res: Response;
  let text: string;
  try {
    res = await fetch(API + path, { method, headers, body: body && JSON.stringify(body), signal: stop.signal });
    text = await res.text();
  } catch {
    throw new ServerError(0, 'offline', 'Нет связи с сервером');
  } finally {
    clearTimeout(timer);
  }
  if (res.ok) return (text ? JSON.parse(text) : null) as T;
  if (res.status === 401) await forget();
  let error = { code: `http_${res.status}`, message: 'Сервер временно недоступен. Попробуйте позже.' };
  try {
    error = JSON.parse(text).error ?? error;
  } catch {
    // ответил не сервер команды, а nginx перед ним
  }
  throw new ServerError(res.status, error.code, error.message);
}

// ---------- вход ----------
/* В браузере (npm run web) SecureStore нет. Приложение там открывает только разработчик: из браузера сервер
 * принимает запросы лишь с localhost. На телефоне ключ и ответы лежат в защищённом хранилище */
const store =
  Platform.OS !== 'web'
    ? SecureStore
    : {
        getItemAsync: async (k: string) => sessionStorage.getItem(k),
        setItemAsync: async (k: string, v: string) => sessionStorage.setItem(k, v),
        deleteItemAsync: async (k: string) => sessionStorage.removeItem(k),
      };
const LOGIN = 'sportmed.login';
type Login = { key: string; me: Me };
let login: Login | null = null;

async function keep(next: Login): Promise<Me> {
  login = next;
  await store.setItemAsync(LOGIN, JSON.stringify(next));
  return next.me;
}

/** Стереть ключ и ответы прежнего владельца телефона. */
async function forget(): Promise<void> {
  login = null;
  await Promise.all([LOGIN, ...lastDays().map(waiting)].map((k) => store.deleteItemAsync(k)));
}

/** Войти по коду. device — модель телефона: её видят врач и тренер, чтобы отключить потерянный. */
export async function signIn(code: string, device: string): Promise<Me> {
  const { key, ...me } = await call<Me & { key: string }>('POST', '/session', { code, device });
  await forget();
  return keep({ key, me: me as Me });
}

/** При запуске приложения. null — телефон не подключён: покажите экран с кодом. Без связи вернёт прошлый ответ. */
export async function restore(): Promise<Me | null> {
  const saved = await store.getItemAsync(LOGIN);
  login = saved ? JSON.parse(saved) : null;
  if (!login) return null;
  try {
    return await keep({ key: login.key, me: await call<Me>('GET', '/session') });
  } catch (e) {
    if (!(e instanceof ServerError)) throw e;
    return (login as Login | null)?.me ?? null; // 401 уже стёр login
  }
}

export async function signOut(): Promise<void> {
  await call('DELETE', '/session').catch(() => undefined); // без связи телефон отключат в кабинете
  await forget();
}

/** version — редакция текста, который видел человек. Вернёт то, что действует: за несовершеннолетнего health
 *  включает администратор, когда получит согласие родителя. */
export async function setConsents(given: Consents, version: string): Promise<Consents> {
  const consents = await call<Consents>('PUT', '/consents', { ...given, version });
  if (login?.me.role === 'athlete') await keep({ key: login.key, me: { ...login.me, consents } });
  return consents;
}

// ---------- чек-ин ----------
const waiting = (day: string) => `sportmed.checkin-${day}`;

/** Местная дата YYYY-MM-DD. toISOString() не подходит: ночью и утром он даёт вчерашний день. */
export function localDay(at: number = Date.now()): string {
  const d = new Date(at);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}
const lastDays = () => Array.from({ length: 7 }, (_, i) => localDay(Date.now() - i * 86_400_000));

/** Отправить чек-ин. false — связи нет: ответ сохранён в телефоне и уйдёт из sendWaiting(). */
export async function sendCheckin(answers: Answers, training?: Training): Promise<boolean> {
  const day = localDay();
  await store.setItemAsync(waiting(day), JSON.stringify({ day, sent: Date.now(), answers, training }));
  return sendWaiting();
}

/** Дослать чек-ины. Вызывайте при запуске и когда приложение снова открыли; повтор безопасен. */
export async function sendWaiting(): Promise<boolean> {
  for (const slot of lastDays().map(waiting)) {
    const saved = await store.getItemAsync(slot);
    if (!saved) continue;
    try {
      await call('POST', '/checkins', JSON.parse(saved));
    } catch (e) {
      if (!(e instanceof ServerError)) throw e;
      if (e.status === 0 || e.status >= 500) return false;
      if (e.status === 422) await store.deleteItemAsync(slot); // такой ответ сервер не примет никогда
      throw e;
    }
    // пока шёл запрос, спортсмен мог исправить ответ
    if ((await store.getItemAsync(slot)) === saved) await store.deleteItemAsync(slot);
  }
  return true;
}

// ---------- браслет ----------
const SUMMARY = [
  'steps', 'wornHours', 'restingHr', 'nightHr', 'nightSpo2', 'nightSpo2Min', 'nightHrvIndex', 'nightTemp',
] as const;
/** Что берём из Band.state(). У ЭКГ интервалы и оценка лежат внутри ecg: в band/types.ts это описано иначе. */
type BandState = {
  device: { firmware?: string } | null;
  battery: number | null;
  steps: number | null;
  results: { kind: 'hr' | 'spo2' | 'hrv' | 'ecg'; t: number; value: number; rmssd?: number; sdnn?: number; ecg?: Omit<Ecg, 'hr'> }[];
  history: { status: string; at: number; days: { date: string; summary: Record<string, number> }[] } | null;
};

/** Отправить всё, что накопил band.js: вызывайте с Band.state() после замера и после чтения истории. Повтор безопасен. */
export async function sendBand(state: object): Promise<void> {
  const { device, battery, steps, results, history } = state as BandState;
  const days: Record<string, BandRecord> = {};
  const name = `E500 ${device?.firmware ?? ''}`.trim();
  if (history?.status === 'done') {
    for (const { date, summary } of history.days) {
      if (!summary.steps && !summary.wornHours) continue; // браслет лежал
      const day = Object.fromEntries(SUMMARY.map((k) => [k, summary[k]]));
      days[date] = { device: name, day: { ...day, readAt: history.at } };
    }
  }
  // results: сначала новые. Идём с конца, чтобы поздний замер заменил ранний
  for (const r of [...results].reverse()) {
    const day = (days[localDay(r.t)] ??= { device: name });
    day.ts = r.t;
    if (r.kind === 'ecg') {
      day.ecg = { hr: r.value, rmssd: r.rmssd, sdnn: r.sdnn, qt: r.ecg?.qt, qrs: r.ecg?.qrs, assessment: r.ecg?.assessment };
      day.hrv = r.rmssd;
    } else day[r.kind] = r.value;
  }
  const today = days[localDay()];
  if (today) Object.assign(today, { battery, steps });
  if (Object.keys(days).length) await call('POST', '/band', { days });
}

// ---------- данные экранов ----------
/** Данные спортсмена, для сотрудника — команды teamId. prev — прошлый ответ: придёт только новое, а если нового
 *  нет, вернётся тот же объект. */
export async function loadState(prev?: State, teamId?: string): Promise<State> {
  const path = teamId ? `/teams/${teamId}/state` : '/state';
  const since = prev ? `?since=${prev.rev}&view=${encodeURIComponent(prev.view)}` : '';
  const fresh = await call<State | null>('GET', path + since);
  return fresh ? ASPServer.merge(prev ?? null, fresh) : (prev as State);
}

/** Решение на день, null — отменить. Его увидит спортсмен. */
export async function decide(teamId: string, athleteId: string, day: string, status: Verdict | null, comment = ''): Promise<void> {
  await call('PUT', `/teams/${teamId}/clearances/${athleteId}/${day}`, { status, comment });
}

// ---------- показатели ----------
/* Их считают те же файлы, что и на сайте, поэтому в приложении и в кабинете цифры одинаковые */
const site = globalThis as unknown as { window?: unknown; ASPData: SiteData; ASPServer: SiteServer };
site.window ??= site;
require('../../../models.js');
require('../../../model.js');
require('../../../data.js');
require('../../../asp-server.js');
const { ASPData, ASPServer } = site;

type SiteServer = { merge(prev: State | null, fresh: State): State };
type SiteData = {
  build(options: { today: Date; pilot: State }): { athletes: AthleteHistory[] };
  snapshot(athlete: AthleteHistory, daysAgo: number): Snapshot;
};
/** Прогноз готовности на завтра по шкале 0–10; pLow — вероятность, что она будет низкой, 0–1. */
export type Forecast = { value: number; lo: number; hi: number; pLow: number };
/** Не меньше 84 дней, последний — сегодня. null — в этот день не измеряли или личной нормы ещё нет. */
export type HistoryDay = {
  date: Date;
  readiness: number | null; // 0–100
  sleep: number | null; // часы
  rhr: number | null; // пульс покоя
  rhrBase: number | null; // и его личная норма
  temp: number | null; // отклонение ночной температуры от личной нормы, °C
  load: number | null; // нагрузка: минуты × тяжесть
  band: BandRecord | null;
};
export type AthleteHistory = { id: string; name: string; initials: string; posName: string; num: number | null; days: HistoryDay[] };
export type Snapshot = Omit<HistoryDay, 'rhrBase'> & {
  recovery: number | null; // 0–100
  status: 'attention' | 'recovery' | 'ready' | 'nocheckin' | 'nodata';
  signal: string | null; // главное предупреждение, готовая фраза
  flags: { k: string; t: string }[]; // причины, t — готовая фраза
  acwr: number | null; // нагрузка за неделю к привычной
  rr: number | null; // риск травмы: во сколько раз выше среднего
  fc: Forecast | null;
};

/** Показатели на сегодня и история. Считайте один раз на новый ответ сервера, а не на каждую отрисовку. */
export function numbers(state: State): (AthleteHistory & { now: Snapshot })[] {
  const { athletes } = ASPData.build({ today: new Date(), pilot: state });
  return athletes.map((a) => ({ ...a, now: ASPData.snapshot(a, 0) }));
}
