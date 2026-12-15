# Tier-A landmark models of the TP. Hồ Chí Minh scene (executed by vnkit_lm.py; see its docstring for the frame).
# (its helpers, shared by every scene's models: tools/blender/lm/_shared.py)


# --- Dinh Độc Lập (Independence Palace, Ngô Viết Thụ, 1962–1966) ------------------------------------------------------
# Facts: vi.wikipedia "Dinh Độc Lập" (read 2026-11-30): 26 m tall (also Wikidata Q933384 P2048); 4,500 m² on the ground;
# 3 main floors, 2 mezzanines, a ground floor and a roof terrace where helicopters land; the facade dressed in stone
# "bamboo-node" screens after the bamboo blinds of Vietnamese houses; semicircular lotus ponds both sides of the steps
# to the main hall. The outline is OpenStreetMap way 39598493. Drawn, not measured: the storey heights (the 26 m shared
# over a 1.5 m terrace, a 6 m ground floor, three 5.5 m storeys and the roof pavilion), the screens' 1.3 m bays and
# nodes, the setbacks, the ponds' radius (8 m) and the helipad's circle (16 m).
@landmark("lma_dinhdoclap", "hcm", "Q933384", note="Independence Palace: stone bamboo-node screens, slab floors, roof terrace",
          ao_r=4.0, night="flood")
def lma_dinhdoclap(A, L):
    stone = mat_add("ddl_stone", "#e6e2d6", 0.8, 0.0)  # the screens and slabs (light grey-white stone)
    wall = mat_add("ddl_wall", "#cfc8b6", 0.85, 0.0)
    out = ring(L)  # the OSM outline, map frame around the place's centroid
    A.add_trim(prism(to3(offset(out, 2.0)), 1.5, 0.0), "stone_light", "stone_plinth")  # the terrace it stands on
    core = offset(out, -1.2)
    A.add_trim(prism(to3(core), 22.5, 1.5), wall, "plaster")  # the walls behind the screens
    A.add(prism(to3(offset(core, 0.05)), 5.4, 1.5), "glass_dark")  # the glazed ground floor behind its columns
    slabs = (7.5, 13.0, 18.5, 24.0)
    for y in slabs:  # each floor a thin slab projecting past the screens
        A.add_trim(prism(to3(offset(out, 1.0)), 0.45, y - 0.45), stone, "stone_cornice")
    # ground-floor window mullions along core + bamboo-node screens (floors 1–3)
    for i in range(len(core)):
        (cx0, cy0), (cx1, cy1) = core[i - 1], core[i]
        cln = hypot(cx1 - cx0, cy1 - cy0)
        if cln >= 3:
            ang = atan2(cy1 - cy0, cx1 - cx0)
            nm = max(1, round(cln / 2.6))
            for j in range(1, nm):
                t = j / nm
                A.add(box(0.10, 5.4, 0.22), stone, M(cx0 + (cx1 - cx0) * t, 1.5 + 2.7, -(cy0 + (cy1 - cy0) * t), 0, ang, 0))
    for i in range(len(out)):
        (x0, y0), (x1, y1) = out[i - 1], out[i]
        ln = hypot(x1 - x0, y1 - y0)
        if ln < 3:
            continue
        ux, uy = (x1 - x0) / ln, (y1 - y0) / ln
        k = max(1, round(ln / 1.3))
        for j in range(k + 1):
            t = j / k
            px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            A.add_trim(box(0.28, 16.0, 0.28), stone, "stone", M(px, 7.5 + 8.0, -py))
        for y in [7.5 + 0.55 + q * 1.1 for q in range(15)]:
            if any(abs(y - s) < 0.5 for s in slabs):
                continue
            A.add_trim(box(ln, 0.16, 0.34), stone, "stone", M((x0 + x1) / 2, y, -(y0 + y1) / 2, 0, atan2(uy, ux), 0))
    for x, y in out:  # ground-floor columns at the corners of the outline
        A.add_trim(box(0.7, 6.0, 0.7), stone, "stone", M(x, 1.5 + 3.0, -y))
    # the roof terrace: a parapet, a pavilion in the middle and the helipad's circle
    A.add_trim(prism(to3(offset(out, 1.0)), 0.9, 24.0), stone, "stone")
    A.add(prism(to3(offset(out, 0.6)), 0.1, 24.0), "concrete")
    ax = radians(L["axis"][0])
    a2, b2 = L["axis"][1] * 0.22, L["axis"][2] * 0.16
    A.add_trim(box(a2, 2.0, b2), wall, "plaster", M(0, 25.0, 0, 0, -ax + pi / 2, 0))
    A.add_trim(box(a2 + 1.2, 0.3, b2 + 1.2), stone, "stone_cornice", M(0, 26.0 - 0.15, 0, 0, -ax + pi / 2, 0))
    hx, hz = sin(ax) * L["axis"][1] * 0.28, -cos(ax) * L["axis"][1] * 0.28
    A.add(cyl(8.0, 8.0, 0.06, 48), "white", M(hx, 24.13, hz))
    A.add(cyl(7.4, 7.4, 0.08, 48), "concrete", M(hx, 24.14, hz))
    # NE ceremonial entrance (facing Nam Kỳ Khởi Nghĩa x Lê Duẩn): projecting porte-cochère canopy, steps, crescent lotus pools & roof flagpole
    pond_water = mat_add("ddl_water", "#246e7d", 0.18, 0.05)
    flag_red = mat_add("ddl_flag_red", "#da251d", 0.72, 0.0)
    flag_gold = mat_add("ddl_flag_gold", "#ffdd00", 0.55, 0.0)
    # Outward NE front wall vector (from edge #12 -> #14 mid at +19.2,+21.2 map toward Nam Kỳ Khởi Nghĩa x Lê Duẩn)
    _wx, _wy = -12.2 - 50.9, 50.1 - (-8.0)
    _wl = hypot(_wx, _wy) or 1.0
    tx, ty = _wx / _wl, _wy / _wl
    nf_x, nf_y = ty, -tx
    fx0, fy0 = 19.2, 21.2  # midpoint on front wall `out`
    # Stepped ceremonial landing & projecting cantilevered canopy kept inside the 2.0 m terrace envelope
    for si, (sw, sd, sy0, sh) in enumerate(((18.0, 1.95, 0.0, 0.38), (16.4, 1.65, 0.38, 0.38), (14.8, 1.35, 0.76, 0.38), (13.4, 1.05, 1.14, 0.38))):
        step_p = [
            (fx0 - tx * sw * 0.5 - nf_x * 1.4, fy0 - ty * sw * 0.5 - nf_y * 1.4),
            (fx0 + tx * sw * 0.5 - nf_x * 1.4, fy0 + ty * sw * 0.5 - nf_y * 1.4),
            (fx0 + tx * sw * 0.5 + nf_x * sd, fy0 + ty * sw * 0.5 + nf_y * sd),
            (fx0 - tx * sw * 0.5 + nf_x * sd, fy0 - ty * sw * 0.5 + nf_y * sd),
        ]
        A.add_trim(prism(to3(step_p), sh, sy0), stone, "stone")
    canopy_p = [
        (fx0 - tx * 8.4 - nf_x * 1.5, fy0 - ty * 8.4 - nf_y * 1.5),
        (fx0 + tx * 8.4 - nf_x * 1.5, fy0 + ty * 8.4 - nf_y * 1.5),
        (fx0 + tx * 8.4 + nf_x * 1.9, fy0 + ty * 8.4 + nf_y * 1.9),
        (fx0 - tx * 8.4 + nf_x * 1.9, fy0 - ty * 8.4 + nf_y * 1.9),
    ]
    A.add_trim(prism(to3(canopy_p), 0.55, 6.95), stone, "stone_cornice")
    for s_off in (-7.2, 7.2):
        px, py = fx0 + tx * s_off + nf_x * 1.1, fy0 + ty * s_off + nf_y * 1.1
        A.add_trim(box(0.55, 5.45, 0.55), stone, "stone", M(px, 1.5 + 2.725, -py))
    # Flanking terrace lotus pools along NE wings (strictly within the 2.0 m terrace apron)
    for s_side in (-1, 1):
        pcx = fx0 + tx * (s_side * 22.0) + nf_x * 0.9
        pcy = fy0 + ty * (s_side * 22.0) + nf_y * 0.9
        rim_p = [
            (pcx - tx * 5.2 - nf_x * 1.2, pcy - ty * 5.2 - nf_y * 1.2),
            (pcx + tx * 5.2 - nf_x * 1.2, pcy + ty * 5.2 - nf_y * 1.2),
            (pcx + tx * 4.6 + nf_x * 0.9, pcy + ty * 4.6 + nf_y * 0.9),
            (pcx - tx * 4.6 + nf_x * 0.9, pcy - ty * 4.6 + nf_y * 0.9),
        ]
        A.add_trim(prism(to3(rim_p), 0.34, 1.50), stone, "stone")
        wat_p = offset(rim_p, -0.35)
        A.add(prism(to3(wat_p), 0.08, 1.72), pond_water)
    # White ceremonial rooftop flagpole + Vietnamese red/gold flag above NE front terrace
    fpx, fpy = fx0 - nf_x * 1.5, fy0 - nf_y * 1.5
    A.add(cyl(0.45, 0.55, 0.35, 16), "concrete", M(fpx, 24.28, -fpy))
    A.add(cyl(0.06, 0.11, 9.5, 10), "white", M(fpx, 24.45 + 4.75, -fpy))
    flag_poly = [
        (fpx, fpy),
        (fpx + tx * 2.7, fpy + ty * 2.7),
        (fpx + tx * 2.7 + nf_x * 0.12, fpy + ty * 2.7 + nf_y * 0.12),
        (fpx + nf_x * 0.12, fpy + nf_y * 0.12),
    ]
    A.add(prism(to3(flag_poly), 1.8, 31.8), flag_red)
    star_poly = [
        (fpx + tx * 1.15 - nf_x * 0.03, fpy + ty * 1.15 - nf_y * 0.03),
        (fpx + tx * 1.55 - nf_x * 0.03, fpy + ty * 1.55 - nf_y * 0.03),
        (fpx + tx * 1.55 + nf_x * 0.15, fpy + ty * 1.55 + nf_y * 0.15),
        (fpx + tx * 1.15 + nf_x * 0.15, fpy + ty * 1.15 + nf_y * 0.15),
    ]
    A.add(prism(to3(star_poly), 0.42, 32.49), flag_gold)
