# --- Nhà hát Lớn Hà Nội (Hanoi Opera House, Harlay & Broyer, 1901–1911) -------------------------------------------------
# Measured: the OpenStreetMap outline (way 37933050) and its 8 building:parts in landmarks.json give the plan: the two
# domed front pavilions (7 × 7 m), the porch between them, the front block (20 × 16 m), the side domed pavilions, the
# round-ended auditorium, the stage house and the rear block; the long axis (105.7°) puts the front on Tràng Tiền /
# Quảng trường Cách mạng Tháng Tám, facing 285.7° (west-north-west). vi.wikipedia "Nhà hát Lớn Hà Nội" (read
# 2026-11-30): 87 m long, 30 m wide on average, the highest roof 34 m above the street; mansard roofs; auditorium
# 24 × 24 m. OSM building:colour #FAEBBC (walls), roof:colour #70746B (slate).
# Drawn, not measured (Wikimedia Commons photos as reference, e.g. commons.wikimedia.org/wiki/Category:Hanoi_Opera_House):
# storey and cornice heights (OSM's 12.8–17.6 m part heights read as eaves), the domes' bell profile, the porch's three
# arches and balustrade, the paired Ionic columns and arched window of the front, the segmental pediment with its lyre
# cartouche, the window rhythm of the side walls, the stage house's gable (its ridge the 34 m top), the steps.
@landmark("lma_nhahatlon", "hn", "Q1186043", note="Hanoi Opera House: domed front pavilions, columned arched front, "
          "pediment, slate mansards, stage-house gable", ao_r=4.0, night="flood")
def lma_nhahatlon(A, L):
    wall = mat_add("nhl_wall", "#efd38e", 0.85, 0.0)  # pale yellow (OSM #FAEBBC, a touch warmer as photographed)
    trim = "stucco_trim"
    slate = mat_add("nhl_slate", "#5f645e", 0.6, 0.0)  # OSM roof:colour
    col = mat_add("nhl_column", "#f7f1e1", 0.6, 0.0)
    win = "glass_lit"
    F0 = frame(radians(285.7))  # local: +z = the front (z 38.3 is the facade), x across (±17)
    A.front = radians(285.7)

    def add(part, c, m=None, **kw):
        A.add(part, c, F0 @ (m if m is not None else M()), **kw)

    def blk(x0, x1, z0, z1, y0, y1, c, **kw):
        add(box(x1 - x0, y1 - y0, z1 - z0), c, M((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), **kw)

    def arch(x, y, w, h, z, ry=0.0, c=win, d=0.3):
        """An arched opening (a box with a half-round head) on a face; ry turns it to face ±x."""
        add(box(w, h - w / 2, d), c, M(x, y + (h - w / 2) / 2, z, 0, ry, 0))
        add(cyl(w / 2, w / 2, d, 6), c, M(x, y + h - w / 2, z, 0, ry, 0) @ M(0, 0, 0, pi / 2, 0, 0))

    def dome(cx, cz, s, y0, h):
        """A square bell dome (s: half side) with a lantern and a finial: the pavilions' roofs."""
        prof = [(1.0, 0), (0.97, 0.2), (0.88, 0.42), (0.72, 0.62), (0.5, 0.8), (0.3, 0.92), (0.16, 1.0)]
        add(lathe([(r * s * 2 ** 0.5, y0 + t * h) for r, t in prof], 4, pi / 4), slate, M(cx, 0, cz), flat=True)
        add(cyl(0.5, 0.6, 1.4, 8), "zinc", M(cx, y0 + h + 0.7, cz))
        add(cyl(0.05, 0.25, 2.2, 6), "gilt", M(cx, y0 + h + 2.5, cz))

    def pavilion(x0, x1, z0, z1, h, faces):
        """A square pavilion: walls, cornice, two storeys of arched windows on `faces`, the dome."""
        cx, cz, s = (x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2
        blk(x0, x1, z0, z1, 1.0, h, wall)
        blk(x0 - 0.5, x1 + 0.5, z0 - 0.5, z1 + 0.5, h, h + 0.9, trim)  # the cornice
        blk(x0 - 0.2, x1 + 0.2, z0 - 0.2, z1 + 0.2, h + 0.9, h + 2.0, wall)  # the attic band
        for f in faces:  # f: (normal x, normal z)
            nx, nz = f
            ry = 0.0 if nz else pi / 2
            if nz:
                px, pz = cx, (z1 if nz > 0 else z0) + 0.02 * nz
            else:
                px, pz = (x1 if nx > 0 else x0) + 0.02 * nx, cz
            # local frame of the face: u along it
            for y, w, hh in ((1.8, 2.0, 4.0), (7.4, 2.4, 5.0)):
                R = M(px, 0, pz, 0, ry, 0)
                add(box(w, hh - w / 2, 0.3), win, R @ M(0, y + (hh - w / 2) / 2, 0))
                add(cyl(w / 2, w / 2, 0.3, 6), win, R @ M(0, y + hh - w / 2, 0, pi / 2, 0, 0))
            add(box(2 * s - 1.0, 0.5, 0.5), trim, M(px, 6.6, pz, 0, ry, 0))  # the string course
            for k in (-1, 1):  # paired pilasters either side of the windows
                add(box(0.6, h - 1.5, 0.35), col, M(px, 1.0 + (h - 1.5) / 2, pz, 0, ry, 0) @ M(k * (s - 1.2), 0, 0))
        dome(cx, cz, s + 0.3, h + 2.0, 7.0)

    # --- plinth and the steps to the square
    add(prism([(-17.6, -41.6), (17.4, -41.6), (17.4, 38.6), (-17.6, 38.6)], 1.0), "stone_light")
    for k, (z1, xw) in enumerate(((41.2, 12.5), (40.3, 12.0), (39.4, 11.5))):
        blk(-xw, xw, 38.3, z1, 0, 0.35 * (k + 1), "stone_light")

    # --- the body behind: side wings (x ±14.9), walls to the cornice at 14 m, arched windows in two storeys
    blk(-14.9, 14.9, -39.1, 15.7, 1.0, 14.0, wall)
    blk(-15.4, 15.4, -39.6, 16.2, 14.0, 14.8, trim)
    add(hip(30.0, 55.0, 3.2, 14.8), slate, M(0, 0, -11.7), flat=True)  # the wings' slate roofs (under the domes)
    for sx in (1, -1):
        for z in [-34.5, -28.5, -22.5, -1.0, 3.5, 8.0, 12.5]:
            arch(sx * 14.92, 1.8, 1.8, 3.6, z, pi / 2)
            arch(sx * 14.92, 7.6, 1.8, 4.2, z, pi / 2)
        blk(sx * 14.95 - 0.25, sx * 14.95 + 0.25, -39.1, 15.7, 6.6, 7.1, trim)  # string course
    for x in (-9.0, -3.0, 3.0, 9.0):  # the rear face
        arch(x, 1.8, 1.8, 3.6, -39.12)
        arch(x, 7.6, 1.8, 4.2, -39.12)
    # rear block (hipped, 16 m) and its slate hip roof
    blk(-6.8, 6.8, -41.3, -30.6, 1.0, 16.0, wall)
    blk(-7.2, 7.2, -41.7, -30.6, 16.0, 16.6, trim)
    add(hip(14.4, 11.1, 3.0, 16.6), slate, M(0, 0, -36.15), flat=True)
    for x in (-3.5, 0.0, 3.5):
        arch(x, 9.0, 1.6, 4.0, -41.32)

    # --- the auditorium: walls to 15.5 m over its round front end, a slate mansard dome to 25 m
    aud = [(4.6, 12.2), (7.1, 10.4), (9.1, 8.7), (11.0, 6.2), (11.4, -13.6), (-11.8, -14.0), (-12.2, 3.8), (-11.4, 6.5),
           (-9.8, 9.1), (-7.3, 11.5), (-4.6, 12.7), (-1.7, 13.3), (1.6, 13.1)]
    acx = sum(p[0] for p in aud) / len(aud)
    acz = sum(p[1] for p in aud) / len(aud)

    def sc(f, y, dx=0.0):
        return [(acx + (x - acx) * f, y, acz + (z - acz) * f) for x, z in aud]

    add(loft([sc(1.0, 14.0), sc(1.0, 16.0)]), wall)
    add(loft([sc(1.04, 16.0), sc(1.04, 16.6)]), trim)
    add(loft([sc(1.0, 16.6), sc(0.9, 20.5), sc(0.68, 23.5), sc(0.42, 25.0)]), slate, flat=True)
    add(loft([sc(0.42, 25.0), sc(0.42, 25.6)]), trim)
    # round dormers (œil-de-bœuf) on the mansard
    for x, z, ry in ((-10.2, 0.0, -pi / 2), (10.0, 0.0, pi / 2), (-9.8, -8.0, -pi / 2), (9.6, -8.0, pi / 2),
                     (0.0, 11.8, 0.0), (-6.5, 9.8, -0.6), (6.5, 9.4, 0.6)):
        add(cyl(0.75, 0.75, 1.3, 8), win, M(x, 18.2, z, 0, ry, 0) @ M(0, 0, 0, pi / 2, 0, 0))

    # --- the stage house: walls to 24 m, a steep gable roof across, its ridge the 34 m top
    blk(-11.7, 11.4, -30.6, -13.8, 14.0, 24.0, wall)
    blk(-12.1, 11.8, -31.0, -13.4, 24.0, 24.6, trim)
    add(gable(17.6, 24.3, 9.4, 0.0, 24.6), slate, M(-0.15, 0, -22.2, 0, pi / 2, 0), flat=True)
    for gx in (-12.35, 12.05):  # the gable ends in wall colour, a round window in each
        add(loft([[(gx, 24.6, -30.9), (gx, 24.6, -13.5), (gx, 33.8, -22.2)],
                  [(gx + 0.3, 24.6, -30.9), (gx + 0.3, 24.6, -13.5), (gx + 0.3, 33.8, -22.2)]]), wall)
        add(cyl(1.3, 1.3, 0.5, 12), win, M(gx + 0.15, 27.8, -22.2, 0, 0, pi / 2))
    add(gable(0.8, 24.5, 0.4, 0.0, 34.0), "zinc", M(-0.15, 0, -22.2, 0, pi / 2, 0))
    for sx in (1, -1):  # tall arched windows on the stage house's sides above the wings
        for z in (-26.5, -18.0):
            arch(sx * 11.55, 16.0, 2.0, 5.5, z, pi / 2)

    # --- side pavilions (domed, OSM parts at x ±14.9..20.6, z -13.7..-6)
    pavilion(14.9, 20.6, -13.7, -6.1, 14.0, [(1, 0), (0, 1), (0, -1)])
    pavilion(-20.3, -14.9, -13.3, -5.8, 14.0, [(-1, 0), (0, 1), (0, -1)])

    # --- the front block (x ±10, z 15.6–31.4): walls to 17 m, cornice, mansard
    blk(-10.1, 10.0, 15.6, 31.4, 1.0, 17.0, wall)
    blk(-10.6, 10.5, 15.1, 31.9, 17.0, 17.9, trim)
    add(loft([[(-10.4, 17.9, 15.3), (10.3, 17.9, 15.3), (10.3, 17.9, 31.7), (-10.4, 17.9, 31.7)],
              [(-8.6, 21.5, 17.0), (8.5, 21.5, 17.0), (8.5, 21.5, 30.0), (-8.6, 21.5, 30.0)],
              [(-6.0, 23.0, 19.5), (5.9, 23.0, 19.5), (5.9, 23.0, 27.5), (-6.0, 23.0, 27.5)]]), slate, flat=True)
    # the front pavilions (domed, at the facade's corners)
    pavilion(10.0, 17.0, 31.5, 38.3, 15.0, [(1, 0), (0, 1)])
    pavilion(-17.4, -10.2, 31.4, 38.3, 15.0, [(-1, 0), (0, 1)])

    # --- the porch between them: three arched doors at the ground floor, a balustraded terrace over it
    blk(-10.2, 10.0, 31.4, 37.8, 1.0, 6.6, wall)
    for x in (-6.0, 0.0, 6.0):
        arch(x, 1.0, 3.2, 5.0, 37.82)
    for x in (-9.0, -3.0, 3.0, 9.0):  # rusticated piers between the arches
        blk(x - 0.6, x + 0.6, 37.6, 38.1, 1.0, 6.4, trim)
    blk(-10.4, 10.2, 31.4, 38.3, 6.6, 7.2, trim)  # the terrace slab
    for x in [-9.6 + k * 0.64 for k in range(31)]:  # the balustrade
        add(cyl(0.12, 0.12, 0.85, 4), col, M(x, 7.65, 37.95))
    blk(-10.4, 10.2, 37.8, 38.2, 8.05, 8.3, trim)
    # the upper loggia on the front block: the great arched window between paired Ionic columns
    arch(0.0, 7.2, 5.6, 8.6, 31.42)
    for x in (-4.5, -2.6, 2.6, 4.5):  # (0.32 m half-diameter shafts, plinths, capitals)
        for xx in (x - 0.0,):
            add(cyl(0.34, 0.38, 8.4, 8), col, M(xx, 7.2 + 4.2, 33.0))
            add(box(0.9, 0.4, 0.9), col, M(xx, 7.4, 33.0))
            add(box(1.0, 0.45, 1.0), col, M(xx, 15.8, 33.0))
    for x in (-7.6, 7.6):  # the side bays: a smaller window each
        arch(x, 8.0, 2.0, 5.0, 31.42)
        add(cyl(0.3, 0.34, 8.4, 8), col, M(x + (1.9 if x < 0 else -1.9), 11.4, 32.6))
    blk(-10.4, 10.2, 31.4, 33.6, 16.0, 17.2, trim)  # entablature over the columns
    blk(-10.6, 10.4, 31.4, 34.0, 17.2, 17.8, trim)
    # the segmental pediment over the middle with the lyre cartouche, urns on the attic
    blk(-6.0, 6.0, 33.0, 33.6, 17.8, 19.6, wall)
    add(cyl(6.6, 6.6, 0.8, 24), trim, M(0, 17.8, 33.3, pi / 2, 0, 0, 1, 1, 0.42))
    add(cyl(6.1, 6.1, 0.6, 24), wall, M(0, 17.8, 33.5, pi / 2, 0, 0, 1, 1, 0.38))
    blk(-6.8, 6.8, 32.8, 33.9, 17.6, 17.9, trim)
    add(cyl(1.0, 1.0, 0.3, 12), "gilt", M(0, 19.3, 33.8, pi / 2, 0, 0))  # the cartouche (lyre / mask)
    add(box(0.3, 1.3, 0.3), "gilt", M(0, 19.3, 33.95))
    for x in (-9.6, -6.6, 6.6, 9.6):
        add(lathe([(0.25, 0), (0.45, 0.4), (0.35, 0.9), (0.15, 1.1), (0.2, 1.4), (0, 1.5)], 6), trim, M(x, 17.8, 33.6))
