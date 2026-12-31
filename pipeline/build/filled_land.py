"""filled_land.py: land filled in from the sea after the height models were flown → web/data/game/filled.json (python -m pipeline.build.filled_land).

The country's land classes (2021) and OpenStreetMap know it as land, its height in the near tiles (z9) is still the old sea bed (ETOPO1, -2 to -4 m: GLO-90 has nothing there, FABDEM has 0), so that the ground of a whole port
lay under the sea and its roads on the water: Đình Vũ (Hải Phòng), Rạch Giá. A cell of 100 m is such land where all its corners lie UNDER or more below the sea and its class is dry land, a pond or a salt pan; a cell of
water, wetland or mangrove only where at least ROAD m of ordinary road (no bridge, no tunnel) run in it.
Of what hangs together only what bears SOME m of such roads is raised: a road proves the land (22 km2 off Cần Giờ have none and stay as they are). Its corners rise to the height of the dry land near them, LOW to TOP; a corner at a cell of sea goes to LOW: a quay, and the road along it stays dry.
A pit deeper than PIT is no sea bed and stays (the coal mines of Quảng Ninh). No field, pond, forest or water stands on it (`cls`: the classes of 2021 are the old shore's): industry where OpenStreetMap has an industrial area or a port or the class said so, else built-up ground, drawn as earth, rubble and thin grass
(the class for bare land grows crops). The heights are inferred, not measured. The game (country.js filled) lifts the ground and, by as much, the told heights of the roads there."""
import collections
import gzip
import json
import sqlite3

import numpy as np

from .game_country import G, MANIFEST, OUT_DIR, decode_tile, side
from .game_streets import INTERIM, M, ROW_CLS
from .h3grid import to_map

UNDER, ROAD, SOME, LOW, TOP, PIT, NEAR = 3, 60, 100, 8, 22, -60, 15  # dm, m, m, dm, dm, dm, cells
WET, NOT = (1, 11, 12), (0, 14)
BUILT, INDUSTRY = 7, 8


def roads_on(cells):
    """m of ordinary road in each of the cells {(i, j) of 100 m}."""
    db, out, u = sqlite3.connect(f"file:{INTERIM.parent / 'osm.sqlite'}?mode=ro", uri=True), collections.Counter(), side(9) / G
    big = {(i // G, j // G) for i, j in cells}
    for hw, br, tn, g in db.execute("SELECT json_extract(tags,'$.highway'), json_extract(tags,'$.bridge'), json_extract(tags,'$.tunnel'), geom FROM feat WHERE fam='road' AND kind='l'"):
        if hw not in ROW_CLS or br not in (None, "no") or tn not in (None, "no"):
            continue
        v = np.frombuffer(g, np.int32)
        k = 1 + int(v[0])
        for n in v[1:k].tolist():
            r = v[k:k + 2 * n].reshape(-1, 2) / 1e7
            k += 2 * n
            p = np.stack(to_map(r[:, 0], r[:, 1]), 1) / u
            if n < 2 or (int(p[0, 0]) // G, int(p[0, 1]) // G) not in big and (int(p[-1, 0]) // G, int(p[-1, 1]) // G) not in big:
                continue
            e = p[1:] - p[:-1]
            q = np.maximum(1, np.ceil(np.hypot(*e.T) * u * M / 5)).astype(int)
            j = np.repeat(np.arange(n - 1), q)
            at = np.floor(p[j] + e[j] * ((np.concatenate([np.arange(a) for a in q]) + 0.5) / q[j])[:, None]).astype(int)
            for c, w in zip(map(tuple, at.tolist()), (np.hypot(*e.T) * u * M / q)[j].tolist()):
                if c in cells:
                    out[c] += w
    return out


def works(cells):
    """The cells {(i, j)} whose middle lies in an industrial area or a port of OpenStreetMap."""
    from shapely import STRtree, points
    from shapely.geometry import Polygon
    db, u, P = sqlite3.connect(f"file:{INTERIM.parent / 'osm.sqlite'}?mode=ro", uri=True), side(9) / G, []
    for (g,) in db.execute("SELECT geom FROM feat WHERE fam IN ('landuse', 'man_made', 'amenity') AND kind='a' AND (json_extract(tags,'$.landuse') IN ('industrial', 'port') OR json_extract(tags,'$.industrial')='port')"):
        v = np.frombuffer(g, np.int32)
        r = v[1 + int(v[0]):][:2 * int(v[1])].reshape(-1, 2) / 1e7  # (its outline; a hole in it is no matter here)
        if len(r) > 3:
            P.append(Polygon(np.stack(to_map(r[:, 0], r[:, 1]), 1) / u).buffer(0))
    cells = sorted(cells)
    at = STRtree(P).query(points(np.array(cells) + 0.5), predicate="within")[0]
    return {cells[k] for k in at.tolist()}


def lifted(H, C, road):
    """H {corner: dm}, C {cell: class} round and in the low cells, road {cell: m} → ({corner: dm after}, cells lifted)."""
    corners = lambda i, j: ((i, j), (i + 1, j), (i, j + 1), (i + 1, j + 1))
    low = {c for c, k in C.items() if k not in NOT and all(H.get(q, 0) <= -UNDER for q in corners(*c)) and (k not in WET or road.get(c, 0) >= ROAD)}
    left = set(low)
    while left:
        part, todo = set(), [left.pop()]
        while todo:
            i, j = c = todo.pop()
            part.add(c)
            near = {(i + a, j + b) for a in (-1, 0, 1) for b in (-1, 0, 1)} & left
            left -= near
            todo += near
        if min(H[q] for c in part for q in corners(*c)) < PIT or sum(road.get(c, 0) for c in part) < SOME:
            low -= part
    out = {}
    for q in {q for c in low for q in corners(*c)}:
        i, j = q
        if any(C.get((i - a, j - b)) == 0 for a in (0, 1) for b in (0, 1)):
            out[q] = LOW  # (at 0 the roads along the shore ran down to the water: 750 m of them)
            continue
        w = s = 0
        for b in range(-NEAR, NEAR + 1):
            for a in range(-NEAR, NEAR + 1):
                h = H.get((i + a, j + b), 0)
                if 0 < h <= 60 and (a or b):
                    d = 1 / (a * a + b * b)
                    w, s = w + d, s + d * h
        out[q] = int(round(min(TOP, max(LOW, s / w)))) if w else TOP
    return out, low


def main():
    from pmtiles.reader import MmapSource, all_tiles
    T = {(x, y): decode_tile(gzip.decompress(b)) for (z, x, y), b in all_tiles(MmapSource(open(OUT_DIR / json.loads(MANIFEST.read_text())["archive"]["file"], "rb"))) if z == 9}
    is_low = lambda t: np.maximum.reduce([t["h"][:-1, :-1], t["h"][1:, :-1], t["h"][:-1, 1:], t["h"][1:, 1:]]) <= -UNDER
    some = {k for k, t in T.items() if (is_low(t) & ~np.isin(t["cls"], NOT)).any()}
    round_ = {(x + a, y + b) for x, y in some for a in (-1, 0, 1) for b in (-1, 0, 1)} & set(T)
    H, C, ask = {}, {}, set()
    for x, y in round_:
        t = T[x, y]
        H.update({(x * G + i, y * G + j): int(t["h"][j, i]) for j in range(G + 1) for i in range(G + 1)})
        C.update({(x * G + i, y * G + j): int(t["cls"][j, i]) for j in range(G) for i in range(G)})
        if (x, y) in some:
            ask |= {(x * G + int(i), y * G + int(j)) for j, i in np.argwhere(is_low(t) & ~np.isin(t["cls"], NOT))}
    out, low = lifted(H, C, roads_on(ask))
    tiles = collections.defaultdict(list)
    for (i, j), v in sorted(out.items(), key=lambda q: q[0][::-1]):
        for x in {i // G, (i - 1) // G}:  # (a corner on a tile's edge is in both, the same in both)
            for y in {j // G, (j - 1) // G}:
                if (x, y) in T:
                    r, k = tiles[f"{x}/{y}"], (j - y * G) * (G + 1) + i - x * G
                    if r and r[-3] + r[-2] == k and r[-1] == v:
                        r[-2] += 1
                    else:
                        r += [k, 1, v]
    yard, cls = works(low), collections.defaultdict(list)  # {tile: [first cell, how many, class, ...]}
    for i, j in sorted(low, key=lambda c: c[::-1]):
        r, k, v = cls[f"{i // G}/{j // G}"], j % G * G + i % G, INDUSTRY if (i, j) in yard or C[i, j] == INDUSTRY else BUILT
        if r and r[-3] + r[-2] == k and r[-1] == v:
            r[-2] += 1
        else:
            r += [k, 1, v]
    MANIFEST.with_name("filled.json").write_text(json.dumps(dict(rule=" ".join(__doc__.split()), sources=["h3_osm_vietnam", "game_cop_dem_90", "etopo", "worldcover"], base=json.loads(MANIFEST.read_text())["archive"]["file"], tiles=dict(sorted(tiles.items())), cls=dict(sorted(cls.items()))), ensure_ascii=False, separators=(",", ":")) + "\n")
    print(len(low), f"cells of 100 m lifted, {len(yard)} in OpenStreetMap's industrial areas,", len(out), "corners in", len(tiles), "tiles; heights before (dm)", np.percentile([H[q] for q in out], [0, 5, 50, 95, 100]).tolist(), "after", dict(sorted(collections.Counter(out.values()).items())))
    return H, C, out, low


if __name__ == "__main__":
    main()
