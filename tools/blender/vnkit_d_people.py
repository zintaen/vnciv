# divassets part "people" → pack people2: more kinds of map-scale walkers (age, build, everyday dress, weather, trades).
# Same chibi family as vnkit.py walker_base (≈1.69 m to the crown, head r 0.3): pe_person() is person() with posable
# arms, shorts / dress legs, a stockier build and a lighter head (≈300 tris instead of 600) so props fit the budget.
# Helpers are prefixed pe_ (all part files share one namespace). Real-world sizes cited where a prop has one.

def pe_head(A, m, hair="short", hair_c=HAIR, s=1.0, face=True):
    """vnkit.py head() at fewer segments, placed by matrix m (origin = head centre)."""
    A.add(sphere(0.3 * s, 10, 7), SKIN, m @ M(0, 0, 0, 0, 0, 0, 1, 0.94, 0.96))
    for sx in (1, -1):
        if face:
            A.add(sphere(0.05 * s, 5, 3), "#241c18", m @ M(sx * 0.105 * s, -0.01 * s, 0.272 * s, 0, 0, 0, 0.85, 1.15, 0.5))
        A.add(sphere(0.06 * s, 5, 3), SKIN, m @ M(sx * 0.29 * s, -0.02 * s, 0))
    if face:
        A.add(sphere(0.03 * s, 5, 3), "#9c3b2e", m @ M(0, -0.13 * s, 0.272 * s, 0, 0, 0, 1.3, 0.55, 0.5))
    if hair:
        A.add(sphere(0.315 * s, 10, 6, y0=-0.1), hair_c, m @ M(0, 0.02 * s, -0.015 * s, -0.25))
        if hair != "capped":  # capped: under a helmet / beanie / hood, no fringe poking through
            A.add(box(0.42 * s, 0.08 * s, 0.1 * s), hair_c, m @ M(0, 0.18 * s, 0.22 * s, -0.5))
    if hair == "long":
        A.add(box(0.5 * s, 0.6 * s, 0.12 * s), hair_c, m @ M(0, -0.22 * s, -0.2 * s), bev=0.04)
    if hair == "bun":
        A.add(sphere(0.12 * s, 6, 4), hair_c, m @ M(0, 0.2 * s, -0.27 * s))
    if hair == "pigtails":
        for sx in (1, -1):
            A.add(sphere(0.11 * s, 6, 4), hair_c, m @ M(sx * 0.3 * s, 0.08 * s, -0.08 * s))


def pe_person(A, top=W, bottom=W, t_top=1, t_bot=2, hair="short", hair_c=HAIR, legs="long", sleeves="long",
              arms=((0, 0), (0, 0)), stoop=0.0, s=1.0, girth=1.0, feet=DARK, face=True):
    """person() with arms[i] = (rx, rz) extra rotation of arm i (i=0 at +x; rx < 0 swings it forward), legs long |
    shorts | rolled | dress | robe, sleeves long | short | none, girth widens the body. Returns (torso, head matrix,
    [hand matrices]); props are placed on those."""
    g = girth
    for sx, st in ((1, 0.06), (-1, -0.06)):
        lx = sx * 0.1 * s * (1 + (g - 1) * 0.6)
        if legs == "long":
            A.add(capsule(0.1 * s * g ** 0.5, 0.32 * s, 7, 4), bottom, M(lx, 0.31 * s, st * s), tint=t_bot)
        elif legs in ("shorts", "rolled"):
            A.add(capsule(0.06 * s, 0.3 * s, 6, 4), SKIN, M(lx, 0.28 * s, st * s))
            lo = 0.36 if legs == "shorts" else 0.2
            A.add(cyl(0.105 * s, 0.1 * s, (0.56 - lo) * s, 7), bottom, M(lx, (lo + 0.56) / 2 * s, st * s), tint=t_bot)
        else:  # dress / robe: bare shins under a flared skirt
            A.add(capsule(0.06 * s, 0.3 * s, 6, 4), SKIN, M(lx, 0.28 * s, st * s))
        A.add(sphere(0.1 * s, 6, 4), feet, M(lx, 0.06 * s, st * s + 0.04 * s, 0, 0, 0, 1, 0.6 if feet != SKIN else 0.4, 1.5))
    if legs == "dress":
        A.add(lathe([(0.27 * s, 0.34 * s), (0.2 * s, 0.66 * s)], 10), bottom, tint=t_bot)
    elif legs == "robe":
        A.add(lathe([(0.27 * s, 0.1 * s), (0.22 * s, 0.66 * s)], 10), bottom, tint=t_bot)
    torso = M(0, 0.56 * s, 0, stoop) @ M(0, 0.28 * s, 0)
    A.add(capsule(0.2 * s, 0.26 * s, 9, 4), top, torso @ M(0, -0.02 * s, 0, 0, 0, 0, g, 1, 0.82 * g), tint=t_top)
    A.add(cyl(0.06 * s, 0.07 * s, 0.1 * s, 6), SKIN, torso @ M(0, 0.24 * s, 0))
    hands = []
    for (sx, (rx, rz)) in zip((1, -1), arms):
        arm = torso @ M(sx * 0.26 * s * g, 0.17 * s, 0, rx, 0, sx * (0.12 + rz))
        if sleeves == "long":
            A.add(capsule(0.065 * s, 0.24 * s, 6, 3), top, arm @ M(0, -0.14 * s, 0), tint=t_top)
        else:
            A.add(capsule(0.058 * s, 0.24 * s, 5, 3), SKIN, arm @ M(0, -0.14 * s, 0))
            if sleeves == "short":
                A.add(cyl(0.075 * s, 0.085 * s, 0.13 * s, 6), top, arm @ M(0, -0.04 * s, 0), tint=t_top)
        A.add(sphere(0.065 * s, 5, 3), SKIN, arm @ M(0, -0.33 * s, 0))
        hands.append(arm @ M(0, -0.33 * s, 0))
    hm = torso @ M(0, 0.52 * s, 0, -stoop * 0.6)
    pe_head(A, hm, hair, hair_c, s, face)
    return torso, hm, hands


def pe_nonla(A, hm, s=1.0):
    A.add(cone(0.56 * s, 0.34 * s, 14), "#e9d8a6", hm @ M(0, 0.33 * s, 0))


def pe_life(name, **kw):
    LIFE[name] = {"cls": "people", "regions": None, "where": ["city", "town", "village"], "months": None, "hours": None,
                  "weather": None, "group": [1, 1], "share": 0.05, **kw}


TOWN = ["city", "town", "market"]
NORTH = ["red_river", "north_mountains"]
SUN = ["central_coast", "highlands", "south_east", "mekong"]


# ---------------------------------------------------------------- ages and builds ----------------------------------------
@asset("walker_child", "people2", note="trẻ con: child ≈1.2 m playing with a ball, one arm up; paint A = T-shirt, paint B = shorts")
def walker_child(A):
    _, _, h = pe_person(A, legs="shorts", sleeves="short", arms=((-2.6, 0.2), (-0.3, 0)), s=0.72, feet="#e0e0e0")
    A.add(sphere(0.11, 8, 5), "#e8463a", M(-0.12, 0.11, 0.3))  # a size-3 kids' ball, ≈22 cm across
    A.add(cyl(0.112, 0.112, 0.03, 8), "#f6f2ea", M(-0.12, 0.11, 0.3))


@asset("walker_child_girl", "people2", note="bé gái: girl ≈1.15 m in a dress, pigtails; paint A = dress top, paint B = skirt")
def walker_child_girl(A):
    pe_person(A, legs="dress", sleeves="short", hair="pigtails", arms=((0, 0.25), (0, 0.25)), s=0.7, feet="#d8486a")


@asset("walker_teen", "people2", note="thiếu niên: teen in a T-shirt and jeans, backpack, looking at a phone; paint A = T-shirt, paint B = jeans")
def walker_teen(A):
    t, hm, h = pe_person(A, sleeves="short", arms=((-1.15, -0.45), (0, 0)), s=0.95, feet="#eeeeee")
    A.add(box(0.07, 0.13, 0.015), "#1c1e22", h[0] @ M(0, -0.02, 0.03, 0.4))  # a phone, ≈7 × 15 cm
    A.add(box(0.34, 0.4, 0.16), "#2f3440", t @ M(0, 0.0, -0.22), bev=0.04)


@asset("walker_old_man", "people2", note="ông cụ: old man, white áo, mũ cối pith helmet, slight stoop; paint A = áo (white usual), paint B = trousers")
def walker_old_man(A):
    t, hm, h = pe_person(A, hair="short", hair_c="#c9c6be", stoop=0.16, s=0.95)
    for k in range(4):
        A.add(sphere(0.016, 4, 3), "#d9d4c8", t @ M(0, 0.13 - k * 0.07, 0.16))
    A.add(sphere(0.33, 10, 4, y0=0), "#6f7a4a", hm @ M(0, 0.04, 0, 0, 0, 0, 1, 0.85, 1.08))  # mũ cối (olive pith helmet)
    A.add(cyl(0.4, 0.4, 0.025, 12), "#66713f", hm @ M(0, 0.05, 0, 0, 0, 0, 1, 1, 1.1))


@asset("walker_heavy", "people2", note="người to béo: stocky man in a polo shirt; paint A = polo, paint B = trousers")
def walker_heavy(A):
    t, hm, h = pe_person(A, sleeves="short", girth=1.32)
    A.add(box(0.26, 0.05, 0.14), W, t @ M(0, 0.23, 0.1, 0.4), tint=1)  # collar
    A.add(cyl(0.27, 0.27, 0.05, 10), "#2a2622", M(0, 0.6, 0, 0, 0, 0, 1, 1, 0.85))  # belt


@asset("walker_mother_baby", "people2", note="mẹ bế con: woman carrying a baby on her hip; paint A = her top, paint B = trousers")
def walker_mother_baby(A):
    t, hm, h = pe_person(A, hair="bun", arms=((-0.9, -0.55), (0, 0)))
    b = M(0.26, 0.82, 0.12, 0, -0.6, 0)  # the baby sits on her right hip
    A.add(capsule(0.11, 0.1, 7, 3), "#f2d24a", b @ M(0, 0.06, 0))
    for sx in (1, -1):
        A.add(capsule(0.05, 0.12, 5, 3), "#f2d24a", b @ M(sx * 0.07, -0.06, 0.1, pi / 2))
    pe_head(A, b @ M(0, 0.3, 0.0), "short", HAIR, 0.42)


# ---------------------------------------------------------------- everyday dress -----------------------------------------
@asset("walker_pyjama", "people2", note="bộ đồ bộ: woman in a matching flowered pyjama-style set, flip-flops; paint A = the set, paint B = the flower print")
def walker_pyjama(A):
    t, hm, h = pe_person(A, t_bot=1, sleeves="short", hair="bun", feet=SKIN)
    rnd = random.Random(7)
    for k in range(14):  # flower dots on top and trousers
        a = rnd.uniform(-1.3, 1.3)
        if k < 8:
            A.add(ico(0.03, 0), W, t @ M(sin(a) * 0.2, rnd.uniform(-0.18, 0.15), cos(a) * 0.17), tint=2)
        else:
            sx = 1 if k % 2 else -1
            A.add(ico(0.025, 0), W, M(sx * 0.1 + sin(a) * 0.1, rnd.uniform(0.2, 0.5), cos(a) * 0.1), tint=2)
    for sx in (1, -1):
        A.add(box(0.13, 0.02, 0.26), "#3a7ac8", M(sx * 0.1, 0.01, 0.04 + sx * 0.06))  # flip-flop soles


@asset("walker_sunjacket", "people2", note="áo chống nắng: long hooded sun jacket to the knees, face mask, bucket hat; paint A = jacket, paint B = trousers")
def walker_sunjacket(A):
    t, hm, h = pe_person(A, hair="long")
    A.add(lathe([(0.26, 0.36), (0.23, 0.6)], 10), W, tint=1)  # the long skirt of the jacket
    A.add(sphere(0.34, 10, 5, y0=-0.25), W, hm @ M(0, 0.0, -0.05, 0.1), tint=1)  # hood
    A.add(box(0.36, 0.17, 0.08), "#8fb3d9", hm @ M(0, -0.12, 0.25, -0.15))  # cloth face mask
    A.add(cyl(0.3, 0.33, 0.14, 10), "#e8e0cc", hm @ M(0, 0.26, 0))  # bucket hat
    A.add(cyl(0.44, 0.44, 0.02, 12), "#ddd4bd", hm @ M(0, 0.2, 0, 0.12, 0, 0))


@asset("walker_shorts", "people2", note="đàn ông quần đùi: man in a T-shirt, shorts and flip-flops; paint A = T-shirt, paint B = shorts")
def walker_shorts(A):
    pe_person(A, legs="shorts", sleeves="short", feet=SKIN, arms=((0.15, 0), (-0.15, 0)))
    for sx in (1, -1):
        A.add(box(0.13, 0.02, 0.26), "#2a2622", M(sx * 0.1, 0.01, 0.04 + sx * 0.06))


@asset("walker_sporty", "people2", note="tập thể dục: morning exerciser in a tracksuit, white stripes and sneakers, arms swinging; paint A = jacket, paint B = trousers")
def walker_sporty(A):
    t, hm, h = pe_person(A, arms=((-0.7, 0.1), (0.6, 0.1)), feet="#f2f2f2")
    for sx in (1, -1):
        A.add(box(0.025, 0.5, 0.025), "#f6f6f6", M(sx * 0.2, 0.32, 0.0))
    A.add(cyl(0.305, 0.305, 0.05, 10), "#f6f6f6", hm @ M(0, 0.1, 0, -0.15))  # sweatband


@asset("walker_student_aodai", "people2", note="nữ sinh áo dài: schoolgirl in a white áo dài and nón lá holding books (Huế / central); paint A = the books")
def walker_student_aodai(A):
    t, hm, h = pe_person(A, top="#f8f6f0", bottom="#f8f6f0", t_top=0, t_bot=0, hair="long", arms=((-0.8, -0.5), (0, 0)), s=0.95)
    for z, w in ((0.13, 0.29), (-0.13, 0.31)):  # the front and back panels of the áo dài
        A.add(box(w, 0.6, 0.025), "#f8f6f0", M(0, 0.36, z, 0.06 if z > 0 else -0.06))
    A.add(box(0.22, 0.05, 0.28), W, h[0] @ M(-0.08, 0.04, 0.12, 0, 0, -0.3), tint=1)  # books held to the chest
    pe_nonla(A, hm, 0.95)


# ---------------------------------------------------------------- weather and season -------------------------------------
@asset("walker_raincoat", "people2", note="áo mưa cánh dơi: bright 'bat-wing' plastic rain poncho with hood; paint A = the poncho, paint B = trousers")
def walker_raincoat(A):
    t, hm, h = pe_person(A, hair=None, arms=((0, 0.35), (0, 0.35)), feet="#2a2622")
    A.add(lathe([(0.56, 0.42), (0.5, 0.6), (0.3, 1.0), (0.12, 1.12)], 12), W, tint=1)  # the wide poncho
    A.add(sphere(0.35, 10, 5, y0=-0.3), W, hm @ M(0, 0.0, -0.04, 0.1), tint=1)  # hood


@asset("walker_umbrella", "people2", note="che ô: walker under an umbrella (≈1 m canopy); paint A = umbrella, paint B = clothes")
def walker_umbrella(A):
    t, hm, h = pe_person(A, t_top=2, arms=((-1.0, -0.5), (0, 0)))
    A.add(cyl(0.012, 0.012, 1.0, 5), "#2a2622", M(0.07, 1.38, 0.2))
    A.add(lathe([(0.55, 0), (0.42, 0.13), (0.0, 0.25)], 8), W, M(0.07, 1.86, 0.2), tint=1)  # 8 ribs
    A.add(cone(0.555, 0.02, 8), "#2a2622", M(0.07, 1.855, 0.2))


@asset("walker_winter", "people2", note="áo phao mùa đông: northern-winter padded jacket, scarf and beanie; paint A = jacket, paint B = scarf and beanie")
def walker_winter(A):
    t, hm, h = pe_person(A, hair=None, bottom="#2c3442", t_bot=0, girth=1.15, arms=((0, 0.1), (0, 0.1)))
    for y in (-0.16, -0.04, 0.08):  # the puffed quilting bands
        A.add(cyl(0.245, 0.245, 0.08, 10), W, t @ M(0, y, 0, 0, 0, 0, 1.15, 1, 0.92), tint=1)
    A.add(cyl(0.15, 0.17, 0.12, 10), W, t @ M(0, 0.23, 0), tint=2)  # scarf
    A.add(box(0.08, 0.26, 0.04), W, t @ M(0.08, 0.06, 0.19, 0.15), tint=2)
    A.add(sphere(0.325, 10, 4, y0=0), W, hm @ M(0, 0.02, -0.01, -0.12), tint=2)  # beanie
    A.add(sphere(0.07, 5, 3), "#f2efe6", hm @ M(0, 0.36, -0.06))


@asset("walker_coat_wool", "people2", note="áo khoác dạ: older Hà Nội man in a long wool coat and beret; paint A = coat (camel / grey), paint B = trousers")
def walker_coat_wool(A):
    t, hm, h = pe_person(A, hair="capped", hair_c="#c9c6be", stoop=0.08)
    A.add(lathe([(0.27, 0.3), (0.24, 0.62)], 10), W, tint=1)  # coat below the waist, to the knees
    A.add(box(0.22, 0.14, 0.08), W, t @ M(0, 0.2, 0.15, 0.3), tint=1)  # lapels
    A.add(cyl(0.29, 0.31, 0.09, 10), "#2b2a30", hm @ M(0.03, 0.22, -0.02, -0.15, 0, -0.12))  # beret
    A.add(cyl(0.155, 0.17, 0.1, 10), "#7a2a2a", t @ M(0, 0.23, 0))  # scarf


# ---------------------------------------------------------------- trades -------------------------------------------------
@asset("walker_fisherman", "people2", note="ngư dân: fisherman, rolled trousers, barefoot, nón lá, cast net over the shoulder; paint A = top, paint B = trousers")
def walker_fisherman(A):
    t, hm, h = pe_person(A, legs="rolled", feet=SKIN, arms=((-0.5, -0.4), (0, 0)))
    pe_nonla(A, hm)
    net = M(0.2, 0.95, 0.05, 0, 0, -0.5)  # a bundled chài (cast net, ≈3-4 m when thrown) slung over the right shoulder
    A.add(blob(0.2, 6, 4), "#6b7a5a", net @ M(0, 0, 0, 0, 0, 0, 1, 1.7, 0.75))
    for k in range(5):
        A.add(sphere(0.03, 4, 3), "#8a8e92", net @ M(sin(k * 1.3) * 0.12, -0.32, cos(k * 1.3) * 0.1))  # lead weights


@asset("walker_farmer_hoe", "people2", note="nông dân vác cuốc: farmer with a hoe on the shoulder, nón lá, rolled trousers; paint A = top, paint B = trousers")
def walker_farmer_hoe(A):
    t, hm, h = pe_person(A, legs="rolled", feet=SKIN, arms=((-1.0, -0.15), (0, 0)))
    pe_nonla(A, hm)
    hoe = M(0.3, 1.13, -0.05, -1.05, 0, 0)  # a cuốc: ≈1.2 m handle from the hand over the shoulder, ≈20 cm blade behind
    A.add(cyl(0.022, 0.022, 1.2, 5), "wood", hoe)
    A.add(box(0.18, 0.24, 0.03), "steel", hoe @ M(0, 0.55, -0.12, 0.3))


@asset("walker_lottery", "people2", note="bán vé số: lottery-ticket seller holding the ticket board in front, bucket hat; paint A = top, paint B = trousers")
def walker_lottery(A):
    t, hm, h = pe_person(A, arms=((-1.1, -0.35), (-1.1, -0.35)), s=0.97)
    A.add(cyl(0.29, 0.32, 0.12, 10), "#e8e0cc", hm @ M(0, 0.25, 0))
    A.add(cyl(0.42, 0.42, 0.02, 12), "#ddd4bd", hm @ M(0, 0.19, 0, 0.1, 0, 0))
    b = M(0, 0.88, 0.42, -0.35)  # the board ≈40 × 30 cm, tickets clipped in rows
    A.add(box(0.42, 0.32, 0.02), "#4a3a2a", b)
    for r, c in enumerate(("#e6b23a", "#e65a4a", "#5aa0e0", "#7cc06a")):
        A.add(box(0.38, 0.06, 0.01), c, b @ M(0, 0.11 - r * 0.075, 0.015))


@asset("walker_xeom_driver", "people2", note="xe ôm: motorbike-taxi driver standing by, half-shell helmet and jacket; paint A = jacket, paint B = helmet")
def walker_xeom_driver(A):
    t, hm, h = pe_person(A, hair="capped", bottom="#2c3442", t_bot=0, arms=((0.2, 0.15), (-0.2, 0.15)))
    A.add(sphere(0.34, 10, 4, y0=0), W, hm @ M(0, 0.03, -0.02), tint=2)  # nón bảo hiểm nửa đầu
    A.add(box(0.36, 0.03, 0.12), W, hm @ M(0, 0.06, 0.32, -0.2), tint=2)
    A.add(box(0.04, 0.24, 0.02), "#2a2622", hm @ M(0.27, -0.16, 0.05))  # chin strap
    A.add(box(0.03, 0.4, 0.02), "#d8d8d8", t @ M(0, -0.02, 0.165))  # zip


@asset("walker_vendor_basket", "people2", note="bán rong: woman vendor, nón lá, a flat mẹt basket of fruit on her hip; paint A = top, paint B = trousers")
def walker_vendor_basket(A):
    t, hm, h = pe_person(A, hair="bun", arms=((-0.6, -0.7), (0, 0)))
    pe_nonla(A, hm)
    b = M(0.36, 0.8, 0.1, 0, 0, 0.12)  # a mẹt (woven tray) ≈50 cm across
    A.add(cyl(0.26, 0.24, 0.06, 10), "rattan", b)
    for k in range(6):
        a = k * 1.05
        A.add(sphere(0.06, 5, 3), ("#e8b030", "#7ab048", "#d8483a")[k % 3], b @ M(sin(a) * 0.13, 0.06, cos(a) * 0.13))


@asset("walker_porter", "people2", note="cửu vạn: market porter with a big sack on the shoulder, cap; paint A = top, paint B = trousers")
def walker_porter(A):
    t, hm, h = pe_person(A, hair=None, legs="rolled", stoop=0.1, sleeves="short", arms=((-0.3, -2.4), (0, 0)))
    A.add(sphere(0.31, 10, 4, y0=0), "#3a4a5a", hm @ M(0, 0.03, 0))
    A.add(box(0.3, 0.025, 0.18), "#3a4a5a", hm @ M(0, 0.06, 0.3))
    A.add(capsule(0.22, 0.38, 8, 4), "#c8b48a", M(0.2, 1.22, -0.02, 0.2, 0, 1.4, 1, 1, 0.8))  # a 50 kg rice sack ≈80 × 45 cm


@asset("walker_guard", "people2", note="bảo vệ: security guard, plain uniform shirt, belt and peaked cap, no insignia; paint A = shirt, paint B = trousers and cap")
def walker_guard(A):
    t, hm, h = pe_person(A, hair="capped", arms=((0.1, 0.05), (-0.1, 0.05)))
    A.add(cyl(0.21, 0.21, 0.05, 10), "#2a2622", t @ M(0, -0.22, 0, 0, 0, 0, 1, 1, 0.85))
    A.add(cyl(0.33, 0.3, 0.12, 10), W, hm @ M(0, 0.22, 0, -0.1), tint=2)
    A.add(cyl(0.3, 0.3, 0.025, 8), "#2a2622", hm @ M(0, 0.15, 0.16, -0.1, 0, 0, 0.8, 1, 0.6))  # visor


@asset("walker_monk", "people2", note="nhà sư: Mahāyāna monk (north / central) in a brown robe, shaved head, cloth bag")
def walker_monk(A):
    t, hm, h = pe_person(A, top="#7a5e44", bottom="#7a5e44", t_top=0, t_bot=0, legs="robe", hair=None)
    A.add(box(0.18, 0.2, 0.06), "#8a7058", M(-0.3, 0.68, 0.06))  # túi vải
    A.add(box(0.03, 0.42, 0.02), "#8a7058", t @ M(-0.08, 0.02, 0.17, 0, 0, -0.5))


@asset("walker_monk_khmer", "people2", note="sư Khmer: Theravāda monk (Mekong) in a saffron robe, right shoulder bare, alms bowl")
def walker_monk_khmer(A):
    t, hm, h = pe_person(A, top="#e08a1e", bottom="#e08a1e", t_top=0, t_bot=0, legs="robe", hair=None, sleeves="none",
                         arms=((-0.9, -0.45), (-0.9, -0.45)))
    A.add(sphere(0.17, 7, 4), SKIN, t @ M(-0.13, 0.13, 0, 0, 0, 0, 1, 0.8, 0.85))  # bare right shoulder
    A.add(box(0.5, 0.07, 0.36), "#d07a16", t @ M(0.0, 0.05, 0, 0, 0, 0.62))  # the robe's sash over the left shoulder
    A.add(sphere(0.13, 8, 4, y0=-1, y1=0.2), "#2a2622", M(0, 0.78, 0.36))  # bát (alms bowl) ≈25 cm


@asset("walker_construction", "people2", note="thợ hồ: construction worker, nón lá over a face scarf, gloves, a mortar bucket; paint A = top, paint B = trousers")
def walker_construction(A):
    t, hm, h = pe_person(A, arms=((0, 0.05), (0, 0)), face=False)
    pe_nonla(A, hm)
    A.add(cyl(0.32, 0.31, 0.3, 10), "#c8b8e0", hm @ M(0, -0.04, 0.02))  # khăn che mặt (eyes left free)
    A.add(box(0.26, 0.05, 0.05), "#241c18", hm @ M(0, 0.02, 0.29))
    for m in h:
        A.add(sphere(0.07, 5, 3), "#e0c840", m)  # gloves
    A.add(cyl(0.14, 0.11, 0.24, 8), "rubber", M(0.36, 0.38, 0))  # a ≈12 L rubber mortar bucket
    A.add(cyl(0.13, 0.13, 0.02, 8), "#8a8680", M(0.36, 0.47, 0))
    A.add(box(0.012, 0.18, 0.012), "steel", M(0.36, 0.56, 0))  # wire handle up to the hand


@asset("walker_tourist", "people2", note="khách du lịch ba lô: backpacker, big trekking pack, sun hat, shorts; paint A = T-shirt, paint B = backpack")
def walker_tourist(A):
    t, hm, h = pe_person(A, bottom="#9a8a6a", t_bot=0, legs="shorts", sleeves="short", hair_c="#6a4a30", feet="#5a4a3a")
    A.add(capsule(0.2, 0.42, 8, 4), W, t @ M(0, 0.12, -0.3, 0, 0, 0, 1.05, 1, 0.75), tint=2)  # ≈65 L pack, ≈75 cm tall
    A.add(cyl(0.12, 0.12, 0.4, 6), "#5a7a4a", t @ M(0, 0.6, -0.28, 0, 0, pi / 2))  # bedroll on top
    A.add(cyl(0.3, 0.32, 0.12, 10), "#d8cfa8", hm @ M(0, 0.25, 0))
    A.add(cyl(0.45, 0.45, 0.02, 12), "#cfc49c", hm @ M(0, 0.19, 0, 0.08, 0, 0))


# ---------------------------------------------------------------- life metadata ------------------------------------------
pe_life("walker_child", where=["town", "village"], hours=[7, 19], group=[1, 3], share=0.06)
pe_life("walker_child_girl", where=["town", "village"], hours=[7, 19], group=[1, 3], share=0.05)
pe_life("walker_teen", where=["city", "town"], hours=[6, 22], group=[1, 3], share=0.08)
pe_life("walker_old_man", where=["town", "village"], hours=[5, 19], share=0.05)
pe_life("walker_heavy", where=TOWN, share=0.04)
pe_life("walker_mother_baby", where=["town", "village", "market"], hours=[6, 19], share=0.04)
pe_life("walker_pyjama", where=["city", "town", "market"], hours=[[5, 10, 1], [17, 21, 0.8]], share=0.08)
pe_life("walker_sunjacket", regions=SUN, where=TOWN, months=[3, 4, 5, 6, 7, 8, 9, 10], hours=[8, 17], weather="dry", share=0.07)
pe_life("walker_shorts", where=["town", "village", "coast"], share=0.07)
pe_life("walker_sporty", where=["city", "town", "coast"], hours=[[5, 7, 1], [17, 20, 0.8]], group=[1, 4], share=0.05)
pe_life("walker_student_aodai", regions=["central_coast"], where=["city", "town"], months=[9, 10, 11, 12, 1, 2, 3, 4, 5],
        hours=[6, 18], group=[1, 4], share=0.05)
pe_life("walker_raincoat", where=["city", "town", "village", "market"], weather="rain", share=0.3, sticker=["main", "rain", 0])
pe_life("walker_umbrella", where=TOWN, weather="rain", share=0.2)
pe_life("walker_winter", regions=NORTH, months=[12, 1, 2], weather="cold", share=0.4, sticker=["main", "winter", 0])
pe_life("walker_coat_wool", regions=["red_river"], where=["city", "town"], months=[12, 1, 2], weather="cold", share=0.1)
pe_life("walker_fisherman", where=["coast", "river", "port", "village"], hours=[4, 18], share=0.15)
pe_life("walker_farmer_hoe", where=["field", "village"], hours=[5, 18], share=0.15)
pe_life("walker_lottery", regions=["central_coast", "south_east", "mekong", "highlands"], where=TOWN, hours=[7, 21], share=0.04)
pe_life("walker_xeom_driver", where=["city", "town", "market"], hours=[6, 22], share=0.03)
pe_life("walker_vendor_basket", where=["market", "town", "village"], hours=[5, 18], share=0.05)
pe_life("walker_porter", where=["market", "port"], hours=[3, 12], share=0.05)
pe_life("walker_guard", where=["city", "town"], share=0.02)
pe_life("walker_monk", regions=["red_river", "north_mountains", "central_coast", "highlands", "south_east"],
        where=["city", "town", "village"], hours=[6, 18], group=[1, 2], share=0.01)
pe_life("walker_monk_khmer", regions=["mekong"], where=["town", "village"], hours=[5, 11], group=[1, 4], share=0.03)
pe_life("walker_construction", where=["city", "town"], hours=[7, 17], share=0.05)
pe_life("walker_tourist", where=["city", "town", "coast", "highland", "island"], hours=[7, 22], group=[1, 2], share=0.03)


# ---------------------------------------------------------------- school children and the buffalo boy ------------------
@asset("walker_school_ao_trang", "people2", note="nữ sinh áo trắng: high-school girl in a white áo dài and white trousers, school bag on the shoulder; paint A = the bag")
def walker_school_ao_trang(A):
    t, hm, h = pe_person(A, top="#f8f6f0", bottom="#f8f6f0", t_top=0, t_bot=0, hair="long", arms=((0, 0), (-0.3, 0.1)), s=0.93, feet="#2a2622")
    for z, w in ((0.13, 0.28), (-0.13, 0.3)):
        A.add(box(w, 0.6, 0.025), "#f8f6f0", M(0, 0.35, z, 0.06 if z > 0 else -0.06))
    A.add(box(0.1, 0.3, 0.34), W, M(-0.31, 0.72, 0.02), tint=1, bev=0.03)  # shoulder bag on the left hip
    A.add(box(0.03, 0.5, 0.02), "#3a3430", t @ M(0.02, 0.0, 0.16, 0, 0, 0.7))


@asset("walker_school_boy", "people2", note="học sinh tiểu học: primary schoolboy, white shirt, blue trousers, red scarf, backpack; paint A = backpack")
def walker_school_boy(A):
    t, hm, h = pe_person(A, top="#f7f5ef", bottom="#24304f", t_top=0, t_bot=0, sleeves="short", s=0.78, feet="#2a2622")
    A.add(cone(0.08, 0.18, 3), "#d0312d", t @ M(0, 0.1, 0.16, pi, 0, 0, 1, 1, 0.3))  # khăn quàng đỏ
    A.add(box(0.32, 0.38, 0.16), W, t @ M(0, 0.0, -0.21), tint=1, bev=0.04)


@asset("walker_buffalo_herder", "people2", note="trẻ chăn trâu: boy with a switch and nón lá who walks beside a buffalo; paint A = top, paint B = shorts")
def walker_buffalo_herder(A):
    t, hm, h = pe_person(A, legs="shorts", sleeves="short", feet=SKIN, arms=((-0.5, 0), (0, 0)), s=0.8)
    pe_nonla(A, hm, 0.8)
    A.add(cyl(0.012, 0.008, 1.1, 4), "bamboo", h[0] @ M(0, 0.15, 0.35, 1.0))  # a bamboo switch ≈1.1 m


pe_life("walker_school_ao_trang", where=["city", "town"], months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[[6, 7.5, 1], [11, 12, 0.7], [16.5, 17.5, 1]],
        group=[1, 4], share=0.08)
pe_life("walker_school_boy", where=["city", "town", "village"], months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[[6, 7.5, 1], [11, 12, 0.7], [16.5, 17.5, 1]],
        group=[1, 4], share=0.08)
pe_life("walker_buffalo_herder", where=["field", "village"], hours=[6, 18], share=0.1)

# paints: 2-4 plausible [A, B] pairs per tinted figure (first = default; untinted parts keep their colours)
for pe_n, pe_p in {
    "walker_child": [["#e8463a", "#2c3a5a"], ["#f2c230", "#3a6ab0"], ["#4aa0d8", "#3a3f48"]],
    "walker_child_girl": [["#f2a0b8", "#f2a0b8"], ["#f6f2ea", "#e8463a"], ["#9ad0e8", "#f2c230"]],
    "walker_teen": [["#2a2622", "#3b5a86"], ["#f6f4ee", "#2c3a5a"], ["#c8384a", "#3b5a86"], ["#5a8a5a", "#2a2622"]],
    "walker_old_man": [["#f2efe6", "#3d3a36"], ["#e8e4da", "#5a5248"], ["#c8d4dc", "#2a2622"]],
    "walker_heavy": [["#2f6db5", "#3a3f48"], ["#f6f4ee", "#2c3a5a"], ["#c8384a", "#5a5248"]],
    "walker_mother_baby": [["#c8384a", "#2c3a5a"], ["#e8b0c0", "#2a2622"], ["#4a8a9a", "#3a3f48"]],
    "walker_pyjama": [["#3a5aa0", "#f6f2ea"], ["#d8486a", "#f8e0a0"], ["#6aa07a", "#f6f2ea"], ["#8a4a8a", "#f2c230"]],
    "walker_sunjacket": [["#f2a0b8", "#2a2622"], ["#9ad0e8", "#2c3a5a"], ["#f6f2ea", "#3a3f48"], ["#b8e0a0", "#2a2622"]],
    "walker_shorts": [["#f6f4ee", "#3a3f48"], ["#2f6db5", "#9a8a6a"], ["#5a5248", "#2a2622"]],
    "walker_sporty": [["#2f6db5", "#2f6db5"], ["#c8384a", "#2a2622"], ["#3a3f48", "#3a3f48"]],
    "walker_student_aodai": [["#3a6ab0", "#3a6ab0"], ["#c8384a", "#c8384a"]],
    "walker_raincoat": [["#2f7fd8", "#2c3a5a"], ["#e8463a", "#2a2622"], ["#f2c230", "#3a3f48"], ["#5ab04a", "#2c3a5a"]],
    "walker_umbrella": [["#2a2622", "#f6f4ee"], ["#c8384a", "#2c3a5a"], ["#2f6db5", "#5a5248"]],
    "walker_winter": [["#b8433a", "#e8b84a"], ["#2a2622", "#c8384a"], ["#3a5a8a", "#f6f2ea"], ["#5a6a4a", "#8a8a8a"]],
    "walker_coat_wool": [["#9a7a5a", "#3d3a36"], ["#5a5a5e", "#2a2622"], ["#3a3a48", "#3d3a36"]],
    "walker_fisherman": [["#5b4636", "#3a3f48"], ["#3a5a7a", "#2a2622"], ["#8a8a7a", "#5a5248"]],
    "walker_farmer_hoe": [["#4a7fc0", "#2c3a5a"], ["#5b4636", "#2a2622"], ["#e8e4da", "#3a3f48"]],
    "walker_lottery": [["#c8384a", "#3b5a86"], ["#f6f4ee", "#3a3f48"], ["#5a5248", "#2a2622"]],
    "walker_xeom_driver": [["#3a4a3a", "#2f6db5"], ["#2a2622", "#c8384a"], ["#5a6a8a", "#f6f4ee"]],
    "walker_vendor_basket": [["#3d5a3a", "#2a2622"], ["#a84a4a", "#2c3a5a"], ["#e8e4da", "#2a2622"]],
    "walker_porter": [["#3a4a5a", "#5a5248"], ["#f6f4ee", "#3a3f48"], ["#5a7a4a", "#2a2622"]],
    "walker_guard": [["#9ab0c8", "#2c3442"], ["#d8d4c8", "#3a3f48"], ["#3a4a6a", "#2a2622"]],
    "walker_construction": [["#5a6a8a", "#3a3f48"], ["#c8384a", "#2a2622"], ["#5a7a5a", "#3a3f48"]],
    "walker_tourist": [["#f6f4ee", "#3a6a9a"], ["#5a8a5a", "#c8484a"], ["#2a2622", "#e8a030"]],
    "walker_school_ao_trang": [["#3a3a48", "#3a3a48"], ["#5a7aa8", "#5a7aa8"]],
    "walker_school_boy": [["#2f6db5", "#2f6db5"], ["#c8384a", "#c8384a"], ["#e8a030", "#e8a030"]],
    "walker_buffalo_herder": [["#5b4636", "#2a2622"], ["#f6f4ee", "#3a3f48"], ["#3a5a7a", "#2a2622"]],
}.items():
    LIFE[pe_n]["paints"] = pe_p
