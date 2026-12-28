"""Does a thing still look the same on the newest photo of its place? compare.py street.json [OUT.json]   (measure/newest.py mark first)
Each thing with a photo and a newer one that should show it is cut straight out of both at one scale (a board and a front on their wall, a mark on the
ground, a post on a plane towards the camera) and laid one over the other, up to 0.4 m to every side: the later photo is placed that well at best.
-> [{kind, n, inside, around, of, wide, sort}]: marks of the old picture found again in the new one, on the thing and in the 0.6 m around it. `same`: the thing
takes the newer photo and day (a front only as a ready answer for judge.py), its measures and colours stay those of `sized`. `surface`: what is around it
fits, itself it does not. `unsure`: the rest. Only `same` is decided here, everything else a person looks at (judge.py ask --newer).
Limits (`same`): 351 comparisons with a wrong place of the street reached 18 marks, or fewer than half of the thing's fields.
ponytail: trees, thin posts and flat paint seldom have marks enough, they go to the person; a learned matcher if their number becomes a burden."""
import json
import math
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parents[3])]
sys.path.append(str(Path(__file__).resolve().parent))
from pipeline.street import dated  # noqa: E402
from pipeline.street.rules import LIMITS  # noqa: E402

FLAT = ("zebra", "marks", "covers", "pits", "ramps", "paving", "bays")
SHIFT = .4  # m


def plane(D, k, t, host):
    """-> (a, o, z) of the middle, half width, half height, how it stands: "wall" | "ground" | "post"; None: too thin or too long to compare"""
    if k == "fronts":
        L = t.get("line") or [[t["a0"], t["o"]], [t["a1"], t["o"]]]
        h = min(t.get("top") or 4, 9)
        return ((t["a0"] + t["a1"]) / 2, (L[0][1] + L[-1][1]) / 2, h / 2 + .4), (t["a1"] - t["a0"]) / 2, h / 2 - .4, "wall"
    if k == "boards" and t.get("t") not in ("blade", "bottlesign"):
        a0, a1, o, s = host[id(t)]
        a0, a1, y0, y1 = t.get("a0", a0), t.get("a1", a1), t.get("y0"), t.get("y1")
        return y1 and ((a0 + a1) / 2, o + (t.get("out") or 0) * s, (y0 + y1) / 2), (a1 - a0) / 2, ((y1 or 0) - (y0 or 0)) / 2, "wall"
    if k in FLAT and "o0" in t:
        return ((t["a0"] + t["a1"]) / 2, (t["o0"] + t["o1"]) / 2, 0), (t["a1"] - t["a0"]) / 2, (t["o1"] - t["o0"]) / 2, "ground"
    if k == "covers":
        return (t["a"], t["o"], 0), t["l"] / 2, t["w"] / 2, "ground"
    if k == "signs":
        w, h = t.get("w") or t.get("d") or .7, t.get("h") or t.get("d") or .7
        return (t["a"], t["o"], t["y"]), w / 2, h / 2, "post"
    if k == "furniture" and t.get("h") and t.get("w"):
        return (t["a"], t["o"], (t.get("y") or 0) + min(t["h"], 4) / 2), t["w"] / 2, min(t["h"], 4) / 2, "post"
    return None


def main(src, out="joint/sorted.json"):
    import cfg  # noqa: F401
    import cv2
    import numpy as np
    from flat import allcams, photo, sees
    from geo import ao, bil
    from look import world
    from newest import hosts
    from surface import ground_z
    D = json.load(open(src))
    C = {Path(c.name).stem: c for c in allcams(True)}
    host = hosts(D)

    def cut(c, at, w, h, how, px, face):
        """grey picture of the patch in camera c, 1 pixel = px metres; nan where the photo does not hold it"""
        u, v = np.arange(-w, w + px / 2, px), np.arange(-h, h + px / 2, px)
        U, V = np.meshgrid(u, v)
        a, o, z = at
        if how == "ground":
            P = np.array([world(a + x, o + y) for x, y in ((0, 0), (1, 0), (0, 1))])
            X = np.dstack([*(P[0][i] + U * (P[1] - P[0])[i] + V * (P[2] - P[0])[i] for i in (0, 1)), np.zeros_like(U)])
            q = X.reshape(-1, 3)
            X[..., 2] = ground_z(*ao(q[:, 0], q[:, 1])).reshape(U.shape)
        else:
            m = world(a, o)
            e = world(a + .5, o) - world(a - .5, o) if how == "wall" else np.array([-face[1], face[0]])
            e = e / np.linalg.norm(e)
            g = float(ground_z(*ao(*m))[0])
            X = np.dstack([m[0] + U * e[0], m[1] + U * e[1], g + z - V])
        x, y, ok = c.px(X)
        ok = ok & (y < (.8 if c.pano else .76) * c.h) & (y > 0)
        p = bil(photo(c.name), np.nan_to_num(x), np.nan_to_num(y), c.pano).astype(np.float32).mean(-1)
        p[~ok] = np.nan
        return p

    sift, near = cv2.SIFT_create(1500, contrastThreshold=.02), cv2.BFMatcher(cv2.NORM_L2)

    def alike(A, B, box, px):
        """Marks of picture A (corners, letters, joints) found again in B at the same place: {inside, around: found, of: marks inside, wide: the share of
        the thing's nine fields that have one}; both pictures have one middle and one scale. None: too little of the place is in one of them."""
        x0, y0, x1, y1 = box
        if max(np.isnan(A[y0:y1, x0:x1]).mean(), np.isnan(B).mean()) > .3:
            return None
        P = []
        for q in (A, B):
            m = (~cv2.dilate(np.isnan(q).astype(np.uint8), np.ones((9, 9))).astype(bool)).astype(np.uint8)
            q = np.nan_to_num(q, nan=float(np.nanmean(q)))
            P.append(sift.detectAndCompute(cv2.createCLAHE(3, (8, 8)).apply(q.clip(0, 255).astype(np.uint8)), m))
        (ka, da), (kb, db) = P
        if da is None or db is None or len(ka) < 4 or len(kb) < 4:
            return None
        a, b = (np.array([q.pt for q in k]) for k in (ka, kb))
        d = (b[:, None] - np.array(B.shape[::-1]) / 2) - (a[None] - np.array(A.shape[::-1]) / 2)  # how far each pair lies apart
        ok = (np.hypot(*d.transpose(2, 0, 1)) < SHIFT / px + 2).astype(np.uint8)
        M = [m[0] for m in near.knnMatch(da, db, 2, ok.T) if m and (len(m) < 2 or m[0].distance < .85 * m[1].distance) and m[0].distance < 320]
        if not M:
            return dict(inside=0, around=0, of=len(ka), wide=0)
        i, j = np.array([(m.queryIdx, m.trainIdx) for m in M]).T
        v = d[j, i]
        n = (np.hypot(*(v[:, None] - v[None]).transpose(2, 0, 1)) < max(3, .1 / px)).sum(0)
        good = np.hypot(*(v - v[n.argmax()]).T) < max(3, .1 / px)  # (one shift for all: chance finds point everywhere)
        q = a[i[good]]
        w = (q[:, 0] >= x0) & (q[:, 0] < x1) & (q[:, 1] >= y0) & (q[:, 1] < y1)
        f = {(int(3 * (x - x0) / (x1 - x0)), int(3 * (y - y0) / (y1 - y0))) for x, y in q[w]}
        return dict(inside=int(w.sum()), around=int((~w).sum()), of=int(((a[:, 0] >= x0) & (a[:, 0] < x1) & (a[:, 1] >= y0) & (a[:, 1] < y1)).sum()), wide=round(len(f) / 9, 2))

    R = []
    for k, V in dated.things(D).items():
        for n, (t, _) in enumerate(V):
            if not dated.behind(t) or t.get("waiting"):
                continue
            r = dict(kind=k, n=n, a=round(t.get("a", t.get("a0", 0)), 1), old=t.get("photo"), new=t["newest"]["photo"], sort="unsure")
            R.append(r)
            q = None if dated.guessed(t) else plane(D, k, t, host)
            ref = (t.get("sized") or t).get("photo")
            if not q or not q[0] or q[1] < .1 or q[2] < .1:
                continue
            at, w, h, how = q
            m = world(at[0], at[1])
            X = np.r_[m, float(ground_z(*ao(*m))[0]) + at[2]]
            e = world(at[0] + .5, at[1]) - world(at[0] - .5, at[1])

            def best(day, first):  # that photo and the three of its day that show the place best
                L = [(((c.w / (2 * math.pi)) if c.pano else c.p[0]) / r * (abs(g[0] * e[1] - g[1] * e[0]) / r if how == "wall" else 1), c) for c in C.values()
                     if c.date == day and (r := float(np.linalg.norm(g := c.C - X))) > 1.5 and r < 30 and sees(c, X)]
                L = [c for _, c in sorted(L, key=lambda q: -q[0])]
                return ([C[first]] if first in C else []) + [c for c in L if Path(c.name).stem != first][:3]
            G = []
            for c in best((t.get("sized") or t).get("date"), ref):
                for d in best(t["newest"]["date"], t["newest"]["photo"]):
                    if c is d:
                        continue
                    px = max(*(math.dist(v.C[:2], X[:2]) / ((v.w / (2 * math.pi)) if v.pano else v.p[0]) / 1.5 for v in (c, d)), 2 * max(w, h) / 500)
                    f = (c.C + d.C)[:2] / 2 - X[:2]
                    f = f / (np.linalg.norm(f) or 1)
                    A, B = (cut(v, at, w + .6, h + .6, how, px, f) for v in (c, d))
                    i = round(.6 / px)
                    if g := alike(A, B, (i, i, A.shape[1] - i, A.shape[0] - i), px):
                        G.append(dict(g, old=Path(c.name).stem, new=Path(d.name).stem))
            if G:
                L = LIMITS["same"]
                r.update(max(G, key=lambda g: (g["wide"] >= L["wide"], g["inside"])))
                r["sort"] = "same" if r["inside"] >= L["marks"] and r["wide"] >= L["wide"] else "surface" if r["around"] >= L["marks"] and r["of"] >= 2 * L["marks"] else "unsure"
            if r["sort"] == "same" and k != "fronts":  # (a front is still glanced at: only there a new thing beside the old ones shows, judge.py ask)
                t.setdefault("sized", {"photo": t["photo"], "date": t["date"]})
                t.update(photo=r["new"], date=t["newest"]["date"])
    json.dump(R, open(out, "w"), ensure_ascii=False, indent=1)
    json.dump(D, open(src, "w"), ensure_ascii=False, indent=1)
    print(len(R), "things on an older photo:", ", ".join(f"{sum(r['sort'] == s for r in R)} {s}" for s in ("same", "surface", "unsure")))


if __name__ == "__main__":
    if len(sys.argv) in (2, 3):
        main(*sys.argv[1:])
    else:
        sys.exit(__doc__)
