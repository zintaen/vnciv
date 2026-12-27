"""The far city everywhere: game_far.py's boxes, streets, trees, ground picture and names, by blocks of 4 × 4 street tiles
(3.2 km) in one PMTiles archive; the client lays the 6 × 6 blocks round a place side by side (web/js/ext/game/farcity.js).

    uv run --group h3 --with pillow python -m pipeline.build.game_fartiles x0 y0 x1 y1 out | cities out     (map units)
    … --sample N        N chunks of 8 × 8 blocks at random, written nowhere: what the country would weigh

A block (PMTiles z10 x/y, gzip): uint32 length of its header, the header as JSON {tiles: [[tx, ty, boxes, top m]], ways, parts:
[bytes of each part]}, then the parts as game_far.py packs them, not compressed again: boxes, ways, trees, names, the ground's png;
ways and names lie from the block's own centre. Last, 16 × 16 int16, the height of the ground (dm) in the middle of each 200 m,
row 0 north (the country layer's). No block: open sea."""
from __future__ import annotations

import gzip
import io
import json
import math
import random
import sqlite3
import struct
import sys
import time

import numpy as np

from ..fetch import ROOT
from . import game_far as F
from .game_far import tile_boxes
from .game_streets import MANIFEST, SIDE, M, Z
from .osm_full import STORE

BZ, N, PX = Z - 2, 4, 640  # (5 m a pixel)
SPAN = N * SIDE
# the country layer's land use (100 m, game_country.py CLASSES) → how green, where OpenStreetMap says less
COVER = {4: 255, 12: 255, 5: 182, 6: 146, 11: 146, 2: 146, 3: 146, 14: 146, 15: 146}


def scenes():
    """Every scene's square and own heights, read when a block first needs them: height(x, y) in map metres (y north)."""
    from functools import lru_cache
    C = json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]
    load = lru_cache(4)(F.scene_heights)

    def near(x0, y0):
        cs = [c for c in C if abs(c["map"]["x"] - x0 - SPAN / 2) < SPAN and abs(c["map"]["y"] - y0 - SPAN / 2) < SPAN and (ROOT / f"web/data/game/{c['id']}.json").exists()]

        def at(x, y):
            for c in cs:
                h = load(c["id"])(x - c["map"]["x"] * M, y + c["map"]["y"] * M)
                if h:
                    return h
            return None
        return at if cs else lambda x, y: None
    return near


def ground(bx, by, rd, pic, land):
    """The country layer's land use and sea, and the street tiles' own water (a coast's, with the sea) into the picture; → it as an image."""
    from PIL import Image
    from rasterio.features import rasterize
    a = pic
    B, k, c = a[..., 2], PX // N, M * SIDE / (PX // N)  # px a tile, m a px
    for v in sorted(set(COVER.values())):  # (a 100 m cell's square corners rounded off)
        q = np.isin(land["cls"], [i for i, g in COVER.items() if g == v])
        if q.any():
            q = np.array(Image.fromarray(q.astype(np.uint8) * 255).resize((PX, PX), Image.BICUBIC)) > 127
            a[..., 1] = np.maximum(a[..., 1], q * np.uint8(v))
    for j in range(N):
        for i in range(N):
            raw, at = rd.get(Z, bx * N + i, by * N + j), (slice(j * k, j * k + k), slice(i * k, i * k + k))
            if not raw:
                q = land["cls"][j * 8:j * 8 + 8, i * 8:i * 8 + 8] == 0
                B[at] = np.maximum(B[at], np.kron(q, np.full((k // 8, k // 8), 255, np.uint8)) if land["sea"] is None else land["sea"][at])
                continue
            d = json.loads(gzip.decompress(raw))
            for key, v in (("water", 255), ("land", 0)):
                g = [dict(type="Polygon", coordinates=[[(r[q] / c + k / 2, k / 2 - r[q + 1] / c) for q in (*range(0, len(r), 2), 0)]]) for r in d.get(key) or [] if len(r) > 5]
                if g:
                    m = rasterize([({**p, "coordinates": [[(x * 4, y * 4) for x, y in p["coordinates"][0]]]}, 1) for p in g], out_shape=(4 * k, 4 * k), dtype="float32").reshape(k, 4, k, 4).mean((1, 3))  # (a coast without steps)
                    B[at] = np.round(B[at] * (1 - m) + v * m)
    # sand is green and water both full (farcity.js GROUND_F): by its share of a pixel, down to the water's own edge; a green under water is none
    from PIL import ImageFilter
    wide = lambda v: np.array(Image.fromarray((v * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) / 255  # noqa: E731
    s, w = a[..., 0] / 255, B / 255
    s = np.maximum(s, np.where(wide(w) > 0, wide(s), 0))
    a[..., 1], a[..., 2] = np.maximum(np.where(w > 0.5, 0, a[..., 1]) * (1 - s), 255 * s * (1 - w)), 255 * np.maximum(w, s)
    im = Image.fromarray((np.round(a[..., 1] / 255 * 7) * 4 + np.round(B / 85)).astype(np.uint8), "P")
    im.putpalette([v for q in range(32) for v in (0, round((q >> 2) * 255 / 7), (q & 3) * 85)])
    return im


def country(rd, bx, by):
    """The block's part of the country layer's z9 tile → {h: 16 × 16 dm, cls: 32 × 32 classes} (0 sea), or None: no tile."""
    from .game_country import decode_tile
    raw = rd.get(9, bx // 2, by // 2)
    if not raw:
        return None
    d, i, j = decode_tile(gzip.decompress(raw)), (bx % 2) * 32, (by % 2) * 32
    return dict(h=d["h"][j + 1:j + 32:2, i + 1:i + 32:2], cls=d["cls"][j:j + 32, i:i + 32], sea=coast_sea(d, bx % 2, by % 2))


def coast_sea(d, i, j):
    """The sea of the block (i, j) of a z9 tile by the coastline in it (the 100 m cells' own coast is their hexagons': up to 300 m out), 0 … 255 a pixel; None: no coast there."""
    from rasterio.features import rasterize
    from .game_city import sea_and_isles
    H, at = 3200.0, np.r_[0, d["end"]]
    P = [d["xy"][at[q]:at[q + 1]].astype(float) / 65535 * 2 * H for q in np.flatnonzero(d["kind"] == 5)]
    if not P:
        return None
    sea, isles = sea_and_isles([[(x - H, H - y) for x, y in p] for p in P], H)
    px = lambda r: dict(type="Polygon", coordinates=[[((x + H) / 1.25 - i * 2560, (H - y) / 1.25 - j * 2560) for x, y in [*r, r[0]]]])  # noqa: E731
    g = [(px(r), 1) for r in sea if len(r) > 2] + [(px(r), 0) for r in isles if len(r) > 2]
    return (rasterize(g, out_shape=(2560, 2560), dtype="float32").reshape(640, 4, 640, 4).mean((1, 3)) * 255).astype(np.uint8) if sea else None


def block(rd, cd, db, bx, by, near):
    """→ the block's bytes and its parts' sizes, or None: open sea."""
    land = country(cd, bx, by)
    if land is None:
        return None
    x0, y0 = bx * SPAN, by * SPAN
    h, special, tiles, blob = near(x0, y0), [q for s in F.SHAPES for q in F.shapes(s, x0, y0)], [], b""
    for ty in range(by * N, by * N + N):
        for tx in range(bx * N, bx * N + N):
            rows, _ = tile_boxes(rd, db, tx, ty, special, h)
            if rows:
                blob += F.pack(rows)
            tiles.append([tx, ty, len(rows), round(max((r[5] for r in rows), default=0))])  # (one without a house too: its trees, its ground)
    roads = F.ways(db, x0, y0, SPAN)
    if not blob and not roads and not land["cls"].any():
        return None
    pic, buf = F.mask(db, x0, y0, SPAN, PX), io.BytesIO()
    pic = ground(bx, by, rd, pic, land)
    pic.save(buf, "PNG", optimize=True)
    doc = F.names(db, dict(id="b", map=dict(x=x0 + SPAN / 2, y=y0 + SPAN / 2)), x0, y0, SPAN)
    z = lambda b: gzip.compress(b, 9, mtime=0)  # noqa: E731
    parts = [blob, F.pack_ways(roads) if roads else b"", F.known_trees(db, x0, y0, SPAN), json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode(), buf.getvalue(), land["h"].astype("<i2").tobytes()]
    head = json.dumps(dict(tiles=tiles, ways=len(roads), parts=[len(p) for p in parts]), separators=(",", ":")).encode()
    return z(struct.pack("<I", len(head)) + head + b"".join(parts)), [len(z(p)) for p in parts], sum(t[2] for t in tiles)


_S = {}


def work(q):
    if not _S:
        from pmtiles.reader import MmapSource, Reader
        man, cman = json.loads(MANIFEST.read_text()), json.loads((ROOT / "web/data/game/country.json").read_text())
        _S["cd"] = Reader(MmapSource(open(ROOT / "web" / cman["archive"]["dev_url"], "rb")))
        _S.update(f=open(ROOT / "web" / man["archive"]["dev_url"], "rb"), db=sqlite3.connect(f"file:{STORE}?mode=ro", uri=True), near=scenes())
        _S["rd"] = Reader(MmapSource(_S["f"]))
        F.print = lambda *a, **k: None  # (a line a block is no news)
    return q, block(_S["rd"], _S["cd"], _S["db"], *q, _S["near"])


def works(qs):
    return [work(q) for q in qs]


def run(todo, jobs=6):
    """The blocks by the chunk of the store they read (F.osm_chunk) → [((x, y), block)], as they come."""
    from concurrent.futures import ProcessPoolExecutor
    k, by = F.CHUNK // N, {}
    for q in todo:
        by.setdefault((q[0] // k, q[1] // k), []).append(q)
    with ProcessPoolExecutor(jobs) as ex:
        for part in ex.map(works, by.values()):
            yield from part


def main(a):
    t0 = time.time()
    if a[0] == "--sample":
        from pmtiles.reader import MmapSource, all_tiles
        cman = json.loads((ROOT / "web/data/game/country.json").read_text())
        all_ = sorted((2 * x + i, 2 * y + j) for (z, x, y), _ in all_tiles(MmapSource(open(ROOT / "web" / cman["archive"]["dev_url"], "rb"))) if z == 9 for i in (0, 1) for j in (0, 1))
        random.seed(1)
        k = F.CHUNK // N  # (whole chunks, as a build goes: its time tells the country's)
        by = {}
        for q in all_:
            by.setdefault((q[0] // k, q[1] // k), []).append(q)
        pick = [q for c in random.sample(sorted(by), int(a[1])) for q in by[c]]
        S, n, k = [0] * 6, 0, 0
        for _, r in run(pick):
            if r:
                k += 1
                n += r[2]
                S = [p + q for p, q in zip(S, r[1])]
        f = len(all_) / len(pick)
        print(f"{len(all_):,} blocks in the country, {len(pick)} built ({k} not empty) in {time.time() - t0:.0f} s; the country: "
              + ", ".join(f"{w} {v * f / 1e6:.0f} MB" for w, v in zip(("boxes", "ways", "trees", "names", "picture", "heights"), S)) + f", together {sum(S) * f / 1e6:.0f} MB, {n * f / 1e6:.1f} M houses")
        return
    from hashlib import sha256
    from pathlib import Path

    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer
    if a[0] == "cities":  # (20 km each way of every scene)
        r = math.ceil(100 / SPAN)
        at = [(math.floor(c["map"]["x"] / SPAN), math.floor(c["map"]["y"] / SPAN)) for c in json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]]
        todo = {(x + i, y + j) for x, y in at for i in range(-r, r + 1) for j in range(-r, r + 1)}
    else:
        x0, y0, x1, y1 = (math.floor(float(v) / SPAN) for v in a[:4])
        todo = {(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}
    todo = sorted(todo, key=lambda q: zxy_to_tileid(BZ, *q))
    out, S, n, have = a[-1], [0] * 6, 0, {}
    for q, r in run(todo):  # ponytail: held in memory (0.3 GB for the country), the archive wants them in its own order
        if r:
            have[q], S, n = r[0], [p + v for p, v in zip(S, r[1])], n + r[2]
    with open(out, "wb") as f:
        w = Writer(f)
        for q in todo:
            if q in have:
                w.write_tile(zxy_to_tileid(BZ, *q), have[q])
        w.finalize(dict(tile_type=TileType.UNKNOWN, tile_compression=Compression.GZIP, min_lon_e7=1020000000, min_lat_e7=80000000, max_lon_e7=1100000000, max_lat_e7=234000000, center_zoom=BZ, center_lon_e7=1060000000, center_lat_e7=160000000), dict(format="vnciv far city blocks", sources=F.SOURCES))
    sha = sha256(Path(out).read_bytes()).hexdigest()
    p = Path(out).with_name(f"vnciv_far_{sha[:10]}.pmtiles")
    Path(out).rename(p)
    man = json.loads(MANIFEST.read_text())
    (ROOT / "web/data/game/far.json").write_text(json.dumps(dict(
        sources=F.SOURCES, archive=dict(file=p.name, url=f"https://tiles.atlasvn.online/{p.name}", dev_url=f"dev/far/{p.name}", bytes=p.stat().st_size, sha256=sha, tile_compression="gzip", internal_compression="gzip"),
        streets=man["archive"]["file"], osm_date=man["osm_date"], attribution=man["attribution"], z=BZ, n=N, side=SIDE, m=M, px=PX, w_max=F.W_MAX, h_max=F.H_MAX, count=n, rules=F.RULES), separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"{p}: {len(todo)} blocks, {n:,} houses, " + ", ".join(f"{w} {v / 1e6:.2f}" for w, v in zip(("boxes", "ways", "trees", "names", "picture", "heights"), S)) + f" MB, {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main(sys.argv[1:]) if len(sys.argv) > 2 else sys.exit(__doc__)
