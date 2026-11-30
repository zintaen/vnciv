# Ethnic minority everyday / market-day dress for the map's walkers (pack people2). Only what the sources below
# describe is modelled (CHARS.md "Ethnic dress references" lists them per group); plain, dignified dress, no props.
# Figures are vnkit.py's person() (~1.55 m chibi: legs 0.05-0.57, torso 0.49-1.15, neck 1.08, head centre 1.36 r 0.3).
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


def _bands(A, rings, seg=8, m=None):
    """Stacked frusta [(y0, y1, r0, r1, colour)] (skirts, dresses, wraps), bottom to top."""
    for y0, y1, r0, r1, c in rings:
        A.add(lathe([(r0, y0), (r1, y1)], seg), c, m if m is not None else M(0, 0, 0))


def _ring(A, y, r, c, h=0.025, m=None, seg=8):
    A.add(cyl(r, r, h, seg), c, (m if m is not None else M(0, 0, 0)) @ M(0, y, 0, 0, 0, 0, 1, 1, 0.84))


def _sleeve_bands(A, t, cols, y0=-0.24):
    """Coloured bands round both sleeves near the cuff (arms hang from torso @ (±0.26, 0.17), tilted 0.12)."""
    for sx in (1, -1):
        arm = t @ M(sx * 0.26, 0.17, 0, 0, 0, sx * 0.12)
        for k, c in enumerate(cols):
            A.add(cyl(0.07, 0.07, 0.03, 6), c, arm @ M(0, y0 + 0.03 * k, 0))


def _scarf(A, c, h=0.2, r=0.335, y=1.52, tilt=-0.15):
    """A cloth wound round the head (a turban-like wrap; the hair under it)."""
    A.add(cyl(r, r * 0.97, h, 10), c, M(0, y, -0.02, tilt))


# --- H'Mông Hoa (Flower H'Mông, Bắc Hà): indigo jacket with embroidered sleeves, calf-length skirt with batik and
# embroidered bands (red, green, yellow, pink), front apron, wide belt, embroidered headcloth, black leg wraps, silver neck ring
@asset("walker_hmong_f", "people2", note="H'Mông Hoa woman (Bắc Hà): indigo jacket, banded pleated skirt to the calf, apron, wide belt, embroidered headcloth, black leg wraps, silver neck ring")
def walker_hmong_f(A):
    t = person(A, top=INDIGO, bottom=INDIGO, t_top=0, t_bot=0, hair="short", skirt=True)
    _bands(A, [(0.24, 0.3, 0.3, 0.29, "#c8263a"), (0.3, 0.38, 0.29, 0.28, "#e2b623"),
               (0.38, 0.62, 0.28, 0.22, "#d0558f")])
    for sx in (1, -1):  # black leg wraps
        A.add(cyl(0.08, 0.075, 0.2, 6), "#16161c", M(sx * 0.09, 0.15, sx * 0.06))
    A.add(box(0.26, 0.38, 0.03), BLACK_INDIGO, M(0, 0.45, 0.3, 0.12))  # front apron
    A.add(box(0.2, 0.05, 0.035), "#d0558f", M(0, 0.28, 0.33, 0.12))
    _ring(A, 0.62, 0.235, "#c8263a", h=0.07, seg=6)  # wide belt
    _sleeve_bands(A, t, ("#c8263a", "#2f8a4a"))
    _ring(A, 1.1, 0.12, SILVER, h=0.03, seg=6)
    _scarf(A, "#d0558f", h=0.2, y=1.52)


# --- H'Mông Đen (Black H'Mông, Sa Pa) man: loose near-black indigo trousers, long-sleeve shirt and jacket with an
# embroidered collar and silver buttons (no hat: its shape differs between sources)
@asset("walker_hmong_m", "people2", note="H'Mông Đen man (Sa Pa): near-black indigo hemp jacket with an embroidered collar and silver buttons, loose trousers")
def walker_hmong_m(A):
    t = person(A, top=BLACK_INDIGO, bottom=BLACK_INDIGO, t_top=0, t_bot=0)
    _ring(A, 0.24, 0.085, "#2f8a4a", h=0.03, m=t)
    _ring(A, 0.215, 0.11, "#c8263a", h=0.025, m=t)
    for k in range(4):
        A.add(box(0.034, 0.034, 0.015), SILVER, t @ M(0.05, 0.12 - k * 0.07, 0.165))
    for sx in (1, -1):  # loose trouser legs
        A.add(cyl(0.13, 0.12, 0.3, 8), BLACK_INDIGO, M(sx * 0.1, 0.22, sx * 0.06))


# --- Dao Đỏ (Red Dao) woman: red headscarf with tassels, long indigo tunic with red embroidered collar and placket and
# red wool pom-poms, belt, black trousers embroidered on the lower legs
@asset("walker_dao_f", "people2", note="Dao Đỏ woman: red headscarf with tassels, long indigo tunic with red collar/placket and pom-poms, belt, trousers embroidered at the shin")
def walker_dao_f(A):
    t = person(A, top=BLACK_INDIGO, bottom="#18181e", t_top=0, t_bot=0, hair="short")
    _bands(A, [(0.34, 0.6, 0.27, 0.23, BLACK_INDIGO)])  # tunic skirts below the belt
    _ring(A, 0.6, 0.225, "#e2b623", h=0.05)
    A.add(box(0.07, 0.5, 0.03), "#c8263a", t @ M(0, -0.02, 0.165))  # placket
    for k in range(4):
        A.add(box(0.05, 0.05, 0.04), "#e0303a", t @ M(-0.06 + 0.03 * (k % 2), 0.17 - k * 0.07, 0.19))
    _ring(A, 0.235, 0.1, "#c8263a", h=0.04, m=t, seg=6)
    for sx in (1, -1):  # embroidered lower legs (red, yellow, white)
        for k, c in enumerate(("#c8263a", "#e2b623")):
            A.add(cyl(0.106, 0.106, 0.04, 6), c, M(sx * 0.1, 0.14 + k * 0.045, sx * 0.06))
    A.add(sphere(0.35, 10, 6, y0=-0.1), "#d02a2a", M(0, 1.45, -0.02, 0, 0, 0, 1, 0.85, 1))
    for k in range(3):
        a = pi * (0.3 + 0.4 * k / 2)
        A.add(box(0.05, 0.07, 0.05), "#e8343a", M(cos(a) * 0.3, 1.38, -sin(a) * 0.25 - 0.06))


# --- Dao Đỏ man: black-indigo head cloth wound many times, short indigo jacket with a red strip on the left side and
# silver buttons at the right armpit
@asset("walker_dao_m", "people2", note="Dao Đỏ man: wound black-indigo head cloth, short indigo jacket with a red strip on the left and silver buttons, dark trousers")
def walker_dao_m(A):
    t = person(A, top=INDIGO, bottom=BLACK_INDIGO, t_top=0, t_bot=0, hair="short")
    A.add(box(0.05, 0.42, 0.03), "#c8263a", t @ M(0.09, -0.01, 0.16))
    for k in range(5):
        A.add(box(0.026, 0.026, 0.015), SILVER, t @ M(-0.17, 0.13 - k * 0.04, 0.1))
    _scarf(A, BLACK_INDIGO, h=0.26, r=0.34, y=1.56, tilt=0)


# --- Thái Đen (Black Thái) woman: snug dark blouse (xửa cóm) with silver buttons at the shoulder, long black tube skirt (xỉn),
# indigo khăn piêu with embroidered multicoloured ends; bun on the crown (married women)
@asset("walker_thai_f", "people2", note="Thái woman: snug dark blouse with silver buttons at the shoulder, long black tube skirt, indigo khăn piêu with embroidered ends")
def walker_thai_f(A):
    t = person(A, top=BLACK_INDIGO, bottom="#141418", t_top=0, t_bot=0, hair="short", skirt=True)
    _bands(A, [(0.04, 0.62, 0.2, 0.215, "#141418")], seg=14)
    for k in range(4):  # silver buttons from the neck along the left shoulder
        A.add(box(0.03, 0.03, 0.015), SILVER, t @ M(0.05 + 0.035 * k, 0.2 - 0.008 * k, 0.15 - 0.02 * k))
    A.add(sphere(0.345, 10, 6, y0=-0.05), INDIGO, M(0, 1.42, -0.03, -0.25, 0, 0, 1, 0.8, 1))
    for k, c in enumerate(("#c8263a", "#e2b623", "#2f8a4a")):  # embroidered piêu ends at the nape
        A.add(box(0.09, 0.1, 0.02), c, M(-0.1 + 0.1 * k, 1.12, -0.28, 0.3))


# --- Tày woman: indigo five-panel dress to mid-calf over wide indigo trousers, pink belt tied at the back, black
# round headscarf, silver necklace; almost no embroidery
@asset("walker_tay_f", "people2", note="Tày woman: indigo long dress to mid-calf, wide indigo trousers, pink belt, black headscarf, silver necklace")
def walker_tay_f(A):
    t = person(A, top=INDIGO, bottom=INDIGO, t_top=0, t_bot=0, hair="short")
    _bands(A, [(0.2, 0.62, 0.27, 0.22, INDIGO)])
    _ring(A, 0.62, 0.225, "#e58aa6", h=0.04)
    A.add(box(0.08, 0.2, 0.03), "#e58aa6", M(0, 0.52, -0.22, -0.1))
    _ring(A, 0.2, 0.11, SILVER, h=0.02, m=t, seg=10)
    for k in range(3):
        A.add(box(0.026, 0.026, 0.015), "#c9c3b4", t @ M(0.08, 0.14 - k * 0.06, 0.16))
    _scarf(A, "#16161a", h=0.16, y=1.54, tilt=-0.1)


# --- Ê Đê woman: indigo / black pullover top with narrow red-white-yellow stripe bands at the collar, sleeves and hem,
# wrapped skirt to the heel with the same bands
@asset("walker_ede_f", "people2", note="Ê Đê woman: indigo pullover top with red/white/yellow stripe bands at collar, sleeves and hem; wrapped skirt to the heel")
def walker_ede_f(A):
    t = person(A, top=BLACK_INDIGO, bottom=BLACK_INDIGO, t_top=0, t_bot=0, hair="short", skirt=True)
    _bands(A, [(0.04, 0.08, 0.215, 0.215, "#c8263a"), (0.08, 0.1, 0.215, 0.214, "#f0ede4"), (0.1, 0.12, 0.214, 0.213, "#e2b623"),
               (0.12, 0.62, 0.213, 0.2, BLACK_INDIGO)])
    for k, c in enumerate(("#c8263a", "#f0ede4", "#e2b623")):
        _ring(A, -0.26 + 0.025 * k, 0.205, c, h=0.024, m=t)
    _ring(A, 0.23, 0.09, "#c8263a", h=0.03, m=t)
    _sleeve_bands(A, t, ("#c8263a", "#e2b623"), y0=-0.1)


# --- Gia Rai woman: indigo wrapped skirt with a patterned border round the hem and a waistband with white tassels;
# short fitted long-sleeve blouse with one sleeve embroidered
@asset("walker_giarai_f", "people2", note="Gia Rai woman: indigo wrapped skirt with a patterned hem border and tasselled waistband, fitted blouse with one embroidered sleeve")
def walker_giarai_f(A):
    t = person(A, top=BLACK_INDIGO, bottom=INDIGO, t_top=0, t_bot=0, hair="short", skirt=True)
    _bands(A, [(0.08, 0.13, 0.215, 0.214, "#c8263a"), (0.13, 0.17, 0.214, 0.213, "#f0ede4"), (0.17, 0.6, 0.213, 0.2, INDIGO)])
    _ring(A, 0.6, 0.205, "#c8263a", h=0.035)
    for k in range(6):
        a = 2 * pi * k / 6
        A.add(box(0.02, 0.08, 0.01), "#f0ede4", M(sin(a) * 0.21, 0.55, cos(a) * 0.21, 0, a, 0))
    arm = t @ M(0.26, 0.17, 0, 0, 0, 0.12)
    for k, c in enumerate(("#c8263a", "#e2b623", "#f0ede4", "#c8263a")):  # the one embroidered sleeve
        A.add(cyl(0.07, 0.07, 0.035, 8), c, arm @ M(0, -0.04 - 0.05 * k, 0))


# --- Chăm woman (Ninh Thuận / Bình Thuận; An Giang): long áo dài sewn closed (no side slits) over a skirt (white for
# young, black for married women), headscarf over the hair. Paint A = the dress
@asset("walker_cham_f", "people2", note="Chăm woman: long closed áo dài (paint A) over a dark skirt, headscarf; paint A = the dress")
def walker_cham_f(A):
    t = person(A, top=W, bottom="#1c1c22", t_top=1, t_bot=0, hair="short", skirt=True)
    _bands(A, [(0.04, 0.28, 0.2, 0.205, "#1c1c22")])
    A.add(lathe([(0.25, 0.28), (0.21, 0.62)], 14), W, tint=1)
    A.add(sphere(0.345, 10, 6, y0=-0.3), "#efece4", M(0, 1.4, -0.03, -0.2, 0, 0, 1, 0.95, 1))
    A.add(box(0.5, 0.3, 0.06), "#efece4", M(0, 1.15, -0.2, 0.2))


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
