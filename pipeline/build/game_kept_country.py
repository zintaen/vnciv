"""What is never broken, over the whole country's street tiles (game_kept.py does the town squares).

Every street tile gets one key, written after everything that adds, drops or sorts its rows:
    "kept": {"b": [...], "ms": [...], "ground": [[x0, y0, …]]}
(On the plateau of Đà Lạt also "glass_ms", greenhouses.py: which machine outlines are greenhouses.)
b and ms are row numbers of the tile's own buildings and buildings_ms (plain, as posts and posts_ms); ground the outlines of kept
sites (whole metres, the tile's frame), inside which everything is kept. All three are there where nothing is kept: a tile with no
such key is one nobody looked at, and no house breaks there. Run it after any build of the archive: it writes a new one beside
it and names it in web/data/game/streets.json. The names and sources stay in data/interim/game/kept-places.json.gz.

    uv run --group h3 python -m pipeline.build.game_kept_country [FILE.pmtiles] [--write]   # without --write: counts and sizes only
FILE: an archive in web/dev/streets that streets.json does not name yet (game_streets.join()'s); --write names the finished one.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import math
import sys
from collections import Counter
from multiprocessing import get_context

import numpy as np

from ..fetch import RAW, ROOT
from . import game_city as G
from . import game_kept as K
from . import game_streets as S
from . import greenhouses
from .game_streets import H, M, SIDE
from .h3grid import to_map

PLACES = ROOT / "data" / "interim" / "game" / "kept-places.json.gz"
FEATURES, BY_TILE, OTHER = [], {}, []  # (filled before the pool forks)


def in_scene(r):
    """A landmark placed by a town square's metres (its outline "ring" where it has one) → [(lon, lat)…] | None."""
    if r.get("x") is None or not r.get("scene"):
        return None
    d = json.loads((ROOT / "data" / "interim" / "game" / f"{r['scene']}.json").read_text())
    o = d["origin"]
    kx, ky = G.scene_scale(d["id"], o["lat"])
    q = r.get("ring") or [r["x"], r["y"]]
    return [(o["lon"] + x / kx, o["lat"] + y / ky) for x, y in zip(q[::2], q[1::2])]


def places():
    """[(kind, name, source, [(map x, map y)…] or one point, is a building)] from OpenStreetMap and the landmarks."""
    out = []
    for path in [G.PBF, *sorted((RAW / "big" / "game_osm_islands").glob("*.osm"))]:
        for k, name, ll, house in K.features(path):
            if ll:
                out.append((k, name, "OpenStreetMap", ll, house))
    loose = []
    names = {n.casefold() for _, n, *_ in out if n}
    for r in json.loads((ROOT / "web/data/game/landmarks.json").read_text())["landmarks"]:
        ll = [(r["lon"], r["lat"])] if r.get("lon") is not None else in_scene(r)
        if ll:
            out.append(("landmark", r["name"], "landmarks.json", ll, False))
        elif r["name"].casefold() not in names:
            loose.append((r["name"], r.get("state")))
    ll = np.array([p for f in out for p in f[3]])
    x, y = to_map(ll[:, 0], ll[:, 1])
    at = 0
    for i, f in enumerate(out):
        n = len(f[3])
        out[i] = (*f[:3], np.column_stack((x[at:at + n], y[at:at + n])), f[4])
        at += n
    return out, loose


def by_tile(features):
    """{(tx, ty): [feature index]}: every tile a feature's box (a point: 20 m round it) reaches."""
    out = {}
    for i, (_, _, _, q, _) in enumerate(features):
        pad = 20 / M if len(q) < 3 else 0
        (x0, y0), (x1, y1) = q.min(axis=0) - pad, q.max(axis=0) + pad
        for tx in range(int(x0 // SIDE), int(x1 // SIDE) + 1):
            for ty in range(int(y0 // SIDE), int(y1 // SIDE) + 1):
                out.setdefault((tx, ty), []).append(i)
    return out


def mean(ring):
    return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)


def join(houses, sites):
    """houses: [ring]; sites: [(ring or one point, is a building)] in the tile's metres → (kept house indices, grounds)."""
    mids = [mean(r) for r in houses]
    boxes = [(min(x for x, _ in r), min(y for _, y in r), max(x for x, _ in r), max(y for _, y in r)) for r in houses]
    kept, ground = set(), []
    for q, house in sites:
        if len(q) < 3:
            x, y = q[0]
            held = [n for n, b in enumerate(boxes) if b[0] <= x <= b[2] and b[1] <= y <= b[3] and G.inside_ring(x, y, houses[n])]
            if not held and houses:
                n = min(range(len(houses)), key=lambda n: math.dist((x, y), mids[n]))
                held = [n] if math.dist((x, y), mids[n]) <= K.NEAR else []
            kept.update(held)
            if not held and abs(x) <= H and abs(y) <= H:
                s = K.SQUARE
                ground.append([round(v) for v in (x - s, y - s, x + s, y - s, x + s, y + s, x - s, y + s)])
            continue
        x0, y0 = min(x for x, _ in q), min(y for _, y in q)
        x1, y1 = max(x for x, _ in q), max(y for _, y in q)
        mx, my = mean(q)
        for n, b in enumerate(boxes):
            if b[0] > x1 or b[2] < x0 or b[1] > y1 or b[3] < y0:
                continue
            # (its middle in the outline, the outline's in it, or two of its corners: a shared wall alone does not count)
            if (G.inside_ring(*mids[n], q) or G.inside_ring(mx, my, houses[n])
                    or sum(G.inside_ring(x, y, q) for x, y in houses[n]) >= 2):
                kept.add(n)
        if not house or not houses:  # (no house row here: the outline itself keeps whatever is drawn there)
            r = G.simplify_ring(q, 2.0)
            r = r and G.clip_box(r, -H - 20, -H - 20, H + 20, H + 20)
            if r and len(r) > 2:
                ground.append([round(v) for p in r for v in p])
    return kept, ground


def one(job):
    """One street tile → ((x, y), its gzip bytes with "kept", counts, province)."""
    (_, tx, ty), blob = job
    T = json.loads(gzip.decompress(blob))
    rows = dict(b=T["buildings"], ms=T["buildings_ms"])
    rings = [list(zip(r[2::2], r[3::2])) for rr in rows.values() for r in rr]
    looks = {(a, b): (t, m) for a, b, t, _, _, m, *_ in (T.get("look") or {}).get("b", [])}
    cx, cy = (tx + .5) * SIDE, (ty + .5) * SIDE
    sites = []
    for i in BY_TILE.get((tx, ty), ()):
        _, _, _, q, house = FEATURES[i]
        sites.append(([((x - cx) * M, (cy - y) * M) for x, y in q.tolist()], house))
    kept, ground = join(rings, sites)
    n_b = len(rows["b"])
    known = material = 0
    for n, r in enumerate(rings):
        x, y = mean(r)
        ty_, ma = looks.get((math.floor(x + .5), math.floor(y + .5)), (0, 0))
        known += bool(ty_) or n in kept
        material += bool(ma)
    count = dict(tiles=1, houses=len(rings), kept=len(kept), unknown=len(rings) - known, material=material)
    T["kept"] = dict(b=sorted(n for n in kept if n < n_b), ms=sorted(n - n_b for n in kept if n >= n_b), ground=ground)
    if greenhouses.on_plateau(tx, ty):
        T["glass_ms"] = greenhouses.rows(T, tx, ty, OTHER)
        count["greenhouses"] = len(T["glass_ms"])
    count["with_kept"] = bool(kept or ground)
    data = gzip.compress(json.dumps(T, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0)  # (as tile() encodes)
    count.update(bytes_before=len(blob), bytes=len(data), over_cap=len(data) > S.MAX_GZ)
    return (tx, ty), data, count, T.get("province", "?")


def near_province(prov, tx, ty, reach=60):
    """The province of the nearest street tile that names one (a place outside the tiles has none of its own)."""
    for r in range(reach):
        for i in range(-r, r + 1):
            for j in (-r, r) if abs(i) < r else range(-r, r + 1):
                if prov.get((tx + i, ty + j), "?") != "?":
                    return prov[tx + i, ty + j]
    return "?"


def main(args):
    global FEATURES, BY_TILE, OTHER
    from pmtiles.reader import MmapSource, all_tiles
    FEATURES, loose = places()
    BY_TILE = by_tile(FEATURES)
    OTHER = greenhouses.grounds(S.INTERIM.parent / "osm.sqlite")
    streets = next((a for a in args if a.endswith(".pmtiles")), None) or json.loads(S.MANIFEST.read_text())["archive"]["file"]
    print(f"{len(FEATURES):,} kept places; landmarks with no point and no namesake in the map: {len(loose)}", flush=True)
    total, out, prov = Counter(), {}, {}
    with open(S.OUT_DIR / streets, "rb") as f, get_context("fork").Pool(8) as pool:
        for key, data, count, pv in pool.imap_unordered(one, all_tiles(MmapSource(f)), chunksize=32):
            total.update(count)
            out[key], prov[key] = data, pv
    kinds = Counter()
    for k, _, _, q, _ in FEATURES:
        mx, my = q.mean(axis=0)
        kinds[near_province(prov, int(mx // SIDE), int(my // SIDE)), k] += 1
    print(json.dumps(total))
    print("by kind:", json.dumps(Counter(k for k, *_ in FEATURES)))
    PLACES.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(PLACES, "wt") as g:
        json.dump(dict(columns=["kind", "name", "source", "outline (map units)", "building"],
                       rows=[[k, n, s, np.round(q, 5).ravel().tolist(), h] for k, n, s, q, h in FEATURES],
                       no_point=loose, by_province={f"{p} {k}": v for (p, k), v in sorted(kinds.items())}), g, ensure_ascii=False,
                  separators=(",", ":"))
    if "--write" in args:
        write(out)


def write(tiles):
    """{(x, y): gzip bytes} → a new streets archive beside the named one, and streets.json naming it."""
    from ..street.level import follow
    tmp = S.OUT_DIR / "kept.pmtiles"
    S.write_tiles(tmp, tiles)
    data = tmp.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    name = f"vnciv_streets_{sha[:10]}.pmtiles"
    tmp.replace(S.OUT_DIR / name)
    man = json.loads(S.MANIFEST.read_text())
    man["archive"].update(file=name, url=f"{S.TILES_ORIGIN}/{name}", dev_url=f"dev/streets/{name}", bytes=len(data), sha256=sha)
    sizes = [len(v) for v in tiles.values()]
    man["totals"].update(tiles=len(tiles), bytes=len(data), tile_bytes=dict(max=max(sizes), mean=round(sum(sizes) / len(sizes))))
    S.MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    follow()
    print(name, f"{len(data):,} bytes")


if __name__ == "__main__":
    main(sys.argv[1:])
