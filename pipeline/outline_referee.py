"""Last word on the shift table of outline_shift.py: OSM's own houses, square by square. Whole country.

  uv run --no-project --with numpy --with scipy --with shapely python -m pipeline.outline_referee WORK    -> WORK/outline_shift_checked.json.gz
  ... --test    decides on half of OSM's houses and counts on the other half

The table takes Microsoft and Google together and OSM over kilometres. In some squares that moves outlines which stood on OSM's houses
already (found with a height raster: 12 of 256 squares of Ho Chi Minh City ended over 1 m worse, one 13 m). Here every square, and every
quarter with enough houses, counts how many of OSM's houses find a house of like size within 2 m: with the table's shift, and with none.
Only a win beyond chance changes the table. If OSM copied a crooked sheet, both stay crooked together; this script cannot see that.
Held-out half, whole country: 71,962 -> 77,108 of OSM's houses find Microsoft's outline (64,170 without any shift)."""
import gzip
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline.outline_shift import CELL, CLEAR, Shift, load, pairs, ways  # noqa: E402
from pipeline.street.measure.metres import scale  # noqa: E402

NEAR, MORE, LEAST = 2., 1.3, 5  # metres; the old place must find 1.3 times as many houses and 5 more

# 800 m squares where Google's height raster of 2023 finds the houses over 1 m worse with the shift, and OSM's houses do not speak for the
# shift: no shift there. Two more squares looked worse (106.7164,10.7233 and 106.7239,10.7665), but OSM's houses clearly want the shift.
# Sparse squares in general keep it: of the 46 with under 300 houses the error falls from 5.1 to 2.4 m on average, 23 better, 6 worse.
KEEP = (106.7240, 10.7881), (106.7606, 10.7952), (106.7094, 10.8169), (106.6801, 10.8098), (106.8122, 10.8741), (107.4178, 10.5398), (107.4178, 10.5326)


def offsets(osm, src):
    """For each pair of like size within 24 m: number of OSM's house, offset src - osm in metres"""
    from scipy.spatial import cKDTree
    U, V = [], []
    order = np.argsort(src[:, 1])
    src = src[order]
    for lat in np.arange(8.25, 23.75, .25):
        i = np.flatnonzero((osm[:, 1] >= lat) & (osm[:, 1] < lat + .25))
        a, b = np.searchsorted(src[:, 1], [lat - .001, lat + .251])
        if len(i) and b > a:
            k = np.array(scale(lat + .125))
            d, u = pairs(osm[i], src[a:b], cKDTree(src[a:b, :2] * k), k)
            U.append(i[u])
            V.append(d)
    return np.concatenate(U), np.concatenate(V)


def found(u, d, s, group, n):
    """Per group: how many of OSM's houses have a house of like size within NEAR metres when the source is moved by s (one row per pair)"""
    ok = np.unique(u[np.hypot(*(d + s).T) < NEAR])
    return np.bincount(group[ok], minlength=n)


def better(old, new):
    return old >= MORE * new + LEAST


def judge(T, osm, P, mg, test=None):
    """Changes the table T {squares, quarters} in place. P = {source: (u, d)}. test: mask of the houses that may not vote"""
    N = {"squares": 0, "quarters": 0}
    S = {}
    for level, size in (("squares", CELL), ("quarters", CELL / 4)):
        c = np.floor(osm[:, :2] / size + 1e-9).astype(int)
        q, g = np.unique(c, axis=0, return_inverse=True)
        g = g.ravel()
        keys = [f"{a},{b}" for a, b in q.tolist()]
        big = [f"{a // 4},{b // 4}" if level == "quarters" else f"{a},{b}" for a, b in q.tolist()]
        now = [level == "quarters" and T["quarters"].get(k) or T["squares"].get(b) for k, b in zip(keys, big)]
        s = np.array([v[:4] if v else [0, 0, 0, 0] for v in now], float)
        C, z = {}, {}
        for n, x in (("ms", 0), ("gob", 2)):
            u, d = P[n]
            if test is not None:
                m = ~test[u]
                u, d = u[m], d[m]
            C[n] = found(u, d, 0, g, len(q)), found(u, d, s[g[u], x:x + 2], g, len(q))
            z[n] = u, d
        for i in np.flatnonzero(better(*C["ms"]) | better(*C["gob"])):
            if now[i] is None:
                continue
            v = list(now[i])
            if better(C["ms"][0][i], C["ms"][1][i]):
                was, v[0], v[1] = v[:4], 0., 0.
                o = mg.get(tuple(int(t) for t in big[i].split(",")))
                if o and o[2] > CLEAR and not better(C["gob"][0][i], C["gob"][1][i]):  # Google goes along if OSM's houses do not object
                    w = -o[0], -o[1]
                    u, d = z["gob"]
                    m = g[u] == i
                    a = len(set(u[m][np.hypot(*(d[m] + w).T) < NEAR]))
                    if math.dist(w, was[2:4]) > 2 and a >= C["gob"][1][i]:
                        v[2:4] = [round(w[0], 1), round(w[1], 1)]
            if better(C["gob"][0][i], C["gob"][1][i]):
                v[2:4] = [0., 0.]
            if v[:4] != now[i][:4]:
                S[level, keys[i]] = v
                N[level] += 1
        for (l, k), v in S.items():
            if l == level:
                T[l][k] = v
    return N


def main(work, test=False):
    f = Path(work) / "outline_shift.json.gz"
    T = json.loads(gzip.open(f).read())
    D, _ = ways(work)
    osm = load(work, "osm")
    P = {n: offsets(osm, load(work, n)) for n in ("ms", "gob")}
    hold = np.random.default_rng(1).random(len(osm)) < .5 if test else None
    before = json.loads(json.dumps(T))
    print(len(osm), "houses of OSM; changed:", judge(T, osm, P, D["ms", "gob"], hold))
    vote = hold if test else np.ones(len(osm), bool)
    c = np.floor(osm[:, :2] / CELL + 1e-9).astype(int)
    q, g = np.unique(c, axis=0, return_inverse=True)
    g = g.ravel()
    kq = np.floor(osm[:, :2] / CELL * 4 + 1e-9).astype(int)
    for n, x in (("ms", 0), ("gob", 2)):
        u, d = P[n]
        m = vote[u]
        u, d = u[m], d[m]
        R = []
        for t in (None, before, T):
            s = np.zeros((len(osm), 2))
            if t:
                for i in np.unique(u):
                    v = t["quarters"].get(f"{kq[i, 0]},{kq[i, 1]}") or t["squares"].get(f"{c[i, 0]},{c[i, 1]}")
                    s[i] = v[x:x + 2] if v else (0, 0)
            R.append(found(u, d, s[u], g, len(q)))
        print(f"{n:4} houses of OSM found: not moved {R[0].sum()}, table {R[1].sum()}, checked {R[2].sum()}; squares worse than not moved: table {better(R[0], R[1]).sum()}, checked {better(R[0], R[2]).sum()} of {(R[0] + R[1] > 9).sum()}")
    if not test:
        for x, y in KEEP:
            for i in range(math.floor((x - .0036) / CELL * 4), math.floor((x + .0036) / CELL * 4) + 1):
                for j in range(math.floor((y - .0036) / CELL * 4), math.floor((y + .0036) / CELL * 4) + 1):
                    if math.dist(((i + .5) * CELL / 4, (j + .5) * CELL / 4), (x, y)) < .0052:
                        T["quarters"][f"{i},{j}"] = [0., 0., 0., 0., "raster", 0, 0]
        T["checked"] = "outline_referee.py: where OSM's houses find more houses of like size without the shift, there is none"
        o = Path(work) / "outline_shift_checked.json.gz"
        o.write_bytes(gzip.compress(json.dumps(T, separators=(",", ":")).encode(), mtime=0))
        assert Shift(o).at(106.7, 10.8)
        print(o)


if __name__ == "__main__":
    main(sys.argv[1], "--test" in sys.argv)
