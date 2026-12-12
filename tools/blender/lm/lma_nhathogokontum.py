# --- Nhà thờ chính tòa Kon Tum (Kon Tum Wooden Cathedral, 1913–1918) -------------------------------------------------
# Measured (vi.wikipedia "Nhà thờ chính tòa Kon Tum", read 2026-12-12):
#   - Built 1913–1918 by French missionaries in Romanesque + Central Highlands Ba Na stilt-house style using ironwood
#     (cà chít) framing and clay-chaff earthen walls (trình tường);
#   - OpenStreetMap way/464462559 (36.7 × 54.0 m, long axis 176.0° N–S, front facing South 176°):
#     ~46 m long nave + transept, ~24 m soaring central timber bell tower flanking stepped side wings, open arched
#     timber gallery verandas along both flanks, steep red-tiled roofs (ngói mũi hài).
# Trim sheets: highland:go_nha_san & heritage:go_lim (timber structure/columns/louvers), highland:trinh_tuong (ochre
# clay earthen panels), heritage:ngoi_mui_hai (terracotta roof), highland:sa_thach_cham (plinth), indochine:kinh_khung_go.
from math import radians


def _gable(w, l, h):
    return gable(w, l, h, y0=-h / 2)


@landmark("lma_nhathogokontum", "vn", "Nhà thờ chính tòa Kon Tum",
          note="Kon Tum Wooden Cathedral: ironwood Romanesque-Ba Na church, 24 m bell tower, trình tường walls & galleries",
          ao_r=3.5, night="flood", pack="lma-vn-kontum")
def lma_nhathogokontum(A, L):
    anchor(A, "kontum", "way/464462559")
    BEAR = radians(176.0)
    F = frame(BEAR)
    A.front = BEAR

    stone = mat_add("kt_stone", "#b8b0a0", 0.88, 0.0, "stone")     # stone podium plinth
    earth = mat_add("kt_earth", "#ecdac0", 0.86, 0.0, "plaster")   # trình tường clay-chaff wall panels
    timber = mat_add("kt_timber", "#c8b098", 0.72, 0.0, "wood")    # ironwood (go_lim/go_nha_san bright tint)
    wood_d = mat_add("kt_wood_dark", "#4a2e1e", 0.75, 0.0, "wood") # dark teak structural posts & cross
    tile = mat_add("kt_tile", "#edd8ce", 0.58, 0.0, "tiles")       # terracotta roof (ngoi_mui_hai bright tint)
    glass = mat_add("kt_glass", "#ffe09a", 0.28, 0.0, "glass") # warm backlit stained lancets
    shutter = mat_add("kt_shut", "#d8e0d4", 0.60, 0.0, "wood")     # louvered wood belfry shutters
    pave = mat_add("kt_pave", "#cfc2ae", 0.90, 0.0, "paving")      # laterite/sandstone courtyard apron

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="heritage", tile_uv=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    # --- Raised Stone Plinth & Forecourt Apron (inside 36 × 52 m OSM footprint) ---
    add_t(box(31.0, 0.14, 48.0), pave, "sa_thach_cham", M(0, 0.04, 0), sheet="highland")
    H0 = 1.15  # traditional Central Highlands raised stilt-plinth datum
    add_t(box(17.6, H0, 40.0), stone, "be_da_cham", M(0, H0 / 2, -1.0), sheet="heritage")
    add_t(box(29.0, H0, 12.0), stone, "be_da_cham", M(0, H0 / 2, -7.5), sheet="heritage")
    # Front stone stair steps (+Z facade)
    for s in range(5):
        add_t(box(8.8, 0.23, 0.55), stone, "be_da_cham", M(0, 0.12 + s * 0.23, 21.3 - s * 0.50), sheet="heritage")

    # --- Main Cruciform Nave & Transepts (Timber-framed earthen walls) ---
    # Nave: 12.4 m wide × 38.0 m long (-19.5..+18.5 m), wall height 7.4 m
    NW, NL, NH = 12.4, 38.0, 7.4
    add_t(box(NW, NH, NL), earth, "trinh_tuong", M(0, H0 + NH / 2, -0.5), sheet="highland")
    # Transept wings (crossing at z = -7.5 m, 27.6 m wide × 10.6 m deep)
    TW, TL = 27.6, 10.6
    add_t(box(TW, NH - 0.3, TL), earth, "trinh_tuong", M(0, H0 + (NH - 0.3) / 2, -7.5), sheet="highland")

    # Exposed timber columns & horizontal tie beams along nave + Romanesque clerestory lancets
    for kz in (-16.0, -12.5, -2.5, 1.5, 5.5, 9.5, 13.5):
        for sx in (-1.0, 1.0):
            # Side gallery colonnade pillars (at x = ±8.2 m, gallery overhang)
            add_t(cyl(0.16, 0.16, 4.4, 8), timber, "go_nha_san", M(sx * 8.2, H0 + 2.2, kz), sheet="highland")
            # Main wall timber pilaster
            add_t(box(0.26, NH, 0.28), wood_d, "go_lim", M(sx * (NW / 2 + 0.05), H0 + NH / 2, kz), sheet="heritage")
            # Warm arched stained-glass window between bays
            if kz > -16.0:
                wz = kz - 2.0
                add(box(0.14, 2.6, 1.25), glass, M(sx * (NW / 2 + 0.04), H0 + 4.3, wz))
                add_t(box(0.18, 2.7, 1.35), timber, "kinh_khung_go", M(sx * (NW / 2 + 0.06), H0 + 4.3, wz), sheet="indochine")
    # Horizontal timber belt beam
    for sx in (-1.0, 1.0):
        add_t(box(0.28, 0.32, NL), wood_d, "go_lim", M(sx * (NW / 2 + 0.06), H0 + 3.2, -0.5), sheet="heritage")
        # Side gallery low wooden balustrade
        add_t(box(0.16, 0.90, 21.0), timber, "go_nha_san", M(sx * 8.2, H0 + 0.45, 7.0), sheet="highland")

    # Steep terracotta roofs over nave (gable facing Z), transepts (gable facing X), & side veranda lean-tos
    R0 = H0 + NH
    # Nave gable roof (ridge running along Z, NW+1.6 wide across X × NL+1.4 along Z)
    add_t(_gable(NW + 1.6, NL + 1.4, 5.8), tile, "ngoi_mui_hai", M(0, R0 + 2.9, -0.5), sheet="heritage")
    # Transept roof (ridge running along X, TL+1.4 across Z × TW+1.2 along X)
    add_t(_gable(TL + 1.4, TW + 1.2, 4.8), tile, "ngoi_mui_hai", M(0, R0 + 2.1, -7.5, 0, radians(90), 0), sheet="heritage")
    # Side gallery aisle roofs (left & right lean-tos along nave)
    for sx in (-1.0, 1.0):
        add_t(loft([
            [(sx * 6.0, H0 + 5.1, -1.5), (sx * 8.9, H0 + 3.85, -1.5), (sx * 8.9, H0 + 3.65, -1.5), (sx * 6.0, H0 + 4.85, -1.5)],
            [(sx * 6.0, H0 + 5.1, 18.2), (sx * 8.9, H0 + 3.85, 18.2), (sx * 8.9, H0 + 3.65, 18.2), (sx * 6.0, H0 + 4.85, 18.2)],
        ]), tile, "ngoi_mui_hai", sheet="heritage")

    # Rear polygonal sanctuary apse (z = -21.5 m)
    add_t(cyl(5.2, 5.2, NH - 0.5, 6), earth, "trinh_tuong", M(0, H0 + (NH - 0.5) / 2, -20.5), sheet="highland")
    add_t(cone(5.6, 4.2, 6), tile, "ngoi_mui_hai", M(0, R0 + 1.6, -20.5), sheet="heritage")

    # --- Iconic Stepped Timber Front Facade & 24 m Central Bell Tower (+Z at z = +18.5 m) ---
    FZ = 18.6
    # Stepped twin flanking porch wings & central vaulted portico
    for sx in (-1.0, 1.0):
        add_t(box(4.2, 6.2, 3.8), earth, "trinh_tuong", M(sx * 5.8, H0 + 3.1, FZ - 1.2), sheet="highland")
        add_t(_gable(4.4, 4.4, 3.6), tile, "ngoi_mui_hai", M(sx * 5.8, H0 + 8.0, FZ - 1.2), sheet="heritage")
        add_t(box(0.24, 2.2, 1.4), shutter, "cua_chop_xanh", M(sx * 5.8, H0 + 3.6, FZ + 0.72), sheet="indochine")
    # Front timber entry arches (3 arched portals)
    for px in (-2.4, 0.0, 2.4):
        w = 2.2 if px == 0 else 1.5
        h = 3.6 if px == 0 else 2.8
        add_t(box(w, h, 0.25), wood_d, "cua_buc_ban", M(px, H0 + h / 2, FZ + 1.05), sheet="heritage")
        add(box(w * 0.65, h * 0.72, 0.08), glass, M(px, H0 + h * 0.45, FZ + 1.15))

    # Central 4-stage tapering Wooden Bell Tower (base 5.8×5.8 m up to 24.0 m spire tip!)
    add_t(box(6.0, 11.5, 5.4), earth, "trinh_tuong", M(0, H0 + 5.75, FZ - 0.5), sheet="highland")
    # Timber framing corners of bell tower
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            add_t(box(0.32, 11.6, 0.32), wood_d, "go_lim", M(sx * 2.9, H0 + 5.8, FZ - 0.5 + sz * 2.6), sheet="heritage")
    # Rose / round stained window above main front portal
    add(cyl(1.15, 1.15, 0.22, 14), glass, M(0, H0 + 6.8, FZ + 2.25, radians(90), 0, 0))
    add_t(cyl(1.32, 1.32, 0.16, 14), wood_d, "go_lim", M(0, H0 + 6.8, FZ + 2.22, radians(90), 0, 0), sheet="heritage")

    # Belfry gallery stage (y = H0 + 11.5 -> H0 + 16.5 m)
    BY = H0 + 11.5
    add_t(box(5.0, 4.8, 4.6), timber, "go_nha_san", M(0, BY + 2.4, FZ - 0.5), sheet="highland")
    for ang in (0, 90, 180, 270):
        m_f = M(0, BY + 2.4, FZ - 0.5, 0, radians(ang), 0)
        add_t(box(2.2, 3.0, 0.22), shutter, "cua_chop_xanh", m_f @ M(0, 0, 2.32), sheet="indochine")
        add(box(1.5, 2.2, 0.08), glass, m_f @ M(0, 0, 2.25))

    # Tall pyramidal four-sided tiled spire + carved timber cross (reaching y = 24.5 m!)
    add_t(cone(3.7, 6.2, 4), tile, "ngoi_mui_hai", M(0, BY + 7.9, FZ - 0.5, 0, radians(45), 0), sheet="heritage")
    # Timber cross at peak
    add_t(box(0.18, 2.4, 0.18), wood_d, "go_lim", M(0, BY + 12.1, FZ - 0.5), sheet="heritage")
    add_t(box(1.2, 0.18, 0.18), wood_d, "go_lim", M(0, BY + 12.4, FZ - 0.5), sheet="heritage")
