# Сервер входа

Приложение работает с Supabase Auth. Сервер свой, в Казахстане: там хранятся телефоны, почта и пароли (в виде хеша).
Облако supabase.com для этого не подходит — персональные данные должны лежать в РК.

## 1. Поставить
Официальный стек Supabase в Docker на сервере, домен с HTTPS (например, `https://api.вашдомен.kz`). Затем один раз выполнить в базе `delete_account.sql`.

## 2. Настройки Auth
Проверено на этих значениях (28.12.2026, supabase/auth bd9b93f). Секреты — только в `.env` на сервере, не в git.

| Переменная | Значение |
|---|---|
| `GOTRUE_SITE_URL`, `GOTRUE_URI_ALLOW_LIST` | `sportmed://auth/callback` |
| `GOTRUE_PASSWORD_MIN_LENGTH` | `8` |
| `GOTRUE_EXTERNAL_PHONE_ENABLED`, `GOTRUE_EXTERNAL_EMAIL_ENABLED` | `true` |
| `GOTRUE_SMS_AUTOCONFIRM`, `GOTRUE_MAILER_AUTOCONFIRM` | `false` — иначе чужой номер примут без кода |
| `GOTRUE_SMS_MAX_FREQUENCY`, `GOTRUE_SMTP_MAX_FREQUENCY` | `60s` |
| `GOTRUE_SMS_OTP_EXP`, `GOTRUE_MAILER_OTP_EXP` | `300` |

- **СМС.** Казахстанского оператора подключают через хук: `GOTRUE_HOOK_SEND_SMS_ENABLED`, `_URI`, `_SECRETS`. Сервер отдаёт хуку номер и код, хук отправляет СМС. Подпись запроса хук обязан проверять.
- **Письма.** SMTP. В шаблонах регистрации и восстановления должен быть код `{{ .Token }}`, а не ссылка: приложение ждёт шесть цифр.
- **Google.** Google Cloud → OAuth client типа Web application, адрес возврата `https://api.вашдомен.kz/auth/v1/callback`. Дальше `GOTRUE_EXTERNAL_GOOGLE_ENABLED`, `_CLIENT_ID`, `_SECRET`, `_REDIRECT_URI`.
- **Apple.** Нужен платный Apple Developer. App Store требует такой вход рядом с Google (правило 4.8). `GOTRUE_EXTERNAL_APPLE_*`, адрес возврата тот же.

Кнопки Google и Apple появятся в приложении сами, когда способ включён на сервере.

## 3. Подключить приложение
Файл `mobile/.env` (не в git):

```
EXPO_PUBLIC_AUTH_URL=https://api.вашдомен.kz
EXPO_PUBLIC_AUTH_KEY=публичный anon-ключ
```

Сюда — только anon-ключ: он попадает в приложение. `service_role` нельзя. После правки пересобрать приложение.

## 4. Перед запуском на людей
- В политике и согласии на сайте указать телефон, почту и вход через Google.
- Записи на сервере закрыть правилами доступа (RLS): роль человека задаёт сервер, а не приложение.
- На кнопки Google и Apple поставить официальные логотипы по их правилам.

## Проверка
`npm test` — на учебном сервере в памяти. На настоящем: `AUTH_URL=… AUTH_PROVIDER=… node --test test/auth.test.mjs`; нужен перехватчик кодов `GET /_inbox?to=`.
