# --- Kỳ Đài (Flag Tower of the Huế Citadel, 1807) ---------------------------------------------------------------------
# Facts: Báo Sài Gòn Giải Phóng (sggp.org.vn, "Cờ Tổ quốc tung bay trên biểu tượng tiêu biểu của Di sản Huế") and
# vinwonders.com "Kỳ Đài Huế" (read 2026-11-30): three stacked truncated-pyramid terraces of brick, the lowest a little
# over 5.5 m, the middle nearly 6 m, the top over 6 m, about 17.5 m in all, standing on the bastion in the middle of the
# citadel's south-east wall in front of Ngọ Môn; two watch huts (điếm canh) on the top; the flagpole, wooden in the
# Nguyễn era, is today a 37 m pole (komoot, the highest in Việt Nam) flying a large national flag.
# OpenStreetMap: way/218427614 (the lowest terrace: the bastion's five-sided outline, 80 × 50 m) and way/531031593 (the
# middle terrace, 35 × 18 m); the axis of the citadel runs to Ngọ Môn at bearing 143.5° (the flag tower faces it out).
# Visual reference only: https://commons.wikimedia.org/wiki/Category:Flag_Tower_of_Huế
# Colours read from the photos: dark grey-brown old brick, rain-dark feet and run-off bands, lichen on the parapets,
# stone copings, the watch huts' ochre plaster, red doors and blue-green glazed tile roofs, a white steel pole.
# Drawn, not measured: the heights 5.5 / 6.0 / 6.0 m, the batter (0.6 m a side), the top terrace (the middle one less
# 4 m a side), the parapets, the arched embrasures' number and places, the watch huts' size (4 × 4 m) and places, the pole's taper and the flag
# (5 × 7.5 m, the legal 2:3). The ramps and stairs are left out.
@landmark("lma_kydai", "vn", "Quần thể Di tích Cố đô Huế", note="Kỳ Đài, Huế: three stepped brick terraces, watch huts, 37 m flagpole and flag",
          ao_r=4.0, night="flood", pack="lma-vn-hue")
def lma_kydai(A, L):
    F, uv = hue_frame("hue", "way/218427614", 143.5)(A)
    brick = mat_add("kydai_brick", "#5f574e", 0.92, 0.0, "brick")  # the old gạch vồ, grey-brown with age
    brick2 = mat_add("kydai_brick_upper", "#6b5e51", 0.92, 0.0, "brick")
    damp = mat_add("kydai_brick_damp", "#433d37", 0.95, 0.0, "brick")  # rain-dark foot and run-off below the parapets
    moss = mat_add("hue_base_moss", "#44463a", 0.95, 0.0, "moss")
    coping = mat_add("hue_coping", "#6f6a61", 0.9, 0.0, "stone")
    green = mat_add("hue_tile_thanh", "#3c7466", 0.35, 0.0, "yinyang")
    plaster = mat_add("hue_plaster_ochre", "#d9b56a", 0.85, 0.0, "plaster")
    red = mat_add("hue_lacquer_red", "#8e2a20", 0.45, 0.0, "lacquer")
    slab = mat_add("hue_court_slab", "#9c968a", 0.9, 0.0, "paving")
    opening = mat_add("hue_dark_opening", "#2b2622", 0.95, 0.0, "plain")
    pole = mat_add("kydai_pole", "#e8e8e4", 0.5, 0.3, "metal")
    t1 = uv(way("hue", "way/218427614"))
    t2 = uv(way("hue", "way/531031593"))

    def shrink(p, d):  # a convex outline moved in by d (towards its vertex mean; enough for these near-convex terraces)
        cx, cz = sum(x for x, _ in p) / len(p), sum(z for _, z in p) / len(p)
        out = []
        for x, z in p:
            r = hypot(x - cx, z - cz)
            out.append((x - (x - cx) / r * d, z - (z - cz) / r * d))
        return out

    def terrace(p, y, h, col):
        A.add(loft([[(x, y, z) for x, z in p], [(x, y + h, z) for x, z in shrink(p, 0.6)]]), col, F)
        # weathering: a rain-dark foot (0.9 m) and a darker band of run-off under the parapet, just proud of the face
        f = 0.9 / h
        A.add(loft([[(x, y - 0.01, z) for x, z in shrink(p, -0.03)],
                    [(x, y + 0.9, z) for x, z in shrink(p, 0.6 * f - 0.03)]]), damp, F)
        A.add(loft([[(x, y + h - 1.2, z) for x, z in shrink(p, 0.6 * (1 - 1.2 / h) - 0.03)],
                    [(x, y + h - 0.45, z) for x, z in shrink(p, 0.6 * (1 - 0.45 / h) - 0.03)]]), damp, F)
        top = shrink(p, 0.6)
        for i in range(len(top)):  # parapet on the edge
            (x0, z0), (x1, z1) = top[i - 1], top[i]
            ln = hypot(x1 - x0, z1 - z0)
            A.add(box(0.5, 0.9, ln), col, F @ M((x0 + x1) / 2, y + h + 0.45, (z0 + z1) / 2, 0, atan2(x1 - x0, z1 - z0), 0), bev=0.04)
            A.add(box(0.56, 0.1, ln), moss, F @ M((x0 + x1) / 2, y + h + 0.92, (z0 + z1) / 2, 0, atan2(x1 - x0, z1 - z0), 0))
        A.add(prism(shrink(top, 0.3), 0.08, y + h), slab, F)
        A.add(loft([[(x, y + h - 0.45, z) for x, z in shrink(p, 0.5)], [(x, y + h, z) for x, z in shrink(p, 0.6)]]), coping, F)
        return y + h

    def embrasures(p, y, h, every, front_only=True):
        """Arched openings (pháo xưởng / windows) along the faces that look forward (estimated places)."""
        for i in range(len(p)):
            (x0, z0), (x1, z1) = p[i - 1], p[i]
            ln = hypot(x1 - x0, z1 - z0)
            nx, nz = (z1 - z0) / ln, -(x1 - x0) / ln
            mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
            if (mx + nx) ** 2 + (mz + nz) ** 2 < mx ** 2 + mz ** 2:
                nx, nz = -nx, -nz
            if front_only and nz < 0.3:
                continue
            k = max(1, int(ln / every))
            for j in range(k):
                t = (j + 0.5) / k
                px, pz = x0 + (x1 - x0) * t + nx * 0.32, z0 + (z1 - z0) * t + nz * 0.32
                a = atan2(nx, nz)
                A.add(box(1.4, h - 0.7, 0.3), opening, F @ M(px, y + (h - 0.7) / 2, pz, 0, a, 0))
                A.add(cyl(0.7, 0.7, 0.3, 10), opening, F @ M(px, y + h - 0.7, pz, 0, a, 0) @ M(0, 0, 0, pi / 2, 0, 0))

    y = terrace(t1, 0.0, 5.5, brick)
    embrasures(t1, 1.0, 2.6, 9.0)
    y = terrace(t2, y, 6.0, brick2)
    embrasures(t2, 5.5 + 1.6, 2.4, 5.0)
    t3 = shrink(t2, 4.0)
    y = terrace(t3, y, 6.0, brick2)
    cx, cz = sum(x for x, _ in t3) / 4, sum(z for _, z in t3) / 4
    # two watch huts flanking the pole
    ax = [(x1 - x0, z1 - z0) for (x0, z0), (x1, z1) in zip(t3, t3[1:] + t3[:1])]
    lng = max(ax, key=lambda d: hypot(*d))
    ux, uz = lng[0] / hypot(*lng), lng[1] / hypot(*lng)
    ry = atan2(ux, uz)
    for s in (1, -1):
        hx, hz = cx + s * ux * 8.0, cz + s * uz * 8.0
        A.add(box(4.0, 2.6, 4.0), plaster, F @ M(hx, y + 1.3, hz, 0, ry, 0))
        A.add(box(1.0, 1.8, 4.1), red, F @ M(hx, y + 1.0, hz, 0, ry, 0))
        hue_roof(A, green, 4.0, 4.0, 1.5, F @ M(hx, y + 2.6, hz, 0, ry, 0), eave=0.6, lift=0.3,
                 ridge=mat_add("hue_ridge_thanh", "#2f5a50", 0.4, 0.0, "plain"))
    # the flagpole (37 m, tapering) with a gilt cap, and the flag flying along the terraces' long side
    P = 37.0
    A.add(cyl(0.9, 0.9, 0.6, 12), coping, F @ M(cx, y + 0.3, cz))
    A.add(cyl(0.18, 0.38, P, 12), pole, F @ M(cx, y + P / 2, cz))
    A.add(sphere(0.35), "gold", F @ M(cx, y + P + 0.3, cz))
    fw, fh = 7.5, 5.0
    top = y + P - 0.5 - fh / 2
    R = F @ M(cx, 0, cz, 0, ry - pi / 2, 0)
    A.add(box(fw, fh, 0.06), "flag_red", R @ M(fw / 2 + 0.3, top, 0))
    Pt = [(fw / 2 + 0.3 + (1.25 if k % 2 == 0 else 0.48) * sin(k * pi / 5), top + (1.25 if k % 2 == 0 else 0.48) * cos(k * pi / 5))
          for k in range(10)]
    for side in (1, -1):  # the yellow star on both faces (a pentagon and five points)
        z0, z1 = side * 0.04, side * 0.08
        for pc in [[Pt[k] for k in (1, 3, 5, 7, 9)]] + [[Pt[(k - 1) % 10], Pt[k], Pt[(k + 1) % 10]] for k in (0, 2, 4, 6, 8)]:
            A.add(loft([[(x, yy, z0) for x, yy in pc], [(x, yy, z1) for x, yy in pc]]), "flag_yellow", R)
