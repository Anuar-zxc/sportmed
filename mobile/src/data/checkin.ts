/* Журнал спортсмена: чек-ины, тренировки, жалобы и отметки об ЭКГ по дням. Хранится на телефоне,
 * на сервер уходит через link.ts. Стресс и настроение сервер обратно не отдаёт, поэтому свои ответы берём отсюда. */
import { dayKey, lastDates } from './dates';
import { persisted } from './persisted';

/** Вариант ответа: 5 — всегда «хорошо», 1 — «плохо». */
export type Option = [value: number, title: string];
export type Question = { key: string; short: string; title: string; options: Option[] };
const opt = (...t: [string, string, string, string, string]): Option[] => t.map((x, i) => [5 - i, x]);

/* Пять тем — те, что чаще всего используют в наблюдении за спортсменами: сон, усталость, мышечная
 * боль, стресс, настроение (McLean 2010; обзор Jeffries 2020). Формулировки ответов — наши. */
export const QUESTIONS: Question[] = [
  { key: 'sleep', short: 'Сон', title: 'Как вы спали?', options: opt('Отлично', 'Хорошо', 'Средне, с пробуждениями', 'Плохо, долго не спалось', 'Почти без сна') },
  { key: 'fatigue', short: 'Силы', title: 'Сколько сил сейчас?', options: opt('Много сил', 'Бодро', 'Как обычно', 'Усталость', 'Совсем нет сил') },
  { key: 'soreness', short: 'Мышцы', title: 'Как мышцы?', options: opt('Ничего не болит', 'Чуть чувствуются', 'Как обычно после тренировки', 'Заметно болят', 'Больно двигаться') },
  { key: 'stress', short: 'Спокойствие', title: 'Что со стрессом?', options: opt('Полное спокойствие', 'Спокойно', 'Как обычно', 'Напряжение', 'Сильный стресс') },
  { key: 'mood', short: 'Настроение', title: 'Какое настроение?', options: opt('Отличное', 'Хорошее', 'Ровное', 'Плохое', 'Очень плохое') },
];
/** Готовность, пять тем, вчерашняя тренировка, боль и болезнь. */
export const TOTAL_STEPS = QUESTIONS.length + 3;
export const answerText = (q: Question, v?: number) => q.options.find(([x]) => x === v)?.[1] ?? '—';

/* Боль и болезнь. Идея вопросов — из OSTRC-H2: что мешает и насколько вы можете тренироваться. */
export type Participation = 'full' | 'part' | 'none';
export const PARTICIPATION: [Participation, string][] = [['full', 'Могу полностью'], ['part', 'Могу частично'], ['none', 'Не могу']];
export const ZONES = ['Голова', 'Шея', 'Плечо', 'Локоть, кисть', 'Спина', 'Поясница', 'Пах, бедро', 'Колено', 'Голень', 'Стопа'];
export const SYMPTOMS = ['Температура', 'Горло, кашель', 'Насморк', 'Живот', 'Сильная слабость', 'Головокружение', 'Боль в груди', 'Перебои в сердце', 'Обморок'];
/** С этими симптомами тренироваться нельзя, пока не посмотрит врач. */
export const RED_FLAGS = ['Боль в груди', 'Перебои в сердце', 'Обморок'];
export type Health = { zones: string[]; pain: number; symptoms: string[]; part: Participation; note: string; at: number };
export const isRed = (h?: Health | null) => !!h?.symptoms.some((x) => RED_FLAGS.includes(x));

export const TRAINING_TYPES = ['Тренировка', 'Силовая', 'Матч, старт', 'Лёгкая'];
export type Training = { t: number; type: string; minutes: number; rpe: number };
/** Тяжесть 0–10 словами (шкала CR-10 в варианте Фостера, перевод наш). */
export const RPE_TEXT = ['Отдых', 'Очень легко', 'Легко', 'Умеренно', 'Чуть тяжело', 'Тяжело', 'Тяжело', 'Очень тяжело', 'Очень тяжело', 'Почти предел', 'Предел'];
export const loadOf = (t: Training) => t.minutes * t.rpe;

export type Morning = {
  readiness: number | null; // 0–10, «Насколько вы готовы к нагрузке?»
  answers: Record<string, number>; // 1–5, где 5 — всегда «хорошо»
  sleepHours: number | null;
  health: Health | null; // null — жалоб нет
  trainings: Training[];
  rested: boolean; // вчера был день отдыха
  noteSent: boolean; // жалоба ушла на сервер: чтобы её снять, нужно отправить новый текст
  checkinAt: number | null;
  ecgAt: number | null;
};
const EMPTY: Morning = { readiness: null, rested: false, noteSent: false, answers: {}, sleepHours: null, health: null, trainings: [], checkinAt: null, ecgAt: null };

export const journalStore = persisted<Record<string, Partial<Morning>>>('journal', {});
export const dayOf = (j: Record<string, Partial<Morning>>, key: string): Morning => ({ ...EMPTY, ...j[key] });

/** Сегодняшний день: вчерашние ответы не подставляем. */
export const getMorning = () => dayOf(journalStore.get(), dayKey());
export function useMorning() { return dayOf(journalStore.use(), dayKey()); }
const updateDay = (key: string, patch: Partial<Morning>) => journalStore.set({ ...journalStore.get(), [key]: { ...dayOf(journalStore.get(), key), ...patch } });
export const updateMorning = (patch: Partial<Morning>) => updateDay(dayKey(), patch);
export const addTraining = (t: Training, key = dayKey()) => updateDay(key, { trainings: [...dayOf(journalStore.get(), key).trainings, t] });
export const removeTraining = (key: string, t: number) => updateDay(key, { trainings: dayOf(journalStore.get(), key).trainings.filter((x) => x.t !== t) });

/** Самочувствие 0–100: среднее пяти ответов (1 → 0, 5 → 100). Это самооценка, а не готовность и не допуск. */
export function wellness(m?: Partial<Morning>): number | null {
  if (!m?.checkinAt) return null;
  const v = QUESTIONS.map((q) => m.answers?.[q.key]).filter((x): x is number => !!x);
  if (v.length < QUESTIONS.length) return null;
  return Math.round(((v.reduce((a, b) => a + b, 0) / v.length - 1) / 4) * 100);
}
export const wellnessNote = (v: number) => (v >= 70 ? 'Хорошее' : v >= 45 ? 'Среднее' : 'Ниже обычного');
/** Самочувствие за последние 7 дней; null — чек-ина не было. */
export function useWeek() { const j = journalStore.use(); return lastDates(7).map((d) => wellness(j[d])); }
/** Нагрузка по дням за неделю: минуты × тяжесть. */
export function useLoadWeek() { const j = journalStore.use(); return lastDates(7).map((d) => dayOf(j, d).trainings.reduce((a, t) => a + loadOf(t), 0)); }
/** Что сегодня просело сильнее всего (ответ 1–2). */
export function weakest(m: Morning): Question | null {
  const q = [...QUESTIONS].sort((a, b) => (m.answers[a.key] ?? 9) - (m.answers[b.key] ?? 9))[0];
  return (m.answers[q.key] ?? 9) <= 2 ? q : null;
}

/** Готовность 0–100 по сегодняшнему ответу — так же считает сервер. */
export const readinessOf = (m: Morning) => (m.checkinAt && m.readiness != null ? Math.min(99, Math.max(5, m.readiness * 10)) : null);
export const COMPLAINT = 'Жалоба: ';
/** Жалоба одной строкой: на сервере для неё есть комментарий до 300 знаков, его видят врач и психолог. */
export function healthNote(h: Health | null): string {
  if (!h) return '';
  const what = [h.zones.length ? `боль — ${h.zones.join(', ').toLowerCase()}, ${h.pain} из 10` : '', h.symptoms.length ? h.symptoms.join(', ').toLowerCase() : ''].filter(Boolean).join('; ');
  return `${COMPLAINT}${what}. ${PARTICIPATION.find(([k]) => k === h.part)![1]} тренироваться${h.note ? `. ${h.note}` : ''}`.slice(0, 300);
}
/** Комментарий начинается с жалобы, в которой есть опасный симптом. */
export const isRedNote = (note?: string | null) => !!note?.startsWith(COMPLAINT) && RED_FLAGS.some((x) => note.toLowerCase().includes(x.toLowerCase()));
/** Тренировка за день одной записью: минуты складываем, тяжесть — средняя по времени. */
export function dayTraining(list: Training[]): { minutes: number; rpe: number } | null {
  const minutes = list.reduce((a, t) => a + t.minutes, 0);
  return minutes ? { minutes: Math.min(600, minutes), rpe: Math.round((list.reduce((a, t) => a + loadOf(t), 0) / minutes) * 10) / 10 } : null;
}
/** Жалоба важнее расчёта: сайт считает готовность по шкалам и о боли из комментария не знает. */
export function complaint(h: Health | null): { chip: string; text: string } | null {
  if (!h) return null;
  if (isRed(h)) return { chip: 'не тренируйтесь', text: 'Сразу скажите врачу команды. Если плохо прямо сейчас — звоните 103' };
  return h.part === 'none' ? { chip: 'есть жалоба', text: 'Вы ответили, что не можете тренироваться. Решение — за врачом' } : { chip: 'есть жалоба', text: 'Жалобу увидит врач. Дождитесь его решения о нагрузке' };
}
