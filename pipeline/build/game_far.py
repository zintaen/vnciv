"""The far city of the role-play's city view (web/js/ext/game/farcity.js): every building of the street tiles around a
scene as one light box, and the ground between them as one mask picture. Built from what is there already: the street
tiles' archive (game_streets.py: OpenStreetMap, Microsoft and Google footprints merged, with their heights) and the
full-tag OSM store (osm_full.py: water, green, roads; its buildings where no street tile exists).

The parts of a block of game_fartiles.py, which builds and packs them:

boxes: 8 bytes a building, by tile, the ones that show most first (a prefix of a tile is its coarser level):
int16 x, y (metres × 40 from the tile's centre), uint8 w, d (√ coded: (b / 255)² × 300 m), uint8 angle (b / 255 × 180°),
uint8 height ((b / 255)² × 500 m). picture: G green in 8 steps, B water in 4, both full: sand (a PNG of 32 colours: masks); its R is the
streets', drawn by the browser from their lines.
ways: 12 bytes a piece of road, the widest first: int16 x0, y0, x1, y1 (metres × 2 from the block's centre),
uint8 width (m × 4), uint8 lanes that carry traffic (0: none; + 16: one way), uint8 z0, z1 (m × 4 the deck lies over the ground).
trees: 8 bytes each of OpenStreetMap's single ones (known_trees); the rest is laid by the browser (fartrees.js).
names: what the city view's search finds (../web/js/ext/game/places.js): {wards: [name], places:
[[name, kind, x, y, ward, other names?, a street's heading there (°, 0 north, clockwise)?]] the most important first, numbers: {street: [[house number, x, y], …]}}, x, y
map metres from the block's centre (x east, y north).
"""
from __future__ import annotations

import gzip
import json
import math

import numpy as np

from .. import osm_fixes
from ..fetch import ROOT
from .game_city import simplify_line
from .ground_cover import kind_of
from .game_streets import MANIFEST, SIDE, M, Z
from .h3grid import to_map
from .osm_full import dec

SOURCES = ["h3_osm_vietnam", "h3_ms_buildings", "game_google_buildings", "game_google_heights", "game_ghsl_height_100m"]  # (pipeline/sources.py ids: the licences page)
MIN_M2 = 18
W_MAX, H_MAX, SHRINK = 300.0, 500.0, 0.8
RULES = ["Buildings: the street tiles' own (OpenStreetMap, Microsoft, Google footprints; data/game/streets.json's rules), "
         f"each as its smallest rectangle, ≥ {MIN_M2} m²; where no street tile exists, OpenStreetMap's own outlines (levels × 3.2 m, else 7 m). Roof and wall colours are illustrative.",
         "Ground: OpenStreetMap roads at a width by class, green land use and water areas; bridge decks lifted by an even ramp.",
         "Trees: OpenStreetMap's single ones where they stand; the rest illustrative, laid by the browser (in green areas, along wide streets, in yards)."]
# drawn widths, m (between the kerbs, by highway=*)
ROAD_M = dict(motorway=26, trunk=24, primary=18, secondary=14, tertiary=11, motorway_link=9, trunk_link=9, primary_link=9,
              secondary_link=8, tertiary_link=8, unclassified=8, residential=7, living_street=6, pedestrian=8, service=5,
              road=7, track=4, footway=2.5, path=2)
GREEN = {("leisure", "park"): 1, ("leisure", "garden"): 1, ("landuse", "forest"): 1, ("natural", "wood"): 1,
         ("natural", "scrub"): .8, ("natural", "wetland"): .7, ("landuse", "orchard"): .9, ("landuse", "grass"): .7,
         ("natural", "grassland"): .7, ("leisure", "golf_course"): .7, ("leisure", "pitch"): .6, ("landuse", "meadow"): .7,
         ("landuse", "farmland"): .6, ("landuse", "cemetery"): .5, ("landuse", "village_green"): .7,
         ("landuse", "recreation_ground"): .6, ("landuse", "plant_nursery"): .8, ("leisure", "nature_reserve"): .9}


def box_of(P):
    """The smallest-area rectangle round a footprint → (cx, cy, w, d, angle 0…π), w along the angle. An L or a U fills
    less than its rectangle: below SHRINK of it the box shrinks to the footprint's own area."""
    P = np.asarray(P, float)
    e = np.roll(P, -1, 0) - P
    a = np.arctan2(e[:, 1], e[:, 0])[np.hypot(e[:, 0], e[:, 1]) > .5]
    best = None
    for t in np.unique(np.round(a % (math.pi / 2), 2)) if len(a) else [0.0]:
        c, s = math.cos(t), math.sin(t)
        u, v = P[:, 0] * c + P[:, 1] * s, P[:, 1] * c - P[:, 0] * s
        w, d = np.ptp(u), np.ptp(v)
        if best is None or w * d < best[0]:
            mu, mv = (u.max() + u.min()) / 2, (v.max() + v.min()) / 2
            best = (w * d, mu * c - mv * s, mu * s + mv * c, w, d, t)
    A, cx, cy, w, d, t = best
    x, y = P[:, 0], P[:, 1]
    area = abs((x * np.roll(y, -1) - np.roll(x, -1) * y).sum()) / 2
    if area < SHRINK * A:
        k = math.sqrt(area / max(A, 1e-6))
        w, d = w * k, d * k
    return cx, cy, w, d, t


def pack(rows):
    """[(x, y, w, d, angle, h)] (metres from the tile's centre) → the tile's bytes, the largest silhouettes first."""
    a = np.array(rows, float).reshape(-1, 6)
    a = a[np.argsort(-(a[:, 2] * a[:, 3] + (a[:, 2] + a[:, 3]) * a[:, 5] * 1.5), kind="stable")]
    out = np.zeros(len(a), dtype=[("p", "<i2", 2), ("b", "u1", 4)])
    out["p"] = np.clip(np.round(a[:, :2] * 40), -32767, 32767)
    q = lambda v, m: np.clip(np.round(np.sqrt(np.clip(v, 0, m) / m) * 255), 1, 255)  # noqa: E731
    out["b"][:, 0], out["b"][:, 1] = q(a[:, 2], W_MAX), q(a[:, 3], W_MAX)
    out["b"][:, 2] = np.round((a[:, 4] % math.pi) / math.pi * 255)
    out["b"][:, 3] = q(a[:, 5], H_MAX)
    return out.tobytes()


CHUNK = 32  # tiles a side: what is read from the store at once (the blocks in it share it)
_CHUNK = {}


def osm_chunk(db, cx, cy):
    """The store's roads, water and land use that may reach into chunk (cx, cy) → [(fam, kind, tags, rings (map units), box)]."""
    if _CHUNK.get("at") != (cx, cy):
        pad, t, rows = 8, [cx * CHUNK, (cx + 1) * CHUNK - 1, cy * CHUNK, (cy + 1) * CHUNK - 1], []
        # (tiles: a long way's vertex mean may lie outside; the big water relations are asked for farther off)
        q = "SELECT fam, kind, geom, tags, oid FROM feat WHERE fam IN ('road', 'landuse', 'water', 'amenity', 'worship', 'tourism', 'market') AND kind != 'p' AND (tx BETWEEN ? AND ? AND ty BETWEEN ? AND ? OR (kind = 'm' AND tx BETWEEN ? AND ? AND ty BETWEEN ? AND ?))"
        for fam, kind, geom, tags, oid in db.execute(q, (t[0] - pad, t[1] + pad, t[2] - pad, t[3] + pad, t[0] - 90, t[1] + 90, t[2] - 90, t[3] + 90)):
            ll = dec(geom)
            if fam == "road" and kind == "l":  # ponytail: a corrected CLOSED way keeps OSM's line here (the store drops its last point); none is corrected yet
                ll = [osm_fixes.line(oid, r) for r in ll]
            rings = [np.stack(to_map(p[:, 0], p[:, 1]), 1) for p in map(np.array, ll)]
            lo, hi = np.min([r.min(0) for r in rings], 0), np.max([r.max(0) for r in rings], 0)
            if hi[0] >= t[0] * SIDE and lo[0] <= (t[1] + 1) * SIDE and hi[1] >= t[2] * SIDE and lo[1] <= (t[3] + 1) * SIDE:
                rows.append((fam, kind, json.loads(tags), rings, (*lo, *hi)))
        _CHUNK.update(at=(cx, cy), rows=rows, box=np.array([r[4] for r in rows]).reshape(-1, 4), fam=np.array([r[0] for r in rows]))
    return _CHUNK


def osm_box(db, x0, y0, x1, y1, fams):
    """The store's rows of `fams` that reach into the map-unit box (inside one chunk) → (fam, kind, tags, [rings as map-unit arrays])."""
    c = osm_chunk(db, math.floor(x0 / SIDE / CHUNK), math.floor(y0 / SIDE / CHUNK))
    assert (math.ceil(x1 / SIDE / CHUNK) - 1, math.ceil(y1 / SIDE / CHUNK) - 1) == (math.floor(x0 / SIDE / CHUNK), math.floor(y0 / SIDE / CHUNK)), "osm_box: a box in one chunk only"
    b = c["box"]
    for i in np.flatnonzero((b[:, 2] >= x0) & (b[:, 0] <= x1) & (b[:, 3] >= y0) & (b[:, 1] <= y1) & np.isin(c["fam"], fams)):
        yield c["rows"][i][:4]


def mask(db, x0, y0, side, px):
    """The ground's picture over the map-unit square → array of 3 (red: sand, green, water)."""
    from PIL import Image
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    n = px * 2
    tr = from_origin(x0, -y0, side / n, side / n)  # (map y grows southward: rows go down with it)
    poly = lambda rr: {"type": "Polygon", "coordinates": [[(float(a), -float(b)) for a, b in np.vstack([r, r[:1]])] for r in rr if len(r) > 2]}  # noqa: E731
    green, water, sand = [], [], []
    for fam, kind, tags, rings in osm_box(db, x0, y0, x0 + side, y0 + side, ("landuse", "water")):
        if fam == "water":
            if kind in ("a", "m"):
                water.append((poly(rings), 255))
            elif tags.get("waterway") in ("river", "canal", "stream"):
                try:
                    w = float(tags.get("width", ""))
                except ValueError:
                    w = dict(river=20, canal=10, stream=3)[tags["waterway"]]
                h = min(w, 60) / M / 2
                for r in rings:
                    for a, b in zip(r[:-1], r[1:]):
                        l = math.dist(a, b)
                        if l:
                            nx, ny = -(b[1] - a[1]) / l * h, (b[0] - a[0]) / l * h
                            water.append((poly([np.array([(a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny), (b[0] - nx, b[1] - ny), (a[0] - nx, a[1] - ny)])]), 255))
        else:
            if kind in ("a", "m") and kind_of(tags) == "sand":
                sand.append((poly(rings), 255))
            g = max((v for k, v in GREEN.items() if tags.get(k[0]) == k[1]), default=0)
            if g and kind in ("a", "m"):
                green.append((sum(np.ptp(r[:, 0]) * np.ptp(r[:, 1]) for r in rings[:1]), poly(rings), round(255 * g)))
    green.sort(key=lambda g: -g[0])  # (a pitch inside a park over the park)
    draw = lambda s: rasterize(s, out_shape=(n, n), transform=tr, dtype="uint8") if s else np.zeros((n, n), np.uint8)  # noqa: E731
    G, B, R = (np.array(Image.fromarray(draw(q)).resize((px, px), Image.BOX)) for q in ([g[1:] for g in green], water, sand))
    return np.stack([R, G, B], -1)


# a road's lanes of traffic by class (0: no vehicles drawn on it)
LANES = dict(motorway=4, trunk=4, primary=4, secondary=3, tertiary=2, motorway_link=1, trunk_link=1, primary_link=1, secondary_link=1, tertiary_link=1, unclassified=2, residential=1)
DECK, RAMP = 11.0, 0.07  # m a bridge over water is lifted at most (the river ships' clearance is OSM's nowhere), and its slope


def ways(db, x0, y0, side):
    """The area's roads as straight pieces, m from its centre (y north): [(x0, y0, x1, y1, width, lanes, z0, z1)], widest first.
    A piece belongs to the area its middle lies in (areas side by side: game_fartiles.py)."""
    out, c = [], (x0 + side / 2, y0 + side / 2)
    for _, kind, tags, rings in osm_box(db, x0, y0, x0 + side, y0 + side, ("road",)):
        hw = tags.get("highway")
        w = ROAD_M.get(hw)
        if not w or tags.get("tunnel") == "yes" or tags.get("area") == "yes" or hw in ("footway", "path", "track"):
            continue
        n = LANES.get(hw, 0)
        one = 16 if n and tags.get("oneway") == "yes" else 0
        if tags.get("oneway") == "yes" and hw in ("motorway", "trunk", "primary", "secondary", "tertiary"):  # (one carriageway of two)
            try:
                w = 3.4 * min(6, max(2, int(tags.get("lanes", "0")))) if tags.get("lanes") else w * .6
            except ValueError:
                w *= .6
        for r in rings:
            P = np.stack([(r[:, 0] - c[0]) * M, (c[1] - r[:, 1]) * M], 1)
            deck = tags.get("bridge") not in (None, "no")
            if len(P) < 2:
                continue
            if deck:  # up and down again, a piece every 25 m
                at = np.r_[0, np.hypot(*np.diff(P, axis=0).T).cumsum()]
                k = np.linspace(0, at[-1], max(2, int(at[-1] / 25) + 1))
                P = np.stack([np.interp(k, at, P[:, 0]), np.interp(k, at, P[:, 1])], 1)
                z = np.minimum(np.minimum(k, at[-1] - k) * RAMP + 2, DECK)
            else:
                P = np.array(simplify_line([tuple(q) for q in P], 1.0) or P)
                z = np.zeros(len(P))
            for (ax, ay), (bx, by), za, zb in zip(P[:-1], P[1:], z[:-1], z[1:]):
                if max(abs(ax + bx), abs(ay + by)) < side * M and max(abs(ax), abs(ay), abs(bx), abs(by)) < 16000 and math.hypot(bx - ax, by - ay) > .5:
                    out.append((ax, ay, bx, by, w, n + one, za, zb))
    return sorted(out, key=lambda q: -q[4])


def pack_ways(rows):
    a = np.array(rows, float)
    out = np.zeros(len(a), dtype=[("p", "<i2", 4), ("b", "u1", 4)])
    out["p"] = np.round(a[:, :4] * 2)
    out["b"] = np.clip(np.round(a[:, 4:] * [4, 1, 4, 4]), 0, 255)
    return out.tobytes()


def known_trees(db, x0, y0, side):
    """The trees that OpenStreetMap has one by one → bytes, int16 [tile x, tile y, metres east × 40, north × 40 of its centre] each. All
    others are laid in the browser, from the streets and the green of the picture (web/js/ext/game/fartrees.js)."""
    out = []
    for lon, lat in db.execute("SELECT lon, lat FROM feat WHERE fam='tree' AND tx BETWEEN ? AND ? AND ty BETWEEN ? AND ?", (x0 // SIDE, (x0 + side) // SIDE, y0 // SIDE, (y0 + side) // SIDE)):
        X, Y = (float(v[0]) / SIDE for v in to_map(np.array([lon]), np.array([lat])))
        tx, ty = math.floor(X), math.floor(Y)
        out.append((tx, ty, round((X - tx - .5) * SIDE * M * 40), round((ty + .5 - Y) * SIDE * M * 40)))
    return np.array(sorted(out), "<i2").tobytes()


# well-known things the footprints alone show wrongly, as the boxes they are made of. at: lon, lat; boxes: (x east, y north,
# w, d, angle °, height) in metres from it; clear: m round it where the data's own boxes go
SHAPES = {"hcm": [
    dict(name="Landmark 81", at=(106.721909, 10.794768), clear=36, boxes=[  # (square tubes bundled, each of its own height; 461 m with the mast)
        (0, 0, 17, 17, 0, 398), (0, 0, 3, 3, 0, 461), (15, 0, 14, 17, 0, 352), (-15, 0, 14, 17, 0, 372), (0, 15, 17, 14, 0, 330), (0, -15, 17, 14, 0, 312),
        (15, 15, 14, 14, 0, 262), (-15, 15, 14, 14, 0, 292), (15, -15, 14, 14, 0, 232), (-15, -15, 14, 14, 0, 205), (0, 0, 62, 58, 0, 22)]),
]}


def shapes(scene, x0, y0):
    """SHAPES → [(tile x, tile y, x, y, clear, [(x, y, w, d, angle, h)])], metres from the tile's centre."""
    out = []
    for s in SHAPES.get(scene, []):
        X, Y = (float(v) for v in to_map(np.array(s["at"][0]), np.array(s["at"][1])))
        tx, ty = math.floor(X / SIDE), math.floor(Y / SIDE)
        x, y = (X - (tx + .5) * SIDE) * M, ((ty + .5) * SIDE - Y) * M
        out.append((tx, ty, x, y, s["clear"], [(x + b[0], y + b[1], b[2], b[3], math.radians(b[4]), b[5]) for b in s["boxes"]]))
    return out


# what a place is to the search: the first of these tags it has → its kind (web/js/ext/game/places.js KINDS) and weight
PLACE = [("railway", "station", 9), ("amenity", "marketplace market", 9), ("tourism", "museum attraction gallery", 9), ("historic", "", 7),
         ("amenity", "university college school hospital clinic police post_office townhall courthouse theatre cinema library place_of_worship ferry_terminal bus_station community_centre", 6),
         ("leisure", "park stadium sports_centre garden water_park", 6), ("shop", "mall supermarket", 6), ("tourism", "hotel hostel", 4),
         ("natural", "water", 4), ("waterway", "river canal stream", 3), ("office", "diplomatic government", 4), ("building", "apartments commercial office", 3),
         ("landuse", "residential industrial commercial cemetery", 3), ("man_made", "bridge tower", 3), ("place", "", 5), ("amenity", "", 1), ("shop", "", 1), ("tourism", "", 2), ("office", "", 1), ("leisure", "", 1), ("building", "", 1)]


def names(db, city, x0, y0, side):
    """The area's named streets, places and house numbers from the OSM store → the search's document."""
    from rasterio.features import rasterize
    from rasterio.transform import from_origin

    from .game_hud import wards
    (W,), q = (lambda r: (list(r[0].values()), r[1]))(wards([{**city, "half_m": side * M / 2}]))
    n = 2000
    grid = rasterize([({"type": "MultiPolygon", "coordinates": [[[(a / q, -b / q) for a, b in zip(r[::2] + r[:1], r[1::2] + r[1:2])]] for r in rings]}, i + 1) for i, (_, _, rings) in enumerate(W)],
                     out_shape=(n, n), transform=from_origin(x0, -y0, side / n, side / n), dtype="uint16")
    cx, cy = city["map"]["x"], city["map"]["y"]

    def at(x, y):  # map units → (metres east, metres north, ward)
        i, j = (int((v - o) / side * n) for v, o in ((x, x0), (y, y0)))
        return round((x - cx) * M), round((cy - y) * M), int(grid[j, i]) - 1

    ways, places, numbers = {}, {}, {}
    t0, t1 = (math.floor(x0 / SIDE), math.floor(y0 / SIDE)), (math.floor((x0 + side) / SIDE), math.floor((y0 + side) / SIDE))
    for fam, geom, tags, lon, lat in db.execute("SELECT fam, geom, tags, lon, lat FROM feat WHERE tx BETWEEN ? AND ? AND ty BETWEEN ? AND ? AND (tags LIKE '%\"name\"%' OR tags LIKE '%addr:housenumber%')", (t0[0] - 1, t1[0] + 1, t0[1] - 1, t1[1] + 1)):
        t, p = json.loads(tags), np.array(dec(geom)[0] if geom else [(lon, lat)])
        P = np.stack(to_map(p[:, 0], p[:, 1]), 1)
        P = P[(P[:, 0] > x0) & (P[:, 0] < x0 + side) & (P[:, 1] > y0) & (P[:, 1] < y0 + side)]
        if not len(P):
            continue
        name, num, street = t.get("name"), t.get("addr:housenumber"), t.get("addr:street")
        if fam == "road":
            if name and t.get("highway") in ROAD_M:
                ways.setdefault(name, []).append(P)
            continue
        if fam in ("barrier", "building_part", "tree", "lamp", "power_line"):
            continue
        x, y = P.mean(0)
        if num and street:
            numbers.setdefault(street, {}).setdefault(num, at(x, y)[:2])
        if name:
            k, w = ("bus_stop", 0) if fam == "bus_stop" else next(((t[k] if t[k] != "yes" else k, w) for k, v, w in PLACE if k in t and (not v or t[k] in v.split())), (fam, 0))
            alt = sorted({t[a] for a in ("name:vi", "name:en", "alt_name", "old_name", "short_name", "official_name") if t.get(a)} - {name})
            X, Y, wd = at(x, y)
            w += 3 * ("wikidata" in t or "wikipedia" in t) + min(2, float(np.ptp(P, 0).max()) * M / 150)
            old = places.get((name, wd))
            if not old or old[0] < w:
                places[(name, wd)] = (w, [name, k, X, Y, wd] + ([alt] if alt else []))
    # a street: its ways that lie within some 200 m of each other (a number street, "Đường số 2", is many streets)
    for name, ww in ways.items():
        cell, up = {}, list(range(len(ww)))
        find = lambda i: i if up[i] == i else find(up[i])  # noqa: E731
        for i, P in enumerate(ww):
            seg = np.concatenate([np.linspace(a, b, max(2, int(np.hypot(*(b - a)) * M / 100) + 1)) for a, b in zip(P[:-1], P[1:])]) if len(P) > 1 else P
            ww[i] = seg
            for c in {(int(a), int(b)) for a, b in seg}:  # (a cell is a map unit: 200 m)
                for d in ((0, 0), (1, 0), (0, 1), (1, 1), (-1, 0), (0, -1), (-1, -1), (1, -1), (-1, 1)):
                    j = cell.get((c[0] + d[0], c[1] + d[1]))
                    if j is not None:
                        up[find(i)] = find(j)
                cell.setdefault(c, i)
        groups = {}
        for i in range(len(ww)):
            groups.setdefault(find(i), []).append(ww[i])
        for g in groups.values():
            A = np.concatenate(g)
            L = sum(float(np.hypot(*np.diff(P, axis=0).T).sum()) for P in g) * M
            m = (A.min(0) + A.max(0)) / 2
            P = min(g, key=lambda P: np.hypot(*(P - m).T).min())
            i = int(np.hypot(*(P - m).T).argmin())
            x, y = P[i]  # (the way's own point nearest its middle, and its heading there)
            u = P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]
            X, Y, wd = at(x, y)
            places[(name, wd, X, Y)] = (1 + min(8, L / 400), [name, "street", X, Y, wd, [], round(math.degrees(math.atan2(u[0], -u[1]))) % 180])
    rows = [r for _, r in sorted(places.values(), key=lambda v: -v[0])]
    return dict(osm_date=json.loads(MANIFEST.read_text())["osm_date"], wards=[w[0] for w in W], places=rows, numbers={s: [[a, *xy] for a, xy in v.items()] for s, v in sorted(numbers.items())})


def scene_heights(scene):
    """The scene's own heights (its buildings are drawn from its file, not from the street tiles) → f(x, y) (metres from its map
    point, y north) → the height of the building whose middle is within 8 m, or None."""
    from .game_city import unpack_rows
    d = json.loads((ROOT / f"web/data/game/{scene}.json").read_text())
    rows = [r for r in d["buildings"] + unpack_rows(d["buildings_ms"]) if r[0]]
    P = np.array([box_of(np.array(r[2:], float).reshape(-1, 2))[:2] for r in rows])
    H, half = np.array([r[0] / 10 for r in rows]), d["half_m"]

    def at(x, y):
        if max(abs(x), abs(y)) > half:
            return None
        q = ((P - (x, y)) ** 2).sum(1)
        i = int(q.argmin())
        return float(H[i]) if q[i] < 64 else None
    return at


def tile_boxes(rd, db, tx, ty, special=(), height=lambda x, y: None):
    """One street tile's buildings as boxes [(x, y, w, d, angle, h)] (metres from its centre), and how many are from OSM alone. height(x, y) (map metres, y north): one known better."""
    raw = rd.get(Z, tx, ty)
    rows, own = [], 0
    if raw:
        d = json.loads(gzip.decompress(raw))
        ctx = d["ctx"]
        mine = d["buildings"][:ctx[0]] + d["buildings_ms"][:ctx[1]]  # (the rest are the neighbours')
        for b in mine:
            q = box_of(np.array(b[2:], float).reshape(-1, 2))
            rows.append((*q, height((tx + .5) * SIDE * M + q[0], q[1] - (ty + .5) * SIDE * M) or b[0] / 10 or 7))
    else:  # no street tile: OSM's own outlines (their levels, else two storeys)
        for geom, tags in db.execute("SELECT geom, tags FROM feat WHERE tx=? AND ty=? AND fam='building' AND kind IN ('a','m')", (tx, ty)):
            p, t = np.array(dec(geom)[0]), json.loads(tags)
            X, Y = to_map(p[:, 0], p[:, 1])
            try:
                h = float(t.get("height") or 3.2 * float(t.get("building:levels") or 2))
            except ValueError:
                h = 7
            rows.append((*box_of(np.stack([(X - (tx + .5) * SIDE) * M, ((ty + .5) * SIDE - Y) * M], 1)), h))
        own = len(rows)
    rows = [r for r in rows if r[2] * r[3] >= MIN_M2 and abs(r[0]) < 800 and abs(r[1]) < 800]
    for sx, sy, x, y, clear, boxes in special:
        if (sx, sy) == (tx, ty):
            rows = [r for r in rows if math.hypot(r[0] - x, r[1] - y) > clear] + boxes
    return rows, own
