"""Google's own offset from OpenStreetMap where OSM has no houses: outlines leave the road corridors free, so the shift at which houses and
OSM's roads overlap least, with equal room on both sides, is the one that puts the outlines into OSM's frame.

  uv run --no-project --with numpy --with scipy --with pillow python -m pipeline.road_shift roads WORK --osm osm.sqlite     road pieces -> WORK/roads.npz
  ... houses WORK --raw DIR        Google's outlines by strips of 0.1 degree -> WORK/strips/
  ... all WORK [6]                 every block of 0.02 degree with 60 houses or more -> WORK/roads_fit.json, which outline_shift's `fit` takes in
  ... test WORK --raw DIR [N]      squares whose offset is known from OSM's houses, asked without them"""
import json
import math
import sqlite3
import struct
import sys
import zlib
from pathlib import Path

import numpy as np

from pipeline.outline_shift import CELL, scale

HALF = .01      # degrees from the middle of a window to its side: Google's offset changes over kilometres, not over streets
REACH = 9.       # metres looked at on each side
GROUPS = 6      # the roads in six parts by chance: how far the answer moves when one is left out is its uncertainty
OUT = {"motorway", "motorway_link", "trunk_link", "footway", "steps", "corridor", "construction", "proposed", "raceway", "bridleway", "cycleway"}


def roads(work, db):
    S, G = [], []
    for g, o, t in sqlite3.connect(f"file:{db}?mode=ro", uri=True).execute("select geom, oid, tags from feat where fam='road' and otype='w' and geom is not null"):
        t = json.loads(t or "{}")
        if t.get("highway") in OUT or t.get("tunnel") or t.get("bridge") or t.get("area") == "yes":
            continue
        n = struct.unpack_from("<I", g, 0)[0]
        L = struct.unpack_from(f"<{n}I", g, 4)
        v, i = np.frombuffer(g, "<i4", 2 * sum(L), 4 + 4 * n).reshape(-1, 2), 0
        for k in L:
            p = v[i:i + k]
            i += k
            if k > 1:
                S.append(np.c_[p[:-1], p[1:]])
                G.append(np.full(k - 1, zlib.crc32(str(o).encode()) % GROUPS, np.int8))
    S, G = np.concatenate(S), np.concatenate(G)
    o = np.argsort(S[:, 1])
    np.savez(Path(work) / "roads.npz", s=S[o], g=G[o])
    print(len(o), "road pieces")


def least(H, R, n):
    """Overlap of the houses H, moved by up to n cells each way, with the road strips R (both transformed)"""
    from scipy.fft import irfft2
    return np.roll(irfft2(np.conj(H) * R, s=(R.shape[0], 2 * (R.shape[1] - 1))), (n, n), (0, 1))[:2 * n + 1, :2 * n + 1]


def bottom(W):
    """Where the overlap is least: (east, north) in cells"""
    n = len(W) // 2
    i, j = np.unravel_index(W.argmin(), W.shape)
    if not (0 < i < 2 * n and 0 < j < 2 * n):
        return None
    y, x = np.mgrid[-2:3, -2:3]
    if 1 < i < 2 * n - 1 and 1 < j < 2 * n - 1:  # a bowl through 25 places
        M = np.c_[np.ones(25), x.ravel(), y.ravel(), x.ravel() ** 2, x.ravel() * y.ravel(), y.ravel() ** 2]
        _, b, c, d, e, f = np.linalg.lstsq(M, W[i - 2:i + 3, j - 2:j + 3].ravel(), rcond=None)[0]
        q = 4 * d * f - e * e
        if d > 0 and f > 0 and q > 0:
            u = (e * c - 2 * f * b) / q, (e * b - 2 * d * c) / q
            if max(map(abs, u)) < 2.5:
                return j - n + u[0], i - n + u[1]
    return float(j - n), float(i - n)


def window(P, S, G, c, res=2., blur=2.):
    """P outlines (degrees), S road pieces (degrees), c middle -> (east, north) to ADD to the outlines, its uncertainty (east, north), how clear, houses, road metres"""
    from PIL import Image, ImageDraw
    from scipy.fft import rfft2
    from scipy.ndimage import gaussian_filter
    k = np.array(scale(c[1])) / res
    n = math.ceil(REACH / res)
    N = 2 * int(HALF * k.max() + 20 / res)
    N += -N % 32
    I = Image.new("L", (N, N))
    d = ImageDraw.Draw(I)
    for r in P:
        d.polygon([tuple(v) for v in np.round((r - c) * k + N / 2)], fill=1)
    H = rfft2(np.asarray(I, np.float32))
    W, m = [], np.zeros(2)
    for g in range(GROUPS):
        I = Image.new("L", (N, N))
        d = ImageDraw.Draw(I)
        s = ((S[G == g].reshape(-1, 2) - c) * k).reshape(-1, 4)
        m += np.abs(s[:, 2:] - s[:, :2]).sum(0)
        for l in np.round(s + N / 2):
            d.line([tuple(l[:2]), tuple(l[2:])], fill=1)  # (one cell wide: an even width leans to one side)
        W.append(least(H, rfft2(gaussian_filter(np.asarray(I, np.float32), blur / res)), n))
    A = sum(W)
    b = bottom(A)
    if b is None:
        return None
    J = [bottom(A - w) for w in W]
    if None in J:
        return None
    J = np.array(J)
    e = np.sqrt((GROUPS - 1) / GROUPS * ((J - J.mean(0)) ** 2).sum(0))
    return *(float(v) * res for v in (*b, *e)), float(1 - A.min() / A.mean()), len(P), *(m * res).tolist()


def pieces(Z, c):
    S, G = Z
    a, b = np.searchsorted(S[:, 1], [(c[1] - HALF - .005) * 1e7, (c[1] + HALF + .005) * 1e7])
    s = S[a:b]
    m = (np.maximum(s[:, 0], s[:, 2]) > (c[0] - HALF) * 1e7) & (np.minimum(s[:, 0], s[:, 2]) < (c[0] + HALF) * 1e7)
    return s[m] / 1e7, G[a:b][m]


def strips(job):
    import gzip
    f, out = job
    B, n = {}, 0

    def flush():
        for b, L in B.items():
            v = np.round(np.concatenate(L) * 1e7).astype("<i4")
            Path(out).mkdir(exist_ok=True)
            np.savez(Path(out) / f"{b}_{Path(f).name.split('.')[0]}_{n:08}.npz", v=v, n=np.array([len(x) for x in L], np.int16))
        B.clear()
    with gzip.open(f, "rt") as h:
        h.readline()
        for l in h:
            i = l.find("((")
            if i < 0:
                continue
            v = np.fromstring(l[i + 2:l.find(")", i)].lstrip("(").replace(",", " "), sep=" ").reshape(-1, 2)
            B.setdefault(int(v[0, 1] * 10), []).append(v)
            n += 1
            if n % 1500000 == 0:
                flush()
    flush()
    return Path(f).name, n


def band(job):
    """All blocks of one strip"""
    work, b = job
    f = Path(work) / "strips" / f"fit_{b}.json"  # (kept, so that a stopped run goes on)
    if not f.exists():
        t = f.with_suffix(".part")
        t.write_text(json.dumps(fits(work, b)))
        t.replace(f)
    return json.loads(f.read_text())


def fits(work, b):
    V, L = [], []
    for q in (b - 1, b, b + 1):
        for f in sorted((Path(work) / "strips").glob(f"{q}_*.npz")):
            z = np.load(f)
            v, e = z["v"].astype(float) / 1e7, np.r_[0, np.cumsum(z["n"].astype(int))]
            i = v[e[:-1]]
            k = np.flatnonzero((i[:, 1] > b / 10 - .011) & (i[:, 1] < b / 10 + .111))
            V += [v[e[x]:e[x + 1]] for x in k]
            L.append(i[k])
    if not V:
        return {}
    L = np.concatenate(L)
    o = np.argsort(L[:, 0])
    L, R = L[o], {}
    s = np.load(Path(work) / "roads_s.npy", mmap_mode="r")
    g = np.load(Path(work) / "roads_g.npy", mmap_mode="r")
    lat = np.load(Path(work) / "roads_lat.npy", mmap_mode="r")
    a, e = np.searchsorted(lat, [(b / 10 - .02) * 1e7, (b / 10 + .12) * 1e7])
    s, g = np.array(s[a:e]), np.array(g[a:e])
    for j in range(5 * b, 5 * b + 5):
        for i in np.unique((L[:, 0] * 50).astype(int)).tolist():
            c = np.array([(i + .5) / 50, (j + .5) / 50])
            x0, x1 = np.searchsorted(L[:, 0], [c[0] - HALF, c[0] + HALF])
            k = np.flatnonzero(abs(L[x0:x1, 1] - c[1]) < HALF) + x0
            if len(k) >= 60:
                w = window([V[o[x]] for x in k], *pieces((s, g), c), c)
                if w:
                    R[f"{i},{j}"] = [round(v, 2) for v in w]
    return R


def every(work, n):
    from multiprocessing import Pool
    W = Path(work)
    z = np.load(W / "roads.npz")
    np.save(W / "roads_s.npy", z["s"]), np.save(W / "roads_g.npy", z["g"]), np.save(W / "roads_lat.npy", z["s"][:, 1])
    B = sorted({int(f.name.split("_")[0]) for f in (W / "strips").glob("*.npz")}, key=lambda b: -sum(f.stat().st_size for f in (W / "strips").glob(f"{b}_*.npz")))
    R = {}
    with Pool(n) as p:
        for n, r in enumerate(p.imap_unordered(band, [(work, b) for b in B])):
            R.update(r)
            print(n + 1, "of", len(B), "strips,", len(R), "blocks", flush=True)
    (W / "roads_fit.json").write_text(json.dumps(R))


def test(work, raw, n=400):
    import pickle
    from collections import defaultdict
    from pipeline.notable import outlines
    from pipeline.outline_shift import anchors, ways
    D, _ = ways(work)
    A = {c: v for c, v in anchors(D)[0].items() if isinstance(c[0], int)}
    r = np.random.default_rng(3)
    # (big towns would fill the sample: one square at most out of each block of 0.1 degree, then a second round)
    K = [tuple(c) for c in r.permutation(sorted(A)).tolist()]
    seen, T = defaultdict(int), []
    for lim in (1, 2, 4, 9):
        for c in K:
            if len(T) < n and c not in T and seen[c[0] // 10, c[1] // 10] < lim:
                seen[c[0] // 10, c[1] // 10] += 1
                T.append(c)
    f = Path(work) / f"road_test_{n}.pkl"
    if not f.exists():
        mid = {c: ((c[0] + .5) * CELL, (c[1] + .5) * CELL) for c in T}
        want = defaultdict(list)
        for c, (x, y) in mid.items():
            for i in range(int((x - HALF) * 1000), int((x + HALF) * 1000) + 1):
                for j in range(int((y - HALF) * 1000), int((y + HALF) * 1000) + 1):
                    want[i, j].append(c)
        P = defaultdict(list)
        for g in sorted(Path(raw).glob("game_google_buildings/vn_*.csv.gz")):
            for q, v in outlines(("gob", str(g), want))[1]:
                for c in want[q]:
                    P[c].append(v)
            print(g.name, sum(map(len, P.values())), flush=True)
        f.write_bytes(pickle.dumps(dict(P)))
    P = pickle.loads(f.read_bytes())
    Z = np.load(Path(work) / "roads.npz")
    Z = Z["s"], Z["g"]
    R = []
    for c in T:
        m = np.array([(c[0] + .5) * CELL, (c[1] + .5) * CELL])
        s, g = pieces(Z, m)
        w = window(P.get(c, []), s, g, m) if len(s) > 10 and len(P.get(c, [])) > 50 else None
        R.append((c, A[c], w))
    (Path(work) / "road_test.json").write_text(json.dumps(R))
    Q = np.array([(*a, *w) for _, a, w in R if w])
    print(len(R), "squares,", len(Q), "with an answer; metres off OSM's houses, 50/75/90 %")
    e0, e1 = np.hypot(*Q[:, :2].T), np.hypot(*(Q[:, 2:4] - Q[:, :2]).T)
    for lim in (9, 2, 1, .7, .5, .3):
        k = Q[:, 4:6].max(1) < lim
        if k.sum() > 5:
            print(f"uncertainty under {lim}: {k.sum():4} squares; left alone", *np.percentile(e0[k], (50, 75, 90)).round(1), "; by roads", *np.percentile(e1[k], (50, 75, 90)).round(1), f"; worse by 1 m {np.mean(e1[k] > e0[k] + 1):.0%}; mean miss {(Q[k, 2:4] - Q[k, :2]).mean(0).round(2)}")


def demo():
    r = np.random.default_rng(1)
    c = np.array([106.7, 10.7])
    k = np.array(scale(c[1]))
    S, P = [], []
    for t in np.arange(-900, 901, 150):
        S += [(-900, t, 900, t), (t, -900, t, 900)]
        for u in np.arange(-890, 890, 12):
            for o in (-1, 1):
                w = r.uniform(5, 14)
                for q in ([(u, t + o * r.uniform(4, 6)), (u + 9, t + o * 5), (u + 9, t + o * (5 + w)), (u, t + o * (5 + w))],):
                    if abs((u + 75) % 150 - 75) > 18:
                        P += [np.array(q), np.array(q)[:, ::-1]]
    add = np.array([-3.2, 1.7])
    v = window([c + (p - add) / k for p in P], (np.array(S, float).reshape(-1, 2) / k + c).reshape(-1, 4), np.arange(len(S)) % GROUPS, c)
    assert math.dist(v[:2], add) < .4 and max(v[2:4]) < .5, v


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a:
        demo()
    elif a[0] == "roads":
        roads(a[1], a[a.index("--osm") + 1])
    elif a[0] == "houses":
        for f in sorted((Path(a[a.index("--raw") + 1]) / "game_google_buildings").glob("vn_*.csv.gz")):
            print(*strips((str(f), str(Path(a[1]) / "strips"))), flush=True)
    elif a[0] == "all":
        every(a[1], int(a[2]) if len(a) > 2 else 6)
    elif a[0] == "test":
        test(a[1], a[a.index("--raw") + 1], int(a[-1]) if a[-1].isdigit() else 400)
