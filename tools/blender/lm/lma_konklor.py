# --- Nhà rông Kon Klor (Ba Na Communal Stilt House, Kon Tum, rebuilt 2010–2011) -------------------------------------
# Measured: OpenStreetMap node/4133919102 (108.03442, 14.34824, road 34.6 m). Traditional Ba Na communal Rông house
# on timber stilts: ~17 m long × 6.8 m main floor (+ overhanging veranda deck ~19 × 9.5 m), stilt deck at y = 2.6 m,
# towering steep parabolic axe-blade thatch roof rising to y = 22.0 m with crossed ridge gable horns & sun totems.
# Materials: highland:tranh_la & tranh_la_eave (thatch roof & skirt), highland:go_nha_san (ironwood stilts & crossbeams),
# highland:phen_tre (woven bamboo walls), heritage:be_da_cham (courtyard stone pads & boundary blocks).
from math import radians, sin, cos


@landmark("lma_konklor", "vn", "Nhà rông Kon Klor",
          note="Nhà rông Kon Klor: towering 22 m Ba Na axe-blade thatch roof on hardwood stilts with woven bamboo walls",
          ao_r=3.0, night="flood", pack="lma-vn-kontum")
def lma_konklor(A, L):
    anchor(A, "kontum", "node/4133919102", at=(1176.8, 193.2))
    BEAR = radians(180.0)
    F = frame(BEAR)
    A.front = BEAR

    timber = mat_add("kr_timber", "#967456", 0.78, 0.0, "wood")     # dark ironwood stilts & rails (go_nha_san tint)
    deck_w = mat_add("kr_deck", "#c8a982", 0.76, 0.0, "wood")       # bamboo/wood veranda floor
    bamboo = mat_add("kr_bamboo", "#ded2a8", 0.80, 0.0, "wood")     # woven bamboo walls (phen_tre bright tint)
    thatch = mat_add("kr_thatch", "#e2d4b0", 0.90, 0.0, "tiles")    # coarse grass thatch roof (tranh_la bright tint)
    totem = mat_add("kr_totem", "#b83c2a", 0.65, 0.0, "wood")       # painted Ba Na red/ochre ridge totem
    stone = mat_add("kr_stone", "#bcb4a4", 0.88, 0.0, "stone")      # column footing stones
    pave = mat_add("kr_pave", "#c4b092", 0.90, 0.0, "paving")       # beaten earth/laterite courtyard apron
    hearth = mat_add("kr_hearth", "#ffb050", 0.25, 0.0, "glass")

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="highland", tile=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile)

    # --- Compact Laterite & Stone Courtyard Apron (23 × 14 m, well off roads) ---
    add_t(box(23.0, 0.14, 14.0), pave, "da_ong", M(0, 0.04, 0), sheet="heritage")

    # --- Hardwood Stilts Grid (7 bays X × 3 rows Z, deck at y = 2.6 m) ---
    H_DECK = 2.6
    xs = [-7.8 + i * 2.6 for i in range(7)]
    zs = [-2.9, 0.0, 2.9]
    for cx in xs:
        for cz in zs:
            add_t(box(0.70, 0.22, 0.70), stone, "be_da_cham", M(cx, 0.16, cz), sheet="heritage")
            add_t(cyl(0.19, 0.19, H_DECK + 0.1, 10), timber, "go_nha_san", M(cx, H_DECK / 2 + 0.1, cz), sheet="highland")
    # Longitudinal & transverse under-floor beams + diagonal X-bracing
    for cz in zs:
        add_t(box(16.8, 0.24, 0.24), timber, "go_nha_san", M(0, H_DECK - 0.15, cz), sheet="highland")
    for cx in xs:
        add_t(box(0.24, 0.24, 7.6), timber, "go_nha_san", M(cx, H_DECK - 0.15, 0), sheet="highland")
    for sx in (-1.0, 1.0):
        for cx in (-5.2, 0.0, 5.2):
            add_t(box(0.14, 2.9, 0.14), timber, "go_nha_san",
                  M(cx, H_DECK * 0.5, sx * 2.9, 0, 0, radians(38 * sx)), sheet="highland")

    # --- Timber & Bamboo Stilt Veranda Platform (18.4 × 8.8 m) + Two Notched-Log Ladders (+Z Front) ---
    add_t(box(18.4, 0.20, 8.8), deck_w, "go_nha_san", M(0, H_DECK + 0.10, 0), sheet="highland")
    # Veranda perimeter bamboo railings on front (+Z) & ends
    add_t(box(18.2, 0.10, 0.12), timber, "go_nha_san", M(0, H_DECK + 1.05, 4.25), sheet="highland")
    for bx in range(-8, 9, 2):
        if abs(bx) not in (3,):
            add_t(cyl(0.05, 0.05, 0.90, 6), timber, "go_nha_san", M(bx, H_DECK + 0.60, 4.25), sheet="highland")

    # Twin carved wooden Ba Na notched-log ladders (one men's, one women's entrance on +Z side)
    for lx in (-3.2, 3.2):
        # Diagonal stair stringer (ground z=6.6 -> deck z=4.3)
        add_t(box(1.15, 0.18, 3.65), timber, "go_nha_san",
              M(lx, H_DECK * 0.5 + 0.1, 5.45, radians(-38), 0, 0), sheet="highland")
        # Carve step blocks along ramp
        for s in range(7):
            u = s / 6.0
            add_t(box(1.05, 0.14, 0.24), timber, "go_nha_san", M(lx, 0.35 + u * 2.1, 6.5 - u * 2.0), sheet="highland")
        # Handrail poles with carved moon finial top
        for sx in (-0.58, 0.58):
            add_t(cyl(0.055, 0.055, 3.7, 6), timber, "go_nha_san",
                  M(lx + sx, H_DECK * 0.5 + 0.65, 5.45, radians(-38), 0, 0), sheet="highland")

    # --- Main Longhouse Room (14.6 × 5.8 m, walls y = H_DECK+0.2 -> H_DECK+2.6 m) ---
    W_H, D_H, H_W = 14.6, 5.8, 2.4
    add_t(box(W_H, H_W, D_H), bamboo, "phen_tre", M(0, H_DECK + 0.2 + H_W / 2, 0), sheet="highland")
    # Entrance doors & warm hearth glow inside
    for lx in (-3.2, 3.2):
        add_t(box(1.1, 1.9, 0.14), timber, "go_nha_san", M(lx, H_DECK + 1.15, D_H / 2 + 0.04), sheet="highland")
        add(box(0.75, 1.4, 0.08), hearth, M(lx, H_DECK + 1.05, D_H / 2 + 0.09))

    # --- Towering Parabolic Axe-Blade Roof (eaves y = 4.6 m up to ridge y = 22.0 m!) ---
    # Lofted across 9 vertical levels so the steep concave "lưỡi rìu" sweep reads crisply from every angle!
    ROOF_LEVELS = [
        # (y, half_x_along_ridge, half_z_width)
        ( 4.1, 10.6, 4.6),   # sweeping overhang skirt flares OUT past ends!
        ( 5.6,  9.2, 3.4),
        ( 7.8,  8.3, 2.45),
        (10.5,  7.7, 1.72),
        (13.5,  7.4, 1.12),
        (16.6,  7.5, 0.62),
        (19.6,  8.1, 0.26),  # subtle upward wing flare near peak
        (21.8,  8.7, 0.07),  # crisp blade ridge!
    ]
    secs = [[(-hx, y, -hz), (hx, y, -hz), (hx, y, hz), (-hx, y, hz)] for y, hx, hz in ROOF_LEVELS]
    add_t(loft(secs), thatch, "tranh_la", sheet="highland")

    # Eave fringe band along lower edge (y = 3.8..4.6 m)
    eave_secs = [
        [(-10.8, 3.75, -4.75), (10.8, 3.75, -4.75), (10.8, 3.75, 4.75), (-10.8, 3.75, 4.75)],
        [(-10.55, 4.35, -4.58), (10.55, 4.35, -4.58), (10.55, 4.35, 4.58), (-10.55, 4.35, 4.58)],
    ]
    add_t(loft(eave_secs), thatch, "tranh_la_eave", sheet="highland")

    # Crossed timber ridge pole, decorative diamond ridge bindings, & sun/bird totems at both ends (y = 21.8 m)
    add_t(cyl(0.14, 0.14, 18.4, 8), timber, "go_nha_san", M(0, 21.85, 0, 0, 0, radians(90)), sheet="highland")
    for sx in (-1.0, 1.0):
        tx = sx * 8.65
        for sa in (-1.0, 1.0):
            add_t(box(0.14, 2.3, 0.18), totem, "go_nha_san",
                  M(tx, 22.1, sa * 0.35, radians(sa * 26), 0, radians(-sx * 16)), sheet="highland")
        # Traditional Ba Na carved sun star plaque on end gable
        add(cyl(0.55, 0.55, 0.14, 12), totem, M(tx - sx * 0.25, 20.4, 0, 0, 0, radians(90)))
