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

from ..fetch import RAW, ROOT
from ..geo import UNIT, MapProjection, R_EARTH_KM
from .world import FRAME, MARGIN

PBF = RAW / "big" / "h3_osm_vietnam" / "vietnam-261127.osm.pbf"
GHSL_H = RAW / "big" / "game_ghsl_height_100m"
OSM_DATE = "2026-11-27"
OUT = ROOT / "web" / "data" / "game"
MAX_GZ = 350_000
MAX_BUILDINGS = 25_000
LEVEL_M = 3.2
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
# gets the bigger square and budget.
SIZE = {"centre": dict(half_m=1500, max_gz=350_000), "seat": dict(half_m=1000, max_gz=150_000),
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
            "unclassified": 4, "living_street": 4, "pedestrian": 5}
AREA_TAGS = [("natural", "water"), ("waterway", "riverbank"), ("water", "river"), ("water", "lake"),
             ("leisure", "park"), ("leisure", "garden"), ("landuse", "grass"), ("landuse", "recreation_ground"),
             ("natural", "reef")]
LM_TAGS = [("tourism", "museum"), ("tourism", "attraction"), ("historic", "monument"), ("historic", "memorial"),
           ("amenity", "place_of_worship")]
MAX_LANDMARKS = 25
METRO_NEAR_M = 150
ISLANDS_DATE = "2026-11-29"
NUM = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(?:m)?\s*$")


# --- pure helpers (tests/test_game_city.py) ---------------------------------------------------------------------------
def num(v):
    """'12', '12 m', '12.5m' → float; anything else (feet, ranges, text) → None."""
    m = NUM.match(v or "")
    return float(m.group(1)) if m else None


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
    """→ (decimetres, src): OSM height (m) first (src 1), else building:levels × LEVEL_M (src 2), else (0, 0)."""
    h = num(tags.get("height"))
    if h is not None and h > 0:
        return round(h * 10), 1
    lv = num(tags.get("building:levels"))
    if lv is not None and lv > 0:
        return round(lv * LEVEL_M * 10), 2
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
    # split at the vertex farthest from the first so both halves keep their shape
    far = max(range(len(ring)), key=lambda i: (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2)
    pts = rdp(ring[:far + 1], eps)[:-1] + rdp(ring[far:] + [ring[0]], eps)[:-1]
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


def simplify_line(line, eps):
    out = []
    for x, y in rdp(line, eps):
        p = (round(x), round(y))
        if not out or out[-1] != p:
            out.append(p)
    return out if len(out) >= 2 else None


def area(ring):
    return sum(ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1] for i in range(len(ring))) / 2


def clip_ring(ring, H):
    """Sutherland-Hodgman against the square [-H, H]²."""
    for axis, sign in ((0, 1), (0, -1), (1, 1), (1, -1)):
        inside = lambda p: sign * p[axis] <= H
        out = []
        for i, cur in enumerate(ring):
            prev = ring[i - 1]
            if inside(cur) != inside(prev):
                t = (sign * H - prev[axis]) / (cur[axis] - prev[axis])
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
    boxes = boxes_of(cities)
    idx = box_index(boxes)
    for c in cities:
        c["raw"] = {k: [] for k in ("buildings", "roads", "areas", "rivers", "rail", "coast", "points")}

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
        b, hw, ww, rw = t.get("building"), t.get("highway"), t.get("waterway"), t.get("railway")
        coast = t.get("natural") == "coastline"
        point = is_point(t)
        if (b in (None, "no") and hw not in ROAD_CLS and ww not in ("river", "canal")
                and rw not in ("rail", "subway", "light_rail", "monorail") and not coast and not point):
            continue
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) < 2:
            continue
        hs = hits(ll)
        if not hs:
            continue
        for i in hs:
            raw = cities[i]["raw"]
            if b not in (None, "no") and ll[0] == ll[-1]:
                raw["buildings"].append((tagget(t, "height", "building:levels"), ll[:-1]))
            if hw in ROAD_CLS:
                raw["roads"].append((ROAD_CLS[hw], ll))
            if ww in ("river", "canal"):
                raw["rivers"].append((num(t.get("width")) or 0, ll))
            rk = rail_kind(t)
            if rk is not None:
                raw["rail"].append((rk, ll))
            if coast:
                raw["coast"].append((o.nodes[0].ref, o.nodes[-1].ref, ll))
            if point:
                raw["points"].append((dict(t), ll[:-1] if ll[0] == ll[-1] and len(ll) > 1 else ll))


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
            ring = [tuple(p) for p in g["geometry"]["coordinates"][0]]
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


def build_city(c, wonders, proj, islands=()):
    import numpy as np
    from .h3grid import to_map
    H = c["half_m"]
    max_gz = c.get("max_gz", MAX_GZ)
    P = lambda ll: [((lon - c["lon"]) * c["kx"], (lat - c["lat"]) * c["ky"]) for lon, lat in ll]
    inside = lambda p: abs(p[0]) <= H and abs(p[1]) <= H
    raw = c["raw"]
    occ = OCCUPIED.get(c["id"])

    # buildings: every vertex inside the square; nearest first under the caps. bl rows: [dist, src, row, lonlat, ms]
    bl, n_osm, osm_rings = [], 0, []
    for tags, ll in raw["buildings"]:
        pts = P(ll)
        if not any(inside(p) for p in pts):
            continue
        n_osm += 1
        osm_rings.append(pts)
        if not all(inside(p) for p in pts):
            continue
        r = simplify_ring(pts, 1.0)
        if not r:
            continue
        h, src = height_dm(tags)
        cx, cy = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
        bl.append([math.hypot(cx, cy), src, [h, src] + flat(r), (c["lon"] + cx / c["kx"], c["lat"] + cy / c["ky"]), 0, tags])
    # Microsoft footprints where OSM has no building (vertex-mean test both ways)
    ms_all = [(hh, P(ring[:-1] if ring[0] == ring[-1] else ring)) for hh, ring in c.get("ms", [])]
    ms_in = [(hh, pts) for hh, pts in ms_all if any(inside(p) for p in pts)]
    n_ms, n_ms_dup = len(ms_in), 0
    fresh = set(ms_new(osm_rings, [pts for _, pts in ms_in]))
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
    bl.sort(key=lambda b: b[0])
    none = [b for b in bl if b[1] == 0]
    for b, v in zip(none, ghsl_heights([b[3] for b in none])):
        if v is not None:
            b[1] = 3
            b[2][:2] = [round(v * 10), 3]
    from .game_ghsl import debias_ghsl_buildings
    for b, deb in zip(bl, debias_ghsl_buildings([b[2] for b in bl], tags=[b[5] for b in bl])):
        b[2][0] = deb[0]
    roads = []
    for cls, ll in raw["roads"]:
        for piece in clip_line(P(ll), H):
            s = simplify_line(piece, 3.0)
            if s:
                roads.append([cls] + flat(s))
    roads.sort(key=lambda r: r[0])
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
    rivers = [[w] + flat(s) for w, ll in raw["rivers"] for piece in clip_line(P(ll), H)
              for s in [simplify_line(piece, 3.0)] if s]
    rail = [[k] + flat(s) for k, ll in raw["rail"] for piece in clip_line(P(ll), H)
            for s in [simplify_line(piece, 3.0)] if s]
    metro_tracks = [P(ll) for k, ll in raw["rail"] if k == 1]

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
    for l in landmarks:
        l["from"] = l.pop("from_")
        if not l["wiki"]:
            l["wiki"] = None

    mx, my = to_map(np.array(c["lon"]), np.array(c["lat"]))
    island = c["kind"] == "island"
    srcs = (["game_osm_islands"] if island else ["h3_osm_vietnam"]) + list(c.get("terrain_sources") or ["etopo"])
    out = dict(
        id=c["id"], name=c["name"], name_en=c["name_en"], province=c["province"], state_abbr=c["state_abbr"],
        origin=dict(lat=round(c["lat"], 7), lon=round(c["lon"], 7), **{"from": c["centre_from"]}), half_m=H,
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

    # cap the buildings (nearest the centre kept) until the file fits the budget
    def put(k):
        out["buildings"] = [b[2] for b in bl[:k] if not b[4]]
        out["buildings_ms"] = [b[2] for b in bl[:k] if b[4]]

    def size(k):
        put(k)
        return len(gzip.compress(json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode(), 6, mtime=0))
    k = min(len(bl), MAX_BUILDINGS)
    if size(k) > max_gz:
        lo, hi = 0, k
        while lo < hi:
            mid = (lo + hi + 1) // 2
            lo, hi = (mid, hi) if size(mid) <= max_gz else (lo, mid - 1)
        k = lo
    kept = bl[:k]
    put(k)
    capped = k < len(bl)
    osm_kept = [b for b in kept if not b[4]]
    ms_kept = [b for b in kept if b[4]]
    out["stats"] = dict(buildings_osm=n_osm, buildings_kept=len(osm_kept),
                        with_height=sum(b[1] == 1 for b in osm_kept), with_levels=sum(b[1] == 2 for b in osm_kept),
                        with_ghsl=sum(b[1] == 3 for b in osm_kept), no_height=sum(b[1] == 0 for b in osm_kept),
                        ms_in_square=n_ms, ms_overlap_osm=n_ms_dup, ms_kept=len(ms_kept),
                        ms_with_height=sum(b[1] == 4 for b in ms_kept), ms_with_ghsl=sum(b[1] == 3 for b in ms_kept),
                        ms_no_height=sum(b[1] == 0 for b in ms_kept), metro_stations_without_track=sorted(set(no_track)))
    if ms_kept:
        out["sources"].append("h3_ms_buildings")
    if any(b[1] == 3 for b in kept):
        out["sources"].append("game_ghsl_height_100m")
    out["sources"] = list(dict.fromkeys(out["sources"]))
    out["rules"] = rules(c, capped, k, len(bl), bl[k - 1][0] if capped and k else None, max_gz)
    return out


def rules(c, capped, k, n, cap_r, max_gz=MAX_GZ):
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
        f"Origin: {c['centre_from']}. Coordinates are integer metres from it, x east and y north, equirectangular "
        f"about the origin's latitude (Earth radius {R_M:.1f} m); the square is {2 * H} m × {2 * H} m (half_m {H}"
        f"{'; ' + c['half_note'] if c.get('half_note') else ''}).",
        f"map: the origin in the atlas's map units (h3grid.to_map: Albers equal-area, standard parallels 11° and "
        f"21° N, centre 16° N 106° E), x growing east and y growing SOUTH (screen order, origin top-left), "
        f"{1000 / UNIT:g} m per unit (m_per_unit). Atlas grid north differs from true north (this file's +y) by "
        f"{c['conv']:.2f}° here (map up is turned {'clockwise' if c['conv'] > 0 else 'anticlockwise'} from true north).",
        "Buildings: closed OSM ways tagged building=* (not building=no), outer outline only, first vertex not "
        "repeated; multipolygon-relation buildings are left out. A building is kept only if every vertex lies in the "
        "square (stats.buildings_osm counts those with at least one vertex in it). Simplified with Douglas-Peucker at "
        "1 m; outlines left with under 3 vertices or under 1 m² are dropped.",
        f"Building rows are [h_dm, src, x0, y0, x1, y1, ...]: h_dm = height in decimetres, src = where it comes "
        f"from: 1 = the OSM height tag in metres (a plain number); 2 = OSM building:levels × {LEVEL_M} m; 3 = no OSM "
        f"height or levels, so the GHS-BUILT-H R2023A average net building height of 2018 (JRC, CC BY 4.0) of the "
        f"100 m cell holding the outline's vertex mean, de-biased per 100 m cell via unmappedShare and footprint attachment; "
        f"0 = none of these (h_dm 0: draw at a uniform, labelled default; no height is guessed). stats counts each.",
        "Roads: highway=motorway|trunk (and their _link) → 0, primary(_link) → 1, secondary(_link) → 2, "
        "tertiary(_link) → 3, residential|unclassified|living_street → 4, pedestrian → 5; service, track, footway, "
        "path and cycleway are left out. Clipped to the square, simplified at 3 m.",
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
    if capped:
        r.append(f"Cap: {k} of {n} buildings (OSM and Microsoft together) kept, the nearest the origin (outline vertex "
                 f"mean within {cap_r:.0f} m), so the file stays under {max_gz // 1000} kB gzipped and {MAX_BUILDINGS} "
                 f"buildings.")
    else:
        r.append(f"No cap: all {n} buildings fit the budget ({max_gz // 1000} kB gzipped, {MAX_BUILDINGS} buildings).")
    r.append("buildings_ms: Microsoft Global ML Building Footprints (release 2026-02-03, CDLA Permissive 2.0; machine-detected from "
             "Bing imagery, so misses and false detections exist) that overlap no OSM building: neither the footprint's "
             "vertex mean lies inside an OSM outline nor an OSM outline's vertex mean inside the footprint. This fills "
             "places where OSM is thin. Same row format and simplification; src 4 = the footprint's own height "
             "property in metres (when above 0), else 3 (GHSL cell) or 0 as for OSM buildings.")
    r.append("land: closed natural=coastline rings wholly inside the square (islands), drawn as land over the water; "
             "base = 'sea' when the square has such rings and no coastline crosses its edge (an island scene: the "
             "ground is sea), else 'land'. reefs: natural=reef areas, outer rings, clipped, simplified at 1 m.")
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
    for old in ARCHIVE_DIR.glob("vnciv_game_*.pmtiles"):
        if old.name != name:
            old.unlink()
    tmp.replace(ARCHIVE_DIR / name)
    return name, len(data), sha, where


def manifest(scenes, arc, world, build_s):
    import datetime as dt
    name, nbytes, sha, where = arc
    cities = []
    for m, txt in scenes:
        z, x, y, gz = where[m["id"]]
        lat, lon, H = m["origin"]["lat"], m["origin"]["lon"], m["half_m"]
        dlat = H / R_M * 180 / math.pi
        dlon = dlat / math.cos(math.radians(lat))
        cities.append(dict(
            id=m["id"], name=m["name"], name_en=m["name_en"], kind=m["kind"], province=m["province"],
            state_abbr=m["state_abbr"], former=m["former"], lat=lat, lon=lon, half_m=H,
            bounds=[round(lon - dlon, 5), round(lat - dlat, 5), round(lon + dlon, 5), round(lat + dlat, 5)],
            map=dict(x=m["map"]["x"], y=m["map"]["y"]), tile=[z, x, y], bytes=len(txt.encode()), gz=gz,
            fallback=f"data/game/{m['id']}.json" if m["id"] in FALLBACK else None,
            counts={k: len(m[k]) for k in ("buildings", "buildings_ms", "roads", "stations", "markets", "landmarks")},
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
                     f"{SIZE['island']['max_gz'] // 1000} kB.",
            "bounds": "[west, south, east, north] degrees of the scene square (equirectangular about the origin).",
            "fallback": "hcm, hn and dn are also served as web/data/game/<id>.json with the site (the same content)."},
        "sources": sorted({s for c in cities for s in c["sources"]} | {"sapnhap_bando_official", "geonames"}),
        "totals": {"scenes": len(cities), "by_kind": {k: sum(c["kind"] == k for c in cities) for k in order},
                   "bytes": sum(c["bytes"] for c in cities), "gz": sum(c["gz"] for c in cities)},
        "cities": cities,
    }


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
        c["ky"] = R_M * math.pi / 180
        c["kx"] = c["ky"] * math.cos(math.radians(c["lat"]))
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
    scenes = []
    for c in cl:
        t1 = time.time()
        out = build_city(c, wonders, proj, islands if c["kind"] == "island" else ())
        c.pop("raw", None); c.pop("ms", None)
        txt = json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        scenes.append((out, txt))
        gz = len(gzip.compress(txt.encode(), 9, mtime=0))
        st = out["stats"]
        print(f"    {c['id']} ({c['kind']}): osm {st['buildings_kept']}/{st['buildings_osm']}, ms {st['ms_kept']}/"
              f"{st['ms_in_square'] - st['ms_overlap_osm']} new of {st['ms_in_square']}, roads {len(out['roads'])}, "
              f"stations {len(out['stations'])}, landmarks {len(out['landmarks'])}; {gz // 1024} kB gz; "
              f"{time.time() - t1:.1f} s")
    if only:
        d = ROOT / "data" / "interim" / "game"
        d.mkdir(parents=True, exist_ok=True)
        for out, txt in scenes:
            (d / f"{out['id']}.json").write_text(txt)
        print(f"    partial run: wrote {len(scenes)} scenes to {d.relative_to(ROOT)} (archive untouched)")
        return
    OUT.mkdir(parents=True, exist_ok=True)
    for out, txt in scenes:
        if out["id"] in FALLBACK:
            (OUT / f"{out['id']}.json").write_text(txt)
    arc = write_archive(scenes, WORLD)
    man = manifest(scenes, arc, WORLD, time.time() - t0)
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    print(f"    {arc[0]}: {arc[1] / 1e6:.1f} MB, {len(scenes)} scenes; total {time.time() - t0:.0f} s")


if __name__ == "__main__":
    import sys
    build(set(sys.argv[1:]) or None)
