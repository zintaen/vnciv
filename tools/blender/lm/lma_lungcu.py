# --- Cột cờ Lũng Cú (Lũng Cú National Flag Tower, Đồng Văn, Hà Giang, rebuilt 2010) --------------------------------
# Measured (vi.wikipedia "Cột cờ Lũng Cú", read 2026-12-12):
#   - Built on Rồng (Dragon) Mountain peak ~1,470 m elevation, rebuilt 2002 & 2010:
#     Total height ~33.15 m (20.25 m octagonal stone base/tower + 12.9 m stainless steel flagstaff);
#     Flag size 9 × 6 m = 54 m² (symbolizing 54 ethnic groups of Vietnam);
#     8 bronze relief drums & carved stone plinth reliefs depicting Lạc Việt / Đông Sơn motifs.
# OpenStreetMap way/504649258 (19.6 × 17.5 m octagonal tower footprint at 105.31632, 23.36346; road=0 m).
# Trim sheets: heritage:be_da_cham & da_ong (terrace, ashlar octagonal tower shaft, drum relief bands),
# modern:gach_op_granite (paving/pedestal trim), modern:inox (12.9 m flagpole), heritage:son_thep_vang (relief accents).
from math import radians, sin, cos


@landmark("lma_lungcu", "vn", "Q28197259",
          note="Lũng Cú Flag Tower: 20.25 m octagonal stone tower with 8 bronze drum reliefs + 12.9 m flagstaff & 54 m² flag",
          ao_r=3.0, night="flood", pack="lma-vn-lungcu")
def lma_lungcu(A, L):
    anchor(A, "lungcu", "way/504649258")
    BEAR = radians(180.0)
    F = frame(BEAR)
    A.front = BEAR

    stone = mat_add("lc_stone", "#ccc6b8", 0.85, 0.0, "stone")       # ashlar granite/limestone shaft
    stone_d = mat_add("lc_stone_d", "#b5aea0", 0.90, 0.0, "stone")   # stepped terrace plinth
    bronze = mat_add("lc_bronze", "#c89638", 0.35, 0.78, "gilt")     # Đông Sơn bronze drum reliefs & gold star
    metal = mat_add("lc_metal", "#dfe3e6", 0.25, 0.92, "metal")      # stainless flagstaff & guardrail
    rail_c = mat_add("lc_rail", "#d4d8dc", 0.45, 0.85, "metal")      # cutout balustrade
    flag_r = mat_add("lc_flag_red", "#c42422", 0.78, 0.0, "plain")   # crimson Vietnamese national flag
    lamp_c = mat_add("lc_lamp", "#ffe6b0", 0.25, 0.0, "glass")

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="heritage", tile=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile)

    # --- Stepped Octagonal Mountain Summit Terrace & Ceremonial Stairs (inside 18 × 17 m OSM outline) ---
    add_t(cyl(8.8, 9.2, 1.4, 8), stone_d, "da_ong", M(0, 0.70, 0, 0, radians(22.5), 0), sheet="heritage")
    add_t(cyl(7.2, 7.6, 1.8, 8), stone, "be_da_cham", M(0, 2.30, 0, 0, radians(22.5), 0), sheet="heritage")
    # Terrace perimeter stone coping + cutout metal railing
    add_t(cyl(7.35, 7.35, 0.25, 8), stone_d, "be_da_cham", M(0, 3.25, 0, 0, radians(22.5), 0), sheet="heritage")
    # Stairway approach on +Z side (rising y = 0 -> 3.2 m)
    for s in range(9):
        add_t(box(3.8, 0.36, 0.45), stone_d, "be_da_cham", M(0, 0.18 + s * 0.35, 9.3 - s * 0.32), sheet="heritage")
    for sx in (-2.05, 2.05):
        add_t(box(0.32, 0.9, 3.2), stone, "be_da_cham", M(sx, 1.75, 7.9, radians(38), 0, 0), sheet="heritage")

    # --- Lower Octagonal Pedestal Chamber (y = 3.2 -> 9.2 m) with 8 Đông Sơn Bronze Relief Medallions ---
    add_t(cyl(4.8, 5.2, 6.0, 8), stone, "be_da_cham", M(0, 6.2, 0, 0, radians(22.5), 0), sheet="heritage")
    # Moulded cornice ring at y = 9.2 m
    add_t(cyl(5.15, 5.15, 0.65, 8), stone_d, "da_ong", M(0, 9.25, 0, 0, radians(22.5), 0), sheet="heritage")
    # 8 Relief plaque medallions (one per octagonal face) + recessed entry door on +Z
    for i in range(8):
        ang = radians(i * 45.0)
        fx, fz = sin(ang) * 4.72, cos(ang) * 4.72
        fm = M(fx, 6.4, fz, 0, ang, 0)
        if i == 0:  # main southern arched portal
            add_t(box(2.1, 3.6, 0.45), bronze, "son_thep_frieze", fm @ M(0, -1.2, 0), sheet="heritage")
            add(box(1.5, 2.8, 0.18), lamp_c, fm @ M(0, -1.4, 0.14))
        else:
            # Carved relief stone tablet + circular bronze Đông Sơn drum boss
            add_t(box(2.2, 3.0, 0.24), stone_d, "be_da_cham", fm, sheet="heritage")
            add_t(cyl(0.72, 0.72, 0.22, 12), bronze, "son_thep_vang", fm @ M(0, 0.2, 0.14, radians(90), 0, 0), sheet="heritage")

    # --- Tapering Upper Octagonal Tower Shaft (y = 9.5 -> 19.8 m) + Viewing Balcony Deck ---
    add_t(cyl(2.85, 3.65, 10.3, 8), stone, "be_da_cham", M(0, 14.65, 0, 0, radians(22.5), 0), sheet="heritage")
    # Narrow slit windows up the stairwell shaft
    for wy in (12.0, 15.2, 17.8):
        for ang in (0, 90, 180, 270):
            add(box(0.45, 1.15, 0.16), lamp_c, M(0, wy, 0, 0, radians(ang), 0) @ M(0, 0, 3.1))

    # Cantilevered octagonal observation gallery at y = 20.25 m
    add_t(cyl(3.9, 3.9, 0.85, 8), stone_d, "be_da_cham", M(0, 19.95, 0, 0, radians(22.5), 0), sheet="heritage")
    # Gallery railing (vertical cutout strip around 8 sides)
    rV, rF = [], []
    R_BAL = 3.72
    Y_BAL = 20.38
    for i in range(8):
        a0, a1 = radians(i * 45 + 22.5), radians((i + 1) * 45 + 22.5)
        x0, z0 = sin(a0) * R_BAL, cos(a0) * R_BAL
        x1, z1 = sin(a1) * R_BAL, cos(a1) * R_BAL
        o = len(rV)
        rV.extend([(x0, Y_BAL, z0), (x1, Y_BAL, z1), (x1, Y_BAL + 1.05, z1), (x0, Y_BAL + 1.05, z0)])
        rF.append((o, o + 1, o + 2, o + 3))
    add_t((rV, rF), rail_c, "lan_can_sat", sheet="indochine")
    # 4 Corner stone floodlight pillars on gallery
    for ang in (45, 135, 225, 315):
        rm = M(0, 20.38, 0, 0, radians(ang), 0) @ M(0, 0, 3.2)
        add(sphere(0.22, 7), lamp_c, rm @ M(0, 1.25, 0))
        add_t(cyl(0.08, 0.08, 1.2, 6), metal, "inox", rm @ M(0, 0.6, 0), sheet="modern")

    # --- Central Drum Pedestal (y = 20.25 -> 22.5 m) & 12.9 m Stainless Steel Flagstaff (up to 35.4 m!) ---
    add_t(cyl(1.15, 1.65, 2.2, 8), stone, "be_da_cham", M(0, 21.35, 0, 0, radians(22.5), 0), sheet="heritage")
    add_t(cyl(0.11, 0.24, 13.0, 12), metal, "inox", M(0, 28.8, 0), sheet="modern")
    add(sphere(0.24, 8), bronze, M(0, 35.4, 0))

    # --- Monumental 9 × 6 m Vietnamese National Flag billowing from masthead (y = 28.8..34.8 m) ---
    W_F, H_F = 9.0, 6.0
    NX, NY = 10, 4
    fV, fF = [], []
    # Build two-sided or thin-thick flag cloth lofted cleanly with ripples
    secs = []
    for ix in range(NX + 1):
        u = ix / NX
        z_off = 0.22 + u * W_F
        wave = 0.52 * sin(u * 3.14159 * 2.2) * u
        droop = -0.35 * (u ** 1.4)
        sec = [
            (wave - 0.03, 28.8 + droop, z_off),
            (wave + 0.03, 28.8 + droop, z_off),
            (wave + 0.03, 28.8 + H_F + droop * 0.5, z_off),
            (wave - 0.03, 28.8 + H_F + droop * 0.5, z_off),
        ]
        secs.append(sec)
    add(loft(secs), flag_r)

    # Golden five-pointed star centered on both sides of the fluttering flag
    u_s = 0.48
    wave_s = 0.52 * sin(u_s * 3.14159 * 2.2) * u_s
    droop_s = -0.35 * (u_s ** 1.4)
    sc = (wave_s, 28.8 + H_F * 0.5 + droop_s * 0.75, 0.22 + u_s * W_F)
    sV, sF = [], []
    for sx_dir in (-1.0, 1.0):
        c_idx = len(sV)
        px_off = sc[0] + sx_dir * 0.055
        sV.append((px_off, sc[1], sc[2]))
        for k in range(10):
            r = 1.65 if k % 2 == 0 else 0.65
            a = radians(k * 36.0)
            sV.append((px_off, sc[1] + cos(a) * r, sc[2] + sin(a) * r))
        for k in range(10):
            nxt = 1 if k == 9 else k + 2
            if sx_dir > 0:
                sF.append((c_idx, c_idx + k + 1, c_idx + nxt))
            else:
                sF.append((c_idx, c_idx + nxt, c_idx + k + 1))
    add((sV, sF), bronze)
