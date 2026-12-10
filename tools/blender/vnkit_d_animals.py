"""divassets part "animals": pack animals2 (farm and village animals, groups, herders and riders), see vnkit_d.py.
Rebuilt via Blender Voxel-Sculpt + Smooth -> Decimate Retopo -> Cycles Selected-to-Active AO & Normal Bake
(1,500-3,500 tris LOD0, anatomical silhouettes, Cycles-baked cavity/normal relief, _RM roughness/metalness).
Preserves M2B MakeHuman mh_rider / mh_figure calls on buffalo_rider, duck_herder, and horse_rider.
"""
import math as _amath
import bmesh as _abm
from mathutils import Vector as _AV, Matrix as _AM

PACK = "animals2"
RN = random.Random(11)  # noqa: F821
HOOF, EYE = "#2a2622", "#15110e"

if "_org_sculpt_bake" not in globals():
    _wsrc = open(os.path.join(HERE, "vnkit_d_wild.py")).read()  # noqa: F821
    _s0 = _wsrc.index("# --- ORGANIC SCULPT ENGINE START ---")
    _s1 = _wsrc.index("# --- ORGANIC SCULPT ENGINE END ---")
    exec(compile(_wsrc[_s0:_s1], "vnkit_d_wild.py:sculpt", "exec"))  # noqa: S102


def quad(A, m, col, *, br, L, leg, hy, hz, hr, p=0.4, ear=("cone", 0.4, 0.04, 0.09), horn=None, hump=0.0, tail="down",
         tailc=None, snc=None, mz=1.0, mane=None, hoof=HOOF, lr=None, earc=None, beard=False, det=1, belly=None,
         target_tris=None):
    """Sculpted & Cycles-baked quadruped under matrix m (1,600-2,500 tris single, ~480-600 tris in herds/riders)."""
    tris = target_tris or (1850 if det >= 1 else 520)
    by = leg + br * 0.90
    lr = lr or br * 0.20

    bm = _org_bm()
    # Barrel ribcage + pelvis + shoulder mass
    _org_ell(bm, 0, by, 0, br * 0.96, br * 1.02, L * 0.56 + br * 0.35)
    _org_ell(bm, 0, by + br * 0.04, L * 0.44, br * 0.94, br * 0.98, br * 0.90)
    _org_ell(bm, 0, by + br * 0.02, -L * 0.44, br * 0.92, br * 0.95, br * 0.92)
    if hump:
        _org_ell(bm, 0, by + br * 0.85, L * 0.34, br * 0.48, br * 0.50 * hump, br * 0.56, rx_a=-0.15)
    if mane:
        _org_ell(bm, 0, by + br * 0.45, L * 0.48, br * 0.28, br * 0.42, br * 0.32, rx_a=0.35)

    # 4 articulated legs (shoulder/thigh muscle + knee/hock + cannon + fetlock)
    for x in (-br * 0.62, br * 0.62):
        for fr, z in ((1, L * 0.46), (0, -L * 0.46)):
            if fr:
                _org_ell(bm, x * 0.92, by - br * 0.15, z, lr * 1.55, br * 0.48, lr * 1.85, rx_a=-0.15)
                P = [(x, by - br * 0.18, z), (x, leg * 0.52, z - 0.01), (x, leg * 0.22, z + 0.01), (x, 0.04, z + 0.015)]
                R = [lr * 1.45, lr * 1.05, lr * 0.82, lr * 0.85]
            else:
                _org_ell(bm, x * 0.95, by - br * 0.10, z - br * 0.06, lr * 1.75, br * 0.52, lr * 2.1, rx_a=0.22)
                P = [(x, by - br * 0.12, z - br * 0.08), (x, leg * 0.62, z + br * 0.16), (x, leg * 0.30, z - br * 0.14), (x, 0.04, z - 0.04)]
                R = [lr * 1.60, lr * 1.15, lr * 0.85, lr * 0.85]
            _org_tube(bm, P, R, 8)

    # Neck + cranium + tapered muzzle
    sh = (0, by + br * 0.28, L * 0.48)
    hd = (0, hy, hz)
    mid = (0, (sh[1] + hy) * 0.5 + br * 0.10, (sh[2] + hz) * 0.5)
    _org_tube(bm, [sh, mid, hd], [br * 0.64, br * 0.48, hr * 0.88], 10)
    hm_l = M(0, hy, hz, p, 0, 0)
    h_cr = tuple(hm_l @ _AV((0, 0, hr * 0.20)))
    _org_ell(bm, h_cr[0], h_cr[1], h_cr[2], hr * 0.92, hr * 0.95, hr * 1.15, rx_a=p)
    h_mz = tuple(hm_l @ _AV((0, -hr * 0.20, hr * (0.88 + 0.30 * mz))))
    _org_ell(bm, h_mz[0], h_mz[1], h_mz[2], hr * 0.60, hr * 0.54, hr * 0.62 * mz, rx_a=p)

    # Tail welded into body when "curl"/"up" or thick, else separate swept tail
    z0 = -L * 0.5 - br * 0.78
    T = {"down": [(0, by + br * 0.50, z0), (0, by - br * 0.25, z0 - br * 0.28), (0, by - br * 1.05, z0 - br * 0.28)],
         "up": [(0, by + br * 0.50, z0), (0, by + br * 1.00, z0 - br * 0.20), (0, by + br * 1.45, z0 - br * 0.10)],
         "curl": [(0, by + br * 0.50, z0), (0, by + br * 1.00, z0 - br * 0.30), (0, by + br * 1.00, z0 - br * 0.10), (0, by + br * 0.70, z0)],
         "bush": [(0, by + br * 0.50, z0), (0, by + br * 0.40, z0 - br * 0.50), (0, by - br * 0.55, z0 - br * 0.60)]}[tail]
    k_sc = br / 0.25
    if tail in ("up", "bush"):
        t_rad = [0.055 * k_sc, 0.075 * k_sc, 0.055 * k_sc] if tail == "bush" else [0.045 * k_sc, 0.036 * k_sc, 0.025 * k_sc]
        _org_tube(bm, T, t_rad, 7)

    vx = max(0.004, min(0.030, (L + br * 2) * (0.022 if tris < 400 else 0.012)))
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=tris, voxel_size=vx, smooth_iters=3, sculpt_fn=lambda x, y, z: (x, max(0.0, y), z))

    hm_inv = hm_l.inverted_safe()
    hoof_h = 0.07 if leg > 0.3 else 0.045

    def coat(x, y, z, nx, ny, nz):
        if y < hoof_h:
            return (hoof, 0.42, 0.0)
        if tail in ("up", "bush") and z < z0 - br * 0.06:
            return (tailc or col, 0.88, 0.0)
        if snc or True:
            lp = hm_inv @ _AV((x, y, z))
            if lp.z > hr * (0.7 + 0.25 * mz):
                if lp.z > hr * (1.0 + 0.55 * mz) and lp.y < 0.0:
                    return (EYE, 0.15, 0.0)
                if snc:
                    return (snc, 0.55, 0.0)
        if belly and ny < -0.30 and y < by - br * 0.15 and abs(x) < br * 0.72:
            return (belly, 0.86, 0.0)
        return (col, 0.86, 0.0)

    _org_emit(A, V, F, ao, vn, coat, rough=0.86, m=m)

    # Secondary crisp anatomical parts: tail (down/curl), mane ridge, beard, ears, horns, eyes
    if tail in ("down", "curl"):
        _org_part(A, sweep(T, [0.04 * k_sc, 0.035 * k_sc, 0.03 * k_sc, 0.022 * k_sc][:len(T)], 6),
                  tailc or col, m, rough=0.88)
        if tail == "down":
            _org_part(A, sphere(0.045 * k_sc, 6, 4), tailc or col, m @ M(*T[-1]), rough=0.88)
    if mane:
        _org_part(A, sweep([(0, sh[1] + br * 0.55, sh[2] - 0.03), (0, mid[1] + hr * 1.0, mid[2] - 0.05),
                            (0, hy + hr * 0.85, hz - hr * 0.5)], [0.045, 0.05, 0.038], 6), mane, m, rough=0.90)
    hm = m @ hm_l
    kind, tilt, er, el = ear
    esg = 4 if det <= 0 else 6
    for sx in (1, -1):
        _org_part(A, sphere(hr * 0.16, 4 if det <= 0 else 6, 3 if det <= 0 else 4), EYE, hm @ M(sx * hr * 0.62, hr * 0.3, hr * 0.5), rough=0.06)
        if kind == "cone":
            _org_part(A, cone(er, el, esg), earc or col, hm @ M(sx * hr * 0.7, hr * 0.5, -hr * 0.15, 0, 0, -sx * tilt), rough=0.85)
        else:
            _org_part(A, sphere(er * 1.6, esg + 1, 4 if det <= 0 else 5), earc or col,
                      hm @ M(sx * hr * (0.95 if kind == "flat" else 0.75), hr * (0.35 if kind == "flat" else 0.2), -hr * 0.15,
                             0, 0, -sx * tilt, 1, 0.3, 0.8 if kind == "flat" else 1.0), rough=0.85)
        if horn:
            P_h = {"buf": [(0.5, 0.7, 0), (1.9, 0.9, -0.3), (2.4, 0.9, -1.2), (1.7, 1.2, -1.8)],
                   "cow": [(0.5, 0.7, 0), (0.9, 1.2, 0), (0.8, 1.7, 0.1)],
                   "goat": [(0.3, 0.8, 0), (0.4, 1.6, -0.4), (0.4, 2.0, -1.2)]}[horn]
            _org_part(A, sweep([(sx * a * hr, b * hr, c * hr) for a, b, c in P_h],
                               [hr * 0.3, hr * 0.25, hr * 0.15, 0.01][:len(P_h)], esg), "#d8cfba", hm, rough=0.34)
    if beard:
        _org_part(A, cone(hr * 0.2, hr * 0.8, 4 if det <= 0 else 5), tailc or col, hm @ M(0, -hr * 0.8, hr * 1.2, pi, 0, 0), rough=0.90)


# ----------------------------------------------------------------------------------------------- cattle
COW = dict(br=0.3, L=0.5, leg=0.5, hy=0.98, hz=0.85, hr=0.15, p=0.5, ear=("flat", 0.2, 0.05, 0.1), horn="cow", hump=1.0,
           tailc="#6a4a2a", snc="#d9b88c", hoof="#4a3626", belly="#d8b078", earc="#a8743e")


@asset("cow_yellow", PACK, note="bò vàng: small tan Vietnamese cattle with a low hump and short horns, ~1.1 m at the withers, 1.9 m long")
def cow_yellow(A):
    quad(A, M(), "#c9964f", target_tris=2100, **COW)


@asset("cow_calf", PACK, note="bê: a yellow calf, ~0.65 m at the withers")
def cow_calf(A):
    quad(A, M(0, 0, 0, 0, 0, 0, 0.55), "#d8a862", target_tris=1850, **{**COW, "horn": None, "hr": 0.19, "hump": 0.6})


BUF = dict(br=0.5, L=1.2, leg=0.6, hy=1.0, hz=1.2, hr=0.22, p=0.5, ear=("flat", 0.25, 0.07, 0.15), horn="buf", mz=1.1,
           tailc="#3a3a40", snc="#5a5a60", hoof="#2a2a2c", earc="#3a3a40", belly="#55555b")


@asset("buffalo_calf", PACK, note="nghé: a grey buffalo calf with horn buds, ~0.8 m at the withers")
def buffalo_calf(A):
    quad(A, M(0, 0, 0, 0, 0, 0, 0.5), "#5a5a62", target_tris=1850, **{**BUF, "horn": None, "hr": 0.28, "hy": 1.0, "hz": 1.05, "leg": 0.7})


def graze(A, det=1, tris=2150):
    quad(A, M(), "#4a4a50", det=det, target_tris=tris, **{**BUF, "hy": 0.32, "hz": 1.6, "p": 1.15})


@asset("buffalo_graze", PACK, note="trâu gặm cỏ: a buffalo with its head down grazing, ~2.4 m")
def buffalo_graze(A):
    graze(A, 1, 2250)


@asset("buffalo_rider", PACK, note="cưỡi trâu: the grazing buffalo with a small boy sitting on its back; a child in a yellow shirt and nón lá")
def buffalo_rider(A):
    graze(A, 1, 1950)
    mh_rider(A, -0.1, 1.38, reach=0.35, bar_y=1.55, lean=0.12, hat="nonla", t_shirt=0, shirt="#d9a83a", pants="#3b4a6b",
             age=0.18, scale=0.72, leg_spread=0.38, foot_y=0.88, foot_z=0.12, mask=False, target_tris=300)  # noqa: F821


# ----------------------------------------------------------------------------------------------- goats, pigs
def goat_at(A, m, col, kid=False, det=0, tris=1750):
    k = 0.6 if kid else 1.0
    quad(A, m @ M(0, 0, 0, 0, 0, 0, k), col, br=0.14, L=0.3, leg=0.24, hy=0.62, hz=0.4, hr=0.075, p=0.35, ear=("cone", 1.2, 0.035, 0.1),
         horn=None if kid else "goat", tail="up", beard=not kid, det=det, earc="#2a2220", hoof="#2a2220", target_tris=tris)


@asset("goat", PACK, note="dê núi: black-and-brown highland goat with swept horns and a beard, ~0.65 m")
def goat(A):
    goat_at(A, M(), "#4a3626", det=1, tris=1850)


@asset("goat_herd", PACK, note="đàn dê: 5 goats (black, brown, tan, white, a kid) on one 2.4 m base")
def goat_herd(A):
    for (x, z, ry, c, kid) in ((0, 0.5, 0.2, "#2f2824", 0), (0.7, -0.3, -0.9, "#6b4a30", 0), (-0.7, -0.2, 2.2, "#c9b48a", 0),
                               (0.3, -0.9, 1.4, "#e8e2d4", 0), (-0.3, 0.1, 0.8, "#4a3626", 1)):
        goat_at(A, M(x, 0, z, 0, ry, 0), c, kid, tris=240)


def pig_at(A, m, col, black=False, s=1.0, det=1, tris=1850):
    quad(A, m @ M(0, 0, 0, 0, 0, 0, s), col, br=0.19 if not black else 0.16, L=0.36, leg=0.14, hy=0.29, hz=0.39, hr=0.12, p=0.45,
         ear=("drop", 0.9, 0.05, 0.09), tail="curl", snc="#d89a96" if not black else "#3a3430", mz=0.85, det=det,
         earc="#c98a88" if not black else "#1e1a18", hoof="#6a5a52", lr=0.04, target_tris=tris)


@asset("pig", PACK, note="lợn: a pinkish-grey pig with floppy ears and a curly tail, ~0.6 m tall, 1.1 m long")
def pig(A):
    pig_at(A, M(), "#d9aaa0", tris=1900)


@asset("pig_black", PACK, note="lợn đen / lợn mán: a smaller black highland pig with a bristly back, ~0.5 m")
def pig_black(A):
    pig_at(A, M(), "#2a2624", True, 0.9, tris=1850)
    _org_part(A, box(0.04, 0.05, 0.4), "#15110e", M(0, 0.47, 0.0), rough=0.92)


@asset("piglets", PACK, note="lợn con: a group of 4 piglets (pink, pink, spotted, black), 1.2 m base")
def piglets(A):
    for (x, z, ry, c) in ((0.3, 0.3, 0.4, "#e0b0a6"), (-0.3, 0.2, -0.6, "#e0b0a6"), (0.2, -0.3, 2.6, "#c9a090"), (-0.25, -0.35, 1.5, "#2a2624")):
        pig_at(A, M(x, 0, z, 0, ry, 0), c, c == "#2a2624", 0.42, 0, tris=480)


# ----------------------------------------------------------------------------------------------- poultry
def hen_at(A, m, col="#a8683a", rooster=False, tris=680):
    sc = 1.22 if rooster else 1.0
    bm = _org_bm()
    _org_ell(bm, 0, 0.20 * sc, 0, 0.10 * sc, 0.11 * sc, 0.145 * sc, rx_a=0.2)
    _org_tube(bm, [(0, 0.25 * sc, 0.08 * sc), (0, 0.34 * sc, 0.13 * sc)], [0.072 * sc, 0.055 * sc], 8)
    _org_ell(bm, 0, 0.34 * sc, 0.13 * sc, 0.06 * sc, 0.06 * sc, 0.065 * sc)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=tris, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, col, rough=0.84, m=m)
    _org_part(A, cone(0.02 * sc, 0.06 * sc, 5), "#e8c33a", m @ M(0, 0.33 * sc, 0.20 * sc, pi / 2, 0, 0), rough=0.38)
    _org_part(A, box(0.016 * sc, 0.048 * sc, 0.06 * sc), "#d0312d", m @ M(0, 0.40 * sc, 0.13 * sc), bev=0.004 * sc, rough=0.55)
    if rooster:
        _org_part(A, sphere(0.022, 5, 4), "#d0312d", m @ M(0, 0.41, 0.19), rough=0.55)
        for i in range(4):
            _org_part(A, sweep([(0, 0.34, -0.12), (0, 0.5 + i * 0.03, -0.22 - i * 0.02), (0, 0.42, -0.3 - i * 0.02)],
                               [0.03, 0.025, 0.01], 4), "#1f3a2a" if i % 2 else "#2a2622", m, rough=0.45)
    else:
        _org_part(A, cone(0.07, 0.15, 5), "#7a4a28", m @ M(0, 0.26, -0.17, -pi / 2 - 0.7, 0, 0), rough=0.84)
    for sx in (1, -1):
        _org_part(A, cyl(0.01 * sc, 0.01 * sc, 0.10 * sc, 4), "#e8c33a", m @ M(sx * 0.04 * sc, 0.05 * sc, 0), rough=0.55)
        _org_part(A, sphere(0.01 * sc, 4, 3), EYE, m @ M(sx * 0.035 * sc, 0.36 * sc, 0.16 * sc), rough=0.06)


def chick_at(A, m):
    _org_part(A, sphere(0.05, 7, 5), "#f4d24a", m @ M(0, 0.055, 0), rough=0.90)
    _org_part(A, sphere(0.032, 6, 4), "#f4d24a", m @ M(0, 0.11, 0.05), rough=0.90)
    _org_part(A, cone(0.01, 0.025, 4), "#e8902a", m @ M(0, 0.105, 0.085, pi / 2, 0, 0), rough=0.38)


@asset("chicken_flock", PACK, note="gà mẹ con: a hen with 5 chicks and a rooster, 1.4 m base")
def chicken_flock(A):
    hen_at(A, M(-0.2, 0, 0.1, 0, 0.5, 0), tris=680)
    for i, (x, z) in enumerate(((0.05, 0.3), (-0.4, 0.4), (0.15, 0.0), (-0.45, -0.1), (0.0, -0.25))):
        chick_at(A, M(x, 0, z, 0, i * 1.3, 0))
    hen_at(A, M(0.45, 0, -0.1, 0, -0.6, 0), col="#b8562a", rooster=True, tris=760)


def duck_sub(col):
    sub = Asset("_", "_")  # noqa: F821
    bm = _org_bm()
    _org_ell(bm, 0, 0.16, 0, 0.128, 0.12, 0.195)
    _org_tube(bm, [(0, 0.22, 0.11), (0, 0.32, 0.14)], [0.06, 0.05], 8)
    _org_ell(bm, 0, 0.33, 0.14, 0.075, 0.075, 0.08)
    _org_tube(bm, [(0, 0.19, -0.15), (0, 0.24, -0.26)], [0.05, 0.02], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=260, smooth_iters=3)
    hc = "#2f5a46" if col != "#f4f1e8" else col
    _org_emit(sub, V, F, ao, vn, lambda x, y, z, nx, ny, nz: hc if y > 0.26 and z > 0.05 else col, rough=0.80)
    _org_part(sub, cone(0.035, 0.1, 4), "#e8902a", M(0, 0.32, 0.23, pi / 2, 0, 0, 1, 1, 0.5), rough=0.38)
    _org_part(sub, box(0.1, 0.04, 0.08), "#e8902a", M(0, 0.02, 0.03), rough=0.55)
    return sub


@asset("duck_flock", PACK, note="đàn vịt: 9 ducks (white and brown) in a loose V, as herded on the Red River / Mekong, ~3 m long")
def duck_flock(A):
    rn = random.Random(5)  # noqa: F821
    dw, db = duck_sub("#f4f1e8"), duck_sub("#b08a5a")
    for i in range(9):
        k = (i + 1) // 2
        sd = 1 if i % 2 else -1
        x, z = sd * k * 0.3 + rn.uniform(-0.05, 0.05), 1.0 - k * 0.4 + rn.uniform(-0.05, 0.05) if i else 1.2
        _org_graft(A, dw if i % 3 else db, M(x if i else 0, 0, z, 0, rn.uniform(-0.3, 0.3), 0, 1.35))


@asset("duck_herder", PACK, note="người chăn vịt: a man in a nón lá with a 3 m bamboo pole and a red cloth, behind the flock; paint A = shirt, B = trousers")
def duck_herder(A):
    mh_figure(A, hat="nonla", hair="short", gender=1.0, height=1.82, arms=((0.0, 0.0), (-0.55, -0.05)), target_tris=400)  # noqa: F821
    _org_part(A, sweep([(-0.36, 0.0, 0.2), (-0.4, 1.5, -0.05), (-0.46, 3.0, -0.35)], [0.032, 0.025, 0.015], 7), "bamboo", rough=0.62)
    _org_part(A, box(0.5, 0.32, 0.025), "#c0392b", M(-0.7, 2.85, -0.35, 0, 0.2, -0.15), bev=0.006, rough=0.88)
    _org_part(A, box(0.25, 0.14, 0.025), "#f2c230", M(-0.62, 2.7, -0.35, 0, 0.2, -0.3), bev=0.005, rough=0.88)


# ----------------------------------------------------------------------------------------------- dogs, cats
def dog_at(A, col, snc, chest, ear):
    quad(A, M(), col, br=0.11, L=0.3, leg=0.22, hy=0.46, hz=0.3, hr=0.085, p=0.2, ear=("cone", 0.25, 0.04, 0.1), tail="curl",
         snc=snc, mz=0.9, lr=0.03, earc=ear, hoof=snc, belly=chest, target_tris=1850)


@asset("dog_yellow", PACK, note="chó vàng: the common sandy-yellow Vietnamese dog with a pale chest, ~0.55 m")
def dog_yellow(A):
    dog_at(A, "#d1a566", "#e8d0a0", "#efe0bc", "#b8884a")


@asset("dog_black", PACK, note="chó đen: a black village dog with a lighter muzzle, ~0.55 m")
def dog_black(A):
    dog_at(A, "#26221f", "#5a4c42", "#3a342f", "#15110e")


CAT, STRIPE, PINK = "#c98a4a", "#5a3a22", "#e8a8a0"


def arc_tail(A, dz):
    P = [(0.14 * sin(t), 0.03, dz - 0.12 * cos(t)) for t in [k * pi * 0.95 / 6 for k in range(7)]]
    _org_part(A, sweep(P, [0.026 - 0.002 * k for k in range(7)], 7), CAT, rough=0.86)
    _org_part(A, sphere(0.020, 6, 4), STRIPE, M(*P[-1]), rough=0.86)


def cat_head(A, m):
    _org_part(A, sphere(0.010, 5, 4), PINK, m @ M(0, -0.006, 0.068), rough=0.45)
    for sx in (1, -1):
        _org_part(A, cone(0.028, 0.062, 5), CAT, m @ M(sx * 0.038, 0.052, -0.005, 0, 0, -sx * 0.28), rough=0.86)
        _org_part(A, cone(0.016, 0.038, 5), PINK, m @ M(sx * 0.038, 0.050, 0.006, 0, 0, -sx * 0.28), rough=0.65)
        _org_part(A, sphere(0.011, 5, 4), "#b8c850", m @ M(sx * 0.028, 0.012, 0.048), rough=0.06)
        _org_part(A, sphere(0.0055, 4, 3), EYE, m @ M(sx * 0.028, 0.012, 0.055), rough=0.05)


@asset("cat", PACK, note="mèo mướp: an orange-brown tabby cat sitting with a curled tail, ~0.3 m")
def cat(A):
    bm = _org_bm()
    _org_ell(bm, 0, 0.11, -0.02, 0.095, 0.115, 0.09, rx_a=0.08)
    _org_ell(bm, 0, 0.21, 0.01, 0.068, 0.075, 0.065, rx_a=0.08)
    _org_ell(bm, 0, 0.285, 0.04, 0.068, 0.058, 0.062, rx_a=0.12)
    _org_ell(bm, 0, 0.265, 0.092, 0.038, 0.026, 0.030, rx_a=0.12)  # muzzle pad
    for sx in (1, -1):
        _org_ell(bm, sx * 0.075, 0.065, -0.04, 0.048, 0.065, 0.070)
        _org_tube(bm, [(sx * 0.035, 0.17, 0.06), (sx * 0.035, 0.09, 0.085), (sx * 0.035, 0.02, 0.095)], [0.028, 0.022, 0.024], 7)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1750, voxel_size=0.006, smooth_iters=3, sculpt_fn=lambda x, y, z: (x, max(0.0, y), z))

    def coat(x, y, z, nx, ny, nz):
        if y < 0.04 and z > 0.06:
            return ("#f0e0c8", 0.86, 0.0)
        if z > 0.075 and 0.24 < y < 0.285 and abs(x) < 0.042:
            return ("#f0e0c8", 0.86, 0.0)
        if z > 0.045 and 0.05 < y < 0.23 and abs(x) < 0.055:
            return ("#f0e0c8", 0.86, 0.0)
        if _amath.sin(y * 90.0) > 0.65 and abs(x) > 0.045:
            return (STRIPE, 0.86, 0.0)
        return (CAT, 0.86, 0.0)

    _org_emit(A, V, F, ao, vn, coat, rough=0.86)
    cat_head(A, M(0, 0.285, 0.04, 0.12, 0, 0))
    arc_tail(A, 0.0)


@asset("cat_lying", PACK, note="mèo nằm: an orange-brown tabby cat lying with its head on its paws, ~0.45 m long")
def cat_lying(A):
    bm = _org_bm()
    _org_ell(bm, 0, 0.07, -0.05, 0.09, 0.072, 0.15)
    _org_ell(bm, 0, 0.065, 0.08, 0.072, 0.065, 0.072)
    _org_ell(bm, 0.015, 0.075, 0.19, 0.068, 0.058, 0.062, rx_a=0.2, ry_a=0.15)
    _org_ell(bm, 0.024, 0.058, 0.242, 0.038, 0.025, 0.028, rx_a=0.2, ry_a=0.15)
    for sx in (1, -1):
        _org_tube(bm, [(sx * 0.035, 0.03, 0.14), (sx * 0.035, 0.022, 0.25)], [0.024, 0.026], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1700, voxel_size=0.006, smooth_iters=3, sculpt_fn=lambda x, y, z: (x, max(0.0, y), z))
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: ("#f0e0c8", 0.86, 0.0) if (z > 0.23 and y < 0.06) else ((STRIPE, 0.86, 0.0) if y > 0.09 and z < 0.12 and _amath.sin(z * 110.0) > 0.65 else (CAT, 0.86, 0.0)), rough=0.86)
    cat_head(A, M(0.015, 0.075, 0.19, 0.2, 0.15, 0))
    arc_tail(A, -0.06)


# ----------------------------------------------------------------------------------------------- horses
def horse_body(A, det=1, tris=2200):
    quad(A, M(), "#7a4a2a", det=det, target_tris=tris, br=0.27, L=0.85, leg=0.72, hy=1.45, hz=0.95, hr=0.13, p=0.7,
         ear=("cone", 0.2, 0.035, 0.11), tail="bush", tailc="#1e1a18", mane="#1e1a18", mz=1.5, lr=0.055,
         snc="#4a342a", hoof="#2a2622", earc="#6a4228", belly="#8a5a34")


@asset("horse", PACK, note="ngựa: small northern highland horse, bay-brown with black mane and tail, saddle-less, ~1.3 m at the withers")
def horse(A):
    horse_body(A, 1, 2250)


@asset("horse_rider", PACK, note="ngựa Bắc Hà: the horse with a man in a nón lá riding astride on a red saddle cloth")
def horse_rider(A):
    horse_body(A, 1, 1950)
    _org_part(A, box(0.5, 0.05, 0.62), "#b3262e", M(0, 1.3, 0), bev=0.015, rough=0.88)
    for sx in (1, -1):
        _org_part(A, box(0.03, 0.3, 0.55), "#b3262e", M(sx * 0.27, 1.14, 0, 0, 0, -sx * 0.12), rough=0.88)
        _org_part(A, box(0.032, 0.04, 0.56), "#f2c230", M(sx * 0.285, 1.0, 0, 0, 0, -sx * 0.12), rough=0.82)
    mh_rider(A, -0.05, 1.32, reach=0.45, bar_y=1.48, lean=0.06, hat="nonla", t_shirt=0, shirt="#2f6f8f", pants="#3b4252",
             leg_spread=0.30, foot_y=0.86, foot_z=0.14, mask=False, target_tris=320)  # noqa: F821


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
