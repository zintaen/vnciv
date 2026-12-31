"""How closely the 3D world matches its open sources: road centrelines and signature landmarks against OpenStreetMap.

    uv run --group h3 python tools/accuracy.py                 # measure, print the distributions and the worst 20
    uv run --group h3 python tools/accuracy.py --gate          # also exit 1 when a tolerance below is broken
                                                               # (with a new streets archive: tools/house_check.py first)
    uv run --group h3 python tools/accuracy.py --json out.json # the full report (every row measured)
    uv run --group h3 python tools/accuracy.py --catalog       # rebuild the signature landmarks (Wikidata, cached)
    options: --tiles-every N (street tiles sampled, default 100: ~630 of ~63k), --scenes id,id, --only roads|frames|landmarks

Roads (what the 3D draws: world/streets.js fitScene keeps every row's centre line and only fits its width): the drawn
rows of the 65 scenes (the manifest's archive) and of a sample of street tiles, sampled every 2 m inside their square,
against the OSM highway ways of the drawn classes from the full-tag store (data/interim/osmfull/osm.sqlite, the same
2026-11-27 extract), projected into the same frame (scenes: equirectangular metres about the origin, game_city.py;
tiles: the atlas map's Albers metres about the tile centre, game_streets.py). Offset = distance from a drawn sample to
the nearest OSM centre line of a drawn class; mean per scene / tile is gated (ROAD_MEAN_M), and in the measured and
priority areas (the scenes in true metres, geo.TRUE_FRAME; PRIORITY's street tiles) the farthest sample (ROAD_MAX_M) and
every junction: missing, not connected, extra (joint_stats). Coverage = the share of OSM length
inside the square with a drawn line within 3 m (reported).

The frames themselves (measure_frames): distances and directions between far points of a scene, and of the street tiles as
drawn round it, against the WGS84 ellipsoid's (Vincenty); and the seams of a priority scene with its tiles, on all four
sides. Its machine-detected houses (measure_houses): where they fit Google's height raster best against where OSM's do, and
how many stand on a street. Its places (landmarks.json rows drawn from their OSM outlines too): each against its OSM element (measure_places).

Landmarks (kit.json assets with `landmark` or `place`, each unturned at its anchor as world.js and stream.js place
it) against their OSM footprint in that frame (a scene's metres; outside the scenes the atlas map's metres about the
model's anchor, through the projection the country layer places it with; measure_landmarks says which footprint):
  - outside: how far the footprint lies outside the hull of everything the model draws (its GLB's vertices; mean,
    gated, and the farthest vertex): a model shifted or turned off its footprint leaves part of it uncovered;
  - where the model's body (kit.json foot: its vertices above the ground context) has the footprint's extent: the
    offset of their centroids, the angle between them (compare) and the IoU;
  - bridges with a modelled deck or rail line: that line's offset across the OSM bridge's centre line and its angle;
  - outside the scenes: the anchor the module recorded against its OSM way's centroid today.
Places drawn parametrically (landmarks.js shapes) are their OSM outlines and parts themselves: not measured.
Catalog (--catalog): web/data/catalog/signature_landmarks.json, the curated signature landmarks (CATALOG below); the
gate checks that each one's OSM element is still where the catalog says.

Tolerances (owner, 2026-12-01): roads ≤ 3 m mean offset per scene and per tile (widths are stylised, centre lines
not); landmarks ≤ 2 m position and ≤ 5° orientation where an OSM footprint exists. tools/regress/checks/230_accuracy.py
runs --gate. Needs the local archives (web/dev/game, web/dev/streets) and the full-tag store, or its extract:

    uv run --group h3 python tools/accuracy.py --extract       # build data/interim/osmfull/accuracy.sqlite from the store
    uv run --group h3 python tools/accuracy.py --publish       # owner: put it (gzip) on the tiles CDN, as PUBLISHED names
    python3 tools/accuracy.py --fetch                          # CI, a fresh clone: fetch it from the CDN (hash-checked)

The extract (39 MB, 24 MB gzip; OSM, ODbL) is on the public tiles CDN under its content hash (data/accuracy-extract.json)
and backed up in the private store (tools/store.py pull data/interim/osmfull/accuracy.sqlite). It holds only
what the gate reads: the store's rows of every highway way that reaches a scene or a street tile sampled every
EXTRACT_EVERY, the landmark ways and the catalog's elements (same table, same rows in the same order: the gate's numbers
are identical), the archipelago scenes' highway ways and the place footprints of data/interim/game_landmarks. The gate
reads it when it is there and holds what is asked (covered), else the full store (--full: always).
"""
import argparse
import gzip
import json
import math
import os
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
PUBLISHED = ROOT / "data/accuracy-extract.json"
EXTRACT = ROOT / "data/interim/osmfull/accuracy.sqlite"


def fetch_extract():
    """The published extract (PUBLISHED: url, sha256 of the gzip, sha256 of the sqlite) into EXTRACT, unless it is
    already there. Standard library only: CI runs it before installing anything."""
    import hashlib
    import urllib.request
    pub = json.loads(PUBLISHED.read_text())
    if EXTRACT.exists() and hashlib.sha256(EXTRACT.read_bytes()).hexdigest() == pub["sqlite_sha256"]:
        print(f"{EXTRACT.relative_to(ROOT)}: already in place")
        return
    req = urllib.request.Request(pub["url"], headers={"User-Agent": "vnciv-accuracy"})
    b = urllib.request.urlopen(req, timeout=120).read()
    if hashlib.sha256(b).hexdigest() != pub["sha256"]:
        sys.exit(f"--fetch: {pub['url']} does not match its sha256 in {PUBLISHED.name}")
    EXTRACT.parent.mkdir(parents=True, exist_ok=True)
    tmp = EXTRACT.with_suffix(".part")
    tmp.write_bytes(gzip.decompress(b))
    tmp.replace(EXTRACT)
    print(f"{EXTRACT.relative_to(ROOT)}: fetched {len(b) / 1e6:.1f} MB from {pub['url']}")


if __name__ == "__main__" and sys.argv[1:] == ["--fetch"]:  # (before numpy and the pipeline: CI has neither yet)
    fetch_extract()
    sys.exit(0)

import numpy as np  # noqa: E402
from pipeline import osm_fixes  # noqa: E402
from pipeline.build import game_city as GC  # noqa: E402
from pipeline.build import game_landmarks as GL  # noqa: E402
from pipeline.build import game_streets as GS  # noqa: E402
from pipeline.build.h3grid import to_map  # noqa: E402
from pipeline.geo import TRUE_FRAME, scene_scale  # noqa: E402

FULL = ROOT / "data/interim/osmfull/osm.sqlite"
EXTRACT_EVERY = 100  # the street tiles the extract covers: the gate's default sample
STORE = EXTRACT if EXTRACT.exists() else FULL


def covered(what, items):
    """Reading the extract: does it hold every one of `items` (its meta `what`: the road regions, the landmark way ids,
    the catalog's elements)? If not (a scene moved, a model or catalog entry added since it was built), read the full
    store from here on, or stop when there is none."""
    global STORE
    if STORE != EXTRACT:
        return
    db = sqlite3.connect(f"file:{STORE}?mode=ro", uri=True)
    # (a region's lon/lat comes through the map projection's inverse: its last bits differ between platforms' libm, so
    # regions match to 1e-6° and 1 cm)
    key = lambda x: json.dumps([round(v, 6) if isinstance(v, float) else v for v in x] if isinstance(x, list) else x)  # noqa: E731
    have = {key(x) for x in json.loads(db.execute("SELECT v FROM meta WHERE k = ?", (what,)).fetchone()[0])}
    miss = [x for x in items if key(x) not in have]
    if miss:
        if not FULL.exists():
            sys.exit(f"{EXTRACT.name} lacks {len(miss)} of the {what} (first {miss[0]}): rebuild it where the "
                     f"full-tag store is (tools/accuracy.py --extract), then back it up (tools/store.py push)")
        print(f"OSM: the extract lacks {len(miss)} of the {what}: reading {FULL.name}")
        STORE = FULL
ROAD_MEAN_M, LM_POS_M, LM_DEG = 3.0, 2.0, 5.0
# the measured and priority areas (owner 2026-12-24: every road and notable building at its true place): the scenes in true
# metres (geo.TRUE_FRAME) and the street tiles of their provinces. The farthest sample counts there, not the mean
ROAD_MAX_M, SEAM_M, PLACE_M, FRAME_PPM = 0.5, 0.3, 0.5, 200
PRIORITY = {"HCM"}
# The named exceptions to the two road rules above (release 1, 2026-12-27; nothing else is loosened):
# - a small road the builder laid in the free lane beside its OSM line, where Google's newer picture shows a house standing on
#   that line (pipeline/build/road_room.py): a street tile's sample may leave OSM by up to MOVED_MAX_M, only on a line listed here.
#   6 m is the true limit of the builder that laid this archive (its 5 m step is measured at the middle of a glide, whose ends
#   reach farther: 5.89 m is the largest seen); the list itself is the guard
MOVED, MOVED_MAX_M = ROOT / "data/road-moves.json", 6.0
# And the archive's own column `aside` [row, way, decimetres, why, …]: a small road up to STEP_MAX_M off its OSM line, out of a house in its carriageway
# (road_room.nudge), only in the provinces where STEPS says that cases kept out of the tuning came nearer to the truth by it (low: the mean gain's lower bound).
STEPS, STEP_MAX_M = ROOT / "data/road-steps.json", 1.5
# - eight scene edges whose roads meet the tiles' over SEAM_M, each at what the live archive (e4f1b582b7) already showed: the
#   scenes' frames, not a road. Never higher, and no other edge
SEAMS_LIVE = {"ca-mau west": 0.31, "nha-trang west": 0.31, "dn east": 0.32, "dn west": 0.32, "dn north": 0.48, "dn south": 0.40,
              "bien-hoa north": 0.36, "bac-ninh west": 0.32}
# - one edge that counts for this archive only, until release 2's rebuilt square (ca5c5584): the street square's road was laid
#   in a lane beside a house and ends beside the scene's. With any other archive in the manifest the row counts for nothing
SEAMS_ARCHIVE = {"c3088b016d": {"dong-xoai east": 2.08}}


def seam_named(archive):
    """The seam exceptions that count while the streets manifest names the file `archive`."""
    return SEAMS_LIVE | SEAMS_ARCHIVE.get(Path(archive).stem.rsplit("_", 1)[-1], {})
HOUSES_M, HOUSES_ON = 2.0, 0.05  # machine-detected houses: m off OSM's by the height raster, share standing on a street's middle
STEP = 2.0    # m between road samples
REACH = 10.0  # m: farther than this from any OSM line counts as 10 (no source near)


# --- nearest distance: points to segments (numpy, no scipy) ------------------------------------------------------------
def nearest(P, S, r=REACH):
    """P (n×2) points, S (m×4) segments → distance of each point to its nearest segment, capped at r."""
    out = np.full(len(P), r)
    if not len(P) or not len(S):
        return out
    c = r * 4 / 3  # cells; pieces ≤ c/2 long are keyed by their middle: every piece within r of a point is in its 3×3
    a, d = S[:, :2], S[:, 2:] - S[:, :2]
    k = np.maximum(1, np.ceil(np.hypot(d[:, 0], d[:, 1]) / (c / 2))).astype(np.int64)
    idx = np.repeat(np.arange(len(S)), k)
    j = np.arange(k.sum()) - np.repeat(np.cumsum(k) - k, k)
    t0, t1 = j / k[idx], (j + 1) / k[idx]
    A, B = a[idx] + d[idx] * t0[:, None], a[idx] + d[idx] * t1[:, None]
    key = lambda q: (np.floor(q[:, 0] / c).astype(np.int64) << 32) + np.floor(q[:, 1] / c).astype(np.int64)  # noqa: E731
    pk = key((A + B) / 2)
    order = np.argsort(pk, kind="stable")
    pk = pk[order]
    for s in range(0, len(P), 20000):
        Q = P[s:s + 20000]
        qk = key(Q)
        best = np.full(len(Q), r)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                q = qk + (dx << 32) + dy
                lo, hi = np.searchsorted(pk, q, "left"), np.searchsorted(pk, q, "right")
                n = hi - lo
                if not n.any():
                    continue
                qi = np.repeat(np.arange(len(Q)), n)
                pi = order[np.repeat(lo, n) + (np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n))]
                a0, ab = A[pi], B[pi] - A[pi]
                L2 = (ab ** 2).sum(1)
                t = np.clip(((Q[qi] - a0) * ab).sum(1) / np.where(L2 > 0, L2, 1), 0, 1)
                dist = np.hypot(*(a0 + ab * t[:, None] - Q[qi]).T)
                np.minimum.at(best, qi, dist)
        out[s:s + 20000] = best
    return out


def segs_of(lines):
    """[[x0, y0, x1, y1…]…] (flat, or n×2 arrays) → m×4 segments."""
    out = [np.hstack([q[:-1], q[1:]]) for q in (np.asarray(ln, float).reshape(-1, 2) for ln in lines) if len(q) > 1]
    return np.vstack(out) if out else np.zeros((0, 4))


def samples(lines, H):
    """Points every STEP m along the lines (flat rows, cls first) inside |x|, |y| ≤ H → (n×2, row index per point)."""
    pts, owner = [], []
    for i, row in enumerate(lines):
        q = np.asarray(row[1:], float).reshape(-1, 2)
        for a, b in zip(q[:-1], q[1:]):
            n = max(1, int(math.ceil(math.hypot(*(b - a)) / STEP)))
            t = np.arange(n + 1)[:, None] / n
            pts.append(a + (b - a) * t)
            owner.append(np.full(n + 1, i))
    if not pts:
        return np.zeros((0, 2)), np.zeros(0, int)
    P, O = np.vstack(pts), np.concatenate(owner)
    keep = (np.abs(P[:, 0]) <= H) & (np.abs(P[:, 1]) <= H)
    return P[keep], O[keep]


# --- the OSM reference --------------------------------------------------------------------------------------------------
def road_rows(db, regions, classes):
    """{rowid: [region index…]} of the store's highway ways of `classes` that may come within a region's radius. One
    pass over the road rows: a way's point (lon, lat) lies within its length of every vertex, so a way farther than
    radius + length from a region's centre cannot reach it."""
    rows = db.execute("SELECT rowid, lon, lat, len_m, CASE WHEN otype = 'r' OR json_extract(tags, '$.area') = 'yes' THEN '' ELSE json_extract(tags, '$.highway') END "
                      "FROM feat WHERE fam = 'road' OR "
                      "(otype = 'w' AND instr(tags, '\"highway\"'))").fetchall()  # (a highway with another family's tag first; area=yes: a square's outline, no axis)
    rid = np.array([r[0] for r in rows])
    lon, lat, ln = (np.array([r[i] for r in rows], float) for i in (1, 2, 3))
    cls = np.array([classes.get(r[4], -1) for r in rows])
    want = {}
    for k, (lo, la, rad) in enumerate(regions):
        dy = np.abs(lat - la) * 111_195
        dx = np.abs(lon - lo) * 111_195 * math.cos(math.radians(la))
        for i in np.nonzero((cls >= 0) & (np.maximum(dx, dy) <= rad + ln + 50))[0]:
            want.setdefault(int(rid[i]), []).append(k)
    return want


DEEP = 99  # osm_roads: a road tunnel of 300 m and more


def osm_roads(regions, classes, surface=0):
    """regions [(lon, lat, radius m)] → per region [(cls, n×2 lon/lat)] of the store's highway ways of `classes`
    (highway → cls) that come within the radius (road_rows). In the first `surface` regions the deep tunnels
    (game_city.deep: nothing of them is on the ground) have class DEEP; the tiles of the provinces not built since still draw them."""
    covered("regions", [list(r) for r in regions])
    db = sqlite3.connect(f"file:{STORE}?mode=ro", uri=True)
    want = road_rows(db, regions, classes)
    out = [[] for _ in regions]
    ids = list(want)
    for s in range(0, len(ids), 5000):
        q = ids[s:s + 5000]
        for r, g, t, tun, L, ot, oid in db.execute(f"SELECT rowid, geom, json_extract(tags, '$.highway'), json_extract(tags, '$.tunnel'), len_m, otype, oid FROM feat WHERE rowid IN ({','.join('?' * len(q))})", q):
            deep = GC.deep({"tunnel": tun}, L)
            for ring in dec(g):
                if closed(ring, L):
                    ring = np.vstack([ring, ring[:1]])
                if ot == "w":  # (a measured street: what is wanted is our line, not OpenStreetMap's)
                    ring = osm_fixes.line(oid, [tuple(p) for p in ring.tolist()])
                for k in want[r]:
                    out[k].append((DEEP if deep and k < surface else classes[t], np.asarray(ring, float)))
    for k, (lo, la, rad) in enumerate(regions):  # (our own corrections: ways OpenStreetMap lacks are wanted too)
        dy = rad / 110_574
        dx = dy / math.cos(math.radians(la))
        out[k] += [(classes[t["highway"]], np.array(ll)) for _, t, ll in osm_fixes.ways((lo - dx, la - dy, lo + dx, la + dy)) if t["highway"] in classes]
    return out


def closed(ring, len_m):
    """Was this store way closed? (osm_full keeps a closed way without its repeated vertex; its len_m counts the
    closing segment.)"""
    kx, ky = 111_320 * math.cos(math.radians(ring[0, 1])), 110_574  # (as osm_full.metres: other metres hide a short closing piece)
    seg = lambda a, b: math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * ky)  # noqa: E731
    open_m = sum(seg(a, b) for a, b in zip(ring[:-1], ring[1:]))
    return len(ring) >= 3 and abs(len_m - open_m - seg(ring[-1], ring[0])) < abs(len_m - open_m)


def island_roads(sid, classes):
    """The highway ways of an archipelago scene's own OSM extract (data/raw/big/game_osm_islands/<id>.osm; the
    accuracy extract keeps them as rows of `island`)."""
    if STORE == EXTRACT:
        db = sqlite3.connect(f"file:{STORE}?mode=ro", uri=True)
        return [(classes[h], np.array(json.loads(g), float))
                for h, g in db.execute("SELECT hw, geom FROM island WHERE sid = ? ORDER BY n", (sid,)) if h in classes]
    import osmium
    out = []
    for o in osmium.FileProcessor(str(ROOT / f"data/raw/big/game_osm_islands/{sid}.osm")).with_locations():
        if o.is_way() and o.tags.get("highway") in classes:
            out.append((classes[o.tags["highway"]], np.array([(n.lon, n.lat) for n in o.nodes if n.location.valid()], float)))
    return out


def dec(b):
    """The store's geometry (osm_full.enc) → [n×2 lon/lat]."""
    if not b:
        return []
    a = np.frombuffer(b, np.int32)
    n, k, out = int(a[0]), 1 + int(a[0]), []
    for L in a[1:1 + n].tolist():
        out.append(a[k:k + 2 * L].reshape(-1, 2) / 1e7)
        k += 2 * L
    return out


def tunnels_drawn(rows, deep, surface, H):
    """The deep tunnels that a scene draws all the same → [(length m, share of it with a drawn line within ROAD_MAX_M)] of
    those over a tenth; not counted: where a street of the surface runs within 5 m, and the 30 m at the mouths."""
    drawn, out = segs_of([r[1:] for r in rows]), []
    for q in deep:
        P, _ = samples([[0] + q.ravel().tolist()], H - 1)
        P = P[(nearest(P, segs_of(surface)) > 5) & (np.hypot(*(P - q[0]).T) > 30) & (np.hypot(*(P - q[-1]).T) > 30)]
        share = float((nearest(P, drawn) <= ROAD_MAX_M).mean()) if len(P) else 0.0
        if share > 0.1:
            out.append((round(len(P) * STEP), round(share, 2)))
    return out


def stepped(T, ok):
    """Tile T's column `aside` → {row: metres it may be off its line}. A row that says more than STEP_MAX_M, no reason known, or a province not proven counts for nothing: red as any other."""
    A = T.get("aside") or []
    return {i: dm / 10 for i, _, dm, why in zip(*(A[k::4] for k in range(4))) if T.get("province") in ok and why == 1 and dm <= 10 * STEP_MAX_M and T["roads"][i][0] >= 4}


def road_stats(drawn, ref, H, moved=(), aside=None):
    """drawn rows [cls, x0, y0…], ref [n×2 frame metres] → offsets and coverage inside |x|, |y| ≤ H. moved: the listed new
    lines (MOVED) in the same frame: a far sample on one of them, up to MOVED_MAX_M, counts in "moved", not in "max".
    aside: stepped(): a sample of such a row may be so much farther."""
    P, O = samples(drawn, H)
    d = nearest(P, segs_of(ref))
    named = np.zeros(len(d), bool)
    far = np.flatnonzero(d > ROAD_MAX_M)
    if len(moved) and len(far):
        named[far] = (d[far] <= MOVED_MAX_M) & (nearest(P[far], segs_of(moved)) <= ROAD_MAX_M)
    if aside:
        may = np.array([aside.get(int(i), 0.0) for i in O])
        named |= (may > 0) & (d > ROAD_MAX_M) & (d <= may + ROAD_MAX_M)
    R, _ = samples([[0] + q.ravel().tolist() for q in ref], H - 1)
    cov = nearest(R, segs_of([r[1:] for r in drawn]), 3.5) if len(R) else np.zeros(0)
    per = {}
    for i in np.unique(O):
        m = d[O == i]
        per[int(i)] = (float(m.mean()), float(m.max()), len(m) * STEP)
    return dict(d=d, per=per, n=len(d), mean=float(d.mean()) if len(d) else 0.0, p95=float(np.percentile(d, 95)) if len(d) else 0.0,
                max=float(d[~named].max()) if (~named).any() else 0.0, moved=float(d[named].max()) if named.any() else 0.0, far=float((d >= REACH).mean()) if len(d) else 0.0,
                coverage=float((cov <= 3).mean()) if len(cov) else 1.0, osm_m=len(cov) * STEP)


def scenes(only=None):
    from pmtiles.reader import MmapSource, Reader
    man = json.loads((ROOT / "web/data/game/manifest.json").read_text())
    f = open(ROOT / "web/dev/game" / man["archive"]["file"], "rb")
    r = Reader(MmapSource(f))
    for c in man["cities"]:
        if only and c["id"] not in only:
            continue
        yield c["id"], json.loads(gzip.decompress(r.get(*c["tile"])))


def street_tiles(every):
    from pmtiles.reader import MmapSource, all_tiles
    man = json.loads((ROOT / "web/data/game/streets.json").read_text())
    f = open(ROOT / "web/dev/streets" / man["archive"]["file"], "rb")
    src = MmapSource(f)
    for i, ((z, x, y), b) in enumerate(all_tiles(src)):
        if i % every == 0:
            yield f"{x}/{y}", json.loads(gzip.decompress(b))


ROAD_CLASSES = {**GC.ROAD_CLS, "service": 6}


def road_regions(sc, ts):
    """The scenes' and tiles' squares as (lon, lat, radius m), with room for the ways that cross into them."""
    inv = GC.MapProjection(GC.FRAME["min_x"], GC.FRAME["max_y"], GC.MARGIN).inverse
    regions = [(C["origin"]["lon"], C["origin"]["lat"], C["half_m"] * 1.5) for _, C in sc]
    for _, T in ts:
        lo, la = inv(T["map"]["x"], T["map"]["y"])
        regions.append((lo, la, T["half_m"] * 1.5 + T["pad_m"]))
    return regions


def scale_of(o):
    """The metres per degree (east, north) a scene is drawn in, from its file's origin (web/js/core/util.js mPerDeg)."""
    return tuple(o["m_deg"]) if "m_deg" in o else scene_scale("", o["lat"])


def joint_stats(rows, lonlat, ref, H, aside=None):
    """Junction by junction: the OSM nodes two or more drawn ways share (the same coordinates), against the points two or
    more drawn rows share → {n, missing: no drawn vertex within ROAD_MAX_M, loose: one, but of a single row (not
    connected), extra: drawn junctions where OSM has none, max: the farthest junction, at: the first few faults}.
    aside: stepped(): a junction those rows share may be as far off as they are; it must join as many as ever."""
    def shared(lines, key):
        n = {}
        for i, q in enumerate(lines):
            for p in {key(v) for v in q}:
                n[p] = n.get(p, 0) + 1
        return n
    use = shared(lonlat, lambda v: (round(v[0] * 1e7), round(v[1] * 1e7)))
    every = {(round(v[0] * 1e7), round(v[1] * 1e7)): (float(x), float(y)) for q, m in zip(lonlat, ref) for v, (x, y) in zip(q, m)}
    want = [xy for k, xy in every.items() if use[k] > 1 and max(abs(xy[0]), abs(xy[1])) < H - 1]
    pts = shared([np.asarray(r[1:], float).reshape(-1, 2) for r in rows], lambda v: (round(float(v[0]), 1), round(float(v[1]), 1)))
    have = [p for p, c in pts.items() if c > 1]
    closing = []  # (a loop's closing point, a way crossing itself: cut by the edge it meets itself, two rows of one way)
    for q, m in zip(lonlat, ref):
        u, k = np.unique(np.round(np.asarray(q) * 1e7), axis=0, return_index=True)
        closing += [tuple(map(float, m[a])) for a in set(range(len(q))) - set(k.tolist())]
    inner = np.array([p for p in have if max(abs(p[0]), abs(p[1])) < H - 1], float).reshape(-1, 2)
    every = [xy for k, xy in every.items() if use[k] > 1]
    seg = lambda P: np.array([[x, y, x, y] for x, y in P], float).reshape(-1, 4)  # noqa: E731
    W = np.array(want, float).reshape(-1, 2)
    d_any, d_have = nearest(W, seg(pts), 3.0), nearest(W, seg(have), 3.0)
    extra = nearest(inner, seg(every + closing), 3.0) > ROAD_MAX_M
    missing, loose = d_any > ROAD_MAX_M, (d_any <= ROAD_MAX_M) & (d_have > ROAD_MAX_M)
    if aside:
        off = {(round(float(x), 1), round(float(y), 1)) for i in aside for x, y in np.asarray(rows[i][1:], float).reshape(-1, 2)}
        far, on = ROAD_MAX_M + max(aside.values()), [p for p in have if p in off]
        near = nearest(W, seg(on), 3.0) <= far
        missing, loose = missing & ~near, loose & ~near
        extra &= ~(np.array([tuple(p) in off for p in inner.tolist()], bool) & (nearest(inner, seg(every + closing), 3.0) <= far))
    return dict(n=len(want), missing=int(missing.sum()), loose=int(loose.sum()), extra=int(extra.sum()),
                max=float(d_have[~missing & ~loose].max()) if (~missing & ~loose).any() else 0.0,
                at=[[k, round(float(x), 1), round(float(y), 1)] for k, m, Q in (("missing", missing, W), ("loose", loose, W), ("extra", extra, inner)) for x, y in Q[m][:4]])


# --- the frames themselves ------------------------------------------------------------------------------------------------
def geodesic(lo1, la1, lo2, la2):
    """Vincenty's inverse on WGS84 → (metres, bearing in degrees)."""
    a, f = 6378137.0, 1 / 298.257223563
    b = a * (1 - f)
    u1, u2, L = math.atan((1 - f) * math.tan(math.radians(la1))), math.atan((1 - f) * math.tan(math.radians(la2))), math.radians(lo2 - lo1)
    lam = L
    for _ in range(100):
        sl, cl = math.sin(lam), math.cos(lam)
        y, x = math.cos(u2) * sl, math.cos(u1) * math.sin(u2) - math.sin(u1) * math.cos(u2) * cl
        ss, cs = math.hypot(y, x), math.sin(u1) * math.sin(u2) + math.cos(u1) * math.cos(u2) * cl
        if not ss:
            return 0.0, 0.0
        sg, sa = math.atan2(ss, cs), math.cos(u1) * math.cos(u2) * sl / ss
        c2 = 1 - sa * sa
        cm = cs - 2 * math.sin(u1) * math.sin(u2) / c2 if c2 else 0.0
        C, old = f / 16 * c2 * (4 + f * (4 - 3 * c2)), lam
        lam = L + (1 - C) * f * sa * (sg + C * ss * (cm + C * cs * (2 * cm * cm - 1)))
        if abs(lam - old) < 1e-13:
            break
    q = c2 * (a * a - b * b) / (b * b)
    A, B = 1 + q / 16384 * (4096 + q * (q * (320 - 175 * q) - 768)), q / 1024 * (256 + q * (q * (74 - 47 * q) - 128))
    ds = B * ss * (cm + B / 4 * (cs * (2 * cm * cm - 1) - B / 6 * cm * (4 * ss * ss - 3) * (4 * cm * cm - 3)))
    return b * A * (sg - ds), math.degrees(math.atan2(y, x)) % 360


def affine_of(C):
    """web/js/ext/game/logic/frame.js frameOf: the scene's metres → map metres about its map point, and back."""
    o, h, (kx, ky) = C["origin"], C["half_m"], scale_of(C["origin"])

    def P(x, y):
        mx, my = to_map(np.array([o["lon"] + x / kx]), np.array([o["lat"] + y / ky]))
        return np.array([(mx[0] - C["map"]["x"]) * GS.M, (C["map"]["y"] - my[0]) * GS.M])
    t = P(0, 0)
    A = np.column_stack([(P(h, 0) - P(-h, 0)) / (2 * h), (P(0, h) - P(0, -h)) / (2 * h)])
    return P, lambda q: (np.asarray(q, float).reshape(-1, 2) - t) @ np.linalg.inv(A).T


def measure_frames(only=None):
    """Per scene: the drawn distance and direction between far points of its square against the ellipsoid's, in parts per
    million and degrees; and, for a priority scene, the street tiles as the 3D draws them round it (their map metres
    through the scene's affine fit): the same over an 800 m tile up to 10 km away, and what is left at the seam: the frame
    (a point of the square's edge reached both ways) and the roads (an axis cut at the edge against the tiles' axes)."""
    from pmtiles.reader import MmapSource, Reader
    man = json.loads((ROOT / "web/data/game/streets.json").read_text())
    arc = ROOT / "web/dev/streets" / man["archive"]["file"]
    inv = GC.MapProjection(GC.FRAME["min_x"], GC.FRAME["max_y"], GC.MARGIN).inverse
    out = {}
    for sid, C in scenes(only):
        o, H, (kx, ky) = C["origin"], C["half_m"], scale_of(C["origin"])
        ll = lambda p: (o["lon"] + p[0] / kx, o["lat"] + p[1] / ky)  # noqa: E731,B023

        def err(p, q, a, b):  # drawn p → q against a → b (lon, lat) on the ellipsoid
            d, az = geodesic(*a, *b)
            turn = math.degrees(math.atan2(q[0] - p[0], q[1] - p[1])) - az
            return abs(math.dist(p, q) / d - 1) * 1e6, abs((turn + 180) % 360 - 180)
        e = [err(p, q, ll(p), ll(q)) for p, q in (((-H, 0), (H, 0)), ((0, -H), (0, H)), ((-H, -H), (H, H)), ((-H, H), (H, -H)), ((0, 0), (H, H)))]
        r = dict(ppm=max(x for x, _ in e), deg=max(x for _, x in e), priority="m_deg" in o)
        if r["priority"] and arc.exists():
            rd = Reader(MmapSource(open(arc, "rb")))
            P, back = affine_of(C)
            far = []
            for x, y in ((2000, 2000), (0, 3500), (-4000, 1000), (3500, 9000), (-6000, -8000)):
                tx, ty = (math.floor(v) for v in ((C["map"]["x"] + x / GS.M) / GS.SIDE, (C["map"]["y"] - y / GS.M) / GS.SIDE))
                for u, v in (((0, 0), (1, 1)), ((0, 1), (1, 0)), ((0, .5), (1, .5)), ((.5, 1), (.5, 0))):
                    m = [((tx + a) * GS.SIDE, (ty + b) * GS.SIDE) for a, b in (u, v)]
                    p, q = back([((a - C["map"]["x"]) * GS.M, (C["map"]["y"] - b) * GS.M) for a, b in m])
                    far.append(err(tuple(p), tuple(q), inv(*m[0]), inv(*m[1])))
            r.update(tile_ppm=max(x for x, _ in far), tile_deg=max(x for _, x in far), seams={})
            S = [np.asarray(q[1:], float).reshape(-1, 2) for q in C["roads"]]
            for side, ax, sg in (("east", 0, 1), ("west", 0, -1), ("north", 1, 1), ("south", 1, -1)):
                E = np.array([[sg * H, t] if ax == 0 else [t, sg * H] for t in range(-H, H + 1, 50)], float)
                fr = np.hypot(*(back([P(*p) for p in E]) - E).T).max()
                cut = np.array([p for q in S for p in (q[0], q[-1]) if abs(p[ax] - sg * H) < 0.11], float).reshape(-1, 2)
                rows = []
                for tx, ty in {(math.floor((C["map"]["x"] + m[0] / GS.M) / GS.SIDE), math.floor((C["map"]["y"] - m[1] / GS.M) / GS.SIDE)) for m in (P(*p) for p in E)}:
                    raw = rd.get(GS.Z, tx, ty)
                    if raw:
                        T = json.loads(gzip.decompress(raw))
                        off = np.array([(T["map"]["x"] - C["map"]["x"]) * GS.M, (C["map"]["y"] - T["map"]["y"]) * GS.M])
                        rows += [back(np.asarray(q[1:], float).reshape(-1, 2) + off) for q in T["roads"] if q[0] <= 5]
                d = nearest(cut, segs_of(rows), REACH) if len(cut) else np.zeros(0)
                r["seams"][side] = dict(frame=float(fr), roads=len(d), worst=float(d.max()) if len(d) else 0.0)
        out[sid] = r
    return out


def quads(roads, hw):
    """Road rows as strips hw m to each side of the axis, segment by segment (GeoJSON polygons)."""
    out = []
    for r in roads:
        p = np.reshape(r[1:], (-1, 2)).astype(float)
        for a, b in zip(p, p[1:]):
            d = b - a
            if d.any():
                n = np.array([-d[1], d[0]]) * hw / math.hypot(*d)
                out.append({"type": "Polygon", "coordinates": [[tuple(q) for q in (a + n, b + n, b - n, a - n, a + n)]]})
    return out


def on_roads(D):
    """A scene's or tile's machine-detected houses (buildings_ms) → (how many, how many with over 15 % of themselves on the
    middle 3 m of a street): a surveyed street with a house on it means that the outlines stand off their place."""
    from rasterio.features import rasterize
    from rasterio.transform import Affine
    rows = GC.unpack_rows(D["buildings_ms"]) if isinstance(D["buildings_ms"], dict) else D["buildings_ms"][:D["ctx"][1]]
    q = quads([r for r in D["roads"] if r[0] <= 4], 1.5)
    if not rows or not q:
        return len(rows), 0
    H = D["half_m"]
    grid = dict(out_shape=(int(2 * H), int(2 * H)), transform=Affine(1, 0, -H, 0, -1, H))
    lab = rasterize([({"type": "Polygon", "coordinates": [[*zip(r[2::2], r[3::2]), (r[2], r[3])]]}, i + 1) for i, r in enumerate(rows)], dtype="int32", **grid).ravel()
    road = rasterize(q, dtype="uint8", **grid).ravel()
    n = np.bincount(lab, minlength=len(rows) + 1)[1:]
    return len(rows), int((np.bincount(lab, weights=road, minlength=len(rows) + 1)[1:] > .15 * np.maximum(n, 1)).sum())


def raster_offset(sid, C):
    """Where the scene's houses would have to stand to fit Google's height raster best, as (east, north) m for OpenStreetMap's
    and for the machine-detected ones: the two must agree, whatever the raster's own offset. None: no raster here."""
    import rasterio
    from rasterio.features import rasterize
    from rasterio.warp import transform
    from pipeline.build.game_heights import DIR
    if not (DIR / f"{sid}.tif").exists():
        return None
    o, (kx, ky) = C["origin"], scale_of(C["origin"])
    out = []
    with rasterio.open(DIR / f"{sid}.tif") as t:
        a, px = np.minimum(t.read(1).astype(float), 200), abs(t.transform[0])  # (dm; a tower must not outvote a street of houses)
        for rows in (C["buildings"], GC.unpack_rows(C["buildings_ms"])):
            polys = []
            for r in rows:
                xs, ys = transform("EPSG:4326", t.crs, [o["lon"] + x / kx for x in r[2::2]], [o["lat"] + y / ky for y in r[3::2]])
                polys.append({"type": "Polygon", "coordinates": [[*zip(xs, ys), (xs[0], ys[0])]]})
            m = rasterize(polys, out_shape=a.shape, transform=t.transform, dtype="uint8").astype(bool)
            k, near = round(4 / px), m.copy()
            for ax in (0, 1):
                near = np.logical_or.reduce([np.roll(near, d, ax) for d in range(-k, k + 1, 2)])
            e = round(20 / px)
            pts = []
            for q in (m, near & ~m):
                w, c = np.nonzero(q[e:-e, e:-e])
                pick = np.random.default_rng(1).permutation(len(w))[:150_000]
                pts.append((w[pick] + e, c[pick] + e))
            D = np.arange(-16, 17, 2)
            S = np.array([[a[pts[0][0] - round(dy / px), pts[0][1] + round(dx / px)].mean() - a[pts[1][0] - round(dy / px), pts[1][1] + round(dx / px)].mean() for dx in D] for dy in D])
            i, j = np.unravel_index(S[1:-1, 1:-1].argmax(), (15, 15))
            i, j = i + 1, j + 1
            top = lambda u, v, w: (u - w) / 2 / (u - 2 * v + w)  # noqa: E731  (the parabola through three)
            out.append((float(D[j] + 2 * top(*S[i, j - 1:j + 2])), float(D[i] + 2 * top(*S[i - 1:i + 2, j]))))
    return out


def measure_houses(only=None, every=25):
    """The machine-detected houses of the priority scenes and tiles (pipeline/outline_shift.py moves them where they truly stand)."""
    out = {}
    for sid, C in scenes(only):
        if "m_deg" in C["origin"]:
            n, on = on_roads(C)
            f = raster_offset(sid, C)
            out[sid] = dict(n=n, on=on, offset=f and [round(b - a, 1) for a, b in zip(*f)])
    k = [on_roads(T) for _, T in street_tiles(every) if T.get("province") in PRIORITY] if every else []
    out["tiles"] = dict(n=sum(a for a, _ in k), on=sum(b for _, b in k), offset=None)
    return out


def measure_places(only=None):
    """The registry's places of the priority scenes (landmarks.json, drawn from their OSM outlines or as models): is each
    one's OSM element still there, and how far does it stand from it → [{id, name, off_m or None (no reference here)}]."""
    ref, out = places_osm(), []
    org = {sid: C["origin"] for sid, C in scenes(only) if "m_deg" in C["origin"]}
    for r in json.loads((ROOT / "web/data/game/landmarks.json").read_text())["landmarks"]:
        if r.get("scene") not in org or "x" not in r:
            continue
        o, (kx, ky) = org[r["scene"]], scale_of(org[r["scene"]])
        f = next((f for f in ref.get(r["scene"], {}).get("features", []) if f["osm"] == r.get("osm")), None)
        off = None
        if f:
            q = [((lo - o["lon"]) * kx, (la - o["lat"]) * ky) for lo, la in (f.get("ring") or f.get("line") or [f["pt"]])]
            if f.get("line"):
                off = round(float(nearest(np.array([[r["x"], r["y"]]], float), segs_of([q]), 1e4)[0]), 2)
            else:
                off = round(math.dist(GL.centroid(q) if len(q) > 2 else q[0], (r["x"], r["y"])), 2)
        out.append(dict(id=r["id"], name=r["name"], status=r["status"], osm=r.get("osm"), off_m=off))
    return out


def measure_roads(only=None, every=100):
    sc = [(sid, C) for sid, C in scenes(only) if C.get("roads")]
    ts = list(street_tiles(every)) if every else []
    ref = osm_roads(road_regions(sc, ts), ROAD_CLASSES, surface=len(sc))
    for k, (sid, C) in enumerate(sc):  # (the two archipelago scenes come from their own extract, not the store's)
        if "game_osm_islands" in C.get("sources", []):
            ref[k] = island_roads(sid, ROAD_CLASSES)
    out = dict(scenes={}, tiles={})
    for k, (sid, C) in enumerate(sc):
        lo, la = C["origin"]["lon"], C["origin"]["lat"]
        kx, ky = scale_of(C["origin"])
        local = lambda want: [np.column_stack([(q[:, 0] - lo) * kx, (q[:, 1] - la) * ky]) for c, q in ref[k] if want(c)]  # noqa: B023, E731
        lines, deep = local(lambda c: c <= 5), local(lambda c: c == DEEP)
        ref[k] = [q for c, q in ref[k] if c <= 5]
        out["scenes"][sid] = dict(road_stats(C["roads"], lines, C["half_m"]), rows=C["roads"], priority="m_deg" in C["origin"],
                                  joints=joint_stats(C["roads"], ref[k], lines, C["half_m"]),
                                  tunnels=tunnels_drawn(C["roads"], deep, lines, C["half_m"]), n_deep=len(deep))
    out["tiles"] = tile_stats(ts, ref[len(sc):])
    return out


def tile_stats(ts, ref):
    """Street tiles [(id, tile)] against their OSM ways (osm_roads of their regions) → {id: road_stats + joints}."""
    out = {}
    ok = {p for p, v in json.loads(STEPS.read_text())["provinces"].items() if v["low"] > 0}
    moved = [np.column_stack(to_map(*np.array(r["new"], float).T)) for r in json.loads(MOVED.read_text())["rows"]] if MOVED.exists() else []
    for k, (tid, T) in enumerate(ts):
        cx, cy = T["map"]["x"], T["map"]["y"]
        here = [np.column_stack([(q[:, 0] - cx) * GS.M, (cy - q[:, 1]) * GS.M]) for q in moved if abs(q[0, 0] - cx) < 20 and abs(q[0, 1] - cy) < 20]
        lines = []
        for _, q in ref[k]:
            mx, my = to_map(q[:, 0], q[:, 1])
            lines.append(np.column_stack([(mx - cx) * GS.M, (cy - my) * GS.M]))
        out[tid] = dict(road_stats(T["roads"], lines, T["half_m"], here, aside := stepped(T, ok)), rows=T["roads"], priority=T.get("province") in PRIORITY,
                                 joints=joint_stats(T["roads"], [q for _, q in ref[k]], lines, T["half_m"], aside))
    return out


def _country(job):
    f, items = job
    from pmtiles.reader import MmapSource, Reader
    rd = Reader(MmapSource(open(f, "rb")))
    ts = [(f"{x}/{y}", json.loads(gzip.decompress(rd.get(z, x, y)))) for z, x, y in items]
    return [(t, r["n"], r["max"], r["mean"], round((1 - r["coverage"]) * r["osm_m"]), r["joints"])
            for t, r in tile_stats(ts, osm_roads(road_regions([], ts), ROAD_CLASSES)).items()]


def country_roads(f):
    """Every tile of a street archive against the full-tag store (STORE = FULL): the metres of OSM road with no drawn line
    within 3 m, and the junctions, tile by tile → [(tile, samples, farthest m, mean m, missing m, joints)]."""
    from multiprocessing import get_context
    from pmtiles.reader import MmapSource, all_tiles
    keys = sorted(k for k, _ in all_tiles(MmapSource(open(f, "rb"))))
    with get_context("fork").Pool(int(os.environ.get("ACCURACY_WORKERS", "4"))) as pool:
        return [r for part in pool.imap_unordered(_country, [(f, keys[i:i + 1000]) for i in range(0, len(keys), 1000)]) for r in part]


# --- landmarks ----------------------------------------------------------------------------------------------------------
def hull(pts):
    """Convex hull (counter-clockwise) of [(x, y)…]."""
    p = sorted(set(map(tuple, pts)))
    if len(p) < 3:
        return p
    cr = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])  # noqa: E731
    lo, up = [], []
    for q in p:
        while len(lo) >= 2 and cr(lo[-2], lo[-1], q) <= 0:
            lo.pop()
        lo.append(q)
    for q in reversed(p):
        while len(up) >= 2 and cr(up[-2], up[-1], q) <= 0:
            up.pop()
        up.append(q)
    return lo[:-1] + up[:-1]


def clip(sub, cl):
    """Sutherland–Hodgman: convex polygon sub ∩ convex polygon cl (both counter-clockwise)."""
    out = list(sub)
    for i in range(len(cl)):
        a, b = cl[i - 1], cl[i]
        inn = lambda p: (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0  # noqa: E731
        src, out = out, []
        for j in range(len(src)):
            p, q = src[j - 1], src[j]
            if inn(q):
                if not inn(p):
                    out.append(cross(p, q, a, b))
                out.append(q)
            elif inn(p):
                out.append(cross(p, q, a, b))
        if not out:
            return []
    return out


def cross(p, q, a, b):
    x1, y1, x2, y2, x3, y3, x4, y4 = *p, *q, *a, *b
    den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
    t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den if den else 0
    return (x1 + t * (x2 - x1), y1 + t * (y2 - y1))


def area(r):
    return abs(GL.ring_area(r)) if len(r) >= 3 else 0.0


def angle_diff(a, b):
    """Two rectangle bearings (radians) → their difference in degrees modulo 90 (0–45)."""
    d = abs(math.degrees(a - b)) % 90
    return min(d, 90 - d)


def glb_plan(pack, name):
    """The plan (x east, y north, m from the model's origin) of every vertex of kit model `name` in its pack's GLB
    (web/assets/game/<pack>.glb.gz; quantised positions × the node's scale + translation, as glTF draws them)."""
    import struct
    d = gzip.decompress((ROOT / "web/assets/game" / f"{pack}.glb.gz").read_bytes())
    n = struct.unpack("<I", d[12:16])[0]
    j, b0 = json.loads(d[20:20 + n]), 20 + n + 8
    out = []
    for node in j["nodes"]:
        if node.get("name") != name or "mesh" not in node:
            continue
        s, t = np.array(node.get("scale", [1, 1, 1])), np.array(node.get("translation", [0, 0, 0]))
        for p in j["meshes"][node["mesh"]]["primitives"]:
            acc = j["accessors"][p["attributes"]["POSITION"]]
            bv = j["bufferViews"][acc["bufferView"]]
            dt = {5126: np.float32, 5122: np.int16, 5123: np.uint16, 5120: np.int8, 5121: np.uint8}[acc["componentType"]]
            size = np.dtype(dt).itemsize
            stride = bv.get("byteStride") or 3 * size
            raw = np.frombuffer(d, np.uint8, acc["count"] * stride, b0 + bv.get("byteOffset", 0) + acc.get("byteOffset", 0))
            v = np.ndarray((acc["count"], 3), dt, raw.tobytes(), strides=(stride, size)).astype(float)
            if acc.get("normalized"):
                v /= np.iinfo(dt).max
            v = v * s + t
            out.append(np.column_stack([v[:, 0], -v[:, 2]]))
    return np.vstack(out) if out else np.zeros((0, 2))


def outside(h, p):
    """Distance (m) of point p outside the convex counter-clockwise hull h (0 inside)."""
    if len(h) < 3:
        return min(math.dist(p, q) for q in h)
    if all((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0 for a, b in zip(h, h[1:] + h[:1])):
        return 0.0
    return min(GL.seg_dist(p[0], p[1], a[0], a[1], b[0], b[1]) for a, b in zip(h, h[1:] + h[:1]))


def beyond(ph, ref):
    """How far an OSM footprint lies outside a model's plan hull ph: {outside_m: the mean (the footprint hull's area
    outside ph over its perimeter: a strip that wide; for a line, its points' mean), outside_max_m: its farthest
    vertex (an OSM polygon's corners overshoot the curve it maps: reported, not gated)}."""
    rh, far = hull(ref), max(outside(ph, p) for p in ref)
    if len(rh) < 3:
        return dict(outside_m=float(np.mean([outside(ph, p) for p in ref])), outside_max_m=far)
    per = sum(math.dist(a, b) for a, b in zip(rh, rh[1:] + rh[:1]))
    return dict(outside_m=max(0.0, area(rh) - area(clip(rh, ph))) / per, outside_max_m=far)


def same_extent(a, b):
    """Two (length, width) pairs within 10 % or 3 m of each other, side by side."""
    return all(abs(x - y) <= max(3.0, 0.1 * max(x, y)) for x, y in zip(a, b))


def iou(a, b):
    inter = area(clip(a, b)) if len(a) >= 3 and len(b) >= 3 else 0.0
    return inter / (area(a) + area(b) - inter) if inter else 0.0


def turn(h, deg, c, to):
    """Hull h turned by deg (clockwise, as a bearing) about c, then moved so that c lands on to."""
    t = math.radians(deg)
    ct, st = math.cos(t), math.sin(t)
    return [(to[0] + (x - c[0]) * ct + (y - c[1]) * st, to[1] - (x - c[0]) * st + (y - c[1]) * ct) for x, y in h]


def compare(foot, ref, plan):
    """A model against its OSM footprint (same frame): `outside` = how far the footprint's vertices reach out of the
    hull of everything the model draws (plan: m; a model shifted or turned off its footprint leaves it; a model may be
    larger: a terrace, a forecourt); and its body (foot: kit.json, above the ground context) against the footprint,
    gated where the two have the same extent (the body is the footprint): the offset of their centroids (m), the angle
    between them (deg: of their minimum-area rectangles' long sides when both have one, length ≥ 1.15 × width; for a
    squarish plan the turn that best fits the body onto the footprint, the IoU's best over ±15° with the centroids
    together; none when that turn hardly changes the fit: a round plan) and the IoU as placed."""
    fh, rh = hull(foot), hull(ref)
    fc, rc = GL.centroid(fh), GL.centroid(rh) if len(rh) >= 3 else rh[0]
    fw, rw = GL.main_axis(fh)[1:], GL.main_axis(rh)[1:]
    if min(fw[0] / fw[1], rw[0] / rw[1]) >= 1.15:  # both with a long side: their minimum-area rectangles' axes
        ang = angle_diff(GL.main_axis(fh)[0], GL.main_axis(rh)[0])
    else:  # squarish: the turn that best fits the body onto the footprint, centroids together
        fits = [(iou(turn(fh, d / 4, fc, rc), rh), d / 4) for d in range(-60, 61)]
        best = max(fits)
        ang = None if best[0] - min(f for f, _ in fits) < 0.01 else abs(best[1])  # (±15° changes the fit < 1 %: round)
    return dict(**beyond(hull(plan), ref), centroid_m=math.dist(fc, rc),
                angle_deg=ang if len(rh) >= 3 else None, iou=iou(fh, rh) if len(rh) >= 3 else None,
                model_wh=fw, osm_wh=rw, same=same_extent(fw, rw))


def axis_of(pts):
    """A polyline's or outline's axis: (middle, bearing radians [0, π)) of its hull's minimum-area rectangle."""
    h = hull(pts)
    b, L, W = GL.main_axis(h)
    u, v = (math.sin(b), math.cos(b)), (math.cos(b), -math.sin(b))
    us, vs = [x * u[0] + y * u[1] for x, y in h], [x * v[0] + y * v[1] for x, y in h]
    cu, cv = (min(us) + max(us)) / 2, (min(vs) + max(vs)) / 2
    return (cu * u[0] + cv * v[0], cu * u[1] + cv * v[1]), b


def compare_bridge(foot, ref, axis, ref_lines, plan):
    """A bridge. With a modelled deck or rail line (axis = (point, bearing), kit.json deck / rail): its offset across
    from the OSM bridge's centre line (the outline's axis, or the track / deck way's points) over the stretch both cover,
    and the angle between them; the ends along it are not gated (OSM outlines and ways often stop short of, or run past,
    the abutments). Without one (a walkway built along its OSM way): how far that way's points within the model's span
    reach out of its body."""
    fh = hull(foot)
    if axis is None:
        fh = hull(plan)
        (cx, cy), b = axis_of(foot)
        u = (math.sin(b), math.cos(b))
        sp = [(x - cx) * u[0] + (y - cy) * u[1] for x, y in fh]
        pts = [p for p in dense(ref) if min(sp) <= (p[0] - cx) * u[0] + (p[1] - cy) * u[1] <= max(sp)]
        return dict(**(beyond(fh, pts) if pts else dict(outside_m=0.0)), angle_deg=None, same=False)
    (ax, ay), b = axis
    u = (math.sin(b), math.cos(b))
    sp = [(x - ax) * u[0] + (y - ay) * u[1] for x, y in fh]
    if ref_lines:
        pts, rb = dense(ref), axis_of(ref)[1]
    else:
        (rx, ry), rb = axis_of(ref)
        w = (math.sin(rb), math.cos(rb))
        pts = [(rx + w[0] * t, ry + w[1] * t) for t in np.arange(-2000, 2000, 2.0)]
    pts = [p for p in pts if min(sp) <= (p[0] - ax) * u[0] + (p[1] - ay) * u[1] <= max(sp)]
    across = [abs((p[0] - ax) * u[1] - (p[1] - ay) * u[0]) for p in pts]
    d = abs(math.degrees(b - rb)) % 180
    return dict(across_m=float(np.mean(across)) if across else None, angle_deg=min(d, 180 - d), same=True)


def dense(pts, step=2.0):
    """A polyline's points every `step` m."""
    out = []
    for a, b in zip(pts, pts[1:]):
        n = max(1, int(math.dist(a, b) // step))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    return out + list(pts[-1:])


def store_ways(ids):
    """OSM way ids → {"way/<id>": [n×2 lon/lat…]} from the full-tag store (any family; outlines closed)."""
    if not ids:
        return {}
    covered("ways", sorted(ids))
    db = sqlite3.connect(f"file:{STORE}?mode=ro", uri=True)
    q = sorted(ids)
    out = {}
    for oid, kind, g in db.execute(f"SELECT oid, kind, geom FROM feat WHERE otype = 'w' AND oid IN ({','.join('?' * len(q))})", q):
        out[f"way/{oid}"] = [r if kind == "l" else np.vstack([r, r[:1]]) for r in dec(g)]  # (outlines closed again)
    return out


def site_ids(lm):
    """The OSM ways a model's kit.json landmark.site names ("OSM way/1 (deck outline), way/2 (track)")."""
    import re
    return [int(m) for m in re.findall(r"way/(\d+)", str((lm.get("site") or [""])[0]))]


def landmark_models():
    kit = json.loads((ROOT / "web/assets/game/kit.json").read_text())["assets"]
    return {n: a for n, a in sorted(kit.items()) if (a.get("landmark") or a.get("place")) and a.get("foot")}


def landmark_way_ids(models):
    """The OSM way ids the landmark models are measured against (their anchor ways and kit.json sites)."""
    want = set()
    for a in models.values():
        lm = a.get("landmark") or {}
        want.update(site_ids(lm))
        if lm.get("osm", "").startswith("way/"):
            want.add(int(lm["osm"][4:]))
    return want


def measure_landmarks():
    """Every kit model with a landmark (or place) key, against its OSM footprint in the frame it is drawn in (module
    docstring). Footprint: in a scene, the row's outline with its parts (a building), its buildings (a compound: the
    row's parts), else its outline; outside, the model's own anchor way (kit.json landmark.osm: the module built the
    model about its centroid), or the row's buildings when that way is a compound; a bridge: its OSM bridge outline, or
    for a rail deck the track (kit.json site), else its way. Outside the scenes the anchor itself is also checked: the
    lon/lat the module recorded against the anchor way's centroid in today's extract (the model is placed there), a great
    bridge's against the middle of its two towers."""
    reg = {r["id"]: r for r in json.loads((ROOT / "web/data/game/landmarks.json").read_text())["landmarks"]}
    origin = {c["id"]: c for c in json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]}
    models = landmark_models()
    spans = json.loads((ROOT / "web/data/game/portals.json").read_text())["spans"]
    ways = store_ways(landmark_way_ids(models))
    out = []
    for name, a in models.items():
        lm, pl = a.get("landmark"), a.get("place")
        if pl:  # a place with no registry row (Hồ Con Rùa): its x, y against the OSM outline of that name (the extract)
            res = dict(asset=name, id=f"{pl['scene']}:{pl['key']}", name=pl["key"], scene=pl["scene"], ref="missing")
            c = origin[pl["scene"]]
            kx, ky = scene_scale(c["id"], c["lat"])
            for f in places_osm().get(pl["scene"], {}).get("features", []):
                if f["tags"].get("name") == pl["key"] and f.get("ring"):
                    ring = [((lo - c["lon"]) * kx, (la - c["lat"]) * ky) for lo, la in f["ring"]]
                    plan = [(pl["x"] + x, pl["y"] + y) for x, y in hull(glb_plan(a["pack"], name).round(2).tolist())]
                    res.update(ref="osm footprint", osm=f["osm"], anchor_m=round(math.dist(GL.centroid(ring), (pl["x"], pl["y"])), 2),
                               **{k: round(v, 2) for k, v in beyond(plan, ring).items()})
            out.append(res)
            continue
        row = reg[lm["id"]]
        res = dict(asset=name, id=row["id"], name=row["name"], scene=row["scene"], template=row["template"])
        tags = row.get("tags") or {}
        sx = sy = 0.0
        if not row["scene"]:  # (a row outside: its geometry is about row.map; the model stands at its own anchor)
            m = next(m for m in row["models"] if m["asset"] == name)
            sx, sy = (row["map"][0] - m["map"][0]) * GS.M, (m["map"][1] - row["map"][1]) * GS.M
        P = lambda f, sx=sx, sy=sy: [(f[i] + sx, f[i + 1] + sy) for i in range(0, len(f) - 1, 2)]  # noqa: E731
        ring = P(row["ring"]) if row.get("ring") else []
        parts = [q for p in row.get("parts") or [] for q in P(p[6:])]
        lines = [P(ln) for ln in row.get("lines") or []]
        if row["scene"]:
            c = origin[row["scene"]]
            kx, ky = scene_scale(c["id"], c["lat"])
            fr = lambda ring: [((lo - c["lon"]) * kx, (la - c["lat"]) * ky) for lo, la in ring]  # noqa: E731
            ax, ay, osm = row["x"], row["y"], row.get("osm")
            own = ring + parts if tags.get("building") else (parts or ring)
        else:  # outside: about the model's anchor in the atlas map's metres (stream.js siteXY, unturned)
            m = next(m for m in row["models"] if m["asset"] == name)
            (mx0, my0), osm = m["map"], m.get("osm")
            ax = ay = 0.0

            def fr(ring, mx0=mx0, my0=my0):
                mx, my = to_map(np.array([p[0] for p in ring]), np.array([p[1] for p in ring]))
                return list(zip(((mx - mx0) * GS.M).tolist(), ((my0 - my) * GS.M).tolist()))
            anchor = [q for r in ways.get(osm, [])[:1] for q in fr(r)]
            own = parts if (row.get("osm") == osm and not tags.get("building") and parts) else anchor
            if anchor:  # the module's anchor (lm.lon/lat → m.map) against the anchor way's centroid today
                res["anchor_m"] = math.hypot(*(row["template"] == "bridge" and tower_middle(anchor, spans, fr) or anchor_point(anchor)))
        foot = [(ax + x, ay + y) for x, y in a["foot"]]
        plan = [(ax + x, ay + y) for x, y in hull(glb_plan(a["pack"], name).round(2).tolist())]
        if row["template"] == "bridge" or (row.get("lines") and not tags.get("building")):
            sites = {i: [q for r in ways.get(f"way/{i}", []) for q in fr(r)] for i in site_ids(lm)}
            if lm.get("rail"):  # a rail deck: its line against the OSM track (the site's railway way)
                h, x0, y0, x1, y1 = lm["rail"]
                axis = ((ax + x0, ay + y0), math.atan2(x1 - x0, y1 - y0) % math.pi)
                tracks = [v for v in sites.values() if len(v) > 1 and math.dist(v[0], v[-1]) > 1]  # (lines, not outlines)
                ref = max(tracks, key=len) if tracks else [q for ln in lines for q in ln]
                res.update(ref="osm track", osm=osm, **compare_bridge(foot, ref, axis, True, plan))
            elif lm.get("deck"):  # a road deck: its centre line against the OSM bridge outline's axis
                d = lm["deck"]
                ref = ring if tags.get("man_made") == "bridge" else [q for ln in lines for q in ln]
                axis = ((ax + d["cx"], ay + d["cy"]), d["bearing"] % math.pi)
                res.update(ref="osm bridge outline" if ref is ring else "osm way", osm=osm,
                           **compare_bridge(foot, ref, axis, ref is not ring, plan))
            else:  # a walkway the module built along its OSM way
                line = max(lines, key=len, default=None) or own
                res.update(ref="osm way", osm=osm, **compare_bridge(foot, line, None, True, plan))
        elif own:
            res.update(ref="osm footprint", osm=osm, **compare(foot, own, plan))
        else:
            res.update(ref="missing", osm=osm)
        for k, v in list(res.items()):
            if isinstance(v, float):
                res[k] = round(v, 1 if k == "angle_deg" else 2)
            elif isinstance(v, tuple):
                res[k] = [round(x, 1) for x in v]
        out.append(res)
    return out


def places_osm():
    """The landmark builder's OSM extract per scene (data/interim/game_landmarks/osm.json.gz: features with rings; the
    accuracy extract keeps the place models' own)."""
    if STORE == EXTRACT:
        db = sqlite3.connect(f"file:{STORE}?mode=ro", uri=True)
        return json.loads(db.execute("SELECT v FROM meta WHERE k = 'places'").fetchone()[0])
    f = ROOT / "data/interim/game_landmarks/osm.json.gz"
    return json.loads(gzip.decompress(f.read_bytes())) if f.exists() else {}


def tower_middle(ring, spans, fr):
    """Where the model of a great bridge stands: the middle between its two towers on the map (web/data/game/portals.json
    spans), when that lies in the bridge's own outline; None: no towers known there."""
    mids = [fr([((a + c) / 2, (b + d) / 2)])[0] for a, b, c, d, _ in spans]
    return min((q for q in mids if GL.inside(ring, *q)), key=lambda q: math.hypot(*q), default=None)


def anchor_point(pts):
    """Where anchor() puts a model's origin on its OSM way: an outline's area centroid, a line's middle along it."""
    if math.dist(pts[0], pts[-1]) > 0.01:
        L = [math.dist(a, b) for a, b in zip(pts, pts[1:])]
        h, i = sum(L) / 2, 0
        while h > L[i]:
            h -= L[i]
            i += 1
        t = h / L[i] if L[i] else 0
        return pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t
    return GL.centroid(pts[:-1])  # (a closed outline)


def lm_fails(r):
    """The tolerances a landmark breaks (the module docstring): [text]."""
    f = []
    if (r.get("outside_m") or 0) > LM_POS_M:
        f.append(f"its OSM footprint lies {r['outside_m']} m (mean) out of the model")
    if (r.get("across_m") or 0) > LM_POS_M:
        f.append(f"deck {r['across_m']} m off the OSM bridge's centre line")
    if (r.get("anchor_m") or 0) > LM_POS_M:
        f.append(f"anchor {r['anchor_m']} m off its OSM way's centroid (a great bridge: the middle of its towers)")
    if r.get("same") and (r.get("centroid_m") or 0) > LM_POS_M:
        f.append(f"body {r['centroid_m']} m off its footprint's centre")
    if r.get("same") and (r.get("angle_deg") or 0) > LM_DEG:
        f.append(f"turned {r['angle_deg']}° against its footprint")
    return f


# --- the signature landmarks (web/data/catalog/signature_landmarks.json) ------------------------------------------------
CATALOG = ROOT / "web/data/catalog/signature_landmarks.json"
WD_CACHE = ROOT / "data/interim/accuracy/wikidata.json"
# The curated list: (Wikidata item or None, the OSM element that is the place's footprint). Picked by hand from
# landmarks.json's national fame ranking (built places and cultural sites only: no battlefields, parks or landscapes)
# plus the national icons it lacks; the OSM element is the one carrying the item's wikidata tag where OSM has one (None:
# no element of the full-tag store stands for the place: Hội An's old town is a node outside its families, Đền Hùng a
# hillside of temples with no outline of its own).
CURATED = [
    ("Q391406", "way/198804483"), ("Q190060", "way/242169982"), ("Q206219", "way/1582902152"), ("Q192721", "node/1388480068"),
    ("Q5965459", None), ("Q1202019", "way/1582902103"), ("Q18640924", "way/622296615"), ("Q933384", "way/39598493"),
    ("Q874234", "way/37625751"), ("Q10783781", "way/218427614"), ("Q55954790", "way/683416736"), ("Q5964889", None),
    ("Q1069757", "way/804729100"), ("Q1186292", "way/697326496"), ("Q2670019", "way/874082896"), ("Q10825850", "node/4674771389"),
    ("Q10825842", "node/2990412626"), ("Q28197259", "way/504649258"), ("Q798059", "way/776437155"), ("Q2879088", "way/715077456"),
    ("Q7168306", "node/2089305124"), ("Q6755207", "relation/8552348"), ("Q8079932", "way/576742563"), ("Q1091048", "way/500751368"),
    ("Q600269", "way/146780347"), ("Q7799949", "way/550537567"), ("Q180566", "way/576742550"), ("Q5370392", "relation/21404732"),
    ("Q1134533", "way/178995269"), ("Q864752", "way/184959290"), ("Q1923783", "way/28912942"), ("Q864770", "way/220302249"),
    ("Q5370148", "way/207178320"), ("Q1186043", "way/37933050"), ("Q3517494", "way/178995262"), ("Q10752403", "way/9566542"),
    ("Q1359941", "way/340128580"), ("Q428129", "way/801950766"), ("Q2227270", "way/39514793"), ("Q3232879", "way/39514795"),
    ("Q1949129", "way/801710792"), ("Q2227195", "way/341504305"), ("Q638512", "way/804073951"), ("Q975568", "way/205794912"),
    ("Q7023311", "way/172657562"), ("Q5305270", "way/694831926"), ("Q10752400", "way/1369549706"), ("Q1091054", "way/631074476"),
    ("Q10752407", "way/1431129413"), ("Q7818621", "way/175035807"), ("Q7481171", "relation/18005954"),
    ("Q7481070", "relation/18005955"), ("Q10825609", "way/1189797496"), ("Q10825825", "way/677227553"),
    ("Q782099", "way/161664822"), ("Q3096348", "relation/17877171"), ("Q2857598", "way/1365782460"), ("Q7932540", "way/695981299"),
]
WD_NEAR_M = 1000  # an OSM footprint this close to Wikidata's coordinate (P625) is the same place (large compounds)
DRIFT_M = 2.0     # the gate: today's OSM centroid this close to the catalog's


def store_elements(refs):
    """["way/1", "node/2", "relation/3"] → {ref: (lon, lat (area centroid, else vertex mean), tags, kind, area m²)}."""
    covered("elements", [r for r in refs if r])
    db = sqlite3.connect(f"file:{STORE}?mode=ro", uri=True)
    out = {}
    for t in ("n", "w", "r"):
        ids = [int(r.split("/")[1]) for r in refs if r and r[0] == t]
        if not ids:
            continue
        for oid, lon, lat, g, tags, kind, a in db.execute(f"SELECT oid, lon, lat, geom, tags, kind, area_m2 FROM feat WHERE otype = ? AND oid IN ({','.join('?' * len(ids))})", [t, *ids]):
            name = {"n": "node", "w": "way", "r": "relation"}[t] + f"/{oid}"
            rings = dec(g)
            if kind in ("a", "m") and rings:
                r0 = rings[0]
                k = math.cos(math.radians(r0[0, 1]))
                cx, cy = GL.centroid([((x - r0[0, 0]) * k, y - r0[0, 1]) for x, y in r0])
                lon, lat = r0[0, 0] + cx / k, r0[0, 1] + cy
            out.setdefault(name, (lon, lat, json.loads(tags), kind, a or 0.0))
    return out


def wikidata(ids, refresh=False):
    """Wikidata items → {id: {lon, lat, label_vi, label_en}} (wbgetentities, CC0; cached in data/interim/accuracy)."""
    import urllib.request
    cache = json.loads(WD_CACHE.read_text()) if WD_CACHE.exists() else {}
    want = [i for i in ids if i and (refresh or i not in cache)]
    for s in range(0, len(want), 50):
        url = ("https://www.wikidata.org/w/api.php?action=wbgetentities&props=claims|labels&languages=vi|en&format=json&ids="
               + "|".join(want[s:s + 50]))
        req = urllib.request.Request(url, headers={"User-Agent": "vnciv-accuracy/1.0 (open-data atlas build)"})
        for q, e in json.loads(urllib.request.urlopen(req, timeout=60).read())["entities"].items():
            c = (e.get("claims", {}).get("P625") or [{}])[0].get("mainsnak", {}).get("datavalue", {}).get("value")
            lab = e.get("labels", {})
            cache[q] = dict(lon=c and c["longitude"], lat=c and c["latitude"], label_vi=lab.get("vi", {}).get("value"),
                            label_en=lab.get("en", {}).get("value"))
    WD_CACHE.parent.mkdir(parents=True, exist_ok=True)
    WD_CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1, sort_keys=True))
    return cache


def build_catalog(refresh=False):
    """The curated list → web/data/catalog/signature_landmarks.json (the module docstring; DATA_CONTRACTS)."""
    reg = json.loads((ROOT / "web/data/game/landmarks.json").read_text())["landmarks"]
    kit = json.loads((ROOT / "web/assets/game/kit.json").read_text())["assets"]
    by_wd = {r["wd"]: r for r in reg if r["wd"]}
    el = store_elements([o for _, o in CURATED])
    wd = wikidata([q for q, _ in CURATED], refresh)
    rows = []
    for q, osm in CURATED:
        r = by_wd.get(q)
        e = el.get(osm)
        w = wd.get(q) or {}
        lon, lat, tags = (e[0], e[1], e[2]) if e else (None, None, {})
        name = (r or {}).get("name") or tags.get("name") or w.get("label_vi")
        d = None
        if e and w.get("lon") is not None:
            d = round(math.hypot((w["lon"] - lon) * 111_195 * math.cos(math.radians(lat)), (w["lat"] - lat) * 111_195))
        tagged = bool(q) and tags.get("wikidata") == q
        status = ("verified" if tagged and d is not None and d <= WD_NEAR_M else
                  "position_checked" if q and d is not None and d <= WD_NEAR_M else "needs_review")
        models = sorted({m["asset"] for m in (r or {}).get("models") or []} | ({r["asset"]} if r and r.get("asset") in kit else set())
                        | {n for n, k in kit.items() if osm and (k.get("landmark") or {}).get("osm") == osm})  # (a site's own model)
        rows.append(dict(
            id=(r or {}).get("id") or f"vn:{q.lower()}", name=name,
            name_en=(r or {}).get("name_en") or tags.get("name:en") or w.get("label_en"), wikidata=q, osm=osm,
            lon=round(lon, 7) if e else None, lat=round(lat, 7) if e else None,
            footprint={"a": "outline", "m": "multipolygon", "l": "line", "p": "point"}.get(e[3]) if e else None,
            area_m2=round(e[4]) if e and e[4] else None, osm_wikidata_tag=tagged, wikidata_offset_m=d,
            registry=(r or {}).get("id"), scene=(r or {}).get("scene"),
            drawn="modelled" if models else (r or {}).get("status") or "none",
            models=models, needs_model=not models, status=status,
            sources=["OpenStreetMap contributors (ODbL), extract 2026-11-27" if e else None,
                     "Wikidata (CC0)" if q else None]))
        rows[-1]["sources"] = [s for s in rows[-1]["sources"] if s]
    doc = dict(version=1, osm_date="2026-11-27", built=str(__import__("datetime").date.today()),
               sources=["h3_osm_vietnam", "wikidata"],  # (source registry ids: data-licences.json reads them)
               rules=dict(
                   what="The signature landmarks nationwide, curated by hand (tools/accuracy.py CATALOG): famous built "
                        "places and cultural sites, from the role-play registry's fame ranking (web/data/game/landmarks.json) "
                        "plus national icons it lacks. Open sources only: OpenStreetMap (ODbL) for the footprint and "
                        "position, Wikidata (CC0) for the identity and a second coordinate; no proprietary 3D tiles or imagery.",
                   position="lon, lat: the OSM element's area centroid (an outline), else its point; wikidata_offset_m: "
                            "from Wikidata's coordinate (P625).",
                   status=f"verified: the OSM element carries the item's wikidata tag and lies within {WD_NEAR_M} m of its "
                          f"Wikidata coordinate; position_checked: no tag, but within {WD_NEAR_M} m; needs_review: no "
                          f"Wikidata item, no coordinate, no OSM element or farther.",
                   drawn="the registry row's status in the 3D (modelled: a kit model; parametric: shaped from its OSM "
                         "outline; pending / listed / none: not drawn as itself yet).",
                   needs_model="true where no hand-built kit model stands for it (the art wave's list).",
                   gate=f"tools/accuracy.py --gate: each entry's OSM element still in the extract within {DRIFT_M} m of "
                        f"lon, lat; each model within the landmark tolerances."),
               stats=dict(entries=len(rows), **{s: sum(r["status"] == s for r in rows) for s in ("verified", "position_checked", "needs_review")},
                          modelled=sum(bool(r["models"]) for r in rows), needs_model=sum(r["needs_model"] for r in rows)),
               landmarks=rows)
    CATALOG.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    return doc


def check_catalog():
    """The gate's catalog part: [failures] (each OSM element still there, within DRIFT_M of the catalog's position)."""
    doc = json.loads(CATALOG.read_text())
    el = store_elements([r["osm"] for r in doc["landmarks"] if r["osm"]])
    bad = []
    for r in doc["landmarks"]:
        if not r["osm"]:
            continue
        e = el.get(r["osm"])
        if not e:
            bad.append(f"catalog {r['name']}: {r['osm']} no longer in the extract")
            continue
        d = math.hypot((e[0] - r["lon"]) * 111_195 * math.cos(math.radians(r["lat"])), (e[1] - r["lat"]) * 111_195)
        if d > DRIFT_M:
            bad.append(f"catalog {r['name']}: {r['osm']} moved {d:.1f} m in OSM: verify and rebuild (--catalog)")
        if r["osm_wikidata_tag"] and e[2].get("wikidata") != r["wikidata"]:
            bad.append(f"catalog {r['name']}: {r['osm']} lost its wikidata tag {r['wikidata']}")
    return bad


# --- the extract (module docstring) ----------------------------------------------------------------------------------
def build_extract():
    """data/interim/osmfull/accuracy.sqlite from the full-tag store: the gate's rows of `feat` (rowids and order kept),
    the archipelago scenes' highway ways (`island`) and the place models' footprints (meta 'places')."""
    global STORE
    STORE = FULL
    src = sqlite3.connect(f"file:{FULL}?mode=ro", uri=True)
    sc = [(sid, C) for sid, C in scenes() if C.get("roads")]
    regions = road_regions(sc, list(street_tiles(EXTRACT_EVERY)))
    roads = set(road_rows(src, regions, ROAD_CLASSES))
    rows = set(roads)
    models = landmark_models()
    ways = sorted(landmark_way_ids(models))
    refs = [r["osm"] for r in json.loads(CATALOG.read_text())["landmarks"] if r["osm"]]
    for k, (t, ids) in enumerate([("w", ways)] + [(t, [int(r.split("/")[1]) for r in refs if r[0] == t]) for t in "nwr"]):
        if ids:
            got = {r for (r,) in src.execute(f"SELECT rowid FROM feat WHERE otype = ? AND oid IN ({','.join('?' * len(ids))})", [t, *ids])}
            rows |= got
            if k:  # (the catalog's elements keep every tag: their wikidata, name)
                roads -= got
    tmp = EXTRACT.with_suffix(".tmp")
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.executescript(src.execute("SELECT group_concat(sql, ';') FROM sqlite_master WHERE type = 'table' AND name IN ('feat', 'meta')").fetchone()[0]
                     + "; CREATE TABLE island(sid TEXT, n INT, hw TEXT, geom TEXT);")
    cols = ", ".join(r[1] for r in src.execute("PRAGMA table_info(feat)"))
    ids = sorted(rows)
    for s in range(0, len(ids), 5000):
        q = ids[s:s + 5000]
        db.executemany(f"INSERT INTO feat(rowid, {cols}) VALUES ({','.join('?' * (cols.count(',') + 2))})",
                       src.execute(f"SELECT rowid, {cols} FROM feat WHERE rowid IN ({','.join('?' * len(q))}) ORDER BY rowid", q))
    db.execute("CREATE TEMP TABLE road(r INTEGER PRIMARY KEY)")
    db.executemany("INSERT INTO road VALUES (?)", [(r,) for r in roads])
    db.execute("UPDATE feat SET tags = json_patch(json_object('highway', json_extract(tags, '$.highway')), json_object('area', json_extract(tags, '$.area'), 'tunnel', json_extract(tags, '$.tunnel'))) WHERE rowid IN (SELECT r FROM road)")  # (the gate reads only a road row's highway and area tags)
    db.executemany("INSERT INTO meta VALUES (?, ?)", src.execute("SELECT k, v FROM meta"))
    for sid, C in sc:
        if "game_osm_islands" in C.get("sources", []):
            for n, (cls, q) in enumerate(island_roads(sid, {h: h for h in ROAD_CLASSES})):
                db.execute("INSERT INTO island VALUES (?, ?, ?, ?)", (sid, n, cls, json.dumps(q.tolist())))
    places, allp = {}, places_osm()
    for a in models.values():
        pl = a.get("place")
        if pl:
            fs = [f for f in allp.get(pl["scene"], {}).get("features", []) if f["tags"].get("name") == pl["key"]]
            places.setdefault(pl["scene"], {"features": []})["features"] += fs
    for r in json.loads((ROOT / "web/data/game/landmarks.json").read_text())["landmarks"]:  # (measure_places)
        if r.get("scene") in TRUE_FRAME:
            have = places.setdefault(r["scene"], {"features": []})["features"]
            have += [f for f in allp.get(r["scene"], {}).get("features", []) if f["osm"] == r.get("osm") and f not in have]
    db.executemany("INSERT OR REPLACE INTO meta VALUES (?, ?)", [("places", json.dumps(places)), ("regions", json.dumps(regions)),
                                                            ("ways", json.dumps(ways)), ("elements", json.dumps(refs))])
    db.commit()
    db.execute("VACUUM")
    db.close()
    tmp.replace(EXTRACT)
    print(f"{EXTRACT.relative_to(ROOT)}: {len(ids)} rows, {EXTRACT.stat().st_size / 1e6:.1f} MB")
    record_extract()


def gz_extract():
    """EXTRACT gzipped with mtime 0 (the same bytes every time) → (bytes, sha256, the CDN url its hash names)."""
    import hashlib
    gz = gzip.compress(EXTRACT.read_bytes(), 9, mtime=0)
    sha = hashlib.sha256(gz).hexdigest()
    return gz, sha, f"https://tiles.atlasvn.online/osm/accuracy-{sha[:20]}.sqlite.gz"


def record_extract():
    """PUBLISHED: where --publish puts the extract and --fetch finds it (committed)."""
    import hashlib
    gz, sha, url = gz_extract()
    PUBLISHED.write_text(json.dumps(dict(
        what="The accuracy gate's OSM extract (tools/accuracy.py --extract; OpenStreetMap contributors, ODbL), gzipped "
             "on the tiles CDN under its content hash (--publish): tools/accuracy.py --fetch puts it at "
             + str(EXTRACT.relative_to(ROOT)),
        url=url, sha256=sha, bytes=len(gz), sqlite_sha256=hashlib.sha256(EXTRACT.read_bytes()).hexdigest(),
        osm_date=GC.OSM_DATE), indent=1) + "\n")
    print(f"{PUBLISHED.relative_to(ROOT)}: {url} ({len(gz) / 1e6:.1f} MB)")


def publish_extract():
    """Owner: the extract PUBLISHED names, to the tiles CDN (bucket and upload of tools/store.py web-push: wrangler,
    logged in), then checked through the CDN."""
    import hashlib
    import subprocess
    import tempfile
    import urllib.error
    import urllib.request
    sys.path.insert(0, str(ROOT / "tools"))
    import store
    gz, sha, url = gz_extract()
    if json.loads(PUBLISHED.read_text())["sha256"] != sha:
        sys.exit(f"{EXTRACT.name} is not the one {PUBLISHED.name} names: run --extract, commit {PUBLISHED.name}")
    def _head_ok(u):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, method="HEAD", headers={"User-Agent": "vnciv-store"}), timeout=30) as r:
                return r.status == 200
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return False
            raise
    if not _head_ok(url):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "a.gz"
            f.write_bytes(gz)
            subprocess.run(store.WRANGLER + ["r2", "object", "put", f"{store.WEB_BUCKET}/{url.split('/', 3)[3]}",
                                             "--file", str(f), "--content-type", "application/gzip",
                                             "--cache-control", store.IMMUTABLE, "--remote"], cwd=ROOT, check=True)
    b = store.fetch(url)
    if b is None or hashlib.sha256(b).hexdigest() != sha:
        sys.exit(f"--publish: {url} does not answer with the extract's bytes")
    print(f"{url}: on the CDN, {len(gz) / 1e6:.1f} MB")


# --- report -------------------------------------------------------------------------------------------------------------
def dist(v):
    v = np.asarray([x for x in v if x is not None], float)
    if not len(v):
        return "none"
    p = np.percentile(v, [50, 90, 95])
    return f"n {len(v)}, median {p[0]:.2f}, p90 {p[1]:.2f}, p95 {p[2]:.2f}, max {v.max():.2f}"


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("base", nargs="?")  # (tools/regress passes its base URL first: unused)
    ap.add_argument("--gate", action="store_true")
    ap.add_argument("--json")
    ap.add_argument("--tiles-every", type=int, default=100)
    ap.add_argument("--scenes")
    ap.add_argument("--only", choices=("roads", "frames", "landmarks"))
    ap.add_argument("--country", metavar="ARCHIVE", help="every tile of this street archive: missing roads and junctions (needs the full-tag store)")
    ap.add_argument("--catalog", action="store_true", help="rebuild web/data/catalog/signature_landmarks.json (Wikidata over the network, cached)")
    ap.add_argument("--refresh", action="store_true", help="with --catalog: fetch Wikidata again")
    ap.add_argument("--extract", action="store_true", help="build data/interim/osmfull/accuracy.sqlite from the full-tag store")
    ap.add_argument("--full", action="store_true", help="read the full-tag store even when the extract is there")
    ap.add_argument("--publish", action="store_true", help="put the extract on the tiles CDN (owner: wrangler login)")
    a = ap.parse_args(argv)
    if a.extract or a.publish:
        if a.extract:
            build_extract()
        if a.publish:
            publish_extract()
        return 0
    global STORE
    STORE = FULL if a.full else STORE
    print(f"OSM: {STORE.relative_to(ROOT)}")
    fails, report = [], {}
    if a.catalog:
        st = build_catalog(a.refresh)["stats"]
        print("catalog:", ", ".join(f"{k} {v}" for k, v in st.items()))
    if a.country:
        STORE = FULL
        rows = report["country"] = country_roads(a.country)
        gone = sorted(((r[4], r[0]) for r in rows if r[4] > 10), reverse=True)
        t = {x: sum(r[5][x] for r in rows) for x in ("n", "missing", "loose", "extra")}
        print(f"country: {len(rows)} street tiles; {sum(r[4] for r in rows) / 1000:.1f} km of OSM road not drawn, {len(gone)} tiles lack over 10 m: {gone[:12]}")
        print(f"  farthest sample {max(r[2] for r in rows):.2f} m; {sum(r[2] > ROAD_MAX_M for r in rows)} tiles over {ROAD_MAX_M} m; junctions {t}")
        fails += [f"tile {k}: {m} m of road missing" for m, k in gone[:50]]
    if a.only in (None, "roads") and not a.country:
        R = measure_roads(set(a.scenes.split(",")) if a.scenes else None, a.tiles_every)
        for kind in ("scenes", "tiles"):
            S = R[kind]
            if not S:
                continue
            allv = np.concatenate([s["d"] for s in S.values()]) if S else np.zeros(0)
            print(f"roads, {kind}: {len(S)} measured, {len(allv)} samples every {STEP:g} m")
            print(f"  sample offset m: {dist(allv)}; share ≥ {REACH:g} m (no OSM line near) {np.mean(allv >= REACH):.4f}")
            print(f"  mean offset per {kind[:-1]} m: {dist([s['mean'] for s in S.values()])}")
            print(f"  coverage (OSM length with a drawn line within 3 m): {dist([s['coverage'] for s in S.values()])}")
            rows = sorted(((s["per"][i][1], s["per"][i][0], s["per"][i][2], k, i, s["rows"][i][0]) for k, s in S.items() for i in s["per"]), reverse=True)[:20]
            print(f"  worst 20 rows (max offset m, mean m, length m, {kind[:-1]}, row, class):")
            for mx, mn, L, k, i, c in rows:
                why = "simplification" if mx <= 3.75 else "no OSM line of a drawn class within reach (source changed / other class)" if mn >= REACH * 0.8 else "partly away from its OSM line"
                print(f"    {mx:6.2f} {mn:6.2f} {L:7.0f}  {k:>14} #{i:<5} cls {c}  {why}")
            bad = sorted((s["mean"], k) for k, s in S.items() if s["mean"] > ROAD_MEAN_M)
            if bad:
                fails.append(f"roads ({kind}): {len(bad)} over {ROAD_MEAN_M} m mean: {bad[-5:]}")
            pri = {k: s for k, s in S.items() if s["priority"]}
            if kind == "scenes":
                print(f"  road tunnels of 300 m and more: {sum(s['n_deep'] for s in S.values())}, none may be drawn on the ground")
            bad = [(k, s["tunnels"]) for k, s in pri.items() if s.get("tunnels")]
            if bad:
                fails.append(f"roads ({kind}): deep tunnels drawn on the ground: {bad[:5]}")
            if pri:
                print(f"  priority areas ({len(pri)}): farthest sample {max(s['max'] for s in pri.values()):.2f} m (≤ {ROAD_MAX_M}), least coverage {min(s['coverage'] for s in pri.values()):.4f}")
            if named := sorted((round(s["moved"], 2), k) for k, s in pri.items() if s.get("moved")):
                print(f"  moved, evidence named ({MOVED.relative_to(ROOT)}, ≤ {MOVED_MAX_M} m): {len(named)} priority areas: {named[-5:]}")
            bad = sorted((round(s["max"], 2), k) for k, s in pri.items() if s["max"] > ROAD_MAX_M)
            if bad:
                fails.append(f"roads ({kind}): {len(bad)} priority areas with a sample over {ROAD_MAX_M} m: {bad[-5:]}")
            for name, J in (("all", S), ("priority", pri)):
                t = {x: sum(s["joints"][x] for s in J.values()) for x in ("n", "missing", "loose", "extra")}
                print(f"  junctions, {name}: {t['n']} in OSM; missing {t['missing']}, not connected {t['loose']}, extra {t['extra']}")
            bad = [(k, s["joints"]["at"]) for k, s in pri.items() if s["joints"]["missing"] + s["joints"]["loose"] + s["joints"]["extra"]]
            if bad:
                fails.append(f"junctions ({kind}): {len(bad)} priority areas with faults: {bad[:5]}")
            report[kind] = {k: {x: s[x] for x in ("n", "mean", "p95", "max", "moved", "far", "coverage", "priority", "joints")} for k, s in S.items()}
    if a.only in (None, "frames") and not a.country:
        F = report["frames"] = measure_frames(set(a.scenes.split(",")) if a.scenes else None)
        named = seam_named(json.loads((ROOT / "web/data/game/streets.json").read_text())["archive"]["file"])
        for name, J in (("sphere", {k: r for k, r in F.items() if not r["priority"]}), ("true", {k: r for k, r in F.items() if r["priority"]})):
            if J:
                print(f"frames ({name} metres, {len(J)} scenes): distances off by up to {max(r['ppm'] for r in J.values()) / 1e4:.4f} %, directions by up to {max(r['deg'] for r in J.values()):.3f}°")
        for k, r in F.items():
            if r["priority"]:
                print(f"  {k}: street tiles as drawn round it, to 10 km: distances {r.get('tile_ppm', 0) / 1e4:.4f} %, directions {r.get('tile_deg', 0):.3f}°")
                for side, q in r.get("seams", {}).items():
                    print(f"    seam {side}: frame {q['frame']:.2f} m; {q['roads']} roads cross, farthest from the tiles' axis {q['worst']:.2f} m")
                    if (v := max(q["frame"], q["worst"])) > SEAM_M:
                        if round(v, 2) <= named.get(f"{k} {side}", 0):
                            print(f"      named exception: {named[f'{k} {side}']} m")
                        else:
                            fails.append(f"seam {k} {side}: {q}")
                if r["ppm"] > FRAME_PPM:
                    fails.append(f"frame {k}: distances {r['ppm']:.0f} ppm off the ellipsoid's")
        for k, h in (report.setdefault("houses", measure_houses(set(a.scenes.split(",")) if a.scenes else None))).items():
            print(f"machine-detected houses, {k}: {h['n']}, {h['on']} with over 15 % of themselves on a street's middle ({h['on'] / max(h['n'], 1):.1%}); "
                  f"off OpenStreetMap's houses by Google's height raster: {h['offset'] or 'no raster here'}")
            if h["on"] > HOUSES_ON * max(h["n"], 1):
                fails.append(f"houses {k}: {h['on']} of {h['n']} stand on a street")
            if h["offset"] and math.hypot(*h["offset"]) > HOUSES_M:
                fails.append(f"houses {k}: {h['offset']} m off OpenStreetMap's (pipeline/outline_shift.py)")
        P = report["places"] = measure_places(set(a.scenes.split(",")) if a.scenes else None)
        got = [r for r in P if r["off_m"] is not None]
        print(f"places of the priority scenes: {len(P)}, {len(got)} against their OSM element: {dist([r['off_m'] for r in got])}; without a reference here {sum(r['off_m'] is None for r in P)}")
        fails += [f"place {r['name']} ({r['osm']}): {r['off_m']} m off its OSM element" for r in got if r["off_m"] > PLACE_M]
    if a.only in (None, "landmarks") and not a.country:
        L = measure_landmarks()
        print("  no reference: " + ", ".join(f"{r['asset']} ({r['name']})" for r in L if r["ref"] == "missing"))
        print(f"landmarks: {len(L)} kit models; reference: " + ", ".join(f"{k} {sum(r['ref'] == k for r in L)}" for k in sorted({r['ref'] for r in L})))
        for k, label in (("outside_m", "footprint outside the model, mean m"), ("outside_max_m", "footprint outside the model, farthest vertex m"), ("across_m", "bridge deck across m"),
                         ("anchor_m", "anchor drift m (outside the scenes)"), ("centroid_m", "body centre offset m (same extent)"),
                         ("angle_deg", "orientation deg (same extent / decks)"), ("iou", "IoU (same extent)")):
            same = k in ("centroid_m", "angle_deg", "iou")
            print(f"  {label}: {dist([r.get(k) for r in L if r.get('same') or not same])}")
        print("  worst 20 (outside m, across m, anchor m, centre m, angle deg, IoU, same extent, asset, name, reference: failures):")
        key = lambda r: max([(r.get(k) or 0) / LM_POS_M for k in ("outside_m", "across_m", "anchor_m")] + ([(r.get("centroid_m") or 0) / LM_POS_M, (r.get("angle_deg") or 0) / LM_DEG] if r.get("same") else []))  # noqa: E731
        for r in sorted(L, key=lambda r: -key(r))[:20]:
            v = " ".join(f"{r.get(k) if r.get(k) is not None else '-'!s:>6}" for k in ("outside_m", "across_m", "anchor_m", "centroid_m", "angle_deg", "iou"))
            print(f"    {v} {'y' if r.get('same') else 'n'}  {r['asset']:<22} {r['name'][:32]:<32} {r['ref']}: {'; '.join(lm_fails(r)) or 'ok'}")
        fails += [f"landmark {r['asset']}: {f}" for r in L for f in lm_fails(r)]
        cat = check_catalog()
        print(f"catalog: {len(json.loads(CATALOG.read_text())['landmarks'])} signature landmarks, {len(cat)} drifted or gone")
        fails += cat
        report["landmarks"] = L
    if a.only is None and not a.country:
        sys.path.insert(0, str(ROOT / "tools"))
        import house_check
        seen = json.loads(house_check.OUT.read_text()) if house_check.OUT.exists() else {}
        print("\n".join("houses: " + house_check.told(c) for c in seen.get("against", [])))
        bad = house_check.verdict(seen, json.loads((ROOT / "web/data/game/streets.json").read_text())["archive"]["file"])
        print("houses against the archives before: " + ("; ".join(bad) or "none gone without a reason, no more on streets or in each other"))
        fails += bad
    if a.json:
        Path(a.json).write_text(json.dumps(report, ensure_ascii=False, indent=1))
    if fails:
        print("OVER TOLERANCE:\n  " + "\n  ".join(fails))
    return 1 if (a.gate and fails) else 0


if __name__ == "__main__":
    sys.exit(main())
