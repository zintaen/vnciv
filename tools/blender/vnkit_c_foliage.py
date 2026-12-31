# Part "foliage" (stream real3): the kit's trees, palms, bamboo and crops remade as real trunks and limbs carrying
# alpha-cut leaf cards on the foliage atlas (tools/foliage_tex.py, layout foliage_atlas.py), plus the "cover" pack
# (ground-cover clumps the role-play instances by the thousand). Executed by vnkit_c.py in vnkit.py's namespace
# (replace, asset, M, lathe, cyl, sweep, box, gable, loft, blob, sphere ... in scope); replace() keeps every id in its
# pack, so world.js, countrydraw.js, the catalog and lod.json keep working. Per vertex: TEXCOORD_0 (the atlas; trunks
# point at its white cell), _WIND (bend from the height, flutter at the F_card tips; vnkit_lib.Asset), and a shading
# normal pointing out of the crown (the cards light as one soft volume, not as flat planes).
#
# Sizes (metres) and forms, with sources:
#   Orwa C. et al. 2009, Agroforestree Database 4.0 (ICRAF): Cocos nucifera (trunk 0.3-0.4 m across, 25-30 fronds 4-6 m
#     long, tall types 20-30 m), Terminalia catappa (10-25 m, branches in whorled tiers, leaves 15-25 cm), Delonix
#     regia (to 12 m, umbrella crown wider than tall), Hevea brasiliensis, Coffea canephora, Camellia sinensis.
#   Staples G.W. & Bevacqua R.F. 2006, Species Profiles for Pacific Island Agroforestry: Areca catechu (trunk 10-20 m x
#     10-15 cm, crownshaft ~1 m, fronds 1.2-1.8 m); Nelson S.C. et al. 2006, same series: Musa (pseudostem 2-5 m,
#     leaves to 2.7 x 0.6 m).
#   Ohrnberger D. 1999, The Bamboos of the World: Bambusa blumeana (tre gai), culms 15-24 m x 8-15 cm, thorny lower
#     branches; village clumps are cut back, 10-15 m.
#   Ashton P.S. 1982, Flora Malesiana I 9: Dipterocarpus (emergents 30-50 m, straight clear bole, small high crown).
#   Farjon A. 2010, A Handbook of the World's Conifers: Pinus kesiya (30-45 m, needles in threes 15-20 cm).
#   Krisnawati H. et al. 2011, Acacia mangium Willd.: ecology, silviculture and productivity (CIFOR): 15-20 m at a
#     5-8 year harvest.
#   Priyadarshan P.M. 2011, Biology of Hevea Rubber (CABI): plantation trees 15-20 m, tapping panel from ~1.3 m.
#   Ficus benghalensis (cây đa): Orwa 2009, to 30 m, aerial prop roots; old village trees 15-20 m across.
#   Piper nigrum (hồ tiêu): trained on 3-4 m posts (FAO 2007 / Tây Nguyên practice); rice (Oryza sativa): transplanted
#     hills ~20 x 20 cm, plants 0.15 m at transplanting to ~1 m at heading (IRRI Rice Knowledge Bank).
import random as F_random
from math import cos as F_cos, sin as F_sin, sqrt as F_sqrt

from foliage_atlas import BARK_UV as F_BARK_UV, uv as F_uv  # noqa: E402

F_UP = (0.0, 1.0, 0.0)
F_BARK = "#6f5f4e"

F_CELL_ROUGH = {
    "broad_glossy": 0.36,
    "banana": 0.38,
    "frond": 0.42,
    "broad_large": 0.48,
    "broad_small": 0.48,
    "feathery": 0.52,
    "bamboo": 0.50,
    "pine": 0.64,
    "rice": 0.60,
    "rice_ripe": 0.68,
    "grass": 0.64,
    "reed": 0.66,
    "weed": 0.56,
    "stubble": 0.82,
}
F_BARK_ROUGH = {"smooth": 0.72, "fissured": 0.88, "palm": 0.82, "bamboo": 0.44}


def F_v(a, b, k=1.0):
    return (a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k)


def F_s(a, k):
    return (a[0] * k, a[1] * k, a[2] * k)


def F_n(a):
    L = F_sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) or 1.0
    return (a[0] / L, a[1] / L, a[2] / L)


def F_x(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def F_card(A, base, up, side, cell, col, nrm=None, tint=0, fl=(0.15, 1.0), rough=None, st=(0.0, 0.0, 1.0, 1.0)):
    """One leaf F_card: its base edge centred on base (width 2|side|), reaching base + up; the cell's bottom (t 1) at the
    base, its top at the tip. nrm: the shading normal (default up). st: the part of the cell it shows (s0, t0, s1, t1)."""
    V = [F_v(base, side, -1), F_v(base, side), F_v(F_v(base, up), side), F_v(F_v(base, up), side, -1)]
    s0, t0, s1, t1 = st
    UV = [F_uv(cell, s0, t1), F_uv(cell, s1, t1), F_uv(cell, s1, t0), F_uv(cell, s0, t0)]
    n = nrm or F_UP
    r = F_CELL_ROUGH.get(cell, 0.50) if rough is None else rough
    A.add((V, [(0, 1, 2, 3)]), col, tint=tint, uv=UV, flutter=[fl[0], fl[0], fl[1], fl[1]], nrm=[n] * 4, rough=r)


def F_shade(col, h_rel, tint=0):
    """A leaf mass's colour by its height in the crown (h_rel -1 .. 1): lighter and warmer towards the top."""
    if not tint and isinstance(col, str) and col.startswith("#") and len(col) == 7:
        gain = 1.0 + 0.10 * h_rel
        warm = 0.03 * h_rel
        r, g, b = (int(col[i:i + 2], 16) / 255.0 for i in (1, 3, 5))
        rr = max(0, min(255, round(255 * r * (gain + warm))))
        gg = max(0, min(255, round(255 * g * (gain + warm * 0.4))))
        bb = max(0, min(255, round(255 * b * (gain - warm))))
        return f"#{rr:02x}{gg:02x}{bb:02x}"
    return col


def F_clump(A, rnd, p, size, cell, col, centre, tint=0, out=0.5, n=3, aspect=1.0, tilt=0.35, vol=False, rough=None):
    """n crossed cards centred on p, leaning out of the crown (out 0 = upright, 1 = along the outward direction); vol:
    any orientation around the crown volume (only a lean outward and up), so the crown reads as a mass, not a fan."""
    o = F_n((p[0] - centre[0], (p[1] - centre[1]) * 0.6, p[2] - centre[2]))
    if vol:
        d = F_n(F_v(F_v((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1)), o, 0.7), F_UP, 0.5))
    else:
        d = F_n(F_v(F_v(F_s(F_UP, 1 - out), o, out), (rnd.uniform(-tilt, tilt), 0, rnd.uniform(-tilt, tilt))))
    a = rnd.uniform(0, 6.283)
    s1 = F_n(F_x(d, (sin(a), 0.3, cos(a))))  # noqa: F821
    nrm = F_n(F_v(o, F_UP, 0.72))
    h_rel = max(-1.0, min(1.0, (p[1] - centre[1]) * 0.35))
    c_out = F_shade(col, h_rel, tint)
    r_base = (0.42 if (tint == 1 and cell in ("feathery", "broad_small")) else F_CELL_ROUGH.get(cell, 0.50)) if rough is None else rough
    r_val = max(0.28, min(0.88, r_base - 0.03 * h_rel))
    for k in range(n):
        s = s1 if k == 0 else F_n(F_x(d, s1)) if k == 1 else F_n(F_v(s1, F_x(d, s1)))
        F_card(A, F_v(p, d, -size * 0.5 * aspect), F_s(d, size * aspect), F_s(s, size * 0.5), cell, c_out, nrm, tint, rough=r_val)


def F_sprays(A, rnd, p, size, cell, col, centre, n=4, droop=0.75, rough=None, tint=0):
    """n leafy twig ends round p, each a card bent over half way: the leaves rise from the twig and hang at their tips, on all sides,
    each at its own slope. (Two big flat crossed cards, seen from the foot of the tree, were two boards at a slant.)"""
    o = F_n((p[0] - centre[0], 0.0, p[2] - centre[2])) if abs(p[0] - centre[0]) + abs(p[2] - centre[2]) > 0.05 else (0.0, 0.0, 0.0)
    r = F_CELL_ROUGH.get(cell, 0.50) if rough is None else rough
    col, up = F_shade(col, max(-1.0, min(1.0, (p[1] - centre[1]) * 0.35)), tint), F_n(F_v(F_n(F_v(p, centre, -1)), F_UP, 0.72))
    a0 = rnd.uniform(0, 6.283)
    F_twig(A, p, 0.35 * size)
    for k in range(n):
        a, z = a0 + 6.283 * k / n + rnd.uniform(-0.3, 0.3), size * rnd.uniform(0.85, 1.15)
        h = F_n(F_v((F_sin(a), 0.0, F_cos(a)), o, 0.45))
        tall = k % 2  # (every second one climbs: all of them spread sideways, a crown seen from the street was a stack of thin layers)
        d1 = F_n(F_v(h, F_UP, rnd.uniform(1.3, 2.4) if tall else rnd.uniform(0.5, 1.2)))
        d2 = F_n(F_v(h, F_UP, rnd.uniform(0.2, 0.9) if tall else rnd.uniform(-droop, -0.1)))
        s = F_n(F_v(F_x(h, F_UP), F_UP, rnd.uniform(-0.6, 0.6)))
        b = F_v(F_v(p, h, -0.12 * z), F_UP, -0.3 * z * tall)
        m = F_v(b, d1, 0.55 * z)
        V = [q for c in (b, m, F_v(m, d2, 0.5 * z)) for q in (F_v(c, s, -0.5 * z), F_v(c, s, 0.5 * z))]
        UV = [F_uv(cell, u, v) for v in (1.0, 0.48, 0.0) for u in (0.0, 1.0)]
        N = [F_n(F_v(up, h, e)) for e in (-0.1, 0.05, 0.25) for _ in (0, 1)]
        A.add((V, [(0, 1, 3, 2), (2, 3, 5, 4)]), col, tint=tint, uv=UV, flutter=[0.15, 0.15, 0.5, 0.5, 1.0, 1.0], nrm=N, rough=r)


def F_add_bark(A, part, col, bark="smooth", m=None, tint=0, flat=False, rough=None):
    """Add a trunk/limb/culm part with its bark PBR tag encoded in CELLS['white'] TEXCOORD_0."""
    uv = [F_BARK_UV[bark]] * len(part[0]) if bark in F_BARK_UV else None
    r = F_BARK_ROUGH.get(bark, 0.78) if rough is None else rough
    A.add(part, col, m=m, tint=tint, flat=flat, uv=uv, rough=r)


def F_trunk(A, pts, radii, col, seg=12, bark="smooth", roots=5, flare=1.6, h=0.9, sharp=2.0, phase=0.35):
    """A trunk whose foot swells into its roots as one skin: near the ground its radius grows to flare times, more over
    each of the `roots` than between them (sharp: how narrow a root's ridge is); at height h it is the plain round trunk."""
    lift = [f * h for f in (0.0, 0.12, 0.3, 0.55, 1.0)]
    y1, foot = pts[1][1], []
    for y in lift:
        t = y / y1
        foot.append((F_v(pts[0], F_v(pts[1], pts[0], -1), t), radii[0] + (radii[1] - radii[0]) * t, (1 - y / h) ** 2))
    secs = []
    for c, r, w in foot + [(p, q, 0.0) for p, q in zip(pts[1:], radii[1:])]:
        ring = []
        for k in range(seg):
            a = 6.283185 * k / seg
            ridge = (0.5 + 0.5 * F_cos(roots * (a - phase))) ** sharp
            q = r * (1 + w * (flare - 1) * (0.35 + 0.65 * ridge))
            ring.append((c[0] + F_sin(a) * q, c[1], c[2] + F_cos(a) * q))
        secs.append(ring)
    F_add_bark(A, loft(secs), col, bark=bark)  # noqa: F821


# (a stretch of the banana blade without a tear, midrib to margin: one leaf's half)
F_LEAF_ST = (0.24, 0.52)


def F_leaf(A, base, d, L, w, col, fold=0.25, droop=0.25):
    """One long leaf (sứ: 20-35 cm, widest beyond the middle) from base along d: two halves folded on the midrib."""
    side = F_n(F_x(d, F_UP)) if abs(d[1]) < 0.97 else (1.0, 0.0, 0.0)
    up = F_n(F_x(side, d))
    mid = [F_v(F_v(base, d, L * f), F_UP, -droop * L * f * f) for f in (0.0, 0.55, 1.0)]
    s0, s1 = F_LEAF_ST
    for hs in (-1, 1):
        edge = F_v(F_v(mid[1], side, hs * w * 0.5), up, fold * w * 0.5)
        V = [mid[0], edge, mid[2], mid[1]]
        UV = [F_uv("banana", s0, 0.49), F_uv("banana", (s0 + s1) / 2, 0.14), F_uv("banana", s1, 0.49), F_uv("banana", (s0 + s1) / 2, 0.49)]
        n = F_n(F_v(F_v(up, side, -hs * 0.25), F_UP, 0.4))
        A.add((V, [(0, 1, 3), (3, 1, 2)]), col, uv=UV, flutter=[0.1, 0.8, 1.0, 0.5], nrm=[n] * 4, rough=0.34)


def F_frangipani(A, rnd, p, size):
    """One flower facing up and out: five petals (tint A) round a yellow eye. (Plants draw both sides of a face.)"""
    m = M(*p, rnd.uniform(-0.8, 0.8), rnd.uniform(0, 6.283), 0)  # noqa: F821
    at = lambda a, r, y: (F_sin(a) * r * size, y * size, F_cos(a) * r * size)  # noqa: E731
    for k in range(5):
        a = k * 1.2566
        A.add(([at(a, 0.09, 0.02), at(a - 0.42, 0.36, 0.08), at(a + 0.05, 0.52, 0.14), at(a + 0.52, 0.36, 0.05)], [(0, 1, 2, 3)]), "#ffffff", m, tint=1)
    A.add(([at(k * 1.2566, 0.13, 0.045) for k in range(5)], [(0, 1, 2, 3, 4)]), "#f2c23a", m)


def F_limb(A, pts, r0, r1, col=F_BARK, seg=5, bark="smooth"):
    n = len(pts)
    F_add_bark(A, sweep(pts, [r0 + (r1 - r0) * i / (n - 1) for i in range(n)], seg), col, bark=bark)  # noqa: F821
    F_wood(A, pts, r0, r1, col, bark)


def F_wood(A, pts, r0, r1, col, bark):
    """Remember where a limb runs (every 0.15 m: its middle and radius), for the twigs that leave it (F_twig)."""
    A.limbs, n = getattr(A, "limbs", []), len(pts) - 1
    for i in range(n):
        d = F_v(pts[i + 1], pts[i], -1)
        k = max(1, round(F_sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) / 0.15))
        A.limbs += [(F_v(pts[i], d, j / k), r0 + (r1 - r0) * (i + j / k) / n, col, bark) for j in range(k + (i == n - 1))]


def F_twig(A, p, reach=0.4):
    """A tuft of leaves at p grows on something: a thin twig to it from the nearest limb (or twig), where that is farther than `reach` m,
    the share its own leaves hide. (Tufts strewn through the crown hung up to 3 m from any wood, loose in the air.)"""
    if not getattr(A, "limbs", None):
        return
    q, r, col, bark = min(A.limbs, key=lambda w: (w[0][0] - p[0]) ** 2 + (w[0][1] - p[1]) ** 2 + (w[0][2] - p[2]) ** 2)
    d = F_v(p, q, -1)
    L = F_sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2)
    if L > reach:
        r = min(r * 0.8, 0.008 + 0.007 * L)
        tip, t = F_v(q, d, 0.96), max(range(3), key=lambda k: -abs(d[k]))  # (a spike of 4 triangles: its point is among the leaves)
        u = F_x(d, [float(k == t) for k in range(3)])
        u = F_n(u)
        w = F_x(F_n(d), u)
        ring = [tuple(q[k] + r * (u[k] * F_cos(2.0944 * i) + w[k] * F_sin(2.0944 * i)) for k in range(3)) for i in range(3)]
        F_add_bark(A, (ring + [tuple(tip)], [(0, 1, 3), (1, 2, 3), (2, 0, 3), (2, 1, 0)]), col, bark=bark)
        F_wood(A, [q, F_v(q, d, 0.5)], r, 0.5 * r, col, bark)  # (its thin half carries nothing)


# Organic branching helpers (Murray/pipe-model radius tapering, curved multi-segment limbs,
# recursive multi-order forks) referenced from princeton-vl/infinigen
# (BSD 3-Clause, src/infinigen/assets/objects/trees/tree.py).
def F_pipe_radii(r_parent, weights, exp=2.3):
    """Split parent radius across child branches via Murray/pipe-model scaling (sum r_i**exp == r_parent**exp)."""
    if r_parent <= 0 or not weights:
        return []
    w = [max(1e-6, float(x)) for x in weights]
    total = sum(w)
    return [r_parent * (x / total) ** (1.0 / exp) for x in w]


def F_curved_pts(p0, p1, arch=0.0, lift=0.0, bend=0.0, steps=4, rnd=None):
    """Multi-segment branch centerline from p0 to p1 with mid-span arch/sag, tip lift, and gentle lateral bend."""
    steps = max(2, int(steps))
    d = F_v(p1, p0, -1.0)
    horiz_len = F_sqrt(d[0] * d[0] + d[2] * d[2])
    if horiz_len > 1e-4:
        side = (-d[2] / horiz_len, 0.0, d[0] / horiz_len)
    else:
        side = (1.0, 0.0, 0.0)
    phase = rnd.uniform(-0.35, 0.35) if rnd is not None else 0.0
    pts = []
    for k in range(steps + 1):
        t = k / steps
        q = F_v(p0, d, t)
        bell = 4.0 * t * (1.0 - t)
        dy = arch * bell + lift * (t ** 1.8)
        lat = bend * bell * (1.0 + phase * F_sin(3.14159 * t))
        pts.append((q[0] + side[0] * lat, q[1] + dy, q[2] + side[2] * lat))
    return pts


def F_branch_node(A, rnd, p0, p1, r0, r1, col=F_BARK, order=1, max_order=3, arch=0.0, lift=0.0,
                  bend=0.0, forks=2, seg=5, tip_fork=True, sub_tip_fork=True, tips=None, bark="smooth"):
    """Recursive multi-order tapered branch & twig builder returning terminal twig (pos, dir) pairs."""
    if tips is None:
        tips = []
    steps = 3 if order == 1 else 2 if order == 2 else 1
    pts = F_curved_pts(p0, p1, arch=arch, lift=lift, bend=bend, steps=steps, rnd=rnd)
    r0_safe = max(0.012, float(r0))
    r1_safe = max(0.008, min(r0_safe * 0.92, float(r1)))
    F_limb(A, pts, r0_safe, r1_safe, col=col, seg=seg, bark=bark)
    span = F_v(pts[-1], pts[0], -1.0)
    L = F_sqrt(span[0] * span[0] + span[1] * span[1] + span[2] * span[2])
    if L < 0.05 or order >= max_order:
        tips.append((pts[-1], F_n(span) if L > 1e-4 else F_UP))
        return tips
    horiz = (span[0], 0.0, span[2])
    hlen = F_sqrt(horiz[0] * horiz[0] + horiz[2] * horiz[2])
    if hlen < 1e-4:
        horiz = (1.0, 0.0, 0.0)
        hlen = 1.0
    hx, hz = horiz[0] / hlen, horiz[2] / hlen
    side_xz = (-hz, 0.0, hx)
    if forks > 0:
        fracs = [0.42 + 0.36 * idx / max(1, forks - 1) for idx in range(forks)] if forks > 1 else [0.56]
        for idx, f in enumerate(fracs):
            u = f * (len(pts) - 1)
            k = min(len(pts) - 2, int(u))
            frac = u - k
            bp = F_v(pts[k], F_v(pts[k + 1], pts[k], -1.0), frac)
            br = r0_safe + (r1_safe - r0_safe) * f
            _, cr = F_pipe_radii(br, (1.0, 0.58))
            cr = max(0.010, min(br * 0.72, cr))
            sgn = 1.0 if (idx + order) % 2 == 0 else -1.0
            lat = sgn * rnd.uniform(0.58, 0.88)
            sub_dir = F_n((
                hx * 0.80 + side_xz[0] * lat,
                rnd.uniform(0.08, 0.30),
                hz * 0.80 + side_xz[2] * lat,
            ))
            sub_L = max(0.32, L * rnd.uniform(0.36, 0.50) * (1.0 - 0.20 * f))
            sub_end = F_v(bp, sub_dir, sub_L)
            F_branch_node(
                A, rnd, bp, sub_end, cr, max(0.008, cr * 0.40), col=col,
                order=order + 1, max_order=max_order,
                arch=-sub_L * 0.04, lift=sub_L * 0.08, bend=sub_L * 0.05 * sgn,
                forks=0, seg=max(3, seg - 1), tip_fork=sub_tip_fork, sub_tip_fork=False, tips=tips, bark=bark,
            )
    if tip_fork:
        c_radii = F_pipe_radii(r1_safe * 1.15, (0.5, 0.5))
        tr = max(0.009, min(r1_safe * 0.85, c_radii[0] if c_radii else r1_safe * 0.65))
        for sgn in (-1.0, 1.0):
            lat = sgn * rnd.uniform(0.45, 0.74)
            t_dir = F_n((
                hx * 0.84 + side_xz[0] * lat,
                rnd.uniform(0.18, 0.42),
                hz * 0.84 + side_xz[2] * lat,
            ))
            t_L = max(0.24, min(0.95, L * rnd.uniform(0.24, 0.34)))
            t_end = F_v(pts[-1], t_dir, t_L)
            F_limb(A, [pts[-1], t_end], tr, max(0.007, tr * 0.45), col=col, seg=3, bark=bark)
            tips.append((t_end, t_dir))
    else:
        tips.append((pts[-1], F_n(span)))
    return tips


def F_shell(rnd, crown, inner=0.55, below=0.6):
    """A point in the crown ellipsoid's outer F_shell (cx, cy, cz, rx, ry, rz); fewer on the underside."""
    cx, cy, cz, rx, ry, rz = crown
    while True:
        u, v, w = rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1)
        L = F_sqrt(u * u + v * v + w * w) or 1
        u, v, w = u / L, v / L, w / L
        if v < -0.3 and rnd.random() > below:
            continue
        r = inner + (1 - inner) * rnd.random() ** 0.6
        return (cx + u * rx * r, cy + v * ry * r, cz + w * rz * r)


def F_broadleaf(A, rnd, trunk, fork, crown, nlimb, nclump, size, cell, cols, bark=F_BARK, tint=0, inner=0.55, out=0.5,
              limb_r=0.14, cards=2, vol=False, bark_kind="smooth", leafy=0):
    """A trunk (pts, radii) forking at `fork` into curved multi-order limbs and twigs, with nclump leaf clumps
    over the crown (vol: through the whole crown volume at any orientation, F_clump)."""
    F_add_bark(A, sweep(trunk[0], trunk[1], 8), bark, bark=bark_kind)  # noqa: F821
    cx, cy, cz, rx, ry, rz = crown
    max_ord = 3 if limb_r >= 0.1 else 2
    for i in range(nlimb):
        a = 6.283 * i / nlimb + rnd.uniform(-0.3, 0.3)
        e = rnd.uniform(-0.1, 0.7)
        end = (cx + F_sin(a) * rx * 0.75 * (1 - 0.4 * e), cy + ry * e * 0.6, cz + F_cos(a) * rz * 0.75 * (1 - 0.4 * e))
        dy = end[1] - fork[1]
        F_branch_node(
            A, rnd, fork, end, limb_r, max(0.014, limb_r * 0.24), col=bark,
            order=1, max_order=max_ord, arch=dy * 0.14, lift=0.0, bend=rnd.uniform(-0.25, 0.25),
            forks=2, seg=5, tip_fork=True, sub_tip_fork=True, bark=bark_kind,
        )
    c = (cx, cy, cz)
    for _ in range(nclump):
        if leafy:  # (bent sprays, as F_street's)
            F_sprays(A, rnd, F_shell(rnd, crown, 0.2, 0.85), leafy * size * rnd.uniform(0.85, 1.1), cell, "#ffffff" if tint else rnd.choice(cols), c, n=3, tint=tint)
            continue
        p = F_shell(rnd, crown, 0.2 if vol else inner, 0.85 if vol else 0.6)
        F_twig(A, p, 0.3 * size)
        F_clump(A, rnd, p, size * rnd.uniform(0.8, 1.2), cell,
                "#ffffff" if tint else rnd.choice(cols), c, tint, out, cards, vol=vol)


def F_ribbon(A, pts, side, w, cell, col, fold=0.35, tint=0, nrm_up=0.7, halves=True):
    """A leaf blade along pts (base first): two halves meeting on the midrib, each dropping by `fold` (radians) from
    the side vector; the cell's s runs along the blade, t across (0.5 = the midrib)."""
    n = len(pts) - 1
    for hs in ((-1, 1) if halves else (1,)):
        V, UV, FL, NN = [], [], [], []
        for k, p in enumerate(pts):
            s = k / n
            e = F_v(F_v(p, side, hs * w * cos(fold)), F_UP, -w * sin(fold))  # noqa: F821
            V += [p, e]
            UV += [F_uv(cell, s, 0.5), F_uv(cell, s, 0.5 + 0.5 * hs if halves else 0.0)]
            FL += [0.1 + 0.6 * s, 0.2 + 0.8 * s]
            nn = F_n(F_v(F_s(F_UP, nrm_up), side, hs * 0.4))
            NN += [nn, nn]
        F = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(n)]
        A.add((V, F), col, tint=tint, uv=UV, flutter=FL, nrm=NN, rough=F_CELL_ROUGH.get(cell, 0.44))


def F_frond_v(A, top, a, L, droop, w, col, up=0.5, n=6, cell="frond", fold=0.35):
    pts = [(top[0] + sin(a) * L * k / n, top[1] + (up - droop * k / n) * L * k / n, top[2] + cos(a) * L * k / n) for k in range(n + 1)]  # noqa: F821
    F_ribbon(A, pts, (cos(a), 0, -sin(a)), w, cell, col, fold)  # noqa: F821


# ======================================================== palms =========================================================
def F_ringed(A, pts, radii, step, seg, col, deep=0.07):
    """A palm's stem: every `step` m the ring a fallen leaf left, a low ledge round it."""
    P, R = [], []
    for k in range(len(pts) - 1):
        n = max(1, round((pts[k + 1][1] - pts[k][1]) / step))
        for i in range(n):
            t = i / n
            r = radii[k] + (radii[k + 1] - radii[k]) * t
            d = F_v(pts[k + 1], pts[k], -1)
            P += [F_v(pts[k], d, t), F_v(pts[k], d, t + 0.3 / n)]
            R += [r * (1 + deep), r * (1 - deep * 0.6)]
    F_add_bark(A, sweep(P + [pts[-1]], R + [radii[-1]], seg), col, bark="palm")  # noqa: F821


def F_coconut(A, seed, H, r, lean, fronds, L, nuts=11, dead=2):
    """Dừa: fronds on all sides from upright to hanging (a ball with gaps, not an umbrella), the bunches in sight under them."""
    rnd = F_random.Random(seed)
    S = H - 0.6
    pts = [(lean * (k / 9) ** 1.7, S * k / 9, 0.15 * lean * (k / 9) ** 2) for k in range(10)]
    F_ringed(A, pts, [r * q for q in (1.3, 1.02, 0.94, 0.9, 0.88, 0.86, 0.84, 0.82, 0.8, 0.8)], 0.34, 8, "#8f7c66")
    F_add_bark(A, lathe([(r * 1.75, 0), (r * 1.3, 0.35), (0, 0.4)], 9), "#7d6a56", bark="palm")  # noqa: F821 (root bole)
    top = F_v(pts[-1], (0, 0.15, 0))
    A.add(blob(0.3 * L / 4.5, 7, 4), "#6f6a3a", M(*top, 0, 0, 0, 1, 1.3, 1), rough=0.72)  # noqa: F821
    for i in range(fronds):
        q = i / (fronds - 1)  # (0: the young upright ones in the middle, 1: the oldest, hanging)
        F_frond_v(A, top, 2.39996 * i + rnd.uniform(-0.15, 0.15), L * rnd.uniform(0.88, 1.06) * (0.72 + 0.34 * min(1, 2.2 * q)), rnd.uniform(0.62, 0.8) + 0.35 * q, 0.78 * L / 4.5,
                  rnd.choice(["#4c8a36", "#55933c", "#47802f", "#5d9a42"]), 1.35 - 1.5 * q)
    for k in range(dead):  # dead fronds hanging along the trunk
        F_frond_v(A, F_v(top, (0, -0.2, 0)), 0.8 + 2.8 * k, 2.4, 1.6, 0.42, "#a08a5a", -0.4, fold=0.6)
    for i in range(nuts):
        a = i * 0.58
        out, y = 0.8 * r + 0.06, top[1] - 0.4 - 0.21 * (i % 3)  # (the bunch lies against the stem, where it is at that height: hung 0.4 m from it, each nut stood in the air)
        j = max(k for k in range(9) if pts[k][1] <= y)
        c = F_v(pts[j], F_v(pts[j + 1], pts[j], -1), (y - pts[j][1]) / (pts[j + 1][1] - pts[j][1]))
        A.add(sphere(0.125, 7, 5), "#7a9a3a" if i % 3 else "#b0892f",
              M(c[0] + sin(a) * out, y, c[2] + cos(a) * out, 0, 0, 0, 1, 1.15, 1), rough=0.45)  # noqa: F821


# Palms and the highland's, the delta's and the dry forest's trees where a street has them. Heights: the species' own ranges as the notes give them; the
# sizes of a street's tree (height, trunk, crown) are taken inside them, not measured in a street yet.
@replace("palm_coconut", "trees7", note="dừa (Cocos nucifera): curved ringed trunk ~0.35 m across, 24 pinnate fronds 4-5 m long from upright to hanging, "
         "two dead brown ones, nut bunches under the crown; ~10 m (a village palm; tall types reach 20-30 m)")
def palm_coconut(A):
    F_coconut(A, 11, 9.8, 0.18, 1.2, 24, 4.6)


@asset("palm_coconut_s2", "trees7", note="dừa, second shape: old, tall and leaning; ~14 m")  # noqa: F821
def palm_coconut_s2(A):
    F_coconut(A, 23, 13.6, 0.17, 2.1, 22, 4.4, 14, 3)


@asset("palm_coconut_s3", "trees7", note="dừa, third shape: young, a straight thick stem; ~7 m")  # noqa: F821
def palm_coconut_s3(A):
    F_coconut(A, 37, 6.6, 0.19, 0.35, 20, 4.2, 9, 1)


@replace("palm_royal", "trees", note="cau vua (Roystonea regia): straight bulged grey trunk, smooth green crownshaft, 13 pinnate fronds, ~12 m")
def palm_royal(A):
    rnd = F_random.Random(110)
    F_add_bark(A, lathe([(0.30, 0), (0.33, 1.5), (0.38, 3.6), (0.30, 6.5), (0.24, 9.0)], 8), "#b5b0a5", bark="palm")  # noqa: F821
    F_add_bark(A, lathe([(0.24, 9.0), (0.27, 10.0), (0.22, 11.0), (0, 11.4)], 8), "#6f9a4a", bark="smooth")  # noqa: F821
    top = (0.0, 11.2, 0.0)
    for i in range(10):
        a = 2.399 * i + rnd.uniform(-0.08, 0.08)
        L = 3.5 + (i % 2) * 0.4
        F_frond_v(A, top, a, L, 0.85 + 0.15 * (i % 2), 0.65, rnd.choice(["#3f7a32", "#4a8a3a", "#36702c"]), up=0.55, n=5)
    for i in range(3):  # young upright fronds at crown centre
        F_frond_v(A, top, 2.094 * i + 0.4, 2.3, 0.25, 0.42, "#55943e", up=1.25, n=4)


def F_areca(A, seed, H, r, lean, fronds, L):
    rnd = F_random.Random(seed)
    S = H - 1.6
    pts = [(lean * (k / 6) ** 2, S * k / 6, 0) for k in range(7)]
    F_ringed(A, pts, [r * q for q in (1.3, 1.08, 1.0, 0.95, 0.92, 0.9, 0.9)], 0.3, 6, "#a8a596", 0.1)
    x = pts[-1][0]
    F_add_bark(A, lathe([(r, S - 0.05), (0.1, S + 0.3), (0.095, S + 0.9), (0.06, S + 1.15), (0, S + 1.3)], 7), "#7aa04a", bark="smooth", m=M(x, 0, 0))  # noqa: F821
    top = (x, S + 1.1, 0)
    for i in range(fronds):
        F_frond_v(A, top, 2.39996 * i + rnd.uniform(-0.2, 0.2), L * rnd.uniform(0.86, 1.08), 1.1 if i > 2 else 0.3, 0.32, rnd.choice(["#4a8a3a", "#56913f", "#3f7a32"]), rnd.uniform(0.6, 1.0) if i > 2 else 1.4, 5)
    for i in range(7):
        a = i * 0.9
        A.add(sphere(0.05, 5, 3), "#d08a2a", M(x + sin(a) * 0.14, S - 0.25 - 0.05 * (i % 3), cos(a) * 0.14), rough=0.38)  # noqa: F821


@replace("palm_areca", "trees7", note="cau (Areca catechu): very slender straight ringed grey trunk (~0.14 m across), smooth green "
         "crownshaft ~1 m, 9 arching fronds 1.6-2 m, an orange nut bunch below the shaft; ~12 m")
def palm_areca(A):
    F_areca(A, 12, 12.0, 0.066, 0.3, 9, 1.9)


@asset("palm_areca_s2", "trees7", note="cau, second shape: old, tall; ~14 m")  # noqa: F821
def palm_areca_s2(A):
    F_areca(A, 27, 14.2, 0.07, -0.5, 8, 1.75)


@asset("palm_areca_s3", "trees7", note="cau, third shape: young, a full crown; ~8 m")  # noqa: F821
def palm_areca_s3(A):
    F_areca(A, 31, 8.2, 0.062, 0.1, 10, 2.0)


# ======================================================== bamboo ========================================================
def F_culm(A, rnd, base, a, L, lean, cards=7, cols=("#7a9a3c", "#8aa444", "#9aab4a")):
    pts = [(base[0] + sin(a) * L * lean * (k / 5) ** 1.8, base[1] + L * k / 5 * (1 - 0.12 * (k / 5) ** 2), base[2] + cos(a) * L * lean * (k / 5) ** 1.8) for k in range(6)]  # noqa: F821
    F_add_bark(A, sweep(pts, [0.06, 0.055, 0.05, 0.042, 0.03, 0.018], 5), rnd.choice(cols), bark="bamboo")  # noqa: F821
    c = (base[0], base[1] + L * 0.55, base[2])
    for j in range(cards):  # leaf sprays along the upper culm, drooping outward
        f = 0.35 + 0.65 * j / max(1, cards - 1)
        k = min(4, int(f * 5))
        p = F_v(pts[k], F_v(pts[k + 1], pts[k], -1), f * 5 - k)
        F_clump(A, rnd, F_v(p, (rnd.uniform(-0.4, 0.4), -0.3, rnd.uniform(-0.4, 0.4))), rnd.uniform(1.3, 1.8), "bamboo",
              rnd.choice(["#4f8a3c", "#5c9845", "#477f36", "#6a9d48"]), c, out=0.75, tilt=0.5)


@replace("bamboo_clump", "trees", note="bụi tre (Bambusa blumeana, tre gai): a dense F_clump of 14 culms ~8-12 cm across arching "
         "outward, leaf sprays on the upper half; ~11 m (cut back; the species reaches 15-24 m)")
def bamboo_clump(A):
    rnd = F_random.Random(5)
    for i in range(14):
        a, r0 = rnd.uniform(0, 6.28), rnd.uniform(0.05, 0.6)
        F_culm(A, rnd, (sin(a) * r0, 0.0, cos(a) * r0), a, rnd.uniform(8.5, 11.5), rnd.uniform(0.18, 0.4))  # noqa: F821


@replace("bamboo_grove", "trees2", note="lũy tre làng: a 14 m village bamboo hedge (tre gai), 5 clumps of "
         "arching culms ~8-10 m with leaf sprays")
def bamboo_grove(A):
    rnd = F_random.Random(45)
    for c in range(5):
        cx = -5.6 + c * 2.8
        for i in range(7):
            a = rnd.uniform(0, 6.28)
            a = a if abs(cos(a)) > 0.3 else a + 1.0  # noqa: F821 (arching out of the hedge's line)
            F_culm(A, rnd, (cx + rnd.uniform(-0.4, 0.4), 0.0, rnd.uniform(-0.3, 0.3)), a, rnd.uniform(7.5, 10), rnd.uniform(0.3, 0.5), 3)


# ======================================================== F_broadleaf trees ===============================================
def F_bang(A, seed, r, tiers):
    """Cây bàng: whorls of level boughs, storey on storey (tiers: height, reach, boughs, forks, twigs), each a table of large leaves."""
    rnd = F_random.Random(seed)
    bark, H = "#8c8071", tiers[-1][0]
    F_trunk(A, [(0, 0, 0), (0.06, 0.24 * H, -0.02), (-0.02, 0.48 * H, 0.06), (0.02, 0.76 * H, 0.02), (0, H + 0.05, 0)],
            [r * q for q in (1.06, 0.88, 0.74, 0.47, 0.3)], bark, seg=15, bark="fissured", roots=5, flare=1.35, h=0.7, sharp=1.6)
    leaf_cols = ["#5f9a45", "#6aa64c", "#558f3e", "#68a24a"]
    for t_idx, (y, R, count, forks, sub_tip) in enumerate(tiers):
        # Golden-angle stagger across tiers prevents aligned 5-arm starfish spokes
        tier_off = t_idx * 2.39996
        for i in range(count):
            a = 6.283 * i / count + tier_off + rnd.uniform(-0.16, 0.16)
            p0 = (-0.04 * F_sin(a), y - 0.28, -0.04 * F_cos(a))  # (from the far side of the stem's axis: through it at every level)
            q = R * rnd.uniform(0.86, 1.1)
            p1 = (F_sin(a) * q, y + 0.22 + rnd.uniform(-0.08, 0.12), F_cos(a) * q)
            tips = F_branch_node(A, rnd, p0, p1, 0.11 * R / 4.0 + 0.032, 0.024, col=bark, order=1, max_order=3, arch=-R * 0.05, lift=0.22 + R * 0.03,
                                 bend=rnd.uniform(-0.18, 0.18), forks=forks, seg=4 if R > 1.5 else 3, tip_fork=True, sub_tip_fork=sub_tip, bark="fissured")
            centre = (0, y - 1.3, 0)
            for tip_p, _ in tips:
                F_sprays(A, rnd, F_v(tip_p, (0, 0.05, 0)), rnd.uniform(0.95, 1.2), "broad_large", rnd.choice(leaf_cols), centre, n=3)
            if R > 2.2:  # (a pad half way along: the storey reads whole from below and from the side)
                mid_p = (p1[0] * 0.56 + rnd.uniform(-0.25, 0.25), y + 0.22, p1[2] * 0.56 + rnd.uniform(-0.25, 0.25))
                F_sprays(A, rnd, mid_p, rnd.uniform(0.95, 1.15), "broad_large", rnd.choice(leaf_cols), centre, n=3)


@replace("tree_bang", "trees", note="cây bàng (Terminalia catappa), a street's grown tree: storeys of level boughs from ~5.4 m, 1-2 m apart, with layered "
         "large leaves; ~11 m (the species reaches 15-25 m)")
def tree_bang(A):
    F_bang(A, 1, 0.22, [(5.3, 3.45, 5, 2, True), (6.7, 2.90, 5, 2, True), (8.0, 2.30, 5, 2, True), (9.1, 1.60, 4, 1, True), (10.0, 0.90, 3, 1, False)])


@asset("tree_bang_s2", "trees", note="cây bàng, second shape: old, wide storeys; ~14 m")  # noqa: F821
def tree_bang_s2(A):
    F_bang(A, 7, 0.33, [(5.6, 4.6, 5, 2, True), (7.5, 4.1, 5, 2, True), (9.3, 3.3, 5, 2, True), (11.0, 2.3, 4, 1, True), (12.5, 1.5, 3, 1, False), (13.5, 0.8, 3, 1, False)])


@asset("tree_bang_s3", "trees", note="cây bàng, third shape: young, three clear storeys; ~8 m")  # noqa: F821
def tree_bang_s3(A):
    F_bang(A, 13, 0.11, [(4.7, 2.2, 5, 1, True), (6.0, 1.8, 4, 1, True), (7.1, 1.2, 4, 1, False), (7.8, 0.6, 3, 1, False)])


def F_street(A, seed, H, r, fork, crown, boughs, clumps, size, cell, cols, bark, kind="smooth", lead=1.0, flare=1.26, tint=0, puff=0.7, forks=2, leafy=0.8, droop=0.75):
    """A tree as it stands in a street, any species: a stem that hardly swells at the ground (no forest buttress: the radius half a metre up
    at most 1.25 x that at 1.3 m, tools/tree_feet.py), no bough under what a street keeps clear (assets.js clearStem: 4.5 m, of a small
    tree 55 % of its height), boughs that carry their leaves in masses with sky between them.
    H: height, r: radius at 1.3 m, fork: the lowest bough's height, crown: (half width, height of its middle, half height),
    lead: how far up the crown the stem goes on (1: to the top, as a dầu or a sao; near 0: it parts at the fork, as a phượng), puff: how
    thick a mass of leaves is for its width (an umbrella's are flat), leafy: a spray's size for `size` (0.8: a mass as dense as two crossed cards of
    `size`; less: an airy crown, sky between its leaves), droop: how far its tips hang."""
    rnd = F_random.Random(seed)
    R, cy, ry = crown
    lean = [(q * rnd.uniform(-1, 1), q * rnd.uniform(-1, 1)) for q in (0.04, 0.09, 0.12, 0.12, 0.12)]  # (nearly straight where one walks by)
    top = H - 1.0 if lead >= 1 else fork + lead * (H - 1.0 - fork)
    ys, rs = [0, 0.28 * fork, 0.7 * fork, fork, 0.5 * (fork + top) + (0.5 if lead >= 1 else 0), top], [1.06, 0.93, 0.8, 0.72, 0.42, 0.08]
    if lead < 1:
        rs[4:] = [0.72 - 0.3 * lead, 0.72 - 0.6 * lead]
    pts = [(0, 0, 0)] + [(x, y, z) for (x, z), y in zip(lean, ys[1:])]
    F_trunk(A, pts, [r * q for q in rs], bark, seg=12, bark=kind, roots=5, flare=flare, h=0.7, sharp=1.3, phase=rnd.uniform(0, 1.2))

    def stem(y):
        k = max(i for i in range(5) if ys[i] <= y)
        t = (y - ys[k]) / (ys[k + 1] - ys[k])
        return F_v(pts[k], F_v(pts[k + 1], pts[k], -1), t), r * (rs[k] + (rs[k + 1] - rs[k]) * t)
    tips = [((0, H - 0.9, 0), 0)] * 2
    for i in range(boughs):
        q = i / (boughs - 1)
        p, w = stem(fork + q * ((H - 2.6 if lead >= 1 else top - 0.05) - fork))
        a = 2.39996 * i + rnd.uniform(-0.35, 0.35)
        if lead >= 1:
            y1 = p[1] + 1.5 + 0.7 * q + rnd.uniform(-0.4, 0.6)
            L = 0.86 * R * max(0.3, 1 - ((y1 - cy) / (ry * 1.25)) ** 2) ** 0.5 * rnd.uniform(0.72, 1.12)
        else:  # (the outer boughs first, the inner ones steeper, to the crown's top)
            e = -0.25 + 1.0 * q + rnd.uniform(-0.12, 0.12)
            y1, L = cy + ry * e, 0.84 * R * max(0.1, 1 - (max(0.0, e) * 1.05) ** 2) ** 0.5 * rnd.uniform(0.8, 1.1)
        rise = y1 - p[1]
        tips += F_branch_node(A, rnd, p, (p[0] + F_sin(a) * L, y1, p[2] + F_cos(a) * L), min(0.15 if lead >= 1 else 0.24, (0.55 if lead >= 1 else 0.62 if forks < 3 else 0.72) * w), 0.03, col=bark, order=1, max_order=3,
                              arch=0.25 if lead >= 1 else 0.1 * rise, lift=0.0, bend=rnd.uniform(-0.25, 0.25), forks=forks, seg=4, tip_fork=True, sub_tip_fork=False, bark=kind)
    c = (0, cy - 0.35 * ry, 0)
    for i in range(clumps):  # the leaves sit in masses at the boughs' ends, sky between them
        p = tips[i % len(tips)][0]
        m = 1.25 if H > 10 else 0.95
        F_sprays(A, rnd, F_shell(rnd, (p[0] * 0.94, p[1] + 0.35 * puff / 0.7, p[2] * 0.94, m, m * puff * 0.8, m), 0.1, 0.95), leafy * size * rnd.uniform(0.85, 1.05), cell,
                 "#ffffff" if tint else rnd.choice(cols), c, n=3, droop=droop, tint=tint)
    return rnd


# The street species. Heights, girths, crowns and barks: FAO 1995-2000, Trees commonly cultivated in Southeast Asia (dầu rái: bark thin,
# greyish, smooth; phượng: to 15 m, umbrella to 15 m across, bark smooth and grey); Orwa et al. 2009 (phượng 10-15 m, girth to 2 m, crown wider than
# high, bark greyish-brown; bàng 15-25 m, whorls 1-2 m apart, bark grey-brown, rough with age; sao: bark scaly, grey to dark brown,
# furrowed; me: bark rough, fissured, greyish-brown; bằng lăng: bark smooth or in small papery flakes, grey to light fawn); Greening, Landscape and
# Tree Management Section, Hong Kong (sấu: to 25 m, crown rounded, foot buttressed, bark smooth, greyish white, peeling in flakes). Sizes in a Vietnamese street: me and
# one dầu from the measured Tôn Thất Thiệp (33 me: height 4.7-15.5 m, middle 10.9; trunk 0.29 m; crown 7 m across); not measured
# in a street yet, taken inside the ranges above: phượng, bằng lăng, sấu, bàng, sao.
F_DAU = ["#557f3a", "#628f44", "#4a7a36", "#6a9a4a"]
# one species, three shapes: the game takes one by where the tree stands, then changes each copy (web/js/ext/game/world/treeform.js)
@replace("tree_dau", "trees4", note="cây dầu rái (Dipterocarpus alatus), a street's grown tree: straight pale bole ~0.8 m through, a small swelling at "
         "the foot, high crown of large leaves; ~24 m (emergents reach 30-50 m)")
def tree_dau(A):
    F_street(A, 3, 22.0, 0.38, 12.0, (5.2, 17.0, 4.8), 11, 120, 1.8, "broad_large", F_DAU, "#c4bbad")


@asset("tree_dau_s2", "trees4", note="cây dầu rái, second shape: older, a wider crown on heavy boughs from ~12 m; ~25 m")  # noqa: F821
def tree_dau_s2(A):
    F_street(A, 17, 22.5, 0.44, 10.0, (6.4, 16.4, 5.6), 13, 135, 1.95, "broad_large", F_DAU, "#c4bbad")


@asset("tree_dau_s3", "trees4", note="cây dầu rái, third shape: young, a slim bole and a narrow pointed crown; ~20 m")  # noqa: F821
def tree_dau_s3(A):
    F_street(A, 29, 18.0, 0.27, 8.2, (3.6, 12.3, 5.3), 11, 100, 1.6, "broad_large", F_DAU, "#c4bbad")


F_PHUONG = dict(cell="feathery", cols=None, bark="#ab9f90", lead=0.22, tint=1, puff=0.32, forks=3, leafy=0.72, droop=0.35)  # (a few great limbs, each parting again: not a broom)


@replace("tree_phuong", "trees5", note="phượng vĩ (Delonix regia), a street's grown tree: a stem that parts at ~5 m into long level boughs, a flat umbrella "
         "crown of fine bipinnate leaves ~12 m across; ~10 m; paint A = crown (green most of the year, flame red May-Jul)")
def tree_phuong(A):
    F_street(A, 21, 9.4, 0.26, 5.2, (6.2, 7.7, 1.4), 5, 170, 2.1, **F_PHUONG)


@asset("tree_phuong_s2", "trees5", note="phượng vĩ, second shape: old, an umbrella ~15 m across; ~12 m; paint A = crown")  # noqa: F821
def tree_phuong_s2(A):
    F_street(A, 35, 11.4, 0.31, 5.4, (7.2, 9.3, 1.8), 6, 210, 2.25, **F_PHUONG)


@asset("tree_phuong_s3", "trees5", note="phượng vĩ, third shape: young; ~8 m; paint A = crown")  # noqa: F821
def tree_phuong_s3(A):
    F_street(A, 44, 7.6, 0.16, 4.6, (4.2, 6.4, 1.1), 4, 105, 1.75, **F_PHUONG)


def F_pine(A, rnd, x, z, h, y0=0.0, n=None, per=3, girth=1.0, low=0.45, wide=1.0):
    """Pinus kesiya: a reddish fissured bole, whorls of upturned branches with needle tufts; crown in the upper half (low: from where).
    The bole is ~0.5 m through at 25 m (it was 1.05)."""
    F_add_bark(A, lathe([(h * q * girth, y) for q, y in ((0.0125, 0), (0.0108, 0.5), (0.0098, 1.3), (0.0078, h * 0.4), (0.0052, h * 0.8), (0, h))], 9 if per > 1 else 6), "#a98a78", bark="fissured", m=M(x, y0, z))  # noqa: F821
    n = n or int(h * 2.4)
    c = (x, y0 + h * 0.72, z)
    for k in range(int(h / 2.2)):
        y = y0 + h * (low + (0.95 - low) * k / (h / 2.2))
        L = (h * 0.16 * (1 - (y - y0) / h * 0.85) + 0.6) * wide
        for j in range(3):
            a = rnd.uniform(0, 6.283)
            tip = (x + sin(a) * L, y + L * 0.3, z + cos(a) * L)  # noqa: F821
            F_limb(A, [(x, y, z), tip], 0.07 * h / 20 + 0.02, 0.02, "#97796a", 4, bark="fissured")
            for q in range(per):
                F_clump(A, rnd, F_v((x, y, z), F_v(tip, (x, y, z), -1), 0.45 + 0.9 * q / per), (rnd.uniform(1.2, 1.7) * h / 22 + 0.4) * (3 / per) ** 0.5, "pine",
                      rnd.choice(["#567f4c", "#5f8a52", "#4e7647", "#69945a"]), c, out=0.55, tilt=0.4)
    F_clump(A, rnd, (x, y0 + h * 0.97, z), 1.5, "pine", "#5f8a52", (x, y0, z), out=0.0)


@replace("tree_thong", "trees8", note="thông ba lá (Pinus kesiya, Đà Lạt): tall reddish fissured bole ~0.5 m through, whorls of upturned branches "
         "with tufts of needles in threes; ~25 m (the species reaches 30-45 m)")
def tree_thong(A):
    F_pine(A, F_random.Random(24), 0, 0, 25)


@asset("tree_thong_s2", "trees8", note="thông ba lá, second shape: old, a bare bole and a wide flat head; ~27 m")  # noqa: F821
def tree_thong_s2(A):
    F_pine(A, F_random.Random(52), 0, 0, 27, girth=1.25, low=0.6, wide=1.4)


@asset("tree_thong_s3", "trees8", note="thông ba lá, third shape: young, branches from lower down; ~16 m")  # noqa: F821
def tree_thong_s3(A):
    F_pine(A, F_random.Random(66), 0, 0, 16, girth=0.95, low=0.36, wide=1.0)


@replace("forest_pine", "trees2", note="đồi thông Đà Lạt: a ~15 m stand of 6 Pinus kesiya 14-22 m (the knoll is the terrain's)")
def forest_pine(A):
    rnd = F_random.Random(41)
    for x, z, h in ((0, 0, 22), (-3.5, 2, 18), (3.2, 2.8, 16), (-2.5, -3.5, 20), (3.6, -2.4, 17), (-5.2, -0.5, 14)):
        F_pine(A, rnd, x, z, h, 0.0, per=1)


def F_keo(A, rnd, x, z, h, n=40):
    F_broadleaf(A, rnd, ([(x, 0, z), (x + 0.1, h * 0.4, z), (x, h * 0.72, z + 0.1)], [0.15 * h / 16, 0.11 * h / 16, 0.07 * h / 16]),
              (x, h * 0.7, z + 0.1), (x, h * 0.8, z, 2.3, h * 0.2, 2.3), 4, int(n * 1.6), 1.1, "broad_small",
              ["#5a7d34", "#4f7230", "#64883c", "#567a33"], "#8c8478", limb_r=0.08, vol=True)


@replace("tree_keo", "trees2", note="keo lá tràm (Acacia mangium): slim straight grey trunk, compact oval crown of sickle-shaped "
         "phyllodes; ~16 m (15-20 m at a 5-8 year plantation harvest)")
def tree_keo(A):
    F_keo(A, F_random.Random(25), 0, 0, 16, 60)


@replace("plantation_acacia", "trees2", note="rừng keo trồng: a 12 x 12 m block, 3 rows of 4 straight Acacia mangium 12.5-15 m (the ground "
         "shader paints the soil; only a dark patch at each foot)")
def plantation_acacia(A):
    rnd = F_random.Random(44)
    for i in range(3):
        for j in range(4):
            x, z = -4 + 4 * i + rnd.uniform(-.2, .2), -4.5 + 3 * j
            F_keo(A, rnd, x, z, rnd.uniform(12.5, 15), 12)


def F_banyan(A, rnd, R, H, roots, n):
    """Ficus: fluted buttressed trunk, thick limbs, aerial roots (some rooted as pillars), a wide dark dome of glossy leaves."""
    bark, bark2 = "#7d6a55", "#6a5845"
    secs = []
    for y, r, f in ((0.0, 0.16 * R, 0.03 * R), (0.6, 0.12 * R, 0.022 * R), (0.15 * H, 0.09 * R, 0.016 * R), (0.37 * H, 0.085 * R, 0.012 * R)):
        secs.append([((r + f * sin(7 * a + y)) * sin(a), y, (r + f * sin(7 * a + y)) * cos(a)) for a in [6.283 * k / 20 for k in range(20)]])  # noqa: F821
    F_add_bark(A, loft(secs), bark, bark="fissured")  # noqa: F821
    for k in range(7):
        a = 6.283 * k / 7 + 0.3
        F_add_bark(A, sweep([(0.1 * R * sin(a), 1.4, 0.1 * R * cos(a)), (0.18 * R * sin(a), 0.4, 0.18 * R * cos(a)), (0.25 * R * sin(a), -0.05, 0.25 * R * cos(a))], [0.4, 0.22, 0.08], 6, 0.6), bark2, bark="fissured")  # noqa: F821
    top = 0.37 * H
    for k in range(6):
        a = 6.283 * k / 6 + rnd.uniform(-0.3, 0.3)
        L = R * rnd.uniform(0.32, 0.42)
        p1 = (sin(a) * L * 0.45, top + 0.12 * H, cos(a) * L * 0.45)  # noqa: F821
        p2 = (sin(a) * L, top + 0.22 * H, cos(a) * L)  # noqa: F821
        F_add_bark(A, sweep([(0, top - 0.3, 0), p1, p2], [0.05 * R, 0.03 * R, 0.012 * R], 7), bark, bark="fissured")  # noqa: F821
        for j in range(roots):
            t = rnd.uniform(0.3, 1.0)
            x, y, z = F_v(p1, F_v(p2, p1, -1), t)
            pillar = j == 0
            yb = 0.0 if pillar else rnd.uniform(0.08, 0.32) * H
            F_add_bark(A, sweep([(x, y, z), (x + rnd.uniform(-0.1, 0.1), (y + yb) / 2, z + rnd.uniform(-0.1, 0.1)), (x, yb, z)],  # noqa: F821
                                [0.12, 0.13, 0.18] if pillar else [0.04, 0.03, 0.015], 5 if pillar else 3), bark2, bark="fissured")
    c = (0, 0.7 * H, 0)
    for _ in range(n):
        u, w = rnd.uniform(-1, 1), rnd.uniform(-1, 1)
        if u * u + w * w > 1:
            continue
        d = u * u + w * w
        p = (u * R * 0.47, 0.72 * H + rnd.uniform(-0.06, 0.1) * H * (1 - d) + 0.13 * H * (1 - d) - 0.06 * H * d, w * R * 0.47)
        F_clump(A, rnd, p, rnd.uniform(1.9, 2.6) * R / 16, "broad_glossy", rnd.choice(["#2f5f2c", "#3a6b32", "#2a5528", "#456f36"]), c, out=0.65, n=3)


@replace("cay_da", "culture-village", note="cây đa đầu làng: an old banyan (Ficus benghalensis) ~15 m tall and 16 m across: a "
         "fluted, buttressed trunk, thick limbs, aerial roots hanging and rooting as pillar trunks, a wide dark crown of "
         "glossy leaves, and a small stone shrine (miếu) on a laterite plinth at its foot", wear=0.3)
def cay_da(A):
    F_banyan(A, F_random.Random(41), 16, 14.5, 5, 560)
    sz = 3.4
    A.add(box(1.6, 0.5, 1.4), "#8a4e2c", M(0, 0.25, sz), bev=0.02)  # noqa: F821
    A.add(box(0.9, 0.8, 0.8), "concrete", M(0, 0.9, sz))  # noqa: F821
    A.add(box(0.4, 0.45, 0.05), "#3a2a20", M(0, 0.85, sz + 0.41))  # noqa: F821
    A.add(gable(1.3, 1.2, 0.45, 0.0, 1.3), "terracotta", M(0, 0, sz))  # noqa: F821
    A.add(lathe([(0, 0), (0.08, 0), (0.1, 0.08), (0, 0.08)], 8), "gold_leaf", M(0, 0.5, sz + 0.55))  # noqa: F821


@replace("banyan_landmark", "nature", note="cây đa: a huge banyan (Ficus benghalensis) with a buttressed trunk, a skirt of aerial "
         "roots and a wide dark crown, ~12 m tall, 11 m across")
def banyan_landmark(A):
    F_banyan(A, F_random.Random(15), 11, 12, 3, 300)


F_SAO = dict(cell="broad_glossy", cols=["#4f8a3c", "#5c9845", "#47803a", "#3f7434"], bark="#7d6c5c", kind="fissured")


@replace("tree_sao", "trees4", note="cây sao đen (Hopea odorata), a street's grown tree: tall straight dark furrowed stem, a long crown of medium glossy "
         "leaves; ~20 m (the species reaches 45 m)")
def tree_sao(A):
    F_street(A, 2, 19.0, 0.30, 8.0, (3.9, 13.5, 5.0), 13, 135, 1.65, **F_SAO)


@asset("tree_sao_s2", "trees4", note="cây sao đen, second shape: old, a wide crown; ~24 m")  # noqa: F821
def tree_sao_s2(A):
    F_street(A, 72, 22.5, 0.39, 9.5, (5.0, 16.0, 6.0), 14, 160, 1.85, **F_SAO)


@asset("tree_sao_s3", "trees4", note="cây sao đen, third shape: young, a narrow crown; ~16 m")  # noqa: F821
def tree_sao_s3(A):
    F_street(A, 85, 15.0, 0.21, 6.4, (2.9, 10.6, 4.2), 11, 105, 1.45, **F_SAO)


F_SAU = dict(cell="broad_glossy", cols=["#355f2f", "#3d6e34", "#2f5a2c", "#46783a"], bark="#b9b5a4", lead=0.7, flare=1.32, puff=0.8)


@replace("tree_sau", "trees6", note="sấu (Dracontomelon duperreanum, Hà Nội's street tree), grown: straight pale stem, its foot swelling a little, a dense dark-green "
         "rounded crown of pinnate leaves; ~16 m (to 25 m)")
def tree_sau(A):
    F_street(A, 22, 16.0, 0.30, 6.0, (4.8, 11.0, 4.6), 12, 165, 1.75, **F_SAU)


@asset("tree_sau_s2", "trees6", note="sấu, second shape: old, a wide crown; ~19 m")  # noqa: F821
def tree_sau_s2(A):
    F_street(A, 91, 18.6, 0.40, 6.6, (6.0, 12.7, 5.4), 14, 205, 1.95, **F_SAU)


@asset("tree_sau_s3", "trees6", note="sấu, third shape: young; ~12 m")  # noqa: F821
def tree_sau_s3(A):
    F_street(A, 102, 12.0, 0.19, 5.4, (3.4, 8.7, 3.1), 9, 115, 1.5, **F_SAU)


F_ME = dict(cell="feathery", cols=["#6a9444", "#5f8a3e", "#78a04e", "#668f40"], bark="#857766", kind="fissured", lead=0.3, puff=0.7, leafy=0.72)


@replace("tree_me", "trees6", note="me (Tamarindus indica), a street's grown tree: a stem that parts at ~5 m, a rounded crown of fine feathery light-green "
         "leaves ~7 m across; ~11 m, the middle one of 33 measured in Tôn Thất Thiệp (the species reaches 30 m)")
def tree_me(A):
    F_street(A, 23, 10.4, 0.15, 5.2, (3.6, 7.7, 2.5), 9, 130, 1.6, **F_ME)


@asset("tree_me_s2", "trees6", note="me, second shape: old, a broad dome ~10 m across; ~13.5 m")  # noqa: F821
def tree_me_s2(A):
    F_street(A, 111, 12.6, 0.23, 5.4, (5.2, 9.2, 3.3), 12, 210, 1.85, **F_ME)


@asset("tree_me_s3", "trees6", note="me, third shape: young; ~8.5 m")  # noqa: F821
def tree_me_s3(A):
    F_street(A, 123, 8.5, 0.10, 4.7, (2.5, 6.7, 1.8), 7, 80, 1.35, **F_ME)


def _F_buttresses(A, x, z, n, r0, r1, h, col, phase=0.3):
    for k in range(n):
        a = 6.283 * k / n + phase
        F_limb(A, [(x + F_sin(a) * r0 * 0.45, h, z + F_cos(a) * r0 * 0.45),
                   (x + F_sin(a) * (r0 + r1) * 0.5, h * 0.28, z + F_cos(a) * (r0 + r1) * 0.5),
                   (x + F_sin(a) * r1, 0.0, z + F_cos(a) * r1)], r0 * 0.42, 0.04, col=col, seg=4)


def F_eucalyptus(A, rnd, x=0.0, z=0.0, h=22.0):
    """Eucalyptus camaldulensis: tall pale smooth trunk with peeling bark strips, open multi-order limbs, drooping grey-green leaves."""
    pts = [(x + 0.6 * (k / 5) ** 1.5, h * 0.68 * k / 5, z) for k in range(6)]
    F_add_bark(A, sweep(pts, [0.32, 0.26, 0.22, 0.18, 0.14, 0.10], 7), "#dcd6c8", bark="smooth")  # noqa: F821
    for y in (1.5, 4.0, 7.5):
        ox = x + 0.6 * (y / (h * 0.68)) ** 1.5
        F_add_bark(A, cyl(0.30 - y * 0.012, 0.31 - y * 0.012, 0.8, 7), "#a89a84", bark="smooth", m=M(ox, y, z))  # noqa: F821
    fork = pts[-1]
    c = (x + 0.4, h * 0.82, z)
    cols = ["#7d9a76", "#6f8c6a", "#88a37e"]
    for i in range(5):
        a = 6.283 * i / 5 + rnd.uniform(-0.25, 0.25)
        L = rnd.uniform(2.8, 4.0)
        end = (fork[0] + F_sin(a) * L, fork[1] + rnd.uniform(3.2, 5.4), z + F_cos(a) * L)
        tips = F_branch_node(A, rnd, fork, end, 0.11, 0.024, col="#d8d0c0", order=1, max_order=3,
                             arch=0.35, lift=0.25, bend=rnd.uniform(-0.25, 0.25), forks=2, seg=4)
        for tp, _ in tips:
            F_clump(A, rnd, F_v(tp, (0, -0.35, 0)), rnd.uniform(1.5, 2.0), "broad_small",
                    rnd.choice(cols), c, out=0.75, n=2, aspect=1.35, tilt=0.45)
    for _ in range(36):
        p = F_shell(rnd, (c[0], c[1], c[2], 3.8, 2.8, 3.8), 0.45, 0.65)
        F_twig(A, p, 0.5)
        F_clump(A, rnd, p, rnd.uniform(1.4, 1.9), "broad_small", rnd.choice(cols), c, out=0.75, n=2, aspect=1.3, tilt=0.45)


@replace("tree_bach_dan", "trees2", note="bạch đàn (Eucalyptus camaldulensis): tall pale peeling trunk, multi-order limbs, "
         "sparse open grey-green drooping crown, ~22 m")
def tree_bach_dan(A):
    F_eucalyptus(A, F_random.Random(26), 0.0, 0.0, 22.0)


@replace("tree_gao", "trees2", note="gạo (Bombax ceiba, hoa gạo): tall grey trunk swelling into its roots, whorls of ascending "
         "boughs forking to the crown's edge, open clusters along the twigs, ~20 m; paint A = clusters (red Feb-Apr on bare boughs, green rest of year)")
def tree_gao(A):
    rnd = F_random.Random(27)
    bark, limb_c = "#8a8478", "#7a7064"
    F_trunk(A, [(0, 0, 0), (0.05, 5.0, 0), (-0.04, 11.0, 0.05), (0.02, 15.5, 0)], [0.62, 0.50, 0.36, 0.17], bark,
            seg=15, bark="fissured", roots=5, flare=2.3, h=2.6, sharp=3.0, phase=0.4)
    # (height on the trunk, reach, rise of the tip, boughs); the last whorl ends the trunk: no bare spike
    for t_idx, (y, L, rise, cnt) in enumerate(((7.4, 5.2, 1.5, 5), (10.2, 4.7, 1.7, 5), (12.8, 3.8, 1.9, 5), (15.3, 2.4, 3.0, 5))):
        for j in range(cnt):
            a = 6.283 * j / cnt + t_idx * 2.39996 + rnd.uniform(-0.18, 0.18)
            R = L * rnd.uniform(0.85, 1.1)
            p1 = (F_sin(a) * R, y + rise + rnd.uniform(-0.3, 0.4), F_cos(a) * R)
            c = (0.0, y - 1.5, 0.0)
            tips = F_branch_node(A, rnd, (0.0, y, 0.0), p1, 0.15 * (L / 5) + 0.03, 0.035, col=limb_c, order=1, max_order=3,
                                 arch=-L * 0.06, lift=0.3, bend=rnd.uniform(-0.3, 0.3), forks=3 if L > 3 else 2, seg=5, bark="fissured")
            for tp, _ in tips:
                F_clump(A, rnd, tp, rnd.uniform(0.95, 1.3), "broad_large", "#ffffff", c, tint=1, out=0.5, n=2, tilt=0.5)
            for f in (0.45, 0.62, 0.8):  # (the flowers sit all along the bough's outer half)
                q = F_v(F_v((0.0, y, 0.0), F_v(p1, (0.0, y, 0.0), -1), f), (rnd.uniform(-0.4, 0.4), 0.3, rnd.uniform(-0.4, 0.4)))
                F_clump(A, rnd, q, rnd.uniform(0.8, 1.05), "broad_large", "#ffffff", c, tint=1, out=0.4, n=2, tilt=0.5)


@replace("tree_su", "trees2", note="sứ / đại (Plumeria rubra): short round grey trunk, thick blunt boughs forking in threes, a rosette of long "
         "leaves at every tip and open five-petalled flowers over it, ~5 m; paint A = flowers (white default; pink, red)")
def tree_su(A):
    rnd = F_random.Random(271)
    bark, greens = "#a19b8c", ["#5b9a44", "#4f8d3b", "#67a54c"]
    F_trunk(A, [(0, 0, 0), (0.05, 0.75, 0.03), (-0.02, 1.42, 0.02), (-0.02, 1.52, 0.02), (-0.02, 1.58, 0.02)], [0.23, 0.19, 0.175, 0.13, 0.02], bark, seg=12, roots=4, flare=1.35, h=0.45)  # (the head is round and closed between the boughs)

    def bough(p, a, reach, rise, r, order):
        q = (p[0] + F_sin(a) * reach, p[1] + rise * rnd.uniform(0.7, 1.3), p[2] + F_cos(a) * reach)
        m = F_v(F_v(p, F_v(q, p, -1), 0.5), (0, -0.10 * reach, 0))  # (the bough leaves flat and turns up)
        F_add_bark(A, sweep([p, m, q], [r, r * 0.9, r * 0.82], 9 if order < 2 else 7), bark, bark="smooth")  # noqa: F821
        if order < 3:
            F_add_bark(A, xf(sphere(r * 0.84, 9, 6), M(*q)), bark, bark="smooth")  # noqa: F821 (the next fork's joint, no thicker than the bough: at more it stood round it as a collar)
        if order == 3:
            for i in range(11):  # the rosette
                b = 2.39996 * i + a
                e = 0.15 + 0.8 * i / 11
                F_leaf(A, F_v(q, (0, 0.02, 0)), F_n((F_sin(b), e, F_cos(b))), rnd.uniform(0.34, 0.48), rnd.uniform(0.12, 0.15), rnd.choice(greens))
            if rnd.random() < 0.72:
                for _ in range(4):
                    f = (q[0] + rnd.uniform(-0.13, 0.13), q[1] + rnd.uniform(0.2, 0.34), q[2] + rnd.uniform(-0.13, 0.13))
                    F_frangipani(A, rnd, f, 0.17)
            return
        n = 3
        for i in range(n):
            b = a + (i - (n - 1) / 2) * 1.15 + rnd.uniform(-0.2, 0.2)
            k = (0.62, 0.66, 0.6)[order - 1]
            bough(q, b, reach * k * rnd.uniform(0.85, 1.1), max(0.3, rise * k * rnd.uniform(0.9, 1.25)), r * 0.72, order + 1)

    for i in range(4):
        bough((-0.02, 1.42, 0.02), 6.283 * i / 4 + rnd.uniform(-0.25, 0.25), rnd.uniform(1.0, 1.25), rnd.uniform(1.0, 1.35), 0.125, 1)


F_BL = dict(cell="broad_glossy", cols=["#4f8a3c", "#5c9845", "#47803a", "#558f3e"], bark="#c0b09a", lead=0.45, puff=0.8, leafy=0.72)


def F_panicles(A, rnd, n, crown, size=1.0):
    """The upright flower heads over a bằng lăng's crown (paint A)."""
    R, cy, ry = crown
    for _ in range(n):
        p = F_shell(rnd, (0, cy + 0.2, 0, R * 0.95, ry * 0.95, R * 0.95), 0.78, 0.35)
        F_twig(A, p, 0.2)
        F_clump(A, rnd, F_v(p, (0, 0.35, 0)), size * rnd.uniform(0.85, 1.15), "feathery", "#ffffff", (0.0, cy - 0.5 * ry, 0.0), tint=1, out=0.18, n=2, aspect=1.45, tilt=0.2)


@replace("tree_bang_lang", "trees5", note="bằng lăng (Lagerstroemia speciosa), a street's grown tree: slim pale flaking stem, rounded crown with upright "
         "flower panicles; ~11 m; paint A = panicles (purple May-Jul, green otherwise)")
def tree_bang_lang(A):
    F_panicles(A, F_street(A, 28, 11.0, 0.17, 5.3, (3.5, 8.1, 2.8), 8, 115, 1.5, **F_BL), 32, (3.5, 8.1, 2.8))


@asset("tree_bang_lang_s2", "trees5", note="bằng lăng, second shape: old, a wide crown; ~13 m; paint A = panicles")  # noqa: F821
def tree_bang_lang_s2(A):
    F_panicles(A, F_street(A, 51, 12.4, 0.22, 5.4, (4.4, 9.0, 3.2), 10, 155, 1.6, **F_BL), 40, (4.4, 9.0, 3.2))


@asset("tree_bang_lang_s3", "trees5", note="bằng lăng, third shape: young, a narrow crown; ~8 m; paint A = panicles")  # noqa: F821
def tree_bang_lang_s3(A):
    F_panicles(A, F_street(A, 63, 8.2, 0.10, 4.6, (2.3, 6.4, 1.8), 7, 75, 1.25, **F_BL), 20, (2.3, 6.4, 1.8), 0.85)


@replace("tree_ban", "trees2", note="hoa ban (Bauhinia variegata, Tây Bắc): low spreading tree, sparse leaves, crown covered "
         "in blossom, ~8 m; paint A = blossom (white default Feb-Mar, pink-purple variety)")
def tree_ban(A):
    rnd = F_random.Random(29)
    F_broadleaf(A, rnd, ([(0, 0, 0), (0.12, 1.1, 0.05), (0, 2.4, 0)], [0.26, 0.20, 0.16]), (0, 2.2, 0),
                (0, 5.4, 0, 3.1, 1.6, 3.1), 5, 58, 1.35, "broad_glossy",
                ["#6a9a4a", "#76a454", "#5c8c40"], "#7a6a5a", limb_r=0.12, leafy=0.72)
    c = (0.0, 4.4, 0.0)
    for _ in range(85):
        p = F_shell(rnd, (0, 5.6, 0, 3.3, 1.75, 3.3), 0.55, 0.55)
        F_sprays(A, rnd, p, rnd.uniform(0.75, 1.0), "broad_small", "#ffffff", c, tint=1, n=3)


def F_tram(A, rnd, x=0.0, z=0.0, h=13.0, cheap=False, girth=1.0, wide=1.0):
    """Melaleuca cajuputi: slender pale papery trunk, narrow ascending twigs, columnar grey-green crown."""
    pts = [(x, 0.0, z), (x + rnd.uniform(-0.15, 0.2), h * 0.42, z + rnd.uniform(-0.1, 0.1)),
           (x + rnd.uniform(-0.1, 0.15), h * 0.78, z + rnd.uniform(-0.1, 0.15)), (x, h * 0.96, z)]
    F_add_bark(A, sweep(pts, [q * girth for q in (0.16, 0.12, 0.08, 0.035)], 9 if not cheap else 5), "#d8ccb4", bark="fissured")  # noqa: F821
    F_wood(A, pts, 0.14 * girth, 0.035 * girth, "#d8ccb4", "fissured")
    cols = ["#6e8a5e", "#5e7b52", "#7a956a"]
    c = (x, h * 0.72, z)
    n_b = 4 if cheap else 6
    for i in range(n_b):
        f = 0.48 + 0.42 * i / max(1, n_b - 1)
        by = h * f
        k = 1 if by > pts[2][1] else 0  # (a twig starts in the stem where the stem is at that height, not over its foot)
        p0 = F_v(pts[k + 1], F_v(pts[k + 2], pts[k + 1], -1), (by - pts[k + 1][1]) / (pts[k + 2][1] - pts[k + 1][1]))
        a = 2.399 * i + rnd.uniform(-0.3, 0.3)
        end = (x + F_sin(a) * rnd.uniform(0.75, 1.25) * wide, min(h * 0.98, by + rnd.uniform(1.2, 2.0)), z + F_cos(a) * rnd.uniform(0.75, 1.25) * wide)
        tips = F_branch_node(A, rnd, p0, end, 0.045, 0.015, col="#d8ccb4", order=1, max_order=2,
                             arch=0.08, lift=0.25, forks=1 if cheap else 2, seg=3, tip_fork=not cheap, sub_tip_fork=False)
        for tp, _ in tips:
            F_sprays(A, rnd, tp, rnd.uniform(0.8, 1.05), "broad_small", rnd.choice(cols), c, n=2 if cheap else 3, droop=0.9)
    for _ in range(10 if cheap else 28):
        p = F_shell(rnd, (x, h * 0.74, z, 1.35 * wide, h * 0.22, 1.35 * wide), 0.35, 0.75)
        F_sprays(A, rnd, p, rnd.uniform(0.8, 1.05), "broad_small", rnd.choice(cols), c, n=2 if cheap else 3, droop=0.9)


@replace("tree_tram", "trees8", note="tràm (Melaleuca cajuputi, U Minh): slender pale papery trunk, narrow columnar grey-green crown, ~13 m")
def tree_tram(A):
    F_tram(A, F_random.Random(30), 0.0, 0.0, 13.0)


@asset("tree_tram_s2", "trees8", note="tràm, second shape: old, a fuller crown; ~16 m")  # noqa: F821
def tree_tram_s2(A):
    F_tram(A, F_random.Random(47), 0.0, 0.0, 16.0, girth=1.4, wide=1.45)


@asset("tree_tram_s3", "trees8", note="tràm, third shape: young, slim; ~10 m")  # noqa: F821
def tree_tram_s3(A):
    F_tram(A, F_random.Random(58), 0.0, 0.0, 10.0, girth=0.7, wide=0.85)


def F_dipterocarp(A, rnd, x=0.0, z=0.0, h=14.0, cheap=False, girth=1.0, wide=1.0, bend=1.0):
    """Dry-forest dipterocarp (rừng khộp): crooked dark fire-scorched trunk, multi-order limbs, large tinted leaves."""
    p = [(x, 0.0, z), (x + 0.28 * bend, h * 0.34, z - 0.1 * bend), (x - 0.18 * bend, h * 0.62, z + 0.18 * bend)]
    F_add_bark(A, sweep(p, [h * q * girth for q in (0.017, 0.013, 0.010)], 9 if not cheap else 5), "#94836f", bark="fissured")  # noqa: F821
    fork = p[-1]
    c = (x, h * 0.78, z)
    n_b = 4 if cheap else 6
    for i in range(n_b):
        a = 6.283 * i / n_b + rnd.uniform(-0.35, 0.35)
        r = rnd.uniform(0.22, 0.36) * h * wide
        end = (x + F_sin(a) * r, h * rnd.uniform(0.76, 0.94), z + F_cos(a) * r)
        tips = F_branch_node(A, rnd, fork, end, h * 0.0085 * girth, 0.018, col="#94836f", order=1, max_order=2 if cheap else 3,
                             arch=0.18, lift=0.15, bend=rnd.uniform(-0.2, 0.2), forks=1 if cheap else 2,
                             seg=4 if not cheap else 3, tip_fork=True, sub_tip_fork=not cheap, bark="fissured")
        for tp, _ in tips:
            F_sprays(A, rnd, tp, rnd.uniform(1.3, 1.65) * (h / 14.0), "broad_large", "#ffffff", c, tint=1, n=3)
    for _ in range(8 if cheap else 24):
        pt = F_shell(rnd, (x, h * 0.80, z, h * 0.32 * wide, h * 0.16, h * 0.32 * wide), 0.5, 0.7)
        F_sprays(A, rnd, pt, rnd.uniform(1.2, 1.6) * (h / 14.0), "broad_large", "#ffffff", c, tint=1, n=3)


@replace("tree_dipterocarp", "trees8", note="cây dầu/ cẩm liên rừng khộp (Đắk Lắk dry dipterocarp): crooked dark trunk, sparse "
         "clusters of big leaves, ~14 m; paint A = leaves (green May-Nov, rust-brown in the dry season)")
def tree_dipterocarp(A):
    F_dipterocarp(A, F_random.Random(31), 0.0, 0.0, 14.0)


@asset("tree_dipterocarp_s2", "trees8", note="cẩm liên, second shape: old, a wide head on a bent bole; ~16 m; paint A = leaves")  # noqa: F821
def tree_dipterocarp_s2(A):
    F_dipterocarp(A, F_random.Random(49), 0.0, 0.0, 16.0, girth=1.2, wide=1.15, bend=1.7)


@asset("tree_dipterocarp_s3", "trees8", note="cẩm liên, third shape: young, slim; ~10 m; paint A = leaves")  # noqa: F821
def tree_dipterocarp_s3(A):
    F_dipterocarp(A, F_random.Random(61), 0.0, 0.0, 10.0, girth=0.85, wide=0.8, bend=0.5)


@replace("tree_evergreen_tall", "trees2", note="rainforest emergent (dầu rái/ sao, Cát Tiên): buttress roots, clean pale bole, "
         "broad cauliflower crown ~16 m wide above the canopy, ~38 m")
def tree_evergreen_tall(A):
    rnd = F_random.Random(32)
    F_broadleaf(A, rnd, ([(0, 0, 0), (0.1, 10, 0), (-0.05, 20, 0.1), (0, 27.5, 0)], [0.95, 0.66, 0.52, 0.36]),
                (0, 26.5, 0), (0, 32.0, 0, 8.6, 3.8, 8.6), 6, 145, 2.5, "broad_large",
                ["#355f2f", "#3d6e34", "#2f5a2c", "#46783a"], "#9a9080", limb_r=0.28, vol=True)
    _F_buttresses(A, 0, 0, 5, 0.9, 2.6, 4.0, "#9a9080", phase=0.3)


@replace("forest_evergreen", "trees2", note="rừng kín thường xanh: a ~14 m patch of tropical evergreen forest: one buttressed "
         "emergent, a closed canopy of 6 trees 16-22 m, sub-canopy & understorey shrubs")
def forest_evergreen(A):
    rnd = F_random.Random(40)
    # 1 buttressed emergent
    F_broadleaf(A, rnd, ([(1, 0, -1), (1.05, 10, -1), (1, 21.5, -1)], [0.68, 0.48, 0.30]),
                (1, 21.0, -1), (1, 25.8, -1, 5.8, 3.2, 5.8), 5, 68, 2.1, "broad_large",
                ["#355f2f", "#3d6e34", "#2f5a2c", "#46783a"], "#9a9080", limb_r=0.20, vol=True)
    _F_buttresses(A, 1, -1, 4, 0.6, 1.8, 2.6, "#9a9080", phase=0.3)
    # 6 surrounding canopy trees
    canopy_cols = ["#4f8a3c", "#5c9845", "#47803a", "#558f3e", "#355f2f", "#3d6e34"]
    for i in range(6):  # (no two alike: thick and thin, leaning, crowns that begin at half their height; six even poles under one roof looked like a fence)
        a, r, h = 6.283 * i / 6 + rnd.uniform(-0.4, 0.4), rnd.uniform(3.2, 5.6), rnd.uniform(12.5, 21.0)
        x, z, g = F_sin(a) * r, F_cos(a) * r, rnd.uniform(0.6, 1.15)
        lx, lz = x * rnd.uniform(0.05, 0.3), z * rnd.uniform(0.05, 0.3)
        F_broadleaf(A, rnd, ([(x, 0, z), (x + 0.25 * lx + rnd.uniform(-0.25, 0.25), h * 0.3, z + 0.25 * lz + rnd.uniform(-0.25, 0.25)), (x + lx, h * 0.62, z + lz)], [0.30 * g, 0.23 * g, 0.15 * g]),
                    (x + lx, h * 0.60, z + lz), (x + lx, h * 0.77, z + lz, 3.7, h * 0.23, 3.7), 4, 34, 2.0, "broad_glossy",
                    canopy_cols, rnd.choice(["#6a5a4a", "#82756a", "#8f8778"]), limb_r=0.11 * g, vol=True)
    # sub-canopy: young trees with leaves from head height up
    for i in range(5):
        a, r, sh = 6.283 * i / 5 + rnd.uniform(-0.3, 0.3), rnd.uniform(2.4, 6.2), rnd.uniform(5.0, 9.5)
        sx, sz = F_sin(a) * r, F_cos(a) * r
        F_broadleaf(A, rnd, ([(sx, 0, sz), (sx + rnd.uniform(-0.3, 0.3), sh * 0.4, sz + rnd.uniform(-0.3, 0.3))], [0.10, 0.06]),
                    (sx, sh * 0.38, sz), (sx, sh * 0.66, sz, 1.9, sh * 0.32, 1.9), 2, 14, 1.6, "broad_glossy",
                    canopy_cols, "#6a5a4a", limb_r=0.05, vol=True)
    # shrubs close the foot of the stand
    for i in range(10):
        a, r, s = 6.283 * i / 10 + rnd.uniform(-0.25, 0.25), rnd.uniform(4.6, 6.6), rnd.uniform(1.3, 1.9)
        sx, sz = F_sin(a) * r, F_cos(a) * r
        F_clump(A, rnd, (sx, s * 0.55, sz), s, "broad_glossy", rnd.choice(["#3f7a3a", "#4f8a3c", "#47803a"]), (sx, 0.1, sz), out=0.45, n=4, vol=True)


@replace("forest_tram", "trees2", note="rừng tràm U Minh: ~13 m patch of 11 slender pale melaleuca trees")
def forest_tram(A):
    rnd = F_random.Random(42)
    for i in range(11):
        a, r, h = i * 2.4, 1.0 + 4.8 * ((i + 0.5) / 11) ** 0.5, rnd.uniform(9.5, 14.0)
        x, z = F_sin(a) * r, F_cos(a) * r
        F_tram(A, rnd, x, z, h, cheap=True)


@replace("forest_dipterocarp", "trees2", note="rừng khộp (Đắk Lắk dry dipterocarp forest): ~14 m patch, 5 sparse crooked trees "
         "on dry grass; paint A = leaves (green May-Nov, rust-brown Dec-Apr)")
def forest_dipterocarp(A):
    rnd = F_random.Random(43)
    for x, z, h in ((0, 0, 15), (-4, 2.5, 11), (4, 3, 12), (-2.5, -4.5, 13), (4.2, -3.0, 10)):
        F_dipterocarp(A, rnd, x, z, h, cheap=True)
    for _ in range(12):
        a, r = rnd.uniform(0, 6.283), rnd.uniform(1.0, 6.5)
        gx, gz = F_sin(a) * r, F_cos(a) * r
        for k in range(2):
            ang = a + k * 1.57
            F_card(A, (gx, 0.0, gz), (0.0, 0.55, 0.0), (F_sin(ang) * 0.35, 0.0, F_cos(ang) * 0.35),
                   "grass", rnd.choice(["#c9b070", "#b89e60"]), (0.0, 1.0, 0.0), fl=(0.05, 0.7))


# ======================================================== crops =========================================================
@replace("rubber_tree_row", "nature", note="cao su (Hevea brasiliensis): a plantation row of 4 straight pale trees 3 m apart, "
         "tapping panels and collecting cups at ~1.3 m, small high crowns of trifoliate leaves; ~16 m")
def rubber_tree_row(A):
    rnd = F_random.Random(5)
    for i in range(4):
        x = -4.5 + i * 3
        h = rnd.uniform(14.5, 16.5)
        F_broadleaf(A, rnd, ([(x, 0, 0), (x + 0.1, h * 0.35, 0), (x, h * 0.62, 0.05)], [0.17, 0.13, 0.08]), (x, h * 0.6, 0.05),
                  (x, h * 0.78, 0, 2.2, h * 0.17, 2.0), 4, 48, 1.15, "broad_glossy", ["#3f7a3a", "#4a8a3c", "#356b38"], "#b4aa98", limb_r=0.08, vol=True)
        A.add(cyl(0.055, 0.045, 0.1, 6), "#2a2622", M(x + 0.12, 1.15, 0.13), rough=0.45)  # noqa: F821
        A.add(box(0.02, 0.5, 0.2), "#8a7a62", M(x + 0.15, 1.45, 0.05, 0, 0.6, 0.5), rough=0.72)  # noqa: F821 (the tapping cut)


@replace("coffee_shrub", "nature", note="cà phê vối (Coffea canephora): a multi-stem glossy dark-green shrub pruned to ~2.4 m, "
         "cherry clusters along the branches; paint A = the cherries (red ripe, white blossom)")
def coffee_shrub(A):
    rnd = F_random.Random(7)
    for k in range(4):
        a = 6.283 * k / 4 + 0.4
        F_limb(A, [(0, 0, 0), (sin(a) * 0.15, 0.8, cos(a) * 0.15), (sin(a) * 0.35, 2.1, cos(a) * 0.35)], 0.045, 0.015, "#6b4f35")  # noqa: F821
    c = (0, 1.1, 0)
    for _ in range(54):
        p = F_shell(rnd, (0, 1.3, 0, 0.98, 0.95, 0.98), 0.38, 0.82)
        F_clump(A, rnd, p, rnd.uniform(0.55, 0.78), "broad_glossy", rnd.choice(["#2f5f2c", "#3a6e34", "#2a552a"]), c, out=0.6)
    for _ in range(18):
        p = F_shell(rnd, (0, 1.2, 0, 0.75, 0.8, 0.75), 0.5)
        A.add(blob(0.05, 4, 2), "#c4302b", M(*p), tint=1, rough=0.30)  # noqa: F821


@replace("tea_bush_row", "nature", note="hàng chè (Camellia sinensis): a 6.4 m row of tea pruned to a flat plucking table ~0.85 m "
         "high and 1 m wide, on a low earth ridge")
def tea_bush_row(A):
    rnd = F_random.Random(9)
    for i in range(10):
        z = -2.9 + i * 0.64
        for k in range(3):
            a = rnd.uniform(0, 6.283)
            F_limb(A, [(0, 0.1, z), (sin(a) * 0.3, 0.7, z + cos(a) * 0.2)], 0.03, 0.012, "#6b5a40", 4)  # noqa: F821
    for _ in range(70):  # the flat top: clusters lying nearly flat; the sides: upright ones
        z = rnd.uniform(-3.1, 3.1)
        if rnd.random() < 0.6:
            p = (rnd.uniform(-0.42, 0.42), 0.78 + rnd.uniform(-0.03, 0.04), z)
            F_clump(A, rnd, p, rnd.uniform(0.4, 0.55), "broad_small", rnd.choice(["#4f8f3a", "#5a9a42", "#6aa84a"]), (0, 0.2, z), out=0.9, tilt=0.2)
        else:
            sd = rnd.choice((-1, 1))
            p = (sd * rnd.uniform(0.38, 0.5), rnd.uniform(0.3, 0.7), z)
            F_clump(A, rnd, p, rnd.uniform(0.4, 0.55), "broad_small", rnd.choice(["#4f8f3a", "#488a36", "#3f7a32"]), (0, p[1], z), out=0.6)


def F_banana(A, rnd, x, z, h, nl=7):
    A.add(cyl(0.11, 0.18, h, 7), "#9bbf6a", M(x, h / 2, z), rough=0.58)  # noqa: F821
    for k in range(nl):
        a = 2.399 * k + rnd.uniform(-0.2, 0.2)
        L, rise = rnd.uniform(1.9, 2.5), rnd.uniform(0.3, 1.1)
        base = (x, h - 0.1, z)
        pet = F_v(base, (sin(a) * 0.45, rise * 0.4, cos(a) * 0.45))  # noqa: F821
        F_limb(A, [base, pet], 0.04, 0.03, "#7fa850", 4)
        pts = [(pet[0] + sin(a) * L * t, pet[1] + rise * L * t * (1 - t) * 0.8 - 0.6 * t * t * L * 0.4, pet[2] + cos(a) * L * t) for t in (0, 0.2, 0.4, 0.6, 0.8, 1.0)]  # noqa: F821
        F_ribbon(A, pts, (cos(a), 0, -sin(a)), 0.32, "banana", rnd.choice(["#5fa545", "#6ab04c", "#58a040"]), 0.25)  # noqa: F821


@replace("banana_plant", "nature", note="chuối (Musa): a F_clump of a fruiting pseudostem ~3 m with 7 broad torn leaves to 2.5 m and "
         "a hanging bunch, plus a sucker; ~4.5 m")
def banana_plant(A):
    rnd = F_random.Random(13)
    F_banana(A, rnd, 0, 0, 3.0)
    F_banana(A, rnd, 0.6, -0.4, 1.6, 4)
    A.add(cyl(0.03, 0.04, 0.8, 5), "#7fa850", M(0.3, 2.5, 0.2, 0.5, 0, 0), rough=0.58)  # noqa: F821
    A.add(lathe([(0, 0), (0.16, 0.12), (0.2, 0.45), (0.12, 0.75), (0, 0.8)], 7), "#c8d04a", M(0.35, 1.45, 0.35), rough=0.44)  # noqa: F821
    A.add(blob(0.12, 5, 3), "#7a2a4a", M(0.35, 1.3, 0.38, 0, 0, 0, 1, 1.4, 1), rough=0.38)  # noqa: F821


@replace("crop_pepper", "regional", note="hồ tiêu (Piper nigrum): a row of 4 vines trained up 3.5 m posts, dense columns of "
         "glossy heart-shaped leaves, Tây Nguyên / Gia Lai")
def crop_pepper(A):
    rnd = F_random.Random(17)
    for i in range(4):
        x = -1.6 + i * 1.07
        A.add(box(0.16, 3.5, 0.16), "#9a948a", M(x, 1.75, 0), rough=0.90)  # noqa: F821
        for _ in range(26):
            y = rnd.uniform(0.4, 3.4)
            r = 0.34 * (1 - 0.35 * (y / 3.5) ** 2)
            a = rnd.uniform(0, 6.283)
            F_clump(A, rnd, (x + sin(a) * r, y, cos(a) * r), rnd.uniform(0.5, 0.72), "broad_glossy",  # noqa: F821
                  rnd.choice(["#2f6a30", "#3a7a38", "#2a5f2a"]), (x, y, 0), out=0.4)


@replace("mangrove_clump", "nature", note="đước/mắm clump: glossy dark evergreen crowns on arching stilt prop roots over tidal mud, ~4.5 m")
def mangrove_clump(A):
    rnd = F_random.Random(4)
    A.add(lathe([(2.0, 0.0), (1.7, 0.10), (0.0, 0.14)], 12), "#4e4135", rough=0.72)  # noqa: F821 (wet tidal mudflat mound)
    stems = ((0.0, 0.0, 2.7), (-0.65, 0.45, 2.25), (0.72, -0.35, 2.40))
    for si, (sx, sz, sh) in enumerate(stems):
        F_add_bark(A, sweep([(sx * 0.5, 0.75, sz * 0.5), (sx * 0.85, sh * 0.55, sz * 0.85), (sx, sh, sz)],  # noqa: F821
                            [0.11, 0.08, 0.045], 6), "#5a4635", bark="fissured")
        n_roots = 6 if si == 0 else 4
        for k in range(n_roots):
            a = 6.283 * k / n_roots + si * 0.7 + rnd.uniform(-0.2, 0.2)
            y_join = rnd.uniform(0.75, 1.55)
            r_out = rnd.uniform(0.75, 1.35)
            rx, rz = sx * 0.7 + F_sin(a) * r_out, sz * 0.7 + F_cos(a) * r_out
            F_add_bark(A, sweep([(sx * 0.7, y_join, sz * 0.7),  # noqa: F821
                                 ((sx * 0.7 + rx) * 0.55, y_join * 0.65, (sz * 0.7 + rz) * 0.55),
                                 (rx, 0.0, rz)], [0.052, 0.042, 0.032], 5), "#543f2e", bark="fissured")
    c = (0.0, 2.5, 0.0)
    cols = ["#2a582b", "#346a34", "#244d25", "#3f753a"]
    for _ in range(44):
        p = F_shell(rnd, (0.0, 2.95, 0.0, 1.85, 1.05, 1.85), 0.35, 0.75)
        F_clump(A, rnd, p, rnd.uniform(0.95, 1.35), "broad_glossy", rnd.choice(cols), c, out=0.6, n=2, vol=True)


@replace("blossom_tree", "nature", note="hoa: spreading flowering tree (đào, mai, phượng, bằng lăng…) with gnarled branches & dense blossom; ~6 m; paint A = blossom")
def blossom_tree(A):
    rnd = F_random.Random(16)
    bark = "#624b38"
    F_broadleaf(A, rnd, ([(0, 0, 0), (0.08, 1.2, 0.04), (-0.02, 2.45, 0.02)], [0.24, 0.18, 0.14]), (0, 2.25, 0.02),
                (0, 4.35, 0, 2.45, 1.55, 2.45), 5, 78, 1.25, "broad_small", ["#ffffff"], bark, tint=1,
                inner=0.42, out=0.65, limb_r=0.11, cards=2, vol=True, bark_kind="fissured")
    c = (0.0, 3.8, 0.0)
    for _ in range(28):
        p = F_shell(rnd, (0, 4.2, 0, 2.1, 1.2, 2.1), 0.3, 0.65)
        F_clump(A, rnd, p, rnd.uniform(0.85, 1.15), "broad_glossy", rnd.choice(["#558a3d", "#649848"]), c, out=0.55, n=2, vol=True)


@replace("sugarcane_clump", "nature", note="mía (Saccharum): dense clump of jointed green-gold canes with arching leaf blades & silvery plumes, ~3.6 m")
def sugarcane_clump(A):
    rnd = F_random.Random(9)
    for i in range(13):
        x, z = rnd.uniform(-0.62, 0.62), rnd.uniform(-0.62, 0.62)
        h = rnd.uniform(2.8, 3.55)
        lean_a = rnd.uniform(0, 6.283)
        lean = rnd.uniform(0.06, 0.24)
        pts = [(x, 0.0, z), (x + F_sin(lean_a) * lean * 0.4, h * 0.5, z + F_cos(lean_a) * lean * 0.4),
               (x + F_sin(lean_a) * lean, h, z + F_cos(lean_a) * lean)]
        F_add_bark(A, sweep(pts, [0.042, 0.038, 0.028], 5), rnd.choice(["#9ea84c", "#b89f4a", "#7f9642"]), bark="bamboo")  # noqa: F821
        for k in range(4):
            a = 2.399 * k + i
            yf = h * (0.48 + 0.14 * k)
            bx, bz = x + F_sin(lean_a) * lean * (yf / h), z + F_cos(lean_a) * lean * (yf / h)
            lpts = [(bx + F_sin(a) * L * t, yf + 0.28 * t - 0.55 * t * t, bz + F_cos(a) * L * t)
                    for L in (0.95,) for t in (0.0, 0.35, 0.7, 1.0)]
            F_ribbon(A, lpts, (F_cos(a), 0, -F_sin(a)), 0.055, "banana", rnd.choice(["#5f9a42", "#6ea84c", "#508a38"]), fold=0.22)
        if i < 4:
            F_card(A, pts[-1], (0.0, 0.48, 0.0), (0.14, 0.0, 0.0), "reed", "#d6cfbe", (0.0, 1.0, 0.0), fl=(0.3, 1.0), rough=0.72)


@replace("seagrass_tuft", "nature", ao_r=0.3, note="cỏ biển: undulating tuft of swaying ribbon seagrass blades on sand, ~1 m")
def seagrass_tuft(A):
    rnd = F_random.Random(22)
    A.add(lathe([(0.36, 0.0), (0.22, 0.02), (0.0, 0.03)], 8), "#b8a882", rough=0.94)  # noqa: F821
    for i in range(18):
        a = 6.283 * i / 18 + rnd.uniform(-0.2, 0.2)
        h = rnd.uniform(0.55, 1.05)
        r0 = rnd.uniform(0.02, 0.18)
        bx, bz = F_sin(a) * r0, F_cos(a) * r0
        wob = rnd.uniform(0.08, 0.22)
        pts = [(bx, 0.0, bz), (bx + F_sin(a) * wob * 0.4, h * 0.38, bz + F_cos(a) * wob * 0.4),
               (bx + F_sin(a + 0.4) * wob * 0.85, h * 0.72, bz + F_cos(a + 0.4) * wob * 0.85),
               (bx + F_sin(a + 0.2) * wob * 1.15, h, bz + F_cos(a + 0.2) * wob * 1.15)]
        F_ribbon(A, pts, (F_cos(a), 0, -F_sin(a)), 0.032, "grass", rnd.choice(["#388c4a", "#4da35c", "#2d783d"]), fold=0.15)


@replace("water_hyacinth", "trees2", note="lục bình (Eichhornia crassipes): floating raft of glossy rosettes with bulbous petioles & lavender flower spikes")
def water_hyacinth(A):
    rnd = F_random.Random(55)
    for idx in range(22):
        x, z = rnd.uniform(-2.2, 2.2), rnd.uniform(-1.25, 1.25)
        if (x / 2.35) ** 2 + (z / 1.35) ** 2 > 1:
            continue
        col = rnd.choice(["#4f9238", "#5ea042", "#438430"])
        A.add(sphere(0.085, 6, 4), "#659e40", M(x, 0.04, z, 0, 0, 0, 1.3, 0.65, 1.3), rough=0.38)  # noqa: F821 (swollen floats)
        for k in range(3):
            a = 6.283 * k / 3 + rnd.uniform(-0.3, 0.3)
            up = (F_sin(a) * 0.14, rnd.uniform(0.24, 0.34), F_cos(a) * 0.14)
            F_card(A, (x, 0.05, z), up, (F_cos(a) * 0.18, 0.0, -F_sin(a) * 0.18), "broad_glossy", col,
                   F_n((F_sin(a) * 0.3, 1.0, F_cos(a) * 0.3)), fl=(0.05, 0.7), rough=0.34)
        if idx % 3 == 0:
            A.add(cyl(0.012, 0.018, 0.42, 4), "#5b8e3e", M(x, 0.24, z), rough=0.52)  # noqa: F821
            A.add(lathe([(0.0, 0.0), (0.075, 0.08), (0.065, 0.20), (0.0, 0.28)], 6), "#b48ce0", M(x, 0.38, z), rough=0.40)  # noqa: F821


@replace("crop_cassava", "regional", note="sắn (Manihot esculenta): ~4 x 4 m patch of 9 cassava plants (knobby woody stems, palmate leaf whorls), ~1.8 m")
def crop_cassava(A):
    rnd = F_random.Random(10)
    A.add(box(4.0, 0.08, 4.0), "#8d6d48", M(0, 0.0, 0), rough=0.90)  # noqa: F821
    for i in range(9):
        x, z = (i % 3 - 1) * 1.2 + rnd.uniform(-0.1, 0.1), (i // 3 - 1) * 1.2 + rnd.uniform(-0.1, 0.1)
        h = rnd.uniform(1.35, 1.65)
        F_add_bark(A, sweep([(x, 0.04, z), (x + rnd.uniform(-0.06, 0.06), h * 0.55, z + rnd.uniform(-0.06, 0.06)), (x, h, z)],  # noqa: F821
                            [0.045, 0.032, 0.022], 5), "#8b7256", bark="smooth")
        F_clump(A, rnd, (x, h + 0.08, z), rnd.uniform(0.65, 0.85), "broad_small",
                rnd.choice(["#529840", "#468a38", "#60a64c"]), (x, h * 0.5, z), out=0.55, n=3)


def F_maize_patch(A, ripe):
    rnd = F_random.Random(11 + ripe)
    A.add(box(4.0, 0.08, 4.0), "#846644", M(0, 0.0, 0), rough=0.90)  # noqa: F821
    for i in range(9):
        x, z = (i % 3 - 1) * 1.2 + rnd.uniform(-0.1, 0.1), (i // 3 - 1) * 1.2 + rnd.uniform(-0.1, 0.1)
        h = 2.1 if ripe else 0.92
        F_add_bark(A, cyl(0.022, 0.034, h, 5), "#c9b27a" if ripe else "#6aa64c", bark="bamboo", m=M(x, h * 0.5, z))  # noqa: F821
        for k in range(5):
            a = k * 1.85 + i
            yf = 0.25 + h * (0.14 * k + 0.1)
            pts = [(x + F_sin(a) * L * t, yf + 0.18 * t - 0.35 * t * t, z + F_cos(a) * L * t)
                   for L in (0.85 if ripe else 0.55,) for t in (0.0, 0.35, 0.7, 1.0)]
            F_ribbon(A, pts, (F_cos(a), 0, -F_sin(a)), 0.075, "banana" if not ripe else "rice_ripe",
                     rnd.choice(["#bda464", "#cfb874"] if ripe else ["#5a9842", "#68a64c"]), fold=0.25)
        if ripe:
            A.add(lathe([(0, 0), (0.055, 0.08), (0.045, 0.24), (0, 0.32)], 6), "#d9c07a", M(x + 0.07, 1.22, z, 0, 0, -0.25), rough=0.62)  # noqa: F821
            F_card(A, (x, h, z), (0, 0.28, 0), (0.1, 0, 0), "reed", "#e4d28a", (0, 1, 0), fl=(0.3, 1.0), rough=0.72)


@replace("crop_maize", "regional", note="ngô non: ~4 x 4 m patch of 9 young green maize plants with arching leaf blades ~0.9 m")
def crop_maize(A):
    F_maize_patch(A, 0)


@replace("crop_maize_ripe", "regional", note="ngô chín: ~4 x 4 m patch of 9 tall (2.1 m) golden maize plants with husked cobs and tassels")
def crop_maize_ripe(A):
    F_maize_patch(A, 1)


def F_orchard_patch(A, fruit, kinds):
    rnd = F_random.Random(13)
    A.add(box(5.0, 0.08, 4.4), "#86764e", M(0, 0.0, 0), rough=0.90)  # noqa: F821
    A.add(box(4.6, 0.02, 0.35), "#5e8e40", M(0, 0.045, -0.2), rough=0.78)  # noqa: F821
    specs = {"mango": (1.55, 0.85, ["#2f6a32", "#3a7a38", "#2a5e2e"]), "longan": (1.15, 0.70, ["#4a8a3c", "#5a9a44", "#3f7a3a"]),
             "citrus": (0.85, 0.58, ["#4f9a3c", "#5aa845", "#3f8a38"])}
    pos = [(-1.7, -1.3), (0, -1.3), (1.7, -1.3), (-0.85, 0.9), (0.85, 0.9), (2.1, 1.05)]
    for i, (x, z) in enumerate(pos):
        th, cr, cols = specs[kinds[i % len(kinds)]]
        jx = x + rnd.uniform(-0.1, 0.1)
        F_broadleaf(A, rnd, ([(jx, 0.04, z), (jx + 0.04, th * 0.6, z), (jx, th, z)], [0.11, 0.085, 0.06]),
                    (jx, th * 0.95, z), (jx, th + cr * 0.62, z, cr, cr * 0.78, cr), 4, 24, cr * 0.92,
                    "broad_glossy", cols, "#6b4f35", inner=0.35, out=0.6, limb_r=0.055, cards=2, vol=True)
        for _ in range(9):
            a = rnd.uniform(0, 6.283)
            A.add(sphere(0.085, 5, 4), fruit, M(jx + F_sin(a) * cr * 0.82, th + cr * 0.4 + rnd.uniform(-0.1, 0.45), z + F_cos(a) * cr * 0.82), rough=0.30)  # noqa: F821


@replace("crop_fruit_orchard", "regional", note="vườn cây ăn trái (orange): 6 branched fruit trees (mango, longan, citrus) with orange fruit, 5 x 4.4 m")
def crop_fruit_orchard(A):
    F_orchard_patch(A, "#e8902a", ("citrus", "mango", "longan"))


@replace("crop_fruit_orchard_red", "regional", note="vườn cây ăn trái (red): 6 branched fruit trees (longan, mango, citrus) with red fruit, 5 x 4.4 m")
def crop_fruit_orchard_red(A):
    F_orchard_patch(A, "#c4302b", ("longan", "citrus", "mango"))


@replace("crop_fruit_orchard_yellow", "regional", note="vườn cây ăn trái (yellow): 6 branched fruit trees (mango, citrus, longan) with yellow fruit, 5 x 4.4 m")
def crop_fruit_orchard_yellow(A):
    F_orchard_patch(A, "#d9d24a", ("mango", "longan", "citrus"))


@replace("crop_dragonfruit", "regional", note="thanh long: 4 concrete posts 1.8 m with timber cap frames, ribbed cactus stems & pink fruit")
def crop_dragonfruit(A):
    A.add(box(4.0, 0.08, 4.0), "#8a7a52", M(0, 0.0, 0), rough=0.90)  # noqa: F821
    for x, z in ((-1.1, -1.1), (1.1, -1.1), (-1.1, 1.1), (1.1, 1.1)):
        A.add(box(0.20, 1.8, 0.20), "concrete", M(x, 0.9, z))  # noqa: F821
        A.add(box(0.55, 0.06, 0.55), "wood_weathered", M(x, 1.82, z))  # noqa: F821
        for k in range(10):
            a = k * 0.628
            A.add(capsule(0.052, 0.58, 5, 2), "#4f9a4a", M(x + 0.34 * F_cos(a), 1.82 + 0.2 * (k % 2) - 0.16 * (k > 5), z + 0.34 * F_sin(a), 0, 0, 0.55 + 0.12 * k), rough=0.38)  # noqa: F821
        F_clump(A, F_random.Random(19), (x, 1.95, z), 0.72, "broad_glossy", "#458e3f", (x, 1.7, z), out=0.75, n=2, rough=0.38)
        for k in range(4):
            a = k * 1.57 + 0.4
            A.add(sphere(0.09, 6, 4), "#e0306a", M(x + 0.44 * F_cos(a), 1.62, z + 0.44 * F_sin(a), 0, 0, 0, 1, 1.35, 1), rough=0.34)  # noqa: F821


@replace("crop_vegetables", "regional", note="rau: three raised soil beds ~4.2 x 1 m with rows of leafy greens (3 shades)")
def crop_vegetables(A):
    rnd = F_random.Random(14)
    for i, c in enumerate(["#4f9a3c", "#7ab648", "#3f8a3a"]):
        z = -1.4 + i * 1.4
        A.add(box(4.2, 0.18, 1.0), "#6b5038", M(0, 0.09, z), rough=0.80)  # noqa: F821
        for k in range(8):
            F_clump(A, rnd, (-1.75 + 0.5 * k, 0.26, z), 0.44, "weed", c, (-1.75 + 0.5 * k, 0.15, z), out=0.65, n=3, rough=0.46)


@replace("crop_fields_gold", "regional", note="lúa chín: four stepped terraces of ripe golden rice, ~6 x 5 m, with golden grain panicle cards")
def crop_fields_gold(A):
    rnd = F_random.Random(15)
    cols = ["#d9b43a", "#c9a232", "#e0c24a"]
    for i in range(4):
        w = 6.0 - i * 0.9
        z = -1.8 + i * 1.3
        y0 = i * 0.55
        A.add(box(w, 0.3, 1.6), "#8a7a4a", M(0, y0 + 0.15, z), rough=0.88)  # noqa: F821
        A.add(box(w - 0.3, 0.08, 1.3), "#6d5f3a", M(0, y0 + 0.34, z), rough=0.78)  # noqa: F821
        nh = int(w / 0.42) - 1
        for k in range(nh):
            hx = -w / 2 + 0.45 + 0.42 * k
            for rz in (-0.28, 0.28):
                a = rnd.uniform(0, 3.14)
                for q in range(2):
                    s = (F_sin(a + q * 1.57) * 0.22, 0, F_cos(a + q * 1.57) * 0.22)
                    F_card(A, (hx, y0 + 0.38, z + rz), (rnd.uniform(-0.05, 0.05), 0.72, rnd.uniform(-0.05, 0.05)),
                           s, "rice_ripe", cols[(i + k) % 3], (0, 1, 0), fl=(0.05, 1.0))


# ======================================================== rice paddies & cover ============================================
# Rice paddy patches (vnkit_n.py overrides): 4.4 m field tile + dyke, 8 x 8 crossed leaf-card rice hills
# so rice paddies sway and render with crisp culm/panicle cards instead of primitive cones.
F_PADDY_STAGES = {
    "flooded": ("#4c706a", 0.16, 0.11, "rice", ["#86c45e", "#7cbb55", "#92cc66"]),
    "young": ("#4b6a52", 0.34, 0.18, "rice", ["#6fb048", "#78b84e", "#66a842"]),
    "green": ("#3a5230", 0.78, 0.28, "rice", ["#4f9a3c", "#4a9238", "#58a242"]),
    "ripe": ("#5c5234", 0.88, 0.32, "rice_ripe", ["#d9b43a", "#d0a832", "#e0bc48"]),
    "stubble": ("#766848", 0.16, 0.16, "stubble", ["#c9b27a", "#bca46a", "#d4bc86"]),
}


# The foot of a rice hill cut level with the sickle: the dense lower part of the atlas's hill (tools/foliage_tex.py), so the
# straw stays wide enough to be seen (the "stubble" cell's single hairs vanish a few steps away).
F_CUT = (0.44, 0.72, 0.56, 1.0)
F_STRAW = ["#d8bd7c", "#c9ab66", "#e2cb90", "#bfa25e"]


def F_cut_hill(A, rnd, x, y, z, h=0.17, w=0.09):
    a, col = rnd.uniform(0, 3.1416), rnd.choice(F_STRAW)
    lean = (rnd.uniform(-0.03, 0.03), 0, rnd.uniform(-0.03, 0.03))
    for k in range(3):
        b = a + k * 1.0472
        s, off = (F_sin(b) * w / 2, 0, F_cos(b) * w / 2), rnd.uniform(-0.02, 0.02)
        F_card(A, (x + F_cos(b) * off, y, z - F_sin(b) * off), F_v((0, h * rnd.uniform(0.7, 1.15), 0), lean), s, "rice", col, F_UP, fl=(0.03, 0.12), st=F_CUT)


def F_straw(A, rnd, n, half, y):
    """Cut straw left lying in loose handfuls."""
    for _ in range(n):
        a, L = rnd.uniform(0, 6.283), rnd.uniform(0.28, 0.5)
        x, z = rnd.uniform(-half, half), rnd.uniform(-half, half)
        d, sd = (F_sin(a) * L, rnd.uniform(0.0, 0.03), F_cos(a) * L), (F_cos(a) * 0.07, 0, -F_sin(a) * 0.07)
        F_card(A, (x, y + rnd.uniform(0.012, 0.03), z), d, sd, "rice", rnd.choice(F_STRAW), F_UP, fl=(0.03, 0.05), st=(0.2, 0.25, 0.8, 1.0))


def F_stubble_field(A, rnd):
    """After the harvest: a dry field inside low earth dykes, cut hills in rows 0.24 m apart, straw lying between them."""
    A.add(box(4.36, 0.2, 4.36), "#8a7650", M(0, 0.0, 0), rough=0.92)  # noqa: F821
    pts = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for i in range(4):  # the dyke: a low rounded bank, its corners closed by a mound
        (x0, z0), (x1, z1) = pts[i], pts[(i + 1) % 4]
        A.add(sweep([(x0 * 2.06, 0.06, z0 * 2.06), ((x0 + x1) * 1.03, 0.075, (z0 + z1) * 1.03), (x1 * 2.06, 0.06, z1 * 2.06)], 0.14, 8), "#7d7a48", rough=0.92)  # noqa: F821
        A.add(sphere(0.15, 8, 5), "#7d7a48", M(x0 * 2.06, 0.06, z0 * 2.06), rough=0.92)  # noqa: F821
    n = 16
    for i in range(n):
        for j in range(n):
            F_cut_hill(A, rnd, (i - (n - 1) / 2) * 0.24 + rnd.uniform(-0.025, 0.025), 0.1, (j - (n - 1) / 2) * 0.24 + rnd.uniform(-0.025, 0.025), 0.2, 0.11)
    F_straw(A, rnd, 70, 1.7, 0.1)


def F_paddy(A, stage):
    soil, h, w, cell, cols = F_PADDY_STAGES[stage]
    rnd = F_random.Random(sum(map(ord, stage)) + 17)
    if stage == "stubble":
        F_stubble_field(A, rnd)
        return
    A.add(box(4.4, 0.16, 4.4), "#8a7a4a", M(0, 0.0, 0), rough=0.90)  # noqa: F821
    A.add(box(3.9, 0.08, 3.9), soil, M(0, 0.12, 0), rough=0.14 if stage == "flooded" else 0.76)  # noqa: F821
    if stage == "flooded":
        A.add(cyl(0.7, 0.7, 0.01, 12), "#d6ecf2", M(0.5, 0.17, -0.4), rough=0.04)  # noqa: F821
    n = 8
    for i in range(n):
        for j in range(n):
            x, z = -1.6 + 3.2 * i / (n - 1) + rnd.uniform(-0.03, 0.03), -1.6 + 3.2 * j / (n - 1) + rnd.uniform(-0.03, 0.03)
            hh = h * rnd.uniform(0.85, 1.12)
            a = rnd.uniform(0, 3.1416)
            lean = (rnd.uniform(-0.08, 0.08) * hh, 0, rnd.uniform(-0.08, 0.08) * hh)
            col = rnd.choice(cols)
            for k in range(2):
                s = (sin(a + k * 1.5708) * w / 2, 0, cos(a + k * 1.5708) * w / 2)  # noqa: F821
                F_card(A, (x, 0.16, z), F_v((0, hh, 0), lean), s, cell, col, F_n((lean[0], 1, lean[2])), fl=(0.05, 1.0))


for _F_ps in F_PADDY_STAGES:
    def _F_mkp(st):
        def fn(A):
            F_paddy(A, st)
        return fn
    replace(f"rice_paddy_patch_{_F_ps}", "nature", ao_r=0.3, note=f"ruộng lúa, stage {_F_ps}: a 4.4 m paddy tile with its dyke and "
            f"crossed leaf-card hills ({_F_ps})")(_F_mkp(_F_ps))


# ======================================================== cover (ground cover, lazy pack) ===============================
# Rice patches: 2 x 2 m, 10 x 10 transplanted hills 0.2 m apart at half-spacing offsets (±0.1 … ±0.9 m: patches tile
# edge to edge on a 2 m grid), rows along x, a small seeded jitter; each hill 2 crossed cards (LOD1 keeps 1).
F_RICE = {"flooded": (0.18, 0.12, "rice", ["#86c45e", "#7cbb55", "#92cc66"]),
        "young": (0.36, 0.2, "rice", ["#6fb048", "#78b84e", "#66a842"]),
        "green": (0.85, 0.34, "rice", ["#4f9a3c", "#4a9238", "#58a242"]),
        "ripe": (0.95, 0.4, "rice_ripe", ["#d9b43a", "#d0a832", "#e0bc48"]),
        "stubble": (0.15, 0.16, "stubble", ["#c9b27a", "#bca46a", "#d4bc86"])}


def F_rice(A, stage):
    h, w, cell, cols = F_RICE[stage]
    rnd = F_random.Random(sum(map(ord, stage)))
    if stage == "stubble":
        for i in range(100):
            F_cut_hill(A, rnd, -0.9 + 0.2 * (i // 10) + rnd.uniform(-0.02, 0.02), 0, -0.9 + 0.2 * (i % 10) + rnd.uniform(-0.02, 0.02))
        F_straw(A, rnd, 16, 0.75, 0.0)
        return
    for i in range(10):
        for j in range(10):
            x, z = -0.9 + 0.2 * i + rnd.uniform(-0.02, 0.02), -0.9 + 0.2 * j + rnd.uniform(-0.02, 0.02)
            hh = h * rnd.uniform(0.85, 1.1)
            a = rnd.uniform(0, 3.1416)
            lean = (rnd.uniform(-0.06, 0.06) * hh, 0, rnd.uniform(-0.06, 0.06) * hh)
            col = rnd.choice(cols)
            for k in range(2):
                s = (sin(a + k * 1.5708) * w / 2, 0, cos(a + k * 1.5708) * w / 2)  # noqa: F821
                F_card(A, (x, 0, z), F_v((0, hh, 0), lean), s, cell, col, F_n((lean[0], 1, lean[2])), fl=(0.05, 1.0))


for F_st in F_RICE:
    def F_mk(st):
        def fn(A):
            F_rice(A, st)
        return fn
    asset(f"cover_rice_{F_st}", "cover", ao_r=0.3, note=f"lúa ({F_st}): a 2 x 2 m patch of 10 x 10 transplanted hills 0.2 m apart, "  # noqa: F821
          f"~{F_RICE[F_st][0]:.2f} m tall; rows along x, tiles edge to edge")(F_mk(F_st))


def F_star(A, rnd, n, h, w, cell, cols, r=0.06, lean=0.15):
    for k in range(n):
        a = 3.1416 * k / n + rnd.uniform(-0.2, 0.2)
        b = (sin(a + 1.5708) * r * rnd.uniform(-1, 1), 0, cos(a + 1.5708) * r * rnd.uniform(-1, 1))  # noqa: F821
        up = (rnd.uniform(-lean, lean) * h, h * rnd.uniform(0.85, 1.1), rnd.uniform(-lean, lean) * h)
        F_card(A, b, up, (sin(a) * w / 2, 0, cos(a) * w / 2), cell, rnd.choice(cols), F_n((up[0], 1, up[2])), fl=(0.05, 1.0))  # noqa: F821


@asset("cover_grass_tuft", "cover", ao_r=0.2, note="cỏ: a tuft of fine grass blades ~0.35 m tall, ~0.5 m across")  # noqa: F821
def cover_grass_tuft(A):
    F_star(A, F_random.Random(61), 6, 0.35, 0.5, "grass", ["#6a9a40", "#78a648", "#5f8f3a"])


@asset("cover_weed_clump", "cover", ao_r=0.2, note="cỏ dại lá rộng: a low F_broadleaf weed F_clump ~0.3 m tall, ~0.5 m across")  # noqa: F821
def cover_weed_clump(A):
    rnd = F_random.Random(62)
    F_star(A, rnd, 4, 0.3, 0.42, "broad_small", ["#5a9040", "#4f8638", "#66a048"], 0.05, 0.3)
    F_star(A, rnd, 4, 0.13, 0.52, "weed", ["#5f9a44", "#6aa64c"], 0.08, 0.1)


@asset("cover_reed_clump", "cover", ao_r=0.3, note="lau sậy / cói: a reed and sedge F_clump at a wet edge ~1.3 m tall with plumes, "  # noqa: F821
       "~0.8 m across")
def cover_reed_clump(A):
    rnd = F_random.Random(63)
    F_star(A, rnd, 5, 1.3, 0.8, "reed", ["#7a9a50", "#6f9048", "#84a258"], 0.1, 0.12)
    F_star(A, rnd, 4, 0.7, 0.7, "grass", ["#6a9040", "#5f8838"], 0.12, 0.2)
