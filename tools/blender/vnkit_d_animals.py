"""divassets part "animals": pack animals2 (farm and village animals, groups, herders and riders), see vnkit_d.py.
Sizes from published field guides / breed notes: Vietnamese yellow cattle (bò vàng) 1.0-1.2 m at the withers, 250-350 kg;
swamp buffalo ~1.3-1.5 m withers; Mong Cai / Ba Xuyen pigs and the black Moi pig ~0.5-0.65 m; highland goat (Bach Thao
type) 0.6-0.7 m; Bac Ha / Northwest pony 1.2-1.35 m (FAO DAD-IS Viet Nam breed entries). Real orders kept:
cat < dog < goat < pig < cow < buffalo < horse (by bulk). Models face +z, origin at the centre on the ground."""
PACK = "animals2"
RN = random.Random(11)  # noqa: F821
HOOF, EYE = "#2a2622", "#15110e"


def quad(A, m, col, *, br, L, leg, hy, hz, hr, p=0.4, ear=("cone", 0.4, 0.04, 0.09), horn=None, hump=0.0, tail="down",
         tailc=None, snc=None, mz=1.0, mane=None, hoof=HOOF, lr=None, earc=None, beard=False, det=1, belly=None):
    """A four-legged animal under matrix m: body radius br and cylinder length L (z axis), leg height leg, head at (hy, hz)
    pitched p rad nose-down with skull radius hr, ears (kind cone|flat|drop, tilt, radius, length), horns 'buf'|'cow'|'goat'|None.
    det 1 = smooth single model (about 800 tris), det 0 = low detail for groups. Fixed coat colours, no paint."""
    i = 2 if det >= 1 else 1 if det > 0 else 0  # detail level: low (groups), mid (riders), full
    sg, rg = ((6, 3), (9, 5), (12, 6))[i]
    by, lr = leg + br * 0.9, lr or br * 0.2
    A.add(capsule(br, L, sg, rg), col, m @ M(0, by, 0, pi / 2, 0, 0))
    A.add(sphere(br * 1.03, sg, rg + 1), col, m @ M(0, by + br * 0.03, L / 2, 0, 0, 0, 1, 1.04, 0.92))
    A.add(sphere(br * 0.98, sg, rg + 1), col, m @ M(0, by + br * 0.03, -L / 2, 0, 0, 0, 0.96, 1.0, 1.0))
    if belly:
        A.add(sphere(br * 0.8, sg, 4), belly, m @ M(0, by - br * 0.35, 0, 0, 0, 0, 0.85, 0.7, (L + br) / (br * 0.8) * 0.5))
    ls = (4, 5, 6)[i]
    for x in (-br * 0.62, br * 0.62):
        for fr, z in ((1, L / 2), (0, -L / 2)):
            sx = 1 if x > 0 else -1
            if fr:
                P = [(x, by - br * 0.2, z), (x, leg * 0.5, z + 0.01), (x, leg * 0.2, z), (x, 0.045, z)]
            else:
                P = [(x, by - br * 0.1, z - br * 0.1), (x, leg * 0.6, z + br * 0.2), (x, leg * 0.28, z - br * 0.18), (x, 0.045, z - br * 0.05)]
            A.add(sweep(P, [lr * 1.7, lr * 1.1, lr * 0.8, lr * 0.75], ls), col, m)
            A.add(cyl(lr * 0.95, lr * 1.1, 0.07 if leg > 0.3 else 0.045, ls), hoof, m @ M(P[-1][0], 0.035, P[-1][2]))
    if hump:
        A.add(sphere(br * 0.5, (5, 6, 8)[i], (3, 4, 5)[i]), col, m @ M(0, by + br * 0.85, L * 0.35, 0, 0, 0, 1, hump, 1))
    sh, hd = (0, by + br * 0.3, L / 2), (0, hy, hz)
    mid = (0, (sh[1] + hy) / 2 + br * 0.1, (sh[2] + hz) / 2)
    A.add(sweep([sh, mid, hd], [br * 0.66, br * 0.5, hr * 0.9], (5, 6, 8)[i]), col, m)
    if mane:
        A.add(sweep([(0, sh[1] + br * 0.55, sh[2] - 0.03), (0, mid[1] + hr * 1.0, mid[2] - 0.05), (0, hy + hr * 0.85, hz - hr * 0.5)],
                    [0.04, 0.045, 0.035], 5), mane, m)
    hm = m @ M(0, hy, hz, p, 0, 0)
    A.add(sphere(hr, (5, 7, 9)[i], (3, 5, 6)[i]), col, hm @ M(0, 0, hr * 0.2, 0, 0, 0, 0.92, 0.95, 1.15))
    A.add(sphere(hr * 0.62, (4, 6, 7)[i], (3, 4, 5)[i]), snc or col, hm @ M(0, -hr * 0.2, hr * (0.9 + 0.3 * mz), 0, 0, 0, 1, 0.9, mz))
    if i:
        A.add(sphere(hr * 0.2, 5, 4), EYE, hm @ M(0, -hr * 0.2, hr * (1.0 + 0.7 * mz) + hr * 0.1))
    kind, tilt, er, el = ear
    for sx in (1, -1):
        if i:
            A.add(sphere(hr * 0.16, 5, 4), EYE, hm @ M(sx * hr * 0.62, hr * 0.3, hr * 0.5))
        if kind == "cone":
            A.add(cone(er, el, 5), earc or col, hm @ M(sx * hr * 0.7, hr * 0.5, -hr * 0.15, 0, 0, -sx * tilt))
        else:  # flat (cattle, horizontal) or drop (pig, dog: hanging)
            A.add(sphere(er * 1.6, 6, 4), earc or col, hm @ M(sx * hr * (0.95 if kind == "flat" else 0.75), hr * (0.35 if kind == "flat" else 0.2), -hr * 0.15,
                                                              0, 0, -sx * tilt, 1, 0.3, 0.8 if kind == "flat" else 1.0))
        if horn:
            P = {"buf": [(0.5, 0.7, 0), (1.9, 0.9, -0.3), (2.4, 0.9, -1.2), (1.7, 1.2, -1.8)],
                 "cow": [(0.5, 0.7, 0), (0.9, 1.2, 0), (0.8, 1.7, 0.1)],
                 "goat": [(0.3, 0.8, 0), (0.4, 1.6, -0.4), (0.4, 2.0, -1.2)]}[horn]
            A.add(sweep([(sx * a * hr, b * hr, c * hr) for a, b, c in P], [hr * 0.3, hr * 0.25, hr * 0.15, 0.01][:len(P)], (4, 5, 6)[i]), "#d8cfba", hm)
    if beard:
        A.add(cone(hr * 0.2, hr * 0.8, 4), tailc or col, hm @ M(0, -hr * 0.8, hr * 1.2, pi, 0, 0))
    z0 = -L / 2 - br * 0.8
    T = {"down": [(0, by + br * 0.5, z0), (0, by - br * 0.3, z0 - br * 0.3), (0, by - br * 1.1, z0 - br * 0.3)],
         "up": [(0, by + br * 0.5, z0), (0, by + br * 1.0, z0 - br * 0.2), (0, by + br * 1.5, z0 - br * 0.1)],
         "curl": [(0, by + br * 0.5, z0), (0, by + br * 1.0, z0 - br * 0.3), (0, by + br * 1.0, z0 - br * 0.1), (0, by + br * 0.7, z0)],
         "bush": [(0, by + br * 0.5, z0), (0, by + br * 0.4, z0 - br * 0.5), (0, by - br * 0.6, z0 - br * 0.6)]}[tail]
    k = br / 0.25
    A.add(sweep(T, [0.04 * k, 0.035 * k, 0.03 * k, 0.02][:len(T)] if tail != "bush" else [0.05, 0.07, 0.05], (4, 5, 5)[i]), tailc or col, m)
    if tail == "down":
        A.add(sphere(0.045 * k, 5, 4), tailc or col, m @ M(*T[-1]))


# ----------------------------------------------------------------------------------------------- cattle
COW = dict(br=0.3, L=0.5, leg=0.5, hy=0.98, hz=0.85, hr=0.15, p=0.5, ear=("flat", 0.2, 0.05, 0.1), horn="cow", hump=1.0,
           tailc="#6a4a2a", snc="#d9b88c", hoof="#4a3626", belly="#d8b078", earc="#a8743e")


@asset("cow_yellow", PACK, note="bò vàng: small tan Vietnamese cattle with a low hump and short horns, ~1.1 m at the withers, 1.9 m long")
def cow_yellow(A):
    quad(A, M(), "#c9964f", **COW)


@asset("cow_calf", PACK, note="bê: a yellow calf, ~0.65 m at the withers")
def cow_calf(A):
    quad(A, M(0, 0, 0, 0, 0, 0, 0.55), "#d8a862", **{**COW, "horn": None, "hr": 0.19, "hump": 0.6})


BUF = dict(br=0.5, L=1.2, leg=0.6, hy=1.0, hz=1.2, hr=0.22, p=0.5, ear=("flat", 0.25, 0.07, 0.15), horn="buf", mz=1.1,
           tailc="#3a3a40", snc="#5a5a60", hoof="#2a2a2c", earc="#3a3a40", belly="#55555b")


@asset("buffalo_calf", PACK, note="nghé: a grey buffalo calf with horn buds, ~0.8 m at the withers")
def buffalo_calf(A):
    quad(A, M(0, 0, 0, 0, 0, 0, 0.5), "#5a5a62", **{**BUF, "horn": None, "hr": 0.28, "hy": 1.0, "hz": 1.05, "leg": 0.7})


def graze(A, det=1):
    quad(A, M(), "#4a4a50", det=det, **{**BUF, "hy": 0.3, "hz": 1.6, "p": 1.15})


@asset("buffalo_graze", PACK, note="trâu gặm cỏ: a buffalo with its head down grazing, ~2.4 m")
def buffalo_graze(A):
    graze(A)


@asset("buffalo_rider", PACK, note="cưỡi trâu: the grazing buffalo with a small boy sitting on its back; a child in a yellow shirt and nón lá")
def buffalo_rider(A):
    graze(A, 0)
    sub = Asset("_", "_")  # a child (person scaled 0.7): hips on the back, legs sunk into the barrel = sitting astride
    person(sub, top="#d9a83a", bottom="#3b4a6b", t_top=0, t_bot=0, hair=None, hat="nonla", s=0.7)
    _graft(A, sub, M(0, 1.3, -0.1, -0.12))


# ----------------------------------------------------------------------------------------------- goats, pigs
def goat_at(A, m, col, kid=False):
    k = 0.6 if kid else 1.0
    quad(A, m @ M(0, 0, 0, 0, 0, 0, k), col, br=0.14, L=0.3, leg=0.24, hy=0.62, hz=0.4, hr=0.075, p=0.35, ear=("cone", 1.2, 0.035, 0.1),
         horn=None if kid else "goat", tail="up", beard=not kid, det=0, earc="#2a2220", hoof="#2a2220")


@asset("goat", PACK, note="dê núi: black-and-brown highland goat with swept horns and a beard, ~0.65 m")
def goat(A):
    goat_at(A, M(), "#4a3626")


@asset("goat_herd", PACK, note="đàn dê: 5 goats (black, brown, tan, white, a kid) on one 2.4 m base")
def goat_herd(A):
    for (x, z, ry, c, kid) in ((0, 0.5, 0.2, "#2f2824", 0), (0.7, -0.3, -0.9, "#6b4a30", 0), (-0.7, -0.2, 2.2, "#c9b48a", 0),
                               (0.3, -0.9, 1.4, "#e8e2d4", 0), (-0.3, 0.1, 0.8, "#4a3626", 1)):
        goat_at(A, M(x, 0, z, 0, ry, 0), c, kid)


def pig_at(A, m, col, black=False, s=1.0, det=1):
    quad(A, m @ M(0, 0, 0, 0, 0, 0, s), col, br=0.19 if not black else 0.16, L=0.36, leg=0.14, hy=0.34, hz=0.5, hr=0.11, p=0.5,
         ear=("drop", 0.9, 0.05, 0.09), tail="curl", snc="#d89a96" if not black else "#3a3430", mz=0.8, det=det,
         earc="#c98a88" if not black else "#1e1a18", hoof="#6a5a52", lr=0.04)


@asset("pig", PACK, note="lợn: a pinkish-grey pig with floppy ears and a curly tail, ~0.6 m tall, 1.1 m long")
def pig(A):
    pig_at(A, M(), "#d9aaa0")


@asset("pig_black", PACK, note="lợn đen / lợn mán: a smaller black highland pig with a bristly back, ~0.5 m")
def pig_black(A):
    pig_at(A, M(), "#2a2624", True, 0.9)
    A.add(box(0.04, 0.05, 0.4), "#15110e", M(0, 0.47, 0.0))


@asset("piglets", PACK, note="lợn con: a group of 4 piglets (pink, pink, spotted, black), 1.2 m base")
def piglets(A):
    for (x, z, ry, c) in ((0.3, 0.3, 0.4, "#e0b0a6"), (-0.3, 0.2, -0.6, "#e0b0a6"), (0.2, -0.3, 2.6, "#c9a090"), (-0.25, -0.35, 1.5, "#2a2624")):
        pig_at(A, M(x, 0, z, 0, ry, 0), c, c == "#2a2624", 0.42, 0)


# ----------------------------------------------------------------------------------------------- poultry
def hen_at(A, m, col="#a8683a"):
    A.add(sphere(0.12, 8, 6), col, m @ M(0, 0.2, 0, 0.2, 0, 0, 0.85, 0.9, 1.2))
    A.add(sphere(0.06, 6, 5), col, m @ M(0, 0.34, 0.13))
    A.add(cone(0.02, 0.06, 4), "#e8c33a", m @ M(0, 0.33, 0.2, pi / 2, 0, 0))
    A.add(box(0.015, 0.04, 0.05), "#d0312d", m @ M(0, 0.4, 0.13))
    A.add(cone(0.07, 0.15, 5), "#7a4a28", m @ M(0, 0.26, -0.17, -pi / 2 - 0.7, 0, 0))
    for sx in (1, -1):
        A.add(cyl(0.01, 0.01, 0.1, 4), "#e8c33a", m @ M(sx * 0.04, 0.05, 0))


def chick_at(A, m):
    A.add(sphere(0.05, 6, 5), "#f4d24a", m @ M(0, 0.06, 0))
    A.add(sphere(0.032, 5, 4), "#f4d24a", m @ M(0, 0.11, 0.05))
    A.add(cone(0.01, 0.025, 4), "#e8902a", m @ M(0, 0.105, 0.085, pi / 2, 0, 0))


@asset("chicken_flock", PACK, note="gà mẹ con: a hen with 5 chicks and a rooster, 1.4 m base")
def chicken_flock(A):
    hen_at(A, M(-0.2, 0, 0.1, 0, 0.5, 0))
    for i, (x, z) in enumerate(((0.05, 0.3), (-0.4, 0.4), (0.15, 0.0), (-0.45, -0.1), (0.0, -0.25))):
        chick_at(A, M(x, 0, z, 0, i * 1.3, 0))
    sub = Asset("_", "_")
    chicken(sub)
    _graft(A, sub, M(0.45, 0, -0.1, 0, -0.6, 0))


def duck_lo(A, m, col):
    A.add(sphere(0.15, 6, 4), col, m @ M(0, 0.16, 0, 0, 0, 0, 0.85, 0.8, 1.3))
    A.add(sphere(0.075, 5, 4), "#2f5a46" if col != "#f4f1e8" else col, m @ M(0, 0.33, 0.14))
    A.add(cone(0.035, 0.1, 4), "#e8902a", m @ M(0, 0.32, 0.23, pi / 2, 0, 0, 1, 1, 0.5))
    A.add(cone(0.05, 0.1, 4), col, m @ M(0, 0.22, -0.2, -pi / 2 - 0.5, 0, 0))
    A.add(box(0.1, 0.05, 0.08), "#e8902a", m @ M(0, 0.02, 0.03))


@asset("duck_flock", PACK, note="đàn vịt: 9 ducks (white and brown) in a loose V, as herded on the Red River / Mekong, ~3 m long")
def duck_flock(A):
    rn = random.Random(5)  # noqa: F821
    for i in range(9):
        k = (i + 1) // 2
        sd = 1 if i % 2 else -1
        x, z = sd * k * 0.3 + rn.uniform(-0.05, 0.05), 1.0 - k * 0.4 + rn.uniform(-0.05, 0.05) if i else 1.2
        duck_lo(A, M(x if i else 0, 0, z, 0, rn.uniform(-0.3, 0.3), 0, 1.35), "#f4f1e8" if i % 3 else "#b08a5a")


@asset("duck_herder", PACK, note="người chăn vịt: a man in a nón lá with a 3 m bamboo pole and a red cloth, behind the flock; paint A = shirt, B = trousers")
def duck_herder(A):
    t = person(A, hat="nonla", hair="short", s=1.0)
    A.add(sweep([(-0.36, 0.0, 0.2), (-0.4, 1.5, -0.05), (-0.46, 3.0, -0.35)], [0.03, 0.025, 0.015], 5), "bamboo")
    A.add(box(0.5, 0.32, 0.02), "#c0392b", M(-0.7, 2.85, -0.35, 0, 0.2, -0.15))
    A.add(box(0.25, 0.14, 0.02), "#f2c230", M(-0.62, 2.7, -0.35, 0, 0.2, -0.3))


# ----------------------------------------------------------------------------------------------- dogs, cats
def dog_at(A, col, snc, chest, ear):
    quad(A, M(), col, br=0.11, L=0.3, leg=0.22, hy=0.46, hz=0.3, hr=0.085, p=0.2, ear=("cone", 0.25, 0.04, 0.1), tail="curl",
         snc=snc, mz=0.9, lr=0.03, earc=ear, hoof=snc, belly=chest)


@asset("dog_yellow", PACK, note="chó vàng: the common sandy-yellow Vietnamese dog with a pale chest, ~0.55 m")
def dog_yellow(A):
    dog_at(A, "#d1a566", "#e8d0a0", "#efe0bc", "#b8884a")


@asset("dog_black", PACK, note="chó đen: a black village dog with a lighter muzzle, ~0.55 m")
def dog_black(A):
    dog_at(A, "#26221f", "#5a4c42", "#3a342f", "#15110e")


CAT, STRIPE, PINK = "#c98a4a", "#5a3a22", "#e8a8a0"


def arc_tail(A, dz):
    P = [(0.14 * sin(t), 0.03, dz - 0.12 * cos(t)) for t in [k * pi * 0.95 / 6 for k in range(7)]]
    A.add(sweep(P, [0.026 - 0.002 * k for k in range(7)], 6), CAT)
    A.add(sphere(0.019, 5, 4), STRIPE, M(*P[-1]))


def cat_head(A, m):
    A.add(sphere(0.06, 10, 7), CAT, m @ M(0, 0, 0, 0, 0, 0, 1.12, 0.95, 1))
    A.add(sphere(0.032, 7, 5), "#f0e0c8", m @ M(0, -0.022, 0.05, 0, 0, 0, 1.2, 0.8, 0.9))
    A.add(sphere(0.011, 4, 3), PINK, m @ M(0, -0.005, 0.082))
    for sx in (1, -1):
        A.add(cone(0.03, 0.065, 4), CAT, m @ M(sx * 0.04, 0.055, -0.005, 0, 0, -sx * 0.3))
        A.add(cone(0.018, 0.04, 4), PINK, m @ M(sx * 0.04, 0.053, 0.007, 0, 0, -sx * 0.3))
        A.add(sphere(0.012, 5, 4), "#b8c850", m @ M(sx * 0.03, 0.012, 0.05))
        A.add(sphere(0.006, 4, 3), EYE, m @ M(sx * 0.03, 0.012, 0.058))
    for k in (-1, 0, 1):
        A.add(box(0.008, 0.02, 0.008), STRIPE, m @ M(k * 0.02, 0.055, 0.035, -0.5, 0, 0))


@asset("cat", PACK, note="mèo mướp: an orange-brown tabby cat sitting with a curled tail, ~0.3 m")
def cat(A):
    A.add(lathe([(0.0, 0.0), (0.07, 0.004), (0.098, 0.05), (0.092, 0.12), (0.07, 0.19), (0.045, 0.235), (0.0, 0.25)], 12), CAT, M(0, 0, -0.025, 0.08, 0, 0))
    A.add(sphere(0.058, 8, 6), "#f0e0c8", M(0, 0.12, 0.05, 0, 0, 0, 0.9, 1.3, 0.6))
    cat_head(A, M(0, 0.285, 0.04, 0.12, 0, 0))
    for sx in (1, -1):
        A.add(sphere(0.062, 8, 6), CAT, M(sx * 0.075, 0.065, -0.04, 0, 0, 0, 0.75, 1.05, 1.15))
        A.add(sweep([(sx * 0.035, 0.17, 0.06), (sx * 0.035, 0.09, 0.085), (sx * 0.035, 0.02, 0.09)], [0.026, 0.022, 0.02], 6), CAT)
        A.add(sphere(0.026, 6, 4), "#f0e0c8", M(sx * 0.035, 0.016, 0.1, 0, 0, 0, 1, 0.7, 1.3))
        for k in range(4):
            A.add(box(0.012, 0.035, 0.018), STRIPE, M(sx * 0.1, 0.05 + k * 0.045, -0.05 + (k % 2) * 0.02, 0, 0, sx * 0.1))
    arc_tail(A, 0.0)


@asset("cat_lying", PACK, note="mèo nằm: an orange-brown tabby cat lying with its head on its paws, ~0.45 m long")
def cat_lying(A):
    A.add(sphere(0.09, 10, 7), CAT, M(0, 0.07, -0.05, 0, 0, 0, 1.0, 0.8, 1.7))
    A.add(sphere(0.07, 8, 6), CAT, M(0, 0.065, 0.08, 0, 0, 0, 1.0, 0.9, 1.0))
    cat_head(A, M(0.015, 0.075, 0.19, 0.2, 0.15, 0))
    for sx in (1, -1):
        A.add(capsule(0.02, 0.08, 6, 3), CAT, M(sx * 0.035, 0.025, 0.2, pi / 2, 0, 0))
        A.add(sphere(0.03, 6, 4), "#f0e0c8", M(sx * 0.035, 0.022, 0.255, 0, 0, 0, 1, 0.7, 1.2))
    for k in range(5):
        A.add(box(0.15, 0.012, 0.018), STRIPE, M(0, 0.133 - abs(k - 2) * 0.006, -0.14 + k * 0.05))
    arc_tail(A, -0.06)


# ----------------------------------------------------------------------------------------------- horses
def horse_body(A, det=1):
    quad(A, M(), "#7a4a2a", det=det, br=0.27, L=0.85, leg=0.72, hy=1.45, hz=0.95, hr=0.13, p=0.7, ear=("cone", 0.2, 0.035, 0.11), tail="bush",
         tailc="#1e1a18", mane="#1e1a18", mz=1.5, lr=0.055, snc="#4a342a", hoof="#2a2622", earc="#6a4228", belly="#8a5a34")


@asset("horse", PACK, note="ngựa: small northern highland horse, bay-brown with black mane and tail, saddle-less, ~1.3 m at the withers")
def horse(A):
    horse_body(A)


@asset("horse_rider", PACK, note="ngựa Bắc Hà: the horse with a man in a nón lá riding astride on a red saddle cloth")
def horse_rider(A):
    horse_body(A, 0)
    A.add(box(0.5, 0.05, 0.62), "#b3262e", M(0, 1.3, 0), bev=0.015)
    for sx in (1, -1):
        A.add(box(0.03, 0.3, 0.55), "#b3262e", M(sx * 0.27, 1.14, 0, 0, 0, -sx * 0.12))
        A.add(box(0.032, 0.04, 0.56), "#f2c230", M(sx * 0.285, 1.0, 0, 0, 0, -sx * 0.12))
    A.add(capsule(0.17, 0.3, 10, 5), "#2f6f8f", M(0, 1.72, -0.05, 0.08, 0, 0, 1, 1, 0.85))
    A.add(cyl(0.2, 0.2, 0.08, 10), "#3b4252", M(0, 1.42, -0.04))
    sub = Asset("_", "_")
    head(sub, 0, None, HAIR, "nonla", 0.55)
    _graft(A, sub, M(0, 2.17, 0))
    for sx in (1, -1):  # legs astride: thigh out over the barrel, shin hanging beside it
        A.add(sweep([(sx * 0.13, 1.42, -0.05), (sx * 0.34, 1.34, 0.08), (sx * 0.38, 1.1, 0.1), (sx * 0.34, 0.9, 0.08)], [0.085, 0.075, 0.06, 0.05], 6), "#3b4252")
        A.add(box(0.09, 0.07, 0.2), DARK, M(sx * 0.34, 0.86, 0.13), bev=0.02)
        A.add(sweep([(sx * 0.2, 1.85, 0), (sx * 0.22, 1.65, 0.26), (sx * 0.1, 1.52, 0.5)], [0.055, 0.05, 0.04], 6), "#2f6f8f")
        A.add(sphere(0.05, 6, 4), SKIN, M(sx * 0.1, 1.52, 0.5))


LIFE.update({  # hours: animals graze / are herded in daylight
    "cow_yellow": {"cls": "animal", "regions": ["central_coast", "south_east", "highlands", "mekong", "red_river"], "where": ["field", "village", "highland"], "hours": [6, 18], "group": [1, 4], "share": 0.4},
    "cow_calf": {"cls": "animal", "regions": ["central_coast", "south_east", "highlands", "mekong", "red_river"], "where": ["field", "village"], "hours": [6, 18], "group": [1, 2], "share": 0.15},
    "buffalo_calf": {"cls": "animal", "regions": ["red_river", "north_mountains", "central_coast"], "where": ["field", "village"], "hours": [6, 18], "group": [1, 2], "share": 0.15},
    "buffalo_graze": {"cls": "animal", "regions": ["red_river", "north_mountains", "central_coast", "mekong"], "where": ["field", "village", "wetland"], "hours": [6, 18], "group": [1, 3], "share": 0.4, "sticker": ["main", "buffalo_graze", 0]},
    "buffalo_rider": {"cls": "animal", "regions": ["red_river", "north_mountains", "central_coast"], "where": ["field", "village"], "months": [5, 6, 7, 8, 9, 10], "hours": [14, 18], "group": [1, 1], "share": 0.15},
    "goat": {"cls": "animal", "regions": ["north_mountains", "highlands", "central_coast"], "where": ["highland", "village", "field"], "hours": [6, 18], "group": [1, 3], "share": 0.3},
    "goat_herd": {"cls": "animal", "regions": ["north_mountains", "highlands"], "where": ["highland", "field"], "hours": [7, 17], "group": [1, 2], "share": 0.35},
    "pig": {"cls": "animal", "regions": ["red_river", "south_east", "mekong", "central_coast"], "where": ["village", "field"], "hours": [6, 19], "group": [1, 3], "share": 0.4},
    "pig_black": {"cls": "animal", "regions": ["north_mountains", "highlands"], "where": ["village", "highland", "forest"], "hours": [6, 19], "group": [1, 3], "share": 0.4},
    "piglets": {"cls": "animal", "regions": ["north_mountains", "highlands", "red_river"], "where": ["village", "highland"], "hours": [6, 19], "group": [1, 2], "share": 0.3},
    "chicken_flock": {"cls": "animal", "regions": None, "where": ["village", "field", "highland"], "hours": [5, 18], "group": [1, 3], "share": 0.5},
    "duck_flock": {"cls": "animal", "regions": ["red_river", "mekong"], "where": ["field", "river", "wetland"], "hours": [6, 17], "group": [1, 2], "share": 0.4, "sticker": ["main", "ducks", 0]},
    "duck_herder": {"cls": "people", "regions": ["red_river", "mekong"], "where": ["field", "river", "wetland"], "hours": [6, 17], "group": [1, 1], "share": 0.3},
    "dog_yellow": {"cls": "animal", "regions": None, "where": ["village", "town", "city", "field"], "hours": None, "group": [1, 2], "share": 0.5},
    "dog_black": {"cls": "animal", "regions": None, "where": ["village", "town", "city", "highland"], "hours": None, "group": [1, 2], "share": 0.3},
    "cat": {"cls": "animal", "regions": None, "where": ["village", "town", "city", "market"], "hours": None, "group": [1, 1], "share": 0.4},
    "cat_lying": {"cls": "animal", "regions": None, "where": ["village", "town", "city", "market"], "hours": [8, 22], "group": [1, 1], "share": 0.3},
    "horse": {"cls": "animal", "regions": ["north_mountains", "highlands"], "where": ["highland", "village", "field"], "hours": [6, 18], "group": [1, 2], "share": 0.3, "sticker": ["r", "horse", 0]},
    "horse_rider": {"cls": "animal", "regions": ["north_mountains", "highlands"], "where": ["highland", "village", "market"], "hours": [6, 17], "group": [1, 2], "share": 0.15, "sticker": ["r", "horse", 1]},
})
