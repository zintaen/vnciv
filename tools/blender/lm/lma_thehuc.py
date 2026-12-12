# Cầu Thê Húc (1865, rebuilt 1953) and the Đài Nghiên gate at its shore end — executed by vnkit_lm.py.
#
# Measured: OpenStreetMap way 9566542 (the bridge's line, 10.2, 186.0 on Đảo Ngọc → 56.2, 181.4 on the east shore:
# 46.2 m; the model's origin is its island end, the row's x, y), way 1526333993 (deck outline, 2–2.5 m, red) and
# 1547378101–132 (the 32 posts, 2 m: 16 pairs about 2 m apart from x 17.5 to 52.5, i.e. 15 spans of ~2.35 m);
# vi.wikipedia "Cầu Thê Húc" / "Đền Ngọc Sơn" (read 2026-11-30): 15 spans on 32 round posts in 16 pairs, plank deck,
# dark-red rails, an arched ('cầu vòng') profile steepened in the 1953 rebuild (concrete beams, wooden deck and rails),
# facing east; the Đài Nghiên gate is an arched gateway carrying a stone inkslab shaped as half a peach on three frogs.
# Đài Nghiên: OSM way 1220021892 (top 5–6 m, 8.3 m across) with two brick piers 1547380835/36 (5 m, 0.6 × 1.7 m,
# opening 2.9 m) at x ≈ 60, and its flanking walls 1220021888/89.
# Drawn, not measured: the deck width (3.4 m between the rails; OSM's railing parts sit 6.3 m apart, wider than its
# posts' 2 m pairs suggest), the arch's height (deck 0.9 m at the ends, 3.0 m at the middle), the rail pattern, the
# arch braces between posts, the rails' diagonal lattice and the 棲旭橋 board (Commons photos), the gate's arch
# radius, its cornice and the inkslab's size (1.4 × 0.8 m), the walls' height.
# Visual reference: https://commons.wikimedia.org/wiki/File:DGJ_1873B_-_Turtle_Tower,_Sword_Lake,_Hanoi_(3530561565).jpg
# (the bridge in the background) and https://commons.wikimedia.org/wiki/File:C%E1%BA%A7u_Th%C3%AA_H%C3%BAc.jpg (rails, board)
@landmark("lma_thehuc", "hn", "Q10752403", note="The Huc Bridge: red arched wooden bridge of 15 spans, and the Đài Nghiên gate",
          ao_r=1.5, night="flood")
def lma_thehuc(A, L):
    red = mat_add("thehuc_red", "#8c1712", 0.45, 0.0, "lacquer")  # the bridge's lacquer red
    red_wood = mat_add("thehuc_red_wood", "#b8382c", 0.55, 0.0, "lacquer")  # red-painted go_lim trim tint
    plaque_trim = mat_add("thehuc_plaque_trim", "#eae0d8", 0.45, 0.0, "lacquer")  # son_thep_vang plaque tint
    deck_c = mat_add("thehuc_deck", "#a68a72", 0.68, 0.0, "wood")  # go_lim plank deck tint
    brick = mat_add("dainghien_plaster", "#b9ad94", 0.90, 0.0, "plaster")  # the gate's weathered lime-washed brick
    battrang_trim = mat_add("dainghien_battrang", "#cfb4a4", 0.84, 0.0, "paving")  # Bát Tràng threshold paving
    tile_trim = mat_add("dainghien_tile_trim", "#c8a898", 0.72, 0.0, "tiles")  # weathered clay wall cap
    ex, ey = 56.2 - L["x"], 181.4 - L["y"]  # the shore end, relative
    length = hypot(ex, ey)
    rot = atan2(ey, ex)  # the bridge axis: local +x (island → shore) turned about +y
    B = M(0, 0, 0, 0, rot, 0)
    A.front = radians(90) - rot  # (it faces east, toward the sunrise)
    W = 1.7  # half width between the rails
    s0, s1 = 3.8, length + 0.8  # the abutments: island edge, shore edge
    posts = [7.3 + k * (42.5 - 7.3) / 15 for k in range(16)]

    def dy(s):  # the deck's top along the bridge
        if s <= s0 or s >= s1:
            return 0.9
        return 0.9 + 2.1 * sin(pi * (s - s0) / (s1 - s0))

    ss = [0.0] + [s0 + (s1 - s0) * k / 22 for k in range(23)] + [s1 + 3.2]
    A.add_trim(loft([[(s, dy(s) - 0.3, -W - 0.15), (s, dy(s) - 0.3, W + 0.15), (s, dy(s), W + 0.15), (s, dy(s), -W - 0.15)]
                     for s in ss]), deck_c, "go_lim", B, sheet="heritage")
    for side in (-1, 1):  # red fascia boards on the deck's edges
        A.add_trim(loft([[(s, dy(s) - 0.55, side * (W + 0.15)), (s, dy(s) - 0.55, side * (W + 0.25)),
                          (s, dy(s) + 0.05, side * (W + 0.25)), (s, dy(s) + 0.05, side * (W + 0.15))] for s in ss]),
                   red_wood, "go_lim", B, sheet="heritage")
        # rails: the handrail (a square sweep) over a diagonal lattice, two crossed strips per half bay (each strip two
        # faces back to back), the fascia's top as the bottom rail; the 棲旭橋 board in the middle bay
        A.add(sweep([(s, dy(s) + 1.0, side * W) for s in ss], 0.07, 16), red, B)
        st = [0.0, s0] + posts + [s1, ss[-1]]
        mid = min(range(len(st) - 1), key=lambda i: abs((st[i] + st[i + 1]) / 2 - (s0 + s1) / 2))
        for i, (a_, b_) in enumerate(zip(st, st[1:])):
            if i == mid:
                c = (a_ + b_) / 2
                A.add_trim(box(1.9, 0.75, 0.06), plaque_trim, "son_thep_vang", B @ M(c, dy(c) + 0.525, side * W), sheet="heritage")
                for f in (1, -1):
                    R_ = B @ M(c, dy(c) + 0.15, side * (W + f * 0.036), 0, 0 if f * side > 0 else pi, 0)
                    for k in (-1, 0, 1):  # the three gilt characters
                        A.add(([(-0.2, 0, 0), (0.2, 0, 0), (0.2, 0.4, 0), (-0.2, 0.4, 0)], [(0, 1, 2, 3)]), "gilt",
                              R_ @ M(k * 0.55, 0.18, 0.01))
                continue
            for h0 in range(2):
                u0, u1 = a_ + (b_ - a_) * h0 / 2, a_ + (b_ - a_) * (h0 + 1) / 2
                for (sa, ya), (sb, yb) in (((u0, 0.12), (u1, 0.95)), ((u0, 0.95), (u1, 0.12))):
                    y0_, y1_ = dy(sa) + ya, dy(sb) + yb
                    for f in (1, -1):
                        z = side * W + f * 0.015
                        q = [(sa, y0_ - 0.035, z), (sb, y1_ - 0.035, z), (sb, y1_ + 0.035, z), (sa, y0_ + 0.035, z)]
                        A.add((q, [(0, 1, 2, 3) if f * side > 0 else (3, 2, 1, 0)]), red, B)
        for s in [0.0, s0] + posts + [s1, ss[-1]]:  # rail posts with caps over every post pair
            A.add_trim(box(0.16, 1.25, 0.16), red_wood, "go_lim", B @ M(s, dy(s) + 0.62, side * W), sheet="heritage")
    for s in posts:  # the post pairs, cross beams, and arch braces between them
        top = dy(s) - 0.3
        for side in (-1, 1):
            A.add(cyl(0.16, 0.18, top + 0.6, 16), red, B @ M(s, (top - 0.6) / 2, side * 1.0))
        A.add_trim(box(0.22, 0.25, 2 * W + 0.6), red_wood, "go_lim", B @ M(s, top - 0.12, 0), sheet="heritage")
    for a, b in zip(posts, posts[1:]):
        for side in (-1, 1):
            arc = [(a + (b - a) * t, dy(a + (b - a) * t) - 0.3 - 0.55 * (1 - sin(pi * t)), side * (W + 0.2))
                   for t in (0, 1 / 3, 2 / 3, 1.0)]
            A.add(sweep(arc, 0.07, 16), red, B)
    for s in (s0, s1):  # stone abutments at the islet and the shore
        A.add_trim(box(1.2, 1.0, 2 * W + 1.0), "stone_grey", "be_da_cham", B @ M(s, 0.2, 0), sheet="heritage")
    # Đài Nghiên: the gate at the shore end (OSM 60.2, 181.65), across the path
    g = ((60.2 - L["x"]) * cos(rot) - (-(181.65 - L["y"])) * sin(rot))  # (along the axis)
    G = B @ M(g, 0, 0)
    r_, spring = 1.45, 3.2
    A.add_trim(box(2.8, 0.06, 7.6), battrang_trim, "gach_bat_trang", G @ M(0, 0.03, 0), sheet="heritage")
    for side in (-1, 1):
        A.add_trim(box(0.7, spring, 1.75), brick, "vua_voi_reu", G @ M(0, spring / 2, side * (r_ + 0.875)), sheet="heritage")
        A.add_trim(box(0.84, 0.55, 1.88), "stone_grey", "be_da_cham", G @ M(0, 0.275, side * (r_ + 0.875)), sheet="heritage")
    P = [(-r_ - 1.75, spring), (-r_, spring)]
    P += [(-r_ * cos(pi * k / 20), spring + r_ * sin(pi * k / 20)) for k in range(1, 20)]
    P += [(r_, spring), (r_ + 1.75, spring), (r_ + 1.75, 5.0), (-r_ - 1.75, 5.0)]
    A.add_trim(loft([[(-0.35, y, z) for z, y in P], [(0.35, y, z) for z, y in P]]), brick, "vua_voi_reu", G, sheet="heritage")
    A.add_trim(box(1.0, 0.25, 8.3), "stone_light", "be_da_cham", G @ M(0, 5.12, 0), sheet="heritage")  # the cornice (OSM: 8.3 m across)
    A.add_trim(box(0.8, 0.75, 6.4), brick, "vua_voi_reu", G @ M(0, 5.62, 0), sheet="heritage")
    A.add_trim(box(1.0, 0.18, 6.8), "stone_light", "be_da_cham", G @ M(0, 6.06, 0), sheet="heritage")
    for k in (-1, 0, 1):  # three frogs carrying the inkslab
        A.add(sphere(0.2, 16, 10), "stone_dark", G @ M(0.15 * abs(k), 6.3, k * 0.45, 0, 0, 0, 1, 0.7, 1.2))
    A.add(sphere(0.7, 20, 10, 0.0, 1.0), "stone_dark", G @ M(0, 6.4, 0, 0, 0, 0, 0.6, 0.35, 1.0))  # the half-peach slab
    # the flanking walls (OSM ways 1220021888 / 1220021889), 2.4 m with a tiled cap
    for wl in WALLS_DN:
        q = pts([c for p in wl for c in p], L)
        for (x0, y0), (x1, y1) in zip(q, q[1:]):
            ln = hypot(x1 - x0, y1 - y0)
            m = M((x0 + x1) / 2, 0, -(y0 + y1) / 2, 0, atan2(y1 - y0, x1 - x0), 0)
            A.add_trim(box(ln + 0.1, 2.4, 0.4), brick, "vua_voi_reu", m @ M(0, 1.2, 0), sheet="heritage")
            A.add_trim(box(ln + 0.2, 0.2, 0.7), tile_trim, "ngoi_mui_hai", m @ M(0, 2.5, 0), sheet="heritage")


WALLS_DN = [[(54.81, 173.48), (56.84, 174.11), (58.66, 175.5), (59.86, 177.55), (60.27, 178.26)],
            [(60.75, 185.16), (60.61, 185.85), (60.32, 187.3), (59.74, 188.78), (58.66, 190.28)]]  # OSM, scene metres
