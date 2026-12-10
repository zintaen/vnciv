# Lăng Chủ tịch Hồ Chí Minh (Ho Chi Minh Mausoleum, Ba Đình, 1973–1975) — tier-A model (executed by vnkit_lm.py).
# Treated with restraint: only the real building's forms, no added ornament.
# Facts: vi.wikipedia "Lăng Chủ tịch Hồ Chí Minh" (read 2026-11-30) and Wikidata Q874234: 21.6 m tall, 41.2 m wide, three
# parts — a stepped base (tam cấp), the middle with the colonnade of square granite columns round the hall, and a stepped
# roof; dressed in grey granite; the words "CHỦ TỊCH HỒ-CHÍ-MINH" in dark red stone on the front at the top; it faces
# east onto Ba Đình square; two reviewing stands of 65 m, north and south. OpenStreetMap measures the rest: the outline
# way 37625751 (41.3 × 36.4 m, 7.8 m, colour #989993), building:part ways 1092549150 (to 9.4 m), 1092549154 (to 10.4 m),
# 1092944281 (the hall, colour #9d7261, to 18.25 m), the 20 columns 1092944261–280 (#d0ccbb, to 18.25 m), the roof
# 1092549151 (18.25–20.5 m), 1092549152 (20.5–20.9 m), 1092549153 (to 21.6 m); the stands ways 697161892 / 697161893
# with parts 1092549155 / 156 (seating, skillion 5.2 m, roof:height 3.4) and 1092549157 / 158 (5.2 m).
# Visual reference only: https://commons.wikimedia.org/wiki/File:Ho_Chi_Minh_Mausoleum_from_the_front.JPG
# Drawn, not measured: the base's three setbacks (0.6 m each at 2.6 / 5.2 m), the front's stepped tiers, the entrance
# (3.2 × 2.5 m), the inscription as a plain dark-red panel (15 × 1.1 m; no lettering), the stands' 8 tiers.
@landmark("lma_lang_hcm", "vn", "Q874234", note="Ho Chi Minh Mausoleum: grey granite base, square colonnade, stepped roof, stands",
          ao_r=4.0, night="flood", pack="lma-vn-hanoi")
def lma_lang_hcm(A, L):
    grey = mat_add("lang_granite", "#989993", 0.5, 0.0, "stone")  # OSM building:colour; dressed grey granite
    colm = mat_add("lang_column", "#bdb9aa", 0.45, 0.0, "stone")  # OSM #d0ccbb, the columns' paler granite
    hallc = mat_add("lang_hall_red", "#8a6152", 0.3, 0.0, "stone")  # OSM #9d7261: the polished red stone behind them
    script = mat_add("lang_inscription", "#6e2a22", 0.3, 0.0, "stone")  # đá đỏ (Cao Bằng)
    standw = mat_add("lang_stand_wall", "#7f817c", 0.55, 0.0, "stone")
    seatc = mat_add("lang_stand_seat", "#a4a49c", 0.6, 0.0, "stone")
    pave = mat_add("lang_paving", "#a7a49a", 0.75, 0.0, "paving")
    S = "badinh"
    c = anchor(A, S, "way/37625751")
    A.front = radians(101.4)  # the east face's normal (its edge 1092549150 runs 11.4° off north)
    F = frame(A.front)

    def bx(osm, y0, y1, col, shrink=0.0):
        x, z, w, l = lbox(F, rel(way(S, osm), c))
        A.add(box(w - shrink, y1 - y0, l - shrink), col, F @ M(x, (y0 + y1) / 2, z), bev=0.05)
        return x, z, w, l

    # --- the base: the outline (a rear block and the full-width front), stepped back twice, 7.8 m
    out = [tolocal(F, p) for p in rel(way(S, "way/37625751"), c)]
    xs, zs = [p[0] for p in out], [p[1] for p in out]
    fz = max(zs)  # the front line
    wing = [p for p in out if p[1] > fz - 9.0]
    x0, x1 = min(p[0] for p in out if p[1] < fz - 9.0), max(p[0] for p in out if p[1] < fz - 9.0)
    z0 = min(zs)
    wz = min(p[1] for p in wing)  # where the front part starts (~8.4 m deep)
    for k, (ya, yb) in enumerate(((0.0, 2.6), (2.6, 5.2), (5.2, 7.8))):
        d = 0.6 * k
        A.add(box(x1 - x0 - 2 * d, yb - ya, wz - z0 - 2 * d + 0.6), grey, F @ M((x0 + x1) / 2, (ya + yb) / 2, (z0 + wz) / 2 + 0.3))
        A.add(box(x1 - x0 - 2 * d + 0.3, 0.18, wz - z0 - 2 * d + 0.9), grey, F @ M((x0 + x1) / 2, yb - 0.09, (z0 + wz) / 2 + 0.3))
    # the front: three tiers stepping down to the square, full width (41.3 m)
    fx0, fx1 = min(xs), max(xs)
    dz = (fz - wz) / 3
    for k, h in enumerate((7.8, 5.2, 2.6)):
        za = wz + dz * k
        A.add(box(fx1 - fx0, h, dz + 0.02), grey, F @ M((fx0 + fx1) / 2, h / 2, za + dz / 2))
        A.add(box(fx1 - fx0 + 0.3, 0.2, dz + 0.3), grey, F @ M((fx0 + fx1) / 2, h - 0.1, za + dz / 2))
    A.add(box(fx1 - fx0, 1.1, 0.4), grey, F @ M((fx0 + fx1) / 2, 7.8 + 0.55, wz + 0.2))  # the rostrum's parapet
    # the entrance at the middle of the front, in a recess through the low tiers
    cx = (fx0 + fx1) / 2
    A.add(box(4.0, 2.5, dz + 0.1), "dark_opening", F @ M(cx, 1.25, fz - dz / 2))  # a passage through the low tier
    recessed_rect(A, F @ M(cx, 0, fz - dz), 0, 0.0, 3.2, 2.5, "dark_opening", grey, d=0.20, fw=0.24, sill=False)
    # the granite-paved forecourt between the front and the square's lawns (12 m deep, the front's width)
    A.add(box(fx1 - fx0 + 8.0, 0.04, 12.0), pave, F @ M((fx0 + fx1) / 2, 0.02, fz + 6.0))
    # --- the two narrower steps above the base (OSM parts to 9.4 m and 10.4 m)
    bx("way/1092549150", 7.8, 9.4, grey)
    bx("way/1092549154", 9.4, 10.4, grey)
    # --- the hall and the colonnade (10.4–18.25 m)
    bx("way/1092944281", 10.4, 18.25, hallc)
    hx, hz, hw, hl = lbox(F, rel(way(S, "way/1092944281"), c))
    recessed_rect(A, F @ M(hx, 0, hz + hl / 2), 0, 10.4, 3.0, 4.2, "dark_opening", grey, d=0.22, fw=0.28, sill=False)
    for w in SITES[S]["ways"]:
        if w["osm"].startswith("way/10929442") and w["osm"] != "way/1092944281" and w["tags"].get("height") == "18.25":
            x, z, cw, cl = lbox(F, rel(way(S, w["osm"]), c))
            A.add(box(1.35, 7.85, 1.35), colm, F @ M(x, 10.4 + 7.85 / 2, z), bev=0.04)
    # --- the stepped roof (18.25–21.6 m) and the inscription panel on its front face
    rx, rz, rw, rl = bx("way/1092549151", 18.25, 20.5, grey)
    bx("way/1092549152", 20.5, 20.9, grey)
    bx("way/1092549153", 20.9, 21.6, grey)
    A.add(box(15.0, 1.1, 0.08), script, F @ M(rx, 19.35, rz + rl / 2 + 0.03))
    # --- the reviewing stands, north and south: a back wall block and stepped seating falling toward the square
    for back, seat in (("way/1092549158", "way/1092549155"), ("way/1092549157", "way/1092549156")):
        bx(back, 0.0, 5.2, standw)
        x, z, w, l = lbox(F, rel(way(S, seat), c))
        n = 8
        for i in range(n):
            t = i / n
            h = 5.2 - 3.4 * t  # the skillion from 5.2 m at the back to 1.8 m at the front
            A.add(box(w, h, l / n + 0.02), grey, F @ M(x, h / 2, z - l / 2 + l * (t + 0.5 / n)))
            A.add(box(w + 0.1, 0.12, l / n * 0.55), seatc, F @ M(x, h + 0.06, z - l / 2 + l * (t + 0.3 / n)))
