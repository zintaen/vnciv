# divassets part "people" → pack people2: more kinds of map-scale walkers (age, build, everyday dress, weather, trades).
# MakeHuman-proportioned low-LOD silhouettes via vnkit_mh.mh_figure (~350-550 tris each) at exact catalog heights.
# Helpers are prefixed pe_ (all part files share one namespace). Real-world sizes cited where a prop has one.


def pe_person(A, top=W, bottom=W, t_top=1, t_bot=2, hair="short", hair_c=HAIR, legs="long", sleeves="long",
              arms=((0, 0), (0, 0)), stoop=0.0, s=1.0, girth=1.0, feet=DARK, face=True,
              hat=None, hat_col=None, gender=0.5, age=0.5, height=None, target_tris=400, face_mask=False):
    """MakeHuman standing figure returning (torso, head matrix, [hand_L, hand_R], anchor dict)."""
    A.pbr = True
    h = height if height is not None else round(1.69 * s, 2)
    anc = mh_figure(  # noqa: F821
        A, top=top, bottom=bottom, t_top=t_top, t_bot=t_bot,
        hair=hair, hair_c=hair_c, legs=legs, sleeves=sleeves,
        arms=arms, stoop=stoop, girth=girth, gender=gender, age=age,
        height=h, feet=feet, hat=hat, hat_col=hat_col,
        target_tris=target_tris, face_mask=face_mask,
    )
    return anc["torso"], anc["head"], [anc["hand_L"], anc["hand_R"]], anc


def pe_life(name, **kw):
    LIFE[name] = {"cls": "people", "regions": None, "where": ["city", "town", "village"], "months": None, "hours": None,
                  "weather": None, "group": [1, 1], "share": 0.05, **kw}


TOWN = ["city", "town", "market"]
NORTH = ["red_river", "north_mountains"]
SUN = ["central_coast", "highlands", "south_east", "mekong"]


# ---------------------------------------------------------------- ages and builds ----------------------------------------
@asset("walker_child", "people2", note="trẻ con: child ≈1.2 m playing with a ball, one arm up; paint A = T-shirt, paint B = shorts")
def walker_child(A):
    pe_person(A, legs="shorts", sleeves="short", arms=((-2.4, 0.2), (-0.3, 0)), age=0.18, gender=1.0, height=1.21, feet="#e0e0e0")
    A.add(sphere(0.11, 8, 5), "#e8463a", M(-0.12, 0.11, 0.26))  # a size-3 kids' ball, ≈22 cm across
    A.add(cyl(0.112, 0.112, 0.03, 8), "#f6f2ea", M(-0.12, 0.11, 0.26))


@asset("walker_child_girl", "people2", note="bé gái: girl ≈1.15 m in a dress, pigtails; paint A = dress top, paint B = skirt")
def walker_child_girl(A):
    pe_person(A, legs="dress", sleeves="short", hair="pigtails", arms=((0, 0.2), (0, 0.2)), age=0.18, gender=0.0, height=1.18, feet="#d8486a", target_tris=340)


@asset("walker_teen", "people2", note="thiếu niên: teen in a T-shirt and jeans, backpack, looking at a phone; paint A = T-shirt, paint B = jeans")
def walker_teen(A):
    t, hm, h, _ = pe_person(A, sleeves="short", arms=((-1.15, -0.35), (0, 0)), age=0.3, gender=0.6, height=1.60, feet="#eeeeee")
    A.add(box(0.07, 0.13, 0.015), "#1c1e22", h[0] @ M(0, -0.02, 0.04, 0.4))
    A.add(box(0.28, 0.36, 0.14), "#2f3440", t @ M(0, 0.0, -0.17), bev=0.03)


@asset("walker_old_man", "people2", note="ông cụ: old man, white áo, mũ cối pith helmet, slight stoop; paint A = áo (white usual), paint B = trousers")
def walker_old_man(A):
    t, hm, h, _ = pe_person(A, hair="short", hair_c="#c9c6be", stoop=0.14, gender=1.0, age=0.88, height=1.60, hat="pith", target_tris=380)
    for k in range(4):
        A.add(sphere(0.012, 4, 3), "#d9d4c8", t @ M(0, 0.09 - k * 0.055, 0.115))


@asset("walker_heavy", "people2", note="người to béo: stocky man in a polo shirt; paint A = polo, paint B = trousers")
def walker_heavy(A):
    t, hm, h, anc = pe_person(A, sleeves="short", girth=1.32, gender=1.0, height=1.69, target_tris=400)
    A.add(box(0.18, 0.04, 0.12), W, t @ M(0, anc["y"]["neck"] - (anc["y"]["waist"] + anc["y"]["neck"]) * 0.5, 0.02, 0.3), tint=1)
    A.add(cyl(0.185, 0.185, 0.04, 10), "#2a2622", M(0, anc["y"]["waist"], 0, 0, 0, 0, 1, 1, 0.82))


@asset("walker_mother_baby", "people2", note="mẹ bế con: woman carrying a baby on her hip; paint A = her top, paint B = trousers")
def walker_mother_baby(A):
    t, hm, h, anc = pe_person(A, hair="bun", arms=((-0.85, -0.45), (0, 0)), gender=0.0, height=1.69, target_tris=340)
    b = M(0.20, anc["y"]["waist"] + 0.04, 0.10, 0, -0.5, 0)
    mh_figure(A, top="#f2d24a", bottom="#f2d24a", t_top=0, t_bot=0, hair="short", age=0.05, height=0.58, feet="#f2d24a", m=b, target_tris=140)  # noqa: F821


# ---------------------------------------------------------------- everyday dress -----------------------------------------
@asset("walker_pyjama", "people2", note="bộ đồ bộ: woman in a matching flowered pyjama-style set, flip-flops; paint A = the set, paint B = the flower print")
def walker_pyjama(A):
    t, hm, h, anc = pe_person(A, t_bot=1, sleeves="short", hair="bun", feet=SKIN, gender=0.0, height=1.69, target_tris=380)
    rnd = random.Random(7)
    for k in range(10):
        a = rnd.uniform(-1.3, 1.3)
        if k < 6:
            A.add(ico(0.022, 0), W, t @ M(sin(a) * 0.14, rnd.uniform(-0.12, 0.11), cos(a) * 0.11), tint=2)
        else:
            sx = 1 if k % 2 else -1
            A.add(ico(0.02, 0), W, M(sx * 0.09 + sin(a) * 0.05, rnd.uniform(0.18, 0.55), cos(a) * 0.07), tint=2)
    for sx in (1, -1):
        A.add(box(0.09, 0.018, 0.22), "#3a7ac8", M(sx * 0.095, 0.01, 0.03))


@asset("walker_sunjacket", "people2", note="áo chống nắng: long hooded sun jacket to the knees, face mask, bucket hat; paint A = jacket, paint B = trousers")
def walker_sunjacket(A):
    t, hm, h, anc = pe_person(A, hair="long", gender=0.0, height=1.70, hat="bucket", hat_col="#e8e0cc", face_mask=True, target_tris=360)
    y = anc["y"]
    A.add(lathe([(0.20, y["knee"]), (0.16, y["waist"])], 10), W, tint=1)


@asset("walker_shorts", "people2", note="đàn ông quần đùi: man in a T-shirt, shorts and flip-flops; paint A = T-shirt, paint B = shorts")
def walker_shorts(A):
    pe_person(A, legs="shorts", sleeves="short", feet=SKIN, arms=((0.15, 0), (-0.15, 0)), gender=1.0, height=1.69)
    for sx in (1, -1):
        A.add(box(0.09, 0.018, 0.22), "#2a2622", M(sx * 0.095, 0.01, 0.03))


@asset("walker_sporty", "people2", note="tập thể dục: morning exerciser in a tracksuit, white stripes and sneakers, arms swinging; paint A = jacket, paint B = trousers")
def walker_sporty(A):
    t, hm, h, anc = pe_person(A, arms=((-0.7, 0.1), (0.6, 0.1)), feet="#f2f2f2", gender=0.8, height=1.69, target_tris=400)
    for sx in (1, -1):
        A.add(box(0.02, 0.45, 0.02), "#f6f6f6", M(sx * 0.14, 0.35, 0.0))
    A.add(cyl(0.102, 0.102, 0.035, 10), "#f6f6f6", hm @ M(0, 0.14, 0, -0.15))


@asset("walker_student_aodai", "people2", note="nữ sinh áo dài: schoolgirl in a white áo dài and nón lá holding books (Huế / central); paint A = the books")
def walker_student_aodai(A):
    t, hm, h, anc = pe_person(A, top="#f8f6f0", bottom="#f8f6f0", t_top=0, t_bot=0, hair="long", arms=((-0.8, -0.35), (0, 0)),
                              gender=0.0, age=0.35, height=1.77, hat="nonla", target_tris=360)
    y = anc["y"]
    for z, w in ((0.115, 0.23), (-0.115, 0.25)):
        A.add(box(w, y["waist"] - y["ankle"] - 0.12, 0.02), "#f8f6f0", M(0, (y["waist"] + y["ankle"] + 0.12) * 0.5, z, 0.05 if z > 0 else -0.05))
    A.add(box(0.20, 0.045, 0.25), W, h[0] @ M(-0.08, 0.04, 0.10, 0, 0, -0.3), tint=1)


# ---------------------------------------------------------------- weather and season -------------------------------------
@asset("walker_raincoat", "people2", note="áo mưa cánh dơi: bright 'bat-wing' plastic rain poncho with hood; paint A = the poncho, paint B = trousers")
def walker_raincoat(A):
    pe_person(A, hair=None, arms=((0, 0.3), (0, 0.3)), feet="#2a2622", height=1.72, hat="hood", hat_col=W, target_tris=340)
    A.add(lathe([(0.44, 0.42), (0.39, 0.65), (0.24, 1.05), (0.10, 1.32)], 12), W, tint=1)


@asset("walker_umbrella", "people2", note="che ô: walker under an umbrella (≈1 m canopy); paint A = umbrella, paint B = clothes")
def walker_umbrella(A):
    pe_person(A, t_top=2, arms=((-1.0, -0.35), (0, 0)), height=1.69, target_tris=380)
    A.add(cyl(0.012, 0.012, 1.0, 5), "#2a2622", M(0.08, 1.38, 0.2))
    A.add(lathe([(0.55, 0), (0.42, 0.13), (0.0, 0.25)], 8), W, M(0.08, 1.86, 0.2), tint=1)
    A.add(cone(0.555, 0.02, 8), "#2a2622", M(0.08, 1.855, 0.2))


@asset("walker_winter", "people2", note="áo phao mùa đông: northern-winter padded jacket, scarf and beanie; paint A = jacket, paint B = scarf and beanie")
def walker_winter(A):
    t, hm, h, anc = pe_person(A, hair=None, bottom="#2c3442", t_bot=0, girth=1.18, arms=((0, 0.1), (0, 0.1)), height=1.76, target_tris=360)
    for dy in (-0.11, -0.02, 0.07):
        A.add(cyl(0.17, 0.17, 0.065, 10), W, t @ M(0, dy, 0, 0, 0, 0, 1.1, 1, 0.82), tint=1)
    A.add(cyl(0.095, 0.11, 0.08, 10), W, M(0, anc["y"]["neck"] + 0.01, 0), tint=2)
    A.add(box(0.06, 0.22, 0.03), W, t @ M(0.05, 0.04, 0.125, 0.15), tint=2)
    A.add(sphere(0.112, 10, 5, y0=0), W, hm @ M(0, 0.14, -0.01, -0.12), tint=2)
    A.add(sphere(0.035, 5, 3), "#f2efe6", hm @ M(0, 0.26, -0.04))


@asset("walker_coat_wool", "people2", note="áo khoác dạ: older Hà Nội man in a long wool coat and beret; paint A = coat (camel / grey), paint B = trousers")
def walker_coat_wool(A):
    t, hm, h, anc = pe_person(A, hair="short", hair_c="#c9c6be", stoop=0.06, gender=1.0, age=0.75, height=1.69, hat="beret", target_tris=360)
    y = anc["y"]
    A.add(lathe([(0.20, y["knee"] - 0.06), (0.165, y["waist"])], 10), W, tint=1)
    A.add(box(0.14, 0.11, 0.05), W, t @ M(0, 0.12, 0.10, 0.3), tint=1)
    A.add(cyl(0.095, 0.105, 0.07, 10), "#7a2a2a", M(0, y["neck"] + 0.01, 0))


# ---------------------------------------------------------------- trades -------------------------------------------------
@asset("walker_fisherman", "people2", note="ngư dân: fisherman, rolled trousers, barefoot, nón lá, cast net over the shoulder; paint A = top, paint B = trousers")
def walker_fisherman(A):
    t, hm, h, anc = pe_person(A, legs="rolled", feet=SKIN, arms=((-0.5, -0.3), (0, 0)), gender=1.0, height=1.84, hat="nonla", target_tris=380)
    net = M(0.17, anc["y"]["waist"] + 0.15, 0.04, 0, 0, -0.45)
    A.add(blob(0.16, 6, 4), "#6b7a5a", net @ M(0, 0, 0, 0, 0, 0, 1, 1.6, 0.75))
    for k in range(5):
        A.add(sphere(0.025, 4, 3), "#8a8e92", net @ M(sin(k * 1.3) * 0.1, -0.25, cos(k * 1.3) * 0.08))


@asset("walker_farmer_hoe", "people2", note="nông dân vác cuốc: farmer with a hoe on the shoulder, nón lá, rolled trousers; paint A = top, paint B = trousers")
def walker_farmer_hoe(A):
    t, hm, h, anc = pe_person(A, legs="rolled", feet=SKIN, arms=((-1.0, -0.1), (0, 0)), gender=1.0, height=1.84, hat="nonla", target_tris=380)
    hoe = M(0.22, anc["y"]["neck"] - 0.1, -0.04, -1.05, 0, 0)
    A.add(cyl(0.02, 0.02, 1.2, 5), "wood", hoe)
    A.add(box(0.18, 0.24, 0.03), "steel", hoe @ M(0, 0.55, -0.12, 0.3))


@asset("walker_lottery", "people2", note="bán vé số: lottery-ticket seller holding the ticket board in front, bucket hat; paint A = top, paint B = trousers")
def walker_lottery(A):
    t, hm, h, _ = pe_person(A, arms=((-1.1, -0.25), (-1.1, -0.25)), gender=0.2, height=1.63, hat="bucket", target_tris=380)
    b = M(0, 0.92, 0.38, -0.35)
    A.add(box(0.42, 0.32, 0.02), "#4a3a2a", b)
    for r, c in enumerate(("#e6b23a", "#e65a4a", "#5aa0e0", "#7cc06a")):
        A.add(box(0.38, 0.06, 0.01), c, b @ M(0, 0.11 - r * 0.075, 0.015))


@asset("walker_xeom_driver", "people2", note="xe ôm: motorbike-taxi driver standing by, half-shell helmet and jacket; paint A = jacket, paint B = helmet")
def walker_xeom_driver(A):
    t, hm, h, _ = pe_person(A, hair="short", bottom="#2c3442", t_bot=0, arms=((0.2, 0.1), (-0.2, 0.1)), gender=1.0, height=1.73,
                              hat="helmet", hat_col=W, target_tris=400)
    # Tint helmet with paint B
    A.add(sphere(0.124, 10, 6, y0=-0.12), W, hm @ M(0, 0.145, 0.005, -0.12, 0, 0, 0.96, 1.0, 1.1), tint=2)
    A.add(box(0.025, 0.32, 0.015), "#d8d8d8", t @ M(0, -0.02, 0.115))


@asset("walker_vendor_basket", "people2", note="bán rong: woman vendor, nón lá, a flat mẹt basket of fruit on her hip; paint A = top, paint B = trousers")
def walker_vendor_basket(A):
    t, hm, h, anc = pe_person(A, hair="bun", arms=((-0.6, -0.5), (0, 0)), gender=0.0, height=1.86, hat="nonla", target_tris=380)
    b = M(0.28, anc["y"]["waist"] + 0.02, 0.1, 0, 0, 0.12)
    A.add(cyl(0.24, 0.22, 0.05, 10), "rattan", b)
    for k in range(6):
        a = k * 1.05
        A.add(sphere(0.055, 5, 3), ("#e8b030", "#7ab048", "#d8483a")[k % 3], b @ M(sin(a) * 0.12, 0.05, cos(a) * 0.12))


@asset("walker_porter", "people2", note="cửu vạn: market porter with a big sack on the shoulder, cap; paint A = top, paint B = trousers")
def walker_porter(A):
    t, hm, h, anc = pe_person(A, hair=None, legs="rolled", stoop=0.1, sleeves="short", arms=((-0.3, -2.0), (0, 0)),
                              gender=1.0, height=1.70, hat="cap", target_tris=380)
    A.add(capsule(0.19, 0.36, 8, 4), "#c8b48a", M(0.16, anc["y"]["neck"] + 0.02, -0.02, 0.2, 0, 1.4, 1, 1, 0.8))


@asset("walker_guard", "people2", note="bảo vệ: security guard, plain uniform shirt, belt and peaked cap, no insignia; paint A = shirt, paint B = trousers and cap")
def walker_guard(A):
    t, hm, h, anc = pe_person(A, hair="short", arms=((0.1, 0.05), (-0.1, 0.05)), gender=1.0, height=1.69, target_tris=400)
    A.add(cyl(0.145, 0.145, 0.04, 10), "#2a2622", M(0, anc["y"]["waist"], 0, 0, 0, 0, 1, 1, 0.82))
    A.add(cyl(0.115, 0.105, 0.07, 10), W, hm @ M(0, 0.19, 0, -0.1), tint=2)
    A.add(cyl(0.11, 0.11, 0.018, 8), "#2a2622", hm @ M(0, 0.145, 0.07, -0.1, 0, 0, 0.85, 1, 0.6))


@asset("walker_monk", "people2", note="nhà sư: Mahāyāna monk (north / central) in a brown robe, shaved head, cloth bag")
def walker_monk(A):
    t, hm, h, _ = pe_person(A, top="#7a5e44", bottom="#7a5e44", t_top=0, t_bot=0, legs="robe", hair=None, gender=1.0, height=1.64, target_tris=360)
    A.add(box(0.16, 0.18, 0.05), "#8a7058", M(-0.22, 0.72, 0.05))
    A.add(box(0.025, 0.34, 0.02), "#8a7058", t @ M(-0.06, 0.02, 0.11, 0, 0, -0.5))


@asset("walker_monk_khmer", "people2", note="sư Khmer: Theravāda monk (Mekong) in a saffron robe, right shoulder bare, alms bowl")
def walker_monk_khmer(A):
    t, hm, h, _ = pe_person(A, top="#e08a1e", bottom="#e08a1e", t_top=0, t_bot=0, legs="robe", hair=None, sleeves="none",
                            arms=((-0.85, -0.35), (-0.85, -0.35)), gender=1.0, height=1.64, target_tris=360)
    A.add(box(0.32, 0.055, 0.24), "#d07a16", t @ M(0.0, 0.04, 0, 0, 0, 0.62))
    A.add(sphere(0.12, 8, 4, y0=-1, y1=0.2), "#2a2622", M(0, 0.88, 0.32))


@asset("walker_construction", "people2", note="thợ hồ: construction worker, nón lá over a face scarf, gloves, a mortar bucket; paint A = top, paint B = trousers")
def walker_construction(A):
    t, hm, h, _ = pe_person(A, arms=((0, 0.05), (0, 0)), face=False, gender=1.0, height=1.86, hat="nonla", face_mask=True, target_tris=380)
    for m in h:
        A.add(sphere(0.045, 5, 3), "#e0c840", m)
    A.add(cyl(0.14, 0.11, 0.24, 8), "rubber", M(0.28, 0.38, 0))
    A.add(cyl(0.13, 0.13, 0.02, 8), "#8a8680", M(0.28, 0.47, 0))
    A.add(box(0.012, 0.22, 0.012), "steel", M(0.28, 0.58, 0))


@asset("walker_tourist", "people2", note="khách du lịch ba lô: backpacker, big trekking pack, sun hat, shorts; paint A = T-shirt, paint B = backpack")
def walker_tourist(A):
    t, hm, h, _ = pe_person(A, bottom="#9a8a6a", t_bot=0, legs="shorts", sleeves="short", hair_c="#6a4a30", feet="#5a4a3a",
                            gender=0.7, height=1.69, hat="bucket", hat_col="#d8cfa8", target_tris=360)
    A.add(capsule(0.17, 0.38, 8, 4), W, t @ M(0, 0.08, -0.22, 0, 0, 0, 1.0, 1, 0.72), tint=2)
    A.add(cyl(0.10, 0.10, 0.36, 6), "#5a7a4a", t @ M(0, 0.46, -0.20, 0, 0, pi / 2))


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
    t, hm, h, anc = pe_person(A, top="#f8f6f0", bottom="#f8f6f0", t_top=0, t_bot=0, hair="long", arms=((0, 0), (-0.3, 0.08)),
                              gender=0.0, age=0.35, height=1.57, feet="#2a2622", target_tris=380)
    y = anc["y"]
    for z, w in ((0.11, 0.22), (-0.11, 0.24)):
        A.add(box(w, y["waist"] - y["ankle"] - 0.1, 0.02), "#f8f6f0", M(0, (y["waist"] + y["ankle"] + 0.1) * 0.5, z, 0.05 if z > 0 else -0.05))
    A.add(box(0.08, 0.26, 0.30), W, M(-0.22, y["waist"] - 0.06, 0.02), tint=1, bev=0.02)
    A.add(box(0.025, 0.38, 0.015), "#3a3430", t @ M(0.02, 0.0, 0.11, 0, 0, 0.7))


@asset("walker_school_boy", "people2", note="học sinh tiểu học: primary schoolboy, white shirt, blue trousers, red scarf, backpack; paint A = backpack")
def walker_school_boy(A):
    t, hm, h, _ = pe_person(A, top="#f7f5ef", bottom="#24304f", t_top=0, t_bot=0, sleeves="short", age=0.22, gender=1.0,
                            height=1.31, feet="#2a2622", target_tris=380)
    A.add(cone(0.06, 0.14, 3), "#d0312d", t @ M(0, 0.08, 0.10, pi, 0, 0, 1, 1, 0.3))
    A.add(box(0.24, 0.30, 0.13), W, t @ M(0, 0.0, -0.15), tint=1, bev=0.03)


@asset("walker_buffalo_herder", "people2", note="trẻ chăn trâu: boy with a switch and nón lá who walks beside a buffalo; paint A = top, paint B = shorts")
def walker_buffalo_herder(A):
    t, hm, h, _ = pe_person(A, legs="shorts", sleeves="short", feet=SKIN, arms=((-0.5, 0), (0, 0)), age=0.24, gender=1.0,
                            height=1.47, hat="nonla", target_tris=380)
    A.add(cyl(0.012, 0.008, 1.1, 4), "bamboo", h[0] @ M(0, 0.15, 0.35, 1.0))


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
