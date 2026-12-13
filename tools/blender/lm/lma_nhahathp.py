# --- Nhà hát Lớn Hải Phòng (Haiphong Municipal Opera House, 1904–1912) -----------------------------------------------
# Measured: Wikidata Q5639462 (hai-phong scene row hai-phong:q5639462, OpenStreetMap way/242055606, 49.2 × 28.9 m,
# centroid -175.3, -806.0 m, 4 building:parts, axis 179.6°, front portico facing South 179.6° onto Opera House Square).
# Visual & architectural features: French Beaux-Arts neoclassical opera house: rusticated limestone ground base &
# grand southern steps, 4 paired Corinthian/Ionic facade portico columns carrying an ornate triangular pediment +
# tympanum cartouche, arched upper balcony doors with wrought-iron balustrades (indochine:lan_can_sat), cream-yellow
# French stucco walls (tuong_vang_kem), projecting white/cream cornices (phao_chi_cornice), and steep weathered
# slate mansard roofs (ngoi_ta_reu) over front vestibule, side carriage wings & taller auditorium stage flytower.
from math import radians


def _gable(w, l, h):
    return gable(w, l, h, y0=-h / 2)

def _mansard(w0, l0, h, w1, l1):
    return loft([
        [(-w0/2, -h/2, -l0/2), (w0/2, -h/2, -l0/2), (w0/2, -h/2, l0/2), (-w0/2, -h/2, l0/2)],
        [(-w1/2,  h/2, -l1/2), (w1/2,  h/2, -l1/2), (w1/2,  h/2, l1/2), (-w1/2,  h/2, l1/2)],
    ])


@landmark("lma_nhahathp", "vn", "Q5639462",
          note="Haiphong Opera House: Beaux-Arts neoclassical portico, 4-column pediment, balcony grilles & mansard roofs",
          ao_r=3.5, night="flood", pack="lma-vn-haiphong")
def lma_nhahathp(A, L):
    anchor(A, "haiphong", "way/242055606")
    BEAR = radians(179.6)  # front portico faces South 179.6°; centroid matches way/242055606
    F0 = frame(BEAR)
    A.front = BEAR

    wall = mat_add("hp_wall", "#f3e3b4", 0.82, 0.0, "plaster")    # Indochine yellow-cream stucco
    base_c = mat_add("hp_base", "#e6d298", 0.85, 0.0, "plaster")    # deeper rusticated ground storey
    trim = mat_add("hp_trim", "#faf6ec", 0.68, 0.0, "plaster")      # crisp cream-white cornices & columns
    slate = mat_add("hp_slate", "#bfc4be", 0.56, 0.0, "slate")      # weathered French slate mansard (ngoi_ta_reu)
    iron = mat_add("hp_iron", "#d2d8dc", 0.42, 0.84, "metal")       # wrought-iron balcony railing trim
    glass = mat_add("hp_glass", "#ffe09a", 0.24, 0.0, "glass")  # warm foyer & auditorium windows
    frame_g = mat_add("hp_gframe", "#d8d4c8", 0.58, 0.0, "wood")    # kinh_khung_go frame
    plinth = mat_add("hp_plinth", "#bfb7a6", 0.88, 0.0, "stone")    # granite stairs & plinth base

    def add(part, c, m=None, **kw):
        A.add(part, c, F0 @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="indochine", tile_uv=None):
        A.add_trim(part, c, band, F0 @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    # --- Plan matches OSM way/242055606 parts: total ~47.5 m N-S (z in [-23.5, +24.0]) × 28.0 m E-W ---
    # Rusticated ground plinth & ceremonial southern portico staircase
    add_t(box(27.8, 0.60, 47.0), plinth, "phao_chi_plinth", M(0, 0.30, 0), sheet="indochine")
    for s in range(5):
        add_t(box(13.6, 0.14, 0.46), plinth, "phao_chi_plinth", M(0, 0.07 + s * 0.12, 24.8 - s * 0.44), sheet="indochine")
    H0 = 0.60

    # --- Front Foyer Block (20.4 m wide × 21.5 m deep, z = 0..+21.5 m -> center z = +10.75 m) ---
    FH = 10.6
    add_t(box(20.4, 4.4, 21.5), base_c, "tuong_vang_kem", M(0, H0 + 2.2, 10.75), sheet="indochine")
    add_t(box(20.6, 6.2, 21.7), wall, "tuong_vang_kem", M(0, H0 + 4.4 + 3.1, 10.75), sheet="indochine")
    # Horizontal Beaux-Arts belt & heavy bracketed main cornice
    add_t(box(21.0, 0.38, 22.1), trim, "phao_chi", M(0, H0 + 4.4, 10.75), sheet="indochine")
    add_t(box(21.4, 0.55, 22.5), trim, "phao_chi_cornice", M(0, H0 + FH, 10.75), sheet="indochine")
    # Balustraded parapet & steep French mansard roof over foyer
    add_t(box(20.8, 0.85, 21.9), trim, "phao_chi", M(0, H0 + FH + 0.65, 10.75), sheet="indochine")
    add_t(_mansard(20.6, 21.8, 3.8, 12.6, 13.8), slate, "ngoi_ta_reu", M(0, H0 + FH + 2.75, 10.75), sheet="indochine")

    # --- East & West Side Carriage Porch Pavilions (matching OSM side wings at z = +15.0 m, width to ±14.0 m) ---
    for sx in (-1.0, 1.0):
        px = sx * 12.0
        add_t(box(4.2, 7.6, 8.6), base_c, "tuong_vang_kem", M(px, H0 + 3.8, 15.0), sheet="indochine")
        add_t(box(4.6, 0.42, 9.0), trim, "phao_chi_cornice", M(px, H0 + 7.6, 15.0), sheet="indochine")
        add_t(_mansard(4.6, 9.0, 2.2, 2.2, 5.2), slate, "ngoi_ta_reu", M(px, H0 + 8.85, 15.0), sheet="indochine")
        add(box(0.16, 2.8, 2.4), glass, M(px + sx * 2.08, H0 + 2.2, 15.0))
        add_t(box(0.20, 3.0, 2.6), frame_g, "kinh_khung_go", M(px + sx * 2.10, H0 + 2.2, 15.0), sheet="indochine")

    # --- Iconic Southern Portico (z = +21.5 .. +23.8 m): 4 Paired Columns + Balconies + Classical Pediment ---
    add_t(box(14.8, 0.45, 2.6), plinth, "phao_chi_plinth", M(0, H0 + 0.22, 22.6), sheet="indochine")
    # Ground-floor rustic arcade arches (3 arches) & 4 pairs of Corinthian columns supporting upper balcony/pediment
    for cx in (-5.6, -2.0, 2.0, 5.6):
        add_t(box(1.1, 4.1, 1.8), trim, "phao_chi", M(cx, H0 + 2.1, 22.7), sheet="indochine")
        add_t(cyl(0.34, 0.34, 5.4, 12), trim, "phao_chi", M(cx, H0 + 7.1, 22.8), sheet="indochine")
        add_t(box(0.95, 0.48, 0.95), trim, "phao_chi_cornice", M(cx, H0 + 9.9, 22.8), sheet="indochine")
    # Upper loggia balcony floor + wrought-iron balustrade cutout + triangular classical pediment
    add_t(box(14.6, 0.32, 2.6), trim, "phao_chi_cornice", M(0, H0 + 4.35, 22.7), sheet="indochine")
    add_t(box(14.0, 0.95, 0.14), iron, "lan_can_sat", M(0, H0 + 4.95, 23.85), sheet="indochine")
    add_t(_gable(14.6, 2.8, 3.1), trim, "phao_chi_cornice", M(0, H0 + 11.75, 22.3), sheet="indochine")
    # Ornate round cartouche emblem on pediment face
    add_t(cyl(0.85, 0.85, 0.26, 14), trim, "phao_chi", M(0, H0 + 11.4, 23.75, radians(90), 0, 0), sheet="indochine")

    # Warm French portal & balcony windows on front facade (z = +21.5) & side flanks
    for bx in (-3.8, 0.0, 3.8):
        add(box(2.0, 3.3, 0.18), glass, M(bx, H0 + 1.9, 21.52))
        add(box(2.0, 3.6, 0.18), glass, M(bx, H0 + 6.8, 21.62))
        add_t(box(2.2, 3.8, 0.20), frame_g, "kinh_khung_go", M(bx, H0 + 6.8, 21.64), sheet="indochine")

    for kz in (2.5, 6.5, 10.5, -5.0, -9.5, -14.0, -18.5):
        for sx in (-1.0, 1.0):
            x_w = (10.22 if kz > 0 else 12.62) * sx
            add(box(0.16, 2.5, 1.4), glass, M(x_w, H0 + 2.3, kz))
            add(box(0.16, 2.8, 1.4), glass, M(x_w, H0 + 7.2, kz))
            add_t(box(0.18, 3.0, 1.55), frame_g, "kinh_khung_go", M(x_w + sx * 0.03, H0 + 7.2, kz), sheet="indochine")

    # --- Rear Taller Auditorium & Stage Flytower Block (25.2 m wide × 23.0 m deep, z = -23.0..0 m) ---
    AH = 12.2
    add_t(box(25.2, 4.6, 23.0), base_c, "tuong_vang_kem", M(0, H0 + 2.3, -11.5), sheet="indochine")
    add_t(box(25.4, AH - 4.6, 23.2), wall, "tuong_vang_kem", M(0, H0 + 4.6 + (AH - 4.6) / 2, -11.5), sheet="indochine")
    add_t(box(26.2, 0.55, 24.0), trim, "phao_chi_cornice", M(0, H0 + AH, -11.5), sheet="indochine")
    add_t(_mansard(25.8, 23.6, 4.4, 16.0, 14.5), slate, "ngoi_ta_reu", M(0, H0 + AH + 2.2, -11.5), sheet="indochine")
    # Stage flytower lantern turret crowning the auditorium roof
    add_t(box(12.0, 2.4, 10.0), wall, "tuong_vang_kem", M(0, H0 + AH + 4.8, -12.5), sheet="indochine")
    add_t(_mansard(12.8, 10.8, 2.6, 7.5, 5.5), slate, "ngoi_ta_reu", M(0, H0 + AH + 7.1, -12.5), sheet="indochine")
