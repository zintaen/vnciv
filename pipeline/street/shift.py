"""street shift STREET.json PHOTOS.json [--drivers]: does the whole survey stand beside its true place?
The survey takes its place from the cameras' satellite positions and then from the map's outlines, so neither may prove it.
What is left over: the raw satellite positions of ALL sessions of the quarter, other days, devices and people.
1. They say how far each road runs beside the line of OpenStreetMap (after one common offset of the quarter).
2. The survey says the same for its own carriageway and for the mouths of the side streets.
The difference, solved from streets of several directions, is the shift. One vector moves the whole street; nothing is bent.
PHOTOS: [{id, sequence, captured_at, geometry}] of Mapillary for the box round the street, 400 m to each side. Standard library only."""
import json
import math
import random
import sys
from pathlib import Path

from .measure.metres import scale
from .place import Lines, median, ways

HERE = Path(__file__).parent
FAST = 2.0  # m/s: slower is a walker, on the footpath and so on one side


def lsq(R, n):
    """Rows (coefficients..., right side, weight) -> n unknowns."""
    A = [[sum(r[i] * r[j] * r[-1] for r in R) + (1e-9 if i == j else 0) for j in range(n)] + [sum(r[i] * r[n] * r[-1] for r in R)] for i in range(n)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(A[r][i]))
        A[i], A[p] = A[p], A[i]
        for r in range(n):
            if r != i:
                f = A[r][i] / A[i][i]
                A[r] = [x - f * y for x, y in zip(A[r], A[i])]
    return [A[i][n] / A[i][i] for i in range(n)]


def robust(R, n, turns=25, soft=2.):
    """Least squares in which a row far off counts less and less."""
    W = [1.] * len(R)
    for _ in range(turns):
        t = lsq([(*r, w) for r, w in zip(R, W)], n)
        W = [1 / (1 + ((r[n] - sum(a * b for a, b in zip(r, t))) / soft) ** 2) for r in R]
    return t


def passes(photos, W, m, walkers=False):
    """Each session on each way once: (way, unit direction of the way, +1/-1 driven along it, metres to the left of the line)."""
    N = list(W)
    L = Lines([W[k]["m"] for k in N])
    S = {}
    for p in photos:
        if p.get("geometry"):
            S.setdefault(p["sequence"], []).append((p["captured_at"], *m(p["geometry"]["coordinates"])))
    out = []
    for v in S.values():
        v.sort()
        H = {}
        for a, b, c in zip(v, v[1:], v[2:]):
            dx, dy, dt = c[1] - a[1], c[2] - a[2], (c[0] - a[0]) / 1000
            d = math.hypot(dx, dy)
            if not 4 < d < 60 or dt <= 0 or (d / dt < FAST and not walkers):
                continue
            q = L.near(b[1:])
            if not q or q[0][0] > 12:
                continue
            k = N[q[0][1]]
            u = min(((e[1] - s[1], e[0] - s[0], math.dist(e, s), s) for s, e in zip(W[k]["m"], W[k]["m"][1:]) if s != e), key=lambda t: abs(math.dist(q[0][2], t[3]) + math.dist(q[0][2], (t[3][0] + t[1], t[3][1] + t[0])) - t[2]))
            u = (u[1] / u[2], u[0] / u[2])
            t = (dx * u[0] + dy * u[1]) / d
            if abs(t) > .94:
                H.setdefault(k, []).append((-(b[1] - q[0][2][0]) * u[1] + (b[2] - q[0][2][1]) * u[0], u, t > 0))
        for k, h in H.items():
            if len(h) >= 4:
                out.append((k, h[len(h) // 2][1], 1 if sum(x[2] for x in h) * 2 > len(h) else -1, median([x[0] for x in h])))
    return out


def surveyed(data, m):
    """Middles of measured carriageways: (point, name, direction); of the street per piece of kerb, of a side street once."""
    P = [m(p) for p in data["axis"]]

    def xy(a, o):
        for i, (p, q) in enumerate(zip(P, P[1:])):
            d = math.dist(p, q)
            if a <= d or i == len(P) - 2:
                u = ((q[0] - p[0]) / d, (q[1] - p[1]) / d)
                return (p[0] + u[0] * a - u[1] * o, p[1] + u[1] * a + u[0] * o), u
            a -= d
    out = [(p, "", u) for k in data["kerbs"] if k.get("src") != "map" for p, u in [xy((k["a0"] + k["a1"]) / 2, (k["left"] + k["right"]) / 2)]]
    for s in data.get("side_streets", []):
        if s.get("road"):
            out.append((xy(sum(s["road"]) / 2, s["o1"])[0], s["name"], None))
    return out


def shift(data, photos, W, walkers=False, rounds=200):
    kx, ky = scale(data["axis"][0][1])
    m = lambda p: ((p[0] - data["axis"][0][0]) * kx, (p[1] - data["axis"][0][1]) * ky)
    W = {k: {**w, "m": [m(p) for p in w["pts"]]} for k, w in W.items()}
    G = passes(photos, W, m, walkers)
    N = list(W)
    L = Lines([W[k]["m"] for k in N])
    V = {}
    for p, name, h in surveyed(data, m):
        c = [q for q in L.near(p, 6) if not name or W[N[q[1]]]["name"] == name]
        if not c or c[0][0] > 8:
            continue
        k = N[c[0][1]]
        s, e = min(zip(W[k]["m"], W[k]["m"][1:]), key=lambda t: Lines([t]).near(p)[0][0] if Lines([t]).near(p) else 1e9)
        d = math.dist(s, e)
        u = ((e[0] - s[0]) / d, (e[1] - s[1]) / d)
        if h and abs(h[0] * u[0] + h[1] * u[1]) < .94:
            continue  # (another road at the end of the street)
        V.setdefault(k, []).append((-(p[0] - c[0][2][0]) * u[1] + (p[1] - c[0][2][1]) * u[0], u))

    def one(G):
        both = {k for k in {g[0] for g in G} if {1, -1} <= {g[2] for g in G if g[0] == k}}
        t = robust([(-u[1], u[0], -s if k in both else 0., o) for k, u, s, o in G], 3)
        X = {}
        for k, u, s, o in G:
            if k in V:
                X.setdefault(k, []).append(o - (-u[1] * t[0] + u[0] * t[1]) + (s * t[2] if k in both else 0))
        R = []
        for k, x in X.items():
            if len(x) >= 5:
                u = V[k][0][1]
                R.append((-u[1], u[0], median([v[0] for v in V[k]]) - median(x), 0, k, median(x), len(x)))
        if len(R) < 2:
            return t, None, R
        if max(abs(r[0] * q[1] - r[1] * q[0]) for r in R for q in R) < .5:  # all run the same way: only sideways can be told
            a, b = R[0][:2]
            d = sum((r[2] if r[0] * a + r[1] * b > 0 else -r[2]) * r[6] for r in R) / sum(r[6] for r in R)
            return t, (a * d, b * d), R
        return t, lsq([(r[0], r[1], r[2], r[6]) for r in R], 2), R
    t, s, R = one(G)
    rnd, B = random.Random(1), []
    for _ in range(rounds if s else 0):
        try:
            b = one(rnd.choices(G, k=len(G)))
            if b[1]:
                B.append((*b[1], *b[0][:2]))
        except ZeroDivisionError:
            pass
    sd = [(sum((b[i] - sum(c[i] for c in B) / len(B)) ** 2 for b in B) / len(B)) ** .5 for i in range(4)] if B else None
    return dict(passes=len(G), quarter=t, shift=s, parallel=bool(R) and max(abs(r[0] * q[1] - r[1] * q[0]) for r in R for q in R) < .5, sd=sd, roads=[(k, W[k]["name"], round(d, 2), round(g, 2), n) for _, _, _, _, k, g, n in R for d in [median([v[0] for v in V[k]])]])


def report(data, photos, walkers=True):
    """(lines to print, open items)"""
    x, y = data["axis"][0]
    S = [s for c in json.loads((HERE / "clusters.json").read_text())["clusters"] for s in c["stretches"] if abs(s["ends"][0][0] - x) < .006 and abs(s["ends"][0][1] - y) < .006]
    r = shift(data, photos, ways(S), walkers)
    F = [f"  {r['passes']} passes of sessions; the quarter's satellite positions lie {r['quarter'][0]:+.2f} m east, {r['quarter'][1]:+.2f} m north of the map's lines"]
    F += [f"  way {k} {n}: metres left of the map's line, survey {d:+.2f}, satellite positions {g:+.2f} ({c} passes)" for k, n, d, g, c in r["roads"]]
    if not r["shift"]:
        return F, ["too few roads with photos to tell whether the survey is shifted"]
    (e, n), (se, sn) = r["shift"], r["sd"][:2]
    if r["parallel"]:
        F.append("  all measured roads run the same way: what follows holds sideways only, along the street nothing is known")
    F.append(f"  survey minus satellite positions: {e:+.2f} m east (+-{se:.2f}), {n:+.2f} m north (+-{sn:.2f})")
    if any(abs(v) > max(2 * d, .5) for v, d in ((e, se), (n, sn))):
        return F, [f"the survey seems shifted by {e:+.1f} m east, {n:+.1f} m north: a person decides, then `place` in the data file moves the whole street"]
    F.append("  no shift can be shown; anything smaller than twice the spread stays unknown")
    return F, []


def main(a):
    P = [x for x in a if not x.startswith("--")]
    if len(P) != 2:
        print(__doc__)
        return 2
    f, x = report(*(json.loads(Path(p).read_text()) for p in P), "--drivers" not in a)
    print("\n".join(f + [f"OPEN {q}" for q in x]))
    return int(bool(x))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
