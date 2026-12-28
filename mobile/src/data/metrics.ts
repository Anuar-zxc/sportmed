/* Показатели для экранов C1 и C2. Свои данные — ответ сервера, поверх него — то, что ещё не отправлено с этого
 * телефона. METRICS — примеры, их видно только в режиме примеров и всегда с подписью. */
import { bandLog } from './bandLog';
import { journalStore } from './checkin';
import { spaced, useStepsByDay } from './steps';
import { dayKey, last7Days, lastDates, weekday, hours } from './dates';
import { useMine } from './link';
import { useDemo } from './settings';
import type { IconName } from '@/ui/icons';
import type { MetricKey } from '@/ui/tokens';

export type MetricId = 'pulse' | 'hrv' | 'sleep' | 'spo2' | 'temp' | 'steps';
export type MetricInfo = {
  id: MetricId; metric: MetricKey; icon: IconName; title: string; short: string; value: string; unit: string;
  chip: string; note: string; values: number[]; values30?: number[]; norm?: [number, number]; kind: 'line' | 'bars'; related: [MetricId, MetricId];
};

/** value == null — данных ещё нет. */
export type MetricView = Omit<MetricInfo, 'value'> & { value: string | null; days: string[] };

export const METRICS: Record<MetricId, MetricInfo> = {
  pulse: { id: 'pulse', metric: 'pulse', icon: 'heart', title: 'Пульс покоя', short: 'Пульс', value: '57', unit: 'уд/мин', chip: 'в норме', note: 'Полоса на графике — ваша личная норма', values: [58, 57, 59, 56, 55, 57, 57], norm: [55, 59], kind: 'line', related: ['hrv', 'sleep'] },
  hrv: { id: 'hrv', metric: 'hrv', icon: 'pulse', title: 'HRV по ЭКГ', short: 'HRV', value: '82', unit: 'мс', chip: 'норма через 4 замера', note: 'Личная норма появится через 4 замера', values: [76, 79, 74, 85, 88, 80, 82], kind: 'line', related: ['pulse', 'sleep'] },
  sleep: { id: 'sleep', metric: 'sleep', icon: 'moon', title: 'Сон', short: 'Сон', value: '7:20', unit: 'ч', chip: 'среднее 7 ч 05', note: 'Последняя ночь: 23:40 – 07:00', values: [6.8, 7.2, 6.5, 7.6, 8.1, 6.9, 7.33], kind: 'bars', related: ['pulse', 'temp'] },
  spo2: { id: 'spo2', metric: 'spo2', icon: 'drop', title: 'SpO2 ночью', short: 'SpO2', value: '97', unit: '%', chip: 'в норме', note: 'Минимум за ночь — по браслету, раз в 10 минут', values: [97, 96, 97, 98, 97, 96, 97], norm: [95, 99], kind: 'line', related: ['pulse', 'sleep'] },
  temp: { id: 'temp', metric: 'temp', icon: 'therm', title: 'Температура ночью', short: 'Температура', value: '+0,1', unit: '°C', chip: 'в норме', note: 'Отклонение от вашей нормы · полоса — норма', values: [0, 0.1, -0.1, 0.2, 0, 0.1, 0.1], norm: [-0.3, 0.3], kind: 'line', related: ['pulse', 'sleep'] },
  steps: { id: 'steps', metric: 'steps', icon: 'steps', title: 'Шаги', short: 'Шаги', value: '4 800', unit: '', chip: 'в среднем 6 500', note: 'Браслет считает шаги каждые 5 минут', values: [5200, 7400, 6100, 8800, 9900, 3100, 4800], kind: 'bars', related: ['pulse', 'sleep'] },
};
export const METRIC_ORDER: MetricId[] = ['pulse', 'hrv', 'sleep', 'spo2', 'temp', 'steps'];
export const withUnit = (m: MetricView) => (m.value == null ? '—' : `${m.value}${m.unit ? ' ' + m.unit : ''}`);

const NOTE: Record<MetricId, string> = {
  pulse: 'Самый спокойный пульс за день — без движения. Норма появится после 4 дней с браслетом',
  hrv: 'RMSSD из вашего ЭКГ. Снимайте утром, в одно и то же время',
  sleep: 'Сколько вы спали — по утреннему чек-ину',
  spo2: 'Среднее за ночь — браслет меряет раз в 10 минут',
  temp: 'Отклонение от вашей нормы по датчику на запястье. Появится после 3 ночей. Градусник это не заменяет',
  steps: 'Браслет или телефон — что насчитал больше',
};
const NORM_DAYS = 7;
const fmt = (id: MetricId, v: number) => (id === 'temp' ? (v > 0 ? '+' : '') + v.toFixed(1).replace('.', ',') : id === 'steps' ? spaced(v) : id === 'sleep' ? hours(v) : String(Math.round(v)));
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

/** Все показатели за 7 или 30 дней: за неделю — последнее значение, за месяц — среднее. */
export function useMetrics(range: 7 | 30 = 7): Record<MetricId, MetricView> {
  const demo = useDemo();
  const log = bandLog.use();
  const journal = journalStore.use();
  const steps = useStepsByDay();
  const mine = useMine();
  if (demo) return Object.fromEntries(METRIC_ORDER.map((id) => [id, { ...METRICS[id], days: last7Days() }])) as Record<MetricId, MetricView>;
  const series = (id: MetricId): [string, number][] => {
    const byDay: Record<string, number | null | undefined> = {};
    mine?.days.forEach((d) => { byDay[dayKey(d.date)] = id === 'pulse' ? d.rhr : id === 'hrv' ? d.band?.hrv : id === 'sleep' ? d.sleep : id === 'temp' ? d.temp : id === 'spo2' ? d.band?.day?.nightSpo2 : d.band?.day?.steps; });
    const put = (d: string, v?: number | null) => { if (v != null) byDay[d] = v; };
    if (id === 'hrv') [...log.ecg].reverse().forEach((e) => put(dayKey(new Date(e.t)), e.rmssd));
    else if (id === 'sleep') Object.entries(journal).forEach(([d, m]) => put(d, m.sleepHours));
    else if (id === 'steps') Object.entries(steps).forEach(([d, v]) => put(d, Math.max(v, byDay[d] ?? 0)));
    else if (id !== 'temp') Object.entries(log.days).forEach(([d, x]) => put(d, id === 'pulse' ? x.restingHr : x.nightSpo2));
    return Object.entries(byDay).filter((e): e is [string, number] => e[1] != null).sort(([a], [b]) => (a < b ? -1 : 1));
  };
  const from = lastDates(range)[0];
  return Object.fromEntries(METRIC_ORDER.map((id) => {
    const all = series(id), shown = all.filter(([d]) => d >= from), v = shown.map(([, x]) => x);
    const past = all.slice(0, -1).map(([, x]) => x);
    let norm: [number, number] | undefined;
    /* Пульс и температуру сравниваем так же, как сайт: +5 ударов и +0,5 °C к личной норме — уже сигнал. */
    const base = mine?.days.at(-1)?.rhrBase;
    if (id === 'pulse' && base != null) norm = [base - 5, base + 4.9];
    else if (id === 'temp') norm = all.length ? [-0.5, 0.49] : undefined;
    else if (id !== 'pulse' && all.length >= NORM_DAYS && id !== 'steps') { const m = mean(past), sd = Math.sqrt(mean(past.map((x) => (x - m) ** 2))) || 1; norm = [m - sd, m + sd]; }
    const now = v.length ? (range === 30 ? mean(v) : v[v.length - 1]) : null;
    const chip = now == null ? 'нет данных' : range === 30 ? 'в среднем за 30 дней' : norm ? (now < norm[0] ? 'ниже вашей нормы' : now > norm[1] ? 'выше вашей нормы' : 'в вашей норме')
      : id === 'steps' ? 'за последний день' : id === 'pulse' ? 'личной нормы ещё нет' : `до вашей нормы: ${all.length} из ${NORM_DAYS}`;
    const days = range === 7 ? shown.map(([d]) => weekday(d)) : shown.length ? [shown[0][0], shown[shown.length - 1][0]].map((d) => `${d.slice(8)}.${d.slice(5, 7)}`) : [];
    return [id, { ...METRICS[id], value: now == null ? null : fmt(id, now), chip, note: NOTE[id], values: v, values30: undefined, norm, days }];
  })) as Record<MetricId, MetricView>;
}
