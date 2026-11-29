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

ROAD_CLS = {"motorway": 0, "trunk": 0, "motorway_link": 0, "trunk_link": 0, "primary": 1, "primary_link": 1,
            "secondary": 2, "secondary_link": 2, "tertiary": 3, "tertiary_link": 3, "residential": 4,
            "unclassified": 4, "living_street": 4, "pedestrian": 5}
AREA_TAGS = [("natural", "water"), ("waterway", "riverbank"), ("water", "river"), ("water", "lake"),
             ("leisure", "park"), ("leisure", "garden"), ("landuse", "grass"), ("landuse", "recreation_ground")]
LM_TAGS = [("tourism", "museum"), ("tourism", "attraction"), ("historic", "monument"), ("historic", "memorial"),
           ("amenity", "place_of_worship")]
MAX_LANDMARKS = 25
NUM = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(?:m)?\s*$")


# --- pure helpers (tests/test_game_city.py) ---------------------------------------------------------------------------
def num(v):
    """'12', '12 m', '12.5m' → float; anything else (feet, ranges, text) → None."""
    m = NUM.match(v or "")
    return float(m.group(1)) if m else None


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
def centres():
    import osmium
    want = {c["centre_way"]: c for c in CITIES}
    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
          .with_filter(osmium.filter.IdFilter(list(want))))
    for o in fp:
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) > 1 and ll[0] == ll[-1]:
            ll = ll[:-1]
        want[o.id]["lon"] = sum(p[0] for p in ll) / len(ll)
        want[o.id]["lat"] = sum(p[1] for p in ll) / len(ll)
    for c in CITIES:
        if "lon" not in c:
            raise SystemExit(f"game_city: centre way {c['centre_way']} not in the extract")


def tagget(tags, *keys):
    return {k: tags.get(k) for k in keys if tags.get(k) is not None}


def read(cities):
    """One pass over the extract → per city the raw features (lon/lat) of the loose box around it."""
    import osmium
    boxes = []
    for c in cities:
        dlat = (c["half_m"] + 300) / R_M * 180 / math.pi
        dlon = dlat / math.cos(math.radians(c["lat"]))
        boxes.append((c["lon"] - dlon, c["lat"] - dlat, c["lon"] + dlon, c["lat"] + dlat))
        c["raw"] = {k: [] for k in ("buildings", "roads", "areas", "rivers", "rail", "coast", "points")}

    def hits(ll):
        out = set()
        for lon, lat in ll:
            for i, (a, b, cc, d) in enumerate(boxes):
                if a <= lon <= cc and b <= lat <= d:
                    out.add(i)
        return out

    keys = ("building", "highway", "waterway", "railway", "natural", "amenity", "tourism", "historic", "public_transport",
            "water", "leisure", "landuse")
    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_areas(osmium.filter.TagFilter(*AREA_TAGS))
          .with_filter(osmium.filter.KeyFilter(*keys)))
    for o in fp:
        t = o.tags
        if o.is_node():
            if not (t.get("railway") == "station" or t.get("amenity") in ("marketplace", "place_of_worship")
                    or t.get("tourism") in ("museum", "attraction") or t.get("historic") in ("monument", "memorial")):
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
        point = (rw == "station" or t.get("amenity") in ("marketplace", "place_of_worship")
                 or t.get("tourism") in ("museum", "attraction") or t.get("historic") in ("monument", "memorial"))
        if (b in (None, "no") and hw not in ROAD_CLS and ww not in ("river", "canal")
                and rw not in ("rail", "subway", "light_rail") and not coast and not point):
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
            if rw in ("rail", "subway", "light_rail") and not t.get("service"):
                raw["rail"].append((0 if rw == "rail" else 1, ll))
            if coast:
                raw["coast"].append((o.nodes[0].ref, o.nodes[-1].ref, ll))
            if point:
                raw["points"].append((dict(t), ll[:-1] if ll[0] == ll[-1] and len(ll) > 1 else ll))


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
    """ETOPO1 (1 arc-minute) nearest samples on an n × n grid over each square."""
    want = []
    for c in cities:
        n = max(2, math.ceil(2 * c["half_m"] / 1852) + 1)
        step = 2 * c["half_m"] / (n - 1)
        pts = [(j, i) for j in range(n) for i in range(n)]  # row j from the south, column i from the west
        ll = [(c["lon"] + (-c["half_m"] + i * step) / c["kx"], c["lat"] + (-c["half_m"] + j * step) / c["ky"])
              for j, i in pts]
        want.append((c, n, step, ll))
    keys = {(round(lat * 60), round(lon * 60)) for _, _, _, ll in want for lon, lat in ll}
    got = {}
    with open(RAW / "etopo" / "etopo_vn.csv") as f:
        next(f); next(f)
        for line in f:
            la, lo, z = line.split(",")
            k = (round(float(la) * 60), round(float(lo) * 60))
            if k in keys:
                got[k] = float(z)
    for c, n, step, ll in want:
        z = [max(0, round(got[(round(lat * 60), round(lon * 60))])) for lon, lat in ll]
        c["terrain"] = dict(n=n, step_m=round(step, 1), z=z)


def build_city(c, wonders, proj):
    import numpy as np
    from .h3grid import to_map
    H = c["half_m"]
    P = lambda ll: [((lon - c["lon"]) * c["kx"], (lat - c["lat"]) * c["ky"]) for lon, lat in ll]
    inside = lambda p: abs(p[0]) <= H and abs(p[1]) <= H
    raw = c["raw"]

    # buildings: every vertex inside the square; nearest first under the caps
    bl, n_osm, n_h, n_l = [], 0, 0, 0
    for tags, ll in raw["buildings"]:
        pts = P(ll)
        if not any(inside(p) for p in pts):
            continue
        n_osm += 1
        if not all(inside(p) for p in pts):
            continue
        r = simplify_ring(pts, 1.0)
        if not r:
            continue
        h, src = height_dm(tags)
        cx, cy = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
        bl.append([math.hypot(cx, cy), src, [h, src] + flat(r), (c["lon"] + cx / c["kx"], c["lat"] + cy / c["ky"])])
    bl.sort(key=lambda b: b[0])
    none = [b for b in bl if b[1] == 0]
    for b, v in zip(none, ghsl_heights([b[3] for b in none])):
        if v is not None:
            b[1] = 3
            b[2][:2] = [round(v * 10), 3]
    roads = []
    for cls, ll in raw["roads"]:
        for piece in clip_line(P(ll), H):
            s = simplify_line(piece, 3.0)
            if s:
                roads.append([cls] + flat(s))
    roads.sort(key=lambda r: r[0])
    water, parks = [], []
    for tags, ll in raw["areas"]:
        r = clip_ring(P(ll), H)
        r = simplify_ring(r, 1.0) if len(r) >= 3 else None
        if not r:
            continue
        (parks if tags.get("leisure") or tags.get("landuse") else water).append(flat(r))
    coast_pieces = [p for line in chain(raw["coast"]) for p in clip_line(P(line), H)]
    for ring in sea_rings(coast_pieces, H):
        r = simplify_ring(ring, 1.0)
        if r:
            water.append(flat(r))
    rivers = [[w] + flat(s) for w, ll in raw["rivers"] for piece in clip_line(P(ll), H)
              for s in [simplify_line(piece, 3.0)] if s]
    rail = [[k] + flat(s) for k, ll in raw["rail"] for piece in clip_line(P(ll), H)
            for s in [simplify_line(piece, 3.0)] if s]

    stations, markets, osm_lm = [], [], []
    seen = set()
    for tags, ll in raw["points"]:
        pts = P(ll)
        x, y = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        if not inside((x, y)):
            continue
        x, y, name = round(x), round(y), tags.get("name")
        key = (name, x, y)
        if key in seen:
            continue
        seen.add(key)
        if name and tags.get("railway") == "station":
            metro = tags.get("station") in ("subway", "light_rail", "monorail") or tags.get("subway") == "yes" \
                or tags.get("light_rail") == "yes"
            stations.append(dict(name=name, kind="metro" if metro else "rail", x=x, y=y))
        if name and tags.get("amenity") == "marketplace":
            markets.append(dict(name=name, x=x, y=y))
        kind = next((v for k, v in LM_TAGS if tags.get(k) == v), None)
        if name and kind and (kind != "place_of_worship" or tags.get("wikidata")):
            osm_lm.append(dict(name=name, name_en=tags.get("name:en"), kind=kind, x=x, y=y, from_="osm",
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
    taken = {l["wiki"] for l in landmarks}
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
    out = dict(
        id=c["id"], name=c["name"], name_en=c["name_en"], province=c["province"], state_abbr=c["state_abbr"],
        origin=dict(lat=round(c["lat"], 7), lon=round(c["lon"], 7), **{"from": c["centre_from"]}), half_m=H,
        map=dict(x=round(float(mx), 2), y=round(float(my), 2), m_per_unit=round(1000 / UNIT, 3)), osm_date=OSM_DATE,
        sources=["h3_osm_vietnam", "etopo"] + (["wikidata"] if any(l["from"] == "wonders" for l in landmarks) else []),
        rules=[], buildings=[], roads=roads, water=water, rivers=rivers, parks=parks, rail=rail,
        stations=sorted(stations, key=lambda s: s["name"]), markets=sorted(markets, key=lambda s: s["name"]),
        landmarks=landmarks, terrain=c["terrain"], stats={})

    # cap the buildings (nearest the centre kept) until the file fits the budget
    def size(k):
        out["buildings"] = [b[2] for b in bl[:k]]
        return len(gzip.compress(json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))
    k = min(len(bl), MAX_BUILDINGS)
    if size(k) > MAX_GZ:
        lo, hi = 0, k
        while lo < hi:
            mid = (lo + hi + 1) // 2
            lo, hi = (mid, hi) if size(mid) <= MAX_GZ else (lo, mid - 1)
        k = lo
    kept = bl[:k]
    out["buildings"] = [b[2] for b in kept]
    capped = k < len(bl)
    out["stats"] = dict(buildings_osm=n_osm, buildings_kept=k, with_height=sum(b[1] == 1 for b in kept),
                        with_levels=sum(b[1] == 2 for b in kept), with_ghsl=sum(b[1] == 3 for b in kept),
                        no_height=sum(b[1] == 0 for b in kept))
    out["sources"] += ["game_ghsl_height_100m"] if out["stats"]["with_ghsl"] else []
    out["rules"] = rules(c, capped, k, len(bl), bl[k - 1][0] if capped and k else None)
    return out


def rules(c, capped, k, n, cap_r):
    H = c["half_m"]
    r = [
        "Map data © OpenStreetMap contributors, ODbL 1.0 (Geofabrik extract vietnam-261127.osm.pbf, 2026-11-27); "
        "this file is a derived database under the ODbL.",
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
        f"100 m cell holding the outline's vertex mean (a neighbourhood average, not that building's height); "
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
        "Rail: railway=rail → 0, railway=subway|light_rail → 1, only ways without a service tag (no yards, sidings, "
        "spurs); ways tagged railway=construction|abandoned|disused|proposed are not rail and are left out. Clipped, "
        "simplified at 3 m.",
        "Stations: named railway=station nodes or ways (a way at the mean of its vertices); metro when station=subway|"
        "light_rail|monorail or subway=yes or light_rail=yes, else rail. Markets: named amenity=marketplace.",
        f"Landmarks: every wonders.json item whose position (atlas map units, 0.1 unit ≈ 20 m) lies in the square, "
        f"first (wiki = its Wikidata item, or whc:<ref> for a World Heritage site); then named OSM tourism=museum|"
        f"attraction, historic=monument|memorial, and amenity=place_of_worship with a wikidata tag: those with a "
        f"wikidata or wikipedia tag first, each group nearest the origin first, up to {MAX_LANDMARKS} in "
        f"all; an OSM feature with a wonder's or a nearer feature's Wikidata item, or the same name within 100 m of a nearer "
        f"one, is skipped.",
        f"Terrain: ETOPO1 (NOAA, 1 arc-minute ≈ 1.8 km) elevation, the nearest sample to each point of an "
        f"{c['terrain']['n']} × {c['terrain']['n']} grid over the square (step {c['terrain']['step_m']} m), row by row "
        f"from the south-west, rounded to metres; below 0 (sea) → 0. Coarser than the city: a flat base, not relief.",
    ]
    if capped:
        r.append(f"Cap: {k} of {n} buildings kept, the nearest the origin (outline vertex mean within {cap_r:.0f} m), "
                 f"so the file stays under {MAX_GZ // 1000} kB gzipped and {MAX_BUILDINGS} buildings.")
    else:
        r.append(f"No cap: all {n} buildings fit the budget ({MAX_GZ // 1000} kB gzipped, {MAX_BUILDINGS} buildings).")
    r.append("OSM shows what volunteers have mapped: buildings, heights and levels are missing in places, so blank "
             "ground is not proof of no building.")
    return r


def build():
    if not PBF.exists():
        print(f"game_city: {PBF.relative_to(ROOT)} is absent; skipped (fetch it with "
              "`uv run python -m pipeline.build.h3grid fetch`)")
        return
    import numpy as np
    from .h3grid import to_map
    t0 = time.time()
    states = {s["abbr"]: s["name"] for s in json.load(open(ROOT / "web" / "data" / "states.json"))}
    wonders = json.load(open(ROOT / "web" / "data" / "wonders.json"))["wonders"]
    proj = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)
    centres()
    for c in CITIES:
        c["province"] = states[c["state_abbr"]]
        c["ky"] = R_M * math.pi / 180
        c["kx"] = c["ky"] * math.cos(math.radians(c["lat"]))
        (x0, x1), (y0, y1) = to_map(np.array([c["lon"]] * 2), np.array([c["lat"], c["lat"] + 0.01]))
        c["conv"] = -math.degrees(math.atan2(x1 - x0, y0 - y1))  # > 0: map up is clockwise from true north
    terrain(CITIES)
    read(CITIES)
    print(f"    read the extract in {time.time() - t0:.0f} s")
    OUT.mkdir(parents=True, exist_ok=True)
    for c in CITIES:
        t1 = time.time()
        out = build_city(c, wonders, proj)
        txt = json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        (OUT / f"{c['id']}.json").write_text(txt)
        gz = len(gzip.compress(txt.encode(), 9, mtime=0))
        counts = ", ".join(f"{k} {len(out[k])}" for k in ("buildings", "roads", "water", "rivers", "parks", "rail",
                                                          "stations", "markets", "landmarks"))
        print(f"    {c['id']}: {counts}; with height {out['stats']['with_height']}, levels "
              f"{out['stats']['with_levels']}, ghsl {out['stats']['with_ghsl']}, none {out['stats']['no_height']}, osm {out['stats']['buildings_osm']}; {len(txt) // 1024} kB, "
              f"{gz // 1024} kB gzipped; {time.time() - t1:.1f} s")
    print(f"    total {time.time() - t0:.0f} s")


if __name__ == "__main__":
    build()
