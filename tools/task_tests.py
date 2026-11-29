"""Scripted newcomer task tests (phase F, "dễ dùng"): the 5 core tasks done through visible controls only (no hash
links, no app API), counting the clicks and keys each one needs.

    uv run --with playwright python tools/task_tests.py [--lang vi|en] [--phone] [--base URL]

Each task starts from a fresh first visit (intro marked seen so the run is fast; the welcome card and the
"3 things to try" card show as for a real newcomer: navigator.webdriver is masked). The welcome card is closed with
its own button before the task starts (not counted). Two routes are measured: the visible controls (a click is a
pointer click on a control the user can see, typing counts one key per character) and Ctrl K into the one search box
(its groups: places, themes, layers, stories, history, tools, a year), then Enter on the first result.
Exit code 1 when a task fails. Serves web/ itself on a free port 9130–9139 unless --base is given.
"""
import argparse
import functools
import http.server
import socket
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
VI = {"search": "Tìm", "map": "Bản đồ", "density": "Dân số", "stories": "Kể chuyện", "yagi": "Bão Yagi 2024", "next": "Tiếp",
      "pair": "Hai tỉnh/thành", "prev_year": "Năm trước ([)", "explore": "Tự khám phá", "place": "Hội An"}
EN = {"search": "Search", "map": "Map", "density": "Population", "stories": "Stories", "yagi": "Typhoon Yagi, 2024", "next": "Next",
      "pair": "Two provinces", "prev_year": "Previous year ([)", "explore": "Explore on my own", "place": "Hội An"}


def serve():
    for port in range(9130, 9140):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)):
                break
    else:
        raise SystemExit("no free port in 9130–9139")
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    class Server(http.server.ThreadingHTTPServer):
        request_queue_size = 256  # the default 5 resets connections when the page imports ~150 modules at once
        daemon_threads = True

    srv = Server(("127.0.0.1", port), functools.partial(Quiet, directory=str(ROOT / "web")))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{port}/", srv


class Run:
    """One task on a fresh page: click()/type() count what a person would do."""

    def __init__(self, browser, base, lang, phone):
        size = {"width": 390, "height": 844} if phone else {"width": 1440, "height": 900}
        self.ctx = browser.new_context(viewport=size, bypass_csp=True, has_touch=phone, is_mobile=phone)
        self.ctx.add_init_script("Object.defineProperty(navigator, 'webdriver', {get: () => false});"
                                 "try { localStorage.getItem('vnciv-intro') || localStorage.setItem('vnciv-intro', '1') } catch (e) {}")
        self.pg = self.ctx.new_page()
        self.pg.set_default_timeout(12000)
        self.errors = []
        self.pg.on("pageerror", lambda e: self.errors.append(str(e)))
        self.clicks = self.keys = 0
        self.pg.goto(base + ("?lang=en" if lang == "en" else ""))
        self.pg.wait_for_function("window.__app && window.__app.extensions", timeout=30000)
        self.pg.wait_for_timeout(800)
        welcome = self.pg.locator(".welcome .wc-explore")
        if welcome.count():
            welcome.click()  # setup, not counted
        self.pg.wait_for_timeout(300)

    def click(self, locator):
        loc = locator.first
        loc.wait_for(state="visible")
        loc.click()
        self.clicks += 1
        self.pg.wait_for_timeout(450)

    def type(self, text):
        self.pg.keyboard.type(text, delay=20)
        self.keys += len(text)
        self.pg.wait_for_timeout(350)

    def press(self, key):
        self.pg.keyboard.press(key)
        self.keys += 1
        self.pg.wait_for_timeout(350)

    def button(self, text):
        return self.pg.locator("button:visible, [role=menuitem]:visible, [role=option]:visible", has_text=text)

    def js(self, expr):
        return self.pg.evaluate(expr)

    def close(self):
        self.ctx.close()


def tasks(L):
    def find_place(r, palette):
        if palette:
            r.press("Control+k"); r.type(L["place"]); r.press("Enter")
        else:
            r.click(r.pg.locator("#search-input:visible, #btn-search-b:visible").first); r.type(L["place"]); r.click(r.pg.locator(".sr-item", has_text=L["place"]))
        r.pg.wait_for_timeout(1200)
        return L["place"] in (r.js("__app.searchMark?.current?.label || ''") or "")

    def switch_theme(r, palette):
        if palette:
            r.press("Control+k"); r.type(L["density"]); r.press("Enter")
        else:
            r.click(r.pg.locator("#btn-lenses")); r.click(r.pg.locator("#lens-picker .lp-tile", has_text=L["density"]))
        return r.js("__app.state.lens?.id") == "density"

    def journey(r, jid):  # 🎬 Hành trình (phase J): the library's card for that journey
        r.click(r.pg.locator("#btn-journeys:visible, #btn-journeys-b:visible").first)
        r.click(r.pg.locator(f".jr-card-btn[data-j={jid}]"))
        r.pg.wait_for_timeout(1500)

    def watch_story(r, palette):
        if palette:
            r.press("Control+k"); r.type("yagi"); r.press("Enter")
            r.pg.wait_for_timeout(1500)
        else:
            journey(r, "yagi")
        return r.js("__app.journeys?.current?.id === 'yagi'")

    def compare(r, palette):
        if palette:
            r.press("Control+k"); r.type("so sanh hai tinh" if L is VI else "compare two provinces"); r.press("Enter")
        else:
            # 📊 Số liệu (the top bar; ⋯ on phones), its "So sánh" tab, "Hai tỉnh"
            if r.pg.locator("#btn-data:visible").count():
                r.click(r.pg.locator("#btn-data"))
            else:
                r.click(r.pg.locator("#btn-more-b")); r.click(r.pg.locator("#btn-data-m"))
            r.click(r.pg.locator(".an-tabs [data-view=compare]")); r.click(r.pg.locator(".an-sub [data-view=pair]"))
        r.pg.wait_for_timeout(800)
        return r.js("__app.analysis?.view === 'pair'")

    def change_year(r, palette):
        if palette:
            r.press("Control+k"); r.type("2015"); r.press("Enter")
        else:
            r.click(r.pg.locator(f'#turn button[aria-label="{L["prev_year"]}"]'))
        return r.js("__app.timeline.year != null")

    # phase J: the journeys (🎬 Hành trình) for the tour and the railway, and the province panel's travel section
    more = lambda r: r.click(r.pg.locator("#btn-more:visible, #btn-more-b:visible").first)

    def fly_over(r, palette):
        if palette:
            r.press("Control+k"); r.type("bay qua" if L is VI else "fly over"); r.press("Enter")
            r.pg.wait_for_timeout(1500)
        else:
            journey(r, "fly")
        return r.js("__app.journeys?.current?.id === 'fly' || !!__app.tour?.active")

    def fly_along(r, palette):
        if palette:
            r.press("Control+k"); r.type("duong sat thong nhat" if L is VI else "north-south railway"); r.press("Enter")
            r.pg.wait_for_timeout(1500)
        else:
            journey(r, "railway")
        return r.js("__app.journeys?.current?.id === 'railway' || __app.explore.flyer.active === 'rail_ns'")

    def trip_line(r, palette):  # phase J: what was left of "Đo & phạm vi", the province panel's travel section
        if palette:
            r.press("Control+k"); r.type("Đà Nẵng"); r.press("Enter")
        else:
            r.click(r.pg.locator("#search-input:visible, #btn-search-b:visible").first); r.type("Đà Nẵng"); r.click(r.pg.locator(".sr-item", has_text="Đà Nẵng").first)
        r.pg.wait_for_timeout(2500)
        return r.js("!!document.querySelector('#city-panel .xp-trip')")

    return [("Find a place", find_place), ("Switch theme", switch_theme), ("Watch a story (to the end)", watch_story),
            ("Compare two provinces", compare), ("Change the year", change_year),
            ("Fly over Vietnam (tour)", fly_over), ("Fly along the railway", fly_along), ("Travel from a province", trip_line)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lang", default="vi", choices=["vi", "en"])
    ap.add_argument("--phone", action="store_true")
    ap.add_argument("--base")
    a = ap.parse_args()
    base, srv = (a.base, None) if a.base else serve()
    L = VI if a.lang == "vi" else EN
    failed = 0
    print(f"{'task':30} {'route':9} {'ok':4} {'clicks':>6} {'keys':>5}")
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name, fn in tasks(L):
            for palette in (False, True):
                if palette and a.phone:
                    continue  # no hardware keyboard on a phone
                r = Run(b, base, a.lang, a.phone)
                try:
                    ok = bool(fn(r, palette))
                except Exception as e:  # a control was not there / not visible
                    ok = False
                    r.errors.append(f"{type(e).__name__}: {str(e).splitlines()[0]}")
                failed += not ok
                print(f"{name:30} {'Ctrl K' if palette else 'controls':9} {'yes' if ok else 'NO':4} {r.clicks:6} {r.keys:5}"
                      + (f"   {'; '.join(r.errors)}" if r.errors else ""))
                r.close()
        b.close()
    if srv:
        srv.shutdown()
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
