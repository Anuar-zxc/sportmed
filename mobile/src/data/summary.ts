/* Сводка для штаба текстом. Пока нет сервера, спортсмен сам отправляет её в личный чат.
 * Каждому — только то, что ему положено видеть (как в flagsFor и на экране «Кто видит данные»). */
import { bandLog } from './bandLog';
import { PARTICIPATION, QUESTIONS, answerText, dayOf, journalStore, loadOf, wellness, wellnessNote } from './checkin';
import { dayKey, dayTitle, hhmm, hours, lastDates, todayLabel } from './dates';
import type { Role } from './session';
import { WEEKLY, WEEKLY_OPTIONS, weeklyStore, weekKey } from './weekly';

export type Staff = Exclude<Role, 'athlete'>;
export const STAFF_TO: Record<Staff, string> = { coach: 'Тренеру', doctor: 'Врачу', psychologist: 'Психологу' };

export function useSummary(to: Staff, name: string): string {
  const j = journalStore.use(), log = bandLog.use(), week = weeklyStore.use()[weekKey()];
  const today = dayKey(), m = dayOf(j, today), h = m.health, well = wellness(m);
  const answers = (keys: string[]) => QUESTIONS.filter((q) => keys.includes(q.key) && m.answers[q.key]).map((q) => `${q.short}: ${answerText(q, m.answers[q.key]).toLowerCase()}`);
  const sleep = m.sleepHours == null ? [] : [`Время сна: ${hours(m.sleepHours)}`];
  const out: string[] = [];
  if (!m.checkinAt) out.push('Чек-ин сегодня не заполнен');
  if (to === 'coach') {
    const sum = (ts: typeof m.trainings) => ts.reduce((a, t) => a + loadOf(t), 0);
    const load7 = lastDates(7).reduce((a, d) => a + sum(dayOf(j, d).trainings), 0);
    if (well != null) out.push(`Самочувствие: ${well} из 100 — ${wellnessNote(well).toLowerCase()}`);
    if (h) out.push(`Тренироваться: ${PARTICIPATION.find(([k]) => k === h.part)![1].toLowerCase()}`); else if (m.checkinAt) out.push('Тренироваться: ограничений не отметил(а)');
    m.trainings.forEach((t) => out.push(`${t.type}: ${t.minutes} мин, тяжесть ${t.rpe} из 10`));
    if (load7) out.push(`Нагрузка за 7 дней: ${load7}`);
  }
  if (to === 'doctor') {
    if (h) {
      if (h.zones.length) out.push(`Боль: ${h.zones.join(', ').toLowerCase()}, ${h.pain} из 10`);
      if (h.symptoms.length) out.push(`Симптомы: ${h.symptoms.join(', ').toLowerCase()}`);
      out.push(`Тренироваться: ${PARTICIPATION.find(([k]) => k === h.part)![1].toLowerCase()}`);
      if (h.note) out.push(`Своими словами: ${h.note}`);
    } else if (m.checkinAt) out.push('Жалоб нет');
    out.push(...sleep, ...answers(['sleep', 'fatigue', 'soreness']));
    const rest = Object.entries(log.days).filter(([, d]) => d.restingHr).sort(([a], [b]) => (a < b ? 1 : -1))[0];
    if (rest) out.push(`Пульс покоя: ${rest[1].restingHr} (${dayTitle(rest[0]).toLowerCase()})`);
    const on = (t: number) => dayKey(new Date(t)) === today;
    const hr = log.spot.find((s) => s.kind === 'hr' && on(s.t)), ox = log.spot.find((s) => s.kind === 'spo2' && on(s.t)), e = log.ecg.find((x) => on(x.t));
    if (hr) out.push(`Пульс в ${hhmm(hr.t)}: ${hr.value}`);
    if (ox) out.push(`SpO2 в ${hhmm(ox.t)}: ${ox.value} %`);
    if (e) out.push(`ЭКГ в ${hhmm(e.t)}: ${[e.bpm && `пульс ${e.bpm}`, e.rmssd && `RMSSD ${e.rmssd} мс`, e.qt && `QT ${e.qt} мс`].filter(Boolean).join(', ')}`);
  }
  if (to === 'psychologist') {
    if (week?.talk) out.push('Хочу поговорить');
    out.push(...answers(['mood', 'stress', 'fatigue', 'sleep']), ...sleep);
    if (week) { out.push('', 'За неделю:'); WEEKLY.forEach((q, i) => out.push(`${q.title} ${WEEKLY_OPTIONS.find(([v]) => v === week.answers[i])?.[1].toLowerCase() ?? '—'}`)); }
  }
  const end = to === 'psychologist' ? 'Это ответы на опрос, не диагноз.' : to === 'doctor' ? 'По ответам спортсмена и браслету. Не диагноз.' : 'По ответам спортсмена. Решение за тренером и врачом.';
  return [`SportMed · ${name || 'спортсмен'}`, todayLabel(), '', ...out, '', end].join('\n');
}
