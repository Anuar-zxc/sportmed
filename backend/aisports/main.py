"""Приложение: python -m aisports serve"""
from __future__ import annotations

import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.types import Receive, Scope, Send

from . import errors
from .api import app as phone_app
from .api import members, public, session, teams
from .config import Settings, load_settings
from .services import Services, check_key

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
PREFIX = "/api/v1"
APP_PREFIX = f"{PREFIX}/app/"


class AppCors(CORSMiddleware):
    """Разработчик смотрит приложение в браузере (expo start --web) с адреса localhost. Только адреса приложения:
    cookie они не читают, поэтому чужой странице это ничего не открывает."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        ours = scope["type"] == "http" and scope["path"].startswith(APP_PREFIX)
        await (super().__call__ if ours else self.app)(scope, receive, send)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    svc = Services.create(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        with svc.sessions() as db:
            check_key(db, svc.vault)
        yield
        svc.engine.dispose()

    app = FastAPI(title="AI Sports API", version="1", lifespan=lifespan, redoc_url=None,
                  docs_url="/api/docs" if settings.docs else None,
                  openapi_url="/api/openapi.json" if settings.docs else None)
    app.state.services = svc
    errors.install(app)

    @app.middleware("http")
    async def guard(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        """Чужой сайт не может действовать от имени сотрудника: нужны и свой заголовок, и свой Origin.

        Приложению это не нужно: cookie оно не использует, а свой ключ браузер сам никуда не подставит.
        """
        origin = request.headers.get("origin")
        cookies = not request.url.path.startswith(APP_PREFIX)
        if cookies and request.method not in SAFE_METHODS and (
            "x-asp-client" not in request.headers or (origin is not None and origin != settings.origin)
        ):
            return JSONResponse({"error": {"code": "bad_origin", "message": "Запрос не с сайта кабинета"}}, 403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"  # данные о здоровье не должны оседать в кэшах
        return response

    app.add_middleware(AppCors, allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d{1,5})?",
                       allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type"],
                       max_age=3600)
    for module in (public, session, teams, members, phone_app):
        app.include_router(module.router, prefix=PREFIX)
    return app


def serve(host: str, port: int) -> None:
    import uvicorn

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    # Адрес посетителя передаёт nginx: сервер доступен только ему. Журнал запросов ведёт тоже nginx.
    uvicorn.run(create_app(), host=host, port=port, proxy_headers=True, forwarded_allow_ips="*",
                access_log=False, server_header=False, log_config=None)
