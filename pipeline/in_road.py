"""Houses that still stand in a carriageway after the shift: a list by province, nothing is moved one by one.

  uv run --no-project --with numpy --with scipy --with shapely python -m pipeline.in_road WORK osm.sqlite OUT.json [processes]

A house counts when the axis of a road for cars runs through it more than DEEP metres inside its wall. Google's outlines (they cover the
whole country; WORK/strips, road_shift.py) with the shift of their square. Tunnels, bridges, covered ways and service ways do not count."""
import json
import math
import struct
import sqlite3
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from pipeline.outline_shift import Shift, scale

DEEP = 1.
CARS = {"trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street"} | {k + "_link" for k in ("trunk", "primary", "secondary", "tertiary")}


def find(V, R, k, shift):
    """V outlines (degrees), R road lines (degrees), k metres a degree -> [(road, metres of axis inside, area, east, north, tied)] with the houses' numbers"""
    import shapely
    L, M = [], []
    for i, v in enumerate(V):
        t = shift.at(*v[0])
        L.append((v + np.array(t[2:4]) / k) * k)
        M.append(t)
    P = shapely.buffer(shapely.polygons([shapely.linearrings(v if len(v) > 3 else np.r_[v, v[:1]]) for v in L]), -DEEP)
    T = shapely.STRtree(P)
    W = [shapely.LineString(r * k) for r in R]
    a, b = T.query(W, predicate="intersects")
    n = shapely.length(shapely.intersection(np.array(W, object)[a], P[b]))
    best = {}
    for r, h, m in zip(a, b, n):
        if m > 1 and m > best.get(h, (0, 0))[1]:
            best[int(h)] = (int(r), float(m))
    return {h: (r, round(m, 1), M[h][5]) for h, (r, m) in best.items()}


def band(job):
    work, b, R = job
    S = Shift(Path(work) / "outline_shift.json.gz")
    k, out, n = np.array(scale(b / 10 + .05)), [], Counter()
    V = []
    for f in sorted((Path(work) / "strips").glob(f"{b}_*.npz")):
        z = np.load(f)
        v, e = z["v"] / 1e7, np.r_[0, np.cumsum(z["n"].astype(int))]
        V += [v[i:j] for i, j in zip(e, e[1:]) if j - i > 2]
    if V and R:
        for h, (r, m, tied) in find(V, [r[0] for r in R], k, S).items():
            c = V[h].mean(0)
            out.append((R[r][1], round(float(c[0]), 6), round(float(c[1]), 6), R[r][2], R[r][3], m, tied))
    n["houses"] = len(V)
    return out, n


def main(work, db, dest, n=6):
    from multiprocessing import Pool
    c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    names = [p[1] for p in json.loads(c.execute("select v from meta where k='provinces'").fetchone()[0])]
    R = defaultdict(list)
    for prov, oid, g, t in c.execute("select prov,oid,geom,tags from feat where fam='road' and otype='w' and geom is not null"):
        t = json.loads(t or "{}")
        if t.get("highway") not in CARS or t.get("tunnel") or t.get("bridge") or t.get("covered") or t.get("area") == "yes":
            continue
        m = struct.unpack_from("<I", g, 0)[0]
        i = 4 + 4 * m
        for q in struct.unpack_from(f"<{m}I", g, 4):
            v = np.frombuffer(g, "<i4", 2 * q, i).reshape(-1, 2) / 1e7
            i += 8 * q
            if q > 1:
                for b in range(math.floor(v[:, 1].min() * 10 - .001), math.floor(v[:, 1].max() * 10 + .001) + 1):
                    R[b].append((v, prov, oid, t["highway"]))
    print("roads read", flush=True)
    B = sorted({int(f.name.split("_")[0]) for f in (Path(work) / "strips").glob("*.npz")})
    P, N = defaultdict(list), Counter()
    with Pool(n) as p:
        for out, m in p.imap_unordered(band, [(work, b, R.get(b, [])) for b in B]):
            N += m
            for prov, *r in out:
                P[names[prov - 1] if prov else "outside"].append(r)
    W = {k: dict(houses=len(v), by_road=dict(Counter(r[3] for r in v).most_common()), tied=dict(Counter(r[5] for r in v)), list=sorted(v, key=lambda r: -r[4])) for k, v in sorted(P.items(), key=lambda t: -len(t[1]))}
    Path(dest).write_text(json.dumps(dict(what="[east, north, way, road class, metres of the road's axis inside the house, tied (outline_shift.py)]", all=N["houses"], provinces=W), ensure_ascii=False, separators=(",", ":")))
    for k, v in W.items():
        print(f"{k:24}{v['houses']:8}", v["by_road"])
    n = sum(v["houses"] for v in W.values())
    print(n, "of", N["houses"], f"houses, {n / max(N['houses'], 1):.2%}")


def demo():
    k = np.array(scale(10.7))
    box = lambda x, y, a=8.: np.array([[0, 0], [a, 0], [a, a], [0, a]]) / k + np.array([106.7, 10.7]) + np.array([x, y]) / k
    S = type("S", (), {"at": lambda *_: [0, 0, 3., 0, "sure", 1, 1.3]})()
    R = [np.array([[106.7, 10.69], [106.7, 10.71]]) + np.array([5., 0]) / k]
    v = find([box(0, 0), box(-9.5, 0), box(20, 0), box(-4.5, 30)], R, k, S)
    assert set(v) == {0, 3} and abs(v[0][1] - 6) < .1, v  # (3 m of shift: one stays in the road, one leaves its edge free, one far off, one is moved into it)


if __name__ == "__main__":
    a = sys.argv[1:]
    main(*a[:3], *(int(v) for v in a[3:4])) if a else demo()
