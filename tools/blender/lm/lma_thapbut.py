# Tháp Bút (Pen Tower, 1865) on Núi Độc Tôn, by the Hồ Hoàn Kiếm shore — executed by vnkit_lm.py (frame, materials).
#
# Measured: OpenStreetMap node 5857310193 (Tháp Bút, height 12 m, artwork by Nguyễn Văn Siêu, 1865, inscription
# 寫青天 'Tả Thanh Thiên', concrete/stone) and way 1580455261 (the mound's outline: a 10.3 m circle; the row's x, y is
# its centre) with building:part 1580455262 (the tower's foot, 2.1 m across); vi.wikipedia "Đền Ngọc Sơn" (read
# 2026-11-30): a stone tower on the hill Ngọc Bội (formerly Độc Tôn) whose top is a writing brush standing upright,
# with the three characters 'Tả Thanh Thiên' (write on the blue sky) carved on its body.
# The compound round it is OSM way 1220021897 (x 63–108): paved, walled on the lake side, entered from the street
# by a gate of two pillars with couplets and wing walls (Commons 'Gate of the temple of the Jade Mountain').
# Drawn, not measured: the mound's height (3 m) and rocks, the five tiers' split of the 9 m above it (a 1.9 m
# pedestal-wide square foot tapering to 1.0 m), the cornices, the brush tip (1.7 m), the inscription panel's place
# (east face, third tier), the shrubs, the lake-side wall (0.9 m) and the street gate's size (5.6 m pillars).
# Visual reference: https://commons.wikimedia.org/wiki/File:Gate_of_the_temple_of_the_Jade_Mountain.jpg (the mound's
# dark laid stones and the street gate)
@landmark("lma_thapbut", "hn", "Tháp Bút", note="Pen Tower: five-tier stone tower with a brush tip on its rock mound",
          ao_r=2.0, night="flood")
def lma_thapbut(A, L):
    import random as _r
    rnd = _r.Random(5)
    stone = mat_add("thapbut_stone", "#9d9a8f", 0.85, 0.0, "stone")
    weather = mat_add("thapbut_weather", "#6c6a62", 0.92, 0.0, "stone")
    rock = mat_add("thapbut_rock", "#4f4d49", 0.95, 0.0, "stone")  # the mound's dark laid stones
    pave = mat_add("thapbut_paving_brick", "#cbb0a2", 0.84, 0.0, "paving")  # Bát Tràng brick paving (trim tinted)
    wallc = mat_add("thapbut_wall_plaster", "#8e8b84", 0.90, 0.0, "plaster")  # weathered lime-washed walls and gate pillars
    da_ong_trim = mat_add("thapbut_da_ong", "#82746c", 0.92, 0.0, "brick")  # dark laterite stone base
    # the compound (OSM way 1220021897, the forecourt from the street gate to the Đài Nghiên gate): its paving, the
    # low walls on the lake side, the street gate's two pillars and wings; the scene's block for it is dropped
    cp = pts([c for q in COMPOUND_TB for c in q], L)
    A.hide = [cp]
    xs, ys = [q[0] for q in cp], [q[1] for q in cp]
    A.site = ("OSM way/1220021897", max(max(xs) - min(xs), max(ys) - min(ys)))
    A.add_trim(prism(to3(cp), 0.22, -0.1), pave, "gach_bat_trang", sheet="heritage")
    for (x0, y0), (x1, y1) in zip(cp[:12], cp[1:13]):  # the lake side (south and east, up to the street gate)
        if x0 > 104 - L["x"]:
            continue
        ln = hypot(x1 - x0, y1 - y0)
        m = M((x0 + x1) / 2, 0, -(y0 + y1) / 2, 0, atan2(y1 - y0, x1 - x0), 0)
        A.add_trim(box(ln + 0.15, 0.9, 0.3), wallc, "vua_voi_reu", m @ M(0, 0.55, 0), sheet="heritage")
        A.add_trim(box(ln + 0.25, 0.1, 0.45), stone, "be_da_cham", m @ M(0, 1.05, 0), sheet="heritage")
    gx = 107.3 - L["x"]
    for gy, wing in ((174.6, (171.8, 174.0)), (181.6, (182.2, 184.4))):  # the street gate (east)
        z = -(gy - L["y"])
        A.add_trim(box(1.0, 5.6, 1.0), wallc, "vua_voi_reu", M(gx, 2.9, z), bev=0.05, sheet="heritage")
        A.add_trim(box(1.25, 0.25, 1.25), stone, "be_da_cham", M(gx, 5.8, z), sheet="heritage")
        A.add(lathe([(0.45, 0), (0.5, 0.4), (0.25, 0.9), (0, 1.2)], 16), wallc, M(gx, 5.92, z))
        for f in (1, -1):  # the couplet boards on the pillar's two faces
            A.add(([(-0.16, 0, 0), (0.16, 0, 0), (0.16, 2.6, 0), (-0.16, 2.6, 0)], [(0, 1, 2, 3)]), "white",
                  M(gx + f * 0.51, 2.0, z, 0, f * pi / 2, 0))
        w0, w1 = wing
        zc, wl = -((w0 + w1) / 2 - L["y"]), w1 - w0
        A.add_trim(box(0.5, 2.8, wl), wallc, "vua_voi_reu", M(gx, 1.4, zc), sheet="heritage")
        A.add_trim(box(0.7, 0.2, wl + 0.2), stone, "be_da_cham", M(gx, 2.9, zc), sheet="heritage")
        A.add(([(-wl * 0.35, 0, 0), (wl * 0.35, 0, 0), (wl * 0.35, 1.3, 0), (-wl * 0.35, 1.3, 0)], [(0, 1, 2, 3)]),
              "white", M(gx + 0.26, 0.5, zc, 0, pi / 2, 0))  # the 福 / 祿 panel
        A.add(box(0.04, 0.8, 0.8), "flag_red", M(gx + 0.28, 1.15, zc))
    # the mound (Núi Độc Tôn): a rocky cone filling the OSM circle, rocks and shrubs on it
    R = 5.15
    A.add_trim(lathe([(R, -0.2), (R * 0.97, 0.5), (R * 0.8, 1.4), (R * 0.55, 2.3), (R * 0.36, 2.9), (0, 3.05)], 16),
               da_ong_trim, "da_ong", sheet="heritage")
    for k in range(26):
        a = k * 2.399
        t = rnd.uniform(0.15, 0.95)
        r = R * (0.97 - 0.6 * t)
        y = 0.4 + 2.5 * t
        s = rnd.uniform(0.45, 0.85) * (1.2 - 0.5 * t)
        A.add(ico(s, 1), rnd.choice((rock, rock, weather)),
              M(sin(a) * r, y, cos(a) * r, rnd.uniform(0, 3), a, 0, 1, rnd.uniform(0.6, 0.9), 1))
    for k in range(8):
        a = k * 0.8 + 0.4
        r = R * rnd.uniform(0.5, 0.85)
        A.add(sphere(rnd.uniform(0.45, 0.75), 16, 10), rnd.choice(("leaf", "leaf_dark")),
              M(sin(a) * r, 3.35 - r * 0.42, cos(a) * r, 0, 0, 0, 1, 0.7, 1))
    # the tower: a square foot, five tapering tiers with cornices, the brush tip
    y = 3.0
    A.add_trim(box(1.9, 0.9, 1.9), weather, "be_da_cham", M(0, y + 0.45, 0), bev=0.04, sheet="heritage")
    A.add_trim(box(2.1, 0.12, 2.1), stone, "be_da_cham", M(0, y + 0.96, 0), sheet="heritage")
    y += 1.02
    w0, w1, H = 1.55, 1.0, 5.8
    for k in range(5):
        a, b = w0 + (w1 - w0) * k / 5, w0 + (w1 - w0) * (k + 1) / 5
        h = H / 5
        A.add_trim(loft([[(-a / 2, y, -a / 2), (a / 2, y, -a / 2), (a / 2, y, a / 2), (-a / 2, y, a / 2)],
                         [(-b / 2, y + h, -b / 2), (b / 2, y + h, -b / 2), (b / 2, y + h, b / 2), (-b / 2, y + h, b / 2)]]),
                   stone if k else weather, "vua_voi_reu", sheet="heritage")
        if k == 2:  # the inscription 寫青天, framed stele tablet with recessed character grooves
            A.add_trim(box(0.08, h * 0.82, a * 0.46), stone, "be_da_cham", M(a / 2 + 0.01, y + h / 2, 0), sheet="heritage")
            A.add_trim(box(0.08, h * 0.74, a * 0.36), weather, "be_da_cham", M(a / 2 + 0.02, y + h / 2, 0), sheet="heritage")
            for j in range(3):
                A.add(box(0.04, 0.18, 0.18), "dark_opening", M(a / 2 + 0.05, y + h * 0.25 + j * h * 0.25, 0))
        y += h
        A.add_trim(box(b + 0.28, 0.1, b + 0.28), stone, "be_da_cham", M(0, y + 0.05, 0), sheet="heritage")
        y += 0.1
    # the brush tip (ngọn bút): a collar, the swelling bristles and the point
    A.add(lathe([(0.5, 0), (0.42, 0.18), (0.48, 0.3), (0.56, 0.6), (0.5, 1.0), (0.3, 1.4), (0.08, 1.7), (0, 1.75)], 20),
          stone, M(0, y, 0))


COMPOUND_TB = [(68.22, 175.79), (72.71, 174.53), (80.11, 171.62), (83.89, 168.32), (88.85, 164.06), (92.48, 161.93),
               (96.25, 161.22), (99.48, 162.09), (101.92, 164.61), (104.76, 168.86), (107.76, 173.71), (107.94, 179.17),
               (108.1, 183.91), (63.5, 186.11), (63.17, 181.39), (62.99, 177.06)]  # OSM way 1220021897, scene metres
