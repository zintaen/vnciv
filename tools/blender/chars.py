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
# MakeHuman macro settings (race asian). m1/f1 are the player's bodies (swappable hair); the others are locals only.
BODIES = {
    "m1": dict(gender=1.0, age=0.5, muscle=0.55, weight=0.5, height=0.51),
    "f1": dict(gender=0.0, age=0.5, muscle=0.45, weight=0.45, height=0.545),
    "m2": dict(gender=1.0, age=0.62, muscle=0.5, weight=0.66, height=0.45),
    "f2": dict(gender=0.0, age=0.66, muscle=0.45, weight=0.6, height=0.5),
    "el": dict(gender=0.0, age=0.9, muscle=0.35, weight=0.45, height=0.48),
    "ch": dict(gender=0.5, age=0.17, muscle=0.5, weight=0.45, height=0.6),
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
        _fits[bid] = HU.fit(dict(HU.REF, **BODIES[bid]))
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


def drape_cloth(D, V, F, col, bone_w, tint=0, colors=None, ratio=0.7, fab="cotton", solidify=0.0036, pin_mask=None, cloth_sim=True, fold_amp=0.0024):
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
                          rim_only=False, fold_amp=fold_amp, fab=fab)
    return ref["V"], ref["F"], ref["W"], ref["C"], ref["FU"]


def drape(D, y0, y1, th0, th1, off, back=False, rows=14, cols=14, widen=0.0, below=None, ys=None):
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
            r = np.maximum(r, prev)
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


def _eval_hair_cards(D, style, col, female=False, seed=5, layers=2, card_scale=1.0):
    """Build multi-layered Hair Curves in Blender 5.3 -> convert via Geometry Nodes (BX Hair Cards) to layered
    alpha-mapped hair cards UV-mapped along strand flow into hair_m's 4 strand columns.
    Returns (V, F, C, W, FU) in three.js coordinates."""
    is_long_back = style in ("long", "layered_long", "bangs_long", "wavy_mid", "bob")
    front = (-0.012 if style not in ("bun", "topknot", "slick_back") else -0.008) + (0.002 if female else 0.0)
    mask, top, zf, zb = D.scalp(front=front, nape=(-0.05 if female or is_long_back else 0.0), sides=(0.0 if female or style in ("bob", "wavy_mid", "twin_braids") else 0.025))
    ids, F_sc = HU._sub(mask, D.B.body_faces)
    P_sc = D.V[ids] + D.N[ids] * 0.004
    FU_sc = HU.body_uv()
    ring_sc = HU.border_rings(len(P_sc), F_sc, 2)
    crown3 = np.array([0.015 if style not in ("bun", "topknot", "twin_braids") else 0.0, top - 0.015, (zf + zb) * 0.5 - 0.005])
    skull_v = D.V[D.B.body][D.B.W18[D.B.body, HU.BI["head"]] > 0.5]
    sk_up = skull_v[skull_v[:, 1] > top - 0.135]
    sk_c3 = np.array([0.0, top - 0.105, float(0.5 * (sk_up[:, 2].min() + sk_up[:, 2].max()))])
    sk_rad3 = np.array([
        max(0.088, float(np.abs(sk_up[:, 0]).max()) + 0.011),
        max(0.112, float(top - sk_c3[1]) + 0.011),
        max(0.098, 0.5 * float(sk_up[:, 2].max() - sk_up[:, 2].min()) + 0.011),
    ])
    head_c3 = sk_c3
    head_r = max(0.092, (zf - zb) * 0.50)
    bun_c3 = np.array([0.0, top - 0.085, zb - 0.028])
    topknot_c3 = np.array([0.0, top + 0.016, (zf + zb) * 0.45])
    base_c = HU.hexc(col)
    rng = np.random.default_rng(seed)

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
            w_d = 0.25 if ring_sc[vi] == 0 else (0.7 if ring_sc[vi] == 1 else 1.0)
            dg_v.add([vi], w_d, "REPLACE")

        # Layer specs: (spacing, density, card_width, segs, resample, tip_scale, off_n, cols_range, shade_mul)
        n_res = 7 if is_long_back else (6 if style in ("ponytail", "twin_braids") else 5)
        if layers >= 2:
            layer_cfgs = [
                (0.024, 3200.0 * card_scale, 0.030, 2, n_res + 1, 0.45, 0.006, (0, 2), 0.78),
                (0.028, 2100.0 * card_scale, 0.020, 2, n_res + 1, 0.32, 0.010, (2, 4), 0.96),
            ]
        else:
            layer_cfgs = [
                (0.044, 850.0 * card_scale, 0.032, 1, max(4, n_res - 1), 0.48, 0.005, (0, 3), 0.85),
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
            P_w, N_w = BH.sample_roots(surf_ob, sp, mask="density" if not is_bun_knot else None, threshold=0.35, seed=seed + l_seed, max_roots=400)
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
                part_sx = np.tanh((P3[:, 0] + (0.0 if style == "bangs_long" else 0.012)) * 20.0)[:, None] * np.array([0.82, 0.0, 0.0])
                if style == "bangs_long":
                    flow0 = np.where(front_m[:, None], np.array([0.0, -0.82, 0.35]),
                                     np.where(back_m[:, None], rad * 0.55 + np.array([0.0, -0.55, -0.35]),
                                              rad * 0.70 + np.array([0.0, -0.55, -0.25])))
                else:
                    flow0 = np.where(front_m[:, None], part_sx + np.array([0.0, -0.45, -0.04]),
                                     np.where(back_m[:, None], rad * 0.55 + np.array([0.0, -0.55, -0.35]),
                                              rad * 0.70 + np.array([0.0, -0.55, -0.25])))
                flow0 /= np.maximum(np.linalg.norm(flow0, axis=1, keepdims=True), 1e-6)
                if style == "bob":
                    lengths = np.where(front_m, 0.14, np.where(back_m, 0.19, 0.18)) * rng.uniform(0.92, 1.05, n_g)
                elif style == "wavy_mid":
                    lengths = np.where(front_m, 0.15, np.where(back_m, 0.25, 0.22)) * rng.uniform(0.90, 1.08, n_g)
                elif style == "layered_long":
                    lengths = np.where(front_m, 0.17, np.where(back_m, 0.35, 0.26)) * rng.uniform(0.84, 1.10, n_g)
                elif style == "bangs_long":
                    lengths = np.where(front_m, 0.068, np.where(back_m, 0.34, 0.27)) * rng.uniform(0.90, 1.06, n_g)
                else:
                    lengths = np.where(front_m, 0.16, np.where(back_m, 0.34, 0.27)) * rng.uniform(0.90, 1.08, n_g)
                ds = lengths / (pts_n - 1)
                pts3 = np.zeros((n_g, pts_n, 3), dtype=np.float64)
                p = P3 + N3 * (off_n + 0.005)
                pts3[:, 0] = p
                grav = np.array([0.0, -1.0, -0.14])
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
                    rel_h = p - head_c3
                    dist_h = np.linalg.norm(rel_h, axis=1, keepdims=True)
                    push_h = dist_h < (head_r + 0.012)
                    p = np.where(push_h, head_c3 + rel_h / np.maximum(dist_h, 1e-6) * (head_r + 0.012), p)
                    is_bang = (style == "bangs_long") & front_m
                    in_face = (~is_bang) & (p[:, 1] < head_c3[1] + 0.040) & (p[:, 2] > head_c3[2] + 0.02)
                    p[in_face, 0] = np.where(p[in_face, 0] >= 0, np.maximum(p[in_face, 0], 0.072), np.minimum(p[in_face, 0], -0.072))
                    p[in_face, 2] = np.minimum(p[in_face, 2], head_c3[2] + 0.02)
                    in_neck = p[:, 1] < D.y["neck"] + 0.02
                    p[in_neck, 2] = np.minimum(p[in_neck, 2], zb - 0.022)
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
                    rel_h = p - head_c3
                    dist_h = np.linalg.norm(rel_h, axis=1, keepdims=True)
                    p = np.where(dist_h < (head_r + 0.010), head_c3 + rel_h / np.maximum(dist_h, 1e-6) * (head_r + 0.010), p)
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
                        rel_h = p - head_c3
                        dist_h = np.linalg.norm(rel_h, axis=1, keepdims=True)
                        p = np.where(dist_h < (head_r + 0.005), head_c3 + rel_h / np.maximum(dist_h, 1e-6) * (head_r + 0.005), p)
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
            else:  # "short" male, "undercut", "side_part", "slick_back"
                pts_n = 4
                rad = P3 - crown3
                rad[:, 1] = 0.0
                rad /= np.maximum(np.linalg.norm(rad, axis=1, keepdims=True), 1e-4)
                front_m = P3[:, 2] > crown3[2] + 0.025
                if style == "slick_back":
                    flow0 = np.array([0.0, -0.25, -1.0]) + rad * 0.25
                    lengths = np.where(front_m, 0.055, 0.042) * rng.uniform(0.90, 1.06, n_g)
                elif style == "side_part":
                    part_dir = np.where((P3[:, 0] > -0.025)[:, None], np.array([0.85, -0.35, 0.12]), np.array([-0.75, -0.45, -0.10]))
                    flow0 = part_dir + rad * 0.28
                    lengths = np.where(front_m, 0.060, 0.042) * rng.uniform(0.90, 1.06, n_g)
                elif style == "undercut":
                    top_m = (P3[:, 1] > top - 0.055) & (np.abs(P3[:, 0]) < 0.058)
                    flow0 = np.where(top_m[:, None], np.array([0.15, -0.18, -0.95]), np.array([0.0, -0.95, -0.15]))
                    lengths = np.where(top_m, 0.062, 0.015) * rng.uniform(0.88, 1.06, n_g)
                else:
                    flow0 = np.where(front_m[:, None], np.array([0.28, -0.65, 0.22]) + rad * 0.40, np.array([0.0, -0.92, -0.20]) + rad * 0.45)
                    lengths = np.where(front_m, 0.028, 0.034) * rng.uniform(0.88, 1.06, n_g)
                flow0 /= np.maximum(np.linalg.norm(flow0, axis=1, keepdims=True), 1e-6)
                ds = lengths / (pts_n - 1)
                pts3 = np.zeros((n_g, pts_n, 3), dtype=np.float64)
                p = P3 + N3 * (off_n + 0.002)
                pts3[:, 0] = p
                for k in range(1, pts_n):
                    p = p + flow0 * ds[:, None]
                    rel_h = p - head_c3
                    dist_h = np.linalg.norm(rel_h, axis=1, keepdims=True)
                    p = np.where(dist_h < (head_r + 0.004), head_c3 + rel_h / np.maximum(dist_h, 1e-6) * (head_r + 0.004), p)
                    pts3[:, k] = p
                write_curved_guides(hair_ob, pts3)

            interp = BH.add_asset(hair_ob, "Interpolate Hair Curves")
            BH.set_inputs(interp, {"Density": float(dens), **({"Density Mask": "attr:density"} if not is_bun_knot else {}), "Viewport Amount": 1.0})
            clump = BH.add_asset(hair_ob, "Clump Hair Curves")
            BH.set_inputs(clump, {"Existing Guide Map": False, "Guide Distance": 0.024 if style != "curly" else 0.015, "Shape": 0.32})
            if style == "curly":
                curl = BH.add_asset(hair_ob, "Curl Hair Curves")
                BH.set_inputs(curl, {"Radius": 0.014, "Existing Guide Map": False, "Guide Distance": 0.018, "Random Offset": 0.35})
                roll = BH.add_asset(hair_ob, "Roll Hair Curves")
                BH.set_inputs(roll, {"Roll Radius": 0.012, "Roll Length": 0.06})
            frizz = BH.add_asset(hair_ob, "Frizz Hair Curves")
            BH.set_inputs(frizz, {"Distance": 0.0045 if style == "curly" else (0.0006 if style == "bun" else 0.0020), "Shape": -0.35})
            BH.add_cards(hair_ob, surf_ob, width=width, segments=segs, bend=pi / 6, resample=resamp, root_scale=1.0, tip_scale=(0.75 if is_bun_knot else tip_sc))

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
            # Back to three.js axes and push every upper-cranium card vertex cleanly outside skull ellipsoid
            V_c = co_c[:, [0, 2, 1]] * [1.0, 1.0, -1.0]
            if not is_bun_knot:
                upper_m = V_c[:, 1] > top - 0.145
                if upper_m.any():
                    rel_e = (V_c[upper_m] - sk_c3) / sk_rad3
                    norm_e = np.linalg.norm(rel_e, axis=1, keepdims=True)
                    push_e = norm_e[:, 0] < 1.0
                    if push_e.any():
                        idx_u = np.nonzero(upper_m)[0][push_e]
                        V_c[idx_u] = sk_c3 + (rel_e[push_e] / np.maximum(norm_e[push_e], 1e-6)) * sk_rad3
            if "UVMap" in me_c.attributes:
                uva = np.empty(len(me_c.loops) * 2, dtype=np.float32)
                me_c.attributes["UVMap"].data.foreach_get("vector", uva)
                uva = uva.reshape(-1, 2)
            else:
                uva = np.zeros((len(me_c.loops), 2), dtype=np.float32)

            # Curve/card shaping: for long hair, ensure strands behind shoulders stay behind shoulders
            if is_long_back:
                sh_y = D.y["shoulder"]
                in_back = (V_c[:, 1] < sh_y + 0.02) & (V_c[:, 2] > zb - 0.03)
                V_c[in_back, 2] = np.minimum(V_c[in_back, 2], zb - 0.03 - (sh_y + 0.02 - V_c[in_back, 1]) * 0.12)

            # Assign per-card strand atlas column and root-to-tip shading
            v_offset = len(Vs_all)
            Vs_all.extend(V_c.tolist())
            # V coordinate (0 root -> 1 tip) gives root-to-tip shade gradient
            v_vert = np.zeros(nv, dtype=np.float32)
            for p in me_c.polygons:
                for li in p.loop_indices:
                    v_vert[me_c.loops[li].vertex_index] = uva[li, 1]
            for k_v in range(nv):
                shade = sh_mul * (0.74 + 0.28 * float(v_vert[k_v]))
                Cs_all.append((base_c * shade).tolist())

            # Assign each connected card strip a column in hair_m (4 columns: 0.0, 0.25, 0.5, 0.75)
            faces_per_card = segs * (resamp - 1)
            for fi, p in enumerate(me_c.polygons):
                col_idx = (fi // max(1, faces_per_card) + l_seed) % (col_rng[1] - col_rng[0]) + col_rng[0]
                u0 = col_idx * 0.25
                f_idx = tuple(int(me_c.loops[li].vertex_index) + v_offset for li in p.loop_indices)
                Fs_all.append(f_idx)
                UVs_all.append(tuple((float(u0 + uva[li, 0] * 0.48), float(uva[li, 1])) for li in p.loop_indices))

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


def hair(D, style, col=HAIR, cover=False, long_to=None, female=False):
    """One hair style on the body of D (pieces named hair*): scalp under-cap + compact Hair Curves -> Hair Cards."""
    if style == "shaved":
        mask, *_ = D.scalp(front=0.012, nape=0.0, sides=0.03)
        D.shell("hair", mask, "#4a423c", 0.006, cover=cover, ratio=0.6)
        return
    is_long_back = style in ("long", "layered_long", "bangs_long", "wavy_mid", "bob")
    front = (-0.012 if style not in ("bun", "topknot", "slick_back") else -0.008) + (0.002 if female else 0.0)
    mask, top, zf, zb = D.scalp(front=front, nape=(-0.05 if female or is_long_back else 0.0), sides=(0.0 if female or style in ("bob", "wavy_mid", "twin_braids") else 0.025))
    D.shell("hair", mask, col, 0.009, cover=cover, ratio=0.55)
    # Compact inner Hair-Card silhouette layer (keeps people-hair-<body>.glb.gz compact for first-frame load)
    Vs, Fs, Cs, Wt, UVs = _eval_hair_cards(D, style, col, female=female, seed=7, layers=1, card_scale=0.32)
    if len(Vs):
        D.add_mesh(f"hair_{style}", Vs, Fs, col, Wt, colors=Cs, ratio=0.65, mat=3, FU=UVs, custom_uv=True)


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
    return HU.merge([HU.decimate(pc, 1.0)])


# --- outfits (each a function of a Dresser; paint A / B as noted) -----------------------------------------------------
def shoes(D, col=DARK):
    D.garment("shoes", D.feet(ANKLE + 0.035), col, off=0.007, ratio=0.1, floor=0.0, fab="leather")


def sandals(D, col="#3b2f28"):
    m = D.feet(0.012)
    D.garment("sandals", m, col, off=0.006, cover=False, ratio=0.15, floor=-0.001, fab="leather")
    strap = D.feet(0.05) & (D.V[:, 1] > 0.035) & (D.V[:, 2] > REST["foot_L"].z + 0.02)
    if strap.sum() > 6:
        D.garment("strap", strap, col, off=0.004, cover=False, ratio=0.5, fab="leather")


def trousers(D, tint=2, col=W, cuff=None, loose=False, waist=None, fab="khaki", off=None, flare=None, ratio=0.35):
    D.garment("trousers", D.bottom(waist or D.y["waist"] - 0.01, cuff or ANKLE + 0.045), col, tint=tint,
              off=off if off is not None else (0.012 if loose else 0.009),
              flare=flare if flare is not None else (0.03 if loose else 0.0),
              ratio=ratio, smooth=8 if loose else 4, fab=fab)


def shirt(D, sleeve="short", tint=1, col=W, hem=None, tucked=False, neck=0.035, front_drop=0.05, off=None, smooth=5, fab="cotton", binding=False, hem_flare=None, ratio=0.38):
    sl = {"short": D.y["elbow"] + 0.07, "long": D.y["wrist"] + 0.025, "none": D.y["shoulder"] + 0.2}[sleeve]
    hem = hem if hem is not None else (D.y["waist"] - 0.06 if tucked else D.y["hip"] - 0.03)
    if hem_flare is None and not tucked and hem < D.y["waist"] - 0.08:
        hem_flare = (D.y["waist"], hem, 0.012)
    D.garment("top", D.top(hem, sl, neck, front_drop), col, tint=tint, off=off or (0.009 if tucked else 0.013), hem_flare=hem_flare, ratio=ratio, smooth=smooth, fab=fab)
    if binding and not tucked:  # the neckline's binding (a narrow bias strip): a clean edge
        ring_tube(D, neck_loop(D), 0.0045, col, tint=tint, fab=fab)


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
    E = p.V[(ring == 0) & (p.V[:, 1] > D.y["shoulder"] - 0.1)]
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


def collar(D, col=W, tint=1, h=0.035, off=0.008, fab="cotton", ratio=0.85):
    D.garment("collar", D.neck_band(D.y["neck"] - 0.035, D.y["neck"] - 0.035 + h), col, tint=tint, off=off, cover=False, ratio=ratio, fab=fab, smooth=8)


def buttons(D, n=5, col="#e9e2d2", y0=None):
    y0 = y0 or (D.y["neck"] - 0.07)
    for k in range(n):
        y = y0 - k * 0.075
        band = D.V[D.B.body][np.abs(D.V[D.B.body, 1] - y) < 0.01]
        z = band[np.abs(band[:, 0]) < 0.02, 2].max() + 0.016
        V, F = P(sphere(0.006, 6, 4), M(0, y, z, 0, 0, 0, 1, 1, 0.5))
        D.add_mesh("button", V, F, col, "spine", mat=0)


def khan_ran(D):
    """khăn rằn: a black-and-white checked scarf knotted smoothly round the neck (clamped clear of sleeves), with tails over the chest."""
    y0 = D.y["neck"] - 0.022
    r, n, m = 0.013, 36, 10
    zc = D.neck_z
    trunk_body = D.V[D.B.body][D.arm[D.B.body] < 0.5]
    surf_pts = [trunk_body] + [p.V[D.arm[p.src] < 0.5] if p.src is not None else p.V for p in D.pieces if p.name in ("top", "collar")]
    S = np.vstack(surf_pts)
    # Exclude lateral shoulder flare so scarf stays tightly draped around neck/collarbone
    nd = np.hypot(S[:, 0], S[:, 2] - zc)
    S = S[nd < D.neck_r + 0.075]
    V, F = [], []
    ring_c = []
    for i in range(n):
        a = 2 * pi * i / n
        sa, ca = sin(a), cos(a)
        yi = y0 + 0.008 * abs(sa) - 0.008 * ca
        band = S[np.abs(S[:, 1] - yi) < 0.020]
        r_req = D.neck_r + 0.012
        if len(band):
            dx, dz = band[:, 0], band[:, 2] - zc
            proj = dx * sa + dz * ca
            perp = np.abs(dx * ca - dz * sa)
            hit = band[(proj > 0) & (perp < 0.024)]
            if len(hit):
                r_req = max(r_req, float((hit[:, 0] * sa + (hit[:, 2] - zc) * ca).max()))
        r_req = min(r_req, D.neck_r + 0.044)
        R_i = r_req + r + 0.008
        ring_c.append((a, yi, R_i))
    Rs = np.array([c[2] for c in ring_c])
    for _ in range(5):
        Rs = (np.roll(Rs, 1) + 2 * Rs + np.roll(Rs, -1)) / 4
    Rs = np.maximum(Rs, np.array([c[2] for c in ring_c]))
    for (a, yi, _), R_i in zip(ring_c, Rs):
        for j in range(m):
            b = 2 * pi * j / m
            rr = R_i + r * cos(b)
            V.append((rr * sin(a), yi + r * sin(b), zc + rr * cos(a)))
    for i in range(n):
        for j in range(m):
            i2, j2 = (i + 1) % n, (j + 1) % m
            F.append((i * m + j, i2 * m + j, i2 * m + j2, i * m + j2))
    V2, F2, C = [], [], []
    for k, f in enumerate(F):
        c = HU.hexc("#1c1b1a" if ((k // m) + (k % m)) % 2 == 0 else "#ece8df")
        o = len(V2)
        V2 += [V[i] for i in f]
        F2.append(tuple(range(o, o + 4)))
        C += [c] * 4
    V2_arr = np.array(V2)
    D.add_mesh("scarf", V2_arr, F2, W, D.nearest_w(V2_arr), colors=C, ratio=1.0)
    zf0 = zc + Rs[0] + r * 0.35
    for sx in (1, -1):  # the knot's two tails: 6 × 2 checks each, smoothly hugging outside chest/top
        V, F = [], []
        z_prev = zf0
        for k in range(7):
            yy = y0 - 0.012 - k * 0.022
            cx = sx * 0.018 + sx * k * 0.0045
            band = S[(np.abs(S[:, 1] - yy) < 0.018) & (np.abs(S[:, 0] - cx) < 0.026)]
            zk = max(z_prev - 0.005, float(band[:, 2].max()) + 0.010 if len(band) else zf0)
            z_prev = zk
            for t in (-1, 1):
                V.append((cx + t * 0.018, yy, zk))
        F = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(6)]
        V3, F3, C3 = [], [], []
        for k, f in enumerate(F):
            for t in range(2):
                a, b_, c_, d = (V[i] for i in f)
                mid1 = tuple((np_ + nq) / 2 for np_, nq in zip(a, b_))
                mid2 = tuple((np_ + nq) / 2 for np_, nq in zip(d, c_))
                q = (a, mid1, mid2, d) if t == 0 else (mid1, b_, c_, mid2)
                o = len(V3)
                V3 += list(q)
                F3.append((o, o + 1, o + 2, o + 3))
                C3 += [HU.hexc("#1c1b1a" if (k + t) % 2 == 0 else "#ece8df")] * 4
        V3, F3 = np.array(V3), F3
        n3 = len(V3)
        V3 = np.vstack([V3, V3 - [0, 0, 0.003]])
        F3 = F3 + [tuple(i + n3 for i in reversed(f)) for f in F3]
        D.add_mesh("scarf_tail", V3, F3, W, D.nearest_w(V3), colors=C3 + C3, ratio=1.0)


def aodai(D):
    """áo dài: a fitted long-sleeved top to the waist with a mandarin collar; front and back panels from the waist
    (side slits) to mid-calf on the flap bones; paint A."""
    shirt(D, "long", hem=D.y["waist"] - 0.06, neck=-0.005, front_drop=0.0, off=0.008, fab="silk", binding=False, ratio=0.48)
    collar(D, h=0.045, off=0.009, fab="silk")
    y0 = REST["flap_F"].y
    for nm, bk, bone in (("panel_f", False, "flap_F"), ("panel_b", True, "flap_B")):
        V, F = drape(D, y0, 0.3, -0.95, 0.95, 0.024, back=bk, rows=18, cols=16, widen=0.32, below=D.arm)
        Wp = np.zeros((len(V), HU.NB))  # upper half on the hinge bone, the lower half on its spring bone
        t = np.clip((REST[bone].y - 0.22 - V[:, 1]) / 0.16, 0, 1)
        Wp[:, HU.BI[bone]] = 1 - t
        Wp[:, HU.BI[bone + "2"]] = t
        pin = np.where(V[:, 1] > y0 - 0.04, 1.0, 0.1)
        V2, F2, W2, C2, FU2 = drape_cloth(D, V, F, W, Wp, tint=1, fab="silk", solidify=0.0036, pin_mask=pin)
        D.add_mesh(nm, V2, F2, W, W2, colors=C2, tint=1, ratio=0.65, fab="silk", FU=FU2)


def ao_ba_ba(D, tint=1, col=W, fab="cotton"):
    """áo bà ba: a loose long-sleeved top to below the hip, round neck, buttoned down the front."""
    hem = D.y["hip"] - 0.1
    shirt(D, "long", hem=hem, neck=0.03, front_drop=0.035, off=0.020, tint=tint, col=col, smooth=8, fab=fab,
          hem_flare=(D.y["waist"], hem, 0.015), ratio=0.45)
    buttons(D)


def hi_vis(D):
    """A tailored hi-vis safety vest (orange, two crisp unbroken silver reflective bands) fitted cleanly over the shirt trunk."""
    hem = D.y["hip"] - 0.02
    D.garment("vest", D.top(hem, 9.0, 0.045, 0.075), "#f2711c", off=0.020, cover=False,
              ratio=0.85, smooth=4, cloth_sim=False, solidify=0.0024, fab="hivis")
    vest_p = next(p for p in reversed(D.pieces) if p.name == "vest")
    hh = 0.017
    n_seg = 36
    for y_mid in (D.y["waist"] + 0.015, D.y["waist"] + 0.115):
        sl = vest_p.V[np.abs(vest_p.V[:, 1] - y_mid) < 0.045]
        cx, cz = float(sl[:, 0].mean()), float(sl[:, 2].mean())
        ang_v = np.arctan2(sl[:, 0] - cx, sl[:, 2] - cz)
        rad_v = np.hypot(sl[:, 0] - cx, sl[:, 2] - cz)
        r_raw = np.zeros(n_seg)
        for i in range(n_seg):
            a = 2 * pi * i / n_seg
            da = np.abs((ang_v - a + pi) % (2 * pi) - pi)
            near = rad_v[da < 0.24]
            r_raw[i] = float(near.max()) if len(near) else float(rad_v.mean())
        r = r_raw + 0.0070
        for _ in range(2):
            r = (np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4
        r = np.maximum(r, r_raw + 0.0055)
        V_b, F_b = [], []
        for i in range(n_seg):
            a = 2 * pi * i / n_seg
            x_i, z_i = cx + r[i] * sin(a), cz + r[i] * cos(a)
            V_b += [(x_i, y_mid - hh, z_i), (x_i, y_mid + hh, z_i)]
            i2 = (i + 1) % n_seg
            F_b.append((2 * i, 2 * i2, 2 * i2 + 1, 2 * i + 1))
        V_b = np.array(V_b)
        D.add_mesh("band", V_b, F_b, "#e8eef3", D.nearest_w(V_b), ratio=1.0, fab="plastic")


def tie(D, col="#7a2a2a"):
    yt, yb = D.y["neck"] - 0.05, D.y["waist"] + 0.02
    zs = []
    for y in np.linspace(yt, yb, 7):
        band = D.V[D.B.body][np.abs(D.V[D.B.body, 1] - y) < 0.01]
        zs.append(band[np.abs(band[:, 0]) < 0.03, 2].max() + 0.012)
    V, F = [], []
    for k, (y, z) in enumerate(zip(np.linspace(yt, yb, 7), zs)):
        w = 0.018 + 0.022 * k / 6
        V += [(-w, y, z), (w, y, z)]
    F = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(6)]
    V, F = two_sided(V, F, back=0.003)
    D.add_mesh("tie", V, F, col, "spine")


def belt(D, col="#2d221b"):
    y = D.y["waist"] - 0.035
    m = D.bottom(y + 0.018, y - 0.018)
    D.garment("belt", m, col, off=0.012, cover=False, ratio=0.5, fab="leather")


def red_scarf(D):
    """khăn quàng đỏ: the red scarf of the Young Pioneers, round the collar and knotted in front with twin draped tails."""
    pts = neck_loop(D, lift=0.004, out=0.013)
    ring_tube(D, pts, 0.008, "#c8262a", name="scarf_red")
    front = pts[np.argmax(pts[:, 2])]
    V_k, F_k = P(sphere(0.015, 10, 6), M(front[0], front[1] - 0.008, front[2] + 0.006, 0, 0, 0, 1.15, 0.85, 0.85))
    D.add_mesh("scarf_knot", V_k, F_k, "#b82024", "spine", ratio=1.0)
    top_p = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    S = top_p.V if top_p is not None else D.V[D.B.body]
    for sx in (1, -1):
        V_t = []
        z_prev = front[2] + 0.006
        for k in range(5):
            yy = front[1] - 0.012 - k * 0.025
            cx = sx * (0.008 + k * 0.0065)
            hw = 0.011 + k * 0.0035
            band = S[(np.abs(S[:, 1] - yy) < 0.018) & (np.abs(S[:, 0] - cx) < 0.028)]
            zk = max(z_prev - 0.004, float(band[:, 2].max()) + 0.008 if len(band) else z_prev)
            z_prev = zk
            V_t.extend([(cx - hw, yy, zk), (cx + hw, yy, zk)])
        F_t = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(4)]
        V_t, F_t = two_sided(V_t, F_t, back=0.003)
        D.add_mesh("scarf_tails", V_t, F_t, "#c8262a", D.nearest_w(V_t), ratio=1.0)


def backpack(D):
    ys = D.y["shoulder"]
    top_p = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    V_tr = top_p.V if top_p is not None else D.V[D.B.body][D.arm[D.B.body] < 0.5]
    if top_p is not None and top_p.src is not None:
        V_tr = V_tr[D.arm[top_p.src] < 0.45]
    zb_band = V_tr[np.abs(V_tr[:, 1] - (ys - 0.15)) < 0.030, 2]
    zb = float(zb_band.min()) if len(zb_band) else float(D.V[D.B.body][:, 2].min())
    zf_band = V_tr[(np.abs(V_tr[:, 1] - (ys - 0.09)) < 0.030) & (np.abs(V_tr[:, 0]) < 0.10), 2]
    zf = float(zf_band.max()) if len(zf_band) else (D.neck_z + 0.095)
    yt_band = V_tr[(np.abs(V_tr[:, 1] - ys) < 0.050) & (np.abs(V_tr[:, 0]) < 0.11), 1]
    yt = float(yt_band.max()) if len(yt_band) else (ys + 0.025)
    V, F = P(hs_bevel(box(0.24, 0.31, 0.105), 0.028, 2), M(0, ys - 0.17, zb - 0.054))
    D.add_mesh("backpack", V, F, W, "spine", tint=1, fab="canvas")
    V, F = P(hs_bevel(box(0.19, 0.125, 0.036), 0.012, 2), M(0, ys - 0.245, zb - 0.110))
    D.add_mesh("backpack_pouch", V, F, W, "spine", tint=1, fab="canvas")
    V, F = P(box(0.15, 0.009, 0.008), M(0, ys - 0.20, zb - 0.128))
    D.add_mesh("backpack_zip", V, F, "#c8ccd2", "spine", mat=0)
    V, F = P(sweep([(-0.04, ys - 0.015, zb - 0.04), (-0.03, ys + 0.025, zb - 0.04), (0.0, ys + 0.035, zb - 0.04),
                    (0.03, ys + 0.025, zb - 0.04), (0.04, ys - 0.015, zb - 0.04)], 0.008, 6), M())
    D.add_mesh("backpack_handle", V, F, "#2b303a", "spine", fab="canvas")
    for sx in (1, -1):
        V, F = P(cyl(0.026, 0.024, 0.095, 8), M(sx * 0.122, ys - 0.24, zb - 0.056))
        D.add_mesh("backpack_side", V, F, "#2b303a", "spine", fab="canvas")
        pts = [(sx * 0.068, ys - 0.04, zb - 0.008), (sx * 0.078, yt + 0.016, (zb + zf) * 0.5),
               (sx * 0.084, ys - 0.09, zf + 0.018), (sx * 0.092, ys - 0.24, (zb + zf) * 0.45),
               (sx * 0.090, ys - 0.29, zb - 0.008)]
        V, F = P(sweep(pts, 0.009, 6), M())
        D.add_mesh("backpack_strap", V, F, "#2b303a", "spine", fab="canvas")


# --- skirts, bands, wraps (everyday sets and the ethnic dress of CHARS.md "Ethnic dress references") ------------------
def skirt_w(D, V, top_y):
    """Weights for cloth hanging round the hips (skirts, aprons, coat tails): the nearest body part's (no arms, no feet),
    half mirrored onto the other leg so the tube stays whole between the legs, the waist on the hips; smoothed."""
    B = D.B
    ok = B.body[(D.arm[B.body] < 0.5)]
    Vb = D.V[ok]
    mir = [HU.BI[b.replace("_L", "_X").replace("_R", "_L").replace("_X", "_R")] for b in HU.BONES]
    Wt = np.zeros((len(V), HU.NB))
    for i, p in enumerate(V):
        w = B.W18[ok[np.argmin(((Vb - p) ** 2).sum(1))]].copy()
        w = 0.6 * w + 0.4 * w[mir]
        t = np.clip((top_y - p[1]) / 0.12, 0, 1)
        own = np.zeros(HU.NB); own[HU.BI["hips"]] = 1
        Wt[i] = t * w + (1 - t) * own
    for b in ("foot_L", "foot_R"):
        Wt[:, HU.BI[b]] = 0
    Wt /= Wt.sum(1, keepdims=True)
    return Wt


def skirt(D, y0, y1, col=W, tint=0, off=0.02, flare=0.04, pleats=0, bands=(), th=(-pi, pi), back=False, name="skirt", fab="cotton", rows=12, cols=28):
    """A tube (or, with th, a panel such as an apron) hanging from y0 to y1 round the hips; flare (m) grows to the hem;
    pleats: that many folds round it; bands: [(y_lo, y_hi, colour)] woven / embroidered stripes (fixed colours)."""
    ys = list(np.linspace(y0, y1, rows))  # (rows on each band edge, 2 mm apart: crisp stripes)
    for lo, hi, _ in bands:
        ys += [e for e in (lo - 0.001, lo + 0.001, hi - 0.001, hi + 0.001) if y1 < e < y0]
    ys = sorted(set(np.round(ys, 4)), reverse=True)
    rows = len(ys)
    V, F = drape(D, y0, y1, th[0], th[1], off, back=back, cols=cols, below=D.arm, ys=ys)
    full = th[1] - th[0] > 6
    for k in range(rows):
        R = V[k * cols:(k + 1) * cols]
        c = np.array([0.0, R[:, 2].mean()])
        d = R[:, [0, 2]] - c
        n = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
        a = flare * (y0 - ys[k]) / (y0 - y1) + (0.006 * (1 + np.cos(np.linspace(0, 2 * pi * pleats, cols))) if pleats else 0)
        R[:, [0, 2]] += n * np.asarray(a).reshape(-1, 1)
        if full:
            R[-1] = R[0]
    C = np.tile(HU.hexc(col), (len(V), 1))
    for lo, hi, bc in bands:
        C[(V[:, 1] >= lo) & (V[:, 1] <= hi)] = HU.hexc(bc)
    Wt = skirt_w(D, V, y0)
    pin = np.where(V[:, 1] > y0 - 0.04, 1.0, 0.05)
    V2, F2, W2, C2, FU2 = drape_cloth(D, V, F, col, Wt, tint=tint, colors=C, fab=fab, solidify=0.0038, pin_mask=pin, cloth_sim=not bands)
    D.add_mesh(name, V2, F2, col, W2, tint=tint, colors=C2, ratio=1.0 if bands else 0.7, fab=fab, FU=FU2)  # (stripes: not decimated, they would smear)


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


def headwrap(D, col, off=0.035, tint=0, nape=0.0, front=0.0, sides=0.0):
    """A cloth wound or tied over the head (khăn): a shell over the scalp, the hair beneath it."""
    mask, *_ = D.scalp(front=front, nape=nape, sides=sides)
    D.shell("headwrap", mask, col, off, tint=tint, cover=False, ratio=0.35)
    D.pieces[-1].tint = np.full(len(D.pieces[-1].V), tint % 4 + 8)  # (cloth, not hair)


def silver_ring(D, r=0.006):
    ring_tube(D, neck_loop(D, lift=-0.01, out=0.014), r, "#d4d6da", name="necklace")


CHARS = []  # (id, body, fn, meta)


def char(cid, bid, note, paints, skin=1, hair_style="short", hat=None, props=(), alias=None, role="adult", hair_col=HAIR, life=None):
    """life: where the living layers place this character (schema of vnkit_d.py's LIFE: regions, where, months, hours,
    weather, group, share; ethnic dress also `people` and `source`), written to chars.json characters[id].life."""
    def deco(fn):
        CHARS.append((cid, bid, fn, dict(note=note, paints=list(paints), skin=SKINS[skin], hair=hair_style, hair_col=hair_col,
                                         hat=hat, props=list(props), alias=alias or {}, role=role, body=bid,
                                         life=dict(dict(cls="people", regions=None, months=None, hours=None, weather=None, group=[1, 2]), **(life or {})))))
        return fn
    return deco


@char("man", "m1", "man: T-shirt (paint A), trousers (paint B), shoes", ("#3f7cc0", "#2b2a33"))
def c_man(D):
    shirt(D, "short", neck=0.03, front_drop=0.04)
    trousers(D, fab="denim")
    shoes(D)


@char("woman", "f1", "woman: blouse (paint A), trousers (paint B), sandals, long hair", ("#d9667a", "#3b4f74"), skin=0, hair_style="long")
def c_woman(D):
    shirt(D, "short", neck=0.035, front_drop=0.05)
    trousers(D)
    sandals(D)


@char("aodai", "f1", "áo dài (paint A) with front and back panels on their own bones, white trousers, sandals", ("#c23b4e", "#f7f3ea"), skin=0, hair_style="long")
def c_aodai(D):
    aodai(D)
    trousers(D, tint=0, col="#f7f3ea", loose=True, off=0.008, flare=0.014, waist=REST["flap_F"].y + 0.02, fab="silk", ratio=0.38)
    sandals(D, "#d9c7a8")


@char("farmer", "m1", "farmer: áo bà ba (paint A), khăn rằn, loose trousers rolled to the calf (paint B), sandals, nón lá", ("#4a4038", "#2a2622"), skin=2, hat="hat_nonla")
def c_farmer(D):
    ao_ba_ba(D)
    trousers(D, cuff=REST["shin_L"].y - 0.17, loose=True, ratio=0.40)
    sandals(D)
    khan_ran(D)


@char("vendor", "f2", "street vendor: áo bà ba (paint A), black trousers (paint B), bun, nón lá; plays `vendor` with a shoulder pole", ("#6d8f6a", "#2a2622"), skin=1, hair_style="bun", hat="hat_nonla")
def c_vendor(D):
    ao_ba_ba(D)
    trousers(D, loose=True)
    sandals(D)


@char("office", "m1", "office worker: long-sleeved shirt (paint A) tucked in, tie, belt, trousers (paint B), shoes", ("#f3f1ec", "#2f3542"))
def c_office(D):
    shirt(D, "long", tucked=True, neck=-0.012, front_drop=0.0)  # (its edge stays under the collar)
    collar(D, h=0.034)
    trousers(D, fab="wool")
    belt(D)
    tie(D)
    shoes(D)


@char("worker", "m2", "worker: shirt (paint A), hi-vis vest, trousers (paint B), boots, hard hat", ("#3b5a7a", "#3a3d46"), skin=2, hat="hat_hard")
def c_worker(D):
    shirt(D, "long", tucked=True, neck=0.03, smooth=4)
    hi_vis(D)
    trousers(D)
    D.garment("boots", D.feet(ANKLE + 0.09), "#3a3029", off=0.009, ratio=0.3, floor=0.0, fab="leather")


@char("elder", "el", "elderly woman: raw silk áo bà ba (paint A), trousers (paint B), grey bun, walking stick (prop_cane); stoops through `idle_old`/`walk_old`",
      ("#4a3b4f", "#2e2a28"), skin=1, hair_style="bun", props=["prop_cane"], alias={"idle": "idle_old", "walk": "walk_old", "run": "walk_old", "sprint": "walk_old"},
      role="elderly", hair_col="#b9b6ae")
def c_elder(D):
    ao_ba_ba(D, fab="raw_silk")
    trousers(D, loose=True, fab="raw_silk")
    sandals(D)


@char("farmer_f", "f1", "farmer (woman): áo bà ba (paint A), khăn rằn, loose trousers rolled to the calf (paint B), sandals, nón lá", ("#3d4a5c", "#2a2622"), skin=2, hair_style="bun", hat="hat_nonla")
def c_farmer_f(D):
    c_farmer(D)


@char("office_f", "f1", "office worker (woman): long-sleeved silk blouse (paint A) tucked in, belt, wool trousers (paint B), shoes", ("#f1ece4", "#2f3542"), skin=0, hair_style="long")
def c_office_f(D):
    shirt(D, "long", tucked=True, neck=0.02, front_drop=0.04, fab="silk")
    trousers(D, fab="wool")
    belt(D)
    shoes(D)


def poncho(D):
    """áo mưa: a fitted waterproof collared rain coat to mid-thigh (paint A),
    contouring cleanly to the shoulders & arms so seated scooter riders never clip their forearms."""
    hem = D.y["hip"] - 0.10
    mask = D.top(hem, D.y["wrist"] + 0.025, neck=0.0, front_drop=0.0)
    D.garment("poncho", mask, W, tint=1, off=0.018, cover=True,
              ratio=0.22, smooth=5, fab="raincoat", cloth_sim=False, solidify=0.0036)
    collar(D, col=W, tint=1, h=0.045, off=0.010, fab="raincoat")


@char("rider", "m2", "motorbike rider in a rain poncho (paint A) over trousers (paint B), helmet", ("#3f7cc0", "#3a3d46"), skin=1, hat="hat_helmet")
def c_rider(D):
    poncho(D)
    trousers(D)
    shoes(D)


@char("child", "ch", "school child: white shirt, navy trousers, red scarf, backpack (paint A); own walk, run and `play` (hops)", ("#e05a3a", "#24304f"),
      role="child", alias={"walk": "walk_child", "run": "run_child", "sprint": "run_child"})
def c_child(D):
    shirt(D, "short", tint=0, col="#f7f5ef", neck=0.0, front_drop=0.02, ratio=0.45)
    trousers(D, tint=0, col="#24304f", ratio=0.38)
    shoes(D, "#e9e6e0")
    red_scarf(D)
    backpack(D)


# --- everyday sets (variety for the crowds) ---------------------------------------------------------------------------
def floral(V):
    """A small flower print as a colour multiplier (bộ đồ bộ): light blossoms on a slightly darker ground."""
    a = np.sin(V[:, 0] * 45 + 1.3) * np.sin(V[:, 1] * 40) * np.sin(V[:, 2] * 45 + 0.7)
    return np.where(a > 0.25, 1.0, np.where(a < -0.45, 0.5, 0.72))


@char("pyjama_f", "f1", "woman in a bộ đồ bộ: matching flower-print short-sleeved top and loose trousers (paint A), flip-flops", ("#d77a8c", "#d77a8c"), skin=1, hair_style="long",
      life=dict(where=["city", "town", "market", "village"], hours=[5, 22], group=[1, 3], share=0.12))
def c_pyjama_f(D):
    shirt(D, "short", neck=0.035, front_drop=0.04)
    D.pieces[-1].C *= floral(D.pieces[-1].V)[:, None]
    trousers(D, tint=1, loose=True, fab="cotton")
    D.pieces[-1].C *= floral(D.pieces[-1].V)[:, None]
    sandals(D, "#3d4a5c")


@char("sunjacket_f", "f1", "woman in an áo chống nắng: long-sleeved hooded sun jacket (paint A), cloth face mask, wrap skirt to the ankle (paint B), sandals",
      ("#e7a9b8", "#4b5a78"), skin=1, hair_style="shaved",
      life=dict(where=["city", "town", "highway", "market"], hours=[7, 17], weather="dry", group=[1, 2], share=0.12))
def c_sunjacket_f(D):
    shirt(D, "long", hem=D.y["hip"] - 0.06, neck=0.0, front_drop=0.0, off=0.02, smooth=10)
    trousers(D, loose=True)
    skirt(D, D.y["waist"] - 0.01, ANKLE + 0.09, tint=2, off=0.022, flare=0.05)
    headwrap(D, W, off=0.03, tint=1, nape=-0.08, sides=0.12)
    V = D.V
    face = D.inbody & (D.headw > 0.5) & (V[:, 2] > D.neck_z + 0.03) & (V[:, 1] < D.y["neck"] + 0.115) & (V[:, 1] > D.y["neck"] + 0.01)
    D.garment("mask", face, "#e9e6e0", off=0.006, ratio=0.4, smooth=6)
    sandals(D)


@char("shorts_m", "m1", "man in a T-shirt (paint A) and knee-length shorts (paint B), flip-flops", ("#e4a33a", "#4a5a6a"), skin=2,
      life=dict(where=["city", "town", "village", "coast", "market"], months=[4, 5, 6, 7, 8, 9, 10], weather="dry", group=[1, 3], share=0.15))
def c_shorts_m(D):
    shirt(D, "short", neck=0.03, front_drop=0.04)
    trousers(D, cuff=D.y["knee"] + 0.07, loose=True)
    sandals(D, "#2b2a33")


@char("elder_m", "m2", "older man: linen short-sleeved shirt (paint A) with buttons, dark trousers (paint B), cap, sandals", ("#f2f0ea", "#3a3631"), skin=2, hat="hat_cap",
      hair_col="#9c978f", life=dict(where=["city", "town", "village", "market"], hours=[5, 20], group=[1, 3], share=0.1))
def c_elder_m(D):
    shirt(D, "short", neck=0.0, front_drop=0.03, fab="linen")
    collar(D, h=0.03, fab="linen")
    buttons(D, 4, "#dcd6c8")
    trousers(D, loose=True, fab="linen")
    sandals(D)


def quilt(V):
    """Horizontal quilting of a padded jacket: darker stitch lines every ~7 cm."""
    return np.where(np.abs(np.sin(V[:, 1] * 45)) < 0.3, 0.6, 1.0)


@char("winter_m", "m1", "man in a padded winter jacket (paint A, quilted) with a stand collar, trousers (paint B), shoes", ("#2f4a3a", "#2b2a33"), skin=1,
      life=dict(regions=["red_river", "north_mountains"], where=["city", "town", "village", "market", "highland"], months=[11, 12, 1, 2, 3], weather="cold", group=[1, 3], share=0.3))
def c_winter_m(D):
    shirt(D, "long", hem=D.y["hip"] - 0.04, neck=0.0, front_drop=0.0, off=0.032, smooth=14, fab="plastic")
    D.pieces[-1].C *= quilt(D.pieces[-1].V)[:, None]
    collar(D, col=W, tint=1, h=0.06, off=0.02)
    trousers(D)
    shoes(D)


# --- ethnic minority everyday / market-day dress (only what CHARS.md "Ethnic dress references" sources describe) -----
INDIGO, NAVY_BLACK, SILVER = "#262c48", "#1b1c26", "#d4d6da"
NM = dict(regions=["north_mountains"], where=["village", "market", "highland", "field"], hours=[5, 19], group=[1, 3])


@char("hmong_f", "f1", "H'Mông Hoa woman (Bắc Hà): indigo jacket with embroidered sleeve bands, pleated calf-length skirt with batik and embroidered bands, front apron, red belt, embroidered headcloth, black leg wraps, silver neck ring",
      ("#ffffff", "#ffffff"), skin=1, hair_style="shaved",
      life=dict(NM, share=0.3, people="H'Mông Hoa", source=["https://vietnamnet.vn/en/young-mong-stylist-reconstructs-ethnic-costume-2160973.html",
                                                            "https://vietnamtourism.com/vi/van-hoa-h-mong-tai-viet-nam-cho-vai-thu-cong-va-homestay-o-v"]))
def c_hmong_f(D):
    shirt(D, "long", tint=0, col=INDIGO, hem=D.y["waist"] - 0.03, neck=0.02, front_drop=0.03, off=0.012)
    for lo, c in ((0.0, "#c8263a"), (0.035, "#2f8a4a"), (0.07, "#e2b623")):
        band(D, c, D.y["wrist"] + 0.04 + lo, D.y["wrist"] + 0.07 + lo, sleeve)
    silver_ring(D)
    trousers(D, tint=0, col=INDIGO, cuff=D.y["knee"] - 0.05)
    D.garment("legwrap", D.bottom(D.y["knee"] - 0.03, ANKLE + 0.04) & (D.leg >= 0.5), "#17171d", off=0.012, ratio=0.25, smooth=6)
    y0, y1 = D.y["waist"] - 0.02, D.y["knee"] - 0.1
    h = y0 - y1
    skirt(D, y0, y1, INDIGO, off=0.02, flare=0.06, pleats=24,
          bands=((y1 - 0.01, y1 + 0.08 * h, "#c8263a"), (y1 + 0.1 * h, y1 + 0.2 * h, "#e2b623"), (y1 + 0.22 * h, y1 + 0.38 * h, "#d0558f"), (y1 + 0.4 * h, y1 + 0.46 * h, "#2f8a4a")))
    skirt(D, y0 + 0.01, y1 + 0.04, NAVY_BLACK, off=0.045, flare=0.07, th=(-0.6, 0.6), cols=8, rows=8, name="apron", bands=((y1, y1 + 0.06, "#d0558f"),))
    D.garment("belt", D.bottom(D.y["waist"] + 0.03, D.y["waist"] - 0.05), "#c8263a", off=0.03, cover=False, ratio=0.4, smooth=8)
    headwrap(D, "#d0558f", off=0.04, nape=-0.03, sides=0.05)
    band(D, "#c8263a", 0, D.y["neck"] + 0.16)
    shoes(D, "#17171d")


@char("thai_f", "f1", "Thái woman: snug dark blouse (xửa cóm) with silver buttons at the shoulder, long black tube skirt (xỉn), indigo khăn piêu with embroidered ends, sandals",
      ("#ffffff", "#ffffff"), skin=1, hair_style="shaved",
      life=dict(NM, share=0.3, people="Thái", source=["https://baovanhoa.vn/dan-toc-ton-giao/trang-phuc-phu-nu-thai-net-dep-van-hoa-doc-dao-cua-xu-thanh-209757.html",
                                                       "https://en.vietnamplus.vn/thai-ethnic-group-dresses-to-impress-post55974.vnp"]))
def c_thai_f(D):
    shirt(D, "long", tint=0, col=NAVY_BLACK, hem=D.y["waist"] - 0.06, neck=0.01, front_drop=0.02, off=0.006, smooth=4)
    for k in range(4):  # silver buttons from the neck along the left shoulder
        y = D.y["neck"] - 0.03 - 0.012 * k
        V, F = P(sphere(0.008, 6, 4), M(0.045 + 0.022 * k, y, D.neck_z + 0.045 - 0.008 * k, 0, 0, 0, 1, 1, 0.6))
        D.add_mesh("button", V, F, SILVER, "spine", mat=0)
    trousers(D, tint=0, col="#121216", cuff=ANKLE + 0.1)
    skirt(D, D.y["waist"] - 0.02, ANKLE + 0.07, "#121216", off=0.014, flare=0.025)
    headwrap(D, INDIGO, off=0.03, nape=-0.02, sides=0.06)
    zb = D.V[D.inbody & (D.headw > 0.5), 2].min()
    for k, c in enumerate(("#c8263a", "#e2b623", "#2f8a4a")):  # the piêu's embroidered ends hanging at the nape
        V, F = P(box(0.05, 0.11, 0.008), M(-0.055 + 0.055 * k, D.y["neck"] + 0.02, zb - 0.03, 0.15))
        D.add_mesh("pieu_end", V, F, c, "head")
    sandals(D)


@char("dao_f", "f2", "Dao Đỏ woman: red headscarf with tassels, long indigo tunic with a red embroidered collar and placket and red pom-poms, belt, black trousers embroidered on the lower legs, leg wraps",
      ("#ffffff", "#ffffff"), skin=2, hair_style="bun",
      life=dict(NM, share=0.2, people="Dao Đỏ", source=["https://special.nhandan.vn/trang-phuc-truyen-thong-cua-nguoi-Dao-Do/index.html",
                                                         "https://vnexpress.net/ve-ruc-ro-cua-trang-phuc-phu-nu-dao-do-2932135.html"]))
def c_dao_f(D):
    shirt(D, "long", tint=0, col=NAVY_BLACK, hem=D.y["hip"] - 0.06, neck=0.02, front_drop=0.04, off=0.014, smooth=8)
    band(D, "#c8263a", D.y["waist"], 9.0, lambda V: (np.abs(V[:, 0]) < 0.03) & (V[:, 2] > D.neck_z))  # placket
    band(D, "#c8263a", D.y["neck"] - 0.08, 9.0, lambda V: (np.abs(V[:, 0]) < 0.12) & (V[:, 2] > D.neck_z))  # collar
    for k in range(5):
        y = D.y["neck"] - 0.1 - 0.06 * k
        z = D.V[D.B.body][np.abs(D.V[D.B.body, 1] - y) < 0.01][:, 2].max() + 0.03
        V, F = P(sphere(0.016, 6, 4), M(-0.04, y, z))
        D.add_mesh("pompom", V, F, "#e0303a", "spine")
    trousers(D, tint=0, col="#141418")
    for k, c in enumerate(("#c8263a", "#e2b623", "#f0ede4", "#c8263a")):
        band(D, c, ANKLE + 0.06 + 0.03 * k, ANKLE + 0.085 + 0.03 * k)
    skirt(D, D.y["waist"] - 0.02, D.y["knee"] - 0.02, NAVY_BLACK, off=0.024, flare=0.04)
    D.garment("belt", D.bottom(D.y["waist"] + 0.02, D.y["waist"] - 0.04), "#c8263a", off=0.03, cover=False, ratio=0.4, smooth=8)
    headwrap(D, "#d02a2a", off=0.05, nape=-0.03, sides=0.08)
    _, top, _, zb = D.scalp()
    V, F = P(sphere(0.064, 10, 8), M(0, top - 0.075, zb - 0.025, 0, 0, 0, 1.15, 0.9, 0.9))  # over the bun
    D.add_mesh("headwrap_bun", V, F, "#d02a2a", "head")
    for k in range(5):
        a = -0.9 + 0.45 * k
        V, F = P(sphere(0.02, 6, 4), M(0.1 * sin(a), D.y["neck"] + 0.06, zb - 0.01 + 0.04 * (1 - cos(a))))
        D.add_mesh("tassel", V, F, "#e8343a", "head")
    shoes(D, "#17171d")


@char("ede_f", "f1", "Ê Đê woman: indigo pullover short-sleeved top with red / white / yellow stripe bands at the collar, sleeves and hem, wrapped skirt to the heel with the same bands",
      ("#ffffff", "#ffffff"), skin=2, hair_style="bun",
      life=dict(regions=["highlands"], where=["village", "market", "highland", "field"], hours=[5, 19], group=[1, 3], share=0.3, people="Ê Đê",
                source=["https://vietnam.vnanet.vn/english/tin-tuc/traditional-costumes-of-the-ede-316190.html"]))
def c_ede_f(D):
    hem = D.y["waist"] - 0.05
    shirt(D, "short", tint=0, col=NAVY_BLACK, hem=hem, neck=0.025, front_drop=0.03, off=0.012)
    for lo, c in ((0.0, "#c8263a"), (0.018, "#f0ede4"), (0.036, "#e2b623")):
        band(D, c, hem + lo, hem + lo + 0.016)
        band(D, c, D.y["elbow"] + 0.07 + lo, D.y["elbow"] + 0.086 + lo, sleeve)
    band(D, "#c8263a", D.y["neck"] - 0.06, 9.0, lambda V: np.abs(V[:, 0]) < 0.13)
    trousers(D, tint=0, col=NAVY_BLACK, cuff=ANKLE + 0.06)
    y1 = ANKLE + 0.03
    skirt(D, D.y["waist"] - 0.01, y1, NAVY_BLACK, off=0.016, flare=0.03,
          bands=((y1 - 0.01, y1 + 0.02, "#c8263a"), (y1 + 0.025, y1 + 0.04, "#f0ede4"), (y1 + 0.045, y1 + 0.06, "#e2b623"), (y1 + 0.3, y1 + 0.32, "#c8263a")))
    sandals(D)


# --- M3-A migrated Vietnamese street / craft / temple / ethnic / school archetypes -----------------------------------
@char("vendor_ganh", "f2", "gánh hàng rong vendor: linen áo bà ba (paint A), khăn rằn, black trousers (paint B), nón lá, shoulder pole prop (`prop_ganh`)",
      ("#5f7a58", "#242226"), skin=1, hair_style="bun", hat="hat_nonla", props=["prop_ganh"],
      life=dict(where=["city", "town", "market", "village"], hours=[4, 20], group=[1, 2], share=0.14))
def c_vendor_ganh(D):
    ao_ba_ba(D, fab="linen")
    khan_ran(D)
    trousers(D, loose=True, fab="cotton")
    sandals(D)


@char("artisan", "m2", "craft artisan (nghệ nhân): linen work shirt (paint A), canvas workshop apron, dark trousers (paint B), shoes",
      ("#7a5c44", "#2b2a30"), skin=2, hair_style="side_part",
      life=dict(where=["village", "town", "market", "city"], hours=[6, 20], group=[1, 2], share=0.08))
def c_artisan(D):
    shirt(D, "short", neck=0.02, front_drop=0.04, fab="linen")
    trousers(D, loose=True, fab="denim")
    skirt(D, D.y["waist"] + 0.08, D.y["knee"] - 0.04, "#4b3828", tint=0, off=0.026, flare=0.02, th=(-0.8, 0.8), cols=10, rows=10, name="apron", fab="canvas")
    shoes(D)


@char("monk", "m1", "Buddhist monk (sư thầy): shaved head, brown/ochre linen áo tràng tunic (paint A) and long robe skirt (paint B), sandals",
      ("#7a5534", "#5c3f26"), skin=1, hair_style="shaved",
      life=dict(where=["city", "town", "village"], hours=[5, 19], group=[1, 2], share=0.06))
def c_monk(D):
    shirt(D, "long", tint=1, col=W, hem=D.y["knee"] - 0.06, neck=0.005, front_drop=0.03, off=0.020, smooth=12, fab="linen")
    collar(D, col=W, tint=1, h=0.032, off=0.010, fab="linen")
    skirt(D, D.y["waist"] - 0.02, ANKLE + 0.05, W, tint=2, off=0.024, flare=0.06, fab="linen")
    trousers(D, tint=2, loose=True, fab="linen")
    sandals(D, "#4a3828")


@char("monk_khmer", "m1", "Khmer Theravada monk (sư Khmer): shaved head, saffron raw-silk draped robe (paint A) and wrap (paint B), sandals",
      ("#d97f1e", "#b56114"), skin=2, hair_style="shaved",
      life=dict(regions=["mekong"], where=["village", "town", "city"], hours=[5, 19], group=[1, 3], share=0.08))
def c_monk_khmer(D):
    shirt(D, "none", tint=1, col=W, hem=D.y["waist"] - 0.06, neck=0.01, front_drop=0.03, off=0.018, smooth=10, fab="raw_silk")
    sash_m = D.top(D.y["waist"] - 0.03, 9.0, 0.01, 0.03) & (D.V[:, 0] > -0.14)
    D.garment("sash", sash_m, W, tint=2, off=0.024, cover=False, ratio=0.35, smooth=8, fab="raw_silk")
    skirt(D, D.y["waist"] - 0.01, ANKLE + 0.04, W, tint=2, off=0.024, flare=0.04, fab="raw_silk")
    trousers(D, tint=2, loose=True, fab="cotton")
    sandals(D, "#4a3828")


@char("tay_f", "f1", "Tày woman: indigo áo chàm tunic (paint A), brocade waist sash (paint B), silver neck ring, headwrap, black trousers, shoes",
      ("#262f4a", "#1e2230"), skin=1, hair_style="bun",
      life=dict(NM, share=0.25, people="Tày", source=["https://vietnam.vnanet.vn/english/tin-tuc/traditional-costume-of-the-tay-people-346032.html"]))
def c_tay_f(D):
    shirt(D, "long", tint=1, col=W, hem=D.y["knee"] + 0.04, neck=0.015, front_drop=0.03, off=0.018, smooth=8, fab="linen",
          hem_flare=(D.y["waist"], D.y["knee"] + 0.04, 0.016))
    D.garment("sash", D.bottom(D.y["waist"] + 0.03, D.y["waist"] - 0.04), "#2b426b", tint=2, off=0.026, cover=False, ratio=0.4, smooth=8, fab="brocade")
    silver_ring(D)
    trousers(D, tint=2, loose=True, fab="cotton")
    headwrap(D, INDIGO, off=0.035, nape=-0.02, sides=0.05)
    shoes(D, "#17171d")


@char("cham_f", "f1", "Chăm woman: long satin tunic (paint A), diagonal brocade sash (paint B), brocade-trimmed ankle skirt, traditional white headwrap, sandals",
      ("#f4efe4", "#8c2638"), skin=2, hair_style="long",
      life=dict(regions=["central_coast", "mekong"], where=["village", "town", "market"], hours=[5, 19], group=[1, 3], share=0.18, people="Chăm"))
def c_cham_f(D):
    shirt(D, "long", tint=1, col=W, hem=D.y["knee"] - 0.05, neck=0.02, front_drop=0.03, off=0.012, smooth=10, fab="satin")
    sash_m = D.top(D.y["hip"] - 0.02, D.y["shoulder"] + 0.06, 0.02, 0.03) & (D.V[:, 0] < 0.14)
    D.garment("sash", sash_m, W, tint=2, off=0.022, cover=False, ratio=0.35, smooth=8, fab="brocade")
    trousers(D, tint=0, col="#1b1c26", cuff=ANKLE + 0.06, fab="cotton")
    y1 = ANKLE + 0.03
    skirt(D, D.y["waist"] - 0.02, y1, "#1b1c26", off=0.018, flare=0.04, fab="brocade",
          bands=((y1, y1 + 0.04, "#c8263a"), (y1 + 0.045, y1 + 0.08, "#e2b623")))
    headwrap(D, "#f2eee6", off=0.03, nape=-0.02, sides=0.05)
    sandals(D)


@char("elder_f", "el", "elderly woman (bà cụ): raw silk áo bà ba (paint A), dark silk trousers (paint B), black headwrap, walking stick (`prop_cane`)",
      ("#4f382f", "#262322"), skin=1, hair_style="bun", props=["prop_cane"], role="elderly", hair_col="#b9b6ae",
      life=dict(where=["village", "town", "city", "market"], hours=[5, 19], group=[1, 2], share=0.08))
def c_elder_f(D):
    ao_ba_ba(D, fab="raw_silk")
    trousers(D, loose=True, fab="raw_silk")
    headwrap(D, "#1b1a1c", off=0.028, nape=-0.03, sides=0.05)
    sandals(D)


@char("student_aodai", "f1", "female high-school student: white silk áo dài (paint A) with articulated panels (`flap_F`/`flap_B`), white trousers (paint B), ponytail, sandals",
      ("#f8f6f0", "#f8f6f0"), skin=0, hair_style="ponytail",
      life=dict(where=["city", "town"], months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[6, 18], group=[1, 4], share=0.08))
def c_student_aodai(D):
    aodai(D)
    trousers(D, tint=2, col=W, loose=True, off=0.008, flare=0.014, waist=REST["flap_F"].y + 0.02, fab="silk", ratio=0.38)
    sandals(D, "#d9c7a8")


@char("school_boy", "m1", "school boy: crisp white short-sleeved collared shirt (paint A), navy trousers (paint B), canvas backpack, shoes",
      ("#f5f4ee", "#232f4f"), skin=1, hair_style="side_part",
      life=dict(where=["city", "town", "village"], months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[6, 18], group=[1, 4], share=0.08))
def c_school_boy(D):
    shirt(D, "short", tint=1, tucked=True, neck=-0.012, front_drop=0.0, fab="cotton", ratio=0.48)
    collar(D, tint=1, h=0.032)
    buttons(D, 4, "#e6e2d8")
    trousers(D, tint=2, fab="cotton", ratio=0.40)
    backpack(D)
    shoes(D, "#22242a")


@char("xeom_driver", "m2", "ride-hail / xe ôm driver: waterproof windbreaker (paint A), denim trousers (paint B), motorbike helmet, shoes",
      ("#2f8e4a", "#2b2f38"), skin=2, hair_style="short", hat="hat_helmet",
      life=dict(where=["city", "town", "highway", "market"], hours=[5, 23], group=[1, 2], share=0.14))
def c_xeom_driver(D):
    shirt(D, "long", neck=-0.005, front_drop=0.01, off=0.018, smooth=8, fab="raincoat", ratio=0.50)
    collar(D, tint=1, h=0.040, off=0.012, fab="raincoat")
    top_p = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    top_v = top_p.V if top_p is not None else D.V[D.B.body]
    # Center windbreaker zipper placket + subtle reflective chest piping strip fitted to jacket front
    zip_pts = []
    for k in range(7):
        yy = D.y["neck"] - 0.045 - k * 0.062
        band = top_v[(np.abs(top_v[:, 1] - yy) < 0.022) & (np.abs(top_v[:, 0]) < 0.03)]
        zz = float(band[:, 2].max()) + 0.004 if len(band) else (D.neck_z + 0.12)
        zip_pts.append((0.0, yy, zz))
    V_z, F_z = P(sweep(zip_pts, 0.006, 6), M())
    D.add_mesh("zipper", V_z, F_z, "#23262b", D.nearest_w(V_z), fab="plastic", ratio=1.0)
    # Reflective chest stripe across upper front chest
    ry = D.y["neck"] - 0.13
    r_pts = []
    for k in range(9):
        rx = -0.10 + k * 0.025
        band = top_v[(np.abs(top_v[:, 1] - ry) < 0.022) & (np.abs(top_v[:, 0] - rx) < 0.025) & (top_v[:, 2] > D.neck_z)]
        rz = float(band[:, 2].max()) + 0.004 if len(band) else (D.neck_z + 0.11)
        r_pts.append((rx, ry, rz))
    V_r, F_r = P(sweep(r_pts, 0.0055, 6), M())
    D.add_mesh("reflective_trim", V_r, F_r, "#dce4ea", D.nearest_w(V_r), fab="plastic", ratio=1.0)
    trousers(D, fab="denim", ratio=0.40)
    shoes(D)


@char("hmong_m", "m1", "H'Mông man: indigo linen jacket (paint A) with embroidered sleeve bands, wide trousers (paint B), red sash, indigo cap, shoes",
      ("#262c48", "#1b1c26"), skin=1, hair_style="short",
      life=dict(NM, share=0.2, people="H'Mông"))
def c_hmong_m(D):
    shirt(D, "long", tint=1, col=W, hem=D.y["waist"] - 0.04, neck=0.02, front_drop=0.03, off=0.014, fab="linen")
    for lo, c in ((0.0, "#c8263a"), (0.035, "#e2b623")):
        band(D, c, D.y["wrist"] + 0.04 + lo, D.y["wrist"] + 0.07 + lo, sleeve)
    D.garment("belt", D.bottom(D.y["waist"] + 0.02, D.y["waist"] - 0.04), "#c8263a", off=0.026, cover=False, ratio=0.4, smooth=8, fab="brocade")
    trousers(D, tint=2, loose=True, fab="linen")
    headwrap(D, INDIGO, off=0.03, nape=-0.01, sides=0.04)
    shoes(D, "#17171d")


@char("dao_m", "m2", "Dao man: long dark indigo linen tunic (paint A) with red collar/placket, black trousers (paint B), indigo headwrap, shoes",
      ("#1b1c26", "#1b1c26"), skin=2, hair_style="shaved",
      life=dict(NM, share=0.15, people="Dao"))
def c_dao_m(D):
    shirt(D, "long", tint=1, col=W, hem=D.y["hip"] - 0.06, neck=0.02, front_drop=0.04, off=0.016, smooth=8, fab="linen")
    band(D, "#c8263a", D.y["waist"], 9.0, lambda V: (np.abs(V[:, 0]) < 0.03) & (V[:, 2] > D.neck_z))
    band(D, "#c8263a", D.y["neck"] - 0.08, 9.0, lambda V: (np.abs(V[:, 0]) < 0.12) & (V[:, 2] > D.neck_z))
    trousers(D, tint=2, loose=True, fab="linen")
    headwrap(D, NAVY_BLACK, off=0.035, nape=-0.02, sides=0.05)
    shoes(D, "#17171d")


@char("fisherman", "m2", "fisherman: weathered burlap áo bà ba (paint A), rolled canvas trousers (paint B), khăn rằn, nón lá, sandals",
      ("#466078", "#2d2a26"), skin=3, hair_style="undercut", hat="hat_nonla",
      life=dict(regions=["central_coast", "mekong", "red_river"], where=["coast", "port", "village"], hours=[4, 19], group=[1, 3], share=0.14))
def c_fisherman(D):
    ao_ba_ba(D, fab="burlap")
    trousers(D, cuff=REST["shin_L"].y - 0.16, loose=True, fab="canvas")
    khan_ran(D)
    sandals(D)


@char("guard", "m1", "security guard (bảo vệ): collared uniform shirt (paint A), belt, khaki trousers (paint B), cap, shoes",
      ("#6e849c", "#263244"), skin=1, hair_style="slick_back", hat="hat_cap",
      life=dict(where=["city", "town", "port"], hours=[6, 22], group=[1, 2], share=0.06))
def c_guard(D):
    shirt(D, "short", tint=1, tucked=True, neck=-0.012, front_drop=0.0, fab="cotton")
    collar(D, tint=1, h=0.032, fab="cotton")
    buttons(D, 4, "#dce0e5")
    trousers(D, tint=2, fab="khaki")
    belt(D)
    shoes(D)


@char("porter", "m2", "dock/market porter (bốc vác): rugged burlap work shirt (paint A), canvas work trousers (paint B), khăn rằn, boots",
      ("#5a5248", "#2e2c2a"), skin=2, hair_style="short",
      life=dict(where=["port", "market", "town", "city"], hours=[4, 20], group=[1, 3], share=0.08))
def c_porter(D):
    shirt(D, "short", tint=1, neck=0.03, front_drop=0.04, fab="burlap")
    khan_ran(D)
    trousers(D, tint=2, loose=True, fab="canvas")
    D.garment("boots", D.feet(ANKLE + 0.08), "#3a3029", off=0.008, ratio=0.3, floor=0.0, fab="leather")


@char("police", "m1", "urban patrol officer (Công an phường): olive collared uniform shirt, epaulettes, red collar tabs, chest badge, belt, trousers, boots, kepi cap",
      ("#6b7c4f", "#4f5e3a"), skin=1, hair_style="short", hat="hat_police",
      life=dict(where=["city", "town"], hours=[6, 22], share=0.02))
def c_police(D):
    shirt(D, "short", tint=1, tucked=True, neck=-0.012, front_drop=0.0, fab="cotton", ratio=0.55)
    collar(D, col="#6b7c4f", tint=1, h=0.034, off=0.009, fab="cotton")
    top_p = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    top_v = top_p.V if top_p is not None else D.V[D.B.body]
    # Red Công an collar rank tabs and shoulder epaulettes seated flush on top of shirt shoulders
    for sx in (1, -1):
        V, F = P(hs_bevel(box(0.024, 0.015, 0.012), 0.002, 1), M(sx * 0.058, D.y["neck"] - 0.016, D.neck_z + 0.068, 0.15, sx * 0.25))
        D.add_mesh("badge", V, F, "#b82824", "spine")
        sh_pts = top_v[(np.abs(top_v[:, 0] - sx * 0.13) < 0.035) & (np.abs(top_v[:, 2] - D.neck_z) < 0.035)]
        sh_y = float(sh_pts[:, 1].max()) + 0.008 if len(sh_pts) else (D.y["shoulder"] + 0.055)
        V, F = P(hs_bevel(box(0.088, 0.012, 0.036), 0.003, 1), M(sx * 0.135, sh_y, D.neck_z - 0.004, 0, 0, -sx * 0.18))
        D.add_mesh("epaulette", V, F, "#b82824", "spine")
        V, F = P(hs_bevel(box(0.072, 0.006, 0.014), 0.002, 1), M(sx * 0.135, sh_y + 0.006, D.neck_z - 0.004, 0, 0, -sx * 0.18))
        D.add_mesh("epaulette_bar", V, F, "#e4ba3b", "spine", mat=0)
        # Chest pocket flap
        py = D.y["neck"] - 0.18
        pk_pts = top_v[(np.abs(top_v[:, 1] - py) < 0.025) & (np.abs(top_v[:, 0] - sx * 0.082) < 0.035) & (top_v[:, 2] > D.neck_z)]
        pz = float(pk_pts[:, 2].max()) + 0.003 if len(pk_pts) else (D.neck_z + 0.125)
        V, F = P(hs_bevel(box(0.078, 0.022, 0.008), 0.002, 1), M(sx * 0.082, py, pz, -0.05, sx * 0.18))
        D.add_mesh("pocket_flap", V, F, W, "spine", tint=1, fab="cotton")
    # Brass chest nameplate over right chest fitted to shirt front surface + buttons
    by = D.y["neck"] - 0.14
    ch_pts = top_v[(np.abs(top_v[:, 1] - by) < 0.025) & (np.abs(top_v[:, 0] + 0.082) < 0.03) & (top_v[:, 2] > D.neck_z)]
    cz = float(ch_pts[:, 2].max()) + 0.005 if len(ch_pts) else (D.neck_z + 0.125)
    V, F = P(hs_bevel(box(0.058, 0.020, 0.010), 0.002, 1), M(-0.082, by, cz, -0.08))
    D.add_mesh("chest_badge", V, F, "#d9b23c", "spine", mat=0)
    buttons(D, 4, "#c8b25a")
    trousers(D, tint=2, fab="wool", ratio=0.45)
    belt(D, "#241d17")
    wz = float(top_v[(np.abs(top_v[:, 1] - (D.y["waist"] - 0.035)) < 0.025) & (np.abs(top_v[:, 0]) < 0.03), 2].max()) + 0.014 if len(top_v) else (D.neck_z + 0.115)
    V, F = P(hs_bevel(box(0.044, 0.032, 0.014), 0.003, 1), M(0, D.y["waist"] - 0.035, wz))
    D.add_mesh("buckle", V, F, "#d9b23c", "hips", mat=0)
    shoes(D, "#1b1a1c")


@char("doctor", "m1", "bác sĩ 115: white medical coat (paint A), medical scrub trousers (paint B), stethoscope, 115 chest badge, shoes",
      ("#f4f6f8", "#2d5a7b"), skin=1, hair_style="side_part",
      life=dict(where=["city", "town"], hours=[0, 24], group=[1, 2], share=0.04))
def c_doctor(D):
    # White medical lab coat upper + notched collar + coat tails (paint A)
    shirt(D, "long", tint=1, col=W, hem=D.y["waist"] - 0.04, neck=0.015, front_drop=0.055, off=0.015, smooth=6, fab="cotton", ratio=0.50)
    collar(D, col=W, tint=1, h=0.036, off=0.012, fab="cotton")
    top_p = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    top_v = top_p.V if top_p is not None else D.V[D.B.body]
    # Open V-neck inner scrub collar inset (paint B) seated at the upper chest opening
    vy0, vy1 = D.y["neck"] - 0.03, D.y["neck"] - 0.14
    vz0 = float(top_v[(np.abs(top_v[:, 1] - vy0) < 0.025) & (np.abs(top_v[:, 0]) < 0.03), 2].max()) + 0.002 if len(top_v) else (D.neck_z + 0.09)
    vz1 = float(top_v[(np.abs(top_v[:, 1] - vy1) < 0.025) & (np.abs(top_v[:, 0]) < 0.03), 2].max()) + 0.002 if len(top_v) else (D.neck_z + 0.12)
    V_v = [(-0.048, vy0, vz0 - 0.006), (0.048, vy0, vz0 - 0.006), (0.0, vy1, vz1 + 0.004)]
    V_v, F_v = two_sided(V_v, [(0, 1, 2)], back=0.003)
    D.add_mesh("scrub_inset", V_v, F_v, W, D.nearest_w(V_v), tint=2, fab="cotton", ratio=1.0)
    # Coat skirt hanging cleanly over trousers (mid-thigh, open front split)
    y0, y1 = D.y["waist"] - 0.02, D.y["knee"] + 0.08
    V_s, F_s = drape(D, y0, y1, -pi + 0.18, pi - 0.18, 0.022, back=True, rows=12, cols=22, widen=0.04, below=D.arm)
    Ws = skirt_w(D, V_s, y0)
    pin_s = np.where(V_s[:, 1] > y0 - 0.03, 1.0, 0.2)
    V_s2, F_s2, W_s2, C_s2, FU_s2 = drape_cloth(D, V_s, F_s, W, Ws, tint=1, fab="cotton", solidify=0.0036, pin_mask=pin_s, cloth_sim=False)
    D.add_mesh("coat_skirt", V_s2, F_s2, W, W_s2, colors=C_s2, tint=1, ratio=0.65, fab="cotton", FU=FU_s2)
    buttons(D, 4, "#e8ecf0", y0=D.y["neck"] - 0.14)
    # Stethoscope draped smoothly round the neck over the coat collar & shoulders
    st_pts = []
    yc = D.y["neck"] - 0.008
    zc = D.neck_z
    for k in range(13):
        a = -2.2 + 4.4 * k / 12  # back of neck -> over both shoulders -> chest
        sa, ca = sin(a), cos(a)
        yy = yc - 0.045 * max(0.0, ca) - 0.085 * (max(0.0, ca) ** 2)
        band = top_v[np.abs(top_v[:, 1] - yy) < 0.028]
        r_s = D.neck_r + 0.024
        if len(band):
            hit = band[np.abs(band[:, 0] * ca - (band[:, 2] - zc) * sa) < 0.032]
            if len(hit):
                r_s = max(r_s, float((hit[:, 0] * sa + (hit[:, 2] - zc) * ca).max()) + 0.009)
        r_s = min(r_s, D.neck_r + 0.068)
        st_pts.append((r_s * sa, yy, zc + r_s * ca))
    V_st, F_st = P(sweep(st_pts, 0.0055, 8), M())
    D.add_mesh("stethoscope", V_st, F_st, "#262a30", D.nearest_w(V_st), fab="plastic", ratio=1.0)
    # Chestpiece diaphragm disc + ear tips
    end_pt = st_pts[-1]
    V_cp, F_cp = P(cyl(0.018, 0.018, 0.010, 12), M(end_pt[0], end_pt[1] - 0.012, end_pt[2] + 0.004, pi / 2 - 0.15))
    D.add_mesh("steth_bell", V_cp, F_cp, "#c6ccd4", D.nearest_w(V_cp), mat=0, ratio=1.0)
    # 115 medical chest pocket badge on left chest (+x)
    by = D.y["neck"] - 0.15
    ch_pts = top_v[(np.abs(top_v[:, 1] - by) < 0.025) & (np.abs(top_v[:, 0] - 0.082) < 0.03) & (top_v[:, 2] > D.neck_z)]
    cz = float(ch_pts[:, 2].max()) + 0.005 if len(ch_pts) else (D.neck_z + 0.125)
    V_b, F_b = P(hs_bevel(box(0.050, 0.026, 0.008), 0.002, 1), M(0.082, by, cz, -0.06, 0.18))
    D.add_mesh("badge_115", V_b, F_b, "#ffffff", "spine", mat=0, ratio=1.0)
    for w_x, h_y in ((0.022, 0.007), (0.007, 0.020)):
        V_c, F_c = P(box(w_x, h_y, 0.005), M(0.082, by, cz + 0.003, -0.06, 0.18))
        D.add_mesh("badge_115_cross", V_c, F_c, "#d62828", "spine", mat=0, ratio=1.0)
    trousers(D, tint=2, fab="cotton", off=0.009, ratio=0.42)
    shoes(D, "#22242a")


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


def dress(cid, bid, fn, meta):
    """The pieces of one character (hair included unless the body's hair is swappable)."""
    V, scale = body(bid)
    D = HU.Dresser(V)
    D.morphs = HU.morph_deltas(1.0 / scale)
    D.beard = 0.22 if BODIES[bid]["gender"] > 0.5 and BODIES[bid]["age"] >= 0.5 else 0
    D.aged = BODIES[bid]["age"] >= 0.8
    fn(D)
    if bid not in SWAP:
        hair(D, meta["hair"], meta["hair_col"], cover=True, female=BODIES[bid]["gender"] < 0.5)
    # no skin deep under the hair (every swappable style covers the shaved scalp): decimated skin cannot poke through
    mask, *_ = D.scalp(front=0.012, nape=0.0, sides=0.03)
    D.covered |= HU.erode(mask, D.B.nbr, 4)
    D.skin()
    D.eyes()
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
    return float(y_top - HEAD_TOP), float(max(w, d) * 1.03), float(z_c - HEAD_Z_REF)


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


@prop("hat_nonla", "head", "nón lá: smooth conical palm-leaf hat with rolled bamboo rim, leaf ribs, holding rings, and chin ribbon")
def p_nonla(A):
    t, zc = HEAD_TOP, HEAD_Z_REF
    yb = t - 0.068  # brim clears forehead & hair cleanly around the crown
    # Closed manifold cone with rolled bamboo rim edge centered on actual cranium Z
    prof = [
        (0.0, yb + 0.184),
        (0.109, yb + 0.093),
        (0.215, yb + 0.002),
        (0.218, yb - 0.003),
        (0.212, yb - 0.007),
        (0.207, yb - 0.002),
        (0.104, yb + 0.087),
        (0.0, yb + 0.173),
    ]
    A.add(lathe(prof, 32), "#e6d3a0", M(0, 0, zc))
    for k in range(16):  # the palm leaves' overlapping edges: fine ribs from the tip to the brim
        a = 2 * pi * (k + 0.5) / 16
        L = sqrt(0.215 ** 2 + 0.182 ** 2)
        tilt = atan2(0.215, 0.182)
        A.add(cyl(0.0022, 0.0012, L, 4), "#c9b277" if k % 2 else "#d9c590",
              M(sin(a) * 0.108, yb + 0.094, zc + cos(a) * 0.108, 0, a, 0) @ M(0, 0, 0.0012, -tilt, 0, 0))
    for k in range(1, 5):  # the 4 bamboo rings that hold the leaves
        r = 0.214 * (1 - k / 5)
        A.add(lathe([(r + 0.002, yb + 0.182 * k / 5 - 0.0025), (r - 0.0025, yb + 0.182 * k / 5 + 0.0025)], 24), "#cdb67c", M(0, 0, zc))
    for sx in (1, -1):
        A.add(sweep([(sx * 0.074, yb + 0.01, zc - 0.005), (sx * 0.070, t - 0.15, zc + 0.025), (sx * 0.045, t - 0.212, zc + 0.055), (0, t - 0.226, zc + 0.062)], 0.0032, 6), "#8a2f3a")


@prop("hat_helmet", "head", "mũ bảo hiểm: half-shell motorbike helmet with a curved fitted peak visor and chin strap")
def p_helmet(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.002
    A.add(sphere(0.148, 16, 10, y0=-0.1), W, M(0, t - 0.096, zc, -0.10, 0, 0, 1.0, 0.97, 1.12))
    # Curved shell-fitted peak visor wrapping the front brow rim (replaces flat protruding disc)
    v_n = 11
    v_ang = [(-0.85 + 1.70 * k / (v_n - 1)) for k in range(v_n)]
    v_secs = []
    for a in v_ang:
        ca, sa = cos(a), sin(a)
        x0, z0 = 0.132 * sa, zc + 0.156 * ca
        y_base = t - 0.102 - 0.014 * (a * a)
        reach = 0.038 * max(0.0, cos(a * 0.95)) ** 0.7
        v_secs.append([
            (x0 * 0.96, y_base - 0.004, z0 - 0.006),
            (x0 + 0.008 * sa, y_base - 0.006, z0 + reach),
            (x0 + 0.008 * sa, y_base + 0.002, z0 + reach),
            (x0 * 0.96, y_base + 0.006, z0 - 0.006),
        ])
    v_V, v_F = [], []
    for s in v_secs:
        v_V.extend(s)
    for k in range(v_n - 1):
        for i in range(4):
            i2 = (i + 1) % 4
            v_F.append((k * 4 + i, (k + 1) * 4 + i, (k + 1) * 4 + i2, k * 4 + i2))
    v_F.extend([(0, 3, 2, 1), ((v_n - 1) * 4, (v_n - 1) * 4 + 1, (v_n - 1) * 4 + 2, (v_n - 1) * 4 + 3)])
    A.add((v_V, v_F), "#2a2622")
    for sx in (1, -1):
        A.add(cyl(0.004, 0.004, 0.13, 4), "#1c1c1c", M(sx * 0.07, t - 0.19, zc + 0.02))


@prop("hat_cap", "head", "cap with a peak")
def p_cap(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.002
    A.add(sphere(0.118, 16, 10, y0=-0.02), W, M(0, t - 0.072, zc, -0.08, 0, 0, 0.95, 0.95, 1.12))
    A.add(cyl(0.096, 0.096, 0.009, 14), W, M(0, t - 0.068, zc + 0.112, 0.16, 0, 0, 1.0, 1.0, 0.78))


@prop("prop_baton", "hand_R", "black rubberized police patrol baton held forward in the right hand")
def p_baton(A):
    x, y, z = hand_at()
    tilt = 0.10
    rx = pi / 2 + tilt
    s_t, c_t = sin(tilt), cos(tilt)
    pt = lambda d: (x, y - s_t * d, z + c_t * d)
    A.add(cyl(0.017, 0.015, 0.48, 10), "#202226", M(*pt(0.14), rx, 0, 0))
    A.add(cyl(0.019, 0.019, 0.13, 10), "#141518", M(*pt(-0.01), rx, 0, 0))
    A.add(cyl(0.028, 0.028, 0.014, 12), "#2d3036", M(*pt(0.058), rx, 0, 0))
    A.add(sphere(0.021, 8, 6), "#141518", M(*pt(-0.08)))


@prop("hat_police", "head", "mũ kê-pi công an: olive crown, red cap band, gold chin cord, star emblem, black curved peak visor")
def p_police(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.002
    yc = t - 0.066
    # Fitted dark liner + red band + flared olive saucer crown (centered cleanly on cranium Z)
    A.add(cyl(0.126, 0.123, 0.026, 18), "#1f2024", M(0, yc - 0.012, zc, -0.04, 0, 0, 0.96, 1.0, 1.12))
    A.add(cyl(0.130, 0.126, 0.036, 18), "#b82824", M(0, yc + 0.014, zc, -0.04, 0, 0, 0.96, 1.0, 1.12))
    A.add(lathe([(0.128, 0.0), (0.146, 0.032), (0.152, 0.050), (0.144, 0.056), (0.0, 0.060)], 18), "#5b6c43",
          M(0, yc + 0.026, zc, -0.05, 0, 0, 0.98, 1.0, 1.14))
    # Gold chin cord along the lower brow + small gold-and-red front badge emblem
    v_n = 11
    c_ang = [(-0.90 + 1.80 * k / (v_n - 1)) for k in range(v_n)]
    A.add(sweep([(0.125 * sin(a), yc - 0.002, zc + 0.145 * cos(a)) for a in c_ang], 0.0035, 6), "#e0b844")
    A.add(cyl(0.017, 0.017, 0.007, 12), "#e0b844", M(0, yc + 0.018, zc + 0.143, pi / 2 - 0.08, 0, 0, 0.9, 1.0, 1.25))
    A.add(sphere(0.009, 8, 6), "#c8262a", M(0, yc + 0.018, zc + 0.147, 0, 0, 0, 1.0, 1.0, 0.45))
    # Curved glossy black peak visor hugging brow
    v_secs = []
    for a in c_ang:
        ca, sa = cos(a), sin(a)
        x0, z0 = 0.120 * sa, zc + 0.139 * ca
        y_base = yc - 0.014 - 0.012 * (a * a)
        reach = 0.048 * max(0.0, cos(a * 0.92)) ** 0.65
        v_secs.append([
            (x0 * 0.96, y_base - 0.003, z0 - 0.005),
            (x0 + 0.009 * sa, y_base - 0.014, z0 + reach),
            (x0 + 0.009 * sa, y_base - 0.007, z0 + reach),
            (x0 * 0.96, y_base + 0.004, z0 - 0.005),
        ])
    v_V, v_F = [], []
    for s in v_secs:
        v_V.extend(s)
    for k in range(v_n - 1):
        for i in range(4):
            i2 = (i + 1) % 4
            v_F.append((k * 4 + i, (k + 1) * 4 + i, (k + 1) * 4 + i2, k * 4 + i2))
    v_F.extend([(0, 3, 2, 1), ((v_n - 1) * 4, (v_n - 1) * 4 + 1, (v_n - 1) * 4 + 2, (v_n - 1) * 4 + 3)])
    A.add((v_V, v_F), "#1b1c1f")


@prop("hat_hard", "head", "hard hat (worker): clean smooth dome, front peak visor, subtle curved crown ridge")
def p_hard(A):
    t, zc = HEAD_TOP, HEAD_Z_REF - 0.004
    # Generous clearance dome centered on cranium Z so forehead/hair never pokes through
    A.add(sphere(0.144, 18, 10, y0=-0.05), "#f2c230", M(0, t - 0.086, zc, -0.06, 0, 0, 0.97, 0.98, 1.14))
    # Rolled lower rim bead around the shell
    A.add(cyl(0.146, 0.148, 0.014, 18), "#e0b020", M(0, t - 0.088, zc, -0.06, 0, 0, 0.98, 1.0, 1.15))
    # Curved construction front peak visor
    v_n = 11
    v_ang = [(-0.88 + 1.76 * k / (v_n - 1)) for k in range(v_n)]
    v_secs = []
    for a in v_ang:
        ca, sa = cos(a), sin(a)
        x0, z0 = 0.132 * sa, zc + 0.156 * ca
        y_base = t - 0.096 - 0.012 * (a * a)
        reach = 0.046 * max(0.0, cos(a * 0.92)) ** 0.7
        v_secs.append([
            (x0 * 0.96, y_base - 0.004, z0 - 0.006),
            (x0 + 0.009 * sa, y_base - 0.011, z0 + reach),
            (x0 + 0.009 * sa, y_base - 0.003, z0 + reach),
            (x0 * 0.96, y_base + 0.005, z0 - 0.006),
        ])
    v_V, v_F = [], []
    for s in v_secs:
        v_V.extend(s)
    for k in range(v_n - 1):
        for i in range(4):
            i2 = (i + 1) % 4
            v_F.append((k * 4 + i, (k + 1) * 4 + i, (k + 1) * 4 + i2, k * 4 + i2))
    v_F.extend([(0, 3, 2, 1), ((v_n - 1) * 4, (v_n - 1) * 4 + 1, (v_n - 1) * 4 + 2, (v_n - 1) * 4 + 3)])
    A.add((v_V, v_F), "#e8b824")
    # Subtle low-profile curved crown stiffening rib (hugs dome contour, no shark-fin plank)
    rib_pts = []
    yc0 = t - 0.086
    for k in range(9):
        phi = -0.95 + 1.90 * k / 8
        rx = 0.0
        ry = yc0 + 0.145 * 0.98 * cos(phi)
        rz = zc + 0.145 * 1.14 * sin(phi)
        rib_pts.append((rx, ry, rz))
    A.add(sweep(rib_pts, 0.010, 6), "#e5b522")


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
        """The áo dài panels follow the thighs (every figure carries the bones; only áo dài has panels on them)."""
        self.fk()
        ang, h = [], self.wr["hips"]
        for s in "LR":
            d = (h.inverted() @ self.wr["thigh_" + s]) @ Vector((0, -1, 0))  # (in the hips' frame: a roll turns them over)
            ang.append(atan2(d.z, -d.y))
        self.world_rot("flap_F", h @ E(-max(max(ang), 0) * 0.92 - 0.05))
        self.world_rot("flap_B", h @ E(max(-min(ang), 0) * 0.78 + 0.05))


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
    s.q["upperarm_L"] = E(arm0 + arm * c, 0, 0.095)  # + = back; arm0: swing biased back (hands stay by the chest)
    s.q["upperarm_R"] = E(arm0 - arm * c, 0, -0.095)
    s.q["forearm_L"] = E(-elbow - pump * arm * max(0, -c), 0, 0)  # pump: the elbow bends more as the arm comes forward
    s.q["forearm_R"] = E(-elbow - pump * arm * max(0, c), 0, 0)
    s.curl(0.24)
    return s


def stand(u, drop=0.008, sway=0.012, stoop=0.0, back=0.0, width=0.105):
    s = Pose()
    s.hip = Vector((0.015 + sway * sin(2 * pi * u), HIP - drop + 0.004 * sin(4 * pi * u), -back))
    s.q["hips"] = E(0, 0.03, -0.028 - 0.016 * sin(2 * pi * u))
    s.q["spine"] = E(0.015 + stoop + 0.012 * sin(4 * pi * u), -0.03, 0.028 + 0.016 * sin(2 * pi * u))
    s.q["head"] = E(-stoop * 0.7 + 0.03 * sin(4 * pi * u + 1), 0.3 * sin(2 * pi * u) * smooth(abs(sin(2 * pi * u)) * 2), 0)
    place_legs(s, {"L": (Vector((width, ANKLE, 0.032)), 0.0), "R": (Vector((-width, ANKLE, -0.024)), 0.0)})
    s.q["upperarm_L"] = E(0.02 + 0.032 * sin(2 * pi * u + 1), 0.04, 0.08 + 0.012 * sin(4 * pi * u))
    s.q["upperarm_R"] = E(-0.02 + 0.032 * sin(2 * pi * u - 1), -0.04, -0.085 - 0.012 * sin(4 * pi * u))
    s.q["forearm_L"] = E(-0.22 - 0.03 * sin(4 * pi * u), 0, 0)
    s.q["forearm_R"] = E(-0.26 - 0.03 * sin(4 * pi * u + 0.5), 0, 0)
    s.curl(0.22)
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
    s.q["head"] = E(-0.1 + 0.02 * sin(2 * w), 0.15 * sin(w), 0)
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
        s.arm(side, s.wp["thigh_" + side].lerp(s.wp["shin_" + side], 0.6) + Vector((sx * 0.07, 0.06, 0.0)), clamp=True)
    s.curl(0.35)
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
    grips = {side: Vector((CAR["wheel_c"][0] + sx * gx * cos(a), gy - sx * gx * sin(a) * 0.94, gz)) for side, sx in (("L", 1), ("R", -1))}
    seated(s, SEAT_HIP, CAR["recline"], feet, grips)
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
    s.q["spine"] = E(CAR["recline"] + 0.01 * sin(2 * w), 0, 0)
    place_legs(s, {"L": (Vector((fx, fy, fz - 0.05)), 0.0), "R": (Vector((-fx, fy, fz - 0.05)), 0.0)}, reach_margin=0.002)
    s.q["head"] = E(0.05, 0.4 * sin(w) * smooth(abs(sin(w)) * 2), 0)
    s.fk()
    for side, sx in (("L", 1), ("R", -1)):
        s.arm(side, s.wp["thigh_" + side].lerp(s.wp["shin_" + side], 0.55) + Vector((sx * 0.06, 0.07, 0.0)), clamp=True)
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
def hs_bevel(part, off=0.008, seg=2, min_angle=32):
    """Bevel sharp feature edges of a part with support-style bevels so edges catch crisp highlights."""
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
        bmesh.ops.bevel(bm, geom=edges, offset=off, segments=seg, profile=0.7, affect="EDGES", clamp_overlap=True)
    bm.verts.index_update()
    V2 = [tuple(v.co) for v in bm.verts]
    F2 = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V2, F2


def hs_subd(part, levels=1, support_w=0.012, min_angle=35):
    """School B Hard-Surface: add 2-segment profile=1.0 support loops on sharp edges, then evaluate Catmull-Clark
    Subdivision Surface in Blender (preserving crisp character creases and smooth curved panels)."""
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
    me = bpy.data.meshes.new("_HS_SubD")
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    ob = bpy.data.objects.new("_HS_SubD", me)
    bpy.context.scene.collection.objects.link(ob)
    try:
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


def wheel_parts(A, r, w, rim="alu", spokes=5, spoke_c="alu", thin=False, ring=False, wire_spokes=False, caliper="plastic_red"):
    """Hard-surface wheel at the origin, axle along x, touching y = -r: sculpted tyre profile with shoulder/tread,
    recessed alloy rim barrel & lip, hub + lug bolts, twin-arm spokes or wire spokes, brake disc rotor & caliper."""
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
        # Hub barrel, spoke flanges, axle nuts & brake rotor
        A.add(cyl(0.024, 0.024, w + 0.05, 16), "alu", M(0, 0, 0, 0, 0, pi / 2))
        for sx in (1, -1):
            A.add(cyl(0.036, 0.036, 0.008, 18), "chrome", M(sx * 0.022, 0, 0, 0, 0, pi / 2))
            A.add(cyl(0.012, 0.012, 0.016, 8), "steel", M(sx * (w / 2 + 0.032), 0, 0, 0, 0, pi / 2))
        A.add(cyl(0.075, 0.075, 0.004, 20), "steel", M(0.028, 0, 0, 0, 0, pi / 2))
        # 32 crossed wire spokes + brass spoke nipples
        nsp = max(spokes, 32)
        for k in range(nsp):
            a = 2 * pi * k / nsp
            sx = 1 if k % 2 == 0 else -1
            tang = a + (0.28 if (k // 2) % 2 == 0 else -0.28)
            p0 = (sx * 0.022, sin(a) * 0.032, cos(a) * 0.032)
            p1 = (0.0, sin(tang) * (r - w * 1.15), cos(tang) * (r - w * 1.15))
            A.add(sweep([p0, p1], 0.0022, 5), "chrome")
            A.add(cyl(0.004, 0.003, 0.012, 6), "alu", M(0.0, sin(tang) * (r - w * 1.25), cos(tang) * (r - w * 1.25), tang, 0, 0))
        return

    # Full tyre lathe profile (recessed bead -> sidewall -> chamfered shoulder -> grooved tread crown)
    n_seg = 24
    ri = r * (0.68 if wire_spokes else 0.62)
    hw = w * 0.5
    prof = [
        (ri, -hw * 0.78), (r * 0.84, -hw * 0.98), (r * 0.94, -hw), (r * 0.985, -hw * 0.86),
        (r, -hw * 0.42), (r * 0.985, -hw * 0.28), (r, -hw * 0.14),
        (r, hw * 0.14), (r * 0.985, hw * 0.28), (r, hw * 0.42),
        (r * 0.985, hw * 0.86), (r * 0.94, hw), (r * 0.84, hw * 0.98), (ri, hw * 0.78),
    ]
    A.add(lathe(prof, n_seg), "tyre", M(0, 0, 0, 0, 0, pi / 2))
    # Alloy or chrome rim outer lip + deep recessed rim barrel
    rim_mat = "chrome" if wire_spokes else rim
    rprof = [(ri * 0.86, -hw * 0.72), (ri * 1.03, -hw * 0.84), (ri * 1.03, -hw * 0.74),
             (ri * 0.88, -hw * 0.65), (ri * 0.88, hw * 0.65), (ri * 1.03, hw * 0.74),
             (ri * 1.03, hw * 0.84), (ri * 0.86, hw * 0.72)]
    A.add(lathe(rprof, n_seg), rim_mat, M(0, 0, 0, 0, 0, pi / 2))
    if wire_spokes:
        A.add(cyl(r * 0.20, r * 0.20, w * 0.92, 16), "alu", M(0, 0, 0, 0, 0, pi / 2))
        for sx in (1, -1):
            A.add(cyl(r * 0.26, r * 0.26, 0.008, 18), "chrome", M(sx * hw * 0.64, 0, 0, 0, 0, pi / 2))
        A.add(cyl(r * 0.44, r * 0.44, 0.012, 18), "steel", M(hw * 0.74, 0, 0, 0, 0, pi / 2))
        A.add(box(0.042, r * 0.26, r * 0.15), caliper, M(hw * 0.74, r * 0.34, r * 0.17), bev=0.007)
        nsp = max(spokes, 20)
        for k in range(nsp):
            a = 2 * pi * k / nsp
            sx = 1 if k % 2 == 0 else -1
            tang = a + (0.26 if (k // 2) % 2 == 0 else -0.26)
            p0 = (sx * hw * 0.62, sin(a) * r * 0.22, cos(a) * r * 0.22)
            p1 = (0.0, sin(tang) * ri * 0.88, cos(tang) * ri * 0.88)
            A.add(sweep([p0, p1], 0.0028, 4), "chrome")
        return
    # Center hubcap + brake rotor + lug bolts
    A.add(cyl(r * 0.19, r * 0.21, w * 0.82, 14), "steel_dark", M(0, 0, 0, 0, 0, pi / 2))
    A.add(cyl(r * 0.13, r * 0.13, w * 0.92, 12), "chrome", M(0, 0, 0, 0, 0, pi / 2))
    A.add(cyl(r * 0.46, r * 0.46, 0.014, 18), "steel", M(0, 0, 0, 0, 0, pi / 2))
    A.add(box(0.045, r * 0.28, r * 0.16), caliper, M(0, r * 0.34, r * 0.18), bev=0.008)
    for k in range(spokes):
        a = 2 * pi * k / spokes
        # Y-split twin spoke arms on outer & inner face
        for off_a in (-0.12, 0.12):
            for sx in (1, -1):
                p0 = (sx * hw * 0.56, sin(a) * r * 0.16, cos(a) * r * 0.16)
                p1 = (sx * hw * 0.66, sin(a + off_a) * ri * 0.94, cos(a + off_a) * ri * 0.94)
                A.add(sweep([p0, p1], r * (0.032 if thin else 0.055), 5), spoke_c)
        # Lug bolt on outer hub
        la = a + pi / spokes
        A.add(cyl(r * 0.025, r * 0.025, 0.025, 6), "chrome", M(hw * 0.65, sin(la) * r * 0.1, cos(la) * r * 0.1, 0, 0, pi / 2))


VEHICLES = []


def vehicle(vid, note, paint, kind, clip_name):
    def deco(fn):
        VEHICLES.append((vid, fn, dict(note=note, paint=paint, kind=kind, clip=clip_name)))
        return fn
    return deco


class VB:
    """Collects a vehicle: named mesh parts (Asset), pivots (wheels, steering, crank/pedals) and anchors (seats)."""
    def __init__(self, vid):
        self.vid, self.parts, self.wheels, self.anchors, self.steer, self.steering, self.crank = vid, {}, [], {}, None, None, None

    def part(self, name, ground=False):
        if name not in self.parts:
            self.parts[name] = Asset(f"{self.vid}_{name}", self.vid, ground=ground, pbr=True)
        return self.parts[name]

    def wheel(self, name, pos, r, w, steer=False, under=None, **kw):
        A = Asset(f"{self.vid}_{name}", self.vid, ground=False, pbr=True)
        wheel_parts(A, r, w, **kw)
        self.wheels.append(dict(name=name, pos=pos, r=r, steer=steer, asset=A, under=under))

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
        if self.steer:
            self.steer["pos"] = tuple(c * k for c in self.steer["pos"])


def bike_common(B, rw, wb_f, wb_r, tw, pegs=True, mirrors=True, grip_mat="rubber", **wk):
    S = BIKE0["seat"]
    head_pt = (0, 0.95, wb_f - 0.27)
    rake = atan2(head_pt[2] - wb_f, head_pt[1] - rw)  # negative: the axis leans back
    B.steer = dict(pos=(0, rw, wb_f), rake=rake)
    wk = {"spokes": 5, **wk}
    B.wheel("wheel_f", (0, rw, wb_f), rw, tw, under="steer", **wk)
    B.wheel("wheel_r", (0, rw, wb_r), rw, tw * 1.1, **wk)
    B.anchors["seat"] = (S[0], S[1], S[2])
    B.anchors["seat2"] = (0, S[1], S[2] - 0.42)
    fx, fz = BIKE0["foot"]
    for sx in (1, -1) if pegs else ():  # passenger pegs with rubber sleeves under seat2's feet
        B.part("body", ground=True).add(cyl(0.012, 0.012, 0.06, 8), "steel", M(sx * (fx - 0.02), BIKE0["foot_y"] - 0.02, S[2] - 0.42 + fz, 0, 0, pi / 2))
        B.part("body", ground=True).add(cyl(0.02, 0.02, 0.10, 10), "rubber", M(sx * (fx + 0.03), BIKE0["foot_y"] - 0.02, S[2] - 0.42 + fz, 0, 0, pi / 2))
    # handlebar on the steering pivot: grips where the ride clip puts the hands
    st = B.part("steer")
    gx, gy, gz = BIKE0["grip"]
    st.add(sweep([(-gx - 0.02, gy, gz + 0.01), (-gx * 0.45, gy + 0.01, gz + 0.03), (0, gy - 0.01, gz + 0.04),
                  (gx * 0.45, gy + 0.01, gz + 0.03), (gx + 0.02, gy, gz + 0.01)], 0.015, 10), "chrome")
    for sx in (1, -1):
        # Grip + bar end weight + brake lever + optional rear-view mirror stalk/housing
        st.add(cyl(0.024, 0.024, 0.115, 12), grip_mat, M(sx * gx, gy, gz + 0.01, 0, 0, pi / 2))
        st.add(cyl(0.022, 0.022, 0.02, 10), "chrome", M(sx * (gx + 0.065), gy, gz + 0.01, 0, 0, pi / 2))
        st.add(sweep([(sx * (gx - 0.05), gy - 0.01, gz + 0.045), (sx * (gx + 0.03), gy - 0.01, gz + 0.065)], 0.007, 6), "alu")
        if mirrors:
            st.add(sweep([(sx * (gx - 0.05), gy + 0.03, gz + 0.015), (sx * (gx - 0.01), gy + 0.14, gz + 0.025), (sx * (gx + 0.05), gy + 0.20, gz + 0.035)], 0.006, 6), "chrome")
            st.add(hs_bevel(box(0.095, 0.062, 0.028), 0.008, 2), "plastic_black", M(sx * (gx + 0.06), gy + 0.21, gz + 0.035, 0, -sx * 0.25, -sx * 0.12))
            st.add(box(0.082, 0.048, 0.005), "chrome", M(sx * (gx + 0.06), gy + 0.21, gz + 0.020, 0, -sx * 0.25, -sx * 0.12))
    # Telescopic front fork tubes + triple-clamp + axle clamp + brake caliper
    for sx in (1, -1):
        st.add(sweep([(sx * 0.072, rw, wb_f), (sx * 0.072, (rw + gy) * 0.55, (wb_f + gz) * 0.5 + 0.03)], 0.026, 12), "alu")
        st.add(sweep([(sx * 0.072, (rw + gy) * 0.55, (wb_f + gz) * 0.5 + 0.03), (sx * 0.072, gy - 0.06, gz + 0.12)], 0.020, 12), "chrome")
    st.add(hs_bevel(box(0.18, 0.035, 0.07), 0.006, 2), "steel_dark", M(0, (rw + gy) * 0.55, (wb_f + gz) * 0.5 + 0.03, rake, 0, 0))
    return st


@vehicle("scooter", "xe tay ga (scooter Vision/SH), drivable: Vision/SH SubD V-apron, LED DRL & windshield cowl, 6-spoke wheels, steering pivot (raked) with front wheel; paint A = body", "#c8d4dc", "bike", "ride")
def v_scooter(B):
    rw, wf, wr = 0.22, 0.47, -0.52
    S = BIKE0["seat"]
    st = bike_common(B, rw, wf, wr, 0.11, spokes=6, thin=True, caliper="plastic_red")
    b = B.part("body", ground=True)
    fy = BIKE0["foot_y"]
    # Sculpted SubD front V-apron fairing (Vision/SH silhouette curving smoothly from cowl to belly pan)
    apron = loft([
        rsec(0.25, fy - 0.16, fy - 0.04, 0.30, 0.06),
        rsec(0.39, fy - 0.04, fy + 0.18, 0.38, 0.10),
        rsec(0.43, fy + 0.18, fy + 0.48, 0.45, 0.11),
        rsec(0.35, fy + 0.46, fy + 0.58, 0.39, 0.08),
    ])
    b.add(hs_subd(apron, levels=1, support_w=0.012), "paint", tint=1)
    # Recessed front V-grille + LED headlamp bezel + DRL eyebrow strips + chrome SH tie-bar + amber blinkers
    b.add(hs_bevel(box(0.22, 0.16, 0.04), 0.008, 2), "plastic_black", M(0, fy + 0.34, 0.465, -0.25))
    b.add(hs_bevel(box(0.15, 0.105, 0.03), 0.006, 2), "glass_lamp", M(0, fy + 0.33, 0.475, -0.25))
    b.add(box(0.068, 0.022, 0.016), "chrome", M(0, fy + 0.47, 0.43, -0.22))
    for sx in (1, -1):
        b.add(sweep([(sx * 0.06, fy + 0.43, 0.445), (sx * 0.145, fy + 0.47, 0.41)], 0.009, 6), "glass_lamp")
        b.add(hs_bevel(box(0.055, 0.085, 0.03), 0.006, 2), "lens_amber", M(sx * 0.145, fy + 0.34, 0.435, -0.22, sx * 0.28))
    # Stepped floorboard + non-slip rubber mat + inner leg shield + glovebox trim + utility hook
    b.add(hs_bevel(box(0.37, 0.055, 0.44), 0.015, 2), "plastic_black", M(0, fy - 0.028, 0.10))
    for k in range(4):
        b.add(box(0.28, 0.01, 0.035), "rubber", M(0, fy + 0.002, -0.02 + k * 0.08))
    b.add(hs_subd(loft([rsec(0.26, fy - 0.19, fy - 0.06, -0.14, 0.05), rsec(0.30, fy - 0.19, fy - 0.04, 0.32, 0.06)]), 1, 0.012), "paint", tint=1)
    b.add(hs_bevel(box(0.34, 0.46, 0.06), 0.015, 2), "plastic_black", M(0, fy + 0.24, 0.32, -0.28))
    b.add(hs_bevel(box(0.26, 0.12, 0.02), 0.004, 1), "steel_dark", M(0, fy + 0.31, 0.295, -0.28))
    b.add(cyl(0.009, 0.009, 0.03, 6), "chrome", M(0, fy + 0.36, 0.275, 0.4))
    # Sculpted rear side cowls (SubD loft) + contoured dual-level saddle
    rear_cowl = loft([
        rsec(0.32, S[1] - 0.28, S[1] - 0.06, 0.04, 0.08),
        rsec(0.42, S[1] - 0.26, S[1] - 0.04, -0.22, 0.12),
        rsec(0.40, S[1] - 0.24, S[1] - 0.04, -0.50, 0.11),
        rsec(0.22, S[1] - 0.20, S[1] - 0.06, wr - 0.22, 0.06),
    ])
    b.add(hs_subd(rear_cowl, levels=1, support_w=0.014), "paint", tint=1)
    b.add(hs_subd(loft([rsec(0.26, S[1] - 0.07, S[1], S[2] + 0.16, 0.05),
                        rsec(0.30, S[1] - 0.07, S[1], S[2] - 0.14, 0.06),
                        rsec(0.26, S[1] - 0.06, S[1] + 0.03, S[2] - 0.46, 0.05)]), 1, 0.012), "vinyl")
    # Aluminium pillion grab rail + recessed tail lamp + rear fender + plate
    b.add(sweep([(-0.12, S[1] - 0.02, S[2] - 0.46), (-0.13, S[1] + 0.02, wr - 0.18), (0.13, S[1] + 0.02, wr - 0.18), (0.12, S[1] - 0.02, S[2] - 0.46)], 0.014, 8), "alu")
    b.add(hs_bevel(box(0.16, 0.065, 0.045), 0.008, 2), "lens_red", M(0, S[1] - 0.13, wr - 0.22, -0.15))
    for sx in (1, -1):
        b.add(box(0.04, 0.05, 0.035), "lens_amber", M(sx * 0.11, S[1] - 0.13, wr - 0.21, -0.15, sx * 0.2))
    b.add(hs_bevel(box(0.16, 0.18, 0.025), 0.005, 2), "plastic_black", M(0, rw + 0.14, wr - 0.22, 0.28))
    b.add(box(0.13, 0.10, 0.012), "#f4f1e8", M(0, rw + 0.14, wr - 0.235, 0.28))
    # Rear CVT transmission housing, coil shock absorber, muffler + chrome heat shield, center stand
    b.add(hs_bevel(box(0.11, 0.14, 0.42), 0.02, 2), "alu", M(0.11, rw + 0.02, (wr + 0.0) * 0.5))
    b.add(cyl(0.026, 0.026, 0.28, 10), "steel_dark", M(0.12, rw + 0.16, wr + 0.06, -0.25))
    b.add(cyl(0.044, 0.044, 0.44, 14), "steel_dark", M(-0.15, rw + 0.03, wr + 0.04, pi / 2 - 0.15))
    b.add(hs_bevel(box(0.025, 0.065, 0.32), 0.008, 2), "chrome", M(-0.185, rw + 0.04, wr + 0.04, -0.15))
    b.add(sweep([(-0.08, 0.02, -0.16), (-0.08, 0.18, -0.08)], 0.010, 6), "steel_dark")
    # Steering handlebar cowl, PBR windshield visor (steer_glass), front sculpted fender
    gx, gy, gz = BIKE0["grip"]
    cowl = loft([rsec(0.24, gy - 0.04, gy + 0.06, gz - 0.02, 0.04), rsec(0.42, gy - 0.03, gy + 0.07, gz + 0.04, 0.05),
                 rsec(0.22, gy - 0.03, gy + 0.05, gz + 0.12, 0.04)])
    st.add(hs_subd(cowl, 1, 0.008), "paint", tint=1)
    st.add(hs_bevel(box(0.14, 0.05, 0.02), 0.004, 1), "plastic_black", M(0, gy + 0.04, gz + 0.03, -0.65))
    sg = B.part("steer_glass")
    sg.add(hs_bevel(box(0.22, 0.15, 0.018), 0.005, 2), "glass", M(0, gy + 0.11, gz + 0.075, -0.48))
    # Front sculpted fender arched cleanly +4.5 cm clear above front tire circumference (r_tire = rw = 0.22)
    f_secs = []
    for k in range(7):
        a = 0.35 + 2.05 * k / 6  # rear-of-fork -> crown -> front lip
        sa, ca = sin(a), cos(a)
        w_f = 0.13 + 0.05 * sin(a * 0.85)
        r_in, r_out = rw + 0.045, rw + 0.078
        f_secs.append([
            (-w_f * 0.48, rw + sa * r_in, wf + ca * r_in),
            (-w_f * 0.36, rw + sa * r_out, wf + ca * r_out),
            (w_f * 0.36, rw + sa * r_out, wf + ca * r_out),
            (w_f * 0.48, rw + sa * r_in, wf + ca * r_in),
        ])
    st.add(hs_subd(loft(f_secs), 1, 0.006), "paint", tint=1)


@vehicle("underbone", "xe số (underbone Wave/Dream), drivable: step-through leg shield & fairings, wire-spoked wheels, engine/exhaust, steering pivot; paint A = body", "#b23a3a", "bike", "ride")
def v_underbone(B):
    rw, wf, wr = 0.25, 0.49, -0.52
    S = BIKE0["seat"]
    st = bike_common(B, rw, wf, wr, 0.08, wire_spokes=True, spokes=20, caliper="steel_dark")
    b = B.part("body", ground=True)
    fy = BIKE0["foot_y"]
    fx, fz = BIKE0["foot"]
    # Sculpted step-through backbone + twin-wing Wave/Dream leg shields + center apron insert
    b.add(sweep([(0, 0.86, wf - 0.26), (0, 0.55, 0.18), (0, 0.40, -0.02), (0, 0.54, S[2] - 0.2), (0, S[1] - 0.06, wr + 0.06)], 0.040, 12), "paint", tint=1)
    shield = loft([rsec(0.24, 0.42, 0.52, 0.24, 0.05), rsec(0.36, 0.48, 0.68, 0.30, 0.07), rsec(0.28, 0.68, 0.82, 0.26, 0.05)])
    b.add(hs_subd(shield, 1, 0.01), "paint", tint=1)
    b.add(hs_bevel(box(0.11, 0.30, 0.03), 0.006, 2), "plastic_black", M(0, 0.60, 0.31, -0.15))
    b.add(box(0.06, 0.02, 0.012), "chrome", M(0, 0.72, 0.325, -0.15))
    rear_cowl = loft([rsec(0.20, S[1] - 0.18, S[1] - 0.05, 0.0, 0.05), rsec(0.31, S[1] - 0.18, S[1] - 0.04, S[2] - 0.22, 0.07),
                      rsec(0.20, S[1] - 0.14, S[1] - 0.04, wr - 0.14, 0.04)])
    b.add(hs_subd(rear_cowl, 1, 0.01), "paint", tint=1)
    # Detailed air-cooled engine crankcase + finned cylinder head + kickstarter + full chain guard
    b.add(hs_bevel(box(0.22, 0.16, 0.26), 0.02, 2), "alu", M(0, 0.28, S[2] + fz - 0.12))
    for k in range(4):
        b.add(box(0.14, 0.012, 0.14), "steel_dark", M(0, 0.35 + k * 0.024, S[2] + fz + 0.02, 0.3))
    b.add(sweep([(-0.11, 0.29, S[2] + fz - 0.12), (-0.13, 0.35, S[2] + fz - 0.20)], 0.008, 6), "chrome")
    b.add(hs_bevel(box(0.05, 0.11, 0.46), 0.01, 2), "steel_dark", M(0.10, rw + 0.02, (wr + S[2] + fz - 0.1) * 0.5))
    # Rear swingarm + twin coil shocks + swept chrome exhaust pipe
    for sx in (1, -1):
        b.add(sweep([(sx * 0.08, rw, wr), (sx * 0.08, 0.32, S[2] + fz - 0.14)], 0.016, 8), "steel_dark")
        b.add(cyl(0.024, 0.024, 0.28, 10), "chrome", M(sx * 0.11, rw + 0.16, wr + 0.08, -0.35))
        b.add(cyl(0.012, 0.012, 0.07, 8), "steel", M(sx * (fx - 0.03), fy - 0.02, S[2] + fz, 0, 0, pi / 2))
        b.add(cyl(0.021, 0.021, 0.10, 10), "rubber", M(sx * (fx + 0.03), fy - 0.02, S[2] + fz, 0, 0, pi / 2))
    b.add(sweep([(-0.08, 0.30, S[2] + fz + 0.04), (-0.14, 0.20, 0.0), (-0.14, 0.22, wr - 0.08)], 0.018, 10), "chrome")
    b.add(cyl(0.036, 0.032, 0.42, 14), "chrome", M(-0.145, 0.26, wr - 0.02, pi / 2 - 0.12))
    # Contoured vinyl seat + chrome grab rail + taillight + rear blinkers + fender + plate
    b.add(hs_subd(loft([rsec(0.22, S[1] - 0.06, S[1], S[2] + 0.14, 0.04), rsec(0.26, S[1] - 0.06, S[1], S[2] - 0.16, 0.05),
                        rsec(0.22, S[1] - 0.05, S[1] + 0.02, S[2] - 0.42, 0.04)]), 1, 0.01), "vinyl")
    b.add(sweep([(-0.12, S[1] + 0.01, S[2] - 0.42), (-0.12, S[1] + 0.02, S[2] - 0.68), (0.12, S[1] + 0.02, S[2] - 0.68), (0.12, S[1] + 0.01, S[2] - 0.42)], 0.011, 8), "chrome")
    b.add(hs_bevel(box(0.13, 0.06, 0.04), 0.008, 2), "lens_red", M(0, S[1] - 0.10, wr - 0.16, -0.15))
    for sx in (1, -1):
        b.add(box(0.04, 0.045, 0.035), "lens_amber", M(sx * 0.095, S[1] - 0.10, wr - 0.155, -0.15, sx * 0.2))
    b.add(hs_bevel(box(0.14, 0.16, 0.02), 0.005, 2), "plastic_black", M(0, rw + 0.15, wr - 0.18, 0.3))
    b.add(box(0.12, 0.08, 0.012), "#f4f1e8", M(0, rw + 0.15, wr - 0.192, 0.3))
    # Handlebar cowl, recessed headlamp, front fender
    gx, gy, gz = BIKE0["grip"]
    st.add(hs_subd(loft([rsec(0.20, gy - 0.03, gy + 0.06, gz, 0.04), rsec(0.26, gy - 0.03, gy + 0.06, gz + 0.07, 0.04),
                         rsec(0.18, gy - 0.02, gy + 0.04, gz + 0.14, 0.03)]), 1, 0.008), "paint", tint=1)
    st.add(hs_bevel(box(0.14, 0.085, 0.03), 0.006, 2), "glass_lamp", M(0, gy + 0.01, gz + 0.145, -0.15))
    for sx in (1, -1):
        st.add(box(0.04, 0.055, 0.025), "lens_amber", M(sx * 0.095, gy + 0.01, gz + 0.135, -0.15, sx * 0.25))
    u_secs = []
    for k in range(7):
        a = 0.40 + 2.05 * k / 6
        sa, ca = sin(a), cos(a)
        w_f = 0.12 + 0.035 * sin(a * 0.85)
        r_in, r_out = rw + 0.045, rw + 0.075
        u_secs.append([
            (-w_f * 0.48, rw + sa * r_in, wf + ca * r_in),
            (-w_f * 0.36, rw + sa * r_out, wf + ca * r_out),
            (w_f * 0.36, rw + sa * r_out, wf + ca * r_out),
            (w_f * 0.48, rw + sa * r_in, wf + ca * r_in),
        ])
    st.add(hs_subd(loft(u_secs), 1, 0.006), "paint", tint=1)


@vehicle("bicycle", "xe đạp Phượng Hoàng (VN mini/step-through bicycle with rattan basket, rear rack, chain guard & dynamo lamp), tubular frame & 24-spoke wheels; paint A = frame", "#2f6a58", "bike", "ride")
def v_bicycle(B):
    rw, wf, wr = 0.3, 0.5, -0.5
    S = BIKE0["seat"]
    st = bike_common(B, rw, wf, wr, 0.03, pegs=False, mirrors=False, grip_mat="#5a351e", ring=True, spokes=24)
    B.anchors.pop("seat2", None)
    b = B.part("body", ground=True)
    fy = BIKE0["foot_y"]
    fx, fz = BIKE0["foot"]
    head, bb, top = (0, 0.84, wf - 0.24), (0, 0.27, S[2] + fz - 0.12), (0, S[1] - 0.1, S[2] + 0.04)
    # Phượng Hoàng / VN mini twin-tube step-through frame + head tube + bottom bracket shell + stays
    for p, q, rad in (((0, 0.72, wf - 0.23), (0, 0.56, S[2] + fz - 0.04), 0.018),
                      ((0, 0.83, wf - 0.24), (0, 0.68, S[2] + 0.02), 0.015),
                      ((0, 0.56, S[2] + fz - 0.04), bb, 0.020),
                      (bb, top, 0.018),
                      ((0, 0.70, wf - 0.22), (0, 0.87, wf - 0.25), 0.024)):
        b.add(sweep([p, q], rad, 12), "paint", tint=1)
    b.add(cyl(0.024, 0.024, 0.08, 12), "paint", M(bb[0], bb[1], bb[2], 0, 0, pi / 2), tint=1)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.045, bb[1], bb[2]), (sx * 0.055, rw, wr)], 0.012, 10), "paint", tint=1)
        b.add(sweep([(sx * 0.028, top[1] + 0.02, top[2] - 0.02), (sx * 0.055, rw, wr)], 0.010, 10), "paint", tint=1)
    # Seat post + contoured sprung leather saddle
    b.add(cyl(0.014, 0.014, 0.11, 10), "chrome", M(0, S[1] - 0.06, S[2] + 0.02))
    saddle = loft([rsec(0.06, S[1] - 0.04, S[1], S[2] + 0.12, 0.02), rsec(0.11, S[1] - 0.04, S[1], S[2] + 0.02, 0.03),
                   rsec(0.16, S[1] - 0.04, S[1], S[2] - 0.11, 0.03)])
    b.add(hs_subd(saddle, 1, 0.008), "vinyl")
    # Rotating crankset + opposing crank arms + counter-rotating horizontal pedal pivots
    dy0, dz0 = (fy - 0.02) - bb[1], (S[2] + fz) - bb[2]
    arm_r = sqrt(dy0 * dy0 + dz0 * dz0)
    crank_a = Asset(f"{B.vid}_crank", B.vid, ground=False, pbr=True)
    crank_a.add(cyl(0.072, 0.072, 0.012, 20), "alu", M(0.058, 0, 0, 0, 0, pi / 2))
    crank_a.add(cyl(0.016, 0.016, 2 * fx + 0.02, 10), "steel", M(0, 0, 0, 0, 0, pi / 2))
    crank_a.add(sweep([(fx, 0, 0), (fx, dy0, dz0)], 0.011, 8), "alu")
    crank_a.add(sweep([(-fx, 0, 0), (-fx, -dy0, -dz0)], 0.011, 8), "alu")
    ped_l = Asset(f"{B.vid}_pedal_L", B.vid, ground=False, pbr=True)
    ped_l.add(hs_bevel(box(0.088, 0.022, 0.095), 0.004, 1), "rubber", M(0.015, 0, 0))
    ped_l.add(cyl(0.006, 0.006, 0.036, 6), "steel", M(-0.012, 0, 0, 0, 0, pi / 2))
    ped_r = Asset(f"{B.vid}_pedal_R", B.vid, ground=False, pbr=True)
    ped_r.add(hs_bevel(box(0.088, 0.022, 0.095), 0.004, 1), "rubber", M(-0.015, 0, 0))
    ped_r.add(cyl(0.006, 0.006, 0.036, 6), "steel", M(0.012, 0, 0, 0, 0, pi / 2))
    B.set_crank(bb, arm_r, {"L": (fx + 0.02, dy0, dz0), "R": (-(fx + 0.02), -dy0, -dz0)}, crank_a, ped_l, ped_r)
    b.add(cyl(0.032, 0.032, 0.016, 14), "steel", M(0.058, rw, wr, 0, 0, pi / 2))
    b.add(sweep([(0.064, bb[1] + 0.065, bb[2]), (0.064, rw + 0.028, wr)], 0.005, 6), "steel_dark")
    b.add(sweep([(0.064, bb[1] - 0.065, bb[2]), (0.064, rw - 0.028, wr)], 0.005, 6), "steel_dark")
    b.add(hs_bevel(box(0.035, 0.14, 0.44), 0.010, 2), "paint", M(0.066, (bb[1] + rw) * 0.5, (bb[2] + wr) * 0.5), tint=1)
    b.add(sweep([(0.05, rw, wr), (0.09, 0.02, wr + 0.08)], 0.008, 6), "steel_dark")
    # Chrome rear carrier rack + spring clamp + rear reflector
    for sx in (1, -1):
        b.add(sweep([(sx * 0.085, rw * 2 + 0.06, wr - 0.14), (sx * 0.085, rw * 2 + 0.06, wr + 0.18)], 0.007, 6), "chrome")
        b.add(sweep([(sx * 0.085, rw * 2 + 0.05, wr + 0.16), (sx * 0.058, rw, wr)], 0.006, 6), "chrome")
        b.add(sweep([(sx * 0.085, rw * 2 + 0.05, wr - 0.12), (sx * 0.058, rw, wr)], 0.006, 6), "chrome")
    for z in (-0.12, 0.0, 0.12):
        b.add(box(0.17, 0.008, 0.016), "chrome", M(0, rw * 2 + 0.06, wr + z))
    b.add(box(0.13, 0.012, 0.16), "steel_dark", M(0, rw * 2 + 0.072, wr + 0.02))
    b.add(box(0.045, 0.035, 0.018), "lens_red", M(0, rw * 2 + 0.05, wr - 0.15))
    # Paired cognac leather rear pannier saddlebags + brass clasps + rolled slate-blue canvas bedroll
    for sx in (-1, 1):
        b.add(hs_bevel(box(0.095, 0.23, 0.27), 0.014, 2), "#8b4a26", M(sx * 0.14, rw + 0.16, wr - 0.02))
        b.add(hs_bevel(box(0.102, 0.055, 0.275), 0.008, 2), "#6e371a", M(sx * 0.14, rw + 0.26, wr - 0.02, 0, 0, sx * 0.06))
        for bz in (-0.075, 0.055):
            b.add(box(0.014, 0.16, 0.024), "#3e2010", M(sx * 0.188, rw + 0.19, wr - 0.02 + bz))
            b.add(box(0.016, 0.022, 0.026), "#d4a842", M(sx * 0.190, rw + 0.12, wr - 0.02 + bz))
    b.add(cyl(0.068, 0.068, 0.28, 12), "#3c5a78", M(0, rw * 2 + 0.135, wr + 0.02, 0, 0, pi / 2))
    for lx in (-0.08, 0.08):
        b.add(cyl(0.071, 0.071, 0.016, 12), "#3e2010", M(lx, rw * 2 + 0.135, wr + 0.02, 0, 0, pi / 2))
    # Curved mudguards (arcs over front and rear wheels) + fender stays + brake calipers
    for cz, a0, a1, par in ((wr, 0.35, 2.65, b), (wf, 0.45, 2.55, st)):
        pts = [(0, rw + sin(a0 + (a1 - a0) * k / 14) * (rw + 0.032), cz + cos(a0 + (a1 - a0) * k / 14) * (rw + 0.032)) for k in range(15)]
        par.add(sweep(pts, 0.022, 10, scale_y=0.25), "paint", tint=1)
        for sx in (1, -1):
            par.add(sweep([(sx * 0.04, rw, cz), (sx * 0.024, rw + sin(1.6) * (rw + 0.032), cz + cos(1.6) * (rw + 0.032))], 0.004, 5), "chrome")
            par.add(hs_bevel(box(0.018, 0.048, 0.022), 0.004, 1), "alu", M(sx * 0.032, rw * 2 - 0.02, cz + (0.14 if par is b else -0.14)))
    # Multi-cog rear cassette + rear derailleur + saddle springs + handlebar bell
    for ci, (cr, cx) in enumerate(((0.042, 0.044), (0.035, 0.052), (0.028, 0.060), (0.022, 0.068))):
        b.add(cyl(cr, cr, 0.004, 14), "steel", M(cx, rw, wr, 0, 0, pi / 2))
    b.add(hs_bevel(box(0.024, 0.07, 0.036), 0.005, 1), "steel_dark", M(0.064, rw - 0.05, wr + 0.02))
    for sx in (1, -1):
        b.add(cyl(0.016, 0.016, 0.045, 10), "chrome", M(sx * 0.048, S[1] - 0.045, S[2] - 0.07))
    # Woven rattan front basket with wildflower bouquet, chrome-rimmed bullet dynamo headlamp & bell
    gx, gy, gz = BIKE0["grip"]
    st.add(cyl(0.022, 0.020, 0.020, 12), "chrome", M(0.11, gy + 0.03, gz + 0.01))
    bsk = loft([rsec(0.24, gy - 0.25, gy - 0.08, gz + 0.12, 0.03), rsec(0.32, gy - 0.25, gy - 0.06, gz + 0.28, 0.04)])
    st.add(hs_subd(bsk, 2, 0.008), "rattan")
    st.add(hs_bevel(box(0.31, 0.025, 0.22), 0.006, 2), "wood_dark", M(0, gy - 0.055, gz + 0.20))
    for fx, fz, fcol in ((-0.07, 0.18, "#f8c630"), (0.01, 0.22, "#ee5b3c"), (0.07, 0.17, "#fff9ea"), (-0.02, 0.15, "#f8c630")):
        st.add(cyl(0.006, 0.005, 0.08, 5), "#558b3c", M(fx, gy - 0.07, gz + fz, 0.25, 0, -fx * 1.4))
        st.add(sphere(0.024, 6, 4), fcol, M(fx * 1.1, gy - 0.035, gz + fz + 0.015))
    for sx in (1, -1):
        st.add(sweep([(sx * 0.08, rw, wf), (sx * 0.11, gy - 0.26, gz + 0.20)], 0.006, 6), "chrome")
        st.add(sweep([(sx * gx, gy, gz), (0, 0.84, wf - 0.24)], 0.004, 5), "plastic_black")
    bullet_prof = [(0.0, 0.0), (0.022, 0.004), (0.032, 0.024), (0.036, 0.058), (0.039, 0.072), (0.032, 0.074)]
    st.add(lathe(bullet_prof, 14), "chrome", M(0, gy - 0.29, gz + 0.28, pi / 2, 0, 0))
    st.add(cyl(0.031, 0.031, 0.010, 14), "glass_lamp", M(0, gy - 0.29, gz + 0.354, pi / 2, 0, 0))


def rsec(w, y0, y1, z, c=0.12):
    x = w / 2
    c = min(c, x * 0.9, (y1 - y0) * 0.45)
    return [(x, y0 + c, z), (x, y1 - c, z), (x - c, y1, z), (-x + c, y1, z), (-x, y1 - c, z), (-x, y0 + c, z), (-x + c, y0, z), (x - c, y0, z)]


def _car_body_with_wells(L, Wd, h0, body, rw, zf, zr):
    """Build a sculpted lower car body shell with real recessed wheel arches & dark wheel well cavities at zf, zr."""
    z = lambda f: -L / 2 + L * f  # noqa: E731
    y1 = h0 + body
    ar = rw + 0.065  # wheel arch outer radius
    # Build longitudinal stations from rear bumper to front bumper, wrapping around rear/front arches
    stations = [
        (-L * 0.50, Wd * 0.88, h0 + 0.12, y1 - 0.14),
        (-L * 0.47, Wd * 0.98, h0 + 0.02, y1 - 0.02),
        (zr - ar, Wd, h0, y1),
        (zr - ar * 0.65, Wd, rw + ar * 0.72, y1),
        (zr, Wd, rw + ar, y1 + 0.01),
        (zr + ar * 0.65, Wd, rw + ar * 0.72, y1 + 0.01),
        (zr + ar, Wd, h0, y1 + 0.02),
        (0.0, Wd, h0, y1 + 0.02),
        (zf - ar, Wd, h0, y1 + 0.01),
        (zf - ar * 0.65, Wd, rw + ar * 0.72, y1),
        (zf, Wd, rw + ar, y1),
        (zf + ar * 0.65, Wd, rw + ar * 0.72, y1 - 0.03),
        (zf + ar, Wd, h0, y1 - 0.05),
        (L * 0.47, Wd * 0.96, h0 + 0.04, y1 - 0.11),
        (L * 0.50, Wd * 0.86, h0 + 0.12, y1 - 0.18),
    ]
    secs = [rsec(w, ylo, yhi, zz, min(0.10, (yhi - ylo) * 0.35)) for zz, w, ylo, yhi in stations]
    return hs_subd(loft(secs), levels=1, support_w=0.018, min_angle=35)


def car_common(B, L, Wd, h0, body, ch, cab, rw, seat_z, seat2=True, suv=False):
    """Hard-surface drivable car (SubD + Support Loops + Weighted Normals): recessed wheel wells, recessed cabin
    glass & gaskets, A/B/C pillars, recessed lamps & grille, side mirrors, door handles, undercarriage, interior."""
    z = lambda f: -L / 2 + L * f  # noqa: E731
    y1 = h0 + body
    zf, zr = 0.33 * L, -0.31 * L
    b = B.part("body", ground=True)
    # Sculpted body shell with real wheel arches + recessed inner wheel-well housings
    b.add(_car_body_with_wells(L, Wd, h0, body, rw, zf, zr), "paint", tint=1)
    ar = rw + 0.068
    for wz in (zf, zr):
        for sx in (1, -1):
            # Dark wheel-well housing & flared arch lip
            b.add(cyl(ar, ar, 0.28, 16), "plastic_black", M(sx * (Wd * 0.5 - 0.14), rw, wz, 0, 0, pi / 2))
            if suv:
                # Flared black rugged wheel-arch cladding on SUV
                pts = [(sx * (Wd * 0.5 - 0.01), rw + sin(a) * ar, wz + cos(a) * ar) for a in [0.15 + 2.84 * k / 10 for k in range(11)]]
                b.add(sweep(pts, 0.032, 6), "plastic_black")
    # Recessed cabin glass + rubber window seals + SubD roof + A/B/C(/D) pillars
    r0, r1, r2, r3 = cab
    g = B.part("glass")
    g.add(loft([rsec(Wd * 0.87, y1 - 0.02, y1 + 0.04, z(r0), 0.04),
                rsec(Wd * 0.81, y1, y1 + ch - 0.02, z(r1), 0.04),
                rsec(Wd * 0.81, y1, y1 + ch - 0.02, z(r2), 0.04),
                rsec(Wd * 0.87, y1 - 0.02, y1 + 0.04, z(r3), 0.04)]), "glass")
    # Roof cap (SubD)
    roof = loft([rsec(Wd * 0.85, y1 + ch - 0.03, y1 + ch + 0.06, z(r1 - 0.01), 0.04),
                 rsec(Wd * 0.87, y1 + ch - 0.02, y1 + ch + 0.08, z((r1 + r2) * 0.5), 0.04),
                 rsec(Wd * 0.85, y1 + ch - 0.03, y1 + ch + 0.06, z(r2 + 0.01), 0.04)])
    b.add(hs_subd(roof, 1, 0.012), "paint", tint=1)
    # Angled A-pillars, vertical B-pillars, angled C-pillars (connecting body beltline to roof)
    for sx in (1, -1):
        b.add(sweep([(sx * Wd * 0.43, y1, z(r0)), (sx * Wd * 0.41, y1 + ch, z(r1))], 0.034, 8), "paint", tint=1)
        b.add(sweep([(sx * Wd * 0.425, y1, z((r1 + r2) * 0.5)), (sx * Wd * 0.41, y1 + ch, z((r1 + r2) * 0.5))], 0.038, 8), "plastic_black")
        b.add(sweep([(sx * Wd * 0.43, y1, z(r3)), (sx * Wd * 0.41, y1 + ch, z(r2))], 0.042, 8), "paint", tint=1)
        if suv:
            b.add(sweep([(sx * Wd * 0.425, y1, z((r2 + r3) * 0.5)), (sx * Wd * 0.41, y1 + ch, z(r2 - 0.06))], 0.034, 8), "plastic_black")
        # Side mirrors on stalks + door handles
        b.add(hs_bevel(box(0.07, 0.035, 0.05), 0.005, 1), "plastic_black", M(sx * (Wd * 0.46), y1 + 0.04, z(r0 + 0.05)))
        b.add(hs_bevel(box(0.15, 0.09, 0.11), 0.018, 2), "paint", M(sx * (Wd * 0.53), y1 + 0.06, z(r0 + 0.04)), tint=1)
        b.add(box(0.11, 0.06, 0.01), "chrome", M(sx * (Wd * 0.53), y1 + 0.06, z(r0 - 0.015)))
        for hz in (z(r1 + 0.12), z(r2 - 0.08)):
            b.add(hs_bevel(box(0.03, 0.026, 0.13), 0.005, 1), "chrome", M(sx * (Wd * 0.5 + 0.008), y1 - 0.10, hz))
    # Front fascia: recessed chrome grille + horizontal slats + recessed dual headlamps + fog lamps + bumper
    b.add(hs_bevel(box(Wd * 0.46, 0.16, 0.05), 0.01, 2), "plastic_black", M(0, y1 - 0.18, L / 2 - 0.01))
    for k in range(3):
        b.add(box(Wd * 0.42, 0.012, 0.018), "chrome", M(0, y1 - 0.22 + k * 0.04, L / 2 + 0.015))
    b.add(hs_bevel(box(Wd * 0.62, 0.12, 0.06), 0.015, 2), "plastic_black", M(0, h0 + 0.12, L / 2 - 0.01))
    for sx in (1, -1):
        b.add(hs_bevel(box(0.30, 0.11, 0.06), 0.015, 2), "chrome", M(sx * Wd * 0.34, y1 - 0.14, L / 2 - 0.03))
        b.add(hs_bevel(box(0.26, 0.09, 0.03), 0.008, 2), "glass_lamp", M(sx * Wd * 0.34, y1 - 0.14, L / 2 - 0.005))
        b.add(box(0.07, 0.07, 0.03), "lens_amber", M(sx * Wd * 0.44, y1 - 0.14, L / 2 - 0.015, 0, sx * 0.3))
        b.add(hs_bevel(box(0.30, 0.10, 0.05), 0.01, 2), "lens_red", M(sx * Wd * 0.34, y1 - 0.11, -L / 2 + 0.01))
        b.add(box(0.08, 0.04, 0.03), "lens_amber", M(sx * Wd * 0.41, y1 - 0.14, -L / 2 + 0.01))
    # Front/rear bumpers, license plates, wipers, undercarriage & exhaust tailpipe
    b.add(hs_bevel(box(Wd * 0.96, 0.14, 0.10), 0.025, 2), "plastic_black", M(0, h0 + 0.11, L / 2 - 0.02))
    b.add(hs_bevel(box(Wd * 0.96, 0.14, 0.10), 0.025, 2), "plastic_black", M(0, h0 + 0.13, -L / 2 + 0.02))
    b.add(box(0.48, 0.11, 0.02), "#f4f1e8", M(0, h0 + 0.13, L / 2 + 0.032))
    b.add(box(0.48, 0.11, 0.02), "#f4f1e8", M(0, h0 + 0.21, -L / 2 - 0.032))
    b.add(hs_bevel(box(Wd * 0.84, 0.06, L * 0.92), 0.01, 1), "steel_dark", M(0, h0 + 0.02, 0))
    b.add(cyl(0.028, 0.028, 0.18, 10), "chrome", M(-Wd * 0.28, h0 + 0.04, -L / 2 - 0.02, pi / 2, 0, 0))
    for sx in (-0.25, 0.25):
        b.add(box(0.42, 0.015, 0.015), "rubber", M(sx, y1 + 0.03, z(r0) + 0.02, 0, 0, 0.12))
    # Interior: contoured seats + headrests, dashboard binnacle, center console
    sx_d = Wd * 0.22
    sh = CAR["seat_h"]
    seats = [(sx_d, seat_z), (-sx_d, seat_z)] + ([(sx_d, seat_z - 0.85), (-sx_d, seat_z - 0.85)] if seat2 else [])
    for x, zz in seats:
        b.add(hs_bevel(box(0.46, 0.11, 0.46), 0.025, 2), "vinyl", M(x, h0 + sh - 0.05, zz - 0.04))
        b.add(hs_bevel(box(0.44, 0.56, 0.10), 0.025, 2), "vinyl", M(x, h0 + sh + 0.27, zz - 0.29, -0.12))
        b.add(hs_bevel(box(0.22, 0.16, 0.08), 0.02, 2), "vinyl", M(x, h0 + sh + 0.62, zz - 0.35, -0.12))
    gx, gy, gz = CAR["grip"]
    b.add(hs_bevel(box(Wd * 0.84, 0.22, 0.32), 0.03, 2), "plastic_black", M(0, h0 + sh + gy - 0.12, seat_z + gz + 0.26))
    b.add(hs_bevel(box(0.24, 0.18, 0.72), 0.02, 2), "plastic_black", M(0, h0 + sh - 0.02, seat_z - 0.1))
    B.anchors["seat"] = (sx_d, h0 + sh, seat_z)
    B.anchors["seat2"] = (-sx_d, h0 + sh, seat_z)
    head_top = h0 + sh + SEAT_HIP + (HEAD_TOP - HIP) * 1.06
    assert head_top + 0.03 < y1 + ch, f"{B.vid}: the driver's head ({head_top:.2f} m) does not fit under the roof ({y1 + ch:.2f} m)"
    sw = B.part("steering")
    sw.add(sweep([(0.15 * cos(t * pi / 6), 0.15 * sin(t * pi / 6), 0) for t in range(13)], 0.018, 10), "rubber")
    sw.add(cyl(0.038, 0.038, 0.06, 12), "plastic_black", M(0, 0, 0, pi / 2, 0, 0))
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.13, 0.026, 0.02), "alu", M(cos(t) * 0.075, sin(t) * 0.075, 0, 0, 0, t))
    wc = CAR["wheel_c"]
    B.steering = dict(pos=(sx_d + wc[0], h0 + sh + wc[1], seat_z + wc[2]), tilt=-0.35)
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (Wd / 2 - 0.13), rw, zf), rw, 0.22, steer=True, spokes=5)
        B.wheel("wheel_r" + nm, (sx * (Wd / 2 - 0.13), rw, zr), rw, 0.22, spokes=5)
    return b


@vehicle("sedan", "sedan, drivable: hard-surface SubD + wheel arches, 4 wheel pivots (front steer), steering-wheel pivot, recessed glass; paint A = body", "#d8dde2", "car", "drive")
def v_sedan(B):
    car_common(B, 4.3, 1.72, 0.22, 0.50, 0.66, (0.12, 0.24, 0.66, 0.76), 0.31, 0.12)


@vehicle("suv", "SUV, drivable: hard-surface SubD + flared wheel arches, roof rails, skid plates; paint A = body", "#2f4f6f", "car", "drive")
def v_suv(B):
    b = car_common(B, 4.6, 1.82, 0.30, 0.58, 0.72, (0.04, 0.1, 0.66, 0.77), 0.36, 0.15, suv=True)
    for sx in (1, -1):
        # Roof rails with mounting stanchions + side running boards
        b.add(sweep([(sx * 0.68, 1.64, -1.45), (sx * 0.68, 1.69, -1.35), (sx * 0.68, 1.69, 0.65), (sx * 0.68, 1.64, 0.75)], 0.022, 8), "alu")
        b.add(hs_bevel(box(0.14, 0.04, 1.6), 0.008, 1), "plastic_black", M(sx * 0.88, 0.28, 0.0))
    b.add(hs_bevel(box(1.1, 0.08, 0.08), 0.015, 2), "alu", M(0, 0.34, 2.27))
    b.add(hs_bevel(box(1.1, 0.08, 0.08), 0.015, 2), "alu", M(0, 0.35, -2.27))


@vehicle("bus", "city bus, drivable: open-window body shell, PBR glass windows, visible interior seats & handrails, wheelhouse arches; paint A = body", "#2f8f5b", "bus", "drive")
def v_bus(B):
    L, Wd, H, h0, rw = 10.5, 2.36, 2.95, 0.35, 0.5
    zf, zr = L * 0.33, -L * 0.3
    y_belt, y_roof = 1.32, 2.40
    b = B.part("body", ground=True)
    # Sculpted bus lower body skirt (h0..y_belt with wheel arches) + upper roof cap (y_roof..H) so PBR glass opens onto interior
    ar = rw + 0.085
    skirt_st = [
        (-L * 0.50, Wd * 0.94, h0 + 0.12, y_belt),
        (-L * 0.48, Wd, h0, y_belt),
        (zr - ar, Wd, h0, y_belt),
        (zr, Wd, min(y_belt - 0.08, rw + ar), y_belt),
        (zr + ar, Wd, h0, y_belt),
        (0.0, Wd, h0, y_belt),
        (zf - ar, Wd, h0, y_belt),
        (zf, Wd, min(y_belt - 0.08, rw + ar), y_belt),
        (zf + ar, Wd, h0, y_belt),
        (L * 0.47, Wd, h0, y_belt),
        (L * 0.50, Wd * 0.94, h0 + 0.14, y_belt),
    ]
    b.add(loft([rsec(w, ylo, yhi, zz, 0.18) for zz, w, ylo, yhi in skirt_st]), "paint", tint=1)
    roof_st = [
        (-L * 0.50, Wd * 0.92, y_roof, H - 0.14),
        (-L * 0.47, Wd, y_roof, H - 0.02),
        (0.0, Wd, y_roof, H),
        (L * 0.47, Wd, y_roof, H - 0.02),
        (L * 0.50, Wd * 0.92, y_roof, H - 0.18),
    ]
    b.add(hs_subd(loft([rsec(w, ylo, yhi, zz, 0.18) for zz, w, ylo, yhi in roof_st]), 1, 0.025, 35), "paint", tint=1)
    # Wheelhouse arch trim (strictly >= h0) + corner pillars + side window mullions
    for wz in (zf, zr):
        for sx in (1, -1):
            arch_pts = [(sx * (Wd * 0.5 - 0.12), rw + sin(0.25 + (pi - 0.50) * k / 10) * ar, wz + cos(0.25 + (pi - 0.50) * k / 10) * ar) for k in range(11)]
            b.add(sweep(arch_pts, 0.045, 6), "plastic_black")
    for sx in (1, -1):
        for pz in (-L * 0.48, L * 0.47):
            b.add(hs_bevel(box(0.11, y_roof - y_belt + 0.04, 0.12), 0.015, 1), "paint", M(sx * (Wd * 0.5 - 0.06), (y_belt + y_roof) * 0.5, pz), tint=1)
    # Recessed panoramic windshield, rear glass, and side window glass panes
    g = B.part("glass")
    for sx in (1, -1):
        g.add(box(0.022, y_roof - y_belt - 0.02, L * 0.86), "glass", M(sx * (Wd * 0.5 - 0.02), (y_belt + y_roof) * 0.5, -0.02))
    g.add(box(Wd * 0.84, y_roof - y_belt - 0.04, 0.025), "glass", M(0, (y_belt + y_roof) * 0.5, L * 0.49))
    g.add(box(Wd * 0.82, y_roof - y_belt - 0.08, 0.025), "glass", M(0, (y_belt + y_roof) * 0.5 + 0.04, -L * 0.49))
    # Side window mullions, white waist stripe, folding doors on right (-x)
    for k in range(7):
        mz = -L * 0.42 + k * (L * 0.82 / 6)
        for sx in (1, -1):
            b.add(box(0.05, y_roof - y_belt + 0.02, 0.07), "plastic_black", M(sx * (Wd / 2 - 0.01), (y_belt + y_roof) * 0.5, mz))
    b.add(box(Wd + 0.03, 0.18, L * 0.94), "#f4f1e8", M(0, 0.92, 0))
    for z in (L * 0.38, -L * 0.05):
        b.add(hs_bevel(box(0.06, 2.05, 1.12), 0.015, 1), "plastic_black", M(-Wd / 2 - 0.01, 1.42, z))
        g.add(box(0.025, 1.85, 0.48), "glass", M(-Wd / 2 - 0.025, 1.45, z - 0.26))
        g.add(box(0.025, 1.85, 0.48), "glass", M(-Wd / 2 - 0.025, 1.45, z + 0.26))
    # Destination LED header, roof AC pods with grilles, front/rear bumpers, recessed lamps, long-arm mirrors
    b.add(hs_bevel(box(Wd * 0.72, 0.28, 0.06), 0.01, 1), "plastic_black", M(0, H - 0.22, L / 2 + 0.01))
    b.add(box(Wd * 0.60, 0.20, 0.07), "#ffb347", M(0, H - 0.22, L / 2 + 0.02))
    b.add(hs_subd(box(1.42, 0.30, 2.3), 1, 0.04), "#d9dcdf", M(0, H + 0.15, -L * 0.1))
    for k in range(4):
        b.add(box(1.1, 0.04, 0.12), "steel_dark", M(0, H + 0.31, -L * 0.1 - 0.6 + k * 0.4))
    b.add(hs_bevel(box(Wd * 0.98, 0.22, 0.14), 0.025, 1), "plastic_black", M(0, h0 + 0.12, L / 2 - 0.01))
    b.add(hs_bevel(box(Wd * 0.98, 0.22, 0.14), 0.025, 1), "plastic_black", M(0, h0 + 0.14, -L / 2 + 0.01))
    for sx in (1, -1):
        b.add(hs_bevel(box(0.32, 0.12, 0.05), 0.01, 1), "glass_lamp", M(sx * 0.9, 0.75, L / 2 + 0.01))
        b.add(box(0.10, 0.10, 0.04), "lens_amber", M(sx * 1.12, 0.75, L / 2 + 0.0))
        b.add(hs_bevel(box(0.28, 0.14, 0.05), 0.01, 1), "lens_red", M(sx * 0.92, 0.85, -L / 2 - 0.01))
        # Long-arm transit mirrors
        b.add(sweep([(sx * Wd * 0.5, H - 0.85, L / 2 - 0.05), (sx * (Wd * 0.5 + 0.24), H - 0.85, L / 2 + 0.22)], 0.018, 6), "steel_dark")
        b.add(hs_bevel(box(0.14, 0.34, 0.08), 0.015, 1), "plastic_black", M(sx * (Wd * 0.5 + 0.24), H - 0.98, L / 2 + 0.24))
    # Undercarriage chassis + interior floor, driver cockpit, passenger rows & overhead handrails
    b.add(box(Wd * 0.92, 0.08, L * 0.94), "steel_dark", M(0, h0 + 0.04, 0))
    floor = 0.75
    b.add(box(Wd - 0.1, 0.06, L - 0.4), "plastic_black", M(0, floor - 0.03, 0))
    seat_z, sx_d, sh = L / 2 - 1.35, 0.75, CAR["seat_h"]
    b.add(hs_bevel(box(0.5, 0.11, 0.46), 0.025, 1), "vinyl", M(sx_d, floor + sh - 0.05, seat_z - 0.04))
    b.add(hs_bevel(box(0.48, 0.66, 0.1), 0.025, 1), "vinyl", M(sx_d, floor + sh + 0.3, seat_z - 0.3, -0.12))
    gx, gy, gz = CAR["grip"]
    b.add(hs_bevel(box(Wd * 0.88, 0.52, 0.42), 0.03, 1), "plastic_black", M(0, floor + sh + gy - 0.3, seat_z + gz + 0.36))
    for k in range(6):  # passenger rows with backrests
        for sx in (1, -1):
            rz = L / 2 - 3.2 - k * 1.1
            b.add(hs_bevel(box(0.84, 0.12, 0.42), 0.02, 1), "#7a3b3b", M(sx * 0.62, floor + 0.38, rz))
            b.add(hs_bevel(box(0.84, 0.54, 0.09), 0.02, 1), "#7a3b3b", M(sx * 0.62, floor + 0.64, rz - 0.18, -0.1))
    for sx in (1, -1):  # overhead grab rails
        b.add(cyl(0.016, 0.016, L * 0.72, 8), "alu", M(sx * 0.55, H - 0.58, -L * 0.08, pi / 2, 0, 0))
    B.anchors["seat"] = (sx_d, floor + sh, seat_z)
    sw = B.part("steering")
    sw.add(sweep([(0.2 * cos(t * pi / 6), 0.2 * sin(t * pi / 6), 0) for t in range(13)], 0.02, 10), "rubber")
    sw.add(cyl(0.04, 0.04, 0.06, 12), "plastic_black", M(0, 0, 0, pi / 2, 0, 0))
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.18, 0.025, 0.02), "alu", M(cos(t) * 0.1, sin(t) * 0.1, 0, 0, 0, t))
    wc = CAR["wheel_c"]
    B.steering = dict(pos=(sx_d + wc[0], floor + sh + wc[1], seat_z + wc[2]), tilt=-0.6)
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (Wd / 2 - 0.22), rw, zf), rw, 0.32, steer=True, spokes=6, caliper="steel_dark")
        B.wheel("wheel_r" + nm, (sx * (Wd / 2 - 0.22), rw, zr), rw, 0.32, spokes=6, caliper="steel_dark")


@vehicle("xichlo", "xích lô (cyclo), drivable 3-wheeler: passenger tub on leaf springs between 24-spoke wheels, canopy bows, rear crankset & steering; paint A = body", "#2f6a4a", "trike", "ride")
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
    # Handlebar steering pivot behind passenger backrest
    B.steer = dict(pos=(0.0, gy - 0.14, gz + 0.04), rake=-0.12)
    st = B.part("steer")
    st.add(cyl(0.014, 0.014, 0.18, 10), "chrome", M(0.0, gy - 0.05, gz + 0.02))
    st.add(sweep([(-gx - 0.02, gy, gz), (-gx * 0.5, gy + 0.01, gz + 0.02), (0, gy - 0.01, gz + 0.03),
                  (gx * 0.5, gy + 0.01, gz + 0.02), (gx + 0.02, gy, gz)], 0.014, 10), "chrome")
    for sx in (1, -1):
        st.add(cyl(0.022, 0.022, 0.11, 12), "rubber", M(sx * gx, gy, gz, 0, 0, pi / 2))
    b = B.part("body", ground=True)
    # Front axle, leaf springs & 3-wheel tubular under-frame + passenger tub (footboard top at y = 0.39)
    b.add(cyl(0.018, 0.018, 0.96, 10), "steel_dark", M(0, rw, wf, 0, 0, pi / 2))
    for sx in (1, -1):
        b.add(sweep([(sx * 0.34, rw, wf - 0.22), (sx * 0.34, 0.38, wf), (sx * 0.34, rw, wf + 0.22)], 0.012, 6), "steel_dark")
        b.add(sweep([(sx * 0.34, 0.38, wf + 0.20), (sx * 0.34, 0.38, 0.18), (0.0, 0.52, 0.14)], 0.016, 8), "paint", tint=1)
    b.add(hs_subd(loft([rsec(0.86, 0.39, 0.64, z, 0.05) for z in (0.16, 0.96)]), 1, 0.012), "paint", tint=1)
    b.add(hs_bevel(box(0.88, 0.68, 0.07), 0.015, 2), "paint", M(0, 0.88, 0.18, -0.18), tint=1)
    for sx in (1, -1):
        b.add(hs_bevel(box(0.04, 0.34, 0.76), 0.01, 2), "paint", M(sx * 0.44, 0.76, 0.56), tint=1)
        b.add(sweep([(sx * 0.45, 0.93, 0.20), (sx * 0.45, 0.93, 0.70), (sx * 0.45, 0.86, 0.94)], 0.024, 8), "chrome")
        b.add(box(0.035, 0.045, 0.06), "lens_amber", M(sx * 0.46, 0.84, 0.90))
    b.add(hs_bevel(box(0.76, 0.09, 0.56), 0.025, 2), "vinyl", M(0, 0.64, 0.52))
    b.add(hs_bevel(box(0.74, 0.50, 0.06), 0.02, 2), "vinyl", M(0, 0.94, 0.25, -0.18))
    b.add(box(0.72, 0.03, 0.30), "wood", M(0, 0.375, 0.98, -0.10))
    # Folding canvas hood + tubular chrome canopy bows + carriage headlamp
    hood = [[(0.45 * cos(a), 0.98 + 0.38 * sin(a), z) for a in [i * pi / 10 for i in range(11)]] +
            [(0.43 * cos(a), 0.98 + 0.36 * sin(a), z) for a in [i * pi / 10 for i in range(10, -1, -1)]]
            for z in (0.14, 0.36, 0.62)]
    b.add(loft(hood), "#2f4f44")
    for bz in (0.16, 0.38, 0.60):
        b.add(sweep([(0.43 * cos(a), 0.98 + 0.36 * sin(a), bz) for a in [i * pi / 10 for i in range(11)]], 0.009, 6), "chrome")
    b.add(cyl(0.042, 0.042, 0.04, 12), "chrome", M(0, 0.48, 0.97, pi / 2))
    b.add(sphere(0.038, 10, 6), "glass_lamp", M(0, 0.48, 0.99))
    bb = (0.0, fy - 0.02, S[2] + fz - 0.08)
    for p, q in (((0, 0.52, 0.14), bb), (bb, (0, S[1] - 0.08, S[2])), ((0, 0.52, 0.14), (0, 0.78, 0.10)), ((0, 0.78, 0.10), (0, S[1] - 0.08, S[2]))):
        b.add(sweep([p, q], 0.022, 10), "paint", tint=1)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.04, bb[1], bb[2]), (sx * 0.055, rw, wr)], 0.013, 8), "steel_dark")
        b.add(sweep([(sx * 0.03, S[1] - 0.08, S[2]), (sx * 0.055, rw, wr)], 0.011, 8), "steel_dark")
        b.add(cyl(0.012, 0.012, 0.06, 8), "steel", M(sx * (fx - 0.02), fy - 0.02, S[2] + fz, 0, 0, pi / 2))
        b.add(hs_bevel(box(0.09, 0.022, 0.09), 0.004, 1), "rubber", M(sx * (fx + 0.03), fy - 0.02, S[2] + fz))
    b.add(cyl(0.068, 0.068, 0.010, 18), "alu", M(0.056, bb[1], bb[2], 0, 0, pi / 2))
    b.add(sweep([(0.058, bb[1] + 0.06, bb[2]), (0.058, rw + 0.025, wr)], 0.005, 6), "steel_dark")
    b.add(sweep([(0.058, bb[1] - 0.06, bb[2]), (0.058, rw - 0.025, wr)], 0.005, 6), "steel_dark")
    b.add(sweep([(0, rw + sin(a) * (rw + 0.032), wr + cos(a) * (rw + 0.032)) for a in [0.45 + 1.9 * k / 10 for k in range(11)]], 0.022, 8, scale_y=0.25), "paint", tint=1)
    b.add(hs_subd(loft([rsec(0.14, S[1] - 0.05, S[1], S[2] + 0.10, 0.02), rsec(0.22, S[1] - 0.05, S[1], S[2] - 0.10, 0.03)]), 1, 0.008), "vinyl")
    b.add(box(0.08, 0.045, 0.03), "lens_red", M(0, 0.66, wr - 0.24))
    b.add(hs_bevel(box(0.17, 0.12, 0.015), 0.004, 1), "plastic_black", M(0, 0.52, wr - 0.24))
    b.add(box(0.15, 0.10, 0.018), "sign_white", M(0, 0.52, wr - 0.245))
    B.anchors["seat"] = S
    B.anchors["seat2"] = (0.0, 0.64, 0.48)


@vehicle("bagac", "xe ba gác máy (motorized cargo trike), drivable 3-wheeler: underbone front fork, cargo bed on 2 rear wheels, yellow plate & lamps; paint A = front", "#2f6db5", "trike", "ride")
def v_bagac(B):
    rw, wf, wr = 0.27, 1.00, -0.62
    dz = 0.38
    S = (BIKE["seat"][0], BIKE["seat"][1], BIKE["seat"][2] + dz)
    gx, gy, gz = BIKE["grip"][0], BIKE["grip"][1], BIKE["grip"][2] + dz
    fy = BIKE["foot_y"]
    fx, fz = BIKE["foot"]
    head_pt = (0.0, gy - 0.11, wf - 0.30)
    rake = atan2(head_pt[2] - wf, head_pt[1] - rw)
    B.steer = dict(pos=(0.0, rw, wf), rake=rake)
    B.wheel("wheel_f", (0.0, rw, wf), rw, 0.08, under="steer", spokes=5, caliper="steel_dark")
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_r" + nm, (sx * 0.52, rw, wr), rw, 0.10, spokes=5, caliper="steel_dark")
    st = B.part("steer")
    st.add(sweep([(-gx - 0.02, gy, gz), (-gx * 0.45, gy + 0.01, gz + 0.02), (0, gy - 0.01, gz + 0.03),
                  (gx * 0.45, gy + 0.01, gz + 0.02), (gx + 0.02, gy, gz)], 0.015, 10), "chrome")
    for sx in (1, -1):
        st.add(cyl(0.024, 0.024, 0.115, 12), "rubber", M(sx * gx, gy, gz, 0, 0, pi / 2))
        st.add(sweep([(sx * 0.068, rw, wf), (sx * 0.068, gy - 0.08, gz + 0.10)], 0.022, 10), "chrome")
    st.add(hs_subd(loft([rsec(0.22, gy - 0.03, gy + 0.06, gz - 0.02, 0.04), rsec(0.28, gy - 0.03, gy + 0.06, gz + 0.06, 0.04),
                         rsec(0.18, gy - 0.02, gy + 0.04, gz + 0.14, 0.03)]), 1, 0.008), "paint", tint=1)
    st.add(hs_bevel(box(0.15, 0.09, 0.03), 0.006, 2), "glass_lamp", M(0, gy + 0.01, gz + 0.145, -0.15))
    for sx in (1, -1):
        st.add(box(0.045, 0.055, 0.025), "lens_amber", M(sx * 0.10, gy + 0.01, gz + 0.135, -0.15, sx * 0.25))
    b = B.part("body", ground=True)
    b.add(hs_subd(loft([rsec(0.24, 0.42, 0.54, wf - 0.34, 0.05), rsec(0.38, 0.50, 0.72, wf - 0.26, 0.07), rsec(0.28, 0.70, 0.86, wf - 0.30, 0.05)]), 1, 0.01), "paint", tint=1)
    b.add(sweep([(0, 0.84, wf - 0.30), (0, 0.50, 0.46), (0, 0.44, 0.24), (0, S[1] - 0.06, S[2] - 0.18)], 0.045, 10), "paint", tint=1)
    b.add(cyl(0.14, 0.14, 0.26, 12), "alu", M(0, 0.30, 0.30, 0, 0, pi / 2))
    b.add(hs_subd(loft([rsec(0.26, S[1] - 0.06, S[1], S[2] + 0.14, 0.04), rsec(0.26, S[1] - 0.06, S[1], S[2] - 0.20, 0.04)]), 1, 0.008), "vinyl")
    for sx in (1, -1):
        b.add(cyl(0.012, 0.012, 0.07, 8), "steel", M(sx * (fx - 0.02), fy - 0.02, S[2] + fz, 0, 0, pi / 2))
        b.add(cyl(0.021, 0.021, 0.10, 10), "rubber", M(sx * (fx + 0.03), fy - 0.02, S[2] + fz, 0, 0, pi / 2))
    # Rear steel-framed wood-plank cargo bed + tail lamps + commercial yellow license plate
    b.add(box(1.10, 0.06, 1.54), "steel_dark", M(0, 0.48, -0.58))
    b.add(box(1.02, 0.025, 1.48), "wood_weathered", M(0, 0.52, -0.58))
    for sx in (1, -1):
        b.add(hs_bevel(box(0.04, 0.18, 1.54), 0.006, 1), "steel_dark", M(sx * 0.53, 0.60, -0.58))
        b.add(box(0.12, 0.055, 0.04), "lens_red", M(sx * 0.44, 0.60, -1.35))
        b.add(box(0.06, 0.055, 0.04), "lens_amber", M(sx * 0.34, 0.60, -1.35))
    b.add(hs_bevel(box(1.10, 0.18, 0.04), 0.006, 1), "steel_dark", M(0, 0.60, -1.33))
    b.add(hs_bevel(box(0.21, 0.15, 0.015), 0.004, 1), "plastic_black", M(0, 0.45, -1.35))
    b.add(box(0.19, 0.13, 0.018), "sign_yellow", M(0, 0.45, -1.355))
    B.anchors["seat"] = S


@vehicle("xuong", "xuồng ba lá (Mekong wooden rowboat), drivable watercraft: hull ribs, gunwales, slatted duckboards, bench thwarts, bow lamp, oar; paint A = hull", "#7a4e2d", "boat", "paddle")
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
    # Gunwale rub-rails + bow/stern stemposts + 7 interior hull ribs
    for sx in (1, -1):
        g_pts = [(sx * hull_w(k / 20), hull_tb(k / 20)[0] + 0.01, -L / 2 + L * k / 20) for k in range(21)]
        b.add(sweep(g_pts, 0.020, 6), "wood_dark")
    for z, h in ((-L * 0.48, 0.46), (L * 0.48, 0.54)):
        b.add(hs_bevel(box(0.06, 0.36, 0.08), 0.008, 1), "wood_dark", M(0, h - 0.14, z))
    for k in range(7):
        f = 0.18 + 0.64 * k / 6
        rw_k = hull_w(f) * 0.82
        top_k = hull_tb(f)[0] - 0.03
        zz = -L / 2 + L * f
        b.add(sweep([(-rw_k, top_k, zz), (-rw_k * 0.72, 0.075, zz), (rw_k * 0.72, 0.075, zz), (rw_k, top_k, zz)], 0.014, 5), "wood_dark")
    # Slatted duckboard floor (top = 0.07 -> seat 0.32 - 0.30 + 0.05 = 0.07) + bench thwarts + bow lamp + paddle
    for dx in (-0.18, 0.0, 0.18):
        b.add(box(0.15, 0.025, 2.9), "wood_weathered", M(dx, 0.058, 0.0))
    for z in (-1.25, 0.35, 1.35):
        b.add(hs_bevel(box(0.92 if abs(z) < 1 else 0.76, 0.04, 0.24), 0.008, 1), "wood", M(0, 0.30, z))
    b.add(cyl(0.032, 0.032, 0.04, 10), "chrome", M(0, 0.53, L * 0.43, pi / 2))
    b.add(sphere(0.028, 8, 5), "glass_lamp", M(0, 0.53, L * 0.45))
    b.add(box(0.06, 0.03, 0.03), "lens_red", M(0, 0.44, -L * 0.44))
    b.add(cyl(0.018, 0.018, 1.65, 8), "bamboo_old", M(0.18, 0.38, -0.45, pi / 2 - 0.12, 0.18))
    b.add(hs_bevel(box(0.11, 0.018, 0.42), 0.004, 1), "wood_weathered", M(0.32, 0.28, -1.25, -0.12, 0.18))
    B.anchors["seat"] = (0.0, 0.32, -1.25)
    B.anchors["seat2"] = (0.0, 0.32, 0.35)


@vehicle("boat_motor", "ca nô / thuyền máy (Mekong motorboat), drivable watercraft: hull ribs, console grab hoop, PBR windshield, bench seats, bow lamp & outboard motor with prop; paint A = hull", "#2f4f7f", "boat", "drive")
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
    # Rubber gunwale rub-rails + 5 interior hull ribs + cockpit floor
    for sx in (1, -1):
        g_pts = [(sx * hull_w(k / 20), hull_tb(k / 20)[0] + 0.012, -L / 2 + L * k / 20) for k in range(21)]
        b.add(sweep(g_pts, 0.024, 6), "plastic_black")
    for k in range(5):
        f = 0.18 + 0.62 * k / 4
        rw_k = hull_w(f) - 0.08
        top_k = hull_tb(f)[0] - 0.06
        zz = -L / 2 + L * f
        b.add(sweep([(-rw_k, top_k, zz), (-rw_k * 0.86, 0.13, zz), (rw_k * 0.86, 0.13, zz), (rw_k, top_k, zz)], 0.016, 5), "#dcd8ce")
    b.add(box(1.36, 0.04, 4.2), "#e8e4da", M(0, 0.10, -0.15))  # cockpit floor (top = 0.12 -> seat 0.37 - 0.30 + 0.05 = 0.12)
    # Helm & forward benches with backrests, centre console + throttle + stainless grab hoop + PBR windshield
    for bz in (-0.25, 1.15):
        b.add(hs_bevel(box(1.10 if bz < 0 else 1.04, 0.28, 0.42), 0.02, 2), "vinyl", M(0, 0.23, bz))
        b.add(hs_bevel(box(1.06 if bz < 0 else 1.00, 0.24, 0.08), 0.015, 1), "vinyl", M(0, 0.44, bz - 0.18, -0.12))
    b.add(hs_bevel(box(0.84, 0.84, 0.56), 0.03, 2), "#f2efe6", M(0, 0.54, 0.36))
    b.add(hs_bevel(box(0.09, 0.10, 0.14), 0.01, 1), "plastic_black", M(-0.34, 0.96, 0.24))
    b.add(sweep([(-0.34, 0.98, 0.24), (-0.34, 1.12, 0.29)], 0.010, 6), "chrome")
    b.add(sphere(0.024, 8, 5), "plastic_red", M(-0.34, 1.13, 0.30))
    b.add(sweep([(-0.46, 0.95, 0.48), (-0.46, 1.32, 0.50), (0.46, 1.32, 0.50), (0.46, 0.95, 0.48)], 0.014, 6), "chrome")
    B.part("glass").add(hs_bevel(box(0.86, 0.42, 0.035), 0.01, 1), "glass", M(0, 1.10, 0.54, -0.35))
    # Bow rails, bow spotlight + port/starboard nav lamps + stern beacon
    for sx in (1, -1):
        b.add(cyl(0.018, 0.018, 1.8, 8), "chrome", M(sx * 0.78, 0.70, 1.35, pi / 2))
        b.add(box(0.10, 0.06, 0.10), "lens_red" if sx < 0 else "lens_amber", M(sx * 0.56, 0.68, 1.95))
    b.add(cyl(0.052, 0.052, 0.06, 12), "chrome", M(0, 0.84, 2.38, pi / 2))
    b.add(sphere(0.046, 10, 6), "glass_lamp", M(0, 0.84, 2.41))
    # Sculpted outboard motor: transom bracket, SubD cowling, lower unit, cavitation plate, skeg & 3-blade prop
    b.add(hs_bevel(box(0.26, 0.26, 0.20), 0.015, 1), "alu", M(0, 0.54, -L / 2 - 0.06))
    b.add(hs_subd(box(0.38, 0.52, 0.44), 1, 0.03), "steel_dark", M(0, 0.72, -L / 2 - 0.24))
    b.add(hs_bevel(box(0.11, 0.66, 0.24), 0.015, 1), "steel_dark", M(0, 0.14, -L / 2 - 0.26))
    b.add(box(0.24, 0.018, 0.28), "steel_dark", M(0, -0.02, -L / 2 - 0.28))
    b.add(cyl(0.048, 0.048, 0.16, 10), "alu", M(0, -0.14, -L / 2 - 0.31, pi / 2))
    for k in range(3):
        a = k * 2 * pi / 3
        b.add(box(0.016, 0.11, 0.055), "alu", M(sin(a) * 0.075, -0.14 + cos(a) * 0.075, -L / 2 - 0.36, 0.3, 0, -a))
    sw = B.part("steering")
    sw.add(sweep([(0.16 * cos(t * pi / 6), 0.16 * sin(t * pi / 6), 0) for t in range(13)], 0.016, 10), "rubber")
    sw.add(cyl(0.032, 0.032, 0.05, 12), "plastic_black", M(0, 0, 0, pi / 2))
    for t in (0.0, 2 * pi / 3, 4 * pi / 3):
        sw.add(box(0.15, 0.02, 0.016), "alu", M(cos(t) * 0.08, sin(t) * 0.08, 0, 0, 0, t))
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


LOD = {0: 1.0, 1: 0.15, 2: 0.036}  # LOD1 (~1,200-1,900 tris, retains UVs+textures), LOD2 (~200-300 tris)


def lod_mesh(D, lod, col, name):
    """Decimate every piece of a Dresser for a LOD; returns the merged mesh dict. LOD0 & LOD1 retain UVs + textures."""
    sub = bpy.data.collections.new(name)
    col.children.link(sub)
    parts = []
    for p in D.pieces:
        base = p.ratio if p.ratio is not None else 0.3
        r = base * LOD[lod] if lod else base
        if lod and p.name == "skin":
            r = 0.042 if lod == 1 else 0.008
        if lod == 1 and p.name == "hair":
            r = min(1.0, base * 0.14)
        if lod and p.name.startswith("hair_"):
            continue
        if lod and p.name in ("lashes", "eyes") or lod == 2 and (len(p.V) < 400 or p.name in ("collar", "band", "strap")):
            continue
        if lod and len(p.V) < 400:  # small parts: keep a little more of them, or drop the tiny ones
            r = min(1.0, base * 0.5)
            if p.name in ("button", "strap", "scarf_tail", "scarf_tails", "binding"):
                continue
        parts.append(HU.decimate(p, min(1.0, r), sub, keep=(lod <= 1), uv=(lod <= 1)))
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
        if bid in SWAP:  # LOD1 carries the default hair (far crowds use the defaults)
            hair(D, meta["hair"], meta["hair_col"], cover=False, female=BODIES[bid]["gender"] < 0.5)
        m1 = lod_mesh(D, 1, col, cid + "_lod1")
        m2 = lod_mesh(D, 2, col, cid + "_lod2")
        meshes += [(cid, "char", m0), (cid, "lod1", m1), (cid, "lod2", m2)]
        dy, hs, dz = head_fit(bid)
        chars_meta[cid] = dict({k: v for k, v in meta.items() if k != "hair_col"}, scale=round(scale, 4), hat_fit=[round(dy, 4), round(hs, 4), round(dz, 4)],
                               swap_hair=bid in SWAP)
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
    cols = {bid: meta["hair_col"] for _, bid, _, meta in CHARS}
    for bid, st in sorted(want):
        m = hair_cards(bid, st, cols.get(bid, HAIR) if bid not in SWAP else HAIR)
        if m is None:
            continue
        cid = f"cards_{st}_{bid}"
        meshes.append((cid, "cards", m))
        cards_meta[cid] = dict(body=bid, style=st, tris=int(len(m["T"])))
    hair_meta.update(cards_meta)
    # the face tier (loaded only near the eye in "real"): a denser head per body, with lids and head UVs
    faces = []
    for bid in BODIES:
        V, scale = body(bid)
        D = HU.Dresser(V)
        D.beard = 0.22 if BODIES[bid]["gender"] > 0.5 and BODIES[bid]["age"] >= 0.5 else 0
        D.aged = BODIES[bid]["age"] >= 0.8
        sub = bpy.data.collections.new("face_" + bid); col.children.link(sub)
        parts = [HU.decimate(p, p.ratio, sub) for p in D.face()]
        m = HU.merge(parts, HU.morph_deltas(1.0 / scale))
        faces.append((f"face_{bid}", m))
        print(f"  face_{bid}: {len(m['T'])} tris")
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
    for fid, m in faces:
        mi, verts, tris = gf.skinned(fid, m, ctr, half)
        gf.node(fid, None, mesh=mi, extras={"kind": "face", "id": fid})
        faces_meta[fid] = dict(verts=verts, tris=tris)
    props_meta = {}
    head_prop_pts = {}
    for name, bone, fn, note, file in PROPS:
        A = Asset(name, "people", ground=False)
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
        pts = [Vector(v) for A in B.parts.values() for v in A.V] + [Vector(w["pos"]) + Vector((0, s * w["r"], 0)) for w in B.wheels for s in (1, -1)]
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        zs = [w["pos"][2] for w in B.wheels]
        seats = {k: (meta["clip"] if k == "seat" else "pillion" if meta["kind"] == "bike" else "passenger") for k in anchors}
        meta_all[vid] = dict(meta, id=vid, seats=seats, wheels=wheels, anchors=anchors, steer=("steer" if B.steer else None),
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
           "\n### Characters\n\n| id | body | role | scale | tris LOD0 / LOD1 / LOD2 | hair | hat | default props | note |\n|---|---|---|---|---|---|---|---|---|"]
    for k, c in man["characters"].items():
        out.append(f"| `{k}` | {c['body']} | {c['role']} | {c['scale']} | {c['tris']} / {c['lod1_tris']} / {c['lod2_tris']} | {c['hair']}{' (swappable)' if c['swap_hair'] else ''} | {c['hat'] or '—'} | {', '.join(c['props']) or '—'} | {c['note']} |")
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
    gp, chars_meta, props_meta, clips_meta, hair_meta, gf, faces_meta = build_people(root)
    gv, veh_meta = build_vehicles(root)
    files = {}
    sys.path.insert(0, os.path.join(ROOT, "tools"))
    from chars_split import split, lazy_of  # the people stream in parts (per character, per LOD), each <= 200 kB gz
    files.update(split(gp.write(None), lazy=lazy_of({"clips": clips_meta, "props": props_meta}), hair_meta=hair_meta))
    for name, g in (("vehicles", gv), ("faces", gf)):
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
        "characters": chars_meta, "clips": clips_meta, "props": props_meta, "vehicles": veh_meta,
    }
    with open(os.path.join(OUT, "chars.json"), "w") as f:
        json.dump(man, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(man)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "tools", "blender", "chars.blend"), compress=True)
    print("total gz bytes", man["total_bytes"])


main()
