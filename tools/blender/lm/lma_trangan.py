# --- Tràng An - Tam Cốc - Bích Động (Tràng An Boat Wharf & Karst Limestone Gateway, Ninh Bình) -----------------------
# Measured: OpenStreetMap way/474685617 (Khu du lịch sinh thái Tràng An, 78.5 × 78.2 m, axis 135.5° at 105.91808,
# 20.25276; road 76.3 m, water 66.8 m). Model kept within 36 × 32 m centered at origin (well inside way/474685617).
# Architectural & landscape centerpiece:
#   - Iconic Tràng An ceremonial Tam Quan entrance pavilion with double-tier curved ngói mũi hài roof & gỗ lim frame
#     overlooking a stepped stone boat wharf (bến thuyền) & timber boarding jetty;
#   - Sculpted mossy Ninh Bình karst limestone towers framing the rear/flanks of the gateway (sa_thach_cham + moss cap);
#   - Traditional moored wooden/bamboo Tràng An tourist sampans (thuyền nan) & stone lantern bollards.
# Trim sheets: heritage:ngoi_mui_hai, go_lim, cua_buc_ban, be_da_cham, da_ong, vua_voi_reu, son_thep_vang; highland:sa_thach_cham.
from math import radians, sin, cos


def _vn_hip(w, l, h, curl=0.55):
    ridge = max(0.2, abs(w - l))
    secs = []
    for k in range(5):
        t = k / 4
        f = 1 - (1 - t) ** 1.65
        a = w / 2 - (w / 2 - ridge / 2) * f
        b = max(0.06, l / 2 * (1 - f))
        y = h * t
        lift, flare = curl * (1 - t) ** 2, 1 + 0.05 * (1 - t) ** 2
        cs = [(-a, b), (a, b), (a, -b), (-a, -b)]
        ring = []
        for i in range(4):
            (x0, z0), (x1, z1) = cs[i], cs[(i + 1) % 4]
            for s in (0.0, 0.5):
                x, z = x0 + (x1 - x0) * s, z0 + (z1 - z0) * s
                ring.append((x * flare, y + lift, z * flare) if s == 0 else (x, y + lift * 0.12, z))
        secs.append(ring)
    return loft_tri_caps(secs)


@landmark("lma_trangan", "vn", "Tràng An - Tam Cốc - Bích Động",
          note="Tràng An Boat Wharf Gateway: Tam Quan pavilion, stepped stone landing, sampan fleet & karst limestone crags",
          ao_r=3.5, night="flood", pack="lma-vn-trangan")
def lma_trangan(A, L):
    anchor(A, "trangan", "way/474685617")
    BEAR = radians(135.5)
    F = frame(BEAR)
    A.front = BEAR

    karst = mat_add("ta_karst", "#a8a395", 0.92, 0.0, "stone")      # limestone cliff crag
    moss_k = mat_add("ta_moss", "#727f60", 0.94, 0.0, "moss")        # lush karst top vegetation/moss cap
    stone = mat_add("ta_stone", "#cbc4b6", 0.86, 0.0, "stone")       # carved stone wharf steps & coping
    pave = mat_add("ta_pave", "#dcc8b4", 0.84, 0.0, "paving")        # Bát Tràng paved plaza apron
    timber = mat_add("ta_timber", "#b8967a", 0.72, 0.0, "wood")      # gỗ lim pillars & timber boarding dock
    tile = mat_add("ta_tile", "#eedad0", 0.60, 0.0, "tiles")         # ngói mũi hài curved eaves
    gold = mat_add("ta_gold", "#edd178", 0.35, 0.80, "gilt")         # Tam Quan gilded plaque & finials
    plaster = mat_add("ta_plaster", "#ece0c6", 0.84, 0.0, "plaster") # gatehouse lime walls
    boat_w = mat_add("ta_boat", "#7a5838", 0.75, 0.0, "wood")        # bamboo/wood sampan hulls
    water_c = mat_add("ta_water", "#2e5f58", 0.16, 0.15, "glass")    # calm emerald Tràng An lagoon basin
    lamp_c = mat_add("ta_lamp", "#ffe296", 0.25, 0.0, "glass")

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="heritage", tile_uv=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    # --- Stepped Stone Wharf Plaza & Emerald Lagoon Basin (inside 34 × 30 m footprint) ---
    add_t(box(32.0, 0.38, 14.5), stone, "be_da_cham", M(0, 0.19, 6.75), sheet="heritage")
    add_t(box(30.4, 0.12, 13.4), pave, "gach_bat_trang", M(0, 0.42, 6.75), sheet="heritage")
    # Decorative shallow emerald water lagoon pool at front wharf (-Z = -0.5..-14.0 m)
    add_t(box(32.0, 0.14, 14.0), stone, "be_da_cham", M(0, 0.07, -7.5), sheet="heritage")
    add(box(27.0, 0.16, 12.2), water_c, M(0, 0.20, -7.4))
    for sx in (-1.0, 1.0):
        add_t(box(2.4, 0.36, 13.8), stone, "be_da_cham", M(sx * 14.8, 0.22, -7.4), sheet="heritage")
    add_t(box(32.0, 0.38, 1.1), stone, "be_da_cham", M(0, 0.22, -13.9), sheet="heritage")

    # --- Tam Quan Wharf Pavilion Gatehouse (at z = +4.5 m, 18.0 m wide × 6.4 m deep) ---
    H0 = 0.45
    # Flanking side pavilions + tall central ceremonial arch gate
    for sx in (-1.0, 1.0):
        px = sx * 6.2
        add_t(box(4.6, 3.6, 5.2), plaster, "vua_voi_reu", M(px, H0 + 1.8, 4.5), sheet="heritage")
        add_t(box(2.2, 2.4, 5.3), timber, "cua_buc_ban", M(px, H0 + 1.4, 4.5), sheet="heritage")
        add_t(_vn_hip(6.0, 6.4, 1.65, 0.55), tile, "ngoi_mui_hai", M(px, H0 + 3.6, 4.5), sheet="heritage")

    # Central elevated 2-tier Tam Quan portal pavilion
    for cx in (-3.0, 3.0):
        add_t(cyl(0.22, 0.22, 5.2, 10), timber, "go_lim", M(cx, H0 + 2.6, 6.8), sheet="heritage")
        add_t(cyl(0.22, 0.22, 5.2, 10), timber, "go_lim", M(cx, H0 + 2.6, 2.2), sheet="heritage")
    add_t(box(6.4, 1.3, 5.0), plaster, "vua_voi_reu", M(0, H0 + 4.8, 4.5), sheet="heritage")
    add_t(box(3.2, 0.85, 0.22), gold, "son_thep_vang", M(0, H0 + 4.5, 7.02), sheet="heritage")
    add_t(_vn_hip(8.6, 6.6, 1.75, 0.65), tile, "ngoi_mui_hai", M(0, H0 + 5.4, 4.5), sheet="heritage")
    # Upper drum/bell lantern attic
    add_t(box(4.4, 1.35, 3.2), plaster, "son_thep_frieze", M(0, H0 + 7.4, 4.5), sheet="heritage")
    add_t(_vn_hip(6.2, 4.6, 1.65, 0.52), tile, "ngoi_mui_hai", M(0, H0 + 8.05, 4.5), sheet="heritage")
    add_t(box(4.6, 0.28, 0.28), gold, "son_thep_vang", M(0, H0 + 9.7, 4.5), sheet="heritage")
    for sx in (-3.0, 3.0):
        add(sphere(0.22, 8), lamp_c, M(sx, H0 + 3.5, 7.15))

    # --- Timber Boat Boarding Pier & 4 Moored Tràng An Wooden Sampans (thuyền nan) ---
    add_t(box(2.4, 0.35, 7.2), timber, "go_nha_san", M(0, 0.55, -5.8), sheet="highland")
    for pz in (-3.0, -6.0, -9.0):
        for sx in (-1.05, 1.05):
            add_t(cyl(0.12, 0.12, 1.5, 8), timber, "go_lim", M(sx, 0.75, pz), sheet="heritage")
    add(sphere(0.18, 7), lamp_c, M(0, 1.65, -9.0))

    # 4 Traditional pointed wooden sampans floating beside pier
    for bx, bz, rot in ((-4.8, -6.4, 12), (-3.8, -9.6, -8), (4.6, -6.2, -14), (4.0, -9.8, 10)):
        T = M(bx, 0.36, bz, 0, radians(rot), 0)
        secs = [
            [(-0.06, 0.0, -2.2), (0.06, 0.0, -2.2), (0.10, 0.35, -2.4), (-0.10, 0.35, -2.4)],
            [(-0.55, -0.05, 0.0), (0.55, -0.05, 0.0), (0.72, 0.28, 0.0), (-0.72, 0.28, 0.0)],
            [(-0.06, 0.0, 2.2), (0.06, 0.0, 2.2), (0.10, 0.35, 2.4), (-0.10, 0.35, 2.4)],
        ]
        A.add(loft(secs), boat_w, F @ T)
        A.add_trim(box(0.95, 0.08, 2.2), timber, "go_nha_san", F @ T @ M(0, 0.12, 0), sheet="highland")

    # --- Framing Sculpted Tràng An Karst Limestone Crag Towers (faceted multi-ridge peaks, inside ±15 m wings) ---
    def karst_peak(px, pz, r_base, h, seed_ang):
        add_t(cyl(r_base * 0.68, r_base, h * 0.62, 6), karst, "sa_thach_cham",
              M(px, h * 0.31, pz, 0, radians(seed_ang), 0), sheet="highland")
        add_t(cyl(r_base * 0.34, r_base * 0.68, h * 0.28, 6), karst, "sa_thach_cham",
              M(px, h * 0.76, pz, 0, radians(seed_ang + 22), 0), sheet="highland")
        add_t(cyl(r_base * 0.12, r_base * 0.36, h * 0.16, 5), moss_k, "vua_voi_reu",
              M(px, h * 0.96, pz, 0, radians(seed_ang + 40), 0), sheet="heritage")
        add_t(cyl(r_base * 0.18, r_base * 0.52, h * 0.24, 5), moss_k, "vua_voi_reu",
              M(px + r_base * 0.42, h * 0.56, pz - r_base * 0.22, 0, radians(seed_ang), 0), sheet="heritage")

    karst_peak(-12.2, -9.8, 3.6, 13.5, 15)
    karst_peak(-13.4, -4.8, 2.8,  9.8, 42)
    karst_peak( 12.4, -9.6, 3.8, 14.8, 28)
    karst_peak( 13.2, -4.6, 2.7,  9.2, 65)
