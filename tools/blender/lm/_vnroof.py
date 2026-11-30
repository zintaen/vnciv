# Shared helpers for the hand-modelled Vietnamese buildings (executed by vnkit_lm.py before the lm/<asset>.py modules:
# "_" sorts first). Building frame: front +z, x to its right, y up; F = frame(bearing, cx, cy) puts it in the model.
from mathutils import Vector


def vn_roof(A, F, w, l, h, y0, col, ridge=None, curl=None, ridge_col=None, n=5, orn=None, fascia="wood_dark"):
    """A tiled hip roof with upturned corners (mái đao cong): eave rectangle w (x) × l (z) at y0, a ridge along x of
    length `ridge` (default w - l) at y0 + h; the slopes sag (steeper near the ridge), the four corners turn up by curl
    and flare out a little; hip and main ridges are raised rolls in ridge_col (default the roof's), a dark eave board
    (fascia) under the tiles, and at each corner the curled hook (đầu đao) rising off the hip. orn: the ridge's crown —
    "dragons" (lưỡng long chầu nguyệt: two dragons facing a moon disc), "gourd" (a bầu rượu finial) or None."""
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
    if fascia and w * l > 40:  # the eave board along the lowest ring, just under it (not on the small roofs)
        e = secs[0]
        A.add(loft([[(x, y - 0.06, z) for x, y, z in e], [(x * 0.985, y - 0.32, z * 0.985) for x, y, z in e]]), fascia, F)  # noqa: F821
    for hp in hips:
        A.add(sweep(hp, rr, 3), rc, F)  # noqa: F821
        (x0, y0_, z0), (x1, y1_, z1) = hp[0], hp[1]  # the hook: up and out off the hip's foot
        dx, dz = x0 - x1, z0 - z1
        d = max(1e-6, (dx * dx + dz * dz) ** 0.5)
        k = min(0.8, 0.2 + curl * 0.9)
        A.add(sweep([(x0, y0_, z0), (x0 + dx / d * k * 0.55, y0_ + k * 0.35, z0 + dz / d * k * 0.55),  # noqa: F821
                     (x0 + dx / d * k * 0.75, y0_ + k * 0.85, z0 + dz / d * k * 0.75),
                     (x0 + dx / d * k * 0.45, y0_ + k * 1.05, z0 + dz / d * k * 0.45)], [rr * 1.3, rr * 1.1, rr * 0.8, rr * 0.3], 3), rc, F)
    top = y0 + h
    A.add(box(ridge + 0.4, rr * 3.2, rr * 2.4), rc, F @ M(0, top + rr * 1.2, 0))  # noqa: F821
    for s in (1, -1):  # the ridge's curled ends
        A.add(sweep([(s * (ridge / 2 + 0.1), top + rr, 0), (s * (ridge / 2 + 0.45), top + rr * 3, 0),
                     (s * (ridge / 2 + 0.35), top + rr * 5.5, 0)], [rr * 1.4, rr * 1.1, rr * 0.5], 4), rc, F)  # noqa: F821
    yt = top + rr * 2.4
    if orn == "dragons" and ridge > 1.2:
        q = min(ridge * 0.32, 2.4)  # each dragon's length along the ridge
        g = q / 2.4
        A.add(cyl(0.38 * g + 0.08, 0.38 * g + 0.08, 0.08, 12), "gilt", F @ M(0, yt + 0.45 * g + 0.1, 0, pi / 2, 0, 0))  # noqa: F821
        for s in (1, -1):  # the bodies arching toward the moon, heads raised, tails curled at the far end
            pts = [(s * (0.25 * g + q * t), yt + (0.15 + 0.5 * sin(pi * t * 1.6) * (1 - t) + 0.9 * max(0, t - 0.8) * 5) * g, 0)
                   for t in (0.0, 0.2, 0.4, 0.6, 0.8, 0.95)]  # noqa: F821
            A.add(sweep(pts, [0.16 * g + 0.04, 0.14 * g + 0.04, 0.12 * g + 0.03, 0.1 * g + 0.03, 0.07 * g + 0.02, 0.03], 5), rc, F)  # noqa: F821
            A.add(sphere(0.2 * g + 0.05, 6, 4), rc, F @ M(s * 0.3 * g, yt + 0.32 * g, 0, 0, 0, 0, 1.4, 1, 0.9))  # noqa: F821
    elif orn == "gourd":
        A.add(lathe([(0.0, yt), (0.28, yt + 0.12), (0.18, yt + 0.45), (0.3, yt + 0.7), (0.0, yt + 1.15)], 8), rc, F)  # noqa: F821


def hall(A, F, w, l, eave, rh, wall, roof, plinth="stone_grey", col="lacquer_red", plinth_h=0.5, bays=None,
         open_front=False, overhang=1.1, ridge=None, orn=None, damp=None, doors="wood_dark"):
    """A Vietnamese timber hall: stone plinth w × l with steps at the front, walls inset 0.9 m (a darker damp band at
    their foot; dark between the columns when open_front, else panelled wooden doors in the middle bays), red columns
    on stone bases along the front and back galleries, and a curved hip roof from the eave height up by rh."""
    A.add(box(w, plinth_h, l), plinth, F @ M(0, plinth_h / 2, 0), bev=0.04)  # noqa: F821
    A.add(box(min(4.0, w * 0.4), plinth_h * 0.5, 0.45), plinth, F @ M(0, plinth_h * 0.25, l / 2 + 0.22))  # noqa: F821  # the step
    iw, il = w - 1.8, l - 1.8
    y1 = plinth_h + eave
    A.add(box(iw, eave, il), "dark_opening" if open_front else wall, F @ M(0, plinth_h + eave / 2, 0))  # noqa: F821
    if damp and not open_front:
        A.add(box(iw + 0.04, 0.6, il + 0.04), damp, F @ M(0, plinth_h + 0.3, 0))  # noqa: F821
    nb = bays or max(3, round(w / 3.4) | 1)
    for i in range(nb + 1):
        x = -iw / 2 + iw * i / nb
        for z in (l / 2 - 0.35, -l / 2 + 0.35) if open_front else (l / 2 - 0.35,):  # (walled: the back row is in the wall)
            A.add(cyl(0.16, 0.18, eave, 6), col, F @ M(x, plinth_h + eave / 2, z))  # noqa: F821
            if z > 0:
                A.add(box(0.48, 0.18, 0.48), plinth, F @ M(x, plinth_h + 0.09, z))  # noqa: F821  # the column's stone base
    if not open_front and doors:
        for i in range(nb):
            if abs(i - (nb - 1) / 2) <= 1:  # the three middle bays: wooden doors
                x = -iw / 2 + iw * (i + 0.5) / nb
                A.add(box(iw / nb * 0.8, eave * 0.75, 0.08), doors, F @ M(x, plinth_h + eave * 0.375, il / 2 + 0.04))  # noqa: F821
    A.add(box(w - 0.3, 0.35, l - 0.3), "wood_dark", F @ M(0, y1 - 0.15, 0))  # the eave beam
    vn_roof(A, F, w + 2 * overhang, l + 2 * overhang, rh, y1, roof, ridge=ridge, orn=orn)


def tolocal(F, p):
    """Map point (x east, y north, model metres) → building frame (x, z) of F."""
    v = F.inverted() @ Vector((p[0], 0.0, -p[1]))
    return v.x, v.z


def lbox(F, pts):
    """Building-frame bounding box of map points → (cx, cz, width x, depth z)."""
    L = [tolocal(F, p) for p in pts]
    xs, zs = [a for a, _ in L], [b for _, b in L]
    return (max(xs) + min(xs)) / 2, (max(zs) + min(zs)) / 2, max(xs) - min(xs), max(zs) - min(zs)
