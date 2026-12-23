"""divassets part "street": pack street2, street trades and craftspeople at work, see vnkit_d.py. Each model is one small
scene: the stall / gear with its vendor or worker figure (paint A = the stall paint, plastic furniture, tarp or gear;
paint B = the worker's shirt, unless a note says otherwise). Faces +z, origin on the ground at the centre.
Sizes (approx., from common items and makers' listings):
 - low plastic stool 0.27 m, low table 0.47 m: vnkit_c_street.py's sources; "bàn cóc" coffee table ~0.42 m.
 - bếp than tổ ong (honeycomb briquette stove) ~0.3 m across, 0.3 m high; briquette 12-15 cm (household listings).
 - xe nước mía: cart ~1.3 x 0.6 m, top 0.85 m, hand-press flywheel ~0.6 m across (street-cart makers' listings).
 - phin coffee filter ~9 cm across, 6 cm high; xe bánh mì: stall_cart (vnkit_c_street.py).
 - 110 cc underbone motorbike ~1.9 x 0.7 x 1.08 m (spec sheets of the common models), parked ~0.75 m apart.
 - trolley karaoke speaker (15" woofer) ~0.48 x 0.8 x 0.4 m (shop listings).
 - robusta coffee pruned to 1.5-1.8 m in Tây Nguyên (extension leaflets); tea bushes pruned to 0.6-0.9 m.
 - chài (cast net) 3-4 m across when open; lờ / đó bamboo fish traps 0.8-1.2 m long (museum / craft-village notes).
 - salt-pan cào (wooden rake) ~0.6 m head on a ~2 m handle; bee hive box ~0.5 x 0.3 x 0.4 m (Langstroth-like).
Figures are the kit's chibi people (~1.55 m, vnkit.py person()), built here lighter and posable (stand, sit on a low
stool, chair, squat)."""
from math import sqrt
ST_PACK = "street2"
ST_RS = random.Random(23)  # noqa: F821
ST_PANTS, ST_SHOE, ST_WOODS = "#2f3a4f", DARK, "wood"  # noqa: F821

# craft stations of vnkit_n.py (workbench, basket_pile, incense_fan, kiln, loom, anvil, coffee_shrub, ...) without
# registering them: its model section exec'd with a no-op @asset into a private namespace, grafted below by name
st_nsrc = open(os.path.join(HERE, "vnkit_n.py")).read()  # noqa: F821
ST_NK = dict(globals())
ST_NK.update(asset=lambda *a, **k: (lambda f: f), PACK="_")
exec(compile(st_nsrc[st_nsrc.index("TILE, TILE2"): st_nsrc.rindex("def build():")], "vnkit_n.py:models", "exec"), ST_NK)  # noqa: S102


def st_station(A, name, m):
    sub = Asset("_", "_")  # noqa: F821
    ST_NK[name](sub)
    _graft(A, sub, m)  # noqa: F821


# ======================================================== figures ======================================================
def _st_hat(hat):
    return {
        "nonla": ("nonla", None),
        "cap": ("cap", "#2f4a6a"),
        "cap_red": ("cap", "#b8322a"),
        "straw": ("bucket", "#d8c898"),
        "veil": ("bucket", "#e8e2cc"),
        "helmet_r": ("helmet", "#c0392b"),
        "helmet_g": ("helmet", "#3f7a3a"),
    }.get(hat, (hat, None))


def st_fig(A, m=None, pose="stand", top=W, bot=ST_PANTS, tt=2, tb=0, hair="short", hat=None, arms=((0.2, 0.12), (0.2, 0.12)),  # noqa: F821
        stoop=0.0, s=1.0, skirt=False, hc=HAIR, apron=None):  # noqa: F821
    """MakeHuman-proportioned posable figure under m (facing +z): pose stand | sit | chair | squat."""
    m = m or M()  # noqa: F821
    mh_hat, mh_hat_col = _st_hat(hat)
    h_style = hair if hair in ("short", "long", "bun", "pigtails") else ("short" if hair else None)

    if pose == "stand":
        a0 = (max(-1.95, -arms[0][0]), arms[0][1])
        a1 = (max(-1.95, -arms[1][0]), arms[1][1])
        anc = mh_figure(  # noqa: F821
            A,
            top=top,
            bottom=bot,
            t_top=tt,
            t_bot=tb,
            hair=h_style,
            hair_c=hc,
            hat=mh_hat,
            hat_col=mh_hat_col,
            skirt=skirt,
            arms=(a0, a1),
            stoop=stoop,
            gender=0.25 if (skirt or hair in ("long", "bun")) else 0.65,
            height=1.60 * s,
            m=m,
            target_tris=320,
        )
        if hat == "veil":
            A.add(cyl(0.18 * s, 0.21 * s, 0.28 * s, 10), "#d8d6cc", anc["head"] @ M(0, 0.04 * s, 0))  # noqa: F821
        if apron:
            A.add(box(0.28 * s, 0.42 * s, 0.04 * s), apron, anc["torso"] @ M(0, -0.10 * s, 0.11 * s))  # noqa: F821
        hands = [
            anc["hand_L"] @ M(0, 0, 0, -a0[0], 0, a0[1]),  # noqa: F821
            anc["hand_R"] @ M(0, 0, 0, -a1[0], 0, -a1[1]),  # noqa: F821
        ]
        return anc["torso"], hands

    seat = {"sit": 0.27, "chair": 0.46, "squat": 0.22}[pose] * s
    foot_y = 0.065 * s
    foot_z = (0.34 if pose != "squat" else 0.18) * s
    leg_spread = (0.15 if pose != "squat" else 0.17) * s
    lean = (0.14 if pose == "sit" else 0.08 if pose == "chair" else 0.30) + stoop * 0.5
    reach = 0.36 * s
    bar_y = seat + 0.32 * s
    sub = Asset("_", "_")  # noqa: F821
    hm = mh_rider(  # noqa: F821
        sub,
        0.0,
        seat,
        helmet=mh_hat_col or "#c0392b",
        reach=reach,
        bar_y=bar_y,
        lean=lean,
        hat=mh_hat,
        t_shirt=tt,
        shirt=top,
        pants=bot,
        gender=0.30 if hair in ("long", "bun") else 0.65,
        scale=s,
        leg_spread=leg_spread,
        foot_y=foot_y,
        foot_z=foot_z,
        mask=False,
        target_tris=300,
    )
    if tb:
        from vnkit_lib import RM0, hexc
        bot_c = hexc(bot) + RM0
        for i, c in enumerate(sub.fc):
            if c == bot_c and sub.ft[i] == 0:
                sub.ft[i] = tb
    if hat == "veil":
        sub.add(cyl(0.18 * s, 0.21 * s, 0.28 * s, 10), "#d8d6cc", hm @ M(0, 0.04 * s, 0))  # noqa: F821
    _graft(A, sub, m)  # noqa: F821
    torso = m @ M(0, seat + 0.34 * s, 0.04 * s, lean)  # noqa: F821
    if apron:
        A.add(box(0.28 * s, 0.42 * s, 0.04 * s), apron, torso @ M(0, -0.06 * s, 0.11 * s))  # noqa: F821
    hands = [
        m @ M(0.19 * s, bar_y, reach, -arms[0][0] * 0.45, 0, arms[0][1]),  # noqa: F821
        m @ M(-0.19 * s, bar_y, reach, -arms[1][0] * 0.45, 0, -arms[1][1]),  # noqa: F821
    ]
    return torso, hands


# ======================================================== small gear ===================================================
def st_stool(A, m, col="paint_matte", tint=1, H=0.265):
    """A low plastic stool, simplified for the map: a square seat on a flared square body (24 tris)."""
    A.add(cyl(0.2, 0.2, 0.03, 4, pi / 4), col, m @ M(0, H - 0.015, 0), tint=tint)  # noqa: F821
    A.add(cyl(0.17, 0.22, H - 0.03, 4, pi / 4), col, m @ M(0, (H - 0.03) / 2, 0), tint=tint)  # noqa: F821


def st_table(A, m, col="paint_matte", tint=1, w=0.62, l=0.62, H=0.47):  # noqa: E741
    A.add(box(w, 0.04, l), col, m @ M(0, H - 0.02, 0), tint=tint)  # noqa: F821
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(box(0.04, H - 0.04, 0.04), col, m @ M(sx * (w / 2 - 0.05), (H - 0.04) / 2, sz * (l / 2 - 0.05)), tint=tint)  # noqa: F821


def st_cart(A, m, w=1.3, l=0.6, H=0.85, col="paint", tint=1):  # noqa: E741
    """A street hand cart: a cabinet body w (x) x l (z), top at H, two wheels at +x, legs and a push bar at -x."""
    A.add(box(w, H - 0.38, l), col, m @ M(0, 0.38 + (H - 0.38) / 2, 0), tint=tint)  # noqa: F821
    A.add(box(w + 0.04, 0.03, l + 0.04), "alu", m @ M(0, H + 0.015, 0))  # noqa: F821
    for sz in (1, -1):
        A.add(cyl(0.28, 0.28, 0.05, 12), "tyre", m @ M(w * 0.22, 0.28, sz * (l / 2 + 0.04), pi / 2, 0, 0))  # noqa: F821
        A.add(cyl(0.1, 0.1, 0.07, 6), "steel", m @ M(w * 0.22, 0.28, sz * (l / 2 + 0.04), pi / 2, 0, 0))  # noqa: F821
        A.add(box(0.04, 0.4, 0.04), "steel", m @ M(-w / 2 + 0.06, 0.2, sz * (l / 2 - 0.04)))  # noqa: F821
        A.add(box(0.3, 0.025, 0.025), "steel", m @ M(-w / 2 - 0.13, H - 0.05, sz * (l / 2 - 0.04)))  # noqa: F821
    A.add(box(0.025, 0.025, l), "steel", m @ M(-w / 2 - 0.27, H - 0.05, 0))  # noqa: F821


def st_puff(A, m, n=3, r=0.12, col="#e6e4de"):
    for k in range(n):
        A.add(sphere(r * (1 + 0.35 * k), 6, 4), col, m @ M(0.05 * sin(k * 2.1), 0.25 * k * (1 + 0.2 * k), 0.05 * cos(k * 2.1)))  # noqa: F821


# (paint, a scooter: xe tay ga, or an underbone: xe số)
ST_BIKES = (("#a8202a", False), ("#e9e6df", True), ("#23262b", False), ("#27497e", True), ("#8f9499", False), ("#6e1f2b", True))


def st_moto(A, m, col="#27497e", scooter=False):
    """A parked motorbike facing +z: the kit's own (moto_park_underbone, moto_park_scooter) in the paint `col`."""
    from vnkit_lib import hexc
    sub = Asset("_", "_")  # noqa: F821
    (scooter_body if scooter else underbone_body)(sub)  # noqa: F821
    sub.fc = [hexc(col) + (0.3, 0.0) if t else c for c, t in zip(sub.fc, sub.ft)]
    sub.ft = [0] * len(sub.ft)
    A.pbr = True
    _graft(A, sub, m)  # noqa: F821


def st_pot(A, m, r=0.15, h=0.28, col="terracotta"):
    A.add(lathe([(0, 0), (r * 0.6, 0), (r, h * 0.45), (r * 0.7, h * 0.9), (r * 0.75, h)], 8), col, m)  # noqa: F821


def st_basket(A, m, r=0.2, h=0.18, col="rattan"):
    A.add(lathe([(0, 0), (r * 0.75, 0), (r, h)], 10), col, m)  # noqa: F821


def st_bunch(A, m, cols, rnd, n=4, h=0.45):
    """A bunch of cut flowers standing up: a green stem cone, flower heads on top."""
    A.add(cone(0.07, h, 5), "#4f8a3c", m @ M(0, h / 2, 0, pi))  # noqa: F821
    for k in range(n):
        a = 2 * pi * k / n + rnd.uniform(0, 1)
        A.add(sphere(0.06, 4, 2), rnd.choice(cols), m @ M(sin(a) * 0.07, h + rnd.uniform(-0.03, 0.05), cos(a) * 0.07))  # noqa: F821


def st_ring(A, m, r=0.3, w=0.06, col="tyre", seg=10):  # a tyre / hoop standing in the y-z plane of m
    A.add(lathe([(r - w / 2, -w / 2), (r, -w / 2), (r, w / 2), (r - w / 2, w / 2)], seg), col, m @ M(0, 0, 0, 0, 0, pi / 2))  # noqa: F821


# ======================================================== shared stall parts ===========================================
# One set builds every stall and sidewalk trade; the plastic stool, low table, bowl, tea glass and chopstick tube are
# vnkit_c_street.py's. Parts stand apart from each other, so a knocked stall falls into them (world/knock.js).
_LIM, _TRE = {"band": "go_lim", "sheet": "heritage"}, {"band": "phen_tre", "sheet": "highland"}
ST_GLASS = "#c3d2d1"


def st_wood(A, w, h, l, m, col="#b98f68", bev=0.004):  # noqa: E741
    A.add_trim(box(w, h, l), col, _LIM, m, bev=bev)  # noqa: F821


def st_table_fold(A, m, w=0.72, l=0.5, H=0.5):  # noqa: E741
    """bàn gỗ xếp: a slatted top on two crossed pairs of legs, a stretcher between them."""
    for k in range(6):
        st_wood(A, w, 0.018, l / 6 - 0.008, m @ M(0, H - 0.009, (k - 2.5) * l / 6))  # noqa: F821
    for sx in (1, -1):
        st_wood(A, 0.03, 0.03, l - 0.04, m @ M(sx * (w / 2 - 0.09), H - 0.033, 0))  # noqa: F821
        a = atan2(l * 0.8, H - 0.05)  # noqa: F821
        for k, sz in enumerate((1, -1)):
            st_wood(A, 0.022, hypot(l * 0.8, H - 0.05), 0.034, m @ M(sx * (w / 2 - 0.09 - 0.024 * k), (H - 0.045) / 2, 0, sz * a), "#a67c58")  # noqa: F821
    for y, z in ((0.1, 0.13), (0.1, -0.13)):
        A.add(cyl(0.01, 0.01, w - 0.18, 6), "wood_dark", m @ M(0, y, z, 0, 0, pi / 2))  # noqa: F821


def st_castor(A, m):
    A.add(box(0.03, 0.035, 0.03), "steel", m @ M(0, 0.077, 0))  # noqa: F821
    A.add(cyl(0.032, 0.032, 0.02, 10), "plastic_black", m @ M(0, 0.032, 0.012, 0, 0, pi / 2))  # noqa: F821


def st_trolley(A, m, w=0.46, l=0.42, H=0.66):  # noqa: E741
    """tủ gỗ đẩy: a small wooden cabinet on castors, a drawer over a door, a rail round the top."""
    st_wood(A, w, H - 0.1, l, m @ M(0, 0.1 + (H - 0.1) / 2, 0), "#a9805b", 0.008)  # noqa: F821
    st_wood(A, w + 0.03, 0.022, l + 0.03, m @ M(0, H + 0.011, 0))  # noqa: F821
    st_wood(A, w - 0.08, 0.11, 0.014, m @ M(0, H - 0.09, l / 2 + 0.004), "#c39a72")  # noqa: F821
    st_wood(A, w - 0.08, H - 0.32, 0.014, m @ M(0, 0.13 + (H - 0.32) / 2, l / 2 + 0.004), "#c39a72")  # noqa: F821
    A.add(sphere(0.013, 8, 5), "steel", m @ M(0, H - 0.09, l / 2 + 0.02))  # noqa: F821
    A.add(box(0.012, 0.07, 0.012), "steel", m @ M(-w / 2 + 0.075, 0.3, l / 2 + 0.016))  # noqa: F821
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(cyl(0.009, 0.009, 0.09, 6), "wood_dark", m @ M(sx * w / 2, H + 0.065, sz * l / 2))  # noqa: F821
            st_castor(A, m @ M(sx * (w / 2 - 0.04), 0, sz * (l / 2 - 0.04)))  # noqa: F821
        st_wood(A, 0.014, 0.022, l, m @ M(sx * w / 2, H + 0.105, 0))  # noqa: F821
    st_wood(A, w, 0.022, 0.014, m @ M(0, H + 0.105, -l / 2))  # noqa: F821


def st_thermos(A, m, col="#b3352a"):
    """phích nước: the 2.5 L vacuum flask, tin shell, steel shoulder and cup, a wire handle."""
    A.add(lathe([(0.066, 0), (0.07, 0.01), (0.07, 0.24), (0.064, 0.255)], 18), col, m, rough=0.3)  # noqa: F821
    A.add(lathe([(0.071, 0.0), (0.073, 0.012), (0.071, 0.025)], 18), "steel", m)  # noqa: F821
    A.add(lathe([(0.066, 0.25), (0.06, 0.27), (0.04, 0.29), (0.036, 0.3), (0.036, 0.36), (0.03, 0.37), (0, 0.37)], 18), "steel", m)  # noqa: F821
    A.add(sweep([(0.068, 0.25, 0), (0.1, 0.23, 0), (0.105, 0.14, 0), (0.07, 0.09, 0)], 0.006, 6), "steel", m)  # noqa: F821


def st_iced(A, m, col="#2c1509", h=0.11, spoon=True):
    """A glass of iced coffee (or another drink): the drink shows through, ice on top, a spoon."""
    A.add(lathe([(0.026, 0), (0.028, 0.004), (0.034, h), (0.031, h), (0.03, h * 0.86)], 14), ST_GLASS, m, rough=0.06)  # noqa: F821
    A.add(cyl(0.0335, 0.0285, h * 0.8, 14), col, m @ M(0, 0.006 + h * 0.4, 0), rough=0.12)  # noqa: F821
    for k in range(3):
        A.add(box(0.018, 0.016, 0.018), "#dfe9ea", m @ M(0.013 * sin(k * 2.1), h * 0.83, 0.013 * cos(k * 2.1), 0.4 * k, k, 0.3), rough=0.08)  # noqa: F821
    if spoon:
        A.add(cyl(0.0022, 0.0022, 0.17, 5), "steel", m @ M(0.012, 0.09, 0, 0, 0, -0.16))  # noqa: F821


def st_phin(A, m):
    """phin: the drip filter on its glass, coffee over condensed milk below."""
    A.add(lathe([(0.027, 0), (0.029, 0.004), (0.033, 0.085), (0.03, 0.085)], 14), ST_GLASS, m, rough=0.06)  # noqa: F821
    A.add(cyl(0.0325, 0.029, 0.018, 14), "#e9d9b4", m @ M(0, 0.012, 0), rough=0.2)  # noqa: F821
    A.add(cyl(0.0332, 0.0325, 0.022, 14), "#2c1509", m @ M(0, 0.032, 0), rough=0.12)  # noqa: F821
    A.add(lathe([(0, 0.086), (0.046, 0.086), (0.047, 0.09), (0.031, 0.092), (0.032, 0.138), (0.034, 0.14)], 18), "steel", m)  # noqa: F821
    A.add(lathe([(0.036, 0.138), (0.036, 0.146), (0.01, 0.15), (0.008, 0.162), (0, 0.163)], 18), "steel", m)  # noqa: F821


def st_kettle(A, m, r=0.062):
    """ấm nhôm: a small tin teapot."""
    A.add(lathe([(r * 0.8, 0), (r, r * 0.45), (r * 0.92, r * 1.2), (r * 0.5, r * 1.6), (r * 0.5, r * 1.68), (r * 0.1, r * 1.85), (r * 0.16, r * 2.0), (0, r * 2.08)], 16), "steel", m)  # noqa: F821
    A.add(sweep([(r * 0.85, r * 0.6, 0), (r * 1.4, r * 0.95, 0), (r * 1.7, r * 1.6, 0)], [r * 0.2, r * 0.13, r * 0.09], 7), "steel", m)  # noqa: F821
    A.add(sweep([(-r * 0.8, r * 1.35, 0), (-r * 1.45, r * 1.4, 0), (-r * 1.5, r * 0.75, 0), (-r * 0.95, r * 0.5, 0)], r * 0.09, 6), "steel", m)  # noqa: F821


def st_jar(A, m, col, r=0.055, h=0.15, lid="#b8322a"):
    """hũ thủy tinh: the filling fills most of the jar, clear glass above it, a screw lid."""
    A.add(cyl(r, r, h * 0.72, 14), col, m @ M(0, h * 0.36, 0), rough=0.16)  # noqa: F821
    A.add(lathe([(r, h * 0.72), (r, h * 0.84), (r * 0.8, h * 0.92)], 14), ST_GLASS, m, rough=0.06)  # noqa: F821
    A.add(lathe([(r * 0.84, h * 0.9), (r * 0.84, h * 1.03), (r * 0.78, h * 1.05), (0, h * 1.05)], 14), lid, m, rough=0.35)  # noqa: F821


def st_stockpot(A, m, r=0.26, h=0.36, soup="#b98a4e", lid=False):
    """nồi inox: rolled rim, two handles; open with its broth, or lidded."""
    A.add(lathe([(r * 0.97, 0), (r, 0.02), (r, h - 0.02), (r + 0.014, h - 0.01), (r + 0.014, h + 0.004), (r - 0.012, h + 0.004), (r - 0.014, h - 0.05)], 24), "steel", m)  # noqa: F821
    for sx in (1, -1):
        A.add(sweep([(sx * r, h * 0.74, 0.06), (sx * (r + 0.045), h * 0.76, 0.045), (sx * (r + 0.045), h * 0.76, -0.045), (sx * r, h * 0.74, -0.06)], 0.009, 6), "steel_dark", m)  # noqa: F821
    if lid:
        A.add(lathe([(r + 0.008, h + 0.006), (r * 0.7, h + 0.045), (0.03, h + 0.06), (0.012, h + 0.07), (0.022, h + 0.095), (0, h + 0.1)], 24), "alu", m)  # noqa: F821
    else:
        A.add(cyl(r - 0.013, r - 0.013, 0.008, 24), soup, m @ M(0, h - 0.045, 0), rough=0.1)  # noqa: F821


def st_stove(A, m, r=0.17, h=0.28):
    """bếp than tổ ong: a tin-clad clay stove, the briquette glowing inside, three lugs for the pot."""
    A.add(lathe([(r * 0.88, 0), (r, 0.02), (r, h - 0.02), (r * 0.94, h), (r * 0.6, h), (r * 0.58, h - 0.05)], 18), "#8d8880", m, rough=0.55, metal=0.4)  # noqa: F821
    A.add(cyl(r * 0.585, r * 0.585, 0.012, 14), "#e2571c", m @ M(0, h - 0.055, 0))  # noqa: F821
    A.add(box(0.1, 0.06, 0.02), "#2b2724", m @ M(0, 0.07, r * 0.96))  # noqa: F821
    for k in range(3):
        A.add(box(0.03, 0.026, 0.05), "#6d5a4c", m @ M(sin(k * 2.094) * r * 0.76, h + 0.012, cos(k * 2.094) * r * 0.76, 0, k * 2.094))  # noqa: F821


def st_ring_gas(A, m, r=0.2, h=0.2):
    """bếp khò: an iron gas ring on three legs."""
    A.add(lathe([(r - 0.02, h - 0.02), (r, h - 0.02), (r, h), (r - 0.02, h)], 18), "steel_dark", m)  # noqa: F821
    A.add(cyl(0.06, 0.05, 0.05, 12), "steel_dark", m @ M(0, h - 0.07, 0))  # noqa: F821
    for k in range(3):
        a = k * 2.094
        A.add(sweep([(sin(a) * (r + 0.02), 0, cos(a) * (r + 0.02)), (sin(a) * r, h - 0.01, cos(a) * r), (0, h - 0.07, 0)], 0.01, 5), "steel_dark", m)  # noqa: F821


def st_bowls(A, m, n=6, r=0.085):
    for k in range(n):
        A.add(lathe([(r * 0.42, 0), (r * 0.8, 0.03), (r, 0.06), (r * 0.95, 0.06), (r * 0.76, 0.034)], 14), "#efece4", m @ M(0, 0.018 * k, 0, 0, k), rough=0.25)  # noqa: F821


def st_weave(A, m, r=0.22, h=0.14, flat=False):
    """A woven bamboo basket (or, flat, a mẹt tray) with a bound rim."""
    A.add_trim(lathe([(0, 0.004), (r * 0.72, 0), (r, h), (r * 0.965, h), (r * 0.7, 0.014), (0, 0.016)], 22), "#e3c391", _TRE, m)  # noqa: F821
    A.add(lathe([(r * 0.955, h - 0.012), (r * 1.02, h - 0.012), (r * 1.02, h + 0.01), (r * 0.955, h + 0.01)], 22), "bamboo", m)  # noqa: F821


def st_greens(A, m, r=0.16, n=16, seed=1):
    """rau sống: overlapping leaves in a heap, greens and purple."""
    rnd = random.Random(seed)  # noqa: F821
    for k in range(n):
        a, q = rnd.uniform(0, 6.28), r * sqrt(rnd.random())  # noqa: F821
        A.add(sphere(0.055, 6, 4), rnd.choice(["#4c8f38", "#69a746", "#3b7a2e", "#7fb556", "#5b2f4c"]),  # noqa: F821
              m @ M(sin(a) * q, 0.035 + 0.55 * (r - q) * 0.6, cos(a) * q, rnd.uniform(-0.7, 0.7), a, rnd.uniform(-0.6, 0.6), 1.0, 0.16, 1.5), rough=0.5)  # noqa: F821


def st_case(A, m, w=1.0, l=0.42, h=0.44, shelf=True):  # noqa: E741
    """tủ kính: an aluminium frame, a glass back and ends, open to the seller."""
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(box(0.016, h, 0.016), "alu", m @ M(sx * (w / 2 - 0.008), h / 2, sz * (l / 2 - 0.008)))  # noqa: F821
        A.add(box(0.004, h - 0.03, l - 0.03), ST_GLASS, m @ M(sx * (w / 2 - 0.004), h / 2, 0), rough=0.05)  # noqa: F821
        for y in (0.008, h - 0.008):
            A.add(box(0.016, 0.016, l), "alu", m @ M(sx * (w / 2 - 0.008), y, 0))  # noqa: F821
    for sz in (1, -1):
        for y in (0.008, h - 0.008):
            A.add(box(w, 0.016, 0.016), "alu", m @ M(0, y, sz * (l / 2 - 0.008)))  # noqa: F821
    A.add(box(w, 0.012, l), "alu", m @ M(0, h + 0.004, 0))  # noqa: F821
    if shelf:
        A.add(box(w - 0.02, 0.006, l - 0.02), ST_GLASS, m @ M(0, h * 0.5, 0), rough=0.05)  # noqa: F821


def st_barrow(A, m, w=1.25, l=0.6, H=0.78, col="paint"):  # noqa: E741
    """xe đẩy: a steel-topped cart body with a skirting, two spoked wheels, legs and a push bar at -x."""
    A.add(box(w, H - 0.36, l), col, m @ M(0, 0.34 + (H - 0.36) / 2, 0), tint=1, bev=0.012)  # noqa: F821
    for sx in (-1, 0, 1):
        A.add(box(0.03, H - 0.4, 0.012), "alu", m @ M(sx * (w / 2 - 0.03), 0.35 + (H - 0.38) / 2, l / 2 + 0.005))  # noqa: F821
    A.add_trim(box(w + 0.05, 0.022, l + 0.05), "#ffffff", {"band": "inox", "sheet": "modern"}, m @ M(0, H + 0.001, 0), bev=0.005)  # noqa: F821
    for sz in (1, -1):
        c = m @ M(w * 0.2, 0.26, sz * (l / 2 + 0.05), pi / 2, 0, 0)  # noqa: F821
        A.add(lathe([(0.225, -0.02), (0.255, -0.02), (0.26, 0), (0.255, 0.02), (0.225, 0.02)], 22), "tyre", c)  # noqa: F821
        A.add(lathe([(0.21, -0.012), (0.228, -0.012), (0.228, 0.012), (0.21, 0.012)], 22), "chrome", c)  # noqa: F821
        A.add(cyl(0.03, 0.03, 0.07, 10), "steel", c)  # noqa: F821
        for k in range(8):
            A.add(cyl(0.004, 0.004, 0.42, 4), "chrome", c @ M(0, 0, 0, 0, k * pi / 8, 0) @ M(0, 0, 0, pi / 2, 0, 0))  # noqa: F821
        A.add(cyl(0.016, 0.016, 0.36, 8), "steel", m @ M(-w / 2 + 0.07, 0.18, sz * (l / 2 - 0.05)))  # noqa: F821
        A.add(sweep([(-w / 2, H - 0.08, sz * (l / 2 - 0.05)), (-w / 2 - 0.26, H - 0.02, sz * (l / 2 - 0.05))], 0.013, 6), "steel", m)  # noqa: F821
    A.add(cyl(0.015, 0.015, l - 0.06, 8), "plastic_black", m @ M(-w / 2 - 0.26, H - 0.02, 0, pi / 2, 0, 0))  # noqa: F821


def st_parasol(A, m, r=1.15, H=2.25, col="fabric"):
    """dù vỉa hè: eight ribs, a hemmed canopy, a mast in a concrete foot."""
    A.add(lathe([(0.2, 0), (0.22, 0.02), (0.2, 0.09), (0.04, 0.11)], 16), "concrete", m)  # noqa: F821
    A.add(cyl(0.02, 0.022, H, 10), "alu", m @ M(0, H / 2, 0))  # noqa: F821
    rim = [[(sin(a) * q, y, cos(a) * q) for a in [k * pi / 8 for k in range(16)]] for q, y in ((0.03, H + 0.05), (r * 0.5, H - 0.13), (r, H - 0.36), (r * 1.005, H - 0.48))]
    A.add(loft(rim, caps=False), col, m, tint=1)  # noqa: F821
    A.add(loft([[(x * 0.985, y - 0.012, z * 0.985) for x, y, z in ring] for ring in rim[:3]][::-1], caps=False), "#d8d2c4", m)  # noqa: F821
    for k in range(8):
        a = k * pi / 4
        A.add(sweep([(sin(a) * 0.03, H - 0.0, cos(a) * 0.03), (sin(a) * r * 0.97, H - 0.385, cos(a) * r * 0.97)], 0.006, 4), "steel", m)  # noqa: F821
        A.add(sweep([(sin(a) * 0.025, H - 0.55, cos(a) * 0.025), (sin(a) * r * 0.5, H - 0.17, cos(a) * r * 0.5)], 0.005, 4), "steel", m)  # noqa: F821
    A.add(sphere(0.028, 8, 6), "plastic_white" if "plastic_white" in MAT else "#f2f2ee", m @ M(0, H + 0.07, 0))  # noqa: F821


# [paint A, paint B] pairs, first = default: A = plastic / cart / awning colours, B = shirts
ST_PAINTS = [["#2f6db5", "#c8584a"], ["#c8302a", "#3f6f9a"], ["#2f8a5a", "#e8e0c8"], ["#e8b020", "#6a8a5a"]]


def st_life(n, cls, regions, where, hours, share, months=None, group=(1, 1), sticker=None, weather=None, paints=ST_PAINTS):
    LIFE[n] = {"cls": cls, "regions": regions, "where": where, "months": months, "hours": hours, "weather": weather,  # noqa: F821
               "group": list(group), "share": share, "paints": paints, **({"sticker": sticker} if sticker else {})}


ST_ALL = None
ST_CITY, ST_MKT = ["city", "town", "market"], ["city", "town", "market", "village"]


# ======================================================== food stalls ==================================================
@asset("stall_banhmi", ST_PACK, wear=0.35, note="xe bánh mì: glass-case stainless & wood bread cart with baguettes, fillings, condiment bottles, "  # noqa: F821
       "charcoal brazier & awning, vendor at the push handle, ~1.8 x 2.0 m; paint A = awning, paint B = vendor's shirt")
def stall_banhmi(A):
    st_cart(A, M(), 1.4, 0.62, col="wood")  # noqa: F821
    A.add_trim(box(1.36, 0.44, 0.03), "#d8b890", {"band": "go_lim", "sheet": "heritage"}, M(0, 0.61, 0.305))  # noqa: F821
    A.add_trim(box(1.44, 0.04, 0.66), "#ffffff", {"band": "inox", "sheet": "modern"}, M(0, 0.865, 0))  # noqa: F821
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(box(0.025, 0.44, 0.025), "alu", M(0.18 + sx * 0.47, 1.09, sz * 0.27))  # noqa: F821
            A.add(cyl(0.014, 0.014, 1.12, 6), "galv", M(sx * 0.68, 1.42, sz * 0.29))  # noqa: F821
    A.add(box(0.96, 0.42, 0.56), "glass", M(0.18, 1.08, 0))  # noqa: F821
    A.add(box(0.98, 0.025, 0.58), "alu", M(0.18, 1.3, 0))  # noqa: F821
    for i in range(8):
        A.add(capsule(0.038, 0.22, 8, 3), "#d99a48", M(-0.18 + (i % 4) * 0.14, 0.93 + (i // 4) * 0.065, 0.12, 0, 0.15, pi / 2))  # noqa: F821
    for i, c in enumerate(("#e8d6b0", "#a8402a", "#5f9a45", "#d8b070")):
        A.add(box(0.15, 0.035, 0.12), c, M(-0.12 + i * 0.18, 0.90, -0.15))  # noqa: F821
    # Condiment squeeze bottles (chili & soy) + charcoal brazier grill with grate bars
    for bx, bc in ((-0.26, "plastic_red"), (-0.18, "sign_yellow")):
        A.add(cyl(0.022, 0.022, 0.14, 8), bc, M(bx, 0.95, 0.22))  # noqa: F821
        A.add(cone(0.015, 0.04, 6), bc, M(bx, 1.04, 0.22))  # noqa: F821
    A.add(box(0.36, 0.10, 0.30), "steel_dark", M(-0.48, 0.92, 0.05), bev=0.01)  # noqa: F821
    A.add(box(0.31, 0.012, 0.25), "#c84a1a", M(-0.48, 0.975, 0.05))  # noqa: F821
    for k in range(5):
        A.add(box(0.32, 0.008, 0.008), "steel", M(-0.48, 0.99, -0.05 + k * 0.048))  # noqa: F821
    A.add(box(1.75, 0.016, 1.02), "paint_matte", M(0, 1.98, 0.08, 0.15, 0, 0), tint=1)  # noqa: F821
    A.add(box(1.75, 0.18, 0.012), "paint_matte", M(0, 1.83, 0.58), tint=1)  # noqa: F821
    st_fig(A, M(0.15, 0, -0.98), arms=((0.95, 0.05), (0.95, 0.05)), stoop=0.12, hat="cap_red")  # noqa: F821


st_life("stall_banhmi", "stall", ST_ALL, ST_CITY, [[6, 10, 1], [16, 21, 0.8]], 0.14, sticker=["r", "steamer", 1])


@asset("stall_steamer", ST_PACK, note="quán vỉa hè: a big pot on a honeycomb-charcoal stove, a low table with bowls "  # noqa: F821
       "and plastic stools, the vendor in a nón lá on a stool, ~2 m; paint A = table and stools, paint B = vendor")
def stall_steamer(A):
    st_stove(A, M(-0.5, 0, 0.05))  # noqa: F821
    st_stockpot(A, M(-0.5, 0.3, 0.05), 0.27, 0.36, lid=True)  # noqa: F821
    low_table(A, M(0.45, 0, 0.05), W_=0.7, L_=0.5, H=0.42)  # noqa: F821
    for x, z, f in ((0.3, 0.12, "#e7dcc0"), (0.62, -0.04, "#d8b27a")):
        bowl(A, M(x, 0.42, z), 0.085, f)  # noqa: F821
    st_bowls(A, M(0.5, 0.42, -0.14), 7)  # noqa: F821
    chopsticks_tube(A, M(0.22, 0.42, -0.12))  # noqa: F821
    for x, z in ((0.45, 0.58), (1.05, 0.05), (0.45, -0.5)):
        stool(A, M(x, 0, z, 0, 0.3, 0))  # noqa: F821
    stool(A, M(-0.5, 0, -0.55))  # noqa: F821
    st_fig(A, M(-0.5, 0, -0.55), "sit", hat="nonla", hair="bun", arms=((1.2, 0.1), (1.0, 0.2)))  # noqa: F821

st_life("stall_steamer", "stall", ST_ALL, ST_MKT, [5, 11], 0.18, sticker=["r", "steamer", 0])


ST_CHE = ["#5fa04a", "#e8c040", "#a8352a", "#f2ece0", "#8a5aa0", "#2a2622", "#e0823a", "#d8a0b8"]


@asset("stall_che", ST_PACK, note="xe chè: a cart with three stepped rows of jars of coloured sweet soups (pandan, mung "  # noqa: F821
       "bean, red bean, coconut, taro, grass jelly...), an ice box and cups, the vendor behind, ~1.5 m; paint A = cart, B = vendor")
def stall_che(A):
    st_barrow(A, M(0, 0, 0.1), 1.2, 0.58)  # noqa: F821
    st_case(A, M(0.06, 0.79, 0.0), 0.98, 0.34, 0.42)  # noqa: F821
    for row, y in enumerate((0.8, 1.004)):
        for i in range(7):
            st_jar(A, M(-0.36 + i * 0.14, y, 0.0 + 0.03 * (row - 0.5)), ST_CHE[(i * 3 + row * 2) % len(ST_CHE)], 0.056, 0.155, "#e9e6de" if row else "#b8322a")  # noqa: F821
    for k in range(5):
        st_iced(A, M(-0.38 + k * 0.1, 0.79, 0.3), ST_CHE[(k * 2 + 1) % len(ST_CHE)], 0.1, spoon=k % 2 == 0)  # noqa: F821
    st_bowls(A, M(0.3, 0.79, 0.29), 6, 0.07)  # noqa: F821
    A.add(box(0.42, 0.3, 0.3), "#f2f2ee", M(-0.42, 0.15, 0.82), bev=0.02, rough=0.6)  # noqa: F821  (foam ice box and its lid)
    A.add(box(0.44, 0.05, 0.32), "#e4e6e4", M(-0.42, 0.325, 0.82), bev=0.012, rough=0.6)  # noqa: F821
    stool(A, M(0.25, 0, 0.78, 0, 0.3, 0))  # noqa: F821
    st_fig(A, M(0.05, 0, -0.62), arms=((0.9, 0.05), (0.6, 0.2)), hair="bun", hat="nonla")  # noqa: F821

st_life("stall_che", "stall", ST_ALL, ST_CITY, [14, 22], 0.1)


@asset("stall_nuocmia", ST_PACK, note="xe nước mía: a sugarcane-juice cart with the cast-iron press and its 0.6 m "  # noqa: F821
       "flywheel, cane stalks leaning on it, peeled canes, glasses of juice, the vendor feeding a cane, ~1.6 m; paint A = cart, B = vendor")
def stall_nuocmia(A):
    st_cart(A, M(), 1.3, 0.6)  # noqa: F821
    A.add(box(0.36, 0.38, 0.32), "steel", M(0.3, 1.06, -0.02))  # noqa: F821
    A.add(cyl(0.3, 0.3, 0.05, 14), "steel_dark", M(0.3, 1.0, 0.38, pi / 2, 0, 0))  # noqa: F821
    A.add(cyl(0.08, 0.08, 0.08, 6), "steel", M(0.3, 1.0, 0.38, pi / 2, 0, 0))  # noqa: F821
    for k in range(3):
        A.add(box(0.035, 0.52, 0.03), "steel_dark", M(0.3, 1.0, 0.4, 0, 0, k * pi / 3))  # noqa: F821
    A.add(box(0.04, 0.2, 0.04), "wood_dark", M(0.3 + 0.24, 1.08, 0.46))  # noqa: F821
    for k in range(5):  # whole canes leaning on the end, green-yellow and purple
        A.add(cyl(0.022, 0.025, 2.3, 5), "#8a9a3c" if k % 3 else "#6a3a4a", M(-0.8 - 0.04 * k, 1.1, -0.24 + 0.08 * k, 0, 0, 0.18 + 0.02 * (k % 2)))  # noqa: F821
    for k in range(4):  # peeled canes on the top
        A.add(cyl(0.024, 0.024, 0.9, 5), "#e0d690", M(-0.28, 0.9 + 0.02 * (k % 2), -0.18 + 0.07 * k, 0, 0, pi / 2))  # noqa: F821
    A.add(box(0.3, 0.2, 0.25), "#f2f2ee", M(-0.25, 0.97, 0.17))  # noqa: F821
    for k in range(3):
        A.add(cyl(0.04, 0.034, 0.13, 6), "#c9c46a", M(0.0 + 0.1 * k, 0.93, 0.2))  # noqa: F821
    st_fig(A, M(0.35, 0, -0.62), arms=((1.5, 0.05), (0.9, 0.1)), hat="cap")  # noqa: F821


st_life("stall_nuocmia", "stall", ST_ALL, ST_CITY, [9, 20], 0.1)


@asset("stall_coconut", ST_PACK, note="xe dừa: a flat wooden hand cart piled with green coconuts and trimmed white ones, "  # noqa: F821
       "a chopping stump, the vendor with a machete raised, ~2 m; paint B = vendor (no paint A)")
def stall_coconut(A):
    for k in range(6):
        st_wood(A, 1.4, 0.035, 0.125, M(0, 0.6, -0.08 + k * 0.133), "#a98a6a")  # noqa: F821
    for sx in (1, -1):
        c = M(0.3, 0.3, 0.25 + sx * 0.46, pi / 2, 0, 0)  # noqa: F821
        A.add(lathe([(0.26, -0.022), (0.295, -0.022), (0.3, 0), (0.295, 0.022), (0.26, 0.022)], 22), "tyre", c)  # noqa: F821
        A.add(lathe([(0.245, -0.014), (0.262, -0.014), (0.262, 0.014), (0.245, 0.014)], 22), "steel", c)  # noqa: F821
        A.add(cyl(0.034, 0.034, 0.08, 10), "steel", c)  # noqa: F821
        for k in range(8):
            A.add(cyl(0.005, 0.005, 0.49, 4), "steel", c @ M(0, 0, 0, 0, k * pi / 8, 0) @ M(0, 0, 0, pi / 2, 0, 0))  # noqa: F821
        st_wood(A, 0.045, 0.58, 0.045, M(-0.62, 0.29, 0.25 + sx * 0.33), "#8d6c4e")  # noqa: F821
        st_wood(A, 1.95, 0.045, 0.045, M(-0.27, 0.56, 0.25 + sx * 0.33), "#8d6c4e")  # noqa: F821
        st_wood(A, 1.4, 0.1, 0.02, M(0, 0.665, 0.25 + sx * 0.4), "#a98a6a")  # noqa: F821
    rnd = random.Random(4)  # noqa: F821
    husk = [(0, 0), (0.05, 0.008), (0.105, 0.06), (0.125, 0.13), (0.112, 0.2), (0.065, 0.25), (0.02, 0.262), (0, 0.262)]
    for lay, (nx, nz) in enumerate(((5, 3), (4, 2), (3, 1))):  # close-packed rows, each nut turned its own way
        for i in range(nx):
            for j in range(nz):
                x, z = (i - (nx - 1) / 2) * 0.255 + rnd.uniform(-0.012, 0.012), 0.25 + (j - (nz - 1) / 2) * 0.25
                A.add(lathe(husk, 12), rnd.choice(["#5f8f35", "#739e3e", "#52802e", "#86a548"]), M(x, 0.62 + lay * 0.185, z) @ M(0, 0.12, 0, rnd.uniform(-1.2, 1.2), rnd.uniform(0, 6), rnd.uniform(-1.2, 1.2)) @ M(0, -0.13, 0), rough=0.42)  # noqa: F821
    st_wood(A, 0.7, 0.03, 0.3, M(-0.1, 0.4, -0.45))  # noqa: F821
    for sx in (1, -1):
        st_wood(A, 0.03, 0.385, 0.26, M(-0.1 + sx * 0.3, 0.193, -0.45), "#8d6c4e")  # noqa: F821
    for i in range(3):  # trimmed nuts: a white cone, a cut top, a straw in the first
        m = M(-0.32 + 0.21 * i, 0.415, -0.45)  # noqa: F821
        A.add(lathe([(0, 0), (0.07, 0), (0.095, 0.03), (0.09, 0.1), (0.035, 0.165), (0, 0.165)], 12), "#efe6cc", m, rough=0.7)  # noqa: F821
        A.add(cyl(0.034, 0.034, 0.004, 12), "#f8f5ea", m @ M(0, 0.166, 0))  # noqa: F821
    A.add(cyl(0.004, 0.004, 0.2, 6), "#e0483a", M(-0.32, 0.64, -0.45, 0.2, 0, 0.1))  # noqa: F821
    A.add(lathe([(0.2, 0), (0.19, 0.06), (0.175, 0.46), (0.18, 0.48), (0, 0.48)], 14), "wood_weathered", M(0.75, 0, -0.45))  # noqa: F821
    A.add(lathe(husk, 12), "#739e3e", M(0.75, 0.48, -0.45), rough=0.42)  # noqa: F821
    _, hands = st_fig(A, M(0.75, 0, -0.95), arms=((2.4, 0.15), (1.1, 0.1)), hat="nonla")  # noqa: F821
    A.add(box(0.025, 0.12, 0.03), "wood_dark", hands[0] @ M(0, -0.05, 0))  # noqa: F821
    A.add(box(0.012, 0.34, 0.07), "steel", hands[0] @ M(0, -0.28, 0.02))  # noqa: F821

st_life("stall_coconut", "stall", ["mekong", "south_east", "central_coast"], ST_CITY + ["coast"], [8, 18], 0.1)


@asset("stall_fruit", ST_PACK, note="sạp trái cây: a round woven tray on a folding stand with mangoes, dragon fruit and "  # noqa: F821
       "bananas, a basket of pomelos, the vendor in a nón lá on a stool, ~1.6 m; paint A = stool, B = vendor")
def stall_fruit(A):
    for x, z, h, t in ((-0.32, 0.2, 0.5, 0), (0.32, 0.2, 0.5, 1), (0.0, -0.18, 0.66, 2)):  # three trays on crates, the back one higher
        A.add(box(0.42, h - 0.02, 0.34), "#c33a30" if t % 2 else "#2f6db5", M(x, (h - 0.02) / 2, z), bev=0.012, rough=0.4)  # noqa: F821
        for k in range(3):
            A.add(box(0.36, 0.035, 0.346), "#7c221c" if t % 2 else "#1d4470", M(x, 0.1 + k * (h - 0.16) / 2, z), rough=0.6)  # noqa: F821
        st_weave(A, M(x, h, z), 0.29, 0.055)  # noqa: F821
    rnd = random.Random(8)  # noqa: F821
    for i in range(16):  # mangoes, piled
        a, q, up = i * 2.4, 0.052 * sqrt(i % 11) + 0.01, i // 11  # noqa: F821
        A.add(sphere(0.052, 10, 7), ["#e9b131", "#e2a02a", "#c9b23c"][i % 3], M(-0.32 + q * sin(a), 0.555 + 0.075 * up, 0.2 + q * cos(a), 0, a + 1.2, 0.15, 0.95, 0.85, 1.4), rough=0.36)  # noqa: F821
    for i in range(9):  # dragon fruit with green scales
        a, q, up = i * 2.4, 0.075 * sqrt(i % 7), i // 7  # noqa: F821
        m = M(0.32 + q * sin(a), 0.565 + 0.1 * up, 0.2 + q * cos(a), rnd.uniform(-0.4, 0.4), a, 1.2)  # noqa: F821
        A.add(sphere(0.06, 10, 7), "#cf2a72", m @ M(0, 0, 0, 0, 0, 0, 1, 1.3, 1), rough=0.38)  # noqa: F821
        for k in range(7):
            b = k * 2.4
            A.add(cone(0.014, 0.06, 4), "#86b13f" if k % 2 else "#d4567f", m @ M(0.05 * sin(b), -0.05 + 0.02 * k, 0.05 * cos(b), 0.7 * cos(b), 0, -0.7 * sin(b)), rough=0.5)  # noqa: F821
    for i in range(12):  # rambutan / oranges at the back
        a, q, up = i * 2.4, 0.062 * sqrt(i % 8), i // 8  # noqa: F821
        A.add(sphere(0.05, 10, 7), "#e9851f" if i % 4 else "#d97415", M(q * sin(a), 0.715 + 0.075 * up, -0.18 + q * cos(a)), rough=0.42)  # noqa: F821
    for hnd in range(2):  # hands of bananas over the front edge
        for k in range(7):
            m = M(-0.02 + 0.13 * hnd, 0.0, 0.62) @ M(0, 0.17, 0, 0, (k - 3) * 0.24, 0)  # noqa: F821
            A.add(sweep([(0, 0.05, -0.02), (0, 0.02, 0.05), (0, -0.05, 0.1), (0, -0.12, 0.11)], [0.008, 0.017, 0.018, 0.008], 7), "#ecc936" if hnd else "#d8c63e", m, rough=0.45)  # noqa: F821
    st_weave(A, M(0.05, 0, 0.62), 0.22, 0.1)  # noqa: F821
    st_weave(A, M(0.7, 0, 0.05), 0.24, 0.22)  # noqa: F821
    for i in range(5):  # pomelos
        A.add(lathe([(0, 0), (0.06, 0.012), (0.09, 0.07), (0.075, 0.13), (0.03, 0.165), (0, 0.17)], 12), "#a9bd55" if i % 2 else "#bcc863", M(0.7 + 0.105 * sin(i * 1.57) * (i < 4), 0.12 + 0.1 * (i == 4), 0.05 + 0.105 * cos(i * 1.57) * (i < 4)), rough=0.45)  # noqa: F821
    stool(A, M(-0.05, 0, -0.62))  # noqa: F821
    st_fig(A, M(-0.05, 0, -0.62), "sit", hat="nonla", hair="bun", arms=((0.8, 0.15), (0.5, 0.2)))  # noqa: F821

st_life("stall_fruit", "stall", ST_ALL, ST_MKT, [6, 19], 0.15)


@asset("stall_banhxeo", ST_PACK, note="bánh xèo / bánh khọt: a long charcoal stove with four small pans of yellow "  # noqa: F821
       "crêpes, a basin of batter, a basket of greens, the vendor on a stool, a low table and two stools, ~2 m; paint A = "
       "table and stools, B = vendor")
def stall_banhxeo(A):
    A.add_trim(box(1.04, 0.3, 0.4), "#c0b3a4", {"band": "brick", "sheet": "arch_trim"}, M(0, 0.15, 0))  # noqa: F821
    A.add(box(0.98, 0.012, 0.34), "#2b2521", M(0, 0.302, 0))  # noqa: F821
    for i in range(4):
        x = -0.375 + 0.25 * i
        A.add(cyl(0.08, 0.08, 0.02, 14), "#e2571c", M(x, 0.312, 0))  # noqa: F821
        for k in range(3):
            A.add(box(0.02, 0.05, 0.03), "#6d5a4c", M(x + 0.1 * sin(k * 2.094), 0.33, 0.1 * cos(k * 2.094)))  # noqa: F821
        A.add(lathe([(0, 0), (0.08, 0.002), (0.115, 0.045), (0.119, 0.045), (0.085, -0.006), (0, -0.008)], 20), "steel_dark", M(x, 0.362, 0))  # noqa: F821
        A.add(sweep([(x, 0.4, 0.115), (x, 0.42, 0.2), (x, 0.425, 0.27)], [0.008, 0.008, 0.012], 6), "wood_dark")  # noqa: F821
        if i % 2:  # folded over its filling
            A.add(loft([[(x + 0.1 * cos(b), 0.366 + d, -0.02 + 0.08 * sin(b) * (1 - 6 * d)) for b in [pi * q / 9 for q in range(10)]] for d in (0, 0.03, 0.036)]), "#e2a92e", rough=0.42)  # noqa: F821
        else:
            A.add(cyl(0.1, 0.092, 0.01, 18), "#ecc04a", M(x, 0.376, 0), rough=0.4)  # noqa: F821
            for k in range(6):
                A.add(capsule(0.008, 0.02, 6, 3), "#e07a4a" if k % 2 else "#f4efe0", M(x + 0.05 * sin(k * 2.3), 0.387, 0.05 * cos(k * 2.3), pi / 2, k, 0), rough=0.4)  # noqa: F821
    A.add(lathe([(0.12, 0), (0.17, 0.13), (0.178, 0.13), (0.178, 0.142), (0.163, 0.142), (0.158, 0.11)], 20), "plastic_blue", M(-0.75, 0, -0.15))  # noqa: F821
    A.add(cyl(0.158, 0.158, 0.008, 20), "#f0dc8c", M(-0.75, 0.105, -0.15), rough=0.2)  # noqa: F821
    st_weave(A, M(0.76, 0, -0.1), 0.22, 0.13)  # noqa: F821
    st_greens(A, M(0.76, 0.09, -0.1), 0.17, 20)  # noqa: F821
    stool(A, M(0, 0, -0.55))  # noqa: F821
    low_table(A, M(0.1, 0, 0.75), W_=0.6, L_=0.45, H=0.42)  # noqa: F821
    A.add(lathe([(0, 0), (0.1, 0.004), (0.13, 0.02), (0.128, 0.024), (0, 0.01)], 18), "ceramic_glaze", M(0.02, 0.42, 0.74))  # noqa: F821
    A.add(loft([[(0.02 + 0.095 * cos(b), 0.434 + d, 0.71 + 0.08 * sin(b) * (1 - 6 * d)) for b in [pi * q / 9 for q in range(10)]] for d in (0, 0.028, 0.034)]), "#e2a92e", rough=0.42)  # noqa: F821
    bowl(A, M(0.27, 0.42, 0.68), 0.05, "#c98a35")  # noqa: F821
    chopsticks_tube(A, M(0.3, 0.42, 0.88))  # noqa: F821
    for x in (-0.38, 0.6):
        stool(A, M(x, 0, 0.8))  # noqa: F821
    st_fig(A, M(0, 0, -0.55), "sit", hat="nonla", hair="bun", arms=((1.1, 0.0), (0.9, 0.2)))  # noqa: F821
    st_table(A, M(0.1, 0, 0.75), w=0.6, l=0.45, H=0.42)  # noqa: F821
    A.add(cyl(0.1, 0.06, 0.03, 8), "#f2efe6", M(0.1, 0.43, 0.75))  # noqa: F821

st_life("stall_banhxeo", "stall", ["central_coast", "south_east", "mekong", "highlands"], ST_MKT, [15, 21], 0.08)


@asset("stall_bun", ST_PACK, note="quán bún riêu / bún: a big broth pot (red-orange with crab foam) on a gas ring, a "  # noqa: F821
       "bench with a tray of noodles, a basket of herbs and bowls, the vendor with a ladle, two stools; paint A = stools, B = vendor")
def stall_bun(A):
    st_ring_gas(A, M(-0.4, 0, 0), 0.24, 0.2)  # noqa: F821
    st_stockpot(A, M(-0.4, 0.2, 0), 0.3, 0.42, "#c4552a")  # noqa: F821
    rnd = random.Random(5)  # noqa: F821
    for k in range(16):  # crab foam, tomato wedges, fried tofu on the broth
        a, q = k * 2.4, 0.065 * sqrt(k)  # noqa: F821
        c = ["#b9763c", "#d2402c", "#d9a650"][k % 3]
        A.add(box(0.045, 0.028, 0.045) if k % 3 == 2 else sphere(0.032, 7, 5), c, M(-0.4 + q * sin(a), 0.582, q * cos(a), 0, a, 0, 1.2, 0.6, 1), rough=0.3)  # noqa: F821
    A.add(sweep([(-0.3, 0.56, 0.12), (-0.2, 0.75, 0.2), (-0.12, 0.92, 0.27)], 0.007, 6), "steel")  # noqa: F821  (the ladle)
    low_table(A, M(0.45, 0, 0), W_=0.85, L_=0.5, H=0.46)  # noqa: F821
    st_weave(A, M(0.2, 0.46, 0.02), 0.19, 0.045)  # noqa: F821
    for k in range(9):  # coils of rice noodle
        a, q = k * 2.4, 0.048 * sqrt(k)  # noqa: F821
        A.add(lathe([(0.012, 0.0), (0.04, 0.0), (0.045, 0.014), (0.034, 0.028), (0.012, 0.024)], 12), "#f3efe2", M(0.2 + q * sin(a), 0.476, 0.02 + q * cos(a)), rough=0.35)  # noqa: F821
    st_weave(A, M(0.63, 0.46, 0.04), 0.17, 0.09)  # noqa: F821
    st_greens(A, M(0.63, 0.52, 0.04), 0.13, 16, 3)  # noqa: F821
    st_bowls(A, M(0.42, 0.46, -0.15), 8)  # noqa: F821
    chopsticks_tube(A, M(0.8, 0.46, -0.17))  # noqa: F821
    for x in (0.05, 0.75):
        stool(A, M(x, 0, 0.62, 0, 0.4, 0))  # noqa: F821
    del rnd
    _, hands = st_fig(A, M(0.05, 0, -0.6, 0, -0.4, 0), arms=((1.25, 0.1), (0.4, 0.2)), stoop=0.15, hat="nonla", hair="bun")  # noqa: F821
    A.add(cyl(0.012, 0.012, 0.5, 4), "steel", hands[0] @ M(0, -0.15, 0, 0.6, 0, 0))  # noqa: F821

st_life("stall_bun", "stall", ST_ALL, ST_MKT, [6, 13], 0.14)


@asset("stall_grill", ST_PACK, note="thịt nướng / bánh tráng nướng: a charcoal grill trough with skewers and toasting "  # noqa: F821
       "rice paper over glowing coals, rising smoke, a tray of skewers, the vendor fanning on a stool, ~2 m; paint A = stool, B = vendor")
def stall_grill(A):
    for sx in (1, -1):  # the trough: folded steel, open at the top, on angle legs
        A.add(box(0.006, 0.16, 0.32), "steel_dark", M(sx * 0.5, 0.57, 0))  # noqa: F821
        A.add(box(1.0, 0.16, 0.006), "steel_dark", M(0, 0.57, sx * 0.16))  # noqa: F821
        A.add(box(1.03, 0.012, 0.03), "steel", M(0, 0.652, sx * 0.165))  # noqa: F821
        for sz in (1, -1):
            A.add(box(0.028, 0.5, 0.028), "steel_dark", M(sx * 0.47, 0.25, sz * 0.14))  # noqa: F821
        A.add(sweep([(sx * 0.5, 0.6, 0.06), (sx * 0.56, 0.6, 0.05), (sx * 0.56, 0.6, -0.05), (sx * 0.5, 0.6, -0.06)], 0.008, 6), "steel")  # noqa: F821
    A.add(box(0.99, 0.01, 0.31), "#1d1a18", M(0, 0.5, 0))  # noqa: F821
    rnd = random.Random(3)  # noqa: F821
    for k in range(46):  # charcoal, some of it glowing
        A.add(box(0.05, 0.035, 0.035), rnd.choice(["#24201e", "#3a332f", "#8d8985", "#e2571c", "#f08a30"]), M(rnd.uniform(-0.46, 0.46), 0.525 + rnd.uniform(0, 0.03), rnd.uniform(-0.12, 0.12), rnd.random(), rnd.random() * 3, rnd.random()))  # noqa: F821
    for k in range(26):  # the grate
        A.add(cyl(0.003, 0.003, 0.34, 4), "steel", M(-0.475 + k * 0.038, 0.66, 0, pi / 2, 0, 0))  # noqa: F821
    for k in range(7):  # skewers: pieces of meat on a stick
        x = -0.43 + k * 0.075
        A.add(cyl(0.003, 0.003, 0.4, 4), "bamboo", M(x, 0.682, 0.03, pi / 2, 0, 0))  # noqa: F821
        for q in range(5):
            A.add(sphere(0.02, 7, 5), ["#8a4526", "#a4562e", "#6e351d"][(k + q) % 3], M(x, 0.682, -0.11 + q * 0.045, 0, 0, 0.3 * q, 1.15, 0.75, 1.2), rough=0.3)  # noqa: F821
    for x in (0.2, 0.39):  # bánh tráng nướng: the sheet, egg, spring onion, sausage
        A.add(cyl(0.095, 0.095, 0.004, 20), "#e6d3a0", M(x, 0.668, 0))  # noqa: F821
        A.add(cyl(0.08, 0.08, 0.004, 20), "#e8b23c", M(x, 0.671, 0), rough=0.35)  # noqa: F821
        for q in range(12):
            A.add(box(0.014, 0.004, 0.01), "#4f9a3c" if q % 3 else "#c44a34", M(x + 0.02 * sqrt(q) * sin(q * 2.4), 0.675, 0.02 * sqrt(q) * cos(q * 2.4), 0, q, 0))  # noqa: F821
    low_table(A, M(-0.85, 0, 0.1), W_=0.45, L_=0.4, H=0.42)  # noqa: F821
    A.add_trim(box(0.36, 0.014, 0.26), "#ffffff", {"band": "inox", "sheet": "modern"}, M(-0.85, 0.428, 0.1), bev=0.004)  # noqa: F821
    for k in range(6):
        A.add(cyl(0.003, 0.003, 0.3, 4), "bamboo", M(-0.97 + 0.046 * k, 0.45, 0.12, pi / 2, 0, 0))  # noqa: F821
        for q in range(4):
            A.add(sphere(0.019, 7, 5), "#c0705a" if q % 2 else "#d8a08a", M(-0.97 + 0.046 * k, 0.45, 0.03 + q * 0.045, 0, 0, 0, 1.1, 0.8, 1.2), rough=0.3)  # noqa: F821
    stool(A, M(0.05, 0, -0.6))  # noqa: F821
    stool(A, M(-0.35, 0, 0.62, 0, 0.3, 0))  # noqa: F821
    _, hands = st_fig(A, M(0.05, 0, -0.6), "sit", arms=((1.25, 0.1), (1.6, -0.1)), hat="cap")  # noqa: F821
    A.add(cyl(0.16, 0.16, 0.01, 10), "bamboo", hands[1] @ M(0, -0.14, 0, 0, 0, pi / 2))  # noqa: F821

st_life("stall_grill", "stall", ST_ALL, ST_CITY, [17, 23], 0.1)


@asset("stall_coffee", ST_PACK, wear=0.3, note="cà phê vỉa hè: a low table with glasses under dripping phin filters, condensed milk can, red tea "  # noqa: F821
       "jug, sidewalk chalkboard, three stools and a seated customer, ~1.4 m; paint A = table and stools, B = customer's shirt")
def stall_coffee(A):
    st_table_fold(A, M(-0.1, 0, 0.1), 0.62, 0.46, 0.46)  # noqa: F821
    st_iced(A, M(-0.27, 0.46, 0.17))  # noqa: F821
    st_phin(A, M(-0.08, 0.46, 0.12))  # noqa: F821
    st_phin(A, M(-0.19, 0.46, 0.0))  # noqa: F821
    st_kettle(A, M(0.08, 0.46, 0.13))  # noqa: F821
    A.add(cyl(0.037, 0.037, 0.08, 14), "#e8e2d2", M(0.07, 0.5, -0.03), rough=0.35)  # noqa: F821  (condensed milk)
    A.add(cyl(0.0375, 0.0375, 0.035, 14), "#2f6db5", M(0.07, 0.5, -0.03), rough=0.35)  # noqa: F821
    st_trolley(A, M(0.46, 0, -0.18), 0.4, 0.36, 0.6)  # noqa: F821
    st_thermos(A, M(0.55, 0.622, -0.26))  # noqa: F821
    for x, z, c, l in ((0.33, -0.27, "#6b4122", "#b8322a"), (0.44, -0.28, "#3a2114", "#3f7a3a")):  # noqa: E741
        st_jar(A, M(x, 0.622, z), c, 0.05, 0.13, l)  # noqa: F821
    for k in range(5):
        A.add(lathe([(0.024, 0), (0.026, 0.004), (0.031, 0.09), (0.028, 0.09), (0.024, 0.008)], 12), ST_GLASS, M(0.33 + 0.07 * (k % 3), 0.622, -0.14 + 0.075 * (k // 3)), rough=0.06)  # noqa: F821
    for x, z, r in ((-0.52, 0.12, 0.2), (-0.12, 0.52, 0.1), (0.28, 0.5, -0.3)):
        stool(A, M(x, 0, z, 0, r, 0), H=0.24)  # noqa: F821
    stool(A, M(-0.1, 0, -0.42), H=0.24)  # noqa: F821
    st_fig(A, M(-0.05, 0, -0.42) @ M(0, -0.11, 0), "sit", arms=((1.25, 0.0), (0.7, 0.3)))  # noqa: F821

st_life("stall_coffee", "stall", ST_ALL, ST_CITY, [6, 11], 0.18, group=(1, 3))


@asset("o_du_via_he", ST_PACK, wear=0.2, note="ô dù vỉa hè: heavy-base sidewalk market/café parasol umbrella with steel mast, ribs & scalloped canopy; paint A = canopy")  # noqa: F821
def o_du_via_he(A):
    A.add(cyl(0.22, 0.25, 0.10, 12), "concrete", M(0, 0.05, 0))  # noqa: F821
    A.add(cyl(0.032, 0.038, 0.22, 8), "steel_dark", M(0, 0.18, 0))  # noqa: F821
    A.add(cyl(0.022, 0.024, 2.35, 8), "alu", M(0, 1.25, 0))  # noqa: F821
    # 8-rib octagonal umbrella canopy (paint A) + scalloped valance
    A.add(cone(1.22, 0.48, 8), "fabric", M(0, 2.32, 0), tint=1)  # noqa: F821
    for k in range(8):
        ang = k * pi / 4
        A.add(sweep([(0, 2.18, 0), (sin(ang) * 1.18, 2.08, cos(ang) * 1.18)], 0.010, 4), "steel_dark")  # noqa: F821
        ang2 = (k + 0.5) * pi / 4
        A.add(box(0.92, 0.16, 0.015), "fabric", M(sin(ang2) * 1.12, 2.01, cos(ang2) * 1.12, 0, ang2, 0), tint=1)  # noqa: F821
    A.add(cyl(0.04, 0.02, 0.08, 8), "steel_dark", M(0, 2.58, 0))  # noqa: F821


st_life("o_du_via_he", "prop", ST_ALL, ST_CITY, [6, 22], 0.12, paints=[["#2f6db5", "#2f6db5"], ["#c8302a", "#c8302a"], ["#2f8a5a", "#2f8a5a"], ["#e8b020", "#e8b020"]])


@asset("ban_tho_ong_dia", ST_PACK, wear=0.15, note="bàn thờ ông Địa: miniature threshold floor shrine in timber, gilt trim, glazed incense bowl & offering tray")  # noqa: F821
def ban_tho_ong_dia(A):
    A.add_trim(box(0.56, 0.06, 0.46), "#d8b494", {"band": "go_lim", "sheet": "heritage"}, M(0, 0.03, 0), bev=0.008)  # noqa: F821
    A.add_trim(box(0.50, 0.58, 0.05), "#d8b494", {"band": "go_lim", "sheet": "heritage"}, M(0, 0.35, -0.19), bev=0.006)  # noqa: F821
    for sx in (-1, 1):
        A.add_trim(box(0.05, 0.58, 0.40), "#d8b494", {"band": "go_lim", "sheet": "heritage"}, M(sx * 0.23, 0.35, -0.01), bev=0.006)  # noqa: F821
    A.add_trim(box(0.58, 0.08, 0.48), "#ffffff", {"band": "son_thep_frieze", "sheet": "heritage"}, M(0, 0.66, -0.01), bev=0.01)  # noqa: F821
    A.add(box(0.38, 0.42, 0.02), "wood_lacquer_red", M(0, 0.34, -0.16))  # noqa: F821
    # Two miniature ceramic figures + incense bowl + offering plate
    for sx in (-0.11, 0.11):
        A.add(capsule(0.042, 0.10, 6, 3), "ceramic_glaze", M(sx, 0.14, -0.07))  # noqa: F821
        A.add(sphere(0.032, 6, 4), SKIN, M(sx, 0.22, -0.07))  # noqa: F821
    A.add(cyl(0.055, 0.045, 0.06, 10), "ceramic_glaze", M(0, 0.09, 0.08))  # noqa: F821
    for k in range(3):
        A.add(cyl(0.003, 0.003, 0.14, 4), "sign_red", M(-0.015 + k * 0.015, 0.16, 0.08))  # noqa: F821
    A.add(cyl(0.075, 0.05, 0.02, 10), "gold_leaf", M(0.14, 0.07, 0.12))  # noqa: F821
    for sx in (-0.21, 0.21):
        A.add(sphere(0.025, 6, 4), "lens_red", M(sx, 0.56, 0.16))  # noqa: F821


st_life("ban_tho_ong_dia", "prop", ST_ALL, ST_CITY, None, 0.15, paints=[["#8e1f17", "#8e1f17"]])


# ======================================================== trades =======================================================
@asset("cart_flowers", ST_PACK, note="xe hoa Hà Nội: a bicycle with a rack and side baskets loaded with bunches of "  # noqa: F821
       "flowers, the seller in a nón lá at the handlebar, ~1.8 m; paint A = bicycle frame, B = seller")
def cart_flowers(A):
    for z in (0.55, -0.52):
        st_ring(A, M(0, 0.335, z), 0.335, 0.045, "tyre", 10)  # noqa: F821
    for a, b in [((0, 0.335, -0.52), (0, 0.85, -0.12)), ((0, 0.85, -0.12), (0, 0.9, 0.38)), ((0, 0.4, -0.05), (0, 0.85, -0.12)),
                 ((0, 0.4, -0.05), (0, 0.88, 0.4)), ((0, 0.9, 0.38), (0, 0.335, 0.55))]:
        A.add(sweep([a, b], 0.025, 4), "paint", tint=1)  # noqa: F821
    A.add(box(0.5, 0.03, 0.03), DARK, M(0, 1.02, 0.4))  # noqa: F821
    A.add(box(0.15, 0.06, 0.24), DARK, M(0, 0.95, -0.15))  # noqa: F821
    A.add(box(0.95, 0.04, 0.45), "bamboo", M(0, 0.82, -0.55))  # noqa: F821
    for sx in (1, -1):
        A.add(box(0.28, 0.38, 0.45), "rattan", M(sx * 0.36, 0.62, -0.55))  # noqa: F821
    A.add(box(0.3, 0.2, 0.25), "rattan", M(0, 0.95, 0.55))  # noqa: F821
    rnd = random.Random(9)  # noqa: F821
    cols = [["#d8304a", "#e8506a"], ["#f2d040", "#e8b020"], ["#f4f2ee", "#e8e4dc"], ["#e86aa0", "#c84a8a"], ["#a05ad0", "#8040b0"]]
    for i, (x, z, ry) in enumerate([(-0.4, -0.65, -0.3), (-0.35, -0.42, -0.2), (0.38, -0.62, 0.3), (0.4, -0.42, 0.25), (-0.12, -0.6, -0.1),
                                    (0.12, -0.5, 0.1), (0, 0.55, 0)]):
        st_bunch(A, M(x, 0.7 if abs(x) > 0.2 else 0.84, z, 0, 0, -ry * 1.2), cols[i % 5], rnd, 5, 0.45 if abs(x) > 0.2 else 0.35)  # noqa: F821
    st_fig(A, M(-0.5, 0, 0.25, 0, 0.25, 0), arms=((0.95, -0.3), (0.5, 0.15)), skirt=True, hat="nonla", hair="bun")  # noqa: F821


st_life("cart_flowers", "stall", ["red_river"], ["city", "town"], [6, 12], 0.12)


@asset("stand_lottery", ST_PACK, note="bán vé số: a lottery seller's board on a folding stand with rows of tickets, the "  # noqa: F821
       "seller on a low stool holding a fan of tickets, ~1.2 m; paint A = stool, B = seller")
def stand_lottery(A):
    for sx in (1, -1):
        A.add(box(0.03, 1.15, 0.03), "wood_dark", M(sx * 0.22, 0.56, 0.12, 0.12, 0, 0))  # noqa: F821
    A.add(box(0.03, 1.0, 0.03), "wood_dark", M(0, 0.48, -0.1, -0.25, 0, 0))  # noqa: F821
    bd = M(0, 0.85, 0.12, -0.25, 0, 0)  # noqa: F821
    A.add(box(0.55, 0.7, 0.02), "wood", bd)  # noqa: F821
    cols = ["#f4d8d8", "#d8e8f4", "#f4ecc8", "#d8f0d8", "#f0d8f0"]
    for r in range(5):
        for c in range(4):
            A.add(box(0.11, 0.11, 0.008), cols[(r + c * 2) % 5], bd @ M(-0.195 + 0.13 * c, 0.27 - 0.135 * r, 0.014), rough=0.46)  # noqa: F821
    st_stool(A, M(-0.55, 0, -0.1))  # noqa: F821
    _, hands = st_fig(A, M(-0.55, 0, -0.1, 0, 0.3, 0), "sit", hair="bun", hat="nonla", arms=((1.0, 0.1), (0.4, 0.2)))  # noqa: F821
    A.add(box(0.12, 0.012, 0.1), "#f4ecc8", hands[0] @ M(0, -0.05, 0.02), rough=0.46)  # noqa: F821
    A.add(box(0.2, 0.25, 0.08), "#6a4a3a", M(-0.83, 0.62, -0.1), rough=0.68)  # noqa: F821  a shoulder bag at the hip


st_life("stand_lottery", "stall", ["south_east", "mekong", "central_coast", "highlands"], ST_CITY, [7, 19], 0.1)


@asset("barber_sidewalk", ST_PACK, note="cắt tóc vỉa hè: a mirror and a small shelf on a wooden frame under a parasol, one old "  # noqa: F821
       "chair, a customer under a white cape, the barber cutting with scissors, ~2.4 m; paint A = chair, B = barber")
def barber_sidewalk(A):
    sub = Asset("_", "_")  # noqa: F821
    st_barber(sub)
    _graft(A, sub, M(0, 0, 0, 0, pi / 2, 0))  # noqa: F821


def st_barber(A):
    st_parasol(A, M(0.75, 0, -0.35), 1.1, 2.25)  # noqa: F821
    for sx in (1, -1):  # a folding frame with the mirror and the shelf of tools
        st_wood(A, 0.035, 1.62, 0.035, M(sx * 0.27, 0.8, -0.5, -0.06), "#8d6c4e")  # noqa: F821
        st_wood(A, 0.03, 1.5, 0.03, M(sx * 0.27, 0.74, -0.72, 0.13), "#8d6c4e")  # noqa: F821
    st_wood(A, 0.5, 0.6, 0.024, M(0, 1.25, -0.5, -0.06), "#a67c58")  # noqa: F821
    A.add(box(0.43, 0.53, 0.008), "#cfdde2", M(0, 1.25, -0.485, -0.06), rough=0.03, metal=0.9)  # noqa: F821
    st_wood(A, 0.58, 0.022, 0.2, M(0, 0.86, -0.4))  # noqa: F821
    for k, c in enumerate(("#3a6ab0", "#f2f2ee", "#c0392b", "#d8c23a")):
        A.add(lathe([(0.022, 0), (0.024, 0.005), (0.024, 0.1), (0.01, 0.12), (0.01, 0.15), (0, 0.15)], 10), c, M(-0.2 + 0.07 * k, 0.871, -0.42), rough=0.3)  # noqa: F821
    A.add(cyl(0.03, 0.028, 0.09, 12), "steel", M(0.13, 0.916, -0.4))  # noqa: F821
    for k in range(4):
        A.add(box(0.012, 0.15, 0.004), ["#1c1c1e", "#7a2f1c", "steel", "#e8e4da"][k], M(0.12 + 0.012 * k, 0.98, -0.4, 0.1 * k, k, 0.1))  # noqa: F821
    for sx in (1, -1):  # the chair: bent steel tube, padded vinyl seat, back and arms
        A.add(sweep([(sx * 0.24, 0.02, 0.44), (sx * 0.24, 0.02, 0.0), (sx * 0.24, 0.42, 0.02), (sx * 0.24, 0.44, 0.38), (sx * 0.23, 0.95, 0.5)], 0.013, 7), "chrome")  # noqa: F821
        A.add(sweep([(sx * 0.26, 0.42, 0.04), (sx * 0.27, 0.63, 0.02), (sx * 0.27, 0.65, 0.38)], 0.011, 6), "chrome")  # noqa: F821
        A.add(box(0.05, 0.035, 0.3), "vinyl", M(sx * 0.27, 0.67, 0.2), bev=0.012)  # noqa: F821
    A.add(box(0.46, 0.08, 0.44), "paint_matte", M(0, 0.47, 0.2), tint=1, bev=0.025)  # noqa: F821
    A.add(box(0.44, 0.42, 0.06), "paint_matte", M(0, 0.77, 0.45, -0.18), tint=1, bev=0.022)  # noqa: F821
    torso, _ = st_fig(A, M(0, 0, 0.3, 0, pi, 0), "chair", top="#d8d6d0", tt=0, arms=((0.3, 0.05), (0.3, 0.05)))  # noqa: F821
    A.add(cone(0.42, 0.75, 10), "#f6f6f2", torso @ M(0, -0.05, 0))  # noqa: F821
    _, hands = st_fig(A, M(0.12, 0, 1.0, 0, pi, 0), arms=((1.55, -0.05), (1.4, 0.1)), stoop=0.1)  # noqa: F821
    A.add(box(0.03, 0.12, 0.015), "steel", hands[0] @ M(0, -0.08, 0))  # noqa: F821


st_life("barber_sidewalk", "stall", ST_ALL, ["city", "town"], [7, 17], 0.06)


@asset("shoeshine_kit", ST_PACK, note="đánh giày: a shoe-shine boy on a low stool with his wooden box (foot rest on top, "  # noqa: F821
       "tins and brushes), a customer's shoe in hand and a pair waiting, ~0.8 m; paint A = stool, B = boy's shirt")
def shoeshine_kit(A):
    A.add(box(0.42, 0.24, 0.26), "wood", M(0, 0.12, 0.25))  # noqa: F821
    A.add(box(0.12, 0.08, 0.26), "wood_dark", M(0, 0.28, 0.25, 0, 0, 0.0) @ M(0, 0, 0, 0.3, 0, 0))  # noqa: F821
    A.add(box(0.03, 0.18, 0.03), "wood_dark", M(-0.19, 0.33, 0.25))  # noqa: F821
    for x, c in ((0.13, "#2a2622"), (-0.12, "#6a3a1e")):
        A.add(cyl(0.04, 0.04, 0.03, 8), c, M(x, 0.255, 0.18), rough=0.30, metal=0.65)  # noqa: F821 polish tins
    A.add(box(0.12, 0.04, 0.05), "#b8925a", M(0.12, 0.26, 0.34), rough=0.68)  # noqa: F821
    for x in (-0.08, 0.08):
        A.add(capsule(0.045, 0.16, 6, 2), "#2a1a12", M(0.45 + x, 0.05, 0.4, pi / 2, 0, 0, 1, 1, 0.7), rough=0.22)  # noqa: F821
    st_stool(A, M(0, 0, -0.2), H=0.2)  # noqa: F821
    _, hands = st_fig(A, M(0, -0.06, -0.2), "sit", s=0.8, arms=((1.1, -0.1), (1.0, -0.1)))  # noqa: F821
    A.add(capsule(0.05, 0.16, 6, 2), "#2a1a12", hands[0] @ M(-0.05, -0.05, 0, 0, 0, pi / 2, 1, 1, 0.75), rough=0.22)  # noqa: F821
    A.add(box(0.1, 0.04, 0.05), "#b8925a", hands[1] @ M(0, -0.03, 0), rough=0.68)  # noqa: F821


st_life("shoeshine_kit", "stall", ST_ALL, ["city"], [7, 22], 0.04)


@asset("speaker_karaoke", ST_PACK, note="loa kéo karaoke: a trolley speaker with a lit woofer ring and LED strips, a "  # noqa: F821
       "singer with a microphone, a stool with drinks, ~1.6 m; paint A = stool, B = singer's shirt")
def speaker_karaoke(A):
    sp = M(0.45, 0, -0.05)  # noqa: F821
    A.add(box(0.48, 0.8, 0.4), "plastic_black", sp @ M(0, 0.46, 0))  # noqa: F821
    for sx in (1, -1):
        A.add(cyl(0.05, 0.05, 0.04, 8), "rubber", sp @ M(sx * 0.2, 0.05, -0.15, 0, 0, pi / 2))  # noqa: F821
        A.add(cyl(0.012, 0.012, 0.5, 4), "alu", sp @ M(sx * 0.16, 1.1, -0.15))  # noqa: F821
        A.add(box(0.02, 0.7, 0.012), "#30c8f0", sp @ M(sx * 0.22, 0.46, 0.2))  # noqa: F821
    A.add(box(0.34, 0.03, 0.03), "alu", sp @ M(0, 1.35, -0.15))  # noqa: F821
    A.add(cyl(0.2, 0.2, 0.012, 14), "#e040c0", sp @ M(0, 0.36, 0.2, pi / 2, 0, 0))  # noqa: F821
    A.add(cyl(0.17, 0.17, 0.02, 14), "#3a3d42", sp @ M(0, 0.36, 0.205, pi / 2, 0, 0))  # noqa: F821
    A.add(cyl(0.06, 0.06, 0.02, 8), "#3a3d42", sp @ M(0, 0.7, 0.205, pi / 2, 0, 0))  # noqa: F821
    A.add(cyl(0.075, 0.075, 0.01, 8), "#40e080", sp @ M(0, 0.7, 0.2, pi / 2, 0, 0))  # noqa: F821
    _, hands = st_fig(A, M(-0.3, 0, 0.15, 0, 0.3, 0), arms=((2.45, 0.25), (0.5, 0.6)), hair="long", hc="#3a2418")  # noqa: F821
    A.add(cyl(0.018, 0.012, 0.18, 6), "plastic_black", hands[0] @ M(0, -0.06, 0.02, 0, 0, 0))  # noqa: F821
    A.add(sphere(0.035, 6, 4), "steel", hands[0] @ M(0, -0.16, 0.02))  # noqa: F821
    st_stool(A, M(-0.4, 0, -0.6))  # noqa: F821
    for x in (-0.06, 0.06):
        A.add(cyl(0.032, 0.032, 0.12, 6), "#2a7a3a" if x < 0 else "#c8a030", M(-0.4 + x, 0.325, -0.6))  # noqa: F821


st_life("speaker_karaoke", "stall", ST_ALL, ["city", "town", "village"], [17, 23], 0.06)


@asset("moto_parking_row", ST_PACK, note="bãi giữ xe: a row of six parked motorbikes in mixed paints under a tarp on "  # noqa: F821
       "four poles, the attendant on a stool with a ticket pad, ~5.4 x 2.4 m; paint A = tarp, B = attendant")
def moto_parking_row(A):
    rnd = random.Random(6)  # noqa: F821
    for i, (col, scooter) in enumerate(ST_BIKES):
        st_moto(A, M(-1.9 + 0.76 * i, 0, 0, 0, pi + rnd.uniform(-0.1, 0.1), 0), col, scooter)  # noqa: F821
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(cyl(0.025, 0.025, 2.3 if sz < 0 else 2.0, 5), "galv", M(sx * 2.4, 1.15 if sz < 0 else 1.0, sz * 1.05))  # noqa: F821
    A.add(box(5.0, 0.02, 2.4), "canvas", M(0, 2.17, 0, -0.13, 0, 0), tint=1)  # noqa: F821
    st_stool(A, M(2.75, 0, 0.9))  # noqa: F821
    _, hands = st_fig(A, M(2.75, 0, 0.9, 0, -0.6, 0), "sit", hat="cap", arms=((0.9, 0.1), (0.9, 0.1)))  # noqa: F821
    A.add(box(0.1, 0.012, 0.14), "#f4ecc8", hands[0] @ M(0.05, -0.03, 0.03))  # noqa: F821


st_life("moto_parking_row", "stall", ST_ALL, ["city", "town", "market"], [6, 23], 0.1, paints=[["#2f6db5", "#3f6f9a"], ["#e8e4d8", "#c8584a"], ["#e8902a", "#2f4f6a"]])


@asset("repair_bike", ST_PACK, note="sửa xe / vá xe: a sidewalk repair spot: a motorbike on its stand, a tyre leaning "  # noqa: F821
       "(the vá xe sign), a foot pump, an open toolbox, a basin of water, the mechanic squatting at the rear wheel, ~2.4 m; "
       "paint A = toolbox, B = mechanic")
def repair_bike(A):
    st_moto(A, M(0.25, 0, -0.1, 0, pi / 2, 0), "#6e1f2b")  # noqa: F821
    st_ring(A, M(-1.15, 0.3, -0.35, -0.2, 0.3, 0), 0.3, 0.08)  # noqa: F821
    st_ring(A, M(-1.15, 0.03, 0.25, 0, 0, pi / 2), 0.3, 0.08)  # noqa: F821
    A.add(cyl(0.03, 0.03, 0.6, 6), "plastic_red", M(0.95, 0.32, 0.65))  # noqa: F821
    A.add(box(0.2, 0.02, 0.1), "steel_dark", M(0.95, 0.01, 0.65))  # noqa: F821
    A.add(box(0.22, 0.03, 0.03), "plastic_black", M(0.95, 0.63, 0.65))  # noqa: F821
    A.add(box(0.45, 0.18, 0.25), "paint", M(0.2, 0.09, 0.75), tint=1)  # noqa: F821
    for k in range(4):
        A.add(box(0.03, 0.03, 0.2), "steel", M(0.05 + 0.1 * k, 0.2, 0.75, 0, 0.3 * k, 0))  # noqa: F821
    A.add(cyl(0.2, 0.17, 0.12, 10), "plastic_blue", M(-0.55, 0.06, 0.75))  # noqa: F821
    A.add(cyl(0.19, 0.19, 0.01, 10), "water", M(-0.55, 0.11, 0.75))  # noqa: F821
    st_fig(A, M(-0.4, 0, 0.62, 0, pi, 0), "squat", top="#3a4a5a", arms=((1.2, 0.05), (1.0, 0.15)), stoop=0.25, hat="cap")  # noqa: F821


st_life("repair_bike", "stall", ST_ALL, ["city", "town", "highway"], [6, 20], 0.08)


@asset("xeom_queue", ST_PACK, note="xe ôm: three motorbike-taxi drivers waiting at a corner, two astride their bikes, one "  # noqa: F821
       "sitting sideways, ~2.4 m; paint B = drivers' shirts (no paint A)")
def xeom_queue(A):
    for i, (x, z, ry, b) in enumerate([(-0.85, 0.1, 0.35, ST_BIKES[0]), (0, -0.1, 0.0, ST_BIKES[1]), (0.85, 0.1, -0.35, ST_BIKES[3])]):
        sub = Asset("_", "_")  # noqa: F821
        st_moto(sub, M(), *b)  # noqa: F821
        if i < 2:  # astride, hands on the bars
            mh_rider(sub, -0.26, 0.68, helmet=("#c0392b", "#3f7a3a")[i], reach=0.66, bar_y=0.98,  # noqa: F821
                     lean=0.14 * (1 - i), hat="helmet", t_shirt=2, shirt=W, mask=False, target_tris=300)  # noqa: F821
        else:
            rsub = Asset("_", "_")  # noqa: F821
            mh_rider(rsub, 0.0, 0.68, helmet="#3f7a3a", reach=0.35, bar_y=0.90, lean=0.05,  # noqa: F821
                     hat="helmet", t_shirt=2, shirt=W, foot_y=0.06, foot_z=0.36, mask=False, target_tris=300)  # noqa: F821
            _graft(sub, rsub, M(0, 0, -0.28, 0, pi / 2, 0))  # noqa: F821
        _graft(A, sub, M(x, 0, z, 0, ry, 0))  # noqa: F821


st_life("xeom_queue", "stall", ST_ALL, ["city", "town", "market"], [6, 22], 0.06, group=(1, 3))


@asset("stall_tet_flowers", ST_PACK, note="chợ hoa Tết: a stall of potted yellow chrysanthemums, kumquat trees hung "  # noqa: F821
       "with fruit, a peach-blossom branch in a tall pot, the seller beside them, ~2.4 m; paint A = pots, B = seller")
def stall_tet_flowers(A):
    rnd = random.Random(12)  # noqa: F821
    pot = [(0.0, 0), (0.12, 0), (0.165, 0.22), (0.18, 0.22), (0.18, 0.25), (0.16, 0.25), (0.15, 0.225), (0, 0.225)]
    for i in range(4):  # cúc mâm xôi: a dense dome of small flowers over leaves
        x = -0.9 + 0.5 * i
        A.add(lathe(pot, 18), "terracotta", M(x, 0, 0.55), tint=1)  # noqa: F821
        A.add(sphere(0.225, 14, 7, y0=-0.35), "#5f8436", M(x, 0.36, 0.55), rough=0.7)  # noqa: F821
        for k in range(44):  # (sunflower spacing over the dome)
            u = 1 - 1.25 * (k + 0.5) / 44
            r, a = sqrt(max(0, 1 - u * u)), k * 2.39996  # noqa: F821
            A.add(sphere(0.042, 5, 2), rnd.choice(["#f2c41e", "#eab012", "#f7d548"] if i % 2 else ["#e9a615", "#f0b92a", "#d8920f"]), M(x + 0.232 * r * sin(a), 0.36 + 0.232 * u, 0.55 + 0.232 * r * cos(a), 0, 0, 0, 1, 0.8, 1), rough=0.6)  # noqa: F821
    for x in (-0.6, 0.35):  # quất: a glazed pot, a cone of leaves, fruit all over it
        A.add(lathe([(q * 1.35, y * 1.35) for q, y in pot], 18), "ceramic_glaze", M(x, 0, -0.1))  # noqa: F821
        A.add(sweep([(x, 0.28, -0.1), (x + 0.02, 0.6, -0.1), (x, 1.2, -0.1)], [0.026, 0.02, 0.006], 7), "wood_dark")  # noqa: F821
        for k in range(130):
            t = rnd.random() ** 0.75
            a, R = k * 2.39996, (0.40 * (1 - t) + 0.05) * rnd.uniform(0.75, 1.0)
            A.add(sphere(0.066, 4, 2), rnd.choice(["#2f6a28", "#3f7d32", "#4f8f3c", "#285c24"]), M(x + R * sin(a), 0.52 + 0.88 * t, -0.1 + R * cos(a), rnd.uniform(-0.8, 0.8), a, rnd.uniform(-0.5, 0.5), 0.62, 0.14, 1.25), rough=0.45)  # noqa: F821
        for k in range(30):
            t = (k + 0.5) / 30
            a, R = k * 2.39996, 0.42 * (1 - t) + 0.055
            A.add(sphere(0.028, 6, 3), "#f0881a" if k % 5 else "#d8a52a", M(x + R * sin(a), 0.5 + 0.88 * t, -0.1 + R * cos(a)), rough=0.3)  # noqa: F821
    A.add(lathe([(0, 0), (0.12, 0), (0.19, 0.16), (0.18, 0.32), (0.12, 0.42), (0.14, 0.47), (0.12, 0.47), (0.1, 0.42), (0, 0.42)], 20), "ceramic_glaze", M(1.05, 0, -0.2))  # noqa: F821
    for k in range(9):  # đào: forked twigs set with blossom
        a = k * 2.39996
        q = 0.22 + 0.05 * (k % 3)
        P = [(1.05, 0.4, -0.2), (1.05 + 0.4 * q * sin(a), 0.85, -0.2 + 0.4 * q * cos(a)), (1.05 + 1.3 * q * sin(a), 1.3 + 0.05 * (k % 4), -0.2 + 1.3 * q * cos(a)), (1.05 + 1.9 * q * sin(a + 0.25), 1.75 + 0.06 * (k % 3), -0.2 + 1.9 * q * cos(a + 0.25))]
        A.add(sweep(P, [0.02, 0.014, 0.008, 0.003], 5), "#4a3428", rough=0.75)  # noqa: F821
        for j in range(14):
            t = 0.9 + 2.1 * (j + rnd.random()) / 14
            n = min(2, int(t))
            f = t - n
            c = [P[n][d] * (1 - f) + P[n + 1][d] * f + rnd.uniform(-0.05, 0.05) for d in range(3)]
            A.add(sphere(0.03, 5, 2), rnd.choice(["#f3a4ba", "#ea7f9e", "#f7c3d0", "#dd5c84"]) if j % 6 else "#7fa648", M(*c, rnd.random() * 3, 0, rnd.random() * 3, 1, 0.55, 1), rough=0.55)  # noqa: F821
    st_fig(A, M(-0.1, 0, -0.75), arms=((0.4, 0.3), (0.9, 0.1)), hat="nonla", hair="bun")  # noqa: F821

st_life("stall_tet_flowers", "stall", ST_ALL, ["city", "town", "market"], [6, 22], 0.2, months=[1, 2])


@asset("vendor_ganh_fruit", ST_PACK, note="gánh trái cây: a woman in a nón lá walking with a shoulder pole, round baskets "  # noqa: F821
       "of pomelos, mangoes and rambutans at both ends, ~1.8 m; paint B = her shirt (no paint A)")
def vendor_ganh_fruit(A):
    st_ganh(A, [["#a8c050", "#e8b030", "#c8302a"], ["#d84a2a", "#9ab040", "#f0c040"]], fruit=True)


@asset("vendor_ganh_flowers", ST_PACK, note="gánh hoa: a woman in a nón lá walking with a shoulder pole, two baskets of "  # noqa: F821
       "upright flower bunches (roses, lilies, sunflowers, daisies), ~1.8 m; paint B = her shirt (no paint A)")
def vendor_ganh_flowers(A):
    st_ganh(A, [["#d8304a", "#f4f2ee", "#f2d040"], ["#e86aa0", "#f2d040", "#a05ad0"]], fruit=False)


def st_ganh(A, cols, fruit):
    X, Y, H = 0.27, 1.24, 0.82
    A.add(sweep([(X, Y - 0.03, -H), (X, Y + 0.02, 0), (X, Y - 0.03, H)], 0.025, 5), "bamboo")  # noqa: F821
    rnd = random.Random(2 if fruit else 7)  # noqa: F821
    for e, sz in enumerate((1, -1)):
        z = sz * (H - 0.06)
        for k in range(3):
            a = k * 2.1
            A.add(sweep([(X, Y - 0.03, z), (X + 0.27 * sin(a), 0.3, z + 0.27 * cos(a))], 0.006, 3), "#6a5a3a")  # noqa: F821
        st_basket(A, M(X, 0.08, z), 0.3, 0.22)  # noqa: F821
        if fruit:
            for i in range(9):
                a, d = rnd.uniform(0, 6.28), rnd.uniform(0, 0.2)
                A.add(sphere(0.07 if i % 3 else 0.1, 5, 3), cols[e][i % 3], M(X + sin(a) * d, 0.32 + 0.06 * (d < 0.1), z + cos(a) * d))  # noqa: F821
        else:
            for i in range(4):
                a = i * 1.6
                st_bunch(A, M(X + 0.12 * sin(a) * (i > 0), 0.15, z + 0.12 * cos(a) * (i > 0), 0.2 * cos(a) * (i > 0), 0, -0.2 * sin(a) * (i > 0)), cols[e], rnd, 4, 0.55)  # noqa: F821
    st_fig(A, M(), arms=((2.75, 0.0), (0.35, 0.2)), hat="nonla", hair="bun", skirt=False)  # noqa: F821


st_life("vendor_ganh_fruit", "people", ST_ALL, ST_MKT, [5, 18], 0.08)
st_life("vendor_ganh_flowers", "people", ["red_river", "central_coast"], ["city", "town", "market"], [5, 12], 0.05)


# ======================================================== craftspeople (N1 sheet kinds) ================================
@asset("artisan_artisan", ST_PACK, note="đan lát: a basket weaver on a low stool shaping a half-made basket, a stack of "  # noqa: F821
       "finished baskets and split bamboo strips, ~2.4 m; paint A = stool, B = weaver")
def artisan_artisan(A):
    st_station(A, "basket_pile", M(0.95, 0, -0.35, 0, 0.4, 0, 0.75))  # noqa: F821
    A.add(lathe([(0, 0), (0.2, 0), (0.27, 0.12), (0.28, 0.16)], 10), "bamboo", M(0, 0.0, 0.42))  # noqa: F821
    for k in range(6):
        A.add(box(0.015, 0.4, 0.01), "bamboo_old", M(0.25 * sin(k * 1.05), 0.25, 0.42 + 0.25 * cos(k * 1.05), 0.35 * cos(k * 1.05), 0, -0.35 * sin(k * 1.05)))  # noqa: F821
    for k in range(5):
        A.add(box(0.035, 0.02, 1.2), "bamboo", M(-0.85 + 0.08 * k, 0.01, 0.2, 0, 0.1 * k, 0))  # noqa: F821
    st_stool(A, M(0, 0, -0.2))  # noqa: F821
    st_fig(A, M(0, 0, -0.2), "sit", hair="bun", arms=((0.9, -0.05), (0.9, -0.05)), stoop=0.25)  # noqa: F821


@asset("artisan_carpenter", ST_PACK, note="thợ mộc: a carpenter in a straw hat planing a board on his bench, planks "  # noqa: F821
       "stacked in front, ~1.8 m; paint B = shirt (no paint A)")
def artisan_carpenter(A):
    st_station(A, "workbench", M(0.1, 0, 0.15, 0, 0, 0, 0.8))  # noqa: F821
    A.add(box(0.12, 0.08, 0.22), "wood_dark", M(-0.05, 0.75, 0.12, 0, 0.2, 0))  # noqa: F821
    st_fig(A, M(-0.05, 0, -0.5), arms=((1.15, -0.05), (1.15, -0.05)), stoop=0.35, hat="straw")  # noqa: F821


@asset("artisan_cook", ST_PACK, note="nấu: a cook stirring a huge wok on a brick firewood stove, steam rising, firewood "  # noqa: F821
       "stacked, ~1.8 m (a village kitchen, a noodle or candy maker); paint B = shirt (no paint A)")
def artisan_cook(A):
    A.add(box(0.9, 0.55, 0.8), "brick", M(0, 0.275, 0.1))  # noqa: F821
    A.add(box(0.3, 0.2, 0.02), "#ff8a2a", M(0, 0.15, 0.51))  # noqa: F821
    A.add(sphere(0.48, 12, 3, y1=0), "steel_dark", M(0, 0.75, 0.1, 0, 0, 0, 1, 0.45, 1))  # noqa: F821
    A.add(cyl(0.44, 0.44, 0.02, 12), "#c8a050", M(0, 0.72, 0.1))  # noqa: F821
    st_puff(A, M(0.1, 0.95, 0.15), 3, 0.13, "#f4f4f2")  # noqa: F821
    for k in range(4):
        A.add(cyl(0.05, 0.05, 0.7, 5), "wood", M(0.8, 0.05 + 0.09 * (k // 2) + 0.0, 0.25 + 0.11 * (k % 2) - 0.05 * (k // 2), 0, 0, 0) @ M(0, 0, 0, pi / 2, 0, 0))  # noqa: F821
    _, hands = st_fig(A, M(-0.8, 0, -0.25, 0, 0.9, 0), arms=((1.4, 0.0), (1.2, -0.25)), stoop=0.2, apron="#e8e4dc")  # noqa: F821
    A.add(cyl(0.018, 0.018, 1.1, 4), "wood", hands[0] @ M(0, -0.2, 0, 0.7, 0, 0))  # noqa: F821


@asset("artisan_incense", ST_PACK, note="làng hương: a woman in a nón lá squatting by a fan of drying red-and-yellow "  # noqa: F821
       "incense sticks, a bundle in her hands, ~2 m; paint B = shirt (no paint A)")
def artisan_incense(A):
    st_station(A, "incense_fan", M(0.25, 0, 0.3, 0, 0, 0, 0.75))  # noqa: F821
    _, hands = st_fig(A, M(-0.9, 0, -0.5, 0, 0.7, 0), "squat", hat="nonla", hair="bun", arms=((1.0, -0.15), (1.0, -0.15)), stoop=0.3)  # noqa: F821
    A.add(cyl(0.05, 0.05, 0.5, 6), "#c4302b", hands[0] @ M(0.13, -0.03, 0.05, 0, 0, pi / 2))  # noqa: F821


@asset("artisan_kiln", ST_PACK, note="lò gạch / lò gốm: a small domed brick kiln with a chimney and a glowing mouth, a "  # noqa: F821
       "worker carrying a stack of bricks, ~2.6 m; paint B = shirt (no paint A)")
def artisan_kiln(A):
    st_station(A, "kiln", M(0.45, 0, -0.35, 0, 0, 0, 0.62))  # noqa: F821
    _, hands = st_fig(A, M(-1.0, 0, 0.55, 0, 0.9, 0), arms=((1.25, -0.1), (1.25, -0.1)), stoop=0.1, hat="nonla")  # noqa: F821
    A.add(box(0.34, 0.24, 0.2), "#c9622e", hands[0] @ M(0.26, 0.05, 0.08))  # noqa: F821


@asset("artisan_loom", ST_PACK, note="dệt: a weaver on a bench at a wooden loom with a half-woven red cloth, seen from "  # noqa: F821
       "behind over the cloth beam, ~2 m; paint B = shirt (no paint A)")
def artisan_loom(A):
    st_station(A, "loom", M(0, 0, -0.3, 0, 0, 0, 0.85))  # noqa: F821
    A.add(box(0.7, 0.42, 0.3), "wood", M(0, 0.21, 0.98))  # noqa: F821
    st_fig(A, M(0, -0.06, 0.95, 0, pi, 0), "chair", hair="bun", arms=((1.45, -0.05), (1.45, -0.05)), stoop=0.15)  # noqa: F821


@asset("artisan_potter", ST_PACK, note="làng gốm: a potter on a low stool throwing a pot on a kick wheel, finished pots "  # noqa: F821
       "and a lump of clay around, ~2 m; paint B = shirt (no paint A)")
def artisan_potter(A):
    A.add(cyl(0.22, 0.28, 0.24, 10), "wood_dark", M(0, 0.12, 0.1))  # noqa: F821
    A.add(cyl(0.3, 0.3, 0.04, 12), "wood", M(0, 0.26, 0.1))  # noqa: F821
    st_pot(A, M(0, 0.28, 0.1), 0.14, 0.26, "#b86a44")  # noqa: F821
    for x, z, s in ((-0.85, 0.3, 1.0), (-0.75, -0.3, 1.3), (0.8, 0.25, 1.15), (0.75, -0.35, 0.9), (-1.1, 0.0, 1.5)):
        st_pot(A, M(x, 0, z, 0, 0, 0, s), 0.14, 0.28, "terracotta" if s > 1 else "ceramic_glaze")  # noqa: F821
    A.add(blob(0.22, 6, 4), "#8a5a3a", M(0.65, 0.1, 0.75, 0, 0, 0, 1, 0.55, 1))  # noqa: F821
    st_stool(A, M(0, 0, -0.45), "wood_dark", 0, 0.3)  # noqa: F821
    st_fig(A, M(0, 0.03, -0.45), "sit", arms=((1.05, -0.12), (1.05, -0.12)), stoop=0.3, apron="#8a6a50")  # noqa: F821


@asset("artisan_smith", ST_PACK, note="lò rèn: a smith swinging a hammer over a hot bar on the anvil, the glowing forge "  # noqa: F821
       "beside, ~2.4 m; paint B = shirt (no paint A)")
def artisan_smith(A):
    st_station(A, "anvil", M(0.4, 0, 0.15))  # noqa: F821
    _, hands = st_fig(A, M(0.45, 0, -0.5), arms=((2.7, 0.1), (1.15, -0.15)), stoop=0.1, apron="#4a3426")  # noqa: F821
    A.add(cyl(0.015, 0.015, 0.35, 4), "wood", hands[0] @ M(0, -0.12, 0))  # noqa: F821
    A.add(box(0.07, 0.07, 0.15), "steel_dark", hands[0] @ M(0, -0.28, 0))  # noqa: F821
    A.add(box(0.02, 0.02, 0.4), "steel_dark", hands[1] @ M(0, -0.05, 0.15))  # noqa: F821


for st_k in ("artisan", "carpenter", "cook", "incense", "kiln", "loom", "potter", "smith"):
    st_life(f"artisan_{st_k}", "people", {"incense": ["red_river", "central_coast"], "kiln": ["red_river", "mekong", "south_east"],
                                     "potter": ["red_river", "south_east", "central_coast"], "smith": ["red_river", "central_coast"],
                                     "loom": ["red_river", "north_mountains", "central_coast", "highlands"]}.get(st_k),
         ["village"], [7, 17], 0.1, sticker=["n", st_k, 0])


# ======================================================== land and water work ==========================================
@asset("picker_coffee", ST_PACK, note="hái cà phê: a picker in a nón lá with a basket at her hip, reaching into a "  # noqa: F821
       "coffee bush with red cherries, ~1.6 m; paint A = the cherries (red ripe / green), B = her shirt")
def picker_coffee(A):
    st_station(A, "coffee_shrub", M(0.55, 0, 0, 0, 0, 0, 0.72))  # noqa: F821
    torso, _ = st_fig(A, M(-0.25, 0, 0, 0, pi / 2, 0), arms=((1.8, 0.15), (0.6, -0.1)), hat="nonla", hair="bun", stoop=0.1)  # noqa: F821
    st_basket(A, torso @ M(-0.32, -0.42, 0.05), 0.17, 0.22)  # noqa: F821
    A.add(cyl(0.15, 0.15, 0.02, 8), "#a8282a", torso @ M(-0.32, -0.21, 0.05))  # noqa: F821


st_life("picker_coffee", "people", ["highlands"], ["field", "highland"], [6, 17], 0.3, months=[10, 11, 12], group=(1, 4),
     sticker=["r", "picker", 0], paints=[["#c4302b", "#6a8a5a"], ["#d8502a", "#c8584a"], ["#6a9a3a", "#3f6f9a"]])


@asset("picker_tea", ST_PACK, note="hái chè: a picker in a nón lá with a basket on her back between two rows of pruned "  # noqa: F821
       "flat-topped tea bushes (~0.8 m), ~2.4 m; paint B = her shirt (no paint A)")
def picker_tea(A):
    rnd = random.Random(14)  # noqa: F821
    for z in (-0.75, 0.75):
        A.add(box(2.6, 0.12, 0.7), "#6a5236", M(0, 0.06, z))  # noqa: F821
        for i in range(4):
            A.add(blob(0.42, 6, 4), rnd.choice(["#4f8a3c", "#5f9a45", "#558f3e"]), M(-0.95 + 0.63 * i, 0.55, z, 0, rnd.uniform(0, 3), 0, 1, 0.75, 0.95))  # noqa: F821
    torso, _ = st_fig(A, M(0, 0, 0, 0, -pi / 2, 0), arms=((1.35, -0.6), (1.2, -0.5)), hat="nonla", hair="bun", stoop=0.2)  # noqa: F821
    A.add(lathe([(0.12, 0), (0.2, 0.42), (0.21, 0.45)], 8), "rattan", torso @ M(0, -0.22, -0.32))  # noqa: F821


st_life("picker_tea", "people", ["north_mountains", "highlands"], ["field", "highland"], [6, 17], 0.3, months=list(range(3, 11)), group=(1, 5))


@asset("worker_salt", ST_PACK, note="làm muối: a salt worker in a nón lá raking white salt into rows in a shallow pan "  # noqa: F821
       "with clay bunds, a heap of salt, ~3 x 2 m; paint B = shirt (no paint A)")
def worker_salt(A):
    A.add(box(3.0, 0.03, 2.0), "#c8c6be", M(0, 0.015, 0))  # noqa: F821
    for sx in (1, -1):
        A.add(box(3.2, 0.14, 0.12), "#8a7a62", M(0, 0.07, sx * 1.05))  # noqa: F821
        A.add(box(0.12, 0.14, 2.0), "#8a7a62", M(sx * 1.55, 0.07, 0))  # noqa: F821
    for k in range(3):
        A.add(gable(0.3, 2.2, 0.09), "#f6f6f2", M(-0.15, 0.03, -0.6 + 0.45 * k, 0, pi / 2, 0))  # noqa: F821
    A.add(cone(0.4, 0.5, 9), "#fbfbf8", M(1.05, 0.28, 0.55))  # noqa: F821
    _, hands = st_fig(A, M(-0.6, 0.03, 0.55, 0, pi / 2 + 0.3, 0), arms=((0.95, -0.05), (0.75, -0.05)), stoop=0.25, hat="nonla")  # noqa: F821
    m, h = M(-0.6, 0.03, 0.55, 0, pi / 2 + 0.3, 0), hands[0]  # noqa: F821
    tip = m @ M(0.1, 0.05, 1.3)  # noqa: F821  (the rake: from over the shoulder through the hand to the salt)
    P, Q = [tip[i][3] for i in range(3)], [h[i][3] for i in range(3)]
    A.add(sweep([P, Q, [q + (q - p) * 0.45 for p, q in zip(P, Q)]], 0.016, 6), "wood")  # noqa: F821
    A.add(box(0.55, 0.1, 0.03), "wood", tip)  # noqa: F821


st_life("worker_salt", "people", ["mekong", "central_coast", "red_river"], ["coast"], [5, 17], 0.3, months=[1, 2, 3, 4, 5], group=(1, 4), weather="dry")


@asset("beekeeper", ST_PACK, note="nuôi ong: a beekeeper in a veiled hat lifting a honeycomb frame beside three hive "  # noqa: F821
       "boxes on bricks, a smoker at his feet, ~2 m; paint A = hive boxes, B = shirt")
def beekeeper(A):
    for i, (x, z) in enumerate(((-0.8, -0.3), (0.0, -0.45), (0.8, -0.3))):
        A.add(box(0.3, 0.16, 0.45), "brick", M(x, 0.08, z))  # noqa: F821
        A.add(box(0.48, 0.32, 0.38), "paint_matte", M(x, 0.32, z), tint=1)  # noqa: F821
        A.add(box(0.52, 0.05, 0.42), "wood_weathered", M(x, 0.505, z, 0, 0, 0.0 if i != 1 else 0.0))  # noqa: F821
        A.add(box(0.12, 0.02, 0.01), DARK, M(x, 0.2, z + 0.19))  # noqa: F821
    _, hands = st_fig(A, M(0.1, 0, 0.35), arms=((1.3, 0.1), (1.3, 0.1)), hat="veil", top="#f0ece0", tt=0)  # noqa: F821
    A.add(box(0.44, 0.24, 0.03), "#d9a030", M(0.1, 0.95, 0.72))  # noqa: F821
    A.add(box(0.48, 0.03, 0.04), "wood", M(0.1, 1.08, 0.72))  # noqa: F821
    A.add(cyl(0.07, 0.07, 0.2, 8), "steel", M(-0.35, 0.1, 0.55))  # noqa: F821
    A.add(cone(0.07, 0.08, 8), "steel", M(-0.35, 0.24, 0.55))  # noqa: F821


st_life("beekeeper", "people", ["highlands", "north_mountains", "south_east", "red_river"], ["village", "field", "highland"], [7, 16], 0.05,
     paints=[["#f2efe6", "#f0ece0"], ["#e8c860", "#f0ece0"], ["#5f9ac8", "#f0ece0"]])


@asset("kite_flyers", ST_PACK, ao_r=1.0, note="thả diều: a boy and a man flying a diamond kite with a long tail high on its "  # noqa: F821
       "line over a field, the kite ~6 m up; paint A = kite, B = shirts")
def kite_flyers(A):
    _, hands = st_fig(A, M(-0.3, 0, 0, 0, 0.2, 0), s=0.75, arms=((2.2, 0.1), (0.8, 0.2)), hair="short")  # noqa: F821
    st_fig(A, M(0.55, 0, -0.25, 0, -0.2, 0), arms=((0.4, 0.2), (1.6, -0.3)), hat="cap")  # noqa: F821
    h = hands[0]
    p0 = (h[0][3], h[1][3], h[2][3])
    k = (0.8, 6.2, 3.2)
    A.add(sweep([p0, ((p0[0] + k[0]) / 2, (p0[1] + k[1]) / 2 - 0.5, (p0[2] + k[2]) / 2), k], 0.008, 3), "#e8e4dc")  # noqa: F821
    km = M(*k, -0.6, 0, 0)  # noqa: F821
    A.add(loft([[(0, 0.55, 0), (0.4, 0, 0), (0, -0.7, 0), (-0.4, 0, 0)], [(0, 0.55, 0.02), (0.4, 0, 0.02), (0, -0.7, 0.02), (-0.4, 0, 0.02)]]), "paint_matte", km, tint=1)  # noqa: F821
    A.add(box(0.02, 1.25, 0.03), "bamboo", km @ M(0, -0.08, -0.01))  # noqa: F821
    A.add(box(0.8, 0.02, 0.03), "bamboo", km @ M(0, 0, -0.01))  # noqa: F821
    A.add(sweep([(0, -0.7, 0), (0.25, -1.4, 0.2), (-0.1, -2.1, 0.3), (0.2, -2.8, 0.2)], [0.03, 0.03, 0.025, 0.02], 3), "#d8302a", km)  # noqa: F821


st_life("kite_flyers", "people", ST_ALL, ["field", "village", "coast"], [15, 19], 0.05, months=[5, 6, 7, 8], group=(1, 4), weather="dry",
     paints=[["#d8302a", "#3f6f9a"], ["#e8b020", "#c8584a"], ["#2f6db5", "#f2f0e8"]])


@asset("fish_traps", ST_PACK, note="lờ / đó: bamboo fish traps stacked by the water and a fisherman on a low stool "  # noqa: F821
       "mending a net hung on a bamboo pole, ~2.2 m; paint B = shirt (no paint A)")
def fish_traps(A):
    for i, (x, y, z, ry) in enumerate(((0.55, 0.16, 0.45, 0.2), (1.0, 0.16, 0.25, -0.3), (0.78, 0.44, 0.35, 0.0), (1.25, 0.16, -0.25, 0.9))):
        A.add(lathe([(0.0, -0.5), (0.16, -0.38), (0.17, 0.2), (0.1, 0.5), (0.0, 0.52)], 8), "bamboo" if i % 2 else "bamboo_old", M(x, y, z, pi / 2, ry, 0))  # noqa: F821
    A.add(lathe([(0.12, 0), (0.18, 0.15), (0.12, 0.9), (0, 0.95)], 8), "bamboo_old", M(1.35, 0, 0.6))  # noqa: F821
    for x in (-1.1, 0.1):
        A.add(cyl(0.025, 0.03, 1.8, 5), "bamboo", M(x, 0.9, -0.6))  # noqa: F821
    A.add(cyl(0.02, 0.02, 1.35, 5), "bamboo", M(-0.5, 1.75, -0.6, 0, 0, pi / 2))  # noqa: F821
    A.add(loft([[(-1.05, 1.74, -0.6), (0.05, 1.74, -0.6), (0.15, 0.3, -0.45), (-1.15, 0.3, -0.45)],
                [(-1.05, 1.74, -0.58), (0.05, 1.74, -0.58), (0.15, 0.3, -0.43), (-1.15, 0.3, -0.43)]]), "#6a6a52")  # noqa: F821
    A.add(blob(0.3, 6, 3), "#6a6a52", M(-0.5, 0.42, -0.18, 0, 0, 0, 1.3, 0.35, 0.9))  # noqa: F821
    st_stool(A, M(-0.5, 0, 0.35), "wood", 0, 0.25)  # noqa: F821
    st_fig(A, M(-0.5, -0.02, 0.35, 0, pi, 0), "sit", arms=((1.0, -0.1), (1.0, -0.1)), stoop=0.2, hat="nonla")  # noqa: F821


st_life("fish_traps", "people", ["mekong", "red_river", "central_coast"], ["river", "wetland", "village"], [7, 18], 0.1)


@asset("fisher_chai", ST_PACK, ao_r=0.8, note="quăng chài: a fisherman on a riverbank throwing a round cast net, the "  # noqa: F821
       "net open in mid-air ~2.6 m across with its lead sinkers, ~3.5 m; paint B = shirt (no paint A)")
def fisher_chai(A):
    A.add(prism([(-1.0, -1.0), (1.0, -1.0), (1.0, 0.45), (-1.0, 0.45)], 0.12), "#8a7350")  # noqa: F821
    A.add(prism([(-1.0, 0.45), (1.0, 0.45), (1.0, 0.75), (-1.0, 0.75)], 0.04), "#6a5a40")  # noqa: F821
    _, hands = st_fig(A, M(0, 0.12, -0.2), top="#d8d0b8", tt=2, arms=((2.3, 0.6), (2.0, -0.4)), stoop=0.15, hat="nonla", bot="#3a3630")  # noqa: F821
    c, R = (0, 1.7, 1.9), 1.15
    A.add(lathe([(0.0, 0.62), (R * 0.45, 0.3), (R, -0.25), (R - 0.04, -0.22), (R * 0.45, 0.34), (0.0, 0.66)], 14), "#a8a894", M(*c, -0.15, 0, 0))  # noqa: F821
    for k in range(14):
        a = 2 * pi * k / 14
        A.add(sphere(0.04, 4, 3), "steel_dark", M(*c, -0.15, 0, 0) @ M(R * sin(a), -0.26, R * cos(a)))  # noqa: F821
    h = hands[0]
    A.add(sweep([(h[0][3], h[1][3], h[2][3]), (c[0], c[1] + 0.62, c[2] - 0.1)], 0.008, 3), "#e8e4dc")  # noqa: F821


st_life("fisher_chai", "people", ["mekong", "red_river", "central_coast", "north_mountains"], ["river", "wetland", "coast"], [5, 18], 0.1)
