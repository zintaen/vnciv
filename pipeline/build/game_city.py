"""City dioramas: one small JSON per prototype city (web/data/game/<id>.json) for the low-poly 3D city view, cut from
the OpenStreetMap extract (buildings, roads, water, parks, rail, stations, markets, landmarks), the atlas's
wonders.json and ETOPO1 relief, in local metres around a centre taken from an OSM feature.

    uv run --group h3 python -m pipeline.build.game_city     # not an ext_* builder: the normal build never runs it

Skips with a message when the extract (data/raw/big/h3_osm_vietnam/vietnam-261127.osm.pbf) is absent.
"""
from __future__ import annotations

import gzip
import json
import math
import re
import time
from collections import Counter
from functools import lru_cache

from ..fetch import RAW, ROOT
from ..geo import UNIT, MapProjection, R_EARTH_KM, TRUE_FRAME, scene_scale
from .. import osm_fixes
from .world import FRAME, MARGIN

PBF = RAW / "big" / "h3_osm_vietnam" / "vietnam-261127.osm.pbf"
GHSL_H = RAW / "big" / "game_ghsl_height_100m"
OSM_DATE = "2026-11-27"
OUT = ROOT / "web" / "data" / "game"
# A scene's budget: every house is kept, and a scene over it stops the build with its figure (nothing is cut).
# 2026-12-26, so that every house of a square is kept: MAX_GZ 350,000 -> 450,000 and MAX_BUILDINGS 25,000 -> 30,000
# (measured, Hà Nội: 409,820 B gzipped, 25,015 rows).
MAX_GZ = 450_000
MAX_BUILDINGS = 30_000
# Squares with figures of their own (gzipped bytes, buildings): for the square named, never a raised limit for all.
OWN = {
    # 2026-12-26: the best mapped of all (25,776 houses drawn by hand in OpenStreetMap); 33,864 rows, 523,001 B
    "quang-ngai": (550_000, 35_000),
    # 2026-12-26, until measured in the browser (GPU under 1.6 GB, memory under 3 GB): a 5 km square, 2.8 times the area of
    # the others, at the same density; 66,238 rows, 729,852 B
    "dn": (800_000, 70_000),
}


def budget(c):
    """→ (gzipped bytes, buildings) a city's scene may take."""
    return OWN.get(c["id"], (c.get("max_gz", MAX_GZ), MAX_BUILDINGS))


def over_budget(c, size, n):
    """→ why a scene of `size` gzipped bytes and `n` buildings is over its city's figures, or None."""
    max_gz, max_n = budget(c)
    if size > max_gz or n > max_n:
        return f"{c['id']}: {n:,} houses (cap {max_n:,}) take {size:,} B gzipped (cap {max_gz:,})"


def stop_if_over(cities):
    """The build ends here, with a non-zero code and nothing written, when a square is over its figures."""
    over = [c["over"] for c in cities if c.get("over")]
    if over:
        raise SystemExit("game_city: over the budget, nothing written (no house is cut to fit):\n    " + "\n    ".join(over))


LEVEL_M = 3.2
FLAT_M = 3.6  # blocks of flats: the middle of 156 OSM blocks with a height and storeys (3.6 on either half; 3.2 was 10 m off, this 8.3)
R_M = R_EARTH_KM * 1000

# id → names, the province (states.json), the half-size and the OSM way whose outline gives the centre
CITIES = [
    dict(id="hcm", name="TP. Hồ Chí Minh", name_en="Ho Chi Minh City", state_abbr="HCM", half_m=1500,
         centre_way=39514795, centre_from="OSM way 39514795 'Chợ Bến Thành' (amenity=marketplace, wikidata Q3232879): "
         "mean of its outline's vertices"),
    dict(id="hn", name="Hà Nội", name_en="Hanoi", state_abbr="HN", half_m=1500,
         centre_way=1582903218, centre_from="OSM way 1582903218, the outer ring of relation 198437 'Hồ Hoàn Kiếm' "
         "(natural=water, wikidata Q1151254): mean of its vertices"),
    dict(id="dn", name="Đà Nẵng", name_en="Da Nang", state_abbr="DNA", half_m=2500,
         half_note="2500 m rather than 1500 m so the square reaches the Mỹ Khê shore (OSM natural=coastline about "
         "2.1–2.3 km east of the origin) and still fits the size budget.",
         centre_way=694831926, centre_from="OSM way 694831926 'Cầu Rồng' (man_made=bridge, wikidata Q5305270): "
         "mean of its outline's vertices"),
]

# G2: every province. The 63 former provincial seats (cities.json) and the 2 archipelago scenes; the three above keep
# their OSM origins and ids. A seat that is one of the 34 provincial centres (the official merger map's trungtamhc)
# gets the bigger square and budget. 2026-12-26, so that no house of a small province's square is dropped:
# seat max_gz 150,000 -> 250,000 (the capped ones estimated at 155,000 to 180,000 B with every house).
SIZE = {"centre": dict(half_m=1500, max_gz=MAX_GZ), "seat": dict(half_m=1000, max_gz=250_000),
        "island": dict(half_m=1500, max_gz=120_000)}
KEEP_ID = {"SG": "hcm", "HN": "hn", "DN": "dn"}
# the archipelago scenes: the island whose name the archipelago bears in Vietnamese (places.json, Wikidata position)
ISLANDS = {"hoang_sa": ("hoang-sa", "Đảo Hoàng Sa", "DNA"), "truong_sa": ("truong-sa", "Đảo Trường Sa Lớn", "KHO")}
# Vietnam's sovereignty under foreign occupation (scene id → since): the structures OSM maps there were built by a
# foreign force during the occupation; the scene draws them flagged occupier_built (plain, no street life) and names
# only in Vietnamese, with an on-screen note (occupied_since)
OCCUPIED = {"hoang-sa": 1974}
OCCUPIER_RULE = "structures built by a foreign force during the occupation since 1974, as mapped in OpenStreetMap"


def slug(name):
    from ..admin import fold
    return re.sub(r"[^a-z0-9]+", "-", fold(name)).strip("-")


def province_centres():
    """{new province abbr: former province name whose seat is its administrative centre} from the official merger
    map's province table (sapnhap_bando_official co_bangbieu_<code>.txt, field trungtamhc: "giữ nguyên" = unchanged,
    "<former province> (cũ)" = that former province's seat)."""
    from ..admin import fold
    states = {fold(s["name"]).replace("tp. ", ""): s["abbr"] for s in json.loads((ROOT / "web/data/states.json").read_text())}
    out = {}
    for f in sorted((RAW / "sapnhap_bando_official").glob("co_bangbieu_*.txt")):
        p = json.loads(f.read_text().split(".synt.")[0])
        name = re.sub(r"^(thu do|tinh|thanh pho) ", "", fold(p["ten"]))
        abbr = states[name]
        c = p["trungtamhc"].strip()
        out[abbr] = None if fold(c) == "giu nguyen" else re.sub(r"\s*\(cũ\)$", "", c, flags=re.I)
    assert len(out) == 34, len(out)
    return out


def city_list():
    """→ [dict(id, name, name_en, kind: centre|seat|island, state_abbr, former, iso, lon, lat, centre_from, half_m,
    max_gz)] for the 63 former seats and the 2 archipelagos. Positions: cities.json (GeoNames seat), places.json
    (Wikidata island) back-projected from map units (0.1 unit ≈ 20 m); the three prototype cities keep CITIES."""
    from ..admin import fold
    proj = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)
    cities = json.loads((ROOT / "web/data/cities.json").read_text())
    centres = province_centres()
    norm = lambda s: fold(s).replace("tp. hcm", "tp. ho chi minh").replace("–", "-").replace(" - ", "-")
    centre_iso = {}
    for abbr, former in centres.items():
        hits = [c for c in cities if c["states"][0] == abbr and (norm(c["province_old"]) == norm(former) if former
                                                                 else len([d for d in cities if d["states"][0] == abbr]) == 1)]
        assert len(hits) == 1, (abbr, former, [h["name"] for h in hits])
        centre_iso[hits[0]["id"]] = abbr
    old = {c["id"]: c for c in CITIES}
    out = []
    for c in cities:
        kind = "centre" if c["id"] in centre_iso else "seat"
        cid = KEEP_ID.get(c["id"]) or slug(c["name"])
        if cid in old:
            o = old[cid]
            out.append(dict(id=cid, name=o["name"], name_en=o["name_en"], kind=kind, state_abbr=c["states"][0],
                            former=c["province_old"], iso=c["id"], half_m=o["half_m"], max_gz=MAX_GZ,
                            centre_way=o["centre_way"], centre_from=o["centre_from"], half_note=o.get("half_note")))
            continue
        lon, lat = proj.inverse(c["x"], c["y"])
        out.append(dict(id=cid, name=c["name"], name_en=None, kind=kind, state_abbr=c["states"][0],
                        former=c["province_old"], iso=c["id"], lon=lon, lat=lat, **SIZE[kind],
                        centre_from=f"the seat of former {c['province_old']} province as placed in the atlas's "
                        f"cities.json (GeoNames populated place, map units {c['x']}, {c['y']})"))
    places = json.loads((ROOT / "web/data/places.json").read_text())
    for g, (cid, island, abbr) in ISLANDS.items():
        p = next(i for i in places["islands"] if i["name"] == island and i["group"] == g)
        arch = next(a for a in places["archipelagos"] if a["id"] == g)
        lon, lat = proj.inverse(p["x"], p["y"])
        out.append(dict(id=cid, name=arch["name"], name_en=None, kind="island", state_abbr=abbr, former=None,
                        iso=None, island=island, island_en=p.get("en"), lon=lon, lat=lat, **SIZE["island"],
                        centre_from=f"{island} at its Wikidata coordinates as placed in the atlas's "
                        f"places.json (map units {p['x']}, {p['y']})"))
    ids = [c["id"] for c in out]
    assert len(set(ids)) == len(ids) == 65, ids
    assert sum(c["kind"] == "centre" for c in out) == 34
    return out


ROAD_CLS = {"motorway": 0, "trunk": 0, "motorway_link": 0, "trunk_link": 0, "primary": 1, "primary_link": 1,
            "secondary": 2, "secondary_link": 2, "tertiary": 3, "tertiary_link": 3, "residential": 4,
            "unclassified": 4, "living_street": 4, "road": 4, "pedestrian": 5}
AREA_TAGS = [("natural", "water"), ("waterway", "riverbank"), ("water", "river"), ("water", "lake"),
             ("leisure", "park"), ("leisure", "garden"), ("landuse", "grass"), ("landuse", "recreation_ground"),
             ("natural", "reef")]
LM_TAGS = [("tourism", "museum"), ("tourism", "attraction"), ("historic", "monument"), ("historic", "memorial"),
           ("amenity", "place_of_worship")]
MAX_LANDMARKS = 25
METRO_NEAR_M = 150
EDGE_M = 600  # the ground drawn past a square's edge (web/js/ext/game/systems/ground.js: size = 2 H + 1200)
ISLANDS_DATE = "2026-11-29"
NUM = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(?:m)?\s*$")


# --- pure helpers (tests/test_game_city.py) ---------------------------------------------------------------------------
def num(v):
    """'12', '12 m', '12.5m' → float; anything else (feet, ranges, text) → None."""
    m = NUM.match(v or "")
    return float(m.group(1)) if m else None


def long_m(ll):
    k = math.cos(math.radians(ll[0][1])) * 111320
    return sum(math.hypot((b[0] - a[0]) * k, (b[1] - a[1]) * 110574) for a, b in zip(ll, ll[1:]))


def deep(t, m):
    """A road's tunnel, m metres of it, 300 and more (under a river, through a hill): nothing of it is on the ground. A short underpass
    stays drawn at the surface: the scenes have no cutting for it."""
    return t.get("tunnel") not in (None, "no", "building_passage", "covered") and m >= 300


def rail_kind(t):
    """→ 0 (surface rail) | 1 (above-ground metro/light/monorail) | None (ignored: service track or underground tunnel)."""
    rw = t.get("railway")
    if rw not in ("rail", "subway", "light_rail", "monorail") or t.get("service"):
        return None
    if t.get("tunnel") in ("yes", "building_passage"):
        return None
    try:
        if float(str(t.get("layer", "0")).split(";")[0]) < 0:
            return None
    except ValueError:
        pass
    return 0 if rw == "rail" else 1


def height_dm(tags):
    """→ (decimetres, src): OSM height (m) first (src 1), else building:levels × LEVEL_M or FLAT_M (src 2), else (0, 0)."""
    h = num(tags.get("height"))
    if h is not None and h > 0:
        return round(h * 10), 1
    lv = num(tags.get("building:levels"))
    if lv is not None and lv > 0:
        return round(lv * (FLAT_M if tags.get("building") in ("apartments", "dormitory") else LEVEL_M) * 10), 2
    return 0, 0


def ghsl_heights(lonlat):
    """GHS-BUILT-H 2018 average net building height (m) of the 100 m cell holding each (lon, lat); None where the
    tiles are absent, the point falls outside them, or the cell has no value (nodata, or 0 = no building)."""
    import rasterio
    from rasterio.warp import transform
    from ..sources_game import GHSL_H_TILES
    out = [None] * len(lonlat)
    if not lonlat:
        return out
    xs, ys = transform("EPSG:4326", "ESRI:54009", [p[0] for p in lonlat], [p[1] for p in lonlat])
    for t in GHSL_H_TILES:
        name = f"GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_54009_100_V1_0_{t}"
        z = GHSL_H / f"{name}.zip"
        if not z.exists():
            continue
        with rasterio.open(f"zip://{z}!/{name}.tif") as r:
            b = r.bounds
            idx = [i for i, (x, y) in enumerate(zip(xs, ys)) if out[i] is None and b.left <= x < b.right
                   and b.bottom < y <= b.top]
            for i, v in zip(idx, r.sample([(xs[i], ys[i]) for i in idx])):
                v = float(v[0])
                if v > 0 and v != r.nodata:
                    out[i] = v
    return out


def rdp(pts, eps):
    """Douglas-Peucker on a list of (x, y)."""
    if len(pts) < 3:
        return list(pts)
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy)
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dx * (ay - py) - dy * (ax - px)) / L if L else math.hypot(px - ax, py - ay)
            if d > best:
                best, bi = d, i
        if best > eps:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def simplify_ring(ring, eps):
    """Closed ring without the repeated vertex → simplified, rounded, without repeats; None if degenerate."""
    if len(ring) < 3:
        return None
    # split at the vertex farthest from the first so both halves keep their shape, and at the ends of a cut to a courtyard (keyhole)
    far = max(range(len(ring)), key=lambda i: (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2)
    seen = Counter(ring)
    at = sorted({0, far, *(i for i, q in enumerate(ring) if seen[q] > 1)}) + [len(ring)]
    pts = [q for i, j in zip(at, at[1:]) for q in rdp([*ring, ring[0]][i:j + 1], eps)[:-1]]
    out = []
    for x, y in pts:
        p = (round(x), round(y))
        if not out or out[-1] != p:
            out.append(p)
    while len(out) > 1 and out[0] == out[-1]:
        out.pop()
    if len(out) < 3 or abs(area(out)) < 1:
        return None
    return out


def keyhole(outer, holes):
    """A ring and the holes in it as one ring: each hole joined by a cut of no width (there and back) between two vertices that see
    each other. Its area, a point's being inside and its triangles come out as with the holes."""
    ring, left = list(outer), [h if (area(h) < 0) != (area(outer) < 0) else h[::-1] for h in holes]
    while left:
        i, k, j = _cut(ring, left)
        h = left.pop(k)
        ring = ring[:i + 1] + h[j:] + h[:j + 1] + ring[i:]
    return ring


def _cut(ring, left):
    """(i, k, j): the shortest cut from ring[i] to left[k][j] that crosses no wall, else the shortest one. A vertex bears one cut
    (more of them confuse the roof's triangles). Looked for in growing circles: every pair of a bank with a thousand holes, sorted
    for each of them, took hours."""
    import numpy as np
    R = np.array(ring, float)
    H = np.array([q for h in left for q in h], float)
    of = [(k, j) for k, h in enumerate(left) for j in range(len(h))]
    A, B = (np.array([p for r in (ring, *left) for p in (r if n == 0 else r[1:] + r[:1])], float) for n in (0, 1))
    once = Counter(ring)
    free = np.array([n for n, p in enumerate(ring) if once[p] < 2], np.int64)
    free = free[np.argsort(R[free, 0], kind="stable")]
    xs = R[free, 0]
    span = float(np.ptp(np.concatenate([R, H]), axis=0).max()) or 1.0
    turn = lambda a, b, c: (b[..., 0] - a[..., 0]) * (c[..., 1] - a[..., 1]) - (b[..., 1] - a[..., 1]) * (c[..., 0] - a[..., 0])  # noqa: E731
    r, shortest = span / 1024, None
    while True:
        wide = r * (1 + 1e-9)
        lo, hi = np.searchsorted(xs, H[:, 0] - wide, "left"), np.searchsorted(xs, H[:, 0] + wide, "right")
        n = hi - lo
        at = np.repeat(np.arange(len(H)), n)
        i = free[np.arange(n.sum()) - np.repeat(np.cumsum(n) - n - lo, n)]
        near = np.hypot(*(R[i] - H[at]).T) <= wide
        got = sorted((math.dist(ring[a], left[of[b][0]][of[b][1]]), a, *of[b]) for a, b in zip(i[near].tolist(), at[near].tolist()))
        for d, a, k, j in got:
            if d > r:
                break
            shortest = shortest or (a, k, j)
            p, q = R[a], np.array(left[k][j], float)
            if not np.any((turn(p, q, A) * turn(p, q, B) < 0) & (turn(A, B, p) * turn(A, B, q) < 0)):
                return a, k, j
        if r > 2 * span:
            return shortest
        r *= 4


@lru_cache(1)
def building_relations():
    """OSM's buildings drawn as relations, their courtyards as holes → ([(-relation id, tags, keyhole ring), …], the vertex sets of
    their outer rings: a way that is one of these and tagged as a building too is the same house a second time)."""
    import osmium
    out, same, F = [], set(), osmium.filter.KeyFilter("building")
    ll = lambda r: [(n.lon, n.lat) for n in r if n.location.valid()][:-1]  # noqa: E731
    for o in osmium.FileProcessor(str(PBF)).with_locations().with_areas(F).with_filter(F):
        if not o.is_area() or o.from_way() or o.tags.get("building") == "no":
            continue
        for r in o.outer_rings():
            ring = ll(r)
            if len(ring) < 3:
                continue
            k = 110600.0 ** 2 * math.cos(math.radians(ring[0][1]))
            same.add(frozenset(ring))
            out.append((-o.orig_id(), {**dict(o.tags), "@d": f"{o.timestamp:%Y-%m}"}, keyhole(ring, [h for h in map(ll, o.inner_rings(r)) if len(h) > 2 and abs(area(h)) * k > COURT_M2])))
    return out, same


COURT_M2 = 12  # a smaller hole (a light well) is roofed over


def share_in(a, b, n=8):
    """The share of ring a that lies in ring b (n x n points over a's box; even-odd, so a courtyard is outside)."""
    import numpy as np
    A = np.array(a, float)
    (x0, y0), (x1, y1) = A.min(0), A.max(0)
    k = (np.arange(n) + .5) / n
    x, y = (v.ravel() for v in np.meshgrid(x0 + k * (x1 - x0), y0 + k * (y1 - y0)))

    def inside(R):
        P, Q = R[:, :, None], np.roll(R, 1, 0)[:, :, None]
        with np.errstate(divide="ignore", invalid="ignore"):
            return (((P[:, 1] > y) != (Q[:, 1] > y)) & (x < (Q[:, 0] - P[:, 0]) * (y - P[:, 1]) / (Q[:, 1] - P[:, 1]) + P[:, 0])).sum(0) % 2 == 1
    m = inside(A)
    return float(inside(np.array(b, float))[m].mean()) if m.any() else 0.


def bbox_iou_new(have, cand, cut=0.3):
    """Indices of cand rings that stand on no ring of `have` (local metres): no bounding boxes with an IoU over cut, and neither ring
    with over half of itself in the other."""
    if not have:
        return list(range(len(cand)))
    import numpy as np
    B = np.array([(min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r)) for r in have])
    size = (B[:, 2] - B[:, 0]) * (B[:, 3] - B[:, 1])
    out = []
    for k, r in enumerate(cand):
        x0, y0, x1, y1 = min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r)
        ix = np.clip(np.minimum(B[:, 2], x1) - np.maximum(B[:, 0], x0), 0, None)
        iy = np.clip(np.minimum(B[:, 3], y1) - np.maximum(B[:, 1], y0), 0, None)
        inter, own = ix * iy, (x1 - x0) * (y1 - y0)
        if (inter / np.maximum(size + own - inter, 1e-9) > cut).any():
            continue
        if not any(share_in(r, have[j]) > .5 or share_in(have[j], r) > .5 for j in np.flatnonzero(inter > .3 * np.minimum(size, own))):
            out.append(k)
    return out


def simplify_line(line, eps):
    out = []
    for x, y in rdp(line, eps):
        p = (round(x), round(y))
        if not out or out[-1] != p:
            out.append(p)
    return out if len(out) >= 2 else None


ROAD_EPS = 0.3  # m: Douglas-Peucker of the road axes; with the decimetre below an axis stays within 0.4 m of OSM's


def dm(v):
    """Metres to the decimetre, a whole number without its ".0"."""
    v = round(v, 1)
    return int(v) if v == int(v) else v


def road_line(line, joints=(), eps=ROAD_EPS):
    """A road axis simplified to eps with its points in `joints` (the nodes it shares with other ways) kept where they
    are → [(x, y)] to the decimetre, or None."""
    cuts = [0] + [i for i in range(1, len(line) - 1) if line[i] in joints] + [len(line) - 1]
    out = []
    for a, b in zip(cuts, cuts[1:]):
        for x, y in rdp(line[a:b + 1], eps):
            p = (dm(x), dm(y))
            if not out or out[-1] != p:
                out.append(p)
    return out if len(out) >= 2 else None


def area(ring):
    return sum(ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1] for i in range(len(ring))) / 2


def clip_ring(ring, H):
    """Sutherland-Hodgman against the square [-H, H]²."""
    return clip_box(ring, -H, -H, H, H)


def clip_box(ring, x0, y0, x1, y1):
    """Sutherland-Hodgman against the box [x0, x1] × [y0, y1]."""
    for axis, sign, edge in ((0, 1, x1), (0, -1, x0), (1, 1, y1), (1, -1, y0)):
        inside = lambda p: sign * p[axis] <= sign * edge
        out = []
        for i, cur in enumerate(ring):
            prev = ring[i - 1]
            if inside(cur) != inside(prev):
                t = (edge - prev[axis]) / (cur[axis] - prev[axis])
                out.append((prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])))
            if inside(cur):
                out.append(cur)
        ring = out
        if not ring:
            return []
    return ring


def clip_line(line, H):
    """Liang-Barsky per segment → list of pieces inside [-H, H]²."""
    pieces, cur = [], []
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        dx, dy = x1 - x0, y1 - y0
        t0, t1, ok = 0.0, 1.0, True
        for p, q in ((-dx, x0 + H), (dx, H - x0), (-dy, y0 + H), (dy, H - y0)):
            if p == 0:
                if q < 0:
                    ok = False
                    break
            else:
                t = q / p
                if p < 0:
                    t0 = max(t0, t)
                else:
                    t1 = min(t1, t)
        if not ok or t0 > t1:
            if cur:
                pieces.append(cur); cur = []
            continue
        a = (x0, y0) if t0 == 0 else (x0 + t0 * dx, y0 + t0 * dy)  # exact ends, so pieces join
        b = (x1, y1) if t1 == 1 else (x0 + t1 * dx, y0 + t1 * dy)
        if not cur:
            cur = [a]
        elif cur[-1] != a:
            pieces.append(cur); cur = [a]
        cur.append(b)
        if t1 < 1:
            pieces.append(cur); cur = []
    if cur:
        pieces.append(cur)
    return [p for p in pieces if len(p) >= 2]


def _s(p, H):
    """Clockwise position along the square's boundary, from the top-left corner."""
    x, y = p
    e = H * 1e-6 + 1e-6
    if abs(y - H) <= e:
        return x + H
    if abs(x - H) <= e:
        return 2 * H + (H - y)
    if abs(y + H) <= e:
        return 4 * H + (H - x)
    return 6 * H + (y + H)


def sea_rings(pieces, H):
    """Clipped coastline pieces (land on the left, sea on the right, as OSM draws natural=coastline) whose ends lie on
    the square's edge → the sea polygons: each piece, then clockwise along the edge to the next piece's start."""
    e = H * 1e-6 + 1e-6
    on = lambda p: max(abs(p[0]), abs(p[1])) >= H - e
    ps = [p for p in pieces if on(p[0]) and on(p[-1])]
    if not ps:
        return []
    starts = sorted((_s(p[0], H), i) for i, p in enumerate(ps))
    corners = [(0, (-H, H)), (2 * H, (H, H)), (4 * H, (H, -H)), (6 * H, (-H, -H))]
    used, rings = set(), []
    for first in range(len(ps)):
        if first in used:
            continue
        ring, cur = [], first
        while cur not in used:
            used.add(cur)
            ring += ps[cur]
            s_out = _s(ps[cur][-1], H)
            nxt = next(((s, i) for s, i in starts if s > s_out), starts[0])
            s_in = nxt[0] if nxt[0] > s_out else nxt[0] + 8 * H
            ring += [c for s, c in corners + [(s + 8 * H, c) for s, c in corners] if s_out < s < s_in]
            cur = nxt[1]
        rings.append(ring)
    return rings


def sea_and_isles(pieces, H, at_sea=False):
    """The coast's clipped pieces in a square → (its sea polygons, the islands wholly inside it, land again). at_sea: a square no
    coast runs through that lies seaward of the coast (seaward()); with islets alone in it, it is sea as well."""
    pieces = [list(map(tuple, p)) for p in pieces]
    for p in pieces[:]:  # an island whose ring begins inside the square comes in two pieces: the one that ends there runs on in the other
        q = next((q for q in pieces if q is not p and q[0] == p[-1]), None) if p[0] != p[-1] else None
        if q:
            q[:0] = p[:-1]
            pieces = [r for r in pieces if r is not p]
    full, sea = [(-H, -H), (H, -H), (H, H), (-H, H)], sea_rings(pieces, H)
    turn = lambda p: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:]))
    isles = [p[:-1] for p in pieces if len(p) > 3 and p[0] == p[-1] and turn(p) > 0]
    return ([full] if not sea and (at_sea or isles) else sea), isles


def seaward(L, X, Y, squares, size, reach=40_000, step=50):
    """Which of the squares (i, j), size metres wide and without a coast in them, lie on the sea's side of it, the right of its lines
    (L: Lines, X, Y in metres, y up): each by the nearest point of the coast, at a corner by both its sides. Farther than reach: land."""
    import numpy as np
    a = np.ones(len(X), bool)
    a[L.off[1:] - 1] = False
    a = np.flatnonzero(a)
    if not len(a) or not len(squares):
        return set()
    dx, dy = X[a + 1] - X[a], Y[a + 1] - Y[a]
    w = np.maximum(np.hypot(dx, dy), 1e-9)
    tx, ty = np.zeros((2, len(X)))  # the way along the coast at every vertex: that of both its sides (a ring's ends are one corner)
    for at in (a, a + 1):
        np.add.at(tx, at, dx / w)
        np.add.at(ty, at, dy / w)
    first, last = L.off[:-1], L.off[1:] - 1
    ring = (X[first] == X[last]) & (Y[first] == Y[last])
    for t in (tx, ty):
        t[first[ring]] = t[last[ring]] = t[first[ring]] + t[last[ring]]
    n = np.maximum(1, np.ceil(w / step)).astype(int) - 1  # points between two vertices
    i = np.repeat(np.arange(len(a)), n)
    k = (np.arange(len(i)) - np.repeat(np.cumsum(n) - n, n) + 1) / (n[i] + 1)
    P = np.r_[np.c_[X, Y], np.c_[X[a][i] + dx[i] * k, Y[a][i] + dy[i] * k]]
    D = np.r_[np.c_[tx, ty], np.c_[dx[i], dy[i]]]
    q = (np.array(squares, float) + .5) * size
    bins, out = {}, set()  # the coast by cells of its reach: a square's nearest point within it lies in its own cell or one beside it
    for c, k in zip(np.floor(P / reach).astype(int).tolist(), range(len(P))):
        bins.setdefault(tuple(c), []).append(k)
    mine = {}
    for c, k in zip(np.floor(q / reach).astype(int).tolist(), range(len(q))):
        mine.setdefault(tuple(c), []).append(k)
    for (u, v), own in mine.items():
        near = np.array([k for e in (-1, 0, 1) for f in (-1, 0, 1) for k in bins.get((u + e, v + f), ())], int)
        for k in own if len(near) else ():
            d = q[k] - P[near]
            m = np.hypot(*d.T).argmin()
            t = D[near[m]]
            if math.hypot(*d[m]) < reach and t[0] * d[m][1] - t[1] * d[m][0] < 0:
                out.add(tuple(squares[k]))
    return out


SAME = .7  # of the ground two outlines cover together


def mapped_twice(L, X, Y):
    """OpenStreetMap's houses (L: Lines of rings, attr their tags; X, Y in metres) drawn twice over the same ground → the ones that go:
    of two that cover SAME of it, unless both carry a height of their own (a base and its tower), the one without, else the older."""
    import numpy as np
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    n, by, out = len(L.off) - 1, {}, set()
    if not n:
        return out
    at = L.off[:-1]
    B = np.stack([np.minimum.reduceat(X, at), np.minimum.reduceat(Y, at), np.maximum.reduceat(X, at), np.maximum.reduceat(Y, at)], 1).tolist()
    for f, (x0, y0, x1, y1) in enumerate(B):
        by.setdefault((int((x0 + x1) // 400), int((y0 + y1) // 400)), []).append(f)  # (cells of 200 m by the box's middle)
    tall = lambda t: bool(t.get("height") or t.get("building:levels"))  # noqa: E731
    for f, (x0, y0, x1, y1) in enumerate(B):
        c, S = (int((x0 + x1) // 400), int((y0 + y1) // 400)), (x1 - x0) * (y1 - y0)
        for h in (h for u in (-1, 0, 1) for v in (-1, 0, 1) for h in by.get((c[0] + u, c[1] + v), ()) if h > f):
            a0, b0, a1, b1 = B[h]
            w, t = min(x1, a1) - max(x0, a0), min(y1, b1) - max(y0, b0)
            if w <= 0 or t <= 0 or w * t < (SAME - .15) * (S + (a1 - a0) * (b1 - b0) - w * t) or f in out or h in out:
                continue
            e = max(max(x1, a1) - min(x0, a0), max(y1, b1) - min(y0, b0)) / 150
            g = [rasterize([({"type": "Polygon", "coordinates": [[*zip(X[i:j].tolist(), Y[i:j].tolist()), (X[i], Y[i])]]}, 1)], out_shape=(151, 151),
                           transform=from_origin(min(x0, a0), max(y1, b1), e, e), dtype="uint8") for i, j in ((L.off[q], L.off[q + 1]) for q in (f, h))]
            p, q = L.attr[f] or {}, L.attr[h] or {}
            if (g[0] & g[1]).sum() < SAME * (g[0] | g[1]).sum() or (tall(p) and tall(q)):
                continue
            out.add(min((f, h), key=lambda k: (tall(L.attr[k] or {}), (L.attr[k] or {}).get("@d", ""), k)))
    return out


def flat(rows):
    return [v for p in rows for v in p]


# --- the extract -------------------------------------------------------------------------------------------------------
def centres(cities):
    """The cities with a centre_way (the three prototypes) → lon/lat = the mean of that OSM way's vertices."""
    import osmium
    want = {c["centre_way"]: c for c in cities if c.get("centre_way")}
    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
          .with_filter(osmium.filter.IdFilter(list(want))))
    for o in fp:
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) > 1 and ll[0] == ll[-1]:
            ll = ll[:-1]
        want[o.id]["lon"] = sum(p[0] for p in ll) / len(ll)
        want[o.id]["lat"] = sum(p[1] for p in ll) / len(ll)
    for c in want.values():
        if "lon" not in c:
            raise SystemExit(f"game_city: centre way {c['centre_way']} not in the extract")


def tagget(tags, *keys):
    return {k: tags.get(k) for k in keys if tags.get(k) is not None}


GRID = 0.05  # degrees: the box index cell (a box is at most ~0.03° across)


def water_past(areas, coast, H):
    """The real water of the strip of ground past a square's edge (EDGE_M wide): the mapped water areas, and the sea (its
    coastline closed along the strip's outer edge) → (their pieces on the four sides, the islands' pieces, land over them)."""
    B = H + EDGE_M
    sea, isles = sea_and_isles([p for line in coast for p in clip_line(line, B)], B)
    sides = ((-B, H, B, B), (-B, -B, B, -H), (H, -H, B, H), (-B, -H, -H, H))
    cut = lambda rings: [flat(r) for ring in rings for box in sides for p in [clip_box(ring, *box)] if len(p) >= 3
                         for r in [simplify_ring(p, 1.0)] if r]
    return cut(areas + sea), cut(isles)


def boxes_of(cities, pad_m=300):
    out = []
    for c in cities:
        dlat = (c["half_m"] + pad_m) / R_M * 180 / math.pi
        dlon = dlat / math.cos(math.radians(c["lat"]))
        out.append((c["lon"] - dlon, c["lat"] - dlat, c["lon"] + dlon, c["lat"] + dlat))
    return out


def box_index(boxes):
    """{(i, j) grid cell: [box index]} so a point is tested only against the boxes near it."""
    idx = {}
    for k, (a, b, c, d) in enumerate(boxes):
        for i in range(math.floor(a / GRID), math.floor(c / GRID) + 1):
            for j in range(math.floor(b / GRID), math.floor(d / GRID) + 1):
                idx.setdefault((i, j), []).append(k)
    return idx


def read(cities, path=PBF):
    """One pass over an OSM file → per city the raw features (lon/lat) of the loose box around it."""
    import osmium
    boxes = boxes_of(cities, pad_m=EDGE_M + 100)  # (the water past the edge too: water_past)
    idx = box_index(boxes)
    for c in cities:
        c["raw"] = {k: [] for k in ("buildings", "roads", "ground", "areas", "rivers", "rail", "metro", "coast", "points")}

    def hits(ll):
        out = set()
        for lon, lat in ll:
            for i in idx.get((math.floor(lon / GRID), math.floor(lat / GRID)), ()):
                a, b, cc, d = boxes[i]
                if a <= lon <= cc and b <= lat <= d:
                    out.add(i)
        return out

    keys = ("building", "highway", "waterway", "railway", "natural", "amenity", "tourism", "historic", "public_transport",
            "water", "leisure", "landuse")
    fp = (osmium.FileProcessor(str(path)).with_locations().with_areas(osmium.filter.TagFilter(*AREA_TAGS))
          .with_filter(osmium.filter.KeyFilter(*keys)))
    for o in fp:
        t = o.tags
        if o.is_node():
            if not is_point(t):
                continue
            ll = [(o.location.lon, o.location.lat)]
            for i in hits(ll):
                cities[i]["raw"]["points"].append((dict(t), ll))
            continue
        if o.is_area():
            if not any(t.get(k) == v for k, v in AREA_TAGS):
                continue
            rings = [[(n.lon, n.lat) for n in r if n.location.valid()] for r in o.outer_rings()]
            for i in hits([p for r in rings for p in r]):
                for r in rings:
                    cities[i]["raw"]["areas"].append((tagget(t, *(k for k, _ in AREA_TAGS)), r))
            continue
        if not o.is_way():
            continue
        if str(o.id) in osm_fixes.FIX["tags"]:
            t = osm_fixes.tags(o.id, dict(t))
        b, hw, ww, rw = t.get("building"), t.get("highway"), t.get("waterway"), t.get("railway")
        coast = t.get("natural") == "coastline"
        point = is_point(t)
        if (b in (None, "no") and hw not in ROAD_CLS and ww not in ("river", "canal")
                and rw not in ("rail", "subway", "light_rail", "monorail") and not coast and not point):
            continue
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) < 2:
            continue
        if hw in ROAD_CLS:
            ll = osm_fixes.line(o.id, ll)
        hs = hits(ll)
        if not hs:
            continue
        for i in hs:
            raw = cities[i]["raw"]
            if b not in (None, "no") and ll[0] == ll[-1]:
                raw["buildings"].append((osm_fixes.tower(o.id, {"@": o.id, "@d": f"{o.timestamp:%Y-%m}", **tagget(t, "building", "height", "building:levels")}), ll[:-1]))
            if hw in ROAD_CLS and t.get("area") != "yes" and not deep(t, long_m(ll)):  # (a square's outline is no street: as core_roads and the tiles)
                raw["roads"].append((ROAD_CLS[hw], ll))
                if ROAD_CLS[hw] <= 4 and t.get("bridge") in (None, "no") and t.get("tunnel") in (None, "no"):  # (a street on the ground, in water: land under it)
                    raw["ground"].append((ROAD_CLS[hw], ll))
            if ww in ("river", "canal"):
                raw["rivers"].append((num(t.get("width")) or 0, ll))
            rk = rail_kind(t)
            if rk is not None:
                raw["rail"].append((rk, ll))
            if rw in ("subway", "light_rail", "monorail") and not t.get("service"):
                raw["metro"].append(ll)  # (tunnels too: not drawn, but their stations are open)
            if coast:
                raw["coast"].append((o.nodes[0].ref, o.nodes[-1].ref, ll))
            if point:
                raw["points"].append((dict(t), ll[:-1] if ll[0] == ll[-1] and len(ll) > 1 else ll))
    rel, same = building_relations()
    for q in cities:
        c = q["raw"]
        c["buildings"] = [b for b in c["buildings"] if frozenset(b[1]) not in same]
    for rid, t, ll in rel:
        for i in hits(ll):
            cities[i]["raw"]["buildings"].append(({"@": rid, **tagget(t, "@d", "building", "height", "building:levels")}, ll))
    for _, t, ll in osm_fixes.ways():
        for i in hits(ll):
            cities[i]["raw"]["roads"].append((ROAD_CLS[t["highway"]], ll))


def is_point(t):
    return (t.get("railway") == "station" or t.get("amenity") in ("marketplace", "place_of_worship")
            or t.get("tourism") in ("museum", "attraction") or t.get("historic") in ("monument", "memorial"))


MS = RAW / "big" / "h3_ms_buildings"


def quadkey(lon, lat, z=9):
    """Bing Maps tile quadkey of a point (the Microsoft footprints are partitioned by level-9 quadkeys)."""
    s = math.sin(math.radians(lat))
    n = 2 ** z
    x = min(n - 1, int((lon + 180) / 360 * n))
    y = min(n - 1, int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n))
    return "".join(str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in range(z - 1, -1, -1))


SHIFT = ROOT / "data" / "interim" / "streets" / "ms" / "points3" / "outline_shift_checked.json.gz"
_SHIFT = None


def shifts():
    """The table of the outlines' shifts, read once."""
    global _SHIFT
    if _SHIFT is None:
        from ..outline_shift import Shift
        if not SHIFT.exists():
            raise SystemExit(f"{SHIFT} is missing: python -m pipeline.outline_shift points, then fit (its head says how)")
        _SHIFT = Shift(SHIFT)
    return _SHIFT


@lru_cache(1)
def houses_alone():
    return json.loads((ROOT / "pipeline" / "houses_alone.json").read_text())["rows"]


def stays(source, lon, lat, m=6):
    """A house named in pipeline/houses_alone.json (its rule): kept although the other source is used alone where it stands."""
    return any(r[0] == source and math.hypot((r[1] - lon) * 105e3, (r[2] - lat) * 111e3) < m for r in houses_alone())


def true_place(ring, source):
    """A Microsoft ("ms") or Google ("google") outline [(lon, lat)…] where it truly stands, or None where the other source is to be
    used alone: whole areas of both releases were drawn from images that lay metres off (pipeline/outline_shift.py measures them;
    the outline's middle picks the square). Every reader of the releases goes through here (game_streets, game_country; the far
    city reads their rows): the two sources are moved first and compared afterwards."""
    x, y = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
    me, mn, ge, gn, how = shifts().at(x, y)[:5]
    if how in ("ms", "google") and how != source:
        return ring if stays(source, x, y) else None
    e, n = (me, mn) if source == "ms" else (ge, gn)
    kx, ky = scene_scale("hcm", y)  # (WGS84 metres per degree)
    return [(a + e / kx, b + n / ky) for a, b in ring] if e or n else ring


def _ms_file(job):
    """One partition file → [(box index, height, ring)] of the footprints whose first vertex lies in one of the boxes."""
    path, boxes = job
    out = []
    with gzip.open(path, "rt") as f:
        for line in f:
            k = line.find("[[[")
            if k < 0:
                continue
            e = line.find("]", k)
            lon, lat = map(float, line[k + 3:e].split(","))
            hit = [i for i, (a, b, c, d) in boxes if a <= lon <= c and b <= lat <= d]
            if not hit:
                continue
            g = json.loads(line)
            ring = true_place([tuple(p) for p in g["geometry"]["coordinates"][0]], "ms")
            if ring is None:
                continue
            h = g["properties"].get("height", -1)
            for i in hit:
                out.append((i, h, ring))
    return out


def ms_footprints(cities):
    """Microsoft Global ML Building Footprints (h3_ms_buildings) of each city's box → c["ms"] = [(height, ring)]."""
    from multiprocessing import Pool
    boxes = boxes_of(cities, pad_m=0)
    jobs = {}
    for i, (a, b, c, d) in enumerate(boxes):
        for lon, lat in ((a, b), (a, d), (c, b), (c, d)):
            jobs.setdefault(quadkey(lon, lat), set()).add(i)
    for c in cities:
        c["ms"] = []
    work = [(MS / f"vn_{q}.csv.gz", [(i, boxes[i]) for i in sorted(ix)]) for q, ix in sorted(jobs.items())
            if (MS / f"vn_{q}.csv.gz").exists()]
    with Pool() as pool:
        for rows in pool.imap_unordered(_ms_file, work):
            for i, h, ring in rows:
                cities[i]["ms"].append((h, ring))
    for c in cities:  # a footprint straddling two partitions appears in both files: keep one
        seen, keep = set(), []
        for h, ring in c["ms"]:
            k = tuple(ring)
            if k not in seen:
                seen.add(k)
                keep.append((h, ring))
        c["ms"] = keep


def inside_ring(x, y, ring):
    """Even-odd point in polygon."""
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def ms_new(osm_rings, ms_rings, cell=25.0):
    """Indices of the Microsoft footprints that overlap no OSM building: neither the footprint's vertex mean lies in an
    OSM outline nor an OSM outline's vertex mean lies in the footprint (rings in local metres)."""
    grid = {}
    meta = []
    for k, r in enumerate(osm_rings):
        xs, ys = [p[0] for p in r], [p[1] for p in r]
        meta.append((sum(xs) / len(r), sum(ys) / len(r)))
        for i in range(math.floor(min(xs) / cell), math.floor(max(xs) / cell) + 1):
            for j in range(math.floor(min(ys) / cell), math.floor(max(ys) / cell) + 1):
                grid.setdefault((i, j), []).append(k)
    out = []
    for m, r in enumerate(ms_rings):
        xs, ys = [p[0] for p in r], [p[1] for p in r]
        cx, cy = sum(xs) / len(r), sum(ys) / len(r)
        cand = set()
        for i in range(math.floor(min(xs) / cell), math.floor(max(xs) / cell) + 1):
            for j in range(math.floor(min(ys) / cell), math.floor(max(ys) / cell) + 1):
                cand.update(grid.get((i, j), ()))
        if not any(inside_ring(cx, cy, osm_rings[k]) or inside_ring(*meta[k], r) for k in cand):
            out.append(m)
    return out


def chain(ways):
    """Coastline ways → lines joined end to start by node id (OSM keeps the direction: land left, sea right)."""
    by_start = {a: (a, b, ll) for a, b, ll in ways}
    ends = {b for _, b, _ in ways}
    out, seen = [], set()
    for a, b, ll in sorted(ways, key=lambda w: w[0] in ends):  # chain heads first
        if a in seen:
            continue
        line, cur = list(ll), (a, b, ll)
        seen.add(a)
        while cur[1] in by_start and cur[1] not in seen:
            cur = by_start[cur[1]]
            seen.add(cur[0])
            line += cur[2][1:]
        out.append(line)
    return out


def terrain(cities):
    """Copernicus 30m -> 90m bilinear elevation samples (n=31), with ETOPO1 fallback."""
    from .game_relief import DemSampler, RELIEF_N, city_grid_lonlat

    sampler = DemSampler()
    etopo_keys: set[tuple[int, int]] = set()
    plan = []
    for c in cities:
        lons, lats, step_cop, _, _ = city_grid_lonlat(c["lon"], c["lat"], c["half_m"], RELIEF_N)
        has30, has90 = sampler.has_cop_coverage(lons, lats)
        if has30 or has90:
            plan.append((c, RELIEF_N, step_cop, lons, lats))
        else:
            n = max(2, math.ceil(2 * c["half_m"] / 1852) + 1)
            lons_e, lats_e, step_e, _, _ = city_grid_lonlat(c["lon"], c["lat"], c["half_m"], n)
            plan.append((c, n, step_e, lons_e, lats_e))
            for lon, lat in zip(lons_e.tolist(), lats_e.tolist()):
                etopo_keys.add((round(lat * 60), round(lon * 60)))

    if etopo_keys:
        sampler._load_etopo(etopo_keys)
    for c, n, step, lons, lats in plan:
        z, srcs = sampler.sample_points(lons, lats)
        c["terrain"] = dict(n=n, step_m=round(step, 1), z=z)
        c["terrain_sources"] = srcs


def present_scenes():
    """{id: the scene as the site has it now}: the manifest's archive, and web/data's own file where there is one."""
    out = {}
    if MANIFEST.exists():
        arc = ARCHIVE_DIR / json.loads(MANIFEST.read_text())["archive"]["file"]
        if arc.exists():
            from pmtiles.reader import MmapSource, all_tiles  # (only here: a clean clone has neither the archive nor the module)
            with arc.open("rb") as f:
                for _, gz in all_tiles(MmapSource(f)):
                    d = json.loads(gzip.decompress(gz))
                    out[d["id"]] = d
    for sid in FALLBACK:
        p = OUT / f"{sid}.json"
        if p.exists():
            out[sid] = json.loads(p.read_text())
    return out


def build_city(c, wonders, proj, islands=()):
    import numpy as np
    from .h3grid import to_map
    H = c["half_m"]
    max_gz, max_n = budget(c)
    P = lambda ll: [((lon - c["lon"]) * c["kx"], (lat - c["lat"]) * c["ky"]) for lon, lat in ll]
    inside = lambda p: abs(p[0]) <= H and abs(p[1]) <= H
    raw = c["raw"]
    occ = OCCUPIED.get(c["id"])

    roads = []
    uses = Counter(p for _, ll in raw["roads"] for p in {tuple(q) for q in ll})
    joints = set(P([p for p, n in uses.items() if n > 1]))  # (the same node: the same coordinates)
    for cls, ll in raw["roads"]:
        for piece in clip_line(P(ll), H):
            s = road_line(piece, joints)
            if s:
                roads.append([cls] + flat(s))
    roads.sort(key=lambda r: r[0])
    # (the machine outlines are placed by the streets: house_places.py)
    streets = [r for r in roads if r[0] <= 4]
    from .game_heights import mosaic
    from .house_places import STEP, banks, mid_of, never_there, off_streets, outline_error, reclaimed, sheet_shifts, slabs, step_aside, street_faults
    R, covered = mosaic((c["lon"], c["lat"], c["kx"], c["ky"]), H, STEP, covered=True)
    placed = dict(shifted=0, cut=0, stepped_aside=0, doubles=0, why=dict(street=0, other_house=0, too_small=0), left_out=[], street_faults=[])

    def shifted(rings, mapped=()):
        out = []
        for r, (a, b) in zip(rings, sheet_shifts(R, H, rings, streets, mapped)):
            to = [(x + a, y + b) for x, y in r]
            if (a or b) and not (all(inside(p) for p in r) and not all(inside(p) for p in to)):  # (never out of the square by the move)
                placed["shifted"] += 1
                out.append(to)
            else:
                out.append(r)
        return out

    # buildings: every vertex inside the square; nearest first under the caps. bl rows: [dist, src, row, lonlat, ms]
    bl, n_osm, osm_rings, n_inside, n_sliver = [], 0, [], 0, 0
    for tags, ll in raw["buildings"]:
        pts = P(ll)
        if not any(inside(p) for p in pts):
            continue
        n_osm += 1
        osm_rings.append(pts)
        if not all(inside(p) for p in pts):
            continue
        n_inside += 1
        r = simplify_ring(pts, 1.0)
        if not r:
            n_sliver += 1  # (an outline that is no shape at 1 m)
            continue
        h, src = height_dm(tags)
        cx, cy = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
        bl.append([math.hypot(cx, cy), src, [h, src] + flat(r), (c["lon"] + cx / c["kx"], c["lat"] + cy / c["ky"]), 0, tags])
    # Microsoft footprints where OSM has no building (vertex-mean test both ways)
    left = left_out()  # (never there: the street build's list)
    ms_all = [(hh, P(ring[:-1] if ring[0] == ring[-1] else ring)) for hh, ring in c.get("ms", []) if tuple(round((min(v) + max(v)) / 2, 6) for v in zip(*ring)) not in left]
    ms_in = [(hh, pts) for hh, pts in ms_all if any(inside(p) for p in pts)]
    n_ms, n_ms_dup = len(ms_in), 0
    ms_in = [(hh, pts) for (hh, _), pts in zip(ms_in, shifted([pts for _, pts in ms_in], [mid_of(r) for r in osm_rings]))]
    placed["outline_error"] = outline_error([pts for _, pts in ms_in], osm_rings)
    fresh = set(ms_new(osm_rings, [pts for _, pts in ms_in]))
    mk = sorted(fresh)
    fresh = {mk[j] for j in bbox_iou_new(osm_rings, [ms_in[k][1] for k in mk])}  # (nor one mostly in an OSM house's box, as the tiles)
    n_ms_dup = n_ms - len(fresh)
    for k, (hh, pts) in enumerate(ms_in):
        if k not in fresh or not all(inside(p) for p in pts):
            continue
        r = simplify_ring(pts, 1.0)
        if not r:
            continue
        h, src = (round(hh * 10), 4) if hh and hh > 0 else (0, 0)
        cx, cy = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
        bl.append([math.hypot(cx, cy), src, [h, src] + flat(r), (c["lon"] + cx / c["kx"], c["lat"] + cy / c["ky"]), 1, None])
    from .h3grid import to_map
    n_g = 0
    if not occ:
        gx, gy = to_map(np.array(c["lon"]), np.array(c["lat"]))
        rows_g = google_rows(float(gx), float(gy), H)
        moved = shifted([list(zip(r[2::2], r[3::2])) for r in rows_g])
        rows_g = [r if ring[0] == (r[2], r[3]) else r[:2] + [round(v) for q in ring for v in q] for r, ring in zip(rows_g, moved)]
        # (found new beside OSM's and Microsoft's where they were drawn: asked again where they stand)
        theirs = osm_rings + [list(zip(b[2][2::2], b[2][3::2])) for b in bl if b[4]]
        new = sorted(bbox_iou_new(theirs, [list(zip(r[2::2], r[3::2])) for r in rows_g]))
        placed["doubles"] = len(rows_g) - len(new)
        rows_g = [rows_g[i] for i in new]
        for r in rows_g:
            if max(map(abs, r[2:])) > H:
                continue
            x, y = sum(r[2::2]) / (len(r) // 2 - 1), sum(r[3::2]) / (len(r) // 2 - 1)
            bl.append([math.hypot(x, y), r[1], r, (c["lon"] + x / c["kx"], c["lat"] + y / c["ky"]), 2, None])
            n_g += 1
    # what still stands on a street: cut back to its edge, or mostly on it left out; a street through a row of houses that two
    # sources see is the one at fault (the houses stay)
    machine = [b for b in bl if b[4]]
    rings = [list(zip(b[2][2::2], b[2][3::2])) for b in machine]
    ms_only = [i for i, b in enumerate(machine) if b[4] == 1]  # (no second witness: on the carriageway and unseen, it is not there)
    ghost, doubt = never_there(R, covered, H, [rings[i] for i in ms_only], rings, streets)
    lonlat = lambda q: [v for x, y in q for v in (round(c["lon"] + x / c["kx"], 6), round(c["lat"] + y / c["ky"], 6))]
    placed["not_there"] = [lonlat(rings[ms_only[i]]) for i in ghost]  # (the outlines, so that a newer source can bring one back)
    placed["street_or_house_wrong"] = [lonlat([mid_of(rings[ms_only[i]])]) for i in doubt]
    gone = {id(machine[ms_only[i]]) for i in ghost}
    bl = [b for b in bl if id(b) not in gone]
    machine = [b for b in machine if id(b) not in gone]
    rings = [list(zip(b[2][2::2], b[2][3::2])) for b in machine]
    res = off_streets(H, rings, streets)
    stays, faults = street_faults(R, H, rings, [i for i, x in enumerate(res) if x == [] and machine[i][4] == 1], streets)
    placed["street_faults"] = [[round(c["lon"] + x / c["kx"], 6), round(c["lat"] + y / c["ky"], 6)] for x, y in faults]
    gone_rows, rest = set(), []

    def put_at(b, ring):
        r = simplify_ring(ring, 1.0)
        if r and max(abs(v) for q in r for v in q) <= H:
            b[2][2:] = flat(r)
            return True
        return False

    for i, (b, x) in enumerate(zip(machine, res)):
        if x is None or i in stays:
            continue
        if x and put_at(b, x):
            placed["cut"] += 1
        else:
            rest.append(i)
    standing = [list(zip(b[2][2::2], b[2][3::2])) for b in bl if b[4] == 0] + [list(zip(b[2][2::2], b[2][3::2])) for i, b in enumerate(machine) if i not in set(rest)]
    for i, to in zip(rest, step_aside(R, H, [rings[i] for i in rest], standing, streets)):
        if isinstance(to, list) and put_at(machine[i], to):
            placed["stepped_aside"] += 1
        else:
            placed["why"]["too_small" if isinstance(to, list) else to] += 1
            gone_rows.add(id(machine[i]))
            x, y = mid_of(rings[i])
            placed["left_out"].append([round(c["lon"] + x / c["kx"], 6), round(c["lat"] + y / c["ky"], 6)])
    bl = [b for b in bl if id(b) not in gone_rows]
    bl.sort(key=lambda b: b[0])
    none = [b for b in bl if b[1] == 0]
    for b, v in zip(none, ghsl_heights([b[3] for b in none])):
        if v is not None:
            b[1] = 3
            b[2][:2] = [round(v * 10), 3]
    from .game_ghsl import debias_ghsl_buildings
    for b, deb in zip(bl, debias_ghsl_buildings([b[2] for b in bl], tags=[b[5] for b in bl])):
        b[2][0] = deb[0]
    from .game_heights import set_heights
    measured = set_heights(c["id"], dict(lat=c["lat"], lon=c["lon"]), [b[2] for b in bl])
    for b in bl:
        b[1] = b[2][1]
    # a narrow strip on a pavement that only one source shows (no height of its own, none in the raster) is no house
    thin = [b for b in bl if b[4] and b[1] in (0, 3)]
    off = {id(thin[i]) for i in slabs(H, [list(zip(b[2][2::2], b[2][3::2])) for b in thin], streets)}
    placed["slabs"] = [[round(b[3][0], 6), round(b[3][1], 6)] for b in thin if id(b) in off]
    bl = [b for b in bl if id(b) not in off]
    gone = unseen(c, [b[2] for b in bl])
    for b, g in zip(bl, gone):
        b.append(bool(g and (b[4] or b[5]["@d"] < "2023-07")))
    water, parks, reefs = [], [], []
    for tags, ll in raw["areas"]:
        r = clip_ring(P(ll), H)
        r = simplify_ring(r, 1.0) if len(r) >= 3 else None
        if not r:
            continue
        (reefs if tags.get("natural") == "reef" else parks if tags.get("leisure") or tags.get("landuse")
         else water).append(flat(r))
    lines = chain(raw["coast"])
    coast_pieces = [p for line in lines for p in clip_line(P(line), H)]
    for ring in sea_rings(coast_pieces, H):
        r = simplify_ring(ring, 1.0)
        if r:
            water.append(flat(r))
    # closed coastlines wholly inside the square: islands, drawn as land over the water
    land = []
    for line in lines:
        pts = P(line)
        if len(pts) > 3 and line[0] == line[-1] and all(inside(p) for p in pts):
            r = simplify_ring(pts[:-1], 1.0)
            if r:
                land.append(flat(r))
    edge = any(max(abs(p[0][0]), abs(p[0][1])) >= H * (1 - 1e-6) for p in coast_pieces)
    base = "sea" if land and not edge else "land"
    # water or sea where a mapped quarter stands (rivers too: Quy Nhơn's lagoon is mapped as one): the outline is older than the reclaimed ground, laid over it as land
    pairs = lambda f: list(zip(f[0::2], f[1::2]))  # noqa: E731
    houses = [pairs(b[2][2:]) for b in bl]
    on_ground = [(k, p) for k, ll in raw["ground"] for p in clip_line(P(ll), H)]
    reclaimed_list = []
    for outer, holes, street_m, k in reclaimed(H, [pairs(f) for f in water], [pairs(f) for f in land], [p for _, p in on_ground], houses):
        ring = simplify_ring(outer, 2.0)
        if not ring:
            continue
        land.append(flat(keyhole(ring, [h for h in (simplify_ring(h, 2.0) for h in holes) if h])))
        x, y = mid_of(ring)
        reclaimed_list.append(dict(at=[round(c["lon"] + x / c["kx"], 6), round(c["lat"] + y / c["ky"], 6)], m2=round(area(ring)), street_m=street_m, houses=k, why="reclaimed, outline older"))
    banked = []  # a causeway, or a shore road the outline overlaps: the carriageway stands on a bank
    for outer, holes, street_m in banks(H, [pairs(f) for f in water], [pairs(f) for f in land], [[k] + flat(p) for k, p in on_ground]):
        ring = simplify_ring(outer, 1.0)
        if not ring:
            continue
        land.append(flat(keyhole(ring, [h for h in (simplify_ring(h, 1.0) for h in holes) if h])))
        x, y = mid_of(ring)
        banked.append(dict(at=[round(c["lon"] + x / c["kx"], 6), round(c["lat"] + y / c["ky"], 6)], street_m=street_m))
    c["faults"] = dict(placed, reclaimed=reclaimed_list, banks=banked)
    c["placed"], c["reclaimed"], c["banked"] = placed["shifted"] or placed["cut"] or placed["left_out"], len(reclaimed_list), len(banked)
    # (a sea square's ground is sea as far as it goes: nothing to say past its edge)
    wet_out, isles_out = ([], []) if base == "sea" else water_past(
        [P(ll) for t, ll in raw["areas"] if not (t.get("natural") == "reef" or t.get("leisure") or t.get("landuse"))],
        [P(ll) for ll in lines], H)
    c["past"] = bool(wet_out or isles_out)
    rivers = [[w] + flat(s) for w, ll in raw["rivers"] for piece in clip_line(P(ll), H)
              for s in [simplify_line(piece, 3.0)] if s]
    # (where the water itself is mapped, it says how wide: the line's width drawn round it would spill over the streets beside)
    rings = [pairs(f) for f in water]
    for r in rivers:
        pts = pairs(r[1:])
        pts += [((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) for a, b in zip(pts, pts[1:])]
        if r[0] and sum(any(inside_ring(x, y, w) for w in rings) for x, y in pts) >= 0.8 * len(pts):
            r[0] = 0
    rail = [[k] + flat(s) for k, ll in raw["rail"] for piece in clip_line(P(ll), H)
            for s in [simplify_line(piece, 3.0)] if s]
    metro_tracks = [P(ll) for ll in raw["metro"]]

    def near_metro(x, y, d=METRO_NEAR_M):
        for pts in metro_tracks:
            for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
                dx, dy = x1 - x0, y1 - y0
                L2 = dx * dx + dy * dy
                t = max(0, min(1, ((x - x0) * dx + (y - y0) * dy) / L2)) if L2 else 0
                if math.hypot(x0 + t * dx - x, y0 + t * dy - y) <= d:
                    return True
        return False

    stations, markets, osm_lm, no_track = [], [], [], []
    seen = set()
    for tags, ll in raw["points"]:
        pts = P(ll)
        x, y = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        if not inside((x, y)):
            continue
        # an occupied island: Vietnamese names only (name:vi), never the occupier's
        x, y, name = round(x), round(y), tags.get("name:vi" if occ else "name")
        key = (name, x, y)
        if key in seen:
            continue
        seen.add(key)
        if name and tags.get("railway") == "station":
            metro = tags.get("station") in ("subway", "light_rail", "monorail") or tags.get("subway") == "yes" \
                or tags.get("light_rail") == "yes" or tags.get("monorail") == "yes"
            if metro and not near_metro(x, y):
                no_track.append(name)  # e.g. Ga Hà Nội of metro line 3: mapped ahead of its underground section
            else:
                stations.append(dict(name=name, kind="metro" if metro else "rail", x=x, y=y))
        if name and tags.get("amenity") == "marketplace":
            markets.append(dict(name=name, x=x, y=y))
        kind = next((v for k, v in LM_TAGS if tags.get(k) == v), None)
        if name and kind and (kind != "place_of_worship" or tags.get("wikidata")):
            osm_lm.append(dict(name=name, name_en=None if occ else tags.get("name:en"), kind=kind, x=x, y=y, from_="osm",
                               wiki=tags.get("wikidata") or tags.get("wikipedia")))

    landmarks = []
    for w in wonders:
        lon, lat = proj.inverse(w["x"], w["y"])
        x, y = (lon - c["lon"]) * c["kx"], (lat - c["lat"]) * c["ky"]
        if inside((x, y)):
            q = w["id"].split("-", 1)[1]
            wiki = q if q.startswith("Q") else f"whc:{q}"
            landmarks.append(dict(name=w["name"], name_en=w.get("name_en"), kind=w["kind"], x=round(x), y=round(y),
                                  from_="wonders", wiki=wiki))
    for i in islands:  # places.json islands (Wikidata positions) in the square
        lon, lat = proj.inverse(i["x"], i["y"])
        x, y = (lon - c["lon"]) * c["kx"], (lat - c["lat"]) * c["ky"]
        if inside((x, y)):
            landmarks.append(dict(name=i["name"], name_en=i.get("en"), kind="island", x=round(x), y=round(y),
                                  from_="places", wiki=None))
    taken = {l["wiki"] for l in landmarks if l["wiki"]}
    osm_lm = [l for l in osm_lm if not l["wiki"] or l["wiki"] not in taken]
    osm_lm.sort(key=lambda l: (not l["wiki"], math.hypot(l["x"], l["y"])))
    dedup = []
    for l in osm_lm:  # one landmark per OSM feature: the same name within 100 m is the same place
        if not any((l["wiki"] and d["wiki"] == l["wiki"]) or (d["name"] == l["name"] and math.hypot(
                d["x"] - l["x"], d["y"] - l["y"]) < 100) for d in dedup):
            dedup.append(l)
    landmarks += dedup[:max(0, MAX_LANDMARKS - len(landmarks))]
    from ..name_rule import label  # (nothing a player reads is an import's leftover, a number, a private home …)
    names = lambda L: [{**q, "name": label(q["name"])[0]} for q in L if label(q["name"])[0]]  # noqa: E731
    if not occ:
        landmarks, markets, stations = names(landmarks), names(markets), names(stations)
    for l in landmarks:
        l["from"] = l.pop("from_")
        if not l["wiki"]:
            l["wiki"] = None

    mx, my = to_map(np.array(c["lon"]), np.array(c["lat"]))
    island = c["kind"] == "island"
    srcs = (["game_osm_islands"] if island else ["h3_osm_vietnam"]) + list(c.get("terrain_sources") or ["etopo"])
    out = dict(
        id=c["id"], name=c["name"], name_en=c["name_en"], province=c["province"], state_abbr=c["state_abbr"],
        origin=dict(lat=round(c["lat"], 7), lon=round(c["lon"], 7), **{"from": c["centre_from"]}, **({"m_deg": [round(c["kx"], 4), round(c["ky"], 4)]} if c["id"] in TRUE_FRAME else {})), half_m=H,
        map=dict(x=round(float(mx), 2), y=round(float(my), 2), m_per_unit=round(1000 / UNIT, 3)),
        osm_date=ISLANDS_DATE if island else OSM_DATE, sources=srcs, rules=[], buildings=[], roads=roads, water=water,
        rivers=rivers, parks=parks, rail=rail,
        stations=sorted(stations, key=lambda s: s["name"]), markets=sorted(markets, key=lambda s: s["name"]),
        landmarks=landmarks, terrain=c["terrain"], stats={},
        kind=c["kind"], former=c.get("former"), base=base, land=land, reefs=reefs, buildings_ms=[])
    if occ:
        out["occupied_since"] = occ
        out["occupier_built"] = True  # every building and road of the scene: see OCCUPIER_RULE
    if any(l["from"] == "wonders" for l in landmarks):
        out["sources"].append("wikidata")
    if any(l["from"] == "places" for l in landmarks):
        out["sources"].append("wikidata")

    # every house, nearest the centre first
    wet, open_ = ({id(bl[i]) for i in s} for s in over_water_rows([b[2] for b in bl], water, land, H, rivers))  # (those stand on posts)

    def put():
        own, ms = [b for b in bl if not b[4]], sorted((b for b in bl if b[4]), key=lambda b: strip(b[2]))
        out["buildings"] = [b[2] for b in own]
        out["buildings_ms"] = pack_rows([b[2] for b in ms])
        step = lambda ids: [b - a for a, b in zip([0, *ids], ids)]  # noqa: E731
        lv = [num(b[5].get("building:levels")) for b in own]
        c["ids"] = dict(osm_id=step([b[5]["@"] for b in own]), osm_year=[int(b[5]["@d"][:4]) - 2000 for b in own])  # (beside the scene: ids_path)
        out.update(storeys=[v for i, (b, n) in enumerate(zip(own, lv)) if n and b[1] in (1, 2) and round(b[2][0] / 32) != round(n) for v in (i, round(n))],
                   google=step([i for i, b in enumerate(ms) if b[4] == 2]), unseen=[i for i, b in enumerate(own) if b[6]], unseen_ms=step([i for i, b in enumerate(ms) if b[6]]))
        out.update(posts=step([i for i, b in enumerate(own) if id(b) in wet and not (id(b) in open_ and monument(b[5]))]), posts_ms=step([i for i, b in enumerate(ms) if id(b) in wet]))
        out.update({k: v for k, v in (("water_out", wet_out), ("land_out", isles_out)) if v})

    put()
    size = len(gzip.compress(json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode(), 6, mtime=0))
    c["over"] = over_budget(c, size, len(bl))
    kept = bl
    osm_kept = [b for b in kept if not b[4]]
    ms_kept = [b for b in kept if b[4]]
    out["stats"] = dict(buildings_osm=n_osm, buildings_inside=n_inside, buildings_slivers=n_sliver, buildings_kept=len(osm_kept), others_inside=sum(bool(b[4]) for b in bl),
                        ms_in_square=n_ms, ms_overlap_osm=n_ms_dup, ms_kept=len(ms_kept), google_in_square=n_g,
                        **height_stats([b[2] for b in osm_kept], [b[2] for b in ms_kept]), metro_stations_without_track=sorted(set(no_track)))
    if ms_kept:
        out["sources"].append("h3_ms_buildings")
    if any(b[4] == 2 for b in ms_kept):  # (the manifest's list, and so the credits, are the union of the scenes')
        out["sources"].append("game_google_buildings")
    if any(b[1] == 3 for b in kept):
        out["sources"].append("game_ghsl_height_100m")
    out["sources"] = list(dict.fromkeys(out["sources"]))
    out["rules"] = rules(c, len(bl), max_gz)
    if measured:
        out["sources"].append("game_google_heights")
        out["rules"] = rules_heights(out["rules"], c["id"])
    return out


def height_stats(osm, ms):
    """stats: how many rows have their height from each source."""
    n = lambda rows, k: sum(r[1] == k for r in rows)
    out = dict(with_height=n(osm, 1), with_levels=n(osm, 2), with_ghsl=n(osm, 3), no_height=n(osm, 0),
               ms_with_height=n(ms, 4), ms_with_ghsl=n(ms, 3), ms_no_height=n(ms, 0))
    return out | dict(with_raster=n(osm, 5), ms_with_raster=n(ms, 5)) if n(osm, 5) or n(ms, 5) else out


HEIGHT_RULE = ("Building rows with src 5: no height of their own in OpenStreetMap or Microsoft, so the median of Google Open Buildings 2.5D "
               "Temporal (2023, CC BY 4.0) over the footprint, where it shows a building (presence above 0.3); at most about 100 m by its "
               "nature, and no more than 3.5 times the side of a square of the footprint's size (or 12 m): a small outline reads its "
               "neighbours. A row still src 3 there is one the raster shows no building on: the 100 m average, no higher than the median of "
               "the 12 nearest src 5 rows (pipeline/build/game_heights.py).")


def rules_heights(r, scene):
    from .game_heights import SEEN_RULE
    return [x for x in r if not x.startswith("Building rows with src 5")] + [HEIGHT_RULE + SEEN_RULE.get(scene, "")]


def strip(r):
    return r[3] // 60, r[2] if r[3] // 60 % 2 else -r[2]


def unseen(c, rows):
    """Which of a scene's rows Google's raster of 2023 shows no building for (game_heights.area_heights; no files there: none)."""
    from .game_heights import area_heights
    from .game_streets import Lines
    L = Lines()
    for r in rows:
        L.add([(c["lon"] + x / c["kx"], c["lat"] + y / c["ky"]) for x, y in zip(r[2::2], r[3::2])], 0)
    return area_heights(L.freeze())[1].tolist()


@lru_cache(maxsize=None)
def left_out():
    """(lon, lat) of the middles of the Microsoft outlines the street build left out as never there (shore_houses.py: one source,
    wholly in water, the raster read and empty), from its parts' lists; none before a part is built."""
    from .game_streets import PARTS
    return frozenset((r[1], r[2]) for f in PARTS.glob("*.water.json") for r in json.loads(f.read_text())["rows"] if r[3].startswith("left out"))


def over_water_rows(rows, water, land, H, rivers=()):
    """Which rows ([h, src, x0, y0, …], metres, y up) stand over the scene's water rings (flat lists) or river lines
    ([width, x0, y0, …]) → (their numbers, to be
    drawn on posts; those of them with no dry ground: mapped water only)."""
    import numpy as np
    from .shore_houses import LEAST, over_water, river_rings
    ring = lambda r: np.array(r, float).reshape(-1, 2)  # noqa: E731
    wide = [q for r in rivers for q in river_rings(ring(r[1:]), r[0])]
    if not rows or not (water or wide):
        return set(), set()
    q, dry = over_water([ring(r[2:]) for r in rows], [ring(w) for w in water], [ring(w) for w in land], -H, -H, 2 * H, wide)
    on = set(np.flatnonzero(np.bincount(q[:, 0].astype(int), minlength=len(rows)) >= LEAST).tolist())
    return on, on - dry


def pack_rows(rows):
    """Footprint rows [h, src, x0, y0, …] (whole metres) → columns {h, s, n (vertices), x, y}: x and y each the step from the
    vertex before, across rows too, the rows in strips of 60 m so that neighbours follow each other (a third of the bytes
    gzipped). web/js/ext/game/cities.js unpackRows reads it, and unpack_rows here."""
    rows = sorted(rows, key=strip)
    out, px, py = dict(h=[], s=[], n=[], x=[], y=[]), 0, 0
    for r in rows:
        out["h"].append(r[0])
        out["s"].append(r[1])
        out["n"].append(len(r) // 2 - 1)
        for x, y in zip(r[2::2], r[3::2]):
            out["x"].append(x - px)
            out["y"].append(y - py)
            px, py = x, y
    return out


def unpack_rows(d):
    """The rows of pack_rows' columns (or the rows themselves: a scene file written before them)."""
    if not isinstance(d, dict):
        return d
    out, i, x, y = [], 0, 0, 0
    for h, s, n in zip(d["h"], d["s"], d["n"]):
        r = [h, s]
        for _ in range(n):
            x, y, i = x + d["x"][i], y + d["y"][i], i + 1
            r += [x, y]
        out.append(r)
    return out


def google_rows(cx, cy, H):
    """The Google footprints of the street tiles (game_streets.py: only where neither OpenStreetMap nor Microsoft has one)
    wholly inside the scene square of half-size H m round the map point → rows; [] before the first street build."""
    man = json.loads((OUT / "streets.json").read_text()) if (OUT / "streets.json").exists() else None
    arc = man and ROOT / "web" / man["archive"]["dev_url"]
    if not arc or not arc.exists():
        print("    no street archive: no Google footprints in this scene")
        return []
    from pmtiles.reader import MmapSource, Reader

    from .game_streets import M, SIDE, Z
    out, k = [], H / M
    with open(arc, "rb") as f:
        rd = Reader(MmapSource(f))
        for ty in range(math.floor((cy - k) / SIDE), math.floor((cy + k) / SIDE) + 1):
            for tx in range(math.floor((cx - k) / SIDE), math.floor((cx + k) / SIDE) + 1):
                raw = rd.get(Z, tx, ty)
                if not raw:
                    continue
                d = json.loads(gzip.decompress(raw))
                ox, oy, own = ((tx + .5) * SIDE - cx) * M, (cy - (ty + .5) * SIDE) * M, d["buildings_ms"][:d["ctx"][1]]
                for b in own[len(own) - d.get("gob", [0, 0])[0]:]:
                    r = [round(v + (oy if i % 2 else ox)) for i, v in enumerate(b[2:])]
                    if all(abs(v) <= H for v in r):
                        out.append((b[:2] if b[1] in (3, 5) else [0, 0]) + r)
    return out


def rules(c, n, max_gz=MAX_GZ):
    H = c["half_m"]
    r = [
        ("Map data © OpenStreetMap contributors, ODbL 1.0 (Overpass API, live database, read 2026-11-29: the "
         "Geofabrik extract leaves these islands' outlines out); this file is a derived database under the ODbL. "
         "It shows what OpenStreetMap maps there today." if c["kind"] == "island" else
         "Map data © OpenStreetMap contributors, ODbL 1.0 (Geofabrik extract vietnam-261127.osm.pbf, 2026-11-27); "
         "this file is a derived database under the ODbL."),
        {"centre": f"Scene kind centre: the seat of former {c.get('former')} province is the administrative centre "
                   f"(trung tâm hành chính) of today's {c['province']} (the official merger map, sapnhap.bando.com.vn, "
                   f"province table field trungtamhc); bigger square and budget than a former seat.",
         "seat": f"Scene kind seat: the seat of former {c.get('former')} province, now part of {c['province']}; not "
                 f"the province's administrative centre, so a smaller square and budget.",
         "island": f"Scene kind island: {c.get('island')}, the island the archipelago {c['name']} is named after, "
                   f"part of {c['province']}."}[c["kind"]],
        f"Origin: {c['centre_from']}. Coordinates are metres from it (whole ones; the roads' to the decimetre), x east and y north, equirectangular "
        f"about the origin's latitude ({'true metres: origin.m_deg = metres per degree of longitude and latitude on the WGS84 ellipsoid' if c['id'] in TRUE_FRAME else f'Earth radius {R_M:.1f} m'}); the square is {2 * H} m × {2 * H} m (half_m {H}"
        f"{'; ' + c['half_note'] if c.get('half_note') else ''}).",
        f"map: the origin in the atlas's map units (h3grid.to_map: Albers equal-area, standard parallels 11° and "
        f"21° N, centre 16° N 106° E), x growing east and y growing SOUTH (screen order, origin top-left), "
        f"{1000 / UNIT:g} m per unit (m_per_unit). Atlas grid north differs from true north (this file's +y) by "
        f"{c['conv']:.2f}° here (map up is turned {'clockwise' if c['conv'] > 0 else 'anticlockwise'} from true north).",
        "Buildings: closed OSM ways and relations tagged building=* (not building=no), first vertex not repeated (a "
        "relation's courtyard is joined to the outline by a cut of no width, there and back). A building is kept only if every vertex lies in the "
        "square (stats.buildings_osm counts those with at least one vertex in it). Simplified with Douglas-Peucker at "
        "1 m; outlines left with under 3 vertices or under 1 m² are dropped.",
        f"Building rows are [h_dm, src, x0, y0, x1, y1, ...]: h_dm = height in decimetres, src = where it comes "
        f"from: 1 = the OSM height tag in metres (a plain number); 2 = OSM building:levels × {LEVEL_M} m ({FLAT_M} m in blocks of flats); 3 = no OSM "
        f"height or levels, so the GHS-BUILT-H R2023A average net building height of 2018 (JRC, CC BY 4.0) of the "
        f"100 m cell holding the outline's vertex mean, de-biased per 100 m cell via unmappedShare and footprint attachment; "
        f"0 = none of these (h_dm 0: draw at a uniform, labelled default; no height is guessed). stats counts each.",
        "Roads: highway=motorway|trunk (and their _link) → 0, primary(_link) → 1, secondary(_link) → 2, "
        "tertiary(_link) → 3, residential|unclassified|living_street|road → 4, pedestrian → 5; service, track, footway, "
        "path, cycleway and area=yes (a square's outline) are left out. Clipped to the square, simplified at "
        f"{ROAD_EPS} m to the decimetre; the nodes ways share stay where they are.",
        "Water: areas tagged natural=water, waterway=riverbank, water=river or water=lake (closed ways and "
        "multipolygon relations, outer rings only, so islands inside a lake are not cut out), clipped to the square "
        "and simplified at 1 m; plus the sea, closed from OSM natural=coastline (sea on its right) along the square's "
        "edge where a coastline crosses the square.",
        "Rivers: waterway=river|canal centre lines, clipped, simplified at 3 m; w_m = the OSM width tag in metres, 0 "
        "when untagged.",
        "Parks: areas tagged leisure=park|garden or landuse=grass|recreation_ground, outer rings, clipped, simplified "
        "at 1 m.",
        "Rail: railway=rail → 0, railway=subway|light_rail|monorail → 1, only ways without a service tag (no yards, sidings, "
        "spurs); ways tagged railway=construction|abandoned|disused|proposed are not rail and are left out. Clipped, "
        "simplified at 3 m.",
        "Stations: named railway=station nodes or ways (a way at the mean of its vertices); metro when station=subway|"
        f"light_rail|monorail or subway|light_rail|monorail=yes, else rail. A metro station is kept only if an operating "
        f"metro track (railway=subway|light_rail|monorail, not construction) passes within {METRO_NEAR_M} m of it: OSM "
        f"maps some stations of lines still being built as plain stations (Ga Hà Nội of Hà Nội metro line 3, whose "
        f"underground section is not open); those are listed in stats.metro_stations_without_track. Markets: named amenity=marketplace.",
        f"Landmarks: every wonders.json item whose position (atlas map units, 0.1 unit ≈ 20 m) lies in the square, "
        f"first (wiki = its Wikidata item, or whc:<ref> for a World Heritage site); then named OSM tourism=museum|"
        f"attraction, historic=monument|memorial, and amenity=place_of_worship with a wikidata tag: those with a "
        f"wikidata or wikipedia tag first, each group nearest the origin first, up to {MAX_LANDMARKS} in "
        f"all; an OSM feature with a wonder's or a nearer feature's Wikidata item, or the same name within 100 m of a nearer "
        f"one, is skipped.",
        (f"Terrain: Copernicus DEM ({', '.join(c['terrain_sources'])}) elevation sampled bilinearly on an "
         f"{c['terrain']['n']} × {c['terrain']['n']} grid over the square (step {c['terrain']['step_m']} m), row by row "
         f"from the south-west, rounded to metres; below 0 (sea) → 0."
         if c.get("terrain_sources") and c["terrain_sources"] != ["etopo"] else
         f"Terrain: ETOPO1 (NOAA, 1 arc-minute ≈ 1.8 km) elevation, the nearest sample to each point of an "
         f"{c['terrain']['n']} × {c['terrain']['n']} grid over the square (step {c['terrain']['step_m']} m), row by row "
         f"from the south-west, rounded to metres; below 0 (sea) → 0. Coarser than the city: a flat base, not relief."),
    ]
    r.append(f"No cap: all {n} buildings fit the budget ({max_gz // 1000} kB gzipped, {budget(c)[1]} buildings).")
    r.append("buildings_ms: Microsoft Global ML Building Footprints (release 2026-02-03, CDLA Permissive 2.0; machine-detected from "
             "Bing imagery, so misses and false detections exist) that overlap no OSM building: neither the footprint's "
             "vertex mean lies inside an OSM outline nor an OSM outline's vertex mean inside the footprint. This fills "
             "places where OSM is thin. Same row format and simplification; src 4 = the footprint's own height "
             "property in metres (when above 0), else 3 (GHSL cell) or 0 as for OSM buildings. Then, where neither has one, "
             "Google Open Buildings v3 (CC BY 4.0, used here under its ODbL option) as the street tiles carry them "
             "(data/game/streets.json). Stored as columns {h, s, n, x, y} (pipeline/build/game_city.py pack_rows).")
    r.append("land: closed natural=coastline rings wholly inside the square (islands), drawn as land over the water; "
             "base = 'sea' when the square has such rings and no coastline crosses its edge (an island scene: the "
             "ground is sea), else 'land'. reefs: natural=reef areas, outer rings, clipped, simplified at 1 m.")
    if c.get("past"):
        r.append(f"water_out: the same water and sea over the {EDGE_M} m of ground past the square's edge (in pieces, a side "
                 "each, the sea closed along the outer edge); land_out: the islands there, drawn as land over them.")
    if c.get("placed"):
        r.append("Machine-detected outlines (Microsoft, Google) stand where Google's height raster and the streets place them: a "
                 "500 m or 250 m block of one source that both show lying 5 m off or more is moved as a whole, unless OpenStreetMap's own houses there say otherwise; an outline still over a "
                 "street's middle is cut back to the street's edge; one mostly on it steps aside to the free ground next to it, and is "
                 "left out only where there is none. An outline of Microsoft's alone whose middle is on a carriageway, with nothing under it "
                 "in the height raster, is left out too (100 m² at most, alone on the carriageway, where the raster sees the houses round it). A strip under 3 m wide on a pavement that only one source shows is left out. "
                 "OpenStreetMap's are not touched.")
    if c.get("reclaimed"):
        r.append("land also holds reclaimed ground: where mapped streets and houses stand in water or sea in numbers, the "
                 "water outline is older than the ground, and land is laid over it round them.")
    if c.get("banked"):
        r.append("land also holds a bank under each street that would lie in water (a causeway, a shore road).")
    if OCCUPIED.get(c["id"]):
        r.append(f"{c['island']}: Vietnam's sovereignty, under foreign occupation since {OCCUPIED[c['id']]} "
                 f"(occupied_since). occupier_built: the buildings and roads of this scene are {OCCUPIER_RULE}; the "
                 f"client draws them plain, with no traffic, locals or vendors, and shows the note beside them. Names: "
                 f"Vietnamese only (OSM name:vi; features without one are not named).")
    r.append("OSM shows what volunteers have mapped: buildings, heights and levels are missing in places, so blank "
             "ground is not proof of no building.")
    return r


ARCHIVE_DIR = ROOT / "web" / "dev" / "game"
MANIFEST = OUT / "manifest.json"
TILES_ORIGIN = "https://tiles.atlasvn.online"
FALLBACK = ("hcm", "hn", "dn")  # also written as web/data/game/<id>.json (served with the site)
TILE_Z = 12  # each scene is one tile of the archive, at z/x/y of its origin in the atlas map units


def tile_of(mx, my, world):
    s = world / 2 ** TILE_Z
    return TILE_Z, int(mx // s), int(my // s)


def write_archive(scenes, world):
    """scenes: [(meta, json text)] → web/dev/game/vnciv_game_<sha10>.pmtiles (one gzip tile per scene) → (name, bytes,
    sha256, {id: (z, x, y, gz bytes)})."""
    import hashlib
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer
    tiles, where = [], {}
    for m, txt in scenes:
        z, x, y = tile_of(m["map"]["x"], m["map"]["y"], world)
        g = gzip.compress(txt.encode(), 9, mtime=0)
        tiles.append((zxy_to_tileid(z, x, y), g))
        where[m["id"]] = (z, x, y, len(g))
    ids = [t for t, _ in tiles]
    assert len(set(ids)) == len(ids), "two scenes share a tile: raise TILE_Z"
    tiles.sort()
    ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = ARCHIVE_DIR / "build.pmtiles.part"
    with open(tmp, "wb") as f:
        w = Writer(f)
        for tid, g in tiles:
            w.write_tile(tid, g)
        w.finalize({"tile_type": TileType.UNKNOWN, "tile_compression": Compression.GZIP,
                    "min_lon_e7": int(102.1e7), "min_lat_e7": int(8.1e7), "max_lon_e7": int(117.9e7),
                    "max_lat_e7": int(23.4e7), "min_zoom": TILE_Z, "max_zoom": TILE_Z, "center_zoom": TILE_Z,
                    "center_lon_e7": int(106e7), "center_lat_e7": int(16e7)},
                   {"name": "vnciv role-play scenes", "format": "vnciv-game-city-json",
                    "attribution": "© OpenStreetMap contributors (ODbL); Microsoft Global ML Building Footprints (CDLA Permissive 2.0); "
                    "GHSL, JRC (CC BY 4.0); ETOPO1, NOAA", "scheme": "see web/data/game/manifest.json"})
    data = tmp.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    name = f"vnciv_game_{sha[:10]}.pmtiles"
    tmp.replace(ARCHIVE_DIR / name)
    return name, len(data), sha, where


def manifest(scenes, arc, world, build_s):
    import datetime as dt
    name, nbytes, sha, where = arc
    cities = []
    for m, txt in scenes:
        z, x, y, gz = where[m["id"]]
        lat, lon, H = m["origin"]["lat"], m["origin"]["lon"], m["half_m"]
        kx, ky = scene_scale(m["id"], lat)
        dlon, dlat = H / kx, H / ky
        cities.append(dict(
            id=m["id"], name=m["name"], name_en=m["name_en"], kind=m["kind"], province=m["province"],
            state_abbr=m["state_abbr"], former=m["former"], lat=lat, lon=lon, half_m=H,
            bounds=[round(lon - dlon, 5), round(lat - dlat, 5), round(lon + dlon, 5), round(lat + dlat, 5)],
            map=dict(x=m["map"]["x"], y=m["map"]["y"]), tile=[z, x, y], bytes=len(txt.encode()), gz=gz,
            fallback=f"data/game/{m['id']}.json" if m["id"] in FALLBACK else None,
            counts={k: len(unpack_rows(m[k])) for k in ("buildings", "buildings_ms", "roads", "stations", "markets", "landmarks")},
            sources=m["sources"]))
    order = {"centre": 0, "island": 1, "seat": 2}
    cities.sort(key=lambda c: (order[c["kind"]], c["province"], c["name"]))
    return {
        "version": 1, "built": dt.date.today().isoformat(), "build_s": round(build_s),
        "archive": {"file": name, "url": f"{TILES_ORIGIN}/{name}", "dev_url": f"dev/game/{name}", "bytes": nbytes,
                    "sha256": sha, "tile_compression": "gzip", "internal_compression": "gzip"},
        "tiling": {"scheme": "one tile per scene: z/x/y of the scene origin over the atlas map units (world.json: 5 per "
                   "km, origin top-left, y down; tile side = world / 2^z map units; NOT web mercator)", "world": world,
                   "z": TILE_Z, "tile": "the scene's JSON (format of web/data/game/hcm.json, docs/DATA_CONTRACTS.md "
                   "'Role-play cities'), gzip-compressed"},
        "rules": {
            "cities": "The 63 former provincial seats (cities.json) and the 2 archipelago scenes. kind centre = the seat "
                      "that is one of the 34 provinces' administrative centres (official merger map sapnhap.bando.com.vn,"
                      " province table field trungtamhc); seat = the other former seats; island = Đảo Hoàng Sa and Đảo "
                      "Trường Sa Lớn for the archipelagos Hoàng Sa (Đà Nẵng) and Trường Sa (Khánh Hòa).",
            "sizes": f"centre {SIZE['centre']['half_m'] * 2} m square, ≤ {SIZE['centre']['max_gz'] // 1000} kB gzipped "
                     f"(Đà Nẵng 5000 m, set in G0); seat {SIZE['seat']['half_m'] * 2} m, ≤ "
                     f"{SIZE['seat']['max_gz'] // 1000} kB; island {SIZE['island']['half_m'] * 2} m, ≤ "
                     f"{SIZE['island']['max_gz'] // 1000} kB. Of their own: "
                     + ", ".join(f"{k} {g // 1000} kB and {n} buildings" for k, (g, n) in OWN.items()) + ".",
            "bounds": "[west, south, east, north] degrees of the scene square (equirectangular about the origin).",
            "fallback": "hcm, hn and dn are also served as web/data/game/<id>.json with the site (the same content)."},
        "sources": sorted({s for c in cities for s in c["sources"]} | {"sapnhap_bando_official", "geonames"}),
        "totals": {"scenes": len(cities), "by_kind": {k: sum(c["kind"] == k for c in cities) for k in order},
                   "bytes": sum(c["bytes"] for c in cities), "gz": sum(c["gz"] for c in cities)},
        "cities": cities,
    }


def ids_path(sid, root=None):
    """The OpenStreetMap ids and last-edit years of a scene's own houses, in their order (ids each as the step from the one before):
    beside the scene and not in it, so that they cost the scene no house under its cap."""
    return (root or OUT) / "ids" / f"{sid}.json"


FAULTS = ROOT / "data" / "game-faults"


def write_faults(sid, faults):
    """What the build moved, cut and left out of a square's machine outlines, the streets its houses contradict and the water it
    laid ground over (at: lon, lat): a list to look through, not served to anyone."""
    FAULTS.mkdir(parents=True, exist_ok=True)
    (FAULTS / f"{sid}.json").write_text(json.dumps(faults, separators=(",", ":")) + "\n")


def write_ids(sid, ids, root=None):
    p = ids_path(sid, root)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(dict(sources=["h3_osm_vietnam"], **ids), separators=(",", ":")))


def monument(tags):
    """A historic outline: with no dry ground at all it stands on the ground all the same (shore_houses.py)."""
    from .shore_houses import monument as m
    return m(tags)


def build(only=None):
    """only: an optional set of ids (a partial run writes those scenes' JSON to the scratch folder, not the archive)."""
    if not PBF.exists():
        print(f"game_city: {PBF.relative_to(ROOT)} is absent; skipped (fetch it with "
              "`uv run python -m pipeline.build.h3grid fetch`)")
        return
    import numpy as np
    from .h3grid import to_map, WORLD
    t0 = time.time()
    states = {s["abbr"]: s["name"] for s in json.load(open(ROOT / "web" / "data" / "states.json"))}
    wonders = json.load(open(ROOT / "web" / "data" / "wonders.json"))["wonders"]
    islands = json.load(open(ROOT / "web" / "data" / "places.json"))["islands"]
    proj = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)
    cl = [c for c in city_list() if not only or c["id"] in only]
    centres(cl)
    for c in cl:
        c["province"] = states[c["state_abbr"]]
        c["kx"], c["ky"] = scene_scale(c["id"], c["lat"])
        (x0, x1), (y0, y1) = to_map(np.array([c["lon"]] * 2), np.array([c["lat"], c["lat"] + 0.01]))
        c["conv"] = -math.degrees(math.atan2(x1 - x0, y0 - y1))  # > 0: map up is clockwise from true north
    terrain(cl)
    land = [c for c in cl if c["kind"] != "island"]
    read(land)
    for c in cl:
        if c["kind"] == "island":
            read([c], RAW / "big" / "game_osm_islands" / f"{c['id']}.osm")
    print(f"    read OSM in {time.time() - t0:.0f} s")
    t1 = time.time()
    ms_footprints(land)
    print(f"    read the Microsoft footprints in {time.time() - t1:.0f} s")
    scenes, ids = [], {}
    for c in cl:
        t1 = time.time()
        out = build_city(c, wonders, proj, islands if c["kind"] == "island" else ())
        ids[out["id"]] = c.pop("ids")
        write_faults(out["id"], c.pop("faults"))
        c.pop("raw", None); c.pop("ms", None)
        txt = json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        scenes.append((out, txt))
        gz = len(gzip.compress(txt.encode(), 9, mtime=0))
        st = out["stats"]
        print(f"    {c['id']} ({c['kind']}): osm {st['buildings_kept']}/{st['buildings_osm']}, ms {st['ms_kept']}/"
              f"{st['ms_in_square'] - st['ms_overlap_osm']} new of {st['ms_in_square']}, roads {len(out['roads'])}, "
              f"stations {len(out['stations'])}, landmarks {len(out['landmarks'])}; {gz // 1024} kB gz; "
              f"{time.time() - t1:.1f} s")
    stop_if_over(cl)
    from .game_kept import add as keep  # (what may never be broken: last, it counts the finished rows)
    for sid, n in keep([o for o, _ in scenes]).items():
        print(f"    kept in {sid}: {n}")
    scenes = [(o, json.dumps(o, ensure_ascii=False, separators=(",", ":"), allow_nan=False)) for o, _ in scenes]
    if only:
        d = ROOT / "data" / "interim" / "game"
        d.mkdir(parents=True, exist_ok=True)
        for out, txt in scenes:
            (d / f"{out['id']}.json").write_text(txt)
            write_ids(out["id"], ids[out["id"]], d)
        print(f"    partial run: wrote {len(scenes)} scenes to {d.relative_to(ROOT)} (archive untouched)")
        return
    OUT.mkdir(parents=True, exist_ok=True)
    for out, txt in scenes:
        write_ids(out["id"], ids[out["id"]])
        if out["id"] in FALLBACK:
            (OUT / f"{out['id']}.json").write_text(txt)
    arc = write_archive(scenes, WORLD)
    man = manifest(scenes, arc, WORLD, time.time() - t0)
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    print(f"    {arc[0]}: {arc[1] / 1e6:.1f} MB, {len(scenes)} scenes; total {time.time() - t0:.0f} s")


if __name__ == "__main__":
    import sys
    build(set(sys.argv[1:]) or None)
