# --- Cầu Cần Thơ (Cần Thơ Cable-Stayed Bridge over Hậu River, 2004–2010) ----------------------------------------------
# Measured (vi.wikipedia "Cầu Cần Thơ", en.wikipedia "Can Tho Bridge", Structurae, read 2026-12-12):
#   - Total bridge length 2,750 m (main bridge 1,090 m: 40 + 150 + 550 + 150 + 40 m cable-stayed / transition spans);
#   - Main cable-stayed span: 550 m (longest main span in Southeast Asia at opening, 2010);
#   - Two inverted-Y concrete pylons: 175.3 m high above pile caps (approx. 170 m above deck/river datum),
#     spanning width 23.1 m (4 motor lanes + 2 mixed lanes + side walkways);
#   - Navigation clearance: 39 m above Hậu River high water (model deck crowns at y = 39.5 m over main span).
# OpenStreetMap: way/908825458 (bridge polygon, centroid 105.81214, 10.03445, long axis 50.8° SW–NE) & way/566126248.
# Modelled: the two pylons and the 128 stay cables alone. The deck, its asphalt, parapets and piers are the street
# squares' own (world/bridges.js), at the height of web/dev/streets road heights: one deck, one owner (2026-12-30; the
# model brought a second deck, and stood 355 m south-west of its place, at the middle of the whole 2,750 m bridge).
# Place: the middle between the two pylons on the map (web/data/game/portals.json spans, checked by eye on Google's
# satellite view 2026-12-30), 1.45 m across to the middle between the two carriageways.
# Drawn, not measured: the legs stand 18.9 m out at the deck (real deck 23.1 m wide), because the map's two carriageways
# lie 17 m apart and are drawn 12.5 m wide each: nearer in they would stand in the lanes.
from math import radians, hypot


@landmark("lma_caucantho", "vn", "Cầu Cần Thơ",
          note="Cần Thơ Bridge: 550 m main cable-stayed span, twin 175.3 m inverted-Y pylons, 128 fan stays",
          ao_r=6.0, night="flood", pack="lma-vn-cantho")
def lma_caucantho(A, L):
    anchor(A, "cantho", "way/908825458", at=(62.21, 48.34))
    BEAR = radians(50.9)
    F = frame(BEAR)
    A.front = BEAR

    conc = mat_add("cct_conc", "#edeae2", 0.78, 0.0, "stone")         # white/off-white concrete trim tint
    pier_moss = mat_add("cct_pier_moss", "#d5d3c6", 0.88, 0.0, "moss") # weathered pile-cap waterline band
    steel = mat_add("cct_steel", "#dde2e6", 0.28, 0.88, "metal")       # stay cables & stainless poles
    beacon = mat_add("cct_beacon", "#ff4a3a", 0.25, 0.0, "glass")  # aviation beacons

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="modern", tile=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile)

    # The road's height over the river along Z, from the middle outwards (m; the solved heights of ways 166552096 and
    # 566126248 in vnciv_road_heights_4f624f6ce0, the two sides alike within 0.3 m)
    TP = 275.0   # main tower Z positions (550 m main span)
    ROAD = [(0.0, 41.5), (55.0, 41.5), (110.0, 41.0), (165.0, 39.7), (220.0, 37.6), (275.0, 35.2), (330.0, 33.0), (385.0, 30.5), (440.0, 28.2)]
    EDGE = 16.15  # the parapets' middle, from the bridge's axis

    def dh(z):
        z = abs(z)
        for (u0, h0), (u1, h1) in zip(ROAD, ROAD[1:]):
            if z <= u1:
                return h0 + (h1 - h0) * (z - u0) / (u1 - u0)
        return ROAD[-1][1]

    # --- Twin 175.3 m Inverted-Y Main Pylons (at z = ±275 m) ---
    # Each pylon: massive pile cap (-4..+3.5), twin lower flared legs meeting at y = 108 m (above the road, 35 m),
    # tapering vertical single upper mast from y = 108 m to 175.3 m where the cables anchor.
    for sz in (-1.0, 1.0):
        tz = sz * TP
        yd = dh(tz)

        # Submerged/river pile cap & pointed nose fenders (min y = -4.0 m)
        add_t(box(48.0, 7.5, 16.0), pier_moss, "be_da_cham", M(0, -0.25, tz), sheet="heritage")
        add_t(box(46.0, 2.2, 13.5), conc, "son_ngoai_that", M(0, 4.4, tz), sheet="modern")
        for sx in (-1.0, 1.0):
            add_t(cyl(3.2, 3.2, 7.5, 14), pier_moss, "sa_thach_cham", M(sx * 24.0, -0.25, tz), sheet="highland")

        # Lower outward legs (y = 4.5 -> the road, center x = ±20.2 -> ±18.9 m)
        for sx in (-1.0, 1.0):
            # Lower pier leg up to lower crossbeam
            add_t(loft([
                [(sx * 20.2 - 2.6, 4.5, tz - 3.6), (sx * 20.2 + 2.6, 4.5, tz - 3.6),
                 (sx * 20.2 + 2.6, 4.5, tz + 3.6), (sx * 20.2 - 2.6, 4.5, tz + 3.6)],
                [(sx * 18.9 - 2.3, yd - 1.5, tz - 3.2), (sx * 18.9 + 2.3, yd - 1.5, tz - 3.2),
                 (sx * 18.9 + 2.3, yd - 1.5, tz + 3.2), (sx * 18.9 - 2.3, yd - 1.5, tz + 3.2)],
                # Diagonal convergence from deck (y = 34) to Y-junction (y = 108)
                [(sx * 1.9 - 1.8, 108.0, tz - 2.7), (sx * 1.9 + 1.8, 108.0, tz - 2.7),
                 (sx * 1.9 + 1.8, 108.0, tz + 2.7), (sx * 1.9 - 1.8, 108.0, tz + 2.7)],
            ]), conc, "son_ngoai_that", sheet="modern")

        # Crossbeam under the streets' slab (0.67 m thick under the road's height)
        add_t(box(36.0, 3.4, 5.4), conc, "son_ngoai_that", M(0, yd - 2.5, tz), sheet="modern")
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
                # Tower top anchor X slightly inset (±1.65 m), deck anchor in the parapet
                ax = sx * 1.65
                dx_d = sx * EDGE
                for zd, yd_a in ((z_main, y_main), (z_side, y_side)):
                    vx, vy, vz = dx_d - ax, yd_a - ym_anchor, zd - tz
                    clen = hypot(hypot(vx, vy), vz)
                    mx, my, mz = (ax + dx_d) / 2, (ym_anchor + yd_a) / 2, (tz + zd) / 2
                    # Align cylinder Y-axis along (vx, vy, vz)
                    pitch = atan2(hypot(vx, vz), vy)
                    yaw = atan2(vx, vz)
                    add(cyl(0.14, 0.14, clen, 5), steel, M(mx, my, mz, 0, yaw, 0) @ M(0, 0, 0, pitch, 0, 0))
