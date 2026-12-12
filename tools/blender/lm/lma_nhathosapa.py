# --- Nhà thờ đá Sa Pa (Our Lady of the Rosary Stone Church, 1926) -----------------------------------------------------
# Measured: OpenStreetMap way/1379648108 (Our Lady of Rosary Church - Sapa Catholic Parish, 103.84228, 22.33512,
# 40.0 × 13.0 m cruciform nave along NW–SE axis 130.7°, main facade & square bell tower facing NW 310.7° toward
# Sa Pa Town Square; road 64.5 m).
# Visual & architectural features: Built 1926 from chiselled local grey limestone bonded with sand-lime-molasses mortar;
# Romanesque/Gothic vaulted stone facade, 20 m square front bell tower crowned with stone cross & louvered belfry,
# pointed Gothic lancet windows with warm stained glass, stepped stone side buttresses, and moss-weathered pitched tile roof.
# Trim sheets: heritage:be_da_cham & vua_voi_reu, highland:sa_thach_cham, indochine:ngoi_ta_reu, kinh_khung_go, cua_chop_xanh.
from math import radians


def _gable(w, l, h):
    return gable(w, l, h, y0=-h / 2)


@landmark("lma_nhathosapa", "vn", "Nhà thờ đá Sa Pa",
          note="Sa Pa Stone Church (1926): dressed ashlar stone Gothic nave, 20 m bell tower, pointed lancets & moss roof",
          ao_r=3.0, night="flood", pack="lma-vn-sapa")
def lma_nhathosapa(A, L):
    anchor(A, "sapa", "way/1379648108")
    BEAR = radians(310.7)
    F = frame(BEAR)
    A.front = BEAR

    ashlar = mat_add("sp_ashlar", "#c8c2b4", 0.90, 0.0, "stone")     # chiselled grey limestone walls (be_da_cham tint)
    sand = mat_add("sp_sand", "#b8b0a2", 0.92, 0.0, "stone")         # carved quoins & buttress caps
    moss = mat_add("sp_moss", "#9da392", 0.92, 0.0, "moss")          # mountain mist lichen plinth
    trim = mat_add("sp_trim", "#dcd6c8", 0.84, 0.0, "stone")         # arched window moldings & string courses
    tile = mat_add("sp_tile", "#d6ccc2", 0.62, 0.0, "tiles")         # weathered mountain moss roof tiles (ngoi_ta_reu)
    glass = mat_add("sp_glass", "#ffdd8e", 0.25, 0.0, "glass")   # warm interior sanctuary stained glass
    frame_g = mat_add("sp_frame", "#d0cab8", 0.60, 0.0, "wood")      # lancet frames
    shutter = mat_add("sp_shut", "#dce2d4", 0.65, 0.0, "wood")       # belfry wood louvers
    wood_d = mat_add("sp_wood", "#5a3c28", 0.72, 0.0, "wood")        # heavy oak church portal doors
    pave = mat_add("sp_pave", "#bab2a2", 0.90, 0.0, "paving")        # stone courtyard terrace

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="heritage", tile_uv=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    # --- Compact Stone Terrace Plinth (13.0 × 38.0 m footprint, inside 40 × 13 m OSM outline) ---
    add_t(box(12.6, 0.55, 37.0), moss, "vua_voi_reu", M(0, 0.275, 0), sheet="heritage")
    add_t(box(12.2, 0.14, 36.4), pave, "be_da_cham", M(0, 0.58, 0), sheet="heritage")
    H0 = 0.65

    # Front entry stone steps (+Z toward Sân Quần square)
    for s in range(4):
        add_t(box(5.6, 0.16, 0.42), sand, "be_da_cham", M(0, 0.08 + s * 0.16, 18.8 - s * 0.36), sheet="heritage")

    # --- Main Stone Nave (10.2 m wide × 28.5 m long × 7.6 m wall height, centered z = -1.5 m) ---
    NW, NL, NH = 10.2, 28.5, 7.6
    add_t(box(NW, NH, NL), ashlar, "be_da_cham", M(0, H0 + NH / 2, -1.5), sheet="heritage")
    # Small projecting stone transepts near sanctuary (z = -9.5 m, total width 12.6 m)
    add_t(box(12.6, NH - 0.4, 7.5), sand, "sa_thach_cham", M(0, H0 + (NH - 0.4) / 2, -9.5), sheet="highland")
    add_t(_gable(8.2, 13.2, 4.0), tile, "ngoi_ta_reu", M(0, H0 + NH + 1.6, -9.5, 0, radians(90), 0), sheet="indochine")

    # Side stone buttresses, upper cornice & Gothic arched lancet windows along both nave flanks
    for kz in (-4.5, -0.5, 3.5, 7.5, 11.5):
        for sx in (-1.0, 1.0):
            add_t(box(0.70, NH - 0.6, 0.65), sand, "sa_thach_cham", M(sx * (NW / 2 + 0.18), H0 + (NH - 0.6) / 2, kz), sheet="highland")
            if kz < 11.5:
                wz = kz + 2.0
                add(box(0.16, 3.1, 1.15), glass, M(sx * (NW / 2 + 0.02), H0 + 3.9, wz))
                add_t(box(0.20, 3.3, 1.32), frame_g, "kinh_khung_go", M(sx * (NW / 2 + 0.04), H0 + 3.9, wz), sheet="indochine")
                add_t(_gable(1.4, 0.24, 0.72), trim, "be_da_cham", M(sx * (NW / 2 + 0.06), H0 + 5.85, wz, 0, radians(90), 0), sheet="heritage")

    # Steep nave slate/moss tiled gable roof
    R0 = H0 + NH
    add_t(_gable(NW + 1.0, NL + 0.8, 5.2), tile, "ngoi_ta_reu", M(0, R0 + 2.6, -1.5), sheet="indochine")

    # Polygonal sanctuary apse at rear (-Z = -16.5 m)
    add_t(cyl(4.4, 4.4, NH - 0.6, 6), ashlar, "be_da_cham", M(0, H0 + (NH - 0.6) / 2, -16.0), sheet="heritage")
    add_t(cone(4.8, 3.8, 6), tile, "ngoi_ta_reu", M(0, R0 + 1.3, -16.0), sheet="indochine")

    # --- Iconic 20 m Front Square Stone Bell Tower & Twin Portal Buttresses (+Z at z = +14.2 m) ---
    TZ = 14.4
    # Flanking slanted stone facade wings connecting nave to tower
    for sx in (-1.0, 1.0):
        add_t(box(2.6, 6.8, 3.6), ashlar, "be_da_cham", M(sx * 3.8, H0 + 3.4, TZ - 0.4), sheet="heritage")
        add_t(_gable(3.0, 4.0, 2.2), tile, "ngoi_ta_reu", M(sx * 3.8, H0 + 7.9, TZ - 0.4), sheet="indochine")

    # Bell tower lower + mid stone shaft (5.4 × 5.4 m rising 14.5 m above plinth)
    add_t(box(5.4, 14.5, 5.4), ashlar, "be_da_cham", M(0, H0 + 7.25, TZ), sheet="heritage")
    # Corner stone buttress pilasters & horizontal string courses
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            add_t(box(0.55, 14.6, 0.55), sand, "sa_thach_cham", M(sx * 2.55, H0 + 7.3, TZ + sz * 2.55), sheet="highland")
    for cy in (4.8, 9.6, 14.3):
        add_t(box(5.8, 0.35, 5.8), trim, "be_da_cham", M(0, H0 + cy, TZ), sheet="heritage")

    # Pointed Gothic oak entrance portal & glowing rose window above (+Z)
    add_t(box(2.3, 3.4, 0.35), wood_d, "cua_buc_ban", M(0, H0 + 1.7, TZ + 2.65), sheet="heritage")
    add(box(1.5, 2.5, 0.12), glass, M(0, H0 + 1.4, TZ + 2.78))
    add_t(_gable(2.8, 0.45, 1.8), trim, "be_da_cham", M(0, H0 + 4.3, TZ + 2.75), sheet="heritage")
    add(cyl(1.15, 1.15, 0.22, 14), glass, M(0, H0 + 7.2, TZ + 2.68, radians(90), 0, 0))
    add_t(cyl(1.32, 1.32, 0.18, 14), trim, "be_da_cham", M(0, H0 + 7.2, TZ + 2.65, radians(90), 0, 0), sheet="heritage")

    # Upper belfry arch louvers on all 4 faces (y = H0 + 11.8 m)
    for ang in (0, 90, 180, 270):
        bm = M(0, H0 + 12.0, TZ, 0, radians(ang), 0)
        add_t(box(2.0, 3.2, 0.22), shutter, "cua_chop_xanh", bm @ M(0, 0, 2.66), sheet="indochine")
        add(box(1.2, 2.0, 0.08), glass, bm @ M(0, 0, 2.60))

    # Steep 4-sided stone/tile spire + French Gothic stone cross at 20.5 m apex
    add_t(cone(3.85, 5.2, 4), tile, "ngoi_ta_reu", M(0, H0 + 17.1, TZ, 0, radians(45), 0), sheet="indochine")
    add_t(box(0.22, 2.2, 0.22), trim, "be_da_cham", M(0, H0 + 20.4, TZ), sheet="heritage")
    add_t(box(1.15, 0.22, 0.22), trim, "be_da_cham", M(0, H0 + 20.7, TZ), sheet="heritage")
