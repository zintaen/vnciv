# vnkit_d_works.py: executed inside vnkit_d.py, after the parts rail and drain. Pack "railworks": a railway tunnel's mouth and
# lining, and a steel truss bridge in bays, put together by web/js/ext/game/world/railworks_parts.js.
# Every part: x across the track, y up from the top of the rails, z along the track (a mouth's +z comes out of the hill; a bay runs from z = 0 to 6 m).
#
# Sizes: "[A.3]", "[A.4]" QCVN 08:2018/BGTVT, appendix A, for the 1000 mm gauge: a bridge leaves 4.0 m wide and 4.95 m high free; a tunnel's
# own wall runs 2.2 m from the axis (1.95 m at the rails), its vault with a radius of 2.2 m about a point 2.8 m up, 5.0 m high.
# Photographs: a truss with slanted ends and a plate portal at Nha Trang; one by a guarded crossing; the mouth of the tunnel of Lien Chieu (1904-06).
# No drawing was found of either: a bay's length, the depth of its members, the headwall and its stones are chosen by the photographs and the free space.
RW_P, RW_B, RW_LO, RW_HI = 6.0, 4.9, -0.75, 6.15  # m: a bay; between the trusses; the middle of the lower and of the upper chord
RW_STEEL, RW_BOLT, RW_SLEEPER = "#a9b6ba", "#94a1a5", "#4a3f35"
RW_TRUSS = ("https://commons.wikimedia.org/wiki/File:Railway_Bridge_in_Nha_Trang_1.jpg", "https://commons.wikimedia.org/wiki/File:Railway_Bridge_in_Nha_Trang_1_(2).jpg")
RW_NOTE = "QCVN 08:2018/BGTVT and photographs"


def rw_bar(A, p, q, w, h, col=RW_STEEL, side=(1, 0, 0), step=1.5):
    """A straight bar from p to q: w along `side`, h square to both; divided along its length, so that the shade of a joint stays there."""
    p, q, s = Vector(p), Vector(q), Vector(side)
    t = (q - p).normalized()
    s = (s - t * s.dot(t)).normalized()
    u = t.cross(s)
    n = max(1, round((q - p).length / step))
    A.add(loft([[tuple(p + (q - p) * i / n + s * a * w / 2 + u * b * h / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for i in range(n + 1)]), col, rough=0.55)


def rw_i(A, p, q, w, h, side=(1, 0, 0), col=RW_STEEL):
    """An I beam: two flanges w wide and a web h high."""
    p, q, s = Vector(p), Vector(q), Vector(side)
    t = (q - p).normalized()
    s = (s - t * s.dot(t)).normalized()
    u = t.cross(s) * (h / 2 - 0.012)
    rw_bar(A, p, q, 0.016, h - 0.05, col, side)
    for k in (1, -1):
        rw_bar(A, p + u * k, q + u * k, w, 0.024, col, side)


def rw_plate(A, poly, x, t=0.02, bolts=(), col=RW_STEEL):
    """A plate square to x: poly in (y, z); bolts [(y, z)] on its outer face."""
    s = 1 if x > 0 else -1
    A.add(loft([[(x - s * t / 2, y, z) for y, z in poly], [(x + s * t / 2, y, z) for y, z in poly]]), col, rough=0.55)
    for y, z in bolts:
        A.add(box(0.016, 0.034, 0.034), RW_BOLT, M(x + s * (t / 2 + 0.008), y, z, rx=0.785), rough=0.5)


def rw_node(A, y, z, ways, x, half=0):
    """half: 1 or -1, only its half toward +z or -z (the next bay brings the other). The gusset where the bars `ways` [(dy, dz)] meet the chord at (y, z), on the outer and the inner side of the truss at x."""
    k = 1 if y < 2 else -1
    poly = [(y - 0.2 * k, z - 0.62), (y - 0.2 * k, z + 0.62), (y + 0.34 * k, z + 0.62), (y + 0.95 * k, z + 0.42), (y + 0.95 * k, z - 0.42), (y + 0.34 * k, z - 0.62)]
    if half:
        poly = [(a, z + half * max(0.0, half * (b - z))) for a, b in poly]
        poly = [q for i, q in enumerate(poly) if q not in poly[:i]]
    B = [(y + d * k, z + e) for d in (-0.1, 0.1) for e in (-0.5, -0.3, -0.1, 0.1, 0.3, 0.5)]
    for dy, dz in ways:
        L = math.hypot(dy, dz)
        B += [(y + dy / L * r + dz / L * o, z + dz / L * r - dy / L * o) for r in (0.45, 0.6, 0.75) for o in (-0.09, 0.09)]
    lo, hi = min(p[0] for p in poly) + 0.05, max(p[0] for p in poly) - 0.05
    s = 1 if x > 0 else -1
    rw_plate(A, poly, x + s * 0.222, bolts=[(max(lo, min(hi, a)), b) for a, b in B if abs(b - z) < 0.56 and half * (b - z) >= 0])
    rw_plate(A, poly, x - s * 0.222)


def rw_floor(A, end=False):
    """The cross girder at z = 0, two stringers, the wind bracing under them."""
    b = RW_B / 2
    rw_i(A, (-b + 0.2, -0.77, 0), (b - 0.2, -0.77, 0), 0.3, 0.84, (0, 0, 1))
    for x in (-0.75, 0.75):
        rw_i(A, (x, -0.625, 0.16), (x, -0.625, RW_P - 0.16), 0.24, 0.55)
        for z in (0.17, RW_P - 0.17):
            A.add(box(0.2, 0.42, 0.02), RW_STEEL, M(x, -0.63, z), rough=0.55)
    for z in (2.0, 4.0):
        rw_i(A, (-0.74, -0.62, z), (0.74, -0.62, z), 0.12, 0.3, (0, 0, 1))
    for s in (-1, 1):
        rw_bar(A, (s * (b - 0.15), -1.03 - 0.02 * s, 0.2), (-s * (b - 0.15), -1.03 - 0.02 * s, RW_P - 0.2), 0.12, 0.014, side=(0, 0, 1), step=3)


def rw_top(A, z0, z1, x_from):
    """The bracing between the upper chords from the strut at x_from to the middle of the crossing at each side."""
    b = RW_B / 2 - 0.2
    rw_i(A, (-b, RW_HI, x_from), (b, RW_HI, x_from), 0.24, 0.32, (0, 0, 1))
    for z in (z0, z1):
        if z is not None:
            for s in (-1, 1):
                rw_i(A, (s * b, RW_HI, x_from), (0.0 + s * 0.02, RW_HI, z), 0.14, 0.16, (0, 1, 0))
            A.add(box(0.5, 0.016, 0.02 + 0.24), RW_STEEL, M(0, RW_HI + 0.09, z + (0.13 if z < x_from else -0.13)), rough=0.55)


@asset("rw_bay", "railworks", ground=False, wear=0.35, note=f"nhịp dàn thép đường sắt, một khoang: One bay (6 m) of a steel truss bridge for the 1000 mm gauge: chords, slanting bars, gussets with their bolts, cross girder, stringers, bracing above and below; free space 4.4 x 4.95 m; {RW_NOTE}")
def rw(A):
    b, h = RW_B / 2, RW_P / 2
    for s in (-1, 1):
        x = s * b
        for y in (RW_LO, RW_HI):
            rw_bar(A, (x, y, 0), (x, y, RW_P), 0.42, 0.44)
        for z, d in ((0, 1), (RW_P, -1)):
            rw_i(A, (x, RW_LO + 0.3, z + d * 0.13), (x, RW_HI - 0.3, h - d * 0.13), 0.3, 0.36, (1, 0, 0))
        rw_node(A, RW_LO, 0.0, ((6.9, 3),), x, 1)
        rw_node(A, RW_LO, RW_P, ((6.9, -3),), x, -1)
        rw_node(A, RW_HI, h, ((-6.9, 3), (-6.9, -3)), x)
        rw_i(A, (s * (b - 0.2), RW_HI - 1.0, h), (s * (b - 1.0), RW_HI - 0.15, h), 0.12, 0.14, (0, 0, 1))  # the strut's knee
    rw_top(A, 0.0, RW_P, h)
    rw_floor(A)


@asset("rw_end", "railworks", ground=False, wear=0.35, note=f"đầu nhịp dàn thép đường sắt, có cổng vòm: The end bay (6 m) of the steel truss bridge: slanted end posts, the arched plate of the portal, the ladder on a post, the builder's plates, bearings; {RW_NOTE}")
def rw(A):
    b, h = RW_B / 2, RW_P / 2
    d = Vector((0, RW_HI - RW_LO, h))
    L, t = d.length, d.normalized()
    n = Vector((0, t.z, -t.y))  # out of the portal's plane, toward who comes
    at = lambda u, v, o=0.0: tuple(Vector((u, RW_LO, 0)) + t * v + n * o)  # noqa: E731
    for s in (-1, 1):
        x = s * b
        rw_bar(A, (x, RW_LO, -0.35), (x, RW_LO, RW_P), 0.42, 0.44)
        rw_bar(A, (x, RW_HI, h - 0.2), (x, RW_HI, RW_P), 0.42, 0.44)
        rw_bar(A, (x, RW_LO + 0.15, 0.07), (x, RW_HI + 0.05, h), 0.44, 0.44)
        rw_i(A, (x, RW_HI - 0.3, h + 0.13), (x, RW_LO + 0.3, RW_P - 0.13), 0.3, 0.36, (1, 0, 0))
        rw_node(A, RW_LO, 0.45, ((6.9, 3),), x)
        rw_node(A, RW_LO, RW_P, ((6.9, -3),), x, -1)
        rw_node(A, RW_HI, h + 0.3, ((-6.9, 3), (-6.9, -3)), x)
        for z, k in ((0.0, 0.3), (0.0, 0.2)):  # its bearing: a steel shoe on a plate
            A.add(box(0.5 + (0.3 - k), 0.12, 0.5 + (0.3 - k)), "steel_dark", M(x, -1.03 - (0.3 - k) * 1.2, z), bev=0.01, rough=0.6)
        A.add(box(0.26, 0.2, 0.012), "#8a4b33", M(*at(x, 2.35, 0.228), rx=math.atan2(n.y, -n.z) + pi), rough=0.7)  # the builder's plate
    # the portal: a plate between the posts with an arch cut out, a flange along its edge
    N = 20
    u = [(-1 + 2 * i / N) * (b - 0.2) for i in range(N + 1)]
    low = [L - 0.75 - 1.5 * (abs(a) / (b - 0.2)) ** 3.2 for a in u]
    A.add(loft([[at(a, L + 0.15, 0.012), at(a, L + 0.15, -0.012), at(a, v, -0.012), at(a, v, 0.012)] for a, v in zip(u, low)]), RW_STEEL, rough=0.55)
    A.add(loft([[at(a, v, 0.12), at(a, v, -0.12), at(a, v - 0.02, -0.12), at(a, v - 0.02, 0.12)] for a, v in zip(u, low)]), RW_STEEL, rough=0.55)
    rw_bar(A, at(-b, L + 0.16), at(b, L + 0.16), 0.02, 0.3, side=tuple(t))
    for a in (-1.5, -0.75, 0.0, 0.75, 1.5):  # its stiffeners
        v = L - 0.75 - 1.5 * (abs(a) / (b - 0.2)) ** 3.2
        rw_bar(A, at(a, v, 0.05), at(a, L + 0.14, 0.05), 0.012, 0.08)
    for i in range(int((L - 1.6) / 0.35)):  # steps up a post
        v = 1.75 + i * 0.35
        for q in (-0.13, 0.13):
            A.add(sweep([at(b + q, v, 0.22), at(b + q, v, 0.34)], 0.009, 5), RW_BOLT)
        A.add(sweep([at(b - 0.13, v, 0.34), at(b + 0.13, v, 0.34)], 0.009, 5), RW_BOLT)
    rw_top(A, None, RW_P, h)
    rw_floor(A)


@asset("rw_deck", "railworks", ground=False, wear=0.5, note=f"tà vẹt gỗ trên cầu, sáu mét: 6 m of the open deck of a railway bridge: wooden sleepers on the stringers with their hook bolts, guard rails, the footboards between; the running rails are not in it; {RW_NOTE}")
def rw(A):
    rnd = random.Random(8)
    for i in range(12):
        z = 0.25 + i * 0.5
        plank = rnd.choice(("#4a3f35", "#54483c", "#433a33", "#5a5148"))
        A.add(box(2.2, 0.2, 0.22), plank, M(rnd.uniform(-0.02, 0.02), -0.246, z, ry=rnd.uniform(-0.01, 0.01)), bev=0.01, rough=0.95)
        for x in (-0.86, 0.86):
            A.add(cyl(0.016, 0.016, 0.05, 6), "rust", M(x, -0.135, z), rough=0.85)
            A.add(box(0.07, 0.01, 0.07), "rust", M(x, -0.142, z), rough=0.85)
    for x in (-0.3, 0.3):  # guard rails: their heads a little under the running rails'
        A.add(loft([[(x + a, y, z) for a, y in ((-0.05, -0.145), (0.05, -0.145), (0.05, -0.133), (0.009, -0.12), (0.009, -0.06), (0.028, -0.05), (0.028, -0.025), (-0.028, -0.025), (-0.028, -0.05), (-0.009, -0.06), (-0.009, -0.12), (-0.05, -0.133))] for z in (0.0, 3.0, 6.0)]), "rust", rough=0.8)
    for k in (-0.11, 0.11):
        for i in range(3):
            A.add(box(0.2, 0.04, 1.96), rnd.choice(("#6b5d4c", "#75675a", "#5f5447")), M(k, -0.126, 1.0 + 2 * i), bev=0.005, rough=0.95)


@asset("rw_walk", "railworks", ground=False, wear=0.35, note="đường bộ hành ngoài dàn cầu, sáu mét: 6 m of the footway outside the truss: brackets, chequered plates, a railing of three pipes 1.0 m high; sizes chosen after the photographs")
def rw(A):
    x0, x1 = RW_B / 2 + 0.24, RW_B / 2 + 1.05
    for z in (0.0, 2.0, 4.0):
        rw_i(A, (x0, -0.72, z + 0.1), (x1, -0.72, z + 0.1), 0.12, 0.16, (0, 0, 1))
        rw_bar(A, (x0, -1.1, z + 0.1), (x1 - 0.15, -0.8, z + 0.1), 0.06, 0.06, side=(0, 0, 1))
        A.add(box(0.06, 1.06, 0.06), RW_STEEL, M(x1 - 0.03, -0.12, z + 0.1), rough=0.55)
    for i in range(3):
        A.add(panel(x1 - x0, 0.012, 1.985, 0.5), "#8b9598", M((x0 + x1) / 2, -0.634, 1.0 + 2 * i), rough=0.6)
        for k in range(24):
            for j in range(k % 2, 9, 2):  # the plates' raised pattern
                A.add(box(0.045, 0.004, 0.012), "#9aa4a7", M(x0 + 0.06 + j * 0.085, -0.627, 2 * i + 0.06 + k * 0.081, ry=0.785 if k % 4 < 2 else -0.785), flat=True, rough=0.5)
    for y in (-0.3, 0.05, 0.4):
        A.add(sweep([(x1 - 0.03, y, z) for z in (0.0, 2.0, 4.0, 6.0)], 0.024, 8), RW_STEEL, rough=0.5)


@asset("rw_cap", "railworks", ground=False, wear=0.6, note="mũ trụ cầu đường sắt: The head of a pier under two truss ends: bearing blocks and a concrete cap, its top 1.3 m under the rails; sizes chosen")
def rw(A):
    for s in (-1, 1):
        for z in (-0.45, 0.45):
            A.add(box(0.85, 0.16, 0.7), CV_CONC, M(s * RW_B / 2, -1.29, z), bev=0.01, rough=0.93)
    A.add(panel(6.4, 0.7, 2.0), CV_CONC, M(0, -1.72, 0), rough=0.93)
    A.add(box(6.5, 0.08, 2.1), "#959187", M(0, -1.41, 0), bev=0.01, rough=0.93)


@asset("rw_pier", "railworks", ground=False, wear=0.6, note="thân trụ cầu đường sắt, một mét: 1 m of a pier's shaft, 5.8 x 1.5 m with round ends, stretched down to the ground or the bed; sizes chosen")
def rw(A):
    prof = [(2.15 + 0.75 * cos(-pi / 2 + pi * i / 8), 0.75 * sin(-pi / 2 + pi * i / 8)) for i in range(9)]
    prof += [(-x, -z) for x, z in prof]
    A.add(loft([[(x, y, z) for x, z in reversed(prof)] for y in (-1.0, -0.5, 0.0)]), CV_CONC, rough=0.93)


# the tunnel ----------------------------------------------------------------------------------------------------------
def rw_bore(d=0.0, y0=-0.5, n=16):
    """[A.4], d m outside of it: points (x, y) from the left foot over the vault to the right foot."""
    R = 2.2 + d
    L = [(-1.95 - d, y0), (-1.95 - d, 0.0), (-R, 1.5)]
    return L + [(-R * cos(pi * i / n), 2.8 + R * sin(pi * i / n)) for i in range(n + 1)] + [(-x, y) for x, y in reversed(L)]


def rw_near(d):
    """hole() for cv_rubble: a point inside the bore (d m outside its wall) goes to its edge."""
    def f(x, y):
        R = 2.2 + d
        if y > 2.8:
            r = math.hypot(x, y - 2.8)
            return (x, y) if r >= R else (x * R / max(r, 1e-6), 2.8 + (y - 2.8) * R / max(r, 1e-6))
        w = 1.95 + d + 0.25 * max(0.0, min(1.0, y / 1.5))
        return (x, y) if abs(x) >= w else (math.copysign(w, x or 1), y)
    return f


for _s in (True, False):
    @asset(f"rw_mouth{'_s' if _s else ''}", "railworks", wear=0.6, note=f"cửa hầm đường sắt, {'đá xây' if _s else 'bê tông'}: The mouth of a single-track railway tunnel for the 1000 mm gauge: headwall 9 x 7.3 m of {'stones in mortar, a ring of cut stones' if _s else 'concrete'}, coping, number plate (made up), gutter; free space by QCVN 08:2018/BGTVT, figure A.4; headwall chosen")
    def rw(A, stone=_s):
        W, H, T = 4.5, 6.8, 0.7
        P, face = rw_bore(0.02), "#8c887e" if stone else CV_CONC
        # the headwall round the bore: strips from the bore's edge to the wall's edge
        Q = []
        for x, y in P:
            k = min(W / abs(x) if abs(x) > 1e-6 else 1e9, (H - 2.0) / (y - 2.0) if y > 2.001 else 1e9)
            Q.append((x * k, 2.0 + (y - 2.0) * k) if y > 2.0 else (math.copysign(W, x), y))
        S = [[(*a, 0.0), (*b, 0.0), (*b, -T), (*a, -T)] for a, b in zip(P, Q)]
        A.add(loft(S), face, rough=0.93)
        for s in (-1, 1):  # the wall's upper corners
            q = max((b for b in Q if b[0] * s > 0 and b[1] < H - 1e-6), key=lambda b: b[1])
            r = min((b for b in Q if b[0] * s > 0 and b[1] >= H - 1e-6), key=lambda b: abs(W - abs(b[0])))
            if abs(abs(r[0]) - W) > 1e-3:
                tri = [(*q, 0.0), (s * W, H, 0.0), (*r, 0.0)]
                A.add(loft([[(x, y, -T) for x, y, _ in tri], tri]), face, rough=0.93)
        if stone:
            cv_rubble(A, -W, W, -0.5, H, 0.0, rw_near(0.52), seed=31, size=0.42)
            n = 19  # the ring: cut stones, the key one larger
            for i in range(n):
                a0, a1 = pi * i / n + 0.006, pi * (i + 1) / n - 0.006
                R1, z = (2.86, 0.13) if i == n // 2 else (2.7, 0.08)
                sec = lambda a: [(-r * cos(a), 2.8 + r * sin(a), q) for r, q in ((2.2, -0.2), (R1, -0.2), (R1, z), (2.2, z))]  # noqa: E731,B023
                A.add(loft([sec(a0), sec((a0 + a1) / 2), sec(a1)]), ("#9d978b", "#8f8a80", "#a39e93")[i % 3], bev=0.015, rough=0.92)
            for s in (-1, 1):
                for i in range(7):
                    y0, y1 = -0.45 + i * 0.4643 + 0.008, -0.45 + (i + 1) * 0.4643 - 0.008
                    e = 0.5 if i % 2 else 0.36
                    w = lambda y: 1.95 + 0.25 * max(0.0, min(1.0, y / 1.5))  # noqa: E731
                    A.add(loft([[(s * w(y), y, -0.2), (s * (w(y) + e), y, -0.2), (s * (w(y) + e), y, 0.08), (s * w(y), y, 0.08)] for y in (y0, y1)]), ("#8f8a80", "#9d978b", "#a39e93")[i % 3], bev=0.015, rough=0.92)
        else:
            A.add(loft([[(*a, -0.3), (*b, -0.3), (*b, 0.1), (*a, 0.1)] for a, b in zip(rw_bore(0.0), rw_bore(0.4))]), "#aaa69c", rough=0.92)
            for y in (1.2, 2.6, 4.0, 5.4):  # the formwork's boards
                for s in (-1, 1):
                    x = 2.75 if y < 4 else (1.95 if y > 5 else 2.62)
                    A.add(box(W - x, 0.012, 0.005), "#8b877d", M(s * (W + x) / 2, y, 0.001), rough=0.95)
        A.add(panel(2 * W + 0.3, 0.22, T + 0.36), CV_CONC, M(0, H + 0.11, -T / 2), rough=0.92)  # the coping, a parapet and the gutter behind it
        A.add(panel(2 * W + 0.1, 0.3, 0.3), face, M(0, H + 0.37, -0.12), rough=0.93)
        A.add(box(2 * W + 0.2, 0.07, 0.42), CV_CONC, M(0, H + 0.55, -0.12), bev=0.01, rough=0.92)
        A.add(box(1.9, 0.62, 0.06), "#d9d6cb", M(0, 6.2, 0.05), bev=0.012, rough=0.8)
        A.add(words("HẦM SỐ 88", 0.2, M(0, 6.33, 0.0815)), "#7d231d")  # (a made-up number and length)
        A.add(words("DÀI 188 M", 0.12, M(0, 6.05, 0.0815)), "#2a2a2a")
        for s in (-1, 1):  # what the hill's water leaves by
            A.add(cyl(0.06, 0.06, 0.24, 10), "#8d8a80", M(s * 3.9, 5.6, 0.08, rx=pi / 2), rough=0.8)
            A.add(cyl(0.048, 0.048, 0.242, 10), "#1d1c1a", M(s * 3.9, 5.6, 0.081, rx=pi / 2))


@asset("rw_bore", "railworks", ground=False, wear=0.7, note="vỏ hầm đường sắt, ba mét: 3 m of a railway tunnel's lining behind its mouth, from z = 0 back to -3: walls and vault blackened by smoke, gutters, a cable on its hooks; QCVN 08:2018/BGTVT, figure A.4")
def rw(A):
    a, b = rw_bore(0.0), rw_bore(0.35)
    n = len(a)
    for i in range(n - 1):
        m = (a[i][1] + a[i + 1][1]) / 2
        c = "#6a675f" if m < 1.5 else "#4f4d47" if m < 3.6 else "#33322f"
        A.add(loft([[(*a[i], z), (*b[i], z), (*b[i + 1], z), (*a[i + 1], z)] for z in (-3.0, -1.5, -0.01)]), c, rough=0.95)
    for s in (-1, 1):
        A.add(box(0.3, 0.06, 2.98), "#77746b", M(s * 1.79, -0.33, -1.5), bev=0.006, rough=0.93)  # the gutter's slabs
        A.add(box(0.05, 0.25, 2.98), "#6a675f", M(s * 1.63, -0.42, -1.5), rough=0.93)
    A.add(sweep([(-2.13, 2.3 - 0.05 * sin(pi * i / 6), -0.5 * i - 0.005) for i in range(7)], 0.02, 6), "#1d1c1a", rough=0.7)
    for z in (-0.02, -2.98):
        A.add(box(0.1, 0.03, 0.03), "rust", M(-2.15, 2.27, z), rough=0.85)


@asset("rw_niche", "railworks", ground=False, wear=0.7, note="hốc tránh tàu trong hầm: A refuge in a tunnel's wall, where who walks in it stands while a train goes by: 1.6 m wide, 2 m high, 0.7 m deep, whitewashed at its edge; sizes chosen")
def rw(A):
    N = 10  # an arch of half-circle over straight sides; the frame stands a hand out of the wall, the back is dark
    arc = [(-0.8, -0.3), (-0.8, 1.2)] + [(-0.8 * cos(pi * i / N), 1.2 + 0.8 * sin(pi * i / N)) for i in range(1, N)] + [(0.8, 1.2), (0.8, -0.3)]
    out = [(x * 1.18, y if y < 1.21 else 1.2 + (y - 1.2) * 1.18) for x, y in arc]
    A.add(loft([[(*p, -0.1), (*q, -0.1), (*q, 0.03), (*p, 0.03)] for p, q in zip(arc, out)]), "#c9c6bb", rough=0.9)
    A.add(loft([[(x, y, 0.012) for x, y in arc], [(x, y, 0.004) for x, y in arc]]), "#1f1e1c", rough=0.98)


def _rw_shapes(n):
    b, P = RW_B / 2, RW_P
    bx = lambda x0, y0, z0, x1, y1, z1: {"collide": "box", "half": [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], "at": [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]}  # noqa: E731

    def bar(s, y0, z0, y1, z1, w=0.22):  # a slanted bar as the hull of its two ends
        return {"collide": "hull", "points": [[s * b + e * w, y, z + d] for e in (-1, 1) for y, z in ((y0, z0), (y1, z1)) for d in (-w, w)]}
    if n in ("rw_bay", "rw_end"):
        o = [bx(s * b - 0.23, y - 0.22, z0, s * b + 0.23, y + 0.22, P) for s in (-1, 1) for y, z0 in ((RW_LO, 0), (RW_HI, 0 if n == "rw_bay" else P / 2))]
        return o + [bar(s, RW_LO, z, RW_HI, P / 2) for s in (-1, 1) for z in (0, P)] + [bx(-b, -1.19, -0.15, b, -0.35, 0.15), bx(-b, 5.2 if n == "rw_end" else 5.95, P / 2 - 0.3, b, 6.35, P / 2 + 0.15)]
    if n == "rw_deck":
        return [bx(-1.1, -0.35, 0, 1.1, -0.11, P)]
    if n == "rw_walk":
        return [bx(b + 0.24, -0.72, 0, b + 1.05, -0.62, P), bx(b + 0.98, -0.62, 0, b + 1.06, 0.43, P)]
    if n == "rw_cap":
        return [bx(-3.25, -2.07, -1.05, 3.25, -1.21, 1.05)]
    if n == "rw_pier":
        return [bx(-2.9, -1, -0.75, 2.9, 0, 0.75)]
    if n.startswith("rw_mouth"):
        return [bx(-4.5, -0.5, -0.7, -2.2, 6.8, 0.08), bx(2.2, -0.5, -0.7, 4.5, 6.8, 0.08), bx(-2.2, 5.0, -0.7, 2.2, 7.4, 0.13)]
    if n == "rw_bore":
        return [bx(s * 2.375 - 0.175, -0.5, -3, s * 2.375 + 0.175, 3.6, 0) for s in (-1, 1)] + [bx(-2.4, 5.0, -3, 2.4, 5.35, 0)]
    return []


PIECES.update({
    "rw_walk": [("rail", lambda x, y, z: x > RW_B / 2 + 0.95 and y > -0.2), ("plates", lambda x, y, z: y > -0.66), ("brackets", lambda *p: True)],
    "rw_deck": [("boards", lambda x, y, z: abs(x) < 0.25), ("guards", lambda x, y, z: 0.25 < abs(x) < 0.4), ("sleepers", lambda *p: True)],
})
for _n in [n for _, n, p, _ in REG if p == "railworks"]:
    LIFE[_n] = {"cls": "prop", "regions": None, "where": ["city", "town", "village"], "months": None, "hours": None, "weather": None, "group": [1, 1], "share": 0}  # (stands by rule, never drawn by lot)
    PROOF[_n] = {"part": _n[3:], "shapes": _rw_shapes(_n), **({"ref": [{"photo": p} for p in RW_TRUSS]} if _n in ("rw_bay", "rw_end", "rw_walk", "rw_deck") else {}), **({"pieces": f"pieces/{_n}.glb.gz"} if _n in PIECES else {})}
