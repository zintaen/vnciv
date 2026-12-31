"""street place AREA [--scene FILE] [--data STREET.json] [--tracks FILE] [--photos FILE]: does everything stand where it really stands?
The gate of docs/STREET_RULES.md. AREA: a cluster of clusters.json, or a street's data file (all ways within 60 m of it).
--scene: the city as the running game holds it (tools/street_scale.py --dump), else web/data/game/<city>.json as built.
--tracks: [[lon, lat, year], ...] of photos, the source that does not come from OpenStreetMap.
--photos: Mapillary's list of the box round a measured street: is the survey itself shifted as a whole (shift.py)?
Prints every open item; ends with 1 while one is open. Standard library only."""
import json
import math
from pathlib import Path

from .check import DATA, ROOT
from .measure.metres import scale
from .rules import LIMITS

HERE = Path(__file__).parent
ROUND = 0.71  # the shipped cities hold whole metres: a corner may be this far off for that alone


def seg(p, a, b):
    L = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2
    t = max(0, min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L)) if L else 0
    q = (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
    return math.dist(p, q), q


class Lines:
    """Nearest point on many polylines, by squares of 40 m."""

    def __init__(self, P):
        self.g = {}
        for n, L in enumerate(P):
            for a, b in zip(L, L[1:]):
                for i in range(int(min(a[0], b[0]) // 40) - 1, int(max(a[0], b[0]) // 40) + 2):
                    for j in range(int(min(a[1], b[1]) // 40) - 1, int(max(a[1], b[1]) // 40) + 2):
                        self.g.setdefault((i, j), []).append((n, a, b))

    def near(self, p, k=1):
        S = {}
        for n, a, b in self.g.get((int(p[0] // 40), int(p[1] // 40)), ()):
            d, q = seg(p, a, b)
            if n not in S or d < S[n][0]:
                S[n] = (d, q)
        return sorted((d, n, q) for n, (d, q) in S.items())[:k]


def walk(L, step=5):
    for a, b in zip(L, L[1:]):
        n = max(1, round(math.dist(a, b) / step))
        for i in range(n):
            yield a[0] + (b[0] - a[0]) * (i + .5) / n, a[1] + (b[1] - a[1]) * (i + .5) / n


def heading(L, step=5):
    """Unit direction at every point of walk()."""
    for a, b in zip(L, L[1:]):
        d = math.dist(a, b) or 1
        yield from [((b[0] - a[0]) / d, (b[1] - a[1]) / d)] * max(1, round(d / step))


def solve(Q):
    """Least squares of rows (a, b, c, d, right side), a little held back to 0 where nothing decides."""
    n = 4
    A = [[sum(q[i] * q[j] for q in Q) + (1e-6 * len(Q) if i == j else 0) for j in range(n)] + [sum(q[i] * q[4] for q in Q)] for i in range(n)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(A[r][i]))
        A[i], A[p] = A[p], A[i]
        for r in range(n):
            if r != i:
                f = A[r][i] / A[i][i]
                A[r] = [x - f * y for x, y in zip(A[r], A[i])]
    return [A[i][n] / A[i][i] for i in range(n)]


def median(v):
    v = sorted(v)
    return v[len(v) // 2] if v else 0.


def turn(P):
    """Direction 0..180 of an outline's longest side pair (length-weighted, folded at 90 degrees)."""
    s = c = 0
    for a, b in zip(P, P[1:] + P[:1]):
        t = math.atan2(b[1] - a[1], b[0] - a[0])
        s += math.dist(a, b) * math.sin(4 * t)
        c += math.dist(a, b) * math.cos(4 * t)
    return math.degrees(math.atan2(s, c)) / 4


def middle(P):
    A = x = y = 0
    for a, b in zip(P, P[1:] + P[:1]):
        k = a[0] * b[1] - b[0] * a[1]
        A += k
        x += (a[0] + b[0]) * k
        y += (a[1] + b[1]) * k
    return (x / 3 / A, y / 3 / A) if abs(A) > 1e-9 else (sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P))


def rows(R, skip):
    if isinstance(R, dict):  # packed columns (pipeline/build/game_city.py pack_rows): every corner is a step from the one before
        L, i, x, y = [], 0, 0, 0
        for n in R["n"]:
            q = []
            for _ in range(n):
                x, y, i = x + R["x"][i], y + R["y"][i], i + 1
                q.append((x, y))
            L.append(q)
        return L
    return [[(r[i], r[i + 1]) for i in range(skip, len(r) - 1, 2)] for r in R]


def ways(S):
    return {s["id"]: dict(name=s["name"], pts=[s["ends"][0], *s.get("via", []), s["ends"][1]]) for s in S}


def compare(W, C, places=(), tracks=(), data=None):
    """W {id: {name, pts lon/lat}}; C city with origin, roads, buildings -> (items open for a person or the builder, facts)"""
    kx, ky = scale(C["origin"]["lat"])
    m = lambda p: ((p[0] - C["origin"]["lon"]) * kx, (p[1] - C["origin"]["lat"]) * ky)
    W = {k: {**w, "m": [m(p) for p in w["pts"]]} for k, w in W.items()}
    whole = all(isinstance(v, int) for r in C["roads"][:50] for v in r)
    lim = LIMITS["other_axis_m"] + (ROUND if whole else 0)
    X, F = [], []
    RD = Lines(rows(C["roads"], 1))
    mine = set()
    if data:  # a measured street stands where the survey found its carriageway: the map draws its line beside the middle
        P = [m(p) for p in data["axis"]]
        AX = Lines([P])
        K = sorted((((k["a0"] + k["a1"]) / 2, (k["left"] + k["right"]) / 2) for k in data["kerbs"]))
        def mid(a):
            i = next((i for i, k in enumerate(K) if k[0] >= a), len(K) - 1)
            (a0, o0), (a1, o1) = K[max(0, i - 1)], K[i]
            o = o0 + (o1 - o0) * max(0, min(1, (a - a0) / (a1 - a0))) if a1 > a0 else o1
            for p, q in zip(P, P[1:]):
                L = math.dist(p, q)
                if a <= L or q == P[-1]:
                    u = ((q[0] - p[0]) / L, (q[1] - p[1]) / L)
                    return p[0] + u[0] * a - u[1] * o, p[1] + u[1] * a + u[0] * o
                a -= L
        end = sum(math.dist(p, q) for p, q in zip(P, P[1:]))
        mine = {k for k, w in W.items() if all((AX.near(p) or [(9,)])[0][0] < 3 for p in walk(w["m"], 20))}
        D = [(RD.near(mid(a)) or [(99,)])[0][0] for a in range(15, int(end) - 15, 5)]
        F.append(("scene road from the survey's middle of the carriageway (m)", (round(median(D), 2), round(max(D), 2))))
        if max(D) > LIMITS["axis_m"] + ROUND * whole:
            X.append(f"measured street: its road lies up to {max(D):.1f} m beside the survey")
    sh = []
    half = C.get("half_m", 1e9)
    for k, w in W.items():
        if k in mine:
            continue
        D = [(RD.near(p) or [(99, None, p)])[0] + (p,) for p in walk(w["m"]) if max(map(abs, p)) < half and not (data and (AX.near(p) or [(9,)])[0][0] < 3)]  # (along the measured street the survey says where, also for a way that runs on beyond it)
        if not D:
            continue
        gone = sum(d[0] > 5 for d in D)
        off = [d for d in D if d[0] <= 5]
        sh += [(d[2][0] - p[0], d[2][1] - p[1], *p, *u) for d, u in zip(D, heading(w["m"])) if d[0] <= 5 for p in [d[3]]]
        if gone * 5 > max(5, .1 * 5 * len(D)):
            X.append(f"way {k} {w['name']}: {gone * 5} of {len(D) * 5} m are not in the scene")
        elif off and max(d[0] for d in off) > lim:
            b = max(off)
            X.append(f"way {k} {w['name']}: up to {b[0]:.1f} m beside its place (limit {lim:.1f}) at {b[3][0]:.0f}, {b[3][1]:.0f}")
    # invented: scene roads inside the area that follow no way
    OS = Lines([w["m"] for w in W.values()])
    allp = [p for w in W.values() for p in walk(w["m"], 20)]
    def inside(p):
        return any(abs(p[0] - q[0]) < 15 and abs(p[1] - q[1]) < 15 for q in allp)
    F.append(("ways", len(W)))
    # junctions: as many roads must meet there as ways do
    J = {}
    for k, w in W.items():
        for i, p in ((0, w["pts"][0]), (-1, w["pts"][-1])):
            J.setdefault(tuple(p), []).append((k in mine, math.atan2(*(b - a for a, b in zip(w["m"][i], w["m"][1 if i == 0 else -2])))))
    n = bad = 0
    for p, A in J.items():
        if len(A) < 3 or max(map(abs, m(p))) > half:
            continue
        n += 1
        q = m(p)
        more = 2.5 * any(own for own, _ in A)  # (a measured street meets the others in the middle of its carriageway)
        miss = [a for _, a in A if not (RD.near((q[0] + 6 * math.sin(a), q[1] + 6 * math.cos(a))) or [(99,)])[0][0] <= lim + .5 + more]
        d = (RD.near(q) or [(99,)])[0][0]
        if d > lim + more or miss:
            bad += 1
            X.append(f"junction {p[0]:.6f}, {p[1]:.6f}: " + (f"nearest road {d:.1f} m away" if d > lim + more else f"{len(miss)} of {len(A)} arms are missing or point elsewhere"))
    F.append(("junctions of three or more", n))
    F.append(("junctions off", bad))
    # one origin, one projection: the same small shift everywhere, also at the edges
    # (a point says only how far a road lies to its side, never along it: shift and stretch are solved from all of them)
    if len(sh) > 20:
        cx, cy = median([s[2] for s in sh]), median([s[3] for s in sh])
        Q = [(dx / d, dy / d, (x - cx) * dx / d, (y - cy) * dy / d, d) for dx, dy, x, y, ux, uy in sh for d in [math.hypot(dx, dy)] if d > .001]
        Q += [(-uy, ux, -(x - cx) * uy, (y - cy) * ux, 0.) for dx, dy, x, y, ux, uy in sh if math.hypot(dx, dy) <= .001]
        t = solve(Q)
        span = [max(s[2 + i] for s in sh) - min(s[2 + i] for s in sh) for i in (0, 1)]
        F.append(("shift east, north (m)", (round(t[0], 2), round(t[1], 2))))
        if math.hypot(t[0], t[1]) > .5:
            X.append(f"everything is shifted by {t[0]:.2f} m east, {t[1]:.2f} m north")
        for k, w, nm in ((t[2], span[0], "east-west"), (t[3], span[1], "north-south")):
            F.append((f"stretched {nm} (%)", round(100 * k, 2)))
            if abs(k) * w > .5 and abs(k) > .001 and w > 100:
                X.append(f"the scene is stretched {nm} by {100 * k:.2f} %: {abs(k) * w:.1f} m over this area; wrong formula for degrees")
    # a second source beside OpenStreetMap: where photos were taken
    if tracks:
        T = {}
        for lo, la, *_ in tracks:
            p = m((lo, la))
            c = OS.near(p)
            if c and c[0][0] < 12:
                T.setdefault(list(W)[c[0][1]], []).append((c[0][0], p[0] - c[0][2][0], p[1] - c[0][2][1]))
        F.append(("ways with ten or more photos beside them", sum(len(v) >= 10 for v in T.values())))
        for k, v in T.items():
            dx, dy = median([q[1] for q in v]), median([q[2] for q in v])
            if k in mine:  # measured: the photos must lie on the carriageway of the survey, wherever the map draws its line
                a, b = W[k]["m"][0], W[k]["m"][-1]
                L = math.dist(a, b)
                P0, P1 = m(data["axis"][0]), m(data["axis"][-1])
                s = 1 if (b[0] - a[0]) * (P1[0] - P0[0]) + (b[1] - a[1]) * (P1[1] - P0[1]) > 0 else -1
                o = s * (-(b[1] - a[1]) * dx + (b[0] - a[0]) * dy) / L
                l, q = median([x["left"] for x in data["kerbs"]]), median([x["right"] for x in data["kerbs"]])
                F.append((f"way {k}: photos {o:+.1f} m from the map's line, kerbs of the survey at", (l, q)))
                if not q < o < l:
                    X.append(f"way {k} {W[k]['name']}: the photos lie beside the measured carriageway ({o:.1f} m; kerbs {l} and {q})")
            elif len(v) >= 10 and math.hypot(dx, dy) > LIMITS["sources_differ_m"]:
                X.append(f"way {k} {W[k]['name']}: photos lie {math.hypot(dx, dy):.1f} m beside OpenStreetMap ({len(v)} photos): a person decides")
    for r in rows(C["roads"], 1):
        L = [p for p in walk(r, 5) if inside(p)]
        f = [p for p in L if (OS.near(p) or [(99,)])[0][0] > 6]
        if len(f) * 5 > 20 and len(f) > .5 * len(L):
            X.append(f"scene road at {f[0][0]:.0f}, {f[0][1]:.0f}: {len(f) * 5} m follow no way of the area")
    B = rows(C["buildings"], 2) + rows(C.get("buildings_ms", []), 2)
    if data:  # its walls against the outlines people drew; Microsoft's stand 15 m off in whole quarters (shift.py) and prove nothing
        WL, U, none = Lines([b + b[:1] for b in rows(C["buildings"], 2)]), [], 0
        P = [m(p) for p in data["axis"]]
        for f in data["fronts"]:
            if f.get("kind") in ("wall", "fence", "hoarding") or f["a1"] - f["a0"] < 3:
                continue
            a, i = (f["a0"] + f["a1"]) / 2, 0
            while i < len(P) - 2 and a > math.dist(P[i], P[i + 1]):
                a, i = a - math.dist(P[i], P[i + 1]), i + 1
            L = math.dist(P[i], P[i + 1])
            u = ((P[i + 1][0] - P[i][0]) / L, (P[i + 1][1] - P[i][1]) / L)
            o = f["o"] if f["side"] == "left" else -abs(f["o"])
            d = (WL.near((P[i][0] + u[0] * a - u[1] * o, P[i][1] + u[1] * a + u[0] * o)) or [(99,)])[0][0]
            if d > 9:
                none += 1
                continue
            U.append(d)
            if d > LIMITS["sources_differ_m"]:
                X.append(f"house {f['side']} {f['a0']:.0f}-{f['a1']:.0f}: its wall is {d:.1f} m from the nearest outline of the map: a person decides")
        F.append(("walls of the survey from the map's outlines, middle and largest (m)", (round(median(U), 2), round(max(U, default=0), 2))))
        F.append(("houses without an outline of OpenStreetMap: their place rests on the survey alone", none))
    for q in places:
        if "at" in q:  # a ground, a tomb, a bridge: the map has no outline to compare with
            X.append(f"place {q['name']}: look whether it stands at {m(q['at'])[0]:.0f}, {m(q['at'])[1]:.0f}; there is no outline to measure")
            continue
        P = [m(p) for p in q["outline"]]
        c = middle(P)
        if max(map(abs, c)) > half:
            X.append(f"place {q['name']}: outside the scene")
            continue
        b = min((b for b in B if len(b) > 2), key=lambda b: math.dist(middle(b), c), default=None)
        d = math.dist(middle(b), c) if b else 99
        t = abs((turn(b) - turn(P) + 45) % 90 - 45) if b else 99
        if d > LIMITS["place_centre_m"] + (ROUND if whole else 0):
            X.append(f"place {q['name']}: " + (f"{d:.1f} m from its place" if d < 30 else "missing"))
        elif t > LIMITS["place_turn_deg"]:
            X.append(f"place {q['name']}: turned by {t:.1f} degrees")
    F.append(("notable places", len(places)))
    return X, F


def main(a):
    if not a:
        print(__doc__)
        return 2
    opt = {k: a[a.index(k) + 1] for k in ("--scene", "--data", "--tracks", "--photos") if k in a[:-1]}
    J = json.loads((HERE / "clusters.json").read_text())
    data = None
    if a[0].endswith(".json"):
        data = json.loads(Path(a[0]).read_text())
        kx, ky = scale(data["axis"][0][1])
        A = Lines([[(p[0] * kx, p[1] * ky) for p in data["axis"]]])
        S = [s for c in J["clusters"] for s in c["stretches"] if any(d[0] < 60 for p in [s["ends"][0], s["ends"][1], *s.get("via", [])] for d in A.near((p[0] * kx, p[1] * ky)))]
        city, cid = a[0], None
    else:
        cid = a[0]
        S = [s for c in J["clusters"] if c["id"] == cid for s in c["stretches"]]
    if not S:
        print("no such area")
        return 2
    f = Path(opt.get("--scene") or ROOT / "web/data/game" / f"{(cid or 'hcm').split('-')[0]}.json")
    if not f.exists():
        print(f"{f.name} is not a file of its own: this town lies in the game's tiles. tools/street_scale.py ... --built writes the town as the game holds it to OUT/city.json; then: street place {a[0]} --scene OUT/city.json")
        return 2
    C = json.loads(f.read_text())
    places = [p for p in json.loads((HERE / "places.json").read_text())["places"] if cid and p["cluster"] == cid] if (HERE / "places.json").exists() else []
    tr = json.loads(Path(opt["--tracks"]).read_text()) if "--tracks" in opt else []
    if "--data" in opt:
        data = json.loads(Path(opt["--data"]).read_text())
    elif cid and "--scene" in opt:  # ponytail: an area with several measured streets names one by --data
        own = [d for g in sorted((ROOT / "web/data/game/measured" / cid).glob("*.json")) if "axis" in (d := json.loads(g.read_text()))]
        data = own[0] if len(own) == 1 else None
    X, F = compare(ways(S), C, places, tr, data)
    for k, v in F:
        print(f"  {k}: {v}")
    if data:
        if "--photos" in opt:
            from . import shift
            f, x = shift.report(data, json.loads(Path(opt["--photos"]).read_text()))
            print("\n".join(f))
            X += x
        else:
            X.append("whether the whole survey is shifted is not tested: give --photos")
    if cid and not places:
        X.append("no list of notable places is agreed for this area: the notable buildings are looked at by eye, against the map")
    if not tr:
        X.append("no second source: give --tracks")
    print("\n".join(f"OPEN {x}" for x in X) or "everything stands in its place")
    return 1 if X else 0
