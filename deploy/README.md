# Установка сайта с базой данных

Docker Compose поднимает четыре контейнера:

| Контейнер | Что делает | Кому доступен |
|---|---|---|
| `web` | nginx: файлы сайта, `/api/` передаёт серверу, ограничивает частоту запросов | `127.0.0.1:$ASP_PORT` |
| `api` | Сервер из [`backend/`](../backend/README.md) | только `web` |
| `migrate` | Обновляет таблицы при каждом запуске и завершается | — |
| `db` | PostgreSQL 18 | только `api` и `migrate` |

У базы и API нет выхода в интернет и открытых портов. HTTPS обеспечивает nginx на самом сервере.

## Первая установка

Папка установки — например `/opt/aisports`. Код лежит в `src`, настройки рядом.

```bash
cd /opt/aisports
git clone https://github.com/Anuar-zxc/sportmed src

cat > .env <<'EOF'
COMPOSE_FILE=src/deploy/compose.yml
COMPOSE_PROJECT_NAME=aisports
ASP_DOMAIN=example.kz
ASP_PORT=8080
ASP_SECRETS=/etc/aisports
EOF
```

Секреты лежат отдельно от кода и от папки, которая попадает в резервные копии:

```bash
sudo install -d -m 700 /etc/aisports
sudo sh -c 'umask 027; cd /etc/aisports
  openssl rand 32 | basenc --base64url | tr -d "=\n" > data.key
  openssl rand -hex 32 > db_owner_password
  openssl rand -hex 32 > db_app_password
  chgrp 10001 data.key db_owner_password db_app_password'
```

> **Сохраните копию `data.key` в другом месте**, например в менеджере паролей. Без неё имена и показатели спортсменов не прочитать даже из резервной копии.

Запуск и первая команда:

```bash
docker compose up -d --build --wait
docker compose exec api python -m aisports add-team \
  --name "Название команды" --admin-name "Имя администратора" --admin-email admin@example.kz --roles admin
```

Вторая команда печатает одноразовую ссылку на 72 часа: по ней администратор задаёт пароль и добавляет остальных. Если он ещё и врач команды, укажите `--roles admin,doctor`.

Для разработчика приложения создайте отдельную команду с вымышленными спортсменами — та же команда с `--roles admin,doctor,coach --demo`. Ему нужны только ссылка и [backend/APP.md](../backend/APP.md): доступа к серверу и базе не требуется. История в ней заканчивается днём создания. Когда понадобится свежая, повторите команду с той же почтой — вторая команда появится под тем же паролем, а старую уберёт `delete-team`.

В nginx на сервере:

```nginx
server {
    listen 443 ssl;
    server_name example.kz;
    # … сертификат …
    client_max_body_size 20m;                       # перенос истории команды из браузера
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;    # по этому адресу считаются попытки входа
    }
}
```

## Обновление

```bash
git -C src pull --ff-only && docker compose up -d --build --wait
```

Таблицы обновятся сами. Перерыв — несколько секунд: кабинет и чек-ины подождут связи.

## Резервная копия и восстановление

Копия базы:

```bash
docker compose exec -T db pg_dumpall -U aisports_owner | gzip > aisports-$(date +%F).sql.gz
```

В копии нет `data.key`. Храните их в разных местах: вместе они открывают все данные.

Восстановление в пустую базу. **Первая строка стирает текущие данные:**

```bash
docker compose down --volumes
docker compose up -d --wait db
gunzip -c aisports-2026-12-28.sql.gz | docker compose exec -T db psql -q -o /dev/null -U aisports_owner -d postgres
docker compose up -d --wait
```

Два сообщения, что роль `aisports_owner` и база `aisports` уже существуют, — это нормально.

## Если что-то не работает

| Что видно | Что проверить |
|---|---|
| Кабинет пишет «Нет связи с сервером» | `docker compose ps`, `docker compose logs api` |
| `api` не запускается: «ASP_DATA_KEY не подходит к этой базе» | В `ASP_SECRETS` лежит не тот `data.key`. Верните прежний, новый создавать нельзя |
| `migrate` завершился с ошибкой | `docker compose logs migrate`; пока она не исправлена, `api` не запустится |
| Администратор забыл пароль | `docker compose exec api python -m aisports password-link --email …` |
