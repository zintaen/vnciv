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
from mathutils.bvhtree import BVHTree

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

# C_T2B: Three.js (+X left, +Y up, +Z forward) -> Blender (+X, -Z, +Y); C_B2T: Blender -> Three.js
C_T2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
C_B2T = C_T2B.inverted()


def load_raw_hy3d(glb_path: Path) -> bpy.types.Object:
    """Import raw Hunyuan3D GLB (preferring high-res shape.glb) and return single joined mesh object."""
    existing = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    imported = [o for o in bpy.data.objects if o not in existing]
    meshes = [o for o in imported if o.type == "MESH" and len(o.data.polygons) > 0]
    if not meshes:
        raise RuntimeError(f"No mesh geometry found in {glb_path}")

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
    return obj


def _view_mask_64(img_path: Path, size: int = 64) -> np.ndarray | None:
    if not img_path.exists():
        return None
    rgba = p6.load_rgba(img_path)
    _, _, (x0, y0, x1, y1) = p6._prepare_view(rgba, erode_px=0, dilate_px=0, strip_white_edge=False)
    us = np.linspace(x0, x1, size) / max(1, rgba.shape[1] - 1)
    vs = np.linspace(y0, y1, size) / max(1, rgba.shape[0] - 1)
    uu, vv = np.meshgrid(us, vs)
    samp = p6._bilinear_sample(rgba[:, :, 3], uu, vv)
    return samp > 0.55


def strip_hy3d_base_plate(obj: bpy.types.Object) -> int:
    """Remove flat Hy3D turntable/floor base plates that inflate X-Z footprint beyond vehicle width/length."""
    me = obj.data
    verts_tj = np.array([tuple(C_B2T @ v.co) for v in me.vertices], dtype=np.float32)
    if len(verts_tj) < 300:
        return 0
    y = verts_tj[:, 1]
    y_min, y_max = float(y.min()), float(y.max())
    h_span = max(y_max - y_min, 1e-4)
    bot = verts_tj[y < y_min + 0.045 * h_span]
    up = verts_tj[y >= y_min + 0.08 * h_span]
    if len(bot) <= 40 or len(up) <= 200:
        return 0

    up_lo = up.min(axis=0)
    up_hi = up.max(axis=0)
    bot_lo = bot.min(axis=0)
    bot_hi = bot.max(axis=0)
    span_x_up = max(float(up_hi[0] - up_lo[0]), 1e-4)
    span_z_up = max(float(up_hi[2] - up_lo[2]), 1e-4)
    span_x_bot = float(bot_hi[0] - bot_lo[0])
    span_z_bot = float(bot_hi[2] - bot_lo[2])
    area_up = span_x_up * span_z_up
    area_bot = span_x_bot * span_z_bot
    if not (area_bot > 1.08 * area_up or span_x_bot > 1.15 * span_x_up or span_z_bot > 1.15 * span_z_up):
        return 0

    pad_x = 0.03 * span_x_up
    pad_z = 0.03 * span_z_up
    x0, x1 = float(up_lo[0]) - pad_x, float(up_hi[0]) + pad_x
    z0, z1 = float(up_lo[2]) - pad_z, float(up_hi[2]) + pad_z
    b2t3 = C_B2T.to_3x3()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    del_faces = []
    for f in bm.faces:
        c = C_B2T @ f.calc_center_median()
        if c.y < y_min + 0.055 * h_span and (c.x < x0 or c.x > x1 or c.z < z0 or c.z > z1):
            del_faces.append(f)
            continue
        if c.y < y_min + 0.040 * h_span:
            n_tj = b2t3 @ f.normal
            if abs(n_tj.y) > 0.78:
                del_faces.append(f)

    n_del = len(del_faces)
    if not n_del:
        bm.free()
        return 0
    bmesh.ops.delete(bm, geom=del_faces, context="FACES")

    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    total_f = len(bm.faces)
    if total_f > 0:
        from collections import deque
        seen = [False] * total_f
        for idx, f in enumerate(bm.faces):
            f.index = idx
        comps: list[list[bmesh.types.BMFace]] = []
        for idx, f in enumerate(bm.faces):
            if seen[idx]:
                continue
            comp = []
            q = deque([f])
            seen[idx] = True
            while q:
                cur = q.popleft()
                comp.append(cur)
                for e in cur.edges:
                    for nf in e.link_faces:
                        if not seen[nf.index]:
                            seen[nf.index] = True
                            q.append(nf)
            comps.append(comp)
        min_keep = max(1, int(0.02 * total_f))
        drop_small = [f for comp in comps if len(comp) < min_keep for f in comp]
        if drop_small and len(drop_small) < total_f:
            n_del += len(drop_small)
            bmesh.ops.delete(bm, geom=drop_small, context="FACES")

    bm.to_mesh(me)
    bm.free()
    me.update()
    print(f"  [strip-plate] removed {n_del} faces", flush=True)
    return n_del


def auto_orient_and_fit(
    verts_tj: np.ndarray,
    views_dir: Path,
    target_dims_m: tuple[float, float, float],
    height_override: float | None = None,
    return_score: bool = False,
):
    """Find best horizontal yaw (+ fine pitch/roll) matching 6-view silhouettes, then scale to specs."""
    target_L, target_W, target_H = float(target_dims_m[0]), float(target_dims_m[1]), float(target_dims_m[2])
    eff_H = float(height_override) if height_override is not None else target_H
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
        lh_err = abs((sz / sy) - (target_L / eff_H)) / (target_L / eff_H)
        wh_err = abs((sx / sy) - (target_W / eff_H)) / (target_W / eff_H)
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

    ctr_xz = np.array([(lo[0] + hi[0]) * 0.5, lo[1], (lo[2] + hi[2]) * 0.5], dtype=np.float32)
    scale_vec = np.array([target_W / sp[0], eff_H / sp[1], target_L / sp[2]], dtype=np.float32)
    fitted = (rot_verts - ctr_xz) * scale_vec

    print(f"  [orient] best=(yaw={best_angles[0]:.1f} pitch={best_angles[1]:.1f} roll={best_angles[2]:.1f}) score={best_score:.3f} fitted_dims={tuple(round(float(x),3) for x in (fitted.max(0)-fitted.min(0)))}")
    if return_score:
        return fitted, float(best_score)
    return fitted


def _clean_smooth_decimate(
    obj: bpy.types.Object,
    del_mask_fn,
    target_tris: int,
    smooth_iters: int = 2,
    smooth_factor: float = 0.35,
    bisect_planes: list[tuple[Vector, Vector]] | None = None,
) -> None:
    """Strip unwanted polygons, smooth surface ripples, decimate cleanly, and optionally bisect clean seam lines."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    to_del = [f for f in bm.faces if del_mask_fn([C_B2T @ v.co for v in f.verts])]
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")
    for _ in range(smooth_iters):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=smooth_factor, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me)
    bm.free()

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
    if bisect_planes:
        # Clean straight seams before final triangulation so door shuts & window sills are crisp
        for pt_tj, no_tj in bisect_planes:
            pt_bl = C_T2B @ pt_tj
            no_bl = (C_T2B.to_3x3() @ no_tj).normalized()
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=pt_bl, plane_no=no_bl, dist=1e-4)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.update()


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
    """Extract Three.js geometry, compute contiguous 6-panel UVs, and bake eroded 2K PBR WebP maps."""
    me = obj.data
    n_v = len(me.vertices)
    verts_unique = np.array([tuple(C_B2T @ v.co) for v in me.vertices], dtype=np.float32)

    tri_polys = [p for p in me.polygons if len(p.loop_indices) == 3]
    tris_unique = np.array(
        [[me.loops[li].vertex_index for li in p.loop_indices] for p in tri_polys],
        dtype=np.int32,
    )

    corner_uvs, zbufs = p6.assign_6panel_uvs(verts_unique, tris_unique, lo=proj_lo, hi=proj_hi)

    has_cn = hasattr(me, "corner_normals")
    mat_n = C_B2T.to_3x3()

    verts_c: list[tuple[float, float, float]] = []
    nrms_c: list[tuple[float, float, float]] = []
    uvs_c: list[tuple[float, float]] = []
    tris_c: list[tuple[int, int, int]] = []
    poly_wv: list[list[Vector]] = []

    for fi, p in enumerate(tri_polys):
        i0 = len(verts_c)
        pv_list = []
        for ci, li in enumerate(p.loop_indices):
            vi = me.loops[li].vertex_index
            pt = C_B2T @ me.vertices[vi].co
            src_n = me.corner_normals[li].vector if has_cn else me.vertices[vi].normal
            nv = (mat_n @ src_n).normalized()
            uv = corner_uvs[fi, ci]
            pv_list.append(pt)
            verts_c.append((float(pt.x), float(pt.y), float(pt.z)))
            nrms_c.append((float(nv.x), float(nv.y), float(nv.z)))
            uvs_c.append((float(uv[0]), float(uv[1])))
        tris_c.append((i0, i0 + 1, i0 + 2))
        poly_wv.append(pv_list)

    maps = p6.project_vehicle_6view(
        np.asarray(verts_c, dtype=np.float32),
        np.asarray(nrms_c, dtype=np.float32),
        np.asarray(uvs_c, dtype=np.float32),
        np.asarray(tris_c, dtype=np.int32),
        views_dir,
        zbufs=zbufs,
        albedo_size=albedo_size,
        map_size=map_size,
        body_hex=body_hex,
        debug_dir=MAPS_DIR / vid,
        proj_lo=proj_lo,
        proj_hi=proj_hi,
    )
    return verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps


def _subset_raw_part(name: str, poly_indices: list[int], verts_c, nrms_c, uvs_c, tris_c, mat_spec):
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


def _build_inner_door_card(name: str, blo: list[float], bhi: list[float], sx: int, skin_min_abs_x: float | None = None):
    """Build clean dark charcoal inner door panel strictly recessed inside exterior Hunyuan3D door skin."""
    from vehicles.core import RawPbrPart

    z0 = blo[2] + 0.065
    z1 = bhi[2] - 0.065
    y0 = blo[1] + 0.085
    y1 = min(bhi[1] - 0.04, blo[1] + 0.42)
    max_safe_x = 0.725 if skin_min_abs_x is None else min(0.735, max(0.64, skin_min_abs_x - 0.045))
    x_outer = min(max_safe_x, max(abs(blo[0]), abs(bhi[0])) - 0.095) * sx
    x_inner = x_outer - sx * 0.025

    V = [
        (x_inner, y0, z0), (x_inner, y0, z1), (x_inner, y1, z1), (x_inner, y1, z0),
        (x_outer, y0, z0), (x_outer, y0, z1), (x_outer, y1, z1), (x_outer, y1, z0),
    ]
    faces = [
        ((0, 3, 2, 1), (-sx, 0, 0)),
        ((4, 5, 6, 7), (sx, 0, 0)),
        ((0, 1, 5, 4), (0, -1, 0)),
        ((3, 7, 6, 2), (0, 1, 0)),
        ((0, 4, 7, 3), (0, 0, -1)),
        ((1, 2, 6, 5), (0, 0, 1)),
    ]
    loops_spec = []
    tris = []
    col = (0.11, 0.12, 0.13, 0.0)
    for quad, nrm in faces:
        base = len(loops_spec)
        for vi in quad:
            loops_spec.append((vi, nrm, col, (0.0, 0.0)))
        tris.append((base, base + 1, base + 2))
        tris.append((base, base + 2, base + 3))
    return RawPbrPart(name, V, loops_spec, tris, material_spec=None, tint=[])


def build_mazda3_photoreal(B, sp: dict):
    from vehicles.builders_cars import build_car

    build_car(B, sp)
    vid = sp["id"]
    raw_glb = RAW_DIR / vid / "shape.glb"
    if not raw_glb.exists():
        raw_glb = RAW_DIR / vid / "textured.glb"
    if not raw_glb.exists():
        raise FileNotFoundError(f"Missing Hunyuan3D GLB for {vid} at {RAW_DIR / vid}")

    # Remove all procedural outer door/trunk shells and oversized rectangular window frames cleanly
    door_boxes: dict[str, tuple[list[float], list[float]]] = {}
    for ph in B.pivots:
        if ph.name.startswith("door_") and ph.name in ph.parts:
            blo, bhi = _asset_bbox(ph.parts[ph.name])
            door_boxes[ph.name] = (blo, bhi)
            ph.parts[ph.name].F = []
            gkey = f"{ph.name}_glass"
            if gkey in ph.parts:
                ph.parts[gkey].F = []
        elif ph.name == "trunk" and "trunk" in ph.parts:
            door_boxes["trunk"] = _asset_bbox(ph.parts["trunk"])
            ph.parts["trunk"].F = []
            if "trunk_glass" in ph.parts:
                ph.parts["trunk_glass"].F = []

    obj = load_raw_hy3d(raw_glb)
    verts_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    fitted_tj = auto_orient_and_fit(verts_tj, INPUTS_DIR / vid, tuple(sp["dims_m"]))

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
            print(f"  [car_mazda_3] wheelbase Z nudge dz={dz:+.4f}m")

    full_lo = fitted_tj.min(axis=0)
    full_hi = fitted_tj.max(axis=0)
    for i, v in enumerate(obj.data.vertices):
        v.co = C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    wheel_wells = [(w["pos"], w["r"]) for w in B.wheels]

    def _in_wheel_well(pts_v: list[Vector]) -> bool:
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        if abs(c.x) < 0.52 or c.y > 0.68:
            return False
        for wp, r in wheel_wells:
            if (c.x * wp[0] > 0) and math.hypot(c.y - wp[1], c.z - wp[2]) < (r + 0.036):
                return True
        return False

    # Collect straight bisect planes for clean razor-sharp door & trunk shuts and window sill cuts
    bisect_planes: list[tuple[Vector, Vector]] = []
    seen_z: set[float] = set()
    for pname, (blo, bhi) in door_boxes.items():
        if pname == "trunk":
            bisect_planes.append((Vector((0.0, 0.0, round(bhi[2] - 0.04, 3))), Vector((0, 0, 1))))
        else:
            for zv in (round(blo[2] + 0.025, 3), round(bhi[2] - 0.025, 3)):
                if zv not in seen_z:
                    seen_z.add(zv)
                    bisect_planes.append((Vector((0.0, 0.0, zv)), Vector((0, 0, 1))))
    # Straight beltline & roof-rail glass bisect planes
    for y_cut in (0.94, 1.325):
        bisect_planes.append((Vector((0.0, y_cut, 0.0)), Vector((0, 1, 0))))
    for x_cut in (0.58, -0.58):
        bisect_planes.append((Vector((x_cut, 0.0, 0.0)), Vector((1, 0, 0))))

    _clean_smooth_decimate(
        obj,
        _in_wheel_well,
        target_tris=28000,
        smooth_iters=2,
        smooth_factor=0.35,
        bisect_planes=bisect_planes,
    )
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = _extract_6panel_and_project(
        obj, vid, INPUTS_DIR / vid, sp["paints"][0]["hex"], albedo_size=2048, map_size=1024,
        proj_lo=full_lo, proj_hi=full_hi,
    )
    bpy.data.objects.remove(obj, do_unlink=True)

    albedo_arr = None
    albedo_png = MAPS_DIR / vid / "albedo.png"
    if albedo_png.exists():
        albedo_arr = p6.load_rgba(albedo_png)[:, :, :3]

    body_polys: list[int] = []
    glass_polys: list[int] = []
    part_polys: dict[str, list[int]] = {k: [] for k in door_boxes}
    part_glass: dict[str, list[int]] = {k: [] for k in door_boxes if k.startswith("door_")}

    def _is_glass_poly(pi: int, cx: float, cy: float, cz: float, ny_abs: float) -> bool:
        if cy < 0.945 or cy > 1.30 or abs(cx) > 0.75:
            return False
        if cy > 1.295 and abs(cx) < 0.54:
            return False
        x_lim_slope = 0.56 - 0.16 * max(0.0, cy - 0.95)
        in_windshield = (0.26 <= cz <= 1.12) and abs(cx) < x_lim_slope and ny_abs > 0.42
        in_rear_win = (-1.55 <= cz <= -0.58) and abs(cx) < (x_lim_slope - 0.02) and ny_abs > 0.38
        in_side_win = (-0.92 <= cz <= 0.56) and abs(cx) > 0.60 and (0.945 <= cy <= 1.285) and ny_abs < 0.55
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
            red_dom = float(col[0]) - max(float(col[1]), float(col[2]))
            # Red painted A/B/C pillars & glossy red highlights stay solid opaque bodywork
            if sat > 0.14 or red_dom > 0.045:
                return False
        return True

    for pi, pvs in enumerate(poly_wv):
        cx = sum(p.x for p in pvs) / 3.0
        cy = sum(p.y for p in pvs) / 3.0
        cz = sum(p.z for p in pvs) / 3.0
        tri_i = tris_c[pi]
        ny_avg = abs(sum(nrms_c[ci][1] for ci in tri_i) / 3.0)
        is_g = _is_glass_poly(pi, cx, cy, cz, ny_avg)

        assigned = False
        for pname, (blo, bhi) in door_boxes.items():
            if pname == "trunk":
                if abs(cx) < max(abs(blo[0]), abs(bhi[0])) * 0.85 and cz <= bhi[2] - 0.04 and cy >= blo[1] + 0.04 and not is_g:
                    part_polys["trunk"].append(pi)
                    assigned = True
                    break
            else:
                sx = 1 if "l" in pname.split("_")[1] else -1
                in_side = (cx > 0.58) if sx > 0 else (cx < -0.58)
                if in_side and (blo[2] + 0.025 <= cz <= bhi[2] - 0.025) and (blo[1] + 0.02 <= cy <= bhi[1] - 0.01):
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
            if pname.startswith("door_") and pname in door_boxes:
                blo, bhi = door_boxes[pname]
                sx = 1 if "l" in pname.split("_")[1] else -1
                door_xs = [
                    abs(p.x)
                    for pi in part_polys[pname]
                    for p in poly_wv[pi]
                    if (blo[1] + 0.08 <= p.y <= blo[1] + 0.44) and (blo[2] + 0.06 <= p.z <= bhi[2] - 0.06)
                ]
                skin_min_x = min(door_xs) if door_xs else None
                ph.parts[f"{pname}_card"] = _build_inner_door_card(f"{vid}_{pname}_card", blo, bhi, sx, skin_min_abs_x=skin_min_x)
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
    raw_glb = RAW_DIR / vid / "shape.glb"
    if not raw_glb.exists():
        raw_glb = RAW_DIR / vid / "textured.glb"
    if not raw_glb.exists():
        raise FileNotFoundError(f"Missing Hunyuan3D GLB for {vid} at {RAW_DIR / vid}")

    obj = load_raw_hy3d(raw_glb)
    verts_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    fitted_tj = auto_orient_and_fit(verts_tj, INPUTS_DIR / vid, tuple(sp["dims_m"]), height_override=1.24)

    wf_pos = next(w["pos"] for w in B.wheels if w["name"] == "wheel_f")
    wr_pos = next(w["pos"] for w in B.wheels if w["name"] == "wheel_r")

    # Lock AI front/rear tire centers tightly to spec axles so wheel clearances are exact
    f_zone = fitted_tj[(fitted_tj[:, 2] > 0.25) & (fitted_tj[:, 1] < 0.35) & (np.abs(fitted_tj[:, 0]) < 0.09)]
    r_zone = fitted_tj[(fitted_tj[:, 2] < -0.25) & (fitted_tj[:, 1] < 0.35) & (np.abs(fitted_tj[:, 0]) < 0.09)]
    if len(f_zone) > 30 and len(r_zone) > 30:
        zf_ai = float(np.median(f_zone[:, 2]))
        zr_ai = float(np.median(r_zone[:, 2]))
        wb_ai = zf_ai - zr_ai
        if wb_ai > 0.85:
            z_scale = max(0.86, min(1.16, (wf_pos[2] - wr_pos[2]) / wb_ai))
            fitted_tj[:, 2] = (fitted_tj[:, 2] - zr_ai) * z_scale + wr_pos[2]
            print(f"  [yamaha_exciter] axle lock: ai=({zr_ai:.3f}..{zf_ai:.3f}) -> spec=({wr_pos[2]:.3f}..{wf_pos[2]:.3f}) scale={z_scale:.3f}")

    full_lo = fitted_tj.min(axis=0)
    full_hi = fitted_tj.max(axis=0)
    for i, v in enumerate(obj.data.vertices):
        v.co = C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    # Aggressively strip ALL AI front/rear tire/rim remnants so mechanical alloy5twin wheels stand completely clear
    def _in_2w_wheels(pts_v: list[Vector]) -> bool:
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        if abs(c.x) > 0.125:
            return False
        for wp, r, y_cap in ((wf_pos, 0.295, 0.56), (wr_pos, 0.295, 0.53)):
            d = math.hypot(c.y - wp[1], c.z - wp[2])
            if d < (r + 0.072) and c.y < y_cap:
                return True
        if math.hypot(c.y - wr_pos[1], c.z - wr_pos[2]) < (0.295 + 0.11) and c.y < 0.44 and c.z < wr_pos[2] - 0.10:
            return True
        return False

    _clean_smooth_decimate(obj, _in_2w_wheels, target_tris=22000, smooth_iters=2, smooth_factor=0.30)
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = _extract_6panel_and_project(
        obj, vid, INPUTS_DIR / vid, sp["paints"][0]["hex"], albedo_size=2048, map_size=1024,
        proj_lo=full_lo, proj_hi=full_hi,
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
    """Replace oversized square sole blocks with sleek, tapered sole rim tucked inside the boot silhouette."""
    from garments import P, _m, bevel
    from vnkit_lib import box

    D.pieces = [p for p in D.pieces if p.name != "sole"]
    B = D.B
    for s in "LR":
        f_idx = B.body[B.W18[B.body, HU.BI[f"foot_{s}"]] > 0.5]
        fp = D.V[f_idx]
        x0, x1 = float(fp[:, 0].min()), float(fp[:, 0].max())
        z0, z1 = float(fp[:, 2].min()), float(fp[:, 2].max())
        cx, fw, fd = 0.5 * (x0 + x1), max(0.055, x1 - x0) * 0.90, max(0.15, z1 - z0) * 0.94
        cz = 0.5 * (z0 + z1)
        Vs, Fs = P(bevel(box(fw * 0.82, 0.010, fd * 0.96), 0.004, 2), _m(cx, 0.0055, cz))
        D.add_mesh("sole", Vs, Fs, "#141416", f"foot_{s}", fab="plastic", ratio=1.0)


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
