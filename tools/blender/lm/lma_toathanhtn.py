# --- Tòa Thánh Tây Ninh (Cao Đài Great Divine Temple / Holy See, 1933–1955) --------------------------------------
# Measured (vi.wikipedia "Tòa Thánh Tây Ninh", Wikidata Q10831162, read 2026-12-12):
#   - Built 1933–1955 in eclectic Asian-Baroque/Indochine style; ~97.5 m long × 22–26 m wide hall housing 9 stepped
#     sacred floor levels (Cửu Trùng Đài); twin 36 m tall front Bell & Drum towers (Lầu Chuông / Lầu Trống) flanking
#     the Hiệp Thiên Đài portico; central 25 m Nghinh Phong Đài tower crowned by celestial globe; rear octagonal
#     Bát Quái Đài sanctuary apse (~24 m dome).
#   - OpenStreetMap way/1410833383 (91.9 × 26.1 m, centroid 106.13349, 11.30387, long axis 91.6° W–E, West front
#     portico facing 271.6° toward the Holy See esplanade; road=0 m).
# Trim sheets: indochine:tuong_vang_kem, phao_chi, phao_chi_cornice, phao_chi_plinth, lan_can_sat, cua_chop_xanh,
# bong_gio_co, kinh_khung_go; heritage:ngoi_mui_hai, son_thep_vang, be_da_cham; modern:son_ngoai_that.
from math import radians


def _gable(w, l, h):
    return gable(w, l, h, y0=-h / 2)

def _mansard(w0, l0, h, w1, l1):
    return loft([
        [(-w0/2, -h/2, -l0/2), (w0/2, -h/2, -l0/2), (w0/2, -h/2, l0/2), (-w0/2, -h/2, l0/2)],
        [(-w1/2,  h/2, -l1/2), (w1/2,  h/2, -l1/2), (w1/2,  h/2, l1/2), (-w1/2,  h/2, l1/2)],
    ])


@landmark("lma_toathanhtn", "vn", "Q10831162",
          note="Tòa Thánh Tây Ninh: twin 36 m front bell/drum towers, Nghinh Phong tower, Cửu Trùng Đài nave & Bát Quái dome",
          ao_r=4.0, night="flood", pack="lma-vn-tayninh")
def lma_toathanhtn(A, L):
    anchor(A, "tayninh", "way/1410833383")
    BEAR = radians(271.6)  # West facade faces 271.6°; shifted -3.2 m along local Z so body aligns with way/1410833383 centroid
    F = frame(BEAR) @ M(0, 0, -3.2)
    A.front = BEAR

    ochre = mat_add("tt_ochre", "#f4de9c", 0.78, 0.0, "plaster")     # warm golden-ochre sacred stucco walls
    coral = mat_add("tt_coral", "#eba296", 0.76, 0.0, "plaster")     # iconic Cao Đài pastel coral-pink wall & piers
    jade = mat_add("tt_jade", "#9ad0c4", 0.70, 0.0, "plaster")       # turquoise/celadon sacred trim bands
    trim = mat_add("tt_trim", "#faf5e8", 0.65, 0.0, "plaster")       # white/ivory mouldings & phào chỉ cornices
    gold = mat_add("tt_gold", "#f2d674", 0.30, 0.85, "gilt")         # gilded spire globes, lotus & Divine Eye
    tile = mat_add("tt_tile", "#edd8ce", 0.56, 0.0, "tiles")         # ngói mũi hài roof tint
    shutter = mat_add("tt_shut", "#dce8dc", 0.60, 0.0, "wood")       # cua_chop_xanh shutters
    iron = mat_add("tt_iron", "#cfd8dc", 0.42, 0.85, "metal")        # lan_can_sat balcony grilles
    plinth = mat_add("tt_plinth", "#ccc4b4", 0.86, 0.0, "stone")     # stepped granite terrace base
    glass = mat_add("tt_glass", "#ffe49e", 0.24, 0.0, "glass")   # illuminated clerestory & sanctuary windows

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="indochine", tile_uv=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    # --- Stepped Stone Foundation Terrace (matches way/1410833383: x in [-11.5, +11.5], z in [-40, +48]) ---
    add_t(box(23.6, 0.90, 88.0), plinth, "be_da_cham", M(0, 0.45, 3.0), sheet="heritage")
    # Grand West entrance steps (+Z = +47.5..+50.5 m)
    for s in range(5):
        add_t(box(12.0, 0.18, 0.45), plinth, "be_da_cham", M(0, 0.09 + s * 0.18, 49.0 - s * 0.42), sheet="heritage")
    H0 = 0.90

    # --- Central Stepped Nave: Cửu Trùng Đài (z = -24..+34 m, length 58 m, width 20.4 m) ---
    # Side arcade colonnade galleries along both flanks + raised central clerestory nave
    add_t(box(20.6, 7.2, 58.0), coral, "tuong_vang_kem", M(0, H0 + 3.6, 5.0), sheet="indochine")
    add_t(box(21.2, 0.45, 58.6), trim, "phao_chi_cornice", M(0, H0 + 7.25, 5.0), sheet="indochine")
    # Stepped upper clerestory spine rising toward East sanctuary
    add_t(box(12.2, 4.4, 56.0), ochre, "tuong_vang_kem", M(0, H0 + 9.4, 4.0), sheet="indochine")
    add_t(box(12.8, 0.40, 56.6), trim, "phao_chi_cornice", M(0, H0 + 11.65, 4.0), sheet="indochine")

    # Side aisle roofs & upper nave gable roof
    for sx in (-1.0, 1.0):
        add_t(loft([
            [(sx * 5.9, H0 + 9.2, -24.0), (sx * 10.9, H0 + 7.2, -24.0), (sx * 10.9, H0 + 6.9, -24.0), (sx * 5.9, H0 + 8.9, -24.0)],
            [(sx * 5.9, H0 + 9.2,  34.0), (sx * 10.9, H0 + 7.2,  34.0), (sx * 10.9, H0 + 6.9,  34.0), (sx * 5.9, H0 + 8.9,  34.0)],
        ]), tile, "ngoi_mui_hai", sheet="heritage")
    add_t(_gable(13.4, 57.5, 3.8), tile, "ngoi_mui_hai", M(0, H0 + 13.7, 4.0), sheet="heritage")

    # 9-bay side colonnade arches, pink dragon columns & turquoise louvered/lattice windows
    for i in range(9):
        bz = -21.0 + i * 6.5
        for sx in (-1.0, 1.0):
            add_t(cyl(0.30, 0.30, 7.0, 10), coral, "phao_chi", M(sx * 10.45, H0 + 3.5, bz), sheet="indochine")
            add_t(box(0.22, 2.8, 1.6), shutter, "cua_chop_xanh", M(sx * 10.35, H0 + 3.8, bz + 3.25), sheet="indochine")
            add(box(0.18, 1.8, 1.8), glass, M(sx * 6.15, H0 + 9.8, bz + 1.5))
            add_t(box(0.22, 2.0, 2.0), trim, "bong_gio_co", M(sx * 6.20, H0 + 9.8, bz + 1.5), sheet="indochine")

    # --- Hiệp Thiên Đài West Front Portico & Twin 36 m Bell/Drum Towers (z = +34..+47 m) ---
    FZ = 39.5
    add_t(box(22.2, 13.5, 11.5), ochre, "tuong_vang_kem", M(0, H0 + 6.75, FZ), sheet="indochine")
    # Front balcony loggia & wrought-iron balustrade + grand arched portals
    for px in (-4.4, 0.0, 4.4):
        w = 3.2 if px == 0 else 2.2
        add(box(w, 4.4, 0.24), glass, M(px, H0 + 2.4, FZ + 5.75))
        add_t(box(w + 0.4, 4.8, 0.28), trim, "phao_chi", M(px, H0 + 2.4, FZ + 5.78), sheet="indochine")
    add_t(box(13.6, 0.42, 2.4), trim, "phao_chi_cornice", M(0, H0 + 6.8, FZ + 6.2), sheet="indochine")
    add_t(box(13.2, 0.95, 0.14), iron, "lan_can_sat", M(0, H0 + 7.45, FZ + 7.35), sheet="indochine")
    # Central upper porch gable + Golden Divine Eye (Thiên Nhãn) relief medallion
    add_t(_gable(12.2, 3.2, 4.2), coral, "phao_chi_cornice", M(0, H0 + 15.6, FZ + 4.4), sheet="indochine")
    add_t(cyl(1.35, 1.35, 0.30, 14), gold, "son_thep_vang", M(0, H0 + 11.2, FZ + 5.85, radians(90), 0, 0), sheet="heritage")
    add(cyl(0.65, 0.65, 0.34, 10), glass, M(0, H0 + 11.2, FZ + 5.90, radians(90), 0, 0))

    # Twin 36 m Multi-Tiered Square Towers (Lầu Chuông North & Lầu Trống South at x = ±8.2 m, z = +41 m)
    for sx in (-1.0, 1.0):
        tx, tz = sx * 8.2, 41.2
        # 4 stepped tower tiers climbing from y = H0 + 13.5 up to 31.0 m
        for lvl, (tw, y_b, th, col_t) in enumerate((
            (5.4, H0 + 13.5, 5.2, coral),
            (4.4, H0 + 18.7, 4.8, ochre),
            (3.4, H0 + 23.5, 4.2, jade),
            (2.5, H0 + 27.7, 3.6, ochre),
        )):
            add_t(box(tw, th, tw), col_t, "tuong_vang_kem", M(tx, y_b + th / 2, tz), sheet="indochine")
            add_t(box(tw + 0.55, 0.36, tw + 0.55), trim, "phao_chi_cornice", M(tx, y_b + th, tz), sheet="indochine")
            # Flaring Chinese-Indochine eaves skirt between upper levels
            add_t(_mansard(tw + 1.4, tw + 1.4, 1.15, tw - 0.1, tw - 0.1), tile, "ngoi_mui_hai",
                  M(tx, y_b + th + 0.55, tz), sheet="heritage")
            if lvl >= 1:
                add(box(tw * 0.45, th * 0.55, tw + 0.12), glass, M(tx, y_b + th * 0.5, tz))
                add(box(tw + 0.12, th * 0.55, tw * 0.45), glass, M(tx, y_b + th * 0.5, tz))
        # Gilded pyramid spire & celestial lotus ball reaching y = 36.2 m!
        add_t(cone(1.95, 3.6, 4), gold, "son_thep_vang", M(tx, H0 + 33.1, tz, 0, radians(45), 0), sheet="heritage")
        add(sphere(0.52, 10), gold, M(tx, H0 + 35.3, tz))

    # --- Central Nghinh Phong Đài Tower (z = +26.5 m, octagonal pavilion crowned by celestial globe) ---
    add_t(cyl(3.8, 3.8, 7.0, 8), coral, "tuong_vang_kem", M(0, H0 + 17.5, 26.5, 0, radians(22.5), 0), sheet="indochine")
    add_t(cyl(4.4, 4.4, 0.45, 8), trim, "phao_chi_cornice", M(0, H0 + 21.1, 26.5, 0, radians(22.5), 0), sheet="indochine")
    add_t(cone(4.2, 3.8, 8), gold, "son_thep_vang", M(0, H0 + 23.2, 26.5, 0, radians(22.5), 0), sheet="heritage")
    add(sphere(0.85, 10), gold, M(0, H0 + 25.8, 26.5))

    # --- East Octagonal Sanctuary Apse: Bát Quái Đài (z = -31.5 m, matching OSM wider East end) ---
    EZ = -31.5
    add_t(cyl(11.4, 11.4, 10.5, 8), ochre, "tuong_vang_kem", M(0, H0 + 5.25, EZ, 0, radians(22.5), 0), sheet="indochine")
    add_t(cyl(12.0, 12.0, 0.55, 8), trim, "phao_chi_cornice", M(0, H0 + 10.6, EZ, 0, radians(22.5), 0), sheet="indochine")
    add_t(cyl(8.2, 8.2, 5.2, 8), jade, "tuong_vang_kem", M(0, H0 + 13.4, EZ, 0, radians(22.5), 0), sheet="indochine")
    add_t(cone(9.4, 4.6, 8), tile, "ngoi_mui_hai", M(0, H0 + 18.2, EZ, 0, radians(22.5), 0), sheet="heritage")
    add_t(cone(3.6, 4.2, 8), gold, "son_thep_vang", M(0, H0 + 22.0, EZ, 0, radians(22.5), 0), sheet="heritage")
    add(sphere(0.72, 10), gold, M(0, H0 + 24.6, EZ))
