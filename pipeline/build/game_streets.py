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
import shutil
import time
from collections import Counter
from pathlib import Path

import numpy as np

from .. import osm_fixes
from ..fetch import ROOT
from . import game_city
from .house_places import banks, mid_of, split_streets, strips
from .game_city import (deep, MS, SHIFT, true_place, OSM_DATE, PBF, AREA_TAGS, height_dm, simplify_ring, simplify_line, road_line, ROAD_EPS, clip_line, clip_ring, bbox_iou_new, building_relations,
                        sea_and_isles, seaward, chain, ms_new, num, flat, inside_ring)
from . import core_roads as CR
from .core_space import LANE_W, ROAD_W
from . import ground_cover
from . import game_look as LK
from . import shore_houses
from .game_ghsl import debias_ghsl_buildings
from .game_heights import area_heights, mosaic, near_cap, need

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
    f"with Douglas-Peucker at {ROAD_EPS} m to the decimetre, the nodes shared with other ways kept, each tile holding the segments that reach within {PAD_M} m of it "
    "whole (so two tiles fit a segment alike). aside: the small rows drawn beside their line, four numbers each: the row, the way, the decimetres (15 at the most) and why (1: a house stood in the carriageway; road_room.nudge); the client draws the part inside, every class (the country layer's "
    "motorway/trunk/primary strips step aside under a drawn tile).",
    "buildings: OpenStreetMap closed ways and relations building=* (not no; a courtyard is joined to the outline by a cut of no width, there and back), by the tile holding their vertex mean, simplified at 1 m "
    "to integer metres; [height dm, src, x0, y0, …], src 1 OSM height, 2 building:levels × 3.2 m, 3.6 in blocks of flats (for the towers of osm_fixes.json Wikidata's count), 3 the GHS-BUILT-H 2018 "
    "average net building height of the 100 m cell holding the vertex mean (a cell average, not the building's: as the "
    "scenes), 0 none (the client chooses). buildings_ms: Microsoft footprints whose vertex mean is in no OSM outline and "
    "that hold no OSM outline's vertex mean (game_city.ms_new), src 5 Google's Open Buildings 2.5D raster (2023, the median over the outline; OSM rows with no height too), else 4 their own height, else 3 GHSL, else 0. ctx: [osm, ms] counts of each list that are the "
    f"tile's own; the rest are the neighbours' own rows within {CTX_M} m of the edge, sent for the fit and the clearances only (never drawn here).",
    "osm_id: the OpenStreetMap way (below 0: relation) of each own row of buildings, in their order, each as the difference from the one before (building parts, "
    "last in the list, have none). storeys: [row, storeys, …] where OSM gives storeys and they are not height / 3.2 m.",
    "osm_year: the year (less 2000) of each such building's last edit in OpenStreetMap. posts, posts_ms: the own rows of buildings, buildings_ms that stand over mapped water, on posts. No house is cut to a shore; left out is only an outline that one machine source alone has, wholly in water, where Google's raster of 2023 was read and shows nothing (listed beside the archive). traced_ms: the own rows of buildings_ms traced in Google's 2.5D raster of 2023, no other source having an outline there. unseen, unseen_ms: the own rows of buildings and buildings_ms whose place Google's "
    "raster of June 2023 shows as not built (under a tenth of the outline) while their source is older: kept, to be shown as not confirmed since that source's year. The years: OpenStreetMap by building; "
    "Google's outlines from pictures up to May 2023; Microsoft gives none for its outlines (its pictures are from 2014 on).",
    "place: how sure the outlines of Microsoft and Google are where they stand (pipeline/outline_shift.py, by squares of some 1 km): [1 tied to OpenStreetMap's houses here, 2 to its roads only, 0 to neither; "
    "metres (median) that OpenStreetMap's roads lie off the gaps between the houses, or null].",
    f"cover: what the ground is by OpenStreetMap's areas (ground_cover.py), the largest first: [kind, ring, ring…] cut to the tile, even-odd; kinds: {', '.join(ground_cover.KINDS)}. Ground in no area: not known. paths: the footways of the tiles with something green, [width m, x, y…].",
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


def _made_by(cache, table):
    """A cache's name with the digest of the corrections it was read through: a changed table is a new cache."""
    return cache.replace(".", f"_{hashlib.sha256((ROOT / 'pipeline' / table).read_bytes()).hexdigest()[:8]}.")


def read(cells, cache="osm.pkl"):
    """One pass → {hw: Lines (attr (way id, tags, refs)), nodes {id: (lon, lat, tags)}, restrictions, bld: Lines (attr
    tags), water: Lines, rivers: Lines (attr width), rail: Lines (attr kind), coast: [(a, b, ll)]} (cached)."""
    cache = INTERIM / _made_by(cache, "osm_fixes.json")
    if cache.exists():
        return pickle.loads(cache.read_bytes())
    import osmium
    t0 = time.time()
    houses, same = building_relations()
    hit = lambda lon, lat: (math.floor(lon / CELL), math.floor(lat / CELL)) in cells  # noqa: E731
    hw, bld, water, rivers, rail = Lines(), Lines(), Lines(), Lines(), Lines()
    nodes, rels, coast, at = {}, [], [], {}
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
                    if len(ll) >= 4 and reaches(ll, cells):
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
        if coastline and len(ll) > 1:  # (the whole country's: which side a square out at sea lies on, and which islands the extract lacks, must not hang on where a part is cut)
            coast.append((o.nodes[0].ref, o.nodes[-1].ref, ll))
        if len(ll) < 2 or not any(hit(*p) for p in ll):
            continue
        if hwy in CR.CLS and t.get("area") != "yes" and CR.CLS[hwy] <= 6:
            ll, refs = osm_fixes.line(o.id, ll, [n.ref for n in o.nodes if n.location.valid()])
            t = osm_fixes.tags(o.id, dict(t))
            at.update(zip(ll, refs) if o.id in CR.JOINS else ())
            hw.add(ll, (o.id, {k: t[k] for k in CR.WAY_KEYS if k in t}, refs))
        if b not in (None, "no") and ll[0] == ll[-1] and len(ll) >= 4 and frozenset(ll) not in same:
            bld.add(ll[:-1], osm_fixes.tower(o.id, {"@": o.id, "@d": f"{o.timestamp:%Y-%m}", **{k: t[k] for k in bkeys if k in t}}))
        if ww in ("river", "canal"):
            rivers.add(ll, min(255, round(num(t.get("width")) or 0)))
        if rw in RAIL and not t.get("service"):
            rail.add(ll, RAIL[rw])
    for rid, t, ll in houses:
        if any(hit(*p) for p in ll):
            bld.add(ll, {"@": rid, "@d": t["@d"], **{k: t[k] for k in bkeys if k in t}})
    for wid, t, ll in osm_fixes.ways():
        if any(hit(*p) for p in ll):
            hw.add(ll, (wid, {k: t[k] for k in CR.WAY_KEYS if k in t}, CR.fix_refs(wid, ll, at)))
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


def reaches(ring, cells):
    """Does an area's box touch one of the cells? (Asked of its points, a lake whose shore lies outside was no water in the squares inside it.)"""
    cell = lambda v: math.floor(v / CELL)  # noqa: E731
    X, Y = zip(*ring)
    return any((i, j) in cells for i in range(cell(min(X)), cell(max(X)) + 1) for j in range(cell(min(Y)), cell(max(Y)) + 1))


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
            if len(ll) < 4 or not reaches(ll, cells):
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
                ring = true_place([tuple(p) for p in ring], "ms")
                if ring:
                    out.add(ring, float(h) if h and h > 0 else 0.0)
    return out.freeze()


def ms_read(cells):
    """Microsoft footprints whose first vertex is in a corridor cell → Lines (attr height m, 0 = none) (cached)."""
    cache = INTERIM / _made_by("ms.pkl", SHIFT)
    if cache.exists():
        return pickle.loads(cache.read_bytes())
    from multiprocessing import Pool
    files = sorted(MS.glob("vn_*.csv.gz"))
    parts = []
    with Pool(WORKERS) as pool:
        for p in pool.imap(_ms_part, [(f, cells) for f in files]):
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


# Houses no source has an outline of, traced in Google's 2.5D raster of 2023 (17,695, most in Lào Cai and Tuyên Quang; about 5 m out):
# the columns of Google's own file; none has its middle in a hectare where another source has a house.
TRACED = ROOT / "data" / "interim" / "streets" / "none" / "traced.csv.gz"


def _gob_part(job):
    path, cells = job
    out = Lines()
    with gzip.open(path, "rt") as f:
        f.readline()
        for line in f:
            a, b, _, conf, g = line.split(",", 4)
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
            if path == TRACED:  # (seen in a 4 m picture: drawn about a third too wide, and in no source the shift was measured on)
                ring = [(lon + (x - lon) * 0.75, lat + (y - lat) * 0.75) for x, y in ring]
            else:
                ring = true_place(ring, "google") if len(ring) >= 3 else None
            if ring:
                out.add(ring, -1.0 if path == TRACED else float(conf))
    return out.freeze()


def gob_read(cells):
    """Google Open Buildings v3 footprints (osm_full.fetch_google: Vietnam, confidence ≥ 0.70) whose centre is in a
    corridor cell → Lines (attr: Google's confidence, no height; -1: traced by us) (cached)."""
    cache = INTERIM / _made_by("gob-conf.pkl", SHIFT)  # (attr: confidence)
    if cache.exists():
        return pickle.loads(cache.read_bytes())
    from multiprocessing import Pool
    from .osm_full import GOB
    files = sorted(GOB.glob("vn_*.csv.gz")) + [TRACED] * TRACED.exists()
    out = Lines()
    if files:
        with Pool(WORKERS) as pool:
            parts = list(pool.imap(_gob_part, [(f, cells) for f in files]))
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


def google_new(have, parts, cand):
    """Indices of the Google outlines cand ([(0, 0)]: none) that stand beside the houses `have` (OSM's and Microsoft's as before) and beside the
    `parts` of large roofs a street has cut, new here: those take only a house that lies over a third in them, measured by its area."""
    from shapely import STRtree
    from shapely.geometry import Polygon
    gk = [k for k in ms_new(have, cand) if cand[k] != [(0, 0)]] if cand else []
    gk = [gk[j] for j in bbox_iou_new(have, [cand[k] for k in gk])] if gk else []
    gk = [gk[j] for j in overlap_new(have, [cand[k] for k in gk])] if gk else []
    roofs = [Polygon(r).buffer(0) for r in parts]
    tree = STRtree(roofs)
    free = lambda q: not any(roofs[i].intersection(q).area > min(q.area, roofs[i].area) / 3 for i in tree.query(q))  # noqa: E731
    return [k for k in gk if len(cand[k]) > 2 and free(Polygon(cand[k]).buffer(0))] if roofs else gk


GIVES = 0.35  # a Google outline with more of itself than this on the other sources' houses is one of them (tools/house_check.py counts by it too)


def overlap_new(have, cand, cell=25.0, cut=GIVES):
    """Indices of cand rings that are not mostly on the ground of `have` (local metres): at most `cut` of the ring lies in them
    together. A corner in the neighbour is only the two sources' 1-2 m apart: the house stays, and the page trims the corner
    (web world/streets.js keepMs). OSM and the kept footprints always win."""
    from .game_city import share_in
    grid = {}
    for k, r in enumerate(have):
        xs, ys = [p[0] for p in r], [p[1] for p in r]
        for i in range(math.floor(min(xs) / cell), math.floor(max(xs) / cell) + 1):
            for j in range(math.floor(min(ys) / cell), math.floor(max(ys) / cell) + 1):
                grid.setdefault((i, j), []).append(k)
    out = []
    for m, r in enumerate(cand):
        xs, ys = [p[0] for p in r], [p[1] for p in r]
        near = {k for i in range(math.floor(min(xs) / cell), math.floor(max(xs) / cell) + 1)
                for j in range(math.floor(min(ys) / cell), math.floor(max(ys) / cell) + 1) for k in grid.get((i, j), ())}
        if sum(share_in(r, have[k]) for k in near) <= cut:
            out.append(m)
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


def joints(hw):
    """The OSM nodes two or more ways share."""
    refs = np.concatenate([np.unique(a[2]) for a in hw.attr])
    u, n = np.unique(refs, return_counts=True)
    return set(u[n > 1].tolist())


def _simplify(job):
    """Ways f0…f1 of G["hw"] → [(f, n × 2 int64 global decimetres: x east, y north)], simplified as the scenes' (road_line; G["joints"]: the nodes ways share)."""
    f0, f1 = job
    out = []
    for f in range(f0, f1):
        if ROW_CLS.get(G["hw"].attr[f][1]["highway"]) is None:
            out.append((f, np.zeros((0, 2), np.int64)))
            continue
        a, b = int(G["hw"].off[f]), int(G["hw"].off[f + 1])
        P = list(zip((G["hw_x"][a:b] * M).tolist(), (-G["hw_y"][a:b] * M).tolist()))
        s = road_line(P, {p for p, r in zip(P, G["hw"].attr[f][2]) if r in G["joints"]})
        out.append((f, np.round(np.array(s or [], float).reshape(-1, 2) * 10).astype(np.int64)))
    return out


# --- one tile ----------------------------------------------------------------------------------------------------------
RASTER_DAY = "2023-07"  # Google's 2.5D raster shows June 2023
G = {}  # the worker's view of the inputs (set before the pool forks)


def local(tx, ty, mx, my):
    cx, cy = (tx + .5) * SIDE, (ty + .5) * SIDE
    return ((mx - cx) * M).tolist(), ((cy - my) * M).tolist()


def tile_roads(key):
    """→ the tile's drawn road rows, the graph's ways {way id: (tags, refs, [(x, y)])} and the km per class inside it."""
    tx, ty = key
    g, K = G, H + PAD_M
    roads, ways, km = [], {}, {}
    for f, (a, b) in g["hw_t"].get(key, {}).items():
        wid, tags, refs = g["hw"].attr[f]
        o = int(g["hw"].off[f])
        pts = list(zip(*local(tx, ty, g["hw_x"][a:b], g["hw_y"][a:b])))
        cls = ROW_CLS.get(tags["highway"])
        if cls is not None:
            # the way simplified once for every tile (global integer metres): its segments that reach the tile + PAD,
            # whole (not cut): two tiles fit the same segment the same way (world/streets.js cuts each into equal pieces)
            a2, b2 = int(g["hws_off"][f]), int(g["hws_off"][f + 1])
            S = (g["hws"][a2:b2] - 10 * np.array([round((tx + .5) * SIDE * M), -round((ty + .5) * SIDE * M)])) / 10
            if len(S) < 2:
                continue
            if deep(tags, float(np.hypot(*(S[1:] - S[:-1]).T).sum())):  # (the graph keeps it, flagged)
                ways[wid] = (tags, refs[a - o:b - o], pts)
                continue
            A, B = S[:-1], S[1:]  # segments whose box meets the tile + PAD (numpy: a national road crosses hundreds)
            hit = ((np.minimum(A[:, 0], B[:, 0]) <= K) & (np.maximum(A[:, 0], B[:, 0]) >= -K)
                   & (np.minimum(A[:, 1], B[:, 1]) <= K) & (np.maximum(A[:, 1], B[:, 1]) >= -K))
            idx = np.nonzero(hit)[0]
            if not len(idx):
                continue
            cut = np.nonzero(np.diff(idx) > 1)[0] + 1
            for grp in np.split(idx, cut):
                roads.append(([cls] + [int(v) if v == int(v) else v for v in S[grp[0]:grp[-1] + 2].ravel().tolist()], g["way_w"].get(f, -1) if "way_w" in g else None, (wid, round(g.get("steps", {}).get(f, 0) * 10))))
            P = [tuple(v) for v in S[max(0, idx[0]):idx[-1] + 2].tolist()]
            for piece in clip_line(P, H):
                km[cls] = km.get(cls, 0) + sum(math.dist(p, q) for p, q in zip(piece, piece[1:])) / 1000
        ways[wid] = (tags, refs[a - o:b - o], pts)  # (by_lines: one vertex range per way and tile)
    roads.sort(key=lambda r: r[0][0])
    return [r for r, *_ in roads], ways, km, [w for _, w, _ in roads], [v for i, (*_, (wid, dm)) in enumerate(roads) if dm for v in (i, wid, dm, 1)]


def tile_core(key, ways):
    """The core road graph (local metres given as the "lon/lat" of an identity frame)."""
    c = dict(id="%d/%d/%d" % (Z, *key), name="", lon=0.0, lat=0.0, half_m=H, kx=1.0, ky=1.0)
    rels = list({r[0]: r for w in ways for r in G["rels"].get(w, ())}.values())
    doc = CR.build_scene(c, dict(ways=ways, nodes=G["nodes_t"].get(key, {}), restrictions=rels))
    for w in doc["ways"]:  # (a lane is no wider than its share of the road as drawn: nobody rides along the houses' walls)
        full = way_width(G.get("way_of", {}).get(w[0], 0), w[1])
        n = (w[3] or w[4] + w[5] or 1) if w[2] & CR.F_ONEWAY else max(2, w[3] or w[4] + w[5])
        if full and full / n < LANE_W:
            w += [0] * (19 - len(w)) + [int(full / n * 100)]
    return {k: doc[k] for k in ("strings", "nodes", "ways", "edges", "ctrl", "restrictions", "signs", "plates")}


def way_width(v, cls):
    """The width (m) that road_room.widths decided for a road of this class (0: it decided none)."""
    return (v >> 3) / 10 or ROAD_W[min(cls, 7)] if v or cls > 3 else 0


def place_of(lon, lat):
    """[tied, metres off] of the outlines round a point (SHIFT's own words)."""
    return [*game_city.shifts().at(lon, lat), 0, None][5:7]


def replaced(osm, cand):
    """Machine-detected outlines that went because a house of OSM stands on their ground, and that are not that same house:
    osm [(ring, tags)], cand [(source, ring)] (local metres) → [(source, x, y, m² of it, OSM id, month of its last edit, m² of
    that house)]. The same house by both (boxes with an IoU over a half) is no loss and not listed."""
    if not osm or not cand:
        return []
    box = lambda r: (min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r))  # noqa: E731
    B = np.array([box(r) for r, _ in osm], float)
    size, out = np.prod(B[:, 2:] - B[:, :2], axis=1), []
    for src, r in cand:
        b = np.array(box(r), float)
        inter = np.prod(np.clip(np.minimum(B[:, 2:], b[2:]) - np.maximum(B[:, :2], b[:2]), 0, None), axis=1)
        k = int(inter.argmax())
        if inter[k] and inter[k] <= .5 * (size[k] + np.prod(b[2:] - b[:2]) - inter[k]):
            q, t = osm[k]
            out.append((src, round(float(b[0] + b[2]) / 2), round(float(b[1] + b[3]) / 2), round(ring_area(r)), t.get("@"), t.get("@d"), round(ring_area(q))))
    return out


@functools.lru_cache(1)
def _roofs():
    out = {}
    for r in json.loads((ROOT / "pipeline" / "roofs_back.json").read_text())["rows"]:
        out.setdefault((r[0], r[1]), []).append(r)
    return out


def roofs_back(tx, ty, rows=None):
    """The named roofs of pipeline/roofs_back.json (its rule) that stand in this square or within CTX_M of its edge
    → [(the square's own, [height dm, its source], ring in this square's metres)]."""
    out, rows = [], _roofs() if rows is None else rows
    for dx, dy in ((x, y) for x in (-1, 0, 1) for y in (-1, 0, 1)):
        for _, _, h, src, _, *rings in rows.get((tx + dx, ty + dy), ()):
            ring, *holes = [[(x + 2 * H * dx, y - 2 * H * dy) for x, y in zip(r[::2], r[1::2])] for r in rings]
            xs, ys = [p[0] for p in ring], [p[1] for p in ring]
            if max(min(xs), -max(xs), min(ys), -max(ys)) < H + CTX_M:
                out.append((not dx and not dy, [h, src], game_city.keyhole(ring, holes) if holes else ring))
    return out


def give_way(rings, roofs):
    """The outlines without those that lie over a quarter in one of the roofs (None in their place): the houses that stay are cut out of the roofs already."""
    from shapely.geometry import Polygon
    P = [Polygon(r).buffer(0) for r in roofs]
    under = lambda q: any(p.intersection(q).area > q.area / 4 for p in P)  # noqa: E731
    return [None if P and r and len(r) > 2 and under(Polygon(r).buffer(0)) else r for r in rings]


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

    roads, ways, km, way_w, aside = tile_roads(key)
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
    # the streets on the ground (no bridge, tunnel or passage), each with its carriageway's width: no machine outline stands on a middle
    lanes = [(c, way_width(g.get("way_of", {}).get(wid, 0), c) or ROAD_W[c], pts, t) for wid, (t, _, pts) in ways.items()
             if (c := ROW_CLS.get(t.get("highway"))) is not None and c <= 4]
    ground = [v[:3] for v in lanes if all(v[3].get(k) in (None, "no") for k in ("bridge", "tunnel", "covered"))]
    mids = [[w, *(v for p in pts for v in p)] for _, w, pts in ground]
    wide = [[w + (7 if c <= 1 else 4.5), *m[1:]] for (c, w, _), m in zip(ground, mids)]  # (with the pavements as drawn: web core/space.js SIDEWALK)
    wide += [[w, *(v for p in pts for v in p)] for _, w, pts, t in lanes if t.get("bridge") not in (None, "no")]
    on_street, sight, added = [], [], []  # (added: the parts of large roofs that stand beside a street now and did not before)

    def seen(q):
        """The share of polygon q where Google's height raster shows a building (None: it has no value there)."""
        if not sight:  # (read only for a square that has a roof to cut)
            from .game_country import to_lonlat
            (lo, lo1), (la, la1) = to_lonlat(np.array([tx + .5, tx + .75]) * SIDE, np.array([ty + .5, ty + .25]) * SIDE)
            sight.append(mosaic((lo, la, H / 2 / (lo1 - lo), H / 2 / (la1 - la)), H + 100, 4, covered=True))
        if sight[0][0] is None:
            return None
        from rasterio.features import geometry_mask
        from rasterio.transform import Affine
        R, there = sight[0]
        m = geometry_mask([q], R.shape, Affine(4, 0, -H - 100, 0, -4, H + 100), invert=True) & there
        return float((R[m] > 0).mean()) if m.sum() >= 2 else None

    def beside(name, idx, rs, finer, own, solid=()):
        """The outlines with the streets cut out of them: (the index of each part's outline, the parts)."""
        to, why = split_streets(rs, mids, wide, seen, finer, H + CTX_M, solid, added)
        if own:
            on_street.extend(("google" if name == "gob" else name, x, y, m2, None, None, None, w) for w, m2, x, y in why)
        n = [(i, q) for i, qs in zip(idx, to) for q in qs or [None]]
        return [i for i, _ in n], [q for _, q in n]

    def home(name, own, ctx):
        """A house is its square's own by the middle of its outline; a part of a cut one that lies wholly beyond that square is the own of
        the square its own middle lies in (both squares cut the outline alike)."""
        a, b, off = g[name + "_x"], g[name + "_y"], g[name].off
        mine, theirs = [], []
        for (i, r), here in [*((v, True) for v in zip(*own)), *((v, False) for v in zip(*ctx))]:
            if r and (here or max(map(abs, mid_of(r))) <= H):
                u, v = (0, 0) if here else (math.floor(float(np.mean(m[off[i]:off[i + 1]])) / SIDE) - t for m, t in ((a, tx), (b, ty)))
                x, y = [q[0] - 2 * H * u for q in r], [q[1] + 2 * H * v for q in r]
                if min(x) > H or max(x) < -H or min(y) > H or max(y) < -H:
                    here = not here
            (mine if here else theirs).append((i, r))
        return tuple(([i for i, _ in L], [r for _, r in L]) for L in (mine, theirs))

    osm_rings = [r for r in ob + cb if r]
    finer = osm_rings + [r for r in og + cg if r]
    (own_m, om), (ctx_m, cm) = beside("ms", own_m, om, finer, True), beside("ms", ctx_m, cm, finer, False)
    (own_m, om), (ctx_m, cm) = home("ms", (own_m, om), (ctx_m, cm))
    (own_g, og), (ctx_g, cg) = beside("gob", own_g, og, osm_rings, True, om + cm), beside("gob", ctx_g, cg, osm_rings, False, om + cm)
    (own_g, og), (ctx_g, cg) = home("gob", (own_g, og), (ctx_g, cg))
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
    traced = []  # (rows drawn after Google's raster alone: TRACED)
    posts, posts_m = [], []  # (rows over mapped water: shore_houses.py)
    old_b, old_m = [], []  # (rows the raster of 2023 shows no building for, their own source being older)
    tags_b, tags_bc, tags_m, tags_mc = [], [], [], []
    with_h = 0
    def hgt(i):  # OSM height or levels (src 1, 2), else Google's raster (src 5), else the GHSL cell average (src 3), else none
        h, src = height_dm(g["bld"].attr[i])
        v, w = g["bld_gh"][i], g["bld_ras"][i]
        return (h, src) if src else (round(float(w) * 10), 5) if w == w else (round(float(v) * 10), 3) if v == v else (h, src)
    unsettled = []  # rows whose raster height is a base's under its towers: drawn at its lowest roof, said to be inferred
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
        if src == 5 and i in g["bld_unsure"]:
            unsettled.append(row)
        if g["bld_gone"][i] and g["bld"].attr[i]["@d"] < RASTER_DAY:
            old_b.append(len(rows_b))
        if g["bld_wet"][i] == 1:
            posts.append(len(rows_b))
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
            if src == 5 and i in g["bld_unsure"]:
                unsettled.append(rows_bc[-1])
            tags_bc.append(g["bld"].attr[i])
            if not src:
                pending.append((rows_bc[-1], g["bld"].attr[i], r))
    back = roofs_back(tx, ty)
    om, cm, og, cg = (give_way(L, [r for *_, r in back]) for L in (om, cm, og, cg))
    ms_rings = [r or [(0, 0)] for r in om + cm]
    fresh = set(ms_new(osm_all, ms_rings)) if ms_rings else set()
    mk = sorted(fresh)  # (nor one whose box is mostly an OSM house's: a row drawn twice, a little apart)
    fresh = {mk[j] for j in bbox_iou_new(osm_all, [ms_rings[k] for k in mk])}
    ms_h = 0
    kept_ms = []
    for k, (i, r) in enumerate(zip(own_m + ctx_m, om + cm)):
        if not r or k not in fresh or g["ms_wet"][i] == shore_houses.LONE:
            continue
        hh, gh, w = g["ms"].attr[i], g["ms_gh"][i], g["ms_ras"][i]
        row = [round(float(w) * 10), 5] if w == w else [round(hh * 10), 4] if hh > 0 else [round(float(gh) * 10), 3] if gh == gh else [0, 0]
        row += flat(r)
        if row[1] == 5 and i in g["ms_unsure"]:
            unsettled.append(row)
        kept_ms.append(r)
        if not row[1]:
            pending.append((row, None, r))
        if k < len(own_m):
            ms_h += row[1] == 4
            if g["ms_gone"][i]:
                old_m.append(len(rows_m))
            if g["ms_wet"][i]:
                posts_m.append(len(rows_m))
            rows_m.append(row)
            tags_m.append(None)
        else:
            rows_mc.append(row)
            tags_mc.append(None)
    for mine, head, r in back:
        row = head + flat(r)
        (rows_m if mine else rows_mc).append(row)
        (tags_m if mine else tags_mc).append(None)
        if not row[1]:
            pending.append((row, None, r))
    n_ms_own, n_ms_ctx = len(rows_m), len(rows_mc)
    # Google Open Buildings: only where neither OSM nor a kept Microsoft footprint is (centres both ways, box IoU ≤ 0.3,
    # no vertex of one inside the other). What passes against the footprints that stood before stays, whatever part was added beside it.
    new = {id(r) for r in added}
    g_rings = [r or [(0, 0)] for r in og + cg]
    gk = google_new(osm_all + [r for r in kept_ms if id(r) not in new], [r for r in kept_ms if id(r) in new], g_rings)
    gk = [k for k in gk if g["gob_wet"][(own_g + ctx_g)[k]] != shore_houses.LONE]
    gob_ghsl = 0
    for k in gk:
        i = (own_g + ctx_g)[k]
        r = g_rings[k]
        gh, w = g["gob_gh"][i], g["gob_ras"][i]
        row = ([round(float(w) * 10), 5] if w == w else [round(float(gh) * 10), 3] if gh == gh else [0, 0]) + flat(r)
        if row[1] == 5 and i in g["gob_unsure"]:
            unsettled.append(row)
        if not row[1]:
            pending.append((row, None, r))
        if k < len(own_g):
            gob_ghsl += row[1] == 3
            if g["gob_gone"][i]:
                old_m.append(len(rows_m))
            if g["gob_wet"][i]:
                posts_m.append(len(rows_m))
            if g["gob"].attr[i] < 0:
                traced.append(len(rows_m))
            rows_m.append(row)
            tags_m.append(None)
        else:
            rows_mc.append(row)
            tags_mc.append(None)
    n_g_own = len(rows_m) - n_ms_own
    # what went under a house of OSM, kept in a list beside the archive (_swap): where, from which source, under which house
    of = [(r, g["bld"].attr[i]) for k, (i, r) in enumerate(zip(own_b, ob)) if r and k not in drop] + [(r, g["bld"].attr[i]) for i, r in zip(ctx_b, cb) if r] + parts
    kg = set(gk)
    gone = replaced(of, [("ms", r) for k, r in enumerate(om) if r and k not in fresh] + [("google", r) for k, r in enumerate(og) if r and k not in kg])
    # de-bias GHSL cell averages across own + context footprints using mapped heights in each 100 m bin
    all_rows = rows_b + rows_bc + rows_m + rows_mc
    all_tags = tags_b + tags_bc + tags_m + tags_mc
    for orig, deb in zip(all_rows, debias_ghsl_buildings(all_rows, tags=all_tags)):
        orig[0] = deb[0]
    near_cap(all_rows)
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
    if unsettled:
        used.append(IF["height_unsettled"]["id"])
        for row in unsettled:
            row[1] = 10 + len(used) - 1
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
    for to, rings in zip((water, land), sea_and_isles([p for line in coast for p in clip_line(line, K)], K, key in g["sea_in"])):
        to += [flat(r) for r in (simplify_ring(ring, 1.0) for ring in rings) if r]
    rivers = [[g["rivers"].attr[f]] + flat(s) for f, (a, b) in g["rivers_t"].get(key, {}).items()
              for piece in clip_line(pts_of("rivers", a, b), K + RIVER_HW) for s in [simplify_line(piece, 3.0)] if s]
    # a carriageway never lies in water (a causeway, a shore road the water overlaps): the bank under it is land, as in the scenes
    if ground and (water or rivers):
        pairs = lambda f: list(zip(f[::2], f[1::2]))  # noqa: E731
        wet = [pairs(f) for f in water] + [s["coordinates"][0][:-1] for s in strips([r for r in rivers if r[0]], lambda w: min(w, 400) / 2 + 1)]
        for outer, holes, _ in banks(K, wet, [pairs(f) for f in land], [[c, *(v for p in pts for v in p)] for c, _, pts in ground], least=0):
            ring = simplify_ring(outer, 1.0)
            if ring:
                land.append(flat(game_city.keyhole(ring, [h for h in (simplify_ring(h, 1.0) for h in holes) if h])))
    rail = [[g["rail"].attr[f]] + flat(s) for f, (a, b) in g["rail_t"].get(key, {}).items()
            for piece in clip_line(pts_of("rail", a, b), K) for s in [simplify_line(piece, 3.0)] if s]
    if not roads and not rows_b and not rows_m:
        return None
    if tags_b:  # (own rows without the parts, which come last: a house can be told apart in every build)
        ids = [t["@"] for t in tags_b if "@" in t]
        out["osm_id"] = [b - a for a, b in zip([0, *ids], ids)]
        out["osm_year"] = [int(t["@d"][:4]) - 2000 for t in tags_b if "@" in t]
        out["storeys"] = [v for k, (r, t) in enumerate(zip(rows_b, tags_b)) if r[1] in (1, 2) and (n := num(t.get("building:levels"))) and round(r[0] / 32) != round(n) for v in (k, round(n))]
    out.update(roads=roads, way=way_w, buildings=rows_b + rows_bc, buildings_ms=rows_m + rows_mc,
               ctx=[len(rows_b), len(rows_m)], gob=[n_g_own, len(rows_mc) - n_ms_ctx], water=water, land=land, rivers=rivers,
               rail=rail, settlement=settle, infer=used)
    out["unseen"], out["unseen_ms"] = old_b, old_m
    if aside:
        out["aside"] = aside
    if traced:
        out["traced_ms"] = traced
    for name, v in (("posts", posts), ("posts_ms", posts_m)):
        if v:
            out[name] = v
    cov = ground_cover.tile_rows(g["cover"], key, local, clip_ring, simplify_ring, H) if g.get("cover") else []
    if cov:
        out["cover"] = cov
    foot = ground_cover.tile_paths(g["cover"], key, local, clip_line, simplify_line, H) if cov else []
    if foot:
        out["paths"] = foot
    from .game_country import to_lonlat
    lon_c, lat_c = to_lonlat(np.array([(tx + .5) * SIDE]), np.array([(ty + .5) * SIDE]))
    out["place"] = place_of(float(lon_c[0]), float(lat_c[0]))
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
    if ways:
        out["core"] = tile_core(key, ways)
    stats = dict(unseen=len(old_b) + len(old_m), km={str(k): round(v, 3) for k, v in sorted(km.items())}, osm=len(rows_b), osm_height=with_h,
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
            out["unseen_ms"] = [j for j, k in enumerate(kept) if k in set(old_m)]
            for name, v in (("traced_ms", traced), ("posts_ms", posts_m)):
                if v:
                    out[name] = [j for j, k in enumerate(kept) if k in set(v)]
            out["gob"] = [kg, out["gob"][1]]
            stats.update(ms=keep - kg, ms_height=sum(rows_m[k][1] == 4 for k in kept), ms_thinned=n_ms_own - (keep - kg),
                         gob=kg, gob_thinned=n_g_own - kg)
            gz = enc(out)
    return key, gz, {**stats, "removed": gone + on_street}  # (the list goes beside the archive, not into the square)


def road_inputs(osm, want):
    """What tile_roads and tile_core read, from G["hw"]: the ways simplified, the tagged nodes and the restrictions."""
    from multiprocessing import get_context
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
    G["joints"] = joints(G["hw"])
    parts = [None] * n
    with get_context("fork").Pool(WORKERS) as pool:
        for res in pool.imap_unordered(_simplify, [(a, min(n, a + 20000)) for a in range(0, n, 20000)]):
            for f, arr in res:
                parts[f] = arr
    G["hws_off"] = np.r_[0, np.cumsum([len(p) for p in parts])].astype(np.int64)
    G["hws"] = np.concatenate(parts) if parts else np.zeros((0, 2), np.int64)
    del parts


def ringed(want):
    """The tiles and their neighbours: a way or a house of the next tile reaches into this one's margin."""
    return {(x + i, y + j) for x, y in want for i in (-1, 0, 1) for j in (-1, 0, 1)}


def gather(want, tick):
    """Every source read and laid out in G for the tiles `want` → the tiles that hold something, for tile()."""
    need(want)  # (first of all: the rest takes an hour)
    cells = cells_of(sorted(ringed(want)))
    osm = read(cells); tick("extract")
    B = osm["bld"]
    x, y = project(B)
    if gone := game_city.mapped_twice(B, x * M, -y * M):  # (before the raster is read: two outlines share one roof between them)
        keep = Lines()
        for f in range(len(B.off) - 1):
            if f not in gone:
                keep.add(list(zip(B.lon[B.off[f]:B.off[f + 1]].tolist(), B.lat[B.off[f]:B.off[f + 1]].tolist())), B.attr[f])
        osm["bld"] = keep.freeze()
        tick(f"{len(gone):,} houses mapped twice, drawn once: " + ", ".join(str((B.attr[f] or {}).get("@")) for f in sorted(gone)[:20]))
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
    from . import road_room
    from .ext_z_on_land import Water
    from .game_country import to_lonlat
    from .h3grid import to_map
    land = Water().land
    isles = shore_houses.missing_isles(np.array(coast.lon), np.array(coast.lat), [r for r, *_ in land], to_map, to_lonlat)
    for ll in isles:
        coast.add(ll, 0)
    coast.freeze()
    for name, L in (("hw", osm["hw"]), ("bld", osm["bld"]), ("ms", ms), ("gob", gob), ("water", osm["water"]), ("land", islands),
                    ("rivers", osm["rivers"]), ("rail", osm["rail"]), ("coast", coast)):
        G[name] = L
        G[name + "_x"], G[name + "_y"] = project(L)
    tick("projected")
    # the side of the coast every square's middle lies on: one that no coast runs through is water where that is the sea's (off Đà Nẵng's
    # beach a street square's floor lay on the sea); tile() asks only where it finds no coast inside the square
    G["sea_in"] = {(i, -j - 1) for i, j in seaward(coast, G["coast_x"] * M, -G["coast_y"] * M, [(x, -y - 1) for x, y in sorted(want)], SIDE * M)}
    G["sea_in"] = shore_houses.off_dry_land(G["sea_in"], land)
    # (what is drawn, and asked house by house, is the coast of these squares alone: the country's, joined, is one line of its whole length)
    here = lambda ll: any((math.floor(a / CELL), math.floor(b / CELL)) in cells for a, b in ll)  # noqa: E731
    G["coast"] = Lines()
    for ll in chain([w for w in osm["coast"] if here(w[2])]) + [ll for ll in isles if here(ll)]:
        G["coast"].add(ll, 0)
    G["coast_x"], G["coast_y"] = project(G["coast"].freeze())
    tick(f"{len(G['sea_in']):,} squares with their middle at sea")
    G["bld_gh"], G["ms_gh"], G["gob_gh"] = ghsl(G["bld"]), ghsl(G["ms"]), ghsl(G["gob"])
    unsure = []  # the bases whose height the raster does not settle: a list to read from photographs, beside the part
    for k in ("bld", "ms", "gob"):
        G[k + "_ras"], G[k + "_gone"] = area_heights(G[k], doubt=(d := set()))
        G[k + "_unsure"] = d
        L = G[k]
        unsure += [[k, L.attr[f].get("@") if k == "bld" else f, round(float(L.lat[L.off[f]]), 6), round(float(L.lon[L.off[f]]), 6), round(float(G[k + "_ras"][f]), 1),
                    (L.attr[f].get("height") or L.attr[f].get("building:levels")) if k == "bld" else None] for f in sorted(d)]
    G["unsure"] = unsure
    tick(f"Google's heights ({', '.join(f'{int((G[k] == G[k]).sum()):,} of {len(G[k]):,}' for k in ('bld_ras', 'ms_ras', 'gob_ras'))} OSM, Microsoft, Google)")
    tick(f"GHSL heights ({int((G['bld_gh'] == G['bld_gh']).sum()):,} OSM, {int((G['ms_gh'] == G['ms_gh']).sum()):,} Microsoft cells with a value)")
    wet, G["wet_list"] = shore_houses.mark(G, ("bld", "ms", "gob"), M, to_lonlat)
    for k, v in wet.items():
        G[k + "_wet"] = v
    tick("houses over the water on posts: " + ", ".join(f"{k} {int((v == shore_houses.STANDS).sum()):,}" for k, v in wet.items())
         + "; " + ", ".join(f"{n:,} {why}" for why, n in sorted(Counter(r[3] for r in G["wet_list"]).items())))
    OF.STORE.parent.mkdir(parents=True, exist_ok=True)
    fresh = road_room.new_nodes(PBF, OF.STORE.parent / f"nodes_since_{RASTER_DAY}.npy")
    small, ours = lambda t: CR.CLS.get(t["highway"], 9) >= 4, {int(k) for k in (*osm_fixes.FIX.get("lines", {}), *osm_fixes.FIX["ways"])}  # noqa: E731
    scenes = [(c["map"]["x"] * M, c["map"]["y"] * M, c["half_m"]) for c in json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]]
    G["onroad"], n, G["lanes"] = road_room.settle(G, small, ours, fresh, M, lambda x, y: shore_houses.seen_at(*to_lonlat(x / M, y / M)), scenes)
    tick(f"houses standing on a road's line: {n}")
    abbr = np.array([a or "" for a in G["prov_abbr"]])
    G["steps"] = road_room.nudge(G, M, G["infer"]["settlement"]["city"], small, ours | {w for w, *_ in G["lanes"]}, fresh, scenes, road_room.steps(lambda x, y: abbr[OF.prov_of(G["prov_ras"], *to_lonlat(x, y))]))
    tick(f"{len(G['steps']):,} small roads a step aside for the houses in their carriageway, {sum(v > .5 for v in G['steps'].values()):,} of them over half a metre")
    G["way_w"] = road_room.widths(G, M, lambda t: ROW_CLS.get(t["highway"]), G["infer"]["settlement"]["city"], G["infer"]["settlement"]["town"])
    G["way_of"] = {G["hw"].attr[f][0]: v for f, v in G["way_w"].items()}
    tick(f"a width and a side for {len(G['way_w']):,} roads")
    G["bld_t"] = by_centroid(G["bld"], G["bld_x"], G["bld_y"], want)
    G["ms_t"] = by_centroid(G["ms"], G["ms_x"], G["ms_y"], want)
    G["gob_t"] = by_centroid(G["gob"], G["gob_x"], G["gob_y"], want)
    for name in ("hw", "water", "land", "rivers", "rail", "coast"):
        G[name + "_t"] = by_lines(G[name], G[name + "_x"], G[name + "_y"], want, rings=name in ("water", "land"),
                                  pad_m=CR.PAD_M + 10 if name == "hw" else PAD_M + RIVER_HW if name == "rivers" else PAD_M)
    for name in ("water", "land"):
        G[name + "_in"] = inside_rings(G[name], G[name + "_x"], G[name + "_y"], want, G[name + "_t"])
    road_inputs(osm, want)
    G["cover"] = ground_cover.read(set(want))
    tick(f"assigned, ways simplified; {len(G['cover'][0]):,} areas of ground")
    return sorted(set(G["hw_t"]) | set(G["bld_t"][0]) | set(G["ms_t"][0]) | set(G["gob_t"][0]))


# --- build -------------------------------------------------------------------------------------------------------------
def _totals(stats, city, selected, size):
    """The manifest's totals of an archive of `size` bytes from its squares {(x, y): (bytes, the square's own stats)}."""
    sizes, km = [s for s, _ in stats.values()], {}
    for _, st in stats.values():
        for c, v in st["km"].items():
            km[c] = km.get(c, 0) + v
    tot = lambda f: sum(st[f] for _, st in stats.values())  # noqa: E731
    return {"tiles": len(stats), "tiles_selected": selected,
           "city_tiles": len(city), "city_empty": [list(k) for k in sorted(city - set(stats))], "bytes": size,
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
           "settlement": {k: sum(st["settlement"] == k for _, st in stats.values()) for k in ("city", "town", "rural")}}


def _stats(job):
    path, part, n = job
    from pmtiles.reader import MmapSource, all_tiles
    with open(path, "rb") as f:
        return {(x, y): (len(b), json.loads(gzip.decompress(b))["stats"]) for (_, x, y), b in all_tiles(MmapSource(f)) if (x + y) % n == part}


def recount():
    """The totals of the archive that the manifest names, counted again from its squares (join and _swap lay squares over a live one)."""
    from multiprocessing import get_context
    man = json.loads(MANIFEST.read_text())
    path = OUT_DIR / man["archive"]["file"]
    with get_context("spawn").Pool(min(WORKERS, 6)) as pool:
        stats = {k: v for q in pool.imap_unordered(_stats, [(path, k, 24) for k in range(24)]) for k, v in q.items()}
    city, was = city_tiles(), man["totals"]
    man["totals"] = _totals(stats, city, was["tiles_selected"], path.stat().st_size)
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    print("    recounted:", {k: (v, man["totals"][k]) for k, v in was.items() if v != man["totals"][k] and k != "city_empty"}, "city_empty", len(was["city_empty"]), "->", len(man["totals"]["city_empty"]))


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
        shutil.rmtree(INTERIM, ignore_errors=True)
    tick(f"tile set ({len(want):,} z{Z} tiles)")
    keys = gather(want, tick)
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
    from pmtiles.tile import tileid_to_zxy
    tiles = [(zxy_to_tileid(Z, *k), gz) for k, gz in beside({tileid_to_zxy(t)[1:]: gz for t, gz in tiles}).items()]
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
    tmp.replace(OUT_DIR / name)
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
        "sources": ["h3_osm_vietnam", "h3_ms_buildings", "game_google_buildings", "game_google_heights", "game_ghsl_height_100m", "law36_2024",
                    "core_qcvn41_2024"] + (["mapillary_points"] if mly else []),
        "attribution": ATTRIBUTION + ("; Traffic sign data: Mapillary (ODbL 1.0)" if mly else ""),
        "infer": {"file": "data/catalog/infer.json", "map": "data/catalog/osm_map.json"},
        "totals": _totals(stats, city, len(want), len(data)),
    }
    live = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else None
    if live and live.get("archive", {}).get("file") != name:  # a new archive waits under "pending" (the client reads only
        live.pop("pending", None)                             # "archive") until it is uploaded: tiles_upload.py --promote
        man = {**live, "pending": man}
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    from ..street.level import follow
    follow()  # (level.json counts the squares of the live archives)
    print(f"    {name}: {len(data) / 1e6:.1f} MB, {len(tiles):,} tiles; {json.dumps(man['totals'])}")


def _relay(job):
    """One tile of the live archive with its roads and core graph laid again → (tile id, gzip bytes, sizes and counts)."""
    tid, x, y, raw = job
    T = json.loads(gzip.decompress(raw))
    roads, ways, km, *_ = tile_roads((x, y))
    n = lambda rows: sum(len(r) // 2 for r in rows)  # noqa: E731
    st = dict(gz0=len(raw), pts0=n(T["roads"]), rows0=len(T["roads"]), pts=n(roads), rows=len(roads))
    T["roads"] = roads
    T.pop("way", None)
    T.pop("aside", None)
    T["stats"]["km"] = {str(k): round(v, 3) for k, v in sorted(km.items())}
    T.pop("core", None)
    if ways:
        T["core"] = tile_core((x, y), ways)
    gz = gzip.compress(json.dumps(T, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0)
    st["gz"] = len(gz)
    return tid, gz, st


def squares():
    """Every square that touches a province, foreign-held areas left out → {"VN56": {(x, y)}}, each in one province: its middle's,
    else the first its corners meet."""
    from . import osm_full as OF
    from .game_country import to_lonlat
    ras, names, _ = OF.provinces()
    n = int(WORLD / SIDE)
    X, Y = (v.ravel() for v in np.meshgrid(np.arange(n), np.arange(n), indexing="ij"))
    got = np.zeros(len(X), np.int64)
    for fx, fy in ((.5, .5), (0, 0), (1, 0), (0, 1), (1, 1)):
        at = np.flatnonzero(got == 0)
        lon, lat = to_lonlat((X[at] + fx) * SIDE, (Y[at] + fy) * SIDE)
        ok = np.isfinite(lon) & np.isfinite(lat)
        got[at[ok]] = OF.prov_of(ras, lon[ok], lat[ok])
    out = {}
    for x, y, p in zip(X[got > 0].tolist(), Y[got > 0].tolist(), got[got > 0].tolist()):
        if not occupied((x, y)):
            out.setdefault(names[p - 1][0], set()).add((x, y))
    return out


PARTS = INTERIM / "parts"
HEAD = {"min_lon_e7": int(102.1e7), "min_lat_e7": int(6.9e7), "max_lon_e7": int(117.9e7), "max_lat_e7": int(23.4e7), "min_zoom": Z,
        "max_zoom": Z, "center_zoom": Z, "center_lon_e7": int(106e7), "center_lat_e7": int(16e7)}


def made_from(code, want):
    """The digest of all a part comes from: its squares, the code and tables (their text), the sources (size and time)."""
    h = hashlib.sha256(repr((code, sorted(want))).encode())
    P = ROOT / "pipeline"
    for f in (*sorted([*P.rglob("*.py"), *P.rglob("*.json")]), INFER, ROOT / "web/data/vehmix.json", ROOT / "web/data/states.json"):
        h.update(f.name.encode() + f.read_bytes())
    from .osm_full import GOB
    from .game_heights import DIR
    for f in (PBF, *sorted(MS.glob("vn_*.csv.gz")), *sorted(GOB.glob("vn_*.csv.gz")), TRACED, *sorted((DIR / "area").glob("*.tif"))):
        if f.exists():
            h.update(repr((f.name, f.stat().st_size, f.stat().st_mtime_ns)).encode())
    return h.hexdigest()


def same(tmp, digest):
    """tmp holds only what was made from `digest`: anything else in it goes."""
    was = tmp / "made_from"
    if not (was.exists() and was.read_text() == digest):
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True)
        was.write_text(digest)


def save(path, what):
    """Whole or not at all: a run stopped while writing leaves no half file."""
    with open(path.with_suffix(".new"), "wb") as f:
        pickle.dump(what, f, protocol=5)
    path.with_suffix(".new").replace(path)


def in_lots(tmp, keys, work, tick, size=1000):
    """work(lot) → results, lot by lot of the sorted keys, each kept in tmp as it is done → all results (the lots a run before kept are read)."""
    out = []
    for n in range(0, len(keys), size):
        f = tmp / f"lot-{n:06}.pkl"
        if f.exists():
            out += pickle.loads(f.read_bytes())
            continue
        got = list(work(keys[n:n + size]))
        save(f, got)
        out += got
        tick(f"{min(n + size, len(keys)):,} of {len(keys):,} squares kept")
    return out


def part(code, want=None):
    """Every square of a province that has a road or a house, from every source → PARTS/<code>.pmtiles, with its numbers and the list
    of outlines removed beside it. The country is these, one after the other or on several machines; join() lays them over the
    live archive."""
    from multiprocessing import get_context
    global INTERIM
    keep, t0 = INTERIM, time.time()
    INTERIM = tmp = PARTS / f"tmp-{code}"
    tick = lambda what: print(f"    {code} {what}: {time.time() - t0:.0f} s", flush=True)  # noqa: E731
    try:
        want = want or squares()[code]
        same(tmp, made_from(code, want))
        ready = tmp / "ready.pkl"
        if ready.exists():
            keys, held = pickle.loads(ready.read_bytes())
            G.update(held)
            tick("the preparation is there from the run before")
        else:
            keys = gather(want, tick)
            G.pop("near", None)  # (road_room's own index of the walls: the preparation is done with it)
            save(ready, (keys, G))
            tick(f"preparation kept, {ready.stat().st_size / 1e6:.0f} MB")
        with get_context("fork").Pool(WORKERS) as pool:
            got = [r for r in in_lots(tmp, keys, lambda lot: pool.imap_unordered(tile, lot, chunksize=16), tick) if r]
    finally:
        INTERIM = keep
    write_tiles(PARTS / f"{code}.pmtiles", {k: gz for k, gz, _ in got})
    save_removed(PARTS / f"{code}.removed.json.gz", sorted((*k, *q) for k, _, st in got for q in st["removed"]))
    from . import road_room, wards
    from .game_country import to_lonlat
    q = np.array([v[:2] for v in G["onroad"]], float).reshape(-1, 2)
    lo, la = to_lonlat(q[:, 0], q[:, 1])
    U = wards.load()
    unit = [U[k][:2] if k >= 0 else ("", "") for k in wards.ward_of(q[:, 0], q[:, 1], U)]
    rows = [[round(float(a), 6), round(float(b), 6), *v[2:], *u] for v, a, b, u in zip(G["onroad"], lo, la, unit)]
    (PARTS / f"{code}.onroad.json").write_text(json.dumps(dict(columns=["lon", "lat", "m2", "way", "what", "unit", "name"], per_unit=dict(sorted(Counter(u[1] for u in unit).items(), key=lambda v: -v[1])), rows=rows)) + "\n")
    (PARTS / f"{code}.heights.json").write_text(json.dumps(dict(columns=["source", "id", "lat", "lon", "read_m", "osm"], rows=G["unsure"])) + "\n")
    (PARTS / f"{code}.water.json").write_text(json.dumps(dict(columns=["source", "lon", "lat", "what"], rows=G["wet_list"])) + "\n")
    ll = lambda L: [[round(float(v), 7) for v in p] for p in zip(*to_lonlat(*np.array(L, float).T))]  # noqa: E731
    (PARTS / f"{code}.lanes.json").write_text(json.dumps(dict(source=road_room.SOURCE, seen=road_room.SEEN, made=dt.date.today().isoformat(), kind="derived",
                                                              rows=[dict(way=w, old=ll(a), new=ll(b)) for w, a, b in G["lanes"]])) + "\n")
    sea = sea_left(got)
    (PARTS / f"{code}.sea.json").write_text(json.dumps(dict(columns=["x", "y", "m2", "why"], rows=sea)) + "\n")
    tick(f"dry ground in the sea: {len(sea):,} squares, {sum(r[2] for r in sea):,} m²; without a coast: {sum(r[3] == NO_COAST for r in sea):,}")
    num = {f: sum(st[f] for _, _, st in got) for f in ("osm", "ms", "gob", "ms_thinned", "gob_thinned", "unseen", "inferred")}
    num |= dict(squares=len(want), tiles=len(got), empty=sorted(map(list, set(map(tuple, want)) - {k for k, _, _ in got})), bytes=sum(len(gz) for _, gz, _ in got), largest=max((len(gz) for _, gz, _ in got), default=0),
                seconds=round(time.time() - t0), dry_in_sea_m2=sum(r[2] for r in sea), no_coast=sum(r[3] == NO_COAST for r in sea))
    (PARTS / f"{code}.json").write_text(json.dumps(num, indent=1) + "\n")
    tick(json.dumps(num | dict(empty=len(num["empty"]))))
    shutil.rmtree(tmp, ignore_errors=True)  # (only now: a run that was stopped goes on from what it kept)
    return num


NO_COAST = "no coast of OpenStreetMap's known here"


def sea_left(got):
    """Squares whose own dry ground is sea on the 2D map → [(x, y, m², why)], the largest first; goal none (join() takes no part with a
    square without a coast)."""
    from .ext_z_on_land import Water
    land, out = [q[:3] for q in Water().land], []
    for k, gz, _ in got:
        T = json.loads(gzip.decompress(gz))
        m2 = shore_houses.dry_in_sea(T, *k, land)
        if m2:
            out.append((*k, m2, "OpenStreetMap's own coast, drawn here, runs otherwise than the 2D map's" if k in G["coast_t"] or T.get("land") else NO_COAST))
    return sorted(out, key=lambda r: -r[2])


def write_tiles(path, tiles):
    """{(x, y): gzip bytes} → an archive."""
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    with open(tmp, "wb") as f:
        w = Writer(f)
        for tid, k in sorted((zxy_to_tileid(Z, *k), k) for k in tiles):
            w.write_tile(tid, tiles[k])
        w.finalize({"tile_type": TileType.UNKNOWN, "tile_compression": Compression.GZIP, **HEAD},
                   {"name": "vnciv role-play street detail", "format": "json", "attribution": ATTRIBUTION, "scheme": "see web/data/game/streets.json"})
    tmp.replace(path)


def _reach(job):
    """A finished square's own house rows that come within CTX_M of other squares → {(x, y): its rows there, as [[osm], [microsoft], [google]]
    JSON in that square's metres}. An inferred height's source is given as its rule's name: the numbers are each square's own."""
    (x, y), gz = job
    T = json.loads(gzip.decompress(gz))
    (nb, nm), ng, out = T["ctx"], T.get("gob", [0])[0], {}
    for kind, rows in enumerate((T["buildings"][:nb], T["buildings_ms"][:nm - ng], T["buildings_ms"][nm - ng:nm])):
        for r in rows:
            X, Y, k = r[2::2], r[3::2], H + CTX_M
            for u in range(math.ceil((min(X) - k) / (2 * H)), math.floor((max(X) + k) / (2 * H)) + 1):
                for v in range(math.ceil((min(Y) - k) / (2 * H)), math.floor((max(Y) + k) / (2 * H)) + 1):
                    if u or v:  # (u squares east, v north)
                        q = (round(c - 2 * H * (v if i % 2 else u), 1) for i, c in enumerate(r[2:]))
                        out.setdefault((x + u, y - v), ([], [], []))[kind].append(
                            [r[0], T["infer"][r[1] - 10] if r[1] >= 10 else r[1], *(int(c) if c == int(c) else c for c in q)])
    return (x, y), {k: json.dumps(v, ensure_ascii=False).encode() for k, v in out.items()}


def _beside(job):
    """A finished square with its neighbours' own rows as its context → (key, gzip bytes; None: as it was, or over the cap)."""
    key, gz, got = job
    T = json.loads(gzip.decompress(gz))
    b, m, g = ([r for q in rows for r in q] for rows in zip(*map(json.loads, got))) if got else ([], [], [])
    infer = T.setdefault("infer", [])
    for r in b + m + g:
        if isinstance(r[1], str):
            if r[1] not in infer:
                infer.append(r[1])
            r[1] = 10 + infer.index(r[1])
    nb, nm = T["ctx"]
    rings = lambda *L: [sorted(r[2:] for r in rows) for rows in L]  # noqa: E731
    if rings(T["buildings"][nb:], T["buildings_ms"][nm:]) == rings(b, m + g):
        return key, None, False
    T["buildings"][nb:], T["buildings_ms"][nm:] = b, m + g
    T["gob"] = [T.get("gob", [0])[0], len(g)]
    new = gzip.compress(json.dumps(T, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0)
    return (key, None, True) if len(new) > MAX_GZ else (key, new, False)


def beside(tiles):
    """{(x, y): gzip bytes} → the same with every square's context rows (after ctx) taken from its neighbours' finished own rows. tile()
    works out the houses beyond its edge from what it knows there, and now and then drops one that its own square keeps: trees stood in it."""
    from multiprocessing import get_context
    got, out, over = {}, dict(tiles), []
    with get_context("fork").Pool(WORKERS) as pool:
        for k, rows in sorted(pool.imap_unordered(_reach, tiles.items(), chunksize=64)):
            for to, r in rows.items():
                if to in tiles:
                    got.setdefault(to, []).append(r)
        for k, gz, big in pool.imap_unordered(_beside, ((k, gz, got.get(k, [])) for k, gz in tiles.items()), chunksize=64):
            out[k] = gz or out[k]
            over += [k] if big else []
    print(f"    neighbours' houses: {sum(out[k] is not tiles[k] for k in tiles):,} of {len(tiles):,} squares changed; left as they were, over the size cap: {sorted(over)}")
    return out


def join(codes=None):
    """The live archive with the parts laid over it → a new archive beside it (the live one stays), its path."""
    from pmtiles.reader import MmapSource, all_tiles
    files = [OUT_DIR / json.loads(MANIFEST.read_text())["archive"]["file"]]
    files += [PARTS / f"{c}.pmtiles" for c in codes] if codes else sorted(PARTS.glob("VN*.pmtiles"))
    for f in files[1:]:
        n = json.loads(f.with_suffix(".json").read_text()).get("no_coast")
        if n != 0:
            raise SystemExit(f"{f.stem}: {n if n else 'the count is missing:'} squares of dry ground in the sea ({f.stem}.sea.json); build the part again")
    read = lambda f: {(x, y): b for (_, x, y), b in all_tiles(MmapSource(open(f, "rb")))}  # noqa: E731
    live, new, empty = read(files[0]), {}, set()
    for f in files[1:]:
        got, num = read(f), json.loads(f.with_suffix(".json").read_text())
        empty |= none_there(f.stem, num, got)
        new |= got
    refuse_sea(new, live)
    tiles = laid_over(live, new, empty - set(new))
    tmp, sha = OUT_DIR / "join.pmtiles", hashlib.sha256()
    write_tiles(tmp, beside(tiles))
    with open(tmp, "rb") as f:
        while b := f.read(1 << 24):
            sha.update(b)
    out = tmp.replace(OUT_DIR / f"vnciv_streets_{sha.hexdigest()[:10]}.pmtiles")
    print(f"    {out.name}: {out.stat().st_size:,} bytes, {len(tiles):,} squares, sha256 {sha.hexdigest()}")
    return out


def none_there(code, num, got):
    """The squares a part was asked for and found nothing in ("empty" of its numbers) → {(x, y)}; a part that cannot say which stops the
    join: live's old squares would stand among the new ones, unseen (293 of them on 29 December 2026)."""
    empty = {tuple(k) for k in num.get("empty") or ()}
    if num["squares"] != len(got) + len(empty) or empty & set(got):
        raise SystemExit(f"{code}: {num['squares']:,} squares asked, {len(got):,} made, {len(empty):,} said to be empty; its list of empty squares is missing or wrong")
    return empty


def laid_over(live, new, empty):
    """Live's squares with the new ones over them, none of live's where today's builder found nothing. Stops where a road would go with one."""
    old = sorted(empty & set(live))
    roads = [k for k in old if json.loads(gzip.decompress(live[k])).get("roads")]
    if roads:
        raise SystemExit(f"{len(roads):,} squares of the live archive have roads and the new parts find nothing there, among them {roads[:5]}; not joined")
    if old:
        print(f"    {len(old):,} squares of the live archive are left out: built anew, nothing stands there")
    return {k: b for k, b in live.items() if k not in empty} | new


def refuse_sea(tiles, live):
    """Stops a join whose new tiles turn into sea a square well inside the 2D map's land (asked of the tiles themselves,
    whatever made them; sea_check.py gives the whole comparison)."""
    from . import sea_check
    from .ext_z_on_land import Water
    land = Water().land
    T = lambda gz: gz and json.loads(gzip.decompress(gz))  # noqa: E731
    bad = sorted(k for k, gz in tiles.items() if sea_check.deep_sea(*k, T(gz), T(live.get(k)), land))
    if bad:
        raise SystemExit(f"{len(bad):,} squares are sea well inside the 2D map's land, among them {bad[:5]}; not joined")


def province_tiles(abbr):
    """The live archive's tiles of a province → {(x, y)}."""
    from pmtiles.reader import MmapSource, all_tiles
    f = OUT_DIR / json.loads(MANIFEST.read_text())["archive"]["file"]
    return {(x, y) for (_, x, y), b in all_tiles(MmapSource(open(f, "rb"))) if f'"province":"{abbr}"'.encode() in gzip.decompress(b)}


def relay(province=None, out=None, whole=False):
    """The live archive with only its roads laid again, by today's rules, on the tiles of one province (states.json
    abbreviation; None: every tile; the lines as OSM has them, road_room.settle() needs the houses), the rest of each tile and the other tiles as they are: for a change to the roads
    alone, minutes instead of build()'s 80. Things that lean on a road (a shop sign's facing) keep their place.
    whole: built anew from every source instead of the roads alone, with a cache folder of its own.
    Writes `out` (default: beside the live archive, which stays) → (path, [stats per tile])."""
    from pmtiles.reader import MmapSource, all_tiles
    from pmtiles.tile import zxy_to_tileid
    live = json.loads(MANIFEST.read_text())["archive"]["file"]
    src = MmapSource(open(OUT_DIR / live, "rb"))
    tiles, jobs = [], []
    box = province and "," in province and [int(v) for v in province.split(",")]  # ("x0,y0,x1,y1": those tiles)
    box = box and {(x, y) for x in range(box[0], box[2] + 1) for y in range(box[1], box[3] + 1)}
    for (z, x, y), b in all_tiles(src):
        tid = zxy_to_tileid(z, x, y)
        if (x, y) in box if box else province is None or f'"province":"{province}"'.encode() in gzip.decompress(b):
            jobs.append((tid, x, y, b))
        else:
            tiles.append((tid, b))
    want = {(j[1], j[2]) for j in jobs}
    if whole:
        global INTERIM
        INTERIM = INTERIM / "whole"
        shutil.rmtree(INTERIM, ignore_errors=True)  # (cut to these tiles: another call has others)
        t0 = time.time()
        gather(want, lambda what: print(f"    {what}: {time.time() - t0:.0f} s", flush=True))
        return _swap(src, out, live, tiles, jobs, _whole)
    # its own pass over OSM, for these tiles and their neighbours: build()'s cache was cut to another selection and lacks
    # ways that cross tiles taken in later (Quốc lộ 13 by Bàu Bàng)
    osm = read(cells_of(sorted(ringed(want))), f"osm_roads_{province or 'all'}.pkl")
    G["hw"] = osm["hw"]
    G["hw_x"], G["hw_y"] = project(osm["hw"])
    G["hw_t"] = by_lines(G["hw"], G["hw_x"], G["hw_y"], want, pad_m=CR.PAD_M + 10)
    road_inputs(osm, want)
    return _swap(src, out, live, tiles, jobs, _relay)


def _whole(job):
    """One tile of the live archive built anew → as _relay."""
    tid, x, y, raw = job
    r = tile((x, y))
    gz = r[1] if r else raw  # (nothing there by today's sources: the live one stays)
    a, b = (json.loads(gzip.decompress(q)) for q in (raw, gz))
    n = lambda T: sum(len(r) // 2 for r in T["roads"])  # noqa: E731
    return tid, gz, dict(gz0=len(raw), gz=len(gz), pts0=n(a), pts=n(b), rows0=len(a["roads"]), rows=len(b["roads"]),
                         removed=[(x, y, *q) for q in r[2]["removed"]] if r else [])


def save_removed(path, gone):
    """[(x, y, *a row of replaced())] → the list with places."""
    from .game_country import to_lonlat
    q = np.array([v[:2] + v[3:5] for v in gone], float).reshape(-1, 4)
    lo, la = to_lonlat((q[:, 0] + .5) * SIDE + q[:, 2] / M, (q[:, 1] + .5) * SIDE - q[:, 3] / M)
    rows = [[v[2], round(float(a), 6), round(float(b), 6), v[5], v[9] if len(v) > 9 else "OSM house on its ground", *v[6:9]] for v, a, b in zip(gone, lo, la)]
    path.write_bytes(gzip.compress(json.dumps(dict(columns=["source", "lon", "lat", "m2", "reason", "osm", "osm_edited", "osm_m2"], rows=rows)).encode(), 9, mtime=0))


def _swap(src, out, live, tiles, jobs, one):
    """The live archive's `jobs` through `one`, beside its other `tiles` → (path, [stats per tile])."""
    from multiprocessing import get_context
    from pmtiles.reader import Reader
    from pmtiles.writer import Writer
    stats = []
    with get_context("fork").Pool(WORKERS) as pool:
        for tid, gz, st in pool.imap_unordered(one, jobs, chunksize=32):
            tiles.append((tid, gz))
            stats.append(st)
    tiles.sort()
    r = Reader(src)
    head, meta = r.header(), r.metadata()
    tmp = Path(out) if out else OUT_DIR / "relay.pmtiles.part"
    with open(tmp, "wb") as f:
        w = Writer(f)
        for tid, g in tiles:
            w.write_tile(tid, g)
        w.finalize({k: head[k] for k in ("tile_type", "tile_compression", "min_lon_e7", "min_lat_e7", "max_lon_e7", "max_lat_e7",
                                         "min_zoom", "max_zoom", "center_zoom", "center_lon_e7", "center_lat_e7")}, meta)
    if not out:
        sha = hashlib.sha256(tmp.read_bytes()).hexdigest()
        tmp = tmp.replace(OUT_DIR / f"vnciv_streets_{sha[:10]}.pmtiles")
    gone = sorted(q for st in stats for q in st.get("removed", ()))
    if gone:
        save_removed(tmp.with_suffix(".removed.json.gz"), gone)
        print(f"    {len(gone):,} outlines removed under another house of OSM: {tmp.with_suffix('.removed.json.gz').name}")
    s = lambda k: sum(q.get(k, 0) for q in stats)  # noqa: E731
    big = max((q["gz"] for q in stats), default=0)
    print(f"    {tmp.name}: {tmp.stat().st_size:,} bytes (live {(OUT_DIR / live).stat().st_size:,}); {len(jobs):,} tiles laid again: "
          f"{s('gz0'):,} → {s('gz'):,} bytes, road rows {s('rows0'):,} → {s('rows'):,}, points {s('pts0'):,} → {s('pts'):,}; "
          f"largest {big:,} (cap {MAX_GZ:,}), over it {sum(q['gz'] > MAX_GZ for q in stats)}")
    return tmp, stats


if __name__ == "__main__":
    import sys
    if sys.argv[1:2] in (["relay"], ["whole"]):  # relay|whole province|x0,y0,x1,y1|all [out.pmtiles]: the roads alone, or everything
        relay(None if sys.argv[2] == "all" else sys.argv[2], *sys.argv[3:], whole=sys.argv[1] == "whole")
    elif sys.argv[1:2] == ["part"]:  # part VN56 … | all: those provinces anew, a file each
        for c in sorted(squares()) if sys.argv[2:] == ["all"] else sys.argv[2:]:
            part(c)
    elif sys.argv[1:2] == ["join"]:  # join [VN56 …]: the live archive with the parts over it
        join(sys.argv[2:])
    else:
        build()
