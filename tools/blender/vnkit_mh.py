"""MakeHuman-proportioned low-LOD static mesh generator for the role-play asset kit.

Imports tools/blender/mh.py read-only (CC0 MakeHuman 1.x base mesh, macro morphs, skeleton joints and skin weights)
to build anatomically proportioned standing pedestrians, seated motorbike/bicycle/xích lô/oxcart riders, passengers,
boatmen and herders (~300–600 tris each) in three.js coordinates (x right, y up, +z forward, soles at y = 0).

Replaces the old chibi person() / head() / rider() sphere-and-capsule figures across vnkit*.py without touching
humans.py or chars.py.
"""
import math
import os
import sys
from math import cos, pi, sin

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mh  # noqa: E402
from vnkit_lib import MAT, RM0, box, cone, cyl, hexc, lathe, loft, sphere, sweep, xf  # noqa: E402

# Simplified 16-bone skeleton folded from MakeHuman's 163 bones
BONES = [
    "hips", "spine", "head",
    "upperarm_L", "forearm_L", "hand_L",
    "upperarm_R", "forearm_R", "hand_R",
    "thigh_L", "shin_L", "foot_L",
    "thigh_R", "shin_R", "foot_R",
]
BI = {b: i for i, b in enumerate(BONES)}
NB = len(BONES)
DOWN = np.array([0.0, -1.0, 0.0])

JOINT_MAP = {
    "spine": "spine03",
    "head": "neck01",
    "upperarm_L": "upperarm01.L", "forearm_L": "lowerarm01.L", "hand_L": "wrist.L",
    "upperarm_R": "upperarm01.R", "forearm_R": "lowerarm01.R", "hand_R": "wrist.R",
    "thigh_L": "upperleg01.L", "shin_L": "lowerleg01.L", "foot_L": "foot.L",
    "thigh_R": "upperleg01.R", "shin_R": "lowerleg01.R", "foot_R": "foot.R",
}

_BASE = None
_BODY_CACHE = {}
_DEC_CACHE = {}


def _map_bone(mhbone):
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
    if base in ("wrist",) or base.startswith(("metacarpal", "finger")):
        return "hand_" + side
    if base.startswith("upperleg"):
        return "thigh_" + side
    if base.startswith("lowerleg"):
        return "shin_" + side
    if base == "foot" or base.startswith("toe"):
        return "foot_" + side
    return "head"


def _base():
    global _BASE
    if _BASE is None:
        B = mh.Base()
        W15 = np.zeros((len(B.V), NB))
        for b, lst in B.mh_weights.items():
            j = BI[_map_bone(b)]
            for i, w in lst:
                W15[i, j] += w
        s = W15.sum(1, keepdims=True)
        W15 = np.where(s > 0, W15 / np.maximum(s, 1e-9), np.eye(NB)[BI["hips"]])

        bf = B.group("body")
        bverts = sorted({i for f in bf for i in f})
        remap = {v: i for i, v in enumerate(bverts)}
        body_faces = [tuple(remap[v] for v in f) for f in bf]

        B.bverts = np.array(bverts, dtype=int)
        B.W_body = W15[B.bverts]
        B.closed_faces = body_faces
        B.arm_w = B.W_body[:, [BI[b] for b in BONES if b.startswith(("upperarm", "forearm", "hand"))]].sum(1)
        B.leg_w = B.W_body[:, [BI[b] for b in BONES if b.startswith(("thigh", "shin", "foot"))]].sum(1)
        B.head_w = B.W_body[:, BI["head"]]
        _BASE = B
    return _BASE


def _rot_to(a, b):
    na, nb = np.linalg.norm(a), np.linalg.norm(b)
    if na < 1e-9 or nb < 1e-9:
        return np.eye(3)
    a, b = a / na, b / nb
    v, c = np.cross(a, b), float(a @ b)
    if np.linalg.norm(v) < 1e-9:
        if c > 0:
            return np.eye(3)
        perp = np.array([1.0, 0.0, 0.0]) if abs(a[0]) < 0.9 else np.array([0.0, 0.0, 1.0])
        ax = np.cross(a, perp); ax /= np.linalg.norm(ax)
        return -np.eye(3) + 2.0 * np.outer(ax, ax)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1.0 + c)


def _rx(a):
    c, s = cos(a), sin(a)
    return np.array([[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]])


def _ry(a):
    c, s = cos(a), sin(a)
    return np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]])


def _rz(a):
    c, s = cos(a), sin(a)
    return np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]])


def _straight_body(gender=0.5, age=0.5, muscle=0.5, weight=0.5, height=0.5):
    """Cached straightened MakeHuman body in three.js metres with soles at y = 0."""
    key = (round(gender, 2), round(age, 2), round(muscle, 2), round(weight, 2), round(height, 2))
    if key in _BODY_CACHE:
        Vb, J = _BODY_CACHE[key]
        return Vb.copy(), {k: v.copy() for k, v in J.items()}

    B = _base()
    V = B.macro(gender=gender, age=age, muscle=muscle, weight=weight, height=height, race={"asian": 1.0})
    J = {b: B.bone_head(V, jn) for b, jn in JOINT_MAP.items()}
    J["hips"] = (J["thigh_L"] + J["thigh_R"]) / 2.0
    for b in ("hips", "spine", "head"):
        J[b][0] = 0.0

    # Straighten A-pose arms down slightly away from hips and straighten legs vertically
    T = {b: (np.eye(3), np.zeros(3)) for b in BONES}
    J2 = {b: p.copy() for b, p in J.items()}
    for s in "LR":
        sx = 1.0 if s == "L" else -1.0
        arm_dir = np.array([sx * 0.09, -1.0, 0.02])
        arm_dir /= np.linalg.norm(arm_dir)
        S, E, Wr = J[f"upperarm_{s}"], J[f"forearm_{s}"], J[f"hand_{s}"]
        Ru = _rot_to(E - S, arm_dir)
        E2 = S + Ru @ (E - S)
        Rf = _rot_to(Ru @ (Wr - E), arm_dir) @ Ru
        W2 = E2 + arm_dir * np.linalg.norm(Wr - E)
        T[f"upperarm_{s}"] = (Ru, S - Ru @ S)
        T[f"forearm_{s}"] = (Rf, E2 - Rf @ E)
        T[f"hand_{s}"] = (Rf, W2 - Rf @ Wr)
        J2[f"forearm_{s}"], J2[f"hand_{s}"] = E2, W2

        H, K, An = J[f"thigh_{s}"], J[f"shin_{s}"], J[f"foot_{s}"]
        leg_dir = np.array([sx * 0.02, -1.0, 0.0])
        leg_dir /= np.linalg.norm(leg_dir)
        Rt = _rot_to(K - H, leg_dir)
        K2 = H + Rt @ (K - H)
        Rs = _rot_to(Rt @ (An - K), leg_dir) @ Rt
        A2 = K2 + leg_dir * np.linalg.norm(An - K)
        T[f"thigh_{s}"] = (Rt, H - Rt @ H)
        T[f"shin_{s}"] = (Rs, K2 - Rs @ K)
        T[f"foot_{s}"] = (np.eye(3), A2 - An)
        J2[f"shin_{s}"], J2[f"foot_{s}"] = K2, A2

    Vb = V[B.bverts]
    out = np.zeros_like(Vb)
    for b, (R, t) in T.items():
        w = B.W_body[:, BI[b]]
        if w.any():
            out += w[:, None] * (Vb @ R.T + t)
    y0 = float(out[:, 1].min())
    out[:, 1] -= y0
    J2 = {b: p - np.array([0.0, y0, 0.0]) for b, p in J2.items()}
    _BODY_CACHE[key] = (out, J2)
    return out.copy(), {k: v.copy() for k, v in J2.items()}


def _vnormals(V, F):
    N = np.zeros_like(V)
    T = np.array([(f[0], f[i], f[i + 1]) for f in F for i in range(1, len(f) - 1)], dtype=int)
    n = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    for k in range(3):
        np.add.at(N, T[:, k], n)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)


def _solve_limb(S, target, L1, L2, pole):
    """2-bone IK: returns (elbow_pos, clamped_wrist_pos)."""
    d = target - S
    dist = float(np.linalg.norm(d))
    max_r = (L1 + L2) * 0.992
    min_r = abs(L1 - L2) + 0.02
    if dist < 1e-6:
        d = np.array([0.0, -1.0, 0.0])
        dist = 1.0
    u = d / dist
    dist = min(max(dist, min_r), max_r)
    adj_target = S + u * dist
    a = (L1 * L1 - L2 * L2 + dist * dist) / (2.0 * dist)
    h = math.sqrt(max(0.0, L1 * L1 - a * a))
    p = pole - u * float(pole @ u)
    np_ = np.linalg.norm(p)
    p = p / np_ if np_ > 1e-6 else np.array([0.0, 0.0, 1.0])
    E = S + u * a + p * h
    return E, adj_target


def _pose_body(V, J, *, stoop=0.0, arms=((0.0, 0.0), (0.0, 0.0)),
               hand_targets=None, seat_pose=None):
    """Apply hierarchical LBS pose to straightened body V, J.

    arms: ((rx_L, rz_L), (rx_R, rz_R)) — note rx < 0 swings arm forward (+z); rz > 0 lifts L outward, R inward.
    hand_targets: optional (pos_L, pos_R) in character space for 2-bone arm IK.
    seat_pose: optional dict with hip_y, hip_z, lean, leg_spread, knee_z, foot_y, foot_z.
    """
    B = _base()
    T = {b: (np.eye(3), np.zeros(3)) for b in BONES}
    J2 = {b: p.copy() for b, p in J.items()}

    if seat_pose is not None:
        # Seated pose: place pelvis near (0, hip_y, hip_z), lean spine forward (+rx), bend legs to footpegs
        hip_off = np.array([0.0, seat_pose["hip_y"], seat_pose["hip_z"]]) - J["hips"]
        lean = seat_pose.get("lean", 0.15)
        R_sp = _rx(lean)
        sp0 = J["spine"]
        sp1 = sp0 + hip_off
        T["hips"] = (np.eye(3), hip_off)
        T["spine"] = (R_sp, sp1 - R_sp @ sp0)
        J2["hips"] = J["hips"] + hip_off
        J2["spine"] = sp1
        # Keep head upright looking forward
        R_hd = _rx(lean * 0.15)
        hd0 = J["head"]
        hd1 = sp1 + R_sp @ (hd0 - sp0)
        T["head"] = (R_hd, hd1 - R_hd @ hd0)
        J2["head"] = hd1

        # Pose legs via 2-bone IK from hip joint to foot target
        spread = seat_pose.get("leg_spread", 0.16)
        fy = seat_pose.get("foot_y", 0.28)
        fz = seat_pose.get("foot_z", seat_pose["hip_z"] + 0.42)
        for s in "LR":
            sx = 1.0 if s == "L" else -1.0
            H, K, An = J[f"thigh_{s}"], J[f"shin_{s}"], J[f"foot_{s}"]
            H2 = H + hip_off
            L1 = float(np.linalg.norm(K - H))
            L2 = float(np.linalg.norm(An - K))
            foot_t = np.array([sx * spread, fy, fz])
            pole = np.array([sx * 0.45, 0.35, 1.0])
            K2, A2 = _solve_limb(H2, foot_t, L1, L2, pole)
            Rt = _rot_to(K - H, K2 - H2)
            Rs = _rot_to(An - K, A2 - K2)
            T[f"thigh_{s}"] = (Rt, H2 - Rt @ H)
            T[f"shin_{s}"] = (Rs, K2 - Rs @ K)
            # Keep foot mostly level
            Rf = _rx(-0.2) @ _ry(sx * 0.08)
            T[f"foot_{s}"] = (Rf, A2 - Rf @ An)
            J2[f"thigh_{s}"], J2[f"shin_{s}"], J2[f"foot_{s}"] = H2, K2, A2

            # Transform shoulder under spine rotation
            Sh0, El0, Wr0 = J[f"upperarm_{s}"], J[f"forearm_{s}"], J[f"hand_{s}"]
            Sh2 = sp1 + R_sp @ (Sh0 - sp0)
            if hand_targets is not None:
                tgt = np.array(hand_targets[0 if s == "L" else 1], dtype=float)
                La1 = float(np.linalg.norm(El0 - Sh0))
                La2 = float(np.linalg.norm(Wr0 - El0))
                apole = np.array([sx * 0.4, -0.7, -0.5])
                El2, Wr2 = _solve_limb(Sh2, tgt, La1, La2, apole)
                Ru = _rot_to(El0 - Sh0, El2 - Sh2)
                Rf_a = _rot_to(Wr0 - El0, Wr2 - El2)
            else:
                rx, rz = arms[0 if s == "L" else 1]
                Ru = R_sp @ _rx(rx) @ _rz(sx * rz)
                El2 = Sh2 + Ru @ (El0 - Sh0)
                Rf_a = Ru @ _rx(-0.35)
                Wr2 = El2 + Rf_a @ (Wr0 - El0)
            T[f"upperarm_{s}"] = (Ru, Sh2 - Ru @ Sh0)
            T[f"forearm_{s}"] = (Rf_a, El2 - Rf_a @ El0)
            T[f"hand_{s}"] = (Rf_a, Wr2 - Rf_a @ Wr0)
            J2[f"upperarm_{s}"], J2[f"forearm_{s}"], J2[f"hand_{s}"] = Sh2, El2, Wr2
    else:
        # Standing pose (with optional stoop and arm rotations)
        sp0 = J["spine"]
        R_sp = _rx(stoop) if abs(stoop) > 1e-4 else np.eye(3)
        T["spine"] = (R_sp, sp0 - R_sp @ sp0)
        if abs(stoop) > 1e-4:
            R_hd = _rx(stoop * 0.25)
            hd0 = J["head"]
            hd1 = sp0 + R_sp @ (hd0 - sp0)
            T["head"] = (R_hd, hd1 - R_hd @ hd0)
            J2["head"] = hd1

        for s in "LR":
            sx = 1.0 if s == "L" else -1.0
            Sh0, El0, Wr0 = J[f"upperarm_{s}"], J[f"forearm_{s}"], J[f"hand_{s}"]
            Sh2 = sp0 + R_sp @ (Sh0 - sp0)
            if hand_targets is not None:
                tgt = np.array(hand_targets[0 if s == "L" else 1], dtype=float)
                La1 = float(np.linalg.norm(El0 - Sh0))
                La2 = float(np.linalg.norm(Wr0 - El0))
                apole = np.array([sx * 0.35, -0.7, -0.6])
                El2, Wr2 = _solve_limb(Sh2, tgt, La1, La2, apole)
                Ru = _rot_to(El0 - Sh0, El2 - Sh2)
                Rf_a = _rot_to(Wr0 - El0, Wr2 - El2)
            else:
                rx, rz = arms[0 if s == "L" else 1]
                # rx < 0 swings forward; subtle natural elbow bend when arm swings forward
                Ru = R_sp @ _rx(rx * 0.65) @ _rz(sx * rz)
                El2 = Sh2 + Ru @ (El0 - Sh0)
                eb = min(0.0, rx * 0.55)
                Rf_a = R_sp @ _rx(rx + eb * 0.4) @ _rz(sx * rz * 0.8)
                Wr2 = El2 + Rf_a @ (Wr0 - El0)
            T[f"upperarm_{s}"] = (Ru, Sh2 - Ru @ Sh0)
            T[f"forearm_{s}"] = (Rf_a, El2 - Rf_a @ El0)
            T[f"hand_{s}"] = (Rf_a, Wr2 - Rf_a @ Wr0)
            J2[f"upperarm_{s}"], J2[f"forearm_{s}"], J2[f"hand_{s}"] = Sh2, El2, Wr2

    out = np.zeros_like(V)
    for b, (R, t) in T.items():
        w = B.W_body[:, BI[b]]
        if w.any():
            out += w[:, None] * (V @ R.T + t)
    return out, J2


def _add_direct(A, V, F, col, m=None, tint=0, flat=False):
    """Append (V, F) directly to Asset A without _signed_volume reversal (for open material sub-parts)."""
    if not F:
        return
    if m is not None:
        V, F = xf((V, F), m)
        if m.determinant() < 0:
            F = [tuple(reversed(f)) for f in F]
    o = len(A.V)
    A.V.extend(tuple(p) for p in V)
    n = len(V)
    A.UV.extend([None] * n)
    A.FL.extend([0.0] * n)
    A.NN.extend([None] * n)
    if col in MAT:
        hx, rough, metal = MAT[col]
        A.pbr = True
    else:
        hx, (rough, metal) = col, RM0
    c = hexc(hx) + (rough, metal)
    for f in F:
        A.F.append(tuple(i + o for i in f))
        A.fc.append(c)
        A.ft.append(tint)
        A.ff.append(flat)


def _decimate_by_mat(V, F, face_mats, mat_names, ratio):
    """Collapse-decimate a watertight body mesh in Blender while keeping material region boundaries."""
    me = bpy.data.meshes.new("_mh_tmp")
    me.from_pydata([(float(x), float(-z), float(y)) for x, y, z in V], [], F)
    for mn in mat_names:
        me.materials.append(bpy.data.materials.new(mn))
    me.polygons.foreach_set("material_index", face_mats)
    ob = bpy.data.objects.new("_mh_tmp", me)
    bpy.context.scene.collection.objects.link(ob)

    dec = ob.modifiers.new("dec", "DECIMATE")
    dec.ratio = ratio
    dec.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))

    n = len(me2.vertices)
    P = np.zeros(n * 3, dtype=np.float32)
    me2.vertices.foreach_get("co", P)
    P = P.reshape(-1, 3)
    # Blender (X, Y, Z) -> three.js (X, Z, -Y)
    V3 = [(float(p[0]), float(p[2]), float(-p[1])) for p in P]

    groups = [[] for _ in mat_names]
    for p in me2.polygons:
        groups[p.material_index].append(tuple(int(vi) for vi in p.vertices))

    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me2)
    bpy.data.meshes.remove(me)

    # Compact each group's vertex list so unused vertices aren't exported
    out = {}
    for mi, mn in enumerate(mat_names):
        faces = groups[mi]
        if not faces:
            continue
        used = sorted({vi for f in faces for vi in f})
        rm = {vi: i for i, vi in enumerate(used)}
        out[mn] = ([V3[vi] for vi in used], [tuple(rm[vi] for vi in f) for f in faces])
    return out


def _skirt_loft(y_waist, y_hem, r_x, r_z, flare=0.05, seg=14, back_bias=-0.01):
    """Closed skirt/robe/tunic shell from y_waist down to y_hem (three.js coords)."""
    secs = []
    for k in range(5):
        t = k / 4.0
        y = y_waist + (y_hem - y_waist) * t
        rx = r_x + flare * (t ** 1.15)
        rz = r_z + flare * 0.9 * (t ** 1.15)
        zc = back_bias * (1.0 - t)
        secs.append([(rx * sin(2 * pi * i / seg), y, zc + rz * cos(2 * pi * i / seg)) for i in range(seg)])
    # Taper top & bottom rims inward cleanly to close volume without protruding
    top = [(x * 0.55, y_waist + 0.01, z) for x, _, z in secs[0]]
    bot = [(x * 0.72, y_hem + 0.02, z) for x, _, z in secs[-1]]
    secs = [top] + secs + [bot]
    V_s, F_s = [], []
    n = seg
    for s in secs:
        V_s.extend(s)
    for k in range(len(secs) - 1):
        a, b = k * n, (k + 1) * n
        for i in range(n):
            j = (i + 1) % n
            F_s.append((a + i, a + j, b + j, b + i))
    F_s.append(tuple(range(n - 1, -1, -1)))
    F_s.append(tuple(range((len(secs) - 1) * n, len(secs) * n)))
    return V_s, F_s


def _add_hat(A, hat, hm, s=1.0, hair_c="#1d1a18", hat_col=None):
    """Attach traditional / everyday headgear at head joint matrix hm (three.js space)."""
    if not hat:
        return 0.0
    if hat == "nonla":
        A.add(cone(0.26 * s, 0.18 * s, 14), "leaf_hat", hm @ Matrix.Translation((0, 0.255 * s, 0)))
        A.add(lathe([(0.264 * s, -0.004 * s), (0.268 * s, 0.006 * s), (0.24 * s, 0.012 * s)], 14), "#c9b37a", hm @ Matrix.Translation((0, 0.166 * s, 0)))
        return 0.15 * s
    if hat == "headwrap":
        c = hat_col or "#1d1a18"
        A.add(cyl(0.118 * s, 0.114 * s, 0.09 * s, 10), c, hm @ Matrix.Translation((0, 0.17 * s, -0.005 * s)) @ Matrix.Rotation(-0.15, 4, 'X') @ Matrix.Diagonal((0.96, 1.0, 1.08, 1)))
        return 0.04 * s
    if hat == "hood":
        c = hat_col or "#ffffff"
        t_ = 1 if c == "#ffffff" else 0
        A.add(sphere(0.132 * s, 10, 6, y0=-0.25), "fabric" if c == "#ffffff" else c, hm @ Matrix.Translation((0, 0.145 * s, -0.02 * s)) @ Matrix.Rotation(0.1, 4, 'X') @ Matrix.Diagonal((0.96, 1.0, 1.12, 1)), tint=t_)
        return 0.04 * s
    if hat == "hardhat":
        c = hat_col or "#f2c230"
        A.add(sphere(0.115 * s, 10, 6, y0=0.0), c, hm @ Matrix.Translation((0, 0.14 * s, 0.01 * s)) @ Matrix.Diagonal((0.95, 0.95, 1.08, 1)))
        A.add(box(0.16 * s, 0.018 * s, 0.06 * s), c, hm @ Matrix.Translation((0, 0.145 * s, 0.11 * s)) @ Matrix.Rotation(0.15, 4, 'X'))
        return 0.04 * s
    if hat == "helmet":
        c = hat_col or "#c0392b"
        A.add(sphere(0.122 * s, 10, 6, y0=-0.12), c, hm @ Matrix.Translation((0, 0.145 * s, 0.005 * s)) @ Matrix.Rotation(-0.12, 4, 'X') @ Matrix.Diagonal((0.96, 1.0, 1.1, 1)))
        A.add(box(0.15 * s, 0.014 * s, 0.055 * s), c, hm @ Matrix.Translation((0, 0.155 * s, 0.125 * s)) @ Matrix.Rotation(0.22, 4, 'X'))
        return 0.03 * s
    if hat == "pith":
        c = hat_col or "#6f7a4a"
        A.add(sphere(0.12 * s, 10, 5, y0=0.0), c, hm @ Matrix.Translation((0, 0.145 * s, 0.0)) @ Matrix.Diagonal((0.95, 0.85, 1.12, 1)))
        A.add(cyl(0.165 * s, 0.17 * s, 0.016 * s, 12), "#66713f", hm @ Matrix.Translation((0, 0.148 * s, 0.005 * s)) @ Matrix.Diagonal((0.95, 1.0, 1.12, 1)))
        return 0.03 * s
    if hat == "bucket":
        c = hat_col or "#e8e0cc"
        A.add(cyl(0.10 * s, 0.112 * s, 0.08 * s, 10), c, hm @ Matrix.Translation((0, 0.175 * s, 0.0)))
        A.add(cyl(0.17 * s, 0.17 * s, 0.014 * s, 12), "#ddd4bd", hm @ Matrix.Translation((0, 0.14 * s, 0.0)) @ Matrix.Rotation(0.08, 4, 'X'))
        return 0.04 * s
    if hat == "cap":
        c = hat_col or "#3a4a5a"
        A.add(sphere(0.11 * s, 10, 5, y0=0.0), c, hm @ Matrix.Translation((0, 0.14 * s, 0.0)) @ Matrix.Diagonal((0.94, 0.9, 1.06, 1)))
        A.add(box(0.13 * s, 0.014 * s, 0.075 * s), c, hm @ Matrix.Translation((0, 0.145 * s, 0.105 * s)) @ Matrix.Rotation(0.1, 4, 'X'))
        return 0.03 * s
    if hat == "beret":
        c = hat_col or "#2b2a30"
        A.add(cyl(0.12 * s, 0.13 * s, 0.055 * s, 10), c, hm @ Matrix.Translation((0.01 * s, 0.195 * s, -0.01 * s)) @ Matrix.Rotation(-0.15, 4, 'X') @ Matrix.Rotation(-0.12, 4, 'Z'))
        return 0.04 * s
    return 0.0


def dress_panels(A, y, col, tint=0, w=0.23, hem=0.12):
    """An áo dài's front and back panels on a small figure: flat on belly and seat, then plumb to `hem` above the ankle."""
    at = [v for v in A.V if abs(v[0]) < 0.12]
    for s in (1, -1):
        rows, z = [], 0.0
        for q in (y["waist"], y["hip"], y["hip"] - 0.14, y["knee"], y["ankle"] + hem):
            z = max([z] + [s * v[2] + 0.008 for v in at if abs(v[1] - q) < 0.06 and s * v[2] < 0.16])
            k = w * (0.5 + 0.06 * (y["waist"] - q))
            rows.append([(-k, q, s * (z - 0.012)), (0.0, q, s * z), (k, q, s * (z - 0.012)), (k, q, s * (z - 0.018)), (0.0, q, s * (z - 0.006)), (-k, q, s * (z - 0.018))])
        A.add(loft(rows), col, tint=tint)


def mh_figure(
    A,
    *,
    top="#ffffff",
    bottom="#ffffff",
    t_top=1,
    t_bot=2,
    skin="#e9c3a0",
    hair="short",
    hair_c="#1d1a18",
    hat=None,
    hat_col=None,
    skirt=False,
    robe=False,
    legs="long",
    sleeves="long",
    arms=((0.0, 0.0), (0.0, 0.0)),
    hand_targets=None,
    stoop=0.0,
    girth=1.0,
    gender=0.5,
    age=0.5,
    height=None,
    feet="#2a2622",
    m=None,
    target_tris=440,
    face_mask=False,
):
    """Add a MakeHuman-proportioned standing/posed static figure (~350–550 tris) to Asset A.

    Returns anchor dict: torso, head, hand_L, hand_R, hips (4x4 Matrix in model space).
    """
    B = _base()
    # Map girth to MakeHuman weight/muscle
    wt = min(1.0, max(0.25, 0.48 + (girth - 1.0) * 1.1))
    mu = min(0.8, max(0.3, 0.5 + (girth - 1.0) * 0.4))
    V, J = _straight_body(gender=gender, age=age, muscle=mu, weight=wt, height=0.5)

    # Pose body (standing or with stoop / arms / IK)
    V, J = _pose_body(V, J, stoop=stoop, arms=arms, hand_targets=hand_targets)

    # Compute normals on the posed body to offset clothing/hair slightly proud of skin
    N = _vnormals(V, B.closed_faces)
    y_hip = float(J["hips"][1])
    y_waist = float(J["spine"][1]) - 0.03
    y_neck = float(J["head"][1])
    y_knee = float(J["shin_L"][1])
    y_ankle = float(J["foot_L"][1])
    y_elbow = float(J["forearm_L"][1])
    y_wrist = float(J["hand_L"][1])
    y_top = float(V[:, 1].max())

    # Classification masks per body vertex
    arm_m = B.arm_w > 0.5
    leg_m = B.leg_w > 0.5
    head_m = B.head_w > 0.5
    if sleeves == "long":
        sl_y = y_wrist + 0.02
    elif sleeves == "short":
        sl_y = y_elbow + 0.06
    else:
        sl_y = y_top + 1.0  # none

    hem_y = y_hip - 0.04
    if legs == "long":
        cuff_y = y_ankle + 0.035
    elif legs == "rolled":
        cuff_y = y_ankle + 0.18
    elif legs == "shorts":
        cuff_y = y_knee + 0.06
    else:
        cuff_y = y_waist + 0.02  # skirt/dress/robe covers with loft below

    # Front neckline scoop
    neck_z = float(J["head"][2])
    front = np.clip((V[:, 2] - neck_z) / 0.06, 0.0, 1.0)
    neck_cut = y_neck - 0.015 - 0.035 * front
    top_m = (~arm_m & ~head_m & (V[:, 1] >= hem_y) & (V[:, 1] <= neck_cut)) | (arm_m & (V[:, 1] >= sl_y))

    bot_m = (~arm_m & ~head_m & (V[:, 1] < hem_y) & (V[:, 1] >= cuff_y))
    shoe_m = (leg_m & (V[:, 1] <= y_ankle + 0.025)) if feet != skin else np.zeros(len(V), bool)

    # Scalp/hair region
    hv = head_m & (V[:, 1] > y_neck + 0.02)
    zc_h = float((V[hv, 2].max() + V[hv, 2].min()) * 0.5) if hv.any() else neck_z
    ang = np.arctan2(np.abs(V[:, 0]), V[:, 2] - zc_h) / pi
    hair_line = np.where(ang < 0.4, y_top - 0.04, np.where(ang < 0.65, y_top - 0.11, y_neck + 0.045))
    hair_m = hv & (V[:, 1] >= hair_line) if hair else np.zeros(len(V), bool)

    # Clothing thickness offset along normals
    off = np.zeros(len(V))
    off[top_m] = 0.010
    off[bot_m] = 0.009
    off[shoe_m] = 0.005
    off[hair_m] = 0.008
    V_dressed = V + N * off[:, None]
    V_dressed[:, 1] -= float(V_dressed[:, 1].min())

    # Assign per-face material index
    mats = ["skin", "top", "bot", "shoe", "hair"]
    f_mats = []
    for f in B.closed_faces:
        # Majority vote / priority: hair > shoe > top > bot > skin
        if sum(hair_m[i] for i in f) >= 2:
            f_mats.append(4)
        elif sum(shoe_m[i] for i in f) >= 2:
            f_mats.append(3)
        elif sum(top_m[i] for i in f) >= 2:
            f_mats.append(1)
        elif sum(bot_m[i] for i in f) >= 2:
            f_mats.append(2)
        else:
            f_mats.append(0)

    # Cache decimated mesh by geometry-affecting signature (not color/tint)
    c_key = (
        round(gender, 2), round(age, 2), round(girth, 2), round(stoop, 2),
        sleeves, legs, bool(hair), feet == skin,
        tuple((round(a[0], 2), round(a[1], 2)) for a in arms),
        tuple(tuple(round(x, 2) for x in t) for t in hand_targets) if hand_targets else None,
        int(target_tris),
    )
    if c_key not in _DEC_CACHE:
        ratio = max(0.012, min(0.08, (target_tris * 0.52) / len(B.closed_faces)))
        _DEC_CACHE[c_key] = _decimate_by_mat(V_dressed, B.closed_faces, f_mats, mats, ratio)
    parts = _DEC_CACHE[c_key]

    # Compute scale to match requested catalog height (accounting for hat above head)
    raw_h = float(V_dressed[:, 1].max())
    hat_extra = {
        "nonla": 0.105, "hardhat": 0.035, "helmet": 0.03, "hood": 0.04,
        "pith": 0.03, "bucket": 0.04, "cap": 0.03, "beret": 0.04, "headwrap": 0.04,
    }.get(hat, 0.0)
    sc = (height / (raw_h + hat_extra)) if height else 1.0

    xf_base = (m if m is not None else Matrix.Identity(4)) @ Matrix.Diagonal((sc, sc, sc, 1.0))

    mat_col = {
        "skin": (skin, 0),
        "top": ("fabric" if top == "#ffffff" else top, t_top),
        "bot": ("fabric" if bottom == "#ffffff" else bottom, t_bot),
        "shoe": (feet, 0),
        "hair": (hair_c, 0),
    }
    for mn, (pv, pf) in parts.items():
        col, tint = mat_col[mn]
        _add_direct(A, pv, pf, col, m=xf_base, tint=tint)

    # Hair details (long back curtain or bun or pigtails)
    if hair == "long":
        A.add(box(0.18, 0.28, 0.055), hair_c, xf_base @ Matrix.Translation((0.0, y_neck - 0.02, zc_h - 0.095)), bev=0.018)
    elif hair == "bun":
        A.add(sphere(0.048, 7, 5), hair_c, xf_base @ Matrix.Translation((0.0, y_top - 0.075, zc_h - 0.105)))
    elif hair == "pigtails":
        for sx in (1, -1):
            A.add(sphere(0.045, 6, 4), hair_c, xf_base @ Matrix.Translation((sx * 0.095, y_neck + 0.08, zc_h - 0.03)))

    # Optional skirt / dress / robe closed volume
    if skirt or legs in ("dress", "robe"):
        y_s0 = y_waist + 0.02
        if isinstance(skirt, (int, float)) and not isinstance(skirt, bool):
            y_s1 = float(skirt) * y_knee
        else:
            y_s1 = (y_ankle + 0.04) if (robe or legs == "robe") else (y_knee - 0.08)
        rx0 = 0.145 * girth
        rz0 = 0.115 * girth
        sk = _skirt_loft(y_s0, y_s1, rx0, rz0, flare=0.075 if legs == "robe" else 0.06, seg=12, back_bias=float(J["hips"][2]))
        A.add(sk, "fabric" if bottom == "#ffffff" else bottom, xf_base, tint=t_bot)

    hm = xf_base @ Matrix.Translation(tuple(J["head"]))
    if hat:
        _add_hat(A, hat, hm, s=1.0, hair_c=hair_c, hat_col=hat_col)
    if face_mask:
        A.add(box(0.11, 0.065, 0.035), "#8fa3b4", xf_base @ Matrix.Translation((0.0, y_neck + 0.075, neck_z + 0.088)), bev=0.008)

    # Return anchor matrices in model space
    def _mat_at(pos, rx=0.0):
        return xf_base @ Matrix.Translation(tuple(pos)) @ Matrix.Rotation(rx, 4, 'X')

    return {
        "torso": _mat_at((0.0, (y_waist + y_neck) * 0.5, float(J["spine"][2])), stoop),
        "hips": _mat_at(J["hips"]),
        "head": hm,
        "hand_L": _mat_at(J["hand_L"]),
        "hand_R": _mat_at(J["hand_R"]),
        "y_top": raw_h * sc,
        "scale": sc,
        "y": {
            "neck": y_neck * sc, "waist": y_waist * sc, "hip": y_hip * sc,
            "knee": y_knee * sc, "ankle": y_ankle * sc, "wrist": y_wrist * sc,
        },
    }


def mh_rider(
    A,
    z,
    seat,
    helmet="#c0392b",
    reach=0.5,
    bar_y=1.0,
    lean=0.18,
    hat="helmet",
    t_shirt=2,
    shirt="#ffffff",
    pants="#2f3a4f",
    gender=0.75,
    age=0.5,
    scale=1.0,
    leg_spread=0.16,
    foot_y=None,
    foot_z=None,
    mask=True,
    target_tris=360,
):
    """MakeHuman-proportioned seated motorbike/bicycle/xích lô/oxcart/saddle rider with hands on grips."""
    B = _base()
    V, J = _straight_body(gender=gender, age=age, muscle=0.55, weight=0.5, height=0.52)

    # Scale MakeHuman body (~1.66 m standing equivalent * scale)
    sc = 1.04 * scale
    V = V * sc
    J = {k: v * sc for k, v in J.items()}

    # Seat pose parameters
    hip_y = seat + 0.08 * scale
    hip_z = z
    fy = foot_y if foot_y is not None else max(0.24, seat - 0.52 * scale)
    fz = foot_z if foot_z is not None else (z + max(0.16, min(0.42, reach * 0.52)) * scale)
    hx = 0.22 * scale
    hz = z + reach

    V, J = _pose_body(
        V, J,
        hand_targets=((hx, bar_y, hz), (-hx, bar_y, hz)),
        seat_pose={
            "hip_y": hip_y, "hip_z": hip_z, "lean": lean,
            "leg_spread": leg_spread, "foot_y": fy, "foot_z": fz,
        },
    )

    N = _vnormals(V, B.closed_faces)
    arm_m = B.arm_w > 0.5
    leg_m = B.leg_w > 0.5
    head_m = B.head_w > 0.5

    # Local bone-based region masks (robust to seated bend!)
    hand_m = B.W_body[:, BI["hand_L"]] + B.W_body[:, BI["hand_R"]] > 0.5
    foot_m = B.W_body[:, BI["foot_L"]] + B.W_body[:, BI["foot_R"]] > 0.5
    top_m = (~head_m & ~leg_m & ~hand_m)
    bot_m = (leg_m & ~foot_m)
    hair_m = head_m & (V[:, 1] > float(J["head"][1]) + 0.08)

    off = np.zeros(len(V))
    off[top_m] = 0.011
    off[bot_m] = 0.009
    off[foot_m] = 0.005
    off[hair_m] = 0.007
    V_dressed = V + N * off[:, None]

    mats = ["skin", "top", "bot", "shoe", "hair"]
    f_mats = []
    for f in B.closed_faces:
        if sum(hair_m[i] for i in f) >= 2:
            f_mats.append(4)
        elif sum(foot_m[i] for i in f) >= 2:
            f_mats.append(3)
        elif sum(top_m[i] for i in f) >= 2:
            f_mats.append(1)
        elif sum(bot_m[i] for i in f) >= 2:
            f_mats.append(2)
        else:
            f_mats.append(0)

    c_key = ("rider", round(z, 2), round(seat, 2), round(reach, 2), round(bar_y, 2), round(lean, 2),
             round(gender, 2), round(age, 2), round(scale, 2), round(leg_spread, 2),
             round(fy, 2), round(fz, 2), int(target_tris))
    if c_key not in _DEC_CACHE:
        ratio = max(0.012, min(0.07, (target_tris * 0.5) / len(B.closed_faces)))
        _DEC_CACHE[c_key] = _decimate_by_mat(V_dressed, B.closed_faces, f_mats, mats, ratio)
    parts = _DEC_CACHE[c_key]

    mat_col = {
        "skin": ("#e9c3a0", 0),
        "top": ("fabric" if shirt == "#ffffff" else shirt, t_shirt),
        "bot": (pants, 0),
        "shoe": ("#2a2622", 0),
        "hair": ("#1d1a18", 0),
    }
    for mn, (pv, pf) in parts.items():
        col, tint = mat_col[mn]
        _add_direct(A, pv, pf, col, tint=tint)

    hm = Matrix.Translation(tuple(J["head"]))
    if hat == "helmet":
        _add_hat(A, "helmet", hm, s=scale, hat_col=helmet)
        if mask:
            A.add(box(0.11 * scale, 0.065 * scale, 0.035 * scale), "#8fa3b4",
                  hm @ Matrix.Translation((0.0, 0.075 * scale, 0.088 * scale)) @ Matrix.Rotation(-0.1, 4, 'X'), bev=0.008 * scale)
    elif hat == "nonla":
        _add_hat(A, "nonla", hm, s=scale)
    elif hat:
        _add_hat(A, hat, hm, s=scale, hat_col=helmet)

    return hm


def mh_pillion(
    A,
    z=-0.72,
    seat=0.8,
    shirt="#e8e4da",
    helmet="#d8483a",
    t=0,
    hair=False,
    legs="#2f3a4f",
    hat="helmet",
    gender=0.2,
    target_tris=320,
):
    """MakeHuman-proportioned seated passenger sitting upright behind the rider."""
    B = _base()
    V, J = _straight_body(gender=gender, age=0.5, muscle=0.45, weight=0.48, height=0.52)
    sc = 1.01
    V = V * sc
    J = {k: v * sc for k, v in J.items()}

    hip_y = seat + 0.08
    V, J = _pose_body(
        V, J,
        hand_targets=((0.17, seat + 0.16, z + 0.22), (-0.17, seat + 0.16, z + 0.22)),
        seat_pose={
            "hip_y": hip_y, "hip_z": z, "lean": 0.05,
            "leg_spread": 0.17, "foot_y": max(0.32, seat - 0.44), "foot_z": z + 0.34,
        },
    )

    N = _vnormals(V, B.closed_faces)
    leg_m = B.leg_w > 0.5
    head_m = B.head_w > 0.5
    hand_m = B.W_body[:, BI["hand_L"]] + B.W_body[:, BI["hand_R"]] > 0.5
    foot_m = B.W_body[:, BI["foot_L"]] + B.W_body[:, BI["foot_R"]] > 0.5
    top_m = (~head_m & ~leg_m & ~hand_m)
    bot_m = (leg_m & ~foot_m)
    hair_m = head_m & (V[:, 1] > float(J["head"][1]) + 0.08)

    off = np.zeros(len(V))
    off[top_m] = 0.011
    off[bot_m] = 0.009
    off[foot_m] = 0.005
    off[hair_m] = 0.007
    V_dressed = V + N * off[:, None]

    mats = ["skin", "top", "bot", "shoe", "hair"]
    f_mats = []
    for f in B.closed_faces:
        if sum(hair_m[i] for i in f) >= 2:
            f_mats.append(4)
        elif sum(foot_m[i] for i in f) >= 2:
            f_mats.append(3)
        elif sum(top_m[i] for i in f) >= 2:
            f_mats.append(1)
        elif sum(bot_m[i] for i in f) >= 2:
            f_mats.append(2)
        else:
            f_mats.append(0)

    c_key = ("pillion", round(z, 2), round(seat, 2), round(gender, 2), int(target_tris))
    if c_key not in _DEC_CACHE:
        ratio = max(0.012, min(0.07, (target_tris * 0.5) / len(B.closed_faces)))
        _DEC_CACHE[c_key] = _decimate_by_mat(V_dressed, B.closed_faces, f_mats, mats, ratio)
    parts = _DEC_CACHE[c_key]

    mat_col = {
        "skin": ("#e9c3a0", 0),
        "top": ("fabric" if shirt == "#ffffff" else shirt, t),
        "bot": (legs, 0),
        "shoe": ("#2a2622", 0),
        "hair": ("#1d1a18", 0),
    }
    for mn, (pv, pf) in parts.items():
        col, tint = mat_col[mn]
        _add_direct(A, pv, pf, col, tint=tint)

    hm = Matrix.Translation(tuple(J["head"]))
    if hair:
        A.add(box(0.16, 0.24, 0.05), "#1d1a18", hm @ Matrix.Translation((0.0, -0.02, -0.09)), bev=0.015)
    if helmet and hat == "helmet":
        _add_hat(A, "helmet", hm, s=1.0, hat_col=helmet)
    elif hat and hat != "helmet":
        _add_hat(A, hat, hm, s=1.0, hat_col=helmet)
    return hm
