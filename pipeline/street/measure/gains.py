"""How far the colours of each photo are from neutral, from the road before the walls it was read from: gains.py street.json -> joint/known.json
{photo: {"asphalt": [r, g, b], "marking": [r, g, b]}}, medians of that photo; `ship` makes one gain a photo of them (pipeline/street/colours.py).
The asphalt taken lies beside the things that cite the photo and near their kerb, so in about the same light, sun or shade, as those things.
A photo that is not in the reconstruction, or shows no road there: write its patch by hand into known_eye.json of the work folder, same form."""
import json
import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent))
import cfg  # noqa: E402,F401
import numpy as np  # noqa: E402
from axis import KX, KY  # noqa: E402
from flat import allcams, photo  # noqa: E402
from gameframe import at, kx, ky  # noqa: E402
from geo import ao  # noqa: E402
from surface import ground_z, kl, kr  # noqa: E402


def cited(D):
    """{photo: [(a, side)]} of every thing that has a colour; what lies inside a front takes the front's place and, without its own, the front's photo."""
    R = {}

    def walk(o, ph, a, s):
        if isinstance(o, list):
            for v in o:
                walk(v, ph, a, s)
        elif isinstance(o, dict):
            r = o.get("sized") or o
            ph = r["photo"] if isinstance(r.get("photo"), str) else ph
            if isinstance(o.get("a"), (int, float)):
                a = o["a"]
            elif isinstance(o.get("a0"), (int, float)) and isinstance(o.get("a1"), (int, float)):
                a = (o["a0"] + o["a1"]) / 2
            if o.get("side") in ("left", "right"):
                s = o["side"]
            elif s is None and isinstance(o.get("o"), (int, float)) and a is not None:
                s = "left" if o["o"] > float(kl(a) + kr(a)) / 2 else "right"
            for k, v in o.items():
                if not str(k).startswith("light"):
                    walk(v, ph, a, s)
        elif isinstance(o, str) and len(o) == 7 and o[0] == "#" and ph and a is not None:
            R.setdefault(ph, set()).add((round(float(a), 1), s or "left"))

    walk({k: v for k, v in D.items() if isinstance(v, list)}, None, None, None)
    return R


def split(p):
    """pixels of a strip of road -> medians of asphalt and of paint on it, None where there is too little. Paint: well above the road's
    own brightness, and grey. What is neither (cars, leaves, shadow edges) falls away."""
    p = np.asarray(p, float)
    p = p[(p.max(1) < 252) & (p.max(1) > 12)]
    if len(p) < 60:
        return {}
    y = p.mean(1)
    grey = p.max(1) - p.min(1) < .28 * p.max(1)
    if grey.sum() < 40:
        return {}
    h, e = np.histogram(np.log(y[grey]), 40)  # the road is the most common brightness
    m = np.exp(e[int(np.convolve(h, [1, 2, 1], "same").argmax())] + (e[1] - e[0]) / 2)
    road, paint = grey & (abs(np.log(y / m)) < .22), grey & (y > 1.55 * m)
    out = {}
    if road.sum() >= 40:
        out["asphalt"] = [round(float(v), 1) for v in np.median(p[road], 0)]
        if paint.sum() >= max(25, .03 * len(p)):
            q = np.percentile(p[paint], 70, axis=0)
            if 2 < (q.mean() / m) ** 2.2 < 6:  # (more than that is sun beside shade, not paint beside road)
                out["marking"] = [round(float(v), 1) for v in q]
    return out


def road(c, W, along, deep, far):
    P = []
    for a, s in sorted(set(W)):
        A, O = np.meshgrid(np.arange(a - along, a + along, .12), np.arange(.35, deep, .12))
        O = float(kl(a)) - O if s == "left" else float(kr(a)) + O
        X = np.array([at(x, o) for x, o in zip(A.ravel(), O.ravel())]) / [kx, ky] * [KX, KY]
        X = np.c_[X, ground_z(*ao(X[:, 0], X[:, 1]))]
        d = np.hypot(X[:, 0] - c.C[0], X[:, 1] - c.C[1])
        X = X[(d > 2.2) & (d < far)]
        if len(X):
            x, y, ok = c.px(X)
            ok = ok & (y < c.h * .8)
            im = photo(c.name)
            P += list(im[np.clip(y[ok].astype(int), 0, im.shape[0] - 1), np.clip(x[ok].astype(int), 0, im.shape[1] - 1)])
    return split(P) if P else {}


def main(f):
    D = json.loads(Path(f).read_text())
    C = {Path(c.name).stem: c for c in allcams(True)}
    R, no = {}, []
    for ph, W in sorted(cited(D).items()):
        c = C.get(ph)
        r = {}
        if c is not None:
            r = road(c, W, 4, 2.5, 14) or road(c, W, 9, 3.2, 18) or road(c, [(c.a, s) for _, s in W], 9, 3.2, 14)  # (hidden by cars: the road a little further off)
        if r:
            R[ph] = r
        else:
            no.append(ph + ("" if c is not None else " (not in the reconstruction)"))
    e = Path("known_eye.json")
    R.update(json.loads(e.read_text()) if e.exists() else {})
    no = [p for p in no if p.split()[0] not in R]
    Path("joint/known.json").write_text(json.dumps(R, indent=0))
    print(len(R), "photos with road to compare with,", len(no), "without" + (": write known_eye.json for " + ", ".join(no) if no else ""))


if __name__ == "__main__":
    if sys.argv[1:] == ["test"]:
        r = np.random.default_rng(0)
        q = split(np.r_[r.normal((96, 90, 80), 4, (900, 3)), r.normal((210, 200, 180), 6, (120, 3)), r.normal((30, 90, 40), 5, (200, 3))].clip(0, 255))
        assert abs(q["asphalt"][0] - 96) < 3 and abs(q["asphalt"][2] - 80) < 3 and 205 < q["marking"][0] < 220, q
        print("ok")
    else:
        main(sys.argv[1])
