# --- Chùa Thiên Mụ: tháp Phước Duyên (1844) and its forecourt, Huế -------------------------------------------------------
# Facts: vi.wikipedia "Chùa Thiên Mụ" (read 2026-11-30): the octagonal Phước Duyên tower in front of the temple, 21 m,
# seven tiers, a Buddha statue on each tier, a spiral stair inside; two square houses beside the tower keep the Thiệu
# Trị stelae, two hexagonal ones keep a stele and the 1710 bell; the temple stands on the hill on the left bank of the
# Hương and faces the river; a tam quan gate behind the tower.
# OpenStreetMap (site "thienmu"): way/205795043 (the tower, height=21: its octagon, 11 m across with the platform),
# way/1494518276 and way/205794914 (the square stele houses), way/1494518277 and way/1494518278 (the hexagonal
# pavilions), way/1205452741 (the tam quan gatehouse, 11.6 × 4.6 m); the axis gate → tower runs at bearing ~165°
# (toward the river).
# Visual reference only: https://commons.wikimedia.org/wiki/Category:Thiên_Mụ_Pagoda
# Drawn, not measured: the tier heights (3.6 m tapering to 2.0 m, 18.6 m, plus a 2.4 m finial), the tier radii (3.4 m
# to 2.1 m), the platform (0.6 m) and its railing, the niches, the cornices, the pavilions' heights and roofs (the
# hexagons drawn at least 2.2 m across their corners), the gate's storey and roofs. Left out: the four trụ biểu and the
# steps down to the river (not in OSM; their places are not measured), the main hall behind the gate.
@landmark("lma_thienmu", "vn", "Quần thể Di tích Cố đô Huế", note="Chùa Thiên Mụ, Huế: the 7-tier octagonal Phước Duyên tower, stele and bell pavilions, tam quan gate",
          ao_r=3.0, night="flood", pack="lma-vn-hue")
def lma_thienmu(A, L):
    F, uv = hue_frame("thienmu", "way/205795043", 165.0)(A)
    brick = mat_add("thienmu_brick", "#b07f55", 0.9, 0.0)  # the tower's ochre-brown brick
    trim = mat_add("thienmu_cornice", "#7c6550", 0.9, 0.0)
    plaster = mat_add("hue_plaster_ochre", "#d9b56a", 0.85, 0.0)
    roofc = "tile_yin"
    # the tower: an octagonal platform with a low railing, seven tiers each with a cornice and a niche on each face
    A.add(cyl(4.9, 5.1, 0.6, 8, pi / 8), "stone_light", F @ M(0, 0.3, 0))
    for k in range(8):
        a = k * pi / 4 + pi / 8
        if k == 0:
            continue
        A.add(box(0.15, 0.7, 3.7), "stone_grey", F @ M(0, 0.95, 0, 0, a + pi / 2, 0) @ M(4.55, 0, 0))
    y, H = 0.6, [3.6, 3.0, 2.8, 2.6, 2.4, 2.2, 2.0]
    for t, h in enumerate(H):
        r = 3.4 - (3.4 - 2.1) * t / 6
        A.add(cyl(r * 0.97, r, h, 8, pi / 8), brick, F @ M(0, y + h / 2, 0), flat=True)
        # cornice: a thin projecting band, its upper face sloping back (the "mái giả" of each tier)
        A.add(lathe([(r * 0.97, y + h - 0.25), (r + 0.45, y + h - 0.1), (r + 0.45, y + h + 0.05), (r * 0.92, y + h + 0.3)], 8, pi / 8),
              trim, F, flat=True)
        ap = r * cos(pi / 8)
        for k in range(8):  # niches (the first tier's front one a door)
            a = k * pi / 4
            nh, nw = (2.2, 1.2) if t == 0 and k == 0 else (h * 0.42, 0.55 if t else 0.7)
            ny = y + (nh / 2 + 0.2 if t == 0 and k == 0 else h * 0.42)
            m = F @ M(0, 0, 0, 0, a, 0)
            A.add(box(nw, nh, 0.14), "dark_opening", m @ M(0, ny, ap * 0.985))
            A.add(cyl(nw / 2, nw / 2, 0.14, 8), "dark_opening", m @ M(0, ny + nh / 2, ap * 0.985, pi / 2, 0, 0))
        y += h + 0.3
    A.add(lathe([(1.2, y - 0.3), (0.8, y + 0.3), (0.5, y + 0.6)], 8, pi / 8), trim, F)  # the finial: a stepped cap,
    A.add(lathe([(0.45, y + 0.6), (0.55, y + 1.0), (0.3, y + 1.4), (0.18, y + 1.5)], 10), "gilt", F)  # a bronze gourd
    A.add(cyl(0.06, 0.1, 0.9, 6), "gilt", F @ M(0, y + 1.95, 0))  # and its spike
    # the forecourt: OSM footprints (stele houses square, the hexagonal pavilions), hipped yin-yang tile roofs
    for osm in ("way/1494518276", "way/205794914"):
        p = uv(way("thienmu", osm))
        xs, zs = [x for x, _ in p], [z for _, z in p]
        cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
        w = max(3.2, min(max(xs) - min(xs), max(zs) - min(zs)))
        A.add(box(w, 2.8, w), plaster, F @ M(cx, 1.4, cz))
        A.add(box(w * 0.5, 2.2, w + 0.04), "dark_opening", F @ M(cx, 1.1, cz))
        A.add(box(w * 0.3, 1.9, 0.5), "stone_grey", F @ M(cx, 1.15, cz))  # the stele inside (seen through the doors)
        hue_roof(A, roofc, w, w, 1.8, F @ M(cx, 2.8, cz), eave=0.7, lift=0.35)
    for osm in ("way/1494518277", "way/1494518278"):
        p = uv(way("thienmu", osm))
        cx, cz = sum(x for x, _ in p) / len(p), sum(z for _, z in p) / len(p)
        r = max(2.2, max(hypot(x - cx, z - cz) for x, z in p))
        A.add(cyl(r + 0.3, r + 0.3, 0.4, 6), "stone_light", F @ M(cx, 0.2, cz))
        for k in range(6):  # six red columns
            a = k * pi / 3
            A.add(cyl(0.14, 0.14, 2.6, 6), "lacquer_red", F @ M(cx + sin(a) * (r - 0.2), 1.7, cz + cos(a) * (r - 0.2)))
        A.add(cyl(r + 0.1, r + 0.1, 0.25, 6), "wood_dark", F @ M(cx, 3.1, cz))
        A.add(lathe([(r + 0.8, 3.25), (r * 0.45, 4.3), (0.12, 5.0)], 6), roofc, F @ M(cx, 0, cz))  # the hexagonal roof
        A.add(sphere(0.25, 6, 4), "gilt", F @ M(cx, 5.1, cz))
    # the tam quan behind the tower: three doors, a raised middle roof
    g = uv(way("thienmu", "way/1205452741"))
    gx, gz = sum(x for x, _ in g) / len(g), sum(z for _, z in g) / len(g)
    A.add(box(11.4, 4.2, 3.6), plaster, F @ M(gx, 2.1, gz))
    for x, w, h in ((0, 2.0, 3.0), (-3.6, 1.4, 2.4), (3.6, 1.4, 2.4)):
        for s in (1, -1):
            A.add(box(w, h, 0.1), "lacquer_red", F @ M(gx + x, h / 2, gz + s * 1.82))
    hue_roof(A, roofc, 3.6, 11.4, 1.6, F @ M(gx, 4.2, gz, 0, pi / 2, 0), eave=0.8, lift=0.35)
    A.add(box(4.2, 1.6, 3.0), plaster, F @ M(gx, 5.3, gz))
    hue_roof(A, roofc, 3.0, 4.2, 1.4, F @ M(gx, 6.1, gz, 0, pi / 2, 0), eave=0.7, lift=0.35)
