"""Each building's own height from Google Open Buildings 2.5D Temporal (2023, CC BY 4.0), for the footprints that carry
none in OpenStreetMap: the median of the raster over the footprint. The 100 m average (game_ghsl.py) made towers of the
shophouses round a tower.

    uv run --group h3 python -m pipeline.build.game_heights hcm [hn …]    fetch: the scene's square cut out of Google's tiles
        → data/raw/big/game_google_heights/<scene>.tif (uint16 decimetres, 0 = no building there; UTM, 0.5 m)
    uv run --group h3 python -m pipeline.build.game_heights --area VN56 … fetch: under a province's street squares, at 1 m, whole files
    uv run --group h3 python -m pipeline.build.game_heights --table       the list of the files the country needs (pipeline/google_heights.json)
    uv run --group h3 python -m pipeline.build.game_heights --rows hcm    set them in web/data/game/<scene>.json as it is
        (game_city.py does the same in a full build)
"""
from __future__ import annotations

import json
import math
import os
import shutil
import sys
import urllib.request

import numpy as np

from ..fetch import RAW, ROOT
from ..geo import scene_scale

DIR = RAW / "big" / "game_google_heights"
YEAR = "2023_06_30"  # (the newest epoch)
BUCKET = "https://storage.googleapis.com/storage/v1/b/open-buildings-temporal-data/o?maxResults=1000&"
SRC = 5
S2 = ["31744", "3174c", "31754", "3175c", "31764", "3176c", "3134c", "31354", "3135c", "31344"]  # (where fetch() looks for a scene of the south)
OFF = (-2.0, 4.0)  # m east, north: where the raster has a house, seen from where OpenStreetMap has it (measured over 37 squares of TP.HCM)
PRESENT, MIN_PX, FLOOR_DM, NEAR = 0.3, 8, 32, 12  # (Google's own cut for "a building is here" is 0.34 at 4 m)


def _frame(scene, origin):
    return scene_scale(scene, origin["lat"])  # (metres a degree of the scene's own frame: true ones where geo.TRUE_FRAME says so)


def fetch(scene, tokens):
    """tokens: the S2 cells to look in ("31754", …). → the scene's window of the tile that holds its middle."""
    os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"
    import rasterio
    from rasterio.warp import transform
    from rasterio.windows import Window, from_bounds
    d = json.loads((ROOT / f"web/data/game/{scene}.json").read_text())
    o, H, (kx, ky) = d["origin"], d["half_m"] + 20, _frame(scene, d["origin"])
    for tok in tokens:
        with urllib.request.urlopen(f"{BUCKET}prefix=v1/geotiffs/{tok}_{YEAR}/", timeout=60) as r:
            names = [i["name"] for i in json.load(r).get("items", []) if i["name"].endswith(".tif")]
        for n in names:
            with rasterio.open(f"/vsicurl/https://storage.googleapis.com/open-buildings-temporal-data/{n}") as r:
                (x,), (y,) = transform("EPSG:4326", r.crs, [o["lon"]], [o["lat"]])
                if not (r.bounds.left <= x < r.bounds.right and r.bounds.bottom < y <= r.bounds.top):
                    continue
                xs, ys = transform("EPSG:4326", r.crs, [o["lon"] + a / kx for a in (-H, H, -H, H)], [o["lat"] + a / ky for a in (-H, -H, H, H)])
                w = from_bounds(min(xs), min(ys), max(xs), max(ys), r.transform).round_offsets().round_lengths()
                # ponytail: one tile only; a scene over a tile's edge keeps the 100 m average beyond it (merge the tiles when one is)
                w = w.intersection(Window(0, 0, r.width, r.height))
                h, p = r.read(2, window=w), r.read(3, window=w)
                out = np.where(p > PRESENT, np.clip(h, 0, 200) * 10, 0).astype("uint16")
                DIR.mkdir(parents=True, exist_ok=True)
                with rasterio.open(DIR / f"{scene}.tif", "w", driver="GTiff", width=out.shape[1], height=out.shape[0], count=1, dtype="uint16",
                                   crs=r.crs, transform=r.window_transform(w), compress="deflate", predictor=2, tiled=True) as t:
                    t.write(out, 1)
                print(f"    {scene}: {n}, {out.shape[1]} × {out.shape[0]} px")
                return
    raise SystemExit(f"{scene}: in none of the tiles of {tokens}")


def s2_token(lon, lat, level=7):
    """The S2 cell's token: Google names its folders so (s2geometry.io: a cube's faces, a Hilbert curve on each)."""
    a, b = math.radians(lat), math.radians(lon)
    p = (math.cos(a) * math.cos(b), math.cos(a) * math.sin(b), math.sin(a))
    k = max(range(3), key=lambda i: abs(p[i]))
    f, (x, y, z) = k + 3 * (p[k] < 0), p
    u, v = [lambda: (y / x, z / x), lambda: (-x / y, z / y), lambda: (-x / z, -y / z),
            lambda: (z / x, y / x), lambda: (z / y, -x / y), lambda: (-y / z, -x / z)][f]()
    i, j = (min(2 ** 30 - 1, int((.5 * math.sqrt(1 + 3 * w) if w >= 0 else 1 - .5 * math.sqrt(1 - 3 * w)) * 2 ** 30)) for w in (u, v))
    pos, o = f, f & 1  # (orientation: bit 0 swaps the axes, bit 1 inverts)
    for q in range(29, 29 - level, -1):
        at = ((0, 1, 3, 2), (0, 3, 1, 2), (2, 3, 1, 0), (2, 1, 3, 0))[o][(i >> q & 1) << 1 | (j >> q & 1)]
        pos, o = pos << 2 | at, o ^ (1, 0, 0, 3)[at]
    return f"{(pos << 1 | 1) << (60 - 2 * level):016x}".rstrip("0")


def _area_file(job):
    """One of Google's files at 1 m (its own overview; the heights are 4 m sharp) → DIR/area/<file>.tif, and (file, None or what went wrong)."""
    f, folder = job
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="8", GDAL_HTTP_RETRY_DELAY="2", GDAL_HTTP_TIMEOUT="120")
    import rasterio
    from rasterio.enums import Resampling
    out = DIR / "area" / f
    if out.exists():
        return f, None
    if shutil.disk_usage(DIR).free < SPARE:
        return f, "the disk is nearly full"
    tmp = out.with_suffix(".part")
    try:
        with rasterio.open(f"/vsicurl/https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/{folder}_{YEAR}/{f}") as r:
            shape = (r.height // 2, r.width // 2)
            h, p = (r.read(k, out_shape=shape, resampling=Resampling.nearest) for k in (2, 3))
            v = np.where(p > PRESENT, np.clip(h, 0, 200) * 10, 0).astype("uint16")
            with rasterio.open(tmp, "w", driver="GTiff", width=shape[1], height=shape[0], count=1, dtype="uint16", crs=r.crs,
                               transform=r.transform * r.transform.scale(2, 2), compress="deflate", predictor=2, tiled=True) as o:
                o.write(v, 1)
        with rasterio.open(tmp) as t:  # (read back whole before it counts as there)
            if not np.array_equal(t.read(1), v):
                raise OSError("what was written reads back otherwise")
        tmp.rename(out)
    except Exception as e:  # (one file's trouble is not the others'; the next call asks for it again)
        tmp.unlink(missing_ok=True)
        return f, str(e)[:200]
    return f, None


FILES = ROOT / "pipeline" / "google_heights.json"  # {Google's file: [EPSG, left, bottom, right, top, folder]}: every one under a square of the builder's list or its ring
SPARE = 30e9  # bytes of the disk that stay free
MARGIN = 600  # m round a square's middle: the square and what it reads past its edge


def table():
    """FILES anew from Google's own list (minutes): needed when the builder gets squares elsewhere, or YEAR changes."""
    from concurrent.futures import ThreadPoolExecutor
    import rasterio
    from .game_country import to_lonlat
    from .game_streets import SIDE, ringed, squares
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="8")
    want = ringed(set().union(*squares().values()))
    t = np.array(sorted(want), float)
    folders = sorted({s2_token(*p) for p in zip(*(v.tolist() for v in to_lonlat((t[:, 0] + .5) * SIDE, (t[:, 1] + .5) * SIDE)))})

    def names(tok):  # (a folder has under 100 files: one page)
        with urllib.request.urlopen(f"{BUCKET}prefix=v1/geotiffs/{tok}_{YEAR}/", timeout=60) as r:
            return [(tok, i["name"]) for i in json.load(r).get("items", []) if i["name"].endswith(".tif")]

    def frame(job):
        with rasterio.open(f"/vsicurl/https://storage.googleapis.com/open-buildings-temporal-data/{job[1]}") as r:
            return job[1].rsplit("/", 1)[1], [r.crs.to_epsg(), *(round(v) for v in r.bounds), job[0]]
    with ThreadPoolExecutor(32) as ex:
        T = dict(ex.map(frame, [j for js in ex.map(names, folders) for j in js]))
    rows = ",\n".join(f'"{f}":{json.dumps(T[f], separators=(",", ":"))}' for f in files_under(want, T))
    what = json.loads(FILES.read_text())["what"]
    FILES.write_text(f'{{"what":{json.dumps(what)},"files":{{\n{rows}\n}}}}\n')


def files_under(want, table=None):
    """The files of FILES that lie under these street squares {(x, y)}, sorted: what a build of them reads."""
    from rasterio.warp import transform
    from .game_country import to_lonlat
    from .game_streets import SIDE
    table = json.loads(FILES.read_text())["files"] if table is None else table
    if not want:
        return []
    t = np.array(sorted(want), float)
    lo, la = to_lonlat((t[:, 0] + .5) * SIDE, (t[:, 1] + .5) * SIDE)
    at = {e: [np.array(v) for v in transform("EPSG:4326", f"EPSG:{e}", lo.tolist(), la.tolist())] for e in {b[0] for b in table.values()}}
    m = MARGIN
    return sorted(f for f, (e, x0, y0, x1, y1, *_) in table.items()
                  if ((at[e][0] > x0 - m) & (at[e][0] < x1 + m) & (at[e][1] > y0 - m) & (at[e][1] < y1 + m)).any())


def need(want, table=None):
    """Stops a build whose height files are not all there: without them the houses took the average of their 100 m cell and nothing said so."""
    need = files_under(want, table)
    gone = [f for f in need if not (DIR / "area" / f).is_file()]
    if gone:
        raise SystemExit(f"game_heights: {len(gone):,} of the {len(need):,} height files under these {len(want):,} squares are not in {DIR / 'area'} "
                         f"({', '.join(gone[:3])}{' …' if len(gone) > 3 else ''}). Their houses would get the average of a 100 m cell. "
                         "Fetch them: uv run --group h3 python -m pipeline.build.game_heights --area all (what is there stays)")


def fetch_area(codes, workers=3):
    """Google's files under the street squares of these provinces ("VN56", …; "all"). A file that is there is kept."""
    from .game_streets import squares
    by = squares()
    fetch_squares(set().union(*(by[c] for c in (by if codes == ["all"] else codes))), workers)


def fetch_squares(want, workers=3):
    """Google's files under these street squares {(x, y)}; what is there stays. Ends with an error where one could not be had."""
    from concurrent.futures import ProcessPoolExecutor, as_completed
    table = json.loads(FILES.read_text())["files"]
    (DIR / "area").mkdir(parents=True, exist_ok=True)
    jobs = [(f, table[f][5]) for f in files_under(want, table) if not (DIR / "area" / f).exists()]
    print(f"    {len(want):,} squares, {len(jobs):,} files to fetch", flush=True)
    bad = []
    with ProcessPoolExecutor(workers) as pool:
        for n, q in enumerate(as_completed([pool.submit(_area_file, j) for j in jobs]), 1):
            f, why = q.result()
            if why:
                bad.append(f)
                print(f"    {f}: {why}", flush=True)
            if not n % 50:
                print(f"    {n:,} of {len(jobs):,}", flush=True)
    sums()
    if bad:
        raise SystemExit(f"game_heights: {len(bad):,} files could not be fetched; the same command goes on with them")


def sums():
    """DIR/area.sha256 (`shasum -a 256 -c` in DIR reads it): a line for each file that has none yet; one that is no longer what its line says stops it."""
    import hashlib
    p = DIR / "area.sha256"
    had = dict(reversed(v.split("  ", 1)) for v in p.read_text().splitlines()) if p.exists() else {}
    now = {f"area/{f.name}": hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted((DIR / "area").glob("*.tif"))}
    if odd := [f for f, h in now.items() if had.get(f, h) != h]:
        raise SystemExit(f"game_heights: {len(odd):,} files are not what they were when fetched ({', '.join(odd[:3])}): delete them and fetch again")
    p.write_text("".join(f"{h}  {f}\n" for f, h in sorted((had | now).items()) if f in now))
    print(f"    {len(now):,} files, {len(set(now) - set(had)):,} of them new in {p}", flush=True)


BLUR = 8  # m
GONE = 0.1  # under this share of an outline built in the raster (2023): it has not been seen since its own source's picture


LOW, EDGE, DOUBT = 2, 4, .75  # %; m; a base read lower than this share of what its whole roof shows: doubtful


def _near(m, k):
    """Every cell within k cells of one of m's."""
    for ax in (0, 1):
        n = np.cumsum(np.pad(m.astype(int), [(k + 1, k) if a == ax else (0, 0) for a in (0, 1)]), ax)
        w = 2 * k + 1
        m = (n[w:] - n[:-w] if ax == 0 else n[:, w:] - n[:, :-w]) > 0
    return m


def medians(rings, grid, tf, gone=None, doubt=None):
    """rings [[(x, y), …]] in the grid's frame → each one's median of the grid's values above 0, or None (under MIN_PX of them).
    The larger outlines are laid first: a tower on its base takes its own cells, and the base is measured where only the base is.
    gone: a list that takes, per ring, whether the raster shows (almost) no building where it lies; doubt: a set that takes the bases
    whose height the raster does not settle (it shows the towers on them and little else): on the list, to be read from a photograph."""
    from rasterio.features import rasterize
    size = [abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1]))) for r in rings]
    order = sorted(range(len(rings)), key=lambda i: -size[i])
    lab = rasterize([({"type": "Polygon", "coordinates": [[*rings[i], rings[i][0]]]}, i + 1) for i in order], out_shape=grid.shape, transform=tf, dtype="int32").ravel()
    v = grid.ravel()
    at = np.flatnonzero((lab > 0) & (v > 0))
    at = at[np.argsort(lab[at], kind="stable")]
    cut = np.searchsorted(lab[at], np.arange(1, len(rings) + 2))
    if gone is not None:
        n = np.bincount(lab, minlength=len(rings) + 1)[1:]
        gone += ((n >= MIN_PX) & (np.diff(cut) < GONE * n)).tolist()
    out = [float(np.median(v[at[a:b]])) if b - a >= MIN_PX else None for a, b in zip(cut, cut[1:])]
    # a base with something higher on it: the picture is 4 m sharp and a tower's height runs out over the roof round it, so the
    # base is read BLUR m from it (where that leaves nothing of the base, as above)
    L = lab.reshape(grid.shape)
    for i, r in enumerate(rings):
        if out[i] is None or size[i] < 2 * 150:
            continue
        c, w = zip(*(~tf * p for p in r))
        y0, y1, x0, x1 = max(0, int(min(w)) - 1), int(max(w)) + 2, max(0, int(min(c)) - 1), int(max(c)) + 2
        part = L[y0:y1, x0:x1]
        if not part.size or len(np.unique(part)) < 3:
            continue
        own = rasterize([({"type": "Polygon", "coordinates": [[*r, r[0]]]}, 1)], out_shape=part.shape, transform=tf * tf.translation(x0, y0), dtype="uint8") > 0
        on = [k for k in np.unique(part[own & (part != i + 1)]) if k and out[k - 1] and out[k - 1] > out[i] * .7]
        up = own & np.isin(part, on)
        if up.sum() < MIN_PX:
            continue
        near = lambda m, d: _near(m, max(1, round(d / abs(tf.a))))  # noqa: E731
        z, whole = grid[y0:y1, x0:x1], out[i]
        q = z[own & ~near(up, BLUR) & (part == i + 1)]
        q = q[q > 0]
        if len(q) >= MIN_PX:
            out[i] = float(np.median(q))
        # where towers cover most of it the lowest of its roof is the base's (Tôn Thất Thiệp's: 30 m, 27 on a photograph, the median 70);
        # not at its edge, where the ground beside runs in
        q = z[own & ~near(~own, EDGE)]
        q = q[q > 0]
        if len(q) >= 100 / LOW:
            out[i] = min(out[i], float(np.percentile(q, LOW)))
        if doubt is not None and (out[i] < DOUBT * whole or up.sum() > own.sum() / 2):
            doubt.add(i)
    return out


SLIM = 3.5  # a house is at most this many times as high as the side of a square of its outline's size (or SLIM_FREE)
SLIM_FREE = 12  # m
# The raster's picture is 4 m sharp: over an outline of a few square metres it reads whatever stands beside (Hà Nội: a dozen
# outlines of 9 to 32 m² at 37 m). Of 533 houses there with an OpenStreetMap height 2 are over SLIM, none over 4.


def tallest(ring):
    """The most a height read from the raster may be over this ring [(x, y), …] in metres."""
    a = abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(ring, ring[1:] + ring[:1]))) / 2
    return max(SLIM_FREE, SLIM * a ** .5)


def area_heights(L, block=4096, doubt=None):
    """doubt: a set that takes the lines whose height the files do not settle (medians()).
    Lines L (off, lon, lat: one ring each) → (float32 metres: the median of the fetched area files over each ring, NaN where they show
    no building; bool: the files cover it and show none there). A block at a time (a file is 1 to 3 GB in memory)."""
    import rasterio
    from rasterio.warp import transform
    from rasterio.windows import Window
    n = len(L.off) - 1
    out, none = np.full(n, np.nan, np.float32), np.zeros(n, bool)
    if not n:
        return out, none
    done = {}
    mid = L.off[:-1]
    for f in sorted((DIR / "area").glob("*.tif")):
        with rasterio.open(f) as t:
            if t.crs not in done:
                x, y = transform("EPSG:4326", t.crs, L.lon.tolist(), L.lat.tolist())
                done[t.crs] = np.asarray(x) + OFF[0], np.asarray(y) + OFF[1]
            X, Y = done[t.crs]
            c, r = (X[mid] - t.transform.c) / t.transform.a, (Y[mid] - t.transform.f) / t.transform.e
            at = np.flatnonzero((c >= 0) & (c < t.width) & (r >= 0) & (r < t.height) & np.isnan(out))
            key = (r[at] // block).astype(np.int64) * 1000 + (c[at] // block).astype(np.int64)
            at = at[np.argsort(key, kind="stable")]
            for part in np.split(at, np.flatnonzero(np.diff(np.sort(key))) + 1):
                if not len(part):
                    continue
                w = Window(c[part[0]] // block * block - 100, r[part[0]] // block * block - 100, block + 200, block + 200).intersection(Window(0, 0, t.width, t.height))
                rings = [list(zip(X[a:b].tolist(), Y[a:b].tolist())) for a, b in zip(L.off[part], L.off[part + 1])]
                gone, d = [], set()
                got = medians(rings, t.read(1, window=w), t.window_transform(w), gone, d)
                if doubt is not None:
                    doubt.update(part[sorted(d)].tolist())
                none[part] = gone  # (a ring at a seam is asked again in the next file, and that answer stands)
                out[part] = [np.nan if v is None else min(max(FLOOR_DM, v) / 10, tallest(r)) for v, r in zip(got, rings)]
    return out, none


def mosaic(origin, H, step, covered=False):
    """The fetched files' decimetres over the square of half-size H m round origin (lon, lat, kx, ky), a value every step m,
    north row first (0 where they show nothing); None where they cover none of it. covered: also the grid they cover."""
    import rasterio
    from rasterio.warp import transform
    from rasterio.windows import Window
    lon0, lat0, kx, ky = origin
    u = np.arange(-H + step / 2, H, step)
    lon, lat = (lon0 + np.tile(u, len(u)) / kx), (lat0 + np.repeat(-u, len(u)) / ky)
    out, done, some = np.full(len(lon), np.nan, np.float32), {}, False
    for f in sorted((DIR / "area").glob("*.tif")):
        with rasterio.open(f) as t:
            if t.crs not in done:
                x, y = transform("EPSG:4326", t.crs, lon.tolist(), lat.tolist())
                done[t.crs] = np.asarray(x) + OFF[0], np.asarray(y) + OFF[1]
            X, Y = done[t.crs]
            b = t.bounds  # (most files lie elsewhere: not worth a look at every point)
            if b.right < X.min() or b.left > X.max() or b.top < Y.min() or b.bottom > Y.max():
                continue
            col, row = np.floor((X - t.transform.c) / t.transform.a).astype(np.int64), np.floor((Y - t.transform.f) / t.transform.e).astype(np.int64)
            at = np.flatnonzero((col >= 0) & (col < t.width) & (row >= 0) & (row < t.height) & ~(out > 0))
            if not len(at):
                continue
            c0, r0 = col[at].min(), row[at].min()
            w = t.read(1, window=Window(c0, r0, col[at].max() - c0 + 1, row[at].max() - r0 + 1))
            out[at], some = w[row[at] - r0, col[at] - c0], True
    R = np.clip(np.nan_to_num(out), 0, 200).reshape(len(u), len(u)) if some else None
    return (R, ~np.isnan(out).reshape(len(u), len(u))) if covered else R


def near_cap(rows):
    """A 100 m average (src 3) beside rows with the raster's heights (src SRC): no higher than the NEAR nearest ones' median, in place."""
    known = [r for r in rows if r[1] == SRC]
    if not known:
        return
    P, V = np.array([(np.mean(r[2::2]), np.mean(r[3::2])) for r in known]), np.array([r[0] for r in known])
    for r in rows:
        if r[1] == 3:
            near = np.argsort((P[:, 0] - np.mean(r[2::2])) ** 2 + (P[:, 1] - np.mean(r[3::2])) ** 2)[:NEAR]
            r[0] = min(r[0], max(FLOOR_DM, round(float(np.median(V[near])))))


# A wide base with towers on it: the raster's median mixes both. (scene, vertex mean) → dm, read from photos (measured/ton-that-thiep.json `across`).
SEEN = {("hcm", 322, 77): 270, ("hcm", 334, 138): 270}  # Saigon Centre's shopping base; the block north of it (sky over it in a photo: under 40 m)
# what the scene's own rules say of them (game_city.rules_heights), so a rebuild keeps the sentence with the numbers
SEEN_RULE = {"hcm": " Where towers stand on a wide base the median mixes both: the base of Saigon Centre (OSM -519551097) is 27 m, read from "
                    "street photos (±1.5 m). So does the outline north of it (91 m in the raster, 27 m here: a photo of 2025 shows open sky "
                    "over it, so it is under 40 m)."}


def set_heights(scene, origin, rows):
    """Rows [h_dm, src, x0, y0, …] with no height of their own (src 0 or 3), in place: src 5 = the raster's, read as the street
    tiles read it (area_heights); one it does not show keeps its 100 m average, no higher than the NEAR nearest measured ones'
    median. → how many it set (0: no raster here)."""
    from .game_streets import Lines
    todo = [r for r in rows if r[1] in (0, 3)]
    if not todo:
        return 0
    kx, ky = _frame(scene, origin)
    L = Lines()
    for r in rows:  # (all of them: a tower that has its own height still hides its base's ground)
        L.add([(origin["lon"] + x / kx, origin["lat"] + y / ky) for x, y in zip(r[2::2], r[3::2])], 0)
    got = {id(r): m for r, m in zip(rows, area_heights(L.freeze())[0].tolist())}
    n = 0
    for r in todo:
        m = got[id(r)]
        if m == m:
            r[:2] = [SEEN.get((scene, round(np.mean(r[2::2])), round(np.mean(r[3::2]))), round(m * 10)), SRC]
            n += 1
    near_cap(todo)
    return n


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["--rows"]:
        from .game_city import height_stats, pack_rows, rules_heights, unpack_rows
        for s in args[1:]:
            p = ROOT / f"web/data/game/{s}.json"
            d = json.loads(p.read_text())
            ms = unpack_rows(d["buildings_ms"])
            n = set_heights(s, d["origin"], d["buildings"] + ms)
            d["buildings_ms"] = pack_rows(ms)
            d["stats"].update(height_stats(d["buildings"], ms))
            d["rules"] = rules_heights(d["rules"], s)
            d["sources"] = list(dict.fromkeys([*d["sources"], "game_google_heights"]))
            p.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
            print(f"    {s}: {n:,} heights from the raster")
    elif args == ["--table"]:
        table()
    elif args[:1] == ["--area"]:
        fetch_area(args[1:])
    else:
        for s in args:
            fetch(s, S2)
