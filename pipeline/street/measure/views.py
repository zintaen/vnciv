"""Pictures with a ruler in them, for places and heights read by eye. Frame of the data file: a metres along, o metres left of the axis.
views.py ground OUT.jpg A0 A1 O0 O1 [M_PER_PX]     the ground from straight above (0.02 m a pixel), each spot from the nearest round photo: kerbs, crossings,
                                                   covers, the mouth of a side street. Also past both ends of the axis: a T is measured from its mouth.
views.py side OUT.jpg A0 A1 O...          one side seen straight across: a runs to the right, height upwards, each metre from the round photo right before it, so a trunk
                                                   or a post stands at its true a. One strip for each O (metres left of the axis): what stands on that plane is unbroken and
                                                   its heights are true. For planted rows, where the finder misses half the trees.
views.py fronts OUT.jpg SIDE,A[,O] ...             the house nearest A with a line every metre of height on its front line, from the two round photos that see
                                                   its top best. O: another plane. A wall behind a balcony stands further back than the front line and reads too low
                                                   there: give the O of that wall.
views.py marks OUT.jpg O HEIGHT FOV A0 A1 PHOTO .. a red post every metre on the plane O; PHOTO is a part of its id, or DAY@A: the photo of that day nearest A.
                                                   A thing stands where its foot meets the same post in photos from both sides; one photo is not enough."""
import json
import math
import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent))
import cfg  # noqa: E402,F401
import cv2  # noqa: E402
import numpy as np  # noqa: E402
from axis import KX, KY  # noqa: E402
from flat import allcams, photo  # noqa: E402
from gameframe import at, kx, ky, put  # noqa: E402
from geo import ao  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402
from surface import ground_z  # noqa: E402
from towers import bil, view  # noqa: E402

FONT = ImageFont.load_default(17)
CAMS = [c for c in allcams(True) if c.pano]


def world(a, o, h=0):
    x, y = at(a, o)
    x, y = float(x) / kx * KX, float(y) / ky * KY
    return np.array([x, y, float(ground_z(*ao(x, y))[0]) + h])


def where(c):
    a, o = put(c.C[0] / KX * kx, c.C[1] / KY * ky)
    return float(a), float(o)


def say(g, x, y, t, fill="yellow"):
    g.text((float(x), float(y)), t, font=FONT, fill=fill, stroke_width=2, stroke_fill="black")


def sheet(I, out, cols=2):
    if not I:
        sys.exit("no round photo sees it")
    w, h = I[0].size
    S = Image.new("RGB", (w * min(cols, len(I)), h * -(-len(I) // cols)))
    for k, i in enumerate(I):
        S.paste(i, (k % cols * w, k // cols * h))
    S.save(out, quality=88)
    print(out, S.size)


def ground(out, a0, a1, o0, o1, px=.02):
    a0, a1, o0, o1, px = map(float, (a0, a1, o0, o1, px))
    if (a1 - a0) * (o1 - o0) / px**2 > 6e7:
        sys.exit("too large: a smaller window, or more metres a pixel")
    a, o = np.meshgrid(np.arange(a0, a1, px), np.arange(o1, o0, -px))
    # ponytail: positions every half metre along, straight in between; the frame turns slowly, so that is under a pixel
    K = np.arange(a0 - .5, a1 + 1, .5)
    E = np.array([[at(k, s) for s in (0., 1.)] for k in K]) / [kx, ky] * [KX, KY]
    B, N = E[:, 0], E[:, 1] - E[:, 0]
    P = np.dstack([np.interp(a, K, B[:, i]) + o * np.interp(a, K, N[:, i]) for i in (0, 1)])
    ma, mo = ao(P[..., 0].ravel(), P[..., 1].ravel())
    X = np.dstack([P, ground_z(ma, mo).reshape(a.shape)])
    near, best = np.full(a.shape, 14.), np.full(a.shape, -1)
    for j, c in enumerate(CAMS):  # (under 1.7 m the car itself is in the way)
        d = np.hypot(*(P - c.C[:2]).transpose(2, 0, 1))
        k = (d < near) & (d > 1.7)
        near[k], best[k] = d[k], j
    g = np.zeros((*a.shape, 3), np.uint8)
    for j, c in enumerate(CAMS):
        w = best == j
        if w.any():
            x, y, _ = c.px(X[w])
            g[w] = bil(photo(c.name), x[:, None], y[:, None], True)[:, 0]
    g = g[..., ::-1].copy()
    for v in range(int(np.ceil(a0)), int(a1) + 1):
        x = int((v - a0) / px)
        cv2.line(g, (x, 0), (x, 12 if v % 5 else g.shape[0]), (0, 255, 255), 1)
        v % 5 or cv2.putText(g, str(v), (x + 3, 24), 0, .8, (0, 255, 255), 2)
    for v in range(int(np.ceil(o0)), int(o1) + 1):
        y = int((o1 - v) / px)
        cv2.line(g, (0, y), (12 if v % 5 else g.shape[1], y), (0, 255, 0), 1)
        v % 5 or cv2.putText(g, f"o{v}", (4, y - 4), 0, .8, (0, 255, 0), 2)
    cv2.imwrite(out, g)
    print(out, g.shape[1::-1], f"{(best >= 0).mean():.0%} seen; along {a0:g} to {a1:g}, left is up")


def side(out, a0, a1, *planes, px=1 / 42, top=11.):
    a0, a1, R = float(a0), float(a1), []
    A, Z = np.arange(a0, a1, px), np.arange(top, -.6, -px)
    C = [where(c)[0] for c in CAMS]
    near = np.array([min(range(len(C)), key=lambda i: abs(C[i] - a)) for a in np.arange(a0, a1 + .5, .25)])[(np.arange(len(A)) * px / .25).astype(int)]
    for o in map(float, planes):
        X = np.array([world(a, o) for a in np.arange(a0, a1 + .5, .5)])
        X = np.stack([np.interp(A, np.arange(a0, a1 + .5, .5), X[:, i]) for i in range(3)], 1)
        g = np.zeros((len(Z), len(A), 3), np.uint8)
        for i in set(near):
            k = near == i
            q = np.broadcast_to(X[k], (len(Z), k.sum(), 3)).copy()
            q[..., 2] += Z[:, None]
            x, y, _ = CAMS[i].px(q.reshape(-1, 3))
            g[:, k] = bil(photo(CAMS[i].name), x[:, None], y[:, None], True).reshape(len(Z), -1, 3)
        im = Image.fromarray(g)
        d = ImageDraw.Draw(im)
        for a in range(math.ceil(a0), int(a1) + 1):
            x = (a - a0) / px
            d.line([x, 0, x, 8 if a % 5 else im.height], fill="yellow")
            a % 5 or say(d, x + 3, 2, str(a))
        for z in range(0, int(top), 2):
            d.line([0, (top - z) / px, 14, (top - z) / px], fill="lime", width=3)
            say(d, 16, (top - z) / px - 10, str(z), "lime")
        say(d, 60, im.height - 26, f"o {o:g}", "cyan")
        R.append(im)
    sheet(R, out, 1)


def fronts(out, *Q):
    D, I = json.load(open("street.json")), []
    for q in Q:
        s, a, *oo = q.split(",")
        f = min((f for f in D["fronts"] if f["side"] == s), key=lambda f: abs((f["a0"] + f["a1"]) / 2 - float(a)))
        o, m, up, R = float(oo[0]) if oo else f["o"], (f["a0"] + f["a1"]) / 2, 1 if s == "left" else -1, []
        aim, foot = world(m, o, (f.get("top") or 8) * .8), world(m, o)[2]
        for d, c in sorted(((float(np.linalg.norm(c.C[:2] - aim[:2])), c) for c in CAMS), key=lambda t: t[0]):
            ca, co = where(c)
            if d > 6 and abs(ca - m) < 1.3 * max((o - co) * up, .1) and all(abs(d - e[0]) > 1 for e in R):
                R.append((d, c))
        for d, c in sorted(R, key=lambda t: -t[0])[:2]:
            im, to = view(c, aim, 34 if d > 15 else 50, 800, 900)
            g = ImageDraw.Draw(im)
            for h in range(0, 31):
                P = [to(np.array([*world(e, o)[:2], foot + h])) for e in (f["a0"], f["a1"])]
                if all(p[2] for p in P):
                    g.line([(float(p[0]), float(p[1])) for p in P], fill="red" if h % 5 == 0 else "yellow", width=2 if h % 5 == 0 else 1)
                    say(g, P[1][0] + 3, P[1][1] - 9, str(h), "white")
            say(g, 6, 6, f"{s} {f['a0']} to {f['a1']} o {o} top {f.get('top')} storeys {f.get('storeys')} {c.date} {d:.0f} m")
            I.append(im)
    sheet(I, out, 4)


def marks(out, o, h, fov, a0, a1, *W):
    o, h, fov, a0, a1 = map(float, (o, h, fov, a0, a1))
    I = []
    for w in W:
        if "@" in w:
            day, a = w.split("@")
            c = min((c for c in CAMS if c.date == day), key=lambda c: abs(where(c)[0] - float(a)), default=None)
        else:
            c = next((c for c in CAMS if w in c.name), None)
        if c is None:
            print("no round photo", w)
            continue
        im, to = view(c, world((a0 + a1) / 2, o, h), fov, 1000, 700)
        g = ImageDraw.Draw(im)
        for v in np.arange(np.ceil(a0), a1 + .1):
            p, q = to(world(v, o)), to(world(v, o, 5))
            if p[2] and q[2]:
                g.line([(float(p[0]), float(p[1])), (float(q[0]), float(q[1]))], fill="red")
                say(g, p[0] - 8, p[1], f"{v:.0f}")
        say(g, 5, 5, "{} {} from a {:.1f} o {:.1f}".format(c.date, c.name[-20:], *where(c)))
        I.append(im)
    sheet(I, out)


if __name__ == "__main__":
    f = dict(ground=ground, side=side, fronts=fronts, marks=marks).get(sys.argv[1] if len(sys.argv) > 3 else "")
    f(*sys.argv[2:]) if f else sys.exit(__doc__)
