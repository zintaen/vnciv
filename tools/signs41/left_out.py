"""The photographed signs the game's traffic cannot obey as the map stands -> web/data/signs/left_out.json (the asset manager's "Còn thiếu").

    python -m pipeline serve 8791 &  uv run --with playwright==1.66.0 python tools/signs41/left_out.py http://127.0.0.1:8791/ [scene …]

Opens every scene square that holds photographed signs and reads what core/law.js soundRows did with them: kept, turned to another
way (only where the photos gave no direction), or left out: "against_map" (measured, yet it would close a road the map shows open),
"no_sense" (no way it could face fits), "beside" (5 or 10 km/h beside a through road: a gate's or a car park's). Run again after new
signs or roads. `against`: each one that contradicts the map, [code, lon, lat, last photographed, OSM way, scene]: where the roads' rules
may be newer than the map, for whoever looks for changes. The street tiles outside the squares do the same as they are laid, uncounted here.
"""
import collections
import gzip
import json
import math
import sys
from pathlib import Path

import numpy as np
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT), str(Path(__file__).parent)]
from inside import inside  # noqa: E402
from pipeline.build.h3grid import to_map  # noqa: E402
from pipeline.geo import scene_scale  # noqa: E402
from pipeline.street.level import rings  # noqa: E402

READY = "window.__game && __game.world && __game.C?.id === '%s' && document.querySelector('.gm-loading').hidden && __game.stats.law"
SPLIT = """async () => { const { rows, turned, doubt } = __game.stats.law, o = __game.C.origin || __game.C, T = new Set(turned.map(([q]) => `${q.x}|${q.y}`)), n = {}, at = (c) => (n[c] ||= { kept: 0, turned: 0, out: 0, measured: 0 });
  for (const q of rows) if (q.photo) for (const c of new Set(q.rules.map((r) => r.code))) { const a = at(c); a[T.has(`${q.x}|${q.y}`) ? "turned" : "kept"]++; if (!q.guess) a.measured++; }
  const { decodeRoads } = await import("/js/core/roads.js"), G = decodeRoads(await (await fetch(`/data/core/roads/${__game.C.id}.json`)).json());
  const way = (q) => { let best = null, m = 40; for (const e of G.edges) for (let i = 0, p = e.pts; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L = Math.hypot(dx, dy); if (L < 0.1) continue;
    const t = Math.max(0, Math.min(1, ((q.x - p[i]) * dx + (q.y - p[i + 1]) * dy) / (L * L))), d = Math.hypot(p[i] + dx * t - q.x, p[i + 1] + dy * t - q.y) + (Math.abs(dx * Math.cos(q.h) + dy * Math.sin(q.h)) / L < 0.7 ? 25 : 0); if (d < m) { m = d; best = e.osm; } } return best; }; // (the road that runs the way the sign faces, if one is near)
  const D = []; for (const [q, c, why] of doubt) { const a = at(c); a.out++; if (!q.guess) a.measured++; D.push([c, why, q.x, q.y, way(q)]); }
  return { n, D, lon: o.lon, lat: o.lat, half: __game.C.half_m }; }"""


def scenes():
    pts = np.array([x["geometry"]["coordinates"] for f in (ROOT / "web/data/game/mapillary-signs").glob("*.gz")
                    for x in json.loads(gzip.decompress(f.read_bytes()))["features"] if x["properties"].get("qcvn")])
    for c in json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]:
        kx = 111320 * math.cos(math.radians(c["lat"]))
        if ((abs(pts[:, 0] - c["lon"]) * kx < c["half_m"]) & (abs(pts[:, 1] - c["lat"]) * 110574 < c["half_m"])).any():
            yield c["id"]


def seen(code, lon, lat, _all={}):
    """The day the sign was last photographed."""
    if not _all:
        for f in (ROOT / "web/data/game/mapillary-signs").glob("*.gz"):
            for x in json.loads(gzip.decompress(f.read_bytes()))["features"]:
                _all.setdefault(x["properties"].get("qcvn"), []).append((*x["geometry"]["coordinates"], x["properties"].get("seen")))
    L = [(math.hypot((a - lon) * math.cos(math.radians(lat)), b - lat), s) for a, b, s in _all.get(code, [])]
    d, s = min(L, key=lambda q: q[0], default=(1, None))
    return s if d < 1.45e-4 else None  # (16 m: the game sets it out of the lanes, to the kerb)


def main():
    base, codes, out, done = sys.argv[1], collections.defaultdict(collections.Counter), [], []
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal"])
        for sc in sys.argv[2:] or scenes():
            g = b.new_context(viewport={"width": 900, "height": 560}, bypass_csp=True).new_page()
            g.add_init_script("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050', gen: 2}, stamps: {}, city: '%s'}))" % sc)
            g.goto(f"{base}?lang=vi#game={sc}")
            g.wait_for_function(READY % sc, timeout=300000)
            g.wait_for_function("__game.world.stage.signs?.stats?.mapillary !== undefined", timeout=60000)
            n = -1
            while n != (n := g.evaluate("() => __game.stats.law.rows.length")):  # (the photographed signs come in after the mapped ones)
                g.wait_for_timeout(5000)
            r = g.evaluate(SPLIT)
            for c, v in r["n"].items():
                codes[c].update(v)
            kx, ky = scene_scale(sc, r["lat"])
            out += [(c, why, r["lon"] + x / kx, r["lat"] + y / ky, osm, sc) for c, why, x, y, osm in r["D"]]
            done.append(sc)
            print(sc, {k: sum(v[k] for v in r["n"].values()) for k in ("measured", "kept", "turned", "out")}, flush=True)
            g.context.close()
        b.close()
    if not out:
        return print("nothing left out; nothing written")
    P, wards, left = np.stack(to_map(*np.array([o[2:4] for o in out]).T), 1), {}, np.ones(len(out), bool)
    for w, R in rings():
        A = np.concatenate(R)
        near = np.flatnonzero(left & (P >= A.min(0)).all(1) & (P <= A.max(0)).all(1))
        hit = near[inside(P[near], R)] if len(near) else near
        if len(hit):
            left[hit] = False
            wards[w["id"]] = [[c, y, k] for (c, y), k in sorted(collections.Counter(out[i][:2] for i in hit).items())]
    against = sorted([c, round(x, 6), round(y, 6), seen(c, x, y), osm, sc] for c, why, x, y, osm, sc in out if why == "against_map")
    doc = dict(sources=["mapillary_points", "h3_osm_vietnam"], scenes=done, codes={c: dict(v) for c, v in sorted(codes.items())}, outside=int(left.sum()), against=against, wards=dict(sorted(wards.items())))
    (ROOT / "web/data/signs/left_out.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n")
    print({k: sum(v[k] for v in codes.values()) for k in ("measured", "kept", "turned", "out")}, "in", len(wards), "wards;", doc["outside"], "outside")


if __name__ == "__main__":
    main()
