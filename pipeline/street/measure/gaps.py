"""Which lanes does OpenStreetMap lack? Looks for them two ways and lists what a person or a photo has to settle.

  uv run --no-project --with numpy --with scipy --with scikit-image --with shapely python -m pipeline.street.measure.gaps OUT.json W S E N --osm osm.sqlite --ms OUTLINES.json [--photos PHOTOS.json]
1. Gaps: long open strips 2 to 12 m wide between rows of outlines, 15 m or longer, that begin at a way and hold none.
2. Tracks: photos [lon, lat, ...] in rows where no way is. Give only photos whose satellite place and computed place agree
   within 5 m; a row that runs beside a way within DRIFT metres is that way's own traffic with a shifted place, and is left out.
A gap is a hint, no lane: it may be a yard, a ditch or a missing house. OUTLINES: [[[lon, lat], ...], ...], already moved to their place."""
import json
import math
import sqlite3
import struct
import sys
from pathlib import Path

import numpy as np

from ...osm_fixes import tags as fixed, ways as added
from .metres import scale

G = .5  # metres a cell
DRIFT = 25  # metres; 154 of 169 rows in the two quarters tried were shifted places of a way beside them


def osm(db, box, m):
    B, R, W, seen = [], [], [], set()
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    q = "select oid,fam,geom,tags from feat where lon between ? and ? and lat between ? and ? and fam in ('building','road','water','railway','park')"
    for oid, fam, g, t in con.execute(q, (box[0] - .006, box[2] + .006, box[1] - .006, box[3] + .006)):
        k = struct.unpack_from("<I", g, 0)[0] if g else 0
        if k not in (1, 2) or (oid, fam) in seen:
            continue
        seen.add((oid, fam))
        n = struct.unpack_from("<I", g, 4)[0]
        v = struct.unpack_from(f"<{2 * n}i", g, 8)
        L = [m((v[2 * i] / 1e7, v[2 * i + 1] / 1e7)) for i in range(n)]
        t = fixed(oid, json.loads(t))
        if fam == "building" and n > 3:
            B.append(L)
        elif fam == "road":
            R.append((oid, t, L))
        elif fam == "water" and n > 1:
            W.append((k == 2 or L[0] == L[-1], L))
    return B, R + [(i, t, [m(p) for p in L]) for i, t, L in added(box)], W


def strips(B, R, W, w, h, least=15.):
    """Centre lines of open strips without a way -> [(metres, width, points, touches a way at the start, at the end)]"""
    from scipy.ndimage import distance_transform_edt, label
    from skimage.draw import line, polygon
    from skimage.morphology import closing, disk, skeletonize
    ny, nx = int(h / G) + 1, int(w / G) + 1
    solid = np.zeros((ny, nx), bool)
    for L in B:
        solid[polygon([p[1] / G for p in L], [p[0] / G for p in L], (ny, nx))] = True
    wet = np.zeros((ny, nx), bool)
    for area, L in W:
        if area:
            wet[polygon([p[1] / G for p in L], [p[0] / G for p in L], (ny, nx))] = True
    solid = closing(solid, disk(2))  # slits under 2 m between two houses are no lane
    road = np.ones((ny, nx), bool)
    for _, t, L in R:
        for a, b in zip(L, L[1:]):
            y, x = line(int(a[1] / G), int(a[0] / G), int(b[1] / G), int(b[0] / G))
            ok = (y >= 0) & (x >= 0) & (y < ny) & (x < nx)
            road[y[ok], x[ok]] = False
    room = distance_transform_edt(~solid) * G
    away = distance_transform_edt(road) * G
    sk = skeletonize((room >= 1) & ~wet) & (room <= 8) & (away > np.maximum(4, room + 1))
    # every connected piece is taken apart into straight runs, so that the slits between houses do not cut a lane
    lab, k = label(sk, np.ones((3, 3), int))
    idx = np.argsort(lab, axis=None, kind="stable")
    cut = np.searchsorted(lab.ravel()[idx], np.arange(1, k + 2))
    rnd, runs, out = np.random.default_rng(0), [], []
    for i in range(k):
        c = idx[cut[i]:cut[i + 1]]
        P = np.stack(np.unravel_index(c, lab.shape)[::-1], 1) * G
        while len(P) * G >= least * .7:
            best = None
            for _ in range(min(300, 20 + len(P))):
                a = P[rnd.integers(len(P))]
                q = P[np.abs(np.hypot(*(P - a).T) - least).argmin()] if rnd.random() < .5 else P[rnd.integers(len(P))]
                d = math.dist(a, q)
                if d < least * .6:
                    continue
                u = (q - a) / d
                on = np.where(np.abs((P - a) @ np.array([-u[1], u[0]])) < 1.5)[0]
                t = (P[on] - a) @ u
                o = np.argsort(t)
                g = np.split(o, np.where(np.diff(t[o]) > 4)[0] + 1)
                g = max(g, key=lambda v: t[v[-1]] - t[v[0]])
                long = float(t[g[-1]] - t[g[0]])
                if best is None or long > best[0]:
                    best = long, on[g]
            if best is None or best[0] < least:
                break
            runs.append((best[0], P[best[1]]))
            P = np.delete(P, best[1], 0)
    # a house with no way within 8 m of any of its walls needs one: it is what tells a lane from a yard
    lone = []
    for L in B:
        q = [(x, y) for x, y in (p for a, b in zip(L, L[1:]) for p in ((a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t) for t in (0, .5))) if 0 <= x < w and 0 <= y < h]
        if q and min(away[int(y / G), int(x / G)] for x, y in q) > 8:
            lone.append(np.array(q))
    for long, P in runs:
        x, y = (P / G).round().astype(int).T
        d = P - P.mean(0)
        u = np.linalg.svd(d, full_matrices=False)[2][0]
        s = d @ u
        r = float(np.median(room[y, x]))
        # houses on both sides along most of it
        nrm = np.array([-u[1], u[0]])
        both = 0
        for q in P[:: max(1, len(P) // 20)]:
            hit = [any(solid[min(ny - 1, max(0, int((q + sg * nrm * z)[1] / G))), min(nx - 1, max(0, int((q + sg * nrm * z)[0] / G)))] for z in np.arange(0, 9, .5)) for sg in (1, -1)]
            both += all(hit)
        if both < .5 * len(P[:: max(1, len(P) // 20)]):
            continue
        e = [P[s.argmin()], P[s.argmax()]]
        near = [float(away[int(p[1] / G), int(p[0] / G)]) for p in e]
        a, b = e
        ab = (b - a) / long
        need = 0
        for q in lone:
            t = np.clip((q - a) @ ab, 0, long)
            need += float(np.hypot(*(q - a - t[:, None] * ab).T).min()) < r + 2
        out.append((long, 2 * r, [tuple(map(float, p)) for p in e], near, need))
    return out


def beside(a, b, R):
    """Does a way run along the line a-b within DRIFT metres, for most of its length?"""
    n = math.dist(a, b)
    u = ((b[0] - a[0]) / n, (b[1] - a[1]) / n)
    P = [(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f) for f in (.1, .3, .5, .7, .9)]
    hit = [False] * len(P)
    for r in R:
        for p, q in zip(r[2], r[2][1:]):
            d = math.dist(p, q)
            if d < .5 or abs((q[0] - p[0]) * u[0] + (q[1] - p[1]) * u[1]) / d < .9:
                continue
            for i, c in enumerate(P):
                t = max(0, min(1, ((c[0] - p[0]) * (q[0] - p[0]) + (c[1] - p[1]) * (q[1] - p[1])) / d / d))
                hit[i] |= math.dist(c, (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)) < DRIFT
    return sum(hit) >= 3


def tracks(photos, R, m, w, h, least=20.):
    """Photos [lon, lat, ...] off every way by more than 9 m, joined within 8 m -> [(length, the two ends, how many)]"""
    from .. import place
    L = place.Lines([r[2] for r in R])
    P = {}
    for q in photos:
        p = m(q)
        if 0 < p[0] < w and 0 < p[1] < h and (L.near(p) or [(99,)])[0][0] > 9:
            P.setdefault((int(p[0] // 8), int(p[1] // 8)), []).append(p)
    out = []
    while P:
        k, v = P.popitem()
        todo, all_ = [k], list(v)
        while todo:
            a, b = todo.pop()
            for c in ((a + i, b + j) for i in (-1, 0, 1) for j in (-1, 0, 1)):
                if c in P:
                    all_ += P.pop(c)
                    todo.append(c)
        A = np.array(all_)
        d = A - A.mean(0)
        s = d @ np.linalg.svd(d, full_matrices=False)[2][0]
        if len(A) >= 4 and s.max() - s.min() > least:
            e = [tuple(map(float, A[s.argmin()])), tuple(map(float, A[s.argmax()]))]
            if not beside(*e, R):
                out.append((float(s.max() - s.min()), e, len(A)))
    return out


def main(a):
    opt = {k: a.pop(a.index(k) + 1) for k in ("--osm", "--ms", "--photos", "--drop") if k in a}
    a = [x for x in a if not x.startswith("--")]
    box = tuple(map(float, a[1:5]))
    k = scale(box[1])
    m = lambda p: ((p[0] - box[0]) * k[0], (p[1] - box[1]) * k[1])
    back = lambda p: [round(box[0] + p[0] / k[0], 6), round(box[1] + p[1] / k[1], 6)]
    w, h = m(box[2:])
    B, R, W = osm(opt["--osm"], box, m)
    B += [[m(p) for p in r] for r in json.loads(Path(opt["--ms"]).read_text())] if "--ms" in opt else []
    if "--drop" in opt:  # how much does it find? take known alleys away and look for them
        gone = [r for r in R if r[1].get("highway") in ("service", "residential", "living_street", "footway") and 25 < sum(math.dist(p, q) for p, q in zip(r[2], r[2][1:])) and all(0 < p[0] < w and 0 < p[1] < h for p in r[2])][:: int(opt["--drop"])]
        ids = {r[0] for r in gone}
        X = strips(B, [r for r in R if r[0] not in ids], W, w, h)
        from .. import place
        L = place.Lines([x[2] for x in X])
        got = [sum((L.near(p) or [(99,)])[0][0] < 4 for p in place.walk(r[2])) / max(1, len(list(place.walk(r[2])))) for r in gone]
        for w0, w1 in ((25, 60), (60, 120), (120, 999)):
            q = [g for g, r in zip(got, gone) if w0 <= sum(math.dist(a, b) for a, b in zip(r[2], r[2][1:])) < w1]
            print(f"  {w0}-{w1} m: {sum(g > .3 for g in q)} of {len(q)}")
        L = place.Lines([x[2] for x in X if x[4] > 1])
        got2 = [sum((L.near(p) or [(99,)])[0][0] < 4 for p in place.walk(r[2])) / max(1, len(list(place.walk(r[2])))) for r in gone]
        print(f"  with two or more houses that need it: {sum(g > .3 for g in got2)} of {len(gone)}, {sum(x[4] > 1 for x in X)} strips")
        print(f"{sum(g > .3 for g in got)} of {len(gone)} alleys taken away are found again; {len(X)} strips in all")
        return 0
    X = [dict(m=round(x[0]), wide=round(x[1], 1), line=[back(p) for p in x[2]], open=[round(n) for n in x[3]], houses=x[4]) for x in strips(B, R, W, w, h)]
    pics = json.loads(Path(opt["--photos"]).read_text()) if "--photos" in opt else []
    T = [dict(m=round(x[0]), line=[back(p) for p in x[1]], photos=x[2]) for x in tracks(pics, R, m, w, h)]
    A = np.array([m(p) for p in pics]).reshape(-1, 2)
    for x in X:  # photos taken inside the strip, clear of the way it begins at
        p, q = (np.array(m(e)) for e in x["line"])
        u = (q - p) / math.dist(p, q)
        t, o = (A - p) @ u, np.abs((A - p) @ np.array([-u[1], u[0]]))
        x["photos"] = int(((o < max(3, x["wide"] / 2)) & (t > 8) & (t < math.dist(p, q) - 3)).sum())
    X = sorted((x for x in X if min(x["open"]) < 14), key=lambda x: (-min(3, x["photos"]), -x["houses"])) + [dict(x, inside=True) for x in X if min(x["open"]) >= 14]
    Path(a[0]).write_text(json.dumps(dict(box=box, strips=X, tracks=T), ensure_ascii=False))
    print(f"{sum('inside' not in x and x['houses'] > 1 for x in X)} strips that begin at a way and serve two or more houses without one ({sum(x['m'] for x in X if 'inside' not in x and x['houses'] > 1)} m)")
    print(f"{sum('inside' not in x for x in X)} strips that begin at a way ({sum(x['m'] for x in X if 'inside' not in x)} m), {sum('inside' in x for x in X)} further in; {sum(x['photos'] > 2 for x in X)} with photos inside; {len(T)} rows of photos away from any way")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
