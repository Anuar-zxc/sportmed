"""Локальный сервер, повторяющий поведение Vercel: cleanUrls и заголовки из vercel.json (включая CSP).

Так e2e-тесты ловят то же, что сломалось бы в продакшене: инлайн-скрипты, запрещённые CSP,
битые «чистые» адреса (/app, /checkin) и т. п.
Запуск вручную: python tests/server.py 8765
С сервером данных: python tests/server.py 8765 http://127.0.0.1:8800 — /api/ уходит на этот адрес,
а asp-config.js подменяется, как при сборке образа (deploy/).
"""
from __future__ import annotations

import contextlib
import http.client
import http.server
import json
import re
import socketserver
import sys
import threading
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_rules():
    cfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
    rules = []
    for block in cfg.get("headers", []):
        src = block["source"]
        # Vercel path-to-regexp: "/(.*)" и "/(.*)\\.(woff2|png)" — достаточно простой трансляции
        rx = re.compile("^" + src + "$")
        hdrs = []
        for h in block["headers"]:
            k, v = h["key"], h["value"]
            if k.lower() == "strict-transport-security":
                continue  # не для http://127.0.0.1
            if k.lower() == "content-security-policy":
                v = v.replace("; upgrade-insecure-requests", "")
            hdrs.append((k, v))
        rules.append((rx, hdrs))
    return rules


RULES = _load_rules()


CONFIG = b"window.ASP_CONFIG = { api: '/api/v1' };\n"


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".webmanifest": "application/manifest+json", ".js": "text/javascript", ".woff2": "font/woff2"}

    def log_message(self, *args):  # тихо
        pass

    def _clean(self):
        path, _, query = self.path.partition("?")
        if path != "/" and not Path(path).suffix:
            cand = ROOT / (path.lstrip("/") + ".html")
            if cand.is_file():
                path = path + ".html"
        self.path = path + ("?" + query if query else "")

    def _proxy(self):
        """То же, что nginx на сервере: запрос к API, адрес посетителя — в X-Forwarded-For."""
        self._orig = self.path.partition("?")[0]
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if not self.server.api or self.server.api_down:
            data, status, headers = b"<html>502</html>", 502 if self.server.api else 404, [("Content-Type", "text/html")]
        else:
            conn = http.client.HTTPConnection(self.server.api, timeout=60)
            drop = {"host", "connection", "content-length", "x-forwarded-for", "accept-encoding"}
            send = {k: v for k, v in self.headers.items() if k.lower() not in drop}
            try:
                conn.request(self.command, self.path, body or None, {**send, "X-Forwarded-For": self.client_address[0]})
                res = conn.getresponse()
                data, status = res.read(), res.status
                headers = [(k, v) for k, v in res.getheaders() if k.lower() not in ("connection", "content-length", "date", "server", "transfer-encoding")]
            except OSError:
                data, status, headers = b"<html>502</html>", 502, [("Content-Type", "text/html")]
            conn.close()
        with contextlib.suppress(ConnectionError):  # вкладку закрыли, не дождавшись ответа
            self.send_response(status)
            for k, v in headers:
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    do_POST = do_PUT = do_PATCH = do_DELETE = _proxy

    def do_GET(self):
        if self.path.startswith("/api/"):
            return self._proxy()
        self._orig = self.path.partition("?")[0]
        if self._orig == "/asp-config.js" and self.server.api:
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript")
            self.send_header("Content-Length", str(len(CONFIG)))
            self.end_headers()
            self.wfile.write(CONFIG)
            return None
        self._clean()
        return super().do_GET()

    def do_HEAD(self):
        self._orig = self.path.partition("?")[0]
        self._clean()
        return super().do_HEAD()

    def end_headers(self):
        p = getattr(self, "_orig", self.path)
        for rx, hdrs in RULES:
            if rx.match(p):
                for k, v in hdrs:
                    self.send_header(k, v)
        super().end_headers()


class _Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    request_queue_size = 128  # по умолчанию 5: на занятой машине часть файлов страницы не загружалась
    allow_reuse_address = True
    api = ""          # адрес API без схемы: 127.0.0.1:8800
    api_down = False  # тест: сервер данных не отвечает


def start(port: int = 0, api: str = ""):
    srv = _Server(("127.0.0.1", port), partial(Handler, directory=str(ROOT)))
    srv.api = api.removeprefix("http://").rstrip("/")
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    srv, url = start(port, sys.argv[2] if len(sys.argv) > 2 else "")
    print("serving", url)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        srv.shutdown()
