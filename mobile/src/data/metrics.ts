/* Показатели для экранов C1 и C2. Последние значения — из настоящих замеров E500,
 * история за неделю — пример, пока нет сервера. */
import type { IconName } from '@/ui/icons';
import type { MetricKey } from '@/ui/tokens';

export type MetricId = 'pulse' | 'hrv' | 'sleep' | 'spo2' | 'temp' | 'steps';
export type MetricInfo = {
  id: MetricId; metric: MetricKey; icon: IconName; title: string; short: string; value: string; unit: string;
  chip: string; note: string; values: number[]; values30?: number[]; norm?: [number, number]; kind: 'line' | 'bars'; related: [MetricId, MetricId];
};

export const METRICS: Record<MetricId, MetricInfo> = {
  pulse: { id: 'pulse', metric: 'pulse', icon: 'heart', title: 'Пульс покоя', short: 'Пульс', value: '57', unit: 'уд/мин', chip: 'в норме', note: 'Полоса на графике — ваша личная норма', values: [58, 57, 59, 56, 55, 57, 57], norm: [55, 59], kind: 'line', related: ['hrv', 'sleep'] },
  hrv: { id: 'hrv', metric: 'hrv', icon: 'pulse', title: 'HRV по ЭКГ', short: 'HRV', value: '82', unit: 'мс', chip: 'норма через 4 замера', note: 'Личная норма появится через 4 замера', values: [76, 79, 74, 85, 88, 80, 82], kind: 'line', related: ['pulse', 'sleep'] },
  sleep: { id: 'sleep', metric: 'sleep', icon: 'moon', title: 'Сон', short: 'Сон', value: '7:20', unit: 'ч', chip: 'среднее 7 ч 05', note: 'Последняя ночь: 23:40 – 07:00', values: [6.8, 7.2, 6.5, 7.6, 8.1, 6.9, 7.33], kind: 'bars', related: ['pulse', 'temp'] },
  spo2: { id: 'spo2', metric: 'spo2', icon: 'drop', title: 'SpO2 ночью', short: 'SpO2', value: '97', unit: '%', chip: 'в норме', note: 'Минимум за ночь — по браслету, раз в 10 минут', values: [97, 96, 97, 98, 97, 96, 97], norm: [95, 99], kind: 'line', related: ['pulse', 'sleep'] },
  temp: { id: 'temp', metric: 'temp', icon: 'therm', title: 'Температура ночью', short: 'Температура', value: '+0,1', unit: '°C', chip: 'в норме', note: 'Отклонение от вашей нормы · полоса — норма', values: [0, 0.1, -0.1, 0.2, 0, 0.1, 0.1], norm: [-0.3, 0.3], kind: 'line', related: ['pulse', 'sleep'] },
  steps: { id: 'steps', metric: 'steps', icon: 'steps', title: 'Шаги', short: 'Шаги', value: '4 800', unit: '', chip: 'в среднем 6 500', note: 'Браслет считает шаги каждые 5 минут', values: [5200, 7400, 6100, 8800, 9900, 3100, 4800], kind: 'bars', related: ['pulse', 'sleep'] },
};
export const METRIC_ORDER: MetricId[] = ['pulse', 'hrv', 'sleep', 'spo2', 'temp', 'steps'];
export const relatedValue = (id: MetricId) => { const m = METRICS[id]; return `${m.value}${m.unit ? ' ' + m.unit : ''}`; };
