# Đền Ngọc Sơn (Temple of the Jade Mountain) on Đảo Ngọc, Hồ Hoàn Kiếm — executed by vnkit_lm.py (frame, materials).
#
# Measured: OpenStreetMap way 178995262 (the temple's outline, 24 × 26 m, turned to face bearing 171.6°: south, toward
# the lake and Đình Trấn Ba; height 12 m, red pyramidal roofs), way 39168425 (Đảo Ngọc, the islet, 44 × 55 m; drawn
# here because the scene's lake has no islands cut out) and way 9566542 (Cầu Thê Húc, which lands on the islet's east
# shore at 10.2, 186.0). vi.wikipedia "Đền Ngọc Sơn" (read 2026-11-30): the main temple is two buildings joined, the
# gate on the islet is Đắc Nguyệt lâu (a two-storey gate tower) under an old banyan; Đình Trấn Ba stands south (a
# pavilion drawn here, OSM way 178995271, its scene block dropped).
# Drawn, not measured: the three halls inside the outline (front hall, joining hall, rear sanctuary with the outline's
# north bump), wall and eave heights (4 m walls on a 0.6 m stone platform, ridges 8–10 m under the OSM 12 m), the curved
# roofs' sweep, the ridge dragons, the doors and columns, the gate tower's size (6 × 4 m, 9 m), the islet's height
# (0.5 m above the water), the trees, the white balustrade of the south shore and the gate's ornaments.
# Visual reference: https://commons.wikimedia.org/wiki/File:Hanoi_-_Ngoc_Son_Temple.jpg (the islet from the lake),
# https://commons.wikimedia.org/wiki/File:C%E1%BB%95ng_%C4%91%E1%BB%81n_Ng%E1%BB%8Dc_S%C6%A1n.jpg and
# https://commons.wikimedia.org/wiki/File:Entrance_to_Den_Ngoc_Son_(25397100067).jpg (Đắc Nguyệt lâu).


def ns_roof(A, w, l, h, col, m, over=0.9, lift=0.55, ridge=None, orn=True):
    """A Vietnamese hipped roof: eaves w × l (+over) at y 0, ridge along x at height h, concave planes, eave line
    sweeping up to the four corners (đao), a ridge beam with curled ends and a 'two dragons and the moon' crest."""
    rl = max(0.5, w - l * 0.7)
    secs = []
    us = (-1, -0.6, -0.25, 0.1, 0.45, 0.8)
    for k in range(6):
        t = k / 5
        ex = (w / 2 + over) * (1 - t) + rl / 2 * t
        ez = (l / 2 + over) * (1 - t) + 0.12 * t
        yy = h * t ** 1.7
        ring_ = []
        for side in range(4):
            sx, sz = ((1, 1), (1, -1), (-1, -1), (-1, 1))[side]
            for u in us:  # from the corner (sx·ex, sz·ez) along the side
                if side % 2 == 0:
                    px, pz = sx * ex, sz * ez * -u
                else:
                    px, pz = sx * ex * -u, sz * ez
                ring_.append((px, yy + lift * (1 - t) ** 1.5 * abs(u) ** 4, pz))
        secs.append(ring_)
    under = [(x * 0.97, y - 0.22, z * 0.97) for x, y, z in secs[0]]
    A.add(loft([under] + secs), col, m)
    rc = ridge or col
    A.add(box(rl + 0.6, 0.45, 0.42), rc, m @ M(0, h + 0.1, 0))
    for s in (-1, 1):  # the ridge's curled ends
        path = [(s * (rl / 2 + 0.3 + 0.12 * j), h + 0.25 + 0.18 * j + 0.03 * j * j, 0) for j in range(5)]
        path.append((s * (rl / 2 + 0.55), h + 1.25, 0))
        A.add(sweep(path, [0.22, 0.2, 0.17, 0.14, 0.11, 0.06], 4), rc, m)
    for cx in (1, -1):  # the corner hooks (đao)
        for cz in (1, -1):
            ex, ez = w / 2 + over, l / 2 + over
            path = [(cx * ex * (1 - 0.06 * j), lift + 0.07 * j * j, cz * ez * (1 - 0.06 * j)) for j in range(4)]
            A.add(sweep(path, [0.14, 0.12, 0.09, 0.05], 4), rc, m)
    if orn:  # the crest: a disc (the moon / pearl) between two dragons
        A.add(cyl(0.45, 0.45, 0.12, 10), "gilt", m @ M(0, h + 0.85, 0, pi / 2, 0, 0))
        for s in (-1, 1):
            d = [(s * (0.7 + 0.5 * j), h + 0.45 + 0.25 * sin(j * 2.2), 0) for j in range(5)]
            A.add(sweep(d, [0.1, 0.14, 0.13, 0.11, 0.07], 4), rc, m)


def ns_canopy(A, rnd, x, z, r, h, cols=("ngocson_leaf", "ngocson_leaf_dark", "leaf_dark")):
    """A broad old tree: a short trunk under a wide, low canopy of a few leaf masses (x, z in the model frame)."""
    mat_add("ngocson_leaf", "#4f7a3a", 0.9, 0.0)
    mat_add("ngocson_leaf_dark", "#38592c", 0.9, 0.0)
    A.add(cyl(0.18 + r * 0.05, 0.3 + r * 0.06, h * 0.55, 5), "bark", M(x, h * 0.27, z))
    A.add(sphere(r, 7, 4), cols[1], M(x, h * 0.62, z, 0, rnd.uniform(0, 3), 0, 1, 0.55, 1))
    for k in range(3):
        a = k * 2.1 + rnd.uniform(0, 0.8)
        rr = r * rnd.uniform(0.55, 0.7)
        A.add(sphere(rr, 6, 4), rnd.choice(cols), M(x + sin(a) * r * 0.5, h * 0.66 + rnd.uniform(0, r * 0.3),
                                                    z + cos(a) * r * 0.5, 0, a, 0, 1, 0.75, 1))


@landmark("lma_ngocson", "hn", "Q3517494", note="Ngoc Son Temple: three halls with curved roofs, Đắc Nguyệt gate, on its islet",
          ao_r=3.0, night="flood")
def lma_ngocson(A, L):
    import random as _r
    rnd = _r.Random(17)
    ochre = mat_add("ngocson_ochre", "#d8b46a", 0.85, 0.0)  # the yellow-washed walls
    roof = mat_add("ngocson_tile", "#5a3a2e", 0.75, 0.0)  # old dark-brown mũi hài tiles
    red = "lacquer_red"
    isle = pts([c for p in ISLE_NGOC for c in p], L)
    extrude(A, isle, -0.4, 0.8, "stone_dark")
    cx = sum(p[0] for p in isle) / len(isle)
    cy = sum(p[1] for p in isle) / len(isle)
    extrude(A, [(cx + (x - cx) * 0.965, cy + (y - cy) * 0.965) for x, y in isle], 0.4, 0.1, "grass")
    bal = mat_add("ngocson_balustrade_stucco", "#e4e0d4", 0.8, 0.0)
    for (x0, y0), (x1, y1) in zip(isle, isle[1:] + isle[:1]):  # the white balustrade round the south shore (Trấn Ba)
        if y0 > 166 - L["y"] or y1 > 166 - L["y"]:
            continue
        ln = hypot(x1 - x0, y1 - y0)
        m = M((x0 + x1) / 2 + (cx - (x0 + x1) / 2) * 0.03, 0, -((y0 + y1) / 2 + (cy - (y0 + y1) / 2) * 0.03), 0,
              atan2(y1 - y0, x1 - x0), 0)
        A.add(box(ln, 0.55, 0.22), bal, m @ M(0, 0.77, 0))
        A.add(box(ln + 0.1, 0.1, 0.32), bal, m @ M(0, 1.1, 0))
        for k in range(int(ln / 2.2) + 1):
            A.add(box(0.3, 0.8, 0.3), bal, m @ M(-ln / 2 + k * ln / max(1, int(ln / 2.2)), 0.9, 0))
    xs, ys = [p[0] for p in isle], [p[1] for p in isle]
    A.site = ("OSM way/39168425", max(max(xs) - min(xs), max(ys) - min(ys)))
    g = 0.5  # the islet's top
    F = frame(radians(L["axis"][0]), 0, 0, g)  # the temple: front (+z) faces bearing 171.6° (south)
    A.front = radians(L["axis"][0])
    # paved court round the temple and the platform (outline 24 × 19 m body, bumps front and back)
    A.add(box(27, 0.08, 30), "paving", F @ M(0, 0.04, -0.5))
    A.add(box(24.0, 0.6, 19.0), "stone_grey", F @ M(-0.1, 0.3, -0.1))
    A.add(box(12.6, 0.6, 2.9), "stone_grey", F @ M(0, 0.3, 10.7))  # the front porch
    A.add(box(7.7, 0.6, 4.1), "stone_grey", F @ M(-0.2, 0.3, -11.4))  # the rear sanctuary bump
    p = 0.6

    def hall(w, l, z, wall_h, roof_h, tiers=1, x=0.0, doors=True):
        A.add(box(w - 1.4, wall_h, l - 1.4), ochre, F @ M(x, p + wall_h / 2, z), bev=0.04)
        if doors:  # the front: red lacquered door panels between red columns, under the eave
            n = max(3, int(w / 3.2))
            for k in range(n + 1):
                u = -w / 2 + 0.5 + k * (w - 1.0) / n
                A.add(cyl(0.17, 0.19, wall_h + 0.3, 8), red, F @ M(x + u, p + (wall_h + 0.3) / 2, z + l / 2 - 0.25))
            for k in range(n):
                u = -w / 2 + 0.5 + (k + 0.5) * (w - 1.0) / n
                A.add(box((w - 1.0) / n - 0.5, wall_h - 0.5, 0.12), red, F @ M(x + u, p + (wall_h - 0.5) / 2, z + l / 2 - 0.68))
                A.add(box((w - 1.0) / n - 0.9, 0.35, 0.14), "gilt", F @ M(x + u, p + wall_h - 0.75, z + l / 2 - 0.66))
        A.add(box(w - 0.6, 0.25, l - 0.6), "wood_dark", F @ M(x, p + wall_h + 0.1, z))  # the beam plate
        if tiers == 2:  # a raised upper roof over a short clerestory
            ns_roof(A, w, l, roof_h * 0.45, roof, F @ M(x, p + wall_h + 0.2, z), over=0.9, lift=0.45, orn=False)
            y2 = p + wall_h + 0.2 + roof_h * 0.45 - 0.3
            A.add(box(w * 0.62, 1.4, l * 0.55), "wood_dark", F @ M(x, y2 + 0.7, z))
            ns_roof(A, w * 0.66, l * 0.6, roof_h * 0.6, roof, F @ M(x, y2 + 1.4, z), over=0.7, lift=0.45)
        else:
            ns_roof(A, w, l, roof_h, roof, F @ M(x, p + wall_h + 0.2, z), over=0.9)

    hall(23.4, 6.6, 6.0, 3.8, 3.4)  # the front hall (bái đường), facing the lake
    A.add(box(12.0, 3.3, 2.4), ochre, F @ M(0, p + 1.65, 10.6))  # its porch (the outline's front bump)
    for k in range(4):  # the porch's red doors and columns
        u = -4.5 + k * 3.0
        A.add(box(2.4, 2.7, 0.12), red, F @ M(u, p + 1.35, 11.84))
        A.add(box(2.0, 0.3, 0.14), "gilt", F @ M(u, p + 2.95, 11.86))
    for k in range(5):
        A.add(cyl(0.16, 0.18, 3.3, 8), red, F @ M(-6.0 + k * 3.0, p + 1.65, 11.95))
    ns_roof(A, 12.6, 3.0, 1.2, roof, F @ M(0, p + 3.5, 10.7), over=0.6, lift=0.35, orn=False)
    roof = mat_add("ngocson_roof_tile_old", "#4c3a31", 0.8, 0.0)  # the joining hall's older, mossier tiles
    hall(20.0, 6.0, -0.4, 4.4, 4.8, tiers=2, doors=False)  # the joining hall, highest roof (OSM 12 m crest)
    roof = mat_add("ngocson_tile", "#5a3a2e", 0.75, 0.0)
    hall(23.4, 6.4, -6.4, 3.8, 3.4, doors=False)  # the rear sanctuary
    A.add(box(7.0, 3.6, 3.6), ochre, F @ M(-0.2, p + 1.8, -11.3))
    ns_roof(A, 7.4, 3.8, 1.5, roof, F @ M(-0.2, p + 3.7, -11.3), over=0.5, lift=0.3, orn=False)
    # Đắc Nguyệt lâu: the two-storey gate where Cầu Thê Húc lands (bearing 95.7° along the bridge)
    bx, by = 10.2 - L["x"], 186.0 - L["y"]
    gb = radians(95.7)
    G = frame(gb, bx - 3.0 * sin(gb), by - 3.0 * cos(gb), g)
    # (Commons 'Cổng đền Ngọc Sơn.jpg' / 'Entrance to Den Ngoc Son': dark-grey plaster, couplets on white boards, a
    # blue upper storey with a moon window and painted dragons toward the bridge, two tiers of terracotta roof with
    # grey curled crests, lotus finials on the corner pillars, low wing walls with small roofs and blue panels)
    gp = mat_add("ngocson_gate_plaster", "#6d6b67", 0.9, 0.0)
    blue = mat_add("ngocson_gate_blue_plaster", "#8cc2cc", 0.85, 0.0)
    gtile = mat_add("ngocson_gate_roof_tile", "#a8593a", 0.75, 0.0)
    crest = mat_add("ngocson_crest_stucco", "#8f8d88", 0.85, 0.0)

    def plate(w, h, m, col):
        A.add(([(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, h, 0), (-w / 2, h, 0)], [(0, 1, 2, 3)]), col, m)

    A.add(box(6.2, 0.4, 4.6), "stone_grey", G @ M(0, 0.2, 0))
    A.add(box(5.8, 4.4, 4.0), gp, G @ M(0, 0.4 + 2.2, 0), bev=0.04)
    for s_ in (1, -1):  # front (bridge side, +z) and back
        R_ = G @ M(0, 0, 0, 0, 0 if s_ > 0 else pi, 0)
        A.add(box(2.0, 2.3, 0.2), "dark_opening", R_ @ M(0, 1.55, 2.0))  # the round-headed passage
        A.add(cyl(1.0, 1.0, 0.2, 12), "dark_opening", R_ @ M(0, 2.7, 2.0, pi / 2, 0, 0))
        for u in (-1.75, 1.75):  # the couplet boards
            plate(0.45, 2.4, R_ @ M(u, 1.2, 2.012), "white")
        for k in range(5):  # the pierced vents of the frieze
            plate(0.36, 0.2, R_ @ M(-1.6 + k * 0.8, 4.2, 2.012), "stucco_trim")
        up = blue if s_ > 0 else gp
        A.add(box(4.2, 1.9, 0.05), up, R_ @ M(0, 4.8 + 0.95, 1.45))  # the upper storey's face
        A.add(cyl(0.62, 0.62, 0.08, 14), "white", R_ @ M(0, 5.75, 1.49, pi / 2, 0, 0))  # the moon window, its ring
        A.add(cyl(0.5, 0.5, 0.1, 14), "dark_opening", R_ @ M(0, 5.75, 1.5, pi / 2, 0, 0))
        for u in (-1, 1):  # the two painted dragons (blue side) / white reliefs (inner side)
            plate(1.0, 0.9, R_ @ M(u * 1.3, 5.4, 1.49), "gilt" if s_ > 0 else "white")
            plate(0.3, 1.5, R_ @ M(u * 1.95, 5.0, 1.49), "white")
    for sx in (1, -1):  # corner pillars rising to lotus finials
        for sz in (1, -1):
            A.add(box(0.55, 6.6, 0.55), gp, G @ M(sx * 2.85, 3.3 + 0.4, sz * 1.95))
            A.add(lathe([(0.34, 0), (0.38, 0.25), (0.22, 0.5), (0.3, 0.7), (0, 1.0)], 8), "flag_red",
                  G @ M(sx * 2.85, 7.0, sz * 1.95))
    A.add(box(6.0, 0.25, 4.2), "stucco_trim", G @ M(0, 4.75, 0))
    A.add(box(4.2, 2.5, 2.9), gp, G @ M(0, 4.85 + 1.25, 0))  # the upper storey (the moon pavilion)
    ns_roof(A, 4.4, 3.1, 0.9, gtile, G @ M(0, 6.9, 0), over=0.7, lift=0.4, ridge=crest, orn=False)
    A.add(box(3.0, 0.8, 2.0), "wood_dark", G @ M(0, 7.9, 0))
    ns_roof(A, 3.6, 2.6, 1.5, gtile, G @ M(0, 8.3, 0), over=0.6, lift=0.45, ridge=crest)
    for sx in (1, -1):  # the wing walls with their small roofs and blue panels
        x0 = sx * 4.6
        A.add(box(3.0, 2.6, 0.5), gp, G @ M(x0, 1.3, 0.6))
        A.add(gable(0.9, 3.2, 0.35), gtile, G @ M(x0, 2.6, 0.6, 0, pi / 2, 0))
        plate(2.2, 1.3, G @ M(x0, 0.7, 0.862), blue)
        A.add(box(0.5, 3.3, 0.5), gp, G @ M(sx * 6.2, 1.65, 0.6))
        A.add(lathe([(0.3, 0), (0.33, 0.2), (0.18, 0.45), (0, 0.75)], 8), "flag_red", G @ M(sx * 6.2, 3.3, 0.6))
    # Đình Trấn Ba (OSM way 178995271, 8.5 × 9.8 m, south of the temple at the shore): an open pavilion, its stone
    # floor, columns and a curved tiled roof with lifted corners; the scene's block for it is dropped
    tr = pts([c for q in TRANBA for c in q], L)
    A.hide = [tr]
    tcx, tcy = sum(q[0] for q in tr) / 4, sum(q[1] for q in tr) / 4
    T = frame(radians(L["axis"][0]), tcx, tcy, g)
    A.add(box(8.0, 0.45, 9.2), "stone_grey", T @ M(0, 0.22, 0))
    for sx in (-1, 1):
        for sz in (-1, 1):
            A.add(box(0.32, 3.0, 0.32), red, T @ M(sx * 3.2, 0.45 + 1.5, sz * 3.8))
    ns_roof(A, 7.0, 8.2, 2.4, roof, T @ M(0, 3.45, 0, 0, pi / 2, 0), over=0.8, lift=0.5, orn=False)
    # trees: the old banyan by the gate and a ring round the temple, clear of the halls and of Đình Trấn Ba
    mx, mz = bx - 3.0 * sin(gb), -(by - 3.0 * cos(gb))
    ns_canopy(A, rnd, mx - 1.0, mz - 6.5, 6.0, 14.0)
    tb = (-8.6 - L["x"], 1.5 - L["x"], 147.0 - L["y"], 158.2 - L["y"])  # Đình Trấn Ba's box (OSM way 178995271)
    hb = ring(L)
    for k in range(23):
        q = isle[(k * 7) % len(isle)]
        t = rnd.uniform(0.12, 0.3)
        x, y = q[0] + (cx - q[0]) * t, q[1] + (cy - q[1]) * t
        if tb[0] - 2 < x < tb[1] + 2 and tb[2] - 2 < y < tb[3] + 2:
            continue
        if min(hypot(x - a, y - b) for a, b in hb) < 4.0 or inside_xy(hb, x, y):
            continue
        if hypot(x - (bx - 3.0 * sin(gb)), y - (by - 3.0 * cos(gb))) < 7.5:
            continue
        ns_canopy(A, rnd, x, -y, rnd.uniform(3.5, 5.0), rnd.uniform(10.0, 14.0))


def inside_xy(r, x, y):
    c = False
    for i in range(len(r)):
        (xi, yi), (xj, yj) = r[i], r[i - 1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
    return c


TRANBA = [(-8.54, 156.8), (-0.09, 158.12), (1.42, 148.41), (-7.03, 147.09)]  # OSM way 178995271, scene metres
ISLE_NGOC = [(-27.29, 164.84), (-29.23, 170.27), (-29.77, 174.7), (-29.37, 182.1), (-28.39, 185.11), (-26.34, 189.15),
             (-24.44, 191.74), (-21.61, 193.59), (-15.14, 196.43), (-6.6, 197.96), (-2.36, 198.74), (2.21, 198.32),
             (6.58, 196.6), (9.49, 195.05), (12.36, 191.11), (13.46, 189.02), (13.92, 187.57), (13.87, 185.7),
             (14.05, 183.65), (14.19, 182.23), (14.13, 178.29), (13.81, 173.84), (12.32, 168.52), (9.06, 163.19),
             (5.06, 156.91), (6.58, 146.86), (-2.17, 145.39), (-1.99, 143.98), (-3.64, 143.72), (-3.94, 145.09),
             (-11.61, 143.8), (-12.98, 152.93), (-17.93, 155.8), (-23.08, 160.43)]  # OSM way 39168425, scene metres
