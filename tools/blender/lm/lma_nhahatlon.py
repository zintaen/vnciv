# --- Nhà hát Lớn Hà Nội (Hanoi Opera House, Harlay & Broyer, 1901–1911) -------------------------------------------------
# Measured: the OpenStreetMap outline (way 37933050) and its 8 building:parts in landmarks.json give the plan: the two
# domed front pavilions (7 × 7 m), the front between them, the front block (20 × 16 m), the side domed pavilions, the
# round-ended auditorium, the stage house and the rear block; the long axis (105.7°) puts the front on Tràng Tiền /
# Quảng trường Cách mạng Tháng Tám, facing 285.7° (west-north-west). vi.wikipedia "Nhà hát Lớn Hà Nội" (read
# 2026-11-30): 87 m long, 30 m wide on average, the highest roof 34 m above the street; mansard roofs; auditorium
# 24 × 24 m. OSM building:colour #FAEBBC (walls), roof:colour #70746B (slate). The roads of the square are 20 m in
# front of the facade (OSM), so the steps and the paved forecourt (to 6.7 m out, inside the outline + 12 m) stay off them.
# Drawn, not measured (Wikimedia Commons photos as reference, the en.wikipedia lead photo
# commons.wikimedia.org/wiki/File:Hanoi_Opera_House_(2016)_-_panoramio.jpg and Category:Hanoi_Opera_House): storey
# and cornice heights (OSM's 12.8–17.6 m part heights read as eaves), the rusticated base, the giant-order Ionic
# columns in pairs with balconies between them, the window frames, the balustraded parapets and urns, the segmental
# pediment with its cartouche, the domes' bell profile with oculi, the slate tones, the side-wall window rhythm, the
# stage house's gable (its ridge the 34 m top), the steps and the forecourt. Colours lightened for the game's detail
# textures and baked AO (pale cream-yellow walls, near-white trim, glass in white frames).
from mathutils import Vector  # noqa: E402


@landmark("lma_nhahatlon", "hn", "Q1186043", note="Hanoi Opera House: domed front pavilions, giant Ionic columns, "
          "balustrades, pediment, slate mansards, stage-house gable", ao_r=4.0, night="flood")
def lma_nhahatlon(A, L):
    wall = mat_add("nhl_wall", "#f3e2a8", 0.85, 0.0)  # pale cream-yellow
    base = mat_add("nhl_base_wall", "#e6cf8c", 0.85, 0.0)  # the rusticated ground storey, a shade deeper
    stain = mat_add("nhl_wall_stain", "#d8c48e", 0.9, 0.0)  # weathering under the cornices
    trim = mat_add("nhl_trim", "#faf7ef", 0.7, 0.0)
    col = mat_add("nhl_column", "#fbf8f1", 0.6, 0.0)
    slate = mat_add("nhl_slate", "#5f645e", 0.6, 0.0)  # OSM roof:colour
    slate_d = mat_add("nhl_slate_dark", "#4c514d", 0.55, 0.0)  # the domes
    slate_l = mat_add("nhl_slate_light", "#747a73", 0.6, 0.0)  # the auditorium mansard, weathered
    zinc = "zinc"
    glass = mat_add("nhl_glass", "#40606c", 0.15, 0.1)  # dark-green glass, lighter than an opening
    plinth = mat_add("nhl_plinth_stone", "#a59d8c", 0.9, 0.0)
    pave = mat_add("nhl_forecourt_paving", "#c4bba8", 0.9, 0.0)
    step = mat_add("nhl_step_stone", "#d3ccbc", 0.85, 0.0)
    F0 = frame(radians(285.7))  # local: +z = the front (z 38.3 is the facade), x across (±17)
    A.front = radians(285.7)

    def add(part, c, m=None, **kw):
        A.add(part, c, F0 @ (m if m is not None else M()), **kw)

    def blk(x0, x1, z0, z1, y0, y1, c, **kw):
        add(box(x1 - x0, y1 - y0, z1 - z0), c, M((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), **kw)

    def plate(pts, c, T):
        """One flat face (points x, y, z counter-clockwise seen from +z) on a wall facing +z after T (local)."""
        USED.setdefault(A.name, set()).add(c)
        h = MAT[c][0]
        o = len(A.V)
        W = F0 @ T
        A.V.extend(tuple(W @ Vector(p)) for p in pts)
        A.F.append(tuple(range(o, o + len(pts))))
        A.fc.append(tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))); A.ft.append(0); A.ff.append(True)

    def face(x, z, ry):
        return M(x, 0, z, 0, ry, 0)

    def rect(x0, y0, x1, y1, d):
        return [(x0, y0, d), (x1, y0, d), (x1, y1, d), (x0, y1, d)]

    def arched(w, y0, h, d, n=4):
        r = w / 2
        return [(-r, y0, d), (r, y0, d)] + [(r * cos(pi * k / n), y0 + h - r + r * sin(pi * k / n), d) for k in range(n + 1)]

    def window(T, y0, w, h, round_top=True, f=0.28):
        """A window: a white frame plate and the glass inside it (arched or square-headed), a sill under it."""
        if round_top:
            plate(arched(w + 2 * f, y0 - f, h + 2 * f, 0.03), trim, T)
            plate(arched(w, y0, h, 0.06), glass, T)
        else:
            plate(rect(-w / 2 - f, y0 - f, w / 2 + f, y0 + h + f, 0.03), trim, T)
            plate(rect(-w / 2, y0, w / 2, y0 + h, 0.06), glass, T)
            plate(rect(-w / 2 - f - 0.2, y0 + h + f, w / 2 + f + 0.2, y0 + h + f + 0.35, 0.05), trim, T)  # lintel
        plate(rect(-w / 2 - f - 0.1, y0 - f - 0.25, w / 2 + f + 0.1, y0 - f, 0.08), trim, T)  # sill

    def oculus(cx, y, cz, ry, r=0.7):
        T = face(cx, cz, ry)
        plate([(r * 1.35 * cos(2 * pi * k / 8), y + r * 1.35 * sin(2 * pi * k / 8), 0.03) for k in range(8)], trim, T)
        plate([(r * cos(2 * pi * k / 8), y + r * sin(2 * pi * k / 8), 0.06) for k in range(8)], glass, T)

    def ionic(x, z, y0, y1, r=0.42):
        """A column: base, shaft, Ionic capital (echinus, abacus and the two volutes)."""
        add(box(2.4 * r, 0.35, 2.4 * r), col, M(x, y0 + 0.175, z))
        add(cyl(r * 0.9, r, y1 - y0 - 0.75, 8), col, M(x, y0 + 0.35 + (y1 - y0 - 0.75) / 2, z))
        add(cyl(r * 1.15, r * 0.95, 0.2, 8), col, M(x, y1 - 0.3, z))
        add(box(2.7 * r, 0.2, 2.5 * r), col, M(x, y1 - 0.1, z))
        for s in (-1, 1):
            add(cyl(0.2, 0.2, 2.3 * r, 6), col, M(x + s * 1.15 * r, y1 - 0.35, z, pi / 2, 0, 0))

    def dome(cx, cz, s, y0, h):
        """A square bell dome (s: half side), oculi on its four faces, a lantern and a finial: the pavilions' roofs."""
        prof = [(1.0, 0), (0.97, 0.2), (0.88, 0.42), (0.72, 0.62), (0.5, 0.8), (0.3, 0.92), (0.16, 1.0)]
        add(lathe([(r * s * 2 ** 0.5, y0 + t * h) for r, t in prof], 4, pi / 4), slate_d, M(cx, 0, cz), flat=True)
        for k in range(4):
            a = k * pi / 2
            add(cyl(0.6, 0.6, 1.0, 8), trim, M(cx, y0 + 0.3 * h, cz, 0, a, 0) @ M(0, 0, s * 0.92) @ M(0, 0, 0, pi / 2, 0, 0))
        add(cyl(0.5, 0.6, 1.4, 8), zinc, M(cx, y0 + h + 0.7, cz))
        add(cyl(0.05, 0.25, 2.2, 6), "gilt", M(cx, y0 + h + 2.5, cz))

    def parapet(T, u0, u1, y, n_per=1.6):
        """A balustraded parapet along a face (flat: a dark backing, white balusters, rail): cheap plates."""
        plate(rect(u0, y, u1, y + 0.9, 0.0), stain, T)
        k = int((u1 - u0) / 0.45)
        for i in range(k):
            u = u0 + (i + 0.5) * (u1 - u0) / k
            plate(rect(u - 0.12, y + 0.12, u + 0.12, y + 0.75, 0.04), col, T)
        plate(rect(u0, y + 0.75, u1, y + 0.95, 0.06), trim, T)

    def pavilion(x0, x1, z0, z1, h, faces):
        """A square pavilion: rusticated base, giant pilasters, two storeys of framed windows on `faces`, cornice,
        balustraded attic, the dome."""
        cx, cz, s = (x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2
        blk(x0, x1, z0, z1, 1.0, 4.4, base, bev=0.06)
        blk(x0 + 0.05, x1 - 0.05, z0 + 0.05, z1 - 0.05, 4.4, h, wall)
        blk(x0 - 0.5, x1 + 0.5, z0 - 0.5, z1 + 0.5, h, h + 0.9, trim)  # the cornice
        blk(x0 - 0.2, x1 + 0.2, z0 - 0.2, z1 + 0.2, h + 0.9, h + 2.0, wall)  # the attic
        for nx, nz in faces:
            ry = (0.0 if nz > 0 else pi) if nz else (pi / 2 if nx > 0 else -pi / 2)
            px, pz = (cx, z1 if nz > 0 else z0) if nz else (x1 if nx > 0 else x0, cz)
            T = face(px, pz, ry)
            window(T, 1.8, 1.8, 2.4)
            window(T, 5.6, 2.0, 3.6)
            window(T, 10.4, 1.8, 2.6, round_top=False)
            plate(rect(-s, h - 1.0, s, h - 0.05, 0.02), stain, T)  # stain under the cornice
            plate(rect(-s, 4.3, s, 4.6, 0.05), trim, T)  # the base's top band
            for k in (-1, 1):  # giant pilasters at the corners
                plate(rect(k * (s - 0.15) - 0.5, 4.6, k * (s - 0.15) + 0.5, h, 0.08), col, T)
            parapet(T, -s, s, h + 0.9)
        dome(cx, cz, s + 0.3, h + 2.0, 7.0)

    # --- the paved forecourt, the plinth and the steps (OSM: the square's roads begin 20 m out)
    plate([(-22.0, 0.04, 45.0), (22.0, 0.04, 45.0), (22.0, 0.04, 38.6), (-22.0, 0.04, 38.6)], pave, M())
    add(prism([(-17.6, -41.6), (17.4, -41.6), (17.4, 38.6), (-17.6, 38.6)], 1.0), plinth)
    for k in range(5):  # five steps up to the front, the full width between the pavilions
        blk(-9.6, 9.6, 38.3, 41.3 - 0.6 * k, 0, 0.2 * (k + 1), step)

    # --- the body behind: side wings (x ±14.9), walls to the cornice at 14 m, framed windows in two storeys
    blk(-14.9, 14.9, -39.1, 15.7, 1.0, 3.8, base)
    blk(-14.85, 14.85, -39.05, 15.65, 3.8, 14.0, wall)
    blk(-15.4, 15.4, -39.6, 16.2, 14.0, 14.8, trim)
    add(hip(30.0, 55.0, 3.2, 14.8), slate, M(0, 0, -11.7), flat=True)  # the wings' slate roofs (under the domes)
    for sx in (1, -1):
        for z in [-34.5, -28.5, -22.5, -1.0, 3.5, 8.0, 12.5]:
            T = face(sx * 14.9, z, sx * pi / 2)
            window(T, 1.8, 1.6, 2.4)
            window(T, 7.4, 1.8, 3.8)
        T = face(sx * 14.85, -11.7, sx * pi / 2)
        plate(rect(-27.4, 6.4, 27.4, 6.8, 0.05), trim, T)  # string course
        plate(rect(-27.4, 12.8, 27.4, 13.95, 0.02), stain, T)
        for z in (-37.5, -31.5, -25.5, -19.5, -4.0, 1.25, 5.75, 10.25, 14.9):  # pilasters between the bays
            plate(rect(-0.4, 3.8, 0.4, 14.0, 0.04), col, face(sx * 14.9, z, sx * pi / 2))
        parapet(face(sx * 15.4, -11.7, sx * pi / 2), -27.9, 27.9, 14.8)  # the balustrade along the roofline
    for x in (-9.0, -3.0, 3.0, 9.0):  # the rear face
        T = face(x, -39.05, pi)
        window(T, 1.8, 1.6, 2.4)
        window(T, 7.4, 1.8, 3.8)
    # rear block (hipped, 16 m) and its slate hip roof
    blk(-6.8, 6.8, -41.3, -30.6, 1.0, 16.0, wall)
    blk(-7.2, 7.2, -41.7, -30.6, 16.0, 16.6, trim)
    add(hip(14.4, 11.1, 3.0, 16.6), slate, M(0, 0, -36.15), flat=True)
    for x in (-3.5, 0.0, 3.5):
        window(face(x, -41.3, pi), 9.0, 1.6, 3.6)

    # --- the auditorium: walls to 16 m over its round front end, a slate mansard dome to 25 m
    aud = [(4.6, 12.2), (7.1, 10.4), (9.1, 8.7), (11.0, 6.2), (11.4, -13.6), (-11.8, -14.0), (-12.2, 3.8), (-11.4, 6.5),
           (-9.8, 9.1), (-7.3, 11.5), (-4.6, 12.7), (-1.7, 13.3), (1.6, 13.1)]
    acx = sum(p[0] for p in aud) / len(aud)
    acz = sum(p[1] for p in aud) / len(aud)

    def sc(f, y):
        return [(acx + (x - acx) * f, y, acz + (z - acz) * f) for x, z in aud]

    add(loft([sc(1.0, 14.0), sc(1.0, 16.0)]), wall)
    add(loft([sc(1.04, 16.0), sc(1.04, 16.6)]), trim)
    add(loft([sc(1.04, 16.6), sc(0.9, 20.5), sc(0.68, 23.5), sc(0.42, 25.0)]), slate_l, flat=True)
    add(loft([sc(0.42, 25.0), sc(0.42, 25.6)]), zinc)
    for x, z, ry in ((-10.2, 0.0, -pi / 2), (10.0, 0.0, pi / 2), (-9.8, -8.0, -pi / 2), (9.6, -8.0, pi / 2),
                     (0.0, 11.8, 0.0), (-6.5, 9.8, -0.6), (6.5, 9.4, 0.6)):  # round dormers on the mansard
        add(cyl(0.75, 0.75, 1.3, 8), trim, M(x, 18.2, z, 0, ry, 0) @ M(0, 0, 0, pi / 2, 0, 0))

    # --- the stage house: walls to 24 m, a steep gable roof across, its ridge the 34 m top
    blk(-11.7, 11.4, -30.6, -13.8, 14.0, 24.0, wall)
    blk(-12.1, 11.8, -31.0, -13.4, 24.0, 24.6, trim)
    add(gable(17.6, 24.3, 9.4, 0.0, 24.6), slate, M(-0.15, 0, -22.2, 0, pi / 2, 0), flat=True)
    for gx, ry in ((-12.35, -pi / 2), (12.35, pi / 2)):  # the gable ends in wall colour, an oculus in each
        g0 = gx if gx < 0 else gx - 0.3
        add(loft([[(g0, 24.6, -30.9), (g0, 24.6, -13.5), (g0, 33.8, -22.2)],
                  [(g0 + 0.3, 24.6, -30.9), (g0 + 0.3, 24.6, -13.5), (g0 + 0.3, 33.8, -22.2)]]), wall)
        oculus(gx, 27.8, -22.2, ry, 1.2)
    add(gable(0.8, 24.5, 0.4, 0.0, 34.0), zinc, M(-0.15, 0, -22.2, 0, pi / 2, 0))
    for sx in (1, -1):  # tall arched windows on the stage house's sides above the wings
        for z in (-26.5, -18.0):
            window(face(sx * (11.4 if sx > 0 else 11.7), z, sx * pi / 2), 16.0, 2.0, 5.5)

    # --- side pavilions (domed, OSM parts at x ±14.9..20.6, z -13.7..-6)
    pavilion(14.9, 20.6, -13.7, -6.1, 14.0, [(1, 0), (0, 1), (0, -1)])
    pavilion(-20.3, -14.9, -13.3, -5.8, 14.0, [(-1, 0), (0, 1), (0, -1)])

    # --- the front block (x ±10, z 15.6–31.4) and its mansard
    blk(-10.1, 10.0, 15.6, 31.4, 1.0, 17.0, wall)
    blk(-10.6, 10.5, 15.1, 31.9, 17.0, 17.9, trim)
    add(loft([[(-10.4, 17.9, 15.3), (10.3, 17.9, 15.3), (10.3, 17.9, 31.7), (-10.4, 17.9, 31.7)],
              [(-8.6, 21.5, 17.0), (8.5, 21.5, 17.0), (8.5, 21.5, 30.0), (-8.6, 21.5, 30.0)],
              [(-6.0, 23.0, 19.5), (5.9, 23.0, 19.5), (5.9, 23.0, 27.5), (-6.0, 23.0, 27.5)]]), slate, flat=True)
    # the front pavilions (domed, at the facade's corners)
    pavilion(10.0, 17.0, 31.5, 38.3, 16.2, [(1, 0), (0, 1)])
    pavilion(-17.4, -10.2, 31.4, 38.3, 16.2, [(-1, 0), (0, 1)])

    # --- the front between them: a rusticated base with three doors, the wall set back behind giant paired Ionic
    # columns with balconies between them, an entablature with the name band, a balustraded parapet, the pediment
    blk(-10.2, 10.0, 31.4, 37.2, 1.0, 4.4, base, bev=0.06)
    for k in range(3):  # the base's rustication grooves
        plate(rect(-10.1, 1.9 + k * 0.9, 9.9, 1.98 + k * 0.9, 0.02), stain, face(0, 37.2, 0))
    blk(-10.2, 10.0, 31.4, 36.0, 4.4, 15.4, wall)
    for x in (-5.5, 0.0, 5.5):
        T = face(x, 37.2, 0)
        plate(arched(2.6, 1.0, 3.3, 0.03), trim, T)
        plate(arched(2.1, 1.0, 3.0, 0.06), glass, T)  # the glazed doors
        T = face(x, 36.0, 0)
        window(T, 5.6, 2.2 if x else 2.8, 3.8 if x else 4.4)
        window(T, 10.8, 1.8, 2.6, round_top=False)
        blk(x - 1.9, x + 1.9, 36.0, 37.3, 4.4, 4.75, trim)  # balcony slab
        for i in range(7):
            add(cyl(0.1, 0.1, 0.8, 4), col, M(x - 1.5 + i * 0.5, 5.15, 37.1))
        blk(x - 1.9, x + 1.9, 36.9, 37.3, 5.55, 5.75, trim)  # its rail
    for x in (-8.2, -2.75, 2.75, 8.2):  # four pairs of giant columns on the base
        for dx in (-0.55, 0.55):
            ionic(x + dx, 37.0, 4.4, 14.4)
        blk(x - 1.0, x + 1.0, 36.0, 37.6, 4.4, 4.7, trim)  # the pair's pedestal
    blk(-10.4, 10.2, 36.0, 37.8, 14.4, 15.4, trim)  # entablature over the columns
    plate(rect(-3.6, 14.65, 3.6, 15.15, 0.03), "gilt", face(0, 37.8, 0))  # the name band (NHÀ HÁT LỚN)
    blk(-10.6, 10.4, 35.6, 38.2, 15.4, 16.1, trim)  # the cornice
    parapet(face(0, 38.2, 0), -10.4, 10.2, 16.1)
    # the segmental pediment over the middle with its cartouche, urns at the column pairs
    blk(-6.0, 6.0, 37.3, 37.9, 16.1, 17.6, wall)
    def seg(R, rise, n=10):  # a circular segment over a chord at y 0 (x-y points, counter-clockwise)
        c = R - rise
        a0 = atan2(c, (R * R - c * c) ** 0.5)  # (where the circle meets the chord)
        return [(R * cos(a0 + (pi - 2 * a0) * k / n), -c + R * sin(a0 + (pi - 2 * a0) * k / n)) for k in range(n + 1)]

    sg = seg(9.0, 2.6)
    add(loft([[(x, 16.1 + y, 37.3) for x, y in sg], [(x, 16.1 + y, 38.1) for x, y in sg]]), trim)
    plate([(x * 0.86, 16.25 + y * 0.8, 0.0) for x, y in sg], wall, face(0, 38.13, 0))  # the tympanum
    add(cyl(0.9, 0.9, 0.3, 12), "gilt", M(0, 17.3, 38.2, pi / 2, 0, 0))  # the cartouche (lyre / mask)
    for x in (-8.2, -2.75, 2.75, 8.2):
        add(lathe([(0.25, 0), (0.45, 0.4), (0.35, 0.9), (0.15, 1.1), (0.2, 1.4), (0, 1.5)], 6), trim, M(x, 17.05, 37.6))
