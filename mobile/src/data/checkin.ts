/* Утренний чек-ин: шесть вопросов. Ответы пока живут в памяти — отправку на сервер добавим с бэкендом. */
export type Question = { key: string; title: string; left: string; right: string };
export const QUESTIONS: Question[] = [
  { key: 'sleep', title: 'Как вы спали?', left: 'плохо', right: 'отлично' },
  { key: 'fatigue', title: 'Насколько вы устали?', left: 'сильная', right: 'нет' },
  { key: 'soreness', title: 'Есть мышечная боль?', left: 'сильная', right: 'нет' },
  { key: 'stress', title: 'Какой уровень стресса?', left: 'сильный', right: 'нет' },
  { key: 'mood', title: 'Какое настроение?', left: 'плохое', right: 'отличное' },
];
export const TOTAL_STEPS = QUESTIONS.length + 1; // шестой шаг — вчерашняя тренировка
export const answers: Record<string, number> = { sleep: 4, fatigue: 3, soreness: 2, stress: 4, mood: 4 };
export const training = { minutes: '90', load: '7' };
