# Nhà thờ Cửa Bắc (Church of the Martyrs, Ernest Hébrard, 1925–1931); executed by vnkit_lm.py (frame, materials).
#
# Measured: OpenStreetMap way/698018249 (the outline, 49.0 × 42.7 m on an east–west axis), way/1286978679 (the bell
# tower, man_made=tower, an 11.5 m square at the south-west corner), way/698018248 (the octagon over the crossing,
# 11.9 m across). vi.wikipedia "Nhà thờ Cửa Bắc" (read 2026-11-30): architect Ernest Hébrard, an Indochinese style
# mixing Asian and European elements, a Roman plan, the tall bell tower on the right of the front and a dome in the
# middle that balances it, asymmetrical. The west front faces Nguyễn Biểu street; the tower stands on its right (south),
# by the corner with Phan Đình Phùng.
# Drawn from Wikimedia Commons photographs (visual reference only, no texture used):
#   https://commons.wikimedia.org/wiki/File:C%E1%BB%ADa_B%E1%BA%AFc_Church.jpg
#   https://commons.wikimedia.org/wiki/File:Cua-Bac-church.jpg
# every height (no source gives one: the tower 29 m to its eaves and 32.5 m to the cross, its mid-height hood at
# 15.5 m, the nave 13 m to its eaves and 16.5 m to the ridge, the gables 17 m, the aisles 6 m, the octagon to 23 m),
# the tower's taper and fluting, the gable fronts' arch, rose window and corbel arcade, the porch roofs, the ochre and
# the red tiles as the photos show them.
from math import pi, sin, cos, atan2
from mathutils import Vector


@landmark("lma_nhathocuabac", "hn", "Q1088224", note="Cửa Bắc church: ochre gable fronts with rose windows, fluted "
          "square bell tower with a flared cap, octagonal lantern over the crossing", ao_r=3.0, night="flood")
def lma_nhathocuabac(A, L):
    ochre = mat_add("cb_wall_ochre", "#d99d1f", 0.85, 0.0)  # (plaster detail in game)
    ochre_d = mat_add("cb_trim_shade", "#ad7a16", 0.85, 0.0)  # recesses, ribs, cornices
    roof_old = mat_add("cb_roof_tile_old", "#94452b", 0.8, 0.0)  # a second, older tile tone (nave, tower porch)
    roof_dark = mat_add("cb_roof_tile_dark", "#7f3d27", 0.8, 0.0)  # the apse and the octagon's roofs
    plinth = mat_add("cb_plinth_stone", "#8a8274", 0.9, 0.0)  # the grey granite-wash foot of the walls
    court = mat_add("cb_courtyard_paving", "#b5ac99", 0.9, 0.0)
    roof = "tile_red"
    A.front = 3 * pi / 2  # the west front

    def plate(pts, col, T):
        """One flat face (x-y points, counter-clockwise seen from +z) lying on a wall that faces +z after T."""
        USED.setdefault(A.name, set()).add(col)
        h = MAT[col][0]
        o = len(A.V)
        A.V.extend(tuple(T @ Vector((px, py, pz))) for px, py, pz in pts)
        A.F.append(tuple(range(o, o + len(pts))))
        A.fc.append(tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)) + tuple(MAT[col][1:3])); A.ft.append(0); A.ff.append(True)
        A.fuv.append(None); A.fmat.append(None)

    def arch(w, h, z=0.06, n=16):  # a round-headed opening, sill at 0
        r = w / 2
        return [(-r, 0, z), (r, 0, z)] + [(r * cos(pi * k / n), h - r + r * sin(pi * k / n), z) for k in range(n + 1)]

    def ring(r, y, z, seg=20):
        return [(r * cos(2 * pi * k / seg), y + r * sin(2 * pi * k / seg), z) for k in range(seg)]

    def side(ym):  # a wall facing map north (ym > 0) or south: the turn of its plates
        return pi if ym > 0 else 0.0

    def bx(w, h, d, x, y0, ym, col):  # a box: w along map x, d along map y, bottom at y0, centred on map x, ym
        A.add(box(w, h, d), col, M(x, y0 + h / 2, -ym))

    def ridge(x0, x1, y0, y1, eave, top, ew=0.5, along_x=True, col=None):  # a gabled roof over a map rectangle
        if along_x:
            A.add(gable(y1 - y0, x1 - x0 + 2 * ew * 0.6, top - eave, ew, eave), col or roof, M((x0 + x1) / 2, 0, -(y0 + y1) / 2, 0, pi / 2, 0))
        else:
            A.add(gable(x1 - x0, y1 - y0 + 2 * ew * 0.6, top - eave, ew, eave), roof, M((x0 + x1) / 2, 0, -(y0 + y1) / 2))

    def front(bearing, cx, cy, W, eave, apex, base=0.0):
        """A gable front facing `bearing` at map cx, cy: wall face, deep round arch with a rose window, the corbel
        arcade under the rakes, pilasters and the cross."""
        F = frame(bearing, cx, cy)
        tri = [(-W / 2, eave), (W / 2, eave), (0.0, apex)]
        A.add(loft([[(x, y, -0.6) for x, y in tri], [(x, y, 0.0) for x, y in tri]]), ochre, F)
        A.add(loft([[(x * 1.04, y + 0.3, -0.7) for x, y in tri], [(x * 1.04, y + 0.3, 0.04) for x, y in tri]]), ochre_d, F)  # (behind the arcade and the rose)
        cy0, r = eave - 1.0, W * 0.3  # the arch: its springing line and radius
        bay = [(r * cos(t), cy0 + r * sin(t)) for t in (pi * k / 16 for k in range(17))] + [(-r, base + 3.2), (r, base + 3.2)]
        A.add(loft([[(x, y, 0.0) for x, y in bay], [(x, y, 0.08) for x, y in bay]]), ochre_d, F)
        for s in (-1, 1):  # the arch's twin columns and the pilasters at the front's edges
            for k in range(2):
                A.add(cyl(0.22, 0.25, cy0 - base - 3.2, 16), ochre, F @ M(s * (r - 0.3 - k * 0.55), (cy0 + base + 3.2) / 2, 0.35))
            A.add(box(1.0, eave - base + 0.6, 0.5), ochre, F @ M(s * (W / 2 - 0.5), (eave + base) / 2 + 0.3, 0.2))
        # the rose: recessed glass inside a 3D circular bezel + tracery petals
        rc, rr = cy0 - 0.3, r * 0.72
        A.add(_ring_mesh(rr, rr + 0.35, 0.06, 0.24, 24), ochre, F @ M(0, rc, 0))
        A.add(cyl(rr + 0.02, rr + 0.02, 0.06, 24), "glass_blue", F @ M(0, rc, 0.11, pi / 2, 0, 0))
        for k in range(8):
            a = k * pi / 4
            px, py = sin(a) * rr * 0.5, rc + cos(a) * rr * 0.5
            pr = rr * 0.42
            A.add(_ring_mesh(pr * 0.75, pr, 0.12, 0.20, 16), ochre, F @ M(px, py, 0))
        A.add(cyl(rr * 0.22, rr * 0.22, 0.12, 16), ochre, F @ M(0, rc, 0.16, pi / 2, 0, 0))
        # the corbel arcade: small round-headed blind arches stepping up both rakes
        n = 7
        for s in (-1, 1):
            for k in range(n):
                t = (k + 0.5) / n
                x = s * (W / 2 - 1.0) * (1 - t)
                y = eave + (apex - eave) * t - 1.6
                opening(A, F @ M(x, y - 0.6, 0), 0, 0, 0.75, 1.6, ochre_d, ochre, seg=16, d=0.14, fw=0.12, sill=False)
        A.add(box(0.35, 2.2, 0.35), ochre, F @ M(0, apex + 1.1, -0.2))  # the cross
        A.add(box(1.2, 0.3, 0.35), ochre, F @ M(0, apex + 1.5, -0.2))

    def porch(bearing, cx, cy, W, h=4.2, d=1.6):  # a tiled lean-to hood over a door
        F = frame(bearing, cx, cy)
        sec = [(-W / 2, h, 0.0), (W / 2, h, 0.0), (W / 2, h - 0.9, d), (-W / 2, h - 0.9, d)]
        A.add(loft([[(x, y, z) for x, y, z in sec], [(x, y + 0.2, z) for x, y, z in sec]]), roof, F)
        recessed_rect(A, F, 0, 0.0, W * 0.45, h - 1.2, "wood_dark", ochre_d, d=0.18, fw=0.18, sill=False, mullion=True)

    # --- nave (west, x -25 … 0) with lean-to aisles; clerestory arcade -----------------------------------------------
    NX0, NX1, NH, NR = -25.0, 0.5, 13.0, 16.5
    A.add(box(NX1 - NX0, NH, 11.0), ochre, M((NX0 + NX1) / 2, NH / 2, 0.0), bev=0.1)
    ridge(NX0 + 0.35, NX1, -5.5, 5.5, NH, NR, col=roof_old)  # (behind the gable front: its arcade and rose stay clear)
    for s, yo in ((1, 8.6), (-1, -8.6)):
        bx(NX1 - NX0 - 1.0, 6.0, 3.1, (NX0 + NX1) / 2 + 0.5, 0, s * 7.05, ochre)
        bx(NX1 - NX0 - 1.0, 0.9, 3.3, (NX0 + NX1) / 2 + 0.5, 0, s * 7.15, plinth)
        sec = [(s * 5.5, 8.6), (s * (yo + 0.6), 5.9), (s * (yo + 0.6), 6.2), (s * 5.5, 8.9)]
        A.add(loft([[(x, y, -yy) for yy, y in sec] for x in (NX0 + 0.5, NX1)]), roof)
        for k in range(10):  # the clerestory's small recessed round-headed windows and the aisle windows below
            x = NX0 + 2.0 + k * 2.3
            opening(A, M(x, 0, -(s * 5.5), 0, side(s), 0), 0, 9.35, 0.8, 2.1, "dark_opening", ochre_d, seg=16, d=0.14, fw=0.18, sill=False)
            if k % 2 == 0:
                opening(A, M(x + 1.0, 0, -(s * yo), 0, side(s), 0), 0, 1.4, 1.0, 2.6, "glass_blue", ochre_d, seg=16, d=0.14, fw=0.16, sill=True)
        bx(NX1 - NX0, 0.4, 0.4, (NX0 + NX1) / 2, NH - 0.4, s * 5.6, ochre_d)  # the nave cornice
    front(3 * pi / 2, NX0, 0.0, 11.4, NH, 17.0)
    porch(3 * pi / 2, NX0 - 0.6, 0.0, 6.0)
    for s in (-1, 1):  # the aisle ends of the west front, lower, with a door each
        bx(0.6, 6.4, 3.1, NX0 - 0.1, 0, s * 7.05, ochre_d)

    # --- the transept arms: south (gable onto the courtyard) and north; the chancel and apse --------------------------
    A.add(box(14.4, NH - 1.0, 32.3), ochre, M(7.2, (NH - 1.0) / 2, -0.35), bev=0.1)  # the crossing block (x 0 … 14.4)
    bx(14.6, 0.9, 32.5, 7.2, 0, 0.35, plinth)
    ridge(0.0, 14.4, -15.45, 16.15, NH - 1.0, 17.0, along_x=False)
    front(pi, 7.2, -15.8, 14.4, NH - 1.0, 17.0)
    front(0.0, 7.2, 16.5, 14.4, NH - 1.0, 17.0)
    for s, y in ((-1, -15.8), (1, 16.5)):
        for k in (-1, 1):
            opening(A, M(7.2 + k * 4.6, 0, -y, 0, side(s), 0), 0, 1.8, 1.0, 2.6, "glass_blue", ochre_d, seg=16, d=0.14, fw=0.16, sill=True)
        porch(0.0 if s > 0 else pi, 7.2, y + s * 0.2, 4.0)
    bx(9.0, 8.0, 7.0, 16.6, 0, 19.5, ochre)  # the sacristy (north-east)
    A.add(hip(7.0 + 1.0, 9.0 + 1.0, 2.5, 8.0), roof, M(16.6, 0, -19.5, 0, pi / 2, 0))
    ap = [(14.4, -9.4), (19.2, -9.4), (23.4, -2.6), (23.4, 2.1), (19.2, 6.0), (14.4, 6.0)]  # OSM's chancel and apse
    A.add(loft([[(x, 0.0, -y) for x, y in ap], [(x, 11.0, -y) for x, y in ap]]), ochre)
    A.add(loft([[(x + 0.15 * (x > 15), 0.0, -y * 1.02) for x, y in ap], [(x + 0.15 * (x > 15), 0.9, -y * 1.02) for x, y in ap]]), plinth)
    A.add(loft([[(x + (0.4 if x > 15 else 0), 11.0, -y * 1.06) for x, y in ap],
                [(14.4 + (x - 14.4) * 0.3, 14.5, -(-1.7 + (y + 1.7) * 0.2)) for x, y in ap]]), roof_dark)
    for (x0, y0), (x1, y1) in zip(ap[1:4], ap[2:5]):
        xm, ym = (x0 + x1) / 2, (y0 + y1) / 2
        opening(A, M(xm, 0, -ym, 0, atan2(y1 - y0, x1 - x0), 0), 0, 3.0, 1.0, 3.0, "glass_blue", ochre_d, seg=16, d=0.16, fw=0.14, sill=True)

    # --- the octagon over the crossing (OSM part): drum, gallery, tiled roof, lantern, cross ------------------------
    ox, oy, orad = 6.45, -1.6, 11.9 / 2 / cos(pi / 8)
    A.add(lathe([(orad * 0.82, 12.0), (orad * 0.82, 19.5)], 8, pi / 8), ochre, M(ox, 0, -oy), flat=True)
    A.add(lathe([(orad * 0.95, 19.3), (orad * 0.95, 19.6), (orad * 0.55, 21.8)], 8, pi / 8), roof, M(ox, 0, -oy))
    A.add(lathe([(orad * 0.45, 21.4), (orad * 0.45, 23.4)], 8, pi / 8), ochre, M(ox, 0, -oy), flat=True)
    A.add(lathe([(orad * 0.58, 23.3), (orad * 0.58, 23.5), (0.0, 25.4)], 8, pi / 8), roof, M(ox, 0, -oy))
    for k in range(8):
        a = pi / 8 + k * pi / 4 + pi / 8
        ap_ = orad * 0.82 * cos(pi / 8)
        opening(A, M(ox, 0, -oy, 0, a, 0) @ M(0, 0, ap_), 0, 16.6, 0.9, 2.0, "dark_opening", ochre_d, seg=16, d=0.14, fw=0.12, sill=False)
        ap2 = orad * 0.45 * cos(pi / 8)
        opening(A, M(ox, 0, -oy, 0, a, 0) @ M(0, 0, ap2), 0, 21.9, 0.5, 1.0, "dark_opening", ochre_d, seg=16, d=0.12, fw=0.09, sill=False)
    A.add(box(0.2, 1.6, 0.2), ochre, M(ox, 26.1, -oy))
    A.add(box(0.8, 0.2, 0.2), ochre, M(ox, 26.4, -oy))

    # --- the bell tower (OSM way/1286978679): a porch base, a tapering fluted shaft, the mid hood, belfry, flared cap
    tx, ty = -16.95, -14.2
    A.add(box(11.2, 5.0, 11.2), ochre, M(tx, 2.5, -ty), bev=0.1)
    bx(11.4, 0.9, 11.4, tx, 0, ty, plinth)
    A.add(hip_solid(12.6, 12.6, 1.6, 5.0), roof_old, M(tx, 0, -ty))
    # the paved courtyard south of the nave (as the photos show) and the white statue of Our Lady on its dark
    # pedestal there (a simple, respectful form; placed by eye)
    bx(24.0, 0.08, 6.0, 1.5, 0, -18.8, court)
    bx(1.3, 2.4, 1.3, -3.0, 0, -19.5, "stone_dark")
    A.add(cone(0.55, 1.5, 16), "white", M(-3.0, 3.15, 19.5))
    A.add(capsule(0.3, 0.9, 16, 8), "white", M(-3.0, 4.2, 19.5))
    A.add(sphere(0.22, 16, 10), "white", M(-3.0, 5.05, 19.5))
    for a in (0.0, pi / 2, pi, 3 * pi / 2):  # a recessed arched porch opening on each face
        opening(A, M(tx, 0, -ty, 0, a, 0) @ M(0, 0, 5.6), 0, 0.0, 2.2, 3.9, "dark_opening", ochre_d, seg=16, d=0.22, fw=0.22, sill=False)
    w0, w1, yb, yt = 7.0, 5.8, 5.0, 29.0
    A.add(loft([[(tx + x * w0 / 2, yb, -(ty + z * w0 / 2)) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))],
                [(tx + x * w1 / 2, yt, -(ty + z * w1 / 2)) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]]), ochre, flat=True)
    for a in (0.0, pi / 2, pi, 3 * pi / 2):
        T = M(tx, 0, -ty, 0, a, 0)
        hw_ = lambda y: (w0 - (w0 - w1) * (y - yb) / (yt - yb)) / 2  # noqa: E731
        for ya, yz in ((6.0, 14.6), (16.3, yt - 3.4)):  # the fluting: five ribs a face, following the taper
            for k in range(-2, 3):
                ra, rz = hw_(ya), hw_(yz)
                A.add(loft([[(k * ra * 0.3 - 0.17, ya, ra), (k * ra * 0.3 + 0.17, ya, ra), (k * ra * 0.3 + 0.17, ya, ra + 0.3),
                             (k * ra * 0.3 - 0.17, ya, ra + 0.3)],
                            [(k * rz * 0.3 - 0.15, yz, rz), (k * rz * 0.3 + 0.15, yz, rz), (k * rz * 0.3 + 0.15, yz, rz + 0.25),
                             (k * rz * 0.3 - 0.15, yz, rz + 0.25)]]), ochre_d, T)
        # the mid hood on brackets (15.5 m) and an octagonal window under it
        hw = w0 - (w0 - w1) * (15.5 - yb) / (yt - yb)
        sec = [(-hw / 2 - 1.0, 15.5, hw / 2), (hw / 2 + 1.0, 15.5, hw / 2), (hw / 2 + 1.0, 15.0, hw / 2 + 1.4),
               (-hw / 2 - 1.0, 15.0, hw / 2 + 1.4)]
        A.add(loft([sec, [(x, y + 0.35, z) for x, y, z in sec]]), ochre_d, T)
        for s in (-1, 1):
            A.add(box(0.35, 1.6, 1.2), ochre, T @ M(s * hw * 0.38, 14.2, hw / 2 + 0.55))
        oculus(A, T @ M(0, 0, hw / 2 + 0.14), 0, 12.6, 0.55, "dark_opening", ochre_d, seg=20, d=0.16, fw=0.14)
        # the belfry: three narrow recessed louvred arches under the cap
        for k in (-1, 0, 1):
            opening(A, T @ M(k * 1.4, 0, w1 / 2 + 0.14), 0, 25.2, 0.7, 2.6, "dark_opening", ochre_d, seg=16, d=0.14, fw=0.12, sill=False)
    bx(w1 + 0.6, 0.6, w1 + 0.6, tx, yt - 0.3, ty, ochre_d)
    cap = [(-1, -1), (1, -1), (1, 1), (-1, 1)]  # the flared cap: wide eaves, a low pyramid
    A.add(loft([[(tx + x * (w1 / 2 + 1.8), yt + 0.3, -(ty + z * (w1 / 2 + 1.8))) for x, z in cap],
                [(tx + x * (w1 / 2 + 1.8), yt + 0.6, -(ty + z * (w1 / 2 + 1.8))) for x, z in cap],
                [(tx + x * 0.5, yt + 2.3, -(ty + z * 0.5)) for x, z in cap]]), ochre_d)
    A.add(box(0.2, 1.8, 0.2), "iron_dark", M(tx, yt + 3.1, -ty))
    A.add(box(0.9, 0.18, 0.18), "iron_dark", M(tx, yt + 3.5, -ty))
