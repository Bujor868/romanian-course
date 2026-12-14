"""Serve the local course and build its direct-open browser data."""

import json
import os
import re
import tempfile
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .course import ROOT
from .indexes import search

BROWSER_DATA = ROOT / "backend/course-data.js"
STATIC_ASSETS = (
    "/frontend/style.css", "/backend/course-client.js", "/frontend/graph.js", "/frontend/app.js",
)


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def browser_script(data, direct=False):
    view = {key: value for key, value in data.items()
            if direct or key not in ("searchRecords", "practiceReferences")}
    # Search uses its own index, and the display tabs need HTML and anchor IDs.
    view["lessons"] = {
        key: {**lesson, "tabs": {name: {"html": tab["html"], "anchors": tab["anchors"]}
                               for name, tab in lesson["tabs"].items()}}
        for key, lesson in data["lessons"].items()
    }
    return b"globalThis.romanianCourse = " + encode(view) + b";\n"


def update_browser_data(data):
    payload = browser_script(data, direct=True)
    with tempfile.NamedTemporaryFile(dir=BROWSER_DATA.parent, delete=False) as stream:
        temporary = Path(stream.name)
        stream.write(payload)
    try:
        temporary.chmod(0o644)
        os.replace(temporary, BROWSER_DATA)
    finally:
        temporary.unlink(missing_ok=True)


def serve(data, port, open_browser=False):
    javascript = "text/javascript; charset=utf-8"
    virtual = {"/backend/course-data.js": (javascript, browser_script(data))}
    html = (ROOT / "index.html").read_bytes()
    for destination in ("/", "/index.html"):
        virtual[destination] = ("text/html; charset=utf-8", html)
    recordings = {f'/{track["src"]}' for lesson in data["lessons"].values() for track in lesson.get("audio", [])}
    static = recordings | set(STATIC_ASSETS)

    class CourseHandler(SimpleHTTPRequestHandler):
        def payload(self, status, body, content_type, headers=()):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            for name, value in headers:
                self.send_header(name, value)
            self.end_headers()
            return BytesIO(body)

        def respond(self, status, value):
            with self.payload(status, encode(value), "application/json; charset=utf-8") as body:
                self.copyfile(body, self.wfile)

        def audio_range(self, path, start_text, end_text):
            try:
                recording = (ROOT / path.lstrip("/")).open("rb")
            except OSError:
                self.send_error(404)
                return None
            with recording as stream:
                size = os.fstat(stream.fileno()).st_size
                start = int(start_text) if start_text else max(0, size - int(end_text))
                stop = min(size, int(end_text) + 1) if start_text and end_text else size
                if start >= stop:
                    return self.payload(416, b"", "audio/mpeg", [("Content-Range", f"bytes */{size}")])
                stream.seek(start)
                body = stream.read(stop - start)
            return self.payload(206, body, "audio/mpeg",
                                [("Accept-Ranges", "bytes"), ("Content-Range", f"bytes {start}-{stop - 1}/{size}")])

        def send_head(self):
            url = urlsplit(self.path)
            path = url.path
            if path == "/api/search":
                term = parse_qs(url.query).get("q", [""])[0][:120]
                return self.payload(200, encode(search(data["searchRecords"], term)), "application/json; charset=utf-8")
            if path in static:
                bounds = re.fullmatch(r"bytes=(\d{0,18})-(\d{0,18})", self.headers.get("Range", ""))
                if path in recordings and bounds and any(bounds.groups()):
                    return self.audio_range(path, *bounds.groups())
                return super().send_head()
            if path not in virtual:
                self.send_error(404)
                return None
            content_type, body = virtual[path]
            return self.payload(200, body, content_type)

        def do_POST(self):
            if urlsplit(self.path).path != "/api/practice":
                self.send_error(404)
                return
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 64000:
                    raise ValueError
                submitted = json.loads(self.rfile.read(size))
                key, attempt = submitted["id"], submitted["attempt"]
                if not isinstance(key, str) or not isinstance(attempt, str) or not 0 < len(attempt.strip()) <= 10000:
                    raise ValueError
            except (ValueError, KeyError, TypeError):
                self.respond(422, {"message": "请输入作答内容后再提交。"})
                return
            result = data["practiceReferences"].get(key)
            if result is None:
                self.respond(404, {"message": "找不到这道题的参考内容，请刷新课程后再试。"})
                return
            self.respond(200, result)

    handler = partial(CourseHandler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
        address = f"http://127.0.0.1:{server.server_port}/"
        print(f"课程已启动 · {address}", flush=True)
        if open_browser:
            webbrowser.open(address)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
