# Nhà thờ Hàm Long (Hàm Long church, Franciscan, Gothic, 1934); executed by vnkit_lm.py (frame and materials there).
#
# Measured: OpenStreetMap way/944513319 (the outline: 44.0 × 26.8 m on a long axis of 24.6°; the front tower 8.1 m wide
# standing 3.3 m proud of the nave front, which faces NNE onto Hàm Long street; the nave 16.1 m wide; the sanctuary end
# 21.7 m wide with a chapel either side). vi.wikipedia "Nhà thờ Hàm Long" (read 2026-11-30): Gothic, 17 m high, the
# bell tower over the main door with a Franciscan relief below it; brown doors.
# Drawn from Wikimedia Commons photographs (visual reference only, no texture used):
#   https://commons.wikimedia.org/wiki/File:Nh%C3%A0_th%E1%BB%9D_H%C3%A0m_Long.jpg
#   https://commons.wikimedia.org/wiki/File:Ham_Long_Church.png (the nave inside: pointed arches, tall lancets)
# the 17 m read as the tower gable's apex (cross above it), the tower's eaves (14.5 m), the nave and sanctuary heights
# (8.5 m walls, 12.5 m ridge: the nave roof meets the tower at about half its height in the photo), the facade's openings (door arch, three lancets, two louvred belfry lancets, the clock in
# a tall blind arch), the side buttresses and windows, the pale grey render (the photo; not red brick) and the tile
# colour (not visible in the photos used).
from math import pi, radians
from mathutils import Vector


@landmark("lma_nhathohamlong", "hn", "Q1932222", note="Hàm Long church: pale Gothic front tower with a gable, clock "
          "and lancets over the door; nave and wider sanctuary", ao_r=2.5, night="flood")
def lma_nhathohamlong(A, L):
    wall = mat_add("hl_render", "#cfc8b8", 0.9, 0.0)
    trim = mat_add("hl_trim", "#ada594", 0.9, 0.0)
    plinth = mat_add("hl_plinth_stone", "#8f897c", 0.9, 0.0)  # the darker foot of the walls
    gate = mat_add("hl_gate_iron", "#1f3029", 0.5, 0.7)  # the dark green wrought-iron porch gate
    paving = mat_add("hl_forecourt_paving", "#aaa395", 0.9, 0.0)
    leaf = mat_add("hl_tree_leaf", "#47703a", 0.95, 0.0)
    bark = mat_add("hl_tree_bark", "#5a4634", 0.95, 0.0)
    roof = "tile_old"
    b = radians(L["axis"][0])
    A.front = b
    R = frame(b)  # local: z = u (toward the front), x = -w

    def bx(w, h, l, x, y, z, col):
        A.add(box(w, h, l), col, R @ M(x, y + h / 2, z))

    def lancet(w, h, n=3):
        a = w * 0.866
        from math import cos, sin
        right = [(-w / 2 + w * cos(t), h - a + w * sin(t)) for t in (pi / 3 * k / n for k in range(n + 1))]
        return [(-w / 2, 0.0), (w / 2, 0.0)] + right + [(-x, y) for x, y in reversed(right[:-1])]

    def plate(pts, col, T):
        """One flat face (x-y points, counter-clockwise seen from +z) facing +z after T: no sides, no back."""
        USED.setdefault(A.name, set()).add(col)
        h = MAT[col][0]
        o = len(A.V)
        A.V.extend(tuple(T @ Vector((px, py, pz))) for px, py, pz in pts)
        A.F.append(tuple(range(o, o + len(pts))))
        A.fc.append(tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))); A.ft.append(0); A.ff.append(True)

    def win(w, h, x, y, z, ry=0.0, col="glass_stained", fr=0.18):
        T = R @ M(x, y, z, 0, ry, 0)
        if fr:
            p = lancet(w + 2 * fr, h + fr)
            A.add(loft([[(px, py - fr * 0.3, 0) for px, py in p], [(px, py - fr * 0.3, 0.1) for px, py in p]]), trim, T)
        p = lancet(w, h)
        A.add(loft([[(px, py, 0) for px, py in p], [(px, py, 0.16) for px, py in p]]), col, T)

    x0 = -0.15  # the nave's middle (w 0.15)
    tx_ = 0.55  # the tower's middle (OSM: w -3.5 … 4.6)
    # --- nave (u -3 … 21.3), its side buttresses and lancets -----------------------------------------------------------
    A.add(box(16.1, 8.5, 24.3), wall, R @ M(x0, 4.25, 9.15), bev=0.08)
    bx(16.3, 0.9, 24.3, x0, 0, 9.15, plinth)
    A.add(gable(16.1, 24.3, 4.0, 0.5, 8.5), roof, R @ M(x0, 0, 9.15))
    for s in (-1, 1):
        for k in range(6):
            z = -2.0 + k * 4.4
            bx(0.7, 6.5, 0.8, x0 + s * 8.4, 0, z, trim)
            if k < 5:
                win(1.3, 4.0, x0 + s * 8.06, 2.2, z + 2.2, ry=s * pi / 2)
        bx(0.35, 0.45, 24.3, x0 + s * 8.1, 8.2, 9.15, trim)  # the eaves cornice
    # the nave front either side of the tower: wall up to the roof line, coping on the rakes
    tri = [(-8.05, 8.5), (8.05, 8.5), (0.0, 12.5)]
    A.add(loft([[(x + x0, y, 21.0) for x, y in tri], [(x + x0, y, 21.4) for x, y in tri]]), wall, R)
    for s in (-1, 1):
        A.add(loft([[(x0 + s * 8.3, 8.3, 21.0), (x0 + s * 8.3, 8.8, 21.0), (x0, 12.9, 21.0), (x0, 12.4, 21.0)],
                    [(x0 + s * 8.3, 8.3, 21.5), (x0 + s * 8.3, 8.8, 21.5), (x0, 12.9, 21.5), (x0, 12.4, 21.5)]]), trim, R)
        win(0.9, 3.0, x0 + s * 6.0, 3.0, 21.4, col="glass_stained", fr=0.15)
        bx(0.7, 6.0, 0.7, tx_ + s * 4.6, 0, 24.9, trim)
        A.add(sphere(0.4, 8, 6), trim, R @ M(tx_ + s * 4.6, 6.4, 24.9))  # the finials either side of the porch
        # a big shade tree either side of the front (the photos show them), trunk and two crowns
        A.add(cyl(0.3, 0.4, 6.0, 6), bark, R @ M(tx_ + s * 10.0, 3.0, 27.0))
        A.add(ico(3.6, 1), leaf, R @ M(tx_ + s * 10.0, 8.0, 27.0, 0, 0, 0, 1, 0.8, 1))
        A.add(ico(2.6, 1), leaf, R @ M(tx_ + s * 9.0, 10.2, 26.0, 0, 0, 0, 1, 0.8, 1))

    # --- the sanctuary end (u -19.4 … -3): wider, with a chapel either side ---------------------------------------------
    A.add(box(21.7, 8.5, 16.4), wall, R @ M(0.15, 4.25, -11.2), bev=0.08)
    bx(21.9, 0.9, 16.6, 0.15, 0, -11.2, plinth)
    A.add(gable(21.7, 16.4, 4.6, 0.5, 8.5), roof, R @ M(0.15, 0, -11.2))
    for s, half in ((-1, 13.9), (1, 12.9)):
        cw = half - 10.8
        bx(cw, 6.5, 4.4, s * (10.8 + cw / 2), 0, -9.2, wall)
        A.add(gable(4.4, cw + 0.6, 1.6, 0.3, 6.5), roof, R @ M(s * (10.8 + cw / 2), 0, -9.2, 0, pi / 2, 0))
        for z in (-17.0, -13.5, -5.0):
            win(1.2, 4.0, s * 10.96, 2.2, z, ry=s * pi / 2)
    win(1.4, 4.5, -1.3, 2.8, -19.45, ry=pi)
    win(1.4, 4.5, 1.6, 2.8, -19.45, ry=pi)

    # --- the front tower: door, three lancets, belfry, clock in a tall blind arch, gable and cross -------------------
    TZ0, TZ1, TW = 17.0, 24.6, 8.1
    tx = 0.55  # (OSM: w -3.5 … 4.6)
    A.add(box(TW, 14.5, TZ1 - TZ0), wall, R @ M(tx, 7.25, (TZ0 + TZ1) / 2), bev=0.08)
    bx(TW + 0.2, 0.9, TZ1 - TZ0 + 0.2, tx, 0, (TZ0 + TZ1) / 2, plinth)
    for s in (-1, 1):  # corner pilasters
        bx(0.8, 14.5, 0.4, tx + s * (TW / 2 - 0.4), 0, TZ1 + 0.2, trim)
    gab = [(-TW / 2 - 0.2, 14.5), (TW / 2 + 0.2, 14.5), (0.0, 17.0)]  # the gable: apex 17 m (Wikipedia's height)
    A.add(loft([[(x + tx, y, TZ0) for x, y in gab], [(x + tx, y, TZ1 + 0.4) for x, y in gab]]), wall, R)
    for s in (-1, 1):
        A.add(loft([[(tx + s * (TW / 2 + 0.4), 14.3, TZ1 + 0.55), (tx + s * (TW / 2 + 0.4), 14.8, TZ1 + 0.55),
                     (tx, 17.5, TZ1 + 0.55), (tx, 17.0, TZ1 + 0.55)],
                    [(tx + s * (TW / 2 + 0.4), 14.3, TZ0 - 0.2), (tx + s * (TW / 2 + 0.4), 14.8, TZ0 - 0.2),
                     (tx, 17.5, TZ0 - 0.2), (tx, 17.0, TZ0 - 0.2)]]), roof, R)
    bx(0.3, 1.8, 0.3, tx, 17.3, TZ1 - 0.1, trim)  # the cross
    bx(1.0, 0.25, 0.3, tx, 18.3, TZ1 - 0.1, trim)
    win(5.4, 9.2, tx, 5.4, TZ1 + 0.4, col=wall, fr=0.22)  # the tall blind arch round the upper storey
    win(2.6, 4.6, tx, 0.0, TZ1 + 0.4, col="wood_dark", fr=0.3)  # the door (brown, the Franciscans' colour)
    win(1.3, 3.2, tx, 6.2, TZ1 + 0.6)
    for s in (-1, 1):
        win(0.8, 2.3, tx + s * 1.6, 6.2, TZ1 + 0.6)
        win(0.75, 2.4, tx + s * 1.25, 9.9, TZ1 + 0.6, col="iron_dark", fr=0.12)  # the louvred belfry lancets
    A.add(cyl(0.72, 0.72, 0.12, 16), "iron_dark", R @ M(tx, 13.4, TZ1 + 0.62, pi / 2, 0, 0))  # the clock
    A.add(cyl(0.6, 0.6, 0.12, 16), "clock_face", R @ M(tx, 13.4, TZ1 + 0.7, pi / 2, 0, 0))
    A.add(box(0.06, 0.45, 0.04), "black", R @ M(tx, 13.6, TZ1 + 0.78))
    A.add(box(0.06, 0.32, 0.04), "black", R @ M(tx + 0.12, 13.32, TZ1 + 0.78, 0, 0, 2.2))
    for s in (-1, 1):  # side faces of the tower over the nave roof: a louvred lancet each
        win(0.8, 2.4, tx + s * (TW / 2 + 0.01), 10.5, (TZ0 + TZ1) / 2 + 1.5, ry=s * pi / 2, col="iron_dark", fr=0.12)
    bx(TW + 0.3, 0.35, TZ1 - TZ0 + 0.3, tx, 14.3, (TZ0 + TZ1) / 2, trim)
    bx(9.0, 0.3, 2.0, tx, 0, TZ1 + 1.0, "stone_light")  # the step
    bx(14.0, 0.08, 6.0, tx, 0, TZ1 + 3.0, paving)
    # the wrought-iron porch gate before the door (the photo's signature): posts with lantern tops, a cresting beam,
    # an arched middle and close bars, all flat plates on both faces where thin
    GZ = TZ1 + 1.9
    for xp in (-4.0, -1.7, 1.7, 4.0):
        bx(0.45, 5.6, 0.45, tx + xp, 0, GZ, gate)
        A.add(cone(0.4, 0.9, 6), gate, R @ M(tx + xp, 6.05, GZ))
    bx(8.4, 0.35, 0.2, tx, 5.2, GZ, gate)
    for ry, dz in ((0.0, 0.11), (pi, -0.11)):
        T = R @ M(tx, 0, GZ + dz, 0, ry, 0)
        for k in range(23):
            x = -3.85 + 7.7 * k / 22
            if abs(x) < 1.5:
                top = 3.6 + 1.0 * (1 - (x / 1.5) ** 2) ** 0.5
            else:
                top = 5.2
            plate([(x - 0.03, 0.15, 0), (x + 0.03, 0.15, 0), (x + 0.03, top, 0), (x - 0.03, top, 0)], gate, T)
        for y in (1.2, 2.6, 4.4):
            plate([(-3.9, y, 0.01), (3.9, y, 0.01), (3.9, y + 0.08, 0.01), (-3.9, y + 0.08, 0.01)], gate, T)
