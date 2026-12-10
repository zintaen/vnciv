# Shared helpers for the hand-modelled Vietnamese buildings (executed by vnkit_lm.py before the lm/<asset>.py modules:
# "_" sorts first). Building frame: front +z, x to its right, y up; F = frame(bearing, cx, cy) puts it in the model.
from mathutils import Vector


def _cyl_open(r0, r1, h, seg=16):
    return loft([[(r0 * cos(2 * pi * k / seg), -h / 2, r0 * sin(2 * pi * k / seg)) for k in range(seg)],  # noqa: F821
                 [(r1 * cos(2 * pi * k / seg), h / 2, r1 * sin(2 * pi * k / seg)) for k in range(seg)]], caps=False)  # noqa: F821


def _sweep_open(pts, radius, seg=16):
    pts = [Vector(p) for p in pts]
    rad = radius if isinstance(radius, (list, tuple)) else [radius] * len(pts)
    secs, prev_n = [], None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if prev_n is None:
            up = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
            nrm = t.cross(up).normalized()
        else:
            nrm = (prev_n - t * prev_n.dot(t)).normalized()
        prev_n = nrm
        bi = t.cross(nrm).normalized()
        secs.append([p + (nrm * cos(2 * pi * k / seg) + bi * sin(2 * pi * k / seg)) * rad[i] for k in range(seg)])  # noqa: F821
    return loft(secs, caps=False)  # noqa: F821


def vn_roof(A, F, w, l, h, y0, col, ridge=None, curl=None, ridge_col=None, n=5, orn=None, fascia="wood_dark", seg=16):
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
    A.add(loft_tri_caps(secs), col, F)  # noqa: F821
    rr = max(0.1, min(0.25, l * 0.02))
    if fascia and w * l > 40:  # the eave board along the lowest ring, just under it (not on the small roofs)
        e = secs[0]
        A.add(loft_tri_caps([[(x, y - 0.06, z) for x, y, z in e], [(x * 0.985, y - 0.32, z * 0.985) for x, y, z in e]]), fascia, F)  # noqa: F821
    sw_fn = _sweep_open if n <= 3 else sweep  # noqa: F821
    for hp in hips:
        hp_pts = [hp[0], hp[-1]] if (n <= 3 and len(hp) > 2) else hp
        A.add(sw_fn(hp_pts, rr, seg), rc, F)  # noqa: F821
        (x0, y0_, z0), (x1, y1_, z1) = hp[0], hp[1]  # the hook: up and out off the hip's foot
        dx, dz = x0 - x1, z0 - z1
        d = max(1e-6, (dx * dx + dz * dz) ** 0.5)
        k = min(0.8, 0.2 + curl * 0.9)
        if n <= 3:
            A.add(sw_fn([(x0, y0_, z0), (x0 + dx / d * k * 0.55, y0_ + k * 0.95, z0 + dz / d * k * 0.55)],
                        [rr * 1.3, rr * 0.35], seg), rc, F)
        else:
            A.add(sweep([(x0, y0_, z0), (x0 + dx / d * k * 0.55, y0_ + k * 0.35, z0 + dz / d * k * 0.55),  # noqa: F821
                         (x0 + dx / d * k * 0.75, y0_ + k * 0.85, z0 + dz / d * k * 0.75),
                         (x0 + dx / d * k * 0.45, y0_ + k * 1.05, z0 + dz / d * k * 0.45)], [rr * 1.3, rr * 1.1, rr * 0.8, rr * 0.3], seg), rc, F)
    top = y0 + h
    A.add(box(ridge + 0.4, rr * 3.2, rr * 2.4), rc, F @ M(0, top + rr * 1.2, 0))  # noqa: F821
    for s in (1, -1):  # the ridge's curled ends
        if n <= 3:
            A.add(sw_fn([(s * (ridge / 2 + 0.1), top + rr, 0),
                         (s * (ridge / 2 + 0.35), top + rr * 5.2, 0)], [rr * 1.4, rr * 0.5], seg), rc, F)
        else:
            A.add(sweep([(s * (ridge / 2 + 0.1), top + rr, 0), (s * (ridge / 2 + 0.45), top + rr * 3, 0),
                         (s * (ridge / 2 + 0.35), top + rr * 5.5, 0)], [rr * 1.4, rr * 1.1, rr * 0.5], seg), rc, F)  # noqa: F821
    yt = top + rr * 2.4
    if orn == "dragons" and ridge > 1.2:
        q = min(ridge * 0.32, 2.4)  # each dragon's length along the ridge
        g = q / 2.4
        A.add(cyl(0.38 * g + 0.08, 0.38 * g + 0.08, 0.08, max(16, seg)), "gilt", F @ M(0, yt + 0.45 * g + 0.1, 0, pi / 2, 0, 0))  # noqa: F821
        for s in (1, -1):  # the bodies arching toward the moon, heads raised, tails curled at the far end
            pts = [(s * (0.25 * g + q * t), yt + (0.15 + 0.5 * sin(pi * t * 1.6) * (1 - t) + 0.9 * max(0, t - 0.8) * 5) * g, 0)
                   for t in (0.0, 0.33, 0.67, 0.95)] if n <= 3 else [
                  (s * (0.25 * g + q * t), yt + (0.15 + 0.5 * sin(pi * t * 1.6) * (1 - t) + 0.9 * max(0, t - 0.8) * 5) * g, 0)
                  for t in (0.0, 0.2, 0.4, 0.6, 0.8, 0.95)]  # noqa: F821
            rads = ([0.16 * g + 0.04, 0.13 * g + 0.03, 0.08 * g + 0.02, 0.03] if n <= 3 else
                    [0.16 * g + 0.04, 0.14 * g + 0.04, 0.12 * g + 0.03, 0.1 * g + 0.03, 0.07 * g + 0.02, 0.03])
            A.add(sw_fn(pts, rads, max(12, seg)), rc, F)
            A.add(sphere(0.2 * g + 0.05, max(12, seg), 6 if n <= 3 else 8), rc, F @ M(s * 0.3 * g, yt + 0.32 * g, 0, 0, 0, 0, 1.4, 1, 0.9))  # noqa: F821
    elif orn == "gourd":
        A.add(lathe([(0.0, yt), (0.28, yt + 0.12), (0.18, yt + 0.45), (0.3, yt + 0.7), (0.0, yt + 1.15)], max(16, seg)), rc, F)  # noqa: F821


def hall(A, F, w, l, eave, rh, wall, roof, plinth="stone_grey", col="lacquer_red", plinth_h=0.5, bays=None,
         open_front=False, overhang=1.1, ridge=None, orn=None, damp=None, doors="wood_dark", col_seg=16, rseg=16, door_frames=True, rn=5):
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
            A.add(_cyl_open(0.16, 0.18, eave, col_seg), col, F @ M(x, plinth_h + eave / 2, z))  # noqa: F821
            if z > 0:
                A.add(box(0.48, 0.18, 0.48), plinth, F @ M(x, plinth_h + 0.09, z))  # noqa: F821  # the column's stone base
    if not open_front and doors:
        for i in range(nb):
            if abs(i - (nb - 1) / 2) <= 1:  # the three middle bays: recessed panelled wooden doors
                x = -iw / 2 + iw * (i + 0.5) / nb
                dw, dh = iw / nb * 0.8, eave * 0.75
                if door_frames:
                    for sx in (-1, 1):
                        A.add(box(0.10, dh, 0.16), "wood_dark", F @ M(x + sx * (dw / 2 + 0.05), plinth_h + dh / 2, il / 2 + 0.04))  # noqa: F821
                    A.add(box(dw + 0.20, 0.12, 0.18), "wood_dark", F @ M(x, plinth_h + dh + 0.06, il / 2 + 0.04))  # noqa: F821
                A.add(box(dw, dh, 0.05), doors, F @ M(x, plinth_h + dh / 2, il / 2 + 0.01))  # noqa: F821
    A.add(box(w - 0.3, 0.35, l - 0.3), "wood_dark", F @ M(0, y1 - 0.15, 0))  # the eave beam
    vn_roof(A, F, w + 2 * overhang, l + 2 * overhang, rh, y1, roof, ridge=ridge, orn=orn, n=rn, seg=rseg)


def tolocal(F, p):
    """Map point (x east, y north, model metres) → building frame (x, z) of F."""
    v = F.inverted() @ Vector((p[0], 0.0, -p[1]))
    return v.x, v.z


def lbox(F, pts):
    """Building-frame bounding box of map points → (cx, cz, width x, depth z)."""
    L = [tolocal(F, p) for p in pts]
    xs, zs = [a for a, _ in L], [b for _, b in L]
    return (max(xs) + min(xs)) / 2, (max(zs) + min(zs)) / 2, max(xs) - min(xs), max(zs) - min(zs)
