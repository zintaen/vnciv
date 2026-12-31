"""The role-play country layer (G4): a continuous low-detail Vietnam between the city scenes, for the 3D mode's
train, coach and boat rides. Terrain (Copernicus GLO-90, ETOPO1 where no tile), land use per H3 res-9 cell (ESA
WorldCover + OpenStreetMap areas + the detailed grid's GHSL built-up share), roads, railways, rivers, canals,
coastline, ports, places and houses (OSM buildings + Microsoft footprints), cut into a quadtree of tiles over the
atlas map units and written as one PMTiles archive plus a small manifest.

    uv run python -m pipeline.build.game_country fetch     # the DEM tiles (~400 MB → data/raw/big/game_cop_dem_90/)
    uv run --group h3 python -m pipeline.build.game_country
        → web/dev/country/vnciv_country_<sha10>.pmtiles (gitignored) + web/data/game/country.json

Needs the detailed grid's inputs and cache (data/raw/big/, data/interim/h3/res9.npz: `pipeline build h3grid`).
Intermediate caches go to data/interim/country/ (delete them to re-read a source). Format: docs/DATA_CONTRACTS.md
"Role-play country layer"; client: web/js/ext/game/country.js.
"""
from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import json
import math
import os
import pickle
import struct
import time

import numpy as np

from .. import osm_fixes
from ..fetch import RAW, ROOT
from ..geo import UNIT, MapProjection
from .game_city import SHIFT, true_place
from .game_ground import ground_of
from ..hexgrid import HexGrid
from .world import FRAME, MARGIN, OFFSHORE_LON

BIG = RAW / "big"
DEM_DIR = BIG / "game_cop_dem_90"
INTERIM = ROOT / "data" / "interim" / "country"
OUT_DIR = ROOT / "web" / "dev" / "country"  # served by `pipeline serve` at /dev/country/ (the deploy drops web/dev)
MANIFEST = ROOT / "web" / "data" / "game" / "country.json"
PBF = BIG / "h3_osm_vietnam" / "vietnam-261127.osm.pbf"
OSM_DATE = "2026-11-27"
TILES_ORIGIN = "https://tiles.atlasvn.online"

WORLD = 16384.0          # map units of the z0 tile (as the H3 grid and the scenes)
G = 64                   # grid cells per tile side: (G+1)² height vertices, G² land-use cells
LEVELS = [5, 7, 9]       # tile sides 512, 128, 32 map units = 102.4, 25.6, 6.4 km; grid steps 1.6 km, 400 m, 100 m
DEM_POOL = {5: 16, 7: 4, 9: 1}  # GLO-90 block means (pixels) before sampling: ~1.5 km, ~370 m, 90 m
EPS = {5: 1.0, 7: 0.25, 9: 0.05}  # Douglas-Peucker tolerance (map units: 200 m, 50 m, 10 m)
MAX_TILE = 150_000       # gzip bytes per tile
MAX_HOUSES = 20_000      # houses per z9 tile before thinning
HOUSE_CELL_M = 25.0      # one house per 25 m square (OSM first, then Microsoft)
URBAN_BUILT = 0.25       # GHSL built-up share of a cell that makes it urban (world.json's URBAN_MIN_PCT)
RICE_MAX_ELEV = 50       # m (ext_living.RICE_MAX_ELEV): lowland cropland is drawn as rice paddies
WC_PX = 4500             # WorldCover pixels read per 3° tile (2.4″ ≈ 74 m, from the cloud-optimised overviews)
WC_URL = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{}_Map.tif"
COP_URL = "https://copernicus-dem-90m.s3.amazonaws.com/{0}/{0}.tif"
COP30_URL = "https://copernicus-dem-30m.s3.amazonaws.com/{0}/{0}.tif"
FINE_DIR = BIG / "game_cop_dem_30"
BARE_DIR = BIG / "game_fabdem_30"  # (CC BY-NC-SA: into the fine archive, which holds heights and nothing else, never into the country's, which holds OpenStreetMap's lines)
FINE_G = 256             # fine grid cells per z9 tile side (25 m): (FINE_G+1)² heights
FINE_CELLS = ["N22E103", "N22E104", "N21E103", "N21E104",  # 1° cells read by default: Sa Pa, Lào Cai, Mù Cang Chải, Yên Bái
              "N20E105", "N20E106", "N20E107", "N22E105", "N22E106", "N17E105", "N17E106"]  # the limestone: Ninh Bình, Hạ Long, Cao Bằng, Quảng Bình
MAGIC = b"VCT\x01"

# land-use classes: (id, key, name, colour, rule). The colours are the one ground palette of the atlas's 2.5D world and
# the role-play (owner 2026-12-06): the land in the 2D map's terrain tones, so the world cross-fades into the map at
# zoom 40 without a colour step; built-up a warm street grey (the role-play's rice stage overrides class 2 by season)
CLASSES = [
    (0, "sea", "Sea", "#3f7fa6", "No H3 land cell here and the terrain is at or below 0 m (or inside Vietnam's outline "
     "with no land cell): the sea, the reefs and banks inside the official outline."),
    (1, "water", "River, lake", "#4a8fb8", "WorldCover permanent water (80) is the most common pixel class of the cell."),
    (2, "rice", "Rice paddies", "#8fa86c", f"WorldCover cropland (40) is the most common class and the cell centre is "
     f"at most {RICE_MAX_ELEV} m high (GLO-90): the deltas and coastal plains, where cropland is mostly paddy "
     "(the rule of the atlas's rice layer)."),
    (3, "crop", "Fields", "#a4a676", f"WorldCover cropland (40) is the most common class, above {RICE_MAX_ELEV} m "
     "(maize, cassava, upland fields; perennial tree crops are often tree cover)."),
    (4, "forest", "Forest, tree crops", "#56744f", "WorldCover tree cover (10) is the most common class (coffee, rubber "
     "and cashew plantations and the deltas' orchards and coconut groves are often classed as tree cover)."),
    (5, "shrub", "Shrubland", "#6f8a5c", "WorldCover shrubland (20)."),
    (6, "grass", "Grassland", "#82996a", "WorldCover grassland (30), moss and lichen (100) or snow (70)."),
    (7, "urban", "Built-up", "#7a7060", f"GHSL built-up surface 2020 covers at least {URBAN_BUILT:.0%} of the cell, or "
     "WorldCover built-up (50) is its most common class (unless a class above applies)."),
    (8, "industry", "Industrial zone", "#8f8c8c", "Inside OpenStreetMap landuse=industrial areas (the most common "
     "class of the cell's pixels)."),
    (9, "aqua", "Aquaculture ponds", "#5e9fa0", "Inside OpenStreetMap landuse=aquaculture areas (most common class). "
     "Few ponds are mapped: most of the Mekong delta's shrimp ponds read as water or wetland in WorldCover."),
    (10, "salt", "Salt fields", "#d9d6cc", "Inside OpenStreetMap landuse=salt_pond areas (most common class)."),
    (11, "wetland", "Wetland", "#6a8a6a", "WorldCover herbaceous wetland (90)."),
    (12, "mangrove", "Mangrove", "#4b6e56", "WorldCover mangroves (95)."),
    (13, "bare", "Bare, sand, rock", "#b5a988", "WorldCover bare or sparse vegetation (60)."),
    (14, "abroad", "Outside Vietnam", "#8f9480", "Land outside Vietnam's outline (terrain above 0 m): no land use is "
     "given (the land-use sources are read for Vietnam only)."),
    (15, "land", "Land (no class)", "#8c9378", "Inside Vietnam's outline with terrain above 0 m but no WorldCover pixel "
     "in the cell."),
]
WC_TO_CLASS = {10: 4, 20: 5, 30: 6, 40: 3, 50: 7, 60: 13, 70: 6, 80: 1, 90: 11, 95: 12, 100: 6}
OSM_AREA = {"industrial": 8, "salt_pond": 10, "aquaculture": 9}  # burnt in this order: a later one wins
KEEP = (1, 8, 9, 10)  # a cell whose most common class is one of these keeps it (before the urban rule)

# lines: kind ids and what each level carries
LINE_KINDS = {1: "road", 2: "rail", 3: "river", 4: "canal", 5: "coast", 6: "bank"}  # (bank: a lake's or wide river's shore, land on the left as the coast's: lakes() lays it in z9 alone)
ROAD_CLS = {"motorway": 0, "trunk": 1, "primary": 2}
LEVEL_LINES = {5: {"road": (0, 1), "rail": True, "river": "world", "canal": False, "coast": True},
               7: {"road": (0, 1, 2), "rail": True, "river": "osm", "canal": False, "coast": True},
               9: {"road": (0, 1, 2), "rail": True, "river": "osm", "canal": True, "coast": True}}
LEVEL_POINTS = {5: {"city", "town", "port"}, 7: {"city", "town", "village", "port", "ferry"},
                9: {"city", "town", "village", "hamlet", "port", "ferry"}}
RAIL_SKIP_USAGE = {"industrial", "military"}  # game_travel.py

RULES = {
    "tiles": "A tile exists at z9 where Vietnam's outline (COD-AB 2025, rasterised at 0.002°) has a pixel or a rail "
             "or road leg of travel.json passes; z7 and z5 hold the parents of those tiles. No tile = open sea (or "
             "abroad, far from Vietnam): draw water at 0 m.",
    "terrain": "Heights (decimetres) at the (G+1)² grid vertices: Copernicus GLO-90 (a surface model: forests and "
               "buildings included, water flattened), block means of 16 × 16 (z5) or 4 × 4 (z7) pixels or the pixels "
               "themselves (z9), sampled bilinearly; where no GLO-90 tile was read (the sea, far abroad), and where "
               "GLO-90 is at or below 0 m while ETOPO1 is below 0 (the sea inside a GLO-90 tile), ETOPO1 (1 arc-minute, "
               "sea depth below 0). Sampled near a 1° tile edge the nearest row is used (up to 90 m off).",
    "landuse": "One class per H3 res-9 cell (about 0.1 km²): the most common class of its WorldCover 2021 pixels "
               f"(read at 2.4″ ≈ 74 m from the tiles' overviews) with OpenStreetMap landuse=industrial|aquaculture|"
               f"salt_pond areas burnt over the pixels; then the rules of each class (classes). A tile's G² cells "
               "take the class of the H3 cell under their centre (z9, 100 m), the most common of 4 × 4 such samples "
               "(z7) or of 4 × 4 samples 400 m apart (z5); ties go to the lower class id.",
    "roads": "OpenStreetMap highway=motorway|trunk (all levels) and primary (z7, z9); links and smaller roads are left "
             "out. attr: 0 motorway, 1 trunk, 2 primary.",
    "rail": "OpenStreetMap railway=rail without a service tag and not usage=industrial|military.",
    "rivers": "z5: the atlas's rivers (world.json: OpenStreetMap's notable rivers in Vietnam, Natural Earth abroad); "
              "z7, z9: OpenStreetMap waterway=river ways; z9 also waterway=canal. attr: the width tag in metres "
              "(0 = not tagged, capped at 255).",
    "coast": "OpenStreetMap natural=coastline (land on the left), with the Hoàng Sa and Trường Sa scenes' Overpass "
             "extract for those islands (its roads and buildings too: the Geofabrik extract leaves them out).",
    "occupied": "Hoàng Sa, Vietnam's archipelago under foreign occupation since 1974 (game_city.OCCUPIED): the tiles "
                "that touch the box of its islands in places.json plus 15 km carry occupied_since and occupier_built: "
                "their buildings and roads are " + "structures built by a foreign force during the occupation since 1974, "
                "as mapped in OpenStreetMap" + ". The client draws those houses plain grey and shows the sovereignty "
                "note over them; places there are not named (the extract has no Vietnamese name for them).",
    "flags": "1 bridge (bridge=* not no), 2 tunnel (tunnel=* not no), on roads and rail.",
    "simplify": "Douglas-Peucker at 200 m (z5), 50 m (z7), 10 m (z9); lines are cut at tile edges.",
    "points": "OpenStreetMap nodes place=city|town (z5+), village (z7+), hamlet (z9) with a name; ports = "
              "landuse=port, industrial=port or harbour=yes (node, or a way/area at its node mean; name "" when untagged); "
              "ferry = amenity=ferry_terminal (z7+).",
    "houses": "z9 only. OpenStreetMap building=* ways and Microsoft Global ML Building Footprints, one per 25 m "
              "square (OSM first): position = the outline's vertex mean, size = √area (m, capped at 255), angle = "
              "the longest edge's direction in degrees east of true north (map north differs by the grid convergence, a "
              "few degrees). Over 20,000 in a tile (cities): a hash-ordered subset is "
              "kept and the tile says how many it had. Heights are not given (the client chooses a house height).",
}


# --- tiles ------------------------------------------------------------------------------------------------------------
def side(z):
    return WORLD / 2 ** z


def tileset():
    """{z: sorted [(x, y)]}: z9 tiles of Vietnam's outline and of the rail/road legs of travel.json; parents above."""
    from .h3grid import vn_mask, to_map, VN_RES, VN_LON0, VN_LAT1
    m = vn_mask()
    r, c = np.nonzero(m)
    x, y = to_map(VN_LON0 + (c + .5) * VN_RES, VN_LAT1 - (r + .5) * VN_RES)
    s9 = side(9)
    t9 = set(zip((x // s9).astype(int).tolist(), (y // s9).astype(int).tolist()))
    for leg in json.loads((ROOT / "web/data/game/travel.json").read_text())["legs"]:
        if leg["mode"] in ("rail", "road"):
            for px, py in densify(leg["path"], 0.5):
                t9.add((int(px // s9), int(py // s9)))
    out = {9: t9}
    for z in (7, 5):
        f = 2 ** (9 - z)
        out[z] = {(a // f, b // f) for a, b in t9}
    return {z: sorted(v) for z, v in out.items()}


def densify(flat, step):
    """[x0, y0, x1, y1, …] → points every `step` map units (ends included)."""
    pts = list(zip(flat[0::2], flat[1::2]))
    out = [pts[0]]
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        n = max(1, math.ceil(math.hypot(bx - ax, by - ay) / step))
        out += [(ax + (bx - ax) * k / n, ay + (by - ay) * k / n) for k in range(1, n + 1)]
    return out


_PROJ = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)


def to_lonlat(x, y):
    """Map units (arrays) → lon, lat: the numpy form of MapProjection.inverse."""
    a = _PROJ._albers
    ax = (np.asarray(x, float) - MARGIN) / UNIT + FRAME["min_x"]
    ay = FRAME["max_y"] - (np.asarray(y, float) - MARGIN) / UNIT
    dy = a.rho0 - ay
    rho = np.hypot(ax, dy)
    th = np.arctan2(ax, dy)
    from ..geo import R_EARTH_KM
    s = (a.c - (rho * a.n / R_EARTH_KM) ** 2) / (2 * a.n)
    return np.degrees(a.lon0 + th / a.n), np.degrees(np.arcsin(np.clip(s, -1, 1)))


def grid_points(z, x, y, n, offset=0.5):
    """n × n points of tile z/x/y in map units (row 0 at the top): cell centres (offset 0.5) or, with n = G+1 and
    offset 0, the vertices."""
    s = side(z)
    step = s / (n - (0 if offset else 1))
    k = (np.arange(n) + offset) * step
    return np.meshgrid(x * s + k, y * s + k)


# --- the DEM ----------------------------------------------------------------------------------------------------------
def cop_name(lat, lon):
    return f"Copernicus_DSM_COG_30_{'N' if lat >= 0 else 'S'}{abs(lat):02d}_00_{'E' if lon >= 0 else 'W'}{abs(lon):03d}_00_DEM"


def cop_cells(tiles):
    """1° cells (lat, lon of the south-west corner) that the given z/x/y tiles touch (a 5 × 5 lattice per tile)."""
    out = set()
    for z, x, y in tiles:
        X, Y = grid_points(z, x, y, 5, 0)
        lon, lat = to_lonlat(X.ravel(), Y.ravel())
        out |= set(zip(np.floor(lat).astype(int).tolist(), np.floor(lon).astype(int).tolist()))
    return out


def fetch():
    from .. import fetch as F
    from ..sources_game_country import SOURCES
    s = SOURCES[0]
    for u, n in s["files"]:
        F.download(f"big/{s['id']}", u, n)
    have = set((DEM_DIR / "tileList.txt").read_text().split())
    ts = tileset()
    want = sorted(cop_cells([(7, x, y) for x, y in ts[7]]))
    names = [cop_name(a, b) for a, b in want if cop_name(a, b) in have]
    print(f"    {len(names)} GLO-90 tiles of {len(want)} 1° cells (no tile = sea)")
    for n in names:
        F.download(f"big/{s['id']}", COP_URL.format(n), f"{n}.tif")


def fine(cells=None):
    """The finer heights near the player: GLO-30 over the given 1° cells (default FINE_CELLS) sampled at the
    (FINE_G+1)² vertices of every z9 tile wholly inside them → web/dev/country/vnciv_fine_<sha10>.pmtiles (z9 tiles
    only) and country.json "fine". A tile is "VCF\x01", u8 z, u8 0, u16 FINE_G, u32 x, u32 y, then i16 height_dm
    [(FINE_G+1)²] (rows from the top) stored as each row's differences (the first value against 0; the client sums
    them back, wrapping in 16 bits). The client blends its outer cells to the tile's GLO-90 heights (no seams)."""
    import rasterio
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer
    from .. import fetch as F
    from ..sources_game_country import COP30_NOTICE, FABDEM_NOTICE
    want = cop_cells([(9, x, y) for x, y in tileset()[9]])
    listed = set((DEM_DIR / "tileList.txt").read_text().split())
    land = {c for c in want if cop_name(*c) in listed}
    bare = []
    arrs = {c: (np.zeros((2, 2), np.float32), c[1], c[0] + 1, 0.5) for c in want - land}  # (no tile there: the open sea)
    cells = [f"N{a:02d}E{b:03d}" for a, b in sorted(land)] if cells == ["all"] else cells or FINE_CELLS
    for c in cells:
        lat, lon = int(c[1:3]) * (1 if c[0] == "N" else -1), int(c[4:7]) * (1 if c[3] == "E" else -1)
        if (q := BARE_DIR / f"{c}.tif").exists():  # (forests and houses off: under a wood a road lay in a trench as deep as its trees are high)
            with rasterio.open(q) as r:
                a, tr = r.read(1).astype(np.float32), r.transform
            a[a < -500] = 0
            arrs[(lat, lon)] = (a, tr.c, tr.f, tr.a)
            bare.append(c)
            continue
        n = cop_name(lat, lon).replace("_COG_30_", "_COG_10_")
        p = F.download(f"big/{FINE_DIR.name}", COP30_URL.format(n), f"{n}.tif")
        with rasterio.open(ground_of(p)) as r:
            a = r.read(1).astype(np.float32)
            tr = r.transform
        a[~np.isfinite(a)] = 0
        arrs[(lat, lon)] = (a, tr.c, tr.f, tr.a)
    print(f"    {len(bare)} cells of FABDEM, without it: {sorted(set(cells) - set(bare))}, {len(want - land)} of open sea", flush=True)
    out = []
    for x, y in tileset()[9]:
        if not cop_cells([(9, x, y)]) <= set(arrs):
            continue
        X, Y = grid_points(9, x, y, FINE_G + 1, 0)
        lon, lat = to_lonlat(X.ravel(), Y.ravel())
        h = np.zeros(lon.size, np.float32)
        key = np.floor(lat).astype(int) * 1000 + np.floor(lon).astype(int)
        for k in np.unique(key):
            a, west, north, px = arrs[(int(k) // 1000, int(k) % 1000)]  # (Vietnam: north, east)
            m = key == k
            h[m] = bilinear(a, (lon[m] - west) / px - 0.5, (north - lat[m]) / px - 0.5)
        dm = np.clip(np.rint(h * 10), -32768, 32767).astype(np.int16).reshape(FINE_G + 1, FINE_G + 1)
        if not dm.any():
            continue  # (the open sea)
        d = np.diff(dm, axis=1, prepend=np.zeros((FINE_G + 1, 1), np.int16)).astype(np.int16)  # (wraps like the client)
        out.append((zxy_to_tileid(9, x, y), gzip.compress(struct.pack("<4sBBHII", b"VCF\x01", 9, 0, FINE_G, x, y)
                                                          + d.tobytes(), 9)))
    out.sort()
    note = (FABDEM_NOTICE + " " if bare else "") + COP30_NOTICE
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp = OUT_DIR / "fine.pmtiles.part"
    with open(tmp, "wb") as f:
        w = Writer(f)
        for tid, g in out:
            w.write_tile(tid, g)
        w.finalize({"tile_type": TileType.UNKNOWN, "tile_compression": Compression.GZIP, "min_lon_e7": int(102.1e7),
                    "min_lat_e7": int(6.9e7), "max_lon_e7": int(117.9e7), "max_lat_e7": int(23.4e7), "min_zoom": 9,
                    "max_zoom": 9, "center_zoom": 9, "center_lon_e7": int(106e7), "center_lat_e7": int(16e7)},
                   {"name": "vnciv role-play fine terrain", "format": "vcf", "attribution": note})
    data = tmp.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    name = f"vnciv_fine_{sha[:10]}.pmtiles"
    tmp.replace(OUT_DIR / name)
    man = json.loads(MANIFEST.read_text())
    man["fine"] = {"file": name, "url": f"{TILES_ORIGIN}/{name}", "dev_url": f"dev/country/{name}", "bytes": len(data),
                   "sha256": sha, "z": 9, "grid": FINE_G, "cells": sorted(cells), "tiles": len(out),
                   **({"made_from": BARE_DIR.name, "licence": "CC BY-NC-SA 4.0"} if bare else {"source": FINE_DIR.name}), "attribution": note,
                   "layout": fine.__doc__.split("A tile is ")[1].split(" The client")[0].replace("\n    ", " ")}
    if not bare and FINE_DIR.name not in man["sources"]:  # (FABDEM's own licence goes with its archive, not with this manifest: "made_from")
        man["sources"].append(FINE_DIR.name)
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    from ..street.level import follow
    follow()  # (level.json counts the squares of the live archives)
    print(f"    {name}: {len(data) / 1e6:.1f} MB, {len(out)} tiles over {len(cells)} cells")


NO_PADDY = [(109.117, 15.382, 6000)]  # (lon, lat, m) islands whose cropland is no paddy, though low: Lý Sơn (garlic and onions, 330 ha: tapchicongthuong.vn, baochinhphu.vn)


def isle_cells(x, y, _at={}):
    """The cells of z9 tile x, y that an island of the 2D map (islands2d.json) reaches into: 64 × 64 bool."""
    from rasterio.features import rasterize
    if not _at:
        doc = json.loads((ROOT / "web/data/islands2d.json").read_text())
        for i in doc["islands"]:
            p = np.array(i["p"], float).reshape(-1, 2).cumsum(0) / doc["q"] / side(9)
            for a in range(int(p[:, 0].min()), int(p[:, 0].max()) + 1):
                for b in range(int(p[:, 1].min()), int(p[:, 1].max()) + 1):
                    _at.setdefault((a, b), []).append(p)
    rings = [dict(type="Polygon", coordinates=[((p - (x, y)) * G).tolist()]) for p in _at.get((x, y), [])]
    return rasterize(rings, (G, G), all_touched=True) > 0 if rings else np.zeros((G, G), bool)


def reach(seed, where):
    """The cells of `where` that touch `seed`, or one another from there on (eight neighbours)."""
    got = np.zeros_like(where)
    while True:
        p = np.pad(got | seed, 1)
        new = where & np.any([p[1 + b:1 + b + G, 1 + a:1 + a + G] for a in (-1, 0, 1) for b in (-1, 0, 1)], 0)
        if (new == got).all():
            return got
        got = new


def our_sea(x, y):
    """Are the points (map units) in the sea of Hoàng Sa and Trường Sa? No other country's land lies in that box of the tiles: a cell "abroad" there is a bank of ours."""
    lon, lat = to_lonlat(x, y)
    return (lon > OFFSHORE_LON) & (lat < 17.5)


def at_border(x, y, _at={}):
    """The cells of z9 tile x, y within 5 km of the national land border (border2d_10.json): 64 × 64 bool."""
    if not _at:
        doc = json.loads((ROOT / "web/data/border2d_10.json").read_text())
        ring = np.array(doc["ring"], float).reshape(-1, 2).cumsum(0) / float(doc["q"]) / side(9) * G
        for i, j in doc["land"]:
            for a, b in zip(ring[i:j], ring[i + 1:j + 1]):
                for c in a + (b - a) * np.linspace(0, 1, 2 + int(np.hypot(*(b - a))))[:, None]:
                    for t in {(int(u // G), int(v // G)) for u in (c[0] - 50, c[0] + 50) for v in (c[1] - 50, c[1] + 50)}:
                        _at.setdefault(t, set()).add((int(c[0]) - t[0] * G, int(c[1]) - t[1] * G))
    q, w = np.meshgrid(np.arange(G), np.arange(G))
    return np.any([(q - a) ** 2 + (w - b) ** 2 <= 2500 for a, b in _at.get((x, y), [])] or [np.zeros((G, G), bool)], 0)


def not_abroad(d):
    """A z9 tile's cells marked "abroad" (14: land outside the national outline) that are ours: all of them in the sea of Hoàng Sa and Trường Sa, and on
    our coast and islands every spot of up to 64 cells (the outline is coarser than the shore there; the land behind the border comes in wide pieces; within 5 km of the land border nothing is
    ours by that but the islands)
    → (banks: no coastline, no island: sea; spots: land)."""
    cls, isle = d["cls"], isle_cells(d["x"], d["y"])
    coast, left = (d["kind"] == 5).any(), cls == 14
    x, y = (v.ravel() for v in grid_points(d["z"], d["x"], d["y"], 1))
    none = np.zeros((G, G), bool)
    if not left.any() or not (coast or isle.any() or our_sea(x, y)[0] or np.isin(cls, (0, 1, 14, 15)).all() and (cls == 0).any()):
        return none, none
    if not coast:
        return (left & ~isle, left & isle) if our_sea(x, y)[0] or np.isin(cls, (0, 1, 14, 15)).all() else (none, left & isle)
    spots = none.copy()
    while left.any():
        one = none.copy()
        one[tuple(np.argwhere(left)[0])] = True
        one |= reach(one, left)
        left = left & ~one
        if one.sum() <= 64:
            spots |= one
    if spots.any():
        spots &= ~at_border(d["x"], d["y"])
    return none, spots | (cls == 14) & isle


def nearest_land(cls, lost):
    """Fills the cells `lost` with the nearest land's class (sand where the tile has none)."""
    cls[lost] = 0
    land = np.argwhere((cls > 1) & (cls != 14))
    for r, c in np.argwhere(lost):
        cls[r, c] = cls[tuple(land[((land - (r, c)) ** 2).sum(1).argmin()])] if len(land) else 13
    return cls


def drowned(d, cls):
    """The other false banks of a z9 tile (relevel, release 2): sea cells of its new classes that still stand more than 0.5 m out of the water, in the sea of Hoàng Sa
    and Trường Sa and the southern shelf, where no coastline is mapped and no island of the 2D map lies."""
    x, y = (v.ravel() for v in grid_points(d["z"], d["x"], d["y"], 1))
    if (d["kind"] == 5).any() or not our_sea(x, y)[0]:
        return np.zeros((G, G), bool)
    h = d["h"]
    return (cls == 0) & (np.maximum.reduce([h[1:, 1:], h[1:, :-1], h[:-1, 1:], h[:-1, :-1]]) > 5) & ~isle_cells(d["x"], d["y"])


def ours_only(d):
    """Release 1's small mend: nothing but the class "abroad" where it is ours (not_abroad) is corrected."""
    cls = d["cls"].copy()
    banks, spots = not_abroad(d)
    cls[banks] = 0
    return nearest_land(cls, spots)


def shore_cells(d):
    """A z9 tile's classes with the shore where OpenStreetMap's coastline has it: they come by hexagons, and off a beach fields and houses
    grew up to 300 m out in the sea. A cell mostly at sea is sea, but not one with a house on its dry part; a sea cell on land takes the nearest
    land's class; an islet's rim is not a river. Where no coastline passes, water and nameless land off the coast are the sea, but for the islands of
    the 2D map. No cell of ours is "abroad" (not_abroad)."""
    from rasterio.features import rasterize
    from .game_fartiles import coast_sea
    cls = d["cls"].copy()
    x, y = (v.ravel() for v in grid_points(d["z"], d["x"], d["y"], 1))
    lon, lat = (float(v[0]) for v in to_lonlat(x, y))
    for a, b, r in NO_PADDY:
        if np.hypot((lon - a) * 111320 * np.cos(np.radians(b)), (lat - b) * 110574) < r:
            cls[cls == 2] = 3
    banks, lost = not_abroad(d)
    cls[banks] = 0
    q = [[coast_sea(d, i, j) for i in (0, 1)] for j in (0, 1)]
    if q[0][0] is None:
        if not (d["kind"] == 5).any() and (our_sea(x, y)[0] or (cls == 0).any() and np.isin(cls, (0, 1, 15)).all()):
            bare = np.isin(cls, (1, 15))
            lost = lost | bare & isle_cells(d["x"], d["y"])
            cls[bare] = 0
        return nearest_land(cls, lost)
    wet = np.block(q) > 127
    sea = np.block(q).reshape(64, 20, 64, 20).mean((1, 3)) > 127
    hx, hy = (d[k].astype(float) / 65535 for k in ("hx", "hy"))
    dry = ~wet[np.minimum(hy * 1280, 1279).astype(int), np.minimum(hx * 1280, 1279).astype(int)]
    sea[np.minimum(hy[dry] * 64, 63).astype(int), np.minimum(hx[dry] * 64, 63).astype(int)] = False
    lost = (lost | (cls == 0)) & ~sea
    cls[sea] = 0
    # an island's rim: water cells of a closed coastline that touch the sea
    at = np.r_[0, d["end"]]
    rings = [d["xy"][at[k]:at[k + 1]].astype(float) / 65535 * 64 for k in np.flatnonzero(d["kind"] == 5)]
    rings = [dict(type="Polygon", coordinates=[r.tolist()]) for r in rings if len(r) > 3 and np.allclose(r[0], r[-1])]
    if rings:
        lost |= reach(cls == 0, (rasterize(rings, (64, 64), all_touched=True) > 0) & (cls == 1))
    return nearest_land(cls, lost)


def sea_houses():
    """The houses of the live archive that lie in the sea by the coastline (country.js clearHouses draws none of them) → data/sea_houses.json: named one by one, in groups
    (200 m from house to house), the largest first. Groups of a sheltered bay are most likely rafts and stilt houses, which have no model yet; those round 13.53 N, 109.27 E (Sông Cầu) are nearly half of all."""
    from pmtiles.reader import MmapSource, all_tiles
    P = []
    for (z, x, y), b in all_tiles(MmapSource(open(OUT_DIR / json.loads(MANIFEST.read_text())["archive"]["file"], "rb"))):
        d = decode_tile(gzip.decompress(b)) if z == 9 else None
        if d and len(d["hx"]) and not d["cls"].all():
            i, j = (np.minimum(d[k] / 65535 * G, G - 1).astype(int) for k in ("hx", "hy"))
            P += [((x + a / 65535) * side(9), (y + b / 65535) * side(9), int(s)) for a, b, s in zip(*(d[k][d["cls"][j, i] == 0] for k in ("hx", "hy", "hsize")))]
    P, left, groups = np.array(P), set(range(len(P))), []
    while left:
        g, todo = [], [left.pop()]
        while todo:
            i = todo.pop()
            g.append(i)
            near = [j for j in left if np.hypot(*(P[j, :2] - P[i, :2])) < 0.2 * UNIT]
            left.difference_update(near)
            todo += near
        lon, lat = to_lonlat(P[g, 0], P[g, 1])
        groups.append(dict(n=len(g), at=[round(float(lon.mean()), 5), round(float(lat.mean()), 5)], houses=[[round(float(a), 5), round(float(b), 5), int(s)] for a, b, s in zip(lon, lat, P[g, 2])]))
    groups.sort(key=lambda q: (-q["n"], q["at"]))
    (ROOT / "data/sea_houses.json").write_text(json.dumps(dict(rule=" ".join(sea_houses.__doc__.split()), n=len(P), groups=groups), ensure_ascii=False, separators=(",", ":")).replace('{"n"', '\n{"n"') + "\n")
    print(len(P), "houses in", len(groups), "groups")


ROCK_KM2, ROCK_M = 0.005, 4  # an islet no larger, whose ground is no higher and bears no house, is a rock in the sea: rocks()


def rocks(T):
    """The islets of islands2d.json (by their number) that are bare rocks: up to ROCK_KM2, no house, no ground of the archive over ROCK_M there (T: {z9 tile: decode_tile}). On cells of 100 m and heights of 25 m each was
    a flat plate of six sides; the game stands boulders there instead (web/js/ext/game/shore.js)."""
    doc, out = json.loads((ROOT / "web/data/islands2d.json").read_text()), []
    for n, i in enumerate(doc["islands"]):
        if i["a"] > ROCK_KM2:
            continue
        p = np.array(i["p"], float).reshape(-1, 2).cumsum(0) / doc["q"] / side(9)
        (a, b), (c, d) = p.min(0), p.max(0)
        t = T.get((int((a + c) / 2), int((b + d) / 2)))
        if t is not None:
            u, v = (np.array([a, c]) - t["x"]) * G, (np.array([b, d]) - t["y"]) * G
            box = t["h"][max(0, int(v[0])):int(v[1]) + 2, max(0, int(u[0])):int(u[1]) + 2]
            hx, hy = t["hx"] / 65535 * G, t["hy"] / 65535 * G
            if (box.size and box.max() > 10 * ROCK_M) or ((hx >= u[0]) & (hx <= u[1]) & (hy >= v[0]) & (hy <= v[1])).any():
                continue
        out.append(n)
    return out


def isle_mend(C, up, extra, bare=()):
    """The islands' outlines (islands2d.json, and `extra` rings in map units with their class) against the 100 m cells C {z9 tile: 64 × 64} (up(x, y): the cells of a tile that has none of its own, cut from its
    parent, or None): an island's cells that the archive takes for sea or "abroad" get what WorldCover (74 m) sees there, or near by, else shrubs, bare ground offshore; and land that sticks to an island outside its
    outline, no more than twice its size, is sea: squares of 100 m stood round it in the water. C is mended in place → {tile: {class: cells}}. Cambodia's islands north of Phú Quốc stay "abroad". The islets `bare` (rocks) are sea: what stands there is no land."""
    from rasterio.features import rasterize
    doc, tiles, on, out, F = json.loads((ROOT / "web/data/islands2d.json").read_text()), {}, {}, {}, 4 * G
    rings = [(np.array(i["p"], float).reshape(-1, 2).cumsum(0) / doc["q"], None) for i in [doc["islands"][n] for n in bare] + [i for n, i in enumerate(doc["islands"]) if n not in set(bare)]] + extra  # (the rocks first: a cell one shares with an island is the island's, whose number is higher)
    for n, (p, _) in enumerate(rings):
        for a in range(int(p[:, 0].min() // side(9)), int(p[:, 0].max() // side(9)) + 1):
            for b in range(int(p[:, 1].min() // side(9)), int(p[:, 1].max() // side(9)) + 1):
                tiles.setdefault((a, b), []).append(n)
    def cells(x, y):
        if (x, y) not in C and (c := up(x, y)) is not None:
            C[x, y] = c
        return C.get((x, y))
    size = np.zeros(len(rings) + 1, int)
    for (x, y), L in tiles.items():  # (which island has a cell: any of its 16 texels of 25 m, as shore.js counts them)
        fine = rasterize([(dict(type="Polygon", coordinates=[((rings[n][0] / side(9) - (x, y)) * F).tolist()]), n + 1) for n in L], (F, F), dtype="int32")
        on[x, y] = fine.reshape(G, 4, G, 4).max((1, 3)); size += np.bincount(on[x, y].ravel(), minlength=len(size))
    def put(x, y, k, c):
        C[x, y].flat[k] = c; out.setdefault(f"{x}/{y}", {}).setdefault(int(c), []).append(int(k))
    seen, main = set(), set()  # (main: what a search gave up on, too large for an island's: whoever comes upon it later is of it)
    for (x, y), o in on.items():
        if cells(x, y) is None:
            continue
        for k in np.flatnonzero(o):  # land beside it that no outline has
            i, j, gang = x * G + k % G, y * G + k // G, []
            stack, most = [(i + a, j + b) for a in (-1, 0, 1) for b in (-1, 0, 1)], 2 * size[o.flat[k]] + 10
            while stack and len(gang) <= most:
                q = stack.pop(); t = (q[0] // G, q[1] // G); m = q[1] % G * G + q[0] % G
                if q in main:
                    most = -1
                if q in seen or (t in on and on[t].flat[m]) or cells(*t) is None or C[t].flat[m] < 2:
                    continue
                seen.add(q); gang.append((*t, m)); stack += [(q[0] + a, q[1] + b) for a in (-1, 0, 1) for b in (-1, 0, 1)]
            if len(gang) > most:
                main |= {(a * G + m % G, b * G + m // G) for a, b, m in gang}
            else:
                for q in gang:
                    put(*q, 0)
    foreign = {n for (x, y), o in on.items() if (x, y) in C for n in np.unique(o[(C[x, y] == 14) & (o > 0)]).tolist() if (q := to_lonlat(*rings[n - 1][0][:1].T)) and q[0][0] < 104.5 and q[1][0] > 10.3}
    wc = {(lon, lat): a for _, lon, lat, a in wc_tiles()}
    for (x, y), o in on.items():
        if (x, y) not in C:
            continue
        for k in np.flatnonzero((o > 0) & (o <= len(bare)) & ~np.isin(o, list(foreign)) & (C[x, y] > 0)):
            i, j = x * G + k % G, y * G + k // G
            if not any((i + a, j + b) in main for a in (-1, 0, 1) for b in (-1, 0, 1)):
                put(x, y, k, 0)
        for k in np.flatnonzero((o > len(bare)) & np.isin(C[x, y], (0, 14))):
            mx, my = (x + (k % G + .5) / G) * side(9), (y + (k // G + .5) / G) * side(9); (lon,), (lat,) = to_lonlat(np.array([mx]), np.array([my]))
            if o.flat[k] in foreign:
                continue
            c, a = rings[o.flat[k] - 1][1], wc.get((int(lon // 3 * 3), int(lat // 3 * 3)))
            if c is None:
                c, v, u = 13 if lon > 110.5 else 5, *((int((lat // 3 * 3 + 3 - lat) / 3 * WC_PX), int((lon % 3) / 3 * WC_PX)) if a is not None else (0, 0))
                for e in (0, 1, 3) if a is not None else ():
                    near = [WC_TO_CLASS[w] for w in a[max(0, v - e):v + e + 1, max(0, u - e):u + e + 1].ravel().tolist() if w not in (0, 50, 80)]
                    if near:
                        c = max(set(near), key=near.count); break
            put(x, y, k, c)
    return out


def beaches():
    """Where OpenStreetMap maps a beach or sand (natural=beach, sand, shoal) at the sea: the 100 m land cells of the live archive that such an area touches, or that lie beside a sea cell it touches, within
    200 m of the sea → web/data/game/beaches.json {z9 tile: cells by rows, each as the step from the one before}. The game lays sand there whatever the cell's class is (web/js/ext/game/shore.js).
    Where nothing is mapped the shore is inferred: `kinds` has the corners (tile x/y: its north-west one) of the near tiles by what their nearest coastal hex of water2d.json (ext_water2d.py) is made of: sand, dune
    or pebble (sand), mangrove or mud (mud), rock; neighbours share their corners, so no shore changes at a tile's edge. `cells`: {tile: {class: cells, stepped}} where the archive is wrong
    about an island (isle_mend); `rings`: the outline (map units) and class of the one islands2d.json lacks; `rocks`: the numbers there of the islets that are bare rocks."""
    import sqlite3
    from pmtiles.reader import MmapSource, all_tiles
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    from scipy.ndimage import binary_dilation, distance_transform_edt
    from .h3grid import to_map
    from .osm_full import STORE, dec
    db, C = sqlite3.connect(f"file:{STORE}?mode=ro", uri=True), {k[1:]: decode_tile(gzip.decompress(b)) for k, b in all_tiles(MmapSource(open(OUT_DIR / json.loads(MANIFEST.read_text())["archive"]["file"], "rb"))) if k[0] == 9}
    bare = rocks(C); C = {k: t["cls"].copy() for k, t in C.items()}
    far = {k: decode_tile(gzip.decompress(b))["cls"] for k, b in all_tiles(MmapSource(open(OUT_DIR / json.loads(MANIFEST.read_text())["archive"]["file"], "rb"))) if k[0] in (5, 7)}
    def up(x, y):  # (as country.js childOf cuts it)
        for z, f in ((7, 4), (5, 16)):
            if (c := far.get((z, x // f, y // f))) is not None:
                n = G // f; return c[y % f * n:(y % f + 1) * n, x % f * n:(x % f + 1) * n].repeat(f, 0).repeat(f, 1)
    ring = next(np.stack(to_map(*np.array(dec(g)[0]).T), 1) for (g,) in db.execute("SELECT geom FROM feat WHERE kind IN ('a', 'm') AND tags LIKE '%Cồn Ngang%' AND tags LIKE '%mangrove%'"))
    mend, wild = isle_mend(C, up, [(ring, 12)], bare), no_fields()
    for k, m in mend.items():
        on = wild.get(tuple(map(int, k.split("/"))), np.zeros((G, G), bool)).ravel()
        for c in (2, 3):
            if grass := [i for i in m.get(c, ()) if on[i]]:
                m[c] = [i for i in m[c] if not on[i]]
                m[6] = m.get(6, []) + grass
                if not m[c]:
                    del m[c]
    by, seen = {}, set()
    for tags, geom in db.execute("SELECT tags, geom FROM feat WHERE kind IN ('a', 'm') AND (tags LIKE '%beach%' OR tags LIKE '%sand%' OR tags LIKE '%shoal%')"):
        if json.loads(tags).get("natural") not in ("beach", "sand", "shoal") or geom in seen:
            continue
        seen.add(geom)
        rings = [np.stack(to_map(q[:, 0], q[:, 1]), 1) for q in map(np.array, dec(geom)) if len(q) > 2]
        if rings:
            lo, hi = (np.floor(f([f(r, axis=0) for r in rings], axis=0) / side(9)).astype(int) for f in (np.min, np.max))
            for x in range(lo[0], hi[0] + 1):
                for y in range(lo[1], hi[1] + 1):
                    by.setdefault((x, y), []).append({"type": "Polygon", "coordinates": [[(float(a), -float(b)) for a, b in np.vstack([r, r[:1]])] for r in rings]})
    out, none = {}, np.zeros((G, G), np.uint8)
    for (x, y), shapes in sorted(by.items()):
        if (x, y) not in C:
            continue
        c = np.block([[C.get((x + i, y + j), none) for i in (-1, 0, 1)] for j in (-1, 0, 1)])[G - 3:2 * G + 3, G - 3:2 * G + 3]
        t = rasterize([(q, 1) for q in shapes], (G + 6, G + 6), transform=from_origin(x * side(9) - 3 * side(9) / G, -(y * side(9) - 3 * side(9) / G), side(9) / G, side(9) / G), all_touched=True).astype(bool)
        on = ((t | binary_dilation(t & (c == 0), np.ones((3, 3)))) & (c > 1) & (distance_transform_edt(c > 0) <= 2))[3:-3, 3:-3]
        if on.any():
            out[f"{x}/{y}"] = np.diff(np.flatnonzero(on), prepend=0).tolist()
    from ..hexgrid import HexGrid
    web = MANIFEST.parent.parent
    grid, coast, kinds, near = HexGrid(**json.loads((web / "world.json").read_text())["grid"]), json.loads((web / "water2d.json").read_text())["coast"], dict(sand=[], mud=[], rock=[]), set()
    at = np.array([grid.center(*grid.col_row(i)) for i in coast["cells"]])
    for (x, y), c in C.items():
        if (c == 0).any() and (c > 1).any():
            near |= {(x + i, y + j) for i in (0, 1) for j in (0, 1)}
    for x, y in sorted(near):
        d = np.hypot(*(at - np.array([x, y]) * side(9)).T)
        if d.min() < 3 * grid.radius and (k := coast["kind"][int(d.argmin())]) < 6:
            kinds["sand" if k < 3 else "rock" if k == 3 else "mud"].append(f"{x}/{y}")
    MANIFEST.with_name("beaches.json").write_text(json.dumps(dict(version=1, rule=" ".join(beaches.__doc__.split()), source="© OpenStreetMap contributors, ODbL 1.0 (natural=beach, sand, shoal)", sources=["h3_osm_vietnam", "worldcover", "gmw_v3"], tiles=out, kinds=kinds, cells={k: {c: np.diff(np.sort(v), prepend=0).tolist() for c, v in m.items()} for k, m in sorted(mend.items())}, rings=[dict(c=12, r=ring.round(3).ravel().tolist())], rocks=bare), ensure_ascii=False, separators=(",", ":")) + "\n")
    print(len(bare), "rocks,", len(seen), "areas,", sum(map(len, out.values())), "cells in", len(out), "tiles;", {k: len(v) for k, v in kinds.items()}, "islands: cells to sea", sum(len(m.get(0, [])) for m in mend.values()), "to land", sum(len(v) for m in mend.values() for c, v in m.items() if c), "in", len(mend), "tiles")


POND_DM, POND_KM = 60, 0.4  # ponds lie on low ground (dm); a water area with no kind given is a pond up to this size
POND_KINDS = {"pond", "fish_pond", "fishpond", "aquaculture", "basin", "wastewater", "pool", "salt_pool"}


def mapped_water(tags=False):
    """OpenStreetMap's rivers, lakes, reservoirs and lagoons (areas: natural=water, waterway=riverbank; no ponds, but those named Hồ, a lake) by the z9 tile they touch → {(x, y): [polygon, y negated]}; its rice fields under (x, y, "rice"); tags: [(polygon, its tags)]."""
    import sqlite3
    from .h3grid import to_map
    from .osm_full import STORE, dec
    by, seen = {}, set()
    for told, geom in sqlite3.connect(f"file:{STORE}?mode=ro", uri=True).execute("SELECT tags, geom FROM feat WHERE kind IN ('a', 'm') AND (tags LIKE '%water%' OR tags LIKE '%riverbank%' OR tags LIKE '%rice%')"):
        t = json.loads(told)
        rice, lake = t.get("crop") == "rice", str(t.get("name", "")).startswith("Hồ ")
        if geom in seen or not (rice or t.get("natural") == "water" or t.get("waterway") == "riverbank") or (t.get("water") in POND_KINDS and not lake) or t.get("landuse") in OSM_AREA:
            continue
        seen.add(geom)
        rings = [np.stack(to_map(q[:, 0], q[:, 1]), 1) for q in map(np.array, dec(geom)) if len(q) > 2]
        if not rings or (not t.get("water") and not lake and t.get("natural") == "water" and np.ptp(np.vstack(rings), 0).max() / UNIT < POND_KM):
            continue
        lo, hi = (np.floor(f(np.vstack(rings), axis=0) / side(9)).astype(int) for f in (np.min, np.max))
        q = {"type": "Polygon", "coordinates": [[(float(a), -float(b)) for a, b in np.vstack([r, r[:1]])] for r in rings]}
        for x in range(lo[0], hi[0] + 1):
            for y in range(lo[1], hi[1] + 1):
                by.setdefault((x, y, "rice") if rice else (x, y), []).append((q, t) if tags else q)
    return by


def ponds(water=None):
    """→ mend(d): a z9 tile's classes with the shrimp and fish ponds as such (9). WorldCover sees only water in them, and whole districts of the deltas lay under a lake (class 1). A cell of water on ground up to POND_DM
    that no mapped river, lake or lagoon touches, that no mapped river's line runs through and that does not lie at the sea is ponds; where the map has rice, or amid more rice than water, a flooded field: rice.
    Before that a cell of water with a house in it, less than half of it mapped water and no river's or canal's line through it, is what most land round it is (none: ponds, else 7). A house on a mapped river stands over water."""
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    water = mapped_water() if water is None else water

    def mend(d):
        c, w = d["cls"].copy(), d["cls"] == 1
        if not w.any():
            return c
        wet, most, runs, s, S = np.zeros((G, G), bool), np.zeros((G, G), bool), np.zeros((G, G), int), 0, side(9)
        rice = np.zeros((G, G), bool)
        on = lambda n, L, **k: rasterize([(q, 1) for q in L], (n, n), transform=from_origin(d["x"] * S, -d["y"] * S, S / n, S / n), **k)
        if L := water.get((d["x"], d["y"])):
            wet |= on(G, L, all_touched=True).astype(bool)
            most |= on(5 * G, L).reshape(G, 5, G, 5).sum((1, 3)) >= 12.5
        if L := water.get((d["x"], d["y"], "rice")):
            rice |= on(G, L).astype(bool)
        about = lambda m: np.lib.stride_tricks.sliding_window_view(np.pad(m, 3, mode="edge"), (7, 7)).sum((2, 3))
        rice |= about(d["cls"] == 2) > about(w | (d["cls"] == 9))
        for k, e in zip(d["kind"], d["end"]):
            if k in (3, 4):
                p = d["xy"][s:e].astype(float) / 65535 * G
                for a, b in zip(p[:-1], p[1:]):
                    q = np.minimum(np.linspace(a, b, int(np.abs(b - a).max() * 3) + 2), G - 1).astype(int)
                    runs[q[:, 1], q[:, 0]] |= int(k)
            s = e
        low = np.maximum.reduce([d["h"][1:, 1:], d["h"][1:, :-1], d["h"][:-1, 1:], d["h"][:-1, :-1]]) <= POND_DM
        q = np.pad(d["cls"] == 0, 1)
        sea = np.any([q[1 + j:G + 1 + j, 1 + i:G + 1 + i] for j in (-1, 0, 1) for i in (-1, 0, 1)], 0)
        q = w & low & ~wet & (runs & 3 != 3) & ~sea
        c[q] = np.where(rice, 2, 9)[q]
        for i, j in {(int(x) * G // 65535, int(y) * G // 65535) for x, y in zip(d["hx"], d["hy"])}:
            if i < G and j < G and w[j, i] and not most[j, i] and not runs[j, i]:
                n = np.bincount(d["cls"][max(j - 1, 0):j + 2, max(i - 1, 0):i + 2].ravel(), minlength=16) * ~np.isin(np.arange(16), (0, 1, 9, 14))
                c[j, i] = n.argmax() if n.any() else max(c[j, i], 7)
        return c
    return mend


def shrimp(cls=None):
    """→ mend(d): amid ponds the land cover's fields are ponds too (9): where within 2 km ponds are SHRIMP and more of ponds and fields together. Measured in Sentinel-2's colours on 61 tiles (130,000 cells): from there on
    those "fields" look as the ponds beside them do (green 12 over grey, light 70), real rice country does not (green 17); between, they are of both kinds."""
    from scipy.ndimage import uniform_filter
    if cls is None:
        from pmtiles.reader import MmapSource, all_tiles
        with open(OUT_DIR / json.loads(MANIFEST.read_text())["archive"]["file"], "rb") as f:
            cls = {(x, y): decode_tile(gzip.decompress(b))["cls"] for (z, x, y), b in all_tiles(MmapSource(f)) if z == 9}
    none = np.zeros((G, G), np.uint8)

    def mend(d):
        c = d["cls"].copy()
        if (c == 2).any():
            big = np.block([[cls.get((d["x"] + i, d["y"] + j), none) for i in (-1, 0, 1)] for j in (-1, 0, 1)])
            p, r = (uniform_filter(np.isin(big, w).astype(float), 41)[G:2 * G, G:2 * G] for w in ((9, 11), (2, 3)))
            c[(c == 2) & (p > 1e-3) & (p >= SHRIMP * (p + r))] = 9
        return c
    return mend


SHRIMP = 0.4
ISLE_KM2 = 5  # an island up to this size has fields only where OpenStreetMap maps farmland on it
FARMLAND = {"farmland", "farm", "orchard", "plant_nursery", "greenhouse_horticulture"}


def no_fields():
    """The cells of the small islands (islands2d.json, up to ISLE_KM2) that no mapped farmland touches → {z9 tile: 64 × 64 bool}: the satellite's rice and crops there are dry grass seen between rocks."""
    import sqlite3
    from rasterio.features import rasterize
    from .h3grid import to_map
    from .osm_full import STORE, dec
    farms = []
    for told, geom in sqlite3.connect(f"file:{STORE}?mode=ro", uri=True).execute("SELECT tags, geom FROM feat WHERE kind IN ('a', 'm') AND (tags LIKE '%farm%' OR tags LIKE '%orchard%' OR tags LIKE '%nursery%' OR tags LIKE '%horticulture%')"):
        if json.loads(told).get("landuse") in FARMLAND:
            q = np.vstack([np.array(r) for r in dec(geom)])
            m = np.stack(to_map(q[:, 0], q[:, 1]), 1)
            farms.append((*m.min(0), *m.max(0)))
    farms, doc, by = np.array(farms), json.loads((ROOT / "web/data/islands2d.json").read_text()), {}
    for i in doc["islands"]:
        p = np.array(i["p"], float).reshape(-1, 2).cumsum(0) / doc["q"]
        (x, y), (u, v), q = p.min(0), p.max(0), np.roll(p, -1, 0)
        if abs((p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum()) / 2 > ISLE_KM2 * UNIT ** 2 or ((farms[:, 0] < u) & (farms[:, 2] > x) & (farms[:, 1] < v) & (farms[:, 3] > y)).any():
            continue
        for a in range(int(x // side(9)), int(u // side(9)) + 1):
            for b in range(int(y // side(9)), int(v // side(9)) + 1):
                by.setdefault((a, b), []).append(dict(type="Polygon", coordinates=[((p / side(9) - (a, b)) * G).tolist()]))
    return {k: rasterize(L, (G, G), all_touched=True) > 0 for k, L in by.items()}


BANK_KM2, BANK_W, BANK_EPS = 0.05, 80, 4  # shore lines for water from 5 ha up and at least so wide (m), true to so many m


def banks(waters, sea, want):
    """The shore of the lakes and wide rivers `waters` (polygons, y negated) as lines with the land on their left → {z9 tile of `want`: [n × 2 uint16]}. What touches is one water (a river is mapped in pieces), and
    where it meets the sea (sea(points) → bool, 60 m outside the line) it has no shore. Tile by tile: the country's rivers in one piece have 640,000 corners."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    from shapely import STRtree, area, box, clip_by_rect, make_valid
    from shapely.geometry import shape
    from shapely.ops import unary_union
    m, S, whole = UNIT / 1000, side(9), lambda g: make_valid(g).buffer(0)
    A = np.array([whole(shape(q)) for q in waters], object)
    i, k = STRtree(A).query(A, "intersects")
    who = connected_components(coo_matrix((np.ones(len(i)), (i, k)), (len(A), len(A))))[1]
    A = A[np.bincount(who, area(A))[who] >= BANK_KM2 * UNIT ** 2]
    tree, out = STRtree(A), {}
    for x, y in want:
        b = (x * S - 1, -(y + 1) * S - 1, (x + 1) * S + 1, -y * S + 1)
        if not len(near := tree.query(box(*b))):
            continue
        u = whole(unary_union([whole(clip_by_rect(a, *b)) for a in A[near]]).simplify(0.5 * m).buffer(1 * m, quad_segs=2))
        u = whole(u.buffer(-(BANK_W / 2) * m, quad_segs=2).buffer((BANK_W / 2 + 6) * m, quad_segs=2)).intersection(whole(u.buffer(-1 * m, quad_segs=2)), grid_size=0.2 * m).simplify(BANK_EPS * m)
        lines, inner = [], box(*b).buffer(-m)
        for g in getattr(u, "geoms", [u]):
            if g.geom_type != "Polygon" or g.area < BANK_KM2 * UNIT ** 2 and g.within(inner):
                continue
            for ring, turn in [(g.exterior, False), *((r, True) for r in g.interiors)]:
                q = np.array(ring.coords)
                q = (q if ring.is_ccw == turn else q[::-1]) * (1, -1)  # (the water on the right: an outline runs clockwise on the map, an island's the other way)
                if abs(((q[:-1, 0] * q[1:, 1]) - (q[1:, 0] * q[:-1, 1])).sum()) / 2 < 0.002 * UNIT ** 2:
                    continue
                p, d = (q[:-1] + q[1:]) / 2, np.diff(q, axis=0)
                d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
                dry = ~sea(p + np.stack([d[:, 1], -d[:, 0]], 1) * 60 * m)
                lines += [(6, 0, 0, q[r[0]:r[-1] + 2]) for r in np.split(np.arange(len(p)), np.flatnonzero(np.diff(dry)) + 1) if dry[r[0]]]
        if L := tile_lines(9, lines, {(x, y)}).get((x, y)):
            out[x, y] = [q for *_, q in L]
    return out


def with_banks(head, rest, lines):
    """A tile's bytes (head: its 32 bytes; rest: from the classes on) with the banks [n × 2 uint16] in place of those it had."""
    z, g, o, x, y, nl, npt, nh, nj = struct.unpack_from("<BBHIIIIII", head, 4)
    p, n = g * g, 3 * nl
    k, end = np.frombuffer(rest, "u1", n, p).reshape(3, nl), np.frombuffer(rest, "<u4", nl, p + n)
    xy = np.frombuffer(rest, "<u2", 2 * npt, p + n + 4 * nl).reshape(-1, 2)
    old = [(k[:, i], xy[a:b]) for i, (a, b) in enumerate(zip([0, *end[:-1]], end)) if k[0, i] != 6] + [(np.array([6, 0, 0], "u1"), q) for q in lines]
    pts = np.concatenate([q for _, q in old]) if old else np.zeros((0, 2), "<u2")
    return (head[:4] + struct.pack("<BBHIIIIII", z, g, o, x, y, len(old), len(pts), nh, nj),
            rest[:p] + b"".join(bytes(int(c[i]) for c, _ in old) for i in range(3)) + np.cumsum([len(q) for _, q in old], dtype=np.int64).astype("<u4").tobytes()
            + pts.astype("<u2").tobytes() + rest[p + n + 4 * nl + 4 * npt:])


LAKES, RUNNING = {"reservoir", "lake", "oxbow", "moat", "lake;pond"}, ("sông", "suối", "kênh", "kinh", "rạch", "khe", "ngòi", "mương", "cửa")
DRY = ("intermittent", "seasonal", "disused", "abandoned", "proposed", "planned", "construction")


def lake_level(shore):
    """The water's height (dm) of a lake by the ground's along its shore, and how far that ground spreads (the middle 60 %). A dam younger than the heights leaves a valley inside the outline: the shore alone knows the level."""
    a, b, c = np.percentile(shore, (20, 50, 80))
    return int(round(b)), c - a


def lakes():
    """→ (mend(d), bed(d), shores {z9 tile: [n × 2 uint16]}): what OpenStreetMap maps as water wins over the satellite's class, for many a reservoir is younger (Hồ Sông Cái was wood and grass): a cell at least half in it is water (1), sea, ponds, salt and foreign land
    excepted, and a lake's bed is level at its shore's height, so that no lake lies on a slope: every corner of its cells and every corner in its outline. Rivers, lagoons, what the tide moves and what has no kind and no level shore keep their
    ground and are water only where a cell is level (2 m). Left out: what dries up, is planned or gone (DRY), ponds and basins (mapped_water); a lake's islands are holes in it. And fields on small islands become grass (no_fields). shores: banks(), for the 100 m cells alone made every shore a stair."""
    from pmtiles.reader import MmapSource, all_tiles
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    S, by, seen, of, wild = side(9), {}, {}, mapped_water(tags=True), no_fields()
    T = {(x, y): decode_tile(gzip.decompress(b)) for (z, x, y), b in all_tiles(MmapSource(open(OUT_DIR / json.loads(MANIFEST.read_text())["archive"]["file"], "rb"))) if z == 9}
    H = {k: t["h"] for k, t in T.items()}
    out = dict(lake=0, river=0, dry=0, sloping=0)
    for k, L in of.items():
        if len(k) > 2:
            continue
        for q, t in L:
            if id(q) not in seen:
                n = str(t.get("name", "")).lower()
                if any(t.get(d, "no") != "no" for d in DRY):
                    seen[id(q)] = None
                    out["dry"] += 1
                    continue
                level, kind = None, t.get("water")
                if t.get("tidal", "no") == "no" and (kind in LAKES or not kind and t.get("natural") == "water" and not n.startswith(RUNNING)):
                    pts = np.vstack([densify((np.array(r) * (1, -1)).ravel().tolist(), 0.5) for r in q["coordinates"]])
                    z = [bilinear(H[c], *((pts[m] / S - c) * G).T) for c in map(tuple, np.unique(np.floor(pts / S).astype(int), axis=0)) if c in H and (m := (np.floor(pts / S).astype(int) == c).all(1)).any()]
                    if z and (z := np.concatenate(z)).size > 7:
                        level, spread = lake_level(z)
                        if level < 5 or (kind not in LAKES and not n.startswith("hồ ") and spread > 60):
                            level, out["sloping"] = None, out["sloping"] + 1
                out["lake" if level is not None else "river"] += 1
                seen[id(q)] = (len(seen) + 1, q, level)
            if seen[id(q)]:
                by.setdefault(k, []).append(seen[id(q)])
    print("mapped waters:", out)

    def at_sea(p):
        c, on = np.floor(p / S * G).astype(int), np.zeros(len(p), bool)
        for k in map(tuple, np.unique(c // G, axis=0)):
            m = (c // G == k).all(1)
            on[m] = T[k]["cls"][c[m, 1] % G, c[m, 0] % G] == 0 if k in T else True
        return on
    shores = banks([v[1] for v in seen.values() if v], at_sea, T)
    print("shore lines:", sum(map(len, shores.values())), "pieces,", sum(len(q) for L in shores.values() for q in L), "points in", len(shores), "tiles")

    def about(d):  # (with one cell of the neighbours, so that both sides of a tile's edge get the same corners)
        L = {i: (q, v) for a in (-1, 0, 1) for b in (-1, 0, 1) for i, q, v in by.get((d["x"] + a, d["y"] + b), ())}
        if not L:
            return None
        N, u, w0, n0 = G + 2, S / G, d["x"] * S - S / G, -d["y"] * S + S / G
        r = rasterize([(q, i) for i, (q, v) in L.items()], (5 * N, 5 * N), transform=from_origin(w0, n0, u / 5, u / 5), dtype="int32").reshape(N, 5, N, 5).transpose(0, 2, 1, 3).reshape(N, N, 25)
        who = np.sort(r, 2)[:, :, 12]  # (the middle one of 25 points: 0, or the lake that half the cell lies in)
        who = np.where((r > 0).sum(2) >= 13, np.where(who > 0, who, r.max(2)), 0)
        v = np.full(max(L) + 1, -1)
        for i, (_, h) in L.items():
            v[i] = -1 if h is None else h
        corner = rasterize([(q, i) for i, (q, h) in L.items() if h is not None] or [({"type": "Point", "coordinates": (w0 - 9, n0 + 9)}, 1)], (G + 1, G + 1), transform=from_origin(w0 + u / 2, n0 - u / 2, u, u), dtype="int32")
        return who, v, corner, (r > 0).sum(2)

    def mend(d):
        c = d["cls"].copy()
        if a := about(d):
            who, v, _, share = a
            q, h = who[1:-1, 1:-1], d["h"]
            k = np.stack([h[1:, 1:], h[1:, :-1], h[:-1, 1:], h[:-1, :-1]])
            home = np.zeros((G, G), bool)
            home[np.minimum(d["hy"].astype(int) * G // 65535, G - 1), np.minimum(d["hx"].astype(int) * G // 65535, G - 1)] = True
            c[(q > 0) & ((v[q] >= 0) | (np.ptp(k, 0) <= 20)) & ~np.isin(c, (0, 9, 10, 14)) & ~(home & (share[1:-1, 1:-1] < 23))] = 1  # (a house on the shore keeps its cell; one in the middle of a lake was there before the dam)
        if (m := wild.get((d["x"], d["y"]))) is not None:
            c[m & np.isin(c, (2, 3))] = 6
        return c

    def bed(d):
        if not (a := about(d)):
            return None
        who, v, corner, _ = a
        q = np.where(who > 0, v[who], -1)
        b = np.maximum.reduce([q[1:, 1:], q[1:, :-1], q[:-1, 1:], q[:-1, :-1]])
        return np.where(b >= 0, b, np.where(corner > 0, v[corner], -1))
    return mend, bed, shores


def sink(h, bank, land):
    """The heights (dm) of a tile with the false banks taken down to 2 m under the sea (the sea's sheet lies 0.6 m under 0): every corner of a
    cell of `bank`, none that a cell of `land` touches. Both are (G + 2)²: with the neighbour tiles' cells, so that no crack opens between them."""
    near = lambda c: c[1:, 1:] | c[1:, :-1] | c[:-1, 1:] | c[:-1, :-1]
    return np.where(near(bank) & ~near(land), np.minimum(h, -20), h)


def relevel(heights=True, mend=shore_cells, bed=None, shores=None):
    """The archive's heights sampled again from today's Dem and the shore's cells by the coastline (shore_cells), all else in the tiles as it is: after a change of the ground alone
    (game_ground.py) minutes instead of build()'s half hour (heights=False, command "shore": the shore alone, no terrain files needed) → a new archive beside the old one, named in country.json."""
    from pmtiles.reader import MmapSource, Reader, all_tiles
    from pmtiles.tile import zxy_to_tileid
    from pmtiles.writer import Writer
    man, dem, at = json.loads(MANIFEST.read_text()), Dem() if heights else None, 32
    src, n, out = MmapSource(open(OUT_DIR / man["archive"]["file"], "rb")), 2 * (G + 1) ** 2, []
    big = moved = 0
    parts, near, bank, ours, isle, turned, beds = {}, {}, {}, {}, {}, {}, {}  # (isle: inside an island's outline on the 2D map no ground goes down, its lagoon's edge neither)
    for (z, x, y), b in all_tiles(src):
        raw = gzip.decompress(b)
        h, rest = raw[at:at + n], raw[at + n:]
        if heights:
            lon, lat = to_lonlat(*(v.ravel() for v in grid_points(z, x, y, G + 1, 0)))
            h = np.clip(np.rint(dem.sample(lon, lat, DEM_POOL[z]) * 10), -32768, 32767).astype("<i2").tobytes()
        if z == 9:
            d = decode_tile(raw)
            c = near[(z, x, y)] = mend(d)
            isle[(z, x, y)] = isle_cells(x, y)
            turned[(z, x, y)] = c != d["cls"]
            if bed and (b := bed(d)) is not None:
                beds[(z, x, y)], h = b, np.where(b >= 0, b, np.frombuffer(h, "<i2").reshape(G + 1, G + 1)).astype("<i2").tobytes()
            bank[(z, x, y)] = (np.frombuffer(rest[:G * G], np.uint8).reshape(G, G) == 14) & (c == 0)
            ours[(z, x, y)] = (np.frombuffer(rest[:G * G], np.uint8).reshape(G, G) == 14) & (c != 14)
            if mend is shore_cells:
                bank[(z, x, y)] |= drowned(d, c)
            rest = c.tobytes() + rest[c.size:]
            if shores is not None:
                first, rest = with_banks(raw[:at], rest, shores.get((x, y), []))
                raw = first + raw[at:]
        parts[(z, x, y)] = raw[:at] + h, rest
    for (z, x, y), (head, rest) in sorted(parts.items(), key=lambda t: -t[0][0]):
        if z < 9:  # (a z7 tile's classes are the modes of its children's, as build() makes them: the moved shore too; a cell "abroad" takes them in every tile)
            c, q = np.frombuffer(rest[:G * G], np.uint8).reshape(G, G).copy(), G // 4
            old, low = c.copy(), np.zeros((G, G), bool)
            for j in range(4):
                for i in range(4):
                    if (k := near.get((z + 2, x * 4 + i, y * 4 + j))) is not None:
                        at7 = np.s_[j * q:(j + 1) * q, i * q:(i + 1) * q]
                        now = block_mode(k, 4)
                        low[at7] = bank[(z + 2, x * 4 + i, y * 4 + j)].reshape(q, 4, q, 4).any((1, 3)) & (mend is shore_cells)
                        c[at7] = now if mend is shore_cells and z == 7 else np.where(((c[at7] == 14) & ours[(z + 2, x * 4 + i, y * 4 + j)].reshape(q, 4, q, 4).any((1, 3))) | turned[(z + 2, x * 4 + i, y * 4 + j)].reshape(q, 4, q, 4).any((1, 3)), now, c[at7])
            c[our_sea(*(v.ravel() for v in grid_points(z, x, y, G))).reshape(G, G) & np.isin(c, (1, 14, 15) if mend is shore_cells else (14,))] = 0
            if kids := [(i, j, b) for j in range(4) for i in range(4) if (b := beds.get((z + 2, x * 4 + i, y * 4 + j))) is not None]:  # (a far level's corner is a near one's)
                b = beds[(z, x, y)] = np.full((G + 1, G + 1), -1)
                for i, j, k in kids:
                    b[j * q:(j + 1) * q + 1, i * q:(i + 1) * q + 1] = np.maximum(b[j * q:(j + 1) * q + 1, i * q:(i + 1) * q + 1], k[::4, ::4])
                head = head[:at] + np.where(b >= 0, b, np.frombuffer(head[at:], "<i2").reshape(G + 1, G + 1)).astype("<i2").tobytes()
            near[(z, x, y)], bank[(z, x, y)] = c, ((old == 14) | low) & (c == 0)
            ours[(z, x, y)] = (old == 14) & (c != 14)
            turned[(z, x, y)] = c != old
            moved += (c != old).any()
            parts[(z, x, y)] = head, c.tobytes() + rest[G * G:]
    around = lambda of, z, x, y, no: np.block([[of.get((z, x + i, y + j), no) for i in (-1, 0, 1)] for j in (-1, 0, 1)])[G - 1:2 * G + 1, G - 1:2 * G + 1]
    for (z, x, y), (head, rest) in parts.items():
        if (b := around(bank, z, x, y, np.zeros((G, G), bool))).any():
            h = sink(np.frombuffer(head[at:], "<i2").reshape(G + 1, G + 1), b, (around(near, z, x, y, np.zeros((G, G), np.uint8)) > 1) | around(isle, z, x, y, np.zeros((G, G), bool)))
            head = head[:at] + h.astype("<i2").tobytes()
        g = gzip.compress(head + rest, 9, mtime=0)
        big = max(big, len(g))
        out.append((zxy_to_tileid(z, x, y), g))
    out.sort()
    r = Reader(src)
    head, tmp = r.header(), OUT_DIR / "relevel.pmtiles.part"
    with open(tmp, "wb") as f:
        w = Writer(f)
        for t in out:
            w.write_tile(*t)
        w.finalize({k: head[k] for k in ("tile_type", "tile_compression", "min_lon_e7", "min_lat_e7", "max_lon_e7", "max_lat_e7",
                                         "min_zoom", "max_zoom", "center_zoom", "center_lon_e7", "center_lat_e7")}, r.metadata())
    sha = hashlib.sha256(tmp.read_bytes()).hexdigest()
    a, name = man["archive"], f"vnciv_country_{sha[:10]}.pmtiles"
    tmp.replace(OUT_DIR / name)
    for k in ("url", "dev_url"):
        a[k] = a[k].replace(a["file"], name)
    a.update(file=name, bytes=(OUT_DIR / name).stat().st_size, sha256=sha)
    man["totals"]["bytes"] = a["bytes"]
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    from ..street.level import follow
    follow()  # (level.json counts the squares of the live archives)
    print(f"    {name}: {a['bytes'] / 1e6:.1f} MB, {len(out)} tiles, {moved} of z5 and z7 changed, largest {big} (cap {MAX_TILE})")


class Dem:
    """GLO-90 tiles in memory (block-mean pyramids) with ETOPO1 behind them."""

    def __init__(self):
        import rasterio
        self.t = {}  # (lat, lon) → {pool: (array, west, north, pixel deg)}
        for p in sorted(DEM_DIR.glob("Copernicus_DSM_COG_30_*_DEM.tif")):
            with rasterio.open(p) as r:
                a = r.read(1).astype(np.float32)
                tr = r.transform
            a[~np.isfinite(a)] = 0
            q = FINE_DIR / p.name.replace("_COG_30_", "_COG_10_")
            if q.exists():  # (the finer surface with roofs and crowns taken off, a mean of 3 × 3 cells: this grid)
                with rasterio.open(ground_of(q)) as r:
                    g = r.read(1)
                if g.shape == (3 * a.shape[0], 3 * a.shape[1]):
                    a = g.reshape(a.shape[0], 3, a.shape[1], 3).mean((1, 3))
            lat = int(p.name[22:25].replace("N", "").replace("S", "-"))
            lon = int(p.name[29:33].replace("E", "").replace("W", "-"))
            lv = {}
            for f in sorted(set(DEM_POOL.values())):
                h, w = a.shape[0] // f * f, a.shape[1] // f * f
                b = a[:h, :w].reshape(h // f, f, w // f, f).mean((1, 3)) if f > 1 else a
                lv[f] = (b, tr.c, tr.f, tr.a * f)
            self.t[(lat, lon)] = lv
        self.etopo = etopo()

    def sample(self, lon, lat, pool=1):
        lon, lat = np.asarray(lon, float).ravel(), np.asarray(lat, float).ravel()
        out = etopo_at(self.etopo, lon, lat)
        key = (np.floor(lat).astype(int) + 90) * 1000 + np.floor(lon).astype(int) + 180
        for k in np.unique(key):
            t = self.t.get((int(k) // 1000 - 90, int(k) % 1000 - 180))
            if t is None:
                continue
            m = key == k
            a, west, north, px = t[pool]
            cx = (lon[m] - west) / px - 0.5
            cy = (north - lat[m]) / px - 0.5
            v = bilinear(a, cx, cy)
            sea = (v <= 0) & (out[m] < 0)  # GLO-90 is 0 over the sea: keep ETOPO1's depth there
            out[m] = np.where(sea, out[m], v)
        return out


def bilinear(a, cx, cy):
    """Bilinear sample of a at fractional pixel (cx, cy); clamped at the edges."""
    h, w = a.shape
    cx = np.clip(cx, 0, w - 1.000001)
    cy = np.clip(cy, 0, h - 1.000001)
    x0, y0 = cx.astype(int), cy.astype(int)
    fx, fy = cx - x0, cy - y0
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy) + a[y0 + 1, x0] * (1 - fx) * fy
            + a[y0 + 1, x0 + 1] * fx * fy)


def etopo():
    """ETOPO1 (data/raw/etopo/etopo_vn.csv, 1′) → (array [lat row from the south, lon col], lat0, lon0)."""
    cache = INTERIM / "etopo.npz"
    if cache.exists():
        z = np.load(cache)
        return z["a"], float(z["lat0"]), float(z["lon0"])
    d = np.loadtxt(RAW / "etopo" / "etopo_vn.csv", delimiter=",", skiprows=2)
    la, lo = np.rint(d[:, 0] * 60).astype(int), np.rint(d[:, 1] * 60).astype(int)
    a = np.zeros((la.max() - la.min() + 1, lo.max() - lo.min() + 1), np.float32)
    a[la - la.min(), lo - lo.min()] = d[:, 2]
    INTERIM.mkdir(parents=True, exist_ok=True)
    np.savez(cache, a=a, lat0=la.min() / 60, lon0=lo.min() / 60)
    return a, la.min() / 60, lo.min() / 60


def etopo_at(e, lon, lat):
    a, lat0, lon0 = e
    return bilinear(a, (lon - lon0) * 60, (lat - lat0) * 60)


# --- land use: WorldCover pixels + OSM areas → one class per H3 res-9 cell ---------------------------------------------
def wc_tiles():
    """The 3° WorldCover tiles over Vietnam's outline → [(name, lon0, lat0, uint8 WC_PX × WC_PX array)] (cached)."""
    from .h3grid import vn_mask, VN_RES, VN_LON0, VN_LAT1
    import rasterio
    d = INTERIM / "wc"
    d.mkdir(parents=True, exist_ok=True)
    m = vn_mask()
    r, c = np.nonzero(m)
    cells = set(zip((np.floor((VN_LAT1 - (r + .5) * VN_RES) / 3) * 3).astype(int).tolist(),
                    (np.floor((VN_LON0 + (c + .5) * VN_RES) / 3) * 3).astype(int).tolist()))
    man_p = RAW / "worldcover" / "manifest.json"
    man = json.loads(man_p.read_text()) if man_p.exists() else {}
    out = []
    for lat, lon in sorted(cells):
        name = f"N{lat:02d}E{lon:03d}"
        p = d / f"{name}_{WC_PX}.npy"
        if not p.exists():
            try:
                with rasterio.open(WC_URL.format(name)) as src:
                    np.save(p, src.read(1, out_shape=(WC_PX, WC_PX)))
            except Exception as e:  # ocean-only tiles do not exist
                print(f"    worldcover {name}: none ({type(e).__name__})")
                np.save(p, np.zeros((1, 1), np.uint8))
                continue
            man[f"ESA_WorldCover_10m_2021_v200_{name}_Map.tif (overview {WC_PX})"] = {
                "url": WC_URL.format(name), "retrieved": dt.date.today().isoformat(), "sha256": None, "bytes": None,
                "note": f"read at {WC_PX}×{WC_PX} px from the cloud-optimised overviews (role-play country layer)"}
            man_p.parent.mkdir(parents=True, exist_ok=True)
            man_p.write_text(json.dumps(man, indent=1))
        a = np.load(p)
        if a.size > 1:
            out.append((name, lon, lat, a))
    return out


def cell_classes(osm, dem):
    """→ (sorted res-9 cells int64, class uint8) for every cell holding a WorldCover pixel inside Vietnam's outline."""
    cache = INTERIM / "classes.npz"
    if cache.exists():
        z = np.load(cache)
        return z["cells"], z["cls"]
    from rasterio import features
    from rasterio.transform import from_origin
    from .h3grid import vn_mask, inside, latlng_cells, INTERIM as H3I
    import h3.api.basic_int as h3i
    mask = vn_mask()
    lut = np.full(256, 255, np.uint8)
    for k, v in WC_TO_CLASS.items():
        lut[k] = v
    keys = []
    for name, lon0, lat0, a in wc_tiles():
        res = 3 / a.shape[0]
        cls = lut[a]
        shapes = [(({"type": "Polygon", "coordinates": [ring]}), OSM_AREA[kind])
                  for kind in OSM_AREA for ring in osm["areas"].get(kind, []) if len(ring) >= 4]
        if shapes:
            burn = features.rasterize(shapes, out_shape=a.shape, transform=from_origin(lon0, lat0 + 3, res, res),
                                      fill=0, dtype="uint8")
            cls = np.where(burn > 0, burn, cls)
        r, c = np.nonzero(cls != 255)
        lng, lat = lon0 + (c + .5) * res, lat0 + 3 - (r + .5) * res
        k = inside(mask, lat, lng)
        if not k.any():
            continue
        cells = latlng_cells(lat[k], lng[k])
        keys.append(cells.astype(np.uint64) * np.uint64(16) + cls[r[k], c[k]].astype(np.uint64))  # uint64: ×16 overflows int64
        print(f"    worldcover {name}: {int(k.sum()):,} pixels inside the outline")
    u, n = np.unique(np.concatenate(keys), return_counts=True)
    cell, cl = (u // np.uint64(16)).astype(np.int64), (u % np.uint64(16)).astype(np.uint8)
    # most common class per cell; ties → the lower id (u is sorted by class within a cell)
    o = np.lexsort((cl, -n, cell))
    first = np.ones(len(o), bool)
    first[1:] = cell[o][1:] != cell[o][:-1]
    cells, maj = cell[o][first], cl[o][first]
    z9 = np.load(H3I / "res9.npz")
    from .h3grid import AID
    built = np.zeros(len(cells))
    i = np.searchsorted(z9["cells"], cells)
    ok = (i < len(z9["cells"])) & (z9["cells"][np.minimum(i, len(z9["cells"]) - 1)] == cells)
    area = np.array([h3i.cell_area(int(c), "m^2") for c in cells[ok].tolist()])
    built[ok] = z9["values"][i[ok], AID["built"]] / area
    elev = np.full(len(cells), np.inf)
    crop = (maj == 3) & ~(built >= URBAN_BUILT)
    if crop.any():
        ll = np.array([h3i.cell_to_latlng(int(c)) for c in cells[crop].tolist()])
        elev[crop] = dem.sample(ll[:, 1], ll[:, 0], 1)
    out = cell_rule(maj, built, elev)
    np.savez_compressed(cache, cells=cells, cls=out)
    return cells, out


def cell_rule(maj, built, elev):
    """Most common pixel class, GHSL built-up share and centre height (m) per cell → its class (CLASSES rules)."""
    out = np.asarray(maj, np.uint8).copy()
    out[(np.asarray(built) >= URBAN_BUILT) & ~np.isin(out, KEEP)] = 7
    out[(out == 3) & (np.asarray(elev) <= RICE_MAX_ELEV)] = 2
    return out


def classify_points(lon, lat, cells, cls, mask, h):
    """Class of the H3 res-9 cell under each point; no cell → sea (0), abroad (14) or land with no class (15) by the
    outline and the terrain height h."""
    from .h3grid import inside, latlng_cells
    c = latlng_cells(lat, lon)
    i = np.minimum(np.searchsorted(cells, c), len(cells) - 1)
    hit = cells[i] == c
    out = np.where(hit, cls[i], 0).astype(np.uint8)
    miss = ~hit & (h > 0)
    vn = inside(mask, lat, lon)
    out[miss & ~vn] = 14
    out[miss & vn] = 15
    return out


def block_mode(a, f, ncls=16):
    """Most common value of each f × f block (ties → the lower value)."""
    h, w = a.shape
    b = a.reshape(h // f, f, w // f, f).transpose(0, 2, 1, 3).reshape(h // f, w // f, f * f)
    return np.stack([(b == k).sum(-1) for k in range(ncls)], -1).argmax(-1).astype(np.uint8)


# --- OpenStreetMap -----------------------------------------------------------------------------------------------------
def _flag(t):
    return (1 if t.get("bridge") not in (None, "no") else 0) | (2 if t.get("tunnel") not in (None, "no") else 0)


def footprint(ring):
    """Ring of (lon, lat) without the closing vertex → (lon, lat of the vertex mean, area m², angle of the longest edge
    in degrees east of north, 0–180) in a local equirectangular frame."""
    n = len(ring)
    lon = sum(p[0] for p in ring) / n
    lat = sum(p[1] for p in ring) / n
    ky = 111_194.9
    kx = ky * math.cos(math.radians(lat))
    xy = [((p[0] - lon) * kx, (p[1] - lat) * ky) for p in ring]
    a = abs(sum(xy[i - 1][0] * xy[i][1] - xy[i][0] * xy[i - 1][1] for i in range(n))) / 2
    best, ang = -1.0, 0.0
    for i in range(n):
        dx, dy = xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]
        d = dx * dx + dy * dy
        if d > best:
            best, ang = d, math.degrees(math.atan2(dx, dy)) % 180
    return lon, lat, a, ang


OCCUPIED_MARGIN = 15 * UNIT  # map units around the islands' box


def occupied_areas():
    """[(x0, y0, x1, y1 map units, since)]: each occupied archipelago (game_city.OCCUPIED) as the box of its islands in
    places.json, widened by OCCUPIED_MARGIN."""
    from .game_city import ISLANDS, OCCUPIED
    isl = json.loads((ROOT / "web/data/places.json").read_text())["islands"]
    out = []
    for group, (scene, _, _) in ISLANDS.items():
        if scene in OCCUPIED:
            xs, ys = [i["x"] for i in isl if i["group"] == group], [i["y"] for i in isl if i["group"] == group]
            m = OCCUPIED_MARGIN
            out.append((min(xs) - m, min(ys) - m, max(xs) + m, max(ys) + m, OCCUPIED[scene]))
    return out


def drop_occupied(osm, areas):
    """osm without the places (named points) in an occupied area: the extract holds only their OSM `name`, not a
    Vietnamese one, so none is shown there. Buildings, footprints and roads stay (flagged per tile: occupier_built).
    Returns (osm, number dropped)."""
    from .h3grid import to_map
    if not areas:
        return osm, 0

    def inside(lon, lat):
        x, y = to_map(np.array([lon], float), np.array([lat], float))
        return any(x0 <= x[0] <= x1 and y0 <= y[0] <= y1 for x0, y0, x1, y1, _ in areas)

    pts = [p for p in osm["points"] if not inside(p[2], p[3])]
    return dict(osm, points=pts), len(osm["points"]) - len(pts)


def tile_occupied(z, x, y, areas):
    """The year of occupation of an area the tile touches, or None."""
    s = side(z)
    for x0, y0, x1, y1, since in areas:
        if x * s <= x1 and (x + 1) * s >= x0 and y * s <= y1 and (y + 1) * s >= y0:
            return since
    return None


def read_osm():
    """One pass over the extract → {lines: [(kind, attr, flags, [(lon, lat)])], areas: {kind: [rings]}, points:
    [(kind, name, lon, lat)], buildings: array n × 4 (lon, lat, m², angle)} (cached)."""
    cache = INTERIM / f"osm_{osm_fixes.DIGEST}.pkl"
    if cache.exists():
        return island_structures(pickle.loads(cache.read_bytes()))
    import osmium
    from osmium.filter import KeyFilter, TagFilter
    lines, points, bld = [], [], []
    areas = {k: [] for k in OSM_AREA}
    area_tags = [("landuse", k) for k in OSM_AREA] + [("landuse", "port"), ("industrial", "port")]
    keys = ("highway", "railway", "waterway", "natural", "landuse", "place", "harbour", "industrial", "amenity",
            "building")
    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_areas(TagFilter(*area_tags))
          .with_filter(KeyFilter(*keys)))
    for o in fp:
        t = o.tags
        if o.is_node():
            name = t.get("name")
            pl = t.get("place")
            if name and pl in ("city", "town", "village", "hamlet"):
                points.append((pl, name, o.location.lon, o.location.lat))
            elif t.get("amenity") == "ferry_terminal":
                points.append(("ferry", name or "", o.location.lon, o.location.lat))
            elif t.get("harbour") == "yes" or t.get("landuse") == "port" or t.get("industrial") == "port":
                points.append(("port", name or "", o.location.lon, o.location.lat))
            continue
        if o.is_area():
            lu = t.get("landuse")
            rings = [[(n.lon, n.lat) for n in r if n.location.valid()] for r in o.outer_rings()]
            if lu in OSM_AREA:
                areas[lu] += [r for r in rings if len(r) >= 4]
            if (lu == "port" or t.get("industrial") == "port") and rings and rings[0]:
                r = rings[0]
                points.append(("port", t.get("name") or "", sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)))
            continue
        if not o.is_way():
            continue
        hw, rw, ww = t.get("highway"), t.get("railway"), t.get("waterway")
        coast = t.get("natural") == "coastline"
        b = t.get("building")
        harbour = t.get("harbour") == "yes"
        if (hw not in ROAD_CLS and not (rw == "rail" and not t.get("service") and t.get("usage") not in RAIL_SKIP_USAGE)
                and ww not in ("river", "canal") and not coast and b in (None, "no") and not harbour):
            continue
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) < 2:
            continue
        if hw in ROAD_CLS:
            lines.append((1, ROAD_CLS[hw], _flag(t), osm_fixes.line(o.id, ll)))
        elif rw == "rail":
            lines.append((2, 0, _flag(t), ll))
        elif ww in ("river", "canal"):
            from .game_city import num
            lines.append((3 if ww == "river" else 4, min(255, round(num(t.get("width")) or 0)), 0, ll))
        elif coast:
            lines.append((5, 0, 0, ll))
        if b not in (None, "no") and ll[0] == ll[-1] and len(ll) >= 4:
            bld.append(footprint(ll[:-1]))
        if harbour:
            points.append(("port", t.get("name") or "", sum(p[0] for p in ll) / len(ll), sum(p[1] for p in ll) / len(ll)))
    # the archipelago scenes' Overpass extract: the Geofabrik extract leaves those coastlines out
    for f in sorted((BIG / "game_osm_islands").glob("*.osm")):
        for o in osmium.FileProcessor(str(f)).with_locations():
            if o.is_way() and o.tags.get("natural") == "coastline":
                ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
                if len(ll) >= 2:
                    lines.append((5, 0, 0, ll))
    out = dict(lines=lines, areas=areas, points=points, buildings=np.array(bld, dtype=np.float64).reshape(-1, 4))
    INTERIM.mkdir(parents=True, exist_ok=True)
    cache.write_bytes(pickle.dumps(out, protocol=5))
    return island_structures(out)


def island_structures(osm):
    """osm plus the roads and buildings of the archipelago scenes' Overpass extract (the Geofabrik extract leaves them
    out; on Hoàng Sa they are flagged occupier_built per tile, RULES["occupied"]). Not cached: the extract is small."""
    import osmium
    lines, bld = list(osm["lines"]), [osm["buildings"]]
    for f in sorted((BIG / "game_osm_islands").glob("*.osm")):
        for o in osmium.FileProcessor(str(f)).with_locations():
            if not o.is_way():
                continue
            t, ll = o.tags, [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if t.get("highway") in ROAD_CLS and len(ll) >= 2:
                lines.append((1, ROAD_CLS[t.get("highway")], _flag(t), ll))
            if t.get("building") not in (None, "no") and len(ll) >= 4 and ll[0] == ll[-1]:
                bld.append(np.array([footprint(ll[:-1])]))
    return dict(osm, lines=lines, buildings=np.vstack(bld))


def _ms_file(path):
    """One Microsoft partition → array n × 4 (lon, lat, m², angle)."""
    out = []
    with gzip.open(path, "rt") as f:
        for line in f:
            g = json.loads(line)["geometry"]
            ring = g["coordinates"][0] if g["type"] == "Polygon" else g["coordinates"][0][0]
            if len(ring) > 1 and ring[0] == ring[-1]:
                ring = ring[:-1]
            if len(ring) >= 3:
                ring = true_place(ring, "ms")
                if ring:
                    out.append(footprint(ring))
    return np.array(out, dtype=np.float64).reshape(-1, 4)


def ms_buildings():
    """Every Microsoft footprint of the Vietnam partitions → array n × 4 (cached)."""
    cache = INTERIM / f"ms_{hashlib.sha256(SHIFT.read_bytes()).hexdigest()[:8]}.npy"
    if cache.exists():
        return np.load(cache)
    from concurrent.futures import ProcessPoolExecutor
    files = sorted((BIG / "h3_ms_buildings").glob("vn_*.csv.gz"))
    with ProcessPoolExecutor() as ex:
        a = np.concatenate(list(ex.map(_ms_file, files)))
    # a footprint straddling two partitions is in both: keep one
    _, i = np.unique(np.round(a[:, :2], 7), axis=0, return_index=True)
    a = a[np.sort(i)]
    INTERIM.mkdir(parents=True, exist_ok=True)
    np.save(cache, a)
    return a


# --- lines -------------------------------------------------------------------------------------------------------------
def rdp(xy, eps):
    """Douglas-Peucker on an n × 2 array → the kept rows."""
    n = len(xy)
    if n < 3:
        return xy
    keep = np.zeros(n, bool)
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        p, q = xy[a], xy[b]
        d = q - p
        L = math.hypot(*d)
        seg = xy[a + 1:b] - p
        dist = np.abs(d[0] * seg[:, 1] - d[1] * seg[:, 0]) / L if L else np.hypot(seg[:, 0], seg[:, 1])
        k = int(dist.argmax())
        if dist[k] > eps:
            keep[a + 1 + k] = True
            stack += [(a, a + 1 + k), (a + 1 + k, b)]
    return xy[keep]


def cut(xy, s):
    """Polyline (n × 2 map units) → [(tx, ty, [(x, y), …])]: pieces lying in one tile of side s each (segments are
    split where they cross tile edges)."""
    out, cur, key = [], [], None
    for (ax, ay), (bx, by) in zip(xy[:-1].tolist(), xy[1:].tolist()):
        ts = {0.0, 1.0}
        for a, b in ((ax, bx), (ay, by)):
            if a != b:
                lo, hi = sorted((a, b))
                for k in range(math.floor(lo / s) + 1, math.ceil(hi / s)):
                    ts.add((k * s - a) / (b - a))
        ts = sorted(t for t in ts if 0 <= t <= 1)
        for t0, t1 in zip(ts, ts[1:]):
            if t1 - t0 < 1e-12:
                continue
            p0 = (ax + (bx - ax) * t0, ay + (by - ay) * t0)
            p1 = (ax + (bx - ax) * t1, ay + (by - ay) * t1)
            k = (math.floor((p0[0] + p1[0]) / 2 / s), math.floor((p0[1] + p1[1]) / 2 / s))
            if k != key:
                if len(cur) >= 2:
                    out.append((*key, cur))
                cur, key = [p0], k
            cur.append(p1)
    if len(cur) >= 2:
        out.append((*key, cur))
    return out


def project_lines(lines):
    """[(kind, attr, flags, [(lon, lat)])] → [(kind, attr, flags, n × 2 map units)]."""
    from .h3grid import to_map
    n = np.array([len(l[3]) for l in lines])
    ll = np.array([p for l in lines for p in l[3]], dtype=np.float64)
    x, y = to_map(ll[:, 0], ll[:, 1])
    xy = np.stack([x, y], 1)
    parts = np.split(xy, np.cumsum(n)[:-1])
    return [(k, a, f, p) for (k, a, f, _), p in zip(lines, parts)]


def level_lines(z, mlines, world_rivers):
    """→ [(kind, attr, flags, n × 2)] simplified for level z."""
    cfg = LEVEL_LINES[z]
    out = []
    for kind, attr, flags, xy in mlines:
        k = LINE_KINDS[kind]
        if ((k == "road" and attr in cfg["road"]) or (k == "rail" and cfg["rail"]) or (k == "coast" and cfg["coast"])
                or (k == "river" and cfg["river"] == "osm") or (k == "canal" and cfg["canal"])):
            out.append((kind, attr, flags, rdp(xy, EPS[z])))
    if cfg["river"] == "world":
        for r in world_rivers:
            out.append((3, 0, 0, rdp(np.array(r["pts"], dtype=np.float64).reshape(-1, 2), EPS[z])))
    return out


def tile_lines(z, lines, want):
    """Cut the level's lines into its tiles → {(x, y): [(kind, attr, flags, uint16 n × 2)]} (tiles in `want` only)."""
    s = side(z)
    k = 65535.0 / s
    out = {}
    for kind, attr, flags, xy in lines:
        for tx, ty, pts in cut(xy, s):
            if (tx, ty) not in want:
                continue
            q = np.clip(np.rint((np.array(pts) - [tx * s, ty * s]) * k), 0, 65535).astype(np.uint16)
            q = q[np.r_[True, np.any(q[1:] != q[:-1], 1)]]
            if len(q) >= 2:
                out.setdefault((tx, ty), []).append((kind, attr, flags, q))
    return out


# --- houses ------------------------------------------------------------------------------------------------------------
def houses(osm_b, ms_b, want9):
    """OSM buildings then Microsoft footprints → {(x, y): (x, y map units, size m, angle °, total before thinning)},
    one per HOUSE_CELL_M square (OSM first), at most MAX_HOUSES per z9 tile (a hash-ordered subset)."""
    from .h3grid import to_map
    a = np.concatenate([osm_b, ms_b])
    x, y = to_map(a[:, 0], a[:, 1])
    s = side(9)
    tx, ty = (x // s).astype(np.int64), (y // s).astype(np.int64)
    cell = HOUSE_CELL_M * UNIT / 1000
    nc = int(s / cell)
    cx = np.clip(((x - tx * s) / cell).astype(np.int64), 0, nc - 1)
    cy = np.clip(((y - ty * s) / cell).astype(np.int64), 0, nc - 1)
    tid = tx * 100_000 + ty
    ok = np.isin(tid, np.array([a * 100_000 + b for a, b in want9], dtype=np.int64))
    key = (tid * nc + cy) * nc + cx
    _, first = np.unique(np.where(ok, key, -1), return_index=True)
    first = first[ok[first]]
    h = (key[first] * 2654435761) % (2 ** 32)
    o = first[np.lexsort((h, tid[first]))]
    t = tid[o]
    start = np.r_[0, np.nonzero(t[1:] != t[:-1])[0] + 1]
    out = {}
    for i, j in zip(start, np.r_[start[1:], len(o)]):
        idx = o[i:min(j, i + MAX_HOUSES)]
        k = int(t[i])
        out[(k // 100_000, k % 100_000)] = (x[idx], y[idx], a[idx, 2], a[idx, 3], int(j - i))
    return out, int(len(first))


# --- the tile format ---------------------------------------------------------------------------------------------------
def encode_tile(z, x, y, h_dm, cls, lines, hs, meta):
    """Layout (little-endian): "VCT\\x01", u8 z, u8 G, u16 0, u32 x, u32 y, u32 nLines, u32 nPts, u32 nHouses,
    u32 nJson | i16 height_dm[(G+1)²] (rows from the tile's top, i.e. north in map units) | u8 class[G²] |
    u8 kind[nLines] | u8 attr[nLines] | u8 flags[nLines] | u32 end[nLines] (cumulative point counts) |
    u16 xy[2 nPts] | u16 hx[nHouses] | u16 hy[nHouses] | u8 size_m[nHouses] | u8 angle[nHouses] (× 180/256 °) |
    UTF-8 JSON {points: [[kind, name, x, y]], houses_total, ...}. Local coordinates: map units = tile origin +
    v / 65535 × side."""
    s = side(z)
    k = 65535.0 / s
    pts = np.concatenate([l[3] for l in lines]) if lines else np.zeros((0, 2), np.uint16)
    hx = hy = np.zeros(0, np.uint16)
    hsz = han = np.zeros(0, np.uint8)
    if hs is not None:
        hx = np.clip(np.rint((hs[0] - x * s) * k), 0, 65535).astype(np.uint16)
        hy = np.clip(np.rint((hs[1] - y * s) * k), 0, 65535).astype(np.uint16)
        hsz = np.clip(np.rint(np.sqrt(hs[2])), 1, 255).astype(np.uint8)
        han = (np.rint(hs[3] / 180 * 256) % 256).astype(np.uint8)
    js = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode()
    return b"".join([
        MAGIC, struct.pack("<BBHIIIIII", z, G, 0, x, y, len(lines), len(pts), len(hx), len(js)),
        h_dm.astype("<i2").tobytes(), cls.astype(np.uint8).tobytes(),
        bytes(l[0] for l in lines), bytes(l[1] for l in lines), bytes(l[2] for l in lines),
        np.cumsum([len(l[3]) for l in lines], dtype=np.int64).astype("<u4").tobytes(),
        pts.astype("<u2").tobytes(), hx.astype("<u2").tobytes(), hy.astype("<u2").tobytes(), hsz.tobytes(),
        han.tobytes(), js])


def decode_tile(buf):
    """The inverse of encode_tile (tests) → dict."""
    if buf[:4] != MAGIC:
        raise ValueError("not a VCT tile")
    z, g, _, x, y, nl, npt, nh, nj = struct.unpack_from("<BBHIIIIII", buf, 4)
    p = 32
    take = lambda dt_, n: (np.frombuffer(buf, dt_, n, p), (n * np.dtype(dt_).itemsize))
    h, d = take("<i2", (g + 1) ** 2); p += d
    cls, d = take("u1", g * g); p += d
    kind, d = take("u1", nl); p += d
    attr, d = take("u1", nl); p += d
    flags, d = take("u1", nl); p += d
    end, d = take("<u4", nl); p += d
    xy, d = take("<u2", 2 * npt); p += d
    hx, d = take("<u2", nh); p += d
    hy, d = take("<u2", nh); p += d
    hs, d = take("u1", nh); p += d
    ha, d = take("u1", nh); p += d
    meta = json.loads(buf[p:p + nj].decode())
    return dict(z=z, x=x, y=y, G=g, h=h.reshape(g + 1, g + 1), cls=cls.reshape(g, g), kind=kind, attr=attr,
                flags=flags, end=end, xy=xy.reshape(-1, 2), hx=hx, hy=hy, hsize=hs, hangle=ha, meta=meta)


# --- checks stored in the manifest -------------------------------------------------------------------------------------
def province_stats(ts9, cells, cls):
    """Per province (COD-AB 2025): outline pixels, the share inside z9 tiles, its res-9 cells by class; `classified` =
    the share of its cells west of world.OFFSHORE_LON with a class (the outline's offshore reefs and banks have no
    WorldCover pixels)."""
    from rasterio import features
    from rasterio.transform import from_origin
    from .h3grid import to_map, latlng_cells, VN_RES, VN_LON0, VN_LAT1, VN_NCOL, VN_NROW
    from .world import HDX25, OFFSHORE_LON, official_rings
    states = {s["name"]: s["abbr"] for s in json.loads((ROOT / "web/data/states.json").read_text())}
    rings = official_rings(HDX25)
    shp = [({"type": "Polygon", "coordinates": [r]}, k + 1) for k, (_, rs) in enumerate(rings) for r in rs if len(r) >= 4]
    pid = features.rasterize(shp, out_shape=(VN_NROW, VN_NCOL), transform=from_origin(VN_LON0, VN_LAT1, VN_RES, VN_RES),
                             fill=0, dtype="uint8")
    r, c = np.nonzero(pid)
    lat, lng = VN_LAT1 - (r + .5) * VN_RES, VN_LON0 + (c + .5) * VN_RES
    x, y = to_map(lng, lat)
    s = side(9)
    t9 = {a * 100_000 + b for a, b in ts9}
    intile = np.isin((x // s).astype(np.int64) * 100_000 + (y // s).astype(np.int64), np.array(sorted(t9)))
    pc = latlng_cells(lat, lng)
    i = np.minimum(np.searchsorted(cells, pc), len(cells) - 1)
    pcls = np.where(cells[i] == pc, cls[i], 255)
    out = []
    p = pid[r, c]
    for k, (name, _) in enumerate(rings):
        m = p == k + 1
        u, first = np.unique(pc[m], return_index=True)
        cc = pcls[m][first]
        known = cc[cc != 255]
        main = np.unique(pc[m & (lng < OFFSHORE_LON)])
        mk = pcls[m & (lng < OFFSHORE_LON)]
        out.append(dict(abbr=states[name], name=name, pixels=int(m.sum()), in_tiles=round(float(intile[m].mean()), 4),
                        tiles_z9=len({(int(a), int(b)) for a, b in zip((x[m] // s).tolist(), (y[m] // s).tolist())}),
                        cells=int(len(u)), offshore_cells=int(len(u) - len(main)),
                        classified=round(float(np.isin(main, pc[m & (lng < OFFSHORE_LON)][mk != 255]).mean()), 4),
                        classes={CLASSES[j][1]: round(float((known == j).mean()), 3)
                                 for j in range(16) if (known == j).any()}))
    return out


def travel_stats(ts9, lines9):
    """For each rail and road leg of travel.json: the share of its path (every 100 m) inside z9 tiles and within
    200 m of a rail (rail legs) or motorway/trunk/primary line (road legs) of the layer."""
    s = side(9)
    t9 = set(ts9)
    cellsz = 0.5  # 100 m
    near = {2: set(), 1: set()}
    for kind, attr, flags, xy in lines9:
        if kind in near:
            for px, py in densify(xy.ravel().tolist(), cellsz / 2):
                near[kind].add((int(px // cellsz), int(py // cellsz)))
    legs = []
    for leg in json.loads((ROOT / "web/data/game/travel.json").read_text())["legs"]:
        if leg["mode"] not in ("rail", "road") or leg["basis"] == "dsvn_timetable":  # (train legs: chains of track legs)
            continue
        pts = densify(leg["path"], 0.5)
        S = near[2 if leg["mode"] == "rail" else 1]
        inn = sum((int(px // s), int(py // s)) in t9 for px, py in pts) / len(pts)
        hit = sum(any((int(px // cellsz) + i, int(py // cellsz) + j) in S for i in (-1, 0, 1) for j in (-1, 0, 1))
                  for px, py in pts) / len(pts)
        legs.append(dict(id=leg["id"], mode=leg["mode"], km=leg["km"], in_tiles=round(inn, 4), on_line=round(hit, 4)))
    by = {}
    for m in ("rail", "road"):
        L = [l for l in legs if l["mode"] == m]
        by[m] = dict(legs=len(L), in_tiles_min=min(l["in_tiles"] for l in L),
                     on_line_mean=round(sum(l["on_line"] * l["km"] for l in L) / sum(l["km"] for l in L), 4),
                     on_line_min=min(l["on_line"] for l in L),
                     lowest=sorted(L, key=lambda l: l["on_line"])[:5])
    return by


# --- build -------------------------------------------------------------------------------------------------------------
def build():
    if not PBF.exists() or not any(DEM_DIR.glob("*.tif")):
        print("game_country: the OSM extract or the GLO-90 tiles are absent; skipped (fetch them with `uv run python "
              "-m pipeline.build.h3grid fetch` and `uv run python -m pipeline.build.game_country fetch`)")
        return
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer
    from .h3grid import vn_mask
    from ..sources_game_country import SOURCES
    t0 = time.time()
    tick = lambda what: print(f"    {what}: {time.time() - t0:.0f} s")
    ts = tileset()
    want = {z: set(v) for z, v in ts.items()}
    print("    tiles:", {z: len(v) for z, v in ts.items()})
    dem = Dem(); tick(f"DEM ({len(dem.t)} GLO-90 tiles)")
    osm = read_osm(); tick(f"OSM ({len(osm['lines']):,} lines, {len(osm['buildings']):,} buildings, "
                           f"{len(osm['points']):,} points)")
    ms = ms_buildings(); tick(f"Microsoft footprints ({len(ms):,})")
    occ = occupied_areas()
    osm, n_occ = drop_occupied(osm, occ); tick(f"occupied areas: {n_occ} places unnamed")
    cells, cls = cell_classes(osm, dem); tick(f"land use ({len(cells):,} res-9 cells)")
    mask = vn_mask()

    grids = {}  # (z, x, y) → class G × G
    for x, y in ts[7]:
        X, Y = grid_points(7, x, y, 4 * G)
        lon, lat = to_lonlat(X.ravel(), Y.ravel())
        c = classify_points(lon, lat, cells, cls, mask, dem.sample(lon, lat, 1)).reshape(4 * G, 4 * G)
        grids[(7, x, y)] = block_mode(c, 4)
        for j in range(4):
            for i in range(4):
                if (x * 4 + i, y * 4 + j) in want[9]:
                    grids[(9, x * 4 + i, y * 4 + j)] = c[j * G:(j + 1) * G, i * G:(i + 1) * G]
    for x, y in ts[5]:
        X, Y = grid_points(5, x, y, 4 * G)
        lon, lat = to_lonlat(X.ravel(), Y.ravel())
        c = classify_points(lon, lat, cells, cls, mask, dem.sample(lon, lat, 4)).reshape(4 * G, 4 * G)
        grids[(5, x, y)] = block_mode(c, 4)
    tick("tile land use")

    mlines = project_lines(osm["lines"])
    world_rivers = json.loads((ROOT / "web/data/world.json").read_text())["rivers"]
    from .h3grid import to_map
    pts = osm["points"]
    px, py = to_map(np.array([p[2] for p in pts]), np.array([p[3] for p in pts]))
    hs, n_houses = houses(osm["buildings"], ms, want[9]); tick(f"houses ({n_houses:,} after the 25 m squares)")

    tiles, levels, thinned = [], [], []
    lines9 = None
    for z in LEVELS:
        s = side(z)
        lv = level_lines(z, mlines, world_rivers)
        if z == 9:
            lines9 = lv
        tl = tile_lines(z, lv, want[z])
        kinds = LEVEL_POINTS[z]
        tp = {}
        for (kind, name, _, _), qx, qy in zip(pts, px.tolist(), py.tolist()):
            k = (int(qx // s), int(qy // s))
            if kind in kinds and k in want[z]:
                tp.setdefault(k, []).append([kind, name, round(qx, 2), round(qy, 2)])
        sizes, raw, nh = [], 0, 0
        for x, y in ts[z]:
            X, Y = grid_points(z, x, y, G + 1, 0)
            lon, lat = to_lonlat(X.ravel(), Y.ravel())
            h = np.clip(np.rint(dem.sample(lon, lat, DEM_POOL[z]) * 10), -32768, 32767).reshape(G + 1, G + 1)
            house = hs.get((x, y)) if z == 9 else None
            cap = None
            while True:
                hh = None
                if house is not None:
                    n = len(house[0]) if cap is None else cap
                    hh = tuple(a[:n] for a in house[:4])
                meta = {"points": tp.get((x, y), [])}
                if (since := tile_occupied(z, x, y, occ)):
                    meta.update(occupied_since=since, occupier_built=True)  # see RULES["occupied"]
                if house is not None:
                    meta.update(houses_total=house[4], houses_kept=len(hh[0]))
                b = encode_tile(z, x, y, h, grids[(z, x, y)], tl.get((x, y), []), hh, meta)
                g = gzip.compress(b, 9, mtime=0)
                if len(g) <= MAX_TILE or hh is None or not len(hh[0]):
                    break
                cap = len(hh[0]) * 3 // 4
            if cap is not None:
                thinned.append([z, x, y, house[4], len(hh[0])])
            if len(g) > MAX_TILE:
                raise SystemExit(f"tile {z}/{x}/{y}: {len(g)} bytes gzip over {MAX_TILE}")
            nh += len(hh[0]) if hh else 0
            tiles.append((zxy_to_tileid(z, x, y), g))
            sizes.append(len(g)); raw += len(b)
        levels.append(dict(z=z, side=s, step_m=round(s / G * 1000 / UNIT), tiles=len(sizes), houses=nh,
                           bytes=dict(max=max(sizes), mean=round(sum(sizes) / len(sizes)), total=sum(sizes),
                                      raw_total=raw)))
        tick(f"z{z}: {len(sizes)} tiles, max {max(sizes) / 1000:.0f} kB, total {sum(sizes) / 1e6:.1f} MB")

    tiles.sort()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp = OUT_DIR / "build.pmtiles.part"
    with open(tmp, "wb") as f:
        w = Writer(f)
        for tid, g in tiles:
            w.write_tile(tid, g)
        w.finalize({"tile_type": TileType.UNKNOWN, "tile_compression": Compression.GZIP,
                    "min_lon_e7": int(102.1e7), "min_lat_e7": int(6.9e7), "max_lon_e7": int(117.9e7),
                    "max_lat_e7": int(23.4e7), "min_zoom": LEVELS[0], "max_zoom": LEVELS[-1],
                    "center_zoom": LEVELS[0], "center_lon_e7": int(106e7), "center_lat_e7": int(16e7)},
                   {"name": "vnciv role-play country layer", "format": "vct", "attribution":
                    "© OpenStreetMap contributors (ODbL); Microsoft Global ML Building Footprints (CDLA Permissive 2.0); "
                    "ESA WorldCover 2021 (CC BY 4.0); GHSL, JRC (CC BY 4.0); ETOPO1, NOAA; " + SOURCES[0]["license"]
                    .split(": ", 1)[1], "scheme": "see web/data/game/country.json"})
    data = tmp.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    name = f"vnciv_country_{sha[:10]}.pmtiles"
    tmp.replace(OUT_DIR / name)
    provinces = province_stats(ts[9], cells, cls)
    travel = travel_stats(ts[9], lines9)
    tick("checks")
    man = {
        "version": 1, "built": dt.date.today().isoformat(), "build_s": round(time.time() - t0),
        "archive": {"file": name, "url": f"{TILES_ORIGIN}/{name}", "dev_url": f"dev/country/{name}",
                    "bytes": len(data), "sha256": sha, "tile_compression": "gzip", "internal_compression": "gzip"},
        "tiling": {"scheme": "quadtree z/x/y over the atlas map units (world.json: 5 per km, origin top-left, y down); "
                   "tile side = world / 2^z map units; NOT web mercator", "world": WORLD, "grid": G,
                   "levels": levels, "layout": encode_tile.__doc__.split("Layout (little-endian): ")[1]
                   .replace("\n   ", "").strip(), "max_tile_bytes": MAX_TILE},
        "classes": [dict(id=i, key=k, name=n, color=c, rule=r) for i, k, n, c, r in CLASSES],
        "lines": {"kinds": LINE_KINDS, "road_attr": {v: k for k, v in ROAD_CLS.items()}, "flags": {1: "bridge",
                  2: "tunnel"}, "levels": {z: {k: v for k, v in c.items()} for z, c in LEVEL_LINES.items()}},
        "points": {z: sorted(v) for z, v in LEVEL_POINTS.items()},
        "rules": RULES, "osm_date": OSM_DATE,
        "sources": ["game_cop_dem_90", "etopo", "worldcover", "h3_osm_vietnam", "h3_ms_buildings",
                    "h3_ghsl_built_100m", "game_osm_islands", "hdx_cod_ab_vnm", "osm_rivers", "natural_earth"],
        "attribution": SOURCES[0]["license"].split(": ", 1)[1],
        "totals": {"tiles": len(tiles), "bytes": len(data), "cells": int(len(cells)),
                   "cells_by_class": {CLASSES[j][1]: int((cls == j).sum()) for j in range(16) if (cls == j).any()},
                   "buildings_osm": int(len(osm["buildings"])), "buildings_ms": int(len(ms)),
                   "houses_squares": n_houses, "houses_kept": sum(l["houses"] for l in levels),
                   "tiles_thinned": len(thinned), "thinned": thinned[:50]},
        "provinces": provinces, "travel": travel,
    }
    if MANIFEST.exists() and "fine" in (old := json.loads(MANIFEST.read_text())):  # (game_country fine's, kept)
        man["fine"] = old["fine"]
        man["sources"].append("game_cop_dem_30")
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    from ..street.level import follow
    follow()  # (level.json counts the squares of the live archives)
    print(f"    {name}: {len(data) / 1e6:.1f} MB, {len(tiles)} tiles; total {time.time() - t0:.0f} s")


def colours():
    """The land's colours by region and month → web/data/game/ground.json "land": the median surface reflectance (red,
    green, blue; linear) of ESA WorldCover's own cloud-free Sentinel-2 composite of 2021 over the pixels of each land
    class, in a 0.2° box at every former provincial seat (vehmix.json, the median over a region's seats); and by month
    how red the leaves turn: red = nir (1 − NDVI) / (1 + NDVI) with the same nir, from the seats' MODIS NDVI (flora.json)."""
    import rasterio
    from rasterio.windows import from_bounds
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", AWS_NO_SIGN_REQUEST="YES")
    S2 = "/vsicurl/https://esa-worldcover-s2.s3.amazonaws.com/rgbnir/2021/N{0:02d}/ESA_WorldCover_10m_2021_v200_N{0:02d}E{1:03d}_S2RGBNIR.tif"
    WC = {40: 3, 10: 4, 20: 5, 30: 6, 60: 13, 90: 11, 95: 12}
    seats = json.loads((ROOT / "web/data/vehmix.json").read_text())["former_provinces"]
    acc = {}
    for p in seats:
        lon, lat = (float(v[0]) for v in to_lonlat(np.array([p["x"]]), np.array([p["y"]])))
        a, b = int(lon), int(lat)
        box = max(lon - .1, a), max(lat - .1, b), min(lon + .1, a + .9999), min(lat + .1, b + .9999)
        try:
            with rasterio.open(S2.format(b, a)) as r:
                im = r.read((1, 2, 3), window=from_bounds(*box, r.transform), out_shape=(3, 300, 300)).astype(float) / 1e4
            with rasterio.open("/vsicurl/" + WC_URL.format(f"N{b // 3 * 3:02d}E{a // 3 * 3:03d}")) as r:
                cl = r.read(1, window=from_bounds(*box, r.transform), out_shape=(300, 300))
        except rasterio.errors.RasterioError as e:
            print("    no picture at", p["province"], e)
            continue
        for w, c in WC.items():
            m = cl == w
            if m.sum() >= 150:
                acc.setdefault(p["region"], {}).setdefault(c, []).append(np.median(im[:, m], axis=1))
    fl = json.loads((ROOT / "web/data/flora.json").read_text())["ndvi"]
    grid = json.loads((ROOT / "web/data/world.json").read_text())
    hg = HexGrid(**grid["grid"])
    cx, cy = np.array([hg.center(*hg.col_row(i)) for i in fl["cells"]]).T
    red = {}
    for p in seats:
        near = np.hypot(cx - p["x"], cy - p["y"]) < 200  # (40 km)
        red.setdefault(p["region"], []).extend(m for m, k in zip(fl["m"], near) if k and None not in m)
    out = {"rule": " ".join(colours.__doc__.split()), "source": ["worldcover", "gibs_modis_ndvi"], "regions": {}}
    for reg, cs in sorted(acc.items()):
        n = np.array(red[reg]).mean(0) / 100
        k = (1 - n) / (1 + n)
        out["regions"][reg] = {"classes": {str(c): [round(float(v), 4) for v in np.median(cs[c], axis=0)] for c in sorted(cs)},
                               "red": [round(float(v), 3) for v in k / k.mean()], "seats": len(red[reg])}
        print("   ", reg, out["regions"][reg])
    g = ROOT / "web/data/game/ground.json"
    doc = json.loads(g.read_text())
    doc["land"] = out
    g.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    import sys
    a = sys.argv[1:] or ["build"]
    fine(a[1:]) if a[0] == "fine" else {"fetch": fetch, "build": build, "relevel": relevel, "shore": lambda: relevel(False), "ours": lambda: relevel(False, ours_only), "ponds": lambda: relevel(False, ponds()), "lakes": lambda: relevel(False, *lakes()), "shrimp": lambda: relevel(False, shrimp()), "seahouses": sea_houses, "beaches": beaches, "colours": colours}[a[0]]()
