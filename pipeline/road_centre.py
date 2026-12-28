"""Road lines laid into the gap between the houses where the map drew them through houses: a layer beside OSM, every change marked "suy đoán".

  uv run --no-project --with numpy --with scipy --with shapely --with opencv-python-headless python -m pipeline.road_centre run osm.sqlite PROVINCE POINTS TRACKS.npz OUT.json.gz [processes] [--blind | --half] [--every]

POINTS: folder of outline_shift.py (outline_shift.json.gz, strips/). A piece of road (from junction to junction) moves only if its line runs through
houses and drives with a camera, in two halves that agree, show that it lies more than NEAR metres beside it. A free strip between houses alone
moves nothing: tested blind it made 37 % of the pieces worse, and no width or evenness of the strip sorted those out. All points of
the network move together (least squares), so junctions stay joined. No road may cross a house that it did not cross before: such pieces go back.
A dead end that runs into a house is cut before its wall. --blind: the drives decide nothing, half of them measure the error before and after;
--half: one half decides, the other half measures. --every: also the strips, for the test."""
import gzip
import json
import math
import sqlite3
import struct
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from pipeline.in_road import CARS, DEEP
from pipeline.outline_shift import Shift, scale

NEAR = 2.       # a strip closer than this is within the outlines' own error: not proved, not moved
SIDE = 9.       # looked at on each side
STEP, BIN, PX = 3., .5, .25
AGREE = 1.      # the two halves of the drives lie at most this far apart, or they prove nothing
SPAN = 10.      # points of the network at most this far apart
E = np.arange(-15, 15 + BIN / 2, BIN)
IN = np.abs(E) <= SIDE


def along(P, step):
    """Points every `step` metres on a line and the unit direction at each"""
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
    q = np.linspace(0, s[-1], max(2, int(round(s[-1] / step)) + 1))
    X = np.c_[np.interp(q, s, P[:, 0]), np.interp(q, s, P[:, 1])]
    a, b = np.clip(q - 4, 0, s[-1]), np.clip(q + 4, 0, s[-1])
    d = np.c_[np.interp(b, s, P[:, 0]) - np.interp(a, s, P[:, 0]), np.interp(b, s, P[:, 1]) - np.interp(a, s, P[:, 1])]
    return X, d / np.maximum(np.hypot(*d.T), 1e-9)[:, None], q


def path(C):
    """Cheapest way through the bins, at most one bin sideways a sample"""
    n, m = C.shape
    D, B = C[0].copy(), np.zeros((n, m), np.int8)
    for i in range(1, n):
        A = np.stack([D, np.r_[np.inf, D[:-1]] + .15, np.r_[D[1:], np.inf] + .15])
        B[i] = A.argmin(0)
        D = A.min(0) + C[i]
    j = [int(D.argmin())]
    for i in range(n - 1, 0, -1):
        j.append(j[-1] + (0, -1, 1)[B[i][j[-1]]])
    return np.array(j[::-1]), float(D.min())


def look(P, houses, others, track=None, dead=(False, False)):
    """P the piece in metres; rings of houses; other roads' lines -> dict(state, e: metres to the left at each sample, q)"""
    import cv2
    X, d, q = along(P, STEP)
    nrm = np.c_[-d[:, 1], d[:, 0]]
    lo = X.min(0) - 20
    size = np.ceil((X.max(0) + 20 - lo) / PX).astype(int)
    if size.max() > 12000:
        return dict(state="too long")
    M = np.full(size[::-1], 255, np.uint8)
    for h in houses:
        cv2.fillPoly(M, [np.round((h - lo) / PX).astype(np.int32)], 0)  # one by one: overlapping outlines in one call would cancel out
    free = cv2.distanceTransform(M, cv2.DIST_L2, 3) * PX
    pts = X[:, None] + nrm[:, None] * E[None, :, None]
    ix = np.round((pts - lo) / PX).astype(int)
    at = lambda G: G[np.clip(ix[..., 1], 0, G.shape[0] - 1), np.clip(ix[..., 0], 0, G.shape[1] - 1)]
    F = at(free)
    zero = len(E) // 2
    hit = F[:, zero] < .3
    a, b = 0, len(q)
    while dead[1] and b > 1 and hit[b - 1]:
        b -= 1
    while dead[0] and a < b - 1 and hit[a]:
        a += 1
    cut = (float(q[a]) if a else 0., float(q[-1] - q[b - 1]) if b < len(q) else 0.)
    if not hit[a:b].any():
        return dict(state="clear", cut=cut)
    O = np.zeros_like(F, bool)
    if others:
        G = np.full(size[::-1], 255, np.uint8)
        cv2.polylines(G, [np.round((o - lo) / PX).astype(np.int32) for o in others], False, 0)
        O = at(cv2.distanceTransform(G, cv2.DIST_L2, 3)) * PX < 2.5
        O[(q < 15) | (q > q[-1] - 15)] = False
        O[:, abs(E) < 1.1] = False
    C = np.where(F < .3, 4., np.clip(1.5 - F, 0, 1.5)) + .03 * np.abs(E) + 3. * O
    if track is not None:
        C = C + .5 * np.minimum(np.abs(E[None] - track), 4)
    C = C[a:b][:, IN]
    n = b - a
    if n < 3:
        return dict(state="short", cut=cut)
    j, _ = path(C)
    f, row = F[a:b][:, IN], np.arange(n)
    if np.mean((f[row, j] < .3) | O[a:b][:, IN][row, j]) > .05:
        return dict(state="no strip", cut=cut)
    if track is None:
        C2 = C.copy()
        C2[np.abs(np.arange(C.shape[1])[None] - j[:, None]) <= 3 / BIN] = 50
        j2, _ = path(C2)
        if np.mean((f[row, j2] < .3) | (C2[row, j2] > 3)) <= .1:
            return dict(state="two strips", cut=cut)
    # the middle between the walls
    e, both, wide, j = [], 0, [], j + int(np.flatnonzero(IN)[0])
    for i, k in enumerate(j):
        w = F[a + i] < .3
        l, r = np.flatnonzero(w[:k][::-1]), np.flatnonzero(w[k + 1:])
        l, r = (l[0] + 1) * BIN if len(l) else 99., (r[0] + 1) * BIN if len(r) else 99.
        x = E[k]
        if l + r <= 12:
            x, both = x + (r - l) / 2, both + 1
            wide.append(l + r)
        elif track is not None:
            x = track
        elif min(l, r) < 3:
            x += 3 - l if l < r else r - 3
        e.append(x)
    e = np.array(e)
    e = np.array([np.median(e[max(0, i - 3):i + 4]) for i in range(n)])
    e = np.convolve(np.pad(e, 2, "edge"), np.ones(5) / 5, "valid")
    m = float(np.median(np.abs(e)))
    return dict(state="moved" if m > NEAR else "near", e=np.interp(q, q[a:b], e), q=q, m=m, walls=both / n, width=float(np.median(wide)) if wide else None, uneven=float(np.percentile(wide, 90) - np.percentile(wide, 10)) if wide else None, cut=cut)


def rings(points, b, x0, x1):
    """Google's outlines of a strip of latitude and its neighbours' edges, shifted, in degrees"""
    S = Shift(Path(points) / "outline_shift.json.gz")
    k, V = np.array(scale(b / 10 + .05)), []
    for c in (b - 1, b, b + 1):
        for f in sorted((Path(points) / "strips").glob(f"{c}_*.npz")):
            z = np.load(f)
            v, e = z["v"] / 1e7, np.r_[0, np.cumsum(z["n"].astype(int))]
            if not len(v):
                continue
            h = v[np.minimum(e[:-1], len(v) - 1)]
            for i in np.flatnonzero((h[:, 0] > x0 - .003) & (h[:, 0] < x1 + .003) & (h[:, 1] > b / 10 - .004) & (h[:, 1] < b / 10 + .104)):
                r = v[e[i]:e[i + 1]]
                if len(r) > 2:
                    V.append(r + np.array(S.at(*r[0])[2:4]) / k)
    return V, k


def drives(P, at, head, seq):
    """Where people drove beside the piece: (metres to the left, drives, how far they disagree, both ways) or None"""
    X, d, _ = along(P, 1.)
    if not len(at) or len(at) * len(X) > 2e7:
        return None
    D = np.hypot(*(at[:, None] - X[None]).transpose(2, 0, 1))
    i = D.argmin(1)
    r = at - X[i]
    off = d[i, 0] * r[:, 1] - d[i, 1] * r[:, 0]
    c = (d[i] * head).sum(1)
    ok = (np.abs(c) > .9) & (D.min(1) < SIDE) & (np.abs((r * d[i]).sum(1)) < 1.5)
    G = defaultdict(list)
    for s, o, u in zip(seq[ok], off[ok], c[ok] > 0):
        G[int(s), bool(u)].append(o)
    G = {k: float(np.median(v)) for k, v in G.items() if len(v) > 2}
    n = len({k[0] for k in G})
    if n < 2:
        return None
    fw, bw = [v for k, v in G.items() if k[1]], [v for k, v in G.items() if not k[1]]
    v = np.r_[fw, bw]
    m = (np.median(fw) + np.median(bw)) / 2 if fw and bw else np.median(v)
    return float(m), n, float(np.median(np.abs(v - np.median(v)))), bool(fw and bw)


def agreed(P, at, head, seq):
    """The drives in two halves that know nothing of each other: what they say, and how far apart they lie, or (None, None)"""
    h = [drives(P, at[seq // 2 % 2 == i], head[seq // 2 % 2 == i], seq[seq // 2 % 2 == i]) for i in (0, 1)]
    return drives(P, at, head, seq), abs(h[0][0] - h[1][0]) if h[0] and h[1] else None


def band(job):
    import shapely
    points, b, J, (at, head, seq), blind = job
    V, k = rings(points, b, min(p[1][:, 0].min() for p in J), max(p[1][:, 0].max() for p in J))
    if not V:
        return []
    V = [v * k for v in V]
    H = shapely.STRtree(shapely.polygons([shapely.linearrings(np.r_[v, v[:1]]) for v in V]))
    L = [shapely.LineString(p[1] * k) for p in J]
    R = shapely.STRtree(L)
    at = at * k
    T = shapely.STRtree(shapely.points(at)) if len(at) else None
    shift, out = Shift(Path(points) / "outline_shift.json.gz"), []
    for i, (n, P, car, dead) in enumerate(J):
        if not car or L[i].length < 12 or not len(H.query(L[i], predicate="intersects")):
            continue
        P, tr, judge = P * k, None, None
        if T is not None:
            t = T.query(L[i], predicate="dwithin", distance=SIDE)
            u = t[seq[t] % 2 == 1] if blind else t  # the test: the odd drives may decide (--half) or nothing does, the even ones judge
            tr = agreed(P, at[u], head[u], seq[u]) if blind != True else None
            judge = agreed(P, at[t[seq[t] % 2 == 0]], head[t[seq[t] % 2 == 0]], seq[t[seq[t] % 2 == 0]]) if blind else None
        ok = tr is not None and tr[0] is not None and tr[0][2] < 1.5 and tr[1] is not None and tr[1] <= AGREE
        tr = tr and tr[0]
        r = look(P, [V[j] for j in H.query(L[i], predicate="dwithin", distance=20.)], [J[j][1] * k for j in R.query(L[i], predicate="dwithin", distance=12.) if j != i], tr[0] if ok else None, dead)
        c = J[i][1].mean(0)
        r.update(n=n, tied=int(shift.at(*c)[5]), length=float(L[i].length), track=tr, judge=judge, by="drives" if ok else "strip")
        out.append(r)
    return out


def network(db, prov):
    """Ways of a province: (id, points in 1e-7 degree, a road for cars that may move, stays, class); how often each point is used"""
    c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    names = [p[1] for p in json.loads(c.execute("select v from meta where k='provinces'").fetchone()[0])]
    W, use = [], Counter()
    for oid, g, t in c.execute("select oid,geom,tags from feat where fam='road' and otype='w' and geom is not null and prov=?", (names.index(prov) + 1,)):
        t = json.loads(t or "{}")
        m = struct.unpack_from("<I", g, 0)[0]
        i = 4 + 4 * m
        for q in struct.unpack_from(f"<{m}I", g, 4):
            v = np.frombuffer(g, "<i4", 2 * q, i).reshape(-1, 2)
            i += 8 * q
            if q > 1 and t.get("area") != "yes":
                fixed = bool(t.get("tunnel") or t.get("bridge") or t.get("covered") or t.get("highway") in ("motorway", "motorway_link"))
                W.append((oid, v, t.get("highway") in CARS and not fixed, fixed, t.get("highway")))
                use.update(map(tuple, v.tolist()))
    return W, use


def cross_job(job):
    """[(number, line in degrees)] of a strip -> {number: houses its line runs through}"""
    import shapely
    points, b, L = job
    if not L:
        return {}
    V, k = rings(points, b, min(p[:, 0].min() for _, p in L), max(p[:, 0].max() for _, p in L))
    if not V:
        return {}
    P = shapely.buffer(shapely.polygons([shapely.linearrings(np.r_[v, v[:1]] * k) for v in V]), -DEEP)
    a, h = shapely.STRtree(P).query([shapely.LineString(p * k) for _, p in L], predicate="intersects")
    O = defaultdict(set)
    for i, j in zip(a, h):
        O[L[i][0]].add(tuple(np.round(V[j][0], 6)))
    return dict(O)


def solve(N, I, J, w, ev, hold):
    """Moves of N points: neighbours (I, J, w) move alike; ev = (point, normal, metres, weight); hold = weight with which a point stays"""
    from scipy.sparse import bmat, coo_matrix, diags
    from scipy.sparse.linalg import cg
    p, n, e, u = ev
    A = coo_matrix((np.r_[hold, w, w, -w, -w], (np.r_[np.arange(N), I, J, I, J], np.r_[np.arange(N), I, J, J, I])), (N, N))
    X, Y, XY = (coo_matrix((u * a, (p, p)), (N, N)) for a in (n[:, 0] ** 2, n[:, 1] ** 2, n[:, 0] * n[:, 1]))
    M = bmat([[A + X, XY], [XY, A + Y]]).tocsr()
    B = np.r_[np.bincount(p, u * e * n[:, 0], N), np.bincount(p, u * e * n[:, 1], N)]
    x, _ = cg(M, B, rtol=1e-5, maxiter=4000, M=diags(1 / M.diagonal()))
    return np.c_[x[:N], x[N:]]


def normals(X):
    d = np.gradient(X, axis=0) if len(X) > 2 else np.repeat(X[1:] - X[:1], 2, 0)
    d = d / np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    return np.c_[-d[:, 1], d[:, 0]]


def run(db, prov, points, tracks, dest, n=5, blind=False, every=False):
    from multiprocessing import Pool
    W, use = network(db, prov)
    num, xy, ways, pieces = {}, [], [], []
    for w, (oid, v, car, fixed, cl) in enumerate(W):
        k = np.array(scale(v[0, 1] / 1e7)) / 1e7
        ids, mark, prev, L = [], [], None, list(map(tuple, v.tolist()))
        for i, p in enumerate(L):
            if prev is not None:
                m = int(math.dist(np.array(prev) * k, np.array(p) * k) // SPAN)
                for t in range(1, m + 1):
                    ids.append(len(xy))
                    xy.append((prev[0] + (p[0] - prev[0]) * t / (m + 1), prev[1] + (p[1] - prev[1]) * t / (m + 1)))
            if p not in num:
                num[p] = len(xy)
                xy.append(p)
            if i in (0, len(L) - 1) or use[p] > 1:
                mark.append(len(ids))
            ids.append(num[p])
            prev = p
        ways.append(ids)
        for a, b in zip(mark, mark[1:]):
            pieces.append((w, ids[a:b + 1], car, (a == 0 and use[L[0]] == 1, b == len(ids) - 1 and use[L[-1]] == 1)))
    xy = np.array(xy, float) / 1e7
    print(len(W), "ways", len(xy), "points", len(pieces), "pieces", flush=True)
    z = np.load(tracks)
    at, seq = z["at"], z["seq"]
    P = at * np.array(scale(at[:, 1].mean() if len(at) else 10.))
    s1, s0 = np.r_[seq[1:], -1] == seq, np.r_[-1, seq[:-1]] == seq
    hd = np.where(s1[:, None], np.roll(P, -1, 0), P) - np.where(s0[:, None], np.roll(P, 1, 0), P)
    m = np.hypot(*hd.T)
    hd = np.where((m > .5) & (m < 60), 1, 0)[:, None] * hd / np.maximum(m, 1e-6)[:, None]
    B = defaultdict(list)
    for i, (w, ids, car, dead) in enumerate(pieces):
        B[math.floor(xy[ids[0]][1] * 10)].append(i)
    jobs = []
    for b, q in sorted(B.items(), key=lambda t: -len(t[1])):
        m = (at[:, 1] > b / 10 - .001) & (at[:, 1] < b / 10 + .101)
        jobs.append((points, b, [(i, xy[pieces[i][1]], *pieces[i][2:]) for i in q], (at[m], hd[m], seq[m]), blind))
    I, J = (np.concatenate([np.array(x[a:b]) for x in ways]) for a, b in ((None, -1), (1, None)))
    ks = np.array([scale(y) for y in np.arange(8, 24, .1)])
    K = ks[np.clip(np.round((xy[:, 1] - 8) * 10).astype(int), 0, len(ks) - 1)]
    w = 10 / np.maximum(np.hypot(*((xy[I] - xy[J]) * K[I]).T), 1.)
    with Pool(n) as p:
        R = [r for o in p.imap_unordered(band, jobs) for r in o]
        print("pieces through houses", len(R), dict(Counter(r["state"] for r in R)), flush=True)
        for r in R:
            if r["state"] == "moved" and r["by"] != "drives" and not every:
                r["state"] = "not sure"
        M = {r["n"]: r for r in R if r["state"] == "moved"}

        def through(line, which):
            o = {}
            for r in p.imap_unordered(cross_job, [(points, b, [(i, line[pieces[i][1]]) for i in q if i in which]) for b, q in B.items()]):
                o.update(r)
            return o
        car = {i for i, q in enumerate(pieces) if q[2]}
        old, own, froze, pin = through(xy, car), defaultdict(set), set(), set()
        for i, (_, ids, _, _) in enumerate(pieces):
            own[ids[0]].add(i)
            own[ids[-1]].add(i)
        for turn in range(20):
            Q, hold = [], np.full(len(xy), .003)
            for i, (wy, ids, c, _) in enumerate(pieces):
                if W[wy][3] or i in pin:
                    hold[ids] = 100
                if c:
                    X, r = xy[ids] * K[ids[0]], M.get(i)
                    s = np.r_[0, np.cumsum(np.hypot(*np.diff(X, axis=0).T))]
                    Q.append((np.array(ids), normals(X), np.interp(s, r["q"], r["e"]) if r else np.zeros(len(ids)), np.full(len(ids), 1. if r else 5. if i in froze else .5)))
            mv = solve(len(xy), I, J, w, tuple(map(np.concatenate, zip(*Q))), hold)
            mv[np.hypot(*mv.T) < .15] = 0
            new = xy + mv / K
            bad = {i for i, h in through(new, {i for i in car if np.abs(mv[pieces[i][1]]).max() > 0}).items() if h - old.get(i, set())}
            print("turn", turn, "moved", len(M), "cross a new house", len(bad), flush=True)
            if not bad:
                break
            for i in bad:  # it goes back; if it was only pulled along, what pulled at its ends goes back
                pin |= {i} & froze  # the second time it does not move at all
                froze.add(i)
                for j in {i} if i in M and turn < 6 else {i} | own[pieces[i][1][0]] | own[pieces[i][1][-1]]:
                    M.pop(j, None)
        else:
            sys.exit("some pieces still cross a new house: nothing written")
    for r in R:
        r["final"] = "moved" if r["n"] in M else "went back" if r["state"] == "moved" else r["state"]
    print(dict(Counter(r["final"] for r in R)))
    if blind:
        test(R, pieces, xy, mv, K, dest)
    else:
        write(dest, W, ways, pieces, xy, new, mv, {r["n"]: r for r in R}, M, prov)


def test(R, pieces, xy, mv, K, dest):
    """The axis against drives that decided nothing, before and after; how well two halves of the drives agree is the floor of the test"""
    T = []
    for r in R:
        h = r["judge"]
        if not h or not h[0] or h[0][2] >= 1.5:
            continue
        ids = pieces[r["n"]][1]
        m = float(np.median((normals(xy[ids] * K[ids[0]]) * mv[ids]).sum(1)))
        T.append(dict(final=r["final"], by=r["by"], before=abs(h[0][0]), after=abs(h[0][0] - m), floor=h[1], drives=h[0][1], both=h[0][3], **{k: r.get(k) for k in ("walls", "m", "tied", "width", "uneven", "length")}, at=xy[ids].mean(0).round(6).tolist()))
    Path(str(dest) + ".test.json").write_text(json.dumps(T))
    q = lambda v: np.percentile(v, [50, 75, 90]).round(2).tolist()
    for name in ("moved", "not sure", "near", "two strips", "no strip", "went back"):
        for by in ("strip", "drives"):
            V = [t for t in T if t["final"] == name and t["by"] == by]
            if len(V) > 4:
                a, b, f = (np.array([t[k] for t in V if t[k] is not None]) for k in ("before", "after", "floor"))
                w = (b > a + .5) & np.array([t["floor"] is not None and t["floor"] < b[i] and t["floor"] < b[i] - a[i] for i, t in enumerate(V)])
                print(f"{name:11} by {by}: {len(V)} pieces, error at 50/75/90 % before {q(a)} after {q(b)}, halves of the drives differ {q(f) if len(f) > 4 else ''}; better by 0.5 m {np.mean(b < a - .5):.0%}, worse {np.mean(b > a + .5):.0%}, beyond what the judges themselves differ {np.mean(w):.0%}")


def write(dest, W, ways, pieces, xy, new, mv, by, M, prov):
    import shapely
    out, P, sizes = {}, defaultdict(list), []
    for i, p in enumerate(pieces):
        P[p[0]].append(i)
    for w, L in P.items():
        ids, ch, cuts = ways[w], [], [0., 0.]
        for i in L:
            r = by.get(i)
            if r and i in M:
                ch.append(dict(why="ảnh chụp dọc đường cho thấy đường chạy ở đây" if r["by"] == "drives" else "dải trống giữa hai dãy nhà", metres=round(r["m"], 1), **(dict(drives=r["track"][1]) if r["by"] == "drives" else {})))
                sizes.append(r["m"])
            for s in (0, 1):
                if r and pieces[i][3][s] and r.get("cut", (0, 0))[s]:
                    cuts[s] = r["cut"][s] + .5
        far = float(np.hypot(*mv[ids].T).max())
        if not ch and far > .5:
            ch.append(dict(why="theo ngã rẽ của đường bên cạnh", metres=round(far, 1)))
        k = np.array(scale(xy[ids[0]][1]))
        Q = new[ids] * k
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(Q, axis=0).T))]
        cuts = [c if 0 < c <= 25 and s[-1] - sum(cuts) > 10 else 0. for c in cuts]
        ch += [dict(why="đường cụt: dừng trước nhà cuối", metres=round(c, 1)) for c in cuts if c]
        if not ch:
            continue
        a, b = cuts[0], s[-1] - cuts[1]
        t = np.r_[a, s[(s > a) & (s < b)], b]
        g = shapely.LineString(np.c_[np.interp(t, s, Q[:, 0]), np.interp(t, s, Q[:, 1])])
        joint = {tuple(np.round(Q[ids.index(pieces[i][1][x])], 3)) for i in L for x in (0, -1)}
        g = [p for p in shapely.get_coordinates(g)]
        keep, i0 = [], 0  # thinned between the junctions, never at one
        for i in range(1, len(g)):
            if i == len(g) - 1 or tuple(np.round(g[i], 3)) in joint:
                keep += list(shapely.get_coordinates(shapely.LineString(g[i0:i + 1]).simplify(.1)))[:-1]
                i0 = i
        keep.append(g[-1])
        out.setdefault(str(W[w][0]), []).append(dict(state="suy đoán", road=W[w][4], changes=ch, line=np.round(np.array(keep) / k, 7).tolist(), osm=(W[w][1] / 1e7).round(7).tolist()))
    near = sorted({W[pieces[n][0]][0] for n, r in by.items() if r["final"] in ("near", "two strips", "no strip", "not sure", "went back")})
    with gzip.open(dest, "wt") as f:
        json.dump(dict(what="road lines moved into the gap between houses: derived, never measured; `osm` is the line as mapped", province=prov, ways=out, not_proved=near), f, ensure_ascii=False, separators=(",", ":"))
    print(len(out), "ways changed", dict(Counter(c["why"] for v in out.values() for x in v for c in x["changes"])), len(near), "ways not proved; moves at 50/75/90 %", np.percentile(sizes, [50, 75, 90]).round(1) if sizes else "")


def demo():
    row = lambda y, n=12: [np.array([[x, y], [x + 7.5, y], [x + 7.5, y + 10], [x, y + 10]], float) for x in np.arange(0, n * 8, 8)]
    A = row(0) + row(-14)  # a lane 4 m wide between y = -4 and 0
    H = A + row(10.1)
    r = look(np.array([[0, 3.], [96, 3.]]), H, [])
    assert r["state"] == "moved" and abs(np.median(r["e"]) + 5) < .4, r
    assert look(np.array([[0, -2.], [96, -2.]]), H, [])["state"] == "clear"
    assert look(np.array([[0, -.1], [96, -.1]]), H, [])["state"] == "near"
    assert look(np.array([[0, 5.], [96, 5.]]), A + row(14), [])["state"] == "two strips"  # as near to one lane as to the other
    r = look(np.array([[0, 5.], [96, 5.]]), A + row(14), [], track=-6.)
    assert r["state"] == "moved" and abs(np.median(r["e"]) + 7) < .4, r
    assert look(np.array([[0, 3.], [96, 3.]]), H, [np.array([[0, -2.], [96, -2.]])])["state"] == "no strip"  # that lane has its own line
    r = look(np.array([[-60, 5.], [5, 5.]]), row(0), [], dead=(False, True))
    assert r["state"] == "clear" and 3 < r["cut"][1] < 8, r
    m = solve(4, np.array([0, 1, 2]), np.array([1, 2, 3]), np.ones(3), (np.array([0]), np.array([[0., 1.]]), np.array([4.]), np.array([100.])), np.array([.003, .003, .003, 100.]))
    assert abs(m[0, 1] - 4) < .1 and abs(m[3, 1]) < .1 and abs(m[:, 0]).max() < 1e-6, m


if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if x not in ("--blind", "--half", "--every")]
    run(*a[1:6], *(int(v) for v in a[6:7]), blind="half" if "--half" in sys.argv else "--blind" in sys.argv, every="--every" in sys.argv) if a[:1] == ["run"] else demo()
