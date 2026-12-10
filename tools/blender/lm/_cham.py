# Cham towers (kalan) and frangipani trees, shared by Po Nagar (lma_ponagar.py) and Mỹ Sơn (lma_myson.py).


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
        A.add(box(w * 0.34, dh, 0.52), brick, R @ M(0, y0 + dh / 2, w / 2 + 0.20), bev=0.05)
        for s2 in (-1, 1):  # stepped frame jambs + colonnettes projecting proud of the recessed door
            A.add(box(w * 0.06, dh * 0.86, 0.22), top, R @ M(s2 * w * 0.11, y0 + dh * 0.45, w / 2 + 0.48))
            A.add(cyl(0.13, 0.13, dh * 0.82, 16), "cham_sandstone", R @ M(s2 * w * 0.13, y0 + dh * 0.41, w / 2 + 0.56))
        A.add(box(w * 0.28, dh * 0.08, 0.24), top, R @ M(0, y0 + dh * 0.88, w / 2 + 0.49))
        A.add(box(w * 0.18, dh * 0.80, 0.06), door, R @ M(0, y0 + dh * 0.42, w / 2 + 0.44))
        if not ruin or ruin > hb * 0.8:
            A.add(cone(w * 0.24, hb * 0.3, 4, pi / 4), top, R @ M(0, y0 + dh + hb * 0.13, w / 2 + 0.22, 0, 0, 0, 1, 1, 0.22))
    if vest:  # the vestibule east with the real door
        vd, vw, vh = w * 0.42 * vest, w * 0.5, min(h, hb * 0.82)
        A.add(box(vd, vh, vw), brick, T @ M(w / 2 + vd / 2, y0 + vh / 2, 0))
        for s in (-1, 1):
            A.add(box(vd + 0.1, vh, 0.3), brick, T @ M(w / 2 + vd / 2, y0 + vh / 2, s * (vw / 2 + 0.05)))
        A.add(box(0.06, vh * 0.66, vw * 0.42), door, T @ M(w / 2 + vd + 0.01, y0 + vh * 0.33, 0))
        for s2 in (-1, 1):  # the real door's sandstone colonnettes, jambs and lintel (recessed portal)
            A.add(box(0.24, vh * 0.68, 0.16), brick, T @ M(w / 2 + vd + 0.08, y0 + vh * 0.34, s2 * vw * 0.24))
            A.add(cyl(0.16, 0.16, vh * 0.66, 16), "cham_sandstone", T @ M(w / 2 + vd + 0.16, y0 + vh * 0.33, s2 * vw * 0.26))
        A.add(box(0.32, 0.3, vw * 0.64), "cham_sandstone", T @ M(w / 2 + vd + 0.14, y0 + vh * 0.68, 0), bev=0.04)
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
            for s2 in (-1, 1):
                A.add(box(s * 0.07, th * 0.56, 0.24), col, R @ M(s2 * s * 0.095, y + th * 0.36, s / 2 + 0.14))
            A.add(box(s * 0.26, th * 0.12, 0.26), col, R @ M(0, y + th * 0.64, s / 2 + 0.14))
            A.add(box(s * 0.26, th * 0.08, 0.26), col, R @ M(0, y + th * 0.08, s / 2 + 0.14))
            A.add(box(s * 0.14, th * 0.48, 0.03), "dark_opening", R @ M(0, y + th * 0.36, s / 2 + 0.015))
            cx = s / 2 + 0.1  # corner miniature towers
            A.add(box(s * 0.16, th * 0.55, s * 0.16), col, R @ M(cx, y + th * 0.27, cx))
            A.add(cone(s * 0.12, th * 0.6, 4, pi / 4), top, R @ M(cx, y + th * 0.55 + th * 0.3, cx))
        y += th
    A.add(lathe([(s * 0.36, y), (s * 0.42, y + cap_h * 0.18), (s * 0.3, y + cap_h * 0.55), (s * 0.12, y + cap_h * 0.85),
                 (0.0, y + cap_h)], 16, pi / 16), "cham_sandstone", T)  # the finial (a lotus-bud stone)


for _n, _v in (("cham_moss", ("#4e5a33", 0.95, 0.0, "moss")), ("cham_fern", ("#4a6b2e", 0.9, 0.0, "plain")),
               ("cham_sandstone", ("#8a7458", 0.9, 0.0, "stone")), ("cham_leaf", ("#3f6a2c", 0.9, 0.0, "plain")),
               ("cham_bark", ("#5a4a3a", 0.95, 0.0, "wood")), ("cham_bloom", ("#f1ead6", 0.8, 0.0, "plain"))):
    MAT.setdefault(_n, _v)


def cham_tree(A, x, y, z, h, r, seed, bloom=True):
    """A frangipani-like tree (trunk, a few branches, clumped crowns with pale blossom) at three x, y, z; without bloom
    a tall forest tree: the kit's tree_dau there instead (kit.json landmark.trees, drawn by the game from the trees pack)."""
    if not bloom:
        A.trees.append((x, y, z, "tree_dau", h))
        return
    rnd = __import__("random").Random(seed)
    A.add(cyl(0.18, 0.26, h * 0.55, 6), "cham_bark", M(x, y + h * 0.27, z))
    for k in range(4):
        a = k * pi / 2 + rnd.random()
        bx, bz = x + cos(a) * r * 0.55, z + sin(a) * r * 0.55
        A.add(sweep([(x, y + h * 0.5, z), (bx, y + h * 0.75, bz)], [0.14, 0.08], 5), "cham_bark")
        A.add(sphere(r * (0.45 + 0.15 * rnd.random()), 8, 5), "cham_leaf", M(bx, y + h * 0.85, bz, 0, a, 0, 1, 0.6, 1))
        if bloom:
            A.add(sphere(r * 0.12, 5, 3), "cham_bloom", M(bx, y + h * 0.85 + r * 0.25, bz))
