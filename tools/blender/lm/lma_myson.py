# Thánh địa Mỹ Sơn (Mỹ Sơn Sanctuary, 4th–13th c., UNESCO 1999) — groups B, C, D and the remains of group A, as the
# ruins they are today. Executed by vnkit_lm.py (see its docstring for the frame); uses cham_kalan() of lma_ponagar.py.
#
# Facts: en.wikipedia "Mỹ Sơn" (read 2026-11-30): red-brick temples, B5 the storehouse with its saddle-shaped roof
# (the best surviving A1-style building), B1 the only stone (sandstone) temple base, A1 "practically destroyed" by
# bombing in 1969 and now a mound with rubble and the outline of a wall; mortar decayed, some towers near collapse.
# OpenStreetMap (sites.json "myson", extract 2026-11-27): C1 way/1360680182, B5 way/627379348, B3 way/1360680181,
# D1 way/198804453, D2 way/198804455, A1 way/198804448, A10 way/198804451, group A's wall way/627379354, and the
# nodes of B1, B2, B4, B6, C2–C7, D4, D5, A2–A8, A11. Commons (visual reference only):
# https://commons.wikimedia.org/wiki/File:2024-04-03-My_Son-3847167A3847.jpg (C1)
# Measured: every outline and point (OSM), the group axis (D1 / D2 / C1 long sides: doors to bearing ~105°).
# Estimated: all heights (C1 body 8.5 m standing, its roof gone; B5 5.5 m walls + 4 m saddle roof; the other ruins
# 0.8–4.5 m), the ruins' sizes where OSM has only a point (3–5 m), D1/D2 as low walls with stone pedestals, the moss.
# Group G (restored) and the outer groups (E, F, H) are left out.


@landmark("lma_myson", "vn", "Q391406", note="My Son groups B, C, D and A: brick tower ruins, C1, the boat-roofed "
          "B5, the halls D1/D2, A1's mound", ao_r=3.0, night=None, pack="lma-vn-myson")
def lma_myson(A, L):
    brick = mat_add("ms_brick", "#7a4634", 0.95, 0.0, "brick")  # old red brick
    dark = mat_add("ms_brick_dark", "#3f2f27", 0.95, 0.0, "brick")  # weathered, lichen-black
    moss = mat_add("ms_moss", "#556436", 0.95, 0.0, "moss")
    sand = mat_add("ms_sandstone", "#9a8a6c", 0.9, 0.0, "stone")
    earth = mat_add("ms_earth", "#6e6046", 0.95, 0.0, "moss")
    lawn = mat_add("ms_lawn", "#4f6431", 0.95, 0.0, "moss")
    c = anchor(A, "myson", "way/1360680182")  # C1
    B = radians(105)  # the doors' bearing (east, the valley's axis)
    nodes = {n["tags"].get("name"): (n["x"], n["y"]) for n in SITES["myson"]["nodes"]}

    def T(p, y=0.0, bearing=B):
        return M(p[0] - c[0], y, -(p[1] - c[1]), 0, pi / 2 - bearing, 0)

    def wc(osm):
        return area_centroid(way("myson", osm))

    def stump(p, w, h, seed):
        """A ruined tower base: plinth, broken walls of uneven height, moss on top."""
        rnd = __import__("random").Random(seed)
        A.add(box(w + 1.0, 0.6, w + 1.0), dark, T(p, 0.3))
        for k in range(4):
            hh = h * (0.55 + 0.45 * rnd.random())
            A.add(box(w, hh, 0.8), brick, T(p) @ M(0, 0, 0, 0, k * pi / 2, 0) @ M(0, 0.6 + hh / 2, w / 2 - 0.4))
            A.add(box(w * 0.9, 0.1, 0.7), moss, T(p) @ M(0, 0, 0, 0, k * pi / 2, 0) @ M(0, 0.6 + hh + 0.05, w / 2 - 0.4))
        A.add(box(w - 1.4, 0.4, w - 1.4), moss, T(p, 0.8))

    # the cleared, grassed ground of the groups and the jungle round them (the valley under Mỹ Sơn mountain)
    for p, r in ((wc("way/1360680182"), 34), (nodes["B1"], 30), (wc("way/198804453"), 26), (wc("way/198804448"), 28)):
        A.add(cyl(r, r, 0.08, 28), lawn, T(p, 0.04))
    rnd = __import__("random").Random(7)
    for k in range(26):  # tall forest trees on the edges (illustrative places)
        a, d = rnd.random() * 2 * pi, 45 + rnd.random() * 40
        cham_tree(A, cos(a) * d, 0.0, sin(a) * d * 0.8, 11 + rnd.random() * 6, 4.5, 100 + k, bloom=False)
    # C1: the kalan of group C, its body standing, the roof fallen
    cham_kalan(A, T(c), 6.0, 9.0, [], brick, dark, 0, vest=0.8, ruin=8.5)
    # B5: the storehouse, a long body with false windows and its boat-shaped roof (long axis along the OSM outline)
    p5 = wc("way/627379348")
    R5 = T(p5, 0.0, radians(110))
    A.add(box(10.6, 0.8, 6.2), dark, R5 @ M(0, 0.4, 0))
    A.add(box(9.6, 5.5, 5.2), brick, R5 @ M(0, 0.8 + 2.75, 0))
    for u in (-4.6, -2.3, 0, 2.3, 4.6):  # pilasters on the long sides, small false windows between
        for s in (-1, 1):
            A.add(box(0.45, 5.5, 0.2), brick, R5 @ M(u, 0.8 + 2.75, s * 2.65))
    for u in (-3.45, -1.15, 1.15, 3.45):
        for s in (-1, 1):
            recessed_rect(A, R5 @ M(0, 0, s * 2.60, 0, 0 if s > 0 else pi, 0), s * u, 4.1, 0.7, 1.0,
                          "dark_opening", dark, d=0.14, fw=0.10, sill=True)
    recessed_rect(A, R5 @ M(0, 0, -2.60, 0, pi, 0), 0, 0.8, 1.2, 2.4, "dark_opening", sand, d=0.18, fw=0.14, sill=False)
    A.add(box(10.1, 0.4, 5.7), dark, R5 @ M(0, 6.5, 0))  # cornice
    secs = []
    for i in range(11):
        t = i / 10
        x = -5.2 + 10.4 * t
        lift = 1.3 * (2 * t - 1) ** 2  # the ends rise: the boat (saddle) shape
        secs.append([(x, 6.7, -2.4), (x, 6.7, 2.4), (x, 9.0 + lift, 1.2), (x, 10.3 + lift, 0.0), (x, 9.0 + lift, -1.2)])
    A.add(loft(secs), dark, R5)
    A.add(box(10.0, 0.08, 1.2), moss, R5 @ M(0, 10.25, 0))
    # B1: the sandstone base; B3 a small tower half standing; the other points ruined bases
    A.add(box(7.5, 1.6, 7.5), sand, T(nodes["B1"], 0.8))
    A.add(box(6.5, 0.4, 6.5), sand, T(nodes["B1"], 1.8))
    A.add(cyl(0.6, 0.6, 1.0, 16), sand, T(nodes["B1"], 2.5))  # the pedestal on it (a plain block)
    cham_kalan(A, T(wc("way/1360680181")), 3.6, 5.0, [], brick, dark, 0, vest=0.0, ruin=4.2)
    for nm, w, h in (("B2", 4.0, 3.2), ("B4", 5.0, 1.8), ("B6", 3.0, 1.2), ("C2", 4.0, 3.0), ("C3", 4.2, 3.8),
                     ("C4", 3.0, 1.4), ("C5", 3.0, 1.0), ("C6", 2.6, 1.2), ("C7", 3.0, 1.6), ("D4", 3.6, 1.4),
                     ("D5", 3.6, 1.2), ("A2", 3.0, 0.8), ("A3", 3.0, 0.9), ("A4", 3.0, 0.8), ("A5", 3.0, 1.0),
                     ("A6", 3.0, 0.9), ("A7", 3.0, 0.8), ("A8", 3.4, 1.0), ("A11", 3.0, 0.8)):
        stump(nodes[nm], w, h, sum(map(ord, nm)))
    # D1, D2: the long halls, low walls on their outlines, stone pedestals in a row inside
    for osm in ("way/198804453", "way/198804455"):
        poly = way("myson", osm)
        A.add(prism(to3(rel(poly, c)), 0.5, 0.0), dark)
        for i in range(len(poly)):
            (x0, y0), (x1, y1) = poly[i - 1], poly[i]
            ln = hypot(x1 - x0, y1 - y0)
            if ln < 1:
                continue
            A.add(box(ln, 1.6, 0.8), brick, M((x0 + x1) / 2 - c[0], 0.5 + 0.8, -((y0 + y1) / 2 - c[1]), 0,
                                               atan2(y1 - y0, x1 - x0), 0))
            A.add(box(ln, 0.08, 0.7), moss, M((x0 + x1) / 2 - c[0], 2.14, -((y0 + y1) / 2 - c[1]), 0,
                                               atan2(y1 - y0, x1 - x0), 0))
        px, py = area_centroid(poly)
        for k in (-1, 0, 1):
            A.add(box(0.9, 1.1, 0.9), sand, T((px, py)) @ M(0, 0.5 + 0.55, k * 3.2))
    # group A: A1's mound of earth and brick rubble, A10's broken walls, the low enclosure wall
    for osm, h in (("way/198804448", 2.4), ("way/198804451", 1.4)):
        poly = rel(way("myson", osm), c)
        px, py = area_centroid(poly)
        A.add(loft([[(x, 0, -y) for x, y in poly], [(px + (x - px) * 0.55, h, -(py + (y - py) * 0.55)) for x, y in poly]]),
              earth)
        rnd = __import__("random").Random(len(osm))
        for k in range(9):
            x, y = poly[rnd.randrange(len(poly))]
            x, y = px + (x - px) * 0.8, py + (y - py) * 0.8
            A.add(box(1.4, 0.7 + rnd.random(), 1.0), brick, M(x, 0.4, -y, 0, rnd.random() * 3, 0.2))
        A.add(prism(to3([(px + (x - px) * 0.35, py + (y - py) * 0.35) for x, y in poly]), 0.3, h - 0.1), moss)
    wall = rel(way("myson", "way/627379354"), c)
    for i in range(len(wall)):
        (x0, y0), (x1, y1) = wall[i - 1], wall[i]
        A.add(box(hypot(x1 - x0, y1 - y0), 0.9, 0.7), dark, M((x0 + x1) / 2, 0.45, -(y0 + y1) / 2, 0, atan2(y1 - y0, x1 - x0), 0))
