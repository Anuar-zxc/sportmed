/* Что прислал браслет: итоги по дням и замеры. Браслет хранит 3 дня, поэтому копим у себя;
 * dirty — есть замеры, которых ещё нет на сервере (отправляет link.ts). */
import { useEffect } from 'react';
import { useBand } from '@/band';
import type { BandDay, EcgSummary, RawEcg } from '@/band/types';
import { flatEcg } from './ecg';
import { updateMorning } from './checkin';
import { persisted } from './persisted';

type Log = { days: Record<string, BandDay['summary']>; ecg: EcgSummary[]; spot: Spot[]; syncAt: number | null; dirty: boolean };
export type Spot = { kind: 'hr' | 'spo2'; value: number; t: number };
export const bandLog = persisted<Log>('band', { days: {}, ecg: [], spot: [], syncAt: null, dirty: false });

let changed: () => void = () => undefined;
/** Кого позвать, когда появились новые замеры. */
export const onBandData = (f: () => void) => { changed = f; };
const save = (p: Partial<Log>) => { bandLog.set({ ...bandLog.get(), ...p, dirty: true }); changed(); };

export const saveSpot = (s: Spot) => save({ spot: [s, ...bandLog.get().spot].slice(0, 200) });

export function saveEcg(r: RawEcg) {
  if (bandLog.get().ecg.some((x) => x.t === r.t)) return;
  save({ ecg: [flatEcg(r), ...bandLog.get().ecg].slice(0, 100) });
  updateMorning({ ecgAt: r.t });
}
/* Замеры прошлых версий сохранены как были: без этого у них не видно ни QT, ни предупреждения о ритме. */
bandLog.ready.then(() => { const log = bandLog.get(); if (log.ecg.some((x) => 'ecg' in x)) bandLog.set({ ...log, ecg: log.ecg.map(flatEcg) }); });

/** Живёт в корне приложения: складывает прочитанную историю браслета в журнал. */
export function useBandLogging() {
  const h = useBand().history;
  useEffect(() => {
    if (h?.status !== 'done' || !h.days?.length) return;
    save({ syncAt: Date.now(), days: { ...bandLog.get().days, ...Object.fromEntries(h.days.map((d) => [d.date, d.summary])) } });
  }, [h]);
}
