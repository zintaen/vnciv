"""An old visitor meets a new release: the last build is opened, its service worker takes the page, the server changes to the new build,
and /travel is opened again. It must run the new build's scripts (web/js/app/fresh.js), load itself once more and no oftener, and keep the save.
And tools/keep_chunks.py finds every chunk of the old build by following its pages, for the tabs that are still open.

    python3 tools/smoke_update.py --stamp OLD_CHECKOUT aaaaaaa     # as .github/workflows/pages.yml does (it writes into that checkout)
    python3 tools/smoke_update.py --stamp NEW_CHECKOUT bbbbbbb     # then tools/build.py in each
    uv run --with playwright python tools/smoke_update.py OLD_DIST NEW_DIST [chromium firefox webkit]
"""
import functools
import re
import sys
import tempfile
import threading
import time
from pathlib import Path

WAIT = 180000  # patience, not a speed: the page asks for its worker once the map is up, 69 to 108 s with software drawing on a busy Mac (2.3 s on its chip)
GAME = "Boolean(window.__game && __game.save && document.querySelector('.gm'))"
ACTIVE = "(await navigator.serviceWorker.getRegistration())?.active?.state === 'activated'"
CONTROLLED = "!!navigator.serviceWorker.controller"
# the build of the worker that answers this page ("": none; "?": it does not say)
OWN = """new Promise((ok) => { const w = navigator.serviceWorker.controller; if (!w) return ok(''); const c = new MessageChannel();
  c.port1.onmessage = (e) => ok(e.data); setTimeout(ok, 1500, '?'); w.postMessage('build', [c.port2]); })"""
SAVE = """localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm',
  pos: {city: 'hcm', x: 200, y: 60, yaw: 1.2}}))"""


def stamp(top, sha):
    for f, line in (("web/js/app/version.js", "export const VERSION = "), ("web/sw.js", "const BUILD = ")):
        p = Path(top, f)
        text, n = re.subn(rf"(?m)^{re.escape(line)}.*$", f'{line}"{sha}";', p.read_text(encoding="utf-8"))
        assert n == 1, f"{p}: {n} lines to stamp"
        p.write_text(text, encoding="utf-8")


def build_of(dist):
    return re.search(r'const BUILD\s*=\s*"([^"]+)"|BUILD="([^"]+)"', Path(dist, "sw.js").read_text(encoding="utf-8"))


def serve(root):
    """→ (address, {"root": …}, what is not there): one origin whose folder can be changed under the visitor."""
    from smoke_built import Quiet, Server
    now, missing = {"root": str(root), "asked": []}, []

    class Swap(Quiet):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=now["root"], **k)

        def do_GET(self):
            now["asked"].append(self.path.split("?")[0])
            self.directory = now["root"]  # (asked now, not when the connection was opened: WebKit opens one ahead of its need, and the one from before the change brought the old page: red twice in eight runs)
            del self.headers["If-Modified-Since"]  # (this server knows only the date, and the old checkout's may be the newer one: "not changed" gave the old sw.js; the live site compares content)
            super().do_GET()

        def translate_path(self, path):
            f = super().translate_path(path)
            if "/js/chunks/" in path and not Path(f).exists():  # (as deployed: the last build's chunks go along, tools/keep_chunks.py; the map still open asks for one as the server changes)
                self.directory = str(root)
                f = super().translate_path(path)
            return f

        def end_headers(self):
            self.send_header("Cache-Control", "max-age=0, must-revalidate")
            super().end_headers()

        def send_error(self, code, *a, **k):
            missing.append(f"{code} {self.path}")
            super().send_error(code, *a, **k)

    srv = Server(("127.0.0.1", 0), functools.partial(Swap))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f"http://localhost:{srv.server_address[1]}/", now, missing


def until(pg, expr, timeout, more=None):
    """(wait_for_function's own polling is an eval, which the built page's CSP refuses)"""
    t0 = time.time()
    while time.time() < t0 + timeout / 1000:
        try:
            if pg.evaluate(f"(async () => !!({expr}))()"):
                if expr is ACTIVE:
                    print(f"     TOOK {time.time() - t0:.1f} s: the worker active", flush=True)
                return
        except Exception:  # noqa: BLE001 (the page is being loaded again)
            pass
        pg.wait_for_timeout(250)
    try:  # (a red says what was there instead)
        is_ = pg.evaluate("JSON.stringify([location.pathname, document.querySelector('meta[name=build]')?.content, !!window.__game, !!window.__game?.save, !!document.querySelector('.gm'), document.body?.innerText.slice(0, 120)])")
    except Exception as e:  # noqa: BLE001
        is_ = f"the page does not answer: {str(e)[:120]}"
    raise TimeoutError(f"{timeout / 1000:.0f} s waiting for {expr[:110]}; there is {is_}{more() if more else ''}")


def visit(browser, old, new, was, sha, travelled):
    base, now, missing = serve(old)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    pg, fails, loads = ctx.new_page(), [], []
    pg.set_default_navigation_timeout(180000)  # (software drawing: a page leaves the game when its frame is done)
    pg.on("domcontentloaded", lambda p: "/travel" in p.url and loads.append(p.url))  # (/travel alone: in WebKit the word of the map opened before it came after the count began, "loaded 3 times"; not framenavigated: the game's own history.replaceState is one too)

    def see(ok, what):
        if not ok:
            fails.append(what)

    pg.goto(base)
    pg.evaluate(SAVE)
    # a browser without WebGL 2 (Firefox without a graphics chip): the old build says so on the map, the new one on the page
    game = GAME if pg.evaluate("!!document.createElement('canvas').getContext('webgl2')") else "!!document.querySelector('#travel-boot button')"
    until(pg, ACTIVE, WAIT)
    pg.reload()
    until(pg, CONTROLLED, WAIT)
    if travelled:
        pg.goto(base + "travel")
        until(pg, GAME, 180000) if game == GAME else pg.wait_for_timeout(15000)
        pg.goto(base)
    now["root"] = str(new)
    missing.clear()
    now["asked"].clear()
    loads.clear()
    pg.goto(base + "travel")
    until(pg, f"document.querySelector('meta[name=build]')?.content === '{sha}' && {game}", 180000, lambda: f"; asked of the server: {now['asked'][:6]}; /travel loaded {len(loads)} times")
    pg.wait_for_timeout(5000)
    see(len(loads) <= 2, f"/travel loaded {len(loads)} times: {loads}")
    see("/js/travel.js" in now["asked"], "js/travel.js did not come from the new build")
    see(pg.evaluate(OWN) in ("", sha), "the old build's worker still answers /travel")  # (Firefox: the new one may be there already)
    see(pg.evaluate("(window.__game?.save || JSON.parse(localStorage.getItem('vnciv-game') || '{}')).char?.name") == "Lan", "the save is not there")
    see(not [m for m in missing if "/js/" in m], f"scripts that are not there: {missing[:5]}")
    pg.goto(base)
    until(pg, ACTIVE, WAIT)
    pg.wait_for_timeout(3000)
    pg.goto(base + "travel")  # (Chromium: a map page kept for Back has the old worker taken up again by the map)
    until(pg, f"document.querySelector('meta[name=build]')?.content === '{sha}' && {game}", 180000, lambda: f"; asked of the server: {now['asked'][:6]}; /travel loaded {len(loads)} times")
    pg.wait_for_timeout(3000)
    see(now["asked"].count("/js/travel.js") >= 2, "back to the map and into the game again: js/travel.js did not come from the new build")
    see(pg.evaluate(OWN) in ("", sha), f"back to the map and into the game again: the worker of {pg.evaluate(OWN) or 'nobody'} answers")
    pg.goto(base)
    until(pg, ACTIVE, WAIT)
    if pg.evaluate(OWN) != sha:
        pg.wait_for_timeout(8000)
        pg.evaluate("document.querySelector('.pwa-toast button')?.click()")  # ("New version — reload")
        pg.wait_for_timeout(8000)
    pg.reload()
    until(pg, CONTROLLED, WAIT)
    keys = pg.evaluate("caches.keys()")
    see(f"vnciv-{sha}" in keys and f"vnciv-{was}" not in keys, f"the stores after the new map: {keys}")
    loads.clear()
    pg.goto(base + "travel")
    until(pg, game, 180000)
    pg.wait_for_timeout(5000)
    see(len(loads) == 1, f"with the new build's own worker /travel loaded {len(loads)} times, not once")
    ctx.close()
    return fails


def kept(old):
    """The old build's chunks that keep_chunks.py does not find."""
    from keep_chunks import keep
    base = serve(old)[0].replace("localhost", "127.0.0.1")
    with tempfile.TemporaryDirectory() as out:
        bad = keep(base, out)[2]
        return bad + sorted({f.name for f in Path(old, "js/chunks").glob("*.js")} - {f.name for f in Path(out, "js/chunks").glob("*.js")})


def main():
    if sys.argv[1:2] == ["--stamp"]:
        return stamp(*sys.argv[2:4])
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    from playwright.sync_api import sync_playwright
    old, new = (Path(a).resolve() for a in sys.argv[1:3])
    was, sha = ((m[1] or m[2]) if (m := build_of(d)) else "" for d in (old, new))
    if "dev" in (was, sha) or not was or not sha or was == sha:
        sys.exit(f"both builds need a stamp of their own (--stamp), not {was!r} and {sha!r}")
    lost = kept(old)
    bad = bool(lost)
    print(f"{'FAIL' if lost else 'PASS'} the old build's chunks for the tabs still open" + "".join(f"\n     not kept: {f}" for f in lost[:20]))
    with sync_playwright() as p:
        for name in sys.argv[3:] or ["chromium"]:
            browser = getattr(p, name).launch(**({"args": ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]} if name == "chromium" else {}))
            for travelled in (True, False):
                try:
                    fails = visit(browser, old, new, was, sha, travelled)
                except Exception as e:  # noqa: BLE001 (a wait that ran out: the next case still runs)
                    fails = [str(e).splitlines()[0]]
                bad = bad or bool(fails)
                print(f"{'FAIL' if fails else 'PASS'} {name}: {was} → {sha}, {'the game and the map' if travelled else 'only the map'} seen before" + "".join(f"\n     {f}" for f in fails), flush=True)
            browser.close()
    sys.exit(bad)


if __name__ == "__main__":
    main()
