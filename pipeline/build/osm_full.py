"""Full-tag OpenStreetMap store and coverage report (stream osmfull).

    uv run --group h3 python -m pipeline.build.osm_full ingest     # → data/interim/osmfull/osm.sqlite (one pass)
    uv run --group h3 python -m pipeline.build.osm_full coverage   # → data/interim/osm_coverage.json (+ markdown)

One pass over the Geofabrik extract keeps every object of a family in web/data/catalog/osm_map.json (buildings and
parts, roads, street furniture, POIs, land use and cover, water, barriers, power, man-made), with ALL its tags, its
geometry, its catalog archetype (osm_map.json rules), its province (OCHA COD-AB admin 1, 2025) and its z12 street tile
(game_streets.py tiling: atlas map units, 800 m), in one SQLite table indexed by tile. Builders read a tile's rows
with one indexed query (game_streets.py), the coverage report aggregates the whole table. Not an ext_* builder.
"""
from __future__ import annotations

import json
import math
import sqlite3
import sys
import time
import zipfile

import numpy as np

from ..fetch import RAW, ROOT
from .game_city import PBF, OSM_DATE

STORE = ROOT / "data" / "interim" / "osmfull" / "osm.sqlite"
COVERAGE = ROOT / "data" / "interim" / "osm_coverage.json"
MAP = ROOT / "web" / "data" / "catalog" / "osm_map.json"
ADM = RAW / "hdx_cod_ab_vnm" / "vnm_admin_boundaries.shp.zip"
GRID = 0.005                       # degrees: the province lookup raster
LON0, LAT0, LON1, LAT1 = 102.0, 6.0, 118.0, 24.0
Z, SIDE = 12, 16384.0 / 2 ** 12   # game_streets.py's tiles


# --- the map: tags → family, archetype -------------------------------------------------------------------------------
def load_map(path=MAP):
    """osm_map.json → [(family id, [[(key, values|None)]], default arch, by tables)], tables, key set."""
    m = json.loads(path.read_text())
    fams, keys = [], set()
    for f in m["families"]:
        clauses = []
        for c in f["when"]:
            cl = [(k, None if v == "*" else {v} if isinstance(v, str) else set(v)) for k, v in c.items()]
            clauses.append(cl)
            keys |= set(c)
        by = [{**b, "map": {k.lower(): a for k, a in b["map"].items()}} if "map" in b else b for b in f.get("by", [])]
        fams.append((f["id"], clauses, f.get("arch"), by))
    tables = {n: {k.lower(): a for k, a in t.items()} for n, t in m.get("tables", {}).items()}
    return fams, tables, keys


def _lookup(table, val, prefix):
    """table (lower-case keys) → (key, arch) for val, or None: the longest prefix, else the value, else its genus."""
    v = val.strip().lower()
    if prefix:
        best = max((k for k in table if v.startswith(k)), key=len, default=None)
        return (best, table[best]) if best is not None else None
    if v in table:
        return v, table[v]
    g = v.split(" ")[0]  # (a species value: its genus)
    return (g, table[g]) if g != v and g in table else None


def classify(tags, M):
    """tags (dict) → (family, archetype) or None. M = load_map()."""
    fams, tables, _ = M
    for fid, clauses, arch, by in fams:
        if not any(all((t := tags.get(k)) is not None and t != "no" and (vs is None or t in vs) for k, vs in cl)
                   for cl in clauses):
            continue
        for b in by:
            for val in str(tags.get(b["key"], "")).split(";"):
                if not val:
                    continue
                hit = _lookup(tables[b["ref"]] if "ref" in b else b["map"], val, b.get("prefix", False))
                if hit:
                    return fid, hit[1]
        return fid, arch
    return None


# --- provinces -------------------------------------------------------------------------------------------------------
def provinces():
    """→ (raster uint8 [rows from LAT1 down, cols from LON0], [(pcode, name)], areas km² by index 1…)."""
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    from .ext_communes import read_shp_polygons
    z = zipfile.ZipFile(ADM)
    shp, dbf = z.read("vnm_admin1.shp"), z.read("vnm_admin1.dbf")
    names = read_shp_polygons(shp, dbf, "adm1_name1")
    codes = read_shp_polygons(shp, dbf, "adm1_pcode")
    W, Hh = round((LON1 - LON0) / GRID), round((LAT1 - LAT0) / GRID)
    tr = from_origin(LON0, LAT1, GRID, GRID)
    outer, holes = [], []
    for i, (name, rings) in enumerate(names, 1):
        for r in rings:
            a = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]))
            (outer if a < 0 else holes).append(({"type": "Polygon", "coordinates": [r]}, i if a < 0 else 0))
    ras = rasterize(outer, out_shape=(Hh, W), transform=tr, dtype="uint8")
    if holes:
        h = rasterize([(g, 1) for g, _ in holes], out_shape=(Hh, W), transform=tr, dtype="uint8")
        ras[h == 1] = 0
    lat = LAT1 - (np.arange(Hh) + .5) * GRID
    cell = (GRID * 111.32) * (GRID * 110.57) * np.cos(np.radians(lat))  # km² per cell by row
    areas = [float((cell[:, None] * (ras == i)).sum()) for i in range(len(names) + 1)]
    return ras, [(c, n) for (n, _), (c, _) in zip(names, codes)], areas


def prov_of(ras, lon, lat):
    c = ((lon - LON0) / GRID).astype(np.int64)
    r = ((LAT1 - lat) / GRID).astype(np.int64)
    ok = (c >= 0) & (c < ras.shape[1]) & (r >= 0) & (r < ras.shape[0])
    out = np.zeros(len(lon), np.int64)
    out[ok] = ras[r[ok], c[ok]]
    return out


# --- geometry --------------------------------------------------------------------------------------------------------
def enc(rings):
    """[[(lon, lat)…]…] → int32 bytes: n, len…, then 1e-7° lon/lat pairs."""
    hdr = [len(rings)] + [len(r) for r in rings]
    pts = [round(v * 1e7) for r in rings for p in r for v in p]
    return np.array(hdr + pts, np.int32).tobytes()


def dec(b):
    a = np.frombuffer(b, np.int32)
    n = int(a[0])
    lens, k, out = a[1:1 + n], 1 + n, []
    for L in lens.tolist():
        out.append((a[k:k + 2 * L].reshape(-1, 2) / 1e7).tolist())
        k += 2 * L
    return out


def metres(r):
    """A lon/lat polyline → (length m, |area| m² as a ring)."""
    if len(r) < 2:
        return 0.0, 0.0
    lat0 = math.radians(r[0][1])
    kx, ky = 111320 * math.cos(lat0), 110574
    xy = [(x * kx, y * ky) for x, y in r]
    L = sum(math.dist(p, q) for p, q in zip(xy, xy[1:]))
    A = abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(xy, xy[1:] + xy[:1]))) / 2
    return L, A


# --- the pass --------------------------------------------------------------------------------------------------------
SCHEMA = """CREATE TABLE IF NOT EXISTS feat(tx INT, ty INT, prov INT, fam TEXT, arch TEXT, otype TEXT, oid INT,
 kind TEXT, lon REAL, lat REAL, len_m REAL, area_m2 REAL, geom BLOB, tags TEXT);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);"""
AREA_FAMS = {"building", "building_part", "landuse", "water", "heritage", "worship", "amenity", "shop", "food", "market",
             "power_site", "man_made", "railway"}


def ingest():
    import osmium
    from .h3grid import to_map
    M = load_map()
    ras, names, areas = provinces()
    STORE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STORE.with_suffix(".part")
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.executescript("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;" + SCHEMA)
    buf, n, t0 = [], 0, time.time()

    def flush():
        nonlocal buf, n
        if not buf:
            return
        lon = np.array([r[5] for r in buf]), np.array([r[6] for r in buf])
        mx, my = to_map(*lon)
        tx, ty = np.floor(mx / SIDE).astype(np.int64), np.floor(my / SIDE).astype(np.int64)
        pv = prov_of(ras, *lon)
        db.executemany("INSERT INTO feat VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                       [(int(a), int(b), int(p)) + r for a, b, p, r in zip(tx, ty, pv, buf)])
        n += len(buf)
        buf = []
        print(f"    {n:,} rows, {time.time() - t0:.0f} s", flush=True)

    keys = sorted(M[2])
    akeys = ["building", "building:part", "landuse", "landcover", "natural", "leisure", "water", "waterway", "amenity",
             "man_made", "place", "historic", "shop", "power", "tourism", "railway"]
    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_areas(osmium.filter.KeyFilter(*akeys))
          .with_filter(osmium.filter.KeyFilter(*keys)))
    for o in fp:
        if o.is_relation():
            continue
        t = o.tags
        if o.is_area() and o.from_way():
            continue  # (the way itself is kept)
        tags = {k: v for k, v in t}
        c = classify(tags, M)
        if not c:
            continue
        fam, arch = c
        if o.is_node():
            if not o.location.valid():
                continue
            lon, lat = o.location.lon, o.location.lat
            buf.append((fam, arch, "n", o.id, "p", lon, lat, 0.0, 0.0, None, json.dumps(tags, ensure_ascii=False)))
        elif o.is_way():
            ll = [(nd.lon, nd.lat) for nd in o.nodes if nd.location.valid()]
            if len(ll) < 2:
                continue
            closed = ll[0] == ll[-1] and len(ll) >= 4
            ring = ll[:-1] if closed else ll
            L, A = metres(ll)
            area = closed and fam in AREA_FAMS and tags.get("area") != "no" and not (
                fam == "water" and tags.get("waterway") in ("river", "stream", "canal", "ditch", "drain"))
            lon, lat = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
            buf.append((fam, arch, "w", o.id, "a" if area else "l", lon, lat, L, A if area else 0.0, enc([ring]),
                        json.dumps(tags, ensure_ascii=False)))
        elif o.is_area():
            rings, A = [], 0.0
            for r in o.outer_rings():
                ll = [(nd.lon, nd.lat) for nd in r if nd.location.valid()]
                if len(ll) < 4:
                    continue
                rings.append(ll[:-1])
                A += metres(ll)[1]
                for h in o.inner_rings(r):
                    hl = [(nd.lon, nd.lat) for nd in h if nd.location.valid()]
                    if len(hl) >= 4:
                        rings.append(hl[:-1])
                        A -= metres(hl)[1]
            if not rings:
                continue
            r0 = rings[0]
            # ponytail: the relation's anchor is its first outer ring's vertex mean (a long river's is far off its body)
            buf.append((fam, arch, "r", o.orig_id(), "m", sum(p[0] for p in r0) / len(r0), sum(p[1] for p in r0) / len(r0),
                        0.0, max(A, 0.0), enc(rings), json.dumps(tags, ensure_ascii=False)))
        if len(buf) >= 200_000:
            flush()
    flush()
    db.executescript("CREATE INDEX tile ON feat(tx, ty); CREATE INDEX fam ON feat(fam, prov);")
    db.executemany("INSERT INTO meta VALUES (?, ?)", [
        ("osm_date", OSM_DATE), ("pbf", PBF.name), ("built", time.strftime("%Y-%m-%d")), ("rows", str(n)),
        ("provinces", json.dumps([[c, nm, round(a, 1)] for (c, nm), a in zip(names, areas[1:])], ensure_ascii=False)),
        ("tiling", f"z{Z} over the atlas map units (game_streets.py): tx = floor(map x / {SIDE}), ty = floor(map y / {SIDE})"),
        ("map_sha", __import__("hashlib").sha256(MAP.read_bytes()).hexdigest()[:12])])
    db.commit()
    db.close()
    tmp.replace(STORE)
    print(f"    {STORE}: {n:,} rows in {time.time() - t0:.0f} s")


def tile_rows(db, tx, ty, fams=None, pad=0):
    """Rows of the tile (and its neighbours within pad tiles) → [(fam, arch, otype, oid, kind, lon, lat, geom, tags)]."""
    q = ("SELECT fam, arch, otype, oid, kind, lon, lat, geom, tags FROM feat WHERE tx BETWEEN ? AND ? AND ty BETWEEN ? AND ?"
         + (f" AND fam IN ({','.join('?' * len(fams))})" if fams else ""))
    return db.execute(q, (tx - pad, tx + pad, ty - pad, ty + pad, *(fams or ()))).fetchall()


# --- a street tile's extras (game_streets.py) -------------------------------------------------------------------------
POINT_FAMS = ("tree", "lamp", "signal", "bus_stop", "shelter", "bench", "bin", "hydrant", "power_pole", "power_site", "sign",
              "shop", "food", "amenity", "market", "worship", "man_made", "heritage", "barrier")
LINE_FAMS = ("power_line", "tree_row", "barrier")
POI_FAMS = {"shop", "food", "amenity", "market", "worship", "heritage"}
_DB = {}


def _db():
    if "c" not in _DB:  # (one connection per process: the builder's pool forks)
        _DB["c"] = sqlite3.connect(f"file:{STORE}?mode=ro", uri=True)
    return _DB["c"]


def _seg_d(px, py, S):
    """Distances from (px, py) to segments S (n × 4: ax, ay, bx, by) → (d array, t array)."""
    ax, ay, bx, by = S[:, 0], S[:, 1], S[:, 2], S[:, 3]
    dx, dy = bx - ax, by - ay
    L2 = np.maximum(dx * dx + dy * dy, 1e-9)
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1)
    return np.hypot(ax + t * dx - px, ay + t * dy - py), t


def tile_extras(tx, ty, H, local, rings, roads, M, include_mapillary=False):
    """The full-tag store's things for street tile (tx, ty): local(lon array, lat array) → (x list, y list) in the tile's
    metres; rings: the tile's own footprints (local, for shop signs on walls); roads: rows [cls, x0, y0, …] (local).
    → {parts: [(ring, tags)], things: {arch: [ids], pts: [[a, x, y, heading, nature]], lines: [[a, nature, x0, y0, …]]},
    count: {family: n}}. nature 0 = measured (place and kind from OSM), 1 = measured place, kind from the fill rule
    (a tree without a species: arch index -1, the client's region mix), 2 = detected by Mapillary (when
    include_mapillary=True; by default Mapillary signs live in their own separate ODbL layer web/data/game/mapillary-signs.json)."""
    from .game_city import inside_ring, clip_line, simplify_line
    db = _db()
    rows = tile_rows(db, tx, ty, fams=POINT_FAMS + LINE_FAMS + ("building_part",), pad=1)
    rows += db.execute("SELECT fam, arch, otype, oid, kind, lon, lat, geom, tags FROM feat WHERE tx=? AND ty=? AND fam='building'"
                       " AND (json_extract(tags, '$.shop') IS NOT NULL OR json_extract(tags, '$.amenity') IS NOT NULL"
                       " OR json_extract(tags, '$.craft') IS NOT NULL)", (tx, ty)).fetchall()
    arch, aix = [], {}
    def A(a):
        if a is None:
            return -1
        if a not in aix:
            aix[a] = len(arch)
            arch.append(a)
        return aix[a]
    seg = []
    for r in roads:
        if r[0] <= 4:
            for i in range(1, len(r) - 3, 2):
                seg.append((r[i], r[i + 1], r[i + 2], r[i + 3]))
    S = np.array(seg, float).reshape(-1, 4)
    pts, lines, parts, count = [], [], [], {}
    # anchors → local metres, once
    lon = np.array([r[5] for r in rows]); lat = np.array([r[6] for r in rows])
    X, Y = local(lon, lat) if len(rows) else ([], [])
    for (fam, _, otype, oid, kind, _, _, geom, tj), x, y in zip(rows, X, Y):
        tags = json.loads(tj)
        if fam == "building":  # a shop, an amenity or a craft mapped on its building: its POI
            t2 = {k: v for k, v in tags.items() if not k.startswith("building")}
            c = classify(t2, M)
            if not c or c[0] not in POI_FAMS | {"amenity"}:
                continue
            fam, a = c
            kind = "p"
        else:
            c = classify(tags, M)
            if not c:
                continue
            fam, a = c
        if fam == "building_part":
            if kind in ("a", "m") and abs(x) <= H and abs(y) <= H:
                for rr in dec(geom)[:1]:
                    xs, ys = local(np.array([p[0] for p in rr]), np.array([p[1] for p in rr]))
                    parts.append((list(zip(xs, ys)), tags))
            continue
        if kind == "l" and fam in LINE_FAMS:
            rr = dec(geom)[0]
            xs, ys = local(np.array([p[0] for p in rr]), np.array([p[1] for p in rr]))
            if fam == "power_line" and tags.get("location") in ("underground", "underwater") or tags.get("power") == "cable":
                continue
            key = a + ":minor_line" if fam == "power_line" and tags.get("power") == "minor_line" else a
            for piece in clip_line(list(zip(xs, ys)), H):  # (only inside the tile: each tile draws its own part)
                sl = simplify_line(piece, 0.5)
                if sl and len(sl) >= 2:
                    lines.append([A(key), 0] + [round(v, 1) for p in sl for v in p])
                    count[fam] = count.get(fam, 0) + 1
            continue
        if kind != "p" and fam not in POI_FAMS:
            continue  # (areas: land use, a barrier ring … are the country layer's or the lines')
        if abs(x) > H or abs(y) > H:
            continue
        if fam == "barrier" and a not in ("prop.barrier.gate", "prop.barrier.bollard"):
            continue
        nature = 0 if a is not None or fam != "tree" else 1
        hd = 0.0
        if fam in POI_FAMS or fam in ("bus_stop", "shelter"):
            hd, x, y = _front(x, y, rings, S, inside_ring)
        elif len(S):  # face the nearest road
            d, t = _seg_d(x, y, S)
            k = int(d.argmin())
            hd = math.atan2(S[k, 1] + t[k] * (S[k, 3] - S[k, 1]) - y, S[k, 0] + t[k] * (S[k, 2] - S[k, 0]) - x)
        if a is None and fam != "tree":
            continue
        pts.append([A(a), round(x, 1), round(y, 1), round(hd, 2), nature])
        count[fam] = count.get(fam, 0) + 1
    mf = MLY / f"{tx}_{ty}.json"  # Mapillary detections (ODbL 1.0; kept separate by default via mapillary_signs.py)
    if include_mapillary and mf.exists() and (Y := mly_map()):
        for a, x, y in mly_things(json.loads(mf.read_text()), local, H, pts, lambda i: arch[i] if i >= 0 else None, Y):
            hd = 0.0
            if len(S):
                d, t = _seg_d(x, y, S)
                k = int(d.argmin())
                hd = math.atan2(S[k, 1] + t[k] * (S[k, 3] - S[k, 1]) - y, S[k, 0] + t[k] * (S[k, 2] - S[k, 0]) - x)
            pts.append([A(a), round(x, 1), round(y, 1), round(hd, 2), 2])
            count["mapillary"] = count.get("mapillary", 0) + 1
    return dict(parts=parts, things=dict(arch=arch, pts=pts, lines=lines), count=count)


def _front(x, y, rings, S, inside_ring):
    """A POI in a footprint → its sign on the wall facing the nearest road: (heading out, x, y) 0.15 m out of the wall;
    outside any footprint: facing the nearest road, where it is."""
    for r in rings:
        xs = [p[0] for p in r]
        if not (min(xs) <= x <= max(xs)) or not inside_ring(x, y, r):
            continue
        best = None
        for i in range(len(r)):
            (ax, ay), (bx, by) = r[i], r[(i + 1) % len(r)]
            L = math.hypot(bx - ax, by - ay)
            if L < 1.5:
                continue
            nx, ny = (by - ay) / L, -(bx - ax) / L
            if nx * (x - ax) + ny * (y - ay) > 0:  # (the POI is inside: the outward normal points away from it)
                nx, ny = -nx, -ny
            mx, my = (ax + bx) / 2 + nx * 3, (ay + by) / 2 + ny * 3
            d = float(_seg_d(mx, my, S)[0].min()) if len(S) else 99.0
            if best is None or d < best[0]:
                t = max(0.15, min(0.85, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (L * L)))
                best = (d, math.atan2(ny, nx), ax + t * (bx - ax) + nx * 0.15, ay + t * (by - ay) + ny * 0.15)
        if best:
            return best[1], best[2], best[3]
    if len(S):
        d, t = _seg_d(x, y, S)
        k = int(d.argmin())
        return math.atan2(S[k, 1] + t[k] * (S[k, 3] - S[k, 1]) - y, S[k, 0] + t[k] * (S[k, 2] - S[k, 0]) - x), x, y
    return 0.0, x, y


# --- coverage --------------------------------------------------------------------------------------------------------
CAR = ("motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
       "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link")


def coverage(md_out=None):
    db = sqlite3.connect(STORE)
    meta = dict(db.execute("SELECT k, v FROM meta"))
    provs = json.loads(meta["provinces"])
    P = {i: dict(pcode=c, name=n, area_km2=a) for i, (c, n, a) in enumerate(provs, 1)}
    P[0] = dict(pcode=None, name="(outside the provinces: sea, islands, border)", area_km2=None)
    for p in P.values():
        p.update(buildings=0, building_parts=0, bld_levels=0, bld_height=0, bld_roof_shape=0, bld_any3d=0,
                 bld_area_km2=0.0, trees=0, tree_species=0, tree_rows_km=0.0, street_lamps=0, power_poles=0,
                 power_line_km=0.0, traffic_signs=0, crossings=0, signals=0, bus_stops=0, road_km=0.0, road_lanes_km=0.0,
                 road_maxspeed_km=0.0, road_width_km=0.0, road_surface_km=0.0, road_sidewalk_km=0.0, road_lit_km=0.0,
                 shops=0, amenities=0, food=0, worship=0, pois_hours=0, landuse_areas=0, landuse_km2=0.0,
                 landuse_detail=0, barriers=0, water_width=0, waterways=0, benches=0, bins=0, hydrants=0)
    J = "json_extract(tags, '$.\"{}\"')"
    def q(sql, *a):
        return db.execute(sql, a).fetchall()
    for prov, n, lv, h, rs, any3d, area in q(
            f"SELECT prov, count(*), sum({J.format('building:levels')} IS NOT NULL), sum({J.format('height')} IS NOT NULL),"
            f" sum({J.format('roof:shape')} IS NOT NULL), sum({J.format('building:levels')} IS NOT NULL OR "
            f"{J.format('height')} IS NOT NULL OR {J.format('roof:shape')} IS NOT NULL), sum(area_m2) FROM feat "
            "WHERE fam='building' GROUP BY prov"):
        P[prov].update(buildings=n, bld_levels=lv, bld_height=h, bld_roof_shape=rs, bld_any3d=any3d, bld_area_km2=area / 1e6)
    simple = {"building_part": "building_parts", "lamp": "street_lamps", "sign": "traffic_signs", "crossing": "crossings",
              "signal": "signals", "bus_stop": "bus_stops", "shop": "shops", "amenity": "amenities", "food": "food",
              "worship": "worship", "barrier": "barriers", "bench": "benches", "bin": "bins", "hydrant": "hydrants"}
    for prov, fam, n in q("SELECT prov, fam, count(*) FROM feat GROUP BY prov, fam"):
        if fam in simple:
            P[prov][simple[fam]] = n
    for prov, n, sp in q(f"SELECT prov, count(*), sum({J.format('species')} IS NOT NULL OR {J.format('genus')} IS NOT NULL "
                         f"OR {J.format('species:vi')} IS NOT NULL OR {J.format('taxon')} IS NOT NULL) FROM feat WHERE fam='tree' GROUP BY prov"):
        P[prov].update(trees=n, tree_species=sp)
    for prov, km in q("SELECT prov, sum(len_m)/1000 FROM feat WHERE fam='tree_row' GROUP BY prov"):
        P[prov]["tree_rows_km"] = km
    for prov, n in q(f"SELECT prov, count(*) FROM feat WHERE fam='power_pole' GROUP BY prov"):
        P[prov]["power_poles"] = n
    for prov, km in q("SELECT prov, sum(len_m)/1000 FROM feat WHERE fam='power_line' GROUP BY prov"):
        P[prov]["power_line_km"] = km
    ph = ",".join("?" * len(CAR))
    for row in q(f"SELECT prov, sum(len_m), sum(len_m * ({J.format('lanes')} IS NOT NULL)), sum(len_m * ({J.format('maxspeed')} IS NOT NULL)),"
                 f" sum(len_m * ({J.format('width')} IS NOT NULL)), sum(len_m * ({J.format('surface')} IS NOT NULL)),"
                 f" sum(len_m * ({J.format('sidewalk')} IS NOT NULL OR {J.format('sidewalk:both')} IS NOT NULL OR {J.format('sidewalk:left')} IS NOT NULL OR {J.format('sidewalk:right')} IS NOT NULL)),"
                 f" sum(len_m * ({J.format('lit')} IS NOT NULL)) FROM feat WHERE fam='road' AND {J.format('highway')} IN ({ph}) GROUP BY prov", *CAR):
        prov, L, ln, ms, w, s, sw, lit = row
        P[prov].update(road_km=L / 1000, road_lanes_km=ln / 1000, road_maxspeed_km=ms / 1000, road_width_km=w / 1000,
                       road_surface_km=s / 1000, road_sidewalk_km=sw / 1000, road_lit_km=lit / 1000)
    for prov, n, hrs in q(f"SELECT prov, count(*), sum({J.format('opening_hours')} IS NOT NULL) FROM feat WHERE fam IN "
                          "('shop','amenity','food','market','worship') GROUP BY prov"):
        P[prov]["pois_hours"] = hrs
    for prov, n, a, det in q(f"SELECT prov, count(*), sum(area_m2), sum(arch IS NOT NULL) FROM feat WHERE fam='landuse' AND kind IN ('a','m') GROUP BY prov"):
        P[prov].update(landuse_areas=n, landuse_km2=a / 1e6, landuse_detail=det)
    for prov, n, w in q(f"SELECT prov, count(*), sum({J.format('width')} IS NOT NULL) FROM feat WHERE fam='water' AND kind='l' GROUP BY prov"):
        P[prov].update(waterways=n, water_width=w)
    rows = []
    pct = lambda a, b: round(100 * a / b, 1) if b else None  # noqa: E731
    for i, p in sorted(P.items()):
        A = p["area_km2"]
        rows.append(dict(
            id=i, pcode=p["pcode"], name=p["name"], area_km2=round(A, 1) if A else None,
            buildings=p["buildings"], buildings_per_km2=round(p["buildings"] / A, 2) if A else None,
            building_cover_pct=pct(p["bld_area_km2"], A) if A else None,
            building_parts=p["building_parts"], bld_levels_pct=pct(p["bld_levels"], p["buildings"]),
            bld_height_pct=pct(p["bld_height"], p["buildings"]), bld_roof_shape_pct=pct(p["bld_roof_shape"], p["buildings"]),
            bld_any3d_pct=pct(p["bld_any3d"], p["buildings"]),
            trees=p["trees"], tree_species_pct=pct(p["tree_species"], p["trees"]), tree_rows_km=round(p["tree_rows_km"], 1),
            street_lamps=p["street_lamps"], power_poles=p["power_poles"], power_line_km=round(p["power_line_km"], 1),
            traffic_signs=p["traffic_signs"], crossings=p["crossings"], signals=p["signals"], bus_stops=p["bus_stops"],
            benches=p["benches"], bins=p["bins"], hydrants=p["hydrants"], barriers=p["barriers"],
            road_km=round(p["road_km"], 1), lanes_pct=pct(p["road_lanes_km"], p["road_km"]),
            maxspeed_pct=pct(p["road_maxspeed_km"], p["road_km"]), width_pct=pct(p["road_width_km"], p["road_km"]),
            surface_pct=pct(p["road_surface_km"], p["road_km"]), sidewalk_pct=pct(p["road_sidewalk_km"], p["road_km"]),
            lit_pct=pct(p["road_lit_km"], p["road_km"]),
            shops=p["shops"], food=p["food"], amenities=p["amenities"], worship=p["worship"],
            poi_opening_hours=p["pois_hours"], landuse_areas=p["landuse_areas"],
            landuse_cover_pct=pct(p["landuse_km2"], A) if A else None, landuse_mapped_to_archetype=p["landuse_detail"],
            waterways=p["waterways"], waterway_width_pct=pct(p["water_width"], p["waterways"])))
    fam = dict(q("SELECT fam, count(*) FROM feat GROUP BY fam"))
    arch = q("SELECT arch, count(*) FROM feat WHERE arch IS NOT NULL GROUP BY arch ORDER BY 2 DESC")
    doc = dict(version=1, osm_date=meta["osm_date"], pbf=meta["pbf"], built=time.strftime("%Y-%m-%d"),
               rules=["Counts from the full-tag store (pipeline/build/osm_full.py) of the Geofabrik extract; a feature's "
                      "province is the OCHA COD-AB 2025 admin-1 cell (0.005°) holding its anchor (node; a way's vertex "
                      "mean; a multipolygon's first outer ring's vertex mean). Areas from that raster (±1 %).",
                      "Shares (pct) of buildings carry a tag; road shares are by length over car roads (motorway … "
                      "living_street and links). Trees with species = species, genus, species:vi or taxon tagged."],
               families=fam, archetypes=dict(arch), provinces=rows)
    COVERAGE.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    print(f"    {COVERAGE}")
    if md_out:
        md_out.write_text(markdown(doc))
        print(f"    {md_out}")
    return doc


def markdown(doc):
    rows = [r for r in doc["provinces"] if r["pcode"]]
    tot = lambda k: sum(r[k] or 0 for r in doc["provinces"])  # noqa: E731
    L = [f"# OSM coverage per province (extract {doc['pbf']}, {doc['osm_date']})", "",
         *[f"- {r}" for r in doc["rules"]], "",
         f"Totals: {tot('buildings'):,} buildings ({tot('building_parts'):,} parts), {tot('trees'):,} trees, "
         f"{tot('street_lamps'):,} street lamps, {tot('power_poles'):,} power poles/towers, {tot('power_line_km'):,.0f} km "
         f"power lines, {tot('traffic_signs'):,} traffic signs, {tot('crossings'):,} crossings, {tot('signals'):,} "
         f"signals, {tot('bus_stops'):,} bus stops, {tot('shops'):,} shops, {tot('food'):,} food places, "
         f"{tot('amenities'):,} other amenities, {tot('road_km'):,.0f} km car roads.", "",
         "| Province | bld/km² | levels % | height % | roof % | trees | species % | lamps | poles | power km | signs | "
         "crossings | lanes % | maxspeed % | width % | sidewalk % | shops | food | amen. | landuse % |",
         "|---|" + "---:|" * 19]
    for r in sorted(rows, key=lambda r: -(r["buildings_per_km2"] or 0)):
        f = lambda v: "–" if v is None else f"{v:,}" if isinstance(v, int) else f"{v:,.1f}"  # noqa: E731
        L.append("| " + " | ".join([r["name"]] + [f(r[k]) for k in (
            "buildings_per_km2", "bld_levels_pct", "bld_height_pct", "bld_roof_shape_pct", "trees", "tree_species_pct",
            "street_lamps", "power_poles", "power_line_km", "traffic_signs", "crossings", "lanes_pct", "maxspeed_pct",
            "width_pct", "sidewalk_pct", "shops", "food", "amenities", "landuse_cover_pct")]) + " |")
    L += ["", "Families: " + ", ".join(f"{k} {v:,}" for k, v in sorted(doc["families"].items(), key=lambda x: -x[1])),
          "", "Top archetypes: " + ", ".join(f"{k} {v:,}" for k, v in list(doc["archetypes"].items())[:30])]
    return "\n".join(L) + "\n"


# --- Google Open Buildings v3 (gap fill) -----------------------------------------------------------------------------
GOB = RAW / "big" / "game_google_buildings"
GOB_TILES = "https://openbuildings-public-dot-gweb-research.uw.r.appspot.com/public/tiles.geojson"
GOB_MIN_CONF = 0.70  # rows below this confidence are dropped at fetch (the v3 paper's high-precision threshold ~0.75)


def _gob_part(job):
    """Stream one S2 tile's CSV (gzip) and keep the rows whose centre is in a Vietnamese province → vn_<id>.csv.gz."""
    import gzip
    import urllib.request
    tid, url = job
    out = GOB / f"vn_{tid}.csv.gz"
    if out.exists():
        return tid, -1, 0
    ras, _, _ = provinces()
    tmp = out.with_suffix(".part")
    kept = seen = 0
    with urllib.request.urlopen(url, timeout=120) as r, gzip.open(r, "rt") as f, gzip.open(tmp, "wt", 6) as w:
        w.write(f.readline())  # header: latitude,longitude,area_in_meters,confidence,geometry,full_plus_code
        lat, lon, keep = [], [], []
        def flush():
            nonlocal kept
            if not keep:
                return
            m = prov_of(ras, np.array(lon), np.array(lat)) > 0
            for ok, line in zip(m.tolist(), keep):
                if ok:
                    w.write(line)
            kept += int(m.sum())
            lat.clear(); lon.clear(); keep.clear()
        for line in f:
            seen += 1
            a, b, _, c, _ = line.split(",", 4)
            y, x = float(a), float(b)
            if not (LON0 < x < LON1 and LAT0 < y < LAT1) or float(c) < GOB_MIN_CONF:
                continue
            lat.append(y); lon.append(x); keep.append(line)
            if len(keep) >= 200_000:
                flush()
        flush()
    tmp.replace(out)
    return tid, seen, kept


def fetch_google():
    """The v3 S2 level-4 tiles meeting Vietnam's box, filtered to its provinces (data/raw/big/game_google_buildings)."""
    import urllib.request
    from multiprocessing import Pool
    GOB.mkdir(parents=True, exist_ok=True)
    idx = json.loads(urllib.request.urlopen(GOB_TILES, timeout=60).read())
    jobs = []
    for f in idx["features"]:
        g = f["geometry"]["coordinates"]
        cs = g[0] if f["geometry"]["type"] == "Polygon" else g[0][0]
        lo, la = [c[0] for c in cs], [c[1] for c in cs]
        if max(lo) > 102.1 and min(lo) < 109.5 and max(la) > 8.3 and min(la) < 23.4:
            jobs.append((f["properties"]["tile_id"], f["properties"]["tile_url"]))
    (GOB / "tiles.geojson").write_text(json.dumps(idx))
    man = {}
    with Pool(len(jobs)) as pool:
        for tid, seen, kept in pool.imap_unordered(_gob_part, jobs):
            print(f"    Google tile {tid}: {seen:,} rows read, {kept:,} kept", flush=True)
            man[f"vn_{tid}.csv.gz"] = dict(url=dict(jobs)[tid], retrieved=time.strftime("%Y-%m-%d"), rows_read=seen,
                                            rows_kept=kept, filter=f"centre in a Vietnamese province (COD-AB 2025 admin 1, "
                                            f"{GRID}° raster), confidence ≥ {GOB_MIN_CONF}")
    mf = GOB / "manifest.json"
    old = json.loads(mf.read_text()) if mf.exists() else {}
    old.update({k: v for k, v in man.items() if v["rows_read"] >= 0})
    mf.write_text(json.dumps(old, indent=1) + "\n")


# --- Mapillary map features (derived sign metadata only, no images): source mapillary_points, ODbL 1.0 ---------------
MLY = RAW / "big" / "mapillary_points"
MLY_TOKEN_FILE = "~/.config/vnciv/mapillary_token"
MLY_API = "https://graph.mapillary.com/map_features"
MLY_TILES_API = "https://tiles.mapillary.com/maps/vtp/mly_map_feature_traffic_sign/2/14"
MLY_COV_API = "https://tiles.mapillary.com/maps/vtp/mly1_public/2/8"
MLY_DEFAULT_CITIES = ("hn", "dn", "hcm")
MLY_CITY_PROVS = {"hn": "VN01", "dn": "VN48", "hcm": "VN79"}
MLY_SCENE_R_M = 6000


def mly_token():
    """The Mapillary client token: ~/.config/vnciv/mapillary_token (chmod 600), else $MAPILLARY_TOKEN, else None.
    Never printed or logged."""
    import os
    import stat
    from pathlib import Path
    f = Path(MLY_TOKEN_FILE).expanduser()
    if f.exists():
        if f.stat().st_mode & (stat.S_IRWXG | stat.S_IRWXO):
            print(f"    Mapillary: {MLY_TOKEN_FILE} is readable by others: chmod 600 it", flush=True)
        t = f.read_text().strip()
        if t:
            return t
    return os.environ.get("MAPILLARY_TOKEN", "").strip() or None


def tile_bbox(tx, ty):
    """A z12 street tile → (lon0, lat0, lon1, lat1) (the inverse of h3grid.to_map on its corners)."""
    from .h3grid import _ALB, FRAME, MARGIN, UNIT
    lo, la = [], []
    for mx, my in ((tx * SIDE, ty * SIDE), ((tx + 1) * SIDE, ty * SIDE), (tx * SIDE, (ty + 1) * SIDE), ((tx + 1) * SIDE, (ty + 1) * SIDE)):
        lon, lat = _ALB.inverse((mx - MARGIN) / UNIT + FRAME["min_x"], FRAME["max_y"] - (my - MARGIN) / UNIT)
        lo.append(lon); la.append(lat)
    return min(lo), min(la), max(lo), max(la)


def _is_occupied_tile(k):
    try:
        from .game_streets import occupied
        return occupied(k)
    except Exception:
        return False


def mly_tiles(cities=MLY_DEFAULT_CITIES, scope="urban", manifest_path=ROOT / "web" / "data" / "game" / "manifest.json",
              store_path=STORE):
    """Target z12 tiles for fetch_mapillary: scope 'scene' | 'urban' (default) | 'province' | 'all'.
    Always excludes Hoàng Sa (occupied) and returns a deterministically sorted [(tx, ty), ...]."""
    from pathlib import Path
    if scope not in ("scene", "urban", "province", "all"):
        raise ValueError(f"Unknown Mapillary scope {scope!r} (expected scene, urban, province, or all)")
    manifest_path, store_path = Path(manifest_path), Path(store_path)
    if isinstance(cities, str):
        cities = [c.strip() for c in cities.split(",") if c.strip()]
    else:
        cities = [c.strip() for c in cities if str(c).strip()]

    have_store = store_path.exists()
    db = sqlite3.connect(f"file:{store_path}?mode=ro", uri=True) if have_store else None
    try:
        if scope == "all":
            if db is None:
                raise FileNotFoundError(f"Missing {store_path} for scope='all'")
            raw = {(int(tx), int(ty)) for tx, ty in db.execute("SELECT DISTINCT tx, ty FROM feat").fetchall()}
            return sorted(k for k in raw if not _is_occupied_tile(k))

        if not cities:
            cities = list(MLY_DEFAULT_CITIES)
        man = json.loads(manifest_path.read_text(encoding="utf-8"))
        by_id = {c["id"]: c for c in man.get("cities", [])}
        selected = []
        for cid in cities:
            if cid not in by_id:
                raise ValueError(f"Unknown city id {cid!r} in {manifest_path}")
            selected.append(by_id[cid])

        prov_idx_map = {}
        if db is not None:
            meta = dict(db.execute("SELECT k, v FROM meta").fetchall())
            provs = json.loads(meta.get("provinces", "[]"))
            by_code = {code: i for i, (code, _, _) in enumerate(provs, 1)}
            by_name = {nm.lower(): i for i, (_, nm, _) in enumerate(provs, 1)}
            for c in selected:
                pcode = MLY_CITY_PROVS.get(c["id"])
                pid = by_code.get(pcode) if pcode else by_name.get(str(c.get("province", "")).lower())
                if pid is not None:
                    prov_idx_map[c["id"]] = pid

        out = set()
        if scope == "scene":
            all_db = {(int(tx), int(ty)) for tx, ty in db.execute("SELECT DISTINCT tx, ty FROM feat").fetchall()} if db else None
            for c in selected:
                mx, my = c["map"]["x"], c["map"]["y"]
                hu = c["half_m"] / 200.0
                for tx in range(math.floor((mx - hu) / SIDE), math.floor((mx + hu) / SIDE) + 1):
                    for ty in range(math.floor((my - hu) / SIDE), math.floor((my + hu) / SIDE) + 1):
                        if all_db is None or (tx, ty) in all_db:
                            out.add((tx, ty))
            return sorted(k for k in out if not _is_occupied_tile(k))

        if scope == "province":
            if db is None:
                raise FileNotFoundError(f"Missing {store_path} for scope='province'")
            pids = sorted({prov_idx_map[c["id"]] for c in selected if c["id"] in prov_idx_map})
            if not pids:
                return []
            q = f"SELECT DISTINCT tx, ty FROM feat WHERE prov IN ({','.join('?' * len(pids))})"
            out = {(int(tx), int(ty)) for tx, ty in db.execute(q, pids).fetchall()}
            return sorted(k for k in out if not _is_occupied_tile(k))

        # scope == "urban": union of city_tiles in those provinces + 6 km around each requested scene origin
        from .game_streets import city_tiles
        urban_tiles = city_tiles()
        r_units = MLY_SCENE_R_M / 200.0 + SIDE
        for c in selected:
            mx, my = c["map"]["x"], c["map"]["y"]
            pid = prov_idx_map.get(c["id"])
            if db is not None and pid is not None:
                ptiles = {(int(tx), int(ty)) for tx, ty in db.execute("SELECT DISTINCT tx, ty FROM feat WHERE prov=?", (pid,)).fetchall()}
                out |= ptiles & urban_tiles
                out |= {(tx, ty) for tx, ty in ptiles
                        if math.hypot((tx + 0.5) * SIDE - mx, (ty + 0.5) * SIDE - my) <= r_units}
            else:
                x0, x1 = math.floor((mx - r_units) / SIDE), math.floor((mx + r_units) / SIDE)
                y0, y1 = math.floor((my - r_units) / SIDE), math.floor((my + r_units) / SIDE)
                for tx in range(x0, x1 + 1):
                    for ty in range(y0, y1 + 1):
                        if math.hypot((tx + 0.5) * SIDE - mx, (ty + 0.5) * SIDE - my) <= r_units:
                            out.add((tx, ty))
        return sorted(k for k in out if not _is_occupied_tile(k))
    finally:
        if db is not None:
            db.close()


class _RateLimiter:
    """Thread-safe request pacer (global requests/sec + shared Retry-After pause on HTTP 429)."""

    def __init__(self, rps=2.0):
        import threading
        self._lock = threading.Lock()
        self._interval = 1.0 / max(float(rps), 0.05) if rps and rps > 0 else 0.0
        self._next = 0.0
        self._pause_until = 0.0

    def wait(self):
        while True:
            with self._lock:
                now = time.monotonic()
                target = max(self._next, self._pause_until, now)
                wait_s = target - now
                if wait_s <= 0:
                    self._next = now + self._interval
                    return
                self._next = target + self._interval
            time.sleep(wait_s)
            with self._lock:
                if time.monotonic() >= self._pause_until:
                    return

    def backoff(self, seconds):
        delay = max(0.0, float(seconds))
        if delay <= 0:
            return
        with self._lock:
            until = time.monotonic() + delay
            if until > self._pause_until:
                self._pause_until = until
            if until > self._next:
                self._next = until
        time.sleep(delay)


def _retry_after(headers, fallback):
    if not headers:
        return fallback
    val = headers.get("Retry-After")
    if not val:
        return fallback
    try:
        return max(0.5, float(val))
    except ValueError:
        return fallback


def _mly_tile(tx, ty, token, limiter=None, out_dir=MLY, opener=None):
    """One street tile's map features → data/raw/big/mapillary_points/<tx>_<ty>.json [[value, lon, lat, last_seen_ms]]
    (a full page splits the box in four; respects rate limits and Retry-After)."""
    import random
    import urllib.error
    import urllib.parse
    import urllib.request
    from pathlib import Path
    out_dir = Path(out_dir)
    out = out_dir / f"{tx}_{ty}.json"
    if out.exists():
        return tx, ty, -1
    out_dir.mkdir(parents=True, exist_ok=True)
    open_fn = opener or urllib.request.urlopen
    rows, boxes = [], [tile_bbox(tx, ty)]
    while boxes:
        b = boxes.pop()
        q = urllib.parse.urlencode(dict(access_token=token, fields="id,object_value,geometry,last_seen_at", limit=2000,
                                        bbox=",".join(f"{v:.6f}" for v in b)))
        data = None
        for k in range(6):
            if limiter is not None:
                limiter.wait()
            try:
                resp = open_fn(f"{MLY_API}?{q}", timeout=60)
                try:
                    data = json.loads(resp.read()).get("data", [])
                finally:
                    if hasattr(resp, "close"):
                        resp.close()
                break
            except urllib.error.HTTPError as e:  # (the message names no URL: it carries the token)
                if e.code in (401, 403):
                    raise RuntimeError(f"Mapillary: authentication failed (HTTP {e.code}) — check {MLY_TOKEN_FILE}") from None
                if e.code == 429:
                    if k == 5:
                        raise RuntimeError(f"Mapillary tile {tx}/{ty}: HTTP 429") from None
                    delay = _retry_after(getattr(e, "headers", None), min(300.0, 15.0 * (2 ** k))) + random.uniform(0.1, 0.5)
                    if limiter is not None:
                        limiter.backoff(delay)
                    else:
                        time.sleep(delay)
                    continue
                if e.code in (500, 502, 503, 504) and k < 5:
                    time.sleep(min(60.0, float(2 ** k)) + random.uniform(0.05, 0.25))
                    continue
                raise RuntimeError(f"Mapillary tile {tx}/{ty}: HTTP {e.code}") from None
            except Exception as e:  # (the message names no URL: it carries the token)
                if k == 5:
                    raise RuntimeError(f"Mapillary tile {tx}/{ty}: {type(e).__name__}") from None
                time.sleep(min(60.0, float(2 ** k)))
        if len(data) >= 2000 and b[2] - b[0] > 1e-3:
            mx, my = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
            boxes += [(b[0], b[1], mx, my), (mx, b[1], b[2], my), (b[0], my, mx, b[3]), (mx, my, b[2], b[3])]
            continue
        for f in data:
            c = (f.get("geometry") or {}).get("coordinates")
            if c and b[0] <= c[0] < b[2] and b[1] <= c[1] < b[3]:
                rows.append([f.get("object_value"), round(c[0], 7), round(c[1], 7), f.get("last_seen_at")])
    tmp = out.with_suffix(".part")
    tmp.write_text(json.dumps(rows))
    tmp.replace(out)
    return tx, ty, len(rows)


def fetch_mapillary(workers=2, cities=MLY_DEFAULT_CITIES, scope="urban", rps=2.0, limit=None):
    """Map features (traffic signs) cached per tile (a rerun resumes).
    scope='nationwide' uses coverage-guided z14 vector tiles across all of Vietnam;
    city/province scopes use Graph API boxes starting with Hà Nội, Đà Nẵng, Hồ Chí Minh City."""
    if scope == "nationwide":
        return fetch_mapillary_nationwide(
            workers=6 if workers is None else workers,
            rps=10.0 if rps is None else rps,
            limit=limit,
        )
    from concurrent.futures import ThreadPoolExecutor
    token = mly_token()
    if not token:
        print(f"    Mapillary: no token ({MLY_TOKEN_FILE} or $MAPILLARY_TOKEN): skipped", flush=True)
        return
    if isinstance(cities, str):
        cities = [c.strip() for c in cities.split(",") if c.strip()]
    else:
        cities = list(cities)
    MLY.mkdir(parents=True, exist_ok=True)
    tiles = mly_tiles(cities=cities, scope=scope)
    if limit is not None:
        tiles = tiles[:max(0, int(limit))]
    limiter = _RateLimiter(rps=2.0 if rps is None else rps)
    n = got = skipped = 0
    with ThreadPoolExecutor(max_workers=max(1, int(2 if workers is None else workers))) as pool:
        for tx, ty, k in pool.map(lambda xy: _mly_tile(xy[0], xy[1], token, limiter=limiter), tiles):
            n += 1
            if k < 0:
                skipped += 1
            else:
                got += k
            if n % 100 == 0 or n == len(tiles):
                print(f"    Mapillary ({','.join(cities) or 'all'}/{scope}): {n:,} / {len(tiles):,} tiles "
                      f"({skipped:,} cached), {got:,} new features", flush=True)
    (MLY / "manifest.json").write_text(json.dumps({
        f"mapillary_points/{','.join(cities) or 'all'}_{scope}": dict(
            url=MLY_API, retrieved=time.strftime("%Y-%m-%d"), cities=cities, scope=scope,
            tiles=n, tiles_cached=skipped, features_new=got, fields="object_value, geometry, last_seen_at")
    }, indent=1) + "\n")


# --- Nationwide traffic-sign vector tiles (z8 coverage -> z14 traffic_sign MVT, zero deps) ----------------------
def _mvt_varint(b, i):
    v = s = 0
    while True:
        c = b[i]
        i += 1
        v |= (c & 0x7F) << s
        if not (c & 0x80):
            return v, i
        s += 7


def _mvt_zigzag(n):
    return (n >> 1) ^ -(n & 1)


def _mvt_skip(b, i, wt):
    if wt == 0:
        _, i = _mvt_varint(b, i)
    elif wt == 1:
        i += 8
    elif wt == 2:
        ln, i = _mvt_varint(b, i)
        i += ln
    elif wt == 5:
        i += 4
    return i


def _decode_mvt_layers(raw):
    """Decode Mapbox Vector Tile protobuf (optionally gzip-compressed) -> {name: (extent, keys, vals, [feat_bytes])}."""
    import gzip
    import struct
    if not raw:
        return {}
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    layers = {}
    i, n = 0, len(raw)
    while i < n:
        tag, i = _mvt_varint(raw, i)
        fn, wt = tag >> 3, tag & 7
        if fn == 3 and wt == 2:
            ln, i = _mvt_varint(raw, i)
            buf = raw[i:i + ln]
            i += ln
            name, ext, keys, vals, feats = "", 4096, [], [], []
            j, m = 0, len(buf)
            while j < m:
                t2, j = _mvt_varint(buf, j)
                f2, w2 = t2 >> 3, t2 & 7
                if w2 == 0:
                    v, j = _mvt_varint(buf, j)
                    if f2 == 5:
                        ext = v
                elif w2 == 2:
                    l2, j = _mvt_varint(buf, j)
                    sub = buf[j:j + l2]
                    j += l2
                    if f2 == 1:
                        name = sub.decode("utf-8", "replace")
                    elif f2 == 3:
                        keys.append(sub.decode("utf-8", "replace"))
                    elif f2 == 4:
                        k, p, val = 0, len(sub), None
                        while k < p:
                            t3, k = _mvt_varint(sub, k)
                            f3, w3 = t3 >> 3, t3 & 7
                            if f3 == 1 and w3 == 2:
                                l3, k = _mvt_varint(sub, k)
                                val = sub[k:k + l3].decode("utf-8", "replace")
                                k += l3
                            elif w3 == 0:
                                v3, k = _mvt_varint(sub, k)
                                val = _mvt_zigzag(v3) if f3 == 6 else (bool(v3) if f3 == 7 else v3)
                            elif w3 == 1:
                                val = struct.unpack("<d", sub[k:k + 8])[0]
                                k += 8
                            elif w3 == 5:
                                val = struct.unpack("<f", sub[k:k + 4])[0]
                                k += 4
                            else:
                                k = _mvt_skip(sub, k, w3)
                        vals.append(val)
                    elif f2 == 2:
                        feats.append(sub)
                else:
                    j = _mvt_skip(buf, j, w2)
            layers[name] = (ext, keys, vals, feats)
        else:
            i = _mvt_skip(raw, i, wt)
    return layers


def _mvt_feature(sub):
    """Parse one MVT Feature -> (gtype, tags_list, geom_list)."""
    j, m = 0, len(sub)
    tags, geom, gtype = [], [], 0
    while j < m:
        t2, j = _mvt_varint(sub, j)
        f2, w2 = t2 >> 3, t2 & 7
        if f2 == 3 and w2 == 0:
            gtype, j = _mvt_varint(sub, j)
        elif w2 == 2 and f2 in (2, 4):
            l2, j = _mvt_varint(sub, j)
            end = j + l2
            arr = tags if f2 == 2 else geom
            while j < end:
                v, j = _mvt_varint(sub, j)
                arr.append(v)
        else:
            j = _mvt_skip(sub, j, w2)
    return gtype, tags, geom


def _mvt_points_ll(raw, z, tx, ty, layer="traffic_sign"):
    """Decode Point/MultiPoint features from MVT `layer` -> [(lon, lat, props), ...]."""
    layers = _decode_mvt_layers(raw)
    info = layers.get(layer)
    if not info:
        return []
    ext, keys, vals, feats = info
    n = float(1 << z)
    out = []
    for sub in feats:
        gtype, tags, geom = _mvt_feature(sub)
        if gtype != 1 or not geom:
            continue
        props = {keys[tags[k]]: vals[tags[k + 1]]
                 for k in range(0, len(tags) - 1, 2)
                 if tags[k] < len(keys) and tags[k + 1] < len(vals)}
        k = cx = cy = 0
        while k < len(geom):
            cmd_int = geom[k]
            k += 1
            cmd, cnt = cmd_int & 7, cmd_int >> 3
            if cmd == 1:
                for _ in range(cnt):
                    if k + 1 >= len(geom):
                        break
                    cx += _mvt_zigzag(geom[k])
                    cy += _mvt_zigzag(geom[k + 1])
                    k += 2
                    if 0 <= cx <= ext and 0 <= cy <= ext:
                        lon = (tx + cx / ext) / n * 360.0 - 180.0
                        lat = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * (ty + cy / ext) / n))))
                        out.append((lon, lat, props))
            elif cmd == 2:
                k += 2 * cnt
    return out


def _mvt_z14_coverage(raw, z, tx, ty):
    """Extract covered z14 Web Mercator tile coordinates (tx14, ty14) from a lower-zoom coverage MVT."""
    layers = _decode_mvt_layers(raw)
    if not layers:
        return set()
    scale = float(1 << (14 - z))
    out = set()
    for ext, _, _, feats in layers.values():
        for sub in feats:
            _, _, geom = _mvt_feature(sub)
            k = cx = cy = 0
            prev = None
            while k < len(geom):
                cmd_int = geom[k]
                k += 1
                cmd, cnt = cmd_int & 7, cmd_int >> 3
                if cmd in (1, 2):
                    for _ in range(cnt):
                        if k + 1 >= len(geom):
                            break
                        cx += _mvt_zigzag(geom[k])
                        cy += _mvt_zigzag(geom[k + 1])
                        k += 2
                        gx = tx * scale + cx * scale / ext
                        gy = ty * scale + cy * scale / ext
                        if cmd == 2 and prev is not None:
                            steps = max(1, int(math.hypot(gx - prev[0], gy - prev[1]) * 2))
                            for st in range(steps + 1):
                                u = st / steps
                                out.add((int(prev[0] + (gx - prev[0]) * u), int(prev[1] + (gy - prev[1]) * u)))
                        else:
                            out.add((int(gx), int(gy)))
                        prev = (gx, gy)
                elif cmd == 7:
                    prev = None
    return out


def _ll_to_merc(lon, lat, z):
    n = 1 << z
    lat = max(-85.05112878, min(85.05112878, float(lat)))
    tx = max(0, min(n - 1, int((float(lon) + 180.0) / 360.0 * n)))
    r = math.radians(lat)
    ty = max(0, min(n - 1, int((1.0 - math.asinh(math.tan(r)) / math.pi) / 2.0 * n)))
    return tx, ty


def mly_vn_z14_tiles(store_path=STORE):
    """Distinct z14 and z8 Web Mercator tiles covering OSM features in Vietnam (excluding occupied Hoàng Sa)."""
    from pathlib import Path
    store_path = Path(store_path)
    if not store_path.exists():
        raise FileNotFoundError(f"Missing {store_path} for nationwide Mapillary coverage discovery")
    db = sqlite3.connect(f"file:{store_path}?mode=ro", uri=True)
    try:
        rows = db.execute(
            "SELECT DISTINCT CAST(floor(lon*100) AS INT), CAST(floor(lat*100) AS INT) FROM feat "
            "WHERE NOT (lon BETWEEN 111.0 AND 113.0 AND lat BETWEEN 15.5 AND 17.3)"
        ).fetchall()
    finally:
        db.close()
    vn_z14, vn_z8 = set(), set()
    for a, b in rows:
        tx14, ty14 = _ll_to_merc((a + 0.5) / 100.0, (b + 0.5) / 100.0, 14)
        vn_z14.add((tx14, ty14))
        vn_z8.add((tx14 >> 6, ty14 >> 6))
    return vn_z14, vn_z8


def _mly_fetch_bytes(url_no_token, token, label, limiter=None, opener=None, timeout=30):
    """Fetch binary Mapillary endpoint safely (retries 429/5xx, treats 204/404 as empty, never leaks token)."""
    import random
    import urllib.error
    import urllib.parse
    import urllib.request
    sep = "&" if "?" in url_no_token else "?"
    full_url = f"{url_no_token}{sep}{urllib.parse.urlencode(dict(access_token=token))}"
    open_fn = opener or urllib.request.urlopen
    for k in range(6):
        if limiter is not None:
            limiter.wait()
        try:
            resp = open_fn(full_url, timeout=timeout)
            try:
                return resp.read()
            finally:
                if hasattr(resp, "close"):
                    resp.close()
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                raise RuntimeError(f"Mapillary: authentication failed (HTTP {e.code}) — check {MLY_TOKEN_FILE}") from None
            if e.code in (204, 404):
                return b""
            if e.code == 429:
                if k == 5:
                    raise RuntimeError(f"Mapillary {label}: HTTP 429") from None
                delay = _retry_after(getattr(e, "headers", None), min(120.0, 5.0 * (2 ** k))) + random.uniform(0.1, 0.4)
                if limiter is not None:
                    limiter.backoff(delay)
                else:
                    time.sleep(delay)
                continue
            if e.code in (500, 502, 503, 504) and k < 5:
                time.sleep(min(60.0, float(2 ** k)) + random.uniform(0.05, 0.25))
                continue
            raise RuntimeError(f"Mapillary {label}: HTTP {e.code}") from None
        except Exception as e:
            if k == 5:
                raise RuntimeError(f"Mapillary {label}: {type(e).__name__}") from None
            time.sleep(min(60.0, float(2 ** k)))
    return b""


def mly_coverage_z14(token, vn_z14, vn_z8, limiter=None, opener=None):
    """Fetch z8 mly1_public coverage tiles and intersect with vn_z14 -> sorted [(tx14, ty14), ...]."""
    cov_z14 = set()
    for tx8, ty8 in sorted(vn_z8):
        raw = _mly_fetch_bytes(f"{MLY_COV_API}/{tx8}/{ty8}", token, f"coverage z8 {tx8}/{ty8}",
                               limiter=limiter, opener=opener, timeout=30)
        if raw:
            cov_z14 |= _mvt_z14_coverage(raw, 8, tx8, ty8)
    return sorted(vn_z14 & cov_z14)


def _mly_vtp_tile(tx14, ty14, token, limiter=None, out_dir=MLY, opener=None):
    """One z14 traffic_sign vector tile -> data/raw/big/mapillary_points/z14_<tx>_<ty>.json
    holding [[object_value, lon, lat, last_seen_at]]. Never writes raw MVT to disk."""
    from pathlib import Path
    out_dir = Path(out_dir)
    out = out_dir / f"z14_{tx14}_{ty14}.json"
    if out.exists():
        return tx14, ty14, -1
    out_dir.mkdir(parents=True, exist_ok=True)
    raw = _mly_fetch_bytes(f"{MLY_TILES_API}/{tx14}/{ty14}", token, f"tile z14 {tx14}/{ty14}",
                           limiter=limiter, opener=opener, timeout=30)
    rows = []
    if raw:
        for lon, lat, props in _mvt_points_ll(raw, 14, tx14, ty14, layer="traffic_sign"):
            if 111.0 <= lon <= 113.0 and 15.5 <= lat <= 17.3:
                continue
            rows.append([props.get("value"), round(lon, 7), round(lat, 7), props.get("last_seen_at")])
    tmp = out.with_suffix(".part")
    tmp.write_text(json.dumps(rows))
    tmp.replace(out)
    return tx14, ty14, len(rows)


def fetch_mapillary_nationwide(workers=6, rps=10.0, limit=None, out_dir=MLY, store_path=STORE):
    """Nationwide Vietnam Mapillary traffic signs via coverage-guided z14 vector tiles (~7,075 tiles vs 289k)."""
    from concurrent.futures import ThreadPoolExecutor
    from pathlib import Path
    token = mly_token()
    if not token:
        print(f"    Mapillary: no token ({MLY_TOKEN_FILE} or $MAPILLARY_TOKEN): skipped", flush=True)
        return
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    vn_z14, vn_z8 = mly_vn_z14_tiles(store_path=store_path)
    limiter = _RateLimiter(rps=rps)
    tiles = mly_coverage_z14(token, vn_z14, vn_z8, limiter=limiter)
    print(f"    Mapillary (nationwide): {len(vn_z8)} z8 coverage blocks -> {len(tiles):,} covered z14 tiles "
          f"(from {len(vn_z14):,} Vietnam OSM z14)", flush=True)
    if limit is not None:
        tiles = tiles[:max(0, int(limit))]
    n = got = skipped = 0
    with ThreadPoolExecutor(max_workers=max(1, int(workers))) as pool:
        for tx14, ty14, k in pool.map(lambda xy: _mly_vtp_tile(xy[0], xy[1], token, limiter=limiter, out_dir=out_dir), tiles):
            n += 1
            if k < 0:
                skipped += 1
            else:
                got += k
            if n % 250 == 0 or n == len(tiles):
                print(f"    Mapillary (nationwide): {n:,} / {len(tiles):,} z14 tiles "
                      f"({skipped:,} cached), {got:,} new signs", flush=True)
    (out_dir / "manifest.json").write_text(json.dumps({
        "mapillary_points/nationwide": dict(
            url=MLY_TILES_API, retrieved=time.strftime("%Y-%m-%d"), scope="nationwide",
            source_api="mly_map_feature_traffic_sign/2/14", coverage_z8=len(vn_z8),
            tiles=n, tiles_cached=skipped, features_new=got, fields="value, geometry, last_seen_at")
    }, indent=1) + "\n")


def _prefix(table, v):
    best = None
    for p in table:
        if v.startswith(p) and (best is None or len(p) > len(best)):
            best = p
    return best


def mly_map(path=MAP):
    """osm_map.json's 'mapillary' table ({values, dedupe_m}) or None."""
    return json.loads(path.read_text()).get("mapillary")


def mly_things(rows, local, H, osm_pts, arch_of, Y):
    """Mapillary detections [[value, lon, lat, seen]] of one tile → pts [[arch id, x, y]] (local metres, inside the
    tile): mapped by osm_map.json mapillary.values, each dropped within mapillary.dedupe_m of an OpenStreetMap thing
    [[arch index, x, y, …]] (arch_of(index) → id) of the same id prefix (OpenStreetMap wins)."""
    V, R = Y["values"], Y["dedupe_m"]
    if not rows:
        return []
    keep = [(V[p], r) for r in rows if r[0] and (p := _prefix(V, r[0])) and V[p]]
    if not keep:
        return []
    X, Y = local(np.array([r[1] for _, r in keep]), np.array([r[2] for _, r in keep]))
    osm = [(arch_of(p[0]) or "", p[1], p[2]) for p in osm_pts]
    out = []
    for (a, _), x, y in zip(keep, X, Y):
        if abs(x) > H or abs(y) > H:
            continue
        k = _prefix(R, a)
        d = R[k] if k else 5
        if any((k and oa.startswith(k) or oa == a) and (ox - x) ** 2 + (oy - y) ** 2 < d * d for oa, ox, oy in osm):
            continue
        out.append([a, float(x), float(y)])
    return out


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "ingest"
    if what == "ingest":
        ingest()
    elif what == "coverage":
        from pathlib import Path
        coverage(Path(sys.argv[2]) if len(sys.argv) > 2 else None)
    elif what == "fetch_google":
        fetch_google()
    elif what == "fetch_mapillary":
        import argparse
        ap = argparse.ArgumentParser(prog="python -m pipeline.build.osm_full fetch_mapillary")
        ap.add_argument("--cities", default=",".join(MLY_DEFAULT_CITIES))
        ap.add_argument("--scope", choices=("nationwide", "scene", "urban", "province", "all"), default="nationwide")
        ap.add_argument("--workers", type=int, default=None)
        ap.add_argument("--rps", type=float, default=None)
        ap.add_argument("--limit", type=int, default=None)
        args = ap.parse_args(sys.argv[2:])
        fetch_mapillary(workers=args.workers, cities=[c.strip() for c in args.cities.split(",") if c.strip()],
                        scope=args.scope, rps=args.rps, limit=args.limit)
