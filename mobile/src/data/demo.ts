/* Данные для показа экранов, пока нет сервера. Значения по браслету — из настоящих замеров
 * E500 (04–05.12.2026): ЭКГ — пульс 73, QT 372, QRS 64, SDNN 73, RMSSD 82; пульс покоя 57;
 * SpO2 96–97 %; заряд 75 %. Имена и команда — заглушки, как в макете. */
export const demo = {
  today: 'Пн, 7 декабря',
  readiness: 78,
  readinessNote: 'Можно тренироваться',
  plan: 'Тренировка по плану',
  battery: 75,
  sync: '07:42',
  sleep: '7:20', sleepLong: '7 ч 20 мин',
  restingHr: 57,
  hrv: 82,
  spo2: 97,
  tempDelta: '+0,1',
  steps: '4 800',
  ecg: { time: '07:15', bpm: 73, rmssd: 82, sdnn: 73, qt: 372, qrs: 64 },
  athlete: { name: '[Имя Фамилия]', initials: 'ИФ', team: '[Название команды]', role: 'Спортсмен' },
  week: [6, 7, 5, 8, 9, 7, 9.5],
  days: ['Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс', 'Пн'],
};
export type Demo = typeof demo;
