# --- Bảo tàng Lịch sử Quốc gia (Musée Louis Finot, Ernest Hébrard & Charles Batteur, 1925–1932) -----------------------
# Measured: the OpenStreetMap outline of the site and three building outlines in landmarks.json (way 37933256; the
# main building way 37933255 and the two southern annexes): the octagonal hall (≈ 22 m across) with the entrance porch
# (9.4 × 9.5 m) toward Tràng Tiền / Trần Quang Khải (NNW, 341.7°, square to the site's long axis 161.7°), the short
# east and west arms, the 18.5 × 60 m gallery behind the hall ending in a canted apse, the annexes (51 × 16 m and
# 23 × 11 m). vi.wikipedia "Bảo tàng Lịch sử Việt Nam" (read 2026-11-30): an octagonal main hall, its sides up to
# 11 m; the hall's roof three layers: a steep top roof set off from the two lower, flatter ones by a band of
# clerestory windows and continuous brackets; the galleries under two-layer "chồng diêm" roofs with a gap between the
# layers; the lower roof overhanging wide on paired columns and stylised brackets.
# Drawn, not measured (OSM gives no heights; Wikimedia Commons as reference,
# commons.wikimedia.org/wiki/Category:National_Museum_of_Vietnamese_History): every height (walls 10 m, roof layers,
# the top at 27 m with its finial), the overhangs, the bracket and column rhythm, the window sizes, the colours (ochre
# walls, brown-red tiles as photographed).
from mathutils import Vector  # noqa: E402


@landmark("lma_baotanglichsu", "hn", "Q5370414", note="National Museum of History (Louis Finot): octagonal hall with "
          "three-layer roof, two-layer gallery roofs on brackets", ao_r=3.5, night="flood")
def lma_baotanglichsu(A, L):
    wall = mat_add("btls_wall", "#e8c47e", 0.85, 0.0)  # ochre (lightened for the game's textures and AO)
    tile = mat_add("btls_roof_tile", "#97503a", 0.75, 0.0)  # brown-red tiles
    tile_u = mat_add("btls_roof_tile_upper", "#7f4331", 0.8, 0.0)  # the upper layers, older and darker
    trim = mat_add("btls_trim", "#f4ead2", 0.8, 0.0)
    win = mat_add("btls_window_wood", "#6a4a32", 0.7, 0.0)  # the brown wooden leaves
    gap = mat_add("btls_gap_shade", "#8a7356", 0.9, 0.0)
    plinth = mat_add("btls_plinth_stone", "#a0988a", 0.9, 0.0)
    wood = "wood_dark"
    F0 = frame(radians(341.7))  # local +z = the entrance side (NNW)
    A.front = radians(341.7)

    def add(part, c, m=None, **kw):
        A.add(part, c, F0 @ (m if m is not None else M()), **kw)

    def blk(x0, x1, z0, z1, y0, y1, c, **kw):
        add(box(x1 - x0, y1 - y0, z1 - z0), c, M((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), **kw)

    def roof2(x0, x1, z0, z1, y, along_x):
        """A two-layer 'chồng diêm' roof over a block: a wide low lower skirt on brackets, a gap, a hipped upper roof."""
        cx, cz, w, l = (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0
        o = 2.2  # the lower roof's overhang
        add(loft([[(x0 - o, y, z0 - o), (x1 + o, y, z0 - o), (x1 + o, y, z1 + o), (x0 - o, y, z1 + o)],
                  [(x0 + 1.2, y + 1.8, z0 + 1.2), (x1 - 1.2, y + 1.8, z0 + 1.2), (x1 - 1.2, y + 1.8, z1 - 1.2),
                   (x0 + 1.2, y + 1.8, z1 - 1.2)]]), tile, flat=True)
        blk(x0 + 1.4, x1 - 1.4, z0 + 1.4, z1 - 1.4, y + 1.8, y + 2.7, gap)  # the ventilating gap (in shade)
        hw, hl = (l - 1.0, w - 1.0) if along_x else (w - 1.0, l - 1.0)
        add(hip(hw, hl, 3.2, y + 2.7), tile_u, M(cx, 0, cz, 0, pi / 2 if along_x else 0, 0), flat=True)
        # brackets under the overhang, every ~2.4 m along the long sides
        for side in ((z0, z1) if along_x else (x0, x1)):
            span = (x0, x1) if along_x else (z0, z1)
            n = max(2, int((span[1] - span[0]) / 2.4))
            for k in range(n + 1):
                u = span[0] + (span[1] - span[0]) * k / n
                if along_x:
                    add(box(0.25, 0.35, 1.9), wood, M(u, y - 0.25, side + (0.95 if side == z1 else -0.95)))
                else:
                    add(box(1.9, 0.35, 0.25), wood, M(side + (0.95 if side == x1 else -0.95), y - 0.25, u))

    def plate(pts, c, T):
        """One flat face (points counter-clockwise seen from +z) on a wall facing +z after T (local)."""
        W = F0 @ T
        A.plate([W @ Vector(p) for p in pts], c)

    def rect(x0, y0, x1, y1, d):
        return [(x0, y0, d), (x1, y0, d), (x1, y1, d), (x0, y1, d)]

    def windows(x0, x1, z, y0, h, n, ry=0.0, s=1):
        """n recessed framed wooden windows (light frame, brown leaves with a mullion) on the face at z (x when ry)."""
        bay = (x1 - x0) / n
        w = bay * 0.45
        for k in range(n):
            u = x0 + bay * (k + 0.5)
            T = M(z, 0, u, 0, s * pi / 2, 0) if ry else M(u, 0, z, 0, 0 if s > 0 else pi, 0)
            recessed_rect(A, F0 @ T, 0, y0, w, h, win, trim, d=0.18, fw=0.20, sill=True, mullion=True)

    # --- the plinth (1 m) under the main building
    # (0.3 m outside OSM's outline, round the apse too: a square end stood 4 m out, in the lane behind the museum)
    add(prism([(-37.9, 26.2), (-37.9, 36.2), (-21.9, 36.2), (-21.9, 50.7), (-11.8, 50.7), (-11.8, 36.2),
                   (14.2, 36.2), (14.2, 25.4), (-8.3, 25.4), (-8.3, -46.3), (-11.5, -46.3), (-15.3, -50.1), (-20.2, -50.0),
                   (-23.5, -46.6), (-27.2, -46.6), (-27.2, 26.2)], 1.0),
          plinth)
    for k in range(4):  # the entrance steps
        blk(-20.0, -13.8, 50.6, 51.4 + 0.5 * (3 - k), 0, 0.25 * (k + 1), "stone_light")

    # --- the gallery behind the hall (x -27…-8.5, z -46.5…13), two storeys under a two-layer roof
    blk(-26.8, -8.6, -46.3, 20.0, 1.0, 10.0, wall)
    for x, s in ((-26.8, -1), (-8.6, 1)):
        windows(-44.0, 12.0, x, 2.0, 3.0, 14, 1, s)
        windows(-44.0, 12.0, x, 6.0, 2.6, 14, 1, s)
        blk(x - 0.25, x + 0.25, -46.3, 20.0, 5.2, 5.6, trim)
    roof2(-26.8, -8.6, -46.3, 16.0, 10.0, False)
    # the canted apse at its end, under a low roof of its own
    apse = [(-23.3, -46.2), (-11.8, -46.2), (-15.5, -49.7), (-20.1, -49.6)]
    add(prism(apse, 7.8, 1.0), wall)
    add(loft([[(-17.6 + (x + 17.6) * k, y, -46.2 + (z + 46.2) * k) for x, z in apse] for k, y in ((1.2, 8.8), (0.35, 9.9))]),
        tile, flat=True)
    windows(-19.6, -16.0, -49.65, 2.0, 3.0, 1, 0, -1)
    # --- the east and west arms
    blk(-6.3, 13.8, 25.8, 34.2, 1.0, 9.0, wall)
    blk(-37.7, -29.2, 26.6, 36.0, 1.0, 9.0, wall)
    for z, s in ((34.2, 1), (25.8, -1)):
        windows(-5.0, 13.0, z, 2.0, 2.8, 5, 0, s)
        windows(-5.0, 13.0, z, 5.6, 2.4, 5, 0, s)
    windows(26.9, 35.7, 13.8, 2.0, 2.8, 2, 1, 1)
    windows(27.0, 35.6, -37.7, 2.0, 2.8, 2, 1, -1)
    roof2(-6.3, 13.8, 25.8, 34.2, 9.0, True)
    roof2(-37.7, -29.2, 26.6, 36.0, 9.0, False)

    # --- the octagonal hall: walls to 11 m, three roof layers, clerestory band with brackets, finial
    cx, cz = -17.5, 30.7
    ap = 10.4  # apothem (the outline: ≈ 21 m across the flats)
    r = ap / cos(pi / 8)

    def oct_(rr, y0, y1, c, rr1=None, **kw):
        add(lathe([(rr, y0), (rr if rr1 is None else rr1, y1)], 8, pi / 8), c, M(cx, 0, cz), flat=True, **kw)

    oct_(r, 1.0, 11.0, wall)
    for k in range(8):  # a tall recessed window on each face (the porch covers the front one below 8 m)
        a = k * pi / 4
        recessed_rect(A, F0 @ M(cx, 0, cz, 0, a, 0) @ M(0, 0, ap), 0, 3.0, 2.4, 5.0, wood, trim, d=0.20, fw=0.18, sill=True, mullion=True)
        add(box(0.6, 10.0, 0.6), trim, M(cx, 0, cz, 0, a + pi / 8, 0) @ M(0, 6.0, r - 0.2))  # corner pilasters
    oct_(r + 3.0, 11.0, 13.0, tile, r - 1.5)  # lower roof (wide, low)
    for k in range(16):  # its brackets
        a = k * pi / 8
        add(box(0.3, 0.4, 2.8), wood, M(cx, 0, cz, 0, a, 0) @ M(0, 10.8, ap + 1.4))
    oct_(r * 0.78, 13.0, 15.6, wall)
    oct_(r * 0.78 + 2.4, 15.6, 17.2, tile, r * 0.55)  # middle roof
    for k in range(8):  # the roof corners' upturned tips (the Indochinese hint of the đao)
        a = pi / 8 + k * pi / 4
        for rr, y in ((r + 3.0, 11.0), (r * 0.78 + 2.4, 15.6)):
            add(cone(0.32, 1.5, 4), tile_u, M(cx, 0, cz, 0, a, 0) @ M(0, y + 0.25, rr - 0.2) @ M(0, 0, 0, 1.0, 0, 0))
    oct_(r * 0.55, 17.2, 19.6, trim)  # the clerestory band
    for k in range(8):
        a = k * pi / 4
        recessed_rect(A, F0 @ M(cx, 0, cz, 0, a, 0) @ M(0, 0, r * 0.55 * cos(pi / 8)), 0, 17.6, 3.0, 1.6,
                      "dark_opening", trim, d=0.16, fw=0.14, sill=False, mullion=True)
    for k in range(24):  # the continuous brackets under the top roof
        a = k * pi / 12
        add(box(0.28, 0.35, 1.6), wood, M(cx, 0, cz, 0, a, 0) @ M(0, 19.8, r * 0.55 * cos(pi / 8) + 0.6))
    add(lathe([(r * 0.55 + 1.6, 19.9), (r * 0.42, 22.0), (r * 0.18, 25.4), (0.0, 26.6)], 8, pi / 8), tile_u,
        M(cx, 0, cz), flat=True)  # the steep top roof
    add(lathe([(0.35, 26.4), (0.5, 27.2), (0.2, 28.0), (0.0, 29.0)], 16), "gilt", M(cx, 0, cz))
    # --- the entrance porch (x -21.6…-12.2, z 41.1…50.6): paired columns, a gabled tiled roof facing the street
    for x in (-21.0, -20.2, -13.6, -12.8):
        for z in (44.5, 50.0):
            A.add_trim(cyl(0.3, 0.3, 6.5, 16), trim, "stone", F0 @ M(x, 1.0 + 3.25, z))
    blk(-21.6, -12.2, 41.0, 50.6, 7.5, 8.3, trim)
    add(gable(9.4, 10.6, 3.2, 1.2, 8.3), tile, M(-16.9, 0, 45.8), flat=True)
    add(loft([[(-21.0, 8.3, 50.4), (-12.8, 8.3, 50.4), (-16.9, 11.2, 50.4)],
              [(-21.0, 8.3, 50.6), (-12.8, 8.3, 50.6), (-16.9, 11.2, 50.6)]]), trim)  # the gable's face
    recessed_rect(A, F0 @ M(-16.9, 0, 41.0), 0, 1.0, 3.4, 3.8, wood, trim, d=0.22, fw=0.22, sill=False, mullion=True)

    # --- the southern annexes (separate OSM buildings): two storeys, tiled hip roofs
    blk(-5.6, 45.4, -66.1, -50.2, 0.0, 8.0, wall)
    roof2(-5.6, 45.4, -66.1, -50.2, 8.0, True)
    for z, s in ((-50.2, 1), (-66.1, -1)):
        windows(-4.0, 44.0, z, 1.2, 2.6, 12, 0, s)
        windows(-4.0, 44.0, z, 4.6, 2.4, 12, 0, s)
    # (the smaller one in two parts, as OSM's outline steps back 2 m from the lane on the gallery's side)
    blk(-29.3, -8.7, -65.4, -56.5, 0.0, 7.5, wall)
    roof2(-29.3, -8.7, -65.4, -56.5, 7.5, True)
    blk(-31.8, -19.3, -62.7, -54.4, 0.0, 6.9, wall)
    add(hip(13.7, 9.5, 2.4, 6.9), tile, M(-25.55, 0, -58.55), flat=True)
