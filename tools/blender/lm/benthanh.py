# Chợ Bến Thành (Ben Thanh Market, Brossard et Maupin, 1912–1914; restored 1952, 1985, 2022).
# Facts: vi/en.wikipedia "Chợ Bến Thành" (read 2026-11-30): 13,056 m²; four gates (cửa Nam on Lê Lợi / Quách Thị Trang
# square with the clock tower, the city's unofficial emblem; cửa Bắc, cửa Đông, cửa Tây) each with three glazed clay
# relief panels (one 2.2 × 1.5 m above two 2.0 × 1.4 m); an iron-framed hall. Outline: OSM way 39514795 (139 × 99 m,
# rounded corners); the clock tower is its building:part (9.4 m square, 10 m behind the south front). Drawn from the
# Commons photo "Ben Thanh, Ciudad Ho Chi Minh, Vietnam, 2013-08-14, DD 01.JPG" (visual reference only), estimated:
# the gate block (14 m wide, 13.5 m to its cornice with the name), the tower (to 24.5 m, clocks of 1.6 m radius at 20 m,
# a pyramid roof with deep eaves to 27.6 m and the finial to 31 m), the front wings (10.5 m), the arcaded shops round
# the edge (7.5 m, 4.2 m bays), the hall's roofs (a cross of high naves, 18 m with their monitors, and lower halls).
@landmark("lma_benthanh", "hcm", "Q3232879", ao_r=4.0, night="flood",
          note="Ben Thanh Market: the south gate's clock tower, four gates, arcaded edge, cross-vaulted hall roofs")
def lma_benthanh(A, L):
    b = radians(149.6)  # the south gate faces Quách Thị Trang square (OSM axis 149.6°)
    A.front = b
    B = frame(b)
    wall = mat_add("bt_wall", "#e9d9a6", 0.85, 0.0)  # cream-yellow render
    white = mat_add("bt_trim", "#f3eddc", 0.8, 0.0)
    base = mat_add("bt_base", "#b9a27a", 0.9, 0.0)
    roof = mat_add("bt_roof", "#a9553a", 0.75, 0.0)  # the tower's tiles
    hall = mat_add("bt_hallroof", "#9b6a50", 0.8, 0.1)  # the hall's weathered tile and sheet roofs
    blue = mat_add("bt_clockblue", "#3b6fa8", 0.4, 0.0)
    add = lambda part, col, m=M(), **kw: A.add(part, col, B @ m, **kw)  # noqa: E731
    out = local(L, b)
    zf, zb, xs = 68.4, -68.6, 49.2  # the front, back and side lines of the outline

    # --- the edge: shops round the whole outline (7.5 m, parapet), arcaded outside -------------------------------------
    A.add_trim(prism(out, 7.5), wall, "plaster", B)
    A.add_trim(prism(offset(out, 0.25), 0.9), base, "stone_plinth", B)
    A.add_trim(prism(offset(out, 0.2), 0.6, 7.5), white, "stone_cornice", B)  # the cornice and parapet
    inner = offset(out, -8.0)
    sides = ((0.0, zf, 0.0, 2 * xs), (0.0, zb, pi, 2 * xs), (xs, 0.0, pi / 2, -zb + zf), (-xs, 0.0, -pi / 2, -zb + zf))
    for k, (fx, fz, ry, ln) in enumerate(sides):
        F = face(B, fx, fz, ry)
        n = int((ln - 12) / 4.2)
        for i in range(n):
            x = -ln / 2 + 6 + 4.2 * (i + 0.5) * (ln - 12) / (4.2 * n)
            if abs(x) < (17.0 if k == 0 else 8.5):  # the gates
                continue
            recessed_rect(A, F, x, 0.9, 3.2, 3.4, "glass_dark", white, d=0.22, fw=0.16, sill=False, mullion=True)
            opening(A, F, x, 4.6, 3.0, 2.6, "dark_opening", white, seg=16, fw=0.18, sill=False)
            A.add_trim(box(0.5, 7.0, 0.25), white, "stone", F @ M(x + 2.1, 3.5, 0.1))  # pilasters between bays

    # --- the hall behind: a cross of high naves (N–S and E–W) with raised monitors; lower halls in the four quadrants ---
    for w, l, ry in ((22.0, zf - zb - 16.0, 0.0), (22.0, 2 * xs - 16.0, pi / 2)):
        R = M(0, 0, 0, 0, ry, 0)
        A.add_trim(box(w, 12.5, l), wall, "plaster", B @ R @ M(0, 6.25, 0))
        add(gable(w, l, 4.0, 0.8, 12.5), hall, R)
        add(box(4.7, 2.0, l - 4.2), "dark_opening", R @ M(0, 17.2, 0))  # the monitor's recessed louvres
        nm = max(4, round((l - 4) / 6.0))
        for j in range(nm + 1):
            zz = -(l - 4) / 2 + (l - 4) * j / nm
            add(box(5.1, 2.0, 0.35), wall, R @ M(0, 17.2, zz))
        add(gable(6.0, l - 4, 1.4, 0.4, 18.2), hall, R)
    for sx in (1, -1):
        for sz in (1, -1):
            for k in range(2):  # two 15 m halls along the long axis in each quadrant
                x = sx * (11.0 + 7.55 + 15.1 * k)
                z0, z1 = (11.0, zf - 8.0) if sz > 0 else (zb + 8.0, -11.0)
                add(box(15.1, 9.0, z1 - z0), wall, M(x, 4.5, (z0 + z1) / 2))
                add(gable(15.1, z1 - z0, 3.2, 0.3, 9.0), hall, M(x, 0, (z0 + z1) / 2))

    # --- the south gate: arch, relief panels, the name, front wings; the clock tower over it --------------------------
    zt0, zt1 = 50.2, 59.6
    A.add_trim(box(14.0, 13.5, zf - zt1 + 0.4), wall, "plaster", B @ M(0, 6.75, (zf + zt1) / 2 + 0.2))
    F = face(B, 0, zf + 0.4)
    opening(A, F, 0, 0.0, 5.6, 8.8, "dark_opening", white, seg=16, fw=0.45)
    for x in (-5.6, -4.3, 4.3, 5.6):  # paired pilasters
        A.add_trim(box(0.7, 12.2, 0.4), white, "stone", F @ M(x, 6.1, 0.15))
    for s in (1, -1):  # the relief panels: one large over two small
        A.add(box(2.0, 1.4, 0.12), "tile_glazed_green", F @ M(s * 4.95, 9.4, 0.3))
        A.add(box(1.6, 1.2, 0.12), "tile_glazed_yellow", F @ M(s * 4.95, 6.2, 0.3))
        A.add(box(1.6, 1.2, 0.12), "tile_glazed_green", F @ M(s * 4.95, 4.4, 0.3))
    band(A, F, -7.2, 7.2, 12.2, 0.6, white, 0.45)
    band(A, F, -7.0, 7.0, 13.3, 0.5, white, 0.3)
    for i in range(12):  # "CHỢ BẾN THÀNH" in dark letters on the cornice
        if i in (3, 7):
            continue
        A.add(box(0.55, 0.85, 0.08), "black", F @ M(-4.4 + i * 0.8, 12.1, 0.5))
    for s in (1, -1):  # the front wings
        A.add_trim(box(9.5, 10.5, 9.0), wall, "plaster", B @ M(s * 11.75, 5.25, zf - 4.5 + 0.2))
        Fw = face(B, s * 11.75, zf + 0.2)
        for x in (-2.4, 2.4):
            recessed_rect(A, Fw, x, 1.0, 2.8, 3.2, "glass_dark", white, d=0.22, fw=0.16, sill=False, mullion=True)
            recessed_rect(A, Fw, x, 5.45, 2.2, 1.1, "dark_opening", white, d=0.18, fw=0.12, sill=True, mullion=True)
            A.add(box(1.2, 1.2, 0.1), "tile_glazed_yellow", Fw @ M(x, 8.4, 0.08))
        A.add_trim(box(0.6, 10.0, 0.35), white, "stone", Fw @ M(s * 4.6, 5.0, 0.1))
        band(A, Fw, -4.75, 4.75, 9.9, 0.6, white, 0.35)
    # the tower: 9.4 m square, three clocks, deep-eaved pyramid roof, finial
    A.add_trim(box(9.4, 24.5, zt1 - zt0), wall, "plaster", B @ M(0, 12.25, (zt0 + zt1) / 2))
    for fx, fz, ry in ((0, zt1, 0.0), (4.7, (zt0 + zt1) / 2, pi / 2), (-4.7, (zt0 + zt1) / 2, -pi / 2), (0, zt0, pi)):
        F = face(B, fx, fz, ry)
        for x in (-4.3, 4.3):
            A.add_trim(box(0.8, 10.5, 0.35), white, "stone", F @ M(x, 19.0, 0.12))
        band(A, F, -4.9, 4.9, 13.6, 0.5, white, 0.3)
        band(A, F, -4.9, 4.9, 23.6, 0.9, white, 0.45)
        if ry != pi:
            oculus(A, F, 0, 19.6, 1.85, blue, white, seg=24, d=0.24, fw=0.35)
            A.add(cyl(1.45, 1.45, 0.08, 24), "clock_face", F @ M(0, 19.6, 0.04, pi / 2, 0, 0))
            for ln, a in ((1.05, 2.1), (0.8, -1.0)):
                A.add(box(0.1, ln, 0.04), "black", F @ M(0, 19.6, 0.09, 0, 0, a) @ M(0, ln / 2, 0))
            recessed_rect(A, F, 0, 22.0, 3.6, 0.6, "dark_opening", white, d=0.18, fw=0.12, sill=False, mullion=True)
        else:
            opening(A, F, 0, 16.0, 1.6, 3.6, "glass_dark", white, seg=16)
    zc = (zt0 + zt1) / 2
    add(box(12.6, 0.4, 12.6), white, M(0, 24.7, zc))  # the eaves' soffit
    add(lathe([(9.2, 24.9), (0.6, 27.6)], 4, pi / 4), roof, M(0, 0, zc), flat=True)
    add(box(1.4, 1.2, 1.4), white, M(0, 28.0, zc))
    add(cyl(0.12, 0.35, 3.0, 16), "iron_dark", M(0, 30.1, zc))
    add(sphere(0.3, 16, 10), "iron_dark", M(0, 29.0, zc))

    # --- the north, east and west gates: a taller block with a big arch, panels and a cornice -------------------------
    for fx, fz, ry in ((0.0, zb, pi), (xs, 0.0, pi / 2), (-xs, 0.0, -pi / 2)):
        F = face(B, fx, fz, ry)
        A.add_trim(box(13.0, 11.0, 6.0), wall, "plaster", F @ M(0, 5.5, -2.6))
        opening(A, F, 0, 0.0, 5.0, 7.8, "dark_opening", white, seg=16, fw=0.4)
        for x in (-4.6, 4.6):
            A.add(box(0.8, 10.4, 0.35), white, F @ M(x, 5.2, 0.5))
            A.add(box(1.8, 1.3, 0.12), "tile_glazed_green", F @ M(x * 0.75, 8.8, 0.45))
        band(A, F, -6.7, 6.7, 10.4, 0.7, white, 0.7)
        A.add(xy_slab([(-3.5, 11.1), (3.5, 11.1), (0, 12.8)], -0.6, 0.6), wall, F)
    # ground context: the paved pavement round the market, the square's lamps before the south gate
    apron(A, B, out, 5.0)
    for x in (-20.0, 20.0):
        lamp(A, B, x, zf + 3.5, 5.0, 2)
