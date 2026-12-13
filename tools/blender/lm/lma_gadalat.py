# --- Ga Đà Lạt (Đà Lạt Railway Station, Moncet & Reveron, 1932–1938) ---------------------------------------------
# Measured (vi.wikipedia "Ga Đà Lạt", Wikidata Q3096348, read 2026-12-12):
#   - Built 1932–1938; OpenStreetMap relation/17877171 (67.5 × 19.8 m station outline in da-lat scene, centroid
#     1362.0, -536.4 m, long axis 146.8°, front plaza facing WSW 236.8°, rail platforms on ENE rear; road 69 m).
#   - Iconic Indochine Art-Deco silhouette: three soaring steep triangular gables symbolizing the three peaks of
#     Langbiang Mountain (plus traditional Central Highlands Rông roof echo), centered giant round station clock face
#     under the tallest 15.8 m middle gable, arched stained-glass clerestory windows, cream-ochre stucco walls,
#     mossy terracotta tiled roofs, and covered steel-and-glass forecourt canopy.
# Trim sheets: indochine:tuong_vang_kem, ngoi_ta_reu, kinh_khung_go, phao_chi_cornice, phao_chi_plinth, lan_can_sat.
from math import radians


def _gable(w, l, h):
    return gable(w, l, h, y0=-h / 2)

def _mansard(w0, l0, h, w1, l1):
    return loft([
        [(-w0/2, -h/2, -l0/2), (w0/2, -h/2, -l0/2), (w0/2, -h/2, l0/2), (-w0/2, -h/2, l0/2)],
        [(-w1/2,  h/2, -l1/2), (w1/2,  h/2, -l1/2), (w1/2,  h/2, l1/2), (-w1/2,  h/2, l1/2)],
    ])


@landmark("lma_gadalat", "vn", "Q3096348",
          note="Ga Đà Lạt: 3-peaked Langbiang Art-Deco station hall, giant gable clock, arched stained glass & moss tiles",
          ao_r=3.5, night="flood", pack="lma-vn-dalat")
def lma_gadalat(A, L):
    anchor(A, "dalat", "relation/17877171", at=(0.0, 0.0))
    BEAR = radians(236.8)  # front facade faces WSW 236.8° onto Station Square; long axis along 146.8° (relation/17877171)
    F0 = frame(BEAR)
    A.front = BEAR

    wall = mat_add("gdl_wall", "#f3e3b4", 0.80, 0.0, "plaster")    # ochre-cream Indochine stucco
    plinth = mat_add("gdl_plinth", "#bfb7a6", 0.86, 0.0, "stone")   # granite step base
    trim = mat_add("gdl_trim", "#f8f4e8", 0.68, 0.0, "plaster")     # cream-white Art-Deco ribs & cornices
    tile = mat_add("gdl_tile", "#e8d6cc", 0.56, 0.0, "tiles")       # weathered Marseille clay tiles (ngoi_ta_reu tint)
    glass = mat_add("gdl_glass", "#ffe09a", 0.25, 0.0, "glass") # warm backlit station hall stained glass
    frame_g = mat_add("gdl_gframe", "#ded8cc", 0.55, 0.0, "wood")   # kinh_khung_go window frame tint
    iron = mat_add("gdl_iron", "#4c5458", 0.42, 0.80, "metal")      # wrought-iron canopy & clock hands
    rail_c = mat_add("gdl_rail", "#cfd6da", 0.44, 0.85, "metal")    # iron grille trim
    clock_c = mat_add("gdl_clock", "#f6f2e4", 0.50, 0.0, "plain")   # clock face

    def add(part, c, m=None, **kw):
        A.add(part, c, F0 @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="indochine", tile_uv=None):
        A.add_trim(part, c, band, F0 @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    # --- Stepped Granite Base Plinth & Entry Steps (inside 39 × 10.1 m hall + shallow entry/platform aprons) ---
    add_t(box(39.4, 0.50, 12.6), plinth, "phao_chi_plinth", M(0, 0.25, 0), sheet="indochine")
    # Front plaza steps (+Z side, z = 6.3..7.4 m)
    for s in range(3):
        add_t(box(12.0, 0.16, 0.42), plinth, "phao_chi_plinth", M(0, 0.08 + s * 0.16, 7.1 - s * 0.38), sheet="indochine")
    H0 = 0.50

    # --- Flanking Wing Halls (left & right lower concourse wings: x = ±13.6 m, 11.2 × 9.6 × 5.8 m) ---
    for sx in (-1.0, 1.0):
        wx = sx * 13.4
        add_t(box(11.4, 5.8, 9.6), wall, "tuong_vang_kem", M(wx, H0 + 2.9, 0), sheet="indochine")
        add_t(box(11.7, 0.42, 9.9), trim, "phao_chi_cornice", M(wx, H0 + 5.7, 0), sheet="indochine")
        # Hipped Marseille tiled wing roofs
        add_t(_mansard(12.4, 10.6, 2.8, 7.2, 0.6), tile, "ngoi_ta_reu", M(wx, H0 + 7.2, 0), sheet="indochine")
        # 3 Arched Indochine windows on front & back of each wing
        for kx in (-3.2, 0.0, 3.2):
            for sz in (-1.0, 1.0):
                add(box(1.5, 2.8, 0.16), glass, M(wx + kx, H0 + 2.9, sz * 4.82))
                add_t(box(1.7, 3.0, 0.18), frame_g, "kinh_khung_go", M(wx + kx, H0 + 2.9, sz * 4.84), sheet="indochine")
                # Vertical pilaster strips
                add_t(box(0.45, 5.6, 0.24), trim, "phao_chi", M(wx + kx + 1.6, H0 + 2.8, sz * 4.84), sheet="indochine")

    # --- Central Monumental Hall & Iconic Three-Peaked Langbiang Roof Gables (x in [-8.2, +8.2]) ---
    add_t(box(16.6, 7.4, 10.1), wall, "tuong_vang_kem", M(0, H0 + 3.7, 0), sheet="indochine")
    add_t(box(16.9, 0.45, 10.4), trim, "phao_chi_cornice", M(0, H0 + 7.35, 0), sheet="indochine")

    # Three towering steep triangular gables side-by-side along the central hall (peaks at x = -5.4, 0.0, +5.4)
    for gx, gh, gw in ((-5.4, 6.4, 5.2), (0.0, 8.2, 6.2), (5.4, 6.4, 5.2)):
        # Main triangular gable wing roof running front-to-back (+Z to -Z)
        add_t(_gable(gw, 11.4, gh), tile, "ngoi_ta_reu", M(gx, H0 + 7.4 + gh / 2, 0), sheet="indochine")
        # Front & rear cream stucco triangular tympanum walls
        for sz in (-1.0, 1.0):
            add_t(_gable(gw - 0.5, 0.45, gh - 0.5), wall, "tuong_vang_kem",
                  M(gx, H0 + 7.3 + (gh - 0.5) / 2, sz * 4.95), sheet="indochine")
            # Stepping Art-Deco white gable bargeboards
            add_t(_gable(gw - 0.1, 0.22, gh - 0.1), trim, "phao_chi",
                  M(gx, H0 + 7.4 + (gh - 0.1) / 2, sz * 5.22), sheet="indochine")

    # Giant Iconic Station Clock under Central Peak (+Z front tympanum)
    add_t(cyl(1.35, 1.35, 0.26, 18), trim, "phao_chi", M(0, H0 + 10.6, 5.25, radians(90), 0, 0), sheet="indochine")
    add(cyl(1.12, 1.12, 0.30, 18), clock_c, M(0, H0 + 10.6, 5.28, radians(90), 0, 0))
    add(box(0.12, 0.85, 0.08), iron, M(0, H0 + 10.95, 5.45))   # 12-o'clock hand
    add(box(0.65, 0.10, 0.08), iron, M(0.28, H0 + 10.6, 5.45))  # 3-o'clock hand

    # Tall arched stained-glass vestibule windows on central front & rear facades
    for vx, vh in ((-5.4, 5.4), (0.0, 6.2), (5.4, 5.4)):
        vw = 2.8 if vx == 0 else 2.2
        for sz in (-1.0, 1.0):
            add(box(vw, vh, 0.18), glass, M(vx, H0 + vh / 2 + 0.35, sz * 5.06))
            add_t(box(vw + 0.24, vh + 0.24, 0.22), frame_g, "kinh_khung_go", M(vx, H0 + vh / 2 + 0.35, sz * 5.08), sheet="indochine")
    # Art-Deco pilasters separating the 3 central bays
    for px in (-8.1, -2.7, 2.7, 8.1):
        add_t(box(0.60, 7.6, 0.45), trim, "phao_chi", M(px, H0 + 3.8, 5.15), sheet="indochine")

    # Front Steel-and-Glass Porte-Cochère Canopy (+Z) + Rear Platform Canopy (-Z)
    add_t(box(13.2, 0.28, 3.2), iron, "inox", M(0, H0 + 4.1, 6.5), sheet="modern")
    add_t(box(12.8, 0.38, 0.16), rail_c, "lan_can_sat", M(0, H0 + 4.35, 8.05), sheet="indochine")
    add_t(box(24.0, 0.22, 1.8), iron, "inox", M(0, H0 + 3.8, -5.8), sheet="modern")
    for px in (-9.0, -3.0, 3.0, 9.0):
        add(cyl(0.11, 0.11, 3.8, 8), iron, M(px, H0 + 1.9, -6.4))
