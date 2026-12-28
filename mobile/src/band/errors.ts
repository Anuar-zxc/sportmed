/* Ошибки нативного Bluetooth приходят на английском — переводим и подсказываем, что сделать. */
const TEXT: Record<number, string> = {
  3: 'Браслет не ответил. Поднесите его ближе и попробуйте снова',
  100: 'На этом устройстве нет Bluetooth для браслета',
  101: 'Разрешите SportMed доступ к Bluetooth в настройках телефона',
  102: 'Включите Bluetooth на телефоне',
  103: 'Bluetooth запускается…',
  104: 'Bluetooth перезапускается…',
  200: 'Не удалось подключиться. Поднесите браслет ближе и попробуйте снова',
  201: 'Связь с браслетом прервалась. Попробуйте снова',
  601: 'Включите геолокацию — без неё Android не ищет браслеты',
};
const code = (e: unknown) => (e as { errorCode?: number } | null)?.errorCode;

export function bandErrorText(e: unknown): string {
  const c = code(e);
  if (c != null && TEXT[c]) return TEXT[c];
  const msg = (e as Error | null)?.message ?? '';
  return /[а-яё]/i.test(msg) ? msg : 'Не получилось связаться с браслетом. Попробуйте снова';
}
/** Есть ли смысл искать снова: Bluetooth могли включить или разрешить. Без Bluetooth — нет. */
export const canRetryScan = (e: unknown) => code(e) !== 100;
