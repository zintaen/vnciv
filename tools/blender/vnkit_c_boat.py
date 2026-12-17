"""culture3d boats (exec'd by vnkit_c.py in vnkit.py's namespace): phà, ghe, xuồng, tàu cá, thuyền thúng, Hạ Long junk.

Sources for proportions (all checked 2026-11-30):
* thuyền thúng: https://vi.wikipedia.org/wiki/Thuyền_thúng - "đường kính từ 1-2m"; body "đan bằng nan tre, phủ kín bằng
  phân bò, sau đó quét, dầu rái, hắc ín"; rim "gia cố bằng lan tre lớn hoặc gỗ". Made 1.9 m across, ~0.55 m deep.
* ghe at the floating markets: https://vi.wikipedia.org/wiki/Chợ_nổi_Cái_Răng - goods move on "ghe bầu", "mỗi chiếc ghe
  là một căn nhà trên sông nước"; sellers hang their goods on a "cây bẹo ... một cây sào dài (có thể bằng tre)".
* Hạ Long junks: operator listings (https://asiakingtravel.com/cruise/oriental-sails-junk-208.html 39.80 m x 7.55 m;
  https://sites.google.com/site/vietindochina/ginger-junk-cruise-halong-bay 38 m, three decks). Ours is a smaller
  30 m day/overnight junk at the same length/beam ratio (~5.3): 30 x 5.7 m, three decks, battened brown sails.
* tàu cá / squid boats: squid-attracting lamps hang outside the cabin along the sides
  (https://vjs.ac.vn/index.php/jmst/article/download/4029/pdf/14206); 15 m x 4.4 m kept from the previous model.
* phà: 30 m x 9 m kept from the previous model (world.js / vehicles_v.js placement).
Hull shapes: lofted sections (elliptic bilge, sheer, rocker) with lapped strakes (each plank's lower edge stands 1-2 cm
proud of the one below), so the planking reads in light without textures; alternate strakes vary in tone.
"""
from vnkit_lib import hexc as _hexc, MAT as _MAT, RM0 as _RM0, xf


def _ctup(col, rough=None, metal=None):
    if col in _MAT:
        h, r, m = _MAT[col]
        return _hexc(h) + (r if rough is None else rough, m if metal is None else metal)
    r = _RM0[0] if rough is None else rough
    m = _RM0[1] if metal is None else metal
    return _hexc(col) + (r, m)


def recolor(A, start, faces, col, tint=None, rough=None, metal=None):
    """Recolour faces start+i for i in faces (after an A.add): per-face patterns (weave, strakes) without new parts."""
    c = _ctup(col, rough=rough, metal=metal)
    if col in _MAT or rough is not None or metal is not None:
        A.pbr = True
    for i in faces:
        A.fc[start + i] = c
        if tint is not None:
            A.ft[start + i] = tint


def hull2(A, L, B, D, col, tint=0, n=22, strakes=5, stern=0.45, bow_rise=0.5, stern_rise=0.2, rocker=0.12, lap=0.018,
          shell=None, alt=None, deck="wood", rim="wood_dark", m=None, z0=0.0, trim=None, sheet=None):
    """A lofted planked hull along z (bow +z), keel at y = 0 amidships, sheer at D (+ rise at the ends). shell =
    (thickness, floor height) for an open boat (inner skin, floor), else decked (deck colour). alt = colour for every
    other strake. Returns (half_breadth(f), sheer(f)) for placing things on it (f = 0 stern .. 1 bow)."""
    def half(f):
        w = stern + (1 - stern) * sin(pi / 2 * f / 0.55) ** 0.7 if f < 0.55 else cos(pi / 2 * (f - 0.55) / 0.45) ** 0.85
        return max(B / 2 * w, 0.025)

    def sheer(f):
        return D + bow_rise * max(0.0, (f - 0.55) / 0.45) ** 2 + stern_rise * max(0.0, (0.25 - f) / 0.25) ** 2

    def keel(f):
        return rocker * max(0.0, (f - 0.7) / 0.3) ** 2 + rocker * 0.6 * max(0.0, (0.2 - f) / 0.2) ** 2

    secs, labels = [], None
    for k in range(n):
        f = k / (n - 1)
        b, s, kk = half(f), sheer(f), keel(f)
        h = s - kk
        stb, lab = [(0.0, kk)], []
        for i in range(1, strakes + 1):
            th = i / strakes * pi / 2
            x, y = b * sin(th), kk + h * (1 - cos(th))
            stb.append((x, y)); lab.append(i - 1)
            if i < strakes:
                nx, ny = h * sin(th), -b * cos(th)
                ln = max(1e-6, (nx * nx + ny * ny) ** 0.5)
                stb.append((x + lap * nx / ln, y + lap * ny / ln)); lab.append(i)
        inner, ilab = [], []
        if shell:
            t, fl = shell
            for j in range(4, -1, -1):
                th = j / 4 * pi / 2
                inner.append((max(0.01, b - t) * sin(th), kk + fl + (s - kk - fl) * (1 - cos(th))))
            ilab = ["rim"] + ["in"] * 4
        # ring: port outer sheer -> keel -> starboard outer sheer -> starboard inner -> centre -> port inner
        port = [(-x, y) for x, y in reversed(stb[1:])]
        plab = list(reversed(lab))
        ring = port + stb
        rl = plab + lab
        if shell:
            pin = [(-x, y) for x, y in reversed(inner[:-1])]
            ring = ring + inner + pin
            rl = rl + ilab + ["in"] * 4 + ["rim"]
        else:
            rl = rl + ["deck"]
        secs.append([(x, y, z0 - L / 2 + L * f) for x, y in ring])
        labels = rl
    part = loft(secs)
    if m is not None:
        part = xf(part, m)
    o = len(A.F)
    A.add(part, col, tint=tint, trim=trim, sheet=sheet)
    npt = len(secs[0])
    for k in range(n - 1):
        for i, lb in enumerate(labels):
            fi = k * npt + i
            if lb == "deck" or lb == "in":
                recolor(A, o, [fi], deck, 0)
            elif lb == "rim":
                recolor(A, o, [fi], rim, 0)
            elif lb == 0:  # wet lower waterline strakes (glistening damp hull sheen)
                base_c = "#%02x%02x%02x" % tuple(round(x * 255) for x in A.fc[o + fi][:3])
                recolor(A, o, [fi], base_c, rough=0.22)
            elif alt and lb % 2:
                recolor(A, o, [fi], alt)
    for sx in (1, -1):  # gunwale / rubbing strake
        pts = [(sx * (half(k / 11) + 0.03), sheer(k / 11) - 0.05, z0 - L / 2 + L * k / 11) for k in range(12)]
        p = sweep(pts, 0.045, 5, 0.7)
        A.add(xf(p, m) if m is not None else p, rim)
    return half, sheer


def _eye(A, x, y, z, yaw, s=1.0):
    """mắt ghe: a glossy painted almond eye with a black pupil and a red rim, on a hull side (outward normal at yaw)."""
    for r, c, d in ((0.2, "#a8231c", 0.0), (0.16, "#f2efe6", 0.012), (0.075, "#141210", 0.024)):
        A.add(cyl(r * s, r * s, 0.02, 14), c, M(x, y, z, 0, yaw, pi / 2) @ M(0, -d * (1 if x > 0 else -1), 0, 0, 0, 0, 1, 1, 1.6), rough=0.18)


def _side_yaw(half, f, L, sx):
    e = 0.02
    dx = (half(min(1, f + e)) - half(max(0, f - e))) / (2 * e * L)
    return sx * atan2(dx, 1.0)


def _person(A, m, top, bottom, hat="nonla", s=1.0):
    mh_figure(A, top=top, bottom=bottom, t_top=0, t_bot=0, hat=hat, height=1.72 * s, m=m, target_tris=340)  # noqa: F821


def _produce(A, x, y, z, kind, s=1.0):
    if kind == "pumpkin":
        A.add(sphere(0.17 * s, 10, 6), "#c8762a", M(x, y, z, 0, 0, 0, 1, 0.75, 1), rough=0.38)
    elif kind == "melon":
        A.add(sphere(0.16 * s, 10, 6), "#2f5a2a", M(x, y, z, 0, 0, 0, 1, 0.9, 1.3), rough=0.32)
    elif kind == "coconut":
        A.add(sphere(0.11 * s, 8, 5), "#5d7a2e", M(x, y, z), rough=0.40)
    elif kind == "pineapple":
        A.add(sphere(0.08 * s, 8, 5), "#c99a32", M(x, y, z, 0, 0, 0, 1, 1.5, 1), rough=0.58)
        A.add(cone(0.07 * s, 0.14 * s, 6), "#4e7a34", M(x, y + 0.17 * s, z), rough=0.48)
    else:  # cabbage
        A.add(sphere(0.13 * s, 8, 5), "#9fc46a", M(x, y, z, 0, 0, 0, 1, 0.85, 1), rough=0.44)


# ============================================================================================= thuyền thúng
@replace("boat_thung", "boats", wear=0.35, note="thuyền thúng: a round basket boat 1.9 m across, woven bamboo coated in tar "  # noqa: F821
         "outside, the weave showing inside, a thick bamboo hoop rim, a seat plank and a paddle")
def boat_thung(A):
    seg = 48
    outer = [(0, 0.0), (0.4, 0.0), (0.68, 0.03), (0.84, 0.1), (0.93, 0.2), (0.96, 0.33), (0.95, 0.46)]
    rim = [(0.99, 0.48), (1.0, 0.56), (0.95, 0.59), (0.9, 0.55)]
    inner = [(0.91, 0.46), (0.92, 0.36), (0.9, 0.27), (0.85, 0.19), (0.77, 0.13), (0.66, 0.09), (0.52, 0.07),
             (0.38, 0.06), (0.24, 0.05), (0.1, 0.05), (0, 0.05)]
    prof = outer + rim + inner
    o = len(A.F)
    A.add(lathe(prof, seg), "tar")
    no, nr = len(outer) - 1, len(rim)
    for p in range(len(prof) - 1):
        faces = [p * seg + i for i in range(seg)]
        if p < no:  # tar outside: lower bands wet damp sheen (0.24)
            recolor(A, o, [f for f in faces if (f // 2 + p) % 2], "#3a3027", rough=0.22 if p <= 2 else 0.40)
        elif p < no + nr:  # the bamboo hoop, lashed every few cm
            recolor(A, o, faces, "bamboo_old")
            recolor(A, o, [f for f in faces if f % 3 == 0], "#5b4a33")
        else:  # woven bamboo inside (nan tre), a checker of strips
            recolor(A, o, faces, "bamboo")
            recolor(A, o, [f for f in faces if (f % seg // 2 + p) % 2], "bamboo_old")
    A.add(box(1.5, 0.035, 0.24), "#ffffff", M(0, 0.42, -0.15), bev=0.01, trim="go_nha_san", sheet="highland")  # seat plank across the rim
    A.add(cyl(0.46, 0.46, 0.016, 16), "#ffffff", M(0, 0.056, 0), trim="phen_tre", sheet="highland")  # woven floor mat
    A.add(sweep([(0.3, 0.6, 0.2), (0.75, 0.42, 0.55), (1.15, 0.1, 0.85)], [0.022, 0.022, 0.022], 6), "bamboo_old")  # paddle
    A.add(box(0.16, 0.02, 0.42), "#ffffff", M(1.22, 0.02, 0.92, 0.6, 0.6, 0), trim="go_nha_san", sheet="highland")
    A.add(lathe([(0.2, 0), (0.24, 0.05), (0.2, 0.1), (0.0, 0.1)], 10), "rattan", M(-0.4, 0.05, 0.35))  # a coil of net


# ============================================================================================= xuồng / đò
@replace("boat_sampan", "boats", wear=0.4, note="xuồng / đò: a 5 m planked river boat with a woven bamboo canopy (mui) and a "  # noqa: F821
         "rower standing at the stern with a long oar; paint A = hull")
def boat_sampan(A):
    L = 5.0
    half, sheer = hull2(A, L, 1.2, 0.45, "paint", tint=1, n=20, strakes=3, stern=0.25, bow_rise=0.3, stern_rise=0.18,
                        rocker=0.1, lap=0.015, shell=(0.035, 0.12), alt="paint_matte", deck="wood_weathered", m=M(0, -0.18, 0))
    for z in (-1.6, -0.9, 1.0, 1.7):  # thwarts
        f = (z + L / 2) / L
        A.add(box(2 * half(f) - 0.05, 0.03, 0.18), "#ffffff", M(0, sheer(f) - 0.25, z), trim="go_nha_san", sheet="highland")
    A.add(box(0.46, 0.02, 2.8), "#ffffff", M(0, -0.04, 0.1), trim="go_lim", sheet="heritage")  # floor duckboards
    # mui: an arched woven canopy (bamboo slats on a frame), open at both ends
    arc = [i * pi / 10 for i in range(11)]
    secs = []
    for z in (-0.55, 0.95):
        out = [(0.56 * cos(a), 0.3 + 0.62 * sin(a), z) for a in arc]
        inn = [(0.53 * cos(a), 0.3 + 0.59 * sin(a), z) for a in reversed(arc)]
        secs.append(out + inn)
    A.add(loft(secs), "#ffffff", trim="phen_tre", sheet="highland")
    for z in (-0.55, 0.2, 0.95):  # frame hoops
        A.add(sweep([(0.57 * cos(a), 0.3 + 0.63 * sin(a), z) for a in arc], 0.02, 4), "wood_dark")
    _person(A, M(0, sheer(0.1) - 0.3, -2.0, 0, 0.35, 0), "#3d5a7a", "#2a2a2c")
    A.add(sweep([(0.15, 1.05, -1.75), (0.45, 0.55, -2.4), (0.7, -0.15, -3.0)], [0.025, 0.025, 0.025], 5), "bamboo_old")  # oar
    A.add(box(0.03, 0.12, 0.45), "#ffffff", M(0.72, -0.12, -3.05, 0.9, 0.35, 0), trim="go_nha_san", sheet="highland")
    A.add(box(0.05, 0.25, 0.05), "wood_dark", M(0.5, sheer(0.12) - 0.06, -1.9))  # oarlock post


# ============================================================================================= ghe (floating market)
@replace("boat_ghe", "boats", wear=0.45, note="ghe of the floating markets: a 9 m planked wooden boat, painted eyes at the "  # noqa: F821
         "bow, an arched cabin roof, a long-tail engine, a load of melons and pumpkins and the cây bẹo pole with the goods "
         "on sale hung at its top; paint A = hull")
def boat_ghe(A):
    L, B = 9.0, 2.3
    half, sheer = hull2(A, L, B, 0.95, "paint", tint=1, n=24, strakes=5, stern=0.42, bow_rise=0.55, stern_rise=0.25,
                        rocker=0.22, alt="paint_matte", deck="wood_weathered", rim="#7a2a1e")
    for sx in (1, -1):  # a red sheer band and a green bootline
        A.add(sweep([(sx * (half(k / 15) + 0.012), sheer(k / 15) - 0.16, -L / 2 + L * k / 15) for k in range(16)], 0.06, 4, 0.3), "#a8231c")
        A.add(sweep([(sx * (half(k / 15) * 0.97 + 0.01), 0.3 + 0.03 * (k / 15), -L / 2 + L * k / 15) for k in range(1, 15)], 0.045, 4, 0.3), "#2f6a4a")
    for sx in (1, -1):  # mắt ghe
        f = 0.88
        _eye(A, sx * (half(f) + 0.02), sheer(f) - 0.32, -L / 2 + L * f, _side_yaw(half, f, L, sx))
    # cabin (mui): UV wood-plank walls and an arched roof over the aft half
    z0, z1 = -3.3, 0.4
    A.add(box(1.9, 0.55, z1 - z0), "#ffffff", M(0, sheer(0.4) + 0.2, (z0 + z1) / 2), bev=0.02, trim="go_nha_san", sheet="highland")
    A.add(box(1.65, 0.04, 2.5), "#ffffff", M(0, sheer(0.55) + 0.02, 1.75), trim="go_nha_san", sheet="highland")
    for z in (z0 + 0.9, z0 + 1.8, z0 + 2.7):
        for sx in (1, -1):
            A.add(box(0.03, 0.3, 0.55), "#ffffff", M(sx * 0.955, sheer(0.4) + 0.25, z), trim="khung_kinh_nhom", sheet="modern")  # window openings
    arc = [i * pi / 12 for i in range(13)]
    secs = [[(1.05 * cos(a), sheer(0.4) + 0.45 + 0.55 * sin(a), z) for a in arc] + [(1.0 * cos(a), sheer(0.4) + 0.43 + 0.5 * sin(a), z) for a in reversed(arc)] for z in (z0 - 0.15, z1 + 0.2)]
    A.add(loft(secs), "#ffffff", trim="go_lim", sheet="heritage")
    A.add(box(1.7, 1.0, 0.05), "#ffffff", M(0, sheer(0.4) + 0.75, z1 + 0.18), trim="go_lim", sheet="heritage")
    A.add(box(0.6, 0.85, 0.06), "#2a2622", M(0, sheer(0.4) + 0.62, z1 + 0.2))  # doorway
    # long-tail engine (máy đuôi tôm) on its pivot at the stern
    A.add(box(0.35, 0.3, 0.5), "steel_dark", M(0, sheer(0.0) + 0.25, -L / 2 + 0.3), bev=0.03)
    A.add(cyl(0.12, 0.12, 0.08, 10), "#c03a2a", M(0.2, sheer(0.0) + 0.3, -L / 2 + 0.35, 0, 0, pi / 2))
    A.add(cyl(0.03, 0.03, 2.6, 6), "steel", M(0, sheer(0.0) - 0.25, -L / 2 - 1.0, pi / 2 - 0.3, 0, 0))
    A.add(cone(0.12, 0.08, 3), "alu", M(0, -0.1, -L / 2 - 2.25, 0, 0, pi / 2))
    # deck load forward of the cabin
    rnd = random.Random(7)  # noqa: F821
    for i in range(16):
        kind = ["melon", "pumpkin", "melon", "coconut"][i % 4]
        _produce(A, rnd.uniform(-0.65, 0.65), sheer(0.55) + 0.12 + 0.14 * (i // 8), rnd.uniform(0.8, 2.3), kind)
    # cây bẹo: a long bamboo pole at the bow with what is for sale hung at the top
    f = 0.82
    zb = -L / 2 + L * f
    A.add(cyl(0.035, 0.045, 5.2, 7), "bamboo", M(0.25, sheer(f) + 2.4, zb))
    for k in range(5):
        A.add(sweep([(0.25, sheer(f) + 4.8, zb), (0.25 + 0.18 * cos(k * 1.3), sheer(f) + 4.5, zb + 0.18 * sin(k * 1.3))], 0.006, 3), "#3a3028")
        _produce(A, 0.25 + 0.2 * cos(k * 1.3), sheer(f) + 4.35 - 0.06 * k, zb + 0.2 * sin(k * 1.3), ["pumpkin", "pineapple", "cabbage", "melon", "pineapple"][k], 0.9)
    A.add(cyl(0.025, 0.025, 1.3, 5), "wood_dark", M(0, sheer(0.0) + 0.5, -L / 2 + 0.5, -0.5, 0, 0))  # tiller


# ============================================================================================= tàu cá (squid / trawl)
@replace("boat_trawler", "boats", wear=0.5, note="tàu cá: a 15 m wooden offshore fishing boat with a high flared bow, a "  # noqa: F821
         "painted hull with red and white bands, a wheelhouse aft, a foremast with the national flag, net drum and two "
         "rows of squid-attracting lamps hung along the sides; paint A = hull")
def boat_trawler(A):
    L, B = 15.0, 4.4
    half, sheer = hull2(A, L, B, 2.0, "paint", tint=1, n=26, strakes=6, stern=0.7, bow_rise=1.0, stern_rise=0.25,
                        rocker=0.3, lap=0.02, alt="paint_matte", deck="wood_weathered", rim="#f2efe6", m=M(0, -0.4, 0))
    for sx in (1, -1):
        A.add(sweep([(sx * (half(k / 17) + 0.02), sheer(k / 17) - 0.65, -L / 2 + L * k / 17) for k in range(18)], 0.12, 4, 0.3), "#b8231c")
        A.add(sweep([(sx * (half(k / 17) + 0.025), sheer(k / 17) - 0.88, -L / 2 + L * k / 17) for k in range(18)], 0.06, 4, 0.3), "#f2efe6")
        # bulwark rail on stanchions
        for k in range(1, 12):
            f = k / 12
            A.add(box(0.06, 0.55, 0.06), "#f2efe6", M(sx * (half(f) - 0.05), sheer(f) - 0.4 + 0.27, -L / 2 + L * f))
        A.add(sweep([(sx * (half(k / 12) - 0.05), sheer(k / 12) - 0.12, -L / 2 + L * k / 12) for k in range(1, 12)], 0.035, 4), "#f2efe6")
    for sx in (1, -1):  # eyes at the bow (central coast boats carry them too)
        f = 0.9
        _eye(A, sx * (half(f) + 0.02), sheer(f) - 0.95, -L / 2 + L * f, _side_yaw(half, f, L, sx), 1.3)
    dy = sheer(0.35) - 0.4
    # wheelhouse aft: plank walls, aluminium-framed windows all round, a flat roof with an inox rail
    zc = -3.8
    A.add(box(2.7, 2.0, 3.0), "#e8e2d2", M(0, dy + 1.0, zc), bev=0.05, trim="go_nha_san", sheet="highland")
    A.add(box(2.72, 0.55, 2.4), "#ffffff", M(0, dy + 1.45, zc), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(2.3, 0.55, 3.02), "#ffffff", M(0, dy + 1.45, zc), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(3.1, 0.12, 3.5), "#2f6db5", M(0, dy + 2.06, zc))
    for x, z in ((1.4, zc - 1.6), (-1.4, zc - 1.6), (1.4, zc + 1.6), (-1.4, zc + 1.6)):
        A.add(cyl(0.02, 0.02, 0.5, 4), "alu", M(x, dy + 2.35, z))
    A.add(cyl(0.12, 0.12, 1.4, 8), "steel_dark", M(0.8, dy + 2.8, zc - 0.9))  # exhaust stack
    A.add(box(0.7, 0.3, 0.9), "#d8d2c2", M(0, dy + 2.3, zc + 0.6))  # radio box
    # net drum and a hatch forward of the house
    A.add(cyl(0.45, 0.45, 2.0, 14), "#2f4a6a", M(0, dy + 0.55, -6.0, 0, 0, pi / 2))
    for sx in (1, -1):
        A.add(cyl(0.6, 0.6, 0.06, 14), "steel_dark", M(sx * 1.02, dy + 0.55, -6.0, 0, 0, pi / 2))
    A.add(box(1.4, 0.3, 1.6), "#ffffff", M(0, dy + 0.15, 0.6), trim="go_lim", sheet="heritage")
    # foremast with a boom, a light frame, and the flag (đỏ sao vàng) at the top
    zm = 2.8
    A.add(cyl(0.09, 0.12, 7.0, 8), "wood_dark", M(0, dy + 3.5, zm))
    A.add(box(3.2, 0.08, 0.08), "wood_dark", M(0, dy + 5.6, zm))
    A.add(cyl(0.015, 0.015, 2.0, 4), "wood_dark", M(0, dy + 7.6, zm))
    A.add(box(0.03, 0.62, 0.95), "#d3262a", M(0, dy + 7.85, zm - 0.5))
    star = [(0.0, 0.2)]
    for k in range(1, 10):
        r = 0.2 if k % 2 == 0 else 0.08
        a = pi / 2 + k * pi / 5
        star.append((r * cos(a), r * sin(a)))
    for sx in (1, -1):
        A.add(loft([[(sx * 0.017, dy + 7.85 + py, zm - 0.5 + px) for px, py in star], [(sx * 0.03, dy + 7.85 + py, zm - 0.5 + px) for px, py in star]]), "#f4c20d")
    # squid lamps: a wire on outriggers along each side, bulbs hanging under it
    for sx in (1, -1):
        for z in (-5.6, -1.2, 3.2):
            A.add(sweep([(sx * 1.6, dy + 2.3, z), (sx * 2.2, dy + 3.4, z)], 0.04, 4), "steel")
        A.add(sweep([(sx * 2.2, dy + 3.4, z) for z in (-5.6, -1.2, 3.2)], 0.02, 4), "steel_dark")
        for k in range(20):
            z = -5.5 + k * 0.45
            A.add(cyl(0.006, 0.006, 0.3, 3), "#222222", M(sx * 2.2, dy + 3.22, z))
            A.add(lathe([(0.0, -0.14), (0.07, -0.1), (0.07, 0.0), (0.03, 0.04)], 6), "glass_lamp", M(sx * 2.2, dy + 3.06, z))


# ============================================================================================= phà
@replace("boat_pha", "vehicles2", wear=0.45, note="phà: a 30 m steel river car ferry, ramps hinged at both ends, side "  # noqa: F821
         "railings, a raised wheelhouse and passenger shelter on one side, cars, a minibus and motorbikes on deck; paint A = hull")
def boat_pha(A):
    L, W_ = 30.0, 9.0
    # pontoon hull: a flat steel box with raked ends and a rubbing band
    secs = [rsec(W_ * 0.96, 0.25, 1.4, -L * 0.41, 0.2), rsec(W_, 0.0, 1.4, -L * 0.37, 0.25), rsec(W_, 0.0, 1.4, L * 0.37, 0.25), rsec(W_ * 0.96, 0.25, 1.4, L * 0.41, 0.2)]  # noqa: F821
    A.add(loft(secs), "paint", tint=1)
    A.add(box(W_ + 0.12, 0.22, L * 0.74), "#2a2a2c", M(0, 1.2, 0))
    A.add(box(W_ + 0.02, 0.35, L * 0.8), "rust", M(0, 0.2, 0))
    A.add(box(W_ * 0.94, 0.06, L * 0.8), "#6f6f68", M(0, 1.42, 0))  # steel deck
    for i in range(-5, 6):
        A.add(box(W_ * 0.9, 0.012, 0.06), "#b8b0a0", M(0, 1.455, i * 2.2))  # lane / weld lines
    for s in (1, -1):  # ramps (raised), their hinges and lifting chains
        rm = M(0, 1.85, s * (L * 0.41 + 1.3), -s * 0.32, 0, 0)
        A.add(box(W_ * 0.82, 0.18, 3.2), "steel_dark", rm)
        for k in range(6):
            A.add(box(W_ * 0.8, 0.04, 0.05), "steel", rm @ M(0, 0.1, -1.45 + 2.9 * k / 5))
        for sx in (1, -1):
            A.add(box(0.25, 3.2, 0.25), "paint", M(sx * W_ * 0.44, 2.9, s * L * 0.4), tint=1)  # gantry posts
            A.add(cyl(0.02, 0.02, 2.4, 4), "steel_dark", M(sx * W_ * 0.4, 3.1, s * (L * 0.4 + 1.2), -s * 0.75, 0, 0))
        A.add(box(W_ * 0.92, 0.3, 0.3), "paint", M(0, 4.5, s * L * 0.4), tint=1)
    for sx in (1, -1):  # railings
        for k in range(10):
            A.add(box(0.05, 1.0, 0.05), "alu", M(sx * W_ * 0.48, 1.95, -L * 0.37 + k * L * 0.74 / 9))
        for y in (2.05, 2.45):
            A.add(box(0.05, 0.05, L * 0.74), "#ffffff", M(sx * W_ * 0.48, y, 0), trim="inox", sheet="modern")
    # wheelhouse on a raised side deck (port, -x), passenger shelter under it
    xw = -W_ * 0.5 - 0.6
    A.add(box(2.4, 1.4, 9.0), "paint", M(xw, 1.0, 0), tint=1)
    A.add(box(2.2, 2.2, 7.0), "#e8e2d2", M(xw, 2.8, 0), bev=0.05, trim="son_ngoai_that", sheet="modern")
    for k in range(6):
        A.add(box(2.22, 0.9, 0.8), "#ffffff", M(xw, 3.0, -2.6 + k * 1.05), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(2.6, 0.12, 7.6), "#2f6db5", M(xw, 3.96, 0))
    A.add(box(2.0, 1.4, 3.0), "#f2efe6", M(xw, 4.7, 0), bev=0.05)
    A.add(box(2.02, 0.6, 2.6), "#ffffff", M(xw, 4.95, 0), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(2.3, 0.1, 3.4), "#2f6db5", M(xw, 5.45, 0))
    A.add(cyl(0.03, 0.03, 1.4, 5), "alu", M(xw, 6.2, 0.8))
    # cars, a minibus and motorbikes on deck (fixed colours: not the instance paint)
    cols = ["#e8e4da", "#3a3f48", "#b8322a", "#4a6fa8", "#9aa3ad", "#f4f1e8", "#2f2f33"]
    k = 0
    for i, z in enumerate((-6.5,)):  # (two cars, a minibus and ten motorbikes: the LOD0 vehicle cap is 6000 tris)
        for j, x in enumerate((-2.1, 2.1)):
            sub = Asset("_", "_")  # noqa: F821
            car(sub, 4.4, 1.8, 0.28, 0.72, (0.22, 0.32, 0.66, 0.8), 0.5)  # noqa: F821
            o = len(A.F)
            _graft(A, sub, M(x, 1.45, z))  # noqa: F821
            A.fuv.extend([None] * (len(A.F) - len(A.fuv))); A.fmat.extend([None] * (len(A.F) - len(A.fmat)))
            recolor(A, o, [q for q in range(len(sub.F)) if sub.ft[q]], cols[k % len(cols)], 0)
            k += 1
    sub = Asset("_", "_")  # noqa: F821
    car(sub, 5.4, 2.0, 0.35, 1.5, (0.05, 0.1, 0.9, 0.95), 0.75)  # noqa: F821 a minibus
    o = len(A.F)
    _graft(A, sub, M(2.0, 1.45, 3.0))  # noqa: F821
    A.fuv.extend([None] * (len(A.F) - len(A.fuv))); A.fmat.extend([None] * (len(A.F) - len(A.fmat)))
    recolor(A, o, [q for q in range(len(sub.F)) if sub.ft[q]], "#e8e4da", 0)
    for q in range(10):  # motorbikes parked in two rows
        x, z = -3.0 + (q % 5) * 0.9, 7.2 + (q // 5) * 2.1
        A.add(cyl(0.28, 0.28, 0.08, 6), "tyre", M(x, 1.73, z + 0.6, 0, 0, pi / 2))
        A.add(cyl(0.28, 0.28, 0.08, 6), "tyre", M(x, 1.73, z - 0.6, 0, 0, pi / 2))
        A.add(box(0.28, 0.45, 1.25), cols[q % len(cols)], M(x, 2.05, z), bev=0.06)
        A.add(box(0.26, 0.08, 0.55), "vinyl", M(x, 2.32, z - 0.2), bev=0.03)
        A.add(box(0.55, 0.03, 0.03), "plastic_black", M(x, 2.45, z + 0.55))
    LIGHTS["boat_pha"] = {"head": [[xw, 6.9, 0.8]], "tail": [], "left": [[W_ * 0.5, 2.5, 0]], "right": [[-W_ * 0.5, 2.5, 0]]}  # noqa: F821


# ============================================================================================= Hạ Long junk (new)
@asset("boat_junk", CPACK + "-water", wear=0.3, note="tàu du lịch Hạ Long: a 30 m wooden cruise junk, varnished planked hull with a "  # noqa: F821
       "raised stern, three decks with cabin windows and a sundeck rail, three masts with brown battened sails")
def boat_junk(A):
    L, B = 30.0, 5.7
    half, sheer = hull2(A, L, B, 2.4, "wood_dark", n=28, strakes=7, stern=0.75, bow_rise=1.1, stern_rise=1.2, rocker=0.4,
                        lap=0.025, alt="wood", deck="wood", rim="#3a2416", m=M(0, -0.6, 0))
    for sx in (1, -1):
        A.add(sweep([(sx * (half(k / 19) + 0.03), sheer(k / 19) - 1.25, -L / 2 + L * k / 19) for k in range(20)], 0.09, 4, 0.4), "#e8e0cc")
    d = sheer(0.5) - 0.6
    # decks: two enclosed cabin decks and a sundeck, each a little shorter, cream walls with dark wood frames
    for lvl, (zl, zh, w) in enumerate(((-12.0, 9.0, B - 0.4), (-11.0, 6.0, B - 0.9))):
        y0 = d + lvl * 2.4
        A.add(box(w, 2.2, zh - zl), "#e6dcc4", M(0, y0 + 1.1, (zl + zh) / 2), bev=0.04)
        A.add(box(w + 0.6, 0.14, zh - zl + 0.8), "wood_dark", M(0, y0 + 2.27, (zl + zh) / 2))
        n = int((zh - zl) / 1.6)
        for k in range(n):
            z = zl + 0.8 + k * 1.6
            for sx in (1, -1):
                A.add(box(0.04, 1.1, 1.1), "glass", M(sx * (w / 2 + 0.01), y0 + 1.25, z))
                A.add(box(0.06, 1.25, 0.1), "wood_dark", M(sx * (w / 2 + 0.02), y0 + 1.25, z - 0.6))
        for sx in (1, -1):  # walkway rail
            A.add(sweep([(sx * (w / 2 + 0.28), y0 + 3.2, z) for z in (zl - 0.3, zh + 0.3)], 0.03, 4), "wood_dark")
    ys = d + 4.8
    for sx in (1, -1):  # sundeck rail and its posts
        A.add(sweep([(sx * (B / 2 - 0.6), ys + 0.95, z) for z in (-11.2, 6.2)], 0.035, 4), "wood_dark")
        for k in range(12):
            A.add(box(0.06, 0.9, 0.06), "wood_dark", M(sx * (B / 2 - 0.6), ys + 0.5, -11.2 + k * 17.4 / 11))
    A.add(box(3.0, 0.08, 4.0), "canvas", M(0, ys + 2.4, -6.0))  # sun awning
    for x, z in ((1.4, -8.0), (-1.4, -8.0), (1.4, -4.0), (-1.4, -4.0)):
        A.add(cyl(0.04, 0.04, 2.4, 5), "wood_dark", M(x, ys + 1.2, z))
    A.add(box(B - 1.0, 1.4, 2.6), "wood_dark", M(0, sheer(0.02) - 0.1, -L / 2 + 1.6))  # stern castle
    A.add(box(0.15, 1.3, 0.15), "#a8231c", M(0, sheer(0.0) + 0.9, -L / 2 + 0.6))
    A.add(box(0.03, 0.5, 0.75), "#d3262a", M(0, sheer(0.0) + 1.3, -L / 2 + 0.25))  # flag at the stern
    A.add(cyl(0.08, 0.05, 4.0, 6), "wood_dark", M(0, sheer(1.0) - 0.1, L / 2 + 1.0, pi / 2 - 0.35, 0, 0))  # bowsprit
    # three masts with battened lug sails (brown, ribs darker), set fore-and-aft
    for zm, h, w in ((9.5, 13.0, 7.0), (0.5, 16.0, 8.5), (-10.0, 11.0, 5.5)):
        A.add(cyl(0.12, 0.18, h, 8), "wood_dark", M(0, ys + h / 2, zm))
        y0 = ys + 2.2
        sail = []
        for k in range(8):  # luff at the mast, leech curving aft, foot to head narrowing (a fan)
            t = k / 7
            y = y0 + t * (h - 3.0)
            back = w * (0.95 - 0.35 * t ** 1.6)
            fwd = 0.25 + 0.6 * t
            sail.append((y, zm + fwd, zm - back))
        pts = [(y, zf) for y, zf, _ in sail] + [(y, za) for y, _, za in reversed(sail)]
        A.add(loft([[(x, y, z) for y, z in pts] for x in (0.03, -0.03)]), "#9a4a22")
        for y, zf, za in sail:
            A.add(box(0.1, 0.07, zf - za + 0.2), "#4a2a14", M(0, y, (zf + za) / 2))
