"""Audits all 64 NPCs across 6 animation pose families (idle, walk, run, bike, moto, car).

Loads shipped `web/assets/game/chars/people-*.glb.gz` + `people-base.glb.gz` (or
live `CH.dress()` via `--from-dress`) and checks per-character across 6 pose families:
1. Garment triangle edge stretch (`<= 1.9x` for `rest >= 4 mm`; also tracks `>= 2 mm`).
2. Dynamic skin-cloth intersections (`new_tris` beyond rest baseline).
3. Dynamic inter-garment intersections (`new_tris` between welded garment shells).
4. Flap inversion / extreme pitch (`flap_F`, `flap_F2`, `flap_B`, `flap_B2`).
5. Floating disconnected components in rest pose (`> 1.5 cm` full-vertex minimum distance).

Usage:
  blender -b --factory-startup -P tools/blender/photoreal/audit_npc_poses.py -- \\
    --out-json /tmp/audit_npc_poses.json --out-md /tmp/audit_npc_poses.md
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import struct
import subprocess
import sys
from collections import Counter, deque
from pathlib import Path

import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[3]
CHARS_DIR = ROOT / "web" / "assets" / "game" / "chars"


def _read_glb(path: Path) -> tuple[dict, bytes]:
    data = gzip.open(path, "rb").read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20 : 20 + jlen])
    blen = struct.unpack_from("<I", data, 20 + jlen)[0]
    b = data[20 + jlen + 8 : 20 + jlen + 8 + blen]
    return j, b


def _read_acc(j: dict, b: bytes, ai: int) -> np.ndarray:
    a = j["accessors"][ai]
    bv = j["bufferViews"][a["bufferView"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = bv.get("byteStride")
    ct = a["componentType"]
    dt = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[ct]
    nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    item = np.dtype(dt).itemsize * nc
    cnt = a["count"]
    if stride and stride > item:
        raw = np.frombuffer(b, dtype=np.uint8, count=cnt * stride, offset=off).reshape(cnt, stride)[:, :item]
        arr = np.frombuffer(raw.tobytes(), dtype=dt).reshape(cnt, nc)
    else:
        arr = np.frombuffer(b, dtype=dt, count=cnt * nc, offset=off).reshape(cnt, nc)
    if a.get("normalized"):
        scale = {5122: 32767.0, 5121: 255.0, 5123: 65535.0, 5120: 127.0}[ct]
        arr = arr.astype(np.float64) / scale
        if ct in (5120, 5122):
            arr = np.maximum(arr, -1.0)
    return arr


def _load_clips(man: dict, from_dress: bool = False):
    j_base, b_base = _read_glb(CHARS_DIR / "people-base.glb.gz")
    nodes = j_base["nodes"]
    name_to_node = {n.get("name"): i for i, n in enumerate(nodes) if n.get("name")}
    parent_of: dict[int, int] = {}
    rest_trans: dict[int, Vector] = {}
    rest_rot: dict[int, Quaternion] = {}
    for i, n in enumerate(nodes):
        t = n.get("translation", [0.0, 0.0, 0.0])
        r = n.get("rotation", [0.0, 0.0, 0.0, 1.0])
        rest_trans[i] = Vector(t)
        rest_rot[i] = Quaternion((r[3], r[0], r[1], r[2]))
        for c in n.get("children", []):
            parent_of[c] = i

    bone_names = list(man["bones"])
    bone_node_idx = [name_to_node[bn] for bn in bone_names]
    if from_dress:
        sys.path.insert(0, str(ROOT / "tools" / "blender"))
        import chars as CH

        name_to_ni = {bn: ni for bn, ni in zip(bone_names, bone_node_idx)}
        for b, p, _ in CH.BONES:
            if b not in name_to_ni:
                continue
            ni = name_to_ni[b]
            rest_trans[ni] = Vector(CH.REST[b]) - (Vector(CH.REST[p]) if p else Vector((0.0, 0.0, 0.0)))
            rest_rot[ni] = Quaternion((1.0, 0.0, 0.0, 0.0))
        clips = {}
        for cname, dur, fps, fn, meta in CH.CLIPS:
            times, poses = CH.sample(cname, dur, fps, fn, once=meta.get("loop") is False)
            t_arr = np.asarray(times, dtype=np.float64)
            tracks = {}
            for b, p, _ in CH.BONES:
                if p is None or b not in name_to_ni:
                    continue
                ni = name_to_ni[b]
                qs = CH.quat_track([s.q[b] for s in poses])
                tracks[(ni, "rotation")] = (t_arr, np.array([(q.x, q.y, q.z, q.w) for q in qs], dtype=np.float64))
            ni_h = name_to_ni["hips"]
            tracks[(ni_h, "translation")] = (t_arr, np.array([tuple(s.hip) for s in poses], dtype=np.float64))
            clips[cname] = {"duration": float(dur), "tracks": tracks}
        return nodes, bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, clips

    clips = {}
    for anim in j_base.get("animations", []):
        cname = anim["name"]
        dur = 0.0
        tracks = {}
        for ch in anim["channels"]:
            ni = ch["target"]["node"]
            path = ch["target"]["path"]
            samp = anim["samplers"][ch["sampler"]]
            times = _read_acc(j_base, b_base, samp["input"]).ravel()
            vals = _read_acc(j_base, b_base, samp["output"])
            if len(times):
                dur = max(dur, float(times[-1]))
            tracks[(ni, path)] = (times, vals)
        clips[cname] = {"duration": dur, "tracks": tracks}
    return nodes, bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, clips


def _sample_track(times: np.ndarray, vals: np.ndarray, t: float, is_quat: bool):
    if len(times) == 0:
        return None
    if t <= times[0] or len(times) == 1:
        v = vals[0]
        return Quaternion((v[3], v[0], v[1], v[2])) if is_quat else Vector(v)
    if t >= times[-1]:
        v = vals[-1]
        return Quaternion((v[3], v[0], v[1], v[2])) if is_quat else Vector(v)
    idx = max(0, min(len(times) - 2, int(np.searchsorted(times, t, side="right")) - 1))
    t0, t1 = float(times[idx]), float(times[idx + 1])
    u = (t - t0) / max(t1 - t0, 1e-9)
    if is_quat:
        v0, v1 = vals[idx], vals[idx + 1]
        return Quaternion((v0[3], v0[0], v0[1], v0[2])).slerp(Quaternion((v1[3], v1[0], v1[1], v1[2])), u)
    return Vector(vals[idx]).lerp(Vector(vals[idx + 1]), u)


def _eval_fk(bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, clip, t_sec: float):
    local_T = {ni: rest_trans[ni].copy() for ni in bone_node_idx}
    local_R = {ni: rest_rot[ni].copy() for ni in bone_node_idx}
    if clip is not None:
        tracks = clip["tracks"]
        for ni in bone_node_idx:
            if (ni, "translation") in tracks:
                v = _sample_track(*tracks[(ni, "translation")], t_sec, False)
                if v is not None:
                    local_T[ni] = v
            if (ni, "rotation") in tracks:
                q = _sample_track(*tracks[(ni, "rotation")], t_sec, True)
                if q is not None:
                    local_R[ni] = q
    world_M = {}
    for bn, ni in zip(bone_names, bone_node_idx):
        m_loc = Matrix.Translation(local_T[ni]) @ local_R[ni].to_matrix().to_4x4()
        p = parent_of.get(ni)
        world_M[ni] = (world_M[p] @ m_loc) if (p is not None and p in world_M) else m_loc
    return {bn: world_M[ni] for bn, ni in zip(bone_names, bone_node_idx)}, local_R


def _solve_leg_ik(world_M, local_R, bone_names, bone_node_idx, rest_trans, side: str, target_w: Vector, pole_dir_w: Vector):
    th_b, sh_b, ft_b = f"thigh_{side}", f"shin_{side}", f"foot_{side}"
    P = world_M[th_b].to_translation()
    K = world_M[sh_b].to_translation()
    A = world_M[ft_b].to_translation()
    a_len, b_len = (K - P).length, (A - K).length
    d = target_w - P
    raw_d = d.length
    if raw_d < 1e-6 or a_len < 1e-4 or b_len < 1e-4:
        return
    min_l = abs(a_len - b_len) + 1e-4
    max_l = max(min_l + 1e-4, a_len + b_len - 2e-4)
    L = max(min_l, min(max_l, raw_d))
    u = d / raw_d
    p_dir = pole_dir_w - u * pole_dir_w.dot(u)
    if p_dir.length < 1e-5:
        p_dir = Vector((0, 0, 1)) - u * u.z
    p_dir.normalize()
    cos_a = max(-1.0, min(1.0, (a_len * a_len + L * L - b_len * b_len) / (2.0 * a_len * L)))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
    up_dir = (u * cos_a + p_dir * sin_a).normalized()
    kx = P + up_dir * a_len
    tx = P + u * L
    lo_dir = (tx - kx).normalized()
    side_x = p_dir.cross(u).normalized()

    def _orient(parent_world_m: Matrix, dir_v: Vector):
        vy = -dir_v.normalized()
        front = side_x.cross(vy).normalized()
        vz = (front - vy * front.dot(vy)).normalized()
        vx = vy.cross(vz).normalized()
        rot_w = Matrix((vx, vy, vz)).transposed().to_quaternion()
        return parent_world_m.to_quaternion().inverted() @ rot_w

    bname_to_ni = {bn: ni for bn, ni in zip(bone_names, bone_node_idx)}
    q_th = _orient(world_M["hips"], up_dir)
    local_R[bname_to_ni[th_b]] = q_th
    world_M[th_b] = world_M["hips"] @ Matrix.Translation(rest_trans[bname_to_ni[th_b]]) @ q_th.to_matrix().to_4x4()
    q_sh = _orient(world_M[th_b], lo_dir)
    local_R[bname_to_ni[sh_b]] = q_sh
    world_M[sh_b] = world_M[th_b] @ Matrix.Translation(rest_trans[bname_to_ni[sh_b]]) @ q_sh.to_matrix().to_4x4()
    world_M[ft_b] = world_M[sh_b] @ Matrix.Translation(rest_trans[bname_to_ni[ft_b]]) @ local_R[bname_to_ni[ft_b]].to_matrix().to_4x4()


def _build_pose_frames(spec, man, bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, clips):
    alias = spec.get("alias", {})
    al = lambda n: alias.get(n, n)
    scale = float(spec.get("scale", 1.0))
    ankle = float(man["rig"]["ankle"])
    frames = []

    for fam, cname, us in (
        ("idle", al("idle"), [0.0, 0.5]),
        ("walk", al("walk"), [0.0, 0.25, 0.375, 0.5, 0.75, 0.875]),
        ("run", al("run"), [0.0, 0.25, 0.375, 0.5, 0.75, 0.875]),
    ):
        cl = clips[cname]
        for u in us:
            wm, lr = _eval_fk(bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, cl, u * cl["duration"])
            frames.append((fam, f"{cname}@{u:.3f}", wm, lr))

    cl_ride = clips["ride"]
    wm0, lr0 = _eval_fk(bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, cl_ride, 0.0)
    frames.append(("bike", "ride@0", wm0, lr0))
    for ph_lbl, ph in (("pedal_90", math.pi * 0.5), ("pedal_270", math.pi * 1.5)):
        wm, lr = _eval_fk(bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, cl_ride, 0.0)
        arm_r = 0.165
        pL = Vector((0.11, -0.39 + math.sin(ph) * arm_r, 0.26 + math.cos(ph) * arm_r))
        pR = Vector((-0.11, -0.39 - math.sin(ph) * arm_r, 0.26 - math.cos(ph) * arm_r))
        _solve_leg_ik(wm, lr, bone_names, bone_node_idx, rest_trans, "L", pL, Vector((0.02, 0.0, 1.0)))
        _solve_leg_ik(wm, lr, bone_names, bone_node_idx, rest_trans, "R", pR, Vector((-0.02, 0.0, 1.0)))
        frames.append(("bike", ph_lbl, wm, lr))

    frames.append(("moto", "ride@0", wm0, lr0))
    wm_sc, lr_sc = _eval_fk(bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, cl_ride, 0.0)
    deck_y = -0.779 + 0.388 + (ankle + 0.004) * scale
    _solve_leg_ik(wm_sc, lr_sc, bone_names, bone_node_idx, rest_trans, "L", Vector((0.165, deck_y, 0.177)), Vector((0.14, 0.0, 0.99)).normalized())
    _solve_leg_ik(wm_sc, lr_sc, bone_names, bone_node_idx, rest_trans, "R", Vector((-0.165, deck_y, 0.177)), Vector((-0.14, 0.0, 0.99)).normalized())
    frames.append(("moto", "scooter_floor", wm_sc, lr_sc))

    wm_fd, lr_fd = _eval_fk(bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, cl_ride, 0.0)
    ground_y = -0.779 + (ankle + 0.016) * scale
    _solve_leg_ik(wm_fd, lr_fd, bone_names, bone_node_idx, rest_trans, "L", Vector((0.275, ground_y, 0.02)), Vector((0.18, 0.0, 0.98)).normalized())
    _solve_leg_ik(wm_fd, lr_fd, bone_names, bone_node_idx, rest_trans, "R", Vector((-0.165, deck_y, 0.177)), Vector((-0.14, 0.0, 0.99)).normalized())
    frames.append(("moto", "foot_down", wm_fd, lr_fd))

    cl_pil = clips["pillion"]
    wm_pil, lr_pil = _eval_fk(bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, cl_pil, 0.0)
    frames.append(("moto", "pillion@0", wm_pil, lr_pil))

    cl_drv = clips["drive"]
    wm_drv, lr_drv = _eval_fk(bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, cl_drv, 0.0)
    frames.append(("car", "drive@0", wm_drv, lr_drv))
    cl_pas = clips["passenger"]
    wm_pas, lr_pas = _eval_fk(bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, cl_pas, 0.0)
    frames.append(("car", "passenger@0", wm_pas, lr_pas))
    return frames


def _skin_verts(pos, joints, weights, ibm, joint_names, world_M):
    mats = np.empty((len(joint_names), 4, 4), dtype=np.float64)
    for j, bn in enumerate(joint_names):
        mats[j] = np.array(world_M[bn] @ ibm[j], dtype=np.float64)
    out = np.zeros_like(pos, dtype=np.float64)
    for k in range(4):
        jk = joints[:, k]
        wk = weights[:, k : k + 1]
        M = mats[jk]
        out += wk * (np.einsum("nij,nj->ni", M[:, :3, :3], pos) + M[:, :3, 3])
    return out


def _weld_connected_components(V_rest: np.ndarray, tris: np.ndarray):
    keys: dict[tuple[int, int, int], int] = {}
    v_to_w = np.empty(len(V_rest), dtype=int)
    for i, v in enumerate(V_rest):
        k = (round(float(v[0]) * 4000), round(float(v[1]) * 4000), round(float(v[2]) * 4000))
        idx = keys.get(k)
        if idx is None:
            idx = len(keys)
            keys[k] = idx
        v_to_w[i] = idx
    nw = len(keys)
    adj: list[list[int]] = [[] for _ in range(nw)]
    for t in tris:
        a, b, c = int(v_to_w[t[0]]), int(v_to_w[t[1]]), int(v_to_w[t[2]])
        adj[a].extend((b, c))
        adj[b].extend((a, c))
        adj[c].extend((a, b))
    w_comp = np.full(nw, -1, dtype=int)
    for i in range(nw):
        if w_comp[i] >= 0:
            continue
        q = deque([i])
        w_comp[i] = i
        while q:
            u = q.popleft()
            for nb in adj[u]:
                if w_comp[nb] < 0:
                    w_comp[nb] = i
                    q.append(nb)
    raw = w_comp[v_to_w]
    uniq, inv = np.unique(raw, return_inverse=True)
    return inv, len(uniq)


def _load_glb_char(cid: str):
    j, b = _read_glb(CHARS_DIR / f"people-{cid}.glb.gz")
    pr = j["meshes"][0]["primitives"][0]
    pos = _read_acc(j, b, pr["attributes"]["POSITION"]).astype(np.float64)
    joints = _read_acc(j, b, pr["attributes"]["JOINTS_0"]).astype(np.int32)
    weights = _read_acc(j, b, pr["attributes"]["WEIGHTS_0"]).astype(np.float64)
    col = _read_acc(j, b, pr["attributes"]["COLOR_0"]).astype(np.float64)
    tris = _read_acc(j, b, pr["indices"]).astype(np.int32).reshape(-1, 3)
    ibm_raw = _read_acc(j, b, j["skins"][0]["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    ibm = [Matrix(m.tolist()) for m in ibm_raw]
    joint_names = [j["nodes"][ni]["name"] for ni in j["skins"][0]["joints"]]
    return pos, joints, weights, col, tris, ibm, joint_names


def _load_dress_char(cid: str, bone_names: list[str]):
    import bpy

    sys.path.insert(0, str(ROOT / "tools" / "blender"))
    import chars as CH
    import humans as HU

    spec = next(c for c in CH.CHARS if c[0] == cid)
    D, _ = CH.dress(cid, spec[1], spec[2], dict(spec[3]))
    m0 = CH.lod_mesh(D, 0, bpy.context.scene.collection, f"audit_{cid}")
    sub = bpy.data.collections.get(f"audit_{cid}")
    if sub is not None:
        bpy.data.collections.remove(sub)
    pos = m0["V"].astype(np.float64)
    joints = m0["J"].astype(np.int32)
    weights = m0["w"].astype(np.float64)
    codes = m0["tint"].astype(np.float64)
    col = np.zeros((len(pos), 4), dtype=np.float64)
    col[:, 3] = codes / 16.0
    tris = m0["T"].astype(np.int32)
    ibm = [Matrix.Translation(Vector(CH.REST[bn])).inverted() for bn in bone_names]
    return pos, joints, weights, col, tris, ibm, list(bone_names)


def audit_character(
    cid: str,
    spec: dict,
    man: dict,
    bone_names: list[str],
    bone_node_idx: list[int],
    parent_of: dict[int, int],
    rest_trans: dict[int, Vector],
    rest_rot: dict[int, Quaternion],
    clips: dict,
    rest_world_M: dict[str, Matrix],
    *,
    from_dress: bool = False,
    max_stretch_lim: float = 1.9,
    max_skin_new_lim: int = 10,
    max_cloth_new_lim: int = 20,
    max_float_m: float = 0.015,
) -> dict:
    if from_dress:
        pos, joints, weights, col, tris, ibm, joint_names = _load_dress_char(cid, bone_names)
    else:
        pos, joints, weights, col, tris, ibm, joint_names = _load_glb_char(cid)

    jname_to_idx = {jn: idx for idx, jn in enumerate(joint_names)}
    mats = np.round(col[:, 3] * 16.0).astype(int) // 4
    V_rest = pos.copy() if from_dress else _skin_verts(pos, joints, weights, ibm, joint_names, rest_world_M)
    tri_mats = mats[tris]
    skin_tri_mask = (tri_mats == 1).all(axis=1)
    cloth_tri_mask = (tri_mats == 2).all(axis=1)
    skin_tris = tris[skin_tri_mask]
    cloth_tris = tris[cloth_tri_mask]

    flap_f_ids = {jname_to_idx["flap_F"], jname_to_idx["flap_F2"]}
    flap_b_ids = {jname_to_idx["flap_B"], jname_to_idx["flap_B2"]}
    flap_fw = np.zeros(len(V_rest), dtype=np.float64)
    flap_bw = np.zeros(len(V_rest), dtype=np.float64)
    for k in range(4):
        flap_fw += np.where(np.isin(joints[:, k], list(flap_f_ids)), weights[:, k], 0.0)
        flap_bw += np.where(np.isin(joints[:, k], list(flap_b_ids)), weights[:, k], 0.0)
    flap_f_tris = tris[cloth_tri_mask & (flap_fw[tris].max(axis=1) > 0.05)]
    flap_b_tris = tris[cloth_tri_mask & (flap_bw[tris].max(axis=1) > 0.05)]

    # Full-vertex floating check against remaining welded components
    comp_of_v, n_comps = _weld_connected_components(V_rest, tris)
    tri_comp = comp_of_v[tris[:, 0]]
    floating_rest = []
    head_y = float(man["bones_rest"]["head"][1])
    for k in range(n_comps):
        vmask = comp_of_v == k
        pts = V_rest[vmask]
        if not len(pts):
            continue
        if (mats[vmask] == 0).all() and pts[:, 1].mean() > head_y - 0.02:
            continue
        other_tris = tris[tri_comp != k]
        if not len(other_tris):
            continue
        bvh_other = BVHTree.FromPolygons([Vector(v) for v in V_rest], other_tris.tolist())
        min_d = min(
            ((loc - Vector(p)).length if loc is not None else 9.9)
            for p in pts
            for loc, _, _, _ in [bvh_other.find_nearest(Vector(p))]
        )
        if min_d > max_float_m:
            floating_rest.append({"comp": k, "verts": int(vmask.sum()), "min_dist_m": round(float(min_d), 4), "y": round(float(pts[:, 1].mean()), 3)})

    c_comp_v, _ = _weld_connected_components(V_rest, cloth_tris)
    cloth_comp_tris: dict[int, list] = {}
    for t in cloth_tris:
        cloth_comp_tris.setdefault(int(c_comp_v[t[0]]), []).append(t)
    cloth_comp_tris_np = {k: np.array(v, dtype=np.int32) for k, v in cloth_comp_tris.items() if len(v) >= 120}

    all_e = np.unique(np.sort(np.vstack([cloth_tris[:, [0, 1]], cloth_tris[:, [1, 2]], cloth_tris[:, [2, 0]]]), axis=1), axis=0)
    rest_elen_all = np.linalg.norm(V_rest[all_e[:, 1]] - V_rest[all_e[:, 0]], axis=1)
    valid_e = rest_elen_all >= 0.004
    cloth_edges = all_e[valid_e]
    rest_elen = rest_elen_all[valid_e]
    valid_e2 = rest_elen_all >= 0.002
    cloth_edges2 = all_e[valid_e2]
    rest_elen2 = rest_elen_all[valid_e2]

    bvh_skin_rest = BVHTree.FromPolygons([Vector(v) for v in V_rest], skin_tris.tolist()) if len(skin_tris) else None
    bvh_cloth_rest = BVHTree.FromPolygons([Vector(v) for v in V_rest], cloth_tris.tolist()) if len(cloth_tris) else None
    rest_sc_pairs = set(bvh_skin_rest.overlap(bvh_cloth_rest)) if (bvh_skin_rest and bvh_cloth_rest) else set()

    comp_bvhs_rest = {k: BVHTree.FromPolygons([Vector(v) for v in V_rest], ct.tolist()) for k, ct in cloth_comp_tris_np.items()}
    c_keys = sorted(cloth_comp_tris_np.keys())
    rest_inter_pairs = {
        (c_keys[i], c_keys[j]): set(comp_bvhs_rest[c_keys[i]].overlap(comp_bvhs_rest[c_keys[j]]))
        for i in range(len(c_keys))
        for j in range(i + 1, len(c_keys))
    }

    frames = _build_pose_frames(spec, man, bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, clips)
    pose_stats = {}
    for fam, sub, wm, _lr in frames:
        Vp = _skin_verts(pos, joints, weights, ibm, joint_names, wm)
        elen = np.linalg.norm(Vp[cloth_edges[:, 1]] - Vp[cloth_edges[:, 0]], axis=1)
        ratios = elen / rest_elen
        max_str = float(ratios.max()) if len(ratios) else 1.0
        n_str19 = int((ratios > max_stretch_lim).sum())

        elen2 = np.linalg.norm(Vp[cloth_edges2[:, 1]] - Vp[cloth_edges2[:, 0]], axis=1)
        ratios2 = elen2 / rest_elen2
        n_str2 = int((ratios2 > max_stretch_lim).sum())
        max_str2 = float(ratios2.max()) if len(ratios2) else 1.0

        bvh_s = BVHTree.FromPolygons([Vector(v) for v in Vp], skin_tris.tolist()) if len(skin_tris) else None
        bvh_c = BVHTree.FromPolygons([Vector(v) for v in Vp], cloth_tris.tolist()) if len(cloth_tris) else None
        sc_pairs = set(bvh_s.overlap(bvh_c)) if (bvh_s and bvh_c) else set()
        sc_new = sc_pairs - rest_sc_pairs
        sc_delta = len(sc_new)
        bone_hits = Counter()
        for si, _ in sc_new:
            bone_hits[joint_names[joints[skin_tris[si][0], 0]]] += 1

        comp_bvhs = {k: BVHTree.FromPolygons([Vector(v) for v in Vp], ct.tolist()) for k, ct in cloth_comp_tris_np.items()}
        inter_delta = 0
        for i in range(len(c_keys)):
            for j in range(i + 1, len(c_keys)):
                ka, kb = c_keys[i], c_keys[j]
                ov = set(comp_bvhs[ka].overlap(comp_bvhs[kb]))
                inter_delta += len(ov - rest_inter_pairs[(ka, kb)])

        flap_inv = False
        if len(flap_f_tris) or len(flap_b_tris):
            h_inv = wm["hips"].inverted()
            for ftris, sign_z in ((flap_f_tris, 1.0), (flap_b_tris, -1.0)):
                if not len(ftris):
                    continue
                pts_l = np.array([tuple(h_inv @ Vector(Vp[vi])) for vi in np.unique(ftris)])
                y_cut = np.percentile(pts_l[:, 1], 25)
                hem = pts_l[pts_l[:, 1] <= y_cut]
                z_hem = float(hem[:, 2].mean()) if len(hem) else 0.0
                if (z_hem < -0.05) if sign_z > 0 else (z_hem > 0.05):
                    flap_inv = True

        cur = pose_stats.setdefault(fam, {
            "max_stretch": 1.0, "max_stretch_ge2mm": 1.0, "worst_stretch_pose": "",
            "stretch_gt_lim_edges": 0, "stretch_gt_lim_ge2mm_edges": 0,
            "max_skin_cloth_new_ov": 0, "worst_sc_pose": "", "sc_bone_hits": {},
            "max_inter_cloth_new_ov": 0, "worst_ic_pose": "", "flap_inverted": False,
        })
        if max_str > cur["max_stretch"]:
            cur["max_stretch"] = round(max_str, 3)
            cur["worst_stretch_pose"] = sub
        cur["max_stretch_ge2mm"] = max(cur["max_stretch_ge2mm"], round(max_str2, 3))
        cur["stretch_gt_lim_edges"] = max(cur["stretch_gt_lim_edges"], n_str19)
        cur["stretch_gt_lim_ge2mm_edges"] = max(cur["stretch_gt_lim_ge2mm_edges"], n_str2)
        if sc_delta > cur["max_skin_cloth_new_ov"]:
            cur["max_skin_cloth_new_ov"] = sc_delta
            cur["worst_sc_pose"] = sub
            cur["sc_bone_hits"] = dict(bone_hits.most_common(4))
        if inter_delta > cur["max_inter_cloth_new_ov"]:
            cur["max_inter_cloth_new_ov"] = inter_delta
            cur["worst_ic_pose"] = sub
        cur["flap_inverted"] = cur["flap_inverted"] or flap_inv

    max_str_all = max(p["max_stretch"] for p in pose_stats.values())
    max_str2_all = max(p["max_stretch_ge2mm"] for p in pose_stats.values())
    max_sc_all = max(p["max_skin_cloth_new_ov"] for p in pose_stats.values())
    max_ic_all = max(p["max_inter_cloth_new_ov"] for p in pose_stats.values())
    n_str_all = max(p["stretch_gt_lim_edges"] for p in pose_stats.values())
    any_flap_inv = any(p["flap_inverted"] for p in pose_stats.values())

    reasons = []
    if n_str_all > 0:
        reasons.append(f"stretch>{max_stretch_lim}x ({max_str_all:.2f}x, {n_str_all} edges)")
    if max_sc_all > max_skin_new_lim:
        reasons.append(f"skin+>{max_skin_new_lim} ({max_sc_all})")
    if max_ic_all > max_cloth_new_lim:
        reasons.append(f"cloth+>{max_cloth_new_lim} ({max_ic_all})")
    if any_flap_inv:
        reasons.append("flap_inverted")
    if floating_rest:
        reasons.append(f"floating>{max_float_m}m ({len(floating_rest)})")

    return {
        "cid": cid,
        "body": spec["body"],
        "passed": not reasons,
        "reasons": reasons,
        "floating_rest": floating_rest,
        "max_stretch_6pose": max_str_all,
        "max_stretch_ge2mm_6pose": max_str2_all,
        "max_stretch_edges": n_str_all,
        "max_skin_cloth_new_ov": max_sc_all,
        "max_inter_cloth_new_ov": max_ic_all,
        "flap_inverted": any_flap_inv,
        "poses": pose_stats,
    }


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--chars", default="", help="Comma-separated char IDs (default: all 64)")
    ap.add_argument("--from-dress", action="store_true", help="Evaluate live CH.dress() instead of shipped GLBs")
    ap.add_argument("--max-stretch", type=float, default=1.9)
    ap.add_argument("--max-skin-new", type=int, default=10)
    ap.add_argument("--max-cloth-new", type=int, default=20)
    ap.add_argument("--max-float-m", type=float, default=0.015)
    ap.add_argument("--spring-check", action="store_true", help="Also run Node 300-frame chars.test.mjs spring gate")
    ap.add_argument("--out-json", default="")
    ap.add_argument("--out-md", default="")
    args = ap.parse_args(argv)

    man = json.loads((CHARS_DIR / "chars.json").read_text(encoding="utf-8"))
    nodes, bone_names, bone_node_idx, parent_of, rest_trans, rest_rot, clips = _load_clips(man, from_dress=args.from_dress)

    rest_world_M: dict[str, Matrix] = {}
    for bn, ni in zip(bone_names, bone_node_idx):
        m_loc = Matrix.Translation(rest_trans[ni]) @ rest_rot[ni].to_matrix().to_4x4()
        p = parent_of.get(ni)
        rest_world_M[bn] = (rest_world_M[nodes[p]["name"]] @ m_loc) if (p is not None and nodes[p].get("name") in rest_world_M) else m_loc

    want = {c.strip() for c in args.chars.split(",") if c.strip()}
    cids = [cid for cid in man["characters"] if not want or cid in want]
    results = {}
    failures = []
    for cid in cids:
        res = audit_character(
            cid,
            man["characters"][cid],
            man,
            bone_names,
            bone_node_idx,
            parent_of,
            rest_trans,
            rest_rot,
            clips,
            rest_world_M,
            from_dress=args.from_dress,
            max_stretch_lim=args.max_stretch,
            max_skin_new_lim=args.max_skin_new,
            max_cloth_new_lim=args.max_cloth_new,
            max_float_m=args.max_float_m,
        )
        results[cid] = res
        status = "PASS" if res["passed"] else f"FAIL ({'; '.join(res['reasons'])})"
        print(
            f"  [{status:4s}] {cid:20s}: str={res['max_stretch_6pose']:4.2f}x (2mm={res['max_stretch_ge2mm_6pose']:4.2f}x, >lim={res['max_stretch_edges']:2d}), "
            f"skin+={res['max_skin_cloth_new_ov']:3d}, cloth+={res['max_inter_cloth_new_ov']:3d}, float={len(res['floating_rest'])}",
            flush=True,
        )
        if not res["passed"]:
            failures.append(cid)

    spring_ok = True
    if args.spring_check:
        proc = subprocess.run(["node", "--test", "web/js/ext/game/chars.test.mjs"], cwd=str(ROOT), capture_output=True, text=True)
        spring_ok = proc.returncode == 0
        print(f"[spring-check] chars.test.mjs -> {'PASS' if spring_ok else 'FAIL'}", flush=True)
        if not spring_ok:
            print(proc.stdout)
            print(proc.stderr)

    summary = {
        "total": len(cids),
        "passed": len(cids) - len(failures),
        "failed": failures,
        "spring_ok": spring_ok,
    }
    report = {"summary": summary, "characters": results}
    if args.out_json:
        Path(args.out_json).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    if args.out_md:
        lines = [
            f"# NPC 6-Pose Clothing Audit ({summary['passed']}/{summary['total']} PASS)",
            "",
            "| cid | status | max_str | str_2mm | skin+ | cloth+ | float | reasons |",
            "|---|---|---:|---:|---:|---:|---:|---|",
        ]
        for cid, r in results.items():
            st = "PASS" if r["passed"] else "FAIL"
            lines.append(
                f"| `{cid}` | {st} | {r['max_stretch_6pose']:.2f}x | {r['max_stretch_ge2mm_6pose']:.2f}x | "
                f"{r['max_skin_cloth_new_ov']} | {r['max_inter_cloth_new_ov']} | {len(r['floating_rest'])} | "
                f"{'; '.join(r['reasons']) or '—'} |"
            )
        Path(args.out_md).write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(f"\nSUMMARY: {summary['passed']}/{summary['total']} PASS, failed={failures}, spring_ok={spring_ok}", flush=True)
    if failures or not spring_ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
