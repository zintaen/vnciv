# vnkit_d_rail.py: executed inside vnkit_d.py. Pack "railway": the parts of a level crossing. Each moving part is its own
# model with its pivot at the origin; web/js/ext/game/world/crossing_parts.js puts them together from the plan's list.
#
# Sizes: "[C]" the Circular 34/2025/TT-BXD as merged in 72/VBHN-BXD (2026), Appendices VIII and XVI and Articles 18, 25-27
# (datafiles.chinhphu.vn/cpp/files/vbpq/2026/9/72-vbhn-bxd.signed.pdf); "[Q]" QCVN 104:2025/BXD, 2.17; "[2018]" the drawings
# of the barriers in Circular 25/2018/TT-BGTVT's appendix; "[P]" read off photographs on Wikimedia Commons (crossings at
# Nha Trang, Vĩnh Ngọc, Đà Nẵng, Hà Nội, Km 1272+580), scaled by the 0.6 x 0.4 m plate. Names and numbers are made up.
import math

from mathutils import Vector

W_, R_ = "#f1f1ec", "#c8202a"
CAST, GREY = "#26272a", "#a4a9ab"
CROSS_NOTE = "Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs"


def words(text, size, m, squash=1.0):
    """Flat letters, `size` m high capitals, centred on m, facing +z → (V, F). fonts/inter-bold-vn.woff2: Inter (OFL 1.1) at weight 700,
    Latin and Vietnamese letters, its overlapping strokes joined (Blender cuts them out of one another: an A lost its bar)."""
    path = os.path.join(HERE, "fonts", "inter-bold-vn.woff2")
    cu = bpy.data.curves.new("words", "FONT")
    cu.font = bpy.data.fonts.load(path, check_existing=True)
    cu.body, cu.align_x, cu.resolution_u = text, "CENTER", 3
    cu.size = size / 0.727  # (Inter's capital height)
    ob = bpy.data.objects.new("words", cu)
    bpy.context.scene.collection.objects.link(ob)
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    V, F = [(v.co.x * squash, v.co.y - size / 2, 0.0) for v in me.vertices], [tuple(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return xf((V, F), m)


def rod(a, b, r, seg=8):
    return sweep([a, b], r, seg)


def pole(r, y0, y1, seg=16, step=0.3):
    """An upright tube with a ring every `step` m, so that the baked shade of a clamp stays by the clamp."""
    n = max(1, round((y1 - y0) / step))
    return lathe([(r, y0 + (y1 - y0) * i / n) for i in range(n + 1)], seg)


def panel(w, h, l, step=0.45):
    """A box whose large faces are divided about every `step` m, for the same reason."""
    V, F, at = [], [], {}
    d = (w, h, l)
    cut = [max(1, round(k / step)) for k in d]

    def v(p):
        k = tuple(p)
        if k not in at:
            at[k] = len(V)
            V.append(tuple(d[i] * (k[i] / cut[i] - 0.5) for i in range(3)))
        return at[k]
    for ax in range(3):
        u, t = (ax + 1) % 3, (ax + 2) % 3
        for side in (0, cut[ax]):
            for i in range(cut[u]):
                for j in range(cut[t]):
                    q = []
                    for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                        p = [0, 0, 0]
                        p[ax], p[u], p[t] = side, a, b
                        q.append(v(p))
                    F.append(tuple(q if side else reversed(q)))
    return V, F


def bolts(A, n, r, y, m=None, s=0.012, h=0.02, phase=0.0):
    """n hexagonal heads on a circle (radius r, height y)."""
    for i in range(n):
        a = phase + 2 * pi * i / n
        k = M(r * cos(a), y, r * sin(a))
        A.add(cyl(s, s, h, 6), "steel", m @ k if m is not None else k)


def bands(a, b, step, seg, r, first=0):
    """A tube from a to b painted in bands of about `step` m → [(part, colour)]."""
    a, b = Vector(a), Vector(b)
    n = max(1, round((b - a).length / step))
    return [(sweep([a.lerp(b, i / n), a.lerp(b, (i + 1) / n)], r, seg), W_ if (i + first) % 2 else R_) for i in range(n)]


# --- the arm: bands of 0.3 m slanted 45 degrees to the right as the road sees them, the tip's red band upright [C XVI, 3c] ---
def ring_at(x, slant, box_=None, r=0.0, seg=10):
    """A section of the arm at x (box_ = (h, d) or a tube of radius r). It leans to the right seen from either side."""
    if box_:
        h, d = box_[0] / 2, box_[1] / 2
        P = [(-h, -d), (h, -d), (h, d), (-h, d)]
        return [(x + (y if z > 0 else -y) * slant, y, z) for y, z in P]
    P = [(r * sin(2 * pi * i / seg), r * cos(2 * pi * i / seg)) for i in range(seg)]
    return [(x + (y * z / r) * slant, y, z) for y, z in P]


def band(A, x0, x1, col, s0=1, s1=1, **k):
    A.add(loft([ring_at(x0, s0, **k), ring_at(x1, s1, **k)]), col, rough=0.3)


BOX, TUBE = dict(box_=(0.12, 0.05)), dict(r=0.038)


VI_KIND = {"auto": "tự động", "hand": "đẩy tay"}


def _pieces(suffix, k, kind):
    @asset(f"lx_arm_{suffix}_mid", "railway", ground=False, note=f"cần chắn {VI_KIND[suffix]}, đoạn giữa: {kind}, 0.6 m of the arm, red and white bands of 0.3 m at 45 degrees; {CROSS_NOTE}")
    def lx(A):
        band(A, 0.0, 0.3, R_, **k)
        band(A, 0.3, 0.6, W_, **k)

    @asset(f"lx_arm_{suffix}_tip", "railway", ground=False, note=f"cần chắn {VI_KIND[suffix]}, đầu mút: {kind}, the arm's tip, one upright red band of 0.3 m; {CROSS_NOTE}")
    def lx(A):
        band(A, 0.0, 0.3, R_, 1, 0, **k)
        if "r" in k:
            A.add(sphere(k["r"], 10, 6), R_, M(0.3, rz=-pi / 2))
        else:
            A.add(box(0.012, 0.126, 0.056), CAST, M(0.306))


_pieces("auto", BOX, "Automatic barrier")
_pieces("hand", TUBE, "Hand-moved barrier")


@asset("lx_arm_auto", "railway", ground=False, note=f"cần chắn tự động, đoạn gốc: Automatic barrier: the arm's root with its clamp and cast counterweights; it turns about the origin; {CROSS_NOTE}")
def lx(A):
    band(A, 0.12, 0.6, W_, 0, 1, **BOX)
    for z in (-0.036, 0.036):  # (two plates hold the arm and carry the weights behind)
        A.add(loft([[(x, y, z - 0.006) for x, y in _p] for _p in [[(-0.78, -0.05), (0.34, -0.07), (0.34, 0.07), (-0.05, 0.13), (-0.78, 0.05)]]]
                   + [[(x, y, z + 0.006) for x, y in [(-0.78, -0.05), (0.34, -0.07), (0.34, 0.07), (-0.05, 0.13), (-0.78, 0.05)]]]), "galv")
    for x in (0.17, 0.28):
        for y in (-0.035, 0.035):
            A.add(cyl(0.011, 0.011, 0.105, 6), "steel", M(x, y, 0, rx=pi / 2))
    for i in range(4):  # cast plates, one behind the other
        A.add(box(0.052, 0.24, 0.13), CAST, M(-0.55 - i * 0.056), bev=0.008)
    A.add(cyl(0.012, 0.012, 0.27, 8), "steel", M(-0.634, rz=pi / 2))
    A.add(cyl(0.03, 0.03, 0.1, 12), "steel_dark", M(rx=pi / 2))
    A.add(cyl(0.07, 0.07, 0.014, 16), "galv", M(z=0.048, rx=pi / 2))
    for i in range(6):
        A.add(cyl(0.009, 0.009, 0.012, 6), "steel", M(0.05 * cos(i * pi / 3), 0.05 * sin(i * pi / 3), 0.06, rx=pi / 2))
    A.add(sweep([(0.0, 0.05, 0.05), (0.1, 0.09, 0.045), (0.3, 0.075, 0.0), (0.6, 0.066, 0.0)], 0.007, 5), "rubber")  # the lamps' cable


@asset("lx_post_auto", "railway", note=f"máy chắn tàu tự động: Automatic barrier: the machine on its pipe (motor and gear in a grey steel case, door with two locks, hand crank hole, cable hose), the arm turns in front of it, 1.1 m up; {CROSS_NOTE}")
def lx(A):
    z = 0.32
    A.add(box(0.62, 0.3, 0.62), "concrete", M(0, -0.08, z), bev=0.015)
    A.add(lathe([(0.17, 0.07), (0.17, 0.095), (0.11, 0.11), (0.092, 0.34), (0.098, 0.36), (0.075, 0.37)], 16), CAST, M(0, 0, z))
    for i in range(4):  # ribs of the cast base
        a = pi / 4 + i * pi / 2
        A.add(prism([(0.08, -0.008), (0.155, -0.008), (0.155, 0.008), (0.08, 0.008)], 0.13), CAST, M(0, 0.1, z) @ M(ry=a))
    bolts(A, 4, 0.14, 0.105, M(0, 0, z), 0.014, 0.03)
    A.add(pole(0.07, 0.35, 0.97, 16, 0.12), W_, M(0, 0, z), rough=0.35)
    A.add(box(0.36, 0.03, 0.3), "galv", M(0, 0.79, z), bev=0.004)
    # the case: folded sheet with a rain lid, its door away from the arm
    A.add(box(0.46, 0.62, 0.36), GREY, M(0, 1.11, z), bev=0.012, rough=0.42, metal=0.25)
    A.add(loft([[(-0.255, 1.42, z - 0.205), (0.255, 1.42, z - 0.205), (0.255, 1.42, z + 0.215), (-0.255, 1.42, z + 0.215)],
                [(-0.255, 1.435, z - 0.205), (0.255, 1.435, z - 0.205), (0.255, 1.435, z + 0.215), (-0.255, 1.435, z + 0.215)],
                [(-0.225, 1.47, z - 0.175), (0.225, 1.47, z - 0.175), (0.225, 1.47, z + 0.185), (-0.225, 1.47, z + 0.185)]]), GREY, rough=0.42, metal=0.25)
    A.add(box(0.41, 0.55, 0.014), "#b3b7b8", M(0, 1.1, z + 0.186), bev=0.005, rough=0.4, metal=0.25)
    for y in (0.95, 1.25):
        A.add(cyl(0.016, 0.016, 0.02, 10), "chrome", M(0.165, y, z + 0.2, rx=pi / 2))
        A.add(cyl(0.01, 0.01, 0.07, 8), "steel_dark", M(-0.208, y, z + 0.186))
    A.add(box(0.15, 0.1, 0.004), "sign_yellow", M(-0.05, 1.27, z + 0.195))
    A.add(words("ĐIỆN 380 V", 0.02, M(-0.05, 1.285, z + 0.199)), "#1a1a1a")
    A.add(words("CẤM MỞ", 0.026, M(-0.05, 1.245, z + 0.199)), "#1a1a1a")
    A.add(cyl(0.028, 0.028, 0.012, 12), CAST, M(0.234, 1.02, z, rz=pi / 2))  # the hand crank's hole under its cover
    for i in range(5):  # air slits
        for s in (-1, 1):
            A.add(box(0.006, 0.008, 0.16), "#6f7476", M(s * 0.2305, 1.3 - i * 0.022, z))
    # bearing plate and shaft toward the arm
    A.add(cyl(0.12, 0.12, 0.02, 20), "galv", M(0, 1.1, z - 0.19, rx=pi / 2))
    for i in range(8):
        a = i * pi / 4
        A.add(cyl(0.01, 0.01, 0.014, 6), "steel", M(0.095 * cos(a), 1.1 + 0.095 * sin(a), z - 0.205, rx=pi / 2))
    A.add(cyl(0.028, 0.028, 0.09, 12), "steel", M(0, 1.1, 0.085, rx=pi / 2))
    # cable hose from the ground into the case
    A.add(sweep([(0.13, 0.05, z + 0.12), (0.16, 0.3, z + 0.14), (0.15, 0.55, z + 0.13), (0.12, 0.72, z + 0.1), (0.12, 0.81, z + 0.1)], 0.018, 8), "rubber")
    A.add(cyl(0.026, 0.026, 0.03, 8), "steel_dark", M(0.12, 0.79, z + 0.1))


@asset("lx_arm_hand", "railway", ground=False, note=f"cần chắn đẩy tay, đoạn gốc: Hand-moved barrier: the arm's root with the stays' mast, the red box of weights and the rope's eye; it turns about the origin; {CROSS_NOTE}")
def lx(A):
    band(A, -0.42, 0.6, W_, 0, 1, **TUBE)
    A.add(cyl(0.05, 0.05, 0.2, 12), "steel_dark", M(rx=pi / 2))
    A.add(cyl(0.056, 0.056, 0.1, 12), W_, M(rz=pi / 2))
    # the weight: a tapered steel box filled with concrete
    A.add(loft([[(x, y * h, zz * d) for y, zz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for x, h, d in ((-0.84, 0.15, 0.13), (-0.42, 0.09, 0.08))]), R_, bev=0.008, rough=0.4)
    A.add(box(0.012, 0.32, 0.27), "#a81a22", M(-0.846), bev=0.003, rough=0.4)
    A.add(sweep([(-0.852, 0.0, -0.05), (-0.9, 0.0, -0.05), (-0.9, 0.0, 0.05), (-0.852, 0.0, 0.05)], 0.008, 6), "steel")  # the hand's grip
    # the mast the stay wires run over
    for zz in (-0.03, 0.03):
        A.add(rod((0.08, 0.03, zz), (0.1, 0.46, 0), 0.011), W_)
    A.add(rod((-0.36, 0.036, 0), (0.1, 0.46, 0), 0.004, 5), "steel_dark")
    A.add(cyl(0.02, 0.02, 0.03, 10), "steel", M(0.1, 0.46, rx=pi / 2))


@asset("lx_wire", "railway", ground=False, note=f"dây văng cần chắn: A stay wire of the hand-moved barrier, 1 m along x; {CROSS_NOTE}")
def lx(A):
    A.add(rod((0, 0, 0), (1, 0, 0), 0.004, 5), "steel_dark")


@asset("lx_drop", "railway", ground=False, note=f"thanh treo dưới cần chắn: Hand-moved barrier: one hanging rod of the net with its ring; it always hangs straight down; {CROSS_NOTE}")
def lx(A):
    A.add(ring_wire(0.044, 0.005, 12), "steel_dark", M(rz=pi / 2))
    A.add(rod((0, -0.04, 0), (0, -0.55, 0), 0.007, 6), W_)
    A.add(sphere(0.014, 8, 5), "steel_dark", M(0, -0.55))


@asset("lx_droprail", "railway", ground=False, note=f"thanh dưới của lưới chắn: Hand-moved barrier: the hanging net's lower rail, 0.6 m, red and white; {CROSS_NOTE}")
def lx(A):
    A.add(rod((0, 0, 0), (0.3, 0, 0), 0.012), R_)
    A.add(rod((0.3, 0, 0), (0.6, 0, 0), 0.012), W_)


@asset("lx_post_hand", "railway", note=f"trụ cần chắn đẩy tay: Hand-moved barrier: two uprights with bands of 0.2 m, axle, latch with its chain; the arm turns between them, 1.1 m up; {CROSS_NOTE}")
def lx(A):
    A.add(box(0.5, 0.3, 0.66), "concrete", M(0, -0.09), bev=0.015)
    for s in (-1, 1):
        zz = s * 0.2
        A.add(box(0.16, 0.012, 0.14), "steel_dark", M(0, 0.066, zz))
        for x in (-0.06, 0.06):
            A.add(cyl(0.011, 0.011, 0.03, 6), "steel", M(x, 0.08, zz))
        for i in range(6):
            A.add(box(0.08, 0.2, 0.06), W_ if i % 2 else R_, M(0, 0.172 + i * 0.2, zz), rough=0.34)
        A.add(box(0.084, 0.01, 0.064), "steel_dark", M(0, 1.277, zz))
        A.add(cyl(0.05, 0.05, 0.02, 14), "steel", M(0, 1.1, s * 0.24, rx=pi / 2))
        A.add(cyl(0.024, 0.024, 0.03, 6), "steel_dark", M(0, 1.1, s * 0.255, rx=pi / 2))
        A.add(rod((-0.2, 0.07, zz), (-0.035, 0.7, zz), 0.016, 6), W_)
    A.add(cyl(0.022, 0.022, 0.46, 10), "steel", M(0, 1.1, rx=pi / 2))
    # the latch that keeps it up or down, on a chain
    A.add(rod((0.1, 1.0, 0.24), (0.1, 1.0, -0.15), 0.009, 6), "steel")
    A.add(box(0.12, 0.05, 0.012), "steel_dark", M(0.07, 1.0, 0.236))
    for i in range(7):
        A.add(sweep([(0.1 + 0.006 * (i % 2), 0.99 - i * 0.03, 0.243), (0.1 - 0.006 * (i % 2), 0.965 - i * 0.03, 0.243)], 0.004, 4), "steel_dark")


@asset("lx_rest", "railway", note=f"cọc đỡ đầu cần chắn: Hand-moved barrier: the forked post its tip lies in, bands of 0.2 m; {CROSS_NOTE}")
def lx(A):
    A.add(box(0.3, 0.3, 0.3), "concrete", M(0, -0.1), bev=0.012)
    for i in range(5):
        A.add(cyl(0.038, 0.038, 0.19, 12), W_ if i % 2 else R_, M(0, 0.145 + i * 0.19), rough=0.34)
    for s in (-1, 1):
        A.add(sweep([(0, 0.99, 0), (0, 1.02, s * 0.05), (0, 1.07, s * 0.062), (0, 1.17, s * 0.07)], 0.011, 6), "steel_dark")


@asset("lx_armlamp", "railway", ground=False, note=f"đèn trên cần chắn: The lamp on an automatic arm, open to both sides for a lens each: red to the road (+z), white to the rails; {CROSS_NOTE}")
def lx(A):
    A.add(box(0.07, 0.03, 0.06), "steel_dark", M(0, 0.072))
    A.add(cyl(0.062, 0.062, 0.05, 16), CAST, M(0, 0.146, rx=pi / 2))
    for s in (-1, 1):  # (a short hood over each)
        A.add(loft([[(q * cos(t), 0.146 + q * sin(t), s * z) for q in (0.062, 0.057) for t in ([k * pi / 8 for k in range(9)] if q > 0.06 else [k * pi / 8 for k in reversed(range(9))])] for z in (0.024, 0.06)]), CAST)
    A.add(rod((0, 0.08, 0), (0, 0.1, 0), 0.014), CAST)


@asset("lx_deck", "railway", wear=0.6, ground=False, note="tấm đan mặt đường ngang, một mét đường ray: 1 m of track (along x) in the roadway: the two rails of a metre gauge, their heads flush with concrete slabs between and beside them, steel-edged, the wheel's groove inside each; y = 0 the rails' heads; form by photographs, the slabs' sizes chosen")
def lx(A):
    A.add(box(1.0, 0.02, 2.5), "#1d1b19", M(0, -0.075, 0), rough=1.0)  # (the grooves' floor)
    for s in (-1, 1):
        A.add(box(1.0, 0.012, 0.062), "#b9bcbd", M(0, -0.006, s * 0.531), rough=0.28, metal=0.8)  # (worn bright by wheels)
        A.add(box(1.0, 0.055, 0.05), "rust", M(0, -0.0395, s * 0.531))
        A.add(panel(0.985, 0.09, 0.66), "#a39f95", M(0, -0.047, s * 0.91), rough=0.93)
        for z in (0.576, 1.244):
            A.add(box(0.985, 0.05, 0.008), "rust", M(0, -0.0265, s * z))
        A.add(loft([[(x, -0.002, s * 1.25), (x, -0.06, s * 1.55), (x, -0.12, s * 1.25)] for x in (-0.5, 0.5)]), "#6f6c67", rough=0.95)  # (asphalt laid up to it)
        A.add(box(0.985, 0.05, 0.008), "rust", M(0, -0.0265, s * 0.428))
    A.add(panel(0.985, 0.09, 0.848), "#9d998f", M(0, -0.047, 0), rough=0.93)
    for x in (-0.3, 0.3):  # (lifting holes)
        for z in (-0.91, 0.0, 0.91):
            A.add(cyl(0.022, 0.022, 0.002, 10), "#2b2926", M(x, -0.0012, z), rough=1.0)


def lx_isle(A, w, l, r):
    """A kerbed island, w across the road (z), l along it (x), 0.15 m high, its kerb in red and white pieces."""
    P = [(sx * (l / 2 - r) + r * cos(t), sz * (w / 2 - r) + r * sin(t)) for sx, sz, t0 in ((1, 1, 0), (-1, 1, pi / 2), (-1, -1, pi), (1, -1, 3 * pi / 2)) for t in (t0 + k * pi / 8 for k in range(5))]
    g = 0.1
    ins = [(x * (l / 2 - g) / (l / 2), z * (w / 2 - g) / (w / 2)) for x, z in P]
    n = len(P)
    for i in range(n):
        j = (i + 1) % n
        (x0, z0), (x1, z1), (u0, v0), (u1, v1) = P[i], P[j], ins[i], ins[j]
        k = max(1, round(math.hypot(x1 - x0, z1 - z0) / 0.3))
        for q in range(k):
            f = lambda a, b, t: a + (b - a) * t  # noqa: E731
            a, b = q / k, (q + 1) / k
            A.add(loft([[(f(x0, x1, t), -0.12, f(z0, z1, t)), (f(x0, x1, t), 0.13, f(z0, z1, t)), (f(x0, x1, t) * 0.985, 0.15, f(z0, z1, t) * 0.985), (f(u0, u1, t), 0.15, f(v0, v1, t)), (f(u0, u1, t), -0.12, f(v0, v1, t))] for t in (a, b)]),
                  (R_, W_)[(i // 2 + q) % 2], bev=0.0, rough=0.6)
    A.add(prism(ins, 0.145), "#a19d93", rough=0.93)


@asset("lx_isle", "railway", wear=0.5, ground=False, note="đảo bó vỉa cho cột đèn và trụ chắn: A kerbed island 1.9 m along the road (x) and 1.3 m across, 0.15 m high, for a barrier's post and its lamp mast where the pavement is cut back; sizes chosen, no source found")
def lx(A):
    lx_isle(A, 1.3, 1.9, 0.3)


@asset("lx_isle_s", "railway", wear=0.5, ground=False, note="đảo bó vỉa nhỏ cho trụ đỡ cần chắn: A small one, 0.6 m, for the post that the arm's tip comes to lie on; size chosen, no source found")
def lx(A):
    lx_isle(A, 0.6, 0.6, 0.2)


@asset("lx_lens", "railway", ground=False, note="mặt kính đèn đường ngang: A lamp's lens, radius 0.1 m, facing +z, its glass pressed in small squares; the crossing's program gives it its colour and lights it")
def lx(A):
    R, n = 0.1, 14
    dome = lambda x, y, up=0.0: (x, y, 0.03 * (1 - (x * x + y * y) / R / R) + up)  # noqa: E731
    A.add(lathe([(R, -0.004), (R, 0.0), (0.075, 0.03 * 0.4375), (0.045, 0.03 * 0.7975), (0.0, 0.03)], 24), "#b8b8b4", M(rx=pi / 2), rough=0.3)
    V, F = [], []
    for i in range(n):
        for j in range(n):
            c = [((i + a) * 2 * R / n - R, (j + b) * 2 * R / n - R) for a, b in ((0.07, 0.07), (0.93, 0.07), (0.93, 0.93), (0.07, 0.93))]
            if max(math.hypot(*p) for p in c) > R - 0.001:
                continue
            o = len(V)
            V += [dome(*p, 0.0004) for p in c] + [dome((c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2, 0.0026)]
            F += [(o + k, o + (k + 1) % 4, o + 4) for k in range(4)] + [(o + 3, o + 2, o + 1, o)]
    A.add((V, F), "#ffffff", flat=True, rough=0.12)


# --- the lamp mast ---------------------------------------------------------------------------------------------------
def hood(A, x, y, z, r=0.11, l=0.2):
    """A lamp's hood, 0.2 m deep [C VIII], open below."""
    sec = []
    for zz, k in ((z, 1.0), (z + l, 0.82)):
        a = [(-0.22 + k0 * (pi + 0.44) / 12) for k0 in range(13)]
        a = a if zz == z else [0.35 + k0 * (pi - 0.7) / 12 for k0 in range(13)]
        sec.append([(x + r * cos(t), y + r * sin(t), zz) for t in a] + [(x + (r - 0.006) * cos(t), y + (r - 0.006) * sin(t), zz) for t in reversed(a)])
    A.add(loft(sec), CAST, rough=0.55)


def head2(A, y, z):
    """Two red lamps 0.6 m apart on discs of 0.45 m [C VIII A]."""
    for s in (-1, 1):
        A.add(cyl(0.225, 0.225, 0.012, 28), CAST, M(s * 0.3, y, z, rx=pi / 2), rough=0.6)
        A.add(lathe([(0.0, -0.13), (0.07, -0.13), (0.112, -0.09), (0.112, 0.0)], 18), CAST, M(s * 0.3, y, z, rx=pi / 2), rough=0.6)
        A.add(lathe([(0.112, 0.0), (0.112, 0.022), (0.1, 0.022), (0.1, 0.0)], 20), CAST, M(s * 0.3, y, z + 0.004, rx=pi / 2))
        hood(A, s * 0.3, y, z + 0.006)
        for a in (0.6, 2.54, 3.74, 5.68):
            A.add(cyl(0.007, 0.007, 0.01, 6), "steel", M(s * 0.3 + 0.17 * cos(a), y + 0.17 * sin(a), z + 0.01, rx=pi / 2))
    A.add(rod((-0.2, y, z - 0.06), (0.2, y, z - 0.06), 0.02), CAST)


def head3(A, y, z):
    """Two red lamps 0.4 m apart and a yellow one 0.3 m below them, on a rounded three-cornered board [C VIII B]."""
    P = []
    for cx, cy, a0 in ((0.2, 0.0, -0.5), (-0.2, 0.0, 1.57), (0.0, -0.3, 3.64)):
        P += [(cx + 0.17 * cos(a0 + k * 2.07 / 7), y + cy + 0.17 * sin(a0 + k * 2.07 / 7)) for k in range(8)]
    A.add(loft([[(a, b, z - 0.006) for a, b in P], [(a, b, z + 0.006) for a, b in P]]), CAST, rough=0.6)
    Q = [(a * 0.86, y - 0.1 + (b - y + 0.1) * 0.86) for a, b in P]
    A.add(loft([[(a, b, z - 0.12) for a, b in Q], [(a, b, z - 0.004) for a, b in Q]]), CAST, bev=0.012, rough=0.6)
    for x, dy in ((-0.2, 0.0), (0.2, 0.0), (0.0, -0.3)):
        A.add(lathe([(0.112, 0.0), (0.112, 0.022), (0.1, 0.022), (0.1, 0.0)], 20), CAST, M(x, y + dy, z + 0.004, rx=pi / 2))
        hood(A, x, y + dy, z + 0.006)


def cross_sign(A, y, z):
    """The cross of W.242a: white with a red rim."""
    a = math.atan2(0.42, 0.6)
    for s in (-1, 1):
        for w, l, d, c in ((0.13, 0.86, 0.0, "sign_red"), (0.085, 0.8, 0.0035, "sign_white")):
            p = [(-l / 2, 0), (-l / 2 + w / 2, -w / 2), (l / 2 - w / 2, -w / 2), (l / 2, 0), (l / 2 - w / 2, w / 2), (-l / 2 + w / 2, w / 2)]
            p0 = p0 if d else p
            zz = z + d + (0.002 if s > 0 and d else 0)
            A.add(loft([[(q[0], q[1], -0.0015) for q in p], [(q[0], q[1], 0.0015) for q in p]]), c, M(0, y, zz, rz=s * a), lamp=0)
        A.add(loft([[(q[0], q[1], -0.001) for q in p0], [(q[0], q[1], 0.001) for q in p0]]), "alu", M(0, y, z - 0.003, rz=s * a))
    for yy in (y - 0.12, y + 0.12):
        A.add(box(0.2, 0.03, 0.006), "galv", M(0, yy, z - 0.008))


def plate(A, y, z, lines):
    A.add(box(0.6, 0.4, 0.003), "alu", M(0, y, z), bev=0.0)
    A.add(box(0.592, 0.392, 0.002), "sign_white", M(0, y, z + 0.0022))
    for w, h, dx, dy in ((0.57, 0.008, 0, 0.181), (0.57, 0.008, 0, -0.181), (0.008, 0.37, 0.281, 0), (0.008, 0.37, -0.281, 0)):
        A.add(box(w, h, 0.001), "#1a1a1a", M(dx, y + dy, z + 0.0036))
    for t, s, dy, q in lines:
        A.add(words(t, s, M(0, y + dy, z + 0.0045), q), "#16171a")
    for dy in (-0.13, 0.13):
        A.add(cyl(0.008, 0.008, 0.004, 8), "steel", M(0.0, y + dy * 1.27, z + 0.004, rx=pi / 2))


def mast(A, three, tall):
    top, r = (6.05, 0.084) if tall else (3.5, 0.07)
    y = 2.3 if three else 2.5
    A.add(box(0.55, 0.32, 0.55), "concrete", M(0, -0.06), bev=0.02)
    A.add(lathe([(0.21, 0.1), (0.21, 0.125), (0.15, 0.14), (0.125, 0.2)], 4, pi / 4), CAST)
    A.add(box(0.215, 0.4, 0.215), CAST, M(0, 0.38), bev=0.02, rough=0.55)  # the cable box
    A.add(box(0.13, 0.2, 0.008), "#3a3b3f", M(0, 0.4, 0.11), bev=0.003)
    A.add(cyl(0.01, 0.01, 0.012, 8), "chrome", M(0.045, 0.4, 0.116, rx=pi / 2))
    for x in (-0.115, 0.115):
        for zz in (-0.115, 0.115):
            A.add(cyl(0.014, 0.014, 0.05, 6), "steel", M(x, 0.145, zz))
    A.add(lathe([(0.115, 0.58), (0.1, 0.63), (r + 0.006, 0.66)], 16), CAST)
    A.add(pole(r, 0.6, top, 18), W_, rough=0.34)
    A.add(cyl(r + 0.016, r + 0.016, 0.05, 18), GREY, M(0, top + 0.01))
    z = r + 0.05
    (head3 if three else head2)(A, y, z + 0.09)
    for yy in ((y + 0.06, y - 0.2) if three else (y - 0.05, y + 0.05)):  # the head's clamps
        A.add(cyl(r + 0.008, r + 0.008, 0.035, 18), "galv", M(0, yy))
        A.add(box(0.05, 0.035, 0.09), "galv", M(0, yy, r + 0.03))
    yp = y - (0.75 if three else 0.45)
    A.add(cyl(r + 0.007, r + 0.007, 0.03, 18), "galv", M(0, yp + 0.1))
    A.add(cyl(r + 0.007, r + 0.007, 0.03, 18), "galv", M(0, yp - 0.1))
    A.add(box(0.05, 0.26, 0.014), "galv", M(0, yp, r + 0.01))
    plate(A, yp, r + 0.02, [("DỪNG LẠI", 0.11, 0.075, 0.9), ("QUAN SÁT TÀU HỎA", 0.044, -0.06, 0.88), ("KHI QUA ĐƯỜNG SẮT", 0.044, -0.135, 0.88)] if three
          else [("ĐÈN ĐỎ", 0.082, 0.095, 1.0), ("DỪNG LẠI", 0.115, -0.075, 0.88)])
    # behind: the bell's box with its slits, and the loudspeaker's horn at the top
    yb = y + (0.35 if three else 0.2)
    A.add(box(0.2, 0.32, 0.14), GREY, M(0, yb, -r - 0.09), bev=0.01, rough=0.45, metal=0.2)
    A.add(box(0.22, 0.014, 0.17), GREY, M(0, yb + 0.168, -r - 0.095), rough=0.45, metal=0.2)
    for i in range(6):
        for s in (-1, 1):
            A.add(box(0.004, 0.01, 0.09), "#5c6163", M(s * 0.101, yb + 0.1 - i * 0.03, -r - 0.09))
    A.add(sweep([(0.03, yb - 0.17, -r - 0.06), (0.03, yb - 0.24, -r - 0.05), (0.03, yb - 0.3, -r + 0.02)], 0.011, 7), "rubber")
    yh = 3.42 if not tall else 3.6
    A.add(rod((0, yh, r), (0, yh, r + 0.07), 0.014), "steel_dark")
    A.add(lathe([(0.0, -0.02), (0.05, -0.02), (0.05, 0.05), (0.03, 0.07), (0.045, 0.12), (0.085, 0.19), (0.14, 0.24), (0.134, 0.24), (0.04, 0.12), (0.0, 0.1)], 18), "#c9cbc8", M(0, yh, r + 0.06, rx=pi / 2 + 0.12), rough=0.5)


@asset("lx_cross", "railway", ground=False, note=f"biển chéo đường sắt W.242a: The cross of W.242a with its clamps, 0.59 m over the lamps of a mast (origin: its middle, on the pole's axis); {CROSS_NOTE}")
def lx(A):
    cross_sign(A, 0.0, 0.092)
    for yy in (-0.12, 0.12):
        A.add(cyl(0.077, 0.077, 0.03, 18), "galv", M(0, yy))
        A.add(box(0.05, 0.03, 0.03), "galv", M(0, yy, 0.078))


for _three in (False, True):
    for _tall in (False, True):
        @asset(f"lx_mast{3 if _three else 2}{'_tall' if _tall else ''}", "railway",
               note=f"cột đèn đường ngang {'không có' if _three else 'có'} người gác{', loại cao' if _tall else ''}: " + ("The lamp mast of a crossing without a guard, two red lamps and a yellow one" if _three else "The lamp mast of a guarded crossing, two red lamps that flash in turn")
               + ", the plate, bell box and loudspeaker" + (", its pole goes on up for the arm over the road" if _tall else "") + f"; {CROSS_NOTE}")
        def lx(A, three=_three, tall=_tall):
            mast(A, three, tall)


@asset("lx_boom", "railway", ground=False, note=f"tay vươn cột đèn đường ngang: The arm of a tall lamp mast over a road of four lanes or more, 4.6 m along x, 5.8 m up; {CROSS_NOTE}")
def lx(A):
    A.add(rod((0.07, 5.8, 0), (4.6, 5.8, 0), 0.05, 14), W_, rough=0.34)
    A.add(cyl(0.062, 0.062, 0.03, 14), GREY, M(4.61, 5.8, rz=pi / 2))
    A.add(cyl(0.11, 0.11, 0.02, 16), "galv", M(0.1, 5.8, rz=pi / 2))
    for i in range(6):
        A.add(cyl(0.009, 0.009, 0.03, 6), "steel", M(0.115, 5.8 + 0.085 * cos(i * pi / 3), 0.085 * sin(i * pi / 3), rz=pi / 2))
    A.add(rod((0.06, 5.3, 0), (0.75, 5.76, 0), 0.022), W_, rough=0.34)


@asset("lx_head2", "railway", ground=False, note=f"cụm hai đèn đỏ đường ngang: Two red lamps 0.6 m apart for the arm over the road; origin between them; {CROSS_NOTE}")
def lx(A):
    head2(A, 0.0, 0.15)
    A.add(cyl(0.058, 0.058, 0.05, 14), "galv", M(-0.12, rz=pi / 2))
    A.add(cyl(0.058, 0.058, 0.05, 14), "galv", M(0.12, rz=pi / 2))


@asset("lx_head3", "railway", ground=False, note=f"cụm hai đèn đỏ, một đèn vàng: Two red lamps and a yellow one for the arm over the road; origin between the red ones; {CROSS_NOTE}")
def lx(A):
    head3(A, 0.0, 0.18)
    A.add(cyl(0.058, 0.058, 0.05, 14), "galv", M(-0.12, rz=pi / 2))
    A.add(cyl(0.058, 0.058, 0.05, 14), "galv", M(0.12, rz=pi / 2))


# --- the gate that is rolled across: 1.2 m high, a red lamp every 3 m on its top bar [C XVI, 4] --------------------------------
def gate(A, stop):
    H, D, Y = 1.13, 0.42, 0.17
    face = lambda x, t, s=1: (x, Y + (H - Y) * t, s * D * (1 - t))  # noqa: E731  (a point of the leaning side, t from foot to top)
    for a, b, first in (((0, H, 0), (3, H, 0), 0), ((0, Y, D), (3, Y, D), 1), ((0, Y, -D), (3, Y, -D), 1)):
        for p, c in bands(a, b, 0.3, 10, 0.027, first):
            A.add(p, c, rough=0.34)
    A.add(rod((0, Y + 0.03, 0), (3, Y + 0.03, 0), 0.012, 6), W_)
    for x in (0.03, 1.5, 2.97):
        for s in (-1, 1):
            for p, c in bands(face(x, 0, s), face(x, 1, s), 0.52, 8, 0.02, 0 if x == 1.5 else 1):
                A.add(p, c, rough=0.34)
        A.add(rod((x, Y, -D), (x, Y, D), 0.018, 8), W_, rough=0.34)
    for x in (0.6, 2.4):  # each wheel's hanger: it runs inside the lower tubes (lx_wheel at z = 0.355)
        for s in (-1, 1):
            A.add(box(0.05, 0.075, 0.01), "steel_dark", M(x, 0.112, s * 0.4))
            A.add(rod((x, 0.11, s * 0.33), (x, 0.11, s * 0.405), 0.009, 6), "steel")
            A.add(box(0.05, 0.02, 0.05), "steel_dark", M(x, 0.143, s * 0.405))
    for x0 in (0.12, 1.59):  # on both sides a panel of mesh in a rounded frame, held by stubs
        for s in (-1, 1):
            x1, lo, hi, q = x0 + 1.29, 0.2, 0.74, 0.07
            fr = []
            for cx, cy, a0 in ((x1 - q, hi - 0.07, 0), (x0 + q, hi - 0.07, 1), (x0 + q, lo + 0.07, 2), (x1 - q, lo + 0.07, 3)):
                fr += [face(cx + q * cos((a0 + k / 3) * pi / 2), cy + 0.07 * sin((a0 + k / 3) * pi / 2), s) for k in range(4)]
            for k in range(len(fr)):
                A.add(rod(fr[k], fr[(k + 1) % len(fr)], 0.013, 6), R_ if (k // 4) % 2 else W_, rough=0.34)
            for x in (x0 + 0.35, x1 - 0.35):
                A.add(rod(face(x, hi, s), face(x, 1, s), 0.011, 6), W_)
                A.add(rod(face(x, lo, s), face(x, 0, s), 0.011, 6), W_)
            ht, n = (hi - lo) * math.hypot(H - Y, D), 16
            run = ht  # (wires at 45 degrees)
            for i in range(-int(run / 0.09), int(1.29 / 0.09) + 1):
                for d in (1, -1):
                    a, b = i * 0.09, i * 0.09 + run
                    ta, tb = max(0.0, -a / run), min(1.0, (1.29 - a) / run)
                    if tb - ta < 0.12:
                        continue
                    P = [face(x0 + (a + run * t if d > 0 else 1.29 - a - run * t), lo + (hi - lo) * t, s) for t in (ta, tb)]
                    A.add(rod(P[0], P[1], 0.0025, 3), "steel")
    A.add(cyl(0.055, 0.055, 0.02, 12), CAST, M(1.5, H + 0.036))  # the lamp's foot; its lens faces the road
    A.add(cyl(0.05, 0.05, 0.1, 16), CAST, M(1.5, H + 0.095, 0.0, rx=pi / 2))
    if stop:  # an eight-cornered STOP board on the road's side
        lean = math.atan2(D, H - Y)
        m = M(*face(0.765, 0.5), rx=-lean) @ M(z=0.022)
        A.add(cyl(0.25, 0.25, 0.004, 8, pi / 8), "alu", m @ M(rx=pi / 2))
        A.add(cyl(0.245, 0.245, 0.002, 8, pi / 8), "sign_white", m @ M(z=0.0025, rx=pi / 2))
        A.add(cyl(0.228, 0.228, 0.002, 8, pi / 8), "sign_red", m @ M(z=0.004, rx=pi / 2), lamp=0)
        A.add(words("STOP", 0.15, m @ M(z=0.0065), 0.86), "sign_white")


@asset("lx_gate", "railway", note=f"giàn chắn đẩy, một đoạn: Rolled gate: 3 m of it, three-cornered section, tubes with bands of 0.3 m, mesh panels, a lamp on the top bar; {CROSS_NOTE}")
def lx(A):
    gate(A, False)


@asset("lx_gate_stop", "railway", note=f"giàn chắn đẩy có biển STOP: Rolled gate: 3 m of it with the STOP board on the road's side (+z); {CROSS_NOTE}")
def lx(A):
    gate(A, True)


@asset("lx_gate_end", "railway", note=f"đầu giàn chắn đẩy: Rolled gate: its end with the drive's box, the pushing handle and the rubber bumper, 0.3 m along x; {CROSS_NOTE}")
def lx(A):
    A.add(rod((0, 0.17, 0.42), (0.16, 0.17, 0.3), 0.024, 8), R_)
    A.add(rod((0, 0.17, -0.42), (0.16, 0.17, -0.3), 0.024, 8), R_)
    A.add(rod((0.16, 0.17, -0.3), (0.16, 0.17, 0.3), 0.024, 8), W_)
    A.add(rod((0, 1.13, 0), (0.12, 1.02, 0), 0.02, 8), R_)
    A.add(rod((0.12, 1.02, 0), (0.16, 0.17, 0), 0.02, 8), W_)
    A.add(sweep([(0.13, 0.9, 0), (0.27, 0.9, 0), (0.28, 0.62, 0), (0.145, 0.62, 0)], 0.014, 8), CAST)
    A.add(box(0.06, 0.1, 0.4), "rubber", M(0.2, 0.17), bev=0.012)
    A.add(box(0.12, 0.16, 0.3), W_, M(0.04, 0.29), bev=0.01, rough=0.4)
    for zz in (-0.08, 0.0, 0.08):
        A.add(cyl(0.012, 0.012, 0.01, 8), "plastic_red" if zz else "sign_yellow", M(0.08, 0.372, zz))


@asset("lx_wheel", "railway", ground=False, note=f"bánh xe giàn chắn: Rolled gate: a wheel with its rubber tyre, radius 0.11 m; it turns about z; {CROSS_NOTE}")
def lx(A):
    A.add(lathe([(0.062, -0.022), (0.1, -0.022), (0.11, -0.012), (0.11, 0.012), (0.1, 0.022), (0.062, 0.022)], 20), "tyre", M(rx=pi / 2))
    A.add(cyl(0.066, 0.066, 0.034, 16), "galv", M(rx=pi / 2))
    for i in range(5):
        A.add(cyl(0.009, 0.009, 0.038, 6), CAST, M(0.042 * cos(i * 2 * pi / 5), 0.042 * sin(i * 2 * pi / 5), rx=pi / 2))
    A.add(cyl(0.02, 0.02, 0.06, 10), "steel_dark", M(rx=pi / 2))


# --- the guard's house: at least 12 m2 to work in, a WC, glazed windows, phone, panel, clock, fan, light [C 18, 25] ----------------
PLASTER, TRIM = "#e2a83c", "#f0ebdd"


def wall_x(A, x0, x1, z, t, y0, y1, holes, col, **k):
    """A wall along x with openings [(x0, x1, y0, y1)] in it."""
    x = x0
    for a, b, lo, hi in sorted(holes):
        A.add(panel(a - x, y1 - y0, t), col, M((a + x) / 2, (y0 + y1) / 2, z), **k)
        if lo > y0:
            A.add(panel(b - a, lo - y0, t), col, M((a + b) / 2, (lo + y0) / 2, z), **k)
        A.add(panel(b - a, y1 - hi, t), col, M((a + b) / 2, (hi + y1) / 2, z), **k)
        x = b
    A.add(panel(x1 - x, y1 - y0, t), col, M((x1 + x) / 2, (y0 + y1) / 2, z), **k)


class Turned:
    """A.add with everything turned by m."""

    def __init__(self, A, m):
        self.A, self.m = A, m

    def add(self, part, col, m=None, **k):
        self.A.add(part, col, self.m @ m if m is not None else self.m, **k)
        return self


def lx_window(A, a, b, lo, hi, out):
    """A sliding window of four panes in a wall along x whose outer face is z = out (+z outside): sill, rain hood, frame, bars."""
    w, h, cx, cy = b - a, hi - lo, (a + b) / 2, (lo + hi) / 2
    A.add(box(w + 0.16, 0.06, 0.28), TRIM, M(cx, lo - 0.03, out - 0.06), bev=0.008)
    A.add(box(w + 0.24, 0.08, 0.42), TRIM, M(cx, hi + 0.12, out + 0.16), bev=0.008)
    fr = "#e6e7e4"
    z = out - 0.12
    for x, y, ww, hh in ((cx, lo + 0.025, w, 0.05), (cx, hi - 0.025, w, 0.05), (a + 0.025, cy, 0.05, h), (b - 0.025, cy, 0.05, h)):
        A.add(box(ww, hh, 0.08), fr, M(x, y, z), rough=0.35)
    n = 4 if w > 1.3 else 2
    pw = (w - 0.1) / n
    for i in range(n):  # the second pane stands open behind the first
        zz, x = z + (0.018 if i % 2 else -0.018), a + 0.05 + pw * (i + 0.5) - (pw * 0.82 if i == 1 else 0)
        for dx, dy, ww, hh in ((-pw / 2 + 0.018, 0, 0.036, h - 0.1), (pw / 2 - 0.018, 0, 0.036, h - 0.1), (0, h / 2 - 0.068, pw, 0.036), (0, -h / 2 + 0.068, pw, 0.036)):
            A.add(box(ww, hh, 0.028), fr, M(x + dx, cy + dy, zz), rough=0.35)
        A.add(box(pw - 0.07, h - 0.17, 0.006), "glass", M(x, cy, zz), lamp=6)
    k = round(w / 0.13)
    for i in range(1, k):
        A.add(rod((a + w * i / k, lo, out - 0.035), (a + w * i / k, hi, out - 0.035), 0.007, 5), "#d8d9d6")
    for y in (lo + h * 0.33, lo + h * 0.67):
        A.add(box(w, 0.02, 0.008), "#d8d9d6", M(cx, y, out - 0.035))


def wall_fan(A, m):
    """A wall fan of 0.4 m on its bracket, m: on the wall, +z into the room: plate, elbow, motor, three blades, the cage's two halves, pull cord."""
    W, f = "#e8e8e2", m @ M(0, -0.02, 0.27, rx=0.2)  # (f: the blades' middle, tilted down)
    A.add(box(0.1, 0.17, 0.03), W, m @ M(0, 0, 0.015), bev=0.008)
    A.add(sweep([(0, -0.03, 0.02), (0, -0.05, 0.08), (0, -0.03, 0.13)], 0.018, 8), W, m)
    A.add(lathe([(0.0, -0.17), (0.045, -0.165), (0.058, -0.13), (0.058, -0.06), (0.03, -0.045), (0.0, -0.045)], 16), W, f @ M(rx=pi / 2))
    A.add(lathe([(0.0, 0.03), (0.02, 0.025), (0.026, 0.0), (0.026, -0.03), (0.0, -0.03)], 14), "#7fb6d8", f @ M(rx=pi / 2))
    for i in range(3):  # (broad blades, twisted)
        k = f @ M(rz=i * 2 * pi / 3 + 0.3)
        K = [(0.02, 0.022, 0.6), (0.07, 0.055, 0.45), (0.13, 0.066, 0.35), (0.165, 0.045, 0.3), (0.177, 0.015, 0.25)]
        K = [tuple(p + (q - p) * t / 4 for p, q in zip(a, b)) for a, b in zip(K, K[1:]) for t in range(4)] + K[-1:]
        A.add(loft([[(u * w, y, u * w * tw + 0.002) for u in (-1, -0.5, 0, 0.5, 1)] + [(u * w, y, u * w * tw - 0.002) for u in (1, 0.5, 0, -0.5, -1)] for y, w, tw in K]), "#7fb6d8", k, rough=0.3)
    A.add(ring_wire(0.2, 0.005, 40), W, f @ M(0, 0, -0.005, rx=pi / 2))
    for s, dep in ((1, 0.055), (-1, 0.06)):  # the cage: before and behind the blades
        for i in range(36):
            a = 2 * pi * i / 36
            A.add(sweep([(r * cos(a), r * sin(a), s * z - 0.005) for r, z in ((0.2, 0.0), (0.185, dep * 0.75), (0.11, dep), (0.05, dep))], 0.0012, 3), W, f)
        A.add(ring_wire(0.12, 0.0016, 30), W, f @ M(0, 0, s * dep - 0.005, rx=pi / 2))
        A.add(ring_wire(0.05, 0.002, 20), W, f @ M(0, 0, s * dep - 0.005, rx=pi / 2))
    A.add(cyl(0.048, 0.048, 0.006, 20), "#2f5f8f", f @ M(0, 0, 0.052, rx=pi / 2))
    A.add(rod((0.02, -0.06, 0.12), (0.02, -0.4, 0.12), 0.0012, 3), W, m)
    A.add(sphere(0.008, 8, 5), W, m @ M(0.02, -0.4, 0.12))


@asset("lx_house", "railway", ao_r=0.7, note=f"nhà gác đường ngang: The guard's house of a level crossing, 5.6 x 3.8 m: 12.6 m2 to work in with desk, phone, control panel and clock, a WC, glazed windows on three sides, light at night; the door is lx_door at (0.2, 0.15, 1.86); {CROSS_NOTE}")
def lx(A):
    X, Z, F, T = 2.8, 1.9, 0.15, 3.2
    A.add(box(5.76, 0.5, 3.96), "concrete", M(0, -0.1))
    A.add(panel(5.2, 0.012, 3.4), "#b9b2a2", M(0, F + 0.004), rough=0.25, lamp=5)
    for i in range(-6, 7):  # the tiles' joints
        A.add(box(0.005, 0.002, 3.4), "#8b8578", M(i * 0.4, F + 0.0112))
    for i in range(-4, 5):
        A.add(box(5.2, 0.002, 0.005), "#8b8578", M(0, F + 0.0112, i * 0.4))
    A.add(box(1.5, 0.15, 0.62), "concrete", M(0.65, 0.075, Z + 0.35), bev=0.01)
    door, front, back, side, vent = (0.2, 1.1, F, 2.3), (-2.4, -0.4, 1.0, 2.25), (-2.2, -0.4, 1.0, 2.25), (-1.2, 1.2, 1.0, 2.25), (-0.35, 0.25, 2.0, 2.45)
    L, R = Turned(A, M(ry=-pi / 2)), Turned(A, M(ry=pi / 2))  # (their +z is the house's -x and +x)
    for col, d, t, y0, k in ((PLASTER, 0.05, 0.1, F, {}), ("#efe9d6", 0.15, 0.1, F, {"lamp": 5})):  # the outer skin, and the inner one that the lamp lights
        e = 0 if d < 0.1 else 0.1
        wall_x(A, -X + e, X - e, Z - d, t, y0, T, [front, door], col, **k)
        wall_x(Turned(A, M(ry=pi)), -X + e, X - e, Z - d, t, y0, T, [(-back[1], -back[0], back[2], back[3])], col, **k)
        wall_x(L, -Z + 0.1 + e, Z - 0.1 - e, X - d, t, y0, T, [side], col, **k)
        wall_x(R, -Z + 0.1 + e, Z - 0.1 - e, X - d, t, y0, T, [vent], col, **k)
    for x0, x1, zz in ((-X, 0.2, 1), (1.1, X, 1), (-X, X, -1)):  # the darker foot of the walls
        A.add(panel(x1 - x0 + (0.03 if x1 == X else 0.015), 0.42, 0.015), "#8c4a32", M((x0 + x1) / 2, 0.36, zz * (Z + 0.0075)))
    for s in (-1, 1):
        A.add(panel(0.015, 0.42, 3.83), "#8c4a32", M(s * (X + 0.0075), 0.36))
    lx_window(A, *front, Z)
    lx_window(Turned(A, M(ry=pi)), -back[1], -back[0], back[2], back[3], Z)
    lx_window(L, *side, X)
    for i in range(5):  # the WC's glass slats
        R.add(box(0.58, 0.075, 0.006), "#aebfc4", M(-0.05, 2.05 + i * 0.085, X - 0.1, rx=0.6), rough=0.2)
    for xx in (-0.35, 0.25):
        R.add(box(0.03, 0.45, 0.06), TRIM, M(xx, 2.225, X - 0.1))
    for x, y, w, h in ((0.185, F + 1.075, 0.05, 2.15), (1.115, F + 1.075, 0.05, 2.15), (0.65, 2.31, 0.98, 0.05)):  # door frame
        A.add(box(w, h, 0.22), "#6d7376", M(x, y, Z - 0.1), rough=0.4)
    A.add(box(1.5, 0.08, 0.75), TRIM, M(0.65, 2.52, Z + 0.33), bev=0.008)
    # the roof: a slab with a rim, waterproof coat, gully and pipe, a steel tank on its stand
    A.add(panel(6.4, 0.14, 4.7), TRIM, M(0, T + 0.07))
    A.add(panel(5.2, 0.01, 3.4), "#f3f0e6", M(0, T - 0.006), lamp=5)
    for x, z, w, l in ((0, 2.3, 6.4, 0.1), (0, -2.3, 6.4, 0.1), (3.15, 0, 0.1, 4.5), (-3.15, 0, 0.1, 4.5)):
        A.add(box(w, 0.18, l), TRIM, M(x, T + 0.23, z), bev=0.01)
    A.add(panel(6.2, 0.01, 4.5), "#8a8c86", M(0, T + 0.146))
    A.add(cyl(0.045, 0.045, 3.1, 10), "#d7dad8", M(X + 0.06, 1.66, -1.75))
    A.add(sweep([(X + 0.06, 3.2, -1.75), (X + 0.06, 3.3, -1.75), (X + 0.06, 3.34, -1.72)], 0.045, 10), "#d7dad8")
    A.add(sweep([(X + 0.06, 0.12, -1.75), (X + 0.09, 0.06, -1.75), (X + 0.2, 0.05, -1.75)], 0.045, 10), "#d7dad8")
    for y in (0.8, 2.4):
        A.add(cyl(0.052, 0.052, 0.03, 10), "galv", M(X + 0.06, y, -1.75))
    for x in (1.45, 2.35):
        for z in (-1.35, -0.6):
            A.add(rod((x, T + 0.14, z), (x, T + 0.62, z), 0.02, 6), "steel_dark")
        A.add(rod((x, T + 0.62, -1.4), (x, T + 0.62, -0.55), 0.02, 6), "steel_dark")
    A.add(lathe([(0.0, -0.62), (0.3, -0.6), (0.42, -0.5), (0.42, 0.5), (0.3, 0.6), (0.0, 0.62)], 24), "chrome", M(1.9, T + 1.05, -0.975, rz=pi / 2), rough=0.24)
    for i in range(5):
        A.add(cyl(0.428, 0.428, 0.02, 24), "alu", M(1.5 + i * 0.2, T + 1.05, -0.975, rz=pi / 2))
    A.add(cyl(0.16, 0.16, 0.05, 16), "chrome", M(1.9, T + 1.49, -0.975))
    A.add(sweep([(2.2, T + 0.66, -0.975), (2.2, T + 0.3, -0.975), (2.2, T + 0.2, -1.2), (2.2, T + 0.2, -2.42), (2.2, 2.8, -2.42), (2.2, 2.7, -1.88)], 0.014, 7), "#dfe2e0")
    A.add(words("ĐƯỜNG NGANG KM 88+888", 0.11, M(0.0, T + 0.235, 2.352)), "#b3201f")  # (a made-up post)
    # outside: lamp over the door, meter, cooler, extinguisher board, letter plate
    A.add(box(0.34, 0.05, 0.12), "plastic_black", M(0.65, 2.44, Z + 0.1), bev=0.006)
    A.add(box(0.3, 0.02, 0.09), "glass_lamp", M(0.65, 2.41, Z + 0.1))
    A.add(box(0.26, 0.36, 0.14), "#c9ccc9", M(1.55, 2.0, Z + 0.07), bev=0.008)
    A.add(box(0.13, 0.12, 0.006), "glass", M(1.55, 2.05, Z + 0.143))
    A.add(sweep([(1.55, 2.18, Z + 0.05), (1.55, 2.9, Z + 0.03), (1.55, 3.15, Z + 0.03)], 0.01, 6), "plastic_black")
    for x, y in ((X + 0.17, 0.0),):
        A.add(box(0.28, 0.54, 0.78), "#e9eae6", M(x, 1.62, 0.9), bev=0.012, rough=0.4)
        A.add(cyl(0.2, 0.2, 0.012, 24), "#3c4043", M(x + 0.142, 1.62, 0.98, rz=pi / 2))
        for k in range(5):
            A.add(ring_wire(0.04 + k * 0.04, 0.003), "#dfe0dc", M(x + 0.152, 1.62, 0.98, rz=pi / 2))
        for z in (0.62, 1.18):
            A.add(box(0.36, 0.03, 0.03), "steel_dark", M(x - 0.03, 1.33, z))
            A.add(rod((X, 1.12, z), (x + 0.1, 1.32, z), 0.012, 5), "steel_dark")
    A.add(sweep([(X + 0.1, 1.8, 0.5), (X + 0.04, 1.95, 0.42), (X + 0.04, 2.65, 0.42), (X - 0.02, 2.7, 0.42)], 0.018, 7), "#e6e5df")
    # inside: partition with the WC's door
    wall_x(Turned(A, M(ry=pi / 2)), -1.7, 1.7, 1.25, 0.1, F, T, [(-0.95, -0.25, F, 2.2)], "#efe9d6", lamp=5)
    A.add(box(0.035, 2.03, 0.68), "#7fa3ad", M(1.25, F + 1.03, 0.6), rough=0.4)
    A.add(sphere(0.022, 10, 6), "chrome", M(1.215, F + 1.0, 0.33))
    A.add(lathe([(0.1, 0.0), (0.11, 0.05), (0.09, 0.22), (0.19, 0.38), (0.2, 0.41), (0.0, 0.42)], 18), "ceramic_white", M(2.1, F, -1.2, sx=1, sy=1, sz=1.25))
    A.add(box(0.4, 0.36, 0.17), "ceramic_white", M(2.1, F + 0.6, -1.58), bev=0.03)
    A.add(cyl(0.02, 0.02, 0.01, 8), "chrome", M(2.1, F + 0.785, -1.58))
    A.add(lathe([(0.03, 0.0), (0.06, 0.03), (0.2, 0.14), (0.22, 0.17), (0.2, 0.165), (0.0, 0.08)], 18), "ceramic_white", M(2.35, F + 0.7, 0.35))
    A.add(cyl(0.05, 0.07, 0.7, 12), "ceramic_white", M(2.35, F + 0.35, 0.35))
    A.add(sweep([(2.53, F + 0.87, 0.35), (2.53, F + 1.0, 0.35), (2.42, F + 1.02, 0.35), (2.41, F + 0.96, 0.35)], 0.011, 7), "chrome")
    # desk at the front window: panel, two phones, log book, lamp of the panel
    A.add(box(1.9, 0.035, 0.62), "wood", M(-1.5, F + 0.755, 1.35), bev=0.005)
    for x in (-2.38, -0.62):
        A.add(box(0.03, 0.74, 0.56), "wood_dark", M(x, F + 0.37, 1.35))
    A.add(box(0.42, 0.16, 0.52), "wood", M(-0.86, F + 0.64, 1.36))
    A.add(cyl(0.008, 0.008, 0.1, 6), "chrome", M(-0.86, F + 0.64, 1.09, rz=pi / 2))
    A.add(loft([[(x, F + y, z) for y, z in ((0.775, 1.12), (0.775, 1.5), (1.02, 1.5), (0.87, 1.12))] for x in (-2.2, -1.55)]), "#c5cac6", rough=0.4, metal=0.2)
    slope = math.atan2(0.15, 0.38)
    pm = M(-1.875, F + 0.945, 1.31, rx=pi / 2 - slope) @ M(ry=pi, rz=0)
    for i in range(5):
        for j in range(2):
            A.add(cyl(0.014, 0.014, 0.016, 8), ("plastic_red", "sign_yellow", "#2f9a4a", "#2f9a4a", "plastic_red")[i], M(-2.12 + i * 0.12, F + 0.905 + j * 0.08, 1.19 + j * 0.2, rx=-slope))
    A.add(box(0.2, 0.05, 0.16), "plastic_red", M(-1.32, F + 0.8, 1.38), bev=0.012)
    A.add(sweep([(-1.42, F + 0.84, 1.38), (-1.4, F + 0.86, 1.38), (-1.24, F + 0.86, 1.38), (-1.22, F + 0.84, 1.38)], 0.018, 8), "plastic_red")
    A.add(box(0.18, 0.05, 0.15), "#d9d5c6", M(-1.06, F + 0.8, 1.4), bev=0.012)
    A.add(sweep([(-1.15, F + 0.84, 1.4), (-1.13, F + 0.86, 1.4), (-0.99, F + 0.86, 1.4), (-0.97, F + 0.84, 1.4)], 0.017, 8), "#d9d5c6")
    A.add(box(0.3, 0.02, 0.21), "#2f5f8f", M(-1.2, F + 0.784, 1.17, ry=0.1))
    A.add(box(0.29, 0.004, 0.2), "#f3efe2", M(-1.2, F + 0.796, 1.17, ry=0.1))
    # chair, folding bed, shelf with flags and lamps, board, clock, fan, tube light, thermos and cups
    A.add(box(0.42, 0.04, 0.42), "plastic_blue", M(-1.7, F + 0.45, 0.75), bev=0.015)
    A.add(box(0.4, 0.42, 0.03), "plastic_blue", M(-1.7, F + 0.72, 0.55, rx=-0.14), bev=0.012)
    for x in (-1.88, -1.52):
        for z in (0.57, 0.93):
            A.add(rod((x, F + 0.01, z), (x, F + 0.44, z), 0.013, 6), "steel")
    A.add(box(1.9, 0.05, 0.78), "wood", M(-1.55, F + 0.4, -1.25))
    A.add(box(1.88, 0.012, 0.76), "straw", M(-1.55, F + 0.431, -1.25))
    A.add(box(0.32, 0.09, 0.5), "#dfe6ea", M(-2.3, F + 0.48, -1.25), bev=0.03)
    for x in (-2.45, -0.65):
        for z in (-1.6, -0.9):
            A.add(box(0.05, 0.38, 0.05), "wood_dark", M(x, F + 0.19, z))
    A.add(box(0.75, 0.5, 0.015), "sign_white", M(0.45, F + 1.65, -1.69))
    A.add(words("NỘI QUY CHẮN TÀU", 0.045, M(0.45, F + 1.84, -1.679)), "#1f4f94")
    for i in range(7):
        A.add(box(0.62 - 0.1 * (i % 3), 0.012, 0.002), "#55585c", M(0.42, F + 1.74 - i * 0.048, -1.681))
    A.add(cyl(0.15, 0.15, 0.035, 24), "plastic_red", M(-0.1, F + 2.5, -1.68, rx=pi / 2))
    A.add(cyl(0.132, 0.132, 0.004, 24), "#fbfaf4", M(-0.1, F + 2.5, -1.66, rx=pi / 2))
    A.add(box(0.012, 0.09, 0.003), "#111111", M(-0.075, F + 2.53, -1.655, rz=-0.7))
    A.add(box(0.008, 0.115, 0.003), "#111111", M(-0.1, F + 2.555, -1.654))
    A.add(box(0.7, 0.03, 0.2), "wood", M(0.75, F + 1.15, -1.6))
    for i, c in enumerate(("plastic_red", "sign_yellow", "#2f9a4a")):  # signal flags rolled on their sticks, and a hand lamp
        A.add(rod((0.5 + i * 0.09, F + 1.18, -1.6), (0.5 + i * 0.09, F + 1.62, -1.62), 0.007, 5), "wood")
        A.add(cyl(0.018, 0.024, 0.26, 8), c, M(0.5 + i * 0.09, F + 1.48, -1.61))
    A.add(box(0.11, 0.17, 0.09), "#f4c20d", M(0.95, F + 1.25, -1.6), bev=0.012)
    A.add(cyl(0.035, 0.035, 0.012, 12), "glass_lamp", M(0.95, F + 1.27, -1.55, rx=pi / 2), lamp=0)
    A.add(cyl(0.055, 0.06, 0.3, 14), "plastic_red", M(-0.75, F + 0.92, 1.5))
    A.add(cyl(0.04, 0.05, 0.05, 12), "chrome", M(-0.75, F + 1.09, 1.5))
    A.add(cyl(0.055, 0.055, 0.42, 14), "plastic_red", M(1.1, F + 0.25, 1.5))
    A.add(rod((1.1, F + 0.46, 1.5), (1.1, F + 0.53, 1.5), 0.02, 8), CAST)
    A.add(sweep([(1.1, F + 0.52, 1.5), (1.05, F + 0.5, 1.46), (1.04, F + 0.25, 1.44)], 0.012, 6), "rubber")
    wall_fan(A, M(-0.75, F + 2.45, -1.7))
    A.add(box(1.24, 0.05, 0.08), "#f0f0ec", M(-0.7, T - 0.04, 0.0))
    A.add(cyl(0.014, 0.014, 1.18, 8), "glass_lamp", M(-0.7, T - 0.08, 0.0, rz=pi / 2))
    A.add(cyl(0.09, 0.09, 0.05, 14), "glass_lamp", M(2.0, T - 0.04, 0.0))


def ring_wire(r, t, seg=20):
    """A thin hoop round y."""
    P = [(r * cos(2 * pi * i / seg), 0, r * sin(2 * pi * i / seg)) for i in range(seg)]
    V, F_ = [], []
    for x, _y, z in P:
        k = t / r
        V += [(x * (1 - k), 0, z * (1 - k)), (x, t, z), (x * (1 + k), 0, z * (1 + k)), (x, -t, z)]
    for i in range(seg):
        a, b = i * 4, (i + 1) % seg * 4
        F_ += [(a + j, a + (j + 1) % 4, b + (j + 1) % 4, b + j) for j in range(4)]
    return V, F_


@asset("lx_door", "railway", ground=False, note=f"cửa nhà gác đường ngang: The steel door of the guard's house, 0.88 x 2.12 m, glass in its upper half; its hinges at the origin, the leaf along +x, +z outside; {CROSS_NOTE}")
def lx(A):
    A.add(box(0.86, 2.1, 0.035), "#8f9a9e", M(0.445, 1.06), bev=0.004, rough=0.4)
    for y, h in ((0.36, 0.5), (0.85, 0.26)):
        for s in (-1, 1):
            A.add(box(0.68, h, 0.008), "#a7b1b4", M(0.445, y, s * 0.02), bev=0.004, rough=0.4)
    for s in (-1, 1):
        A.add(box(0.62, 0.86, 0.004), "glass", M(0.445, 1.55, s * 0.0185), lamp=6)
        for i in range(4):
            A.add(rod((0.2 + i * 0.163, 1.1, s * 0.03), (0.2 + i * 0.163, 2.0, s * 0.03), 0.006, 5), "#d8d9d6")
        A.add(sweep([(0.8, 1.02, s * 0.018), (0.8, 1.02, s * 0.06), (0.7, 1.02, s * 0.06)], 0.009, 7), "chrome")
        A.add(box(0.05, 0.16, 0.006), "chrome", M(0.8, 1.0, s * 0.02))
    for y in (0.25, 1.06, 1.87):
        A.add(cyl(0.012, 0.012, 0.12, 8), "steel_dark", M(0.0, y))


@asset("lx_hut", "railway", note=f"chòi gác đường ngang bằng gỗ: The guard's small wooden hut where there is no room for a house, 1.7 x 1.7 m, green tin roof, stool, desk, lamp; {CROSS_NOTE}")
def lx(A):
    A.add(box(1.8, 0.4, 1.8), "concrete", M(0, -0.08), bev=0.012)
    y0, y1, h = 0.12, 2.2, 0.85
    for x in (-h + 0.04, h - 0.04):
        for z in (-h + 0.04, h - 0.04):
            A.add(box(0.08, y1 - y0 + (0.0 if z > 0 else 0.0), 0.08), "wood_dark", M(x, (y0 + y1) / 2, z))

    def boards(T_, a, b, lo, hi):
        n = round((b - a) / 0.14)
        for i in range(n):
            w = (b - a) / n
            T_.add(box(w - 0.006, hi - lo, 0.02), ("#8f6a45", "#876340", "#97724c")[(i * 7) % 3], M(a + (i + 0.5) * w, (lo + hi) / 2, h - 0.03), rough=0.8)
    for k in range(4):
        T_ = Turned(A, M(ry=k * pi / 2))
        if k == 0:  # the door's side: open, a half door beside
            boards(T_, 0.1, 0.77, y0, 1.05)
        else:
            boards(T_, -0.77, 0.77, y0, 1.05)
        a = 0.1 if k == 0 else -0.77
        T_.add(box(0.77 - a, 0.05, 0.1), "wood_dark", M((a + 0.77) / 2, 1.07, h - 0.04))
        T_.add(box(1.62, 0.1, 0.06), "wood_dark", M(0, 2.15, h - 0.04))
        if k:  # the shutters stand open on their sticks
            m = M(0, 2.09, h + 0.0, rx=-1.05)
            for i in range(5):
                T_.add(box(0.27, 0.92, 0.018), ("#5d7f6a", "#557662")[i % 2], m @ M(-0.55 + i * 0.275, -0.46, 0.012), rough=0.7)
            for y in (-0.15, -0.77):
                T_.add(box(1.36, 0.06, 0.02), "#4d6d5a", m @ M(0, y, 0.031))
            for x in (-0.5, 0.5):
                p = m @ Vector((x, -0.86, 0.0))
                T_.add(rod((x, 1.1, h + 0.01), tuple(p), 0.01, 5), "bamboo")
    A.add(box(1.5, 0.035, 0.4), "wood", M(0, 0.92, -0.58))
    A.add(box(0.18, 0.05, 0.14), "plastic_red", M(0.3, 0.965, -0.6), bev=0.012)
    A.add(box(0.28, 0.02, 0.2), "#2f5f8f", M(-0.2, 0.95, -0.55, ry=0.15))
    A.add(cyl(0.15, 0.15, 0.03, 14), "plastic_blue", M(-0.1, 0.57, -0.1))
    for i in range(4):
        a = pi / 4 + i * pi / 2
        A.add(rod((-0.1 + 0.11 * cos(a), 0.56, -0.1 + 0.11 * sin(a)), (-0.1 + 0.16 * cos(a), 0.13, -0.1 + 0.16 * sin(a)), 0.013, 6), "plastic_blue")
    A.add(rod((0, 2.42, 0), (0, 2.2, 0), 0.004, 4), "plastic_black")
    A.add(sphere(0.045, 12, 8), "glass_lamp", M(0, 2.16, 0))
    for i in range(2):  # flags in their holder
        A.add(rod((0.62, 1.1, -0.4 + i * 0.1), (0.62, 1.6, -0.4 + i * 0.1), 0.007, 5), "wood")
        A.add(cyl(0.02, 0.026, 0.26, 8), ("plastic_red", "sign_yellow")[i], M(0.62, 1.45, -0.4 + i * 0.1))
    # corrugated tin on rafters, gables boarded
    rise, e = 0.42, 1.12
    for z in (-0.8, 0.0, 0.8):
        for s in (-1, 1):
            A.add(rod((0, y1 + rise - 0.05, z), (s * 1.08, y1 + 0.0, z), 0.025, 4), "wood_dark")
    for z in (-0.82, 0.82):
        A.add(loft([[(-0.85, y1, z - 0.01), (0.85, y1, z - 0.01), (0, y1 + 0.33, z - 0.01)], [(-0.85, y1, z + 0.01), (0.85, y1, z + 0.01), (0, y1 + 0.33, z + 0.01)]]), "#876340", rough=0.8)
    n = 60
    for s in (-1, 1):
        up, dn = [], []
        for i in range(n + 1):
            z, d = -e + 2 * e * i / n, 0.012 * (1 if i % 4 in (1, 2) else -1)
            up.append(((0.0, y1 + rise + d, z), (s * e, y1 + 0.02 + d, z)))
        V = [p for a, b in up for p in (a, b)] + [(x, y - 0.003, z) for a, b in up for x, y, z in (a, b)]
        o = 2 * (n + 1)
        F_ = []
        for i in range(n):
            q = 2 * i
            F_ += [(q, q + 1, q + 3, q + 2), (o + q, o + q + 2, o + q + 3, o + q + 1)]
        F_ += [(q, q + 2, o + q + 2, o + q) for q in range(0, 2 * n, 2)] + [(q + 1, o + q + 1, o + q + 3, q + 3) for q in range(0, 2 * n, 2)] + [(0, o, o + 1, 1), (2 * n, 2 * n + 1, o + 2 * n + 1, o + 2 * n)]
        A.add((V, F_), "#4f7f62", rough=0.45, metal=0.35)
    A.add(rod((0, y1 + rise + 0.02, -e), (0, y1 + rise + 0.02, e), 0.035, 8), "#466f56")


for _n in [n for _, n, p, _ in REG if p == "railway"]:
    LIFE[_n] = {"cls": "building" if _n in ("lx_house", "lx_hut") else "prop", "regions": None, "where": ["city", "town", "village"], "months": None, "hours": None, "weather": None, "group": [1, 1], "share": 0}  # (stands by rule, never drawn by lot)

# photographs looked at and sizes a source gives (docs/MODEL_STANDARD.md, step 1); 0: that side is only read off the photographs
_C = "https://commons.wikimedia.org/wiki/File:"
_AUTO, _KM = _C + "An_automatic_railway_crossing_signal.jpg", _C + "Đường_sắt_Bắc_-_Nam_(Chắn_tự_động_Km_1272_+_580).jpg"
_DN, _UP, _GATE, _BOOM = _C + "Level_crossing_w_signals_Danang.JPG", _C + "Level_crossing_barrier_upgrade_DN.jpg", _C + "Level_crossing_with_sliding_barrier_Da_Nang.JPG", _C + "Railroad_crossing_in_Vietnam.jpg"
_VIII, _XVI = "72/VBHN-BXD (2026), phụ lục VIII", "72/VBHN-BXD (2026), phụ lục XVI"
for _n, _ph, _size, _src in (
        ("lx_post_auto", (_AUTO, _KM), None, ""), ("lx_arm_auto", (_AUTO, _KM), None, ""), ("lx_arm_auto_mid", (_AUTO, _KM), None, ""), ("lx_arm_auto_tip", (_KM,), None, ""), ("lx_armlamp", (_AUTO,), None, ""),
        ("lx_post_hand", (_DN, _UP), None, ""), ("lx_arm_hand", (_DN,), None, ""), ("lx_arm_hand_mid", (_DN, _UP), None, ""), ("lx_arm_hand_tip", (_UP,), None, ""), ("lx_drop", (_DN,), None, ""), ("lx_droprail", (_DN,), None, ""), ("lx_wire", (_DN,), None, ""), ("lx_rest", (_UP,), None, ""),
        ("lx_mast2", (_DN, _BOOM), None, ""), ("lx_mast2_tall", (_BOOM,), None, ""), ("lx_mast3", (_AUTO,), None, ""), ("lx_mast3_tall", (_BOOM, _AUTO), None, ""), ("lx_boom", (_BOOM,), None, ""), ("lx_cross", (_DN, _AUTO), None, ""),
        ("lx_head2", (_DN, _BOOM), [1.05, 0.45, 0], _VIII), ("lx_head3", (_AUTO,), None, ""),
        ("lx_gate", (_GATE,), [0, 1.2, 0], _XVI), ("lx_gate_stop", (_GATE,), [0, 1.2, 0], _XVI), ("lx_gate_end", (_GATE,), None, ""), ("lx_wheel", (_GATE,), None, ""),
        ("lx_house", (_DN,), None, ""), ("lx_door", (_DN,), None, ""), ("lx_hut", (_UP,), None, "")):
    PROOF[_n] = {"part": _n[3:], "ref": [{"photo": p} for p in _ph], **({"measured": {"size": _size, "src": _src}} if _size else {})}
    if _n.startswith(("lx_arm", "lx_wire", "lx_drop", "lx_boom", "lx_cross", "lx_head", "lx_wheel", "lx_door")):
        PROOF[_n]["hangs"] = True

# --- what it is as a body, and what it breaks into (docs/MODEL_STANDARD.md, step 6; weights: no source found, so none is written) -------------
def _box(x0, y0, z0, x1, y1, z1):
    return {"collide": "box", "half": [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], "at": [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]}


def _rod(y0, y1, r, x=0.0, z=0.0):
    """Upright; half: with its round ends."""
    return {"collide": "rod", "half": (y1 - y0) / 2, "r": r, "at": [x, (y0 + y1) / 2, z]}


def _shapes(n):
    if n == "lx_post_auto":
        return [_box(-0.31, -0.23, 0.01, 0.31, 0.07, 0.63), _rod(0.05, 0.95, 0.09, z=0.32), _box(-0.255, 0.79, 0.115, 0.255, 1.47, 0.535)]
    if n.startswith("lx_arm_auto"):
        return [_box(-0.78, -0.13, -0.07, 0.6, 0.13, 0.07)] if n == "lx_arm_auto" else [_box(0, -0.063, -0.028, 0.312 if "tip" in n else 0.6, 0.063, 0.028)]
    if n.startswith("lx_arm_hand"):
        return [_box(-0.9, -0.16, -0.135, -0.42, 0.16, 0.135), _box(-0.42, -0.05, -0.05, 0.6, 0.05, 0.05)] if n == "lx_arm_hand" else [_box(0, -0.038, -0.038, 0.338 if "tip" in n else 0.6, 0.038, 0.038)]
    if n == "lx_post_hand":
        return [_box(-0.25, -0.24, -0.33, 0.25, 0.06, 0.33)] + [_box(-0.2, 0.06, z - 0.07, 0.08, 1.28, z + 0.07) for z in (-0.2, 0.2)]
    if n == "lx_deck":
        return [_box(-0.5, -0.09, -1.25, 0.5, 0, 1.25)]
    if n.startswith("lx_isle"):
        a, b = (0.3, 0.3) if n.endswith("_s") else (0.95, 0.65)
        return [_box(-a, -0.12, -b, a, 0.15, b)]
    if n == "lx_rest":
        return [_rod(0.05, 1.17, 0.045)]
    if n.startswith("lx_mast"):
        three, tall = "3" in n, "tall" in n
        y, top, r = (2.3 if three else 2.5), (6.06 if tall else 3.52), (0.084 if tall else 0.07)
        head = _box(-0.37, y - 0.47, r, 0.37, y + 0.17, r + 0.34) if three else _box(-0.525, y - 0.225, r, 0.525, y + 0.225, r + 0.35)
        yp = y - (0.75 if three else 0.45)
        return [_box(-0.275, -0.22, -0.275, 0.275, 0.1, 0.275), _box(-0.11, 0.1, -0.11, 0.11, 0.6, 0.11), _rod(0.5, top, r), head, _box(-0.3, yp - 0.2, r, 0.3, yp + 0.2, r + 0.03)]
    if n.startswith("lx_head"):
        return [_box(-0.37, -0.47, 0.05, 0.37, 0.17, 0.39)] if "3" in n else [_box(-0.525, -0.225, 0.02, 0.525, 0.225, 0.36)]
    if n == "lx_boom":
        return [_box(0.07, 5.74, -0.06, 4.63, 5.86, 0.06)]
    if n == "lx_cross":
        return [_box(-0.4, -0.31, 0.08, 0.4, 0.31, 0.1)]
    if n.startswith("lx_gate"):
        if n == "lx_gate_end":
            return [_box(0, 0.1, -0.42, 0.29, 1.15, 0.42)]
        return [{"collide": "hull", "points": [[x, y, z] for x in (0, 3) for y, z in ((0.05, -0.45), (0.05, 0.45), (1.16, 0.03), (1.16, -0.03))]}]
    if n == "lx_wheel":
        return [_box(-0.11, -0.11, -0.03, 0.11, 0.11, 0.03)]
    if n == "lx_house":  # (walls with the doorway free, the roof; what stands inside is not in the way of anybody outside)
        return [_box(-2.88, -0.35, -1.98, 2.88, 0.15, 1.98), _box(-2.8, 0.15, 1.7, 0.2, 3.2, 1.9), _box(1.1, 0.15, 1.7, 2.8, 3.2, 1.9), _box(0.2, 2.3, 1.7, 1.1, 3.2, 1.9), _box(-2.8, 0.15, -1.9, 2.8, 3.2, -1.7),
                _box(-2.8, 0.15, -1.7, -2.6, 3.2, 1.7), _box(2.6, 0.15, -1.7, 2.8, 3.2, 1.7), _box(1.2, 0.15, -1.7, 1.3, 3.2, 0.25), _box(-3.2, 3.2, -2.35, 3.2, 3.52, 2.35), _box(1.3, 3.5, -1.42, 2.5, 4.72, -0.5)]
    if n == "lx_door":
        return [_box(0.0, 0.01, -0.03, 0.88, 2.11, 0.03)]
    if n == "lx_hut":
        return [_box(-0.9, -0.28, -0.9, 0.9, 0.12, 0.9), _box(-0.85, 0.12, -0.85, 0.85, 1.1, -0.79), _box(-0.85, 0.12, -0.85, -0.79, 1.1, 0.85), _box(0.79, 0.12, -0.85, 0.85, 1.1, 0.85), _box(0.1, 0.12, 0.79, 0.85, 1.1, 0.85)] + [
            _rod(0.12, 2.2, 0.057, x, z) for x in (-0.81, 0.81) for z in (-0.81, 0.81)] + [{"collide": "hull", "points": [[x, y, z] for z in (-1.12, 1.12) for x, y in ((-1.12, 2.2), (1.12, 2.2), (0, 2.66))]}]
    return []


# {model: [(piece, is it that piece's? by the middle (x, y, z) of each closed bit of the model), …]}: the first that says yes has it
_masts = lambda y, yp, r: [("lamps", lambda x, h, z: abs(h - y) < 0.4 and z > r + 0.01 and abs(x) + z > 0.14 and h > yp + 0.22), ("plate", lambda x, h, z: abs(h - yp) < 0.21 and z > r - 0.01), ("bell", lambda x, h, z: z < -r + 0.03 and h > 1.5), ("horn", lambda x, h, z: h > 3.2 and z > r), ("foot", lambda x, h, z: h < 0.72), ("pole", lambda *p: True)]  # noqa: E731
PIECES.update({
    "lx_post_auto": [("case", lambda x, y, z: y > 0.78), ("foot", lambda x, y, z: y < 0.34), ("post", lambda *p: True)],
    "lx_arm_auto": [("weight", lambda x, y, z: x < -0.4), ("arm", lambda *p: True)],
    "lx_post_hand": [("foot", lambda x, y, z: y < 0.0), ("latch", lambda x, y, z: 0.7 < y < 1.03 and x > 0.05), ("upright_l", lambda x, y, z: z < -0.1), ("upright_r", lambda x, y, z: z > 0.1), ("axle", lambda *p: True)],
    "lx_arm_hand": [("weight", lambda x, y, z: x < -0.41), ("stay", lambda x, y, z: y > 0.1), ("arm", lambda *p: True)],
    "lx_rest": [("fork", lambda x, y, z: y > 0.98), ("foot", lambda x, y, z: y < 0.0), ("post", lambda *p: True)],
    "lx_gate": [("mesh_l", lambda x, y, z: x < 1.44 and 0.2 < y < 0.8), ("mesh_r", lambda x, y, z: x > 1.56 and 0.2 < y < 0.8), ("lamp", lambda x, y, z: y > 1.15), ("frame", lambda *p: True)],
    "lx_mast2": _masts(2.5, 2.05, 0.07), "lx_mast2_tall": _masts(2.5, 2.05, 0.084), "lx_mast3": _masts(2.3, 1.55, 0.07), "lx_mast3_tall": _masts(2.3, 1.55, 0.084),
    "lx_head2": [("lamp_l", lambda x, y, z: x < -0.05), ("lamp_r", lambda *p: True)],
    "lx_gate_end": [("box", lambda x, y, z: z == z and 0.2 < y < 0.4), ("frame", lambda *p: True)],
})
PIECES["lx_gate_stop"] = [("board", lambda x, y, z: 0.5 < x < 1.03 and 0.45 < y < 0.85 and z > 0.2)] + PIECES["lx_gate"]
for _n in [n for _, n, p, _ in REG if p == "railway"]:
    PROOF.setdefault(_n, {}).update({k: v for k, v in (("shapes", _shapes(_n)), ("pieces", f"pieces/{_n}.glb.gz" if _n in PIECES else None)) if v})
