"""communes_land.json: the map's hex statistics carried onto the real units (City View, the commune card).

For each of the 3,321 communes, wards and special zones (communes.json) and each of the 34 provinces (admin_geo.json):
the land-use split (ESA WorldCover 2021 shares of world.json pct), the WorldPop 2025 estimate of residents (the
"density" lens, people per km² of each hex) and the share of the outline that lies on hexes the map draws as water,
each summed over the hexes the outline overlaps, weighted by the area of the overlap (each ring clipped to each hex).
Also each commune's pole of inaccessibility (the point inside farthest from its border), where the City View puts its
badge. Reads only web/data (communes.json, world.json, lenses.json, admin_geo.json), so it needs no raw downloads."""
from __future__ import annotations

import datetime as dt
import heapq
import json
import math
from pathlib import Path

from ..hexgrid import HexGrid
from ..store import load_web, write_web

GROUPS = {"built": ["developed"], "farm": ["crop", "pasture"], "forest": ["forest"], "open": ["grass", "shrub", "wetland"]}
YEARS = {"land": 2021, "wp": 2025}   # ESA WorldCover 2021; WorldPop 2025 (pipeline/freshness.json "years")
WET_NOTE = 0.02                      # the panel mentions the water part from 2% of the outline
FRESH = json.loads((Path(__file__).resolve().parents[1] / "freshness.json").read_text(encoding="utf-8"))

RULES = {
    "overlap": "Each unit's outline (communes.json; provinces: admin_geo.json, the 34 of COD-AB 2025) is clipped to "
               "every map hex it touches (5 km hexes of world.json); a hex counts by the area of that overlap.",
    "land": "land = [built, farm, forest, open] in % of the classified land: ESA WorldCover 2021 shares of each land "
            "hex (world.json pct: developed; crop + pasture; forest; grass + shrub + wetland), area-weighted.",
    "wp": "wp = WorldPop 2025 residents (the density lens, people per km² of each hex) × overlap area, summed: a "
          "model estimate, shown only where the official 2025 population (communes.json) is missing.",
    "wet": "wet = share of the outline lying on hexes the map draws as water (sea, coast, lake). Those parts are "
           "not painted: every admin outline and fill on the map is cut to the drawn shore.",
    "pole": "px, py = the pole of inaccessibility of the outline (map units; polylabel, 0.25-unit precision).",
    "freshness": "A figure whose year is more than max_age_years before the build year is left out (null).",
}


def decode(arcs, q):
    out = []
    for a in arcs:
        x = y = 0
        pts = []
        for k in range(0, len(a), 2):
            x += a[k]
            y += a[k + 1]
            pts.append((x / q, y / q))
        out.append(pts)
    return out


def rings_of(refs, arcs):
    rings = []
    for ring in refs:
        pts = []
        for r in ring:
            a = arcs[~r][::-1] if r < 0 else arcs[r]
            pts.extend(a[1:] if pts else a)
        if len(pts) > 1 and pts[0] == pts[-1]:
            pts.pop()
        if len(pts) >= 3:
            rings.append(pts)
    return rings


def area(ring):
    s = 0.0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
        s += x0 * y1 - x1 * y0
    return s / 2


def clip(ring, hexpts):
    """Sutherland–Hodgman: the ring clipped to a convex polygon (hexpts, counter-clockwise in y-up terms)."""
    out = ring
    n = len(hexpts)
    for k in range(n):
        if not out:
            break
        (ax, ay), (bx, by) = hexpts[k], hexpts[(k + 1) % n]
        side = lambda p: (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax)  # noqa: E731
        inp, out = out, []
        prev = inp[-1]
        sp = side(prev)
        for cur in inp:
            sc = side(cur)
            if sc >= 0:
                if sp < 0:
                    t = sp / (sp - sc)
                    out.append((prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])))
                out.append(cur)
            elif sp >= 0:
                t = sp / (sp - sc)
                out.append((prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])))
            prev, sp = cur, sc
    return out


def seg_dist2(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy) if dx or dy else 0
    t = max(0.0, min(1.0, t))
    ex, ey = ax + t * dx - px, ay + t * dy - py
    return ex * ex + ey * ey


def signed_dist(rings, x, y):
    """Distance to the nearest border, negative outside (even-odd over every ring)."""
    inside, best = False, math.inf
    for r in rings:
        for (ax, ay), (bx, by) in zip(r, r[1:] + r[:1]):
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                inside = not inside
            best = min(best, seg_dist2(x, y, ax, ay, bx, by))
    return math.sqrt(best) * (1 if inside else -1)


def polylabel(rings, precision=0.25):
    """Pole of inaccessibility (Mapbox's polylabel): grid cells refined best-first."""
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    size = min(x1 - x0, y1 - y0)
    if size <= 0:
        return x0, y0
    h = size / 2
    heap = []

    def push(cx, cy, h):
        d = signed_dist(rings, cx, cy)
        heapq.heappush(heap, (-(d + h * math.sqrt(2)), d, cx, cy, h))

    cx = x0
    while cx < x1:
        cy = y0
        while cy < y1:
            push(cx + h, cy + h, h)
            cy += size
        cx += size
    # start from the area centroid if it is inside, else the bbox centre
    a = sum(area(r) for r in rings) or 1e-9
    gx = sum((p[0] + q[0]) * (p[0] * q[1] - q[0] * p[1]) for r in rings for p, q in zip(r, r[1:] + r[:1])) / (6 * a)
    gy = sum((p[1] + q[1]) * (p[0] * q[1] - q[0] * p[1]) for r in rings for p, q in zip(r, r[1:] + r[:1])) / (6 * a)
    best = (signed_dist(rings, gx, gy), gx, gy)
    bb = (signed_dist(rings, (x0 + x1) / 2, (y0 + y1) / 2), (x0 + x1) / 2, (y0 + y1) / 2)
    if bb[0] > best[0]:
        best = bb
    while heap:
        _, d, cx, cy, h = heapq.heappop(heap)
        if d > best[0]:
            best = (d, cx, cy)
        if d + h * math.sqrt(2) - best[0] <= precision:
            continue
        h /= 2
        for sx in (-h, h):
            for sy in (-h, h):
                push(cx + sx, cy + sy, h)
    return best[1], best[2]


class Overlap:
    """Area-weighted hex statistics of an outline (rings in map units)."""

    def __init__(self, world, density):
        self.g = HexGrid(**world["grid"])
        self.water, self.pct, self.density = world["water"], world["pct"], density
        R = self.g.radius
        # pointy-top corners (web/js/hex.js), counter-clockwise for the clip's left-hand test
        c = [(R * math.cos(math.radians(60 * k - 30)), R * math.sin(math.radians(60 * k - 30))) for k in range(6)]
        self.corners = c if area(c) > 0 else c[::-1]
        self.km2 = world["km_per_unit"] ** 2

    def cells(self, rings):
        g, R = self.g, self.g.radius
        xs = [p[0] for r in rings for p in r]
        ys = [p[1] for r in rings for p in r]
        W, H = math.sqrt(3) * R, 1.5 * R
        for row in range(max(0, int(min(ys) / H) - 1), min(g.rows, int(max(ys) / H) + 2)):
            for col in range(max(0, int(min(xs) / W) - 1), min(g.cols, int(max(xs) / W) + 2)):
                yield g.index(col, row), g.center(col, row)

    def stats(self, rings):
        total = sum(area(r) for r in rings)
        sign = 1 if total >= 0 else -1
        land = dict.fromkeys(GROUPS, 0.0)
        wet = wp = seen = 0.0
        wp_ok = True
        for i, (cx, cy) in self.cells(rings):
            hexpts = [(cx + a, cy + b) for a, b in self.corners]
            a = sign * sum(area(c) for r in rings if len(c := clip(r, hexpts)) >= 3)
            if a <= 1e-9:
                continue
            seen += a
            if self.water[i]:
                wet += a
                continue
            for k, keys in GROUPS.items():
                land[k] += a * sum(self.pct[key][i] or 0 for key in keys)
            d = self.density[i]
            if d is None:
                wp_ok = False
            else:
                wp += a * self.km2 * d
        tot = sum(land.values())
        shares = [round(100 * land[k] / tot) for k in GROUPS] if tot > 0 else None
        return {"land": shares, "wet": round(wet / seen, 3) if seen else None, "wp": round(wp) if wp_ok or wp else None,
                "area": abs(total)}


def build():
    cm = load_web("communes.json")
    world = load_web("world.json")
    lenses = load_web("lenses.json")
    admin = load_web("admin_geo.json")
    density = next(x for x in lenses["lenses"] if x["id"] == "density")["values"]
    O = Overlap(world, density)
    year = dt.datetime.now(dt.timezone(dt.timedelta(hours=7))).year
    fresh = {k: y >= year - FRESH["max_age_years"] for k, y in YEARS.items()}

    arcs = decode(cm["arcs"], cm["q"])
    ids, rows = [], []
    prov = {}
    for c in cm["communes"]:
        rings = rings_of(c["r"], arcs)
        s = O.stats(rings)
        px, py = polylabel(rings)
        land = s["land"] if fresh["land"] else None
        wp = s["wp"] if fresh["wp"] else None
        ids.append(c["id"])
        rows.append([round(px, 1), round(py, 1), wp, land, s["wet"]])
        p = prov.setdefault(c["p"], {"units": 0, "pop": 0, "pop_units": 0, "land": [0.0] * len(GROUPS), "land_area": 0.0})
        p["units"] += 1
        if c.get("population") is not None:
            p["pop"] += c["population"]
            p["pop_units"] += 1
        if land:
            a = s["area"] * (1 - (s["wet"] or 0))
            p["land"] = [v + a * x for v, x in zip(p["land"], land)]
            p["land_area"] += a

    states = world["states"]
    parcs = decode(admin["34"]["arcs"], admin["q"])
    for u in admin["34"]["units"]:
        abbr = states[u["i"]]["abbr"]
        s = O.stats(rings_of(u["r"], parcs))
        p = prov[abbr]
        p["i"] = u["i"]
        p["wet"] = s["wet"]
        p["land"] = [round(v / p["land_area"]) for v in p["land"]] if p["land_area"] and fresh["land"] else None
        del p["land_area"]

    n_wet = sum(1 for r in rows if (r[4] or 0) >= WET_NOTE)
    print(f"    {len(rows)} units; {n_wet} with ≥ {WET_NOTE:.0%} of the outline over water; "
          f"provinces with water: {sum(1 for p in prov.values() if (p['wet'] or 0) >= WET_NOTE)}/34; fresh {fresh}")
    write_web("communes_land.json", {
        "version": 1, "as_of": cm["as_of"],
        "sources": ["worldcover", "worldpop", "sapnhap_bando_official", "hdx_cod_ab_vnm"],
        "years": YEARS, "freshness": {"max_age_years": FRESH["max_age_years"], "rule": FRESH["rule"]},
        "groups": list(GROUPS), "wet_note": WET_NOTE, "rules": RULES,
        "fields": ["px", "py", "wp", "land", "wet"],
        "ids": ids, "units": rows, "provinces": prov,
    })
