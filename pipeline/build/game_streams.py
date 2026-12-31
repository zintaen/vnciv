"""The small waterways of the street tiles: every river and canal line without a width, every stream, ditch and drain of
OpenStreetMap that lies outside the mapped water areas, with a width and where that width comes from.

The street archive holds rivers and canals alone, and those without a width are not drawn; streams, ditches and drains are
not in it. Hardly any line says how wide it is (some 1 %), so the width is taken, in this order:

1. "tag": the line's own width;
2. "bridge": the bridges over it. Where the water under a bridge is mapped as an area too (some 7,800 places) it is
   SHARE of the bridge's length, half of them within 0.4 to 0.8. The middle of the line's own bridges × SHARE;
3. "class": no bridge. The lower quarter of the bridged lines of its class and region (who has no bridge is smaller than
   who has one), and CULVERT m at most where a road crosses it on a culvert, which is what a crossing without a bridge is.

Flowing: a line marked intermittent is dry; a river, canal or stream that is not is water, as its tag says; a ditch or a
drain says nothing about water and stays unknown. What runs in a tunnel or a culvert is left out: it is under the ground.
No heights are in here (FABDEM's licence is another than OpenStreetMap's): the game takes the bed from its own ground.

    uv run --group h3 python -m pipeline.build.game_streams [W,S,E,N]
"""
from __future__ import annotations

import gzip
import hashlib
import json
import math
import re
import sys
from collections import Counter, defaultdict

import numpy as np
import shapely
from shapely.strtree import STRtree

from .game_city import PBF
from .game_streets import H, M, MANIFEST, OUT_DIR, PAD_M, SIDE, TILES_ORIGIN, write_tiles

CLASSES = ("river", "canal", "stream", "ditch", "drain")
SOURCES = ("tag", "bridge", "class")
SHARE = 0.6
CULVERT = 4.0  # m
LEAST, MOST = 1.0, 60.0  # m: what a line without an area may be (over some 60 m the mappers draw the area)
OSM = "© OpenStreetMap contributors, ODbL 1.0"


def region(lon, lat):
    return "mekong" if lat < 10.9 else "south" if lat < 12 and lon > 106 else "centre" if lat < 16.2 and 107.3 < lon < 108.5 else "coast" if lat < 18.5 else "north"


def number(v):
    m = re.search(r"\d+(?:[.,]\d+)?", v or "")
    return float(m[0].replace(",", ".")) if m else 0.0


def metres(ll):
    """lon, lat → metres of the atlas's map (x east, y south), as the tiles use them."""
    from .h3grid import to_map
    a = np.asarray(ll, float)
    return np.stack(to_map(a[:, 0], a[:, 1]), 1) * M


def read():
    import osmium
    F = osmium.filter.KeyFilter
    lines, roads, areas = [], [], []
    for o in osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(F("waterway", "highway")):
        t, ll = o.tags, [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) < 2:
            continue
        if t.get("waterway") in CLASSES:
            lines.append((CLASSES.index(t["waterway"]), number(t.get("width")), t.get("tunnel", "no") != "no", t.get("intermittent") == "yes" or t.get("seasonal", "no") != "no", region(*ll[len(ll) // 2]), metres(ll)))
        elif t.get("highway") and t.get("area") != "yes" and t.get("tunnel", "no") == "no":
            roads.append((t.get("bridge", "no") != "no", metres(ll)))
    wkb = osmium.geom.WKBFactory()
    for o in osmium.FileProcessor(str(PBF)).with_areas(F("natural", "waterway")).with_filter(F("natural", "waterway")):
        if o.is_area() and (o.tags.get("natural") == "water" or o.tags.get("waterway") == "riverbank"):
            try:
                areas.append(shapely.make_valid(shapely.transform(shapely.from_wkb(wkb.create_multipolygon(o)), metres)))
            except RuntimeError:
                continue
    return lines, roads, areas


def heading(g, d):
    a, b = g.interpolate(max(0, d - 5)), g.interpolate(min(g.length, d + 5))
    n = math.hypot(b.x - a.x, b.y - a.y) or 1
    return (b.x - a.x) / n, (b.y - a.y) / n


def widths(lines, roads, areas):
    """→ per line (width m, source), and the table of class and region: bridged lines, their lower quarter, tenth and nine tenths."""
    L, R = [shapely.linestrings(v[5]) for v in lines], [shapely.linestrings(p) for _, p in roads]
    wet, over, crossed = STRtree(areas), defaultdict(list), set()
    for i, j in zip(*(v.tolist() for v in STRtree(R).query(L, predicate="intersects"))):
        x = L[i].intersection(R[j])
        if x.geom_type != "Point":
            continue
        crossed.add(i)
        if not roads[j][0] or len(wet.query(x, predicate="intersects")):
            continue
        u, v = heading(L[i], L[i].project(x)), heading(R[j], R[j].project(x))
        s = abs(u[0] * v[1] - u[1] * v[0])
        if s > 0.6:
            over[i].append(R[j].length * s * SHARE)
    by = defaultdict(list)
    for i, v in over.items():
        by[lines[i][0], lines[i][4]].append(float(np.median(v)))
    table = {k: (len(v), *np.percentile(v, [25, 10, 90]).tolist()) for k, v in by.items()}
    out = []
    for i, (c, tag, _, _, reg, _) in enumerate(lines):
        w, s = (tag, 0) if tag else (float(np.median(over[i])), 1) if i in over else (min(table[c, reg][1], CULVERT if i in crossed else 1e9), 2)
        out.append((min(MOST, max(LEAST, w)), s))
    return out, table


def rows(lines, width, areas, box=None):
    """{(tx, ty): [[class, dm wide, 0 unknown 1 water 2 dry, source, x, y, then steps …]]} in dm from the tile's middle, x east, y north."""
    wet, tiles, S, count = STRtree(areas), defaultdict(list), SIDE * M, Counter()
    if box:
        q = metres([(box[0], box[1]), (box[2], box[3]), (box[0], box[3]), (box[2], box[1])])
        box = shapely.box(*q.min(0), *q.max(0))
    for (c, tag, under, dry, _, p), (w, s) in zip(lines, width):
        g = shapely.linestrings(p)
        if under or (c < 2 and tag) or (box and not box.intersects(g)):
            continue  # (a river or canal with a width: the street tile's own)
        for k in wet.query(g, predicate="intersects"):
            g = g.difference(areas[k])
        g = g.simplify(1.0)  # (before it is cut into tiles, so that both sides of a seam have the same line)
        for part in getattr(g, "geoms", [g]):
            if part.is_empty or part.length < 3:
                continue
            count[c, s] += part.length / 1000
            x0, y0, x1, y1 = part.bounds
            for tx in range(math.floor((x0 - PAD_M) / S), math.floor((x1 + PAD_M) / S) + 1):
                for ty in range(math.floor((y0 - PAD_M) / S), math.floor((y1 + PAD_M) / S) + 1):
                    cx, cy = (tx + 0.5) * S, (ty + 0.5) * S
                    cut = shapely.clip_by_rect(part, cx - H - PAD_M, cy - H - PAD_M, cx + H + PAD_M, cy + H + PAD_M)
                    for q in getattr(cut, "geoms", [cut]):
                        if q.is_empty or q.geom_type != "LineString":
                            continue
                        a = np.rint((shapely.get_coordinates(q) - (cx, cy)) * [10, -10]).astype(int)
                        a = np.concatenate([a[:1], np.diff(a, axis=0)])
                        a = np.concatenate([a[:1], a[1:][np.abs(a[1:]).any(1)]])
                        if len(a) > 1:
                            tiles[tx, ty].append([c, round(w * 10), 2 if dry else 1 if c < 3 else 0, s, *a.ravel().tolist()])
    return tiles, count


def build(box=None):
    lines, roads, areas = read()
    width, table = widths(lines, roads, areas)
    tiles, km = rows(lines, width, areas, box)
    out = OUT_DIR / "streams.pmtiles"
    write_tiles(out, {k: gzip.compress(json.dumps({"s": v}, separators=(",", ":")).encode(), 9, mtime=0) for k, v in tiles.items()})
    b = out.read_bytes()
    sha = hashlib.sha256(b).hexdigest()
    out = out.replace(out.with_name(f"vnciv_streams_{sha[:10]}.pmtiles"))
    man = json.loads(MANIFEST.read_text())
    man["streams"] = dict(
        file=out.name, url=f"{TILES_ORIGIN}/{out.name}", dev_url="dev/streets/" + out.name, bytes=len(b), sha256=sha, attribution=OSM,
        row="[class (classes), width dm, 0 unknown | 1 water | 2 dry, source (sources), x, y, dx, dy, …] dm from the tile's middle, x east, y north", classes=CLASSES, sources=SOURCES,
        km={CLASSES[c]: {SOURCES[s]: round(km[c, s]) for s in range(3)} for c in range(5)},
        widths={f"{CLASSES[c]} {r}": dict(bridged_lines=n, used=round(q, 1), p10=round(lo, 1), p90=round(hi, 1)) for (c, r), (n, q, lo, hi) in sorted(table.items())})
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    print(f"{out.name}: {len(tiles):,} tiles, {len(b) / 1e6:.2f} MB, {sum(km.values()):,.0f} km", json.dumps(man["streams"]["km"]))


def check():
    """A stream under a bridge 10 m long, one on a culvert, one that nothing crosses."""
    line = lambda c, y: (c, 0.0, False, False, "north", np.array([[0.0, y], [100.0, y]]))  # noqa: E731
    L = [line(2, 0.0), line(2, 50.0), line(2, 90.0)]
    R = [(True, np.array([[50.0, -5.0], [50.0, 5.0]])), (False, np.array([[60.0, 45.0], [60.0, 55.0]]))]
    w, t = widths(L, R, [])
    assert np.allclose(w, [(6.0, 1), (4.0, 2), (6.0, 2)]) and t[2, "north"][0] == 1, w
    T, km = rows(L, w, [shapely.box(40, -5, 60, 5)])
    assert T[0, 0][0] == [2, 60, 1, 1, -4000, 4000, 400, 0] and round(km[2, 1], 2) == 0.08, (T, km)


if __name__ == "__main__":
    check()
    build([float(v) for v in sys.argv[1].split(",")] if len(sys.argv) > 1 else None)
