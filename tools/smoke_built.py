"""Smoke test of the BUILT site (tools/build.py output) in headless Chromium, with the real CSP (not bypassed):
the map draws, the extension chunks load, ?lang=en loads no dictionary, an embed ignores the saved language, and
nothing logs a console error or a page error.

    uv run --with playwright python tools/smoke_built.py dist      # after python3 tools/build.py dist
"""
import functools
import http.server
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

READY = "!!(window.__app && __app.extensions && !document.getElementById('loading'))"
# distinct colours in a 64×40 downscale of the map canvas (a blank or failed map has a handful)
COLOURS = """(() => { const c = document.getElementById('map'), s = document.createElement('canvas'); s.width = 64; s.height = 40;
  const x = s.getContext('2d'); x.drawImage(c, 0, 0, 64, 40); const d = x.getImageData(0, 0, 64, 40).data, set = new Set();
  for (let i = 0; i < d.length; i += 4) set.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3); return set.size; })()"""

CASES = [  # (query, init script, expected <html lang>, dictionary requested?)
    ("", None, "vi", True),
    ("?lang=en", None, "en", False),
    ("?embed=1", "localStorage.setItem('vnciv-lang', 'en')", "vi", True),  # an embed never reads the saved language
]


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 256  # (listen() backlog: the default 5 resets connections when the page asks for its chunks)
    daemon_threads = True


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root):
    h = functools.partial(Quiet, directory=root)
    srv = Server(("127.0.0.1", 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{srv.server_address[1]}/"


def check(browser, base, n_ext, query, init, want_lang, want_dict):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
    pg = ctx.new_page()
    errs, urls = [], []
    # (a third-party outage, Supabase weather or Wikimedia, logs a failed load: not the build's fault, not a failure)
    third = lambda m: m.text.startswith("Failed to load resource") and not m.location.get("url", "").startswith(base)  # noqa: E731
    pg.on("console", lambda m: m.type == "error" and not third(m) and errs.append(m.text))
    pg.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    pg.on("request", lambda r: urls.append(r.url))
    if init:
        pg.add_init_script(init)
    pg.goto(base + query)
    for _ in range(240):  # (wait_for_function evaluates a string: the CSP forbids that, polling does not)
        if pg.evaluate(READY):
            break
        pg.wait_for_timeout(250)
    else:
        print(f"FAIL {query or '/'}: not ready after 60 s" + "".join(f"\n     {e}" for e in errs[:5]))
        ctx.close()
        return False
    pg.wait_for_timeout(2500)
    fails = []
    lang = pg.evaluate("document.documentElement.lang")
    if lang != want_lang:
        fails.append(f"lang {lang}, want {want_lang}")
    if (n := pg.evaluate(COLOURS)) < 40:
        fails.append(f"map looks blank ({n} colours)")
    exts = pg.evaluate("__app.extensions.length")
    chunks = [u for u in urls if "/js/ext/" in u]
    if exts != n_ext or not chunks:
        fails.append(f"{exts} of {n_ext} extensions installed, {len(chunks)} extension chunks requested")
    for part in ("vi-core", "vi-more"):  # i18n.js: the first-screen part with the page, the rest after the first frame
        if any(u.endswith(f"/js/i18n/{part}.js") for u in urls) != want_dict:
            fails.append(f"dictionary {part} requested: {not want_dict}, want {want_dict}")
    if want_lang == "vi" and (miss := pg.evaluate("[...window.__i18nMissing]")):
        fails.append(f"untranslated after load: {miss[:5]}")
    if want_lang == "en" and pg.evaluate("document.getElementById('btn-pedia').title") != "What every number means and where it comes from":
        fails.append("English UI text missing")
    fails += [f"console: {e}" for e in errs[:5]]
    ctx.close()
    ext = sorted({u.split("/")[2] for u in urls if not u.startswith(base) and u.startswith("http")})
    print(f"{'FAIL' if fails else 'PASS'} {query or '/'}: {len(urls)} requests (other hosts: {', '.join(ext) or 'none'}), {exts} extensions" + "".join(f"\n     {f}" for f in fails))
    return not fails


def main():
    root = sys.argv[1] if len(sys.argv) > 1 else "dist"
    base, n_ext = serve(root), len(list(Path(root, "js/ext").glob("*/index.js")))
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ok = all([check(browser, base, n_ext, *c) for c in CASES])
        browser.close()
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
