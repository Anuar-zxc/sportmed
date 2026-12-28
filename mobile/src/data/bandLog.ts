/* Что прислал браслет: итоги по дням и замеры ЭКГ. Браслет хранит 3 дня, поэтому копим у себя. */
import { useEffect } from 'react';
import { useBand } from '@/band';
import type { BandDay, EcgSummary } from '@/band/types';
import { updateMorning } from './checkin';
import { persisted } from './persisted';

type Log = { days: Record<string, BandDay['summary']>; ecg: EcgSummary[]; spot: Spot[]; syncAt: number | null };
export type Spot = { kind: 'hr' | 'spo2'; value: number; t: number };
export const bandLog = persisted<Log>('band', { days: {}, ecg: [], spot: [], syncAt: null });
export const saveSpot = (s: Spot) => bandLog.set({ ...bandLog.get(), spot: [s, ...bandLog.get().spot].slice(0, 200) });

export function saveEcg(r: EcgSummary) {
  const log = bandLog.get();
  if (log.ecg.some((x) => x.t === r.t)) return;
  bandLog.set({ ...log, ecg: [r, ...log.ecg].slice(0, 100) });
  updateMorning({ ecgAt: r.t });
}

/** Живёт в корне приложения: складывает прочитанную историю браслета в журнал. */
export function useBandLogging() {
  const h = useBand().history;
  useEffect(() => {
    if (h?.status !== 'done' || !h.days?.length) return;
    const log = bandLog.get();
    bandLog.set({ ...log, syncAt: Date.now(), days: { ...log.days, ...Object.fromEntries(h.days.map((d) => [d.date, d.summary])) } });
  }, [h]);
}
