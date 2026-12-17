"""Integrate PoC 6-view 2K PBR assets into Blender vehicle/NPC GLB packs.

Usage:
  blender --background --python tools/blender/photoreal/integrate_poc.py -- --only mazda3,exciter,csgt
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
from mathutils.kdtree import KDTree

_HERE = Path(__file__).resolve().parent
_BLENDER_DIR = _HERE.parent
_ROOT = _BLENDER_DIR.parent.parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))
if str(_BLENDER_DIR) not in sys.path:
    sys.path.insert(0, str(_BLENDER_DIR))

import project_6view as p6  # noqa: E402

INPUTS_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "inputs"
RAW_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "raw"
MAPS_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "maps"
VEH_OUT = _ROOT / "web" / "assets" / "game" / "vehicles"
CHARS_OUT = _ROOT / "web" / "assets" / "game" / "chars"

# C: Three.js (+X left, +Y up, +Z forward) -> Blender (+X, -Z, +Y); CI: Blender -> Three.js
C_T2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
C_B2T = C_T2B.inverted()


def _extract_image_rgba(bpy_img) -> np.ndarray | None:
    if bpy_img is None or not bpy_img.size[0] or not bpy_img.size[1]:
        return None
    w, h = bpy_img.size[0], bpy_img.size[1]
    px = np.empty(h * w * 4, dtype=np.float32)
    bpy_img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[::-1].copy()


def _find_tex_image_for_obj(obj) -> np.ndarray | None:
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes or not mat.node_tree:
            continue
        for node in mat.node_tree.nodes:
            if node.type == "TEX_IMAGE" and node.image is not None:
                arr = _extract_image_rgba(node.image)
                if arr is not None:
                    return arr[:, :, :3]
    return None


def load_raw_hy3d(glb_path: Path) -> tuple[bpy.types.Object, list[tuple[np.ndarray, np.ndarray]]]:
    """Import raw Hunyuan3D GLB into an isolated collection, returning joined mesh obj & sampled RGB points."""
    existing = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    imported = [o for o in bpy.data.objects if o not in existing]
    meshes = [o for o in imported if o.type == "MESH" and len(o.data.polygons) > 0]
    if not meshes:
        raise RuntimeError(f"No mesh geometry found in {glb_path}")

    # Sample Hunyuan3D baked vertex/texture RGB before we merge or alter topology
    fb_samples: list[tuple[Vector, np.ndarray]] = []
    deps = bpy.context.evaluated_depsgraph_get()
    for mo in meshes:
        ev = mo.evaluated_get(deps)
        me = ev.to_mesh()
        tex = _extract_image_rgba(next(
            (n.image for s in mo.material_slots if s.material and s.material.use_nodes for n in s.material.node_tree.nodes if n.type == "TEX_IMAGE" and n.image),
            None,
        ))
        wm = mo.matrix_world
        uv_l = me.uv_layers.active.data if me.uv_layers.active else None
        vcol = me.color_attributes.active_color.data if me.color_attributes.active_color else None
        step = max(1, len(me.polygons) // 16000)
        for pi in range(0, len(me.polygons), step):
            poly = me.polygons[pi]
            li = poly.loop_indices[0]
            vi = me.loops[li].vertex_index
            pt_tj = C_B2T @ (wm @ me.vertices[vi].co)
            if tex is not None and uv_l is not None:
                uv = uv_l[li].uv
                u = max(0.0, min(1.0, float(uv[0])))
                v = max(0.0, min(1.0, float(uv[1])))
                ih, iw = tex.shape[:2]
                px_x = min(iw - 1, int(u * (iw - 1)))
                px_y = min(ih - 1, int((1.0 - v) * (ih - 1)))
                rgb = tex[px_y, px_x, :3]
            elif vcol is not None and len(vcol) == len(me.loops):
                rgb = np.array(vcol[li].color[:3], dtype=np.float32)
            else:
                continue
            fb_samples.append((pt_tj, rgb))
        ev.to_mesh_clear()

    # Join imported meshes and apply world transform + reset origin
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in imported:
        if o != obj and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    return obj, fb_samples


def _view_mask_64(img_path: Path, size: int = 64) -> np.ndarray | None:
    if not img_path.exists():
        return None
    rgba = p6.load_rgba(img_path)
    _, a, (x0, y0, x1, y1) = p6._prepare_view(rgba, dilate_px=0)
    us = np.linspace(x0, x1, size) / max(1, rgba.shape[1] - 1)
    vs = np.linspace(y0, y1, size) / max(1, rgba.shape[0] - 1)
    uu, vv = np.meshgrid(us, vs)
    samp = p6._bilinear_sample(rgba[:, :, 3], uu, vv)
    return samp > 0.55


def auto_orient_and_fit(
    verts_tj: np.ndarray,
    views_dir: Path,
    target_dims_m: tuple[float, float, float],
    fb_samples: list[tuple[Vector, np.ndarray]] | None = None,
    height_override: float | None = None,
) -> tuple[np.ndarray, list[tuple[Vector, np.ndarray]]]:
    """Find best horizontal yaw (+ fine pitch/roll) matching 6-view silhouettes, then scale to specs (W, H, L)."""
    target_L, target_W, target_H = float(target_dims_m[0]), float(target_dims_m[1]), float(target_dims_m[2])
    m_left = _view_mask_64(views_dir / "left.png", 64)
    m_front = _view_mask_64(views_dir / "front.png", 64)
    m_top = _view_mask_64(views_dir / "top.png", 64)

    step = max(1, len(verts_tj) // 4500)
    sub = verts_tj[::step]

    def _score_rot(pts: np.ndarray, yaw_deg: float, pitch_deg: float = 0.0, roll_deg: float = 0.0) -> float:
        rm = np.asarray(Euler((math.radians(pitch_deg), math.radians(yaw_deg), math.radians(roll_deg)), "XYZ").to_matrix(), dtype=np.float32)
        pr = pts @ rm.T
        lo = pr.min(axis=0)
        hi = pr.max(axis=0)
        sp = np.maximum(hi - lo, 1e-5)
        sx, sy, sz = float(sp[0]), float(sp[1]), float(sp[2])
        # Aspect ratio penalty against exact catalog L/H and W/H
        lh_err = abs((sz / sy) - (target_L / target_H)) / (target_L / target_H)
        wh_err = abs((sx / sy) - (target_W / target_H)) / (target_W / target_H)
        if sz < sx * 1.15:
            return -10.0 - lh_err - wh_err

        nx = (pr[:, 0] - lo[0]) / sx
        ny = (pr[:, 1] - lo[1]) / sy
        nz = (pr[:, 2] - lo[2]) / sz

        def _iou(mask_ref: np.ndarray | None, u: np.ndarray, v: np.ndarray) -> float:
            if mask_ref is None:
                return 0.0
            occ = np.zeros((64, 64), dtype=bool)
            ix = np.clip((u * 63).astype(np.int32), 0, 63)
            iy = np.clip((v * 63).astype(np.int32), 0, 63)
            occ[iy, ix] = True
            # Dilate 1px so point sample covers triangles
            pad = np.pad(occ, 1, mode="constant")
            dil = occ.copy()
            for dy in (0, 1, 2):
                for dx in (0, 1, 2):
                    dil |= pad[dy : dy + 64, dx : dx + 64]
            inter = np.logical_and(dil, mask_ref).sum()
            union = np.logical_or(dil, mask_ref).sum()
            return float(inter / max(1, union))

        s_iou = (
            (_iou(m_left, 1.0 - nz, 1.0 - ny) * 1.4)
            + (_iou(m_front, nx, 1.0 - ny) * 1.0)
            + (_iou(m_top, 1.0 - nz, nx) * 0.8)
        ) / 3.2
        return s_iou - 0.35 * (lh_err + wh_err)

    best_score = -1e9
    best_angles = (0.0, 0.0, 0.0)
    for yd in range(0, 360, 5):
        sc = _score_rot(sub, float(yd))
        if sc > best_score:
            best_score = sc
            best_angles = (float(yd), 0.0, 0.0)

    by = best_angles[0]
    for dy in np.linspace(-6.0, 6.0, 13):
        for dp in (-4.0, -2.0, 0.0, 2.0, 4.0):
            sc = _score_rot(sub, by + float(dy), float(dp), 0.0)
            if sc > best_score:
                best_score = sc
                best_angles = (by + float(dy), float(dp), 0.0)

    by, bp, _ = best_angles
    for dr in np.linspace(-4.0, 4.0, 9):
        sc = _score_rot(sub, by, bp, float(dr))
        if sc > best_score:
            best_score = sc
            best_angles = (by, bp, float(dr))

    rm = np.asarray(Euler((math.radians(best_angles[1]), math.radians(best_angles[0]), math.radians(best_angles[2])), "XYZ").to_matrix(), dtype=np.float32)
    rot_verts = verts_tj @ rm.T
    lo = rot_verts.min(axis=0)
    hi = rot_verts.max(axis=0)
    sp = np.maximum(hi - lo, 1e-5)

    # Center X/Z at 0, place bottom at Y=0, scale cleanly (using optional height_override when tall mirrors exceed spec H)
    ctr_xz = np.array([(lo[0] + hi[0]) * 0.5, lo[1], (lo[2] + hi[2]) * 0.5], dtype=np.float32)
    eff_H = height_override if height_override is not None else target_H
    scale_vec = np.array([target_W / sp[0], eff_H / sp[1], target_L / sp[2]], dtype=np.float32)
    fitted = (rot_verts - ctr_xz) * scale_vec

    fitted_fb: list[tuple[Vector, np.ndarray]] = []
    if fb_samples:
        for p, rgb in fb_samples:
            pv = np.array([p.x, p.y, p.z], dtype=np.float32)
            pt = ((pv @ rm.T) - ctr_xz) * scale_vec
            fitted_fb.append((Vector(pt.tolist()), rgb))

    print(f"  [orient] best=(yaw={best_angles[0]:.1f} pitch={best_angles[1]:.1f} roll={best_angles[2]:.1f}) score={best_score:.3f} fitted_dims={tuple(round(float(x),3) for x in (fitted.max(0)-fitted.min(0)))}")
    return fitted, fitted_fb


def _delete_polys_and_uv(obj: bpy.types.Object, del_mask_fn, target_tris: int = 20000):
    """Strip selected triangles, smooth, gently decimate to target_tris, compute smooth normals & Smart UV."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    to_del = [f for f in bm.faces if del_mask_fn([C_B2T @ v.co for v in f.verts])]
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(me)
    bm.free()

    # Smooth normals & preserve silhouette with decimate
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if len(me.polygons) > target_tris:
        dec = obj.modifiers.new("Dec", "DECIMATE")
        dec.ratio = float(target_tris) / max(1, len(me.polygons))
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.update()

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=0.96, island_margin=0.008)
    bpy.ops.object.mode_set(mode="OBJECT")


def _extract_three_mesh_and_project(
    obj: bpy.types.Object,
    vid: str,
    views_dir: Path,
    fb_samples: list[tuple[Vector, np.ndarray]],
    body_hex: str,
    albedo_size: int = 2048,
    map_size: int = 1024,
):
    """Extract Three.js corner arrays from UV-mapped Blender object and synthesize 6-view PBR maps."""
    me = obj.data
    uv_l = me.uv_layers.active.data
    verts_c: list[tuple[float, float, float]] = []
    nrms_c: list[tuple[float, float, float]] = []
    uvs_c: list[tuple[float, float]] = []
    tris_c: list[tuple[int, int, int]] = []
    poly_world_verts: list[list[Vector]] = []

    kd = None
    if fb_samples:
        kd = KDTree(len(fb_samples))
        for i, (pt, _) in enumerate(fb_samples):
            kd.insert(pt, i)
        kd.balance()
    fb_cols: list[np.ndarray] | None = [] if kd is not None else None

    has_cn = hasattr(me, "corner_normals")
    mat_n = C_B2T.to_3x3()
    for p in me.polygons:
        if len(p.loop_indices) != 3:
            continue
        i0 = len(verts_c)
        pv_list = []
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            pt = C_B2T @ me.vertices[vi].co
            src_n = me.corner_normals[li].vector if has_cn else (me.loops[li].normal if hasattr(me.loops[li], "normal") else me.vertices[vi].normal)
            nv = (mat_n @ src_n).normalized()
            uv = uv_l[li].uv
            v_tup = (float(pt.x), float(pt.y), float(pt.z))
            pv_list.append(pt)
            verts_c.append(v_tup)
            nrms_c.append((float(nv.x), float(nv.y), float(nv.z)))
            uvs_c.append((float(uv[0]), float(uv[1])))
            if kd is not None and fb_cols is not None:
                _, idx, _ = kd.find(pt)
                fb_cols.append(fb_samples[idx][1])
        tris_c.append((i0, i0 + 1, i0 + 2))
        poly_world_verts.append(pv_list)

    verts_arr = np.asarray(verts_c, dtype=np.float32)
    nrms_arr = np.asarray(nrms_c, dtype=np.float32)
    uvs_arr = np.asarray(uvs_c, dtype=np.float32)
    tris_arr = np.asarray(tris_c, dtype=np.int32)
    fb_arr = np.asarray(fb_cols, dtype=np.float32) if fb_cols is not None else None

    maps = p6.project_vehicle_6view(
        verts_arr,
        nrms_arr,
        uvs_arr,
        tris_arr,
        views_dir,
        fallback_vcols=fb_arr,
        albedo_size=albedo_size,
        map_size=map_size,
        body_hex=body_hex,
        debug_dir=MAPS_DIR / vid,
    )
    return verts_c, nrms_c, uvs_c, tris_c, poly_world_verts, maps


def _subset_raw_part(name: str, poly_indices: list[int], verts_c, nrms_c, uvs_c, tris_c, mat_spec) -> object:
    from vehicles.core import RawPbrPart

    v_out: list[tuple[float, float, float]] = []
    loops_out: list[tuple[int, tuple[float, float, float], tuple[float, float, float, float], tuple[float, float]]] = []
    tris_out: list[tuple[int, int, int]] = []
    vmap: dict[tuple[int, ...], int] = {}

    for pi in poly_indices:
        tri = tris_c[pi]
        new_corners = []
        for ci in tri:
            p = verts_c[ci]
            key = (round(p[0], 5), round(p[1], 5), round(p[2], 5))
            if key not in vmap:
                vmap[key] = len(v_out)
                v_out.append(p)
            vi_new = vmap[key]
            l_idx = len(loops_out)
            loops_out.append((vi_new, nrms_c[ci], (1.0, 1.0, 1.0, 0.0), uvs_c[ci]))
            new_corners.append(l_idx)
        tris_out.append(tuple(new_corners))

    return RawPbrPart(name, v_out, loops_out, tris_out, material_spec=mat_spec, tint=[])


def _asset_bbox(A) -> tuple[list[float], list[float]]:
    if not A.V:
        return [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
    lo = [min(p[i] for p in A.V) for i in range(3)]
    hi = [max(p[i] for p in A.V) for i in range(3)]
    return lo, hi


def _trim_inner_door_card(A, sx: int, cut_ratio: float = 0.045):
    """Keep only inward interior door trim from procedural door part so opening doors stay sealed inside."""
    if not A.V or not A.F:
        return
    xs = [p[0] for p in A.V]
    x_outer = max(xs) if sx > 0 else min(xs)
    thresh = x_outer - sx * cut_ratio
    kept_f = []
    for f in A.F:
        verts_f = f[0] if isinstance(f[0], (list, tuple)) else f
        cx = sum(A.V[i][0] for i in verts_f) / max(1, len(verts_f))
        if (sx > 0 and cx < thresh) or (sx < 0 and cx > thresh):
            kept_f.append(f)
    A.F = kept_f


def build_mazda3_photoreal(B, sp: dict):
    from vehicles.builders_cars import build_car

    build_car(B, sp)
    vid = sp["id"]
    raw_glb = RAW_DIR / vid / "textured.glb"
    if not raw_glb.exists():
        raw_glb = RAW_DIR / vid / "shape.glb"
    if not raw_glb.exists():
        raise FileNotFoundError(f"Missing Hunyuan3D GLB for {vid} at {RAW_DIR / vid}")

    # Measure procedural door/trunk boxes before replacing their exterior skins
    door_boxes: dict[str, tuple[list[float], list[float]]] = {}
    for ph in B.pivots:
        if ph.name.startswith("door_") and ph.name in ph.parts:
            door_boxes[ph.name] = _asset_bbox(ph.parts[ph.name])
            sx = 1 if "l" in ph.name.split("_")[1] else -1
            _trim_inner_door_card(ph.parts[ph.name], sx, cut_ratio=0.042)
            # Clear procedural door glass (we will carve real glass window faces from Hunyuan3D or keep fallback if sparse)
            gkey = f"{ph.name}_glass"
            if gkey in ph.parts:
                ph.parts[gkey].F = []
        elif ph.name == "trunk" and "trunk" in ph.parts:
            door_boxes["trunk"] = _asset_bbox(ph.parts["trunk"])
            ph.parts["trunk"].F = []
            if "trunk_glass" in ph.parts:
                ph.parts["trunk_glass"].F = []

    obj, fb_samples = load_raw_hy3d(raw_glb)
    verts_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    fitted_tj, fitted_fb = auto_orient_and_fit(verts_tj, INPUTS_DIR / vid, tuple(sp["dims_m"]), fb_samples)

    # Fine-tune Z alignment slightly so wheel wells center cleanly over spec axles (zf=+1.401, zr=-1.324)
    zf_spec = next(w["pos"][2] for w in B.wheels if w["name"] == "wheel_fl")
    zr_spec = next(w["pos"][2] for w in B.wheels if w["name"] == "wheel_rl")
    low_outer = fitted_tj[(fitted_tj[:, 1] < 0.22) & (np.abs(fitted_tj[:, 0]) > 0.55)]
    if len(low_outer) > 30:
        f_pts = low_outer[low_outer[:, 2] > 0]
        r_pts = low_outer[low_outer[:, 2] < 0]
        if len(f_pts) > 10 and len(r_pts) > 10:
            dz_f = zf_spec - float(np.median(f_pts[:, 2]))
            dz_r = zr_spec - float(np.median(r_pts[:, 2]))
            dz = max(-0.07, min(0.07, 0.5 * (dz_f + dz_r)))
            fitted_tj[:, 2] += dz
            fitted_fb = [(Vector((p.x, p.y, p.z + dz)), rgb) for p, rgb in fitted_fb]
            print(f"  [car_mazda_3] wheelbase Z nudge dz={dz:+.4f}m")

    # Write oriented Three.js verts back into Blender object via C_T2B
    for i, v in enumerate(obj.data.vertices):
        v.co = C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    # Carve out Hunyuan3D wheel arches so real mechanical alloy10 wheels spin cleanly with clearance
    wheel_wells = [(w["pos"], w["r"]) for w in B.wheels]

    def _in_wheel_well(pts_v: list[Vector]) -> bool:
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        if abs(c.x) < 0.52 or c.y > 0.68:
            return False
        for wp, r in wheel_wells:
            if (c.x * wp[0] > 0) and math.hypot(c.y - wp[1], c.z - wp[2]) < (r + 0.036):
                return True
        return False

    _delete_polys_and_uv(obj, _in_wheel_well, target_tris=22000)
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = _extract_three_mesh_and_project(
        obj, vid, INPUTS_DIR / vid, fitted_fb, sp["paints"][0]["hex"], albedo_size=2048, map_size=1024
    )
    bpy.data.objects.remove(obj, do_unlink=True)

    # Read back albedo image pixels to detect transparent window zones inside cabin greenhouse
    # OR geometric greenhouse classification (windshield, rear window, side windows)
    body_polys: list[int] = []
    glass_polys: list[int] = []
    part_polys: dict[str, list[int]] = {k: [] for k in door_boxes}
    part_glass: dict[str, list[int]] = {k: [] for k in door_boxes if k.startswith("door_")}

    albedo_arr = None
    albedo_png = MAPS_DIR / vid / "albedo.png"
    if albedo_png.exists():
        albedo_arr = p6.load_rgba(albedo_png)[:, :, :3]

    def _is_glass_poly(pi: int, cx: float, cy: float, cz: float, ny_abs: float) -> bool:
        if cy < 0.93 or cy > 1.38 or abs(cx) > 0.78:
            return False
        # Exclude exterior painted roof panel, pillars edge, mirrors
        if cy > 1.33 and abs(cx) < 0.55:
            return False
        in_windshield = (0.18 <= cz <= 1.20) and abs(cx) < 0.62 and ny_abs > 0.35
        in_rear_win = (-1.62 <= cz <= -0.48) and abs(cx) < 0.58 and ny_abs > 0.30
        in_side_win = (-0.98 <= cz <= 0.62) and abs(cx) > 0.56 and (0.94 <= cy <= 1.33)
        if not (in_windshield or in_rear_win or in_side_win):
            return False
        if albedo_arr is not None:
            tri = tris_c[pi]
            u_m = sum(uvs_c[ci][0] for ci in tri) / 3.0
            v_m = sum(uvs_c[ci][1] for ci in tri) / 3.0
            ih, iw = albedo_arr.shape[:2]
            col = albedo_arr[min(ih - 1, max(0, int((1.0 - v_m) * (ih - 1)))), min(iw - 1, max(0, int(u_m * (iw - 1))))]
            mx, mn = float(col.max()), float(col.min())
            sat = (mx - mn) / max(mx, 1e-4)
            # Soul red or dark pillar frame is NOT glass
            if sat > 0.22:
                return False
        return True

    for pi, pvs in enumerate(poly_wv):
        cx = sum(p.x for p in pvs) / 3.0
        cy = sum(p.y for p in pvs) / 3.0
        cz = sum(p.z for p in pvs) / 3.0
        n0 = nrms_c[tris_c[pi][0]]
        is_g = _is_glass_poly(pi, cx, cy, cz, abs(n0[1]))

        assigned = False
        for pname, (blo, bhi) in door_boxes.items():
            if pname == "trunk":
                if abs(cx) < max(abs(blo[0]), abs(bhi[0])) * 0.85 and cz <= bhi[2] - 0.05 and cy >= blo[1] + 0.05 and not is_g:
                    part_polys["trunk"].append(pi)
                    assigned = True
                    break
            else:
                sx = 1 if "l" in pname.split("_")[1] else -1
                in_side = (cx > 0.58) if sx > 0 else (cx < -0.58)
                if in_side and (blo[2] + 0.035 <= cz <= bhi[2] - 0.035) and (blo[1] + 0.02 <= cy <= bhi[1] - 0.02):
                    if is_g and pname in part_glass:
                        part_glass[pname].append(pi)
                    else:
                        part_polys[pname].append(pi)
                    assigned = True
                    break
        if assigned:
            continue
        if is_g:
            glass_polys.append(pi)
        else:
            body_polys.append(pi)

    mat_spec = {
        "albedo_bytes": maps["albedo"],
        "orm_bytes": maps["orm"],
        "normal_bytes": maps["normal"],
        "mime": "image/webp",
        "roughness": 1.0,
        "metalness": 1.0,
        "double_sided": True,
        "name": f"{vid}_pbr",
        "key": f"{vid}_pbr",
    }

    B.parts["body"] = _subset_raw_part(f"{vid}_body", body_polys, verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    if glass_polys:
        B.parts["glass"] = _subset_raw_part(f"{vid}_glass", glass_polys, verts_c, nrms_c, uvs_c, tris_c, None)

    for ph in B.pivots:
        pname = ph.name
        if pname in part_polys and part_polys[pname]:
            ph.parts[f"{pname}_pbr"] = _subset_raw_part(f"{vid}_{pname}_pbr", part_polys[pname], verts_c, nrms_c, uvs_c, tris_c, mat_spec)
        if pname in part_glass and part_glass[pname]:
            ph.parts[f"{pname}_glass"] = _subset_raw_part(f"{vid}_{pname}_glass", part_glass[pname], verts_c, nrms_c, uvs_c, tris_c, None)

    print(
        f"  [car_mazda_3] body={len(body_polys)} glass={len(glass_polys)} doors={ {k: len(v) for k, v in part_polys.items()} }"
        f" tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K WebP)"
    )


def build_exciter_photoreal(B, sp: dict):
    from vehicles.builders_2w import build_2w

    build_2w(B, sp)
    vid = sp["id"]
    raw_glb = RAW_DIR / vid / "textured.glb"
    if not raw_glb.exists():
        raw_glb = RAW_DIR / vid / "shape.glb"
    if not raw_glb.exists():
        raise FileNotFoundError(f"Missing Hunyuan3D GLB for {vid} at {RAW_DIR / vid}")

    obj, fb_samples = load_raw_hy3d(raw_glb)
    verts_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    # Include mirror height (~1.24m) so wheels stay round and match r=0.295m within validate.py's +-30% tolerance
    fitted_tj, fitted_fb = auto_orient_and_fit(verts_tj, INPUTS_DIR / vid, tuple(sp["dims_m"]), fb_samples, height_override=1.24)

    wf_pos = next(w["pos"] for w in B.wheels if w["name"] == "wheel_f")
    wr_pos = next(w["pos"] for w in B.wheels if w["name"] == "wheel_r")

    # Lock AI front/rear tire centers to spec axles (zf=+0.632, zr=-0.658) so forks & wheel wells match 1:1
    f_zone = fitted_tj[(fitted_tj[:, 2] > 0.25) & (fitted_tj[:, 1] < 0.35) & (np.abs(fitted_tj[:, 0]) < 0.09)]
    r_zone = fitted_tj[(fitted_tj[:, 2] < -0.25) & (fitted_tj[:, 1] < 0.35) & (np.abs(fitted_tj[:, 0]) < 0.09)]
    if len(f_zone) > 30 and len(r_zone) > 30:
        zf_ai = float(np.median(f_zone[:, 2]))
        zr_ai = float(np.median(r_zone[:, 2]))
        wb_ai = zf_ai - zr_ai
        if wb_ai > 0.85:
            z_scale = (wf_pos[2] - wr_pos[2]) / wb_ai
            # Clamp uniform Z remap so overall length stays close to spec L=1.975m
            z_scale = max(0.86, min(1.16, z_scale))
            fitted_tj[:, 2] = (fitted_tj[:, 2] - zr_ai) * z_scale + wr_pos[2]
            fitted_fb = [(Vector((p.x, p.y, (p.z - zr_ai) * z_scale + wr_pos[2])), rgb) for p, rgb in fitted_fb]
            print(f"  [yamaha_exciter] axle lock: ai=({zr_ai:.3f}..{zf_ai:.3f}) -> spec=({wr_pos[2]:.3f}..{wf_pos[2]:.3f}) scale={z_scale:.3f}")

    for i, v in enumerate(obj.data.vertices):
        v.co = C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    # Strip all AI tires/rims cleanly inside wheel cylinders while keeping upper fenders, fork sliders & swingarm intact
    def _in_2w_wheels(pts_v: list[Vector]) -> bool:
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        if abs(c.x) > 0.095:
            return False
        for wp, r, y_cap in ((wf_pos, 0.295, 0.53), (wr_pos, 0.295, 0.50)):
            d = math.hypot(c.y - wp[1], c.z - wp[2])
            if d < (r + 0.025) and c.y < y_cap:
                return True
        return False

    _delete_polys_and_uv(obj, _in_2w_wheels, target_tris=18000)
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = _extract_three_mesh_and_project(
        obj, vid, INPUTS_DIR / vid, fitted_fb, sp["paints"][0]["hex"], albedo_size=2048, map_size=1024
    )
    bpy.data.objects.remove(obj, do_unlink=True)

    steer_pos = Vector(B.steer["pos"]) if B.steer else Vector((0.0, 0.85, 0.36))
    rake = abs(float(B.steer["rake"][0] if isinstance(B.steer["rake"], (tuple, list)) else B.steer["rake"])) if B.steer else 0.34
    tan_rake = math.tan(rake)

    steer_polys: list[int] = []
    body_polys: list[int] = []
    for pi, pvs in enumerate(poly_wv):
        cy = sum(p.y for p in pvs) / 3.0
        cz = sum(p.z for p in pvs) / 3.0
        # Steering assembly: handlebar/headlight/mirrors above neck OR front fork/mudguard along rake line ahead of apron
        fork_line_z = steer_pos.z + (steer_pos.y - cy) * tan_rake
        is_handlebar = cy > 0.77 and cz > 0.10
        is_fork_fender = cy < 0.76 and cz > (fork_line_z - 0.015) and cy < 0.64 and cz > 0.36
        if is_handlebar or is_fork_fender:
            steer_polys.append(pi)
        else:
            body_polys.append(pi)

    mat_spec = {
        "albedo_bytes": maps["albedo"],
        "orm_bytes": maps["orm"],
        "normal_bytes": maps["normal"],
        "mime": "image/webp",
        "roughness": 1.0,
        "metalness": 1.0,
        "double_sided": True,
        "name": f"{vid}_pbr",
        "key": f"{vid}_pbr",
    }

    B.parts["body"] = _subset_raw_part(f"{vid}_body", body_polys, verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    if steer_polys:
        B.parts["steer"] = _subset_raw_part(f"{vid}_steer", steer_polys, verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    elif "steer" in B.parts:
        B.parts["steer"].F = []
    if "steer_glass" in B.parts:
        B.parts["steer_glass"].F = []

    print(
        f"  [yamaha_exciter] body={len(body_polys)} steer={len(steer_polys)}"
        f" tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K WebP)"
    )


def rebuild_poc_vehicles(targets: set[str]):
    from vehicles.builders_2w import build_2w
    from vehicles.builders_cars import build_car
    from vehicles.build_all import _update_manifest
    from vehicles.catalog import PACKS
    from vehicles.core import build_pack

    out_dir = str(VEH_OUT)
    results = {}

    if "mazda3" in targets:
        pk = "veh_08a_cars_mitsu_suz_maz"

        def _b8a(B, sp):
            if sp["id"] == "car_mazda_3":
                build_mazda3_photoreal(B, sp)
            else:
                build_car(B, sp)

        results[pk] = build_pack(pk, PACKS[pk], _b8a, out_dir)

    if "exciter" in targets:
        pk = "veh_04b_moto_yamaha_suzuki"

        def _b4b(B, sp):
            if sp["id"] == "yamaha_exciter":
                build_exciter_photoreal(B, sp)
            else:
                build_2w(B, sp)

        results[pk] = build_pack(pk, PACKS[pk], _b4b, out_dir)

    if results:
        _update_manifest(out_dir, results, full_reset=False)


def _pack_csgt_uvs(verts: np.ndarray, tris: np.ndarray, head_mask: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Create UV-unwrapped corner arrays splitting vertices along UV seams while mapping corners back to source vertex index."""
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

    uv_out = np.zeros((len(me.loops), 2), dtype=np.float32)
    face_is_head = np.array([bool(head_mask[tris[pi]].any()) for pi in range(len(me.polygons))], dtype=bool)
    h_polys = np.where(face_is_head)[0]
    b_polys = np.where(~face_is_head)[0]

    def _unwrap_subset(p_idx_list, target_u0, target_u1, target_v0, target_v1):
        if len(p_idx_list) == 0:
            return
        bpy.ops.object.mode_set(mode="OBJECT")
        for x in me.vertices:
            x.select = False
        for x in me.edges:
            x.select = False
        for x in me.polygons:
            x.select = False
        for pi in p_idx_list:
            p = me.polygons[int(pi)]
            p.select = True
            for vi in p.vertices:
                me.vertices[vi].select = True
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_mode(type="FACE")
        bpy.ops.uv.smart_project(angle_limit=0.96, island_margin=0.012)
        bpy.ops.object.mode_set(mode="OBJECT")
        uv_l = me.uv_layers.active.data
        us, vs = [], []
        for pi in p_idx_list:
            for li in me.polygons[int(pi)].loop_indices:
                us.append(float(uv_l[li].uv[0]))
                vs.append(float(uv_l[li].uv[1]))
        if not us:
            return
        u_lo, u_hi = min(us), max(max(us), min(us) + 1e-5)
        v_lo, v_hi = min(vs), max(max(vs), min(vs) + 1e-5)
        for pi in p_idx_list:
            for li in me.polygons[int(pi)].loop_indices:
                u = (float(uv_l[li].uv[0]) - u_lo) / (u_hi - u_lo)
                v = (float(uv_l[li].uv[1]) - v_lo) / (v_hi - v_lo)
                uv_out[li, 0] = target_u0 + u * (target_u1 - target_u0)
                uv_out[li, 1] = target_v0 + v * (target_v1 - target_v0)

    _unwrap_subset(h_polys, 0.02, 0.48, 0.02, 0.98)
    _unwrap_subset(b_polys, 0.52, 0.98, 0.02, 0.98)

    # Weld vertices by (orig_vi, quantized UV) cleanly to output packed mesh arrays + src_idx mapping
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
    return verts[src_arr], src_arr, uv_arr, tri_arr, face_is_head


def orient_human_front(
    verts_tj: np.ndarray,
    views_dir: Path,
    target_lo: np.ndarray,
    target_hi: np.ndarray,
    fb_samples: list[tuple[Vector, np.ndarray]] | None = None,
) -> list[tuple[Vector, np.ndarray]]:
    """Orient standing humanoid Hunyuan3D mesh (+Z front, +X width > +Z depth) to MakeHuman target bbox."""
    m_front = _view_mask_64(views_dir / "front.png", 64)
    step = max(1, len(verts_tj) // 4500)
    sub = verts_tj[::step]

    best_score = -1e9
    best_yaw = 0.0
    for yd in range(0, 360, 5):
        rm = np.asarray(Euler((0.0, math.radians(float(yd)), 0.0), "XYZ").to_matrix(), dtype=np.float32)
        pr = sub @ rm.T
        lo = pr.min(axis=0)
        hi = pr.max(axis=0)
        sp = np.maximum(hi - lo, 1e-5)
        sx, sy, sz = float(sp[0]), float(sp[1]), float(sp[2])
        if sy < max(sx, sz) * 1.4 or sx < sz * 1.08:
            continue
        nx = (pr[:, 0] - lo[0]) / sx
        ny = (pr[:, 1] - lo[1]) / sy
        occ = np.zeros((64, 64), dtype=bool)
        occ[np.clip(((1.0 - ny) * 63).astype(np.int32), 0, 63), np.clip((nx * 63).astype(np.int32), 0, 63)] = True
        iou = float(np.logical_and(occ, m_front).sum() / max(1, np.logical_or(occ, m_front).sum())) if m_front is not None else 0.0
        sc = iou + 0.1 * (sx / max(sz, 1e-4))
        if sc > best_score:
            best_score = sc
            best_yaw = float(yd)

    rm = np.asarray(Euler((0.0, math.radians(best_yaw), 0.0), "XYZ").to_matrix(), dtype=np.float32)
    rot_v = verts_tj @ rm.T
    lo_r = rot_v.min(axis=0)
    hi_r = rot_v.max(axis=0)
    sp_r = np.maximum(hi_r - lo_r, 1e-5)
    t_sp = np.maximum(target_hi - target_lo, 1e-5)
    scale_vec = t_sp / sp_r
    out_fb: list[tuple[Vector, np.ndarray]] = []
    if fb_samples:
        for p, rgb in fb_samples:
            pv = np.array([p.x, p.y, p.z], dtype=np.float32)
            pt = ((pv @ rm.T) - lo_r) * scale_vec + target_lo
            out_fb.append((Vector(pt.tolist()), rgb))
    print(f"  [orient_human] yaw={best_yaw:.0f} deg score={best_score:.3f} samples={len(out_fb)}")
    return out_fb


def build_csgt_photoreal():
    """Upgrade people-csgt.glb.gz with high-res MakeHuman/uniform mesh + 2K 2D PBR maps while keeping 100% rig & clips."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import chars as CH
    import chars_glb
    import humans as HU

    col = bpy.data.collections.new("csgt_poc")
    bpy.context.scene.collection.children.link(col)

    cid, bid, fn, meta = next(row for row in CH.CHARS if row[0] == "csgt")
    D, scale = CH.dress(cid, bid, fn, dict(meta))

    # Build high-resolution LOD0 pieces (preserve MakeHuman face & detailed uniform seams)
    sub = bpy.data.collections.new("csgt_hi")
    col.children.link(sub)
    parts = []
    piece_tags: list[np.ndarray] = []
    for p in D.pieces:
        pname = p.name
        hi_ratio = max(p.ratio if p.ratio is not None else 0.5, 0.90 if pname in ("skin", "eyes") else 0.85)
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
        elif pname in ("boots", "sole", "belt", "holster", "baton", "radio"):
            tag = 3
        elif pname in ("chest_badge", "chest_crest", "buckle", "epaulette", "epaulette_bar", "epaulette_btn", "collar_tab", "badge", "button", "piping"):
            tag = 4
        else:
            tag = 1
        piece_tags.append(np.full(n_v, tag, dtype=np.uint8))

    m0 = HU.merge(parts, D.morphs)
    ptags_raw = np.concatenate(piece_tags)

    # Identify head/face vertices in MakeHuman skeleton coordinates (collar top=1.337, eyes=1.453, crown=1.501)
    neck_y = 1.24
    head_y = 1.32
    head_mask = m0["V"][:, 1] >= 1.31

    V_s, src, uv_new, T_new, _ = _pack_csgt_uvs(m0["V"], m0["T"], head_mask)
    N_s = m0["N"][src]
    J_s = m0["J"][src]
    w_s = m0["w"][src]
    fab_s = m0["fab"][src]
    # Bake character tint palette (tint = raw_tint & 3; bits 2..3 encode mat 0..3) into fallback vertex colors
    raw_c = m0["C"][src].copy()
    raw_tint = m0["tint"][src] & 3
    fb_vcols = raw_c
    t1_c = np.array([int(meta["paints"][0][i : i + 2], 16) / 255.0 for i in (1, 3, 5)], dtype=np.float32)
    t2_c = np.array([int(meta["paints"][1][i : i + 2], 16) / 255.0 for i in (1, 3, 5)], dtype=np.float32)
    sk_c = np.array([int(meta["skin"][i : i + 2], 16) / 255.0 for i in (1, 3, 5)], dtype=np.float32)
    fb_vcols[raw_tint == 1] *= t1_c
    fb_vcols[raw_tint == 2] *= t2_c
    fb_vcols[raw_tint == 3] *= sk_c
    tags_s = ptags_raw[src]
    # Keep hair crisp dark charcoal and uniform seams matched cleanly to K07 khaki fallback
    fb_vcols[tags_s == 5] = np.array([0.08, 0.075, 0.07], dtype=np.float32)
    morphs_s = {k: v[src] for k, v in (m0.get("morphs") or {}).items()} if m0.get("morphs") else None

    maps = p6.project_npc_pbr(
        V_s,
        N_s,
        uv_new,
        T_new,
        tags_s,
        INPUTS_DIR / "csgt",
        fallback_vcols=fb_vcols,
        albedo_size=2048,
        map_size=1024,
        head_y_min=head_y,
        neck_y_min=neck_y,
        debug_dir=MAPS_DIR / "csgt",
    )

    m_out = {
        "V": V_s,
        "N": N_s,
        "C": np.ones((len(V_s), 3), dtype=np.float32),
        "tint": np.zeros(len(V_s), dtype=np.int32),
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

    # Use exact same quantized box & skeleton nodes as people-base.glb.gz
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
