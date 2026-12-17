"""C14 street detail: the streets, building footprints and the core road graph wherever the role-play player can be
outside the 65 scene squares, cut into a quadtree of small tiles over the atlas map units and written as one PMTiles
archive plus a small manifest. Each tile is a mini scene in the scenes' own format (web/data/game/<id>.json: roads,
buildings, buildings_ms, water, rivers, rail) plus its look tags (game_look.py rows) and its core road graph
(core_roads.build_scene), so the 3D draws, fits, furnishes and simulates it with the scenes' code (world/streets.js,
world/place.js, geom.js, core/sim.js).

    uv run --group h3 python -m pipeline.build.game_streets
        → web/dev/streets/vnciv_streets_<sha10>.pmtiles (gitignored) + web/data/game/streets.json

Not an ext_* builder (the normal build never runs it). Needs the OSM extract and the Microsoft footprints
(data/raw/big/h3_osm_vietnam, h3_ms_buildings); the first pass over them is cached in data/interim/streets/ (delete it
after a new extract). Format: docs/DATA_CONTRACTS.md "Role-play street detail"; client: web/js/ext/game/detail/.
"""
from __future__ import annotations

import datetime as dt
import functools
import gzip
import hashlib
import json
import math
import os
import pickle
import time

import numpy as np

from ..fetch import ROOT
from .game_city import (MS, OSM_DATE, PBF, AREA_TAGS, height_dm, simplify_ring, simplify_line, clip_line, clip_ring,
                        sea_rings, chain, ms_new, num, flat, inside_ring)
from . import core_roads as CR
from . import game_look as LK
from .game_ghsl import debias_ghsl_buildings

INTERIM = ROOT / "data" / "interim" / "osmfull" / "streets"  # (own cache: more building tags than data/interim/streets)
OUT_DIR = ROOT / "web" / "dev" / "streets"  # served by `pipeline serve` at /dev/streets/ (the deploy drops web/dev)
MANIFEST = ROOT / "web" / "data" / "game" / "streets.json"
INFER = ROOT / "web" / "data" / "catalog" / "infer.json"
norm = lambda n: n.lower().replace("thành phố ", "").replace("tp. ", "").replace("tỉnh ", "").strip()  # noqa: E731
TILES_ORIGIN = "https://tiles.atlasvn.online"

WORLD = 16384.0         # map units of the z0 tile (as the country layer)
Z = 12                  # tile side = 4 map units = 800 m
M = 200.0               # metres per map unit
SIDE = WORLD / 2 ** Z
H = SIDE * M / 2        # 400 m: a tile's half side in metres
PAD_M = 40              # roads, water, rails kept this far beyond the tile (the fit and the clearance checks)
CTX_M = 20              # the neighbours' buildings within this of the tile's edge come along as context (not drawn)
CORRIDOR_M = 1500       # tiles within this of a rail or road leg of travel.json
SCENE_R_M = 6000        # … or of a scene's origin
HERITAGE_R_M = 3000     # … or of a world heritage site or landmark of wonders.json (Hội An, Mỹ Sơn, Tràng An …)
MAX_GZ = 150_000        # gzip bytes per tile (the country layer's budget); over it the Microsoft footprints are thinned
CELL = 0.02             # degrees: the corridor's pre-filter grid
RIVER_HW = 200          # m: a river line's half width at most (core/space.js caps the width at 400): kept this much farther
# drawn rows (the scenes' classes, game_city.ROAD_CLS) + 6 service; the graph keeps core_roads' classes 0–6
ROW_CLS = {**{k: v for k, v in CR.CLS.items() if v <= 5}, "service": 6}
WATER_TAGS = [t for t in AREA_TAGS if t[0] in ("natural", "waterway", "water") and t != ("natural", "reef")]
RAIL = {"rail": 0, "subway": 1, "light_rail": 1, "monorail": 1}
ATTRIBUTION = ("© OpenStreetMap contributors (ODbL); Microsoft Global ML Building Footprints (CDLA Permissive 2.0); "
               "Google Open Buildings v3 (CC BY 4.0; used here under its ODbL option)")

RULES = [
    "Map data © OpenStreetMap contributors, ODbL 1.0 (Geofabrik extract vietnam-261127.osm.pbf, 2026-11-27) and "
    "Microsoft Global ML Building Footprints (CDLA Permissive 2.0, distributed under the ODbL with OSM); this archive is "
    "a derived database under the ODbL.",
    f"Tiles: z{Z} of the quadtree over the atlas map units (side {SIDE:g} map units = {2 * H:g} m), those within "
    f"{CORRIDOR_M / 1000:g} km of a rail or road leg of travel.json or {SCENE_R_M / 1000:g} km of a scene's origin "
    "or under a built city hex of the 2D map (tools/city_tiles.mjs) "
    "(the player moves only by walking, driving and those legs: no teleport), holding at least one street or building, "
    "none in an area under foreign occupation (Hoàng Sa: game_city.OCCUPIED). "
    "Inside a scene square the client draws the scene, not the tile.",
    "Frame: local metres from the tile's centre, x east = (map x − centre) × 200, y north = (centre − map y) × 200: "
    "the country layer's frame (neighbouring tiles join exactly). A scene's own frame is its origin's local "
    "equirectangular metres, turned from this one by the grid convergence there (a few metres at a square's edge).",
    f"roads: OpenStreetMap highway=* ways as the scenes' rows (0 motorway/trunk + links, 1 primary, 2 secondary, "
    f"3 tertiary, 4 residential/unclassified/living_street/road, 5 pedestrian, 6 service), simplified once per way "
    f"with Douglas-Peucker at 3 m to integer metres, each tile holding the segments that reach within {PAD_M} m of it "
    "whole (so two tiles fit a segment alike); the client draws the part inside, every class (the country layer's "
    "motorway/trunk/primary strips step aside under a drawn tile).",
    "buildings: OpenStreetMap closed ways building=* (not no), by the tile holding their vertex mean, simplified at 1 m "
    "to integer metres; [height dm, src, x0, y0, …], src 1 OSM height, 2 building:levels × 3.2 m, 3 the GHS-BUILT-H 2018 "
    "average net building height of the 100 m cell holding the vertex mean (a cell average, not the building's: as the "
    "scenes), 0 none (the client chooses). buildings_ms: Microsoft footprints whose vertex mean is in no OSM outline and "
    "that hold no OSM outline's vertex mean (game_city.ms_new), src 4 their own height, else 3 GHSL, else 0. ctx: [osm, ms] counts of each list that are the "
    f"tile's own; the rest are the neighbours' within {CTX_M} m of the edge, sent for the fit only (never drawn here).",
    "look: the scenes' look rows (game_look.py) for the tile's own OSM buildings that carry a look tag.",
    f"water: natural=water, waterway=riverbank, water=river|lake areas and the sea (natural=coastline), clipped {PAD_M} m "
    "beyond the tile; land: the islands (inner rings) of those areas, land again; rivers: waterway=river|canal lines [width m (0 = not tagged), …] (200 m farther out: a wide river's centre line); rail: railway=rail (0), "
    "subway/light_rail/monorail (1) without a service tag. Context for the clearance checks: the country layer draws "
    "water and rails.",
    "core: the world core road graph of the tile (core_roads.build_scene on the ways of classes 0–6 within 150 m of "
    "it; same fields as web/data/core/roads/<scene>.json, without coverage), so the shared sim runs on it.",
    f"Size: a tile over {MAX_GZ // 1000} kB gzipped keeps its OSM buildings and a hash-ordered share of its ML "
    "footprints, the Google ones first to go (stats.ms_thinned, gob_thinned).",
    "Google Open Buildings v3 (confidence ≥ 0.70) fill where neither an OSM outline nor a kept Microsoft footprint is: "
    "neither centre in the other, bounding-box IoU ≤ 0.3, no vertex of one inside the other. They follow the Microsoft "
    "ones in buildings_ms (gob: [own, context] counts at the end of each part); heights: GHSL (src 3) or inferred.",
    "Building parts (building:part=*, the full-tag store) are rows of buildings with their own height; their min_height "
    "(or building:min_level × 3.2 m) is the look row's last field. An outline goes when its parts cover half of it or "
    "more (stats.parts_parents).",
    "Heights: a row with no OSM, Microsoft or GHSL height takes catalog/infer.json's (height_by_tag, then height by the "
    "tile's settlement and the footprint's area): src 10 + k, k = the index of the rule id in the tile's infer list "
    "(illustrative). settlement: city / town / rural by the tile's own footprints per km² (infer.json settlement).",
    "things (the full-tag store, osm_full.tile_extras): arch (catalog ids, data/catalog/osm_map.json), pts [[a, x, y, "
    "heading rad (x east, y north), nature]] (trees, lamps, poles, signals, stops, benches, bins, hydrants, gates, "
    "shop and amenity signs on the wall facing the road …; a = -1: a tree without a species, nature 1: the fill rule "
    "picks it), lines [[a, nature, x0, y0, …]] (power lines, tree rows, walls, fences) cut to the tile. province / "
    "region: the province holding the tile's centre (states.json abbreviation) and its VHLSS region (vehmix.json).",
]


# --- the tile set ------------------------------------------------------------------------------------------------------
def city_tiles():
    """→ set of (x, y) z12 tiles under the 2D map's built city hexes (tools/city_tiles.mjs: the map's own cityHexes)."""
    import subprocess
    js = subprocess.run(["node", str(ROOT / "tools" / "city_tiles.mjs"), f"{SIDE:g}"], check=True, capture_output=True)
    return {(x, y) for x, y in json.loads(js.stdout)}


def tileset():
    """→ sorted [(x, y)] z12 tiles within CORRIDOR_M of a rail/road leg or SCENE_R_M of a scene origin, or under a
    built city hex of the 2D map (where the map's city art steps aside for footprints, a tile must exist)."""
    from .game_country import densify
    out = city_tiles()

    def disc(px, py, r_m):
        r = r_m / M
        for tx in range(math.floor((px - r) / SIDE), math.floor((px + r) / SIDE) + 1):
            for ty in range(math.floor((py - r) / SIDE), math.floor((py + r) / SIDE) + 1):
                dx = max(tx * SIDE - px, 0, px - (tx + 1) * SIDE)
                dy = max(ty * SIDE - py, 0, py - (ty + 1) * SIDE)
                if dx * dx + dy * dy <= r * r:
                    out.add((tx, ty))
    for c in json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]:
        disc(c["map"]["x"], c["map"]["y"], SCENE_R_M)
    for w in json.loads((ROOT / "web/data/wonders.json").read_text())["wonders"]:
        if w.get("rule") == "world_heritage" or w.get("kind") == "landmark":
            disc(w["x"], w["y"], HERITAGE_R_M)
    for leg in json.loads((ROOT / "web/data/game/travel.json").read_text())["legs"]:
        if leg["mode"] in ("rail", "road"):
            for px, py in densify(leg["path"], CORRIDOR_M / M / 2):
                disc(px, py, CORRIDOR_M)
    return sorted(k for k in out if not occupied(k))


@functools.lru_cache(None)
def _occ():
    from .game_country import occupied_areas
    return occupied_areas()


def occupied(k):
    """Is z12 tile k in an area under foreign occupation (Hoàng Sa, game_city.OCCUPIED)? The scene shows those
    structures plain, no street life: no tile there."""
    x, y = k
    return any(x0 <= (x + 1) * SIDE and x * SIDE <= x1 and y0 <= (y + 1) * SIDE and y * SIDE <= y1
               for x0, y0, x1, y1, _ in _occ())


def cells_of(tiles):
    """The CELL° lon/lat cells that the tiles (and their PAD) touch → set of (i, j)."""
    from .game_country import to_lonlat
    t = np.array(tiles, float)
    pad = (PAD_M + 50) / M
    out = set()
    for fx, fy in ((0, 0), (1, 0), (0, 1), (1, 1), (.5, .5)):
        lon, lat = to_lonlat(t[:, 0] * SIDE + fx * SIDE + (2 * fx - 1) * pad, t[:, 1] * SIDE + fy * SIDE + (2 * fy - 1) * pad)
        out |= set(zip(np.floor(lon / CELL).astype(int).tolist(), np.floor(lat / CELL).astype(int).tolist()))
    # fill the gaps between corners (a tile is ~0.007° across, a cell 0.02°: corners suffice, plus neighbours)
    return {(i + a, j + b) for i, j in out for a in (-1, 0, 1) for b in (-1, 0, 1)}


# --- one pass over the extract -----------------------------------------------------------------------------------------
class Lines:
    """Polylines / rings as flat arrays: off (int64, n+1), lon, lat (float64), attrs (list)."""

    def __init__(self):
        self.off, self.lon, self.lat, self.attr = [0], [], [], []

    def add(self, ll, attr):
        self.lon += [p[0] for p in ll]
        self.lat += [p[1] for p in ll]
        self.off.append(len(self.lon))
        self.attr.append(attr)

    def freeze(self):
        self.off = np.array(self.off, np.int64)
        self.lon = np.array(self.lon, np.float64)
        self.lat = np.array(self.lat, np.float64)
        return self


def read(cells):
    """One pass → {hw: Lines (attr (way id, tags, refs)), nodes {id: (lon, lat, tags)}, restrictions, bld: Lines (attr
    tags), water: Lines, rivers: Lines (attr width), rail: Lines (attr kind), coast: [(a, b, ll)]} (cached)."""
    cache = INTERIM / "osm.pkl"
    if cache.exists():
        return pickle.loads(cache.read_bytes())
    import osmium
    t0 = time.time()
    hit = lambda lon, lat: (math.floor(lon / CELL), math.floor(lat / CELL)) in cells  # noqa: E731
    hw, bld, water, rivers, rail = Lines(), Lines(), Lines(), Lines(), Lines()
    nodes, rels, coast = {}, [], []
    keys = ("highway", "building", "waterway", "railway", "natural", "water", "traffic_sign", "type")
    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_areas(osmium.filter.TagFilter(*WATER_TAGS))
          .with_filter(osmium.filter.KeyFilter(*keys)))
    bkeys = ("height", "building:levels", "amenity", "shop") + LK.KEYS
    for o in fp:
        t = o.tags
        if o.is_node():
            if (t.get("highway") in CR.CTRL or "traffic_sign" in t) and hit(o.location.lon, o.location.lat):
                nodes[o.id] = (o.location.lon, o.location.lat, {k: t[k] for k in CR.NODE_KEYS if k in t})
            continue
        if o.is_area():
            if any(t.get(k) == v for k, v in WATER_TAGS):
                for r in o.outer_rings():
                    ll = [(n.lon, n.lat) for n in r if n.location.valid()]
                    if len(ll) >= 4 and any(hit(*p) for p in ll[::max(1, len(ll) // 16)] + ll[-1:]):
                        water.add(ll[:-1] if ll[0] == ll[-1] else ll, 0)
            continue
        if o.is_relation():
            if t.get("type") == "restriction":
                r = {k: v for k, v in t if k.startswith("restriction") or k == "except"}
                rels.append((o.id, r, [(m.type, m.ref, m.role) for m in o.members]))
            continue
        hwy, b, ww, rw = t.get("highway"), t.get("building"), t.get("waterway"), t.get("railway")
        coastline = t.get("natural") == "coastline"
        if (hwy not in CR.CLS or t.get("area") == "yes") and b in (None, "no") and ww not in ("river", "canal") \
                and rw not in RAIL and not coastline:
            continue
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) < 2 or not any(hit(*p) for p in ll):
            continue
        if hwy in CR.CLS and t.get("area") != "yes" and CR.CLS[hwy] <= 6:
            refs = [n.ref for n in o.nodes if n.location.valid()]
            hw.add(ll, (o.id, {k: t[k] for k in CR.WAY_KEYS if k in t}, refs))
        if b not in (None, "no") and ll[0] == ll[-1] and len(ll) >= 4:
            bld.add(ll[:-1], {k: t[k] for k in bkeys if k in t})
        if ww in ("river", "canal"):
            rivers.add(ll, min(255, round(num(t.get("width")) or 0)))
        if rw in RAIL and not t.get("service"):
            rail.add(ll, RAIL[rw])
        if coastline:
            coast.append((o.nodes[0].ref, o.nodes[-1].ref, ll))
    ids = {a[0] for a in hw.attr}
    rels = [r for r in rels if any(m[0] == "w" and m[1] in ids for m in r[2])]
    out = dict(hw=hw.freeze(), nodes=nodes, restrictions=rels, bld=bld.freeze(), water=water.freeze(),
               rivers=rivers.freeze(), rail=rail.freeze(), coast=coast)
    print(f"    extract read in {time.time() - t0:.0f} s: {len(hw.attr):,} highways, {len(bld.attr):,} buildings, "
          f"{len(water.attr):,} water areas, {len(rivers.attr):,} rivers, {len(rail.attr):,} rails, {len(nodes):,} "
          f"tagged nodes, {len(rels):,} restrictions")
    INTERIM.mkdir(parents=True, exist_ok=True)
    cache.write_bytes(pickle.dumps(out, protocol=5))
    return out


def read_water(cells):
    """Water areas with their islands: one pass (areas only) → (outer rings: Lines, inner rings: Lines) (cached). A river
    multipolygon's islands (the Mekong's cồn) are land: the scenes' read keeps only outer rings."""
    cache = INTERIM / "water.pkl"
    if cache.exists():
        return pickle.loads(cache.read_bytes())
    import osmium
    hit = lambda lon, lat: (math.floor(lon / CELL), math.floor(lat / CELL)) in cells  # noqa: E731
    outer, inner = Lines(), Lines()
    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_areas(osmium.filter.TagFilter(*WATER_TAGS))
          .with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)).with_filter(osmium.filter.TagFilter(*WATER_TAGS)))
    for o in fp:
        for r in o.outer_rings():
            ll = [(n.lon, n.lat) for n in r if n.location.valid()]
            if len(ll) < 4 or not any(hit(*p) for p in ll[::max(1, len(ll) // 16)] + ll[-1:]):
                continue
            outer.add(ll[:-1] if ll[0] == ll[-1] else ll, 0)
            for h in o.inner_rings(r):
                hl = [(n.lon, n.lat) for n in h if n.location.valid()]
                if len(hl) >= 4:
                    inner.add(hl[:-1] if hl[0] == hl[-1] else hl, 0)
    out = (outer.freeze(), inner.freeze())
    cache.write_bytes(pickle.dumps(out, protocol=5))
    return out


def _ms_part(job):
    path, cells = job
    out = Lines()
    with gzip.open(path, "rt") as f:
        for line in f:
            k = line.find("[[[")
            if k < 0:
                continue
            e = line.find("]", k)
            lon, lat = map(float, line[k + 3:e].split(","))
            if (math.floor(lon / CELL), math.floor(lat / CELL)) not in cells:
                continue
            g = json.loads(line)
            geom = g["geometry"]
            ring = geom["coordinates"][0] if geom["type"] == "Polygon" else geom["coordinates"][0][0]
            if len(ring) > 1 and ring[0] == ring[-1]:
                ring = ring[:-1]
            if len(ring) >= 3:
                h = g["properties"].get("height", -1)
                out.add([tuple(p) for p in ring], float(h) if h and h > 0 else 0.0)
    return out.freeze()


def ms_read(cells):
    """Microsoft footprints whose first vertex is in a corridor cell → Lines (attr height m, 0 = none) (cached)."""
    cache = INTERIM / "ms.pkl"
    if cache.exists():
        return pickle.loads(cache.read_bytes())
    from multiprocessing import Pool
    files = sorted(MS.glob("vn_*.csv.gz"))
    parts = []
    with Pool(WORKERS) as pool:
        for p in pool.imap_unordered(_ms_part, [(f, cells) for f in files]):
            parts.append(p)
    out = Lines()
    lon = np.concatenate([p.lon for p in parts]) if parts else np.zeros(0)
    lat = np.concatenate([p.lat for p in parts]) if parts else np.zeros(0)
    off = [0]
    for p in parts:
        off += (p.off[1:] + off[-1]).tolist()
        out.attr += p.attr
    out.off, out.lon, out.lat = np.array(off, np.int64), lon, lat
    # a footprint straddling two partitions is in both: keep one (same first vertex and vertex count)
    first = np.round(np.stack([lon[out.off[:-1]], lat[out.off[:-1]], np.diff(out.off)], 1), 7)
    _, keep = np.unique(first, axis=0, return_index=True)
    out = subset(out, np.sort(keep))
    INTERIM.mkdir(parents=True, exist_ok=True)
    cache.write_bytes(pickle.dumps(out, protocol=5))
    return out


def _gob_part(job):
    path, cells = job
    out = Lines()
    with gzip.open(path, "rt") as f:
        f.readline()
        for line in f:
            a, b, _, _, g = line.split(",", 4)
            lat, lon = float(a), float(b)
            if (math.floor(lon / CELL), math.floor(lat / CELL)) not in cells:
                continue
            k = g.find("((")
            e = g.find(")", k)
            if k < 0 or e < 0:
                continue
            ring = [tuple(map(float, p.split())) for p in g[k + 2:e].lstrip("(").split(", ")]  # (a multipolygon: its first outer ring)
            if len(ring) > 1 and ring[0] == ring[-1]:
                ring = ring[:-1]
            if len(ring) >= 3:
                out.add(ring, 0.0)
    return out.freeze()


def gob_read(cells):
    """Google Open Buildings v3 footprints (osm_full.fetch_google: Vietnam, confidence ≥ 0.70) whose centre is in a
    corridor cell → Lines (attr 0: no height) (cached)."""
    cache = INTERIM / "gob.pkl"
    if cache.exists():
        return pickle.loads(cache.read_bytes())
    from multiprocessing import Pool
    from .osm_full import GOB
    files = sorted(GOB.glob("vn_*.csv.gz"))
    out = Lines()
    if files:
        with Pool(WORKERS) as pool:
            parts = list(pool.imap_unordered(_gob_part, [(f, cells) for f in files]))
        out.lon = np.concatenate([p.lon for p in parts])
        out.lat = np.concatenate([p.lat for p in parts])
        off = [0]
        for p in parts:
            off += (p.off[1:] + off[-1]).tolist()
            out.attr += p.attr
        out.off = np.array(off, np.int64)
    else:
        out.freeze()
    INTERIM.mkdir(parents=True, exist_ok=True)
    cache.write_bytes(pickle.dumps(out, protocol=5))
    return out


def overlap_new(have, cand, cell=25.0):
    """Indices of cand rings that overlap no ring of `have` (local metres): no vertex of one inside the other, either
    way (a box prefilter on a 25 m grid). Stricter than the centre test: OSM and the kept footprints always win."""
    grid = {}
    boxes = []
    for k, r in enumerate(have):
        xs, ys = [p[0] for p in r], [p[1] for p in r]
        boxes.append((min(xs), min(ys), max(xs), max(ys)))
        for i in range(math.floor(min(xs) / cell), math.floor(max(xs) / cell) + 1):
            for j in range(math.floor(min(ys) / cell), math.floor(max(ys) / cell) + 1):
                grid.setdefault((i, j), []).append(k)
    out = []
    for m, r in enumerate(cand):
        xs, ys = [p[0] for p in r], [p[1] for p in r]
        x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
        cands = {k for i in range(math.floor(x0 / cell), math.floor(x1 / cell) + 1)
                 for j in range(math.floor(y0 / cell), math.floor(y1 / cell) + 1) for k in grid.get((i, j), ())}
        hit = False
        for k in cands:
            b = boxes[k]
            if b[0] > x1 or b[2] < x0 or b[1] > y1 or b[3] < y0:
                continue
            if any(inside_ring(px, py, have[k]) for px, py in r) or any(inside_ring(px, py, r) for px, py in have[k]):
                hit = True
                break
        if not hit:
            out.append(m)
    return out


def bbox_iou_new(have, cand, cut=0.3):
    """Indices of cand rings whose bounding box meets no ring of `have` with an IoU over cut (local metres)."""
    if not have:
        return list(range(len(cand)))
    B = np.array([(min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r)) for r in have])
    out = []
    for k, r in enumerate(cand):
        x0, y0, x1, y1 = min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r)
        ix = np.clip(np.minimum(B[:, 2], x1) - np.maximum(B[:, 0], x0), 0, None)
        iy = np.clip(np.minimum(B[:, 3], y1) - np.maximum(B[:, 1], y0), 0, None)
        inter = ix * iy
        union = (B[:, 2] - B[:, 0]) * (B[:, 3] - B[:, 1]) + (x1 - x0) * (y1 - y0) - inter
        if not (inter / np.maximum(union, 1e-9) > cut).any():
            out.append(k)
    return out


def ring_area(r):
    return abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]))) / 2


def infer_height(rule_list, by_tag, tags, area, settle, seed):
    """infer.json heights for a building with none: (dm, rule id)."""
    b = (tags or {}).get("building")
    if b in by_tag["levels"]:
        return round(by_tag["levels"][b] * 3.2 * 10), by_tag["rule"]
    for r in rule_list:
        w = r["when"]
        if "settlement" in w and settle not in w["settlement"]:
            continue
        if "area_m2" in w and not (w["area_m2"][0] <= area < w["area_m2"][1]):
            continue
        lo, hi = r["levels"]
        lv = lo + (seed % (hi - lo + 1))
        return round(lv * r["level_m"] * 10), r["id"]
    return 0, None


def ghsl(L):
    """GHS-BUILT-H 2018 (100 m average net building height, game_city.ghsl_heights's source) at each ring's vertex mean
    → float32 metres, NaN where none (no tile, nodata, 0 = no building). Vectorised over whole tiles."""
    import rasterio
    from rasterio.warp import transform
    from .game_city import GHSL_H
    from ..sources_game import GHSL_H_TILES
    out = np.full(len(L.off) - 1, np.nan, np.float32)
    if len(out) == 0:
        return out
    n = np.diff(L.off)
    lon, lat = np.add.reduceat(L.lon, L.off[:-1]) / n, np.add.reduceat(L.lat, L.off[:-1]) / n
    xs, ys = (np.asarray(v) for v in transform("EPSG:4326", "ESRI:54009", lon.tolist(), lat.tolist()))
    for t in GHSL_H_TILES:
        name = f"GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_54009_100_V1_0_{t}"
        z = GHSL_H / f"{name}.zip"
        if not z.exists():
            continue
        with rasterio.open(f"zip://{z}!/{name}.tif") as r:
            b, tr, nd = r.bounds, r.transform, r.nodata
            m = np.isnan(out) & (xs >= b.left) & (xs < b.right) & (ys > b.bottom) & (ys <= b.top)
            if not m.any():
                continue
            a = r.read(1)
            col = ((xs[m] - tr.c) / tr.a).astype(np.int64).clip(0, a.shape[1] - 1)
            row = ((ys[m] - tr.f) / tr.e).astype(np.int64).clip(0, a.shape[0] - 1)
            v = a[row, col]
            out[np.nonzero(m)[0]] = np.where((v > 0) & (v != nd), v, np.nan)
            del a
    return out


def subset(L, idx):
    out = Lines()
    n = np.diff(L.off)[idx]
    out.off = np.r_[0, np.cumsum(n)].astype(np.int64)
    take = np.concatenate([np.arange(L.off[i], L.off[i + 1]) for i in idx]) if len(idx) else np.zeros(0, np.int64)
    out.lon, out.lat = L.lon[take], L.lat[take]
    out.attr = [L.attr[i] for i in idx]
    return out


# --- assignment to tiles -----------------------------------------------------------------------------------------------
def project(L):
    """Map units of every vertex → (mx, my) float64 arrays (Lines order)."""
    from .h3grid import to_map
    if not len(L.lon):
        return np.zeros(0), np.zeros(0)
    return to_map(L.lon, L.lat)


def by_centroid(L, mx, my, want):
    """Rings → {tile: [own indices]}, {tile: [context indices]} (bbox within CTX_M of another tile)."""
    own, ctx = {}, {}
    if len(L.off) < 2:
        return own, ctx
    n = np.diff(L.off)
    cx = np.add.reduceat(mx, L.off[:-1]) / n
    cy = np.add.reduceat(my, L.off[:-1]) / n
    tx, ty = np.floor(cx / SIDE).astype(np.int64), np.floor(cy / SIDE).astype(np.int64)
    pad = CTX_M / M
    x0 = np.floor((np.minimum.reduceat(mx, L.off[:-1]) - pad) / SIDE).astype(np.int64)
    x1 = np.floor((np.maximum.reduceat(mx, L.off[:-1]) + pad) / SIDE).astype(np.int64)
    y0 = np.floor((np.minimum.reduceat(my, L.off[:-1]) - pad) / SIDE).astype(np.int64)
    y1 = np.floor((np.maximum.reduceat(my, L.off[:-1]) + pad) / SIDE).astype(np.int64)
    for i, (a, b) in enumerate(zip(tx.tolist(), ty.tolist())):
        if (a, b) in want:
            own.setdefault((a, b), []).append(i)
    multi = np.nonzero((x0 != x1) | (y0 != y1))[0]
    for i in multi.tolist():
        home = (int(tx[i]), int(ty[i]))
        for a in range(int(x0[i]), int(x1[i]) + 1):
            for b in range(int(y0[i]), int(y1[i]) + 1):
                if (a, b) != home and (a, b) in want:
                    ctx.setdefault((a, b), []).append(i)
    return own, ctx


CHUNK = 16
WORKERS = int(os.environ.get("STREETS_WORKERS", "4"))  # processes (a shared machine: run it under nice -n 10)


def by_lines(L, mx, my, want, pad_m=PAD_M, rings=False):
    """Lines (or rings) → {tile: {feature: (first vertex, last vertex)}} for the chunks of ≤ CHUNK segments whose box
    meets the tile grown by pad_m (rings: their closing edge too)."""
    out = {}
    pad = pad_m / M
    for f in range(len(L.off) - 1):
        a, b = int(L.off[f]), int(L.off[f + 1])
        for s in range(a, b - 1 if b - a > 1 else b, CHUNK):
            e = min(b, s + CHUNK + 1)
            xs, ys = mx[s:e], my[s:e]
            if rings and e == b:
                xs, ys = np.r_[xs, mx[a]], np.r_[ys, my[a]]
            for tx in range(math.floor((xs.min() - pad) / SIDE), math.floor((xs.max() + pad) / SIDE) + 1):
                for ty in range(math.floor((ys.min() - pad) / SIDE), math.floor((ys.max() + pad) / SIDE) + 1):
                    if (tx, ty) not in want:
                        continue
                    d = out.setdefault((tx, ty), {})
                    r = d.get(f)
                    d[f] = (min(r[0], s), max(r[1], e)) if r else (s, e)
    return out


def inside_rings(L, mx, my, want, touched):
    """Tiles wholly inside a ring (its box holds them, no edge meets them, their centre is inside: a big lake or river
    holding the whole tile) → {tile: [feature]}."""
    out = {}
    for f in range(len(L.off) - 1):
        a, b = int(L.off[f]), int(L.off[f + 1])
        xs, ys = mx[a:b], my[a:b]
        cand = [(tx, ty) for tx in range(math.floor(xs.min() / SIDE), math.floor(xs.max() / SIDE) + 1)
                for ty in range(math.floor(ys.min() / SIDE), math.floor(ys.max() / SIDE) + 1)
                if (tx, ty) in want and f not in touched.get((tx, ty), ())]
        if not cand:
            continue
        px = (np.array([c[0] for c in cand]) + .5) * SIDE
        py = (np.array([c[1] for c in cand]) + .5) * SIDE
        hit = np.zeros(len(cand), bool)
        x0, y0, x1, y1 = xs, ys, np.roll(xs, -1), np.roll(ys, -1)
        for k in range(0, len(cand), 512):  # even-odd ray cast, vectorised over edges
            X, Y = px[k:k + 512, None], py[k:k + 512, None]
            c = ((y0 > Y) != (y1 > Y)) & (X < (x1 - x0) * (Y - y0) / np.where(y1 == y0, 1, y1 - y0) + x0)
            hit[k:k + 512] = c.sum(1) % 2 == 1
        for t, h in zip(cand, hit.tolist()):
            if h:
                out.setdefault(t, []).append(f)
    return out


def _simplify(job):
    """Ways f0…f1 of G["hw"] → [(f, n × 2 int64 global metres: x east, y north)], Douglas-Peucker 3 m (the scenes')."""
    f0, f1 = job
    out = []
    for f in range(f0, f1):
        if ROW_CLS.get(G["hw"].attr[f][1]["highway"]) is None:
            out.append((f, np.zeros((0, 2), np.int64)))
            continue
        a, b = int(G["hw"].off[f]), int(G["hw"].off[f + 1])
        s = simplify_line(list(zip((G["hw_x"][a:b] * M).tolist(), (-G["hw_y"][a:b] * M).tolist())), 3.0)
        out.append((f, np.array(s or [], np.int64).reshape(-1, 2)))
    return out


# --- one tile ----------------------------------------------------------------------------------------------------------
G = {}  # the worker's view of the inputs (set before the pool forks)


def local(tx, ty, mx, my):
    cx, cy = (tx + .5) * SIDE, (ty + .5) * SIDE
    return ((mx - cx) * M).tolist(), ((cy - my) * M).tolist()


def tile(key):
    """One tile → (key, gzip bytes, stats) or None when it holds nothing to draw."""
    tx, ty = key
    g = G
    K = H + PAD_M
    out = dict(v=1, z=Z, x=tx, y=ty, half_m=H, pad_m=PAD_M,
               map=dict(x=(tx + .5) * SIDE, y=(ty + .5) * SIDE, m_per_unit=M))

    def pts_of(name, a, b):
        X, Y = local(tx, ty, g[name + "_x"][a:b], g[name + "_y"][a:b])
        return list(zip(X, Y))

    # roads (drawn rows) and the graph's ways
    roads, ways, km = [], {}, {}
    for f, (a, b) in g["hw_t"].get(key, {}).items():
        wid, tags, refs = g["hw"].attr[f]
        o = int(g["hw"].off[f])
        pts = pts_of("hw", a, b)
        cls = ROW_CLS.get(tags["highway"])
        if cls is not None:
            # the way simplified once for every tile (global integer metres): its segments that reach the tile + PAD,
            # whole (not cut): two tiles fit the same segment the same way (world/streets.js cuts each into equal pieces)
            a2, b2 = int(g["hws_off"][f]), int(g["hws_off"][f + 1])
            S = g["hws"][a2:b2] - np.array([round((tx + .5) * SIDE * M), -round((ty + .5) * SIDE * M)])
            if len(S) < 2:
                continue
            A, B = S[:-1], S[1:]  # segments whose box meets the tile + PAD (numpy: a national road crosses hundreds)
            hit = ((np.minimum(A[:, 0], B[:, 0]) <= K) & (np.maximum(A[:, 0], B[:, 0]) >= -K)
                   & (np.minimum(A[:, 1], B[:, 1]) <= K) & (np.maximum(A[:, 1], B[:, 1]) >= -K))
            idx = np.nonzero(hit)[0]
            if not len(idx):
                continue
            cut = np.nonzero(np.diff(idx) > 1)[0] + 1
            for grp in np.split(idx, cut):
                roads.append([cls] + S[grp[0]:grp[-1] + 2].ravel().tolist())
            P = [tuple(v) for v in S[max(0, idx[0]):idx[-1] + 2].tolist()]
            for piece in clip_line(P, H):
                km[cls] = km.get(cls, 0) + sum(math.dist(p, q) for p, q in zip(piece, piece[1:])) / 1000
        ways[wid] = (tags, refs[a - o:b - o], pts)  # (by_lines: one vertex range per way and tile)
    roads.sort(key=lambda r: r[0])
    # buildings: own + context
    def rings(name, idx):
        res = []
        for i in idx:
            a, b = int(g[name].off[i]), int(g[name].off[i + 1])
            r = simplify_ring(pts_of(name, a, b), 1.0)
            res.append(r)
        return res
    own_b, ctx_b = g["bld_t"][0].get(key, []), g["bld_t"][1].get(key, [])
    own_m, ctx_m = g["ms_t"][0].get(key, []), g["ms_t"][1].get(key, [])
    own_g, ctx_g = g["gob_t"][0].get(key, []), g["gob_t"][1].get(key, [])
    ob, cb = rings("bld", own_b), rings("bld", ctx_b)
    om, cm = rings("ms", own_m), rings("ms", ctx_m)
    og, cg = rings("gob", own_g), rings("gob", ctx_g)
    # the full-tag store's things: building parts, trees, lamps, poles, wires, stops, shop signs … (osm_full.tile_extras)
    from . import osm_full as OF
    def loc(lon, lat):
        from .h3grid import to_map
        mx, my = to_map(np.asarray(lon, float), np.asarray(lat, float))
        return local(tx, ty, mx, my)
    ex = OF.tile_extras(tx, ty, H, loc, [r for r in ob if r], roads, g["map"]) if g.get("store") else dict(parts=[], things=None, count={})
    parts = [(simplify_ring(r, 0.5), t) for r, t in ex["parts"]]
    parts = [(r, t) for r, t in parts if r]
    # a building drawn as its parts: the outline goes when its parts cover half of it or more (OSM Simple 3D Buildings)
    drop = set()
    if parts:
        pc = [(sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r), ring_area(r)) for r, _ in parts]
        for k, r in enumerate(ob):
            if not r:
                continue
            got = sum(A for x, y, A in pc if inside_ring(x, y, r))
            if got >= 0.5 * ring_area(r):
                drop.add(k)
    osm_all = [r for k, r in enumerate(ob) if r and k not in drop] + [r for r in cb if r] + [r for r, _ in parts]
    rows_b, rows_bc, rows_m, rows_mc, look_rows = [], [], [], [], []
    tags_b, tags_bc, tags_m, tags_mc = [], [], [], []
    with_h = 0
    def hgt(i):  # OSM height or levels (src 1, 2), else the GHSL cell average (src 3), else none
        h, src = height_dm(g["bld"].attr[i])
        v = g["bld_gh"][i]
        return (round(float(v) * 10), 3) if not src and v == v else (h, src)
    pending = []  # (row, tags, ring): rows with no height, for the inference once the settlement is known
    def put_look(r, tags):
        lk = LK.look(tags)
        if any(lk.values()):
            look_rows.append((LK.jsround(sum(p[0] for p in r) / len(r)), LK.jsround(sum(p[1] for p in r) / len(r)), lk))
    for k, (i, r) in enumerate(zip(own_b, ob)):
        if not r or k in drop:
            continue
        h, src = hgt(i)
        with_h += src in (1, 2)
        row = [h, src] + flat(r)
        rows_b.append(row)
        tags_b.append(g["bld"].attr[i])
        if not src:
            pending.append((row, g["bld"].attr[i], r))
        put_look(r, g["bld"].attr[i])
    for r, t in parts:
        h, src = height_dm(t)
        row = [h, src] + flat(r)
        rows_b.append(row)
        tags_b.append(t)
        if not src:
            pending.append((row, t, r))
        put_look(r, t)
    n_own_b = len(rows_b)
    for i, r in zip(ctx_b, cb):
        if r:
            h, src = hgt(i)
            rows_bc.append([h, src] + flat(r))
            tags_bc.append(g["bld"].attr[i])
            if not src:
                pending.append((rows_bc[-1], g["bld"].attr[i], r))
    ms_rings = [r or [(0, 0)] for r in om + cm]
    fresh = set(ms_new(osm_all, ms_rings)) if ms_rings else set()
    ms_h = 0
    kept_ms = []
    for k, (i, r) in enumerate(zip(own_m + ctx_m, om + cm)):
        if not r or k not in fresh:
            continue
        hh, gh = g["ms"].attr[i], g["ms_gh"][i]
        row = [round(hh * 10), 4] if hh > 0 else [round(float(gh) * 10), 3] if gh == gh else [0, 0]
        row += flat(r)
        kept_ms.append(r)
        if not row[1]:
            pending.append((row, None, r))
        if k < len(own_m):
            ms_h += row[1] == 4
            rows_m.append(row)
            tags_m.append(None)
        else:
            rows_mc.append(row)
            tags_mc.append(None)
    n_ms_own, n_ms_ctx = len(rows_m), len(rows_mc)
    # Google Open Buildings: only where neither OSM nor a kept Microsoft footprint is (centres both ways, box IoU ≤ 0.3,
    # no vertex of one inside the other)
    have = osm_all + kept_ms
    g_rings = [r or [(0, 0)] for r in og + cg]
    gfresh = set(ms_new(have, g_rings)) if g_rings else set()
    gk = [k for k in sorted(gfresh) if g_rings[k] != [(0, 0)]]
    gk = [gk[j] for j in bbox_iou_new(have, [g_rings[k] for k in gk])] if gk else []
    gk = [gk[j] for j in overlap_new(have, [g_rings[k] for k in gk])] if gk else []
    gob_ghsl = 0
    for k in gk:
        i = (own_g + ctx_g)[k]
        r = g_rings[k]
        gh = g["gob_gh"][i]
        row = ([round(float(gh) * 10), 3] if gh == gh else [0, 0]) + flat(r)
        if not row[1]:
            pending.append((row, None, r))
        if k < len(own_g):
            gob_ghsl += row[1] == 3
            rows_m.append(row)
            tags_m.append(None)
        else:
            rows_mc.append(row)
            tags_mc.append(None)
    n_g_own = len(rows_m) - n_ms_own
    # de-bias GHSL cell averages across own + context footprints using mapped heights in each 100 m bin
    all_rows = rows_b + rows_bc + rows_m + rows_mc
    all_tags = tags_b + tags_bc + tags_m + tags_mc
    for orig, deb in zip(all_rows, debias_ghsl_buildings(all_rows, tags=all_tags)):
        orig[0] = deb[0]
    # settlement (infer.json) by the tile's own footprints per km², then the illustrative heights
    dens = (n_own_b + len(rows_m)) / ((2 * H / 1000) ** 2)
    IF = g["infer"]
    settle = "city" if dens >= IF["settlement"]["city"] else "town" if dens >= IF["settlement"]["town"] else "rural"
    used = []
    gx0, gy0 = round((tx + .5) * SIDE * M), round((ty + .5) * SIDE * M)
    for row, tags, r in pending:
        cx, cy = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
        seed = (int(cx + gx0) * 73856093 ^ int(cy - gy0) * 19349663) & 0x7fffffff
        h, rid = infer_height(IF["height"], IF["height_by_tag"], tags, ring_area(r), settle, seed)
        if rid:
            if rid not in used:
                used.append(rid)
            row[0], row[1] = h, 10 + used.index(rid)
    # water, rivers, rail, the sea
    water = []
    for f, (a, b) in g["water_t"].get(key, {}).items():
        a, b = int(g["water"].off[f]), int(g["water"].off[f + 1])  # (a ring whole, then clipped)
        r = clip_ring(pts_of("water", a, b), K)
        r = simplify_ring(r, 1.0) if len(r) >= 3 else None
        if r:
            water.append(flat(r))
    full = [-K, -K, K, -K, K, K, -K, K]  # (a ring holding the whole tile)
    water += [list(full) for _ in g["water_in"].get(key, ())[:1]]
    land = [list(full) for _ in g["land_in"].get(key, ())[:1]]
    for f in g["land_t"].get(key, {}):
        a, b = int(g["land"].off[f]), int(g["land"].off[f + 1])
        r = clip_ring(pts_of("land", a, b), K)
        r = simplify_ring(r, 1.0) if len(r) >= 3 else None
        if r:
            land.append(flat(r))
    coast = [pts_of("coast", a, b) for f, (a, b) in g["coast_t"].get(key, {}).items()]
    for ring in sea_rings([p for line in coast for p in clip_line(line, K)], K):
        r = simplify_ring(ring, 1.0)
        if r:
            water.append(flat(r))
    rivers = [[g["rivers"].attr[f]] + flat(s) for f, (a, b) in g["rivers_t"].get(key, {}).items()
              for piece in clip_line(pts_of("rivers", a, b), K + RIVER_HW) for s in [simplify_line(piece, 3.0)] if s]
    rail = [[g["rail"].attr[f]] + flat(s) for f, (a, b) in g["rail_t"].get(key, {}).items()
            for piece in clip_line(pts_of("rail", a, b), K) for s in [simplify_line(piece, 3.0)] if s]
    if not roads and not rows_b and not rows_m:
        return None
    out.update(roads=roads, buildings=rows_b + rows_bc, buildings_ms=rows_m + rows_mc,
               ctx=[len(rows_b), len(rows_m)], gob=[n_g_own, len(rows_mc) - n_ms_ctx], water=water, land=land, rivers=rivers,
               rail=rail, settlement=settle, infer=used)
    from .game_country import to_lonlat
    lon_c, lat_c = to_lonlat(np.array([(tx + .5) * SIDE]), np.array([(ty + .5) * SIDE]))
    pv = int(OF.prov_of(g["prov_ras"], lon_c, lat_c)[0]) if g.get("prov_ras") is not None else 0
    if pv:
        out["province"] = g["prov_abbr"][pv]
        out["region"] = g["regions"].get(out["province"])
    if ex["things"] and (ex["things"]["pts"] or ex["things"]["lines"]):
        out["things"] = ex["things"]
    if look_rows:
        txt, _, _ = LK.scene_file({"id": f"{Z}/{tx}/{ty}"}, [(0, x, y, lk) for x, y, lk in look_rows])
        lj = json.loads(txt)
        out["look"] = dict(tables=lj["tables"], b=lj["b"])
    # the core road graph (local metres given as the "lon/lat" of an identity frame)
    if ways:
        c = dict(id=f"{Z}/{tx}/{ty}", name="", lon=0.0, lat=0.0, half_m=H, kx=1.0, ky=1.0)
        rels = list({r[0]: r for w in ways for r in g["rels"].get(w, ())}.values())
        doc = CR.build_scene(c, dict(ways=ways, nodes=g["nodes_t"].get(key, {}), restrictions=rels))
        out["core"] = {k: doc[k] for k in ("strings", "nodes", "ways", "edges", "ctrl", "restrictions", "signs", "plates")}
    stats = dict(km={str(k): round(v, 3) for k, v in sorted(km.items())}, osm=len(rows_b), osm_height=with_h,
                 osm_ghsl=sum(r[1] == 3 for r in rows_b), ms_ghsl=sum(r[1] == 3 for r in rows_m[:n_ms_own]),
                 ms=n_ms_own, ms_height=int(ms_h), ms_thinned=0, gob=n_g_own, gob_ghsl=gob_ghsl, gob_thinned=0,
                 parts=len(parts), parts_parents=len(drop), inferred=sum(r[1] >= 10 for r in rows_b + rows_m),
                 things=ex["count"], settlement=settle)
    out["stats"] = stats
    enc = lambda o: gzip.compress(json.dumps(o, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0)  # noqa: E731
    gz = enc(out)
    if len(gz) > MAX_GZ and rows_m:  # thin the ML footprints (Google first, then Microsoft; hash order) until it fits
        hs = lambda k: (k * 2654435761) % 2 ** 32  # noqa: E731
        order = sorted(range(n_ms_own), key=hs) + sorted(range(n_ms_own, len(rows_m)), key=hs)
        keep = len(rows_m)
        while len(gz) > MAX_GZ and keep:
            keep = keep * 3 // 4
            kept = sorted(order[:keep])
            kg = sum(k >= n_ms_own for k in kept)
            out["buildings_ms"] = [rows_m[k] for k in kept] + rows_mc
            out["ctx"] = [len(rows_b), keep]
            out["gob"] = [kg, out["gob"][1]]
            stats.update(ms=keep - kg, ms_height=sum(rows_m[k][1] == 4 for k in kept), ms_thinned=n_ms_own - (keep - kg),
                         gob=kg, gob_thinned=n_g_own - kg)
            gz = enc(out)
    return key, gz, stats


# --- build -------------------------------------------------------------------------------------------------------------
def build():
    if not PBF.exists() or not any(MS.glob("vn_*.csv.gz")):
        print("game_streets: the OSM extract or the Microsoft footprints are absent; skipped (fetch them with "
              "`uv run python -m pipeline.build.h3grid fetch`)")
        return
    from multiprocessing import get_context
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer
    t0 = time.time()
    tick = lambda what: print(f"    {what}: {time.time() - t0:.0f} s", flush=True)  # noqa: E731
    want = set(tileset())
    only = os.environ.get("STREETS_ONLY")  # "x0,y0,x1,y1": a test build of those tiles (own caches)
    if only:
        global INTERIM
        x0, y0, x1, y1 = map(int, only.split(","))
        want = {(x, y) for x, y in want if x0 <= x <= x1 and y0 <= y <= y1}
        INTERIM = INTERIM / "test"
        import shutil
        shutil.rmtree(INTERIM, ignore_errors=True)
    tick(f"tile set ({len(want):,} z{Z} tiles)")
    cells = cells_of(sorted(want))
    osm = read(cells); tick("extract")
    osm["water"], islands = read_water(cells); tick(f"water ({len(osm['water'].attr):,} areas, {len(islands.attr):,} islands)")
    ms = ms_read(cells); tick(f"Microsoft footprints ({len(ms.attr):,} in the corridor cells)")
    gob = gob_read(cells); tick(f"Google footprints ({len(gob.attr):,} in the corridor cells)")
    from . import osm_full as OF
    G["store"] = OF.STORE.exists()
    G["map"] = OF.load_map()
    G["infer"] = json.loads(INFER.read_text())
    ras, names, _ = OF.provinces()
    abbr = {norm(s["name"]): s["abbr"] for s in json.loads((ROOT / "web/data/states.json").read_text())}
    G["prov_ras"], G["prov_abbr"] = ras, [None] + [abbr.get(norm(n)) for _, n in names]
    G["regions"] = json.loads((ROOT / "web/data/vehmix.json").read_text())["states"]
    assert all(G["prov_abbr"][1:]), f"a province without a states.json abbreviation: {names}"
    coast = Lines()
    for ll in chain(osm["coast"]):  # (joined end to start: the sea is on their right, game_city.sea_rings)
        coast.add(ll, 0)
    coast.freeze()
    for name, L in (("hw", osm["hw"]), ("bld", osm["bld"]), ("ms", ms), ("gob", gob), ("water", osm["water"]), ("land", islands),
                    ("rivers", osm["rivers"]), ("rail", osm["rail"]), ("coast", coast)):
        G[name] = L
        G[name + "_x"], G[name + "_y"] = project(L)
    tick("projected")
    G["bld_gh"], G["ms_gh"], G["gob_gh"] = ghsl(G["bld"]), ghsl(G["ms"]), ghsl(G["gob"])
    tick(f"GHSL heights ({int((G['bld_gh'] == G['bld_gh']).sum()):,} OSM, {int((G['ms_gh'] == G['ms_gh']).sum()):,} Microsoft cells with a value)")
    G["bld_t"] = by_centroid(G["bld"], G["bld_x"], G["bld_y"], want)
    G["ms_t"] = by_centroid(G["ms"], G["ms_x"], G["ms_y"], want)
    G["gob_t"] = by_centroid(G["gob"], G["gob_x"], G["gob_y"], want)
    for name in ("hw", "water", "land", "rivers", "rail", "coast"):
        G[name + "_t"] = by_lines(G[name], G[name + "_x"], G[name + "_y"], want, rings=name in ("water", "land"),
                                  pad_m=CR.PAD_M + 10 if name == "hw" else PAD_M + RIVER_HW if name == "rivers" else PAD_M)
    for name in ("water", "land"):
        G[name + "_in"] = inside_rings(G[name], G[name + "_x"], G[name + "_y"], want, G[name + "_t"])
    # tagged nodes by tile (with the graph's 150 m margin)
    from .h3grid import to_map
    nid = list(osm["nodes"])
    nt = {}
    if nid:
        nx, ny = to_map(np.array([osm["nodes"][i][0] for i in nid]), np.array([osm["nodes"][i][1] for i in nid]))
        pad = (CR.PAD_M + 10) / M
        for i, x, y in zip(nid, nx.tolist(), ny.tolist()):
            for a in range(math.floor((x - pad) / SIDE), math.floor((x + pad) / SIDE) + 1):
                for b in range(math.floor((y - pad) / SIDE), math.floor((y + pad) / SIDE) + 1):
                    if (a, b) in want:
                        nt.setdefault((a, b), {})[i] = osm["nodes"][i]
    rels = {}
    for r in osm["restrictions"]:
        for m in r[2]:
            if m[0] == "w" and m[2] == "from":
                rels.setdefault(m[1], []).append(r)
    G["nodes_t"], G["rels"] = nt, rels
    n = len(G["hw"].attr)
    parts = [None] * n
    with get_context("fork").Pool(WORKERS) as pool:
        for res in pool.imap_unordered(_simplify, [(a, min(n, a + 20000)) for a in range(0, n, 20000)]):
            for f, arr in res:
                parts[f] = arr
    G["hws_off"] = np.r_[0, np.cumsum([len(p) for p in parts])].astype(np.int64)
    G["hws"] = np.concatenate(parts) if parts else np.zeros((0, 2), np.int64)
    del parts
    tick("assigned, ways simplified")
    keys = sorted(set(G["hw_t"]) | set(G["bld_t"][0]) | set(G["ms_t"][0]) | set(G["gob_t"][0]))
    tiles, stats = [], {}
    with get_context("fork").Pool(WORKERS) as pool:
        for k, r in enumerate(pool.imap_unordered(tile, keys, chunksize=64)):
            if r:
                key, gz, st = r
                tiles.append((zxy_to_tileid(Z, *key), gz))
                stats[key] = (len(gz), st)
            if k % 20000 == 0:
                tick(f"{k:,} / {len(keys):,} tiles")
    tick(f"{len(tiles):,} tiles built")
    city = city_tiles() & want  # (a city tile absent from the archive is empty in the source: listed, so a check tells it from a gap)
    city_empty = sorted(city - set(stats))
    tiles.sort()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp = OUT_DIR / "build.pmtiles.part"
    with open(tmp, "wb") as f:
        w = Writer(f)
        for tid, g in tiles:
            w.write_tile(tid, g)
        w.finalize({"tile_type": TileType.UNKNOWN, "tile_compression": Compression.GZIP,
                    "min_lon_e7": int(102.1e7), "min_lat_e7": int(6.9e7), "max_lon_e7": int(117.9e7),
                    "max_lat_e7": int(23.4e7), "min_zoom": Z, "max_zoom": Z, "center_zoom": Z,
                    "center_lon_e7": int(106e7), "center_lat_e7": int(16e7)},
                   {"name": "vnciv role-play street detail", "format": "json",
                    "attribution": ATTRIBUTION, "scheme": "see web/data/game/streets.json"})
    data = tmp.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    name = f"vnciv_streets_{sha[:10]}.pmtiles"
    for old in OUT_DIR.glob("vnciv_streets_*.pmtiles"):
        if old.name != name:
            old.unlink()
    tmp.replace(OUT_DIR / name)
    sizes = [s for s, _ in stats.values()]
    km = {}
    for _, st in stats.values():
        for c, v in st["km"].items():
            km[c] = km.get(c, 0) + v
    tot = lambda f: sum(st[f] for _, st in stats.values())  # noqa: E731
    mly = any(st["things"].get("mapillary") for _, st in stats.values())  # (Mapillary's detections drawn: credit and licence)
    man = {
        "version": 2, "built": dt.date.today().isoformat(), "build_s": round(time.time() - t0), "osm_date": OSM_DATE,
        "archive": {"file": name, "url": f"{TILES_ORIGIN}/{name}", "dev_url": f"dev/streets/{name}", "bytes": len(data),
                    "sha256": sha, "tile_compression": "gzip", "internal_compression": "gzip"},
        "tiling": {"scheme": "quadtree z/x/y over the atlas map units (as the country layer: world.json 5 per km, "
                   "origin top-left, y down); NOT web mercator", "world": WORLD, "z": Z, "side": SIDE, "half_m": H,
                   "pad_m": PAD_M, "ctx_m": CTX_M, "corridor_m": CORRIDOR_M, "scene_r_m": SCENE_R_M,
                   "max_tile_bytes": MAX_GZ, "format": "gzip JSON, one mini scene per tile (rules)"},
        "rules": RULES, "road_classes": {"0": "motorway/trunk", "1": "primary", "2": "secondary", "3": "tertiary",
                                         "4": "residential", "5": "pedestrian", "6": "service"},
        "sources": ["h3_osm_vietnam", "h3_ms_buildings", "game_google_buildings", "game_ghsl_height_100m", "law36_2024",
                    "core_qcvn41_2024"] + (["mapillary_points"] if mly else []),
        "attribution": ATTRIBUTION + ("; Traffic sign data: Mapillary (ODbL 1.0)" if mly else ""),
        "infer": {"file": "data/catalog/infer.json", "map": "data/catalog/osm_map.json"},
        "totals": {"tiles": len(tiles), "tiles_selected": len(want),
                   "city_tiles": len(city), "city_empty": [list(k) for k in city_empty], "bytes": len(data),
                   "tile_bytes": {"max": max(sizes), "mean": round(sum(sizes) / len(sizes))},
                   "km_by_class": {c: round(v, 1) for c, v in sorted(km.items())},
                   "km_streets": round(sum(v for c, v in km.items() if int(c) >= 2), 1),
                   "km_all": round(sum(km.values()), 1),
                   "buildings_osm": tot("osm"), "buildings_osm_height": tot("osm_height"),
                   "buildings_ms": tot("ms"), "buildings_ms_height": tot("ms_height"),
                   "buildings_osm_ghsl": tot("osm_ghsl"), "buildings_ms_ghsl": tot("ms_ghsl"),
                   "ms_thinned": tot("ms_thinned"), "tiles_thinned": sum(st["ms_thinned"] + st["gob_thinned"] > 0 for _, st in stats.values()),
                   "buildings_gob": tot("gob"), "buildings_gob_ghsl": tot("gob_ghsl"), "gob_thinned": tot("gob_thinned"),
                   "building_parts": tot("parts"), "parts_parents_dropped": tot("parts_parents"),
                   "buildings_inferred": tot("inferred"),
                   "things": {f: sum(st["things"].get(f, 0) for _, st in stats.values())
                              for f in sorted({f for _, st in stats.values() for f in st["things"]})},
                   "settlement": {k: sum(st["settlement"] == k for _, st in stats.values()) for k in ("city", "town", "rural")}},
    }
    live = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else None
    if live and live.get("archive", {}).get("file") != name:  # a new archive waits under "pending" (the client reads only
        live.pop("pending", None)                             # "archive") until it is uploaded: tiles_upload.py --promote
        man = {**live, "pending": man}
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    print(f"    {name}: {len(data) / 1e6:.1f} MB, {len(tiles):,} tiles; {json.dumps(man['totals'])}")


if __name__ == "__main__":
    build()
