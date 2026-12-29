# --- Chùa Thiên Mụ: tháp Phước Duyên (1844) and its forecourt, Huế -------------------------------------------------------
# Facts: vi.wikipedia "Chùa Thiên Mụ" (read 2026-11-30): the octagonal Phước Duyên tower in front of the temple, 21 m,
# seven tiers, a Buddha statue on each tier, a spiral stair inside; two square houses beside the tower keep the Thiệu
# Trị stelae, two hexagonal ones keep a stele and the 1710 bell (Đại Hồng Chung, 2.5 m); the temple stands on the Hà
# Khê hill on the left bank of the Hương and faces the river; a tam quan gate behind the tower; four trụ biểu at the
# head of the steps from the river.
# OpenStreetMap (site "thienmu"): way/205795043 (the tower, height=21: its octagon, 11 m across with the platform),
# way/1494518276 and way/205794914 (the square stele houses), way/1494518277 and way/1494518278 (the hexagonal
# pavilions), way/1205452741 (the tam quan gatehouse, 11.6 × 4.6 m), the footways round the forecourt (x ±22 m), the
# steps down toward the river (way/205794956, way/206495968: 27 m in front of the tower); the axis gate → tower runs at
# bearing ~165° (toward the river).
# Colours read from the photos: the tower's weathered salmon-ochre lime plaster over brick with dark rain stains and a
# damp lower course, the tiers' cornices lighter; grey-brown âm-dương tile roofs with lichen-dark eaves, plastered
# ridges with inlaid porcelain shards and curled ends; faded ochre plaster and red-lacquered doors on the stele and bell
# houses; grey stone slabs in the courtyard; pines and frangipani round it.
# Visual reference only: https://commons.wikimedia.org/wiki/Category:Thiên_Mụ_Pagoda
#   (e.g. https://commons.wikimedia.org/wiki/File:Thien_Mu_Pagoda,_Hue,_Vietnam.jpg)
# Drawn, not measured: the tier heights (3.6 m tapering to 2.0 m, 18.6 m, plus a 2.4 m finial), the tier radii (3.4 m
# to 2.1 m), the platform (0.6 m) and its railing, the niches and their seated Buddha forms, the cornices, the
# pavilions' heights and roofs (the hexagons drawn at least 2.2 m across their corners), the gate's storey and roofs,
# the trụ biểu's places (on the forecourt's front edge) and 7 m height, the steps' 4 m fall, the trees' places. Left
# out: the main hall behind the gate.
@landmark("lma_thienmu", "vn", "Q975568", note="Chùa Thiên Mụ, Huế: the 7-tier octagonal Phước Duyên tower, stele and bell pavilions, tam quan gate, forecourt and river steps",
          ao_r=3.0, night="flood", pack="lma-vn-hue")
def lma_thienmu(A, L):
    F, uv = hue_frame("thienmu", "way/205795043", 165.0)(A)
    tower = mat_add("thienmu_plaster", "#b67d58", 0.9, 0.0, "plaster")  # weathered salmon-ochre lime over brick
    stain = mat_add("thienmu_plaster_stained", "#86604a", 0.92, 0.0, "plaster")  # the damp course, rain-dark bands
    trim = mat_add("thienmu_cornice", "#cbb79a", 0.85, 0.0, "plaster")  # the tiers' lighter lime cornices
    plaster = mat_add("hue_plaster_ochre", "#d9b56a", 0.85, 0.0, "plaster")
    plinth = mat_add("hue_plinth_damp", "#8f7f66", 0.92, 0.0, "stone")
    roofc = mat_add("hue_tile_yin_old", "#6f5a4c", 0.8, 0.0, "yinyang")  # unglazed âm-dương tiles
    slab = mat_add("hue_court_slab", "#9c968a", 0.9, 0.0, "paving")
    step = mat_add("hue_stone_step", "#857f74", 0.9, 0.0, "stone")
    red = mat_add("hue_lacquer_red", "#8e2a20", 0.22, 0.0, "lacquer")
    wood = mat_add("hue_wood_dark", "#4a3427", 0.75, 0.0, "wood")
    bronze = mat_add("hue_bronze", "#5d4a2c", 0.34, 0.90, "metal")
    gilt = mat_add("hue_gilt", "#b8913c", 0.24, 0.92, "gilt")
    stele = mat_add("hue_stele_stone", "#6d6a63", 0.85, 0.0, "stone")
    open_c = mat_add("hue_dark_opening", "#2b2622", 0.95, 0.0, "plain")

    # the forecourt: stone slabs between the footways, a kerb, the steps down to the river in front
    # (its front corners end at the retaining walls, OSM way/1205452739 and 1205452740: a square corner lay in the road)
    court = [(-23.0, -20.5), (23.0, -20.5), (23.0, 9.4), (17.2, 19.1), (8.6, 21.0), (-9.0, 21.0), (-13.5, 19.9), (-23.0, 7.1)]
    A.add(prism(court, 0.25), slab, F)
    for (x0, z0), (x1, z1) in zip(court[2:], court[3:]):
        A.add(box(0.6, 0.45, hypot(x1 - x0, z1 - z0) + 0.4), step, F @ M((x0 + x1) / 2, 0.22, (z0 + z1) / 2, 0, atan2(x1 - x0, z1 - z0), 0))
    for k in range(18):  # 27 m of steps falling ~4 m, 4.6 m wide, between low parapets
        z = 22.5 + k * 1.5
        if 28.0 < z < 35.5:  # (the road by the river crosses them here: OSM way/1322470471)
            continue
        A.add(box(4.6, 0.25, 1.5), step, F @ M(-1.0, -0.22 * k, z))
        for sx in (1, -1):
            A.add(box(0.35, 0.6, 1.5), plinth, F @ M(-1.0 + sx * 2.45, -0.22 * k + 0.25, z))
    for x in (-7.5, -4.0, 4.0, 7.5):  # the four trụ biểu: plinth, square shaft, a cap with a lotus bud
        A.add(box(1.1, 0.6, 1.1), plinth, F @ M(x, 0.55, 20.2), bev=0.05)
        A.add(box(0.75, 5.6, 0.75), plaster, F @ M(x, 3.65, 20.2), bev=0.04)
        A.add(box(0.75, 0.8, 0.77), stain, F @ M(x, 1.25, 20.2))
        A.add(box(1.0, 0.3, 1.0), trim, F @ M(x, 6.55, 20.2))
        A.add(lathe([(0.42, 0), (0.5, 0.35), (0.3, 0.85), (0.02, 1.2)], 16), trim, F @ M(x, 6.7, 20.2))

    # the tower: an octagonal stone platform with a low balustrade, seven tiers of plaster on brick, each with a
    # projecting cornice and a small tiled pent; arched niches with seated Buddha forms
    A.add(cyl(4.9, 5.1, 0.6, 8, pi / 8), step, F @ M(0, 0.3, 0), bev=0.05)
    for k in range(1, 8):
        a = k * pi / 4 + pi / 8
        m = F @ M(0, 0, 0, 0, a + pi / 2, 0)
        A.add(box(0.18, 0.12, 3.7), trim, m @ M(4.55, 1.3, 0))
        A.add(box(0.14, 0.55, 3.7), plinth, m @ M(4.55, 0.9, 0))
        for j in range(-3, 4):  # balusters
            A.add(box(0.12, 0.6, 0.12), trim, m @ M(4.55, 0.9, j * 0.5))
    y, H = 0.6, [3.6, 3.0, 2.8, 2.6, 2.4, 2.2, 2.0]
    for t, h in enumerate(H):
        r = 3.4 - (3.4 - 2.1) * t / 6
        A.add(cyl(r * 0.97, r, h, 8, pi / 8), tower, F @ M(0, y + h / 2, 0), flat=True)
        A.add(cyl(r * 1.002, r * 1.005, 0.55, 8, pi / 8), stain, F @ M(0, y + 0.28, 0), flat=True)  # damp course
        # the cornice: moulded bands, then a short pent roof of tiles and a lighter lip
        A.add(lathe([(r * 0.97, y + h - 0.4), (r + 0.12, y + h - 0.32), (r + 0.12, y + h - 0.22), (r + 0.3, y + h - 0.14)], 8, pi / 8),
              trim, F, flat=True)
        A.add(lathe([(r + 0.55, y + h - 0.12), (r + 0.55, y + h - 0.02), (r * 0.9, y + h + 0.32)], 8, pi / 8), roofc, F, flat=True)
        ap = r * cos(pi / 8)
        for k in range(8):  # recessed niches on every face: the first tier's front one the door; Buddha forms in the others
            a = k * pi / 4
            door = t == 0 and k == 0
            nh, nw = (2.2, 1.2) if door else (h * 0.42, 0.55 if t else 0.7)
            ny = y + (nh / 2 + 0.2 if door else h * 0.36)
            m = F @ M(0, 0, 0, 0, a, 0)
            opening(A, m @ M(0, 0, ap * 0.985), 0, ny - nh / 2, nw, nh + nw / 2, open_c, trim,
                    seg=16, d=0.14, fw=0.12, sill=False)
            if not door and k % 2 == 0:  # a seated Buddha tucked inside the recessed niche
                A.add(box(nw * 0.6, 0.12, 0.18), gilt, m @ M(0, ny - nh / 2 + 0.08, ap * 0.985 + 0.06))
                A.add(sphere(nw * 0.24, 12, 6), gilt, m @ M(0, ny - nh / 2 + 0.3, ap * 0.985 + 0.07, 0, 0, 0, 1, 1.1, 0.6))
                A.add(sphere(nw * 0.12, 12, 6), gilt, m @ M(0, ny - nh / 2 + 0.58, ap * 0.985 + 0.07))
        y += h + 0.3
    A.add(lathe([(1.4, y - 0.3), (1.0, y + 0.15), (0.6, y + 0.55)], 8, pi / 8), roofc, F)  # the top cap,
    A.add(lathe([(0.45, y + 0.55), (0.6, y + 0.8), (0.55, y + 1.0), (0.3, y + 1.4), (0.38, y + 1.6), (0.18, y + 1.9)], 16), bronze, F)
    A.add(cyl(0.05, 0.1, 0.9, 16), gilt, F @ M(0, y + 2.35, 0))  # the bronze gourd (bầu) and its spike

    def house(cx, cz, w, wall_h, roof_h, door_w, rot=0.0, orn="gourd"):
        """A square plastered house: damp plinth, ochre walls, recessed red door, an âm-dương tile hip roof."""
        m = F @ M(cx, 0, cz, 0, rot, 0)
        A.add(box(w + 0.6, 0.45, w + 0.6), step, m @ M(0, 0.22, 0), bev=0.04)
        A.add(box(w, wall_h, w), plaster, m @ M(0, 0.45 + wall_h / 2, 0), bev=0.03)
        A.add(box(w + 0.02, 0.6, w + 0.02), plinth, m @ M(0, 0.75, 0))
        A.add(box(w + 0.2, 0.25, w + 0.2), trim, m @ M(0, 0.45 + wall_h - 0.1, 0))
        for k in range(4):
            mk = m @ M(0, 0, 0, 0, k * pi / 2, 0)
            recessed_rect(A, mk @ M(0, 0, w / 2), 0, 0.45, door_w, wall_h * 0.62,
                          red if k == 0 else open_c, trim, d=0.12, fw=0.12, sill=False)
        hue_roof(A, roofc, w, w, roof_h, m @ M(0, 0.45 + wall_h, 0), eave=0.7, lift=0.35, orn=orn)
        return m

    # the two square stele houses (the Thiệu Trị stelae on tortoises seen through the doors)
    for osm in ("way/1494518276", "way/205794914"):
        p = uv(way("thienmu", osm))
        xs, zs = [x for x, _ in p], [z for _, z in p]
        cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
        w = max(3.2, min(max(xs) - min(xs), max(zs) - min(zs)))
        m = house(cx, cz, w, 2.8, 1.8, w * 0.5)
        A.add(sphere(0.7, 16, 10), stele, m @ M(0, 0.7, 0.2, 0, 0, 0, 0.8, 0.45, 1.2))  # the tortoise
        A.add(box(w * 0.3, 1.9, 0.22), stele, m @ M(0, 1.6, 0.1), bev=0.03)
    # the two hexagonal pavilions on stone bases: six red columns, a tiled hexagonal roof with corner hooks; the one
    # west of the axis hangs the 1710 bell, the other keeps a stele on a tortoise
    for osm in ("way/1494518277", "way/1494518278"):
        p = uv(way("thienmu", osm))
        cx, cz = sum(x for x, _ in p) / len(p), sum(z for _, z in p) / len(p)
        r = max(2.2, max(hypot(x - cx, z - cz) for x, z in p))
        A.add(cyl(r + 0.45, r + 0.5, 0.45, 6), step, F @ M(cx, 0.22, cz), bev=0.04)
        for k in range(6):
            a = k * pi / 3
            px, pz = cx + sin(a) * (r - 0.2), cz + cos(a) * (r - 0.2)
            A.add(cyl(0.22, 0.24, 0.3, 16), step, F @ M(px, 0.6, pz))  # the column base
            A.add(cyl(0.14, 0.15, 2.6, 16), red, F @ M(px, 1.95, pz))
            b = a + pi / 6  # a lattice fascia between the columns
            A.add(box(2 * (r - 0.2) * sin(pi / 6) - 0.25, 0.35, 0.08), wood, F @ M(cx + sin(b) * (r - 0.2) * cos(pi / 6), 3.05, cz + cos(b) * (r - 0.2) * cos(pi / 6), 0, b, 0))
        A.add(cyl(r + 0.1, r + 0.1, 0.25, 6), wood, F @ M(cx, 3.35, cz))
        A.add(lathe([(r + 0.55, 3.35), (r + 0.95, 3.45), (r * 0.62, 4.15), (r * 0.25, 4.8), (0.12, 5.2)], 6), roofc, F @ M(cx, 0, cz))
        for k in range(6):  # the hip ridges and corner hooks
            a = k * pi / 3
            A.add(sweep([(cx + sin(a) * 0.2, 5.15, cz + cos(a) * 0.2), (cx + sin(a) * r * 0.6, 4.2, cz + cos(a) * r * 0.6),
                         (cx + sin(a) * (r + 0.9), 3.6, cz + cos(a) * (r + 0.9))], [0.07, 0.07, 0.06], 16), HUE_RIDGE, F)
            hue_hook(A, HUE_RIDGE, F @ M(cx + sin(a) * (r + 0.9), 3.6, cz + cos(a) * (r + 0.9), 0, a - pi / 2, 0), 0.4)
        hue_ornament(A, F @ M(cx, 5.2, cz), "gourd", 0.7, gilt)
        if cx < 0:  # the bell
            A.add(lathe([(0.0, 1.3), (0.62, 1.32), (0.6, 1.6), (0.52, 2.4), (0.45, 2.8), (0.0, 2.85)], 20), bronze, F @ M(cx, 0, cz))
            A.add(box(0.12, 0.4, 0.12), bronze, F @ M(cx, 3.0, cz))
        else:
            A.add(sphere(0.6, 16, 10), stele, F @ M(cx, 0.8, cz, 0, 0, 0, 0.8, 0.45, 1.2))
            A.add(box(0.75, 1.7, 0.2), stele, F @ M(cx, 1.65, cz), bev=0.03)

    # the tam quan behind the tower: plastered piers, three recessed red doors, a raised middle roof
    g = uv(way("thienmu", "way/1205452741"))
    gx, gz = sum(x for x, _ in g) / len(g), sum(z for _, z in g) / len(g)
    G = F @ M(gx, 0, gz)
    A.add(box(11.8, 0.5, 4.0), step, G @ M(0, 0.25, 0), bev=0.04)
    A.add(box(11.4, 4.2, 3.6), plaster, G @ M(0, 0.5 + 2.1, 0), bev=0.03)
    A.add(box(11.42, 0.7, 3.62), plinth, G @ M(0, 0.85, 0))
    for x, w, h in ((0, 2.0, 3.0), (-3.6, 1.4, 2.4), (3.6, 1.4, 2.4)):
        for s in (1, -1):
            recessed_rect(A, G @ M(0, 0, s * 1.80, 0, 0 if s > 0 else pi, 0), s * x, 0.5, w, h, red, trim, d=0.14, fw=0.16, sill=False)
            A.add(box(w * 0.7, 0.45, 0.1), gilt if x == 0 else trim, G @ M(x, 0.5 + h + 0.65, s * 1.84))  # the boards
    for x in (-5.0, -2.3, 2.3, 5.0):  # pilasters
        A.add(box(0.5, 4.2, 3.75), trim, G @ M(x, 0.5 + 2.1, 0))
    hue_roof(A, roofc, 3.6, 11.4, 1.6, G @ M(0, 4.7, 0, 0, pi / 2, 0), eave=0.8, lift=0.35, orn=None)
    A.add(box(4.2, 1.6, 3.0), plaster, G @ M(0, 5.8, 0))
    for s in (1, -1):
        recessed_rect(A, G @ M(0, 0, s * 1.50, 0, 0 if s > 0 else pi, 0), 0, 5.4, 1.8, 0.8,
                      "dark_opening", wood, d=0.14, fw=0.10, sill=True, mullion=True)  # the upper storey's recessed lattice
    hue_roof(A, roofc, 3.0, 4.2, 1.4, G @ M(0, 6.6, 0, 0, pi / 2, 0), eave=0.7, lift=0.35, orn="dragons")

    # trees round the forecourt (pines on the river side, frangipani by the pavilions): places estimated
    for x, z, h, k in ((-16, 14, 9, "pine"), (18, 16, 8, "pine"), (-21, -8, 7, "broad"), (21, -10, 6.5, "broad"),
                       (-12, -16, 6, "broad"), (12, -16, 6, "broad")):
        hue_tree(A, x, z, h, F, k)
