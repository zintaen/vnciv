# Tháp Rùa (Turtle Tower, 1886) on Đảo Rùa, Hồ Hoàn Kiếm — executed by vnkit_lm.py (frame and materials: its docstring).
#
# Measured: vi.wikipedia "Tháp Rùa" (read 2026-11-30): rectangular plan of four levels on a 0.8 m base; level 1 is
# 6.28 × 4.54 m with three pointed ('Gothic') arches on the long east and west faces and two on the north and south;
# level 2 is 4.80 × 3.64 m, the same arches smaller; level 3 is 2.97 × 1.90 m with one round window of 0.68 m on the
# east face; the top is a 2 m square belvedere; 8.8 m from the islet to the top; balustrades on the first two levels'
# tops; four curved corner ridges rising to the middle of the roof. OpenStreetMap way 178995269 (outline 4.55 × 6.29 m,
# long side north–south) and its building:part ways 1088847118–122 place the levels; way 9566428 is the islet
# (Đảo Rùa, 22 × 27 m), drawn here because the scene's lake has no islands cut out.
# Drawn, not measured: each level's height (the OSM part heights 3.1 / 5.16 / 6.6 / 7.37 m, stretched to the published
# 8.8 m in the proportions of Commons photos), the arch sizes, the red frieze bands, the roof's sweep and corner
# dragons, the islet's height above the water (0.45 m) and the floodlights on it.
# Visual reference: https://commons.wikimedia.org/wiki/File:DGJ_1873B_-_Turtle_Tower,_Sword_Lake,_Hanoi_(3530561565).jpg
@landmark("lma_thaprua", "hn", "Q1134533", note="Turtle Tower: four-level tower with pointed arches on its islet",
          ao_r=1.6, night="flood")
def lma_thaprua(A, L):
    wall = mat_add("thaprua_plaster", "#d3caaf", 0.9, 0.0)  # weathered grey-ochre lime plaster
    stain = mat_add("thaprua_stain", "#968e78", 0.95, 0.0)  # rain streaks under the cornices, the damp base
    moss = mat_add("thaprua_moss", "#6f7650", 0.95, 0.0)  # moss and damp on the lower storey
    import random as _r
    rnd = _r.Random(23)

    def plate(w, h, m, col):  # one face on a wall (a stain, a moss patch): 4 corners, no box
        A.add(([(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, h, 0), (-w / 2, h, 0)], [(0, 1, 2, 3)]), col, m)

    def streaks(w, d, y, n, hmax, col):
        """Dark streaks hanging from height y on the four faces of a w × d level."""
        for ry, off, span in ((0, d / 2, w), (pi / 2, w / 2, d), (pi, d / 2, w), (-pi / 2, w / 2, d)):
            for k in range(n):
                h = rnd.uniform(0.25, hmax)
                plate(rnd.uniform(0.12, 0.35), h, M(0, 0, 0, 0, ry, 0) @ M(rnd.uniform(-0.45, 0.45) * span, y - h, off + 0.012), col)
    band = mat_add("thaprua_band", "#8a3a2a", 0.85, 0.0)  # the red frieze panels
    roof = mat_add("thaprua_roof", "#6b6658", 0.8, 0.0)
    dark = "dark_opening"
    isle = [(x, y) for x, y in pts([c for p in ISLE_RUA for c in p], L)]
    # the islet: a low stone edge, grass on top
    extrude(A, isle, -0.4, 0.75, mat_add("thaprua_edge_stone", "#8c887d", 0.9, 0.0))
    cx = sum(p[0] for p in isle) / len(isle)
    cy = sum(p[1] for p in isle) / len(isle)
    extrude(A, [(cx + (x - cx) * 0.96, cy + (y - cy) * 0.96) for x, y in isle], 0.35, 0.12, mat_add("thaprua_grass", "#879050", 0.95, 0.0))
    xs, ys = [p[0] for p in isle], [p[1] for p in isle]
    A.site = ("OSM way/9566428", max(max(xs) - min(xs), max(ys) - min(ys)))
    y0 = 0.47

    def pointed(w, h, z0, z1, col, m):
        """A pointed (two-centred) arch opening w wide, h tall, as a slab from z0 to z1 in front of the wall."""
        spring = h - w * 0.75
        P = [(-w / 2, 0), (w / 2, 0), (w / 2, spring)]
        for k in range(1, 6):  # right arc, centred at the left jamb (equilateral arch)
            a = k / 6 * pi / 3
            P.append((-w / 2 + w * cos(a), spring + w * sin(a) * 0.75 / 0.866))
        P.append((0, h))
        P += [(-x, y) for x, y in reversed(P[2:-1])]
        A.add(loft([[(x, y, z0) for x, y in P], [(x, y, z1) for x, y in P]]), col, m)

    def level(w, d, ya, yb, arches_ew, arches_ns, fill, col=wall, lower=None):
        """A level: w (east–west) × d (north–south) from ya to yb, pointed arches on its faces (fill: arch width as
        a share of each bay)."""
        A.add(box(w, yb - ya, d), col, M(0, (ya + yb) / 2, 0), bev=0.03)
        if lower:  # the damp band low on the walls
            A.add(box(w + 0.02, lower, d + 0.02), moss, M(0, ya + lower / 2, 0))
        for face, n, span in (("e", arches_ew, d), ("w", arches_ew, d), ("n", arches_ns, w), ("s", arches_ns, w)):
            ry = {"s": 0, "e": pi / 2, "n": pi, "w": -pi / 2}[face]
            off = (w if face in "ew" else d) / 2
            for k in range(n):
                u = (k - (n - 1) / 2) * span / n
                aw = span / n * fill
                h = (yb - ya) * 0.78
                m = M(0, 0, 0, 0, ry, 0) @ M(u, ya + 0.12, off)
                pointed(aw + 0.26, h + 0.18, -0.02, 0.06, wall, m @ M(0, -0.05, 0))  # the moulding round it
                pointed(aw, h, -0.05, 0.1, dark, m)

    def ledge(w, d, y, red=True):
        """Cornice on a level's top, with the red frieze under it."""
        if red:
            A.add(box(w + 0.03, 0.32, d + 0.03), band, M(0, y - 0.34, 0))
        A.add(box(w + 0.36, 0.18, d + 0.36), wall, M(0, y + 0.09, 0), bev=0.02)

    def balustrade(w, d, y, h=0.55):
        for sx, sz, L_, rot in ((0, d / 2, w, 0), (0, -d / 2, w, 0), (w / 2, 0, d, pi / 2), (-w / 2, 0, d, pi / 2)):
            m = M(sx, y, sz, 0, rot, 0)
            A.add(box(L_, 0.1, 0.16), wall, m @ M(0, h - 0.05, 0))
            n = max(3, int(L_ / 0.35))
            for k in range(n):
                A.add(box(0.08, h - 0.1, 0.08), wall, m @ M(-L_ / 2 + (k + 0.5) * L_ / n, (h - 0.1) / 2, 0))
            for e in (-1, 1):
                A.add(box(0.2, h + 0.08, 0.2), wall, m @ M(e * L_ / 2, (h + 0.08) / 2, 0))

    # base (0.8 m) and level 1 (6.28 N–S × 4.54 E–W)
    A.add(box(4.54 + 0.5, 0.8, 6.28 + 0.5), stain, M(0, y0 + 0.4, 0), bev=0.04)
    y1 = y0 + 0.8
    t1 = y1 + 2.6
    level(4.54, 6.28, y1, t1, 3, 2, 0.55, lower=0.9)
    ledge(4.54, 6.28, t1)
    streaks(4.54, 6.28, t1 - 0.36, 5, 1.4, stain)
    streaks(4.54, 6.28, y1 + 0.9, 4, 0.7, moss)  # moss creeping up from the damp band
    balustrade(4.54 + 0.2, 6.28 + 0.2, t1 + 0.18)
    # level 2 (3.64 × 4.80)
    y2 = t1 + 0.18
    t2 = y2 + 1.85
    level(3.64, 4.8, y2, t2, 3, 2, 0.5)
    ledge(3.64, 4.8, t2)
    streaks(3.64, 4.8, t2 - 0.36, 4, 1.0, stain)
    balustrade(3.64 + 0.2, 4.8 + 0.2, t2 + 0.18, 0.45)
    # level 3 (1.90 × 2.97): the round window on the east face, an arched one north and south
    y3 = t2 + 0.18
    t3 = y3 + 1.25
    A.add(box(1.9, t3 - y3, 2.97), wall, M(0, (y3 + t3) / 2, 0), bev=0.03)
    for sx in (-1, 1):  # corner pilasters
        for sz in (-1, 1):
            A.add(box(0.22, t3 - y3, 0.22), wall, M(sx * 0.95, (y3 + t3) / 2, sz * 1.48))
    A.add(cyl(0.34, 0.34, 0.1, 14), dark, M(0.96, y3 + 0.7, 0, 0, 0, pi / 2))
    A.add(cyl(0.44, 0.44, 0.06, 14), band, M(0.95, y3 + 0.7, 0, 0, 0, pi / 2))
    for sz in (-1, 1):
        A.add(box(0.5, 0.65, 0.1), dark, M(0, y3 + 0.55, sz * 1.49))
        A.add(cyl(0.25, 0.25, 0.1, 8, pi / 8), dark, M(0, y3 + 0.88, sz * 1.49, pi / 2, 0, 0))
    A.add(box(2.2, 0.14, 3.25), wall, M(0, t3 + 0.07, 0))
    # the belvedere (2 m square): an opening on each face, then the curved roof with upturned corners
    y4 = t3 + 0.14
    t4 = y4 + 0.75
    for sx in (-1, 1):
        for sz in (-1, 1):
            A.add(box(0.3, t4 - y4, 0.3), wall, M(sx * 0.85, (y4 + t4) / 2, sz * 0.85))
    A.add(box(1.6, t4 - y4, 1.6), wall, M(0, (y4 + t4) / 2, 0))
    for k in range(4):
        pointed(0.42, 0.6, 0.78, 0.84, dark, M(0, 0, 0, 0, k * pi / 2, 0) @ M(0, y4 + 0.06, 0))
    A.add(box(2.1, 0.12, 2.1), wall, M(0, t4 + 0.06, 0))
    r0, r1, h = 1.45, 0.25, 0.55  # the roof: a concave four-sided sweep, corners lifted
    secs = []
    for k in range(5):
        t = k / 4
        r = r0 + (r1 - r0) * t
        yy = t4 + 0.12 + h * t ** 1.4
        lift = 0.28 * (1 - t) ** 2
        ring_ = []
        for s in range(4):
            a = s * pi / 2
            for q in range(3):
                u = -1 + q * 2 / 3
                cxp, czp = r * cos(a) - u * r * sin(a), r * sin(a) + u * r * cos(a)
                ring_.append((cxp, yy + lift * abs(u) ** 2.5 * (1.0 if q == 0 else 0.4), czp))
        secs.append(ring_)
    A.add(loft(secs), roof)
    top = t4 + 0.12 + h
    A.add(lathe([(0.28, 0), (0.18, 0.15), (0.12, 0.35), (0, 0.42)], 8), wall, M(0, top, 0))
    for k in range(4):  # the dragons on the corners: a curl rising toward the middle
        a = pi / 4 + k * pi / 2
        c, s_ = cos(a), sin(a)
        path = [(c * r, t4 + y, s_ * r) for r, y in ((2.0, 0.3), (1.75, 0.45), (1.5, 0.58), (1.3, 0.74), (1.18, 0.92),
                                                      (1.24, 1.05))]
        A.add(sweep(path, [0.1, 0.1, 0.09, 0.09, 0.08, 0.05], 6), wall)
    # floodlights on the islet (it is lit at night)
    for k in range(8):
        a = k * pi / 4 + 0.3
        A.add(box(0.35, 0.3, 0.3), "iron_dark", M(sin(a) * 5.5, 0.62, cos(a) * 7.5, -0.5, a, 0))


ISLE_RUA = [(-23.74, -126.17), (-27.09, -128.19), (-28.43, -131.07), (-28.79, -147.32), (-27.01, -151.38),
            (-22.66, -152.52), (-10.83, -151.8), (-8.42, -150.54), (-6.63, -147.7), (-6.81, -131.77), (-9.05, -128.1),
            (-13.48, -126.25), (-16.63, -126.23), (-17.63, -128.34), (-18.64, -128.98), (-19.55, -128.25),
            (-20.26, -126.2)]  # OSM way 9566428 (Đảo Rùa) in scene metres (x east, y north)
