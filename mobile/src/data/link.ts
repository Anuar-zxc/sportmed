/* Связь экранов с сервером команды. Запросы, ключ и расчёты — в server.ts (файл из backend/app-client.ts,
 * его не правим: обновления приходят оттуда). Здесь — что и когда отправить и последний ответ для экранов. */
import { useEffect, useSyncExternalStore } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { Band } from '@/band';
import * as server from './server';
import { ServerError, type AthleteHistory, type Consents, type DayRecord, type Decision, type Me, type Snapshot, type State, type Verdict } from './server';
import { bandLog, onBandData } from './bandLog';
import { dayOf, dayTraining, getMorning, healthNote, journalStore, updateMorning } from './checkin';
import { dayKey, lastDates } from './dates';
import { deleteMyData } from './myData';
import { persisted } from './persisted';
import { clearSession, getSession, sessionReady, updateSession, type Role } from './session';

/** Спортсмен для экранов: история, показатели на сегодня, ответы сервера за сегодня и решение на день. */
export type Row = AthleteHistory & { now: Snapshot; today: DayRecord & { note?: string }; decision: Decision | null };
type Link = {
  ready: boolean; // вход прочитан и проверен
  me: Me | null;
  teamId: string;
  rows: Row[] | null; // null — ответа ещё не было
  at: number | null; // когда сервер ответил в последний раз
  offline: boolean;
  problem: string; // почему сервер не принимает данные, готовый текст
  waiting: boolean; // чек-ин ждёт связи
  notice: string; // почему попросили войти заново
};
let link: Link = { ready: false, me: null, teamId: '', rows: null, at: null, offline: false, problem: '', waiting: false, notice: '' };
let state: State | undefined, day = '';
const subs = new Set<() => void>();
const set = (p: Partial<Link>) => { link = { ...link, ...p }; subs.forEach((f) => f()); };
const get = () => link;
export const useLink = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, get, get);

/* Чьи записи лежат на телефоне: «a:…» — спортсмен, «u:…» — сотрудник. Чужому их не показываем. */
const owner = persisted<{ id: string; team: string; role: string }>('owner2', { id: '', team: '', role: '' });
const idOf = (me: Me) => (me.role === 'athlete' ? `a:${me.athlete.id}` : `u:${me.user.id}`);
/** Подключён ли телефон. Пока вход проверяется, верим прошлому разу — иначе без связи приложение не открыть. */
export function useConnected() { const l = useLink(), o = owner.use(); return l.ready ? !!l.me : !!o.id; }

// ---------- роль и команда ----------
export function rolesOf(me: Me | null, teamId: string): Role[] {
  if (!me) return [];
  return me.role === 'athlete' ? ['athlete'] : me.teams.find((t) => t.id === teamId)?.roles ?? [];
}
function adopt(me: Me) {
  const o = owner.get();
  const teamId = me.role === 'athlete' ? me.team.id : (me.teams.find((t) => t.id === o.team) ?? me.teams[0])?.id ?? '';
  const roles = rolesOf(me, teamId), s = getSession();
  const role: Role = roles.includes(o.role as Role) ? (o.role as Role) : roles.includes('doctor') ? 'doctor' : roles[0] ?? 'coach';
  const team = me.role === 'athlete' ? me.team.name : me.teams.find((t) => t.id === teamId)?.name ?? '';
  const name = me.role === 'athlete' ? me.athlete.name : me.user.name;
  owner.set({ id: idOf(me), team: teamId, role });
  if (teamId !== link.teamId) { state = undefined; set({ rows: null, at: null }); }
  if (s.role !== role || s.team !== team || s.name !== name) updateSession({ role, team, name });
  set({ me, teamId });
}
/** Врач и тренер в одном лице выбирает, каким видеть приложение. Права от этого не меняются. */
export function pickRole(role: Role) { owner.set({ ...owner.get(), role }); updateSession({ role }); }
export function pickTeam(id: string) { owner.set({ ...owner.get(), team: id }); if (link.me) adopt(link.me); sync(); }

// ---------- вход ----------
const booted = Promise.all([owner.ready, sessionReady, bandLog.ready, journalStore.ready]).then(async () => {
  /* Keychain переживает удаление приложения: поставили заново — входим заново. */
  if (!owner.get().id && Platform.OS !== 'web') await SecureStore.deleteItemAsync('sportmed.login');
  const me = await server.restore();
  if (me) adopt(me);
  else if (owner.get().id) lost();
}).catch(() => undefined).finally(() => { set({ ready: true }); sync(); });

/** Сервер больше не узнаёт телефон. Записи спортсмена остаются, пока не войдёт кто-то другой. */
function lost() {
  const was = getSession().onboarded;
  state = undefined;
  set({ me: null, rows: null, at: null, problem: '', waiting: false, notice: was ? 'Телефон отключили от команды или вошли с другого. Возьмите новый код.' : '' });
  updateSession({ onboarded: false });
}
/** Разбирает отказ. Возвращает текст для человека; пусто — просто нет связи. */
function explain(e: unknown): string {
  if (!(e instanceof ServerError)) return 'Не получилось. Попробуйте ещё раз';
  if (e.code === 'signed_out') { if (link.me) lost(); return e.message; }
  return e.message;
}
const isOffline = (e: unknown) => e instanceof ServerError && (e.status === 0 || e.status >= 500);

const ask = (title: string, text: string, ok: string) => new Promise<boolean>((res) => Alert.alert(title, text, [
  { text: 'Отмена', style: 'cancel', onPress: () => res(false) }, { text: ok, style: 'destructive', onPress: () => res(true) },
], { onDismiss: () => res(false) }));

/** Вход по коду. Возвращает текст ошибки; пусто — вошли, null — человек передумал. */
export async function connect(code: string): Promise<string | null> {
  await booted;
  try {
    const me = await server.signIn(code, (Device.modelName ?? 'Телефон').slice(0, 60));
    const was = owner.get().id;
    if (was && was !== idOf(me)) {
      if (!(await ask('На телефоне записи другого человека', 'Чтобы войти, их нужно стереть с этого телефона. То, что уже отправлено команде, останется у врача и тренера.', 'Стереть и войти'))) { await server.signOut(); return null; }
      await deleteMyData();
    }
    updateSession({ onboarded: false, since: was === idOf(me) && getSession().since ? getSession().since : Date.now() });
    state = undefined;
    set({ rows: null, at: null, notice: '', problem: '' });
    adopt(me);
    sync();
    return '';
  } catch (e) { return explain(e); }
}
/** Выйти. Записи остаются на телефоне, данные команды — нет: они были только в памяти. */
export async function disconnect() {
  await server.signOut();
  state = undefined;
  set({ me: null, rows: null, at: null, problem: '', waiting: false, notice: '' });
  updateSession({ onboarded: false });
}
/** Удалить: отзываем согласие, отключаем телефон и стираем всё с него. Данные на сервере удаляет команда. */
export async function erase(): Promise<string> {
  const me = link.me;
  if (me?.role === 'athlete') { try { await server.setConsents({ personal: false, health: false, adult: me.consents.adult }, CONSENT_VERSION); } catch (e) { return explain(e); } }
  await disconnect();
  await deleteMyData();
  clearSession();
  return '';
}

// ---------- согласия ----------
/** Утверждённого текста пока нет. С ним поменяется и номер — тогда можно подключать настоящих спортсменов. */
export const CONSENT_VERSION = 'draft';
const NONE: Consents = { personal: false, health: false, adult: false };
export const consentsOf = (me: Me | null) => (me?.role === 'athlete' ? me.consents : NONE);
export async function giveConsents(c: Consents): Promise<string> {
  try {
    const consents = await server.setConsents(c, CONSENT_VERSION);
    if (link.me?.role === 'athlete') set({ me: { ...link.me, consents }, problem: '' });
    sync();
    return '';
  } catch (e) { return explain(e); }
}
const allowed = () => { const c = consentsOf(link.me); return c.personal && c.health; };

// ---------- отправка ----------
/** Чек-ин за сегодня из журнала. Зовём и после правок: новый ответ заменит прежний. */
export async function submitCheckin(): Promise<void> {
  const m = getMorning();
  if (link.me?.role !== 'athlete' || !m.checkinAt || m.readiness == null) return;
  const a = m.answers, note = healthNote(m.health) || (m.noteSent ? 'Жалоб нет' : '');
  const training = m.rested ? { minutes: 0, rpe: 0 } : dayTraining(dayOf(journalStore.get(), lastDates(2)[0]).trainings);
  if (m.health) updateMorning({ noteSent: true });
  try {
    const sent = await server.sendCheckin({
      readiness: m.readiness, sleep_quality: a.sleep, fatigue: a.fatigue, soreness: a.soreness, stress: a.stress, mood: a.mood,
      sleep_hours: m.sleepHours ?? undefined, note: note || undefined,
    }, training ?? undefined);
    set({ waiting: !sent, offline: !sent, problem: '' });
  } catch (e) { set({ waiting: true, problem: explain(e) }); }
  sync();
}

const RECENT = 14;
/** Замеры из журнала в том виде, в каком их отдаёт band.js: журнал, в отличие от памяти, переживает перезапуск. */
async function sendMeasures() {
  const log = bandLog.get(), { since } = getSession();
  if (!log.dirty || !since) return;
  const from = Math.max(since, Date.now() - RECENT * 864e5), firstDay = dayKey(new Date(from - 2 * 864e5)); // у браслета с собой три дня
  const live = Band.state();
  const results = [
    ...log.ecg.filter((e) => e.t >= from).map(({ t, value, rmssd, sdnn, ...ecg }) => ({ kind: 'ecg', t, value, rmssd, sdnn, ecg })),
    ...log.spot.filter((s) => s.t >= from),
  ].sort((a, b) => b.t - a.t);
  const days = Object.entries(log.days).filter(([d]) => d >= firstDay).map(([date, summary]) => ({ date, summary }));
  await server.sendBand({ device: live.device, battery: live.battery, steps: live.steps, results, history: days.length ? { status: 'done', at: log.syncAt ?? Date.now(), days } : null });
  /* Пока шёл запрос, мог прийти новый замер — тогда отметку не снимаем. */
  const now = bandLog.get();
  if (now.ecg === log.ecg && now.spot === log.spot && now.days === log.days) bandLog.set({ ...now, dirty: false });
}

/** Решение на сегодня. Возвращает текст ошибки. */
export async function decideToday(athleteId: string, status: Verdict | null, comment: string): Promise<string> {
  try { await server.decide(link.teamId, athleteId, dayKey(), status, comment.trim().slice(0, 300)); await sync(); return ''; }
  catch (e) { const text = explain(e); sync(); return text; }
}

// ---------- обновление ----------
function count() {
  if (!state) return;
  day = dayKey();
  const { records, clearances } = state;
  set({ rows: server.numbers(state).map((a) => ({ ...a, today: records[a.id]?.[day] ?? {}, decision: clearances[a.id]?.[day] ?? null })) });
}
async function run() {
  if (!link.me) return;
  try {
    if (link.me.role === 'athlete' && allowed()) {
      try {
        set({ waiting: !(await server.sendWaiting()) });
        await sendMeasures();
        set({ problem: '' });
      } catch (e) { if (isOffline(e)) throw e; set({ problem: explain(e) }); if (!link.me) return; }
    }
    const rev = state?.rev; // новое сервер вливает в тот же объект — сравниваем номер, а не ссылку
    const next = await server.loadState(state, link.me.role === 'staff' ? link.teamId : undefined);
    const fresh = next.rev !== rev;
    state = next;
    if (fresh || day !== dayKey()) count();
    set({ at: Date.now(), offline: false });
  } catch (e) {
    if (isOffline(e)) { set({ offline: true }); if (state && day !== dayKey()) count(); return; }
    const text = explain(e);
    if (e instanceof ServerError && (e.code === 'no_team' || e.code === 'no_athlete')) { state = undefined; const me = await server.restore(); if (me) adopt(me); else lost(); }
    set({ problem: text });
  }
}
let running: Promise<void> | null = null, again = false;
/** Дослать своё и забрать новое. Одновременных обменов не бывает: просьба во время обмена повторит его. */
export function sync(): Promise<void> {
  if (running) { again = true; return running; }
  running = run().catch(() => undefined).finally(() => { running = null; if (again) { again = false; sync(); } });
  return running;
}
onBandData(() => { sync(); });

/** Живёт в корне: обмен при возврате в приложение и раз в минуту, пока оно открыто. */
export function useSync() {
  useEffect(() => {
    const go = () => { if (AppState.currentState === 'active') sync(); };
    const t = setInterval(go, 60000), sub = AppState.addEventListener('change', go);
    return () => { clearInterval(t); sub.remove(); };
  }, []);
}
/** Свои данные спортсмена с сервера. */
export function useMine(): Row | null { const { me, rows } = useLink(); return me?.role === 'athlete' ? rows?.[0] ?? null : null; }
