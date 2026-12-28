# API команды. Собирается из корня репозитория: нужна ещё и модель из ml/, см. compose.yml
FROM python:3.13-slim AS deps
RUN pip install --no-cache-dir uv
ENV UV_PROJECT_ENVIRONMENT=/venv UV_PYTHON_DOWNLOADS=never UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1
WORKDIR /build
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-cache

FROM python:3.13-slim
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin api
COPY --from=deps /venv /venv
COPY backend/alembic.ini /app/
COPY backend/migrations /app/migrations
COPY backend/aisports /app/aisports
COPY ml/models/readiness_model.json /app/readiness_model.json
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 ASP_MODEL_PATH=/app/readiness_model.json
WORKDIR /app
USER 10001:10001
CMD ["python", "-m", "aisports", "serve", "--host", "0.0.0.0", "--port", "8000"]
