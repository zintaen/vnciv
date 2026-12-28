# Nhà hát Thành phố (Saigon Opera House, Opéra de Saïgon, E. Ferret, F. Ferret and E. Guichard, 1898–1900).
# Facts: vi/en.wikipedia "Nhà hát Thành phố Hồ Chí Minh" (read 2026-11-30): Flamboyant style of the Third Republic, the
# front after the Petit Palais; a ground floor and two upper levels; two statues of the muses, garlands and two lamps on
# the front, removed in 1943 and restored in 1998; a tiled roof rebuilt like the 1900 one. OSM way 801710792: the outline
# (32.5 × 65 m, the stepped front toward Lam Sơn square, the stage end toward Công trường Lam Sơn's back) and height 26 m.
# Drawn from the Commons photo "Lascar Municipal Theatre (4608017466).jpg" (visual reference only), estimated: the base
# (3.6 m), the cornice (14 m) and balustrade, the great arch (12.4 m wide, its crown at 18.6 m) with its lunette, three
# windows and balcony, the paired columns, the two caryatid muses by the doors, the crowning group (to 21.5 m), the red
# hipped roofs (front block 20 m, stage house to 24 m), the wings' arched windows and the steps.
@landmark("lma_nhahat", "hcm", "Q1949129", ao_r=3.0, night="flood",
          note="Saigon Opera House: great front arch with lunette and muses, paired columns, red hipped roofs, stage house")
def lma_nhahat(A, L):
    b = radians(222.3)  # the front faces south-west down Lê Lợi (OSM axis 42.3° + 180°)
    A.front = b
    B = frame(b)
    wall = mat_add("nh_wall", "#ede6d4", 0.8, 0.0)
    white = mat_add("nh_trim", "#f7f4ea", 0.7, 0.0)
    base = mat_add("nh_base", "#b98c70", 0.9, 0.0)  # the pinkish-brown base storey
    roof = mat_add("nh_roof", "#b3322a", 0.7, 0.0)  # the red tiles
    add = lambda part, col, m=M(), **kw: A.add(part, col, B @ m, **kw)  # noqa: E731
    W, zf, zw, zb = 16.2, 32.7, 29.7, -32.3

    # --- the masses: the front block (to 14 m + balustrade), the stage house behind (to 17.5 m), their roofs ----------
    add(box(2 * W, 14.0, zw - 12.0), wall, M(0, 7.0, (zw + 12.0) / 2))
    add(box(2 * W + 0.4, 3.6, zw - 12.0 + 0.4), base, M(0, 1.8, (zw + 12.0) / 2))
    add(box(2 * W - 1.0, 17.5, 12.0 - zb), wall, M(0, 8.75, (12.0 + zb) / 2))
    add(box(2 * W - 0.6, 3.6, 12.0 - zb + 0.4), base, M(0, 1.8, (12.0 + zb) / 2))
    add(box(2 * W + 0.8, 0.7, zw - 12.0 + 0.8), white, M(0, 13.75, (zw + 12.0) / 2))  # cornice
    add(box(2 * W - 0.4, 0.6, 12.0 - zb + 0.4), white, M(0, 17.3, (12.0 + zb) / 2))
    add(box(2 * W - 1.6, 1.0, zw - 12.0 - 1.6), wall, M(0, 14.45, (zw + 12.0) / 2 - 0.3))  # the attic the roof stands on, behind the balustrade
    add(mansard(2 * W - 1.6, zw - 12.0 - 1.6, 4.6, 5.2, 14.9, curve=0.6), roof, M(0, 0, (zw + 12.0) / 2 - 0.3))
    add(hip(2 * W - 1.6, 12.0 - zb - 1.0, 6.5, 17.6), roof, M(0, 0, (12.0 + zb) / 2))
    # the wing pavilions' own roofs at the front corners
    for s in (1, -1):
        add(box(6.6, 1.0, 6.6), wall, M(s * 12.8, 14.45, zw - 3.6))
        add(mansard(6.6, 6.6, 3.6, 2.4, 14.9, curve=0.5), roof, M(s * 12.8, 0, zw - 3.6))

    # --- the sides and back: two rows of arched windows ---------------------------------------------------------------
    for s in (1, -1):
        F = face(B, s * W, (zw + 12.0) / 2, s * pi / 2)
        bays(A, F, -(zw - 12.0) / 2 + 0.5, (zw - 12.0) / 2 - 0.5, 4.2,
             [(1.0, 1.2, 1.6, "glass_dark", None, 0), (6.6, 1.8, 3.8, "glass_dark", white, 6)], pil=(white, 0.6, 13.6))
        balustrade(A, F, -(zw - 12.0) / 2, (zw - 12.0) / 2, 14.1, white, 0.8, 0.3)
        F = face(B, s * (W - 0.5), (12.0 + zb) / 2, s * pi / 2)
        bays(A, F, -(12.0 - zb) / 2 + 1, (12.0 - zb) / 2 - 1, 4.4,
             [(1.0, 1.2, 1.6, "glass_dark", None, 0), (6.6, 1.6, 3.4, "glass_dark", white, 6), (13.0, 1.2, 2.6, "glass_dark", white, 0)],
             pil=(white, 0.6, 17.0))
    F = face(B, 0, zb, pi)
    bays(A, F, -W + 2, W - 2, 4.4, [(1.0, 2.0, 3.0, "wood_dark", None, 0), (8.0, 1.6, 3.4, "glass_dark", white, 6)])

    # --- the front ------------------------------------------------------------------------------------------------------
    for s in (1, -1):  # the wing pavilions: an arched window in a carved frame, a relief panel, the small base window
        Fw = face(B, s * 12.8, zw)
        opening(A, Fw, 0, 6.8, 2.1, 4.0, "glass_dark", white, seg=16, fw=0.4)
        A.add_trim(box(2.4, 0.3, 0.6), white, "stone_cornice", Fw @ M(0, 6.6, 0.3))  # the sill
        A.add_trim(cyl(0.8, 0.8, 0.18, 20), white, "stone", Fw @ M(0, 11.9, 0.08, pi / 2, 0, 0))  # the cartouche
        recessed_rect(A, Fw, 0, 1.1, 1.0, 1.0, "glass_dark", white, d=0.18, fw=0.14, sill=True)
        for x in (-3.3, 3.3):
            A.add_trim(box(0.6, 10.2, 0.35), white, "stone", Fw @ M(x, 8.7, 0.12))
        balustrade(A, Fw, -3.4, 3.4, 14.1, white, 0.8, 0.35)
        # the links between the pavilions and the arch, stepped forward
        A.add_trim(box(3.3, 14.0, 2.2), wall, "plaster", B @ M(s * 7.8, 7.0, zw + 1.1))
        A.add_trim(box(3.5, 3.6, 2.6), base, "stone_plinth", B @ M(s * 7.8, 1.8, zw + 1.1))
        Fl = face(B, s * 7.8, zw + 2.2)
        recessed_rect(A, Fl, 0, 6.7, 1.2, 2.6, "glass_dark", white, d=0.20, fw=0.14, sill=True, mullion=True)
        A.add_trim(box(1.4, 1.6, 0.14), white, "stone", Fl @ M(0, 11.4, 0.05))
        balustrade(A, Fl, -1.65, 1.65, 14.1, white, 0.8, 0.3)
    # the central bay and its great arch
    zc = zf
    add(xy_slab(arch(12.4, 18.6, 16), zw, zc), wall)
    A.add_trim(box(12.8, 3.6, zc - zw + 0.4), base, "stone_plinth", B @ M(0, 1.8, (zc + zw) / 2))
    F = face(B, 0, zc)
    ring_ = [(6.0 * cos(pi * k / 24), 12.4 + 6.0 * sin(pi * k / 24), 0.35) for k in range(25)]
    A.add(sweep(ring_, 0.45, 16), white, F)  # the arch's moulding
    for s in (1, -1):
        A.add_trim(box(0.9, 8.8, 0.7), white, "stone", F @ M(s * 6.0, 8.0, 0.2))  # its jambs
        A.add_trim(box(2.3, 3.6, 2.0), base, "stone_plinth", F @ M(s * 7.45, 1.8, 0.1))  # the paired columns, on their pedestal
        A.add_trim(box(2.3, 0.7, 2.0), white, "stone_cornice", F @ M(s * 7.45, 13.95, 0.1))  # and what they carry
        for x in (6.9, 8.0):
            A.add_trim(cyl(0.32, 0.36, 9.6, 16), white, "stone", F @ M(s * x, 3.6 + 4.8, 0.5 if x < 7 else 0.6))
            A.add_trim(box(0.9, 0.6, 0.9), white, "stone_cornice", F @ M(s * x, 13.5, 0.5))
    A.add_trim(_arch_surround_mesh(9.4, 4.7, 0.28, -0.02, 0.22, 16), white, "stone", F @ M(0, 12.2, 0))
    A.add(xy_slab([(x, y + 12.2) for x, y in arch(9.4, 4.7, 16)], -0.01, 0.03), "dark_opening", F)  # recessed lunette
    A.add(xy_slab([(x, y + 12.6) for x, y in arch(5.2, 2.6, 16)], 0.03, 0.06), "glass_dark", F)
    for x in (-3.1, 0.0, 3.1):  # the three windows behind the balcony
        opening(A, F, x, 7.6, 2.0, 3.6 if x else 3.9, "glass_dark", white, seg=16, fw=0.3)
    A.add_trim(box(9.6, 0.35, 1.2), white, "stone_cornice", F @ M(0, 7.1, 0.6))  # the balcony
    for y in (7.3, 8.05):
        A.add(box(9.6, 0.07, 0.08), "iron_dark", F @ M(0, y, 1.15))
    for k in range(25):
        A.add(box(0.05, 0.78, 0.05), "iron_dark", F @ M(-4.75 + 9.5 * k / 24, 7.68, 1.15))
    band(A, F, -5.6, 5.6, 5.6, 0.7, white, 0.4)
    for x in (-3.0, 0.0, 3.0):  # the recessed glazed doors
        recessed_rect(A, F, x, 1.7, 2.2, 3.2, "glass_dark", white, d=0.22, fw=0.16, sill=False, mullion=True)
    for s in (1, -1):  # the two muses (caryatids) on their pedestals by the doors
        A.add_trim(box(1.0, 1.6, 1.0), white, "stone", F @ M(s * 1.5, 1.6 + 0.8, 0.8))
        A.add(capsule(0.32, 1.4, 16, 8), white, F @ M(s * 1.5, 4.2, 0.8))
        A.add(sphere(0.22, 16, 10), white, F @ M(s * 1.5, 5.3, 0.8))
        A.add(box(0.9, 0.4, 0.9), white, F @ M(s * 1.5, 5.75, 0.8))
    # the crowning group: a cartouche, a seated figure and two great wings spread over the arch
    A.add_trim(box(2.4, 1.6, 0.8), white, "stone", F @ M(0, 19.2, 0.0))
    A.add(capsule(0.4, 0.9, 16, 8), white, F @ M(0, 20.6, 0.0))
    A.add(sphere(0.28, 16, 10), white, F @ M(0, 21.75, 0.0))
    for s in (1, -1):
        wing = [(0.3, 20.1), (1.6, 20.0), (2.9, 20.5), (3.6, 21.3), (3.3, 22.0), (2.2, 22.3), (1.1, 21.8), (0.3, 21.0)]
        A.add(xy_slab([(s * x, y) for x, y in wing], -0.12, 0.12), white, F)
    # the steps up to the doors
    for k in range(6):
        add(box(12.4 - 0.0 * k, 0.28, 3.0 - k * 0.5), "stone_light", M(0, 0.14 + k * 0.28, zc + 1.5 - k * 0.25))
    # ground context: the paved forecourt and the two lamp standards restored in 1998 beside the steps
    apron(A, B, local(L, b), 4.0)
    for s in (1, -1):
        lamp(A, B, s * 7.6, zc + 2.6, 5.0, 4)
        add(box(1.2, 1.4, 1.2), "stone_light", M(s * 7.6, 0.7, zc + 2.6))
