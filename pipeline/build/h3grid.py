"""The detailed grid (phase I-3, "Lưới chi tiết"): WorldPop 100 m population, GHSL 100 m built-up surface and the
OpenStreetMap extract summed into H3 cells (resolutions 6–9), written as one PMTiles archive and a small manifest.

    uv run python -m pipeline.build.h3grid fetch          # the big downloads (data/raw/big/, gitignored; ~470 MB)
    uv run --group h3 python -m pipeline build h3grid     # → web/dev/h3/vnciv_h3_<hash>.pmtiles (gitignored),
                                                          #   data/stats/h3/manifest.json and web/data/h3.json
    uv run --group h3 python tools/tiles_upload.py        # → the R2 bucket (see that file)

Every value is a sum of a cited source over the cell: a raster pixel (and its value) goes to the cell holding the
pixel's centre, an OSM point or area to the cell holding it (an area's node centroid), a road to the cells its
pieces (≤ 50 m) fall in. Only what lies inside Vietnam's outline (COD-AB 2025 provinces, rasterised at 0.002°)
counts. Resolution 9 is computed from the sources; 8, 7, 6 are sums of their children (H3 parents), so every level
adds up to the same national totals. A cell whose every value is 0 is left out of the tiles.

Tiles: z/x/y over the atlas's map units (world.json; 5 map units per km, origin top-left, y down), tile side = 16384 /
2^z map units, one zoom per H3 resolution (ZOOM). Each tile is the binary layout of encode_tile(), gzip-compressed.
"""
from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import json
import math
import struct
import zipfile
from pathlib import Path

import numpy as np

from ..fetch import RAW, ROOT
from ..geo import UNIT, Albers, R_EARTH_KM
from ..store import write_web
from .world import FRAME, MARGIN

BIG = RAW / "big"
INTERIM = ROOT / "data" / "interim" / "h3"
OUT_DIR = ROOT / "web" / "dev" / "h3"  # served by `pipeline serve` at /dev/h3/ (the deploy drops web/dev)
MANIFEST = ROOT / "data" / "stats" / "h3" / "manifest.json"
TILES_ORIGIN = "https://tiles.atlasvn.online"  # Cloudflare R2 bucket vnciv-tiles behind this custom domain

LEVELS = [6, 7, 8, 9]
ZOOM = {6: 3, 7: 5, 8: 6, 9: 7}  # tile zoom per H3 resolution (tile side 2048, 512, 256, 128 map units)
WORLD = 16384.0  # map units covered by the z0 tile (the map is 11,335 × 8,757)
MAGIC = b"VH3\x01"
PIECE_M = 50.0  # roads are cut into pieces of at most this length, each counted in the cell of its midpoint

# (id, scale, unit): stored integer = round(value × scale)
ATTRS = [("pop", 10, "people"), ("built", 1, "m² built-up"), ("bldg", 1, "buildings"), ("road", 1, "m of road"),
         ("school", 1, "schools"), ("health", 1, "health facilities"), ("market", 1, "markets"), ("port", 1, "ports"),
         ("factory", 1, "factories"), ("power", 1, "power plants"), ("wind", 1, "wind turbines"),
         ("solar", 1, "solar plants"), ("salt", 1, "salt fields"), ("aqua", 1, "aquaculture areas"),
         ("msb", 1, "building footprints (Microsoft)")]
AID = {a[0]: k for k, a in enumerate(ATTRS)}
POI_KINDS = [a[0] for a in ATTRS[4:14]]
ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
         "service", "road", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
RULES = {
    "cells": "H3 cells (Uber H3 v4) with a value above 0. Only source pixels (by their centre) and OSM features inside "
             "Vietnam's outline count: the 34 provinces of 2025 in OCHA COD-AB (hdx_cod_ab_vnm), islands included, "
             "rasterised at 0.002°. Resolution 9 is summed from the sources, 8–6 from their children (H3 parents).",
    "pop": "WorldPop R2025A 100 m constrained, 2025: the pixels whose centre lies in the cell, summed (people).",
    "built": "GHS-BUILT-S R2023A 100 m, epoch 2020: built-up m² of the pixels whose centre lies in the cell, summed.",
    "bldg": "OpenStreetMap ways tagged building=* (not building=no), counted at the centroid of their nodes "
            "(multipolygon relations are not counted).",
    "road": "OpenStreetMap ways tagged highway=" + "|".join(sorted(ROADS)) + ", cut into pieces of at most 50 m, "
            "each piece's length counted in the cell of its midpoint (metres).",
    "msb": "Microsoft Global ML Building Footprints (RegionName=Vietnam partitions of the release listed in "
           "dataset-links.csv), one per footprint at the mean of its outer ring's vertices. Detected by machine learning "
           "from Bing Maps imagery: misses and false detections exist; the imagery dates vary by place.",
    "school": "amenity=school|kindergarten|college|university",
    "health": "amenity=hospital|clinic|doctors, or healthcare=hospital|clinic|doctor|centre",
    "market": "amenity=marketplace",
    "port": "landuse=port, industrial=port or harbour=yes",
    "factory": "man_made=works or industrial=factory",
    "power": "power=plant whose plant:source is not solar or wind",
    "wind": "power=generator with generator:source=wind (one per turbine)",
    "solar": "power=plant with plant:source=solar",
    "salt": "landuse=salt_pond",
    "aqua": "landuse=aquaculture",
    "places": "Nodes and ways (a way at the centroid of its nodes) of the OSM extract; a feature counts once per kind; "
              "features outside Vietnam's outline (offshore, abroad) are left out. What is mapped, not an official count.",
}
# Themes of the "Mật độ chi tiết" family: value per km² of the cell; breaks from the res-8 cells (quantiles below)
THEMES = [
    ("density", "Population density", "people/km²", ["pop"], "density"),
    ("built", "Built-up share", "%", ["built"], "developed"),
    ("buildings", "Buildings", "buildings/km²", ["msb"], "income"),
    ("roads", "Road density", "km/km²", ["road"], "commute"),
    ("services", "Schools, health and markets", "per km²", ["school", "health", "market"], "bachelors"),
]
QUANTILES = [0.2, 0.4, 0.6, 0.8, 0.95]


# --- pure helpers (tests/test_h3grid.py) -----------------------------------------------------------------------------
_ALB = Albers(lat1=11.0, lat2=21.0, lat0=16.0, lon0=106.0)


def to_map(lon, lat):
    """lon/lat arrays → map units, the numpy form of geo.MapProjection(FRAME, MARGIN)."""
    a = _ALB
    rho = R_EARTH_KM * np.sqrt(a.c - 2 * a.n * np.sin(np.radians(lat))) / a.n
    th = a.n * (np.radians(lon) - a.lon0)
    x, y = rho * np.sin(th), a.rho0 - rho * np.cos(th)
    return (x - FRAME["min_x"]) * UNIT + MARGIN, (FRAME["max_y"] - y) * UNIT + MARGIN


def aggregate(cells, values):
    """Sum rows of values (n × k) by cell id → (sorted unique cells, sums)."""
    u, inv = np.unique(np.asarray(cells, dtype=np.int64), return_inverse=True)
    values = np.asarray(values, dtype=np.float64)
    values = values.reshape(len(inv), values.shape[-1] if values.ndim > 1 else 1)
    out = np.zeros((len(u), values.shape[1]))
    for j in range(values.shape[1]):
        out[:, j] = np.bincount(inv, weights=values[:, j], minlength=len(u))
    return u, out


def parents(cells, values, res):
    import h3.api.basic_int as h3i
    return aggregate([h3i.cell_to_parent(int(c), res) for c in cells], values)


def latlng_cells(lat, lng, res=9):
    import h3.api.basic_int as h3i
    f = h3i.latlng_to_cell
    return np.fromiter((f(a, b, res) for a, b in zip(lat.tolist(), lng.tolist())), dtype=np.int64, count=len(lat))


def quantise(values):
    """Float sums → the stored uint32 per ATTRS scale (raises if a value does not fit)."""
    q = np.rint(values * np.array([a[1] for a in ATTRS], dtype=np.float64))
    if q.min() < 0 or q.max() >= 2 ** 32:
        raise ValueError("attribute out of uint32 range")
    return q.astype(np.uint32)


def encode_tile(res, z, x, y, cells, centers, verts, q):
    """One tile: cells (int64, n), centers (n × 2 map units), verts (n × 6 × 2 map units), q (n × len(ATTRS) uint32).
    Layout (little-endian): "VH3\\x01", u32 n, u8 res, u8 nattr, u16 0, u32 0 | u32 h3_hi[n] | u32 h3_lo[n] |
    u16 cx[n] | u16 cy[n] | i16 dv[n × 12] | u32 attr[nattr][n] (column by column, ATTRS order). With s = 16384 / 2^z
    and k = 65535 / s: centre = tile origin + c / k; vertex j = tile origin + (c + dv[2j], c + dv[2j+1]) / k."""
    n = len(cells)
    s = WORLD / 2 ** z
    k = 65535.0 / s
    x0, y0 = x * s, y * s
    o = np.argsort(cells)
    cells, centers, verts, q = cells[o], centers[o], verts[o], q[o]
    c = np.rint((centers - [x0, y0]) * k)
    if c.min() < 0 or c.max() > 65535:
        raise ValueError("cell centre outside its tile")
    dv = np.rint((verts - [x0, y0]) * k) - c[:, None, :]
    if np.abs(dv).max() > 32767:
        raise ValueError("vertex offset does not fit int16")
    u = cells.astype(np.uint64)
    parts = [MAGIC, struct.pack("<IBBHI", n, res, len(ATTRS), 0, 0),
             (u >> np.uint64(32)).astype("<u4").tobytes(), (u & np.uint64(0xFFFFFFFF)).astype("<u4").tobytes(),
             c[:, 0].astype("<u2").tobytes(), c[:, 1].astype("<u2").tobytes(), dv.astype("<i2").reshape(n, 12).tobytes(),
             np.ascontiguousarray(q.T).astype("<u4").tobytes()]
    return b"".join(parts)


def decode_tile(buf, z, x, y):
    """The inverse of encode_tile (for tests): → dict(res, cells, centers, verts, q)."""
    if buf[:4] != MAGIC:
        raise ValueError("not a VH3 tile")
    n, res, na, _, _ = struct.unpack_from("<IBBHI", buf, 4)
    s = WORLD / 2 ** z
    k = 65535.0 / s
    p = 16
    hi = np.frombuffer(buf, "<u4", n, p).astype(np.uint64); p += 4 * n
    lo = np.frombuffer(buf, "<u4", n, p).astype(np.uint64); p += 4 * n
    cx = np.frombuffer(buf, "<u2", n, p).astype(float); p += 2 * n
    cy = np.frombuffer(buf, "<u2", n, p).astype(float); p += 2 * n
    dv = np.frombuffer(buf, "<i2", 12 * n, p).astype(float).reshape(n, 6, 2); p += 24 * n
    q = np.frombuffer(buf, "<u4", na * n, p).reshape(na, n).T
    c = np.stack([cx, cy], 1)
    org = np.array([x * s, y * s])
    return dict(res=res, cells=((hi << np.uint64(32)) | lo).astype(np.int64), centers=org + c / k,
                verts=org + (c[:, None, :] + dv) / k, q=q)


def nice(v):
    """Round a break to 2 significant digits."""
    if v <= 0:
        return 0
    m = 10 ** (math.floor(math.log10(v)) - 1)
    r = round(v / m) * m
    return int(r) if r >= 10 else float(f"{r:.3g}")


# --- Vietnam's outline (COD-AB, the 34 provinces of 2025 with their islands) as a 0.002° raster ------------------------
VN_RES, VN_LON0, VN_LAT1, VN_NCOL, VN_NROW = 0.002, 102.0, 23.5, 8000, 8750  # 102–118 °E, 6–23.5 °N


def vn_mask():
    """uint8 raster: 1 where the pixel centre lies inside a COD-AB 2025 province polygon (even–odd, holes stay out)."""
    cache = INTERIM / "vn_mask.npy"
    if cache.exists():
        return np.load(cache)
    from rasterio import features
    from rasterio.enums import MergeAlg
    from rasterio.transform import from_origin
    from .world import HDX25, official_rings
    shp = [({"type": "Polygon", "coordinates": [r]}, 1) for _, rings in official_rings(HDX25) for r in rings if len(r) >= 4]
    m = (features.rasterize(shp, out_shape=(VN_NROW, VN_NCOL), transform=from_origin(VN_LON0, VN_LAT1, VN_RES, VN_RES),
                            fill=0, dtype="uint8", merge_alg=MergeAlg.add) % 2).astype(np.uint8)
    INTERIM.mkdir(parents=True, exist_ok=True)
    np.save(cache, m)
    return m


def inside(mask, lat, lng):
    """Boolean per point: inside Vietnam's outline (mask from vn_mask())."""
    c = np.floor((np.asarray(lng) - VN_LON0) / VN_RES).astype(np.int64)
    r = np.floor((VN_LAT1 - np.asarray(lat)) / VN_RES).astype(np.int64)
    ok = (c >= 0) & (c < VN_NCOL) & (r >= 0) & (r < VN_NROW)
    out = np.zeros(len(c), bool)
    out[ok] = mask[r[ok], c[ok]] == 1
    return out


# --- sources → resolution 9 ------------------------------------------------------------------------------------------
def src(sid, name):
    p = BIG / sid / name
    if not p.exists():
        raise SystemExit(f"h3grid: {p} is missing; run `uv run python -m pipeline.build.h3grid fetch` first")
    return p


def worldpop(mask):
    """→ (cells, pop) per res-9 cell of the pixels inside Vietnam's outline, the raster's total, the people left out
    (pixel centres outside the outline) and the valid pixel count."""
    import rasterio
    path = src("h3_worldpop_100m", "vnm_pop_2025_CN_100m_R2025A_v1.tif")
    cs, vs, total, out, npx = [], [], 0.0, 0.0, 0
    with rasterio.open(path) as r:
        t, nd = r.transform, r.nodata
        step = 512
        for r0 in range(0, r.height, step):
            h = min(step, r.height - r0)
            a = r.read(1, window=((r0, r0 + h), (0, r.width))).astype(np.float64)
            ok = np.isfinite(a) & (a >= 0)
            if nd is not None:
                ok &= a != nd
            rows, cols = np.nonzero(ok)
            if not len(rows):
                continue
            lng = t.c + (cols + 0.5) * t.a
            lat = t.f + (r0 + rows + 0.5) * t.e
            v = a[rows, cols]
            total += float(v.sum()); npx += len(v)
            k = inside(mask, lat, lng)
            out += float(v[~k].sum())
            if k.any():
                u, s = aggregate(latlng_cells(lat[k], lng[k]), v[k][:, None])
                cs.append(u); vs.append(s[:, 0])
    u, s = aggregate(np.concatenate(cs), np.concatenate(vs)[:, None])
    return u, s[:, 0], total, out, npx


def ghsl(mask):
    """→ (cells, built m²) per res-9 cell of the pixels inside Vietnam's outline, the m² summed and the m² left out
    (pixel centres abroad or at sea, inside the 1000 km tiles)."""
    import rasterio
    from rasterio.warp import transform as warp
    from .. sources_h3 import GHSL_TILES
    cs, vs, kept, dropped = [], [], 0.0, 0.0
    for tname in GHSL_TILES:
        zp = src("h3_ghsl_built_100m", f"GHS_BUILT_S_E2020_GLOBE_R2023A_54009_100_V1_0_{tname}.zip")
        inner = next(n for n in zipfile.ZipFile(zp).namelist() if n.endswith(".tif"))
        with rasterio.open(f"zip://{zp}!/{inner}") as r:
            t, nd = r.transform, r.nodata
            step = 1000
            for r0 in range(0, r.height, step):
                h = min(step, r.height - r0)
                a = r.read(1, window=((r0, r0 + h), (0, r.width)))
                ok = a > 0
                if nd is not None:
                    ok &= a != nd
                rows, cols = np.nonzero(ok)
                if not len(rows):
                    continue
                mx = t.c + (cols + 0.5) * t.a
                my = t.f + (r0 + rows + 0.5) * t.e
                lng, lat = map(np.asarray, warp("ESRI:54009", "EPSG:4326", mx, my))
                v = a[rows, cols].astype(np.float64)
                box = (lng > 101.5) & (lng < 118) & (lat > 7) & (lat < 24)
                dropped += float(v[~box].sum())
                lng, lat, v = lng[box], lat[box], v[box]
                if not len(v):
                    continue
                k = inside(mask, lat, lng)
                dropped += float(v[~k].sum())
                kept += float(v[k].sum())
                if k.any():
                    u, s = aggregate(latlng_cells(lat[k], lng[k]), v[k][:, None])
                    cs.append(u); vs.append(s[:, 0])
    u, s = aggregate(np.concatenate(cs), np.concatenate(vs)[:, None])
    return u, s[:, 0], kept, dropped


def poi_kinds(tags):
    g = tags.get
    a, hc, lu, pw = g("amenity"), g("healthcare"), g("landuse"), g("power")
    out = []
    if a in ("school", "kindergarten", "college", "university"):
        out.append("school")
    if a in ("hospital", "clinic", "doctors") or hc in ("hospital", "clinic", "doctor", "centre"):
        out.append("health")
    if a == "marketplace":
        out.append("market")
    if lu == "port" or g("industrial") == "port" or g("harbour") == "yes":
        out.append("port")
    if g("man_made") == "works" or g("industrial") == "factory":
        out.append("factory")
    if pw == "plant":
        out.append("solar" if g("plant:source") == "solar" else "power" if g("plant:source") != "wind" else None)
    if pw == "generator" and g("generator:source") == "wind":
        out.append("wind")
    if lu == "salt_pond":
        out.append("salt")
    if lu == "aquaculture":
        out.append("aqua")
    return [k for k in out if k]


def osm():
    """→ dict of point lists {attr: (lat[], lng[])} and road pieces (lat[], lng[], metres[]), plus counts."""
    import osmium
    path = src("h3_osm_vietnam", "vietnam-261127.osm.pbf")
    pts = {k: ([], []) for k in ["bldg"] + POI_KINDS}
    rlat, rlng, rbrk = [], [], []  # road nodes, with the index where each way starts
    keys = ("highway", "building", "amenity", "healthcare", "landuse", "industrial", "harbour", "man_made", "power")
    fp = osmium.FileProcessor(str(path)).with_locations().with_filter(osmium.filter.KeyFilter(*keys))
    for o in fp:
        if o.is_node():
            kinds = poi_kinds(o.tags)
            if kinds:
                la, lo = o.location.lat, o.location.lon
                for k in kinds:
                    pts[k][0].append(la); pts[k][1].append(lo)
            continue
        if not o.is_way():
            continue
        tags = o.tags
        hw = tags.get("highway")
        b = tags.get("building")
        kinds = poi_kinds(tags)
        if hw not in ROADS and not kinds and (not b or b == "no"):
            continue
        ll = [(n.lat, n.lon) for n in o.nodes if n.location.valid()]
        if not ll:
            continue
        if hw in ROADS and len(ll) > 1:
            rbrk.append(len(rlat))
            for la, lo in ll:
                rlat.append(la); rlng.append(lo)
        if kinds or (b and b != "no"):
            ring = ll[:-1] if len(ll) > 1 and ll[0] == ll[-1] else ll
            la = sum(p[0] for p in ring) / len(ring)
            lo = sum(p[1] for p in ring) / len(ring)
            for k in kinds + (["bldg"] if b and b != "no" else []):
                pts[k][0].append(la); pts[k][1].append(lo)
    # roads → pieces of ≤ PIECE_M, each at its midpoint
    lat, lng = np.radians(np.array(rlat)), np.radians(np.array(rlng))
    same = np.ones(len(lat), bool)
    same[np.array(rbrk, dtype=np.int64)] = False  # a point that starts a way has no segment before it
    i1 = np.nonzero(same[1:])[0] + 1
    i0 = i1 - 1
    d = 2 * R_EARTH_KM * 1000 * np.arcsin(np.sqrt(np.sin((lat[i1] - lat[i0]) / 2) ** 2 + np.cos(lat[i0]) * np.cos(lat[i1])
                                                  * np.sin((lng[i1] - lng[i0]) / 2) ** 2))
    k = np.maximum(1, np.ceil(d / PIECE_M)).astype(np.int64)
    seg = np.repeat(np.arange(len(d)), k)
    start = np.repeat(np.cumsum(k) - k, k)
    f = (np.arange(len(seg)) - start + 0.5) / k[seg]
    plat = np.degrees(lat[i0][seg] + (lat[i1][seg] - lat[i0][seg]) * f)
    plng = np.degrees(lng[i0][seg] + (lng[i1][seg] - lng[i0][seg]) * f)
    plen = d[seg] / k[seg]
    return {k: (np.array(v[0]), np.array(v[1])) for k, v in pts.items()}, (plat, plng, plen)


def _ms_file(path):
    """One Microsoft buildings partition (gzip, one GeoJSON feature per line) → (lat[], lng[]) of footprint centres."""
    import gzip as gz
    lat, lng = [], []
    with gz.open(path, "rt") as f:
        for line in f:
            g = json.loads(line)["geometry"]
            ring = g["coordinates"][0] if g["type"] == "Polygon" else g["coordinates"][0][0]
            ring = ring[:-1] if len(ring) > 1 and ring[0] == ring[-1] else ring
            lng.append(sum(p[0] for p in ring) / len(ring)); lat.append(sum(p[1] for p in ring) / len(ring))
    return np.array(lat), np.array(lng)


def ms_buildings():
    """→ (lat[], lng[]) of every footprint in the Vietnam partitions (data/raw/big/h3_ms_buildings/vn_*.csv.gz)."""
    from concurrent.futures import ProcessPoolExecutor
    files = sorted((BIG / "h3_ms_buildings").glob("vn_*.csv.gz"))
    if not files:
        raise SystemExit("h3grid: no Microsoft building partitions; run `uv run python -m pipeline.build.h3grid fetch`")
    with ProcessPoolExecutor() as ex:
        parts = list(ex.map(_ms_file, files))
    return np.concatenate([p[0] for p in parts]), np.concatenate([p[1] for p in parts])


def res9():
    """All sources → (cells, values n × len(ATTRS)) at resolution 9, plus the checks; cached in data/interim/h3/."""
    INTERIM.mkdir(parents=True, exist_ok=True)
    cache = INTERIM / "res9.npz"
    if cache.exists():
        z = np.load(cache, allow_pickle=False)
        return z["cells"], z["values"], json.loads(str(z["checks"]))
    mask = vn_mask()
    print("    WorldPop 100 m …")
    pc, pv, ptotal, pout, npx = worldpop(mask)
    print(f"      {npx:,} valid pixels, {len(pc):,} res-9 cells, {ptotal:,.0f} people ({pout:,.0f} outside the outline)")
    print("    GHSL 100 m …")
    bc, bv, bkept, bdrop = ghsl(mask)
    print("    OpenStreetMap …")
    pts, (rl, rg, rm) = osm()
    print("    Microsoft building footprints …")
    pts["msb"] = ms_buildings()
    cols = {AID["pop"]: (pc, pv), AID["built"]: (bc, bv)}
    checks = {"worldpop_total": ptotal, "worldpop_left_out": pout, "worldpop_in_cells": ptotal - pout, "worldpop_pixels": npx, "ghsl_m2_in_cells": bkept, "ghsl_m2_left_out": bdrop,
              "osm_in_cells": {}, "osm_left_out": {}}
    k = inside(mask, rl, rg)
    u, s = aggregate(latlng_cells(rl[k], rg[k]), rm[k][:, None])
    cols[AID["road"]] = (u, s[:, 0])
    checks["osm_in_cells"]["road"] = float(rm[k].sum()); checks["osm_left_out"]["road"] = float(rm[~k].sum())
    for k, (la, lo) in pts.items():
        if not len(la):
            cols[AID[k]] = (np.zeros(0, np.int64), np.zeros(0)); checks["osm_in_cells"][k] = 0; checks["osm_left_out"][k] = 0
            continue
        m = inside(mask, la, lo)
        u, s = aggregate(latlng_cells(la[m], lo[m]), np.ones((int(m.sum()), 1)))
        cols[AID[k]] = (u, s[:, 0])
        checks["osm_in_cells"][k] = int(m.sum()); checks["osm_left_out"][k] = int((~m).sum())
    checks["ms_in_cells"] = checks["osm_in_cells"].pop("msb")
    checks["ms_left_out"] = checks["osm_left_out"].pop("msb")
    cells = np.unique(np.concatenate([u for u, _ in cols.values()]))
    values = np.zeros((len(cells), len(ATTRS)))
    for j, (u, v) in cols.items():
        values[np.searchsorted(cells, u), j] = v
    np.savez_compressed(cache, cells=cells, values=values, checks=json.dumps(checks))
    return cells, values, checks


# --- levels → tiles --------------------------------------------------------------------------------------------------
def geometry(cells):
    import h3.api.basic_int as h3i
    n = len(cells)
    ll = np.empty((n, 7, 2))
    for i, c in enumerate(cells.tolist()):
        b = h3i.cell_to_boundary(c)
        if len(b) != 6:
            raise ValueError(f"cell {c:x} is not a hexagon")
        ll[i, :6] = b
        ll[i, 6] = h3i.cell_to_latlng(c)
    x, y = to_map(ll[..., 1], ll[..., 0])
    xy = np.stack([x, y], -1)
    return xy[:, 6], xy[:, :6]


def themes_breaks(cells8, v8):
    import h3.api.basic_int as h3i
    area = np.array([h3i.cell_area(int(c), "km^2") for c in cells8])
    out = []
    for tid, label, unit, attrs, ramp in THEMES:
        v = sum(v8[:, AID[a]] for a in attrs) / area
        if tid == "built":
            v = v / 1e6 * 100  # m² per km² → %
        elif tid == "roads":
            v = v / 1000
        nz = v[v > 0]
        br = []
        for p in QUANTILES:  # counts are discrete: a break equal to the one before is raised to 1.5× it
            x = nice(float(np.quantile(nz, p)))
            br.append(x if not br or x > br[-1] else nice(br[-1] * 1.5))
        out.append(dict(id=tid, label=label, unit=unit, attrs=attrs, per_km2=True, ramp=json.load(
            open(ROOT / "pipeline" / "ramps.json"))[ramp], breaks=br,
            breaks_rule=f"quantiles {QUANTILES} of the resolution-8 cells with a value above 0, 2 significant "
                        "digits; a break equal to the one before is raised to 1.5 times it"))
    return out


def build():
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer
    from ..sources_h3 import SOURCES
    import h3.api.basic_int as h3i

    cells9, v9, checks = res9()
    keep = v9.any(1)
    by_res = {9: (cells9[keep], v9[keep])}
    for r in (8, 7, 6):
        c, v = parents(*by_res[r + 1], r)
        by_res[r] = (c, v)
    totals = {r: dict(zip([a[0] for a in ATTRS], map(float, by_res[r][1].sum(0)))) for r in LEVELS}
    tiles = []  # (tileid, z, x, y, bytes)
    levels = []
    for r in LEVELS:
        z = ZOOM[r]
        cells, vals = by_res[r]
        cen, ver = geometry(cells)
        q = quantise(vals)
        s = WORLD / 2 ** z
        tx, ty = np.floor(cen[:, 0] / s).astype(int), np.floor(cen[:, 1] / s).astype(int)
        key = tx * 100000 + ty
        sizes, raw = [], []
        for kk in np.unique(key):
            m = key == kk
            x, y = int(tx[m][0]), int(ty[m][0])
            b = encode_tile(r, z, x, y, cells[m], cen[m], ver[m], q[m])
                # ponytail: gzip, not brotli: the browser's DecompressionStream reads gzip everywhere
            g = gzip.compress(b, 9, mtime=0)
            tiles.append((zxy_to_tileid(z, x, y), z, x, y, g))
            sizes.append(len(g)); raw.append(len(b))
        levels.append(dict(res=r, z=z, tile_side=s, cells=int(len(cells)), tiles=len(sizes),
                           avg_cell_km2=round(h3i.average_hexagon_area(r, "km^2"), 4), max_cells_tile=int(np.bincount(
                               np.unique(key, return_inverse=True)[1]).max()), tile_bytes=dict(
                               max=max(sizes), mean=round(sum(sizes) / len(sizes)), total=sum(sizes),
                               raw_total=sum(raw))))
        print(f"    res {r}: {len(cells):,} cells, {len(sizes)} tiles, max {max(sizes) / 1024:.0f} KB, "
              f"mean {sum(sizes) / len(sizes) / 1024:.0f} KB, total {sum(sizes) / 1e6:.1f} MB")
    tiles.sort()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp = OUT_DIR / "build.pmtiles.part"
    meta = {"name": "vnciv H3 detailed grid", "format": "vh3", "attribution": "WorldPop (CC BY 4.0); GHSL, JRC (CC BY "
            "4.0); © OpenStreetMap contributors (ODbL)", "scheme": "map units (see data/stats/h3/manifest.json)"}
    with open(tmp, "wb") as f:
        w = Writer(f)
        for tid, z, x, y, g in tiles:
            w.write_tile(tid, g)
        w.finalize({"tile_type": TileType.UNKNOWN, "tile_compression": Compression.GZIP,
                    "min_lon_e7": int(102.1e7), "min_lat_e7": int(8.1e7), "max_lon_e7": int(117.9e7),
                    "max_lat_e7": int(23.4e7), "center_zoom": ZOOM[6], "center_lon_e7": int(106e7),
                    "center_lat_e7": int(16e7)}, meta)
    data = tmp.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    name = f"vnciv_h3_{sha[:10]}.pmtiles"
    for old in OUT_DIR.glob("vnciv_h3_*.pmtiles"):
        if old.name != name:
            old.unlink()
    tmp.replace(OUT_DIR / name)
    man = {
        "version": 1, "built": dt.date.today().isoformat(),
        "archive": {"file": name, "url": f"{TILES_ORIGIN}/{name}", "dev_url": f"dev/h3/{name}", "bytes": len(data),
                    "sha256": sha, "tile_compression": "gzip", "internal_compression": "gzip"},
        "tiling": {"scheme": "z/x/y over the atlas map units (world.json: 5 per km, origin top-left, y down); tile "
                   "side = world / 2^z map units; NOT web mercator", "world": WORLD,
                   "layout": encode_tile.__doc__.split("Layout (little-endian): ")[1].replace("\n   ", "").strip()},
        "levels": levels,
        "attrs": [dict(id=a, scale=s, unit=u, rule=RULES[a]) for a, s, u in ATTRS],
        "themes": themes_breaks(*by_res[8]),
        "rules": {k: RULES[k] for k in ("cells", "places")},
        "years": {"pop": 2025, "built": 2020, "osm": "2026-11-27"},
        "sources": [s["id"] for s in SOURCES],
        "totals": {"sources": checks, "levels": {str(r): totals[r] for r in LEVELS}},
        "budget": {"max_cells": 6000, "max_cells_phone": 2500, "note": "the client draws the finest level whose cells "
                   "in view (screen area / average cell area) stay under max_cells (max_cells_phone in the phone "
                   "layout: a render costs about 7 ms per 1,000 cells on a 4x-throttled phone); nothing is fetched "
                   "before the grid is switched on and the first level fits"},
    }
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    write_web("h3.json", man)
    print(f"    {name}: {len(data) / 1e6:.1f} MB, {len(tiles)} tiles")


def fetch():
    from .. import fetch as F
    from ..sources_h3 import SOURCES
    for s in SOURCES:
        for u, n in s["files"]:
            F.download(f"big/{s['id']}", u, n)
    # the Microsoft partitions of Vietnam, as listed in the downloaded index (~1.8 GB)
    import csv
    links = BIG / "h3_ms_buildings" / "dataset-links.csv"
    for row in csv.DictReader(links.open()):
        if row["Location"] == "Vietnam":
            F.download("big/h3_ms_buildings", row["Url"], f"vn_{row['QuadKey']}.csv.gz")


if __name__ == "__main__":
    import sys
    {"fetch": fetch, "build": build}[(sys.argv[1:] or ["build"])[0]]()
