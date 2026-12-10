# Ethnic minority everyday / market-day dress for the map's walkers (pack people2). Only what the sources below
# describe is modelled (CHARS.md "Ethnic dress references" lists them per group); plain, dignified dress, no props.
# Figures use MakeHuman proportions (vnkit_mh.mh_figure, ~1.69 m adult height, ~400-580 tris).
SRC = {
    "hmong_hoa": ["https://vietnamnet.vn/en/young-mong-stylist-reconstructs-ethnic-costume-2160973.html",
                  "https://vietnamtourism.com/vi/van-hoa-h-mong-tai-viet-nam-cho-vai-thu-cong-va-homestay-o-v"],
    "hmong_den": ["https://english.vov.vn/en/your-vietnam/costumes-of-mong-people-in-sa-pa-814480.vov",
                  "https://nationalclothing.org/asia/22-vietnam/285-black-hmong-traditional-costume,-vietnam.html"],
    "dao_do": ["https://special.nhandan.vn/trang-phuc-truyen-thong-cua-nguoi-Dao-Do/index.html",
               "https://vnexpress.net/ve-ruc-ro-cua-trang-phuc-phu-nu-dao-do-2932135.html"],
    "thai": ["https://baovanhoa.vn/dan-toc-ton-giao/trang-phuc-phu-nu-thai-net-dep-van-hoa-doc-dao-cua-xu-thanh-209757.html",
             "https://en.vietnamplus.vn/thai-ethnic-group-dresses-to-impress-post55974.vnp"],
    "tay": ["https://mytour.vn/en/blog/du-lich/the-simple-yet-elegant-beauty-of-the-traditional-attire-of-the-tay-people-in-lang-son-mytour.html",
            "https://special.nhandan.vn/dt_tay_fr/index.html"],
    "ede": ["https://vietnam.vnanet.vn/english/tin-tuc/traditional-costumes-of-the-ede-316190.html"],
    "giarai": ["https://special.nhandan.vn/jarai-ethnic-minority-group/index.html"],
    "cham": ["https://vnexpress.net/ao-dai-cham-hut-hon-du-khach-2949462.html"],
}
INDIGO, BLACK_INDIGO, SILVER = "#2a3150", "#1d1f2c", "#d4d6da"


def _life(group, people, regions, share):
    return {"cls": "people", "regions": regions, "where": ["village", "market", "highland", "field"], "months": None,
            "hours": [5, 19], "weather": None, "group": [1, 3], "share": share, "people": people, "source": SRC[group]}


def _bands(A, rings, seg=10, m=None):
    """Stacked frusta [(y0, y1, r0, r1, colour)] (skirts, dresses, wraps), bottom to top."""
    for y0, y1, r0, r1, c in rings:
        A.add(lathe([(r0, y0), (r1, y1)], seg), c, m if m is not None else M(0, 0, 0))


def _ring(A, y, r, c, h=0.025, m=None, seg=10):
    A.add(cyl(r, r, h, seg), c, (m if m is not None else M(0, 0, 0)) @ M(0, y, 0, 0, 0, 0, 1, 1, 0.84))


def _sleeve_bands(A, anc, cols, off=0.04):
    """Coloured bands round both cuffs near wrist anchor."""
    for s in ("hand_L", "hand_R"):
        hm = anc[s]
        for k, c in enumerate(cols):
            A.add(cyl(0.052, 0.052, 0.024, 8), c, hm @ M(0, off + 0.026 * k, 0))


# --- H'Mông Hoa (Flower H'Mông, Bắc Hà)
@asset("walker_hmong_f", "people2", note="H'Mông Hoa woman (Bắc Hà): indigo jacket, banded pleated skirt to the calf, apron, wide belt, embroidered headcloth, black leg wraps, silver neck ring")
def walker_hmong_f(A):
    anc = mh_figure(A, top=INDIGO, bottom=INDIGO, t_top=0, t_bot=0, hair="short", gender=0.0, height=1.69,
                    hat="headwrap", hat_col="#d0558f", target_tris=340)  # noqa: F821
    y = anc["y"]
    _bands(A, [(y["ankle"] + 0.16, y["ankle"] + 0.23, 0.24, 0.23, "#c8263a"),
               (y["ankle"] + 0.23, y["ankle"] + 0.32, 0.23, 0.21, "#e2b623"),
               (y["ankle"] + 0.32, y["waist"], 0.21, 0.155, "#d0558f")])
    for sx in (1, -1):  # black leg wraps
        A.add(cyl(0.062, 0.056, 0.19, 8), "#16161c", M(sx * 0.095, y["ankle"] + 0.09, 0.0))
    A.add(box(0.20, 0.42, 0.025), BLACK_INDIGO, M(0, (y["knee"] + y["waist"]) * 0.5, 0.185, 0.10))  # front apron
    A.add(box(0.17, 0.045, 0.03), "#d0558f", M(0, y["knee"] + 0.04, 0.21, 0.10))
    _ring(A, y["waist"] + 0.01, 0.165, "#c8263a", h=0.06, seg=10)  # wide belt
    _sleeve_bands(A, anc, ("#c8263a", "#2f8a4a"))
    _ring(A, y["neck"] + 0.01, 0.088, SILVER, h=0.022, seg=10)


# --- H'Mông Đen (Black H'Mông, Sa Pa) man
@asset("walker_hmong_m", "people2", note="H'Mông Đen man (Sa Pa): near-black indigo hemp jacket with an embroidered collar and silver buttons, loose trousers")
def walker_hmong_m(A):
    anc = mh_figure(A, top=BLACK_INDIGO, bottom=BLACK_INDIGO, t_top=0, t_bot=0, gender=1.0, height=1.69, target_tris=420)  # noqa: F821
    y = anc["y"]
    _ring(A, y["neck"] + 0.005, 0.075, "#2f8a4a", h=0.025, seg=10)
    _ring(A, y["neck"] - 0.02, 0.095, "#c8263a", h=0.022, seg=10)
    for k in range(4):
        A.add(box(0.026, 0.026, 0.015), SILVER, anc["torso"] @ M(0.04, 0.11 - k * 0.065, 0.115))


# --- Dao Đỏ (Red Dao) woman
@asset("walker_dao_f", "people2", note="Dao Đỏ woman: red headscarf with tassels, long indigo tunic with red collar/placket and pom-poms, belt, trousers embroidered at the shin")
def walker_dao_f(A):
    anc = mh_figure(A, top=BLACK_INDIGO, bottom="#18181e", t_top=0, t_bot=0, hair="bun", gender=0.0, height=1.75,
                    hat="headwrap", hat_col="#d02a2a", target_tris=340)  # noqa: F821
    y = anc["y"]
    _bands(A, [(y["knee"] + 0.02, y["waist"], 0.21, 0.16, BLACK_INDIGO)])
    _ring(A, y["waist"] + 0.01, 0.165, "#e2b623", h=0.045, seg=10)
    A.add(box(0.055, 0.36, 0.025), "#c8263a", anc["torso"] @ M(0, -0.02, 0.11))  # placket
    for k in range(4):
        A.add(box(0.036, 0.036, 0.03), "#e0303a", anc["torso"] @ M(-0.045 + 0.02 * (k % 2), 0.12 - k * 0.06, 0.125))
    _ring(A, y["neck"] - 0.01, 0.082, "#c8263a", h=0.032, seg=10)
    for sx in (1, -1):  # embroidered lower legs
        for k, c in enumerate(("#c8263a", "#e2b623")):
            A.add(cyl(0.068, 0.068, 0.035, 8), c, M(sx * 0.095, y["ankle"] + 0.08 + k * 0.04, 0.0))
    for k in range(3):
        a = pi * (0.3 + 0.4 * k / 2)
        A.add(box(0.035, 0.055, 0.035), "#e8343a", anc["head"] @ M(cos(a) * 0.11, 0.09, -sin(a) * 0.10 - 0.03))


# --- Dao Đỏ man
@asset("walker_dao_m", "people2", note="Dao Đỏ man: wound black-indigo head cloth, short indigo jacket with a red strip on the left and silver buttons, dark trousers")
def walker_dao_m(A):
    anc = mh_figure(A, top=INDIGO, bottom=BLACK_INDIGO, t_top=0, t_bot=0, gender=1.0, height=1.69,
                    hat="headwrap", hat_col=BLACK_INDIGO, target_tris=400)  # noqa: F821
    A.add(box(0.04, 0.34, 0.025), "#c8263a", anc["torso"] @ M(0.065, -0.02, 0.11))
    for k in range(5):
        A.add(box(0.02, 0.02, 0.012), SILVER, anc["torso"] @ M(-0.12, 0.10 - k * 0.038, 0.075))


# --- Thái Đen (Black Thái) woman
@asset("walker_thai_f", "people2", note="Thái woman: snug dark blouse with silver buttons at the shoulder, long black tube skirt, indigo khăn piêu with embroidered ends")
def walker_thai_f(A):
    anc = mh_figure(A, top=BLACK_INDIGO, bottom="#141418", t_top=0, t_bot=0, hair="bun", gender=0.0, height=1.69,
                    hat="headwrap", hat_col=INDIGO, target_tris=360)  # noqa: F821
    y = anc["y"]
    _bands(A, [(y["ankle"] + 0.04, y["waist"], 0.175, 0.155, "#141418")], seg=12)
    for k in range(4):
        A.add(box(0.022, 0.022, 0.014), SILVER, anc["torso"] @ M(0.035 + 0.028 * k, 0.15 - 0.008 * k, 0.105 - 0.015 * k))
    for k, c in enumerate(("#c8263a", "#e2b623", "#2f8a4a")):
        A.add(box(0.055, 0.08, 0.018), c, anc["head"] @ M(-0.06 + 0.06 * k, 0.05, -0.115, 0.25))


# --- Tày woman
@asset("walker_tay_f", "people2", note="Tày woman: indigo long dress to mid-calf, wide indigo trousers, pink belt, black headscarf, silver necklace")
def walker_tay_f(A):
    anc = mh_figure(A, top=INDIGO, bottom=INDIGO, t_top=0, t_bot=0, hair="short", gender=0.0, height=1.69,
                    hat="headwrap", hat_col="#16161a", target_tris=360)  # noqa: F821
    y = anc["y"]
    _bands(A, [(y["ankle"] + 0.22, y["waist"], 0.195, 0.155, INDIGO)], seg=12)
    _ring(A, y["waist"] + 0.01, 0.162, "#e58aa6", h=0.035, seg=10)
    A.add(box(0.06, 0.18, 0.025), "#e58aa6", M(0, y["waist"] - 0.08, -0.145, -0.1))
    _ring(A, y["neck"] + 0.005, 0.082, SILVER, h=0.018, seg=10)


# --- Ê Đê woman
@asset("walker_ede_f", "people2", note="Ê Đê woman: indigo pullover top with red/white/yellow stripe bands at collar, sleeves and hem; wrapped skirt to the heel")
def walker_ede_f(A):
    anc = mh_figure(A, top=BLACK_INDIGO, bottom=BLACK_INDIGO, t_top=0, t_bot=0, hair="bun", gender=0.0, height=1.69, target_tris=350)  # noqa: F821
    y = anc["y"]
    _bands(A, [(y["ankle"] + 0.03, y["ankle"] + 0.07, 0.182, 0.182, "#c8263a"),
               (y["ankle"] + 0.07, y["ankle"] + 0.095, 0.182, 0.181, "#f0ede4"),
               (y["ankle"] + 0.095, y["ankle"] + 0.12, 0.181, 0.180, "#e2b623"),
               (y["ankle"] + 0.12, y["waist"], 0.180, 0.155, BLACK_INDIGO)], seg=12)
    for k, c in enumerate(("#c8263a", "#f0ede4", "#e2b623")):
        _ring(A, y["hip"] - 0.04 + 0.022 * k, 0.162, c, h=0.02, seg=10)
    _ring(A, y["neck"], 0.08, "#c8263a", h=0.024, seg=10)
    _sleeve_bands(A, anc, ("#c8263a", "#e2b623"), off=0.14)


# --- Gia Rai woman
@asset("walker_giarai_f", "people2", note="Gia Rai woman: indigo wrapped skirt with a patterned hem border and tasselled waistband, fitted blouse with one embroidered sleeve")
def walker_giarai_f(A):
    anc = mh_figure(A, top=BLACK_INDIGO, bottom=INDIGO, t_top=0, t_bot=0, hair="bun", gender=0.0, height=1.69, target_tris=350)  # noqa: F821
    y = anc["y"]
    _bands(A, [(y["ankle"] + 0.08, y["ankle"] + 0.13, 0.182, 0.181, "#c8263a"),
               (y["ankle"] + 0.13, y["ankle"] + 0.17, 0.181, 0.180, "#f0ede4"),
               (y["ankle"] + 0.17, y["waist"], 0.180, 0.155, INDIGO)], seg=12)
    _ring(A, y["waist"], 0.162, "#c8263a", h=0.03, seg=10)
    for k in range(6):
        a = 2 * pi * k / 6
        A.add(box(0.018, 0.07, 0.01), "#f0ede4", M(sin(a) * 0.158, y["waist"] - 0.04, cos(a) * 0.158, 0, a, 0))
    hm_l = anc["hand_L"]
    for k, c in enumerate(("#c8263a", "#e2b623", "#f0ede4", "#c8263a")):
        A.add(cyl(0.052, 0.052, 0.028, 8), c, hm_l @ M(0, 0.05 + 0.045 * k, 0))


# --- Chăm woman
@asset("walker_cham_f", "people2", note="Chăm woman: long closed áo dài (paint A) over a dark skirt, headscarf; paint A = the dress")
def walker_cham_f(A):
    anc = mh_figure(A, top=W, bottom="#1c1c22", t_top=1, t_bot=0, hair="short", gender=0.0, height=1.72,
                    hat="headwrap", hat_col="#efece4", target_tris=360)  # noqa: F821
    y = anc["y"]
    _bands(A, [(y["ankle"] + 0.04, y["ankle"] + 0.28, 0.175, 0.18, "#1c1c22")], seg=12)
    A.add(lathe([(0.20, y["ankle"] + 0.26), (0.155, y["waist"])], 12), W, tint=1)
    A.add(box(0.24, 0.24, 0.04), "#efece4", anc["head"] @ M(0, 0.02, -0.10, 0.2))


for _n, _g, _p, _r, _s in (("walker_hmong_f", "hmong_hoa", "H'Mông Hoa", ["north_mountains"], 0.3),
                           ("walker_hmong_m", "hmong_den", "H'Mông Đen", ["north_mountains"], 0.2),
                           ("walker_dao_f", "dao_do", "Dao Đỏ", ["north_mountains"], 0.2),
                           ("walker_dao_m", "dao_do", "Dao Đỏ", ["north_mountains"], 0.1),
                           ("walker_thai_f", "thai", "Thái", ["north_mountains"], 0.3),
                           ("walker_tay_f", "tay", "Tày", ["north_mountains"], 0.25),
                           ("walker_ede_f", "ede", "Ê Đê", ["highlands"], 0.3),
                           ("walker_giarai_f", "giarai", "Gia Rai", ["highlands"], 0.25),
                           ("walker_cham_f", "cham", "Chăm", ["central_coast", "mekong"], 0.15)):
    LIFE[_n] = _life(_g, _p, _r, _s)
# the only tinted part: the Chăm dress (the source gives no colour; plain everyday colours, paint B unused)
LIFE["walker_cham_f"]["paints"] = [["#e9e4d8", "#1c1c22"], ["#6e2a3a", "#1c1c22"], ["#2c4a6e", "#1c1c22"], ["#4f6b4a", "#1c1c22"]]
