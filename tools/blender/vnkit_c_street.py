# culture3d, street culture / village / Tết / signs (exec'd by vnkit_c.py in vnkit.py's namespace).
# sources (proportions):
#  - low plastic stool ("ghế lùn" Duy Tân): 29.6 x 24 x 21.4 cm, the medium one 32.5 x 29 x 26.3 cm,
#    https://www.bachhoaxanh.com/kinh-nghiem-hay/top-10-mau-ghe-nhua-gia-may-ben-dep-danh-cho-quan-cafe-1360645 (via search)
#  - thuyền thúng / thúng: woven bamboo strips, https://vi.wikipedia.org/wiki/Thuyền_thúng
#  - QCVN 41:2019/BGTVT Art. 16 Table 1: round sign D = 70 cm (red rim 10 cm, bar 5 cm), triangle side L = 70 cm,
#    octagon 60 cm, https://hethongphapluat.com/quy-chuan-ky-thuat-quoc-gia-qcvn-41-2019-bgtvt-ve-bao-hieu-duong-bo/dieu-16
#  - cờ: Hiến pháp 2013 Art. 13 (red field, width 2/3 of the length, centred yellow five-pointed star); star points
#    1/5 of the length from the centre, https://vi.wikipedia.org/wiki/Quốc_kỳ_Việt_Nam
#  - bàn thờ: common Lỗ Ban altar size 153 x 61 x 127 cm (furniture makers' catalogues; approx.)
#  - đèn ông sao ~0.5 m, quạt nan ~0.4 m, giếng đá ong 1.2 m inside (Đường Lâm wells), cổng làng 5-6 m wide, cây đa
#    ~15 m: sized from photos of common examples, approx.
# Everything else is sized from common objects and marked "approx." in ASSETS.md.
import random as _rnd
from math import asin

CP, CPV, CPW, CPH = CPACK + "-street", CPACK + "-village", CPACK + "-water", CPACK + "-home"  # noqa: F821 (packs by need: city streets, villages, waterside, homes and festivals)


def rrect_xz(w, l, r, n=3):
    """A rounded rectangle in plan [(x, z)…] (counter-clockwise), corner radius r, n segments per corner."""
    pts = []
    for cx, cz, a0 in ((w / 2 - r, l / 2 - r, 0), (-w / 2 + r, l / 2 - r, pi / 2), (-w / 2 + r, -l / 2 + r, pi), (w / 2 - r, -l / 2 + r, 1.5 * pi)):
        for k in range(n + 1):
            a = a0 + pi / 2 * k / n
            pts.append((cx + r * cos(a), cz + r * sin(a)))
    return pts


def slab(w, l, h, r, y0=0.0, n=3, taper=1.0):
    """A rounded-rectangle slab from y0 up by h; taper scales the top outline."""
    lo, hi = rrect_xz(w, l, r, n), rrect_xz(w * taper, l * taper, r * taper, n)
    return loft([[(x, y0, z) for x, z in lo], [(x, y0 + h, z) for x, z in hi]])


# ======================================================== plastic stools and tables ===================================
def stool(A, m=None, tint=1, H=0.265, T=0.29, B=0.32):
    """ghế nhựa lùn: a rounded-square seat T wide on four flared legs joined by a skirt band, a hand hole in the seat."""
    m = m or M()
    A.add(slab(T, T, 0.025, 0.05, H - 0.025, 3), "paint_matte", m, tint=tint)               # seat
    A.add(slab(T - 0.02, T - 0.02, 0.05, 0.045, H - 0.075, 3), "paint_matte", m, tint=tint)  # seat apron
    A.add(slab(0.1, 0.028, 0.002, 0.012, H, 2), "#151515", m)                                   # hand hole (a dark slot)
    for sx in (1, -1):
        for sz in (1, -1):
            top, bot = (sx * (T / 2 - 0.035), sz * (T / 2 - 0.035)), (sx * (B / 2 - 0.03), sz * (B / 2 - 0.03))
            A.add(sweep([(bot[0], 0.0, bot[1]), (top[0], H - 0.07, top[1])], [0.024, 0.02], 6), "paint_matte", m, tint=tint)
    # skirt band low between the legs (the stacking ring)
    A.add(loft([[(x, 0.07, z) for x, z in rrect_xz(B - 0.04, B - 0.04, 0.05, 2)], [(x, 0.095, z) for x, z in rrect_xz(B - 0.045, B - 0.045, 0.05, 2)]], caps=False), "paint_matte", m, tint=tint)


def low_table(A, m=None, tint=1, W_=0.62, L_=0.62, H=0.47):
    """bàn nhựa thấp: a ribbed square top with a rim on four square legs and a lower shelf ring."""
    m = m or M()
    A.add(slab(W_, L_, 0.03, 0.04, H - 0.03, 3), "paint_matte", m, tint=tint)
    A.add(slab(W_ - 0.03, L_ - 0.03, 0.05, 0.035, H - 0.08, 3), "paint_matte", m, tint=tint)
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(slab(0.045, 0.045, H - 0.08, 0.012, 0, 2, 1.15), "paint_matte", m @ M(sx * (W_ / 2 - 0.05), 0, sz * (L_ / 2 - 0.05)), tint=tint)
    for x in (-1, 1):
        A.add(box(0.025, 0.03, L_ - 0.12), "paint_matte", m @ M(x * (W_ / 2 - 0.05), 0.12, 0), tint=tint)
        A.add(box(W_ - 0.12, 0.03, 0.025), "paint_matte", m @ M(0, 0.12, x * (L_ / 2 - 0.05)), tint=tint)


def bowl(A, m, r=0.09, food="#c9a46a"):
    A.add(lathe([(0.035, 0), (0.04, 0.012), (r * 0.8, 0.04), (r, 0.07), (r - 0.006, 0.072), (r * 0.75, 0.045), (0.03, 0.018), (0, 0.018)], 14), "#efece4", m @ M(), rough=0.25)
    A.add(cyl(r * 0.93, r * 0.93, 0.004, 14), food, m @ M(0, 0.058, 0))


def glass_cup(A, m, tea="#8a5a1c", h=0.1):
    A.add(lathe([(0.03, 0), (0.035, 0.01), (0.04, h), (0.036, h), (0.031, 0.012), (0, 0.012)], 10), "glass", m)
    A.add(cyl(0.035, 0.031, h * 0.7, 10), tea, m @ M(0, 0.012 + h * 0.35, 0))


def chopsticks_tube(A, m):
    A.add(cyl(0.035, 0.035, 0.14, 8), "plastic_red", m @ M(0, 0.07, 0))
    for k in range(6):
        a = k * 1.05
        A.add(box(0.006, 0.24, 0.006), "bamboo", m @ M(sin(a) * 0.018, 0.17, cos(a) * 0.018, 0.08 * sin(a), 0, 0.08 * cos(a)))


@replace("stool_plastic", "props", note="ghế nhựa lùn: the low plastic stool of street eateries, 0.27 m high, rounded-square seat "
         "with a hand hole on four flared legs and a stacking ring; paint A", wear=0.25)
def stool_plastic(A):
    stool(A)


@replace("table_plastic", "props", note="bàn nhựa thấp: a low square plastic table, 0.47 m, ribbed top with a rim, four "
         "square legs and a low rail; paint A", wear=0.25)
def table_plastic(A):
    low_table(A)


@replace("stools_set", "props", note="a low plastic table (paint A) with four low stools (paint B), two glasses of trà đá, "
         "a chopstick tube and a sauce bottle", wear=0.3)
def stools_set(A):
    low_table(A)
    for i in range(4):
        a = i * pi / 2 + 0.25
        stool(A, M(sin(a) * 0.55, 0, cos(a) * 0.5, 0, a + 0.3, 0), tint=2)
    for x, z in ((-0.14, 0.08), (0.16, -0.06)):
        glass_cup(A, M(x, 0.47, z))
    chopsticks_tube(A, M(0.0, 0.47, -0.16))
    A.add(lathe([(0.025, 0), (0.025, 0.12), (0.012, 0.15), (0.01, 0.18), (0, 0.18)], 8), "lens_red", M(0.18, 0.47, 0.16))  # tương ớt


# ======================================================== phở stall ==================================================
@asset("pho_stall", CP, note="quán phở vỉa hè: a stainless steel cart-cabinet with a glass case (noodles, herbs, sliced beef), "
       "a big broth pot on a gas ring, a ladle, stacked bowls, two low tables and eight low stools; paint A = tables, "
       "paint B = stools", wear=0.45)
def pho_stall(A):
    # cabinet (inox) 1.2 x 0.55 x 0.85 on castors, glass case on top, at the back (z < 0)
    cz = -0.75
    A.add(slab(1.2, 0.55, 0.72, 0.03, 0.1, 2), "steel", M(0, 0, cz))
    A.add(box(1.22, 0.03, 0.57), "alu", M(0, 0.835, cz))
    for sx in (1, -1):
        A.add(box(0.5, 0.6, 0.01), "alu", M(sx * 0.28, 0.45, cz + 0.28))                       # door panels
        A.add(box(0.012, 0.15, 0.02), "chrome", M(sx * 0.06, 0.5, cz + 0.29))                 # handles
        for sz in (1, -1):
            wheel(A, sx * 0.5, 0.05, cz + sz * 0.2, 0.05, 0.03, 8)
    # glass case: frame + panes, food inside
    gy = 0.85
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(box(0.02, 0.45, 0.02), "alu", M(sx * 0.58, gy + 0.225, cz + sz * 0.25))
    A.add(box(1.18, 0.02, 0.52), "alu", M(0, gy + 0.45, cz))
    A.add(box(1.16, 0.43, 0.005), "glass", M(0, gy + 0.225, cz + 0.25))
    for sx in (1, -1):
        A.add(box(0.005, 0.43, 0.48), "glass", M(sx * 0.58, gy + 0.225, cz))
    for i in range(5):
        A.add(slab(0.18, 0.12, 0.05, 0.03, gy, 2), ["#f2ecdc", "#f2ecdc", "#5f9a45", "#9a3a30", "#e8e2cc"][i], M(-0.45 + i * 0.22, 0, cz + 0.05))
    # gas ring and the broth pot (nồi nước dùng) at the left end, outside the case
    px = -0.85
    A.add(box(0.5, 0.45, 0.5), "steel_dark", M(px, 0.225, cz))
    A.add(cyl(0.16, 0.18, 0.06, 12), "steel_dark", M(px, 0.48, cz))
    A.add(lathe([(0, 0.0), (0.27, 0.0), (0.3, 0.03), (0.3, 0.5), (0.31, 0.52), (0.29, 0.52), (0.28, 0.06), (0, 0.06)], 20), "alu", M(px, 0.51, cz))
    A.add(cyl(0.28, 0.28, 0.01, 20), "#8a5a26", M(px, 0.96, cz))                            # broth
    A.add(lathe([(0.3, 0), (0.3, 0.02), (0.1, 0.08), (0.03, 0.1), (0.03, 0.14), (0, 0.14)], 20), "alu", M(px + 0.18, 1.02, cz, 0, 0, 0.9))  # lid leaning
    A.add(sweep([(px - 0.1, 0.95, cz), (px - 0.2, 1.2, cz + 0.05), (px - 0.25, 1.45, cz + 0.1)], 0.01, 5), "chrome")  # ladle handle
    for k in range(6):
        bowl(A, M(0.4, 0.86 + k * 0.03, cz + 0.36 + 0.0))
    for k, (x, z) in enumerate(((-0.75, 0.35), (0.75, 0.45))):
        low_table(A, M(x, 0, z, 0, 0.1 * k, 0))
        for i in range(4):
            a = i * pi / 2 + 0.3 + k
            stool(A, M(x + sin(a) * 0.55, 0, z + cos(a) * 0.5, 0, a + 0.4, 0), tint=2)
        bowl(A, M(x - 0.1, 0.47, z + 0.05), 0.1, "#c97a3a")
        chopsticks_tube(A, M(x + 0.15, 0.47, z - 0.12))
    # a plastic crate of herbs and a water bucket by the cart
    A.add(box(0.4, 0.22, 0.3), "plastic_red", M(0.85, 0.11, cz))
    for i in range(6):
        A.add(sphere(0.07, 6, 4), "#4f8a3c", M(0.73 + (i % 3) * 0.12, 0.24, cz - 0.07 + (i // 3) * 0.14, 0, 0, 0, 1, 0.6, 1))
    A.add(lathe([(0.13, 0), (0.16, 0.3), (0.15, 0.3), (0.12, 0.02), (0, 0.02)], 12), "plastic_blue", M(1.15, 0, cz + 0.2))


# ======================================================== nón lá =======================================================
def nonla(A, m, D=0.44, H=0.2, ribs=12, strap=True):
    """nón lá: a cone of dried palm leaf over 16 bamboo rings (vành), D across, H high; the rings show as fine ridges."""
    prof = []
    for k in range(ribs + 1):
        f = k / ribs
        r = D / 2 * (1 - f)
        y = H * f
        prof.append((r, y))
        if 0 < k < ribs:
            prof.append((r - 0.0015, y + H / ribs * 0.5))
    prof = [(D / 2 + 0.004, -0.004)] + prof
    A.add(lathe(prof, 20), "leaf_hat", m)
    A.add(lathe([(D / 2 - 0.004, 0.002), (0.004, H - 0.006), (0, H - 0.006)], 20), "#cbb886", m @ M(0, -0.004, 0))  # inside
    A.add(lathe([(D / 2 + 0.006, -0.006), (D / 2 + 0.006, 0.006), (D / 2 - 0.006, 0.006), (D / 2 - 0.006, -0.006)], 20), "bamboo", m)  # rim
    if strap:  # quai: a soft ribbon loop under the cone
        pts = [(sin(a) * 0.08, -0.02 - 0.12 * cos(a / 2) ** 2 + 0.06, 0) for a in [(-pi / 2) + pi * k / 8 for k in range(9)]]
        A.add(sweep([(D * 0.28, 0.04, 0)] + [(p[0], p[1] - 0.04, 0.0) for p in pts] + [(-D * 0.28, 0.04, 0)], 0.006, 4, 3.0), "#b8322a", m)


@asset("non_la", CP, note="nón lá: a conical hat of dried palm leaf over 16 bamboo rings, 0.44 m across, with a red ribbon "
       "strap (carried, hung on a stall or worn; origin at the rim centre)", ground=False, wear=0.2)
def non_la(A):
    nonla(A, M())


# ======================================================== woven things =================================================
def woven(A, prof, m, seg=20, a="bamboo", b="bamboo_old", bands=None):
    """A lathe whose rings alternate two weave colours band by band (reads as nan tre strips at a distance)."""
    for k in range(len(prof) - 1):
        A.add(lathe([prof[k], prof[k + 1]], seg, phase=(k % 2) * pi / seg), a if k % 2 == 0 else b, m)


def basket_round(A, m, r=0.22, h=0.22, fill=None, rnd=None):
    """thúng / sọt: a round woven basket with a thick rim; fill = list of colours of round produce heaped on top."""
    n = 6
    prof = [(r * (0.72 + 0.28 * (k / n) ** 0.6), h * k / n) for k in range(n + 1)]
    woven(A, prof, m, 16)
    A.add(lathe([(r * 0.7, 0.0), (0, 0.0)], 16), "bamboo_old", m @ M(0, 0.005, 0))
    A.add(lathe([(r + 0.012, h - 0.015), (r + 0.016, h + 0.012), (r - 0.012, h + 0.012), (r - 0.012, h - 0.015)], 16), "bamboo_old", m)
    if fill:
        rnd = rnd or _rnd.Random(3)
        A.add(sphere(r * 0.95, 12, 6, y0=0), fill[0], m @ M(0, h - 0.02, 0, 0, 0, 0, 1, 0.35, 1))
        for i in range(9):
            a, d = rnd.uniform(0, 6.28), rnd.uniform(0, r * 0.7)
            A.add(sphere(rnd.uniform(0.035, 0.05), 7, 5), fill[i % len(fill)], m @ M(sin(a) * d, h + 0.03 + 0.04 * (1 - d / r), cos(a) * d))


def tray(A, m, r=0.32, fill=None, rnd=None):
    """nong / mẹt: a flat round woven tray with a rim, produce on it."""
    woven(A, [(0.0, 0.0), (r * 0.5, 0.004), (r * 0.9, 0.01), (r, 0.035)], m, 18)
    A.add(lathe([(r + 0.01, 0.025), (r + 0.01, 0.045), (r - 0.01, 0.045), (r - 0.01, 0.025)], 18), "bamboo_old", m)
    if fill:
        rnd = rnd or _rnd.Random(5)
        for i in range(10):
            a, d = rnd.uniform(0, 6.28), rnd.uniform(0, r * 0.75)
            A.add(sphere(rnd.uniform(0.03, 0.045), 6, 4), fill[i % len(fill)], m @ M(sin(a) * d, 0.035, cos(a) * d, 0, 0, 0, 1, 0.8, 1))


# ======================================================== gánh hàng rong =============================================
@asset("ganh_hang_rong", CP, note="gánh hàng rong: a 1.6 m bamboo carrying pole (đòn gánh) with a quang of four cords at "
       "each end holding a round basket of fruit (front) and a flat tray on a basket (back); the pole at shoulder height "
       "1.3 m, origin under its middle (a carrier stands there, pole along z)", wear=0.3)
def ganh_hang_rong(A):
    Y, half = 1.3, 0.78
    A.add(sweep([(0, Y - 0.02, -half - 0.04), (0, Y + 0.02, -0.4), (0, Y + 0.035, 0), (0, Y + 0.02, 0.4), (0, Y - 0.02, half + 0.04)],
                [0.018, 0.024, 0.026, 0.024, 0.018], 6, 0.6), "bamboo")
    for sz, kind in ((1, "fruit"), (-1, "tray")):
        z = sz * half
        hook = (0, Y - 0.04, z)
        A.add(lathe([(0.025, -0.01), (0.03, 0.0), (0.025, 0.01), (0.018, 0.0)], 8), "steel_dark", M(0, Y - 0.06, z, pi / 2, 0, 0))
        ry = 0.36
        for k in range(4):  # the four cords of the quang down to the basket rim
            a = pi / 4 + k * pi / 2
            A.add(sweep([hook, (sin(a) * ry, 0.3, z + cos(a) * ry)], 0.006, 4), "#6a5a3a")
        A.add(lathe([(ry + 0.01, 0.26), (ry + 0.01, 0.29), (ry - 0.01, 0.29), (ry - 0.01, 0.26)], 16), "rattan", M(0, 0, z))
        if kind == "fruit":
            basket_round(A, M(0, 0.02, z), 0.3, 0.26, ["#e8a020", "#f0c040", "#d06020", "#7aa040"], _rnd.Random(1))
        else:
            basket_round(A, M(0, 0.02, z), 0.3, 0.2)
            tray(A, M(0, 0.23, z), 0.38, ["#f2e6c4", "#e8d4a0", "#c9a46a"], _rnd.Random(2))


# ======================================================== xe bánh mì ================================================
@replace("stall_cart", "props", note="xe bánh mì: a wooden street cart on two bicycle wheels with a glass case of baguettes "
         "and fillings, a charcoal grill, a cutting board and a canvas awning on poles; paint A = awning", wear=0.45)
def stall_cart(A):
    # body 1.4 x 0.62, top at 0.85 (a hand cart's working height), wheels at the back, a leg at the front
    A.add(slab(1.4, 0.62, 0.6, 0.02, 0.25, 2), "wood", M())
    A.add(box(1.46, 0.035, 0.68), "alu", M(0, 0.865, 0))
    for x in (-0.35, 0.35):
        A.add(box(0.6, 0.45, 0.01), "wood_dark", M(x, 0.52, 0.316))
    for sx in (1, -1):
        A.add(lathe([(0.3, -0.016), (0.33, -0.01), (0.33, 0.01), (0.3, 0.016)], 18), "tyre", M(sx * 0.74, 0.33, -0.05, 0, 0, pi / 2))
        A.add(lathe([(0.29, -0.012), (0.3, 0.012), (0.27, 0.012), (0.27, -0.012)], 18), "chrome", M(sx * 0.74, 0.33, -0.05, 0, 0, pi / 2))
        for k in range(8):
            A.add(box(0.006, 0.54, 0.006), "steel", M(sx * 0.74, 0.33, -0.05, k * pi / 8, 0, 0))
        A.add(box(0.03, 0.35, 0.03), "wood_dark", M(sx * 0.62, 0.13, 0.25))                        # front legs
    A.add(sweep([(0.7, 0.8, -0.31), (0.75, 0.82, -0.55), (0.55, 0.85, -0.62)], 0.015, 5), "steel")   # push handle
    A.add(sweep([(-0.7, 0.8, -0.31), (-0.75, 0.82, -0.55), (-0.55, 0.85, -0.62)], 0.015, 5), "steel")
    A.add(box(1.1, 0.02, 0.02), "steel", M(0, 0.85, -0.62))
    # glass case on the right two thirds
    gx, gw, gy = 0.18, 0.95, 0.883
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(box(0.02, 0.42, 0.02), "alu", M(gx + sx * gw / 2, gy + 0.21, sz * 0.27))
    A.add(box(gw + 0.02, 0.02, 0.56), "alu", M(gx, gy + 0.42, 0))
    A.add(box(gw, 0.4, 0.005), "glass", M(gx, gy + 0.2, 0.275))
    A.add(box(gw, 0.005, 0.54), "glass", M(gx, gy + 0.4, 0))
    for sx in (1, -1):
        A.add(box(0.005, 0.4, 0.54), "glass", M(gx + sx * gw / 2, gy + 0.2, 0))
    for i in range(11):  # baguettes stacked in the case
        A.add(capsule(0.035, 0.22, 8, 3), "#d99a48", M(gx - 0.36 + (i % 6) * 0.13, gy + 0.05 + (i // 6) * 0.06, -0.08 + 0.05 * (i % 2), 0, 0.15, pi / 2, 1, 1, 0.8))
    for i, c in enumerate(("#e8d6b0", "#a8402a", "#5f9a45", "#d8b070")):  # pâté, xá xíu, herbs, pickles in trays
        A.add(slab(0.17, 0.12, 0.035, 0.02, gy, 2), "alu", M(gx - 0.35 + i * 0.23, 0, 0.13))
        A.add(slab(0.15, 0.1, 0.01, 0.02, gy + 0.03, 2), c, M(gx - 0.35 + i * 0.23, 0, 0.13))
    # charcoal grill + cutting board on the left
    A.add(box(0.36, 0.1, 0.3), "steel_dark", M(-0.48, 0.93, 0.05))
    A.add(box(0.33, 0.012, 0.27), "#c84a1a", M(-0.48, 0.975, 0.05))
    for k in range(6):
        A.add(box(0.34, 0.008, 0.006), "steel", M(-0.48, 0.99, -0.07 + k * 0.05))
    A.add(slab(0.3, 0.2, 0.025, 0.02, 0.883, 2), "wood", M(-0.48, 0, -0.2))
    # awning: four poles, a canvas sheet sloping to the front with a valance
    for sx in (1, -1):
        for sz, h in ((-1, 2.0), (1, 1.85)):
            A.add(cyl(0.012, 0.012, h - 0.88, 6), "steel", M(sx * 0.68, 0.88 + (h - 0.88) / 2, sz * 0.29))
    A.add(box(1.75, 0.012, 1.0), "paint_matte", M(0, 1.98, 0.08, 0.15, 0, 0), tint=1)
    A.add(box(1.75, 0.16, 0.01), "paint_matte", M(0, 1.84, 0.58), tint=1)


# ======================================================== sạp chợ ===================================================
@asset("market_stall", CP, note="sạp chợ: a 2 x 1.2 m wooden stall table on posts under a tarpaulin canopy on bamboo poles, "
       "with round trays and baskets of fruit and vegetables, a dial scale and a hanging bunch of bananas; paint A = "
       "the tarpaulin", wear=0.5)
def market_stall(A):
    W_, L_, H = 2.0, 1.2, 0.72
    A.add(box(W_, 0.05, L_), "wood_weathered", M(0, H, 0))
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(box(0.07, H, 0.07), "wood_dark", M(sx * (W_ / 2 - 0.05), H / 2, sz * (L_ / 2 - 0.05)))
        A.add(box(0.05, 0.05, L_), "wood_dark", M(sx * (W_ / 2 - 0.05), 0.15, 0))
    for sx in (1, -1):  # bamboo canopy poles: taller at the back
        for sz, h in ((-1, 2.4), (1, 2.15)):
            A.add(cyl(0.025, 0.03, h, 7), "bamboo", M(sx * (W_ / 2 + 0.05), h / 2, sz * (L_ / 2 + 0.05)))
    # the tarp: a slightly sagging sheet (loft of 3 sections) and a front valance
    secs = []
    for k in range(7):
        x = -W_ / 2 - 0.25 + (W_ + 0.5) * k / 6
        sag = 0.06 * sin(pi * k / 6)
        secs.append([(x, 2.42 - sag, -L_ / 2 - 0.3), (x, 2.28 - sag * 1.4, 0), (x, 2.13 - sag, L_ / 2 + 0.45)])
    V, F = [], []
    for s in secs:
        V.extend(s)
    for k in range(6):
        for j in range(2):
            a, b = k * 3 + j, (k + 1) * 3 + j
            F.append((a, b, b + 1, a + 1))
    A.add((V + [(x, y - 0.012, z) for x, y, z in V], F + [tuple(reversed([i + len(V) for i in f])) for f in F]), "paint_matte", tint=1)
    A.add(box(W_ + 0.5, 0.2, 0.01), "paint_matte", M(0, 2.03, L_ / 2 + 0.45), tint=1)
    rnd = _rnd.Random(11)
    goods = [["#e8a020", "#f0c040"], ["#3f7a3a", "#5f9a45", "#76b055"], ["#c8302a", "#d84a3a"], ["#7a3a6a", "#5a2a4a"], ["#e8e0c0", "#d8cfa8"]]
    for i, (x, z) in enumerate(((-0.6, 0.25), (0.1, 0.3), (0.7, 0.2), (-0.3, -0.3), (0.45, -0.3))):
        tray(A, M(x, H + 0.025, z), 0.3, goods[i], rnd)
    basket_round(A, M(-0.75, 0, 0.85), 0.25, 0.3, goods[1], rnd)
    basket_round(A, M(0.2, 0, 0.9), 0.22, 0.26, goods[2], rnd)
    # dial scale (cân đồng hồ)
    A.add(box(0.22, 0.03, 0.2), "steel", M(0.9, H + 0.12, -0.1))
    A.add(box(0.2, 0.09, 0.18), "plastic_red", M(0.9, H + 0.07, -0.1))
    A.add(cyl(0.09, 0.09, 0.05, 14), "plastic_red", M(0.9, H + 0.2, 0.0, pi / 2, 0, 0))
    A.add(cyl(0.075, 0.075, 0.01, 14), "sign_white", M(0.9, H + 0.2, 0.026, pi / 2, 0, 0))
    # bananas hanging from the front rail
    A.add(cyl(0.012, 0.012, W_ + 0.1, 5), "bamboo", M(0, 2.05, L_ / 2 + 0.05, 0, 0, pi / 2))
    A.add(cyl(0.004, 0.004, 0.3, 4), "#6a5a3a", M(0.6, 1.9, L_ / 2 + 0.05))
    A.add(cyl(0.02, 0.025, 0.4, 6), "#6a7a3a", M(0.6, 1.6, L_ / 2 + 0.05))
    for t in range(4):
        for k in range(5):
            a = k * 1.25 + t
            A.add(capsule(0.022, 0.13, 6, 3), "#d8c040", M(0.6 + sin(a) * 0.07, 1.48 + t * 0.09, L_ / 2 + 0.05 + cos(a) * 0.07, -cos(a) * 0.9, 0, sin(a) * 0.9))


# ======================================================== trà đá ======================================================
@asset("tra_da", CP, note="góc trà đá vỉa hè: a low wooden bench-table with a big insulated tea jug, glasses of iced tea, "
       "a plate of roasted peanuts and a jar of sweets, a bamboo water pipe, and four low stools; paint A = stools",
       wear=0.45)
def tra_da(A):
    A.add(box(0.9, 0.04, 0.4), "wood_weathered", M(0, 0.4, 0))
    for sx in (1, -1):
        A.add(box(0.04, 0.38, 0.34), "wood_dark", M(sx * 0.4, 0.19, 0))
    A.add(box(0.8, 0.03, 0.03), "wood_dark", M(0, 0.12, 0))
    # the tea jug (bình đá): a squat cylinder with a lid and a tap, on the bench's left
    A.add(lathe([(0, 0), (0.12, 0), (0.13, 0.02), (0.13, 0.26), (0.11, 0.29), (0, 0.29)], 16), "plastic_red", M(-0.28, 0.42, 0.02))
    A.add(lathe([(0.115, 0), (0.115, 0.03), (0.05, 0.05), (0, 0.05)], 16), "sign_white", M(-0.28, 0.71, 0.02))
    A.add(cyl(0.012, 0.012, 0.05, 6), "sign_white", M(-0.28, 0.47, 0.17, pi / 2, 0, 0))
    for i, (x, z) in enumerate(((-0.02, 0.1), (0.1, -0.05), (0.18, 0.11), (0.02, -0.12))):
        glass_cup(A, M(x, 0.42, z), "#9a6a24", 0.09)
    A.add(cyl(0.08, 0.07, 0.015, 12), "sign_white", M(0.3, 0.43, -0.05))
    for i in range(7):
        A.add(sphere(0.012, 5, 3), "#b07a40", M(0.3 + 0.03 * sin(i), 0.445, -0.05 + 0.03 * cos(i * 1.3)))
    A.add(lathe([(0, 0), (0.05, 0), (0.06, 0.12), (0.045, 0.15), (0, 0.15)], 12), "glass", M(0.36, 0.42, 0.12))
    A.add(cyl(0.048, 0.048, 0.02, 12), "plastic_blue", M(0.36, 0.58, 0.12))
    A.add(cyl(0.04, 0.04, 0.1, 10), "#d8a040", M(0.36, 0.48, 0.12))
    # điếu cày leaning on the bench end
    A.add(cyl(0.025, 0.028, 0.65, 8), "bamboo", M(0.52, 0.32, 0.12, 0, 0, -0.25))
    A.add(cyl(0.008, 0.01, 0.1, 5), "bamboo_old", M(0.47, 0.18, 0.15, 0.9, 0, 0))
    for i in range(4):
        a = (-0.6, 0.6, pi - 0.5, pi + 0.5)[i]
        stool(A, M(sin(a) * 0.5 + (0.0 if i < 2 else 0.0), 0, cos(a) * 0.55, 0, a, 0))


# ======================================================== chum, vại ====================================================
@asset("chum_vai", CPV, note="chum và vại: a big unglazed clay storage jar (chum, ~0.9 m) with a wooden lid and a coconut-shell "
       "ladle, and a smaller brown-glazed vại beside it", wear=0.35)
def chum_vai(A):
    A.add(lathe([(0, 0), (0.22, 0), (0.33, 0.12), (0.4, 0.35), (0.39, 0.55), (0.31, 0.75), (0.24, 0.84), (0.25, 0.88), (0.2, 0.89), (0.19, 0.84), (0, 0.84)], 20), "terracotta", M())
    A.add(lathe([(0, 0), (0.27, 0), (0.27, 0.035), (0.05, 0.05), (0.05, 0.08), (0, 0.08)], 16), "wood_weathered", M(0, 0.885, 0))
    A.add(lathe([(0.0, 0.0), (0.06, 0.01), (0.075, 0.05), (0.07, 0.06), (0.0, 0.02)], 10), "wood_dark", M(0.16, 0.97, 0.05))  # gáo dừa
    A.add(cyl(0.008, 0.008, 0.38, 5), "bamboo", M(0.0, 0.99, 0.05, 0, 0, pi / 2 + 0.05))
    A.add(lathe([(0, 0), (0.16, 0), (0.22, 0.12), (0.23, 0.32), (0.2, 0.45), (0.21, 0.48), (0.17, 0.48), (0.16, 0.45), (0, 0.45)], 18), "ceramic_glaze", M(0.62, 0, 0.12))
    A.add(lathe([(0, 0), (0.2, 0), (0.2, 0.02), (0.04, 0.05), (0, 0.05)], 14), "terracotta", M(0.62, 0.48, 0.12))


# ======================================================== lúa phơi, rơm ================================================
@asset("lua_phoi", CPV, note="lúa phơi: freshly threshed rice spread to dry on a 3 x 2 m patch of yard, raked into furrows, a "
       "wooden rake and a heap at one side; origin at the patch centre", wear=0.2)
def lua_phoi(A):
    W_, L_, n = 3.0, 2.0, 14
    V, F = [], []
    nx, nz = 24, 16
    for j in range(nz + 1):
        for i in range(nx + 1):
            x, z = -W_ / 2 + W_ * i / nx, -L_ / 2 + L_ * j / nz
            edge = min(1.0, (W_ / 2 - abs(x)) / 0.15, (L_ / 2 - abs(z)) / 0.15)
            V.append((x, max(0.0, edge) * (0.025 + 0.025 * sin(z * pi * n / L_)), z))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            F.append((a, a + nx + 1, a + nx + 2, a + 1))
    A.add((V + [(x, -0.002, z) for x, _, z in V], F + [tuple(reversed([i + len(V) for i in f])) for f in F]), "rice_grain")
    A.add(sphere(0.45, 14, 6, y0=0), "rice_grain", M(1.75, 0, 0.3, 0, 0, 0, 1, 0.45, 1))
    A.add(box(0.5, 0.06, 0.03), "wood", M(1.5, 0.04, -0.6, 0, 0.4, 0))
    for k in range(9):
        A.add(box(0.012, 0.05, 0.012), "wood", M(1.5 + (k - 4) * 0.055 * cos(0.4), 0.0, -0.6 + (k - 4) * 0.055 * sin(-0.4) + 0.015))
    A.add(cyl(0.015, 0.015, 1.6, 6), "bamboo", M(1.5 + 0.8 * sin(0.4 + pi / 2) * 0.0 - 0.3, 0.05, -1.3, pi / 2 - 0.03, 0.4, 0))


@asset("rom_ra", CPV, note="đống rơm: a village straw stack built around a bamboo pole, ~2.6 m high and 2.2 m across, with a "
       "straw cap and loose straw at the foot", wear=0.15)
def rom_ra(A):
    rnd = _rnd.Random(7)
    prof = [(1.0, 0), (1.12, 0.35), (1.1, 0.8), (0.88, 1.35), (0.62, 1.8), (0.34, 2.2), (0.1, 2.45), (0.0, 2.5)]
    for k in range(len(prof) - 1):
        A.add(lathe([prof[k], prof[k + 1]], 18, phase=k * 0.2), "straw" if k % 2 else "#c8ab5c", M())
    A.add(cyl(0.03, 0.04, 0.9, 6), "bamboo_old", M(0, 2.75, 0))
    A.add(cone(0.35, 0.3, 10), "#b89a4c", M(0, 2.45, 0))
    for _ in range(10):
        a, d = rnd.uniform(0, 6.28), rnd.uniform(1.0, 1.4)
        A.add(box(0.5, 0.02, 0.05), "straw", M(sin(a) * d, 0.02, cos(a) * d, 0, a + rnd.uniform(-0.6, 0.6), 0))


# ======================================================== small hand props ============================================
def s_star(R, r, n=5, a0=0.0):
    """A star outline in a plane [(u, v)…]: n points at radius R, the inner corners at r (counter-clockwise)."""
    return [((R if k % 2 == 0 else r) * sin(a0 + pi * k / n), (R if k % 2 == 0 else r) * cos(a0 + pi * k / n)) for k in range(2 * n)]


@asset("quat", CPH, note="quạt nan: a round hand fan of split bamboo ribs fanned from a bamboo handle and covered with paper "
       "(paint A), ~0.42 m long; origin at the handle's end, the face upright along +y", ground=False, wear=0.15)
def quat(A):
    A.add(cyl(0.009, 0.011, 0.13, 6), "bamboo", M(0, 0.065, 0))
    face = [(0.0, 0.12)] + [(0.14 * sin(a), 0.27 + 0.14 * cos(a)) for a in [-2.2 + 4.4 * k / 14 for k in range(15)]]
    A.add(prism([(u, v) for u, v in face], 0.004, -0.002), "fabric", M(0, 0, 0, -pi / 2, 0, 0), tint=1)  # plan (x, z) -> upright
    for k in range(9):
        a = -1.9 + 3.8 * k / 8
        A.add(box(0.005, 0.15, 0.006), "bamboo_old", M(0.07 * sin(a), 0.2 + 0.07 * cos(a), 0, 0, 0, -a))
    A.add(sweep([(0.14 * sin(a), 0.27 + 0.14 * cos(a), 0) for a in [-2.2 + 4.4 * k / 14 for k in range(15)]], 0.004, 4), "bamboo")


@asset("long_den", CPH, note="đèn ông sao: the Trung thu five-pointed star lantern of a bamboo frame covered in red cellophane "
       "(paint A), 0.5 m across, with paper tassels at two points and a candle inside, carried on a 0.9 m bamboo stick; "
       "origin at the stick's foot", ground=False, wear=0.1)
def long_den(A):
    st = s_star(0.25, 0.1)
    cy = 1.12
    A.add(loft([[(u, cy + v, -0.045) for u, v in st], [(u, cy + v, 0.045) for u, v in st]]), "fabric", tint=1)
    for i in range(10):  # bamboo frame along the edges, both faces
        (u0, v0), (u1, v1) = st[i], st[(i + 1) % 10]
        for z in (-0.047, 0.047):
            A.add(sweep([(u0, cy + v0, z), (u1, cy + v1, z)], 0.004, 4), "bamboo")
    for k in range(0, 10, 2):  # spokes from the hub to the points (the frame's inner bracing)
        A.add(sweep([(0, cy, 0.05), (st[k][0] * 0.95, cy + st[k][1] * 0.95, 0.05)], 0.003, 3), "bamboo_old")
    A.add(cyl(0.012, 0.012, 0.04, 6), "sign_white", M(0, cy - 0.02, 0))   # candle
    A.add(sphere(0.008, 6, 3), "glass_lamp", M(0, cy + 0.01, 0))
    for k in (4, 6):  # tassels hanging from the lower points
        u, v = st[k]
        for j in range(5):
            A.add(box(0.012, 0.22, 0.002), "fabric", M(u + (j - 2) * 0.012, cy + v - 0.11, 0, 0, 0, (j - 2) * 0.06), tint=2)
    A.add(cyl(0.011, 0.013, 0.95, 6), "bamboo", M(0, 0.475, 0.06))
    A.add(sweep([(0, 0.92, 0.06), (0, cy + st[5][1], 0.0)], 0.006, 4), "bamboo")


# ======================================================== Tết ==========================================================
def s_pot(A, m, r=0.24, h=0.36, col="ceramic_glaze"):
    """A glazed flower pot with a foot and a rolled lip, soil on top."""
    A.add(lathe([(0, 0), (r * 0.62, 0), (r * 0.66, 0.04), (r * 0.6, 0.06), (r * 0.9, h * 0.55), (r, h * 0.92), (r * 1.06, h),
                 (r * 0.98, h * 1.02), (r * 0.9, h * 0.95), (0, h * 0.95)], 14), col, m)
    A.add(cyl(r * 0.88, r * 0.88, 0.01, 14), "#3a2a1c", m @ M(0, h * 0.93, 0))


@asset("cay_quat", CPH, note="cây quất Tết: a kumquat bush ~1.3 m in a glazed pot, a dense round crown hung with orange fruit "
       "and a few red envelopes (blank) on the branches", wear=0.15)
def cay_quat(A):
    # Leaves: cards on the foliage atlas (F_clump, vnkit_c_foliage.py: loaded by the time a model is built).
    rnd = _rnd.Random(21)
    s_pot(A, M(), 0.26, 0.4, "ceramic_glaze")
    c, R = (0.0, 0.94, 0.0), (0.44, 0.46, 0.44)
    at = lambda th, ph, k=1.0: (R[0] * k * cos(ph) * sin(th) * (1 - 0.32 * max(0.0, sin(ph))), c[1] + R[1] * k * sin(ph),  # noqa: E731
                                R[2] * k * cos(ph) * cos(th) * (1 - 0.32 * max(0.0, sin(ph))))  # (rounder below, narrow at the top: trained to a cone)
    F_limb(A, [(0, 0.36, 0), (0.01, 0.6, 0), (0, 0.95, 0.01), (0, 1.25, 0)], 0.028, 0.008, col="#5b4632", seg=7)  # noqa: F821
    for i in range(12):
        a, y = 2.39996 * i, 0.52 + 0.05 * i
        F_limb(A, [(0, y, 0), F_v(at(a, (y + 0.05 - c[1]) / R[1] * 1.1, 0.8), (0, 0.05, 0))], 0.012, 0.004, col="#5b4632", seg=4)  # noqa: F821
    for i in range(230):
        th, ph = 2.39996 * i, asin(max(-0.96, min(1.0, -0.96 + 1.96 * (i + 0.5) / 230)))
        F_clump(A, rnd, at(th, ph, rnd.uniform(0.62, 0.98)), rnd.uniform(0.17, 0.24), "broad_glossy",  # noqa: F821
                rnd.choice(["#3f7f33", "#4a8c3a", "#356f2c", "#5a9a45"]), c, out=0.7, n=2, tilt=0.5)
    for i in range(150):  # ripe kumquats, 3.4 to 4 cm, round and a little long, hanging at the crown's face
        th, ph = 2.39996 * i + 0.7, asin(max(-0.93, min(0.97, -0.93 + 1.9 * (i + 0.5) / 150)))
        r = rnd.uniform(0.017, 0.02)
        A.add(sphere(r, 8, 5), rnd.choice(["#f08a1a", "#ee7f12", "#f59a26"]), M(*at(th, ph, rnd.uniform(1.0, 1.12)), 0, 0, 0, 1, 1.15, 1), rough=0.3)
    for k in range(5):  # red envelopes
        th = 0.8 + k * 1.257
        p = at(th, 0.1 + 0.25 * (k % 2), 1.07)
        A.add(box(0.05, 0.09, 0.004), "sign_red", M(*p, 0, th, 0))


@asset("cay_dao", CPH, note="cây đào Tết: a peach-blossom branch tree ~1.8 m in a glazed pot, bare dark branches with pink "
       "blossom clusters (paint A, so bích đào / phai / bạch are paints) and a few young leaves", wear=0.1)
def cay_dao(A):
    rnd = _rnd.Random(22)
    s_pot(A, M(), 0.28, 0.42, "ceramic_glaze")
    tips = []

    def branch(p, d, L, r, depth):
        q = (p[0] + d[0] * L, p[1] + d[1] * L, p[2] + d[2] * L)
        mid = (p[0] + d[0] * L / 2 + rnd.uniform(-0.04, 0.04), p[1] + d[1] * L / 2, p[2] + d[2] * L / 2 + rnd.uniform(-0.04, 0.04))
        A.add(sweep([p, mid, q], [r, r * 0.85, r * 0.7], 5), "wood_dark")
        if depth == 0:
            tips.append(q); return
        for _ in range(2 if depth > 1 else 3):
            a, t = rnd.uniform(0, 6.28), rnd.uniform(0.35, 0.8)
            nd = (d[0] * 0.6 + sin(a) * t, d[1] * 0.75 + 0.25, d[2] * 0.6 + cos(a) * t)
            n = (nd[0] ** 2 + nd[1] ** 2 + nd[2] ** 2) ** 0.5
            branch(q, (nd[0] / n, nd[1] / n, nd[2] / n), L * 0.68, r * 0.62, depth - 1)
            tips.append(q)
    branch((0, 0.4, 0), (0.05, 1, 0.0), 0.5, 0.045, 3)
    for p in tips:
        for _ in range(4):
            bloom(A, rnd, (p[0] + rnd.uniform(-0.07, 0.07), p[1] + rnd.uniform(-0.08, 0.05), p[2] + rnd.uniform(-0.07, 0.07)), 0.075, "paint_matte", 1)  # noqa: F821
        A.add(sphere(0.02, 5, 3), "#6a9a3a", M(p[0] + 0.03, p[1] + 0.02, p[2], 0, 0, 0, 1.6, 0.5, 1), rough=0.44)


# ======================================================== ancestral altar ============================================
def s_cau_doi(A, x, y, z, h=1.6, w=0.26, gold=True):
    """One câu đối board: lacquer red with a gilt border, blank (no characters anywhere in the kit)."""
    A.add(box(w, h, 0.03), "wood_lacquer_red", M(x, y, z), bev=0.006)
    if gold:
        for sx in (1, -1):
            A.add(box(0.012, h - 0.04, 0.008), "gold_leaf", M(x + sx * (w / 2 - 0.02), y, z + 0.017))
        for sy in (1, -1):
            A.add(box(w - 0.04, 0.012, 0.008), "gold_leaf", M(x, y + sy * (h / 2 - 0.02), z + 0.017))


@asset("cau_doi", CPH, note="câu đối: a pair of vertical lacquered red boards with gilt borders, 1.6 x 0.26 m, hung 0.9 m apart "
       "either side of an altar or a door (blank: the kit carries no characters); origin on the floor between them, "
       "boards facing +z, against a wall at z = 0", ground=False, wear=0.1)
def cau_doi(A):
    for sx in (1, -1):
        s_cau_doi(A, sx * 0.45, 1.75, 0.02)


@asset("ban_tho", CPH, note="bàn thờ gia tiên: a carved dark wood altar 1.53 x 0.61 m (a Lỗ Ban size), its top at 1.27 m on a "
       "stepped base, with a bronze incense bowl (bát hương), two candlesticks, a five-fruit tray (mâm ngũ quả), vases of "
       "flowers, cups and a framed board behind (blank), a blank câu đối pair either side; faces +z, back at z = -0.31",
       wear=0.15)
def ban_tho(A):
    W_, D_, H = 1.53, 0.61, 1.27
    A.add(box(W_ + 0.06, 0.05, D_ + 0.04), "wood_dark", M(0, H - 0.025, 0), bev=0.01)              # top
    A.add(box(W_ - 0.04, 0.16, D_ - 0.06), "wood_dark", M(0, H - 0.13, 0))                           # apron with carvings
    for k in range(5):
        A.add(box(0.22, 0.1, 0.01), "gold_leaf", M(-0.6 + k * 0.3, H - 0.13, D_ / 2 - 0.025))
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(lathe([(0.05, 0), (0.045, 0.12), (0.035, 0.2), (0.035, H - 0.25), (0.045, H - 0.2), (0, H - 0.2)], 8),
                  "wood_dark", M(sx * (W_ / 2 - 0.06), 0, sz * (D_ / 2 - 0.06)))
    A.add(box(W_ - 0.1, 0.03, D_ - 0.1), "wood_dark", M(0, 0.35, 0))                                # lower shelf
    A.add(box(W_ - 0.3, 0.2, D_ - 0.25), "wood_dark", M(0, H + 0.1, -0.1))                          # raised step at the back
    Y, Y2 = H, H + 0.2
    # bát hương (cast bronze), incense sticks, brass candlesticks, cups, vases, fruit tray
    A.add(lathe([(0, 0), (0.07, 0), (0.08, 0.02), (0.1, 0.06), (0.11, 0.13), (0.1, 0.14), (0.0, 0.13)], 14), "bronze", M(0, Y2, -0.1))
    for k in range(5):
        A.add(cyl(0.002, 0.002, 0.3, 3), "#8a2a1a", M(-0.03 + 0.015 * k, Y2 + 0.27, -0.1, 0.03 * (k - 2), 0, 0.04 * (k - 2)))
    for sx in (1, -1):
        A.add(lathe([(0.06, 0), (0.06, 0.02), (0.015, 0.04), (0.015, 0.28), (0.05, 0.3), (0.05, 0.31), (0, 0.31)], 10), "brass", M(sx * 0.4, Y2, -0.1))
        A.add(cyl(0.018, 0.018, 0.1, 8), "sign_red", M(sx * 0.4, Y2 + 0.36, -0.1))
        A.add(lathe([(0, 0), (0.05, 0), (0.06, 0.08), (0.04, 0.2), (0.05, 0.26), (0, 0.24)], 10), "ceramic_glaze", M(sx * 0.62, Y, -0.12))
        for j in range(5):  # cúc vàng in the vase
            A.add(sphere(0.035, 6, 4), "#e8b42a", M(sx * 0.62 + 0.05 * sin(j * 1.3), Y + 0.33 + 0.03 * (j % 2), -0.12 + 0.05 * cos(j * 1.3)), rough=0.42)
        A.add(cyl(0.022, 0.018, 0.04, 8), "ceramic_white", M(sx * 0.15, Y2 + 0.02, 0.02))  # chén nước
    A.add(lathe([(0, 0), (0.05, 0), (0.05, 0.1), (0.17, 0.14), (0.18, 0.16), (0, 0.15)], 14), "brass", M(0, Y, 0.15))  # mâm bồng
    A.add(sphere(0.12, 10, 6, y0=0), "#e0c040", M(0, Y + 0.16, 0.15, 0, 0, 0, 1, 0.6, 1), rough=0.42)           # bananas under (nải chuối)
    rnd = _rnd.Random(24)
    for i, c in enumerate(["#f08a1a", "#e8c020", "#8ab030", "#c8302a", "#f08a1a", "#6a9a2a", "#e8c020"]):
        a = i * 0.9
        A.add(sphere(0.045, 7, 5), c, M(0.08 * sin(a), Y + 0.25 + rnd.uniform(0, 0.04) + (0.05 if i == 6 else 0), 0.15 + 0.08 * cos(a)), rough=0.32)
    A.add(box(0.7, 0.5, 0.03), "wood_lacquer_red", M(0, Y + 0.75, -D_ / 2 + 0.02), bev=0.01)          # board (blank)
    A.add(box(0.74, 0.54, 0.02), "gold_leaf", M(0, Y + 0.75, -D_ / 2 + 0.005))
    for sx in (1, -1):
        s_cau_doi(A, sx * 0.95, Y + 0.6, -D_ / 2 + 0.02, 1.4, 0.22)


# ======================================================== flag ========================================================
@asset("co", CPH, note="cờ đỏ sao vàng on a 4 m pole (household / street flag): a 1.2 x 0.8 m red field (width 2/3 of the "
       "length) with a centred yellow five-pointed star whose points lie 1/5 of the length from its centre, slightly "
       "waved; origin at the pole foot, the flag flying toward +x", wear=0.1)
def co(A):
    Hp, L_, W_ = 4.0, 1.2, 0.8
    A.add(cyl(0.018, 0.024, Hp, 8), "galv", M(0, Hp / 2, 0))
    A.add(sphere(0.03, 8, 4), "gold_leaf", M(0, Hp + 0.02, 0))
    A.add(cyl(0.05, 0.06, 0.08, 8), "concrete", M(0, 0.04, 0))
    y0 = Hp - 0.05 - W_
    nx, ny = 12, 2

    def wav(x):
        return 0.04 * sin(x / L_ * 2.5 * pi) * (x / L_)
    V, F = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x = 0.025 + L_ * i / nx
            V.append((x, y0 + W_ * j / ny, wav(x - 0.025)))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            F.append((a, a + 1, a + nx + 2, a + nx + 1))
    n = len(V)
    A.add((V + [(x, y, z - 0.003) for x, y, z in V], F + [tuple(reversed([i + n for i in f])) for f in F]), "sign_red")
    cx, cyy = 0.025 + L_ / 2, y0 + W_ / 2
    st = s_star(L_ / 5, L_ / 5 * 0.382)
    for zo in (0.002, -0.005):  # both faces
        A.add(([(cx + u, cyy + v, wav(cx + u - 0.025) + zo) for u, v in st] + [(cx, cyy, wav(cx - 0.025) + zo)],
               [(10, k, (k + 1) % 10) if zo > 0 else (10, (k + 1) % 10, k) for k in range(10)]), "sign_yellow")


# ======================================================== village =====================================================
@asset("hang_rao_tre", CPV, note="hàng rào tre: a 3 m x 1.2 m village bamboo fence segment: a post every 1.5 m, three split-bamboo "
       "rails and close vertical slats tied on; tileable along x (the post at +x belongs to the next segment)", wear=0.4)
def hang_rao_tre(A):
    rnd = _rnd.Random(31)
    for x in (-1.5, 0.0):
        A.add(cyl(0.04, 0.045, 1.4, 7), "bamboo_old", M(x, 0.7, 0))
        A.add(cyl(0.042, 0.042, 0.02, 7), "bamboo", M(x, 0.95, 0))  # node
    for y in (0.25, 0.7, 1.1):
        A.add(cyl(0.022, 0.022, 3.0, 5), "bamboo", M(0, y, 0.05, 0, 0, pi / 2))
    for k in range(30):
        x = -1.45 + k * 0.1
        h = 1.15 + rnd.uniform(-0.05, 0.06)
        A.add(box(0.035, h, 0.01), "bamboo" if k % 3 else "bamboo_old", M(x, h / 2 + 0.02, 0.08, 0, rnd.uniform(-0.15, 0.15), rnd.uniform(-0.03, 0.03)))
    for x in (-1.5, 0.0):
        for y in (0.25, 0.7, 1.1):
            A.add(box(0.06, 0.03, 0.12), "rattan", M(x, y, 0.04))  # lashings


@asset("gieng_lang", CPV, note="giếng làng: a round village well of laterite (đá ong) blocks, 1.2 m inner diameter, wall 0.7 m "
       "high and 0.25 m thick, water 1 m down, a paved apron, a bamboo-pole bucket (gầu) resting on the rim", wear=0.5)
def gieng_lang(A):
    ri, ro, h = 0.6, 0.85, 0.7
    for k in range(4):  # laterite block courses, staggered, alternating tone
        A.add(lathe([(ro, k * h / 4), (ro, (k + 1) * h / 4 - 0.008), (ri, (k + 1) * h / 4 - 0.008), (ri, k * h / 4)], 14, phase=(k % 2) * pi / 14),
              "#9a5a34" if k % 2 else "#8a4e2c", rough=0.90)
    A.add(lathe([(ri, -1.0), (ri, h), (ri - 0.001, h)], 14), "stone_moss")  # damp inner well wall
    A.add(lathe([(ri, -1.0), (0, -1.0)], 14), "water")
    A.add(lathe([(ro + 0.03, h - 0.01), (ro + 0.03, h + 0.05), (ri - 0.02, h + 0.05), (ri - 0.02, h - 0.01)], 14), "stone_weathered")  # cap
    A.add(lathe([(1.3, 0.0), (1.3, 0.05), (ro, 0.05), (ro, 0.0)], 14), "stone_weathered")  # apron
    A.add(lathe([(0, 0), (0.12, 0), (0.15, 0.22), (0.14, 0.23), (0, 0.02)], 10), "galv", M(0.45, h + 0.05, 0.62, 0.3, 0, 0))  # gầu tôn
    A.add(cyl(0.018, 0.018, 2.2, 6), "bamboo", M(-0.2, h + 0.4, 0.75, 0, 0, 1.2))


@asset("cong_lang", CPV, note="cổng làng (Northern delta): a 5.6 m wide brick-and-lime gate, an arched 2.4 m x 2.9 m passage "
       "under a tiled double-eaved roof with curled corners, two side pillars topped by lotus finials, a blank name "
       "plaque over the arch (no characters); faces +z, origin at the threshold centre", wear=0.55)
def cong_lang(A):
    Wg, Dg, Hw = 3.6, 1.2, 3.6
    # the gate block with an arched opening: weathered lime & laterite base piers + lintel band with an arch
    pw = (Wg - 2.4) / 2
    for sx in (1, -1):
        A.add_trim(box(pw, Hw, Dg), "#e4dcc8", {"band": "vua_voi_reu", "sheet": "heritage"}, M(sx * (1.2 + pw / 2), Hw / 2, 0), bev=0.02)
        A.add_trim(box(pw + 0.04, 0.48, Dg + 0.04), "#ffffff", {"band": "da_ong", "sheet": "heritage"}, M(sx * (1.2 + pw / 2), 0.24, 0))
    arc = [(1.2 * cos(a), 2.3 + 0.6 * sin(a)) for a in [pi * k / 10 for k in range(11)]]
    sec = [(1.2, Hw)] + arc + [(-1.2, Hw)]
    A.add_trim(loft([[(x, y, Dg / 2) for x, y in sec], [(x, y, -Dg / 2) for x, y in sec]]), "#e4dcc8", {"band": "vua_voi_reu", "sheet": "heritage"})
    A.add_trim(box(Wg + 0.1, 0.12, Dg + 0.1), "#ffffff", {"band": "be_da_cham", "sheet": "heritage"}, M(0, 0.06, 0))
    A.add(box(1.4, 0.45, 0.04), "wood_lacquer_red", M(0, 3.25, Dg / 2 + 0.02))   # plaque (blank)
    A.add(box(1.48, 0.53, 0.02), "lacquer_gold", M(0, 3.25, Dg / 2 + 0.005))
    # two-tier roof: gable roofs with heritage clay tiles, lime ridge, curled corner tips
    for y0, w, l, hh in ((Hw, Dg + 1.0, Wg + 0.8, 0.7), (Hw + 0.95, Dg + 0.6, Wg - 0.4, 0.6)):
        if y0 > Hw:
            A.add_trim(box(Wg - 0.8, 0.95, Dg - 0.2), "#e4dcc8", {"band": "vua_voi_reu", "sheet": "heritage"}, M(0, Hw + 0.475, 0))
        A.add_trim(gable(w, l, hh, 0.0, y0), "#ffffff", {"band": "ngoi_mui_hai", "sheet": "heritage"}, M(0, 0, 0, 0, pi / 2, 0))
        A.add_trim(box(l + 0.2, 0.12, 0.14), "#d8d0c0", {"band": "vua_voi_reu", "sheet": "heritage"}, M(0, y0 + hh, 0))  # ridge
        for sx in (1, -1):
            for sz in (1, -1):
                A.add(sweep([(sx * l / 2, y0 + 0.05, sz * w / 2), (sx * (l / 2 + 0.2), y0 + 0.2, sz * (w / 2 + 0.1)), (sx * (l / 2 + 0.25), y0 + 0.45, sz * (w / 2 + 0.12))],
                            [0.07, 0.05, 0.02], 5), "stone_weathered")
    # side wings with pillars and lotus finials
    for sx in (1, -1):
        A.add_trim(box(0.8, 2.2, 0.35), "#e4dcc8", {"band": "vua_voi_reu", "sheet": "heritage"}, M(sx * (Wg / 2 + 0.4), 1.1, 0))
        A.add_trim(box(0.45, 3.2, 0.45), "#e4dcc8", {"band": "vua_voi_reu", "sheet": "heritage"}, M(sx * (Wg / 2 + 1.0), 1.6, 0), bev=0.02)
        A.add(lathe([(0.2, 0), (0.25, 0.08), (0.12, 0.3), (0.05, 0.42), (0, 0.48)], 8), "stone_weathered", M(sx * (Wg / 2 + 1.0), 3.2, 0))
    for x in (-Wg / 2 - 1.0, Wg / 2 + 1.0, -1.5, 1.5):  # moss at the foot
        A.add(box(0.5, 0.25, Dg * 0.3 + 0.1), "stone_moss", M(x * 0.98, 0.12, 0.2))


@asset("ben_nuoc", CPW, note="bến nước: a village landing: six stone steps (0.18 m rise, 0.35 m tread) down 1.1 m from the bank "
       "to a 1.6 x 1.2 m plank platform on bamboo piles at the water line, a mooring post; origin at the top step on "
       "the bank, steps going down toward +z (the water)", wear=0.6)
def ben_nuoc(A):
    W_ = 1.6
    for k in range(6):
        A.add(box(W_, 0.18, 0.4), "stone", M(0, -0.09 - 0.18 * k, 0.2 + 0.35 * k), bev=0.015)
    for sx in (1, -1):  # side cheeks
        A.add(loft([[(sx * (W_ / 2 + 0.1 * (1 + s)), y, z) for y, z in ((0.05, 0.0), (-1.1, 2.1), (-1.1, 0.0))] for s in (0, 1)]), "concrete")
    zp = 2.1 + 0.6
    A.add(box(W_, 0.06, 1.2), "wood_weathered", M(0, -1.1, zp))
    for k in range(8):
        A.add(box(W_, 0.012, 0.14), "wood" if k % 2 else "wood_weathered", M(0, -1.064, zp - 0.53 + k * 0.152))
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(cyl(0.05, 0.05, 1.4, 6), "bamboo_old", M(sx * 0.72, -1.7, zp + sz * 0.52))
    A.add(cyl(0.07, 0.08, 1.2, 8), "wood_dark", M(0.72, -0.6, zp + 0.62))
    A.add(sweep([(0.72, -0.2, zp + 0.66), (0.4, -0.9, zp + 1.2), (0.2, -1.15, zp + 1.6)], 0.012, 4), "#6a5a3a")  # mooring rope


# ======================================================== cây đa =======================================================
@asset("cay_da", CPV, note="cây đa đầu làng: an old banyan ~15 m tall and 16 m across: a fluted, buttressed trunk, thick limbs, "
       "aerial roots hanging and rooting as pillar trunks, a wide dark crown, and a small stone shrine (miếu) on a "
       "laterite plinth at its foot", wear=0.3)
def cay_da(A):
    rnd = _rnd.Random(41)
    bark, bark2 = "#7d6a55", "#6a5845"
    # fluted trunk: a lathe would be round; a loft of wavy sections reads as merged stems
    secs = []
    for y, r, f in ((0.0, 2.0, 0.35), (0.6, 1.5, 0.28), (2.0, 1.15, 0.2), (4.0, 1.0, 0.16), (5.6, 1.1, 0.14)):
        secs.append([((r + f * sin(7 * a + y)) * sin(a), y, (r + f * sin(7 * a + y)) * cos(a)) for a in [2 * pi * k / 28 for k in range(28)]])
    A.add(loft(secs), bark)
    for k in range(7):  # buttress roots
        a = 2 * pi * k / 7 + 0.3
        A.add(sweep([(1.2 * sin(a), 1.4, 1.2 * cos(a)), (2.2 * sin(a), 0.4, 2.2 * cos(a)), (3.0 * sin(a), -0.05, 3.0 * cos(a))], [0.4, 0.22, 0.08], 6, 0.6), bark2)
    limbs = []
    for k in range(6):  # main limbs
        a = 2 * pi * k / 6 + rnd.uniform(-0.3, 0.3)
        L = rnd.uniform(5.0, 7.0)
        p1 = (sin(a) * L * 0.45, 7.2 + rnd.uniform(-0.5, 0.5), cos(a) * L * 0.45)
        p2 = (sin(a) * L, 8.6 + rnd.uniform(-0.6, 0.8), cos(a) * L)
        A.add(sweep([(0, 5.2, 0), p1, p2], [0.6, 0.35, 0.15], 7), bark)
        limbs.append((a, L, p1, p2))
    for a, L, p1, p2 in limbs:  # aerial roots from the limbs; some thick pillar roots reach the ground
        for j in range(5):
            t = rnd.uniform(0.3, 1.0)
            x, y, z = p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t, p1[2] + (p2[2] - p1[2]) * t
            pillar = j == 0
            yb = 0.0 if pillar else rnd.uniform(1.5, 4.5)
            A.add(sweep([(x, y, z), (x + rnd.uniform(-0.1, 0.1), (y + yb) / 2, z + rnd.uniform(-0.1, 0.1)), (x, yb, z)],
                        [0.12, 0.13, 0.18] if pillar else [0.04, 0.03, 0.015], 5 if pillar else 3), bark2)
    for _ in range(26):  # crown
        while True:
            u, w = rnd.uniform(-1, 1), rnd.uniform(-1, 1)
            if u * u + w * w <= 1:
                break
        A.add(blob(rnd.uniform(1.8, 2.6), 7, 4), rnd.choice(["#2f5f2c", "#3a6b32", "#2a5528", "#456f36"]),
              M(u * 6.5, 10.2 + rnd.uniform(-0.8, 1.6) - 1.2 * (u * u + w * w), w * 6.5, 0, rnd.uniform(0, 6), 0, 1, 0.6, 1))
    # miếu: a small stone shrine on a plinth in front of the trunk (+z)
    sz = 3.4
    A.add(box(1.6, 0.5, 1.4), "#8a4e2c", M(0, 0.25, sz), bev=0.02)
    A.add(box(0.9, 0.8, 0.8), "concrete", M(0, 0.9, sz))
    A.add(box(0.4, 0.45, 0.05), "#3a2a20", M(0, 0.85, sz + 0.41))
    A.add(gable(1.3, 1.2, 0.45, 0.0, 1.3), "terracotta", M(0, 0, sz))
    A.add(lathe([(0, 0), (0.08, 0), (0.1, 0.08), (0, 0.08)], 8), "gold_leaf", M(0, 0.5, sz + 0.55))
