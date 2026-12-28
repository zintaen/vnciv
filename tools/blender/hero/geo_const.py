"""Shapes that both the modelling (geo.py) and the painting (paint.py) need: the breastplate's cut and the cape's."""
import numpy as np

# half of the breastplate's outline (metres on the rolled-out chest: way round, height), its drum's centre, its map window
PLATE = [(0, 1.262), (0.035, 1.266), (0.07, 1.285), (0.092, 1.297), (0.112, 1.285), (0.122, 1.25), (0.132, 1.205), (0.158, 1.165), (0.196, 1.135),
         (0.206, 1.09), (0.196, 1.045), (0.165, 1.012), (0.115, 0.99), (0.055, 0.978), (0, 0.974)]
PC = (0.0, 1.142)
PLATE_BOX = (-0.215, 0.96, 0.215, 1.31)
CAPE = dict(top=0.60, bottom=0.98, length=0.985, nu=37, nv=43)  # the flag's cut (m, before the figure's scale)

# hero F: the double yoke's cut like PLATE, and the maps' rectangles (px): silk 2048, gold 1024
YOKE = [(0, 1.284), (0.04, 1.288), (0.074, 1.298), (0.099, 1.294), (0.120, 1.266), (0.134, 1.230), (0.146, 1.192), (0.118, 1.163), (0.06, 1.145), (0, 1.139)]
YOKE_BOX = (-0.16, 1.12, 0.16, 1.312)
SILK = dict(body=(0, 0, 1480, 2048), legs=(4, 1016, 1472, 1028), panel=(1486, 4, 558, 1080), yoke=(1486, 1092, 558, 336), collar=(1486, 1436, 558, 100))
GOLD = dict(cuff=(4, 4, 1016, 330), clasp=(4, 340, 300, 300), button=(312, 340, 100, 100), shoe=(420, 338, 600, 308), strap=(4, 650, 1016, 60), cord=(4, 716, 1016, 60), sole=(4, 782, 1016, 238))


def spline(pts, n, closed=False):
    """Catmull–Rom through pts, n points even in arc length."""
    p = np.asarray(pts, float)
    q = np.vstack([p[-1:], p, p[:2]]) if closed else np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for k in range(1, len(q) - 2):
        t = np.linspace(0, 1, 24, endpoint=False)[:, None]
        a, b, c, d = q[k - 1], q[k], q[k + 1], q[k + 2]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    c = np.vstack(out + ([q[1:2]] if closed else [q[-2:-1]]))
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
    x = np.linspace(0, s[-1], n + 1)[:-1] if closed else np.linspace(0, s[-1], n)
    return np.stack([np.interp(x, s, c[:, k]) for k in range(p.shape[1])], 1)

# the brows, per face: height over the eye's middle, half thickness, arch, how far the outer end sinks, inner and outer end (from
# the pupil outward, m)
BROW = {"M": dict(a=(.0190, .0039, .0030, .0014, -.0160, .0270), b=(.0190, .0048, .0034, .0030, -.0155, .0262), c=(.0186, .0036, .0046, -.0010, -.0160, .0285)),
        "F": dict(a=(.0208, .0030, .0030, .0040, -.0150, .0255), b=(.0212, .0037, .0008, .0022, -.0150, .0235), c=(.0205, .0026, .0056, .0020, -.0150, .0275))}
# the lids' fold: height over the eye's middle (m), how deep; and the lips' height over and under their line
LID = {"M": dict(a=(.0080, .9), b=(.0086, 1.0), c=(.0066, .35)), "F": dict(a=(.0084, 1.0), b=(.0092, 1.0), c=(.0070, .55))}
LIPS = {"M": dict(a=(.0068, .0084), b=(.0076, .0098), c=(.0056, .0074)), "F": dict(a=(.0070, .0086), b=(.0078, .0096), c=(.0068, .0092))}


def brow_at(t, b, p):
    """Place on a brow: t 0..1 outward, b −1..1 across → (x from the pupil, y over the eye's middle)."""
    h, w, arch, sink, x0, x1 = p; k = np.clip(t, 0, 1); full = np.interp(k, [0, .10, .45, .8, 1], [.62, .95, 1, .62, .16])
    return x0 + (x1 - x0) * t, h + arch * np.sin(np.pi * np.clip(k * 1.05, 0, 1) ** 1.25 * .80) - sink * k ** 3 + b * w * full
