"""The newest placed photo that should show each thing of a street, written into it as `newest` {photo, date} (null: none does).
newest.py mark street.json        then `street check` names what stands on an older photo, or is inferred although a photo should show it
"Should show": in the picture, sharp enough for its kind (`look_px_m` in limits.json), not from behind or along the board, no house in between. Parked
cars, leaves and people are not known here: whether the thing is really seen says the reader (judge.py ask ... --newer)."""
import json
import math
import sys
from pathlib import Path

HIGH = {"trees": 1.5, "lamps": 3.5, "furniture": .6, "cables": 6}
FLAT = ("zebra", "marks", "covers", "pits", "ramps", "paving", "bays", "tactile", "kerbs", "openings", "side_streets")


def spot(D, k, t, edge):
    """-> a, o, height over the ground of the point to look at"""
    a = t["a"] if t.get("a") is not None else (t["a0"] + t["a1"]) / 2 if t.get("a0") is not None else None
    if k == "across" or a is None and not t.get("line"):
        return None
    if a is None:
        q = t["line"][len(t["line"]) // 2]
        return q[0], q[1], q[2] if len(q) > 2 else 0
    o = t.get("o")
    if not isinstance(o, (int, float)):
        o = (t["o0"] + t["o1"]) / 2 if t.get("o0") is not None else t["left"] if k == "kerbs" else edge(D, a, t["side"]) if t.get("side") in ("left", "right") else (edge(D, a, "left") + edge(D, a, "right")) / 2
    if k == "fronts":
        return a, o, min(t.get("top") or 4, 12) / 2
    return a, o, t["y"] if k == "signs" else 0 if k in FLAT else HIGH.get(k, 1)


def hosts(D):
    """-> {id of a board: a0, a1 and o of the wall it hangs on, which way is outward}"""
    host = {}
    for f in D["fronts"]:
        o = -1 if f["side"] == "left" else 1
        for s in f.get("shops") or []:
            host.update({id(s[q]): (s["a0"], s["a1"], f["o"], o) for q in ("sign", "blade") if isinstance(s.get(q), dict)})
        host.update({id(p): (f["a0"], f["a1"], f["o"], o) for p in f.get("parts") or []})
    return host


def main(src):
    R = Path(__file__).resolve().parents[3]
    sys.path[:0] = [str(R)]
    sys.path.append(str(Path(__file__).resolve().parent))
    import numpy as np
    from pipeline.street import check, dated
    from pipeline.street.rules import LIMITS
    from flat import allcams, sees
    from geo import ao
    from look import world
    from surface import ground_z
    D = json.load(open(src))
    PX = LIMITS["look_px_m"]
    C = sorted((c for c in allcams(True) if c.light > 25), key=lambda c: c.date, reverse=True)
    W = []  # house walls in world metres: (p, q, top)
    for f in D["fronts"]:
        L = f.get("line") or [[f["a0"], f["o"]], [f["a1"], f["o"]]]
        W += [(world(*p[:2]), world(*q[:2]), f.get("top") or 4) for p, q in zip(L, L[1:])]
    A, B, H = (np.array(v, float) for v in zip(*W))

    def blocked(p, X):  # by a wall that rises above the ray, up to 0.7 m before the thing
        d = X[:2] - p[:2]
        n = np.linalg.norm(d)
        s = B - A
        den = d[0] * s[:, 1] - d[1] * s[:, 0]
        den[abs(den) < 1e-9] = 1e-9
        w = A - p[:2]
        u, v = (w[:, 0] * s[:, 1] - w[:, 1] * s[:, 0]) / den, (w[:, 0] * d[1] - w[:, 1] * d[0]) / den
        g = float(ground_z(*ao(*X[:2]))[0])
        return bool(((u > 0) & (u < 1 - .7 / n) & (v > 0) & (v < 1) & (p[2] + (X[2] - p[2]) * u < g + H)).any())

    def newest(k, t, f=None):
        s = spot(D, k, t, check.edge) if f is None else ((t.get("a0", f[0]) + t.get("a1", f[1])) / 2, f[2] + (t.get("out") or 0) * f[3], ((t.get("y0") or 3) + (t.get("y1") or 4)) / 2)
        if s is None:
            return None
        w = world(s[0], s[1])
        X = np.r_[w, float(ground_z(*ao(*w))[0]) + s[2]]
        along = world(s[0] + .5, s[1]) - world(s[0] - .5, s[1])
        for c in C:
            d = X - c.C
            r = float(np.linalg.norm(d))
            if not 1.5 < r < 45 or not sees(c, X):
                continue
            px = (c.w / (2 * math.pi) if c.pano else c.p[0]) / r
            if k in FLAT:
                px *= abs(d[2]) / r + .25
            elif k == "signs" and t.get("deg") is not None and abs((math.degrees(math.atan2(-d[0], -d[1])) - t["deg"] + 180) % 360 - 180) > 70:
                continue
            elif k in ("fronts", "boards") and t.get("t") not in ("blade", "bottlesign"):
                px *= abs(d[0] * along[1] - d[1] * along[0]) / r
            if px < PX[k if k in PX else "ground" if k in FLAT else "other"]:
                continue
            if not c.pano:  # (at the rim a wide lens folds back)
                x, y, _ = c.px(X)
                if float(c.ray(x, y) @ d) / r < .9999:
                    continue
            if not blocked(c.C, X):
                return dict(photo=Path(c.name).stem, date=c.date)
        return None

    host = hosts(D)
    for k, V in dated.things(D).items():
        for t, _ in V:
            t["newest"] = newest(k, t, host.get(id(t)))
        print(f"{k:13}{len(V):4}  newer photo {sum(dated.behind(t) for t, _ in V):4}  no photo shows it {sum(t['newest'] is None for t, _ in V):4}")
    json.dump(D, open(src, "w"), ensure_ascii=False, indent=1)
    print(len(C), "placed photos,", C[-1].date, "to", C[0].date)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "mark":
        main(sys.argv[2])
    else:
        sys.exit(__doc__)
