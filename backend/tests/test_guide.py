"""APP.md — описание для разработчика приложения. Здесь проверяем, что оно не отстало от кода.

Готовый файл app-client.ts с настоящим сервером выполняет tests/e2e_server.py, тест app_client_works.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from fastapi.routing import APIRoute

from aisports.api.app import router
from aisports.records import DayData

BACKEND = Path(__file__).resolve().parents[1]
GUIDE = (BACKEND / "APP.md").read_text(encoding="utf-8")
CLIENT = (BACKEND / "app-client.ts").read_text(encoding="utf-8")


def _section(title: str) -> str:
    return GUIDE.split(f"\n## {title}\n", 1)[1].split("\n## ", 1)[0]


def test_every_address_is_described() -> None:
    described = re.findall(r"^\| `([A-Z]+) (/[^?` ]+)", _section("Адреса"), re.M)
    real = [(m, r.path.removeprefix("/app")) for r in router.routes if isinstance(r, APIRoute) for m in r.methods]

    def shape(pairs: list[tuple[str, str]]) -> list[tuple[str, str]]:
        return sorted((method, re.sub(r"{\w+}", "{}", path)) for method, path in pairs)

    assert shape(described) == shape(real)


def test_every_function_of_the_client_is_described() -> None:
    described = re.findall(r"^\| `(\w+)\(", _section("Готовый файл `server.ts`"), re.M)
    assert sorted(described) == sorted(re.findall(r"^export (?:async )?function (\w+)", CLIENT, re.M))


def test_error_codes_exist() -> None:
    table = _section("Готовый файл `server.ts`").split("| `code` |", 1)[1]
    codes = re.findall(r"`([a-z_]+)`", " ".join(re.findall(r"^\| (`[^|]+) \|", table, re.M)))
    source = CLIENT.replace("'", '"') + "".join(f.read_text(encoding="utf-8") for f in BACKEND.glob("aisports/**/*.py"))
    assert len(codes) > 8
    assert [c for c in codes if f'"{c}"' not in source] == []


def test_sample_record_is_accepted() -> None:
    match = re.search(r"```json\n(.+?)```", GUIDE, re.S)
    assert match
    sample = json.loads(match[1])
    assert DayData.model_validate(sample).model_dump(exclude_none=True) == sample
