# --- Chùa Dơi (Mahatup Pagoda / Chùa Mã Tộc, Sóc Trăng, 1569) -------------------------------------------------------
# Measured: Wikidata Q10748406, OpenStreetMap way/669125230 (main Khmer Preah Vihear building inside Chùa Mahatup /
# Chùa Dơi compound way/669125218; 29.7 × 28.8 m at axis 163.3°, front ENE 73.3°, road 60.5 m, water 80.4 m).
# Modelled Preah Vihear (Chính điện) + colonnade terrace + 4 corner Khmer chedi stupas on way/669125230.
# Visual & architectural features (Khmer Theravada style): 3-tier carved stone terrace with Naga stair balustrades,
# red-ochre/cream walls with golden stucco reliefs (highland:phu_dieu_khmer), tapered colonnade pillars with gilded
# Garuda brackets (heritage:son_thep_vang), triple overlapping stepped Khmer saddle roofs (highland:ngoi_khmer) with
# upturned golden Chofa horn finials & rising central multi-tier Prasat tower spire.
from math import radians, sin, cos


def _gable(w, l, h):
    return gable(w, l, h, y0=-h / 2)

def _mansard(w0, l0, h, w1, l1):
    return loft([
        [(-w0/2, -h/2, -l0/2), (w0/2, -h/2, -l0/2), (w0/2, -h/2, l0/2), (-w0/2, -h/2, l0/2)],
        [(-w1/2,  h/2, -l1/2), (w1/2,  h/2, -l1/2), (w1/2,  h/2, l1/2), (-w1/2,  h/2, l1/2)],
    ])


@landmark("lma_chuakhmer", "vn", "Q10748406",
          note="Chùa Dơi (Mahatup Pagoda): Khmer Theravada vihara, Naga stairs, triple-tier roof, corner chedi stupas",
          ao_r=3.5, night="flood", pack="lma-vn-soctrang")
def lma_chuakhmer(A, L):
    c = anchor(A, "chuadoi", "way/669125230")
    out = rel(way("chuadoi", "way/669125230"), c)
    BEAR = radians(73.3)
    F = frame(BEAR)
    A.front = BEAR

    stone = mat_add("kh_stone", "#cbc5b8", 0.85, 0.0, "stone")       # terrace stone base (be_da_cham tint)
    sand = mat_add("kh_sand", "#d8d1c2", 0.82, 0.0, "stone")         # sa_thach_cham light sandstone tint
    wall_c = mat_add("kh_wall", "#f2dfae", 0.80, 0.0, "plaster")     # golden-cream stucco walls
    relief = mat_add("kh_relief", "#f5e8c8", 0.58, 0.2, "gilt")      # bright tint for highland:phu_dieu_khmer
    gold = mat_add("kh_gold", "#edd178", 0.30, 0.82, "gilt")         # gilded Chofa finials & Buddha / prasat
    roof_c = mat_add("kh_roof", "#f0e2d0", 0.45, 0.0, "tiles")       # bright tint for highland:ngoi_khmer
    shutter = mat_add("kh_shut", "#dce6d8", 0.62, 0.0, "wood")       # cua_chop_xanh bright tint
    wood_d = mat_add("kh_wood", "#784c34", 0.72, 0.0, "wood")        # teak doors
    pave = mat_add("kh_pave", "#d2c8b8", 0.88, 0.0, "paving")        # sandstone terrace paving
    lamp_c = mat_add("kh_lamp", "#ffe49e", 0.25, 0.0, "glass")

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="highland", tile=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile)

    # --- Stepped Stone Foundation Terrace & Courtyard Apron (exact OSM way/669125230 footprint) ---
    A.add_trim(prism(to3(out), 0.16, 0.0), pave, "sa_thach_cham", sheet="highland")
    # Tier 1 & Tier 2 stepped podium (y = 0 -> 1.85 m)
    add_t(box(26.8, 0.90, 24.4), stone, "be_da_cham", M(0, 0.45, 0), sheet="heritage")
    add_t(box(24.6, 0.95, 22.0), relief, "phu_dieu_khmer_band", M(0, 1.375, 0), sheet="highland")
    add_t(box(24.2, 0.15, 21.6), sand, "sa_thach_cham", M(0, 1.88, 0), sheet="highland")
    H0 = 1.95

    # Ceremonial East/West staircases (+Z front and -Z rear) with sculpted multi-headed Naga balustrades
    for sz in (-1.0, 1.0):
        for s in range(6):
            sy = 0.15 + s * 0.30
            add_t(box(4.8, 0.30, 0.65), stone, "be_da_cham", M(0, sy, sz * (12.8 - s * 0.48)), sheet="heritage")
        # Pair of Naga side walls + 7-headed Naga fan hoods at foot
        for sx in (-2.55, 2.55):
            add_t(box(0.45, 0.85, 3.2), relief, "phu_dieu_khmer", M(sx, 0.85, sz * 11.7), sheet="highland")
            add_t(cyl(0.75, 0.75, 0.25, 10), gold, "son_thep_vang", M(sx, 1.15, sz * 13.4, radians(90), 0, 0), sheet="heritage")
            add(sphere(0.24, 7), lamp_c, M(sx, 1.85, sz * 13.4))

    # --- Peristyle Colonnade (8 × 5 tapered octagonal pillars around the Preah Vihear hall) ---
    pxs = [-10.8 + i * (21.6 / 7) for i in range(8)]
    pzs = [-8.4, 8.4]
    # Plus front/rear end-bay pillars
    cols_xy = [(x, z) for x in pxs for z in pzs] + [(-10.8, -4.2), (-10.8, 4.2), (10.8, -4.2), (10.8, 4.2)]
    for cx, cz in cols_xy:
        add_t(cyl(0.26, 0.26, 4.8, 8), relief, "phu_dieu_khmer", M(cx, H0 + 2.4, cz), sheet="highland")
        # Gilded Garuda/Kinnari angled strut bracket
        add_t(box(0.32, 0.95, 0.55), gold, "son_thep_vang", M(cx, H0 + 4.35, cz), sheet="heritage")

    # --- Main Preah Vihear Cellar Hall (16.4 × 12.4 m, H = 5.2 m) ---
    HW, HL, HH = 8.2, 6.2, 5.2
    add_t(box(HW * 2, HH, HL * 2), wall_c, "tuong_vang_kem", M(0, H0 + HH / 2, 0), sheet="indochine")
    # Molded frieze belt & plinth
    add_t(box(HW * 2 + 0.3, 0.65, HL * 2 + 0.3), relief, "phu_dieu_khmer_band", M(0, H0 + HH - 0.35, 0), sheet="highland")
    add_t(box(HW * 2 + 0.25, 0.45, HL * 2 + 0.25), relief, "phu_dieu_khmer_band", M(0, H0 + 0.22, 0), sheet="highland")

    # Tall arched Khmer windows on North/South long walls
    for kx in (-5.4, -2.7, 0.0, 2.7, 5.4):
        for sz in (-1.0, 1.0):
            add_t(box(1.15, 2.5, 0.18), shutter, "cua_chop_xanh", M(kx, H0 + 2.6, sz * (HL + 0.05)), sheet="indochine")
            add_t(_gable(1.35, 0.22, 0.72), gold, "son_thep_vang", M(kx, H0 + 4.15, sz * (HL + 0.08)), sheet="heritage")

    # Carved East & West portals + warm interior sanctuary glow
    for sx in (-1.0, 1.0):
        add_t(box(0.28, 3.3, 2.4), wood_d, "cua_buc_ban", M(sx * (HW + 0.04), H0 + 1.65, 0), sheet="heritage")
        add_t(box(0.35, 1.2, 2.9), gold, "son_thep_vang", M(sx * (HW + 0.08), H0 + 3.85, 0), sheet="heritage")
    add(box(0.18, 2.4, 1.6), lamp_c, M(HW + 0.02, H0 + 1.5, 0))

    # --- Iconic Triple-Tiered Steep Khmer Roof + Upturned Chofa Horns + Central Prasat Spire ---
    R0 = H0 + HH
    # Lower veranda colonnade skirt roof (covering perimeter gallery 23.2 × 18.4 m)
    add_t(_mansard(23.2, 18.4, 2.2, 16.2, 11.4), roof_c, "ngoi_khmer", M(0, R0 - 0.55, 0), sheet="highland")
    # Middle tier gable roof (18.6 m long along X × 13.4 m along Z, rising 3.4 m)
    add_t(_gable(13.4, 18.6, 3.4), roof_c, "ngoi_khmer", M(0, R0 + 1.35, 0, 0, radians(90), 0), sheet="highland")
    # Top steep tier gable roof (14.6 m long along X × 9.6 m along Z, rising 3.8 m)
    add_t(_gable(9.6, 14.6, 3.8), roof_c, "ngoi_khmer", M(0, R0 + 3.25, 0, 0, radians(90), 0), sheet="highland")

    # Ornate gilded Chofa ridge gables & upturned Naga horn tips at East & West ends
    for sx in (-1.0, 1.0):
        for gz, gy, gh in ((16.2, R0 + 0.8, 2.2), (18.2, R0 + 3.1, 3.1), (14.2, R0 + 5.2, 3.4)):
            gx = sx * (gz / 2 - 0.15)
            add_t(box(0.35, gh, 0.45), gold, "son_thep_vang", M(gx, gy, 0), sheet="heritage")
            # Sweeping Chofa spire horn pointing outward and up
            add_t(cone(0.26, 2.1, 6), gold, "son_thep_vang",
                  M(gx + sx * 0.55, gy + gh * 0.45 + 0.65, 0, 0, 0, radians(-sx * 24)), sheet="heritage")
    # Gold ridge beam
    add_t(box(14.8, 0.35, 0.38), gold, "son_thep_vang", M(0, R0 + 7.1, 0), sheet="heritage")

    # Central stepped Khmer Prasat spire rising from ridge
    add_t(box(2.6, 0.8, 2.6), relief, "phu_dieu_khmer", M(0, R0 + 7.2, 0), sheet="highland")
    add_t(cone(1.45, 3.4, 4), gold, "son_thep_vang", M(0, R0 + 9.2, 0, 0, radians(45), 0), sheet="heritage")
    add_t(cone(0.45, 2.6, 8), gold, "son_thep_vang", M(0, R0 + 11.4, 0), sheet="heritage")

    # --- Four Corner Bell-Shaped Khmer Chedi Stupas on Terrace Corners ---
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            cx, cz = sx * 11.2, sz * 10.6
            add_t(box(2.6, 1.1, 2.6), sand, "sa_thach_cham", M(cx, 0.55, cz), sheet="highland")
            add_t(box(2.1, 0.9, 2.1), relief, "phu_dieu_khmer_band", M(cx, 1.55, cz), sheet="highland")
            add_t(cyl(0.78, 0.78, 1.3, 12), gold, "son_thep_vang", M(cx, 2.65, cz), sheet="heritage")
            add_t(cone(0.72, 2.8, 12), gold, "son_thep_vang", M(cx, 4.70, cz), sheet="heritage")
            add(sphere(0.16, 7), lamp_c, M(cx, 6.18, cz))
