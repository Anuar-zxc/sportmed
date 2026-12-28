/* Шаги: с браслета, а если он не на руке — из шагомера телефона. За день берём большее из двух. */
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { Pedometer } from 'expo-sensors';
import { useBand } from '@/band';
import { bandLog } from './bandLog';
import { dayKey, lastDates } from './dates';
import { persisted } from './persisted';
import { settingsStore, updateSettings } from './settings';

export const GOALS = [6000, 8000, 10000, 12000];
export const phoneStore = persisted<{ days: Record<string, number> }>('phoneSteps', { days: {} });

/** iPhone помнит шаги за 7 дней. На Android историю отдаёт только Health Connect — там пока браслет. */
async function readPhone() {
  if (Platform.OS !== 'ios' || !settingsStore.get().phoneSteps) return;
  const days = { ...phoneStore.get().days };
  for (const key of lastDates(7)) {
    const [y, m, d] = key.split('-').map(Number);
    const start = new Date(y, m - 1, d), end = new Date(Math.min(Date.now(), new Date(y, m - 1, d + 1).getTime()));
    days[key] = (await Pedometer.getStepCountAsync(start, end)).steps;
  }
  phoneStore.set({ days });
}
/** Включает шагомер телефона. false — его нет или доступ запрещён. */
export async function enablePhoneSteps(): Promise<boolean> {
  if (Platform.OS !== 'ios' || !(await Pedometer.isAvailableAsync())) return false;
  if (!(await Pedometer.requestPermissionsAsync()).granted) return false;
  updateSettings({ phoneSteps: true });
  await readPhone();
  return true;
}
/** Живёт в корне: обновляет шаги телефона при открытии и раз в минуту. */
export function usePhoneSteps() {
  const on = settingsStore.use().phoneSteps;
  useEffect(() => {
    if (!on) return;
    const go = () => { if (AppState.currentState === 'active') readPhone().catch(() => undefined); };
    go();
    const t = setInterval(go, 60000), sub = AppState.addEventListener('change', go);
    return () => { clearInterval(t); sub.remove(); };
  }, [on]);
}

export type StepsToday = { value: number | null; source: 'браслет' | 'телефон' | null };
export function useStepsByDay(): Record<string, number> {
  const band = useBand(), log = bandLog.use(), phone = phoneStore.use().days;
  const out: Record<string, number> = {};
  Object.entries(log.days).forEach(([d, s]) => { if (s.steps) out[d] = s.steps; });
  Object.entries(phone).forEach(([d, v]) => { if (v) out[d] = Math.max(out[d] ?? 0, v); });
  if (band.status === 'connected' && band.steps) out[dayKey()] = Math.max(out[dayKey()] ?? 0, band.steps);
  return out;
}
export function useStepsToday(): StepsToday {
  const all = useStepsByDay(), band = useBand(), phone = phoneStore.use().days[dayKey()];
  const v = all[dayKey()];
  const known = band.status === 'connected' || phone != null || bandLog.use().days[dayKey()] != null;
  if (!known) return { value: null, source: null };
  return { value: v ?? 0, source: phone != null && phone >= (v ?? 0) && phone > 0 ? 'телефон' : 'браслет' };
}
export const spaced = (n: number) => String(Math.round(n)).replace(/(?=(\d{3})+$)(?!^)/g, ' ');
