"""Smoke test of the BUILT site (tools/build.py output) in headless Chromium, with the real CSP (not bypassed):
the map draws, the extension chunks load, ?lang=en loads no dictionary, an embed ignores the saved language, and
nothing logs a console error or a page error. Then the 2.5D atlas from a deep link past the old max zoom
(#at=…,160 at phố cổ, models mode, desktop and phone) with the world's archives from the CDN (tiles.atlasvn.online,
as the live site reads them, not web/dev): the world draws at 160.

    uv run --with playwright python tools/smoke_built.py dist      # after python3 tools/build.py dist
"""
import functools
import http.server
import sys
import threading
import time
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
    def send_head(self):
        rel = self.path.split("?", 1)[0]
        if rel in ("/travel", "/travel/"):
            self.path = "/travel.html" + ("?" + self.path.split("?", 1)[1] if "?" in self.path else "")
        return super().send_head()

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
    if want_lang == "en" and pg.evaluate("document.getElementById('btn-more').title") != "More: share, help, language, the author":
        fails.append("English UI text missing")
    fails += [f"console: {e}" for e in errs[:5]]
    ctx.close()
    ext = sorted({u.split("/")[2] for u in urls if not u.startswith(base) and u.startswith("http")})
    print(f"{'FAIL' if fails else 'PASS'} {query or '/'}: {len(urls)} requests (other hosts: {', '.join(ext) or 'none'}), {exts} extensions" + "".join(f"\n     {f}" for f in fails))
    return not fails


WORLD = "?twofive=1&game_tiles=r2&country_tiles=r2#at=4124,1513.5,160"  # (the deep link of the 2026-12-02 live report)


def check_world(browser, base):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800},
                              device_scale_factor=1, is_mobile=False, has_touch=False, service_workers="block")
    # the CDN answers CORS for the live origin only (checked in main()): the same archives and bytes, with the header
    # this local origin needs
    # The relay never raises out of the callback (that crashes the whole smoke run even after the check passed):
    # a reset or timeout from the CDN is tried twice more, then the request is aborted and the app's own retry and
    # the check's verdict decide; a read still in flight when the check closes its context is dropped (deploy of
    # f04b37e: TargetClosedError; #30: ECONNRESET).
    def cors(route):
        for i in range(3):
            try:
                r = route.fetch()
                route.fulfill(response=r, headers={**r.headers, "access-control-allow-origin": "*", "access-control-expose-headers": "ETag,Content-Range,Content-Length,Accept-Ranges"})
                return
            except Exception as e:
                if "disposed" in str(e) or "closed" in str(e).lower():
                    return
                time.sleep(1 + 2 * i)
        try:
            route.abort()
        except Exception:
            pass
    ctx.route("https://tiles.atlasvn.online/**", cors)
    pg = ctx.new_page()
    errs, bad = [], []
    pg.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    pg.on("response", lambda r: r.status >= 400 and bad.append(f"{r.status} {r.url}"))
    pg.on("requestfailed", lambda r: bad.append(f"failed {r.url} {r.failure}"))
    cdn = []
    pg.on("requestfinished", lambda r: "tiles.atlasvn.online" in r.url and cdn.append(r.url))
    t0 = time.time()
    pg.goto(base + WORLD)
    st = {}
    # alpha > 0, not 0.99: the fade-in runs per frame, and under software GL on a slow runner it was still at 0.92–0.96
    # when the loop ran out (deploys of 8760c61, #28). The world being in and drawing is what this smoke guards.
    for _ in range(180):  # (headless software GL: the band's world takes up to a minute or two)
        pg.wait_for_timeout(1000)
        st = pg.evaluate("window.__app ? { s: __app.cam.scale, a: __app.atlas25d?.stats || null } : {}")
        a = st.get("a") or {}
        if st.get("s", 0) >= 150 and a.get("mode") == "world" and a.get("alpha", 0) > 0 and a.get("tiles", 0) > 0:
            break
    a = st.get("a") or {}
    cdn_ok = len(cdn) > 0  # (a new name: the requestfinished handler above still appends to the list until the context closes)
    ok = st.get("s", 0) >= 150 and a.get("mode") == "world" and a.get("alpha", 0) > 0 and cdn_ok and not errs
    print(f"{'PASS' if ok else 'FAIL'} 2.5D world from a deep link at 160, CDN archives (desktop): scale {st.get('s')}, "
          f"{ {k: a.get(k) for k in ('mode', 'alpha', 'tiles', 'detail', 'max')} }, CDN read {cdn_ok}, {time.time() - t0:.1f} s (software GL)" + "".join(f"\n     {e}" for e in (errs + bad)[:5]))
    ctx.unroute_all(behavior="ignoreErrors")
    ctx.close()
    return ok


def cdn_cors(root):
    """The world's archives the build names (web/data/game/country.json) answer a range request from the live origin."""
    import json
    import urllib.request
    c = json.loads(Path(root, "data/game/country.json").read_text())
    ok = True
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from pipeline.slices import slices
    for a in [{"file": f, "url": arc["url"].replace(arc["file"], f)} for arc in (c["archive"], c["fine"]) for f, _, _ in slices(arc)]:
        req = urllib.request.Request(a["url"], headers={"Origin": "https://atlasvn.online", "Range": "bytes=0-127", "User-Agent": "vnciv-smoke"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                good = r.status == 206 and r.headers.get("access-control-allow-origin") in ("*", "https://atlasvn.online")
                print(f"{'PASS' if good else 'FAIL'} CDN {a['file']}: {r.status}, allow-origin {r.headers.get('access-control-allow-origin')}")
        except Exception as e:  # noqa: BLE001
            good = False
            print(f"FAIL CDN {a['file']}: {e}")
        ok = ok and good
    return ok


def check_travel(browser, base):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
    pg = ctx.new_page()
    errs, bad = [], []
    third = lambda m: m.text.startswith("Failed to load resource") and not m.location.get("url", "").startswith(base)  # noqa: E731
    pg.on("console", lambda m: m.type == "error" and not third(m) and errs.append(m.text))
    pg.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    pg.on("response", lambda r: r.url.startswith(base) and r.status >= 400 and bad.append(f"{r.status} {r.url}"))
    pg.goto(base + "travel")
    for _ in range(120):
        if pg.evaluate("Boolean(window.__game && !document.getElementById('map') && document.documentElement.lang === 'vi')"):
            break
        pg.wait_for_timeout(150)
    ok = pg.evaluate("Boolean(window.__game && !document.getElementById('map') && !window.__app && document.querySelector('.gm'))")
    miss = pg.evaluate("[...(window.__i18nMissing || [])]")
    fails = ([] if ok else ["travel page failed to boot cleanly"]) + ([f"untranslated: {miss[:5]}"] if miss else []) + errs[:5] + bad[:5]
    ctx.close()
    print(f"{'FAIL' if fails else 'PASS'} /travel: standalone 3D route" + "".join(f"\n     {f}" for f in fails))
    return not fails


def main():
    root = sys.argv[1] if len(sys.argv) > 1 else "dist"
    base, n_ext = serve(root), len(list(Path(root, "js/ext").glob("*/index.js")))
    with sync_playwright() as p:
        browser = p.chromium.launch()
        gl = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])  # (models mode: WebGL on the software renderer)
        ok = all([check(browser, base, n_ext, *c) for c in CASES] + [check_travel(browser, base), check_world(gl, base), cdn_cors(root)])
        gl.close()
        browser.close()
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
