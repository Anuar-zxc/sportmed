/* Состояние входа на этом телефоне: роль, имя, команда, пройдено ли знакомство. Кто вошёл, решает сервер
 * (link.ts); здесь — копия, чтобы приложение открывалось без связи. Ключ и согласия — не здесь. */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/* Психолога сервер в приложение не пускает: он работает в кабинете на сайте. */
export type Role = 'athlete' | 'coach' | 'doctor';
export type Session = {
  loaded: boolean;
  role: Role;
  team: string;
  name: string;
  /** Когда подключили телефон: замеры, сделанные раньше, на сервер не отправляем. */
  since: number;
  onboarded: boolean;
};
export const ROLE_TITLES: Record<Role, string> = { athlete: 'спортсмен', coach: 'тренер', doctor: 'врач команды' };

const KEY = 'sportmed.session';
const INITIAL: Session = { loaded: false, role: 'athlete', team: '', name: '', since: 0, onboarded: false };
let state: Session = INITIAL;
let done: () => void;
/** Прочитано с телефона. */
export const sessionReady = new Promise<void>((r) => { done = r; });
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

AsyncStorage.getItem(KEY)
  .then((raw) => {
    const old = raw ? (JSON.parse(raw) as Partial<Session>) : {};
    state = { ...state, role: old.role && old.role in ROLE_TITLES ? old.role : 'athlete', team: old.team ?? '', name: old.name ?? '', since: old.since ?? 0, onboarded: !!old.onboarded, loaded: true };
  })
  .catch(() => { state = { ...state, loaded: true }; })
  .finally(() => { emit(); done(); });

export const getSession = () => state;
export function updateSession(patch: Partial<Session>) {
  state = { ...state, ...patch };
  const { loaded: _loaded, ...rest } = state;
  AsyncStorage.setItem(KEY, JSON.stringify(rest)).catch(() => undefined);
  emit();
}
/** Стирает вход из памяти; копию на телефоне удаляет deleteMyData. */
export function clearSession() {
  state = { ...INITIAL, loaded: true };
  emit();
}
export function useSession(): Session {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => state);
}
export const teamTitle = (s: Session) => s.team || 'Команда';
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
export const isStaff = (r: Role) => r !== 'athlete';
/** Состав ведут как «Фамилия Имя» — здороваемся по имени. */
export const firstName = (name: string) => { const [a, b] = name.trim().split(/\s+/); return b ?? a ?? ''; };
