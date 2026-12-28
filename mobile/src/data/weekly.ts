/* Недельный опрос для психолога. Вопросы наши: это не тест и не диагноз, а повод поговорить.
 * Ответы видит только психолог. */
import { dayKey } from './dates';
import { persisted } from './persisted';
import type { Option } from './checkin';

export const WEEKLY_OPTIONS: Option[] = [[5, 'Совсем нет'], [4, 'Редко'], [3, 'Иногда'], [2, 'Часто'], [1, 'Почти всегда']];
export const WEEKLY = [
  { short: 'Тревога', title: 'Тревожились из-за тренировок или стартов?' },
  { short: 'Внимание', title: 'Было трудно сосредоточиться?' },
  { short: 'Радость от спорта', title: 'Спорт не приносил радости?' },
  { short: 'Давление', title: 'Давили результат или чужие ожидания?' },
  { short: 'Поддержка', title: 'Было не с кем поделиться?' },
  { short: 'Отдых', title: 'Не получалось отдохнуть от мыслей о спорте?' },
];
export type Weekly = { answers: number[]; talk: boolean; at: number };
export const weekKey = (d = new Date()) => dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)));

export const weeklyStore = persisted<Record<string, Weekly>>('weekly', {});
export function useWeekly(): Weekly | undefined { return weeklyStore.use()[weekKey()]; }
export const saveWeekly = (answers: number[], talk: boolean) => weeklyStore.set({ ...weeklyStore.get(), [weekKey()]: { answers, talk, at: Date.now() } });
/** Фон 0–100: 100 — трудностей не было. */
export const weeklyScore = (w?: Weekly | null) => (w?.answers.length ? Math.round(((w.answers.reduce((a, b) => a + b, 0) / w.answers.length - 1) / 4) * 100) : null);
