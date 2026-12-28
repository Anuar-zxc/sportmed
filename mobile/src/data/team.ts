/* Команда для врача и тренера. Показатели и сигналы считают те же файлы, что и на сайте (server.ts → numbers),
 * поэтому в приложении и в кабинете они одинаковые. Лишнего для роли сервер не присылает. */
import { useLink, type Row } from './link';
import { COMPLAINT, isRedNote } from './checkin';
import { rhythmText } from './ecg';
import type { Role } from './session';
import type { MetricKey } from '@/ui/tokens';
import type { IconName } from '@/ui/icons';
import type { BandRecord } from './server';

export type Flag = { level: 1 | 2 | 3; text: string; icon: IconName; metric?: MetricKey };
const LOOK: Record<string, [IconName, MetricKey | undefined]> = {
  load: ['spark', 'steps'], hi: ['spark', 'steps'], sleep: ['moon', 'sleep'], self: ['hand', 'readiness'], sore: ['hand', 'pulse'],
  rhr: ['heart', 'pulse'], temp: ['therm', 'temp'], model: ['warn', undefined],
};
/** Последняя ЭКГ за n дней. */
export function lastEcg(a: Row, n = 84): { ecg: NonNullable<BandRecord['ecg']>; ts: number | null; date: Date; ago: number } | null {
  for (let i = a.days.length - 1; i >= Math.max(0, a.days.length - n); i--) {
    const b = a.days[i].band;
    if (b?.ecg) return { ecg: b.ecg, ts: b.ts ?? null, date: a.days[i].date, ago: a.days.length - 1 - i };
  }
  return null;
}
type Assessment = { rhythm?: { level: number }[] };
export const rhythmOf = (e?: { assessment?: object } | null) => rhythmText(e?.assessment as Assessment | undefined);

/** Сигналы по спортсмену: 3 — срочно, 2 — внимание, 1 — к сведению. */
export function flagsFor(a: Row, role: Role): Flag[] {
  const f: Flag[] = [], { now, today } = a, hot = now.status === 'attention' ? 2 : now.status === 'recovery' ? 2 : 1;
  if (role === 'doctor') {
    if (isRedNote(today.note)) f.push({ level: 3, text: today.note!.slice(COMPLAINT.length), icon: 'warn' });
    else if (today.note?.startsWith(COMPLAINT)) f.push({ level: 2, text: today.note.slice(COMPLAINT.length), icon: 'hand', metric: 'pulse' });
    const r = rhythmOf(lastEcg(a, 2)?.ecg);
    if (r) f.push({ level: 2, text: `ЭКГ: отметка ритма, ${r}`, icon: 'pulse', metric: 'ecg' });
  }
  if (now.signal) f.push({ level: now.status === 'attention' ? 3 : 2, text: now.signal, icon: 'warn' });
  now.flags.forEach(({ k, t }) => { const [icon, metric] = LOOK[k] ?? ['warn', undefined]; f.push({ level: hot, text: t, icon, metric }); });
  if (now.status === 'nocheckin') f.push({ level: 1, text: 'Сегодня чек-ина не было', icon: 'clip' });
  if (now.status === 'nodata') f.push({ level: 1, text: 'Нет данных за неделю', icon: 'sync' });
  return f.sort((x, y) => y.level - x.level);
}
/** Нужно ли внимание: решает общий статус с сайта, врачу — ещё жалобы и ритм. */
export const isHot = (a: Row, f: Flag[]) => a.now.status === 'attention' || a.now.status === 'recovery' || (f[0]?.level ?? 0) >= 2;
export const noData = (a: Row) => a.now.status === 'nodata' || a.now.status === 'nocheckin';
export const STATUS: Record<Row['now']['status'], string> = { attention: 'требует внимания', recovery: 'нужно восстановление', ready: 'готов', nocheckin: 'нет чек-ина', nodata: 'нет данных' };

export function useTeam(): Row[] | null { const { me, rows } = useLink(); return me?.role === 'staff' ? rows : null; }
export const useAthlete = (id: string) => useTeam()?.find((a) => a.id === id) ?? null;
