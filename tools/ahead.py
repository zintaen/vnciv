"""web/data/game/ahead.json: the files that building a city under the map asks for, in the order it does, the same for every
city: the seamless zoom (ext/twofive/seam.js) fetches them quietly while the map rests over a city, so that the way down does
not wait for one after the other. Not the finer vehicles: they come once the player
stands on the street (game/assets.js later). Only a hint: a file missing here still loads when it is asked for. `quiet`: how many of them, from the first, come
while the map is no closer than the flat map goes (5 MB at most, as they lie on the disk); the rest once it goes closer. Run it again after a change
to what a city is built from; tests/test_ahead.py says when a listed file is gone.

    python -m pipeline serve 8791 &  uv run --no-project --with playwright python tools/ahead.py http://127.0.0.1:8791/"""
import json
import sys
from itertools import accumulate
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
base = sys.argv[1]
with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium", args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 1440, "height": 900}, bypass_csp=True)
    pg.add_init_script("performance.setResourceTimingBufferSize(4000); localStorage.setItem('vnciv-game-gfx', 'real')")
    seen = []
    for at in ("4590.25,7226.15", "4129.91,1510.76"):  # two cities: what both ask for is no city's own
        pg.goto(f"{base}?twofive=1&hour=10#at={at},10.79")
        pg.reload()  # (another hash alone is no new page)
        pg.wait_for_function("window.__app?.seam && __app.seam.state === 'building'", timeout=120000)
        t = pg.evaluate("performance.now()")
        pg.wait_for_function("__app.seam.state === 'failed' || !!window.__game?.world", timeout=240000)
        seen.append(pg.evaluate("t => performance.getEntriesByType('resource').filter(e => e.startTime >= t - 100).sort((a, b) => a.startTime - b.startTime).map(e => e.name)", t))
    b.close()
both = set(seen[0]) & set(seen[1])
out = [u[len(base):] for u in dict.fromkeys(seen[0]) if u in both and u.startswith(base) and "/dev/" not in u and "?" not in u and "/vehicles/veh-" not in u and (ROOT / "web" / u[len(base):]).is_file()]
ktx = lambda u: u[:-4] + "ktx2" if u.endswith(".webp") and (ROOT / "web" / (u[:-4] + "ktx2")).is_file() else u  # noqa: E731  (a picture in both formats: the one the street asks for)
out = list(dict.fromkeys(map(ktx, out)))
size = list(accumulate((ROOT / "web" / u).stat().st_size for u in out))
quiet = sum(s <= 5e6 for s in size)
(ROOT / "web/data/game/ahead.json").write_text(json.dumps(dict(licence="original to this repository", quiet=quiet, files=out), indent=0) + "\n")
print(len(out), "files,", round(sum((ROOT / "web" / u).stat().st_size for u in out) / 1e6, 1), "MB")
