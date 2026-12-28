/* Телефон, почта, пароль и ошибки входа — чистые функции без React Native, их гоняют тесты. */
export type Login = { phone: string } | { email: string };
export type LoginKind = 'phone' | 'email';

/** Номер в виде +77011234567. 8 701… и 701… считаем казахстанскими; другие страны — с плюсом. null — номер неполный. */
export function normalizePhone(text: string): string | null {
  const plus = text.trim().startsWith('+');
  let d = text.replace(/\D/g, '');
  if (!plus) {
    if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
    else if (d.length === 10 && d[0] === '7') d = '7' + d;
    else if (!(d.length === 11 && d[0] === '7')) return null;
  }
  if (d[0] === '7' && d.length !== 11) return null;
  return /^[1-9]\d{7,14}$/.test(d) ? '+' + d : null;
}

export function normalizeEmail(text: string): string | null {
  const e = text.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(e) ? e : null;
}

export function parseLogin(kind: LoginKind, text: string): Login | null {
  if (kind === 'phone') { const phone = normalizePhone(text); return phone ? { phone } : null; }
  const email = normalizeEmail(text);
  return email ? { email } : null;
}

/** +7 701 123 45 67 — для показа. */
export function showLogin(l: Login): string {
  if ('email' in l) return l.email;
  const m = l.phone.match(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/);
  return m ? `+7 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : l.phone;
}

export const MIN_PASSWORD = 8;
/* Сервер хранит пароль через bcrypt: он учитывает только первые 72 байта. Русская буква — 2 байта. */
const bytes = (s: string) => unescape(encodeURIComponent(s)).length;
/** Что не так с новым паролем; null — подходит. */
export function passwordProblem(p: string, login?: Login | null): string | null {
  if ([...p].length < MIN_PASSWORD) return `Не меньше ${MIN_PASSWORD} символов`;
  if (bytes(p) > 72) return 'Слишком длинный пароль';
  if (/^(.)\1+$/.test(p) || '01234567890123456789'.includes(p) || '98765432109876543210'.includes(p)) return 'Слишком простой пароль: его легко подобрать';
  const id = login ? ('phone' in login ? login.phone.slice(2) : login.email) : '';
  if (id && p.toLowerCase().includes(id)) return 'Пароль не должен повторять телефон или почту';
  return null;
}

export type AuthErr = { code?: string; name?: string; status?: number; message?: string };
const TEXT: Record<string, string> = {
  invalid_credentials: 'Неверный логин или пароль',
  otp_expired: 'Код неверный или устарел. Запросите новый',
  over_sms_send_rate_limit: 'Код уже отправлен. Подождите минуту и попробуйте снова',
  over_email_send_rate_limit: 'Код уже отправлен. Подождите минуту и попробуйте снова',
  over_request_rate_limit: 'Слишком много попыток. Подождите несколько минут',
  weak_password: 'Пароль слишком простой. Придумайте другой',
  same_password: 'Это ваш прежний пароль. Придумайте новый',
  user_already_exists: 'Такой аккаунт уже есть. Войдите или восстановите пароль',
  email_exists: 'Такой аккаунт уже есть. Войдите или восстановите пароль',
  phone_exists: 'Такой аккаунт уже есть. Войдите или восстановите пароль',
  signup_disabled: 'Регистрация сейчас закрыта',
  phone_provider_disabled: 'Вход по телефону не включён на сервере',
  email_provider_disabled: 'Вход по почте не включён на сервере',
  oauth_provider_not_supported: 'Этот способ входа не включён на сервере',
  provider_disabled: 'Этот способ входа не включён на сервере',
  sms_send_failed: 'Не удалось отправить СМС. Попробуйте позже',
  email_address_invalid: 'Проверьте адрес почты',
  user_banned: 'Аккаунт заблокирован. Обратитесь к руководителю команды',
  session_expired: 'Вход устарел. Войдите ещё раз',
  session_not_found: 'Вход устарел. Войдите ещё раз',
  no_server: 'Сервер аккаунтов ещё не подключён',
  cancelled: '',
};
export function errorText(e: AuthErr): string {
  if (e.code && e.code in TEXT) return TEXT[e.code];
  if (e.name === 'AuthRetryableFetchError' || /network|fetch/i.test(e.message ?? '')) return 'Нет связи с сервером. Проверьте интернет';
  if (e.status === 429) return TEXT.over_request_rate_limit;
  return 'Не получилось. Попробуйте ещё раз';
}
