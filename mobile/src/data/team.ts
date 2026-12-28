/* Команда для штаба. Сервера ещё нет, поэтому спортсмены — примеры. Первым в списке идёт
 * спортсмен с этого телефона, если на нём заполняли чек-ин: так можно проверить весь путь. */
import { bandLog } from './bandLog';
import { answerText, dayOf, isRed, journalStore, loadOf, PARTICIPATION, QUESTIONS, wellness, type Health } from './checkin';
import { dayKey, hhmm, hours, lastDates } from './dates';
import { namesStore, useSession, type Role } from './session';
import { weeklyScore, weeklyStore, weekKey, type Weekly } from './weekly';
import type { MetricKey } from '@/ui/tokens';
import type { IconName } from '@/ui/icons';

export type Ecg = { when: string; hr?: number; qt?: number; qrs?: number; rmssd?: number; sdnn?: number; flagged: boolean };
export type Athlete = {
  id: string; name: string; local?: boolean;
  /** Готовность (пример) или самочувствие по чек-ину (спортсмен с этого телефона). */
  score: number | null; synced: string;
  answers: Record<string, number>; sleepHours: number | null;
  health: Health | null; weekly: Weekly | null; ecg: Ecg | null;
  week: (number | null)[]; load: number[]; pulse?: { delta: number; days: number[] }; temp?: number;
};

const ans = (sleep: number, fatigue: number, soreness: number, stress: number, mood: number) => ({ sleep, fatigue, soreness, stress, mood });
const ill = (h: Partial<Health>): Health => ({ zones: [], pain: 0, symptoms: [], part: 'full', note: '', at: 0, ...h });
const week = (answers: number[], talk = false): Weekly => ({ answers, talk, at: 0 });
const base = { health: null, weekly: null, ecg: null };

const SAMPLE: Athlete[] = [
  { ...base, id: '1', name: 'Спортсмен 1', score: 48, synced: '07:44', answers: ans(2, 2, 2, 3, 3), sleepHours: 5.7, health: ill({ zones: ['Голень'], pain: 5, part: 'part', note: 'Болит при беге, второй день' }), week: [74, 72, 70, 66, 61, 55, 48], load: [540, 480, 600, 720, 0, 810, 640], pulse: { delta: 9, days: [57, 58, 57, 59, 61, 63, 66] }, weekly: week([4, 4, 3, 3, 4, 3]), ecg: { when: '4 дек., 07:55', hr: 73, qt: 372, qrs: 64, rmssd: 61, sdnn: 58, flagged: false } },
  { ...base, id: '2', name: 'Спортсмен 2', score: 61, synced: '07:40', answers: ans(3, 2, 4, 4, 3), sleepHours: 6.5, health: ill({ symptoms: ['Температура', 'Горло, кашель'], part: 'none' }), week: [80, 79, 81, 78, 77, 70, 61], load: [420, 0, 510, 480, 360, 300, 0], temp: 0.6 },
  { ...base, id: '3', name: 'Спортсмен 3', score: null, synced: '2 дня назад', answers: {}, sleepHours: null, week: [71, 73, 70, 74, 72, null, null], load: [450, 500, 0, 480, 520, 0, 0] },
  { ...base, id: '4', name: 'Спортсмен 4', score: 83, synced: '07:51', answers: ans(5, 4, 4, 5, 5), sleepHours: 8.2, week: [79, 80, 82, 81, 84, 82, 83], load: [480, 450, 0, 520, 510, 600, 0], weekly: week([5, 5, 5, 4, 5, 5]) },
  { ...base, id: '5', name: 'Спортсмен 5', score: 72, synced: '07:42', answers: ans(3, 3, 4, 2, 2), sleepHours: 6.1, week: [81, 80, 78, 76, 74, 73, 72], load: [500, 470, 0, 510, 490, 580, 0], weekly: week([2, 2, 2, 1, 3, 2], true) },
  { ...base, id: '6', name: 'Спортсмен 6', score: 76, synced: '07:30', answers: ans(4, 4, 3, 4, 4), sleepHours: 7.4, week: [75, 77, 74, 76, 78, 75, 76], load: [460, 480, 0, 500, 470, 560, 0], weekly: week([4, 5, 4, 4, 5, 4]) },
  { ...base, id: '7', name: 'Спортсмен 7', score: 74, synced: '07:15', answers: ans(4, 3, 4, 4, 4), sleepHours: 7.1, week: [73, 75, 74, 72, 74, 75, 74], load: [440, 460, 0, 490, 450, 540, 0], ecg: { when: 'сегодня, 07:15', hr: 68, qt: 388, qrs: 88, rmssd: 54, sdnn: 49, flagged: true } },
];

export function useTeam(): Athlete[] {
  const j = journalStore.use(), names = namesStore.use(), weekly = weeklyStore.use(), log = bandLog.use();
  const { consents } = useSession();
  const today = dayOf(j, dayKey()), e = log.ecg[0], w = weekly[weekKey()];
  if (!names.athlete || !consents.personal || !consents.health || (!Object.keys(j).length && !w)) return SAMPLE;
  const me: Athlete = {
    id: 'me', local: true, name: names.athlete, score: wellness(today), synced: today.checkinAt ? hhmm(today.checkinAt) : 'сегодня не было',
    answers: today.answers, sleepHours: today.sleepHours, health: today.health, weekly: w ?? null,
    week: lastDates(7).map((d) => wellness(j[d])), load: lastDates(7).map((d) => dayOf(j, d).trainings.reduce((a, t) => a + loadOf(t), 0)),
    ecg: e ? { when: `${dayKey(new Date(e.t)).split('-').reverse().slice(0, 2).join('.')}, ${hhmm(e.t)}`, hr: e.bpm ?? e.value, qt: e.qt, qrs: e.qrs, rmssd: e.rmssd, sdnn: e.sdnn, flagged: !!e.assessment?.rhythm?.length } : null,
  };
  return [me, ...SAMPLE];
}
export const useAthlete = (id: string) => { const t = useTeam(); return t.find((a) => a.id === id) ?? t[0]; };

/** Сигнал по спортсмену: 3 — срочно, 2 — внимание, 1 — к сведению. */
export type Flag = { level: 1 | 2 | 3; text: string; icon: IconName; metric?: MetricKey };
const partText = (h: Health) => PARTICIPATION.find(([k]) => k === h.part)![1].toLowerCase();

/* Кто что видит. Тренер — готовность, нагрузку и ограничения без подробностей. Врач — здоровье и ЭКГ.
 * Психолог — самочувствие, сон и недельный опрос. То же обещано спортсмену на экране «Кто видит». */
export function flagsFor(a: Athlete, role: Role): Flag[] {
  const f: Flag[] = [], h = a.health;
  if (role === 'coach') {
    if (h && h.part !== 'full') f.push({ level: h.part === 'none' ? 3 : 2, text: `Тренироваться: ${partText(h)}`, icon: 'warn' });
    if (a.score != null && a.score < 50) f.push({ level: 2, text: `${a.local ? 'Самочувствие' : 'Готовность'} ${a.score}`, icon: 'spark', metric: 'readiness' });
  }
  if (role === 'doctor') {
    if (h?.symptoms.length) f.push({ level: isRed(h) ? 3 : 2, text: h.symptoms.join(', '), icon: 'therm', metric: 'temp' });
    if (h?.zones.length) f.push({ level: h.pain >= 7 || h.part === 'none' ? 3 : 2, text: `Боль: ${h.zones.join(', ').toLowerCase()} · ${h.pain} из 10`, icon: 'hand', metric: 'pulse' });
    if (a.ecg?.flagged) f.push({ level: 2, text: 'ЭКГ: отметка ритма', icon: 'pulse', metric: 'ecg' });
    if (a.pulse && a.pulse.delta >= 5) f.push({ level: 2, text: `Пульс покоя +${a.pulse.delta}`, icon: 'heart', metric: 'pulse' });
    if (a.temp && a.temp >= 0.5) f.push({ level: 2, text: `Температура ночью +${String(a.temp).replace('.', ',')} °C`, icon: 'therm', metric: 'temp' });
  }
  if (role === 'psychologist') {
    const s = weeklyScore(a.weekly);
    if (a.weekly?.talk) f.push({ level: 3, text: 'Просит о разговоре', icon: 'brain', metric: 'hrv' });
    if (s != null && s < 45) f.push({ level: 2, text: `Трудная неделя · ${s} из 100`, icon: 'brain', metric: 'hrv' });
    for (const q of QUESTIONS) if ((q.key === 'stress' || q.key === 'mood') && a.answers[q.key] && a.answers[q.key] <= 2) f.push({ level: 2, text: `${q.key === 'mood' ? 'Настроение' : 'Стресс'}: ${answerText(q, a.answers[q.key]).toLowerCase()}`, icon: 'waves', metric: 'sleep' });
    if (a.sleepHours != null && a.sleepHours < 6.5) f.push({ level: 1, text: `Спит мало: ${hours(a.sleepHours)}`, icon: 'moon', metric: 'sleep' });
  }
  if (a.score == null) f.push({ level: 1, text: a.local ? 'Сегодня чек-ина не было' : 'Нет данных 2 дня', icon: 'sync' });
  return f.sort((x, y) => y.level - x.level);
}
export const levelOf = (f: Flag[]) => (f[0]?.level ?? 0);
