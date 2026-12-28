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


def arch(w, h, seg=16, pointed=0.0):
    """A round-arched opening outline (bottom centre at 0); pointed > 0 lifts the crown (a Gothic lancet)."""
    seg = max(16, int(seg))
    r = w / 2
    s = max(0.01, h - r - pointed)
    pts = [(r, 0.0)]
    for k in range(seg + 1):
        a = pi * k / seg
        pts.append((r * cos(a), s + r * sin(a) + pointed * sin(a) ** 4))
    return pts + [(-r, 0.0)]


def _arch_surround_mesh(w, h, fw, z0, z1, seg=16, pointed=0.0):
    """Watertight all-quad jambs + archivolt ring in local (x, y, z), bottom inner edge at y = 0."""
    seg = max(16, int(seg))
    r, ro = w / 2, w / 2 + fw
    s = max(0.0, h - r - pointed)
    inner, outer = [], []
    if s > 0.02:
        inner.append((r, 0.0))
        outer.append((ro, 0.0))
    for k in range(seg + 1):
        a = pi * k / seg
        sa = sin(a)
        p = pointed * sa ** 4
        inner.append((r * cos(a), s + r * sa + p))
        outer.append((ro * cos(a), s + ro * sa + p))
    if s > 0.02:
        inner.append((-r, 0.0))
        outer.append((-ro, 0.0))
    m = len(inner)
    vs = (
        [(x, y, z0) for x, y in inner]
        + [(x, y, z0) for x, y in outer]
        + [(x, y, z1) for x, y in inner]
        + [(x, y, z1) for x, y in outer]
    )
    Ib, Ob, If, Of = 0, m, 2 * m, 3 * m
    fs = []
    for i in range(m - 1):
        fs.append((If + i, Of + i, Of + i + 1, If + i + 1))  # front (+z)
        fs.append((Ob + i, Ib + i, Ib + i + 1, Ob + i + 1))  # back (-z)
        fs.append((Ob + i, Ob + i + 1, Of + i + 1, Of + i))  # outer rim
        fs.append((Ib + i, If + i, If + i + 1, Ib + i + 1))  # inner soffit
    fs.append((Ib, Ob, Of, If))  # right jamb bottom (-y)
    fs.append((Ib + m - 1, If + m - 1, Of + m - 1, Ob + m - 1))  # left jamb bottom (-y)
    return vs, fs


def _ring_mesh(r_in, r_out, z0, z1, seg=20):
    """Watertight hollow circular ring around Z at XY origin from z0 to z1."""
    seg = max(16, int(seg))
    inner = [(r_in * cos(2 * pi * k / seg), r_in * sin(2 * pi * k / seg)) for k in range(seg)]
    outer = [(r_out * cos(2 * pi * k / seg), r_out * sin(2 * pi * k / seg)) for k in range(seg)]
    vs = (
        [(x, y, z0) for x, y in inner]
        + [(x, y, z0) for x, y in outer]
        + [(x, y, z1) for x, y in inner]
        + [(x, y, z1) for x, y in outer]
    )
    Ib, Ob, If, Of = 0, seg, 2 * seg, 3 * seg
    fs = []
    for i in range(seg):
        j = (i + 1) % seg
        fs.append((If + i, Of + i, Of + j, If + j))
        fs.append((Ob + i, Ib + i, Ib + j, Ob + j))
        fs.append((Ob + i, Ob + j, Of + j, Of + i))
        fs.append((Ib + i, If + i, If + j, Ib + j))
    return vs, fs


def opening(A, F, x, y, w, h, col="glass_dark", trim=None, seg=16, pointed=0.0, d=0.12, fw=0.22, sill=None):
    """A recessed window or door on a wall: projecting hollow jambs/archivolt/sill and recessed pane inside."""
    seg = max(16, int(seg))
    z0 = -0.04
    if trim:
        rev = max(0.26, d + 0.14)
        A.add_trim(_arch_surround_mesh(w, h, fw, z0, rev, seg, pointed), trim, "stone", F @ M(x, y, 0))
        if (y > 0.25) if sill is None else sill:
            sh = max(0.08, fw * 0.42)
            A.add_trim(box(w + 2 * fw * 1.18, sh, rev - z0 + 0.06), trim, "stone_cornice",
                       F @ M(x, y - sh / 2, (z0 + rev) / 2 + 0.03))
        A.add(xy_slab([(px + x, py + y) for px, py in arch(w + 0.04, h + 0.03, seg, pointed)], -0.02, 0.025), col, F)
    else:
        A.add(xy_slab([(px + x, py + y) for px, py in arch(w, h, seg, pointed)], -0.03, 0.035), col, F)


def recessed_rect(A, F, x, y, w, h, col="glass_dark", trim="stone_light", d=0.24, fw=0.18, sill=True, mullion=False):
    """A recessed rectangular window or door (bottom centre at x, y on F): hollow frame + projecting sill + recessed pane."""
    z0, rev = -0.04, max(0.16, d)
    cz, dz = (z0 + rev) / 2, rev - z0
    if trim:
        for sx in (-1, 1):
            A.add_trim(box(fw, h, dz), trim, "stone", F @ M(x + sx * (w / 2 + fw / 2), y + h / 2, cz))
        A.add_trim(box(w + 2 * fw, fw, dz), trim, "stone_cornice", F @ M(x, y + h + fw / 2, cz))
        if sill:
            sh = max(0.08, fw * 0.48)
            A.add_trim(box(w + 2 * fw * 1.16, sh, dz + 0.06), trim, "stone_cornice",
                       F @ M(x, y - sh / 2, cz + 0.03))
    A.add(box(w + 0.03, h + 0.03, 0.045), col, F @ M(x, y + h / 2, 0.002))
    if mullion and w >= 0.8:
        mc = trim or "wood_dark"
        A.add(box(0.055, h, 0.05), mc, F @ M(x, y + h / 2, 0.045))
        if h >= 1.5:
            A.add(box(w, 0.055, 0.05), mc, F @ M(x, y + h * 0.58, 0.045))


def oculus(A, F, x, y, r, col="glass_stained", trim=None, seg=20, d=0.24, fw=0.3):
    seg = max(20, int(seg))
    if trim:
        rev = max(0.24, d)
        A.add_trim(_ring_mesh(r, r + fw, -0.04, rev, seg), trim, "stone", F @ M(x, y, 0))
        A.add(cyl(r + 0.03, r + 0.03, 0.045, seg), col, F @ M(x, y, 0.002, pi / 2, 0, 0))
        if r >= 0.75:
            for ang in (0.0, pi / 2):
                A.add(box(0.07, r * 2, 0.05), trim, F @ M(x, y, 0.055, 0, 0, ang))
    else:
        A.add(cyl(r, r, 0.05, seg), col, F @ M(x, y, 0.005, pi / 2, 0, 0))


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
                opening(A, F, x, y, w, h, col, trim, max(16, seg))
            else:
                recessed_rect(
                    A, F, x, y, w, h, col, trim or "stone_dark",
                    d=0.24 if trim else 0.14, fw=0.18 if trim else 0.09,
                    sill=(y > 0.25), mullion=(w >= 1.1),
                )
        if pil and i < n - 1:
            A.add_trim(box(pil[1], pil[2], 0.3), pil[0], "stone", F @ M(x + p / 2, pil[2] / 2, 0.1))


def balustrade(A, F, x0, x1, y, col, h=0.9, d=0.4):
    """A parapet balustrade: base, top coping rail, newel posts every ~2.4 m, and spaced balusters between."""
    ln = x1 - x0
    A.add_trim(box(ln, 0.18, d), col, "stone_plinth", F @ M((x0 + x1) / 2, y + 0.09, d / 2))
    A.add_trim(box(ln, 0.16, d + 0.06), col, "stone_cornice", F @ M((x0 + x1) / 2, y + h - 0.08, d / 2))
    bh = h - 0.34
    by = y + 0.18 + bh / 2
    n = max(1, round(ln / 2.4))
    for i in range(n + 1):
        A.add_trim(box(0.28, bh, d * 0.85), col, "stone", F @ M(x0 + ln * i / n, by, d * 0.45))
    nb = max(2, min(32, round(ln / 0.45)))
    for k in range(1, nb):
        t = k / nb
        if any(abs(t - i / n) * ln < 0.22 for i in range(n + 1)):
            continue
        A.add(box(0.11, bh, d * 0.48), col, F @ M(x0 + ln * t, by, d * 0.45))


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
    A.add_trim(prism(poly, h), wall, "plaster", B)
    A.add_trim(prism(offset(poly, 0.2), 0.9), trim, "stone_plinth", B)
    A.add_trim(prism(offset(poly, 0.3), 0.5, h - 0.5), trim, "stone_cornice", B)
    if rise:
        A.add(loft([[(x, h, z) for x, z in offset(poly, 0.5)], [(x, h + rise, z) for x, z in offset(poly, -inset)]]), roof, B)
    fh = (h - 1.0) / floors
    top = floors - 1
    rows = [(1.0 + fh * k + fh * 0.18, 1.3, fh * 0.55, win, trim, 16 if arched and k == top else 0)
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
    from mathutils import Vector
    from mathutils.geometry import delaunay_2d_cdt
    ring = offset(poly, d)
    V, F = prism(ring, 0.06, 0.0)
    top = max(v[1] for v in V)
    F = [f for f in F if len({round(V[i][1], 3) for i in f}) > 1]  # the sides; the top anew: in a notch the outline crosses itself
    n = len(ring)
    at, _, tris, *_ = delaunay_2d_cdt([Vector((x, z)) for x, z in ring], [(i, (i + 1) % n) for i in range(n)], [], 1, 1e-4)
    flip = lambda t: (at[t[1]] - at[t[0]]).cross(at[t[2]] - at[t[0]]) > 0  # noqa: E731  (up is +y: clockwise in x, z)
    A.add(([*V, *((p.x, top, p.y) for p in at)], [*F, *([len(V) + i for i in (t[::-1] if flip(t) else t)] for t in tris)]), col, B)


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
        nb = max(2, min(18, round(ln / 0.48)))
        for k in range(1, nb):
            t = k / nb
            A.add(box(0.04, h - 0.5, 0.04), rail, B @ M(x0 + (x1 - x0) * t, (h + 0.4) / 2, z0 + (z1 - z0) * t, 0, ry, 0))


def lamp(A, B, x, z, h=4.2, heads=1):
    """A cast-iron street lamp: fluted post, a globe (or `heads` globes on arms)."""
    A.add(cyl(0.12, 0.2, h, 14), "iron_dark", B @ M(x, h / 2, z))
    A.add(cyl(0.3, 0.35, 0.5, 14), "iron_dark", B @ M(x, 0.25, z))
    for k in range(heads):
        a = 2 * pi * k / heads
        dx, dz = (0.0, 0.0) if heads == 1 else (0.6 * sin(a), 0.6 * cos(a))
        if heads > 1:
            A.add(box(0.06, 0.06, 0.6), "iron_dark", B @ M(x + dx / 2, h - 0.1, z + dz / 2, 0, a, 0))
        A.add(sphere(0.25, 16, 8), "lamp_globe", B @ M(x + dx, h + (0.25 if heads == 1 else 0.14), z + dz))  # (on its arm)


def kit_tree(A, m, x, z, h, kind="tree_bang"):
    """A kit tree (the trees pack: tree_bang, tree_sao, tree_dau, palms, bamboo_clump) h metres tall at (x, 0, z) of
    matrix m: recorded in kit.json landmark.trees and drawn by the game, not modelled into the landmark's mesh."""
    from mathutils import Vector
    p = m @ Vector((x, 0.0, z))
    A.trees.append((p.x, p.y, p.z, kind, h))


def loft_tri_caps(sections):
    """Join closed sections with side quads and triangulated end caps (safe for non-planar eave rings)."""
    V, F = loft(sections, caps=False)
    n = len(sections[0])

    def _cap(ring):
        lo, hi = 0, len(ring) - 1
        while hi - lo >= 2:
            F.append((ring[lo], ring[lo + 1], ring[hi]))
            lo += 1
            if hi - lo >= 2:
                F.append((ring[lo], ring[hi - 1], ring[hi]))
                hi -= 1

    _cap(list(range(n - 1, -1, -1)))
    off = (len(sections) - 1) * n
    _cap(list(range(off, off + n)))
    return V, F


def hip_solid(w, l, h, y0=0.0):
    """Hip roof with non-degenerate ridge/pyramid apex (no duplicate apex vertices when w >= l)."""
    if l > w + 1e-4:
        return hip(w, l, h, y0)
    x, z = w / 2, l / 2
    V = [(-x, y0, -z), (x, y0, -z), (x, y0, z), (-x, y0, z), (0.0, y0 + h, 0.0)]
    F = [(0, 1, 2, 3), (0, 4, 1), (1, 4, 2), (2, 4, 3), (3, 4, 0)]
    return V, F
