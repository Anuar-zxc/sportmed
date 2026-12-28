/* Дневник: всё своё по дням — чек-ин, тренировки, жалобы, замеры, шаги. */
import { bandLog, type Spot } from './bandLog';
import { dayOf, journalStore, type Morning } from './checkin';
import { dayKey } from './dates';
import { useStepsByDay } from './steps';
import type { BandDay, EcgSummary } from '@/band/types';

export type DiaryDay = { key: string; m: Morning; band?: BandDay['summary']; ecg?: EcgSummary; hr?: Spot; spo2?: Spot; steps?: number };
const KEEP = 60;

export function useDiary(): DiaryDay[] {
  const j = journalStore.use(), log = bandLog.use(), steps = useStepsByDay();
  const on = (t: number) => dayKey(new Date(t));
  const keys = new Set([...Object.keys(j), ...Object.keys(log.days), ...Object.keys(steps), ...log.ecg.map((e) => on(e.t)), ...log.spot.map((s) => on(s.t))]);
  return [...keys].sort().reverse().map((key) => ({
    key, m: dayOf(j, key), band: log.days[key], steps: steps[key],
    ecg: log.ecg.find((e) => on(e.t) === key), hr: log.spot.find((s) => s.kind === 'hr' && on(s.t) === key), spo2: log.spot.find((s) => s.kind === 'spo2' && on(s.t) === key),
  })).filter((d) => d.m.checkinAt || d.m.health || d.m.trainings.length || d.ecg || d.hr || d.spo2 || d.steps || d.band?.restingHr).slice(0, KEEP);
}
