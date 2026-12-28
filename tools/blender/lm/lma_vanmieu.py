# Văn Miếu – Quốc Tử Giám (Temple of Literature, 1070; Quốc Tử Giám 1076), Hà Nội — tier-A model (executed by
# vnkit_lm.py). Every building, wall and pond stands where OpenStreetMap draws it (the religious outline way 1582902103,
# Q1202019, and the building / barrier=wall / water ways inside it), turned on the complex's axis (bearing 21.3° from
# the gate to Thái Học, read from the inner walls 702241287 / 702241288; the gate faces 201.3°, onto Quốc Tử Giám street).
# Facts: vi.wikipedia "Văn Miếu – Quốc Tử Giám" (read 2026-11-30): five walled courtyards on one axis; Văn Miếu Môn with
# three doors, the middle one of two storeys, and the four pillars (tứ trụ) before it; Đại Trung Môn and Đại Thành Môn,
# three-bay gates on raised brick bases; Khuê Văn Các (1805): a square two-storey pavilion on a 6.8 m square platform of
# Bát Tràng brick with three steps, four square brick pillars about 1 m a side below, a red-lacquered timber storey with a
# round window on each face (rays of the Khuê star) and eight roofs (four lower, four upper); Thiên Quang Tỉnh, the square
# pond; 82 doctors' stelae on tortoises in rows both sides of it, facing it, in eight shelters (rebuilt 1994; OSM ways
# 702185157–166) and two square stele pavilions; Đại Bái Đường (nine bays, open front) joined to Thượng Điện (nine bays,
# walled on three sides) by a small pavilion (工 plan); the Thái Học area (rebuilt 2000) with Đền Khải Thánh, its
# two-storey rear hall (main columns 11.5 m) and the bell and drum towers.
# Visual reference only: https://commons.wikimedia.org/wiki/File:Constellation_of_Literature_in_the_Temple_of_Literature,_Hanoi,_1805_(1)_(38463392692).jpg
# Drawn, not measured: every height (walls 2.6 m; gates 4–5 m to the eaves; halls 4–5 m; Khuê Văn Các 8.6 m to the
# ridge; Khải Thánh 6 m + 5 m storeys), the roofs' curve, the 9 bays' spacing, the stelae's size (0.9 × 1.4 m), the 4
# pillars' height (7 m middle, 5.5 m outer), the trees (two dozen, placed in the lawns, not from a survey).
# Triangle budget: ~30k (above the 25k default): 82 stelae with their tortoises, eight shelters and some twenty halls and
# gates make one hero site 330 m long.
@landmark("lma_vanmieu", "vn", "Q1202019", note="Temple of Literature: five courtyards, Khuê Văn Các, the well, 82 stelae, halls",
          ao_r=3.0, night="flood", pack="lma-vn-vanmieu")
def lma_vanmieu(A, L):
    S = "vanmieu"
    tile = mat_add("vm_tile", "#4a3a32", 0.8, 0.0, "tiles")  # weathered dark mũi hài tiles, lichen in the laps
    ridge = mat_add("vm_ridge", "#857c70", 0.85, 0.0, "plaster")  # the stucco ridges, hips and their dragons
    plaster = mat_add("vm_plaster", "#c7b48a", 0.9, 0.0, "plaster")  # the gates' and halls' ochre lime on brick
    damp = mat_add("vm_plaster_damp", "#8e8466", 0.95, 0.0, "plaster")  # the dark, mouldy foot of the plastered walls
    brick = mat_add("vm_brick", "#7a4634", 0.92, 0.0, "brick")  # gạch vồ walls
    brick_moss = mat_add("vm_brick_moss", "#5d5240", 0.95, 0.0, "moss")  # their damp foot
    stele = mat_add("vm_stele", "#8a877e", 0.85, 0.0, "stone")  # blue-grey stone of the stelae and tortoises
    lacq = mat_add("vm_lacquer", "#8c2a1d", 0.22, 0.0, "lacquer")  # the red-lacquered columns and timber
    door = mat_add("vm_door", "#5a3524", 0.6, 0.0, "wood")  # the plank doors
    pave = mat_add("vm_paving", "#9c8e7c", 0.85, 0.0, "paving")  # Bát Tràng brick paving of the walks
    lawn = mat_add("vm_lawn", "#6b8a4a", 0.95, 0.0, "moss")
    stone = mat_add("vm_stone", "#9a978e", 0.85, 0.0, "stone")
    gold = mat_add("vm_gilt", "#b8923a", 0.24, 0.92, "gilt")
    c = anchor(A, S, "way/1582902103")
    A.front = radians(201.3)
    F = frame(A.front)

    def LB(osm):
        return lbox(F, rel(way(S, osm), c))

    def at(x, z, ry=0.0):
        return F @ M(x, 0, z, 0, ry, 0)

    # --- the ground: lawn inside the outline, a paved walk on the axis
    ring_ = rel(way(S, "way/1582902103"), c)
    A.add(prism(to3(ring_), 0.05, 0.0), lawn)
    kx = LB("way/702185155")[0]  # the axis (Khuê Văn Các's middle)
    zs = [tolocal(F, p)[1] for p in ring_]
    zf, zb = max(zs), min(zs)
    _, wz, ww, wl = LB("way/37934144")  # (the walk parts at the well and goes round it, 2.4 m wide outside the kerb)
    for z0, z1 in ((zb + 2, wz - wl / 2 - 0.7), (wz + wl / 2 + 0.7, zf - 2)):
        A.add(box(3.2, 0.06, z1 - z0), pave, F @ M(kx, 0.05, (z0 + z1) / 2))
    wx = LB("way/37934144")[0]
    for s in (-1, 1):
        A.add(box(2.4, 0.05, wl + 6.2), pave, F @ M(wx + s * (ww / 2 + 1.9), 0.045, wz))
        A.add(box(ww + 1.4, 0.05, 2.4), pave, F @ M(wx, 0.045, wz + s * (wl / 2 + 1.9)))
    # --- walls (gạch vồ, 2.6 m, tiled coping): every barrier=wall way inside the outline, and the long side walls
    walls = ["way/702241286", "way/702241313"]
    for w in SITES[S]["ways"]:
        if w["tags"].get("barrier") == "wall":
            p = rel(list(zip(w["pts"][0::2], w["pts"][1::2])), c)
            if sum(inside_ring(ring_, x, y) for x, y in p) * 2 >= len(p):
                walls.append(w["osm"])
    for osm in walls:
        w = next(w for w in SITES[S]["ways"] if w["osm"] == osm)
        p = [tolocal(F, q) for q in rel(list(zip(w["pts"][0::2], w["pts"][1::2])), c)]
        for (x0, z0), (x1, z1) in zip(p, p[1:]):
            ln = hypot(x1 - x0, z1 - z0)
            if ln < 0.5:
                continue
            m = F @ M((x0 + x1) / 2, 0, (z0 + z1) / 2, 0, atan2(-(z1 - z0), x1 - x0), 0)
            A.add(box(ln, 2.0, 0.5), brick, m @ M(0, 1.6, 0))
            A.add(box(ln, 0.6, 0.52), brick_moss, m @ M(0, 0.3, 0))
            A.add(box(ln + 0.3, 0.25, 0.9), tile, m @ M(0, 2.72, 0))
    # --- Văn Miếu Môn: the two-storey middle door between two lower side doors; the four pillars before it
    x, z, w, l = LB("way/702185143")
    g = at(x, z)
    A.add(box(w, 0.4, l), stone, g @ M(0, 0.2, 0))
    A.add(box(4.4, 5.2, l - 1.0), plaster, g @ M(0, 2.6, 0))
    A.add(box(4.44, 0.7, l - 0.96), damp, g @ M(0, 0.75, 0))
    for s in (1, -1):
        A.add(box(2.8, 3.6, l - 1.6), plaster, g @ M(s * 3.4, 1.8, 0))
        for fz in (-1, 1):
            recessed_rect(A, g @ M(0, 0, fz * (l - 1.6) / 2, 0, 0 if fz > 0 else pi, 0), fz * s * 3.4, 0.2, 1.4, 2.4,
                          "dark_opening", plaster, d=0.12, fw=0.14, sill=False)
        vn_roof(A, g @ M(s * 3.4, 0, 0), 3.8, l - 0.4, 1.3, 3.6, tile, ridge=2.0, curl=0.4, n=3, seg=12)
    for fz in (-1, 1):
        recessed_rect(A, g @ M(0, 0, fz * (l - 1.0) / 2, 0, 0 if fz > 0 else pi, 0), 0, 0.2, 2.0, 3.2,
                      "dark_opening", plaster, d=0.14, fw=0.16, sill=False)
    vn_roof(A, g, 5.6, l + 0.2, 1.0, 5.2, tile, ridge=3.4, curl=0.45, n=3, seg=12)  # the lower roof of the middle door
    A.add(box(3.0, 2.2, 2.6), plaster, g @ M(0, 6.1, 0))  # the upper storey
    A.add(box(1.6, 0.5, 0.08), gold, g @ M(0, 6.4, 1.32))  # its name board
    vn_roof(A, g @ M(0, 0, 0), 4.6, 3.8, 1.5, 7.2, tile, ridge=2.4, curl=0.45, ridge_col=ridge, orn="dragons", n=3, seg=16)
    for osm in ("way/702241280", "way/702241281"):  # Tả Môn, Hữu Môn
        sx, sz, sw, sl = LB(osm)
        A.add(box(2.2, 2.8, 1.4), plaster, at(sx, sz) @ M(0, 1.4, 0))
        vn_roof(A, at(sx, sz), 3.0, 2.2, 0.8, 2.8, tile, ridge=1.4, curl=0.25, n=2, seg=12)
    pz = zf - 3.0  # the four pillars (tứ trụ) on the street line
    for px, h in ((-8.5, 5.5), (-3.2, 7.0), (3.2, 7.0), (8.5, 5.5)):
        A.add(box(1.1, h, 1.1), plaster, F @ M(kx + px, h / 2, pz))
        A.add(box(1.4, 0.3, 1.4), plaster, F @ M(kx + px, h - 1.2, pz))
        A.add(box(0.9, 0.8, 0.9), plaster, F @ M(kx + px, h + 0.4, pz))  # the lantern head
        A.add(cone(0.55, 0.9, 4, pi / 4), tile, F @ M(kx + px, h + 1.25, pz))
        sd = 1 if px < 0 else -1  # the phoenix on top (tứ trụ: a bird facing the axis, wings folded, tail raised)
        P = F @ M(kx + px, h + 1.75, pz, 0, 0 if sd > 0 else pi, 0)
        A.add(sphere(0.26, 12, 6), ridge, P @ M(0, 0.12, 0, 0, 0, 0, 1.5, 0.8, 0.8))  # body
        A.add(sphere(0.11, 12, 6), ridge, P @ M(0.42, 0.38, 0))  # head, on a short neck
        A.add(cyl(0.05, 0.08, 0.28, 12), ridge, P @ M(0.33, 0.25, 0, 0, 0, -0.6))
        A.add(cone(0.16, 0.6, 12), ridge, P @ M(-0.42, 0.32, 0, 0, 0, 1.1, 1, 1, 0.4))  # the tail fan
    # --- the three-bay gates: Đại Trung Môn, Đại Thành Môn (on brick bases), Cửa Thái Học (two storeys, rebuilt)
    for osm, two in (("way/702185144", False), ("way/702185176", False), ("way/702241331", True)):
        gx, gz, gw, gl = LB(osm)
        gw, gl = max(gw, 7.0), max(gl, 4.5)
        G = at(gx, gz)
        A.add(box(gw, 0.8, gl), brick, G @ M(0, 0.4, 0))
        A.add(box(gw - 1.6, 3.4, gl - 1.6), plaster, G @ M(0, 2.5, 0))
        for bx_ in (-gw / 3, 0, gw / 3):
            for fz in (-1, 1):
                recessed_rect(A, G @ M(0, 0, fz * (gl - 1.6) / 2, 0, 0 if fz > 0 else pi, 0), fz * bx_, 0.8, 1.5, 2.6,
                              "dark_opening", plaster, d=0.12, fw=0.12, sill=False)
        for i in range(4):
            for s in (1, -1):
                A.add(cyl(0.16, 0.18, 3.4, 16), lacq, G @ M(-gw / 2 + 0.5 + (gw - 1.0) * i / 3, 2.5, s * (gl / 2 - 0.4)))
        if two:
            vn_roof(A, G, gw + 1.8, gl + 1.8, 1.1, 4.2, tile, curl=0.5, n=3, seg=12)
            A.add(box(gw - 2.4, 2.2, gl - 2.0), lacq, G @ M(0, 6.0, 0))
            vn_roof(A, G, gw + 0.8, gl + 0.8, 1.9, 7.0, tile, curl=0.5, ridge_col=ridge, orn="dragons", n=3, seg=12)
        else:
            vn_roof(A, G, gw + 2.0, gl + 2.0, 2.2, 4.2, tile, curl=0.5, ridge_col=ridge, orn="dragons", n=3, seg=12)
    # --- the small side gates in the cross walls (Thành Đức, Đạt Tài, Bi Văn, Súc Văn)
    for osm in ("way/702241362", "way/702241363", "way/702185149", "way/702185150"):
        sx, sz, sw, sl = LB(osm)
        Gs = at(sx, sz)
        A.add(box(2.6, 2.9, 1.2), plaster, Gs @ M(0, 1.45, 0))
        for fz in (-1, 1):
            recessed_rect(A, Gs @ M(0, 0, fz * 0.6, 0, 0 if fz > 0 else pi, 0), 0, 0.0, 1.2, 2.1,
                          "dark_opening", plaster, d=0.10, fw=0.10, sill=False)
        vn_roof(A, Gs, 3.4, 2.0, 0.8, 2.9, tile, ridge=1.6, curl=0.25, n=2, seg=12)
    # --- Khuê Văn Các
    x, z, w, l = LB("way/702185155")
    K = at(x, z)
    A.add(box(6.8, 0.6, 6.8), brick, K @ M(0, 0.3, 0))
    for s in (1, -1):  # three steps front and back
        for i in range(3):
            A.add(box(2.4, 0.2 * (i + 1), 0.35), stone, K @ M(0, 0.1 * (i + 1), s * (3.4 + 1.05 - 0.35 * i - 0.17)))
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(box(1.0, 3.2, 1.0), plaster, K @ M(sx * 1.9, 2.2, sz * 1.9))
    vn_roof(A, K, 6.6, 6.6, 0.9, 3.5, tile, ridge=0.2, curl=0.45, n=3, seg=16)  # the four lower roofs
    A.add(box(4.6, 0.25, 4.6), "wood_dark", K @ M(0, 4.25, 0))
    A.add(box(4.0, 2.4, 4.0), lacq, K @ M(0, 5.5, 0))
    for k in range(4):  # the balcony rail and the round windows of the upper storey
        R = K @ M(0, 0, 0, 0, k * pi / 2, 0)
        A.add(box(4.6, 0.08, 0.08), lacq, R @ M(0, 4.95, 2.28))
        for i in range(9):
            A.add(box(0.05, 0.55, 0.05), lacq, R @ M(-2.25 + 0.5625 * i, 4.65, 2.28))
        oculus(A, R @ M(0, 0, 2.0), 0, 5.55, 0.60, "dark_opening", gold, seg=20, d=0.14, fw=0.12)
        for j in range(4):  # the star's rays inside the recessed gilt frame
            A.add(box(1.15, 0.06, 0.05), gold, R @ M(0, 5.55, 2.04, 0, 0, j * pi / 4))
        A.add(box(1.5, 0.35, 0.06), gold, R @ M(0, 6.45, 2.03))  # the name board / couplets
    vn_roof(A, K, 5.8, 5.8, 1.9, 6.7, tile, ridge=0.6, curl=0.5, n=3, seg=16)  # the four upper roofs
    # --- Thiên Quang Tỉnh: the OSM water in a stone kerb with a low balustrade
    wp = rel(way(S, "way/37934144"), c)
    A.add(prism(to3(wp), 0.12, -0.04), "water")
    tx, tz, tw, tl = lbox(F, wp)
    for k in range(4):
        R = F @ M(tx, 0, tz, 0, k * pi / 2, 0)
        e = (tw if k % 2 == 0 else tl) / 2 + 0.4
        a = (tl if k % 2 == 0 else tw)
        A.add(box(a + 1.2, 0.35, 0.6), stone, R @ M(0, 0.17, e))
        A.add(box(a + 1.2, 0.5, 0.25), stone, R @ M(0, 0.6, e))
    # --- the eight stele shelters (each ~10 doctors' stelae on tortoises, facing the well) and the two pavilions
    shelters = ["way/702185157", "way/702185158", "way/702185159", "way/702185160", "way/702185163", "way/702185164",
                "way/702185165", "way/702185166"]
    n_st = [11, 10, 10, 10, 10, 10, 11, 10]  # 82 in all
    for osm, n in zip(shelters, n_st):
        sx, sz, sw, sl = LB(osm)
        G = at(sx, sz)
        face = 1 if sx < tx else -1  # toward the well
        A.add(box(sw, 0.25, sl), stone, G @ M(0, 0.12, 0))
        for i in range(5):
            for s in (1, -1):
                A.add(box(0.24, 2.6, 0.24), lacq, G @ M(s * (sw / 2 - 0.3), 1.55, -sl / 2 + 0.3 + (sl - 0.6) * i / 4))
        vn_roof(A, G @ M(0, 0, 0, 0, pi / 2, 0), sl + 1.2, sw + 1.2, 1.4, 2.85, tile, curl=0.35, n=2, seg=12)
        for i in range(n):
            zz = -sl / 2 + 0.8 + (sl - 1.6) * (i + 0.5) / n
            T = G @ M(0, 0, zz, 0, 0 if face > 0 else pi, 0)
            A.add(box(1.25, 0.34, 0.76), stele, T @ M(0.12, 0.42, 0))  # tortoise plinth
            A.add(box(0.18, 1.56, 0.85), stele, T @ M(0.05, 1.38, 0))  # the stele & cap
    for osm in ("way/702185156", "way/702185162"):
        sx, sz, sw, sl = LB(osm)
        G = at(sx, sz)
        A.add(box(sw, 0.3, sl), stone, G @ M(0, 0.15, 0))
        for px in (1, -1):
            for pz2 in (1, -1):
                A.add(box(0.4, 2.8, 0.4), plaster, G @ M(px * (sw / 2 - 0.5), 1.7, pz2 * (sl / 2 - 0.5)))
        A.add(box(0.2, 1.6, 1.0), stele, G @ M(0, 1.1, 0))
        vn_roof(A, G, sw + 1.0, sl + 1.0, 0.8, 3.1, tile, ridge=0.2, curl=0.3, n=3, seg=12)
        vn_roof(A, G, sw - 0.6, sl - 0.6, 1.2, 3.9, tile, ridge=0.2, curl=0.35, n=3, seg=12)
    # --- the halls: Đại Bái Đường (open front), Thượng Điện, the side halls, Thái Học's Tả Vu / Hữu Vu and the rest
    halls = {"way/702185189": (4.8, 3.6, True), "way/702185190": (5.2, 3.8, False), "way/702185187": (3.8, 2.6, False),
             "way/702185188": (3.8, 2.6, False), "way/37934138": (4.2, 3.0, False), "way/37934139": (4.2, 3.0, False),
             "way/702185138": (3.6, 2.6, False), "way/702241311": (3.6, 2.6, False), "way/702241314": (3.6, 2.6, False),
             "way/702241315": (3.4, 2.4, False)}
    for osm, (eave, rh, op) in halls.items():
        hx, hz, hw, hl = LB(osm)
        if hw >= hl:
            hero = osm in ("way/702185189", "way/702185190")
            hall(A, at(hx, hz), hw - 1.4, hl - 1.4, eave, rh, plaster, tile, open_front=op, overhang=0.9, plinth=stone, col=lacq,
                 damp=damp, doors=door, orn="dragons" if hero else None, col_seg=12, rseg=12, door_frames=hero, rn=3 if hero else 2)
        else:
            hall(A, at(hx, hz, pi / 2), hl - 1.4, hw - 1.4, eave, rh, plaster, tile, overhang=0.9, plinth=stone, col=lacq,
                 damp=damp, doors=door, col_seg=12, rseg=12, door_frames=False, rn=2)
    x, z, w, l = LB("way/702185186")  # the little pavilion joining them
    A.add(box(max(w, 3.0), 4.6, max(l, 3.0)), lacq, at(x, z) @ M(0, 2.3, 0))
    vn_roof(A, at(x, z), max(w, 3.0) + 1.0, max(l, 3.0) + 2.0, 1.4, 4.6, tile, ridge=0.3, curl=0.3, n=3, seg=12)
    # Đền Khải Thánh: the two-storey rear hall and its two wings round a front court (the OSM U outline)
    kp = [tolocal(F, p) for p in rel(way(S, "way/702241326"), c)]
    kx0, kx1 = min(p[0] for p in kp), max(p[0] for p in kp)
    kz0, kz1 = min(p[1] for p in kp), max(p[1] for p in kp)
    rd = 13.0  # the rear hall's depth
    R = F @ M((kx0 + kx1) / 2, 0, kz0 + rd / 2, 0, 0, 0)
    hall(A, R, kx1 - kx0 - 1.0, rd - 1.0, 5.6, 1.2, plaster, tile, bays=9, overhang=1.2, plinth=stone, col=lacq, damp=damp,
         doors=door, col_seg=12, rseg=12, rn=3)
    A.add(box(kx1 - kx0 - 6.0, 4.0, rd - 4.5), "wood_red", R @ M(0, 6.3 + 2.0, 0))
    vn_roof(A, R, kx1 - kx0 - 3.0, rd - 2.0, 3.6, 10.3, tile, curl=0.6, ridge_col=ridge, orn="dragons", n=3, seg=12)
    for s in (1, -1):
        wx = (kx0 + 4.5) if s > 0 else (kx1 - 4.5)
        hall(A, F @ M(wx, 0, (kz0 + rd + kz1) / 2, 0, pi / 2, 0), kz1 - kz0 - rd - 0.5, 8.0, 4.2, 3.0, plaster, tile,
             overhang=0.9, plinth=stone, col=lacq, damp=damp, doors=door, col_seg=12, rseg=12, rn=3)
    for osm in ("way/702241324", "way/702241325"):  # the drum and bell towers: two storeys, square
        x, z, w, l = LB(osm)
        G = at(x, z)
        A.add(box(w - 1.0, 3.4, l - 1.0), plaster, G @ M(0, 1.7, 0))
        for fz in (-1, 1):
            recessed_rect(A, G @ M(0, 0, fz * (l - 1.0) / 2, 0, 0 if fz > 0 else pi, 0), 0, 0.0, 1.4, 2.4,
                          "dark_opening", plaster, d=0.12, fw=0.12, sill=False)
        vn_roof(A, G, w + 0.6, l + 0.6, 0.9, 3.4, tile, ridge=0.3, curl=0.4, n=3, seg=12)
        A.add(box(w - 2.6, 2.2, l - 2.6), lacq, G @ M(0, 5.0, 0))
        vn_roof(A, G, w - 0.4, l - 0.4, 1.8, 6.1, tile, ridge=0.3, curl=0.5, n=3, seg=12)
    # --- trees in the lawns (old frangipani, banyan and mango: the kit's bàng trees)
    spots = [(25, 0.95), (12, 0.93), (27, 0.9), (28, 0.76), (12, 0.74), (24, 0.71), (9, 0.64), (29, 0.6)]
    for k, (tx_, tz_) in enumerate([(s_ * x_, t_) for x_, t_ in spots for s_ in (1, -1)]):  # courtyards 1 and 2
        zz = zb + (zf - zb) * tz_
        px = kx + tx_
        kit_tree(A, F, px, zz, 8.0 + (k % 4) * 1.5)


def inside_ring(r, x, y):
    c_ = False
    for i in range(len(r)):
        (x0, y0), (x1, y1) = r[i - 1], r[i]
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
            c_ = not c_
    return c_
