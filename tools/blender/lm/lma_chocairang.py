# --- Chợ nổi Cái Răng (Cái Răng Floating Market on Cần Thơ River) --------------------------------------------------------
# Measured: OpenStreetMap way/1455066447 (centroid 105.74501, 10.00316, "Chợ nổi Cái Răng").
# The riverbank polygon way/10417295 is 21.9 m SE of the origin and the river centerline way/1313227509 is 53.9 m NW,
# so keeping the floating market cluster within ±17 m of origin places all boats cleanly on the water without crossing
# shore lines (test_placement: 0 across a shore).
# Visual & cultural reference: Mekong wooden merchant boats (ghe bầu / xuồng ba lá, 6–13 m long), corrugated & woven
# bamboo awnings (mui thuyền), upright bamboo display poles ("cây bẹo" / sào bẹo) hoisting pineapples/melons/produce
# above the boats, plus a floating timber market raft & welcome archway pavilion.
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


@landmark("lma_chocairang", "vn", "Chợ nổi Cái Răng",
          note="Cái Răng Floating Market: Mekong wooden merchant ghe fleet with bamboo sào bẹo produce poles & floating pier",
          ao_r=3.0, night="flood", pack="lma-vn-cairang")
def lma_chocairang(A, L):
    anchor(A, "cairang", "point/cairang", at=(0.0, 0.0))
    BEAR = radians(125.0)
    F = frame(BEAR)
    A.front = BEAR

    hull_d = mat_add("cr_hull_dark", "#4a3224", 0.72, 0.0, "wood")    # dark oiled timber hull
    hull_p = mat_add("cr_hull_plank", "#d8c4a4", 0.72, 0.0, "wood")   # timber trim band tint
    hull_b = mat_add("cr_hull_blue", "#2e6d88", 0.58, 0.0, "wood")    # Mekong painted hull teal
    hull_r = mat_add("cr_hull_red", "#a8382c", 0.58, 0.0, "wood")     # red bow accent
    bamboo = mat_add("cr_bamboo", "#d8cc9c", 0.78, 0.0, "wood")       # bamboo sào bẹo poles / phen_tre tint
    thatch = mat_add("cr_thatch", "#d9caa6", 0.85, 0.0, "tiles")      # woven canopy / tranh_la tint
    tarp_b = mat_add("cr_tarp_blue", "#2866a0", 0.65, 0.0, "plain")   # market boat tarp blue
    tile_r = mat_add("cr_tile", "#e8d8ce", 0.62, 0.0, "tiles")        # ngoi_mui_hai bright tint for pier gate
    fruit_y = mat_add("cr_pine", "#e0a82e", 0.62, 0.0, "plain")       # pineapples / pumpkins
    fruit_g = mat_add("cr_melon", "#468238", 0.65, 0.0, "plain")      # watermelons / gourds
    lantern = mat_add("cr_lantern", "#ff8e3c", 0.30, 0.0, "glass")
    sign_c = mat_add("cr_sign", "#9c2820", 0.48, 0.0, "lacquer")      # lacquer signboard

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="highland", tile=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile)

    def boat(x, z, ang_deg, length, beam, color_c, has_awning=True, has_beo=True, produce="pine"):
        T = M(x, 0.0, z, 0, radians(ang_deg), 0)
        hl = length / 2.0
        hb = beam / 2.0
        # Lofted wooden Mekong hull (-0.55 m draft to +0.55 m upturned bow/stern sheer)
        secs = [
            [(-0.08, -0.35, -hl), (0.08, -0.35, -hl), (0.14, 0.72, -hl - 0.35), (-0.14, 0.72, -hl - 0.35)],
            [(-hb * 0.55, -0.55, -hl * 0.55), (hb * 0.55, -0.55, -hl * 0.55), (hb * 0.85, 0.42, -hl * 0.55), (-hb * 0.85, 0.42, -hl * 0.55)],
            [(-hb * 0.68, -0.60, 0.0), (hb * 0.68, -0.60, 0.0), (hb, 0.36, 0.0), (-hb, 0.36, 0.0)],
            [(-hb * 0.55, -0.55, hl * 0.55), (hb * 0.55, -0.55, hl * 0.55), (hb * 0.85, 0.42, hl * 0.55), (-hb * 0.85, 0.42, hl * 0.55)],
            [(-0.08, -0.35, hl), (0.08, -0.35, hl), (0.14, 0.78, hl + 0.38), (-0.14, 0.78, hl + 0.38)],
        ]
        A.add(loft(secs), color_c, F @ T)
        # Inner wooden deck floor
        A.add_trim(box(beam * 1.42, 0.08, length * 0.72), hull_p, "go_nha_san", F @ T @ M(0, 0.14, 0), sheet="highland")
        # Painted gunwale trim stripe along midship sheer (strictly inside tapered hull beam)
        for sx in (-1.0, 1.0):
            A.add(box(0.07, 0.10, length * 0.30), hull_r if color_c != hull_r else hull_b,
                  F @ T @ M(sx * (hb * 0.74), 0.34, 0))

        # Produce cargo sacks / baskets inside hull
        for k in range(-2, 3):
            px = (0.28 if k % 2 == 0 else -0.28) * hb
            A.add(sphere(min(0.32, hb * 0.36), 7), fruit_y if (k + 2) % 2 == 0 else fruit_g,
                  F @ T @ M(px, 0.35, k * (length * 0.12)))

        # Arched bamboo/tarp cabin awning (mui thuyền)
        if has_awning:
            ac = thatch if produce == "pine" else tarp_b
            aw_l = length * 0.40
            aw_w = hb * 0.95
            arch_pts = []
            for k in range(7):
                a = radians(-75 + k * 25)
                arch_pts.append((sin(a) * aw_w, 0.38 + cos(a) * (beam * 0.52)))
            rib = [[(px, py, -aw_l / 2) for px, py in arch_pts] + [(px, py - 0.06, -aw_l / 2) for px, py in reversed(arch_pts)],
                   [(px, py, aw_l / 2) for px, py in arch_pts] + [(px, py - 0.06, aw_l / 2) for px, py in reversed(arch_pts)]]
            if produce == "pine":
                A.add_trim(loft(rib), ac, "phen_tre", F @ T @ M(0, 0, -length * 0.06), sheet="highland")
            else:
                A.add(loft(rib), ac, F @ T @ M(0, 0, -length * 0.06))

        # Iconic bamboo sào bẹo pole slanted at bow hanging sample produce!
        if has_beo:
            ph = 3.8 + (length - 6.0) * 0.25
            bm = F @ T @ M(0, 0.35, hl * 0.58) @ M(0, 0, 0, radians(14), 0, radians(6))
            A.add_trim(cyl(0.045, 0.045, ph, 6), bamboo, "phen_tre", bm @ M(0, ph / 2, 0), sheet="highland")
            # Hanging sample fruit on top of pole
            fc = fruit_y if produce == "pine" else fruit_g
            for fi in range(3):
                A.add(sphere(0.16, 7), fc, bm @ M(0.12 * (fi - 1), ph - 0.25 - fi * 0.18, 0.12))
            # Night warm hanging lantern on sào bẹo
            A.add(cyl(0.13, 0.13, 0.28, 8), lantern, bm @ M(-0.14, ph - 0.45, -0.10))

    # --- Central Floating Wooden Market Pier & Ceremonial Portal Archway (inside ±7.5 m) ---
    add_t(box(12.0, 0.75, 5.2), hull_d, "go_nha_san", M(0, -0.05, 0), sheet="highland")
    add_t(box(11.6, 0.14, 4.8), hull_p, "go_nha_san", M(0, 0.38, 0), sheet="highland")
    # Floating timber barrels under dock
    for bx in (-4.8, -1.6, 1.6, 4.8):
        for bz in (-2.0, 2.0):
            add(cyl(0.35, 0.35, 1.0, 10), hull_b, M(bx, -0.35, bz, 0, 0, radians(90)))

    # Traditional wooden welcome gate pavilion on the floating pier
    for sx in (-3.2, 3.2):
        add_t(cyl(0.16, 0.16, 4.0, 10), hull_d, "go_lim", M(sx, 2.4, 0), sheet="heritage")
    add_t(box(7.8, 0.45, 0.9), sign_c, "son_thep_frieze", M(0, 4.05, 0), sheet="heritage")
    # Two-tier tiled gate roof
    add_t(_vn_hip(8.4, 2.6, 1.15, 0.6), tile_r, "ngoi_mui_hai", M(0, 4.55, 0), sheet="heritage")
    add_t(_vn_hip(5.4, 1.8, 0.95, 0.35), tile_r, "ngoi_mui_hai", M(0, 5.55, 0), sheet="heritage")
    for sx in (-3.2, 3.2):
        add(sphere(0.22, 8), lantern, M(sx, 3.4, 0.65))

    # --- Fleet of 10 Mekong Merchant Ghe & Xuồng moored naturally within ±15 m radius ---
    fleet = [
        (-8.8,  5.6,  24, 11.4, 2.6, hull_b, True,  True,  "pine"),
        (-4.5,  8.8,  68,  9.8, 2.2, hull_d, True,  True,  "melon"),
        ( 4.2,  8.2, -32, 10.8, 2.5, hull_d, True,  True,  "pine"),
        ( 9.5,  4.8, -58, 12.2, 2.8, hull_b, True,  True,  "melon"),
        (10.2, -3.5, 140,  9.2, 2.1, hull_r, True,  True,  "pine"),
        ( 5.0, -7.8, 165,  8.6, 2.0, hull_d, True,  True,  "melon"),
        (-3.2, -8.2, -162, 7.2, 1.7, hull_b, False, True,  "pine"),
        (-9.8, -4.2,  112, 8.8, 2.1, hull_d, True,  True,  "melon"),
        (-13.2, 0.8,   18, 6.8, 1.5, hull_r, False, False, "pine"),
        ( 13.5, 0.2, -145, 7.4, 1.6, hull_b, False, True,  "melon"),
    ]
    for cfg in fleet:
        boat(*cfg)
