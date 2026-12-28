/* Состояние входа: роль, команда, согласия, пройден ли онбординг. Хранится на телефоне.
 * Пока нет сервера, коды команд — демонстрационные (см. TEAM_CODES). */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { persisted } from './persisted';

export type Role = 'athlete' | 'coach' | 'doctor' | 'psychologist';
export type Session = {
  loaded: boolean;
  role: Role;
  teamCode: string;
  name: string;
  consents: { personal: boolean; health: boolean; adult: boolean; parent?: boolean };
  morningTime: string;
  onboarded: boolean;
};

/* Демо: K74Q2M — спортсмен, TRN001 — тренер, DOC001 — врач, PSY001 — психолог. Настоящие коды выдаст сервер. */
export const TEAM_CODES: Record<string, Role> = { K74Q2M: 'athlete', TRN001: 'coach', DOC001: 'doctor', PSY001: 'psychologist' };
export const DEMO_CODE: Record<Role, string> = { athlete: 'K74Q2M', coach: 'TRN001', doctor: 'DOC001', psychologist: 'PSY001' };
/** Имена по ролям на этом телефоне: при повторном входе вводить заново не нужно. */
export const namesStore = persisted<Partial<Record<Role, string>>>('names', {});
export const ROLE_TITLES: Record<Role, string> = { athlete: 'спортсмен', coach: 'тренер', doctor: 'врач команды', psychologist: 'психолог' };

const KEY = 'sportmed.session';
/* Согласия выключены, пока человек не включит их сам. */
const INITIAL: Session = { loaded: false, role: 'athlete', teamCode: '', name: '', consents: { personal: false, health: false, adult: false, parent: false }, morningTime: '08:00', onboarded: false };
let state: Session = INITIAL;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

AsyncStorage.getItem(KEY)
  .then((raw) => { state = { ...state, ...(raw ? JSON.parse(raw) : {}), loaded: true }; emit(); })
  .catch(() => { state = { ...state, loaded: true }; emit(); });

export function updateSession(patch: Partial<Session>) {
  state = { ...state, ...patch };
  const { loaded: _loaded, ...rest } = state;
  AsyncStorage.setItem(KEY, JSON.stringify(rest)).catch(() => undefined);
  emit();
}
export function resetSession() {
  updateSession({ onboarded: false, teamCode: '', role: 'athlete', name: '' });
}
/** Стирает вход и согласия из памяти; копию на телефоне удаляет deleteMyData. */
export function clearSession() {
  state = { ...INITIAL, loaded: true };
  emit();
}
/** Возраст подтверждён: есть 18 или согласен родитель. */
export const ageOk = (c: Session['consents']) => c.adult || !!c.parent;
export function useSession(): Session {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => state);
}
export const teamTitle = (s: Session) => (s.teamCode ? `Команда ${s.teamCode}` : 'Команда');
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
export const isStaff = (r: Role) => r !== 'athlete';
