# Shared helpers for the hand-modelled Vietnamese buildings (executed by vnkit_lm.py before the lm/<asset>.py modules:
# "_" sorts first). Building frame: front +z, x to its right, y up; F = frame(bearing, cx, cy) puts it in the model.
from mathutils import Vector


def vn_roof(A, F, w, l, h, y0, col, ridge=None, curl=None, ridge_col=None, n=5):
    """A tiled hip roof with upturned corners (mái đao cong): eave rectangle w (x) × l (z) at y0, a ridge along x of
    length `ridge` (default w - l) at y0 + h; the slopes sag (steeper near the ridge), the four corners turn up by curl
    and flare out a little; hip and main ridges are raised rolls in ridge_col (default the roof's)."""
    ridge = max(0.1, w - l) if ridge is None else max(0.1, ridge)
    curl = 0.08 * min(w, l) + 0.25 if curl is None else curl
    rc = ridge_col or col
    secs, hips = [], [[], [], [], []]
    for k in range(n + 1):
        t = k / n
        f = 1 - (1 - t) ** 1.7
        a = w / 2 - (w / 2 - ridge / 2) * f
        b = max(0.06, l / 2 * (1 - f))
        y = y0 + h * t
        lift, flare = curl * (1 - t) ** 2, 1 + 0.05 * (1 - t) ** 2
        cs = [(-a, b), (a, b), (a, -b), (-a, -b)]
        ring = []
        for i in range(4):
            (x0, z0), (x1, z1) = cs[i], cs[(i + 1) % 4]
            for s in (0.0, 1 / 3, 2 / 3):
                x, z = x0 + (x1 - x0) * s, z0 + (z1 - z0) * s
                if s == 0:
                    ring.append((x * flare, y + lift, z * flare))
                    hips[i].append((x * flare, y + lift + 0.12, z * flare))
                else:
                    ring.append((x, y + lift * 0.12, z))
        secs.append(ring)
    A.add(loft(secs), col, F)  # noqa: F821
    rr = max(0.1, min(0.25, l * 0.02))
    for hp in hips:
        A.add(sweep(hp, rr, 4), rc, F)  # noqa: F821
    top = y0 + h
    A.add(box(ridge + 0.4, rr * 3.2, rr * 2.4), rc, F @ M(0, top + rr * 1.2, 0))  # noqa: F821
    for s in (1, -1):  # the ridge's curled ends
        A.add(sweep([(s * (ridge / 2 + 0.1), top + rr, 0), (s * (ridge / 2 + 0.45), top + rr * 3, 0),
                     (s * (ridge / 2 + 0.35), top + rr * 5.5, 0)], [rr * 1.4, rr * 1.1, rr * 0.5], 4), rc, F)  # noqa: F821


def hall(A, F, w, l, eave, rh, wall, roof, plinth="stone_grey", col="lacquer_red", plinth_h=0.5, bays=None,
         open_front=False, overhang=1.1, ridge=None):
    """A Vietnamese timber hall: stone plinth w × l, walls inset 0.9 m (dark between columns when open_front), red
    columns along the front gallery, and a curved hip roof from the eave height (above the plinth) up by rh."""
    A.add(box(w, plinth_h, l), plinth, F @ M(0, plinth_h / 2, 0))  # noqa: F821
    iw, il = w - 1.8, l - 1.8
    y1 = plinth_h + eave
    A.add(box(iw, eave, il), "dark_opening" if open_front else wall, F @ M(0, plinth_h + eave / 2, 0))  # noqa: F821
    nb = bays or max(3, round(w / 3.4) | 1)
    for i in range(nb + 1):
        x = -iw / 2 + iw * i / nb
        for z in (l / 2 - 0.35, -l / 2 + 0.35):
            A.add(cyl(0.16, 0.18, eave, 6), col, F @ M(x, plinth_h + eave / 2, z))  # noqa: F821
    A.add(box(w - 0.3, 0.35, l - 0.3), "wood_dark", F @ M(0, y1 - 0.15, 0))  # the eave beam
    vn_roof(A, F, w + 2 * overhang, l + 2 * overhang, rh, y1, roof, ridge=ridge)


def tolocal(F, p):
    """Map point (x east, y north, model metres) → building frame (x, z) of F."""
    v = F.inverted() @ Vector((p[0], 0.0, -p[1]))
    return v.x, v.z


def lbox(F, pts):
    """Building-frame bounding box of map points → (cx, cz, width x, depth z)."""
    L = [tolocal(F, p) for p in pts]
    xs, zs = [a for a, _ in L], [b for _, b in L]
    return (max(xs) + min(xs)) / 2, (max(zs) + min(zs)) / 2, max(xs) - min(xs), max(zs) - min(zs)
