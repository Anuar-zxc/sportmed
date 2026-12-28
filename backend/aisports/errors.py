"""Ошибки API в одном виде: {"error": {"code": "…", "message": "…"}}."""
from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

log = logging.getLogger("aisports")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, retry_after: int | None = None) -> None:
        super().__init__(message)
        self.status, self.code, self.message, self.retry_after = status, code, message, retry_after


class Rejected(Exception):
    """Отказ по одной правке из списка: остальные правки сохраняются."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code, self.message = code, message


def _json(status: int, code: str, message: str, headers: dict[str, str] | None = None) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status, headers)


HTTP_CODES = {404: ("not_found", "Нет такого адреса"), 405: ("method_not_allowed", "Метод не поддерживается")}


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api(_: Request, e: ApiError) -> JSONResponse:
        headers = {"Retry-After": str(e.retry_after)} if e.retry_after else None
        return _json(e.status, e.code, e.message, headers)

    @app.exception_handler(RequestValidationError)
    async def _invalid(_: Request, e: RequestValidationError) -> JSONResponse:
        # Без присланных значений: в них могут быть пароль или данные о здоровье
        first = e.errors()[0]
        where = ".".join(str(p) for p in first["loc"] if p != "body")
        return _json(422, "invalid", f"Неверный запрос: {where or 'тело'} — {first['msg']}")

    @app.exception_handler(HTTPException)
    async def _http(_: Request, e: HTTPException) -> JSONResponse:
        code, message = HTTP_CODES.get(e.status_code, ("http_error", str(e.detail)))
        return _json(e.status_code, code, message)

    @app.exception_handler(Exception)
    async def _crash(request: Request, e: Exception) -> JSONResponse:
        log.error("%s %s", request.method, request.url.path, exc_info=e)
        return _json(500, "internal", "Ошибка на сервере. Попробуйте ещё раз чуть позже.")
