"""python -m pipeline fetch | build [builder ...] | all | serve [port] | package | refresh <source> | refresh --check"""
import sys

from . import fetch, sources


def cmd_fetch():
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


def _range_handler():
    import http.server
    import os
    import re

    class RangeHandler(http.server.SimpleHTTPRequestHandler):
        """SimpleHTTPRequestHandler plus single byte ranges (the detailed grid reads its PMTiles archive by range)."""

        def send_head(self):
            m = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            path = self.translate_path(self.path)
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


def cmd_serve(port="8765"):
    import functools, http.server
    from .build import pack
    RangeHandler = _range_handler()
    pack.ensure()  # the page loads lenses_index.json + lens/<id>.json and world.bin (gitignored, made by pack.py)
    h = functools.partial(RangeHandler, directory=str(fetch.ROOT / "web"))
    print(f"http://127.0.0.1:{port}")
    class Server(http.server.ThreadingHTTPServer):
        request_queue_size = 128  # the page loads ~100 ES modules at once; the default backlog (5) drops some

    Server(("127.0.0.1", int(port)), h).serve_forever()


def cmd_package(*_):
    """vnciv.zip (web/ without the dev pages, ready to upload). The source lives on GitHub."""
    import zipfile
    root = fetch.ROOT
    site = root / "vnciv.zip"
    with zipfile.ZipFile(site, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted((root / "web").rglob("*")):
            rel = p.relative_to(root / "web")
            if p.is_dir() or rel.parts[0] == "dev" or p.name == ".DS_Store":
                continue
            z.write(p, "vnciv/" + str(rel))
    print(f"{site.name} {site.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    cmd, *args = sys.argv[1:] or ["all"]
    if cmd == "all":
        cmd_fetch(); cmd_build()
    else:
        globals()[f"cmd_{cmd}"](*args)
