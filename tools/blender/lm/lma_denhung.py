# --- Đền Hùng (Hùng Kings' Temple — Đền Thượng on Nghĩa Lĩnh Peak, Phú Thọ) --------------------------------------------
# Measured: Wikidata Q5964889, OpenStreetMap way/1504768247 (Đền Thượng, 18.5 × 19.3 m, axis 1.5° at 105.32418, 21.36961;
# road=0 m, stepped ceremonial stone stairway way/1504768246 ascending from South).
# Architectural features (traditional Northern Vietnamese highland-mountain shrine):
#   - Stepped terraced laterite/stone courtyard & carved stone dragon-stair approach (+Z facing South toward Đền Trung);
#   - Tiền tế / Đại bái timber shrine hall with double-tier curved mũi hài tiled roof (đao cong), red lacquered ironwood
#     columns, carved lattice bức bàn doors (cua_buc_ban), stone reliefs & bronze incense burner (đỉnh đồng) in front court,
#     and Hậu cung upper inner sanctuary hall behind.
# Trim sheets: heritage:ngoi_mui_hai, go_lim, da_ong, be_da_cham, gach_bat_trang, cua_buc_ban, son_thep_vang.
from math import radians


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


@landmark("lma_denhung", "vn", "Q5964889",
          note="Đền Hùng (Đền Thượng): Nghĩa Lĩnh stone dragon-stepped shrine, curved two-tier tiled roof, bronze cauldron",
          ao_r=3.0, night="flood", pack="lma-vn-denhung")
def lma_denhung(A, L):
    anchor(A, "denhung", "way/1504768247")
    BEAR = radians(181.5)
    F = frame(BEAR)
    A.front = BEAR

    laterite = mat_add("dh_laterite", "#cbb49e", 0.90, 0.0, "stone")  # đá ong laterite retaining walls
    stone = mat_add("dh_stone", "#ccc6b8", 0.86, 0.0, "stone")        # carved stone steps & dragon balustrades
    pave = mat_add("dh_pave", "#e0ccb8", 0.85, 0.0, "paving")         # gạch Bát Tràng courtyard paving tint
    timber = mat_add("dh_timber", "#b8967a", 0.72, 0.0, "wood")       # gỗ lim timber pillars & roof brackets
    lacq = mat_add("dh_lacquer", "#8f2820", 0.48, 0.0, "lacquer")     # red-lacquered sanctuary doors & lintels
    gold = mat_add("dh_gold", "#f0d884", 0.35, 0.80, "gilt")          # gilded plaque, roof crest & finial
    tile = mat_add("dh_tile", "#eedad0", 0.60, 0.0, "tiles")          # ngói mũi hài roof tint
    plaster = mat_add("dh_plaster", "#ebdec2", 0.85, 0.0, "plaster")  # lime-plaster upper gable walls
    bronze = mat_add("dh_bronze", "#6a5234", 0.38, 0.78, "metal")     # courtyard bronze incense cauldron (đỉnh đồng)
    lamp_c = mat_add("dh_lamp", "#ffdc8a", 0.25, 0.0, "glass")

    def add(part, c, m=None, **kw):
        A.add(part, c, F @ (m if m is not None else M()), **kw)

    def add_t(part, c, band, m=None, sheet="heritage", tile_uv=None):
        A.add_trim(part, c, band, F @ (m if m is not None else M()), sheet=sheet, tile=tile_uv)

    # --- Stepped Nghĩa Lĩnh Mountain Summit Stone Platform (inside 18 × 19 m footprint) ---
    add_t(box(17.6, 0.55, 18.2), laterite, "da_ong", M(0, 0.275, 0), sheet="heritage")
    add_t(box(16.8, 0.16, 17.4), pave, "gach_bat_trang", M(0, 0.58, 0), sheet="heritage")
    # Upper sanctuary plinth (rear half z = -7.8..+2.0 m)
    H0 = 1.45
    add_t(box(14.8, H0 - 0.55, 10.6), stone, "be_da_cham", M(0, 0.55 + (H0 - 0.55) / 2, -2.8), sheet="heritage")

    # Ceremonial stone entrance steps + carved dragon-railings (+Z front)
    for s in range(5):
        add_t(box(5.4, 0.22, 0.45), stone, "be_da_cham", M(0, 0.55 + s * 0.18, 4.2 - s * 0.44), sheet="heritage")
    for sx in (-2.95, 2.95):
        add_t(box(0.45, 0.65, 2.5), stone, "be_da_cham", M(sx, 1.05, 3.3, radians(22), 0, 0), sheet="heritage")
        add_t(box(0.55, 0.95, 0.55), gold, "son_thep_vang", M(sx, 0.85, 4.65), sheet="heritage")

    # Forecourt perimeter low stone parapet + Bronze Incense Cauldron (đỉnh đồng)
    for sx in (-1.0, 1.0):
        add_t(box(0.32, 0.72, 16.6), laterite, "da_ong", M(sx * 8.4, 0.92, 0), sheet="heritage")
    add_t(box(5.6, 0.72, 0.32), laterite, "da_ong", M(-5.7, 0.92, 8.4), sheet="heritage")
    add_t(box(5.6, 0.72, 0.32), laterite, "da_ong", M(5.7, 0.92, 8.4), sheet="heritage")
    # Front approach steps into forecourt
    for s in range(3):
        add_t(box(5.6, 0.18, 0.42), stone, "be_da_cham", M(0, 0.09 + s * 0.18, 9.2 - s * 0.38), sheet="heritage")

    # Bronze Tripod Cauldron (đỉnh đồng) in front courtyard center (z = 6.2 m)
    add_t(cyl(0.75, 0.75, 0.35, 10), stone, "be_da_cham", M(0, 0.75, 6.2), sheet="heritage")
    add(cyl(0.52, 0.52, 0.85, 12), bronze, M(0, 1.35, 6.2))
    add(sphere(0.42, 10), bronze, M(0, 1.85, 6.2))
    add(cyl(0.14, 0.14, 0.40, 8), bronze, M(0, 2.35, 6.2))

    # --- Main Đền Thượng Sanctuary Hall (Tiền tế + Hậu cung, Công/Đinh layout) ---
    # Front Hall (Tiền tế: 12.6 m wide × 5.2 m deep, at z = -0.4 m)
    add_t(box(12.2, 3.6, 4.8), plaster, "vua_voi_reu", M(0, H0 + 1.8, -0.4), sheet="heritage")
    for cx in (-5.6, -2.8, 0.0, 2.8, 5.6):
        add_t(cyl(0.18, 0.18, 3.7, 10), timber, "go_lim", M(cx, H0 + 1.85, 2.15), sheet="heritage")
        add_t(cyl(0.18, 0.18, 3.7, 10), timber, "go_lim", M(cx, H0 + 1.85, -2.85), sheet="heritage")
    # Carved wooden bức bàn doors across 3 central front bays
    for bx in (-2.8, 0.0, 2.8):
        w = 2.4 if bx == 0 else 2.2
        add_t(box(w, 2.8, 0.16), timber, "cua_buc_ban", M(bx, H0 + 1.45, 2.02), sheet="heritage")
    # Warm altar sanctuary glow & red-gold plaque "Nam Quốc Sơn Hà"
    add(box(1.8, 2.0, 0.08), lamp_c, M(0, H0 + 1.25, 2.12))
    add_t(box(2.6, 0.85, 0.18), gold, "son_thep_vang", M(0, H0 + 3.2, 2.25), sheet="heritage")

    # Traditional 2-tier curved-eave VN roof over Tiền tế (`vn_roof` from _vnroof.py or curved hip layers)
    R0 = H0 + 3.65
    add_t(_vn_hip(13.8, 6.2, 1.75, 0.72), tile, "ngoi_mui_hai", M(0, R0, -0.4), sheet="heritage")
    # Upper clerestory lantern stage + top tier curved roof
    add_t(box(9.4, 1.15, 3.2), lacq, "son_thep_frieze", M(0, R0 + 1.65, -0.4), sheet="heritage")
    add_t(_vn_hip(10.6, 4.2, 1.65, 0.65), tile, "ngoi_mui_hai", M(0, R0 + 2.2, -0.4), sheet="heritage")
    # Decorative gilded ridge finials (lưỡng long chầu nguyệt motif)
    add_t(box(8.8, 0.30, 0.28), gold, "son_thep_vang", M(0, R0 + 3.92, -0.4), sheet="heritage")
    add(cyl(0.32, 0.32, 0.20, 10), gold, M(0, R0 + 4.35, -0.4, radians(90), 0, 0))

    # Rear Inner Sanctuary (Hậu cung: 7.4 m wide × 4.6 m deep, z = -5.2 m)
    add_t(box(7.4, 3.4, 4.6), plaster, "vua_voi_reu", M(0, H0 + 1.7, -5.2), sheet="heritage")
    add_t(_vn_hip(8.8, 5.8, 1.85, 0.58), tile, "ngoi_mui_hai", M(0, H0 + 3.4, -5.2, 0, radians(90), 0), sheet="heritage")
