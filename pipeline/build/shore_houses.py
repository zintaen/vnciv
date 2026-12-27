"""Houses over mapped water stand there, whole, on posts. None is cut to the shore, and a mapped one (OpenStreetMap, or made by
hand in osm_fixes) is never left out for water. Left out, and listed: an outline that one machine source alone has, lying wholly in
water, where Google's 2.5D raster of 2023 was read and shows no building. Where no file of the raster is here, that is no data,
not "no building": the house stays, and is listed."""
from __future__ import annotations

from functools import cache

import numpy as np

from .game_city import clip_line, sea_and_isles
from .game_heights import DIR, OFF

STANDS, LONE = 1, 2
LEAST = 2  # m²: less of a house over the water is its outline's own noise
SAME = .3  # of an outline another source's outline covers: that source has the house too
KEPT, LEFT = "kept: no raster here", "left out: one source, wholly in water, the raster shows nothing"


def seen_at(lon, lat):
    """Does the raster show a building at each of these places? (False too where no file of it is fetched)"""
    return raster(lon, lat)[0]


def raster(lon, lat, block=2048):
    """→ (the raster shows a building at each of these places, a file of it is here that holds the place)."""
    import rasterio
    from rasterio.warp import transform
    from rasterio.windows import Window
    out, read, at = np.zeros(len(lon), bool), np.zeros(len(lon), bool), {}
    for f in sorted((DIR / "area").glob("*.tif")) if len(lon) else ():
        with rasterio.open(f) as t:
            if t.crs not in at:
                x, y = transform("EPSG:4326", t.crs, lon.tolist(), lat.tolist())
                at[t.crs] = np.asarray(x) + OFF[0], np.asarray(y) + OFF[1]
            X, Y = at[t.crs]
            c, r = np.floor((X - t.transform.c) / t.transform.a).astype(int), np.floor((Y - t.transform.f) / t.transform.e).astype(int)
            k = np.flatnonzero((c >= 0) & (c < t.width) & (r >= 0) & (r < t.height))
            read[k] = True
            key = r[k] // block * 100000 + c[k] // block
            for b in np.unique(key):
                q = k[key == b]
                w = Window(c[q[0]] // block * block, r[q[0]] // block * block, block, block)
                v = t.read(1, window=w)
                out[q] |= v[r[q] - w.row_off, c[q] - w.col_off] > 0
    return out, read


def _runs(L, X, Y, f):
    a, b = int(L.off[f]), int(L.off[f + 1])
    return np.stack([X[a:b], Y[a:b]], 1)


POSTS = {1220604739}  # historic=yes, unnamed, 11 m² in open water: a house on posts until shown otherwise (docs/agents/BACKLOG.md)


def monument(tags):
    """A historic outline: with no dry ground at all it is a tower or a shrine on an islet the map has no land for, on the ground."""
    return "historic" in tags and tags.get("@") not in POSTS


def river_rings(P, width):
    """A river line (k, 2 metres) of this width → rings that cover it, as wide as the checks take it (core/space.js: at most
    400 m): a four-sided one a segment, an eight-sided one a vertex."""
    h = min(width, 400) / 2
    if h <= 0:
        return []
    a = np.arange(8) * np.pi / 4
    out = [p + h * np.stack([np.cos(a), np.sin(a)], 1) for p in P]
    for p, q in zip(P, P[1:]):
        d = q - p
        L = np.hypot(*d)
        if L:
            s = np.array([-d[1], d[0]]) * h / L
            out.append(np.stack([p + s, q + s, q - s, p - s]))
    return out


def over_water(rings, water, land, x0, y0, n, rivers=()):
    """rings, water, land, rivers (river_rings): [(k, 2) metres …] near the square of n metres from (x0, y0) → (ring's number,
    x, y) of each square metre of a ring over water or a river, and the numbers of the rings with a square metre off the mapped
    water (a river line's width puts a house on posts; it never makes it one that stands wholly in water)."""
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    tf, one = from_origin(x0, y0 + n, 1, 1), lambda R, v: ({"type": "Polygon", "coordinates": [[*map(tuple, R.tolist()), tuple(R[0].tolist())]]}, v)
    paint = lambda rows: rasterize([one(R, 1) for R in rows], out_shape=(n, n), transform=tf, dtype="uint8") if len(rows) else np.zeros((n, n), np.uint8)
    wet, river = paint(water), paint(rivers)
    isle = paint(land) > 0
    wet[isle] = river[isle] = 0
    if not (wet.any() or river.any()):
        return np.zeros((0, 3)), set()
    lab = rasterize([one(R, i + 1) for i, R in enumerate(rings)], out_shape=(n, n), transform=tf, dtype="int32")
    r, c = np.nonzero((lab > 0) & ((wet > 0) | (river > 0)))
    return np.stack([lab[r, c] - 1, x0 + c + .5, y0 + n - r - .5], 1), set((np.unique(lab[(lab > 0) & (wet == 0)]) - 1).tolist())


def thin(R, lo, hi):
    """A ring without the vertices that change nothing of what it covers inside the box lo..hi: those that lie, with both their
    neighbours, beyond one same side of it. (A lake or a long river has tens of thousands, and each square asks for its own.)"""
    for axis, at, way in ((0, lo[0], -1), (1, lo[1], -1), (0, hi[0], 1), (1, hi[1], 1)):
        out = way * (R[:, axis] - at) > 0
        R = R[~(out & np.roll(out, 1) & np.roll(out, -1))]
    return R


def _others(sets, m):
    """[(Lines, x, y)] → a function (ring in metres, y up) → the largest share of it that one outline of these sets covers."""
    from .ext_z_on_land import inside
    got = []
    for L, X, Y in sets:
        if len(L.off) > 1:
            X, Y, a = X * m, -Y * m, L.off[:-1]
            box = [f.reduceat(v, a) for f, v in ((np.minimum, X), (np.minimum, Y), (np.maximum, X), (np.maximum, Y))]
            o = np.argsort(box[0])  # by the west edge: a ring asks its own strip of them, not all the millions there are
            got.append((L.off, X, Y, o, *(v[o] for v in box), (box[2] - box[0]).max() + 1))

    def most(R):
        (x0, y0), (x1, y1), best = R.min(0), R.max(0), 0.0
        u, v = np.meshgrid(np.arange(x0 + .5, x1, 1.0), np.arange(y0 + .5, y1, 1.0))
        P = np.stack([u.ravel(), v.ravel()], 1)
        P = P[inside(R, P)]
        for off, X, Y, o, a, b, c, d, wide in got if len(P) else ():
            i, j = np.searchsorted(a, x0 - wide), np.searchsorted(a, x1, "right")
            for f in o[i:j][(c[i:j] >= x0) & (b[i:j] <= y1) & (d[i:j] >= y0)].tolist():
                best = max(best, float(inside(np.stack([X[off[f]:off[f + 1]], Y[off[f]:off[f + 1]]], 1), P).mean()))
        return best
    return most


def mark(G, names, m, lonlat, seen=raster, size=800, pad=40):
    """→ ({name: int8 per ring (0 on land, STANDS on posts, LONE left out)}, [(name, lon, lat, KEPT | LEFT)]). names: the
    footprint sets of G, "bld" the mapped one; a machine's ring has a second source in any other of them. m: metres a map unit.
    seen: (lon, lat) → (built, read), as raster()."""
    big = {}  # square → the water's and the islands' rings that touch it
    for name in ("water", "land", "rivers"):
        if G.get(name) is None:
            continue
        L, X, Y = G[name], G[name + "_x"] * m, -G[name + "_y"] * m  # (y up, as a picture's window wants it)
        for f in range(len(L.off) - 1):
            R = _runs(L, X, Y, f)
            reach = pad + (min(L.attr[f], 400) / 2 if name == "rivers" else 0)
            (a, b), (c, d) = np.floor((R.min(0) - reach) / size).astype(int), np.floor((R.max(0) + reach) / size).astype(int)
            for i in range(a, c + 1):
                for j in range(b, d + 1):
                    big.setdefault((i, j), {}).setdefault(name, []).append(f)
    K, by_coast = size / 2 + pad, {}  # the sea: what lies right of the coast's lines in a square (as game_streets.py draws it)
    if G.get("coast") is not None:
        L, X, Y = G["coast"], G["coast_x"] * m, -G["coast_y"] * m
        for f in range(len(L.off) - 1):
            R = _runs(L, X, Y, f)
            for i, j in {(i + a, j + b) for i, j in np.unique(np.floor(R / size).astype(int), axis=0).tolist() for a in (-1, 0, 1) for b in (-1, 0, 1)}:
                P = clip_line(list(map(tuple, (R - [(i + .5) * size, (j + .5) * size]).tolist())), K)
                if P:
                    by_coast.setdefault((i, j), []).extend(P)
        for k in [*by_coast, *((i, -j - 1) for i, j in G.get("sea_in") or ())]:
            big.setdefault(k, {})
    near = cache(lambda n, f: np.stack([G[n + "_x"][G[n].off[f]:G[n].off[f + 1]], -G[n + "_y"][G[n].off[f]:G[n].off[f + 1]]], 1) * m)

    @cache
    def river(f):  # its rings once, with their boxes: a square takes those that reach into it
        q = river_rings(near("rivers", f), G["rivers"].attr[f])
        return q, np.array([r.min(0) for r in q]).reshape(-1, 2), np.array([r.max(0) for r in q]).reshape(-1, 2)
    out, pts, wholly = {}, [], {n: [] for n in names}  # (wholly: rings with no dry ground)
    for h, name in enumerate(names):
        L, X, Y = G[name], G[name + "_x"] * m, -G[name + "_y"] * m
        out[name] = np.zeros(len(L.off) - 1, np.int8)
        by = {}
        if len(L.off) > 1:
            for f, k in enumerate(map(tuple, np.floor(np.stack([X[L.off[:-1]], Y[L.off[:-1]]], 1) / size).astype(int).tolist())):
                if k in big:
                    by.setdefault(k, []).append(f)
        for (i, j), fs in by.items():
            lo, hi = np.array([i, j]) * size - pad, np.array([i + 1, j + 1]) * size + pad  # the square's window
            W = {n: [R for f in big[i, j].get(n, ()) if len(R := thin(near(n, f), lo - 1, hi + 1)) > 2] for n in ("water", "land")}
            if (i, j) in by_coast:
                for n, rows in zip(("water", "land"), sea_and_isles(by_coast[i, j], K)):
                    W[n] += [np.array(r, float).reshape(-1, 2) + [(i + .5) * size, (j + .5) * size] for r in rows]
            elif (i, -j - 1) in (G.get("sea_in") or ()):
                W["water"].append((np.array([(-K, -K), (K, -K), (K, K), (-K, K)]) + [(i + .5) * size, (j + .5) * size]))
            wide = [q[k] for q, a, b in map(river, big[i, j].get("rivers", ())) for k in np.flatnonzero(((a <= hi + 1) & (b >= lo - 1)).all(1))]
            if not (W["water"] or wide):
                continue
            rings = [_runs(L, X, Y, f) for f in fs]
            q, dry = over_water(rings, W["water"], W["land"], i * size - pad, j * size - pad, size + 2 * pad, wide)
            if len(q):
                pts.append(np.column_stack([np.full(len(q), h), np.array(fs)[q[:, 0].astype(int)], q[:, 1:]]))
                # (only a ring whole in the square's window can be said to lie wholly in water)
                wholly[name] += [fs[v] for v in np.unique(q[:, 0]).astype(int).tolist() if v not in dry and (rings[v] >= lo).all() and (rings[v] <= hi).all()]
    listed = []
    if not pts:
        return out, listed
    P = np.concatenate(pts)
    built, read = seen(*lonlat(P[:, 2] / m, -P[:, 3] / m))
    for h, name in enumerate(names):
        k = P[:, 0] == h
        L, X, Y = G[name], G[name + "_x"] * m, -G[name + "_y"] * m
        n, b, r = (np.bincount(P[k, 1].astype(int), weights=w, minlength=len(out[name])) for w in (None, built[k], read[k]))
        out[name][n >= LEAST] = STANDS
        if name == "bld":  # (a monument on an islet the map has no land for: the Turtle Tower stands on the ground, not on posts)
            out[name][[f for f in wholly[name] if monument(L.attr[f] or {})]] = 0
            continue
        second = _others([(G[o], G[o + "_x"], G[o + "_y"]) for o in names if o != name], m)
        for f in wholly[name]:
            if n[f] < LEAST or b[f] * 2 >= n[f] or second(_runs(L, X, Y, f)) >= SAME:
                continue
            why = LEFT if r[f] == n[f] else KEPT
            out[name][f] = LONE if why == LEFT else STANDS
            ll = [v[L.off[f]:L.off[f + 1]] for v in (L.lon, L.lat)]
            listed.append((name, *(round(float(v.min() + v.max()) / 2, 6) for v in ll), why))
    return out, listed


def missing_isles(lon, lat, rings, to_map, to_lonlat, near=2.5):
    """The 2D map's islands (rings in map units, y down) that OpenStreetMap's coast (lon, lat) has nothing of within near map units (the
    reefs of Hoàng Sa and Trường Sa are not in the extract) → [[(lon, lat), …]], closed, the land on their left as in OpenStreetMap."""
    at = {tuple(c) for c in np.unique(np.floor(np.stack(to_map(lon, lat), 1) / near).astype(int), axis=0).tolist()} if len(lon) else set()
    out = []
    for r in rings:
        r = np.asarray(r, float)
        if any((a + u, b + v) in at for a, b in np.unique(np.floor(r / near).astype(int), axis=0).tolist() for u in (-1, 0, 1) for v in (-1, 0, 1)):
            continue
        r = r[:-1] if (r[0] == r[-1]).all() else r
        if (r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]).sum() > 0:  # (y down: that is clockwise on the ground)
            r = r[::-1]
        q = list(zip(*(v.tolist() for v in to_lonlat(r[:, 0], r[:, 1]))))
        out.append([*q, q[0]])
    return out


def off_dry_land(squares, land, deep=1.0):
    """Of the squares (x, y) judged to lie on the sea's side of the coast, those whose middle does not stand over `deep` map units
    inside the 2D map's land: an islet added to the coast (missing_isles) has on its sea side all that is nearer to it than to any
    coast, villages far inland among it. land: [(ring in map units, lower corner, upper corner, …)]"""
    from .ext_z_on_land import inside
    out = set()
    for x, y in squares:
        p = np.array([(x + .5) * SIDE, (y + .5) * SIDE], float)
        for r, lo, hi, *_ in land:
            if (lo <= p).all() and (p <= hi).all() and inside(r, p[None])[0]:
                d = np.roll(r, -1, axis=0) - r
                t = np.clip(((p - r) * d).sum(1) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
                if np.hypot(*(r + d * t[:, None] - p).T).min() > deep:
                    break
        else:
            out.add((x, y))
    return out


SEA_STEP, TOL, SIDE, M = 20, 40, 4, 200  # m between points; m from the coast; map units a square; m a map unit


def dry_in_sea(T, tx, ty, land):
    """How much of the ground a square draws is sea on the 2D map: a second reading of the shore, within TOL m of it both may be right.
    → m² of square T's own dry ground that lies in the sea. land: [(ring in map units, lower corner, upper corner)]"""
    from .ext_z_on_land import inside
    v = (np.arange(-SIDE * M / 2, SIDE * M / 2, SEA_STEP) + SEA_STEP / 2)
    x, y = (a.ravel() for a in np.meshgrid(v, v))
    P = np.stack([(tx + .5) * SIDE + x / M, (ty + .5) * SIDE - y / M], 1)
    sea = np.ones(len(P), bool)
    for u, w in ((0, 0), (TOL, 0), (-TOL, 0), (0, TOL), (0, -TOL)):
        Q = P + np.array([u, w]) / M
        lo, hi = Q.min(0), Q.max(0)
        for r, a, b in land:
            if (a <= hi).all() and (b >= lo).all():
                sea &= ~inside(r, Q)
        if not sea.any():
            return 0
    p = np.stack([x, y], 1)
    wet = np.zeros(len(p), bool)
    for k, on in (("water", True), ("land", False)):
        for r in T.get(k) or ():
            wet[inside(np.array(r, float).reshape(-1, 2), p)] = on
    return int((sea & ~wet).sum()) * SEA_STEP * SEA_STEP
