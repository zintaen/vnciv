# Nhà thờ chính tòa Đức Bà Sài Gòn (Notre-Dame Cathedral Basilica of Saigon, J. Bourard, 1877–1880; spires 1895).
# Facts: vi.wikipedia "Nhà thờ chính tòa Đức Bà Sài Gòn" (read 2026-11-30): 93 m long, 35 m at its widest, nave vault
# 21 m high; the two bell towers 36.6 m before 1895, 57 m with the iron spires added that year, 60.5 m to the top of the
# crosses (3.5 m × 2 m); unplastered red brick, Marseille roof tiles ("Guichard Carvin, Marseille"); facade toward the
# east; a central nave, two aisles and two rows of chapels; round rose windows and oculi. Outline, axis and size: OSM
# way 801950766 (89 × 34 m: front 27.5 m across the towers, transept 34 m, polygonal apse). Drawn from the Commons photos
# (visual reference only: "Ho Chi Minh City, Notre-Dame Basilica, 2020-01 CN-01.jpg", "Saigon Notre-Dame Basilica.jpg",
# "Behind the church DUC BA SAI GON (28840589742).jpg"), estimated: the tower stages (portal to 8.6 m, twin windows,
# oculus, belfry, cornice at 35.2 m), the central bay's gable peak 30.6 m, its clock (26.4 m) and rose window (19.2 m,
# 3 m radius), the aisle eaves 11.5 m, the clerestory eaves 22.5 m and ridge 28.5 m, the bays (5.6 m), the apse radii.
@landmark("lma_ducba", "hcm", "Q428129", ao_r=4.0, night="flood",
          note="Notre-Dame Saigon: twin brick towers with grey spires and crosses, rose window, gable clock, nave, transept, apse")
def lma_ducba(A, L):
    b = radians(134.0)  # the facade faces east-south-east down Đồng Khởi (OSM axis 134°)
    A.front = b
    B = frame(b)
    brick = mat_add("ducba_brick", "#b8694c", 0.85, 0.0)
    trim = mat_add("ducba_trim", "#d39a78", 0.8, 0.0)  # the paler brick and stone of bands, pilasters and surrounds
    plinth = mat_add("ducba_plinth", "#a89a88", 0.9, 0.0)
    roof = mat_add("ducba_roof", "#9c5638", 0.75, 0.0)  # Marseille tiles
    spire = mat_add("ducba_spire", "#9aa1a6", 0.4, 0.55)  # the iron spires, light grey
    glass = "glass_stained"
    c = 0.5  # the outline's centre line (frame x)
    zf, zt = 42.3, 33.3  # the facade's front and the towers' back
    add = lambda part, col, m=M(), **kw: A.add(part, col, B @ m, **kw)  # noqa: E731

    # --- the body: aisles + chapels (to 11.5 m), clerestory (22.5 m), transept, choir, apse --------------------------
    add(prism([(c - 14.0, -32.5), (c + 14.0, -32.5), (c + 14.0, zf + 0.3), (c - 14.0, zf + 0.3)], 0.9), plinth)
    for z0, z1 in ((0.0, zt), (-32.5, -13.3)):  # nave and choir
        add(box(26.8, 11.5, z1 - z0), brick, M(c, 5.75, (z0 + z1) / 2))
        add(box(10.0, 22.5, z1 - z0), brick, M(c, 11.25, (z0 + z1) / 2))
        for s in (1, -1):  # the aisles' lean-to roofs
            w = [(c + s * 14.0, 11.2), (c + s * 14.0, 11.7), (c + s * 4.9, 16.4), (c + s * 4.9, 15.9)]
            add(xy_slab(w, z0, z1), roof)
            add(box(0.35, 0.3, z1 - z0), trim, M(c + s * 13.55, 11.35, (z0 + z1) / 2))  # the aisle cornice
            add(box(0.35, 0.4, z1 - z0), trim, M(c + s * 5.15, 22.3, (z0 + z1) / 2))  # the clerestory cornice
    add(box(34.0, 22.5, 13.3), brick, M(c, 11.25, -6.65))  # transept
    add(box(10.0, 22.5, 13.3), brick, M(c, 11.25, -6.65))
    zr0, zr1 = -31.0, zt
    add(gable(10.0, zr1 - zr0, 6.0, 0.6, 22.5), roof, M(c, 0, (zr0 + zr1) / 2))
    add(gable(13.3, 34.0, 6.0, 0.6, 22.5), roof, M(c, 0, -6.65, 0, pi / 2, 0))
    add(box(0.12, 0.7, zr1 - zr0 - 2), "iron_dark", M(c, 28.85, (zr0 + zr1) / 2))  # the iron cresting on the ridges
    add(box(32.0, 0.7, 0.12), "iron_dark", M(c, 28.85, -6.65))
    # the apse: the upper apse (half decagon, r 5) and the ring of chapels (r 13.8) with their sloping roof
    up = halfpoly(5.0, 5, -31.0, c)
    add(prism(up, 22.5), brick)
    add(loft([[(x, 22.4, z) for x, z in halfpoly(5.6, 5, -31.0, c)], [(x, 28.5, z) for x, z in halfpoly(0.35, 5, -31.0, c)]]), roof)
    ch = halfpoly(13.8, 5, -32.5, c)
    add(prism(ch, 11.5), brick)
    add(loft([[(x, 11.2, z) for x, z in halfpoly(14.3, 5, -32.5, c)], [(x, 11.7, z) for x, z in halfpoly(14.3, 5, -32.5, c)],
              [(x, 16.0, z) for x, z in halfpoly(4.9, 5, -32.5, c)]]), roof)

    def facets(poly, cz):
        for k in range(len(poly) - 1):
            (x0, z0), (x1, z1) = poly[k], poly[k + 1]
            mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
            yield mx, mz, atan2(mx - c, mz - cz), hypot(x1 - x0, z1 - z0)

    for mx, mz, ry, w in facets(up, -31.0):
        F = face(B, mx, mz, ry)
        oculus(A, F, 0, 18.6, 0.85, glass, trim, seg=16)
        opening(A, F, 0, 13.0, 1.3, 3.0, glass, trim)
    for mx, mz, ry, w in facets(ch, -32.5):
        F = face(B, mx, mz, ry)
        opening(A, F, 0, 4.0, 1.5, 3.8, glass, trim)
        band(A, F, -w / 2, w / 2, 0.9, 0.5, trim, 0.15)
        for s in (1, -1):
            A.add(box(0.9, 10.8, 0.8), brick, F @ M(s * w / 2, 5.4, 0.2))  # buttresses at the chapels' corners

    # the side walls: a buttress between bays, an arched window per bay in the aisles and the clerestory
    bays = [z for z in [1.0 + 5.6 * k + 2.8 for k in range(6)]] + [-32.5 + 6.4 * k + 3.2 for k in range(3)]
    for s in (1, -1):
        ry = s * pi / 2
        for z in bays:
            F = face(B, c + s * 13.4, z, ry)
            opening(A, F, 0, 4.0, 1.6, 4.0, glass, trim)
            A.add(box(0.9, 11.0, 0.9), brick, F @ M(2.8, 5.5, 0.3))  # the buttress between this bay and the next
            F2 = face(B, c + s * 5.0, z, ry)
            opening(A, F2, -0.9, 17.0, 1.0, 3.2, glass, trim)
            opening(A, F2, 0.9, 17.0, 1.0, 3.2, glass, trim)
        # the transept's ends: two doors, three windows, a rose window and the brick gable over the roof's end
        F = face(B, c + s * 17.0, -6.65, ry)
        for x in (-3.0, 3.0):
            opening(A, F, x, 0.9, 2.2, 5.0, "wood_dark", trim)
        for x in (-3.6, 0.0, 3.6):
            opening(A, F, x, 8.4, 1.3, 3.4, glass, trim)
        oculus(A, F, 0, 16.4, 2.6, glass, trim, seg=16, fw=0.4)
        band(A, F, -6.65, 6.65, 22.0, 0.5, trim, 0.3)
        A.add(xy_slab([(-6.95, 22.4), (6.95, 22.4), (0, 28.95)], 0.0, 0.35), trim, F)
        A.add(xy_slab([(-6.4, 22.5), (6.4, 22.5), (0, 28.5)], 0.0, 0.42), brick, F)
        A.add(box(0.2, 1.6, 0.2), "iron_dark", F @ M(0, 29.7, 0.2))
        A.add(box(0.9, 0.2, 0.2), "iron_dark", F @ M(0, 30.0, 0.2))

    # --- the facade: two square towers (9 m) with grey spires, the central bay with portal, rose window, gable clock -----
    Ff = face(B, 0, zf)  # the towers' front plane
    for s in (1, -1):
        tx = c + s * 9.25
        add(box(9.0, 36.6, zf - zt), brick, M(tx, 18.3, (zf + zt) / 2), bev=0.08)
        for fr, (fx, fz, ry) in enumerate(((tx, zf, 0.0), (tx + s * 4.5, (zf + zt) / 2, s * pi / 2), (tx, zt, pi))):
            F = face(B, fx, fz, ry)
            if fr == 0:
                opening(A, F, 0, 0.0, 3.4, 7.4, "wood_dark", trim)
            if fr < 2:
                for x in (-0.95, 0.95):
                    opening(A, F, x, 10.4, 1.15, 3.8, "glass_dark", trim)
                    opening(A, F, x, 16.3, 1.15, 4.6, "glass_dark", trim)
                oculus(A, F, 0, 22.5, 0.9, "glass_dark", trim, seg=16)
            for x in (-1.0, 1.0):  # the belfry
                opening(A, F, x, 26.8, 1.35, 7.2, "dark_opening", trim, pointed=0.4)
                for k in range(6):  # its louvres
                    A.add(box(1.2, 0.12, 0.12), "wood_dark", F @ M(x, 27.6 + k * 0.85, 0.28, -0.5, 0, 0))
            for y, h in ((8.6, 0.6), (15.0, 0.5), (23.9, 0.6), (34.6, 2.0)):
                if fr == 2 and y < 20:
                    continue
                band(A, F, -4.6, 4.6, y, h, trim, 0.35 if h > 1 else 0.22)
            for x in (-4.3, 4.3):  # the corner pilasters
                A.add(box(0.7, 34.6 - (20.0 if fr == 2 else 0.0), 0.35), trim, F @ M(x, (34.6 + (20.0 if fr == 2 else 0.0)) / 2, 0.12))
        # the top: a parapet, four pinnacles, the octagonal spire with four gabled lucarnes and its cross
        add(box(9.6, 1.0, 9.6), trim, M(tx, 37.1, (zf + zt) / 2))
        for px in (-3.9, 3.9):
            for pz in (-3.9, 3.9):
                add(box(0.8, 2.2, 0.8), trim, M(tx + px, 38.7, (zf + zt) / 2 + pz))
                add(cone(0.6, 2.6, 4, pi / 4), spire, M(tx + px, 41.1, (zf + zt) / 2 + pz))
        add(lathe([(3.3, 37.5), (3.0, 39.0), (0.2, 56.6), (0.0, 57.0)], 8, pi / 8), spire, M(tx, 0, (zf + zt) / 2), flat=True)
        for k in range(4):
            R = M(tx, 0, (zf + zt) / 2, 0, k * pi / 2, 0)
            add(box(1.5, 3.2, 2.0), spire, R @ M(0, 39.4, 2.6))
            add(gable(1.7, 2.2, 1.6, 0.0, 41.0), spire, R @ M(0, 0, 2.65))
            opening(A, B @ R @ M(0, 0, 3.60), 0, 38.4, 0.8, 2.2, "dark_opening", spire, seg=16, d=0.16, fw=0.16, sill=False)
            add(cone(0.2, 1.4, 16), spire, R @ M(0, 43.2, 3.6))
        add(box(0.28, 3.5, 0.28), "iron_dark", M(tx, 58.75, (zf + zt) / 2))
        add(box(2.0, 0.28, 0.28), "iron_dark", M(tx, 59.4, (zf + zt) / 2))
    # the central bay, 0.7 m behind the towers' fronts
    zc = zf - 0.7
    add(box(9.5, 24.0, zc - zt), brick, M(c, 12.0, (zc + zt) / 2), bev=0.06)
    F = face(B, c, zc)
    opening(A, F, 0, 0.0, 4.0, 8.0, "wood_dark", trim)
    band(A, F, -4.75, 4.75, 8.6, 0.6, trim, 0.3)
    for x in (-2.8, -1.4, 0.0, 1.4, 2.8):  # the small arcade under the rose
        opening(A, F, x, 11.2, 0.9, 2.6, "dark_opening", trim, fw=0.15)
    band(A, F, -4.75, 4.75, 14.6, 0.4, trim, 0.25)
    oculus(A, F, 0, 19.2, 3.0, glass, trim, seg=24, fw=0.5)
    for k in range(8):  # the rose's spokes (inside the recessed bezel)
        A.add(box(0.14, 5.8, 0.08), trim, F @ M(0, 19.2, 0.08, 0, 0, k * pi / 8))
    band(A, F, -4.75, 4.75, 23.5, 0.6, trim, 0.35)
    A.add(xy_slab([(-5.2, 23.9), (5.2, 23.9), (0, 31.1)], -(zc - zt), 0.3), trim, F)
    A.add(xy_slab([(-4.5, 24.1), (4.5, 24.1), (0, 30.3)], -(zc - zt), 0.36), brick, F)
    oculus(A, F, 0, 26.4, 1.0, "clock_face", trim, seg=20, d=0.35)
    for k, ln in ((0, 0.75), (1, 0.55)):  # the hands (ten past ten, recessed cleanly on clock face)
        A.add(box(0.08, ln, 0.04), "black", F @ M(0, 26.4, 0.06, 0, 0, (-1.0 if k else 2.1)) @ M(0, ln / 2, 0))
    A.add(box(0.2, 1.8, 0.2), "iron_dark", F @ M(0, 31.9, 0.15))
    A.add(box(1.0, 0.2, 0.2), "iron_dark", F @ M(0, 32.3, 0.15))
    for s in (1, -1):  # the steps up to the three doors
        add(box(9.0, 0.3, 1.2), plinth, M(c + s * 9.25, 0.75, zf + 0.6))
    add(box(9.5, 0.3, 1.9), plinth, M(c, 0.75, zc + 0.95))
    # ground context: the paved close round the church, the square's lamps before the front
    apron(A, B, local(L, b), 4.0)
    for x in (-15.0, 16.0):
        lamp(A, B, x, zf + 5.0, 4.5, 3)
