# Tháp Bút (Pen Tower, 1865) on Núi Độc Tôn, by the Hồ Hoàn Kiếm shore — executed by vnkit_lm.py (frame, materials).
#
# Measured: OpenStreetMap node 5857310193 (Tháp Bút, height 12 m, artwork by Nguyễn Văn Siêu, 1865, inscription
# 寫青天 'Tả Thanh Thiên', concrete/stone) and way 1580455261 (the mound's outline: a 10.3 m circle; the row's x, y is
# its centre) with building:part 1580455262 (the tower's foot, 2.1 m across); vi.wikipedia "Đền Ngọc Sơn" (read
# 2026-11-30): a stone tower on the hill Ngọc Bội (formerly Độc Tôn) whose top is a writing brush standing upright,
# with the three characters 'Tả Thanh Thiên' (write on the blue sky) carved on its body.
# Drawn, not measured: the mound's height (3 m) and rocks, the five tiers' split of the 9 m above it (a 1.9 m
# pedestal-wide square foot tapering to 1.0 m), the cornices, the brush tip (1.7 m), the inscription panel's place
# (east face, third tier) and the shrubs.
# Visual reference: https://commons.wikimedia.org/wiki/Category:Pen_Tower_(Hanoi) (and the OSM node's photos)
@landmark("lma_thapbut", "hn", "Tháp Bút", note="Pen Tower: five-tier stone tower with a brush tip on its rock mound",
          ao_r=2.0, night="flood")
def lma_thapbut(A, L):
    import random as _r
    rnd = _r.Random(5)
    stone = mat_add("thapbut_stone", "#9d9a8f", 0.9, 0.0)
    weather = mat_add("thapbut_weather", "#6c6a62", 0.95, 0.0)
    rock = "stone_dark"
    # the mound (Núi Độc Tôn): a rocky cone filling the OSM circle, rocks and shrubs on it
    R = 5.15
    A.add(lathe([(R, -0.2), (R * 0.97, 0.5), (R * 0.8, 1.4), (R * 0.55, 2.3), (R * 0.36, 2.9), (0, 3.05)], 16), "moss")
    for k in range(26):
        a = k * 2.399
        t = rnd.uniform(0.15, 0.95)
        r = R * (0.97 - 0.6 * t)
        y = 0.4 + 2.5 * t
        s = rnd.uniform(0.45, 0.85) * (1.2 - 0.5 * t)
        A.add(ico(s, 1), rnd.choice((rock, "stone_grey", weather)),
              M(sin(a) * r, y, cos(a) * r, rnd.uniform(0, 3), a, 0, 1, rnd.uniform(0.6, 0.9), 1))
    for k in range(14):
        a = k * 0.45 + 0.4
        r = R * rnd.uniform(0.5, 0.85)
        A.add(sphere(rnd.uniform(0.45, 0.75), 7, 4), rnd.choice(("leaf", "leaf_dark")),
              M(sin(a) * r, 3.35 - r * 0.42, cos(a) * r, 0, 0, 0, 1, 0.7, 1))
    # the tower: a square foot, five tapering tiers with cornices, the brush tip
    y = 3.0
    A.add(box(1.9, 0.9, 1.9), weather, M(0, y + 0.45, 0), bev=0.04)
    A.add(box(2.1, 0.12, 2.1), stone, M(0, y + 0.96, 0))
    y += 1.02
    w0, w1, H = 1.55, 1.0, 5.8
    for k in range(5):
        a, b = w0 + (w1 - w0) * k / 5, w0 + (w1 - w0) * (k + 1) / 5
        h = H / 5
        A.add(loft([[(-a / 2, y, -a / 2), (a / 2, y, -a / 2), (a / 2, y, a / 2), (-a / 2, y, a / 2)],
                    [(-b / 2, y + h, -b / 2), (b / 2, y + h, -b / 2), (b / 2, y + h, b / 2), (-b / 2, y + h, b / 2)]]),
              stone if k else weather)
        if k == 2:  # the inscription 寫青天, carved down the east face
            A.add(box(0.06, h * 0.8, a * 0.42), weather, M(a / 2 - 0.01, y + h / 2, 0))
            for j in range(3):
                A.add(box(0.07, 0.22, 0.22), "dark_opening", M(a / 2, y + h * 0.25 + j * h * 0.25, 0))
        y += h
        A.add(box(b + 0.28, 0.1, b + 0.28), stone, M(0, y + 0.05, 0))
        y += 0.1
    # the brush tip (ngọn bút): a collar, the swelling bristles and the point
    A.add(lathe([(0.5, 0), (0.42, 0.18), (0.48, 0.3), (0.56, 0.6), (0.5, 1.0), (0.3, 1.4), (0.08, 1.7), (0, 1.75)], 12),
          stone, M(0, y, 0))
