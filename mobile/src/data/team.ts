/* Команда для экранов штаба (D1–D5). Пока нет сервера — пример из макета:
 * 18 спортсменов, двое требуют внимания, у одного нет данных. ЭКГ — настоящий замер E500. */
import type { IconName } from '@/ui/icons';
import type { MetricKey } from '@/ui/tokens';

export type Athlete = {
  id: string; code: string; name: string; readiness: number | null; synced: string;
  flag?: { text: string; metric?: MetricKey };
};

export const TEAM = { name: '[Название команды]', total: 18, ready: 15, attention: 2, noData: 1 };

export const ATHLETES: Athlete[] = [
  { id: '1', code: 'С1', name: '[Спортсмен 1]', readiness: 48, synced: '07:44', flag: { text: 'пульс +9', metric: 'pulse' } },
  { id: '2', code: 'С2', name: '[Спортсмен 2]', readiness: 61, synced: '07:40', flag: { text: 'температура +0,6', metric: 'temp' } },
  { id: '3', code: 'С3', name: '[Спортсмен 3]', readiness: null, synced: '5 дек.', flag: { text: 'нет данных 2 дня' } },
  { id: '4', code: 'С4', name: '[Спортсмен 4]', readiness: 83, synced: '07:51' },
  { id: '5', code: 'С5', name: '[Спортсмен 5]', readiness: 78, synced: '07:42' },
  { id: '6', code: 'С6', name: '[Спортсмен 6]', readiness: 76, synced: '07:30' },
  { id: '7', code: 'С7', name: '[Спортсмен 7]', readiness: 72, synced: '07:12' },
];

/** Сводка по спортсмену 1 — как в D2/D3. */
export const ATHLETE_DETAIL = {
  readiness: 48, note: 'Ниже обычного',
  why: [
    { metric: 'pulse' as MetricKey, icon: 'heart' as IconName, value: '+9', label: 'пульс покоя' },
    { metric: 'hrv' as MetricKey, icon: 'pulse' as IconName, value: '61 мс', label: 'HRV ночью' },
    { metric: 'sleep' as MetricKey, icon: 'clip' as IconName, value: 'голень', label: 'чек-ин' },
  ],
  risk: 'Повышенный',
  night: [['Пульс покоя', '66 уд/мин'], ['HRV', '61 мс'], ['Сон', '5:40 ч'], ['SpO2', '96 %'], ['Температура', '+0,2 °C'], ['Шаги вчера', '4 800']] as [string, string][],
  ecg: { when: '4 дек., 07:55', hr: 73, qt: 372, qrs: 64, rmssd: 82, sdnn: 73, assessment: 'Ритм: отметка производителя, лёгкая (код 13). Риск миокардита по оценке браслета: 15. Нужна консультация врача.' },
  pulse7: [57, 58, 57, 59, 61, 63, 66],
};

export type Notice = { who: string; text: string; time: string; icon: IconName; metric?: MetricKey; group: 'today' | 'earlier'; kind: 'flag' | 'nodata' | 'doctor' };
export const NOTICES: Notice[] = [
  { who: '[Спортсмен 1]', text: 'Пульс покоя +9', time: '07:44', icon: 'heart', metric: 'pulse', group: 'today', kind: 'flag' },
  { who: '[Спортсмен 2]', text: 'Температура +0,6 °C', time: '07:40', icon: 'therm', metric: 'temp', group: 'today', kind: 'flag' },
  { who: '[Спортсмен 8]', text: 'ЭКГ: отметка ритма · врачу', time: '07:15', icon: 'lock', metric: 'ecg', group: 'today', kind: 'doctor' },
  { who: '[Спортсмен 4]', text: 'Риск травмы — повышенный', time: 'вчера', icon: 'warn', group: 'earlier', kind: 'flag' },
  { who: '[Спортсмен 3]', text: 'Нет данных 2 дня', time: 'вчера', icon: 'sync', group: 'earlier', kind: 'nodata' },
];

export type Decision = 'ok' | 'light' | 'rest' | 'doctor';
export const DECISIONS: { key: Decision; title: string; sub: string }[] = [
  { key: 'ok', title: 'Допущен', sub: 'По плану' },
  { key: 'light', title: 'Снизить нагрузку', sub: 'Без прыжков и спринтов' },
  { key: 'rest', title: 'Отдых', sub: 'Без тренировки' },
  { key: 'doctor', title: 'К врачу', sub: 'Врач получит карточку' },
];
