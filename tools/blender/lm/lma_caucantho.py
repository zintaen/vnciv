# --- Cầu Cần Thơ (Cần Thơ Cable-Stayed Bridge over Hậu River, 2004–2010) ----------------------------------------------
# Measured (vi.wikipedia "Cầu Cần Thơ", en.wikipedia "Can Tho Bridge", Structurae, read 2026-12-12):
#   - Total bridge length 2,750 m (main bridge 1,090 m: 40 + 150 + 550 + 150 + 40 m cable-stayed / transition spans);
#   - Main cable-stayed span: 550 m (longest main span in Southeast Asia at opening, 2010);
#   - Two inverted-Y concrete pylons: 175.3 m high above pile caps (approx. 170 m above deck/river datum),
#     spanning width 23.1 m (4 motor lanes + 2 mixed lanes + side walkways);
#   - Navigation clearance: 39 m above Hậu River high water (model deck crowns at y = 39.5 m over main span).
# OpenStreetMap: way/908825458 (bridge polygon, centroid 105.81214, 10.03445, long axis 50.8° SW–NE) & way/566126248.
# Modelled: 990 m hero central bridge (-495..+495 m along local Z): twin 175.3 m inverted-Y pylons at z = ±275 m,
# river pile caps & fenders (y = -4..+3.5 m), 23.1 m composite steel-box / concrete deck at y = 39.5 m tapering slightly
# toward transition piers at z = ±425 m and approach piers at z = ±495 m, 2 × 2 × 18 × 2 = 144 paired fan stay cables,
# median/edge barriers, steel handrails, light masts, and red aviation tower beacons (night="flood").
from math import radians, sin, cos, hypot


@landmark("lma_caucantho", "vn", "Cầu Cần Thơ",
          note="Cần Thơ Bridge: 550 m main cable-stayed span, twin 175.3 m inverted-Y pylons, 144 fan stays",
          ao_r=6.0, night="flood", pack="lma-vn-cantho")
def lma_caucantho(A, L):
    anchor(A, "cantho", "way/908825458")
    BEAR = radians(50.8)
    F = frame(BEAR)
    A.front = BEAR

    conc = mat_add("cct_conc", "#edeae2", 0.78, 0.0, "stone")         # white/off-white concrete trim tint
    pier_moss = mat_add("cct_pier_moss", "#d5d3c6", 0.88, 0.0, "moss") # weathered pile-cap waterline band
    asphalt = mat_add("cct_asphalt", "#4d5156", 0.88, 0.0, "paving")   # carriageway
    walk_c = mat_add("cct_walk", "#ded8ce", 0.65, 0.0, "paving")       # granite walkway tint
    girder = mat_add("cct_girder", "#6e7c8a", 0.42, 0.65, "metal")     # streamlined steel box girder soffit
    steel = mat_add("cct_steel", "#dde2e6", 0.28, 0.88, "metal")       # stay cables & stainless poles
    rail_c = mat_add("cct_rail", "#d6dade", 0.42, 0.85, "metal")       # pedestrian guardrails
    beacon = mat_add("cct_beacon", "#ff4a3a", 0.25, 0.0, "glass")  # aviation beacons
    lamp_c = mat_add("cct_lamp", "#ffe6b0", 0.25, 0.0, "glass")    # sodium deck lamps
    mark_c = mat_add("cct_mark", "#e8c456", 0.65, 0.0, "paving")       # road center line

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="modern", tile=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile)

    # Deck elevation profile along Z (-495..+495 m, main span -275..+275 at 39.5 m)
    Z0, Z1 = -495.0, 495.0
    TP = 275.0   # main tower Z positions (550 m main span)
    PROF = [(Z0, 31.0), (-425.0, 34.5), (-TP, 38.6), (0.0, 39.8), (TP, 38.6), (425.0, 34.5), (Z1, 31.0)]

    def dh(z):
        return deck_h(PROF, z)

    # Streamlined bridge deck: trapezoidal steel box girder + asphalt roadway + walkways
    NSEG = 66
    zs = [Z0 + (Z1 - Z0) * i / NSEG for i in range(NSEG + 1)]
    W = 23.1
    HW = W / 2.0  # 11.55 m
    # Under-deck box girder (cross-section: bottom 11.4 m, upper wings 22.8 m, depth 2.8 m)
    g_secs = []
    for z in zs:
        y = dh(z)
        g_secs.append([(-11.4, y - 0.15, z), (11.4, y - 0.15, z), (6.2, y - 2.8, z), (-6.2, y - 2.8, z)])
    add(loft(g_secs), girder)

    # Top deck slab & asphalt surface (slight overhang lip)
    d_secs = []
    for z in zs:
        y = dh(z)
        d_secs.append([(-HW, y + 0.25, z), (HW, y + 0.25, z), (HW, y - 0.18, z), (-HW, y - 0.18, z)])
    add_t(loft(d_secs), conc, "son_ngoai_that", sheet="modern")

    # Carriageway asphalt & median strip & yellow center markings
    a_secs = []
    for z in zs:
        y = dh(z) + 0.26
        a_secs.append([(-9.2, y + 0.04, z), (9.2, y + 0.04, z), (9.2, y - 0.02, z), (-9.2, y - 0.02, z)])
    add(loft(a_secs), asphalt)

    for sx in (-1.0, 1.0):
        # Outer pedestrian granite curb/walkway
        w_secs = []
        for z in zs:
            y = dh(z) + 0.26
            x_in, x_out = sx * 9.3, sx * (HW - 0.1)
            if x_in > x_out:
                x_in, x_out = x_out, x_in
            w_secs.append([(x_in, y + 0.24, z), (x_out, y + 0.24, z), (x_out, y, z), (x_in, y, z)])
        add_t(loft(w_secs), walk_c, "gach_op_granite", sheet="modern")

        # Continuous jersey crash barrier & median rib
        b_secs = []
        for z in zs:
            y = dh(z) + 0.50
            x_c = sx * 9.25
            b_secs.append([(x_c - 0.18, y + 0.65, z), (x_c + 0.18, y + 0.65, z),
                           (x_c + 0.25, y, z), (x_c - 0.25, y, z)])
        add_t(loft(b_secs), conc, "son_ngoai_that", sheet="modern")

        # Cutout steel handrail along deck edge (vertical quad strip per outer edge)
        rx = sx * (HW - 0.15)
        rV, rF = [], []
        for i in range(len(zs) - 1):
            z_a, z_b = zs[i], zs[i + 1]
            ya, yb = dh(z_a) + 0.50, dh(z_b) + 0.50
            o = len(rV)
            if sx > 0:
                rV.extend([(rx, ya, z_a), (rx, ya, z_b), (rx, yb + 1.1, z_b), (rx, ya + 1.1, z_a)])
            else:
                rV.extend([(rx, ya, z_b), (rx, ya, z_a), (rx, ya + 1.1, z_a), (rx, yb + 1.1, z_b)])
            rF.append((o, o + 1, o + 2, o + 3))
        add_t((rV, rF), rail_c, "lan_can_sat", sheet="indochine")

    # Central median divider & dashed road marks
    m_secs = []
    for z in zs:
        y = dh(z) + 0.30
        m_secs.append([(-0.35, y + 0.55, z), (0.35, y + 0.55, z), (0.45, y, z), (-0.45, y, z)])
    add_t(loft(m_secs), conc, "son_ngoai_that", sheet="modern")
    for k in range(-32, 33, 2):
        zc = k * 15.0
        for lx in (-4.8, 4.8):
            add(box(0.16, 0.04, 6.0), mark_c, M(lx, dh(zc) + 0.31, zc))

    # --- Twin 175.3 m Inverted-Y Main Pylons (at z = ±275 m) ---
    # Each pylon: massive pile cap (-4..+3.5), twin lower flared legs meeting at y = 108 m (above deck 38.6 m),
    # tapering vertical single upper mast from y = 108 m to 175.3 m where the 18 cable pairs anchor!
    for sz in (-1.0, 1.0):
        tz = sz * TP
        yd = dh(tz)

        # Submerged/river pile cap & pointed nose fenders (min y = -4.0 m)
        add_t(box(38.0, 7.5, 16.0), pier_moss, "be_da_cham", M(0, -0.25, tz), sheet="heritage")
        add_t(box(35.0, 2.2, 13.5), conc, "son_ngoai_that", M(0, 4.4, tz), sheet="modern")
        for sx in (-1.0, 1.0):
            add_t(cyl(3.2, 3.2, 7.5, 14), pier_moss, "sa_thach_cham", M(sx * 19.0, -0.25, tz), sheet="highland")

        # Lower outward legs (y = 5.0 -> 38.6 m, center x = ±14.2 -> ±12.6 m)
        for sx in (-1.0, 1.0):
            # Lower pier leg up to lower crossbeam
            add_t(loft([
                [(sx * 14.5 - 2.6, 4.5, tz - 3.6), (sx * 14.5 + 2.6, 4.5, tz - 3.6),
                 (sx * 14.5 + 2.6, 4.5, tz + 3.6), (sx * 14.5 - 2.6, 4.5, tz + 3.6)],
                [(sx * 12.8 - 2.3, yd - 1.5, tz - 3.2), (sx * 12.8 + 2.3, yd - 1.5, tz - 3.2),
                 (sx * 12.8 + 2.3, yd - 1.5, tz + 3.2), (sx * 12.8 - 2.3, yd - 1.5, tz + 3.2)],
                # Diagonal convergence from deck (y = 37) to Y-junction (y = 108)
                [(sx * 1.9 - 1.8, 108.0, tz - 2.7), (sx * 1.9 + 1.8, 108.0, tz - 2.7),
                 (sx * 1.9 + 1.8, 108.0, tz + 2.7), (sx * 1.9 - 1.8, 108.0, tz + 2.7)],
            ]), conc, "son_ngoai_that", sheet="modern")

        # Deck-level crossbeam supporting the box girder
        add_t(box(27.0, 3.4, 5.4), conc, "son_ngoai_that", M(0, yd - 3.4, tz), sheet="modern")
        # Upper tie crossbeam at y = 74 m
        add_t(box(17.5, 2.8, 4.4), conc, "son_ngoai_that", M(0, 74.0, tz), sheet="modern")

        # Upper vertical mast (y = 106 -> 175.3 m) with stepped crown cap & cable anchor ribs
        add_t(loft([
            [(-2.4, 106.0, tz - 2.9), (2.4, 106.0, tz - 2.9), (2.4, 106.0, tz + 2.9), (-2.4, 106.0, tz + 2.9)],
            [(-1.7, 173.5, tz - 2.4), (1.7, 173.5, tz - 2.4), (1.7, 173.5, tz + 2.4), (-1.7, 173.5, tz + 2.4)],
            [(-0.7, 175.3, tz - 1.2), (0.7, 175.3, tz - 1.2), (0.7, 175.3, tz + 1.2), (-0.7, 175.3, tz + 1.2)],
        ]), conc, "son_ngoai_that", sheet="modern")

        # Steel cable anchor housing ribs along the upper mast & aviation beacon at 175.3 m
        add_t(box(3.8, 55.0, 5.2), steel, "inox", M(0, 143.0, tz), sheet="modern")
        add(cyl(0.25, 0.25, 2.2, 8), steel, M(0, 176.2, tz))
        add(sphere(0.45, 8), beacon, M(0, 177.4, tz))

        # --- Stay Cables (semi-fan system: 16 cables per plane per direction = 64 cables per pylon) ---
        # Anchor heights on mast: y = 118..170 m; anchor offsets on deck: ±24..±258 m on main side, ±24..±148 m on back side
        N_CABLES = 16
        for i in range(N_CABLES):
            u = i / (N_CABLES - 1)
            ym_anchor = 119.0 + u * 50.0
            # Main-span cable toward center (z = 0)
            z_main = tz - sz * (22.0 + u * 234.0)
            y_main = dh(z_main) + 0.5
            # Side-span cable toward outer span
            z_side = tz + sz * (22.0 + u * 136.0)
            y_side = dh(z_side) + 0.5
            for sx in (-1.0, 1.0):
                # Tower top anchor X slightly inset (±1.65 m), deck anchor at barrier line (±9.4 m)
                ax = sx * 1.65
                dx_d = sx * 9.4
                for zd, yd_a in ((z_main, y_main), (z_side, y_side)):
                    vx, vy, vz = dx_d - ax, yd_a - ym_anchor, zd - tz
                    clen = hypot(hypot(vx, vy), vz)
                    mx, my, mz = (ax + dx_d) / 2, (ym_anchor + yd_a) / 2, (tz + zd) / 2
                    # Align cylinder Y-axis along (vx, vy, vz)
                    pitch = atan2(hypot(vx, vz), vy)
                    yaw = atan2(vx, vz)
                    add(cyl(0.14, 0.14, clen, 5), steel, M(mx, my, mz, 0, yaw, 0) @ M(0, 0, 0, pitch, 0, 0))

    # --- Transition Piers (z = ±425 m) and Approach Piers (z = ±495 m) ---
    for pz in (-425.0, 425.0, -495.0, 495.0):
        yd = dh(pz)
        add_t(box(24.0, 5.5, 8.0), pier_moss, "be_da_cham", M(0, -1.2, pz), sheet="heritage")
        add_t(box(21.0, 3.0, 6.2), conc, "son_ngoai_that", M(0, yd - 3.6, pz), sheet="modern")
        for sx in (-1.0, 1.0):
            add_t(box(3.2, yd - 1.0, 4.2), conc, "son_ngoai_that", M(sx * 7.8, (yd - 1.0) / 2, pz), sheet="modern")

    # --- Deck Light Masts (every 45 m along central median) ---
    for k in range(-10, 11):
        lz = k * 45.0
        ly = dh(lz) + 0.85
        add_t(cyl(0.11, 0.11, 8.5, 6), steel, "inox", M(0, ly + 4.25, lz), sheet="modern")
        for sx in (-1.0, 1.0):
            add(box(1.8, 0.12, 0.12), steel, M(sx * 0.9, ly + 8.4, lz))
            add(box(0.55, 0.16, 0.28), lamp_c, M(sx * 1.65, ly + 8.28, lz))
