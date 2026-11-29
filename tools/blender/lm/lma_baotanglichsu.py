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
@landmark("lma_baotanglichsu", "hn", "Q5370414", note="National Museum of History (Louis Finot): octagonal hall with "
          "three-layer roof, two-layer gallery roofs on brackets", ao_r=3.5, night="flood")
def lma_baotanglichsu(A, L):
    wall = mat_add("btls_wall", "#dcb56c", 0.85, 0.0)  # ochre
    tile = mat_add("btls_tile", "#8f4a32", 0.75, 0.0)  # brown-red tiles
    trim = mat_add("btls_trim", "#efe1c0", 0.8, 0.0)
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
        blk(x0 + 1.4, x1 - 1.4, z0 + 1.4, z1 - 1.4, y + 1.8, y + 2.7, trim)  # the ventilating gap's wall
        hw, hl = (l - 1.0, w - 1.0) if along_x else (w - 1.0, l - 1.0)
        add(hip(hw, hl, 3.2, y + 2.7), tile, M(cx, 0, cz, 0, pi / 2 if along_x else 0, 0), flat=True)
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

    def windows(x0, x1, z, y0, h, n, ry=0.0):
        bay = (x1 - x0) / n
        for k in range(n):
            u = x0 + bay * (k + 0.5)
            if ry:
                add(box(bay * 0.45, h, 0.2), wood, M(z, y0 + h / 2, u, 0, ry, 0))
            else:
                add(box(bay * 0.45, h, 0.2), wood, M(u, y0 + h / 2, z))

    # --- the plinth (1 m) under the main building
    add(prism([(-38.2, 26.1), (-38.2, 36.5), (-22.1, 36.5), (-22.1, 51.1), (-11.7, 51.1), (-11.7, 36.5),
                   (14.3, 36.5), (14.3, 25.3), (-8.0, 25.3), (-8.0, -50.5), (-27.5, -50.5), (-27.5, 26.1)], 1.0),
          "stone_light")
    for k in range(4):  # the entrance steps
        blk(-20.0, -13.8, 50.6, 51.4 + 0.5 * (3 - k), 0, 0.25 * (k + 1), "stone_light")

    # --- the gallery behind the hall (x -27…-8.5, z -46.5…13), two storeys under a two-layer roof
    blk(-26.8, -8.6, -46.3, 20.0, 1.0, 10.0, wall)
    for x in (-26.82, -8.58):
        ry = pi / 2
        windows(-44.0, 12.0, x, 2.0, 3.0, 14, ry)
        windows(-44.0, 12.0, x, 6.0, 2.6, 14, ry)
        blk(x - 0.25, x + 0.25, -46.3, 20.0, 5.2, 5.6, trim)
    roof2(-26.8, -8.6, -46.3, 16.0, 10.0, False)
    # --- the east and west arms
    blk(-6.3, 13.8, 25.8, 34.2, 1.0, 9.0, wall)
    blk(-37.7, -29.2, 26.6, 36.0, 1.0, 9.0, wall)
    for z in (34.22, 25.78):
        windows(-5.0, 13.0, z, 2.0, 2.8, 5)
        windows(-5.0, 13.0, z, 5.6, 2.4, 5)
    windows(26.9, 35.7, 13.82, 2.0, 2.8, 2, pi / 2)
    windows(27.0, 35.6, -37.72, 2.0, 2.8, 2, pi / 2)
    roof2(-6.3, 13.8, 25.8, 34.2, 9.0, True)
    roof2(-37.7, -29.2, 26.6, 36.0, 9.0, False)

    # --- the octagonal hall: walls to 11 m, three roof layers, clerestory band with brackets, finial
    cx, cz = -17.5, 30.7
    ap = 10.4  # apothem (the outline: ≈ 21 m across the flats)
    r = ap / cos(pi / 8)

    def oct_(rr, y0, y1, c, rr1=None, **kw):
        add(lathe([(rr, y0), (rr if rr1 is None else rr1, y1)], 8, pi / 8), c, M(cx, 0, cz), flat=True, **kw)

    oct_(r, 1.0, 11.0, wall)
    for k in range(8):  # a tall window on each face (the porch covers the front one below 8 m)
        a = k * pi / 4
        add(box(2.4, 5.0, 0.2), wood, M(cx, 0, cz, 0, a, 0) @ M(0, 5.5, ap + 0.05))
        add(box(0.6, 10.0, 0.6), trim, M(cx, 0, cz, 0, a + pi / 8, 0) @ M(0, 6.0, r - 0.2))  # corner pilasters
    oct_(r + 3.0, 11.0, 13.0, tile, r - 1.5)  # lower roof (wide, low)
    for k in range(16):  # its brackets
        a = k * pi / 8
        add(box(0.3, 0.4, 2.8), wood, M(cx, 0, cz, 0, a, 0) @ M(0, 10.8, ap + 1.4))
    oct_(r * 0.78, 13.0, 15.6, wall)
    oct_(r * 0.78 + 2.4, 15.6, 17.2, tile, r * 0.55)  # middle roof
    oct_(r * 0.55, 17.2, 19.6, trim)  # the clerestory band
    for k in range(8):
        a = k * pi / 4
        add(box(3.0, 1.6, 0.2), "dark_opening", M(cx, 0, cz, 0, a, 0) @ M(0, 18.4, r * 0.55 * cos(pi / 8) + 0.05))
    for k in range(24):  # the continuous brackets under the top roof
        a = k * pi / 12
        add(box(0.28, 0.35, 1.6), wood, M(cx, 0, cz, 0, a, 0) @ M(0, 19.8, r * 0.55 * cos(pi / 8) + 0.6))
    add(lathe([(r * 0.55 + 1.6, 19.9), (r * 0.42, 22.0), (r * 0.18, 25.4), (0.0, 26.6)], 8, pi / 8), tile,
        M(cx, 0, cz), flat=True)  # the steep top roof
    add(lathe([(0.35, 26.4), (0.5, 27.2), (0.2, 28.0), (0.0, 29.0)], 8), "gilt", M(cx, 0, cz))
    # --- the entrance porch (x -21.6…-12.2, z 41.1…50.6): paired columns, a gabled tiled roof facing the street
    for x in (-21.0, -20.2, -13.6, -12.8):
        for z in (44.5, 50.0):
            add(cyl(0.3, 0.3, 6.5, 10), trim, M(x, 1.0 + 3.25, z))
    blk(-21.6, -12.2, 41.0, 50.6, 7.5, 8.3, trim)
    add(gable(9.4, 10.6, 3.2, 1.2, 8.3), tile, M(-16.9, 0, 45.8), flat=True)
    add(loft([[(-21.0, 8.3, 50.4), (-12.8, 8.3, 50.4), (-16.9, 11.2, 50.4)],
              [(-21.0, 8.3, 50.6), (-12.8, 8.3, 50.6), (-16.9, 11.2, 50.6)]]), trim)  # the gable's face
    add(box(3.4, 3.8, 0.3), wood, M(-16.9, 1.0 + 1.9, 41.05))  # the great door

    # --- the southern annexes (separate OSM buildings): two storeys, tiled hip roofs
    blk(-5.6, 45.4, -66.1, -50.2, 0.0, 8.0, wall)
    roof2(-5.6, 45.4, -66.1, -50.2, 8.0, True)
    for z in (-50.18, -66.12):
        windows(-4.0, 44.0, z, 1.2, 2.6, 12)
        windows(-4.0, 44.0, z, 4.6, 2.4, 12)
    blk(-29.2, -8.6, -65.7, -54.5, 0.0, 7.5, wall)
    roof2(-29.2, -8.6, -65.7, -54.5, 7.5, True)
