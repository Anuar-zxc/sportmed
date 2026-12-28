# Сайт и вход к API. Собирается из корня репозитория, см. compose.yml
FROM alpine:3.22 AS site
RUN apk add --no-cache jq
COPY . /site
WORKDIR /site
# Заголовки безопасности — те же, что на Vercel; наружу не попадает то же, что и там (.vercelignore)
RUN set -eu; \
    jq -r '.headers[] | select(.source=="/(.*)") | .headers[] | "add_header \(.key) \"\(.value)\" always;"' vercel.json > /headers.conf; \
    grep -q Content-Security-Policy /headers.conf; \
    grep -q '^backend/$' .vercelignore; \
    while read -r path; do [ -z "$path" ] || rm -rf "./${path%/}"; done < .vercelignore; \
    rm -f vercel.json; \
    find . -mindepth 1 -maxdepth 1 -name '.*' -exec rm -rf {} +; \
    echo "window.ASP_CONFIG = { api: '/api/v1' };" > asp-config.js; \
    chmod -R a+rX /site

FROM nginx:stable-alpine
COPY --from=site /headers.conf /etc/nginx/headers.conf
COPY --from=site /site /usr/share/nginx/site
COPY deploy/nginx.conf /etc/nginx/nginx.conf
