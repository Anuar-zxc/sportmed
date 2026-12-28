/* Даты для экранов: «Пн, 28 декабря», ключ дня и подписи последних семи дней. */
const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/** «2026-12-28» → «Пн». */
export const weekday = (key: string) => { const [y, m, d] = key.split('-').map(Number); return WD[new Date(y, m - 1, d).getDay()]; };
/** Ключ дня → «Сегодня», «Вчера» или «Пт, 25 декабря». */
export function dayTitle(key: string) {
  const [y, m, d] = key.split('-').map(Number), [was, now] = lastDates(2);
  return key === now ? 'Сегодня' : key === was ? 'Вчера' : todayLabel(new Date(y, m - 1, d));
}
export const hoursSince = (t: number) => (Date.now() - t) / 3600000;
export const todayLabel = (d = new Date()) => `${WD[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
/** День по часам телефона: «2026-12-28». */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Подписи под графиком за неделю; последний столбец — сегодня. */
export const last7Days = (d = new Date()) => Array.from({ length: 7 }, (_, i) => WD[(d.getDay() + 1 + i) % 7]);
export const hhmm = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/** Ключи последних n дней, от старых к новым; последний — сегодня. */
export const lastDates = (n: number, d = new Date()) => Array.from({ length: n }, (_, i) => dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (n - 1 - i))));
export const greeting = (d = new Date()) => { const h = d.getHours(); return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'; };
/** 7.5 → «7:30». */
export const hours = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
