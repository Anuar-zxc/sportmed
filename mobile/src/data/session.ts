/* Состояние входа: роль, команда, согласия, пройден ли онбординг. Хранится на телефоне.
 * Пока нет сервера, коды команд — демонстрационные (см. TEAM_CODES). */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type Role = 'athlete' | 'coach' | 'doctor';
export type Session = {
  loaded: boolean;
  role: Role;
  teamCode: string;
  consents: { personal: boolean; health: boolean; adult: boolean };
  morningTime: string;
  onboarded: boolean;
};

/* Демо: K74Q2M — спортсмен, TRN001 — тренер, DOC001 — врач. Настоящие коды выдаст сервер. */
export const TEAM_CODES: Record<string, Role> = { K74Q2M: 'athlete', TRN001: 'coach', DOC001: 'doctor' };
export const ROLE_TITLES: Record<Role, string> = { athlete: 'спортсмен', coach: 'тренер', doctor: 'врач команды' };

const KEY = 'sportmed.session';
let state: Session = { loaded: false, role: 'athlete', teamCode: '', consents: { personal: true, health: true, adult: false }, morningTime: '08:00', onboarded: false };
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
  updateSession({ onboarded: false, teamCode: '', role: 'athlete' });
}
export function useSession(): Session {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => state);
}
export const isStaff = (r: Role) => r !== 'athlete';
