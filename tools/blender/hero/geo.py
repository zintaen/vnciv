"""The two heroes' geometry (Blender): bodies from MakeHuman (CC0, ../humans.py) on the game's 41-bone skeleton, dressed
in cloth that Blender's cloth solver drapes, with armour, boots, hat and cape modelled here. Writes one .npz per hero
for bake.py (textures, GLB).

    blender -b --factory-startup -P tools/blender/hero/geo.py -- M OUT.npz      (M: Đông Sơn, F: Áo dài)

A part = {lo, hi, mat, paint}: `lo` ships, `hi` carries the folds that become the normal map (same UVs). UVs count v
downward, as images do."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib as L  # noqa: E402
from geo_const import BROW, CAPE, GOLD, PC, PLATE, PLATE_BOX, brow_at  # noqa: E402
from lib import BI, HU, NB  # noqa: E402

X = "expression/units/asian/"  # (a face at rest is a mask: a hint of a smile, the brows awake)


def lr(d):
    """{"eyes/eye-scale-incr": 1} → both sides."""
    return {k.replace("/", f"/{s}-", 1): v for k, v in d.items() for s in "lr"}


BODY = {
    "M": dict(macro=dict(gender=1.0, age=0.45, muscle=0.86, weight=0.48, height=0.62), extra={
        "torso/torso-vshape-incr": 0.5, "torso/torso-scale-horiz-incr": 0.6, "measure/measure-shoulder-dist-incr": 0.5, "torso/torso-muscle-dorsi-incr": 0.35, "torso/torso-muscle-pectoral-incr": 0.35,
        "measure/measure-hips-circ-decr": 0.8, "hip/hip-scale-horiz-decr": 0.7,  # (shoulders 49 cm, chest 36, waist 24, hips 29)
        **lr({"armslegs/upperarm-shoulder-muscle-incr": 0.6}), "pelvis/bulge-decr": 1.0, "neck/neck-scale-horiz-incr": 0.2}),
    "F": dict(macro=dict(gender=0.0, age=0.42, muscle=0.52, weight=0.40, height=0.66), extra={
        "measure/measure-waist-circ-decr": 0.6, "measure/measure-hips-circ-decr": 0.2, "neck/neck-scale-horiz-decr": 0.55, "neck/neck-scale-depth-decr": 0.3, "torso/torso-scale-horiz-decr": 0.15}),
}
# the faces: invented people of about 25, from the CC0 data's own shapes, steered by published average proportions (eyes to
# mouth 0.36 of the face's height, pupils 0.46 of its width: Pallett, Link & Lee 2010); no person was a model
_M = {**lr({"eyes/eye-scale-incr": 1.15, "eyes/eye-height2-incr": 0.15, "eyes/eye-corner2-up": 0.3, "eyes/eye-epicanthus-out": 0.3, "eyes/eye-bag-decr": 0.5}), "eyebrows/eyebrows-trans-down": 0.15, "eyebrows/eyebrows-trans-forward": 0.05,
      "nose/nose-scale-depth-incr": 0.45, "nose/nose-greek-incr": 0.35, "nose/nose-width3-decr": 0.4, "nose/nose-flaring-decr": 0.4, "nose/nose-point-width-decr": 0.25,
      "mouth/mouth-angles-up": 0.25, "mouth/mouth-trans-backward": 0.4, "mouth/mouth-lowerlip-volume-decr": 0.2, "mouth/mouth-lowerlip-height-decr": 0.3, X + "mouth-corner-puller": 0.12}
_F = {**lr({"eyes/eye-scale-incr": 1.55, "eyes/eye-height2-incr": 0.15, "eyes/eye-height3-incr": 0.3, "eyes/eye-corner2-up": 0.45, "eyes/eye-epicanthus-out": 0.35, "eyes/eye-push2-out": 0.2, "eyes/eye-bag-decr": 0.5, "cheek/cheek-bones-incr": 0.25}),
      "nose/nose-width1-decr": 0.3, "nose/nose-width2-decr": 0.4, "nose/nose-width3-decr": 0.6, "nose/nose-nostrils-width-decr": 0.5, "nose/nose-flaring-decr": 0.6, "nose/nose-scale-vert-decr": 0.2, "nose/nose-point-up": 0.25,
      "nose/nose-scale-depth-incr": 0.25, "nose/nose-greek-incr": 0.2, "nose/nose-point-width-decr": 0.3, "mouth/mouth-angles-up": 0.35, "mouth/mouth-lowerlip-volume-decr": 0.15, "mouth/mouth-lowerlip-height-decr": 0.3,
      "mouth/mouth-trans-up": 0.2, "mouth/mouth-trans-backward": 0.35, "mouth/mouth-cupidsbow-incr": 0.35, X + "mouth-corner-puller": 0.18, "chin/chin-width-decr": 0.6, "chin/chin-prominent-incr": 0.3, "chin/chin-bones-decr": 0.4}
FACES = {
    "M": dict(
        a={**_M, "head/head-oval": 0.5, "chin/chin-bones-incr": 0.55, "chin/chin-prominent-incr": 0.8, "chin/chin-height-incr": 0.2, "nose/nose-curve-convex": 0.15, "nose/nose-width1-decr": 0.3, "mouth/mouth-scale-horiz-incr": 0.35,
           "mouth/mouth-upperlip-volume-incr": 0.25, **lr({"eyes/eye-scale-incr": 1.7, "eyes/eye-corner2-up": 0.35, "eyes/eye-height2-incr": 0.3, "cheek/cheek-bones-incr": 0.3})},  # calm: oval, straight nose, clear lids
        b={**_M, "head/head-square": 0.42, "head/head-oval": 0.25, "chin/chin-bones-incr": 0.75, "chin/chin-width-incr": 0.25, "chin/chin-prominent-incr": 0.7, "chin/chin-height-incr": 0.15, "chin/chin-cleft-incr": 0.2, "mouth/mouth-scale-horiz-incr": 0.65, X + "mouth-corner-puller": 0.32,
           "mouth/mouth-lowerlip-volume-incr": 0.35, "mouth/mouth-lowerlip-volume-decr": 0, "mouth/mouth-lowerlip-height-decr": 0, "nose/nose-width3-decr": 0.05, "nose/nose-point-width-incr": 0.15, "nose/nose-point-width-decr": 0,
           "eyebrows/eyebrows-trans-down": 0.3, **lr({"eyes/eye-corner2-down": 0.12, "eyes/eye-corner2-up": 0, "eyes/eye-scale-incr": 1.9, "eyes/eye-height2-incr": 0.55, "eyes/eye-height1-incr": 0.2, "cheek/cheek-volume-incr": 0.05})},  # warm: broad jaw, full lips, round open eyes
        c={**_M, "head/head-invertedtriangular": 0.28, "head/head-oval": 0.3, "head/head-scale-horiz-decr": 0.35, "chin/chin-bones-incr": 0.55, "chin/chin-width-incr": 0.1, "chin/chin-prominent-incr": 0.45, "chin/chin-height-incr": 0.12, "nose/nose-hump-incr": 0.12, "nose/nose-width1-decr": 0.45,
           "nose/nose-width2-decr": 0.5, "nose/nose-width3-decr": 0.45, "nose/nose-scale-depth-incr": 0.6, "mouth/mouth-scale-horiz-incr": 0.2, "mouth/mouth-upperlip-height-decr": 0.3, "eyebrows/eyebrows-angle-up": 0.8,
           **lr({"cheek/cheek-volume-decr": 0.4, "cheek/cheek-bones-incr": 0.6, "eyes/eye-corner2-up": 1.0, "eyes/eye-scale-incr": 1.75, "eyes/eye-height2-incr": 0, "eyes/eye-height2-decr": 0.35, "eyes/eye-push2-out": 0.5})}),  # keen: lean, high cheekbones, long rising eyes
    "F": dict(
        a={**_F, "head/head-oval": 0.55, "head/head-scale-horiz-decr": 0.3, "chin/chin-height-incr": 0.1, "nose/nose-width3-decr": 0.25, "nose/nose-flaring-decr": 0.3, "nose/nose-nostrils-width-decr": 0.2, "mouth/mouth-scale-horiz-incr": 0.35, "mouth/mouth-upperlip-volume-incr": 0.2,
           **lr({"eyes/eye-scale-incr": 1.75, "eyes/eye-corner2-up": 0.55})},  # gentle: oval, almond eyes
        b={**_F, "head/head-round": 0.6, "head/head-scale-horiz-decr": 0.2, "chin/chin-height-decr": 0.15, "chin/chin-width-decr": 0.5, "mouth/mouth-scale-horiz-incr": 0.1, "mouth/mouth-lowerlip-volume-decr": 0, "mouth/mouth-lowerlip-volume-incr": 0.4, "mouth/mouth-upperlip-volume-incr": 0.35,
           "nose/nose-width3-decr": 0.0, "nose/nose-flaring-decr": 0.1, "nose/nose-nostrils-width-decr": 0, "nose/nose-point-up": 0.55, "nose/nose-scale-vert-decr": 0.4, "nose/nose-curve-concave": 0.35, "nose/nose-point-width-incr": 0.05, "nose/nose-point-width-decr": 0,
           **lr({"eyes/eye-scale-incr": 2.1, "eyes/eye-height2-incr": 0.75, "eyes/eye-height1-incr": 0.35, "eyes/eye-corner2-up": 0.2, "cheek/cheek-volume-incr": 0.2})},  # fresh: round, big round eyes, small nose
        c={**_F, "head/head-diamond": 0.35, "head/head-oval": 0.2, "head/head-scale-horiz-decr": 0.35, "chin/chin-triangle": 0.15, "chin/chin-prominent-incr": 0.45, "nose/nose-width3-decr": 0.35, "nose/nose-scale-depth-incr": 0.45, "nose/nose-scale-vert-decr": 0.15,
           "nose/nose-point-up": 0.15, "nose/nose-greek-incr": 0.4, "mouth/mouth-scale-horiz-incr": 0.55, "mouth/mouth-lowerlip-volume-incr": 0.2, "mouth/mouth-lowerlip-volume-decr": 0, "eyebrows/eyebrows-angle-up": 0.8,
           **lr({"cheek/cheek-volume-decr": 0.3, "cheek/cheek-bones-incr": 0.6, "eyes/eye-corner2-up": 1.1, "eyes/eye-scale-incr": 1.75, "eyes/eye-height2-incr": 0, "eyes/eye-push2-out": 0.6})}),  # proud: slender, high cheekbones, long rising eyes, wide mouth
}
FACE = os.environ.get("FACE") or ("c" if "M" in sys.argv else "a")  # which of FACES[hero]: the owner chose his C and hers A; HEAD=1 builds only the head, with its whole hair
HEIGHT = {"M": 1.13, "F": 1.05}  # the figure's scale in the game (1.565 m reference: 1.77 m and 1.64 m)

PARTS = {}


def part(name, mat, lo, hi=None, paint=None, occ=True):
    PARTS[name] = dict(mat=mat, lo=lo, hi=hi, paint=paint or name, occ=occ)
    return PARTS[name]


def flipv(m):
    m["FU"] = [tuple((u, 1 - v) for u, v in f) for f in m["FU"]]
    return m


def from_mask(D, mask, V=None):
    ids, F = HU._sub(mask, D.B.body_faces)
    return ids, flipv(dict(V=(D.V if V is None else V)[ids].copy(), F=F, FU=HU.body_uv(), W=D.B.W18[ids].copy()))


def rect(m, x, y, w, h, size=2048):
    """Put UVs 0..1 into a pixel rectangle of the atlas."""
    m["FU"] = [tuple(((x + u * w) / size, (y + v * h) / size) for u, v in f) for f in m["FU"]]
    return m


def cut(m, y, keep_above=True, where=None):
    """A clean straight hem: cut the mesh at height y (only faces with every vertex in `where`)."""
    import bmesh
    import bpy
    ob = L.to_bl(m); bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    ok = np.ones(len(m["V"]), bool) if where is None else where
    fs = [f for f in bm.faces if all(ok[v.index] for v in f.verts)]
    geom = fs + list({e for f in fs for e in f.edges}) + list({v for f in fs for v in f.verts})
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, y), plane_no=(0, 0, 1 if keep_above else -1), clear_inner=True, dist=1e-4)
    bm.to_mesh(ob.data); bm.free(); ob.data.update()
    out = L.from_bl(ob); L.drop(ob)
    used = np.unique([i for f in out["F"] for i in f]); re = np.full(len(out["V"]), -1); re[used] = np.arange(len(used))
    return dict(V=out["V"][used], F=[tuple(re[i] for i in f) for f in out["F"]], FU=out["FU"], W=out["W"][used])


def shell(D, mask, off, smooth=6):
    ids, m = from_mask(D, mask)
    o = off(m["V"]) if callable(off) else np.full(len(ids), off)
    N = D.N[ids]
    m["V"] = HU.relax(m["V"] + N * o[:, None], m["F"], smooth, D.V[ids], N, o * 0.6)
    return ids, m


def hem(m, thick=0.003):
    """Cloth thickness seen at the open edges."""
    ob = L.to_bl(m); s = ob.modifiers.new("s", "SOLIDIFY"); s.thickness = thick; s.offset = -1; s.use_rim_only = True
    out = L.from_bl(ob); L.drop(ob)
    return out


# ------------------------------------------------------------------------------------------------ head, hands, eyes
def head_uv(f):
    """MakeHuman's layout → the head map: the head's island below, the neck along the top, mouth and sockets in a corner."""
    u, v = np.mean(f, 0)
    if u > 0.63 and v < 0.855:
        return [((a - 0.635) / 0.365, 0.13 + (b - 0.145) / 0.685 * 0.87) for a, b in f]
    if u > 0.2 and v < 0.3:
        return [(0.01 + (a - 0.255) / 0.25 * 0.98, 0.005 + (b - 0.02) / 0.115 * 0.115) for a, b in f]
    return [(0.005 + (a % 0.5) * 0.12, 0.15 + (b % 0.5) * 0.12) for a, b in f]


def plain(hid):
    """The hero's face without a variant, for the painter: every vertex' place on it, the eye's middle, the lips' line and corner."""
    b = BODY[hid]; V = HU.fit(dict(HU.REF, **b["macro"]), extra={**b["extra"], **(_M if hid == "M" else _F)})[0]; B = HU.base(); e = V[B.eye_obj[1]]; e = e[e[:, 0] > 0]; ex, ey = (e.max(0) + e.min(0))[:2] / 2
    q = V[B.body]; q = q[(np.abs(q[:, 0]) < .0006) & (q[:, 2] > .10) & (np.abs(q[:, 1] - ey + .062) < .009)]; z = q[:, 2].argsort()[::-1][:2]; corner = V[10375]
    return V, dict(c_eye=np.array([ex, ey, e[:, 2].max()]), c_mouth=np.array([V[10375, 1] - .0018, abs(corner[0]), corner[1]]))


def head(D, hid):
    """Face and neck, eyes, lashes, and the short hair as four shells."""
    B, V = D.B, D.V; D.hid = hid; D.near = lambda P: np.array([np.linalg.norm(V[B.body] - p, axis=1).argmin() for p in P]); D.near = lambda P, f=D.near: B.body[f(P)]
    eye = V[B.eye_obj[1]]; ey = eye[:, 1].mean()
    region = D.inbody & (D.headw > 0.35) & (V[:, 1] > D.y["neck"] - 0.05)
    scalp, top, zf, zb = D.scalp(front=0.012, nape=0.0, sides=0.03)
    ids, m = from_mask(D, region & ~HU.erode(scalp, B.nbr, 7))
    zc = (V[D.head_cut(), 2].max() + V[D.head_cut(), 2].min()) / 2; D.head_box = (top, zf, zb, zc, ey)

    m["FU"] = [tuple(head_uv(f)) for f in m["FU"]]
    m["src"] = ids; q = V[ids]; hold = (q[:, 2] > eye[:, 2].max() - 0.045) & (np.abs(q[:, 0]) < 0.055) & (np.abs(q[:, 1] - ey + 0.035) < 0.07) & (D.N[ids, 2] > -0.2)
    lo = L.decimate(m, 0.62, np.where(hold, 0.02, 1.0)); lo["src"] = ids[np.linalg.norm(lo["V"][:, None] - q[None], axis=2).argmin(1)]
    p = part("head", "head", lo, hi=m); p["extra"] = dict(lips=B.lips[ids], brow=D.brow_band()[ids], cheek=B.cheek[ids], nose=B.nose[ids], ears=B.ears[ids], jaw=B.W18[ids, BI["jaw"]], eyebag=B.eyebag[ids], hl=hairline(D, D.V, hid)[ids], **{"c" + k: D.canon[ids, i] for i, k in enumerate("xyz")})  # (c: the same point on the plain face: paint sits on the features, whatever their shape)
    # eyes: a sphere cap each, UV = the view straight down the axis
    for s, side in (("L", eye[:, 0] > 0), ("R", eye[:, 0] <= 0)):
        Q = eye[side]; r = np.ptp(Q[:, 0]) / 2 * 1.0; c = Q.mean(0); c[2] = Q[:, 2].max() - r
        nr, nt = 8, 20; a = np.linspace(0, 1.25, nr); t = np.arange(nt) / nt * 2 * np.pi
        rr = r * (1 + 0.035 * np.exp(-(a / 0.36) ** 4))  # (the cornea's bulge)
        P = np.stack([np.sin(a)[:, None] * np.cos(t) * rr[:, None], np.sin(a)[:, None] * np.sin(t) * rr[:, None], (np.cos(a) * rr)[:, None] * np.ones(nt)], -1) + c
        g = L.rigid(L.grid(P, close_u=True), "head")
        ang = lambda i: (a[i // nt], t[i % nt])  # noqa: E731
        g["FU"] = [tuple((0.5 + ang(i)[0] / 1.25 * 0.49 * np.cos(ang(i)[1]), 0.5 - ang(i)[0] / 1.25 * 0.49 * np.sin(ang(i)[1])) for i in f) for f in g["F"]]
        g["src"] = np.full(len(g["V"]), -1)
        L.orient(g, lambda V, c=c: V - c); part("eye_" + s, "eye", g, occ=False)
        D.eye = getattr(D, "eye", {}); D.eye[s] = (c, r)
    lashes(D, D.long); S = Skin(PARTS["head"]["hi"]); brows(D, S)
    # short hair: shells that grow from a hairline, their edges broken into strands by the alpha of bake.py
    wide, *_ = D.scalp(front=-0.008, nape=-0.022, sides=0.0)
    hi, h = shell(D, wide, 0.0015, 3)  # the dark ground under the strands
    a = np.arctan2(h["V"][:, 0], h["V"][:, 2] - zc) / (2 * np.pi) + 0.5; v = np.clip((top + 0.02 - h["V"][:, 1]) / 0.27, 0, 1); fu = []
    for f in h["F"]:
        uu = a[list(f)]; uu = np.where(uu < uu.max() - 0.5, uu + 1, uu); uu = uu - (0 if uu.max() <= 1 else uu.max() - 1); fu.append(tuple(zip(uu, 0.005 + 0.28 * v[list(f)])))
    h["FU"] = fu; p = part("hair0", "hair", h, None, paint="hair"); p["extra"] = dict(hl=hairline(D, h["V"], hid))
    comb(D, h, hid)


def hairline(D, P, hid):
    """Height above the hairline (m): over the brow, down in front of the ears, round them, to the nape."""
    top, zf, zb, zc, ey = D.head_box; t = np.arctan2(np.abs(P[:, 0]), P[:, 2] - zc) / np.pi
    D.line = ([0, .2, .33, .40, .45, .52, .60, .68, .8, 1], ey + np.array([.059, .0565, .048, *((.018, -.024, .006) if hid == "M" else (.028, .010, .024)), .026, -.024, -.052, -.056]))
    return P[:, 1] - np.interp(t, *D.line)


LASH_ROOT = dict(up=[14749, 14748, 14747, 14746, 14745, 14744, 14742, 14743, 14760, 14761, 14762, 14763], lo=[14751, 14752, 14753, 14754, 14755, 14756, 14757, 14758, 14759, 14765])


def cards(S, P, up, wide, off, uv, bone="head"):
    """Strips of strands on the surface S: P (cards × points × 3) their middle lines, `up` the way along them is the map's v;
    wide (m), off (points: height over the surface), uv (cards × 4: u0, v0, u1, v1). → a mesh."""
    ms = []
    for p, r in zip(P, uv):
        q, N = S.on(p); T = np.gradient(p, axis=0); T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-9); s = np.cross(T, N); s /= np.maximum(np.linalg.norm(s, axis=1, keepdims=True), 1e-9)
        w = wide * np.interp(np.linspace(0, 1, len(p)), [0, .25, .7, 1], [.7, 1, .8, .4]); G = np.stack([q + N * off[:, None] + s * (w * k)[:, None] - N * (abs(k) * wide * .10) for k in (-.5, 0, .5)], 1)
        g = L.rigid(L.grid(G, uv=tuple(r)), bone); ms.append(L.orient(g, np.repeat(N, 3, 0)))
    return ms


def brows(D, S):
    """The brows: a strip of single hairs a little over the skin (its map: the lower half of the lashes')."""
    ey = D.head_box[4]; ex = D.eye["L"][0][0]; t, b = np.linspace(-.05, 1.05, 15), np.linspace(-1.6, 1.6, 5); ms = []
    for sg in (1, -1):
        x, y = brow_at(t[None], b[:, None], BROW[D.hid][FACE]); P = np.stack(np.broadcast_arrays(sg * (ex + x), ey + y, 0.4), -1)
        from mathutils import Vector
        q = np.array([[S.t.ray_cast(Vector(map(float, p)), Vector((0, 0, -1)))[0] for p in r] for r in P]); q, N = S.on(q.reshape(-1, 3)); q = q + N * 0.0008
        g = L.orient(L.rigid(L.grid(q.reshape(P.shape), uv=(0.0, 0.52, 1.0, 0.99)), "head"), N); ms.append(g)
    m = L.weld(ms); m["src"] = D.near(m["V"]); part("brow", "lash", m, paint="lash", occ=False)


def comb(D, scalp, hid):
    """The hair: strips of strands that grow from the scalp and are combed along a field of directions, one cut per face.
    Under the hat only what shows below its brim is built (HEAD=1: all)."""
    top, zf, zb, zc, ey = D.head_box; rng = np.random.default_rng(7); cut = hid + FACE[0]; whole = os.environ.get("HEAD") == "1"
    re = {int(v): k for k, v in enumerate(D.B.body)}; S = Skin(dict(V=D.V[D.B.body], F=[tuple(re[int(i)] for i in f) for f in D.B.body_faces if D.headw[list(f)].min() > .3])); V, F = scalp["V"], [f for f in scalp["F"]]
    tri = np.array([(f[0], f[i], f[i + 1]) for f in F for i in range(1, len(f) - 1)]); A, B_, C = V[tri[:, 0]], V[tri[:, 1]], V[tri[:, 2]]; ar = np.linalg.norm(np.cross(B_ - A, C - A), axis=1)
    def seeds(n):
        k = rng.choice(len(tri), n, p=ar / ar.sum()); u, v = rng.random(n), rng.random(n); s = u + v > 1; u[s], v[s] = 1 - u[s], 1 - v[s]; return A[k] + (B_[k] - A[k]) * u[:, None] + (C[k] - A[k]) * v[:, None]
    part_x = {"Ma": .030, "Mc": .004, "Fa": .020, "Fb": .0, "Fc": .0}.get(cut); tie = np.array([-.012, ey - .050, zb + .004]); ms = []
    def field(p):
        """→ direction, length, lift of the middle, lift of the tip, sag, width."""
        x, y, z = p; up = np.clip((y - (top - .055)) / .03, 0, 1); front = np.clip((z - zc - .02) / .05, 0, 1); back = np.clip((zc - .02 - z) / .03, 0, 1); up = max(up, front * np.clip((y - ey - .042) / .010, 0, 1))
        if hid == "F":
            sx = np.sign(x - part_x) or 1; away = np.array([sx * 1.1, 0, .05]) * np.clip((y - ey - .03) / .02, 0, 1) * np.exp(-((x - part_x) / .045) ** 2); q = tie - p; return q / np.linalg.norm(q) + away, .125, .0050 + .0035 * up, .0030, 0, .013
        side = np.array([.12 * np.sign(x), -1.0, -.42 + .25 * back]); s = 1 - up; low = np.interp(y - ey, [-.05, .0, .04], [.45, .7, 1]) if y < ey + .04 else 1
        if cut == "Ma":  # parted at his left, swept over and back
            t = np.array([-.80, .55 * front, -.50 - .2 * front]) if x < part_x else np.array([.75, -.35, -.65]); d = t * up + side * s; return d, (.030 + .038 * up * (x < part_x)) * low, .003 + .015 * up * (.35 + .65 * front) * np.clip((part_x - x) / .02 + .25, .15, 1), .002 + .007 * up, 0, .0125
        if cut == "Mb":  # cropped, the top brushed forward and up
            t = np.array([.25 + rng.normal(0, .22), -.05, 1.0]); d = t * up + side * s; return d, (.024 + .020 * up) * low, .003 + .009 * up, .002 + .012 * up * (.6 + .4 * rng.random()), 0, .011
        t = np.array([np.sign(x - part_x) * .95, -.25, .30]); d = t * up + side * s; return d, (.034 + .046 * up) * low, .003 + .011 * up, .002 + .005 * up, 0, .0125  # parted in the middle, falling to both sides
    n = int({"M": 800, "F": 560}[hid] * (1 if whole else .7 if hid == "M" else .45)); P0 = seeds(n); hl = hairline(D, P0, hid); ears = D.V[D.B.body][D.B.ears[D.B.body] > .12]; clear = lambda q: ((ears - q) ** 2).sum(1).min() > (.0035 if hid == "F" else .0065) ** 2; P0 = np.array([q for q, h in zip(P0, hl) if h > -.001 and clear(q)])
    edge = []  # a row along the hairline itself, so that it is made of hairs
    for az in np.sort(rng.uniform(-1.35, 1.35, 110) if hid == "F" else rng.uniform(-1.12, 1.12, 110)):
        r = np.array([np.sin(az) * .3, 0, np.cos(az) * .3]); from mathutils import Vector
        y = np.interp(abs(az) / np.pi, *D.line) + rng.choice([-.0035, .0025, .0070]) + rng.normal(0, .0016); h = S.t.ray_cast(Vector(map(float, np.array([0, y, zc]) + r)), Vector(map(float, -r)))[0]
        if h is not None and (part_x is None or abs(h[0] - part_x) > .0012) and clear(h): edge.append(np.array(h))
    roots = [(p, 0) for p in P0] + [(p, 1) for p in edge]; roots.sort(key=lambda r: r[0][1] - .3 * r[0][2] if hid == "F" else r[0][1])
    def grow(p, ln, mid, tip, wide, ends, steps=6, dirn=None, tile=None, w0=.7):
        steps = steps if whole or steps > 6 else 3; path = [p]; q = p
        for i in range(steps):
            d = np.asarray(dirn(q, i / steps) if dirn else field(q)[0], float); a, N = S.on(q); d = d - (d @ N[0]) * N[0]; q = a[0] + d / max(np.linalg.norm(d), 1e-6) * ln / steps; path.append(S.on(q)[0][0])
            if not clear(path[-1]) and dirn is None: path[-1] = path[-2] + (path[-2] - path[max(0, len(path) - 3)]) * .15
        path = np.array(path); path[1:-1] = (path[:-2] + 2 * path[1:-1] + path[2:]) / 4; t = np.linspace(0, 1, steps + 1); o = np.interp(t, [0, .3, .75, 1], [.0008, mid * .8, mid, tip])
        c = rng.integers(0, 5) if tile is None else tile; ms.append(cards(S, path[None], None, wide, o, [(.502 + c / 16 + .002, .61, .5 + (c + 1) / 16 - .004, .995)])[0])
    brim = ey + .054
    for p, e in roots:
        d, ln, mid, tip, _, wide = field(p); k = rng.uniform(.9, 1.1) * (rng.uniform(.62, 1.12) if p[1] < ey + .02 else 1)
        if whole or p[1] < brim: grow(p, ln * k, mid * (1 - .45 * e) * rng.uniform(.75, 1.1), tip, wide * (rng.uniform(.45, .85) if e else 1), None, tile=rng.integers(5, 8) if e else None)
    if cut == "Mc" and whole:  # the long front, opening like a curtain
        for x in np.linspace(-.030, .034, 17):
            s = np.sign(x - part_x) or 1; p = S.on([x, top - .040, zf - .004])[0][0]; grow(p, .066 + .010 * rng.random(), .011, .006, .012, None, dirn=lambda q, t, s=s: (s * (.75 + .5 * t), -.75 + .2 * t, .2 - .6 * t))
    if hid == "F":  # soft strands beside the face
        for s in (1, -1):
            for k, (at, lg) in enumerate(((1.12, .105), (1.16, .072), (1.22, .088))):
                az = s * (at + rng.normal(0, .025)); y = np.interp(abs(az) / np.pi, *D.line) + .003; h = S.on([np.sin(az) * .075, y, zc + np.cos(az) * .085])[0][0]
                bend = rng.uniform(.7, 1.3); grow(h, lg * rng.uniform(.9, 1.1) * (1.15 if cut == "Fc" else 1), .004 + .002 * rng.random(), .003, .0075 - .001 * k, None, steps=9, dirn=lambda q, t, s=s, w=bend: (s * (-.30 + .75 * t) * w, -1.0, (.30 - .85 * t) * w), tile=rng.integers(5, 8))
    if cut == "Fb":  # a light fringe
        for x in np.linspace(-.046, .046, 26):
            p = S.on([x * .62, ey + .090 - 6 * x * x, zf - .01])[0][0]; grow(p, .061 + 13 * x * x + rng.uniform(-.005, .004), .0095, .0050, .0100, None, dirn=lambda q, t, x=x: (x * 9, -1.0, .1), tile=rng.integers(4, 8))
    m = L.weld(ms); m["src"] = D.near(m["V"]); part("strands", "hair", m, paint="hair", occ=False)


def lashes(D, long):
    """MakeHuman's lash strips, with UVs of our own: u along the lid, v from root to tip (upper half, lower half)."""
    B, V = D.B, D.V
    for s, sg in (("L", 1), ("R", -1)):
        for g, k in ((2, "up"), (1, "lo")):
            F = [tuple(f) for f in B.group(f"helper-{s.lower()}-eyelashes-{g}")]; ids = np.array(sorted({i for f in F for i in f})); re = {int(v): i for i, v in enumerate(ids)}
            root = L.spline(V[LASH_ROOT[k]] * [sg, 1, 1], 60); P = V[ids]
            d = np.linalg.norm(P[:, None] - root[None], axis=2); j = d.argmin(1); d = d.min(1)
            t = j / 59
            ln = d.max(); q = np.clip(d / ln, 0, 1)
            P = P + ((P - root[j]) * (0.15 if long and k == "up" else -0.30))
            m = L.rigid(dict(V=P, F=[tuple(re[i] for i in f) for f in F], FU=[tuple((0.02 + 0.96 * t[re[i]], (0.005 + 0.32 * q[re[i]]) if k == "up" else (0.34 + 0.15 * q[re[i]])) for i in f) for f in F]), "head")
            m["src"] = ids
            part(f"lash_{s}{k}", "lash", m, paint="lash", occ=False)


def limbs(D, arm_from=1.16, ratio=0.36):
    """Arms and hands: MakeHuman's own surface and UVs, thinned."""
    y = D.V[:, 1]
    a = D.inbody & (D.arm > 0.5) & (y < arm_from)
    ids, m = from_mask(D, a)
    m["FU"] = [tuple(limb_uv(u, v) for u, v in f) for f in m["FU"]]
    r = L.subdivide(m, 2); keep = np.where(r["V"][:, 1] < D.y["wrist"] + 0.02, 0.45, 1.0); keep[r["W"][:, [BI[f"{f}_2_{s}"] for s in "LR" for f in HU.FINGERS]].max(1) > 0.5] = 0.12  # (rounded first: the source's fingertips are boxes)
    p = part("limbs", "limb", L.decimate(r, ratio * 0.078, keep), hi=m)
    N, x = D.N[ids], np.abs(D.V[ids, 0]); W = D.B.W18; hand = D.V[ids, 1] < D.y["wrist"]; dors = np.clip(N[:, 0] * np.sign(D.V[ids, 0]) * 1.4, 0, 1)
    f1 = W[:, [BI[f"{f}_1_{s}"] for s in "LR" for f in HU.FINGERS]].sum(1)[ids]; f2 = W[:, [BI[f"{f}_2_{s}"] for s in "LR" for f in HU.FINGERS]]; tip = np.zeros(len(ids)); nail = np.zeros(len(ids))
    for k in range(10):  # the last 11 mm of each finger; the nail on its back
        w = f2[ids, k] > 0.5; s, f = "LR"[k // 5], HU.FINGERS[k % 5]; a = D.R[f"{f}_1_{s}"]; ax = D.V[ids][w].mean(0) - a; ax /= np.linalg.norm(ax); t = (D.V[ids] - a) @ ax; t = t.max() * 0 + t[w].max() - t
        q = np.clip(1.3 - t / 0.010, 0, 1) * w; tip = np.maximum(tip, q); c = D.V[ids][w & (t < 0.012)].mean(0); up = np.array([np.sign(a[0]), 0, 0]) if f != "thumb" else np.array([np.sign(a[0]) * 0.3, 0.25, 0.9]); up /= np.linalg.norm(up); nail = np.maximum(nail, w * (t < 0.0125) * (t > 0.0005) * (N @ up > 0.62))
    p["extra"] = dict(nail=nail, tip=tip, palm=hand * np.clip(-N[:, 0] * np.sign(D.V[ids, 0]) * 1.4, 0, 1), knuckle=np.clip(4 * f1 * (W[:, [BI["hand_L"], BI["hand_R"]]].sum(1)[ids] + f2[ids].sum(1)), 0, 1) * dors)


def limb_uv(u, v):
    """MakeHuman's layout → the limb map: hands take the lower half, the arms the upper."""
    if v > 0.79:
        return ((u - 0.355) / 0.42, 0.42 + (v - 0.795) / 0.21 * 0.58)
    if v < 0.5:   # arms: 0–0.27 and 0.49–0.76 × 0.09–0.28
        x = u / 0.27 * 0.48 if u < 0.38 else 0.52 + (u - 0.485) / 0.27 * 0.48
        return (x, (v - 0.09) / 0.2 * 0.4)
    return (0.0, 0.41)


# --------------------------------------------------------------------------------------------------- hard parts
class Skin:
    """A surface to lay straps and plates on (with its nearest-point query)."""
    def __init__(self, m):
        self.m, self.t = m, L.bvh(m)

    def on(self, P, off=0.0):
        from mathutils import Vector
        Q, N = [], []
        for p in np.atleast_2d(P):
            a, n, _, _ = self.t.find_nearest(Vector(map(float, p))); Q.append(a); N.append(n)
        Q, N = np.array(Q), np.array(N)
        return Q + N * off, N


def ribbon(path, N, width, thick, uv=(0, 0, 1, 1), crown=0.15):
    """A strap along `path` lying on normals N: rounded top, two edges, open underneath. u along, v across."""
    T = np.gradient(path, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    S = np.cross(N, T); S /= np.linalg.norm(S, axis=1, keepdims=True); U = np.cross(T, S)
    w = np.broadcast_to(np.asarray(width, float), (len(path),))[:, None] / 2
    prof = [(-1, -0.3), (-1, 0.75), (-0.9, 1), (0, 1 + crown), (0.9, 1), (1, 0.75), (1, -0.3)]
    P = np.array([path + S * w * a + U * thick * b for a, b in prof])
    return L.orient(L.grid(P, uv=uv, vs=np.array([0, 0.09, 0.15, 0.5, 0.85, 0.91, 1.0])), np.tile(U, (7, 1)))


def disc(c, n, up, r, prof, uv, seg=40):
    """A turned disc (boss, buckle): prof = [(radius 0..1, height m)…]; UV: seen from the front."""
    n = np.asarray(n, float) / np.linalg.norm(n); x = np.cross(up, n); x /= np.linalg.norm(x); y = np.cross(n, x)
    t = np.arange(seg) / seg * 2 * np.pi; rmax = max(p[0] for p in prof)
    P = np.array([[np.asarray(c) + (x * np.cos(a) + y * np.sin(a)) * r * k + n * h for a in t] for k, h in prof])
    g = L.grid(P, close_u=True); u0, v0, u1, v1 = uv
    # (UV radius follows the profile's length, so the edge keeps texels)
    s = np.concatenate([[prof[0][0]], prof[0][0] + np.cumsum([np.hypot(b[0] - a[0], (b[1] - a[1]) / r) for a, b in zip(prof, prof[1:])])]); s = s / s[-1] * 0.98
    fu = []
    for f in g["F"]:
        fu.append(tuple(((u0 + u1) / 2 + (u1 - u0) / 2 * s[i // seg] * np.cos(t[i % seg]), (v0 + v1) / 2 - (v1 - v0) / 2 * s[i // seg] * np.sin(t[i % seg])) for i in f))
    g["FU"] = fu
    return L.orient(g, np.tile(n, (len(g["V"]), 1)))


def ring_loft(R, ys, axis, rows, nu, uv, bone=None, span=None):
    """A band round a limb or the trunk: rows = [(y, offset, v)…] over a radial() field."""
    th = np.arange(nu) / nu * 2 * np.pi
    P = np.array([[(axis(y)[0] + np.sin(t) * r, y, axis(y)[1] + np.cos(t) * r) for t, r in zip(th, L.bilin(R, ys, th, np.full(nu, y)) + o)] for y, o, _ in rows])
    vs = np.array([r[2] for r in rows])
    mid = np.array([axis(y) for y, _, _ in rows]).mean(0)
    return L.orient(L.grid(P, close_u=True, uv=uv, vs=vs), lambda V: (V - [mid[0], 0, mid[1]]) * [1, 0, 1])


AT = 2048  # the armour atlas (px); rectangles as (x, y, w, h)
ISL = dict(plate=(8, 8, 1180, 1000), boot=(1200, 8, 840, 820), sole=(1200, 836, 420, 200), belt=(8, 1050, 2032, 130), bracer=(8, 1196, 900, 520),
           clasp=(920, 1196, 300, 300), buckle=(1230, 1196, 360, 360), strap=(8, 1730, 2032, 90), edge=(8, 1830, 2032, 90), collar=(8, 1930, 2032, 100),
           lace=(1600, 1196, 440, 520), welt=(1630, 836, 410, 200))


def uvr(name, pad=3):
    x, y, w, h = ISL[name]
    return ((x + pad) / AT, (y + pad) / AT, (x + w - pad) / AT, (y + h - pad) / AT)


def uvg(name, pad=2):
    x, y, w, h = GOLD[name]
    return ((x + pad) / 1024, (y + pad) / 1024, (x + w - pad) / 1024, (y + h - pad) / 1024)


def plate(D, top):
    """Breastplate: rings from the drum's centre out to the outline, a rolled bronze edge, on a leather backing."""
    trunk = dict(top); a = D.top_arm < 0.35
    trunk["F"] = [f for f in top["F"] if all(a[i] for i in f)]
    ys = np.linspace(0.93, 1.33, 60); axis = lambda y: (0.0, 0.025)  # noqa: E731
    R = L.radial(L.bvh(trunk), ys, axis, 128)
    R = L.blur((R + R[:, (-np.arange(128)) % 128]) / 2, 14)
    # a heroic chest under metal: fuller at the breast, tucked at the ribs
    th = np.arange(128) / 128 * 2 * np.pi; Y = ys[:, None]
    f = np.exp(-((Y - 1.175) / 0.075) ** 2) * (np.exp(-(((th + np.pi) % (2 * np.pi) - np.pi) / 1.0) ** 2))[None]
    R = R + 0.008 * f
    tt = np.arange(65) / 128 * 2 * np.pi; xz = np.stack([np.sin(tt), np.cos(tt)], 1)[None] * R[:, :65, None]  # developed by true length round the chest
    arc = np.concatenate([np.zeros((len(ys), 1)), np.cumsum(np.linalg.norm(np.diff(xz, axis=1), axis=2), 1)], 1); D.half = float(np.interp(1.075, ys, arc[:, -1]))

    def at(s, y, off):
        s, y = np.broadcast_arrays(np.asarray(s, float), np.asarray(y, float)); f = np.interp(y, ys, np.arange(len(ys))); j = np.minimum(f.astype(int), len(ys) - 2); f = f - j
        t = np.array([np.interp(abs(a), arc[i] * (1 - w) + arc[i + 1] * w, tt) * np.sign(a) for a, i, w in zip(s.ravel(), j.ravel(), f.ravel())]).reshape(s.shape); r = L.bilin(R, ys, t, np.clip(y, ys[0], ys[-1])) + off
        return np.stack([np.sin(t) * r, np.asarray(y), 0.025 + np.cos(t) * r], -1)
    half = L.spline(PLATE, 45); out = np.vstack([half, (half * [-1, 1])[-2:0:-1]]); n = len(out)
    rs = np.array([0.001, .08, .15, .22, .29, .36, .43, .5, .56, .62, .68, .74, .8, .85, .89, .925, .955, .98, 1.0])
    d = out - PC; nrm = np.roll(out, -1, 0) - np.roll(out, 1, 0); nrm = np.stack([-nrm[:, 1], nrm[:, 0]], 1); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
    if (nrm * d).sum() < 0:
        nrm = -nrm
    # near the centre the rings are circles (the drum), outward they take the plate's outline
    ang = np.arctan2(d[:, 0], d[:, 1]); circ = np.stack([np.sin(ang), np.cos(ang)], 1) * 0.105
    rows, flat = [], []
    for r in rs:
        w = HU.smooth01((r - 0.45) / 0.5); q = PC + circ * (r / 0.55) * (1 - w) + d * r * w if r < 0.95 else PC + d * r
        flat.append(q); rows.append(at(q[:, 0], q[:, 1], 0.0125))
    for e, o in ((0.0016, 0.0118), (0.0026, 0.0095), (0.0024, 0.0065), (0.0005, 0.0045)):  # the edge rolls over: 6–7 mm of metal and air
        q = out + nrm * e; flat.append(q); rows.append(at(q[:, 0], q[:, 1], o))
    P, Q = np.array(rows), np.array(flat); x0, y0, x1, y1 = PLATE_BOX; u0, v0, u1, v1 = uvr("plate", 0)
    g = L.grid(P, close_u=True); Q = Q.reshape(-1, 2)
    uv = np.stack([u0 + (Q[:, 0] - x0) / (x1 - x0) * (u1 - u0), v0 + (y1 - Q[:, 1]) / (y1 - y0) * (v1 - v0)], 1)
    g["FU"] = [tuple(map(tuple, uv[list(f)])) for f in g["F"]]
    out_ = lambda V: (V - [0, 0, 0.025]) * [1, 0, 1]  # noqa: E731
    L.rigid(L.orient(g, out_), "spine"); part("plate", "armour", g)
    # the leather backing shows 9 mm past the metal, stitched
    rows = [at(*(out + nrm * e).T, o) for e, o in ((-0.012, 0.0045), (0.006, 0.0045), (0.0095, 0.004), (0.0105, 0.0025), (0.0102, 0.0))]
    b = L.rigid(L.grid(np.array(rows), close_u=True, uv=uvr("edge"), vs=np.array([0, .72, .86, .94, 1])), "spine"); L.orient(b, out_); part("backing", "armour", b, paint="edge")
    return at


def straps(D, top, at):
    """Shoulder straps from the plate over to the back, and the harness round the ribs."""
    S = Skin(top); ms = []
    p = L.spline([at(0.093, 1.272, 0.012), (0.098, 1.33, 0.045), (0.098, 1.345, 0.0), (0.09, 1.30, -0.06), (0.06, 1.2, -0.1), (0.035, 1.09, -0.09)], 22)
    q, N = S.on(p, 0.003); q[:2] = p[:2] + N[:2] * 0.0035
    for _ in range(3):
        q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4; N[1:-1] = (N[:-2] + N[1:-1] + N[2:]) / 3
    r = ribbon(q, N, 0.034, 0.0035, uv=uvr("strap")); ms += [r, L.mirror(r)]
    t = np.linspace(0.185, 2 * D.half - 0.185, 34); t = np.where(t > D.half, t - 2 * D.half, t); y = np.full(34, 1.075)
    c = at(t, y, 0.004); c2 = at(t, y, 0.02); N = c2 - c; N /= np.linalg.norm(N, axis=1, keepdims=True)
    ms.append(ribbon(c, N, 0.036, 0.0035, uv=uvr("strap")))
    m = L.weld(ms); L.near_w(m, top); m["W"][:] = 0; m["W"][:, BI["spine"]] = 1
    part("straps", "armour", m, paint="strap")


def bracer(D, R, ys, axis, y0, y1, mat="armour", uv=None, nu=30, off=0.004, flare=0.006, bulge=0.0):
    lv = [(0, 0.0005, 0), (0, 0.6, .012), (.006, 1.0, .03), (.02, 1.05, .05), (.045, 1.0, .075), (.1, .95, .12), (.2, .95, .22), (.35, .95, .36), (.5, .95, .5), (.65, .95, .64),
          (.8, .95, .78), (.9, .95, .88), (.955, 1.0, .925), (.98, 1.05, .95), (.994, 1.0, .97), (1, .6, .988), (1, 0.0005, 1)]
    rows = [(y0 + (y1 - y0) * a, off * b + flare * max(a - 0.35, 0) ** 1.4 * (b > 0.01) + bulge * np.sin(np.pi * a), 1 - v) for a, b, v in lv]
    return L.rigid(ring_loft(R, ys, axis, rows, nu, uv or uvr("bracer")), "forearm_L")


def upper(D, levels, lift_, uv, off=0.0065, nth=30):
    """A shoe's upper: a smooth last over leg and foot, as a fan of sections from the shaft round the heel to the toe."""
    V = D.V
    ids, m = from_mask(D, D.inbody & (D.leg > 0.5) & (V[:, 0] > 0) & (V[:, 1] < 0.42))
    N = L.normals(m); m["V"] = m["V"] + N * off
    last = m
    tree = L.bvh(last); P = last["V"]; cx = 0.095
    zt, zh = P[P[:, 1] < 0.09, 2].max(), P[P[:, 1] < 0.09, 2].min()
    ysole = 0.020
    piv = np.array([cx, 0.100, zh + 0.086])  # the sections turn about the instep: level round the shaft, upright over the toes
    secs = [(np.array([cx, yy, 0.002]), 0.0) for yy in levels]
    secs += [(None, a) for a in np.linspace(0, 90, 10)]
    zz = np.linspace(piv[2] + 0.012, zt - 0.003, 11); secs += [(np.array([cx, 0.056 - 0.026 * k, z]), 90.0) for k, z in zip(np.linspace(0.05, 1, 11), zz)]
    from mathutils import Vector
    rows = []; th = np.arange(nth) / nth * 2 * np.pi
    for c, a in secs:
        a = np.radians(a); e2 = np.array([0, np.sin(a), np.cos(a)]); c = piv - e2 * 0.042 if c is None else c; ray = []
        for t in th:
            d = np.array([1.0, 0, 0]) * np.sin(t) + e2 * np.cos(t); best = 0
            for _ in range(4):
                h = tree.ray_cast(Vector(c + d * (best + 1e-4)), Vector(d), 0.2)
                if h[0] is None:
                    break
                best = float((np.array(h[0]) - c) @ d)
            ray.append(best)
        rows.append((c, e2, np.array(ray)))
    R = np.array([r[2] for r in rows]); R[R == 0] = np.nan
    for j in range(len(R)):
        b = np.isnan(R[j])
        if b.any():
            R[j, b] = np.interp(np.arange(nth)[b], np.arange(nth)[~b], R[j, ~b], period=nth) if (~b).any() else 0.03
    R = L.blur(R, 3)
    G = np.array([c + (np.sin(th)[:, None] * [1.0, 0, 0] + np.cos(th)[:, None] * e2) * r[:, None] for (c, e2, _), r in zip(rows, R)])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(G.mean(1), axis=0), axis=1))])
    # shaft: a looser top with a folded cuff; the foot part stands on the sole
    lift = np.clip((G[..., 1] - 0.2) / 0.13, 0, 1); c0 = np.array([cx, 0, 0.0]); rad = G - c0; rad[..., 1] = 0
    G = G + rad / np.maximum(np.linalg.norm(rad, axis=-1, keepdims=True), 1e-6) * (lift_ * lift)[..., None]
    G[..., 1] = np.maximum(G[..., 1], ysole - 0.004)
    toe = G[-1].mean(0) + [0, 0, 0.009]; toe[1] = 0.034
    cap = [G[-1] * (1 - k) + toe * k + [0, 0, z] for k, z in ((0.35, 0.0045), (0.68, 0.0035), (0.998, 0.0))]
    inner = [G[0] + (-rad[0] / np.linalg.norm(rad[0], axis=1, keepdims=True)) * a + [0, b, 0] for a, b in ((0.0075, -0.03), (0.007, 0.0015), (0.0035, 0.0045))]
    G = np.array(inner + list(G) + cap); s = np.concatenate([[-0.035, -0.008, -0.003], s, s[-1] + np.array([.008, .015, .021])]); s = (s - s[0]) / (s[-1] - s[0])
    up = L.grid(G, close_u=True, uv=uv, vs=s)
    L.orient(up, (G - G.mean(1, keepdims=True)).reshape(-1, 3))
    return up, P, ids, zt, zh, cx


def boot(D):
    """Riding boot: the upper, a welted sole with a heel, two buckled straps."""
    from mathutils import Vector
    V = D.V; up, P, ids, zt, zh, cx = upper(D, (.335, .328, .31, .285, .26, .235, .21, .185, .165, .145, .125), 0.011, uvr("boot"))
    # sole: the outline of the upper near the ground
    Q = P[(P[:, 1] < 0.05)][:, [0, 2]]; ctr = np.array([cx + 0.002, (zt + zh) / 2]); nt = 40
    prof = []
    for t in np.arange(nt) / nt * 2 * np.pi:
        d = np.array([np.sin(t), np.cos(t)]); prof.append(np.max((Q - ctr) @ d))
    prof = np.array(prof); t = np.arange(nt) / nt * 2 * np.pi
    for _ in range(2):
        prof = (np.roll(prof, 1) + 2 * prof + np.roll(prof, -1)) / 4
    # (support function → outline points: the hull of the foot)
    dp = (np.roll(prof, -1) - np.roll(prof, 1)) / (4 * np.pi / nt)
    O = ctr + np.stack([np.sin(t) * prof + np.cos(t) * dp, np.cos(t) * prof - np.sin(t) * dp], 1)
    n2 = np.stack([np.sin(t), np.cos(t)], 1); heel = np.clip((O[:, 1] - (zh + 0.075)) / 0.006, 0, 1); arch = np.exp(-((O[:, 1] - (zh + 0.095)) / 0.022) ** 2)
    def ring(e, yy, k=1.0):
        q = ctr + (O - ctr) * k + n2 * e
        return np.stack([q[:, 0], np.broadcast_to(yy, (nt,)), q[:, 1]], 1)
    up_y = 0.007 * arch
    rr = [ring(-0.006, 0.0235), ring(0.0030, 0.0235), ring(0.0042, 0.0222), ring(0.0044, 0.0175), ring(0.0036, 0.0165), ring(0.0036, 0.0015 + up_y), ring(0.0022, 0 + up_y), ring(0, 0 + up_y, 0.72), ring(0, 0 + up_y, 0.02)]
    sole = L.grid(np.array(rr), close_u=True, uv=uvr("welt"), vs=np.array([0, .16, .22, .36, .42, .74, .8, .9, 1]))
    L.orient(sole, lambda V: (V - [ctr[0], 0, ctr[1]]) * [1, 0, 1])
    # two buckled straps: over the instep, and round the top of the shaft
    S = Skin(up); st = []
    for hh, tilt in ((0.112, 0.75), (0.292, 0.0)):
        a = np.linspace(0, 2 * np.pi, 30); c = np.array([cx, hh, 0.012 if tilt == 0 else 0.03])
        ring_p = np.stack([c[0] + np.sin(a) * 0.2, c[1] + np.cos(a) * 0.2 * tilt * 0.55, c[2] + np.cos(a) * 0.2], 1)
        pts = []
        for p in ring_p:
            dv = p - c; dv /= np.linalg.norm(dv); h = S.t.ray_cast(Vector(c + dv * 0.2), Vector(-dv), 0.25); pts.append(np.array(h[0]) + dv * 0.0008)
        pts = np.array(pts); nn = pts - c; nn /= np.linalg.norm(nn, axis=1, keepdims=True); st.append(ribbon(pts, nn, 0.02, 0.003, uv=uvr("strap")))
        k = 7; st_b = pts[k] + nn[k] * 0.004  # the buckle sits outside
        D.buckles = getattr(D, "buckles", []) + [(st_b, nn[k])]
    m = L.weld(st)
    leg = dict(V=V[ids], W=D.B.W18[ids])
    for q in (up, sole, m):
        L.near_w(q, leg, 12)
        k = HU.smooth01((q["V"][:, 1] - 0.075) / 0.06)[:, None]; W = np.zeros_like(q["W"]); W[:, [BI["shin_L"]]] = k; W[:, [BI["foot_L"]]] = 1 - k; q["W"] = W
    sole["W"][:] = 0; sole["W"][:, BI["foot_L"]] = 1
    bk = []
    for c, n in D.buckles:
        b = disc(c, n, (0, 1, 0), 0.0135, [(0.02, .0035), (.35, .0033), (.6, .0025), (.72, .003), (.9, .0032), (1, .002), (1.02, -.002)], uvr("clasp"), 16)
        L.rigid(b, "shin_L" if c[1] > 0.2 else "foot_L"); bk.append(b)
    part("boots", "armour", L.weld([up, L.mirror(up)]), paint="boot"); part("soles", "armour", L.weld([sole, L.mirror(sole)]), paint="welt")
    part("boot_straps", "armour", L.weld([m, L.mirror(m)]), paint="strap"); part("boot_buckles", "armour", L.weld(bk + [L.mirror(b) for b in bk]), paint="clasp")


# ----------------------------------------------------------------------------------------------------- hat, cape
def hat(D, tilt=-10.0):
    """Nón lá: outer leaves and inner hoops on one cone wall, a bamboo rim, a silk chin strap. Four equal quarters
    share the map (u: 90° of the cone, v: outside 0–0.56, rim, inside 0.62–1)."""
    top, zf, zb, zc, ey = D.head_box; r0, h0 = 0.198, 0.158; nu, nr = 56, 13
    c = np.array([0, top + 0.024, zc - 0.004]); a = np.radians(tilt)
    t = np.arange(nu) / nu * 2 * np.pi; k = np.linspace(0.006, 1, nr)
    hoop = lambda q: 0.0012 * np.abs(np.sin(q * np.pi * 15)) ** 0.5  # noqa: E731
    rows, vs = [], []
    for q in k:
        rows.append((r0 * q, -h0 * q ** 0.97 + 0.034, 0)); vs.append(0.005 + 0.545 * q)
    for dr, dy, v in ((0.0022, -0.001, .565), (0.0034, -0.0032, .575), (0.0022, -0.0056, .59), (-0.0012, -0.006, .60), (-0.004, -0.0042, .612)):
        rows.append((r0 + dr, -h0 + 0.034 + dy, 0)); vs.append(v)
    for q in k[::-1][1::2]:
        rows.append((r0 * q - 0.001, -h0 * q ** 0.97 + 0.034 - 0.0045, 0)); vs.append(0.625 + 0.37 * (1 - q))
    P = np.array([[(np.sin(b) * r, y, np.cos(b) * r) for b in t] for r, y, _ in rows])
    R = np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]]); P = P @ R.T + c
    m = L.grid(P, close_u=True, vs=np.array(vs))
    m["FU"] = [tuple(((u * 4 - np.floor(min(x[0] for x in f) * 4 + 1e-6)) * 0.98 + 0.01, v * 0.93) for u, v in f) for f in m["FU"]]
    ow = np.zeros((len(m["V"]), 3)); ow[:nu * nr] = np.array([0, 1.0, 0]); L.orient(m, ow)
    L.rigid(m, "head"); part("hat", "hat", m)
    for n, p in PARTS.items():  # the hat presses the hair down
        if p["mat"] == "hair" and os.environ.get("HEAD") != "1":
            q = (p["lo"]["V"] - c) @ R; lim = -h0 * (np.hypot(q[:, 0], q[:, 2]) / r0) ** 0.97 + 0.034 - 0.0085; q[:, 1] = np.minimum(q[:, 1], lim); p["lo"]["V"] = q @ R.T + c
    # chin strap: from the hat's inside down past the cheeks, tied under the chin
    hd = PARTS["head"]["lo"]; S = Skin(hd)
    chin = D.V[(np.abs(D.V[:, 0]) < 0.012) & (D.headw > 0.5) & D.inbody & (D.V[:, 2] > zc + 0.03) & (D.V[:, 1] < ey - 0.09)]
    chin = chin[chin[:, 2] > chin[chin[:, 1] < chin[:, 1].min() + 0.03][:, 2].max() - 0.022]; cy = float(chin[:, 1].min()) + 0.004; cz = float(chin[chin[:, 1] < cy + 0.004][:, 2].max()) - 0.016
    ctl = [(0.098, ey + 0.062, zc + 0.012), (0.084, ey + 0.02, zc + 0.020), (0.074, ey - 0.03, zc + 0.026), (0.058, ey - 0.075, zc + 0.036), (0.03, cy - 0.006, cz - 0.012), (0, cy - 0.010, cz - 0.003)]
    p = L.spline(ctl, 26); q, N = S.on(p, 0.0012)
    far = np.linalg.norm(p - q, axis=1); w = np.clip((np.arange(26) - 3) / 5, 0, 1)[:, None]
    side = np.array([(1.0, 0, 0.15)] * 26); q = p * (1 - w) + q * w; N = side * (1 - w) + N * w
    for _ in range(4):
        q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4; N[1:-1] = (N[:-2] + N[1:-1] + N[2:]) / 3
    N /= np.linalg.norm(N, axis=1, keepdims=True); sil = (0.01, 0.945, 0.99, 0.992)
    r = ribbon(q, N, 0.0085, 0.0009, uv=sil, crown=0.0); ms = [r, L.mirror(r)]
    kn = q[-1] + [0, -0.003, 0.004]
    for sg in (1, -1):  # a flat bow: two loops, two tails
        t = np.linspace(0, 1, 12)
        lp = np.stack([sg * 0.026 * np.sin(np.pi * t) ** 0.8, -0.004 * t + 0.010 * np.sin(2 * np.pi * t) - 0.006 * np.sin(np.pi * t), 0.006 * np.sin(np.pi * t)], 1) + kn
        if D.long:
            ms.append(ribbon(lp, np.tile([0, 0.3, 1.0], (12, 1)), 0.008 + 0.003 * np.sin(np.pi * t), 0.0008, uv=sil, crown=0))
            tl = np.stack([sg * (0.004 + 0.016 * t + 0.003 * np.sin(5 * t)), -0.062 * t, 0.004 + 0.004 * np.sin(4 * t + sg) + 0.012 * t], 1) + kn
            ms.append(ribbon(tl, np.tile([0.2 * sg, 0.1, 1.0], (12, 1)), 0.0085, 0.0008, uv=sil, crown=0))
    knot = disc(kn, (0, 0, 1), (0, 1, 0), 0.0055, [(0.05, .005), (.6, .004), (1, .0005), (.9, -.003)], sil, 12); ms.append(knot)
    s = L.weld(ms); L.rigid(s, "head"); s["W"][:, BI["head"]] = 1
    part("strap", "hat", s, paint="hat")
    D.hat_c, D.hat_R = c, R




def cape(D, colliders, clasp, back):
    """The flag as a cape: cut flat, gathered between the clasps round the back of the neck, draped by Blender's cloth
    solver over the dressed body with a light breeze. UV = the flat cut, so the star is a true star on the cloth."""
    nu, nv, Lh = CAPE["nu"], CAPE["nv"], CAPE["length"]; u = np.linspace(-1, 1, nu); v = np.linspace(0, 1, nv)
    w = (CAPE["top"] + (CAPE["bottom"] - CAPE["top"]) * v ** 0.85) / 2
    flat = np.array([[(-a * ww, -b * Lh, 0) for a in u] for b, ww in zip(v, w)]).reshape(-1, 3)
    path = L.spline([clasp, *back, np.array(clasp) * [-1, 1, 1]], nu)  # his left (+x) clasp → round behind → his right
    P = np.zeros((nv, nu, 3)); ph = np.linspace(0, 1, nu) * np.pi * 2 * 6.5
    out = path - [0, 0, path[:, 2].max()]; out[:, 1] = 0; dirs = np.stack([path[:, 0] * 1.2, np.zeros(nu), -np.ones(nu) * 0.12 - np.abs(path[:, 2] - path[:, 2].min()) * 0.0], 1)
    for j, b in enumerate(v):
        s = b * Lh; q = path.copy()
        back_x = np.linspace(1, -1, nu) * (0.17 + 0.20 * b)
        bl = HU.smooth01(b / 0.14)
        q[:, 0] = path[:, 0] * (1 - bl) + back_x * bl
        q[:, 2] = path[:, 2] * (1 - bl) + (-0.135 - 0.10 * b + 0.022 * np.sin(ph) * min(1, b * 5)) * bl
        q[:, 1] = path[:, 1] * (1 - bl) + (path[:, 1].max() - s * 0.98) * bl
        P[j] = q
    pin = np.zeros((nv, nu)); pin[0] = 1; pin[1] = 0.35
    m = L.grid(P); m["FU"] = [tuple((flat[i][0] * -1 / 1.0 + 0.5, -flat[i][1] / 1.0 + 0.0075) for i in f) for f in m["F"]]
    L.rigid(m, "spine")
    # 1.0 m of cloth across the whole map, both ways
    out = L.simulate(m, colliders, frames=70, pin=pin.ravel(), rest=flat, mass=0.18, stiff=25, bend=0.25, wind=((0.1, 0.1, -1.0), 25.0), dist=0.006, quality=7, self_col=True)
    L.orient(out, np.tile([0, 0, -1.0], (len(out["V"]), 1)))
    p = part("cape", "cape", out, occ=False); p["extra"] = dict(flat=flat[:, :2], pin=pin.ravel()); p["dims"] = (nu, nv)


FAR = dict(brow=0, strands=0, hat=.3, head=.3, cape=0, lash=0, clasps=.25, ponytail=.3, strap=.15, boot_buckles=0)


# LOD0: shapes built finer than they need to ship keep their full mesh only for the normal map
THIN = dict(hair0=.45, hair1=.45, hair2=.45, hair3=.45, plate=.7, bracers=.65, boots=.75, clasps=.6, buckle=.6, boot_straps=.75, boot_buckles=.6, shoes=.6, cuffs=.65, yoke=.6, collar=.8, soles=.8, belt=.8)


def far(n, p):
    """The lighter level: the same surfaces thinned; lashes, inner hair shells and buckles go."""
    r = FAR.get(n, FAR.get(n.split("_")[0], .22))
    if n == "cape" or n.startswith("panel"):  # every other thread of the weave
        nu, nv = p["dims"]; m = p["lo"]; g = np.arange(nu * nv).reshape(nv, nu)[:: 3 if n == "cape" else 4, :: 4 if n == "cape" else 3]; uv = dict(zip([i for f in m["F"] for i in f], [q for f in m["FU"] for q in f]))
        F = [(g[j, i], g[j, i + 1], g[j + 1, i + 1], g[j + 1, i]) for j in range(g.shape[0] - 1) for i in range(g.shape[1] - 1)]
        q = dict(V=m["V"], F=F, FU=[tuple(uv[i] for i in f) for f in F], W=m["W"]); return L.orient(q, L.normals(m))
    return L.decimate(p["lo"], r) if r else None


def save(path, meta):
    """Low meshes split along UV seams, triangulated; AO on both levels."""
    tree = L.bvh(L.weld([p["hi"] or p["lo"] for n, p in PARTS.items() if p["occ"]])); d = {}
    for n, p in PARTS.items():
        if n in THIN:
            p["hi"] = p["hi"] or p["lo"]; p["lo"] = L.decimate(p["lo"], THIN[n])
        p["far"] = far(n, p)
        for lv in ("lo", "hi", "far"):
            m = p[lv]
            if m is None:
                continue
            N = L.normals(m); occ = L.ao(m, tree) if lv == ("hi" if p["hi"] else "lo") and n != "cape" and not n.startswith(("lash", "eye")) else np.ones(len(m["V"]))
            key, vi, uv, T = {}, [], [], []
            for f, u in zip(m["F"], m["FU"]):
                ix = []
                for i, q in zip(f, u):
                    k = (int(i), round(float(q[0]), 6), round(float(q[1]), 6))
                    if k not in key:
                        key[k] = len(vi); vi.append(int(i)); uv.append(q)
                    ix.append(key[k])
                T += [(ix[0], ix[a], ix[a + 1]) for a in range(1, len(ix) - 1)]
            vi = np.array(vi)
            d.update({f"{n}|{lv}|V": m["V"][vi], f"{n}|{lv}|N": N[vi], f"{n}|{lv}|UV": np.array(uv), f"{n}|{lv}|T": np.array(T), f"{n}|{lv}|W": m["W"][vi], f"{n}|{lv}|AO": occ[vi]})
            if lv == "lo" and "src" in m:
                d[f"{n}|lo|src"] = np.asarray(m["src"])[vi]
            if lv == ("lo" if p["hi"] is None else "hi"):  # (masks ride on the painted level)
                for k, a in (p.get("extra") or {}).items():
                    d[f"{n}|lo|x_{k}"] = np.asarray(a)[vi]
        d[f"{n}|mat"], d[f"{n}|paint"] = p["mat"], p["paint"]
        print(f"  {n:14s} {p['mat']:8s} {len(d[f'{n}|lo|T']):6d} tris")
    print("total", *(f"{lv} {sum(len(d[k]) for k in d if k.endswith(f'|{lv}|T'))}" for lv in ("lo", "far")), "tris")
    d.update({"meta|" + k: v for k, v in meta.items()})
    np.savez(path, **d)


def morphs(D, scale):
    return {"morph_" + k: np.vstack([v, np.zeros((1, 3))]) for k, v in HU.morph_deltas(1 / scale).items()}


# --------------------------------------------------------------------------------------------------- the two heroes
def suit_uv(m, legs):
    """MakeHuman's trunk and leg islands → the suit map (the legs moved down, so both layers have their own texels)."""
    m["FU"] = [tuple(((u - 0.105) / 0.555, (v - 0.03 + (0.085 if legs else 0)) / 0.92) for u, v in f) for f in m["FU"]]
    return m


def without(body, arm, below):
    """The body without its hands and forearms, which rest against the thighs and would catch the cloth."""
    ok = ~((arm > 0.4) & (body["V"][:, 1] < below)); f = [f for f in body["F"] if ok[list(f)].all()]
    return dict(body, F=f, FU=[((0, 0),) * len(q) for q in f])


def hero_m(D, body):
    y = D.y
    # trousers: roomy at the thigh, gathered into the boots
    ids, tr = shell(D, D.bottom(0.945, 0.25), lambda P: 0.0075 + 0.007 * np.exp(-((P[:, 1] - 0.385) / 0.035) ** 2) - 0.004 * np.clip((P[:, 1] - 0.80) / 0.04, 0, 1) - 0.0045 * np.clip((0.35 - P[:, 1]) / 0.02, 0, 1), 8)
    tr = cut(L.subdivide(tr, 2), 0.314, True)
    pin = (tr["V"][:, 1] > 0.79) * 1.0 + (tr["V"][:, 1] < 0.345) * 1.0
    tr = L.simulate(tr, [without(body, D.arm[D.B.body], 1.3)], 30, np.clip(pin, 0, 1), shrink=-0.035, stiff=22, bend=2.5, mass=0.3, gravity=0.5)
    tr = L.smooth(suit_uv(tr, True), 4); q = tr["V"]; k = np.exp(-(q[:, 0] / 0.075) ** 4 - ((q[:, 1] - 0.80) / 0.075) ** 4) * (q[:, 2] > 0); tr["V"] = q + (L.smooth(tr, 90)["V"] - q) * k[:, None]  # (cloth spans the front, plain)
    tr = cut(tr, 0.86, False)
    part("trousers", "suit", L.decimate(tr, 0.09), hi=tr, paint="suit")
    # tunic: short sleeves, skirt split at the sides, belted
    ids, tp = shell(D, D.top(0.765, 1.03, neck=0.012, front_drop=0.012), 0.0095, 8)
    tp = L.subdivide(tp, 2); arm = tp["W"][:, [BI[b] for b in ("upperarm_L", "forearm_L", "upperarm_R", "forearm_R", "hand_L", "hand_R")]].sum(1)
    tp = cut(tp, 1.098, True, arm > 0.5); arm = tp["W"][:, [BI[b] for b in ("upperarm_L", "forearm_L", "upperarm_R", "forearm_R", "hand_L", "hand_R")]].sum(1)
    tp = cut(tp, 0.80, True); arm = tp["W"][:, [BI[b] for b in ("upperarm_L", "forearm_L", "upperarm_R", "forearm_R", "hand_L", "hand_R")]].sum(1)
    P = tp["V"]; ax = np.where(P[:, 0] > 0, 0.16, -0.16)
    pin = np.where((P[:, 1] > 1.27) | (np.abs(P[:, 1] - 0.925) < 0.018) | (P[:, 1] < 0.808), 1.0, 0.0); pin = np.maximum(pin, ((arm > 0.5) & (P[:, 1] < 1.106)) * 1.0)
    tp = L.simulate(tp, [without(body, D.arm[D.B.body], 1.05)], 30, pin, shrink=-0.03, stiff=22, bend=2.5, mass=0.3, gravity=0.5)
    tp = L.smooth(tp, 7)
    # the belt draws the cloth in
    k = np.exp(-((tp["V"][:, 1] - 0.925) / 0.022) ** 2)[:, None] * 0.03; tp["V"] = tp["V"] - (tp["V"] - [0, 0, 0.03]) * [1, 0, 1] * k
    suit_uv(tp, False); D.top_arm = arm
    at = plate(D, tp); straps(D, tp, at)
    lo = L.cull(hem(L.decimate(tp, 0.085), 0.003), PARTS["plate"]["lo"], 0.024, 1.6); part("tunic", "suit", lo, hi=tp, paint="suit")
    # collar: a low standing band over the neckline
    nk = lambda yy: (0.0, 0.0215 + (yy - 1.33) * 0.35)  # noqa: E731
    ys = np.linspace(1.27, 1.40, 30); B = dict(V=D.V, F=[f for f in D.B.body_faces if D.headw[list(f)].min() > 0.2 or D.V[list(f), 1].min() > 1.27], W=D.B.W18)
    B["F"] = [f for f in B["F"] if D.arm[list(f)].max() < 0.3]; B["FU"] = [()] * len(B["F"])
    ys = np.linspace(1.29, 1.385, 20); R = L.blur(np.clip(L.radial(L.bvh(B), ys, nk, 64), 0.03, 0.075), 5)
    rows = [(1.292, .026, 1), (1.304, .019, .93), (1.316, .0125, .84), (1.326, .0085, .8), (1.338, .0062, .55), (1.35, .0058, .3), (1.3575, .006, .14), (1.3595, .0045, .06), (1.358, .002, .0)]
    dip = ring_loft(R, ys, nk, rows, 44, uvr("collar")); V = dip["V"]; V[:, 1] -= 0.012 * np.clip((V[:, 2] - 0.02) / 0.06, 0, 1) ** 1.0
    L.near_w(dip, dict(V=D.V[D.inbody], W=D.B.W18[D.inbody]), 10); part("collar", "armour", dip)
    # belt and buckle
    ys = np.linspace(0.86, 0.99, 24); ax = lambda yy: (0.0, 0.03)  # noqa: E731
    trunk = dict(tp); trunk["F"] = [f for f in tp["F"] if arm[list(f)].max() < 0.3]
    R = L.blur(L.radial(L.bvh(trunk), ys, ax, 96), 8); y0, y1 = 0.901, 0.949
    b = ring_loft(R, ys, ax, [(y0, -.003, 1), (y0, .003, .93), (y0 + .003, .0052, .87), (y0 + .012, .0056, .7), (.925, .0056, .5), (y1 - .012, .0056, .3), (y1 - .003, .0052, .13), (y1, .003, .07), (y1, -.003, 0)], 64, uvr("belt"))
    L.rigid(b, "hips"); b["W"][:, BI["hips"]] = 0.75; b["W"][:, BI["spine"]] = 0.25; part("belt", "armour", b)
    zf = float(L.bilin(R, ys, [0.0], [0.925])[0]) + 0.03
    BK = [(0.02, .0085), (.12, .0085), (.2, .0072), (.32, .0062), (.45, .0062), (.6, .0062), (.72, .0062), (.8, .0066), (.86, .0082), (.93, .0084), (.98, .0066), (1.0, .003), (1.0, -.004)]
    m = disc((0, .925, zf + .003), (0, 0.0, 1), (0, 1, 0), .037, BK, uvr("buckle"), 32); L.rigid(m, "hips"); m["W"] = b["W"][:1].repeat(len(m["V"]), 0); part("buckle", "armour", m)
    # bracers
    fa = dict(V=D.V, F=[f for f in D.B.body_faces if D.arm[list(f)].min() > 0.6 and D.V[list(f), 0].min() > 0], W=D.B.W18, FU=[])
    ys = np.linspace(0.78, 1.02, 40); axa = lambda yy: (0.16, 0.0149)  # noqa: E731
    R = L.blur(L.radial(L.bvh(fa), ys, axa, 64), 5)
    br = bracer(D, R, ys, axa, 0.812, 0.962); part("bracers", "armour", L.weld([br, L.mirror(br)]), paint="bracer")
    boot(D)
    # clasps on the shoulder straps, where the cape hangs
    c = at(0.098, 1.268, 0.021); n = at(0.098, 1.268, 0.04) - c; cl = disc(c, n, (0, 1, 0), 0.021, [(p[0], p[1] * 0.75) for p in BK], uvr("clasp"), 24)
    L.rigid(cl, "spine"); part("clasps", "armour", L.weld([cl, L.mirror(cl)]), paint="clasp")
    limbs(D)
    return c


if __name__ == "__main__":
    import bpy
    hid, out = sys.argv[sys.argv.index("--") + 1:][:2]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    b = BODY[hid]; V, sc = HU.fit(dict(HU.REF, **b["macro"]), extra={**b["extra"], **FACES[hid][FACE]}); D = HU.Dresser(V); D.canon, marks = plain(hid); meta = lambda c: dict(id=hid, face=FACE, **marks, scale=HEIGHT[hid], rest=np.array([HU.skeleton()["rest"][q] for q in HU.BONES]), bones=np.array(HU.BONES), clasp=np.asarray(c), **morphs(D, sc))  # noqa: E731
    body = dict(V=V[D.B.body].copy(), F=[], FU=[], W=D.B.W18[D.B.body]); re = {int(v): k for k, v in enumerate(D.B.body)}
    body["F"] = [tuple(re[int(i)] for i in f) for f in D.B.body_faces]; body["FU"] = [((0, 0),) * len(f) for f in body["F"]]
    D.long = hid == "F"; head(D, hid)
    if os.environ.get("HEAD"):
        if hid == "F":
            __import__("geo_f").ponytail(D, sys.modules[__name__], body); PARTS.pop("cord")
        hat(D); save(out, meta([0, 0, 0])); sys.exit()
    c = hero_m(D, body) if hid == "M" else __import__("geo_f").hero_f(D, body, sys.modules[__name__])
    hat(D)
    P = PARTS; back = [(0.112, 1.318, 0.03), (0.105, 1.335, -0.02), (0.06, 1.335, -0.066), (0, 1.335, -0.078), (-0.06, 1.335, -0.066), (-0.105, 1.335, -0.02), (-0.112, 1.318, 0.03)]
    cape(D, [body, P["tunic"]["hi"]] if hid == "M" else [body, *D.dress], np.asarray(c) + [0, 0.004, 0.004], back)
    save(out, meta(c))
