"""G5a: rigged chibi characters with skeletal animations and drivable vehicles with separate wheel nodes, for the
role-play mode. Original work made in code here (no third-party meshes or motion data).

    blender -b --factory-startup -P tools/blender/chars.py          # → web/assets/game/chars/

Writes chars/people.glb.gz (one shared skeleton, 9 skinned characters, props, every animation clip),
chars/vehicles.glb.gz (5 drivable vehicles: body, wheel pivots, steering pivot, seat anchors, glass) and
chars/chars.json (the manifest web/js/ext/game/chars.js reads), refreshes the table in chars/CHARS.md and saves
tools/blender/chars.blend (the meshes with their baked AO; one collection per file).

Conventions (as the kit, web/assets/game/ASSETS.md): metres, three.js space (x right, y up, +z = the model's front;
the character's left hand is +x), COLOR_0 rgb = sRGB palette × baked AO, alpha = tint code / 2 (0 keep, 1 paint A,
2 paint B). Bones keep identity rest orientation (bind pose = the standing figure, arms down), so a rotation track is
the bone's rotation relative to its parent in character space. Rigid skinning: every part follows one bone (the
figures are built from capsules and spheres that overlap at the joints, like world.js avatar()).

Feet: walking clips are made in place from foot paths (stance: the foot slides back at exactly the clip's speed; swing:
an arc) solved with two-bone IK, and the hips are lowered whenever a foot would be out of reach, so a character moved at
`speed` × timeScale with `timeScale = v / speed` keeps its stance foot fixed on the ground. Seated clips put the feet
on the floorboard / pegs / car floor and the hands on the grips / steering wheel of the vehicles below, which are
built around the same numbers (BIKE, CAR). chars.test.mjs checks both on the exported files.
"""
import gzip
import json
import os
import sys
from math import pi, sin, cos, atan2, acos, sqrt

import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vnkit_lib import Asset, M, lathe, cyl, cone, sphere, capsule, box, loft, sweep  # noqa: E402
from chars_glb import GLB  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "web", "assets", "game", "chars")

W = "#ffffff"
SKIN, HAIR, DARK, TYRE, METAL, GLASS = "#e9c3a0", "#1d1a18", "#2a2622", "#22201e", "#9a9ea3", "#22303c"

# ================================================= skeleton ==========================================================
BONES = [  # name, parent, rest position (character space, the bind pose)
    ("root", None, (0, 0, 0)), ("hips", "root", (0, 0.56, 0)), ("spine", "hips", (0, 0.62, 0)), ("head", "spine", (0, 1.1, 0)),
    ("upperarm_L", "spine", (0.26, 0.98, 0)), ("forearm_L", "upperarm_L", (0.26, 0.81, 0)), ("hand_L", "forearm_L", (0.26, 0.65, 0)),
    ("upperarm_R", "spine", (-0.26, 0.98, 0)), ("forearm_R", "upperarm_R", (-0.26, 0.81, 0)), ("hand_R", "forearm_R", (-0.26, 0.65, 0)),
    ("thigh_L", "hips", (0.1, 0.56, 0)), ("shin_L", "thigh_L", (0.1, 0.31, 0)), ("foot_L", "shin_L", (0.1, 0.06, 0)),
    ("thigh_R", "hips", (-0.1, 0.56, 0)), ("shin_R", "thigh_R", (-0.1, 0.31, 0)), ("foot_R", "shin_R", (-0.1, 0.06, 0)),
    ("flap_F", "hips", (0, 0.7, 0.13)), ("flap_B", "hips", (0, 0.7, -0.13)),
]
BI = {b[0]: i for i, b in enumerate(BONES)}
PARENT = {b[0]: b[1] for b in BONES}
REST = {b[0]: Vector(b[2]) for b in BONES}
LEG, ARM, ANKLE = (0.25, 0.25), (0.17, 0.16), 0.06


def E(x=0.0, y=0.0, z=0.0):
    return Euler((x, y, z), 'XYZ').to_quaternion()


# ================================================= figures ===========================================================
class Rig(Asset):
    """An Asset whose faces each follow one bone (A.on(bone).add(…))."""
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.fb, self.bone = [], "hips"

    def on(self, bone):
        self.bone = bone
        return self

    def add(self, *a, **k):
        n = len(self.F)
        super().add(*a, **k)
        self.fb += [BI[self.bone]] * (len(self.F) - n)
        return self

    def build(self, collection):
        rec = super().build(collection)
        rec["joints"] = [self.fb[i] for i, f in enumerate(self.F) for _ in f]
        return rec


def head(A, hair="short", hair_c=HAIR, hat=None, s=1.0):
    """The chibi head of world.js avatar() on the head bone (centre 1.36 m), face on +z."""
    y = 1.36
    A.on("head")
    A.add(sphere(0.3 * s, 14, 10), SKIN, M(0, y, 0, 0, 0, 0, 1, 0.94, 0.96))
    for sx in (1, -1):
        A.add(sphere(0.05 * s, 7, 5), "#241c18", M(sx * 0.105 * s, y - 0.01 * s, 0.272 * s, 0, 0, 0, 0.85, 1.15, 0.5))
        A.add(sphere(0.017 * s, 5, 4), "#ffffff", M((sx * 0.105 + 0.015) * s, y + 0.02 * s, 0.296 * s))
        A.add(box(0.08 * s, 0.016 * s, 0.02 * s), hair_c, M(sx * 0.11 * s, y + 0.085 * s, 0.28 * s, 0, 0, -sx * 0.12))
        A.add(sphere(0.04 * s, 6, 4), "#f29a8e", M(sx * 0.17 * s, y - 0.08 * s, 0.235 * s, 0, 0, 0, 1, 0.6, 0.4))
        A.add(sphere(0.06 * s, 6, 4), SKIN, M(sx * 0.29 * s, y - 0.02 * s, 0))
    A.add(sphere(0.03 * s, 6, 4), "#9c3b2e", M(0, y - 0.13 * s, 0.272 * s, 0, 0, 0, 1.3, 0.55, 0.5))
    if hair:
        A.add(sphere(0.315 * s, 12, 8, y0=-0.1), hair_c, M(0, y + 0.02 * s, -0.015 * s, -0.25))
        A.add(box(0.42 * s, 0.08 * s, 0.1 * s), hair_c, M(0, y + 0.18 * s, 0.22 * s, -0.5), bev=0.02)
    if hair == "long":
        A.add(box(0.5 * s, 0.55 * s, 0.12 * s), hair_c, M(0, y - 0.18 * s, -0.2 * s), bev=0.04)
        for sx in (1, -1):
            A.add(box(0.08 * s, 0.34 * s, 0.1 * s), hair_c, M(sx * 0.27 * s, y - 0.12 * s, 0.05 * s), bev=0.02)
    if hair == "bun":
        A.add(sphere(0.12 * s, 8, 6), hair_c, M(0, y + 0.2 * s, -0.27 * s))
    if hat == "nonla":
        A.add(cone(0.56 * s, 0.34 * s, 16), "#e9d8a6", M(0, y + 0.33 * s, 0))
        A.add(lathe([(0.56 * s, 0), (0.5 * s, 0.02 * s)], 16), "#d6c38c", M(0, y + 0.15 * s, 0))
        for sx in (1, -1):
            A.add(box(0.012, 0.32, 0.012), "#8a6a3a", M(sx * 0.2 * s, y - 0.13 * s, 0.12 * s))
    elif hat == "hardhat":
        A.add(sphere(0.34 * s, 12, 8, y0=0), "#f2c230", M(0, y + 0.03 * s, -0.02 * s))
        A.add(cyl(0.4 * s, 0.4 * s, 0.03 * s, 14), "#e0b020", M(0, y + 0.05 * s, 0.02 * s))


def figure(A, top=W, bottom=W, t_top=1, t_bot=2, hair="short", hair_c=HAIR, hat=None, sleeves=True, head_s=1.0, thin=1.0):
    """The standing chibi figure (~1.55 m, proportions of world.js avatar()), each part on its bone."""
    for sx, side in ((1, "L"), (-1, "R")):
        x = sx * 0.1
        A.on("thigh_" + side).add(capsule(0.1 * thin, 0.13, 8, 4), bottom, M(x, 0.435, 0), tint=t_bot)
        A.on("shin_" + side).add(capsule(0.088 * thin, 0.13, 8, 4), bottom, M(x, 0.2, 0), tint=t_bot)
        A.on("foot_" + side).add(sphere(0.1, 8, 5), DARK, M(x, 0.06, 0.04, 0, 0, 0, 1, 0.6, 1.5))
        A.on("upperarm_" + side).add(capsule(0.065, 0.1, 6, 4), top, M(sx * 0.26, 0.9, 0), tint=t_top)
        A.on("forearm_" + side).add(capsule(0.058, 0.09, 6, 4), top if sleeves else SKIN, M(sx * 0.26, 0.735, 0), tint=t_top if sleeves else 0)
        A.on("hand_" + side).add(sphere(0.065, 7, 5), SKIN, M(sx * 0.26, 0.645, 0))
    A.on("spine").add(capsule(0.2 * thin, 0.26, 10, 6), top, M(0, 0.82, 0, 0, 0, 0, 1, 1, 0.82), tint=t_top)
    A.add(cyl(0.06, 0.07, 0.1, 8), SKIN, M(0, 1.08, 0))
    head(A, hair, hair_c, hat, head_s)
    A.on("spine")


def buttons(A, n=4, z=0.168):
    for k in range(n):
        A.add(sphere(0.016, 5, 4), "#efe6d2", M(0, 0.95 - k * 0.07, z))


def scarf(A):
    """khăn rằn: a black-and-white checked scarf."""
    for i in range(10):
        a = 2 * pi * i / 10
        A.add(box(0.07, 0.06, 0.05), "#f2efe6" if i % 2 else "#2a2622", M(sin(a) * 0.12, 1.04, cos(a) * 0.12, 0, a, 0))
    A.add(box(0.07, 0.2, 0.03), "#2a2622", M(0.08, 0.92, 0.17, 0.2, 0, 0.2))


CHARS = []  # (id, fn, meta)


def char(cid, note, paints, scale=1.0, props=(), alias=None, role="adult"):
    def deco(fn):
        CHARS.append((cid, fn, dict(note=note, paints=list(paints), scale=scale, props=list(props), alias=alias or {}, role=role)))
        return fn
    return deco


@char("man", "man: short hair; paint A = shirt, paint B = trousers", ("#3f7cc0", "#2b2a33"))
def c_man(A):
    figure(A)
    A.add(cyl(0.07, 0.08, 0.04, 10), "#e8e2d6", M(0, 1.03, 0))


@char("woman", "woman: long hair; paint A = top, paint B = trousers", ("#d9667a", "#3b4f74"), role="adult")
def c_woman(A):
    figure(A, hair="long", thin=0.94)


@char("aodai", "áo dài with front/back panels on their own bones; paint A = the dress, white trousers", ("#c23b4e", "#f7f3ea"))
def c_aodai(A):
    figure(A, bottom="#f7f3ea", t_bot=0, hair="long", thin=0.94)
    A.add(cyl(0.075, 0.08, 0.07, 10), W, M(0, 1.04, 0), tint=1)
    A.add(box(0.04, 0.12, 0.02), "#d9cfc0", M(0.07, 0.92, 0.165, 0, 0, -0.5))
    A.on("flap_F").add(box(0.3, 0.62, 0.025), W, M(0, 0.39, 0.13), tint=1, bev=0.008)
    A.on("flap_B").add(box(0.32, 0.62, 0.025), W, M(0, 0.39, -0.13), tint=1, bev=0.008)


@char("farmer", "farmer: nón lá, áo bà ba and khăn rằn; paint A = top, paint B = trousers", ("#4a4038", "#2a2622"))
def c_farmer(A):
    figure(A, hat="nonla", hair="short")
    buttons(A)
    A.add(cyl(0.2, 0.25, 0.14, 10), W, M(0, 0.62, 0), tint=1)
    scarf(A)


@char("vendor", "street vendor: nón lá, bun, áo bà ba; plays `vendor` with a shoulder pole; paint A = top, B = trousers", ("#6d8f6a", "#2a2622"))
def c_vendor(A):
    figure(A, hat="nonla", hair="bun", thin=0.94)
    buttons(A)
    A.add(cyl(0.19, 0.24, 0.14, 10), W, M(0, 0.62, 0), tint=1)


@char("office", "office worker: shirt (paint A), tie, trousers (paint B), belt", ("#f3f1ec", "#2f3542"))
def c_office(A):
    figure(A)
    A.add(box(0.2, 0.05, 0.12), W, M(0, 1.02, 0.08), tint=1)
    A.add(box(0.05, 0.28, 0.02), "#7a2a2a", M(0, 0.86, 0.168), bev=0.01)
    A.add(cyl(0.205, 0.205, 0.05, 10), "#3a2a20", M(0, 0.63, 0, 0, 0, 0, 1, 1, 0.84))


@char("worker", "worker: hi-vis vest, hard hat; paint A = shirt, paint B = trousers", ("#3b5a7a", "#3a3d46"))
def c_worker(A):
    figure(A, hat="hardhat", hair=None)
    A.add(capsule(0.212, 0.2, 10, 4), "#f26b1d", M(0, 0.82, 0, 0, 0, 0, 1, 1, 0.84))
    for y in (0.76, 0.9):
        A.add(cyl(0.216, 0.216, 0.035, 12), "#d9dde0", M(0, y, 0, 0, 0, 0, 1, 1, 0.84))


@char("elder", "elderly: grey bun, walking stick (prop_cane); stoops through `idle_old`/`walk_old`; paint A = top, B = trousers",
      ("#8a6f5a", "#3a3530"), props=["prop_cane"], alias={"idle": "idle_old", "walk": "walk_old", "run": "walk_old"}, role="elderly")
def c_elder(A):
    figure(A, hair="bun", hair_c="#b9b6ae", thin=0.92)
    buttons(A)


@char("child", "school child: white shirt, navy trousers, red scarf, backpack (paint A); drawn at 0.72 scale", ("#e05a3a", "#24304f"),
      scale=0.72, role="child")
def c_child(A):
    figure(A, top="#f7f5ef", bottom="#24304f", t_top=0, t_bot=0, head_s=1.12)
    A.add(cone(0.09, 0.2, 3), "#d0312d", M(0, 0.98, 0.16, pi, 0, 0, 1, 1, 0.3))
    A.add(box(0.36, 0.42, 0.18), W, M(0, 0.84, -0.22), tint=1, bev=0.05)


# --- props: plain meshes made in the bind pose and hung on a bone (extras.bone) --------------------------------------
PROPS = []


def prop(name, bone, note):
    def deco(fn):
        PROPS.append((name, bone, fn, note))
        return fn
    return deco


CANE = 0.64


@prop("prop_cane", "hand_R", "walking stick held in the right hand; its tip touches the ground when the hand is 0.645 m up")
def p_cane(A):
    x, y = -0.26, 0.645
    A.add(cyl(0.017, 0.017, CANE, 6), "#6b4f35", M(x, y - CANE / 2 + 0.005, 0))
    A.add(sweep([(x, y + 0.01, 0), (x, y + 0.07, 0.03), (x, y + 0.06, 0.1)], 0.02, 6), "#6b4f35")


HOE_L = 1.05


@prop("prop_hoe", "hand_R", "cuốc (hoe): the handle runs along the hand's +z, the blade hangs at its end")
def p_hoe(A):
    x, y = -0.26, 0.645
    A.add(cyl(0.022, 0.022, HOE_L + 0.15, 6), "#8a6a45", M(x, y, HOE_L / 2 - 0.075, pi / 2, 0, 0))
    A.add(box(0.2, 0.24, 0.025), "#5b5f63", M(x, y - 0.11, HOE_L - 0.02), bev=0.008)
    A.add(box(0.06, 0.07, 0.07), "#4a4e52", M(x, y - 0.01, HOE_L - 0.02))


@prop("prop_ganh", "spine", "đòn gánh: a bamboo pole on the right shoulder with two baskets of fruit")
def p_ganh(A):
    x, y = -0.22, 1.14
    A.add(cyl(0.024, 0.02, 1.6, 6), "#c9a65a", M(x, y, 0, pi / 2, 0, 0))
    for z in (-0.72, 0.72):
        for a in range(3):
            t = a * 2 * pi / 3
            A.add(cyl(0.006, 0.006, 0.6, 4), "#7a6a4a", M(x + sin(t) * 0.09, y - 0.32, z + cos(t) * 0.09, cos(t) * 0.15, 0, -sin(t) * 0.15))
        A.add(lathe([(0.1, 0), (0.2, 0.06), (0.23, 0.16), (0.21, 0.16), (0, 0.02)], 12), "#b88f4e", M(x, y - 0.78, z))
        for k in range(5):
            t = k * 1.3
            A.add(sphere(0.06, 7, 5), ("#e2a02b", "#7fb24a", "#d9472b")[k % 3], M(x + sin(t) * 0.09, y - 0.58 + (k % 2) * 0.03, z + cos(t) * 0.09))


# ================================================= poses and IK ======================================================
class Pose:
    def __init__(self):
        self.q = {b: Quaternion() for b in BI}
        self.hip = REST["hips"].copy()
        self.wp, self.wr = {}, {}

    def fk(self):
        for b, p, _ in BONES:
            if p is None:
                self.wp[b], self.wr[b] = Vector((0, 0, 0)), self.q[b].copy()
                continue
            off = self.hip if b == "hips" else REST[b] - REST[p]
            self.wp[b] = self.wp[p] + self.wr[p] @ off
            self.wr[b] = self.wr[p] @ self.q[b]
        return self

    def world_rot(self, b, qw):
        self.fk()
        self.q[b] = self.wr[PARENT[b]].inverted() @ qw

    def point(self, b, rest_point):
        """Where a point of bone b's bind pose is now."""
        self.fk()
        return self.wp[b] + self.wr[b] @ (Vector(rest_point) - REST[b])

    def limb(self, upper, lower, end, target, lens, pole, front_sign, end_rot=None, clamp=False):
        self.fk()
        P = self.wp[upper]
        a, b = lens
        d = Vector(target) - P
        L = d.length
        if clamp and L > a + b - 2e-3:  # rest the hand as far along as it reaches
            target = P + d * ((a + b - 2e-3) / L)
            d = Vector(target) - P
            L = d.length
        if L > a + b - 1e-3:
            raise ValueError(f"{upper}: target {tuple(round(c, 3) for c in target)} out of reach ({L:.3f} > {a + b:.3f})")
        L = max(L, abs(a - b) + 1e-3)
        dn = d / L
        A_ = acos(max(-1.0, min(1.0, (a * a + L * L - b * b) / (2 * a * L))))
        pn = (pole - dn * pole.dot(dn)).normalized()
        up = dn * cos(A_) + pn * sin(A_)
        lo = (Vector(target) - (P + up * a)).normalized()
        front = pole * front_sign
        self.world_rot(upper, frame(up, front))
        self.world_rot(lower, frame(lo, front))
        if end_rot is not None:
            self.world_rot(end, end_rot)

    def leg(self, side, ankle, pitch=0.0):
        self.fk()
        pole = self.wr["hips"] @ Vector((0, 0, 1))
        self.limb("thigh_" + side, "shin_" + side, "foot_" + side, ankle, LEG, pole, 1, E(pitch))

    def arm(self, side, hand, pole=None, hand_rot=None, clamp=False):
        sx = 1 if side == "L" else -1
        self.fk()
        pole = self.wr["spine"] @ (pole or Vector((sx * 0.5, -0.1, -1)).normalized())
        self.limb("upperarm_" + side, "forearm_" + side, "hand_" + side, hand, ARM, pole, -1, hand_rot, clamp)

    def flaps(self):
        """The áo dài panels follow the thighs (every figure carries the bones; only áo dài has panels on them)."""
        self.fk()
        ang = []
        for s in "LR":
            d = self.wr["thigh_" + s] @ Vector((0, -1, 0))
            ang.append(atan2(d.z, -d.y))
        self.world_rot("flap_F", E(-max(max(ang), 0) * 0.55 - 0.03))
        self.world_rot("flap_B", E(max(-min(ang), 0) * 0.5 + 0.05))


def frame(direction, front):
    """World rotation of a limb bone pointing along `direction` (its rest points down -y, front +z)."""
    y = -direction.normalized()
    z = (front - y * front.dot(y)).normalized()
    x = y.cross(z)
    return Matrix((x, y, z)).transposed().to_quaternion()


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def foot_path(u, D, sigma, lift, z0=0.0):
    """Ankle (z, y, pitch) at gait phase u: stance (u < sigma) slides back by D at a constant speed, swing returns in an arc."""
    u %= 1.0
    if u < sigma:
        return z0 + D / 2 - D * u / sigma, ANKLE, 0.0
    w = (u - sigma) / (1 - sigma)
    return z0 - D / 2 + D * (0.5 - 0.5 * cos(pi * w)), ANKLE + lift * sin(pi * w), 0.3 * sin(2 * pi * w) * sin(pi * w)


def place_legs(s, feet, reach_margin=0.004):
    """feet: {side: (ankle Vector, pitch)}; lowers the hips until every ankle is in reach, then solves both legs."""
    R = LEG[0] + LEG[1] - reach_margin
    for _ in range(3):
        s.fk()
        drop = 0.0
        for side, (an, _) in feet.items():
            P = s.wp["thigh_" + side]
            dx, dz = an.x - P.x, an.z - P.z
            ymax = an.y + sqrt(max(R * R - dx * dx - dz * dz, 0.0))
            drop = max(drop, P.y - ymax)
        if drop <= 1e-6:
            break
        s.hip.y -= drop + 1e-4
    for side, (an, pitch) in feet.items():
        s.leg(side, an, pitch)


# --- the vehicle layouts the seated clips are made for (the vehicles below are built around them) --------------------
BIKE = dict(seat=(0, 0.66, -0.15), foot_y=0.34, foot=(0.14, 0.27), grip=(0.25, 0.96, 0.0), lean=0.28)  # foot: x, z rel. seat; grip: absolute
CAR = dict(seat_h=0.17, floor=0.1, foot=(0.13, 0.40), grip=(0.15, 0.46, 0.21), recline=-0.2, wheel_c=(0.0, 0.46, 0.21))  # rel. seat
CLIPS = []


def clip(name, T, fps=24, n=None, **meta):
    """n: key count per cycle instead of fps (gaits: a multiple that lands keys on every foot's stance start and end)."""
    def deco(fn):
        CLIPS.append((name, T, n / T if n else fps, fn, meta))
        return fn
    return deco


def gait(u, stride, sigma, lift, hip_y, bob, peak, lean=0.06, twist=0.1, arm=0.45, elbow=0.35, width=0.1, z0=0.0):
    s = Pose()
    D = stride * sigma
    s.hip = Vector((0, hip_y + bob * cos(4 * pi * (u - peak)), 0))
    c = cos(2 * pi * u)
    s.q["hips"] = E(0, -twist * c, 0)
    s.q["spine"] = E(lean, 2 * twist * c, 0)
    s.q["head"] = E(-lean * 0.6, -twist * c, 0)
    feet = {}
    for side, ph, sx in (("L", 0.0, 1), ("R", 0.5, -1)):
        z, y, p = foot_path(u + ph, D, sigma, lift, z0)
        feet[side] = (Vector((sx * width, y, z)), p)
    place_legs(s, feet)
    s.q["upperarm_L"] = E(arm * c, 0, 0.12)
    s.q["upperarm_R"] = E(-arm * c, 0, -0.12)
    s.q["forearm_L"] = E(-elbow - 0.25 * arm * max(0, -c), 0, 0)
    s.q["forearm_R"] = E(-elbow - 0.25 * arm * max(0, c), 0, 0)
    return s


def stand(u, hip_y=0.548, sway=0.012, stoop=0.0, back=0.0, width=0.11):
    s = Pose()
    s.hip = Vector((sway * sin(2 * pi * u), hip_y + 0.004 * sin(4 * pi * u), -back))
    s.q["hips"] = E(0, 0, -0.03 * sin(2 * pi * u))
    s.q["spine"] = E(0.02 + stoop + 0.012 * sin(4 * pi * u), 0, 0.03 * sin(2 * pi * u))
    s.q["head"] = E(-stoop * 0.7 + 0.03 * sin(4 * pi * u + 1), 0.32 * sin(2 * pi * u) * smooth(abs(sin(2 * pi * u)) * 2), 0)
    place_legs(s, {"L": (Vector((width, ANKLE, 0.02)), 0.0), "R": (Vector((-width, ANKLE, 0.02)), 0.0)})
    for side, sx in (("L", 1), ("R", -1)):
        s.q["upperarm_" + side] = E(0.04 * sin(2 * pi * u + sx), 0, sx * (0.12 + 0.02 * sin(4 * pi * u)))
        s.q["forearm_" + side] = E(-0.15, 0, 0)
    return s


@clip("idle", 4.0, keepProps=True, ground="feet")
def k_idle(u):
    return stand(u)


@clip("walk", 0.8, n=30, speed=1.0, stride=0.8, keepProps=True, ground="feet")
def k_walk(u):
    return gait(u, 0.8, 0.6, 0.075, 0.53, 0.012, 0.3)


@clip("run", 0.5, n=50, speed=3.0, stride=1.5, keepProps=True, ground="feet", flight=True)
def k_run(u):
    s = gait(u, 1.5, 0.38, 0.16, 0.5, 0.025, (0.38 + 0.5) / 2, lean=0.2, twist=0.14, arm=0.75, elbow=1.1)
    return s


@clip("talk", 3.0, ground="feet")
def k_talk(u):
    s = stand(u, sway=0.006)
    w = 2 * pi * u
    s.q["head"] = E(0.07 * sin(3 * w), 0.12 * sin(w), 0.04 * sin(w + 1))
    s.q["spine"] = E(0.03, 0.08 * sin(w), 0)
    s.q["upperarm_R"] = E(-0.75 - 0.25 * sin(2 * w), 0.2, -0.3 - 0.1 * sin(w))
    s.q["forearm_R"] = E(-0.9 + 0.35 * sin(2 * w + 1), 0, 0)
    s.q["hand_R"] = E(0, -0.6, 0.3 * sin(2 * w))
    s.q["upperarm_L"] = E(-0.35 - 0.2 * smooth(sin(w + 2)), -0.1, 0.25)
    s.q["forearm_L"] = E(-0.8 - 0.25 * smooth(sin(w + 2)), 0, 0)
    return s


STOOL = 0.30  # kit stool_plastic height


@clip("sit", 5.0, ground="feet", seat="stool_plastic", seat_h=STOOL)
def k_sit(u):
    s = Pose()
    w = 2 * pi * u
    s.hip = Vector((0, STOOL + 0.1, -0.03))
    s.q["spine"] = E(0.16 + 0.012 * sin(2 * w), 0.06 * sin(w), 0)
    s.q["head"] = E(-0.1 + 0.04 * sin(2 * w + 1), 0.3 * sin(w) * smooth(abs(sin(w)) * 2), 0)
    place_legs(s, {"L": (Vector((0.15, ANKLE, 0.27)), 0.0), "R": (Vector((-0.15, ANKLE, 0.27)), 0.0)})
    s.fk()
    for side, sx in (("L", 1), ("R", -1)):  # hands rest on the thighs (chibi arms are short), the right one sips tea now and then
        tgt = s.wp["thigh_" + side] + Vector((sx * 0.08, 0.1, 0.1))
        if side == "R":
            k = smooth((u - 0.45) / 0.1) * (1 - smooth((u - 0.75) / 0.1))
            tgt = tgt.lerp(Vector((-0.1, 1.0, 0.22)), k)
        s.arm(side, tgt, clamp=True)
    return s


def seated(s, hip_up, lean, feet, grips):
    s.hip = Vector((0, hip_up, 0))
    s.q["spine"] = E(lean, 0, 0)
    place_legs(s, feet, reach_margin=0.002)
    if abs(s.hip.y - hip_up) > 1e-3:
        raise ValueError(f"seated: feet out of reach (hips dropped to {s.hip.y:.3f})")
    for side, g in grips.items():
        s.arm(side, g)


@clip("ride", 2.0, ground="seat", seat="motorbike")
def k_ride(u):
    s = Pose()
    w = 2 * pi * u
    S = Vector(BIKE["seat"])
    fx, fz = BIKE["foot"]
    gx, gy, gz = BIKE["grip"]
    feet = {"L": (Vector((fx, BIKE["foot_y"] + ANKLE - S.y, fz)), 0.0), "R": (Vector((-fx, BIKE["foot_y"] + ANKLE - S.y, fz)), 0.0)}
    grips = {"L": Vector((gx, gy - S.y, gz - S.z)), "R": Vector((-gx, gy - S.y, gz - S.z))}
    seated(s, 0.1, BIKE["lean"] + 0.01 * sin(w), feet, grips)
    s.q["head"] = E(-0.2 + 0.02 * sin(2 * w), 0.15 * sin(w), 0)
    return s


@clip("drive", 3.0, ground="seat", seat="car")
def k_drive(u):
    s = Pose()
    w = 2 * pi * u
    fx, fz = CAR["foot"]
    gx, gy, gz = CAR["grip"]
    fy = ANKLE + CAR["floor"] - CAR["seat_h"]
    feet = {"L": (Vector((fx, fy, fz)), 0.0), "R": (Vector((-fx, fy, fz)), 0.0)}
    a = 0.12 * sin(w)  # a little steering
    grips = {side: Vector((CAR["wheel_c"][0] + sx * gx * cos(a), gy - sx * gx * sin(a) * 0.95, gz)) for side, sx in (("L", 1), ("R", -1))}
    seated(s, 0.1, CAR["recline"], feet, grips)
    s.q["head"] = E(0.1, 0.12 * sin(w + 0.5), 0)
    return s


@clip("passenger", 3.0, ground="seat", seat="car")
def k_passenger(u):
    """A car passenger: feet on the floor as `drive`, hands resting on the thighs, looking around."""
    s = Pose()
    w = 2 * pi * u
    fx, fz = CAR["foot"]
    fy = ANKLE + CAR["floor"] - CAR["seat_h"]
    s.hip = Vector((0, 0.1, 0))
    s.q["spine"] = E(CAR["recline"] + 0.01 * sin(2 * w), 0, 0)
    place_legs(s, {"L": (Vector((fx, fy, fz)), 0.0), "R": (Vector((-fx, fy, fz)), 0.0)}, reach_margin=0.002)
    s.q["head"] = E(0.05, 0.4 * sin(w) * smooth(abs(sin(w)) * 2), 0)
    s.fk()
    for side, sx in (("L", 1), ("R", -1)):
        s.arm(side, s.wp["thigh_" + side] + Vector((sx * 0.06, 0.1, 0.12)), clamp=True)
    return s


@clip("farm", 1.6, ground="feet", props=["prop_hoe"])
def k_farm(u):
    """Hoeing: raise the hoe (0–0.55), strike (0.55–0.68), pull back (0.68–1). The blade meets the ground at the strike."""
    s = Pose()
    raise_k = smooth(u / 0.55) * (1 - smooth((u - 0.55) / 0.13))
    s.hip = Vector((0, 0.5 - 0.02 * (1 - raise_k), -0.04))
    s.q["hips"] = E(0, 0.15, 0)
    s.q["spine"] = E(0.42 - 0.3 * raise_k, -0.1, 0)
    s.q["head"] = E(-0.25 + 0.15 * raise_k, 0.05, 0)
    place_legs(s, {"L": (Vector((0.16, ANKLE, 0.16)), 0.0), "R": (Vector((-0.13, ANKLE, -0.14)), 0.0)})
    # handle angle (down from horizontal, positive = blade down): strike 0.75 → raised -1.0
    ang = 0.75 - 1.75 * raise_k
    pull = smooth((u - 0.68) / 0.3) * 0.08
    sh = s.point("upperarm_R", REST["upperarm_R"])
    grip = sh + Vector((0.18, -0.2, 0.15)).lerp(Vector((0.18, 0.06, 0.17)), raise_k) - Vector((0, 0, pull))
    dh = Vector((0, -sin(ang), cos(ang)))
    side = Vector((1, 0, 0))
    up = side.cross(dh)  # the hand's +y: perpendicular to the handle, the blade hangs on -y
    rot = Matrix((side, up, dh)).transposed().to_quaternion()
    s.arm("R", grip, hand_rot=rot)
    s.arm("L", grip + dh * 0.3 + Vector((0.04, 0, 0)), clamp=True)
    return s


@clip("vendor", 0.86, n=30, speed=0.7, stride=0.6, ground="feet", props=["prop_ganh"])
def k_vendor(u):
    s = gait(u, 0.6, 0.6, 0.06, 0.53, 0.01, 0.3, lean=0.1, twist=0.05, arm=0.35)
    s.q["spine"] = s.q["spine"] @ E(0, 0, 0.04)
    s.fk()
    s.arm("R", s.point("spine", (-0.24, 1.1, 0.16)), pole=Vector((-0.6, -0.4, -0.6)).normalized())
    return s


@clip("idle_old", 4.0, keepProps=True, ground="feet")
def k_idle_old(u):
    s = stand(u, hip_y=0.53, sway=0.006, stoop=0.36, back=0.03)
    s.arm("R", Vector((-0.2, 0.645, 0.2)), hand_rot=Quaternion())
    s.q["upperarm_L"], s.q["forearm_L"] = E(0.3 + 0.05 * sin(2 * pi * u), 0, 0.16), E(-0.5, 0, 0)  # the free hand hangs a little behind
    return s


@clip("walk_old", 1.05, n=50, speed=0.43, stride=0.45, keepProps=True, ground="feet")
def k_walk_old(u):
    s = gait(u, 0.45, 0.66, 0.045, 0.51, 0.006, 0.33, lean=0.38, twist=0.05, arm=0.1)
    s.q["head"] = E(-0.32, 0, 0)
    # the stick moves with the left foot (planted while it is), the hand keeps it upright
    z, y, _ = foot_path(u, 0.45 * 0.66, 0.66, 0.05, 0.15)
    s.arm("R", Vector((-0.2, 0.645 + (y - ANKLE), z)), hand_rot=Quaternion())
    s.q["upperarm_L"], s.q["forearm_L"] = E(0.3 + 0.05 * sin(2 * pi * u), 0, 0.16), E(-0.5, 0, 0)  # the free hand hangs a little behind
    return s


def sample(name, T, fps, fn):
    n = max(2, round(T * fps))
    poses = []
    for i in range(n):
        try:
            s = fn(i / n)
        except ValueError as e:
            raise SystemExit(f"clip {name} at u={i / n:.3f}: {e}")
        s.flaps()
        poses.append(s)
    poses.append(poses[0])
    return [T * i / n for i in range(n + 1)], poses


# ================================================= vehicles ==========================================================
def wheel_parts(A, r, w, rim="#b9bdc2", spokes=5, spoke_c="#7a7e83", thin=False):
    """A wheel at the origin, axle along x, with spokes so that a spin shows."""
    A.add(cyl(r, r, w, 14), TYRE, M(0, 0, 0, 0, 0, pi / 2))
    A.add(cyl(r * 0.66, r * 0.66, w + 0.01, 12), rim, M(0, 0, 0, 0, 0, pi / 2))
    A.add(cyl(r * 0.16, r * 0.16, w + 0.04, 8), "#55595e", M(0, 0, 0, 0, 0, pi / 2))
    for k in range(spokes):
        a = 2 * pi * k / spokes
        for sx in (1, -1):
            A.add(box(0.012, r * 0.56, r * (0.06 if thin else 0.16)), spoke_c, M(sx * (w / 2 + 0.008), sin(a) * r * 0.36, cos(a) * r * 0.36, a, 0, 0))


VEHICLES = []


def vehicle(vid, note, paint, kind, clip_name):
    def deco(fn):
        VEHICLES.append((vid, fn, dict(note=note, paint=paint, kind=kind, clip=clip_name)))
        return fn
    return deco


class VB:
    """Collects a vehicle: named mesh parts (Asset), pivots (wheels, steering) and anchors (seats)."""
    def __init__(self, vid):
        self.vid, self.parts, self.wheels, self.anchors, self.steer, self.steering = vid, {}, [], {}, None, None

    def part(self, name, ground=False):
        if name not in self.parts:
            self.parts[name] = Asset(f"{self.vid}_{name}", self.vid, ground=ground)
        return self.parts[name]

    def wheel(self, name, pos, r, w, steer=False, under=None, **kw):
        A = Asset(f"{self.vid}_{name}", self.vid, ground=False)
        wheel_parts(A, r, w, **kw)
        self.wheels.append(dict(name=name, pos=pos, r=r, steer=steer, asset=A, under=under))


def bike_common(B, rw, wb_f, wb_r, tw):
    S = BIKE["seat"]
    head_pt = (0, 0.95, wb_f - 0.27)
    rake = atan2(head_pt[2] - wb_f, head_pt[1] - rw)  # negative: the axis leans back
    B.steer = dict(pos=(0, rw, wb_f), rake=rake)
    B.wheel("wheel_f", (0, rw, wb_f), rw, tw, under="steer", spokes=5)
    B.wheel("wheel_r", (0, rw, wb_r), rw, tw * 1.1, spokes=5)
    B.anchors["seat"] = (S[0], S[1], S[2])
    B.anchors["seat2"] = (0, S[1], S[2] - 0.42)
    fx, fz = BIKE["foot"]
    for sx in (1, -1):  # passenger pegs under seat2's feet
        B.part("body", ground=True).add(cyl(0.018, 0.018, 0.14, 5), DARK, M(sx * (fx + 0.02), BIKE["foot_y"] - 0.02, S[2] - 0.42 + fz, 0, 0, pi / 2))
    # handlebar on the steering pivot: grips where the ride clip puts the hands
    st = B.part("steer")
    gx, gy, gz = BIKE["grip"]
    st.add(cyl(0.022, 0.022, 2 * gx + 0.08, 6), DARK, M(0, gy, gz + 0.01, 0, 0, pi / 2))
    for sx in (1, -1):
        st.add(cyl(0.03, 0.03, 0.1, 6), "#1b1b1b", M(sx * gx, gy, gz + 0.01, 0, 0, pi / 2))
        st.add(cyl(0.008, 0.008, 0.2, 4), DARK, M(sx * 0.2, gy + 0.1, gz + 0.06, 0, 0, -sx * 0.4))
        st.add(sphere(0.04, 6, 4), DARK, M(sx * 0.26, gy + 0.19, gz + 0.06, 0, 0, 0, 1, 0.7, 0.4))
    # fork from the bars down to the front hub along the steering axis
    for sx in (1, -1):
        st.add(sweep([(sx * 0.07, rw, wb_f), (sx * 0.07, gy - 0.05, gz + 0.12)], 0.022, 6), "#b9bdc2")
    return st


@vehicle("scooter", "xe tay ga (scooter), drivable: steering pivot (raked) with the front wheel, floorboard where the ride clip puts the feet; paint A = body", "#c8d4dc", "bike", "ride")
def v_scooter(B):
    rw, wf, wr = 0.22, 0.47, -0.52
    S = BIKE["seat"]
    st = bike_common(B, rw, wf, wr, 0.11)
    b = B.part("body", ground=True)
    fy = BIKE["foot_y"]
    b.add(box(0.36, 0.06, 0.42), "#3a3d42", M(0, fy - 0.03, 0.12), bev=0.02)                         # floorboard
    b.add(box(0.3, 0.2, 0.42), W, M(0, fy - 0.15, 0.12), tint=1, bev=0.05)                            # under the floor
    b.add(box(0.42, 0.62, 0.12), W, M(0, fy + 0.22, 0.4, -0.3), tint=1, bev=0.05)                      # front apron
    b.add(capsule(0.2, 0.5, 10, 6), W, M(0, S[1] - 0.16, S[2] - 0.18, pi / 2, 0, 0, 1, 1, 0.82), tint=1)  # rear body
    b.add(box(0.29, 0.08, 0.64), DARK, M(0, S[1] - 0.04, S[2] - 0.17), bev=0.035)                     # seat (top = seat anchor)
    b.add(box(0.14, 0.05, 0.04), "#b8322a", M(0, S[1] - 0.18, wr - 0.2))
    b.add(cyl(0.035, 0.035, 0.45, 6), "#8a8e93", M(-0.15, 0.27, wr + 0.02, pi / 2 - 0.15, 0, 0))
    gx, gy, gz = BIKE["grip"]
    st.add(box(0.44, 0.1, 0.16), W, M(0, gy + 0.02, gz + 0.05, -0.2), tint=1, bev=0.04)                # handlebar cover
    st.add(sphere(0.065, 8, 5), "#fff3c4", M(0, gy - 0.06, gz + 0.14, 0, 0, 0, 1, 0.8, 0.6))
    st.add(box(0.18, 0.1, 0.36), W, M(0, rw + 0.12, wf + 0.02, 0.2), tint=1, bev=0.04)                # front fender


@vehicle("underbone", "xe số (underbone), drivable: steering pivot with the front wheel, foot pegs where the ride clip puts the feet; paint A = body", "#b23a3a", "bike", "ride")
def v_underbone(B):
    rw, wf, wr = 0.25, 0.49, -0.52
    S = BIKE["seat"]
    st = bike_common(B, rw, wf, wr, 0.08)
    b = B.part("body", ground=True)
    fy = BIKE["foot_y"]
    fx, fz = BIKE["foot"]
    b.add(sweep([(0, 0.88, wf - 0.27), (0, 0.55, 0.2), (0, 0.4, -0.02), (0, 0.52, S[2] - 0.2), (0, S[1] - 0.06, wr + 0.05)], 0.045, 6), W, tint=1)
    b.add(box(0.32, 0.42, 0.09), W, M(0, 0.6, 0.28, -0.4), tint=1, bev=0.04)                           # leg shield
    b.add(capsule(0.15, 0.36, 8, 4), W, M(0, S[1] - 0.14, S[2] - 0.22, pi / 2, 0, 0, 1, 1.1, 0.8), tint=1)
    b.add(box(0.24, 0.22, 0.3), "#6a6e73", M(0, 0.3, S[2] + fz - 0.12), bev=0.03)                       # engine
    b.add(cyl(0.032, 0.032, 0.66, 6), "#b9bdc2", M(-0.14, 0.27, wr + 0.1, pi / 2 - 0.1, 0, 0))
    b.add(box(0.26, 0.08, 0.6), DARK, M(0, S[1] - 0.04, S[2] - 0.15), bev=0.03)                        # seat
    b.add(box(0.26, 0.03, 0.28), "#3a3d42", M(0, S[1] + 0.02, S[2] - 0.6))                             # rack
    for sx in (1, -1):
        b.add(cyl(0.02, 0.02, 0.16, 5), DARK, M(sx * (fx - 0.02), fy - 0.02, S[2] + fz, 0, 0, pi / 2))   # foot pegs (top = foot_y)
    gx, gy, gz = BIKE["grip"]
    st.add(box(0.22, 0.14, 0.16), W, M(0, gy + 0.02, gz + 0.06, -0.2), tint=1, bev=0.04)
    st.add(sphere(0.06, 8, 5), "#fff3c4", M(0, gy - 0.02, gz + 0.15, 0, 0, 0, 1, 0.8, 0.6))
    st.add(box(0.16, 0.07, 0.42), W, M(0, rw + 0.14, wf + 0.04, 0.3), tint=1, bev=0.03)


def rsec(w, y0, y1, z, c=0.12):
    x = w / 2
    c = min(c, x * 0.9, (y1 - y0) * 0.45)
    return [(x, y0 + c, z), (x, y1 - c, z), (x - c, y1, z), (-x + c, y1, z), (-x, y1 - c, z), (-x, y0 + c, z), (-x + c, y0, z), (x - c, y0, z)]


def car_common(B, L, Wd, h0, body, ch, cab, rw, seat_z, seat2=True):
    """A drivable car: body loft (paint A), glass cabin (its own node, drawn see-through), seats, dashboard, a steering
    wheel pivot and four wheel pivots. The driver sits on the left (+x; traffic drives on the right)."""
    z = lambda f: -L / 2 + L * f  # noqa: E731
    y1 = h0 + body
    b = B.part("body", ground=True)
    b.add(loft([rsec(Wd * 0.9, h0 + 0.05, y1 - 0.12, z(0)), rsec(Wd, h0, y1, z(0.04)), rsec(Wd, h0, y1 + 0.02, z(0.5)), rsec(Wd, h0, y1, z(0.95)), rsec(Wd * 0.92, h0 + 0.08, y1 - 0.15, z(1))]), W, tint=1)
    r0, r1, r2, r3 = cab
    g = B.part("glass")
    g.add(loft([rsec(Wd * 0.9, y1 - 0.02, y1 + 0.05, z(r0)), rsec(Wd * 0.84, y1, y1 + ch, z(r1)), rsec(Wd * 0.84, y1, y1 + ch, z(r2)), rsec(Wd * 0.9, y1 - 0.02, y1 + 0.05, z(r3))]), GLASS)
    b.add(loft([rsec(Wd * 0.86, y1 + ch - 0.02, y1 + ch + 0.07, z(r1 + 0.01), 0.04), rsec(Wd * 0.86, y1 + ch - 0.02, y1 + ch + 0.07, z(r2 - 0.01), 0.04)]), W, tint=1)
    for f in (r1 + 0.02, (r1 + r2) / 2, r2 - 0.02):
        for sx in (1, -1):
            b.add(box(0.05, ch, 0.1), W, M(sx * Wd * 0.425, y1 + ch / 2, z(f)), tint=1)
    for sx in (1, -1):
        b.add(box(0.3, 0.12, 0.05), "#fff3c4", M(sx * Wd * 0.33, y1 - 0.15, L / 2 - 0.02), bev=0.02)
        b.add(box(0.3, 0.1, 0.05), "#b8322a", M(sx * Wd * 0.34, y1 - 0.12, -L / 2 + 0.02), bev=0.02)
    b.add(box(Wd * 0.5, 0.14, 0.04), "#2c2f33", M(0, h0 + 0.22, L / 2))
    b.add(box(0.5, 0.12, 0.03), "#f4f1e8", M(0, h0 + 0.14, L / 2 + 0.03))
    b.add(box(0.5, 0.12, 0.03), "#f4f1e8", M(0, h0 + 0.2, -L / 2 - 0.03))
    b.add(box(Wd * 1.01, 0.1, L * 0.98), "#3a3d42", M(0, h0 + 0.05, 0))
    # interior: seats (top of the cushion = the seat anchor), dashboard
    sx_d = Wd * 0.22
    sh = CAR["seat_h"]
    seats = [(sx_d, seat_z), (-sx_d, seat_z)] + ([(sx_d, seat_z - 0.85), (-sx_d, seat_z - 0.85)] if seat2 else [])
    for x, zz in seats:
        b.add(box(0.46, 0.1, 0.46), "#4a4038", M(x, h0 + sh - 0.05, zz - 0.04), bev=0.03)
        b.add(box(0.46, 0.62, 0.1), "#4a4038", M(x, h0 + sh + 0.3, zz - 0.3, -0.12), bev=0.03)
    gx, gy, gz = CAR["grip"]
    b.add(box(Wd * 0.86, 0.2, 0.3), "#2c2f33", M(0, h0 + sh + gy - 0.12, seat_z + gz + 0.26), bev=0.04)
    B.anchors["seat"] = (sx_d, h0 + sh, seat_z)
    B.anchors["seat2"] = (-sx_d, h0 + sh, seat_z)
    head_top = h0 + sh + 0.1 + (REST["head"].y - REST["hips"].y) + 0.3 * 1.0
    assert head_top + 0.03 < y1 + ch, f"{B.vid}: the driver's head ({head_top:.2f} m) does not fit under the roof ({y1 + ch:.2f} m)"
    sw = B.part("steering")
    sw.add(sweep([(0.15 * cos(t * pi / 6), 0.15 * sin(t * pi / 6), 0) for t in range(13)], 0.018, 6), "#1b1b1b")
    sw.add(cyl(0.035, 0.035, 0.06, 8), "#1b1b1b", M(0, 0, 0, pi / 2, 0, 0))
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.13, 0.025, 0.02), "#1b1b1b", M(cos(t) * 0.075, sin(t) * 0.075, 0, 0, 0, t))
    wc = CAR["wheel_c"]
    B.steering = dict(pos=(sx_d + wc[0], h0 + sh + wc[1], seat_z + wc[2]), tilt=-0.35)
    zf, zr = 0.33 * L, -0.31 * L
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (Wd / 2 - 0.13), rw, zf), rw, 0.22, steer=True)
        B.wheel("wheel_r" + nm, (sx * (Wd / 2 - 0.13), rw, zr), rw, 0.22)
    return b


@vehicle("sedan", "sedan, drivable: four wheel pivots (front ones steer), steering-wheel pivot, see-through glass node, driver seat on the left; paint A = body", "#d8dde2", "car", "drive")
def v_sedan(B):
    car_common(B, 4.3, 1.76, 0.28, 0.56, 0.84, (0.12, 0.24, 0.66, 0.76), 0.32, 0.12)


@vehicle("suv", "SUV, drivable (as sedan, taller, roof rails); paint A = body", "#2f4f6f", "car", "drive")
def v_suv(B):
    b = car_common(B, 4.6, 1.86, 0.42, 0.62, 0.8, (0.04, 0.1, 0.66, 0.77), 0.37, 0.15)
    for sx in (1, -1):
        b.add(box(0.05, 0.05, 2.3), DARK, M(sx * 0.7, 0.42 + 0.62 + 0.8 + 0.11, -0.35))


@vehicle("bus", "city bus, drivable: driver seat front left, steering pivot, glass node, doors on the right (-x); paint A = body", "#2f8f5b", "bus", "drive")
def v_bus(B):
    L, Wd, H, h0, rw = 10.5, 2.5, 3.0, 0.35, 0.5
    b = B.part("body", ground=True)
    b.add(loft([rsec(Wd * 0.96, 0.4, H - 0.1, -L / 2, 0.25), rsec(Wd, h0, H, -L / 2 + 0.2, 0.3), rsec(Wd, h0, H, L / 2 - 0.25, 0.3), rsec(Wd * 0.97, 0.4, H - 0.05, L / 2, 0.25)]), W, tint=1)
    g = B.part("glass")
    g.add(box(Wd + 0.02, 0.95, L * 0.84), GLASS, M(0, H - 0.85, -L * 0.04))
    g.add(box(Wd * 0.88, 1.25, 0.06), GLASS, M(0, H - 1.0, L / 2 + 0.01))
    for z in (L * 0.38, -L * 0.05):
        b.add(box(0.04, 2.1, 1.1), "#3a4650", M(-Wd / 2 - 0.01, 1.4, z))
    b.add(box(Wd * 0.7, 0.28, 0.06), "#2a2a2c", M(0, H - 0.22, L / 2 + 0.02))
    b.add(box(Wd * 0.6, 0.2, 0.07), "#ffb347", M(0, H - 0.22, L / 2 + 0.03))
    b.add(box(Wd + 0.03, 0.18, L * 0.95), "#f4f1e8", M(0, 0.9, 0))
    b.add(box(1.4, 0.3, 2.2), "#d9dcdf", M(0, H + 0.15, -L * 0.1), bev=0.08)
    for sx in (1, -1):
        b.add(box(0.3, 0.12, 0.05), "#fff3c4", M(sx * 0.9, 0.75, L / 2 + 0.02))
    floor = 0.75
    b.add(box(Wd - 0.1, 0.06, L - 0.4), "#5a5a5a", M(0, floor - 0.03, 0))
    seat_z, sx_d, sh = L / 2 - 1.35, 0.75, CAR["seat_h"]
    b.add(box(0.5, 0.1, 0.46), "#3a3530", M(sx_d, floor + sh - 0.05, seat_z - 0.04), bev=0.03)
    b.add(box(0.5, 0.66, 0.1), "#3a3530", M(sx_d, floor + sh + 0.3, seat_z - 0.3, -0.12), bev=0.03)
    gx, gy, gz = CAR["grip"]
    b.add(box(Wd * 0.9, 0.5, 0.4), "#2c2f33", M(0, floor + sh + gy - 0.3, seat_z + gz + 0.36), bev=0.04)
    for k in range(6):  # passenger rows
        for sx in (1, -1):
            b.add(box(0.85, 0.42, 0.42), "#7a3b3b", M(sx * 0.62, floor + 0.21, L / 2 - 3.2 - k * 1.1), bev=0.03)
    B.anchors["seat"] = (sx_d, floor + sh, seat_z)
    sw = B.part("steering")
    sw.add(sweep([(0.2 * cos(t * pi / 6), 0.2 * sin(t * pi / 6), 0) for t in range(13)], 0.02, 6), "#1b1b1b")
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.18, 0.025, 0.02), "#1b1b1b", M(cos(t) * 0.1, sin(t) * 0.1, 0, 0, 0, t))
    wc = CAR["wheel_c"]
    B.steering = dict(pos=(sx_d + wc[0], floor + sh + wc[1], seat_z + wc[2]), tilt=-0.6)
    zf, zr = L * 0.33, -L * 0.3
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (Wd / 2 - 0.22), rw, zf), rw, 0.32, steer=True)
        B.wheel("wheel_r" + nm, (sx * (Wd / 2 - 0.22), rw, zr), rw, 0.32)


# ================================================= export ============================================================
def col_m(m):
    return [m[r][c] for c in range(4) for r in range(4)]


def offset(rec, d):
    rec["loops"] = [((p[0] - d[0], p[1] - d[1], p[2] - d[2]), n, c) for p, n, c in rec["loops"]]
    return rec


def quat_track(vals):
    out, prev = [], None
    for q in vals:
        q = q.normalized()
        if prev is not None and prev.dot(q) < 0:
            q = -q
        out.append(q)
        prev = q
    return out


def build_people(col_root):
    g = GLB()
    col = bpy.data.collections.new("people"); col_root.children.link(col)
    nodes = {}
    for b, p, pos in BONES:
        rel = Vector(pos) - (REST[p] if p else Vector((0, 0, 0)))
        nodes[b] = g.node(b, nodes[p] if p else None, translation=list(rel) if rel.length > 0 else None)
    col_recs, chars_meta = [], {}
    for cid, fn, meta in CHARS:
        A = Rig(cid, "people")
        fn(A)
        col_recs.append((cid, A.build(col), meta))
    # one skin for every figure: IBM' = T(centre - bone rest) · S(half) folds the dequantization in, so all figures
    # share one uniform quantization box
    lo = [min(p[0][i] for _, r, _ in col_recs for p in r["loops"]) for i in range(3)]
    hi = [max(p[0][i] for _, r, _ in col_recs for p in r["loops"]) for i in range(3)]
    ctr = [(lo[i] + hi[i]) / 2 for i in range(3)]
    half = max(hi[i] - lo[i] for i in range(3)) / 2 * 1.001
    skin = g.skin([nodes[b] for b, _, _ in BONES],
                  [col_m(Matrix.Translation(Vector(ctr) - REST[b]) @ Matrix.Diagonal((half, half, half, 1))) for b, _, _ in BONES])
    for cid, rec, meta in col_recs:
        mi, _, _ = g.mesh(rec, joints=rec["joints"], box=(ctr, half))
        g.node(cid + "_mesh", None, mesh=mi, skin=skin, extras={"kind": "char", "id": cid})
        chars_meta[cid] = dict(meta, verts=rec["verts"], tris=rec["tri_count"])
    props_meta = {}
    for name, bone, fn, note in PROPS:
        A = Asset(name, "people", ground=False)
        fn(A)
        rec = offset(A.build(col), REST[bone])
        g.leaf(rec, None, name, extras={"kind": "prop", "id": name, "bone": bone})
        props_meta[name] = dict(bone=bone, note=note, verts=rec["verts"], tris=rec["tri_count"])
    clips_meta = {}
    for name, T, fps, fn, meta in CLIPS:
        times, poses = sample(name, T, fps, fn)
        tracks = []
        for b, p, _ in BONES:
            if p is None:
                continue
            qs = quat_track([s.q[b] for s in poses])
            const = all(abs(q.dot(qs[0])) > 0.999999 for q in qs)
            tt, qq = ([0.0, T], [qs[0], qs[0]]) if const else (times, qs)
            tracks.append((nodes[b], "rotation", tt, [(q.x, q.y, q.z, q.w) for q in qq]))
        tracks.append((nodes["hips"], "translation", times, [tuple(s.hip) for s in poses]))
        g.animation(name, tracks)
        clips_meta[name] = dict(duration=T, loop=True, **meta)
        print(f"  clip {name}: {len(times)} keys, hips y {min(s.hip.y for s in poses):.3f}..{max(s.hip.y for s in poses):.3f}")
    return g, chars_meta, props_meta, clips_meta


def build_vehicles(col_root):
    g = GLB()
    col = bpy.data.collections.new("vehicles"); col_root.children.link(col)
    meta_all = {}
    for vid, fn, meta in VEHICLES:
        B = VB(vid)
        fn(B)
        root = g.node(vid, None, extras={"kind": "vehicle", "id": vid})
        tris = verts = 0
        piv = {}
        if B.steer:  # bikes: a raked steering pivot at the front hub carrying bars, fork, fender, lamp and the wheel
            sp, rake = Vector(B.steer["pos"]), B.steer["rake"]
            piv["steer"] = g.node(f"{vid}_steer", root, translation=list(sp), rotation=list_q(E(rake)), extras={"joint": "steer", "rake": rake})
            inv = (Matrix.Translation(sp) @ E(rake).to_matrix().to_4x4()).inverted()
        for name, A in B.parts.items():
            rec = A.build(col)
            if name == "steer":
                rec["loops"] = [(tuple(inv @ Vector(p)), tuple(inv.to_3x3() @ Vector(n)), c) for p, n, c in rec["loops"]]
                g.leaf(rec, piv["steer"], f"{vid}_steer_mesh")
            elif name == "steering":
                st = B.steering
                piv["steering"] = g.node(f"{vid}_steering", root, translation=list(st["pos"]), rotation=list_q(E(st["tilt"])), extras={"joint": "steering"})
                g.leaf(rec, piv["steering"], f"{vid}_steering_mesh")
            else:
                g.leaf(rec, root, f"{vid}_{name}", extras={"part": name, "tint": rec["tint"]})
            tris += rec["tri_count"]; verts += rec["verts"]
        wheels = []
        for w in B.wheels:
            rec = w["asset"].build(col)
            pos = Vector(w["pos"])
            if w["under"] == "steer":
                parent, local = piv["steer"], inv @ pos
            else:
                parent, local = root, pos
            n = g.node(f"{vid}_{w['name']}", parent, translation=list(local), extras={"joint": "wheel", "r": w["r"], "steer": w["steer"]})
            g.leaf(rec, n, f"{vid}_{w['name']}_mesh")
            wheels.append(dict(node=w["name"], r=w["r"], steer=w["steer"] or w["under"] == "steer", pos=[round(c, 3) for c in pos]))
            tris += rec["tri_count"]; verts += rec["verts"]
        anchors = {}
        for k, p in B.anchors.items():
            g.node(f"{vid}_{k}", root, translation=list(p), extras={"anchor": k})
            anchors[k] = [round(c, 3) for c in p]
        pts = [Vector(v) for A in B.parts.values() for v in A.V] + [Vector(w["pos"]) + Vector((0, s * w["r"], 0)) for w in B.wheels for s in (1, -1)]
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        zs = [w["pos"][2] for w in B.wheels]
        seats = {k: (meta["clip"] if k == "seat" or meta["kind"] == "bike" else "passenger") for k in anchors}
        meta_all[vid] = dict(meta, id=vid, seats=seats, wheels=wheels, anchors=anchors, steer=("steer" if B.steer else None),
                             steering=("steering" if B.steering else None), glass=("glass" in B.parts),
                             size=[round(hi[i] - lo[i], 2) for i in range(3)], wheelbase=round(max(zs) - min(zs), 3),
                             verts=verts, tris=tris)
    return g, meta_all


def list_q(q):
    return [q.x, q.y, q.z, q.w]


def write_table(man):
    path = os.path.join(OUT, "CHARS.md")
    head_txt = open(path).read().split("## Contents")[0] if os.path.exists(path) else "# Characters and drivable vehicles\n\n"
    out = [f"## Contents (mirrors chars.json; total {man['total_bytes'] / 1024:.0f} kB)\n",
           "\n### Characters\n\n| id | role | scale | tris | default props | note |\n|---|---|---|---|---|---|"]
    for k, c in man["characters"].items():
        out.append(f"| `{k}` | {c['role']} | {c['scale']} | {c['tris']} | {', '.join(c['props']) or '—'} | {c['note']} |")
    out.append("\n### Clips\n\n| clip | s | loop | speed m/s | props | ground |\n|---|---|---|---|---|---|")
    for k, c in man["clips"].items():
        out.append(f"| `{k}` | {c['duration']} | yes | {c.get('speed', '—')} | {', '.join(c.get('props', [])) or '—'} | {c['ground']} |")
    out.append("\n### Vehicles\n\n| id | kind | size x×y×z m | wheelbase | wheels | seats | tris | note |\n|---|---|---|---|---|---|---|---|")
    for k, v in man["vehicles"].items():
        out.append(f"| `{k}` | {v['kind']} | {'×'.join(f'{x:.2f}' for x in v['size'])} | {v['wheelbase']} | {len(v['wheels'])} | {', '.join(v['anchors'])} | {v['tris']} | {v['note']} |")
    out.append("\n### Props\n\n| id | bone | tris | note |\n|---|---|---|---|")
    for k, p in man["props"].items():
        out.append(f"| `{k}` | {p['bone']} | {p['tris']} | {p['note']} |")
    with open(path, "w") as f:
        f.write(head_txt + "\n".join(out) + "\n")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    os.makedirs(OUT, exist_ok=True)
    root = bpy.context.scene.collection
    gp, chars_meta, props_meta, clips_meta = build_people(root)
    gv, veh_meta = build_vehicles(root)
    files = {}
    for name, g in (("people", gp), ("vehicles", gv)):
        raw = g.write(None)
        gz = gzip.compress(raw, 9, mtime=0)
        with open(os.path.join(OUT, f"{name}.glb.gz"), "wb") as f:
            f.write(gz)
        files[name] = {"file": f"{name}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw)}
        print(f"{name}: glb {len(raw)} B, gz {len(gz)} B")
    man = {
        "version": 1,
        "source": "tools/blender/chars.py (original models and motion made in code; no third-party meshes or motion data)",
        "format": "gzip of a GLB (KHR_mesh_quantization); people: one skeleton, skinned figures (rigid skinning), props, clips; vehicles: pivots + anchors",
        "files": files,
        "total_bytes": sum(f["bytes"] for f in files.values()),
        "bones": [b for b, _, _ in BONES],
        "rig": {"leg": list(LEG), "arm": list(ARM), "ankle": ANKLE, "hip": REST["hips"].y},
        "layouts": {"bike": BIKE, "car": CAR, "stool": STOOL},
        "characters": chars_meta, "clips": clips_meta, "props": props_meta, "vehicles": veh_meta,
    }
    with open(os.path.join(OUT, "chars.json"), "w") as f:
        json.dump(man, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(man)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "tools", "blender", "chars.blend"), compress=True)
    print("total gz bytes", man["total_bytes"])


main()
