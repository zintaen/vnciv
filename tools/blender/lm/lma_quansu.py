# Chùa Quán Sứ (73 Quán Sứ, rebuilt 1942 to the design of Nguyễn Ngọc Ngoạn and Nguyễn Xuân Tùng; the seat of the
# Vietnam Buddhist Sangha) (executed by vnkit_lm.py).
#
# Measured: the OpenStreetMap site (way 704134588) and its four buildings (ways 704134589-92), read in the frame of Phố
# Quán Sứ (way 617308704, bearing 18.5°; the pagoda faces the street, bearing 288.5°): the main hall 24.6 × 26.2 m
# (u -11..13.6 along the street, w -19.5..6.7 from it), the two front wings either side of the yard (u -25.6..-13.3 and
# 13.8..27.3) and the long range behind. vi.wikipedia "Chùa Quán Sứ" (read 2026-11-30): the three-entrance gate (tam
# quan) has three tiers of roof with the bell tower in the middle; past it a wide brick-paved yard, 11 steps up to the
# high, square main hall with a gallery around it.
# Drawn, not measured (OSM has no heights): the platform (1.8 m: 11 steps of 0.16 m), the hall's walls (to 6.6 m), its
# two-tier roof (lower skirt to 8.8 m, clerestory to 10.4 m, ridge 14.6 m), the gate's size (20 m wide, its three
# tiers at 6.6 / 9.8 / 12.6 m), the wings' two storeys (7 m), the colours (yellow plaster, white archivolts, red
# lacquered columns, brown tiles: Commons Category:Quán Sứ Temple, e.g. "The Prime Minister, Shri Narendra Modi visiting
# the Quan Su Pagoda, in Hanoi, Vietnam on September 03, 2016 (1).jpg" for the gate). The ridge carries only a plain
# moon disc and end curls (no dragons drawn).
@landmark("lma_quansu", "hn", "Q7273080", note="Quán Sứ pagoda: three-tier tam quan gate on the street, brick yard, "
          "square main hall on a platform with a red-columned gallery and two-tier curved roof", ao_r=3.0, night="flood")
def lma_quansu(A, L):
    yel = mat_add("quansu_yellow", "#e2b443", 0.85, 0.0)
    white = mat_add("quansu_white", "#f1ece0", 0.8, 0.0)
    tile = mat_add("quansu_tile", "#7a3a26", 0.75, 0.0)
    yard = mat_add("quansu_brick", "#a8644a", 0.9, 0.0)
    door = mat_add("quansu_door", "#6e2a1e", 0.55, 0.0)
    a = radians(18.5)
    A.front = radians(288.5)
    R = M(0, 0, 0, 0, -a, 0)  # local x = w (away from the street, ESE), local -z = u (along the street, NNE)

    def P(u, w, y=0.0, **kw):
        return R @ M(w, y, -u, **kw)

    def blk(u0, u1, w0, w1, y0, y1, col, **kw):
        A.add(box(w1 - w0, y1 - y0, u1 - u0), col, P((u0 + u1) / 2, (w0 + w1) / 2, (y0 + y1) / 2), **kw)

    def vroof(uc, wc, hu, hw, tu, tw, y0, h, lift, col=tile, n=6, th=0.3):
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

    def ridge(uc, wc, half, y, along_u=True):  # ridge beam, end curls, and a plain moon disc in the middle
        if along_u:
            blk(uc - half, uc + half, wc - 0.2, wc + 0.2, y - 0.1, y + 0.45, tile)
            for s in (-1, 1):
                A.add(box(0.3, 0.9, 0.5), tile, P(uc + s * half, wc, y + 0.5) @ M(0, 0, 0, s * -0.45, 0, 0))
        else:
            blk(uc - 0.2, uc + 0.2, wc - half, wc + half, y - 0.1, y + 0.45, tile)
            for s in (-1, 1):
                A.add(box(0.5, 0.9, 0.3), tile, P(uc, wc + s * half, y + 0.5) @ M(0, 0, 0, 0, 0, s * 0.45))
        A.add(cyl(0.55, 0.55, 0.12, 16), "gilt", P(uc, wc, y + 1.05, rz=pi / 2) if along_u else P(uc, wc, y + 1.05, rx=pi / 2))

    def arch(u, w, y, wd, ht, face=-1):  # a dark round-headed opening on a face looking -w, a white archivolt round it
        for d, rr, col in ((0.03, 0.3, white), (0.06, 0.0, "dark_opening")):
            ww, hh = wd + 2 * rr, ht + rr
            A.add(box(0.05, hh - ww / 2, ww), col, P(u, w + face * d, y + (hh - ww / 2) / 2))
            A.add(cyl(ww / 2, ww / 2, 0.05, 18), col, P(u, w + face * d, y + hh - ww / 2, rz=pi / 2))

    # --- the main hall on its platform --------------------------------------------------------------------------------
    hu0, hu1, hw0, hw1 = -11.0, 13.6, -19.5, 6.7
    uc, wc = (hu0 + hu1) / 2, (hw0 + hw1) / 2
    blk(hu0, hu1, hw0, hw1, 0, 1.8, "stone_grey")
    blk(hu0 - 0.1, hu1 + 0.1, hw0 - 0.1, hw1 + 0.1, 1.65, 1.85, "stone_light")
    for k in range(11):  # the 11 steps up to it
        blk(uc - 4.0, uc + 4.0, hw0 - 2.6 + k * 0.24, hw0, 0, (k + 1) * 0.164, "stone_light")
    for s in (-1, 1):
        blk(uc + s * 4.3 - 0.3, uc + s * 4.3 + 0.3, hw0 - 2.7, hw0, 0, 2.6, "stone_light")
    bu, bw = 9.4, 10.3  # the walled body (half sizes) inside the gallery
    blk(uc - bu, uc + bu, wc - bw, wc + bw, 1.8, 6.6, yel)
    for k in range(5):  # the five doors of the front
        u = uc + (k - 2) * 3.4
        blk(u - 0.9, u + 0.9, wc - bw - 0.05, wc - bw, 1.8, 5.0, door)
        blk(u - 1.0, u + 1.0, wc - bw - 0.08, wc - bw, 5.0, 5.25, white)
    for s in (-1, 1):  # windows on the sides
        for k in range(4):
            w = wc - 6.0 + k * 4.0
            blk(uc + s * bu - 0.05, uc + s * bu + 0.05, w - 0.8, w + 0.8, 3.0, 4.8, "dark_opening")
    cu, cw = 12.3 - 0.9, 13.1 - 0.9  # the gallery's columns
    for k in range(9):
        for s in (-1, 1):
            A.add(cyl(0.22, 0.24, 4.8, 10), "lacquer_red", P(uc - cu + k * 2 * cu / 8, wc + s * cw, 4.2))
            A.add(cyl(0.22, 0.24, 4.8, 10), "lacquer_red", P(uc + s * cu, wc - cw + k * 2 * cw / 8, 4.2))
    blk(uc - cu - 0.3, uc + cu + 0.3, wc - cw - 0.3, wc + cw + 0.3, 6.5, 6.8, "wood_dark")  # the gallery beam
    vroof(uc, wc, 13.4, 14.2, bu - 2.2, bw - 2.2, 6.7, 2.2, 0.9)  # lower tier (the gallery's skirt roof)
    blk(uc - (bu - 2.2), uc + (bu - 2.2), wc - (bw - 2.2), wc + (bw - 2.2), 8.6, 10.4, yel)  # clerestory
    for s in (-1, 1):
        for k in range(3):
            w = wc - 3.0 + k * 3.0
            blk(uc + s * (bu - 2.2) - 0.05, uc + s * (bu - 2.2) + 0.05, w - 0.5, w + 0.5, 9.0, 10.0, "dark_opening")
        for k in range(3):
            u = uc - 3.0 + k * 3.0
            blk(u - 0.5, u + 0.5, wc + s * (bw - 2.2) - 0.05, wc + s * (bw - 2.2) + 0.05, 9.0, 10.0, "dark_opening")
    vroof(uc, wc, bu - 0.4, bw - 0.4, 3.5, 0.0, 10.3, 4.1, 0.9)  # upper tier, ridge along u at 14.4 m
    ridge(uc, wc, 3.5, 14.4)

    # --- the brick yard and the three-entrance gate with its bell tower ---------------------------------------------
    blk(-13.0, 13.6, -31.5, hw0 - 2.6, 0, 0.06, yard)
    gu, gw0, gw1 = uc, -35.0, -31.0  # gate centre along u, its front and back faces
    gwc = (gw0 + gw1) / 2
    for s in (-1, 1):  # the side entrances
        su = gu + s * 7.0
        blk(su - 3.0, su + 3.0, gw0, gw1, 0, 5.0, yel)
        blk(su - 3.1, su + 3.1, gw0 - 0.1, gw1 + 0.1, 0, 0.6, "stone_grey")
        blk(su - 3.2, su + 3.2, gw0 - 0.15, gw1 + 0.15, 4.8, 5.05, white)
        arch(su, gw0, 0, 2.2, 3.4)
        arch(su, gw1, 0, 2.2, 3.4, face=1)
        vroof(su, gwc, 3.6, 2.9, 1.6, 0.0, 5.0, 1.6, 0.45)
        ridge(su, gwc, 1.6, 6.6)
    blk(gu - 4.0, gu + 4.0, gw0 - 0.3, gw1 + 0.3, 0, 6.5, yel)  # the middle entrance
    blk(gu - 4.1, gu + 4.1, gw0 - 0.4, gw1 + 0.4, 0, 0.6, "stone_grey")
    blk(gu - 4.2, gu + 4.2, gw0 - 0.45, gw1 + 0.45, 6.3, 6.55, white)
    for s in (-1, 1):
        blk(gu + s * 3.8 - 0.3, gu + s * 3.8 + 0.3, gw0 - 0.45, gw0 - 0.3, 0.6, 6.3, white)  # pilasters
    blk(gu - 2.2, gu + 2.2, gw0 - 0.36, gw0 - 0.3, 5.1, 6.0, white)  # the name board
    arch(gu, gw0 - 0.3, 0, 3.4, 4.8)
    arch(gu, gw1 + 0.3, 0, 3.4, 4.8, face=1)
    vroof(gu, gwc, 4.7, 3.3, 2.6, 1.7, 6.5, 1.1, 0.5)  # tier 1 (a skirt round the bell storey)
    blk(gu - 2.6, gu + 2.6, gwc - 1.7, gwc + 1.7, 7.4, 9.8, yel)  # the bell storey
    for face in (-1, 1):
        arch(gu, gwc + face * 1.7, 7.7, 1.4, 1.8, face=face)
    A.add(lathe([(0.35, 0), (0.55, 0.9), (0.6, 1.2), (0, 1.25)], 10), "iron_green", P(gu, gwc, 7.8))  # the bell
    vroof(gu, gwc, 3.7, 2.7, 1.5, 1.0, 9.8, 0.9, 0.45)  # tier 2
    blk(gu - 1.5, gu + 1.5, gwc - 1.0, gwc + 1.0, 10.6, 11.3, yel)
    vroof(gu, gwc, 2.6, 1.9, 1.0, 0.0, 11.3, 1.3, 0.4)  # tier 3, ridge at 12.6 m
    ridge(gu, gwc, 1.0, 12.6)

    # --- the wings round the yard and the range behind (two storeys, tiled hipped roofs) -----------------------------
    def wing(u0, u1, w0, w1, wins=()):
        blk(u0, u1, w0, w1, 0, 7.0, yel)
        blk(u0 - 0.1, u1 + 0.1, w0 - 0.1, w1 + 0.1, 3.4, 3.6, white)
        hu, hw = (u1 - u0) / 2, (w1 - w0) / 2
        long_u = hu >= hw
        vroof((u0 + u1) / 2, (w0 + w1) / 2, hu + 0.6, hw + 0.6, hu - hw if long_u else 0.0,
              0.0 if long_u else hw - hu, 7.0, 2.6, 0.35)
        for face, fixed, lo, hi in wins:  # rows of windows on the faces that look on the yard or the street
            n = int((hi - lo) / 3.0)
            for k in range(n):
                t = lo + (k + 0.5) * (hi - lo) / n
                for y in (1.4, 4.6):
                    if face == "u":
                        blk(fixed - 0.05, fixed + 0.05, t - 0.6, t + 0.6, y, y + 1.6, "dark_opening")
                    else:
                        blk(t - 0.6, t + 0.6, fixed - 0.05, fixed + 0.05, y, y + 1.6, "dark_opening")

    wing(-25.6, -13.3, -32.4, -6.0, [("u", -13.3, -31.0, -8.0), ("w", -32.4, -24.5, -14.5)])
    wing(13.8, 27.3, -33.5, 5.9, [("u", 13.8, -32.0, 4.0), ("w", -33.5, 15.0, 26.0)])
    wing(-26.2, -14.1, -4.3, 8.2)
    wing(-28.0, 25.5, 8.2, 32.5, [("w", 8.2, -12.0, 13.0)])
