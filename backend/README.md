# Сервер AI Sports

База PostgreSQL и API для кабинета команды: учётные записи, данные спортсменов, приём чек-инов, журнал действий. Сайт остаётся статическим и работает в двух режимах.

| Режим | Когда | Где данные |
|---|---|---|
| Без сервера | `asp-config.js` = `{ api: null }` — так в репозитории и на Vercel | В браузере специалиста |
| С сервером | `asp-config.js` = `{ api: '/api/v1' }` — его отдаёт [`deploy/`](../deploy/README.md) | В базе, доступ по ролям |

Угрозы и защита — в [SECURITY.md](SECURITY.md), установка на сервер — в [deploy/README.md](../deploy/README.md).

## Как устроено

| Файл | Что внутри |
|---|---|
| `aisports/main.py`, `api/` | Приложение FastAPI и адреса API |
| `models.py`, `migrations/` | Таблицы и миграции Alembic |
| `access.py`, `accounts.py`, `security.py` | Сеансы, вход, пароли, одноразовые ссылки, сотрудники |
| `records.py` | Поля записи за день, допустимые значения, **кто что видит** |
| `changes.py`, `state.py`, `teamdata.py` | Правки из кабинета и ответ с данными команды |
| `checkins.py` | Приём ответов спортсменов со страницы `/checkin` |
| `importing.py` | Перенос команды из браузера или файла резервной копии |
| `forecast.py` | Прогноз готовности: та же модель, что в `model.js`, совпадение проверяют тесты |
| `crypto.py` | Шифрование данных в базе и ссылок чек-ина (формат `asp-crypto.js`) |
| `audit.py` | Журнал действий |

Кабинет держит у себя копию данных команды и раз в 20 секунд спрашивает, что изменилось после номера `rev`. Правки уходят по отдельным полям, поэтому два специалиста могут одновременно править одного спортсмена. Без связи правки ждут в браузере и отправляются потом. Эта часть — в `asp-server.js`, экраны входа и сотрудников — в `app-server.js`.

## Запуск на своём компьютере

Нужны Python 3.12+, [uv](https://docs.astral.sh/uv/), Docker и Node.js (для тестов).

```bash
docker run -d --name asp-db -e POSTGRES_USER=owner -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=aisports \
  -p 127.0.0.1:5432:5432 postgres:18-alpine

cd backend && uv sync
export ASP_DB_OWNER=owner ASP_DB_OWNER_PASSWORD=dev ASP_DB_USER=aisports_app ASP_DB_PASSWORD=dev-app
export ASP_ORIGIN=http://127.0.0.1:8765 ASP_DATA_KEY=$(uv run python -m aisports gen-key)

uv run python -m aisports migrate
uv run python -m aisports add-team --name "Барсы" --admin-name "Айгуль" --admin-email admin@example.kz --roles admin,doctor
uv run python -m aisports serve --port 8800 &
python ../tests/server.py 8765 http://127.0.0.1:8800     # сайт и /api/ на одном адресе, как на сервере
```

`add-team` печатает одноразовую ссылку: по ней первый администратор задаёт пароль. Остальных сотрудников он добавляет сам в разделе «Администрирование».

Сохраните значение `ASP_DATA_KEY`: с другим ключом сервер не запустится на этой базе.

## Команды

`python -m aisports …`

| Команда | Что делает |
|---|---|
| `gen-key` | Создаёт ключ шифрования данных |
| `migrate` | Создаёт или обновляет таблицы и роль `aisports_app` |
| `serve --host --port` | Запускает API |
| `add-team --name --sport --admin-name --admin-email --roles` | Создаёт команду и первого администратора |
| `teams` | Команды, сотрудники, число спортсменов |
| `password-link --email` | Одноразовая ссылка для нового пароля, если администратор команды потерял свой |
| `delete-team --team --confirm` | Удаляет команду со всеми данными |

## Настройки

Каждую переменную можно передать файлом: `ASP_DATA_KEY_FILE=/run/secrets/data_key`.

| Переменная | Значение |
|---|---|
| `ASP_ORIGIN` | Адрес сайта, например `https://example.kz`. Запросы с других сайтов отклоняются |
| `ASP_DATA_KEY` | Ключ шифрования, 32 байта в base64url |
| `ASP_DB_HOST`, `ASP_DB_PORT`, `ASP_DB_NAME` | Адрес базы, по умолчанию `127.0.0.1`, `5432`, `aisports` |
| `ASP_DB_USER`, `ASP_DB_PASSWORD` | Роль сервера, `aisports_app` |
| `ASP_DB_OWNER`, `ASP_DB_OWNER_PASSWORD` | Владелец базы — только для `migrate` |
| `ASP_MODEL_PATH` | Файл модели готовности, по умолчанию `ml/models/readiness_model.json` |
| `ASP_DOCS=1` | Открыть описание API на `/api/docs` |

## Кто что видит

Лишние поля сервер не отправляет, а не прячет в интерфейсе. Если у сотрудника несколько ролей, права складываются.

| Данные | Врач | Тренер | Психолог | Администратор |
|---|:-:|:-:|:-:|:-:|
| Готовность, сон, усталость, боль | ✓ | ✓ | ✓ | только «чек-ин был» |
| Настроение и стресс | — | — | ✓ | — |
| Обобщённый статус самочувствия | ✓ | с согласия спортсмена | ✓ | — |
| Комментарий спортсмена | ✓ | — | ✓ | — |
| Нагрузка, ACWR, риск травмы | ✓ | ✓ | — | — |
| Браслет: пульс, HRV, SpO₂, ЭКГ | ✓ | ✓ | ✓ | — |
| Оценки риска заболеваний по ЭКГ | ✓ | — | — | — |
| Согласия, сотрудники, журнал | — | — | — | ✓ |

Менять состав могут все роли, удалять спортсмена — врач и администратор, отмечать согласия и менять ключ ссылок — администратор.

## API

Префикс `/api/v1`, ответы в JSON. Ошибка всегда одного вида: `{"error": {"code": "…", "message": "…"}}`, текст можно показать человеку. Запросы, которые что-то меняют, передают заголовок `X-ASP-Client: 1`.

| Запрос | Назначение |
|---|---|
| `GET` `POST` `DELETE /session` | Кто вошёл, вход, выход |
| `PUT /session/password` | Сменить свой пароль |
| `POST /password-links/lookup`, `/redeem` | Открыть одноразовую ссылку и задать пароль |
| `GET /teams/{id}/state?since=&view=` | Данные команды после номера `since`; `204` — изменений нет |
| `POST /teams/{id}/changes` | Список правок, в ответе — отказы и новое состояние |
| `POST /teams/{id}/invites` | Личные ссылки на чек-ин |
| `POST /teams/{id}/link-key` | Отозвать все ссылки |
| `POST /teams/{id}/import` | Перенести команду из браузера |
| `POST /teams/{id}/reports`, `GET /teams/{id}/audit` | Отметить выгрузку, прочитать журнал |
| `GET` `POST /teams/{id}/members`, `PATCH` `DELETE /members/{id}` | Сотрудники |
| `PATCH /teams/{id}` | Переименовать команду |
| `POST /checkins` | Зашифрованный ответ спортсмена, без входа |
| `GET /health` | Сервер и база работают |

Правки: `athlete.put`, `athlete.delete`, `record.patch`, `record.delete`, `record.move`, `consent.set`, `decision.set`. Поля каждой — в `changes.py`.

## Тесты

Тесты создают и удаляют свои базы, но меняют пароль общей роли `aisports_app`, поэтому им нужна отдельная PostgreSQL:

```bash
docker run -d --name asp-test-db -e POSTGRES_USER=owner -e POSTGRES_PASSWORD=test \
  -p 127.0.0.1:55432:5432 --tmpfs /var/lib/postgresql postgres:18-alpine
export ASP_TEST_DB=postgresql://owner:test@127.0.0.1:55432/postgres

uv run pytest && uv run ruff check . && uv run pyright
cd .. && node --test tests/sync.test.js      # обмен кабинета с сервером
python tests/e2e_server.py                   # кабинет в браузере с настоящим сервером, нужен playwright
```

## Резервная копия

Копия — это дамп базы **и** ключ `ASP_DATA_KEY`. Без ключа имена и показатели спортсменов не прочитать. Храните ключ отдельно от дампов: вместе они открывают все данные.
