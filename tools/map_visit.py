"""What five minutes of only looking at the 2D map cost: bytes fetched, memory and main-thread time, over TP.HCM, Hà Nội and Đà Nẵng, each at
rest at the city level, at the wards' and at the flat map's closest zoom (40). The way down to the street is the default there; ?seamless=0 is
the map without it. Bytes as they lie on the disk, and as sent: text gzipped, as the site does (brotli makes it a little less).

    uv run --no-project --with playwright==1.65.2 python tools/map_visit.py [base] [--query seamless=0] [--saver] [--slow] [--rest 33] [--short: 30 s over one city] [--chip: the machine's own GPU] [--list: every file]
"The way down's list": web/data/game/ahead.json and the far city; the map itself needs some of them too, so compare with seamless=0."""
import gzip
import json
import sys
from functools import cache
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT, args = Path(__file__).resolve().parent.parent, sys.argv[1:]
sys.path.insert(0, str(ROOT / "tools"))
from regress import own_base  # noqa: E402

opt = lambda k, d: type(d)(args[args.index(k) + 1]) if k in args else d  # noqa: E731
BASE = own_base(next((a for a in args if a.startswith("http")), "http://127.0.0.1:0/"), explicit=any(a.startswith("http") for a in args))
QUERY, REST = opt("--query", ""), opt("--rest", 33.0)
CITIES = (("TP.HCM", 4590.25, 7226.15), ("Hà Nội", 4129.91, 1510.76), ("Đà Nẵng", 5391.87, 4273.54))
LEVELS = (("below the city level", 1.5), ("city level", 3.0), ("wards", 12.0), ("closest flat zoom", 40.0))
if "--short" in args:
    CITIES, LEVELS, REST = CITIES[:1], (("city level", 3.0), ("wards", 12.0)), 15.0
AHEAD = set(json.loads((ROOT / "web/data/game/ahead.json").read_text())["files"])
LINE = "{saveData: %s, effectiveType: '%s', downlink: %s, addEventListener() {}, removeEventListener() {}}" % (
    str("--saver" in args).lower(), "3g" if "--slow" in args else "4g", 0.7 if "--slow" in args else 10)

with sync_playwright() as p:
    b = p.chromium.launch(**(dict(channel="chromium", args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]) if "--chip" in args else {}))  # (as the runner's STUTTER=1)
    pg = b.new_page(viewport={"width": 1440, "height": 900}, bypass_csp=True)
    pg.add_init_script(f"Object.defineProperty(navigator, 'connection', {{configurable: true, value: {LINE}}})")
    cdp, now, got, rows = pg.context.new_cdp_session(pg), "", [], []

    def done(r):
        try:
            got.append((now, r.url.split("?")[0], r.sizes()["responseBodySize"]))
        except Exception:  # noqa: BLE001 (a request that ended with the page)
            pass
    pg.on("requestfinished", done)
    cdp.send("Performance.enable")

    def state():
        cdp.send("HeapProfiler.collectGarbage")
        u, m = cdp.send("Runtime.getHeapUsage"), {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}
        return (u["usedSize"] + u.get("backingStorageSize", 0) + u.get("embedderHeapUsedSize", 0)) / 1e6, m["TaskDuration"]

    now = "opening"
    pg.goto(f"{BASE}?twofive=1&lang=en&{QUERY}#at=4590,7226,3")
    pg.wait_for_function("!!window.__app?.game", timeout=90000)
    pg.wait_for_timeout(8000)
    rows.append((now, *state()))
    for name, x, y in CITIES:
        for level, s in LEVELS:
            now = f"{name}, {level}"
            pg.evaluate("([x, y, s]) => __app.flyTo(x, y, s)", [x, y, s])
            pg.wait_for_timeout(int(REST * 1000 * (0.3 if s < 2 else 1)))
            rows.append((now, *state(), pg.evaluate("[__app.cam.scale.toFixed(1), __app.seam?.state ?? 'no way down', !!window.__game].join()")))
    b.close()

own = lambda u: "vnciv_far_" in u or "/far.json" in u or any(u.endswith("/" + f) for f in AHEAD)  # noqa: E731
MB = lambda l: sum(q[2] for q in l) / 1e6  # noqa: E731


@cache
def zipped(path):
    f = ROOT / "web" / path
    return len(gzip.compress(f.read_bytes(), 6)) if path.endswith((".js", ".json", ".css", ".html", ".svg", ".txt", ".webmanifest")) and f.is_file() else None


SENT = lambda l: sum(q[2] if (z := zipped(q[1].split("/", 3)[3] or "index.html")) is None or q[2] < 1 else min(z, q[2]) for q in l) / 1e6  # noqa: E731
print(f"query {QUERY or '(default)'}, saver {'--saver' in args}, slow {'--slow' in args}")
for (n, mem, task, *more) in rows:
    l = [q for q in got if q[0] == n]
    print(f"{n:32} {MB(l):7.2f} MB ({SENT(l):6.2f} sent) in {len(l):4} files, of the way down's list {MB([q for q in l if own(q[1])]):6.2f} · memory {mem:6.1f} MB · busy {task:6.1f} s · {''.join(more)}")
quiet, low = MB([q for q in got if own(q[1]) and q[0] != "opening"]), MB([q for q in got if own(q[1]) and "below" in q[0]])
print(f"TOTAL {MB(got):.2f} MB ({SENT(got):.2f} sent) in {len(got)} files, after the opening {MB([q for q in got if q[0] != 'opening']):.2f} MB, of the way down's list {quiet:.2f} MB (below the city level {low:.2f})")
if "--list" in args:
    print("\n".join(f"@ {n} | {s} | {u.split('/', 3)[3]}" for n, u, s in got))
print("largest:", ", ".join(f"{u.rsplit('/', 1)[1]} {s / 1e6:.2f}" for _, u, s in sorted((q for q in got if q[0] != "opening"), key=lambda q: -q[2])[:12]))
