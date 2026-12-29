# Trụ sở UBND TP. Hồ Chí Minh (Hôtel de Ville de Saïgon, P. Gardès, 1898–1908, opened 1909).
# Facts: vi/en.wikipedia "Trụ sở Ủy ban nhân dân Thành phố Hồ Chí Minh" / "Ho Chi Minh City Hall" (read 2026-11-30):
# 30 m high; 7,500 m² of grounds; modelled on the Paris Hôtel de Ville and the belfries of northern France: a central
# clock tower with the flag at its top over a hall, two symmetrical attic pavilions, lower wings (single-storey at first,
# raised a floor in the 1940s); reliefs of Marianne on the tower, Corinthian columns, five arched iron gates; the front
# faces Nguyễn Huệ boulevard; later blocks behind and at the ends (1966, 1990, 1998). OSM way 341504305: the whole block
# (199 × 44 m, 9.6 m), its front's 27 m central projection on the axis of Nguyễn Huệ (the Hồ Chí Minh statue). Drawn from
# the Commons photo "Ho Chi Minh City, City Hall, 2020-01 CN-02.jpg" (visual reference only), estimated: the old
# building's 61 m front (central section 12 m, inner pavilions 7.5 m with curved orange domes to 19.3 m, wings 6 m, end
# pavilions 11 m with red hipped roofs to 14.5 m), the cornices (13 m centre, 11.5 m wings), the tower (4.8 m, clocks at
# 18.5 m, lantern, cupola to 27.5 m, finial to 30 m, flagstaff to 36 m); the later blocks as plain two-storey ranges.
@landmark("lma_ubnd", "hcm", "Q2227195", ao_r=3.0, night="flood",
          note="Saigon City Hall: clock tower with flag, orange-domed pavilions, colonnaded centre, red-roofed end pavilions")
def lma_ubnd(A, L):
    b = radians(131.0)  # the front faces south-east down Nguyễn Huệ (OSM axis 41° + 90°)
    A.front = b
    B = frame(b)
    wall = mat_add("ub_wall", "#efdfb2", 0.85, 0.0)  # the pale yellow render
    white = mat_add("ub_trim", "#f8f4e8", 0.75, 0.0)
    dome = mat_add("ub_dome", "#d27238", 0.7, 0.0)  # the pavilions' orange tiles
    roof = mat_add("ub_roof", "#c15a3a", 0.75, 0.0)
    add = lambda part, col, m=M(), **kw: A.add(part, col, B @ m, **kw)  # noqa: E731
    cx, zf, zp, zb = -5.8, 13.4, 15.6, -10.8  # the tower's axis, the wings' front, the projection's front, the back

    # --- the later blocks: the rest of the outline as a plain two-storey range with windows ------------------------------
    out = local(L, b)
    late = offset(out, -0.6)
    add(prism(late, 9.6), wall)
    add(prism(offset(out, -0.3), 0.6, 9.4), white)
    turn = 1 if sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(late, late[1:] + late[:1])) > 0 else -1
    for p, q in zip(late, late[1:] + late[:1]):  # the windows, on every stretch of that wall which looks to the street
        w, ry = hypot(q[0] - p[0], q[1] - p[1]), atan2(turn * (q[1] - p[1]), -turn * (q[0] - p[0]))
        if w < 5 or cos(ry) < 0.5:
            continue
        mx = (p[0] + q[0]) / 2
        bays(A, face(B, mx, (p[1] + q[1]) / 2, ry), -w / 2 + 1, w / 2 - 1, 3.6,
             [(1.2, 1.4, 2.4, "glass_dark", white, 0), (5.6, 1.4, 2.4, "glass_dark", white, 0)],
             skip=[((cx - 31 - mx) / cos(ry), (cx + 31 - mx) / cos(ry))])  # (the old building stands before it there)

    # --- the old building -----------------------------------------------------------------------------------------------
    parts_ = [  # (x0, x1 from the axis, z front, cornice) for one half; mirrored
        (0.0, 6.0, zp, 13.0), (6.0, 13.5, zp, 13.0), (13.5, 19.5, zf, 11.5), (19.5, 30.5, zf + 0.6, 11.5)]
    for s in (1, -1):
        for x0, x1, z1, h in parts_:
            xa, xb = sorted((cx + s * x0, cx + s * x1))
            add(box(xb - xa, h, z1 - zb), wall, M((xa + xb) / 2, h / 2, (z1 + zb) / 2))
            add(box(xb - xa + 0.3, 0.6, z1 - zb + 0.3), white, M((xa + xb) / 2, h - 0.3, (z1 + zb) / 2))
            add(box(xb - xa + 0.2, 1.0, z1 - zb + 0.2), "stone_light", M((xa + xb) / 2, 0.5, (z1 + zb) / 2))
        # the roofs: a hipped roof over each end pavilion, the curved orange dome of each inner pavilion, low roofs between
        ex = cx + s * 25.0
        add(hip(11.0, zf + 0.6 - zb, 3.0, 11.5), roof, M(ex, 0, (zf + 0.6 + zb) / 2))
        px = cx + s * 9.75
        add(mansard(7.9, 9.0, 5.6, 3.0, 13.2, curve=1.2, n=5), dome, M(px, 0, zp - 4.6))
        add(box(1.6, 0.8, 3.4), dome, M(px, 19.1, zp - 4.6))
        add(box(0.12, 1.0, 3.2), "iron_dark", M(px, 20.0, zp - 4.6))  # the cresting
        add(hip(6.0, zf - zb - 0.4, 1.4, 11.5), "slate", M(cx + s * 16.5, 0, (zf + zb) / 2))
        add(hip(7.5, zp - zb - 9.4, 1.4, 13.0), "slate", M(px, 0, (zp - 9.0 + zb) / 2))
    add(hip(12.0, zp - zb, 2.0, 13.0), "slate", M(cx, 0, (zp + zb) / 2))

    # the front: ground-floor arcades and upper windows; paired columns on the centre and the inner pavilions
    for s in (1, -1):
        Fe = face(B, cx + s * 25.0, zf + 0.6)  # end pavilion
        bays(A, Fe, -5.0, 5.0, 3.3, [(0.9, 2.0, 4.0, "glass_dark", white, 6), (6.4, 1.8, 3.4, "glass_dark", white, 6)],
             pil=(white, 0.45, 11.2))
        balustrade(A, Fe, -5.5, 5.5, 11.5, white, 0.8, 0.3)
        Fw = face(B, cx + s * 16.5, zf)  # wing: an open arcade below, windows above
        bays(A, Fw, -3.0, 3.0, 3.0, [(0.9, 2.2, 4.2, "dark_opening", white, 6), (6.4, 1.6, 3.2, "glass_dark", white, 6)])
        balustrade(A, Fw, -3.0, 3.0, 11.5, white, 0.8, 0.3)
        Fi = face(B, cx + s * 9.75, zp)  # inner pavilion
        opening(A, Fi, 0, 0.9, 2.6, 4.6, "dark_opening", white, seg=16, fw=0.35)
        opening(A, Fi, 0, 6.6, 2.2, 3.8, "glass_dark", white, seg=16, fw=0.3)
        A.add(box(3.0, 0.3, 0.9), white, Fi @ M(0, 6.4, 0.45))  # balcony
        for x in (-3.2, -2.4, 2.4, 3.2):
            A.add_trim(cyl(0.22, 0.25, 6.6, 16), white, "stone", Fi @ M(x, 6.0 + 3.3, 0.45))
        A.add(xy_slab([(-3.6, 12.6), (3.6, 12.6), (2.6, 13.6), (0, 14.4), (-2.6, 13.6)], -0.3, 0.5), white, Fi)  # pediment
        A.add(box(2.2, 1.4, 0.6), white, Fi @ M(0, 11.4, 0.5))  # the sculpted group
        A.add_trim(box(0.8, 10.0, 0.4), white, "stone", Fi @ M(s * 3.55, 5.0, 0.15))
    Fc = face(B, cx, zp)  # the centre: three arches below, three windows with a balustrade, columns, a curved pediment
    for x in (-3.6, 0.0, 3.6):
        opening(A, Fc, x, 0.9, 2.6, 5.0, "dark_opening", white, seg=16, fw=0.3)
        opening(A, Fc, x, 7.0, 2.0, 3.6, "glass_dark", white, seg=16, fw=0.3)
    for x in (-5.4, -1.8, 1.8, 5.4):
        A.add_trim(cyl(0.26, 0.3, 6.0, 16), white, "stone", Fc @ M(x, 6.3 + 3.0, 0.4))
    balustrade(A, Fc, -5.8, 5.8, 6.4, white, 0.7, 0.6)
    A.add(xy_slab([(x, y + 12.6) for x, y in arch(9.0, 3.4, 16)], -0.5, 0.5), white, Fc)  # the curved pediment
    A.add(box(3.0, 1.8, 0.8), white, Fc @ M(0, 14.0, 0.3))  # Marianne between the two angels
    for s in (1, -1):
        A.add(capsule(0.35, 0.9, 16, 8), white, Fc @ M(s * 2.2, 13.9, 0.3, 0, 0, s * 0.5))

    # --- the clock tower -----------------------------------------------------------------------------------------------
    tz = zp - 4.0
    A.add_trim(box(5.6, 1.2, 5.6), white, "stone_cornice", B @ M(cx, 13.6, tz))
    A.add_trim(box(4.8, 9.5, 4.8), wall, "plaster", B @ M(cx, 13.0 + 4.75, tz))
    for k in range(4):
        R = M(cx, 0, tz, 0, k * pi / 2, 0)
        Ft = B @ R @ M(0, 0, 2.4)
        oculus(A, Ft, 0, 18.5, 1.0, "clock_face", white, seg=20, d=0.22, fw=0.25)
        for ln, a in ((0.7, 2.1), (0.5, -1.0)):
            A.add(box(0.07, ln, 0.04), "black", Ft @ M(0, 18.5, 0.05, 0, 0, a) @ M(0, ln / 2, 0))
        opening(A, Ft, 0, 14.4, 1.1, 2.4, "dark_opening", white, seg=16, d=0.16, fw=0.18, sill=True)
        add(box(0.5, 9.2, 0.5), white, R @ M(2.25, 17.8, 2.25))  # (one per turn: four corners)
    A.add_trim(box(5.4, 0.7, 5.4), white, "stone_cornice", B @ M(cx, 22.6, tz))
    add(box(2.5, 3.0, 2.5), "dark_opening", M(cx, 24.4, tz))  # recessed core inside open lantern colonnade
    for px in (-1.6, 1.6):
        for pz in (-1.6, 1.6):
            A.add_trim(cyl(0.18, 0.18, 3.0, 16), white, "stone", B @ M(cx + px, 24.4, tz + pz))
    A.add_trim(box(4.0, 0.5, 4.0), white, "stone_cornice", B @ M(cx, 26.1, tz))
    add(lathe([(1.9, 26.3), (1.7, 27.0), (1.0, 27.8), (0.35, 28.3), (0.2, 29.2), (0.0, 30.0)], 20, pi / 20), "zinc", M(cx, 0, tz))
    add(cyl(0.07, 0.09, 6.0, 16), "steel", M(cx, 33.0, tz))
    vn_flag(A, B @ M(cx, 34.8, tz), 3.0)
    # ground context: the paved apron, the railing on stone posts with its five gates before the old building
    apron(A, B, out, 3.0)
    # (no source maps the railing; it must stand between the door's steps, OSM way 341504337, 1.3 m out, and the kerb of
    # Lê Thánh Tôn, 2.9 m out: OSM's street axis is 7.8 m from the projection. At 7 m, as before, it stood in mid-street)
    zr = zp + 1.7
    gates = [(-21.5, 2.3), (-7.0, 1.8), (0.0, 1.8), (7.0, 1.8), (21.5, 2.3)]  # (place, half width; the outer ones for the
    # driveway through the right wing, OSM way/1242943083 and its gate node/3486809796; the left one its mirror)
    edges = [-31.0] + [g + s * w for g, w in gates for s in (-1, 1)] + [31.0]
    for k in range(0, len(edges), 2):
        fence(A, B, [(cx + edges[k], zr), (cx + edges[k + 1], zr)], 1.8, 2.4)
    for g, w in gates:
        for s in (-1, 1):
            add(box(0.7, 3.0, 0.7), "stone_light", M(cx + g + s * (w + 0.1), 1.5, zr))
            add(sphere(0.3, 16, 10), "lamp_globe", M(cx + g + s * (w + 0.1), 3.3, zr))
