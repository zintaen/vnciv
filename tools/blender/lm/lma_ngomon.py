# --- Ngọ Môn (Meridian Gate of the Huế Imperial City, 1833) -------------------------------------------------------------
# Facts: vi.wikipedia "Ngọ Môn (hoàng thành Huế)" (read 2026-11-30): a U-shaped base of brick and stone ("khối xây hình
# chữ U") rising a little over 5 m, 57.96 m along the bottom, wings 27.50 m long, ~1,400 m²; five passages: Ngọ Môn in
# the middle (13.3 × 8.2 thước high × wide) with Tả / Hữu Giáp môn beside it (12.45 × 6.3), flat-topped on bronze beams,
# and Tả / Hữu Dịch môn in the wings (7.6 × 6.3, the passage turning inside the wing); on it Lầu Ngũ Phụng on a 1.14 m
# platform, two storeys, 100 lim-wood columns lacquered red, nine roofs (five main, four lesser) — the middle one in
# yellow glazed tiles (hoàng lưu ly), the other eight in blue-green ones (thanh lưu ly); under 15 m in all.
# OpenStreetMap: way/172657562 (the base, 56 × 25 m: shape and place) and way/536536844 (Lầu Ngũ Phụng's outline: the
# central hall, the side halls and the wing pavilions); the U opens south-east (bearing 143.5°, toward Kỳ Đài).
# Visual reference only: https://commons.wikimedia.org/wiki/Category:Ngọ_Môn
# Colours read from the photos: the base's dark weathered stone and brick blocks with a rain-dark foot and lichen under
# the coping; the pavilion's red-lacquered columns and lattice, the middle roofs' yellow and the others' blue-green
# glazed âm-dương tiles, plastered ridges with curled ends, a gourd on the lesser roofs and two dragons facing the sun on
# the top roof (simple forms); the stone esplanade in front.
# Drawn, not measured: the base 5.2 m; the gates' metres (1 thước = 0.424 m for the widths, heights scaled to fit the
# base), the plaque, the parapet; the nine roofs' split of the OSM outline, the storey heights (2.8 m and 2.0 m, to stay under 15 m), the
# roof heights and the column grid (~2.8 m bays). The two stairs at the back are left out.
@landmark("lma_ngomon", "vn", "Quần thể Di tích Cố đô Huế", note="Ngọ Môn, Huế: U-shaped gate base with five passages, Lầu Ngũ Phụng with nine glazed roofs",
          ao_r=4.0, night="flood", pack="lma-vn-hue")
def lma_ngomon(A, L):
    F, uv = hue_frame("hue", "way/172657562", 143.5)(A)
    base_c = mat_add("hue_base_stone", "#4f4b45", 0.92, 0.0, "stone")  # weathered đá thanh and gạch vồ blocks
    damp = mat_add("hue_base_damp", "#383531", 0.95, 0.0, "stone")  # the rain-dark lower course
    mossy = mat_add("hue_base_moss", "#44463a", 0.95, 0.0, "moss")  # lichen under the coping
    coping = mat_add("hue_coping", "#6f6a61", 0.9, 0.0, "stone")
    plaster = mat_add("hue_plaster_ochre", "#d9b56a", 0.85, 0.0, "plaster")
    yellow = mat_add("hue_tile_hoang", "#c98f1e", 0.35, 0.0, "yinyang")  # hoàng lưu ly (glazed yellow)
    green = mat_add("hue_tile_thanh", "#3c7466", 0.35, 0.0, "yinyang")  # thanh lưu ly (glazed blue-green)
    red = mat_add("hue_lacquer_red", "#8e2a20", 0.45, 0.0, "lacquer")
    lattice = mat_add("hue_lattice", "#6e2a1e", 0.6, 0.0, "wood")
    wood = mat_add("hue_wood_dark", "#4a3427", 0.75, 0.0, "wood")
    gilt = mat_add("hue_gilt", "#b8913c", 0.35, 0.8, "gilt")
    ridge_g = mat_add("hue_ridge_thanh", "#2f5a50", 0.4, 0.0, "plain")  # glazed ridge tiles, darker than the slope
    ridge_y = mat_add("hue_ridge_hoang", "#a8741a", 0.4, 0.0, "plain")
    slab = mat_add("hue_court_slab", "#9c968a", 0.9, 0.0, "paving")
    opening = mat_add("hue_dark_opening", "#2b2622", 0.95, 0.0, "plain")
    out = uv(way("hue", "way/172657562"))
    H = 5.2
    A.add(prism(out, H), base_c, F)
    A.add(prism(offset(out, 0.03), 1.1, -0.02), damp, F)  # (offset(): lm_hcm.py's outline offset)
    A.add(prism(offset(out, 0.03), 0.5, H - 0.55), mossy, F)
    A.add(prism(out, 0.35, H), coping, F)  # the coping
    # the esplanade in front (stone slabs) and the paved court behind
    zf0 = max(z for _, z in out)
    A.add(box(70.0, 0.12, 24.0), slab, F @ M(0, 0.06, zf0 + 12.0))
    # a low parapet round the edge of the top (per edge, 0.35 m in)
    for i in range(len(out)):
        (x0, z0), (x1, z1) = out[i - 1], out[i]
        ln = hypot(x1 - x0, z1 - z0)
        if ln < 0.5:
            continue
        a = atan2(x1 - x0, z1 - z0)
        nx, nz = (z1 - z0) / ln * 0.35, -(x1 - x0) / ln * 0.35
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        inside = sum(x for x, _ in out) / len(out), sum(z for _, z in out) / len(out)
        if (cx + nx - inside[0]) ** 2 + (cz + nz - inside[1]) ** 2 > (cx - inside[0]) ** 2 + (cz - inside[1]) ** 2:
            nx, nz = -nx, -nz
        A.add(box(0.45, 0.8, ln), base_c, F @ M(cx + nx, H + 0.35 + 0.4, cz + nz, 0, a, 0))
    # the five passages: three flat-topped in the middle front (z = 4.5), two arched on the wings' fronts
    zf = max(z for x, z in out if abs(x) < 10)
    for x, w, h in ((0.0, 3.5, 4.4), (-6.5, 2.7, 4.1), (6.5, 2.7, 4.1)):
        A.add(box(w, h, 0.3), opening, F @ M(x, h / 2, zf + 0.05))
        A.add(box(w + 0.8, 0.35, 0.36), coping, F @ M(x, h + 0.2, zf + 0.06))  # the lintel (bronze beams behind)
    A.add(box(3.0, 0.75, 0.2), opening, F @ M(0, 4.85, zf + 0.12))  # the plaque 午門
    A.add(box(2.6, 0.5, 0.22), gilt, F @ M(0, 4.85, zf + 0.14))
    for sx in (1, -1):
        wing = [(x, z) for x, z in out if sx * x > 12]
        zw = max(z for _, z in wing)
        xw = sum(x for x, z in wing if z > zw - 1) / max(1, sum(1 for _, z in wing if z > zw - 1))
        A.add(box(2.7, 2.0, 0.3), opening, F @ M(xw, 1.0, zw + 0.05))
        A.add(cyl(1.35, 1.35, 0.3, 12), opening, F @ M(xw, 2.0, zw + 0.05, pi / 2, 0, 0))
    # Lầu Ngũ Phụng: platform, then nine roofed parts (centre: 2 storeys, yellow; eight green)
    y0 = H + 0.35
    lau = uv(way("hue", "way/536536844"))
    A.add(prism(lau, 1.14, y0), coping, F)
    y1 = y0 + 1.14
    xs = sorted(x for x, _ in lau)
    zs = sorted(z for _, z in lau)
    zb, zfront = zs[0], zs[-1]  # back of the centre hall, front of the wing pavilions
    xc = (xs[0] + xs[-1]) / 2
    W2 = (xs[-1] - xs[0]) / 2  # half the width (~23.3 m)
    zm = zb + 12.5  # the back bar's front edge (OSM: ~12.5 m deep at the centre)

    def hall(cx, cz, w, l, h, roof, rh, cols=True, upper=None):
        """Columns (red) round a w × l hall h tall, a lattice wall set back, its roof; upper = (w, l, h, roof h) of a
        second storey with the lower roof as its skirt."""
        A.add(box(w - 1.4, h, l - 1.4), lattice, F @ M(cx, y1 + h / 2, cz))
        A.add(box(w - 1.2, 0.25, l - 1.2), gilt, F @ M(cx, y1 + h - 0.3, cz))
        if cols:
            nx, nz = max(2, round(w / 2.8)), max(2, round(l / 2.8))
            for i in range(nx + 1):
                for j in range(nz + 1):
                    if 0 < i < nx and 0 < j < nz:
                        continue
                    A.add(cyl(0.3, 0.32, 0.3, 8), coping, F @ M(cx - w / 2 + 0.3 + (w - 0.6) * i / nx, y1 + 0.15, cz - l / 2 + 0.3 + (l - 0.6) * j / nz))
                    A.add(cyl(0.2, 0.2, h, 8), red, F @ M(cx - w / 2 + 0.3 + (w - 0.6) * i / nx, y1 + h / 2, cz - l / 2 + 0.3 + (l - 0.6) * j / nz))
        A.add(box(w + 0.2, 0.35, l + 0.2), wood, F @ M(cx, y1 + h + 0.15, cz))
        yr = y1 + h + 0.3
        rw, rl, ry = (w, l, 0) if l >= w else (l, w, pi / 2)  # (the ridge runs along the roof's z)
        hue_roof(A, roof, rw, rl, rh, F @ M(cx, yr, cz, 0, ry, 0), eave=1.0, ridge=ridge_y if roof == yellow else ridge_g,
                 orn=None if upper else "gourd")
        if upper:
            uw, ul, uh, urh = upper
            yu = yr + rh * 0.45
            A.add(box(uw, uh, ul), lattice, F @ M(cx, yu + uh / 2, cz))
            for i in range(-2, 3):  # the upper storey's lattice windows
                A.add(box(uw * 0.15, uh * 0.5, 0.1), wood, F @ M(cx + i * uw / 5, yu + uh * 0.5, cz + ul / 2 + 0.03))
                A.add(box(uw * 0.15, uh * 0.5, 0.1), wood, F @ M(cx + i * uw / 5, yu + uh * 0.5, cz - ul / 2 - 0.03))
            A.add(box(uw + 0.3, 0.3, ul + 0.3), wood, F @ M(cx, yu + uh + 0.15, cz))
            rw, rl, ry = (uw, ul, 0) if ul >= uw else (ul, uw, pi / 2)
            hue_roof(A, roof, rw, rl, urh, F @ M(cx, yu + uh + 0.3, cz, 0, ry, 0), eave=0.9, lift=0.5,
                     ridge=ridge_y if roof == yellow else ridge_g, orn="dragons")

    # centre hall (main, yellow, two storeys)
    cw, cl = 23.0, zm - zb
    hall(xc, (zb + zm) / 2, cw, cl, 2.8, yellow, 1.6, upper=(cw * 0.62, cl * 0.62, 2.0, 1.8))
    for sx in (1, -1):
        # lesser: the link between the centre and the corner pavilion
        hall(xc + sx * 12.8, zm - 3.3, 2.6, 6.0, 2.5, green, 1.4)
        # main: the corner pavilion over the end of the back bar
        hall(xc + sx * (W2 - 4.7), zm - 2.6, 9.4, 8.0, 2.8, green, 2.0)
        # lesser: the link along the wing; main: the wing's front pavilion
        hall(xc + sx * (W2 - 4.7), zm + 3.2, 6.5, 3.6, 2.5, green, 1.4)
        hall(xc + sx * (W2 - 4.7), (zm + 5.0 + zfront) / 2, 9.0, zfront - zm - 5.0, 2.8, green, 2.0)
