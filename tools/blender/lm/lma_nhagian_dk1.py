# --- Nhà giàn DK1 (DK1 Offshore Steel Jacket Platform — Southern Continental Shelf) ----------------------------------
# Reference: Vietnamese DK1 offshore scientific-economic-defense steel jacket rigs (Trường Sa / Ba Kè / Tư Chính /
# Phúc Tần banks, built 1989–2016). Multi-deck tubular steel truss jacket anchored below sea level (-6.0 m) rising to
# main accommodation/operations deck (y = +8.5 m), upper helipad deck (y = +14.8 m, painted yellow H), corrugated
# marine shelter house, solar array, wind turbine mast, communications radome, and navigation beacon.
# Anchored offshore at sites["dk1"] = (110.65000, 8.15000), roads=0, rail=0, water=0.
# Trim sheets: modern:inox, modern:son_ngoai_that, modern:ton_chong_nong, modern:chuong_cop, modern:khung_kinh_nhom,
# indochine:lan_can_sat.
from math import radians, hypot


@landmark("lma_nhagian_dk1", "vn", "Nhà giàn DK1",
          note="Nhà giàn DK1: offshore steel truss jacket, multi-deck platform, H-marked helipad, radome & beacon",
          ao_r=3.0, night="flood", pack="lma-vn-dk1")
def lma_nhagian_dk1(A, L):
    anchor(A, "dk1", "point/dk1", at=(0.0, 0.0))
    BEAR = radians(0.0)
    F = frame(BEAR)
    A.front = BEAR

    steel = mat_add("dk_steel", "#d6dce0", 0.34, 0.88, "metal")      # marine stainless / galvanized truss (inox)
    rust_p = mat_add("dk_jacket", "#5c6c78", 0.48, 0.72, "metal")    # painted grey-blue offshore steel jacket legs
    deck_g = mat_add("dk_deck", "#788086", 0.72, 0.25, "metal")      # anti-slip steel helipad deck
    wall = mat_add("dk_wall", "#e8ecf0", 0.56, 0.15, "plaster")      # marine painted quarters (son_ngoai_that)
    roof_t = mat_add("dk_roof", "#d8e0e6", 0.45, 0.45, "metal")      # corrugated metal roof (ton_chong_nong)
    rail_c = mat_add("dk_rail", "#e8c448", 0.48, 0.75, "metal")      # safety yellow handrail cutouts
    heli_y = mat_add("dk_heli_y", "#f0c832", 0.55, 0.0, "paving")     # yellow H marking & safety border
    glass = mat_add("dk_glass", "#ffe49e", 0.22, 0.0, "glass")   # bridge/quarters lit windows
    radome = mat_add("dk_radome", "#f2f4f6", 0.40, 0.0, "plain")     # white comms radome
    beacon = mat_add("dk_beacon", "#ff4a3a", 0.20, 0.0, "glass") # marine obstacle beacon
    flag_r = mat_add("dk_flag", "#c82422", 0.75, 0.0, "plain")       # national flag
    solar = mat_add("dk_solar", "#223c62", 0.20, 0.35, "glass")      # photovoltaic panels

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="modern", tile_uv=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    def strut(p0, p1, r, col):
        vx, vy, vz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        ln = hypot(hypot(vx, vy), vz)
        mx, my, mz = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2
        pitch = atan2(hypot(vx, vz), vy)
        yaw = atan2(vx, vz)
        add(cyl(r, r, ln, 6), col, M(mx, my, mz, 0, yaw, 0) @ M(0, 0, 0, pitch, 0, 0))

    # --- Four Main Offshore Steel Jacket Caisson Legs (y = -5.5 m submerged -> +8.5 m main deck) ---
    # Battered slightly inward from ±7.8 m at seafloor to ±6.4 m at main deck
    LEGS_BOT = [(-7.8, -5.5, -6.8), (7.8, -5.5, -6.8), (7.8, -5.5, 6.8), (-7.8, -5.5, 6.8)]
    LEGS_MID = [(-7.1,  1.5, -6.1), (7.1,  1.5, -6.1), (7.1,  1.5, 6.1), (-7.1,  1.5, 6.1)]
    LEGS_TOP = [(-6.4,  8.5, -5.4), (6.4,  8.5, -5.4), (6.4,  8.5, 5.4), (-6.4,  8.5, 5.4)]
    for b, t in zip(LEGS_BOT, LEGS_TOP):
        strut(b, t, 0.48, rust_p)
    # Horizontal ring framing + X-braces across all 4 jacket bays
    for i in range(4):
        j = (i + 1) % 4
        strut(LEGS_MID[i], LEGS_MID[j], 0.22, rust_p)
        strut(LEGS_TOP[i], LEGS_TOP[j], 0.26, rust_p)
        # Lower & upper K/X-bracing struts
        strut(LEGS_BOT[i], LEGS_MID[j], 0.16, steel)
        strut(LEGS_BOT[j], LEGS_MID[i], 0.16, steel)
        strut(LEGS_MID[i], LEGS_TOP[j], 0.16, steel)
        strut(LEGS_MID[j], LEGS_TOP[i], 0.16, steel)

    # Boat landing stage & access stairs at water level (+Z face, y = 1.5 -> 8.5 m)
    add_t(box(5.6, 0.35, 2.2), steel, "inox", M(0, 1.5, 6.8), sheet="modern")
    add_t(box(2.0, 0.25, 8.2), steel, "inox", M(0, 5.0, 6.2, radians(-56), 0, 0), sheet="modern")

    # --- Main Operations & Living Platform Deck (17.2 × 15.2 m at y = 8.5 m) ---
    D1 = 8.5
    add_t(box(17.2, 0.65, 15.2), deck_g, "gach_op_granite", M(0, D1 + 0.32, 0), sheet="modern")
    # Yellow perimeter safety guardrails around main deck
    for sz in (-1.0, 1.0):
        add_t(box(17.0, 1.05, 0.14), rail_c, "lan_can_sat", M(0, D1 + 1.15, sz * 7.55), sheet="indochine")
    for sx in (-1.0, 1.0):
        add_t(box(0.14, 1.05, 15.0), rail_c, "lan_can_sat", M(sx * 8.55, D1 + 1.15, 0), sheet="indochine")

    # 2-Storey Steel Crew Quarters & Operations Module (11.8 × 9.6 × 5.2 m on main deck)
    QH = 5.0
    add_t(box(11.8, QH, 9.6), wall, "son_ngoai_that", M(-1.2, D1 + 0.65 + QH / 2, -0.8), sheet="modern")
    add_t(box(12.2, 0.35, 10.0), roof_t, "ton_chong_nong", M(-1.2, D1 + 0.65 + QH, -0.8), sheet="modern")
    # Windows with lit quarters glow & protective marine shutters
    for kx in (-5.0, -2.5, 0.0, 2.5):
        for sz in (-1.0, 1.0):
            add(box(1.3, 1.1, 0.16), glass, M(-1.2 + kx, D1 + 2.2, -0.8 + sz * 4.82))
            add_t(box(1.45, 1.25, 0.18), steel, "khung_kinh_nhom", M(-1.2 + kx, D1 + 2.2, -0.8 + sz * 4.84), sheet="modern")

    # --- Upper Cantilevered Helipad Deck (15.5 × 15.5 m at y = 14.5 m) ---
    D2 = D1 + 0.65 + QH + 0.55  # ~14.7 m
    # Support truss frame under helipad overhang
    for hx in (-5.6, 5.6):
        for hz in (-5.2, 5.2):
            add_t(cyl(0.24, 0.24, 5.4, 8), steel, "inox", M(hx, D1 + 3.2, hz), sheet="modern")
    add_t(cyl(8.6, 8.6, 0.50, 8), deck_g, "gach_op_granite", M(0, D2, 0, 0, radians(22.5), 0), sheet="modern")
    # Painted yellow helipad circle border & bold "H" emblem
    add(cyl(5.4, 5.4, 0.06, 16), heli_y, M(0, D2 + 0.26, 0))
    add(cyl(4.9, 4.9, 0.07, 16), deck_g, M(0, D2 + 0.265, 0))
    for sx in (-1.0, 1.0):
        add(box(0.65, 0.08, 4.4), heli_y, M(sx * 1.45, D2 + 0.27, 0))
    add(box(2.9, 0.08, 0.65), heli_y, M(0, D2 + 0.27, 0))

    # --- Auxiliary Solar Array, Radar Tower, Communications Radome & Flagstaff ---
    # Tilted solar photovoltaic wing on +X side deck
    add_t(box(3.2, 0.22, 6.2), solar, "khung_kinh_nhom", M(6.4, D1 + 2.2, 1.2, 0, 0, radians(-22)), sheet="modern")
    # Lattice comms & navigation beacon tower on NW corner (-5.8, -5.8) rising to y = 26.5 m
    TX, TZ = -5.6, -5.4
    add_t(box(1.8, 7.6, 1.8), steel, "chuong_cop", M(TX, D2 + 3.8, TZ), sheet="modern")
    add(sphere(1.15, 12), radome, M(TX, D2 + 8.6, TZ))
    add_t(cyl(0.14, 0.14, 4.2, 8), steel, "inox", M(TX + 1.4, D2 + 9.4, TZ), sheet="modern")
    add(sphere(0.30, 8), beacon, M(TX + 1.4, D2 + 11.6, TZ))
    # National flag mast on NE corner
    add_t(cyl(0.10, 0.10, 6.5, 8), steel, "inox", M(5.8, D2 + 3.2, -5.2), sheet="modern")
    add(box(0.08, 1.8, 2.7), flag_r, M(5.8, D2 + 5.4, -6.55))
