"""A small road's line that runs through a house Google's raster of 2023 shows standing: which of the two is wrong, by the newer source.

 - the line was drawn or moved in OSM since then: the road is right, the house gives way (what the page does anyway);
 - a main road (tertiary and up): the road is right as well, a national road does not bend round an outline;
 - a house that keeps most of itself beside the way is only cut there, nothing moves;
 - a house only one source shows, unless it is large and that source is sure (OpenStreetMap, or Google at SURE and up): the
   road stays on its line and the house gives way. A road at its true place weighs more than a hut one machine saw;
 - an older small line: it goes only where the evidence shows its lane, and never more than MOST. ONE strip, 2 * HALF wide or more, free of every outline
   within LOOK of the line and no second one; houses the raster shows on both sides of it for most of its length; the way back to
   the line free as well, the junctions where they are; and the raster itself shows the new way open and the old one built over
   (OPEN, BUILT). Then the line lies in the middle of that strip and the change is recorded
   (old line, new line, source, date). Everywhere else it stays as the map has it, the house gives way and is in the list.
settle() does it to G["hw_x"], G["hw_y"] before the tiles read them and returns the list and the changes."""
import json
import math
from collections import Counter
from pathlib import Path

import numpy as np

from .core_roads import NUMRE, UNPAVED, YES, parse_int
from .core_space import ROAD_W

BIG, SURE = 60.0, 0.8  # m2 and Google's confidence: under them a house one source alone shows moves no road
HALF, MOST, RAMP, JOIN = 0.8, 6.0, 3.0, 6.0  # m: half the way kept free, the farthest step (the greatest move of 2026.12.6, 5.94 m: over it a road would wander), its run-in, runs nearer than this are one
GLIDE, TURN = 25.0, math.radians(12)  # m before and after the house a lane may already leave the old line; the most it turns in a metre
LOOK, WALLED, LINED = 8.0, 6.0, 0.7  # m each side searched for a second strip; a lane has houses within WALLED on each side for this share of it
SOURCE, SEEN = "house outlines (OpenStreetMap, Microsoft, Google) and Google Open Buildings 2.5D", "2023-06"
CELL = 16.0
EDGE = 10.0  # m: a city scene draws its roads as OSM has them, so a line is not moved this near a scene's edge (they would not meet)
OPEN, BUILT = 0.1, 0.5  # of the metres that move: at most so much under a building of the raster now, at least so much before
WAY, LEFT = 1.5, 0.4  # m either side of the line a way takes; a house with more than this share left beside it is only cut
SINCE = (2023, 7)
ONE_LANE = 3.5  # m
DOUBT = 2.0  # m: a width OpenStreetMap gives against what the houses leave
STEP, LINE = 10.0, 0.3  # m between looks at the houses beside a road; a road with houses along this share of it is a street
OUT_W, LANE = {2: 8, 3: 6, 4: 3.5}, {4: 2.8, 6: 2.0}  # m by class: out of town; the narrowest drawn (read from satellite pictures beside 127 such houses: half are 2.8 m or less, a quarter 2.3 or less; at 2.8 a car passes: 2.2 and 0.25 to either wall, rounded down, web/js/core/graph.js CAR_ROOM, WALL)


def new_nodes(pbf, cache):
    """The ids of the OSM nodes edited since the raster's picture, sorted (cached beside the other passes)."""
    if cache.exists():
        return np.load(cache)
    import osmium
    ids = [o.id for o in osmium.FileProcessor(str(pbf), osmium.osm.NODE) if (o.timestamp.year, o.timestamp.month) >= SINCE]
    np.save(cache, np.sort(np.array(ids, np.int64)))
    return np.load(cache)


def _beside(v, w):
    """The larger share of a house (v across the line, w along it) that stands clear of the way on one side."""
    def area(v, w):
        return abs(float((v * np.roll(w, -1) - np.roll(v, -1) * w).sum())) / 2

    def part(v):  # (the corners past WAY and where the walls cross it)
        v2, w2, q = np.roll(v, -1), np.roll(w, -1), []
        for a, b, c, d in zip(v, w, v2, w2):
            if a >= WAY:
                q.append((a, b))
            if (a >= WAY) != (c >= WAY):
                q.append((WAY, b + (d - b) * (WAY - a) / (c - a)))
        return area(*np.array(q, float).T) if len(q) > 2 else 0
    return max(part(v), part(-v)) / max(area(v, w), 1e-9)


def _free(P, E, half):
    """Is every point (0.5 m apart) of the line P at least `half` from the walls E [x0, y0, x1, y1, house] and in no house?"""
    if not len(E):
        return True
    Q = []
    for a, b in zip(P, P[1:]):
        n = max(1, math.ceil(math.dist(a, b) / 0.5))
        Q += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    X, Y = np.array(Q + [P[-1]], float).T[..., None]
    x0, y0, dx, dy = E[:, 0], E[:, 1], E[:, 2] - E[:, 0], E[:, 3] - E[:, 1]
    t = np.clip(((X - x0) * dx + (Y - y0) * dy) / np.maximum(dx * dx + dy * dy, 1e-9), 0, 1)
    if (np.hypot(X - x0 - t * dx, Y - y0 - t * dy) < half).any():
        return False
    cross = ((y0 > Y) != (y0 + dy > Y)) & (X < x0 + dx * (Y - y0) / np.where(dy == 0, 1, dy))
    _, at = np.unique(E[:, 4], return_inverse=True)
    return not any((cross[:, at == h].sum(1) % 2).any() for h in range(at.max() + 1))


def _lined(P, E):
    """Do houses the raster shows (E column 5) stand along both sides of the line P?"""
    E = E[E[:, 5] > 0]
    if not len(E):
        return False
    _, at = np.unique(E[:, 4], return_inverse=True)
    x0, y0, dx, dy = E[:, 0], E[:, 1], E[:, 2] - E[:, 0], E[:, 3] - E[:, 1]
    for side in (1, -1):
        got = []
        for a, b in zip(P, P[1:]):
            L = math.dist(a, b)
            if L < .01:
                continue
            for k in range(max(1, math.ceil(L / 2))):
                s = (k + .5) / max(1, math.ceil(L / 2))
                t = np.arange(HALF, WALLED + .1, .4)[:, None] * side
                X, Y = a[0] + (b[0] - a[0]) * s - (b[1] - a[1]) / L * t, a[1] + (b[1] - a[1]) * s + (b[0] - a[0]) / L * t
                cross = ((y0 > Y) != (y0 + dy > Y)) & (X < x0 + dx * (Y - y0) / np.where(dy == 0, 1, dy))
                got.append(any((cross[:, at == h].sum(1) % 2).any() for h in range(at.max() + 1)))
        if not got or sum(got) < LINED * len(got):
            return False
    return True


def _clear(X, Y, E, half):
    """The points X, Y → is each at least `half` from every wall of E and in no house?"""
    x0, y0, dx, dy = E[:, 0], E[:, 1], E[:, 2] - E[:, 0], E[:, 3] - E[:, 1]
    X, Y = X.ravel()[:, None], Y.ravel()[:, None]
    t = np.clip(((X - x0) * dx + (Y - y0) * dy) / np.maximum(dx * dx + dy * dy, 1e-9), 0, 1)
    ok = np.hypot(X - x0 - t * dx, Y - y0 - t * dy).min(1) >= half
    cross = ((y0 > Y) != (y0 + dy > Y)) & (X < x0 + dx * (Y - y0) / np.where(dy == 0, 1, dy))
    for h in np.unique(E[:, 4]):
        ok &= cross[:, E[:, 4] == h].sum(1) % 2 == 0
    return ok


def glide(P, S, fixed, a, b, d, E):
    """The line P laid along the middle of the strip that runs d beside it at a..b, as a lane is walked: it leaves the old line where
    the strip does (GLIDE at the most, a fixed point at the latest) and bends no more than the strip makes it. S: the metres along P.
    → (from, to, points a metre apart) or None: no way without a sharper bend than TURN."""
    s0, s1 = max([0.0] + [S[i] for i in fixed if S[i] <= a]), min([S[-1]] + [S[i] for i in fixed if S[i] >= b])
    lo, hi = max(s0, a - GLIDE), min(s1, b + GLIDE)
    n = max(4, round(hi - lo))
    at = np.linspace(lo, hi, n + 1)
    Q = np.stack([np.interp(at, S, [p[k] for p in P]) for k in (0, 1)], 1)
    T = np.stack([np.interp(np.clip(at + 2, 0, S[-1]), S, [p[k] for p in P]) - np.interp(np.clip(at - 2, 0, S[-1]), S, [p[k] for p in P]) for k in (0, 1)], 1)
    T /= np.maximum(np.hypot(*T.T), 1e-9)[:, None]
    N = np.stack([-T[:, 1], T[:, 0]], 1)
    D = np.arange(-round(LOOK / .2), round(LOOK / .2) + 1) * .2
    ok = _clear(Q[:, :1] + N[:, :1] * D, Q[:, 1:] + N[:, 1:] * D, E, HALF).reshape(n + 1, -1)
    thin = _clear(Q[:, :1] + N[:, :1] * D, Q[:, 1:] + N[:, 1:] * D, E, HALF / 2).reshape(n + 1, -1)
    L, U, C = np.zeros(n + 1), np.zeros(n + 1), np.full(n + 1, np.nan)
    m = int(np.argmin(abs(at - (a + b) / 2)))
    for way in (range(m, n + 1), range(m, -1, -1)):  # (the strip followed from the house outwards both ways)
        k = int(np.argmin(abs(D - d)))
        for i in way:
            g = ok[i] if ok[i].any() else thin[i]
            if not g.any():
                return None
            k = int(np.flatnonzero(g)[np.argmin(abs(np.flatnonzero(g) - k))])
            u = v = k
            while u > 0 and g[u - 1]:
                u -= 1
            while v < len(D) - 1 and g[v + 1]:
                v += 1
            L[i], U[i] = D[u], D[v]
            if u > 0 and v < len(D) - 1:
                C[i] = (D[u] + D[v]) / 2
                k = (u + v) // 2
    O = np.where(np.isnan(C), 0, C)
    hold = np.zeros(n + 1, bool)
    hold[[0, n]] = True  # (the ends, and the direction there unless it is a junction)
    if lo > s0:
        hold[1] = True
    if hi < s1:
        hold[-2] = True
    O[hold] = 0
    # the least bending line within the strip, drawn to its middle: the positions, not the offsets, so the old line's own corners go too
    A = np.zeros((n + 1, n + 1))
    for i in range(1, n):
        A[np.ix_([i - 1, i, i + 1], [i - 1, i, i + 1])] += np.outer([1, -2, 1], [1, -2, 1])
    wt = np.where(np.isnan(C), .001, .02)
    wt[hold] = 1e6
    M = np.linalg.inv(A + np.diag(wt) + np.eye(n + 1) * .3)
    aim = Q + N * O[:, None]
    X, Z, V = aim.copy(), aim.copy(), np.zeros_like(aim)
    for _ in range(300):  # (ADMM: the smooth line X, its copy Z kept in the strip)
        X = M @ (wt[:, None] * aim + .3 * (Z - V))
        W = X + V
        o = ((W - Q) * N).sum(1)
        Z = W + N * (np.where(hold, 0, np.clip(o, L, U)) - o)[:, None]
        V += X - Z
    X[0], X[-1] = Q[0], Q[-1]
    turn = np.diff(np.unwrap(np.arctan2(*np.diff(X, axis=0).T[::-1])))
    if abs(turn).max(initial=0) > TURN:
        return None
    return lo, hi, X


def _thin(X, tol=.08):
    """The numbers of the points that keep the same line (Douglas-Peucker)."""
    if len(X) < 3:
        return list(range(len(X)))
    d = X[-1] - X[0]
    e = abs((X[:, 0] - X[0, 0]) * d[1] - (X[:, 1] - X[0, 1]) * d[0]) / max(float(np.hypot(*d)), 1e-9)
    k = int(e.argmax())
    return [0, len(X) - 1] if e[k] < tol else _thin(X[:k + 1], tol)[:-1] + [k + v for v in _thin(X[k:], tol)]


def _near(E, Q, r):
    """The walls E of the houses that reach within r of the points Q (their box): a long road's every wall against every point of
    one stretch took over 16 GB and an hour."""
    Q = np.array(Q, float)
    _, h = np.unique(E[:, 4], return_inverse=True)
    by = (E[:, 0] > Q[:, 0].min() - r, E[:, 0] < Q[:, 0].max() + r, E[:, 1] > Q[:, 1].min() - r, E[:, 1] < Q[:, 1].max() + r)
    return E[np.all([np.bincount(h, v)[h] > 0 for v in by], axis=0)]


def aside(P, fixed, hits, E):
    """The line P [(x, y)] laid in its lane at the stretches `hits` [(from, to) metres along it]; fixed: the points that may not move
    → (new line, index in P of each point or None, the stretches that stay)."""
    S = [0.0]
    for a, b in zip(P, P[1:]):
        S.append(S[-1] + math.dist(a, b))
    runs = []
    for a, b in sorted(hits):
        if runs and a - runs[-1][1] < JOIN:
            runs[-1][1] = max(b, runs[-1][1])
        else:
            runs.append([a, b])

    def at(s):
        i = min(max(int(np.searchsorted(S, s, "right")) - 1, 0), len(P) - 2)
        L = S[i + 1] - S[i] or 1
        return i, tuple(P[i][k] + (P[i + 1][k] - P[i][k]) * (s - S[i]) / L for k in (0, 1))

    def normal(i):
        dx, dy = P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]
        L = math.hypot(dx, dy) or 1
        return -dy / L, dx / L
    pts, none, every = [(s, p, i) for i, (s, p) in enumerate(zip(S, P))], [], E
    for a, b in runs:
        a, b = a - 1, b + 1
        lo, hi = max(0, a - RAMP), min(S[-1], b + RAMP)
        inner = [i for i in range(len(P)) if a < S[i] < b]
        if a - lo < 1 or hi - b < 1 or any(i in fixed for i in inner) or any(s != t and lo < s < hi for s, _, t in pts if t is None):
            none.append((a + 1, b - 1))
            continue
        E = _near(every, [at(s)[1] for s in (max(0, a - GLIDE), a, b, min(S[-1], b + GLIDE))] + [p for s, p in zip(S, P) if a - GLIDE < s < b + GLIDE], 3 * LOOK)
        got, fits = None, {}
        for d in [k / 2 for k in range(-round(2 * LOOK), round(2 * LOOK) + 1)]:
            new = []
            for s, i in sorted([(a, None), (b, None)] + [(S[i], i) for i in inner]):
                if i is None:
                    j, p = at(s)
                    n = normal(j)
                else:
                    p, (n0, n1) = P[i], (normal(max(i - 1, 0)), normal(min(i, len(P) - 2)))
                    q = 1 + n0[0] * n1[0] + n0[1] * n1[1]
                    n = ((n0[0] + n1[0]) / max(q, .5), (n0[1] + n1[1]) / max(q, .5))
                new.append((s, (p[0] + n[0] * d, p[1] + n[1] * d), i))
            ends = [(s, at(s)[1], None) for s in (lo, hi) if min(abs(s - t) for t in S) > .05]
            run = sorted(new + ends + [(S[i], P[i], i) for i in range(len(P)) if lo - .05 <= S[i] <= a or b <= S[i] <= hi + .05], key=lambda v: v[0])
            if _free([p for s, p, _ in run if a <= s <= b], E, HALF):
                fits[d] = run
        D = sorted(fits)
        one = bool(D) and D[-1] - D[0] == (len(D) - 1) / 2 and -LOOK < D[0] and D[-1] < LOOK  # (one strip, closed on both sides)
        if one and abs(D[len(D) // 2]) <= MOST:
            line = glide(P, S, fixed, a, b, D[len(D) // 2], E)
            if line:
                lo, hi, X = line
                at_x = np.linspace(lo, hi, len(X))
                got = [(float(at_x[n]), tuple(X[n].tolist()), next((i for i in range(len(P)) if n in (0, len(X) - 1) and abs(S[i] - at_x[n]) < .05), None)) for n in _thin(X)]
        if got and _free([p for _, p, _ in got], E, HALF / 2) and _lined([p for s, p, _ in got if a <= s <= b], E):
            pts = sorted([v for v in pts if not lo - .05 <= v[0] <= hi + .05] + got, key=lambda v: v[0])
        else:
            none.append((a + 1, b - 1))
    return [p for _, p, _ in pts], [i for _, _, i in pts], none


def near_roads(G, X, Y, m, unseen=False):
    """The houses that stand near a road's line → [(x, y of its corners, seen by the raster)], and (points) → the numbers of those round them."""
    hw = G["hw"]
    # the cells roads run through, then the houses that touch one of those
    n = np.maximum(1, np.ceil(np.hypot(np.diff(X), np.diff(Y)) / (CELL / 2))).astype(np.int64)
    n[hw.off[1:-1] - 1] = 1
    i = np.repeat(np.arange(len(n)), n)
    k = (np.arange(len(i)) - np.repeat(np.cumsum(n) - n, n)) / n[i]
    key = lambda x, y: np.floor(x / CELL).astype(np.int64) * 1_000_003 + np.floor(y / CELL).astype(np.int64)  # noqa: E731
    road = np.unique(key(X[i] + (X[i + 1] - X[i]) * k, Y[i] + (Y[i + 1] - Y[i]) * k))
    houses, grid, who = [], {}, []
    G["near_who"] = who  # (of each house: the source and its number there)
    for name in ("bld", "ms", "gob"):
        L, hx, hy = G[name], G[name + "_x"] * m, G[name + "_y"] * m
        if len(L.off) < 2:
            continue
        a = L.off[:-1]
        x0, x1, y0, y1 = (f.reduceat(v, a) for f, v in ((np.minimum, hx), (np.maximum, hx), (np.minimum, hy), (np.maximum, hy)))
        near = np.zeros(len(a), bool)
        r = LOOK + 2
        for u in (x0 - r, (x0 + x1) / 2, x1 + r):
            for v in (y0 - r, (y0 + y1) / 2, y1 + r):
                near |= np.isin(key(u, v), road)
        seen = G[name + "_ras"] == G[name + "_ras"]
        for j in np.flatnonzero(near & (unseen | ~G[name + "_gone"])).tolist():
            for cx in range(math.floor(x0[j] / CELL), math.floor(x1[j] / CELL) + 1):
                for cy in range(math.floor(y0[j] / CELL), math.floor(y1[j] / CELL) + 1):
                    grid.setdefault((cx, cy), []).append(len(houses))
            houses.append((hx[a[j]:L.off[j + 1]], hy[a[j]:L.off[j + 1]], bool(seen[j])))
            who.append((name, j))

    def walls(P, r=LOOK + 2):
        x, y = zip(*P)
        ids = {h for cx in range(math.floor((min(x) - r) / CELL), math.floor((max(x) + r) / CELL) + 1)
               for cy in range(math.floor((min(y) - r) / CELL), math.floor((max(y) + r) / CELL) + 1) for h in grid.get((cx, cy), ())}
        return sorted(ids)
    return houses, walls


STEPS = Path(__file__).resolve().parents[2] / "data/road-steps.json"
SLIP, SPACE, EVERY = 1.5, 0.4, 2.0  # m: the farthest nudge() moves a line, what it leaves between a wall and the carriageway, its stations


def steps(prov_at):
    """data/road-steps.json: the provinces where cases kept out of the tuning show that the step brings a road nearer to its true place
    → here(x, y) for nudge(). prov_at(x, y): the provinces' abbreviations. tools/accuracy.py holds the archive to the same file."""
    ok = [p for p, v in json.loads(STEPS.read_text())["provinces"].items() if v["low"] > 0]
    return lambda x, y: np.isin(prov_at(x, y), ok)


def _twice(houses, who):
    """The houses another source has drawn as well: Microsoft's with its middle in an OpenStreetMap outline, Google's in either's (their numbers in
    `houses`). Two outlines of one house, 2 m apart, make an alley narrower than either says."""
    import shapely
    rank = np.array([("bld", "ms", "gob").index(w[0]) for w in who])
    if not len(rank) or rank.max() == rank.min():
        return set()
    P = shapely.polygons(shapely.linearrings(np.concatenate([np.stack(h[:2], 1) for h in houses]), indices=np.repeat(np.arange(len(houses)), [len(h[0]) for h in houses])))
    of, by = shapely.STRtree(P).query(shapely.centroid(P), predicate="within")
    return set(of[rank[by] < rank[of]].tolist())


def _sides(X, Y, last, houses, ids):
    """How far each station (EVERY m along the pieces of the lines X, Y; last: is this point its line's last) is from the nearest wall on its left and on
    its right, 99: none within 8 m → (how many stations lie before each point's piece, left, right). A house counts for the side its middle is on, its wall
    past the line gives a distance below 0; one that reaches over SLIP past it says nothing (a block of joined houses, or a case for settle())."""
    import shapely
    k = np.flatnonzero(~last[:-1])  # (the pieces, by their first point)
    L = np.maximum(np.hypot(X[k + 1] - X[k], Y[k + 1] - Y[k]), 1e-6)
    n = np.maximum(1, np.ceil(L / EVERY)).astype(np.int64)
    at = np.zeros(len(X), np.int64)
    at[k] = n
    at = np.concatenate([[0], np.cumsum(at)])
    left, right = np.full(at[-1], 99.0), np.full(at[-1], 99.0)
    if not ids:
        return at, left, right
    P = np.array([shapely.Polygon(np.stack(houses[i][:2], 1)) for i in sorted(ids)], object)
    tree = shapely.STRtree(shapely.linestrings(np.stack([np.stack([X[k], Y[k]], 1), np.stack([X[k + 1], Y[k + 1]], 1)], 1)))
    h, s = tree.query(P, predicate="dwithin", distance=8.0)
    C, off = shapely.get_coordinates(P), np.concatenate([[0], np.cumsum(shapely.get_num_coordinates(P))])  # (a ring ends where it began)
    mid = shapely.get_coordinates(shapely.centroid(P))
    for lot in range(0, len(h), 200_000):
        a, q = h[lot:lot + 200_000], s[lot:lot + 200_000]
        x, y = X[k[q]], Y[k[q]]
        ux, uy = (X[k[q] + 1] - x) / L[q], (Y[k[q] + 1] - y) / L[q]
        side = np.where((mid[a, 1] - y) * ux - (mid[a, 0] - x) * uy >= 0, 1.0, -1.0)
        m = off[a + 1] - off[a] - 1  # (its walls)
        r = np.repeat(np.arange(len(a)), m)
        w = off[a][r] + np.arange(len(r)) - np.repeat(np.cumsum(m) - m, m)
        t, v = [], []
        for c in (C[w], C[w + 1]):
            dx, dy = c[:, 0] - x[r], c[:, 1] - y[r]
            t.append(dx * ux[r] + dy * uy[r])
            v.append((dy * ux[r] - dx * uy[r]) * side[r])
        swap = t[0] > t[1]
        t0, t1, v0, v1 = (np.where(swap, p, o) for p, o in ((t[1], t[0]), (t[0], t[1]), (v[1], v[0]), (v[0], v[1])))
        over = (t1 >= 0) & (t0 <= L[q[r]])  # (the walls beside the piece itself)
        far = np.minimum.reduceat(np.where(over, np.minimum(v0, v1), 99), np.cumsum(m) - m) < -SLIP
        step = (L / n)[q[r]]
        i0, i1 = np.floor(np.maximum(t0, 0) / step).astype(np.int64), np.minimum(np.floor(t1 / step).astype(np.int64), n[q[r]] - 1)
        c = np.where(over & ~far[r], np.maximum(i1 - i0 + 1, 0), 0)
        e = np.repeat(np.arange(len(r)), c)  # (a wall counts in every step it reaches into, at its nearest there)
        i = i0[e] + np.arange(len(e)) - np.repeat(np.cumsum(c) - c, c)
        f = [np.clip((z * step[e] - t0[e]) / np.maximum(t1 - t0, 1e-9)[e], 0, 1) for z in (i, i + 1)]
        d = np.minimum(*(v0[e] + (v1[e] - v0[e]) * z for z in f))
        to, on = at[k[q[r[e]]]] + i, side[r[e]] > 0
        np.minimum.at(left, to[on], d[on])
        np.minimum.at(right, to[~on], d[~on])
    return at, left, right


def _bend(T, wt, pins):
    """The least bending steps (n x 2, a station each) that keep near T with the weights wt; pins {station: step} hold."""
    n, w, y = len(T), (wt + 1e-3).tolist(), T.tolist()
    for i, v in pins.items():
        w[i], y[i] = 1e5, [float(c) for c in v]
    if n < 3:
        return np.array(y)
    # (4 x the squares of the second differences, so that a step of 1 m runs in over some 8 m: five diagonals, solved down and up)
    D = [w[i] + 4 * ((i < n - 2) + 4 * (0 < i < n - 1) + (i > 1)) for i in range(n)]
    A = [-8 * ((i < n - 2) + (i > 0)) for i in range(n - 1)] + [0]
    d, l1, l2, z = [0.0] * n, [0.0] * n, [0.0] * n, [None] * n
    for i in range(n):
        p, q = i and l1[i - 1], i > 1 and l2[i - 2]
        d[i] = D[i] - (p * p * d[i - 1] if i else 0) - (q * q * d[i - 2] if i > 1 else 0)
        l1[i] = (A[i] - (p * l2[i - 1] * d[i - 1] if i else 0)) / d[i]
        l2[i] = 4 / d[i] if i < n - 2 else 0.0
        z[i] = [w[i] * y[i][c] - (p * z[i - 1][c] if i else 0) - (q * z[i - 2][c] if i > 1 else 0) for c in (0, 1)]
    for i in range(n - 1, -1, -1):
        z[i] = [z[i][c] / d[i] - (l1[i] * z[i + 1][c] if i < n - 1 else 0) - (l2[i] * z[i + 2][c] if i < n - 2 else 0) for c in (0, 1)]
    return np.array(z)


def _aside(N, lo, hi, wt, pins):
    """The least bending steps along the normals N that stay between lo and hi where wt is 1, as far as the bending and the pins let them."""
    mid = np.where(lo > hi, (lo + hi) / 2, 0)
    lo, hi = np.clip(np.where(lo > hi, mid, lo), -SLIP, SLIP), np.clip(np.where(lo > hi, mid, hi), -SLIP, SLIP)
    d, on = np.where(wt == 1, np.clip(0, lo, hi), 0), wt == 1
    for k in range(5):  # (what is still missing is asked for on top: one solve leaves a third of a short house's step undone)
        V = _bend(d[:, None] * N, wt, pins)
        v = (V * N).sum(1)
        miss = np.where(on, np.clip(v, lo, hi) - v, 0)
        if k == 4 or abs(miss).max() < .1:
            return V
        d = d + 1.5 * miss


def nudge(G, m, city, small, skip, fresh, scenes=(), here=lambda x, y: np.ones(len(x), bool)):
    """The small roads (small(tags)) a step to the side where a house stands in their carriageway: the least step that clears it, or the middle between
    two houses, SLIP at the most. OpenStreetMap's lines and the machines' outlines are 1 to 2 m out each, and in 132 cases read from satellite pictures
    (Dak Lak, Gia Lai, Khanh Hoa, November 2025) the true road lay 0.9 m farther from the house than its line (90 % sure: 0.4 to 1.3 m).
    No road moves onto a house it did not run into before. Where ways meet they move together; a line measured by us (skip), one drawn since the picture (fresh) and the edge of a city scene stay.
    city: houses per km2 of a built-up place. here(x, y): may a road move there (steps())? → {way's number in G["hw"]: metres}, those over 0.1 m."""
    import shapely

    from .house_places import CLOSED
    hw, X, Y = G["hw"], G["hw_x"] * m, G["hw_y"] * m
    mid = np.minimum((hw.off[:-1] + hw.off[1:]) // 2, len(X) - 1)
    may = here(G["hw_x"][mid], G["hw_y"][mid])
    if not may.any():  # (every wall round every road for nothing: ten minutes in a dense province)
        return {}
    houses, _ = G["near"]
    twice = G["near_twice"] = _twice(houses, G["near_who"])
    dens = _dens(G, m)
    last = np.zeros(len(X), bool)
    last[hw.off[1:] - 1] = True
    at, left, right = _sides(X, Y, last, houses, set(range(len(houses))) - twice)
    times = Counter(r for a in hw.attr for r in set(a[2]))

    def line(f):
        """A road's points, its stations (metres along it, places, normals) and the metres along it of its points."""
        a, b = int(hw.off[f]), int(hw.off[f + 1])
        P, n = np.stack([X[a:b], Y[a:b]], 1), at[a + 1:b] - at[a:b - 1]
        d = np.diff(P, axis=0)
        L = np.maximum(np.hypot(*d.T), 1e-6)
        i = np.repeat(np.arange(len(n)), n)
        k = (np.arange(len(i)) - np.repeat(np.cumsum(n) - n, n) + .5) / n[i]
        S = np.concatenate([[0], np.cumsum(L)])
        return P, S, S[i] + L[i] * k, P[i] + d[i] * k[:, None], np.stack([-d[i, 1], d[i, 0]], 1) / L[i, None]

    def still(f):
        wid, tags, refs = hw.attr[f]
        i = np.minimum(np.searchsorted(fresh, refs), len(fresh) - 1)
        return not may[f] or not small(tags) or wid in skip or len(fresh) > 0 and bool((fresh[i] == refs).any())
    def solve():
        want, met, held = {}, {}, set()
        for f, (_, _, refs) in enumerate(hw.attr):
            a, b = int(hw.off[f]), int(hw.off[f + 1])
            if b - a < 2:
                continue
            L, R = left[at[a]:at[b - 1]], right[at[a]:at[b - 1]]
            if min(L.min(), R.min()) >= ROAD_W[4] / 2 + SPACE or still(f):
                continue
            gap = np.sort(np.minimum(L, 8) + np.minimum(R, 8))[len(L) // 4]
            w = min(ROAD_W[4] if dens(X[(a + b) // 2], Y[(a + b) // 2]) >= city else OUT_W[4], max(LANE[4], gap - 2 * SPACE)) / 2 + SPACE
            lo, hi = w - R, L - w  # (left of the line is +)
            on = (lo > .05) | (hi < -.05)
            if max(lo.max(), -hi.min()) <= SPACE + .1:  # (none in the carriageway itself, only near it: nothing shows that such a road should move)
                continue
            _, S, s, Q, N = line(f)
            wt = np.where(on, 1.0, .02)
            for x, y, half in scenes:
                wt[np.abs(np.maximum(np.abs(Q[:, 0] - x), np.abs(Q[:, 1] - y)) - half) <= EDGE] = 1e5
            want[f] = lo, hi, wt
            V = _aside(N, *want[f], {})
            for j, r in enumerate(refs):
                if times[r] > 1:
                    met.setdefault(r, []).append(V[min(int(np.searchsorted(s, S[j])), len(V) - 1)])
        for f, (_, _, refs) in enumerate(hw.attr):
            if any(r in met for r in refs) and still(f):
                held.update(refs)
        met = {r: np.mean(v, 0) for r, v in met.items() if r not in held}
        newX, newY, off, attr, moved = [], [], [0], [], {}
        for f, (wid, tags, refs) in enumerate(hw.attr):
            a, b = int(hw.off[f]), int(hw.off[f + 1])
            if b - a > 1 and (f in want or any(r in met for r in refs)):
                P, S, s, Q, N = line(f)
                none = np.zeros(len(s))
                hold = {j: met.get(r, np.zeros(2)) for j, r in enumerate(refs) if times[r] > 1}
                V = _aside(N, *(want.get(f) or (none, none, none + .02)), {min(int(np.searchsorted(s, S[j])), len(s) - 1): v for j, v in hold.items()})
                V *= np.minimum(1, SLIP / np.maximum(np.hypot(*V.T), 1e-9))[:, None]
                K = [(S[j], P[j] + (hold[j] if j in hold else [np.interp(S[j], s, V[:, c]) for c in (0, 1)]), j) for j in range(b - a)]
                K = sorted(K + [(s[i], Q[i] + V[i], None) for i in range(len(s))], key=lambda v: v[0])
                fix = [i for i, v in enumerate(K) if v[2] is not None]
                keep = sorted({i + j for i, e in zip(fix, fix[1:]) for j in _thin(np.array([v[1] for v in K[i:e + 1]]), .1)})
                Q, own = np.array([K[i][1] for i in keep]), [K[i][2] for i in keep]
                if (far := float(np.hypot(*V.T).max())) > .1:
                    moved[f] = far
                free = 700 + sum(r < 0 for r in refs)  # (settle() counts its new points of a way from 500)
                refs = [refs[j] if j is not None else -(wid * 1000 + free + i) for i, j in enumerate(own)]
                newX += (Q[:, 0] / m).tolist()
                newY += (Q[:, 1] / m).tolist()
            else:
                newX += G["hw_x"][a:b].tolist()
                newY += G["hw_y"][a:b].tolist()
            off.append(len(newX))
            attr.append((wid, tags, refs))
        return newX, newY, np.array(off, np.int64), attr, moved

    # a step out of one house must not lay the middle of the road on another that it did not run into: that one would be cut or left out (house_places.clear_middle)
    P = np.array([shapely.Polygon(np.stack(h[:2], 1)) for h in near_roads(G, X, Y, m, True)[0]], object)  # (every house that is drawn)
    tree = shapely.STRtree(P)

    def runs(x, y, off, F):
        """{(way, house)}: the houses within CLOSED of the lines of the ways F."""
        L = [shapely.linestrings(x[off[f]:off[f + 1]], y[off[f]:off[f + 1]]) for f in F]
        a, h = tree.query(L, predicate="dwithin", distance=CLOSED + .1)
        return set(zip(np.asarray(F)[a].tolist(), h.tolist()))
    while True:
        newX, newY, off, attr, moved = solve()
        F = sorted(moved)
        bad = {f for f, _ in runs(np.array(newX) * m, np.array(newY) * m, off, F) - runs(X, Y, hw.off, F)} if F else ()
        if not bad:
            break
        may[list(bad)] = False  # (it stays, and its ends with it: what it meets is asked again)
    G["hw_x"], G["hw_y"] = np.array(newX), np.array(newY)
    hw.off, hw.attr = off, attr
    return moved


def _dens(G, m):
    """(x, y in metres) → the houses per km2 of the square of 800 m there."""
    count = {}
    for name in ("bld", "ms", "gob"):
        L = G[name]
        if len(L.off) > 1:
            k, n = np.unique(np.floor(np.stack([G[name + "_x"][L.off[:-1]], G[name + "_y"][L.off[:-1]]], 1) * m / 800).astype(np.int64), axis=0, return_counts=True)
            for q, v in zip(k.tolist(), n.tolist()):
                count.setdefault(tuple(q), {})[name] = v

    def at(x, y):
        n = count.get((math.floor(x / 800), math.floor(y / 800)), {})
        return (n.get("bld", 0) + max(n.get("ms", 0), n.get("gob", 0))) / .64
    return at


def main_width(tags, c):
    """A main road's width out of town: its lanes and paved shoulders, two lanes where traffic runs both ways and none are given; 0: not told.
    The page says the same (web/js/core/roadwidth.js outWidth, with the sources of the figures)."""
    n = parse_int(tags.get("lanes")) or parse_int(tags.get("lanes:forward")) + parse_int(tags.get("lanes:backward"))
    if not n and tags["highway"] not in ("motorway", "motorway_link") and tags.get("oneway") not in (*YES, "-1", "reverse"):
        n = 2
    lane, side = (3.75, 3.5) if tags["highway"] in ("motorway", "motorway_link") else (3.5, (2, 1, 1)[c])
    return n and min(n, 8) * lane + side


def widths(G, m, cls, city, town):
    """One width and one side for each road, decided once for the whole of it, before it is cut into tiles (the houses of either tile
    then meet the same carriageway) → {way's number in G["hw"]: soft | top << 1 | decimetres << 3 (0: its class's)}.
    soft: a verge, no footway: OpenStreetMap says so, or it is no town: a through road with houses along under LINE of it, a small one
    where it is not a dense quarter. top: 1 concrete, 2 earth or gravel. Out of town a road is narrower, a hẻm as narrow as the
    houses seen from above leave it but for a tenth (their outlines are 1-2 m out: an edge along each of them is a saw).
    A width OpenStreetMap gives is taken as it is, but for houses that stand in it; one lane there is ONE_LANE at the most."""
    hw, X, Y = G["hw"], G["hw_x"] * m, G["hw_y"] * m
    # (with the houses the height raster does not show: they are drawn too, as not confirmed. Left out here, their street took its class's width and was laid over them)
    houses, walls = near_roads(G, X, Y, m, True)
    dens_at, twice = _dens(G, m), _twice(houses, G["near_who"])
    faint = np.array([G[name + "_gone"][j] for name, j in G["near_who"]], bool)
    out, sides = {}, {}

    def side(h):  # a house's walls (from x, y, along dx, dy), once; and is it an outline of 250 m² or more
        if h not in sides:
            hx, hy, _ = houses[h]
            dx, dy = np.roll(hx, -1) - hx, np.roll(hy, -1) - hy
            big = abs(float((hx * np.roll(hy, -1) - np.roll(hx, -1) * hy).sum())) / 2 >= 250
            sides[h] = np.stack([hx, hy, dx, dy, np.maximum(dx * dx + dy * dy, 1e-9)]), big
        return sides[h]

    for f, (_, tags, _) in enumerate(hw.attr):
        c = cls(tags)
        if c is None or c > 4 and c != 6:
            continue
        a, b = int(hw.off[f]), int(hw.off[f + 1])
        P = list(zip(X[a:b].tolist(), Y[a:b].tolist()))
        mid, looks = P[len(P) // 2], []
        dens = dens_at(*mid)
        for p, q in zip(P, P[1:]):
            L = math.dist(p, q)
            for k in range(max(1, math.ceil(L / STEP)) if L > .01 else 0):
                s = (k + .5) / max(1, math.ceil(L / STEP))
                looks.append((p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s))
        if not looks:
            continue
        said = NUMRE.match(tags.get("width") or "")
        said = float(said[1]) if said and 1.5 <= float(said[1]) <= 40 else 0
        # every look's distance to every wall round it, all of the road's at once (a house at a time took hours in dense country)
        room, sure = np.full((2, len(looks)), 99.0)  # (sure: the houses the raster shows alone)
        pairs = [(i, side(h), h) for i, look in enumerate(looks) for h in walls([look], max(ROAD_W[c], said) / 2 + 8) if h not in twice]
        if pairs:
            size = np.array([w.shape[1] for _, (w, _), _ in pairs])
            hx, hy, dx, dy, dd = np.concatenate([w for _, (w, _), _ in pairs], 1)
            at = np.array([i for i, _, _ in pairs])
            x, y = np.repeat(np.array(looks)[at], size, 0).T
            t = np.clip(((x - hx) * dx + (y - hy) * dy) / dd, 0, 1)
            d = np.minimum.reduceat(np.hypot(x - hx - t * dx, y - hy - t * dy), np.cumsum(size) - size)
            count_it = (d > .3) | ~np.array([big for _, (_, big), _ in pairs])  # (a large outline across the line says nothing: a block of joined houses)
            np.minimum.at(room, at[count_it], d[count_it])
            count_it &= ~faint[[h for *_, h in pairs]]
            np.minimum.at(sure, at[count_it], d[count_it])
        lined = sum(r < ROAD_W[c] / 2 + 8 for r in room) / len(room) >= LINE
        built = dens >= city if c > 3 else dens >= town and lined
        walk = {tags.get(k) for k in ("sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right")}
        soft = False if walk & {"both", "left", "right", "yes", "separate"} else True if walk & {"no", "none"} else not built
        top = 2 if (tags.get("surface") or "") in UNPAVED else 1 if (tags.get("surface") or "").startswith("concrete") or soft and c >= 4 else 0

        def wide(R):  # the width that this room at every look gives
            w = OUT_W.get(c) if soft and not built else None
            if c in LANE:
                w = min(w or ROAD_W[c], max(LANE[c], math.floor((sorted(R)[len(R) // 10] - SPACE) * 4) / 2))
            if parse_int(tags.get("lanes")) == 1 and c == 4 and tags.get("oneway") not in YES:
                w = min(w, ONE_LANE)
            least = w or ROAD_W[c]
            w = said or c <= 2 and soft and main_width(tags, c) or w
            if (w or 0) > least:  # (wider than its class by what the map says of it: as far as the nearest house, not over it)
                w = max(least, min(w, math.floor(20 * min(R)) / 10))
            return w
        w = wide(room.tolist())
        k = int(np.argmin(room))
        doubt = [f"told {said:g} m wide, the houses leave {2 * room[k]:.1f} m"] if said - 2 * room[k] > DOUBT else []  # (map or house is wrong)
        if (w or ROAD_W[c]) < (wide(sure.tolist()) or ROAD_W[c]) - .05:
            doubt.append("its width is by a house not confirmed")
        G.setdefault("onroad", []).extend([looks[k][0] / m, looks[k][1] / m, 0, hw.attr[f][0], why] for why in doubt)  # (listed with the houses on roads: to be looked at first)
        out[f] = int(soft) | top << 1 | (round(w * 10) << 3 if w and w != ROAD_W[c] else 0)
    return out


def _apart(P, Q):
    """A point each metre of line P that is over half a metre from line Q."""
    A, B = np.array(Q[:-1]), np.array(Q[1:])
    D = B - A
    out = []
    for p, q in zip(P, P[1:]):
        n = max(1, math.ceil(math.dist(p, q)))
        for k in range(n):
            r = np.array([p[0] + (q[0] - p[0]) * (k + .5) / n, p[1] + (q[1] - p[1]) * (k + .5) / n])
            t = np.clip(((r - A) * D).sum(1) / np.maximum((D * D).sum(1), 1e-9), 0, 1)
            if np.hypot(*(A + D * t[:, None] - r).T).min() > .5:
                out.append(tuple(r.tolist()))
    return out


def _farthest(P, Q):
    """The farthest the line P gets from the line Q (looked at each half metre)."""
    A, B = np.array(Q[:-1]), np.array(Q[1:])
    D, far = B - A, 0.0
    for p, q in zip(P, P[1:]):
        for k in range(max(2, math.ceil(math.dist(p, q) * 2)) + 1):
            r = np.array(p) + (np.array(q) - p) * (k / max(2, math.ceil(math.dist(p, q) * 2)))
            t = np.clip(((r - A) * D).sum(1) / np.maximum((D * D).sum(1), 1e-9), 0, 1)
            far = max(far, float(np.hypot(*(A + D * t[:, None] - r).T).min()))
    return far


def _shown(pairs, seen):
    """[(old line, new line)] in metres → for each, whether the raster shows the new way open and the old one built over."""
    T = [(_apart(new, old), _apart(old, new)) for old, new in pairs]
    pts = [p for t in T for side in t for p in side]
    v, at, out = seen(*np.array(pts).T) if pts else [], 0, []
    for now, then in T:
        a, b = v[at:at + len(now)], v[at + len(now):at + len(now) + len(then)]
        at += len(now) + len(then)
        out.append(bool(len(a) and len(b) and np.mean(a) <= OPEN and np.mean(b) >= BUILT))
    return out


def _at_edge(P, a, b, scenes):
    """Whether the line P would change within EDGE of a scene square's edge if moved for a house a to b metres along it
    (aside() may leave the old line GLIDE before and after)."""
    S = np.concatenate([[0.0], np.cumsum([math.dist(p, q) for p, q in zip(P, P[1:])])])
    at = np.arange(max(a - GLIDE, 0.0), min(b + GLIDE, S[-1]) + 1.0, 1.0)
    x, y = (np.interp(at, S, v) for v in zip(*P))
    return any((np.abs(np.maximum(np.abs(x - cx), np.abs(y - cy)) - half) <= EDGE).any() for cx, cy, half in scenes)


def _holds(ring, x, y):
    """Whether the point lies inside the ring (xs, ys)."""
    xs, ys = ring
    xn, yn = np.roll(xs, -1), np.roll(ys, -1)
    on = (ys > y) != (yn > y)
    return bool((x < xs[on] + (y - ys[on]) * (xn[on] - xs[on]) / (yn[on] - ys[on])).sum() % 2)


def _firm(G, houses, walls, h):
    """Whether house h weighs enough to move a road: another source has an outline on it, or it is over BIG and its source
    sure. (Google's height raster is not counted a second source for Google's outline; GHSL's cells of 100 m show no one house.)"""
    who = G["near_who"]
    name, j = who[h]
    hx, hy = houses[h][:2]
    x, y = float(hx.mean()), float(hy.mean())
    for k in walls([(hx.min(), hy.min()), (hx.max(), hy.max())], 0):
        if who[k][0] != name:
            kx, ky = houses[k][:2]
            if _holds((kx, ky), x, y) or _holds((hx, hy), float(kx.mean()), float(ky.mean())):
                return True
    big = abs(float((hx * np.roll(hy, -1) - np.roll(hx, -1) * hy).sum())) / 2 > BIG
    return big and (name == "bld" or name == "gob" and G["gob"].attr[j] >= SURE)


def settle(G, small, skip, fresh, m, raster, scenes=()):
    """G: hw and the houses (bld, ms, gob) with their _x _y in map units (m metres each), _ras (a height: seen standing) and _gone.
    small(tags): may this road's line move; raster(x, y in metres): does Google's picture show a building there (False too where none is on file: then nothing moves); skip: way ids measured by us; fresh: new_nodes(). Moves G["hw_x"], G["hw_y"], G["hw"]
    scenes: city scene squares (x, y of the middle, half side) in metres.
    → [(x, y, m², way, "newer road" | "main road" | "scene edge" | "weak evidence" | "no one lane" | "lane")] in map units,
    how many of each, and
    the changes [(way, old line, new line)] in map units."""
    hw, X, Y = G["hw"], G["hw_x"] * m, G["hw_y"] * m
    W, joint = np.unique(np.concatenate([np.unique(a[2]) for a in hw.attr] or [np.zeros(0, np.int64)]), return_counts=True)
    joint = set(W[joint > 1].tolist())
    houses, walls = G["near"] = near_roads(G, X, Y, m)
    out, count, moved, newX, newY, off, attr, ways = [], {}, [], [], [], [0], [], []
    for f, (wid, tags, refs) in enumerate(hw.attr):
        a, b = int(hw.off[f]), int(hw.off[f + 1])
        P = list(zip(X[a:b].tolist(), Y[a:b].tolist()))
        s, hits, whose = 0.0, [], []
        for j, (p, q) in enumerate(zip(P, P[1:])):
            L = math.dist(p, q)
            for h in walls([p, q]) if L > .01 else ():
                hx, hy, seen = houses[h]
                if not seen:
                    continue
                ux, uy = (q[0] - p[0]) / L, (q[1] - p[1]) / L
                v, w = (hy - p[1]) * ux - (hx - p[0]) * uy, (hx - p[0]) * ux + (hy - p[1]) * uy
                if v.min() > -.3 or v.max() < .3 or _beside(v, w) > LEFT:
                    continue
                v2, w2 = np.roll(v, -1), np.roll(w, -1)
                on = (v > 0) != (v2 > 0)
                c = np.clip(w[on] + (w2[on] - w[on]) * v[on] / (v[on] - v2[on]), 0, L)
                if len(c) and c.max() - c.min() > .5:
                    # (every wall of the house matters to a line beside it, not only where the line cuts it)
                    hits.append((s + max(0, min(w.min(), L)), s + max(0, min(w.max(), L))))
                    i = np.searchsorted(fresh, refs[j:j + 2])
                    whose.append((h, j, bool((fresh[np.minimum(i, len(fresh) - 1)] == refs[j:j + 2]).any()) if len(fresh) else False))
            s += L
        edge = {h for (h, _, _), hit in zip(whose, hits) if _at_edge(P, *hit, scenes)}  # (a house stays whole: either side of a node too)
        why = ["main road" if not small(tags) else "newer road" if new or wid in skip else "scene edge" if h in edge else
               None if _firm(G, houses, walls, h) else "weak evidence" for h, _, new in whose]
        move = [h for h, w in zip(hits, why) if w is None]
        was = (P, refs)
        if move:
            E = np.concatenate([np.stack([hx, hy, np.roll(hx, -1), np.roll(hy, -1), np.full(len(hx), h), np.full(len(hx), float(seen))], 1)
                                for h in walls(P) for hx, hy, seen in [houses[h]]])
            P, idx, none = aside(P, {j for j, r in enumerate(refs) if r in joint}, move, E)
            why = [w or ("no one lane" if any(a - .1 <= h[0] and h[1] <= b + .1 for a, b in none) else "lane") for h, w in zip(hits, why)]
            refs = [refs[j] if j is not None else -(wid * 1000 + 500 + n) for n, j in enumerate(idx)]
        ways.append((wid, tags, P, refs, was, whose, why))
    go = [k for k, v in enumerate(ways) if v[2] != v[4][0]]
    no = {k for k, ok in zip(go, _shown([(ways[k][4][0], ways[k][2]) for k in go], raster)) if not ok}  # (no picture on file there shows no house: no move)
    no |= {k for k in go if _farthest(ways[k][2], ways[k][4][0]) > MOST + .05}  # (a glide's end may reach past its middle's step)
    for k, (wid, tags, P, refs, was, whose, why) in enumerate(ways):
        if k in no:
            (P, refs), why = was, ["no one lane" if w == "lane" else w for w in why]
        elif P != was[0]:
            moved.append((wid, [(x / m, y / m) for x, y in was[0]], [(x / m, y / m) for x, y in P]))
        for h, w in {h: w for (h, _, _), w in sorted(zip(whose, why), key=lambda v: v[1] != "lane")}.items():  # (once a house; what did not move counts)
            hx, hy, _ = houses[h]
            count[w] = count.get(w, 0) + 1
            area = abs(float((hx * np.roll(hy, -1) - np.roll(hx, -1) * hy).sum())) / 2
            out.append((float(hx.mean()) / m, float(hy.mean()) / m, round(area), wid, w))
        newX += [p[0] / m for p in P]
        newY += [p[1] / m for p in P]
        off.append(len(newX))
        attr.append((wid, tags, refs))
    G["hw_x"], G["hw_y"] = np.array(newX), np.array(newY)
    hw.off, hw.attr = np.array(off, np.int64), attr
    return out, count, moved
