"""python -m pipeline fetch | build [builder ...] | all | serve [port] | package | refresh <source> | refresh --check | catalogue [--base] | street <command> | hq <command> | start [FIX|FEAT|BUILD] | stop

street start: what a new computer needs to build a street or a model (docs/agents/BUILD.md). serve: the site on this computer.
fetch and all download every source of the atlas (more than 550 MB) and are for rebuilding its data only."""
import sys

if __name__ == "__main__":
    from .progress import begin
    begin()
from . import fetch


def cmd_fetch():
    from . import sources  # (here: START needs none of them, and one of them does not load on Windows)
    for s in sources.SOURCES:
        print(s["id"])
        for url, name in s["files"]:
            try:
                fetch.download(s["id"], url, name)
            except Exception as e:  # keep going: report every failure at once
                print(f"  ✗ {name}: {e}")


def cmd_build(*_):
    from .build import main
    main()


def cmd_refresh(*args):
    """One periodic source update: download, diff, rebuild, test (pipeline/refresh.py, docs/DATA_REFRESH.md)."""
    from .refresh import main
    sys.exit(main(list(args)))


def cmd_catalogue(*args):
    """Every street and model with how far it is, for HQ and the public page (pipeline/catalogue.py)."""
    from .catalogue import main
    sys.exit(main(list(args)))


def cmd_street(*args):
    """Measure one street from open photos (pipeline/street, docs/agents/BUILD.md)."""
    from .street import main
    sys.exit(main(list(args)))


def cmd_start(*args):
    """The first command of every session, whatever the agent (AGENTS.md)."""
    from .progress import start
    sys.exit(start(list(args)))


def cmd_stop(*args):
    """The last command of a session: hands over what is unfinished."""
    from .progress import stop
    sys.exit(stop(list(args)))


def cmd_hq(*args):
    """HQ, this computer's page (pipeline/progress.py, docs/agents/RULES.md)."""
    from .progress import main
    sys.exit(main(list(args)))


cmd_progress = cmd_hq  # (its name until 2026-12-28)


TILES_CDN = "https://tiles.atlasvn.online/"  # the public tile archives (web/data/h3.json, game/*.json: each "url")


def _range_handler():
    import http.server
    import os
    import re

    class RangeHandler(http.server.SimpleHTTPRequestHandler):
        """SimpleHTTPRequestHandler plus single byte ranges (the detailed grid reads its PMTiles archive by range). A
        tile archive under dev/ with no local copy (a fresh clone, a CI runner) is read from the tiles CDN, where the
        live site reads it (the same file name), and relayed: same origin, so the CDN's CORS list doesn't matter."""

        def send_head(self):
            m = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            rel = self.path.split("?", 1)[0]
            if rel in ("/travel", "/travel/"):
                self.path = "/travel.html" + ("?" + self.path.split("?", 1)[1] if "?" in self.path else "")
                rel = "/travel.html"
            path = self.translate_path(self.path)
            if rel.startswith("/dev/") and rel.endswith(".pmtiles") and not os.path.isfile(path):
                from .slices import find, pieces
                name = rel.rsplit("/", 1)[1]
                arc = find(name)
                if m and arc and arc.get("slice"):
                    return self.from_slices(arc, pieces(arc, int(m[1]), min(int(m[2]) if m[2] else arc["bytes"] - 1, arc["bytes"] - 1)), int(m[1]))
                return self.from_cdn(TILES_CDN + name)
            if not m or not os.path.isfile(path):
                return super().send_head()
            f = open(path, "rb")
            size = os.fstat(f.fileno()).st_size
            a = int(m[1])
            b = min(int(m[2]) if m[2] else size - 1, size - 1)
            if a >= size or b < a:
                f.close()
                self.send_error(416)
                return None
            f.seek(a)
            self._left = b - a + 1
            self.send_response(206)
            self.send_header("Content-Type", self.guess_type(path))
            self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
            self.send_header("Content-Length", str(self._left))
            self.send_header("Accept-Ranges", "bytes")
            self.end_headers()
            return f

        def do_GET(self):
            if self.path.startswith("/dev-api/"):  # the asset manager's API (web/dev/assets.html; pipeline/devapi.py)
                from . import devapi
                return devapi.handle(self)
            super().do_GET()

        def do_POST(self):
            if not self.path.startswith("/dev-api/"):
                return self.send_error(405)
            from . import devapi
            devapi.handle(self)

        def from_slices(self, arc, parts, a):
            import io
            import urllib.request
            got = b""
            try:
                for f, x, y in parts:
                    with urllib.request.urlopen(urllib.request.Request(TILES_CDN + f, headers={"User-Agent": "vnciv-dev", "Range": f"bytes={x}-{y}"}), timeout=60) as r:
                        if r.status != 206:
                            raise OSError(f"HTTP {r.status}")
                        got += r.read()
            except OSError:
                self.send_error(502, "tiles CDN unreachable")
                return None
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {a}-{a + len(got) - 1}/{arc['bytes']}")
            self.send_header("Content-Length", str(len(got)))
            self.end_headers()
            self._left = len(got)
            return io.BytesIO(got)

        def from_cdn(self, url):
            import urllib.error
            import urllib.request
            head = {"User-Agent": "vnciv-dev"} | ({"Range": self.headers["Range"]} if self.headers.get("Range") else {})
            try:
                r = urllib.request.urlopen(urllib.request.Request(url, headers=head, method=self.command), timeout=60)
            except urllib.error.HTTPError as e:
                self.send_error(e.code)
                return None
            except OSError:
                self.send_error(502, "tiles CDN unreachable")
                return None
            self.send_response(r.status)
            for k in ("Content-Type", "Content-Range", "Content-Length", "Accept-Ranges"):
                if r.headers.get(k):
                    self.send_header(k, r.headers[k])
            self.end_headers()
            self._left = int(r.headers.get("Content-Length") or 0)
            return r

        def copyfile(self, source, outputfile):
            left = getattr(self, "_left", None)
            if left is None:
                return super().copyfile(source, outputfile)
            self._left = None
            while left > 0:
                buf = source.read(min(left, 1 << 16))
                if not buf:
                    break
                outputfile.write(buf)
                left -= len(buf)

    return RangeHandler


def _with_picker(handler):
    """The game's pages with web/dev/inspect.js added (I, then a click on a thing: its page in the asset manager). Only
    what `pipeline serve` sends: web/*.html, the build and the checks' own server have none of it."""
    import io
    import os

    class PickerHandler(handler):
        def send_head(self):
            rel = self.path.split("?", 1)[0]
            page = {"/": "index.html", "/index.html": "index.html", "/travel": "travel.html", "/travel/": "travel.html", "/travel.html": "travel.html"}.get(rel)
            path = os.path.join(self.directory, page or "")
            if not page or not os.path.isfile(path):
                return super().send_head()
            with open(path, "rb") as f:
                body = f.read().replace(b"</head>", b'<script type="module" src="/dev/inspect.js"></script>\n</head>', 1)
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            return io.BytesIO(body)

    return PickerHandler


def cmd_serve(port="8765"):
    import functools, http.server
    from .build import pack
    RangeHandler = _range_handler()
    pack.ensure()  # the page loads lenses_index.json + lens/<id>.json and world.bin (gitignored, made by pack.py)
    h = functools.partial(_with_picker(RangeHandler), directory=str(fetch.ROOT / "web"))
    print(f"http://127.0.0.1:{port}  (assets: http://127.0.0.1:{port}/dev/assets.html)")
    class Server(http.server.ThreadingHTTPServer):
        request_queue_size = 128  # the page loads ~100 ES modules at once; the default backlog (5) drops some

    Server(("127.0.0.1", int(port)), h).serve_forever()


def cmd_package(*_):
    """vnciv.zip (web/ without the dev pages, ready to upload). The source lives on GitHub."""
    import zipfile
    from . import catalogue
    root, out = fetch.ROOT, () if catalogue.PUBLIC else catalogue.PAGE
    site = root / "vnciv.zip"
    with zipfile.ZipFile(site, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted((root / "web").rglob("*")):
            rel = p.relative_to(root / "web")
            if p.is_dir() or rel.parts[0] == "dev" or rel.as_posix().startswith(out) or p.name == ".DS_Store":
                continue
            z.write(p, "vnciv/" + str(rel))
    print(f"{site.name} {site.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    cmd, *args = sys.argv[1:] or [""]
    if f"cmd_{cmd}" not in globals() and cmd != "all":  # (a bare `python -m pipeline` once began to download everything)
        sys.exit(__doc__)
    if cmd == "all":
        cmd_fetch(); cmd_build()
    else:
        globals()[f"cmd_{cmd}"](*args)
