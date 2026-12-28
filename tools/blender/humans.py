"""Realistic people for the role-play mode: MakeHuman 1.x bodies (CC0, tools/blender/mh.py) dressed in code, bound to
the shared 18-bone skeleton of chars.py, decimated in Blender to LOD0 (near, skinned) and LOD1 (far crowds).

Pipeline per figure (numpy, then Blender's decimate):
  1. MakeHuman macro body (race asian; gender, age, weight, muscle, height per figure) + a few face/body targets.
  2. MakeHuman's 163-bone weights folded into our 18 bones (MAP), top 4 per vertex.
  3. Straighten: arms hang down, legs vertical (linear blend skinning about MakeHuman's own joints), so the bind pose
     is the one chars.py's clips assume (every limb bone points down -y, identity rest rotations).
  4. Scale to the shared hip height (the figure's height comes back as its `scale`), then move each part onto the
     shared skeleton (translation blend), so one skeleton and one set of clips drive every figure.
  5. Dress: garments are shells of the body surface (offset along the normal, flared below the knee where loose), the
     skin they cover is removed; hair is a shell of the scalp plus locks / bun; eyes are MakeHuman's low-poly eyes.
  6. Decimate each piece (Blender, collapse), triangulate, read back weights and colours.

Units: metres, three.js axes (y up, the figure faces +z, its left on +x), origin on the ground between the feet.
Colours: rgb in sRGB; tint 0 = keep, 1 = paint A, 2 = paint B, 3 = skin tone (all multiply the base colour).
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mh  # noqa: E402

FINGERS = ["thumb", "index", "middle", "ring", "pinky"]  # = MakeHuman finger1 … finger5
BONES = ["root", "hips", "spine", "head", "upperarm_L", "forearm_L", "hand_L", "upperarm_R", "forearm_R", "hand_R",
         "thigh_L", "shin_L", "foot_L", "thigh_R", "shin_R", "foot_R", "flap_F", "flap_B", "jaw", "flap_F2", "flap_B2"] + \
        [f"{f}_{k}_{s}" for s in "LR" for f in FINGERS for k in (1, 2)]
PARENTS = {"root": None, "hips": "root", "spine": "hips", "head": "spine", "flap_F": "hips", "flap_B": "hips", "jaw": "head",
           "flap_F2": "flap_F", "flap_B2": "flap_B"}  # (the panels' lower halves: chars.js swings them with a spring)
for s in "LR":
    PARENTS.update({f"upperarm_{s}": "spine", f"forearm_{s}": f"upperarm_{s}", f"hand_{s}": f"forearm_{s}",
                    f"thigh_{s}": "hips", f"shin_{s}": f"thigh_{s}", f"foot_{s}": f"shin_{s}"})
    for f in FINGERS:
        PARENTS.update({f"{f}_1_{s}": f"hand_{s}", f"{f}_2_{s}": f"{f}_1_{s}"})
BI = {b: i for i, b in enumerate(BONES)}
NB = len(BONES)


def _map(mhbone):
    """MakeHuman bone → our bone."""
    side = mhbone[-1] if mhbone[-2:] in (".L", ".R") else None
    base = mhbone[:-2] if side else mhbone
    if base in ("root", "spine05", "spine04", "pelvis") or base.startswith("genital"):
        return "hips"
    if base in ("spine03", "spine02", "spine01", "clavicle", "shoulder01", "breast"):
        return "spine"
    if base.startswith("upperarm"):
        return "upperarm_" + side
    if base.startswith("lowerarm"):
        return "forearm_" + side
    if base.startswith("finger"):  # fingerN-1 → N_1; fingerN-2, -3 → N_2 (thumb: 1-1, 1-2 → thumb_1; 1-3 → thumb_2)
        n, k = int(base[6]), int(base[8])
        seg = (1 if k < 3 else 2) if n == 1 else (1 if k == 1 else 2)
        return f"{FINGERS[n - 1]}_{seg}_{side}"
    if base in ("wrist",) or base.startswith("metacarpal"):
        return "hand_" + side
    if base.startswith("upperleg"):
        return "thigh_" + side
    if base.startswith("lowerleg"):
        return "shin_" + side
    if base == "foot" or base.startswith("toe"):
        return "foot_" + side
    if base in ("jaw", "tongue00", "tongue01", "tongue02", "tongue03", "tongue04") or base.startswith(("tongue05", "tongue06", "tongue07")):
        return "jaw"
    return "head"  # neck, head, eyes, face muscles


# MakeHuman bone whose head is our joint
JOINT = {"spine": "spine03", "head": "neck01"}
for s in "LR":
    JOINT.update({f"upperarm_{s}": f"upperarm01.{s}", f"forearm_{s}": f"lowerarm01.{s}", f"hand_{s}": f"wrist.{s}",
                  f"thigh_{s}": f"upperleg01.{s}", f"shin_{s}": f"lowerleg01.{s}", f"foot_{s}": f"foot.{s}"})
    for i, f in enumerate(FINGERS):
        JOINT.update({f"{f}_1_{s}": f"finger{i + 1}-1.{s}", f"{f}_2_{s}": f"finger{i + 1}-{3 if i == 0 else 2}.{s}"})
JOINT["jaw"] = "jaw"

DOWN = np.array([0.0, -1.0, 0.0])

# fabric tiles of chars/tex/fabric_* (chars_tex.py draws them in this order, 4 × 4 tiles)
FABRICS = [
    "cotton", "silk", "denim", "khaki", "hivis", "plastic", "weave", "leather",
    "raw_silk", "brocade", "linen", "raincoat", "satin", "burlap", "wool", "canvas",
]
# expression morphs (MakeHuman's asian expression units, CC0): name → [(target, weight)]
MORPHS = {
    "blink": [("expression/units/asian/eye-left-closure", 1.0), ("expression/units/asian/eye-right-closure", 1.0)],
    "smile": [("expression/units/asian/mouth-corner-puller", 0.9), ("expression/units/asian/eye-left-slit", 0.25), ("expression/units/asian/eye-right-slit", 0.25)],
    "talk": [("expression/units/asian/mouth-open", 0.5)],
}

_B = None


def base():
    global _B
    if _B is None:
        _B = mh.Base()
        W = np.zeros((len(_B.V), NB))
        for b, lst in _B.mh_weights.items():
            j = BI[_map(b)]
            for i, w in lst:
                W[i, j] += w
        s = W.sum(1, keepdims=True)
        _B.W18 = np.where(s > 0, W / np.maximum(s, 1e-9), np.eye(NB)[BI["hips"]])
        _B.body = np.array(sorted({i for f in _B.group("body") for i in f}))
        _B.body_faces = np.array(_B.group("body"))
        # vertex → face-adjacent vertices (for erosion of garment regions)
        nbr = [set() for _ in range(len(_B.V))]
        for f in _B.body_faces:
            for a in f:
                nbr[a].update(f)
        _B.nbr = nbr
        # face regions from MakeHuman's own targets: brows, lips
        def region(rels):
            D = sum(np.linalg.norm(_B.target(r), axis=1) for r in rels)
            return np.clip((D / D.max() - 0.3) * 2.2, 0, 1)
        _B.brow = region(["eyebrows/eyebrows-trans-up"])
        _B.lips = region(["mouth/mouth-lowerlip-volume-incr", "mouth/mouth-upperlip-volume-incr"])
        _B.cheek = region(["cheek/l-cheek-volume-incr", "cheek/r-cheek-volume-incr"])
        _B.ears = region(["ears/l-ear-scale-incr", "ears/r-ear-scale-incr"])
        _B.eyebag = region(["eyes/l-eye-bag-incr", "eyes/r-eye-bag-incr"])
        _B.nose = region(["nose/nose-point-width-incr", "nose/nose-nostrils-width-incr"])
        _B.eye_obj = _eyes(_B.d)
    return _B


def _eyes(d):
    """MakeHuman's low-poly eyes: obj faces + the mhclo's rigid vertex → base vertex map."""
    F, ref = [], []
    with open(os.path.join(d, "eyes", "low-poly", "low-poly.obj")) as f:
        for line in f:
            if line.startswith("f "):
                F.append(tuple(int(t.split("/")[0]) - 1 for t in line.split()[1:]))
    on = False
    with open(os.path.join(d, "eyes", "low-poly", "low-poly.mhclo")) as f:
        for line in f:
            if line.startswith("verts"):
                on = True
                continue
            if on and line.strip() and not line.startswith("#"):
                p = line.split()
                if len(p) != 1:
                    raise SystemExit("eyes: expected rigid mhclo vertices")
                ref.append(int(p[0]))
    return F, np.array(ref)


def rot_to(a, b):
    """Smallest rotation matrix turning direction a onto b."""
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    v, c = np.cross(a, b), float(a @ b)
    if np.linalg.norm(v) < 1e-9:
        return np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


def joints(B, V):
    J = {b: B.bone_head(V, JOINT[b]) for b in JOINT}
    J["hips"] = (J["thigh_L"] + J["thigh_R"]) / 2
    for b in ("hips", "spine", "head", "jaw"):
        J[b][0] = 0.0
    J["root"] = np.array([0.0, 0.0, 0.0])
    return J


def straighten(V, W, J):
    """Arms down, legs vertical (feet keep their orientation), by linear blend skinning. Returns V', J'."""
    T = {b: (np.eye(3), np.zeros(3)) for b in BONES}  # v' = R v + t
    J2 = {b: p.copy() for b, p in J.items()}
    for s in "LR":
        S, E, Wr = J[f"upperarm_{s}"], J[f"forearm_{s}"], J[f"hand_{s}"]
        Ru = rot_to(E - S, DOWN)
        E2 = S + Ru @ (E - S)
        Rf = rot_to(Ru @ (Wr - E), DOWN) @ Ru
        W2 = E2 + DOWN * np.linalg.norm(Wr - E)
        T[f"upperarm_{s}"] = (Ru, S - Ru @ S)
        T[f"forearm_{s}"] = (Rf, E2 - Rf @ E)
        T[f"hand_{s}"] = (Rf, W2 - Rf @ Wr)
        J2[f"forearm_{s}"], J2[f"hand_{s}"] = E2, W2
        for f in FINGERS:
            for k in (1, 2):
                b = f"{f}_{k}_{s}"
                T[b] = T[f"hand_{s}"]
                J2[b] = Rf @ J[b] + T[b][1]
        H, K, A = J[f"thigh_{s}"], J[f"shin_{s}"], J[f"foot_{s}"]
        Rt = rot_to(K - H, DOWN)
        K2 = H + Rt @ (K - H)
        Rs = rot_to(Rt @ (A - K), DOWN) @ Rt
        A2 = K2 + DOWN * np.linalg.norm(A - K)
        T[f"thigh_{s}"] = (Rt, H - Rt @ H)
        T[f"shin_{s}"] = (Rs, K2 - Rs @ K)
        T[f"foot_{s}"] = (np.eye(3), A2 - A)
        J2[f"shin_{s}"], J2[f"foot_{s}"] = K2, A2
    out = np.zeros_like(V)
    for b, (R, t) in T.items():
        w = W[:, BI[b]]
        if w.any():
            out += w[:, None] * (V @ R.T + t)
    return out, J2


# ================================================= the shared skeleton ===============================================
REF = dict(gender=0.5, age=0.5, muscle=0.5, weight=0.5, height=0.5)


def figure_base(macro, extra=None):
    """A straightened MakeHuman body in its own size, standing on y = 0: (V, J)."""
    B = base()
    V = B.macro(**macro, extra=extra)
    J = joints(B, V)
    V, J = straighten(V, B.W18, J)
    y0 = V[B.body, 1].min()
    V = V - [0, y0, 0]
    J = {b: p - [0, y0, 0] for b, p in J.items()}
    return V, J


_SK = None


def skeleton():
    """REST (bone → position), leg/arm segment lengths, ankle height: from the reference body (MakeHuman, asian,
    gender 0.5, age 0.5, average build)."""
    global _SK
    if _SK is None:
        B = base()
        V, J = figure_base(REF)
        J["root"] = np.zeros(3)
        # the áo dài panels hinge at the waist, front and back
        waist = J["spine"][1] - 0.04
        band = B.body[np.abs(V[B.body, 1] - waist) < 0.015]
        band = band[np.abs(V[band, 0]) < 0.1]
        J["flap_F"] = np.array([0.0, waist, V[band, 2].max() + 0.012])
        J["flap_B"] = np.array([0.0, waist, V[band, 2].min() - 0.012])
        J["flap_F2"] = J["flap_F"] + [0, -0.3, 0.03]
        J["flap_B2"] = J["flap_B"] + [0, -0.3, -0.03]
        rest = {b: tuple(float(round(c, 4)) for c in J[b]) for b in BONES}
        L = lambda a, b: float(round(np.linalg.norm(J[a] - J[b]), 4))  # noqa: E731
        _SK = dict(rest=rest, leg=(L("thigh_L", "shin_L"), L("shin_L", "foot_L")), arm=(L("upperarm_L", "forearm_L"), L("forearm_L", "hand_L")),
                   ankle=float(round(J["foot_L"][1], 4)), V=V, J=J)
    return _SK


def fall(P, ys, th, z0, clear, relax=0.05):
    """How silk hangs round what it covers (P: its vertices): r (rows ys, going down, × angles th) from the axis (0, z0).
    At every height the cloth spans the hollows (the hull of the section: nothing between or under it shows), and it falls
    plumb from the widest point above, coming in by `relax` m a metre at most; `clear` m (a number or one a row) off it all."""
    c, s = np.cos(th), np.sin(th)
    clear = np.broadcast_to(clear, len(ys))
    H = np.full((len(ys), len(th)), np.nan)
    for k, y in enumerate(ys):
        Q = P[np.abs(P[:, 1] - y) < 0.016][:, [0, 2]] - [0.0, z0]
        if len(Q) < 8:
            continue
        a = np.arange(180) / 180 * 2 * np.pi  # the hull by its supports: r(t) = min over a of h(a) / cos(t - a)
        h = (Q @ np.stack([np.sin(a), np.cos(a)])).max(0)
        d = np.cos(np.asarray(th)[:, None] - a[None])
        H[k] = np.where(d > 0.05, h[None] / np.maximum(d, 0.05), 9.0).min(1)
    for k in range(len(ys)):  # (a height with nothing inside: as above it)
        if np.isnan(H[k]).any():
            H[k] = H[k - 1] if k else np.nanmin(H, 0)
    R = H + clear[:, None]
    for k in range(1, len(ys)):
        R[k] = np.maximum(R[k], R[k - 1] - relax * (ys[k - 1] - ys[k]))
    for _ in range(4):  # (no crease where it leaves the body)
        R[1:-1] = np.maximum((R[:-2] + 2 * R[1:-1] + R[2:]) / 4, H[1:-1] + 0.7 * clear[1:-1, None])
    return R


LIP_CLOSURE = {
    "expression/units/asian/mouth-open": -0.05,
    "mouth/mouth-scale-vert-decr": 0.10,
    "mouth/mouth-lowerlip-middle-up": 0.16,
}


def fit(macro, extra=None):
    """A body on the shared skeleton with natural closed resting lips: (V, scale)."""
    B = base()
    SK = skeleton()
    merged = {**LIP_CLOSURE, **(extra or {})}
    V, J = figure_base(macro, merged)
    s = SK["J"]["hips"][1] / J["hips"][1]
    V = V * s
    J = {b: p * s for b, p in J.items()}
    J["root"] = np.zeros(3)
    D = np.zeros((NB, 3))
    for b in BONES:
        if b in J:
            D[BI[b]] = SK["J"][b] - J[b]
    V = V + B.W18 @ D
    return V, 1.0 / s


# ================================================= dressing ==========================================================
def hexc(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def vnormals(V, F):
    N = np.zeros_like(V)
    tri = [(f[0], f[i], f[i + 1]) for f in F for i in range(1, len(f) - 1)]
    T = np.array(tri)
    n = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    for k in range(3):
        np.add.at(N, T[:, k], n)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)


def clothed_chest(V, wide=0.045, F=None, src=None):
    """The chest as cloth shows it: one soft form spanned from side to side, with none of the body's detail (a mean over
    `wide` metres of its distance from the trunk's axis, by area: the body's mesh is densest where the detail is).
    Every garment, and what is pinned on it, is laid on this, never on the bare chest. F, src: a garment of its own (its
    faces, the body vertex of each point): its points crowd where the body's do, and the body's detail comes back in them."""
    B = base()
    F = B.body_faces if F is None else F
    arm = B.W18[:, [BI[b] for b in BONES if b.startswith(("upperarm", "forearm", "hand")) or b.split("_")[0] in FINGERS]].sum(1)
    arm = arm if src is None else arm[src]
    _, ys, z0 = skeleton()["rest"]["upperarm_L"]
    area = np.zeros(len(V))
    for f in F:
        P = V[list(f)]
        area[list(f)] += np.linalg.norm(np.cross(P[2] - P[0], P[-1] - P[1])) / 8
    x, y, z = V[:, 0], V[:, 1], V[:, 2] - z0
    r, th = np.hypot(x, z), np.arctan2(x, z)
    j = np.nonzero((area > 0) & (arm < 0.3) & (y > ys - 0.50) & (y < ys + 0.09))[0]
    k = smooth01((ys + 0.03 - y) / 0.09) * smooth01((y - ys + 0.36) / 0.12) * smooth01((1.9 - np.abs(th)) / 0.8) * smooth01((0.4 - arm) / 0.3) * (area > 0)
    i = np.nonzero(k)[0]
    d2 = (y[i, None] - y[j]) ** 2 + (0.13 * (th[i, None] - th[j])) ** 2
    w = np.exp(-d2 / (2 * wide * wide)) * area[j]
    q = 1 + k[i] * ((w @ r[j]) / w.sum(1) / r[i] - 1)
    V = np.array(V, float)
    V[i, 0] *= q
    V[i, 2] = z0 + z[i] * q
    return V


class Piece:
    """A mesh piece: V (n×3), F (faces), C (n×3 colours), tint (n), W (n×18), ratio (LOD0 decimation)."""
    def __init__(self, name, V, F, C, tint, W, ratio=None, keep=None, mat=2, FU=None, fab=0, src=None, fabv=None):
        """mat: 0 hard (eyes, buttons), 1 skin, 2 cloth, 3 hair; stored with the tint as code = tint + 4 × mat.
        FU: corner UVs per face (None: cylindrical ones are made); fab: the fabric tile (FABRICS); src: the MakeHuman
        vertex each vertex came from (expression morphs follow it)."""
        self.name, self.V, self.F, self.C, self.W = name, V, F, C, W
        self.FU, self.fab, self.src = FU, fab, src
        self.fabv = fabv  # per-vertex fab (skin: 8 = the head part the face tier replaces), interpolated by decimation
        self.tint = np.asarray(tint) % 4 + 4 * mat
        self.ratio = ratio
        self.keep = keep  # per-vertex decimation weight (Blender: 1 = decimate freely, lower = keep denser), LOD0 only


def _sub(idx_mask, F):
    """Faces whose vertices are all in the mask, reindexed; returns (vertex ids, faces)."""
    keep = [tuple(f) for f in F if all(idx_mask[i] for i in f)]
    ids = np.array(sorted({i for f in keep for i in f}), dtype=int)
    remap = {int(v): k for k, v in enumerate(ids)}
    _sub.last = keep  # (the kept faces, in order: their MakeHuman UVs)
    return ids, [tuple(remap[i] for i in f) for f in keep]


def body_uv():
    """Corner UVs (MakeHuman's body layout) of the faces _sub() just kept."""
    return [base().fuv[f] for f in _sub.last]


def smooth01(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def border_rings(n, F, k):
    """Rings from the open border of a face set (0 on the border, k for everything deeper)."""
    edges = {}
    nb = [set() for _ in range(n)]
    for f in F:
        for a, b in zip(f, f[1:] + f[:1]):
            e = (min(a, b), max(a, b))
            edges[e] = edges.get(e, 0) + 1
            nb[a].add(b); nb[b].add(a)
    ring = np.full(n, k)
    front = {v for (a, b), c in edges.items() if c == 1 for v in (a, b)}
    for r in range(k):
        for v in front:
            ring[v] = min(ring[v], r)
        front = {w for v in front for w in nb[v] if ring[w] == k}
    return ring


def relax(P, F, n, base, N, dmin):
    """n Laplacian passes (boundary fixed), then push back out to at least dmin along the body normals."""
    nb = [set() for _ in range(len(P))]
    edges = {}
    for f in F:
        for a, b in zip(f, f[1:] + f[:1]):
            nb[a].add(b); nb[b].add(a)
            k = (min(a, b), max(a, b))
            edges[k] = edges.get(k, 0) + 1
    border = np.zeros(len(P), bool)
    for (a, b), c in edges.items():
        if c == 1:
            border[a] = border[b] = True
    bnb = {}
    for (a, b), c in edges.items():
        if c == 1:
            bnb.setdefault(a, []).append(b); bnb.setdefault(b, []).append(a)
    idx = [np.array(sorted(x)) if not border[i] else np.array(bnb[i]) for i, x in enumerate(nb)]
    P = P.copy()
    for _ in range(n):  # (a hem line is smoothed along itself: no zigzag from the body's quads)
        M = np.array([P[i].mean(0) if len(i) else p for i, p in zip(idx, P)])
        P = P + 0.6 * (M - P)
    d = ((P - base) * N).sum(1)
    P += N * np.maximum(dmin - d, 0)[:, None]
    return P


def level_hems(P, F, y_max, ok, passes=12):
    """Height change that makes each closed hem below y_max (shirt tail, trouser cuffs) level: the region is cut along
    the body's own quads, which step up and down. The rows above follow, less and less."""
    e = np.array([(a, b) for f in F for a, b in zip(f, f[1:] + f[:1])], dtype=int)
    key, cnt = np.unique(np.sort(e, axis=1), axis=0, return_counts=True)
    d, hem = np.zeros(len(P)), np.zeros(len(P), bool)
    nb = {}
    for a, b in key[cnt == 1]:
        nb.setdefault(int(a), []).append(int(b)); nb.setdefault(int(b), []).append(int(a))
    while nb:
        stack, loop = [next(iter(nb))], []
        while stack:
            v = stack.pop()
            if v in nb:
                loop.append(v)
                stack += nb.pop(v)
        y = P[loop, 1]
        if y.max() < y_max and np.ptp(y) < 0.09 and ok[loop].all():
            hem[loop] = True
            d[loop] = y.mean() - y
    both = np.vstack([key, key[:, ::-1]])
    deg = np.maximum(np.bincount(both[:, 0], minlength=len(P)), 1)
    for _ in range(passes):
        d = np.where(hem, d, np.bincount(both[:, 0], weights=d[both[:, 1]], minlength=len(P)) / deg)
    return d


def folds(P, F, y):
    """Cloth shading baked into the colour (a stand-in for a high-res cloth pass): darker in the hollows of the shell
    (concavity against the neighbours' mean), plus soft horizontal creases where cloth bunches: inside the elbows, behind
    the knees, at the waist and under the arms."""
    nb = [set() for _ in range(len(P))]
    for f in F:
        for a, b in zip(f, f[1:] + f[:1]):
            nb[a].add(b); nb[b].add(a)
    M = np.array([P[list(n)].mean(0) if n else p for n, p in zip(nb, P)])
    N = vnormals(P, F)
    cav = ((M - P) * N).sum(1)
    k = 1 - np.clip(cav * 60, 0, 0.18)
    for yj, w in ((y["elbow"], 0.05), (y["knee"], 0.06), (y["waist"] - 0.03, 0.05), (y["ankle"] + 0.06, 0.05)):
        near = np.clip(1 - np.abs(P[:, 1] - yj) / w, 0, 1)
        k *= 1 - 0.1 * near * (0.5 + 0.5 * np.sin(P[:, 1] * 160 + np.sin(P[:, 0] * 40) * 1.5)) ** 2
    return k


def erode(mask, nbr, rings):
    m = mask.copy()
    for _ in range(rings):
        bad = [i for i in np.nonzero(m)[0] if any(not m[j] for j in nbr[i])]
        m[bad] = False
    return m


def cloth_refine(D, V, F, C, W, FU=None, pin_mask=None, cloth_sim=True, solidify=0.0032, rim_only=True,
                 fold_amp=0.0022, floor=None, src=None, sim_frames=5, fab="cotton", apply_folds=True):
    """Upgrade a garment mesh in Blender (when bpy is active):
      1. Cloth simulation against the fitted body collision mesh (drapes loose hems/panels naturally).
      2. Multires Level-1 fold sculpt + baked concavity/BVH AO into vertex colours C.
      3. Solidify thickness (rim_only=True for body-hugging hems/cuffs, False for double-sided skirts/panels).
    Falls back cleanly to input arrays when called outside Blender."""
    if "bpy" not in sys.modules:
        return dict(V=V, F=F, C=C, W=W, FU=FU, src=src)
    import bpy
    import bmesh
    from mathutils import Vector

    V = np.asarray(V, float)
    C = np.asarray(C, float)
    W = np.asarray(W, float)
    F = [tuple(int(i) for i in f) for f in F]
    n0 = len(V)
    if n0 == 0 or len(F) == 0:
        return dict(V=V, F=F, C=C, W=W, FU=FU, src=src)

    # Create isolated temporary scene for cloth/solidify evaluation so active scene is untouched
    win = bpy.context.window or (bpy.data.window_managers[0].windows[0] if bpy.data.window_managers[0].windows else None)
    prev_scene = win.scene if win else bpy.context.scene
    sc = bpy.data.scenes.new("_ClothSim")
    if win:
        win.scene = sc
    col_ob = None
    g_ob = None
    try:
        if cloth_sim:
            # Body collision mesh (cached array data from D)
            if not hasattr(D, "_body_local_faces"):
                bmap = {int(v): k for k, v in enumerate(D.B.body)}
                D._body_local_faces = [tuple(bmap[int(i)] for i in f) for f in D.B.body_faces]
            cme = bpy.data.meshes.new("_ClothBody")
            cme.from_pydata([(float(x), float(-z), float(y)) for x, y, z in D.V[D.B.body]], [], D._body_local_faces)
            cme.validate(clean_customdata=False)
            col_ob = bpy.data.objects.new("_ClothBody", cme)
            sc.collection.objects.link(col_ob)
            col_ob.modifiers.new("Collision", "COLLISION")
            col_ob.collision.thickness_outer = 0.008
            col_ob.collision.thickness_inner = 0.002

        gme = bpy.data.meshes.new("_ClothG")
        gme.from_pydata([(float(x), float(-z), float(y)) for x, y, z in V], [], F)
        gme.validate(clean_customdata=False)
        g_ob = bpy.data.objects.new("_ClothG", gme)
        sc.collection.objects.link(g_ob)

        # Attach weights, vertex colours, and UVs so Solidify/Cloth/Multires interpolate them cleanly
        for k in range(NB):
            nz = np.nonzero(W[:, k] > 1e-4)[0]
            if len(nz):
                vg = g_ob.vertex_groups.new(name=BONES[k])
                for i in nz:
                    vg.add([int(i)], float(W[i, k]), "REPLACE")
        if src is not None:
            sg = g_ob.vertex_groups.new(name="_src_idx")
            for i in range(n0):
                sg.add([i], (i + 1) / (n0 + 1), "REPLACE")
        col_attr = gme.color_attributes.new("col", "FLOAT_COLOR", "POINT")
        col_attr.data.foreach_set("color", np.hstack([C, np.ones((n0, 1))]).ravel().astype(np.float32))
        if FU is not None and len(FU) == len(gme.polygons):
            uvl = gme.uv_layers.new(name="uv")
            uvl.data.foreach_set("uv", np.array([c for f in FU for c in f], dtype=np.float32).ravel())

        # Step 1: Cloth simulation (pinned at waist/neck/shoulders/cuffs)
        if cloth_sim:
            pg = g_ob.vertex_groups.new(name="_pin")
            if pin_mask is None:
                ring = border_rings(n0, F, 2)
                pm = np.where(ring == 0, 1.0, np.where(ring == 1, 0.45, 0.0))
            else:
                pm = np.asarray(pin_mask, float)
            for i, w in enumerate(pm):
                if w > 1e-3:
                    pg.add([int(i)], float(w), "REPLACE")
            cm = g_ob.modifiers.new("Cloth", "CLOTH")
            cm.settings.vertex_group_mass = "_pin"
            cm.settings.quality = 3
            cm.settings.mass = 0.16 if fab == "silk" else 0.3
            cm.settings.tension_stiffness = 10.0 if fab == "silk" else 18.0
            cm.settings.compression_stiffness = 10.0 if fab == "silk" else 18.0
            cm.settings.bending_stiffness = 0.25 if fab == "silk" else 0.8
            cm.collision_settings.use_collision = True
            cm.collision_settings.distance_min = 0.008
            for fr in range(1, sim_frames + 1):
                sc.frame_set(fr)
            with bpy.context.temp_override(scene=sc, active_object=g_ob, object=g_ob):
                dg = bpy.context.evaluated_depsgraph_get()
                me_sim = bpy.data.meshes.new_from_object(g_ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
            g_ob.modifiers.clear()
            old_me = g_ob.data
            g_ob.data = me_sim
            bpy.data.meshes.remove(old_me)
            gme = me_sim

        # Step 2: Multires fold sculpt + AO computation on base vertices
        if fold_amp > 0:
            co_b = np.empty(len(gme.vertices) * 3, dtype=np.float32)
            vn_b = np.empty(len(gme.vertices) * 3, dtype=np.float32)
            gme.vertices.foreach_get("co", co_b)
            gme.vertex_normals.foreach_get("vector", vn_b)
            co_b = co_b.reshape(-1, 3)
            vn_b = vn_b.reshape(-1, 3)
            # Three-space coords
            tx, ty, tz = co_b[:, 0], co_b[:, 2], -co_b[:, 1]
            # Joint/gravity fold waves (elbow, knee, waist, vertical drape)
            fold = np.zeros(len(co_b))
            for yj, w in ((D.y["elbow"], 0.055), (D.y["knee"], 0.065), (D.y["waist"] - 0.02, 0.055)):
                near = np.clip(1.0 - np.abs(ty - yj) / w, 0.0, 1.0)
                fold -= near * (0.5 + 0.5 * np.sin(ty * 155.0 + np.sin(tx * 35.0) * 1.6)) * fold_amp
            fold += np.sin(np.arctan2(tx, tz) * 10.0 + ty * 14.0) * (fold_amp * 0.45)
            co_b = co_b + vn_b * fold[:, None]
            gme.vertices.foreach_set("co", co_b.ravel())
            gme.update()

        # Step 3: Solidify thickness (real 3D rim/hem thickness or double-sided manifold shell)
        if solidify > 0:
            sol = g_ob.modifiers.new("Sol", "SOLIDIFY")
            sol.thickness = solidify
            sol.offset = -1.0
            sol.use_rim = True
            sol.use_rim_only = rim_only

        with bpy.context.temp_override(scene=sc, active_object=g_ob, object=g_ob):
            dg = bpy.context.evaluated_depsgraph_get()
            me_out = bpy.data.meshes.new_from_object(g_ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)

        n_out = len(me_out.vertices)
        P_out = np.empty(n_out * 3, dtype=np.float32)
        me_out.vertices.foreach_get("co", P_out)
        P_out = P_out.reshape(-1, 3)[:, [0, 2, 1]] * [1.0, 1.0, -1.0]
        if floor is not None:
            P_out[:, 1] = np.maximum(P_out[:, 1], floor)

        cc = np.ones((n_out, 4), dtype=np.float32)
        if "col" in me_out.color_attributes:
            flat_c = np.empty(n_out * 4, dtype=np.float32)
            me_out.color_attributes["col"].data.foreach_get("color", flat_c)
            cc = flat_c.reshape(-1, 4)
        C_out = cc[:, :3].astype(float)

        W_out = np.zeros((n_out, NB), dtype=float)
        names = {g.index: g.name for g in g_ob.vertex_groups}
        for v in me_out.vertices:
            for g in v.groups:
                nm = names.get(g.group)
                if nm in BI:
                    W_out[v.index, BI[nm]] = g.weight
        ws = W_out.sum(1, keepdims=True)
        W_out = np.where(ws > 1e-6, W_out / np.maximum(ws, 1e-9), np.eye(NB)[BI["hips"]])

        F_out = [tuple(int(i) for i in p.vertices) for p in me_out.polygons]
        if apply_folds:
            # Bake concavity AO onto the solidified/draped output mesh
            C_out *= folds(P_out, F_out, D.y)[:, None]

        FU_out = None
        if me_out.uv_layers:
            uvl = me_out.uv_layers[0]
            luv = np.empty(len(me_out.loops) * 2, dtype=np.float32)
            uvl.data.foreach_get("uv", luv)
            luv = luv.reshape(-1, 2)
            FU_out = [tuple((float(luv[li, 0]), float(luv[li, 1])) for li in p.loop_indices) for p in me_out.polygons]

        src_out = None
        if src is not None:
            near = np.zeros(n_out, dtype=int)
            for a0 in range(0, n_out, 512):
                d = ((P_out[a0:a0 + 512, None, :] - V[None, :, :]) ** 2).sum(2)
                near[a0:a0 + 512] = d.argmin(1)
            src_out = np.asarray(src)[near]

        bpy.data.meshes.remove(me_out)
        return dict(V=P_out, F=F_out, C=C_out, W=W_out, FU=FU_out, src=src_out)
    finally:
        for ob in (g_ob, col_ob):
            if ob is not None:
                me_tmp = ob.data
                bpy.data.objects.remove(ob, do_unlink=True)
                if me_tmp and me_tmp.users == 0:
                    bpy.data.meshes.remove(me_tmp)
        if win and prev_scene:
            win.scene = prev_scene
        bpy.data.scenes.remove(sc)


class Dresser:
    """Builds one figure's pieces on the fitted body V (shared skeleton space)."""

    def __init__(self, V):
        B = base()
        SK = skeleton()
        self.B, self.V, self.R = B, V, {b: np.array(p) for b, p in SK["rest"].items()}
        self.N = vnormals(V, B.body_faces)
        W = B.W18
        self.arm = W[:, [BI[b] for b in BONES if b.startswith(("upperarm", "forearm", "hand")) or b.split("_")[0] in FINGERS]].sum(1)
        self.leg = W[:, [BI[b] for b in BONES if b.startswith(("thigh", "shin", "foot"))]].sum(1)
        self.headw = W[:, BI["head"]] + W[:, BI["jaw"]]
        self.inbody = np.zeros(len(V), bool)
        self.inbody[B.body] = True
        self.covered = np.zeros(len(V), bool)
        self.skin_tuck = np.zeros(len(V), bool)
        self.armhole_keep = np.zeros(len(V), bool)
        self.pieces = []
        R = self.R
        self.y = {k: R[b][1] for k, b in (("neck", "head"), ("shoulder", "upperarm_L"), ("elbow", "forearm_L"), ("wrist", "hand_L"),
                                          ("hip", "hips"), ("waist", "spine"), ("knee", "shin_L"), ("ankle", "foot_L"))}
        nb = B.body[(np.abs(V[B.body, 1] - (self.y["neck"] + 0.03)) < 0.01) & (self.headw[B.body] > 0.3)]
        self.neck_z = float((V[nb, 2].max() + V[nb, 2].min()) / 2)
        self.neck_r = float(np.abs(V[nb, 0]).max())

    # --- regions (boolean masks over the base vertices) -----------------------------------------------------------
    def top(self, hem, sleeve, neck=0.035, front_drop=0.05):
        """Torso from `hem` (y) to a round neckline; arms down to `sleeve` (y)."""
        V, y = self.V, self.y
        front = np.clip((V[:, 2] - self.neck_z) / 0.06, 0, 1)
        line = y["neck"] - neck - front_drop * front
        d = np.hypot(V[:, 0], V[:, 2] - self.neck_z)
        opening = d < self.neck_r + 0.012 + 0.6 * front_drop * front  # the neck hole (wider at a scooped front)
        trunk = (self.arm < 0.5) & (self.headw < 0.5) & (V[:, 1] >= hem) & ((V[:, 1] <= line) | ~opening)
        arms = (self.arm >= 0.5) & (V[:, 1] >= sleeve)
        return self.inbody & (trunk | arms)

    def bottom(self, waist, cuff):
        V = self.V
        return self.inbody & (self.arm < 0.5) & (V[:, 1] <= waist) & (V[:, 1] >= cuff)

    def feet(self, top):
        return self.inbody & (self.leg >= 0.5) & (self.V[:, 1] <= top)

    def neck_band(self, lo, hi):
        V = self.V
        d = np.hypot(V[:, 0], V[:, 2] - self.neck_z)
        return self.inbody & (self.arm < 0.5) & (V[:, 1] >= lo) & (V[:, 1] <= hi) & (d <= self.neck_r + 0.045)

    # --- pieces ---------------------------------------------------------------------------------------------------
    def garment(self, name, mask, col, tint=0, off=0.006, flare=0.0, hem_flare=None, cover=True, shade=None, ratio=None, smooth=4, floor=None, fab="cotton", cloth_sim=None, solidify=0.0032, straight_leg=False, open_front=False):
        """A shell over the region: offset `off` along the normal, plus `flare` (m) growing from the knee to the
        ankle (wide trousers) or `hem_flare` = (y_from, y_to, metres) growing toward a hem; then `smooth` Laplacian
        passes (cloth does not follow the anatomy), never closer to the skin than 0.6 × off, followed by Blender Cloth
        sim / Solidify hem thickness / Multires fold AO when running inside Blender."""
        B, V = self.B, self.V
        ids, F = _sub(mask, B.body_faces)
        if not len(ids):
            print(f"  ({name}: empty region, skipped)")
            return ids
        P = V[ids]
        o = np.full(len(ids), off)
        if name == "top":
            sh_taper = np.where((self.arm[ids] > 0.30) & (P[:, 1] > self.y["elbow"]), 0.84, 1.0)
            o = o * sh_taper
        if flare:
            o += flare * np.clip((self.y["knee"] - P[:, 1]) / (self.y["knee"] - self.y["ankle"]), 0, 1) ** 1.5
        if hem_flare:
            a, b, m = hem_flare
            o += m * np.clip((a - P[:, 1]) / (a - b), 0, 1) ** 1.5
        outer_cov = ([p for p in self.pieces if p.name in ("top", "vest", "poncho", "skirt", "robe", "tunic", "coat_skirt") and p.V[:, 1].min() < self.y["waist"] - 0.04]
                     if name == "trousers" else [])
        clamp_cov = (outer_cov + [p for p in self.pieces if p.name in ("panel_f", "panel_b")]
                     if name == "trousers" else [])
        cov_hem = min((p.V[:, 1].min() for p in outer_cov), default=None)
        cov_mask = np.clip((P[:, 1] - (cov_hem + 0.005)) / 0.035, 0.0, 1.0) if cov_hem is not None else np.zeros(len(ids))
        if cov_hem is not None:
            o = o * (1.0 - cov_mask) + 0.002 * cov_mask
        # the neckline lies on the skin for base shirts, NOT for outer fitted layers like vest/band
        ring = border_rings(len(ids), F, 3)
        neck = (V[ids, 1] > self.y["shoulder"] - 0.14) & (self.arm[ids] < 0.25)
        if name not in ("vest", "band", "belt") and not open_front:
            o = np.where(neck & (ring < 3), np.minimum(o, 0.0105 + 0.0015 * ring), o)
        is_sleeveless_top = (name == "top") and not (self.arm[ids] >= 0.5).any() and not open_front
        arm_b0 = np.zeros(len(ids), bool)
        arm_b1 = np.zeros(len(ids), bool)
        if is_sleeveless_top:
            ec = {}
            for f_ in F:
                for a_, b_ in zip(f_, f_[1:] + f_[:1]):
                    ek = (min(a_, b_), max(a_, b_))
                    ec[ek] = ec.get(ek, 0) + 1
            badj = {}
            for (a_, b_), cnt_ in ec.items():
                if cnt_ == 1:
                    badj.setdefault(a_, []).append(b_)
                    badj.setdefault(b_, []).append(a_)
            seen_lp = set()
            for v0 in list(badj):
                if v0 in seen_lp:
                    continue
                comp = []
                stk = [v0]
                while stk:
                    u = stk.pop()
                    if u in seen_lp:
                        continue
                    seen_lp.add(u)
                    comp.append(u)
                    stk.extend(badj.get(u, ()))
                pts_lp = V[ids[comp]]
                if pts_lp[:, 1].min() < self.y["waist"] + 0.02:
                    continue
                is_neck_lp = (pts_lp[:, 0].min() < -0.02) and (pts_lp[:, 0].max() > 0.02)
                if not is_neck_lp:
                    arm_b0[comp] = True
            if arm_b0.any():
                for f_ in F:
                    if any(arm_b0[vi] for vi in f_):
                        for vi in f_:
                            if not arm_b0[vi]:
                                arm_b1[vi] = True
                o = np.where(arm_b0, 0.0020, np.where(arm_b1, np.minimum(o, 0.0055), o))
        N = self.N[ids].copy()
        if flare or hem_flare:  # loose cloth hangs: push outward horizontally, not along a sloping normal
            N[:, 1] *= 0.3
            N /= np.linalg.norm(N, axis=1, keepdims=True)
        P = P + N * o[:, None]
        if smooth:
            P = relax(P, F, smooth, V[ids], self.N[ids], np.where(cov_mask > 0.3, 0.002, 0.6 * o))
        if name in ("top", "inner_top", "vest", "poncho", "robe", "tunic", "trousers"):
            P[:, 1] += level_hems(P, F, self.y["waist"] - 0.02, self.arm[ids] < 0.3)
        if name in ("top", "inner_top", "vest", "poncho", "robe", "tunic") and not open_front:
            y_lo_c, y_hi_c = self.y["waist"] + 0.045, self.y["shoulder"] - 0.020
            chest_mask = (self.arm[ids] < 0.28) & (P[:, 2] > self.neck_z + 0.025) & (P[:, 1] > y_lo_c) & (P[:, 1] < y_hi_c)
            if chest_mask.any():
                P_ref = P.copy()
                torso_f = (self.arm[ids] < 0.28) & (P_ref[:, 2] > self.neck_z + 0.025)
                tf_idx = np.nonzero(torso_f)[0]
                for ci in np.nonzero(chest_mask)[0]:
                    py, px, pz = P_ref[ci, 1], P_ref[ci, 0], P_ref[ci, 2]
                    band = tf_idx[np.abs(P_ref[tf_idx, 1] - py) < 0.024]
                    if len(band) >= 4:
                        lx = band[(P_ref[band, 0] < -0.022) & (P_ref[band, 0] > -0.12)]
                        rx = band[(P_ref[band, 0] > 0.022) & (P_ref[band, 0] < 0.12)]
                        if len(lx) and len(rx):
                            li, ri = lx[np.argmax(P_ref[lx, 2])], rx[np.argmax(P_ref[rx, 2])]
                            xL, zL = P_ref[li, 0], P_ref[li, 2]
                            xR, zR = P_ref[ri, 0], P_ref[ri, 2]
                            if xL <= px <= xR and (xR - xL) > 0.02:
                                t_x = (px - xL) / (xR - xL)
                                z_bridge = zL + (zR - zL) * t_x
                                fade = min(1.0, (y_hi_c - py) / 0.032) * min(1.0, (py - y_lo_c) / 0.035)
                                if z_bridge > pz:
                                    P[ci, 2] = max(P[ci, 2], pz + 0.90 * fade * (z_bridge - pz))
                    if py < self.y["shoulder"] - 0.085:
                        col_pts = tf_idx[(np.abs(P_ref[tf_idx, 0] - px) < 0.026) & (P_ref[tf_idx, 1] > py) & (P_ref[tf_idx, 1] <= py + 0.075)]
                        if len(col_pts):
                            z_up = float(P_ref[col_pts, 2].max())
                            if z_up > P[ci, 2]:
                                fade_u = min(1.0, (py - y_lo_c) / 0.045)
                                P[ci, 2] += 0.34 * fade_u * (z_up - P[ci, 2])
        # Smooth the neckline contour in 3D along its open boundary curve + smooth height without radial pinch
        edge = (ring == 0) & neck & (self.arm[ids] < 0.25)
        if open_front:
            edge &= (V[ids, 2] < self.neck_z + 0.02) | (np.abs(V[ids, 0]) > 0.058)
        if edge.sum() > 8:
            bnb_e = {}
            edges_cnt = {}
            for f_ in F:
                for a_, b_ in zip(f_, f_[1:] + f_[:1]):
                    ek = (min(a_, b_), max(a_, b_))
                    edges_cnt[ek] = edges_cnt.get(ek, 0) + 1
            for (a_, b_), cnt_ in edges_cnt.items():
                if cnt_ == 1 and edge[a_] and edge[b_]:
                    bnb_e.setdefault(a_, []).append(b_)
                    bnb_e.setdefault(b_, []).append(a_)
            for _ in range(8):
                P_new = P.copy()
                for vi_, nbs_ in bnb_e.items():
                    if len(nbs_) >= 2:
                        P_new[vi_] = P[vi_] * 0.45 + P[nbs_].mean(0) * 0.55
                P[edge] = P_new[edge]
            ang = np.arctan2(P[:, 0], P[:, 2] - self.neck_z)
            bins = 24
            k = ((ang + np.pi) / (2 * np.pi) * bins).astype(int) % bins
            hy = np.full(bins, np.nan)
            for b_ in range(bins):
                sel = edge & (k == b_)
                if sel.any():
                    hy[b_] = P[sel, 1].mean()
            ok = ~np.isnan(hy)
            if ok.sum() >= 3:
                idx = np.arange(bins)
                hy = np.interp(idx, idx[ok], hy[ok], period=bins)
                for _ in range(2):
                    hy = (np.roll(hy, 1) + 2 * hy + np.roll(hy, -1)) / 4
                t = (ang[edge] + np.pi) / (2 * np.pi) * bins - 0.5
                P[edge, 1] = np.interp(t, np.arange(-1, bins + 1), np.concatenate([[hy[-1]], hy, [hy[0]]]))
            # Keep adjusted neck border strictly clear outside skin along the nearest body surface normal
            Vb, Nb = self.V[B.body], self.N[B.body]
            Pe = P[edge]
            je = ((Pe[:, None, :] - Vb[None, :, :]) ** 2).sum(2).argmin(1)
            dn = ((Pe - Vb[je]) * Nb[je]).sum(1)
            req = np.maximum(0.0110, o[edge] * 0.70)
            need = np.maximum(req - dn, 0.0)
            P[edge] += Nb[je] * need[:, None]
        if name == "trousers" and straight_leg:
            # Structured straight-leg drape below the thigh/knee so pants hang like real tailored cloth, not vacuum skin-tights
            y_k, y_lo = self.y["knee"] + 0.04, max(float(P[:, 1].min()), self.y["ankle"] + 0.02)
            for leg_s in (P[:, 0] > 0.0, P[:, 0] <= 0.0):
                km = leg_s & (np.abs(P[:, 1] - y_k) < 0.032)
                if km.sum() < 4:
                    continue
                kcx, kcz = float(P[km, 0].mean()), float(P[km, 2].mean())
                rk = float(np.hypot(P[km, 0] - kcx, P[km, 2] - kcz).mean()) + 0.004
                bel = np.nonzero(leg_s & (P[:, 1] < y_k) & (P[:, 1] >= y_lo - 0.015))[0]
                if not len(bel):
                    continue
                for idx_b in bel:
                    t_d = np.clip((y_k - P[idx_b, 1]) / max(y_k - y_lo, 0.05), 0.0, 1.0)
                    r_tgt = rk * (1.0 - 0.16 * t_d) + (0.012 * flare / max(0.03, 0.03) if flare else 0.0)
                    dx, dz = P[idx_b, 0] - kcx, P[idx_b, 2] - kcz
                    rp = np.hypot(dx, dz)
                    if 1e-4 < rp < r_tgt:
                        sc = (rp + (r_tgt - rp) * 0.72) / rp
                        P[idx_b, 0] = kcx + dx * sc
                        P[idx_b, 2] = kcz + dz * sc
        if floor is not None:  # soles stay on the ground
            P[:, 1] = np.maximum(P[:, 1], floor)
        C = np.tile(hexc(col), (len(ids), 1)) * folds(P, F, self.y)[:, None]
        if shade is not None:
            C *= shade(V[ids])[:, None]
        W = B.W18[ids]
        FU = body_uv()
        src = ids
        is_cloth_garment = name in ("top", "trousers", "vest", "skirt", "legwrap", "poncho", "robe", "tunic", "apron", "sash")
        if cloth_sim is None:
            cloth_sim = is_cloth_garment and name not in ("top", "trousers", "vest", "band", "belt", "poncho") and (flare > 0 or smooth >= 5 or off >= 0.012)
        sol = solidify if (is_cloth_garment or name in ("boots", "collar", "band")) else 0.0
        arm_src0 = set(int(s) for s in ids[arm_b0]) if arm_b0.any() else set()
        arm_src1 = set(int(s) for s in ids[arm_b1]) if arm_b1.any() else set()
        orig_b0 = P[ring == 0].copy() if (ring == 0).any() else np.zeros((0, 3))
        if "bpy" in sys.modules and (cloth_sim or sol > 0):
            # Pin borders, shoulders/armholes, waistbands, and covered trouser waist/hips so inner layers do not billow
            pin_w = np.where(ring == 0, 1.0, np.where((P[:, 1] > self.y["shoulder"] - 0.06) | (np.abs(P[:, 1] - self.y["waist"]) < 0.04), 0.9, 0.15))
            if cov_hem is not None:
                pin_w = np.where(P[:, 1] > cov_hem + 0.005, 1.0, pin_w)
            ref = cloth_refine(self, P, F, C, W, FU=FU, pin_mask=pin_w, cloth_sim=cloth_sim, solidify=sol,
                               rim_only=True, fold_amp=0.002 if is_cloth_garment else 0.0, floor=floor, src=src, fab=fab)
            P, F, C, W, FU, src = ref["V"], ref["F"], ref["C"], ref["W"], ref["FU"], ref["src"]
        if is_cloth_garment:
            # Enforce minimum normal clearance outside underlying body skin; allow solidify inner rim to stay recessed
            Vb, Nb = self.V[B.body], self.N[B.body]
            post_r0 = (border_rings(len(P), F, 1) == 0) if (sol > 0 and len(P) > len(ids)) else np.zeros(len(P), bool)
            is_arm0 = np.array([int(s) in arm_src0 for s in src]) if (arm_src0 and src is not None) else np.zeros(len(P), bool)
            is_arm1 = np.array([int(s) in arm_src1 for s in src]) if (arm_src1 and src is not None) else np.zeros(len(P), bool)
            if is_arm0.any():
                # Conform sleeveless armhole edge ring directly onto the deltoid/axilla contour (zero interior gap)
                for ai in np.nonzero(is_arm0)[0]:
                    j = int(np.argmin(((Vb - P[ai]) ** 2).sum(1)))
                    P[ai] = Vb[j] + Nb[j] * (0.0002 if post_r0[ai] else 0.0020)
            if is_arm1.any():
                for ai in np.nonzero(is_arm1)[0]:
                    j = int(np.argmin(((Vb - P[ai]) ** 2).sum(1)))
                    d = float(((P[ai] - Vb[j]) * Nb[j]).sum())
                    tgt = float(np.clip(d, 0.0026, 0.0055))
                    P[ai] += Nb[j] * (tgt - d)
            min_clear = 0.0012 if cov_hem is not None else max(0.0105, off * 0.72)
            for a0 in range(0, len(P), 512):
                Pa = P[a0:a0 + 512]
                j = ((Pa[:, None, :] - Vb[None, :, :]) ** 2).sum(2).argmin(1)
                dist = ((Pa - Vb[j]) * Nb[j]).sum(1)
                mc = np.where(Pa[:, 1] > cov_hem + 0.005, 0.0012, max(0.0105, off * 0.72)) if cov_hem is not None else np.full(len(Pa), min_clear)
                if name == "top" and src is not None:
                    src_sl = src[a0:a0 + 512]
                    arm_mask = self.arm[src_sl] > 0.30
                    mc = np.where(arm_mask, np.minimum(mc, 0.0085), mc)
                if sol > 0:
                    rim_sl = post_r0[a0:a0 + 512]
                    mc = np.where(rim_sl, np.maximum(0.0062, mc - sol - 0.0004), mc)
                bad = dist < mc
                if is_arm0.any() or is_arm1.any():
                    bad &= ~(is_arm0[a0:a0 + 512] | is_arm1[a0:a0 + 512])
                if bad.any():
                    P[a0:a0 + 512][bad] += Nb[j[bad]] * (mc[bad] - dist[bad])[:, None]
        if src is not None and name in ("top", "inner_top", "vest"):
            P = clothed_chest(P, F=F, src=src)
        if clamp_cov:
            # Keep covered inner trousers cleanly inside enclosing outer tunics/skirts/panels (horizontal radial clamp)
            V_out = np.vstack([op.V for op in clamp_cov])
            y_lo = min(op.V[:, 1].min() for op in clamp_cov) + 0.006
            y_hi = max(op.V[:, 1].max() for op in clamp_cov) - 0.008
            for i in range(len(P)):
                py = P[i, 1]
                if not (y_lo <= py <= y_hi):
                    continue
                band = V_out[np.abs(V_out[:, 1] - py) < 0.032]
                if len(band) < 6:
                    continue
                ctr = band[:, [0, 2]].mean(0)
                dx, dz = P[i, 0] - ctr[0], P[i, 2] - ctr[1]
                rp = np.hypot(dx, dz)
                if rp < 1e-4:
                    continue
                ang_p = np.arctan2(dx, dz)
                ang_b = np.arctan2(band[:, 0] - ctr[0], band[:, 2] - ctr[1])
                da = np.abs((ang_b - ang_p + np.pi) % (2 * np.pi) - np.pi)
                near_b = band[da < 0.30]
                if not len(near_b):
                    continue
                r_out = np.hypot(near_b[:, 0] - ctr[0], near_b[:, 2] - ctr[1]).min() - 0.0140
                if rp > r_out > 0.02:
                    s = r_out / rp
                    P[i, 0] = ctr[0] + dx * s
                    P[i, 2] = ctr[1] + dz * s
        if name in ("vest", "band"):
            # Fitted outer layers (hi-vis vest over top trunk; reflective bands over vest): push out along underlying trunk
            # surface normals, including upper-chest/shoulder junction while excluding distant arm sleeves.
            target_names = ("vest",) if (name == "band" and any(p.name == "vest" for p in self.pieces)) else ("top",)
            inner = [p for p in self.pieces if p.name in target_names]
            if inner:
                ip = inner[-1]
                Ni = vnormals(ip.V, ip.F)
                mask_t = (self.arm[ip.src] < 0.55) if ip.src is not None else np.ones(len(ip.V), bool)
                Vt, Nt = ip.V[mask_t], Ni[mask_t]
                if len(Vt):
                    min_gap = 0.0045 if name == "band" else 0.0145
                    for a0 in range(0, len(P), 512):
                        Pa = P[a0:a0 + 512]
                        j = ((Pa[:, None, :] - Vt[None, :, :]) ** 2).sum(2).argmin(1)
                        dvec = Pa - Vt[j]
                        sep = np.linalg.norm(dvec, axis=1)
                        dist = (dvec * Nt[j]).sum(1)
                        bad = (sep < 0.065) & (dist < min_gap)
                        if bad.any():
                            P[a0:a0 + 512][bad] += Nt[j[bad]] * (min_gap - dist[bad])[:, None]
        elif name in ("skirt", "apron", "sash", "belt", "poncho"):
            inner = [p for p in self.pieces if p.name in ("top", "trousers")]
            if inner:
                parts_in = []
                for ip in inner:
                    if ip.name == "top" and ip.src is not None:
                        parts_in.append(ip.V[self.arm[ip.src] < 0.5])
                    else:
                        parts_in.append(ip.V)
                V_in = np.vstack(parts_in) if parts_in else np.zeros((0, 3))
                for i in range(len(P)):
                    py = P[i, 1]
                    band = V_in[np.abs(V_in[:, 1] - py) < 0.028]
                    if len(band) < 6:
                        continue
                    ctr = band[:, [0, 2]].mean(0)
                    dx, dz = P[i, 0] - ctr[0], P[i, 2] - ctr[1]
                    rp = np.hypot(dx, dz)
                    if rp < 1e-4:
                        continue
                    ang_p = np.arctan2(dx, dz)
                    ang_b = np.arctan2(band[:, 0] - ctr[0], band[:, 2] - ctr[1])
                    da = np.abs((ang_b - ang_p + np.pi) % (2 * np.pi) - np.pi)
                    near_b = band[da < 0.25]
                    if len(near_b):
                        r_req = np.hypot(near_b[:, 0] - ctr[0], near_b[:, 2] - ctr[1]).max() + 0.0055
                        if rp < r_req:
                            s = r_req / rp
                            P[i, 0] = ctr[0] + dx * s
                            P[i, 2] = ctr[1] + dz * s
        # Preserve both inner solidify rim AND outer visible fold border from decimation
        b_mask = border_rings(len(P), F, 1) == 0
        if len(orig_b0):
            near_b0 = np.zeros(len(P), bool)
            for a0 in range(0, len(P), 512):
                d2 = ((P[a0:a0 + 512, None, :] - orig_b0[None, :, :]) ** 2).sum(2).min(1)
                near_b0[a0:a0 + 512] = d2 < 0.0055 ** 2
            b_mask |= near_b0
        pin = np.where(b_mask, 0.0, 1.0)
        self.pieces.append(Piece(name, P, F, C, np.full(len(P), tint), W, ratio=ratio, FU=FU, fab=FABRICS.index(fab), src=src, keep=pin))
        if cover:
            if arm_src0:
                for vi in arm_src0 | arm_src1:
                    self.armhole_keep[vi] = True
            self.covered |= erode(mask, B.nbr, 1) & ~self.armhole_keep
            if name in ("top", "trousers", "vest", "skirt", "poncho", "robe", "tunic"):
                self.skin_tuck |= mask & ~self.armhole_keep
        return ids

    def shell(self, name, mask, col, off, tint=0, cover=True, ratio=None, bump=0.0, seed=1):
        """A shell along the normals (hair caps); tapers smoothly at the hairline border so caps sit flush on skin."""
        B, V = self.B, self.V
        ids, F = _sub(mask, B.body_faces)
        P = V[ids]
        ring = border_rings(len(ids), F, 2)
        taper = np.where(ring == 0, 0.78, np.where(ring == 1, 0.94, 1.0)) if name == "hair" else np.ones(len(ids))
        o = off * taper
        if bump:
            p = P * 90 + seed
            o += bump * taper * (0.5 + 0.5 * np.sin(p[:, 0]) * np.sin(p[:, 1] * 1.3) * np.sin(p[:, 2] * 0.9))
        dmin = (0.65 * off) if name == "hair" else (0.8 * off)
        P = relax(P + self.N[ids] * o[:, None], F, 3, V[ids], self.N[ids], np.minimum(0.9 * o, dmin) if name == "hair" else dmin)
        pin = np.where(ring <= 1, 0.0, 1.0) if name == "hair" else np.where(ring == 0, 0.0, 1.0)
        C = np.tile(hexc(col), (len(ids), 1))
        if name == "hair":
            hv = self.inbody & (self.headw > 0.5)
            head_top = float(V[hv, 1].max())
            zf = float(V[hv & (V[:, 1] > head_top - 0.06), 2].max())
            zb = float(V[hv, 2].min())
            zc = 0.5 * (zf + zb)
            # Singularity-free dome UV inside single strand column [0.03, 0.22] (never triggers fract(u*4) or crown wrap seams)
            FU = [tuple((float(np.clip(0.125 + 0.08 * P[i][0] / np.sqrt(P[i][0] ** 2 + (P[i][2] - zc) ** 2 + 0.045 ** 2), 0.03, 0.22)),
                         float(np.clip(0.08 + (head_top - P[i][1]) / 0.24 * 0.36, 0.08, 0.44))) for i in f) for f in F]
        else:
            FU = body_uv()
        self.pieces.append(Piece(name, P, F, C, np.full(len(ids), tint), B.W18[ids], ratio=ratio, mat=3, FU=FU, src=ids, keep=pin))
        if cover:
            self.covered |= erode(mask, B.nbr, 4)
        return ids

    def add_mesh(self, name, V, F, col, bone_w, tint=0, colors=None, ratio=1.0, mat=2, fab="cotton", FU=None, custom_uv=True):
        """Extra geometry (collars, panels, scarves, buns): bone_w = (n×18) weights or a bone name (rigid)."""
        V = np.asarray(V, float)
        if isinstance(bone_w, str):
            W = np.zeros((len(V), NB))
            W[:, BI[bone_w]] = 1
        else:
            W = np.asarray(bone_w, float)
        C = np.asarray(colors, float) if colors is not None else np.tile(hexc(col), (len(V), 1))
        fidx = FABRICS.index(fab) + (16 if (mat == 2 and custom_uv) else 0)
        self.pieces.append(Piece(name, V, F, C, np.full(len(V), tint), W, ratio=ratio, mat=mat, FU=FU, fab=fidx))

    def nearest_w(self, P):
        """Weights of the nearest body vertex (for extra geometry hugging the body)."""
        B = self.B
        Vb = self.V[B.body]
        out = np.zeros((len(P), NB))
        for k, p in enumerate(P):
            out[k] = B.W18[B.body[np.argmin(((Vb - p) ** 2).sum(1))]]
        return out

    def brow_band(self):
        """0..1 per base vertex: a brow over each eye (a crescent 2.5–3.3 cm above the eye's centre, ±3.5 cm wide,
        thinning toward the temple), from the fitted eye positions."""
        if getattr(self, "_brow", None) is not None:
            return self._brow
        V, B = self.V, self.B
        eye = V[B.eye_obj[1]]
        out = np.zeros(len(V))
        for side in (eye[:, 0] > 0, eye[:, 0] <= 0):
            e = eye[side].mean(0)
            dx = (V[:, 0] - e[0]) * np.sign(e[0])  # + toward the temple
            ok = (dx > -0.018) & (dx < 0.026) & (V[:, 2] > e[2] - 0.04) & self.inbody & (self.headw > 0.5)
            arch = 0.027 + 0.004 * np.cos(np.clip(dx / 0.036, -1, 1) * 1.4)
            dy = V[:, 1] - e[1]
            thick = 0.0078 * (1 - 0.4 * np.clip(dx / 0.036, 0, 1))
            out = np.maximum(out, ok * np.clip(1 - np.abs(dy - arch) / thick, 0, 1))
        self._brow = out
        return out

    def skin_colors(self, ids, brows=True):
        """Skin vertex colours (all × the skin tone, one tint code): warmer cheeks, nose and ears, natural lips with
        parting shadow, upper-lid lash definition & orbital depth (no lower-eye raccoon blotch), brows, beard shadow."""
        B = self.B
        P0 = self.V[ids]
        C = np.ones((len(ids), 3))
        def mix(C, k, col):
            k = np.clip(k, 0, 1)[:, None]
            return C * (1 - k) + k * col
        C = mix(C, B.cheek[ids] * 0.22, hexc("#f2c2b0"))
        C = mix(C, B.nose[ids] * 0.22 + B.ears[ids] * 0.34, hexc("#edb9a6"))
        lip_col = hexc("#a86259") if getattr(self, "beard", 0) else hexc("#bd6d68")
        C = mix(C, B.lips[ids] * 0.85, lip_col)
        lip_m = B.lips > 0.5
        if lip_m.any():
            lx = float(np.abs(self.V[lip_m, 0]).max())
            ly0, ly1 = float(self.V[lip_m, 1].min()), float(self.V[lip_m, 1].max())
            inner_m = (
                (B.lips[ids] < 0.28)
                & (np.abs(P0[:, 0]) < lx * 0.94)
                & (P0[:, 1] > ly0 + 0.0025)
                & (P0[:, 1] < ly1 - 0.0025)
                & (P0[:, 2] > self.neck_z + 0.06)
            )
            C = mix(C, inner_m.astype(float) * 0.92, hexc("#9e5a54"))
        eyeP = self.V[B.eye_obj[1]]
        eye_c = [eyeP[eyeP[:, 0] > 0].mean(0), eyeP[eyeP[:, 0] <= 0].mean(0)]
        d = np.full(len(ids), 1.0)
        dy_eye = np.zeros(len(ids))
        for a0 in range(0, len(ids), 2048):
            sl_p = P0[a0:a0 + 2048]
            dists = np.sqrt(((sl_p[:, None, :] - eyeP[None, :, :]) ** 2).sum(2)).min(1)
            d[a0:a0 + 2048] = dists
            dy_eye[a0:a0 + 2048] = np.where(sl_p[:, 0] > 0, sl_p[:, 1] - eye_c[0][1], sl_p[:, 1] - eye_c[1][1])
        # Crisp upper-eyelash darkening (dy > -0.001) + super-subtle lower orbital shade, avoiding dark under-eye rings
        up_lash = np.clip(1 - (d - 0.001) / 0.0032, 0, 1) * np.clip((dy_eye + 0.0015) / 0.0025, 0.12, 1.0)
        C = mix(C, up_lash * 0.58, np.array([0.22, 0.18, 0.17]))
        # Subtle upper-lid orbital recess & philtrum/nostril definition
        orb = np.clip(1 - (d - 0.004) / 0.011, 0, 1) * np.clip((dy_eye - 0.003) / 0.008, 0, 1)
        C = mix(C, orb * 0.16, np.array([0.52, 0.40, 0.36]))
        if getattr(self, "beard", 0):  # jaw, chin and upper lip a touch grey-blue (shaved)
            jaw = B.W18[ids, BI["jaw"]] * (1 - B.lips[ids]) * (P0[:, 2] > self.neck_z)
            C = mix(C, jaw * self.beard, np.array([0.82, 0.82, 0.86]))
        hands = (self.arm[ids] > 0.5) & (P0[:, 1] < self.y["wrist"])
        C[hands] *= hexc("#fbefe6")
        if getattr(self, "aged", False):  # older skin: a little darker and less rosy
            C *= np.array([0.93, 0.91, 0.89])
        if brows:
            br = self.brow_band()[ids]
            k_br = br if isinstance(brows, bool) else (br * float(brows))
            C = mix(C, np.clip(k_br * 1.25, 0, 1), np.array([0.16, 0.13, 0.12]))
        return C

    def head_cut(self):
        """Base vertices drawn by the face tier instead of LOD0 (the head above the neck's base)."""
        return self.inbody & (self.headw > 0.5) & (self.V[:, 1] > self.y["neck"] + 0.02)

    def lids(self):
        """Lid thickness: the rim of each eye opening (the body mesh's border round the eye) turned in toward the eye
        by 2.5 mm, so the lids have an edge instead of a paper-thin hole. Returns (V, F, src) or None."""
        B = self.B
        eye = self.V[B.eye_obj[1]]
        edges = {}
        for f in B.body_faces:
            for a, b in zip(f, list(f[1:]) + [f[0]]):
                e = (min(a, b), max(a, b))
                edges[e] = edges.get(e, 0) + 1
        rim = [e for e, c in edges.items() if c == 1 and min(np.linalg.norm(self.V[e[0]] - eye, axis=1)) < 0.006]
        if not rim:
            return None
        V, F, src = [], [], []
        for a, b in rim:
            o = len(V)
            for v in (a, b):
                c = eye[np.argmin(np.linalg.norm(eye - self.V[v], axis=1))]
                V.append(self.V[v]); src.append(v)
            for v in (a, b):
                ctr = eye[np.linalg.norm(eye - self.V[v], axis=1) < 0.02].mean(0)
                dvec = ctr - self.V[v]
                V.append(self.V[v] + dvec / max(np.linalg.norm(dvec), 1e-6) * 0.0025); src.append(v)
            F.append((o, o + 1, o + 3, o + 2))
        V = np.array(V)
        F = F + [tuple(reversed(f)) for f in F]
        return V, F, np.array(src)

    def skin(self):
        """The visible skin (tint 3 = skin tone); the head part is flagged (fab 8) for the face tier to replace."""
        B = self.B
        mask = self.inbody & ~self.covered
        ids, F = _sub(mask, B.body_faces)
        tint = np.full(len(ids), 3)
        C = self.skin_colors(ids)
        P = self.V[ids].copy()
        # Smooth multi-ring tuck under garments (including high mandarin collars) + scalp crown under hair_cap
        tuck_deep = erode(self.skin_tuck, B.nbr, 1)[ids] & (P[:, 1] < self.y["neck"] + 0.018)
        tuck_edge = self.skin_tuck[ids] & ~erode(self.skin_tuck, B.nbr, 1)[ids] & (P[:, 1] < self.y["neck"] - 0.005)
        # Exposed skin within 2 hops outside tucked collar/cuff borders stays dense so decimate never bridges across hollows
        tuck_adj = np.array([any(self.skin_tuck[j] for j in B.nbr[v]) for v in ids]) & ~self.skin_tuck[ids]
        tuck_base_mask = np.zeros(len(self.V), bool)
        tuck_base_mask[ids[tuck_adj]] = True
        collar_ring = tuck_adj | (np.array([any(tuck_base_mask[j] for j in B.nbr[v]) for v in ids]) & ~self.skin_tuck[ids])
        if tuck_deep.any():
            P[tuck_deep] -= self.N[ids][tuck_deep] * 0.012
        if tuck_edge.any():
            P[tuck_edge] -= self.N[ids][tuck_edge] * 0.010
        sm_crown_raw, *_ = self.scalp(front=0.002, nape=0.004, sides=0.012)
        sk_crown = erode(sm_crown_raw, B.nbr, 1)[ids]
        sk_crown_edge = (sm_crown_raw & ~erode(sm_crown_raw, B.nbr, 1))[ids]
        if sk_crown.any():
            P[sk_crown] -= self.N[ids][sk_crown] * 0.0080
        if sk_crown_edge.any():
            P[sk_crown_edge] -= self.N[ids][sk_crown_edge] * 0.0025
        cut = self.head_cut()
        cut_in = erode(cut, B.nbr, 1)
        cut_r1 = cut | (np.array([any(cut[j] for j in B.nbr[i]) for i in range(len(self.V))]) & self.inbody)
        cut_r2 = cut_r1 | (np.array([any(cut_r1[j] for j in B.nbr[i]) for i in range(len(self.V))]) & self.inbody)
        neck_in = (cut & ~cut_in)[ids]
        neck_ov1 = (cut_r1 & ~cut)[ids]
        neck_ov2 = (cut_r2 & ~cut_r1)[ids]
        if neck_in.any():
            P[neck_in] -= self.N[ids][neck_in] * 0.0022
        if neck_ov1.any():
            P[neck_ov1] -= self.N[ids][neck_ov1] * 0.0014
        if neck_ov2.any():
            P[neck_ov2] -= self.N[ids][neck_ov2] * 0.0005
        # Blender Decimate collapses 1.0 first and preserves 0.0: protect face landmarks/neck/collar-edge/hands
        feat = (self.brow_band()[ids] > 0.15) | (B.lips[ids] > 0.15)
        keep = np.where((neck_in | neck_ov1 | neck_ov2 | tuck_edge | collar_ring | feat), 0.10, np.where(P[:, 1] > self.y["neck"], 0.20, np.where(tuck_deep, 1.0, np.where((self.arm[ids] > 0.5) & (P[:, 1] < self.y["wrist"] + 0.03), 0.18, 0.55))))
        flag = cut_in[ids] * 8
        self.pieces.insert(0, Piece("skin", P, F, C, tint, B.W18[ids], ratio=0.18, keep=keep, mat=1, FU=body_uv(), src=ids, fabv=flag))
        lid = self.lids()
        if lid:
            LV, LF, ls = lid
            W = np.zeros((len(LV), NB)); W[:, BI["head"]] = 1
            self.pieces.append(Piece("lids", LV, LF, self.skin_colors(ls) * 0.92, np.full(len(LV), 3), W, ratio=1.0, mat=1, src=ls, fabv=np.full(len(LV), 8)))

        # eyelashes: upper-lid helper-*-eyelashes-2 (blinks with the upper eyelid; avoid lower-lash dark circle)
        lash = np.zeros(len(self.V), bool)
        for g in ("helper-l-eyelashes-2", "helper-r-eyelashes-2"):
            for f in B.group(g):
                lash[list(f)] = True
        lids, LF = _sub(lash, [tuple(f) for g in ("helper-l-eyelashes-2", "helper-r-eyelashes-2") for f in B.group(g)])
        LU = body_uv()
        LV, LF = np.vstack([self.V[lids], self.V[lids]]), LF + [tuple(i + len(lids) for i in reversed(f)) for f in LF]
        LU = LU + [tuple(reversed(u)) for u in LU]
        W = np.zeros((len(LV), NB)); W[:, BI["head"]] = 1
        self.pieces.append(Piece("lashes", LV, LF, np.tile(hexc("#1c1715"), (len(LV), 1)), np.zeros(len(LV)), W, ratio=1.0, mat=0, FU=LU, src=np.concatenate([lids, lids]), fabv=np.full(len(LV), 8)))

    def face(self, brows=0.65, stubble=None, base_v=None):
        """The face tier's mesh: the head skin (2 rings past the cut, tapered cleanly over LOD0's neck edge), denser,
        with head UVs (cylindrical round the head, aligned on the eyes: tex/face_*.webp), lids included."""
        B, V_orig = self.B, self.V
        if base_v is not None:
            # Keep sculpted face identity below the hairline while conforming the upper cranium & temples to the body's hair/hat cap
            cr_full, *_ = self.scalp(front=0.000, nape=-0.004, sides=0.006)
            cr_in = erode(cr_full, B.nbr, 1)
            cr_edge = cr_full & ~cr_in
            V = V_orig.copy()
            V[cr_in] = base_v[cr_in]
            V[cr_edge] = 0.5 * V_orig[cr_edge] + 0.5 * base_v[cr_edge]
            N_use = vnormals(V, B.body_faces)
        else:
            V = V_orig
            N_use = self.N
        cut = self.head_cut()
        cut_in = erode(cut, B.nbr, 1)
        r1 = cut | (np.array([any(cut[j] for j in B.nbr[i]) for i in range(len(V))]) & self.inbody)
        region = r1 | (np.array([any(r1[j] for j in B.nbr[i]) for i in range(len(V))]) & self.inbody)
        smask, *_ = self.scalp(front=0.014, nape=0.010, sides=0.028)
        sm_crown_raw, *_ = self.scalp(front=-0.003, nape=-0.004, sides=0.005)
        sm_crown = erode(sm_crown_raw, B.nbr, 1)
        sm_hairline, *_ = self.scalp(front=-0.004, nape=-0.010, sides=0.004)
        region = region & ~erode(smask, B.nbr, 3)
        for _ in range(2):
            fill = np.array([sum(region[j] for j in B.nbr[i]) >= 3 for i in range(len(V))]) & self.inbody & ~region
            region |= fill
        ids, F = _sub(region, B.body_faces)
        P = V[ids].copy()
        ov_edge = (cut & ~cut_in)[ids]
        ov_inner = (r1 & ~cut)[ids]
        ov_outer = (region & ~r1)[ids]
        P[ov_edge] += N_use[ids][ov_edge] * 0.0010
        P[ov_inner] += N_use[ids][ov_inner] * 0.0012
        P[ov_outer] += N_use[ids][ov_outer] * 0.0004
        # Tuck covered collar neck skin (-8mm) & scalp/temple hairline (-5.5mm edge -> -11mm interior) beneath collar / hair_cap
        collar_tuck = erode(self.skin_tuck, B.nbr, 1)[ids] & (P[:, 1] < self.y["neck"] + 0.018)
        if collar_tuck.any():
            P[collar_tuck] -= N_use[ids][collar_tuck] * 0.0080
        crown_in = sm_crown[ids]
        crown_edge = (sm_crown_raw & ~sm_crown)[ids]
        if crown_in.any():
            P[crown_in] -= N_use[ids][crown_in] * 0.0110
        if crown_edge.any():
            P[crown_edge] -= N_use[ids][crown_edge] * 0.0055
        lip_m = B.lips > 0.5
        if lip_m.any():
            lx = float(np.abs(V[lip_m, 0]).max())
            ly0, ly1 = float(V[lip_m, 1].min()), float(V[lip_m, 1].max())
            inner_m = (
                (B.lips[ids] < 0.25)
                & (np.abs(P[:, 0]) < lx * 0.90)
                & (P[:, 1] > ly0 + 0.004)
                & (P[:, 1] < ly1 - 0.004)
                & (P[:, 2] > self.neck_z + 0.06)
            )
            P[inner_m, 2] -= 0.0025
        hair_rim = (sm_hairline & ~sm_crown)[ids]
        keep_f = np.where((ov_edge | ov_inner | ov_outer | hair_rim | (B.lips[ids] > 0.12)), 0.05, 0.85)
        aged = np.full(len(ids), 4 if getattr(self, "aged", False) else 0)  # (fab 4: the face tier's wrinkles)
        if stubble is not None:
            self.beard = stubble
        pieces = [Piece("face", P, F, self.skin_colors(ids, brows=0.0), np.full(len(ids), 3), B.W18[ids], ratio=0.44, keep=keep_f, mat=1, src=ids, fabv=aged)]
        lid = self.lids()
        if lid:
            LV, LF, ls = lid
            W = np.zeros((len(LV), NB)); W[:, BI["head"]] = 1
            pieces.append(Piece("lids", LV, LF, self.skin_colors(ls) * 0.92, np.full(len(LV), 3), W, ratio=1.0, mat=1, src=ls))
        eye = V[B.eye_obj[1]]
        zc = (V[cut, 2].max() + V[cut, 2].min()) / 2
        ey = eye[:, 1].mean()
        for p in pieces:  # head UVs: u by angle round the head (±1.9 rad over 0..1), v by height from the eyes
            p.FU = [tuple((float(np.clip(0.5 + np.arctan2(p.V[i][0], p.V[i][2] - zc) / 3.8, 0, 1)),
                           float(np.clip(0.55 + (p.V[i][1] - ey) / 0.3, 0, 1))) for i in f) for f in p.F]
        return pieces

    def eyes(self):
        B = self.B
        F, ref = B.eye_obj
        P = self.V[ref]
        C = np.tile(hexc("#ebe5dc"), (len(P), 1))
        for side in (P[:, 0] > 0, P[:, 0] <= 0):
            Q = P[side]
            c = Q.mean(0)
            d = Q - c
            d /= np.linalg.norm(d, axis=1, keepdims=True)
            fw = d[:, 2]
            # Crisp dark pupil, warm radial chestnut iris, dark limbal ring, lid shadow & focused corneal catchlight
            c_eye = np.tile(hexc("#ebe6de"), (len(Q), 1))
            c_eye[d[:, 1] > 0.22] *= 0.87
            c_eye[np.abs(d[:, 0]) > 0.56] *= 0.91
            limbal = (fw > 0.72) & (fw <= 0.795)
            iris_out = (fw > 0.795) & (fw <= 0.86)
            iris_in = (fw > 0.86) & (fw <= 0.925)
            pupil = fw > 0.925
            bounce = (fw > 0.81) & (fw <= 0.91) & (d[:, 1] < -0.08)
            glint = (fw > 0.88) & (d[:, 0] > 0.08) & (d[:, 0] < 0.38) & (d[:, 1] > 0.10) & (d[:, 1] < 0.36)
            c_eye[limbal] = hexc("#18100c")
            c_eye[iris_out] = hexc("#352012")
            c_eye[iris_in] = hexc("#543822")
            c_eye[bounce] = hexc("#6b472b")
            c_eye[pupil] = hexc("#080605")
            c_eye[glint] = hexc("#faf8f4")
            C[np.nonzero(side)[0]] = c_eye
        W = np.zeros((len(P), NB))
        W[:, BI["head"]] = 1
        self.pieces.append(Piece("eyes", P, F, C, np.zeros(len(P)), W, ratio=1.0, mat=0, src=ref))

    # --- hair -----------------------------------------------------------------------------------------------------
    def scalp(self, front=0.05, nape=0.0, sides=0.03, notch_ear=True):
        """The scalp region: head vertices above a hairline (y) that runs from the brow (+front) at the forehead
        down to the nape at the back; temples above the ears."""
        V, y = self.V, self.y
        hv = self.inbody & (self.headw > 0.5)
        head_top = V[hv, 1].max()
        zf, zb = V[hv & (V[:, 1] > head_top - 0.06), 2].max(), V[hv, 2].min()  # (the forehead, not the nose tip)
        brow = head_top - 0.056  # the front hairline (smooth arch across upper forehead, no inverted-V notch)
        zc = (zf + zb) / 2
        t = np.arctan2(np.abs(V[:, 0]), V[:, 2] - zc) / np.pi  # 0 front … 0.5 the sides … 1 back (angle round the head)
        side = head_top - 0.122 + sides * 0.3                  # down to the tops of the ears
        nape_y = y["neck"] + 0.06 + nape
        line = np.where(t < 0.42, (brow + front) + (side - brow - front) * smooth01(t / 0.42),
                        np.where(t < 0.62, side, side + (nape_y - side) * np.clip((t - 0.62) / 0.25, 0, 1)))
        if notch_ear:
            ear_y_hi = head_top - 0.115 + min(sides, 0.014)
            ear = (np.abs(V[:, 0]) > 0.071) & (V[:, 2] > zb + 0.38 * (zf - zb)) & (V[:, 2] < zb + 0.68 * (zf - zb)) & (V[:, 1] < ear_y_hi)
            return hv & (V[:, 1] >= line) & ~ear, head_top, zf, zb
        return hv & (V[:, 1] >= line), head_top, zf, zb


# ================================================= Blender: decimate + read back =====================================
def decimate(piece, ratio, collection=None, keep=True, uv=True):
    """Collapse-decimate a piece in Blender (vertex groups and point colours interpolated),
    triangulated. Returns dict(V, N, C, tint, W, T)."""
    import bpy
    V, F = piece.V, piece.F
    me = bpy.data.meshes.new(piece.name)
    me.from_pydata([(x, -z, y) for x, y, z in V], [], [tuple(f) for f in F])  # three → Blender axes
    me.validate()
    ob = bpy.data.objects.new(piece.name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    for k in range(NB):
        g = ob.vertex_groups.new(name=BONES[k])
        nz = np.nonzero(piece.W[:, k] > 1e-4)[0]
        for i in nz:
            g.add([int(i)], float(piece.W[i, k]), 'REPLACE')
    if piece.fabv is not None:
        fg = ob.vertex_groups.new(name="_fab")
        for i, w in enumerate(piece.fabv):
            if w > 0:
                fg.add([i], float(w) / 16, 'REPLACE')
    col = me.color_attributes.new("col", 'FLOAT_COLOR', 'POINT')
    col.data.foreach_set("color", np.hstack([piece.C, (piece.tint / 16.0)[:, None]]).ravel().astype(np.float32))
    FU = piece.FU
    if FU is None:  # cylindrical UVs round the body axis, 1 unit = 1 m (fabric tiles repeat in the shader)
        FU = [tuple((0.5 + np.arctan2(V[i][0], V[i][2]) / (2 * np.pi), np.clip(V[i][1] / 2, 0, 1)) for i in f) for f in F]
    uvl = me.uv_layers.new(name="uv")
    uvl.data.foreach_set("uv", np.array([c for f in FU for c in f], dtype=np.float32).ravel())
    if ratio < 0.999:
        m = ob.modifiers.new("dec", 'DECIMATE')
        m.ratio = ratio
        m.use_collapse_triangulate = True
        if keep and piece.keep is not None:
            kg = ob.vertex_groups.new(name="_keep")
            for i, w in enumerate(piece.keep):
                kg.add([i], float(w), 'REPLACE')
            m.vertex_group = "_keep"
    m2 = ob.modifiers.new("tri", 'TRIANGULATE')
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me2 = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    n = len(me2.vertices)
    P = np.zeros(n * 3)
    me2.vertices.foreach_get("co", P)
    P = P.reshape(-1, 3)
    Nn = np.zeros(n * 3)
    me2.vertex_normals.foreach_get("vector", Nn)
    Nn = Nn.reshape(-1, 3)
    cc = np.zeros(n * 4, dtype=np.float32)
    me2.color_attributes["col"].data.foreach_get("color", cc)
    cc = cc.reshape(-1, 4)
    W = np.zeros((n, NB))
    names = {g.index: g.name for g in ob.vertex_groups}
    FV = np.zeros(n)
    for v in me2.vertices:
        for g in v.groups:
            nm = names[g.group]
            if nm in BI:
                W[v.index, BI[nm]] = g.weight
            elif nm == "_fab":
                FV[v.index] = g.weight * 16
    T = np.zeros(len(me2.polygons) * 3, dtype=int)
    me2.polygons.foreach_get("vertices", T)
    T = T.reshape(-1, 3)
    LV = np.zeros(len(me2.loops), dtype=int)
    me2.loops.foreach_get("vertex_index", LV)
    LUV = np.zeros(len(me2.loops) * 2, dtype=np.float32)
    me2.uv_layers["uv"].data.foreach_get("uv", LUV)
    LUV = LUV.reshape(-1, 2)
    LS = np.zeros(len(me2.polygons), dtype=int)
    me2.polygons.foreach_get("loop_start", LS)
    LT = (LS[:, None] + np.arange(3)[None, :]).ravel()  # (triangulated: 3 loops each)
    me2.name = piece.name + "_lod"
    ob.modifiers.clear()
    ob.data = me2
    bpy.data.meshes.remove(me)
    P = P[:, [0, 2, 1]] * [1, 1, -1]
    Nn = Nn[:, [0, 2, 1]] * [1, 1, -1]
    # split vertices along UV seams: one output vertex per (vertex, uv)
    if uv:
        key, out, T2 = {}, [], []
        for li in LT:
            k = (int(LV[li]), round(float(LUV[li, 0]), 5), round(float(LUV[li, 1]), 5))
            if k not in key:
                key[k] = len(out); out.append((k[0], LUV[li]))
            T2.append(key[k])
        vi = np.array([o[0] for o in out])
        UV = np.array([o[1] for o in out], dtype=float)
    else:  # (far LODs: no textures, no seams)
        vi, T2, UV = np.arange(n), T.ravel(), np.zeros((n, 2))
    # Strip collapsed/zero-area triangles (including sub-quantization slivers) and any loose vertices left behind
    T_arr = np.array(T2, dtype=int).reshape(-1, 3)
    if len(T_arr):
        Pv_all = P[vi]
        pa, pb, pc = Pv_all[T_arr[:, 0]], Pv_all[T_arr[:, 1]], Pv_all[T_arr[:, 2]]
        ab, ac, bc = pb - pa, pc - pa, pc - pb
        area2 = np.linalg.norm(np.cross(ab, ac), axis=1)
        min_e = np.minimum(np.linalg.norm(ab, axis=1), np.minimum(np.linalg.norm(ac, axis=1), np.linalg.norm(bc, axis=1)))
        distinct = (T_arr[:, 0] != T_arr[:, 1]) & (T_arr[:, 1] != T_arr[:, 2]) & (T_arr[:, 0] != T_arr[:, 2])
        ok_t = distinct & (area2 > 2e-7) & (min_e > 1.5e-4)
        if not ok_t.all():
            T_arr = T_arr[ok_t]
            if len(T_arr):
                used, inv = np.unique(T_arr, return_inverse=True)
                vi = vi[used]
                UV = UV[used]
                T_arr = inv.reshape(-1, 3)
            else:
                vi = vi[:0]
                UV = UV[:0]
    # the nearest source vertex of the piece (morphs)
    near = np.zeros(len(vi), dtype=int)
    Pv = P[vi]
    for a0 in range(0, len(vi), 512):
        d = ((Pv[a0:a0 + 512, None, :] - V[None, :, :]) ** 2).sum(2)
        near[a0:a0 + 512] = d.argmin(1)
    return dict(V=Pv, N=Nn[vi], C=cc[vi, :3].astype(float), tint=np.rint(cc[vi, 3] * 16).astype(int), W=W[vi],
                T=T_arr, UV=UV, fab=(np.rint(FV[vi]).astype(int) if piece.fabv is not None else np.full(len(vi), piece.fab)) if uv else np.zeros(len(vi), int), src=(piece.src[near] if piece.src is not None else None))


def top4(W):
    """(n×18) → joints (n×4, weight-descending) and weights (n×4, summing to 1)."""
    J = np.argsort(-W, axis=1)[:, :4]
    w = np.take_along_axis(W, J, 1)
    w = np.where(w < 0.02, 0, w)
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    J = np.where(w > 0, J, 0)
    return J, w


def merge(parts, morphs=None):
    """Decimated pieces → one mesh dict. morphs: {name: dense delta (base vertices × 3)}: each vertex takes its source
    vertex's delta (pieces without a MakeHuman source: none)."""
    V, N, C, tint, W, T, UV, fab, o = [], [], [], [], [], [], [], [], 0
    M = {k: [] for k in (morphs or {})}
    for p in parts:
        V.append(p["V"]); N.append(p["N"]); C.append(p["C"]); tint.append(p["tint"]); W.append(p["W"]); T.append(p["T"] + o)
        UV.append(p["UV"]); fab.append(p["fab"])
        for k, d in M.items():
            d.append(morphs[k][p["src"]] if p["src"] is not None else np.zeros((len(p["V"]), 3)))
        o += len(p["V"])
    J, w = top4(np.vstack(W))
    out = dict(V=np.vstack(V), N=np.vstack(N), C=np.vstack(C), tint=np.concatenate(tint), J=J, w=w, T=np.vstack(T),
               UV=np.vstack(UV), fab=np.concatenate(fab))
    if morphs:
        out["morphs"] = {k: np.vstack(d) for k, d in M.items()}
    return out


def morph_deltas(scale_k):
    """{name: dense delta} for MORPHS, in the fitted body's units (× the fit's scale)."""
    B = base()
    return {k: sum(B.target(t, w) for t, w in lst) * scale_k for k, lst in MORPHS.items()}
