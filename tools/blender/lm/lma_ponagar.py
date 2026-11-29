# Tháp Bà Ponagar (Po Nagar, Nha Trang; 8th–13th c.) — executed by vnkit_lm.py (see its docstring for the frame).
#
# Facts: en.wikipedia "Po Nagar" (read 2026-11-30): the main tower about 25 m (vi sources: 23 m; we take 23 m), the
# complex on Cù Lao hill in levels, the towers in a row on the top terrace with their doors to the EAST, the hall of
# pillars (mandapa) on the lower terrace east of them. OpenStreetMap (sites.json "ponagar", extract 2026-11-27):
# Kalan A way/196896047 (14.4 × 12.3 m with its east vestibule), Kalan B way/196896048 (7 × 6 m), Kalan C
# way/196896049 (6.3 × 3.7 m), Kalan F way/196896050 (4 × 3.5 m), a ruin row way/1356115516 (12.5 × 3.8 m), the
# Mandapa way/196896051 (22.5 × 12 m). Commons (visual reference only):
# https://commons.wikimedia.org/wiki/File:Champa_Po_Nagar_Nha_Trang.jpg
# Measured: footprints and places (OSM), main tower height, east doors. Estimated: the tier heights (body 9 m + four
# roof tiers + finial = 23 m), the other towers' heights (B 12 m, C 9 m saddle roof, F 6 m), the terrace (4 m above the
# mandapa), the mandapa's 10 great octagonal pillars (2 rows of 5, 1 m, 4.2 m) and 12 small ones (0.5 m, 2.4 m),
# pilasters, false doors and corner miniatures (from the Cham kalan type, not counted from photos).


def cham_kalan(A, T, w, hb, tiers, brick, top, cap_h, vest=1.0, door="dark_opening", saddle=False, ruin=None):
    """A Cham kalan (brick tower) in local frame: door facing local +x, base at y 0. T: placement matrix. w: body
    width; hb: body height; tiers: [(scale, height)] of the receding roof storeys; brick/top: lower and weathered
    upper brick materials; vest: east vestibule depth factor (0 none); saddle: a boat-shaped roof instead of tiers;
    ruin: the body broken off at this height (no roof). Also used by lma_myson.py."""
    A.add(box(w + 1.4, 0.9, w + 1.4), top, T @ M(0, 0.45, 0), bev=0.06)  # plinth (damp, darker)
    A.add(box(w + 0.8, 0.45, w + 0.8), brick, T @ M(0, 1.12, 0), bev=0.05)
    A.add(box(w + 1.5, 0.08, w + 1.5), "cham_moss", T @ M(0, 0.04, 0))  # moss at the foot
    y0 = 1.35
    h = ruin if ruin else hb
    A.add(box(w, h, w), brick, T @ M(0, y0 + h / 2, 0))
    A.add(box(w + 0.06, min(h, 1.2), w + 0.06), top, T @ M(0, y0 + min(h, 1.2) / 2, 0))  # rain-splash stain at the base
    for yy in (0.25, 0.55, 0.8):  # moulded bands (brick courses projecting) around the body
        if yy * hb < h:
            A.add(box(w + 0.16, 0.18, w + 0.16), brick, T @ M(0, y0 + yy * hb, 0), bev=0.04)
    for k in range(4):  # pilasters: corners and two inner ones a face
        R = T @ M(0, 0, 0, 0, k * pi / 2, 0)
        for u in (-w / 2 + 0.35, -w / 6, w / 6, w / 2 - 0.35):
            A.add(box(0.55 if abs(u) > w / 3 else 0.45, h, 0.22), brick, R @ M(u, y0 + h / 2, w / 2 + 0.08))
    for k, (dx, dz) in enumerate(((0, 1), (0, -1), (-1, 0))):  # false doors: south, north, west faces
        ry = atan2(dx, dz)
        R = T @ M(0, 0, 0, 0, ry, 0)
        dh = min(h, hb * 0.62)
        A.add(box(w * 0.34, dh, 0.5), brick, R @ M(0, y0 + dh / 2, w / 2 + 0.2), bev=0.05)
        A.add(box(w * 0.26, dh * 0.86, 0.12), top, R @ M(0, y0 + dh * 0.45, w / 2 + 0.42))  # stepped frame
        A.add(box(w * 0.18, dh * 0.8, 0.12), door, R @ M(0, y0 + dh * 0.42, w / 2 + 0.46))
        for s2 in (-1, 1):  # the colonnettes either side of the false door
            A.add(cyl(0.13, 0.13, dh * 0.82, 8), "cham_sandstone", R @ M(s2 * w * 0.12, y0 + dh * 0.41, w / 2 + 0.52))
        if not ruin or ruin > hb * 0.8:
            A.add(cone(w * 0.24, hb * 0.3, 4, pi / 4), top, R @ M(0, y0 + dh + hb * 0.13, w / 2 + 0.22, 0, 0, 0, 1, 1, 0.22))
    if vest:  # the vestibule east with the real door
        vd, vw, vh = w * 0.42 * vest, w * 0.5, min(h, hb * 0.82)
        A.add(box(vd, vh, vw), brick, T @ M(w / 2 + vd / 2, y0 + vh / 2, 0))
        for s in (-1, 1):
            A.add(box(vd + 0.1, vh, 0.3), brick, T @ M(w / 2 + vd / 2, y0 + vh / 2, s * (vw / 2 + 0.05)))
        A.add(box(0.12, vh * 0.66, vw * 0.42), door, T @ M(w / 2 + vd + 0.02, y0 + vh * 0.33, 0))
        for s2 in (-1, 1):  # the real door's sandstone colonnettes and lintel
            A.add(cyl(0.16, 0.16, vh * 0.66, 8), "cham_sandstone", T @ M(w / 2 + vd + 0.12, y0 + vh * 0.33, s2 * vw * 0.25))
        A.add(box(0.3, 0.3, vw * 0.62), "cham_sandstone", T @ M(w / 2 + vd + 0.1, y0 + vh * 0.68, 0), bev=0.04)
        if not ruin:
            for i, f in enumerate((1.0, 0.75, 0.5)):
                A.add(box(vd * f, 0.9, vw * f), top if i else brick, T @ M(w / 2 + vd / 2, y0 + vh + 0.45 + i * 0.9, 0))
            A.add(cone(vw * 0.32, vh * 0.42, 4, pi / 4), top, T @ M(w / 2 + vd + 0.15, y0 + vh + vh * 0.14, 0, 0, 0, 0, 1, 1, 0.3))
    if ruin:  # a broken top: a few courses at uneven heights, moss on them
        rnd = __import__("random").Random(int(w * 100 + hb))
        for i in range(6):
            u, v = (rnd.random() - 0.5) * w * 0.8, (rnd.random() - 0.5) * w * 0.8
            bh = rnd.random() * 1.4 + 0.3
            A.add(box(w * 0.35, bh, w * 0.3), top, T @ M(u, y0 + h + bh / 2 - 0.2, v, 0, rnd.random() * 0.3, 0))
        A.add(box(w * 0.9, 0.12, w * 0.9), "cham_moss", T @ M(0, y0 + h + 0.02, 0))
        for k in range(4):  # tufts of grass and ferns growing out of the broken top
            A.add(cone(0.6, 0.9, 5), "cham_fern", T @ M((k % 2 - 0.5) * w * 0.5, y0 + h + 0.35, (k // 2 - 0.5) * w * 0.5, 0, k, 0, 1, 1, 0.8))
        return
    y = y0 + hb
    A.add(box(w + 0.5, 0.45, w + 0.5), top, T @ M(0, y + 0.22, 0), bev=0.06)  # cornice
    y += 0.45
    if saddle:  # a boat-shaped (saddle) roof along local z, ends rising
        L, wd, rh = w * 1.15, w * 0.62, tiers[0][1]
        secs = []
        for i in range(9):
            t = i / 8
            z = -L / 2 + L * t
            lift = 0.35 * rh * (2 * t - 1) ** 2
            secs.append([(-wd / 2, y, z), (wd / 2, y, z), (wd * 0.32, y + rh * 0.75 + lift, z), (0, y + rh + lift, z),
                         (-wd * 0.32, y + rh * 0.75 + lift, z)])
        A.add(box(wd, 0.5, L * 0.85), brick, T @ M(0, y - 0.2, 0))
        A.add(loft(secs), top, T)
        return
    s = w
    for i, (f, th) in enumerate(tiers):  # receding storeys, each a small copy of the body
        s = w * f
        col = brick if i < 1 else top
        A.add(box(s, th, s), col, T @ M(0, y + th / 2, 0))
        A.add(box(s + 0.35, 0.3, s + 0.35), top, T @ M(0, y + th - 0.15, 0), bev=0.05)
        for k in range(4):
            R = T @ M(0, 0, 0, 0, k * pi / 2, 0)
            A.add(box(s * 0.26, th * 0.62, 0.25), col, R @ M(0, y + th * 0.38, s / 2 + 0.1))  # niche frame
            A.add(box(s * 0.12, th * 0.42, 0.06), "dark_opening", R @ M(0, y + th * 0.34, s / 2 + 0.24))
            cx = s / 2 + 0.1  # corner miniature towers
            A.add(box(s * 0.16, th * 0.55, s * 0.16), col, R @ M(cx, y + th * 0.27, cx))
            A.add(cone(s * 0.12, th * 0.6, 4, pi / 4), top, R @ M(cx, y + th * 0.55 + th * 0.3, cx))
        y += th
    A.add(lathe([(s * 0.36, y), (s * 0.42, y + cap_h * 0.18), (s * 0.3, y + cap_h * 0.55), (s * 0.12, y + cap_h * 0.85),
                 (0.0, y + cap_h)], 8, pi / 8), "cham_sandstone", T)  # the finial (a lotus-bud stone)


for _n, _v in (("cham_moss", ("#4e5a33", 0.95, 0.0, "moss")), ("cham_fern", ("#4a6b2e", 0.9, 0.0, "plain")),
               ("cham_sandstone", ("#8a7458", 0.9, 0.0, "stone")), ("cham_leaf", ("#3f6a2c", 0.9, 0.0, "plain")),
               ("cham_bark", ("#5a4a3a", 0.95, 0.0, "wood")), ("cham_bloom", ("#f1ead6", 0.8, 0.0, "plain"))):
    MAT.setdefault(_n, _v)


def cham_tree(A, x, y, z, h, r, seed, bloom=True):
    """A frangipani-like tree (trunk, a few branches, clumped crowns with pale blossom) at three x, y, z."""
    rnd = __import__("random").Random(seed)
    A.add(cyl(0.18, 0.26, h * 0.55, 6), "cham_bark", M(x, y + h * 0.27, z))
    for k in range(4):
        a = k * pi / 2 + rnd.random()
        bx, bz = x + cos(a) * r * 0.55, z + sin(a) * r * 0.55
        A.add(sweep([(x, y + h * 0.5, z), (bx, y + h * 0.75, bz)], [0.14, 0.08], 5), "cham_bark")
        A.add(sphere(r * (0.45 + 0.15 * rnd.random()), 8, 5), "cham_leaf", M(bx, y + h * 0.85, bz, 0, a, 0, 1, 0.6, 1))
        if bloom:
            A.add(sphere(r * 0.12, 5, 3), "cham_bloom", M(bx, y + h * 0.85 + r * 0.25, bz))


def _pn_T(x, y, z, bearing):
    """Placement: local +x (the door) faces compass bearing `bearing` (radians); three coordinates."""
    return M(x, y, z, 0, pi / 2 - bearing, 0)


@landmark("lma_ponagar", "vn", "Q600269", note="Po Nagar towers: 23 m main kalan with four receding tiers, the "
          "smaller towers, the pillar hall below", ao_r=4.0, night="flood", pack="lma-vn-nhatrang")
def lma_ponagar(A, L):
    brick = mat_add("pn_brick", "#93503a", 0.92, 0.0, "brick")  # dull red-brown fired brick (photos: not orange)
    top = mat_add("pn_brick_weathered", "#5a3d31", 0.95, 0.0, "brick")  # the darker, lichen-stained courses
    stone = mat_add("pn_terrace", "#575249", 0.95, 0.0, "stone")  # the granite terraces of Cù Lao hill
    c = anchor(A, "ponagar", "way/196896047")  # Kalan A
    A.front = pi / 2  # the doors face east
    E = pi / 2
    tH = 4.0  # the top terrace above the pillar hall
    # the top terrace: a retaining platform around the four towers (OSM: towers x -3…22, y -25…18 site m)
    poly = rel([(-24, 22), (26, 22), (26, -29), (-24, -29)], c)
    A.add(prism(to3(poly), tH, 0.0), stone)
    A.add(box(10, 0.4, 4.0), stone, M(26 - c[0] + 4.0, tH - 0.2, -(2 - c[1])))  # landing
    for (px0, py0), (px1, py1) in zip(poly, poly[1:] + poly[:1]):  # a low brick parapet round the top terrace
        ln = hypot(px1 - px0, py1 - py0)
        A.add(box(ln, 0.7, 0.45), top, M((px0 + px1) / 2, tH + 0.35, -(py0 + py1) / 2, 0, atan2(py1 - py0, px1 - px0), 0))
    A.add(prism(to3(rel([(-23, 21), (25, 21), (25, -28), (-23, -28)], c)), 0.06, tH), mat_add("pn_paving", "#857b6c", 0.9, 0.0, "paving"))  # the worn paving
    for k, (tx, ty) in enumerate(((-20, 18), (-20, -24), (22, -25), (22, 17), (34, -16), (36, 14))):  # frangipani
        cham_tree(A, tx - c[0], tH if k < 4 else 0.0, -(ty - c[1]), 5.5, 2.4, k)
    for i in range(10):  # the steep stair down to the hall
        A.add(box(1.0, tH * (10 - i) / 10, 4.0), stone, M(26 - c[0] + 1.0 + i * 0.8 - 0.4, tH * (10 - i) / 20, -(2 - c[1])))
    y = tH

    def at(osm, w, hb, tiers, cap, **kw):
        cx, cy = area_centroid(way("ponagar", osm))
        cham_kalan(A, _pn_T(cx - c[0], y, -(cy - c[1]), E), w, hb, tiers, brick, top, cap, **kw)

    at("way/196896047", 9.0, 8.4, [(0.78, 3.0), (0.6, 2.5), (0.45, 2.0), (0.32, 1.6)], 2.7, vest=1.0)  # Kalan A
    at("way/196896048", 5.2, 5.6, [(0.74, 1.9), (0.52, 1.5), (0.36, 1.1)], 1.2, vest=0.5)  # Kalan B
    at("way/196896049", 3.6, 3.8, [(1.0, 2.4)], 0, vest=0.0, saddle=True)  # Kalan C: the boat-shaped roof
    at("way/196896050", 2.8, 2.4, [(0.7, 1.0), (0.45, 0.8)], 0.7, vest=0.0)  # Kalan F
    cx, cy = area_centroid(way("ponagar", "way/1356115516"))  # a ruined row: low brick walls
    A.add(box(12.0, 1.6, 3.2), top, M(cx - c[0], y + 0.8, -(cy - c[1])))
    A.add(box(11.4, 0.1, 2.6), "moss", M(cx - c[0], y + 1.62, -(cy - c[1])))
    # the mandapa: a platform, 10 great octagonal brick pillars in two rows and 12 small ones beside them
    mx, my = area_centroid(way("ponagar", "way/196896051"))
    mx, mz = mx - c[0], -(my - c[1])
    A.add(box(22.5, 0.8, 12.0), brick, M(mx, 0.4, mz), bev=0.05)
    A.add(box(23.2, 0.25, 12.7), top, M(mx, 0.12, mz))
    A.add(box(22.0, 0.04, 11.5), "pn_paving", M(mx, 0.82, mz))
    for i in range(5):
        for s in (-1, 1):
            x = mx - 9.0 + i * 4.5
            A.add(lathe([(0.62, 0.8), (0.58, 4.6), (0.7, 4.8), (0.7, 5.05)], 8, pi / 8), brick, M(x, 0, mz + s * 2.6),
                  flat=True)
    for i in range(6):
        for s in (-1, 1):
            x = mx - 10.0 + i * 4.0
            A.add(cyl(0.28, 0.3, 2.4, 8, pi / 8), top, M(x, 0.8 + 1.2, mz + s * 5.0), flat=True)
