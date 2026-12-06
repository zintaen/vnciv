"""water2d.json: what each stretch of shore is made of, the lagoons' outlines and how wide the rivers are, for the 2D
map's water art (stream polish2d: owner 2D-6 "beaches all identical", 2D-7 "rivers all about the same width").

Sources (all registered elsewhere): the Geofabrik OpenStreetMap extract of Vietnam ("h3_osm_vietnam"), ESA WorldCover
2021 through world.json's land cover ("worldcover"), Global Mangrove Watch v3 through flora.json ("gmw_v3").

  coast    one kind per coastal land hex (a land hex with a sea neighbour): KINDS, from the OpenStreetMap features
           mapped in or next to the hex (beaches, sand, shingle, cliffs and bare rock, mangroves, tidal flats and salt
           marsh, breakwaters, groynes, sea dykes and embankments), the kind with the most length if it has at
           least OSM_MIN_KM; otherwise from WorldCover / GMW (FALLBACK).
  lagoons  OpenStreetMap water=lagoon areas of at least LAGOON_MIN_KM2 (Tam Giang – Cầu Hai, Thị Nại, Ô Loan, …),
           simplified, as rings (outer first, then holes) of integers of map units × Q, delta-encoded.
  lakes    (a separate lazy file, web/assets/map/lakes2d.json.gz: LAKES_FILE, ~350 kB gzipped, on the tiles CDN) the
           OpenStreetMap lakes, reservoirs and ponds (natural=water + water=lake/reservoir/pond) of at least
           LAKE_MIN_KM2, encoded as the lagoons are.
  rivers   for each river of world.json (same order), the measured water width at each vertex in metres (-1 where it
           could not be measured): OpenStreetMap river areas (natural=water + water=river, waterway=riverbank)
           rasterised at RASTER_M, crossed along the river's normal from the nearest water within SEARCH_M.
"""
from __future__ import annotations

import gzip
import json
import math
from collections import Counter, defaultdict

import numpy as np

from ..fetch import ROOT
from ..store import write_web
from .common import World
from .ext_communes import dp

PBF_DIR = ROOT / "data" / "raw" / "big" / "h3_osm_vietnam"
KINDS = ["sand", "dune", "pebble", "rock", "mangrove", "mud", "built"]
OSM_MIN_KM = 0.5
STEP = 0.5  # map units (100 m) between the samples taken along a feature
LAGOON_MIN_KM2, LAGOON_TOL, Q = 1.0, 0.1, 20  # km², map units (20 m), stored integers per map unit
LAKE_MIN_KM2, LAKE_WATER = 0.1, ("lake", "reservoir", "pond")  # owner, 2026-12-04: every lake of 0.1 km² and more
LAKES_FILE = ROOT / "web" / "assets" / "map" / "lakes2d.json.gz"  # (≥ 200 kB: .gitignore CDN block, tools/store.py web-scan)
RASTER_M, SEARCH_M, MAX_W_M = 50.0, 1000.0, 3000.0
TILE = 100.0  # map units (20 km) per lazily rasterised tile of river areas
COVER_SCRUB, COVER_BARREN = 4, 10

FALLBACK = ("no OpenStreetMap shore feature mapped there: mangrove where Global Mangrove Watch v3 counts at least "
            "100 ha of mangrove in the hex (2020); rock where the hex has hills or mountains (world.json relief ≥ 1) or "
            "a sample at 150 m or more; dune where WorldCover's largest group is shrubland or bare ground (sand dunes); "
            "mud where wetland (WorldCover 90 + 95) is 25% or more; built where built-up land is 50% or more; sand "
            "otherwise")
RULES = {
    "coast": f"One kind per coastal land hex ({', '.join(KINDS)}). OpenStreetMap features within the hex or the sea "
             f"hexes beside it, sampled every {STEP * 200:.0f} m along their outlines: natural=beach (pebble with "
             "surface=pebblestone/gravel/shingle), natural=sand → dune, natural=shingle → pebble, natural=cliff/"
             "bare_rock/rock → rock, wetland=mangrove → mangrove, wetland=tidalflat/saltmarsh → mud, man_made="
             "breakwater/groyne/dyke/embankment and barrier=sea_wall → built. The kind with the most length wins "
             f"if it has at least {OSM_MIN_KM} km; otherwise {FALLBACK}.",
    "lagoons": f"OpenStreetMap water=lagoon areas of {LAGOON_MIN_KM2} km² or more, simplified (Douglas–Peucker, "
               f"{LAGOON_TOL * 200:.0f} m); rings of integers of map units × {Q}, delta-encoded, outer ring first.",
    "lakes": f"In web/assets/map/lakes2d.json.gz (loaded from the region zoom on): OpenStreetMap natural=water areas "
             f"tagged water={'/'.join(LAKE_WATER)} whose outer ring is {LAKE_MIN_KM2} km² or more (no river, riverbank, "
             "canal, lagoon or untagged water areas), simplified and encoded as the lagoons; islands are the rings' holes.",
    "rivers": f"Per vertex of each world.json river: the water width in metres across OpenStreetMap river areas "
              f"(natural=water + water=river, waterway=riverbank) rasterised at {RASTER_M:.0f} m: from the nearest water "
              f"within {SEARCH_M:.0f} m along the river's normal, the narrowest of four crossings through it (the "
              f"normal and 45°, 90°, 135° off it: the normal alone runs along the water at bends and confluences), capped at {MAX_W_M:.0f} m, then the "
              "median of the vertex and its two neighbours (the three nearest at an end); -1 where no river area is mapped there (the map then "
              "draws the river's width class).",
    "use": "Drawing only: the shore's look, the lagoons' water and the rivers' drawn width. Not a coastal survey: "
           "OpenStreetMap coverage varies by stretch.",
}

BEACH_PEBBLE = {"pebblestone", "gravel", "shingle", "pebbles", "rock", "stone"}
LINE_BUILT = {"breakwater", "groyne", "dyke", "embankment"}  # (piers stand out from the shore: not what it is made of)


def kind_of(tags):
    """KINDS index for an OSM object's tags, or None. Pure (tests/test_water2d.py)."""
    n, wl, mm = tags.get("natural"), tags.get("wetland"), tags.get("man_made")
    if n == "beach":
        return KINDS.index("pebble") if tags.get("surface") in BEACH_PEBBLE else KINDS.index("sand")
    if n == "sand":
        return KINDS.index("dune")
    if n == "shingle":
        return KINDS.index("pebble")
    if n in ("cliff", "bare_rock", "rock"):
        return KINDS.index("rock")
    if wl == "mangrove":
        return KINDS.index("mangrove")
    if wl in ("tidalflat", "saltmarsh"):
        return KINDS.index("mud")
    if mm in LINE_BUILT or tags.get("barrier") == "sea_wall":
        return KINDS.index("built")
    return None


def is_lake(tags):
    """Does an OSM area count as a lake (the "lakes" rule, before its area)? Pure (tests/test_water2d.py)."""
    return tags.get("natural") == "water" and tags.get("water") in LAKE_WATER


def fallback_kind(i, wd, gmw):
    """The coast kind of land hex i from WorldCover / GMW (see FALLBACK). Pure (tests/test_water2d.py)."""
    if gmw.get(i, 0) >= 100:
        return KINDS.index("mangrove")
    if wd["relief"][i] >= 1 or (wd.get("elev_max") or wd["elev"])[i] >= 150:
        return KINDS.index("rock")
    if wd["cover"][i] in (COVER_SCRUB, COVER_BARREN):
        return KINDS.index("dune")
    pct = wd["pct"]
    if (pct["wetland"][i] or 0) >= 25:
        return KINDS.index("mud")
    if (pct["developed"][i] or 0) >= 50:
        return KINDS.index("built")
    return KINDS.index("sand")


def densify(xy, step=STEP):
    """Points every `step` along a polyline (an (n, 2) array), the vertices included."""
    out = [xy[:1]]
    for a, b in zip(xy[:-1], xy[1:]):
        L = float(np.hypot(*(b - a)))
        k = max(1, int(L / step))
        t = (np.arange(1, k + 1) / k)[:, None]
        out.append(a + (b - a) * t)
    return np.concatenate(out)


def width_along(wet, x, y, nx, ny, px, search, cap):
    """Water width (map units) across (x, y): the nearest wet sample along the unit normal (nx, ny) within `search`,
    then the narrowest crossing through it of four directions (the normal and 45°, 90°, 135° off it), each out both ways
    until dry, `px` apart; None when nothing wet is near. (The normal alone runs along the water at a bend or where a
    tributary meets a wider river: Nậm Thi read 450 m at its mouth, the Hồng's channel lengthwise, and drew a filled
    triangle at Lào Cai.) Pure (tests/test_water2d.py)."""
    t0 = None
    for k in range(int(search / px) + 1):
        for t in ((k * px, -k * px) if k else (0.0,)):
            if wet(x + nx * t, y + ny * t):
                t0 = t
                break
        if t0 is not None:
            break
    if t0 is None:
        return None

    def run(cx, cy, dx, dy):  # (lo, hi): how far the water reaches both ways from (cx, cy) along (dx, dy)
        lo = hi = 0.0
        while hi < cap and wet(cx + dx * (hi + px), cy + dy * (hi + px)):
            hi += px
        while -lo < cap and wet(cx + dx * (lo - px), cy + dy * (lo - px)):
            lo -= px
        return lo, hi

    lo, hi = run(x + nx * t0, y + ny * t0, nx, ny)
    m = t0 + (lo + hi) / 2  # (the other crossings go through the middle of the normal's: from the bank, one along it
    cx, cy = x + nx * m, y + ny * m  # ends at the bank's first wiggle)
    c = math.sqrt(0.5)
    widths = [hi - lo + px] + [b - a + px for a, b in (run(cx, cy, dx, dy) for dx, dy in (
        (c * (nx - ny), c * (nx + ny)), (-ny, nx), (c * (nx + ny), c * (ny - nx))))]
    return min(cap, *widths)


def read_osm(W):
    """One pass over the extract: shore features (kind, (n, 2) map-unit arrays), lagoon areas, river areas."""
    import osmium
    pbf = sorted(PBF_DIR.glob("*.osm.pbf"))[-1]
    P = lambda nodes: np.array([W.proj(n.lon, n.lat) for n in nodes if n.location.valid()], dtype=np.float64)
    shore, lagoons, river, lakes = [], [], [], []
    for o in osmium.FileProcessor(str(pbf)).with_locations().with_areas():
        t = o.tags
        if o.is_area():
            k = kind_of(t)
            water = t.get("natural") == "water"
            is_lagoon = water and t.get("water") == "lagoon"
            is_river = (water and t.get("water") in ("river", "riverbank")) or t.get("waterway") == "riverbank"
            lake = is_lake(t)
            if k is None and not is_lagoon and not is_river and not lake:
                continue
            rings = []
            for outer in o.outer_rings():
                rings.append([P(outer)] + [P(inner) for inner in o.inner_rings(outer)])
            if k is not None and not (o.from_way() and k == KINDS.index("built")):
                for poly in rings:
                    for r in poly:
                        if len(r) >= 2:
                            shore.append((k, r))
            if is_lagoon:
                lagoons.append((t.get("name:vi") or t.get("name") or "", rings))
            if is_river:
                river.extend(rings)
            if lake:
                lakes.append((t.get("name:vi") or t.get("name") or "", rings))
        elif o.is_way() and not o.is_closed():
            k = kind_of(t)
            if k is not None:
                xy = P(o.nodes)
                if len(xy) >= 2:
                    shore.append((k, xy))
        elif o.is_way() and t.get("man_made") in LINE_BUILT:  # (closed moles and dykes are lines too)
            xy = P(o.nodes)
            if len(xy) >= 2:
                shore.append((KINDS.index("built"), xy))
    return shore, lagoons, river, lakes, pbf.name


def coast_kinds(W, wd, shore, gmw):
    grid, water = W.grid, wd["water"]
    sea = lambda j: j >= 0 and water[j] in (1, 2)
    coastal = {i for i in range(grid.size) if not water[i] and W.land(i) and any(sea(j) for j in grid.neighbours(i))}
    centre = lambda i: grid.center(*grid.col_row(i))
    near = coastal | {j for i in coastal for j in grid.neighbours(i)}
    length = defaultdict(Counter)  # cell → kind → samples
    for k, xy in shore:
        for x, y in densify(xy):
            c = grid.cell_at(x, y)
            if c not in near:
                continue
            cand = [j for j in [c, *grid.neighbours(c)] if j in coastal]
            if not cand:
                continue
            j = min(cand, key=lambda q: math.dist(centre(q), (x, y)))
            length[j][k] += 1
    cells, kinds, osm = [], [], 0
    for i in sorted(coastal):
        best = length[i].most_common(1)
        if best and best[0][1] * STEP * 0.2 >= OSM_MIN_KM:
            k = best[0][0]
            osm += 1
        else:
            k = fallback_kind(i, wd, gmw)
        cells.append(i)
        kinds.append(k)
    return cells, kinds, osm


def encode_rings(rings):
    """[outer, *holes] → the delta-encoded rings. A hole (an islet) the tolerance collapses is simplified finer instead of
    dropped (loop 2D r8: Hồ Hoàn Kiếm's Đảo Rùa, 527 m², the Turtle Tower's islet, was lost at 20 m); an outer ring
    that small goes."""
    out = []
    for k, r in enumerate(rings):
        for tol in (LAGOON_TOL, LAGOON_TOL / 2, LAGOON_TOL / 4)[: 3 if k else 1]:
            keep = dp(r, tol)
            q = np.round(r[keep] * Q).astype(np.int64)
            if len(keep) >= 4 and ring_area(q) > 0:
                break
        else:
            continue
        out.append(np.diff(q, axis=0, prepend=np.zeros((1, 2), np.int64)).ravel().tolist())
    return out


def ring_area(xy):
    x, y = xy[:, 0], xy[:, 1]
    return 0.5 * abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))


def areas(polys, min_km2):
    """[(name, [[outer, *holes], …])] → the encoded areas whose outer ring is min_km2 or more, largest first."""
    out = []
    for name, rings in polys:
        for poly in rings:
            km2 = ring_area(poly[0]) * 0.04
            if km2 < min_km2:
                continue
            enc = encode_rings(poly)
            if enc:
                out.append({"n": name, "a": round(km2, 2), "r": enc})
    out.sort(key=lambda o: -o["a"])
    return out


def river_widths(wd, river_polys):
    """Per world.json river, the width in metres at each vertex (-1: not measured)."""
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    px = RASTER_M / 200.0  # map units per raster pixel
    n = int(TILE / px)
    by_tile = defaultdict(list)
    for poly in river_polys:
        o = poly[0]
        if len(o) < 4:
            continue
        x0, y0 = o.min(axis=0)
        x1, y1 = o.max(axis=0)
        for tx in range(int(x0 // TILE), int(x1 // TILE) + 1):
            for ty in range(int(y0 // TILE), int(y1 // TILE) + 1):
                by_tile[(tx, ty)].append(poly)
    tiles = {}

    def wet(x, y):
        key = (int(x // TILE), int(y // TILE))
        m = tiles.get(key)
        if m is None:
            polys = by_tile.get(key)
            if not polys:
                m = tiles[key] = False
            else:
                tr = from_origin(key[0] * TILE, key[1] * TILE, px, -px)  # (y grows down: a positive row step)
                shapes = [({"type": "Polygon", "coordinates": [r.tolist() for r in p]}, 1) for p in polys]
                m = tiles[key] = rasterize(shapes, out_shape=(n, n), transform=tr, dtype="uint8")
        if m is False:
            return False
        c, r = int((x - key[0] * TILE) / px), int((y - key[1] * TILE) / px)
        return 0 <= r < n and 0 <= c < n and bool(m[r, c])

    out, measured, total = [], 0, 0
    for rv in wd["rivers"]:
        p = np.array(rv["pts"], dtype=np.float64).reshape(-1, 2)
        ws = []
        for k in range(len(p)):
            a, b = p[max(0, k - 1)], p[min(len(p) - 1, k + 1)]
            d = b - a
            L = float(np.hypot(*d)) or 1.0
            wv = width_along(wet, p[k, 0], p[k, 1], -d[1] / L, d[0] / L, px, SEARCH_M / 200.0, MAX_W_M / 200.0)
            ws.append(-1 if wv is None else wv * 200.0)
        sm = []
        for k in range(len(ws)):
            j = min(max(0, k - 1), max(0, len(ws) - 3))  # (three at an end too: a mouth's vertex in the wider river it
            win = [v for v in ws[j:j + 3] if v >= 0]  # joins read that river's width, the median of two kept half of it)
            sm.append(int(round(float(np.median(win)) / 10.0)) * 10 if ws[k] >= 0 and win else -1)
        measured += sum(v >= 0 for v in sm)
        total += len(sm)
        out.append(sm)
    return out, measured, total


def build():
    if not PBF_DIR.exists():
        print("    water2d: no OpenStreetMap extract (data/raw/big/h3_osm_vietnam): skipped")
        return
    W = World()
    wd = json.loads((ROOT / "web" / "data" / "world.json").read_text())
    flora = ROOT / "web" / "data" / "flora.json"
    gmw = {}
    if flora.exists():
        m = json.loads(flora.read_text()).get("mangroves") or {}
        gmw = dict(zip(m.get("cells", []), m.get("ha_2020", [])))
    shore, lagoons, river, lakes, pbf = read_osm(W)
    cells, kinds, osm = coast_kinds(W, wd, shore, gmw)
    lag, lak = areas(lagoons, LAGOON_MIN_KM2), areas(lakes, LAKE_MIN_KM2)
    widths, measured, total = river_widths(wd, river)
    counts = Counter(KINDS[k] for k in kinds)
    doc = {
        "version": 1, "kinds": KINDS, "q": Q, "rules": RULES,
        "sources": ["h3_osm_vietnam", "worldcover", "gmw_v3"], "osm_file": pbf,
        "coast": {"cells": cells, "kind": kinds},
        "lagoons": lag,
        "rivers": widths,
        "counts": {"coast": dict(counts), "coast_osm": osm, "coast_cells": len(cells), "lagoons": len(lag), "lakes": len(lak),
                   "river_vertices": total, "river_vertices_measured": measured},
    }
    write_web("water2d.json", doc)
    LAKES_FILE.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps({"version": 1, "q": Q, "rule": RULES["lakes"], "sources": ["h3_osm_vietnam"], "osm_file": pbf,
                       "lakes": lak}, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    LAKES_FILE.write_bytes(gzip.compress(body, 9, mtime=0))  # (deterministic: the CDN name is its hash)
    print(f"    water2d: {len(lak)} lakes → {LAKES_FILE.relative_to(ROOT)} ({LAKES_FILE.stat().st_size // 1024} kB)")
    print(f"    water2d: {len(cells):,} coastal hexes ({osm:,} from OpenStreetMap) {dict(counts)}; {len(lag)} lagoons; "
          f"river widths at {measured:,} of {total:,} vertices")


if __name__ == "__main__":
    build()
