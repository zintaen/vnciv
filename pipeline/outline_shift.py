"""Where do the building outlines of Microsoft and Google stand beside OpenStreetMap's, all over Vietnam?

  uv run --no-project --with numpy --with scipy --with shapely python -m pipeline.outline_shift points WORK [--raw DIR] [--osm osm.sqlite]
  ... fit WORK -> WORK/outline_shift.json.gz; ... test WORK -> how well it holds where it was not used

Microsoft drew from many satellite pictures; each lies some metres off, and the shift jumps at the picture's edge. A house whose
two outlines do not touch is then built twice. points: centre and size of every outline. fit: in each square of 0.01 degree
the pairs (Microsoft, Google) of like size are laid over each other; where the squares left and right disagree, squares of
0.0025 degree choose between their neighbours' values. Google's own offset is measured against OSM where OSM has houses, and
taken off both. A square is `sure` if its value stands clear of chance and its neighbours; else one source is named to be used alone."""
import gzip
import json
import math
import re
import sqlite3
import struct
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np

try:
    from pipeline.street.measure.metres import scale
except ImportError:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from pipeline.street.measure.metres import scale

CELL, REACH, STEP = .01, 24., .5


def centre(xy):
    """Centre and area (square degrees) of a ring."""
    x, y = xy[:, 0] - xy[0, 0], xy[:, 1] - xy[0, 1]
    c = x[:-1] * y[1:] - x[1:] * y[:-1]
    a = c.sum() / 2
    if abs(a) < 1e-14:
        return None
    return xy[0, 0] + ((x[:-1] + x[1:]) * c).sum() / 6 / a, xy[0, 1] + ((y[:-1] + y[1:]) * c).sum() / 6 / a, abs(a)


def read(job):
    kind, f, out = job
    R = []
    with gzip.open(f, "rt") as h:
        if kind == "gob":
            h.readline()
            R = [tuple(map(float, l.split(",", 3)[:3])) for l in h]
            A = np.array(R).reshape(-1, 3)[:, [1, 0, 2]]
        else:
            for l in h:
                i = l.find("[[[")
                if i > 0:
                    v = np.fromstring(l[i + 3:l.find("]]", i)].replace("[", "").replace("]", ""), sep=",").reshape(-1, 2)
                    c = centre(v)
                    if c:
                        R.append(c)
            A = np.array(R).reshape(-1, 3)
            kx, ky = np.array([scale(y) for y in np.arange(8, 24, .1)]).T
            i = np.clip(((A[:, 1] - 8) * 10).round().astype(int), 0, len(kx) - 1)
            A[:, 2] *= kx[i] * ky[i]
    np.save(Path(out) / f"{kind}_{Path(f).name.split('.')[0]}.npy", A)
    return kind, len(A)


def osm(db, out):
    R = []
    for g, in sqlite3.connect(f"file:{db}?mode=ro", uri=True).execute("select geom from feat where fam='building'"):
        if g and struct.unpack_from("<I", g, 0)[0] in (1, 2):
            k = struct.unpack_from("<I", g, 4)[0]
            if k > 3:
                v = np.array(struct.unpack_from(f"<{2 * k}i", g, 8), float).reshape(-1, 2) / 1e7
                c = centre(np.r_[v, v[:1]])
                if c:
                    kx, ky = scale(c[1])
                    R.append((c[0], c[1], c[2] * kx * ky))
    np.save(Path(out) / "osm_all.npy", np.array(R))
    return "osm", len(R)


def load(work, kind):
    A = np.concatenate([np.load(f) for f in sorted(Path(work).glob(f"{kind}_*.npy"))])
    return A[(A[:, 2] > 12) & (A[:, 2] < 5000)]


def vote(d):
    """The offset most pairs share: (east, north, height of the peak over the next best place)."""
    from scipy.ndimage import gaussian_filter
    K = int(2 * REACH / STEP) + 1
    H = gaussian_filter(np.histogram2d(d[:, 0], d[:, 1], K, [[-REACH - STEP / 2, REACH + STEP / 2]] * 2)[0], 2.)
    i, j = np.unravel_index(H.argmax(), H.shape)
    c = np.array([i, j]) * STEP - REACH
    for _ in range(3):
        k = np.hypot(*(d - c).T) < 2
        c = d[k].mean(0) if k.any() else c
    a, b = np.ogrid[:K, :K]
    rest = H[(a - i) ** 2 + (b - j) ** 2 >= 64].max()
    return float(c[0]), float(c[1]), float(H.max() / max(rest, 1e-3))


def cells(P, size):
    """Points in the order of their squares, and where each square begins"""
    c = np.floor(P[:, :2] / size + 1e-9).astype(int)
    o = np.lexsort((c[:, 1], c[:, 0]))
    P, c = P[o], c[o]
    return P, c, np.flatnonzero(np.r_[True, (np.diff(c, axis=0) != 0).any(1), True]) if len(P) else np.zeros(1, int)


def pairs(P, Q, T, k):
    """Offsets Q - P in metres of all pairs of like size within REACH; the number of the point of each"""
    I = T.query_ball_point(P[:, :2] * k, REACH)
    n = np.fromiter(map(len, I), int)
    if not n.sum():
        return np.zeros((0, 2)), np.zeros(0, int)
    u, v = np.repeat(np.arange(len(P)), n), np.concatenate([np.array(x, int) for x in I])
    m = np.abs(np.log(P[u, 2] / Q[v, 2])) < .35
    return (Q[v[m], :2] - P[u[m], :2]) * k, u[m]


def near(work, kind, lat0, lat1, rim=0.):
    A = np.concatenate([np.load(f, mmap_mode="r")[:] for f in sorted(Path(work).glob(f"{kind}_*.npy"))]) if kind not in SRC else SRC[kind]
    return A[(A[:, 1] >= lat0 - rim) & (A[:, 1] < lat1 + rim)]


SRC = {}


def band(job):
    """One strip of 0.25 degree: every square's offset from source a to source b -> {(i, j): (east, north, clear, n)}"""
    from scipy.spatial import cKDTree
    a, b, lat = job
    P, Q = near(None, a, lat, lat + .25), near(None, b, lat, lat + .25, .001)
    R = {}
    if len(P) < 20 or len(Q) < 20:
        return (a, b), R
    k = np.array(scale(lat + .125))
    T = cKDTree(Q[:, :2] * k)
    P, c, e = cells(P, CELL)
    for i, j in zip(e, e[1:]):
        if j - i >= 20:
            d, _ = pairs(P[i:j], Q, T, k)
            if len(d) >= 15:
                R[int(c[i, 0]), int(c[i, 1])] = (*vote(d), int(j - i))
    return (a, b), R


def fine(job):
    """At the edges of pictures: squares of a quarter size take the value among those of the squares around that most of their pairs share"""
    from scipy.spatial import cKDTree
    lat, want = job
    P, Q = near(None, "ms", lat, lat + .25), near(None, "gob", lat, lat + .25, .001)
    R = {}
    if len(P) < 5 or len(Q) < 5:
        return R
    k = np.array(scale(lat + .125))
    T = cKDTree(Q[:, :2] * k)
    P, c, e = cells(P, CELL / 4)
    for i, j in zip(e, e[1:]):
        V = want.get((c[i, 0] // 4, c[i, 1] // 4))
        if V is None or j - i < 3:
            continue
        d, u = pairs(P[i:j], Q, T, k)
        n = [len(set(u[np.hypot(*(d - v).T) < 2])) for v in V]
        o = np.argsort(n)[::-1]
        far = [n[x] for x in o if np.hypot(*(np.subtract(V[x], V[o[0]]))) > 2]  # (values within 2 m are one value)
        R[int(c[i, 0]), int(c[i, 1])] = (*V[o[0]], n[o[0]], max(far, default=0), int(j - i))
    return R


def anchors(D, leave=()):
    """What to add to Google's outlines so that they stand on OSM's: per square with houses in OSM; not where OSM's houses are
    copies of Microsoft's (they say nothing about Google's place)"""
    og, om = D["osm", "gob"], D["osm", "ms"]
    copy = {c for c, v in om.items() if v[2] > CLEAR and math.hypot(*v[:2]) < .35}
    A = {c: (-v[0], -v[1]) for c, v in og.items() if v[2] > FIRM and v[3] >= 40 and math.hypot(*v[:2]) < 8 and c not in copy and c not in leave}
    for c, o in om.items():  # by way of Microsoft: in 573 squares with both ways they agree to 0.5 m (nine tenths: 1.1); found missing by a drone picture in Ha Noi
        v = D["ms", "gob"].get(c)
        if c not in A and c not in copy and c not in leave and v and v[2] > CLEAR and o[2] > FIRM and o[3] >= 40 and math.hypot(o[0] + v[0], o[1] + v[1]) < 5:
            A[c] = -o[0] - v[0], -o[1] - v[1]
    return {**{c: v for c, v in D.get("wide", {}).items() if c not in leave}, **A}, copy


def wide(D):
    """Google beside OSM where one square has too few houses of OSM: squares of 0.02 degree with 20 like houses -> {place: (east, north)}"""
    from scipy.spatial import cKDTree
    A, copy = anchors(D)
    O, Q = SRC["osm"], SRC["gob"]
    c = np.floor(O[:, :2] / CELL + 1e-9).astype(int)
    m = np.array([q not in A and q not in copy for q in map(tuple, c.tolist())])
    O, Q, R = O[m], Q[np.argsort(Q[:, 1])], {}
    P, c, e = cells(O, 2 * CELL)
    T = {}
    for i, j in zip(e, e[1:]):
        if j - i < 20:
            continue
        lat = int(c[i, 1]) // 5
        if lat not in T:
            a, b = np.searchsorted(Q[:, 1], [lat * .1 - .001, lat * .1 + .101])
            k = np.array(scale(lat * .1 + .05))
            T = {lat: (Q[a:b], cKDTree(Q[a:b, :2] * k), k)} if len(T) > 40 else {**T, lat: (Q[a:b], cKDTree(Q[a:b, :2] * k), k)}
        q, t, k = T[lat]
        d, u = pairs(P[i:j], q, t, k)
        g = np.hypot(*d.T) > .35  # (copies say nothing)
        d, u = d[g], u[g]
        if len(d) < 20:
            continue
        v = vote(d)
        if v[2] >= 2 and math.hypot(*v[:2]) < 8 and len(set(u[np.hypot(*(d - v[:2]).T) < 2])) >= 20:
            R[2 * int(c[i, 0]) + .5, 2 * int(c[i, 1]) + .5] = (-v[0], -v[1])
    return R


CLEAR = 1.6     # the best place against the next best
FIRM = 3        # the same for the few houses of OSM: rows of equal houses fit beside each other too (24 m off north of Ha Noi, found by the raster)
OSM = 1.2       # OSM's own houses and its own roads disagree by this much in the median (2.7 m in a tenth of 280 squares): no shift gets below it
ALONE = 2.4     # Google's outlines from OSM's houses, left alone, median


def off(u):
    """What a house is off from OSM's roads, median (nine tenths: about 2.5 times this), from the doubt of its shift"""
    return round(math.hypot(u, OSM), 1)


KM = 5          # an anchor counts this many squares around: left out and predicted from 1 to 5 km away Google stood 0.9 m off (median; 2.3 without), beyond 10 km an anchor says nothing


def google(A, roads=None):
    """-> function: square -> (east, north, tied: 0 no | 1 to OSM's houses | 2 to its roads only, doubt in metres). roads: roads_fit.json of road_shift.py.
    Beside an anchor both witnesses and "no shift at all" are weighted by their uncertainty; the numbers were set on half of the
    regions and tried on the other half: 1.4 m off in the median, 3.8 in a tenth of the squares (2.4 and 5.3 without)"""
    from scipy.spatial import cKDTree
    X, V = np.array(sorted(A), float).reshape(-1, 2), np.array([A[c] for c in sorted(A)]).reshape(-1, 2)
    T, roads = cKDTree(X) if len(X) else None, roads or {}

    def at(c):
        if tuple(c) in A:  # (nearer to the truth than the middle of the anchors around: 0.4 m against 0.5, nine tenths 1.1 against 1.4)
            return *A[tuple(c)], 1, .5
        I = T.query_ball_point(c, KM + .01) if T else []
        r = [0., 0.]
        if I:
            w = 1 / (.5 + np.hypot(*(X[I] - c).T))
            for q in (0, 1):
                o = np.argsort(V[I, q])
                r[q] = float(V[I, q][o][np.searchsorted(np.cumsum(w[o]), w.sum() / 2)])
        b = roads.get(f"{math.floor(c[0]) // 2},{math.floor(c[1]) // 2}")
        if not (I or b):
            return 0., 0., 0, ALONE
        wc = 1 / (.09 + .09 * np.average(np.hypot(*(V[I] - r).T), weights=w) ** 2 + 2 / len(I)) if I else 0
        out, u = [], 0
        for q in (0, 1):
            wr = 1 / (2.25 + b[2 + q] ** 2) if b else 0
            out.append(float((wc * r[q] + (wr * b[q] if b else 0)) / (1 / 9 + wc + wr)))
            u += min(1 / (1 / 9 + wc + wr), (ALONE / 1.1) ** 2 / 2)
        u = 1.1 * math.sqrt(u)
        return *out, 1 if I else 2 * (u < ALONE - .01), u  # (382 squares left out: the median miss is 1.1 times the expected one)
    return at


def table(D, F, A, leave=()):
    """{square: [Microsoft east, north, Google east, north, how, tied (see google), off (see off)]}; how: sure | near (the squares around agree) | google | ms (use this source alone)"""
    G, out = google(A, D.get("roads")), {}
    mg, om, n = D["ms", "gob"], D["osm", "ms"], D["n"]
    for c in n:
        g = G(c)
        v = mg.get(c)
        o = om.get(c) if c not in leave else None
        if o and o[2] > FIRM and o[3] >= 40 and v and v[2] > CLEAR and math.hypot(o[0], o[1]) < 20 and math.dist((v[0] + o[0], v[1] + o[1]), (0, 0)) < 5:
            m, how = (-o[0], -o[1]), "sure"  # (Google's own shift is rarely more than 5 m)
        elif v and v[2] > CLEAR:
            m, how = (v[0] + g[0], v[1] + g[1]), "sure"
        else:
            N = [mg[q] for q in ((c[0] + i, c[1] + j) for i in (-1, 0, 1) for j in (-1, 0, 1)) if q in mg and mg[q][2] > CLEAR]
            t = np.median([q[:2] for q in N], 0) if N else None
            if len(N) >= 2 and all(np.hypot(*(np.array(q[:2]) - t)) < 2 for q in N):
                m, how = (t[0] + g[0], t[1] + g[1]), "near"
            else:
                m, how = (0., 0.), "google" if n[c][1] >= .7 * n[c][0] else "ms"
        out[c] = [*(round(float(x), 1) for x in (*m, *g[:2])), how, g[2], off(g[3])]
    sub = {}
    for q, (e, k, best, rest, _) in F.items():
        if best < 3 and D["ms", "gob"].get((q[0] // 4, q[1] // 4), (0, 0, 0))[2] > CLEAR:
            continue  # (too few houses to say otherwise than the square itself)
        ok = best >= 3 and best >= 1.3 * rest
        c = q[0] // 4, q[1] // 4
        if c in out:
            g = out[c][2:4]
            a = [round(e + g[0], 1), round(k + g[1], 1), *g, "sure" if ok else "google", *out[c][5:]]
            if a != out[c]:
                sub[q] = a
    return out, sub


def edges(mg):
    """Squares beside one with another value, or without a clear value: {square: the values around}"""
    W = {}
    for c in mg:
        V = [mg[q][:2] for q in ((c[0] + i, c[1] + j) for i in (-1, 0, 1) for j in (-1, 0, 1)) if q in mg and mg[q][2] > CLEAR]
        if V and (mg[c][2] <= CLEAR or any(math.dist(v, mg[c][:2]) > 2.5 for v in V)):
            W[c] = V
    return W


def ways(work):
    """The offsets of all squares, kept in WORK/offsets.pkl"""
    import multiprocessing as mp
    import pickle
    f = Path(work) / "offsets.pkl"
    r = Path(work) / "roads_fit.json"
    if f.exists():
        D, F = pickle.loads(f.read_bytes())
        D["roads"] = json.loads(r.read_text()) if r.exists() else {}
        return D, F
    SRC.update({k: load(work, k) for k in ("ms", "gob", "osm")})
    lats = np.arange(8.5, 23.5, .25)
    D, F = {}, {}
    with mp.get_context("fork").Pool(9) as p:
        for k, r in p.imap_unordered(band, [(a, b, l) for l in lats for a, b in (("ms", "gob"), ("osm", "gob"), ("osm", "ms"))]):
            D.setdefault(k, {}).update(r)
        W = edges(D["ms", "gob"])
        for r in p.imap_unordered(fine, [(l, {c: v for c, v in W.items() if l - .011 <= c[1] * CELL < l + .25}) for l in lats]):
            F.update(r)
    n = {}
    for i, k in enumerate(("ms", "gob")):
        c, m = np.unique(np.floor(SRC[k][:, :2] / CELL + 1e-9).astype(int), axis=0, return_counts=True)
        for q, x in zip(map(tuple, c.tolist()), m.tolist()):
            n.setdefault(q, [0, 0])[i] = x
    D["n"] = n
    D["wide"] = wide(D)
    f.write_bytes(pickle.dumps((D, F)))
    return ways(work)


class Shift:
    """Shift("outline_shift.json.gz").at(lon, lat) -> (Microsoft east, north, Google east, north, how): metres to ADD; how = sure, near, or
    the one source to use alone there: google | ms. Then what it is
    tied to and how far a house is off from OSM's roads (see google, off)"""

    def __init__(self, path):
        T = json.loads(gzip.open(path).read())
        self.cell, self.big, self.sub = T["cell"], T["squares"], T["quarters"]

    def at(self, lon, lat):
        q = self.sub.get(f"{math.floor(lon / self.cell * 4 + 1e-9)},{math.floor(lat / self.cell * 4 + 1e-9)}")
        return q or self.big.get(f"{math.floor(lon / self.cell + 1e-9)},{math.floor(lat / self.cell + 1e-9)}") or [0, 0, 0, 0, "near", 0, off(ALONE)]


def fit(work):
    D, F = ways(work)
    A, copy = anchors(D)
    big, sub = table(D, F, A)
    key = lambda c: f"{c[0]},{c[1]}"
    out = dict(what="Metres (east, north) to ADD to a building outline so that it stands where OpenStreetMap has the houses: [Microsoft east, north, Google east, north, how]. how: sure; near = the squares around agree; google / ms = no value is certain, use this source alone there. Then tied: 1 = to houses of OSM within 5 km, 2 = to OSM's roads only, 0 = to nothing (the pair stands on Google's own frame). Then the metres a house is off from OSM's roads, median; nine tenths are within about 2.5 times that. It never falls below 1.2, because OSM's own houses and roads disagree by that much. Read it with pipeline/outline_shift.py Shift.",
               how="pairs of like size, Microsoft and Google Open Buildings v3 (CC BY 4.0, ODbL 1.0), in squares of 0.01 degree; Google's own offset from OSM where OSM has houses within about 5 km", cell=CELL,
               squares={key(c): v for c, v in sorted(big.items())}, quarters={key(c): v for c, v in sorted(sub.items())})
    f = Path(work) / "outline_shift.json.gz"
    f.write_bytes(gzip.compress(json.dumps(out, separators=(",", ":")).encode(), mtime=0))
    n = {}
    for c, v in big.items():
        n.setdefault(v[4], [0, 0])
        n[v[4]][0] += 1
        n[v[4]][1] += D["n"][c][0]
    print(f"{len(big)} squares, {len(sub)} quarters, {len(A)} anchors on OSM, {len(copy)} squares where OSM copied Microsoft; squares and Microsoft outlines by certainty: {n}; {f.stat().st_size / 1e6:.1f} MB")


def test(work):
    """Leaves out OSM within 2 squares of the square that is tested, then asks how far Microsoft and Google stand from OSM there."""
    D, F = ways(work)
    A, copy = anchors(D)
    om, og = D["osm", "ms"], D["osm", "gob"]
    T = [c for c in A if c in om and om[c][2] > CLEAR and c in og and og[c][2] > FIRM]
    R = []
    for c in T:
        L = {q for q in A if abs(q[0] - c[0]) <= 2 and abs(q[1] - c[1]) <= 2}
        t, _ = table(dict(D, n={c: D["n"].get(c, [0, 0])}), {}, {k: v for k, v in A.items() if k not in L}, {c})
        v = t[c]
        R.append((math.hypot(*om[c][:2]), math.hypot(om[c][0] + v[0], om[c][1] + v[1]), math.hypot(*og[c][:2]), math.hypot(og[c][0] + v[2], og[c][1] + v[3]), math.hypot(og[c][0] - om[c][0], og[c][1] - om[c][1]), math.hypot(og[c][0] + v[2] - om[c][0] - v[0], og[c][1] + v[3] - om[c][1] - v[1]), v[4] in ("sure", "near")))
    R = np.array(R)
    for s, w in ((R[:, 6] > 0, "sure or near"), (R[:, 6] == 0, "one source alone")):
        for k, name in enumerate(("Microsoft from OSM, before", "after", "Google from OSM, before", "after", "Microsoft from Google, before", "after")):
            print(f"{w:18}{int(s.sum()):6} squares  {name:32}", *np.percentile(R[s, k], (50, 75, 90, 95)).round(1) if s.any() else "-")


def demo():
    r = np.random.default_rng(1)
    P = np.c_[r.random((400, 2)) * CELL + [106.7, 10.7], r.uniform(40, 200, 400)]
    k = np.array(scale(10.7))
    SRC.update(ms=P, gob=np.c_[P[:, :2] + np.array([7., -4.]) / k + r.normal(0, .6, (400, 2)) / k, P[:, 2] * r.uniform(.9, 1.1, 400)])
    (_, R) = band(("ms", "gob", 10.5))
    v = R[10670, 1070]
    assert math.dist(v[:2], (7, -4)) < .3 and v[2] > CLEAR, v
    D = {("ms", "gob"): R, ("osm", "gob"): {(10671, 1070): (2., 1., 9., 99), (10669, 1070): (2., 1., 9., 99)}, ("osm", "ms"): {}, "n": {(10670, 1070): [400, 400], (10900, 1070): [9, 9]}}
    t, _ = table(D, {}, anchors(D)[0])
    assert math.dist(t[10670, 1070][:2], (5, -5)) < .4 and t[10670, 1070][2:] == [-1.8, -.9, "sure", 1, 1.9] and t[10900, 1070][4:] == ["google", 0, 2.7], t
    t, _ = table(dict(D, roads={"5450,535": [3., 0., .2, 9.]}), {}, anchors(D)[0])  # roads tell the east only
    assert t[10900, 1070][2] > 2 and abs(t[10900, 1070][3]) < .2 and t[10900, 1070][5] == 2, t


def points(a):
    o = {k: a[a.index(k) + 1] for k in ("--raw", "--osm") if k in a}
    W = Path(a[0])
    W.mkdir(parents=True, exist_ok=True)
    raw = Path(o["--raw"])
    J = [("gob", str(f), str(W)) for f in raw.glob("game_google_buildings/vn_*.csv.gz")] + [("ms", str(f), str(W)) for f in raw.glob("h3_ms_buildings/vn_*.csv.gz")]
    J.sort(key=lambda j: -Path(j[1]).stat().st_size)
    with Pool(8) as p:
        q = p.apply_async(osm, (o["--osm"], str(W)))
        n = {}
        for k, m in p.imap_unordered(read, J):
            n[k] = n.get(k, 0) + m
        print(n, q.get())


if __name__ == "__main__":
    a = sys.argv[1:]
    demo() if not a else points(a[1:]) if a[0] == "points" else {"fit": fit, "test": test}[a[0]](a[1])
