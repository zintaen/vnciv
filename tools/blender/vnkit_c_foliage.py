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


def F_card(A, base, up, side, cell, col, nrm=None, tint=0, fl=(0.15, 1.0), rough=None):
    """One leaf F_card: its base edge centred on base (width 2|side|), reaching base + up; the cell's bottom (t 1) at the
    base, its top at the tip. nrm: the shading normal (default up)."""
    V = [F_v(base, side, -1), F_v(base, side), F_v(F_v(base, up), side), F_v(F_v(base, up), side, -1)]
    UV = [F_uv(cell, 0, 1), F_uv(cell, 1, 1), F_uv(cell, 1, 0), F_uv(cell, 0, 0)]
    n = nrm or F_UP
    r = F_CELL_ROUGH.get(cell, 0.50) if rough is None else rough
    A.add((V, [(0, 1, 2, 3)]), col, tint=tint, uv=UV, flutter=[fl[0], fl[0], fl[1], fl[1]], nrm=[n] * 4, rough=r)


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
    c_out = col
    h_rel = max(-1.0, min(1.0, (p[1] - centre[1]) * 0.35))
    if not tint and isinstance(col, str) and col.startswith("#") and len(col) == 7:
        gain = 1.0 + 0.10 * h_rel
        warm = 0.03 * h_rel
        r, g, b = (int(col[i:i + 2], 16) / 255.0 for i in (1, 3, 5))
        rr = max(0, min(255, round(255 * r * (gain + warm))))
        gg = max(0, min(255, round(255 * g * (gain + warm * 0.4))))
        bb = max(0, min(255, round(255 * b * (gain - warm))))
        c_out = f"#{rr:02x}{gg:02x}{bb:02x}"
    r_base = (0.42 if (tint == 1 and cell in ("feathery", "broad_small")) else F_CELL_ROUGH.get(cell, 0.50)) if rough is None else rough
    r_val = max(0.28, min(0.88, r_base - 0.03 * h_rel))
    for k in range(n):
        s = s1 if k == 0 else F_n(F_x(d, s1)) if k == 1 else F_n(F_v(s1, F_x(d, s1)))
        F_card(A, F_v(p, d, -size * 0.5 * aspect), F_s(d, size * aspect), F_s(s, size * 0.5), cell, c_out, nrm, tint, rough=r_val)


def F_soil(A, x, z, r=0.45):
    """A small dark soil patch at a trunk's foot (no slab: the ground shader paints the field or the forest floor)."""
    A.add(lathe([(r, 0.0), (r * 0.6, 0.03), (0, 0.04)], 7), "#3a3026", M(x, 0, z), rough=0.86)  # noqa: F821


def F_add_bark(A, part, col, bark="smooth", m=None, tint=0, flat=False, rough=None):
    """Add a trunk/limb/culm part with its bark PBR tag encoded in CELLS['white'] TEXCOORD_0."""
    uv = [F_BARK_UV[bark]] * len(part[0]) if bark in F_BARK_UV else None
    r = F_BARK_ROUGH.get(bark, 0.78) if rough is None else rough
    A.add(part, col, m=m, tint=tint, flat=flat, uv=uv, rough=r)


def F_limb(A, pts, r0, r1, col=F_BARK, seg=5, bark="smooth"):
    n = len(pts)
    F_add_bark(A, sweep(pts, [r0 + (r1 - r0) * i / (n - 1) for i in range(n)], seg), col, bark=bark)  # noqa: F821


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
              limb_r=0.14, cards=2, vol=False, bark_kind="smooth"):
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
        F_clump(A, rnd, F_shell(rnd, crown, 0.2 if vol else inner, 0.85 if vol else 0.6), size * rnd.uniform(0.8, 1.2), cell,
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
@replace("palm_coconut", "trees", note="dừa (Cocos nucifera): curved ringed trunk ~0.3 m across, 24 pinnate fronds 4-5 m long, "
         "two dead brown ones hanging, nut bunches under the crown; ~10 m (a village palm; tall types reach 20-30 m)")
def palm_coconut(A):
    rnd = F_random.Random(11)
    pts = [(1.2 * (k / 9) ** 1.7, 9.2 * k / 9, 0.2 * (k / 9) ** 2) for k in range(10)]
    F_add_bark(A, sweep(pts, [0.24, 0.19, 0.17, 0.165, 0.16, 0.155, 0.15, 0.145, 0.14, 0.14], 9), "#8f7c66", bark="palm")  # noqa: F821
    F_add_bark(A, lathe([(0.34, 0), (0.24, 0.35), (0, 0.4)], 9), "#7d6a56", bark="palm")  # noqa: F821 (root bole)
    top = F_v(pts[-1], (0, 0.15, 0))
    A.add(blob(0.3, 7, 4), "#6f6a3a", M(*top, 0, 0, 0, 1, 1.3, 1), rough=0.72)  # noqa: F821
    for i in range(24):
        ring = i // 8
        a = 2.399 * i + rnd.uniform(-0.1, 0.1)
        L = rnd.uniform(4.1, 4.9) * (0.76 if ring == 0 else 1.02)
        up, droop = (0.85, 0.9) if ring == 0 else (0.45, 1.0) if ring == 1 else (0.2, 1.18)
        F_frond_v(A, top, a, L, droop, 0.78, rnd.choice(["#4c8a36", "#55933c", "#47802f", "#5d9a42"]), up)
    for a in (0.8, 3.6):  # dead fronds hanging along the trunk
        F_frond_v(A, F_v(top, (0, -0.2, 0)), a, 2.4, 1.6, 0.42, "#a08a5a", -0.4, fold=0.6)
    for i in range(11):
        a = i * 0.58
        A.add(sphere(0.135, 7, 5), "#7a8a3a" if i % 3 else "#9a7a3a",
              M(top[0] + sin(a) * 0.32, top[1] - 0.4 - 0.12 * (i % 3), top[2] + cos(a) * 0.32, 0, 0, 0, 1, 1.15, 1), rough=0.45)  # noqa: F821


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


@replace("palm_areca", "trees2", note="cau (Areca catechu): very slender straight ringed grey trunk (~0.12 m across), smooth green "
         "crownshaft ~1 m, 9 arching fronds 1.6-2 m, an orange nut bunch below the shaft; ~12 m")
def palm_areca(A):
    rnd = F_random.Random(12)
    pts = [(0.3 * (k / 6) ** 2, 10.4 * k / 6, 0) for k in range(7)]
    F_add_bark(A, sweep(pts, [0.085, 0.07, 0.065, 0.062, 0.06, 0.058, 0.058], 7), "#a8a596", bark="palm")  # noqa: F821
    x = pts[-1][0]
    F_add_bark(A, lathe([(0.065, 10.35), (0.1, 10.7), (0.095, 11.3), (0.06, 11.55), (0, 11.7)], 7), "#7aa04a", bark="smooth", m=M(x, 0, 0))  # noqa: F821
    top = (x, 11.5, 0)
    for i in range(9):
        a = 2.399 * i
        F_frond_v(A, top, a, rnd.uniform(1.6, 2.0), 1.1 if i > 2 else 0.3, 0.32, rnd.choice(["#4a8a3a", "#56913f", "#3f7a32"]), 0.9 if i > 2 else 1.4, 5)
    for i in range(7):
        a = i * 0.9
        A.add(sphere(0.05, 5, 3), "#d08a2a", M(x + sin(a) * 0.14, 10.15 - 0.05 * (i % 3), cos(a) * 0.14), rough=0.38)  # noqa: F821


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
    A.add(lathe([(1.0, 0), (0.7, 0.25), (0, 0.3)], 8), "#6f5f42", rough=0.86)  # noqa: F821 (the F_clump's root mound)
    for i in range(14):
        a, r0 = rnd.uniform(0, 6.28), rnd.uniform(0.05, 0.6)
        F_culm(A, rnd, (sin(a) * r0, 0.1, cos(a) * r0), a, rnd.uniform(8.5, 11.5), rnd.uniform(0.18, 0.4))  # noqa: F821


@replace("bamboo_grove", "trees2", note="lũy tre làng: a 14 m village bamboo hedge (tre gai), 5 clumps of "
         "arching culms ~8-10 m with leaf sprays")
def bamboo_grove(A):
    rnd = F_random.Random(45)
    for c in range(5):
        cx = -5.6 + c * 2.8
        F_soil(A, cx, 0, 0.8)
        for i in range(7):
            a = rnd.uniform(0, 6.28)
            a = a if abs(cos(a)) > 0.3 else a + 1.0  # noqa: F821 (arching out of the hedge's line)
            F_culm(A, rnd, (cx + rnd.uniform(-0.4, 0.4), 0.0, rnd.uniform(-0.3, 0.3)), a, rnd.uniform(7.5, 10), rnd.uniform(0.3, 0.5), 3)


# ======================================================== F_broadleaf trees ===============================================
@replace("tree_bang", "trees", note="cây bàng (Terminalia catappa): buttressed trunk, whorled pagoda boughs with multi-order "
         "curved limbs and upturned twigs carrying layered large leaves; ~10 m street tree (the species reaches 10-25 m)")
def tree_bang(A):
    rnd = F_random.Random(1)
    bark = "#5f4a36"
    F_add_bark(A, sweep([(0, 0, 0), (0.06, 2.1, -0.02), (-0.02, 4.3, 0.06), (0.02, 6.8, 0.02), (0, 8.95, 0)],
                        [0.31, 0.24, 0.20, 0.13, 0.04], 8), bark, bark="smooth")  # noqa: F821
    F_add_bark(A, lathe([(0.44, 0), (0.31, 0.28), (0, 0.34)], 8), bark, bark="smooth")  # noqa: F821
    for k in range(5):  # subtle root flares seated cleanly at ground level
        a = 6.283 * k / 5 + 0.35
        F_limb(A, [(0.22 * F_sin(a), 0.42, 0.22 * F_cos(a)), (0.40 * F_sin(a), 0.02, 0.40 * F_cos(a))],
               0.085, 0.022, col=bark, seg=4, bark="smooth")
    leaf_cols = ["#5f9a45", "#6aa64c", "#558f3e", "#68a24a"]
    tiers = [(3.6, 3.45, 5, 2, True), (5.05, 2.90, 5, 2, True), (6.45, 2.30, 5, 2, True),
             (7.75, 1.60, 4, 1, True), (8.9, 0.90, 3, 1, False)]
    for t_idx, (y, R, count, forks, sub_tip) in enumerate(tiers):
        # Golden-angle stagger across tiers prevents aligned 5-arm starfish spokes
        tier_off = t_idx * 2.39996
        for i in range(count):
            a = 6.283 * i / count + tier_off + rnd.uniform(-0.16, 0.16)
            p0 = (0.02 * F_sin(a), y - 0.28, 0.02 * F_cos(a))
            p1 = (F_sin(a) * R, y + 0.22 + rnd.uniform(-0.08, 0.12), F_cos(a) * R)
            r0 = 0.11 * R / 4.0 + 0.032
            tips = F_branch_node(
                A, rnd, p0, p1, r0, 0.024, col=bark,
                order=1, max_order=3,
                arch=-R * 0.05, lift=0.22 + R * 0.03, bend=rnd.uniform(-0.18, 0.18),
                forks=forks, seg=4 if R > 1.5 else 3, tip_fork=True, sub_tip_fork=sub_tip,
            )
            centre = (0, y - 1.3, 0)
            for tip_p, _ in tips:
                F_clump(A, rnd, F_v(tip_p, (0, 0.08, 0)), rnd.uniform(1.45, 1.90), "broad_large",
                        rnd.choice(leaf_cols), centre, out=0.85, tilt=0.25, n=2)
            # Mid-bough interior foliage pad so the pagoda tier reads continuous from below & side
            if R > 2.2:
                mid_p = (p1[0] * 0.56 + rnd.uniform(-0.25, 0.25), y + 0.22, p1[2] * 0.56 + rnd.uniform(-0.25, 0.25))
                F_clump(A, rnd, mid_p, rnd.uniform(1.35, 1.75), "broad_large",
                        rnd.choice(leaf_cols), centre, out=0.85, tilt=0.25, n=2)


@replace("tree_dau", "trees", note="cây dầu rái (Dipterocarpus alatus): very tall straight pale bole, buttressed foot, small high "
         "crown of large leaves; ~25 m (Saigon street rows; emergents reach 30-50 m)")
def tree_dau(A):
    rnd = F_random.Random(3)
    F_broadleaf(A, rnd, ([(0, 0, 0), (0.1, 6, 0), (0.15, 13, 0.1), (0.1, 19.5, 0)], [0.55, 0.42, 0.34, 0.22]), (0.1, 19.0, 0),
              (0, 21.3, 0, 4.4, 2.6, 4.2), 6, 120, 1.9, "broad_large", ["#557f3a", "#628f44", "#4a7a36", "#6a9a4a"], "#9a9184", vol=True, bark_kind="fissured")
    for k in range(5):  # buttresses
        a = 6.283 * k / 5 + 0.3
        F_add_bark(A, sweep([(0.35 * sin(a), 1.6, 0.35 * cos(a)), (0.9 * sin(a), 0.45, 0.9 * cos(a)), (1.3 * sin(a), 0, 1.3 * cos(a))], [0.22, 0.12, 0.04], 5, 0.5), "#8a8174", bark="fissured")  # noqa: F821


@replace("tree_phuong", "trees2", note="phượng vĩ (Delonix regia): short trunk, spreading multi-order limbs, a flat umbrella crown of fine "
         "bipinnate leaves ~13 m across, ~9 m tall; paint A = crown (green most of the year, flame red May-Jul)")
def tree_phuong(A):
    rnd = F_random.Random(21)
    bark = "#7d6e5e"
    F_add_bark(A, lathe([(0.5, 0), (0.36, 0.5), (0.3, 2.6), (0.2, 3.0)], 8), bark, bark="smooth")  # noqa: F821
    c = (0, 6.0, 0)
    for i in range(6):
        a = 6.283 * i / 6 + 0.3 + rnd.uniform(-0.14, 0.14)
        p1 = (sin(a) * 5.2, 7.1 + rnd.uniform(-0.2, 0.2), cos(a) * 5.2)  # noqa: F821
        tips = F_branch_node(A, rnd, (0, 2.4, 0), p1, 0.23, 0.045, col=bark, order=1, max_order=3,
                             arch=-0.2, lift=0.45, bend=rnd.uniform(-0.25, 0.25), forks=2, seg=5, bark="smooth")
        for tp, _ in tips:
            F_clump(A, rnd, F_v(tp, (0, 0.25, 0)), rnd.uniform(1.85, 2.45), "feathery", "#ffffff", c, tint=1, out=0.75, tilt=0.28)
    for _ in range(155):
        r = 6.4 * rnd.random() ** 0.55
        a = rnd.uniform(0, 6.283)
        p = (sin(a) * r, 8.2 - 0.12 * r * r / 6.3 * 1.2 + rnd.uniform(-0.45, 0.45), cos(a) * r)  # noqa: F821
        F_clump(A, rnd, p, rnd.uniform(1.8, 2.4), "feathery", "#ffffff", c, tint=1, out=0.7, tilt=0.3)


def F_pine(A, rnd, x, z, h, y0=0.0, n=None, per=3):
    """Pinus kesiya: a reddish fissured bole, whorls of upturned branches with needle tufts; crown in the upper half."""
    F_add_bark(A, lathe([(h * 0.022, 0), (h * 0.016, h * 0.4), (h * 0.01, h * 0.8), (0, h)], 7), "#7a4a32", bark="fissured", m=M(x, y0, z))  # noqa: F821
    n = n or int(h * 2.4)
    c = (x, y0 + h * 0.72, z)
    for k in range(int(h / 2.2)):
        y = y0 + h * (0.45 + 0.5 * k / (h / 2.2))
        L = h * 0.16 * (1 - (y - y0) / h * 0.85) + 0.6
        for j in range(3):
            a = rnd.uniform(0, 6.283)
            tip = (x + sin(a) * L, y + L * 0.3, z + cos(a) * L)  # noqa: F821
            F_limb(A, [(x, y, z), tip], 0.07 * h / 20 + 0.02, 0.02, "#6a4030", 4, bark="fissured")
            for q in range(per):
                F_clump(A, rnd, F_v((x, y, z), F_v(tip, (x, y, z), -1), 0.45 + 0.9 * q / per), (rnd.uniform(1.2, 1.7) * h / 22 + 0.4) * (3 / per) ** 0.5, "pine",
                      rnd.choice(["#2f5536", "#365e3b", "#2a4d31", "#3d6640"]), c, out=0.55, tilt=0.4)
    F_clump(A, rnd, (x, y0 + h * 0.97, z), 1.5, "pine", "#365e3b", (x, y0, z), out=0.0)


@replace("tree_thong", "trees2", note="thông ba lá (Pinus kesiya, Đà Lạt): tall reddish fissured bole, whorls of upturned branches "
         "with tufts of needles in threes; ~25 m (the species reaches 30-45 m)")
def tree_thong(A):
    F_pine(A, F_random.Random(24), 0, 0, 25)


@replace("forest_pine", "trees2", note="đồi thông Đà Lạt: a ~15 m stand of 6 Pinus kesiya 14-22 m (the knoll is the terrain's)")
def forest_pine(A):
    rnd = F_random.Random(41)
    for x, z, h in ((0, 0, 22), (-3.5, 2, 18), (3.2, 2.8, 16), (-2.5, -3.5, 20), (3.6, -2.4, 17), (-5.2, -0.5, 14)):
        F_pine(A, rnd, x, z, h, 0.0, per=1)
        F_soil(A, x, z, 0.5)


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
            F_soil(A, x, z)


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


@replace("tree_sao", "trees", note="cây sao đen (Hopea odorata): tall straight dark trunk, a full rounded crown of medium glossy "
         "leaves; ~16 m street tree (the species reaches 30-45 m; Ashton 1982)")
def tree_sao(A):
    F_broadleaf(A, F_random.Random(2), ([(0, 0, 0), (0.1, 5, 0), (0, 10.5, 0.1)], [0.36, 0.26, 0.16]), (0, 10.2, 0.1),
              (0, 12.4, 0, 3.6, 3.4, 3.6), 6, 130, 1.7, "broad_glossy", ["#4f8a3c", "#5c9845", "#47803a", "#3f7434"], "#6e5a48", vol=True)


@replace("tree_sau", "trees2", note="sấu (Dracontomelon duperreanum, Hà Nội street tree): straight dark trunk, a dense dark-green "
         "oval crown of pinnate leaves; ~15 m (to 25 m, Flora of China 11)")
def tree_sau(A):
    F_broadleaf(A, F_random.Random(22), ([(0, 0, 0), (0.05, 4, 0), (0, 8.5, 0.05)], [0.42, 0.32, 0.2]), (0, 8.2, 0.05),
              (0, 11.0, 0, 4.2, 3.7, 4.2), 6, 150, 1.8, "broad_glossy", ["#355f2f", "#3d6e34", "#2f5a2c", "#46783a"], "#6a5a4a")


@replace("tree_me", "trees2", note="me (Tamarindus indica): short crooked trunk, a broad dense dome of fine feathery light-green "
         "foliage; ~13 m (12-18 m, Orwa et al. 2009)")
def tree_me(A):
    F_broadleaf(A, F_random.Random(23), ([(0, 0, 0), (0.2, 1.6, 0.1), (0, 3.2, 0)], [0.6, 0.48, 0.4]), (0, 3.0, 0),
              (0, 8.6, 0, 6.2, 3.6, 6.2), 5, 190, 2.0, "feathery", ["#6a9444", "#5f8a3e", "#78a04e", "#668f40"], "#5e4e40", limb_r=0.22)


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
        F_clump(A, rnd, p, rnd.uniform(1.4, 1.9), "broad_small", rnd.choice(cols), c, out=0.75, n=2, aspect=1.3, tilt=0.45)


@replace("tree_bach_dan", "trees2", note="bạch đàn (Eucalyptus camaldulensis): tall pale peeling trunk, multi-order limbs, "
         "sparse open grey-green drooping crown, ~22 m")
def tree_bach_dan(A):
    F_eucalyptus(A, F_random.Random(26), 0.0, 0.0, 22.0)


@replace("tree_gao", "trees2", note="gạo (Bombax ceiba, hoa gạo): tall buttressed grey trunk, whorls of horizontal branches, "
         "flower/leaf clusters along twigs, ~20 m; paint A = clusters (red Feb-Apr, green rest of year)")
def tree_gao(A):
    rnd = F_random.Random(27)
    bark, limb_c = "#8a8478", "#6a5e52"
    F_add_bark(A, sweep([(0, 0, 0), (0.05, 5.0, 0), (-0.04, 11.0, 0.05), (0.02, 16.5, 0), (0, 19.3, 0)],
                        [0.72, 0.50, 0.38, 0.22, 0.05], 8), bark, bark="fissured")  # noqa: F821
    _F_buttresses(A, 0, 0, 5, 0.65, 1.85, 2.8, bark, phase=0.4)
    for t_idx, (y, L, cnt) in enumerate(((8.0, 4.8, 4), (11.2, 4.0, 4), (14.2, 3.1, 3), (17.0, 2.1, 3))):
        tier_off = t_idx * 2.39996
        for j in range(cnt):
            a = 6.283 * j / cnt + tier_off + rnd.uniform(-0.18, 0.18)
            p0 = (0.0, y, 0.0)
            p1 = (F_sin(a) * L, y + 0.65 + rnd.uniform(-0.15, 0.2), F_cos(a) * L)
            tips = F_branch_node(A, rnd, p0, p1, 0.16 * (L / 4.8) + 0.04, 0.025, col=limb_c, order=1, max_order=3,
                                 arch=-L * 0.05, lift=0.32, bend=rnd.uniform(-0.18, 0.18), forks=2, seg=4)
            c = (0.0, y - 0.8, 0.0)
            for tp, _ in tips:
                F_clump(A, rnd, F_v(tp, (0, 0.15, 0)), rnd.uniform(1.3, 1.75), "feathery", "#ffffff", c, tint=1, out=0.65, n=2, tilt=0.35)
            mid_p = (p1[0] * 0.55, y + 0.45, p1[2] * 0.55)
            F_clump(A, rnd, mid_p, rnd.uniform(1.2, 1.6), "feathery", "#ffffff", c, tint=1, out=0.55, n=2, tilt=0.35)


@replace("tree_su", "trees2", note="sứ / đại (Plumeria rubra): thick forked grey candelabra branches, glossy leaf rosettes at the "
         "tips with blossom clusters, ~5 m; paint A = flowers (white default; pink, red)")
def tree_su(A):
    rnd = F_random.Random(271)
    bark = "#8f8a7a"
    F_add_bark(A, sweep([(0, 0, 0), (0.05, 0.7, 0.03), (-0.02, 1.55, 0.02)], [0.24, 0.20, 0.17], 7), bark, bark="smooth")  # noqa: F821
    c = (0.0, 2.4, 0.0)
    for i in range(5):
        a = 6.283 * i / 5 + rnd.uniform(-0.32, 0.32)
        R = rnd.uniform(1.5, 2.15)
        p1 = (F_sin(a) * R, rnd.uniform(3.5, 4.2), F_cos(a) * R)
        tips = F_branch_node(A, rnd, (-0.02, 1.45, 0.02), p1, 0.14, 0.055, col=bark, order=1, max_order=3,
                             arch=-0.12, lift=0.38, bend=rnd.uniform(-0.18, 0.18), forks=2, seg=5, tip_fork=True, sub_tip_fork=False)
        for tp, _ in tips:
            F_clump(A, rnd, F_v(tp, (0, 0.08, 0)), rnd.uniform(0.95, 1.25), "broad_glossy",
                    rnd.choice(["#4f8a3c", "#467c35", "#5a9644"]), c, out=0.8, n=2, tilt=0.35)
            F_clump(A, rnd, F_v(tp, (0, 0.32, 0)), rnd.uniform(0.55, 0.72), "broad_small",
                    "#ffffff", c, tint=1, out=0.25, n=2, tilt=0.25)


@replace("tree_bang_lang", "trees2", note="bằng lăng (Lagerstroemia speciosa): mottled trunk, rounded green crown with upright "
         "flower panicles, ~11 m; paint A = panicles (purple May-Jul, green otherwise)")
def tree_bang_lang(A):
    rnd = F_random.Random(28)
    F_broadleaf(A, rnd, ([(0, 0, 0), (0.06, 2.0, -0.02), (0, 4.4, 0.04)], [0.34, 0.26, 0.20]), (0, 4.1, 0.04),
                (0, 7.6, 0, 3.6, 2.6, 3.6), 5, 115, 1.55, "broad_glossy",
                ["#4f8a3c", "#5c9845", "#47803a", "#558f3e"], "#a08a74", limb_r=0.14, vol=True)
    c = (0.0, 6.2, 0.0)
    for _ in range(36):
        p = F_shell(rnd, (0, 7.8, 0, 3.5, 2.5, 3.5), 0.78, 0.35)
        F_clump(A, rnd, F_v(p, (0, 0.35, 0)), rnd.uniform(0.85, 1.15), "feathery", "#ffffff", c,
                tint=1, out=0.18, n=2, aspect=1.45, tilt=0.2)


@replace("tree_ban", "trees2", note="hoa ban (Bauhinia variegata, Tây Bắc): low spreading tree, sparse leaves, crown covered "
         "in blossom, ~8 m; paint A = blossom (white default Feb-Mar, pink-purple variety)")
def tree_ban(A):
    rnd = F_random.Random(29)
    F_broadleaf(A, rnd, ([(0, 0, 0), (0.12, 1.1, 0.05), (0, 2.4, 0)], [0.26, 0.20, 0.16]), (0, 2.2, 0),
                (0, 5.4, 0, 3.1, 1.6, 3.1), 5, 58, 1.35, "broad_glossy",
                ["#6a9a4a", "#76a454", "#5c8c40"], "#7a6a5a", limb_r=0.12, vol=True)
    c = (0.0, 4.4, 0.0)
    for _ in range(85):
        p = F_shell(rnd, (0, 5.6, 0, 3.3, 1.75, 3.3), 0.55, 0.55)
        F_clump(A, rnd, p, rnd.uniform(1.05, 1.45), "broad_small", "#ffffff", c, tint=1, out=0.55, n=2, tilt=0.35)


def F_tram(A, rnd, x=0.0, z=0.0, h=13.0, cheap=False):
    """Melaleuca cajuputi: slender pale papery trunk, narrow ascending twigs, columnar grey-green crown."""
    pts = [(x, 0.0, z), (x + rnd.uniform(-0.15, 0.2), h * 0.42, z + rnd.uniform(-0.1, 0.1)),
           (x + rnd.uniform(-0.1, 0.15), h * 0.78, z + rnd.uniform(-0.1, 0.15)), (x, h * 0.96, z)]
    F_add_bark(A, sweep(pts, [0.16, 0.12, 0.08, 0.035], 6 if not cheap else 5), "#d8ccb4", bark="fissured")  # noqa: F821
    cols = ["#6e8a5e", "#5e7b52", "#7a956a"]
    c = (x, h * 0.72, z)
    n_b = 4 if cheap else 6
    for i in range(n_b):
        f = 0.48 + 0.42 * i / max(1, n_b - 1)
        by = h * f
        a = 2.399 * i + rnd.uniform(-0.3, 0.3)
        end = (x + F_sin(a) * rnd.uniform(0.75, 1.25), min(h * 0.98, by + rnd.uniform(1.2, 2.0)), z + F_cos(a) * rnd.uniform(0.75, 1.25))
        tips = F_branch_node(A, rnd, (x, by, z), end, 0.045, 0.015, col="#d8ccb4", order=1, max_order=2,
                             arch=0.08, lift=0.25, forks=1 if cheap else 2, seg=3, tip_fork=not cheap, sub_tip_fork=False)
        for tp, _ in tips:
            F_clump(A, rnd, tp, rnd.uniform(1.0, 1.45), "broad_small", rnd.choice(cols), c, out=0.45, n=2, aspect=1.25)
    for _ in range(10 if cheap else 28):
        p = F_shell(rnd, (x, h * 0.74, z, 1.35, h * 0.22, 1.35), 0.35, 0.75)
        F_clump(A, rnd, p, rnd.uniform(1.0, 1.45), "broad_small", rnd.choice(cols), c, out=0.45, n=2, aspect=1.2)


@replace("tree_tram", "trees2", note="tràm (Melaleuca cajuputi, U Minh): slender pale papery trunk, narrow columnar grey-green crown, ~13 m")
def tree_tram(A):
    F_tram(A, F_random.Random(30), 0.0, 0.0, 13.0)


def F_dipterocarp(A, rnd, x=0.0, z=0.0, h=14.0, cheap=False):
    """Dry-forest dipterocarp (rừng khộp): crooked dark fire-scorched trunk, multi-order limbs, large tinted leaves."""
    p = [(x, 0.0, z), (x + 0.28, h * 0.34, z - 0.1), (x - 0.18, h * 0.62, z + 0.18)]
    F_add_bark(A, sweep(p, [h * 0.028, h * 0.02, h * 0.013], 6 if not cheap else 5), "#4e4036", bark="fissured")  # noqa: F821
    fork = p[-1]
    c = (x, h * 0.78, z)
    n_b = 4 if cheap else 6
    for i in range(n_b):
        a = 6.283 * i / n_b + rnd.uniform(-0.35, 0.35)
        r = rnd.uniform(0.22, 0.36) * h
        end = (x + F_sin(a) * r, h * rnd.uniform(0.76, 0.94), z + F_cos(a) * r)
        tips = F_branch_node(A, rnd, fork, end, h * 0.011, 0.018, col="#4e4036", order=1, max_order=2 if cheap else 3,
                             arch=0.18, lift=0.15, bend=rnd.uniform(-0.2, 0.2), forks=1 if cheap else 2,
                             seg=4 if not cheap else 3, tip_fork=True, sub_tip_fork=not cheap, bark="fissured")
        for tp, _ in tips:
            F_clump(A, rnd, tp, rnd.uniform(1.65, 2.2) * (h / 14.0), "broad_large", "#ffffff", c, tint=1, out=0.65, n=2, tilt=0.4)
    for _ in range(8 if cheap else 24):
        pt = F_shell(rnd, (x, h * 0.80, z, h * 0.32, h * 0.16, h * 0.32), 0.5, 0.7)
        F_clump(A, rnd, pt, rnd.uniform(1.5, 2.1) * (h / 14.0), "broad_large", "#ffffff", c, tint=1, out=0.65, n=2, tilt=0.4)


@replace("tree_dipterocarp", "trees2", note="cây dầu/ cẩm liên rừng khộp (Đắk Lắk dry dipterocarp): crooked dark trunk, sparse "
         "clusters of big leaves, ~14 m; paint A = leaves (green May-Nov, rust-brown in the dry season)")
def tree_dipterocarp(A):
    F_dipterocarp(A, F_random.Random(31), 0.0, 0.0, 14.0)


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
    F_soil(A, 1, -1, 0.9)
    # 6 surrounding canopy trees
    canopy_cols = ["#4f8a3c", "#5c9845", "#47803a", "#558f3e", "#355f2f", "#3d6e34"]
    for i in range(6):
        a = 6.283 * i / 6
        x, z = F_sin(a) * 4.4, F_cos(a) * 4.4
        h = rnd.uniform(15.5, 21.0)
        F_broadleaf(A, rnd, ([(x, 0, z), (x + 0.08, h * 0.45, z), (x, h * 0.72, z)], [0.30, 0.22, 0.14]),
                    (x, h * 0.70, z), (x, h * 0.84, z, 3.6, h * 0.16, 3.6), 4, 34, 1.65, "broad_glossy",
                    canopy_cols, "#6a5a4a", limb_r=0.11, vol=True)
        F_soil(A, x, z, 0.55)
    # 2 sub-canopy trees for vertical forest stratification
    for sx, sz, sh in ((-2.2, 1.6, 9.5), (2.5, 2.1, 11.0)):
        F_broadleaf(A, rnd, ([(sx, 0, sz), (sx, sh * 0.55, sz)], [0.16, 0.09]),
                    (sx, sh * 0.52, sz), (sx, sh * 0.78, sz, 2.3, sh * 0.22, 2.3), 3, 22, 1.35, "broad_glossy",
                    canopy_cols, "#6a5a4a", limb_r=0.07, vol=True)
        F_soil(A, sx, sz, 0.4)
    # understorey shrubs grounded cleanly
    for i in range(6):
        a = 6.283 * i / 6 + 0.5
        sx, sz = F_sin(a) * 5.6, F_cos(a) * 5.6
        F_clump(A, rnd, (sx, 0.85, sz), 1.05, "broad_glossy", rnd.choice(["#3f7a3a", "#4f8a3c"]), (sx, 0.15, sz), out=0.45, n=3, vol=True)
        F_soil(A, sx, sz, 0.45)


@replace("forest_tram", "trees2", note="rừng tràm U Minh: ~13 m patch of 11 slender pale melaleuca trees")
def forest_tram(A):
    rnd = F_random.Random(42)
    for i in range(11):
        a, r, h = i * 2.4, 1.0 + 4.8 * ((i + 0.5) / 11) ** 0.5, rnd.uniform(9.5, 14.0)
        x, z = F_sin(a) * r, F_cos(a) * r
        F_tram(A, rnd, x, z, h, cheap=True)
        F_soil(A, x, z, 0.4)


@replace("forest_dipterocarp", "trees2", note="rừng khộp (Đắk Lắk dry dipterocarp forest): ~14 m patch, 5 sparse crooked trees "
         "on dry grass; paint A = leaves (green May-Nov, rust-brown Dec-Apr)")
def forest_dipterocarp(A):
    rnd = F_random.Random(43)
    for x, z, h in ((0, 0, 15), (-4, 2.5, 11), (4, 3, 12), (-2.5, -4.5, 13), (4.2, -3.0, 10)):
        F_dipterocarp(A, rnd, x, z, h, cheap=True)
        F_soil(A, x, z, 0.45)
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
        F_soil(A, x, 0)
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
        F_soil(A, x, 0, 0.35)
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
    F_soil(A, 0, 0, 0.95)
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


def F_paddy(A, stage):
    soil, h, w, cell, cols = F_PADDY_STAGES[stage]
    rnd = F_random.Random(sum(map(ord, stage)) + 17)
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
