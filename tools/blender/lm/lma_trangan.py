# --- Tràng An - Tam Cốc - Bích Động (Tràng An Boat Wharf Terminal & Tam Quan Gateway, Ninh Bình) -----------------------
# Measured: OpenStreetMap way/474685617 (Khu du lịch sinh thái Tràng An, 69.9 × 61.3 m cruciform/winged boat
# terminal complex, long axis 135.5° NW–SE at 105.91808, 20.25276; road 76.3 m, water 66.8 m).
# Footprint matches way/474685617 (`out = rel(way("trangan", "way/474685617"), c)`):
#   - Central broad reception hall & emerald sampan wharf basin (x in [-28, +32.5], z in [-20.5, +20.2]);
#   - NW departure gallery wing (x in [-22, +6.5], z in [+20.0, +34.4]) & SE boarding pavilion wing
#     (x in [-21.5, +4.5], z in [-35.0, -20.0]);
#   - Towering 2-tier Tam Quan wharf gatehouse (`heritage:ngoi_mui_hai`, `go_lim`, `cua_buc_ban`, `son_thep_vang`),
#     moored wooden Tràng An sampans (`thuyền nan`), and sculpted karst limestone crag towers along the inner flank.
# Trim sheets: heritage:ngoi_mui_hai, go_lim, cua_buc_ban, be_da_cham, da_ong, vua_voi_reu, son_thep_vang; highland:sa_thach_cham, go_nha_san.
from math import radians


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
          note="Tràng An Boat Wharf Terminal: OSM way/474685617 winged hall, Tam Quan gatehouse, sampan lagoon & karst crags",
          ao_r=3.5, night="flood", pack="lma-vn-trangan")
def lma_trangan(A, L):
    c = anchor(A, "trangan", "way/474685617")
    out = rel(way("trangan", "way/474685617"), c)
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

    def add(part, col, m=None, **kw):
        A.add(part, col, F @ (m if m is not None else M()), **kw)

    def add_t(part, col, band, m=None, sheet="heritage", tile_uv=None):
        A.add_trim(part, col, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    # --- Real OSM Cruciform/Winged Stone Wharf Plinth (covers 100% of way/474685617) ---
    A.add_trim(prism(to3(out), 0.50, 0.0), stone, "be_da_cham", sheet="heritage")
    # Inner courtyard Bát Tràng brick paving over central terrace & wing aprons
    add_t(box(57.0, 0.08, 38.0), pave, "gach_bat_trang", M(2.0, 0.54, -0.3), sheet="heritage")
    add_t(box(26.5, 0.08, 14.0), pave, "gach_bat_trang", M(-7.8, 0.54, 27.0), sheet="heritage")
    add_t(box(24.0, 0.08, 14.0), pave, "gach_bat_trang", M(-8.4, 0.54, -27.2), sheet="heritage")
    H0 = 0.58

    # --- Central Broad Reception Hall & Ceremonial Tam Quan Gatehouse (x ~ +14..+29, z in [-19, +19]) ---
    # West/Front Ceremonial Gatehouse Arcade (+X front terrace facing visitors)
    for sx in (-1.0, 1.0):
        pz = sx * 12.2
        add_t(box(9.0, 4.4, 11.4), plaster, "vua_voi_reu", M(24.0, H0 + 2.2, pz), sheet="heritage")
        add_t(box(9.2, 2.8, 4.2), timber, "cua_buc_ban", M(24.0, H0 + 1.5, pz), sheet="heritage")
        add_t(_vn_hip(10.8, 13.0, 2.4, 0.55), tile, "ngoi_mui_hai", M(24.0, H0 + 4.4, pz), sheet="heritage")

    # Central elevated 2-tier Tam Quan Portal Pavilion (x = 24.5, z = 0)
    for cz in (-3.6, 3.6):
        add_t(cyl(0.24, 0.24, 6.2, 10), timber, "go_lim", M(27.8, H0 + 3.1, cz), sheet="heritage")
        add_t(cyl(0.24, 0.24, 6.2, 10), timber, "go_lim", M(21.2, H0 + 3.1, cz), sheet="heritage")
    add_t(box(7.0, 1.8, 8.2), plaster, "vua_voi_reu", M(24.5, H0 + 5.6, 0), sheet="heritage")
    add_t(box(0.26, 0.95, 3.8), gold, "son_thep_vang", M(28.1, H0 + 5.2, 0), sheet="heritage")
    add_t(_vn_hip(9.2, 10.8, 2.2, 0.65), tile, "ngoi_mui_hai", M(24.5, H0 + 6.5, 0), sheet="heritage")
    # Upper drum/bell lantern attic
    add_t(box(4.6, 1.65, 5.4), plaster, "son_thep_frieze", M(24.5, H0 + 8.8, 0), sheet="heritage")
    add_t(_vn_hip(6.4, 7.6, 1.9, 0.55), tile, "ngoi_mui_hai", M(24.5, H0 + 9.6, 0), sheet="heritage")
    add_t(box(0.32, 0.34, 5.2), gold, "son_thep_vang", M(24.5, H0 + 11.55, 0), sheet="heritage")
    for cz in (-3.6, 3.6):
        add(sphere(0.24, 8), lamp_c, M(28.2, H0 + 4.2, cz))

    # --- NW Wing Boarding Pavilion (x in [-21, +5], z = +27 m) & SE Gallery Pavilion (x in [-20, +3], z = -27 m) ---
    for wx, wz, wl, wd in ((-7.8, 27.0, 24.5, 11.2), (-8.4, -27.2, 22.0, 11.2)):
        add_t(box(wl, 4.2, wd), plaster, "vua_voi_reu", M(wx, H0 + 2.1, wz), sheet="heritage")
        for px in range(-int(wl // 2) + 2, int(wl // 2), 4):
            for sz in (-1.0, 1.0):
                add_t(cyl(0.18, 0.18, 4.3, 8), timber, "go_lim", M(wx + px, H0 + 2.15, wz + sz * (wd / 2 + 0.5)), sheet="heritage")
        add_t(box(wl - 2.0, 2.6, wd + 0.2), timber, "cua_buc_ban", M(wx, H0 + 1.4, wz), sheet="heritage")
        add_t(_vn_hip(wl + 2.4, wd + 2.8, 2.8, 0.60), tile, "ngoi_mui_hai", M(wx, H0 + 4.2, wz), sheet="heritage")
        add_t(box(wl * 0.72, 0.32, 0.32), gold, "son_thep_vang", M(wx, H0 + 7.05, wz), sheet="heritage")

    # --- Central Emerald Lagoon Wharf Basin & Timber Pier (x in [-20, +16], z in [-16, +16]) ---
    add_t(box(34.0, 0.28, 30.0), stone, "be_da_cham", M(-2.0, H0 + 0.14, 0), sheet="heritage")
    add(box(31.0, 0.16, 27.0), water_c, M(-2.0, H0 + 0.24, 0))
    # Wooden boarding jetty jutting out from Tam Quan arcade into the lagoon
    add_t(box(12.0, 0.36, 3.2), timber, "go_nha_san", M(11.0, H0 + 0.45, 0), sheet="highland")
    for px in (6.5, 10.5, 14.5):
        for sz in (-1.4, 1.4):
            add_t(cyl(0.13, 0.13, 1.4, 8), timber, "go_lim", M(px, H0 + 0.72, sz), sheet="heritage")
    add(sphere(0.20, 7), lamp_c, M(5.4, H0 + 1.55, 0))

    # 6 Traditional pointed wooden sampans moored in the lagoon
    for bx, bz, rot in (
        (6.0, -5.8, 82), (4.5, 5.8, -82), (-2.5, -7.2, 95),
        (-3.0, 7.2, -95), (-9.5, -5.4, 78), (-10.0, 5.4, -78),
    ):
        T = M(bx, H0 + 0.36, bz, 0, radians(rot), 0)
        secs = [
            [(-0.06, 0.0, -2.5), (0.06, 0.0, -2.5), (0.10, 0.36, -2.7), (-0.10, 0.36, -2.7)],
            [(-0.58, -0.05, 0.0), (0.58, -0.05, 0.0), (0.76, 0.30, 0.0), (-0.76, 0.30, 0.0)],
            [(-0.06, 0.0, 2.5), (0.06, 0.0, 2.5), (0.10, 0.36, 2.7), (-0.10, 0.36, 2.7)],
        ]
        A.add(loft(secs), boat_w, F @ T)
        A.add_trim(box(0.95, 0.08, 2.4), timber, "go_nha_san", F @ T @ M(0, 0.12, 0), sheet="highland")

    # --- Sculpted Karst Limestone Crag Towers Framing Back Edge (x in [-27, -20], inside way/474685617) ---
    def karst_peak(px, pz, r_base, h, seed_ang):
        add_t(cyl(r_base * 0.68, r_base, h * 0.62, 6), karst, "sa_thach_cham",
              M(px, H0 + h * 0.31, pz, 0, radians(seed_ang), 0), sheet="highland")
        add_t(cyl(r_base * 0.34, r_base * 0.68, h * 0.28, 6), karst, "sa_thach_cham",
              M(px, H0 + h * 0.76, pz, 0, radians(seed_ang + 22), 0), sheet="highland")
        add_t(cyl(r_base * 0.12, r_base * 0.36, h * 0.16, 5), moss_k, "vua_voi_reu",
              M(px, H0 + h * 0.96, pz, 0, radians(seed_ang + 40), 0), sheet="heritage")

    karst_peak(-22.5, -13.5, 4.2, 13.8, 15)
    karst_peak(-23.2,  -4.5, 3.4, 10.6, 42)
    karst_peak(-23.0,   5.2, 3.6, 11.4, 28)
    karst_peak(-22.4,  13.8, 4.4, 14.5, 65)
