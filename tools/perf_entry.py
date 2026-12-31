"""Download budget of a first visit to the 3D role-play (owner 2026-12-24, docs/DECISIONS.md): prints both numbers and
exits 1 over either.

  ready  <= 80 MB: from opening /travel to the first view ready to look at (the loading screen gone: the city view, or
         the street where there is none).
  total <= 125 MB (120 until 2026-12-30; measured on the M4: live 120.8, release 2026.12.8 123.0): the whole first visit: the city view, the flight down to a searched street, and 60 s standing still
         after landing. Without a city view (a software GPU): 60 s standing still at the start spot.

Cold: a new browser profile, HTTP cache off, no service worker. MB = 10^6 bytes as they came over the network (CDP
encodedDataLength: compressed, with headers), the page's requests, its workers' too. A local server that does not
compress a text file as the site does reads higher than the site, never lower.

  python tools/perf_entry.py [BASE] [--ready 80] [--total 125] [--to "ton that thiep"] [--groups]
"""
import collections
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

args = sys.argv[1:]
opt = lambda k, d: type(d)(args[args.index(k) + 1]) if k in args else d  # noqa: E731
sys.path.insert(0, str(Path(__file__).resolve().parent))
from regress import own_base  # noqa: E402

BASE = own_base(next((a for a in args if a.startswith("http")), "http://127.0.0.1:8765/"), explicit=any(a.startswith("http") for a in args))
READY, TOTAL, TO, STILL = opt("--ready", 80.0), opt("--total", 125.0), opt("--to", "ton that thiep"), 60
SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm'}))"
UP = "Boolean(window.__game && __game.world && document.querySelector('.gm-loading')?.hidden)"


def main():
    got, url, phase = collections.defaultdict(lambda: [0, 0]), {}, 0
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chromium", args=["--use-angle=metal"] if sys.platform == "darwin" else [])
        pg = b.new_context(viewport={"width": 1440, "height": 900}, bypass_csp=True, service_workers="block").new_page()
        c = pg.context.new_cdp_session(pg)

        def end(e):
            if e["requestId"] in url:  # (a blob: or data: URL is no download)
                got[url[e["requestId"]]][phase] += e.get("encodedDataLength", 0)

        c.on("Network.requestWillBeSent", lambda e: e["request"]["url"].startswith("http") and url.__setitem__(e["requestId"], e["request"]["url"].split("?")[0]))
        c.on("Network.loadingFinished", end)
        c.send("Network.enable")
        c.send("Network.setCacheDisabled", {"cacheDisabled": True})
        mb = lambda: sum(map(sum, got.values())) / 1e6  # noqa: E731
        pg.add_init_script(SAVE)
        t0 = time.time()
        pg.goto(BASE + "travel")
        pg.wait_for_function(UP, timeout=180000)
        ready, took, phase, above = mb(), time.time() - t0, 1, pg.evaluate("!!__game.flight")
        if above:
            pg.fill(".gm-flybox input", TO)
            pg.wait_for_selector(".gm-flylist [role=option]", timeout=60000)
            pg.press(".gm-flybox input", "Enter")
            pg.wait_for_function("!__game.flight", timeout=120000)
        landed = mb()
        pg.wait_for_timeout(STILL * 1000)
        total = mb()
        b.close()
    if "--groups" in args:
        by = collections.defaultdict(lambda: [0, 0])
        for u, (a, z) in got.items():
            k = "/".join(u.split("/")[3:][:-1]) or "(page)"
            by[k][0] += a / 1e6
            by[k][1] += z / 1e6
        for k, (a, z) in sorted(by.items(), key=lambda x: -sum(x[1]))[:30]:
            print(f"{k:<44} ready {a:6.1f} · after {z:6.1f} MB")
    ok = 1 < ready <= READY and total <= TOTAL  # (next to nothing counted: the count is broken)
    print(f"ENTRY {'city view' if above else 'street'} ready {ready:.1f} MB (budget {READY:g}, {took:.1f} s) · landed {landed:.1f} · total {total:.1f} MB (budget {TOTAL:g}, {STILL} s after landing) → {'ok' if ok else 'OVER'}")
    sys.exit(not ok)


main()
