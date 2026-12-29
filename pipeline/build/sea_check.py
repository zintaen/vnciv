"""Sea or land, square by square: new street tiles against the live archive and against the 2D map.

    python -m pipeline.build.sea_check OUT_DIR NEW... (NEW: .pmtiles, or .pkl {(x, y): (gzip bytes or None, …)}; later ones win)

writes OUT_DIR/sea.tsv (every square that differs from the live archive or from the 2D map, with its reason), sea.png (live
beside new, the whole country), posts.tsv and posts.png (the twenty squares with most houses on posts), and ends with 1 if a
square well inside the 2D map's land has turned wholly into sea."""
import gzip
import json
import pickle
import struct
import sys
import zlib
from collections import Counter
from pathlib import Path

import numpy as np

from . import shore_houses as SH
from .ext_z_on_land import Water, inside
from .game_country import to_lonlat

H, SIDE, M = 400, SH.SIDE, SH.M
V = (np.arange(9) + .5) / 9 * 2 * H - H
P = np.stack([a.ravel() for a in np.meshgrid(V, V)], 1)  # 81 points of a square, tile metres (x east, y north)
ISLANDS = {"Trường Sa": (111.0, 6.0, 117.5, 12.0), "Hoàng Sa": (111.0, 15.5, 113.0, 17.2), "Cát Bà": (106.9, 20.65, 107.15, 20.9),
           "Phú Quốc": (103.8, 9.9, 104.1, 10.45), "Côn Đảo": (106.5, 8.6, 106.75, 8.8), "Lý Sơn": (109.07, 15.35, 109.18, 15.42)}
FAULT = "FAULT: sea by the side of the coast well inside the 2D map's land"


def covered(rings, p):
    got = np.zeros(len(p), bool)
    for f in rings or ():
        got |= inside(np.array(f, float).reshape(-1, 2), p)
    return got


def wet_share(T):
    return float((covered(T.get("water"), P) & ~covered(T.get("land"), P)).mean())


def whole_sea(T):
    """The one ring over the whole square that the side of the coast gives (sea_and_isles with no coast in the square)."""
    # (a river's end in a corner has four points too, and an island in a wide river has a ring of water round it: no dry point at all)
    return any(len(r) == 8 and max(r) >= H and min(r) <= -H for r in T.get("water") or ()) and wet_share(T) == 1


def on_land(x, y, land):
    """The share of square (x, y) that is land on the 2D map. land: Water().land"""
    q = np.stack([(x + .5) * SIDE + P[:, 0] / M, (y + .5) * SIDE - P[:, 1] / M], 1)
    lo, hi, got = q.min(0), q.max(0), np.zeros(len(q), bool)
    for r, a, b, *_ in land:
        if (a <= hi).all() and (b >= lo).all():
            got |= inside(r, q)
    return float(got.mean())


def new_sea(T, was):
    """The whole square sea by its one ring, where the live square was not mostly water already: a lake or a reservoir that
    OpenStreetMap maps over a whole square has the same ring, and was water before."""
    return whole_sea(T) and (was is None or wet_share(was) < .5)


# New squares wholly on inland water that the 2D map does not draw: no live square says it was water before. Looked up one by one: the outline of
# OpenStreetMap (natural=water, ODbL) covers at least 99 % of each.
INLAND = {(1030, 1916): "Sông Hậu", (1158, 1833): "Sông Nhà Bè", (1302, 1739): "Hồ Đa Mi", (1406, 1149): "the lagoon at Núi Thành", (1486, 1374): "Đầm Thị Nại"}


def deep_sea(x, y, T, was, land):
    return (x, y) not in INLAND and new_sea(T, was) and not SH.off_dry_land({(x, y)}, land)


def why(wet, dry_map, ring, deep):
    if deep:
        return FAULT
    if wet:
        if not dry_map:
            return "water, as on the 2D map"
        return ("sea by the side of the coast within 200 m of the 2D map's shore" if ring
                else "water OpenStreetMap maps (lake, river, estuary, pond) that the 2D map draws as land")
    return "land, as on the 2D map" if dry_map else "ground built where the 2D map has sea (coast drawn otherwise, reclaimed, or not in the extract)"


def square(x, y, live, new, land):
    T, was = json.loads(gzip.decompress(new)), live and json.loads(gzip.decompress(live))
    a, b, c = None if was is None else wet_share(was), wet_share(T), on_land(x, y, land)
    deep = deep_sea(x, y, T, was, land)
    flipped = a is not None and (a >= .5) != (b >= .5)
    differs = (b >= .5) == (c >= .5)
    lost = c >= .05 and 1 - b < c / 2  # (an islet, a shore: more than half of the land the 2D map has here is water now)
    return dict(x=x, y=y, live=a, new=b, map_land=c, posts=len(T.get("posts") or ()) + len(T.get("posts_ms") or ()),
                flipped=flipped, lost=lost, listed=flipped or differs or deep or lost, why=why(b >= .5, c >= .5, new_sea(T, was), deep))


def png(path, rgb):
    h, w, _ = rgb.shape
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))  # noqa: E731
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                     + chunk(b"IDAT", zlib.compress(b"".join(b"\0" + r.tobytes() for r in rgb), 6)) + chunk(b"IEND", b""))


def country(rows):
    """Live left, new right: tan land, blue water (by its share), white no square."""
    x0, y0 = min(r["x"] for r in rows), min(r["y"] for r in rows)
    w, h = max(r["x"] for r in rows) - x0 + 1, max(r["y"] for r in rows) - y0 + 1
    out = []
    for k in ("live", "new"):
        img = np.full((h, w, 3), 255, np.uint8)
        for r in rows:
            if r[k] is not None:
                img[r["y"] - y0, r["x"] - x0] = np.array([200, 170, 110]) * (1 - r[k]) + np.array([20, 70, 220]) * r[k]
        out.append(img)
    both = np.concatenate([out[0], np.zeros((h, 4, 3), np.uint8), out[1]], 1)
    return np.repeat(np.repeat(both, 2, 0), 2, 1)


def picture(T, n=240):
    v = (np.arange(n) + .5) / n * 2 * H - H
    q = np.stack([a.ravel() for a in np.meshgrid(v, -v)], 1)  # (row 0 is north)
    img = np.tile(np.array([200, 170, 110], np.uint8), (n * n, 1))
    img[covered(T.get("water"), q) & ~covered(T.get("land"), q)] = (20, 70, 220)
    for rows, on in (("buildings", "posts"), ("buildings_ms", "posts_ms")):
        posts = set(T.get(on) or ())
        for i, r in enumerate(T.get(rows) or ()):
            ring = np.array(r[2:], float).reshape(-1, 2)
            at = np.flatnonzero((q >= ring.min(0)).all(1) & (q <= ring.max(0)).all(1))
            if len(at):
                img[at[inside(ring, q[at])]] = (210, 30, 30) if i in posts else (90, 90, 90)
    return img.reshape(n, n, 3)


def read(path):
    if path.suffix == ".pkl":
        return {k: v[0] for k, v in pickle.load(open(path, "rb")).items() if v[0]}
    from pmtiles.reader import MmapSource, all_tiles
    return {(x, y): b for (_, x, y), b in all_tiles(MmapSource(open(path, "rb")))}


def main(argv):
    from . import game_streets as S
    out = Path(argv[0])
    out.mkdir(parents=True, exist_ok=True)
    live = read(S.OUT_DIR / json.loads(S.MANIFEST.read_text())["archive"]["file"])
    new = {}
    for f in argv[1:]:
        new |= read(Path(f))
    land = Water().land
    rows = []
    for n, (k, b) in enumerate(sorted(new.items()), 1):
        rows.append(square(*k, live.get(k), b, land))
        if n % 5000 == 0:
            print(f"    {n:,} of {len(new):,} squares", flush=True)
    ll = lambda r: tuple(round(float(v), 4) for v in to_lonlat((r["x"] + .5) * SIDE, (r["y"] + .5) * SIDE))  # noqa: E731
    f2 = lambda v: "" if v is None else f"{v:.2f}"  # noqa: E731
    line = lambda r: "\t".join([str(r["x"]), str(r["y"]), *map(str, ll(r)), f2(r["live"]), f2(r["new"]), f2(r["map_land"]), str(r["posts"]), r["why"], "land lost" if r["lost"] else ""])  # noqa: E731
    head = "x\ty\tlon\tlat\twet_live\twet_new\tland_2d_map\tposts\twhy\tland_lost"
    (out / "sea.tsv").write_text("\n".join([head] + [line(r) for r in rows if r["listed"]]) + "\n")
    top = sorted(rows, key=lambda r: -r["posts"])[:20]
    (out / "posts.tsv").write_text("\n".join([head] + [line(r) for r in top]) + "\n")
    png(out / "sea.png", country(rows))
    tiles = [picture(json.loads(gzip.decompress(new[r["x"], r["y"]]))) for r in top]
    tiles += [np.full((240, 240, 3), 255, np.uint8)] * (20 - len(tiles))
    for t in tiles:
        t[:, -3:], t[-3:] = 0, 0
    png(out / "posts.png", np.concatenate([np.concatenate(tiles[i:i + 5], 1) for i in range(0, 20, 5)]))
    print(f"{len(new):,} new squares; live squares without one: {len(set(live) - set(new)):,}")
    print("flipped against live:", sum(r["flipped"] for r in rows))
    for reason, n in Counter(r["why"] for r in rows if r["flipped"]).most_common():
        print(f"    {n:,} {reason}")
    print("listed (flipped, or unlike the 2D map):", sum(r["listed"] for r in rows))
    for reason, n in Counter(r["why"] for r in rows if r["listed"]).most_common():
        print(f"    {n:,} {reason}")
    for name, (a, b, c, d) in ISLANDS.items():
        here = [r for r in rows if a <= ll(r)[0] <= c and b <= ll(r)[1] <= d]
        isle, sea = [r for r in here if r["map_land"] >= .5], [r for r in here if r["map_land"] < .5]
        print(f"{name}: {len(here)} squares; land on the 2D map {len(isle)} (water now: {sum(r['new'] >= .5 for r in isle)}), "
              f"sea on the 2D map {len(sea)} (dry now: {sum(r['new'] < .5 for r in sea)}); flipped {sum(r['flipped'] for r in here)}, "
              f"posts {sum(r['posts'] for r in here):,}; most of the 2D map's land under water: {sum(r['lost'] for r in here)}")
    print("squares with most of the 2D map's land under water:", sum(r["lost"] for r in rows))
    faults = sum(r["why"] == FAULT for r in rows)
    print(f"faults: {faults}")
    return 1 if faults else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
