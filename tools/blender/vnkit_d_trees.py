# Part "trees" (pack trees2): each region's trees, forests and plantations, karst, terraces, ponds, salt fields, lagoons.
# Executed inside vnkit_d.py's namespace (asset, M, lathe, cyl, cone, sphere, blob, sweep, loft, box, frond, LIFE ... in scope).
# Heights from: Orwa et al. 2009, Agroforestree Database (ICRAF) for Delonix regia (to 12 m, umbrella crown wider than
# tall), Tamarindus indica (12-18 m), Bombax ceiba (20-25 m, whorled branches, flowers Feb-Apr leafless), Bauhinia
# variegata (6-12 m, flowers Feb-Apr), Lagerstroemia speciosa (to 20 m, mauve panicles Apr-Jul), Eucalyptus
# camaldulensis (20-30 m, smooth pale bark), Melaleuca cajuputi (8-25 m, papery pale bark), Acacia mangium (15-20 m at
# a 5-8 year plantation harvest, Krisnawati et al. 2011, CIFOR); Flora of China vol. 11 (Dracontomelon duperreanum
# to 25 m), vol. 16 (Plumeria rubra 3-8 m); Staples & Bevacqua 2006 (Areca catechu trunk 10-20 m x 10-15 cm); Farjon
# 2010, Handbook of the World's Conifers (Pinus kesiya 30-45 m); Ashton 1982, Flora Malesiana 9 (Dipterocarpus
# tuberculatus deciduous, leaves 20-40 cm; lowland emergents 40-50 m with buttresses). Karst: UNESCO WHC 672 (Hạ Long:
# limestone islets, mostly 50-100 m). Paddle-wheel aerator: common 2 HP unit, 4-6 impellers ~0.7 m, floats, 4-6 m shaft.
PK = "trees2"
NM, HL, CC, RR, SE, MK = "north_mountains", "highlands", "central_coast", "red_river", "south_east", "mekong"
GRN = ["#4f8a3c", "#5c9845", "#47803a", "#558f3e"]
DKG = ["#355f2f", "#3d6e34", "#2f5a2c", "#46783a"]


def _tr_life(name, cls, regions, where, months=None, share=0.2, sticker=None, paints=None):
    bloom = cls == "plant" and paints and months  # (a flowering tree stands all year; its paints[0] = the bloom, worn in `bloom` months)
    LIFE[name] = {"cls": cls, "regions": regions, "where": where, "months": None if bloom else months, "hours": None, "weather": None,
                  "group": None, "share": share, "sticker": sticker, **({"paints": paints} if paints else {}), **({"bloom": months} if bloom else {})}


def _cr(A, rnd, cx, cy, cz, rx, ry, rz, n, cols, rmin=0.45, rmax=0.7, squash=0.8, tint=0, seg=(6, 4), rough=0.48):
    """n leaf blobs inside an ellipsoid (vnkit crown() with a tint and a cheaper blob option)."""
    for _ in range(n):
        while True:
            u, v, w = rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)
            if u * u + v * v + w * w <= 1:
                break
        A.add(blob(min(rx, rz) * rnd.uniform(rmin, rmax), *seg), W if tint else rnd.choice(cols),
              M(cx + u * rx * 0.75, cy + v * ry * 0.7, cz + w * rz * 0.75, 0, rnd.uniform(0, 6.28), 0, 1, squash, 1), tint=tint, rough=rough)


def _limb(A, p0, p1, r0, r1, col, seg=5):
    A.add(sweep([p0, p1], [r0, r1], seg), col)


def _trunk(A, x, z, h, r, col, seg=7):
    A.add(lathe([(r * 1.3, 0), (r, h * 0.08), (r * 0.7, h * 0.6), (0, h)], seg), col, M(x, 0, z))


# ======================================================== single trees ==================================================
@asset("tree_phuong", "trees5", note="phượng vĩ (flame tree): short trunk, spreading limbs, wide flat umbrella crown ~13 m across, ~9 m "
       "tall; paint A = crown (green most of the year, flame red May-Jul)")
def tree_phuong(A):
    rnd = random.Random(21)
    A.add(lathe([(0.45, 0), (0.35, 0.6), (0.3, 2.6), (0, 2.9)], 7), "#7d6e5e")
    for i in range(5):
        a = 2 * pi * i / 5 + 0.3
        _limb(A, (0, 2.3, 0), (sin(a) * 3.8, 6.4, cos(a) * 3.8), 0.22, 0.08, "#7d6e5e")
    A.add(blob(2.6), W, M(0, 7.6, 0, 0, 0, 0, 1, 0.42, 1), tint=1)
    for i in range(14):
        a, r = 2 * pi * i / 14 + rnd.uniform(-0.2, 0.2), rnd.uniform(2.4, 5.0)
        A.add(blob(rnd.uniform(1.5, 2.1)), W, M(sin(a) * r, 7.0 + rnd.uniform(-0.3, 0.4) - (r - 2.4) * 0.2, cos(a) * r, 0, a, 0, 1, 0.42, 1), tint=1)


@asset("tree_sau", "trees6", note="sấu (Hà Nội street tree): straight dark trunk, dense dark-green oval crown, ~15 m")
def tree_sau(A):
    rnd = random.Random(22)
    A.add(lathe([(0.5, 0), (0.38, 0.7), (0.32, 5), (0.2, 9), (0, 9.3)], 7), "#6a5a4a")
    for a in (0.5, 2.6, 4.5):
        _limb(A, (0, 6.5, 0), (sin(a) * 2.2, 9.5, cos(a) * 2.2), 0.15, 0.06, "#6a5a4a")
    _cr(A, rnd, 0, 11.2, 0, 4.2, 3.6, 4.2, 14, DKG, 0.42, 0.62, 0.85)


@asset("tree_me", "trees6", note="me (tamarind): short crooked trunk, broad dense dome of fine feathery light-green foliage, ~13 m")
def tree_me(A):
    rnd = random.Random(23)
    A.add(lathe([(0.6, 0), (0.48, 0.6), (0.42, 2.6), (0, 3.2)], 7), "#5e4e40")
    for i in range(4):
        a = i * 1.57 + 0.4
        _limb(A, (0, 2.6, 0), (sin(a) * 3.0, 6.4, cos(a) * 3.0), 0.24, 0.08, "#5e4e40")
    _cr(A, rnd, 0, 8.8, 0, 6.0, 3.4, 6.0, 26, ["#6a9444", "#5f8a3e", "#78a04e", "#668f40"], 0.24, 0.36, 0.7)


@asset("palm_areca", "trees7", note="cau: very slender straight grey-ringed trunk (~0.1 m), green crownshaft, small arching fronds, nut bunch, ~12 m")
def palm_areca(A):
    pts = [(0.35 * (k / 5) ** 2, 10.6 * k / 5, 0) for k in range(6)]
    A.add(sweep(pts, [0.11, 0.1, 0.095, 0.09, 0.085, 0.085], 6), "#a8a596")
    x = pts[-1][0]
    A.add(lathe([(0.1, 10.5), (0.14, 11.0), (0.12, 11.7), (0, 12.0)], 6), "#7aa04a", M(x, 0, 0))
    top = (x, 11.9, 0)
    for i in range(7):
        frond(A, top, 2 * pi * i / 7 + 0.2, 2.3, 1.0 + (i % 2) * 0.3, 0.3, ["#3f7a32", "#4a8a3a", "#56913f"][i % 3], up=0.9)
    for i in range(3):
        a = i * 2.1
        A.add(blob(0.16, 5, 3), "#d08a2a", M(x + sin(a) * 0.2, 10.4, cos(a) * 0.2))


def _pine(A, rnd, x, z, h, tiers, cheap=False, y0=0.0):
    A.add(lathe([(h * 0.018, 0), (h * 0.013, h * 0.5), (0, h * 0.97)], 5 if cheap else 6), "#7a4a32", M(x, y0, z))
    seg = (5, 3) if cheap else (6, 4)
    for k in range(tiers + 1):
        f = k / tiers
        y = y0 + h * (0.45 + 0.5 * f)
        spread = h * (0.12 * (1 - f) + 0.03)
        for j in range(1 if k == tiers else 2):
            a = rnd.uniform(0, 6.28)
            px, pz = x + sin(a) * spread, z + cos(a) * spread
            if not cheap and k < tiers:
                _limb(A, (x, y - 0.4, z), (px, y, pz), 0.08, 0.03, "#6a4030", 4)
            A.add(blob(h * rnd.uniform(0.055, 0.075), *seg), rnd.choice(["#2f5536", "#365e3b", "#2a4d31", "#3d6640"]),
                  M(px, y, pz, 0, a, 0, 1.2, 0.45, 1))


@asset("tree_thong", "trees8", note="thông ba lá (Pinus kesiya, Đà Lạt): tall reddish trunk, irregular tiers of dark blue-green "
       "needle clumps, ~22 m")
def tree_thong(A):
    _pine(A, random.Random(24), 0, 0, 22, 8)


@asset("tree_keo", PK, note="keo (acacia plantation tree): slim straight grey trunk, compact olive-green oval crown, ~16 m")
def tree_keo(A):
    rnd = random.Random(25)
    A.add(lathe([(0.22, 0), (0.17, 1), (0.1, 11), (0, 12)], 6), "#8c8478")
    _limb(A, (0, 9, 0), (0.9, 12, 0.2), 0.07, 0.03, "#8c8478")
    _cr(A, rnd, 0, 13.0, 0, 2.4, 3.0, 2.4, 10, ["#5a7d34", "#4f7230", "#64883c", "#567a33"], 0.5, 0.7, 0.9)


@asset("tree_bach_dan", PK, note="bạch đàn (eucalyptus): tall smooth pale trunk with peeling bark, sparse open grey-green "
       "drooping crown, ~22 m")
def tree_bach_dan(A):
    rnd = random.Random(26)
    pts = [(0.6 * (k / 5) ** 1.5, 15 * k / 5, 0) for k in range(6)]
    A.add(sweep(pts, [0.32, 0.26, 0.22, 0.18, 0.14, 0.1], 7), "#dcd6c8")
    for y in (1.5, 4.0, 7.5):
        A.add(cyl(0.3 - y * 0.012, 0.31 - y * 0.012, 0.8, 7), "#a89a84", M(0.6 * (y / 15) ** 1.5, y, 0))
    for i in range(4):
        a = i * 1.6 + 0.3
        _limb(A, (0.4, 12, 0), (0.4 + sin(a) * 3.0, 17.5, cos(a) * 3.0), 0.1, 0.04, "#d8d0c0")
    for _ in range(12):
        a, r = rnd.uniform(0, 6.28), rnd.uniform(1.5, 4.8)
        A.add(blob(rnd.uniform(0.9, 1.3)), rnd.choice(["#7d9a76", "#6f8c6a", "#88a37e"]),
              M(0.4 + sin(a) * r, rnd.uniform(15.5, 21), cos(a) * r, 0, a, 0, 0.8, 1.4, 0.8))


@asset("tree_gao", PK, note="gạo (Bombax, hoa gạo): tall buttressed grey trunk, whorls of horizontal branches, flower clusters "
       "along them, ~20 m; paint A = clusters (red Feb-Apr on bare branches, green leaves rest of year)")
def tree_gao(A):
    A.add(lathe([(0.75, 0), (0.6, 0.8), (0.4, 12), (0, 19.5)], 7), "#8a8478")
    for i in range(4):
        a = i * pi / 2 + 0.4
        A.add(loft([[(0.3, 0, -0.1), (1.8, 0, -0.1), (0.3, 2.8, -0.1)], [(0.3, 0, 0.1), (1.8, 0, 0.1), (0.3, 2.8, 0.1)]]),
              "#8a8478", M(0, 0, 0, 0, a, 0))
    for y, L in ((8, 4.6), (11, 3.9), (14, 3.0), (17, 2.0)):
        for j in range(3):
            a = 2 * pi * j / 3 + y
            tip = (sin(a) * L, y + 0.6, cos(a) * L)
            _limb(A, (0, y, 0), tip, 0.15, 0.05, "#6a5e52")
            for f in (0.35, 0.7, 1.0):
                A.add(blob(0.95, 5, 3), W, M(tip[0] * f, y + 0.6 * f + 0.3, tip[2] * f, 0, a, 0, 1, 0.6, 1), tint=1)


@asset("tree_su", PK, note="sứ / đại (frangipani, temple tree): thick forked grey candelabra branches, leaf rosettes at the tips "
       "with flower clusters, ~5 m; paint A = flowers (white default; pink, red)")
def tree_su(A):
    A.add(lathe([(0.24, 0), (0.2, 0.4), (0.18, 1.6), (0, 1.8)], 6), "#8f8a7a")
    for i in range(4):
        a = i * pi / 2 + 0.3
        m = (sin(a) * 1.1, 3.0, cos(a) * 1.1)
        _limb(A, (0, 1.5, 0), m, 0.15, 0.1, "#8f8a7a")
        for s in (-0.45, 0.45):
            t = (sin(a + s) * 2.1, 4.2, cos(a + s) * 2.1)
            _limb(A, m, t, 0.1, 0.07, "#8f8a7a")
            A.add(blob(0.6, 6, 3), "#4f8a3c", M(t[0], t[1] + 0.15, t[2], 0, a, 0, 1, 0.5, 1))
            A.add(blob(0.28, 5, 3), W, M(t[0], t[1] + 0.42, t[2]), tint=1)


@asset("tree_bang_lang", "trees5", note="bằng lăng (Lagerstroemia): mottled trunk, rounded green crown with upright flower panicles, "
       "~11 m; paint A = panicles (purple May-Jul, green otherwise)")
def tree_bang_lang(A):
    rnd = random.Random(28)
    A.add(lathe([(0.34, 0), (0.28, 0.5), (0.22, 4.5), (0, 5.0)], 7), "#a08a74")
    for a in (0.3, 2.4, 4.4):
        _limb(A, (0, 4.0, 0), (sin(a) * 1.8, 6.6, cos(a) * 1.8), 0.12, 0.05, "#a08a74")
    _cr(A, rnd, 0, 8.0, 0, 3.6, 2.6, 3.6, 12, GRN, 0.45, 0.65, 0.8)
    for _ in range(16):
        a, e = rnd.uniform(0, 6.28), rnd.uniform(0.15, 1.2)
        A.add(cone(0.32, 0.9, 5), W, M(sin(a) * cos(e) * 3.6, 8.0 + sin(e) * 2.6 + 0.3, cos(a) * cos(e) * 3.6), tint=1)


@asset("tree_ban", PK, note="hoa ban (Bauhinia, Tây Bắc): low spreading tree, sparse leaves, crown covered in blossom, ~8 m; "
       "paint A = blossom (white default Feb-Mar, pink-purple variety)")
def tree_ban(A):
    rnd = random.Random(29)
    A.add(lathe([(0.26, 0), (0.2, 0.4), (0.16, 2.4), (0, 2.7)], 6), "#7a6a5a")
    for i in range(4):
        a = i * pi / 2 + 0.5
        _limb(A, (0, 2.2, 0), (sin(a) * 2.6, 5.2, cos(a) * 2.6), 0.12, 0.04, "#7a6a5a")
    _cr(A, rnd, 0, 5.6, 0, 3.0, 1.5, 3.0, 7, ["#6a9a4a", "#76a454"], 0.4, 0.55, 0.7)
    _cr(A, rnd, 0, 6.0, 0, 3.6, 1.8, 3.6, 16, [], 0.2, 0.3, 0.8, tint=1, seg=(5, 3))


@asset("tree_tram", "trees8", note="tràm (Melaleuca, U Minh): slender pale papery trunk, narrow columnar grey-green crown, ~13 m")
def tree_tram(A):
    rnd = random.Random(30)
    A.add(sweep([(0, 0, 0), (0.15, 5, 0), (0.1, 10, 0.1), (0, 12.8, 0)], [0.17, 0.13, 0.09, 0.05], 6), "#d8ccb4")
    _cr(A, rnd, 0.1, 10.0, 0, 1.4, 2.8, 1.4, 9, ["#6e8a5e", "#5e7b52", "#7a956a"], 0.55, 0.7, 1.1)


def _dipt(A, rnd, x, z, h, cheap=False):
    """A dry-forest dipterocarp: crooked dark (fire-scorched) trunk, a few clusters of very large leaves (tint 1)."""
    p = [(x, 0, z), (x + 0.3, h * 0.35, z - 0.1), (x - 0.2, h * 0.62, z + 0.2)]
    A.add(sweep(p, [h * 0.028, h * 0.02, h * 0.013], 5), "#4e4036")
    seg = (5, 3) if cheap else (6, 4)
    for i in range(5 if cheap else 8):
        a, r = rnd.uniform(0, 6.28), rnd.uniform(0.15, 0.32) * h
        c = (x + sin(a) * r, h * rnd.uniform(0.7, 0.95), z + cos(a) * r)
        if not cheap:
            _limb(A, p[2], c, h * 0.009, h * 0.004, "#4e4036", 4)
        A.add(blob(h * 0.08, *seg), W, M(*c, 0, a, 0, 1.2, 0.5, 1), tint=1)
        for k in range(0 if cheap else 3):
            b = a + k * 2.1
            A.add(box(0.7, 0.03, 1.0), W, M(c[0] + sin(b) * h * 0.08, c[1] + 0.2, c[2] + cos(b) * h * 0.08, 0.3, b, 0), tint=1)


@asset("tree_dipterocarp", "trees8", note="cây dầu/ cẩm liên rừng khộp (Đắk Lắk dry dipterocarp): crooked dark trunk, sparse clusters of "
       "big leaves, ~14 m; paint A = leaves (green May-Nov, rust-brown in the dry season)")
def tree_dipterocarp(A):
    _dipt(A, random.Random(31), 0, 0, 14)


def _buttress(A, x, z, n, L, H, col):
    for i in range(n):
        a = 2 * pi * i / n + 0.3
        A.add(loft([[(0.3, 0, -0.12), (L, 0, -0.12), (0.3, H, -0.12)], [(0.3, 0, 0.12), (L, 0, 0.12), (0.3, H, 0.12)]]), col,
              M(x, 0, z, 0, a, 0))


@asset("tree_evergreen_tall", PK, note="rainforest emergent (dầu rái/ sao, Cát Tiên): buttress roots, clean pale bole, broad "
       "cauliflower crown ~16 m wide above the canopy, ~38 m")
def tree_evergreen_tall(A):
    rnd = random.Random(32)
    A.add(lathe([(1.0, 0), (0.85, 1.5), (0.6, 12), (0.45, 26), (0, 30)], 8), "#9a9080")
    _buttress(A, 0, 0, 5, 2.6, 4.0, "#9a9080")
    for i in range(5):
        a = 2 * pi * i / 5 + 0.2
        _limb(A, (0, 25, 0), (sin(a) * 5.0, 31, cos(a) * 5.0), 0.3, 0.1, "#8a8070")
    _cr(A, rnd, 0, 32.0, 0, 9.0, 3.6, 9.0, 18, DKG, 0.42, 0.6, 0.6)


# ======================================================== forests and plantations =======================================
def _tr_tree(A, rnd, x, z, h, cr, cols, tcol="#6a5a4a", n=5, tr=0.2, tint=0):
    A.add(lathe([(tr, 0), (tr * 0.7, h * 0.5), (0, h - cr * 0.5)], 5), tcol, M(x, 0, z))
    _cr(A, rnd, x, h - cr * 0.8, z, cr, cr * 0.8, cr, n, cols, 0.5, 0.7, 0.85, tint=tint, seg=(5, 3))


def _ground(A, r, col, h=0.2):
    """(real3: no slab under a stand any more: on the country layer the ground shader paints the forest floor, and a pale
    disc showed from 80 m; kept as a no-op for its callers)"""


@asset("forest_evergreen", PK, note="rừng kín thường xanh: a ~14 m patch of tropical evergreen forest: one buttressed emergent, a "
       "closed canopy of 6 trees 16-22 m, understorey shrubs")
def forest_evergreen(A):
    rnd = random.Random(40)
    _ground(A, 7, "#4a3e2c")
    _buttress(A, 1, -1, 4, 1.8, 2.6, "#9a9080")
    _tr_tree(A, rnd, 1, -1, 30, 6.5, DKG, "#9a9080", n=10, tr=0.7)
    for i in range(6):
        a = 2 * pi * i / 6
        _tr_tree(A, rnd, sin(a) * 4.4, cos(a) * 4.4, rnd.uniform(15, 21), rnd.uniform(4.0, 4.8), GRN + DKG, n=6, tr=0.3)
    for i in range(6):
        a = 2 * pi * i / 6 + 0.5
        A.add(blob(1.2, 5, 3), rnd.choice(["#3f7a3a", "#4f8a3c"]), M(sin(a) * 6, 0.8, cos(a) * 6, 0, a, 0, 1, 0.7, 1))


@asset("forest_pine", PK, note="đồi thông Đà Lạt: a grassy ~15 m hill knoll with 6 Pinus kesiya 14-22 m")
def forest_pine(A):
    rnd = random.Random(41)
    A.add(lathe([(7.5, 0), (6.2, 1.0), (3.5, 2.0), (0, 2.4)], 10), "#7d8a4a")
    for x, z, h in ((0, 0, 22), (-3.5, 2, 18), (3.2, 2.8, 16), (-2.5, -3.5, 20), (3.6, -2.4, 17), (-5.2, -0.5, 14)):
        y0 = 2.4 * max(0.0, 1 - hypot(x, z) / 7.5) ** 0.7
        _pine(A, rnd, x, z, h, 5, cheap=True, y0=y0 - 0.2)


@asset("forest_tram", PK, note="rừng tràm U Minh: ~13 m patch of 11 slender pale melaleuca trees standing in dark peat water")
def forest_tram(A):
    rnd = random.Random(42)
    _ground(A, 6.5, "#56604a", 0.08)
    for i in range(11):
        a, r, h = i * 2.4, 1.0 + 4.8 * ((i + 0.5) / 11) ** 0.5, rnd.uniform(9, 14)
        x, z = sin(a) * r, cos(a) * r
        A.add(sweep([(x, 0, z), (x + rnd.uniform(-.3, .3), h * 0.6, z), (x, h, z)], [0.15, 0.1, 0.05], 5), "#d8ccb4")
        _cr(A, rnd, x, h * 0.75, z, 1.3, h * 0.22, 1.3, 6, ["#6e8a5e", "#5e7b52", "#7a956a"], 0.6, 0.8, 1.2, seg=(5, 3))


@asset("forest_dipterocarp", PK, note="rừng khộp (Đắk Lắk dry dipterocarp forest): ~14 m patch, 5 sparse crooked trees on dry "
       "grass; paint A = leaves (green May-Nov, rust-brown Dec-Apr)")
def forest_dipterocarp(A):
    rnd = random.Random(43)
    _ground(A, 7, "#b49a5a", 0.12)
    for x, z, h in ((0, 0, 15), (-4, 2.5, 11), (4, 3, 12), (-2.5, -4.5, 13), (4.2, -3.0, 10)):
        _dipt(A, rnd, x, z, h, cheap=True)
    for _ in range(10):
        a, r = rnd.uniform(0, 6.28), rnd.uniform(1, 6.5)
        A.add(cone(0.35, 0.6, 4), "#c9b070", M(sin(a) * r, 0.4, cos(a) * r))


@asset("plantation_acacia", PK, note="rừng keo trồng: a 12 x 12 m block, 3 rows of 4 straight acacia trees ~14 m on red soil")
def plantation_acacia(A):
    rnd = random.Random(44)
    A.add(box(12, 0.15, 12), "#9a5a3a", M(0, 0.075, 0))
    for i in range(3):
        for j in range(4):
            _tr_tree(A, rnd, -4 + 4 * i + rnd.uniform(-.2, .2), -4.5 + 3 * j, rnd.uniform(12.5, 15), 1.9,
                  ["#5a7d34", "#4f7230", "#64883c"], "#8c8478", n=5, tr=0.15)


@asset("bamboo_grove", PK, note="lũy tre làng: a 14 m village bamboo hedge on a low earth bank, culms arching outward, ~8 m")
def bamboo_grove(A):
    rnd = random.Random(45)
    A.add(lathe([(1.4, 0), (1.0, 0.5), (0, 0.6)], 6), "#7a6a4a", M(0, 0, 0, 0, 0, 0, 5.0, 1, 1))
    for c in range(5):
        cx = -5.6 + c * 2.8
        for i in range(5):
            a = rnd.uniform(0, 6.28)
            L, lean = rnd.uniform(7, 9.5), rnd.uniform(0.4, 0.6)
            dz = cos(a) * (0.6 if abs(cos(a)) > 0.3 else 1.0)
            pts = [(cx + sin(a) * L * lean * (k / 3) ** 1.7 * 0.6, 0.4 + L * k / 3 * (1 - 0.15 * k / 3), dz * L * lean * (k / 3) ** 1.7)
                   for k in range(4)]
            A.add(sweep(pts, [0.06, 0.05, 0.04, 0.03], 4), rnd.choice(["#7a9a3c", "#8aa444", "#9aab4a"]))
            for k in (1, 2, 3):
                x, y, z = pts[k]
                A.add(blob(rnd.uniform(0.7, 0.9), 5, 3), rnd.choice(["#4f8a3c", "#5c9845", "#477f36", "#6a9d48"]),
                      M(x, y - 0.6, z, 0, a, 0, 0.8, 1.4, 1.0))


# ======================================================== landscape =====================================================
def _karst(A, rnd, x, z, h, r, veg):
    rings = [(1.0, 0), (0.8, 0.03), (0.98, 0.09), (0.96, 0.3), (0.9, 0.55), (0.84, 0.75), (0.7, 0.9), (0.42, 0.98), (0.12, 1.0)]
    seg = 12
    jit = [rnd.uniform(0.75, 1.2) for _ in range(seg)]  # vertical fluting: each meridian keeps its bulge
    secs = []
    for k, (f, t) in enumerate(rings):
        sec = []
        for i in range(seg):
            a = 2 * pi * i / seg
            rr = r * f * (jit[i] * 0.7 + rnd.uniform(0.85, 1.15) * 0.3)
            sec.append((x + sin(a) * rr, h * t, z + cos(a) * rr))
        secs.append(sec)
    A.add(loft(secs[:3]), "#4b4e45", rough=0.28)  # wet, mossy glossy tidal notch
    A.add(loft(secs[2:]), "#9e9c94", rough=0.92)
    for _ in range(veg):  # scrub on the top and clinging to ledges
        k = rnd.choice((4, 5, 6, 7, 7, 8))
        i = rnd.randrange(seg)
        p = secs[k][i]
        A.add(blob(r * rnd.uniform(0.18, 0.28), 5, 3), rnd.choice(["#3f6e34", "#4a7a3a", "#5a8a42", "#35602e"]),
              M(p[0], p[1], p[2], 0, rnd.uniform(0, 6), 0, 1, 0.55, 1), rough=0.48)
    A.add(blob(r * 0.45, 6, 3), "#4a7a3a", M(x, h * 0.98, z, 0, 0, 0, 1, 0.35, 1), rough=0.48)


@asset("karst_tower", PK, note="núi đá vôi (Hạ Long / Tràng An / Hà Giang): a steep fluted grey limestone tower with a dark "
       "notch at its foot and scrub on ledges and top, ~55 m tall, ~28 m across")
def karst_tower(A):
    _karst(A, random.Random(50), 0, 0, 55, 14, 30)


@asset("karst_cluster", PK, note="cụm núi đá vôi: three limestone towers 70, 48 and 35 m, ~70 m across (Hạ Long bay islets / "
       "Tràng An)")
def karst_cluster(A):
    rnd = random.Random(51)
    _karst(A, rnd, -8, -6, 70, 14, 22)
    _karst(A, rnd, 15, 4, 48, 11, 16)
    _karst(A, rnd, -6, 17, 35, 9, 12)


def _band(r0, r1, a0, a1, y0, y1, n, cz, wob):
    secs = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        w = 1 + wob * sin(3 * a + r0)
        s, c = sin(a), cos(a)
        secs.append([(s * r0 * w, y0, cz + c * r0 * w), (s * r1 * w, y0, cz + c * r1 * w),
                     (s * r1 * w, y1, cz + c * r1 * w), (s * r0 * w, y1, cz + c * r0 * w)])
    return loft(secs)


@asset("terrace_slope", PK, note="ruộng bậc thang (Mù Cang Chải / Hoàng Su Phì): a ~30 m hillside of 9 curved contour terraces "
       "stepping up to a wooded crest; paint A = the paddies (water May-Jun, green Jul-Aug, gold Sep-Oct)")
def terrace_slope(A):
    rnd = random.Random(52)
    cz = -16.0  # the hill's centre behind; terraces are arcs around it, facing +z
    for k in range(9):
        ro = 31 - k * 2.6
        y = 1.3 * (k + 1)
        A.add(_band(ro - 2.6, ro, -0.75, 0.75, 0, y - 0.1, 10, cz, 0.03), "#7b5e3c", rough=0.84)
        A.add(_band(ro - 2.6, ro - 0.25, -0.75, 0.75, y - 0.1, y, 10, cz, 0.03), W, tint=1, rough=0.22)
    _cr(A, rnd, 0, 12.5, cz + 6, 7, 2.5, 4, 14, DKG, 0.4, 0.65, 0.7, seg=(5, 3), rough=0.46)


def _aerator(A, x, z, ry, n=4):
    """Paddle-wheel aerator: a shaft with n paddle wheels, two floats and a motor box, sitting on the water."""
    L = n * 1.0 + 0.6
    A.add(cyl(0.04, 0.04, L, 5), "steel_dark", M(x, 0.35, z, 0, ry, pi / 2))
    for i in range(n):
        o = -L / 2 + 0.8 + i * 1.0
        A.add(cyl(0.35, 0.35, 0.18, 8), "plastic_blue", M(x + cos(ry) * o, 0.35, z - sin(ry) * o, 0, ry, pi / 2))
    for s in (-1, 1):
        A.add(capsule(0.14, 0.7, 6, 2), "paint_matte", M(x + cos(ry) * s * L / 2, 0.12, z - sin(ry) * s * L / 2, pi / 2, ry, 0), rough=0.38)
    A.add(box(0.5, 0.35, 0.4), "plastic_red", M(x - cos(ry) * L / 2, 0.45, z + sin(ry) * L / 2, 0, ry, 0))
    A.add(box(L * 0.8, 0.02, 1.2), "#e9f2f0", M(x - sin(ry) * 0.8, 0.07, z - cos(ry) * 0.8, 0, ry, 0), rough=0.22)  # foam wake


def _pond(A, w, l, bank, water="#4a6a52", bank_col="#7a6a4a", bank_rough=0.84):
    for s in (-1, 1):
        A.add(box(w + 2 * bank, 0.5, bank), bank_col, M(0, 0.25, s * (l + bank) / 2), rough=bank_rough)
        A.add(box(bank, 0.5, l), bank_col, M(s * (w + bank) / 2, 0.25, 0), rough=bank_rough)
    A.add(box(w, 0.1, l), water, M(0, 0.05, 0), rough=0.04)


@asset("fish_pond", PK, note="ao cá: a 16 x 12 m village fish pond with earth banks, a bamboo jetty and one paddle-wheel aerator")
def fish_pond(A):
    _pond(A, 14, 10, 1.2)
    for i in range(4):  # jetty: posts and a plank deck from the front bank
        z = 4.0 - i * 1.0
        for s in (-0.5, 0.5):
            A.add(cyl(0.05, 0.05, 1.0, 4), "bamboo", M(-3 + s, 0.4, z))
    A.add(box(1.2, 0.08, 3.6), "bamboo_old", M(-3, 0.62, 2.9))
    _aerator(A, 3, -1.5, 0.3, 3)
    for i in range(3):
        A.add(cyl(0.03, 0.03, 1.6, 4), "bamboo", M(5.5 - i * 0.8, 0.6, 3.5 - i * 0.4, 0.2, 0, 0.1))


@asset("shrimp_pond", PK, note="ao tôm (Cà Mau / Bạc Liêu): a 20 x 20 m shrimp pond with plastic-lined banks and two paddle-wheel "
       "aerators churning foam, a feeding tray pole")
def shrimp_pond(A):
    _pond(A, 18, 18, 1.4, "#5a7a6a", "#2b2c2c", bank_rough=0.38)
    _aerator(A, -3, -4, 0.0, 5)
    _aerator(A, 3, 4, pi, 5)
    A.add(cyl(0.04, 0.04, 1.5, 4), "bamboo", M(7, 0.6, -7))
    A.add(cyl(0.4, 0.4, 0.05, 8), "plastic_black", M(7, 0.15, -7))


@asset("salt_field", PK, note="ruộng muối (Sa Huỳnh / Bạc Liêu / Hòn Khói): a ~18 x 16 m grid of shallow evaporation pans on low "
       "dykes, mirror brine pans, salt crusts, raked crystal pyramids & wooden salt rake")
def salt_field(A):
    rnd = random.Random(53)
    A.add(box(18, 0.15, 16), "#83725a", M(0, 0.075, 0), rough=0.86)
    for i in range(4):
        for j in range(3):
            x, z = -6.6 + i * 4.4, -5.0 + j * 5.0
            kind = (i + 2 * j) % 4
            col = ["#8eb0b8", "#c2d4d2", "#eef2ee", "#b2c8c8"][kind]
            rgh = [0.06, 0.24, 0.36, 0.12][kind]
            A.add(box(4.0, 0.06, 4.6), col, M(x, 0.16, z), rough=rgh)
            A.add(box(4.05, 0.03, 0.08), "wood_weathered", M(x, 0.17, z + 2.32))
    for _ in range(7):
        x, z = -8.8 + 4.4 * rnd.randrange(1, 4), -7.5 + 5.0 * rnd.randrange(0, 4)
        A.add(lathe([(0.62, 0.0), (0.45, 0.28), (0.18, 0.68), (0.0, 0.88)], 9), "salt_crystal", M(x, 0.18, z))
    A.add(cyl(0.02, 0.02, 1.8, 5), "bamboo", M(1.2, 0.45, 1.0, 0.9, 0.4, 0))
    A.add(box(0.55, 0.10, 0.04), "wood_weathered", M(0.75, 0.22, 0.25, 0, 0.4, 0))


@asset("lotus_pond", PK, note="đầm sen: a 10 x 8 m lotus pond, cupped hydrophobic pads on slender stalks, layered pink lotus "
       "blossoms with golden seed receptacles & buds (May-Aug)")
def lotus_pond(A):
    rnd = random.Random(54)
    _pond(A, 9, 7, 0.6, "#3f634c", "#665c42", bank_rough=0.80)
    for idx in range(34):
        x, z = rnd.uniform(-4.0, 4.0), rnd.uniform(-3.0, 3.0)
        h = rnd.choice((0.06, 0.06, 0.42, 0.78, 1.05))
        if h > 0.15:
            A.add(cyl(0.014, 0.018, h, 4), "#5b893d", M(x, h / 2, z), rough=0.58)
        rp = rnd.uniform(0.32, 0.48)
        col = rnd.choice(["#4b8838", "#579642", "#629c46"])
        A.add(lathe([(0.0, 0.0), (rp * 0.45, 0.012), (rp * 0.92, 0.045), (rp, 0.03), (rp * 0.98, 0.02), (0.0, -0.01)], 10),
              col, M(x, h, z, rnd.uniform(-0.18, 0.18), rnd.uniform(0, 6.28), rnd.uniform(-0.18, 0.18)), rough=0.34)
    for k in range(12):
        x, z = rnd.uniform(-3.8, 3.8), rnd.uniform(-2.8, 2.8)
        h = rnd.uniform(0.85, 1.28)
        A.add(cyl(0.015, 0.018, h, 4), "#5b893d", M(x, h / 2, z), rough=0.58)
        if k % 4 == 3:
            A.add(lathe([(0.0, 0.0), (0.065, 0.06), (0.045, 0.14), (0.0, 0.21)], 7), "#e589a8", M(x, h, z), rough=0.40)
        else:
            for ring, (n_pet, tilt, pr, pcol) in enumerate(((6, 0.92, 0.14, "#e67da2"), (5, 0.55, 0.11, "#f4abc4"))):
                for q in range(n_pet):
                    a = 6.283 * q / n_pet + ring * 0.5
                    A.add(sphere(0.065, 5, 4), pcol,
                          M(x + sin(a) * pr * 0.65, h + 0.05 + ring * 0.03, z + cos(a) * pr * 0.65,
                            cos(a) * tilt, a, -sin(a) * tilt, 0.65, 1.4, 0.35), rough=0.40)
            A.add(cyl(0.048, 0.028, 0.06, 7), "#e0b83a", M(x, h + 0.07, z), rough=0.68)


@asset("water_hyacinth", PK, note="lục bình: a ~5 x 3 m floating raft of glossy rosettes with lavender flower spikes, drifting on "
       "Mekong rivers (origin at the water surface)")
def water_hyacinth(A):
    rnd = random.Random(55)
    for _ in range(22):
        x, z = rnd.uniform(-2.4, 2.4) * 1.0, rnd.uniform(-1.4, 1.4)
        if (x / 2.5) ** 2 + (z / 1.5) ** 2 > 1:
            continue
        A.add(blob(rnd.uniform(0.3, 0.42), 5, 3), rnd.choice(["#5a9a3a", "#4f8a3c", "#6aa64c"]), M(x, 0.15, z, 0, rnd.uniform(0, 6), 0, 1, 0.7, 1), rough=0.36)
    for _ in range(7):
        x, z = rnd.uniform(-1.8, 1.8), rnd.uniform(-0.9, 0.9)
        A.add(cone(0.1, 0.35, 5), "#b49ad8", M(x, 0.55, z), rough=0.42)


@asset("lagoon_stakes", PK, note="đầm phá Tam Giang: rows of bamboo stakes (~2.5 m above water) holding fish-weir nets in a V "
       "(nò sáo), with a small stilt watch hut; origin at the water surface")
def lagoon_stakes(A):
    for s in (-1, 1):  # a V weir pointing +z, 12 m arms
        for k in range(9):
            d = k * 1.5
            A.add(cyl(0.04, 0.05, 3.2, 4), "bamboo", M(s * sin(0.5) * d, 0.9, 8 - cos(0.5) * d))
        L = 12
        A.add(box(0.03, 1.1, L), "#8a8f88", M(s * sin(0.5) * L / 2, 0.45, 8 - cos(0.5) * L / 2, 0, s * 0.5, 0), rough=0.84)
    for k in range(10):  # a straight leader fence of stakes
        A.add(cyl(0.04, 0.05, 3.2, 4), "bamboo", M(0, 0.9, -3 - k * 1.5))
    A.add(box(0.03, 1.0, 13.5), "#8a8f88", M(0, 0.4, -9.75), rough=0.84)
    for x in (-0.8, 0.8):
        for z in (9.2, 10.8):
            A.add(cyl(0.06, 0.06, 3.6, 4), "bamboo_old", M(x + 3, 1.3, z))
    A.add(box(2.0, 0.1, 2.0), "bamboo_old", M(3, 2.2, 10))
    A.add(box(1.6, 1.2, 1.6), "straw", M(3, 2.85, 10))
    A.add(hip(2.0, 2.3, 0.9), "straw", M(3, 3.45, 10))


# ======================================================== LIFE ==========================================================
GREEN, RED = "#4f8a3c", "#c8322a"
_tr_life("tree_phuong", "plant", None, ["city", "town", "village"], [5, 6, 7], 0.25, ["n", "blossom_red", 0],
      [[RED, W], [GREEN, W], ["#e0502a", W]])
_tr_life("tree_sau", "plant", [RR], ["city", "town"], None, 0.3)
_tr_life("tree_me", "plant", [CC, SE, MK], ["city", "town", "village"], None, 0.15)
_tr_life("palm_areca", "plant", None, ["village"], None, 0.2)
_tr_life("tree_thong", "plant", [HL, NM], ["highland", "forest"], None, 0.4)
_tr_life("tree_keo", "plant", [NM, CC, HL, SE], ["forest", "field", "highland"], None, 0.3)
_tr_life("tree_bach_dan", "plant", [NM, RR, CC, HL], ["highway", "field", "forest"], None, 0.15)
_tr_life("tree_gao", "plant", [RR, NM], ["village", "field"], [2, 3, 4], 0.1, None, [[RED, W], [GREEN, W]])
_tr_life("tree_su", "plant", None, ["town", "village", "city"], None, 0.1, None, [[W, W], ["#f2a6c0", W], ["#d04a5a", W]])
_tr_life("tree_bang_lang", "plant", [RR, CC, SE], ["city", "town"], [5, 6, 7], 0.2, ["n", "blossom_purple", 0],
      [["#9a6ac4", W], [GREEN, W]])
_tr_life("tree_ban", "plant", [NM], ["highland", "village"], [2, 3], 0.25, ["n", "blossom_white", 0],
      [["#f4f0ea", W], ["#e8b4d0", W], [GREEN, W]])
_tr_life("tree_tram", "plant", [MK], ["wetland", "forest"], None, 0.4)
_tr_life("tree_dipterocarp", "plant", [HL], ["forest", "highland"], None, 0.4,
      None, [["#7a8a3a", W], ["#a4642e", W], ["#5f8a3a", W]])
_tr_life("tree_evergreen_tall", "plant", [HL, SE, CC, NM], ["forest"], None, 0.1)
_tr_life("forest_evergreen", "plant", [HL, SE, CC, NM], ["forest"], None, 0.5)
_tr_life("forest_pine", "plant", [HL], ["highland", "forest"], None, 0.4)
_tr_life("forest_tram", "plant", [MK], ["wetland", "forest"], None, 0.5)
_tr_life("forest_dipterocarp", "plant", [HL], ["forest", "highland"], None, 0.4,
      None, [["#7a8a3a", W], ["#a4642e", W], ["#5f8a3a", W]])
_tr_life("plantation_acacia", "plant", [NM, CC, HL, SE], ["forest", "field"], None, 0.3)
_tr_life("bamboo_grove", "plant", [RR, CC, MK, NM], ["village"], None, 0.4)
_tr_life("karst_tower", "landscape", [NM, RR], ["sea", "island", "field", "highland"], None, 0.5)
_tr_life("karst_cluster", "landscape", [NM, RR], ["sea", "island", "field", "highland"], None, 0.3)
_tr_life("terrace_slope", "landscape", [NM], ["highland", "field"], None, 0.5, ["n", "fields_gold", 0],
      [["#d9b43a", W], ["#6aa64c", W], ["#8fb4c4", W]])
_tr_life("fish_pond", "landscape", [RR, CC, MK], ["village", "field"], None, 0.3)
_tr_life("shrimp_pond", "landscape", [MK, CC], ["coast", "wetland"], None, 0.4)
_tr_life("salt_field", "landscape", [CC, MK, RR], ["coast"], [1, 2, 3, 4, 5, 6, 7], 0.2)
_tr_life("lotus_pond", "landscape", [RR, MK, CC], ["village", "wetland"], [5, 6, 7, 8], 0.2)
_tr_life("water_hyacinth", "landscape", [MK, RR], ["river"], None, 0.4)
_tr_life("lagoon_stakes", "landscape", [CC], ["coast", "wetland"], None, 0.4)
