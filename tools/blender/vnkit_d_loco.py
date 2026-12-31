# vnkit_d_loco.py: executed inside vnkit_d.py, after vnkit_d_rail.py (its words, rod, _box). Pack "railway": the diesel
# locomotive in front of the coaches (pack "culture-rail", train_se). After class D19E, first body (2001-2004, angular):
# 16.892 m over the couplers, 2.9 m wide, 3.9 m high, wheels of 1 m, six axles on metre gauge (Wikipedia, D19E); all else
# read off photographs on Wikimedia Commons. The class and number on it are made up. Origin on the rail's head, front +z.
LC_NUMBER = "D20K-707"
LC_B, LC_BD, LC_WH, LC_RD, LC_GOLD = "#2f7fb5", "#1f6ea6", "#e9e6dc", "#c0272d", "#d9b25a"
LC_LW = 1.45  # half the body's width

# (y, half width, face's z, the corner's cut), and the colours of the band up to the next one: sides, corners, faces
LC_RINGS = ((1.16, 1.42, 8.06, 0.10), (1.60, 1.45, 8.08, 0.10), (1.82, 1.45, 8.08, 0.12), (1.95, 1.45, 8.14, 0.14),
          (2.36, 1.45, 8.10, 0.16), (2.67, 1.44, 8.00, 0.167), (2.99, 1.43, 7.90, 0.173), (3.30, 1.42, 7.80, 0.18), (3.46, 1.34, 7.70, 0.20))
LC_BANDS = ((LC_RD, LC_RD, LC_RD), (LC_WH, LC_WH, LC_WH), (LC_B, LC_BD, LC_BD), (LC_B, LC_B, LC_B), (LC_B, LC_B, LC_WH), (LC_B, LC_B, LC_WH), (LC_B, LC_B, LC_WH), (LC_WH, LC_B, LC_WH))


def loco_ring(y, w, f, c):
    return [(w, y, c - f), (w, y, f - c), (w - c, y, f), (c - w, y, f), (-w, y, f - c), (-w, y, c - f), (c - w, y, -f), (w - c, y, -f)]


def loco_plate(cx, cy, w, h, r=0.05, z=0.0, d=0.02, n=3):
    """A plate with round corners in the plane z, d thick."""
    P = []
    for sx, sy, t0 in ((1, 1, 0), (-1, 1, pi / 2), (-1, -1, pi), (1, -1, 3 * pi / 2)):
        for k in range(n + 1):
            t = t0 + k * pi / 2 / n
            P.append((cx + sx * (w / 2 - r) + r * cos(t), cy + sy * (h / 2 - r) + r * sin(t)))
    return loft([[(x, y, z - d / 2) for x, y in P], [(x, y, z + d / 2) for x, y in P]])


def loco_louvre(A, m, w, h, n):
    """Slats leaning out in a frame; m puts its middle on the wall, facing +z."""
    A.add(box(w, h, 0.012), "#15181b", m @ M(0, 0, -0.002))
    for s in (-1, 1):
        A.add(box(0.03, h + 0.06, 0.03), LC_B, m @ M(s * (w / 2 + 0.015), 0, 0.008))
        A.add(box(w, 0.03, 0.03), LC_B, m @ M(0, s * (h / 2 + 0.015), 0.008))
    for i in range(n):
        A.add(box(w, 0.006, h / n * 0.95), LC_B, m @ M(0, h / 2 - (i + 0.5) * h / n, 0.012, rx=0.95))


def loco_bogie3(A, z):
    """Three axles 1.7 m apart (assumed), a frame outside the wheels with springs, axle boxes, brakes and sand pipes."""
    R = 0.5
    wheel = [(0.0, -0.05), (R + 0.027, -0.05), (R + 0.027, -0.022), (R, -0.015), (R - 0.008, 0.07), (R - 0.07, 0.07), (R - 0.1, 0.03), (0.14, 0.03), (0.12, 0.09), (0.0, 0.09)]
    spring = [(0.075, 0.0)] + [(0.075 - 0.02 * (i % 2), 0.028 * i) for i in range(1, 9)] + [(0.075, 0.25)]
    for dz in (-1.7, 0.0, 1.7):
        for s in (1, -1):
            A.add(lathe(wheel, 28), "steel_dark", M(s * 0.535, R, z + dz, rz=s * pi / 2))
            A.add(box(0.2, 0.3, 0.34), CAST, M(s * 0.86, R, z + dz), bev=0.03)
            A.add(lathe([(0.12, 0.0), (0.12, 0.05), (0.09, 0.08), (0.0, 0.08)], 12), GREY, M(s * 0.96, R, z + dz, rz=-s * pi / 2), rough=0.6)
            for k in (-1, 1):
                A.add(lathe(spring, 10), "steel_dark", M(s * 0.87, R + 0.04, z + dz + k * 0.27))
                A.add(box(0.07, 0.26, 0.05), "rust", M(s * 0.535, R - 0.05, z + dz + k * (R + 0.05), rx=-k * 0.12))  # brake blocks
        A.add(cyl(0.09, 0.09, 0.98, 12), "steel_dark", M(0, R, z + dz, rz=pi / 2))
        A.add(box(0.7, 0.55, 0.75), CAST, M(0, R + 0.02, z + dz + 0.42), bev=0.08)  # its motor
    side = ((-2.3, 0.62, 0.8), (-2.0, 0.76, 0.98), (-1.2, 0.76, 0.98), (-0.95, 0.66, 0.98), (-0.7, 0.76, 0.98),
            (0.7, 0.76, 0.98), (0.95, 0.66, 0.98), (1.2, 0.76, 0.98), (2.0, 0.76, 0.98), (2.3, 0.62, 0.8))
    for s in (1, -1):
        a, b = s * 0.87 - 0.06, s * 0.87 + 0.06
        A.add(loft([[(a, y0, z + d), (b, y0, z + d), (b, y1, z + d), (a, y1, z + d)] for d, y0, y1 in side]), CAST, rough=0.7)
        A.add(rod((s * 0.99, 0.72, z - 0.75), (s * 0.99, 0.98, z - 0.1), 0.045, 10), GREY)  # a damper
        A.add(cyl(0.11, 0.11, 0.3, 12), CAST, M(s * 1.0, 0.86, z + 0.85, rx=pi / 2))  # brake cylinder
        for k in (-1, 1):
            A.add(rod((s * 0.6, 0.55, z + k * 2.42), (s * 0.55, 0.1, z + k * 2.3), 0.018, 6), "rust")  # sand
            A.add(box(0.85, 0.14, 0.3), CAST, M(s * 0.43, 0.9, z + k * 0.85))


def loco_face(A, m):
    """One end, facing +z."""
    w = m @ M(0, 2.36, 8.10, rx=-math.atan2(0.30, 0.94))  # the plane of the windscreens, y up along it
    f = m @ M(0, 2.155, 8.122)  # the panel below them
    for s in (-1, 1):
        A.add(loco_plate(s * 0.62, 0.5, 1.04, 0.72, 0.1, 0.004, 0.024), "rubber", w)
        A.add(loco_plate(s * 0.62, 0.5, 0.94, 0.62, 0.07, 0.012, 0.014), "glass", w)
        A.add(rod((s * 0.3, 0.1, 0.04), (s * 0.62, 0.36, 0.036), 0.008, 6), "plastic_black", w)  # the wiper
        A.add(rod((s * 0.42, 0.33, 0.032), (s * 0.84, 0.4, 0.032), 0.007, 6), "rubber", w)
        A.add(cyl(0.025, 0.025, 0.05, 8), "plastic_black", w @ M(s * 0.3, 0.1, 0.02, rx=pi / 2))
        for x, glass in ((1.08, "glass_lamp"), (0.84, "lens_red")):
            A.add(lathe([(0.11, 0.0), (0.11, 0.02), (0.085, 0.03), (0.085, 0.0)], 18), "chrome", f @ M(s * x, 0, 0.0, rx=pi / 2))
            A.add(lathe([(0.085, 0.0), (0.068, 0.014), (0.0, 0.026)], 16), glass, f @ M(s * x, 0, 0.008, rx=pi / 2))
    A.add(box(0.74, 0.22, 0.016), "#c79b3a", f @ M(0, 0, 0.004), rough=0.4, metal=0.5)
    A.add(box(0.7, 0.18, 0.01), "#203a33", f @ M(0, 0, 0.009))
    A.add(words(LC_NUMBER, 0.125, f @ M(0, 0, 0.0155), 0.92), LC_GOLD, rough=0.4)
    A.add(rod((-0.95, 0.27, 0.05), (0.95, 0.27, 0.05), 0.012, 8), LC_WH, f)
    for x in (-0.95, -0.32, 0.32, 0.95):
        A.add(rod((x, 0.27, 0.05), (x, 0.27, -0.02), 0.01, 6), LC_WH, f)
    # on the roof's edge: the great lamp in its box, two round lamps, two horns
    A.add(box(0.44, 0.42, 0.5), LC_WH, m @ M(0, 3.68, 7.46), bev=0.03)
    A.add(lathe([(0.19, 0.0), (0.19, 0.03), (0.165, 0.04), (0.165, 0.0)], 22), "steel_dark", m @ M(0, 3.69, 7.71, rx=pi / 2))
    A.add(lathe([(0.165, 0.0), (0.12, 0.02), (0.0, 0.036)], 20), "glass_lamp", m @ M(0, 3.69, 7.715, rx=pi / 2))
    for s in (-1, 1):
        A.add(lathe([(0.0, -0.12), (0.06, -0.12), (0.105, -0.05), (0.105, 0.03), (0.09, 0.04), (0.09, 0.0)], 16), CAST, m @ M(s * 0.86, 3.58, 7.72, rx=pi / 2))
        A.add(lathe([(0.09, 0.0), (0.0, 0.03)], 14), "glass_lamp", m @ M(s * 0.86, 3.58, 7.73, rx=pi / 2))
        A.add(cyl(0.02, 0.02, 0.2, 8), CAST, m @ M(s * 0.86, 3.48, 7.62))
        A.add(lathe([(0.02, 0.0), (0.024, 0.2), (0.04, 0.3), (0.075, 0.36), (0.07, 0.36), (0.0, 0.3)], 14), "#7d6a62", m @ M(s * 0.42, 3.7, 7.38, rx=pi / 2))
        A.add(box(0.04, 0.12, 0.05), "steel_dark", m @ M(s * 0.42, 3.63, 7.46))
    # below the frame: the beam, the guard, rails to hold on to, the coupler, the air hoses, steps
    A.add(loft([[(-1.36, y, 7.3), (1.36, y, 7.3), (1.36, y, z), (1.26, y, z + 0.07), (-1.26, y, z + 0.07), (-1.36, y, z)] for y, z in ((0.74, 7.96), (1.16, 7.99))]), LC_BD, m)
    A.add(loft([[(-1.36, y, 7.5), (1.36, y, 7.5), (1.36, y, z), (0.0, y, z + b), (-1.36, y, z)] for y, z, b in ((0.2, 7.92, 0.2), (0.74, 7.96, 0.07))]), LC_RD, m)
    A.add(box(0.9, 0.34, 0.12), LC_BD, m @ M(0, 0.98, 8.08), bev=0.02)
    A.add(box(0.24, 0.26, 0.3), CAST, m @ M(0, 0.86, 8.14), bev=0.03)
    A.add(box(0.36, 0.34, 0.16), CAST, m @ M(-0.03, 0.87, 8.32), bev=0.04)
    A.add(box(0.12, 0.3, 0.14), CAST, m @ M(0.12, 0.87, 8.375), bev=0.03)
    A.add(rod((0.0, 1.05, 8.3), (0.0, 1.3, 8.12), 0.014, 6), "steel_dark", m)
    for s in (-1, 1):
        A.add(sweep([(s * 0.3, 1.73, 8.07), (s * 0.3, 1.73, 8.15), (s * 1.12, 1.73, 8.15), (s * 1.12, 1.73, 8.07)], 0.014, 8), "chrome", m)
        A.add(sweep([(s * 0.42, 1.52, 8.06), (s * 0.42, 1.52, 8.16), (s * 1.18, 1.5, 8.16), (s * 1.2, 1.36, 8.16), (s * 1.2, 1.0, 8.16), (s * 1.2, 0.98, 8.04)], 0.016, 8), LC_RD, m)
        A.add(cyl(0.035, 0.035, 0.08, 10), LC_RD, m @ M(s * 0.52, 0.82, 8.1, rx=pi / 2))
        A.add(sweep([(s * 0.52, 0.82, 8.12), (s * 0.5, 0.72, 8.2), (s * 0.34, 0.5, 8.24), (s * 0.12, 0.46, 8.26)], 0.024, 8), "rubber", m)
        A.add(box(0.5, 0.03, 0.2), "steel_dark", m @ M(s * 1.08, 0.27, 8.02))


def loco_cab_side(A, q, s):
    """The wall beside a cab, q facing out: its window, the door between two rails, steps, the number."""
    at = lambda z: -s * z  # noqa: E731  (m before the middle → across this wall)
    A.add(loco_plate(at(7.35), 2.86, 0.62, 0.74, 0.05, 0.0, 0.03), "rubber", q)
    A.add(loco_plate(at(7.35), 2.86, 0.54, 0.66, 0.03, 0.008, 0.024), "glass", q)
    A.add(box(0.02, 0.68, 0.03), "alu", q @ M(at(7.35), 2.86, 0.012))
    A.add(loco_plate(at(6.55), 2.42, 0.66, 1.78, 0.05, 0.0, 0.016), "#17242e", q)
    A.add(loco_plate(at(6.55), 2.42, 0.62, 1.74, 0.04, 0.006, 0.016), LC_B, q)
    A.add(loco_plate(at(6.55), 2.9, 0.4, 0.5, 0.05, 0.012, 0.016), "glass", q)
    A.add(box(0.12, 0.02, 0.03), "chrome", q @ M(at(6.77), 2.25, 0.03))
    for z in (6.14, 6.96):
        A.add(sweep([(at(z), 1.72, 0.0), (at(z), 1.72, 0.06), (at(z), 3.1, 0.06), (at(z), 3.1, 0.0)], 0.016, 8), CAST, q)
    for y, d in ((0.42, 0.1), (0.78, 0.04)):
        A.add(box(0.56, 0.03, 0.2), "steel_dark", q @ M(at(6.55), y, -d))
    for z in (6.28, 6.82):
        A.add(box(0.03, 0.8, 0.02), "steel_dark", q @ M(at(z), 0.75, -0.06))
    A.add(box(0.62, 0.2, 0.012), "#c79b3a", q @ M(at(7.4), 2.2, 0.004), rough=0.4, metal=0.5)
    A.add(box(0.58, 0.16, 0.008), "#203a33", q @ M(at(7.4), 2.2, 0.008))
    A.add(words(LC_NUMBER, 0.1, q @ M(at(7.4), 2.2, 0.0135), 0.92), LC_GOLD, rough=0.4)
    A.add(box(0.16, 0.12, 0.01), "#17242e", q @ M(at(6.0), 1.38, 0.0))


@asset("train_loco", "railway", wear=0.5, ground=False,
       note="đầu máy diesel khổ một mét kéo tàu khách: a six-axle diesel locomotive for metre gauge after class D19E (first, "
            "angular body): 16.892 m over the couplers, 2.9 m wide, 3.9 m high, wheels of 1 m (Wikipedia); a cab at either "
            "end; blue, white and red; the class and number painted on it are made up; the axles' distance and what hangs "
            "under the floor read off photographs; origin on the rail's head, front toward +z")
def train_loco(A):
    for k, cols in enumerate(LC_BANDS):
        a, b = loco_ring(*LC_RINGS[k]), loco_ring(*LC_RINGS[k + 1])
        for col in dict.fromkeys(cols):
            V, F = [], []
            for i in range(8):
                j, kind = (i + 1) % 8, (0, 1, 2, 1)[i % 4]
                n = (36, 1, 5)[kind]  # (long faces divided: the baked shade stays where it falls)
                for q in range(n if cols[kind] == col else 0):
                    at = lambda r, t, i=i, j=j: tuple(r[i][c] + (r[j][c] - r[i][c]) * t for c in range(3))  # noqa: E731
                    F.append(tuple(range(len(V), len(V) + 4)))
                    V += [at(a, q / n), at(b, q / n), at(b, (q + 1) / n), at(a, (q + 1) / n)]
            A.add((V, F), col, rough=0.38)
    A.add(loft([loco_ring(*r) for r in (LC_RINGS[-1], (3.62, 1.02, 7.5, 0.2), (3.7, 0.55, 7.2, 0.2))]), "#7d8f9c", rough=0.6)
    for z in (-4.4, -3.0, 3.6):  # the roof's fans
        A.add(cyl(0.5, 0.5, 0.05, 24), "steel_dark", M(0, 3.72, z))
        A.add(cyl(0.44, 0.44, 0.012, 24), "#1c1e20", M(0, 3.75, z))
        for i in range(4):
            A.add(box(0.9, 0.014, 0.02), "galv", M(0, 3.76 + 0.003 * i, z, ry=i * pi / 4))
    A.add(box(0.8, 0.12, 0.5), "steel_dark", M(0, 3.75, 1.2), bev=0.02)  # exhaust
    A.add(box(0.5, 0.02, 0.24), "#0e0f10", M(0, 3.815, 1.2))
    A.add(box(2.78, 0.1, 15.4), CAST, M(0, 1.13, 0))
    for m in (M(), M(ry=pi)):
        loco_face(A, m)
        for s in (-1, 1):
            loco_cab_side(A, m @ M(s * LC_LW, 0, 0, ry=s * pi / 2), s)
    for s in (-1, 1):  # the engine room's walls
        q = M(s * LC_LW, 0, 0, ry=s * pi / 2)
        A.add(rod((s * 1.38, 3.44, -7.2), (s * 1.38, 3.44, 7.2), 0.018, 6), "steel_dark")  # the rain strip
        for z in (4.95, 4.15, -4.15, -4.95):
            loco_louvre(A, q @ M(-s * z, 2.6), 0.66, 1.3, 16)
        for z in (5.72, 3.35, 0.35, -0.6, -3.35, -5.72):
            A.add(loco_plate(-s * z, 2.95, 0.4, 0.56, 0.08, 0.0, 0.026), "rubber", q)
            A.add(loco_plate(-s * z, 2.95, 0.33, 0.49, 0.06, 0.008, 0.02), "glass", q)
        for z in (1.75, 1.45, -1.75):
            A.add(loco_plate(-s * z, 3.02, 0.24, 0.22, 0.03, 0.0, 0.02), "#17242e", q)
        for z in (3.3, 2.2, -2.2, -3.3):
            loco_louvre(A, q @ M(-s * z, 2.05), 0.14, 0.36, 6)
        A.add(words("ĐƯỜNG SẮT", 0.26, q @ M(0.0, 2.3, 0.004), 0.95), "#d9c48a", rough=0.45)
        for z in (5.0, 2.4, -2.4, -5.0):
            A.add(cyl(0.05, 0.05, 0.012, 12), LC_WH, q @ M(-s * z, 1.38, 0.0, rx=pi / 2))
    for z in (-4.9, 4.9):
        loco_bogie3(A, z)
    # under the floor between the bogies: the fuel tank with the batteries' lockers, air vessels, pipes
    A.add(loft([[(-1.1, 0.4, z), (1.1, 0.4, z), (1.32, 0.62, z), (1.32, 1.1, z), (-1.32, 1.1, z), (-1.32, 0.62, z)] for z in (-1.35, 1.35)]), CAST, rough=0.7)
    for s in (-1, 1):
        for i in range(4):
            A.add(box(0.02, 0.4, 0.56), "#33363a", M(s * 1.325, 0.86, -1.0 + i * 0.665), bev=0.006)
            A.add(box(0.02, 0.05, 0.1), "galv", M(s * 1.34, 0.98, -1.0 + i * 0.665))
        A.add(cyl(0.06, 0.06, 0.05, 12), LC_RD, M(s * 1.335, 0.7, 1.28, rz=pi / 2))
        for z in (-1.75, 1.75):
            A.add(lathe([(0.0, -0.28), (0.1, -0.27), (0.16, -0.2), (0.16, 0.2), (0.1, 0.27), (0.0, 0.28)], 14), GREY, M(s * 1.05, 0.84, z, rx=pi / 2), rough=0.6)
        A.add(rod((s * 1.2, 1.05, -7.0), (s * 1.2, 1.05, 7.0), 0.02, 6), "steel_dark")


LIFE["train_loco"] = {"cls": "vehicle", "regions": None, "where": ["city", "town", "village"], "months": None, "hours": None, "weather": None, "group": [1, 1], "share": 0}
PROOF["train_loco"] = {
    "part": "loco", "measured": {"size": [2.9, 3.9, 16.892], "src": "https://en.wikipedia.org/wiki/D19E"},
    "ref": [{"photo": "https://commons.wikimedia.org/wiki/File:" + p} for p in ("D19E-905_(SIK_03-054979).jpg", "D19E-937_at_Binh_Thuan_Stn.JPG", "Vietnam_Railways_D19E_-_936.jpg")],
    "shapes": [_box(-1.45, 1.1, -8.1, 1.45, 3.46, 8.1), _box(-1.0, 3.46, -7.5, 1.0, 3.9, 7.5), _box(-1.36, 0.2, 7.3, 1.36, 1.1, 8.1), _box(-1.36, 0.2, -8.1, 1.36, 1.1, -7.3),
               _box(-1.05, 0.1, 2.5, 1.05, 1.1, 7.3), _box(-1.05, 0.1, -7.3, 1.05, 1.1, -2.5), _box(-1.32, 0.4, -1.95, 1.32, 1.1, 1.95)]}
