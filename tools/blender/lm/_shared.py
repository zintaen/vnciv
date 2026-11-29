# Shared helpers of the tier-A landmark modules (executed by vnkit_lm.py before the models; `_*.py` here are helpers):
# polygon offset, the building frame and wall features of hand-modelled facades (lm/*.py of every scene).


def offset(poly, d):
    """A simple polygon (map frame) moved out by d metres (in when d < 0), mitred, the mitre capped at 3 d."""
    a = sum(poly[i - 1][0] * poly[i][1] - poly[i][0] * poly[i - 1][1] for i in range(len(poly)))
    s = 1 if a > 0 else -1  # outward normal of a counter-clockwise ring is (dy, -dx)
    out = []
    n = len(poly)
    for i in range(n):
        (x0, y0), (x1, y1), (x2, y2) = poly[i - 1], poly[i], poly[(i + 1) % n]
        l0 = hypot(x1 - x0, y1 - y0) or 1
        l1 = hypot(x2 - x1, y2 - y1) or 1
        n0 = (s * (y1 - y0) / l0, -s * (x1 - x0) / l0)
        n1 = (s * (y2 - y1) / l1, -s * (x2 - x1) / l1)
        bx, by = n0[0] + n1[0], n0[1] + n1[1]
        bl = hypot(bx, by) or 1
        k = min(3.0, 1 / max(0.33, (bx * n0[0] + by * n0[1]) / bl))
        out.append((x1 + bx / bl * d * k, y1 + by / bl * d * k))
    return out


# --- building-frame helpers for the hand-modelled facades (lm/*.py): a model is drawn in frame(b) (front +z toward the
# compass bearing b, x across) and every wall feature in a face matrix (the wall plane at z = 0, outward +z) -------------
def local(L, b, poly=None):
    """The row's OSM outline (or a map-frame polygon around its centroid, as parts() gives) in the frame of frame(b):
    (x across, z toward the front), metres."""
    cb, sb = cos(b), sin(b)
    return [(-x * cb + y * sb, x * sb + y * cb) for x, y in (ring(L) if poly is None else poly)]


def face(B, x, z, ry=0.0, y=0.0):
    """A wall's matrix: B @ the point (x, y, z) of the building frame, turned so local +z is the wall's outward normal
    (ry 0 front, pi back, pi/2 the +x side, -pi/2 the -x side)."""
    return B @ M(x, y, z, 0, ry, 0)


def xy_slab(poly, z0, z1):
    """An outline in the x-y plane [(x, y)…] extruded along z (facade panels, arches, gables, wedge roofs)."""
    return loft([[(x, y, z0) for x, y in poly], [(x, y, z1) for x, y in poly]])


def arch(w, h, seg=6, pointed=0.0):
    """A round-arched opening outline (bottom centre at 0); pointed > 0 lifts the crown (a Gothic lancet)."""
    r = w / 2
    s = max(0.01, h - r - pointed)
    pts = [(r, 0.0)]
    for k in range(seg + 1):
        a = pi * k / seg
        pts.append((r * cos(a), s + r * sin(a) + pointed * sin(a) ** 4))
    return pts + [(-r, 0.0)]


def opening(A, F, x, y, w, h, col="glass_dark", trim=None, seg=6, pointed=0.0, d=0.12, fw=0.22):
    """A window or door on a wall: a stone surround (trim, fw wide) and the opening a few cm proud of it."""
    if trim:
        A.add(xy_slab([(px + x, py + y - fw * 0.5) for px, py in arch(w + 2 * fw, h + fw * 1.5, seg, pointed)], -0.05, d), trim, F)
    A.add(xy_slab([(px + x, py + y) for px, py in arch(w, h, seg, pointed)], -0.05, d + 0.04), col, F)


def oculus(A, F, x, y, r, col="glass_stained", trim=None, seg=12, d=0.12, fw=0.3):
    if trim:
        A.add(cyl(r + fw, r + fw, d + 0.05, seg), trim, F @ M(x, y, d / 2 - 0.025, pi / 2, 0, 0))
    A.add(cyl(r, r, d + 0.13, seg), col, F @ M(x, y, d / 2 + 0.015, pi / 2, 0, 0))


def band(A, F, x0, x1, y, h, col, d=0.25):
    """A string course / cornice along a wall from x0 to x1 at height y (h tall, d proud)."""
    A.add(box(x1 - x0, h, d + 0.05), col, F @ M((x0 + x1) / 2, y + h / 2, d / 2 - 0.025))


def mansard(w, l, h, inset, y0=0.0, curve=0.0, n=3):
    """A pavilion roof: a w × l rectangle rising h, its flat top inset on every side; curve > 0 bows the slopes out
    (steep at the eaves, flatter at the top: the French dômes)."""
    secs = []
    for k in range(n + 1):
        t = k / n
        s = inset * t ** (1 + curve)
        x, z = w / 2 - s, l / 2 - s
        yy = y0 + h * t
        secs.append([(-x, yy, -z), (x, yy, -z), (x, yy, z), (-x, yy, z)])
    return loft(secs)


def halfpoly(r, n, cz=0.0, cx=0.0, rz=None):
    """Half a regular 2n-gon of radius r (rz along z) bulging toward -z from the line z = cz: [(x, z)…] for prisms."""
    rz = r if rz is None else rz
    return [(cx + r * cos(pi * k / n), cz - rz * sin(pi * k / n)) for k in range(n + 1)]


def bays(A, F, x0, x1, pitch, rows, skip=(), pil=None):
    """Windows in even bays along a wall from x0 to x1 (about `pitch` apart): rows = [(y, w, h, col, trim, seg)…] (seg 0:
    a square-headed window), none in the `skip` ranges [(xa, xb)…]; pil = (colour, width, top): a pilaster between bays."""
    n = max(1, round((x1 - x0) / pitch))
    p = (x1 - x0) / n
    for i in range(n):
        x = x0 + p * (i + 0.5)
        if any(a <= x <= b for a, b in skip):
            continue
        for y, w, h, col, trim, seg in rows:
            if seg:
                opening(A, F, x, y, w, h, col, trim, seg)
            else:
                if trim:
                    A.add(box(w + 0.4, h + 0.4, 0.12), trim, F @ M(x, y + h / 2, 0.03))
                A.add(box(w, h, 0.14), col, F @ M(x, y + h / 2, 0.06))
        if pil and i < n - 1:
            A.add(box(pil[1], pil[2], 0.3), pil[0], F @ M(x + p / 2, pil[2] / 2, 0.1))


def balustrade(A, F, x0, x1, y, col, h=0.9, d=0.4):
    """A parapet balustrade: base, top rail and a post every 2 m with dark gaps between (from afar: the balusters)."""
    A.add(box(x1 - x0, 0.2, d), col, F @ M((x0 + x1) / 2, y + 0.1, d / 2))
    A.add(box(x1 - x0, 0.18, d + 0.06), col, F @ M((x0 + x1) / 2, y + h - 0.09, d / 2))
    A.add(box(x1 - x0, h - 0.38, d * 0.5), "dark_opening", F @ M((x0 + x1) / 2, y + h / 2, d * 0.25))
    n = max(1, round((x1 - x0) / 2.0))
    for i in range(n + 1):
        A.add(box(0.3, h - 0.38, d * 0.7), col, F @ M(x0 + (x1 - x0) * i / n, y + h / 2, d * 0.45))


def inside_xz(poly, x, z):
    c = False
    for i in range(len(poly)):
        (x0, z0), (x1, z1) = poly[i - 1], poly[i]
        if (z0 > z) != (z1 > z) and x < x0 + (z - z0) * (x1 - x0) / (z1 - z0):
            c = not c
    return c


def walls(poly, min_len=4.0):
    """Each wall of an outline [(x, z)…] longer than min_len → (mid x, mid z, ry facing out, length)."""
    for i in range(len(poly)):
        (x0, z0), (x1, z1) = poly[i - 1], poly[i]
        ln = hypot(x1 - x0, z1 - z0)
        if ln < min_len:
            continue
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        nx, nz = (z1 - z0) / ln, -(x1 - x0) / ln
        if inside_xz(poly, mx + nx * 0.3, mz + nz * 0.3):
            nx, nz = -nx, -nz
        yield mx, mz, atan2(nx, nz), ln


def colonial(A, B, poly, h, wall, trim, roof, floors=2, pitch=3.4, rise=2.6, inset=2.6, win="glass_dark", arched=True):
    """A plain colonial block on an outline [(x, z)…] of the frame B: rendered walls to h with a plinth and cornice, a
    window per bay on every floor of every wall (arched on the top floor), and a hipped roof (the outline inset by `inset`
    as it rises; rise 0: a flat roof behind a balustrade)."""
    A.add(prism(poly, h), wall, B)
    A.add(prism(offset(poly, 0.2), 0.9), trim, B)
    A.add(prism(offset(poly, 0.3), 0.5, h - 0.5), trim, B)
    if rise:
        A.add(loft([[(x, h, z) for x, z in offset(poly, 0.5)], [(x, h + rise, z) for x, z in offset(poly, -inset)]]), roof, B)
    fh = (h - 1.0) / floors
    top = floors - 1  # (a surround on the top floor only: the triangle budget)
    rows = [(1.0 + fh * k + fh * 0.18, 1.3, fh * 0.55, win, trim if k == top else None, 4 if arched and k == top else 0)
            for k in range(floors)]
    for mx, mz, ry, ln in walls(poly):
        F = face(B, mx, mz, ry)
        bays(A, F, -ln / 2 + 0.8, ln / 2 - 0.8, pitch, rows)
        if not rise:
            balustrade(A, F, -ln / 2, ln / 2, h, trim, 0.8, 0.3)


def vn_flag(A, m, fw=3.0):
    """The national flag (2:3, red with the yellow five-pointed star) flying +x from a staff at m's origin (its centre
    height), both faces."""
    fh, cx = fw * 2 / 3, fw / 2 + 0.1
    A.add(box(fw, fh, 0.05), "flag_red", m @ M(cx, 0, 0))
    r = fh * 0.25
    P = [(cx + (r if k % 2 == 0 else r * 0.38) * sin(k * pi / 5), (r if k % 2 == 0 else r * 0.38) * cos(k * pi / 5))
         for k in range(10)]
    for side in (1, -1):
        z0, z1 = side * 0.03, side * 0.05
        for pc in [[P[k] for k in (1, 3, 5, 7, 9)]] + [[P[(k - 1) % 10], P[k], P[(k + 1) % 10]] for k in (0, 2, 4, 6, 8)]:
            A.add(loft([[(x, y, z0) for x, y in pc], [(x, y, z1) for x, y in pc]]), "flag_yellow", m)


def apron(A, B, poly, d, col="paving"):
    """Ground context: a paved apron d metres round an outline [(x, z)…] (6 cm proud of the ground)."""
    A.add(prism(offset(poly, d), 0.06, 0.0), col, B)


def fence(A, B, pts, h=1.6, step=2.4, post="stone_light", rail="iron_dark"):
    """A fence along a polyline [(x, z)…]: stone posts every `step` m and iron railings between (bars every 0.4 m)."""
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        ln = hypot(x1 - x0, z1 - z0)
        ry = atan2(x1 - x0, z1 - z0)
        n = max(1, round(ln / step))
        for i in range(n + 1):
            t = i / n
            A.add(box(0.45, h + 0.2, 0.45), post, B @ M(x0 + (x1 - x0) * t, (h + 0.2) / 2, z0 + (z1 - z0) * t, 0, ry, 0))
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        A.add(box(0.3, 0.4, ln), post, B @ M(mx, 0.2, mz, 0, ry, 0))  # the low wall
        for y in (0.55, h - 0.1):
            A.add(box(0.06, 0.06, ln), rail, B @ M(mx, y, mz, 0, ry, 0))
        A.add(box(0.03, h - 0.5, ln), rail, B @ M(mx, (h + 0.4) / 2, mz, 0, ry, 0))  # the bars (from afar: a screen)


def lamp(A, B, x, z, h=4.2, heads=1):
    """A cast-iron street lamp: fluted post, a globe (or `heads` globes on arms)."""
    A.add(cyl(0.12, 0.2, h, 8), "iron_dark", B @ M(x, h / 2, z))
    A.add(cyl(0.3, 0.35, 0.5, 8), "iron_dark", B @ M(x, 0.25, z))
    for k in range(heads):
        a = 2 * pi * k / heads
        dx, dz = (0.0, 0.0) if heads == 1 else (0.6 * sin(a), 0.6 * cos(a))
        if heads > 1:
            A.add(box(0.06, 0.06, 0.6), "iron_dark", B @ M(x + dx / 2, h - 0.1, z + dz / 2, 0, a, 0))
        A.add(sphere(0.25, 8, 6), "lamp_globe", B @ M(x + dx, h + 0.25, z + dz))


def kit_tree(A, m, x, z, h, kind="tree_bang"):
    """A kit tree (the trees pack: tree_bang, tree_sao, tree_dau, palms, bamboo_clump) h metres tall at (x, 0, z) of
    matrix m: recorded in kit.json landmark.trees and drawn by the game, not modelled into the landmark's mesh."""
    from mathutils import Vector
    p = m @ Vector((x, 0.0, z))
    A.trees.append((p.x, p.y, p.z, kind, h))
