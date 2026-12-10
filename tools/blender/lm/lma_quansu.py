# Chùa Quán Sứ (73 Quán Sứ, rebuilt 1942 to the design of Nguyễn Ngọc Ngoạn and Nguyễn Xuân Tùng; the seat of the
# Vietnam Buddhist Sangha) (executed by vnkit_lm.py).
#
# Measured: the OpenStreetMap site (way 704134588) and its four buildings (ways 704134589-92), read in the frame of Phố
# Quán Sứ (way 617308704, bearing 18.5°; the pagoda faces the street, bearing 288.5°): the main hall 24.6 × 26.2 m
# (u -11..13.6 along the street, w -19.5..6.7 from it), the two front wings either side of the yard (u -25.6..-13.3 and
# 13.8..27.3) and the long range behind. vi.wikipedia "Chùa Quán Sứ" (read 2026-11-30): the three-entrance gate (tam
# quan) has three tiers of roof with the bell tower in the middle; past it a wide paved yard, 11 steps up to the high,
# square main hall with a gallery around it.
# Drawn from the Commons photos (visual reference only), not measured: File:Cổng chùa Quán Sứ.jpg (the gate: a round-
# headed arch with dark wooden doors and turned bars, white couplet panels either side, a name board, the round window
# of the bell storey with its red ring and the white panel "Chùa Quán Sứ" above it, tiled roofs on wooden brackets);
# File:Hanoi - Quán Sứ Temple - 1.jpg and File:Pagode Quán Sứ (2).jpg (the hall: grey stone steps the width of the
# front, square yellow pillars of the gallery under a yellow frieze, orange-red tiles, the clerestory's small grilled
# windows, a wheel-and-rays ornament in the ridge's middle and curled ends; three bronze incense urns on the grey paved
# yard, bonsai in stone planters). Estimated: every height (platform 1.8 m = 11 steps of 0.164 m, hall walls 6.6 m,
# ridge 14.4 m, gate 9.4 m to its eave, side entrances 5.6 m, wings 7 m), the tile tones and the weathering. The ridge
# carries the dharma wheel only (no dragons drawn).
@landmark("lma_quansu", "hn", "Q7273080", note="Quán Sứ pagoda: tam quan gate with the bell storey's round window, paved "
          "yard with bronze urns, square main hall on a stepped platform with a yellow-pillared gallery and two-tier "
          "curved roof", ao_r=3.0, night="flood")
def lma_quansu(A, L):
    yel = mat_add("quansu_yellow", "#e2b443", 0.85, 0.0)
    trim = mat_add("quansu_trim_stucco", "#f1ece0", 0.8, 0.0)
    stain = mat_add("quansu_stain", "#b48c38", 0.9, 0.0)
    plinth = mat_add("quansu_plinth_stone", "#8b877e", 0.9, 0.0)
    tile1 = mat_add("quansu_roof_tile", "#9c4a2d", 0.7, 0.0)  # newer, orange-red (the hall's front skirt, the gate)
    tile2 = mat_add("quansu_roof_tile_old", "#844029", 0.75, 0.0)  # weathered (the upper roof, the wings)
    tile3 = mat_add("quansu_ridge_tile", "#6b3323", 0.75, 0.0)
    pave = mat_add("quansu_yard_paving", "#a7a399", 0.85, 0.0)
    step = mat_add("quansu_step_stone", "#8f8c86", 0.85, 0.0)
    door = mat_add("quansu_door", "#5a2c1c", 0.55, 0.0)
    bars = mat_add("quansu_door_bars", "#7a4a2a", 0.55, 0.0)
    board = mat_add("quansu_board", "#6a1f18", 0.5, 0.0, "lacquer")
    letter = mat_add("quansu_letter", "#a82a22", 0.6, 0.0, "gilt")
    bronze = mat_add("quansu_bronze", "#3e3a33", 0.5, 0.7)
    planter = mat_add("quansu_planter_stone", "#9b968b", 0.85, 0.0)
    a = radians(18.5)
    A.front = radians(288.5)
    R = M(0, 0, 0, 0, -a, 0)  # local x = w (away from the street, ESE), local -z = u (along the street, NNE)

    def P(u, w, y=0.0, **kw):
        return R @ M(w, y, -u, **kw)

    def blk(u0, u1, w0, w1, y0, y1, col, **kw):
        A.add(box(w1 - w0, y1 - y0, u1 - u0), col, P((u0 + u1) / 2, (w0 + w1) / 2, (y0 + y1) / 2), **kw)

    def quad(pts, col):  # one face (local points, in order round its front): a plate on a wall costs 4 vertices
        from mathutils import Vector
        USED.setdefault(A.name, set()).add(col)
        h = MAT[col][0]
        o = len(A.V)
        A.V.extend(tuple(R @ Vector(p)) for p in pts)
        A.F.append(tuple(range(o, o + len(pts)))); A.fc.append(tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)) + tuple(MAT[col][1:3]))
        A.ft.append(0); A.ff.append(True)
        A.fuv.append(None); A.fmat.append(None)

    def pw(u0, u1, w, y0, y1, col, s=-1):  # a plate on a face at w, looking +w (s=1) or -w
        q = [(w, y0, -u0), (w, y0, -u1), (w, y1, -u1), (w, y1, -u0)]
        quad(q if s > 0 else q[::-1], col)

    def pu(w0, w1, u, y0, y1, col, s=1):  # a plate on a face at u, looking +u (s=1) or -u
        q = [(w0, y0, -u), (w1, y0, -u), (w1, y1, -u), (w0, y1, -u)]
        quad(q[::-1] if s > 0 else q, col)

    def disc(u, w, y, r, col, s=-1, n=16):  # a round plate looking ±w
        pts = [(w, y + r * cos(2 * pi * k / n), -(u + r * sin(2 * pi * k / n))) for k in range(n)]
        quad(pts if s < 0 else pts[::-1], col)

    def vroof(uc, wc, hu, hw, tu, tw, y0, h, lift, col=tile1, n=6, th=0.3):
        """A Vietnamese hipped roof (or a skirt when tu, tw > 0) over the rectangle (half sizes hu along u, hw along w),
        its corners swept up by `lift` (the đao), rising h to the top rectangle (tu, tw; 0 makes a ridge)."""
        base = []
        for (x0, z0, x1, z1) in ((-hw, -hu, hw, -hu), (hw, -hu, hw, hu), (hw, hu, -hw, hu), (-hw, hu, -hw, -hu)):
            for k in range(n):
                t = k / n
                base.append((x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, abs(2 * t - 1) ** 3 if k else 1.0))
        V, F, top = [], [], {}

        def tv(x, z, dy):
            key = (round(x * tw / hw, 4), round(z * tu / hu, 4), dy)
            if key not in top:
                top[key] = len(V)
                V.append((key[0], y0 + h + dy, key[1]))
            return top[key]
        nb = len(base)
        bt = [len(V) + i for i in range(nb)]
        V.extend((x, y0 + lift * s, z) for x, z, s in base)
        bb = [len(V) + i for i in range(nb)]
        V.extend((x, y0 + lift * s - th, z) for x, z, s in base)
        tt = [tv(x, z, 0.0) for x, z, s in base]
        tb = [tv(x, z, -th) for x, z, s in base]
        for i in range(nb):
            j = (i + 1) % nb
            for b, t, up in ((bt, tt, 1), (bb, tb, -1)):
                f = [b[i], b[j], t[j], t[i]] if t[i] != t[j] else [b[i], b[j], t[i]]
                F.append(f if up > 0 else f[::-1])
            F.append([bt[i], bb[i], bb[j], bt[j]])
            if tw > 0 and tu > 0:
                F.append([tt[i], tt[j], tb[j], tb[i]])
        A.add((V, F), col, P(uc, wc), flat=True)

    def ridge(uc, wc, half, y, wheel=False):  # ridge beam along u, its curled ends, the dharma wheel in the middle
        blk(uc - half, uc + half, wc - 0.2, wc + 0.2, y - 0.1, y + 0.45, tile3)
        for s in (-1, 1):
            A.add(box(0.3, 0.9, 0.5), tile3, P(uc + s * half, wc, y + 0.5) @ M(0, 0, 0, s * -0.45, 0, 0))
        if wheel:  # a gilt wheel on a low lotus base, eight rays round it (both faces)
            A.add(box(0.5, 0.5, 1.1), tile3, P(uc, wc, y + 0.65))
            for s in (-1, 1):
                disc(uc, wc + s * 0.06, y + 1.6, 0.55, "gilt", s, 20)
                for k in range(8):
                    t = 2 * pi * k / 8
                    cu, cy, du, dy = sin(t), cos(t), cos(t) * 0.07, -sin(t) * 0.07
                    quad([(wc + s * 0.07, y + 1.6 + cy * r + sg * dy, -(uc + cu * r + sg * du))
                          for r, sg in ((0.6, -1), (1.0, -1), (1.0, 1), (0.6, 1))][::(1 if s < 0 else -1)], "gilt")
        else:
            A.add(cyl(0.4, 0.4, 0.12, 20), "gilt", P(uc, wc, y + 0.95, rz=pi / 2))

    def arch(u, w, y, wd, ht, face=-1, doors=True):  # recessed round-headed opening on a face looking ±w: white archivolt,
        Fw = P(u, w) @ M(0, 0, 0, 0, face * pi / 2, 0)  # dark wooden doors with turned bars recessed inside
        opening(A, Fw, 0, y, wd, ht, "dark_opening", trim, seg=16, d=0.16, fw=0.28, sill=False)
        if doors:
            A.add(box(wd - 0.15, ht - wd / 2, 0.05), door, Fw @ M(0, y + (ht - wd / 2) / 2, 0.03))
            for k in range(7):
                uu = -wd / 2 + 0.35 + k * (wd - 0.7) / 6
                A.add(box(0.06, (ht - wd / 2) * 0.5 - 0.15, 0.06), bars,
                      Fw @ M(uu, y + (ht - wd / 2) * 0.70, 0.05))

    # --- the main hall on its platform --------------------------------------------------------------------------------
    hu0, hu1, hw0, hw1 = -11.0, 13.6, -19.5, 6.7
    uc, wc = (hu0 + hu1) / 2, (hw0 + hw1) / 2
    blk(hu0, hu1, hw0, hw1, 0, 1.8, step, bev=0.05)
    pw(hu0, hu1, hw0 - 0.01, 0, 0.35, plinth)  # its darker, damp foot
    for k in range(11):  # 11 steps the width of the front
        blk(hu0 + 0.6, hu1 - 0.6, hw0 - 3.3 + k * 0.3, hw0, 0, (k + 1) * 0.164, step)
    bu, bw = 9.4, 10.3  # the walled body (half sizes) inside the gallery
    blk(uc - bu, uc + bu, wc - bw, wc + bw, 1.8, 6.6, yel)
    for k in range(5):  # the five recessed doors of the front, a gilt board over the middle one
        u = uc + (k - 2) * 3.4
        recessed_rect(A, P(u, wc - bw) @ M(0, 0, 0, 0, -pi / 2, 0), 0, 1.8, 1.7, 3.2, door, trim, d=0.14, fw=0.15, sill=False)
    pw(uc - 1.6, uc + 1.6, wc - bw - 0.05, 5.3, 6.1, "gilt")
    for s in (-1, 1):  # side recessed windows
        for k in range(4):
            w = wc - 6.0 + k * 4.0
            recessed_rect(A, P(uc + s * bu, w) @ M(0, 0, 0, 0, 0 if s > 0 else pi, 0), 0, 3.0, 1.6, 1.8,
                          "dark_opening", trim, d=0.12, fw=0.12, sill=True)
    cu, cw = 12.3 - 0.9, 13.1 - 0.9  # the gallery's square yellow pillars, white capitals on the front row
    spots = {(round(uc - cu + k * 2 * cu / 8, 2), round(wc + s * cw, 2)) for k in range(9) for s in (-1, 1)}
    spots |= {(round(uc + s * cu, 2), round(wc - cw + k * 2 * cw / 8, 2)) for k in range(9) for s in (-1, 1)}
    for pu_, pw_ in sorted(spots):
        blk(pu_ - 0.3, pu_ + 0.3, pw_ - 0.3, pw_ + 0.3, 1.8, 6.4, yel)
    for k in range(9):
        u = uc - cu + k * 2 * cu / 8
        blk(u - 0.38, u + 0.38, wc - cw - 0.38, wc - cw + 0.38, 6.0, 6.25, trim)
        blk(u - 0.36, u + 0.36, wc - cw - 0.36, wc - cw + 0.36, 1.8, 2.15, plinth)
    blk(uc - cu - 0.35, uc + cu + 0.35, wc - cw - 0.35, wc + cw + 0.35, 6.4, 7.0, yel)  # the frieze
    pw(uc - cu - 0.35, uc + cu + 0.35, wc - cw - 0.36, 6.4, 6.55, stain)  # a damp line under it
    vroof(uc, wc, 13.4, 14.2, bu - 2.2, bw - 2.2, 6.9, 2.0, 0.9, tile1)  # lower tier (the gallery's skirt roof)
    blk(uc - (bu - 2.2), uc + (bu - 2.2), wc - (bw - 2.2), wc + (bw - 2.2), 8.6, 10.4, yel)  # clerestory
    pw(uc - (bu - 2.2), uc + (bu - 2.2), wc - (bw - 2.2) - 0.01, 8.6, 8.9, stain)
    for k in range(4):  # its small recessed grilled windows
        u = uc - 5.1 + k * 3.4
        recessed_rect(A, P(u, wc - (bw - 2.2)) @ M(0, 0, 0, 0, -pi / 2, 0), 0, 9.1, 1.4, 0.8,
                      "dark_opening", trim, d=0.10, fw=0.08, sill=False, mullion=True)
        recessed_rect(A, P(u, wc + (bw - 2.2)) @ M(0, 0, 0, 0, pi / 2, 0), 0, 9.1, 1.4, 0.8,
                      "dark_opening", trim, d=0.10, fw=0.08, sill=False, mullion=True)
    vroof(uc, wc, bu - 0.4, bw - 0.4, 3.5, 0.0, 10.3, 4.1, 0.9, tile2)  # upper tier, ridge along u at 14.4 m
    ridge(uc, wc, 3.5, 14.4, wheel=True)

    # --- the paved yard: three bronze incense urns before the steps, bonsai in stone planters --------------------------
    quad([(-31.5, 0.04, 13.0), (-31.5, 0.04, -13.6), (hw0 - 3.3, 0.04, -13.6), (hw0 - 3.3, 0.04, 13.0)][::-1], pave)
    uprof = [(0.36, 0), (0.36, 0.22), (0.16, 0.3), (0.16, 0.42), (0.5, 0.6), (0.58, 0.85), (0.46, 1.02), (0.3, 1.06),
             (0.34, 1.2), (0.14, 1.5), (0.0, 1.72)]
    for k in (-1, 0, 1):
        u, w = uc + k * 3.4, hw0 - 5.4
        A.add(box(0.9, 0.3, 0.9), step, P(u, w, 0.15))
        A.add(lathe(uprof, 16, pi / 16), bronze, P(u, w, 0.3))
        for s in (-1, 1):  # the handles
            A.add(box(0.1, 0.45, 0.16), bronze, P(u + s * 0.62, w, 1.2) @ M(0, 0, 0, s * 0.3, 0, 0))
    for s in (-1, 1):
        u, w = uc + s * 8.5, hw0 - 5.0
        blk(u - 0.9, u + 0.9, w - 0.9, w + 0.9, 0, 0.8, planter)
        A.add(sphere(1.0, 16, 10), "leaf_dark", P(u, w, 1.9, sx=1.1, sy=0.55, sz=1.1))
        A.add(sphere(0.7, 16, 10), "leaf", P(u + 0.3, w, 2.7, sx=1.0, sy=0.5, sz=1.0))
        A.add(cyl(0.1, 0.16, 1.2, 16), "bark", P(u, w, 1.3))

    # --- the tam quan: the middle entrance carries the bell storey (its round window), the side ones lower ---------------
    gu, gw0, gw1 = uc, -35.0, -31.0  # gate centre along u, its front (street) and back faces
    gwc = (gw0 + gw1) / 2
    for s in (-1, 1):  # the side entrances
        su = gu + s * 7.2
        blk(su - 3.0, su + 3.0, gw0, gw1, 0, 5.6, yel)
        blk(su - 3.05, su + 3.05, gw0 - 0.05, gw1 + 0.05, 0, 0.6, plinth)
        blk(su - 3.2, su + 3.2, gw0 - 0.15, gw1 + 0.15, 5.4, 5.65, trim)
        pw(su - 3.0, su + 3.0, gw0 - 0.01, 4.9, 5.4, stain)
        for f, wf in ((-1, gw0), (1, gw1)):
            arch(su, wf, 0.6, 2.2, 3.4, f)
            pw(su - s * 2.3 - 0.35, su - s * 2.3 + 0.35, wf + f * 0.02, 1.0, 4.6, trim, f)  # couplet panel
            for k in range(6):
                pw(su - s * 2.3 - 0.12, su - s * 2.3 + 0.12, wf + f * 0.04, 1.3 + k * 0.55, 1.6 + k * 0.55, letter, f)
        vroof(su, gwc, 3.7, 3.0, 1.6, 0.0, 5.65, 1.6, 0.45, tile1)
        ridge(su, gwc, 1.6, 7.25)
        for f in (-1, 1):  # wooden brackets under the eave
            for k in (-1, 1):
                A.add(box(0.2, 0.5, 0.7), "wood_dark", P(su + k * 2.6, gwc + f * 2.25, 5.3) @ M(0, 0, 0, 0, 0, f * 0.5))
    bw0, bw1 = gw0 - 0.3, gw1 + 0.3  # the middle entrance and bell storey, proud of the side ones
    blk(gu - 4.0, gu + 4.0, bw0, bw1, 0, 9.4, yel)
    blk(gu - 4.05, gu + 4.05, bw0 - 0.05, bw1 + 0.05, 0, 0.6, plinth)
    blk(gu - 4.2, gu + 4.2, bw0 - 0.15, bw1 + 0.15, 9.2, 9.45, trim)
    for f, wf in ((-1, bw0), (1, bw1)):
        pw(gu - 4.0, gu + 4.0, wf + f * 0.01, 8.7, 9.2, stain, f)
        arch(gu, wf, 0.6, 3.4, 4.6, f)
        for s in (-1, 1):  # the couplet panels either side of the arch, red characters on white
            pw(gu + s * 3.1 - 0.4, gu + s * 3.1 + 0.4, wf + f * 0.02, 0.9, 4.9, trim, f)
            for k in range(7):
                pw(gu + s * 3.1 - 0.15, gu + s * 3.1 + 0.15, wf + f * 0.04, 1.15 + k * 0.52, 1.45 + k * 0.52, letter, f)
            pw(gu + s * 1.9 - 0.3, gu + s * 1.9 + 0.3, wf + f * 0.02, 6.4, 8.4, trim, f)  # the upper pair
        pw(gu - 2.9, gu + 2.9, wf + f * 0.03, 5.4, 6.2, board, f)  # the name board over the arch
        for k in range(8):
            pw(gu - 2.5 + k * 0.7 - 0.2, gu - 2.5 + k * 0.7 + 0.2, wf + f * 0.05, 5.6, 6.0, "gilt", f)
        oculus(A, P(gu, wf) @ M(0, 0, 0, 0, f * pi / 2, 0), 0, 7.4, 1.0, "dark_opening", "lacquer_red", seg=24, d=0.16, fw=0.25)
        pw(gu - 1.6, gu + 1.6, wf + f * 0.02, 8.75, 9.15, trim, f)  # the white panel 'Chùa Quán Sứ'
        for k in range(3):
            pw(gu - 1.0 + k * 1.0 - 0.25, gu - 1.0 + k * 1.0 + 0.25, wf + f * 0.04, 8.82, 9.08, letter, f)
    A.add(lathe([(0.35, 0), (0.5, 0.8), (0.55, 1.1), (0, 1.15)], 16), bronze, P(gu, gwc, 6.8))  # the bell behind it
    vroof(gu, gwc, 4.8, 3.4, 2.4, 1.6, 9.45, 1.0, 0.5, tile1)  # tier: a skirt round the top storey
    blk(gu - 2.4, gu + 2.4, gwc - 1.6, gwc + 1.6, 10.2, 11.0, yel)
    vroof(gu, gwc, 3.3, 2.4, 1.2, 0.0, 11.0, 1.4, 0.45, tile2)  # the top roof, ridge at 12.4 m
    ridge(gu, gwc, 1.2, 12.4)
    for f in (-1, 1):
        for k in (-1, 1):
            A.add(box(0.2, 0.6, 0.8), "wood_dark", P(gu + k * 3.4, gwc + f * 2.4, 9.0) @ M(0, 0, 0, 0, 0, f * 0.5))

    # --- the wings round the yard and the range behind (two storeys, tiled hipped roofs) -----------------------------
    def wing(u0, u1, w0, w1, wins=()):
        blk(u0, u1, w0, w1, 0, 7.0, yel)
        blk(u0 - 0.04, u1 + 0.04, w0 - 0.04, w1 + 0.04, 0, 0.5, plinth)
        blk(u0 - 0.1, u1 + 0.1, w0 - 0.1, w1 + 0.1, 3.4, 3.6, trim)
        hu, hw = (u1 - u0) / 2, (w1 - w0) / 2
        long_u = hu >= hw
        vroof((u0 + u1) / 2, (w0 + w1) / 2, hu + 0.6, hw + 0.6, hu - hw if long_u else 0.0,
              0.0 if long_u else hw - hu, 7.0, 2.6, 0.35, tile2)
        for face, fixed, lo, hi, s in wins:  # windows (with a stain line under the eave) on the faces on view
            if face == "u":
                pu(lo, hi, fixed + s * 0.01, 6.4, 6.9, stain, s)
            else:
                pw(lo, hi, fixed + s * 0.01, 6.4, 6.9, stain, s)
            n = int((hi - lo) / 3.0)
            for k in range(n):
                t = lo + (k + 0.5) * (hi - lo) / n
                for y in (1.4, 4.6):
                    if face == "u":
                        recessed_rect(A, P(fixed, t) @ M(0, 0, 0, 0, 0 if s > 0 else pi, 0), 0, y, 1.2, 1.6,
                                      "dark_opening", trim, d=0.12, fw=0.10, sill=True)
                    else:
                        recessed_rect(A, P(t, fixed) @ M(0, 0, 0, 0, s * pi / 2, 0), 0, y, 1.2, 1.6,
                                      "dark_opening", trim, d=0.12, fw=0.10, sill=True)

    wing(-25.6, -13.3, -32.4, -6.0, [("u", -13.3, -31.0, -8.0, 1), ("w", -32.4, -24.5, -14.5, -1)])
    wing(13.8, 27.3, -33.5, 5.9, [("u", 13.8, -32.0, 4.0, -1), ("w", -33.5, 15.0, 26.0, -1)])
    wing(-26.2, -14.1, -4.3, 8.2)
    wing(-28.0, 25.5, 8.2, 32.5, [("w", 8.2, -12.0, 13.0, -1)])
