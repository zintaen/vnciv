"""Integrate PoC 6-view 2K PBR assets into Blender vehicle/NPC GLB packs.

Vehicle integration delegates directly to `integrate_vehicles.py` (no duplication);
CSGT & shared NPC mesh helpers (`_pack_csgt_uvs`, `_bake_vertex_ao`,
`_add_sleek_outsole_to_pieces`) stay exported here for `integrate_npc_batch.py`.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import os
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

_HERE = Path(__file__).resolve().parent
_BLENDER_DIR = _HERE.parent
_ROOT = _BLENDER_DIR.parent.parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))
if str(_BLENDER_DIR) not in sys.path:
    sys.path.insert(0, str(_BLENDER_DIR))

import integrate_vehicles as iv  # noqa: E402
import project_6view as p6  # noqa: E402

INPUTS_DIR = iv.INPUTS_DIR
RAW_DIR = iv.RAW_DIR
MAPS_DIR = iv.MAPS_DIR
VEH_OUT = iv.VEH_OUT
CHARS_OUT = _ROOT / "web" / "assets" / "game" / "chars"

C_T2B = iv.C_T2B
C_B2T = iv.C_B2T

load_raw_hy3d = iv.load_raw_mesh
strip_hy3d_base_plate = iv.strip_hy3d_base_plate
auto_orient_and_fit = iv.auto_orient_and_fit
_clean_smooth_decimate = iv.clean_smooth_decimate
_subset_raw_part = iv.subset_raw_part
_asset_bbox = iv._asset_bbox


def _extract_6panel_and_project(
    obj: bpy.types.Object,
    vid: str,
    views_dir: Path,
    body_hex: str,
    albedo_size: int = 2048,
    map_size: int = 1024,
    proj_lo: np.ndarray | None = None,
    proj_hi: np.ndarray | None = None,
):
    return iv.extract_6panel_and_project(
        obj,
        vid,
        views_dir,
        body_hex,
        albedo_size=albedo_size,
        map_size=map_size,
        proj_lo=proj_lo,
        proj_hi=proj_hi,
    )


def _build_inner_door_card(name: str, blo: list[float], bhi: list[float], sx: int, skin_min_abs_x: float | None = None):
    """Legacy wrapper delegating recessed (-0.015m) inner door card construction to `integrate_vehicles`."""
    fake_poly_wv = [[Vector((sx * (skin_min_abs_x or max(abs(blo[0]), abs(bhi[0]))), blo[1] + 0.1, blo[2] + 0.1))]]
    return iv.build_recessed_door_card(name, blo, bhi, sx, min(bhi[1], blo[1] + 0.45), [0], fake_poly_wv, recess_m=0.015)


def build_mazda3_photoreal(B, sp: dict):
    iv.build_car_photoreal(B, sp)


def build_exciter_photoreal(B, sp: dict):
    iv.build_2w_photoreal(B, sp)


def rebuild_poc_vehicles(targets: set[str]):
    from vehicles.catalog import PACKS
    from vehicles.core import build_vehicle

    out_dir = str(VEH_OUT)
    results = {}

    for target_vid, pk, photoreal_fn in (
        ("mazda3", "veh_08a_cars_mitsu_suz_maz", build_mazda3_photoreal),
        ("exciter", "veh_04b_moto_yamaha_suzuki", build_exciter_photoreal),
    ):
        if target_vid not in targets:
            continue
        sp_target = next(s for s in PACKS[pk] if s["id"] == ("car_mazda_3" if target_vid == "mazda3" else "yamaha_exciter"))
        vmeta = build_vehicle(sp_target, photoreal_fn, out_dir, reset_scene=True)
        results[sp_target["id"]] = vmeta

    if results:
        man_p = Path(out_dir) / "manifest.json"
        if man_p.exists():
            man = json.loads(man_p.read_text(encoding="utf-8"))
            if man.get("layout") == "per_vehicle" and "vehicles" in man:
                for vid, vm in results.items():
                    if vid in man["vehicles"]:
                        man["vehicles"][vid].update(vm)
                man_p.write_text(json.dumps(man, indent=1) + "\n", encoding="utf-8")


def _pack_csgt_uvs(
    verts: np.ndarray,
    normals: np.ndarray,
    tris: np.ndarray,
    head_skin_mask: np.ndarray,
    head_ctr: np.ndarray | None = None,
):
    """Unwrap character cleanly: seamless cylindrical front-centered head skin in left half, outfit/body parts in right half."""
    me = bpy.data.meshes.new("csgt_uv_tmp")
    obj = bpy.data.objects.new("csgt_uv_tmp", me)
    bpy.context.scene.collection.objects.link(obj)
    bl_verts = [tuple(C_T2B @ Vector(v.tolist())) for v in verts]
    me.from_pydata(bl_verts, [], tris.tolist())
    me.update()

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")

    h_ctr = np.asarray(head_ctr, dtype=np.float32) if head_ctr is not None else np.array([0.0, 1.43, 0.03], dtype=np.float32)
    uv_out = np.zeros((len(me.loops), 2), dtype=np.float32)
    face_is_head = np.array([bool(head_skin_mask[tris[pi]].all()) for pi in range(len(me.polygons))], dtype=bool)
    if np.any(face_is_head):
        head_bvh = BVHTree.FromPolygons([Vector(v.tolist()) for v in verts], tris[face_is_head].tolist(), all_triangles=True)
        for pi in np.where(face_is_head)[0]:
            v0, v1, v2 = verts[tris[int(pi)]]
            ctr = (v0 + v1 + v2) / 3.0
            fn = normals[tris[int(pi)]].mean(axis=0)
            fn = fn / max(float(np.linalg.norm(fn)), 1e-8)
            rad = ctr - h_ctr
            rad = rad / max(float(np.linalg.norm(rad)), 1e-8)
            if float(np.dot(fn, rad)) <= 0.05 or head_bvh.ray_cast(Vector((ctr + rad * 0.0025).tolist()), Vector(rad.tolist()), 0.08)[0] is not None:
                face_is_head[int(pi)] = False
    h_polys = np.where(face_is_head)[0]
    b_polys = np.where(~face_is_head)[0]

    # Left half [0.03..0.47, 0.04..0.96]: continuous cylindrical UV unwrap of head skin centered on +Z nose
    # Cut seam placed strictly in back of skull (angle = +-pi -> behind ears) so cheeks & nose have ZERO seam!
    hy_pts = verts[tris[h_polys]] if len(h_polys) else np.zeros((0, 3, 3), dtype=np.float32)
    hy_min = float(hy_pts[:, :, 1].min()) if len(hy_pts) else 1.32
    hy_max = float(hy_pts[:, :, 1].max()) if len(hy_pts) else 1.51
    hy_span = max(0.05, hy_max - hy_min)
    z_axis_ref = float(h_ctr[2] - 0.01)
    for pi in h_polys:
        p = me.polygons[int(pi)]
        angles = []
        vs_v = []
        for li in p.loop_indices:
            pt = verts[me.loops[li].vertex_index]
            ang = math.atan2(float(pt[0]), float(pt[2] - z_axis_ref))  # 0 = nose (+Z), +-pi = occiput (-Z)
            angles.append(ang)
            vs_v.append((float(pt[1]) - hy_min) / hy_span)
        # Unwrap across back seam only when a back-of-head triangle straddles +-pi
        if max(angles) - min(angles) > math.pi:
            angles = [a + 2.0 * math.pi if a < 0 else a for a in angles]
        for ci, li in enumerate(p.loop_indices):
            u_norm = 0.5 + angles[ci] / (2.0 * math.pi)
            uv_out[li, 0] = 0.03 + max(0.0, min(1.0, u_norm)) * 0.44
            uv_out[li, 1] = 0.04 + max(0.0, min(1.0, vs_v[ci])) * 0.92

    # Right half [0.51..0.98, 0.02..0.98]: clean non-overlapping Smart UV pack of uniform/arms/legs/boots/hair
    if len(b_polys):
        bpy.ops.object.mode_set(mode="OBJECT")
        for x in me.vertices:
            x.select = False
        for x in me.edges:
            x.select = False
        for x in me.polygons:
            x.select = False
        for pi in b_polys:
            p = me.polygons[int(pi)]
            p.select = True
            for vi in p.vertices:
                me.vertices[vi].select = True
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_mode(type="FACE")
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.01)
        bpy.ops.object.mode_set(mode="OBJECT")
        uv_l = me.uv_layers.active.data
        us = [float(uv_l[li].uv[0]) for pi in b_polys for li in me.polygons[int(pi)].loop_indices]
        vs = [float(uv_l[li].uv[1]) for pi in b_polys for li in me.polygons[int(pi)].loop_indices]
        u_lo, u_hi = min(us), max(max(us), min(us) + 1e-5)
        v_lo, v_hi = min(vs), max(max(vs), min(vs) + 1e-5)
        for pi in b_polys:
            for li in me.polygons[int(pi)].loop_indices:
                u = (float(uv_l[li].uv[0]) - u_lo) / (u_hi - u_lo)
                v = (float(uv_l[li].uv[1]) - v_lo) / (v_hi - v_lo)
                uv_out[li, 0] = 0.51 + u * 0.47
                uv_out[li, 1] = 0.02 + v * 0.96

    src_idx: list[int] = []
    out_uv: list[tuple[float, float]] = []
    out_tris: list[tuple[int, int, int]] = []
    vmap: dict[tuple[int, int, int], int] = {}
    for p in me.polygons:
        t = []
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            uv = uv_out[li]
            k = (vi, round(float(uv[0]) * 65535), round(float(uv[1]) * 65535))
            if k not in vmap:
                vmap[k] = len(src_idx)
                src_idx.append(vi)
                out_uv.append((float(uv[0]), float(uv[1])))
            t.append(vmap[k])
        out_tris.append(tuple(t))

    src_arr = np.asarray(src_idx, dtype=np.int32)
    uv_arr = np.asarray(out_uv, dtype=np.float32)
    tri_arr = np.asarray(out_tris, dtype=np.int32)
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(me)
    return verts[src_arr], src_arr, uv_arr, tri_arr


def _bake_vertex_ao(verts: np.ndarray, normals: np.ndarray, tris: np.ndarray, n_rays: int = 24) -> np.ndarray:
    """Raycast hemisphere AO over the CSGT mesh using Blender's fast BVHTree for soft fabric & joint shadowing."""
    bl_verts = [Vector(v.tolist()) for v in verts]
    bvh = BVHTree.FromPolygons(bl_verts, tris.tolist(), all_triangles=True)
    # Fibonacci hemisphere directions
    dirs = []
    phi_g = math.pi * (3.0 - math.sqrt(5.0))
    for k in range(n_rays):
        z = (k + 0.5) / n_rays
        r = math.sqrt(max(0.0, 1.0 - z * z))
        th = phi_g * k
        dirs.append(Vector((math.cos(th) * r, math.sin(th) * r, z)).normalized())

    ao = np.ones(len(verts), dtype=np.float32)
    for i, (pt, n_arr) in enumerate(zip(bl_verts, normals)):
        n = Vector(n_arr.tolist())
        if n.length < 1e-6:
            continue
        n.normalize()
        ref = Vector((0.0, 1.0, 0.0)) if abs(n.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        t1 = n.cross(ref).normalized()
        t2 = n.cross(t1).normalized()
        occ = 0.0
        for d in dirs:
            ray_d = (t1 * d.x + t2 * d.y + n * d.z).normalized()
            hit = bvh.ray_cast(pt + n * 0.0025, ray_d, 0.24)
            if hit[0] is not None:
                occ += 1.0 - min(1.0, hit[3] / 0.24)
        ao[i] = max(0.42, 1.0 - 0.58 * (occ / n_rays))
    return ao


def _smooth_hair_and_clamp(V: np.ndarray, F: np.ndarray, scalp_pts: np.ndarray) -> np.ndarray:
    """Smooth choppy procedural hair tips & gently pull any far stray spikes close to the skull surface."""
    bm = bmesh.new()
    for p in V:
        bm.verts.new(tuple(float(c) for c in p))
    bm.verts.ensure_lookup_table()
    for f in F:
        try:
            bm.faces.new([bm.verts[int(i)] for i in f])
        except ValueError:
            pass
    for _ in range(3):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.45, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    out = np.array([tuple(v.co) for v in bm.verts], dtype=np.float32)
    bm.free()

    if len(scalp_pts):
        for i in range(len(out)):
            dists = np.linalg.norm(scalp_pts - out[i], axis=1)
            j = int(np.argmin(dists))
            if dists[j] > 0.015:
                out[i] = scalp_pts[j] + (out[i] - scalp_pts[j]) * (0.015 / dists[j])
    return out


def _add_sleek_outsole_to_pieces(D, HU):
    """Preserve contoured ground-flush outsoles when present; otherwise replace legacy boxy soles cleanly."""
    from garments import P, _m, bevel
    from vnkit_lib import box

    existing_soles = [p for p in D.pieces if p.name == "sole"]
    if existing_soles and min(float(np.asarray(p.V)[:, 1].min()) for p in existing_soles) <= 0.00025:
        return

    D.pieces = [p for p in D.pieces if p.name != "sole"]
    B = D.B
    for s in "LR":
        f_idx = B.body[B.W18[B.body, HU.BI[f"foot_{s}"]] > 0.5]
        fp = D.V[f_idx]
        x0, x1 = float(fp[:, 0].min()), float(fp[:, 0].max())
        z0, z1 = float(fp[:, 2].min()), float(fp[:, 2].max())
        cx, fw, fd = 0.5 * (x0 + x1), max(0.06, (x1 - x0) * 1.04), max(0.16, (z1 - z0) * 1.03)
        cz = 0.5 * (z0 + z1)
        Vs, Fs = P(bevel(box(fw, 0.011, fd), 0.004, 2), _m(cx, 0.0055, cz))
        V_arr = np.asarray(Vs, dtype=float)
        V_arr[:, 1] -= V_arr[:, 1].min()
        D.add_mesh("sole", V_arr, Fs, "#141416", f"foot_{s}", fab="plastic", ratio=1.0)


def build_csgt_photoreal():
    """Upgrade people-csgt.glb.gz with sleek boots/hair, BVH AO, cylindrical face UV & 2K K07 PBR."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import chars as CH
    import chars_glb
    import humans as HU

    col = bpy.data.collections.new("csgt_poc")
    bpy.context.scene.collection.children.link(col)

    cid, bid, fn, meta = next(row for row in CH.CHARS if row[0] == "csgt")
    D, scale = CH.dress(cid, bid, fn, dict(meta))
    _add_sleek_outsole_to_pieces(D, HU)

    sub = bpy.data.collections.new("csgt_hi")
    col.children.link(sub)
    parts = []
    piece_tags: list[np.ndarray] = []
    for p in D.pieces:
        pname = p.name
        hi_ratio = 1.0 if pname in ("hair", "eyes", "lashes") else max(p.ratio if p.ratio is not None else 0.5, 0.92 if pname == "skin" else 0.85)
        dec = HU.decimate(p, min(1.0, hi_ratio), sub, keep=True, uv=True)
        parts.append(dec)
        n_v = len(dec["V"])
        if pname == "skin":
            tag = 0
        elif pname in ("hair",):
            tag = 5
        elif pname in ("eyes", "lashes"):
            tag = 6
        elif pname in ("sash_cross", "sash", "whistle_cord", "band"):
            tag = 2
        elif pname in ("belt", "holster", "pocket_flap", "pocket"):
            # CAND CSGT carries stark white leather belt & holster (while shirt pockets sit at y > 1.0)
            y_mean = float(dec["V"][:, 1].mean()) if len(dec["V"]) else 1.1
            tag = 7 if (pname in ("belt", "holster") or y_mean < 1.0) else 1
        elif pname in ("boots", "sole", "shoe_trim"):
            tag = 3
        elif pname in ("collar_tab", "epaulette", "badge"):
            tag = 8
        elif pname in ("chest_badge",):
            tag = 9
        elif pname in ("chest_crest", "buckle", "epaulette_bar", "epaulette_btn", "button", "piping", "pocket_btn"):
            tag = 4
        else:
            tag = 1
        piece_tags.append(np.full(n_v, tag, dtype=np.uint8))

    m0 = HU.merge(parts, D.morphs)
    ptags_raw = np.concatenate(piece_tags)

    head_skin_mask = (ptags_raw == 0) & (m0["V"][:, 1] >= 1.325)
    V_s, src, uv_new, T_new = _pack_csgt_uvs(m0["V"], m0["N"], m0["T"], head_skin_mask)
    N_s = m0["N"][src]
    J_s = m0["J"][src]
    w_s = m0["w"][src]
    fab_s = m0["fab"][src]
    tags_s = ptags_raw[src]

    raw_c = m0["C"][src].copy()
    raw_tint = m0["tint"][src] & 3
    t1_c = np.array([int(meta["paints"][0][i : i + 2], 16) / 255.0 for i in (1, 3, 5)], dtype=np.float32)
    t2_c = np.array([int(meta["paints"][1][i : i + 2], 16) / 255.0 for i in (1, 3, 5)], dtype=np.float32)
    sk_c = np.array([int(meta["skin"][i : i + 2], 16) / 255.0 for i in (1, 3, 5)], dtype=np.float32)
    raw_c[raw_tint == 1] *= t1_c
    raw_c[raw_tint == 2] *= t2_c
    raw_c[raw_tint == 3] *= sk_c
    fb_vcols = raw_c
    morphs_s = {k: v[src] for k, v in (m0.get("morphs") or {}).items()} if m0.get("morphs") else None

    print("  [csgt] baking 3D BVH vertex ambient occlusion...")
    vert_ao = _bake_vertex_ao(V_s, N_s, T_new, n_rays=24)

    maps = p6.bake_csgt_pbr(
        V_s,
        N_s,
        uv_new,
        T_new,
        tags_s,
        vert_ao,
        INPUTS_DIR / "csgt",
        fallback_vcols=fb_vcols,
        albedo_size=2048,
        map_size=1024,
        debug_dir=MAPS_DIR / "csgt",
    )

    m_out = {
        "V": V_s,
        "N": N_s,
        "C": m0["C"][src],
        "tint": m0["tint"][src],
        "J": J_s,
        "w": w_s,
        "T": T_new,
        "UV": uv_new,
        "fab": fab_s,
    }
    if morphs_s:
        m_out["morphs"] = morphs_s

    man_path = CHARS_OUT / "chars.json"
    man = json.loads(man_path.read_text(encoding="utf-8"))

    ctr = [0.00014859437942504883, 0.8045068979263306, -0.006241127848625183]
    half = 0.8159632682800293
    lo, hi = V_s.min(0), V_s.max(0)
    if not (np.all(np.abs(lo - ctr) <= half) and np.all(np.abs(hi - ctr) <= half)):
        raise RuntimeError(f"csgt vertices exceed shared CDN_CTR/CDN_HALF box: lo={lo}, hi={hi}")

    g = chars_glb.GLB()
    nodes = {}
    for b, p, pos in CH.BONES:
        rel = Vector(pos) - (CH.REST[p] if p else Vector((0, 0, 0)))
        nodes[b] = g.node(b, nodes[p] if p else None, translation=list(rel) if rel.length > 0 else None)
    skin = g.skin(
        [nodes[b] for b, _, _ in CH.BONES],
        [CH.col_m(Matrix.Translation(Vector(ctr) - CH.REST[b]) @ Matrix.Diagonal((half, half, half, 1))) for b, _, _ in CH.BONES],
    )
    mat_i = g.add_pbr_material(
        albedo_bytes=maps["albedo"],
        orm_bytes=maps["orm"],
        normal_bytes=maps["normal"],
        mime="image/webp",
        roughness=1.0,
        metalness=1.0,
        double_sided=True,
        name="csgt_pbr",
        key="csgt_pbr",
    )
    mi, verts_cnt, tris_cnt = g.skinned("csgt", m_out, ctr, half, material=mat_i)
    g.node("csgt_mesh", None, mesh=mi, skin=skin, extras={"kind": "char", "id": "csgt"})

    raw_bytes = g.write(None)
    gz_bytes = gzip.compress(raw_bytes, 9, mtime=0)
    out_gz = CHARS_OUT / "people-csgt.glb.gz"
    out_gz.write_bytes(gz_bytes)

    man["files"]["people-csgt"] = {
        "file": "people-csgt.glb.gz",
        "bytes": len(gz_bytes),
        "glb_bytes": len(raw_bytes),
    }
    man["total_bytes"] = sum(f["bytes"] for k, f in man["files"].items() if k != "faces")
    man["characters"]["csgt"]["verts"] = verts_cnt
    man["characters"]["csgt"]["tris"] = tris_cnt
    man_path.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    CH.write_table(man)

    print(
        f"  [csgt] verts={verts_cnt} tris={tris_cnt} glb={len(raw_bytes)} B gz={len(gz_bytes)} B"
        f" tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K WebP)"
    )


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", default="mazda3,exciter,csgt", help="Comma-separated PoC targets: mazda3,exciter,csgt")
    args = ap.parse_args(argv)
    targets = {t.strip().lower() for t in args.only.split(",") if t.strip()}
    if targets & {"mazda3", "exciter"}:
        rebuild_poc_vehicles(targets)
    if "csgt" in targets:
        build_csgt_photoreal()


if __name__ == "__main__":
    main()
