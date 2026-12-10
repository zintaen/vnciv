# Nhà thờ Lớn Hà Nội (St Joseph's Cathedral, 1886, neo-Gothic); executed by vnkit_lm.py (frame and materials there).
#
# Measured: vi.wikipedia "Nhà thờ Lớn Hà Nội" (read 2026-11-30): 64.5 m long and 20.5 m wide; two bell towers, 31.5 m
# high, with stone pillars at their corners; a stone cross on top; one large central portal and two smaller doors at the
# towers' feet; pointed (ogival) doors and windows; a large clock in the middle of the facade; fired-clay tile roof.
# OpenStreetMap way/28912942 and its building:part ways 910389729..37 give the plan and heights: outline 65.6 × 21.0 m
# on a long axis of 59.4° (the facade faces ENE, onto Nhà Thờ street's square); the towers 31.5 m on 5.7 m deep plots at
# the front; the nave and the transept 18.9 m (gabled, roof #B28174); the aisles 12.6 m (skillion); the apse behind.
# Drawn from Wikimedia Commons photographs (visual reference only, no texture used):
#   https://commons.wikimedia.org/wiki/File:St_Joseph_Cathedral_Hanoi_2025-10-26.jpg
#   https://commons.wikimedia.org/wiki/File:Nh%C3%A0_th%E1%BB%9D_L%E1%BB%9Bn_H%C3%A0_N%E1%BB%99i,_Nh%C3%A0_th%E1%BB%9D_Ch%C3%ADnh_t%C3%B2a_Th%C3%A1nh_Giuse_June_2016_cropped.jpg
# the facade split (towers 6.6 m, middle 7.6 m: the photos show three nearly equal bays, OSM's parts say 6 / 9.4 m),
# the storey bands (6.6, 12.8, 18.3, 24.0, 29.3 m, scaled from the frontal photo against the 31.5 m towers), the
# middle's gable (to 22.5 m) and cross (to 26 m), the clock (20.5 m) and the round window (13.1 m), the window and
# buttress counts and sizes, the arcaded tower parapets, the eaves heights (nave 15 m, aisles 8.5 m), the apse roof,
# the front steps and the weathered grey of the render (darker than OSM's #BEC0C5, as the photos show).
from math import pi, sin, cos, atan2, radians
from mathutils import Vector


@landmark("lma_nhatholon", "hn", "Q1923783", note="St Joseph's Cathedral: twin square bell towers with arcaded tops, "
          "pointed portals, round window, clock and stone cross", ao_r=3.0, night="flood")
def lma_nhatholon(A, L):
    stone = mat_add("ntl_wall_render", "#807d77", 0.9, 0.0)  # the weathered grey render (plaster detail in game)
    trim = mat_add("ntl_trim_band", "#64615c", 0.9, 0.0)  # bands, frames, buttresses (darker with age)
    stain = mat_add("ntl_stain", "#56534e", 0.95, 0.0)  # the dark weathering streaks under the bands
    louvre = mat_add("ntl_louvre", "#35332f", 0.8, 0.0)
    slat = mat_add("ntl_louvre_slat", "#57534c", 0.8, 0.0)  # the belfry louvres' boards
    roof = mat_add("ntl_roof_tile", "#b28174", 0.75, 0.0)  # OSM roof:colour
    roof_old = mat_add("ntl_roof_tile_old", "#8c6458", 0.8, 0.0)  # older, darker tile runs
    ridge_t = mat_add("ntl_roof_tile_ridge", "#6e4c42", 0.8, 0.0)
    plinth = mat_add("ntl_plinth_stone", "#5b5852", 0.9, 0.0)  # the darker, damp foot of the walls
    paving = mat_add("ntl_forecourt_paving", "#a29c90", 0.9, 0.0)
    door = mat_add("ntl_door_wood", "#4a2f20", 0.65, 0.0)
    panel = mat_add("ntl_door_panel_wood", "#61402b", 0.65, 0.0)
    iron = mat_add("ntl_fence_iron", "#24272a", 0.5, 0.7)
    hedge = mat_add("ntl_hedge", "#3f6a35", 0.95, 0.0)
    b = radians(L["axis"][0])
    A.front = b
    R = frame(b)  # local: +z = toward the facade (u), x = -w (w: right of the bearing)

    def plate(pts, col, T):
        """One flat face (local x-y points, counter-clockwise seen from +z) on a wall facing +z after T: no sides, no
        back (it lies on the wall), so the winding is set here rather than by Asset.add's volume test."""
        USED.setdefault(A.name, set()).add(col)
        h = MAT[col][0]
        o = len(A.V)
        A.V.extend(tuple(T @ Vector((px, py, pz))) for px, py, pz in pts)
        A.F.append(tuple(range(o, o + len(pts))))
        A.fc.append(tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)) + tuple(MAT[col][1:3])); A.ft.append(0); A.ff.append(True)
        A.fuv.append(None); A.fmat.append(None)

    def lancet(w, h, n=16):
        a = w * sin(pi / 3)
        right = [(-w / 2 + w * cos(t), h - a + w * sin(t)) for t in (pi / 3 * k / n for k in range(n + 1))]
        left = [(-x, y) for x, y in reversed(right[:-1])]
        return [(-w / 2, 0.0), (w / 2, 0.0)] + right + left

    def win(w, h, x, y, z, ry=0.0, col=louvre, frame_w=0.22, d=0.12):
        """A recessed pointed opening on a wall plane facing +z after ry (deep ones, d >= 0.25, stay solid steps)."""
        T = R @ M(x, y, z, 0, ry, 0)
        if d >= 0.25:
            p = lancet(w, h, 12)
            A.add(loft([[(px, py, 0) for px, py in p], [(px, py, d + 0.05) for px, py in p]]), col, T)
            return
        if frame_w:
            opening(A, T, 0, 0, w, h, col, trim, seg=16, pointed=w * 0.28, d=0.16, fw=frame_w, sill=(y > 0.25))
        else:
            p = lancet(w, h, 12)
            A.add(loft([[(px, py, -0.02) for px, py in p], [(px, py, 0.04) for px, py in p]]), col, T)

    def disc(r, x, y, z, col, d=0.15, seg=16):  # a flat round plate standing d proud of the wall
        plate([(r * cos(2 * pi * k / seg), r * sin(2 * pi * k / seg), d) for k in range(seg)], col, R @ M(x, y, z))

    def bx(w, h, l, x, y, z, col, ry=0.0):  # a box by its bottom centre (local frame)
        A.add(box(w, h, l), col, R @ M(x, y + h / 2, z, 0, ry, 0))

    def pin(r, h, x, y, z, col=trim):  # a small square pinnacle
        A.add(cone(r, h, 4, pi / 4), col, R @ M(x, y + h / 2, z))

    def louvres(w, h, x, y, z, ry, storey):
        """A lancet's stone mullion, and in the two belfry storeys four louvre boards across it (flat plates)."""
        T = R @ M(x, y, z, 0, ry, 0)
        hs = h - w * 0.87  # (the arch springs here)
        plate([(-0.06, 0.0, 0.1), (0.06, 0.0, 0.1), (0.06, hs + 0.3, 0.1), (-0.06, hs + 0.3, 0.1)], trim, T)
        if storey >= 2:
            for k in range(4):
                yy = 0.5 + k * (hs - 0.6) / 3.5
                plate([(-w / 2, yy, 0.09), (w / 2, yy, 0.09), (w / 2, yy + 0.16, 0.09), (-w / 2, yy + 0.16, 0.09)], slat, T)

    ZF, ZB = 30.8, 25.1  # the towers' front and back (OSM)
    NW, AW = 4.9, 10.4  # nave half width, aisle outer half width
    TW, CW = 6.6, 7.6  # tower and middle widths
    TH, BANDS = 29.3, (6.6, 12.8, 18.3, 24.0, 29.3)

    # --- front steps ----------------------------------------------------------------------------------------------
    for k in range(3):
        bx(2 * TW + CW + 1.0 - k * 0.6, 0.3 * (k + 1), 2.4 - k * 0.7, 0, 0, ZF + 1.2 - k * 0.35, "stone_light")
    # the forecourt: paving to the railing, the iron railing with its gate gap, two clipped bushes by the steps, and
    # the white Regina Pacis statue on its dark pedestal to the right of the portal (as the photos show; placed by eye)
    FZ = ZF + 7.5
    bx(2 * AW + 2.0, 0.08, FZ - ZF - 2.4, 0, 0, (ZF + 2.4 + FZ) / 2, paving)
    for s in (-1, 1):
        x0, x1 = s * 2.2, s * (AW + 1.0)
        bx(abs(x1 - x0), 0.08, 0.08, (x0 + x1) / 2, 1.1, FZ, iron)
        bx(abs(x1 - x0), 0.08, 0.08, (x0 + x1) / 2, 0.25, FZ, iron)
        bx(abs(x1 - x0), 0.35, 0.3, (x0 + x1) / 2, 0, FZ, plinth)
        n = int(abs(x1 - x0) / 0.45)
        for k in range(n + 1):  # the railing's 3D iron bars
            x = x0 + (x1 - x0) * k / n
            A.add(box(0.05, 1.1, 0.05), iron, R @ M(x, 0.9, FZ))
        bx(0.5, 1.7, 0.5, s * 2.2, 0, FZ, plinth)  # the gate piers
        A.add(ico(1.0, 2), hedge, R @ M(s * 5.6, 1.0, ZF + 3.3, 0, 0, 0, 1, 0.85, 1))
        A.add(cyl(0.55, 0.45, 0.6, 16), "stone_light", R @ M(s * 5.6, 0.3, ZF + 3.3))
    bx(1.5, 3.4, 1.5, 4.4, 0, ZF + 4.2, plinth)
    bx(1.8, 0.3, 1.8, 4.4, 3.4, ZF + 4.2, "stone_light")
    A.add(cone(0.65, 1.7, 16), "white", R @ M(4.4, 4.55, ZF + 4.2))
    A.add(capsule(0.34, 1.1, 16, 8), "white", R @ M(4.4, 5.9, ZF + 4.2))
    A.add(sphere(0.24, 16, 10), "white", R @ M(4.4, 6.85, ZF + 4.2))

    # --- the two towers -----------------------------------------------------------------------------------------------
    for s in (-1, 1):
        cx = s * (CW / 2 + TW / 2)
        zc, dz = (ZF + ZB) / 2, ZF - ZB
        A.add(box(TW, TH, dz), stone, R @ M(cx, TH / 2, zc), bev=0.08)
        bx(TW + 0.24, 1.1, dz + 0.24, cx, 0, zc, plinth)
        for yb in BANDS[:-1]:  # string courses
            bx(TW + 0.3, 0.35, dz + 0.3, cx, yb - 0.15, zc, trim)
        bx(TW + 0.5, 0.45, dz + 0.5, cx, TH - 0.2, zc, trim)  # cornice
        # the arcaded parapet: posts, rails, taller corner posts with pinnacles
        top = TH + 0.25
        for side in range(4):
            ry = side * pi / 2
            half = (TW if side % 2 == 0 else dz) / 2 + 0.1
            off = (dz if side % 2 == 0 else TW) / 2 + 0.1
            n = 9 if side % 2 == 0 else 8
            for k in range(n):
                t = -half + 2 * half * (k + 0.5) / n
                A.add(box(0.22, 1.5, 0.3), trim, R @ M(cx, top, zc) @ M(0, 0, 0, 0, ry, 0) @ M(t, 0.75, off))
            A.add(box(2 * half, 0.35, 0.34), trim, R @ M(cx, top, zc) @ M(0, 0, 0, 0, ry, 0) @ M(0, 1.65, off))
        for qx in (-1, 1):
            for qz in (-1, 1):
                px, pz = cx + qx * (TW / 2 + 0.05), zc + qz * (dz / 2 + 0.05)
                bx(0.6, 2.4, 0.6, px, TH, pz, trim)
                pin(0.42, 1.2, px, TH + 2.4, pz)
        # front-facing buttresses at the tower's two edges, stepping back storey by storey, a gablet on each step
        for ex in (-1, 1):
            bxp = cx + ex * (TW / 2 - 0.45)
            for i, (y0, y1) in enumerate(zip((0.0,) + BANDS[:-1], BANDS)):
                dep = 0.9 - i * 0.15
                bx(0.9, y1 - y0, dep, bxp, y0, ZF + dep / 2, trim)
                pin(0.5, 1.6, bxp, y1 - 1.2, ZF + dep - 0.1)
        # outer side buttresses (on the side face away from the middle)
        sx = cx + s * TW / 2
        for ez in (-1, 1):
            bzp = zc + ez * (dz / 2 - 0.45)
            for i, (y0, y1) in enumerate(zip((0.0,) + BANDS[:-1], BANDS)):
                dep = 0.8 - i * 0.13
                bx(dep, y1 - y0, 0.9, sx + s * dep / 2, y0, bzp, trim)
        # windows: the side door and a lancet below, three lancets on each storey above (front and outer side); on all
        # four faces in the two belfry storeys
        win(1.9, 4.8, cx + s * 0.6, 0.0, ZF, col=door)
        for py in (0.5, 2.1):
            plate([(-0.75, py, 0.1), (0.75, py, 0.1), (0.75, py + 1.2, 0.1), (-0.75, py + 1.2, 0.1)], panel, R @ M(cx + s * 0.6, 0, ZF))
        win(0.8, 3.2, cx - s * 1.9, 2.0, ZF)
        for i, (y0, y1) in enumerate(zip(BANDS[:-1], BANDS[1:])):
            h = (y1 - y0) - 1.6
            w = 0.95 if i < 3 else 1.05
            faces = [(0.0, ZF, TW)] + [(s * pi / 2, None, dz)]
            if i >= 2:
                faces += [(-s * pi / 2, None, dz), (pi, ZB, TW)]
            for ry, z0, span in faces:
                for k in (-1, 0, 1):
                    t = k * span / 3.4
                    if ry == 0.0:
                        win(w, h, cx + t, y0 + 0.8, ZF)
                        louvres(w, h, cx + t, y0 + 0.8, ZF, 0.0, i)
                    elif ry == pi:
                        win(w, h, cx - t, y0 + 0.8, ZB, ry=pi)
                        louvres(w, h, cx - t, y0 + 0.8, ZB, pi, i)
                    else:  # a side face: x = cx ± TW/2, along z
                        sgn = 1 if ry > 0 else -1
                        win(w * 0.9, h, cx + sgn * TW / 2, y0 + 0.8, zc - sgn * 0 + t, ry=ry)
                        louvres(w * 0.9, h, cx + sgn * TW / 2, y0 + 0.8, zc + t, ry, i)

    # --- weathering: dark streaks running down from each band (the grey, rain-stained render is the signature look)
    import random
    rnd = random.Random(1886)
    for s in (-1, 1):
        cx = s * (CW / 2 + TW / 2)
        for y1 in BANDS:
            for k in range(5):
                h = rnd.uniform(1.5, 4.5)
                sw, sx = rnd.uniform(0.25, 0.7), cx + rnd.uniform(-TW / 2 + 0.6, TW / 2 - 0.6)
                plate([(sx - sw / 2, y1 - h, ZF + 0.02), (sx + sw / 2, y1 - h, ZF + 0.02), (sx + sw / 2, y1, ZF + 0.02), (sx - sw / 2, y1, ZF + 0.02)], stain, R)
                hz = rnd.uniform(1.5, 4.5)
                sw, sz = rnd.uniform(0.25, 0.7), ZB + rnd.uniform(0.8, ZF - ZB - 0.8)
                plate([(-sw / 2, y1 - hz, 0), (sw / 2, y1 - hz, 0), (sw / 2, y1, 0), (-sw / 2, y1, 0)], stain, R @ M(cx + s * (TW / 2 + 0.02), 0, sz, 0, s * pi / 2, 0))
    for y1 in (8.4, 11.4, 15.0, 18.8):
        for k in range(3):
            h = rnd.uniform(1.0, 3.0)
            sw, sx = rnd.uniform(0.2, 0.5), rnd.uniform(-CW / 2 + 0.4, CW / 2 - 0.4)
            plate([(sx - sw / 2, y1 - h, ZF + 0.02), (sx + sw / 2, y1 - h, ZF + 0.02), (sx + sw / 2, y1, ZF + 0.02), (sx - sw / 2, y1, ZF + 0.02)], stain, R)

    # --- the middle bay: portal, arcade, round window, niche row, clock, gable and cross -----------------------------
    zc = (ZF + ZB) / 2
    A.add(box(CW, 19.0, ZF - ZB), stone, R @ M(0, 9.5, zc), bev=0.08)
    for yb in (8.4, 11.4, 15.0, 18.8):
        bx(CW, 0.3, ZF - ZB + 0.2, 0, yb, zc, trim)
    bx(CW + 0.2, 1.1, ZF - ZB + 0.2, 0, 0, zc, plinth)
    gab = [(-CW / 2, 19.0), (CW / 2, 19.0), (0.0, 22.5)]  # the front gable, stepped back on the wall
    A.add(loft([[(x, y, ZF - 0.6) for x, y in gab], [(x, y, ZF) for x, y in gab]]), stone, R)
    A.add(loft([[(x * 1.06, y + 0.25, ZF - 0.7) for x, y in gab], [(x * 1.06, y + 0.25, ZF + 0.1) for x, y in gab]]), trim,
          R @ M(0, -0.25 * 0, 0))
    for sx in (-1, 1):  # the gable's corner pinnacles
        bx(0.6, 2.2, 0.6, sx * (CW / 2 - 0.3), 19.0, ZF - 0.3, trim)
        pin(0.4, 1.4, sx * (CW / 2 - 0.3), 21.2, ZF - 0.3)
    bx(0.55, 3.6, 0.5, 0, 22.3, ZF - 0.3, stone)  # the stone cross
    bx(2.0, 0.5, 0.5, 0, 24.6, ZF - 0.3, stone)
    # the portal: stepped archivolts receding inward to the recessed wooden doors and carved tympanum
    A.add_trim(_arch_surround_mesh(4.6, 8.0, 0.50, 0.18, 0.40, 16, pointed=4.6 * 0.28), trim, "stone", R @ M(0, 0.0, ZF))
    A.add_trim(_arch_surround_mesh(3.4, 7.2, 0.60, 0.06, 0.22, 16, pointed=3.4 * 0.28), stone, "stone", R @ M(0, 0.0, ZF))
    p_door = lancet(3.4, 7.2, 16)
    A.add(loft([[(px, py, 0.0) for px, py in p_door], [(px, py, 0.06) for px, py in p_door]]), door, R @ M(0, 0.0, ZF))
    for sx_ in (-0.85, 0.85):  # the portal's two leaves: raised panels, and the carved tympanum
        for py in (0.6, 2.4):
            A.add(box(1.2, 1.5, 0.04), panel, R @ M(sx_, py + 0.75, ZF + 0.07))
    disc(0.75, 0, 5.6, ZF + 0.08, panel, d=0.04, seg=16)
    for k in range(6):
        a = k * pi / 3
        disc(0.32, sin(a) * 0.7, 5.6 + cos(a) * 0.7, ZF + 0.08, panel, d=0.05, seg=16)
    for sx_ in (-1, 1):  # slim columns in the portal's inward-stepped jambs
        A.add(cyl(0.16, 0.16, 5.2, 16), trim, R @ M(sx_ * 2.35, 2.6, ZF + 0.30))
        A.add(cyl(0.16, 0.16, 4.6, 16), trim, R @ M(sx_ * 1.80, 2.3, ZF + 0.18))
    for k in range(7):  # the arcade over the portal
        win(0.55, 2.0, -2.7 + k * 0.9, 8.9, ZF, frame_w=0.12)
    oculus(A, R @ M(0, 0, ZF), 0, 13.1, 1.35, "glass_stained", trim, seg=24, d=0.22, fw=0.40)
    A.add(cyl(0.35, 0.35, 0.10, 16), trim, R @ M(0, 13.1, ZF + 0.06, pi / 2, 0, 0))
    for k in range(8):
        a = k * pi / 4
        A.add(box(0.12, 2.6, 0.08), trim, R @ M(0, 13.1, ZF + 0.06, 0, 0, a))
    for k in (-3, -2, -1, 1, 2, 3):  # the row of small lancets, the statue niche in the middle
        win(0.5, 2.4, k * 0.95, 15.4, ZF, frame_w=0.12)
    A.add_trim(_arch_surround_mesh(1.1, 3.0, 0.22, 0.0, 0.44, 16, pointed=1.1 * 0.28), trim, "stone", R @ M(0, 15.3, ZF))
    A.add(box(1.54, 0.16, 0.46), trim, R @ M(0, 15.22, ZF + 0.22))
    p_niche = lancet(1.1, 3.0, 16)
    A.add(loft([[(px, py, 0.0) for px, py in p_niche], [(px, py, 0.05) for px, py in p_niche]]), "dark_opening", R @ M(0, 15.3, ZF))
    A.add(capsule(0.28, 1.4, 16, 8), "white", R @ M(0, 16.3, ZF + 0.22))  # the statue recessed inside the 0.44 m niche
    oculus(A, R @ M(0, 0, ZF), 0, 20.4, 0.80, "clock_face", "black", seg=20, d=0.18, fw=0.15)
    A.add(box(0.07, 0.55, 0.04), "black", R @ M(0, 20.4 + 0.26, ZF + 0.06))
    A.add(box(0.07, 0.4, 0.04), "black", R @ M(0.17, 20.4 - 0.1, ZF + 0.06, 0, 0, 2.1))

    # --- nave, aisles, transept, apse ---------------------------------------------------------------------------------
    NZ0, NZ1 = -24.0, ZB  # the nave from the apse to the towers
    nl = NZ1 - NZ0
    nz = (NZ0 + NZ1) / 2
    bx(2 * NW, 15.0, nl, 0, 0, nz, stone)
    A.add(gable(2 * NW, nl, 3.9, 0.4, 15.0), roof, R @ M(0, 0, nz))
    bx(0.45, 0.3, nl, 0, 18.85, nz, ridge_t)  # the ridge tiles
    for s in (-1, 1):  # older tile runs on the nave roof
        for f0, f1 in ((0.05, 0.22), (0.4, 0.5), (0.72, 0.9)):
            za, zb = NZ0 + nl * f0, NZ0 + nl * f1
            e, t = (s * (NW + 0.4), 15.0 + 0.04), (s * 0.3, 18.9 - 0.3 * 3.9 / (NW + 0.4) + 0.04)
            pts = [(e[0], e[1], za), (e[0], e[1], zb), (t[0], t[1], zb), (t[0], t[1], za)]
            plate(pts if s < 0 else pts[::-1], roof_old, R)
    for s in (-1, 1):
        for z0, z1 in ((NZ0, -4.5), (1.3, NZ1)):  # the aisles either side of the transept
            zl, zm = z1 - z0, (z0 + z1) / 2
            xm = s * (NW + AW) / 2
            bx(AW - NW, 8.5, zl, xm, 0, zm, stone)
            bx(AW - NW + 0.2, 1.0, zl, xm + s * 0.1, 0, zm, plinth)
            # two or three runs of older tile along the aisle roof
            for k, (f0, f1) in enumerate(((0.1, 0.3), (0.55, 0.7))):
                za, zb = z0 + zl * f0, z0 + zl * f1
                top = lambda x: 12.9 - (x - NW) / (AW + 0.4 - NW) * 4.4 + 0.05  # noqa: E731 (the aisle roof's top)
                p0, p1 = (s * (NW + 0.3), top(NW + 0.3)), (s * (AW + 0.3), top(AW + 0.3))
                pts = [(p1[0], p1[1], za), (p1[0], p1[1], zb), (p0[0], p0[1] + 0.1, zb), (p0[0], p0[1] + 0.1, za)]
                plate(pts if s < 0 else pts[::-1], roof_old, R)
            sec = [(s * NW, 12.6), (s * (AW + 0.4), 8.2), (s * (AW + 0.4), 8.5), (s * NW, 12.9)]
            A.add(loft([[(x, y, z0) for x, y in sec], [(x, y, z1) for x, y in sec]]), roof, R)
            nb = max(2, round(zl / 5.0))
            for k in range(nb + 1):  # buttresses and, between them, the aisle windows
                zz = z0 + 0.4 + (zl - 0.8) * k / nb
                bx(0.8, 7.5, 0.7, s * (AW + 0.4), 0, zz, trim)
                pin(0.35, 1.2, s * (AW + 0.4), 7.5, zz)
                if k < nb:
                    win(1.2, 4.2, s * (AW + 0.02), 2.2, zz + (zl - 0.8) / nb / 2, ry=s * pi / 2, col="glass_stained", frame_w=0.18)
            for k in range(nb):  # the clerestory: small lancets over the aisle roofs
                zz = z0 + 0.4 + (zl - 0.8) * (k + 0.5) / nb
                win(0.7, 1.6, s * (NW + 0.02), 12.9, zz, ry=s * pi / 2, col="glass_stained", frame_w=0.1)
    # the transept: across the nave, gabled ends with a tall window
    TZ0, TZ1 = -4.5, 1.3
    bx(2 * AW + 0.2, 15.0, TZ1 - TZ0, 0, 0, (TZ0 + TZ1) / 2, stone)
    bx(2 * AW + 0.4, 1.0, TZ1 - TZ0 + 0.2, 0, 0, (TZ0 + TZ1) / 2, plinth)
    A.add(gable(TZ1 - TZ0, 2 * AW + 0.2, 3.9, 0.4, 15.0), roof, R @ M(0, 0, (TZ0 + TZ1) / 2, 0, pi / 2, 0))
    for s in (-1, 1):
        win(2.0, 7.5, s * (AW + 0.12), 3.0, (TZ0 + TZ1) / 2, ry=s * pi / 2, col="glass_stained", frame_w=0.3)
        tri = [(TZ0 - 0.3, 15.0), (TZ1 + 0.3, 15.0), ((TZ0 + TZ1) / 2, 19.3)]  # the stone gable end over the roof's
        x0, x1 = s * (AW + 0.1), s * (AW + 0.55)
        A.add(loft([[(x0, y, z) for z, y in tri], [(x1, y, z) for z, y in tri]]), stone, R)
        bx(0.5, 2.2, 0.4, s * (AW + 0.3), 18.6, (TZ0 + TZ1) / 2, stone)  # a small cross on each transept gable
        bx(0.5, 0.4, 1.3, s * (AW + 0.3), 19.9, (TZ0 + TZ1) / 2, stone)
    # the apse: a half-polygon behind the nave (OSM outline), walls to 12 m and a hipped roof
    ap = [(7.6, -24.0), (7.1, -29.4), (3.6, -34.5), (-3.6, -34.5), (-7.1, -29.4), (-7.6, -24.0)]
    A.add(loft([[(x, 0, z) for x, z in ap], [(x, 12.0, z) for x, z in ap]]), stone, R)
    A.add(loft([[(x * 1.03, 0, z - 0.1 * (z < -24.5)) for x, z in ap], [(x * 1.03, 1.0, z - 0.1 * (z < -24.5)) for x, z in ap]]), plinth, R)
    A.add(loft([[(x * 1.05, 12.0, z - 0.3 * (z < -24.5)) for x, z in ap],
                [(x * 0.08, 17.6, -24.0 + (z + 24.0) * 0.12) for x, z in ap]]), roof, R)
    bx(2 * 0.9 * 7.6, 0.4, 0.6, 0, 11.8, -24.0, trim)
    for (x0, z0), (x1, z1) in zip(ap, ap[1:]):  # a tall window on each face of the apse
        xm, zm = (x0 + x1) / 2, (z0 + z1) / 2
        nx, nz = z1 - z0, -(x1 - x0)
        if xm * nx + (zm + 27.0) * nz < 0:
            nx, nz = -nx, -nz
        win(1.2, 5.0, xm, 3.0, zm, ry=atan2(nx, nz), col="glass_stained", frame_w=0.18)
