# vnkit_d_iron.py: executed inside vnkit_d.py (needs the parts "rail" and "drain"). Pack "streetiron": what closes the drains of a
# street: two manhole covers, the gully's grating, the gully's mouth in the kerb, a concrete slab in a steel frame, and the covered
# channel along a pavement by the metre. x along the street, y = 0 the road's own surface, +z to the kerb.
# The game's road is not cut open: the irons stand 12 to 18 mm proud of it in a sloping mortar bed, and what is dark under a grating lies there.
#
# Sizes "[10333]" TCVN 10333-3 (clauses 5.2.1, 5.2.2, tables 1 and 2): round frame 600 clear, 705 outside; lid 643; relief 3-8 mm on
# 10-70 % of it; vent slots 18-32 mm wide, at most 170 long, 140 cm2 together; gap to the frame at most 6 mm; grating 300 x 800 (A15,
# B125) in a frame 400 x 900, openings 20-30 mm wide. Form of the grating: a photograph from Hanoi (Commons, "Nap cong, Royal City").
# Chosen, no source found: the square frame (0.86, the game's own size), slabs, the channel, the mouth in the kerb. Words: the trade's own, no maker.
import math
import random

MH_IRON, MH_WORN, MH_DARK, MH_BED = "#353433", "#4f4e4c", "#0f0f0e", "#605e59"
MH_CONC, MH_EDGE, MH_RUST = "#70706d", "#676764", "#30251f"
MH_SLABS = ("#6f6f6c", "#676764", "#777773", "#60605d")
MH_NOTE = "TCVN 10333-3"


def mh_bed(A, w, l, r=0.0, out=0.07, top=0.012):
    """The mortar round an iron, falling to the road, which lies LIFT (systems/iron.js, 2 cm) under 0: round it with radius r, or by w x l."""
    seg = 32 if r else 4
    ring = (lambda e, y: [((r + e) * math.cos(6.28319 * i / seg), y, (r + e) * math.sin(6.28319 * i / seg)) for i in range(seg)]) if r else (
        lambda e, y: [(s * (w / 2 + e), y, t * (l / 2 + e)) for s, t in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
    A.add(loft([ring(out, -0.05), ring(out, -0.021), ring(0.0005, top), ring(-0.004, top - 0.01)], caps=False), MH_BED, rough=0.95)


def mh_open(prof, seg=40):
    """[(r, y), ...] turned round y, no caps (lathe closes its ends with whole discs)."""
    return loft([[(r * math.cos(6.28319 * i / seg), y, r * math.sin(6.28319 * i / seg)) for i in range(seg)] for r, y in prof], caps=False)


def mh_lid(A, words_="THOÁT NƯỚC", y=0.012):
    """The round lid, 643 mm: rim, studs in rows, the plain band with the words, eight vent slots, two key holes, the hinge."""
    R = 0.3215
    A.add(cyl(R, R, 0.02, 40), MH_IRON, M(0, y - 0.01, 0), rough=0.62, metal=0.45)
    A.add(mh_open([(R - 0.022, y), (R - 0.02, y + 0.005), (R - 0.002, y + 0.005), (R, y)]), MH_WORN, rough=0.5, metal=0.5)
    p, slots = 0.038, [(a * s, b * t) for a, b in ((0.095, 0.209), (0.19, 0.133)) for s in (-1, 1) for t in (-1, 1)]
    for a, b in slots:
        A.add(box(0.07, 0.0012, 0.025), MH_DARK, M(a, y + 0.0006, b), rough=1.0)
    for s in (-1, 1):  # (the slots go on where the hinge and the key are: eight in all)
        for t in (-1, 1):
            A.add(box(0.07, 0.0012, 0.025), MH_DARK, M(s * 0.225, y + 0.0006, t * 0.019), rough=1.0)
    for i in range(-8, 9):
        for j in range(-8, 9):
            u, v = i * p, j * p
            if math.hypot(u, v) > R - 0.04 or abs(v) < 0.065 or (abs(u) < 0.06 and 0.05 < v < 0.11) or any(abs(u - a) < 0.05 and abs(v - b) < 0.028 for a, b in slots):
                continue
            A.add(loft([[(u + s * e, yy, v + t * e) for s, t in ((1, 1), (-1, 1), (-1, -1), (1, -1))] for e, yy in ((0.013, y), (0.0105, y + 0.005))]), MH_WORN, bev=0.0, rough=0.48, metal=0.5)
    for v in (-0.05, 0.05):
        A.add(box(0.53, 0.004, 0.006), MH_WORN, M(0, y + 0.002, v), bev=0.0, rough=0.5, metal=0.5)
    A.add(words(words_, 0.046, M(0, y + 0.003, 0, rx=-math.pi / 2)), MH_WORN, rough=0.45, metal=0.5)
    A.add(words("D400", 0.026, M(0, y + 0.003, 0.0, rx=-math.pi / 2) @ M(0, -0.08, 0)), MH_WORN, rough=0.45, metal=0.5)


def mh_ring(A, y=0.012):
    """The round seat: the 5 mm gap round the lid is dark."""
    A.add(mh_open([(0.32, y - 0.006), (0.3265, y - 0.006), (0.3265, y), (0.3525, y), (0.3525, -0.03)]), MH_IRON, rough=0.6, metal=0.45)
    A.add(mh_open([(0.3216, y + 0.0004), (0.3266, y + 0.0004)]), MH_DARK, rough=1.0)


@asset("mh_round", "streetiron", ground=False, note=f"nắp hố ga tròn bằng gang: A round cast-iron manhole cover, 705 mm over its frame, lid 643 mm with studs, vents and lettering, in a mortar bed; {MH_NOTE}")
def mh(A):
    mh_bed(A, 0, 0, 0.3525)
    mh_ring(A)
    mh_lid(A)


@asset("mh_cover", "streetiron", ground=False, note=f"nắp hố ga khung vuông nắp tròn: The same lid in a square frame, 860 mm; {MH_NOTE}; the frame's size chosen")
def mh(A):
    w, y = 0.86, 0.012
    mh_bed(A, w, w)
    seg, V, F = 40, [], []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        c, s = math.cos(a), math.sin(a)
        q = w / 2 / max(abs(c), abs(s))
        V += [(0.3525 * c, y, 0.3525 * s), (q * c, y, q * s), (q * c, -0.03, q * s)]
    for k in range(seg):
        a, b = 3 * k, 3 * ((k + 1) % seg)
        F += [(a, b, b + 1, a + 1), (a + 1, b + 1, b + 2, a + 2)]
    A.add((V, F), MH_IRON, rough=0.6, metal=0.45)
    for s in (-1, 1):
        for t in (-1, 1):  # (studs in the corners, and a bolt)
            for i, j in ((0.385, 0.385), (0.345, 0.385), (0.385, 0.345), (0.305, 0.385), (0.385, 0.305), (0.345, 0.345)):
                A.add(box(0.026, 0.005, 0.026), MH_WORN, M(s * i, y + 0.0025, t * j), rough=0.5, metal=0.5)
    mh_ring(A)
    mh_lid(A)


@asset("mh_inlet", "streetiron", ground=False, note=f"song chắn rác gang ở mép đường: The gully's grating against the kerb, 800 x 300 mm in a frame 900 x 400 mm, two rows of slots 25 mm wide; {MH_NOTE}, table 2; a photograph from Hanoi")
def mh(A):
    y, W, L, w, l = 0.016, 0.9, 0.4, 0.8, 0.3
    mh_bed(A, W, L, out=0.06, top=y)
    A.add(box(w, 0.002, l), MH_DARK, M(0, 0.003, 0), rough=1.0)
    for a, b, u, v in ((W, 0.047, 0, 0.1765), (W, 0.047, 0, -0.1765), (0.047, 0.306, 0.4265, 0), (0.047, 0.306, -0.4265, 0)):
        A.add(box(a, 0.046, b), MH_IRON, M(u, y - 0.023, v), rough=0.6, metal=0.45)
    n, q = 20, w / 20  # (20 slots a row, 25 mm, and 15 mm of iron between)
    for v, b in ((-0.1395, 0.021), (0.0, 0.022), (0.1395, 0.021)):
        A.add(box(w - 0.006, 0.013, b), MH_WORN, M(0, y - 0.0065, v), rough=0.5, metal=0.5)
    for i in range(n + 1):
        t = 0.0075 if i in (0, n) else 0.015
        x = max(-w / 2 + 0.003 + t / 2, min(w / 2 - 0.003 - t / 2, -w / 2 + i * q))
        A.add(box(t, 0.012, l - 0.02), MH_WORN, M(x, y - 0.0066, 0), rough=0.5, metal=0.5)
    for s in (-1, 1):  # (hinge pins)
        A.add(rod((s * 0.34 - 0.035, y, -0.151), (s * 0.34 + 0.035, y, -0.151), 0.008, 8), MH_IRON, rough=0.6, metal=0.45)


@asset("mh_mouth", "streetiron", wear=0.5, ground=False, note="miệng thu nước hàm ếch ở bó vỉa: The gully's mouth in the kerb, a concrete surround 1 m long lying in the sloping face of the kerb (0.14 m up over 0.25 m), with a dark opening of 0.7 x 0.17 m behind three bars; sizes chosen, no source found")
def mh(A):
    k, L = M(0, 0, 0, rx=-math.atan2(0.14, 0.25)), 0.287  # (z runs up the kerb's face, y stands off it)
    for s in (-1, 1):
        A.add(box(0.15, 0.06, L), MH_CONC, k @ M(s * 0.425, 0.0, L / 2), rough=0.92)
    A.add(box(0.7, 0.06, 0.067), MH_CONC, k @ M(0, 0.0, L - 0.0335), rough=0.92)
    A.add(box(0.7, 0.04, 0.05), MH_EDGE, k @ M(0, -0.005, 0.025), rough=0.95)
    A.add(box(0.7, 0.03, 0.17), MH_DARK, k @ M(0, 0.007, 0.135), rough=1.0)  # (over the kerb as the game draws it, which stands up to 2 cm off this plane)
    for x in (-0.175, 0.0, 0.175):
        A.add(rod((x, 0.025, 0.045), (x, 0.025, 0.225), 0.008, 8), MH_RUST, k)


def mh_ears(A, x, z, y, turn=0.0):
    """A lifting eye of bent bar lying in its hollow."""
    k = M(x, y, z, ry=turn)
    A.add(cyl(0.045, 0.045, 0.0012, 16), "#5d5a53", k @ M(0, 0.0004, 0), rough=1.0)
    A.add(sweep([(-0.03, 0.002, -0.02), (-0.03, 0.006, 0.012), (0.0, 0.007, 0.03), (0.03, 0.006, 0.012), (0.03, 0.002, -0.02)], 0.006, 6), MH_RUST, k)


@asset("mh_slab", "streetiron", wear=0.55, ground=False, note="tấm đan bê tông khung thép trên hố ga: A concrete slab 0.7 m square in a steel angle frame, with two lifting eyes; the size the game's own, no source found")
def mh(A):
    y, w = 0.014, 0.7
    mh_bed(A, w, w, top=y)
    A.add(panel(0.672, 0.04, 0.672), MH_CONC, M(0, y - 0.02, 0), rough=0.93)
    for s in (-1, 1):
        A.add(box(w, 0.044, 0.008), MH_RUST, M(0, y - 0.02, s * 0.346))
        A.add(box(0.008, 0.044, w - 0.016), MH_RUST, M(s * 0.346, y - 0.02, 0))
        mh_ears(A, s * 0.18, 0, y)


def mh_plank(A, x, w, l, y, seed, k=None, chip=0):
    """One slab of the channel, w along it, l across, its edges arrised, half-round finger holes at two sides; chip: a broken corner."""
    r = random.Random(seed)
    P = [(-w / 2, -l / 2), (-0.03, -l / 2), (-0.02, -l / 2 + 0.03), (0.02, -l / 2 + 0.03), (0.03, -l / 2), (w / 2, -l / 2), (w / 2, l / 2), (0.03, l / 2), (0.02, l / 2 - 0.03), (-0.02, l / 2 - 0.03), (-0.03, l / 2), (-w / 2, l / 2)]
    if chip:
        P[6:7] = [(w / 2, l / 2 - 0.13), (w / 2 - 0.05, l / 2 - 0.1), (w / 2 - 0.06, l / 2 - 0.04), (w / 2 - 0.12, l / 2)]
    g = 0.005
    ins = lambda a: a - math.copysign(g, a)
    A.add(loft([[(a, -0.07, b) for a, b in P], [(a, -g, b) for a, b in P], [(ins(a), 0.0, ins(b)) for a, b in P]] + [[(a * e, 0.0, b * e) for a, b in P] for e in (0.86, 0.6, 0.3)]), MH_SLABS[r.randrange(4)],
          M(x, y, 0) @ (k or M(0, 0, 0)), bev=0.0, rough=0.93, flat=True)  # (flat: the narrow arris would bend the light over the whole slab; the rings within: the dirt baked at its edge ends a few cm in, or every slab looked like a cushion)


def mh_walls(A, y):
    for s in (-1, 1):
        A.add(panel(1.0, 0.09, 0.1), MH_EDGE, M(0.5, y - 0.045, s * 0.306), rough=0.93)
        A.add(loft([[(x, y - 0.001, s * 0.355), (x, -0.021, s * 0.42), (x, -0.05, s * 0.355)][::s] for x in (0.0, 0.5, 1.0)]), MH_BED, bev=0.0, rough=0.95, flat=True)  # (mortar down to the road)
    A.add(box(1.0, 0.002, 0.52), MH_DARK, M(0.5, y - 0.018, 0), rough=1.0)


@asset("mh_ditch", "streetiron", wear=0.55, ground=False, note="rãnh thoát nước có tấm đan, một mét: 1 m of the covered channel along a pavement: two concrete edges, two slabs 0.49 x 0.5 m with finger holes; 0.71 m wide; sizes chosen, no source found")
def mh(A):
    y = 0.004
    mh_walls(A, y)
    mh_plank(A, 0.25, 0.488, 0.5, y, 1)
    mh_plank(A, 0.75, 0.488, 0.5, y - 0.002, 4)


@asset("mh_ditch_old", "streetiron", wear=0.55, ground=False, note="rãnh có tấm đan cũ, sứt góc: The same metre grown old: a slab with a broken corner, one rocking a finger's breadth out of line, grass in the joint; sizes chosen, no source found")
def mh(A):
    y = 0.004
    mh_walls(A, y)
    mh_plank(A, 0.25, 0.485, 0.5, y, 2, chip=1)
    mh_plank(A, 0.75, 0.483, 0.5, y + 0.004, 6, M(0, 0, 0, rx=0.016, ry=0.01))
    r = random.Random(3)
    for i in range(26):
        x, z = 0.5 + r.uniform(-0.008, 0.008), r.uniform(-0.25, 0.25)
        h, t = r.uniform(0.03, 0.075), r.uniform(0, 6.28)
        c, s = math.cos(t), math.sin(t)
        A.add(loft([[(x + 0.003 * math.cos(q), y - 0.02, z + 0.003 * math.sin(q)) for q in (0, 2.1, 4.2)], [(x + c * h * 0.4 + 0.0006 * math.cos(q), y + h, z + s * h * 0.4 + 0.0006 * math.sin(q)) for q in (0, 2.1, 4.2)]]), ("#5d7a34", "#6f8a3c", "#8a8f4a")[i % 3], bev=0.0, rough=0.9)


@asset("mh_ditch_grate", "streetiron", wear=0.55, ground=False, note="rãnh có tấm song thép, một mét: 1 m of the channel under a steel grating of flat bars, where water runs in; sizes chosen, no source found")
def mh(A):
    y = 0.004
    mh_walls(A, y)
    for s in (-1, 1):
        A.add(box(0.99, 0.018, 0.02), MH_RUST, M(0.5, y - 0.009, s * 0.243))
        A.add(box(0.99, 0.012, 0.01), MH_RUST, M(0.5, y - 0.008, s * 0.08))
    for i in range(26):
        A.add(box(0.008, 0.016, 0.47), MH_RUST, M(0.0175 + i * 0.0386, y - 0.0085, 0))


for _n in [n for _, n, p, _ in REG if p == "streetiron"]:
    _w, _h, _l, _x, _z = {"mh_round": (0.705, 0.02, 0.705, 0, 0), "mh_cover": (0.86, 0.02, 0.86, 0, 0), "mh_slab": (0.7, 0.02, 0.7, 0, 0), "mh_inlet": (0.9, 0.02, 0.4, 0, 0),
                          "mh_mouth": (1.0, 0.16, 0.27, 0, 0.13)}.get(_n, (1.0, 0.03, 0.712, 0.5, 0))
    LIFE[_n] = {"cls": "prop", "regions": None, "where": ["city", "town", "village"] if "ditch" in _n else ["city", "town"], "months": None, "hours": None, "weather": None, "group": [1, 1], "share": 0}
    PROOF[_n] = {"part": _n[3:], "shapes": [{"collide": "box", "half": [_w / 2, _h / 2, _l / 2], "at": [_x, _h / 2, _z]}]}
