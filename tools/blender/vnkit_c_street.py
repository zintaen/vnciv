# culture3d, street culture / village / Tết / signs (exec'd by vnkit_c.py in vnkit.py's namespace).
# sources (proportions):
#  - low plastic stool ("ghế lùn" Duy Tân): 29.6 x 24 x 21.4 cm, the medium one 32.5 x 29 x 26.3 cm,
#    https://www.bachhoaxanh.com/kinh-nghiem-hay/top-10-mau-ghe-nhua-gia-may-ben-dep-danh-cho-quan-cafe-1360645 (via search)
#  - thuyền thúng / thúng: woven bamboo strips, https://vi.wikipedia.org/wiki/Thuyền_thúng
#  - QCVN 41:2019/BGTVT Art. 16 Table 1: round sign D = 70 cm (red rim 10 cm, bar 5 cm), triangle side L = 70 cm,
#    octagon 60 cm, https://hethongphapluat.com/quy-chuan-ky-thuat-quoc-gia-qcvn-41-2019-bgtvt-ve-bao-hieu-duong-bo/dieu-16
# Everything else is sized from common objects and marked "approx." in ASSETS.md.
import random as _rnd

CP = CPACK  # noqa: F821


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
    A.add(lathe([(0.035, 0), (0.04, 0.012), (r * 0.8, 0.04), (r, 0.07), (r - 0.006, 0.072), (r * 0.75, 0.045), (0.03, 0.018), (0, 0.018)], 14), "ceramic_glaze", m @ M())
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
@asset("chum_vai", CP, note="chum và vại: a big unglazed clay storage jar (chum, ~0.9 m) with a wooden lid and a coconut-shell "
       "ladle, and a smaller brown-glazed vại beside it", wear=0.35)
def chum_vai(A):
    A.add(lathe([(0, 0), (0.22, 0), (0.33, 0.12), (0.4, 0.35), (0.39, 0.55), (0.31, 0.75), (0.24, 0.84), (0.25, 0.88), (0.2, 0.89), (0.19, 0.84), (0, 0.84)], 20), "terracotta", M())
    A.add(lathe([(0, 0), (0.27, 0), (0.27, 0.035), (0.05, 0.05), (0.05, 0.08), (0, 0.08)], 16), "wood_weathered", M(0, 0.885, 0))
    A.add(lathe([(0.0, 0.0), (0.06, 0.01), (0.075, 0.05), (0.07, 0.06), (0.0, 0.02)], 10), "wood_dark", M(0.16, 0.97, 0.05))  # gáo dừa
    A.add(cyl(0.008, 0.008, 0.38, 5), "bamboo", M(0.0, 0.99, 0.05, 0, 0, pi / 2 + 0.05))
    A.add(lathe([(0, 0), (0.16, 0), (0.22, 0.12), (0.23, 0.32), (0.2, 0.45), (0.21, 0.48), (0.17, 0.48), (0.16, 0.45), (0, 0.45)], 18), "ceramic_glaze", M(0.62, 0, 0.12))
    A.add(lathe([(0, 0), (0.2, 0), (0.2, 0.02), (0.04, 0.05), (0, 0.05)], 14), "terracotta", M(0.62, 0.48, 0.12))


# ======================================================== lúa phơi, rơm ================================================
@asset("lua_phoi", CP, note="lúa phơi: freshly threshed rice spread to dry on a 3 x 2 m patch of yard, raked into furrows, a "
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


@asset("rom_ra", CP, note="đống rơm: a village straw stack built around a bamboo pole, ~2.6 m high and 2.2 m across, with a "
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
