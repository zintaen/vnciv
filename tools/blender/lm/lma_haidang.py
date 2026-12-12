# --- Hải đăng Kê Gà (Kê Gà Point Granite Lighthouse, Hàm Thuận Nam, 1897–1899) ----------------------------------------
# Measured (vi.wikipedia "Hải đăng Kê Gà", read 2026-12-12):
#   - Built 1897–1899 by French engineers from dressed local granite blocks (hòn Bà islet off Mũi Kê Gà);
#   - Octagonal granite tower 35 m tall (41 m total height including the iron-and-glass Fresnel lantern dome);
#     base ~7 m across tapering upward to cantilevered corbelled gallery balcony;
#   - Attached 1-storey French colonial stone keeper quarters at foot.
# OpenStreetMap way/1272874768 (7.1 × 7.1 m octagonal tower at 107.99158, 10.69529; roads=0 m).
# Trim sheets: highland:sa_thach_cham & heritage:be_da_cham (granite tower shaft & plinth), heritage:vua_voi_reu &
# indochine:ngoi_ta_reu & cua_chop_xanh (keeper house), indochine:lan_can_sat (gallery railing), modern:inox (lantern cage).
from math import radians, sin, cos


def _mansard(w0, l0, h, w1, l1):
    return loft([
        [(-w0/2, -h/2, -l0/2), (w0/2, -h/2, -l0/2), (w0/2, -h/2, l0/2), (-w0/2, -h/2, l0/2)],
        [(-w1/2,  h/2, -l1/2), (w1/2,  h/2, -l1/2), (w1/2,  h/2, l1/2), (-w1/2,  h/2, l1/2)],
    ])


@landmark("lma_haidang", "vn", "Hải đăng Kê Gà",
          note="Kê Gà Lighthouse (1899): 35 m octagonal dressed-granite tower, 41 m Fresnel beacon dome & keeper house",
          ao_r=3.0, night="flood", pack="lma-vn-haidang")
def lma_haidang(A, L):
    anchor(A, "kega", "way/1272874768")
    BEAR = radians(180.0)
    F = frame(BEAR)
    A.front = BEAR

    granite = mat_add("kg_granite", "#cec8b8", 0.86, 0.0, "stone")   # dressed local grey-buff granite
    gran_d = mat_add("kg_gran_d", "#b5aea0", 0.90, 0.0, "stone")     # darker plinth & corbels
    wall = mat_add("kg_wall", "#ece4cc", 0.84, 0.0, "plaster")       # weathered keeper house lime-plaster
    tile = mat_add("kg_tile", "#dccdc2", 0.62, 0.0, "tiles")         # weathered clay roof tiles (ngoi_ta_reu)
    shutter = mat_add("kg_shut", "#d8e4d4", 0.62, 0.0, "wood")       # cua_chop_xanh tropical louvered shutters
    steel = mat_add("kg_steel", "#d4d8dc", 0.30, 0.88, "metal")      # lantern room astragals & mast
    rail_c = mat_add("kg_rail", "#cfd4d8", 0.42, 0.85, "metal")      # gallery wrought-iron parapet
    copper = mat_add("kg_copper", "#4a7668", 0.42, 0.72, "metal")    # verdigris weathered copper lantern dome
    beacon = mat_add("kg_beacon", "#fff2aa", 0.15, 0.0, "glass") # luminous Fresnel rotating beacon optics
    lamp_c = mat_add("kg_lamp", "#ffe296", 0.25, 0.0, "glass")   # tower slit staircase lights

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="heritage", tile_uv=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    # --- Coastal Granite Island Terrace Apron (16 × 16 m stone compound centered at tower) ---
    add_t(cyl(6.2, 6.2, 0.90, 8), gran_d, "be_da_cham", M(0, 0.45, 0, 0, radians(22.5), 0), sheet="heritage")
    add_t(box(15.0, 0.45, 15.0), gran_d, "sa_thach_cham", M(0, 0.225, -1.5), sheet="highland")
    H0 = 0.90

    # --- 35 m Octagonal Dressed Granite Lighthouse Shaft (diameter ~7.0 m at base -> 4.6 m under gallery) ---
    # Lower sturdy octagonal plinth block (y = 0.9 -> 5.4 m)
    add_t(cyl(3.55, 3.75, 4.5, 8), gran_d, "be_da_cham", M(0, H0 + 2.25, 0, 0, radians(22.5), 0), sheet="heritage")
    add_t(cyl(3.85, 3.85, 0.42, 8), gran_d, "be_da_cham", M(0, H0 + 4.55, 0, 0, radians(22.5), 0), sheet="heritage")
    # Main tapering octagonal granite tower shaft (y = 5.4 -> 33.8 m)
    add_t(cyl(2.35, 3.40, 28.4, 8), granite, "sa_thach_cham", M(0, H0 + 4.5 + 14.2, 0, 0, radians(22.5), 0), sheet="highland")
    # Subtle stone horizontal band moldings every ~8 m + spiral staircase vertical slit windows
    for by, br in ((13.0, 3.18), (21.5, 2.86), (29.5, 2.55)):
        add_t(cyl(br, br, 0.36, 8), gran_d, "be_da_cham", M(0, by, 0, 0, radians(22.5), 0), sheet="heritage")
    for wi, wy in enumerate((9.5, 15.0, 20.5, 26.0, 30.8)):
        ang = radians(wi * 45.0)
        add(box(0.45, 1.15, 0.16), lamp_c, M(0, wy, 0, 0, ang, 0) @ M(0, 0, 2.95 - wi * 0.14))

    # Entrance granite arch & oak door at base (+Z)
    add_t(box(1.9, 3.0, 0.35), shutter, "cua_chop_xanh", M(0, H0 + 1.5, 3.55), sheet="indochine")
    add(box(1.1, 2.1, 0.12), lamp_c, M(0, H0 + 1.4, 3.68))

    # --- Cantilevered Stone Corbel Gallery & Iron Balcony Railing (y = 33.8 -> 35.4 m) ---
    GY = H0 + 32.9  # 33.8 m
    add_t(cyl(3.20, 2.40, 1.2, 8), gran_d, "be_da_cham", M(0, GY + 0.6, 0, 0, radians(22.5), 0), sheet="heritage")
    add_t(cyl(3.25, 3.25, 0.45, 8), gran_d, "be_da_cham", M(0, GY + 1.35, 0, 0, radians(22.5), 0), sheet="heritage")
    # Gallery railing (8-sided vertical cutout strip)
    rV, rF = [], []
    R_BAL, Y_BAL = 3.10, GY + 1.58
    for i in range(8):
        a0, a1 = radians(i * 45 + 22.5), radians((i + 1) * 45 + 22.5)
        x0, z0 = sin(a0) * R_BAL, cos(a0) * R_BAL
        x1, z1 = sin(a1) * R_BAL, cos(a1) * R_BAL
        o = len(rV)
        rV.extend([(x0, Y_BAL, z0), (x1, Y_BAL, z1), (x1, Y_BAL + 1.05, z1), (x0, Y_BAL + 1.05, z0)])
        rF.append((o, o + 1, o + 2, o + 3))
    add_t((rV, rF), rail_c, "lan_can_sat", sheet="indochine")

    # --- Fresnel Steel-and-Glass Lantern Room & Verdigris Copper Dome (y = 35.4 -> 41.2 m!) ---
    LY = GY + 1.60  # 35.4 m
    add_t(cyl(1.85, 1.85, 1.1, 12), steel, "inox", M(0, LY + 0.55, 0), sheet="modern")
    # Glowing Fresnel lens core + surrounding glass cylinder
    add(cyl(1.35, 1.35, 2.6, 12), beacon, M(0, LY + 2.4, 0))
    # 8 Steel astragal cage ribs around lantern glazing
    for i in range(8):
        ang = radians(i * 45.0)
        add_t(box(0.14, 2.8, 0.16), steel, "inox", M(sin(ang) * 1.65, LY + 2.5, cos(ang) * 1.65, 0, ang, 0), sheet="modern")
    # Stepped copper cupola dome + ball ventilator + lightning spire (up to 41.8 m)
    add(cone(1.95, 1.8, 12), copper, M(0, LY + 4.7, 0))
    add(sphere(0.36, 10), copper, M(0, LY + 5.75, 0))
    add_t(cyl(0.05, 0.05, 1.4, 6), steel, "inox", M(0, LY + 6.55, 0), sheet="modern")

    # --- Attached French Colonial Stone Keeper Quarters at North/Rear Foot (z = -5.5 m) ---
    add_t(box(11.6, 3.6, 5.8), wall, "vua_voi_reu", M(0, 0.45 + 1.8, -5.8), sheet="heritage")
    add_t(_mansard(12.6, 6.8, 2.2, 6.2, 0.4), tile, "ngoi_ta_reu", M(0, 0.45 + 4.7, -5.8), sheet="indochine")
    for kx in (-3.6, 0.0, 3.6):
        add_t(box(1.3, 1.8, 0.22), shutter, "cua_chop_xanh", M(kx, 2.2, -8.72), sheet="indochine")
        add(box(0.8, 1.3, 0.08), lamp_c, M(kx, 2.2, -8.68))
