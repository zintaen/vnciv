"""G5a / humans: rigged, near-realistic people with skeletal animation and drivable vehicles for the role-play mode.

    python3 tools/blender/mh.py fetch                                  # once: MakeHuman data (CC0) → data/raw/big
    blender -b --factory-startup -P tools/blender/chars.py          # → web/assets/game/chars/

Writes the people (one shared skeleton; per character a skinned LOD0, LOD1 and LOD2 mesh; swappable hair meshes for
the player's bodies; props and hats; every animation clip) split by tools/chars_split.py into chars/people-*.glb.gz
(base, lod1, one LOD0 per character, hair per body: each <= 200 kB gz, streamed as needed), chars/vehicles.glb.gz (5 drivable vehicles: body, wheel
pivots, steering pivot, seat anchors, glass) and chars/chars.json (the manifest web/js/ext/game/chars.js reads),
refreshes the table in chars/CHARS.md and saves tools/blender/chars.blend.

People: MakeHuman 1.x bodies (CC0; tools/blender/humans.py: macro body → our 18 bones → arms down / legs straight →
fitted onto the shared skeleton → dressed → decimated). Clothes, hair, hats, props, vehicles and every clip are made
here in code (no third-party motion data, no Mixamo).

Conventions (as the kit, web/assets/game/ASSETS.md): metres, three.js space (x right, y up, +z = the model's front;
the character's left hand is +x). People: COLOR_0 rgb = sRGB colour, alpha = tint / 4 (0 keep, 1 paint A, 2 paint B,
3 skin tone); props and vehicles: alpha = tint / 2 as the kit. Bones keep identity rest orientation (bind pose = the
standing figure, arms down), so a rotation track is the bone's rotation relative to its parent in character space.
Smooth skinning (up to 4 bones per vertex).

Feet: walking clips are made in place from foot paths (stance: the ankle slides back at exactly the clip's speed, the
heel lifts over the toes before toe-off; swing: an arc) solved with two-bone IK, and the hips are lowered whenever a
foot would be out of reach, so a character moved at `speed` × timeScale with `timeScale = v / speed` keeps its stance
foot fixed on the ground. Seated clips put the feet on the floorboard / pegs / car floor and the hands on the grips /
steering wheel of the vehicles below, which are built around the same numbers (BIKE, CAR). chars.test.mjs checks both.
"""
import gzip
import json
import os
import sys
from math import pi, sin, cos, atan2, acos, sqrt, exp

import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vnkit_lib import Asset, M, lathe, cyl, cone, sphere, capsule, box, loft, sweep, xf  # noqa: E402
from chars_glb import GLB  # noqa: E402
import humans as HU  # noqa: E402
import garments as GM  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "web", "assets", "game", "chars")

W = "#ffffff"
HAIR, DARK, TYRE, METAL, GLASS = "#1b1714", "#2a2622", "#22201e", "#9a9ea3", "#22303c"
SKINS = ["#f1c9a5", "#dcae84", "#b98460", "#8d5a3b"]  # = logic.js LOOK.skin (the player's choices)

# ================================================= skeleton ==========================================================
SK = HU.skeleton()
BONES = [(b, HU.PARENTS[b], SK["rest"][b]) for b in HU.BONES]  # name, parent, rest position (the bind pose)
BI = {b[0]: i for i, b in enumerate(BONES)}
PARENT = {b[0]: b[1] for b in BONES}
REST = {b[0]: Vector(b[2]) for b in BONES}
LEG, ARM, ANKLE = SK["leg"], SK["arm"], SK["ankle"]
HIP = REST["hips"].y
HEEL = 0.065  # ankle → back of the heel (the foot lands on it)
GRIP = 0.075  # wrist joint → centre of the closed hand
_hv = SK["V"][HU.base().body][HU.base().W18[HU.base().body, HU.BI["head"]] > 0.5]
HEAD_TOP = float(_hv[:, 1].max())  # the reference head top (hats are made for it)
_hv_top = _hv[_hv[:, 1] > HEAD_TOP - 0.12]
HEAD_Z_REF = float(0.5 * (_hv_top[:, 2].min() + _hv_top[:, 2].max()))  # actual cranium Z center (~+0.036 m forward)


def E(x=0.0, y=0.0, z=0.0):
    return Euler((x, y, z), 'XYZ').to_quaternion()


# ================================================= bodies and outfits ================================================
# MakeHuman macro settings (race asian). m1/f1 are the player's bodies (swappable hair); the others expand body diversity.
BODIES = {
    "m1": dict(gender=1.0, age=0.5, muscle=0.55, weight=0.5, height=0.525),
    "f1": dict(gender=0.0, age=0.5, muscle=0.45, weight=0.45, height=0.56),
    "m2": dict(gender=1.0, age=0.62, muscle=0.5, weight=0.66, height=0.50),
    "f2": dict(gender=0.0, age=0.66, muscle=0.45, weight=0.6, height=0.535),
    "el": dict(gender=0.0, age=0.9, muscle=0.35, weight=0.45, height=0.52),
    "ch": dict(gender=0.5, age=0.17, muscle=0.5, weight=0.45, height=0.6),
    "m_slim": dict(gender=1.0, age=0.36, muscle=0.38, weight=0.35, height=0.64,
                   extra={"bodyshapes/bodyshapes-elvs-man-lean-column": 0.65, "stomach/stomach-tone-incr": 0.30}),
    "m_ath": dict(gender=1.0, age=0.44, muscle=0.84, weight=0.52, height=0.62,
                  extra={"bodyshapes/bodyshapes-elvs-man-invert-triangle": 0.55, "torso/torso-vshape-incr": 0.40, "stomach/stomach-tone-incr": 0.40}),
    "m_heavy": dict(gender=1.0, age=0.68, muscle=0.50, weight=0.80, height=0.525,
                    extra={"bodyshapes/bodyshapes-elvs-man-apple": 0.50, "stomach/stomach-tone-decr": 0.40}),
    "f_slim": dict(gender=0.0, age=0.35, muscle=0.35, weight=0.34, height=0.665,
                   extra={"bodyshapes/bodyshapes-elvs-fem-neat-hourglass": 0.55}),
    "f_tall": dict(gender=0.0, age=0.42, muscle=0.60, weight=0.44, height=0.675,
                   extra={"bodyshapes/bodyshapes-elvs-fem-lean-column": 0.50}),
    "el_m": dict(gender=1.0, age=0.88, muscle=0.32, weight=0.42, height=0.49,
                 extra={"torso/torso-scale-depth-incr": 0.15}),
}
# 18 distinct sculpted faces built from MakeHuman head/jaw/cheek/nose/eye/lip targets and paired with the 10 face textures.
FACES = {
    "face_m1": dict(body="m1", tex="young_m_clean", beard=0.0, brows=0.65,
                    targets={"head/head-oval": 0.55, "eyes/l-eye-scale-incr": 0.18, "eyes/r-eye-scale-incr": 0.18}),
    "face_m2": dict(body="m2", tex="mid_m_weathered", beard=0.22, brows=0.72,
                    targets={"head/head-square": 0.55, "chin/chin-width-incr": 0.45, "nose/nose-width1-incr": 0.35, "cheek/l-cheek-bones-incr": 0.30, "cheek/r-cheek-bones-incr": 0.30}),
    "face_m3": dict(body="m_ath", tex="young_m_sharp", beard=0.14, brows=0.76,
                    targets={"head/head-rectangular": 0.50, "chin/chin-bones-incr": 0.50, "chin/chin-prominent-incr": 0.35, "eyebrows/eyebrows-angle-down": 0.28, "nose/nose-scale-depth-incr": 0.30}),
    "face_m4": dict(body="m_slim", tex="young_m_clean", beard=0.0, brows=0.64,
                    targets={"head/head-invertedtriangular": 0.45, "head/head-fat-decr": 0.35, "chin/chin-width-decr": 0.30, "eyes/l-eye-scale-incr": 0.25, "eyes/r-eye-scale-incr": 0.25}),
    "face_m5": dict(body="m_heavy", tex="mid_m_weathered", beard=0.25, brows=0.70,
                    targets={"head/head-round": 0.65, "head/head-fat-incr": 0.45, "cheek/l-cheek-volume-incr": 0.45, "cheek/r-cheek-volume-incr": 0.45, "nose/nose-nostrils-width-incr": 0.40}),
    "face_m6": dict(body="m2", tex="mid_m_mustache", beard=0.38, brows=0.74,
                    targets={"head/head-diamond": 0.50, "cheek/l-cheek-bones-incr": 0.55, "cheek/r-cheek-bones-incr": 0.55, "nose/nose-curve-convex": 0.30, "mouth/mouth-scale-horiz-incr": 0.25}),
    "face_m7": dict(body="m1", tex="young_m_sharp", beard=0.15, brows=0.72,
                    targets={"head/head-oval": 0.30, "nose/nose-point-up": 0.25, "eyes/l-eye-epicanthus-out": 0.30, "eyes/r-eye-epicanthus-out": 0.30, "chin/chin-height-incr": 0.35}),
    "face_m8": dict(body="m_heavy", tex="mid_m_mustache", beard=0.42, brows=0.76,
                    targets={"head/head-square": 0.70, "chin/chin-jaw-drop-incr": 0.30, "eyebrows/eyebrows-angle-down": 0.35, "nose/nose-width1-incr": 0.45}),
    "face_f1": dict(body="f1", tex="young_f_soft", beard=0.0, brows=0.58,
                    targets={"head/head-oval": 0.60, "eyes/l-eye-scale-incr": 0.30, "eyes/r-eye-scale-incr": 0.30, "chin/chin-width-decr": 0.25, "mouth/mouth-angles-up": 0.22}),
    "face_f2": dict(body="f2", tex="mid_f_warm", beard=0.0, brows=0.60,
                    targets={"head/head-round": 0.60, "cheek/l-cheek-volume-incr": 0.40, "cheek/r-cheek-volume-incr": 0.40, "nose/nose-width1-incr": 0.25, "mouth/mouth-upperlip-volume-incr": 0.25}),
    "face_f3": dict(body="f_slim", tex="young_f_soft", beard=0.0, brows=0.56,
                    targets={"head/head-invertedtriangular": 0.55, "chin/chin-width-decr": 0.45, "chin/chin-height-decr": 0.25, "eyes/l-eye-scale-incr": 0.38, "eyes/r-eye-scale-incr": 0.38, "nose/nose-width1-decr": 0.25}),
    "face_f4": dict(body="f_tall", tex="young_f_makeup", beard=0.0, brows=0.66,
                    targets={"head/head-diamond": 0.55, "cheek/l-cheek-bones-incr": 0.50, "cheek/r-cheek-bones-incr": 0.50, "eyebrows/eyebrows-angle-up": 0.30, "eyes/l-eye-corner2-up": 0.35, "eyes/r-eye-corner2-up": 0.35}),
    "face_f5": dict(body="f1", tex="young_f_makeup", beard=0.0, brows=0.66,
                    targets={"head/head-oval": 0.40, "head/head-square": 0.22, "mouth/mouth-upperlip-volume-incr": 0.30, "mouth/mouth-lowerlip-volume-incr": 0.30, "nose/nose-scale-depth-incr": 0.25}),
    "face_f6": dict(body="f2", tex="mid_f_warm", beard=0.0, brows=0.60,
                    targets={"head/head-triangular": 0.35, "head/head-round": 0.30, "eyes/l-eye-bag-incr": 0.20, "eyes/r-eye-bag-incr": 0.20, "mouth/mouth-angles-up": 0.30}),
    "face_f7": dict(body="f_slim", tex="young_f_soft", beard=0.0, brows=0.58,
                    targets={"head/head-oval": 0.35, "chin/chin-height-incr": 0.22, "eyes/l-eye-epicanthus-out": 0.25, "eyes/r-eye-epicanthus-out": 0.25, "nose/nose-point-down": 0.15}),
    "face_el": dict(body="el", tex="elder_f", beard=0.0, aged=True, brows=0.45,
                    targets={"head/head-oval": 0.40, "cheek/l-cheek-bones-incr": 0.45, "cheek/r-cheek-bones-incr": 0.45, "eyes/l-eye-bag-incr": 0.50, "eyes/r-eye-bag-incr": 0.50, "mouth/mouth-angles-up": 0.18}),
    "face_el_m": dict(body="el_m", tex="elder_m", beard=0.16, aged=True, brows=0.48,
                      targets={"head/head-rectangular": 0.45, "cheek/l-cheek-volume-incr": -0.35, "cheek/r-cheek-volume-incr": -0.35, "eyes/l-eye-bag-incr": 0.55, "eyes/r-eye-bag-incr": 0.55}),
    "face_ch": dict(body="ch", tex="child", beard=0.0, brows=0.55,
                    targets={"head/head-round": 0.50, "cheek/l-cheek-volume-incr": 0.50, "cheek/r-cheek-volume-incr": 0.50, "eyes/l-eye-scale-incr": 0.40, "eyes/r-eye-scale-incr": 0.40, "nose/nose-scale-depth-decr": 0.30}),
}
HAIRS = [
    "short", "long", "bun", "curly", "shaved",
    "bob", "ponytail", "twin_braids", "topknot", "undercut",
    "side_part", "layered_long", "pixie", "slick_back", "bangs_long", "wavy_mid",
]  # = logic.js LOOK.hair (0..4 preserved; 5..15 added in M3-A)
NECK_HAIRS = {"long", "bob", "ponytail", "twin_braids", "layered_long", "bangs_long", "wavy_mid"}
SWAP = ("m1", "f1")
_fits = {}


def body(bid):
    if bid not in _fits:
        cfg = BODIES[bid]
        macro = {k: v for k, v in cfg.items() if k != "extra"}
        _fits[bid] = HU.fit(dict(HU.REF, **macro), extra=cfg.get("extra"))
    return _fits[bid]


def _toe():
    """Ankle → tip of the longest (rigid) foot among the bodies: the heel lifts about it, so no toe dips below ground."""
    B = HU.base()
    out = 0.0
    for bid in BODIES:
        V, _ = body(bid)
        f = B.body[B.W18[B.body, HU.BI["foot_L"]] > 0.5]
        out = max(out, float(V[f, 2].max() - REST["foot_L"].z))
    return round(out + 0.004, 4)


TOE = _toe()


def P(part, m):
    """A vnkit primitive placed by M(): (V, F) as numpy-friendly lists."""
    V, F = xf(part, m)
    return [tuple(v) for v in V], F


SKILLS_HAIR = os.path.join(ROOT, ".agents", "skills", "scenario-blender-hair", "scripts")
if SKILLS_HAIR not in sys.path:
    sys.path.insert(0, SKILLS_HAIR)
import bx_hair as BH  # noqa: E402


def two_sided(V, F, N=None, back=0.003):
    """A sheet seen from both sides: the faces again, reversed, pushed `back` along -normal."""
    V = np.asarray(V, float)
    if N is None:
        N = HU.vnormals(V, F)
    n = len(V)
    return np.vstack([V, V - N * back]), list(F) + [tuple(i + n for i in reversed(f)) for f in F]


def drape_cloth(D, V, F, col, bone_w, tint=0, colors=None, ratio=0.7, fab="cotton", solidify=0.0036, pin_mask=None, cloth_sim=True, fold_amp=0.0024, apply_folds=True):
    """Run Blender Cloth simulation + Multires fold sculpt + Solidify double-sided manifold thickness on a draped
    garment sheet (replaces flat two_sided slabs), preserving vertex weights, colours, and cylindrical UVs."""
    V = np.asarray(V, float)
    F = [tuple(int(i) for i in f) for f in F]
    if isinstance(bone_w, str):
        W = np.zeros((len(V), HU.NB))
        W[:, HU.BI[bone_w]] = 1.0
    else:
        W = np.asarray(bone_w, float)
    C = np.asarray(colors, float) if colors is not None else np.tile(HU.hexc(col), (len(V), 1))
    FU = [tuple((0.5 + atan2(V[i][0], V[i][2]) / (2 * pi), float(np.clip(V[i][1] / 2.0, 0.0, 1.0))) for i in f) for f in F]
    ref = HU.cloth_refine(D, V, F, C, W, FU=FU, pin_mask=pin_mask, cloth_sim=cloth_sim, solidify=solidify,
                          rim_only=False, fold_amp=fold_amp, fab=fab, apply_folds=apply_folds)
    return ref["V"], ref["F"], ref["W"], ref["C"], ref["FU"]


def drape(D, y0, y1, th0, th1, off, back=False, rows=14, cols=14, widen=0.0, below=None, ys=None, drape_relax=1.0):
    """A sheet hanging around the body from y0 down to y1 over the angles th0..th1 (radians, 0 = straight ahead,
    or straight back when back=True): each row sits `off` outside the body at its height, never closer to the axis
    than the row above (so it hangs from the hips / head instead of following the legs or neck).
    `below`: ignore body vertices of these bones (e.g. arms). Returns V (rows × cols), F."""
    Vb = D.V[D.B.body]
    keep = np.ones(len(Vb), bool)
    if below is not None:
        keep &= below[D.B.body] < 0.5
    Vb = Vb[keep]
    ys = np.linspace(y0, y1, rows) if ys is None else np.asarray(ys)
    rows = len(ys)
    V, prev = [], None
    for k, y in enumerate(ys):
        band = Vb[np.abs(Vb[:, 1] - y) < 0.012]
        if len(band) < 8:
            band = Vb[np.argsort(np.abs(Vb[:, 1] - y))[:40]]
        c = np.array([0.0, band[:, 2].mean()])
        f = 1 + widen * k / (rows - 1)
        th = np.linspace(th0 * f, th1 * f, cols)
        phi = np.arctan2(band[:, 0], band[:, 2] - c[1]) if not back else np.arctan2(band[:, 0], -(band[:, 2] - c[1]))
        rho = np.hypot(band[:, 0], band[:, 2] - c[1])
        r = np.array([rho[np.abs(phi - t) < 0.22].max() if (np.abs(phi - t) < 0.22).any() else 0.0 for t in th])
        for i in range(cols):  # fill gaps from the neighbours
            if r[i] == 0:
                r[i] = r[r > 0].min() if (r > 0).any() else 0.1
        for _ in range(3):  # smooth across the columns (no ragged edges or shards)
            r = np.concatenate([[r[0]], (r[:-2] + 2 * r[1:-1] + r[2:]) / 4, [r[-1]]])
        r = r + off
        if prev is not None:
            r = np.maximum(r, prev * drape_relax)
        prev = r
        sz = -1 if back else 1
        V += [(r[i] * sin(th[i]), y, c[1] + sz * r[i] * cos(th[i])) for i in range(cols)]
    F = [(k * cols + i, k * cols + i + 1, (k + 1) * cols + i + 1, (k + 1) * cols + i) for k in range(rows - 1) for i in range(cols - 1)]
    if back:
        F = [tuple(reversed(f)) for f in F]
    return np.array(V), F


def neck_w(D, P_):
    """Weights blending head → spine down the neck (hair hanging on the back)."""
    W = np.zeros((len(P_), HU.NB))
    t = np.clip((P_[:, 1] - (D.y["neck"] - 0.06)) / 0.1, 0, 1)
    W[:, HU.BI["head"]] = t
    W[:, HU.BI["spine"]] = 1 - t
    return W


def _eval_hair_cards(D, style, col, female=False, seed=5, layers=2, card_scale=1.0, under_nonla=False):
    """Build multi-layered Hair Curves in Blender 5.3 -> convert via Geometry Nodes (BX Hair Cards) to layered
    alpha-mapped hair cards UV-mapped along strand flow into hair_m's 4 strand columns.
    Returns (V, F, C, W, FU) in three.js coordinates."""
    is_long_back = style in ("long", "layered_long", "bangs_long", "wavy_mid", "bob")
    is_short_m = style in ("short", "side_part", "slick_back", "undercut")
    is_sleek = is_short_m or style in ("bun", "topknot")
    front = (-0.0060 if is_short_m else (-0.002 if style not in ("bun", "topknot", "slick_back") else 0.000)) + (0.002 if female else 0.0)
    mask, top, zf, zb = D.scalp(front=front, nape=(-0.05 if female or is_long_back else (0.004 if is_short_m else -0.01)), sides=0.008)
    ids, F_sc = HU._sub(mask, D.B.body_faces)
    # Raise short-male scalp surface just outside clean low-relief cap (+5.0mm) so single arched card layer never fights clumps
    P_sc = D.V[ids] + D.N[ids] * (0.0050 if is_short_m else (0.0040 if (style == "short" and female) or style == "pixie" else 0.0030))
    FU_sc = HU.body_uv()
    ring_sc = HU.border_rings(len(P_sc), F_sc, 4)
    crown3 = np.array([0.015 if style not in ("bun", "topknot", "twin_braids") else 0.0, top - 0.015, (zf + zb) * 0.5 - 0.005])
    head_mask_b = D.B.W18[D.B.body, HU.BI["head"]] > 0.5
    skull_v = D.V[D.B.body][head_mask_b]
    skull_n = D.N[D.B.body][head_mask_b]
    sk_up = skull_v[skull_v[:, 1] > top - 0.135]
    sk_c3 = np.array([0.0, top - 0.105, float(0.5 * (sk_up[:, 2].min() + sk_up[:, 2].max()))])
    sk_rad3 = np.array([
        max(0.088, float(np.abs(sk_up[:, 0]).max()) + 0.008),
        max(0.112, float(top - sk_c3[1]) + 0.008),
        max(0.098, 0.5 * float(sk_up[:, 2].max() - sk_up[:, 2].min()) + 0.008),
    ])
    skull_rad3 = sk_rad3 - 0.008
    head_c3 = sk_c3
    eye_y = float(D.V[D.B.eye_obj[1], 1].mean())
    brow_y = eye_y + 0.052
    neck_y = D.y["neck"]
    cap_mask, *_ = D.scalp(front=front, nape=0.0, sides=0.008)
    cap_back = D.V[cap_mask & (D.V[:, 2] < sk_c3[2] - 0.005)]
    cap_nape_y = float(cap_back[:, 1].min()) if len(cap_back) else (neck_y + 0.068)
    bun_c3 = np.array([0.0, top - 0.085, zb - 0.028])
    topknot_c3 = np.array([0.0, top + 0.016, (zf + zb) * 0.45])
    base_c = HU.hexc(col)
    rng = np.random.default_rng(seed)

    def clamp_ellip(pts, off_min, off_max=None):
        """Clamp points smoothly to ellipsoidal offsets around the actual skull (no spherical side blowup)."""
        r_lo = np.maximum(skull_rad3 + off_min, 1e-4)
        rel = pts - sk_c3
        d_lo = np.linalg.norm(rel / r_lo, axis=1, keepdims=True)
        out = np.where(d_lo < 1.0, sk_c3 + rel / np.maximum(d_lo, 1e-6), pts)
        if off_max is not None:
            r_hi = np.maximum(skull_rad3 + off_max, 1e-4)
            rel2 = out - sk_c3
            d_hi = np.linalg.norm(rel2 / r_hi, axis=1, keepdims=True)
            out = np.where(d_hi > 1.0, sk_c3 + rel2 / np.maximum(d_hi, 1e-6), out)
        return out

    def clamp_skull(pts, off_lo, off_hi):
        """Clamp points along the nearest real skull surface normal (keeps nape tight against inward occiput/neck)."""
        out = pts.copy()
        for a0 in range(0, len(pts), 256):
            sl = pts[a0:a0 + 256]
            d2 = ((sl[:, None, :] - skull_v[None, :, :]) ** 2).sum(2)
            jj = np.argmin(d2, axis=1)
            s_p = skull_v[jj]
            s_n = skull_n[jj]
            dn = ((sl - s_p) * s_n).sum(1)
            lo_v = off_lo[a0:a0 + 256, 0] if np.ndim(off_lo) == 2 else off_lo
            hi_v = off_hi[a0:a0 + 256, 0] if np.ndim(off_hi) == 2 else off_hi
            dn_cl = np.clip(dn, lo_v, hi_v)
            out[a0:a0 + 256] = sl + s_n * (dn_cl - dn)[:, None]
        return out

    def clamp_short_m(pts, off_lo, off_hi):
        """Blend cranial ellipsoid clamping above ear level smoothly into real-skull clamping at the nape."""
        p_el = clamp_ellip(pts, off_lo, off_hi)
        w_nape = np.clip((top - 0.100 - pts[:, 1]) / 0.020, 0.0, 1.0)
        if not (w_nape > 1e-4).any():
            return p_el
        m_n = w_nape > 1e-4
        lo_m = off_lo[m_n] if np.ndim(off_lo) == 2 else off_lo
        hi_m = off_hi[m_n] if np.ndim(off_hi) == 2 else off_hi
        p_sk = clamp_skull(pts[m_n], lo_m, hi_m)
        out = p_el.copy()
        out[m_n] = (1.0 - w_nape[m_n, None]) * p_el[m_n] + w_nape[m_n, None] * p_sk
        return out

    win = bpy.context.window or (bpy.data.window_managers[0].windows[0] if bpy.data.window_managers[0].windows else None)
    prev_scene = win.scene if win else bpy.context.scene
    sc = bpy.data.scenes.new("_HairCards")
    if win:
        win.scene = sc
    created = []
    try:
        # Build scalp surface object in Blender axes (x, -z, y)
        me_sc = bpy.data.meshes.new("_Scalp")
        me_sc.from_pydata([(float(x), float(-z), float(y)) for x, y, z in P_sc], [], [tuple(int(i) for i in f) for f in F_sc])
        me_sc.validate(clean_customdata=False)
        uvl = me_sc.uv_layers.new(name="UVMap")
        uvl.data.foreach_set("uv", np.array([c for f in FU_sc for c in f], dtype=np.float32).ravel())
        ob_sc = bpy.data.objects.new("_Scalp", me_sc)
        sc.collection.objects.link(ob_sc)
        created.append(ob_sc)
        dg_v = ob_sc.vertex_groups.new(name="density")
        for vi in range(len(P_sc)):
            if is_short_m:
                in_nape_edge = (P_sc[vi, 2] < sk_c3[2] - 0.005) and (P_sc[vi, 1] < head_c3[1] - 0.010)
                if in_nape_edge and ring_sc[vi] <= 2:
                    w_d = 0.0
                elif style == "slick_back" and (P_sc[vi, 2] >= sk_c3[2] + 0.025) and (abs(P_sc[vi, 0]) <= 0.055):
                    w_d = 0.35 if ring_sc[vi] == 1 else (0.75 if ring_sc[vi] == 2 else (1.0 if ring_sc[vi] >= 3 else 0.0))
                else:
                    w_d = 0.0 if ring_sc[vi] <= 1 else (0.55 if ring_sc[vi] == 2 else 1.0)
            else:
                w_d = 0.72 if ring_sc[vi] == 0 else (0.94 if ring_sc[vi] == 1 else 1.0)
            dg_v.add([vi], w_d, "REPLACE")

        # Layer specs: (spacing, density, card_width, segs, resample, tip_scale, off_n, cols_range, shade_mul)
        n_res = 7 if is_long_back else (6 if (style in ("ponytail", "twin_braids") or is_short_m) else 5)
        w0 = 0.013 if is_short_m else (0.023 if style in ("bun", "topknot") else 0.028)
        w1 = 0.012 if is_short_m else (0.018 if style in ("bun", "topknot") else 0.021)
        sg = 2 if (is_short_m or not is_sleek) else 1
        o0 = 0.0006 if is_short_m else (0.0018 if style in ("bun", "topknot") else 0.0038)
        o1 = 0.0020 if is_short_m else (0.0036 if style in ("bun", "topknot") else 0.0062)
        if layers >= 2:
            if is_short_m:
                # One well-spaced, smoothly arched curved card layer prevents planar diamond Z-slicing on spherical skulls
                layer_cfgs = [
                    (0.024, 1050.0 * card_scale, w0, sg, n_res + 1, 0.45, o0, (0, 4), 0.98),
                ]
            else:
                layer_cfgs = [
                    (0.022, 3600.0 * card_scale, w0, sg, n_res + 1, 0.54, o0, (0, 2), 0.86),
                    (0.025, 2300.0 * card_scale, w1, sg, n_res + 1, 0.48, o1, (2, 4), 0.95),
                ]
        else:
            layer_cfgs = [
                (0.042, 950.0 * card_scale, w0, 1, max(4, n_res - 1), 0.48, o0, (0, 3), 0.88),
            ]

        Vs_all, Fs_all, Cs_all, UVs_all = [], [], [], []

        def write_curved_guides(hair_ob, pts3):
            """Write 3D (N, K, 3) three-space guide polylines into hair_ob in Blender axes and snap roots."""
            pts_bl = pts3[:, :, [0, 2, 1]] * np.array([1.0, -1.0, 1.0])
            n_c, k_p, _ = pts_bl.shape
            cv = hair_ob.data
            cv.add_curves([k_p] * n_c)
            cv.attributes["position"].data.foreach_set("vector", pts_bl.astype(np.float32).ravel())
            cv.update_tag()
            BH.snap_to_surface(hair_ob, "NEAREST")

        def run_groom(surf_ob, sp, dens, width, segs, resamp, tip_sc, off_n, col_rng, sh_mul, is_bun_knot=False, l_seed=0):
            P_w, N_w = BH.sample_roots(surf_ob, sp, mask="density" if not is_bun_knot else None, threshold=0.22, seed=seed + l_seed, max_roots=120 if is_short_m else 540)
            if len(P_w) == 0:
                return
            hair_ob = BH.new_groom(surf_ob, f"_HC_{l_seed}")
            created.append(hair_ob)
            P3 = P_w[:, [0, 2, 1]] * np.array([1.0, 1.0, -1.0])
            N3 = N_w[:, [0, 2, 1]] * np.array([1.0, 1.0, -1.0])
            n_g = len(P3)
            if is_bun_knot:
                pts_n = 6
                pts3 = np.zeros((n_g, pts_n, 3), dtype=np.float64)
                p = P3 + N3 * 0.002
                pts3[:, 0] = p
                for k in range(1, pts_n):
                    rel = p - bun_c3
                    tang = np.cross(np.array([0.0, 0.25, 1.0]), rel)
                    tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-6)
                    p = p + tang * (0.085 / (pts_n - 1))
                    rel2 = p - bun_c3
                    d2 = np.maximum(np.linalg.norm(rel2, axis=1, keepdims=True), 1e-6)
                    p = bun_c3 + rel2 / d2 * 0.050
                    pts3[:, k] = p
                write_curved_guides(hair_ob, pts3)
            elif style in ("long", "layered_long", "bangs_long", "wavy_mid", "bob"):
                pts_n = 8
                rad = P3 - crown3
                rad[:, 1] = 0.0
                rad /= np.maximum(np.linalg.norm(rad, axis=1, keepdims=True), 1e-4)
                front_m = P3[:, 2] > crown3[2] + 0.025
                back_m = P3[:, 2] < crown3[2] - 0.01
                part_sx = np.tanh(P3[:, 0] * 12.0)[:, None] * np.array([0.64, 0.0, 0.0])
                if style == "bangs_long":
                    flow0 = np.where(front_m[:, None], np.array([0.0, -0.78, 0.22]),
                                     np.where(back_m[:, None], rad * 0.42 + np.array([0.0, -0.78, -0.18]),
                                              rad * 0.62 + np.array([0.0, -0.68, -0.16])))
                else:
                    flow0 = np.where(front_m[:, None], part_sx + np.array([0.0, -0.58, -0.14]),
                                     np.where(back_m[:, None], rad * 0.40 + np.array([0.0, -0.80, -0.16]),
                                              rad * 0.62 + np.array([0.0, -0.68, -0.16])))
                flow0 /= np.maximum(np.linalg.norm(flow0, axis=1, keepdims=True), 1e-6)
                if style == "bob":
                    lengths = np.where(front_m, 0.13, np.where(back_m, 0.19, 0.18)) * rng.uniform(0.92, 1.05, n_g)
                elif style == "wavy_mid":
                    lengths = np.where(front_m, 0.14, np.where(back_m, 0.25, 0.22)) * rng.uniform(0.90, 1.08, n_g)
                elif style == "layered_long":
                    lengths = np.where(front_m, 0.15, np.where(back_m, 0.35, 0.26)) * rng.uniform(0.84, 1.10, n_g)
                elif style == "bangs_long":
                    lengths = np.where(front_m, 0.048, np.where(back_m, 0.34, 0.27)) * rng.uniform(0.90, 1.06, n_g)
                else:
                    lengths = np.where(front_m, 0.14, np.where(back_m, 0.34, 0.27)) * rng.uniform(0.90, 1.08, n_g)
                ds = lengths / (pts_n - 1)
                pts3 = np.zeros((n_g, pts_n, 3), dtype=np.float64)
                p = P3 + N3 * (off_n + 0.0015)
                pts3[:, 0] = p
                grav = np.array([0.0, -1.0, 0.04])
                grav /= np.linalg.norm(grav)
                phase = rng.uniform(0, 2 * pi, n_g)
                for k in range(1, pts_n):
                    t = k / (pts_n - 1)
                    d = (1.0 - min(1.0, t * 1.45)) * flow0 + min(1.0, t * 1.45) * grav
                    if style == "wavy_mid":
                        d = d + np.stack([0.22 * np.sin(t * 9.0 + phase), np.zeros(n_g), 0.12 * np.cos(t * 9.0 + phase)], axis=1)
                    elif style == "bob" and t > 0.6:
                        inward = (head_c3 - p) * np.array([0.4, 0.0, 0.4])
                        d = d + inward * 1.4
                    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
                    p = p + d * ds[:, None]
                    p = clamp_ellip(p, 0.0035)
                    # Prevent crown hair cards from arching high into a tent gap above hair_cap
                    over_top = (p[:, 1] > top - 0.03)
                    p[over_top, 1] = np.minimum(p[over_top, 1], top + 0.005)
                    is_bang = (style == "bangs_long") & front_m
                    in_face = (~is_bang) & (p[:, 1] < brow_y + 0.008) & (p[:, 2] > head_c3[2] + 0.018)
                    p[in_face, 0] = np.where(p[in_face, 0] >= 0, np.maximum(p[in_face, 0], 0.072), np.minimum(p[in_face, 0], -0.072))
                    p[in_face, 2] = np.minimum(p[in_face, 2], head_c3[2] + 0.024)
                    in_neck = (p[:, 1] < D.y["neck"] + 0.045) & (p[:, 1] > D.y["shoulder"] + 0.01)
                    p[in_neck, 2] = np.minimum(p[in_neck, 2], D.neck_z - D.neck_r - 0.022)
                    pts3[:, k] = p
                write_curved_guides(hair_ob, pts3)
            elif (style == "short" and female) or style == "pixie":
                pts_n = 6
                rad = P3 - crown3
                rad[:, 1] = 0.0
                rad /= np.maximum(np.linalg.norm(rad, axis=1, keepdims=True), 1e-4)
                front_m = P3[:, 2] > crown3[2] + 0.03
                part_sx = np.tanh((P3[:, 0] + 0.012) * 20.0)[:, None] * np.array([0.62, 0.0, 0.0])
                flow0 = np.where(front_m[:, None], part_sx + np.array([0.0, -0.58, 0.05]), rad * 0.65 + np.array([0.0, -0.60, -0.20]))
                flow0 /= np.maximum(np.linalg.norm(flow0, axis=1, keepdims=True), 1e-6)
                scale_len = 0.55 if style == "pixie" else 1.0
                lengths = np.where(front_m, 0.095, 0.16) * scale_len * rng.uniform(0.90, 1.08, n_g)
                ds = lengths / (pts_n - 1)
                pts3 = np.zeros((n_g, pts_n, 3), dtype=np.float64)
                p = P3 + N3 * (off_n + 0.004)
                pts3[:, 0] = p
                grav = np.array([0.0, -1.0, -0.10])
                for k in range(1, pts_n):
                    t = k / (pts_n - 1)
                    d = (1.0 - t * 0.85) * flow0 + (t * 0.85) * grav
                    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
                    p = p + d * ds[:, None]
                    p = clamp_ellip(p, 0.004, 0.012)
                    pts3[:, k] = p
                write_curved_guides(hair_ob, pts3)
            elif style in ("bun", "topknot", "ponytail", "twin_braids"):
                pts_n = 7 if style in ("ponytail", "twin_braids") else 5
                pts3 = np.zeros((n_g, pts_n, 3), dtype=np.float64)
                p = P3 + N3 * (off_n + 0.002)
                pts3[:, 0] = p
                if style == "topknot":
                    target3 = np.broadcast_to(topknot_c3, p.shape)
                elif style == "twin_braids":
                    tx = np.where(P3[:, 0] >= 0, 0.088, -0.088)
                    target3 = np.stack([tx, np.full(n_g, top - 0.12), np.full(n_g, zb - 0.015)], axis=1)
                else:
                    target3 = np.broadcast_to(bun_c3, p.shape)
                tie_k = 3 if style in ("ponytail", "twin_braids") else (pts_n - 1)
                for k in range(1, pts_n):
                    if k <= tie_k:
                        d = target3 - p
                        dist_b = np.linalg.norm(d, axis=1, keepdims=True)
                        L_step = dist_b / max(1, tie_k - k + 1)
                        d /= np.maximum(dist_b, 1e-6)
                        p = p + d * L_step
                        p = clamp_ellip(p, 0.0018, 0.0080)
                    else:
                        if style == "ponytail":
                            d_tail = np.array([0.0, -1.0, -0.22])
                            d_tail /= np.linalg.norm(d_tail)
                            p = p + d_tail * 0.068
                        else:  # twin_braids hanging down sides
                            d_br = np.stack([np.where(P3[:, 0] >= 0, 0.05, -0.05), np.full(n_g, -1.0), np.full(n_g, 0.08)], axis=1)
                            d_br /= np.maximum(np.linalg.norm(d_br, axis=1, keepdims=True), 1e-6)
                            p = p + d_br * 0.062
                    pts3[:, k] = p
                write_curved_guides(hair_ob, pts3)
            elif style == "curly":
                rad = P3 - crown3
                rad[:, 1] = 0.0
                rad /= np.maximum(np.linalg.norm(rad, axis=1, keepdims=True), 1e-4)
                F3 = np.array([0.0, -0.55, -0.20]) + rad * 0.85
                F3 /= np.maximum(np.linalg.norm(F3, axis=1, keepdims=True), 1e-6)
                F_bl = F3[:, [0, 2, 1]] * [1.0, 1.0, -1.0]
                lengths = np.full(n_g, 0.070) * rng.uniform(0.82, 1.15, n_g)
                BH.add_guides(hair_ob, P_w + N_w * off_n, N_w, lengths, points=6, flow=F_bl, flow_blend=0.55, droop=0.06, snap=True)
            else:  # "short" male, "undercut", "side_part", "slick_back": smooth continuous arched locks flush at root/tip
                pts_n = 7
                rad = P3 - crown3
                rad[:, 1] = 0.0
                rad /= np.maximum(np.linalg.norm(rad, axis=1, keepdims=True), 1e-4)
                front_m = P3[:, 2] > crown3[2] + 0.022
                nape_m = (P3[:, 1] < head_c3[1] + 0.005) & (P3[:, 2] < head_c3[2])
                temple_m = (~front_m) & (P3[:, 1] < brow_y + 0.052) & (np.abs(P3[:, 0]) > 0.044)
                front_w = 0.5 + 0.5 * np.tanh((P3[:, 2] - (crown3[2] + 0.022)) * 28.0)
                if style == "slick_back":
                    flow0 = np.where(temple_m[:, None], np.array([0.0, -0.45, -0.89]) + rad * 0.04,
                                     np.array([0.0, -0.22, -0.97]) + rad * 0.04)
                    lengths = np.where(nape_m, 0.026, np.where(front_m, 0.062, 0.050)) * rng.uniform(0.94, 1.05, n_g)
                elif style == "side_part":
                    back_w = 0.5 + 0.5 * np.tanh(((crown3[2] - 0.01) - P3[:, 2]) * 22.0)
                    f_part = np.tanh((P3[:, 0] + 0.024) * 26.0)[:, None] * np.array([0.76, 0.0, 0.0]) + np.array([0.0, -0.48, -0.22])
                    f_back = np.array([0.0, -0.68, -0.62]) + rad * 0.04
                    flow0 = f_part * (1.0 - 0.45 * back_w)[:, None] + f_back * (0.45 * back_w)[:, None]
                    lengths = np.where(nape_m, 0.026, np.where(temple_m, 0.038, np.where(front_m, 0.056, 0.048))) * rng.uniform(0.94, 1.05, n_g)
                elif style == "undercut":
                    top_w = np.clip((0.068 - np.abs(P3[:, 0])) / 0.022, 0.0, 1.0) * np.clip((P3[:, 1] - (top - 0.064)) / 0.022, 0.0, 1.0)
                    f_side = np.array([0.0, -0.84, -0.28]) + rad * 0.04
                    f_top = np.array([0.08, -0.28, -0.95])
                    flow0 = f_side * (1.0 - top_w)[:, None] + f_top * top_w[:, None]
                    lengths = np.where(nape_m, 0.024, 0.034 + (0.062 - 0.034) * top_w) * rng.uniform(0.94, 1.04, n_g)
                else:
                    f_front = np.array([0.24, -0.68, 0.28]) + rad * 0.04
                    f_cr_bk = np.array([0.0, -0.82, -0.30]) + rad * 0.04
                    flow0 = f_cr_bk * (1.0 - front_w)[:, None] + f_front * front_w[:, None]
                    lengths = np.where(nape_m, 0.026, np.where(temple_m, 0.038, np.where(front_m, 0.052, 0.046))) * rng.uniform(0.94, 1.05, n_g)
                flow0 /= np.maximum(np.linalg.norm(flow0, axis=1, keepdims=True), 1e-6)
                ds = lengths / (pts_n - 1)
                pts3 = np.zeros((n_g, pts_n, 3), dtype=np.float64)
                p = P3 + N3 * off_n
                pts3[:, 0] = p
                hl_y = min(brow_y + 0.004, top - 0.054)
                nape_floor = max(neck_y + 0.072, cap_nape_y + 0.005)
                ear_floor = top - 0.112
                max_h_base = (0.0056 + (0.0072 - 0.0056) * top_w) if style == "undercut" else np.where(temple_m, 0.0062, 0.0072)
                d_cur = flow0.copy()
                for k in range(1, pts_n):
                    t_k = k / (pts_n - 1)
                    arch_t = sin(pi * t_k)
                    p_try = p + d_cur * ds[:, None]
                    y_lim = np.full(n_g, neck_y - 0.05)
                    in_front = (p_try[:, 2] > sk_c3[2] + 0.028) & (np.abs(p_try[:, 0]) < 0.060)
                    y_lim = np.where(in_front, hl_y, y_lim)
                    in_ear = (np.abs(p_try[:, 0]) > 0.058) & (p_try[:, 2] > zb + 0.28 * (zf - zb)) & (p_try[:, 2] < zb + 0.74 * (zf - zb))
                    y_lim = np.where(in_ear, np.maximum(y_lim, ear_floor), y_lim)
                    in_back = p_try[:, 2] < sk_c3[2] + 0.012
                    y_lim = np.where(in_back, np.maximum(y_lim, nape_floor), y_lim)
                    near_rim = np.clip((y_lim + 0.016 - p_try[:, 1]) / 0.016, 0.0, 1.0)
                    if near_rim.any():
                        d_tan = d_cur.copy()
                        d_tan[:, 1] = np.maximum(d_tan[:, 1], -0.05)
                        d_tan /= np.maximum(np.linalg.norm(d_tan, axis=1, keepdims=True), 1e-6)
                        d_cur = (1.0 - 0.85 * near_rim)[:, None] * d_cur + (0.85 * near_rim)[:, None] * d_tan
                        d_cur /= np.maximum(np.linalg.norm(d_cur, axis=1, keepdims=True), 1e-6)
                        p_try = p + d_cur * (ds * (1.0 - 0.30 * near_rim))[:, None]
                        p_try[:, 1] = np.maximum(p_try[:, 1], y_lim)
                    r_lo = np.full((n_g, 1), 0.0044 + 0.0014 * arch_t)
                    r_hi = (0.0050 + (max_h_base - 0.0050) * arch_t)[:, None]
                    p = clamp_short_m(p_try, r_lo, r_hi)
                    pts3[:, k] = p
                write_curved_guides(hair_ob, pts3)

            interp = BH.add_asset(hair_ob, "Interpolate Hair Curves")
            BH.set_inputs(interp, {"Density": float(dens), **({"Density Mask": "attr:density"} if not is_bun_knot else {}), "Viewport Amount": 1.0})
            clump = BH.add_asset(hair_ob, "Clump Hair Curves")
            gd_c = 0.024 if is_short_m else (0.018 if is_sleek else (0.015 if style == "curly" else 0.024))
            sh_c = 0.0 if is_short_m else 0.32
            BH.set_inputs(clump, {"Existing Guide Map": False, "Guide Distance": gd_c, "Shape": sh_c})
            if style == "curly":
                curl = BH.add_asset(hair_ob, "Curl Hair Curves")
                BH.set_inputs(curl, {"Radius": 0.014, "Existing Guide Map": False, "Guide Distance": 0.018, "Random Offset": 0.35})
                roll = BH.add_asset(hair_ob, "Roll Hair Curves")
                BH.set_inputs(roll, {"Roll Radius": 0.012, "Roll Length": 0.06})
            frizz = BH.add_asset(hair_ob, "Frizz Hair Curves")
            BH.set_inputs(frizz, {"Distance": 0.0038 if style == "curly" else (0.00001 if is_short_m else (0.0002 if is_sleek else 0.0007)), "Shape": -0.35})
            BH.add_cards(hair_ob, surf_ob, width=width, segments=segs, bend=(pi / 7 if (is_short_m or not is_sleek) else pi / 18), resample=resamp, root_scale=1.0, tip_scale=(0.78 if is_bun_knot else tip_sc))

            hair_ob.update_tag()
            dg = bpy.context.evaluated_depsgraph_get()
            eo = hair_ob.evaluated_get(dg)
            gs = eo.evaluated_geometry()
            me_c = gs.mesh
            if me_c is None or len(me_c.polygons) == 0:
                return

            nv = len(me_c.vertices)
            co_c = np.empty(nv * 3, dtype=np.float32)
            me_c.vertices.foreach_get("co", co_c)
            co_c = co_c.reshape(-1, 3)
            if "UVMap" in me_c.attributes:
                uva = np.empty(len(me_c.loops) * 2, dtype=np.float32)
                me_c.attributes["UVMap"].data.foreach_get("vector", uva)
                uva = uva.reshape(-1, 2)
            else:
                uva = np.zeros((len(me_c.loops), 2), dtype=np.float32)
            v_vert = np.zeros(nv, dtype=np.float32)
            for p in me_c.polygons:
                for li in p.loop_indices:
                    v_vert[me_c.loops[li].vertex_index] = uva[li, 1]

            # Back to three.js axes and push every upper-cranium, cheek, jaw, and neck card vertex cleanly outside head/torso
            V_c = co_c[:, [0, 2, 1]] * [1.0, 1.0, -1.0]
            if not is_bun_knot:
                if is_short_m:
                    arch_v = np.sin(np.pi * np.clip(v_vert, 0.0, 1.0))[:, None]
                    lo_lim = 0.0040 + 0.0014 * arch_v
                    hi_lim = 0.0048 + 0.0022 * arch_v
                    V_c = clamp_short_m(V_c, lo_lim, hi_lim)
                    ear_floor_v = top - 0.112
                    nape_floor_v = max(neck_y + 0.068, cap_nape_y + 0.002)
                    az_v = np.arctan2(np.abs(V_c[:, 0]), V_c[:, 2] - sk_c3[2]) / np.pi
                    t_bk = np.clip((az_v - 0.56) / 0.24, 0.0, 1.0)
                    rim_floor = np.where(az_v > 0.42, ear_floor_v + (nape_floor_v - ear_floor_v) * t_bk, neck_y - 0.05)
                    drop_v = (az_v > 0.42) & (V_c[:, 1] < rim_floor)
                    if drop_v.any():
                        V_c[drop_v, 1] = rim_floor[drop_v]
                        V_c[drop_v] = clamp_skull(V_c[drop_v], 0.0036, 0.0046)
                else:
                    upper_m = V_c[:, 1] > top - 0.145
                    if upper_m.any():
                        hi_lim = 0.0072 if is_sleek else None
                        lo_lim = 0.0016 if is_sleek else 0.0040
                        V_c[upper_m] = clamp_ellip(V_c[upper_m], lo_lim, hi_lim)
                if style != "bangs_long" and not is_short_m:
                    # Center forehead/brows stay clear of eyebrows while hugging the natural front hairline (~top - 0.056)
                    hl_y = min(brow_y - 0.002, top - 0.057)
                    center_brow = (V_c[:, 2] > sk_c3[2] + 0.032) & (np.abs(V_c[:, 0]) < 0.056) & (V_c[:, 1] > eye_y - 0.01) & (V_c[:, 1] < hl_y)
                    if center_brow.any():
                        V_c[center_brow, 1] = hl_y
                cheek_top = eye_y + 0.016
                face_zone = (V_c[:, 1] <= cheek_top) & (V_c[:, 1] > neck_y - 0.02)
                if face_zone.any():
                    t_jaw = np.clip((cheek_top - V_c[face_zone, 1]) / max(0.08, cheek_top - neck_y), 0.0, 1.0)
                    jaw_rx = 0.086 - 0.020 * t_jaw
                    in_front = (V_c[face_zone, 2] > sk_c3[2] + 0.004) & (
                        (V_c[face_zone, 1] < eye_y + 0.022) | (style != "bangs_long")
                    )
                    idx_f = np.nonzero(face_zone)[0][in_front]
                    if len(idx_f):
                        rx_f = jaw_rx[in_front]
                        x_f = V_c[idx_f, 0]
                        too_close_x = np.abs(x_f) < rx_f
                        if style in ("twin_braids", "bob", "wavy_mid", "long", "layered_long", "bangs_long"):
                            V_c[idx_f[too_close_x], 0] = np.where(x_f[too_close_x] >= 0, rx_f[too_close_x], -rx_f[too_close_x])
                            deep_front = V_c[idx_f, 2] > sk_c3[2] + 0.016
                            V_c[idx_f[deep_front], 2] = sk_c3[2] + 0.016
                        else:
                            V_c[idx_f, 2] = np.minimum(V_c[idx_f, 2], sk_c3[2] + 0.014)
                if style != "twin_braids":
                    neck_zone = (V_c[:, 1] <= neck_y + 0.05) & (V_c[:, 1] > D.y["shoulder"] - 0.04)
                    if neck_zone.any():
                        idx_n = np.nonzero(neck_zone)[0]
                        dxn = V_c[idx_n, 0]
                        dzn = V_c[idx_n, 2] - D.neck_z
                        rn = np.hypot(dxn, dzn)
                        r_req = D.neck_r + 0.034
                        hit_n = (rn < r_req) & (dzn > -r_req * 0.6)
                        if hit_n.any():
                            in_idx = idx_n[hit_n]
                            ang_n = np.arctan2(dxn[hit_n], dzn[hit_n])
                            V_c[in_idx, 0] = np.where(np.abs(dxn[hit_n]) > 0.015, np.sign(dxn[hit_n]) * np.maximum(np.abs(dxn[hit_n]), r_req), r_req * np.sin(ang_n))
                            V_c[in_idx, 2] = np.minimum(V_c[in_idx, 2], D.neck_z - 0.018)
            # Curve/card shaping: for long hair, hug nape & upper shoulders cleanly without a stiff rear cape gap
            if is_long_back:
                V_bk = D.V[D.inbody & (D.arm < 0.48)]
                V_bk = V_bk[V_bk[:, 2] < D.neck_z + 0.015]
                in_back_idx = np.nonzero(V_c[:, 1] < D.y["neck"] + 0.055)[0]
                for ii in in_back_idx:
                    pk = V_c[ii]
                    nb = V_bk[(np.abs(V_bk[:, 1] - pk[1]) < 0.042) & (np.abs(V_bk[:, 0] - pk[0]) < 0.055)]
                    if len(nb):
                        z_bk = float(nb[:, 2].min())
                        z_hi = z_bk - 0.018
                        z_lo = z_bk - 0.034
                        if pk[2] > z_hi:
                            V_c[ii, 2] = z_hi
                        elif pk[2] < z_lo:
                            V_c[ii, 2] = z_lo + 0.30 * (pk[2] - z_lo)

            # Assign per-card strand atlas column and root-to-tip shading
            v_offset = len(Vs_all)
            Vs_all.extend(V_c.tolist())
            is_light_hair = float(base_c.mean()) > 0.42
            for k_v in range(nv):
                vt = float(v_vert[k_v])
                shade = (max(1.00, sh_mul) * (1.00 + 0.04 * vt)) if is_light_hair else (sh_mul * (0.90 + 0.12 * vt))
                Cs_all.append(np.clip(base_c * shade, 0.0, 1.0).tolist())

            # Assign each connected card strip a full column in hair_m with coherent per-face outward winding
            u_max = float(uva[:, 0].max()) if len(uva) else 1.0
            u_scale = (0.242 / u_max) if 0.1 < u_max < 0.6 else 0.242
            faces_per_card = segs * (resamp - 1)
            ref_c = bun_c3 if is_bun_knot else sk_c3
            for fi, p in enumerate(me_c.polygons):
                card_id = fi // max(1, faces_per_card)
                col_idx = (card_id + l_seed) % (col_rng[1] - col_rng[0]) + col_rng[0]
                u0 = col_idx * 0.25 + 0.004
                l_ids = list(p.loop_indices)
                v_ids = [int(me_c.loops[li].vertex_index) for li in l_ids]
                if len(v_ids) >= 3:
                    p_cen = V_c[v_ids].mean(axis=0)
                    fn = np.cross(V_c[v_ids[1]] - V_c[v_ids[0]], V_c[v_ids[2]] - V_c[v_ids[0]])
                    out_v = (p_cen - ref_c) if is_bun_knot else (p_cen - np.array([ref_c[0], min(float(p_cen[1]), float(ref_c[1])), ref_c[2]]))
                    if float(np.dot(fn, out_v)) < 0.0:
                        l_ids.reverse()
                        v_ids.reverse()
                f_idx = tuple(vi + v_offset for vi in v_ids)
                Fs_all.append(f_idx)
                UVs_all.append(tuple((float(u0 + uva[li, 0] * u_scale), float(uva[li, 1])) for li in l_ids))

        for li, (sp, dens, wd, sg, rs, ts, on, cr, shm) in enumerate(layer_cfgs):
            run_groom(ob_sc, sp, dens, wd, sg, rs, ts, on, cr, shm, is_bun_knot=False, l_seed=li)

        # For bun/topknot styles: add coiled multi-layer Hair Curves -> Hair Cards wrapping the knot form (no sphere!)
        if style in ("bun", "topknot"):
            knot_c3 = topknot_c3 if style == "topknot" else bun_c3
            me_bun = bpy.data.meshes.new("_BunBase")
            bm_b = __import__("bmesh").new()
            __import__("bmesh").ops.create_uvsphere(bm_b, u_segments=14, v_segments=10, radius=0.044 if style == "topknot" else 0.052)
            bm_b.to_mesh(me_bun)
            bm_b.free()
            ob_bun = bpy.data.objects.new("_BunBase", me_bun)
            ob_bun.location = (float(knot_c3[0]), float(-knot_c3[2]), float(knot_c3[1]))
            ob_bun.scale = (1.0, 1.0, 0.85) if style == "topknot" else (1.15, 0.92, 0.92)
            sc.collection.objects.link(ob_bun)
            created.append(ob_bun)
            bpy.ops.object.select_all(action="DESELECT")
            ob_bun.select_set(True)
            bpy.context.view_layer.objects.active = ob_bun
            bpy.ops.object.transform_apply(scale=True)
            uvb = me_bun.uv_layers.new(name="UVMap")
            b_co = np.empty(len(me_bun.vertices) * 3, dtype=np.float32)
            me_bun.vertices.foreach_get("co", b_co)
            b_co = b_co.reshape(-1, 3)
            uv_b = []
            for p in me_bun.polygons:
                for li in p.loop_indices:
                    vc = b_co[me_bun.loops[li].vertex_index]
                    uv_b.extend((float(0.5 + atan2(vc[0], vc[1]) / (2 * pi)), float(np.clip(0.5 + vc[2] / 0.1, 0.0, 1.0))))
            uvb.data.foreach_set("uv", np.array(uv_b, dtype=np.float32))
            run_groom(ob_bun, 0.018, 3600.0 * card_scale, 0.022, 2, 5, 0.48, 0.002, (0, 3), 0.85, is_bun_knot=True, l_seed=10)

        Vs_arr = np.array(Vs_all, dtype=float)
        Cs_arr = np.array(Cs_all, dtype=float)
        W_arr = neck_w(D, Vs_arr) if style in NECK_HAIRS else np.zeros((len(Vs_arr), HU.NB))
        if style not in NECK_HAIRS:
            W_arr[:, HU.BI["head"]] = 1.0
        return Vs_arr, Fs_all, Cs_arr, W_arr, UVs_all
    finally:
        for ob in created:
            dt_id = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            if dt_id and dt_id.users == 0:
                if isinstance(dt_id, bpy.types.Mesh):
                    bpy.data.meshes.remove(dt_id)
                elif hasattr(bpy.types, "HairCurves") and isinstance(dt_id, bpy.types.HairCurves):
                    bpy.data.hair_curves.remove(dt_id)
                elif isinstance(dt_id, bpy.types.Curve):
                    bpy.data.curves.remove(dt_id)
        if win and prev_scene:
            win.scene = prev_scene
        bpy.data.scenes.remove(sc)


def _sculpt_hair_clumps(D, style, col, female=False, under_hat=False, under_wrap=False, under_nonla=False):
    """Build compact, closed-manifold sculpted 3D hair locks/buns/braids/capes matching each style silhouette cleanly
    around the cranium (zero un-alpha-tested flat card shards, clean root-to-tip tonal depth). Returns (V, F, C, W, FU)."""
    sk_v = D.V[D.inbody & (D.headw > 0.5)]
    top = float(sk_v[:, 1].max())
    sk_up = sk_v[sk_v[:, 1] > top - 0.115]
    zf = float(sk_up[:, 2].max())
    zb = float(sk_up[:, 2].min())
    zc = 0.5 * (zf + zb)
    hc = np.array([0.0, top - 0.098, zc])
    rx = float(np.abs(sk_up[:, 0]).max()) + 0.005
    ry = float(top - hc[1]) + 0.006
    rz_f = float(zf - zc) + 0.006
    rz_b = float(zc - zb) + 0.006
    base_c = HU.hexc(col)

    def cranium_pt(phi, th, off=0.007):
        """Point on cranium envelope: phi=0 front (+Z), pi/2 left (+X), pi back (-Z); th=0 horizon, pi/2 crown."""
        ct, st = cos(th), sin(th)
        sp, cp = sin(phi), cos(phi)
        rz = rz_f if cp >= 0 else rz_b
        p = np.array([rx * sp * ct, hc[1] + ry * st, hc[2] + rz * cp * ct])
        nrm = np.array([sp * ct / max(rx, 1e-4), st / max(ry, 1e-4), cp * ct / max(rz, 1e-4)])
        nrm /= max(np.linalg.norm(nrm), 1e-9)
        return p + nrm * off, nrm

    Vs, Fs, Cs = [], [], []

    def add_piece(V_p, F_p, C_p):
        o = len(Vs)
        Vs.extend(V_p.tolist())
        Fs.extend([tuple(int(i) + o for i in f) for f in F_p])
        Cs.extend(C_p.tolist())

    def add_lock(pts, rad_xy, seg=6, shade0=0.78, shade1=1.06, ridge=0.0):
        """Closed tapered elliptical lock mesh along 3D spine pts with root-to-tip gradient and cross-fluting."""
        pts = np.asarray(pts, dtype=float)
        n = len(pts)
        V_l, F_l, C_l = [], [], []
        rings = []
        for i in range(n):
            t_v = i / max(1, n - 1)
            tg = pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]
            tg /= max(np.linalg.norm(tg), 1e-9)
            out_d = pts[i] - hc
            out_d /= max(np.linalg.norm(out_d), 1e-9)
            side_d = np.cross(out_d, tg)
            if np.linalg.norm(side_d) < 1e-6:
                side_d = np.cross(np.array([0.0, 1.0, 0.0]), tg)
            side_d /= max(np.linalg.norm(side_d), 1e-9)
            up_d = np.cross(tg, side_d)
            rw, rt = rad_xy[i]
            ring = []
            for s in range(seg):
                a = 2 * pi * s / seg
                fl = 1.0 + ridge * cos(a * 3.0)
                pt = pts[i] + side_d * (rw * cos(a) * fl) + up_d * (rt * sin(a))
                sh = (shade0 + (shade1 - shade0) * (t_v ** 0.85)) * (0.95 + 0.06 * max(0.0, sin(a)))
                ring.append(len(V_l))
                V_l.append(pt)
                C_l.append((base_c * sh).clip(0.0, 1.0))
            rings.append(ring)
        c0 = len(V_l)
        V_l.append(pts[0] - (pts[1] - pts[0]) * 0.18)
        C_l.append((base_c * shade0 * 0.85).clip(0.0, 1.0))
        c1 = len(V_l)
        V_l.append(pts[-1] + (pts[-1] - pts[-2]) * 0.22)
        C_l.append((base_c * shade1 * 0.96).clip(0.0, 1.0))
        for s in range(seg):
            s2 = (s + 1) % seg
            F_l.append((c0, rings[0][s2], rings[0][s]))
            F_l.append((c1, rings[-1][s], rings[-1][s2]))
        for i in range(n - 1):
            for s in range(seg):
                s2 = (s + 1) % seg
                F_l.append((rings[i][s], rings[i][s2], rings[i + 1][s2], rings[i + 1][s]))
        add_piece(np.array(V_l), F_l, np.array(C_l))

    hp_sc = next((p for p in reversed(D.pieces) if p.name == "hair"), None)
    V_cap = hp_sc.V if hp_sc is not None else sk_v
    N_cap = HU.vnormals(hp_sc.V, hp_sc.F) if hp_sc is not None else D.N[D.inbody & (D.headw > 0.5)]

    def add_cranium_lock(phi0, th0, phi1, th1, arch_h=0.0025, w=0.017, t_h=0.0019, k_pts=6, s0=0.92, s1=1.03):
        pts, rds = [], []
        for k in range(k_pts):
            u = k / max(1, k_pts - 1)
            ph = phi0 + (phi1 - phi0) * u
            th = th0 + (th1 - th0) * u
            p_raw, n_raw = cranium_pt(ph, th, off=0.015)
            j = int(np.argmin(((V_cap - p_raw) ** 2).sum(1)))
            n_loc = N_cap[j] if np.linalg.norm(N_cap[j]) > 1e-4 else n_raw
            off_c = (t_h + 0.0002) + arch_h * sin(pi * (0.08 + 0.84 * u))
            pts.append(V_cap[j] + n_loc * off_c)
            taper = 0.55 + 0.50 * sin(pi * (0.08 + 0.84 * u))
            rds.append((w * taper, t_h * (0.7 + 0.3 * sin(pi * u))))
        add_lock(pts, rds, seg=6, shade0=s0, shade1=s1, ridge=0.02)

    if style == "short":
        for p0, t0, p1, t1, w in (
            (-0.65, 0.92, -0.05, 0.48, 0.016), (-0.30, 1.02, 0.25, 0.50, 0.017),
            (0.05, 1.08, 0.55, 0.54, 0.016), (0.35, 0.98, 0.85, 0.45, 0.015),
            (-0.90, 0.65, -0.55, 0.24, 0.014), (0.85, 0.65, 0.55, 0.22, 0.014),
        ):
            add_cranium_lock(p0, t0, p1, t1, arch_h=0.0002, w=w, t_h=0.0003, k_pts=6, s0=0.94, s1=1.01)
        for ph in (-2.4, -1.7, 1.7, 2.4):
            add_cranium_lock(ph, 0.85, ph * 1.04, 0.15, arch_h=0.0002, w=0.017, t_h=0.0003, k_pts=5, s0=0.93, s1=0.99)
    elif style == "side_part":
        for p0, t0, p1, t1, w, ah in (
            (-0.32, 0.58, 0.35, 0.44, 0.016, 0.0002), (-0.28, 0.84, 0.55, 0.58, 0.017, 0.0003),
            (-0.25, 1.06, 0.72, 0.74, 0.017, 0.0002), (-0.22, 1.26, 0.85, 0.92, 0.016, 0.0002),
            (0.45, 0.90, 1.15, 0.36, 0.015, 0.0002), (-0.48, 0.62, -1.18, 0.30, 0.014, 0.0002),
            (-0.52, 0.92, -1.30, 0.44, 0.015, 0.0002), (-2.3, 0.88, -2.5, 0.18, 0.017, 0.0002),
            (2.3, 0.88, 2.5, 0.18, 0.017, 0.0002),
        ):
            add_cranium_lock(p0, t0, p1, t1, arch_h=ah, w=w, t_h=0.0003, k_pts=6, s0=0.94, s1=1.01)
    elif style == "undercut":
        ah_u = 0.0002 if (under_hat or under_nonla) else None
        th_u = 0.0003 if (under_hat or under_nonla) else 0.0004
        for px, p_end, w, ah in (
            (-0.34, -0.40, 0.018, 0.0003), (-0.12, -0.15, 0.020, 0.0004),
            (0.10, 0.13, 0.020, 0.0004), (0.32, 0.38, 0.018, 0.0003),
        ):
            add_cranium_lock(px, 0.42, p_end, 1.32, arch_h=(ah_u or ah), w=w, t_h=th_u, k_pts=6, s0=0.90, s1=1.01)
        for sx in (1, -1):
            add_cranium_lock(sx * 0.56, 0.52, sx * 0.72, 1.02, arch_h=0.0002, w=0.016, t_h=0.0003, k_pts=5, s0=0.92, s1=1.00)
            add_cranium_lock(sx * 0.84, 0.52, sx * 0.96, 0.22, arch_h=0.0002, w=0.015, t_h=0.0003, k_pts=5, s0=0.92, s1=1.00)
    elif style == "slick_back":
        for px in (-0.52, -0.26, 0.0, 0.26, 0.52):
            add_cranium_lock(px, 0.48, px * 1.12, 1.50, arch_h=0.0003, w=0.016, t_h=0.0004, k_pts=6, s0=0.88, s1=1.01)
        for sx in (1, -1):
            add_cranium_lock(sx * 0.85, 0.40, sx * 1.65, 0.22, arch_h=0.0002, w=0.014, t_h=0.0003, k_pts=4, s0=0.86, s1=0.98)
    elif style == "pixie":
        for p0, t0, p1, t1, w in (
            (-0.35, 0.92, 0.28, 0.50, 0.019), (0.08, 1.05, 0.72, 0.52, 0.019),
            (-0.65, 0.78, -1.10, 0.26, 0.017), (0.65, 0.78, 1.15, 0.26, 0.017),
            (-1.2, 0.65, -0.95, 0.04, 0.013), (1.2, 0.65, 0.95, 0.04, 0.013),
        ):
            add_cranium_lock(p0, t0, p1, t1, arch_h=0.007, w=w, t_h=0.0055, k_pts=5, s0=0.78, s1=1.06)
    elif style == "curly":
        rng_c = np.random.default_rng(13)
        V_sp, F_sp = sphere(1.0, 7, 5)
        V_sp = np.asarray(V_sp, dtype=float)
        for k in range(20):
            ph = -2.75 + 5.50 * (k % 10) / 9 + rng_c.uniform(-0.15, 0.15)
            th = 0.26 + 0.95 * (k // 10) * 0.68 + rng_c.uniform(-0.08, 0.14)
            if (under_hat or under_wrap) and (k // 10 > 0 or abs(ph) < 0.55):
                continue
            if under_hat or under_wrap:
                th = 0.04 + 0.10 * ((k % 10) / 9.0)
            pos, _ = cranium_pt(ph, min(1.38, th), off=(0.001 if (under_hat or under_wrap) else 0.008))
            r_c = rng_c.uniform(0.008, 0.010) if (under_hat or under_wrap) else rng_c.uniform(0.017, 0.023)
            m_c = M(*pos, rng_c.uniform(0, 3), rng_c.uniform(0, 3), 0.0, r_c, r_c * 0.76, r_c)
            Vp, Fp = xf((V_sp, F_sp), m_c)
            Vp = np.asarray(Vp, dtype=float)
            if under_hat:
                # Keep curls tucked cleanly inside hat crown/band envelope above brim level
                hi = Vp[:, 1] > top - 0.088
                if hi.any():
                    dx_c, dz_c = Vp[hi, 0], Vp[hi, 2] - zc
                    re = np.sqrt((dx_c / 0.079) ** 2 + (dz_c / 0.097) ** 2)
                    over = re > 0.92
                    if over.any():
                        sc_r = 0.92 / re[over]
                        sub = Vp[hi]
                        sub[over, 0] = dx_c[over] * sc_r
                        sub[over, 2] = zc + dz_c[over] * sc_r
                        Vp[hi] = sub
            sh = 0.74 + 0.28 * ((Vp[:, 1] - (top - 0.10)) / 0.12).clip(0.0, 1.0)
            add_piece(Vp, Fp, (base_c[None, :] * sh[:, None]).clip(0.0, 1.0))
    elif style in ("bun", "topknot", "ponytail", "twin_braids"):
        knot_c3 = np.array([0.0, top + 0.012, zc - 0.010]) if style == "topknot" else np.array([0.0, top - (0.094 if (under_hat or under_wrap) else 0.088), zb - (0.016 if under_hat else (0.020 if under_wrap else 0.024))])
        if not (under_hat or under_wrap):
            for px in (-1.25, -0.75, -0.25, 0.25, 0.75, 1.25):
                if style == "topknot":
                    add_cranium_lock(px, 0.34, px * 0.40, 1.35, arch_h=0.0022, w=0.017, t_h=0.0020, k_pts=7, s0=0.82, s1=1.0)
                else:
                    phi_end = (pi - abs(px) * 0.08) * (1 if px >= 0 else -1)
                    add_cranium_lock(px, 0.48, phi_end, 0.14, arch_h=0.0022, w=0.017, t_h=0.0020, k_pts=7, s0=0.82, s1=1.0)
        if style in ("bun", "topknot"):
            r_coil = 0.032 if (under_hat or under_wrap) else (0.035 if style == "topknot" else 0.043)
            coil_pts, coil_rds = [], []
            n_co = 18
            for k in range(n_co):
                a = 2 * pi * k / (n_co - 1) * 1.35
                wob = 0.004 * sin(a * 3.0)
                if style == "topknot":
                    pt = knot_c3 + np.array([r_coil * 0.72 * cos(a), 0.010 * sin(a * 0.7) + wob, r_coil * 0.72 * sin(a)])
                else:
                    pt = knot_c3 + np.array([r_coil * 0.80 * cos(a), r_coil * 0.65 * sin(a) + wob, -0.008 + 0.005 * cos(a * 2)])
                coil_pts.append(pt)
                coil_rds.append((0.014 if (under_hat or under_wrap) else 0.017, 0.012 if (under_hat or under_wrap) else 0.015))
            add_lock(coil_pts, coil_rds, seg=7, shade0=0.80, shade1=1.04, ridge=0.14)
            Vc, Fc = P(sphere(0.030 if (under_hat or under_wrap) else (0.036 if style == "topknot" else 0.043), 10, 8), M(*knot_c3, 0, 0, 0, 1.10, 0.90, 0.86))
            Vc = np.array(Vc)
            sh_c = 0.76 + 0.24 * ((Vc[:, 1] - knot_c3[1] + 0.04) / 0.08).clip(0.0, 1.0)
            add_piece(Vc, Fc, (base_c[None, :] * sh_c[:, None]).clip(0.0, 1.0))
        elif style == "ponytail":
            Vt, Ft = P(cyl(0.022, 0.022, 0.012, 10), M(*(knot_c3 + [0.0, 0.0, -0.002]), pi / 2 - 0.35, 0, 0))
            Vt = np.array(Vt)
            add_piece(Vt, Ft, np.tile(HU.hexc("#242024"), (len(Vt), 1)))
            for ox, drop_l, w0 in ((0.0, 0.21, 0.022), (-0.012, 0.19, 0.014), (0.012, 0.19, 0.014)):
                pts_t, rds_t = [], []
                for k in range(7):
                    u = k / 6
                    y_k = knot_c3[1] - drop_l * (u ** 1.15)
                    z_k = knot_c3[2] - 0.012 - 0.048 * sin(min(1.0, u * 1.4) * pi * 0.55) + 0.012 * u * u
                    pts_t.append([ox * (0.4 + 0.8 * u), y_k, z_k])
                    sw = sin(pi * (0.14 + 0.82 * u))
                    rds_t.append((w0 * (0.55 + 0.75 * sw), 0.013 * (0.5 + 0.7 * sw)))
                add_lock(pts_t, rds_t, seg=6, shade0=0.76, shade1=1.04, ridge=0.12)
        else:
            for sx in (1, -1):
                pts_b, rds_b = [], []
                for k in range(11):
                    u = k / 10
                    ph = sx * (1.75 - 0.55 * min(1.0, u * 1.8))
                    if u < 0.25:
                        p0, _ = cranium_pt(ph, 0.38 - u * 1.5, off=0.008)
                        pts_b.append(p0)
                    else:
                        v = (u - 0.25) / 0.75
                        y_k = (top - 0.145) - v * 0.24
                        x_k = sx * (0.088 + 0.008 * sin(v * pi) + 0.0045 * sin(v * 20.0))
                        z_k = zc - 0.028 + v * 0.068 + 0.004 * cos(v * 20.0)
                        pts_b.append([x_k, y_k, z_k])
                    plait = 0.015 * (0.85 + 0.25 * sin(u * 28.0)) * (1.0 - 0.45 * u * u)
                    rds_b.append((max(0.006, plait), max(0.005, plait * 0.85)))
                add_lock(pts_b, rds_b, seg=6, shade0=0.78, shade1=1.04, ridge=0.16)
                tb = pts_b[-2]
                Vb, Fb = P(cyl(0.011, 0.011, 0.009, 8), M(*tb, 0.2, 0, 0))
                Vb = np.array(Vb)
                add_piece(Vb, Fb, np.tile(HU.hexc("#b82834"), (len(Vb), 1)))
    else:  # long, layered_long, bangs_long, wavy_mid, bob
        len_map = {"bob": 0.20, "wavy_mid": 0.28, "long": 0.34, "layered_long": 0.35, "bangs_long": 0.34}
        drop = len_map.get(style, 0.32)
        rows = 7 if style == "bob" else (12 if under_wrap else 10)
        cols = 15
        sh_y = D.y["shoulder"]
        # Collect back torso/shirt vertices so hair cape strictly clears upper spine & shoulder blades
        back_ref = [D.V[D.inbody & (D.arm < 0.45)]]
        for pc in D.pieces:
            if pc.name in ("top", "collar", "vest", "poncho", "tunic"):
                pm = (D.arm[pc.src] < 0.45) if pc.src is not None else np.ones(len(pc.V), bool)
                back_ref.append(pc.V[pm])
        V_bk = np.vstack(back_ref)
        V_bk = V_bk[V_bk[:, 2] < zc + 0.01]
        if under_wrap:
            # Measure actual headscarf rear nape cuff so Chăm hair emerges cleanly from inside/under the cuff
            hw_p = next((pw for pw in D.pieces if pw.name == "headwrap"), None)
            hb_p = next((pw for pw in D.pieces if pw.name == "headwrap_band"), None)
            cuff_y = top - 0.162
            hw_rear = np.zeros((0, 3))
            if hw_p is not None:
                hw_rear = hw_p.V[hw_p.V[:, 2] < zc - 0.005]
                cuff_pts = hw_p.V[(hw_p.V[:, 2] < zc - 0.012) & (np.abs(hw_p.V[:, 0]) < 0.055)]
                if len(cuff_pts):
                    cuff_y = float(cuff_pts[:, 1].min())
            if hb_p is not None:
                cuff_b = hb_p.V[(hb_p.V[:, 2] < zc - 0.005) & (np.abs(hb_p.V[:, 0]) < 0.055)]
                if len(cuff_b):
                    cuff_y = min(cuff_y, float(cuff_b[:, 1].min()))
            y_start = cuff_y + 0.020
            y_end = max(y_start - drop * 0.78, D.y["waist"] + 0.06)
            grid_p = np.zeros((rows, cols, 3), dtype=float)
            for r_i in range(rows):
                u = r_i / (rows - 1)
                y_k = y_start + (y_end - y_start) * u
                w_em = 1.0 - np.clip((y_k - (cuff_y - 0.022)) / 0.042, 0.0, 1.0)
                span_u = 0.56 + 0.30 * (w_em ** 0.85)
                for c_i in range(cols):
                    s_c = -1.0 + 2.0 * c_i / (cols - 1)
                    ang_b = s_c * span_u
                    rad_x = (rx * 0.88 + 0.010 * sin(u * pi * 0.90)) * (0.88 + 0.12 * w_em) + (0.008 * max(0.0, 1.0 - abs(s_c)) if y_k < sh_y + 0.06 else 0.0)
                    x_k = sin(ang_b) * rad_x
                    z_nape = zc - cos(ang_b) * (rz_b * 0.90)
                    near_bk = V_bk[(np.abs(V_bk[:, 1] - y_k) < 0.018) & (np.abs(V_bk[:, 0] - x_k) < 0.044)]
                    if len(near_bk):
                        z_body = float(near_bk[:, 2].min()) - 0.006
                        w_hug = min(1.0, max(0.0, (y_start - y_k) / 0.11))
                        z_k = (1.0 - w_hug) * z_nape + w_hug * z_body
                        z_k = min(z_k, float(near_bk[:, 2].min()) - 0.006)
                    else:
                        z_k = z_nape
                    # Inside headscarf above the cuff, keep strictly forward of rear headwrap surface
                    if len(hw_rear) and y_k > cuff_y + 0.002:
                        near_hw = hw_rear[(np.abs(hw_rear[:, 1] - y_k) < 0.020) & (np.abs(hw_rear[:, 0] - x_k) < 0.026)]
                        if len(near_hw):
                            z_k = max(z_k, float(near_hw[:, 2].max()) + 0.004)
                    grid_p[r_i, c_i] = [x_k, y_k, z_k]
            # Smooth vertical nape-to-back spine so emergence below the white cuff has zero abrupt step
            for _ in range(4):
                for r_i in range(1, rows - 1):
                    grid_p[r_i, :, 2] = 0.25 * grid_p[r_i - 1, :, 2] + 0.50 * grid_p[r_i, :, 2] + 0.25 * grid_p[r_i + 1, :, 2]
                for r_i in range(rows):
                    for c_i in range(cols):
                        x_k, y_k, z_k = grid_p[r_i, c_i]
                        near_bk = V_bk[(np.abs(V_bk[:, 1] - y_k) < 0.018) & (np.abs(V_bk[:, 0] - x_k) < 0.040)]
                        if len(near_bk):
                            grid_p[r_i, c_i, 2] = min(z_k, float(near_bk[:, 2].min()) - 0.005)
                        if len(hw_rear) and y_k > cuff_y + 0.002:
                            near_hw = hw_rear[(np.abs(hw_rear[:, 1] - y_k) < 0.020) & (np.abs(hw_rear[:, 0] - x_k) < 0.024)]
                            if len(near_hw):
                                grid_p[r_i, c_i, 2] = max(grid_p[r_i, c_i, 2], float(near_hw[:, 2].max()) + 0.003)
            cape_V = grid_p.reshape(-1, 3)
            cape_F = [(r * cols + c, (r + 1) * cols + c, (r + 1) * cols + c + 1, r * cols + c + 1)
                      for r in range(rows - 1) for c in range(cols - 1)]
            cape_V2, cape_F2 = two_sided(cape_V, cape_F, back=0.0024)
            ys_v = cape_V2[:, 1]
            u_vert = np.clip((cuff_y + 0.01 - ys_v) / max(drop * 0.72, 0.1), 0.0, 1.0)
            cuff_sh = 0.72 + 0.28 * np.clip((cuff_y + 0.005 - ys_v) / 0.055, 0.0, 1.0)
            flute = 0.90 + 0.12 * np.sin(np.arctan2(cape_V2[:, 0], cape_V2[:, 2] - zc) * 18.0)
            cape_C = base_c[None, :] * ((0.84 + 0.18 * u_vert) * cuff_sh * flute)[:, None]
            add_piece(cape_V2, cape_F2, cape_C.clip(0.0, 1.0))
            # Softly layered tapered locks emerging naturally from beneath the white nape cuff
            for li, (s_l, drop_l, w_l) in enumerate((
                (-0.42, 0.19, 0.012), (-0.21, 0.23, 0.014), (0.0, 0.25, 0.015),
                (0.21, 0.23, 0.014), (0.42, 0.19, 0.012),
            )):
                col_idx = int(round((s_l + 1.0) * 0.5 * (cols - 1)))
                spine_pts, spine_rds = [], []
                n_lp = 7
                for kp in range(n_lp):
                    u_lp = kp / (n_lp - 1)
                    y_lp = (cuff_y + 0.004) - u_lp * drop_l
                    t_r = np.clip((y_start - y_lp) / max(y_start - y_end, 0.05), 0.0, 1.0) * (rows - 1)
                    r0 = min(rows - 2, int(t_r))
                    fr = t_r - r0
                    p_ref = (1.0 - fr) * grid_p[r0, col_idx] + fr * grid_p[r0 + 1, col_idx]
                    x_lp = p_ref[0] + 0.003 * sin(u_lp * pi * 1.6 + li * 0.9)
                    z_off = -0.0022 if u_lp < 0.25 else (-0.0028 * sin(min(1.0, (u_lp - 0.15) / 0.85) * pi * 0.85))
                    spine_pts.append([x_lp, y_lp, p_ref[2] + z_off])
                    taper_l = 0.65 + 0.45 * sin(pi * (0.12 + 0.80 * u_lp))
                    spine_rds.append((w_l * 1.08 * taper_l, 0.0036 * (0.62 + 0.38 * sin(pi * u_lp))))
                add_lock(spine_pts, spine_rds, seg=5, shade0=0.72, shade1=1.03, ridge=0.05)
        else:
            cape_V = []
            span_rad = 0.92 if style != "bob" else 1.00
            cape_top = top - (0.094 if under_hat else 0.075)
            cape_off = 0.005 if under_hat else 0.008
            for r_i in range(rows):
                u = r_i / (rows - 1)
                th_r = (0.22 if under_hat else 0.38) * (1.0 - u)
                for c_i in range(cols):
                    s_c = -1.0 + 2.0 * c_i / (cols - 1)
                    phi = s_c * span_rad + pi
                    if u < 0.26:
                        p_k, _ = cranium_pt(phi, th_r, off=cape_off)
                        y_k = cape_top - u * drop * 0.50
                        p_k[1] = min(p_k[1], y_k)
                    else:
                        v = (u - 0.26) / 0.74
                        y_k = (cape_top - 0.26 * drop * 0.50) - v * (drop * 0.86)
                        wave_x = (0.006 * sin(v * 9.5 + s_c * 2.5) if style == "wavy_mid" else 0.0)
                        taper_in = (-0.016 * (v ** 2) if style == "bob" else 0.012 * sin(v * pi * 0.85))
                        ang_b = s_c * (span_rad - 0.06 * v)
                        rad_x = rx + cape_off + taper_in + wave_x + (0.009 * max(0.0, 1.0 - abs(s_c)) if y_k < sh_y + 0.06 else 0.0)
                        rad_z = rz_b + cape_off
                        x_k = -sin(ang_b) * rad_x
                        z_skull = zc - cos(ang_b) * rad_z
                        near_bk = V_bk[(np.abs(V_bk[:, 1] - y_k) < 0.030) & (np.abs(V_bk[:, 0] - x_k) < 0.042)]
                        if len(near_bk):
                            z_body = float(near_bk[:, 2].min()) - 0.012
                            w_hug = 0.0 if style == "bob" else min(1.0, v / 0.34)
                            z_k = (1.0 - w_hug) * z_skull + w_hug * z_body
                            z_k = min(z_k, float(near_bk[:, 2].min()) - 0.011)
                        else:
                            z_k = z_skull
                        p_k = np.array([x_k, y_k, z_k])
                    cape_V.append(p_k)
            cape_V = np.array(cape_V, dtype=float)
            cape_F = [(r * cols + c, (r + 1) * cols + c, (r + 1) * cols + c + 1, r * cols + c + 1)
                      for r in range(rows - 1) for c in range(cols - 1)]
            cape_V2, cape_F2 = two_sided(cape_V, cape_F, back=0.005)
            ys_v = cape_V2[:, 1]
            u_vert = np.clip((top - 0.06 - ys_v) / max(drop, 0.1), 0.0, 1.0)
            flute = 0.90 + 0.12 * np.sin(np.arctan2(cape_V2[:, 0], cape_V2[:, 2] - zc) * 18.0)
            cape_C = base_c[None, :] * ((0.80 + 0.24 * u_vert) * flute)[:, None]
            add_piece(cape_V2, cape_F2, cape_C.clip(0.0, 1.0))

        # Sleek temple sweeps hugging behind cheekbones/ears seamlessly into back cape (never poking forward across collarbone)
        if not (under_hat or under_wrap):
            for sx in (1, -1):
                add_cranium_lock(sx * 0.18, 0.88, sx * 1.48, 0.10, arch_h=0.0045, w=0.014, t_h=0.0038, k_pts=7, s0=0.86, s1=1.06)
                add_cranium_lock(sx * 0.35, 0.62, sx * 1.62, -0.02, arch_h=0.004, w=0.012, t_h=0.0035, k_pts=7, s0=0.86, s1=1.04)
        if style == "bangs_long" and not (under_hat or under_wrap):
            for px in (-0.42, -0.21, 0.0, 0.21, 0.42):
                add_cranium_lock(px * 0.5, 0.85, px, 0.26, arch_h=0.005, w=0.016, t_h=0.0038, k_pts=6, s0=0.86, s1=1.05)

    if not Vs:
        return np.zeros((0, 3), dtype=float), [], np.zeros((0, 3), dtype=float), np.zeros((0, HU.NB)), []
    Vs_arr = np.array(Vs, dtype=float)
    Cs_arr = np.array(Cs, dtype=float)
    W_arr = neck_w(D, Vs_arr) if style in NECK_HAIRS else np.zeros((len(Vs_arr), HU.NB))
    if style not in NECK_HAIRS:
        W_arr[:, HU.BI["head"]] = 1.0
    FU_arr = [tuple((float(np.clip(0.125 + 0.08 * Vs_arr[i][0] / sqrt(Vs_arr[i][0] ** 2 + (Vs_arr[i][2] - zc) ** 2 + 0.045 ** 2), 0.03, 0.22)),
                     float(np.clip(0.08 + (top - Vs_arr[i][1]) / 0.40 * 0.38, 0.08, 0.46))) for i in f) for f in Fs]
    return Vs_arr, Fs, Cs_arr, W_arr, FU_arr


def hair(D, style, col=HAIR, cover=False, long_to=None, female=False, under_hat=False, under_nonla=False):
    """One hair style on the body of D (pieces named hair*): fitted thin scalp under-cap + sculpted manifold hair volumes
    (zero un-alpha-tested flat card polygons; alpha-tested Hair Cards remain in cards_* for 'real' tier)."""
    under_wrap = any(p.name == "headwrap" for p in D.pieces)
    if style == "shaved":
        mask, top, zf, zb = D.scalp(front=-0.003, nape=-0.004, sides=0.004)
        ids, F_sh = HU._sub(mask, D.B.body_faces)
        ring = HU.border_rings(len(ids), F_sh, 6)
        zc = 0.5 * (zf + zb)
        P_base = D.V[ids]
        N_base = D.N[ids]
        is_front_ring0 = (ring == 0) & (P_base[:, 2] > zc)
        off_s = np.where(is_front_ring0, -0.0006, np.where(ring == 0, 0.0002, np.where(ring == 1, 0.0009, 0.0010)))
        P_sh = P_base + N_base * off_s[:, None]
        # Round forehead-to-temple hairline transition smoothly (avoid angular brow/temple corners)
        ax = np.abs(P_base[:, 0])
        u_x = np.clip(ax / 0.070, 0.0, 1.0)
        temple_soft = 0.0055 * np.exp(-((ax - 0.044) / 0.017) ** 2)
        y_hl = (top - 0.054) - 0.036 * (u_x ** 2.0) + temple_soft
        t_front = np.clip((P_base[:, 1] - y_hl) / 0.024, 0.0, 1.0)
        t_ring = np.clip((ring - 1.0) / 4.2, 0.0, 1.0)
        t_fade = np.where(P_base[:, 2] > zc - 0.005, np.minimum(t_ring, t_front), t_ring)
        s_fade = t_fade * t_fade * (3.0 - 2.0 * t_fade)
        skin_col = D.skin_colors(ids, brows=0.0)
        stubble_mul = np.array([0.85, 0.84, 0.84])[None, :]
        C_sh = skin_col * ((1.0 - s_fade)[:, None] + stubble_mul * s_fade[:, None])
        # Sample clean pore-textured crown skin region of skin_m (avoids B.brow dark band on forehead UV)
        u_sh = np.clip(0.705 - 0.025 * (P_base[:, 2] - zc) / 0.10, 0.675, 0.735)
        v_sh = np.clip(0.490 + 0.025 * P_base[:, 0] / 0.09, 0.460, 0.520)
        FU_sh = [tuple((float(u_sh[i]), float(v_sh[i])) for i in f) for f in F_sh]
        fab_sh = np.full(len(ids), 4 if getattr(D, "aged", False) else 0)
        if cover:
            D.pieces.append(HU.Piece("hair", P_sh, F_sh, C_sh, np.full(len(ids), 3), D.B.W18[ids],
                                     ratio=0.75, mat=1, FU=FU_sh, src=ids,
                                     keep=np.where(ring <= 2, 0.0, 1.0), fabv=fab_sh))
            D.covered |= HU.erode(mask, D.B.nbr, 4)
        else:
            # Swappable hair_shaved_* receives no painted(..., skin) call in setHair(), so bake realistic default skin
            base_sk = HU.hexc(SKINS[0] if female else SKINS[1])
            D.pieces.append(HU.Piece("hair", P_sh, F_sh, (C_sh * base_sk[None, :]).clip(0.0, 1.0),
                                     np.zeros(len(ids), dtype=int), D.B.W18[ids],
                                     ratio=0.75, mat=1, FU=FU_sh, src=ids,
                                     keep=np.where(ring <= 2, 0.0, 1.0), fabv=fab_sh))
        return
    is_long_back = style in ("long", "layered_long", "bangs_long", "wavy_mid", "bob")
    is_short_m = style in ("short", "side_part", "slick_back", "undercut")
    front = (0.0038 if is_short_m else (0.0020 if style not in ("bun", "topknot", "slick_back") else 0.0040)) + (0.0025 if female else 0.0)
    sides_h = 0.16 if under_wrap else 0.012
    front_h = 0.018 if under_wrap else front
    nape_h = 0.03 if under_wrap else (-0.016 if (female and under_hat) else (0.004 if under_hat else (-0.05 if female or is_long_back else 0.0)))
    mask, top, zf, zb = D.scalp(front=front_h, nape=nape_h, sides=sides_h, notch_ear=not under_wrap)
    cap_off = 0.0032 if under_wrap else (0.0022 if is_short_m else (0.0024 if under_hat else 0.0032))
    D.shell("hair", mask, col, cap_off, cover=cover, ratio=0.72)
    hp = D.pieces[-1]
    zc = 0.5 * (zf + zb)
    if not under_wrap and len(hp.V) and len(hp.F):
        # Feather hairline borders flush/inset into scalp skin so no dark rubber swim-cap edge shows
        ring_h = HU.border_rings(len(hp.V), hp.F, 2)
        Nh_cap = HU.vnormals(hp.V, hp.F)
        in_pull = np.where(ring_h == 0, -(cap_off + 0.0002), np.where(ring_h == 1, -0.45 * cap_off, 0.0))
        hp.V = hp.V + Nh_cap * in_pull[:, None]
    up_k = np.clip((hp.V[:, 1] - (top - 0.11)) / 0.11, 0.0, 1.0)
    az_h = np.arctan2(hp.V[:, 0], hp.V[:, 2] - zc)
    strand_k = 0.94 + 0.05 * np.sin(az_h * 68.0) + 0.03 * np.sin(az_h * 127.0 + hp.V[:, 1] * 38.0)
    is_light = float(HU.hexc(col).mean()) > 0.42
    if style == "undercut":
        hp.C = (hp.C * (0.82 + 0.10 * up_k)[:, None] * strand_k[:, None] + (1.0 - up_k)[:, None] * 0.04).clip(0.0, 1.0)
    elif is_light:
        up_s = (0.95 + 0.06 * up_k) * strand_k
        hp.C = (hp.C * up_s[:, None]).clip(0.0, 1.0)
    else:
        up_s = (0.84 + 0.13 * up_k) * strand_k
        hp.C = (hp.C * up_s[:, None]).clip(0.0, 1.0)
    # Trim/tuck front & temple hair cap inside headwrap rim (no dark cheek triangles peeking below headscarf)
    if under_wrap:
        hw_main = next((pw for pw in D.pieces if pw.name == "headwrap"), None)
        if hw_main is not None:
            hw_ring = HU.border_rings(len(hw_main.V), hw_main.F, 1)
            hw_edge = hw_main.V[(hw_ring == 0) & (hw_main.V[:, 2] > zc - 0.015)]
            if len(hw_edge) >= 4:
                Nh_trim = HU.vnormals(hp.V, hp.F)
                for vi in range(len(hp.V)):
                    if hp.V[vi, 2] > zc - 0.012:
                        near_x = (np.abs(hw_edge[:, 0] - hp.V[vi, 0]) < 0.014) & (hw_edge[:, 2] >= hp.V[vi, 2] - 0.015)
                        if near_x.any():
                            rim_y = float(hw_edge[near_x, 1].max()) + 0.008
                            if hp.V[vi, 1] < rim_y:
                                hp.V[vi, 1] = rim_y
                                hp.V[vi] -= Nh_trim[vi] * 0.005
    # Keep headwrap strictly outside adjacent hair scalp cap (never teleport distant border/temple edges)
    if under_wrap:
        Nh = HU.vnormals(hp.V, hp.F)
        for pw in D.pieces:
            if pw.name in ("headwrap", "headwrap_band"):
                for vi in range(len(pw.V)):
                    d2 = ((hp.V - pw.V[vi]) ** 2).sum(1)
                    j = int(np.argmin(d2))
                    if d2[j] > 0.016 ** 2:
                        continue
                    dist = float(((pw.V[vi] - hp.V[j]) * Nh[j]).sum())
                    req = 0.0055 if pw.name == "headwrap" else 0.0065
                    if dist < req:
                        pw.V[vi] += Nh[j] * min(0.010, req - dist)
    skip_clumps = (under_wrap and style in ("short", "side_part", "slick_back", "undercut")) or (under_hat and style in ("short", "side_part", "slick_back", "undercut"))
    if not skip_clumps:
        Vs, Fs, Cs, Wt, UVs = _sculpt_hair_clumps(D, style, col, female=female, under_hat=under_hat, under_wrap=under_wrap, under_nonla=under_nonla)
        if len(Vs):
            D.add_mesh(f"hair_{style}", Vs, Fs, col, Wt, colors=Cs, ratio=(0.55 if is_short_m else 0.30), mat=3, FU=UVs, custom_uv=True)


CARD_LEN = {
    "short": 0.055, "long": 0.16, "bun": 0.06, "curly": 0.045,
    "bob": 0.10, "ponytail": 0.14, "twin_braids": 0.15, "topknot": 0.06,
    "undercut": 0.045, "side_part": 0.065, "layered_long": 0.17, "pixie": 0.045,
    "slick_back": 0.055, "bangs_long": 0.16, "wavy_mid": 0.13,
}


def hair_cards(bid, style, col, n=120, seed=5):
    """Multi-layered Hair Curves -> Hair Cards for a body and style (near figures, "real" tier):
    UV-mapped cleanly along strand flow into hair_m with alpha coverage. Returns a mesh dict or None (shaved)."""
    if style not in CARD_LEN:
        return None
    V, _ = body(bid)
    D = HU.Dresser(V)
    female = BODIES[bid]["gender"] < 0.5
    scale = 1.2 if BODIES[bid]["age"] >= 0.6 else 1.0
    Vs, Fs, Cs, Wt, UVs = _eval_hair_cards(D, style, col, female=female, seed=seed, layers=2, card_scale=scale)
    pc = HU.Piece("cards", Vs, Fs, Cs, np.zeros(len(Vs)), Wt, ratio=1.0, mat=3, FU=UVs)
    m_out = HU.merge([HU.decimate(pc, 1.0)])
    if style in ("short", "side_part", "slick_back", "undercut") and len(m_out["V"]):
        sk_v = D.V[D.B.body][D.B.W18[D.B.body, HU.BI["head"]] > 0.5]
        sk_top = float(sk_v[:, 1].max())
        sk_up = sk_v[sk_v[:, 1] > sk_top - 0.135]
        sk_c = np.array([0.0, sk_top - 0.105, float(0.5 * (sk_up[:, 2].min() + sk_up[:, 2].max()))])
        rad_n = m_out["V"] - sk_c
        rad_n /= np.maximum(np.linalg.norm(rad_n, axis=1, keepdims=True), 1e-6)
        n_blend = 0.96 * rad_n + 0.04 * m_out["N"]
        m_out["N"] = n_blend / np.maximum(np.linalg.norm(n_blend, axis=1, keepdims=True), 1e-6)
    return m_out


# --- outfits (each a function of a Dresser; paint A / B as noted) -----------------------------------------------------
def shoes(D, col=DARK):
    GM.footwear(D, "dress", col)


def sandals(D, col="#3b2f28", style="thong"):
    """Contoured anatomical Vietnamese sandal/flip-flop/quai-hậu soles, footbed & straps (strictly flush at y=0.0)."""
    B = D.B
    sh = 0.0078 if style == "quai_hau" else 0.0068
    y_floor = sh + 0.0018
    y_band = sh + 0.018
    for s in ("L", "R"):
        fb = B.body[B.W18[B.body, HU.BI[f"foot_{s}"]] > 0.5]
        # Lift plantar foot sole surface cleanly onto footbed top so bare skin never pokes through sandal bottom
        y_f = D.V[fb, 1]
        low_f = y_f < y_band
        if low_f.any():
            t_f = np.clip(y_f[low_f] / y_band, 0.0, 1.0)
            D.V[fb[low_f], 1] = y_floor + (y_band - y_floor) * (t_f ** 1.15)
        fp = D.V[fb]
        x0, x1 = float(fp[:, 0].min()) - 0.003, float(fp[:, 0].max()) + 0.003
        z0, z1 = float(fp[:, 2].min()), float(fp[:, 2].max())
        cx, fw, fd = 0.5 * (x0 + x1), max(0.072, (x1 - x0) * 1.02), max(0.20, (z1 - z0) + 0.012)
        z_lo, z_hi = z0 - 0.006, z1 + 0.006
        low_s = fp[fp[:, 1] < y_band + 0.012]
        if len(low_s) < 6:
            low_s = fp
        us_s = np.array([0.0, 0.22, 0.44, 0.68, 0.88, 1.0])
        zs_s = z_lo + us_s * (z_hi - z_lo)
        xl_s, xr_s = [], []
        for k_s, zv in enumerate(zs_s):
            sl = low_s[np.abs(low_s[:, 2] - zv) < 0.18 * (z1 - z0)]
            if len(sl) and k_s not in (0, 5):
                xl_s.append(min(cx - 0.34 * fw, float(sl[:, 0].min()) - 0.0035))
                xr_s.append(max(cx + 0.34 * fw, float(sl[:, 0].max()) + 0.0035))
            elif k_s == 0:
                xl_s.append(cx - 0.37 * fw)
                xr_s.append(cx + 0.37 * fw)
            else:
                xl_s.append(cx - 0.30 * fw)
                xr_s.append(cx + 0.30 * fw)
        n_p = len(zs_s)
        ring_xz = [(xl_s[k], zs_s[k]) for k in range(n_p)] + [(xr_s[k], zs_s[k]) for k in range(n_p - 1, -1, -1)]
        m_r = len(ring_xz)
        z_mid = 0.5 * (z_lo + z_hi)
        welt_xz = [(cx + (px - cx) * 1.035, z_mid + (pz - z_mid) * 1.012) for px, pz in ring_xz]
        V_so = [(px, 0.0, pz) for px, pz in ring_xz] + [(px, sh * 0.58, pz) for px, pz in welt_xz] + [(px, sh, pz) for px, pz in ring_xz]
        F_so = []
        for k in range(m_r):
            k2 = (k + 1) % m_r
            F_so.append((k, k2, k2 + m_r, k + m_r))
            F_so.append((k + m_r, k2 + m_r, k2 + 2 * m_r, k + 2 * m_r))
        for k in range(n_p - 1):
            r0, r1, l0, l1 = k, k + 1, m_r - 1 - k, m_r - 2 - k
            F_so.append((r0, l0, l1, r1))
            F_so.append((r0 + 2 * m_r, r1 + 2 * m_r, l1 + 2 * m_r, l0 + 2 * m_r))
        F_so.append((0, 1, m_r - 2, m_r - 1))
        F_so.append((n_p - 1 + 2 * m_r, n_p + 2 * m_r, n_p + 1 + 2 * m_r, n_p - 2 + 2 * m_r))
        D.add_mesh("sandals", np.asarray(V_so, dtype=float), F_so, col, f"foot_{s}", fab="leather", ratio=1.0)
        # Contoured footbed insole pad
        in_xz = [(0.14 * cx + 0.86 * xl_s[k], zs_s[k]) for k in range(n_p)] + [(0.14 * cx + 0.86 * xr_s[k], zs_s[k]) for k in range(n_p - 1, -1, -1)]
        V_in = [(px, sh - 0.0005, pz) for px, pz in in_xz] + [(px, sh + 0.0014, pz) for px, pz in in_xz]
        F_in = []
        for k in range(m_r):
            k2 = (k + 1) % m_r
            F_in.append((k, k2, k2 + m_r, k + m_r))
        for k in range(n_p - 1):
            r0, r1, l0, l1 = k, k + 1, m_r - 1 - k, m_r - 2 - k
            F_in.append((r0, l0, l1, r1))
            F_in.append((r0 + m_r, r1 + m_r, l1 + m_r, l0 + m_r))
        F_in.append((0, 1, m_r - 2, m_r - 1))
        F_in.append((n_p - 1, n_p, n_p + 1, n_p - 2))
        insole_col = "#c2a278" if col in ("#d9c7a8", "#c9b292") else "#54453a"
        D.add_mesh("shoe_trim", np.asarray(V_in, dtype=float), F_in, insole_col, f"foot_{s}", fab="leather", mat=0, ratio=1.0)
        zm = z0 + 0.58 * (z1 - z0)
        inst = fp[np.abs(fp[:, 2] - zm) < 0.025]
        y_top = float(inst[:, 1].max()) + 0.004 if len(inst) else 0.038
        sx_sign = 1.0 if s == "L" else -1.0
        if style == "thong":
            # Classic contoured Y/V-shaped thong sandal straps + toe-post collar
            toe_x = cx - sx_sign * 0.012
            toe_z = z0 + 0.80 * fd
            toe_i = fp[np.abs(fp[:, 2] - toe_z) < 0.024]
            y_toe = float(toe_i[:, 1].max()) + 0.003 if len(toe_i) else 0.024
            V_tp, F_tp = P(cyl(0.0036, 0.0042, max(0.012, y_toe - sh), 6), M(toe_x, 0.5 * (sh + y_toe), toe_z))
            D.add_mesh("strap", V_tp, F_tp, col, f"foot_{s}", fab="leather", ratio=1.0)
            V_tc, F_tc = P(cyl(0.0060, 0.0052, 0.0045, 6), M(toe_x, y_toe + 0.0022, toe_z))
            D.add_mesh("shoe_trim", V_tc, F_tc, insole_col, f"foot_{s}", fab="leather", ratio=1.0)
            for ex in (x0 + 0.005, x1 - 0.005):
                yb_pts = [
                    (ex, sh + 0.0018, z0 + 0.45 * fd),
                    (0.70 * ex + 0.30 * toe_x, 0.42 * sh + 0.58 * (y_top + 0.002), z0 + 0.54 * fd),
                    (0.32 * ex + 0.68 * toe_x, 0.30 * y_top + 0.70 * y_toe + 0.004, z0 + 0.68 * fd),
                    (toe_x, y_toe + 0.0028, toe_z),
                ]
                Vy, Fy = P(sweep(yb_pts, 0.0046, 5), M())
                D.add_mesh("strap", Vy, Fy, col, f"foot_{s}", fab="leather", ratio=1.0)
        else:
            # Dual forefoot & instep straps + contoured ankle heel strap + beveled buckle & keeper (quai_hau)
            for zf_r, y_sc in ((0.64, 0.88), (0.48, 1.02)):
                z_s = z0 + zf_r * fd
                is_p = fp[np.abs(fp[:, 2] - z_s) < 0.024]
                y_s = (float(is_p[:, 1].max()) + 0.0085 if len(is_p) else y_top * y_sc)
                st_pts = [
                    (x0 + 0.004, sh + 0.001, z_s - 0.004),
                    (cx - 0.024, y_s - 0.003, z_s + 0.003),
                    (cx + 0.003 * sx_sign, y_s + 0.0035, z_s + 0.007),
                    (cx + 0.024, y_s - 0.003, z_s + 0.003),
                    (x1 - 0.004, sh + 0.001, z_s - 0.004),
                ]
                V_st, F_st = P(sweep(st_pts, 0.0046, 5), M())
                D.add_mesh("strap", V_st, F_st, col, f"foot_{s}", fab="leather", ratio=1.0)
            za = z0 + 0.14 * fd
            yh = float(fp[np.abs(fp[:, 2] - za) < 0.030, 1].max()) if len(fp) else 0.055
            yh = min(ANKLE + 0.012, max(0.042, yh * 0.72))
            hs_pts = [
                (x0 + 0.005, sh + 0.002, z0 + 0.26 * fd),
                (cx - 0.036, yh * 0.94, z0 + 0.10 * fd),
                (cx - 0.033, yh + 0.004, z0 + 0.02 * fd),
                (cx, yh + 0.006, z0 - 0.006),
                (cx + 0.033, yh + 0.004, z0 + 0.02 * fd),
                (cx + 0.036, yh * 0.94, z0 + 0.10 * fd),
                (x1 - 0.005, sh + 0.002, z0 + 0.26 * fd),
            ]
            V_hs, F_hs = P(sweep(hs_pts, 0.0044, 5), M())
            D.add_mesh("shoe_trim", V_hs, F_hs, col, f"foot_{s}", fab="leather", ratio=1.0)
            V_bk, F_bk = P(hs_bevel(box(0.005, 0.010, 0.013), 0.0016, 1), M(cx + sx_sign * 0.033, yh * 0.88, z0 + 0.17 * fd, -0.18, 0, 0))
            D.add_mesh("buckle", V_bk, F_bk, "#d6b85a", f"foot_{s}", mat=0, ratio=1.0)
            V_kp, F_kp = P(hs_bevel(box(0.0055, 0.011, 0.0055), 0.0012, 1), M(cx + sx_sign * 0.033, yh * 0.85, z0 + 0.19 * fd, -0.18, 0, 0))
            D.add_mesh("shoe_trim", V_kp, F_kp, col, f"foot_{s}", fab="leather", ratio=1.0)


def trousers(D, tint=2, col=W, cuff=None, loose=False, waist=None, fab="khaki", off=None, flare=None, ratio=0.35, straight_leg=None):
    is_straight = (not loose) if straight_leg is None else bool(straight_leg)
    D.garment("trousers", D.bottom(waist or D.y["waist"] - 0.01, cuff or ANKLE + 0.056), col, tint=tint,
              off=off if off is not None else (0.013 if loose else 0.011),
              flare=flare if flare is not None else (0.028 if loose else 0.0),
              ratio=ratio, smooth=8 if loose else 5, fab=fab, straight_leg=is_straight)


def shirt(D, sleeve="short", tint=1, col=W, hem=None, tucked=False, neck=0.035, front_drop=0.05, off=None, smooth=5, fab="cotton", binding=False, hem_flare=None, ratio=0.42):
    sl = {"short": D.y["elbow"] + 0.07, "long": D.y["wrist"] + 0.025, "none": D.y["shoulder"] + 0.2}[sleeve]
    hem = hem if hem is not None else (D.y["waist"] - 0.06 if tucked else D.y["hip"] - 0.03)
    if hem_flare is None and not tucked and hem < D.y["waist"] - 0.04:
        hem_flare = (D.y["waist"], hem, 0.007)
    off_eff = off or (0.012 if tucked else 0.015)
    ratio_eff = 1.0 if sleeve == "none" else ratio
    D.garment("top", D.top(hem, sl, neck, front_drop), col, tint=tint, off=off_eff, hem_flare=hem_flare, ratio=ratio_eff, smooth=smooth, fab=fab)
    top_p = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    if top_p is not None:
        top_p.tucked = tucked
    if not tucked and top_p is not None and top_p.src is not None and hem < D.y["waist"] - 0.02:
        # Bridge rear lumbar/gluteal cleft and let untucked shirt hems hang vertically off glute crest (no vacuum tuck or hem shelf)
        V_tp = top_p.V
        t_back = (D.arm[top_p.src] < 0.35) & (V_tp[:, 2] < D.neck_z - 0.015) & (V_tp[:, 1] <= D.y["waist"] + 0.06)
        b_idx = np.nonzero(t_back)[0]
        if len(b_idx) >= 8:
            V_ref = V_tp.copy()
            y_lo_b, y_hi_b = float(hem) - 0.01, float(D.y["waist"] + 0.05)
            for vi in b_idx:
                px, py, pz = float(V_ref[vi, 0]), float(V_ref[vi, 1]), float(V_ref[vi, 2])
                if abs(px) >= 0.095:
                    continue
                band = b_idx[np.abs(V_ref[b_idx, 1] - py) < 0.028]
                lx = band[(V_ref[band, 0] < -0.024) & (V_ref[band, 0] > -0.125)]
                rx = band[(V_ref[band, 0] > 0.024) & (V_ref[band, 0] < 0.125)]
                if len(lx) and len(rx):
                    li, ri = lx[np.argmin(V_ref[lx, 2])], rx[np.argmin(V_ref[rx, 2])]
                    xL, zL = float(V_ref[li, 0]), float(V_ref[li, 2])
                    xR, zR = float(V_ref[ri, 0]), float(V_ref[ri, 2])
                    if xL <= px <= xR and (xR - xL) > 0.02:
                        z_br = zL + (zR - zL) * ((px - xL) / (xR - xL))
                        fade = min(1.0, (y_hi_b - py) / 0.05) * min(1.0, (py - y_lo_b + 0.03) / 0.04)
                        if z_br < pz:
                            V_tp[vi, 2] = min(pz, pz + 0.88 * fade * (z_br - pz))
            V_br = V_tp.copy()
            y_waist_drop = float(D.y["waist"] - 0.01)
            for vi in b_idx:
                px, py, pz = float(V_br[vi, 0]), float(V_br[vi, 1]), float(V_br[vi, 2])
                if py >= y_waist_drop:
                    continue
                up = b_idx[(np.abs(V_br[b_idx, 0] - px) < 0.030) & (V_br[b_idx, 1] > py) & (V_br[b_idx, 1] <= D.y["waist"] + 0.03)]
                if len(up):
                    z_hang = float(V_br[up, 2].min()) + 0.0012
                    if pz > z_hang:
                        fade_d = float(np.clip((y_waist_drop - py) / 0.055, 0.0, 1.0))
                        V_tp[vi, 2] = pz * (1.0 - 0.82 * fade_d) + z_hang * (0.82 * fade_d)
            adj_t = [[] for _ in range(len(V_tp))]
            for f_ in top_p.F:
                for a_, b_ in zip(f_, f_[1:] + f_[:1]):
                    adj_t[a_].append(b_); adj_t[b_].append(a_)
            rel_m = t_back & (V_tp[:, 1] <= D.y["waist"] + 0.02)
            for _ in range(2):
                Vn_t = V_tp.copy()
                for vi in np.nonzero(rel_m)[0]:
                    if adj_t[vi]:
                        nb_m = V_tp[adj_t[vi]].mean(0)
                        Vn_t[vi, 2] = 0.55 * V_tp[vi, 2] + 0.45 * nb_m[2]
                V_tp[rel_m] = Vn_t[rel_m]
            Vb_s, Nb_s = D.V[top_p.src[b_idx]], D.N[top_p.src[b_idx]]
            min_d = off_eff * 0.65
            for k_i, vi in enumerate(b_idx):
                dn = float(np.dot(V_tp[vi] - Vb_s[k_i], Nb_s[k_i]))
                if dn < min_d:
                    V_tp[vi] += Nb_s[k_i] * (min_d - dn)
    if binding and not tucked:  # clean rib-knit neckline rim seated flush onto the shirt's neck opening
        ring_tube(D, neck_loop(D, lift=-0.0008, out=0.0016), 0.0036, col, tint=tint, fab=fab)


def ring_tube(D, pts, radius, col, tint=0, fab="cotton", seg=6, name="binding"):
    """A closed tube along a loop of points (bindings, scarves): smooth, one colour, skinned like the nearest body."""
    pts = np.asarray(pts)
    n = len(pts)
    V, F = [], []
    for i in range(n):
        t = pts[(i + 1) % n] - pts[i - 1]
        t /= max(np.linalg.norm(t), 1e-9)
        up = np.array([0.0, 1.0, 0.0])
        a = np.cross(t, up); a /= max(np.linalg.norm(a), 1e-9)
        b = np.cross(a, t)
        for k in range(seg):
            ang = 2 * pi * k / seg
            V.append(pts[i] + (a * cos(ang) + b * sin(ang)) * radius)
    for i in range(n):
        for k in range(seg):
            i2, k2 = (i + 1) % n, (k + 1) % seg
            F.append((i * seg + k, i * seg + k2, i2 * seg + k2, i2 * seg + k))
    V = np.array(V)
    D.add_mesh(name, V, F, col, D.nearest_w(V), tint=tint, fab=fab)


def neck_loop(D, piece_name="top", lift=0.0, out=0.004, bins=28):
    """The neck edge of a garment as a smooth loop: its border vertices near the neck, averaged per angle round the neck,
    gaps filled, smoothed (hides the edge's zigzag under a binding)."""
    p = next(q for q in reversed(D.pieces) if q.name == piece_name)
    ring = HU.border_rings(len(p.V), p.F, 1)
    # Extract connected neck boundary loop (excludes sleeveless armholes on tank tops)
    ec = {}
    for f_ in p.F:
        for a_, b_ in zip(f_, f_[1:] + f_[:1]):
            ek = (min(a_, b_), max(a_, b_))
            ec[ek] = ec.get(ek, 0) + 1
    badj = {}
    for (a_, b_), cnt_ in ec.items():
        if cnt_ == 1:
            badj.setdefault(a_, []).append(b_)
            badj.setdefault(b_, []).append(a_)
    seen, neck_cand = set(), []
    for v0 in list(badj):
        if v0 in seen:
            continue
        comp, stk = [], [v0]
        while stk:
            u = stk.pop()
            if u in seen:
                continue
            seen.add(u)
            comp.append(u)
            stk.extend(badj.get(u, ()))
        pts_c = p.V[comp]
        if pts_c[:, 1].mean() > D.y["shoulder"] - 0.06 and pts_c[:, 0].min() < -0.02 and pts_c[:, 0].max() > 0.02:
            neck_cand.append(pts_c)
    if neck_cand:
        E = min(neck_cand, key=lambda pts_c: np.hypot(pts_c[:, 0].mean(), pts_c[:, 2].mean() - D.neck_z))
    else:
        E = p.V[(ring == 0) & (p.V[:, 1] > D.y["shoulder"] - 0.1)]
        if len(E) < 4:
            E = p.V[p.V[:, 1] > D.y["shoulder"] - 0.1]
    ang = np.arctan2(E[:, 0], E[:, 2] - D.neck_z)
    k = ((ang + pi) / (2 * pi) * bins).astype(int) % bins
    pts = np.full((bins, 3), np.nan)
    for b in range(bins):
        if (k == b).any():
            pts[b] = E[k == b].mean(0)
    ok = ~np.isnan(pts[:, 0])
    for c in range(3):
        idx = np.arange(bins)
        pts[:, c] = np.interp(idx, idx[ok], pts[ok, c], period=bins)
    for _ in range(3):
        pts = (np.roll(pts, 1, 0) + 2 * pts + np.roll(pts, -1, 0)) / 4
    ctr = np.array([0.0, pts[:, 1].mean(), D.neck_z])
    d = pts - ctr; d[:, 1] = 0
    pts = pts + d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9) * out + [0, lift, 0]
    return pts


def _trunk_pts(D, piece_names=("top",)):
    """Return surface vertices and outward normals for torso garments (excluding far sleeves) for flush accessory mounting."""
    for nm in reversed(piece_names):
        p = next((q for q in reversed(D.pieces) if q.name == nm), None)
        if p is not None:
            mask = (D.arm[p.src] < 0.55) if p.src is not None else np.ones(len(p.V), bool)
            V = p.V[mask]
            N = HU.vnormals(p.V, p.F)[mask]
            return V, N
    b = D.B.body[D.arm[D.B.body] < 0.55]
    return D.V[b], D.N[b]


def _snap_on_trunk(D, pts, offset=0.004, piece_names=("top",), clamp_z_front=False):
    """Project (N, 3) points cleanly onto the nearest torso garment surface + outward normal offset (never floats in front)."""
    return GM.snap_on_trunk(D, pts, offset=offset, piece_names=piece_names, clamp_z_front=clamp_z_front)


def collar(D, col=W, tint=1, h=0.036, off=0.008, fab="cotton", ratio=0.90, style="folded"):
    """Tailored shirt collar ('folded' dress/uniform lapels or 'mandarin' stand collar) built snugly around the actual
    shirt neck seam (eliminates broken wire rings and inflated collar donuts)."""
    has_inner = any(p.name == "inner_top" for p in D.pieces)
    src_name = "inner_top" if has_inner else next((p.name for p in reversed(D.pieces) if p.name in ("top", "poncho", "tunic", "robe")), "top")
    pts_top = neck_loop(D, src_name, lift=0.0, out=(0.014 if has_inner else 0.0), bins=28)
    zc = D.neck_z
    ang = np.arctan2(pts_top[:, 0], pts_top[:, 2] - zc)
    gap = (0.85 if has_inner else 0.085) if style == "folded" else 0.0
    ang_open = np.linspace(gap, 2 * pi - gap, 22) if style == "folded" else np.linspace(0.0, 2 * pi, 24, endpoint=False)
    pts = np.empty((len(ang_open), 3), dtype=float)
    a_wrap = (ang + 2 * pi) % (2 * pi)
    order = np.argsort(a_wrap)
    for c in range(3):
        pts[:, c] = np.interp(ang_open, a_wrap[order], pts_top[order, c], period=2 * pi)
    Vt, Nt = _trunk_pts(D, ("top",) if has_inner else (src_name,))
    Vb_n = D.V[D.inbody & (D.arm < 0.35) & (D.V[:, 1] < D.y["neck"] + 0.055)]
    Nb_n = D.N[D.inbody & (D.arm < 0.35) & (D.V[:, 1] < D.y["neck"] + 0.055)]

    def _clr_neck(pt, min_c):
        j_n = int(np.argmin(((Vb_n - pt) ** 2).sum(1)))
        dn_n = float(((pt - Vb_n[j_n]) * Nb_n[j_n]).sum())
        return pt + Nb_n[j_n] * max(0.0, min_c - dn_n)

    V_c, F_c = [], []
    m = len(pts)
    if style == "mandarin":
        for _ in range(4):
            pts = (np.roll(pts, 1, 0) + 2 * pts + np.roll(pts, -1, 0)) / 4
        stand_h = max(0.025, min(0.031, h * 0.80))
        cz_n = float(0.5 * (pts[:, 2].min() + pts[:, 2].max()))
        z_half = max(0.035, 0.5 * float(pts[:, 2].max() - pts[:, 2].min()))
        y_mean = float(pts[:, 1].mean())
        row_pts = [[], [], [], []]
        for i in range(m):
            front_k = max(0.0, (pts[i, 2] - cz_n) / z_half)
            # Deepen front collar base slightly down onto upper sternum so no skin sliver peeks below or inside
            y_base = 0.65 * pts[i, 1] + 0.35 * y_mean - (0.0045 + 0.0070 * (front_k ** 1.2))
            pb_raw = np.array([pts[i, 0], y_base, pts[i, 2]])
            jt = int(np.argmin(((Vt - pb_raw) ** 2).sum(1)))
            dt = float(((pb_raw - Vt[jt]) * Nt[jt]).sum())
            if dt < 0.0024:
                pb_raw = pb_raw + Nt[jt] * (0.0024 - dt)
            p_b = _clr_neck(pb_raw, 0.0126)
            rad = np.array([p_b[0], 0.0, p_b[2] - cz_n])
            rad /= max(np.linalg.norm(rad), 1e-6)
            h_i = stand_h + 0.0030 * front_k
            p_top_out = _clr_neck(p_b - rad * 0.0022 + np.array([0.0, h_i, 0.0]), 0.0106)
            p_top_in = _clr_neck(p_b - rad * 0.0052 + np.array([0.0, h_i, 0.0]), 0.0074)
            p_bin = _clr_neck(p_b - rad * 0.0032, 0.0094)
            for k_r, pt_r in enumerate((p_b, p_top_out, p_top_in, p_bin)):
                row_pts[k_r].append(pt_r)
        rings = [[], [], [], []]
        C_c = []
        base_col = HU.hexc(col)
        ring_shades = (0.94, 1.01, 1.02, 0.84)
        min_cs = (0.0126, 0.0106, 0.0074, 0.0094)
        for k_r in range(4):
            arr_k = np.array(row_pts[k_r])
            for _ in range(4):
                arr_k = (np.roll(arr_k, 1, 0) + 2 * arr_k + np.roll(arr_k, -1, 0)) / 4
            for pt_r in arr_k:
                pt_c = _clr_neck(pt_r, min_cs[k_r])
                rings[k_r].append(len(V_c))
                V_c.append(pt_c)
                C_c.append((base_col * ring_shades[k_r]).clip(0.0, 1.0))
        for i in range(m):
            i2 = (i + 1) % m
            for kr in range(3):
                F_c.append((rings[kr][i], rings[kr][i2], rings[kr + 1][i2], rings[kr + 1][i]))
            F_c.append((rings[3][i], rings[3][i2], rings[0][i2], rings[0][i]))
        V_c = np.array(V_c, dtype=float)
        D.add_mesh("collar", V_c, F_c, col, D.nearest_w(V_c), tint=tint, colors=C_c, ratio=ratio, fab=fab)
        D.pieces[-1]._mandarin = True
        return
    else:
        stand_h = max(0.014, h * 0.40)
        flap_d = max(0.016, h * (0.48 if has_inner else 0.72))
        rings = [[], [], [], [], []]
        C_c = []
        base_col = HU.hexc(col)
        ring_shades = (0.88, 0.90, 1.03, 0.92, 1.00)
        lapel_tips = []
        for i, a in enumerate(ang_open):
            sa, ca = sin(a), cos(a)
            front_k = max(0.0, ca)
            pb_raw = pts[i] - np.array([0.0, 0.003 + 0.0045 * (front_k ** 1.2), 0.0])
            p_b = _clr_neck(pb_raw, 0.0052)
            rad = np.array([p_b[0], 0.0, p_b[2] - zc])
            rad /= max(np.linalg.norm(rad), 1e-6)
            r_in = _clr_neck(p_b + rad * (-0.0008) + np.array([0.0, stand_h, 0.0]), 0.0052)
            r_out = _clr_neck(p_b + rad * 0.0052 + np.array([0.0, stand_h + 0.0014, 0.0]), 0.0072)
            drop = flap_d * (1.0 + 0.52 * (front_k ** 1.3))
            flare = 0.012 + 0.005 * abs(sa)
            p_tip = r_out + rad * flare - np.array([0.0, drop, 0.0])
            j = int(np.argmin(((Vt - p_tip) ** 2).sum(1)))
            rad_vt = np.hypot(Vt[j, 0], Vt[j, 2] - zc)
            rad_tip = np.hypot(p_tip[0], p_tip[2] - zc)
            if rad_tip < rad_vt + 0.004:
                sc = (rad_vt + 0.004) / max(rad_tip, 1e-4)
                p_tip[0] *= sc
                p_tip[2] = zc + (p_tip[2] - zc) * sc
            # Crisp upper fold crease tucked just below the folded ridge
            r_cr = r_out * 0.84 + p_tip * 0.16 - rad * 0.0012
            for k_r, pt_r in enumerate((p_b, r_in, r_out, r_cr, p_tip)):
                rings[k_r].append(len(V_c))
                V_c.append(pt_r)
                C_c.append((base_col * ring_shades[k_r]).clip(0.0, 1.0))
            if i in (0, m - 1):
                lapel_tips.append((0.5 * (r_out + p_tip), rad))
        D._collar_tips = lapel_tips
        for i in range(m - 1):
            for kr in range(4):
                F_c.append((rings[kr][i], rings[kr + 1][i], rings[kr + 1][i + 1], rings[kr][i + 1]))
            F_c.append((rings[4][i], rings[0][i], rings[0][i + 1], rings[4][i + 1]))
        for end_i, rev in ((0, True), (m - 1, False)):
            V_end = [rings[0][end_i], rings[1][end_i], rings[2][end_i], rings[3][end_i], rings[4][end_i]]
            F_c.append(tuple(reversed(V_end)) if rev else tuple(V_end))
        V_c = np.array(V_c, dtype=float)
        D.add_mesh("collar", V_c, F_c, col, D.nearest_w(V_c), tint=tint, colors=C_c, ratio=ratio, fab=fab)
        return


def _placket(D, col=W, tint=1, y_bot=None, fab="cotton", w=0.012):
    """Crisp front button placket strip with subtle stitch edge contrast conformed onto the shirt trunk."""
    y_top = D.y["neck"] - 0.032
    y_bot = y_bot if y_bot is not None else (D.y["waist"] - 0.02)
    ys = np.linspace(y_top, y_bot, 7)
    pts_c = _snap_on_trunk(D, [(0.0, y, D.neck_z + 0.14) for y in ys], offset=0.0032, clamp_z_front=True)
    V_p, F_p = [], []
    for k, (x, y, z) in enumerate(pts_c):
        V_p += [(-w, y, z), (0.0, y, z + 0.0010), (w, y, z)]
    F_p = []
    for k in range(len(ys) - 1):
        r0, r1 = k * 3, (k + 1) * 3
        F_p.extend([(r0, r0 + 1, r1 + 1, r1), (r0 + 1, r0 + 2, r1 + 2, r1 + 1)])
    base_c = HU.hexc(col)
    C_half = [base_c * (0.93 if i % 3 != 1 else 1.0) for i in range(len(V_p))]
    V_p, F_p = two_sided(V_p, F_p, back=0.0025)
    D.add_mesh("placket", V_p, F_p, col, D.nearest_w(V_p), tint=tint, colors=C_half + C_half, fab=fab, ratio=1.0)


def buttons(D, n=5, col="#e9e2d2", y0=None):
    y0 = y0 or (D.y["neck"] - 0.068)
    Vt, _ = _trunk_pts(D, ("placket", "top"))
    for k in range(n):
        y = y0 - k * 0.072
        band = Vt[(np.abs(Vt[:, 1] - y) < 0.018) & (np.abs(Vt[:, 0]) < 0.025)]
        z = (float(band[:, 2].max()) if len(band) else D.neck_z + 0.115) + 0.003
        V, F = P(sphere(0.0058, 8, 5), M(0, y, z, 0, 0, 0, 1, 1, 0.45))
        D.add_mesh("button", V, F, col, "spine", mat=0)


def khan_ran(D):
    """khăn rằn: a soft woven black-and-white checkered scarf draped smoothly onto the trapezius/clavicle curve with chest-hugging tails."""
    y_n = D.y["neck"]
    t_cloth, h_cloth, n, m = 0.0015, 0.0135, 48, 10
    zc = D.neck_z
    trunk_body = D.V[D.B.body][D.arm[D.B.body] < 0.45]
    surf_pts = [trunk_body] + [p.V[D.arm[p.src] < 0.45] if p.src is not None else p.V for p in D.pieces if p.name in ("top", "collar")]
    S = np.vstack(surf_pts)
    nd = np.hypot(S[:, 0], S[:, 2] - zc)
    S = S[nd < D.neck_r + 0.082]
    V, F = [], []
    ring_c = []
    for i in range(n):
        a = 2 * pi * i / n
        sa, ca = sin(a), cos(a)
        # Smooth anatomical drape curve: high at back nape, sloping cleanly onto trapezius sides, dipping gently onto upper sternum
        yi = y_n - 0.025 - 0.023 * ca - 0.004 * (1.0 - ca * ca)
        band = S[np.abs(S[:, 1] - yi) < 0.007]
        if len(band) < 4:
            band = S[np.abs(S[:, 1] - yi) < 0.014]
        r_req = D.neck_r + 0.0030
        if len(band):
            dx, dz = band[:, 0], band[:, 2] - zc
            proj = dx * sa + dz * ca
            perp = np.abs(dx * ca - dz * sa)
            hit = band[(proj > 0) & (perp < 0.014)]
            if len(hit):
                r_req = max(r_req, float(np.percentile(hit[:, 0] * sa + (hit[:, 2] - zc) * ca, 85)))
        r_req = min(r_req, D.neck_r + 0.026)
        R_i = r_req + t_cloth + 0.0012
        ring_c.append((a, yi, R_i, r_req))
    Rs = np.array([c[2] for c in ring_c])
    ys_r = np.array([c[1] for c in ring_c])
    r_reqs = np.array([c[3] for c in ring_c])
    for _ in range(14):
        Rs = (np.roll(Rs, 1) + 2 * Rs + np.roll(Rs, -1)) / 4
        ys_r = (np.roll(ys_r, 1) + 2 * ys_r + np.roll(ys_r, -1)) / 4
    Rs = np.maximum(Rs, r_reqs + t_cloth + 0.0010)
    for (a, _, _, _), yi, R_i in zip(ring_c, ys_r, Rs):
        sa, ca = sin(a), cos(a)
        tilt = 0.78 + 0.34 * max(0.0, ca) + 0.14 * (1.0 - ca * ca)
        ct_t, st_t = cos(tilt), sin(tilt)
        for j in range(m):
            b = 2 * pi * j / m
            u_in = t_cloth * cos(b)
            u_al = h_cloth * sin(b)
            dr = u_in * ct_t - u_al * st_t
            dy = u_in * st_t + u_al * ct_t
            rr = R_i + dr
            V.append((rr * sa, yi + dy, zc + rr * ca))
    for i in range(n):
        for j in range(m):
            i2, j2 = (i + 1) % n, (j + 1) % m
            F.append((i * m + j, i2 * m + j, i2 * m + j2, i * m + j2))
    V2, F2, C = [], [], []
    for k, f in enumerate(F):
        c = HU.hexc("#232120" if ((k // m) + (k % m)) % 2 == 0 else "#e8e3d9")
        o = len(V2)
        V2 += [V[i] for i in f]
        F2.append(tuple(range(o, o + 4)))
        C += [c] * 4
    V2_arr = np.array(V2)
    D.add_mesh("scarf", V2_arr, F2, W, D.nearest_w(V2_arr), colors=C, ratio=1.0)
    # Compact softly tucked sternal fold knot + smoothly draped chest-hugging crossed tails
    p_front = np.array([0.0, float(ys_r[0]) - 0.005, zc + float(Rs[0]) + 0.0008])
    Vk, Fk = P(hs_bevel(box(0.020, 0.014, 0.008), 0.0032, 1), M(*p_front, 0.16, 0, 0))
    D.add_mesh("scarf_knot", Vk, Fk, "#2a2826", "spine", ratio=1.0)
    for idx_t, (sx, z_off, drop_l) in enumerate(((1, 0.0032, 0.116), (-1, 0.0018, 0.106))):
        n_st = 9
        raw_l, raw_r = [], []
        for k in range(n_st):
            u = k / (n_st - 1)
            cx = sx * (-0.006 + 0.038 * (u ** 0.92))
            yy = p_front[1] - 0.004 - drop_l * u
            hw = 0.011 + 0.003 * u
            raw_l.append((cx - hw, yy, zc + 0.16))
            raw_r.append((cx + hw, yy, zc + 0.16))
        sn_l = _snap_on_trunk(D, raw_l, offset=z_off, piece_names=("top",), clamp_z_front=True)
        sn_r = _snap_on_trunk(D, raw_r, offset=z_off, piece_names=("top",), clamp_z_front=True)
        sn_l[0] = np.array([sx * -0.003 - 0.009, p_front[1] - 0.003, p_front[2] + (0.0010 if idx_t == 0 else -0.0008)])
        sn_r[0] = np.array([sx * -0.003 + 0.009, p_front[1] - 0.003, p_front[2] + (0.0010 if idx_t == 0 else -0.0008)])
        # Smooth tail spine Z to prevent button/placket ripples
        for _ in range(3):
            for arr in (sn_l, sn_r):
                for k in range(1, n_st - 1):
                    arr[k, 2] = 0.25 * arr[k - 1, 2] + 0.5 * arr[k, 2] + 0.25 * arr[k + 1, 2]
        V3, F3, C3 = [], [], []
        n_cols = 4
        for k in range(n_st - 1):
            a0, b0 = sn_l[k], sn_r[k]
            d0, c0 = sn_l[k + 1], sn_r[k + 1]
            for tc in range(n_cols):
                u0, u1 = tc / n_cols, (tc + 1) / n_cols
                p00 = tuple((1 - u0) * a0 + u0 * b0)
                p10 = tuple((1 - u1) * a0 + u1 * b0)
                p11 = tuple((1 - u1) * d0 + u1 * c0)
                p01 = tuple((1 - u0) * d0 + u0 * c0)
                o = len(V3)
                V3 += [p00, p10, p11, p01]
                F3.append((o, o + 1, o + 2, o + 3))
                C3 += [HU.hexc("#232120" if (k + tc) % 2 == 0 else "#e8e3d9")] * 4
        V3_arr, F3_2 = two_sided(np.array(V3), F3, back=0.0018)
        D.add_mesh("scarf_tail", V3_arr, F3_2, W, D.nearest_w(V3_arr), colors=C3 + C3, ratio=1.0)


def aodai(D):
    """áo dài: a fitted long-sleeved bodice with crisp mandarin collar and fitted waist darts; articulated front and back panels."""
    y_flap = REST["flap_F"].y
    shirt(D, "long", hem=y_flap - 0.025, neck=-0.008, front_drop=0.0, off=0.009, hem_flare=(D.y["waist"], y_flap - 0.025, 0.002), fab="silk", binding=False, ratio=0.56)
    top_p = next(p for p in reversed(D.pieces) if p.name == "top")
    if top_p.src is not None:
        # Tailor waist contour inward + sculpt subtle twin front/back princess waist darts
        Vb, Nb = D.V, D.N
        y_w, y_bust = D.y["waist"], D.y["shoulder"] - 0.14
        zc = D.neck_z
        tr_m = (D.arm[top_p.src] < 0.35) & (top_p.V[:, 1] >= y_flap - 0.03) & (top_p.V[:, 1] <= y_bust + 0.02)
        for vi in np.nonzero(tr_m)[0]:
            p = top_p.V[vi]
            si = int(top_p.src[vi])
            w_bell = exp(-((p[1] - (y_w + 0.02)) / 0.052) ** 2)
            # Pull loose waist ease inward while keeping >=5.5mm silk body clearance
            dn = float(((p - Vb[si]) * Nb[si]).sum())
            tgt_off = 0.0095 - 0.0040 * w_bell
            if dn > tgt_off:
                top_p.V[vi] = p - Nb[si] * (dn - tgt_off) * 0.75
            # Twin front/back princess waist darts (|x| ~ 0.052)
            if abs(p[2] - zc) > 0.032:
                x_d = 0.048 + 0.010 * max(0.0, (p[1] - y_w) / max(0.10, y_bust - y_w))
                dart_k = exp(-((abs(p[0]) - x_d) / 0.0085) ** 2) * np.clip(1.0 - abs(p[1] - (y_w + 0.045)) / 0.095, 0.0, 1.0)
                if dart_k > 0.05:
                    top_p.C[vi] *= (1.0 - 0.085 * dart_k)
                    dn2 = float(((top_p.V[vi] - Vb[si]) * Nb[si]).sum())
                    top_p.V[vi] -= Nb[si] * min(0.0014 * dart_k, max(0.0, dn2 - 0.0052))
    collar(D, h=0.038, off=0.008, fab="silk", style="mandarin")
    cb = _snap_on_trunk(D, [(0.0, D.y["neck"] - 0.006, D.neck_z + 0.14)], offset=0.0036, piece_names=("collar", "top"), clamp_z_front=True)[0]
    Vc, Fc = P(sphere(0.0042, 6, 4), M(*cb, 0, 0, 0, 1.0, 1.0, 0.55))
    D.add_mesh("button", Vc, Fc, "#f3efe4", "spine", mat=0)
    y0 = y_flap + 0.014
    top_waist = top_p.V[np.abs(top_p.V[:, 1] - y0) < 0.032]
    for nm, bk, bone in (("panel_f", False, "flap_F"), ("panel_b", True, "flap_B")):
        V, F = drape(D, y0, 0.30, -0.76, 0.76, 0.024 if bk else 0.032, back=bk, rows=17, cols=16,
                     widen=0.048 if bk else 0.056, below=D.arm, drape_relax=0.985)
        # Snap top five panel rows with C1 Hermite transition over bodice waist so zero rear shelf occurs
        if len(top_waist):
            ctr_w = top_waist[:, [0, 2]].mean(0)
            for row_i in range(5):
                sl_r = V[row_i * 16:(row_i + 1) * 16]
                u_w0 = (4 - row_i) / 4.0
                tw = u_w0 * u_w0 * (3.0 - 2.0 * u_w0)
                for ci in range(16):
                    p = sl_r[ci]
                    ang_p = np.arctan2(p[0] - ctr_w[0], p[2] - ctr_w[1])
                    ang_t = np.arctan2(top_waist[:, 0] - ctr_w[0], top_waist[:, 2] - ctr_w[1])
                    hit = top_waist[np.abs((ang_t - ang_p + pi) % (2 * pi) - pi) < 0.28]
                    if len(hit):
                        r_bod = float(np.hypot(hit[:, 0] - ctr_w[0], hit[:, 2] - ctr_w[1]).max()) + 0.0045
                        r_p = float(np.hypot(p[0] - ctr_w[0], p[2] - ctr_w[1]))
                        if r_p > 1e-4:
                            r_tgt = r_p * (1.0 - tw) + r_bod * tw
                            sc = r_tgt / r_p
                            sl_r[ci, 0] = ctr_w[0] + (p[0] - ctr_w[0]) * sc
                            sl_r[ci, 2] = ctr_w[1] + (p[2] - ctr_w[1]) * sc
        # Blend flap_F smoothly over thigh and transition to flap_F2 lower near the knee so seated knees never poke through
        Wp = np.zeros((len(V), HU.NB))
        u_w = np.clip((REST[bone].y + 0.028 - V[:, 1]) / 0.088, 0.0, 1.0)
        w_hips = 1.0 - (3.0 * u_w * u_w - 2.0 * u_w * u_w * u_w)
        u_l = np.clip((REST[bone + "2"].y + 0.12 - V[:, 1]) / 0.24, 0.0, 1.0)
        t = 3.0 * u_l * u_l - 2.0 * u_l * u_l * u_l
        Wp[:, HU.BI["hips"]] = w_hips
        Wp[:, HU.BI[bone]] = (1.0 - w_hips) * (1.0 - t)
        Wp[:, HU.BI[bone + "2"]] = (1.0 - w_hips) * t
        pin = np.where(V[:, 1] > y0 - 0.04, 1.0, 0.1)
        V2, F2, W2, C2, FU2 = drape_cloth(D, V, F, W, Wp, tint=1, fab="silk", solidify=0.0042, pin_mask=pin, cloth_sim=False, fold_amp=0.0002, apply_folds=False)
        D.add_mesh(nm, V2, F2, W, W2, colors=C2, tint=1, ratio=1.0, fab="silk", FU=FU2)


def ao_ba_ba(D, tint=1, col=W, fab="cotton"):
    """áo bà ba: snug round-neck long-sleeved tunic draped past the hip with crisp buttoned front placket & twin patch pockets."""
    hem = D.y["hip"] - 0.095
    shirt(D, "long", hem=hem, neck=0.025, front_drop=0.032, off=0.015, tint=tint, col=col, smooth=8, fab=fab,
          hem_flare=(D.y["waist"], hem, 0.005), ratio=0.46)
    _placket(D, col=col, tint=tint, y_bot=hem + 0.03, fab=fab)
    buttons(D, 5, "#dcd6c8")
    for sx in (1, -1):
        pk = _snap_on_trunk(D, [(sx * 0.088, D.y["hip"] - 0.005, D.neck_z + 0.16)], offset=0.0035, piece_names=("top",), clamp_z_front=True)[0]
        Vp, Fp = P(hs_bevel(box(0.056, 0.058, 0.008), 0.002, 1), M(*pk, 0.04, sx * 0.18, 0))
        D.add_mesh("pocket", Vp, Fp, col, D.nearest_w(Vp), tint=tint, fab=fab, ratio=1.0)


def hi_vis(D):
    """A tailored hi-vis safety vest (orange) fitted cleanly over a shirt, with aligned reflective horizontal & shoulder ribbon bands."""
    GM.vest_tailored(D, "#f2711c", fab="hivis", tint=0, off=0.022, pockets=2, front_zip=True,
                     stripes=(D.y["waist"] + 0.036, D.y["waist"] + 0.136), shoulder_braces=True)


def tie(D, col="#7a2a2a"):
    """Tailored dress necktie snapped smoothly outside shirt/placket surface with tapered top knot."""
    yt, yb = D.y["neck"] - 0.050, D.y["waist"] + 0.025
    pts = _snap_on_trunk(D, [(0.0, y, D.neck_z + 0.16) for y in np.linspace(yt, yb, 7)],
                         offset=0.0052, piece_names=("placket", "top"), clamp_z_front=True)
    V = []
    for k, pt in enumerate(pts):
        w = 0.016 + 0.020 * k / 6
        V += [(pt[0] - w, pt[1], pt[2]), (pt[0] + w, pt[1], pt[2])]
    F = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(6)]
    V, F = two_sided(V, F, back=0.003)
    D.add_mesh("tie", V, F, col, D.nearest_w(V), ratio=1.0)
    Vk, Fk = P(hs_bevel(box(0.022, 0.022, 0.010), 0.003, 1), M(*(pts[0] + [0.0, 0.005, 0.002])))
    D.add_mesh("tie", Vk, Fk, col, "spine", ratio=1.0)
    tb_p = 0.55 * pts[2] + 0.45 * pts[3] + np.array([0.002, 0.0, 0.0024])
    Vtb, Ftb = P(hs_bevel(box(0.029, 0.0042, 0.0050), 0.0008, 1), M(*tb_p, -0.06, 0, 0))
    D.add_mesh("badge", Vtb, Ftb, "#d8dde4", "spine", mat=0, ratio=1.0)


def belt(D, col="#2d221b", buckle_col="#d8b23c"):
    y = D.y["waist"] - 0.035
    GM.belt_ring(D, y, 0.016, col)
    bz = _snap_on_trunk(D, [(0.0, y, D.neck_z + 0.16)], offset=0.007, piece_names=("belt", "trousers", "top"), clamp_z_front=True)[0]
    V_bk, F_bk = P(hs_bevel(box(0.040, 0.028, 0.008), 0.0018, 1), M(*bz))
    D.add_mesh("buckle", V_bk, F_bk, buckle_col, "hips", mat=0)
    for sx in (-0.045, 0.045):
        lp = _snap_on_trunk(D, [(sx, y, D.neck_z + 0.15)], offset=0.005, piece_names=("belt", "trousers"), clamp_z_front=True)[0]
        Vl, Fl = P(box(0.009, 0.032, 0.008), M(*lp, 0, sx * 2.2, 0))
        D.add_mesh("buckle", Vl, Fl, col, "hips", fab="leather", ratio=1.0)


def red_scarf(D):
    """khăn quàng đỏ: the red scarf of the Young Pioneers, seated neatly round the collar fold with twin chest-hugging tails."""
    pts = neck_loop(D, "top", lift=0.008, out=0.010)
    if any(p.name == "collar" for p in D.pieces):
        pts = _snap_on_trunk(D, pts, offset=0.005, piece_names=("collar",))
    ring_tube(D, pts, 0.0072, "#c8262a", name="scarf_red")
    front = pts[np.argmax(pts[:, 2])]
    V_k, F_k = P(sphere(0.013, 10, 6), M(front[0], front[1] - 0.007, front[2] + 0.005, 0, 0, 0, 1.15, 0.85, 0.80))
    D.add_mesh("scarf_knot", V_k, F_k, "#b82024", "spine", ratio=1.0)
    for sx in (1, -1):
        raw_t = [(sx * (0.008 + k * 0.0065), front[1] - 0.010 - k * 0.025, front[2] + 0.02) for k in range(5)]
        snapped = _snap_on_trunk(D, raw_t, offset=0.006, clamp_z_front=True)
        V_t = []
        for k, p_k in enumerate(snapped):
            hw = 0.0105 + k * 0.0032
            V_t.extend([(p_k[0] - hw, p_k[1], p_k[2]), (p_k[0] + hw, p_k[1], p_k[2])])
        F_t = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(4)]
        V_t, F_t = two_sided(V_t, F_t, back=0.003)
        D.add_mesh("scarf_tails", V_t, F_t, "#c8262a", D.nearest_w(V_t), ratio=1.0)


def backpack(D):
    ys = D.y["shoulder"]
    V_tr, N_tr = _trunk_pts(D, ("top", "inner_top"))
    zb_band = V_tr[(V_tr[:, 1] >= ys - 0.24) & (V_tr[:, 1] <= ys - 0.08) & (np.abs(V_tr[:, 0]) < 0.12), 2]
    zb = float(np.percentile(zb_band, 6)) if len(zb_band) else float(D.V[D.B.body][:, 2].min())
    zf_band = V_tr[(np.abs(V_tr[:, 1] - (ys - 0.09)) < 0.040) & (np.abs(V_tr[:, 0]) < 0.10), 2]
    zf = float(np.percentile(zf_band, 92)) if len(zf_band) else (D.neck_z + 0.095)
    sh_pts = V_tr[np.abs(V_tr[:, 1] - (ys - 0.08)) < 0.045, 0]
    sh_w = float(np.percentile(np.abs(sh_pts), 90)) if len(sh_pts) else 0.165
    sc_x = float(np.clip(sh_w / 0.165, 0.72, 1.05))
    pack_w = 0.24 * sc_x
    V, F = P(hs_bevel(box(pack_w, 0.30, 0.088), 0.024, 2), M(0, ys - 0.165, zb - 0.036))
    D.add_mesh("backpack", V, F, W, "spine", tint=1, fab="canvas")
    V, F = P(hs_bevel(box(0.185 * sc_x, 0.120, 0.030), 0.010, 2), M(0, ys - 0.235, zb - 0.082))
    D.add_mesh("backpack_pouch", V, F, W, "spine", tint=1, fab="canvas")
    V, F = P(box(0.145 * sc_x, 0.009, 0.006), M(0, ys - 0.195, zb - 0.097))
    D.add_mesh("backpack_zip", V, F, "#c8ccd2", "spine", mat=0)
    V, F = P(sweep([(-0.036, ys - 0.025, zb - 0.028), (-0.024, ys - 0.006, zb - 0.028), (0.0, ys - 0.002, zb - 0.028),
                    (0.024, ys - 0.006, zb - 0.028), (0.036, ys - 0.025, zb - 0.028)], 0.007, 6), M())
    D.add_mesh("backpack_handle", V, F, "#2b303a", "spine", fab="canvas")
    for sx in (1, -1):
        V, F = P(cyl(0.022, 0.020, 0.092, 8), M(sx * (pack_w * 0.475), ys - 0.230, zb - 0.038))
        D.add_mesh("backpack_side", V, F, "#2b303a", "spine", fab="canvas")
        # Dense 25-station flat webbing shoulder/ribcage strap BVH-snapped flush into pack top & bottom corners
        knots = [
            (sx * 0.068 * sc_x, ys - 0.032, zb - 0.002),
            (sx * 0.074 * sc_x, ys + 0.018, zb + 0.020),
            (sx * 0.078 * sc_x, ys + 0.044, 0.5 * (zb + zf)),
            (sx * 0.084 * sc_x, ys - 0.012, zf - 0.004),
            (sx * 0.090 * sc_x, ys - 0.056, zf + 0.006),
            (sx * 0.098 * sc_x, ys - 0.098, zf + 0.006),
            (sx * 0.112 * sc_x, ys - 0.136, 0.5 * (zb + zf) + 0.036),
            (sx * 0.125 * sc_x, ys - 0.172, 0.5 * (zb + zf) + 0.010),
            (sx * 0.128 * sc_x, ys - 0.210, 0.5 * (zb + zf) - 0.018),
            (sx * 0.120 * sc_x, ys - 0.244, zb + 0.020),
            (sx * 0.104 * sc_x, ys - 0.268, zb - 0.002),
        ]
        k_arr = np.asarray(knots, dtype=float)
        dense = []
        for ki in range(len(k_arr) - 1):
            dense.append(k_arr[ki])
            dense.append(0.5 * (k_arr[ki] + k_arr[ki + 1]))
        dense.append(k_arr[-1])
        sn_str = GM.snap_on_trunk(D, dense, offset=0.0020, piece_names=("top", "inner_top"), all_pieces=True)
        for _ in range(2):
            sm = sn_str.copy()
            sm[1:-1] = 0.25 * sn_str[:-2] + 0.50 * sn_str[1:-1] + 0.25 * sn_str[2:]
            sn_str = GM.snap_on_trunk(D, sm, offset=0.0020, piece_names=("top", "inner_top"), all_pieces=True)
        sn_str[0] = np.array([sx * 0.068 * sc_x, ys - 0.032, zb - 0.006], dtype=float)
        sn_str[-1] = np.array([sx * 0.104 * sc_x, ys - 0.268, zb - 0.006], dtype=float)
        # Complete closed loop along back face inside backpack box so flat closed webbing band has no free floating ends
        ret_pts = np.array([
            sn_str[-1] + [0.0, 0.02, -0.008],
            [sx * 0.086 * sc_x, ys - 0.15, zb - 0.012],
            sn_str[0] + [0.0, -0.02, -0.008],
        ], dtype=float)
        loop_pts = np.vstack([sn_str, ret_pts])
        nrms = np.empty_like(loop_pts)
        for i in range(len(loop_pts)):
            j = int(np.argmin(((V_tr - loop_pts[i]) ** 2).sum(1)))
            nrms[i] = N_tr[j] / max(float(np.linalg.norm(N_tr[j])), 1e-6)
        nrms = 0.25 * np.roll(nrms, 1, 0) + 0.50 * nrms + 0.25 * np.roll(nrms, -1, 0)
        V_st, F_st = GM._build_flat_closed_strap(loop_pts, nrms, half_w=0.0105 * sc_x, z_bot=-0.0002, z_top=0.0020)
        D.add_mesh("backpack_strap", V_st, F_st, "#2b303a", D.nearest_w(V_st), fab="canvas", ratio=1.0)
        # Slim strap-adjuster loop hugged flush against front strap tangent
        mid_k = min(len(sn_str) - 2, 10)
        p_adj = sn_str[mid_k]
        tg_adj = sn_str[mid_k + 1] - sn_str[mid_k - 1]
        rz_adj = -atan2(float(tg_adj[0]), -float(tg_adj[1]) + 1e-6)
        V_c, F_c = P(hs_bevel(box(0.022 * sc_x, 0.010, 0.0038), 0.001, 1), M(*(p_adj + nrms[mid_k] * 0.0018), 0.0, 0.0, rz_adj))
        D.add_mesh("buckle", V_c, F_c, "#1e2024", D.nearest_w(V_c), fab="plastic", ratio=1.0)


# --- skirts, bands, wraps (everyday sets and the ethnic dress of CHARS.md "Ethnic dress references") ------------------
def skirt_w(D, V, top_y, mode=None):
    """Smooth analytic bone weights for skirts, aprons, wrapped panels, and split coat tails."""
    V = np.asarray(V, dtype=float)
    n = len(V)
    Wt = np.zeros((n, HU.NB), dtype=float)
    if not n:
        return Wt
    y, x, z = V[:, 1], V[:, 0], V[:, 2]
    cz0 = float(D.neck_z)
    if mode is None:
        ang = np.arctan2(x, z - cz0)
        span = float(ang.max() - ang.min())
        if span < 2.2 and float(z.mean()) > cz0 - 0.01:
            mode = "apron"
        else:
            has_front_gap = not ((z > cz0 + 0.05) & (np.abs(x) < 0.030) & (y < top_y - 0.03)).any()
            mode = "split" if has_front_gap else "tube"

    y_waist = float(D.y["waist"])
    y_hip = float(D.y["hip"])
    y_knee = float(D.y["knee"])
    hi_h, hi_sp = HU.BI["hips"], HU.BI["spine"]
    hi_th_l, hi_th_r = HU.BI["thigh_L"], HU.BI["thigh_R"]
    hi_sh_l, hi_sh_r = HU.BI["shin_L"], HU.BI["shin_R"]

    def _sstep(t):
        t = np.clip(t, 0.0, 1.0)
        return t * t * (3.0 - 2.0 * t)

    if mode in ("panel_f", "panel_b", "apron"):
        bone = "flap_B" if mode == "panel_b" else "flap_F"
        hi_p1, hi_p2 = HU.BI[bone], HU.BI[bone + "2"]
        if mode == "panel_b":
            y_top_w = min(top_y + 0.01, REST[bone].y + 0.015)
            ramp_h = 0.28
        elif mode == "apron":
            y_top_w = min(top_y + 0.008, REST[bone].y + 0.022)
            ramp_h = 0.105
        elif top_y < REST[bone].y - 0.005:
            y_top_w = min(top_y + 0.006, REST[bone].y + 0.004)
            ramp_h = 0.105
        else:
            y_top_w = min(top_y + 0.006, REST[bone].y + 0.004)
            ramp_h = 0.095
        u_sp = _sstep((y - 0.86) / 0.28)
        tp1 = np.clip((y_top_w - y) / ramp_h, 0.0, 1.0)
        u_p1 = 0.30 * tp1 + 0.70 * _sstep(tp1)
        y_f2_hi = (REST[bone + "2"].y + 0.110) if mode == "panel_b" else (REST[bone + "2"].y + 0.015)
        tp2 = np.clip((y_f2_hi - y) / (0.305 if mode == "panel_b" else 0.220), 0.0, 1.0)
        u_p2 = 0.45 * tp2 + 0.55 * _sstep(tp2)
        base_w = 1.0 - u_p1
        Wt[:, hi_sp] = base_w * u_sp
        Wt[:, hi_h] = base_w * (1.0 - u_sp)
        Wt[:, hi_p1] = u_p1 * (1.0 - u_p2)
        Wt[:, hi_p2] = u_p1 * u_p2
        Wt /= np.maximum(Wt.sum(1, keepdims=True), 1e-6)
        return Wt

    if mode == "split":
        u_sp = _sstep((y - 0.86) / 0.28)
        u_h = _sstep((0.86 - y) / 0.22)
        u_k = _sstep((y_knee + 0.09 - y) / 0.20)
        s_back = np.clip(0.5 + x / 0.16, 0.0, 1.0)
        s_front = np.where(x >= 0.0, 1.0, 0.0)
        t_fr = _sstep((z - (cz0 - 0.02)) / 0.06)
        w_L = s_back * (1.0 - t_fr) + s_front * t_fr
        w_R = 1.0 - w_L
        Wt[:, hi_sp] = (1.0 - u_h) * u_sp
        Wt[:, hi_h] = (1.0 - u_h) * (1.0 - u_sp)
        Wt[:, hi_th_l] = u_h * (1.0 - u_k) * w_L
        Wt[:, hi_th_r] = u_h * (1.0 - u_k) * w_R
        Wt[:, hi_sh_l] = u_h * u_k * w_L
        Wt[:, hi_sh_r] = u_h * u_k * w_R
        return Wt

    u_sp = _sstep((y - 0.86) / 0.28)
    u_h = _sstep((top_y - 0.02 - y) / 0.18)
    u_k = np.clip((y_knee + 0.09 - y) / 0.20, 0.0, 1.0)
    t_hem = np.clip((top_y - y) / max(float(top_y - y.min()), 0.15), 0.0, 1.0)
    span = 0.125 + 0.085 * t_hem
    w_L = 0.5 + 0.44 * np.clip(x / span, -1.0, 1.0)
    w_R = 1.0 - w_L
    Wt[:, hi_sp] = (1.0 - u_h) * u_sp
    Wt[:, hi_h] = (1.0 - u_h) * (1.0 - u_sp)
    Wt[:, hi_th_l] = u_h * (1.0 - u_k) * w_L
    Wt[:, hi_th_r] = u_h * (1.0 - u_k) * w_R
    Wt[:, hi_sh_l] = u_h * u_k * w_L
    Wt[:, hi_sh_r] = u_h * u_k * w_R
    return Wt


def skirt(D, y0, y1, col=W, tint=0, off=0.02, flare=0.04, pleats=0, bands=(), th=(-pi, pi), back=False, name="skirt", fab="cotton", rows=12, cols=28, ratio=None):
    """A tube (or wrapped panel / apron) hanging from y0 to y1 round the hips; flare (m) grows to the hem;
    pleats: that many folds round it; bands: [(y_lo, y_hi, colour)] woven / embroidered stripes (fixed colours)."""
    ys = list(np.linspace(y0, y1, rows))  # (rows on each band edge, 2 mm apart: crisp stripes)
    for lo, hi, _ in bands:
        ys += [e for e in (lo - 0.001, lo + 0.001, hi - 0.001, hi + 0.001) if y1 < e < y0]
    ys = sorted(set(np.round(ys, 4)), reverse=True)
    rows = len(ys)

    def _build_skirt_sheet(a0, a1, s_off, s_back, s_cols, s_mode, back_side_flare=False):
        V, F = drape(D, y0, y1, a0, a1, s_off, back=s_back, cols=s_cols, below=D.arm, ys=ys)
        is_full = a1 - a0 > 6
        th_grid = np.linspace(a0, a1, s_cols) + (pi if s_back else 0.0)
        for k in range(rows):
            R = V[k * s_cols:(k + 1) * s_cols]
            c = np.array([0.0, R[:, 2].mean()])
            d = R[:, [0, 2]] - c
            n = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
            a = flare * (y0 - ys[k]) / max(y0 - y1, 1e-4) + (0.006 * (1 + np.cos(pleats * th_grid)) if pleats else 0)
            if s_mode in ("panel_f", "panel_b"):  # hang straight at the sides down to the fingertips: the hands rest there
                low = np.clip((D.y["hip"] - 0.16 - ys[k]) / 0.25, 0.0, 1.0)
                a = a * (1.0 - (1.0 - low) * np.sin(th_grid) ** 2)
            if back_side_flare:
                edge_t = np.clip((np.abs(np.linspace(a0, a1, s_cols)) - 1.15) / 0.45, 0.0, 1.0)
                a = a + 0.006 * edge_t * np.clip((y0 - ys[k]) / 0.14, 0.0, 1.0)
            R[:, [0, 2]] += n * np.asarray(a).reshape(-1, 1)
            if is_full:
                R[-1] = R[0]
        C = np.tile(HU.hexc(col), (len(V), 1))
        for lo, hi, bc in bands:
            C[(V[:, 1] >= lo) & (V[:, 1] <= hi)] = HU.hexc(bc)
        Wt = skirt_w(D, V, y0, mode=s_mode)
        if s_mode in ("panel_f", "panel_b"):  # the sides follow half the front, half the back panel: the skirt moves as one tube
            phi = np.tile(np.abs(np.linspace(a0, a1, s_cols)), rows)
            phi = pi - phi if s_back else phi
            t = np.clip((phi - 0.5) / (pi - 1.0), 0.0, 1.0)
            fr = (1.0 - t * t * (3.0 - 2.0 * t))[:, None]
            Wt = fr * skirt_w(D, V, y0, mode="panel_f") + (1.0 - fr) * skirt_w(D, V, y0, mode="panel_b")
        pin = np.where(V[:, 1] > y0 - 0.04, 1.0, 0.05)
        return drape_cloth(D, V, F, col, Wt, tint=tint, colors=C, fab=fab, solidify=0.0038, pin_mask=pin, cloth_sim=not bands)

    if th[1] - th[0] > 6 and name == "skirt" and y1 < D.y["knee"] + 0.06:
        cols_f = max(16, cols // 2 + 2)
        cols_b = max(16, cols // 2 + 2)
        V_f, F_f, W_f, C_f, FU_f = _build_skirt_sheet(-1.72, 1.72, off + 0.0095, False, cols_f, "panel_f")
        V_b, F_b, W_b, C_b, FU_b = _build_skirt_sheet(-1.46, 1.46, off, True, cols_b, "panel_b", back_side_flare=False)
        n_f = len(V_f)
        V2 = np.vstack([V_f, V_b])
        F2 = [list(f) for f in F_f] + [[int(vi) + n_f for vi in f] for f in F_b]
        W2 = np.vstack([W_f, W_b])
        C2 = np.vstack([C_f, C_b])
        FU2 = (list(FU_f) + list(FU_b)) if (FU_f is not None and FU_b is not None) else (FU_f or FU_b)
    else:
        V2, F2, W2, C2, FU2 = _build_skirt_sheet(th[0], th[1], off, back, cols, "apron" if name == "apron" else None)
    D.add_mesh(name, V2, F2, col, W2, tint=tint, colors=C2, ratio=(ratio if ratio is not None else (1.0 if (bands or name in ("apron", "skirt")) else 0.85)), fab=fab, FU=FU2)  # (stripes: not decimated, they would smear)


def band(D, col, lo, hi, where=None):
    """Recolour the last garment between heights lo..hi (and where(V) if given): embroidered / woven bands, its folds kept."""
    p = D.pieces[-1]
    m = (p.V[:, 1] >= lo) & (p.V[:, 1] <= hi)
    if where is not None:
        m &= where(p.V)
    s = p.C.sum(1)
    p.C[m] = HU.hexc(col) * (s[m] / max(s.max(), 1e-6))[:, None]


def sleeve(V):
    return np.abs(V[:, 0]) > 0.19


def headwrap(D, col, off=0.0165, tint=0, nape=0.0, front=-0.002, sides=0.004, fold=True, fab="cotton", band_col=None, soft_nape=False, tuck_temples=False):
    """A cloth wound or tied snugly over the head & hairline (khăn): contoured cloth shell hugging the hair cap with folded cuff band."""
    front_eff = max(front, -0.002)
    sides_eff = max(sides, 0.014 if tuck_temples else 0.008)
    mask, top, zf, zb = D.scalp(front=front_eff, nape=nape, sides=sides_eff, notch_ear=tuck_temples)
    off_eff = max(off, 0.0135) if soft_nape else max(off, 0.0165)
    D.garment("headwrap", mask, col, tint=tint, off=off_eff, cover=False, smooth=6 if (soft_nape or tuck_temples) else 5, ratio=0.45, fab=fab, cloth_sim=False, solidify=0.0020)
    hw_p = D.pieces[-1]
    ring = HU.border_rings(len(hw_p.V), hw_p.F, 1)
    edge = (ring == 0)
    zc = 0.5 * (zf + zb)
    if soft_nape and hw_p.src is not None:
        # Smoothly relax Chăm-style headscarf nape & behind-ear border so the drape lies soft and bulge-free
        nape_m = (hw_p.V[:, 2] < zc + 0.015) & (hw_p.V[:, 1] < top - 0.082)
        if nape_m.any():
            adj_hw = [[] for _ in range(len(hw_p.V))]
            for f_h in hw_p.F:
                for a_h, b_h in zip(f_h, f_h[1:] + f_h[:1]):
                    adj_hw[a_h].append(b_h); adj_hw[b_h].append(a_h)
            for _ in range(4):
                V_s = hw_p.V.copy()
                for vi in np.nonzero(nape_m)[0]:
                    if adj_hw[vi]:
                        V_s[vi] = 0.45 * hw_p.V[vi] + 0.55 * hw_p.V[adj_hw[vi]].mean(0)
                hw_p.V[nape_m] = V_s[nape_m]
            r_back = np.clip((zc - hw_p.V[nape_m, 2]) / 0.12, 0.0, 1.0)
            y_drop = np.clip((top - 0.088 - hw_p.V[nape_m, 1]) / 0.06, 0.0, 1.0)
            hw_p.V[nape_m, 2] -= 0.004 * r_back * y_drop
            hw_p.V[nape_m, 1] -= 0.003 * r_back * y_drop
    if tuck_temples:
        # Round & tuck lateral temple flaps / brow corners so front head silhouettes hug the skull smoothly
        sk_v = D.V[D.inbody & (D.headw > 0.5)]
        sk_n = D.N[D.inbody & (D.headw > 0.5)]
        ring2 = HU.border_rings(len(hw_p.V), hw_p.F, 2)
        adj_hw = [[] for _ in range(len(hw_p.V))]
        for f_h in hw_p.F:
            for a_h, b_h in zip(f_h, f_h[1:] + f_h[:1]):
                adj_hw[a_h].append(b_h); adj_hw[b_h].append(a_h)
        t_a = np.arctan2(np.abs(hw_p.V[:, 0]), hw_p.V[:, 2] - zc) / pi
        s_arch = HU.smooth01(np.clip(t_a / 0.58, 0.0, 1.0))
        y_arch = (top - 0.064) + ((top - 0.104) - (top - 0.064)) * s_arch
        for vi in range(len(hw_p.V)):
            if t_a[vi] < 0.72 and hw_p.V[vi, 1] < y_arch[vi]:
                hw_p.V[vi, 1] = y_arch[vi]
            elif t_a[vi] >= 0.72 and hw_p.V[vi, 1] < top - 0.116:
                hw_p.V[vi, 1] = top - 0.116
            j = int(np.argmin(((sk_v - hw_p.V[vi]) ** 2).sum(1)))
            dn = float(((hw_p.V[vi] - sk_v[j]) * sk_n[j]).sum())
            # Taper cap rim closer to skull around brow/temples (eliminate lateral flare)
            rim_k = 1.0 - np.clip((hw_p.V[vi, 1] - (top - 0.105)) / 0.055, 0.0, 1.0)
            lat_k = np.clip((abs(sk_n[j, 0]) - 0.45) / 0.50, 0.0, 1.0)
            max_dn = 0.0155 - 0.0045 * rim_k - 0.0035 * lat_k * (0.4 + 0.6 * rim_k)
            if dn > max_dn:
                hw_p.V[vi] -= sk_n[j] * (dn - max_dn)
            elif dn < 0.0080:
                hw_p.V[vi] += sk_n[j] * (0.0080 - dn)
        rim_m = (ring2 <= 2) & (hw_p.V[:, 1] < top - 0.050)
        for _ in range(4):
            V_s = hw_p.V.copy()
            for vi in np.nonzero(rim_m)[0]:
                if adj_hw[vi]:
                    V_s[vi] = 0.45 * hw_p.V[vi] + 0.55 * hw_p.V[adj_hw[vi]].mean(0)
            hw_p.V[rim_m] = V_s[rim_m]
        for vi in np.nonzero(rim_m)[0]:
            j = int(np.argmin(((sk_v - hw_p.V[vi]) ** 2).sum(1)))
            dn = float(((hw_p.V[vi] - sk_v[j]) * sk_n[j]).sum())
            if dn < 0.0080:
                hw_p.V[vi] += sk_n[j] * (0.0080 - dn)
    if edge.any():
        if fold:
            ang_e = np.arctan2(hw_p.V[edge, 0], hw_p.V[edge, 2] - zc)
            pts_e = hw_p.V[edge]
            order = np.argsort(ang_e)
            n_b = 26
            a_grid = np.linspace(-pi, pi, n_b, endpoint=False)
            pts_b = np.column_stack([np.interp(a_grid, ang_e[order], pts_e[order, c], period=2 * pi) for c in range(3)])
            if tuck_temples:
                front_b = pts_b[:, 2] > zc + 0.01
                pts_b[front_b, 1] = np.maximum(pts_b[front_b, 1], top - 0.066)
                ear_b = (np.abs(pts_b[:, 0]) > 0.066) & (pts_b[:, 2] > zb + 0.34 * (zf - zb)) & (pts_b[:, 2] < zb + 0.70 * (zf - zb))
                pts_b[ear_b, 1] = np.maximum(pts_b[ear_b, 1], top - 0.104)
            else:
                front_b = pts_b[:, 2] > zc + 0.01
                pts_b[front_b, 1] = np.maximum(pts_b[front_b, 1], top - 0.070)
                ear_b = (np.abs(pts_b[:, 0]) > 0.066) & (pts_b[:, 2] > zb + 0.34 * (zf - zb)) & (pts_b[:, 2] < zb + 0.70 * (zf - zb))
                pts_b[ear_b, 1] = np.maximum(pts_b[ear_b, 1], top - 0.112)
            # Keep raw outer radial boundary before smoothing so rear/temple smoothing never pulls cuff inside shell
            ctr_b = np.array([0.0, pts_b[:, 1].mean(), zc])
            r_raw = np.hypot(pts_b[:, 0] - ctr_b[0], pts_b[:, 2] - ctr_b[2])
            for _ in range(8 if soft_nape else (10 if tuck_temples else 7)):
                pts_b = (np.roll(pts_b, 1, 0) + 2 * pts_b + np.roll(pts_b, -1, 0)) / 4
            rad_b = pts_b - ctr_b; rad_b[:, 1] = 0.0
            r_sm = np.maximum(np.linalg.norm(rad_b, axis=1), 1e-6)
            rad_b /= r_sm[:, None]
            if soft_nape:
                r_tgt = np.maximum(r_sm, r_raw)
                pts_b[:, 0] = ctr_b[0] + rad_b[:, 0] * r_tgt
                pts_b[:, 2] = ctr_b[2] + rad_b[:, 2] * r_tgt
            elif tuck_temples:
                # Snap cuff flush onto actual rounded headwrap rim (no floating ear-loops on dao_m/hmong_m)
                for kb in range(len(pts_b)):
                    jb = int(np.argmin(((pts_e - pts_b[kb]) ** 2).sum(1)))
                    pts_b[kb] = pts_e[jb]
                pts_b = (np.roll(pts_b, 1, 0) + 2 * pts_b + np.roll(pts_b, -1, 0)) / 4
                for kb in range(len(pts_b)):
                    jb = int(np.argmin(((pts_e - pts_b[kb]) ** 2).sum(1)))
                    pts_b[kb] = 0.25 * pts_b[kb] + 0.75 * pts_e[jb]
                rad_b = pts_b - ctr_b; rad_b[:, 1] = 0.0
                rad_b /= np.maximum(np.linalg.norm(rad_b, axis=1), 1e-6)[:, None]
            r_out = 0.0008 if soft_nape else (0.0002 if tuck_temples else 0.0030)
            y_lift = 0.0012 if soft_nape else (0.0004 if tuck_temples else 0.0046)
            c_rad = 0.0024 if soft_nape else (0.0022 if tuck_temples else 0.0048)
            pts_b += rad_b * r_out + np.array([0.0, y_lift, 0.0])
            ring_tube(D, pts_b, c_rad, band_col or col, tint=tint, fab=fab, seg=6 if (soft_nape or tuck_temples) else 7, name="headwrap_band")
            D.pieces[-1].W = np.zeros((len(D.pieces[-1].V), HU.NB))
            D.pieces[-1].W[:, HU.BI["head"]] = 1.0


def silver_ring(D, r=0.006):
    ring_tube(D, neck_loop(D, lift=-0.01, out=0.014), r, "#d4d6da", name="necklace")


def _embossed_silver_neckring(D, col="#dce0e6", accent="#b8bec8", tiers=2, pendant=True):
    """Embossed multi-tier silver collar torque (kiềng bạc) with sculpted front clasp medallion & beads."""
    def _smooth_loop(pts):
        out = pts.copy()
        for _ in range(2):
            out = (np.roll(out, 1, 0) + 2.0 * out + np.roll(out, -1, 0)) / 4.0
        return out

    base_pts = _smooth_loop(_snap_on_trunk(D, neck_loop(D, lift=-0.006, out=0.003), offset=0.0034, piece_names=("collar", "top")))
    base_pts = _smooth_loop(base_pts)
    base_pts = _snap_on_trunk(D, base_pts, offset=0.0034, piece_names=("collar", "top"))
    ring_tube(D, base_pts, 0.0038, col, name="necklace")
    if tiers >= 2:
        low_pts = _smooth_loop(_snap_on_trunk(D, neck_loop(D, lift=-0.016, out=0.004), offset=0.0036, piece_names=("collar", "top")))
        ring_tube(D, low_pts, 0.0032, accent, name="necklace")
        pts_ref = low_pts
    else:
        pts_ref = base_pts
    front_i = int(np.argmax(pts_ref[:, 2]))
    pf = pts_ref[front_i]
    # Embossed beaded collar accents & front clasp plaque
    for k in range(-2, 3):
        pt = pts_ref[(front_i + k * 2) % len(pts_ref)]
        Vb, Fb = P(sphere(0.0044 if k == 0 else 0.0034, 6, 4), M(*(pt + [0.0, 0.0, 0.0028])))
        D.add_mesh("necklace", Vb, Fb, col, "spine", mat=0, ratio=1.0)
    if pendant:
        pp = _snap_on_trunk(D, [(pf[0], pf[1] - 0.020, pf[2] + 0.02)], offset=0.0078, piece_names=("top",), clamp_z_front=True)[0]
        Vp, Fp = P(cyl(0.0115, 0.0125, 0.0040, 8), M(*pp, pi / 2 - 0.14, 0, 0))
        D.add_mesh("necklace", Vp, Fp, col, "spine", mat=0, ratio=1.0)
        Vi, Fi = P(cyl(0.0065, 0.0065, 0.0028, 6), M(*(pp + [0.0, 0.0, 0.0024]), pi / 2 - 0.14, 0, 0))
        D.add_mesh("necklace", Vi, Fi, accent, "spine", mat=0, ratio=1.0)


def _woven_sash_relief(D, y_mid, cols, piece_names=("belt", "skirt", "apron", "top"), tie_side=1):
    """Raised 3D woven brocade sash trim bands & hanging embroidered tie strip strictly outside waist layers."""
    Vt, Nt = _trunk_pts(D, piece_names)
    sl = Vt[np.abs(Vt[:, 1] - y_mid) < 0.024]
    sn = Nt[np.abs(Vt[:, 1] - y_mid) < 0.024]
    if len(sl) < 8:
        sl = D.V[D.inbody & (D.arm < 0.4) & (np.abs(D.V[:, 1] - y_mid) < 0.024)]
        sn = D.N[D.inbody & (D.arm < 0.4) & (np.abs(D.V[:, 1] - y_mid) < 0.024)]
    cx, cz = 0.0, float(sl[:, 2].mean())
    n_s = 22
    ang = np.arctan2(sl[:, 0] - cx, sl[:, 2] - cz)
    ring_pts = []
    for i in range(n_s):
        a = 2 * pi * i / n_s
        da = np.abs((ang - a + pi) % (2 * pi) - pi)
        near = da < 0.34
        if near.any():
            kb = int(np.argmax(np.hypot(sl[near, 0] - cx, sl[near, 2] - cz)))
            pt, nrm = sl[near][kb], sn[near][kb]
            nrm = nrm / max(np.linalg.norm(nrm), 1e-6)
            ring_pts.append(np.array([pt[0], y_mid, pt[2]]) + nrm * 0.0046)
        else:
            r_m = float(np.hypot(sl[:, 0] - cx, sl[:, 2] - cz).mean()) + 0.0046
            ring_pts.append(np.array([cx + r_m * sin(a), y_mid, cz + r_m * cos(a)]))
    pts = np.array(ring_pts)
    for _ in range(2):
        pts = (np.roll(pts, 1, 0) + 2 * pts + np.roll(pts, -1, 0)) / 4
    n_c = len(cols)
    for ci, col in enumerate(cols):
        y_off = (ci - 0.5 * (n_c - 1)) * 0.0085
        ring_tube(D, pts + [0.0, y_off, 0.0], 0.0040, col, fab="brocade", seg=5, name="sash_trim")
    # Hanging woven sash tie ribbon on side hip
    tie_i = int(np.argmax(pts[:, 0] * tie_side + pts[:, 2] * 0.45))
    p_top = pts[tie_i]
    tie_pts = _snap_on_trunk(D, [
        (p_top[0], p_top[1] - 0.04 * k, p_top[2] + 0.006 * k) for k in range(4)
    ], offset=0.0056, piece_names=piece_names)
    tie_pts[0] = p_top
    Vt_r = [tuple(p + [-0.013, 0.0, 0.0]) for p in tie_pts] + [tuple(p + [0.013, 0.0, 0.0]) for p in tie_pts]
    n_t = len(tie_pts)
    Ft_r = [(k, k + 1, k + n_t + 1, k + n_t) for k in range(n_t - 1)]
    Vt_r, Ft_r = two_sided(Vt_r, Ft_r, back=0.0024)
    D.add_mesh("sash_trim", Vt_r, Ft_r, cols[0], "hips", fab="brocade", ratio=1.0)


def _medical_stethoscope(D, piece_names=("top",)):
    """Clean dual-branch clinical stethoscope draped snugly over collar with brushed metallic chestpiece & ear tip."""
    yc, zc = D.y["neck"] - 0.004, D.neck_z
    over_pieces = tuple(dict.fromkeys(("collar", "lapel", "piping", *piece_names)))
    chest_r = GM.snap_front_over(D, [
        (-0.056, yc - 0.210, zc + 0.15), (-0.062, yc - 0.170, zc + 0.15),
        (-0.064, yc - 0.125, zc + 0.15), (-0.068, yc - 0.090, zc + 0.15),
        (-0.068, yc - 0.058, zc + 0.12),
    ], offset=0.0042, piece_names=over_pieces, z_min=D.neck_z - 0.01)
    neck_arc = _snap_on_trunk(D, [
        (-0.066, yc - 0.025, zc + 0.045), (-0.064, yc + 0.012, zc + 0.005),
        (-0.044, yc + 0.018, zc - 0.055), (0.0, yc + 0.020, zc - 0.072),
        (0.044, yc + 0.018, zc - 0.055), (0.064, yc + 0.012, zc + 0.005),
        (0.066, yc - 0.025, zc + 0.045),
    ], offset=0.0028, piece_names=("collar", "top"))
    chest_l = GM.snap_front_over(D, [
        (0.068, yc - 0.058, zc + 0.12), (0.068, yc - 0.090, zc + 0.15),
        (0.062, yc - 0.125, zc + 0.15), (0.058, yc - 0.155, zc + 0.15),
        (0.052, yc - 0.185, zc + 0.15),
    ], offset=0.0042, piece_names=over_pieces, z_min=D.neck_z - 0.01)
    over_bvh_st = GM._front_bvh(D, over_pieces)
    if over_bvh_st is not None:
        from mathutils import Vector as _Vec
        mz_bell = float(chest_r[0, 2])
        for dx_b in (-0.013, -0.006, 0.0, 0.006, 0.013):
            for dy_b in (-0.013, -0.006, 0.0, 0.006, 0.013):
                hb, _, _, _ = over_bvh_st.ray_cast(_Vec((float(chest_r[0, 0]) + dx_b, float(chest_r[0, 1]) + dy_b, 0.5)), _Vec((0.0, 0.0, -1.0)), 1.0)
                if hb is not None:
                    mz_bell = max(mz_bell, float(hb.z) + 0.0028)
        chest_r[0, 2] = mz_bell
    neck_arc = GM.lift_front_clear(neck_arc, over_bvh_st, min_gap=0.0038, z_min=D.neck_z - 0.006, y_max=yc - 0.008)
    st_pts = np.vstack([chest_r, neck_arc, chest_l])
    V_st, F_st = P(sweep(st_pts.tolist(), 0.0038, 6), M())
    V_st = [tuple(v) for v in GM.lift_front_clear(V_st, over_bvh_st, min_gap=0.0018, z_min=D.neck_z - 0.006, y_max=yc - 0.008)]
    D.add_mesh("stethoscope", V_st, F_st, "#262a30", D.nearest_w(V_st), fab="plastic", ratio=1.0)
    cp = chest_r[0] + np.array([0.0, -0.004, 0.0014])
    M_cp = M(*cp, pi / 2 - 0.10, -0.14, 0.0)
    V_rr, F_rr = P(cyl(0.0165, 0.0165, 0.0030, 10), M_cp)
    D.add_mesh("steth_bell", V_rr, F_rr, "#1f2328", D.nearest_w(V_rr), fab="plastic", ratio=1.0)
    V_cp, F_cp = P(cyl(0.0142, 0.0142, 0.0038, 10), M_cp @ M(0.0, 0.0012, 0.0))
    D.add_mesh("steth_bell", V_cp, F_cp, "#d2d7df", D.nearest_w(V_cp), mat=0, ratio=1.0)
    V_bl, F_bl = P(cyl(0.0060, 0.0085, 0.0040, 8), M_cp @ M(0.0, 0.0032, 0.0))
    D.add_mesh("steth_bell", V_bl, F_bl, "#aeb5bf", D.nearest_w(V_bl), mat=0, ratio=1.0)
    V_ep, F_ep = P(cyl(0.0052, 0.0052, 0.009, 6), M(*chest_l[-1], 0.12, 0.0, 0.0))
    D.add_mesh("steth_tip", V_ep, F_ep, "#c6ccd4", D.nearest_w(V_ep), mat=0, ratio=1.0)


CHARS = []  # (id, body, fn, meta)


GM.bind_helpers(drape=drape, drape_cloth=drape_cloth, skirt=skirt, skirt_w=skirt_w, sandals=sandals, neck_loop=neck_loop)

SECTORS = {
    "safety": "An ninh & Trật tự",
    "health_edu": "Y tế & Giáo dục",
    "office_tech": "Văn phòng & Công nghệ",
    "transport": "Giao thông & Vận tải",
    "food_service": "Ẩm thực & Dịch vụ",
    "trades_env": "Kỹ thuật, Xây dựng & Môi trường",
    "agri_culture_life": "Nông nghiệp, Văn hóa & Đời sống",
}


def char(cid, bid, note, paints, skin=1, hair_style="short", hat=None, props=(), alias=None, role="adult", hair_col=HAIR,
         life=None, face=None, glasses=None, sector=None, label_vi=None, hat_col=None):
    """life: where the living layers place this character (schema of vnkit_d.py's LIFE: regions, where, months, hours,
    weather, group, share; ethnic dress also `people` and `source`), written to chars.json characters[id].life."""
    assert sector in SECTORS, f"{cid}: invalid sector {sector!r}"
    assert label_vi and isinstance(label_vi, str), f"{cid}: label_vi required"
    fid = face or ("face_" + bid if ("face_" + bid) in FACES else next(k for k, v in FACES.items() if v["body"] == bid))
    assert FACES[fid]["body"] == bid, f"{cid}: face {fid} targets {FACES[fid]['body']}, not {bid}"

    def deco(fn):
        CHARS.append((cid, bid, fn, dict(note=note, paints=list(paints), skin=SKINS[skin], hair=hair_style, hair_col=hair_col,
                                         hat=hat, **({"hat_col": hat_col} if hat_col else {}), props=list(props), alias=alias or {}, role=role, body=bid,
                                         face=fid, glasses=glasses, sector=sector, label_vi=label_vi,
                                         life=dict(dict(cls="people", regions=None, months=None, hours=None, weather=None, group=[1, 2]), **(life or {})))))
        return fn
    return deco


def _uniform_top(D, col=W, tint=1, sleeve="short", fab="cotton", tab_col="#b82824", ep_col="#b82824",
                 bar_col="#e4ba3b", crest_col="#e4ba3b", btn_col="#d9b23c", crest=True, nameplate=True):
    """Shared crisp uniformed shirt builder: tucked collar, front placket, collar rank tabs, contoured epaulettes,
    twin chest pockets + buttoned flaps, chest crest/nameplate, and brass buttons."""
    shirt(D, sleeve, tint=tint, tucked=True, neck=-0.010, front_drop=0.0, fab=fab, ratio=0.58)
    collar(D, col=col, tint=tint, h=0.036, fab=fab, style="folded")
    _placket(D, col=col, tint=tint, fab=fab)
    if tab_col:
        for tip_pos, tip_nrm in getattr(D, "_collar_tips", []):
            tn = tip_nrm / max(np.linalg.norm(tip_nrm), 1e-6)
            pc_tab = tip_pos + tn * 0.003 + np.array([0.0, 0.003, 0.004])
            V, F = P(hs_bevel(box(0.020, 0.013, 0.006), 0.0018, 1), M(*pc_tab, 0.25, atan2(tn[0], tn[2]) * 0.55, 0.0))
            D.add_mesh("badge", V, F, tab_col, D.nearest_w(V), ratio=1.0)
            Vp_t, Fp_t = P(sphere(0.0028, 6, 4), M(*(pc_tab + tn * 0.0025 + [0.0, 0.0, 0.0025])))
            D.add_mesh("badge", Vp_t, Fp_t, btn_col, D.nearest_w(Vp_t), mat=0)
    for sx in (1, -1):
        if ep_col:
            ep_c = _snap_on_trunk(D, [(sx * (0.056 + 0.112 * u), D.y["shoulder"] + 0.08 - 0.016 * u, D.neck_z - 0.003)
                                      for u in np.linspace(0.0, 1.0, 5)], offset=0.0042)
            V_e = [p for p_e in ep_c for p in (tuple(p_e + [0, 0, -0.017]), tuple(p_e + [0, 0, 0.017]))]
            F_e = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(len(ep_c) - 1)]
            V_e, F_e = two_sided(V_e, F_e, back=0.0045)
            D.add_mesh("epaulette", V_e, F_e, ep_col, D.nearest_w(V_e), tint=0 if ep_col != W else tint, ratio=1.0)
            # Piped gold/silver trim edges along shoulder board perimeter
            for zs in (-0.017, 0.017):
                V_tr, F_tr = P(sweep([tuple(p_e + [0, 0.002, zs]) for p_e in ep_c], 0.0020, 4), M())
                D.add_mesh("piping", V_tr, F_tr, bar_col, D.nearest_w(V_tr), mat=0, ratio=1.0)
            # Rank chevron bar + dual 5-point star pips on shoulder board
            bar_p = _snap_on_trunk(D, [ep_c[3] + [0, 0.003, 0]], offset=0.0082)[0]
            V_b, F_b = P(hs_bevel(box(0.007, 0.004, 0.030), 0.0012, 1), M(*bar_p, 0, 0, -sx * 0.16))
            D.add_mesh("epaulette_bar", V_b, F_b, bar_col, D.nearest_w(V_b), mat=0, ratio=1.0)
            for iu in (1, 2):
                st_p = _snap_on_trunk(D, [ep_c[iu] + [0, 0.003, 0]], offset=0.0085)[0]
                V_st, F_st = P(cyl(0.0052, 0.0042, 0.0035, 5), M(*st_p, 0, 0, -sx * 0.16))
                D.add_mesh("epaulette_bar", V_st, F_st, bar_col, D.nearest_w(V_st), mat=0, ratio=1.0)
            V_eb, F_eb = P(sphere(0.0045, 6, 4), M(*(ep_c[0] + [0.0, 0.004, 0.0])))
            D.add_mesh("epaulette_btn", V_eb, F_eb, btn_col, D.nearest_w(V_eb), mat=0)
        py = D.y["neck"] - 0.185
        fl_c = _snap_on_trunk(D, [(sx * (0.050 + 0.032 * u), py + 0.012, D.neck_z + 0.16) for u in (0.0, 1.0, 2.0)], offset=0.0032, clamp_z_front=True)
        fl_b = _snap_on_trunk(D, [(sx * (0.050 + 0.032 * u), py - 0.010, D.neck_z + 0.16) for u in (0.0, 1.0, 2.0)], offset=0.0032, clamp_z_front=True)
        pk_b = _snap_on_trunk(D, [(sx * (0.052 + 0.030 * u), py - 0.068, D.neck_z + 0.16) for u in (0.0, 1.0, 2.0)], offset=0.0022, clamp_z_front=True)
        Vp, Fp = two_sided([tuple(p) for p in fl_c] + [tuple(p) for p in pk_b], [(0, 3, 4, 1), (1, 4, 5, 2)], back=0.0025)
        D.add_mesh("pocket", Vp, Fp, col, D.nearest_w(Vp), tint=tint, fab=fab, ratio=1.0)
        Vf, Ff = two_sided([tuple(p + [0, 0, 0.002]) for p in fl_c] + [tuple(p + [0, -0.004 if ui == 1 else 0.0, 0.0025]) for ui, p in enumerate(fl_b)],
                           [(0, 3, 4, 1), (1, 4, 5, 2)], back=0.003)
        D.add_mesh("pocket_flap", Vf, Ff, col, D.nearest_w(Vf), tint=tint, fab=fab, ratio=1.0)
        V_pb, F_pb = P(sphere(0.0042, 6, 4), M(*(fl_b[1] + [0.0, 0.004, 0.004])))
        D.add_mesh("pocket_btn", V_pb, F_pb, btn_col, D.nearest_w(V_pb), mat=0)
    by = D.y["neck"] - 0.145
    if nameplate:
        np_p = _snap_on_trunk(D, [(-0.082, by, D.neck_z + 0.16)], offset=0.0045, clamp_z_front=True)[0]
        V, F = P(hs_bevel(box(0.052, 0.017, 0.006), 0.0018, 1), M(*np_p, -0.06, -0.18))
        D.add_mesh("chest_badge", V, F, btn_col, "spine", mat=0)
        M_np = M(*np_p, -0.06, -0.18)
        V_in, F_in = P(box(0.044, 0.0115, 0.0032), M_np @ M(0.0, 0.0, 0.0024))
        D.add_mesh("chest_badge", V_in, F_in, "#1e2430", "spine", mat=0)
        V_br, F_br = P(box(0.032, 0.0032, 0.0022), M_np @ M(0.0, 0.0, 0.0036))
        D.add_mesh("chest_badge", V_br, F_br, btn_col, "spine", mat=0)
    if crest:
        sh_b = _snap_on_trunk(D, [(0.082, by + 0.004, D.neck_z + 0.16)], offset=0.0045, clamp_z_front=True)[0]
        M_cr = M(*sh_b, pi / 2 - 0.06, 0.18, 0)
        V_s, F_s = P(cyl(0.0135, 0.0135, 0.0045, 10), M_cr)
        D.add_mesh("chest_crest", V_s, F_s, crest_col, "spine", mat=0)
        en_col = "#a82026" if crest_col == "#e4ba3b" else "#203864"
        V_e1, F_e1 = P(cyl(0.0095, 0.0095, 0.0040, 8), M_cr @ M(0.0, 0.0018, 0.0))
        D.add_mesh("chest_crest", V_e1, F_e1, en_col, "spine", mat=0)
        V_e2, F_e2 = P(cyl(0.0042, 0.0030, 0.0032, 5), M_cr @ M(0.0, 0.0034, 0.0))
        D.add_mesh("chest_crest", V_e2, F_e2, "#f4ce4c", "spine", mat=0)
    buttons(D, 4, btn_col)


@char("man", "m1", "man: crisp crew-neck tee (paint A), straight chinos (paint B), sneakers", ("#3f7cc0", "#2b2a33"), face="face_m1",
      sector="agri_culture_life", label_vi="Thanh niên phố")
def c_man(D):
    shirt(D, "short", neck=0.03, front_drop=0.04, binding=True)
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=False, side="L")
    GM.trousers_tailored(D, "straight", fab="denim")
    GM.footwear(D, "sneakers", "#2b2e36", "#eceae2")


@char("woman", "f1", "woman: tailored blouse (paint A), straight trousers (paint B), sandals, long hair", ("#d9667a", "#3b4f74"), skin=0, hair_style="long", face="face_f1",
      sector="agri_culture_life", label_vi="Phụ nữ trẻ")
def c_woman(D):
    shirt(D, "short", neck=0.035, front_drop=0.05, binding=True)
    GM.trousers_tailored(D, "straight", fab="cotton")
    sandals(D, style="quai_hau")


@char("aodai", "f1", "áo dài (paint A) with front and back panels on their own bones, white trousers, sandals", ("#c23b4e", "#f7f3ea"), skin=0, hair_style="long", face="face_f5",
      sector="agri_culture_life", label_vi="Phụ nữ mặc áo dài")
def c_aodai(D):
    aodai(D)
    trousers(D, tint=0, col="#f7f3ea", loose=True, off=0.007, flare=0.011, waist=REST["flap_F"].y + 0.02, fab="silk", ratio=0.38, straight_leg=False)
    sandals(D, "#d9c7a8", style="quai_hau")


@char("farmer", "m1", "farmer: áo bà ba (paint A), khăn rằn, rolled calf trousers (paint B), sandals, nón lá", ("#4a4038", "#2a2622"), skin=2, hat="hat_nonla", face="face_m7",
      sector="agri_culture_life", label_vi="Nông dân (Nam)")
def c_farmer(D):
    ao_ba_ba(D)
    GM.trousers_tailored(D, "rolled", loose=True, fab="cotton", ratio=0.40)
    sandals(D)
    khan_ran(D)


@char("vendor", "f2", "street vendor: áo bà ba (paint A), black trousers (paint B), bun, nón lá; plays `vendor` with a shoulder pole", ("#6d8f6a", "#2a2622"), skin=1, hair_style="bun", hat="hat_nonla", face="face_f2",
      sector="food_service", label_vi="Tiểu thương / Bán hàng rong")
def c_vendor(D):
    ao_ba_ba(D)
    trousers(D, loose=True, straight_leg=False)
    sandals(D)


@char("office", "m1", "office worker: tailored long-sleeved collared shirt (paint A) tucked in, tie, belt, straight trousers (paint B), dress shoes", ("#f3f1ec", "#2f3542"), face="face_m1",
      sector="office_tech", label_vi="Nhân viên văn phòng (Nam)")
def c_office(D):
    shirt(D, "long", tucked=True, neck=-0.012, front_drop=0.0, ratio=0.50)
    collar(D, h=0.034)
    _placket(D, col=W, tint=1, fab="cotton")
    buttons(D, 4, "#e6e2d8")
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=False, side="L", pens=True)
    GM.trousers_tailored(D, "straight", fab="wool", ratio=0.42)
    belt(D)
    tie(D)
    GM.footwear(D, "dress", "#221e1b")


@char("worker", "m2", "construction worker: long work shirt (paint A), hi-vis vest, cargo trousers with knee pads (paint B), boots, hard hat", ("#3b5a7a", "#3a3d46"), skin=2, hat="hat_hard", hat_col="#f2c230", face="face_m2",
      sector="trades_env", label_vi="Công nhân xây dựng")
def c_worker(D):
    shirt(D, "long", tucked=True, neck=0.018, front_drop=0.03, smooth=4, ratio=0.45)
    hi_vis(D)
    GM.trousers_tailored(D, "cargo", fab="canvas", ratio=0.34, cargo_pockets=True, knee_pads=True)
    GM.utility_belt(D, belt_col="#2a221c", tool_loops=True, pouches=1)
    GM.footwear(D, "boots", "#3a3029", boot_h=0.095)


@char("elder", "el", "elderly woman: raw silk áo bà ba (paint A), wide trousers (paint B), grey bun, walking stick (prop_cane); stoops through `idle_old`/`walk_old`",
      ("#4a3b4f", "#2e2a28"), skin=1, hair_style="bun", props=["prop_cane"], alias={"idle": "idle_old", "walk": "walk_old", "run": "walk_old", "sprint": "walk_old"},
      role="elderly", hair_col="#b9b6ae", face="face_el", sector="agri_culture_life", label_vi="Bà cụ (Áo bà ba)")
def c_elder(D):
    ao_ba_ba(D, fab="raw_silk")
    trousers(D, loose=True, fab="raw_silk", straight_leg=False)
    sandals(D)


@char("farmer_f", "f1", "farmer (woman): áo bà ba (paint A), khăn rằn, rolled calf trousers (paint B), sandals, nón lá", ("#3d4a5c", "#2a2622"), skin=2, hair_style="bun", hat="hat_nonla", face="face_f1",
      sector="agri_culture_life", label_vi="Nông dân (Nữ)")
def c_farmer_f(D):
    c_farmer(D)


@char("office_f", "f1", "office worker (woman): long-sleeved silk blouse (paint A) tucked in, silk neck scarf, belt, straight wool trousers (paint B), shoes", ("#f1ece4", "#2f3542"), skin=0, hair_style="long", face="face_f5",
      sector="office_tech", label_vi="Nhân viên văn phòng (Nữ)")
def c_office_f(D):
    shirt(D, "long", tucked=True, neck=-0.004, front_drop=0.008, fab="silk")
    collar(D, h=0.032, fab="silk")
    GM.neck_scarf(D, "#b83042")
    GM.trousers_tailored(D, "straight", fab="wool")
    belt(D)
    GM.footwear(D, "dress", "#221e1b")


def poncho(D):
    """áo mưa: a sleek waterproof hooded rain poncho draped past the hips (paint A) without puffy shoulders, plus resting rear hood."""
    hem = D.y["hip"] - 0.14
    mask = D.top(hem, D.y["wrist"] + 0.025, neck=0.0, front_drop=0.0)
    D.garment("poncho", mask, W, tint=1, off=0.016, hem_flare=(D.y["waist"] + 0.04, hem, 0.038), cover=True,
              ratio=0.26, smooth=7, fab="raincoat", cloth_sim=False, solidify=0.0036)
    pn_p = D.pieces[-1]
    if pn_p.src is not None:
        # Trim excess shoulder & upper-arm ballooning while maintaining >=10mm clearance in ride pose
        Vb, Nb = D.V, D.N
        y_sh, y_w = D.y["shoulder"], D.y["waist"]
        upper_arm = (D.arm[pn_p.src] > 0.25) & (pn_p.V[:, 1] > D.y["elbow"] - 0.02)
        upper_sh = (pn_p.V[:, 1] > y_w + 0.08) & (pn_p.V[:, 1] <= y_sh + 0.06)
        trim_m = upper_arm | upper_sh
        for vi in np.nonzero(trim_m)[0]:
            si = int(pn_p.src[vi])
            p, vb, nb = pn_p.V[vi], Vb[si], Nb[si]
            dn = float(((p - vb) * nb).sum())
            tgt = 0.0110 if upper_arm[vi] else 0.0135
            if dn > tgt:
                pn_p.V[vi] = p - nb * (dn - tgt) * 0.72
    collar(D, col=W, tint=1, h=0.042, off=0.008, fab="raincoat", style="mandarin")
    pts_hd = _snap_on_trunk(D, [(-0.080, D.y["neck"] - 0.02, D.neck_z - 0.05),
                                (0.0, D.y["neck"] - 0.072, D.neck_z - 0.110),
                                (0.080, D.y["neck"] - 0.02, D.neck_z - 0.05)], offset=0.015, piece_names=("poncho",))
    Vh, Fh = P(sweep(pts_hd.tolist(), 0.022, 7), M())
    D.add_mesh("hood_back", Vh, Fh, W, D.nearest_w(Vh), tint=1, fab="raincoat", ratio=1.0)


@char("rider", "m2", "motorbike rider in a rain poncho (paint A) over straight trousers (paint B), helmet", ("#3f7cc0", "#3a3d46"), skin=1, hat="hat_helmet", face="face_m2",
      sector="transport", label_vi="Người đi xe máy (Áo mưa)")
def c_rider(D):
    poncho(D)
    GM.trousers_tailored(D, "straight", fab="denim")
    GM.footwear(D, "sneakers", "#23252a", "#dedbd4")


@char("child", "ch", "school child: white collared shirt, navy straight trousers, red scarf, backpack (paint A); own walk, run and `play` (hops)", ("#e05a3a", "#24304f"),
      role="child", alias={"walk": "walk_child", "run": "run_child", "sprint": "run_child"}, face="face_ch",
      sector="health_edu", label_vi="Học sinh tiểu học")
def c_child(D):
    shirt(D, "short", tint=0, col="#f7f5ef", neck=-0.008, front_drop=0.0, ratio=0.45)
    collar(D, col="#f7f5ef", tint=0, h=0.028, fab="cotton", style="folded")
    GM.chest_pockets(D, col="#f7f5ef", tint=0, fab="cotton", flaps=False, side="L")
    GM.trousers_tailored(D, "straight", tint=0, col="#24304f", fab="cotton", ratio=0.38)
    GM.footwear(D, "sneakers", "#252a38", "#e9e6e0")
    red_scarf(D)
    backpack(D)


# --- everyday sets (variety for the crowds) ---------------------------------------------------------------------------
def floral(V):
    """A small flower print as a colour multiplier (bộ đồ bộ): light blossoms on a slightly darker ground."""
    a = np.sin(V[:, 0] * 45 + 1.3) * np.sin(V[:, 1] * 40) * np.sin(V[:, 2] * 45 + 0.7)
    return np.where(a > 0.25, 1.0, np.where(a < -0.45, 0.5, 0.72))


@char("pyjama_f", "f1", "woman in a bộ đồ bộ: matching flower-print short-sleeved top and loose trousers (paint A), flip-flops", ("#d77a8c", "#d77a8c"), skin=1, hair_style="long",
      life=dict(where=["city", "town", "market", "village"], hours=[5, 22], group=[1, 3], share=0.12), face="face_f1",
      sector="agri_culture_life", label_vi="Phụ nữ mặc đồ bộ")
def c_pyjama_f(D):
    shirt(D, "short", neck=0.035, front_drop=0.04)
    D.pieces[-1].C *= floral(D.pieces[-1].V)[:, None]
    trousers(D, tint=1, loose=True, fab="cotton", straight_leg=False)
    D.pieces[-1].C *= floral(D.pieces[-1].V)[:, None]
    sandals(D, "#3d4a5c")


def _face_mask(D, col="#e9e6e0", fab="cotton", earloops=True):
    """Smooth parametric surgical/cloth face mask cleanly tented over nose bridge & cheeks without skin poke-through."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    V = D.V
    face_m = D.inbody & (D.headw > 0.5) & (V[:, 1] > D.y["neck"] + 0.008) & (V[:, 2] > D.neck_z - 0.015)
    f_ids, f_faces = HU._sub(face_m, D.B.body_faces)
    bvh_f = BVHTree.FromPolygons([Vector(v) for v in V[f_ids]], [list(f) for f in f_faces])
    V_f = V[f_ids]
    chin_cand = V_f[(np.abs(V_f[:, 0]) < 0.025) & (V_f[:, 2] > D.neck_z + 0.03)]
    y_chin = float(chin_cand[:, 1].min()) if len(chin_cand) else float(D.y["neck"] + 0.012)
    nose_cand = V_f[(np.abs(V_f[:, 0]) < 0.014) & (V_f[:, 1] > D.y["neck"] + 0.05) & (V_f[:, 1] < D.y["neck"] + 0.14)]
    y_nose = float(nose_cand[int(np.argmax(nose_cand[:, 2])), 1]) if len(nose_cand) else float(D.y["neck"] + 0.085)
    cz = D.neck_z + 0.020
    y_lo = max(D.y["neck"] + 0.012, y_chin + 0.004)
    y_hi_c, y_hi_s = y_nose + 0.025, y_nose + 0.006

    nu, nv = 21, 11
    us, vs = np.linspace(-1.0, 1.0, nu), np.linspace(0.0, 1.0, nv)
    xg, yg, zr = np.zeros((nv, nu)), np.zeros((nv, nu)), np.zeros((nv, nu))
    for iv, v in enumerate(vs):
        ang_max = 0.96 - 0.22 * (1.0 - v) ** 1.5 - 0.08 * (v ** 2.0)
        for iu, u in enumerate(us):
            ang = u * ang_max
            y_top_u = y_hi_s + (y_hi_c - y_hi_s) * float(np.exp(-(u / 0.44) ** 2))
            y_g = (y_lo + 0.020 * (abs(u) ** 1.6)) * (1.0 - v) + y_top_u * v
            dx, dz = sin(ang), cos(ang)
            loc, _, _, _ = bvh_f.ray_cast(Vector((dx * 0.18, y_g, cz + dz * 0.18)), Vector((-dx, 0.0, -dz)).normalized(), 0.22)
            if loc is None:
                loc, _, _, _ = bvh_f.ray_cast(Vector((dx * 0.05, y_g, cz + 0.18)), Vector((0.0, 0.0, -1.0)), 0.25)
            if loc is None:
                loc, _, _, _ = bvh_f.find_nearest(Vector((dx * 0.06, y_g, cz + dz * 0.07)))
            xg[iv, iu], yg[iv, iu], zr[iv, iu] = float(loc.x), float(loc.y), float(loc.z)
    for _ in range(3):
        for arr in (xg, yg, zr):
            arr[:, 1:-1] = 0.25 * arr[:, :-2] + 0.50 * arr[:, 1:-1] + 0.25 * arr[:, 2:]

    xo, yo, zo = xg.copy(), yg.copy(), np.zeros_like(zr)
    mid_u = nu // 2
    for iv, v in enumerate(vs):
        tz = zr[iv] + 0.0080 + 0.0028 * sin(pi * v) + 0.0014 * np.exp(-(us / 0.35) ** 2)
        te = tz.copy()
        for side_idx in (range(mid_u, nu), range(mid_u, -1, -1)):
            pts_2d = [(abs(xg[iv, k]), tz[k], k) for k in side_idx]
            hull = []
            for p_2d in pts_2d:
                while len(hull) >= 2 and (hull[-1][0] - hull[-2][0]) * (p_2d[1] - hull[-2][1]) - (hull[-1][1] - hull[-2][1]) * (p_2d[0] - hull[-2][0]) >= 0:
                    hull.pop()
                hull.append(p_2d)
            hx, hz = [p_2d[0] for p_2d in hull], [p_2d[1] for p_2d in hull]
            for px_a, pz_o, k in pts_2d:
                wh = max(0.0, 1.0 - max(0.0, abs(us[k]) - 0.62) / 0.38)
                te[k] = max(pz_o, pz_o * (1.0 - wh) + float(np.interp(px_a, hx, hz)) * wh)
        te += 0.0011 * sin(v * 6.0 * pi) * sin(pi * v) * np.exp(-(us / 0.62) ** 2)
        for iu, u in enumerate(us):
            pt = np.array([xg[iv, iu], yg[iv, iu], te[iu]])
            rad = np.array([pt[0], 0.0, pt[2] - cz])
            rn = float(np.linalg.norm(rad))
            if rn > 1e-4:
                pt += (rad / rn) * (0.0045 * (abs(u) ** 1.2))
            loc_c, nrm_c, _, dist_c = bvh_f.find_nearest(Vector(pt))
            if loc_c is not None and dist_c < 0.0080:
                nv_c = np.array([nrm_c.x, nrm_c.y, nrm_c.z])
                nl = float(np.linalg.norm(nv_c))
                if nl > 1e-6:
                    nv_c /= nl
                    lc = np.array([loc_c.x, loc_c.y, loc_c.z])
                    if float(np.dot(pt - lc, nv_c)) < 0.0080:
                        pt = lc + nv_c * 0.0084
            xo[iv, iu], yo[iv, iu], zo[iv, iu] = pt[0], pt[1], pt[2]

    base_c = np.array(HU.hexc(col), dtype=float)
    V_m, F_m, cols_m = [], [], []
    for iv in range(nv):
        for iu in range(nu):
            V_m.append([xo[iv, iu], yo[iv, iu], zo[iv, iu]])
            pleat_sh = 1.0 - 0.05 * max(0.0, -sin(vs[iv] * 6.0 * pi)) * float(np.exp(-(us[iu] / 0.65) ** 2))
            edge_sh = 0.94 if (iv in (0, nv - 1) or iu in (0, nu - 1)) else 1.0
            cols_m.append((base_c * pleat_sh * edge_sh).clip(0.0, 1.0))
    for iv in range(nv - 1):
        for iu in range(nu - 1):
            a = iv * nu + iu
            F_m.append((a, a + 1, a + nu + 1, a + nu))
    V_arr = np.array(V_m, dtype=float)
    D.add_mesh("mask", V_arr, F_m, col, "head", colors=cols_m, fab=fab, ratio=1.0)
    if earloops:
        ears = V[D.B.body][D.B.ears[D.B.body] > 0.3]
        for sx in (1, -1):
            iu_c = nu - 1 if sx > 0 else 0
            p_top = V_arr[(nv - 2) * nu + iu_c]
            p_bot = V_arr[1 * nu + iu_c]
            es = ears[sx * ears[:, 0] > 0.0]
            if len(es):
                ex_in = sx * (float(np.abs(es[:, 0]).min()) + 0.005)
                ey0, ey1 = float(es[:, 1].min()), float(es[:, 1].max())
                ey_hi = ey0 + 0.58 * (ey1 - ey0)
                ey_lo = ey0 + 0.16 * (ey1 - ey0)
                ez_bk = float(es[:, 2].min()) - 0.001
                ez_fr = float(es[:, 2].max()) - 0.005
                loop_pts = [
                    tuple(p_top + np.array([-sx * 0.001, 0.0, -0.001])),
                    (0.45 * p_top[0] + 0.55 * ex_in, 0.45 * p_top[1] + 0.55 * ey_hi, 0.45 * p_top[2] + 0.55 * ez_fr),
                    (ex_in, ey_hi, ez_fr),
                    (ex_in - sx * 0.001, 0.5 * (ey_hi + ey_lo), ez_bk),
                    (ex_in, ey_lo, ez_fr - 0.002),
                    (0.45 * p_bot[0] + 0.55 * ex_in, 0.45 * p_bot[1] + 0.55 * ey_lo, 0.45 * p_bot[2] + 0.55 * (ez_fr - 0.002)),
                    tuple(p_bot + np.array([-sx * 0.001, 0.0, -0.001])),
                ]
                Vl, Fl = P(sweep(loop_pts, 0.0013, 5), M())
                D.add_mesh("mask", Vl, Fl, "#dcd9d2", "head", fab=fab, ratio=1.0)


@char("sunjacket_f", "f1", "woman in an áo chống nắng: long-sleeved hooded sun jacket (paint A), 3/4 scooter helmet, cloth face mask, wrap skirt to the ankle (paint B), sandals",
      ("#e7a9b8", "#4b5a78"), skin=1, hair_style="ponytail", hat="hat_helmet_34",
      life=dict(where=["city", "town", "highway", "market"], hours=[7, 17], weather="dry", group=[1, 2], share=0.12), face="face_f1",
      sector="transport", label_vi="Phụ nữ mặc áo chống nắng")
def c_sunjacket_f(D):
    shirt(D, "long", hem=D.y["hip"] - 0.06, neck=-0.004, front_drop=0.002, off=0.016, smooth=6)
    collar(D, col=W, tint=1, h=0.042, off=0.010, fab="cotton", style="mandarin")
    pts_hd = _snap_on_trunk(D, [(-0.058, D.y["neck"] - 0.032, D.neck_z - 0.068),
                                (0.0, D.y["neck"] - 0.068, D.neck_z - 0.105),
                                (0.058, D.y["neck"] - 0.032, D.neck_z - 0.068)], offset=0.014, piece_names=("top",))
    Vh, Fh = P(sweep(pts_hd.tolist(), 0.016, 7), M())
    D.add_mesh("hood_back", Vh, Fh, W, D.nearest_w(Vh), tint=1, fab="cotton", ratio=1.0)
    trousers(D, loose=True, straight_leg=False)
    skirt(D, D.y["waist"] - 0.01, ANKLE + 0.09, tint=2, off=0.022, flare=0.048)
    _face_mask(D, col="#e9e6e0", fab="cotton", earloops=True)
    sandals(D)


@char("shorts_m", "m1", "man in a T-shirt (paint A) and tailored knee-length shorts (paint B), sandals", ("#e4a33a", "#4a5a6a"), skin=2,
      life=dict(where=["city", "town", "village", "coast", "market"], months=[4, 5, 6, 7, 8, 9, 10], weather="dry", group=[1, 3], share=0.15), face="face_m7",
      sector="agri_culture_life", label_vi="Nam mặc đồ thường ngày")
def c_shorts_m(D):
    shirt(D, "short", neck=0.03, front_drop=0.04, binding=True)
    GM.trousers_tailored(D, "shorts", fab="khaki")
    sandals(D, "#2b2a33", style="quai_hau")


@char("elder_m", "el_m", "older man: linen short-sleeved shirt (paint A) with buttons, straight trousers (paint B), cap, sandals", ("#f2f0ea", "#3a3631"), skin=2, hat="hat_cap",
      hair_col="#9c978f", life=dict(where=["city", "town", "village", "market"], hours=[5, 20], group=[1, 3], share=0.1), face="face_el_m",
      sector="agri_culture_life", label_vi="Ông cụ")
def c_elder_m(D):
    shirt(D, "short", neck=0.0, front_drop=0.03, fab="linen")
    collar(D, h=0.03, fab="linen")
    _placket(D, col=W, tint=1, fab="linen")
    buttons(D, 4, "#dcd6c8")
    GM.chest_pockets(D, col=W, tint=1, fab="linen", flaps=True, side="both")
    GM.trousers_tailored(D, "straight", fab="linen")
    sandals(D)


def quilt(V):
    """Horizontal quilting of a padded jacket: darker stitch lines every ~7 cm."""
    return np.where(np.abs(np.sin(V[:, 1] * 45)) < 0.3, 0.6, 1.0)


@char("winter_m", "m1", "man in a padded winter jacket (paint A, quilted) with a stand collar, straight trousers (paint B), shoes", ("#2f4a3a", "#2b2a33"), skin=1,
      life=dict(regions=["red_river", "north_mountains"], where=["city", "town", "village", "market", "highland"], months=[11, 12, 1, 2, 3], weather="cold", group=[1, 3], share=0.3), face="face_m1",
      sector="agri_culture_life", label_vi="Người mặc áo khoác phao")
def c_winter_m(D):
    shirt(D, "long", hem=D.y["hip"] - 0.04, neck=0.0, front_drop=0.0, off=0.030, smooth=14, fab="plastic")
    D.pieces[-1].C *= quilt(D.pieces[-1].V)[:, None]
    collar(D, col=W, tint=1, h=0.052, off=0.014, style="mandarin")
    z_pts = _snap_on_trunk(D, [(0.0, D.y["neck"] - 0.038 - k * 0.062, D.neck_z + 0.15) for k in range(7)], offset=0.0040, clamp_z_front=True)
    V_z, F_z = P(sweep(z_pts.tolist(), 0.0055, 5), M())
    D.add_mesh("zipper", V_z, F_z, "#202328", D.nearest_w(V_z), fab="plastic", ratio=1.0)
    GM.zipper_pull(D, z_pts[0])
    for sx in (1, -1):
        pk_p = _snap_on_trunk(D, [(sx * 0.095, D.y["waist"] + 0.025, D.neck_z + 0.16)], offset=0.0042, piece_names=("top",), clamp_z_front=True)[0]
        V_pf, F_pf = P(hs_bevel(box(0.060, 0.018, 0.010), 0.0020, 1), M(*pk_p, 0, sx * 0.18, sx * -0.18))
        D.add_mesh("pocket_flap", V_pf, F_pf, W, D.nearest_w(V_pf), tint=1, fab="plastic", ratio=1.0)
        V_pb, F_pb = P(sphere(0.0038, 6, 4), M(*(pk_p + [0.0, -0.002, 0.006])))
        D.add_mesh("pocket_btn", V_pb, F_pb, "#b8bec6", "spine", mat=0)
    GM.sleeve_cuff(D, col="#1f2328", tint=0, fab="cotton", y_cuff=D.y["wrist"] + 0.032, h=0.028, out=0.0035)
    GM.wristwatch(D, side="L", band_col="#23252a", case_col="#c6cad0", dial_col="#eef0f2")
    GM.trousers_tailored(D, "straight", fab="denim")
    GM.footwear(D, "sneakers", "#23252a", "#dfdcd4")


# --- ethnic minority everyday / market-day dress (only what CHARS.md "Ethnic dress references" sources describe) -----
INDIGO, NAVY_BLACK, SILVER = "#262c48", "#1b1c26", "#d4d6da"
NM = dict(regions=["north_mountains"], where=["village", "market", "highland", "field"], hours=[5, 19], group=[1, 3])


@char("hmong_f", "f1", "H'Mông Hoa woman (Bắc Hà): indigo jacket with embroidered sleeve bands, pleated calf-length skirt with batik and embroidered bands, front apron, red belt, embroidered headcloth, black leg wraps, silver neck ring",
      ("#ffffff", "#ffffff"), skin=1, hair_style="bun",
      life=dict(NM, share=0.3, people="H'Mông Hoa", source=["https://vietnamnet.vn/en/young-mong-stylist-reconstructs-ethnic-costume-2160973.html",
                                                            "https://vietnamtourism.com/vi/van-hoa-h-mong-tai-viet-nam-cho-vai-thu-cong-va-homestay-o-v"]), face="face_f1",
      sector="agri_culture_life", label_vi="Phụ nữ H'Mông Hoa")
def c_hmong_f(D):
    shirt(D, "long", tint=0, col=INDIGO, hem=D.y["waist"] - 0.03, neck=0.02, front_drop=0.03, off=0.012)
    for lo, c in ((0.0, "#c8263a"), (0.035, "#2f8a4a"), (0.07, "#e2b623")):
        band(D, c, D.y["wrist"] + 0.04 + lo, D.y["wrist"] + 0.07 + lo, sleeve)
    _embossed_silver_neckring(D, tiers=2, pendant=True)
    trousers(D, tint=0, col=INDIGO, cuff=D.y["knee"] - 0.05)
    D.garment("legwrap", D.bottom(D.y["knee"] - 0.03, ANKLE + 0.04) & (D.leg >= 0.5), "#17171d", off=0.012, ratio=0.25, smooth=6)
    y0, y1 = D.y["waist"] - 0.02, D.y["knee"] - 0.1
    h = y0 - y1
    skirt(D, y0, y1, INDIGO, off=0.026, flare=0.105, pleats=24, rows=22,
          bands=((y1 - 0.01, y1 + 0.08 * h, "#c8263a"), (y1 + 0.1 * h, y1 + 0.2 * h, "#e2b623"), (y1 + 0.22 * h, y1 + 0.38 * h, "#d0558f"), (y1 + 0.4 * h, y1 + 0.46 * h, "#2f8a4a")))
    skirt(D, y0 + 0.01, y1 + 0.04, NAVY_BLACK, off=0.064, flare=0.135, th=(-0.6, 0.6), cols=18, rows=18, name="apron", bands=((y1, y1 + 0.06, "#d0558f"),))
    D.garment("belt", D.bottom(D.y["waist"] + 0.03, D.y["waist"] - 0.05), "#c8263a", off=0.03, cover=False, ratio=0.4, smooth=8)
    _woven_sash_relief(D, D.y["waist"] - 0.01, ("#e2b623", "#d0558f"), piece_names=("belt", "apron", "skirt"), tie_side=-1)
    headwrap(D, "#d0558f", off=0.0155, nape=-0.02, front=-0.016, sides=0.004, fab="brocade", band_col="#c8263a")
    shoes(D, "#17171d")


@char("thai_f", "f1", "Thái woman: snug dark blouse (xửa cóm) with silver buttons at the shoulder, long black tube skirt (xỉn), indigo khăn piêu with embroidered ends, sandals",
      ("#ffffff", "#ffffff"), skin=1, hair_style="bun",
      life=dict(NM, share=0.3, people="Thái", source=["https://baovanhoa.vn/dan-toc-ton-giao/trang-phuc-phu-nu-thai-net-dep-van-hoa-doc-dao-cua-xu-thanh-209757.html",
                                                       "https://en.vietnamplus.vn/thai-ethnic-group-dresses-to-impress-post55974.vnp"]), face="face_f5",
      sector="agri_culture_life", label_vi="Phụ nữ Thái")
def c_thai_f(D):
    shirt(D, "long", tint=0, col=NAVY_BLACK, hem=D.y["waist"] - 0.06, neck=0.01, front_drop=0.02, off=0.006, smooth=4)
    # Snap traditional silver xửa cóm shoulder buttons flush onto the curved upper chest
    Vt_th, Nt_th = _trunk_pts(D, ("top",))
    btn_pts = _snap_on_trunk(D, [(0.042 + 0.020 * k, D.y["neck"] - 0.044 - 0.013 * k, D.neck_z + 0.16) for k in range(4)],
                             offset=0.0012, piece_names=("top",), clamp_z_front=True)
    for bp in btn_pts:
        jt = int(np.argmin(((Vt_th - bp) ** 2).sum(1)))
        nt = Nt_th[jt] / max(float(np.linalg.norm(Nt_th[jt])), 1e-6)
        rx_t = -atan2(float(nt[1]), max(float(nt[2]), 0.25))
        ry_t = atan2(float(nt[0]), max(float(nt[2]), 0.25))
        V, F = P(sphere(0.0068, 6, 4), M(*bp, rx_t, ry_t, 0, 1, 1, 0.42))
        D.add_mesh("button", V, F, SILVER, "spine", mat=0)
    _embossed_silver_neckring(D, tiers=1, pendant=False)
    trousers(D, tint=0, col="#121216", cuff=ANKLE + 0.1)
    skirt(D, D.y["waist"] - 0.02, ANKLE + 0.07, "#121216", off=0.026, flare=0.085)
    _woven_sash_relief(D, D.y["waist"] - 0.01, ("#2f8a4a", "#e2b623"), piece_names=("skirt", "top"), tie_side=1)
    headwrap(D, INDIGO, off=0.0155, nape=-0.015, front=-0.016, sides=0.004, fab="linen", band_col="#2f8a4a")
    zb = D.V[D.inbody & (D.headw > 0.5), 2].min()
    for k, c in enumerate(("#c8263a", "#e2b623", "#2f8a4a")):  # draped embroidered piêu ribbon strips curved snugly down nape
        raw_rib = [
            (-0.036 + 0.036 * k, D.y["neck"] + 0.032 - 0.024 * j, zb - 0.012)
            for j in range(5)
        ]
        sn_rib = GM.snap_on_trunk(D, raw_rib, offset=0.0022, piece_names=("headwrap", "top"), all_pieces=True)
        Vr = [(p[0] - 0.013, p[1], p[2]) for p in sn_rib] + [(p[0] + 0.013, p[1], p[2]) for p in sn_rib]
        Fr = [(j, j + 1, j + 6, j + 5) for j in range(4)]
        Vr, Fr = two_sided(Vr, Fr, back=0.0022)
        D.add_mesh("pieu_end", Vr, Fr, c, D.nearest_w(Vr), fab="brocade", ratio=1.0)
    sandals(D)


@char("dao_f", "f2", "Dao Đỏ woman: red headscarf with tassels, long indigo tunic with a red embroidered collar and placket and red pom-poms, belt, black trousers embroidered on the lower legs, leg wraps",
      ("#ffffff", "#ffffff"), skin=2, hair_style="bun",
      life=dict(NM, share=0.2, people="Dao Đỏ", source=["https://special.nhandan.vn/trang-phuc-truyen-thong-cua-nguoi-Dao-Do/index.html",
                                                         "https://vnexpress.net/ve-ruc-ro-cua-trang-phuc-phu-nu-dao-do-2932135.html"]), face="face_f6",
      sector="agri_culture_life", label_vi="Phụ nữ Dao Đỏ")
def c_dao_f(D):
    shirt(D, "long", tint=0, col=NAVY_BLACK, hem=D.y["hip"] - 0.06, neck=0.02, front_drop=0.04, off=0.014, smooth=8)
    band(D, "#c8263a", D.y["waist"], 9.0, lambda V: (np.abs(V[:, 0]) < 0.03) & (V[:, 2] > D.neck_z))  # placket
    band(D, "#c8263a", D.y["neck"] - 0.08, 9.0, lambda V: (np.abs(V[:, 0]) < 0.12) & (V[:, 2] > D.neck_z))  # collar
    _embossed_silver_neckring(D, tiers=2, pendant=True)
    pm_pts = _snap_on_trunk(D, [(-0.042, D.y["neck"] - 0.095 - 0.055 * k, D.neck_z + 0.16) for k in range(5)],
                            offset=0.008, piece_names=("top",), clamp_z_front=True)
    for pt in pm_pts:
        V, F = P(sphere(0.012, 7, 5), M(*pt))
        D.add_mesh("pompom", V, F, "#e0303a", D.nearest_w(V), fab="wool")
    trousers(D, tint=0, col="#141418")
    for k, c in enumerate(("#c8263a", "#e2b623", "#f0ede4", "#c8263a")):
        band(D, c, ANKLE + 0.06 + 0.03 * k, ANKLE + 0.085 + 0.03 * k)
    skirt(D, D.y["waist"] - 0.02, D.y["knee"] - 0.14, NAVY_BLACK, off=0.024, flare=0.05)
    D.garment("belt", D.bottom(D.y["waist"] + 0.02, D.y["waist"] - 0.04), "#c8263a", off=0.03, cover=False, ratio=0.4, smooth=8)
    _woven_sash_relief(D, D.y["waist"] - 0.01, ("#e2b623", "#f0ede4"), piece_names=("belt", "skirt"), tie_side=1)
    headwrap(D, "#d02a2a", off=0.016, nape=-0.02, front=-0.016, sides=0.004, fab="cotton")
    _, top, _, zb = D.scalp()
    V, F = P(sphere(0.046, 10, 8), M(0, top - 0.092, zb - 0.018, 0, 0, 0, 1.15, 0.9, 0.85))  # snug wrap over the bun
    D.add_mesh("headwrap_bun", V, F, "#d02a2a", "head", fab="cotton")
    for k in range(5):
        a = -0.8 + 0.4 * k
        V, F = P(sphere(0.012, 6, 4), M(0.064 * sin(a), top - 0.118, zb - 0.010 + 0.024 * (1 - cos(a))))
        D.add_mesh("tassel", V, F, "#e8343a", "head", fab="wool")
    shoes(D, "#17171d")


@char("ede_f", "f1", "Ê Đê woman: indigo pullover short-sleeved top with red / white / yellow stripe bands at the collar, sleeves and hem, wrapped skirt to the heel with the same bands",
      ("#ffffff", "#ffffff"), skin=2, hair_style="bun",
      life=dict(regions=["highlands"], where=["village", "market", "highland", "field"], hours=[5, 19], group=[1, 3], share=0.3, people="Ê Đê",
                source=["https://vietnam.vnanet.vn/english/tin-tuc/traditional-costumes-of-the-ede-316190.html"]), face="face_f1",
      sector="agri_culture_life", label_vi="Phụ nữ Ê Đê")
def c_ede_f(D):
    hem = D.y["waist"] - 0.05
    shirt(D, "short", tint=0, col=NAVY_BLACK, hem=hem, neck=0.025, front_drop=0.03, off=0.012)
    for lo, c in ((0.0, "#c8263a"), (0.018, "#f0ede4"), (0.036, "#e2b623")):
        band(D, c, hem + lo, hem + lo + 0.016)
        band(D, c, D.y["elbow"] + 0.07 + lo, D.y["elbow"] + 0.086 + lo, sleeve)
    band(D, "#c8263a", D.y["neck"] - 0.06, 9.0, lambda V: np.abs(V[:, 0]) < 0.13)
    _embossed_silver_neckring(D, tiers=1, pendant=True)
    trousers(D, tint=0, col=NAVY_BLACK, cuff=ANKLE + 0.06)
    y1 = ANKLE + 0.03
    skirt(D, D.y["waist"] - 0.01, y1, NAVY_BLACK, off=0.026, flare=0.085,
          bands=((y1 - 0.01, y1 + 0.02, "#c8263a"), (y1 + 0.025, y1 + 0.04, "#f0ede4"), (y1 + 0.045, y1 + 0.06, "#e2b623"), (y1 + 0.3, y1 + 0.32, "#c8263a")))
    _woven_sash_relief(D, D.y["waist"] - 0.015, ("#c8263a", "#f0ede4", "#e2b623"), piece_names=("skirt", "top"), tie_side=-1)
    sandals(D)


# --- M3-A migrated Vietnamese street / craft / temple / ethnic / school archetypes -----------------------------------
@char("vendor_ganh", "f2", "gánh hàng rong vendor: linen áo bà ba (paint A), khăn rằn, black trousers (paint B), nón lá, shoulder pole prop (`prop_ganh`)",
      ("#5f7a58", "#242226"), skin=1, hair_style="bun", hat="hat_nonla", props=["prop_ganh"],
      life=dict(where=["city", "town", "market", "village"], hours=[4, 20], group=[1, 2], share=0.14), face="face_f2",
      sector="food_service", label_vi="Cô bán gánh hàng rong")
def c_vendor_ganh(D):
    ao_ba_ba(D, fab="linen")
    khan_ran(D)
    trousers(D, loose=True, fab="cotton", straight_leg=False)
    sandals(D)


@char("artisan", "m2", "craft artisan (nghệ nhân): linen work shirt (paint A), tailored canvas workshop apron with pocket, straight trousers (paint B), boots",
      ("#7a5c44", "#2b2a30"), skin=2, hair_style="side_part",
      life=dict(where=["village", "town", "market", "city"], hours=[6, 20], group=[1, 2], share=0.08), face="face_m6",
      sector="trades_env", label_vi="Nghệ nhân thủ công")
def c_artisan(D):
    shirt(D, "short", neck=0.02, front_drop=0.04, fab="linen")
    collar(D, h=0.028, fab="linen")
    GM.trousers_tailored(D, "straight", fab="denim")
    GM.apron_tailored(D, "#4b3828", fab="canvas", tint=0)
    GM.footwear(D, "dress", "#2e241d")


@char("monk", "m1", "Buddhist monk (sư thầy): shaved head, brown/ochre linen áo tràng tunic (paint A) and long robe skirt (paint B), sandals",
      ("#7a5534", "#5c3f26"), skin=1, hair_style="shaved",
      life=dict(where=["city", "town", "village"], hours=[5, 19], group=[1, 2], share=0.06), face="face_m1",
      sector="agri_culture_life", label_vi="Sư thầy")
def c_monk(D):
    hem = D.y["hip"] - 0.02  # (one ankle-length gown: below the hips it is the skirt, a body shell would follow each leg)
    shirt(D, "long", tint=1, col=W, hem=hem, neck=0.005, front_drop=0.03, off=0.034,
          hem_flare=(D.y["shoulder"] - 0.10, hem, 0.030), smooth=14, fab="linen", ratio=0.90)
    collar(D, col=W, tint=1, h=0.032, off=0.010, fab="linen", style="mandarin")
    skirt(D, D.y["waist"] - 0.02, ANKLE + 0.05, W, tint=1, off=0.022, flare=0.075, rows=18, fab="linen")
    trousers(D, tint=2, loose=False, off=0.0055, fab="linen", straight_leg=False)
    sandals(D, "#4a3828")


@char("monk_khmer", "m1", "Khmer Theravada monk (sư Khmer): shaved head, saffron raw-silk draped robe (paint A) and wrap (paint B), sandals",
      ("#d97f1e", "#b56114"), skin=2, hair_style="shaved",
      life=dict(regions=["mekong"], where=["village", "town", "city"], hours=[5, 19], group=[1, 3], share=0.08), face="face_m7",
      sector="agri_culture_life", label_vi="Sư Khmer")
def c_monk_khmer(D):
    shirt(D, "none", tint=1, col=W, hem=D.y["waist"] - 0.06, neck=0.01, front_drop=0.03, off=0.020, smooth=10, fab="raw_silk")
    sash_m = D.top(D.y["waist"] - 0.03, 9.0, 0.01, 0.03) & (D.arm < 0.28) & (D.V[:, 1] < D.y["shoulder"] + 0.012) & ((D.V[:, 0] > -0.04) | (D.V[:, 1] < D.y["waist"] + 0.13))
    D.garment("sash", sash_m, W, tint=2, off=0.024, cover=False, ratio=0.35, smooth=8, fab="raw_silk")
    sp_k = D.pieces[-1]
    sr_k = HU.border_rings(len(sp_k.V), sp_k.F, 1)
    sb_k = (sr_k == 0)
    if sb_k.any():
        adj_s = [[] for _ in range(len(sp_k.V))]
        for f_ in sp_k.F:
            for a_, b_ in zip(f_, f_[1:] + f_[:1]):
                adj_s[a_].append(b_); adj_s[b_].append(a_)
        for _ in range(4):
            Vn = sp_k.V.copy()
            for vi in np.nonzero(sb_k)[0]:
                nbs = [u for u in adj_s[vi] if sb_k[u]]
                if len(nbs) >= 2:
                    Vn[vi] = 0.5 * sp_k.V[vi] + 0.5 * sp_k.V[nbs].mean(0)
            sp_k.V[sb_k] = Vn[sb_k]
    skirt(D, D.y["waist"] - 0.01, ANKLE + 0.04, W, tint=2, off=0.024, flare=0.04, fab="raw_silk")
    trousers(D, tint=2, loose=True, fab="cotton", straight_leg=False)
    sandals(D, "#4a3828")


@char("tay_f", "f1", "Tày woman: indigo áo chàm tunic (paint A), brocade waist sash (paint B), silver neck ring, headwrap, black trousers, shoes",
      ("#262f4a", "#1e2230"), skin=1, hair_style="bun",
      life=dict(NM, share=0.25, people="Tày", source=["https://vietnam.vnanet.vn/english/tin-tuc/traditional-costume-of-the-tay-people-346032.html"]), face="face_f5",
      sector="agri_culture_life", label_vi="Phụ nữ Tày")
def c_tay_f(D):
    shirt(D, "long", tint=1, col=W, hem=D.y["hip"] - 0.02, neck=0.015, front_drop=0.03, off=0.018, smooth=8, fab="linen")
    skirt(D, D.y["waist"] - 0.01, D.y["knee"] - 0.14, W, tint=1, off=0.020, flare=0.040, fab="linen")  # (the tunic's tails, to mid-calf: they fall over the knees when sitting)
    D.garment("sash", D.bottom(D.y["waist"] + 0.03, D.y["waist"] - 0.04), "#2b426b", tint=2, off=0.026, cover=False, ratio=0.4, smooth=8, fab="brocade")
    silver_ring(D)
    trousers(D, tint=2, loose=True, fab="cotton")
    headwrap(D, INDIGO, off=0.0155, nape=-0.02, front=-0.016, sides=0.004, fab="linen")
    shoes(D, "#17171d")


@char("cham_f", "f1", "Chăm woman: long satin tunic (paint A), diagonal brocade sash (paint B), brocade-trimmed ankle skirt, traditional white headwrap, sandals",
      ("#f4efe4", "#8c2638"), skin=2, hair_style="long",
      life=dict(regions=["central_coast", "mekong"], where=["village", "town", "market"], hours=[5, 19], group=[1, 3], share=0.18, people="Chăm"), face="face_f5",
      sector="agri_culture_life", label_vi="Phụ nữ Chăm")
def c_cham_f(D):
    # Traditional Chăm long cream satin tunic covering waist & upper hips above crotch arch over black brocade ankle skirt
    hem_tunic = D.y["hip"] - 0.06
    shirt(D, "long", tint=1, col=W, hem=hem_tunic, neck=0.02, front_drop=0.03, off=0.016,
          hem_flare=(D.y["waist"], hem_tunic, 0.010), smooth=8, fab="satin")
    _embossed_silver_neckring(D, col="#e0d9c8", accent="#c9a858", tiers=1, pendant=True)
    # Smooth BVH-snapped diagonal brocade Chăm sash over right shoulder to left waist (stays clear of neck edge)
    y_sh, y_ws, zc = D.y["shoulder"] + 0.056, D.y["waist"] - 0.008, D.neck_z
    n_s = 14
    f_pts = [(-0.094 * (1 - k / (n_s - 1)) + 0.136 * (k / (n_s - 1)) - 0.012 * sin(pi * k / (n_s - 1)),
              y_sh * (1 - k / (n_s - 1)) + y_ws * (k / (n_s - 1)),
              zc + (0.04 if k < 2 else 0.16)) for k in range(n_s)]
    b_pts = [(0.136 * (1 - k / (n_s - 1)) - 0.094 * (k / (n_s - 1)) + 0.012 * sin(pi * k / (n_s - 1)),
              y_ws * (1 - k / (n_s - 1)) + y_sh * (k / (n_s - 1)),
              zc - 0.16) for k in range(1, n_s - 1)]
    sf = _snap_on_trunk(D, f_pts, offset=0.0024, piece_names=("top",), clamp_z_front=True)
    sb = _snap_on_trunk(D, b_pts, offset=0.0024, piece_names=("top",))
    s_loop = np.vstack([sf, sb])
    for _ in range(2):
        sm_s = 0.25 * np.roll(s_loop, 1, 0) + 0.50 * s_loop + 0.25 * np.roll(s_loop, -1, 0)
        s_loop = _snap_on_trunk(D, sm_s, offset=0.0024, piece_names=("top",))
    Vt_all, Nt_all = _trunk_pts(D, ("top",))
    s_nrms = np.array([Nt_all[int(np.argmin(((Vt_all - pt) ** 2).sum(1)))] for pt in s_loop], dtype=float)
    s_nrms /= np.maximum(np.linalg.norm(s_nrms, axis=1, keepdims=True), 1e-6)
    s_nrms = 0.25 * np.roll(s_nrms, 1, 0) + 0.50 * s_nrms + 0.25 * np.roll(s_nrms, -1, 0)
    Vs_sh, Fs_sh = GM._build_flat_closed_strap(s_loop, s_nrms, half_w=0.030, z_bot=-0.0004, z_top=0.0024)
    D.add_mesh("sash", Vs_sh, Fs_sh, W, D.nearest_w(Vs_sh), tint=2, fab="cotton", ratio=1.0)
    Vs_tr, Fs_tr = GM._build_flat_closed_strap(s_loop, s_nrms, half_w=0.0072, z_bot=0.0020, z_top=0.0034)
    D.add_mesh("sash_trim", Vs_tr, Fs_tr, "#e2b623", D.nearest_w(Vs_tr), fab="brocade", ratio=1.0)
    # Start inner trousers & black ankle skirt cleanly inside lower tunic hem with matched weights (zero animated idle slit)
    trousers(D, tint=0, col="#1b1c26", waist=hem_tunic - 0.030, cuff=ANKLE + 0.06, off=0.007, fab="cotton")
    y0_sk = hem_tunic + 0.025
    y1 = ANKLE + 0.03
    skirt(D, y0_sk, y1, "#1b1c26", off=0.015, flare=0.032, rows=22, fab="brocade",
          bands=((y1, y1 + 0.04, "#c8263a"), (y1 + 0.045, y1 + 0.08, "#e2b623")))
    sk_p = next((p for p in reversed(D.pieces) if p.name == "skirt"), None)
    top_ch = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    if sk_p is not None and top_ch is not None:
        Vt_ch = top_ch.V[D.arm[top_ch.src] < 0.35] if top_ch.src is not None else top_ch.V
        Wt_ch = top_ch.W[D.arm[top_ch.src] < 0.35] if top_ch.src is not None else top_ch.W
        Nt_ch = HU.vnormals(top_ch.V, top_ch.F)[D.arm[top_ch.src] < 0.35] if top_ch.src is not None else HU.vnormals(top_ch.V, top_ch.F)
        for vi_s in range(len(sk_p.V)):
            vy_s = sk_p.V[vi_s, 1]
            if vy_s >= hem_tunic - 0.022:
                j_ch = int(np.argmin(((Vt_ch - sk_p.V[vi_s]) ** 2).sum(1)))
                d_ch = float(np.dot(sk_p.V[vi_s] - Vt_ch[j_ch], Nt_ch[j_ch]))
                t_in = float(np.clip((vy_s - (hem_tunic - 0.022)) / 0.024, 0.0, 1.0))
                req_in = -0.0065 * t_in
                if d_ch > req_in:
                    sk_p.V[vi_s] -= Nt_ch[j_ch] * (d_ch - req_in)
                # Match top tunic bone weights near overlap seam so idle/walk animations never part layers
                t_w = float(np.clip((vy_s - (hem_tunic - 0.028)) / 0.028, 0.0, 1.0))
                sk_p.W[vi_s] = sk_p.W[vi_s] * (1.0 - t_w) + Wt_ch[j_ch] * t_w
        # Also keep bare thigh/hip skin tucked behind tunic hem overlap
        b_hip = D.inbody & (D.arm < 0.35) & (np.abs(D.V[:, 1] - hem_tunic) < 0.04)
        for bi in np.nonzero(b_hip)[0]:
            j_ch = int(np.argmin(((Vt_ch - D.V[bi]) ** 2).sum(1)))
            d_sk = float(np.dot(D.V[bi] - Vt_ch[j_ch], Nt_ch[j_ch]))
            if d_sk > -0.0095:
                D.V[bi] -= Nt_ch[j_ch] * (d_sk + 0.0095)
    _woven_sash_relief(D, D.y["waist"] - 0.01, ("#8c2638", "#e2b623"), piece_names=("top", "sash"), tie_side=1)
    headwrap(D, "#f2eee6", off=0.0145, nape=-0.010, front=-0.012, sides=0.006, fab="cotton", soft_nape=True)
    sandals(D)


@char("elder_f", "el", "elderly woman (bà cụ): raw silk áo bà ba (paint A), dark silk trousers (paint B), black headwrap, walking stick (`prop_cane`); stoops through `idle_old`/`walk_old`",
      ("#4f382f", "#262322"), skin=1, hair_style="bun", props=["prop_cane"],
      alias={"idle": "idle_old", "walk": "walk_old", "run": "walk_old", "sprint": "walk_old"},
      role="elderly", hair_col="#b9b6ae",
      life=dict(where=["village", "town", "city", "market"], hours=[5, 19], group=[1, 2], share=0.08), face="face_el",
      sector="agri_culture_life", label_vi="Bà cụ (Khăn đóng)")
def c_elder_f(D):
    ao_ba_ba(D, fab="raw_silk")
    trousers(D, loose=True, fab="raw_silk", straight_leg=False)
    headwrap(D, "#1b1a1c", off=0.0165, nape=-0.02, front=0.006, sides=0.006, fab="wool")
    sandals(D)


@char("student_aodai", "f1", "female high-school student: white silk áo dài (paint A) with articulated panels (`flap_F`/`flap_B`), white trousers (paint B), ponytail, sandals",
      ("#f8f6f0", "#f8f6f0"), skin=0, hair_style="ponytail",
      life=dict(where=["city", "town"], months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[6, 18], group=[1, 4], share=0.08), face="face_f1",
      sector="health_edu", label_vi="Nữ sinh áo dài")
def c_student_aodai(D):
    aodai(D)
    trousers(D, tint=2, col=W, loose=True, off=0.007, flare=0.011, waist=REST["flap_F"].y + 0.02, fab="silk", ratio=0.38, straight_leg=False)
    sandals(D, "#d9c7a8", style="quai_hau")


@char("school_boy", "m1", "school boy: crisp white short-sleeved collared shirt (paint A), navy straight trousers (paint B), belt, canvas backpack, sneakers",
      ("#f5f4ee", "#232f4f"), skin=1, hair_style="side_part",
      life=dict(where=["city", "town", "village"], months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[6, 18], group=[1, 4], share=0.08), face="face_m1",
      sector="health_edu", label_vi="Nam sinh")
def c_school_boy(D):
    shirt(D, "short", tint=1, tucked=True, neck=-0.010, front_drop=0.0, fab="cotton", ratio=0.46)
    collar(D, tint=1, h=0.032, style="folded")
    _placket(D, tint=1, fab="cotton")
    buttons(D, 4, "#e6e2d8")
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=False, side="L")
    GM.trousers_tailored(D, "straight", tint=2, fab="cotton", ratio=0.38)
    belt(D, "#231f1c")
    backpack(D)
    GM.footwear(D, "sneakers", "#22242a", "#e6e4de")


@char("xeom_driver", "m2", "ride-hail / xe ôm driver: waterproof windbreaker (paint A), straight denim trousers (paint B), motorbike helmet, sneakers",
      ("#2f8e4a", "#2b2f38"), skin=2, hair_style="short", hat="hat_helmet",
      life=dict(where=["city", "town", "highway", "market"], hours=[5, 23], group=[1, 2], share=0.14), face="face_m2",
      sector="transport", label_vi="Tài xế xe công nghệ")
def c_xeom_driver(D):
    shirt(D, "long", neck=-0.008, front_drop=0.0, off=0.016, smooth=6, fab="raincoat", ratio=0.48)
    collar(D, tint=1, h=0.036, off=0.010, fab="raincoat", style="mandarin")
    band(D, "#1c4a2b", D.y["neck"] - 0.08, 9.0, lambda V: (V[:, 1] > D.y["shoulder"] + 0.01))
    z_pts = _snap_on_trunk(D, [(0.0, D.y["neck"] - 0.038 - k * 0.062, D.neck_z + 0.15) for k in range(7)], offset=0.0038, clamp_z_front=True)
    V_z, F_z = P(sweep(z_pts.tolist(), 0.0055, 5), M())
    D.add_mesh("zipper", V_z, F_z, "#202328", D.nearest_w(V_z), fab="plastic", ratio=1.0)
    GM.zipper_pull(D, z_pts[0])
    ry = D.y["neck"] - 0.135
    r_pts = _snap_on_trunk(D, [(-0.11 + k * 0.0275, ry, D.neck_z + 0.15) for k in range(9)], offset=0.0036, clamp_z_front=True)
    V_r, F_r = P(sweep(r_pts.tolist(), 0.0045, 5), M())
    D.add_mesh("reflective_trim", V_r, F_r, "#dce4ea", D.nearest_w(V_r), fab="plastic", ratio=1.0)
    GM.chest_pockets(D, col=W, tint=1, fab="raincoat", flaps=True, side="both")
    GM.trousers_tailored(D, "straight", fab="denim", ratio=0.38)
    GM.footwear(D, "sneakers", "#23252a", "#dedbd4")


@char("hmong_m", "m1", "H'Mông man: indigo linen jacket (paint A) with embroidered sleeve bands, wide trousers (paint B), red sash, indigo cap, shoes",
      ("#262c48", "#1b1c26"), skin=1, hair_style="short",
      life=dict(NM, share=0.2, people="H'Mông"), face="face_m7",
      sector="agri_culture_life", label_vi="Nam giới H'Mông")
def c_hmong_m(D):
    shirt(D, "long", tint=1, col=W, hem=D.y["waist"] - 0.04, neck=0.02, front_drop=0.03, off=0.014, fab="linen")
    for lo, c in ((0.0, "#c8263a"), (0.035, "#e2b623")):
        band(D, c, D.y["wrist"] + 0.04 + lo, D.y["wrist"] + 0.07 + lo, sleeve)
    D.garment("belt", D.bottom(D.y["waist"] + 0.02, D.y["waist"] - 0.04), "#c8263a", off=0.026, cover=False, ratio=0.4, smooth=8, fab="brocade")
    trousers(D, tint=2, loose=True, fab="linen", straight_leg=False)
    headwrap(D, INDIGO, off=0.015, front=-0.006, nape=0.002, sides=0.016, fab="linen", tuck_temples=True)
    shoes(D, "#17171d")


@char("dao_m", "m2", "Dao man: long dark indigo linen tunic (paint A) with red collar/placket, black trousers (paint B), indigo headwrap, shoes",
      ("#1b1c26", "#1b1c26"), skin=2, hair_style="short",
      life=dict(NM, share=0.15, people="Dao"), face="face_m6",
      sector="agri_culture_life", label_vi="Nam giới Dao")
def c_dao_m(D):
    shirt(D, "long", tint=1, col=W, hem=D.y["hip"] - 0.06, neck=0.02, front_drop=0.04, off=0.016, smooth=8, fab="linen")
    band(D, "#c8263a", D.y["waist"], 9.0, lambda V: (np.abs(V[:, 0]) < 0.03) & (V[:, 2] > D.neck_z))
    band(D, "#c8263a", D.y["neck"] - 0.08, 9.0, lambda V: (np.abs(V[:, 0]) < 0.12) & (V[:, 2] > D.neck_z))
    trousers(D, tint=2, loose=True, fab="linen", straight_leg=False)
    headwrap(D, NAVY_BLACK, off=0.015, front=-0.008, nape=-0.008, sides=0.014, fab="linen", tuck_temples=True)
    shoes(D, "#17171d")


@char("fisherman", "m2", "fisherman: weathered burlap áo bà ba (paint A), rolled calf trousers (paint B), khăn rằn, nón lá, sandals",
      ("#466078", "#2d2a26"), skin=3, hair_style="undercut", hat="hat_nonla",
      life=dict(regions=["central_coast", "mekong", "red_river"], where=["coast", "port", "village"], hours=[4, 19], group=[1, 3], share=0.14), face="face_m6",
      sector="agri_culture_life", label_vi="Ngư dân")
def c_fisherman(D):
    ao_ba_ba(D, fab="burlap")
    GM.trousers_tailored(D, "rolled", loose=True, fab="canvas")
    khan_ran(D)
    sandals(D)


@char("guard", "m1", "security guard (bảo vệ): collared uniform shirt (paint A), epaulettes, duty belt, straight khaki trousers (paint B), navy cap, shoes",
      ("#6e849c", "#263244"), skin=1, hair_style="slick_back", hat="hat_cap", hat_col="#1e2a3c",
      life=dict(where=["city", "town", "port"], hours=[6, 22], group=[1, 2], share=0.06), face="face_m7",
      sector="safety", label_vi="Bảo vệ")
def c_guard(D):
    _uniform_top(D, col=W, tint=1, sleeve="short", fab="cotton", tab_col=None, ep_col="#1e2a3c", bar_col="#d8dde4",
                 crest_col="#d8b23c", btn_col="#d8dde4", crest=True, nameplate=True)
    GM.whistle_cord(D, "#dce2ea", "#c8cfd8")
    GM.trousers_tailored(D, "straight", tint=2, fab="khaki")
    GM.utility_belt(D, baton=True, radio=True)
    GM.footwear(D, "dress", "#1d1e22")


@char("porter", "m2", "dock/market porter (bốc vác): rugged burlap work shirt (paint A), cargo trousers (paint B), khăn rằn, shoulder towel, lumbar support belt, boots",
      ("#5a5248", "#2e2c2a"), skin=2, hair_style="short",
      life=dict(where=["port", "market", "town", "city"], hours=[4, 20], group=[1, 3], share=0.08), face="face_m2",
      sector="trades_env", label_vi="Công nhân bốc vác")
def c_porter(D):
    shirt(D, "short", tint=1, neck=0.03, front_drop=0.04, fab="burlap")
    khan_ran(D)
    GM.shoulder_towel(D, col="#dcd6c8", side=-1, checkered=True)
    GM.trousers_tailored(D, "cargo", tint=2, loose=True, fab="canvas", cargo_pockets=True)
    GM.utility_belt(D, belt_col="#24201c", support_belt=True)
    GM.footwear(D, "boots", "#3a3029", boot_h=0.085)


@char("police", "m1", "urban patrol officer (Công an phường): olive collared uniform shirt, epaulettes, red collar tabs, whistle lanyard, chest badge, duty belt + holster, straight trousers, boots, kepi cap",
      ("#6b7c4f", "#4f5e3a"), skin=1, hair_style="short", hat="hat_police",
      life=dict(where=["city", "town"], hours=[6, 22], share=0.02), face="face_m1",
      sector="safety", label_vi="Công an phường")
def c_police(D):
    _uniform_top(D, col=W, tint=1, sleeve="short", fab="cotton")
    GM.whistle_cord(D)
    GM.trousers_tailored(D, "straight", tint=2, fab="wool", ratio=0.42)
    GM.utility_belt(D, belt_col="#2b2019", buckle_col="#e0b844", holster=True, baton=True, radio=True)
    GM.footwear(D, "boots", "#1b1a1c", boot_h=0.095)


@char("doctor", "m1", "bác sĩ 115: open white medical lab coat (paint A) over teal V-neck scrubs (paint B), notched lapels, stethoscope, clipboard, 115 chest badge, straight trousers, shoes",
      ("#f4f6f8", "#2d5a7b"), skin=1, hair_style="side_part",
      life=dict(where=["city", "town"], hours=[0, 24], group=[1, 2], share=0.04), face="face_m7",
      sector="health_edu", label_vi="Bác sĩ 115")
def c_doctor(D):
    GM.shirt_open(D, inner_col=W, outer_col=W, inner_tint=2, outer_tint=1, outer_fab="cotton",
                  sleeve="long", slit_w=0.042, y_open_bot=D.y["neck"] - 0.145, skirt_len=0.28)
    collar(D, col=W, tint=1, h=0.034, fab="cotton", style="folded")
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=False, side="R", pens=True)
    buttons(D, 3, "#dce2ea", y0=D.y["neck"] - 0.195)
    _medical_stethoscope(D)
    by = D.y["neck"] - 0.155
    bp_pt = _snap_on_trunk(D, [(0.086, by, D.neck_z + 0.16)], offset=0.0046, clamp_z_front=True)[0]
    V_b, F_b = P(GM.bevel(box(0.048, 0.025, 0.0065), 0.0018, 1), M(*bp_pt, -0.06, 0.18))
    D.add_mesh("badge_115", V_b, F_b, "#ffffff", "spine", mat=0, ratio=1.0)
    for w_x, h_y in ((0.022, 0.007), (0.007, 0.020)):
        V_c, F_c = P(box(w_x, h_y, 0.004), M(*(bp_pt + [0.0, 0.0, 0.003]), -0.06, 0.18))
        D.add_mesh("badge_115_cross", V_c, F_c, "#d62828", "spine", mat=0, ratio=1.0)
    GM.hand_clipboard(D)
    GM.trousers_tailored(D, "straight", tint=2, fab="cotton", off=0.0095, ratio=0.40)
    GM.footwear(D, "dress", "#22242a")


# --- 26 new Vietnamese societal professions (total 64 chars) ----------------------------------------------------------
@char("csgt", "m_ath", "Cảnh sát giao thông (CSGT): goldenrod K07 shirt & trousers, red rank tabs & epaulettes, whistle lanyard, reflective green Sam Browne cross-sash, duty belt w/ holster & radio, boots, CSGT kepi",
      ("#c6a456", "#b29046"), skin=1, hair_style="short", hat="hat_csgt",
      life=dict(where=["city", "town", "highway"], hours=[6, 22], share=0.02), face="face_m3",
      sector="safety", label_vi="Cảnh sát giao thông")
def c_csgt(D):
    _uniform_top(D, col=W, tint=1, sleeve="short", fab="cotton")
    GM.whistle_cord(D)
    GM.cross_sash(D, col="#b5ec42", stripe_col="#eef2f5")
    GM.trousers_tailored(D, "straight", tint=2, fab="wool", ratio=0.42)
    GM.utility_belt(D, belt_col="#1e1c1a", buckle_col="#e0b844", holster=True, baton=True, radio=True)
    GM.footwear(D, "boots", "#1b1a1c", boot_h=0.095)


@char("firefighter", "m_ath", "Lính cứu hỏa PCCC: tan-khaki flame-resistant turnout coat & cargo trousers with twin neon-lime & silver reflective bands, dark collar & knee pads, utility belt w/ radio & pouches, boots, fire helmet",
      ("#b89358", "#a8844c"), skin=2, hair_style="short", hat="hat_fire",
      life=dict(where=["city", "town"], hours=[0, 24], share=0.015), face="face_m3",
      sector="safety", label_vi="Lính cứu hỏa PCCC")
def c_firefighter(D):
    shirt(D, "long", tint=1, hem=D.y["hip"] - 0.06, neck=-0.005, front_drop=0.0, off=0.020, smooth=5, fab="canvas", ratio=0.38)
    band(D, "#c9ea2c", D.y["elbow"] + 0.02, D.y["elbow"] + 0.055, sleeve)
    collar(D, col="#1e2228", tint=0, h=0.044, off=0.012, fab="canvas", style="mandarin")
    GM.vest_tailored(D, "#b89358", fab="canvas", tint=1, off=0.024, pockets=2, front_zip=True,
                     stripes=(D.y["waist"] + 0.036, D.y["waist"] + 0.136), stripe_col="#c9ea2c")
    GM.trousers_tailored(D, "cargo", tint=2, fab="canvas", ratio=0.28, cargo_pockets=True, knee_pads=True, knee_col="#16181c",
                         leg_stripes=((D.y["knee"] - 0.14, "#c9ea2c"), (D.y["knee"] - 0.10, "#eef2f5")))
    GM.utility_belt(D, belt_col="#22201e", support_belt=False, radio=True, pouches=2)
    GM.footwear(D, "boots", "#1a1a1c", boot_h=0.115)


@char("soldier", "m_ath", "Bộ đội QĐND: olive drab military jacket & cargo trousers, red-yellow collar tabs & epaulettes, star-buckle belt w/ canteen & pouches, combat boots, pith helmet",
      ("#4d5e3a", "#445433"), skin=2, hair_style="short", hat="hat_military",
      life=dict(where=["town", "village", "highland"], hours=[5, 22], share=0.02), face="face_m3",
      sector="safety", label_vi="Bộ đội")
def c_soldier(D):
    _uniform_top(D, col=W, tint=1, sleeve="long", fab="canvas", tab_col="#c8262a", ep_col="#c8262a", bar_col="#e4ba3b", crest=False, nameplate=False)
    GM.trousers_tailored(D, "cargo", tint=2, fab="canvas", ratio=0.36, cargo_pockets=True)
    GM.utility_belt(D, belt_col="#39432b", buckle_col="#e0b844", star_buckle=True, canteen=True, pouches=2)
    GM.footwear(D, "boots", "#28221c", boot_h=0.105)


@char("militia", "m_slim", "Dân quân tự vệ: navy collared uniform shirt & straight trousers, DQTV shoulder boards, chest crest, duty belt, boots, square-star garrison cap",
      ("#253759", "#1e2d4a"), skin=1, hair_style="short", hat="hat_militia",
      life=dict(where=["city", "town", "village"], hours=[6, 22], share=0.02), face="face_m4",
      sector="safety", label_vi="Dân quân tự vệ")
def c_militia(D):
    _uniform_top(D, col=W, tint=1, sleeve="short", fab="cotton", tab_col="#2a4678", ep_col="#1d2f52", bar_col="#e4ba3b", crest_col="#e4ba3b")
    GM.whistle_cord(D, "#dce2ea", "#d0d6de")
    GM.trousers_tailored(D, "straight", tint=2, fab="cotton")
    GM.utility_belt(D, belt_col="#1e1c1b", pouches=2)
    GM.footwear(D, "boots", "#1d1c1e", boot_h=0.095)


@char("nurse", "f_slim", "Y tá / Điều dưỡng (Thông tư 45): crisp white clinical blouse (paint A) with sky-blue lapel/collar & pocket trim, lanyard, clipboard, sky-blue trousers (paint B), white sneakers, white surgical cap",
      ("#f5f7f9", "#6ba6d0"), skin=0, hair_style="bun", hat="hat_surgical",
      life=dict(where=["city", "town"], hours=[0, 24], group=[1, 2], share=0.04), face="face_f3",
      sector="health_edu", label_vi="Y tá / Điều dưỡng")
def c_nurse(D):
    GM.shirt_open(D, inner_col="#f5f7f9", outer_col=W, inner_tint=0, outer_tint=1, outer_fab="cotton",
                  sleeve="long", slit_w=0.040, y_open_bot=D.y["neck"] - 0.135, lapel_trim="#4e98c8", skirt_len=0.11)
    collar(D, col=W, tint=1, h=0.032, fab="cotton", style="folded")
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=False, side="R", pens=True)
    _medical_stethoscope(D)
    bp_n = _snap_on_trunk(D, [(0.084, D.y["neck"] - 0.155, D.neck_z + 0.16)], offset=0.0046, clamp_z_front=True)[0]
    Vn, Fn = P(GM.bevel(box(0.044, 0.020, 0.0055), 0.0014, 1), M(*bp_n, -0.06, 0.18))
    D.add_mesh("chest_badge", Vn, Fn, "#4e98c8", "spine", mat=0, ratio=1.0)
    Vn2, Fn2 = P(box(0.036, 0.013, 0.0025), M(*(bp_n + [0.0, 0.0, 0.0026]), -0.06, 0.18))
    D.add_mesh("chest_badge", Vn2, Fn2, "#ffffff", "spine", mat=0, ratio=1.0)
    GM.lanyard(D, card_col="#ffffff", strap_col="#235c88", holder_col="#1b4568", accent_col="#4e98c8")
    GM.hand_clipboard(D, "#2b4d6e", "#f4f6f8", "#cfd6de")
    GM.trousers_tailored(D, "straight", tint=2, fab="cotton", ratio=0.38)
    GM.footwear(D, "sneakers", "#f2f4f6", "#e4e6e8")


@char("pharmacist", "f_tall", "Dược sĩ: crisp white open medical coat (paint A) over teal blouse, notched lapels, lanyard, straight trousers (paint B), glasses, dress shoes",
      ("#f6f8fa", "#2b4252"), skin=0, hair_style="ponytail", glasses="prop_glasses_rect",
      life=dict(where=["city", "town"], hours=[7, 21], group=[1, 2], share=0.03), face="face_f4",
      sector="health_edu", label_vi="Dược sĩ")
def c_pharmacist(D):
    GM.shirt_open(D, inner_col="#3a8a8e", outer_col=W, inner_tint=0, outer_tint=1, outer_fab="cotton",
                  sleeve="long", slit_w=0.054, y_open_bot=D.y["neck"] - 0.16, skirt_len=0.22)
    collar(D, col=W, tint=1, h=0.032, fab="cotton", style="folded")
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=False, side="R", pens=True)
    _medical_stethoscope(D)
    bp_ph = _snap_on_trunk(D, [(0.084, D.y["neck"] - 0.155, D.neck_z + 0.16)], offset=0.0046, clamp_z_front=True)[0]
    Vph, Fph = P(GM.bevel(box(0.044, 0.020, 0.0055), 0.0014, 1), M(*bp_ph, -0.06, 0.18))
    D.add_mesh("chest_badge", Vph, Fph, "#2d7a7e", "spine", mat=0, ratio=1.0)
    Vph2, Fph2 = P(box(0.036, 0.013, 0.0025), M(*(bp_ph + [0.0, 0.0, 0.0026]), -0.06, 0.18))
    D.add_mesh("chest_badge", Vph2, Fph2, "#ffffff", "spine", mat=0, ratio=1.0)
    GM.lanyard(D, card_col="#ffffff", strap_col="#2d7a7e", holder_col="#1e595d", accent_col="#3a9d8f")
    GM.trousers_tailored(D, "straight", tint=2, fab="cotton", ratio=0.34)
    GM.footwear(D, "dress", "#262322")


@char("teacher_f", "f1", "Cô giáo: graceful pastel-teal silk áo dài (paint A) with articulated panels, light aqua silk trousers (paint B), sandals, round glasses, lesson folder",
      ("#74b6b2", "#a8d4d2"), skin=0, hair_style="layered_long", glasses="prop_glasses_round",
      life=dict(where=["city", "town", "village"], hours=[6, 18], group=[1, 2], share=0.04), face="face_f5",
      sector="health_edu", label_vi="Cô giáo")
def c_teacher_f(D):
    aodai(D)
    trousers(D, tint=2, col="#f7f3ea", loose=True, off=0.007, flare=0.011, waist=REST["flap_F"].y + 0.02, fab="silk", ratio=0.38, straight_leg=False)
    sandals(D, "#c9b292", style="quai_hau")
    GM.hand_folder(D, "#6e4e34")


@char("teacher_m", "m2", "Thầy giáo: sky-blue collared dress shirt (paint A) tucked in, burgundy tie, belt, straight dark trousers (paint B), glasses, leather folder, dress shoes",
      ("#d2e2f2", "#28303e"), skin=1, hair_style="side_part", glasses="prop_glasses_rect",
      life=dict(where=["city", "town", "village"], hours=[6, 18], group=[1, 2], share=0.04), face="face_m6",
      sector="health_edu", label_vi="Thầy giáo")
def c_teacher_m(D):
    shirt(D, "long", tint=1, tucked=True, neck=-0.012, front_drop=0.0, fab="cotton", ratio=0.50)
    collar(D, col=W, tint=1, h=0.034, fab="cotton")
    _placket(D, col=W, tint=1, fab="cotton")
    buttons(D, 4, "#e6e4de")
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=False, side="L", pens=True)
    tie(D, "#7b262c")
    GM.trousers_tailored(D, "straight", tint=2, fab="wool")
    belt(D)
    GM.hand_folder(D, "#2b2420")
    GM.footwear(D, "dress", "#221e1b")


@char("univ_student", "m_slim", "Sinh viên: open plaid/denim overshirt (paint A) over white tee, lanyard, cargo/straight jeans (paint B), backpack, sneakers, glasses",
      ("#4d6b8e", "#2d384a"), skin=1, hair_style="undercut", glasses="prop_glasses_rect",
      life=dict(where=["city", "town"], hours=[6, 22], group=[1, 4], share=0.08), face="face_m4",
      sector="health_edu", label_vi="Sinh viên")
def c_univ_student(D):
    GM.shirt_open(D, inner_col="#f3f2ee", outer_col=W, inner_tint=0, outer_tint=1, outer_fab="cotton",
                  sleeve="long", slit_w=0.052, neck=0.012, front_drop=0.105)
    GM.lanyard(D, card_col="#ffffff", strap_col="#284c7e", holder_col="#1b355c", accent_col="#e05a3a")
    GM.trousers_tailored(D, "straight", tint=2, fab="denim")
    backpack(D)
    GM.footwear(D, "sneakers", "#242830", "#ecebe4")


@char("businessman", "m_ath", "Doanh nhân: tailored open wool suit blazer (paint A) with notched lapels over crisp shirt & silk tie, straight trousers (paint B), briefcase, dress shoes",
      ("#253042", "#222938"), skin=1, hair_style="slick_back",
      life=dict(where=["city"], hours=[7, 21], group=[1, 2], share=0.06), face="face_m3",
      sector="office_tech", label_vi="Doanh nhân")
def c_businessman(D):
    GM.shirt_open(D, inner_col="#f6f5f0", outer_col=W, inner_tint=0, outer_tint=1, outer_fab="wool",
                  sleeve="long", slit_w=0.045, y_open_bot=D.y["waist"] + 0.085, tie_col="#8c242c")
    collar(D, col=W, tint=1, h=0.036, fab="wool", style="folded")
    GM.trousers_tailored(D, "straight", tint=2, fab="wool", ratio=0.42)
    GM.hand_briefcase(D, "#221d1a")
    GM.footwear(D, "dress", "#1c1917")


@char("engineer", "m1", "Kỹ sư công trường: khaki-tan collared shirt (paint A), bright lime safety vest, dark cargo trousers (paint B), rolled blueprint, boots, white hard hat, glasses",
      ("#c4b698", "#2f352e"), skin=2, hair_style="short", hat="hat_hard", hat_col="#f4f6f8", glasses="prop_glasses_rect",
      life=dict(where=["city", "town", "port"], hours=[6, 19], group=[1, 2], share=0.05), face="face_m7",
      sector="office_tech", label_vi="Kỹ sư công trường")
def c_engineer(D):
    shirt(D, "long", tint=1, tucked=True, neck=-0.008, front_drop=0.0, fab="cotton", ratio=0.46)
    collar(D, col=W, tint=1, h=0.032, fab="cotton")
    GM.vest_tailored(D, "#c6e62e", fab="hivis", tint=0, off=0.022, pockets=4, front_zip=True,
                     stripes=(D.y["waist"] + 0.025, D.y["waist"] + 0.125), stripe_col="#eef2f5")
    GM.trousers_tailored(D, "cargo", tint=2, fab="khaki", ratio=0.36, cargo_pockets=True)
    GM.hand_blueprint(D)
    GM.footwear(D, "boots", "#342a22", boot_h=0.09)


@char("tech_dev", "m_slim", "Lập trình viên: open casual dark overshirt (paint A) over dark tee, badge lanyard, rolled denim trousers (paint B), backpack, sneakers, glasses",
      ("#343c48", "#262b34"), skin=0, hair_style="side_part", glasses="prop_glasses_rect",
      life=dict(where=["city"], hours=[8, 23], group=[1, 3], share=0.06), face="face_m4",
      sector="office_tech", label_vi="Lập trình viên")
def c_tech_dev(D):
    GM.shirt_open(D, inner_col="#23252c", outer_col=W, inner_tint=0, outer_tint=1, outer_fab="cotton",
                  sleeve="rolled", slit_w=0.052, neck=0.012, front_drop=0.105)
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=True, side="both", piece_names=("top",))
    GM.sleeve_cuff(D, col=W, tint=1, fab="cotton", y_cuff=D.y["wrist"] + 0.072, h=0.022, out=0.0036)
    GM.wristwatch(D, side="L", band_col="#1e222a", case_col="#2c323c", dial_col="#18202c", smart=True)
    GM.lanyard(D, card_col="#ffffff", strap_col="#2a689c", holder_col="#1f4e78", accent_col="#38bdf8")
    GM.trousers_tailored(D, "cuffed", tint=2, fab="denim")
    backpack(D)
    GM.footwear(D, "sneakers", "#23262c", "#eae8e2")


@char("bank_staff", "f_slim", "Nhân viên ngân hàng: tailored open waistcoat/blazer (paint A) with gold-piped lapels over crisp blouse, knotted silk scarf, lanyard, straight trousers (paint B), dress shoes",
      ("#283654", "#212c44"), skin=0, hair_style="bun",
      life=dict(where=["city", "town"], hours=[7, 19], group=[1, 2], share=0.04), face="face_f7",
      sector="office_tech", label_vi="Nhân viên ngân hàng")
def c_bank_staff(D):
    GM.shirt_open(D, inner_col="#f7f5f0", outer_col=W, inner_tint=0, outer_tint=1, outer_fab="wool",
                  sleeve="short", slit_w=0.042, y_open_bot=D.y["waist"] + 0.085, tie_col=None, lapel_trim="#e2be4a", waistcoat=True)
    GM.neck_scarf(D, "#c42b38", "#e2be4a")
    GM.lanyard(D, card_col="#ffffff", strap_col="#1e3c78", holder_col="#182b56", accent_col="#e2be4a")
    GM.trousers_tailored(D, "straight", tint=2, fab="wool")
    GM.footwear(D, "dress", "#1d1a1c")


@char("shipper", "m_slim", "Shipper giao hàng: bright courier windbreaker jacket (paint A) with silver reflective stripe, straight trousers (paint B), insulated thermal delivery box, sneakers, 3/4 open-face helmet, sunglasses",
      ("#e85820", "#252932"), skin=2, hair_style="short", hat="hat_helmet_34", glasses="prop_sunglasses",
      life=dict(where=["city", "town", "market"], hours=[6, 22], group=[1, 2], share=0.08), face="face_m4",
      sector="transport", label_vi="Shipper giao hàng")
def c_shipper(D):
    shirt(D, "long", tint=1, neck=-0.008, front_drop=0.0, off=0.016, smooth=6, fab="raincoat", ratio=0.48)
    collar(D, tint=1, h=0.036, off=0.010, fab="raincoat", style="mandarin")
    band(D, "#22252b", D.y["neck"] - 0.08, 9.0, lambda V: (V[:, 1] > D.y["shoulder"] + 0.01))
    z_pts = _snap_on_trunk(D, [(0.0, D.y["neck"] - 0.038 - k * 0.062, D.neck_z + 0.15) for k in range(7)], offset=0.0038, clamp_z_front=True)
    V_z, F_z = P(sweep(z_pts.tolist(), 0.0055, 5), M())
    D.add_mesh("zipper", V_z, F_z, "#202328", D.nearest_w(V_z), fab="plastic", ratio=1.0)
    GM.zipper_pull(D, z_pts[0])
    ry = D.y["neck"] - 0.135
    r_pts = _snap_on_trunk(D, [(-0.11 + k * 0.0275, ry, D.neck_z + 0.15) for k in range(9)], offset=0.0036, clamp_z_front=True)
    V_r, F_r = P(sweep(r_pts.tolist(), 0.0045, 5), M())
    D.add_mesh("reflective_trim", V_r, F_r, "#eef2f5", D.nearest_w(V_r), fab="plastic", ratio=1.0)
    GM.trousers_tailored(D, "straight", tint=2, fab="denim", ratio=0.38)
    GM.delivery_box(D, col="#e85824", trim="#22252b")
    GM.footwear(D, "sneakers", "#23262c", "#eae8e2")


@char("taxi_driver", "m2", "Tài xế taxi: pale-cyan collared dress shirt (paint A) with navy shoulder epaulettes, dark tie & chest badge, belt, straight dark wool trousers (paint B), dress shoes",
      ("#8ec2de", "#252c38"), skin=1, hair_style="slick_back",
      life=dict(where=["city", "town"], hours=[5, 24], group=[1, 2], share=0.05), face="face_m2",
      sector="transport", label_vi="Tài xế taxi")
def c_taxi_driver(D):
    shirt(D, "short", tint=1, tucked=True, neck=-0.012, front_drop=0.0, fab="cotton", ratio=0.50)
    collar(D, col=W, tint=1, h=0.034, fab="cotton")
    _placket(D, col=W, tint=1, fab="cotton")
    buttons(D, 4, "#dce0e5")
    for sx in (1, -1):
        pts_ep = _snap_on_trunk(D, [(sx * (0.068 + 0.024 * k), D.y["shoulder"] + 0.066 - 0.008 * k, D.neck_z + 0.01) for k in range(3)], offset=0.0035, piece_names=("top",))
        V_ep, F_ep = P(sweep(pts_ep.tolist(), 0.0085, 5), M())
        D.add_mesh("epaulette", V_ep, F_ep, "#1e2e4a", D.nearest_w(V_ep), fab="cotton", ratio=1.0)
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=True, side="both", pens=True)
    tie(D, "#1e3050")
    bp_pt = _snap_on_trunk(D, [(0.082, D.y["neck"] - 0.150, D.neck_z + 0.16)], offset=0.0042, clamp_z_front=True)[0]
    V_b, F_b = P(hs_bevel(box(0.048, 0.018, 0.006), 0.0018, 1), M(*bp_pt, -0.06, 0.18))
    D.add_mesh("chest_badge", V_b, F_b, "#2466a8", "spine", mat=0)
    GM.trousers_tailored(D, "straight", tint=2, fab="wool")
    belt(D)
    GM.footwear(D, "dress", "#1d1a18")


@char("cyclo_driver", "el_m", "Bác xích lô: faded chambray buttoned cotton shirt (paint A), khaki shorts (paint B), checkered shoulder towel, sandals, olive-khaki sunhat",
      ("#5a6e82", "#9e8c68"), skin=3, hair_style="short", hair_col="#9c978f", hat="hat_sunhat",
      life=dict(where=["city", "town", "market"], hours=[5, 20], group=[1, 2], share=0.04), face="face_el_m",
      sector="transport", label_vi="Bác xích lô")
def c_cyclo_driver(D):
    shirt(D, "short", tint=1, neck=0.01, front_drop=0.03, fab="cotton")
    collar(D, col=W, tint=1, h=0.028, fab="cotton")
    _placket(D, col=W, tint=1, fab="cotton")
    buttons(D, 4, "#dcd6c8")
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=True, side="L")
    GM.shoulder_towel(D, col="#ebe6dc", checkered=True)
    GM.trousers_tailored(D, "shorts", tint=2, loose=True, fab="khaki")
    sandals(D, "#2b2622")


@char("chef", "m_heavy", "Đầu bếp: double-breasted white chef tunic (paint A) with mandarin collar & crimson chef neckerchief, waist bib apron, dark charcoal checked kitchen trousers (paint B), clogs, chef toque",
      ("#f6f5f2", "#2c2e34"), skin=1, hair_style="short", hat="hat_chef",
      life=dict(where=["city", "town", "market"], hours=[6, 22], group=[1, 2], share=0.03), face="face_m5",
      sector="food_service", label_vi="Đầu bếp")
def c_chef(D):
    shirt(D, "long", tint=1, neck=-0.010, front_drop=0.0, off=0.016, fab="cotton", ratio=0.48)
    collar(D, col=W, tint=1, h=0.034, off=0.008, fab="cotton", style="mandarin")
    ring_tube(D, _snap_on_trunk(D, neck_loop(D, "top", lift=0.002, out=0.004), offset=0.0045, piece_names=("collar", "top")), 0.0065, "#23262e", name="binding")
    GM.neck_scarf(D, "#c42c2a", "#f4f2ec", chef_style=True)
    # Tailored double-breasted chest overlap panel + contrast overlap seam + 2x4 flat chef buttons strictly above waist apron
    ys_db = np.linspace(D.y["neck"] - 0.055, D.y["waist"] + 0.045, 6)
    Vp, Fp = [], []
    for yk in ys_db:
        row = _snap_on_trunk(D, [(-0.056, yk, D.neck_z + 0.16), (0.0, yk, D.neck_z + 0.16), (0.056, yk, D.neck_z + 0.16)],
                             offset=0.0036, piece_names=("top",), clamp_z_front=True)
        Vp.extend([tuple(p) for p in row])
    for k in range(len(ys_db) - 1):
        r0, r1 = k * 3, (k + 1) * 3
        Fp.extend([(r0, r0 + 1, r1 + 1, r1), (r0 + 1, r0 + 2, r1 + 2, r1 + 1)])
    Vp2, Fp2 = two_sided(Vp, Fp, back=0.0025)
    D.add_mesh("placket", Vp2, Fp2, W, D.nearest_w(Vp2), tint=1, fab="cotton", ratio=1.0)
    seam_pts = _snap_on_trunk(D, [(-0.056, yk, D.neck_z + 0.16) for yk in ys_db], offset=0.0044, piece_names=("top",), clamp_z_front=True)
    Vs_db, Fs_db = P(sweep(seam_pts.tolist(), 0.0022, 4), M())
    D.add_mesh("piping", Vs_db, Fs_db, "#c8ccd4", D.nearest_w(Vs_db), fab="cotton", ratio=1.0)
    for sx in (-0.040, 0.040):
        pts = _snap_on_trunk(D, [(sx, D.y["neck"] - 0.092 - 0.046 * k, D.neck_z + 0.16) for k in range(4)], offset=0.0054, clamp_z_front=True)
        for bp in pts:
            Vb, Fb = P(cyl(0.0062, 0.0068, 0.0038, 8), M(*bp, pi / 2 - 0.08, sx * 0.14, 0))
            D.add_mesh("button", Vb, Fb, "#20232a", "spine", mat=0)
    GM.trousers_tailored(D, "checked", tint=2, fab="cotton", ratio=0.38)
    GM.apron_tailored(D, "#ebe8e0", fab="cotton", tint=0, waist_only=True, off=0.032)
    GM.footwear(D, "clogs", "#222428")


@char("barista_waiter", "f_slim", "Nhân viên pha chế / Phục vụ: indigo denim collared shirt (paint A), tan-brown canvas full bib apron with pockets, charcoal trousers (paint B), sneakers, dark cap",
      ("#364e6c", "#282b32"), skin=0, hair_style="ponytail", hat="hat_cap", hat_col="#282b32",
      life=dict(where=["city", "town"], hours=[6, 23], group=[1, 3], share=0.05), face="face_f3",
      sector="food_service", label_vi="Nhân viên pha chế / Phục vụ")
def c_barista_waiter(D):
    shirt(D, "short", tint=1, neck=0.0, front_drop=0.02, fab="denim")
    collar(D, col=W, tint=1, h=0.030, fab="denim")
    GM.apron_tailored(D, "#7a5436", fab="canvas", tint=0)
    GM.trousers_tailored(D, "straight", tint=2, fab="cotton")
    GM.footwear(D, "sneakers", "#23252a", "#eae8e2")


@char("barber_salon", "m_ath", "Thợ cắt tóc: fitted black salon tee (paint A), waist apron with scissor holster belt, straight dark jeans (paint B), sneakers",
      ("#22242a", "#262a34"), skin=1, hair_style="undercut",
      life=dict(where=["city", "town"], hours=[8, 22], group=[1, 2], share=0.03), face="face_m3",
      sector="food_service", label_vi="Thợ cắt tóc")
def c_barber_salon(D):
    shirt(D, "short", tint=1, tucked=True, neck=0.026, front_drop=0.03, fab="cotton", binding=True)
    GM.trousers_tailored(D, "straight", tint=2, fab="denim")
    GM.apron_tailored(D, "#2b231e", fab="leather", tint=0, waist_only=True)
    GM.utility_belt(D, belt_col="#231c18", barber_holster=True)
    GM.footwear(D, "sneakers", "#1e2024", "#e4e2da")


@char("tour_guide", "f_tall", "Hướng dẫn viên du lịch: polo shirt (paint A), multi-pocket khaki guide vest, lanyard pass, crossbody satchel, straight trousers (paint B), sneakers, sunhat, sunglasses",
      ("#e68c2e", "#4b453a"), skin=1, hair_style="wavy_mid", hat="hat_sunhat", glasses="prop_sunglasses",
      life=dict(where=["city", "town", "coast"], hours=[7, 20], group=[1, 3], share=0.04), face="face_f4",
      sector="food_service", label_vi="Hướng dẫn viên du lịch")
def c_tour_guide(D):
    shirt(D, "short", tint=1, tucked=True, neck=-0.005, front_drop=0.02, fab="cotton", ratio=0.45)
    collar(D, col=W, tint=1, h=0.028, fab="cotton")
    GM.vest_tailored(D, "#c8b48c", fab="khaki", tint=0, off=0.022, pockets=4, front_zip=True)
    GM.lanyard(D, card_col="#ffffff", strap_col="#d63a28")
    GM.trousers_tailored(D, "straight", tint=2, fab="khaki", ratio=0.36)
    GM.satchel_bag(D, "#5c4632", side=1)
    GM.footwear(D, "sneakers", "#f2f0ea", "#d8d6ce")


@char("mechanic", "m_heavy", "Thợ sửa xe / Cơ khí: oil-weathered navy work jacket (paint A) over grey tee, cargo trousers with knee pads (paint B), tool belt + wiping rag, boots, cap",
      ("#2e3e56", "#2a303c"), skin=2, hair_style="short", hat="hat_cap",
      life=dict(where=["city", "town", "highway"], hours=[7, 21], group=[1, 2], share=0.04), face="face_m8",
      sector="trades_env", label_vi="Thợ sửa xe / Cơ khí")
def c_mechanic(D):
    GM.shirt_open(D, inner_col="#7c828a", outer_col=W, inner_tint=0, outer_tint=1, outer_fab="canvas",
                  sleeve="long", slit_w=0.045, neck=0.010, front_drop=0.095)
    collar(D, col=W, tint=1, h=0.032, fab="canvas", style="folded")
    GM.chest_pockets(D, col=W, tint=1, fab="canvas", flaps=True, side="both")
    GM.trousers_tailored(D, "cargo", tint=2, fab="canvas", ratio=0.34, cargo_pockets=True, knee_pads=True, knee_col="#1e2024")
    GM.utility_belt(D, belt_col="#2b221c", tool_loops=True, rag=True, pouches=1)
    GM.footwear(D, "boots", "#28221e", boot_h=0.095)


@char("electrician", "m2", "Thợ điện lực (EVN): bright EVN orange uniform shirt & trousers (paint A / B) with wide silver reflective chest, arm & leg bands, tool pouch belt, insulated boots, white hard hat",
      ("#eb6b1c", "#eb6b1c"), skin=2, hair_style="short", hat="hat_hard", hat_col="#f4f6f8",
      life=dict(where=["city", "town", "highway"], hours=[7, 19], group=[1, 2], share=0.03), face="face_m6",
      sector="trades_env", label_vi="Thợ điện lực (EVN)")
def c_electrician(D):
    shirt(D, "long", tint=1, tucked=True, neck=-0.008, front_drop=0.0, fab="canvas", ratio=0.46)
    band(D, "#e8eef3", D.y["elbow"] + 0.04, D.y["elbow"] + 0.075, sleeve)
    collar(D, col=W, tint=1, h=0.032, fab="canvas")
    _placket(D, col=W, tint=1, fab="canvas")
    GM.chest_pockets(D, col=W, tint=1, fab="canvas", flaps=True, side="both")
    ry = D.y["neck"] - 0.132
    n_seg = 28
    tr_p = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    if tr_p is not None:
        Vt_e = tr_p.V[D.arm[tr_p.src] < 0.34] if tr_p.src is not None else tr_p.V
        Nt_e = HU.vnormals(tr_p.V, tr_p.F)[D.arm[tr_p.src] < 0.34] if tr_p.src is not None else HU.vnormals(tr_p.V, tr_p.F)
        sl_m = np.abs(Vt_e[:, 1] - ry) < 0.032
        sl, sn = Vt_e[sl_m], Nt_e[sl_m]
        if len(sl) >= 6:
            cx_e, cz_e = float(sl[:, 0].mean()), float(sl[:, 2].mean())
            ang_e = np.arctan2(sl[:, 0] - cx_e, sl[:, 2] - cz_e)
            top_pts, bot_pts = [], []
            for k_e in range(n_seg):
                a_e = 2 * pi * k_e / n_seg
                near_e = np.abs((ang_e - a_e + pi) % (2 * pi) - pi) < 0.26
                if near_e.any():
                    kb = int(np.argmax(np.hypot(sl[near_e, 0] - cx_e, sl[near_e, 2] - cz_e)))
                    pt, nrm = sl[near_e][kb], sn[near_e][kb]
                    nrm = nrm / max(np.linalg.norm(nrm), 1e-6)
                    surf = np.array([pt[0], ry, pt[2]]) + nrm * 0.0040
                else:
                    rad_e = float(np.hypot(sl[:, 0] - cx_e, sl[:, 2] - cz_e).mean()) + 0.0040
                    surf = np.array([cx_e + rad_e * sin(a_e), ry, cz_e + rad_e * cos(a_e)])
                top_pts.append(surf + [0.0, 0.014, 0.0])
                bot_pts.append(surf - [0.0, 0.014, 0.0])
            top_pts, bot_pts = np.array(top_pts), np.array(bot_pts)
            for _ in range(2):
                top_pts = (np.roll(top_pts, 1, 0) + 2 * top_pts + np.roll(top_pts, -1, 0)) / 4
                bot_pts = (np.roll(bot_pts, 1, 0) + 2 * bot_pts + np.roll(bot_pts, -1, 0)) / 4
            for arr in (top_pts, bot_pts):
                for k_e in range(n_seg):
                    j = int(np.argmin(((Vt_e - arr[k_e]) ** 2).sum(1)))
                    d = float(((arr[k_e] - Vt_e[j]) * Nt_e[j]).sum())
                    if d < 0.0034:
                        arr[k_e] += Nt_e[j] * (0.0034 - d)
            Vr_b = [pt for p_b, p_t in zip(bot_pts, top_pts) for pt in (tuple(p_b), tuple(p_t))]
            Fr_b = [(2 * k_e, 2 * ((k_e + 1) % n_seg), 2 * ((k_e + 1) % n_seg) + 1, 2 * k_e + 1) for k_e in range(n_seg)]
            Vr_b, Fr_b = two_sided(Vr_b, Fr_b, back=0.002)
            D.add_mesh("reflective_trim", Vr_b, Fr_b, "#e8eef3", D.nearest_w(Vr_b), fab="plastic", ratio=1.0)
    GM.trousers_tailored(D, "cargo", tint=2, fab="canvas", ratio=0.34, cargo_pockets=True, leg_stripes=((D.y["knee"] - 0.14, "#e8eef3"), (D.y["knee"] - 0.10, "#e8eef3")))
    GM.utility_belt(D, belt_col="#2e241c", pouches=2, tool_loops=True)
    GM.footwear(D, "boots", "#26221e", boot_h=0.10)


@char("sanitation", "f2", "Công nhân vệ sinh môi trường: emerald uniform shirt & trousers (paint A / B) with bright lime safety vest, protective face mask, boots, nón lá",
      ("#246a42", "#1e5636"), skin=2, hair_style="bun", hat="hat_nonla",
      life=dict(where=["city", "town", "market"], hours=[3, 18], group=[1, 3], share=0.04), face="face_f6",
      sector="trades_env", label_vi="Công nhân vệ sinh môi trường")
def c_sanitation(D):
    shirt(D, "long", tint=1, tucked=True, neck=0.015, front_drop=0.03, fab="cotton", ratio=0.42)
    GM.vest_tailored(D, "#c8df2c", fab="hivis", tint=0, off=0.022, pockets=2, front_zip=True,
                     stripes=(D.y["waist"] + 0.036, D.y["waist"] + 0.136), shoulder_braces=True)
    _face_mask(D, col="#dce8ec", fab="cotton", earloops=False)
    GM.trousers_tailored(D, "cargo", tint=2, fab="canvas", ratio=0.30, cargo_pockets=True, leg_stripes=((D.y["knee"] - 0.14, "#eef2f5"), (D.y["knee"] - 0.10, "#eef2f5")))
    GM.footwear(D, "boots", "#202224", boot_h=0.11)


@char("factory_worker", "f2", "Công nhân khu công nghiệp: sky-blue zip work jacket (paint A) with white collar & lanyard pass, chest pocket, dark straight trousers (paint B), sneakers, cap",
      ("#4e82b4", "#242c3c"), skin=1, hair_style="ponytail", hat="hat_cap",
      life=dict(where=["city", "town", "highway"], hours=[5, 22], group=[2, 4], share=0.06), face="face_f2",
      sector="trades_env", label_vi="Công nhân khu công nghiệp")
def c_factory_worker(D):
    shirt(D, "long", tint=1, neck=-0.008, front_drop=0.0, off=0.014, fab="cotton", ratio=0.48)
    collar(D, col="#f3f4f6", tint=0, h=0.032, fab="cotton")
    z_pts = _snap_on_trunk(D, [(0.0, D.y["neck"] - 0.038 - k * 0.062, D.neck_z + 0.15) for k in range(7)], offset=0.0038, clamp_z_front=True)
    V_z, F_z = P(sweep(z_pts.tolist(), 0.005, 5), M())
    D.add_mesh("zipper", V_z, F_z, "#26282e", D.nearest_w(V_z), fab="plastic", ratio=1.0)
    GM.chest_pockets(D, col=W, tint=1, fab="cotton", flaps=True, side="L", pens=True)
    GM.lanyard(D, card_col="#ffffff", strap_col="#1e4682")
    GM.trousers_tailored(D, "straight", tint=2, fab="cotton")
    GM.footwear(D, "sneakers", "#282c34", "#eceae2")


@char("artist_photographer", "m_slim", "Nhiếp ảnh gia: oatmeal shirt (paint A), olive field vest with 4 pockets, 3D DSLR camera on neck strap, camera satchel, straight trousers (paint B), sneakers, sunhat, round glasses",
      ("#dcd2be", "#3c3b36"), skin=1, hair_style="curly", hat="hat_sunhat", glasses="prop_glasses_round",
      life=dict(where=["city", "town", "coast"], hours=[6, 21], group=[1, 2], share=0.03), face="face_m4",
      sector="office_tech", label_vi="Nhiếp ảnh gia")
def c_artist_photographer(D):
    shirt(D, "short", tint=1, tucked=True, neck=0.015, front_drop=0.03, fab="linen", ratio=0.45)
    collar(D, col=W, tint=1, h=0.030, fab="linen")
    GM.vest_tailored(D, "#586246", fab="canvas", tint=0, off=0.022, pockets=4, front_zip=True)
    GM.dslr_camera(D)
    GM.trousers_tailored(D, "cargo", tint=2, fab="khaki", ratio=0.36, cargo_pockets=True)
    GM.satchel_bag(D, "#3e3428", side=-1)
    GM.footwear(D, "sneakers", "#34322e", "#e8e4da")


@char("athlete_jogger", "f_tall", "Người chạy bộ: breathable sleeveless athletic singlet (paint A), running shorts (paint B), white-soled sneakers, sports cap",
      ("#e8583c", "#242834"), skin=1, hair_style="ponytail", hat="hat_cap",
      life=dict(where=["city", "town", "coast"], hours=[5, 21], group=[1, 3], share=0.06), face="face_f4",
      sector="agri_culture_life", label_vi="Người chạy bộ")
def c_athlete_jogger(D):
    shirt(D, "none", tint=1, hem=D.y["hip"] - 0.02, neck=0.042, front_drop=0.060, off=0.019, fab="cotton", binding=True, ratio=0.72)
    GM.trousers_tailored(D, "shorts", tint=2, fab="cotton")
    GM.footwear(D, "sneakers", "#242a34", "#f6f7f8")


# where the first characters live (the later ones say it in @char(life=...)); illustrative shares
for _cid, _l in dict(man=dict(where=["city", "town", "village", "market"], share=0.2), woman=dict(where=["city", "town", "village", "market"], share=0.2),
                     aodai=dict(where=["city", "town"], hours=[6, 20], share=0.05),
                     farmer=dict(regions=["red_river", "central_coast", "south_east", "mekong"], where=["field", "village"], hours=[5, 18], share=0.3),
                     farmer_f=dict(regions=["red_river", "central_coast", "south_east", "mekong"], where=["field", "village"], hours=[5, 18], share=0.3),
                     vendor=dict(where=["city", "town", "market"], hours=[4, 20], share=0.1),
                     office=dict(where=["city"], hours=[7, 19], share=0.1), office_f=dict(where=["city"], hours=[7, 19], share=0.1),
                     worker=dict(where=["city", "town", "highway", "port"], hours=[6, 18], share=0.08),
                     elder=dict(where=["village", "town", "city", "market"], hours=[5, 19], share=0.08),
                     rider=dict(where=["city", "town", "highway"], weather="rain", share=0.3),
                     child=dict(where=["city", "town", "village"], months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[6, 18], group=[1, 4], share=0.1)).items():
    next(m for c, _, _, m in CHARS if c == _cid)["life"].update(_l)


_ARM_BONES = [
    i for i, b in enumerate(HU.BONES)
    if any(k in b for k in ("upperarm", "forearm", "hand", "thumb", "index", "middle", "ring", "pinky"))
]


def _install_trunk_nearest_w(D):
    """Wrap D.nearest_w so torso/waist trims never capture hanging forearm/hand/finger bone weights."""
    B = D.B
    arm_sum = B.W18[:, _ARM_BONES].sum(1)
    trunk_ok = np.nonzero(D.inbody & (D.arm < 0.25) & (arm_sum < 0.25))[0]
    lower_ok = np.nonzero(D.inbody & (arm_sum < 0.04))[0]
    arm_only = np.nonzero(D.inbody & (D.arm >= 0.55))[0]
    if not len(trunk_ok):
        trunk_ok = np.nonzero(D.inbody)[0]
    if not len(lower_ok):
        lower_ok = trunk_ok
    Vt_hi = D.V[trunk_ok]
    Vt_lo = D.V[lower_ok]
    Va = D.V[arm_only] if len(arm_only) else Vt_hi
    y_chest_cut = float(D.y.get("chest", D.y["shoulder"] - 0.16))
    y_arm_cut = float(D.y["shoulder"]) - 0.06

    def _safe_nearest_w(V_pts, allow_arms=False):
        pts = np.asarray(V_pts, dtype=float)
        if not len(pts):
            return np.zeros((0, HU.NB), dtype=float)
        if not allow_arms and len(arm_only):
            # Detect pure lateral sleeve bands (strictly on arms away from torso/waist)
            if float(pts[:, 1].max()) < y_arm_cut:
                d2_t = np.min(((Vt_lo[:, None, :] - pts[None, :, :]) ** 2).sum(2), axis=0)
                d2_a = np.min(((Va[:, None, :] - pts[None, :, :]) ** 2).sum(2), axis=0)
                if float(np.sqrt(d2_t).mean()) > 0.032 and bool((d2_a < d2_t * 0.45).all()):
                    allow_arms = True
        if allow_arms:
            Vb = D.V[D.inbody]
            idx = np.argmin(((Vb[:, None, :] - pts[None, :, :]) ** 2).sum(2), axis=0)
            return B.W18[D.inbody[idx]].copy()
        out = np.empty((len(pts), HU.NB), dtype=float)
        lo_m = pts[:, 1] < y_chest_cut
        if lo_m.any():
            idx_lo = np.argmin(((Vt_lo[:, None, :] - pts[lo_m][None, :, :]) ** 2).sum(2), axis=0)
            out[lo_m] = B.W18[lower_ok[idx_lo]]
        hi_m = ~lo_m
        if hi_m.any():
            idx_hi = np.argmin(((Vt_hi[:, None, :] - pts[hi_m][None, :, :]) ** 2).sum(2), axis=0)
            out[hi_m] = B.W18[trunk_ok[idx_hi]]
        return out

    D.nearest_w = _safe_nearest_w


def _edge_smooth_weights(V, F, W, zone_mask, iters=16, max_grad=4.0, max_edge_len=None, z_grad=None, skip_pair=None):
    """Diffuse steep bone-weight cliffs along mesh edges inside `zone_mask` (short bevel/stripe edges weighted stiffly)."""
    if not len(V) or not len(F) or W is None or not zone_mask.any():
        return W
    edge_list = []
    for f in F:
        m = len(f)
        for k in range(m):
            a, b = int(f[k]), int(f[(k + 1) % m])
            if a != b and zone_mask[a] and zone_mask[b]:
                edge_list.append((a, b) if a < b else (b, a))
    if not edge_list:
        return W
    edges = np.unique(np.asarray(edge_list, dtype=np.int32), axis=0)
    a_i, b_i = edges[:, 0], edges[:, 1]
    L0 = np.linalg.norm(V[b_i] - V[a_i], axis=1)
    keep_e = L0 >= 1e-4
    if max_edge_len is not None:
        keep_e &= (L0 <= max_edge_len)
    if skip_pair is not None:
        b_l, b_r = skip_pair
        cross_lr = ((W[a_i, b_l] > 0.20) & (W[b_i, b_r] > 0.20)) | ((W[a_i, b_r] > 0.20) & (W[b_i, b_l] > 0.20))
        keep_e &= ~cross_lr
    if not keep_e.any():
        return W
    a_i, b_i, L0 = a_i[keep_e], b_i[keep_e], L0[keep_e]
    if z_grad is not None:
        z_lo, z_hi, g_lo, g_hi = z_grad
        z_mid = 0.5 * (V[a_i, 2] + V[b_i, 2])
        tz_g = np.clip((z_mid - z_lo) / max(z_hi - z_lo, 1e-4), 0.0, 1.0)
        eff_grad = g_lo + (g_hi - g_lo) * (tz_g * tz_g * (3.0 - 2.0 * tz_g))
    else:
        eff_grad = max_grad
    max_step = eff_grad * np.maximum(L0, 0.0001)
    inv_L = np.clip(0.025 / np.maximum(L0, 0.0005), 0.70, 1.0)
    W_cur = np.asarray(W, dtype=float, copy=True)
    deg = np.zeros(len(V), dtype=float)
    np.add.at(deg, a_i, inv_L)
    np.add.at(deg, b_i, inv_L)
    deg = np.maximum(deg, 1e-4)[:, None]
    for _ in range(iters):
        dW = W_cur[b_i] - W_cur[a_i]
        mx = np.abs(dW).max(axis=1)
        over = mx > max_step
        if not over.any():
            break
        scale = np.where(over, 0.48 * inv_L * (1.0 - max_step / np.maximum(mx, 1e-9)), 0.0)[:, None]
        acc = np.zeros_like(W_cur)
        np.add.at(acc, a_i, dW * scale)
        np.add.at(acc, b_i, -dW * scale)
        W_cur += acc / deg
    W_cur[W_cur < 1e-3] = 0.0
    # Re-enforce top-4 bone weights cleanly
    if W_cur.shape[1] > 4:
        top4 = np.argpartition(W_cur, -4, axis=1)[:, -4:]
        W_clean = np.zeros_like(W_cur)
        rows = np.arange(len(W_cur))[:, None]
        W_clean[rows, top4] = W_cur[rows, top4]
        W_cur = W_clean
    s = W_cur.sum(1, keepdims=True)
    bad = (s[:, 0] <= 1e-6)
    if bad.any():
        W_cur[bad] = W[bad]
        s = W_cur.sum(1, keepdims=True)
    return W_cur / np.maximum(s, 1e-9)


def _spread_push(F, need, way, passes=10):
    """Per-vertex pushes (metres `need` along horizontal unit `way`) shared with the neighbours, never less than needed:
    cloth moves as a sheet and a hem keeps its height, instead of single vertices jumping out as teeth."""
    e = np.array([(a, b) for f in F for a, b in zip(f, tuple(f[1:]) + tuple(f[:1]))], dtype=int)
    e = np.vstack([e, e[:, ::-1]])
    deg = np.maximum(np.bincount(e[:, 0], minlength=len(need)), 1)

    def mean(x):
        return np.bincount(e[:, 0], weights=x[e[:, 1]], minlength=len(need)) / deg

    m = need.copy()
    w = way * need[:, None]
    for _ in range(passes):
        m = np.maximum(need, 0.5 * m + 0.5 * mean(m))
        w = 0.5 * w + 0.5 * np.column_stack([mean(w[:, k]) for k in range(3)])
    n = np.linalg.norm(w, axis=1)
    return np.where(n[:, None] > 1e-9, w / np.maximum(n, 1e-9)[:, None], 0.0) * m[:, None]


def _stabilize_garment_rigging(D):
    """Unified rest-pose nesting, collar/neck gap closure, ankle cuff clearance, and gradient-limited weights."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    def _bvh_of(ps, filter_fn=None):
        verts, polys, off = [], [], 0
        for p in ps:
            if not len(p.V) or not len(p.F):
                continue
            Vp = np.asarray(p.V, dtype=float)
            m = filter_fn(p, Vp) if filter_fn else np.ones(len(Vp), dtype=bool)
            if isinstance(m, bool):
                m = np.full(len(Vp), m, dtype=bool)
            for f in p.F:
                if all(bool(m[vi]) for vi in f):
                    for k in range(1, len(f) - 1):
                        polys.append((off + int(f[0]), off + int(f[k]), off + int(f[k + 1])))
            verts.extend(Vector(v) for v in Vp)
            off += len(Vp)
        return BVHTree.FromPolygons(verts, polys) if polys else None

    y_waist = float(D.y["waist"])
    y_hip = float(D.y["hip"])
    y_knee = float(D.y["knee"])
    y_neck = float(D.y["neck"])
    body_b = D.V[D.B.body]
    pelvis_m = (body_b[:, 1] > y_hip - 0.06) & (body_b[:, 1] < y_waist + 0.04)
    cz_p = float(body_b[pelvis_m, 2].mean()) if pelvis_m.any() else float(D.neck_z)

    # Full body BVHs (trunk/legs + head/neck, ignoring arms)
    body_no_arm = np.nonzero(D.arm < 0.35)[0]
    ok_b = np.zeros(len(D.V), dtype=bool)
    ok_b[body_no_arm] = True
    bvh_body_all = BVHTree.FromPolygons(
        [Vector(v) for v in D.V],
        [tuple(f) for f in D.B.body_faces if all(ok_b[int(vi)] for vi in f)],
    )
    ok_nk = ok_b & (D.V[:, 1] >= y_neck - 0.14) & (D.V[:, 1] <= y_neck + 0.16)
    bvh_neck = BVHTree.FromPolygons(
        [Vector(v) for v in D.V],
        [tuple(f) for f in D.B.body_faces if all(ok_nk[int(vi)] for vi in f)],
    )

    _ARM_MASK_BONES_E = (
        HU.BI["upperarm_L"], HU.BI["upperarm_R"],
        HU.BI["forearm_L"], HU.BI["forearm_R"],
        HU.BI["hand_L"], HU.BI["hand_R"],
    )
    skin_ps = [p for p in D.pieces if p.name == "skin"]
    # Prune tiny disconnected skin islands (e.g. 2-tri scapula/axilla artifacts left by D.covered culling)
    for sp in skin_ps:
        if len(sp.V) < 32 or not len(sp.F):
            continue
        adj_sp = [[] for _ in range(len(sp.V))]
        for f_sp in sp.F:
            for a_sp, b_sp in zip(f_sp, f_sp[1:] + f_sp[:1]):
                adj_sp[int(a_sp)].append(int(b_sp))
                adj_sp[int(b_sp)].append(int(a_sp))
        seen_sp = [False] * len(sp.V)
        comp_v = [-1] * len(sp.V)
        comp_sz = []
        for vi_s in range(len(sp.V)):
            if seen_sp[vi_s]:
                continue
            cid_s = len(comp_sz)
            q_sp = [vi_s]; seen_sp[vi_s] = True; cnt_s = 0
            while q_sp:
                u_sp = q_sp.pop()
                comp_v[u_sp] = cid_s; cnt_s += 1
                for nb_sp in adj_sp[u_sp]:
                    if not seen_sp[nb_sp]:
                        seen_sp[nb_sp] = True; q_sp.append(nb_sp)
            comp_sz.append(cnt_s)
        if any(sz < 24 for sz in comp_sz):
            keep_fi = [fi for fi, f_sp in enumerate(sp.F) if all(comp_sz[comp_v[int(v)]] >= 24 for v in f_sp)]
            if keep_fi and len(keep_fi) < len(sp.F):
                kept_f = [sp.F[fi] for fi in keep_fi]
                used_v = sorted({int(v) for f_sp in kept_f for v in f_sp})
                remap_v = {old: new for new, old in enumerate(used_v)}
                idx_s = np.asarray(used_v, dtype=int)
                sp.V = np.asarray(sp.V, dtype=float)[idx_s]
                if sp.C is not None:
                    sp.C = np.asarray(sp.C, dtype=float)[idx_s]
                if sp.W is not None:
                    sp.W = np.asarray(sp.W, dtype=float)[idx_s]
                if sp.src is not None:
                    sp.src = np.asarray(sp.src, dtype=int)[idx_s]
                if isinstance(getattr(sp, "tint", None), np.ndarray) and len(sp.tint) > idx_s.max():
                    sp.tint = sp.tint[idx_s]
                if isinstance(getattr(sp, "fabv", None), np.ndarray) and len(sp.fabv) > idx_s.max():
                    sp.fabv = sp.fabv[idx_s]
                if isinstance(getattr(sp, "keep", None), np.ndarray) and len(sp.keep) > idx_s.max():
                    sp.keep = sp.keep[idx_s]
                if getattr(sp, "FU", None) is not None and len(sp.FU) == len(sp.F):
                    sp.FU = [sp.FU[fi] for fi in keep_fi]
                sp.F = [tuple(remap_v[int(v)] for v in f_sp) for f_sp in kept_f]
    tr_ps = [p for p in D.pieces if p.name == "trousers"]
    sk_ps = [p for p in D.pieces if p.name == "skirt"]
    cs_ps = [p for p in D.pieces if p.name == "coat_skirt"]
    ap_ps = [p for p in D.pieces if p.name == "apron"]
    top_ps = [p for p in D.pieces if p.name == "top"]
    def _arm_w(piece_p, W_ref=None):
        if piece_p.name != "skin" and (W_ref is not None or piece_p.W is not None):
            W_arr = np.asarray(piece_p.W if W_ref is None else W_ref, dtype=float)
            if W_ref is not None or len(W_arr) == len(piece_p.V):
                return W_arr[:, _ARM_BONES].sum(1)
        if piece_p.src is not None and len(piece_p.src) == len(piece_p.V):
            return D.arm[piece_p.src]
        return np.zeros(len(W_ref) if W_ref is not None else len(piece_p.V), dtype=float)
    has_collar = any(p.name in ("collar", "scarf", "scarf_red") for p in D.pieces)
    has_lapel = any(p.name == "lapel" for p in D.pieces)

    # 1. Close front hollow neck border rim on crew-neck / ao ba ba shirts (#473)
    if bvh_neck is not None:
        for tp in [p for p in D.pieces if p.name in ("top", "inner_top")]:
            if not len(tp.V) or not len(tp.F):
                continue
            Vt = np.array(tp.V, dtype=float, copy=True)
            ring = HU.border_rings(len(Vt), tp.F, 2)
            y_rim_min = (y_neck - 0.06) if has_lapel else (y_neck - 0.14)
            is_arm = _arm_w(tp) >= 0.30
            changed = False
            for i in range(len(Vt)):
                r_i = int(ring[i])
                if r_i > 1 or is_arm[i] or Vt[i, 1] < y_rim_min or Vt[i, 1] > y_neck + 0.05 or abs(Vt[i, 0]) > 0.11:
                    continue
                if has_collar and tp.name == "top" and r_i > 0:
                    if not (Vt[i, 1] >= y_neck - 0.025 and r_i == 1):
                        continue
                loc, nrm, _, dist = bvh_neck.find_nearest(Vector(Vt[i]))
                if loc is not None and dist < 0.032:
                    lp = np.array([loc.x, loc.y, loc.z])
                    ln = np.array([nrm.x, nrm.y, nrm.z])
                    ln /= max(float(np.linalg.norm(ln)), 1e-6)
                    tgt = (0.0076 if r_i == 1 else 0.0060) if Vt[i, 1] >= y_neck - 0.03 else 0.0048
                    sd = float(np.dot(Vt[i] - lp, ln))
                    if (Vt[i, 1] >= y_neck - 0.03 and sd < tgt - 0.0002) or (sd > tgt + 0.0004):
                        Vt[i] = lp + ln * tgt
                        changed = True
            if changed:
                tp.V = Vt

    # 2. Collar / binding / neck-scarf clearance + head/spine weight harmony (fixes bike/car chin/nape clip)
    jaw_i, head_i, spine_i = HU.BI["jaw"], HU.BI["head"], HU.BI["spine"]
    nk_src_idx = np.nonzero(ok_nk)[0]
    nk_src_V = D.V[nk_src_idx]
    if bvh_neck is not None and len(nk_src_idx):
        for cp in [p for p in D.pieces if p.name in ("collar", "binding", "scarf", "scarf_red", "scarf_knot", "strap", "stethoscope", "lanyard")]:
            if cp.name in ("strap", "stethoscope", "lanyard") and (not len(cp.V) or float(cp.V[:, 1].max()) < y_neck - 0.04):
                continue
            Vc = np.array(cp.V, dtype=float, copy=True)
            Wc = np.array(cp.W, dtype=float, copy=True) if cp.W is not None else None
            hi_cap = y_neck + 0.036
            ch_v = False
            for i in range(len(Vc)):
                if Vc[i, 1] < y_neck - 0.045:
                    continue
                if cp.name == "collar" and Vc[i, 1] > hi_cap:
                    Vc[i, 1] = hi_cap + 0.35 * (Vc[i, 1] - hi_cap)
                    ch_v = True
                loc, nrm, _, dist = bvh_neck.find_nearest(Vector(Vc[i]))
                if loc is not None and dist < 0.028:
                    lp = np.array([loc.x, loc.y, loc.z])
                    ln = np.array([nrm.x, nrm.y, nrm.z])
                    ln /= max(float(np.linalg.norm(ln)), 1e-6)
                    req = 0.0150 if cp.name in ("strap",) else (0.0125 if cp.name in ("scarf", "scarf_red", "stethoscope", "lanyard") else 0.0068)
                    sd = float(np.dot(Vc[i] - lp, ln))
                    if sd < req:
                        Vc[i] = lp + ln * req
                        ch_v = True
                if Wc is not None and Vc[i, 1] >= y_neck - 0.045:
                    j_nk = int(nk_src_idx[int(np.argmin(((nk_src_V - Vc[i]) ** 2).sum(1)))])
                    bw = D.B.W18[j_nk].copy()
                    bw[jaw_i] = 0.0
                    # blend top rim with neck weights so chin/nape motion follows neck cleanly
                    span_n = 0.055 if cp.name in ("scarf", "scarf_red", "strap", "stethoscope", "lanyard") else 0.045
                    y_ref_n = (y_neck - 0.045) if cp.name in ("scarf", "scarf_red", "strap", "stethoscope", "lanyard") else (y_neck - 0.015)
                    t_nk = float(np.clip((Vc[i, 1] - y_ref_n) / span_n, 0.0, 1.0))
                    gain_n = 0.90 if cp.name in ("scarf", "scarf_red", "strap", "stethoscope", "lanyard") else 0.65
                    Wc[i, jaw_i] = 0.0
                    Wc[i] = (1.0 - gain_n * t_nk) * Wc[i] + (gain_n * t_nk) * bw
                    sw = float(Wc[i].sum())
                    if sw > 1e-6:
                        Wc[i] /= sw
            if ch_v:
                cp.V = Vc
            if Wc is not None:
                cp.W = Wc

    # 3. Radial nesting across lower body: skin < trousers < skirt < outer top / coat_skirt / apron
    bvh_skin_lo = _bvh_of(skin_ps, lambda p, Vp: (Vp[:, 1] >= 0.004) & (Vp[:, 1] <= y_waist + 0.08) & ((D.arm[p.src] < 0.35) if p.src is not None else True))
    long_sk_ps = [p for p in sk_ps if len(p.V) and float(p.V[:, 1].min()) < y_knee + 0.08]
    if bvh_skin_lo is not None and long_sk_ps and tr_ps:
        # Keep trousers under long skirts compact (+4.2mm off skin)
        for tp in tr_ps:
            Vt = np.array(tp.V, dtype=float, copy=True)
            ch = False
            y_sk_lo = min(float(p.V[:, 1].min()) for p in long_sk_ps)
            y_sk_hi = max(float(p.V[:, 1].max()) for p in long_sk_ps)
            for i in range(len(Vt)):
                vy = Vt[i, 1]
                if vy < y_sk_lo + 0.02 or vy > y_sk_hi:
                    continue
                loc, nrm, _, dist = bvh_skin_lo.find_nearest(Vector(Vt[i]))
                if loc is not None and dist < 0.045:
                    lp = np.array([loc.x, loc.y, loc.z])
                    ln = np.array([nrm.x, nrm.y, nrm.z])
                    ln /= max(float(np.linalg.norm(ln)), 1e-6)
                    sd = float(np.dot(Vt[i] - lp, ln))
                    if sd > 0.0046 or sd < 0.0036:
                        Vt[i] = lp + ln * 0.0042
                        ch = True
            if ch:
                tp.V = Vt

    def _push_outside(outer_ps, inner_ps, min_clear, y_lo_bound=None, is_top=False, align_w=False, y_hi_cap=None, legs=False):
        bvh_in = _bvh_of(inner_ps, lambda p, Vp: (D.arm[p.src] < 0.35) if (p.src is not None) else np.ones(len(Vp), dtype=bool))
        if bvh_in is None:
            return
        all_in = [p for p in inner_ps if len(p.V)]
        if not all_in:
            return
        y_in_lo = max(y_lo_bound if y_lo_bound is not None else -9.0, min(float(p.V[:, 1].min()) for p in all_in) - 0.01)
        y_in_hi = max(float(p.V[:, 1].max()) for p in all_in) + 0.01
        if y_hi_cap is not None:
            y_in_hi = min(y_in_hi, y_hi_cap)
        if legs:
            sh = D.V[D.B.body]
            sh = sh[(sh[:, 1] > ANKLE + 0.02) & (sh[:, 1] < ANKLE + 0.10)]
            leg_ax = [tuple(sh[(sh[:, 0] > 0) == side][:, [0, 2]].mean(0)) for side in (False, True)]
        for op in outer_ps:
            if not len(op.V):
                continue
            Vo = np.array(op.V, dtype=float, copy=True)
            Wo = np.array(op.W, dtype=float, copy=True) if (align_w and op.W is not None) else None
            m_ok = (_arm_w(op) < 0.35) if is_top else np.ones(len(Vo), dtype=bool)
            need = np.zeros(len(Vo))
            way = np.zeros((len(Vo), 3))
            for i in range(len(Vo)):
                vy = Vo[i, 1]
                if not m_ok[i] or vy < y_in_lo or vy > y_in_hi:
                    continue
                loc, nrm, _, dist = bvh_in.find_nearest(Vector(Vo[i]))
                if loc is None or dist > 0.13:
                    continue
                lp = np.array([loc.x, loc.y, loc.z])
                ln = np.array([nrm.x, nrm.y, nrm.z])
                ln /= max(float(np.linalg.norm(ln)), 1e-6)
                ax = leg_ax[int(Vo[i, 0] > 0)] if legs else (0.0, cz_p)  # (outward: from the body's axis, or from each leg's)
                rad_v = np.array([Vo[i, 0] - ax[0], 0.0, Vo[i, 2] - ax[1]])
                if float(np.dot(ln, rad_v)) < 0.0:
                    ln = -ln
                sd = float(np.dot(Vo[i] - lp, ln))
                # over a waistband the gap closes gradually (no shelf round the waist)
                gap = min_clear * (float(np.clip((y_hi_cap - vy) / 0.10, 0.2, 1.0)) if is_top and y_hi_cap is not None else 1.0)
                level = float(np.hypot(ln[0], ln[2]))
                if sd < gap and level > 0.5:  # (the top or bottom rim of the inner piece says nothing about sideways room)
                    way[i] = np.array([ln[0], 0.0, ln[2]]) / level
                    need[i] = min((gap - sd) / level, min_clear)
            ch = bool(need.any())
            if ch:
                Vo += _spread_push(op.F, need, way)
            if Wo is not None and is_top:
                has_fl = (Wo[:, HU.BI["flap_F"]] + Wo[:, HU.BI["flap_F2"]] + Wo[:, HU.BI["flap_B"]] + Wo[:, HU.BI["flap_B2"]]) > 0.10
                m_skirt_zone = m_ok & (Vo[:, 1] < y_waist - 0.01) & (~has_fl)
                if m_skirt_zone.any():
                    Wt_sk = skirt_w(D, Vo[m_skirt_zone], y_waist - 0.01, mode="tube")
                    t_blend = np.clip((y_waist - 0.01 - Vo[m_skirt_zone, 1]) / 0.14, 0.0, 1.0)[:, None]
                    Wo[m_skirt_zone] = (1.0 - t_blend) * Wo[m_skirt_zone] + t_blend * Wt_sk
                    op.W = Wo
            if ch:
                op.V = Vo

    pf_ps = [p for p in D.pieces if p.name in ("panel_f", "panel_b")]
    belt_in_ps = [p for p in D.pieces if p.name == "belt" and len(p.V) and float(p.V[:, 1].max()) >= y_waist - 0.08]
    if sk_ps:
        if tr_ps:
            _push_outside(sk_ps, tr_ps, 0.0110, y_lo_bound=0.08)
        if skin_ps:
            _push_outside(sk_ps, skin_ps, 0.0145, y_lo_bound=0.08)
    if pf_ps:
        y_pf_seam = float(REST["flap_F"].y) - 0.008
        if top_ps:
            _push_outside(pf_ps, top_ps, 0.0038, y_lo_bound=y_pf_seam - 0.01)
        if tr_ps:
            _push_outside(pf_ps, tr_ps, 0.0115, y_lo_bound=0.30, y_hi_cap=y_pf_seam)
        if skin_ps:
            _push_outside(pf_ps, skin_ps, 0.0145, y_lo_bound=0.30, y_hi_cap=y_pf_seam)

    # Handle tucked-in shirts vs untucked long tops/tunics/ponchos cleanly against trousers/skirts
    tucked_tops = []
    untucked_tops = set()
    if tr_ps:
        bvh_tr = _bvh_of(tr_ps)
        tr_pts_all = np.vstack([np.asarray(p.V, dtype=float) for p in tr_ps if len(p.V)])
        y_tr_hi = float(tr_pts_all[:, 1].max())
        has_untucked_top = False
        for tp in [p for p in D.pieces if p.name in ("top", "inner_top", "poncho") and len(p.V)]:
            Vt = np.array(tp.V, dtype=float, copy=True)
            _CF_B = (HU.BI["forearm_L"], HU.BI["forearm_R"], HU.BI["hand_L"], HU.BI["hand_R"])
            cuff_k = ((np.asarray(tp.W, dtype=float)[:, _CF_B].sum(1) >= 0.45) & (Vt[:, 1] < 1.00) & (np.abs(Vt[:, 0]) >= 0.150)) if tp.W is not None else np.zeros(len(Vt), dtype=bool)
            m_tr_k = (_arm_w(tp) < 0.35) & (~cuff_k)
            y_lo_t = float(Vt[m_tr_k, 1].min()) if m_tr_k.any() else 9.0
            if y_lo_t > y_tr_hi - 0.01:
                continue
            waist_band_t = Vt[m_tr_k & (Vt[:, 1] >= y_waist - 0.05) & (Vt[:, 1] <= y_waist - 0.005)]
            waist_band_tr = tr_pts_all[(tr_pts_all[:, 1] >= y_waist - 0.05) & (tr_pts_all[:, 1] <= y_waist - 0.005)]
            r_t = float(np.hypot(waist_band_t[:, 0], waist_band_t[:, 2] - cz_p).mean()) if len(waist_band_t) else 0.0
            r_tr = float(np.hypot(waist_band_tr[:, 0], waist_band_tr[:, 2] - cz_p).mean()) if len(waist_band_tr) else 0.0
            is_tucked_sk = bool(sk_ps and tp.name == "top" and not has_lapel and y_lo_t >= y_waist - 0.16)
            is_tucked = (tp.name == "inner_top") or is_tucked_sk or (not sk_ps and not cs_ps and tp.name == "top" and (getattr(tp, "tucked", False) or (y_lo_t >= y_hip - 0.04 and r_t <= r_tr + 0.0015)))
            bvh_tuck = (_bvh_of(sk_ps) if is_tucked_sk else bvh_tr)
            tuck_hi = (max(float(p.V[:, 1].max()) for p in sk_ps if len(p.V)) if is_tucked_sk else y_tr_hi)
            if is_tucked and bvh_tuck is not None:
                # Trim deeply buried lower shirt-tail faces (>4.5cm below top hem of trousers/skirt)
                tuck_pts = np.vstack([np.asarray(p.V, dtype=float) for p in (sk_ps if is_tucked_sk else tr_ps) if len(p.V)])
                top_ring = tuck_pts[tuck_pts[:, 1] >= tuck_hi - 0.02]
                y_waist_min = float(top_ring[:, 1].min()) if len(top_ring) else tuck_hi
                y_trim = y_waist_min - 0.045
                trim_f = [list(f) for f in tp.F if any((not m_tr_k[int(vi)]) or Vt[int(vi), 1] >= y_trim for vi in f)]
                if trim_f and len(trim_f) < len(tp.F):
                    used = sorted({int(vi) for f in trim_f for vi in f})
                    remap = {old: new for new, old in enumerate(used)}
                    idx_u = np.asarray(used, dtype=int)
                    Vt = Vt[idx_u]
                    m_tr_k = m_tr_k[idx_u]
                    if tp.W is not None:
                        tp.W = np.asarray(tp.W, dtype=float)[idx_u]
                    if tp.C is not None:
                        tp.C = np.asarray(tp.C, dtype=float)[idx_u]
                    if tp.src is not None:
                        tp.src = np.asarray(tp.src, dtype=int)[idx_u]
                    if isinstance(getattr(tp, "tint", None), np.ndarray) and len(tp.tint) > idx_u.max():
                        tp.tint = tp.tint[idx_u]
                    if isinstance(getattr(tp, "fabv", None), np.ndarray) and len(tp.fabv) > idx_u.max():
                        tp.fabv = tp.fabv[idx_u]
                    if isinstance(getattr(tp, "keep", None), np.ndarray) and len(tp.keep) > idx_u.max():
                        tp.keep = tp.keep[idx_u]
                    tp.F = [[remap[int(vi)] for vi in f] for f in trim_f]
                ch = False
                for i in range(len(Vt)):
                    if not m_tr_k[i] or Vt[i, 1] > tuck_hi + 0.012:
                        continue
                    loc, nrm, _, dist = bvh_tuck.find_nearest(Vector(Vt[i]))
                    if loc is not None and dist < 0.045:
                        lp = np.array([loc.x, loc.y, loc.z])
                        ln = np.array([nrm.x, nrm.y, nrm.z])
                        ln /= max(float(np.linalg.norm(ln)), 1e-6)
                        t_entry = float(np.clip((tuck_hi + 0.012 - Vt[i, 1]) / 0.028, 0.0, 1.0))
                        in_depth = -0.0145 if is_tucked_sk else -0.0085
                        req_in = in_depth * t_entry + 0.0012 * (1.0 - t_entry)
                        if float(np.dot(Vt[i] - lp, ln)) > req_in:
                            Vt[i] = lp + ln * req_in
                            ch = True
                tp.V = Vt
                if not is_tucked_sk:
                    tucked_tops.append((tp, m_tr_k, y_tr_hi))
            elif y_lo_t < y_tr_hi - 0.005:
                has_untucked_top = True
                if tp.name == "top" and not sk_ps and not cs_ps:
                    untucked_tops.add(id(tp))
                # Slightly compact upper trouser waistband under untucked coats/shirts before outer push
                if bvh_skin_lo is not None:
                    for trp in tr_ps:
                        V_tr2 = np.array(trp.V, dtype=float, copy=True)
                        ch2 = False
                        for vi_t in range(len(V_tr2)):
                            if V_tr2[vi_t, 1] < y_waist - 0.05 or V_tr2[vi_t, 1] > y_tr_hi + 0.005:
                                continue
                            loc, nrm, _, dist = bvh_skin_lo.find_nearest(Vector(V_tr2[vi_t]))
                            if loc is not None and dist < 0.035:
                                lp = np.array([loc.x, loc.y, loc.z])
                                ln = np.array([nrm.x, nrm.y, nrm.z])
                                ln /= max(float(np.linalg.norm(ln)), 1e-6)
                                if float(np.dot(V_tr2[vi_t] - lp, ln)) > 0.0055:
                                    V_tr2[vi_t] = lp + ln * 0.0050
                                    ch2 = True
                        if ch2:
                            trp.V = V_tr2
                if tr_ps:
                    clr_top_tr = 0.0255 if (tp.name == "top" and not cs_ps and not sk_ps) else 0.0235
                    _push_outside([tp], tr_ps, clr_top_tr, y_lo_bound=0.30, is_top=True, align_w=False, y_hi_cap=y_tr_hi + 0.025)
                if sk_ps and float(tp.V[m_tr_k, 1].min()) >= y_hip - 0.05:
                    _push_outside([tp], sk_ps, 0.0110, y_lo_bound=0.30, is_top=True, align_w=False, y_hi_cap=y_tr_hi + 0.025)
                if skin_ps:
                    _push_outside([tp], skin_ps, 0.0140, y_lo_bound=0.30, is_top=True, align_w=False, y_hi_cap=y_tr_hi + 0.025)
                # Pull lateral ao_ba_ba hip flare cleanly inside swinging walk thumb zone while preserving front thigh lift gap
                if tp.name == "top" and not cs_ps and not sk_ps and (y_hip - 0.25) < float(tp.V[m_tr_k, 1].min()) < (y_hip - 0.05):
                    Vt_lat = np.array(tp.V, dtype=float, copy=True)
                    m_lat_ab = (Vt_lat[:, 1] < y_waist - 0.02) & (np.abs(Vt_lat[:, 2] - cz_p) < 0.075) & (np.abs(Vt_lat[:, 0]) > 0.172)
                    if m_lat_ab.any():
                        t_lt = np.clip((0.075 - np.abs(Vt_lat[m_lat_ab, 2] - cz_p)) / 0.035, 0.0, 1.0)
                        x_new = np.sign(Vt_lat[m_lat_ab, 0]) * (0.172 + (np.abs(Vt_lat[m_lat_ab, 0]) - 0.172) * (1.0 - t_lt))
                        Vt_lat[m_lat_ab, 0] = x_new
                        tp.V = Vt_lat
                    if tr_ps:
                        _push_outside([tp], tr_ps, 0.0115, y_lo_bound=0.30, is_top=True, align_w=False, y_hi_cap=y_waist - 0.01)
    if skin_ps and top_ps and not any(p.name in ("collar", "lapel", "tie", "lanyard", "badge", "pocket", "belt", "apron") for p in D.pieces):
        _push_outside(top_ps, skin_ps, 0.0125, y_lo_bound=0.75, is_top=False, y_hi_cap=1.34)
    vest_ps = [p for p in D.pieces if p.name == "vest" and len(p.V)]
    if vest_ps and top_ps:
        _push_outside(vest_ps, top_ps, 0.0115, y_lo_bound=y_waist - 0.08, is_top=False)
    if vest_ps and tr_ps:
        _push_outside(vest_ps, tr_ps, 0.0260, y_lo_bound=0.70, is_top=False, y_hi_cap=y_tr_hi + 0.025)
    col_push_ps = [p for p in D.pieces if p.name == "collar" and len(p.V) and not getattr(p, "_mandarin", False)]
    if col_push_ps and top_ps:
        _push_outside(col_push_ps, top_ps, 0.0040, y_lo_bound=y_neck - 0.16, y_hi_cap=y_neck + 0.01)

    def _split_panel_flaps(piece_p, mask_tr, y_vent_s, ramp_z=0.070, z_start_off=-0.015):
        Vp_s = np.asarray(piece_p.V, dtype=float)
        Wt_s = np.array(piece_p.W, dtype=float, copy=True) if piece_p.W is not None else np.zeros((len(Vp_s), HU.NB), dtype=float)
        Ct_s = np.array(piece_p.C, dtype=float, copy=True) if piece_p.C is not None else None
        st_s = np.array(piece_p.src, dtype=int, copy=True) if piece_p.src is not None else None
        n_v_orig_s = len(Vp_s)
        tint_s = np.array(piece_p.tint, copy=True) if isinstance(getattr(piece_p, "tint", None), np.ndarray) and len(piece_p.tint) == n_v_orig_s else None
        fabv_s = np.array(piece_p.fabv, copy=True) if isinstance(getattr(piece_p, "fabv", None), np.ndarray) and len(piece_p.fabv) == n_v_orig_s else None
        keep_s = np.array(piece_p.keep, copy=True) if isinstance(getattr(piece_p, "keep", None), np.ndarray) and len(piece_p.keep) == n_v_orig_s else None
        fu_s = getattr(piece_p, "FU", None)
        has_fu_s = fu_s is not None and len(fu_s) == len(piece_p.F)
        front_f_s, back_f_s = [], []
        front_fu_s, back_fu_s = [], []
        for f_i, f in enumerate(piece_p.F):
            fi = [int(v) for v in f]
            if any(mask_tr[v] and Vp_s[v, 1] < y_vent_s for v in fi):
                if float(Vp_s[fi, 2].max() - Vp_s[fi, 2].min()) > 0.135:
                    continue
                if float(Vp_s[fi, 2].min()) >= cz_p - 0.012:
                    front_f_s.append(fi)
                    if has_fu_s:
                        front_fu_s.append(fu_s[f_i])
                else:
                    back_f_s.append(fi)
                    if has_fu_s:
                        back_fu_s.append(fu_s[f_i])
            else:
                front_f_s.append(fi)
                if has_fu_s:
                    front_fu_s.append(fu_s[f_i])
        if front_f_s and back_f_s:
            in_front_lo_s = {v for f in front_f_s for v in f if mask_tr[v] and Vp_s[v, 1] < y_vent_s}
            in_back_lo_s = {v for f in back_f_s for v in f if mask_tr[v] and Vp_s[v, 1] < y_vent_s}
            dup_map_s = {}
            eV, eW, eC, esrc, etint, efabv, ekeep = [], [], [], [], [], [], []
            for v in sorted(in_back_lo_s & in_front_lo_s):
                dup_map_s[v] = len(Vp_s) + len(eV)
                eV.append(Vp_s[v].copy())
                eW.append(Wt_s[v].copy())
                if Ct_s is not None:
                    eC.append(Ct_s[v].copy())
                if st_s is not None:
                    esrc.append(int(st_s[v]))
                if tint_s is not None:
                    etint.append(tint_s[v])
                if fabv_s is not None:
                    efabv.append(fabv_s[v])
                if keep_s is not None:
                    ekeep.append(keep_s[v])
            if eV:
                Vp_s = np.vstack([Vp_s, np.asarray(eV, dtype=float)])
                Wt_s = np.vstack([Wt_s, np.asarray(eW, dtype=float)])
                if Ct_s is not None:
                    Ct_s = np.vstack([Ct_s, np.asarray(eC, dtype=float)])
                if st_s is not None:
                    st_s = np.concatenate([st_s, np.asarray(esrc, dtype=int)])
                if tint_s is not None:
                    piece_p.tint = np.concatenate([tint_s, np.asarray(etint, dtype=tint_s.dtype)])
                if fabv_s is not None:
                    piece_p.fabv = np.concatenate([fabv_s, np.asarray(efabv, dtype=fabv_s.dtype)])
                if keep_s is not None:
                    piece_p.keep = np.concatenate([keep_s, np.asarray(ekeep, dtype=keep_s.dtype)])
                back_f_s = [[dup_map_s.get(v, v) for v in f] for f in back_f_s]
            piece_p.F = front_f_s + back_f_s
            if has_fu_s:
                piece_p.FU = front_fu_s + back_fu_s
            _CF_B3 = (HU.BI["forearm_L"], HU.BI["forearm_R"], HU.BI["hand_L"], HU.BI["hand_R"])
            cuff_f_s = ((Wt_s[:, _CF_B3].sum(1) >= 0.45) & (Vp_s[:, 1] < 1.00) & (np.abs(Vp_s[:, 0]) >= 0.150))
            m_tr_full_s = (_arm_w(piece_p, Wt_s) < 0.35) & (~cuff_f_s)
            back_v_lo_s = {v for f in back_f_s for v in f if m_tr_full_s[v] and Vp_s[v, 1] < y_vent_s}
            front_v_lo_s = {v for f in front_f_s for v in f if m_tr_full_s[v] and Vp_s[v, 1] < y_vent_s}
            y_t_slit_s = y_vent_s - 0.008
            if front_v_lo_s:
                idx_f_s = np.asarray(sorted(front_v_lo_s), dtype=int)
                W_pf_s = skirt_w(D, Vp_s[idx_f_s], y_t_slit_s, mode="panel_f")
                tz_f_s = np.clip((Vp_s[idx_f_s, 2] - (cz_p + z_start_off)) / ramp_z, 0.0, 1.0)
                a_f_s = (0.94 * (0.45 * tz_f_s + 0.55 * tz_f_s * tz_f_s * (3.0 - 2.0 * tz_f_s)))[:, None]
                W_base_f_s = np.zeros_like(W_pf_s)
                u_sp_f_s = np.clip((Vp_s[idx_f_s, 1] - 0.905) / 0.235, 0.0, 1.0)
                u_sp_f_s = u_sp_f_s * u_sp_f_s * (3.0 - 2.0 * u_sp_f_s)
                W_base_f_s[:, HU.BI["hips"]] = 1.0 - u_sp_f_s
                W_base_f_s[:, HU.BI["spine"]] = u_sp_f_s
                Wt_s[idx_f_s] = (1.0 - a_f_s) * W_base_f_s + a_f_s * W_pf_s
            if back_v_lo_s:
                idx_b_s = np.asarray(sorted(back_v_lo_s), dtype=int)
                Wt_s[idx_b_s] = skirt_w(D, Vp_s[idx_b_s], y_t_slit_s, mode="panel_b")
        piece_p.V, piece_p.W = Vp_s, Wt_s
        if Ct_s is not None:
            piece_p.C = Ct_s
        if st_s is not None:
            piece_p.src = st_s

    if cs_ps:
        _push_outside(cs_ps, top_ps, 0.0070, y_lo_bound=y_waist - 0.16, is_top=False, y_hi_cap=y_waist + 0.02)
        _push_outside(cs_ps, tr_ps + skin_ps, 0.0175, y_lo_bound=0.35)
        y_vent_cs = y_waist - 0.016
        for cp_s in cs_ps:
            if len(cp_s.V) and len(cp_s.F):
                _split_panel_flaps(cp_s, np.ones(len(cp_s.V), dtype=bool), y_vent_cs, ramp_z=0.075, z_start_off=-0.015)
    bp_ps = [p for p in D.pieces if p.name in ("backpack", "backpack_pouch", "backpack_zip") and len(p.V)]
    if bp_ps and top_ps:
        # Gently clear rear backpack box backward from lower-back spine/hips seam (fixes run/bike pack clipping)
        top_bk_v = np.vstack([np.asarray(tp.V, dtype=float) for tp in top_ps if len(tp.V)])
        if len(top_bk_v):
            min_z_top = float(top_bk_v[(top_bk_v[:, 1] >= y_waist - 0.04) & (top_bk_v[:, 1] <= y_neck - 0.10) & (np.abs(top_bk_v[:, 0]) < 0.13), 2].min()) if ((top_bk_v[:, 1] >= y_waist - 0.04) & (top_bk_v[:, 1] <= y_neck - 0.10) & (np.abs(top_bk_v[:, 0]) < 0.13)).any() else -0.10
            max_z_bp = max(float(bp.V[:, 2].max()) for bp in bp_ps)
            if max_z_bp > min_z_top - 0.008:
                dz_bp = (min_z_top - 0.008) - max_z_bp
                for bp in D.pieces:
                    if bp.name in ("backpack", "backpack_pouch", "backpack_zip", "backpack_handle", "backpack_side") or (bp.name == "piping" and float(bp.V[:, 2].min()) < -0.20):
                        bp.V = np.asarray(bp.V, dtype=float) + np.array([0.0, 0.0, dz_bp])
    if ap_ps:
        if sk_ps:
            # Radially expand apron outside pleated skirt crests (no double-sided solidify normal inversion)
            sk_all_a = np.vstack([np.asarray(sp.V, dtype=float) for sp in sk_ps if len(sp.V)])
            if len(sk_all_a):
                sk_th_a = np.arctan2(sk_all_a[:, 0], sk_all_a[:, 2] - cz_p)
                sk_r_a = np.hypot(sk_all_a[:, 0], sk_all_a[:, 2] - cz_p)
                for ap_p in ap_ps:
                    if not len(ap_p.V):
                        continue
                    Va = np.array(ap_p.V, dtype=float, copy=True)
                    for i in range(len(Va)):
                        th_i = float(np.arctan2(Va[i, 0], Va[i, 2] - cz_p))
                        r_i = float(np.hypot(Va[i, 0], Va[i, 2] - cz_p))
                        dth = np.abs((sk_th_a - th_i + pi) % (2 * pi) - pi)
                        nb = (np.abs(sk_all_a[:, 1] - Va[i, 1]) < 0.055) & (dth < 0.28)
                        if nb.any():
                            t_ap = float(np.clip((y_waist + 0.02 - Va[i, 1]) / 0.06, 0.0, 1.0))
                            r_req = float(sk_r_a[nb].max()) + 0.0150 + 0.0180 * t_ap
                            if r_i < r_req and r_i > 1e-4:
                                sc_a = r_req / r_i
                                Va[i, 0] *= sc_a
                                Va[i, 2] = cz_p + (Va[i, 2] - cz_p) * sc_a
                    ap_p.V = Va
        ap_r = float(np.mean([float(np.hypot(p.V[:, 0], p.V[:, 2] - cz_p).mean()) for p in ap_ps if len(p.V)]))
        inner_belts = [bp for bp in belt_in_ps if float(np.hypot(bp.V[:, 0], bp.V[:, 2] - cz_p).mean()) < ap_r + 0.004]
        _push_outside(ap_ps, top_ps + tr_ps + skin_ps + inner_belts, 0.0185, y_lo_bound=0.30, y_hi_cap=y_waist + 0.06)

    # Radially expand long closed tunics outside long skirts (monotone 360deg clearance, zero front/back quad tearing) then split into front/back panels
    for tp in top_ps:
        if not len(tp.V) or not len(tp.F) or has_lapel or any(p.name == "panel_f" for p in D.pieces):
            continue
        _CF_B2 = (HU.BI["forearm_L"], HU.BI["forearm_R"], HU.BI["hand_L"], HU.BI["hand_R"])
        cuff_tr = ((np.asarray(tp.W, dtype=float)[:, _CF_B2].sum(1) >= 0.45) & (tp.V[:, 1] < 1.00) & (np.abs(tp.V[:, 0]) >= 0.150)) if tp.W is not None else np.zeros(len(tp.V), dtype=bool)
        m_tr_only = (_arm_w(tp) < 0.35) & (~cuff_tr)
        if not m_tr_only.any() or float(tp.V[m_tr_only, 1].min()) >= y_hip - 0.05:
            continue
        Vt = np.array(tp.V, dtype=float, copy=True)
        if sk_ps:
            sk_all_V = np.vstack([np.asarray(sp.V, dtype=float) for sp in sk_ps if len(sp.V)])
            if len(sk_all_V):
                sk_th = np.arctan2(sk_all_V[:, 0], sk_all_V[:, 2] - cz_p)
                sk_r = np.hypot(sk_all_V[:, 0], sk_all_V[:, 2] - cz_p)
                y_sk_hi_t = float(sk_all_V[:, 1].max())
                y_sk_lo_t = float(sk_all_V[:, 1].min())
                for i in np.nonzero(m_tr_only & (Vt[:, 1] >= y_sk_lo_t - 0.04) & (Vt[:, 1] <= y_sk_hi_t + 0.01))[0]:
                    th_i = float(np.arctan2(Vt[i, 0], Vt[i, 2] - cz_p))
                    r_i = float(np.hypot(Vt[i, 0], Vt[i, 2] - cz_p))
                    dth = np.abs((sk_th - th_i + pi) % (2 * pi) - pi)
                    nb = (np.abs(sk_all_V[:, 1] - Vt[i, 1]) < 0.065) & (dth < 0.32)
                    if nb.any():
                        r_req = float(sk_r[nb].max()) + 0.0270
                        if r_i < r_req and r_i > 1e-4:
                            sc_ex = r_req / r_i
                            Vt[i, 0] *= sc_ex
                            Vt[i, 2] = cz_p + (Vt[i, 2] - cz_p) * sc_ex
        y_vent = min(y_waist - 0.01, float(REST["flap_F"].y) + 0.015)
        tp.V = Vt
        _split_panel_flaps(tp, m_tr_only, y_vent, ramp_z=0.070, z_start_off=-0.015)
        if tucked_tops and not has_untucked_top:
            for trp in tr_ps:
                if not len(trp.V) or not len(trp.F):
                    continue
                V_tr = np.array(trp.V, dtype=float, copy=True)
                ring_tr = HU.border_rings(len(V_tr), trp.F, 1)
                Nt_tr = HU.vnormals(V_tr, trp.F)
                ch_tr = False
                for i in range(len(V_tr)):
                    if int(ring_tr[i]) == 0 and V_tr[i, 1] > y_tr_hi - 0.020:
                        V_tr[i] += Nt_tr[i] * 0.0030
                        ch_tr = True
                if ch_tr:
                    trp.V = V_tr

    in_ps = [p for p in D.pieces if p.name == "inner_top" and len(p.V)]
    if in_ps and top_ps:
        _push_outside(top_ps, in_ps, 0.0052, y_lo_bound=y_waist + 0.02, is_top=True)
        V_tp_ref = np.vstack([np.asarray(tp.V, dtype=float) for tp in top_ps if len(tp.V)])
        W_tp_ref = np.vstack([np.asarray(tp.W, dtype=float) for tp in top_ps if len(tp.V) and tp.W is not None])
        if len(V_tp_ref) == len(W_tp_ref) and len(V_tp_ref):
            for ip in in_ps:
                if ip.W is None:
                    continue
                Vi = np.asarray(ip.V, dtype=float)
                Wi = np.array(ip.W, dtype=float, copy=True)
                for i in np.nonzero(Vi[:, 1] >= 1.24)[0]:
                    ti = np.clip((Vi[i, 1] - 1.24) / 0.06, 0.0, 1.0)
                    j = int(np.argmin(((V_tp_ref - Vi[i]) ** 2).sum(1)))
                    Wi[i] = (1.0 - 0.85 * ti) * Wi[i] + (0.85 * ti) * W_tp_ref[j]
                ip.W = Wi

    if belt_in_ps and not sk_ps and not ap_ps:
        _push_outside(belt_in_ps, top_ps + tr_ps, 0.0050)

    # 4. Shoe / boot / sneaker / trim upper collar & instep clearance outside shin/foot skin and clear inside trouser cuffs
    _SHOE_NAMES = ("shoes", "boots", "sneakers", "clogs", "sandals", "shoe_trim")
    shoe_all_ps = [p for p in D.pieces if (p.name in _SHOE_NAMES or (p.name == "strap" and len(p.V) and float(p.V[:, 1].max()) < 0.25))]
    if skin_ps and shoe_all_ps:
        _push_outside(shoe_all_ps, skin_ps, 0.0050, y_lo_bound=ANKLE - 0.01, y_hi_cap=0.200, legs=True)
    if tr_ps and shoe_all_ps:
        shoe_cov_ps = [p for p in shoe_all_ps if p.name in ("shoes", "boots", "sneakers", "clogs", "shoe_trim") and len(p.V) and float(p.V[:, 1].max()) > 0.06]
        if shoe_cov_ps:
            _push_outside(tr_ps, shoe_cov_ps, 0.0100, y_lo_bound=0.032, y_hi_cap=0.200, legs=True)

    sc_red_ps = [p for p in D.pieces if p.name in ("scarf", "scarf_red") and len(p.V)]
    col_only_ps = [p for p in D.pieces if p.name == "collar" and len(p.V)]
    if sc_red_ps and col_only_ps:
        _push_outside(sc_red_ps, col_only_ps, 0.0055)
        V_col_r = np.vstack([np.asarray(c.V, dtype=float) for c in col_only_ps])
        W_col_r = np.vstack([np.asarray(c.W, dtype=float) for c in col_only_ps if c.W is not None])
        if len(V_col_r) == len(W_col_r):
            for srp in sc_red_ps:
                if srp.W is None:
                    continue
                Vsr = np.asarray(srp.V, dtype=float)
                Wsr = np.array(srp.W, dtype=float, copy=True)
                for i in range(len(Vsr)):
                    j = int(np.argmin(((V_col_r - Vsr[i]) ** 2).sum(1)))
                    Wsr[i] = W_col_r[j]
                srp.W = Wsr

    nk_ps = [p for p in D.pieces if p.name == "necklace"]
    if nk_ps:
        _push_outside(nk_ps, top_ps + skin_ps, 0.0058)
        for ni in range(1, len(nk_ps)):
            _push_outside([nk_ps[ni]], [nk_ps[0]], 0.0030)
    hw_ps = [p for p in D.pieces if p.name == "headwrap"]
    hr_ps = [p for p in D.pieces if p.name in ("hair", "hair_bun")]
    if hw_ps and hr_ps:
        _push_outside(hw_ps, hr_ps, 0.0042)

    # 5. Globally 3D-Lipschitz analytic weight blend across pelvis, waist, knee, ankle, underarm, elbow & neck (invariant under HU.decimate!)
    hi_h, hi_sp, hi_hd = HU.BI["hips"], HU.BI["spine"], HU.BI["head"]
    hi_th_l, hi_th_r = HU.BI["thigh_L"], HU.BI["thigh_R"]
    hi_sh_l, hi_sh_r = HU.BI["shin_L"], HU.BI["shin_R"]
    hi_ft_l, hi_ft_r = HU.BI["foot_L"], HU.BI["foot_R"]
    hi_ua_l, hi_ua_r = HU.BI["upperarm_L"], HU.BI["upperarm_R"]
    hi_fa_l, hi_fa_r = HU.BI["forearm_L"], HU.BI["forearm_R"]
    hi_f1, hi_f2 = HU.BI["flap_F"], HU.BI["flap_F2"]
    hi_b1, hi_b2 = HU.BI["flap_B"], HU.BI["flap_B2"]
    y_elbow = float(D.y["elbow"])
    _ARM_MASK_BONES = (hi_ua_l, hi_ua_r, hi_fa_l, hi_fa_r, HU.BI["hand_L"], HU.BI["hand_R"])
    _LOW_BODY_BONES = (hi_h, hi_th_l, hi_th_r, hi_sh_l, hi_sh_r, hi_ft_l, hi_ft_r)
    lip_pieces = ("trousers", "top", "inner_top", "coat_skirt", "skirt", "poncho", "vest", "legwrap", "knee_pad", "skin",
                  "sash", "sash_trim", "belt", "buckle", "strap", "rag", "band", "vest_stripe",
                  "reflective_trim", "zipper", "piping", "placket", "lapel", "pocket", "pocket_flap",
                  "necklace", "collar", "binding", "stethoscope", "scarf", "scarf_tail", "scarf_tails",
                  "scarf_red", "scarf_knot", "backpack_strap", "lanyard")
    for p in D.pieces:
        if p.W is None or not len(p.V) or not len(p.F):
            continue
        Vp = np.asarray(p.V, dtype=float)
        vx, vy, vz = Vp[:, 0], Vp[:, 1], Vp[:, 2]
        W_cur = np.array(p.W, dtype=float, copy=True)

        if p.name in lip_pieces:
            is_tucked_p = (p.name == "top" and any(p is tp for tp, _, _ in tucked_tops))
            is_untucked_top = (p.name == "top" and id(p) in untucked_tops and not is_tucked_p and float(vy.min()) < 0.90)
            if p.name in ("trousers",) or (p.name == "top" and (is_tucked_p or bool(pf_ps) or bool(cs_ps) or (bool(sk_ps) and float(vy.min()) >= y_hip - 0.05))):
                s_vor_fl = W_cur[:, hi_f1] + W_cur[:, hi_f2] + W_cur[:, hi_b1] + W_cur[:, hi_b2]
                if (s_vor_fl > 0.0).any():
                    m_fl_clr = s_vor_fl > 0.0
                    W_cur[m_fl_clr, hi_h] += s_vor_fl[m_fl_clr]
                    W_cur[m_fl_clr, hi_f1] = 0.0
                    W_cur[m_fl_clr, hi_f2] = 0.0
                    W_cur[m_fl_clr, hi_b1] = 0.0
                    W_cur[m_fl_clr, hi_b2] = 0.0
            if p.name == "vest":
                s_vor_vb = W_cur[:, hi_b1] + W_cur[:, hi_b2]
                if (s_vor_vb > 0.0).any():
                    mvb = s_vor_vb > 0.0
                    W_cur[mvb, hi_h] += s_vor_vb[mvb]
                    W_cur[mvb, hi_b1] = 0.0
                    W_cur[mvb, hi_b2] = 0.0
            has_flap = (W_cur[:, hi_f1] + W_cur[:, hi_f2] + W_cur[:, hi_b1] + W_cur[:, hi_b2]) > 0.05
            _CF_S = (hi_fa_l, hi_fa_r, HU.BI["hand_L"], HU.BI["hand_R"])
            is_cuff_v = (W_cur[:, _CF_S].sum(1) >= 0.55) & (vy < 0.98)
            is_arm_v = (_arm_w(p, W_cur) >= (0.45 if p.src is not None else 0.35)) | is_cuff_v
            # Clean any lower-body weights and torso-armpit arm Voronoi leakage BEFORE pelvis/spine ramps (keeps top & vest locked)
            if p.name == "top" and len(vest_ps) > 0:
                m_rib_clr = (~is_arm_v) & (vy >= 0.96) & (vy < 1.16) & (np.abs(vx) < 0.140) & (W_cur[:, _ARM_MASK_BONES].sum(1) > 0.0)
                if m_rib_clr.any():
                    arm_add = W_cur[m_rib_clr][:, _ARM_MASK_BONES].sum(1)
                    W_cur[m_rib_clr, hi_sp] += arm_add
                    for bi_a in _ARM_MASK_BONES:
                        W_cur[m_rib_clr, bi_a] = 0.0
            if p.name in ("top", "inner_top", "poncho", "skin", "band", "piping"):
                m_slv_clr = is_arm_v & (vy < 1.10) & (W_cur[:, _LOW_BODY_BONES].sum(1) > 0.0)
                if m_slv_clr.any():
                    for bi_l in _LOW_BODY_BONES:
                        W_cur[m_slv_clr, bi_l] = 0.0
                    s_slv = W_cur[m_slv_clr].sum(1, keepdims=True)
                    W_cur[m_slv_clr] = np.where(s_slv > 1e-6, W_cur[m_slv_clr] / np.maximum(s_slv, 1e-6), W_cur[m_slv_clr])
                m_slv_sp = is_arm_v & (vy < 0.98) & (W_cur[:, hi_sp] > 0.0) & (W_cur[:, _CF_S].sum(1) >= 0.45)
                if m_slv_sp.any():
                    for sx_a, hi_fa_s in ((1.0, hi_fa_l), (-1.0, hi_fa_r)):
                        ms_x = m_slv_sp & ((vx * sx_a) >= 0.0)
                        if ms_x.any():
                            W_cur[ms_x, hi_fa_s] += W_cur[ms_x, hi_sp]
                            W_cur[ms_x, hi_sp] = 0.0

            # Continuous wide groin (0.535..0.905 on trousers/skin) + hips->spine (0.905..1.14); skip coat_skirt once split
            not_arm_v = (_arm_w(p, W_cur) < 0.25) & (~is_cuff_v)
            y_split_hi = 0.895 if p.name == "coat_skirt" else 0.905
            y_split_lo = 0.720 if p.name == "coat_skirt" else 0.512
            m_no_h_lo = (~has_flap) & (p.name != "coat_skirt") & not_arm_v & (vy < y_split_lo - 0.005) & (W_cur[:, hi_h] > 0.0) & ((W_cur[:, hi_th_l] + W_cur[:, hi_th_r]) > 0.50)
            if m_no_h_lo.any():
                s_th = np.maximum(W_cur[m_no_h_lo, hi_th_l] + W_cur[m_no_h_lo, hi_th_r], 1e-6)
                add_h = W_cur[m_no_h_lo, hi_h]
                W_cur[m_no_h_lo, hi_th_l] += add_h * (W_cur[m_no_h_lo, hi_th_l] / s_th)
                W_cur[m_no_h_lo, hi_th_r] += add_h * (W_cur[m_no_h_lo, hi_th_r] / s_th)
                W_cur[m_no_h_lo, hi_h] = 0.0
            s_pelv = W_cur[:, hi_h] + W_cur[:, hi_th_l] + W_cur[:, hi_th_r] + W_cur[:, hi_sp]
            is_front_lift = is_untucked_top or (p.name == "vest" and float(vy.min()) < y_waist - 0.025)
            m_g = (~has_flap) & (not is_untucked_top) & (p.name != "vest") & (p.name != "coat_skirt") & not_arm_v & (vy >= y_split_lo) & (vy <= y_split_hi) & (s_pelv > 0.65)
            if m_g.any():
                tu_g = np.clip((vy[m_g] - y_split_lo) / (y_split_hi - y_split_lo), 0.0, 1.0)
                t_y = 0.45 * tu_g + 0.55 * (tu_g * tu_g * (3.0 - 2.0 * tu_g))
                s_th_lr = W_cur[m_g, hi_th_l] + W_cur[m_g, hi_th_r]
                w_lr_t = np.where(s_th_lr > 0.05, W_cur[m_g, hi_th_l] / np.maximum(s_th_lr, 1e-6), np.where(vx[m_g] >= 0.0, 1.0, 0.0))
                sg = s_pelv[m_g]
                W_cur[m_g, hi_h] = sg * t_y
                W_cur[m_g, hi_th_l] = sg * (1.0 - t_y) * w_lr_t
                W_cur[m_g, hi_th_r] = sg * (1.0 - t_y) * (1.0 - w_lr_t)
                W_cur[m_g, hi_sp] = 0.0
            if (is_untucked_top or p.name == "vest") and not has_flap.all():
                m_back_ut = (~has_flap) & not_arm_v & (vy <= y_split_hi) & (s_pelv > 0.65)
                if m_back_ut.any():
                    W_cur[m_back_ut, hi_h] = s_pelv[m_back_ut]
                    W_cur[m_back_ut, hi_th_l] = 0.0
                    W_cur[m_back_ut, hi_th_r] = 0.0
                    W_cur[m_back_ut, hi_sp] = 0.0
            m_sp = (~has_flap) & not_arm_v & (vy > y_split_hi) & (vy <= 1.14) & (s_pelv > 0.65)
            if m_sp.any():
                tu_s = np.clip((vy[m_sp] - y_split_hi) / max(1.14 - y_split_hi, 0.20), 0.0, 1.0)
                t_sp = tu_s * tu_s * (3.0 - 2.0 * tu_s)
                sg_s = s_pelv[m_sp]
                W_cur[m_sp, hi_h] = sg_s * (1.0 - t_sp)
                W_cur[m_sp, hi_sp] = sg_s * t_sp
                W_cur[m_sp, hi_th_l] = 0.0
                W_cur[m_sp, hi_th_r] = 0.0
            if is_front_lift:
                y_fl_ut = y_waist - 0.005
                m_ut_fl = (~has_flap) & not_arm_v & (vy < y_fl_ut) & (vz > cz_p - 0.005) & (s_pelv > 0.65)
                if m_ut_fl.any():
                    W_ut_ap = skirt_w(D, Vp[m_ut_fl], y_fl_ut, mode="panel_f")
                    tz_ut = np.clip((vz[m_ut_fl] - (cz_p - 0.005)) / 0.095, 0.0, 1.0)
                    a_fl = (0.94 * (0.45 * tz_ut + 0.55 * (tz_ut * tz_ut * (3.0 - 2.0 * tz_ut))))[:, None]
                    W_base_fl = W_cur[m_ut_fl].copy()
                    s_fl_th = W_base_fl[:, hi_th_l] + W_base_fl[:, hi_th_r]
                    W_base_fl[:, hi_h] += s_fl_th
                    W_base_fl[:, hi_th_l] = 0.0
                    W_base_fl[:, hi_th_r] = 0.0
                    W_cur[m_ut_fl] = (1.0 - a_fl) * W_base_fl + a_fl * (s_pelv[m_ut_fl, None] * W_ut_ap)

            # Symmetric 18cm knee field (thigh_L/R <-> shin_L/R over [y_knee-0.105 .. y_knee+0.075]) & unified 10cm ankle curve [0.050..0.150]
            if p.name in ("trousers", "legwrap", "band", "skin", "coat_skirt"):
                m_no_sh_hi = (~has_flap) & not_arm_v & (vy > y_knee + 0.046) & ((W_cur[:, hi_sh_l] + W_cur[:, hi_sh_r]) > 0.0) & ((W_cur[:, hi_th_l] + W_cur[:, hi_th_r]) > 0.50)
                if m_no_sh_hi.any():
                    W_cur[m_no_sh_hi, hi_th_l] += W_cur[m_no_sh_hi, hi_sh_l]
                    W_cur[m_no_sh_hi, hi_th_r] += W_cur[m_no_sh_hi, hi_sh_r]
                    W_cur[m_no_sh_hi, hi_sh_l] = 0.0
                    W_cur[m_no_sh_hi, hi_sh_r] = 0.0
                m_no_th_lo = (~has_flap) & not_arm_v & (vy < y_knee - 0.102) & ((W_cur[:, hi_th_l] + W_cur[:, hi_th_r]) > 0.0)
                if m_no_th_lo.any():
                    W_cur[m_no_th_lo, hi_sh_l] += W_cur[m_no_th_lo, hi_th_l]
                    W_cur[m_no_th_lo, hi_sh_r] += W_cur[m_no_th_lo, hi_th_r]
                    W_cur[m_no_th_lo, hi_th_l] = 0.0
                    W_cur[m_no_th_lo, hi_th_r] = 0.0
                yk_lo, yk_hi = y_knee - 0.100, y_knee + 0.030
                for hi_th, hi_sh in ((hi_th_l, hi_sh_l), (hi_th_r, hi_sh_r)):
                    s_k = W_cur[:, hi_th] + W_cur[:, hi_sh]
                    m_k = (vy >= yk_lo) & (vy <= yk_hi) & (s_k > 0.72) & ((W_cur[:, hi_th] > 0.01) | (W_cur[:, hi_sh] > 0.01))
                    if m_k.any():
                        tk_u = np.clip((vy[m_k] - yk_lo) / max(yk_hi - yk_lo, 0.10), 0.0, 1.0)
                        u_k = 0.35 * tk_u + 0.65 * (tk_u * tk_u * (3.0 - 2.0 * tk_u))
                        sk = s_k[m_k]
                        W_cur[m_k, hi_th] = sk * u_k
                        W_cur[m_k, hi_sh] = sk * (1.0 - u_k)
                if p.name in ("skin", "trousers"):
                    z_fwd_s = np.maximum(0.0, vz - 0.050) * 0.50
                    ya_lo_s = (ANKLE - 0.020) + z_fwd_s
                    ya_hi_s = (ANKLE + 0.048) + z_fwd_s
                    m_sk_a_hi = (vy > ya_hi_s) & ((W_cur[:, hi_ft_l] + W_cur[:, hi_ft_r]) > 0.0) & ((W_cur[:, hi_sh_l] + W_cur[:, hi_sh_r]) > 0.40)
                    if m_sk_a_hi.any():
                        W_cur[m_sk_a_hi, hi_sh_l] += W_cur[m_sk_a_hi, hi_ft_l]
                        W_cur[m_sk_a_hi, hi_sh_r] += W_cur[m_sk_a_hi, hi_ft_r]
                        W_cur[m_sk_a_hi, hi_ft_l] = 0.0
                        W_cur[m_sk_a_hi, hi_ft_r] = 0.0
                    for hi_sh, hi_ft in ((hi_sh_l, hi_ft_l), (hi_sh_r, hi_ft_r)):
                        s_af_s = W_cur[:, hi_sh] + W_cur[:, hi_ft]
                        m_af_s = (vy >= ya_lo_s) & (vy <= ya_hi_s) & (s_af_s > 0.72) & ((W_cur[:, hi_sh] > 0.01) | (W_cur[:, hi_ft] > 0.01))
                        if m_af_s.any():
                            u_as = np.clip((vy[m_af_s] - ya_lo_s[m_af_s]) / 0.068, 0.0, 1.0)
                            W_cur[m_af_s, hi_sh] = s_af_s[m_af_s] * u_as
                            W_cur[m_af_s, hi_ft] = s_af_s[m_af_s] * (1.0 - u_as)

            # Underarm (spine <-> upperarm, only y>=1.10) & 22cm elbow (upperarm <-> forearm) Lipschitz ramps
            if p.name in ("top", "inner_top", "poncho", "vest", "skin", "band", "piping", "pocket", "pocket_flap"):
                for sx, hi_ua, hi_fa in ((1.0, hi_ua_l, hi_fa_l), (-1.0, hi_ua_r, hi_fa_r)):
                    ax = vx * sx
                    m_clr = (vy >= 0.92) & (vy <= 1.24) & (ax > 0.0) & (is_arm_v | ((W_cur[:, hi_ua] + W_cur[:, hi_fa]) > 0.35)) & (W_cur[:, hi_sp] > 0.0)
                    if m_clr.any():
                        s_tot = W_cur[m_clr, hi_ua] + W_cur[m_clr, hi_fa] + W_cur[m_clr, hi_sp]
                        sp_keep = W_cur[m_clr, hi_sp] * np.clip((vy[m_clr] - 1.09) / 0.15, 0.0, 1.0)
                        ua_share = s_tot - sp_keep - W_cur[m_clr, hi_fa]
                        W_cur[m_clr, hi_sp] = sp_keep
                        W_cur[m_clr, hi_ua] = np.maximum(0.0, ua_share)
                    s_arm = W_cur[:, hi_sp] + W_cur[:, hi_ua]
                    m_a = (vy >= 1.11) & (vy <= 1.33) & (ax >= 0.115) & (ax <= 0.255) & (s_arm > 0.70) & ((W_cur[:, hi_sp] > 0.02) | (W_cur[:, hi_ua] > 0.02))
                    if m_a.any():
                        u_a = np.clip((ax[m_a] - 0.115) / 0.140, 0.0, 1.0)
                        env_a = np.clip(np.minimum(np.minimum((vy[m_a] - 1.11) / 0.04, (1.33 - vy[m_a]) / 0.04), np.minimum((ax[m_a] - 0.115) / 0.02, (0.255 - ax[m_a]) / 0.02)), 0.0, 1.0)
                        sa = s_arm[m_a]
                        W_cur[m_a, hi_sp] = (1.0 - env_a) * W_cur[m_a, hi_sp] + env_a * sa * (1.0 - u_a)
                        W_cur[m_a, hi_ua] = (1.0 - env_a) * W_cur[m_a, hi_ua] + env_a * sa * u_a

                    ye_lo, ye_hi = y_elbow - 0.120, y_elbow + 0.080
                    m_elb_clr = is_arm_v & (vy < y_elbow - 0.125) & (W_cur[:, hi_ua] > 0.0) & (W_cur[:, hi_fa] > 0.40)
                    if m_elb_clr.any():
                        W_cur[m_elb_clr, hi_fa] += W_cur[m_elb_clr, hi_ua]
                        W_cur[m_elb_clr, hi_ua] = 0.0
                    s_el = W_cur[:, hi_ua] + W_cur[:, hi_fa]
                    m_e = (vy >= ye_lo) & (vy <= ye_hi) & (s_el > 0.70) & ((W_cur[:, hi_ua] > 0.01) | (W_cur[:, hi_fa] > 0.01))
                    if m_e.any():
                        te_raw = np.clip((vy[m_e] - ye_lo) / max(ye_hi - ye_lo, 0.15), 0.0, 1.0)
                        u_e = 0.45 * te_raw + 0.55 * te_raw * te_raw * (3.0 - 2.0 * te_raw)
                        se = s_el[m_e]
                        W_cur[m_e, hi_ua] = se * u_e
                        W_cur[m_e, hi_fa] = se * (1.0 - u_e)

            # Smooth 14cm neck spine<->head field on shirts, collars, necklaces, scarves & trims (smooth radial taper so shoulder straps at |x|>=0.095 keep arms cleanly)
            _NECK_PIECES = ("top", "inner_top", "poncho", "lapel", "piping", "band", "placket", "collar", "binding",
                            "necklace", "stethoscope", "scarf", "scarf_tail", "scarf_tails", "scarf_red", "scarf_knot", "lanyard", "backpack_strap", "strap")
            if p.name in ("skin",) + _NECK_PIECES:
                W_cur[(vy >= y_neck - 0.08) & (vy <= y_neck + 0.035) & (np.abs(vx) < 0.095), jaw_i] = 0.0
            if p.name in _NECK_PIECES:
                W_cur[(vy >= y_neck - 0.08) & (np.abs(vx) < 0.095), jaw_i] = 0.0
                m_ch_clr = ((np.abs(vx) < 0.098) & ((vz > cz_p + 0.025) | (vy >= y_neck - 0.045)) & (vy >= 1.04) & ((W_cur[:, hi_ua_l] + W_cur[:, hi_ua_r]) > 0.0)) | ((p.name in ("piping", "backpack_strap", "lanyard")) & (vz < cz_p - 0.12))
                if m_ch_clr.any():
                    W_cur[m_ch_clr, hi_sp] += W_cur[m_ch_clr, hi_ua_l] + W_cur[m_ch_clr, hi_ua_r]
                    W_cur[m_ch_clr, hi_ua_l] = 0.0
                    W_cur[m_ch_clr, hi_ua_r] = 0.0
                if p.name in ("scarf", "scarf_tail", "scarf_tails", "strap", "lanyard", "stethoscope"):
                    m_sc_ua = (vy >= y_neck - 0.055 if p.name in ("strap", "lanyard", "stethoscope") else (vy < y_neck - 0.015)) & (np.abs(vx) < 0.095) & ((W_cur[:, hi_ua_l] + W_cur[:, hi_ua_r]) > 0.0)
                    if m_sc_ua.any():
                        W_cur[m_sc_ua, hi_sp] += W_cur[m_sc_ua, hi_ua_l] + W_cur[m_sc_ua, hi_ua_r]
                        W_cur[m_sc_ua, hi_ua_l] = 0.0
                        W_cur[m_sc_ua, hi_ua_r] = 0.0
                s_nk = W_cur[:, hi_sp] + W_cur[:, hi_hd] + W_cur[:, hi_ua_l] + W_cur[:, hi_ua_r]
                m_n = (vy >= y_neck - 0.065) & (vy <= y_neck + 0.070) & (np.abs(vx) < 0.095) & (s_nk > 0.72) & ((W_cur[:, hi_hd] > 0.005) | (vy >= y_neck - 0.050) | (p.name in ("necklace", "scarf", "scarf_red", "collar", "strap", "lanyard")))
                if m_n.any():
                    ty_n = np.clip((vy[m_n] - (y_neck - 0.055)) / 0.125, 0.0, 1.0)
                    u_n = 0.58 * (ty_n * ty_n * (3.0 - 2.0 * ty_n))
                    rx_n = np.clip((0.095 - np.abs(vx[m_n])) / 0.035, 0.0, 1.0)
                    env_n = np.clip((vy[m_n] - (y_neck - 0.065)) / 0.018, 0.0, 1.0) * rx_n
                    sn = W_cur[m_n, hi_sp] + W_cur[m_n, hi_hd] + (W_cur[m_n, hi_ua_l] + W_cur[m_n, hi_ua_r])
                    W_cur[m_n, hi_sp] = (1.0 - env_n) * W_cur[m_n, hi_sp] + env_n * sn * (1.0 - u_n)
                    W_cur[m_n, hi_hd] = (1.0 - env_n) * W_cur[m_n, hi_hd] + env_n * sn * u_n
                    W_cur[m_n, hi_ua_l] *= (1.0 - env_n)
                    W_cur[m_n, hi_ua_r] *= (1.0 - env_n)
            if p.name == "piping" and float(vz.min()) < -0.20:
                W_cur.fill(0.0)
                W_cur[:, hi_sp] = 1.0

            # Renormalize cleanly
            sw_cur = W_cur.sum(1, keepdims=True)
            W_cur = np.where(sw_cur > 1e-6, W_cur / np.maximum(sw_cur, 1e-6), p.W)
            p.W = W_cur

        # Continuous edge-length polish pass (keep wrist cuffs above elbow-band isolated; smooth short solidify/stripe edges cleanly)
        if p.name in lip_pieces:
            if p.name in ("top", "inner_top", "lapel", "collar", "binding", "placket", "piping", "stethoscope", "necklace", "pocket", "pocket_flap", "scarf", "scarf_tail", "scarf_tails", "scarf_red", "scarf_knot", "lanyard", "backpack_strap", "strap") and not (p.name == "piping" and float(vz.min()) < -0.20):
                W_ch = np.array(p.W, dtype=float, copy=True)
                m_clr_pre = (np.abs(vx) < 0.098) & ((vz > cz_p + 0.025) | (vy >= y_neck - 0.045)) & (vy >= 1.04) & ((W_ch[:, hi_ua_l] + W_ch[:, hi_ua_r]) > 0.0)
                if m_clr_pre.any():
                    W_ch[m_clr_pre, hi_sp] += W_ch[m_clr_pre, hi_ua_l] + W_ch[m_clr_pre, hi_ua_r]
                    W_ch[m_clr_pre, hi_ua_l] = 0.0
                    W_ch[m_clr_pre, hi_ua_r] = 0.0
                arm_m_pre = (_arm_w(p, W_ch) >= (0.25 if p.src is not None else 0.35)) | is_cuff_v
                m_tr_ua = (~arm_m_pre) & ((vy < 1.11) | ((len(vest_ps) > 0 and p.name == "top") & (vy >= 0.96) & (vy < 1.16) & (np.abs(vx) < 0.140))) & (W_ch[:, _ARM_MASK_BONES].sum(1) > 0.0)
                if m_tr_ua.any():
                    W_ch[m_tr_ua, hi_sp] += W_ch[m_tr_ua][:, _ARM_MASK_BONES].sum(1)
                    for bi_a2 in _ARM_MASK_BONES:
                        W_ch[m_tr_ua, bi_a2] = 0.0
                p.W = W_ch
            has_fl_f = (p.W[:, hi_f1] + p.W[:, hi_f2] + p.W[:, hi_b1] + p.W[:, hi_b2]) > 0.005
            is_cuff_p = (p.W[:, _CF_S].sum(1) >= 0.55) & (vy < 0.98)
            arm_m_s = (_arm_w(p) >= (0.25 if p.src is not None else 0.35)) | is_cuff_p
            m_elb_f = arm_m_s & (vy >= y_elbow - 0.155) & (vy <= y_elbow + 0.105) & (~has_fl_f)
            if m_elb_f.any():
                p.W = _edge_smooth_weights(Vp, p.F, p.W, m_elb_f, iters=80, max_grad=5.5)
            m_sh_nk = (arm_m_s & (vy >= y_elbow - 0.01)) | ((~arm_m_s) & (vy >= 1.11) & (vy <= 1.38))
            m_sh_nk &= (~has_fl_f)
            if m_sh_nk.any():
                p.W = _edge_smooth_weights(Vp, p.F, p.W, m_sh_nk, iters=180, max_grad=3.8)
            m_tor_nk = (~arm_m_s) & (vy >= 0.87) & (vy <= 1.38) & (~has_fl_f)
            if m_tor_nk.any():
                p.W = _edge_smooth_weights(Vp, p.F, p.W, m_tor_nk, iters=180, max_grad=3.8)
            m_wr_f = arm_m_s & (vy <= y_elbow - 0.135) & (~has_fl_f)
            if m_wr_f.any():
                p.W = _edge_smooth_weights(Vp, p.F, p.W, m_wr_f, iters=64, max_grad=4.2, max_edge_len=0.032)
            not_arm_p = (_arm_w(p) < 0.25) & (~is_cuff_p)
            if p.name in ("top", "vest", "coat_skirt", "skirt") and float(vy.min()) < 0.88:
                m_fl_ut = (vy >= 0.20) & (vy <= 1.04) & not_arm_p
                if m_fl_ut.any():
                    z_g_ut = (-0.06, 0.08, 1.1, 2.4) if p.name in ("coat_skirt", "skirt") else (-0.055, 0.075, 1.15, 2.6)
                    p.W = _edge_smooth_weights(Vp, p.F, p.W, m_fl_ut, iters=900, z_grad=z_g_ut)
            m_lo_leg = (~has_fl_f) & (vy >= (0.64 if p.name == "coat_skirt" else 0.482)) & (vy <= 0.94) & not_arm_p
            if m_lo_leg.any():
                g_lo = 6.2 if p.name == "coat_skirt" else 2.55
                p.W = _edge_smooth_weights(Vp, p.F, p.W, m_lo_leg, iters=260, max_grad=g_lo)
            if p.name in ("trousers", "legwrap", "knee_pad", "band", "skin", "coat_skirt"):
                m_kn_f = (~has_fl_f) & not_arm_p & (vy >= y_knee - 0.155) & (vy <= y_knee + 0.032)
                if m_kn_f.any():
                    p.W = _edge_smooth_weights(Vp, p.F, p.W, m_kn_f, iters=160, max_grad=6.5)
            if p.name != "top":
                m_fl_f = (p.W[:, hi_f1] + p.W[:, hi_f2]) > 0.005
                if m_fl_f.any():
                    p.W = _edge_smooth_weights(Vp, p.F, p.W, m_fl_f, iters=64, max_grad=3.6)
                m_fl_b = (p.W[:, hi_b1] + p.W[:, hi_b2]) > 0.005
                if m_fl_b.any():
                    p.W = _edge_smooth_weights(Vp, p.F, p.W, m_fl_b, iters=64, max_grad=3.6)
        elif p.name in ("skirt", "apron", "panel_f", "panel_b"):
            # Re-evaluate analytic skirt_w per connected sheet on final rest positions (zero cloth_sim/push cliff)
            n_sk = len(Vp)
            W_sk = np.array(p.W, dtype=float, copy=True)
            adj_sk = [[] for _ in range(n_sk)]
            for f_sk in p.F:
                for a_s, b_s in zip(f_sk, f_sk[1:] + f_sk[:1]):
                    adj_sk[int(a_s)].append(int(b_s))
                    adj_sk[int(b_s)].append(int(a_s))
            seen_sk = [False] * n_sk
            for vs_i in range(n_sk):
                if seen_sk[vs_i]:
                    continue
                q_s = [vs_i]; seen_sk[vs_i] = True; comp_s = [vs_i]
                while q_s:
                    u_s = q_s.pop()
                    for nb_s in adj_sk[u_s]:
                        if not seen_sk[nb_s]:
                            seen_sk[nb_s] = True; q_s.append(nb_s); comp_s.append(nb_s)
                c_idx = np.asarray(comp_s, dtype=int)
                if p.name == "apron" and sk_ps:
                    m_sk_c = "panel_f"
                    y_ref_sk = max(float(sp.V[:, 1].max()) for sp in sk_ps if len(sp.V))
                elif p.name in ("panel_f", "panel_b", "apron"):
                    m_sk_c = p.name
                    y_ref_sk = float(Vp[c_idx, 1].max())
                else:
                    mf_max = float((W_sk[c_idx, hi_f1] + W_sk[c_idx, hi_f2]).max())
                    mb_max = float((W_sk[c_idx, hi_b1] + W_sk[c_idx, hi_b2]).max())
                    if mf_max > mb_max + 0.10:
                        m_sk_c = "panel_f"
                    elif mb_max > 0.10:
                        m_sk_c = "panel_b"
                    else:
                        m_sk_c = None
                    y_ref_sk = float(Vp[c_idx, 1].max())
                W_sk[c_idx] = skirt_w(D, Vp[c_idx], y_ref_sk, mode=m_sk_c)
            p.W = W_sk
        elif p.name in ("shoes", "boots", "sneakers", "clogs", "sandals", "shoe_trim") or (p.name == "strap" and float(Vp[:, 1].max()) < 0.25):
            # Smooth shin<->foot transition matching skin ankle weights across [0.02..0.135]
            V_ft = np.asarray(p.V, dtype=float)
            W_ft = np.array(p.W, dtype=float, copy=True)
            if skin_ps and any(len(sp.V) and sp.W is not None for sp in skin_ps):
                sk_ft_V = np.vstack([np.asarray(sp.V, dtype=float) for sp in skin_ps if len(sp.V) and sp.W is not None])
                sk_ft_W = np.vstack([np.asarray(sp.W, dtype=float) for sp in skin_ps if len(sp.V) and sp.W is not None])
                m_sk_lo = sk_ft_V[:, 1] <= 0.165
                if m_sk_lo.any():
                    s_v, s_w = sk_ft_V[m_sk_lo], sk_ft_W[m_sk_lo]
                    for i in np.nonzero(V_ft[:, 1] >= 0.056)[0]:
                        d2 = ((s_v - V_ft[i]) ** 2).sum(1)
                        j = int(np.argmin(d2))
                        if d2[j] < 0.0025:
                            W_ft[i] = s_w[j]
            ya_lo, ya_hi = ANKLE - 0.015, ANKLE + 0.053
            m_sh_hi = (V_ft[:, 1] > ya_hi) & ((W_ft[:, hi_sh_l] + W_ft[:, hi_sh_r] + W_ft[:, hi_ft_l] + W_ft[:, hi_ft_r]) > 0.72)
            for hi_sh, hi_ft in ((hi_sh_l, hi_ft_l), (hi_sh_r, hi_ft_r)):
                m_hi_s = m_sh_hi & ((W_ft[:, hi_sh] > 0.01) | (W_ft[:, hi_ft] > 0.01))
                if m_hi_s.any():
                    W_ft[m_hi_s, hi_sh] += W_ft[m_hi_s, hi_ft]
                    W_ft[m_hi_s, hi_ft] = 0.0
                m_lo_f = (V_ft[:, 1] < ya_lo) & ((W_ft[:, hi_sh] > 0.0) | (W_ft[:, hi_ft] > 0.0))
                if m_lo_f.any():
                    W_ft[m_lo_f, hi_ft] += W_ft[m_lo_f, hi_sh]
                    W_ft[m_lo_f, hi_sh] = 0.0
                s_af = W_ft[:, hi_sh] + W_ft[:, hi_ft]
                m_af = (V_ft[:, 1] >= ya_lo) & (V_ft[:, 1] <= ya_hi) & (s_af > 0.72) & ((W_ft[:, hi_sh] > 0.01) | (p.name in ("shoes", "boots", "sneakers", "clogs", "sandals", "shoe_trim")))
                if m_af.any():
                    u_a = np.clip((V_ft[m_af, 1] - ya_lo) / 0.068, 0.0, 1.0)
                    W_ft[m_af, hi_sh] = s_af[m_af] * u_a
                    W_ft[m_af, hi_ft] = s_af[m_af] * (1.0 - u_a)
            p.W = W_ft
        elif p.name in ("headwrap", "hair_bun", "hat", "helmet", "cap"):
            W_hw = np.zeros_like(p.W, dtype=float)
            W_hw[:, hi_hd] = 1.0
            p.W = W_hw
        elif p.name == "hair":
            m_hr_up = vy >= 1.38
            if m_hr_up.any():
                W_hr = np.array(p.W, dtype=float, copy=True)
                W_hr[m_hr_up] = 0.0
                W_hr[m_hr_up, hi_hd] = 1.0
                p.W = W_hr

    # 6. Sync tucked shirts, skirt overlays, inner tops, collars & trims onto supporting layers
    if not cs_ps and sk_ps and top_ps:
        sk_pts_f = np.vstack([np.asarray(p.V, dtype=float) for p in sk_ps if len(p.V) and p.W is not None])
        sk_W_f = np.vstack([np.asarray(p.W, dtype=float) for p in sk_ps if len(p.V) and p.W is not None])
        if len(sk_pts_f) == len(sk_W_f) and len(sk_pts_f):
            y_sk_hi_w = float(sk_pts_f[:, 1].max())
            sk_is_f = (sk_W_f[:, hi_f1] + sk_W_f[:, hi_f2]) > 0.005
            sk_is_b = (sk_W_f[:, hi_b1] + sk_W_f[:, hi_b2]) > 0.005
            sk_side_f = sk_is_f | ((~sk_is_b) & (sk_pts_f[:, 2] >= cz_p - 0.015))
            sk_side_b = sk_is_b | ((~sk_is_f) & (sk_pts_f[:, 2] <= cz_p + 0.015))
            for tp in top_ps:
                if tp.W is None or not len(tp.V) or float(tp.V[:, 1].min()) >= y_hip + 0.05:
                    continue
                Vt = np.asarray(tp.V, dtype=float)
                Wt = np.array(tp.W, dtype=float, copy=True)
                arm_t = (Wt[:, _ARM_MASK_BONES].sum(1) >= 0.35)
                has_fl_t = (Wt[:, hi_f1] + Wt[:, hi_f2] + Wt[:, hi_b1] + Wt[:, hi_b2]) > 0.005
                is_f_t = (Wt[:, hi_f1] + Wt[:, hi_f2]) > (Wt[:, hi_b1] + Wt[:, hi_b2])
                if has_fl_t.any():
                    # Long closed tunic over skirt (e.g. monk): evaluate exact analytic skirt_w directly (no Voronoi stairsteps!)
                    m_front_t = (~arm_t) & (Vt[:, 1] <= y_sk_hi_w + 0.005) & ((Wt[:, hi_f1] + Wt[:, hi_f2]) > 0.001) & (~((Wt[:, hi_b1] + Wt[:, hi_b2]) > 0.005))
                    m_back_t = (~arm_t) & (Vt[:, 1] <= y_sk_hi_w + 0.005) & ((Wt[:, hi_b1] + Wt[:, hi_b2]) > 0.001) & (~((Wt[:, hi_f1] + Wt[:, hi_f2]) > 0.005))
                    if m_front_t.any():
                        Wt[m_front_t] = skirt_w(D, Vt[m_front_t], y_sk_hi_w, mode="panel_f")
                    if m_back_t.any():
                        Wt[m_back_t] = skirt_w(D, Vt[m_back_t], y_sk_hi_w, mode="panel_b")
                    m_seam_t = (~arm_t) & (Vt[:, 1] >= y_sk_hi_w - 0.04) & (Vt[:, 1] <= y_sk_hi_w + 0.02)
                    if m_seam_t.any():
                        is_b_s = (Wt[:, hi_b1] + Wt[:, hi_b2]) > 0.005
                        is_f_s = (Wt[:, hi_f1] + Wt[:, hi_f2]) > 0.005
                        Wt = _edge_smooth_weights(Vt, tp.F, Wt, m_seam_t & (~is_b_s) & (is_f_s | (Vt[:, 2] >= cz_p - 0.01)), iters=20, max_grad=3.2)
                        Wt = _edge_smooth_weights(Vt, tp.F, Wt, m_seam_t & (~is_f_s) & (is_b_s | (Vt[:, 2] <= cz_p + 0.01)), iters=20, max_grad=3.2)
                    tp.W = Wt
                    continue
                m_ov = (~arm_t) & (Vt[:, 1] <= y_sk_hi_w - 0.004)
                for i in np.nonzero(m_ov)[0]:
                    if has_fl_t[i]:
                        same_side = sk_side_f if is_f_t[i] else sk_side_b
                    else:
                        same_side = np.ones(len(sk_pts_f), dtype=bool)
                    cand = np.nonzero(same_side)[0]
                    if not len(cand):
                        continue
                    d2 = ((sk_pts_f[cand] - Vt[i]) ** 2).sum(1)
                    js_rel = int(np.argmin(d2))
                    if d2[js_rel] < 0.0036:
                        js = int(cand[js_rel])
                        tw = float(np.clip((y_sk_hi_w - 0.004 - Vt[i, 1]) / 0.032, 0.0, 1.0))
                        Wt[i] = (1.0 - tw) * Wt[i] + tw * sk_W_f[js]
                is_b_post = (Wt[:, hi_b1] + Wt[:, hi_b2]) > 0.005
                is_f_post = (Wt[:, hi_f1] + Wt[:, hi_f2]) > 0.005
                m_trans = (~arm_t) & (Vt[:, 1] <= y_sk_hi_w + 0.02) & (Vt[:, 1] >= y_sk_hi_w - 0.05)
                if is_f_post.any():
                    Wt = _edge_smooth_weights(Vt, tp.F, Wt, m_trans & (~is_b_post) & (is_f_post | (Vt[:, 2] >= cz_p - 0.01)), iters=24, max_grad=3.2)
                is_f_post2 = (Wt[:, hi_f1] + Wt[:, hi_f2]) > 0.005
                is_b_post2 = (Wt[:, hi_b1] + Wt[:, hi_b2]) > 0.005
                if is_b_post2.any():
                    Wt = _edge_smooth_weights(Vt, tp.F, Wt, m_trans & (~is_f_post2) & (is_b_post2 | (Vt[:, 2] <= cz_p + 0.01)), iters=24, max_grad=3.2)
                tp.W = Wt
    inner_ps = [p for p in D.pieces if p.name == "inner_top" and len(p.V) and p.W is not None]
    if inner_ps and (top_ps or cs_ps):
        ref_t_pts = np.vstack([np.asarray(p.V, dtype=float) for p in (top_ps + cs_ps) if len(p.V) and p.W is not None])
        ref_t_W = np.vstack([np.asarray(p.W, dtype=float) for p in (top_ps + cs_ps) if len(p.V) and p.W is not None])
        if len(ref_t_pts) == len(ref_t_W) and len(ref_t_pts):
            for ip_p in inner_ps:
                Vi = np.asarray(ip_p.V, dtype=float)
                Wi = np.array(ip_p.W, dtype=float, copy=True)
                arm_i = _arm_w(ip_p, Wi) >= 0.35
                for i in np.nonzero((~arm_i) & (Vi[:, 1] >= 0.90))[0]:
                    d2 = ((ref_t_pts - Vi[i]) ** 2).sum(1)
                    jt = int(np.argmin(d2))
                    if d2[jt] < 0.0020:
                        Wi[i] = ref_t_W[jt]
                ip_p.W = _edge_smooth_weights(Vi, ip_p.F, Wi, (Vi[:, 1] >= 0.90) & (~arm_i), iters=24, max_grad=2.6)
    if skin_ps and any(len(sp.V) and sp.W is not None for sp in skin_ps):
        sk_nk_V = np.vstack([np.asarray(sp.V, dtype=float) for sp in skin_ps if len(sp.V) and sp.W is not None])
        sk_nk_W = np.vstack([np.asarray(sp.W, dtype=float) for sp in skin_ps if len(sp.V) and sp.W is not None])
        m_n_sk = (sk_nk_V[:, 1] >= y_neck - 0.04) & (sk_nk_V[:, 1] <= y_neck + 0.08) & (np.abs(sk_nk_V[:, 0]) < 0.095)
        if m_n_sk.any():
            nV_sk, nW_sk = sk_nk_V[m_n_sk], sk_nk_W[m_n_sk]
            for np_p in D.pieces:
                if np_p.name not in ("top", "inner_top", "collar", "binding", "necklace", "scarf", "scarf_tail", "scarf_tails", "scarf_red", "strap", "lanyard", "stethoscope") or np_p.W is None or not len(np_p.V):
                    continue
                Vn = np.asarray(np_p.V, dtype=float)
                Wn = np.array(np_p.W, dtype=float, copy=True)
                arm_n = _arm_w(np_p, Wn) >= 0.35
                y_cut_nk = (y_neck - 0.045) if np_p.name in ("strap", "lanyard", "stethoscope") else (y_neck - 0.03)
                m_nr = (~arm_n) & (Vn[:, 1] >= y_cut_nk) & (np.abs(Vn[:, 0]) < 0.088)
                if m_nr.any():
                    for i in np.nonzero(m_nr)[0]:
                        jn = int(np.argmin(((nV_sk - Vn[i]) ** 2).sum(1)))
                        tn = float(np.clip((Vn[i, 1] - y_cut_nk) / 0.045, 0.0, 1.0)) * float(np.clip((0.088 - abs(Vn[i, 0])) / 0.028, 0.0, 1.0))
                        Wn[i] = (1.0 - tn) * Wn[i] + tn * nW_sk[jn]
                    np_p.W = _edge_smooth_weights(Vn, np_p.F, Wn, (Vn[:, 1] >= y_neck - 0.06) & (~arm_n), iters=24, max_grad=3.4)
    if tucked_tops and tr_ps:
        tr_pts_f = np.vstack([np.asarray(p.V, dtype=float) for p in tr_ps if len(p.V)])
        tr_W_f = np.vstack([np.asarray(p.W, dtype=float) for p in tr_ps if len(p.V) and p.W is not None])
        if len(tr_pts_f) == len(tr_W_f):
            for tp, m_tr_k, y_tr_hi in tucked_tops:
                if tp.W is None:
                    continue
                Vt = np.asarray(tp.V, dtype=float)
                Wt = np.array(tp.W, dtype=float, copy=True)
                m_sync = m_tr_k & (Vt[:, 1] <= y_tr_hi - 0.004)
                for i in np.nonzero(m_sync)[0]:
                    jt = int(np.argmin(((tr_pts_f - Vt[i]) ** 2).sum(1)))
                    tw = float(np.clip((y_tr_hi - 0.004 - Vt[i, 1]) / 0.040, 0.0, 1.0))
                    Wt[i] = (1.0 - tw) * Wt[i] + tw * tr_W_f[jt]
                tp.W = Wt

    base_shells = [p for p in D.pieces if p.name in ("top", "coat_skirt", "vest", "skirt", "apron", "collar", "trousers", "panel_f", "panel_b") and len(p.V) and p.W is not None]
    if base_shells:
        def _build_ref(names):
            vs, ws = [], []
            for p in D.pieces:
                if p.name not in names or not len(p.V) or p.W is None:
                    continue
                m_ok_r = _arm_w(p) < 0.35
                if m_ok_r.any():
                    vs.append(np.asarray(p.V, dtype=float)[m_ok_r])
                    ws.append(np.asarray(p.W, dtype=float)[m_ok_r])
            if not vs:
                return None, None
            return np.vstack(vs), np.vstack(ws)
        ref_upper = _build_ref(("top", "vest", "collar", "coat_skirt"))
        ref_waist = _build_ref(("apron", "skirt", "top", "vest", "coat_skirt", "trousers"))
        ref_apron = _build_ref(("apron",))
        ref_tr = _build_ref(("trousers",))
        ref_all = _build_ref(("apron", "top", "vest", "coat_skirt", "skirt", "collar", "trousers"))
        rigid_trims = {"button", "pocket_btn", "buckle", "badge_115", "badge_115_cross", "medals", "rank", "chest_badge", "epaulette_btn"}
        flex_trims = {"pocket", "pocket_flap", "placket", "piping", "stethoscope", "lapel", "tie", "zipper",
                      "reflective_trim", "vest_stripe", "patch", "sash", "sash_trim", "belt", "strap", "scarf",
                      "scarf_knot", "scarf_tail", "scarf_tails"}
        for p in D.pieces:
            if p.name not in rigid_trims and p.name not in flex_trims or not len(p.V) or not len(p.F):
                continue
            Vp = np.asarray(p.V, dtype=float)
            if p.name in ("strap", "buckle") and float(Vp[:, 1].max()) < 0.25:
                continue
            if p.name in ("piping", "strap") and float(Vp[:, 2].max()) < cz_p - 0.12:
                continue
            # Pick nearest appropriate carrier shell
            if p.name in ("pocket", "pocket_flap", "pocket_btn") and ap_ps and float(Vp[:, 1].max()) < y_waist + 0.04 and ref_apron[0] is not None:
                rV, rW = ref_apron
                is_cargo = False
            elif p.name in ("piping", "strap") and ap_ps and float(Vp[:, 2].min()) > cz_p - 0.02 and float(Vp[:, 1].min()) > y_waist - 0.10 and ref_apron[0] is not None:
                rV, rW = ref_apron
                is_cargo = False
            elif p.name in ("pocket", "pocket_flap", "pocket_btn") and ref_tr[0] is not None and float(Vp[:, 1].max()) < y_hip - 0.03:
                rV, rW = ref_tr
                is_cargo = True
            elif p.name in ("button", "badge_115", "badge_115_cross", "placket", "piping", "stethoscope", "lapel", "tie", "medals", "rank", "chest_badge", "epaulette_btn") and ref_upper[0] is not None:
                rV, rW = ref_upper
                is_cargo = False
            elif p.name in ("buckle", "sash", "sash_trim", "belt") and ref_waist[0] is not None:
                rV, rW = ref_waist
                is_cargo = False
            else:
                rV, rW = ref_all
                is_cargo = False
            if rV is None:
                continue
            if p.name in rigid_trims:
                # Split small rigid buttons/buckles by connected component and bind rigidly to centroid weight
                n_v = len(Vp)
                adj = [[] for _ in range(n_v)]
                for f in p.F:
                    for a, b in zip(f, f[1:] + f[:1]):
                        adj[int(a)].append(int(b)); adj[int(b)].append(int(a))
                seen = [False] * n_v
                W_out = np.zeros((n_v, HU.NB), dtype=float)
                for i in range(n_v):
                    if seen[i]:
                        continue
                    q = [i]; seen[i] = True; comp = [i]
                    while q:
                        u = q.pop()
                        for v in adj[u]:
                            if not seen[v]:
                                seen[v] = True; q.append(v); comp.append(v)
                    c_idx = np.asarray(comp, dtype=int)
                    ctr = Vp[c_idx].mean(0)
                    j = int(np.argmin(((rV - ctr) ** 2).sum(1)))
                    W_out[c_idx] = rW[j]
                p.W = W_out
            else:
                # Flex overlays sync smoothly to their supporting carrier weights
                W_out = np.array(p.W, dtype=float, copy=True) if p.W is not None else np.zeros((len(Vp), HU.NB), dtype=float)
                if p.name in ("strap",):
                    if float(Vp[:, 1].max()) >= y_waist - 0.05:
                        rVw, rWw = _build_ref(("apron", "top", "collar", "trousers")) if ap_ps else _build_ref(("top", "collar", "trousers"))
                        if rVw is not None:
                            for i in range(len(Vp)):
                                W_out[i] = rWw[int(np.argmin(((rVw - Vp[i]) ** 2).sum(1)))]
                        p.W = _edge_smooth_weights(Vp, p.F, W_out, np.ones(len(Vp), dtype=bool), iters=48, max_grad=2.6)
                        continue
                    elif ap_ps:
                        y_ap_top = max(float(ap.V[:, 1].max()) for ap in ap_ps if len(ap.V))
                        p.W = skirt_w(D, Vp, y_ap_top, mode="apron")
                        continue
                elif p.name in ("sash", "sash_trim", "belt") and (sk_ps or ap_ps):
                    # Use smooth unified waist curve above flap pivot and analytic skirt curve below
                    y_s_top = max(float(sp.V[:, 1].max()) for sp in (sk_ps if sk_ps else ap_ps) if len(sp.V))
                    m_sb_c = ("panel_f" if float(Vp[:, 2].mean()) >= cz_p else "panel_b") if sk_ps else ("panel_f" if float(Vp[:, 1].min()) < y_waist - 0.14 and float(Vp[:, 2].mean()) >= cz_p else "apron")
                    W_out = skirt_w(D, Vp, y_s_top, mode=m_sb_c)
                    if float(Vp[:, 1].min()) >= 0.86:
                        u_sb = np.clip((Vp[:, 1] - 0.86) / 0.28, 0.0, 1.0)
                        t_sb = u_sb * u_sb * (3.0 - 2.0 * u_sb)
                        W_out = np.zeros((len(Vp), HU.NB), dtype=float)
                        W_out[:, hi_h] = 1.0 - t_sb
                        W_out[:, hi_sp] = t_sb
                    p.W = W_out
                    continue
                else:
                    is_arm_t = (_arm_w(p) >= 0.45) if p.src is not None else np.zeros(len(Vp), dtype=bool)
                    for i in range(len(Vp)):
                        if not is_arm_t[i]:
                            W_out[i] = rW[int(np.argmin(((rV - Vp[i]) ** 2).sum(1)))]
                if p.name in ("lapel", "placket", "piping", "stethoscope", "pocket", "pocket_flap", "tie") and not (p.name == "piping" and float(Vp[:, 2].min()) < -0.20):
                    m_post_ch = (np.abs(Vp[:, 0]) < 0.098) & ((Vp[:, 2] > cz_p + 0.020) | (Vp[:, 1] >= y_neck - 0.05)) & (Vp[:, 1] >= 1.04)
                    if m_post_ch.any() and ((W_out[m_post_ch, hi_ua_l] + W_out[m_post_ch, hi_ua_r]) > 0.0).any():
                        W_out[m_post_ch, hi_sp] += W_out[m_post_ch, hi_ua_l] + W_out[m_post_ch, hi_ua_r]
                        W_out[m_post_ch, hi_ua_l] = 0.0
                        W_out[m_post_ch, hi_ua_r] = 0.0
                if p.name == "piping" and float(Vp[:, 2].min()) < -0.20:
                    W_out.fill(0.0)
                    W_out[:, hi_sp] = 1.0
                p.W = _edge_smooth_weights(Vp, p.F, W_out, (Vp[:, 1] >= (0.30 if is_cargo else 0.78)) & (Vp[:, 1] <= 1.35), iters=240 if is_cargo else 48, max_grad=1.6 if is_cargo else 2.6)
        if top_ps:
            t_v_l, t_w_l = [], []
            _FA_B_S = (hi_fa_l, hi_fa_r, HU.BI["hand_L"], HU.BI["hand_R"])
            for tp in top_ps + inner_ps:
                if not len(tp.V) or tp.W is None:
                    continue
                Wtp = np.asarray(tp.W, dtype=float)
                m_nt = ((Wtp[:, _FA_B_S].sum(1) < 0.05) & ((Wtp[:, hi_ua_l] + Wtp[:, hi_ua_r]) < 0.55))
                if m_nt.any():
                    t_v_l.append(np.asarray(tp.V, dtype=float)[m_nt])
                    t_w_l.append(Wtp[m_nt])
            if t_v_l:
                t_pts_n, t_W_n = np.vstack(t_v_l), np.vstack(t_w_l)
                for cs_p in cs_ps:
                    if not len(cs_p.V) or cs_p.W is None:
                        continue
                    Vcs = np.asarray(cs_p.V, dtype=float)
                    Wcs = np.array(cs_p.W, dtype=float, copy=True)
                    m_cs_w = Vcs[:, 1] >= y_waist - 0.024
                    for i in np.nonzero(m_cs_w)[0]:
                        d2 = ((t_pts_n - Vcs[i]) ** 2).sum(1)
                        j_t = int(np.argmin(d2))
                        if d2[j_t] < 0.0025:
                            Wcs[i] = t_W_n[j_t]
                    cs_p.W = _edge_smooth_weights(Vcs, cs_p.F, Wcs, Vcs[:, 1] >= y_waist - 0.045, iters=32, max_grad=2.8)
                sync_names = ("lapel", "collar", "binding", "scarf_red", "scarf", "scarf_tails", "scarf_knot", "backpack_strap", "lanyard", "vest")
                for cp_n in D.pieces:
                    if cp_n.name not in sync_names or cp_n.W is None or not len(cp_n.V):
                        continue
                    Vc_n = np.asarray(cp_n.V, dtype=float)
                    Wc_n = np.array(cp_n.W, dtype=float, copy=True)
                    arm_cn = _arm_w(cp_n, Wc_n) >= 0.45
                    y_lo_sync = 0.72 if cp_n.name == "vest" else -9.0
                    y_hi_sync = (y_neck - 0.045) if cp_n.name in ("scarf", "scarf_red", "lanyard") else 9.0
                    m_sync_cn = (~arm_cn) & (Vc_n[:, 1] >= y_lo_sync) & (Vc_n[:, 1] <= y_hi_sync)
                    for i in np.nonzero(m_sync_cn)[0]:
                        d2 = ((t_pts_n - Vc_n[i]) ** 2).sum(1)
                        j_t = int(np.argmin(d2))
                        if d2[j_t] < 0.0036:
                            Wc_n[i] = t_W_n[j_t]
                    cp_n.W = _edge_smooth_weights(Vc_n, cp_n.F, Wc_n, (~arm_cn) & (Vc_n[:, 1] <= y_hi_sync), iters=28, max_grad=3.4)


def dress(cid, bid, fn, meta):
    """The pieces of one character (hair included unless the body's hair is swappable)."""
    V, scale = body(bid)
    try:
        from npc_faces_64 import apply_face_profile
        V, face_prof = apply_face_profile(V, bid, cid, scale, HEAD_TOP, head_fit(bid)[0])
    except ImportError:
        face_prof = None
    D = HU.Dresser(V)
    D.morphs = HU.morph_deltas(1.0 / scale)
    if face_prof is not None:
        D.beard = float(face_prof["beard"])
        D.aged = bool(face_prof["aged"])
    else:
        D.beard = 0.22 if BODIES[bid]["gender"] > 0.5 and BODIES[bid]["age"] >= 0.5 else 0
        D.aged = BODIES[bid]["age"] >= 0.8
    _install_trunk_nearest_w(D)
    fn(D)
    if any(p.name == "headwrap" for p in D.pieces):
        meta["headwrap"] = True
    if bid not in SWAP or meta.get("headwrap") or meta.get("hair") == "shaved":
        under_hat = bool(meta["hat"] and meta["hat"] != "hat_nonla")
        under_nonla = (meta["hat"] == "hat_nonla")
        hair(D, meta["hair"], meta["hair_col"], cover=True, female=BODIES[bid]["gender"] < 0.5, under_hat=under_hat, under_nonla=under_nonla)
    # no skin deep under the hair (every swappable style covers the shaved scalp): decimated skin cannot poke through
    mask, *_ = D.scalp(front=0.014, nape=0.010, sides=0.028)
    D.covered |= HU.erode(mask, D.B.nbr, 3)
    D.skin()
    D.eyes()
    _stabilize_garment_rigging(D)
    return D, scale


def head_fit(bid):
    """Hat placement for a body: (dy, s, dz) = head top offset, max width/depth scale vs reference, and upper-skull Z center shift."""
    V, _ = body(bid)
    B = HU.base()
    hv = V[B.body][B.W18[B.body, HU.BI["head"]] > 0.5]
    hr = SK["V"][B.body][B.W18[B.body, HU.BI["head"]] > 0.5]
    y_top = float(hv[:, 1].max())
    hv_up = hv[hv[:, 1] > y_top - 0.12]
    hr_up = _hv_top
    w = (hv_up[:, 0].max() - hv_up[:, 0].min()) / (hr_up[:, 0].max() - hr_up[:, 0].min())
    d = (hv_up[:, 2].max() - hv_up[:, 2].min()) / (hr_up[:, 2].max() - hr_up[:, 2].min())
    z_c = 0.5 * float(hv_up[:, 2].min() + hv_up[:, 2].max())
    return float(y_top - HEAD_TOP), float(max(w, d) * 1.005), float(z_c - HEAD_Z_REF)


# --- props: plain meshes made in the bind pose and hung on a bone (extras.bone) --------------------------------------
FUN = "people-fun"  # the lazy part (tools/chars_split.py) with fun mode's clips, the dash and the glider: fetched at first need


PROPS = []


def prop(name, bone, note, file=None):
    """file: a lazy part (tools/chars_split.py) that carries it instead of people-base."""
    def deco(fn):
        PROPS.append((name, bone, fn, note, file))
        return fn
    return deco


CANE = 0.8  # the stick's length below the hand


def hand_at(side="R"):
    h = REST["hand_" + side]
    return h.x, h.y - GRIP, h.z


@prop("prop_cane", "hand_R", f"walking stick held in the right hand; its tip touches the ground when the wrist is {CANE + GRIP:.3f} m up")
def p_cane(A):
    x, y, z = hand_at()
    A.add(cyl(0.012, 0.012, CANE, 6), "#6b4f35", M(x, y - CANE / 2 + 0.005, z))
    A.add(sweep([(x, y + 0.01, z), (x, y + 0.05, z + 0.03), (x, y + 0.045, z + 0.09)], 0.014, 6), "#6b4f35")


HOE_L = 1.2


@prop("prop_hoe", "hand_R", "cuốc (hoe): the handle runs along the hand's +z, the blade hangs at its end")
def p_hoe(A):
    x, y, z = hand_at()
    A.add(cyl(0.018, 0.018, HOE_L + 0.15, 6), "#8a6a45", M(x, y, z + HOE_L / 2 - 0.075, pi / 2, 0, 0))
    A.add(box(0.18, 0.22, 0.02), "#5b5f63", M(x, y - 0.1, z + HOE_L - 0.02), bev=0.006)
    A.add(box(0.05, 0.06, 0.06), "#4a4e52", M(x, y - 0.01, z + HOE_L - 0.02))


SHOULDER_TOP = (-0.11, REST["head"].y + 0.0, 0.0)  # where the pole rests (right trapezius), bind pose


@prop("prop_ganh", "spine", "đòn gánh: a bamboo pole on the right shoulder with two baskets of fruit")
def p_ganh(A):
    x, y, z0 = SHOULDER_TOP
    y += 0.025
    A.add(cyl(0.022, 0.018, 1.6, 6), "#c9a65a", M(x, y, z0, pi / 2, 0, 0))
    for z in (-0.7, 0.7):
        for a in range(3):
            t = a * 2 * pi / 3
            A.add(cyl(0.004, 0.004, 0.62, 4), "#7a6a4a", M(x + sin(t) * 0.1, y - 0.33, z + cos(t) * 0.1, cos(t) * 0.16, 0, -sin(t) * 0.16))
        A.add(lathe([(0.12, 0), (0.22, 0.06), (0.25, 0.17), (0.23, 0.17), (0, 0.02)], 14), "#b88f4e", M(x, y - 0.82, z))
        for k in range(6):
            t = k * 1.1
            A.add(sphere(0.045, 7, 5), ("#e2a02b", "#7fb24a", "#d9472b")[k % 3], M(x + sin(t) * 0.1, y - 0.64 + (k % 2) * 0.03, z + cos(t) * 0.1))


def _brow_visor(rx_r, rz_r, y0, reach, droop=0.014, ang_half=0.88, thick=0.006, n=13):
    """Curved peak visor built in the hat rim's own local frame (y=y0, ellipse rx_r × rz_r) so it always welds flush."""
    v_ang = [(-ang_half + 2.0 * ang_half * k / (n - 1)) for k in range(n)]
    v_V, v_F = [], []
    for a in v_ang:
        ca, sa = cos(a), sin(a)
        x0, z0 = rx_r * sa, rz_r * ca
        edge_f = max(0.0, cos(a * 0.85)) ** 0.72
        r_ext = reach * edge_f
        v_V.extend([
            (x0 * 0.94, y0 - thick * 0.35, z0 - 0.005),
            (x0 + sa * 0.008, y0 - droop * edge_f - thick * 0.45, z0 + r_ext),
            (x0 + sa * 0.008, y0 - droop * edge_f + thick * 0.45, z0 + r_ext),
            (x0 * 0.94, y0 + thick * 0.65, z0 - 0.005),
        ])
    for k in range(n - 1):
        for i in range(4):
            i2 = (i + 1) % 4
            v_F.append((k * 4 + i, (k + 1) * 4 + i, (k + 1) * 4 + i2, k * 4 + i2))
    v_F.extend([(0, 3, 2, 1), ((n - 1) * 4, (n - 1) * 4 + 1, (n - 1) * 4 + 2, (n - 1) * 4 + 3)])
    return v_V, v_F


def _kepi_hat(A, crown_col, band_col="#b82824"):
    """Tailored Công an / CSGT kepi: contoured elliptical rim, red band, gold piping/chin cord, gently flared crown & star wreath."""
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.002
    M_hat = M(0, t - 0.062, zc, -0.05, 0, 0)
    A.add(cyl(1.0, 0.98, 0.018, 20), "#1b1c20", M_hat @ M(0, 0.0, 0, 0, 0, 0, 0.086, 1.0, 0.108))
    A.add(cyl(1.01, 0.99, 0.025, 20), band_col, M_hat @ M(0, 0.019, 0, 0, 0, 0, 0.087, 1.0, 0.109))
    A.add(cyl(1.01, 1.01, 0.0038, 20), "#e0b844", M_hat @ M(0, 0.008, 0, 0, 0, 0, 0.089, 1.0, 0.111))
    cr_prof = [(0.086, 0.030), (0.098, 0.058), (0.102, 0.075), (0.095, 0.082), (0.0, 0.085)]
    A.add(lathe(cr_prof, 20), crown_col, M_hat @ M(0, 0, 0.004, -0.05, 0, 0, 0.96, 1.0, 1.13))
    c_ang = [(-0.92 + 1.84 * k / 10) for k in range(11)]
    A.add(sweep([(0.088 * sin(a), 0.010, 0.111 * cos(a)) for a in c_ang], 0.0028, 5), "#e0b844", M_hat)
    A.add(cyl(0.014, 0.014, 0.005, 12), "#e0b844", M_hat @ M(0, 0.026, 0.110, pi / 2 - 0.05, 0, 0, 0.92, 1.0, 1.18))
    A.add(cyl(0.008, 0.008, 0.0045, 10), "#c8262a", M_hat @ M(0, 0.026, 0.112, pi / 2 - 0.05, 0, 0))
    A.add(sphere(0.0045, 6, 4), "#f0c848", M_hat @ M(0, 0.026, 0.114, 0, 0, 0, 1.0, 1.0, 0.5))
    A.add(_brow_visor(0.086, 0.108, y0=-0.004, reach=0.044, droop=0.014, ang_half=0.86, thick=0.006), "#16171a", M_hat)


@prop("hat_nonla", "head", "nón lá: seated conical palm-leaf hat resting cleanly over the crown with snug elliptical bamboo headband, inner bamboo hoops (vành nón), leaf ribs, holding rings & chin ribbon knot bow")
def p_nonla(A):
    t, zc = HEAD_TOP, HEAD_Z_REF
    M_nl = M(0, t - 0.092, zc, -0.06, 0, 0)
    prof = [
        (0.0, 0.148),
        (0.100, 0.074),
        (0.198, 0.002),
        (0.201, -0.003),
        (0.195, -0.006),
        (0.190, -0.002),
        (0.095, 0.068),
        (0.0, 0.138),
    ]
    A.add(lathe(prof, 14), "#e6d3a0", M_nl)
    # Snug elliptical inner bamboo headband hugging forehead & crown (zero floating ring)
    A.add(lathe([(0.076, 0.022), (0.080, 0.022), (0.080, 0.040), (0.076, 0.040)], 12), "#9f844e", M_nl @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    # Delicate inner bamboo rim & mid bracing hoops (vành nón) inside the cone underside (clear of head/ears)
    for r_in, y_in, dr_in, dy_in in ((0.186, 0.001, 0.004, 0.0035), (0.132, 0.041, 0.0024, 0.0022)):
        A.add(lathe([(r_in, y_in - dy_in), (r_in + dr_in, y_in), (r_in, y_in + dy_in)], 12), "#b69250", M_nl)
    for k in range(8):
        a = 2 * pi * (k + 0.5) / 8
        L = sqrt(0.198 ** 2 + 0.146 ** 2)
        tilt = atan2(0.198, 0.146)
        A.add(cyl(0.0018, 0.0011, L, 4), "#c9b277" if k % 2 else "#d9c590",
              M_nl @ M(sin(a) * 0.099, 0.075, cos(a) * 0.099, 0, a, 0) @ M(0, 0, 0.0011, -tilt, 0, 0))
    for k in range(1, 5):
        r = 0.197 * (1 - k / 5)
        A.add(lathe([(r + 0.0018, 0.146 * k / 5 - 0.0022), (r - 0.0022, 0.146 * k / 5 + 0.0022)], 12), "#cdb67c", M_nl)
    # Silk chin ribbons anchored inside the cone with delicate tie loops + chin knot bow (clear of head/ears/neck)
    for sx in (1, -1):
        A.add(sphere(0.0040, 5, 4), "#8a2f3a", M_nl @ M(sx * 0.088, 0.030, 0.002))
        rib = [
            (sx * 0.083, t - 0.066, zc - 0.003),
            (sx * 0.078, t - 0.118, zc + 0.009),
            (sx * 0.062, t - 0.165, zc + 0.025),
            (sx * 0.033, t - 0.198, zc + 0.042),
            (0.0,        t - 0.212, zc + 0.051),
        ]
        A.add(sweep(rib, 0.0022, 4), "#8a2f3a")
    A.add(sphere(0.0052, 6, 4), "#9e3340", M(0.0, t - 0.212, zc + 0.052, 0, 0, 0, 1.2, 0.9, 0.8))
    for sx in (1, -1):
        A.add(box(0.011, 0.005, 0.0030), "#8a2f3a", M(sx * 0.008, t - 0.211, zc + 0.053, -0.15, sx * 0.20, sx * -0.25))
        A.add(box(0.0042, 0.014, 0.0025), "#8a2f3a", M(sx * 0.006, t - 0.220, zc + 0.051, 0.10, sx * 0.15, sx * 0.28))


@prop("hat_helmet", "head", "mũ bảo hiểm nửa đầu: compact ABS half-shell motorbike helmet (paint-tinted) with inner liner, welded peak visor, vents & chin strap")
def p_helmet(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.065, zc, -0.06, 0, 0)
    prof_out = [(0.0, 0.092), (0.041, 0.086), (0.070, 0.066), (0.086, 0.035), (0.090, 0.0),
                (0.084, -0.003), (0.080, 0.033), (0.064, 0.060), (0.036, 0.078), (0.0, 0.083)]
    A.add(lathe(prof_out, 18), W, M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.21), tint=1)
    A.add(cyl(1.0, 1.0, 0.009, 18), "#1f2126", M_sh @ M(0, 0.002, 0, 0, 0, 0, 0.091, 1.0, 0.111))
    for sx in (1, -1):
        A.add(sweep([(sx * 0.027, 0.067, 0.055), (sx * 0.029, 0.080, 0.027), (sx * 0.029, 0.086, 0.0), (sx * 0.029, 0.078, -0.031), (sx * 0.027, 0.064, -0.056)], 0.0030, 5), "#24272c", M_sh)
    A.add(_brow_visor(0.090, 0.109, y0=0.002, reach=0.035, droop=0.009, ang_half=0.84, thick=0.0055), "#222428", M_sh)
    for sx in (1, -1):
        ch_str = [
            (sx * 0.082, t - 0.078, zc + 0.002),
            (sx * 0.080, t - 0.124, zc + 0.015),
            (sx * 0.063, t - 0.165, zc + 0.030),
            (sx * 0.035, t - 0.196, zc + 0.043),
            (0.0,        t - 0.206, zc + 0.049),
        ]
        A.add(sweep(ch_str, 0.0028, 4), "#1d1f24")
    A.add(box(0.020, 0.0085, 0.011), "#2b2e34", M(0.0, t - 0.206, zc + 0.049, -0.32, 0, 0))
    A.add(box(0.008, 0.0060, 0.012), "#b82e2a", M(0.0, t - 0.206, zc + 0.050, -0.32, 0, 0))


@prop("hat_helmet_34", "head", "mũ bảo hiểm 3/4: contoured wraparound open-face motorbike helmet (paint-tinted) with sleek jaw-hugging cheek skirt, arched brow visor & snug buckled chinstrap")
def p_helmet_34(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.068, zc, -0.04, 0, 0)
    prof_34 = [(0.0, 0.095), (0.043, 0.089), (0.074, 0.068), (0.090, 0.034), (0.094, 0.0),
               (0.088, -0.004), (0.083, 0.031), (0.068, 0.062), (0.039, 0.081), (0.0, 0.087)]
    A.add(lathe(prof_34, 14), W, M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.21), tint=1)
    # Raised (+4mm), thinned (4.4mm) bevelled-lip inner forehead liner strip tucked cleanly inside shell rim
    prof_liner = [(0.0840, 0.0038), (0.0865, 0.0024), (0.0898, 0.0024), (0.0916, 0.0038), (0.0916, 0.0068), (0.0845, 0.0068)]
    A.add(lathe(prof_liner, 14), "#1b1d22", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.20))
    # Sleek contoured wraparound 3/4 nape & jaw-hugging cheek skirt welded 8mm into upper shell (zero side slit gap)
    n_ang = 13
    angs = np.linspace(-1.82, 1.82, n_ang)  # 0 = rear -Z, ±pi/2 = ears, ±1.82 = front brow blend
    for is_liner in (False, True):
        rows_sk = (0.0, 0.52, 1.0)
        V_sk, F_sk = [], []
        for u_r in rows_sk:
            for a_s in angs:
                aa = abs(a_s)
                # Deeper around ears/jaw angle (aa ~ 1.0..1.45), tapering cleanly to 0 at front brow (1.82)
                ear_w = exp(-((aa - 1.18) / 0.44) ** 2)
                front_t = np.clip((1.82 - aa) / 0.36, 0.0, 1.0)
                drop = -0.008 + (0.032 + 0.020 * ear_w) * front_t * u_r
                # Contour inward along cheek/jaw below ear without protruding boxily
                in_tuck = 1.0 - (0.065 + 0.035 * ear_w) * (u_r ** 1.15) * front_t
                rx_base = (0.088 if is_liner else 0.094) * in_tuck
                rz_base = (0.109 if is_liner else 0.114) * (1.0 - 0.025 * u_r * front_t)
                phi = pi + a_s
                V_sk.append((rx_base * sin(phi), -drop, rz_base * cos(phi)))
        n_v = len(V_sk)
        off_t = 0.0045 if is_liner else 0.0050
        V_in = [(p[0] * (1.0 - off_t / 0.09), p[1] + 0.001, p[2] * (1.0 - off_t / 0.11)) for p in V_sk]
        V_all = V_sk + V_in
        nr = len(rows_sk)
        for kr in range(nr - 1):
            for ka in range(n_ang - 1):
                i0 = kr * n_ang + ka
                F_sk.append((i0, i0 + 1, i0 + n_ang + 1, i0 + n_ang))
                F_sk.append((i0 + n_v, i0 + n_ang + n_v, i0 + n_ang + 1 + n_v, i0 + 1 + n_v))
        for ka in range(n_ang - 1):
            b0 = (nr - 1) * n_ang + ka
            F_sk.append((b0, b0 + 1, b0 + 1 + n_v, b0 + n_v))
        A.add((V_all, F_sk), "#1b1d22" if is_liner else W, M_sh, tint=(0 if is_liner else 1))
    # Contoured arched dark-smoked brow shield wrapping +4mm outside shell front
    v_ang = [(-0.88 + 1.76 * k / 12) for k in range(13)]
    v_V, v_F = [], []
    rx_s, rz_s = 0.098, 0.118
    for a in v_ang:
        ca, sa = cos(a), sin(a)
        arch = max(0.0, ca) ** 0.72
        x, z = rx_s * sa, rz_s * ca
        v_V.extend([
            (x * 1.03, -0.0045 + 0.0065 * (1.0 - arch), z * 1.03),
            (x * 0.99, 0.013 + 0.017 * arch, z * 1.01 - 0.003),
            (x * 0.96, 0.013 + 0.017 * arch, z * 0.98 - 0.003),
            (x * 0.99, -0.0045 + 0.0065 * (1.0 - arch), z * 0.99),
        ])
    for k in range(12):
        for i in range(4):
            i2 = (i + 1) % 4
            v_F.append((k * 4 + i, (k + 1) * 4 + i, (k + 1) * 4 + i2, k * 4 + i2))
    v_F.extend([(0, 3, 2, 1), (48, 49, 50, 51)])
    A.add((v_V, v_F), "#1d2630", M_sh)
    for sx in (1, -1):
        ch_str = [
            (sx * 0.083, t - 0.104, zc + 0.004),
            (sx * 0.078, t - 0.132, zc + 0.016),
            (sx * 0.062, t - 0.168, zc + 0.031),
            (sx * 0.034, t - 0.197, zc + 0.043),
            (0.0,        t - 0.206, zc + 0.048),
        ]
        A.add(sweep(ch_str, 0.0028, 4), "#1d1f24")
    A.add(box(0.020, 0.0085, 0.011), "#2b2e34", M(0.0, t - 0.206, zc + 0.048, -0.32, 0, 0))
    A.add(box(0.008, 0.0060, 0.012), "#b82e2a", M(0.0, t - 0.206, zc + 0.049, -0.32, 0, 0))


@prop("hat_cap", "head", "snug baseball cap (paint-tinted) with anatomical elliptical crown & welded curved peak visor")
def p_cap(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.064, zc, -0.05, 0, 0)
    prof_cap = [(0.0, 0.095), (0.041, 0.090), (0.070, 0.070), (0.086, 0.036), (0.090, 0.0),
                (0.083, -0.002), (0.079, 0.029), (0.062, 0.058), (0.0, 0.079)]
    A.add(lathe(prof_cap, 18), W, M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24), tint=1)
    A.add(cyl(1.0, 1.0, 0.006, 18), "#1f2228", M_sh @ M(0, 0.0, 0, 0, 0, 0, 0.088, 1.0, 0.109))
    A.add(sphere(0.0075, 8, 5), W, M_sh @ M(0, 0.096, 0, 0, 0, 0, 1.0, 0.65, 1.0), tint=1)
    A.add(_brow_visor(0.089, 0.110, y0=0.001, reach=0.056, droop=0.012, ang_half=0.82, thick=0.005), W, M_sh, tint=1)


@prop("hat_police", "head", "mũ kê-pi công an: tailored olive crown, red cap band, gold piping & chin cord, star wreath emblem, glossy black peak visor")
def p_police(A):
    _kepi_hat(A, "#5b6c43", "#b82824")


@prop("hat_csgt", "head", "mũ kê-pi CSGT: warm goldenrod/tan crown, red cap band, gold piping & chin cord, star wreath emblem, glossy black peak visor")
def p_csgt(A):
    _kepi_hat(A, "#b89c5e", "#b82824")


@prop("hat_military", "head", "mũ cối QĐND: classic olive-drab rounded pith helmet with contoured manifold brim, visible leather hatband, chin strap, crown rivet, and QĐND red-gold star")
def p_military(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.062, zc, -0.04, 0, 0)
    n_seg = 16
    angs = [2 * pi * k / n_seg for k in range(n_seg)]
    V_m, F_m = [], []
    # Contoured manifold oval pith helmet shell: crown -> waist -> sloped brim -> rounded bound lip -> inner brim underside
    crown_rings = (
        (0.030, 0.036, 0.085),
        (0.062, 0.074, 0.068),
        (0.082, 0.098, 0.042),
        (0.089, 0.107, 0.016),
        (0.090, 0.109, 0.007),
    )
    for rx_r, rz_r, y_r in crown_rings:
        for a in angs:
            V_m.append((rx_r * sin(a), y_r, rz_r * cos(a)))
    # Gently swept oval brim: slightly wider/lower at front brow & rear nape, cleanly tucked over temples
    brim_spec = (
        (0.111, 0.132, -0.002, -0.005),  # outer brim upper slope
        (0.116, 0.138, -0.006, -0.005),  # rounded rolled edge outer peak
        (0.113, 0.135, -0.009, -0.005),  # rolled edge lower lip
        (0.086, 0.105, 0.004,  -0.001),  # inner brim underside welded inside head cavity
    )
    for rx_b, rz_b, y_b, fb_dip in brim_spec:
        for a in angs:
            ca2 = cos(a) * cos(a)
            y_c = y_b + fb_dip * ca2
            V_m.append((rx_b * sin(a), y_c, rz_b * cos(a)))
    n_rings = len(crown_rings) + len(brim_spec)
    for r in range(n_rings - 1):
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            i0 = r * n_seg
            F_m.append((i0 + k, i0 + k2, i0 + n_seg + k2, i0 + n_seg + k))
    top_i = len(V_m)
    V_m.append((0.0, 0.090, 0.0))
    for k in range(n_seg):
        F_m.append((k, (k + 1) % n_seg, top_i))
    A.add((V_m, F_m), "#4e5d3a", M_sh)
    # Visible proud outer leatherette hatband hugging crown-to-brim junction
    A.add(cyl(1.0, 1.0, 0.0095, n_seg), "#3c2b1e", M_sh @ M(0, 0.011, 0, 0, 0, 0, 0.091, 1.0, 0.110))
    A.add(cyl(0.007, 0.007, 0.006, 8), "#3e4a2e", M_sh @ M(0, 0.090, 0))
    A.add(cyl(0.013, 0.013, 0.004, 10), "#d62828", M_sh @ M(0, 0.036, 0.104, pi / 2 - 0.18, 0, 0))
    A.add(sphere(0.0055, 6, 4), "#e8c040", M_sh @ M(0, 0.036, 0.106, 0, 0, 0, 1.0, 1.0, 0.5))
    c_ang = [(-0.88 + 1.76 * k / 8) for k in range(9)]
    A.add(sweep([(0.095 * sin(a), 0.008, 0.114 * cos(a)) for a in c_ang], 0.0026, 5), "#422f20", M_sh)


@prop("hat_militia", "head", "mũ sao vuông dân quân tự vệ: navy peaked field cap with centered gold-bordered DQTV square star emblem")
def p_militia(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.063, zc, -0.04, 0, 0)
    prof_g = [(0.089, 0.0), (0.087, 0.036), (0.076, 0.066), (0.058, 0.079), (0.0, 0.082)]
    A.add(lathe(prof_g, 20), "#1f3256", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    A.add(cyl(1.0, 1.0, 0.012, 20), "#172542", M_sh @ M(0, 0.005, 0, 0, 0, 0, 0.090, 1.0, 0.111))
    A.add(_brow_visor(0.089, 0.110, y0=0.001, reach=0.048, droop=0.012, ang_half=0.84, thick=0.0055), "#152238", M_sh)
    A.add(hs_bevel(box(0.022, 0.022, 0.004), 0.0015, 1), "#e0b844", M_sh @ M(0.0, 0.035, 0.106, -0.14, 0, 0))
    A.add(hs_bevel(box(0.017, 0.017, 0.004), 0.0012, 1), "#1b3466", M_sh @ M(0.0, 0.035, 0.108, -0.14, 0, 0))
    A.add(sphere(0.0055, 6, 4), "#e8c852", M_sh @ M(0.0, 0.035, 0.110, 0, 0, 0, 1.0, 1.0, 0.5))


@prop("hat_hard", "head", "hard hat (worker / engineer / electrician): ABS safety shell (paint-tinted), dark inner harness rim, crown ribs & welded peak visor")
def p_hard(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.062, zc, -0.04, 0, 0)
    prof_h = [(0.0, 0.090), (0.040, 0.086), (0.070, 0.068), (0.088, 0.038), (0.093, 0.0),
              (0.087, -0.003), (0.081, 0.034), (0.064, 0.062), (0.036, 0.078), (0.0, 0.082)]
    A.add(lathe(prof_h, 18), W, M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.21), tint=1)
    A.add(cyl(1.0, 1.0, 0.009, 18), W, M_sh @ M(0, 0.002, 0, 0, 0, 0, 0.095, 1.0, 0.115), tint=1)
    A.add(cyl(1.0, 1.0, 0.011, 16), "#24262b", M_sh @ M(0, -0.002, 0, 0, 0, 0, 0.084, 1.0, 0.104))
    for x_rib, r_rad, h_off in ((0.0, 0.0075, 0.0025), (-0.026, 0.0045, 0.001), (0.026, 0.0045, 0.001)):
        rib = [((x_rib), (0.090 + h_off) * cos((-0.86 + 1.72 * k / 8) * 0.65),
                (0.112 + h_off) * sin(-0.86 + 1.72 * k / 8) * 0.85) for k in range(9)]
        A.add(sweep(rib, r_rad, 5), W, M_sh, tint=1)
    A.add(_brow_visor(0.094, 0.114, y0=0.002, reach=0.040, droop=0.011, ang_half=0.86, thick=0.0055), W, M_sh, tint=1)


@prop("hat_fire", "head", "mũ cứu hỏa PCCC: crimson protective helmet with central crown crest, contoured duck-tail brim, reflective stripe, wraparound neck shroud & face visor")
def p_fire(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.063, zc, -0.04, 0, 0)
    n_seg = 16
    angs = [2 * pi * k / n_seg for k in range(n_seg)]
    V_m, F_m = [], []
    angs = [2 * pi * k / n_seg for k in range(n_seg)]
    V_f, F_f = [], []
    dome_rings = (
        (0.034, 0.040, 0.092),
        (0.068, 0.080, 0.073),
        (0.088, 0.104, 0.044),
        (0.094, 0.111, 0.012),
    )
    for rx_r, rz_r, y_r in dome_rings:
        for a in angs:
            V_f.append((rx_r * sin(a), y_r, rz_r * cos(a)))
    # Sculpted wraparound brim with arched front brow, smooth side transition & flared rear duck-tail neck guard
    for step_b in range(4):
        for a in angs:
            ca, sa = cos(a), sin(a)
            rear_k = max(0.0, -ca) ** 1.35
            front_k = max(0.0, ca) ** 1.2
            if step_b == 0:  # outer brim flare
                rx_b = 0.106 + 0.008 * rear_k
                rz_b = 0.123 + 0.015 * rear_k + 0.004 * front_k
                y_b = 0.002 + 0.002 * front_k - 0.012 * rear_k
            elif step_b == 1:  # rolled rim peak
                rx_b = 0.110 + 0.010 * rear_k
                rz_b = 0.127 + 0.018 * rear_k + 0.005 * front_k
                y_b = -0.001 + 0.002 * front_k - 0.015 * rear_k
            elif step_b == 2:  # rolled rim underside
                rx_b = 0.107 + 0.009 * rear_k
                rz_b = 0.124 + 0.016 * rear_k + 0.004 * front_k
                y_b = -0.004 + 0.002 * front_k - 0.017 * rear_k
            else:  # inner brim cavity edge
                rx_b = 0.088
                rz_b = 0.106
                y_b = 0.005 - 0.007 * rear_k
            V_f.append((rx_b * sa, y_b, rz_b * ca))
    n_rings = len(dome_rings) + 4
    for r in range(n_rings - 1):
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            i0 = r * n_seg
            F_f.append((i0 + k, i0 + k2, i0 + n_seg + k2, i0 + n_seg + k))
    top_i = len(V_f)
    V_f.append((0.0, 0.097, 0.0))
    for k in range(n_seg):
        F_f.append((k, (k + 1) % n_seg, top_i))
    A.add((V_f, F_f), "#c82622", M_sh)
    A.add(hs_bevel(box(0.019, 0.023, 0.160), 0.005, 1), "#b01f1c", M_sh @ M(0, 0.088, 0))
    # Contoured reflective yellow safety stripe hugged flush outside lower dome above brim
    A.add(cyl(1.01, 0.99, 0.0095, n_seg), "#e8d430", M_sh @ M(0, 0.019, 0, 0, 0, 0, 0.095, 1.0, 0.112))
    # Seamless wraparound Nomex neck shroud tucked cleanly inside rear duck-tail brim
    sh_ang = [pi + (-1.70 + 3.40 * k / 8) for k in range(9)]
    sh_V, sh_F = [], []
    for k_r, (ry, rx_n, rz_n) in enumerate(((-0.005, 0.093, 0.111), (-0.038, 0.102, 0.120), (-0.075, 0.110, 0.128))):
        for a_s in sh_ang:
            sh_V.append((rx_n * sin(a_s), ry, rz_n * cos(a_s)))
    for k_r in range(2):
        for k_c in range(8):
            i0 = k_r * 9 + k_c
            sh_F.append((i0, i0 + 1, i0 + 10, i0 + 9))
    sh_n = len(sh_V)
    sh_V_out = [(p[0] * 1.02, p[1], p[2] * 1.02) for p in sh_V]
    sh_V_in = [(p[0] * 0.96, p[1], p[2] * 0.96) for p in sh_V]
    sh_V = sh_V_out + sh_V_in
    sh_F = sh_F + [tuple(i + sh_n for i in reversed(f)) for f in sh_F]
    for k_c in range(8):
        b0, b1 = 18 + k_c, 18 + k_c + 1
        sh_F.append((b0, b0 + sh_n, b1 + sh_n, b1))
    A.add((sh_V, sh_F), "#22252b", M_sh)
    A.add(_brow_visor(0.095, 0.115, y0=-0.001, reach=0.038, droop=0.013, ang_half=0.86, thick=0.0050), "#22303c", M_sh)


@prop("hat_chef", "head", "mũ bếp trưởng: fitted white headband with 14 vertical pleats & softly domed toque crown")
def p_chef(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.062, zc, -0.03, 0, 0)
    A.add(cyl(1.0, 1.0, 0.032, 22), "#e9e7e0", M_sh @ M(0, 0.014, 0, 0, 0, 0, 0.088, 1.0, 0.109))
    prof_c = [(0.087, 0.028, 0.0), (0.092, 0.056, 0.055), (0.092, 0.086, 0.065), (0.076, 0.106, 0.045), (0.046, 0.115, 0.015), (0.0, 0.118, 0.0)]
    n_seg = 28
    cV, cF = [], []
    for k_r, (rad_c, y_c, amp) in enumerate(prof_c):
        if k_r == len(prof_c) - 1:
            c_top = len(cV)
            cV.append((0.0, y_c, 0.0))
        else:
            for j_s in range(n_seg):
                a_c = 2 * pi * j_s / n_seg
                r_pl = rad_c * (1.0 + amp * cos(14 * a_c))
                cV.append((r_pl * sin(a_c), y_c, r_pl * 1.22 * cos(a_c)))
    for k_r in range(len(prof_c) - 2):
        for j_s in range(n_seg):
            j2 = (j_s + 1) % n_seg
            i0 = k_r * n_seg
            cF.append((i0 + j_s, i0 + j2, i0 + n_seg + j2, i0 + n_seg + j_s))
    last_r = (len(prof_c) - 2) * n_seg
    for j_s in range(n_seg):
        cF.append((last_r + j_s, last_r + (j_s + 1) % n_seg, c_top))
    A.add((cV, cF), "#f6f5f1", M_sh)


@prop("hat_surgical", "head", "mũ phẫu thuật: crisp white scrub cap with sky-blue trim band & tailored rear bun pouch")
def p_surgical(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.065, zc, -0.05, 0, 0)
    prof_s = [(0.088, 0.0), (0.087, 0.032), (0.076, 0.060), (0.048, 0.077), (0.0, 0.081)]
    A.add(lathe(prof_s, 20), "#f5f7f9", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.26))
    A.add(cyl(1.0, 1.0, 0.015, 20), "#4e98c8", M_sh @ M(0, 0.006, 0, 0, 0, 0, 0.089, 1.0, 0.112))
    A.add(sphere(0.050, 12, 8), "#f5f7f9", M_sh @ M(0, 0.002, -0.086, 0, 0, 0, 0.96, 0.88, 0.88))


@prop("hat_sunhat", "head", "mũ tai bèo / rộng vành: woven khaki safari/sunhat with dark ribbon band, floppy wide brim & braided chin cord with wooden toggle")
def p_sunhat(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.062, zc, -0.05, 0, 0)
    prof_sun = [(0.155, -0.020), (0.125, -0.008), (0.093, 0.002), (0.090, 0.048), (0.075, 0.078), (0.0, 0.089)]
    A.add(lathe(prof_sun, 12), "#cdb37a", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    A.add(lathe([(0.089, -0.001), (0.155, -0.020)], 12), "#bf9f68", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    A.add(lathe([(0.094, 0.002), (0.0935, 0.017)], 12), "#3a2e24", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    # Smooth 8-sided braided chin cord (dihedral < 46deg so normals share cleanly) + wooden toggle
    cord_pts = [
        (0.086, t - 0.062, zc + 0.012),
        (0.079, t - 0.120, zc + 0.028),
        (0.060, t - 0.174, zc + 0.045),
        (0.000, t - 0.215, zc + 0.057),
        (-0.060, t - 0.174, zc + 0.045),
        (-0.079, t - 0.120, zc + 0.028),
        (-0.086, t - 0.062, zc + 0.012),
    ]
    pts_c = np.asarray(cord_pts, dtype=float)
    n_cp, seg_c, r_c = len(pts_c), 8, 0.0021
    Vc, Fc = [], []
    for i in range(n_cp):
        tg = pts_c[min(n_cp - 1, i + 1)] - pts_c[max(0, i - 1)]
        tg /= max(np.linalg.norm(tg), 1e-9)
        up = np.array([0.0, 0.0, 1.0]) if abs(tg[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
        b1 = np.cross(tg, up); b1 /= max(np.linalg.norm(b1), 1e-9)
        b2 = np.cross(tg, b1)
        for s in range(seg_c):
            a = 2.0 * pi * s / seg_c
            fl = r_c * (1.0 + 0.08 * cos(3.0 * a + i * 1.45))
            Vc.append(tuple(pts_c[i] + b1 * (fl * cos(a)) + b2 * (fl * sin(a))))
    for i in range(n_cp - 1):
        for s in range(seg_c):
            s2 = (s + 1) % seg_c
            Fc.append((i * seg_c + s, i * seg_c + s2, (i + 1) * seg_c + s2, (i + 1) * seg_c + s))
    A.add((Vc, Fc), "#7b6548")
    A.add(sphere(0.0044, 8, 3), "#4a3726", M(0.0, t - 0.215, zc + 0.057, 0.15, 0, 0, 1.0, 1.4, 0.9))


def _eyewear_frames(A, style="rect", frame_col="#23262c", lens_col=None):
    """Build anatomical spectacles or contoured Wayfarer sunglasses seated cleanly across SK nose bridge & ears."""
    ey, ez, z_f = 1.4605, 0.1415, HEAD_Z_REF
    if style == "round":
        for sx in (1, -1):
            cx = sx * 0.0285
            ring = [(cx + 0.0175 * cos(2 * pi * k / 14), ey + 0.0165 * sin(2 * pi * k / 14), z_f + (ez - z_f)) for k in range(15)]
            A.add(sweep(ring, 0.0020, 5), frame_col)
        A.add(sweep([(-0.011, ey + 0.002, ez), (0.0, ey + 0.005, ez + 0.001), (0.011, ey + 0.002, ez)], 0.0020, 5), frame_col)
    elif style == "sunglasses":
        fw, fh = 0.039, 0.023
        for sx in (1, -1):
            cx = sx * 0.0295
            x0, x1, y0, y1 = cx - fw * 0.5, cx + fw * 0.5, ey - fh * 0.5, ey + fh * 0.5
            zin, zout = ez + 0.001, ez - 0.0045
            zL, zR = (zout, zin) if sx > 0 else (zin, zout)
            pts = [
                (x0 - (0.002 if sx < 0 else 0.0), y1 + 0.001, zL),
                (x1 + (0.002 if sx > 0 else 0.0), y1 + 0.001, zR),
                (x1 - (0.001 if sx > 0 else 0.0), y0 + 0.002, zR - 0.001),
                (x0 + (0.001 if sx < 0 else 0.0), y0 + 0.002, zL - 0.001),
                (x0 - (0.002 if sx < 0 else 0.0), y1 + 0.001, zL),
            ]
            A.add(sweep(pts, 0.0026, 6), frame_col)
            # Curved glossy smoked Wayfarer lens shell + subtle reflection glint strip
            lV = [
                (x0 + 0.001, y1, zL - 0.0005), (x1 - 0.001, y1, zR - 0.0005),
                (x1 - 0.002, y0 + 0.003, zR - 0.0015), (x0 + 0.002, y0 + 0.003, zL - 0.0015),
            ]
            lV, lF = two_sided(lV, [(0, 3, 2, 1)], back=0.0018)
            A.add((lV, lF), lens_col or "#0b0d12")
            A.add(sweep([(cx - 0.006 * sx, y1 - 0.004, 0.5 * (zL + zR) + 0.0008),
                         (cx + 0.007 * sx, y0 + 0.006, 0.5 * (zL + zR) + 0.0002)], 0.0010, 4), "#2c3442")
        A.add(hs_bevel(box(0.024, 0.0055, 0.005), 0.0012, 1), frame_col, M(0.0, ey + 0.007, ez + 0.0012))
    else:
        fw, fh = 0.036, 0.021
        for sx in (1, -1):
            cx = sx * 0.0290
            x0, x1, y0, y1 = cx - fw * 0.5, cx + fw * 0.5, ey - fh * 0.5, ey + fh * 0.5
            pts = [(x0, y1, ez), (x1, y1, ez), (x1, y0, ez), (x0, y0, ez), (x0, y1, ez)]
            A.add(sweep(pts, 0.0018, 5), frame_col)
        A.add(hs_bevel(box(0.022, 0.0045, 0.004), 0.001, 1), frame_col, M(0.0, ey + 0.006, ez + 0.0005))
    # Temple arms sweeping cleanly outside cheekbones and hooking over ears
    x_hinge = 0.0495 if style == "sunglasses" else 0.0465
    z_hinge = ez - 0.004 if style == "sunglasses" else ez - 0.002
    for sx in (1, -1):
        arm = [(sx * x_hinge, ey + 0.003, z_hinge),
               (sx * 0.070, ey + 0.005, ez - 0.045),
               (sx * 0.076, ey + 0.007, z_f + 0.004),
               (sx * 0.075, ey - 0.012, z_f - 0.022)]
        A.add(sweep(arm, 0.0022 if style == "sunglasses" else 0.0019, 5), frame_col)


@prop("prop_glasses_rect", "head", "rectangular slate-gunmetal reading glasses seated over eyes and ears")
def p_glasses_rect(A):
    _eyewear_frames(A, "rect", "#24272e")


@prop("prop_glasses_round", "head", "round tortoise/gold scholarly wire glasses seated over eyes and ears")
def p_glasses_round(A):
    _eyewear_frames(A, "round", "#8a683a")


@prop("prop_sunglasses", "head", "matte-black Wayfarer sunglasses with glossy dark smoked lenses")
def p_sunglasses(A):
    _eyewear_frames(A, "sunglasses", "#18191e", "#12151c")


HATS = ["hat_nonla", "hat_helmet", "hat_cap"]  # = logic.js LOOK.hat (1..3; 0 none)

# the glider's bar (bind pose, character space): the hands of the glide clip hold it overhead, a little ahead
BAR_Y, BAR_Z, BAR_W = 1.70, 0.1, 0.62


@prop("glider", "spine", "fun mode's glider (people-fun): a kite-wing in the colours of the national flag (red, one large "
      "yellow five-pointed star on top and under it, its point forward) on bamboo ribs, arched over the head on four "
      "cords to a bamboo bar held in both hands", file=FUN)
def p_glider(A):
    span, chord, up, arch = 3.4, 1.05, 1.25, 0.32  # m: across, front to back, the bar to the wing's middle, the arch's rise
    pitch = 0.35  # rad: the nose up, the trailing edge down (a wing's angle of attack): the chase camera behind and a
    cv = Vector((0, -chord * sin(pitch), -chord * cos(pitch)))  # little below sees its top, the star upright
    n = 8  # panels across
    top = BAR_Y + up
    def edge(t):  # the wing's leading-edge point across t ∈ [-1, 1]: an arch, the tips lower and a little back
        return Vector((t * span / 2, top + arch * (1 - t * t) - arch, BAR_Z + 0.12 - 0.18 * t * t))
    for k in range(n):
        t0, t1 = -1 + 2 * k / n, -1 + 2 * (k + 1) / n
        a, b = edge(t0), edge(t1)
        c, d = b + cv, a + cv
        dn = Vector((0, -0.012, 0))  # (a thin closed slab: seen from above and from below)
        A.add(loft([[tuple(a), tuple(b), tuple(b + dn), tuple(a + dn)], [tuple(d), tuple(c), tuple(c + dn), tuple(d + dn)]]), "#da251d")
    def surf(x, z):  # the canopy's top at (x, z): the arch across, the pitch front to back
        e = edge(x / (span / 2))
        return e.y + (e.z - z) * cv.y / -cv.z
    R, z0 = 0.46, BAR_Z + 0.12 - chord * cos(pitch) / 2 - 0.02  # the star: outer radius, centre mid-chord; a point forward
    ring = [(sin(k * pi / 5) * (R if k % 2 == 0 else R * 0.382), z0 + cos(k * pi / 5) * cos(pitch) * (R if k % 2 == 0 else R * 0.382))
            for k in range(10)]  # (+z), so it reads upright from behind, above and below (a regular star has no handedness);
    # its plan squeezed by cos(pitch) front to back, so on the pitched wing it is regular
    for off in (0.008, -0.012 - 0.016):  # a thin slab on the top surface, and one under the bottom (faces wound outward)
        dz = 0.004
        lay = lambda h: [(x, surf(x, z) + off + h, z) for x, z in ring]  # noqa: E731
        c0, c1 = (0.0, surf(0, z0) + off, z0), (0.0, surf(0, z0) + off + dz, z0)
        lo, hi = lay(0), lay(dz)
        V = [c0, *lo, c1, *hi]
        F = [(0, 1 + (i + 1) % 10, 1 + i) for i in range(10)] + [(11, 12 + i, 12 + (i + 1) % 10) for i in range(10)]
        F += [(1 + i, 1 + (i + 1) % 10, 12 + (i + 1) % 10, 12 + i) for i in range(10)]
        A.add((V, F), "#ffff00")
    for t in (-1, -0.5, 0.5, 1):  # bamboo ribs front to back (none down the middle: the star), the spar along the front
        p = edge(t)
        A.add(sweep([tuple(p + Vector((0, 0.012, 0.02))), tuple(p + cv * 1.02 + Vector((0, 0.012, 0)))], 0.012, 5), "#b98f4a")
    A.add(sweep([tuple(edge(-1 + 2 * i / 16) + Vector((0, 0.015, 0.01))) for i in range(17)], 0.016, 5), "#a87d3c")
    A.add(cyl(0.017, 0.017, BAR_W + 0.12, 6), "#c9a65a", M(0, BAR_Y, BAR_Z, 0, 0, pi / 2))  # the bar
    for sx in (1, -1):  # the cords: each bar end to the wing, two a side (front and back of the chord)
        e = Vector((sx * BAR_W / 2, BAR_Y, BAR_Z))
        for t, f in ((sx * 0.75, 0.15), (sx * 0.3, 0.6)):
            w = edge(t) + cv * f + Vector((0, -0.04, 0))
            A.add(sweep([tuple(e), tuple(w)], 0.006, 4), "#3a2f28")


# ================================================= poses and IK ======================================================
class Pose:
    def __init__(self):
        self.q = {b: Quaternion() for b in BI}
        self.hip = REST["hips"].copy()
        self.wp, self.wr = {}, {}
        self.curl(0.22)  # relaxed hands

    def curl(self, g, sides="LR", thumb=None):
        """Close the fingers: g 0 open … 1 a fist round a handle (the thumb `thumb`, default g). Fingers flex about the
        hand's z (the palm faces the body's midline in the bind pose), the thumb across the palm."""
        t = g if thumb is None else thumb
        for s in sides:
            sx = 1 if s == "L" else -1
            for k, f in enumerate(HU.FINGERS[1:]):
                spread = (k - 1.5) * 0.04 * (1 - g)
                self.q[f"{f}_1_{s}"] = E(spread, 0, -sx * 1.35 * g)
                self.q[f"{f}_2_{s}"] = E(0, 0, -sx * 1.6 * g)
            self.q[f"thumb_1_{s}"] = E(0, -sx * 0.7 * t, -sx * 0.35 * t)
            self.q[f"thumb_2_{s}"] = E(0, 0, -sx * 0.8 * t)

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

    def limb(self, upper, lower, end, target, lens, pole, front_sign, end_rot=None, clamp=False, soft=0.0):
        self.fk()
        P = self.wp[upper]
        a, b = lens
        d = Vector(target) - P
        L = d.length
        if soft and L > a + b - soft:  # (a soft reach: near full stretch the elbow's angle runs away with the distance)
            target = P + d * ((a + b - soft * exp(-(L - (a + b - soft)) / soft)) / L)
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
        # both bones keep the limb plane's normal as their x axis (the knee / elbow a hinge about it), so their twist is
        # continuous: the front projected on each bone flipped it 180° in one key whenever the bone crossed the front
        # axis (a sprint's heel kicked up behind, a hand brought up to the mouth)
        x = (dn.cross(pn) * -front_sign).normalized()
        self.world_rot(upper, frame(up, x.cross(-up)))
        self.world_rot(lower, frame(lo, x.cross(-lo)))
        if end_rot is not None:
            self.world_rot(end, end_rot)

    def leg(self, side, ankle, pitch=0.0, clamp=False):
        self.fk()
        pole = self.wr["hips"] @ Vector((0, 0, 1))
        self.limb("thigh_" + side, "shin_" + side, "foot_" + side, ankle, LEG, pole, 1, E(pitch), clamp)

    def arm(self, side, hand, pole=None, hand_rot=None, clamp=False, soft=0.0):
        sx = 1 if side == "L" else -1
        self.fk()
        pole = self.wr["spine"] @ (pole or Vector((sx * 0.5, -0.1, -1)).normalized())
        self.limb("upperarm_" + side, "forearm_" + side, "hand_" + side, hand, ARM, pole, -1, hand_rot, clamp, soft)

    def flaps(self):
        """Front/back panels and wrapped skirts clear thighs and angled seated/stride shins smoothly."""
        self.fk()
        ang, sh_ang, h = [], [], self.wr["hips"]
        for s in "LR":
            d = (h.inverted() @ self.wr["thigh_" + s]) @ Vector((0, -1, 0))  # (in the hips' frame: a roll turns them over)
            ang.append(atan2(d.z, -d.y))
            ds = (h.inverted() @ self.wr["shin_" + s]) @ Vector((0, -1, 0))
            sh_ang.append(atan2(ds.z, -ds.y))
        fwd = max(max(ang), 0.0)
        bck = max(-min(ang), 0.0)
        shin_fwd = max(max(sh_ang), 0.0)
        shin_bck = max(-min(sh_ang), 0.0)
        t_se = smooth((fwd - 0.45) / 0.95)
        t_sh = smooth((shin_fwd - 0.38) / 0.22)
        f1_walk = -(fwd * 1.08 + 0.025)
        f1_car = -min(1.64, fwd * 1.02 + 0.06)
        f1_bike = -min(1.88, fwd * 1.18 + 0.22)
        f1_seat = f1_bike * (1.0 - t_sh) + f1_car * t_sh
        f1 = f1_walk * (1.0 - t_se) + f1_seat * t_se
        wf2_walk = f1_walk + max(-0.20, min(1.05, -f1_walk * 0.56))
        wf2_car = -min(0.84, max(fwd * 0.50, shin_fwd - 0.10))
        wf2_bike = -min(1.48, max(fwd * 0.96 + 0.10, shin_fwd + 0.14))
        w_f2 = wf2_walk * (1.0 - t_se) + (wf2_bike * (1.0 - t_sh) + wf2_car * t_sh) * t_se
        f2 = max(-0.20, min(2.10, w_f2 - f1))
        b1 = min(1.05, max(bck * 1.02 + 0.04, (shin_bck * 0.56 + 0.06) if shin_bck > 0.22 else 0.04))
        if bck > 0.22 or shin_bck > 0.25:
            w_b2 = min(1.42, max(b1 * 0.80, shin_bck + 0.18))
            b2 = max(-0.45, min(0.75, w_b2 - b1))
        else:
            b2 = -b1 * 0.45
        self.world_rot("flap_F", h @ E(f1))
        self.world_rot("flap_B", h @ E(b1))
        self.q["flap_F2"] = E(f2)
        self.q["flap_B2"] = E(b2)


def frame(direction, front):
    """World rotation of a limb bone pointing along `direction` (its rest points down -y, front +z)."""
    y = -direction.normalized()
    z = (front - y * front.dot(y)).normalized()
    x = y.cross(z)
    return Matrix((x, y, z)).transposed().to_quaternion()


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def foot_path(u, D, sigma, lift, z0=0.0, heel=0.0, strike=0.0, path=()):
    """Ankle (z, y, pitch) at gait phase u. Stance (u < sigma): the foot is fixed on the ground while the body passes
    over it at a constant speed (D per stance): it lands on the heel (toes up by `strike`, rolling down about the heel),
    stands flat, then lifts the heel about the ball of the foot (pitch `heel`) before toe-off. Swing returns in an
    arc. Positive pitch = heel up. path (a sprint): the swing instead runs a smooth curve through these (w, z, y) ankle
    points, w = share of the swing (the heel kicked up behind, the knee driven forward, the shin reaching down)."""
    u %= 1.0

    def stance(w):
        z = z0 + D / 2 - D * w
        if w < 0.15 and strike:
            p = -strike * (1 - smooth(w / 0.15))
            return z - HEEL + HEEL * cos(p) + ANKLE * sin(p), ANKLE * cos(p) - HEEL * sin(p), p
        p = heel * smooth((w - 0.6) / 0.4)
        return z + TOE + ANKLE * sin(p) - TOE * cos(p), ANKLE * cos(p) + TOE * sin(p), p
    if u < sigma:
        return stance(u / sigma)
    w = (u - sigma) / (1 - sigma)
    za, ya, pa = stance(1.0)
    zb, yb, pb = stance(0.0)
    p = pa + (pb - pa) * smooth(w / 0.8)
    if path:
        k = [(0.0, za, ya)] + list(path) + [(1.0, zb, yb)]
        i = max(j for j in range(len(k) - 1) if k[j][0] <= w)
        (w0, *a), (w1, *b) = k[i], k[i + 1]
        t = (w - w0) / (w1 - w0)
        def tan(j, c):  # Catmull-Rom slope per unit w at knot j
            lo, hi = k[max(j - 1, 0)], k[min(j + 1, len(k) - 1)]
            return (hi[c] - lo[c]) / (hi[0] - lo[0])
        h = [2 * t ** 3 - 3 * t * t + 1, t ** 3 - 2 * t * t + t, -2 * t ** 3 + 3 * t * t, t ** 3 - t * t]
        z, y = (h[0] * a[c - 1] + h[1] * (w1 - w0) * tan(i, c) + h[2] * b[c - 1] + h[3] * (w1 - w0) * tan(i + 1, c) for c in (1, 2))
        return z, y, p
    k = 0.5 - 0.5 * cos(pi * w)
    return za + (zb - za) * k, ya + (yb - ya) * w + lift * sin(pi * w) ** 0.6, p


def place_legs(s, feet, reach_margin=0.004, swing=()):
    """feet: {side: (ankle Vector, pitch)}; lowers the hips until every ankle is in reach, then solves both legs. Sides
    in `swing` (in the air) never lower the hips: past reach, that leg straightens toward its target."""
    R = LEG[0] + LEG[1] - reach_margin
    for _ in range(3):
        s.fk()
        drop = 0.0
        for side, (an, _) in feet.items():
            if side in swing:
                continue
            P = s.wp["thigh_" + side]
            dx, dz = an.x - P.x, an.z - P.z
            ymax = an.y + sqrt(max(R * R - dx * dx - dz * dz, 0.0))
            drop = max(drop, P.y - ymax)
        if drop <= 1e-6:
            break
        s.hip.y -= drop + 1e-4
    for side, (an, pitch) in feet.items():
        s.leg(side, an, pitch, clamp=side in swing)


# --- the vehicle layouts the seated clips are made for (the vehicles below are built around them) --------------------
KB = 1.18  # bikes are modelled at 0.85 × and exported at real size (× KB)
BIKE0 = dict(seat=(0, 0.66, -0.15), foot_y=0.32, foot=(0.14, 0.3), grip=(0.25, 0.9, 0.16), lean=0.18)  # model units
BIKE = dict(seat=tuple(round(c * KB, 4) for c in BIKE0["seat"]), foot_y=round(BIKE0["foot_y"] * KB, 4),
            foot=tuple(round(c * KB, 4) for c in BIKE0["foot"]), grip=tuple(round(c * KB, 4) for c in BIKE0["grip"]), lean=BIKE0["lean"])
CAR = dict(seat_h=0.17, floor=0.05, foot=(0.13, 0.6), grip=(0.15, 0.36, 0.33), recline=-0.2, wheel_c=(0.0, 0.36, 0.33))  # rel. seat
SEAT_HIP = 0.09  # hip joint above the seat surface
CLIPS = []


def clip(name, T, fps=24, n=None, **meta):
    """n: key count per cycle instead of fps (gaits: a multiple that lands keys on every foot's stance start and end)."""
    def deco(fn):
        CLIPS.append((name, T, n / T if n else fps, fn, meta))
        return fn
    return deco


def gait(u, stride, sigma, lift, hip_y, bob, peak, lean=0.05, twist=0.08, arm=0.35, elbow=0.25, width=0.09, z0=0.0, heel=0.4, strike=0.25, path=(), arm0=0.0, pump=0.3):
    s = Pose()
    D = stride * sigma
    sw = sin(2 * pi * u)
    s.hip = Vector((-0.014 * sw, hip_y + bob * cos(4 * pi * (u - peak)), 0))
    c = cos(2 * pi * u)
    s.q["hips"] = E(0, -twist * c, -0.028 * sw)
    s.q["spine"] = E(lean, 2 * twist * c, 0.032 * sw)
    s.q["head"] = E(-lean * 0.6, -twist * c, 0)
    feet, swing = {}, set()
    for side, ph, sx in (("L", 0.0, 1), ("R", 0.5, -1)):
        z, y, p = foot_path(u + ph, D, sigma, lift, z0, heel, strike, path)
        feet[side] = (Vector((sx * width, y, z)), p)
        if path and (u + ph) % 1.0 >= sigma:
            swing.add(side)
    place_legs(s, feet, swing=swing)
    s.q["upperarm_L"] = E(arm0 + arm * c, 0, 0.220)  # + = back; arm0: swing biased back (clear skirts & hips)
    s.q["upperarm_R"] = E(arm0 - arm * c, 0, -0.220)
    s.q["forearm_L"] = E(-elbow - pump * arm * max(0, -c), 0, 0)  # pump: the elbow bends more as the arm comes forward
    s.q["forearm_R"] = E(-elbow - pump * arm * max(0, c), 0, 0)
    s.curl(0.36, "L")
    s.curl(0.44, "R", thumb=0.40)
    return s


def stand(u, drop=0.008, sway=0.012, stoop=0.0, back=0.0, width=0.105):
    s = Pose()
    s.hip = Vector((0.015 + sway * sin(2 * pi * u), HIP - drop + 0.004 * sin(4 * pi * u), -back))
    s.q["hips"] = E(0, 0.03, -0.028 - 0.016 * sin(2 * pi * u))
    s.q["spine"] = E(0.015 + stoop + 0.012 * sin(4 * pi * u), -0.03, 0.028 + 0.016 * sin(2 * pi * u))
    s.q["head"] = E(-stoop * 0.7 + 0.03 * sin(4 * pi * u + 1), 0.3 * sin(2 * pi * u) * smooth(abs(sin(2 * pi * u)) * 2), 0)
    place_legs(s, {"L": (Vector((width, ANKLE, 0.032)), 0.0), "R": (Vector((-width, ANKLE, -0.024)), 0.0)})
    s.q["upperarm_L"] = E(0.02 + 0.032 * sin(2 * pi * u + 1), 0.04, 0.225 + 0.012 * sin(4 * pi * u))
    s.q["upperarm_R"] = E(-0.02 + 0.032 * sin(2 * pi * u - 1), -0.04, -0.225 - 0.012 * sin(4 * pi * u))
    s.q["forearm_L"] = E(-0.22 - 0.03 * sin(4 * pi * u), 0, 0)
    s.q["forearm_R"] = E(-0.26 - 0.03 * sin(4 * pi * u + 0.5), 0, 0)
    s.curl(0.38, "L")
    s.curl(0.46, "R", thumb=0.42)
    return s


@clip("idle", 4.0, keepProps=True, ground="feet")
def k_idle(u):
    return stand(u)


@clip("walk", 1.0, n=80, speed=1.4, stride=1.4, keepProps=True, ground="feet")
def k_walk(u):
    return gait(u, 1.4, 0.6, 0.068, HIP - 0.025, 0.017, 0.3, lean=0.04, twist=0.09, arm=0.38, elbow=0.28, z0=-0.04, heel=0.72, strike=0.35)


@clip("run", 0.7, n=100, speed=3.8, stride=2.66, keepProps=True, ground="feet", flight=True)
def k_run(u):
    return gait(u, 2.66, 0.34, 0.2, HIP - 0.06, 0.03, (0.34 + 0.5) / 2, lean=0.16, twist=0.12, arm=0.6, elbow=1.35, z0=-0.12, heel=0.75, strike=0.15)


@clip("sprint", 0.6, n=100, speed=9.3, stride=5.58, keepProps=True, ground="feet", flight=True)
def k_sprint(u):
    """The player's fast run (9.3 m/s): the cadence stays near a run's (3.3 steps/s), the stride grows instead. The
    trunk stays tall (a slight lean), the knees stay bent: each foot lands a little ahead of the hips with the shin
    near vertical, the leg extends behind to toe-off (~30°), the heel kicks up behind, the knee drives forward (thigh
    ~55-60° at most) and the shin reaches down to land, the foot coming down steeply (no skim over the ground). Elbows
    bent ~75-100°, pumping close to the body (arm0: the swing biased back; pump: the elbow bends as the arm comes
    forward). Our own numbers on gait() (path: ankle points of the swing); chars.js blends run → sprint by speed."""
    return gait(u, 5.58, 0.125, 0.0, HIP - 0.05, 0.035, (0.125 + 0.5) / 2, lean=0.11, twist=0.15, arm=0.55, elbow=1.4,
                z0=-0.09, heel=0.8, strike=0.08, path=((0.3, -0.55, 0.5), (0.6, 0.11, 0.23), (0.85, 0.29, 0.17)), arm0=0.25, pump=0.8)


@clip("dash", 6.8 / 12, n=100, speed=12.0, stride=6.8, keepProps=True, ground="feet", flight=True, file=FUN)
def k_dash(u):
    """Fun mode's run key (12 m/s, the reference's): its 3.5 steps a second of 3.4 m (measured on the reference's own
    feet), so past the sprint the stride grows on and the cadence stays a runner's. As the sprint, longer: a shorter
    stance (sigma 0.1: each foot down ~0.06 s), a longer flight, the swing leg reaching further ahead and the heel
    kicked higher behind, a little more lean and arm drive. chars.js blends sprint → dash over 9.5–11.5 m/s."""
    return gait(u, 6.8, 0.1, 0.0, HIP - 0.055, 0.04, (0.1 + 0.5) / 2, lean=0.14, twist=0.16, arm=0.62, elbow=1.45,
                z0=-0.1, heel=0.85, strike=0.06, path=((0.3, -0.62, 0.56), (0.6, 0.14, 0.27), (0.85, 0.33, 0.18)), arm0=0.28, pump=0.85)


@clip("talk", 3.0, ground="feet")
def k_talk(u):
    s = stand(u, sway=0.005)
    w = 2 * pi * u
    s.q["head"] = E(0.06 * sin(3 * w), 0.12 * sin(w), 0.035 * sin(w + 1))
    s.q["spine"] = E(0.03, 0.07 * sin(w), 0)
    s.q["upperarm_R"] = E(-0.55 - 0.2 * sin(2 * w), 0.15, -0.25 - 0.08 * sin(w))
    s.q["forearm_R"] = E(-1.0 + 0.3 * sin(2 * w + 1), 0, 0)
    s.q["hand_R"] = E(0, -0.6, 0.25 * sin(2 * w))
    s.curl(0.12, "R")
    s.q["jaw"] = E(0.03 + 0.07 * max(0.0, sin(17 * w)) * max(0.0, sin(w * 3 + 0.5)) ** 0.3)  # speaking
    s.q["upperarm_L"] = E(-0.2 - 0.15 * smooth(sin(w + 2)), -0.08, 0.2)
    s.q["forearm_L"] = E(-0.9 - 0.25 * smooth(sin(w + 2)), 0, 0)
    return s


STOOL = 0.30  # kit stool_plastic height


@clip("sit", 5.0, ground="feet", seat="stool_plastic", seat_h=STOOL)
def k_sit(u):
    """On a low plastic stool: knees up, forearms on the knees, a sip of tea now and then."""
    s = Pose()
    w = 2 * pi * u
    s.hip = Vector((0, STOOL + SEAT_HIP, -0.03))
    s.q["spine"] = E(0.22 + 0.012 * sin(2 * w), 0.05 * sin(w), 0)
    s.q["head"] = E(-0.18 + 0.04 * sin(2 * w + 1), 0.3 * sin(w) * smooth(abs(sin(w)) * 2), 0)
    place_legs(s, {"L": (Vector((0.15, ANKLE, 0.36)), 0.0), "R": (Vector((-0.15, ANKLE, 0.36)), 0.0)})
    s.fk()
    for side, sx in (("L", 1), ("R", -1)):
        tgt, pole = s.wp["shin_" + side] + Vector((sx * 0.01, 0.04, -0.06)), None
        if side == "R":
            k = smooth((u - 0.45) / 0.1) * (1 - smooth((u - 0.75) / 0.1))
            tgt = tgt.lerp(s.point("head", REST["head"] + Vector((-0.04, 0.1, 0.16))), k)
            # (the elbow down and out as the cup comes up: the default pole, back and out, lay along the reach then)
            pole = Vector((-0.5, -0.1, -1)).normalized().lerp(Vector((-0.5, -1, 0.1)).normalized(), k).normalized()
        s.arm(side, tgt, pole, clamp=True)
    s.curl(max(0.22, 0.6 * k), "R", max(0.22, 0.4 * k))
    return s


def reach(s, side, palm, pole=None, clamp=False, soft=0.0):
    """Put the centre of the hand (GRIP along the hand from the wrist) on `palm` (or as near as it reaches: clamp;
    soft: m of a soft reach, the arm straightening smoothly instead of snapping straight at its full length)."""
    s.arm(side, palm, pole, clamp=True, soft=soft)
    for _ in range(3):
        s.fk()
        d = s.wr["hand_" + side] @ Vector((0, -GRIP, 0))
        s.arm(side, Vector(palm) - d, pole, clamp=clamp, soft=soft)


def seated(s, hip_up, lean, feet, grips):
    s.hip = Vector((0, hip_up, 0))
    s.q["spine"] = E(lean, 0, 0)
    place_legs(s, feet, reach_margin=0.002)
    if abs(s.hip.y - hip_up) > 1e-3:
        raise ValueError(f"seated: feet out of reach (hips dropped to {s.hip.y:.3f})")
    for side, g in grips.items():
        reach(s, side, g)


def bike_feet(seat):
    S = Vector(BIKE["seat"]) if seat == "seat" else Vector(BIKE["seat"]) + Vector((0, 0, -0.42 * KB))
    fx, fz = BIKE["foot"]
    fy = BIKE["foot_y"] + ANKLE - S.y
    return {"L": (Vector((fx, fy, fz)), 0.0), "R": (Vector((-fx, fy, fz)), 0.0)}


@clip("ride", 2.0, ground="seat", seat="motorbike")
def k_ride(u):
    s = Pose()
    w = 2 * pi * u
    S = Vector(BIKE["seat"])
    gx, gy, gz = BIKE["grip"]
    grips = {"L": Vector((gx, gy - S.y, gz - S.z)), "R": Vector((-gx, gy - S.y, gz - S.z))}
    seated(s, SEAT_HIP, BIKE["lean"] + 0.01 * sin(w), bike_feet("seat"), grips)
    s.q["head"] = E(-0.04 + 0.02 * sin(2 * w), 0.15 * sin(w), 0)
    s.curl(1.0)
    return s


@clip("pillion", 3.0, ground="seat", seat="motorbike")
def k_pillion(u):
    """The bike passenger (seat2): feet on the pegs, hands resting on the thighs, looking around."""
    s = Pose()
    w = 2 * pi * u
    s.hip = Vector((0, SEAT_HIP, 0))
    s.q["spine"] = E(0.05 + 0.01 * sin(2 * w), 0, 0)
    place_legs(s, bike_feet("seat2"), reach_margin=0.002)
    s.q["head"] = E(0.02, 0.45 * sin(w) * smooth(abs(sin(w)) * 2), 0)
    s.fk()
    for side, sx in (("L", 1), ("R", -1)):
        pole = Vector((sx * 0.78, -0.35, -0.52)).normalized()
        s.arm(side, s.wp["thigh_" + side].lerp(s.wp["shin_" + side], 0.42) + Vector((sx * 0.175, 0.165, -0.02)), pole, clamp=True)
    s.curl(0.20)
    return s


@clip("drive", 3.0, ground="seat", seat="car")
def k_drive(u):
    s = Pose()
    w = 2 * pi * u
    fx, fz = CAR["foot"]
    gx, gy, gz = CAR["grip"]
    fy = ANKLE + CAR["floor"] - CAR["seat_h"]
    feet = {"L": (Vector((fx, fy, fz + 0.05)), 0.0), "R": (Vector((-fx, fy, fz + 0.05)), 0.0)}
    a = 0.12 * sin(w)  # a little steering
    grips = {side: Vector((CAR["wheel_c"][0] + sx * gx * cos(a), gy - sx * gx * sin(a) * 0.94, gz)) for side, sx in (("L", 1), ("R", -1))}
    s.q["hips"] = E(CAR["recline"] * 0.85, 0, 0)
    seated(s, SEAT_HIP, CAR["recline"] * 0.15, feet, grips)
    s.q["head"] = E(0.1, 0.12 * sin(w + 0.5), 0)
    s.curl(0.95)
    return s


@clip("passenger", 3.0, ground="seat", seat="car")
def k_passenger(u):
    """A car passenger: feet on the floor as `drive`, hands resting on the thighs, looking around."""
    s = Pose()
    w = 2 * pi * u
    fx, fz = CAR["foot"]
    fy = ANKLE + CAR["floor"] - CAR["seat_h"]
    s.hip = Vector((0, SEAT_HIP, 0))
    s.q["hips"] = E(CAR["recline"] * 0.85, 0, 0)
    s.q["spine"] = E(CAR["recline"] * 0.15 + 0.01 * sin(2 * w), 0, 0)
    place_legs(s, {"L": (Vector((fx + 0.02, fy, fz + 0.095)), 0.0), "R": (Vector((-fx - 0.02, fy, fz + 0.095)), 0.0)}, reach_margin=0.002)
    s.q["head"] = E(0.05, 0.4 * sin(w) * smooth(abs(sin(w)) * 2), 0)
    s.fk()
    for side, sx in (("L", 1), ("R", -1)):
        pole = Vector((sx * 0.75, -0.35, -0.55)).normalized()
        hrot = s.wr["hips"] @ E(-1.42, 0, -sx * 0.18)
        s.arm(side, s.wp["thigh_" + side].lerp(s.wp["shin_" + side], 0.45) + Vector((sx * 0.158, 0.215, -0.025)), pole, hand_rot=hrot, clamp=True)
    s.curl(0.18)
    return s


@clip("paddle", 2.2, ground="seat", seat="boat")
def k_paddle(u):
    """Seated boatman/boatwoman paddling on a thwart: feet on floor duckboards, hands gripping oar/paddle stroke."""
    s = Pose()
    w = 2 * pi * u
    fx, fz = CAR["foot"]
    fy = ANKLE + CAR["floor"] - CAR["seat_h"]
    feet = {"L": (Vector((fx, fy, fz - 0.16)), 0.0), "R": (Vector((-fx, fy, fz - 0.16)), 0.0)}
    grips = {
        "L": Vector((0.14, 0.42 + 0.07 * sin(w), 0.32 + 0.10 * cos(w))),
        "R": Vector((-0.18, 0.34 - 0.05 * sin(w), 0.22 + 0.08 * cos(w))),
    }
    seated(s, SEAT_HIP, 0.10 + 0.08 * cos(w), feet, grips)
    s.q["head"] = E(-0.04, 0.12 * sin(w), 0)
    s.curl(0.9)
    return s


@clip("farm", 1.6, ground="feet", props=["prop_hoe"])
def k_farm(u):
    """Hoeing: raise the hoe (0–0.55), strike (0.55–0.78), pull back (0.78–1). The blade meets the ground at the strike."""
    s = Pose()
    raise_k = smooth(u / 0.55) * (1 - smooth((u - 0.55) / 0.23))  # (a 0.37 s strike: at 0.21 s an arm turned 46° in one key)
    s.hip = Vector((0, HIP - 0.06 - 0.03 * (1 - raise_k), -0.05))
    s.q["hips"] = E(0, 0.15, 0)
    s.q["spine"] = E(0.45 - 0.3 * raise_k, -0.1, 0)
    s.q["head"] = E(-0.25 + 0.15 * raise_k, 0.05, 0)
    place_legs(s, {"L": (Vector((0.16, ANKLE, 0.22)), 0.0), "R": (Vector((-0.13, ANKLE, -0.2)), 0.0)})
    # handle angle (down from horizontal, positive = blade down): strike 0.75 → raised -1.0
    ang = 0.75 - 1.75 * raise_k
    pull = (smooth((u - 0.78) / 0.2) if u >= 0.55 else 1 - smooth(u / 0.3)) * 0.1  # (back in as the hoe rises: the loop meets itself)
    sh = s.point("upperarm_R", REST["upperarm_R"])
    grip = sh + Vector((0.2, -0.3, 0.22)).lerp(Vector((0.2, 0.05, 0.24)), raise_k) - Vector((0, 0, pull))
    dh = Vector((0, -sin(ang), cos(ang)))
    side = Vector((1, 0, 0))
    up = side.cross(dh)  # the hand's +y: perpendicular to the handle, the blade hangs on -y
    rot = Matrix((side, up, dh)).transposed().to_quaternion()
    s.arm("R", grip - rot @ Vector((0, -GRIP, 0)), Vector((-0.5, -1, -0.2)).normalized(), hand_rot=rot)  # (the elbow down and out: the default pole, back, lay along the reach)
    # the left hand slides along the handle: low on it at the strike, up near the right hand when raised (in reach)
    reach(s, "L", grip + dh * (0.36 - 0.2 * raise_k), pole=Vector((0.6, -0.3, -0.7)).normalized(), clamp=True, soft=0.04)
    s.curl(1.0)
    return s


@clip("vendor", 0.75, n=100, speed=1.2, stride=0.9, ground="feet", props=["prop_ganh"])
def k_vendor(u):
    """Carrying the đòn gánh: quick short steps, the right hand steadying the pole in front of the shoulder."""
    s = gait(u, 0.9, 0.58, 0.06, HIP - 0.035, 0.018, 0.29, lean=0.08, twist=0.04, arm=0.3, heel=0.3)
    s.q["spine"] = s.q["spine"] @ E(0, 0, 0.04)
    s.fk()
    x, y, z = SHOULDER_TOP
    s.arm("R", s.point("spine", (x, y + 0.03, z + 0.3)) + Vector((0, 0, 0)), pole=Vector((-0.6, -0.5, -0.6)).normalized(), clamp=True)
    s.curl(0.9, "R")
    return s


@clip("walk_child", 0.85, n=85, speed=1.45, stride=1.2325, keepProps=True, ground="feet")
def k_walk_child(u):
    """A child's walk (made at the reference size, drawn at the child's scale): quicker steps, more bounce and arm swing."""
    s = gait(u, 1.2325, 0.58, 0.07, HIP - 0.03, 0.02, 0.29, lean=0.03, twist=0.1, arm=0.5, elbow=0.35, z0=-0.03, heel=0.6, strike=0.25)
    s.q["head"] = s.q["head"] @ E(0, 0, 0.04 * sin(2 * pi * u))
    return s


@clip("run_child", 0.6, n=100, speed=3.6, stride=2.16, keepProps=True, ground="feet", flight=True)
def k_run_child(u):
    return gait(u, 2.16, 0.36, 0.22, HIP - 0.06, 0.04, (0.36 + 0.5) / 2, lean=0.12, twist=0.14, arm=0.75, elbow=1.25, z0=-0.1, heel=0.7, strike=0.1)


@clip("play", 1.6, n=96, ground="feet", flight=True)
def k_play(u):
    """Children's play: two hops in place (crouch, jump, land), arms thrown up, then a little turn of the head."""
    s = Pose()
    p = (u * 2) % 1.0  # two hops per cycle
    crouch = smooth(p / 0.25) * (1 - smooth((p - 0.25) / 0.1)) + smooth((p - 0.75) / 0.15) * (1 - smooth((p - 0.9) / 0.1))
    air = max(0.0, sin(pi * (p - 0.4) / 0.3)) if 0.4 <= p <= 0.7 else 0.0
    lift = 0.12 * air
    s.hip = Vector((0, HIP - 0.13 * crouch - 0.01, 0))
    s.q["spine"] = E(0.25 * crouch - 0.05 * air, 0, 0)
    s.q["head"] = E(-0.15 * crouch, 0.3 * sin(2 * pi * u), 0)
    feet = {"L": (Vector((0.1, ANKLE + lift, 0.0)), 0.3 * air), "R": (Vector((-0.1, ANKLE + lift, 0.0)), 0.3 * air)}
    s.hip.y += lift
    place_legs(s, feet)
    for side, sx in (("L", 1), ("R", -1)):
        s.q["upperarm_" + side] = E(0.5 * crouch - 2.2 * air, 0, sx * (0.2 + 0.3 * air))
        s.q["forearm_" + side] = E(-0.4 - 0.3 * crouch, 0, 0)
    s.curl(0.15)
    return s


@clip("sell", 4.0, ground="feet")
def k_sell(u):
    """A seller at a stall: leaning a little over the goods, the right hand picks something up and hands it across,
    the left rests on the counter edge; a nod."""
    s = stand(u, drop=0.012, sway=0.004, stoop=0.14)
    w = 2 * pi * u
    s.q["head"] = E(0.12 + 0.08 * smooth(sin(2 * w)), 0.15 * sin(w), 0)
    s.fk()
    k = smooth((u - 0.15) / 0.15) * (1 - smooth((u - 0.6) / 0.15))  # reach out and back
    pick = Vector((-0.16, 0.9, 0.32)).lerp(Vector((-0.08, 1.02, 0.45)), smooth((u - 0.3) / 0.2))
    reach(s, "R", Vector((-0.2, 0.86, 0.12)).lerp(pick, k), clamp=True)
    reach(s, "L", Vector((0.2, 0.88, 0.3)), clamp=True)
    s.curl(0.55, "R", 0.4)
    return s


@clip("idle_old", 4.0, keepProps=True, ground="feet")
def k_idle_old(u):
    s = stand(u, drop=0.03, sway=0.005, stoop=0.32, back=0.03)
    s.arm("R", Vector((-0.22, CANE + GRIP, 0.24)), hand_rot=Quaternion())
    s.q["upperarm_L"], s.q["forearm_L"] = E(0.3 + 0.05 * sin(2 * pi * u), 0, 0.14), E(-0.5, 0, 0)  # the free hand hangs a little behind
    s.curl(1.0, "R")
    return s


@clip("walk_old", 1.3, n=100, speed=0.7, stride=0.91, keepProps=True, ground="feet")
def k_walk_old(u):
    s = gait(u, 0.91, 0.66, 0.06, HIP - 0.05, 0.006, 0.33, lean=0.32, twist=0.04, arm=0.1, heel=0.4, strike=0.15)
    s.q["head"] = E(-0.28, 0, 0)
    # the stick moves with the left foot (planted while it is), the hand keeps it upright
    z, y, _ = foot_path(u, 0.91 * 0.66, 0.66, 0.05, 0.1)
    s.arm("R", Vector((-0.22, CANE + GRIP + (y - ANKLE), z)), hand_rot=Quaternion(), clamp=True)
    s.q["upperarm_L"], s.q["forearm_L"] = E(0.3 + 0.05 * sin(2 * pi * u), 0, 0.14), E(-0.5, 0, 0)
    s.curl(1.0, "R")
    return s


# --- fun mode's poses (owner 2026-12-08; people-fun, fetched at first need): our own, made here from the reference's
# measured shape (its glide holds the bar 0.4 m over the head, the body hanging upright; its swim keeps the head just over
# the water, the body ~45° on the water with the legs trailing). fun.js poseOf picks one per state; ground "air": the
# origin at the body's height as fun.js moves it, no foot on the ground; "water": mode.js puts it SWIM_D under the surface.
def bar_hands(s, dy=0.0):
    """Both hands on the glider's bar (it rides the spine: the prop's bone), knuckles forward."""
    for side, sx in (("L", 1), ("R", -1)):
        reach(s, side, s.point("spine", (sx * (BAR_W / 2 - 0.08), BAR_Y + dy, BAR_Z)), pole=Vector((sx * 0.6, 0.0, -1)).normalized(), clamp=True)
    s.curl(0.95)


def dangle(s, bend=0.3, spread=0.06, ahead=0.0, w=0.0):
    """Legs hanging from the hips (no ground): knees a little bent, feet together or apart, swinging with w."""
    for side, sx in (("L", 1), ("R", -1)):
        s.q["thigh_" + side] = E(-0.15 - bend * 0.5 - ahead + 0.06 * sin(w + (sx > 0) * pi), 0, sx * spread)
        s.q["shin_" + side] = E(bend, 0, 0)
        s.q["foot_" + side] = E(0.35, 0, 0)


@clip("glide", 2.0, fps=8, ground="air", props=["glider"], file=FUN)
def k_glide(u):
    """Under the glider: arms up on the bar, the body hanging straight from it, legs together, swaying a little."""
    s = Pose()
    w = 2 * pi * u
    s.q["spine"] = E(-0.04, 0.02 * sin(w), 0.03 * sin(w))
    s.q["head"] = E(0.12, 0.1 * sin(w + 1), 0)
    dangle(s, bend=0.25, spread=0.03, w=w)
    bar_hands(s)
    return s


@clip("jump", 1.0, fps=6, ground="air", file=FUN)
def k_jump(u):
    """Rising: knees drawn up, arms thrown up and forward."""
    s = Pose()
    w = 2 * pi * u
    s.q["spine"] = E(0.08, 0, 0)
    s.q["head"] = E(-0.1, 0, 0)
    for side, sx in (("L", 1), ("R", -1)):
        s.q["thigh_" + side] = E(-0.9 + (0.35 if sx > 0 else 0) + 0.04 * sin(w), 0, sx * 0.08)
        s.q["shin_" + side] = E(1.3 - (0.3 if sx > 0 else 0), 0, 0)
        s.q["foot_" + side] = E(0.4, 0, 0)
        s.q["upperarm_" + side] = E(-2.2 + 0.05 * sin(w), 0, sx * 0.35)
        s.q["forearm_" + side] = E(-0.5, 0, 0)
    s.curl(0.4)
    return s


@clip("fall", 1.2, fps=10, ground="air", file=FUN)
def k_fall(u):
    """Falling: arms out and up for balance, circling a little; legs apart, one knee bent more."""
    s = Pose()
    w = 2 * pi * u
    s.q["spine"] = E(-0.06, 0, 0.04 * sin(w))
    s.q["head"] = E(0.15, 0, 0)
    for side, sx in (("L", 1), ("R", -1)):
        ph = w + (0 if sx > 0 else pi)
        s.q["thigh_" + side] = E(-0.35 + 0.25 * sin(ph), 0, sx * 0.14)
        s.q["shin_" + side] = E(0.55 + 0.25 * sin(ph + 1), 0, 0)
        s.q["foot_" + side] = E(0.3, 0, 0)
        s.q["upperarm_" + side] = E(-0.25 + 0.3 * sin(ph), 0, sx * (2.25 + 0.2 * cos(ph)))  # (out and up, over the shoulders)
        s.q["forearm_" + side] = E(-0.45, 0, 0)
    s.curl(0.3)
    return s


HANG_PALM = 1.78  # the hands on a ledge (bind pose): fun.js HANDS (1.9 m) at the player's scale ~1.07


@clip("hang", 2.0, fps=8, ground="air", file=FUN)
def k_hang(u):
    """Hanging from a ledge: both hands on the edge overhead (the wall ahead), arms straight, the body still, feet
    dangling a little toward the wall."""
    s = Pose()
    w = 2 * pi * u
    s.q["spine"] = E(-0.05, 0, 0.02 * sin(w))
    s.q["head"] = E(-0.25, 0, 0)
    dangle(s, bend=0.35, spread=0.05, ahead=-0.1, w=w)
    for side, sx in (("L", 1), ("R", -1)):
        reach(s, side, Vector((sx * 0.24, HANG_PALM, 0.22)), pole=Vector((sx * 0.8, 0, -1)).normalized(), clamp=True)
    s.curl(1.0)
    return s


CLIMB_S = 0.55  # fun.js CLIMB_S: the pull up over the edge (once)


@clip("climb", CLIMB_S, fps=48, ground="air", loop=False, file=FUN)
def k_climb(u):
    """Over the edge (fun.js lifts the body HANDS in the first half, then in over the roof): a pull with bent arms, the
    hands pressing on the roof at the chest then the hips, the right knee onto the edge, standing at the end."""
    s = Pose()
    up = smooth(u / 0.5)  # the body risen
    over = smooth((u - 0.45) / 0.55)  # in over the roof
    s.hip = Vector((0, HIP - 0.18 * sin(pi * min(1.0, u / 0.9)), 0))
    s.q["spine"] = E(0.55 * sin(pi * min(1.0, u / 0.85)), 0, 0)
    s.q["head"] = E(-0.3 * (1 - over), 0, 0)
    for side, sx in (("L", 1), ("R", -1)):
        palm = Vector((sx * 0.24, HANG_PALM - 0.95 * up, 0.22 + 0.1 * up)).lerp(Vector((sx * 0.2, 0.86, 0.1)), over)
        reach(s, side, palm, pole=Vector((sx * 0.8, -0.3, -1)).normalized(), clamp=True, soft=0.06)
    knee = sin(pi * min(1.0, max(0.0, (u - 0.2) / 0.7)))  # the right knee up onto the edge and back down
    s.q["thigh_R"], s.q["shin_R"] = E(-1.5 * knee - 0.1, 0, -0.08), E(1.9 * knee + 0.1, 0, 0)
    s.q["thigh_L"], s.q["shin_L"] = E(-0.15 * (1 - over), 0, 0.06), E(0.4 * (1 - over), 0, 0)
    s.curl(0.9 * (1 - over) + 0.2)
    return s


ROLL_S = 0.6  # fun.js ROLL_S: a web flight's landing roll


@clip("roll", ROLL_S, fps=48, ground="air", loop=False, file=FUN)
def k_roll(u):
    """A web flight's landing (the reference's, 0.55–0.62 s): a tucked forward roll in place (fun.js moves the body on):
    down into a crouch, knees to the chest and the head tucked, once over (the hips turning 360° about their x, a little
    over the right shoulder), and up again into the run. The hips' height keeps the tucked ball on the ground."""
    s = Pose()
    t = smooth((u - 0.02) / 0.36) * (1 - smooth((u - 0.7) / 0.3))  # tucked (≥0.36: no bone over 30° per key at 48 fps)
    r = 2 * pi * smooth((u - 0.12) / 0.7)  # once over
    s.hip = Vector((0, HIP - (HIP - 0.42) * t, 0))
    s.q["hips"] = E(r, 0, 0.25 * sin(r / 2))  # (over the right shoulder)
    s.q["spine"] = E(0.15 + 0.55 * t, 0, 0)
    s.q["head"] = E(0.1 + 0.5 * t, 0, 0)
    for side, sx in (("L", 1), ("R", -1)):
        s.q["thigh_" + side] = E(-0.3 - 1.9 * t, 0, sx * 0.08)
        s.q["shin_" + side] = E(0.5 + 1.85 * t, 0, 0)
        s.q["foot_" + side] = E(0.2 + 0.3 * t, 0, 0)
        s.q["upperarm_" + side] = E(-0.3 - 0.9 * t, 0, sx * 0.25)  # (arms round the shins)
        s.q["forearm_" + side] = E(-0.5 - 1.1 * t, 0, 0)
    s.curl(0.3 + 0.6 * t)
    return s


SWIM_D = 1.25  # mode.js SWIM_D: the feet under the water's surface (the reference's)


@clip("swim", 1.3, fps=24, speed=1.5, ground="water", file=FUN)
def k_swim(u):
    """A crawl with the head up (the reference's: 1.5 m/s, a stroke cycle in 1.3 s): the body ~45° on the water, the
    hips 0.3 m under it, the legs trailing in a flutter kick, the arms in turn reaching ahead, pulling under the body to
    the hip and coming round over the water with the elbow high."""
    s = Pose()
    w = 2 * pi * u
    s.hip = Vector((0, SWIM_D / 1.067 - 0.3, 0))  # (the player's scale ~1.07: the waterline at ~1.17 in the clip)
    s.q["hips"] = E(1.15, 0.12 * sin(w), 0)
    s.q["spine"] = E(-0.4, -0.2 * sin(w), 0)
    s.q["head"] = E(-0.55, 0.15 * sin(w), 0)
    for side, sx in (("L", 1), ("R", -1)):
        k = 3 * w + (0 if sx > 0 else pi)  # three kicks a stroke
        s.q["thigh_" + side] = E(0.2 + 0.22 * sin(k), 0, sx * 0.05)
        s.q["shin_" + side] = E(0.25 + 0.2 * max(0.0, sin(k + 1)), 0, 0)
        s.q["foot_" + side] = E(0.9, 0, 0)  # (toes pointed)
        p = (u + (0 if sx > 0 else 0.5)) % 1.0  # this arm's stroke: 0–0.6 the pull, 0.6–1 the recovery over the water
        if p < 0.6:
            a = -2.75 + 3.05 * smooth(p / 0.6)  # from reaching ahead to the hip
            s.q["upperarm_" + side] = E(a, 0, sx * 0.2)
            s.q["forearm_" + side] = E(-0.5 * sin(pi * p / 0.6), 0, 0)
        else:
            r = (p - 0.6) / 0.4
            s.q["upperarm_" + side] = E(0.3 - 3.05 * smooth(r), 0, sx * (0.2 + 0.9 * sin(pi * r)))
            s.q["forearm_" + side] = E(-1.3 * sin(pi * r), 0, 0)
    s.curl(0.15)
    return s


def sample(name, T, fps, fn, once=False):
    n = max(2, round(T * fps))
    poses = []
    for i in range(n + (1 if once else 0)):
        try:
            s = fn(i / n)
        except ValueError as e:
            raise SystemExit(f"clip {name} at u={i / n:.3f}: {e}")
        s.flaps()
        poses.append(s)
    if not once:  # (a loop ends where it starts; a one-shot clip on its own last pose)
        poses.append(poses[0])
    return [T * i / n for i in range(n + 1)], poses

# ================================================= vehicles (Hard-Surface: SubD + Support Loops + Weighted Normals) ====
def hs_bevel(part, off=0.008, seg=2, min_angle=32, profile=0.85):
    """Bevel sharp feature edges with >= 2 segments (never single 45-deg pillow chamfers)."""
    import bmesh
    from math import radians
    V, F = part
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in V]
    for f in F:
        bm.faces.new([vs[i] for i in f])
    bm.normal_update()
    lim = radians(min_angle)
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= lim]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=off, segments=max(2, seg), profile=profile, affect="EDGES", clamp_overlap=True)
    bm.verts.index_update()
    V2 = [tuple(v.co) for v in bm.verts]
    F2 = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V2, F2


import chars_props as _CP  # noqa: E402
_CP.configure(HEAD_TOP, HEAD_Z_REF, hs_bevel=hs_bevel, two_sided=two_sided)
PROPS = [(n, b, _CP.HEAD_PROP_BUILDERS.get(n, fn), note, fl) for (n, b, fn, note, fl) in PROPS]


def hs_subd(part, levels=1, support_w=0.012, min_angle=35, creases=None, mirror_x=False):
    """School B Hard-Surface: optional X-mirror + edge creases / support loops -> Catmull-Clark SubD."""
    import bmesh
    from math import radians
    V, F = part
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in V]
    for f in F:
        bm.faces.new([vs[i] for i in f])
    bm.normal_update()
    if support_w > 0:
        lim = radians(min_angle)
        edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= lim]
        if edges:
            bmesh.ops.bevel(bm, geom=edges, offset=support_w, segments=2, profile=1.0, affect="EDGES", clamp_overlap=True)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    me = bpy.data.meshes.new("_HS_SubD")
    bm.to_mesh(me)
    if creases is not None:
        cvals = [max(0.0, min(1.0, float(creases(e)))) for e in bm.edges]
        cr = me.attributes.new("crease_edge", "FLOAT", "EDGE")
        cr.data.foreach_set("value", cvals)
    bm.free()
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    ob = bpy.data.objects.new("_HS_SubD", me)
    bpy.context.scene.collection.objects.link(ob)
    try:
        if mirror_x:
            mir = ob.modifiers.new("Mirror", "MIRROR")
            mir.use_axis = (True, False, False)
            mir.use_clip = True
            mir.use_mirror_merge = True
            mir.merge_threshold = 0.001
        sub = ob.modifiers.new("SubD", "SUBSURF")
        sub.levels = levels
        sub.render_levels = levels
        sub.uv_smooth = "PRESERVE_CORNERS"
        dg = bpy.context.evaluated_depsgraph_get()
        me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=False, depsgraph=dg)
        V2 = [tuple(v.co) for v in me2.vertices]
        F2 = [tuple(p.vertices) for p in me2.polygons]
        bpy.data.meshes.remove(me2)
        return V2, F2
    finally:
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(me)


def _machined_spoke(p0, p1, w_half, thick, side_x):
    """Crisp 8-vert tapered machined spoke blade with verified outward face winding."""
    dy, dz = p1[1] - p0[1], p1[2] - p0[2]
    ry, rz = -dz, dy
    ln = sqrt(ry * ry + rz * rz) or 1.0
    uy, uz = ry / ln, rz / ln
    w0, w1 = w_half, w_half * 0.72
    x_in, x_out = p0[0] - side_x * thick * 0.5, p0[0] + side_x * thick * 0.5
    x1_in, x1_out = p1[0] - side_x * thick * 0.35, p1[0] + side_x * thick * 0.35
    V = [
        (x_out, p0[1] - uy * w0, p0[2] - uz * w0),
        (x_out, p0[1] + uy * w0, p0[2] + uz * w0),
        (x1_out, p1[1] + uy * w1, p1[2] + uz * w1),
        (x1_out, p1[1] - uy * w1, p1[2] - uz * w1),
        (x_in, p0[1] - uy * w0, p0[2] - uz * w0),
        (x_in, p0[1] + uy * w0, p0[2] + uz * w0),
        (x1_in, p1[1] + uy * w1, p1[2] + uz * w1),
        (x1_in, p1[1] - uy * w1, p1[2] - uz * w1),
    ]
    F = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 3, 7, 4), (1, 5, 6, 2), (0, 4, 5, 1), (3, 2, 6, 7)]
    if side_x > 0:
        F = [f[::-1] for f in F]
    return V, F


def wheel_parts(A, r, w, rim="alu", spokes=5, spoke_c="alu", thin=False, ring=False, wire_spokes=False,
                caliper="plastic_red", ri_ratio=0.68, side=0, show_caliper=False):
    """Hard-surface wheel at the origin, axle along x, touching y = -r: sculpted tyre profile with shoulder/tread,
    deep alloy/chrome rim lip, visible ventilated disc rotor, hub + 5 chrome lug nuts, machined blades or wire spokes."""
    if ring:
        n = 36
        # Sculpted narrow bicycle tyre torus & deep V-section alloy rim
        for mat_key, rad, hw, tw in (("tyre", r - w * 0.42, w * 0.46, w * 0.44), (rim, r - w * 1.15, w * 0.36, w * 0.36)):
            secs = []
            for k in range(n):
                a = 2 * pi * k / n
                cy, cz = sin(a) * rad, cos(a) * rad
                ny, nz = sin(a), cos(a)
                secs.append([(-hw, cy - ny * tw * 0.6, cz - nz * tw * 0.6), (0.0, cy - ny * tw, cz - nz * tw),
                             (hw, cy - ny * tw * 0.6, cz - nz * tw * 0.6), (hw * 0.72, cy + ny * tw, cz + nz * tw),
                             (-hw * 0.72, cy + ny * tw, cz + nz * tw)])
            V, F = [], []
            m = len(secs[0])
            for s in secs:
                V.extend(s)
            for k in range(n):
                k2 = (k + 1) % n
                for i in range(m):
                    i2 = (i + 1) % m
                    F.append((k * m + i, k2 * m + i, k2 * m + i2, k * m + i2))
            A.add((V, F), mat_key)
        # Hub barrel, spoke flanges, axle nuts & coaster/disc brake drum
        A.add(cyl(0.022, 0.022, w + 0.05, 16), "alu", M(0, 0, 0, 0, 0, pi / 2))
        for sx in (1, -1):
            A.add(cyl(0.034, 0.034, 0.007, 18), "chrome", M(sx * 0.022, 0, 0, 0, 0, pi / 2))
            A.add(cyl(0.011, 0.011, 0.016, 8), "steel", M(sx * (w / 2 + 0.030), 0, 0, 0, 0, pi / 2))
        # 32 crossed wire spokes + spoke nipples
        nsp = max(spokes, 32)
        for k in range(nsp):
            a = 2 * pi * k / nsp
            sx = 1 if k % 2 == 0 else -1
            tang = a + (0.28 if (k // 2) % 2 == 0 else -0.28)
            p0 = (sx * 0.022, sin(a) * 0.030, cos(a) * 0.030)
            p1 = (0.0, sin(tang) * (r - w * 1.15), cos(tang) * (r - w * 1.15))
            A.add(sweep([p0, p1], 0.0020, 5), "chrome")
            A.add(cyl(0.0038, 0.003, 0.011, 6), "alu", M(0.0, sin(tang) * (r - w * 1.24), cos(tang) * (r - w * 1.24), tang, 0, 0))
        return

    def _revolve_ring(prof, seg=24):
        """Revolve a closed 2D profile [(r, x), ...] around the X axis without solid axle endcaps."""
        V, F = [], []
        m = len(prof)
        for k in range(seg):
            a = 2 * pi * k / seg
            sa, ca = sin(a), cos(a)
            for r_p, x_p in prof:
                V.append((x_p, sa * r_p, ca * r_p))
        for k in range(seg):
            k2 = (k + 1) % seg
            b0, b1 = k * m, k2 * m
            for i in range(m):
                i2 = (i + 1) % m
                F.append((b0 + i, b0 + i2, b1 + i2, b1 + i))
        return V, F


    # Closed-ring tyre cross-section revolved open around X (zero solid hub pancakes!)
    n_seg = 24
    ri = r * (0.72 if wire_spokes else ri_ratio)
    hw = w * 0.5
    prof = [
        (ri, -hw * 0.78), (r * 0.84, -hw * 0.98), (r * 0.94, -hw), (r * 0.985, -hw * 0.86),
        (r, -hw * 0.42), (r * 0.986, -hw * 0.28), (r, -hw * 0.14),
        (r, hw * 0.14), (r * 0.986, hw * 0.28), (r, hw * 0.42),
        (r * 0.985, hw * 0.86), (r * 0.94, hw), (r * 0.84, hw * 0.98), (ri, hw * 0.78),
    ]
    A.add(_revolve_ring(prof, n_seg), "tyre")
    # Alloy or chrome rim outer lip + stepped recessed barrel (open center!)
    rim_mat = "chrome" if wire_spokes else rim
    rprof = [(ri * 0.90, -hw * 0.74), (ri * 1.03, -hw * 0.84), (ri * 1.03, -hw * 0.72),
             (ri * 0.91, -hw * 0.62), (ri * 0.87, 0.0), (ri * 0.91, hw * 0.62),
             (ri * 1.03, hw * 0.72), (ri * 1.03, hw * 0.84), (ri * 0.90, hw * 0.74)]
    A.add(_revolve_ring(rprof, n_seg), rim_mat)

    if wire_spokes:
        A.add(cyl(r * 0.15, r * 0.15, w * 0.82, 16), "alu", M(0, 0, 0, 0, 0, pi / 2))
        for sx in (1, -1):
            A.add(cyl(r * 0.21, r * 0.21, 0.007, 18), "chrome", M(sx * hw * 0.58, 0, 0, 0, 0, pi / 2))
        A.add(cyl(r * 0.36, r * 0.36, 0.008, 18), "steel", M(hw * 0.66, 0, 0, 0, 0, pi / 2))
        if show_caliper:
            A.add(box(0.036, r * 0.22, r * 0.13), caliper, M(hw * 0.68, r * 0.30, r * 0.15), bev=0.006)
        nsp = max(spokes, 24)
        for k in range(nsp):
            a = 2 * pi * k / nsp
            sx = 1 if k % 2 == 0 else -1
            tang = a + (0.28 if (k // 2) % 2 == 0 else -0.28)
            p0 = (sx * hw * 0.56, sin(a) * r * 0.18, cos(a) * r * 0.18)
            p1 = (0.0, sin(tang) * ri * 0.90, cos(tang) * ri * 0.90)
            A.add(sweep([p0, p1], 0.0024, 4), "chrome")
        return

    # Ventilated brake rotor ring + dark brake hat (leaving crisp open air gap inside rim!)
    s_out = 1 if side == 0 else side
    rotor_x = s_out * hw * 0.22 if side != 0 else 0.0
    A.add(cyl(r * 0.42, r * 0.42, 0.010, 20), "steel", M(rotor_x, 0, 0, 0, 0, pi / 2))
    A.add(cyl(r * 0.24, r * 0.26, 0.016, 16), "steel_dark", M(rotor_x + s_out * 0.005, 0, 0, 0, 0, pi / 2))
    if show_caliper:
        A.add(box(0.042, r * 0.25, r * 0.14), caliper, M(rotor_x + s_out * 0.012, r * 0.34, r * 0.16), bev=0.007)

    # Hub boss + center cap + lug bolts + machined Y-twin spoke blades
    sxs = (1, -1) if side == 0 else (side,)
    for sx in sxs:
        hx = sx * hw * (0.48 if side == 0 else 0.58)
        rx_out = sx * hw * (0.58 if side == 0 else 0.72)
        A.add(cyl(r * 0.17, r * 0.20, w * 0.20, 16), spoke_c, M(hx, 0, 0, 0, 0, pi / 2))
        A.add(cyl(r * 0.095, r * 0.095, 0.016, 14), "chrome", M(rx_out, 0, 0, 0, 0, pi / 2))
        for k in range(spokes):
            a = 2 * pi * k / spokes
            for off_a in (-0.11, 0.11):
                p0 = (hx, sin(a) * r * 0.14, cos(a) * r * 0.14)
                p1 = (rx_out * 0.94, sin(a + off_a) * ri * 0.90, cos(a + off_a) * ri * 0.90)
                A.add(_machined_spoke(p0, p1, r * (0.022 if thin else 0.032), r * (0.040 if thin else 0.052), sx), spoke_c, flat=True)
            la = a + pi / spokes
            A.add(cyl(r * 0.021, r * 0.021, 0.018, 6), "chrome", M(rx_out * 0.96, sin(la) * r * 0.095, cos(la) * r * 0.095, 0, 0, pi / 2))


VEHICLES = []


def vehicle(vid, note, paint, kind, clip_name):
    def deco(fn):
        VEHICLES.append((vid, fn, dict(note=note, paint=paint, kind=kind, clip=clip_name)))
        return fn
    return deco


class VB:
    """Collects a vehicle: named mesh parts (Asset), pivots (wheels, steering, crank/pedals), seat anchors & plate mounts."""
    def __init__(self, vid):
        self.vid, self.parts, self.wheels, self.anchors, self.plates = vid, {}, [], {}, {}
        self.steer, self.steering, self.crank = None, None, None

    def part(self, name, ground=False):
        if name not in self.parts:
            self.parts[name] = Asset(f"{self.vid}_{name}", self.vid, ground=ground, pbr=True)
        return self.parts[name]

    def wheel(self, name, pos, r, w, steer=False, under=None, **kw):
        A = Asset(f"{self.vid}_{name}", self.vid, ground=False, pbr=True)
        wheel_parts(A, r, w, **kw)
        self.wheels.append(dict(name=name, pos=pos, r=r, steer=steer, asset=A, under=under))

    def plate(self, kind, pos, rot=(0.0, 0.0, 0.0), size=(0.33, 0.165)):
        """Record named plate anchor (`F` or `R`) -> emitted as `<vid>_plate_<kind>` child node of root (+Z outward, +Y up)."""
        self.plates[f"plate_{kind}"] = dict(pos=pos, rot=rot, size=size)

    def set_crank(self, pos, arm_r, pedals, crank_asset, pedal_l_asset, pedal_r_asset):
        self.crank = dict(pos=pos, arm_r=arm_r, pedals=pedals, crank_asset=crank_asset, pedal_l_asset=pedal_l_asset, pedal_r_asset=pedal_r_asset)

    def scale(self, k):
        """Uniform scale of everything (bikes are modelled at 0.85 × real size)."""
        assets = list(self.parts.values()) + [w["asset"] for w in self.wheels]
        if self.crank:
            assets += [self.crank["crank_asset"], self.crank["pedal_l_asset"], self.crank["pedal_r_asset"]]
        for A in assets:
            A.V = [tuple(c * k for c in v) for v in A.V]
        for w in self.wheels:
            w["pos"], w["r"] = tuple(c * k for c in w["pos"]), w["r"] * k
        if self.crank:
            self.crank["pos"] = tuple(c * k for c in self.crank["pos"])
            self.crank["arm_r"] *= k
            self.crank["pedals"] = {sd: tuple(c * k for c in p) for sd, p in self.crank["pedals"].items()}
        self.anchors = {a: tuple(c * k for c in p) for a, p in self.anchors.items()}
        self.plates = {n: dict(pos=tuple(c * k for c in pl["pos"]), rot=pl["rot"], size=tuple(s * k for s in pl["size"])) for n, pl in self.plates.items()}
        if self.steer:
            self.steer["pos"] = tuple(c * k for c in self.steer["pos"])


def bike_common(B, rw, wb_f, wb_r, tw, pegs=True, mirrors=True, grip_mat="rubber", **wk):
    S = BIKE0["seat"]
    head_pt = (0, 0.95, wb_f - 0.27)
    rake = atan2(head_pt[2] - wb_f, head_pt[1] - rw)  # negative: the axis leans back
    B.steer = dict(pos=(0, rw, wb_f), rake=rake)
    wk = {"spokes": 5, **wk}
    B.wheel("wheel_f", (0, rw, wb_f), rw, tw, under="steer", **wk)
    B.wheel("wheel_r", (0, rw, wb_r), rw, tw * 1.08, **wk)
    B.anchors["seat"] = (S[0], S[1], S[2])
    B.anchors["seat2"] = (0, S[1], S[2] - 0.42)
    fx, fz = BIKE0["foot"]
    for sx in (1, -1) if pegs else ():  # passenger fold-out alloy footpegs under seat2's feet
        B.part("body", ground=True).add(cyl(0.011, 0.011, 0.055, 8), "steel", M(sx * (fx - 0.02), BIKE0["foot_y"] - 0.02, S[2] - 0.42 + fz, 0, 0, pi / 2))
        B.part("body", ground=True).add(hs_bevel(box(0.088, 0.028, 0.032), 0.005, 2), "rubber", M(sx * (fx + 0.03), BIKE0["foot_y"] - 0.02, S[2] - 0.42 + fz))
    # Handlebar on the steering pivot: grips + levers + bar-ends + mirrors matching ride clip
    st = B.part("steer")
    gx, gy, gz = BIKE0["grip"]
    st.add(sweep([(-gx - 0.015, gy, gz + 0.01), (-gx * 0.45, gy + 0.01, gz + 0.03), (0, gy - 0.01, gz + 0.04),
                  (gx * 0.45, gy + 0.01, gz + 0.03), (gx + 0.015, gy, gz + 0.01)], 0.014, 10), "chrome")
    for sx in (1, -1):
        st.add(cyl(0.021, 0.021, 0.115, 12), grip_mat, M(sx * gx, gy, gz + 0.01, 0, 0, pi / 2))
        st.add(cyl(0.019, 0.019, 0.018, 10), "chrome", M(sx * (gx + 0.064), gy, gz + 0.01, 0, 0, pi / 2))
        st.add(hs_bevel(box(0.032, 0.026, 0.044), 0.004, 2), "plastic_black", M(sx * (gx - 0.068), gy + 0.005, gz + 0.02))
        st.add(sweep([(sx * (gx - 0.052), gy - 0.008, gz + 0.045), (sx * (gx + 0.028), gy - 0.010, gz + 0.064)], 0.006, 6), "alu")
        if mirrors:
            st.add(sweep([(sx * (gx - 0.05), gy + 0.025, gz + 0.018), (sx * (gx - 0.015), gy + 0.135, gz + 0.025),
                          (sx * (gx + 0.052), gy + 0.20, gz + 0.032)], 0.0055, 6), "steel_dark")
            st.add(hs_subd(loft([rsec(0.038, gy + 0.185, gy + 0.225, gz + 0.024, 0.012),
                                 rsec(0.105, gy + 0.175, gy + 0.238, gz + 0.032, 0.018),
                                 rsec(0.085, gy + 0.180, gy + 0.232, gz + 0.048, 0.015)]), 1, 0.004),
                   "plastic_black", M(sx * (gx + 0.072) - 0.015 * sx, 0, 0, 0, -sx * 0.22, -sx * 0.10))
            st.add(box(0.088, 0.048, 0.005), "chrome", M(sx * (gx + 0.064), gy + 0.206, gz + 0.019, 0, -sx * 0.22, -sx * 0.10), flat=True)
    # Telescopic front fork tubes, triple clamp, axle bosses & stationary brake caliper on left slider
    for sx in (1, -1):
        st.add(sweep([(sx * 0.072, rw, wb_f), (sx * 0.072, (rw + gy) * 0.54, (wb_f + gz) * 0.5 + 0.03)], 0.024, 12), "alu")
        st.add(sweep([(sx * 0.072, (rw + gy) * 0.54, (wb_f + gz) * 0.5 + 0.03), (sx * 0.072, gy - 0.06, gz + 0.12)], 0.018, 12), "chrome")
        st.add(cyl(0.016, 0.016, 0.028, 10), "alu", M(sx * 0.072, rw, wb_f, 0, 0, pi / 2))
    st.add(hs_bevel(box(0.175, 0.034, 0.068), 0.006, 2), "steel_dark", M(0, (rw + gy) * 0.54, (wb_f + gz) * 0.5 + 0.03, rake, 0, 0))
    return st


def _coil_spring(A, mat, x, y0, z0, y1, z1, r=0.026, coils=5):
    """Crisp stacked shock spring rings + central damper rod along (x,y0,z0)->(x,y1,z1)."""
    A.add(sweep([(x, y0, z0), (x, y1, z1)], r * 0.42, 8), "steel_dark")
    dx, dy, dz = 0.0, y1 - y0, z1 - z0
    ang_x = atan2(-dz, dy)
    for k in range(coils):
        t = 0.18 + 0.64 * k / max(1, coils - 1)
        A.add(cyl(r, r, 0.012, 12), mat, M(x, y0 + dy * t, z0 + dz * t, ang_x))


@vehicle("scooter", "xe tay ga (Honda Vision / SH 160i), drivable: flowing SubD V-apron & SH grille, LED DRL slits, open 6-twin-spoke wheels, flush stepped dual seat, steering visor; paint A = body", "#c8d4dc", "bike", "ride")
def v_scooter(B):
    rw, wf, wr = 0.235, 0.49, -0.53
    S = BIKE0["seat"]
    st = bike_common(B, rw, wf, wr, 0.108, spokes=6, thin=True, ri_ratio=0.72, show_caliper=False)
    # Non-spinning front brake caliper mounted on left lower fork leg
    st.add(hs_bevel(box(0.036, 0.078, 0.048), 0.006, 2), "plastic_red", M(0.054, rw + 0.055, wf - 0.055, -0.35))
    b = B.part("body", ground=True)
    fy = BIKE0["foot_y"]

    # Flowing Honda SH/Vision front apron sweeping down cleanly to belly pan (zero gap)
    apron = loft([
        rsec(0.26, fy - 0.16, fy - 0.03, 0.28, 0.06),
        rsec(0.38, fy - 0.05, fy + 0.16, 0.40, 0.10),
        rsec(0.41, fy + 0.16, fy + 0.44, 0.46, 0.11),
        rsec(0.32, fy + 0.44, fy + 0.54, 0.38, 0.08),
    ])
    b.add(hs_subd(apron, levels=1, support_w=0.012), "paint", tint=1)

    # Signature SH front V-grille + horizontal chrome slats + low headlamp pod + dual DRL light slits + blinkers
    b.add(hs_bevel(box(0.22, 0.15, 0.038), 0.008, 2), "plastic_black", M(0, fy + 0.34, 0.468, -0.25))
    for k in range(3):
        b.add(box(0.15 - k * 0.025, 0.008, 0.014), "chrome", M(0, fy + 0.375 - k * 0.028, 0.483 - k * 0.006, -0.25), flat=True)
    b.add(hs_bevel(box(0.15, 0.085, 0.028), 0.006, 2), "glass_lamp", M(0, fy + 0.325, 0.476, -0.25))
    for sx in (1, -1):
        b.add(sweep([(0, fy + 0.41, 0.462), (sx * 0.088, fy + 0.48, 0.422)], 0.007, 6), "chrome")
        b.add(sweep([(sx * 0.052, fy + 0.42, 0.454), (sx * 0.155, fy + 0.47, 0.412)], 0.009, 6), "glass_lamp")
        b.add(hs_bevel(box(0.052, 0.075, 0.026), 0.006, 2), "lens_amber", M(sx * 0.145, fy + 0.34, 0.438, -0.22, sx * 0.28))

    # Flat floorboard + continuous center spine tunnel + swept rear cowl curve (no 90-deg cliff!)
    b.add(hs_bevel(box(0.38, 0.052, 0.44), 0.012, 2), "plastic_black", M(0, fy - 0.028, 0.11))
    for k in range(4):
        b.add(box(0.30, 0.008, 0.032), "rubber", M(0, fy + 0.001, -0.01 + k * 0.075), flat=True)
    b.add(hs_subd(loft([rsec(0.35, fy - 0.16, fy - 0.01, -0.20, 0.05),
                        rsec(0.37, fy - 0.17, fy - 0.01, 0.08, 0.06),
                        rsec(0.34, fy - 0.17, fy - 0.01, 0.34, 0.06)]), 1, 0.012), "paint", tint=1)
    b.add(hs_subd(loft([rsec(0.15, fy - 0.02, fy + 0.16, -0.04, 0.04),
                        rsec(0.15, fy - 0.02, fy + 0.14, 0.24, 0.04)]), 1, 0.008), "plastic_black")
    b.add(hs_bevel(box(0.34, 0.46, 0.055), 0.014, 2), "plastic_black", M(0, fy + 0.24, 0.33, -0.28))
    b.add(box(0.25, 0.11, 0.022), "steel_dark", M(0, fy + 0.30, 0.305, -0.28), flat=True)
    b.add(cyl(0.014, 0.014, 0.016, 12), "chrome", M(-0.08, fy + 0.38, 0.275, -0.28))
    b.add(cyl(0.008, 0.008, 0.028, 8), "chrome", M(0, fy + 0.35, 0.285, 0.4))

    # Sweeping SubD rear side cowls rising gracefully behind the floorboard (no vertical box wall!)
    rear_cowl = loft([
        rsec(0.28, fy - 0.02, fy + 0.16, 0.08, 0.06),
        rsec(0.38, fy - 0.01, S[1] - 0.03, -0.08, 0.09),
        rsec(0.42, fy + 0.06, S[1] - 0.02, -0.28, 0.12),
        rsec(0.39, S[1] - 0.22, S[1] - 0.01, -0.52, 0.11),
        rsec(0.22, S[1] - 0.18, S[1] - 0.02, wr - 0.22, 0.06),
    ])
    b.add(hs_subd(rear_cowl, levels=1, support_w=0.014), "paint", tint=1)
    # Stepped dual saddle nested deeply inside the cowl upper bezel (no hovering gap!)
    b.add(hs_subd(loft([rsec(0.27, S[1] - 0.09, S[1] + 0.005, S[2] + 0.17, 0.05),
                        rsec(0.31, S[1] - 0.09, S[1] + 0.005, S[2] - 0.13, 0.06),
                        rsec(0.27, S[1] - 0.08, S[1] + 0.038, S[2] - 0.45, 0.05)]), 1, 0.012), "vinyl")
    # Swept cast-alu grab rail + recessed dual-layer LED taillight + blinkers + crisp plate bracket + anchor
    b.add(sweep([(-0.12, S[1] - 0.015, S[2] - 0.44), (-0.13, S[1] + 0.022, wr - 0.18),
                 (0.13, S[1] + 0.022, wr - 0.18), (0.12, S[1] - 0.015, S[2] - 0.44)], 0.014, 8), "alu")
    b.add(hs_bevel(box(0.15, 0.068, 0.042), 0.008, 2), "lens_red", M(0, S[1] - 0.11, wr - 0.225, -0.15))
    b.add(box(0.11, 0.016, 0.012), "chrome", M(0, S[1] - 0.11, wr - 0.244, -0.15), flat=True)
    for sx in (1, -1):
        b.add(box(0.038, 0.048, 0.032), "lens_amber", M(sx * 0.105, S[1] - 0.11, wr - 0.215, -0.15, sx * 0.2))
    # Rear fender + dark license bracket pad + named plate_R anchor (outward normal = +Y*0.238 -Z*0.971)
    b.add(hs_bevel(box(0.17, 0.20, 0.022), 0.006, 2), "plastic_black", M(0, rw + 0.12, wr - 0.215, 0.24))
    B.plate("R", (0, rw + 0.124, wr - 0.230), rot=(-0.24, pi, 0.0), size=(0.16, 0.118))

    # CVT transmission housing + airbox + twin coil shocks + upswept exhaust + heat shield + center stand
    b.add(hs_bevel(box(0.105, 0.13, 0.40), 0.018, 2), "alu", M(0.105, rw + 0.01, wr * 0.5 + 0.02))
    b.add(hs_bevel(box(0.085, 0.095, 0.24), 0.012, 2), "plastic_black", M(0.118, rw + 0.14, wr * 0.5 + 0.02))
    for sx in (1, -1):
        _coil_spring(b, "chrome", sx * 0.115, rw + 0.04, wr + 0.03, S[1] - 0.16, wr + 0.08, r=0.024, coils=5)
    b.add(sweep([(-0.08, 0.28, -0.02), (-0.14, 0.24, wr + 0.18)], 0.018, 10), "steel_dark")
    b.add(cyl(0.042, 0.048, 0.42, 16), "steel_dark", M(-0.148, rw + 0.04, wr + 0.03, pi / 2 - 0.18))
    b.add(hs_bevel(box(0.022, 0.058, 0.30), 0.006, 2), "chrome", M(-0.182, rw + 0.045, wr + 0.03, -0.18))
    b.add(sweep([(-0.08, 0.02, -0.16), (-0.08, 0.18, -0.08)], 0.010, 6), "steel_dark")

    # Handlebar nacelle + instrument bezel + mounted tinted curved glass visor + front fender
    gx, gy, gz = BIKE0["grip"]
    cowl = loft([rsec(0.24, gy - 0.04, gy + 0.06, gz - 0.02, 0.04),
                 rsec(0.42, gy - 0.03, gy + 0.07, gz + 0.04, 0.05),
                 rsec(0.22, gy - 0.03, gy + 0.05, gz + 0.12, 0.04)])
    st.add(hs_subd(cowl, 1, 0.008), "paint", tint=1)
    # Seat flush windshield visor directly into handlebar cowl top (no floating stick gap!)
    st.add(box(0.135, 0.048, 0.018), "plastic_black", M(0, gy + 0.045, gz + 0.025, -0.65), flat=True)
    sg = B.part("steer_glass")
    v_secs = [
        [(-0.105, gy + 0.025, gz + 0.095), (-0.088, gy + 0.155, gz + 0.025)],
        [(-0.04, gy + 0.030, gz + 0.115), (-0.032, gy + 0.165, gz + 0.040)],
        [(0.04, gy + 0.030, gz + 0.115), (0.032, gy + 0.165, gz + 0.040)],
        [(0.105, gy + 0.025, gz + 0.095), (0.088, gy + 0.155, gz + 0.025)],
    ]
    sg.add(hs_subd(solid_loft(v_secs, 0.008), 1, 0.003), "glass")
    f_secs = []
    for k in range(7):
        a = 0.35 + 2.05 * k / 6
        sa, ca = sin(a), cos(a)
        w_f = 0.13 + 0.048 * sin(a * 0.85)
        r_in, r_out = rw + 0.042, rw + 0.072
        f_secs.append([
            (-w_f * 0.48, rw + sa * r_in, wf + ca * r_in),
            (-w_f * 0.36, rw + sa * r_out, wf + ca * r_out),
            (w_f * 0.36, rw + sa * r_out, wf + ca * r_out),
            (w_f * 0.48, rw + sa * r_in, wf + ca * r_in),
        ])
    st.add(hs_subd(loft(f_secs), 1, 0.006), "paint", tint=1)


@vehicle("underbone", "xe số (Honda Wave Alpha / Sirius 110), drivable: flared twin-wing yếm xe leg shield, 28 wire spokes, horizontal finned engine, full chain guard, diamond headlamp; paint A = body", "#b23a3a", "bike", "ride")
def v_underbone(B):
    rw, wf, wr = 0.255, 0.49, -0.52
    S = BIKE0["seat"]
    st = bike_common(B, rw, wf, wr, 0.074, wire_spokes=True, spokes=28, show_caliper=False)
    st.add(hs_bevel(box(0.034, 0.076, 0.046), 0.006, 2), "plastic_red", M(0.052, rw + 0.055, wf - 0.055, -0.35))
    b = B.part("body", ground=True)
    fy = BIKE0["foot_y"]
    fx, fz = BIKE0["foot"]

    # Step-through backbone + tapered steering beak + flared Wave/Sirius twin-wing yếm xe (open engine gap)
    b.add(sweep([(0, 0.86, wf - 0.25), (0, 0.56, 0.18), (0, 0.42, -0.02), (0, 0.54, S[2] - 0.18),
                 (0, S[1] - 0.05, wr + 0.06)], 0.038, 12), "paint", tint=1)
    # Center neck fairing & black inner V-trim
    neck = loft([rsec(0.14, 0.58, 0.70, 0.30, 0.04), rsec(0.18, 0.64, 0.82, 0.34, 0.05),
                 rsec(0.13, 0.72, 0.88, 0.26, 0.04)])
    b.add(hs_subd(neck, 1, 0.008), "paint", tint=1)
    b.add(hs_bevel(box(0.105, 0.26, 0.025), 0.006, 2), "plastic_black", M(0, 0.67, 0.345, -0.18))
    b.add(box(0.058, 0.018, 0.010), "chrome", M(0, 0.77, 0.358, -0.18), flat=True)
    # Flared left & right yếm xe leg-shield wings sweeping gracefully inward beside engine shroud
    for sx in (1, -1):
        wing = loft([
            [(sx * 0.05, 0.38, 0.22), (sx * 0.135, 0.39, 0.21), (sx * 0.130, 0.41, 0.13), (sx * 0.05, 0.40, 0.13)],
            [(sx * 0.07, 0.55, 0.30), (sx * 0.182, 0.56, 0.27), (sx * 0.172, 0.57, 0.16), (sx * 0.06, 0.56, 0.16)],
            [(sx * 0.05, 0.72, 0.32), (sx * 0.145, 0.73, 0.29), (sx * 0.138, 0.74, 0.21), (sx * 0.05, 0.73, 0.22)],
        ])
        b.add(hs_subd(wing, 1, 0.006), "paint", tint=1)
        b.add(box(0.016, 0.020, 0.10), "chrome", M(sx * 0.170, 0.56, 0.215), flat=True)

    # Sweeping painted rear tail cowls blending cleanly forward into backbone (zero vertical step!)
    rear_cowl = loft([rsec(0.17, 0.42, 0.56, 0.06, 0.04),
                      rsec(0.24, fy + 0.08, S[1] - 0.03, -0.06, 0.06),
                      rsec(0.31, S[1] - 0.18, S[1] - 0.02, S[2] - 0.20, 0.07),
                      rsec(0.20, S[1] - 0.14, S[1] - 0.02, wr - 0.14, 0.04)])
    b.add(hs_subd(rear_cowl, 1, 0.01), "paint", tint=1)

    # Horizontal air-cooled 110cc engine: alu crankcase + forward finned cylinder + kickstart + full enclosed chain case
    b.add(hs_bevel(box(0.21, 0.15, 0.24), 0.018, 2), "alu", M(0, 0.28, S[2] + fz - 0.12))
    b.add(cyl(0.068, 0.068, 0.23, 16), "alu", M(0, 0.275, S[2] + fz - 0.12, 0, 0, pi / 2))
    for k in range(5):
        b.add(box(0.13, 0.092, 0.009), "steel_dark", M(0, 0.32 + k * 0.014, S[2] + fz + 0.035 + k * 0.022, 0.32), flat=True)
    b.add(sweep([(-0.11, 0.29, S[2] + fz - 0.12), (-0.135, 0.35, S[2] + fz - 0.20)], 0.008, 6), "chrome")
    # Pressed steel fully enclosed chain guard + twin swingarms + twin chrome coil shocks + footpegs
    b.add(hs_subd(loft([rsec(0.046, rw - 0.05, rw + 0.05, S[2] + fz - 0.10, 0.014),
                        rsec(0.050, rw - 0.075, rw + 0.075, wr, 0.018)]), 1, 0.005), "paint", tint=1)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.08, rw, wr), (sx * 0.08, 0.32, S[2] + fz - 0.14)], 0.015, 8), "steel_dark")
        _coil_spring(b, "chrome", sx * 0.108, rw + 0.03, wr + 0.02, S[1] - 0.12, wr + 0.07, r=0.024, coils=5)
        b.add(cyl(0.011, 0.011, 0.068, 8), "steel", M(sx * (fx - 0.03), fy - 0.02, S[2] + fz, 0, 0, pi / 2))
        b.add(hs_bevel(box(0.095, 0.034, 0.038), 0.006, 2), "rubber", M(sx * (fx + 0.03), fy - 0.02, S[2] + fz))
    b.add(sweep([(-0.075, 0.30, S[2] + fz + 0.04), (-0.135, 0.20, 0.0), (-0.138, 0.23, wr - 0.02)], 0.016, 10), "chrome")
    b.add(cyl(0.034, 0.028, 0.40, 14), "steel_dark", M(-0.142, 0.27, wr - 0.02, pi / 2 - 0.14))
    b.add(hs_bevel(box(0.020, 0.046, 0.28), 0.005, 2), "chrome", M(-0.172, 0.275, wr - 0.01, -0.14))

    # Flush contoured vinyl saddle + compact Wave grab rail + diamond tail lamp + rear fender + plate_R
    b.add(hs_subd(loft([rsec(0.22, S[1] - 0.075, S[1] + 0.002, S[2] + 0.15, 0.04),
                        rsec(0.26, S[1] - 0.075, S[1] + 0.002, S[2] - 0.15, 0.05),
                        rsec(0.22, S[1] - 0.065, S[1] + 0.022, S[2] - 0.42, 0.04)]), 1, 0.01), "vinyl")
    b.add(sweep([(-0.115, S[1] + 0.005, S[2] - 0.40), (-0.115, S[1] + 0.020, S[2] - 0.56),
                 (0.115, S[1] + 0.020, S[2] - 0.56), (0.115, S[1] + 0.005, S[2] - 0.40)], 0.011, 8), "chrome")
    b.add(hs_bevel(box(0.125, 0.062, 0.038), 0.008, 2), "lens_red", M(0, S[1] - 0.09, wr - 0.17, -0.15))
    for sx in (1, -1):
        b.add(box(0.038, 0.046, 0.030), "lens_amber", M(sx * 0.092, S[1] - 0.09, wr - 0.16, -0.15, sx * 0.2))
    b.add(hs_bevel(box(0.16, 0.17, 0.020), 0.005, 2), "plastic_black", M(0, rw + 0.14, wr - 0.19, 0.26))
    B.plate("R", (0, rw + 0.144, wr - 0.204), rot=(-0.26, pi, 0.0), size=(0.16, 0.118))

    # Tapered handlebar cowl, multi-reflector diamond headlamp & blinkers, front fender
    gx, gy, gz = BIKE0["grip"]
    st.add(hs_subd(loft([rsec(0.20, gy - 0.03, gy + 0.06, gz, 0.04),
                         rsec(0.27, gy - 0.03, gy + 0.06, gz + 0.07, 0.04),
                         rsec(0.17, gy - 0.02, gy + 0.045, gz + 0.145, 0.03)]), 1, 0.008), "paint", tint=1)
    st.add(hs_bevel(box(0.14, 0.082, 0.028), 0.006, 2), "glass_lamp", M(0, gy + 0.01, gz + 0.148, -0.15))
    st.add(box(0.125, 0.044, 0.016), "plastic_black", M(0, gy + 0.042, gz + 0.025, -0.62), flat=True)
    for sx in (1, -1):
        st.add(box(0.038, 0.052, 0.024), "lens_amber", M(sx * 0.096, gy + 0.01, gz + 0.138, -0.15, sx * 0.25))
    u_secs = []
    for k in range(7):
        a = 0.40 + 2.05 * k / 6
        sa, ca = sin(a), cos(a)
        w_f = 0.118 + 0.035 * sin(a * 0.85)
        r_in, r_out = rw + 0.042, rw + 0.070
        u_secs.append([
            (-w_f * 0.48, rw + sa * r_in, wf + ca * r_in),
            (-w_f * 0.36, rw + sa * r_out, wf + ca * r_out),
            (w_f * 0.36, rw + sa * r_out, wf + ca * r_out),
            (w_f * 0.48, rw + sa * r_in, wf + ca * r_in),
        ])
    st.add(hs_subd(loft(u_secs), 1, 0.006), "paint", tint=1)


@vehicle("bicycle", "xe đạp Thống Nhất / Phượng Hoàng (VN step-through roadster with hollow wicker basket, rear spring carrier, chain guard & dynamo lamp); paint A = frame", "#2f6a58", "bike", "ride")
def v_bicycle(B):
    rw, wf, wr = 0.3, 0.5, -0.5
    S = BIKE0["seat"]
    st = bike_common(B, rw, wf, wr, 0.03, pegs=False, mirrors=False, grip_mat="#5a351e", ring=True, spokes=32)
    B.anchors.pop("seat2", None)
    b = B.part("body", ground=True)
    fy = BIKE0["foot_y"]
    fx, fz = BIKE0["foot"]
    bb, top = (0, 0.27, S[2] + fz - 0.12), (0, S[1] - 0.1, S[2] + 0.04)
    # Twin-tube step-through frame + head tube + bottom bracket shell + stays
    for p, q, rad in (((0, 0.72, wf - 0.23), (0, 0.56, S[2] + fz - 0.04), 0.017),
                      ((0, 0.83, wf - 0.24), (0, 0.68, S[2] + 0.02), 0.014),
                      ((0, 0.56, S[2] + fz - 0.04), bb, 0.019),
                      (bb, top, 0.017),
                      ((0, 0.70, wf - 0.22), (0, 0.87, wf - 0.25), 0.022)):
        b.add(sweep([p, q], rad, 12), "paint", tint=1)
    b.add(cyl(0.023, 0.023, 0.08, 12), "paint", M(bb[0], bb[1], bb[2], 0, 0, pi / 2), tint=1)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.045, bb[1], bb[2]), (sx * 0.055, rw, wr)], 0.011, 10), "paint", tint=1)
        b.add(sweep([(sx * 0.028, top[1] + 0.02, top[2] - 0.02), (sx * 0.055, rw, wr)], 0.0095, 10), "paint", tint=1)
    # Seat post + contoured sprung leather saddle + twin springs
    b.add(cyl(0.013, 0.013, 0.11, 10), "chrome", M(0, S[1] - 0.06, S[2] + 0.02))
    saddle = loft([rsec(0.055, S[1] - 0.045, S[1], S[2] + 0.12, 0.02),
                   rsec(0.11, S[1] - 0.045, S[1], S[2] + 0.02, 0.03),
                   rsec(0.155, S[1] - 0.045, S[1], S[2] - 0.11, 0.03)])
    b.add(hs_subd(saddle, 1, 0.008), "vinyl")
    for sx in (1, -1):
        b.add(cyl(0.015, 0.015, 0.042, 10), "chrome", M(sx * 0.046, S[1] - 0.055, S[2] - 0.07))

    # Rotating crankset + opposing crank arms + counter-rotating horizontal pedal pivots (seg=2 crisp bevel!)
    dy0, dz0 = (fy - 0.02) - bb[1], (S[2] + fz) - bb[2]
    arm_r = sqrt(dy0 * dy0 + dz0 * dz0)
    crank_a = Asset(f"{B.vid}_crank", B.vid, ground=False, pbr=True)
    crank_a.add(cyl(0.072, 0.072, 0.010, 20), "alu", M(0.058, 0, 0, 0, 0, pi / 2))
    crank_a.add(cyl(0.016, 0.016, 2 * fx + 0.02, 10), "steel", M(0, 0, 0, 0, 0, pi / 2))
    crank_a.add(sweep([(fx, 0, 0), (fx, dy0, dz0)], 0.010, 8), "alu")
    crank_a.add(sweep([(-fx, 0, 0), (-fx, -dy0, -dz0)], 0.010, 8), "alu")
    ped_l = Asset(f"{B.vid}_pedal_L", B.vid, ground=False, pbr=True)
    ped_l.add(hs_bevel(box(0.086, 0.022, 0.092), 0.004, 2), "rubber", M(0.015, 0, 0))
    ped_l.add(cyl(0.006, 0.006, 0.036, 6), "steel", M(-0.012, 0, 0, 0, 0, pi / 2))
    ped_r = Asset(f"{B.vid}_pedal_R", B.vid, ground=False, pbr=True)
    ped_r.add(hs_bevel(box(0.086, 0.022, 0.092), 0.004, 2), "rubber", M(-0.015, 0, 0))
    ped_r.add(cyl(0.006, 0.006, 0.036, 6), "steel", M(0.012, 0, 0, 0, 0, pi / 2))
    B.set_crank(bb, arm_r, {"L": (fx + 0.02, dy0, dz0), "R": (-(fx + 0.02), -dy0, -dz0)}, crank_a, ped_l, ped_r)
    b.add(cyl(0.032, 0.032, 0.015, 14), "steel", M(0.058, rw, wr, 0, 0, pi / 2))
    b.add(sweep([(0.064, bb[1] + 0.065, bb[2]), (0.064, rw + 0.028, wr)], 0.005, 6), "steel_dark")
    b.add(sweep([(0.064, bb[1] - 0.065, bb[2]), (0.064, rw - 0.028, wr)], 0.005, 6), "steel_dark")
    b.add(hs_bevel(box(0.034, 0.14, 0.44), 0.010, 2), "paint", M(0.066, (bb[1] + rw) * 0.5, (bb[2] + wr) * 0.5), tint=1)
    b.add(sweep([(0.05, rw, wr), (0.09, 0.02, wr + 0.08)], 0.008, 6), "steel_dark")

    # Chrome rear carrier rack + spring clamp + streamlined canvas/leather panniers + bedroll
    for sx in (1, -1):
        b.add(sweep([(sx * 0.085, rw * 2 + 0.06, wr - 0.14), (sx * 0.085, rw * 2 + 0.06, wr + 0.18)], 0.007, 6), "chrome")
        b.add(sweep([(sx * 0.085, rw * 2 + 0.05, wr + 0.16), (sx * 0.058, rw, wr)], 0.006, 6), "chrome")
        b.add(sweep([(sx * 0.085, rw * 2 + 0.05, wr - 0.12), (sx * 0.058, rw, wr)], 0.006, 6), "chrome")
    for z in (-0.12, 0.0, 0.12):
        b.add(box(0.17, 0.008, 0.016), "chrome", M(0, rw * 2 + 0.06, wr + z), flat=True)
    b.add(box(0.13, 0.010, 0.16), "steel_dark", M(0, rw * 2 + 0.070, wr + 0.02), flat=True)
    b.add(box(0.042, 0.032, 0.016), "lens_red", M(0, rw * 2 + 0.05, wr - 0.15))
    for sx in (-1, 1):
        pan = loft([rsec(0.075, rw + 0.07, rw + 0.24, wr - 0.13, 0.022),
                    rsec(0.088, rw + 0.06, rw + 0.25, wr - 0.02, 0.026),
                    rsec(0.072, rw + 0.08, rw + 0.24, wr + 0.10, 0.022)])
        b.add(hs_subd(pan, 1, 0.006), "#8b4a26", M(sx * 0.125, 0, 0))
        b.add(hs_bevel(box(0.092, 0.042, 0.23), 0.008, 2), "#6e371a", M(sx * 0.125, rw + 0.25, wr - 0.015, 0, 0, sx * 0.08))
        for bz in (-0.065, 0.045):
            b.add(box(0.012, 0.13, 0.020), "#3e2010", M(sx * 0.168, rw + 0.18, wr - 0.015 + bz), flat=True)
            b.add(box(0.014, 0.018, 0.022), "#d4a842", M(sx * 0.170, rw + 0.12, wr - 0.015 + bz), flat=True)
    b.add(cyl(0.052, 0.052, 0.22, 14), "#3c5a78", M(0, rw * 2 + 0.108, wr + 0.02, 0, 0, pi / 2))
    for lx in (-0.072, 0.072):
        b.add(cyl(0.055, 0.055, 0.014, 14), "#3e2010", M(lx, rw * 2 + 0.108, wr + 0.02, 0, 0, pi / 2))

    # Curved mudguards + fender stays + rim brake calipers
    for cz, a0, a1, par in ((wr, 0.35, 2.65, b), (wf, 0.45, 2.55, st)):
        pts = [(0, rw + sin(a0 + (a1 - a0) * k / 14) * (rw + 0.032), cz + cos(a0 + (a1 - a0) * k / 14) * (rw + 0.032)) for k in range(15)]
        par.add(sweep(pts, 0.022, 10, scale_y=0.25), "paint", tint=1)
        for sx in (1, -1):
            par.add(sweep([(sx * 0.04, rw, cz), (sx * 0.024, rw + sin(1.6) * (rw + 0.032), cz + cos(1.6) * (rw + 0.032))], 0.004, 5), "chrome")
            par.add(hs_bevel(box(0.018, 0.046, 0.020), 0.004, 2), "alu", M(sx * 0.032, rw * 2 - 0.02, cz + (0.14 if par is b else -0.14)))
    for cr, cx in ((0.042, 0.044), (0.035, 0.052), (0.028, 0.060), (0.022, 0.068)):
        b.add(cyl(cr, cr, 0.004, 14), "steel", M(cx, rw, wr, 0, 0, pi / 2))
    b.add(hs_bevel(box(0.024, 0.068, 0.034), 0.005, 2), "steel_dark", M(0.064, rw - 0.05, wr + 0.02))

    # True hollow open-top woven rattan basket + tucked wildflowers + chrome bullet dynamo lamp + bell
    gx, gy, gz = BIKE0["grip"]
    st.add(cyl(0.022, 0.018, 0.020, 14), "chrome", M(0.11, gy + 0.03, gz + 0.01))
    # Basket floor + 4 separate beveled woven walls + braided top rim around an open interior bowl!
    bc_y, bc_z = gy - 0.16, gz + 0.21
    st.add(hs_bevel(box(0.24, 0.018, 0.17), 0.005, 2), "rattan", M(0, bc_y - 0.082, bc_z))
    st.add(hs_bevel(box(0.22, 0.010, 0.15), 0.003, 2), "#5a3d24", M(0, bc_y - 0.072, bc_z))
    for sx in (1, -1):
        st.add(hs_bevel(box(0.018, 0.17, 0.19), 0.005, 2), "rattan", M(sx * 0.132, bc_y, bc_z, 0, 0, -sx * 0.14))
    for dz, tilt in ((-0.092, -0.14), (0.095, 0.14)):
        st.add(hs_bevel(box(0.28, 0.17, 0.018), 0.005, 2), "rattan", M(0, bc_y, bc_z + dz, tilt))
    rim_pts = [(-0.148, bc_y + 0.086, bc_z - 0.105), (0.148, bc_y + 0.086, bc_z - 0.105),
               (0.155, bc_y + 0.086, bc_z + 0.108), (-0.155, bc_y + 0.086, bc_z + 0.108),
               (-0.148, bc_y + 0.086, bc_z - 0.105)]
    st.add(sweep(rim_pts, 0.012, 8), "wood_dark")
    for fl_x, fl_z, fcol in ((-0.05, -0.02, "#f8c630"), (0.02, 0.01, "#ee5b3c"), (0.06, -0.03, "#fff9ea"), (-0.01, -0.04, "#f8c630")):
        st.add(cyl(0.005, 0.004, 0.085, 5), "#558b3c", M(fl_x, bc_y - 0.025, bc_z + fl_z, 0.18, 0, -fl_x * 1.1))
        st.add(sphere(0.018, 6, 4), fcol, M(fl_x * 1.1, bc_y + 0.028, bc_z + fl_z + 0.008))
    for sx in (1, -1):
        st.add(sweep([(sx * 0.08, rw, wf), (sx * 0.11, bc_y - 0.085, bc_z)], 0.006, 6), "chrome")
        st.add(sweep([(sx * gx, gy, gz), (0, 0.84, wf - 0.24)], 0.004, 5), "plastic_black")
    bullet_prof = [(0.0, 0.0), (0.022, 0.004), (0.032, 0.024), (0.036, 0.058), (0.039, 0.072), (0.032, 0.074)]
    st.add(lathe(bullet_prof, 14), "chrome", M(0, gy - 0.29, gz + 0.28, pi / 2, 0, 0))
    st.add(cyl(0.031, 0.031, 0.010, 14), "glass_lamp", M(0, gy - 0.29, gz + 0.354, pi / 2, 0, 0))


def rsec(w, y0, y1, z, c=0.12):
    x = w / 2
    c = min(c, x * 0.9, (y1 - y0) * 0.45)
    return [(x, y0 + c, z), (x, y1 - c, z), (x - c, y1, z), (-x + c, y1, z), (-x, y1 - c, z), (-x, y0 + c, z), (-x + c, y0, z), (x - c, y0, z)]


def solid_loft(grid, thick=0.008):
    """Watertight pure-quad thin shell extruded cleanly along vertex normals from an M x N grid of 3D points."""
    nu, nv = len(grid), len(grid[0])
    ht = thick * 0.5
    nrm = [[Vector((0.0, 0.0, 0.0)) for _ in range(nv)] for _ in range(nu)]
    for u in range(nu - 1):
        for v in range(nv - 1):
            p00, p10, p11, p01 = Vector(grid[u][v]), Vector(grid[u + 1][v]), Vector(grid[u + 1][v + 1]), Vector(grid[u][v + 1])
            fn = (p10 - p00).cross(p01 - p00) + (p11 - p10).cross(p01 - p11)
            for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1)):
                nrm[u + du][v + dv] += fn
    V, F = [], []
    N = nu * nv
    for sign in (1.0, -1.0):
        for u in range(nu):
            for v in range(nv):
                p = Vector(grid[u][v])
                nv_u = nrm[u][v].normalized() if nrm[u][v].length > 1e-8 else Vector((0.0, 1.0, 0.0))
                V.append(tuple(p + nv_u * (sign * ht)))
    idx = lambda s, u, v: s * N + u * nv + v  # noqa: E731
    for u in range(nu - 1):
        for v in range(nv - 1):
            F.append((idx(0, u, v), idx(0, u + 1, v), idx(0, u + 1, v + 1), idx(0, u, v + 1)))
            F.append((idx(1, u, v), idx(1, u, v + 1), idx(1, u + 1, v + 1), idx(1, u + 1, v)))
    for u in range(nu - 1):
        F.append((idx(0, u, 0), idx(1, u, 0), idx(1, u + 1, 0), idx(0, u + 1, 0)))
        F.append((idx(0, u + 1, nv - 1), idx(1, u + 1, nv - 1), idx(1, u, nv - 1), idx(0, u, nv - 1)))
    for v in range(nv - 1):
        F.append((idx(0, 0, v + 1), idx(1, 0, v + 1), idx(1, 0, v), idx(0, 0, v)))
        F.append((idx(0, nu - 1, v), idx(1, nu - 1, v), idx(1, nu - 1, v + 1), idx(0, nu - 1, v + 1)))
    return V, F


def _arch_well(b, Wd, rw, wz, ar, h0, depth=0.30, n=12):
    """Open-bottom semicircular wheelhouse arch liner + inner bulkhead (never extends below h0)."""
    ymin = h0 + 0.012
    for sx in (1, -1):
        x_out, x_in = sx * (Wd * 0.5 - 0.015), sx * (Wd * 0.5 - depth)
        secs = []
        for k in range(n + 1):
            a = -0.15 + (pi + 0.30) * k / n
            yy = max(ymin, rw + sin(a) * ar)
            zz = wz + cos(a) * ar
            secs.append((yy, zz))
        V, F = [], []
        for yy, zz in secs:
            V.extend([(x_out, yy, zz), (x_in, yy, zz), (x_in, min(rw + ar * 1.15, yy + 0.05), zz), (x_out, min(rw + ar * 1.15, yy + 0.05), zz)])
        for k in range(n):
            b0, b1 = k * 4, (k + 1) * 4
            for i in range(4):
                i2 = (i + 1) % 4
                quad = (b0 + i, b1 + i, b1 + i2, b0 + i2)
                F.append(quad if sx < 0 else quad[::-1])
        # Close arch ends & inner bulkhead
        F.extend([(0, 1, 2, 3)[::sx], (n * 4, n * 4 + 3, n * 4 + 2, n * 4 + 1)[::sx]])
        b.add((V, F), "plastic_black", flat=True)
        b.add(box(0.025, ar * 0.92, ar * 1.92), "plastic_black", M(x_in, (ymin + rw + ar) * 0.5, wz), flat=True)


def _car_shell(L, Wd, h0, body, rw, zf, zr, cab, suv=False):
    """Build sculpted automotive monocoque shell (X-mirrored Catmull-Clark SubD with circular wheel arches,
    hood crown bulge, crisp waist crease line, chamfered rocker skirts, and tucked bumpers)."""
    z = lambda f: -L / 2 + L * f  # noqa: E731
    y1 = h0 + body
    ar = rw + 0.068
    hw = Wd * 0.5
    c_r0, _, _, c_r3 = cab

    def arch_ylo(zz):
        lo = h0
        for wz in (zr, zf):
            dz = zz - wz
            if abs(dz) < ar:
                lo = max(lo, rw + sqrt(max(0.0, ar * ar - dz * dz)))
        return lo

    def station_spec(zz):
        f = (zz + L * 0.5) / L
        # Plan-view taper at bumpers (gentle enough to keep wheel-well overhang corners full)
        taper = 1.0
        if f < 0.10:
            taper = 0.86 + 0.14 * (f / 0.10) ** 0.7
        elif f > 0.88:
            taper = 0.86 + 0.14 * ((1.0 - f) / 0.12) ** 0.7
        # Height profile: rear deck (< r0) -> flat beltline (r0..r3) -> curved hood nose (> r3)
        if f > c_r3:
            t_hood = (f - c_r3) / max(0.01, 1.0 - c_r3)
            y_top = y1 - (0.14 if suv else 0.18) * (t_hood ** 1.30)
            y_ctr = y_top + 0.026 * sin(min(1.0, t_hood * 1.15) * pi)
        elif f < c_r0:
            t_tail = (c_r0 - f) / max(0.01, c_r0)
            y_top = y1 - (0.04 if suv else 0.08) * (t_tail ** 1.25)
            y_ctr = y_top + 0.012
        else:
            y_top = y1
            y_ctr = y1 + 0.008
        y_lo = arch_ylo(zz)
        if f < 0.05:
            y_lo = max(y_lo, h0 + 0.06 * (1.0 - f / 0.05))
        elif f > 0.94:
            y_lo = max(y_lo, h0 + 0.03 * ((f - 0.94) / 0.06))
        y_lo = min(y_lo, y_top - 0.08)
        y_belt = y_lo + (y_top - y_lo) * 0.66
        y_mid = y_lo + (y_top - y_lo) * 0.34
        return taper, y_lo, y_mid, y_belt, y_top, y_ctr

    # Station Z coordinates: densely sample both wheel arches + inset nose/tail caps (-0.492L..+0.490L) so fascia sits proud
    zs_raw = [-L * 0.492, -L * 0.465, zr - ar * 1.04, zr - ar * 0.82, zr - ar * 0.45, zr, zr + ar * 0.45,
              zr + ar * 0.82, zr + ar * 1.04, 0.0, zf - ar * 1.04, zf - ar * 0.82, zf - ar * 0.45, zf,
              zf + ar * 0.45, zf + ar * 0.82, zf + ar * 1.04, L * 0.460, L * 0.490]
    zs = []
    for zz in sorted(zs_raw):
        if not zs or zz - zs[-1] > 0.03:
            zs.append(zz)

    # Half-car profile (x >= 0): [bottom centerline, bottom sill, lower side flare, beltline crease, upper shoulder, top centerline]
    V, F = [], []
    n_p = 6
    arch_rows = []
    for iz, zz in enumerate(zs):
        taper, y_lo, y_mid, y_belt, y_top, y_ctr = station_spec(zz)
        is_arch = any(abs(zz - wz) < ar * 0.96 for wz in (zr, zf))
        arch_rows.append(is_arch)
        flare = 0.024 if (is_arch and suv) else (0.014 if is_arch else 0.0)
        sx = hw * taper
        V.extend([
            (0.0, min(y_lo, h0 + 0.14), zz),
            (sx * 0.93, y_lo, zz),
            (sx + flare, y_mid, zz),
            (sx + flare * 0.6, y_belt, zz),
            (sx * 0.89, y_top, zz),
            (0.0, y_ctr, zz),
        ])
    for iz in range(len(zs) - 1):
        r0, r1 = iz * n_p, (iz + 1) * n_p
        for ip in range(n_p - 1):
            F.append((r0 + ip, r0 + ip + 1, r1 + ip + 1, r1 + ip))
    # Clean rear and front endcap quads closing the half-body along z = -L/2 and z = +L/2
    F.append((0, 5, 4, 1))
    F.append((1, 4, 3, 2))
    re = (len(zs) - 1) * n_p
    F.append((re + 0, re + 1, re + 4, re + 5))
    F.append((re + 1, re + 2, re + 3, re + 4))

    def edge_crease(e):
        v0, v1 = e.verts
        p0, p1 = v0.co, v1.co
        # Keep x = 0 symmetry centerline completely smooth except front/rear tip
        if abs(p0.x) < 0.005 and abs(p1.x) < 0.005:
            return 0.0
        # Crease circular wheel arches & lower rocker edge crisp
        idx0, idx1 = v0.index, v1.index
        ip0, ip1 = idx0 % n_p, idx1 % n_p
        iz0, iz1 = idx0 // n_p, idx1 // n_p
        if ip0 == 1 and ip1 == 1:
            return 0.85 if (arch_rows[iz0] or arch_rows[iz1]) else 0.72
        if ip0 == 3 and ip1 == 3:
            return 0.55  # crisp horizontal waist / beltline shoulder crease
        if ip0 == 4 and ip1 == 4:
            return 0.45  # hood/shoulder edge line
        if iz0 == 0 and iz1 == 0 or iz0 == len(zs) - 1 and iz1 == len(zs) - 1:
            return 0.65
        return 0.0

    return hs_subd((V, F), levels=1, support_w=0.0, creases=edge_crease, mirror_x=True)


def car_common(B, L, Wd, h0, body, ch, cab, rw, seat_z, seat2=True, suv=False):
    """Hard-surface drivable car (Mirror + SubD monocoque, open semicircular wheel wells, tumbled-in
    greenhouse with flush A/B/C pillars, VinFast/Toyota chrome V-grille, visible brakes, plate anchors)."""
    z = lambda f: -L / 2 + L * f  # noqa: E731
    y1 = h0 + body
    zf, zr = 0.33 * L, -0.31 * L
    ar = rw + 0.068
    b = B.part("body", ground=True)
    b.add(_car_shell(L, Wd, h0, body, rw, zf, zr, cab, suv=suv), "paint", tint=1)

    # Open semicircular dark wheelhouse arches + optional rugged SUV wheel cladding + fixed brake calipers
    for wz in (zf, zr):
        _arch_well(b, Wd, rw, wz, ar, h0, depth=0.30)
        for sx in (1, -1):
            b.add(box(0.036, rw * 0.24, rw * 0.13), "plastic_red",
                  M(sx * (Wd * 0.5 - 0.175), rw + 0.09, wz + 0.13), flat=True)
            if suv:
                pts = [(sx * (Wd * 0.5 + 0.006), max(h0 + 0.015, rw + sin(a) * ar), wz + cos(a) * ar)
                       for a in [0.08 + (pi - 0.16) * k / 10 for k in range(11)]]
                b.add(sweep(pts, 0.028, 6), "plastic_black")

    # Tumbled-in automotive greenhouse (Wd*0.85 belt -> Wd*0.67 sleek roof) + flush A/B/C(/D) pillars
    r0, r1, r2, r3 = cab
    g = B.part("glass")
    g.add(loft([
        rsec(Wd * 0.85, y1 - 0.02, y1 + 0.05, z(r0), 0.04),
        rsec(Wd * 0.67, y1 + 0.02, y1 + ch - 0.015, z(r1), 0.05),
        rsec(Wd * 0.67, y1 + 0.02, y1 + ch - 0.015, z(r2), 0.05),
        rsec(Wd * 0.85, y1 - 0.02, y1 + 0.05, z(r3), 0.04),
    ]), "glass", flat=True)
    # Arched SubD roof shell + rear shark-fin antenna + flush pillars (r3=front cowl, r2=windshield header, r1=rear header, r0=rear deck)
    roof = loft([
        rsec(Wd * 0.70, y1 + ch - 0.025, y1 + ch + 0.042, z(r1 - 0.015), 0.04),
        rsec(Wd * 0.72, y1 + ch - 0.015, y1 + ch + 0.062, z((r1 + r2) * 0.5), 0.05),
        rsec(Wd * 0.70, y1 + ch - 0.025, y1 + ch + 0.042, z(r2 + 0.015), 0.04),
    ])
    b.add(hs_subd(roof, 1, 0.012), "paint", tint=1)
    b.add(hs_bevel(loft([rsec(0.024, y1 + ch + 0.032, y1 + ch + 0.090, z(r1 + 0.06), 0.006),
                         rsec(0.016, y1 + ch + 0.032, y1 + ch + 0.060, z(r1 + 0.18), 0.005)]), 0.003, 2), "paint", tint=1)

    for sx in (1, -1):
        # Swept front A-pillar (front cowl r3 -> windshield top r2)
        b.add(loft([
            [(sx * Wd * 0.425, y1 - 0.02, z(r3) + 0.025), (sx * Wd * 0.445, y1 - 0.02, z(r3) - 0.025),
             (sx * Wd * 0.445, y1 + 0.04, z(r3) - 0.025), (sx * Wd * 0.425, y1 + 0.04, z(r3) + 0.025)],
            [(sx * Wd * 0.330, y1 + ch - 0.02, z(r2) + 0.025), (sx * Wd * 0.352, y1 + ch - 0.02, z(r2) - 0.025),
             (sx * Wd * 0.352, y1 + ch + 0.025, z(r2) - 0.025), (sx * Wd * 0.330, y1 + ch + 0.025, z(r2) + 0.025)],
        ]), "paint", tint=1)
        # Blackout center B-pillar
        b.add(loft([
            rsec(0.034, y1 - 0.02, y1 + 0.02, z((r1 + r2) * 0.5), 0.006),
            rsec(0.032, y1 + ch - 0.01, y1 + ch + 0.02, z((r1 + r2) * 0.5), 0.006),
        ]), "plastic_black", M(sx * Wd * 0.382, 0, 0, 0, 0, sx * 0.14), flat=True)
        # Tapered rear C-pillar (rear deck r0 -> rear roof header r1)
        b.add(loft([
            [(sx * Wd * 0.425, y1 - 0.02, z(r0) + 0.045), (sx * Wd * 0.448, y1 - 0.02, z(r0) - 0.045),
             (sx * Wd * 0.448, y1 + 0.04, z(r0) - 0.045), (sx * Wd * 0.425, y1 + 0.04, z(r0) + 0.045)],
            [(sx * Wd * 0.330, y1 + ch - 0.02, z(r1) + 0.04), (sx * Wd * 0.352, y1 + ch - 0.02, z(r1) - 0.04),
             (sx * Wd * 0.352, y1 + ch + 0.025, z(r1) - 0.04), (sx * Wd * 0.330, y1 + ch + 0.025, z(r1) + 0.04)],
        ]), "paint", tint=1)
        if suv:
            b.add(box(0.034, ch * 0.90, 0.14), "plastic_black", M(sx * Wd * 0.384, y1 + ch * 0.46, z((r0 + r1) * 0.5), 0.18, 0, sx * 0.14), flat=True)
        # Side mirrors mounted cleanly at FRONT door edge (z(r3) - 0.14) + door handles on front/rear doors
        b.add(box(0.064, 0.030, 0.048), "plastic_black", M(sx * (Wd * 0.44), y1 + 0.03, z(r3) - 0.14), flat=True)
        b.add(hs_bevel(box(0.145, 0.085, 0.100), 0.016, 2), "paint", M(sx * (Wd * 0.515), y1 + 0.055, z(r3) - 0.15), tint=1)
        b.add(box(0.105, 0.014, 0.016), "lens_amber", M(sx * (Wd * 0.52), y1 + 0.055, z(r3) - 0.100), flat=True)
        b.add(box(0.102, 0.054, 0.010), "chrome", M(sx * (Wd * 0.515), y1 + 0.055, z(r3) - 0.202), flat=True)
        for hz in (z(r2) - 0.06, z(r1) - 0.04):
            b.add(box(0.026, 0.024, 0.130), "chrome", M(sx * (Wd * 0.498), y1 - 0.10, hz), flat=True)

    # Front fascia: dark mesh grille, crisp horizontal louvers, chrome V-wing, swept projector headlamps & chin splitter proud of nose (+0.490L)
    zf_n, zr_t = L * 0.490, -L * 0.492
    b.add(hs_bevel(box(Wd * 0.44, 0.145, 0.042), 0.009, 2), "plastic_black", M(0, y1 - 0.215, zf_n - 0.004))
    for k in range(3):
        b.add(box(Wd * 0.40, 0.011, 0.018), "chrome" if k == 1 else "steel_dark",
              M(0, y1 - 0.248 + k * 0.034, zf_n + 0.015), flat=True)
    # Vios / VinFast-inspired chrome V-wing chevron & DRL light blades standing cleanly proud of grille
    for sx in (1, -1):
        b.add(sweep([(0.0, y1 - 0.232, zf_n + 0.024), (sx * Wd * 0.21, y1 - 0.172, zf_n + 0.004)], 0.012, 6), "chrome")
        b.add(sweep([(0.0, y1 - 0.232, zf_n + 0.024), (sx * Wd * 0.23, y1 - 0.152, zf_n - 0.002)], 0.008, 6), "glass_lamp")
    # Lower radiator intake grille + crisp front chin splitter skirt sealing corner tyre overhang
    b.add(hs_bevel(box(Wd * 0.54, 0.105, 0.044), 0.012, 2), "plastic_black", M(0, h0 + 0.10, zf_n - 0.004))
    b.add(box(Wd * 0.84, 0.032, 0.095), "plastic_black", M(0, h0 + 0.042, zf_n - 0.012), flat=True)
    for sx in (1, -1):
        # Angled projector headlamp pod + chrome projector halo + LED optic + corner amber indicator + fog pod
        b.add(hs_bevel(box(0.24, 0.095, 0.044), 0.010, 2), "plastic_black", M(sx * Wd * 0.295, y1 - 0.185, zf_n - 0.020, 0, sx * 0.22))
        b.add(cyl(0.033, 0.033, 0.022, 14), "chrome", M(sx * Wd * 0.275, y1 - 0.185, zf_n + 0.004, pi / 2, sx * 0.22))
        b.add(hs_bevel(box(0.20, 0.075, 0.024), 0.007, 2), "glass_lamp", M(sx * Wd * 0.295, y1 - 0.185, zf_n + 0.008, 0, sx * 0.22))
        b.add(box(0.058, 0.062, 0.024), "lens_amber", M(sx * Wd * 0.372, y1 - 0.185, zf_n - 0.032, 0, sx * 0.36), flat=True)
        b.add(box(0.098, 0.068, 0.032), "plastic_black", M(sx * Wd * 0.31, h0 + 0.11, zf_n - 0.020, 0, sx * 0.22), flat=True)
        b.add(cyl(0.024, 0.024, 0.020, 12), "glass_lamp", M(sx * Wd * 0.31, h0 + 0.11, zf_n - 0.004, pi / 2, sx * 0.22))
        # Wrap-around rear taillights + reverse clear strip + amber turn + lower bumper reflectors proud of tail (-0.492L)
        b.add(hs_bevel(box(0.26, 0.098, 0.044), 0.010, 2), "lens_red", M(sx * Wd * 0.295, y1 - 0.145, zr_t + 0.016, 0, -sx * 0.18))
        b.add(box(0.11, 0.022, 0.020), "#eceff4", M(sx * Wd * 0.26, y1 - 0.145, zr_t - 0.006), flat=True)
        b.add(box(0.065, 0.036, 0.026), "lens_amber", M(sx * Wd * 0.365, y1 - 0.175, zr_t + 0.020, 0, -sx * 0.32), flat=True)
        b.add(box(0.105, 0.026, 0.018), "lens_red", M(sx * Wd * 0.30, h0 + 0.125, zr_t - 0.006), flat=True)
    b.add(box(Wd * 0.34, 0.016, 0.016), "chrome", M(0, y1 - 0.15, zr_t - 0.006), flat=True)

    # Molded bumpers proud of shell + raised plate_F cleanly clear of chin splitter + flush plate_R
    b.add(hs_bevel(box(Wd * 0.80, 0.11, 0.065), 0.018, 2), "plastic_black", M(0, h0 + 0.10, zf_n - 0.015))
    b.add(hs_bevel(box(Wd * 0.80, 0.12, 0.065), 0.018, 2), "plastic_black", M(0, h0 + 0.115, zr_t + 0.015))
    pf_y, pf_z = h0 + 0.155, zf_n + 0.052
    pr_y, pr_z = y1 - 0.24, zr_t - 0.018
    b.add(box(0.535, 0.124, 0.016), "plastic_black", M(0, pf_y, pf_z - 0.008), flat=True)
    b.add(box(0.345, 0.178, 0.016), "plastic_black", M(0, pr_y, pr_z + 0.008), flat=True)
    B.plate("F", (0.0, pf_y, pf_z + 0.004), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))
    B.plate("R", (0.0, pr_y, pr_z - 0.004), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

    # Undercarriage belly + dual chrome exhaust finishers + front windshield wipers (z(r3) cowl)
    b.add(box(Wd * 0.80, 0.055, L * 0.88), "steel_dark", M(0, h0 + 0.028, 0), flat=True)
    for ex in ((-Wd * 0.28, Wd * 0.28) if suv else (-Wd * 0.28,)):
        b.add(cyl(0.028, 0.028, 0.16, 12), "chrome", M(ex, h0 + 0.045, -L * 0.495, pi / 2, 0, 0))
    for sx in (-0.25, 0.25):
        b.add(box(0.40, 0.014, 0.014), "rubber", M(sx, y1 + 0.022, z(r3) + 0.018, 0, 0, 0.10), flat=True)

    # Interior cabin: contoured seats, headrests, dashboard binnacle, center console (clean low-poly silhouettes inside glass)
    sx_d = Wd * 0.22
    sh = CAR["seat_h"]
    seats = [(sx_d, seat_z), (-sx_d, seat_z)] + ([(sx_d, seat_z - 0.85), (-sx_d, seat_z - 0.85)] if seat2 else [])
    for x, zz in seats:
        b.add(box(0.46, 0.11, 0.46), "vinyl", M(x, h0 + sh - 0.05, zz - 0.04), flat=True)
        b.add(box(0.44, 0.56, 0.10), "vinyl", M(x, h0 + sh + 0.27, zz - 0.29, -0.12), flat=True)
        b.add(box(0.22, 0.16, 0.08), "vinyl", M(x, h0 + sh + 0.62, zz - 0.35, -0.12), flat=True)
    gx, gy, gz = CAR["grip"]
    b.add(box(Wd * 0.80, 0.22, 0.30), "plastic_black", M(0, h0 + sh + gy - 0.12, seat_z + gz + 0.26), flat=True)
    b.add(box(0.22, 0.18, 0.70), "plastic_black", M(0, h0 + sh - 0.02, seat_z - 0.10), flat=True)
    B.anchors["seat"] = (sx_d, h0 + sh, seat_z)
    B.anchors["seat2"] = (-sx_d, h0 + sh, seat_z)
    head_top = h0 + sh + SEAT_HIP + (HEAD_TOP - HIP) * 1.06
    assert head_top + 0.03 < y1 + ch, f"{B.vid}: the driver's head ({head_top:.2f} m) does not fit under the roof ({y1 + ch:.2f} m)"
    sw = B.part("steering")
    sw.add(sweep([(0.15 * cos(t * pi / 6), 0.15 * sin(t * pi / 6), 0) for t in range(13)], 0.018, 10), "rubber")
    sw.add(cyl(0.038, 0.038, 0.06, 12), "plastic_black", M(0, 0, 0, pi / 2, 0, 0))
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.13, 0.024, 0.018), "alu", M(cos(t) * 0.075, sin(t) * 0.075, 0, 0, 0, t), flat=True)
    wc = CAR["wheel_c"]
    B.steering = dict(pos=(sx_d + wc[0], h0 + sh + wc[1], seat_z + wc[2]), tilt=-0.35)
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (Wd / 2 - 0.13), rw, zf), rw, 0.22, steer=True, spokes=5, ri_ratio=0.70, side=sx, show_caliper=False)
        B.wheel("wheel_r" + nm, (sx * (Wd / 2 - 0.13), rw, zr), rw, 0.22, spokes=5, ri_ratio=0.70, side=sx, show_caliper=False)
    return b


@vehicle("sedan", "xe con (Toyota Vios / VinFast VF e34), drivable: Mirror+SubD monocoque body, circular arches, visible discs/calipers, chrome V-grille, plate mounts; paint A = body", "#d8dde2", "car", "drive")
def v_sedan(B):
    car_common(B, 4.35, 1.74, 0.18, 0.68, 0.56, (0.10, 0.25, 0.59, 0.76), 0.31, 0.12)


@vehicle("suv", "xe SUV (Toyota Fortuner / VinFast VF 8), drivable: Mirror+SubD muscular arches, roof rails, side steps, skid plates, plate mounts; paint A = body", "#2f4f6f", "car", "drive")
def v_suv(B):
    b = car_common(B, 4.65, 1.84, 0.26, 0.73, 0.62, (0.05, 0.14, 0.60, 0.75), 0.365, 0.15, suv=True)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.59, 1.62, -1.55), (sx * 0.59, 1.67, -1.42), (sx * 0.59, 1.67, 0.48), (sx * 0.59, 1.62, 0.60)], 0.021, 6), "alu")
        b.add(box(0.14, 0.036, 1.56), "plastic_black", M(sx * 0.89, 0.26, 0.0), flat=True)
        b.add(box(0.08, 0.010, 1.46), "alu", M(sx * 0.91, 0.282, 0.0), flat=True)
    b.add(hs_bevel(box(1.06, 0.075, 0.075), 0.012, 2), "alu", M(0, 0.29, 2.26))
    b.add(hs_bevel(box(1.06, 0.075, 0.075), 0.012, 2), "alu", M(0, 0.32, -2.26))


@vehicle("bus", "xe buýt thành phố (THACO / SAMCO city bus), drivable: SubD skirt & rounded roof brow, panoramic glass, bi-fold doors, AC pods, plate mounts; paint A = body", "#2f8f5b", "bus", "drive")
def v_bus(B):
    L, Wd, H, h0, rw = 10.5, 2.36, 2.95, 0.34, 0.50
    zf, zr = L * 0.33, -L * 0.30
    y_belt, y_roof = 1.32, 2.40
    ar = rw + 0.085
    b = B.part("body", ground=True)
    # Sculpted bus lower body skirt (with real open wheelhouse cutouts) + rounded SubD roof cap
    skirt_st = [
        (-L * 0.50, Wd * 0.90, h0 + 0.14, y_belt),
        (-L * 0.48, Wd, h0, y_belt),
        (zr - ar, Wd, h0, y_belt),
        (zr - ar * 0.72, Wd, rw + ar * 0.68, y_belt),
        (zr, Wd, min(y_belt - 0.08, rw + ar), y_belt),
        (zr + ar * 0.72, Wd, rw + ar * 0.68, y_belt),
        (zr + ar, Wd, h0, y_belt),
        (0.0, Wd, h0, y_belt),
        (zf - ar, Wd, h0, y_belt),
        (zf - ar * 0.72, Wd, rw + ar * 0.68, y_belt),
        (zf, Wd, min(y_belt - 0.08, rw + ar), y_belt),
        (zf + ar * 0.72, Wd, rw + ar * 0.68, y_belt),
        (zf + ar, Wd, h0, y_belt),
        (L * 0.47, Wd, h0, y_belt),
        (L * 0.50, Wd * 0.88, h0 + 0.16, y_belt),
    ]
    b.add(loft([rsec(w, ylo, yhi, zz, 0.16) for zz, w, ylo, yhi in skirt_st]), "paint", tint=1)
    roof_st = [
        (-L * 0.50, Wd * 0.90, y_roof, H - 0.14),
        (-L * 0.48, Wd, y_roof, H - 0.04),
        (-L * 0.42, Wd, y_roof, H),
        (0.0, Wd, y_roof, H + 0.02),
        (L * 0.42, Wd, y_roof, H),
        (L * 0.48, Wd, y_roof, H - 0.04),
        (L * 0.50, Wd * 0.88, y_roof, H - 0.18),
    ]
    b.add(loft([rsec(w, ylo, yhi, zz, 0.16) for zz, w, ylo, yhi in roof_st]), "paint", tint=1)

    # Open wheelhouse arches + dark arch lip flares + corner A/D pillars + side mullions
    for wz in (zf, zr):
        _arch_well(b, Wd, rw, wz, ar, h0, depth=0.38)
        for sx in (1, -1):
            b.add(box(0.05, rw * 0.26, rw * 0.16), "steel_dark", M(sx * (Wd * 0.5 - 0.25), rw + 0.11, wz + 0.16), flat=True)
            arch_pts = [(sx * (Wd * 0.5 + 0.005), max(h0 + 0.015, rw + sin(a) * ar), wz + cos(a) * ar)
                        for a in [0.15 + (pi - 0.30) * k / 10 for k in range(11)]]
            b.add(sweep(arch_pts, 0.036, 6), "plastic_black")
    for sx in (1, -1):
        for pz in (-L * 0.48, L * 0.47):
            b.add(box(0.11, y_roof - y_belt + 0.04, 0.12), "paint", M(sx * (Wd * 0.5 - 0.06), (y_belt + y_roof) * 0.5, pz), flat=True, tint=1)
    g = B.part("glass")
    for sx in (1, -1):
        g.add(box(0.022, y_roof - y_belt - 0.02, L * 0.86), "glass", M(sx * (Wd * 0.5 - 0.02), (y_belt + y_roof) * 0.5, -0.02))
    g.add(box(Wd * 0.82, y_roof - y_belt - 0.04, 0.025), "glass", M(0, (y_belt + y_roof) * 0.5, L * 0.49))
    g.add(box(Wd * 0.80, y_roof - y_belt - 0.08, 0.025), "glass", M(0, (y_belt + y_roof) * 0.5 + 0.04, -L * 0.49))
    for k in range(7):
        mz = -L * 0.42 + k * (L * 0.82 / 6)
        for sx in (1, -1):
            b.add(box(0.048, y_roof - y_belt + 0.02, 0.068), "plastic_black", M(sx * (Wd / 2 - 0.01), (y_belt + y_roof) * 0.5, mz), flat=True)
    # Waist stripe + bi-fold passenger doors on right (-x) + wipers + destination LED header
    b.add(box(Wd + 0.025, 0.18, L * 0.90), "#f4f1e8", M(0, 0.92, 0), flat=True)
    for z in (L * 0.38, -L * 0.05):
        b.add(hs_bevel(box(0.055, 2.02, 1.12), 0.012, 2), "plastic_black", M(-Wd / 2 - 0.01, 1.41, z))
        g.add(box(0.024, 1.84, 0.48), "glass", M(-Wd / 2 - 0.024, 1.44, z - 0.26))
        g.add(box(0.024, 1.84, 0.48), "glass", M(-Wd / 2 - 0.024, 1.44, z + 0.26))
    for sx in (-0.42, 0.42):
        b.add(box(0.64, 0.018, 0.018), "rubber", M(sx, y_belt + 0.04, L * 0.502, 0, 0, 0.08), flat=True)
    b.add(hs_bevel(box(Wd * 0.72, 0.28, 0.06), 0.012, 2), "plastic_black", M(0, H - 0.24, L * 0.495))
    b.add(box(Wd * 0.60, 0.19, 0.04), "#ffb347", M(0, H - 0.24, L * 0.490), flat=True)

    # Rooftop Denso AC pod + grille louvers + proud front/rear bumpers (outside ±0.50L) + lamps + plate_F/R + mirrors
    b.add(hs_subd(box(1.42, 0.30, 2.3), 1, 0.04), "#d9dcdf", M(0, H + 0.15, -L * 0.1))
    for k in range(4):
        b.add(box(1.1, 0.035, 0.12), "steel_dark", M(0, H + 0.305, -L * 0.1 - 0.6 + k * 0.4), flat=True)
    b.add(hs_bevel(box(Wd * 0.92, 0.22, 0.14), 0.025, 2), "plastic_black", M(0, h0 + 0.12, L * 0.496))
    b.add(hs_bevel(box(Wd * 0.92, 0.22, 0.14), 0.025, 2), "plastic_black", M(0, h0 + 0.14, -L * 0.496))
    b.add(box(0.54, 0.126, 0.016), "plastic_black", M(0, h0 + 0.12, L * 0.500 + 0.032), flat=True)
    b.add(box(0.35, 0.180, 0.016), "plastic_black", M(0, h0 + 0.16, -(L * 0.500 + 0.032)), flat=True)
    B.plate("F", (0.0, h0 + 0.12, L * 0.500 + 0.044), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))
    B.plate("R", (0.0, h0 + 0.16, -(L * 0.500 + 0.044)), rot=(0.0, pi, 0.0), size=(0.33, 0.165))
    for sx in (1, -1):
        b.add(hs_bevel(box(0.32, 0.12, 0.05), 0.012, 2), "glass_lamp", M(sx * 0.88, 0.72, L * 0.502))
        b.add(box(0.10, 0.10, 0.04), "lens_amber", M(sx * 1.06, 0.72, L * 0.496), flat=True)
        b.add(hs_bevel(box(0.28, 0.14, 0.05), 0.012, 2), "lens_red", M(sx * 0.90, 0.84, -L * 0.502))
        b.add(sweep([(sx * Wd * 0.49, H - 0.85, L / 2 - 0.08), (sx * (Wd * 0.5 + 0.16), H - 0.82, L / 2 + 0.14)], 0.016, 6), "steel_dark")
        b.add(hs_bevel(box(0.12, 0.32, 0.07), 0.012, 2), "plastic_black", M(sx * (Wd * 0.5 + 0.16), H - 0.94, L / 2 + 0.16))

    # Undercarriage + interior floor + driver cockpit + passenger rows (clean flat boxes keep tris well under 18k!) + grab rails
    b.add(box(Wd * 0.90, 0.08, L * 0.92), "steel_dark", M(0, h0 + 0.04, 0), flat=True)
    floor = 0.75
    b.add(box(Wd - 0.12, 0.06, L - 0.44), "plastic_black", M(0, floor - 0.03, 0), flat=True)
    seat_z, sx_d, sh = L / 2 - 1.35, 0.75, CAR["seat_h"]
    b.add(box(0.5, 0.11, 0.46), "vinyl", M(sx_d, floor + sh - 0.05, seat_z - 0.04), flat=True)
    b.add(box(0.48, 0.66, 0.1), "vinyl", M(sx_d, floor + sh + 0.3, seat_z - 0.3, -0.12), flat=True)
    gx, gy, gz = CAR["grip"]
    b.add(box(Wd * 0.88, 0.52, 0.42), "plastic_black", M(0, floor + sh + gy - 0.3, seat_z + gz + 0.36), flat=True)
    for k in range(6):
        for sx in (1, -1):
            rz = L / 2 - 3.2 - k * 1.1
            b.add(box(0.84, 0.12, 0.42), "#7a3b3b", M(sx * 0.62, floor + 0.38, rz), flat=True)
            b.add(box(0.84, 0.54, 0.09), "#7a3b3b", M(sx * 0.62, floor + 0.64, rz - 0.18, -0.1), flat=True)
    for sx in (1, -1):
        b.add(cyl(0.016, 0.016, L * 0.72, 8), "alu", M(sx * 0.55, H - 0.58, -L * 0.08, pi / 2, 0, 0))
    B.anchors["seat"] = (sx_d, floor + sh, seat_z)
    sw = B.part("steering")
    sw.add(sweep([(0.2 * cos(t * pi / 6), 0.2 * sin(t * pi / 6), 0) for t in range(13)], 0.02, 10), "rubber")
    sw.add(cyl(0.04, 0.04, 0.06, 12), "plastic_black", M(0, 0, 0, pi / 2, 0, 0))
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.18, 0.025, 0.02), "alu", M(cos(t) * 0.1, sin(t) * 0.1, 0, 0, 0, t), flat=True)
    wc = CAR["wheel_c"]
    B.steering = dict(pos=(sx_d + wc[0], floor + sh + wc[1], seat_z + wc[2]), tilt=-0.6)
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (Wd / 2 - 0.22), rw, zf), rw, 0.32, steer=True, spokes=6, ri_ratio=0.64, side=sx, show_caliper=False)
        B.wheel("wheel_r" + nm, (sx * (Wd / 2 - 0.22), rw, zr), rw, 0.32, spokes=6, ri_ratio=0.64, side=sx, show_caliper=False)


@vehicle("xichlo", "xích lô (cyclo), drivable 3-wheeler: passenger tub, connected steering stem + brass bell, striped green-cream canopy, plate mount; paint A = body", "#2f6a4a", "trike", "ride")
def v_xichlo(B):
    rw, wf, wr = 0.34, 0.56, -1.04
    dz = -0.60
    S = (BIKE["seat"][0], BIKE["seat"][1], BIKE["seat"][2] + dz)
    gx, gy, gz = BIKE["grip"][0], BIKE["grip"][1], BIKE["grip"][2] + dz
    fy = BIKE["foot_y"]
    fx, fz = BIKE["foot"]
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * 0.48, rw, wf), rw, 0.04, steer=True, ring=True, spokes=24)
    B.wheel("wheel_r", (0.0, rw, wr), rw, 0.045, ring=True, spokes=24)
    # Handlebar steering pivot + continuous stem shaft extending smoothly down into the frame head tube
    B.steer = dict(pos=(0.0, gy - 0.14, gz + 0.04), rake=-0.12)
    st = B.part("steer")
    st.add(sweep([(0.0, gy, gz + 0.025), (0.0, 0.66, gz + 0.042)], 0.015, 10), "chrome")
    st.add(sweep([(-gx - 0.02, gy, gz), (-gx * 0.5, gy + 0.01, gz + 0.02), (0, gy - 0.01, gz + 0.03),
                  (gx * 0.5, gy + 0.01, gz + 0.02), (gx + 0.02, gy, gz)], 0.014, 10), "chrome")
    for sx in (1, -1):
        st.add(cyl(0.022, 0.022, 0.11, 12), "rubber", M(sx * gx, gy, gz, 0, 0, pi / 2))
        st.add(sweep([(sx * (gx - 0.05), gy - 0.008, gz + 0.03), (sx * (gx + 0.02), gy - 0.010, gz + 0.05)], 0.0055, 6), "alu")
    st.add(cyl(0.021, 0.017, 0.018, 14), "gold_leaf", M(0.11, gy + 0.025, gz + 0.015))

    b = B.part("body", ground=True)
    # Head-tube lug collar uniting steering stem smoothly with rear triangle backbone
    b.add(cyl(0.022, 0.022, 0.16, 12), "paint", M(0.0, 0.72, gz + 0.042, -0.12), tint=1)
    # Front axle, leaf springs, steel under-frame & sculpted SubD passenger carriage tub
    b.add(cyl(0.018, 0.018, 0.96, 10), "steel_dark", M(0, rw, wf, 0, 0, pi / 2))
    for sx in (1, -1):
        b.add(sweep([(sx * 0.34, rw, wf - 0.22), (sx * 0.34, 0.38, wf), (sx * 0.34, rw, wf + 0.22)], 0.012, 6), "steel_dark")
        b.add(sweep([(sx * 0.34, 0.38, wf + 0.20), (sx * 0.34, 0.38, 0.18), (0.0, 0.52, 0.14)], 0.016, 8), "paint", tint=1)
    b.add(hs_subd(loft([rsec(0.86, 0.39, 0.64, z, 0.05) for z in (0.16, 0.96)]), 1, 0.012), "paint", tint=1)
    b.add(hs_bevel(box(0.88, 0.68, 0.07), 0.015, 2), "paint", M(0, 0.88, 0.18, -0.18), tint=1)
    for sx in (1, -1):
        b.add(hs_bevel(box(0.042, 0.34, 0.76), 0.01, 2), "paint", M(sx * 0.44, 0.76, 0.56), tint=1)
        b.add(sweep([(sx * 0.45, 0.93, 0.20), (sx * 0.45, 0.93, 0.70), (sx * 0.45, 0.86, 0.94)], 0.022, 8), "chrome")
        b.add(box(0.035, 0.045, 0.06), "lens_amber", M(sx * 0.46, 0.84, 0.90), flat=True)
    b.add(hs_bevel(box(0.76, 0.09, 0.56), 0.025, 2), "vinyl", M(0, 0.64, 0.52))
    b.add(hs_bevel(box(0.74, 0.50, 0.06), 0.02, 2), "vinyl", M(0, 0.94, 0.25, -0.18))
    b.add(box(0.72, 0.03, 0.30), "wood_weathered", M(0, 0.375, 0.98, -0.10), flat=True)

    # Classic Hanoi/Saigon striped green & cream folding canopy + tubular chrome canopy bows + brass carriage lamp
    n_stripes = 7
    for si in range(n_stripes):
        a0, a1 = pi * si / n_stripes, pi * (si + 1) / n_stripes
        s_grid = []
        for k in range(3):
            a = a0 + (a1 - a0) * k / 2
            s_grid.append([(0.445 * cos(a), 0.98 + 0.375 * sin(a), zz) for zz in (0.14, 0.38, 0.64)])
        b.add(solid_loft(s_grid, 0.008), "#265341" if si % 2 == 0 else "#ede7d5")
    # Scalloped front valance trim & chrome canopy bows
    b.add(sweep([(0.448 * cos(a), 0.95 + 0.378 * sin(a), 0.64) for a in [i * pi / 12 for i in range(13)]], 0.012, 6), "#ede7d5")
    for bz in (0.16, 0.38, 0.60):
        b.add(sweep([(0.43 * cos(a), 0.98 + 0.36 * sin(a), bz) for a in [i * pi / 12 for i in range(13)]], 0.009, 6), "chrome")
    b.add(cyl(0.042, 0.042, 0.04, 12), "gold_leaf", M(0, 0.48, 0.97, pi / 2))
    b.add(sphere(0.038, 10, 6), "glass_lamp", M(0, 0.48, 0.99))

    # Rear bicycle triangle, crankset, mudguard, saddle, taillight + plate_R mount
    bb = (0.0, fy - 0.02, S[2] + fz - 0.08)
    for p, q in (((0, 0.52, 0.14), bb), (bb, (0, S[1] - 0.08, S[2])), ((0, 0.52, 0.14), (0, 0.68, gz + 0.04)),
                 ((0, 0.68, gz + 0.04), (0, S[1] - 0.08, S[2]))):
        b.add(sweep([p, q], 0.021, 10), "paint", tint=1)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.04, bb[1], bb[2]), (sx * 0.055, rw, wr)], 0.013, 8), "steel_dark")
        b.add(sweep([(sx * 0.03, S[1] - 0.08, S[2]), (sx * 0.055, rw, wr)], 0.011, 8), "steel_dark")
        b.add(cyl(0.012, 0.012, 0.06, 8), "steel", M(sx * (fx - 0.02), fy - 0.02, S[2] + fz, 0, 0, pi / 2))
        b.add(hs_bevel(box(0.09, 0.022, 0.09), 0.004, 2), "rubber", M(sx * (fx + 0.03), fy - 0.02, S[2] + fz))
    b.add(cyl(0.068, 0.068, 0.010, 18), "alu", M(0.056, bb[1], bb[2], 0, 0, pi / 2))
    b.add(sweep([(0.058, bb[1] + 0.06, bb[2]), (0.058, rw + 0.025, wr)], 0.005, 6), "steel_dark")
    b.add(sweep([(0.058, bb[1] - 0.06, bb[2]), (0.058, rw - 0.025, wr)], 0.005, 6), "steel_dark")
    b.add(sweep([(0, rw + sin(a) * (rw + 0.032), wr + cos(a) * (rw + 0.032)) for a in [0.45 + 1.9 * k / 10 for k in range(11)]], 0.022, 8, scale_y=0.25), "paint", tint=1)
    b.add(hs_subd(loft([rsec(0.14, S[1] - 0.05, S[1], S[2] + 0.10, 0.02), rsec(0.22, S[1] - 0.05, S[1], S[2] - 0.10, 0.03)]), 1, 0.008), "vinyl")
    b.add(box(0.08, 0.045, 0.03), "lens_red", M(0, 0.66, wr - 0.24), flat=True)
    b.add(box(0.20, 0.15, 0.014), "plastic_black", M(0, 0.52, wr - 0.245), flat=True)
    B.plate("R", (0.0, 0.52, wr - 0.256), rot=(0.0, pi, 0.0), size=(0.19, 0.14))
    B.anchors["seat"] = S
    B.anchors["seat2"] = (0.0, 0.64, 0.48)


@vehicle("bagac", "xe ba gác máy (motorized cargo trike), drivable 3-wheeler: clean steel drop-side cargo bed, differential axle + leaf springs, rear fenders, plate mount; paint A = front", "#2f6db5", "trike", "ride")
def v_bagac(B):
    rw, wf, wr = 0.27, 1.04, -0.62
    dz = 0.38
    S = (BIKE["seat"][0], BIKE["seat"][1], BIKE["seat"][2] + dz)
    gx, gy, gz = BIKE["grip"][0], BIKE["grip"][1], BIKE["grip"][2] + dz
    fy = BIKE["foot_y"]
    fx, fz = BIKE["foot"]
    head_pt = (0.0, gy - 0.11, wf - 0.30)
    rake = atan2(head_pt[2] - wf, head_pt[1] - rw)
    B.steer = dict(pos=(0.0, rw, wf), rake=rake)
    B.wheel("wheel_f", (0.0, rw, wf), rw, 0.08, under="steer", spokes=5, ri_ratio=0.68, show_caliper=False)
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_r" + nm, (sx * 0.52, rw, wr), rw, 0.11, spokes=5, ri_ratio=0.65, side=sx, show_caliper=False)

    st = B.part("steer")
    st.add(sweep([(-gx - 0.02, gy, gz), (-gx * 0.45, gy + 0.01, gz + 0.02), (0, gy - 0.01, gz + 0.03),
                  (gx * 0.45, gy + 0.01, gz + 0.02), (gx + 0.02, gy, gz)], 0.015, 10), "chrome")
    for sx in (1, -1):
        st.add(cyl(0.024, 0.024, 0.115, 12), "rubber", M(sx * gx, gy, gz, 0, 0, pi / 2))
        st.add(sweep([(sx * 0.068, rw, wf), (sx * 0.068, gy - 0.08, gz + 0.10)], 0.022, 10), "chrome")
    st.add(hs_subd(loft([rsec(0.22, gy - 0.03, gy + 0.06, gz - 0.02, 0.04),
                         rsec(0.28, gy - 0.03, gy + 0.06, gz + 0.06, 0.04),
                         rsec(0.18, gy - 0.02, gy + 0.04, gz + 0.14, 0.03)]), 1, 0.008), "paint", tint=1)
    st.add(hs_bevel(box(0.15, 0.09, 0.03), 0.006, 2), "glass_lamp", M(0, gy + 0.01, gz + 0.145, -0.15))
    for sx in (1, -1):
        st.add(box(0.045, 0.055, 0.025), "lens_amber", M(sx * 0.10, gy + 0.01, gz + 0.135, -0.15, sx * 0.25), flat=True)
    # Front mudguard clear of tyre
    bf_secs = []
    for k in range(7):
        a = 0.42 + 1.95 * k / 6
        sa, ca = sin(a), cos(a)
        r_in, r_out = rw + 0.04, rw + 0.068
        bf_secs.append([(-0.06, rw + sa * r_in, wf + ca * r_in), (-0.048, rw + sa * r_out, wf + ca * r_out),
                        (0.048, rw + sa * r_out, wf + ca * r_out), (0.06, rw + sa * r_in, wf + ca * r_in)])
    st.add(hs_subd(loft(bf_secs), 1, 0.005), "paint", tint=1)

    b = B.part("body", ground=True)
    # Tucked underbone leg shields (clean pinch-free bevel clear of front fork sweep), engine & saddle
    b.add(hs_subd(loft([rsec(0.22, 0.44, 0.56, wf - 0.45, 0.05),
                        rsec(0.32, 0.52, 0.72, wf - 0.36, 0.07),
                        rsec(0.22, 0.70, 0.86, wf - 0.36, 0.05)]), 1, 0.005), "paint", tint=1)
    b.add(sweep([(0, 0.84, wf - 0.33), (0, 0.50, 0.46), (0, 0.44, 0.24), (0, S[1] - 0.06, S[2] - 0.18)], 0.042, 10), "paint", tint=1)
    b.add(hs_bevel(box(0.22, 0.18, 0.24), 0.018, 2), "alu", M(0, 0.32, 0.34))
    for k in range(4):
        b.add(box(0.14, 0.10, 0.010), "steel_dark", M(0, 0.34 + k * 0.02, 0.44 + k * 0.018, 0.3), flat=True)
    b.add(cyl(0.034, 0.030, 0.42, 14), "chrome", M(-0.14, 0.25, 0.05, pi / 2 - 0.06))
    b.add(hs_subd(loft([rsec(0.26, S[1] - 0.065, S[1], S[2] + 0.14, 0.04),
                        rsec(0.26, S[1] - 0.065, S[1], S[2] - 0.20, 0.04)]), 1, 0.008), "vinyl")
    for sx in (1, -1):
        b.add(cyl(0.012, 0.012, 0.07, 8), "steel", M(sx * (fx - 0.02), fy - 0.02, S[2] + fz, 0, 0, pi / 2))
        b.add(hs_bevel(box(0.09, 0.032, 0.036), 0.005, 2), "rubber", M(sx * (fx + 0.03), fy - 0.02, S[2] + fz))

    # Rear chassis rails + differential axle housing + leaf springs + curved rear mudguards (ZERO seg=1 pillowing!)
    for sx in (1, -1):
        b.add(box(0.048, 0.062, 1.56), "steel_dark", M(sx * 0.32, 0.43, -0.58), flat=True)
        # Multi-leaf spring pack + vertical damper coil
        for li in range(3):
            b.add(box(0.042, 0.012, 0.56 - li * 0.10), "steel_dark", M(sx * 0.32, rw + 0.055 - li * 0.014, wr), flat=True)
        _coil_spring(b, "chrome", sx * 0.36, rw + 0.02, wr - 0.04, 0.46, wr - 0.04, r=0.024, coils=4)
        # Curved rear fender mudguard arched neatly over wheel_rl / wheel_rr
        rf_pts = [(sx * 0.52, rw + sin(a) * (rw + 0.052), wr + cos(a) * (rw + 0.052)) for a in [0.45 + 2.24 * k / 10 for k in range(11)]]
        b.add(sweep(rf_pts, 0.072, 8, scale_y=0.22), "steel_dark")
    b.add(cyl(0.032, 0.032, 0.92, 12), "steel_dark", M(0, rw, wr, 0, 0, pi / 2))
    b.add(sphere(0.072, 10, 6), "steel_dark", M(0, rw, wr))

    # Crisp flat-shaded structural drop-side steel cargo bed with vertical stake posts, planks & side ribs
    b.add(box(1.12, 0.055, 1.56), "steel_dark", M(0, 0.49, -0.58), flat=True)
    for pi_x in (-0.42, -0.21, 0.0, 0.21, 0.42):
        b.add(box(0.18, 0.022, 1.48), "wood_weathered", M(pi_x, 0.526, -0.58), flat=True)
    for sx in (1, -1):
        b.add(box(0.032, 0.24, 1.56), "paint", M(sx * 0.54, 0.635, -0.58), flat=True, tint=1)
        b.add(box(0.042, 0.026, 1.58), "steel_dark", M(sx * 0.545, 0.755, -0.58), flat=True)
        for sz in (-1.34, -0.84, -0.32, 0.18):
            b.add(box(0.048, 0.28, 0.034), "steel_dark", M(sx * 0.545, 0.625, sz), flat=True)
        b.add(box(0.042, 0.024, 1.56), "steel_dark", M(sx * 0.548, 0.63, -0.58), flat=True)
        # Rear lamp housing + red/amber lenses
        b.add(box(0.20, 0.070, 0.045), "steel_dark", M(sx * 0.40, 0.59, -1.37), flat=True)
        b.add(box(0.10, 0.052, 0.020), "lens_red", M(sx * 0.44, 0.59, -1.39), flat=True)
        b.add(box(0.055, 0.052, 0.020), "lens_amber", M(sx * 0.35, 0.59, -1.39), flat=True)
    # Tailgate + bulkhead front headboard + crisp black plate_R mount
    b.add(box(1.12, 0.24, 0.034), "paint", M(0, 0.635, -1.35), flat=True, tint=1)
    b.add(box(1.12, 0.28, 0.034), "paint", M(0, 0.655, 0.19), flat=True, tint=1)
    b.add(box(1.13, 0.028, 0.044), "steel_dark", M(0, 0.755, -1.35), flat=True)
    b.add(box(1.13, 0.028, 0.044), "steel_dark", M(0, 0.795, 0.19), flat=True)
    b.add(box(0.205, 0.155, 0.015), "plastic_black", M(0, 0.45, -1.385), flat=True)
    B.plate("R", (0.0, 0.45, -1.398), rot=(0.0, pi, 0.0), size=(0.19, 0.14))
    B.anchors["seat"] = S


@vehicle("xuong", "xuồng ba lá (Mekong wooden rowboat), drivable watercraft: tapered hull ribs, gunwales, duckboards, bench thwarts, bow lamp, oar; paint A = hull", "#7a4e2d", "boat", "paddle")
def v_xuong(B):
    L, Bw = 4.6, 1.15
    b = B.part("body", ground=False)
    secs = []
    def hull_w(f):
        return max(0.03, (Bw / 2) * (0.28 + 0.72 * sin(pi * min(1, f * 1.12)) if f < 0.55 else sin(pi * 0.5 * (1 - f) / 0.45) ** 0.85))
    def hull_tb(f):
        top = 0.34 + 0.16 * max(0.0, (f - 0.6) / 0.4) ** 2 + 0.08 * max(0.0, (0.3 - f) / 0.3) ** 2
        bot = -0.18 + 0.14 * max(0.0, (f - 0.75) / 0.25) ** 2 + 0.10 * max(0.0, (0.2 - f) / 0.2) ** 2
        return top, bot
    for k in range(21):
        f = k / 20
        w = hull_w(f)
        top, bot = hull_tb(f)
        z = -L / 2 + L * f
        outer = [(-w, top, z), (-w * 0.85, (top + bot) * 0.5, z), (-w * 0.45, bot, z), (w * 0.45, bot, z), (w * 0.85, (top + bot) * 0.5, z), (w, top, z)]
        inner = [(max(0.01, w - 0.04) * 0.9, top, z), (max(0.01, w - 0.04) * 0.75, 0.07, z), (-max(0.01, w - 0.04) * 0.75, 0.07, z), (-max(0.01, w - 0.04) * 0.9, top, z)]
        secs.append(outer + inner)
    b.add(loft(secs), "paint", tint=1)
    # Gunwale rub-rails + tapered prow/stern stemposts + 7 interior hull ribs (kept strictly inside hull!)
    for sx in (1, -1):
        g_pts = [(sx * hull_w(k / 20), hull_tb(k / 20)[0] + 0.01, -L / 2 + L * k / 20) for k in range(21)]
        b.add(sweep(g_pts, 0.018, 6), "wood_dark")
    for f0, f1 in ((0.03, 0.06), (0.94, 0.97)):
        z0 = -L / 2 + L * 0.5 * (f0 + f1)
        t0, b0 = hull_tb(0.5 * (f0 + f1))
        b.add(box(0.026, (t0 - b0) + 0.06, 0.07), "wood_dark", M(0, 0.5 * (t0 + b0) + 0.02, z0), flat=True)
    for k in range(7):
        f = 0.18 + 0.64 * k / 6
        rw_k = hull_w(f) * 0.80
        top_k = hull_tb(f)[0] - 0.03
        zz = -L / 2 + L * f
        b.add(sweep([(-rw_k, top_k, zz), (-rw_k * 0.70, 0.075, zz), (rw_k * 0.70, 0.075, zz), (rw_k, top_k, zz)], 0.013, 5), "wood_dark")
    # Slatted duckboards clipped cleanly inside hull contour + bench thwarts + bow lamp + oar
    for dx in (-0.15, 0.0, 0.15):
        b.add(box(0.11, 0.022, 2.45), "wood_weathered", M(dx, 0.058, 0.0), flat=True)
    for zz in (-1.25, 0.35, 1.35):
        f_th = (zz + L * 0.5) / L
        tw_t = max(0.36, hull_w(f_th) * 1.65)
        b.add(hs_bevel(box(tw_t, 0.038, 0.23), 0.008, 2), "wood", M(0, 0.30, zz))
    b.add(cyl(0.032, 0.032, 0.04, 10), "chrome", M(0, 0.53, L * 0.43, pi / 2))
    b.add(sphere(0.028, 8, 5), "glass_lamp", M(0, 0.53, L * 0.45))
    b.add(box(0.06, 0.03, 0.03), "lens_red", M(0, 0.44, -L * 0.44), flat=True)
    b.add(cyl(0.018, 0.018, 1.65, 8), "bamboo_old", M(0.18, 0.38, -0.45, pi / 2 - 0.12, 0.18))
    b.add(hs_bevel(box(0.11, 0.018, 0.42), 0.004, 2), "wood_weathered", M(0.32, 0.28, -1.25, -0.12, 0.18))
    B.anchors["seat"] = (0.0, 0.32, -1.25)
    B.anchors["seat2"] = (0.0, 0.32, 0.35)


@vehicle("boat_motor", "ca nô / thuyền máy (Mekong motorboat), drivable watercraft: tapered fiberglass hull & cockpit floor, console hoop, curved windshield, outboard + prop; paint A = hull", "#2f4f7f", "boat", "drive")
def v_boat_motor(B):
    L, Bw = 5.4, 1.85
    b = B.part("body", ground=False)
    secs = []
    def hull_w(f):
        return max(0.04, (Bw / 2) * (0.78 + 0.22 * sin(pi * min(1, f * 1.15)) if f < 0.6 else sin(pi * 0.5 * (1 - f) / 0.4) ** 0.85))
    def hull_tb(f):
        top = 0.62 + 0.24 * max(0.0, (f - 0.6) / 0.4) ** 2
        bot = -0.22 + 0.16 * max(0.0, (f - 0.7) / 0.3) ** 2
        return top, bot
    for k in range(21):
        f = k / 20
        w = hull_w(f)
        top, bot = hull_tb(f)
        z = -L / 2 + L * f
        outer = [(-w, top, z), (-w * 0.92, (top + bot) * 0.5, z), (-w * 0.55, bot, z), (w * 0.55, bot, z), (w * 0.92, (top + bot) * 0.5, z), (w, top, z)]
        inner = [(max(0.02, w - 0.06), top, z), (max(0.02, w - 0.08), 0.12, z), (-max(0.02, w - 0.08), 0.12, z), (-max(0.02, w - 0.06), top, z)]
        secs.append(outer + inner)
    b.add(loft(secs), "paint", tint=1)
    # Rubber gunwale rub-rails + hull ribs + custom tapered cockpit floor strictly inside hull envelope!
    for sx in (1, -1):
        g_pts = [(sx * hull_w(k / 20), hull_tb(k / 20)[0] + 0.012, -L / 2 + L * k / 20) for k in range(21)]
        b.add(sweep(g_pts, 0.022, 6), "plastic_black")
    for k in range(5):
        f = 0.18 + 0.58 * k / 4
        rw_k = hull_w(f) - 0.11
        top_k = hull_tb(f)[0] - 0.06
        zz = -L / 2 + L * f
        b.add(sweep([(-rw_k, top_k, zz), (-rw_k * 0.72, 0.13, zz), (rw_k * 0.72, 0.13, zz), (rw_k, top_k, zz)], 0.014, 5), "#dcd8ce")
    fl_secs = []
    for k in range(12):
        f = 0.12 + 0.62 * k / 11
        fw = max(0.10, (hull_w(f) - 0.18) * 1.15)
        fl_secs.append(rsec(fw, 0.08, 0.12, -L / 2 + L * f, 0.02))
    b.add(loft(fl_secs), "#e8e4da")

    # Helm & forward benches strictly clear of hull walls, center console + throttle + curved windshield
    for bz in (-0.25, 1.15):
        f_b = (bz + L * 0.5) / L
        bw_max = min(1.08, (hull_w(f_b) - 0.16) * 1.75)
        b.add(hs_bevel(box(bw_max, 0.28, 0.42), 0.02, 2), "vinyl", M(0, 0.23, bz))
        b.add(hs_bevel(box(bw_max - 0.04, 0.24, 0.08), 0.015, 2), "vinyl", M(0, 0.44, bz - 0.18, -0.12))
    b.add(hs_bevel(box(0.82, 0.84, 0.54), 0.028, 2), "#f2efe6", M(0, 0.54, 0.36))
    b.add(hs_bevel(box(0.09, 0.10, 0.14), 0.01, 2), "plastic_black", M(-0.34, 0.96, 0.24))
    b.add(sweep([(-0.34, 0.98, 0.24), (-0.34, 1.12, 0.29)], 0.010, 6), "chrome")
    b.add(sphere(0.024, 8, 5), "plastic_red", M(-0.34, 1.13, 0.30))
    b.add(sweep([(-0.44, 0.95, 0.48), (-0.44, 1.30, 0.50), (0.44, 1.30, 0.50), (0.44, 0.95, 0.48)], 0.014, 6), "chrome")
    ws_grid = [[(wx, 0.94, 0.62 - 0.04 * (wx * wx * 4)), (wx * 0.94, 1.28, 0.48 - 0.04 * (wx * wx * 4))] for wx in (-0.40, -0.14, 0.14, 0.40)]
    B.part("glass").add(hs_subd(solid_loft(ws_grid, 0.014), 1, 0.004), "glass")

    # Bow rails hugging tapered gunwale + spotlight + nav lamps + outboard motor with 3-blade prop
    for sx in (1, -1):
        br_pts = [(sx * (hull_w(f) - 0.04), hull_tb(f)[0] + 0.09, -L / 2 + L * f) for f in (0.62, 0.72, 0.82, 0.90)]
        b.add(sweep(br_pts, 0.014, 6), "chrome")
        for f in (0.64, 0.78, 0.89):
            b.add(cyl(0.010, 0.010, 0.09, 6), "chrome", M(sx * (hull_w(f) - 0.04), hull_tb(f)[0] + 0.045, -L / 2 + L * f))
        b.add(box(0.09, 0.055, 0.09), "lens_red" if sx < 0 else "lens_amber", M(sx * 0.54, 0.68, 1.92), flat=True)
    b.add(cyl(0.052, 0.052, 0.06, 12), "chrome", M(0, 0.84, 2.38, pi / 2))
    b.add(sphere(0.046, 10, 6), "glass_lamp", M(0, 0.84, 2.41))
    b.add(hs_bevel(box(0.26, 0.26, 0.20), 0.015, 2), "alu", M(0, 0.54, -L / 2 - 0.06))
    b.add(hs_subd(box(0.38, 0.52, 0.44), 1, 0.03), "steel_dark", M(0, 0.72, -L / 2 - 0.24))
    b.add(hs_bevel(box(0.11, 0.66, 0.24), 0.015, 2), "steel_dark", M(0, 0.14, -L / 2 - 0.26))
    b.add(box(0.24, 0.018, 0.28), "steel_dark", M(0, -0.02, -L / 2 - 0.28), flat=True)
    b.add(cyl(0.048, 0.048, 0.16, 10), "alu", M(0, -0.14, -L / 2 - 0.31, pi / 2))
    for k in range(3):
        a = k * 2 * pi / 3
        b.add(box(0.016, 0.11, 0.055), "alu", M(sin(a) * 0.075, -0.14 + cos(a) * 0.075, -L / 2 - 0.36, 0.3, 0, -a), flat=True)
    sw = B.part("steering")
    sw.add(sweep([(0.16 * cos(t * pi / 6), 0.16 * sin(t * pi / 6), 0) for t in range(13)], 0.016, 10), "rubber")
    sw.add(cyl(0.032, 0.032, 0.05, 12), "plastic_black", M(0, 0, 0, pi / 2))
    for t in (0.0, 2 * pi / 3, 4 * pi / 3):
        sw.add(box(0.15, 0.02, 0.016), "alu", M(cos(t) * 0.08, sin(t) * 0.08, 0, 0, 0, t), flat=True)
    seat_z, sh = -0.25, 0.37
    wc = CAR["wheel_c"]
    B.steering = dict(pos=(wc[0], sh + wc[1], seat_z + wc[2]), tilt=-0.55)
    B.anchors["seat"] = (0.0, sh, seat_z)
    B.anchors["seat2"] = (0.0, sh, 1.15)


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


LOD = {0: 1.0, 1: 0.046, 2: 0.036}  # LOD1 (~850-1,250 tris, every pack <= 190 KiB), LOD2 (~200-460 tris)
LOD2_SILHOUETTE = {
    "skin", "hair", "top", "inner_top", "trousers", "vest", "skirt", "apron", "poncho",
    "shoes", "sneakers", "boots", "clogs", "sandals", "coat_skirt", "panel_F", "panel_B",
    "legwrap", "backpack", "bag", "headwrap", "headwrap_bun",
}
LOD1_SKIP_MICRO = {
    "button", "epaulette_btn", "pocket_btn", "buckle_star", "scarf_tail", "scarf_tails",
    "binding", "steth_tip", "steth_bell", "piping", "chest_badge", "chest_crest", "badge_115_cross",
    "placket", "epaulette_bar", "buckle", "pocket", "pocket_flap", "lapel",
    "knee_pad", "sole", "zipper", "reflective_trim", "badge", "badge_115", "rag",
    "shoe_trim", "whistle_cord", "clipboard_paper", "scarf_knot", "sash_trim",
    "band", "headwrap_band", "lanyard_strap", "lanyard_card", "dslr_strap",
}


def lod_mesh(D, lod, col, name):
    """Decimate every piece of a Dresser for a LOD; returns the merged mesh dict. LOD0 & LOD1 retain UVs + textures."""
    sub = bpy.data.collections.new(name)
    col.children.link(sub)
    parts, part_names = [], []
    for p in D.pieces:
        base = p.ratio if p.ratio is not None else 0.3
        r = base * LOD[lod] if lod else base
        if lod and p.name == "skin":
            r = 0.018 if lod == 1 else 0.008
        if lod == 1 and p.name == "hair":
            r = min(1.0, base * 0.08)
        if lod == 1 and p.name == "headwrap":
            r = min(r, 0.016)
        if lod and p.name.startswith("hair_"):
            continue
        if lod and p.name in ("lashes", "eyes"):
            continue
        if lod == 2 and (p.name not in LOD2_SILHOUETTE or (p.name not in ("skin", "top", "trousers", "hair", "shoes", "sneakers", "boots", "clogs", "sandals", "skirt", "vest", "poncho", "apron", "coat_skirt") and len(p.V) < 400)):
            continue
        if lod == 1 and (p.name in LOD1_SKIP_MICRO or len(p.V) < 400):
            if p.name in LOD1_SKIP_MICRO:
                continue
            r = min(1.0, base * 0.16)
        if lod == 0 and p.name in ("skirt", "apron", "panel_f", "panel_b"):
            r = 1.0
        keep_pin = (lod == 0) or (lod == 1 and p.name in ("skin", "top"))
        dec = HU.decimate(p, min(1.0, r), sub, keep=keep_pin, uv=(lod <= 1))
        if lod == 0 and len(dec["V"]) and len(dec["T"]) and p.name not in ("skirt", "apron", "panel_f", "panel_b") and (min(1.0, r) < 0.995 or p.name in ("coat_skirt", "top")):
            V_d, W_d = dec["V"], dec["W"]
            has_fl_d = (W_d[:, HU.BI["flap_F"]] + W_d[:, HU.BI["flap_F2"]] + W_d[:, HU.BI["flap_B"]] + W_d[:, HU.BI["flap_B2"]]) > 0.005
            arm_d = (W_d[:, HU.BI["upperarm_L"]] + W_d[:, HU.BI["upperarm_R"]] + W_d[:, HU.BI["forearm_L"]] + W_d[:, HU.BI["forearm_R"]] + W_d[:, HU.BI["hand_L"]] + W_d[:, HU.BI["hand_R"]]) > 0.30
            # Smooth decimated/subdivided bevels/bands inside wide safety-apron joint zones (keep front & back flaps separate!)
            if arm_d.any():
                dec["W"] = _edge_smooth_weights(V_d, dec["T"], W_d, arm_d & (V_d[:, 1] >= D.y["elbow"] - 0.155) & (V_d[:, 1] <= D.y["elbow"] + 0.105), iters=80, max_grad=5.5)
            m_sh_d = (~has_fl_d) & (((~arm_d) & (V_d[:, 1] >= 1.11) & (V_d[:, 1] <= 1.38)) | (arm_d & (V_d[:, 1] >= D.y["elbow"] - 0.01)))
            if m_sh_d.any():
                dec["W"] = _edge_smooth_weights(V_d, dec["T"], dec["W"], m_sh_d, iters=180, max_grad=3.8)
            m_tor_d = (~has_fl_d) & (~arm_d) & (V_d[:, 1] >= 0.87) & (V_d[:, 1] <= 1.38)
            if m_tor_d.any():
                dec["W"] = _edge_smooth_weights(V_d, dec["T"], dec["W"], m_tor_d, iters=180, max_grad=3.8)
            m_groin_d = (~has_fl_d) & (~arm_d) & (V_d[:, 1] >= (0.64 if p.name == "coat_skirt" else 0.482)) & (V_d[:, 1] <= 0.94)
            if m_groin_d.any():
                dec["W"] = _edge_smooth_weights(V_d, dec["T"], dec["W"], m_groin_d, iters=260, max_grad=6.2 if p.name == "coat_skirt" else 2.55)
            if p.name in ("top", "vest", "coat_skirt", "skirt") and float(V_d[:, 1].min()) < 0.88:
                m_ut_d = (~arm_d) & (V_d[:, 1] >= 0.20) & (V_d[:, 1] <= 1.04)
                if m_ut_d.any():
                    z_g_du = (-0.06, 0.08, 1.1, 2.4) if p.name in ("coat_skirt", "skirt") else (-0.055, 0.075, 1.15, 2.6)
                    dec["W"] = _edge_smooth_weights(V_d, dec["T"], dec["W"], m_ut_d, iters=900, z_grad=z_g_du)
            m_knee_d = (~has_fl_d) & (~arm_d) & (V_d[:, 1] >= D.y["knee"] - 0.155) & (V_d[:, 1] <= D.y["knee"] + 0.032)
            if m_knee_d.any():
                dec["W"] = _edge_smooth_weights(V_d, dec["T"], dec["W"], m_knee_d, iters=160, max_grad=6.5)
            if arm_d.any():
                m_cuff_d = arm_d & (V_d[:, 1] <= D.y["elbow"] - 0.135)
                if m_cuff_d.any():
                    dec["W"] = _edge_smooth_weights(V_d, dec["T"], dec["W"], m_cuff_d, iters=64, max_grad=4.2, max_edge_len=0.032)
        parts.append(dec)
        part_names.append(p.name)
    if lod == 0 and parts:
        from mathutils.bvhtree import BVHTree
        arm_b_d = (HU.BI["upperarm_L"], HU.BI["upperarm_R"], HU.BI["forearm_L"], HU.BI["forearm_R"], HU.BI["hand_L"], HU.BI["hand_R"])
        # Re-push decimated sleeveless tank top clear outside decimated skin AND sync upper weights cleanly to TRUNK skin ONLY
        sk_parts = [dc_d for nm_d, dc_d in zip(part_names, parts) if nm_d == "skin" and len(dc_d["V"]) and len(dc_d["T"])]
        if sk_parts and not any(nm_p in ("collar", "lapel", "tie", "lanyard", "badge", "pocket", "belt", "apron") for nm_p in part_names):
            skV0, skT0, skW0 = sk_parts[0]["V"], sk_parts[0]["T"], np.asarray(sk_parts[0]["W"], dtype=float)
            m_sk_tr0 = skW0[:, arm_b_d].sum(1) < 0.40
            skV_tr0, skW_tr0 = skV0[m_sk_tr0], skW0[m_sk_tr0]
            bvh_sk_d = BVHTree.FromPolygons([Vector(v) for v in skV0], [tuple(int(t) for t in f) for f in skT0])
            for nm_d, dc_d in zip(part_names, parts):
                if nm_d not in ("top", "binding") or not len(dc_d["V"]):
                    continue
                Vt_d = np.array(dc_d["V"], dtype=float, copy=True)
                ch_td = False
                for vi_d in range(len(Vt_d)):
                    if Vt_d[vi_d, 1] < 0.72 or Vt_d[vi_d, 1] > 1.36:
                        continue
                    loc, nrm, _, dist = bvh_sk_d.find_nearest(Vector(Vt_d[vi_d]))
                    if loc is not None and dist < 0.032:
                        lp = np.array([loc.x, loc.y, loc.z])
                        ln = np.array([nrm.x, nrm.y, nrm.z])
                        ln /= max(float(np.linalg.norm(ln)), 1e-6)
                        req_sk = 0.0170 if nm_d == "top" else 0.0215
                        if float(np.dot(Vt_d[vi_d] - lp, ln)) < req_sk - 0.0005:
                            Vt_d[vi_d] = lp + ln * req_sk
                            ch_td = True
                if ch_td:
                    dc_d["V"] = Vt_d
                # Match decimated sleeveless top & neckline binding cleanly to trunk skin shoulders/spine
                if len(skV_tr0) and float(np.abs(Vt_d[:, 0]).max()) < 0.20 and float(Vt_d[:, 1].max()) > 1.25:
                    Wd_t = np.array(dc_d["W"], dtype=float, copy=True)
                    y_sync_s = 1.20 if nm_d == "top" else 1.22
                    for vi_d in np.nonzero(Vt_d[:, 1] >= y_sync_s)[0]:
                        jt_s = int(np.argmin(((skV_tr0 - Vt_d[vi_d]) ** 2).sum(1)))
                        Wd_t[vi_d] = skW_tr0[jt_s]
                    m_st_clr = (np.abs(Vt_d[:, 0]) < 0.095) & (Vt_d[:, 1] >= 1.02) & (Vt_d[:, 1] <= 1.28) & (Wd_t[:, arm_b_d].sum(1) > 0.0)
                    if m_st_clr.any():
                        Wd_t[m_st_clr, HU.BI["spine"]] += Wd_t[m_st_clr][:, arm_b_d].sum(1)
                        for bi_ad in arm_b_d:
                            Wd_t[m_st_clr, bi_ad] = 0.0
                    m_sl_t = (Vt_d[:, 1] >= 1.02) & (Vt_d[:, 1] <= 1.34)
                    if m_sl_t.any():
                        dc_d["W"] = _edge_smooth_weights(Vt_d, dc_d["T"], Wd_t, m_sl_t, iters=64, max_grad=3.8)
                    else:
                        dc_d["W"] = Wd_t
        # Re-push decimated footwear & shorts outside decimated skin + identical 2D analytic ankle across skin/trousers/shoes
        _ANK_LO, _ANK_HI = ANKLE - 0.020, ANKLE + 0.048
        _sh_names_d = ("shoes", "boots", "sneakers", "clogs", "shoe_trim")
        bvh_sk_a = None
        if sk_parts:
            skV_a, skT_a = sk_parts[0]["V"], sk_parts[0]["T"]
            if len(skV_a) and float(skV_a[:, 1].min()) <= 0.160:
                bvh_sk_a = BVHTree.FromPolygons([Vector(v) for v in skV_a], [tuple(int(t) for t in f) for f in skT_a])
        for nm_d, dc_d in zip(part_names, parts):
            if not len(dc_d["V"]):
                continue
            is_ft_p = nm_d in _sh_names_d
            if not (is_ft_p or nm_d in ("skin", "trousers")):
                continue
            Vf_d = np.array(dc_d["V"], dtype=float, copy=True)
            Wf_d = np.array(dc_d["W"], dtype=float, copy=True)
            is_shorts_d = (nm_d == "trousers" and float(Vf_d[:, 1].min()) > 0.35)
            if bvh_sk_a is not None and (nm_d in _sh_names_d or is_shorts_d):
                ch_fd = False
                for vi_d in range(len(Vf_d)):
                    if is_shorts_d:
                        if Vf_d[vi_d, 1] < 0.40 or Vf_d[vi_d, 1] > 0.72:
                            continue
                        req_f = 0.0125
                        max_d = 0.024
                    else:
                        y_min_fd = 0.020 if nm_d == "shoe_trim" else 0.015
                        if Vf_d[vi_d, 1] < y_min_fd or Vf_d[vi_d, 1] > 0.150:
                            continue
                        req_f = 0.0245 if Vf_d[vi_d, 1] >= 0.072 else (0.0200 if Vf_d[vi_d, 2] < 0.025 else 0.0160)
                        max_d = 0.034
                    loc, nrm, _, dist = bvh_sk_a.find_nearest(Vector(Vf_d[vi_d]))
                    if loc is not None and dist < max_d:
                        lp = np.array([loc.x, loc.y, loc.z])
                        ln = np.array([nrm.x, nrm.y, nrm.z])
                        ln /= max(float(np.linalg.norm(ln)), 1e-6)
                        if float(np.dot(Vf_d[vi_d] - lp, ln)) < req_f - 0.0005:
                            Vf_d[vi_d] = lp + ln * req_f
                            ch_fd = True
                if ch_fd:
                    dc_d["V"] = Vf_d
            # Pure analytic 2D linear ramp (instep z>+0.045 shifts ramp up smoothly so low shoes keep 100% foot while ankle keeps v10 [0.050..0.118])
            z_fwd_d = np.maximum(0.0, Vf_d[:, 2] - 0.050) * 0.50
            ya_lo_d = _ANK_LO + z_fwd_d
            ya_hi_d = _ANK_HI + z_fwd_d
            for hi_sh, hi_ft in ((HU.BI["shin_L"], HU.BI["foot_L"]), (HU.BI["shin_R"], HU.BI["foot_R"])):
                s_af_d = Wf_d[:, hi_sh] + Wf_d[:, hi_ft]
                m_hi_d = (Vf_d[:, 1] > ya_hi_d) & (Vf_d[:, 1] <= 0.22) & (s_af_d > 0.50) & (Wf_d[:, hi_ft] > 0.0)
                if m_hi_d.any():
                    Wf_d[m_hi_d, hi_sh] += Wf_d[m_hi_d, hi_ft]
                    Wf_d[m_hi_d, hi_ft] = 0.0
                if is_ft_p or nm_d == "skin":
                    m_lo_d = (Vf_d[:, 1] < ya_lo_d) & (s_af_d > 0.50) & (Wf_d[:, hi_sh] > 0.0)
                    if m_lo_d.any():
                        Wf_d[m_lo_d, hi_ft] += Wf_d[m_lo_d, hi_sh]
                        Wf_d[m_lo_d, hi_sh] = 0.0
                    m_band_d = (Vf_d[:, 1] >= ya_lo_d) & (Vf_d[:, 1] <= ya_hi_d) & (s_af_d > 0.72) & ((Wf_d[:, hi_sh] > 0.01) | (Wf_d[:, hi_ft] > 0.01))
                    if m_band_d.any():
                        u_ad = np.clip((Vf_d[m_band_d, 1] - ya_lo_d[m_band_d]) / 0.068, 0.0, 1.0)
                        Wf_d[m_band_d, hi_sh] = s_af_d[m_band_d] * u_ad
                        Wf_d[m_band_d, hi_ft] = s_af_d[m_band_d] * (1.0 - u_ad)
            dc_d["W"] = Wf_d
        # Push vest outside top & collect carrier points for exact overlay sync
        t_vs, t_ws, t_tris_bvh, t_trunk_bvh = [], [], [], []
        v_vs, v_ws, v_tris_bvh = [], [], []
        tr_vs_d, tr_ws_d, tr_tris_bvh = [], [], []
        ap_vs, ap_ws, ap_tris_bvh = [], [], []
        off_t_b, off_t_tb, off_v_b, off_a_b, off_tr_b = 0, 0, 0, 0, 0
        fa_hd_b = (HU.BI["forearm_L"], HU.BI["forearm_R"], HU.BI["hand_L"], HU.BI["hand_R"])
        ua_b_d = (HU.BI["upperarm_L"], HU.BI["upperarm_R"])
        for nm_d, dc_d in zip(part_names, parts):
            if nm_d == "top" and len(dc_d["V"]):
                W_top_d = np.asarray(dc_d["W"], dtype=float)
                m_nt_d = (W_top_d[:, fa_hd_b].sum(1) < 0.05) & (W_top_d[:, ua_b_d].sum(1) < 0.55)
                if m_nt_d.any():
                    t_vs.append(np.asarray(dc_d["V"], dtype=float)[m_nt_d])
                    t_ws.append(np.asarray(dc_d["W"], dtype=float)[m_nt_d])
                V_t_i = np.asarray(dc_d["V"], dtype=float)
                m_trk_only = (W_top_d[:, fa_hd_b].sum(1) < 0.05) & (W_top_d[:, ua_b_d].sum(1) < 0.55)
                t_tris_bvh.append((V_t_i, dc_d["T"], off_t_b))
                off_t_b += len(V_t_i)
                t_tris_trk = [f for f in dc_d["T"] if all(m_trk_only[int(vi)] for vi in f)]
                if t_tris_trk:
                    t_trunk_bvh.append((V_t_i, t_tris_trk, off_t_tb))
                    off_t_tb += len(V_t_i)
            elif nm_d == "vest" and len(dc_d["V"]):
                m_nv_d = np.asarray(dc_d["W"], dtype=float)[:, arm_b_d].sum(1) < 0.45
                if m_nv_d.any():
                    v_vs.append(np.asarray(dc_d["V"], dtype=float)[m_nv_d])
                    v_ws.append(np.asarray(dc_d["W"], dtype=float)[m_nv_d])
                v_tris_bvh.append((np.asarray(dc_d["V"], dtype=float), dc_d["T"], off_v_b))
                off_v_b += len(dc_d["V"])
            elif nm_d == "trousers" and len(dc_d["V"]):
                tr_vs_d.append(np.asarray(dc_d["V"], dtype=float))
                tr_ws_d.append(np.asarray(dc_d["W"], dtype=float))
                tr_tris_bvh.append((np.asarray(dc_d["V"], dtype=float), dc_d["T"], off_tr_b))
                off_tr_b += len(dc_d["V"])
            elif nm_d == "apron" and len(dc_d["V"]):
                ap_vs.append(np.asarray(dc_d["V"], dtype=float))
                ap_ws.append(np.asarray(dc_d["W"], dtype=float))
                ap_tris_bvh.append((np.asarray(dc_d["V"], dtype=float), dc_d["T"], off_a_b))
                off_a_b += len(dc_d["V"])
        if t_vs:
            tv_all, tw_all = np.vstack(t_vs), np.vstack(t_ws)
            top_V_b = np.vstack([v for v, _, _ in t_tris_bvh])
            top_T_b = [tuple(int(x) + o for x in f) for _, t, o in t_tris_bvh for f in t]
            bvh_top_d = BVHTree.FromPolygons([Vector(v) for v in top_V_b], top_T_b) if top_T_b else None
            if t_trunk_bvh:
                t_V_tb = np.vstack([v for v, _, _ in t_trunk_bvh])
                t_T_tb = [tuple(int(x) + o for x in f) for _, t, o in t_trunk_bvh for f in t]
                bvh_top_trk_d = BVHTree.FromPolygons([Vector(v) for v in t_V_tb], t_T_tb) if t_T_tb else bvh_top_d
            else:
                bvh_top_trk_d = bvh_top_d
            bvh_vest_d = None
            if v_vs:
                vv_all, vw_all = np.vstack(v_vs), np.vstack(v_ws)
                v_V_b = np.vstack([v for v, _, _ in v_tris_bvh])
                v_T_b = [tuple(int(x) + o for x in f) for _, t, o in v_tris_bvh for f in t]
                bvh_vest_d = BVHTree.FromPolygons([Vector(v) for v in v_V_b], v_T_b) if v_T_b else None
            bvh_apron_d = None
            if ap_tris_bvh:
                a_V_b = np.vstack([v for v, _, _ in ap_tris_bvh])
                a_T_b = [tuple(int(x) + o for x in f) for _, t, o in ap_tris_bvh for f in t]
                bvh_apron_d = BVHTree.FromPolygons([Vector(v) for v in a_V_b], a_T_b) if a_T_b else None
            bvh_tr_d = None
            if tr_tris_bvh:
                tr_V_b = np.vstack([v for v, _, _ in tr_tris_bvh])
                tr_T_b = [tuple(int(x) + o for x in f) for _, t, o in tr_tris_bvh for f in t]
                bvh_tr_d = BVHTree.FromPolygons([Vector(v) for v in tr_V_b], tr_T_b) if tr_T_b else None
            _SYNC_EXACT = ("lapel", "binding", "placket", "piping", "lanyard", "backpack_strap", "vest", "vest_stripe", "holster", "pocket", "pocket_flap", "knee_pad", "tie", "collar", "scarf", "scarf_red", "scarf_tails", "scarf_knot", "strap", "band", "zipper", "belt")
            _SMALL_SMOOTH = ("stethoscope", "inner_top", "collar", "scarf", "scarf_red", "scarf_tails", "scarf_knot", "binding", "strap", "band", "zipper", "belt")
            for nm_d, dc_d in zip(part_names, parts):
                if not len(dc_d["V"]) or not len(dc_d["T"]):
                    continue
                if nm_d not in _SYNC_EXACT and nm_d not in ("inner_top", "stethoscope"):
                    continue
                Vd = np.array(dc_d["V"], dtype=float, copy=True)
                if nm_d == "piping" and float(Vd[:, 2].min()) < -0.20:
                    continue
                if nm_d == "strap" and float(Vd[:, 1].max()) < float(D.y["hip"]) - 0.03:
                    continue
                if nm_d in ("pocket", "pocket_flap", "knee_pad") and float(Vd[:, 1].max()) < float(D.y["hip"]) - 0.03 and tr_vs_d:
                    tr_va, tr_wa = np.vstack(tr_vs_d), np.vstack(tr_ws_d)
                    Wd_pk = np.array(dc_d["W"], dtype=float, copy=True)
                    for vi_d in range(len(Vd)):
                        Wd_pk[vi_d] = tr_wa[int(np.argmin(((tr_va - Vd[vi_d]) ** 2).sum(1)))]
                    dc_d["W"] = _edge_smooth_weights(Vd, dc_d["T"], Wd_pk, np.ones(len(Vd), dtype=bool), iters=240, max_grad=6.0 if nm_d == "knee_pad" else 1.6)
                    continue
                if nm_d == "band" and float(Vd[:, 1].max()) < float(D.y["hip"]) - 0.03 and tr_vs_d:
                    if bvh_tr_d is not None:
                        ch_bd = False
                        for vi_d in range(len(Vd)):
                            loc, nrm, _, dist = bvh_tr_d.find_nearest(Vector(Vd[vi_d]))
                            if loc is not None and dist < 0.022:
                                lp = np.array([loc.x, loc.y, loc.z])
                                ln = np.array([nrm.x, nrm.y, nrm.z])
                                ln /= max(float(np.linalg.norm(ln)), 1e-6)
                                if float(np.dot(Vd[vi_d] - lp, ln)) < 0.0052:
                                    Vd[vi_d] = lp + ln * 0.0056
                                    ch_bd = True
                        if ch_bd:
                            dc_d["V"] = Vd
                    tr_va, tr_wa = np.vstack(tr_vs_d), np.vstack(tr_ws_d)
                    Wd_bd = np.array(dc_d["W"], dtype=float, copy=True)
                    for vi_d in range(len(Vd)):
                        Wd_bd[vi_d] = tr_wa[int(np.argmin(((tr_va - Vd[vi_d]) ** 2).sum(1)))]
                    dc_d["W"] = _edge_smooth_weights(Vd, dc_d["T"], Wd_bd, np.ones(len(Vd), dtype=bool), iters=160, max_grad=6.0)
                    continue
                is_ap_trim = bool(bvh_apron_d is not None and ((nm_d == "strap" and float(Vd[:, 1].max()) < float(D.y["waist"]) + 0.04) or (nm_d in ("pocket", "pocket_flap", "piping") and float(Vd[:, 1].max()) < float(D.y["waist"]) + 0.04 and float(Vd[:, 2].min()) > float(D.neck_z) - 0.02) or (nm_d == "piping" and float(Vd[:, 1].min()) > float(D.y["waist"]) - 0.10 and float(Vd[:, 2].min()) > float(D.neck_z) - 0.02)))
                if is_ap_trim and nm_d != "strap":
                    ch_ap = False
                    req_ap = 0.0068 if nm_d == "pocket" else (0.0085 if nm_d == "pocket_flap" else 0.0060)
                    for vi_d in range(len(Vd)):
                        loc, nrm, _, dist = bvh_apron_d.find_nearest(Vector(Vd[vi_d]))
                        if loc is not None and dist < 0.024:
                            lp = np.array([loc.x, loc.y, loc.z])
                            ln = np.array([nrm.x, nrm.y, nrm.z])
                            ln /= max(float(np.linalg.norm(ln)), 1e-6)
                            if float(np.dot(Vd[vi_d] - lp, ln)) < req_ap:
                                Vd[vi_d] = lp + ln * (req_ap + 0.0005)
                                ch_ap = True
                    if ch_ap:
                        dc_d["V"] = Vd
                use_vest = bool(bvh_vest_d is not None and ((nm_d in ("vest_stripe", "holster") and float(Vd[:, 1].max()) >= float(D.y["waist"]) - 0.14) or (nm_d in ("band", "zipper", "pocket", "pocket_flap") and float(Vd[:, 1].max()) >= float(D.y["waist"]) - 0.04)))
                bvh_push_d = bvh_vest_d if use_vest else (bvh_top_trk_d if nm_d == "vest" else bvh_top_d)
                if bvh_push_d is not None and nm_d in ("collar", "binding", "scarf", "scarf_red", "vest", "vest_stripe", "lanyard", "backpack_strap", "strap"):
                    ch_v = False
                    for vi_d in range(len(Vd)):
                        if nm_d == "strap" and (Vd[vi_d, 1] < float(D.y["waist"]) - 0.02 or Vd[vi_d, 2] < -0.14):
                            continue
                        req_t = (0.0155 if (abs(Vd[vi_d, 0]) >= 0.115 and Vd[vi_d, 1] >= 1.04) else 0.0135) if nm_d == "vest" else (0.0125 if nm_d in ("strap", "backpack_strap") else (0.0072 if nm_d in ("collar", "scarf", "scarf_red") else 0.0052))
                        loc, nrm, _, dist = bvh_push_d.find_nearest(Vector(Vd[vi_d]))
                        if loc is not None and dist < 0.028:
                            lp = np.array([loc.x, loc.y, loc.z])
                            ln = np.array([nrm.x, nrm.y, nrm.z])
                            ln /= max(float(np.linalg.norm(ln)), 1e-6)
                            if float(np.dot(Vd[vi_d] - lp, ln)) < req_t:
                                Vd[vi_d] = lp + ln * (req_t + 0.0005)
                                ch_v = True
                    if ch_v:
                        dc_d["V"] = Vd
                if bvh_top_d is not None and nm_d == "inner_top":
                    bvh_sk_it = BVHTree.FromPolygons([Vector(v) for v in sk_parts[0]["V"]], [tuple(int(t) for t in f) for f in sk_parts[0]["T"]]) if sk_parts else None
                    ch_it = False
                    for vi_d in range(len(Vd)):
                        if Vd[vi_d, 1] < 0.80 or Vd[vi_d, 1] >= float(D.y["neck"]) - 0.055 or abs(Vd[vi_d, 0]) < 0.05:
                            continue
                        loc, nrm, _, dist = bvh_top_d.find_nearest(Vector(Vd[vi_d]))
                        if loc is not None and dist < 0.022:
                            lp = np.array([loc.x, loc.y, loc.z])
                            ln = np.array([nrm.x, nrm.y, nrm.z])
                            ln /= max(float(np.linalg.norm(ln)), 1e-6)
                            if float(np.dot(Vd[vi_d] - lp, ln)) > -0.0080:
                                np_it = lp - ln * 0.0085
                                if bvh_sk_it is not None:
                                    ls, ns, _, ds = bvh_sk_it.find_nearest(Vector(np_it))
                                    if ls is not None and ds < 0.02:
                                        lsp = np.array([ls.x, ls.y, ls.z])
                                        lsn = np.array([ns.x, ns.y, ns.z]) / max(float(np.linalg.norm([ns.x, ns.y, ns.z])), 1e-6)
                                        if float(np.dot(np_it - lsp, lsn)) < 0.0038:
                                            np_it = lsp + lsn * 0.0040
                                Vd[vi_d] = np_it
                                ch_it = True
                    if ch_it:
                        dc_d["V"] = Vd
                if nm_d == "belt" and tr_vs_d:
                    tr_va_b, tr_wa_b = np.vstack(tr_vs_d), np.vstack(tr_ws_d)
                    ref_v_d = np.vstack([tv_all, tr_va_b])
                    ref_w_d = np.vstack([tw_all, tr_wa_b])
                elif is_ap_trim:
                    ref_v_d, ref_w_d = np.vstack(ap_vs), np.vstack(ap_ws)
                else:
                    ref_v_d = vv_all if use_vest else tv_all
                    ref_w_d = vw_all if use_vest else tw_all
                Wd = np.array(dc_d["W"], dtype=float, copy=True)
                ad = Wd[:, arm_b_d].sum(1) >= 0.60
                y_lo_d = 0.72 if nm_d == "vest" else ((float(D.y["waist"]) - 0.045) if nm_d == "strap" else (0.80 if nm_d == "inner_top" else -9.0))
                y_hi_d = (float(D.y["neck"]) - 0.045) if nm_d in ("stethoscope", "lanyard", "strap", "scarf", "scarf_red") else 9.0
                ms = (~ad) & (Vd[:, 1] >= y_lo_d) & (Vd[:, 1] <= y_hi_d)
                d2_lim = 0.0120 if nm_d in ("inner_top", "collar", "vest", "vest_stripe", "holster", "scarf", "scarf_red", "belt") else 0.0036
                for vi_d in np.nonzero(ms)[0]:
                    d2 = ((ref_v_d - Vd[vi_d]) ** 2).sum(1)
                    jt = int(np.argmin(d2))
                    if d2[jt] < d2_lim:
                        Wd[vi_d] = ref_w_d[jt]
                if nm_d == "holster":
                    n_v_h = len(Vd)
                    adj_h = [[] for _ in range(n_v_h)]
                    for f in dc_d["T"]:
                        for a_h, b_h in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])):
                            adj_h[int(a_h)].append(int(b_h)); adj_h[int(b_h)].append(int(a_h))
                    seen_h = [False] * n_v_h
                    Wd_h = np.zeros_like(Wd)
                    hw_i, sp_i = HU.BI["hips"], HU.BI["spine"]
                    for i_h in range(n_v_h):
                        if seen_h[i_h]:
                            continue
                        q_h = [i_h]; seen_h[i_h] = True; comp_h = [i_h]
                        while q_h:
                            u_h = q_h.pop()
                            for v_h in adj_h[u_h]:
                                if not seen_h[v_h]:
                                    seen_h[v_h] = True; q_h.append(v_h); comp_h.append(v_h)
                        c_idx_h = np.asarray(comp_h, dtype=int)
                        ctr_y = float(Vd[c_idx_h, 1].mean())
                        t_hs = float(np.clip((ctr_y - float(D.y["waist"]) + 0.04) / 0.18, 0.0, 1.0))
                        Wd_h[c_idx_h, hw_i] = 1.0 - t_hs
                        Wd_h[c_idx_h, sp_i] = t_hs
                    dc_d["W"] = Wd_h
                elif nm_d == "vest":
                    v_b1, v_b2 = HU.BI["flap_B"], HU.BI["flap_B2"]
                    sv_b = Wd[:, v_b1] + Wd[:, v_b2]
                    if (sv_b > 0.0).any():
                        mb_v = sv_b > 0.0
                        Wd[mb_v, HU.BI["hips"]] += sv_b[mb_v]
                        Wd[mb_v, v_b1] = 0.0
                        Wd[mb_v, v_b2] = 0.0
                    ms_v = (~ad) & (Vd[:, 1] >= 0.72)
                    dc_d["W"] = _edge_smooth_weights(Vd, dc_d["T"], Wd, ms_v, iters=500, z_grad=(-0.055, 0.075, 1.15, 2.6))
                elif nm_d in _SMALL_SMOOTH and not is_ap_trim:
                    dc_d["W"] = _edge_smooth_weights(Vd, dc_d["T"], Wd, ms, iters=64, max_grad=4.2)
                else:
                    dc_d["W"] = Wd
            # Keep neck straps / lanyards / scarves / upper collar rim matching skin neck motion cleanly
            if sk_parts:
                skV_n, skW_n = sk_parts[0]["V"], np.asarray(sk_parts[0]["W"], dtype=float)
                m_sk_nk = (skV_n[:, 1] >= float(D.y["neck"]) - 0.055) & (np.abs(skV_n[:, 0]) < 0.095) & (skW_n[:, HU.BI["jaw"]] < 0.01)
                if m_sk_nk.any():
                    sv_nk, sw_nk = skV_n[m_sk_nk], skW_n[m_sk_nk]
                    bvh_sk_nk = BVHTree.FromPolygons([Vector(v) for v in skV_n], [tuple(int(t) for t in f) for f in sk_parts[0]["T"]])
                    col_nk = [c_dc for c_nm, c_dc in zip(part_names, parts) if c_nm == "collar" and len(c_dc["V"]) and len(c_dc["T"])]
                    bvh_collar_nk = BVHTree.FromPolygons([Vector(v) for v in col_nk[0]["V"]], [tuple(int(t) for t in f) for f in col_nk[0]["T"]]) if col_nk else None
                    for nm_d, dc_d in zip(part_names, parts):
                        if nm_d not in ("strap", "lanyard", "stethoscope", "scarf", "scarf_red", "scarf_knot", "scarf_tails", "collar", "backpack_strap", "vest_stripe") or not len(dc_d["V"]):
                            continue
                        Vd_s = np.array(dc_d["V"], dtype=float, copy=True)
                        Wd_s = np.array(dc_d["W"], dtype=float, copy=True)
                        if nm_d in ("scarf", "scarf_red", "scarf_knot", "scarf_tails", "collar", "backpack_strap", "vest_stripe"):
                            ch_nk = False
                            req_sk_nk = 0.0090 if nm_d == "collar" else 0.0098
                            for vi_s in range(len(Vd_s)):
                                if nm_d == "backpack_strap" and Vd_s[vi_s, 2] <= float(D.neck_z) - 0.09:
                                    continue
                                if Vd_s[vi_s, 1] < float(D.y["neck"]) - (0.032 if nm_d == "collar" else 0.055):
                                    continue
                                loc, nrm, _, dist = bvh_sk_nk.find_nearest(Vector(Vd_s[vi_s]))
                                if loc is not None and dist < 0.026:
                                    lp = np.array([loc.x, loc.y, loc.z])
                                    ln = np.array([nrm.x, nrm.y, nrm.z])
                                    ln /= max(float(np.linalg.norm(ln)), 1e-6)
                                    if float(np.dot(Vd_s[vi_s] - lp, ln)) < req_sk_nk:
                                        Vd_s[vi_s] = lp + ln * (req_sk_nk + 0.0005)
                                        ch_nk = True
                                if nm_d in ("scarf", "scarf_red", "scarf_knot", "scarf_tails") and bvh_collar_nk is not None:
                                    lc, nc, _, dc_c = bvh_collar_nk.find_nearest(Vector(Vd_s[vi_s]))
                                    if lc is not None and dc_c < 0.022:
                                        lpc = np.array([lc.x, lc.y, lc.z])
                                        lnc = np.array([nc.x, nc.y, nc.z])
                                        lnc /= max(float(np.linalg.norm(lnc)), 1e-6)
                                        if float(np.dot(Vd_s[vi_s] - lpc, lnc)) < 0.0068:
                                            Vd_s[vi_s] = lpc + lnc * 0.0072
                                            ch_nk = True
                            if ch_nk:
                                dc_d["V"] = Vd_s
                        if nm_d in ("collar", "vest_stripe"):
                            continue
                        if bvh_collar_nk is not None and nm_d in ("scarf", "scarf_red", "scarf_knot", "scarf_tails"):
                            col_V_s, col_W_s = col_nk[0]["V"], np.asarray(col_nk[0]["W"], dtype=float)
                            for vi_s in range(len(Vd_s)):
                                if Vd_s[vi_s, 1] >= float(D.y["neck"]) - 0.065:
                                    jc = int(np.argmin(((col_V_s - Vd_s[vi_s]) ** 2).sum(1)))
                                    Wd_s[vi_s] = col_W_s[jc]
                            dc_d["W"] = Wd_s
                            continue
                        y_nk_lo = float(D.y["neck"]) - 0.045
                        m_nks = (Vd_s[:, 1] >= y_nk_lo) & (np.abs(Vd_s[:, 0]) < 0.095)
                        if m_nks.any():
                            for vi_s in np.nonzero(m_nks)[0]:
                                js = int(np.argmin(((sv_nk - Vd_s[vi_s]) ** 2).sum(1)))
                                Wd_s[vi_s] = sw_nk[js]
                            dc_d["W"] = _edge_smooth_weights(Vd_s, dc_d["T"], Wd_s, (Vd_s[:, 1] >= y_nk_lo - 0.022) & (Vd_s[:, 1] <= y_nk_lo + 0.005), iters=32, max_grad=3.8)
        # Push decimated trouser cuffs cleanly clear outside decimated boots/sneakers and match upper boot shaft weights
        sh_parts = [(dc_d["V"], dc_d["T"], dc_d["W"]) for nm_d, dc_d in zip(part_names, parts)
                    if nm_d in ("shoes", "boots", "sneakers", "clogs", "shoe_trim") and len(dc_d["V"]) and len(dc_d["T"]) and float(dc_d["V"][:, 1].max()) > 0.06]
        tr_parts = [dc_d for nm_d, dc_d in zip(part_names, parts) if nm_d == "trousers" and len(dc_d["V"]) and len(dc_d["T"])]
        if sh_parts and tr_parts:
            sh_V_all, sh_T_all = [], []
            off_s = 0
            for sv, st, _ in sh_parts:
                sh_V_all.append(sv)
                sh_T_all.extend([tuple(int(x) + off_s for x in f) for f in st])
                off_s += len(sv)
            bvh_sh_d = BVHTree.FromPolygons([Vector(v) for v in np.vstack(sh_V_all)], sh_T_all)
            for tr_d in tr_parts:
                Vt_c = np.array(tr_d["V"], dtype=float, copy=True)
                ch_c = False
                for vi_d in range(len(Vt_c)):
                    if Vt_c[vi_d, 1] > 0.185:
                        continue
                    loc, nrm, _, dist = bvh_sh_d.find_nearest(Vector(Vt_c[vi_d]))
                    if loc is not None and dist < 0.03:
                        lp = np.array([loc.x, loc.y, loc.z])
                        ln = np.array([nrm.x, nrm.y, nrm.z])
                        ln /= max(float(np.linalg.norm(ln)), 1e-6)
                        if float(np.dot(Vt_c[vi_d] - lp, ln)) < 0.0095:
                            Vt_c[vi_d] = lp + ln * 0.0100
                            ch_c = True
                if ch_c:
                    tr_d["V"] = Vt_c
    return HU.merge(parts, getattr(D, "morphs", None) if lod == 0 else None)


def build_people(col_root):
    g = GLB()
    col = bpy.data.collections.new("people"); col_root.children.link(col)
    nodes = {}
    for b, p, pos in BONES:
        rel = Vector(pos) - (REST[p] if p else Vector((0, 0, 0)))
        nodes[b] = g.node(b, nodes[p] if p else None, translation=list(rel) if rel.length > 0 else None)
    meshes, chars_meta = [], {}
    for cid, bid, fn, meta in CHARS:
        D, scale = dress(cid, bid, fn, meta)
        m0 = lod_mesh(D, 0, col, cid)
        if bid in SWAP and not meta.get("headwrap") and meta.get("hair") != "shaved":  # LOD1 carries the default hair (far crowds use the defaults)
            hair(D, meta["hair"], meta["hair_col"], cover=False, female=BODIES[bid]["gender"] < 0.5)
        m1 = lod_mesh(D, 1, col, cid + "_lod1")
        m2 = lod_mesh(D, 2, col, cid + "_lod2")
        meshes += [(cid, "char", m0), (cid, "lod1", m1), (cid, "lod2", m2)]
        dy, hs, dz = head_fit(bid)
        chars_meta[cid] = dict({k: v for k, v in meta.items() if k != "hair_col"}, scale=round(scale, 4), hat_fit=[round(dy, 4), round(hs, 4), round(dz, 4)],
                               swap_hair=(bid in SWAP) and not meta.get("headwrap") and meta.get("hair") != "shaved")
        print(f"  {cid}: body {bid}, scale {scale:.3f}, LOD0 {len(m0['T'])} tris, LOD1 {len(m1['T'])}, LOD2 {len(m2['T'])}")
    hair_meta = {}
    for bid in SWAP:
        V, _ = body(bid)
        for st in HAIRS:
            D = HU.Dresser(V)
            hair(D, st, HAIR, female=BODIES[bid]["gender"] < 0.5)
            hid = f"hair_{st}_{bid}"
            m = lod_mesh(D, 0, col, hid)
            meshes.append((hid, "hair", m))
            hair_meta[hid] = dict(body=bid, style=st, tris=int(len(m["T"])))
    cards_meta = {}
    want = {(bid, st) for bid in SWAP for st in HAIRS} | {(bid, meta["hair"]) for _, bid, _, meta in CHARS if bid not in SWAP}
    cols = {}
    for _, bid, _, meta in CHARS:
        if bid not in cols or meta["hair_col"] != HAIR:
            cols[bid] = meta["hair_col"]
    for bid, st in sorted(want):
        m = hair_cards(bid, st, cols.get(bid, HAIR) if bid not in SWAP else HAIR)
        if m is None:
            continue
        cid = f"cards_{st}_{bid}"
        meshes.append((cid, "cards", m))
        cards_meta[cid] = dict(body=bid, style=st, tris=int(len(m["T"])))
    hair_meta.update(cards_meta)
    # 18 distinct closed-lip faces built for near close-up tier ("real") and mapped to the 10 baked face texture sets
    faces = []
    for fid, fcfg in FACES.items():
        bid = fcfg["body"]
        Vb_ref, _ = body(bid)
        cfg = BODIES[bid]
        macro = {k: v for k, v in cfg.items() if k != "extra"}
        extra = dict(cfg.get("extra") or {})
        extra.update(fcfg.get("targets") or {})
        V, scale = HU.fit(dict(HU.REF, **macro), extra=extra)
        D = HU.Dresser(V)
        D.beard = fcfg["beard"]
        D.aged = fcfg.get("aged", False)
        sub = bpy.data.collections.new(fid); col.children.link(sub)
        parts = [HU.decimate(p, p.ratio, sub) for p in D.face(brows=fcfg["brows"], stubble=fcfg["beard"], base_v=Vb_ref)]
        m = HU.merge(parts, HU.morph_deltas(1.0 / scale))
        faces.append((fid, fcfg, m))
        print(f"  {fid} ({bid}/{fcfg['tex']}): {len(m['T'])} tris")
    # one skin for every figure: IBM' = T(centre - bone rest) · S(half) folds the dequantization in
    CDN_CTR = [0.00014859437942504883, 0.8045068979263306, -0.006241127848625183]
    CDN_HALF = 0.8159632682800293
    lo = np.min([m["V"].min(0) for _, _, m in meshes], 0)  # (the face tier's heads lie inside this box)
    hi = np.max([m["V"].max(0) for _, _, m in meshes], 0)
    if np.all(np.abs(lo - CDN_CTR) <= CDN_HALF) and np.all(np.abs(hi - CDN_CTR) <= CDN_HALF):
        ctr, half = list(CDN_CTR), CDN_HALF
    else:
        ctr = [float(c) for c in (lo + hi) / 2]
        half = float((hi - lo).max() / 2 * 1.001)
    skin = g.skin([nodes[b] for b, _, _ in BONES],
                  [col_m(Matrix.Translation(Vector(ctr) - REST[b]) @ Matrix.Diagonal((half, half, half, 1))) for b, _, _ in BONES])
    for mid, kind, m in meshes:
        mi, verts, tris = g.skinned(mid, m, ctr, half)
        g.node(f"{mid}_{kind}" if kind.startswith("lod") else mid + "_mesh", None, mesh=mi, skin=skin, extras={"kind": kind, "id": mid})
        if kind == "char":
            chars_meta[mid].update(verts=verts, tris=tris)
        elif kind in ("lod1", "lod2"):
            chars_meta[mid][kind + "_tris"] = tris
    gf = GLB()  # faces.glb.gz: meshes only, quantized in the same box: chars.js binds them to a character's skeleton
    faces_meta = {}
    for fid, fcfg, m in faces:
        mi, verts, tris = gf.skinned(fid, m, ctr, half)
        gf.node(fid, None, mesh=mi, extras={"kind": "face", "id": fid})
        faces_meta[fid] = dict(verts=verts, tris=tris, body=fcfg["body"], tex=fcfg["tex"])
    props_meta = {}
    head_prop_pts = {}
    for name, bone, fn, note, file in PROPS:
        A = Asset(name, "people", ground=False, pbr=(bone == "head"))
        fn(A)
        if bone == "head":
            head_prop_pts[name] = np.array(A.V, dtype=float)
        rec = offset(A.build(col), REST[bone])
        g.leaf(rec, None, name, extras={"kind": "prop", "id": name, "bone": bone})
        props_meta[name] = dict(bone=bone, note=note, verts=rec["verts"], tris=rec["tri_count"], **({"file": file} if file else {}))
    # Build-time geometric clearance verification: no head/forehead vertex may poke outside any fitted hat
    for cid, cmeta in chars_meta.items():
        bid = next(b for c, b, _, _ in CHARS if c == cid)
        V_b, _ = body(bid)
        B_b = HU.base()
        hv_b = V_b[B_b.body][B_b.W18[B_b.body, HU.BI["head"]] > 0.5]
        dy, hs, dz = cmeta["hat_fit"]
        hv_up = hv_b[hv_b[:, 1] > HEAD_TOP + dy - 0.065]
        for hname, hpts in head_prop_pts.items():
            if not hname.startswith("hat_"):
                if hname.startswith("prop_glasses") or hname == "prop_sunglasses":
                    assert hpts[:, 2].max() >= 0.138, f"{hname}: nose bridge Z clearance too small ({hpts[:, 2].max():.4f})"
                continue
            hf = hpts * hs + np.array([0.0, HEAD_TOP + dy - HEAD_TOP * hs, HEAD_Z_REF + dz - HEAD_Z_REF * hs])
            assert hf[:, 1].max() >= hv_up[:, 1].max() + 0.012, f"{cid}/{hname}: crown clearance too small"
            assert hf[:, 2].max() >= hv_up[:, 2].max() + 0.004, f"{cid}/{hname}: forehead Z clearance failed ({hf[:, 2].max():.4f} < {hv_up[:, 2].max():.4f})"
            assert hf[:, 2].min() <= hv_up[:, 2].min() - 0.004, f"{cid}/{hname}: back-head Z clearance failed ({hf[:, 2].min():.4f} > {hv_up[:, 2].min():.4f})"
            assert np.abs(hf[:, 0]).max() >= np.abs(hv_up[:, 0]).max() + 0.004, f"{cid}/{hname}: side X clearance failed"
    clips_meta = {}
    for name, T, fps, fn, meta in CLIPS:
        times, poses = sample(name, T, fps, fn, once=meta.get("loop") is False)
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
        clips_meta[name] = {"duration": T, "loop": True, **meta}
        print(f"  clip {name}: {len(times)} keys, hips y {min(s.hip.y for s in poses):.3f}..{max(s.hip.y for s in poses):.3f}")
    return g, chars_meta, props_meta, clips_meta, hair_meta, gf, faces_meta


def build_vehicles(col_root):
    g = GLB()
    col = bpy.data.collections.new("vehicles"); col_root.children.link(col)
    meta_all = {}
    for vid, fn, meta in VEHICLES:
        B = VB(vid)
        fn(B)
        if meta["kind"] == "bike":
            B.scale(KB)
        root = g.node(vid, None, extras={"kind": "vehicle", "id": vid})
        tris = verts = 0
        piv = {}
        if B.steer:  # bikes: a raked steering pivot at the front hub carrying bars, fork, fender, lamp and the wheel
            sp, rake = Vector(B.steer["pos"]), B.steer["rake"]
            piv["steer"] = g.node(f"{vid}_steer", root, translation=list(sp), rotation=list_q(E(rake)), extras={"joint": "steer", "rake": rake})
            inv = (Matrix.Translation(sp) @ E(rake).to_matrix().to_4x4()).inverted()
        for name, A in B.parts.items():
            rec = A.build(col)
            if name in ("steer", "steer_glass"):
                rec["loops"] = [(tuple(inv @ Vector(p)), tuple(inv.to_3x3() @ Vector(n)), c) for p, n, c in rec["loops"]]
                leaf_name = f"{vid}_steer_mesh" if name == "steer" else f"{vid}_{name}"
                g.leaf(rec, piv["steer"], leaf_name, extras={"part": name, "tint": rec["tint"]})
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
        crank_meta = None
        if B.crank:
            cr = B.crank
            cn = g.node(f"{vid}_crank", root, translation=list(cr["pos"]), extras={"joint": "crank", "r": round(cr["arm_r"], 4)})
            crec = cr["crank_asset"].build(col)
            g.leaf(crec, cn, f"{vid}_crank_mesh")
            tris += crec["tri_count"]; verts += crec["verts"]
            for sd, pr_rec_asset in (("L", cr["pedal_l_asset"]), ("R", cr["pedal_r_asset"])):
                pn = g.node(f"{vid}_pedal_{sd}", cn, translation=list(cr["pedals"][sd]), extras={"joint": f"pedal_{sd}"})
                prec = pr_rec_asset.build(col)
                g.leaf(prec, pn, f"{vid}_pedal_{sd}_mesh")
                tris += prec["tri_count"]; verts += prec["verts"]
            crank_meta = dict(pos=[round(c, 3) for c in cr["pos"]], r=round(cr["arm_r"], 4))
        anchors = {}
        for k, p in B.anchors.items():
            g.node(f"{vid}_{k}", root, translation=list(p), extras={"anchor": k})
            anchors[k] = [round(c, 3) for c in p]
        plates = {}
        for pk, pl in B.plates.items():
            g.node(f"{vid}_{pk}", root, translation=list(pl["pos"]), rotation=list_q(E(*pl["rot"])),
                   extras={"plate": pk.split("_", 1)[1], "size": [round(s, 4) for s in pl["size"]]})
            plates[pk] = {"pos": [round(c, 4) for c in pl["pos"]], "rot": [round(r, 4) for r in pl["rot"]],
                          "size": [round(s, 4) for s in pl["size"]]}
        pts = [Vector(v) for A in B.parts.values() for v in A.V] + [Vector(w["pos"]) + Vector((0, s * w["r"], 0)) for w in B.wheels for s in (1, -1)]
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        zs = [w["pos"][2] for w in B.wheels]
        seats = {k: (meta["clip"] if k == "seat" else "pillion" if meta["kind"] == "bike" else "passenger") for k in anchors}
        meta_all[vid] = dict(meta, id=vid, seats=seats, wheels=wheels, anchors=anchors,
                             **({"plates": plates} if plates else {}),
                             steer=("steer" if B.steer else None),
                             steering=("steering" if B.steering else None), crank=crank_meta,
                             glass=any(k == "glass" or k.endswith("_glass") for k in B.parts),
                             watercraft=(meta["kind"] == "boat"),
                             size=[round(hi[i] - lo[i], 2) for i in range(3)], wheelbase=round(max(zs) - min(zs), 3) if zs else 0.0,
                             verts=verts, tris=tris)
    return g, meta_all


def list_q(q):
    return [q.x, q.y, q.z, q.w]


def write_table(man):
    path = os.path.join(OUT, "CHARS.md")
    head_txt = open(path).read().split("## Contents")[0] if os.path.exists(path) else "# Characters and drivable vehicles\n\n"
    out = [f"## Contents (mirrors chars.json; total {man['total_bytes'] / 1024:.0f} kB)\n",
           "\n### Characters\n\n| id | sector | label_vi | body | role | scale | tris LOD0 / LOD1 / LOD2 | hair | hat | default props | note |\n|---|---|---|---|---|---|---|---|---|---|---|"]
    for k, c in man["characters"].items():
        out.append(f"| `{k}` | {c['sector']} | {c['label_vi']} | {c['body']} | {c['role']} | {c['scale']} | {c['tris']} / {c['lod1_tris']} / {c['lod2_tris']} | {c['hair']}{' (swappable)' if c['swap_hair'] else ''} | {c['hat'] or '—'} | {', '.join(c['props']) or '—'} | {c['note']} |")
    out.append("\n### Clips\n\n| clip | s | loop | speed m/s | props | ground |\n|---|---|---|---|---|---|")
    for k, c in man["clips"].items():
        out.append(f"| `{k}` | {c['duration']} | yes | {c.get('speed', '—')} | {', '.join(c.get('props', [])) or '—'} | {c['ground']} |")
    out.append("\n### Vehicles\n\n| id | kind | size x×y×z m | wheelbase | wheels | seats | tris | note |\n|---|---|---|---|---|---|---|---|")
    for k, v in man["vehicles"].items():
        out.append(f"| `{k}` | {v['kind']} | {'×'.join(f'{x:.2f}' for x in v['size'])} | {v['wheelbase']} | {len(v['wheels'])} | {', '.join(v['anchors'])} | {v['tris']} | {v['note']} |")
    out.append("\n### Hair (swappable, per player body)\n\n| id | body | style | tris |\n|---|---|---|---|")
    for k, h in man["hair"].items():
        out.append(f"| `{k}` | {h['body']} | {h['style']} | {h['tris']} |")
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
    people_only = "--people-only" in sys.argv
    man_path = os.path.join(OUT, "chars.json")
    if people_only and os.path.exists(man_path):
        with open(man_path) as f:
            prev_man = json.load(f)
        veh_meta = prev_man["vehicles"]
        veh_file_entry = prev_man["files"]["vehicles"]
    else:
        gv, veh_meta = build_vehicles(root)
        raw_v = gv.write(None)
        gz_v = gzip.compress(raw_v, 9, mtime=0)
        with open(os.path.join(OUT, "vehicles.glb.gz"), "wb") as f:
            f.write(gz_v)
        print(f"vehicles: glb {len(raw_v)} B, gz {len(gz_v)} B")
        veh_file_entry = {"file": "vehicles.glb.gz", "bytes": len(gz_v), "glb_bytes": len(raw_v)}
        if "--vehicles-only" in sys.argv:
            with open(man_path) as f:
                man = json.load(f)
            man["files"]["vehicles"] = veh_file_entry
            man["total_bytes"] = sum(fv["bytes"] for k, fv in man["files"].items() if k != "faces")
            man["vehicles"] = veh_meta
            with open(man_path, "w") as f:
                json.dump(man, f, indent=1, ensure_ascii=False)
                f.write("\n")
            write_table(man)
            print("total gz bytes (vehicles-only)", man["total_bytes"])
            return
    gp, chars_meta, props_meta, clips_meta, hair_meta, gf, faces_meta = build_people(root)
    files = {"vehicles": veh_file_entry}
    sys.path.insert(0, os.path.join(ROOT, "tools"))
    from chars_split import split, lazy_of  # the people stream in parts (per character, per LOD), each <= 200 kB gz
    files.update(split(gp.write(None), lazy=lazy_of({"clips": clips_meta, "props": props_meta}), hair_meta=hair_meta))
    for name, g in (("faces", gf),):
        raw = g.write(None)
        gz = gzip.compress(raw, 9, mtime=0)
        with open(os.path.join(OUT, f"{name}.glb.gz"), "wb") as f:
            f.write(gz)
        files[name] = {"file": f"{name}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw)}
        print(f"{name}: glb {len(raw)} B, gz {len(gz)} B")
    man = {
        "version": 2,
        "source": "tools/blender/chars.py + humans.py: bodies from MakeHuman 1.x (CC0, commit " + HU.mh.PIN[:10] + "); clothes, hair, props, vehicles and motion made in code (no third-party motion data)",
        "format": "gzip of a GLB (KHR_mesh_quantization); people (tools/chars_split.py: people-base = skeleton, clips, props, LOD2; people-lod1; people-<id> = one LOD0; people-hair-<body>; each with its own copy of the skeleton): one skeleton, skinned figures (LOD0 + LOD1, up to 4 bones per vertex, COLOR_0 alpha = tint / 4), swappable hair meshes, props and hats, clips; vehicles: pivots + anchors",
        "files": files,
        "total_bytes": sum(f["bytes"] for k, f in files.items() if k != "faces"),  # (faces: the "f" tier, counted with it)
        "faces": faces_meta,
        "bones": [b for b, _, _ in BONES],
        "bones_rest": {b: list(p) for b, _, p in BONES},
        "rig": {"leg": list(LEG), "arm": list(ARM), "ankle": ANKLE, "hip": REST["hips"].y, "grip": GRIP, "seat_hip": SEAT_HIP, "head_top": round(HEAD_TOP, 4), "head_z": round(HEAD_Z_REF, 4)},
        "skins": SKINS, "hairs": HAIRS, "hats": HATS, "hair": hair_meta,
        "layouts": {"bike": BIKE, "car": CAR, "stool": STOOL},
        "sectors": SECTORS,
        "characters": chars_meta, "clips": clips_meta, "props": props_meta, "vehicles": veh_meta,
    }
    with open(os.path.join(OUT, "chars.json"), "w") as f:
        json.dump(man, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(man)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "tools", "blender", "chars.blend"), compress=True)
    print("total gz bytes", man["total_bytes"])


if __name__ == "__main__":
    main()
