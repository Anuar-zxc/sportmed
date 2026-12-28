/* Решения штаба. Тренер решает на день. Допуск врача действует, пока врач его не изменит,
 * и он главнее: без допуска тренер не может поставить «Допущен». Хранится на этом телефоне. */
import { dayKey } from './dates';
import { persisted } from './persisted';

export type CoachKey = 'ok' | 'light' | 'rest' | 'doctor';
export type DoctorKey = 'clear' | 'limit' | 'stop';
export const COACH_OPTIONS: { key: CoachKey; title: string; sub: string }[] = [
  { key: 'ok', title: 'Допущен', sub: 'По плану' },
  { key: 'light', title: 'Снизить нагрузку', sub: 'Без прыжков и спринтов' },
  { key: 'rest', title: 'Отдых', sub: 'Без тренировки' },
  { key: 'doctor', title: 'К врачу', sub: 'Показать врачу до тренировки' },
];
export const DOCTOR_OPTIONS: { key: DoctorKey; title: string; sub: string }[] = [
  { key: 'clear', title: 'Допуск без ограничений', sub: 'Тренировки в полном объёме' },
  { key: 'limit', title: 'Допуск с ограничением', sub: 'Напишите тренеру, чего избегать' },
  { key: 'stop', title: 'Не допущен', sub: 'До следующего осмотра' },
];
export type Verdict<K> = { key: K; comment: string; at: number };
type Pair = { coach?: Verdict<CoachKey>; doctor?: Verdict<DoctorKey> };

export const verdicts = persisted<Record<string, Pair>>('verdicts', {});
/* Вчерашнее решение тренера уже не действует. Врач запретил — «Допущен» и «Снизить нагрузку» тоже. */
function live(p?: Pair): Pair {
  const c = p?.coach, today = c && dayKey(new Date(c.at)) === dayKey();
  const banned = p?.doctor?.key === 'stop' && (c?.key === 'ok' || c?.key === 'light');
  return { doctor: p?.doctor, coach: today && !banned ? c : undefined };
}
export const getVerdicts = (id: string) => live(verdicts.get()[id]);
export function useVerdicts(id: string) { return live(verdicts.use()[id]); }
export function saveVerdict(id: string, by: 'coach' | 'doctor', key: CoachKey | DoctorKey, comment: string) {
  verdicts.set({ ...verdicts.get(), [id]: { ...verdicts.get()[id], [by]: { key, comment: comment.trim(), at: Date.now() } } });
}
export const coachTitle = (v?: Verdict<CoachKey>) => COACH_OPTIONS.find((o) => o.key === v?.key)?.title;
export const doctorTitle = (v?: Verdict<DoctorKey>) => DOCTOR_OPTIONS.find((o) => o.key === v?.key)?.title;

/* Личные заметки врача и психолога: каждый видит только свои. */
export const notesStore = persisted<Record<string, { text: string; at: number }>>('notes', {});
export const saveNote = (role: string, id: string, text: string) => notesStore.set({ ...notesStore.get(), [`${role}:${id}`]: { text: text.trim(), at: Date.now() } });
/** Психолог отметил, что связался со спортсменом. */
export const contactsStore = persisted<Record<string, number>>('contacts', {});
