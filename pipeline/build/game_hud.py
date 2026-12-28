"""The role-play HUD's names (web/data/game/hud/<scene>.json): for each scene of the manifest, the named streets
around its square (OpenStreetMap highway ways with a name, in the scene's metres, simplified to 3 m) and the wards and
communes (xã, phường, đặc khu: the two-level units of 1 July 2025, no districts) whose outline reaches within 3 km of
it, copied from communes.json (map units × q). The game shows the street under the player in capitals and
"Phường X, <province>" beneath the minimap.

    uv run python -m pipeline.build.game_hud      # after game_city (its manifest) and ext_communes (communes.json)
"""
from __future__ import annotations

import json
import math
import time

from .. import osm_fixes
from ..fetch import ROOT
from ..geo import scene_scale
from .game_city import MANIFEST, PBF, ROAD_CLS, boxes_of, box_index, GRID

OUT = ROOT / "web" / "data" / "game" / "hud"
PAD_M = 400  # m around the square: the street names a player just past its edge still sees
WARD_M = 3000  # m: wards within this of the square


def rdp(pts, eps):
    """Ramer-Douglas-Peucker on [(x, y)]."""
    if len(pts) < 3:
        return pts
    (ax, ay), (bx, by) = pts[0], pts[-1]
    dx, dy = bx - ax, by - ay
    L = math.hypot(dx, dy) or 1e-9
    i, d = max(((k, abs((p[0] - ax) * dy - (p[1] - ay) * dx) / L) for k, p in enumerate(pts[1:-1], 1)), key=lambda t: t[1])
    return rdp(pts[: i + 1], eps)[:-1] + rdp(pts[i:], eps) if d > eps else [pts[0], pts[-1]]


def streets(cities):
    import osmium
    boxes = boxes_of(cities, PAD_M)
    idx = box_index(boxes)
    out = {c["id"]: {} for c in cities}
    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
          .with_filter(osmium.filter.KeyFilter("highway")))
    for o in fp:
        name = osm_fixes.tags(o.id, {"name": o.tags.get("name")})["name"]
        if not name or o.tags.get("highway") not in ROAD_CLS:
            continue
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) < 2:
            continue
        ll, hit = osm_fixes.line(o.id, ll), set()
        for lon, lat in ll:
            for k in idx.get((math.floor(lon / GRID), math.floor(lat / GRID)), ()):
                a, b, c, d = boxes[k]
                if a <= lon <= c and b <= lat <= d:
                    hit.add(k)
        for k in hit:
            c = cities[k]
            pts = rdp([(round((lon - c["lon"]) * c["kx"], 1), round((lat - c["lat"]) * c["ky"], 1)) for lon, lat in ll], 3.0)
            out[c["id"]].setdefault(name, []).append([v for p in pts for v in (round(p[0]), round(p[1]))])
    return out


def wards(cities):
    d = json.load(open(ROOT / "web/data/communes.json"))
    q, unit_m = d.get("q", 1), d["unit_km"] * 1000
    arcs = []
    for a in d["arcs"]:
        x = y = 0
        pts = []
        for i in range(0, len(a), 2):
            x += a[i]; y += a[i + 1]
            pts.append((x, y))
        arcs.append(pts)
    units = []
    for c in d["communes"]:
        rings = []
        for ring in c["r"]:
            r = []
            for ref in ring:
                p = arcs[~ref] if ref < 0 else arcs[ref]
                r += reversed(p) if ref < 0 else p
            rings.append(r)
        xs = [p[0] for r in rings for p in r]; ys = [p[1] for r in rings for p in r]
        units.append((c, rings, min(xs) / q, min(ys) / q, max(xs) / q, max(ys) / q))
    out = {}
    for s in cities:
        R = (s["half_m"] + WARD_M) / unit_m
        mx, my = s["map"]["x"], s["map"]["y"]
        out[s["id"]] = [[f"{d['kinds'][c['k']]} {c['n']}", c["p"], [[v for p in r for v in p] for r in rings]]
                        for c, rings, x0, y0, x1, y1 in units if x0 <= mx + R and x1 >= mx - R and y0 <= my + R and y1 >= my - R]
    return out, q


def build():
    t0 = time.time()
    man = json.loads(MANIFEST.read_text())
    cities = man["cities"]
    for c in cities:
        c["kx"], c["ky"] = scene_scale(c["id"], c["lat"])
    W, q = wards(cities)
    SOURCES = ["h3_osm_vietnam"] + json.load(open(ROOT / "web/data/communes.json")).get("sources", [])  # streets: OSM; wards: communes.json's
    S = streets(cities)
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for c in cities:
        names = sorted(S[c["id"]])
        doc = {"v": 1, "osm_date": man.get("osm_date"), "q": q, "sources": SOURCES,  # (test_licence: the registry ids)
               "streets": [[n, S[c["id"]][n]] for n in names],  # [name, [[x, y, …] per way]] (scene metres)
               "wards": W[c["id"]]}  # [full name, province abbr, [ring (map units × q)]]
        f = OUT / f"{c['id']}.json"
        f.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
        total += f.stat().st_size
    print(f"game_hud: {len(cities)} scenes, {total / 1e3:.0f} kB in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    build()
