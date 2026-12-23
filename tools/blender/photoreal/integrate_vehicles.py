"""Generalized Photoreal 6-View + PaintPBR + Hard-Surface Vehicle Integrator.

Can be invoked via system Python (automatically forwarding to headless Blender)
or directly inside Blender:
    blender --background --factory-startup -P tools/blender/photoreal/integrate_vehicles.py -- \\
        --ids car_mazda_3 car_vinfast_vf3 yamaha_exciter --mesh-source auto

Exports standalone `veh-<id>.glb.gz` vehicles cleanly using `vehicles.core.build_vehicle`:
  - Cars: strips ALL procedural outer door/trunk shells & window frame struts and prunes
    protruding interior pillar/trim faces against the AI hull BVHTree so ZERO bars poke out;
    slices openable doors & trunk with recessed inner door cards (-0.015m) and tinted *_glass.
  - Motorbikes: strips ALL AI wheel, brake, fork, handlebar, and mirror blobs, keeping the
    photoreal AI fairing/apron/seat/tail and attaching Blender Hard-Surface alloy wheels,
    grooved dark rubber tires, perforated brake discs, telescopic forks, handlebars & mirrors.
  - Hybrid PBR: blends strict dot(N, view) >= 0.55 studio 6-view projections with PaintPBR
    Albedo/Metallic/Roughness maps on grazing/occluded angles and calibrated clearcoat ORM
    matching `sp["paints"][0]["finish"]` (`metallic` / `pearl` / `matte` / `solid`).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
from pathlib import Path

_HERE = Path(__file__).resolve().parent
_BLENDER_DIR = _HERE.parent
_ROOT = _BLENDER_DIR.parent.parent
BLENDER_BIN = Path(os.environ.get("BLENDER_BIN", "/opt/homebrew/bin/blender"))

INPUTS_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "inputs"
RAW_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "raw"
MAPS_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "maps"
VEH_OUT = _ROOT / "web" / "assets" / "game" / "vehicles"

try:
    import bmesh  # type: ignore
    import bpy  # type: ignore
    import numpy as np
    from mathutils import Euler, Matrix, Vector  # type: ignore
    from mathutils.bvhtree import BVHTree  # type: ignore
    from mathutils.geometry import barycentric_transform  # type: ignore

    _IN_BLENDER = True
except ImportError:
    _IN_BLENDER = False

if _IN_BLENDER:
    if str(_HERE) not in sys.path:
        sys.path.insert(0, str(_HERE))
    if str(_BLENDER_DIR) not in sys.path:
        sys.path.insert(0, str(_BLENDER_DIR))
    import project_6view as p6  # noqa: E402

    # C_T2B: Three.js (+X left, +Y up, +Z forward) -> Blender (+X, -Z, +Y); C_B2T: Blender -> Three.js
    C_T2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    C_B2T = C_T2B.inverted()


def _hex_to_rgb01(hx: str):
    return [int(hx[1:3], 16) / 255.0, int(hx[3:5], 16) / 255.0, int(hx[5:7], 16) / 255.0]


def load_raw_mesh(glb_path: Path):
    """Import raw AI-generated GLB (shape_mv.glb / shape.glb / trellis.glb / textured.glb) as one joined Blender mesh."""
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
    # Weld split-UV triangle soups (e.g. TRELLIS.2 xatlas exports) so smooth_vert & decimate preserve manifold topology
    if len(obj.data.polygons) > 0 and len(obj.data.vertices) > len(obj.data.polygons) * 1.35:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
    for o in imported:
        if o != obj and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    return obj


def _view_mask_64(img_path: Path, size: int = 64, view: str | None = None, *, strip_holes: bool = True, strip_shadow: bool = True):
    if not img_path.exists():
        return None
    vname = view or img_path.stem
    rgba = p6.normalize_view_orientation(p6.load_rgba(img_path), vname)
    fg0 = rgba[:, :, 3] >= 0.85
    is_wh = False
    if np.any(fg0):
        fg_rgb = rgba[:, :, :3][fg0]
        sat0 = (fg_rgb.max(axis=1) - fg_rgb.min(axis=1)) / np.maximum(fg_rgb.max(axis=1), 1e-4)
        lum0 = 0.2126 * fg_rgb[:, 0] + 0.7152 * fg_rgb[:, 1] + 0.0722 * fg_rgb[:, 2]
        is_wh = float(np.median(lum0)) > 0.62 and float(np.median(sat0)) < 0.14
    _, soft_a, (x0, y0, x1, y1) = p6._prepare_view(
        rgba,
        erode_px=0,
        dilate_px=0,
        strip_white_edge=False,
        strip_interior_holes=(strip_holes and vname != "bottom"),
        strip_floor_shadow=(strip_shadow and vname != "bottom"),
        is_white_body=is_wh,
        view_name=vname,
    )
    us = np.linspace(x0, x1, size) / max(1, rgba.shape[1] - 1)
    vs = np.linspace(y0, y1, size) / max(1, rgba.shape[0] - 1)
    uu, vv = np.meshgrid(us, vs)
    samp = p6._bilinear_sample(soft_a, uu, vv)
    return samp > 0.55


def _build_side_silhouette_mask(views_dir: Path, size: int = 128, dilate_r: int = 3):
    """Build combined L/R 2D side silhouette mask cleanly stripped of backdrop pockets."""
    m_side_l = _view_mask_64(views_dir / "left.png", size=size, view="left")
    m_side_r = _view_mask_64(views_dir / "right.png", size=size, view="right")
    if m_side_l is None and m_side_r is None:
        return None
    base_sm = m_side_l.copy() if m_side_l is not None else np.zeros((size, size), dtype=bool)
    if m_side_r is not None:
        base_sm |= np.fliplr(m_side_r)
    if dilate_r <= 0:
        return base_sm
    pad_sm = np.pad(base_sm, dilate_r, mode="constant")
    side_mask_dil = np.zeros_like(base_sm)
    span = 2 * dilate_r + 1
    for dy in range(span):
        for dx in range(span):
            side_mask_dil |= pad_sm[dy : dy + size, dx : dx + size]
    return side_mask_dil


def _point_outside_side_mask(pt, full_lo, full_hi, side_mask_dil, size: int = 128) -> bool:
    if side_mask_dil is None:
        return False
    sz_span = max(0.2, float(full_hi[2] - full_lo[2]))
    sy_span = max(0.2, float(full_hi[1] - full_lo[1]))
    u = 1.0 - (pt.z - float(full_lo[2])) / sz_span
    v = 1.0 - (pt.y - float(full_lo[1])) / sy_span
    if u < -0.02 or u > 1.02 or v < -0.02 or v > 1.02:
        return True
    ix = min(size - 1, max(0, int(round(u * (size - 1)))))
    iy = min(size - 1, max(0, int(round(v * (size - 1)))))
    return not bool(side_mask_dil[iy, ix])


def strip_hy3d_base_plate(obj, two_wheeler: bool = False) -> int:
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
    del_faces = []
    if (two_wheeler and span_x_bot > 0.6 * span_x_up) or area_bot > 1.08 * area_up or span_x_bot > 1.15 * span_x_up or span_z_bot > 1.15 * span_z_up:
        pad_x = 0.03 * span_x_up
        pad_z = 0.03 * span_z_up
        x0, x1 = float(up_lo[0]) - pad_x, float(up_hi[0]) + pad_x
        z0, z1 = float(up_lo[2]) - pad_z, float(up_hi[2]) + pad_z
        b2t3 = C_B2T.to_3x3()

        bm = bmesh.new()
        bm.from_mesh(me)
        bm.faces.ensure_lookup_table()
        for f in bm.faces:
            c = C_B2T @ f.calc_center_median()
            if c.y < y_min + 0.055 * h_span and (c.x < x0 or c.x > x1 or c.z < z0 or c.z > z1):
                del_faces.append(f)
                continue
            if two_wheeler and c.y < y_min + 0.055 * h_span and abs(c.x - 0.5 * float(up_lo[0] + up_hi[0])) > 0.18 * span_x_up:
                del_faces.append(f)  # a shadow on the sheet became a slab beside the tyres
                continue
            if c.y < y_min + 0.040 * h_span:
                n_tj = b2t3 @ f.normal
                if abs(n_tj.y) > 0.78:
                    del_faces.append(f)
    else:
        bm = bmesh.new()
        bm.from_mesh(me)

    n_del = len(del_faces)
    if del_faces:
        bmesh.ops.delete(bm, geom=del_faces, context="FACES")

    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    total_f = len(bm.faces)
    if total_f > 0:
        from collections import deque

        seen = [False] * total_f
        for idx, f in enumerate(bm.faces):
            f.index = idx
        comps = []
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

    if n_del > 0:
        bm.to_mesh(me)
        me.update()
        print(f"  [strip-plate] removed {n_del} faces", flush=True)
    bm.free()
    return n_del


def apply_fit_transform(pts_tj, fit_params: dict):
    """Apply an exact stored orientation + dimension scale + optional axle alignment transform."""
    rm = fit_params["rm"]
    ctr_xz = fit_params["ctr_xz"]
    scale_vec = fit_params["scale_vec"]
    out = (pts_tj @ rm.T - ctr_xz) * scale_vec
    if "pose_rot_mat" in fit_params:
        out = out @ fit_params["pose_rot_mat"].T
    if "fine_yaw_mat" in fit_params:
        out = out @ fit_params["fine_yaw_mat"].T
    if "dx_sym" in fit_params:
        out[:, 0] += float(fit_params["dx_sym"])
    if "dz" in fit_params:
        out[:, 2] += float(fit_params["dz"])
    if "z_scale" in fit_params:
        zr_ai = float(fit_params["zr_ai"])
        wr_z = float(fit_params["wr_z"])
        out[:, 2] = (out[:, 2] - zr_ai) * float(fit_params["z_scale"]) + wr_z
    return out


def refine_symmetry_pose(
    fitted_tj: np.ndarray,
    L_m: float,
    W_m: float,
    H_m: float,
    fit_params: dict,
    *,
    vehicle_kind: str = "car",
) -> tuple[float, float, float]:
    """Refine yaw, roll, and lateral X shift against the symmetric body core (<0.15deg, <2mm)."""
    if len(fitted_tj) < 100:
        return 0.0, 0.0, 0.0
    if vehicle_kind == "2w":
        core_m = (fitted_tj[:, 1] >= 0.46 * H_m) | (
            (fitted_tj[:, 2] >= 0.06 * L_m) & (fitted_tj[:, 1] >= 0.16 * H_m)
        )
    elif vehicle_kind in ("truck", "3w"):
        core_m = fitted_tj[:, 1] >= 0.44 * H_m
    else:
        core_m = (
            (fitted_tj[:, 1] >= 0.20 * H_m)
            & (fitted_tj[:, 1] <= 0.90 * H_m)
            & (np.abs(fitted_tj[:, 0]) <= W_m * 0.46)
        )
    core = fitted_tj[core_m]
    if len(core) < 60:
        core = fitted_tj
    ref = core[:: max(1, len(core) // 700)]
    q = ref[::2]

    def _sym_cost(pts_ref: np.ndarray, pts_q: np.ndarray) -> float:
        mir = pts_q * np.array([-1.0, 1.0, 1.0], dtype=np.float32)
        d2 = ((mir[:, None, :] - pts_ref[None, :, :]) ** 2).sum(axis=2)
        return float(np.percentile(np.sqrt(d2.min(axis=1)), 85))

    best = (1e9, 0.0, 0.0, 0.0)
    # Coarse search: yaw [-4.8..+4.8] deg, roll [-2.4..+2.4] deg
    for dy in np.linspace(-4.8, 4.8, 17):
        for dr in (-2.0, -1.0, 0.0, 1.0, 2.0):
            rm = np.asarray(Euler((0.0, math.radians(float(dy)), math.radians(float(dr))), "XYZ").to_matrix(), dtype=np.float32)
            r_ref = ref @ rm.T
            r_q = q @ rm.T
            dx0 = 0.5 * (float(np.quantile(r_ref[:, 0], 0.06)) + float(np.quantile(r_ref[:, 0], 0.94)))
            dx0 = max(-0.10, min(0.10, dx0))
            r_ref_s = r_ref.copy()
            r_ref_s[:, 0] -= dx0
            r_q_s = r_q.copy()
            r_q_s[:, 0] -= dx0
            sc = _sym_cost(r_ref_s, r_q_s)
            if sc < best[0]:
                best = (sc, float(dy), float(dr), float(dx0))

    _, by, br, bdx = best
    # Fine polish: +-0.6 deg yaw/roll + +-15mm dx
    for dy in np.linspace(by - 0.6, by + 0.6, 7):
        for dr in np.linspace(br - 0.6, br + 0.6, 7):
            rm = np.asarray(Euler((0.0, math.radians(float(dy)), math.radians(float(dr))), "XYZ").to_matrix(), dtype=np.float32)
            r_ref = ref @ rm.T
            r_q = q @ rm.T
            dx_c = 0.5 * (float(np.quantile(r_ref[:, 0], 0.06)) + float(np.quantile(r_ref[:, 0], 0.94)))
            dx_c = max(-0.10, min(0.10, dx_c))
            for ddx in (-0.012, 0.0, 0.012):
                dx = dx_c + ddx
                r_ref_s = r_ref.copy()
                r_ref_s[:, 0] -= dx
                r_q_s = r_q.copy()
                r_q_s[:, 0] -= dx
                sc = _sym_cost(r_ref_s, r_q_s)
                if sc < best[0]:
                    best = (sc, float(dy), float(dr), float(dx))

    _, fy, fr, fdx = best
    if abs(fy) > 0.05 or abs(fr) > 0.05 or abs(fdx) > 0.0015:
        rm_pose = np.asarray(Euler((0.0, math.radians(fy), math.radians(fr)), "XYZ").to_matrix(), dtype=np.float32)
        fitted_tj[:] = fitted_tj @ rm_pose.T
        fitted_tj[:, 0] -= fdx
        fit_params["pose_rot_mat"] = rm_pose
        fit_params["dx_sym"] = float(fit_params.get("dx_sym", 0.0)) - fdx
        print(f"  [pose-sym] yaw={fy:+.2f}d roll={fr:+.2f}d dx={fdx*1000:+.1f}mm", flush=True)
    return fy, fr, fdx


def auto_orient_and_fit(
    verts_tj,
    views_dir: Path,
    target_dims_m: tuple[float, float, float],
    height_override: float | None = None,
    return_score: bool = False,
    return_fit: bool = False,
    lock_roll: bool = False,
):
    """Find best horizontal yaw (+ fine pitch/roll) matching 6-view silhouettes, then scale to specs."""
    target_L, target_W, target_H = float(target_dims_m[0]), float(target_dims_m[1]), float(target_dims_m[2])
    eff_H = float(height_override) if height_override is not None else target_H
    m_left = _view_mask_64(views_dir / "left.png", 64)
    m_front = _view_mask_64(views_dir / "front.png", 64)
    m_top = _view_mask_64(views_dir / "top.png", 64)

    step = max(1, len(verts_tj) // 4500)
    sub = verts_tj[::step]

    def _score_rot(pts, yaw_deg: float, pitch_deg: float = 0.0, roll_deg: float = 0.0) -> float:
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

        def _iou(mask_ref, u, v) -> float:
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
        return s_iou - 0.35 * (lh_err + wh_err) - 0.010 * abs(pitch_deg)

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
    if not lock_roll:
        base_roll_zero = _score_rot(sub, by, bp, 0.0)
        best_score = base_roll_zero
        best_angles = (by, bp, 0.0)
        for dr in np.linspace(-1.5, 1.5, 7):
            if abs(float(dr)) < 1e-4:
                continue
            sc = _score_rot(sub, by, bp, float(dr))
            if sc > base_roll_zero + 0.025 and sc > best_score:
                best_score = sc
                best_angles = (by, bp, float(dr))

    rm = np.asarray(Euler((math.radians(best_angles[1]), math.radians(best_angles[0]), math.radians(best_angles[2])), "XYZ").to_matrix(), dtype=np.float32)
    rot_verts = verts_tj @ rm.T
    lo = rot_verts.min(axis=0)
    hi = rot_verts.max(axis=0)
    sp = np.maximum(hi - lo, 1e-5)

    ctr_xz = np.array([(lo[0] + hi[0]) * 0.5, lo[1], (lo[2] + hi[2]) * 0.5], dtype=np.float32)
    scale_vec = np.array([target_W / sp[0], eff_H / sp[1], target_L / sp[2]], dtype=np.float32)
    fit_params = {"rm": rm, "ctr_xz": ctr_xz, "scale_vec": scale_vec}
    fitted = apply_fit_transform(verts_tj, fit_params)

    print(
        f"  [orient] best=(yaw={best_angles[0]:.1f} pitch={best_angles[1]:.1f} roll={best_angles[2]:.1f}) "
        f"score={best_score:.3f} fitted_dims={tuple(round(float(x),3) for x in (fitted.max(0)-fitted.min(0)))}",
        flush=True,
    )
    if return_fit:
        return fitted, float(best_score), fit_params
    if return_score:
        return fitted, float(best_score)
    return fitted


def _unbend_midline_bmesh(bm, vehicle_kind: str, L_m: float, W_m: float, H_m: float) -> None:
    """Remove smooth lateral Z-axis S-bends so grilles, emblems, and roofs center strictly on X=0."""
    pts_tj = np.array([tuple(C_B2T @ v.co) for v in bm.verts], dtype=np.float32)
    if len(pts_tj) < 80:
        return
    if vehicle_kind == "2w":
        core_m = pts_tj[:, 1] >= 0.46 * H_m
    elif vehicle_kind in ("truck", "3w"):
        core_m = pts_tj[:, 1] >= 0.44 * H_m
    else:
        core_m = (pts_tj[:, 1] >= 0.22 * H_m) & (pts_tj[:, 1] <= 0.88 * H_m)
    core = pts_tj[core_m]
    if len(core) < 40:
        return
    z_lo, z_hi = float(core[:, 2].min()), float(core[:, 2].max())
    z_span = max(0.3, z_hi - z_lo)
    n_bins = 15
    z_centers = np.linspace(z_lo + 0.04 * z_span, z_hi - 0.04 * z_span, n_bins)
    half_win = max(0.08 * L_m, z_span / (n_bins * 0.7))
    cx_raw = np.zeros(n_bins, dtype=np.float64)
    valid = np.zeros(n_bins, dtype=bool)
    min_w = 0.16 * W_m if vehicle_kind != "2w" else 0.08
    for bi, zc in enumerate(z_centers):
        sl = core[np.abs(core[:, 2] - zc) <= half_win]
        if len(sl) >= 24:
            xlo, xhi = float(np.quantile(sl[:, 0], 0.05)), float(np.quantile(sl[:, 0], 0.95))
            if (xhi - xlo) >= min_w:
                cx_raw[bi] = 0.5 * (xlo + xhi)
                valid[bi] = True
    if int(valid.sum()) < 3:
        return
    cx_vals = np.interp(z_centers, z_centers[valid], cx_raw[valid])
    max_shift = min(0.085, 0.07 * W_m)
    cx_vals = np.clip(cx_vals, -max_shift, max_shift)
    for _ in range(3):
        nxt = cx_vals.copy()
        nxt[1:-1] = 0.25 * cx_vals[:-2] + 0.50 * cx_vals[1:-1] + 0.25 * cx_vals[2:]
        nxt[0] = 0.70 * cx_vals[0] + 0.30 * cx_vals[1]
        nxt[-1] = 0.70 * cx_vals[-1] + 0.30 * cx_vals[-2]
        cx_vals = nxt
    if float(np.max(np.abs(cx_vals))) < 0.002:
        return
    shifts = np.interp(pts_tj[:, 2], z_centers, cx_vals)
    for v, sh in zip(bm.verts, shifts.tolist()):
        v.co.x -= float(sh)


def _detect_asymmetric_faces(bm, vehicle_kind: str, L_m: float, W_m: float, H_m: float) -> set[int]:
    """Identify genuine asymmetric attachments (2W muffler/CVT/chain-guard, truck underframe tanks)."""
    bm.faces.ensure_lookup_table()
    if vehicle_kind in ("car", "bus") or len(bm.faces) < 40:
        return set()

    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    vecs_tj = [C_B2T @ v.co for v in bm.verts]
    bm.verts.index_update()
    tris_tj = [tuple(v.index for v in f.verts) for f in bm.faces if len(f.verts) >= 3]
    if not tris_tj:
        return set()
    # Triangulate fan for BVHTree if any quad exists
    tri_only = []
    for f_vs in tris_tj:
        if len(f_vs) == 3:
            tri_only.append(f_vs)
        else:
            for k in range(1, len(f_vs) - 1):
                tri_only.append((f_vs[0], f_vs[k], f_vs[k + 1]))
    bvh = BVHTree.FromPolygons(vecs_tj, tri_only, all_triangles=True)

    asym_ids: set[int] = set()
    bm.faces.index_update()
    bm.faces.ensure_lookup_table()
    if vehicle_kind == "2w":
        x_min = 0.065 if W_m < 0.65 else 0.095
        y_max = 0.38 * H_m
        z_max = -0.05 * L_m
        d_thresh = 0.028 if W_m < 0.65 else 0.032
        collar_x = 0.058 if W_m < 0.65 else 0.082
        collar_y = 0.40 * H_m
        collar_z = -0.02 * L_m
        max_frac = 0.18
    elif vehicle_kind == "truck":
        x_min = 0.28 * W_m
        y_max = min(0.28 * H_m, 0.92)
        z_max = 0.18 * L_m
        z_min = -0.22 * L_m
        d_thresh = 0.055
        collar_x = 0.24 * W_m
        collar_y = min(0.30 * H_m, 0.96)
        collar_z = 0.22 * L_m
        max_frac = 0.12
    else:  # 3w
        x_min = 0.12
        y_max = 0.32 * H_m
        z_max = 0.10 * L_m
        z_min = -0.46 * L_m
        d_thresh = 0.040
        collar_x = 0.10
        collar_y = 0.34 * H_m
        collar_z = 0.14 * L_m
        max_frac = 0.15

    for f in bm.faces:
        c = C_B2T @ f.calc_center_median()
        if abs(c.x) <= x_min or c.y >= y_max or c.z >= z_max:
            continue
        if vehicle_kind != "2w" and c.z <= z_min:
            continue
        mir_c = Vector((-c.x, c.y, c.z))
        _, _, _, dist = bvh.find_nearest(mir_c, 1.5)
        if dist is None or dist > d_thresh:
            asym_ids.add(f.index)

    if not asym_ids:
        return set()
    # Grow 1 ring strictly within the lateral asymmetric zone so mounting collars stay intact
    grown = set(asym_ids)
    for fi in asym_ids:
        f = bm.faces[fi]
        for e in f.edges:
            for nf in e.link_faces:
                if nf.index in grown:
                    continue
                nc = C_B2T @ nf.calc_center_median()
                if abs(nc.x) > collar_x and nc.y < collar_y and nc.z < collar_z:
                    if vehicle_kind != "truck" or nc.z > -0.25 * L_m:
                        grown.add(nf.index)
    # Never treat a large portion of the hull as asymmetric
    if len(grown) > int(max_frac * len(bm.faces)):
        return set()
    return grown


def taubin_smooth_bmesh(
    bm,
    *,
    iters: int = 7,
    lam: float = 0.50,
    mu: float = -0.53,
    feature_deg: float = 22.0,
    lock_x0: bool = True,
) -> None:
    """Fast vectorized volume-preserving, feature-aware Taubin smoothing that erases clay bumps while keeping creases crisp."""
    n_v = len(bm.verts)
    if iters <= 0 or n_v < 12 or len(bm.edges) == 0:
        return
    bm.normal_update()
    feat_rad = math.radians(feature_deg)
    bm.edges.index_update()
    bm.edges.ensure_lookup_table()
    bm.verts.index_update()
    bm.verts.ensure_lookup_table()

    reg_u = []
    reg_v = []
    feat_u = []
    feat_v = []
    feat_deg_cnt = np.zeros(n_v, dtype=np.int32)
    for e in bm.edges:
        i0, i1 = e.verts[0].index, e.verts[1].index
        is_f = len(e.link_faces) != 2 or e.calc_face_angle(0.0) >= feat_rad
        if is_f:
            feat_u.extend((i0, i1))
            feat_v.extend((i1, i0))
            feat_deg_cnt[i0] += 1
            feat_deg_cnt[i1] += 1
        else:
            reg_u.extend((i0, i1))
            reg_v.extend((i1, i0))

    ru = np.asarray(reg_u, dtype=np.int32)
    rv = np.asarray(reg_v, dtype=np.int32)
    fu = np.asarray(feat_u, dtype=np.int32)
    fv = np.asarray(feat_v, dtype=np.int32)

    reg_deg = np.bincount(ru, minlength=n_v).astype(np.float64) if len(ru) else np.zeros(n_v, dtype=np.float64)
    has_reg = (feat_deg_cnt == 0) & (reg_deg > 0)
    f_ridge = feat_deg_cnt >= 2
    f_corner = feat_deg_cnt == 1
    f_cnt = np.maximum(feat_deg_cnt, 1).astype(np.float64)[:, None]
    r_cnt = np.maximum(reg_deg, 1.0)[:, None]

    is_x0 = np.array([lock_x0 and abs(v.co.x) <= 1.5e-4 for v in bm.verts], dtype=bool)
    coords = np.array([[v.co.x, v.co.y, v.co.z] for v in bm.verts], dtype=np.float64)

    for _ in range(iters):
        for step_w in (lam, mu):
            disp = np.zeros_like(coords)
            if len(ru) and np.any(has_reg):
                r_sum = np.zeros_like(coords)
                np.add.at(r_sum, ru, coords[rv])
                r_avg = r_sum / r_cnt
                disp[has_reg] = step_w * (r_avg[has_reg] - coords[has_reg])
            if len(fu):
                f_sum = np.zeros_like(coords)
                np.add.at(f_sum, fu, coords[fv])
                f_avg = f_sum / f_cnt
                if np.any(f_ridge):
                    disp[f_ridge] = (step_w * 0.45) * (f_avg[f_ridge] - coords[f_ridge])
                if np.any(f_corner):
                    disp[f_corner] = (step_w * 0.20) * (f_avg[f_corner] - coords[f_corner])
            coords = coords + disp
            if np.any(is_x0):
                coords[is_x0, 0] = 0.0

    for vi, v in enumerate(bm.verts):
        v.co.x = 0.0 if is_x0[vi] else float(coords[vi, 0])
        v.co.y = float(coords[vi, 1])
        v.co.z = float(coords[vi, 2])
    bm.normal_update()


def sharpen_creases_bmesh(bm, crease_deg: float = 28.0) -> None:
    """Apply smooth shading across panels while splitting corner normals on crisp automotive creases."""
    bm.normal_update()
    lim = math.radians(crease_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= lim:
            e.smooth = False
        else:
            e.smooth = True
    bm.normal_update()


def _mirror_weld_x0(bm, snap_tol: float = 2.5e-4) -> None:
    """Slice bm at X=0 keeping x>=0, mirror +X to -X, weld seam verts, and recalculate normals."""
    for v in bm.verts:
        if abs(v.co.x) <= max(snap_tol, 1.5e-3):
            v.co.x = 0.0
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    if geom:
        bmesh.ops.bisect_plane(
            bm,
            geom=geom,
            plane_co=Vector((0.0, 0.0, 0.0)),
            plane_no=Vector((1.0, 0.0, 0.0)),
            clear_inner=True,
            dist=2e-4,
        )
    for v in bm.verts:
        if abs(v.co.x) <= snap_tol:
            v.co.x = 0.0
    orig_verts = list(bm.verts)
    orig_faces = list(bm.faces)
    mir_map: dict[object, object] = {}
    seam_verts = []
    for v in orig_verts:
        if abs(v.co.x) <= snap_tol:
            seam_verts.append(v)
        nv = bm.verts.new((-v.co.x, v.co.y, v.co.z))
        mir_map[v] = nv
        if abs(v.co.x) <= snap_tol:
            seam_verts.append(nv)
    for f in orig_faces:
        vs = [mir_map[v] for v in reversed(f.verts)]
        if len(set(vs)) >= 3:
            try:
                bm.faces.new(vs)
            except ValueError:
                pass
    if seam_verts:
        bmesh.ops.remove_doubles(bm, verts=seam_verts, dist=max(snap_tol * 1.4, 3e-4))
    bmesh.ops.dissolve_degenerate(bm, dist=2e-4, edges=bm.edges)
    # Never run recalc_face_normals on open cutout shells (it can flip cabs/canopies inside-out)
    bm.normal_update()


def _symmetrize_and_smooth_bmesh(
    bm,
    vehicle_kind: str,
    dims_m: tuple[float, float, float],
    target_tris: int,
    *,
    taubin_iters: int = 7,
    crease_deg: float = 28.0,
) -> tuple[object, object | None, list[Vector]]:
    """Unbend Z-axis S-curve, average L/R warp, mirror/weld symmetric shell to X=0, and return bm_asym."""
    L_m, W_m, H_m = [float(x) for x in dims_m]
    _unbend_midline_bmesh(bm, vehicle_kind, L_m, W_m, H_m)
    asym_ids = _detect_asymmetric_faces(bm, vehicle_kind, L_m, W_m, H_m)

    bm.faces.index_update()
    bm.verts.index_update()
    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    sym_verts: set[int] = set()
    asym_verts: set[int] = set()
    for f in bm.faces:
        tgt = asym_verts if f.index in asym_ids else sym_verts
        for v in f.verts:
            tgt.add(v.index)
    boundary_vert_ids = sym_verts & asym_verts

    # 2 damped L/R midpoint-morph passes on sym_faces before cutting at X=0 (prevents split/double emblems)
    sym_tris = []
    for f in bm.faces:
        if f.index in asym_ids or len(f.verts) < 3:
            continue
        vis = [v.index for v in f.verts]
        for k in range(1, len(vis) - 1):
            sym_tris.append((vis[0], vis[k], vis[k + 1]))

    if sym_tris:
        b2t3 = C_B2T.to_3x3()
        max_match_d = max(0.18, 0.22 * W_m)
        for damp in (0.65, 1.0):
            bm.normal_update()
            vecs_tj = [C_B2T @ v.co for v in bm.verts]
            sym_bvh = BVHTree.FromPolygons(vecs_tj, sym_tris, all_triangles=True)
            deltas: dict[int, Vector] = {}
            for vi in sym_verts:
                v = bm.verts[vi]
                pt_tj = vecs_tj[vi]
                n_tj = b2t3 @ v.normal
                if n_tj.length > 1e-6:
                    n_tj.normalize()
                mir_tj = Vector((-pt_tj.x, pt_tj.y, pt_tj.z))
                loc, n_hit, _, dist = sym_bvh.find_nearest(mir_tj, max_match_d)
                if loc is None or dist > max_match_d * 0.85:
                    continue
                n_mir = Vector((-n_hit.x, n_hit.y, n_hit.z))
                if n_tj.length > 1e-6 and n_mir.length > 1e-6 and n_tj.dot(n_mir) < 0.25:
                    continue
                tgt_tj = 0.5 * (pt_tj + Vector((-loc.x, loc.y, loc.z)))
                if abs(pt_tj.x) < 0.004:
                    tgt_tj.x = 0.0
                elif pt_tj.x * tgt_tj.x <= 0.0:
                    tgt_tj.x = math.copysign(0.002, pt_tj.x)
                deltas[vi] = damp * (C_T2B @ tgt_tj - v.co)
            for vi, d in deltas.items():
                bm.verts[vi].co += d
            # Smoothly propagate boundary delta into attached asymmetric exhaust/tanks so roots never tear
            if boundary_vert_ids and deltas:
                ring_d: dict[int, Vector] = {vi: deltas[vi] for vi in boundary_vert_ids if vi in deltas}
                visited_a = set(ring_d)
                cur_ring = list(ring_d)
                for weight in (0.55, 0.25, 0.10):
                    nxt_ring = []
                    for vi in cur_ring:
                        base_d = ring_d[vi]
                        for e in bm.verts[vi].link_edges:
                            ov = e.other_vert(bm.verts[vi]).index
                            if ov in asym_verts and ov not in visited_a:
                                visited_a.add(ov)
                                bm.verts[ov].co += base_d * weight
                                ring_d[ov] = base_d
                                nxt_ring.append(ov)
                    cur_ring = nxt_ring

    # Extract asymmetric faces into separate bmesh + record seam boundary positions before bisect/mirror
    bm_asym = None
    seam_pts_bl: list[Vector] = []
    if asym_ids:
        bm_asym = bmesh.new()
        av_map: dict[int, object] = {}
        for f in bm.faces:
            if f.index not in asym_ids:
                continue
            new_vs = []
            for v in f.verts:
                if v.index not in av_map:
                    nv = bm_asym.verts.new(v.co)
                    av_map[v.index] = nv
                    if v.index in boundary_vert_ids:
                        seam_pts_bl.append(v.co.copy())
                new_vs.append(av_map[v.index])
            if len(set(new_vs)) >= 3:
                try:
                    bm_asym.faces.new(new_vs)
                except ValueError:
                    pass
        del_asym = [f for f in bm.faces if f.index in asym_ids]
        bmesh.ops.delete(bm, geom=del_asym, context="FACES")
        orphan_v = [v for v in bm.verts if not v.link_faces]
        if orphan_v:
            bmesh.ops.delete(bm, geom=orphan_v, context="VERTS")

    _mirror_weld_x0(bm, snap_tol=2.5e-4)
    # Light pre-decimate Taubin stabilizes surface before collapse; full panel smoothing runs post-decimate
    taubin_smooth_bmesh(bm, iters=2, lam=0.35, mu=-0.37, feature_deg=22.0, lock_x0=True)

    if bm_asym is not None and len(bm_asym.faces) > 0:
        bm_asym.normal_update()
        taubin_smooth_bmesh(bm_asym, iters=2, lam=0.35, mu=-0.37, feature_deg=24.0, lock_x0=False)

    return bm, bm_asym, seam_pts_bl


def _merge_asym_back(bm, bm_asym, seam_pts_bl: list[Vector]) -> None:
    """Stitch genuine non-overlapping asymmetric attachments onto smoothed symmetric shell."""
    if bm_asym is None or len(bm_asym.faces) == 0:
        return
    # Prune any bm_asym faces that lie flush on top of the final symmetric shell (prevents Z-fighting patches)
    bm.verts.index_update()
    bm.verts.ensure_lookup_table()
    sym_vecs = [v.co for v in bm.verts]
    sym_tris = []
    for f in bm.faces:
        vis = [v.index for v in f.verts]
        for k in range(1, len(vis) - 1):
            sym_tris.append((vis[0], vis[k], vis[k + 1]))
    if sym_tris:
        sym_bvh = BVHTree.FromPolygons(sym_vecs, sym_tris, all_triangles=True)
        overlap_f = []
        for af in bm_asym.faces:
            c = af.calc_center_median()
            if any((c - sp).length < 0.020 for sp in seam_pts_bl):
                continue
            _, _, _, cd = sym_bvh.find_nearest(c, 0.03)
            if cd is not None and cd < 0.015:
                vds = [sym_bvh.find_nearest(v.co, 0.03)[3] for v in af.verts]
                if all(d is not None and d < 0.016 for d in vds):
                    overlap_f.append(af)
        if overlap_f:
            bmesh.ops.delete(bm_asym, geom=overlap_f, context="FACES")
            orphan_a = [v for v in bm_asym.verts if not v.link_faces]
            if orphan_a:
                bmesh.ops.delete(bm_asym, geom=orphan_a, context="VERTS")
        if len(bm_asym.faces) == 0:
            bm_asym.free()
            return

    sym_coords = [v.co for v in bm.verts]
    bm_v_map: dict[object, object] = {}
    weld_verts = []
    for av in bm_asym.verts:
        pos = av.co.copy()
        is_seam = any((pos - sp).length < 1e-4 for sp in seam_pts_bl)
        if is_seam and sym_coords:
            best_v = min(sym_coords, key=lambda p: (p - pos).length_squared)
            if (best_v - pos).length < 0.025:
                pos = best_v.copy()
        nv = bm.verts.new(pos)
        bm_v_map[av] = nv
        if is_seam:
            weld_verts.append(nv)
    for af in bm_asym.faces:
        vs = [bm_v_map[v] for v in af.verts]
        if len(set(vs)) >= 3:
            try:
                bm.faces.new(vs)
            except ValueError:
                pass
    bm_asym.free()
    if weld_verts:
        w_coords = [v.co for v in weld_verts]
        near_sym = [
            v for v in bm.verts
            if v not in weld_verts and any((v.co - wc).length < 5e-4 for wc in w_coords)
        ]
        if near_sym:
            bmesh.ops.remove_doubles(bm, verts=weld_verts + near_sym, dist=5e-4)


def clean_smooth_decimate(
    obj,
    del_mask_fn,
    target_tris: int,
    smooth_iters: int = 2,
    smooth_factor: float = 0.35,
    bisect_planes=None,
    *,
    sym_kind: str | None = None,
    dims_m: tuple[float, float, float] | None = None,
    taubin_iters: int = 7,
    crease_deg: float = 28.0,
) -> None:
    """Strip unwanted polygons, enforce X=0 symmetry & feature-preserving Taubin smoothing, decimate, and sharpen creases."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    to_del = [f for f in bm.faces if del_mask_fn([C_B2T @ v.co for v in f.verts])]
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")

    # Purge tiny severed floating shards left behind after wheel/fork/base-plate stripping
    bm.faces.ensure_lookup_table()
    tot_f = len(bm.faces)
    if tot_f > 200:
        from collections import deque

        seen = [False] * tot_f
        for idx, f in enumerate(bm.faces):
            f.index = idx
        comps = []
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
        min_keep = max(24, int(0.015 * tot_f))
        drop_shards = [f for c in comps if len(c) < min_keep for f in c]
        if drop_shards and len(drop_shards) < tot_f:
            bmesh.ops.delete(bm, geom=drop_shards, context="FACES")

    bm_asym = None
    seam_pts_bl: list[Vector] = []
    if sym_kind is not None and dims_m is not None and len(bm.faces) >= 40:
        bm, bm_asym, seam_pts_bl = _symmetrize_and_smooth_bmesh(
            bm, sym_kind, dims_m, target_tris, taubin_iters=taubin_iters, crease_deg=crease_deg
        )
    else:
        for _ in range(smooth_iters):
            bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=smooth_factor, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me)
    bm.free()

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    asym_f_cnt = len(bm_asym.faces) if bm_asym is not None else 0
    sym_target = max(200, target_tris - asym_f_cnt)
    if len(me.polygons) > sym_target:
        dec = obj.modifiers.new("Dec", "DECIMATE")
        dec.ratio = float(sym_target) / max(1, len(me.polygons))
        dec.use_collapse_triangulate = True
        if sym_kind is not None:
            dec.use_symmetry = True
            dec.symmetry_axis = "X"
        bpy.ops.object.modifier_apply(modifier=dec.name)

    bm = bmesh.new()
    bm.from_mesh(me)
    if sym_kind is not None:
        # Enforce exact X=0 symmetry AFTER Decimate, then run feature-preserving Taubin smoothing on clean low-poly mesh
        _mirror_weld_x0(bm, snap_tol=3e-4)
        is_thin_bike = (sym_kind == "2w") and (dims_m is not None and float(dims_m[1]) < 0.65)
        t_iters = min(3, taubin_iters) if is_thin_bike else max(5, taubin_iters)
        t_lam = 0.36 if is_thin_bike else 0.52
        t_mu = -0.38 if is_thin_bike else -0.54
        taubin_smooth_bmesh(bm, iters=t_iters, lam=t_lam, mu=t_mu, feature_deg=22.0, lock_x0=True)
        # Re-lock exact X=0 mirror identity after floating-point Taubin passes
        _mirror_weld_x0(bm, snap_tol=3e-4)
    if bm_asym is not None:
        _merge_asym_back(bm, bm_asym, seam_pts_bl)
    if bisect_planes:
        for pt_tj, no_tj in bisect_planes:
            pt_bl = C_T2B @ pt_tj
            no_bl = (C_T2B.to_3x3() @ no_tj).normalized()
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=pt_bl, plane_no=no_bl, dist=1e-4)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    if sym_kind is not None:
        sharpen_creases_bmesh(bm, crease_deg=crease_deg)
    else:
        for f in bm.faces:
            f.smooth = True
        bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.update()


def _sample_paintpbr_maps(
    verts_unique,
    normals_unique,
    corner_uvs,
    tris_unique,
    paintpbr_info: dict,
    fit_params: dict,
    albedo_size: int,
    bake_order=None,
):
    """Transfer PaintPBR (Albedo, Metallic, Roughness) onto our 6-panel UV atlas via C++ BVHTree."""
    pb_mesh = paintpbr_info.get("mesh")
    alb_p = paintpbr_info.get("albedo")
    if not pb_mesh or not pb_mesh.exists() or not alb_p or not alb_p.exists():
        return None

    pb_obj = load_raw_mesh(pb_mesh)
    try:
        me = pb_obj.data
        if not me.uv_layers or len(me.polygons) == 0:
            return None
        if any(len(p.loop_indices) != 3 for p in me.polygons):
            bm = bmesh.new()
            bm.from_mesh(me)
            bmesh.ops.triangulate(bm, faces=bm.faces)
            bm.to_mesh(me)
            bm.free()
            me.update()
        if not me.uv_layers or len(me.polygons) == 0:
            return None
        uv_layer = me.uv_layers.active.data

        raw_pts = np.array([tuple(C_B2T @ v.co) for v in me.vertices], dtype=np.float32)
        pb_pts_fit = apply_fit_transform(raw_pts, fit_params)
        pb_vecs = [Vector(p.tolist()) for p in pb_pts_fit]
        pb_tris = []
        pb_uvs = []
        for p in me.polygons:
            if len(p.loop_indices) != 3:
                continue
            li0, li1, li2 = p.loop_indices
            pb_tris.append((me.loops[li0].vertex_index, me.loops[li1].vertex_index, me.loops[li2].vertex_index))
            # PaintPBR writes V top-down into the GLB, so Blender's V is already the image row (no 1 - v)
            pb_uvs.append((
                Vector((float(uv_layer[li0].uv[0]), float(uv_layer[li0].uv[1]), 0.0)),
                Vector((float(uv_layer[li1].uv[0]), float(uv_layer[li1].uv[1]), 0.0)),
                Vector((float(uv_layer[li2].uv[0]), float(uv_layer[li2].uv[1]), 0.0)),
            ))
        if not pb_tris:
            return None
        bvh = BVHTree.FromPolygons(pb_vecs, pb_tris, all_triangles=True)
    finally:
        bpy.data.objects.remove(pb_obj, do_unlink=True)

    pb_alb = p6.load_rgba(alb_p)[:, :, :3]
    met_p = paintpbr_info.get("metallic")
    rgh_p = paintpbr_info.get("roughness")
    pb_met = p6.load_rgba(met_p)[:, :, 0] if (met_p and met_p.exists()) else None
    pb_rgh = p6.load_rgba(rgh_p)[:, :, 0] if (rgh_p and rgh_p.exists()) else None

    # Rasterize 6-panel target at 1024 for fast BVH lookup (~0.4s), then upsample cleanly to albedo_size
    bake_res = min(1024, albedo_size)
    v_flat = verts_unique[tris_unique].reshape(-1, 3)
    n_flat = normals_unique[tris_unique].reshape(-1, 3) if len(normals_unique) == len(verts_unique) else normals_unique
    uv_flat = corner_uvs.reshape(-1, 2)
    t_flat = np.arange(len(tris_unique) * 3, dtype=np.int32).reshape(-1, 3)
    if bake_order is not None:
        t_flat = t_flat[bake_order]
    P, _, cov, _, _, _ = p6._rasterize_uv_atlas(v_flat, n_flat, uv_flat, t_flat, bake_res)
    ys, xs = np.where(cov)
    if len(ys) == 0:
        return None

    su = np.zeros(len(ys), dtype=np.float32)
    sv = np.zeros(len(ys), dtype=np.float32)
    hit_ok = np.zeros(len(ys), dtype=bool)
    max_d = 0.14
    for idx, pt in enumerate(P[ys, xs]):
        loc, _, fi, dist = bvh.find_nearest(Vector((float(pt[0]), float(pt[1]), float(pt[2]))), max_d)
        if fi is None:
            continue
        t0, t1, t2 = pb_tris[fi]
        u0, u1, u2 = pb_uvs[fi]
        uv_q = barycentric_transform(loc, pb_vecs[t0], pb_vecs[t1], pb_vecs[t2], u0, u1, u2)
        su[idx] = uv_q.x
        sv[idx] = uv_q.y
        hit_ok[idx] = True

    out_alb = np.zeros((bake_res, bake_res, 3), dtype=np.float32)
    out_val = np.zeros((bake_res, bake_res), dtype=bool)
    ok_idx = np.where(hit_ok)[0]
    if len(ok_idx) == 0:
        return None

    y_ok, x_ok = ys[ok_idx], xs[ok_idx]
    out_alb[y_ok, x_ok] = p6._bilinear_sample(pb_alb, np.mod(su[ok_idx], 1.0), np.mod(sv[ok_idx], 1.0))
    out_val[y_ok, x_ok] = True

    res_out = {"albedo": out_alb, "valid": out_val}
    if pb_met is not None:
        out_m = np.zeros((bake_res, bake_res), dtype=np.float32)
        out_m[y_ok, x_ok] = p6._bilinear_sample(pb_met, np.mod(su[ok_idx], 1.0), np.mod(sv[ok_idx], 1.0))
        res_out["metallic"] = out_m
    if pb_rgh is not None:
        out_r = np.full((bake_res, bake_res), 0.5, dtype=np.float32)
        out_r[y_ok, x_ok] = p6._bilinear_sample(pb_rgh, np.mod(su[ok_idx], 1.0), np.mod(sv[ok_idx], 1.0))
        res_out["roughness"] = out_r

    if bake_res != albedo_size:
        scale = albedo_size // bake_res
        res_out["albedo"] = np.repeat(np.repeat(res_out["albedo"], scale, axis=0), scale, axis=1)
        res_out["valid"] = np.repeat(np.repeat(res_out["valid"], scale, axis=0), scale, axis=1)
        if "metallic" in res_out:
            res_out["metallic"] = np.repeat(np.repeat(res_out["metallic"], scale, axis=0), scale, axis=1)
        if "roughness" in res_out:
            res_out["roughness"] = np.repeat(np.repeat(res_out["roughness"], scale, axis=0), scale, axis=1)
    return res_out


def extract_6panel_and_project(
    obj,
    vid: str,
    views_dir: Path,
    body_hex: str,
    finish: str = "solid",
    albedo_size: int = 2048,
    map_size: int = 2048,
    proj_lo=None,
    proj_hi=None,
    paintpbr_info: dict | None = None,
    fit_params: dict | None = None,
    debug_sub: str | None = None,
    livery: str | None = None,
):
    """Extract Three.js geometry, compute contiguous 6-panel UVs, blend PaintPBR, and bake PBR WebP maps."""
    me = obj.data
    verts_unique = np.array([tuple(C_B2T @ v.co) for v in me.vertices], dtype=np.float32)
    raw_tris = [
        [me.loops[li].vertex_index for li in p.loop_indices]
        for p in me.polygons
        if len(p.loop_indices) == 3
    ]
    # Drop degenerate zero-area sliver triangles and replace zero vertex normals with geometric face normals
    tri_polys = []
    tris_list = []
    for p, tri_idx in zip([p for p in me.polygons if len(p.loop_indices) == 3], raw_tris):
        p0, p1, p2 = verts_unique[tri_idx[0]], verts_unique[tri_idx[1]], verts_unique[tri_idx[2]]
        if float(np.linalg.norm(np.cross(p1 - p0, p2 - p0))) > 1e-9:
            tri_polys.append(p)
            tris_list.append(tri_idx)
    tris_unique = np.array(tris_list, dtype=np.int32)

    corner_uvs, zbufs, bake_order = p6.assign_6panel_uvs(verts_unique, tris_unique, lo=proj_lo, hi=proj_hi)

    has_cn = hasattr(me, "corner_normals")
    mat_n = C_B2T.to_3x3()
    verts_c = []
    nrms_c = []
    uvs_c = []
    tris_c = []
    poly_wv = []

    for fi, p in enumerate(tri_polys):
        i0 = len(verts_c)
        pv_list = [C_B2T @ me.vertices[me.loops[li].vertex_index].co for li in p.loop_indices]
        fn = (pv_list[1] - pv_list[0]).cross(pv_list[2] - pv_list[0])
        if fn.length > 1e-8:
            fn.normalize()
        else:
            fn = Vector((0.0, 1.0, 0.0))
        for ci, li in enumerate(p.loop_indices):
            vi = me.loops[li].vertex_index
            pt = pv_list[ci]
            src_n = me.corner_normals[li].vector if has_cn else me.vertices[vi].normal
            nv = mat_n @ src_n
            nv = nv.normalized() if nv.length > 1e-6 else fn
            uv = corner_uvs[fi, ci]
            verts_c.append((float(pt.x), float(pt.y), float(pt.z)))
            nrms_c.append((float(nv.x), float(nv.y), float(nv.z)))
            uvs_c.append((float(uv[0]), float(uv[1])))
        tris_c.append((i0, i0 + 1, i0 + 2))
        poly_wv.append(pv_list)

    pb_maps = None
    if paintpbr_info and fit_params is not None:
        pb_maps = _sample_paintpbr_maps(
            verts_unique,
            np.asarray(nrms_c, dtype=np.float32),
            corner_uvs,
            tris_unique,
            paintpbr_info,
            fit_params,
            albedo_size,
            bake_order,
        )
        if pb_maps is not None:
            print(f"  [{vid}] PaintPBR hybrid baked ({int(pb_maps['valid'].mean()*100)}% texel match)", flush=True)

    dbg_dir = (MAPS_DIR / debug_sub) if debug_sub else (MAPS_DIR / vid)
    maps = p6.project_vehicle_6view(
        np.asarray(verts_c, dtype=np.float32),
        np.asarray(nrms_c, dtype=np.float32),
        np.asarray(uvs_c, dtype=np.float32),
        np.asarray(tris_c, dtype=np.int32)[bake_order],
        views_dir,
        zbufs=zbufs,
        albedo_size=albedo_size,
        map_size=map_size,
        body_hex=body_hex,
        finish=finish,
        paintpbr_maps=pb_maps,
        debug_dir=dbg_dir,
        proj_lo=proj_lo,
        proj_hi=proj_hi,
        open_top=vid in ("car_porsche_boxster", "car_bmw_z4"),
        race_livery=vid in ("honda_nsr", "moto_kawasaki_versys"),
        livery=livery,
        is_bicycle=vid.startswith(("bike_", "ebike_")),
    )
    return verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps


def subset_raw_part(
    name: str,
    poly_indices: list[int],
    verts_c,
    nrms_c,
    uvs_c,
    tris_c,
    mat_spec,
    vert_rgba: tuple[float, float, float, float] = (1.0, 1.0, 1.0, 0.0),
):
    from vehicles.core import RawPbrPart

    v_out = []
    loops_out = []
    tris_out = []
    vmap = {}

    for pi in poly_indices:
        tri = tris_c[pi]
        new_corners = []
        for ci in tri:
            pc = verts_c[ci]
            p = (float(pc[0]), float(pc[1]), float(pc[2]))
            nc = nrms_c[ci]
            n = (float(nc[0]), float(nc[1]), float(nc[2]))
            uc = uvs_c[ci]
            u = (float(uc[0]), float(uc[1]))
            key = (round(p[0], 5), round(p[1], 5), round(p[2], 5))
            if key not in vmap:
                vmap[key] = len(v_out)
                v_out.append(p)
            vi_new = vmap[key]
            l_idx = len(loops_out)
            loops_out.append((vi_new, n, vert_rgba, u))
            new_corners.append(l_idx)
        tris_out.append(tuple(new_corners))

    return RawPbrPart(name, v_out, loops_out, tris_out, material_spec=mat_spec, tint=[])


def _build_spatial_tri_adjacency(verts_c, tris_c):
    """Build edge->triangle adjacency using canonical quantized vertex coordinates (across UV seams)."""
    sp_map: dict[tuple[int, int, int], int] = {}
    sp_of_vert: list[int] = []
    for p in verts_c:
        key = (int(round(float(p[0]) * 20000.0)), int(round(float(p[1]) * 20000.0)), int(round(float(p[2]) * 20000.0)))
        sid = sp_map.get(key)
        if sid is None:
            sid = len(sp_map)
            sp_map[key] = sid
        sp_of_vert.append(sid)
    edge_polys: dict[tuple[int, int], list[int]] = {}
    tri_edges: list[list[tuple[int, int]]] = []
    for pi, tri_i in enumerate(tris_c):
        s0, s1, s2 = sp_of_vert[tri_i[0]], sp_of_vert[tri_i[1]], sp_of_vert[tri_i[2]]
        es = [
            (s0, s1) if s0 < s1 else (s1, s0),
            (s1, s2) if s1 < s2 else (s2, s1),
            (s2, s0) if s2 < s0 else (s0, s2),
        ]
        tri_edges.append(es)
        for e in es:
            edge_polys.setdefault(e, []).append(pi)
    return tri_edges, edge_polys


def _drop_tiny_poly_islands(poly_indices: list[int], tri_edges, edge_polys, min_tris: int = 10) -> list[int]:
    """Remove disconnected micro-sliver components (< min_tris) when a main body component exists."""
    if len(poly_indices) < 60:
        return poly_indices
    p_set = set(poly_indices)
    p_nbrs: dict[int, list[int]] = {pi: [] for pi in poly_indices}
    for pi in poly_indices:
        for e in tri_edges[pi]:
            for nb in edge_polys[e]:
                if nb != pi and nb in p_set:
                    p_nbrs[pi].append(nb)
    seen_p: set[int] = set()
    comps: list[list[int]] = []
    for s in poly_indices:
        if s in seen_p:
            continue
        comp: list[int] = []
        stk = [s]
        seen_p.add(s)
        while stk:
            cur = stk.pop()
            comp.append(cur)
            for nb in p_nbrs[cur]:
                if nb not in seen_p:
                    seen_p.add(nb)
                    stk.append(nb)
        comps.append(comp)
    if not comps or max(len(c) for c in comps) < 60:
        return poly_indices
    kept = [pi for c in comps if len(c) >= min_tris for pi in c]
    return kept if kept else poly_indices


def _drop_loose_islands(vid: str, polys: list[int], poly_wv, tri_edges, edge_polys, y_min: float, gap: float = 0.02) -> list[int]:
    """Drop small parts above `y_min` that hang in the air: farther than `gap` from the main body and all it carries."""
    comps, seen, keep = [], set(), set(polys)
    for s in polys:
        if s in seen:
            continue
        seen.add(s)
        comp, stk = [], [s]
        while stk:
            cur = stk.pop()
            comp.append(cur)
            for e in tri_edges[cur]:
                for nb in edge_polys[e]:
                    if nb in keep and nb not in seen:
                        seen.add(nb)
                        stk.append(nb)
        comps.append(comp)
    comps.sort(key=len, reverse=True)
    pts = [np.array([tuple(v) for pi in c for v in poly_wv[pi]], dtype=np.float32) for c in comps]
    held, rest = [0], [i for i in range(1, len(comps))]
    moved = True
    while moved and rest:
        moved = False
        for i in list(rest):
            q = pts[i][:: max(1, len(pts[i]) // 400)]
            if any(min(float(np.sqrt(((pts[h] - x) ** 2).sum(axis=1).min())) for x in q) < gap for h in held):
                held.append(i)
                rest.remove(i)
                moved = True
    loose = [i for i in rest if len(comps[i]) < 0.06 * len(polys) and pts[i][:, 1].mean() > y_min]
    for i in loose:
        print(f"  [{vid}] loose part dropped: {len(comps[i])} tris at {np.round(pts[i].mean(axis=0), 2).tolist()}", flush=True)
    drop = {pi for i in loose for pi in comps[i]}
    return [pi for pi in polys if pi not in drop]


def _drop_loose_steer(vid: str, B, body_pts, gap: float = 0.025) -> None:
    """Same for the procedural fork, bars and lamp of a bicycle: a lamp or mudguard set for another frame hangs in the air."""
    from mathutils.kdtree import KDTree

    st = B.parts.get("steer")
    if not st or not st.F:
        return
    root = list(range(len(st.V)))

    def find(i: int) -> int:
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i

    for f in st.F:
        for i in f[1:]:
            root[find(i)] = find(f[0])
    faces: dict[int, list[int]] = {}
    for fi, f in enumerate(st.F):
        faces.setdefault(find(f[0]), []).append(fi)
    pts = {}
    for k, fs in faces.items():  # points every centimetre: long tubes have vertices at their ends only
        out = []
        for fi in fs:
            f = st.F[fi]
            for a, b in zip(f, [*f[1:], f[0]]):
                va, vb = Vector(st.V[a]), Vector(st.V[b])
                n = max(1, int((vb - va).length / 0.01))
                out.extend(va.lerp(vb, q / n) for q in range(n))
        pts[k] = out
    fresh, rest = list(body_pts), set(faces)
    while fresh and rest:
        kd = KDTree(len(fresh))
        for i, p in enumerate(fresh):
            kd.insert(p, i)
        kd.balance()
        held = [k for k in rest if any(kd.find(p)[2] < gap for p in pts[k])]
        rest.difference_update(held)
        fresh = [p for k in held for p in pts[k]]
    drop = {fi for k in rest for fi in faces[k]}
    if not drop or len(drop) > 0.25 * len(st.F):
        return
    for k in rest:
        c = sum(pts[k], Vector()) / len(pts[k])
        print(f"  [{vid}] loose steer part dropped: {len(faces[k])} faces at {[round(x, 2) for x in c]}", flush=True)
    keep = [i for i in range(len(st.F)) if i not in drop]
    for attr in ("fmat", "fc", "ft", "fuv", "ff", "flamp"):
        seq = getattr(st, attr, None)
        if seq is not None and len(seq) == len(st.F):
            setattr(st, attr, [seq[i] for i in keep])
    st.F = [st.F[i] for i in keep]


def _asset_bbox(A):
    if not A.V:
        return [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
    lo = [min(p[i] for p in A.V) for i in range(3)]
    hi = [max(p[i] for p in A.V) for i in range(3)]
    return lo, hi


def _prune_interior_protrusions(B, hull_verts_tj, hull_tris, margin_m: float = 0.022, envelope: bool = False) -> int:
    """Delete any procedural interior face protruding outside or grazing the AI vehicle skin so ZERO bars poke out.
    `envelope`: only judge by the outermost skin on each side (used when a cab with inner walls would lose every seat)."""
    it = B.parts.get("interior")
    if not it or not it.F or not hull_tris:
        return 0
    vecs = [Vector(p.tolist()) for p in hull_verts_tj]
    bvh = BVHTree.FromPolygons(vecs, hull_tris, all_triangles=True)
    hull_y_min = float(hull_verts_tj[:, 1].min()) if len(hull_verts_tj) else 0.0
    hull_y_max = float(hull_verts_tj[:, 1].max()) if len(hull_verts_tj) else 1.5
    upper_y = hull_y_min + 0.55 * max(0.2, hull_y_max - hull_y_min)
    upper_margin = max(margin_m, 0.045)
    hull_xs = hull_verts_tj[:, 0]
    hull_ys = hull_verts_tj[:, 1]
    hull_zs = hull_verts_tj[:, 2]

    keep_faces = []
    keep_fmat = []
    keep_fc = []
    keep_ff = []
    keep_ft = []
    keep_fuv = []
    keep_flamp = []
    pruned = 0

    for fi, f in enumerate(it.F):
        pts = [Vector(it.V[vi]) for vi in f]
        c = sum(pts, Vector((0, 0, 0))) / max(1, len(pts))
        # Check face center + every corner vertex against nearest AI hull surface & upper cabin ceiling
        pokes = False
        for q in (c, *pts):
            if q.y <= 0.14:
                continue
            is_upper = q.y > upper_y
            eff_margin = upper_margin if is_upper else margin_m
            if is_upper:
                col_mask = (np.abs(hull_xs - q.x) < 0.16) & (np.abs(hull_zs - q.z) < 0.16)
                if np.any(col_mask) and q.y > float(hull_ys[col_mask].max()) - upper_margin:
                    pokes = True
                    break
            if envelope:
                near = np.abs(hull_ys - q.y) < 0.16
                row, lane = near & (np.abs(hull_zs - q.z) < 0.16), near & (np.abs(hull_xs - q.x) < 0.16)
                if (
                    not row.any()
                    or not lane.any()
                    or abs(q.x) > float(np.abs(hull_xs[row]).max()) - eff_margin
                    or not float(hull_zs[lane].min()) + eff_margin < q.z < float(hull_zs[lane].max()) - eff_margin
                ):
                    pokes = True
                    break
                continue
            loc, nrm, _, _dist = bvh.find_nearest(q, 2.5)
            if loc is None:
                continue
            signed = (q - loc).dot(nrm)
            # Keep seat bottoms/floor resting safely; strip protruding high visors, mirrors, pillars, or outer trim
            if signed > -eff_margin:
                pokes = True
                break
        if pokes:
            pruned += 1
            continue
        keep_faces.append(f)
        if fi < len(it.fmat):
            keep_fmat.append(it.fmat[fi])
        if fi < len(it.fc):
            keep_fc.append(it.fc[fi])
        if fi < len(it.ff):
            keep_ff.append(it.ff[fi])
        if fi < len(it.ft):
            keep_ft.append(it.ft[fi])
        if fi < len(it.fuv):
            keep_fuv.append(it.fuv[fi])
        if fi < len(it.flamp):
            keep_flamp.append(it.flamp[fi])

    if not keep_faces and not envelope:
        return _prune_interior_protrusions(B, hull_verts_tj, hull_tris, margin_m, envelope=True)
    it.F = keep_faces
    if it.fmat:
        it.fmat = keep_fmat
    if it.fc:
        it.fc = keep_fc
    if it.ff:
        it.ff = keep_ff
    if it.ft:
        it.ft = keep_ft
    if it.fuv:
        it.fuv = keep_fuv
    if it.flamp:
        it.flamp = keep_flamp
    return pruned


def build_recessed_door_card(
    name: str,
    blo: list[float],
    bhi: list[float],
    sx: int,
    y_belt: float,
    door_polys: list[int],
    poly_wv,
    recess_m: float = 0.015,
):
    """Build clean dark inner door card strictly recessed (-0.015m) inside actual curved AI door skin."""
    from vehicles.core import RawPbrPart

    belt_ys = [p.y for pi in door_polys for p in poly_wv[pi] if p.y <= y_belt - 0.02]
    door_zs = [p.z for pi in door_polys for p in poly_wv[pi] if p.y <= y_belt - 0.02]
    y0 = max(blo[1] + 0.05, min(belt_ys) + 0.04) if belt_ys else (blo[1] + 0.07)
    y1 = min(y_belt - 0.025, max(belt_ys) - 0.025) if belt_ys else min(bhi[1] - 0.04, y_belt - 0.03)
    if y1 <= y0 + 0.08:
        y0 = blo[1] + 0.07
        y1 = max(y0 + 0.14, min(y_belt - 0.02, blo[1] + 0.36))

    z0 = max(blo[2] + 0.05, min(door_zs) + 0.04) if door_zs else (blo[2] + 0.06)
    z1 = min(bhi[2] - 0.05, max(door_zs) - 0.04) if door_zs else (bhi[2] - 0.06)
    if z1 <= z0 + 0.10:
        z0, z1 = blo[2] + 0.06, bhi[2] - 0.06

    # Measure strict inner X envelope over all points on the lower door skin (guaranteed no overhang!)
    skin_xs = [
        abs(p.x)
        for pi in door_polys
        for p in poly_wv[pi]
        if (y0 <= p.y <= y1) and (z0 <= p.z <= z1)
    ]
    base_abs_x = min(skin_xs) if skin_xs else max(abs(blo[0]), abs(bhi[0])) * 0.88
    x_outer = max(0.45, base_abs_x - recess_m) * sx
    x_inner = x_outer - sx * 0.022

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
    col = (0.10, 0.11, 0.12, 0.0)
    for quad, nrm in faces:
        base = len(loops_spec)
        for vi in quad:
            loops_spec.append((vi, nrm, col, (0.0, 0.0)))
        tris.append((base, base + 1, base + 2))
        tris.append((base, base + 2, base + 3))
    return RawPbrPart(name, V, loops_spec, tris, material_spec=None, tint=[])


def resolve_vehicle_sources(vid: str, mesh_source: str = "auto", use_paintpbr: bool = True):
    """Resolve raw shape GLB path and optional PaintPBR artifacts for a vehicle ID."""
    rdir = RAW_DIR / vid
    candidates = {
        "hy3d_mv": ("shape_mv.glb",),
        "trellis": ("trellis.glb",),
        "hy3d_21": ("shape.glb", "textured.glb"),
        "auto": ("shape_mv.glb", "trellis.glb", "shape.glb", "textured.glb"),
    }.get(mesh_source, ("shape_mv.glb", "shape.glb", "textured.glb"))

    raw_glb = None
    for name in candidates:
        cand = rdir / name
        if cand.exists():
            raw_glb = cand
            break

    paintpbr_info = None
    if use_paintpbr and mesh_source != "trellis":
        pb_glb = rdir / "paintpbr_textured.glb"
        pb_alb = rdir / "paintpbr_albedo.png"
        if pb_glb.exists() and pb_alb.exists():
            paintpbr_info = {
                "mesh": pb_glb,
                "albedo": pb_alb,
                "metallic": rdir / "paintpbr_metallic.png",
                "roughness": rdir / "paintpbr_roughness.png",
            }
    return raw_glb, paintpbr_info


def _detect_beltline_y(fitted_tj, hw: float, H_m: float, door_boxes: dict) -> float:
    """Estimate accurate glass beltline Y by inspecting cabin taper and vehicle height."""
    # Procedural door boxes include full window frame height; cabin shoulder is lower (~58-63% of H_m)
    # Sample side greenhouse profile in passenger cabin [-0.25*L .. +0.20*L]
    zs = fitted_tj[:, 2]
    z_lo, z_hi = float(zs.min()), float(zs.max())
    L = max(0.5, z_hi - z_lo)
    cab = fitted_tj[(zs > z_lo + 0.28 * L) & (zs < z_hi - 0.30 * L)]
    if len(cab) > 100:
        ys = np.linspace(H_m * 0.45, H_m * 0.85, 16)
        widths = []
        for yv in ys:
            band = cab[(cab[:, 1] >= yv - 0.03) & (cab[:, 1] <= yv + 0.03)]
            widths.append(float(np.percentile(np.abs(band[:, 0]), 95)) if len(band) > 12 else hw)
        # First height above 50% H_m where body shoulder begins tapering inward sharply marks the beltline
        base_w = max(widths[:5]) if len(widths) >= 5 else hw
        for yv, wv in zip(ys[3:], widths[3:]):
            if wv < base_w * 0.90:
                return float(max(0.66, min(H_m * 0.67, yv - 0.02)))
    return float(max(0.68, min(H_m * 0.63, H_m * 0.61)))


def _detect_underbody_slab_y(obj, L_m: float, max_slab_y: float = 0.20) -> float:
    """Detect Hy3D studio ground/turntable slab below the real chassis clearance and return cut height Y."""
    bm_chk = bmesh.new()
    bm_chk.from_mesh(obj.data)
    b2t3_chk = C_B2T.to_3x3()
    n_bins = 12
    flat_bins = [0] * n_bins
    for f in bm_chk.faces:
        c = C_B2T @ f.calc_center_median()
        if abs(c.z) < L_m * 0.45 and 0.0 <= c.y < n_bins * 0.02:
            if abs((b2t3_chk @ f.normal).y) > 0.55:
                bi = min(n_bins - 1, max(0, int(c.y / 0.02)))
                flat_bins[bi] += 1
    bm_chk.free()

    low_max = min(8, n_bins)
    if sum(flat_bins[:low_max]) <= 350:
        return -1.0
    peak_i = max(range(low_max), key=lambda i: flat_bins[i])
    top_bin = min(n_bins - 1, max(peak_i + 1, int(round(max_slab_y / 0.02)) - 1))
    valley_i = min(range(peak_i + 1, top_bin + 1), key=lambda i: flat_bins[i])
    return max(0.10, min(max_slab_y, (valley_i + 0.5) * 0.02))


_GLASS_VERT_RGBA = (0.035, 0.055, 0.080, 0.40)


def _effective_body_hex(views_dir: Path, spec_hex: str) -> str:
    """Resolve authentic body paint hex from input studio crops when a spec color differs sharply (e.g. blue VF8)."""
    left_p = views_dir / "left.png"
    if not left_p.exists():
        return spec_hex
    rgba = p6.load_rgba(left_p)
    fg = rgba[:, :, 3] >= 0.90
    if int(np.sum(fg)) < 120:
        return spec_hex
    rgb = rgba[:, :, :3][fg]
    mx, mn = rgb.max(axis=1), rgb.min(axis=1)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    lum = 0.2126 * rgb[:, 0] + 0.7152 * rgb[:, 1] + 0.0722 * rgb[:, 2]
    sat_fg = rgb[(sat > 0.28) & (lum > 0.06) & (lum < 0.88)]
    if len(sat_fg) < max(120, int(len(rgb) * 0.20)):
        return spec_hex
    med = np.median(sat_fg, axis=0)
    spec_rgb = np.array(_hex_to_rgb01(spec_hex), dtype=np.float32)
    if float(np.linalg.norm(med - spec_rgb)) > 0.34:
        r, g, b = [int(np.clip(round(float(c) * 255.0), 0, 255)) for c in med]
        return f"#{r:02x}{g:02x}{b:02x}"
    return spec_hex


def _center_symmetry_x(
    fitted_tj: np.ndarray,
    H_m: float,
    L_m: float,
    fit_params: dict,
    *,
    y_lo_frac: float = 0.34,
    y_hi_frac: float = 0.76,
    z_frac: float = 0.40,
    max_shift: float = 0.10,
) -> float:
    """Re-center fitted mesh X around its mid-height structural body symmetry plane, trimming mirror/kickstand spikes."""
    band = fitted_tj[
        (fitted_tj[:, 1] >= H_m * y_lo_frac)
        & (fitted_tj[:, 1] <= H_m * y_hi_frac)
        & (np.abs(fitted_tj[:, 2]) <= L_m * z_frac)
    ]
    if len(band) < 40:
        return 0.0
    x_lo = float(np.quantile(band[:, 0], 0.07))
    x_hi = float(np.quantile(band[:, 0], 0.93))
    dx = max(-max_shift, min(max_shift, 0.5 * (x_lo + x_hi)))
    if abs(dx) > 0.002:
        fitted_tj[:, 0] -= dx
        fit_params["dx_sym"] = float(fit_params.get("dx_sym", 0.0)) - dx
    return dx


def _wheel_half_width_from_asset(w: dict) -> float:
    """Return exact geometric tire outer half-width in meters from built wheel asset vertices."""
    asset = w.get("asset")
    if asset is not None and getattr(asset, "V", None):
        xs = [float(p[0]) for p in asset.V]
        return max(0.05, 0.5 * (max(xs) - min(xs)))
    return max(0.05, 0.5 * float(w.get("w") or 0.24))


def _tuck_wheels_to_fenders(
    B,
    fitted_tj: np.ndarray,
    hw: float,
    *,
    y_belt_est: float,
    clearance_m: float = 0.024,
    max_inward: float = 0.26,
    min_x_frac: float = 0.40,
    pair_axles: bool = True,
    is_heavy: bool = False,
) -> dict[str, float]:
    """Flush wheel tracks symmetrically inside AI fender arch lips with zero wheel-arch overhang."""
    fender_limit: dict[str, float] = {}
    for w in B.wheels:
        wx, wy, wz = w["pos"]
        if abs(wx) < 0.12 * hw:
            continue
        wr = float(w["r"])
        side = 1.0 if wx >= 0 else -1.0
        # Sample strictly above tire upper shoulder and below mirrors so tires/mirrors never inflate fender width
        y_lo_f = wy + wr * 0.78
        y_hi_f = min(y_belt_est - 0.02, wy + wr + 0.16)
        if is_heavy:
            y_lo_f = wy + wr * 0.60
            y_hi_f = min(y_belt_est * 0.55, max(y_lo_f + 0.14, wy + wr + 0.26))
        near = fitted_tj[
            (np.abs(fitted_tj[:, 2] - wz) < wr * 0.92)
            & (fitted_tj[:, 1] > y_lo_f)
            & (fitted_tj[:, 1] < y_hi_f)
            & (fitted_tj[:, 0] * side > 0.38 * hw)
        ]
        if len(near) >= 10:
            fender_limit[w["name"]] = float(np.quantile(near[:, 0] * side, 0.94))

    if pair_axles:
        # Pair left/right wheels at matching Z so front and rear axle tracks stay symmetric
        axle_groups: list[list[dict]] = []
        for w in B.wheels:
            wz = float(w["pos"][2])
            matched = next((g for g in axle_groups if abs(float(g[0]["pos"][2]) - wz) < 0.22), None)
            if matched is not None:
                matched.append(w)
            else:
                axle_groups.append([w])
        for grp in axle_groups:
            lims = [fender_limit[w["name"]] for w in grp if w["name"] in fender_limit]
            if not lims:
                continue
            shared_lim = min(lims)
            for w in grp:
                fender_limit[w["name"]] = shared_lim

    for w in B.wheels:
        lim = fender_limit.get(w["name"])
        if lim is None:
            continue
        wx, wy, wz = w["pos"]
        if abs(wx) < 0.12 * hw:
            continue
        side = 1.0 if wx >= 0 else -1.0
        half_ww = _wheel_half_width_from_asset(w)
        wheel_outer_x = abs(wx) + half_ww
        if wheel_outer_x > lim - clearance_m:
            inward = min(max_inward, wheel_outer_x - (lim - clearance_m))
            new_abs_x = max(min_x_frac * hw, abs(wx) - inward)
            w["pos"] = (side * new_abs_x, wy, wz)
    return fender_limit


def _append_wheel_well_liners(B, wheel_wells: list[tuple[tuple[float, float, float], float]], half_w_by_name: dict[str, float], fender_limit: dict[str, float], hw: float) -> None:
    """Append dark matte arched inner wheel-well liners to `B.parts['interior']` strictly inside fender lips."""
    interior = B.parts.get("interior")
    if interior is None:
        return
    segs = 14
    a_start = -0.06 * math.pi
    a_end = 1.06 * math.pi
    for w in B.wheels:
        wx, wy, wz = w["pos"]
        r = float(w["r"])
        side = 1.0 if wx >= 0 else -1.0
        half_ww = half_w_by_name.get(w["name"], _wheel_half_width_from_asset(w))
        fend_x = fender_limit.get(w["name"], abs(wx) + half_ww + 0.025)
        x_out = side * min(abs(wx) + half_ww + 0.014, fend_x - 0.024)
        x_in = side * max(0.32 * hw, abs(wx) - half_ww - 0.095)
        if (x_out - x_in) * side < 0.06:
            continue
        r_in = r + 0.032
        r_out = r + 0.072
        verts = []
        faces = []
        x_lo, x_hi = (x_in, x_out) if x_in <= x_out else (x_out, x_in)
        for k in range(segs + 1):
            ang = a_start + (a_end - a_start) * k / segs
            sa, ca = math.sin(ang), math.cos(ang)
            verts.extend([
                (x_lo, wy + sa * r_in, wz + ca * r_in),
                (x_hi, wy + sa * r_in, wz + ca * r_in),
                (x_hi, wy + sa * r_out, wz + ca * r_out),
                (x_lo, wy + sa * r_out, wz + ca * r_out),
            ])
        for k in range(segs):
            b0, b1 = k * 4, (k + 1) * 4
            faces.extend([
                (b0 + 0, b0 + 1, b1 + 1, b1 + 0),  # inner wheel-facing arch skin
                (b0 + 1, b0 + 2, b1 + 2, b1 + 1),
                (b0 + 2, b0 + 3, b1 + 3, b1 + 2),
                (b0 + 3, b0 + 0, b1 + 0, b1 + 3),
            ])
        # Add recessed flat dark backing plate on the chassis-facing side of the wheel well
        x_cap = x_in + side * 0.008
        ctr_idx = len(verts)
        verts.append((x_cap, wy, wz))
        ring_base = len(verts)
        for k in range(segs + 1):
            ang = a_start + (a_end - a_start) * k / segs
            verts.append((x_cap, wy + math.sin(ang) * r_in, wz + math.cos(ang) * r_in))
        for k in range(segs):
            if side > 0:
                faces.append((ctr_idx, ring_base + k + 1, ring_base + k))
            else:
                faces.append((ctr_idx, ring_base + k, ring_base + k + 1))
        interior.add((verts, faces), "wheel_liner")


# Front fender colour on the sheet where it is not the body colour (or the body samples miss it)
_SHEET_FENDER = {
    "honda_cb": "#232427",
    "moto_kawasaki_versys": "#2b2c30",
    "moto_moto_guzzi": "#1f2124",
    "moto_daelim_citi": "#661726",
    "honda_spacy": "#cabca8",
    "trike_xichlo": "#b9bbb8",
    "trike_triporteur_peugeot": "#2a4c3b",
}


def _sheet_rim_paint(B, views_dir: Path):
    """Colour of painted alloy rims (NSR orange, R15 and Aerox blue) read from the side sheet, or None for bare/dark rims."""
    left_p = views_dir / "left.png"
    if not left_p.exists():
        return None
    a = p6.load_rgba(left_p)
    ys, xs = np.where(a[:, :, 3] > 0.5)
    r_m = float(B.wheels[0]["r"])
    s = (int(xs.max()) - int(xs.min())) / float(B.spec["dims_m"][0])
    yy, xx = np.mgrid[0 : a.shape[0], 0 : a.shape[1]]
    cy = int(ys.max()) - r_m * s
    found = []
    for cx in (int(xs.min()) + r_m * s, int(xs.max()) - r_m * s):
        d = np.hypot(xx - cx, yy - cy) / (r_m * s)
        px = a[(d > 0.50) & (d < 0.74) & (a[:, :, 3] > 0.8) & (yy > cy)][:, :3]  # lower half: clear of fenders
        if len(px) < 50:
            return None
        mx = px.max(axis=1)
        q = (mx > 0.22) & (mx - px.min(axis=1) > 0.5 * mx)
        found.append((float(q.mean()), np.median(px[q], axis=0) if q.any() else None))
    # Painted rims score 0.15..0.79 on both wheels; every other alloy wheel of the catalogue scores 0.03 or less
    return max(found, key=lambda f: f[0])[1] if min(f[0] for f in found) > 0.12 else None


def _sheet_side_wheels(views_dir: Path, L_m: float, r_min: float = 0.26):
    """((z, r) front, (z, r) rear) of a pedal trike in metres, from the chords its tyres cut just above the ground."""
    left_p = views_dir / "left.png"
    if not left_p.exists():
        return None
    fg = p6.load_rgba(left_p)[:, :, 3] > 0.5
    ys, xs = np.where(fg)
    x0, y1 = int(xs.min()), int(ys.max())
    s = (int(xs.max()) - x0 + 1) / L_m
    out = []
    for h in (0.03, 0.05):
        row = np.where(fg[int(y1 - h * s)])[0]
        runs = [q for q in np.split(row, np.where(np.diff(row) > 0.12 * s)[0] + 1) if len(q) > 4]
        if len(runs) != 2:
            return None
        out.append([(L_m * 0.5 - (0.5 * (q[0] + q[-1]) - x0) / s, (((q[-1] - q[0]) * 0.5 / s) ** 2 + h * h) / (2.0 * h)) for q in runs])
    wheels = [tuple(float(v) for v in np.mean([o[k] for o in out], axis=0)) for k in range(2)]
    return wheels if all(r_min < r < 0.42 for _z, r in wheels) else None


def _flat_panel_normals(verts_c, nrms_c, tris_c, min_area: float = 0.015):
    """Give the corners of large flat faces that face's own normal: averaged with small neighbours, glossy box walls
    showed every big triangle as a lighter or darker wedge."""
    v = np.asarray(verts_c, dtype=np.float64)
    n = np.array(nrms_c, dtype=np.float64)
    t = np.asarray(tris_c, dtype=np.int64)
    cr = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    area = 0.5 * np.linalg.norm(cr, axis=1)
    big = np.where(area > min_area)[0]
    at: dict[tuple, list[int]] = {}
    for vi, q in enumerate(np.round(v * 5000.0).astype(np.int64)):
        at.setdefault(tuple(q), []).append(vi)
    for f in big[np.argsort(area[big])]:  # the largest face writes last
        fn = cr[f] / (2.0 * area[f])
        for ci in t[f]:
            for vi in at[tuple(np.round(v[ci] * 5000.0).astype(np.int64))]:
                if float(n[vi] @ fn) > 0.90:
                    n[vi] = fn
    return [tuple(float(x) for x in r) for r in n]


def _refine_2w_wheel_asset(B, views_dir: Path, is_bicycle: bool) -> None:
    """Replace solid hubcap-like cast alloy plates on 2W scooters/motos with open 5-spoke rims & annular rotor."""
    # Wire-spoke and pressed-steel wheels are already right; only cast alloys get the open 5-spoke rim
    if is_bicycle or (B.spec.get("style") or {}).get("wheel") in ("wire", "bicycle_city", "steel_cap"):
        return
    from vehicles.core import Asset, M, _revolve_ring_x, _sculpted_spoke, box, cyl

    # Sample wheel spoke area in left.png (including black alloy spokes <0.14) to pick dark gunmetal vs silver
    wheel_mat = "alu"
    left_p = views_dir / "left.png"
    if left_p.exists():
        rgba = p6.load_rgba(left_p)
        a = rgba[:, :, 3]
        fg = a >= 0.85
        if np.any(fg):
            ys, xs = np.where(fg)
            y0, y1 = int(ys.min()), int(ys.max())
            x0, x1 = int(xs.min()), int(xs.max())
            band = rgba[y0 + int(0.62 * (y1 - y0)) : y0 + int(0.84 * (y1 - y0)), x0 : x1 + 1]
            bm = band[:, :, 3] >= 0.85
            if np.any(bm):
                brgb = band[:, :, :3][bm]
                blum = 0.2126 * brgb[:, 0] + 0.7152 * brgb[:, 1] + 0.0722 * brgb[:, 2]
                # Exclude studio white interior gaps (>0.65); dark rims stay mostly <0.28
                non_bg = blum[blum <= 0.65]
                if len(non_bg) > 100 and float(np.quantile(non_bg, 0.65)) < 0.32:
                    wheel_mat = "chrome_dark"
    rim_paint = _sheet_rim_paint(B, views_dir)

    for wi, w in enumerate(B.wheels):
        asset = w.get("asset")
        if asset is None:
            continue
        r = float(w["r"])
        ww = float(w["w"])
        hw_w = ww * 0.5
        seg = 16
        r_tire = r - 0.008
        ri = max(0.08, r * 0.75)
        a_new = Asset(asset.name, B.vid, ground=False, pbr=True)
        # Grooved dark rubber tire carcass
        prof_t = [
            (ri * 0.980, -hw_w * 0.72), (ri * 1.012, -hw_w * 0.835),
            (ri + (r_tire - ri) * 0.44, -hw_w * 0.98), (r_tire * 0.972, -hw_w * 0.84),
            (r, -hw_w * 0.40), (r, 0.0), (r, hw_w * 0.40),
            (r_tire * 0.972, hw_w * 0.84), (ri + (r_tire - ri) * 0.44, hw_w * 0.98),
            (ri * 1.012, hw_w * 0.835), (ri * 0.980, hw_w * 0.72),
        ]
        a_new.add(_revolve_ring_x(prof_t, seg), "tyre")
        # Outer rim barrel lip
        prof_r = [
            (ri * 0.90, -hw_w * 0.58), (ri * 0.96, -hw_w * 0.78), (ri * 1.030, -hw_w * 0.86),
            (ri * 0.92, -hw_w * 0.58), (ri * 0.89, 0.0), (ri * 0.92, hw_w * 0.58),
            (ri * 1.030, hw_w * 0.86), (ri * 0.96, hw_w * 0.78), (ri * 0.90, hw_w * 0.58),
        ]
        rim_f0 = len(a_new.F)
        a_new.add(_revolve_ring_x(prof_r, seg), wheel_mat)
        rim_f1 = len(a_new.F)
        # Compact center axle hub + 5 slim single sculpted spokes (high open-area ratio << 50%)
        a_new.add(cyl(r * 0.125, r * 0.135, ww * 0.62, 14), "steel_dark", M(0, 0, 0, 0, 0, math.pi / 2))
        spoke_f0 = len(a_new.F)
        for k in range(5):
            ang = 2.0 * math.pi * k / 5.0
            ca, sa = math.cos(ang), math.sin(ang)
            for sx in (-1.0, 1.0):
                p0 = (sx * hw_w * 0.22, sa * r * 0.11, ca * r * 0.11)
                p1 = (sx * hw_w * 0.42, sa * ri * 0.92, ca * ri * 0.92)
                a_new.add(_sculpted_spoke(p0, p1, r * 0.028, r * 0.019, r * 0.025, sx), wheel_mat)
        if rim_paint is not None:
            for fi in (*range(rim_f0, rim_f1), *range(spoke_f0, len(a_new.F))):
                a_new.fc[fi] = (*(float(c) for c in rim_paint), 0.38, 0.0)
        if w.get("name") == "wheel_f":
            # Thin open slotted brake rotor ring (0.34r..0.44r) keeping spoke windows open
            r_in = r * 0.34
            r_out = r * 0.44
            seg_r = 18
            rv, rf = [], []
            for k in range(seg_r):
                a0 = 2.0 * math.pi * k / seg_r
                ca, sa = math.cos(a0), math.sin(a0)
                x0r, x1r = hw_w * 0.50, hw_w * 0.58
                rv.extend([
                    (x0r, sa * r_in, ca * r_in), (x1r, sa * r_in, ca * r_in),
                    (x1r, sa * r_out, ca * r_out), (x0r, sa * r_out, ca * r_out),
                ])
            for k in range(seg_r):
                k2 = (k + 1) % seg_r
                b0, b1 = k * 4, k2 * 4
                rf.extend([
                    (b0 + 0, b0 + 1, b1 + 1, b1 + 0),
                    (b0 + 1, b0 + 2, b1 + 2, b1 + 1),
                    (b0 + 2, b0 + 3, b1 + 3, b1 + 2),
                    (b0 + 3, b0 + 0, b1 + 0, b1 + 3),
                ])
            a_new.add((rv, rf), "rotor_steel")
            a_new.add(box(0.026, r * 0.18, r * 0.11), "chrome_dark", M(hw_w * 0.55, r * 0.35, r * 0.18), bev=0.004)
        B.wheels[wi]["asset"] = a_new


def _is_underbody_slab_face(
    pts_v,
    L_m: float,
    hw: float,
    y_tray_cut: float,
    y_abs_min: float = 0.085,
    y_flat_max: float = 0.15,
) -> bool:
    """Return True for ground-hugging bases or near-horizontal underbody slabs across the full vehicle footprint."""
    c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
    if c.y < y_abs_min:
        return True
    slab_ceil = max(y_tray_cut, y_flat_max) if y_tray_cut > 0.0 else y_flat_max
    if c.y >= slab_ceil:
        return False
    if abs(c.x) > hw * 1.15 or abs(c.z) > L_m * 0.55:
        return False
    ny_abs = 0.0
    if len(pts_v) >= 3:
        fn = (pts_v[1] - pts_v[0]).cross(pts_v[2] - pts_v[0])
        ln = fn.length
        if ln > 1e-6:
            ny_abs = abs(fn.y / ln)
    return ny_abs > 0.42 or (y_tray_cut > 0.0 and c.y < y_tray_cut and abs(c.z) < L_m * 0.44)


def _split_tris_at(split_sp_edges, verts_l, nrms_l, uvs_l, tris_l, sp_of_vert, next_sp_id):
    """Halve the given edges (pairs of spatial vertex ids) in place, so a window outline can follow finer triangles."""
    sp_mid_map: dict[tuple[int, int], int] = {}
    split_corner_edges: dict[tuple[int, int], int] = {}
    for i0, i1, i2 in tris_l:
        for a, b in ((i0, i1), (i1, i2), (i2, i0)):
            sa, sb = sp_of_vert[a], sp_of_vert[b]
            sek = (sa, sb) if sa < sb else (sb, sa)
            if sek not in split_sp_edges:
                continue
            ek = (a, b) if a < b else (b, a)
            if ek not in split_corner_edges:
                sid_m = sp_mid_map.get(sek)
                if sid_m is None:
                    sid_m = next_sp_id
                    next_sp_id += 1
                    sp_mid_map[sek] = sid_m
                pa, pb = verts_l[a], verts_l[b]
                na, nb = nrms_l[a], nrms_l[b]
                ua, ub = uvs_l[a], uvs_l[b]
                nx = 0.5 * (na[0] + nb[0])
                ny = 0.5 * (na[1] + nb[1])
                nz = 0.5 * (na[2] + nb[2])
                nl = max(1e-8, math.sqrt(nx * nx + ny * ny + nz * nz))
                idx_m = len(verts_l)
                verts_l.append(np.array([0.5 * (pa[0] + pb[0]), 0.5 * (pa[1] + pb[1]), 0.5 * (pa[2] + pb[2])], dtype=np.float32))
                nrms_l.append(np.array([nx / nl, ny / nl, nz / nl], dtype=np.float32))
                uvs_l.append(np.array([0.5 * (ua[0] + ub[0]), 0.5 * (ua[1] + ub[1])], dtype=np.float32))
                sp_of_vert.append(sid_m)
                split_corner_edges[ek] = idx_m
    new_tris = []
    for i0, i1, i2 in tris_l:
        m01 = split_corner_edges.get((i0, i1) if i0 < i1 else (i1, i0))
        m12 = split_corner_edges.get((i1, i2) if i1 < i2 else (i2, i1))
        m20 = split_corner_edges.get((i2, i0) if i2 < i0 else (i0, i2))
        hit = (m01 is not None) + (m12 is not None) + (m20 is not None)
        if hit == 0:
            new_tris.append((i0, i1, i2))
        elif hit == 3:
            new_tris.extend(((i0, m01, m20), (m01, i1, m12), (m20, m12, i2), (m01, m12, m20)))
        elif hit == 1:
            if m01 is not None:
                new_tris.extend(((i0, m01, i2), (m01, i1, i2)))
            elif m12 is not None:
                new_tris.extend(((i0, i1, m12), (i0, m12, i2)))
            else:
                new_tris.extend(((i0, i1, m20), (m20, i1, i2)))
        else:
            if m01 is None:
                a, b, c, mab, mbc, mca = i0, i1, i2, None, m12, m20
            elif m12 is None:
                a, b, c, mab, mbc, mca = i1, i2, i0, None, m20, m01
            else:
                a, b, c, mab, mbc, mca = i2, i0, i1, None, m01, m12
            new_tris.extend(((a, b, mbc), (a, mbc, mca), (mca, mbc, c)))
    return new_tris, next_sp_id


def _strip_roof_mast(obj) -> None:
    """Press thin things standing on the roof (aerials) down into it: a grey opening of the height map, seen from above.

    They are pressed, not cut, so the roof stays closed; left in, the van is also fitted too low by their height."""
    P = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    lo, span = P.min(axis=0), np.ptp(P, axis=0)
    cell = span[2] / 150.0  # 4 cm
    n = (np.ceil(span[[0, 2]] / cell).astype(int) + 1).tolist()
    ij = ((P[:, [0, 2]] - lo[[0, 2]]) / cell).astype(int)
    top = np.full(n, -np.inf, dtype=np.float32)
    np.maximum.at(top, (ij[:, 0], ij[:, 1]), P[:, 1])

    def spread(h, pick, empty, r=4):
        g = np.pad(h, r, constant_values=empty)
        return pick([g[r + a : r + a + n[0], r + b : r + b + n[1]] for a in range(-r, r + 1) for b in range(-r, r + 1)], axis=0)

    low = spread(np.where(np.isinf(top), np.inf, top), np.min, np.inf)
    roof = spread(np.where(np.isinf(top), -np.inf, low), np.max, -np.inf)[ij[:, 0], ij[:, 1]]
    tall = (P[:, 1] > lo[1] + 0.72 * span[1]) & (P[:, 1] > roof + 0.006 * span[1])
    P[tall, 1] = roof[tall]
    for i in np.where(tall)[0]:
        obj.data.vertices[int(i)].co = C_T2B @ Vector(P[i].tolist())
    obj.data.update()


def _add_lost_rear_mudguard(B, P, paint_hex: str) -> None:
    """The generated mudguard often lies inside the tyre and goes with it: where most of the arc is bare, draw one."""
    from vehicles.builders_3w import _fender_arc

    w = min(B.wheels, key=lambda q: abs(q["pos"][0]))
    (_x, wy, wz), rw = w["pos"], float(w["r"])
    dy, dz = P[:, 1] - wy, P[:, 2] - wz
    on = (np.abs(P[:, 0]) < 0.07) & (np.abs(np.hypot(dy, dz) - rw - 0.04) < 0.045)
    ang = np.arctan2(dy[on], dz[on])
    if (np.histogram(ang, bins=12, range=(0.5, 2.7))[0] > 2).sum() >= 8:
        return
    A = B.part("mudguard")
    _fender_arc(A, 0.0, wy, wz, rw + 0.020, rw + 0.040, 0.042, 0.35, 2.85, n=14, mat="paint", tint=0)
    A.fc[:] = [(*_hex_to_rgb01(paint_hex), 0.45, 0.10)] * len(A.fc)


def _add_beacons(B, obj) -> None:
    """Red light bar with the siren between its two domes, and red lamps on the flanks, as on Vietnamese ambulances.

    Pivots `beacon_L` and `beacon_R` carry everything that flashes on their side. Each sits to the left (+x) of its lenses, so
    in the game's lamp shader (code 4) both sides light up red: mesh.userData.policeBeacon = 1 on, 0 off.
    """
    from vehicles.core import M, box, hs_bevel

    bvh = BVHTree.FromPolygons([C_B2T @ v.co for v in obj.data.vertices], [tuple(p.vertices) for p in obj.data.polygons])

    def roof(x: float, z: float) -> float:
        hits = (bvh.ray_cast(Vector((x + dx, 9.0, z)), Vector((0, -1, 0)))[0] for dx in (0.02, -0.03))  # x = 0 is a seam
        return max((h.y for h in hits if h is not None), default=-1.0)

    zs = np.arange(2.4, -2.4, -0.05)
    ys = [roof(0.0, float(z)) for z in zs]
    zb = next(float(z) for z, y in zip(zs, ys) if y > max(ys) - 0.09) - 0.10
    xb = 0.66
    y0 = max(roof(sx * x, zb + dz) for sx in (1, -1) for x in (0.05, 0.4, xb) for dz in (-0.12, 0.12)) + 0.035
    base = B.part("beacon_bar")
    base.add(hs_bevel(box(2 * xb, 0.030, 0.25), 0.008, 2), "plastic_black", M(0, y0 + 0.015, zb))
    base.add(hs_bevel(box(0.34, 0.105, 0.19), 0.012, 2), "chrome", M(0, y0 + 0.080, zb))
    for i in range(9):  # siren grille
        base.add(box(0.012, 0.080, 0.012), "plastic_black", M(-0.14 + i * 0.035, y0 + 0.080, zb + 0.094), flat=True)
    # Partition behind the front seats, as on the real ones: the frosted panes are printed on one wall, seen from inside too
    zp = float(B.anchors["seat"][2]) - 0.32 if "seat" in B.anchors else 0.0
    n0 = len(base.F)
    base.add(box(1.52, 1.10, 0.03), "plastic_black", M(0, 0.95, zp), flat=True)
    base.add(box(1.34, 0.80, 0.03), "plastic_black", M(0, 1.88, zp), flat=True)
    for sx in (1, -1):  # and a lining on the side walls in front of it
        base.add(box(0.012, 0.86, 0.46), "plastic_black", M(sx * 0.71, 1.66, zp + 0.20), flat=True)
    base.fc[n0:] = [(0.42, 0.44, 0.46, 0.8, 0.0)] * (len(base.F) - n0)  # grey laminate, so the seats stand out
    for side, sx in (("L", 1), ("R", -1)):
        foot = roof(sx * xb * 0.8, zb)
        base.add(box(0.05, y0 - foot + 0.03, 0.16), "chrome", M(sx * xb * 0.8, 0.5 * (y0 + foot) - 0.005, zb), flat=True)
        red = B.pivot(f"beacon_{side}", pos=(1.2 if sx > 0 else 0.0, y0 + 0.08, zb), extras={"joint": "beacon"}).part()
        red.add(hs_bevel(box(0.46, 0.125, 0.23), 0.045, 4), "beacon", M(sx * 0.415, y0 + 0.0925, zb))
        for z in (0.55, -2.45):  # above the panes: behind the front door and at the tail
            hit, n = bvh.ray_cast(Vector((sx * 3.0, 2.13, z)), Vector((-sx, 0, 0)))[:2]
            if hit is None:
                continue
            tilt = math.atan2(abs(n.y), abs(n.x)) * sx
            base.add(hs_bevel(box(0.020, 0.085, 0.215), 0.006, 2), "plastic_black", M(hit.x + sx * 0.006, hit.y, z, 0, 0, tilt))
            red.add(hs_bevel(box(0.034, 0.060, 0.185), 0.012, 3), "beacon", M(hit.x + sx * 0.022, hit.y, z, 0, 0, tilt))


def build_car_photoreal(
    B,
    sp: dict,
    *,
    mesh_source: str = "auto",
    use_paintpbr: bool = True,
    albedo_size: int = 2048,
    map_size: int = 2048,
    debug_sub: str | None = None,
):
    """Build photoreal hybrid car with zero poking struts, crisp openable doors/trunk, and recessed door cards."""
    from vehicles.builders_cars import build_car

    vid = sp["id"]
    st = sp.get("style") or {}
    raw_glb, paintpbr_info = resolve_vehicle_sources(st.get("mesh_of", vid), mesh_source=mesh_source, use_paintpbr=use_paintpbr)
    views_dir = INPUTS_DIR / vid
    if raw_glb is None or not raw_glb.exists() or not (views_dir / "left.png").exists():
        build_car(B, sp)
        return

    L_m, W_m, H_m = [float(x) for x in sp["dims_m"]]
    hw = W_m * 0.5
    paint_spec = sp["paints"][0]
    body_hex = _effective_body_hex(views_dir, paint_spec["hex"])
    finish = paint_spec.get("finish", "solid")

    obj = load_raw_mesh(raw_glb)
    strip_hy3d_base_plate(obj)
    if st.get("beacons"):
        _strip_roof_mast(obj)
    verts_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    fitted_tj, orient_sc, fit_params = auto_orient_and_fit(
        verts_tj, views_dir, (L_m, W_m, H_m), return_fit=True
    )
    if orient_sc < 0.45:
        print(f"  [SKIP] {vid} orient_score={orient_sc:.3f} < 0.45 -> keeping procedural clearcoat", flush=True)
        bpy.data.objects.remove(obj, do_unlink=True)
        build_car(B, sp)
        return

    # Restore true car/SUV body torso width when protruding side mirrors / wheel flares squeezed body X below catalog W_m
    torso_pts = fitted_tj[
        (fitted_tj[:, 1] >= H_m * 0.24)
        & (fitted_tj[:, 1] <= H_m * 0.48)
        & (np.abs(fitted_tj[:, 2]) <= L_m * 0.22)
    ]
    if len(torso_pts) >= 60:
        body_x92 = float(np.percentile(np.abs(torso_pts[:, 0]), 92))
        mirror_x99 = float(np.percentile(np.abs(fitted_tj[:, 0]), 99.5))
        if body_x92 > 0.35 and ((mirror_x99 / body_x92) > 1.14 or body_x92 < hw * 0.83):
            x_stretch = min(1.34, (hw * 0.92) / body_x92)
            if x_stretch > 1.02:
                fitted_tj[:, 0] *= x_stretch
                sv = fit_params["scale_vec"].copy()
                sv[0] *= x_stretch
                fit_params["scale_vec"] = sv

    build_car(B, sp)

    # Wheelbase Z nudge + X symmetry centering so left/right wheel wells align cleanly around x=0
    zf_spec = next((w["pos"][2] for w in B.wheels if w["name"] == "wheel_fl"), L_m * 0.30)
    zr_spec = next((w["pos"][2] for w in B.wheels if w["name"] == "wheel_rl"), -L_m * 0.30)
    wr_f = next((w["r"] for w in B.wheels if w["name"] == "wheel_fl"), 0.32)

    low_outer = fitted_tj[(fitted_tj[:, 1] < wr_f * 0.72) & (np.abs(fitted_tj[:, 0]) > hw * 0.60)]
    if len(low_outer) > 30:
        f_pts = low_outer[low_outer[:, 2] > 0]
        r_pts = low_outer[low_outer[:, 2] < 0]
        if len(f_pts) > 10 and len(r_pts) > 10:
            dz_f = zf_spec - float(np.median(f_pts[:, 2]))
            dz_r = zr_spec - float(np.median(r_pts[:, 2]))
            dz = max(-0.08, min(0.08, 0.5 * (dz_f + dz_r)))
            fitted_tj[:, 2] += dz
            fit_params["dz"] = dz

    _center_symmetry_x(fitted_tj, H_m, L_m, fit_params, y_lo_frac=0.35, y_hi_frac=0.72, max_shift=0.09)
    refine_symmetry_pose(fitted_tj, L_m, W_m, H_m, fit_params, vehicle_kind="car")

    full_lo = fitted_tj.min(axis=0)
    full_hi = fitted_tj.max(axis=0)
    for i, v in enumerate(obj.data.vertices):
        v.co = C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    # Record procedural door/trunk boxes and strip ALL procedural outer door/window shells & frame struts
    door_boxes: dict[str, tuple[list[float], list[float]]] = {}
    for ph in B.pivots:
        if ph.name.startswith(("door_", "trunk")):
            if ph.name in ph.parts:
                door_boxes[ph.name] = _asset_bbox(ph.parts[ph.name])
            elif ph.parts:
                door_boxes[ph.name] = _asset_bbox(next(iter(ph.parts.values())))
            for k in list(ph.parts):
                ph.parts[k].F = []

    wr_min = min((float(w["r"]) for w in B.wheels), default=0.32)
    y_tray_cut = _detect_underbody_slab_y(obj, L_m, max_slab_y=min(0.20, wr_min * 0.58))
    if y_tray_cut > 0.0:
        print(f"  [{vid}] detected underbody turntable slab -> stripping y<{y_tray_cut:.3f}m", flush=True)

    y_belt = _detect_beltline_y(fitted_tj, hw, H_m, door_boxes)
    if H_m >= 2.15:
        y_belt = min(y_belt, H_m * 0.52)
    # Darken upper interior trim faces above beltline so no pale pillar/headliner shows behind smoked glass
    it_part = B.parts.get("interior")
    if it_part is not None and it_part.fc:
        for fi, f_verts in enumerate(it_part.F):
            if fi < len(it_part.fc):
                f_cy = sum(it_part.V[vi][1] for vi in f_verts) / max(1, len(f_verts))
                if f_cy > y_belt * 0.68:
                    c = it_part.fc[fi]
                    if max(c[0], c[1], c[2]) > 0.30:
                        it_part.fc[fi] = (c[0] * 0.36, c[1] * 0.36, c[2] * 0.36, c[3], c[4])

    half_w_by_name = {w["name"]: _wheel_half_width_from_asset(w) for w in B.wheels}
    # Pre-tuck wheel centers for initial wheel-well cutout radius, then re-tuck against exact symmetrized hull below
    _tuck_wheels_to_fenders(
        B, fitted_tj, hw, y_belt_est=y_belt, clearance_m=0.024, max_inward=0.26, min_x_frac=0.40, pair_axles=True
    )

    wheel_wells = [(w["pos"], w["r"]) for w in B.wheels]
    max_wy = max((wp[1] + r for wp, r in wheel_wells), default=0.72)

    side_mask_dil = _build_side_silhouette_mask(views_dir, size=128, dilate_r=3)

    def _outside_side_silhouette(pt) -> bool:
        return _point_outside_side_mask(pt, full_lo, full_hi, side_mask_dil, size=128)

    y_car_flat_max = 0.15 if H_m < 1.60 else 0.19

    def _in_wheel_well(pts_v) -> bool:
        if _is_underbody_slab_face(pts_v, L_m, hw, y_tray_cut, y_abs_min=0.085, y_flat_max=y_car_flat_max):
            return True
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        if abs(c.x) < min(hw * 0.36, 0.32) or c.y > (max_wy + 0.08):
            return False
        if _outside_side_silhouette(c):
            return True
        if c.y > (max_wy + 0.06) or abs(c.x) < min(hw * 0.38, 0.34):
            return False
        for wp, r in wheel_wells:
            if (c.x * wp[0] > 0) and abs(c.x) > max(hw * 0.38, abs(wp[0]) - 0.28) and math.hypot(c.y - wp[1], c.z - wp[2]) < (r + 0.048) and c.y < wp[1] + r + 0.036:
                return True
        return False

    y_roof = H_m * 0.90
    # Tall commercial high-roof vans (e.g. Ford Transit H>=2.15m) have metal roof above 71% height
    y_roof_glass = H_m * (0.715 if H_m >= 2.15 else 0.946)
    x_pillar = hw * 0.68

    bisect_planes = []
    seen_z = set()
    has_split_trunk = False
    ai_rear_min_z = float(full_lo[2])
    for pname, (blo, bhi) in door_boxes.items():
        if pname.startswith("trunk"):
            zv = round(max(bhi[2] - 0.04, ai_rear_min_z + 0.06), 3)
            if zv not in seen_z:
                seen_z.add(zv)
                bisect_planes.append((Vector((0.0, 0.0, zv)), Vector((0, 0, 1))))
            if pname in ("trunk_l", "trunk_r"):
                has_split_trunk = True
        else:
            for zv in (round(blo[2] + 0.025, 3), round(bhi[2] - 0.025, 3)):
                if zv not in seen_z:
                    seen_z.add(zv)
                    bisect_planes.append((Vector((0.0, 0.0, zv)), Vector((0, 0, 1))))
    if has_split_trunk:
        bisect_planes.append((Vector((0.0, 0.0, 0.0)), Vector((1, 0, 0))))
    for y_cut in (round(y_belt, 3), round(y_roof, 3), round(y_roof_glass, 3)):
        bisect_planes.append((Vector((0.0, y_cut, 0.0)), Vector((0, 1, 0))))
    for x_cut in (round(x_pillar, 3), -round(x_pillar, 3)):
        bisect_planes.append((Vector((x_cut, 0.0, 0.0)), Vector((1, 0, 0))))

    clean_smooth_decimate(
        obj,
        _in_wheel_well,
        target_tris=26000,
        bisect_planes=bisect_planes,
        sym_kind="car",
        dims_m=(L_m, W_m, H_m),
        taubin_iters=7,
        crease_deg=28.0,
    )
    sym_hull_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    sym_hull_tris = [tuple(p.vertices) for p in obj.data.polygons if len(p.vertices) == 3]
    if len(sym_hull_tj) >= 40:
        fitted_tj = sym_hull_tj
        hw_sym = max(abs(float(sym_hull_tj[:, 0].min())), abs(float(sym_hull_tj[:, 0].max())))
        full_lo[0] = -hw_sym
        full_hi[0] = hw_sym
        y_belt = _detect_beltline_y(sym_hull_tj, hw, H_m, door_boxes)
        if H_m >= 2.15:
            y_belt = min(y_belt, H_m * 0.52)
    pruned = _prune_interior_protrusions(B, sym_hull_tj, sym_hull_tris, margin_m=0.026)
    if pruned:
        print(f"  [{vid}] pruned {pruned} poking interior faces", flush=True)
    fender_limit = _tuck_wheels_to_fenders(
        B, sym_hull_tj, hw, y_belt_est=y_belt, clearance_m=0.024, max_inward=0.26, min_x_frac=0.40, pair_axles=True
    )
    wheel_wells = [(w["pos"], w["r"]) for w in B.wheels]
    max_wy = max((wp[1] + r for wp, r in wheel_wells), default=0.72)
    n_it_before = len(B.parts["interior"].F) if B.parts.get("interior") is not None else 0
    _append_wheel_well_liners(B, wheel_wells, half_w_by_name, fender_limit, hw)
    if B.parts.get("interior") is not None and len(B.parts["interior"].F) > n_it_before:
        it_wl = B.parts["interior"]
        bvh_post = BVHTree.FromPolygons(
            [C_B2T @ v.co for v in obj.data.vertices],
            [tuple(p.vertices) for p in obj.data.polygons],
            all_triangles=False,
        )
        kf, kmat, kfc, kff, kft, kfuv, kfl = [], [], [], [], [], [], []
        for fi, f_verts in enumerate(it_wl.F):
            is_wl = fi >= n_it_before
            if is_wl:
                fc = sum((Vector(it_wl.V[vi]) for vi in f_verts), Vector((0, 0, 0))) / max(1, len(f_verts))
                if abs(fc.x) > min(hw * 0.36, 0.32) and _outside_side_silhouette(fc):
                    continue
                if abs(fc.x) > min(hw * 0.38, 0.33) and fc.y < max_wy - 0.03:
                    fwd = Vector((0.0, 0.0, 1.0 if fc.z >= 0.0 else -1.0))
                    h_hi = bvh_post.ray_cast(Vector((fc.x, fc.y + 0.055, fc.z)) + fwd * 0.01, fwd, 2.5)[0]
                    h_lo = bvh_post.ray_cast(Vector((fc.x, max(0.08, fc.y - 0.055), fc.z)) + fwd * 0.01, fwd, 2.5)[0]
                    if h_hi is None or h_lo is None:
                        continue
            kf.append(f_verts)
            if fi < len(it_wl.fmat): kmat.append(it_wl.fmat[fi])
            if fi < len(it_wl.fc): kfc.append(it_wl.fc[fi])
            if fi < len(it_wl.ff): kff.append(it_wl.ff[fi])
            if fi < len(it_wl.ft): kft.append(it_wl.ft[fi])
            if fi < len(it_wl.fuv): kfuv.append(it_wl.fuv[fi])
            if fi < len(it_wl.flamp): kfl.append(it_wl.flamp[fi])
        it_wl.F = kf
        if it_wl.fmat: it_wl.fmat = kmat
        if it_wl.fc: it_wl.fc = kfc
        if it_wl.ff: it_wl.ff = kff
        if it_wl.ft: it_wl.ft = kft
        if it_wl.fuv: it_wl.fuv = kfuv
        if it_wl.flamp: it_wl.flamp = kfl
    # Seal interior floor underside (-Y) after turntable slab strip & poking-face prune so EV seats never show in BOTTOM
    if it_part is not None and it_part.V and y_tray_cut > 0.0:
        iv_arr = np.asarray(it_part.V, dtype=np.float32)
        fl_x = min(hw * 0.64, float(np.percentile(np.abs(iv_arr[:, 0]), 92)))
        fl_z0 = float(np.percentile(iv_arr[:, 2], 4))
        fl_z1 = float(np.percentile(iv_arr[:, 2], 96))
        fl_y = max(y_tray_cut + 0.015, float(iv_arr[:, 1].min()) - 0.005)
        if fl_x > 0.30 and (fl_z1 - fl_z0) > 0.80:
            vb = len(it_part.V)
            it_part.V.extend([
                (-fl_x, fl_y, fl_z0),
                (fl_x, fl_y, fl_z0),
                (fl_x, fl_y, fl_z1),
                (-fl_x, fl_y, fl_z1),
            ])
            it_part.F.append([vb, vb + 1, vb + 2, vb + 3])
            if it_part.fmat is not None:
                it_part.fmat.append("matte" if "matte" in (it_part.fmat or []) else (it_part.fmat[0] if it_part.fmat else "matte"))
            if it_part.fc is not None:
                it_part.fc.append((0.065, 0.070, 0.078, 0.92, 0.08))
            if it_part.ft is not None:
                it_part.ft.append(it_part.ft[0] if it_part.ft else None)
            if it_part.fuv is not None:
                it_part.fuv.append(None)
            if it_part.ff is not None:
                it_part.ff.append(it_part.ff[0] if it_part.ff else False)
            if it_part.flamp is not None:
                it_part.flamp.append(0)
    if it_part is not None and it_part.V and wheel_wells:
        # Low cars: the cabin floor hung below the sills as a slab between the wheels
        z_ax = [wp[2] for wp, _r in wheel_wells]
        sills = sym_hull_tj[(np.abs(sym_hull_tj[:, 0]) > hw * 0.70) & (sym_hull_tj[:, 1] < H_m * 0.35)]
        zb = np.linspace(min(z_ax) + 0.55, max(z_ax) - 0.55, 9)
        lows = [sills[(sills[:, 2] >= a) & (sills[:, 2] < b), 1] for a, b in zip(zb[:-1], zb[1:])]
        lows = [float(y.min()) for y in lows if len(y)]
        if lows:
            y_floor = float(np.median(lows)) + 0.015
            # squeezed, not flattened: two layers on one plane would flicker
            y_low, y_keep = min(v[1] for v in it_part.V), y_floor + 0.05
            if y_low < y_floor:
                k = (y_keep - y_floor) / (y_keep - y_low)
                it_part.V = [(v[0], y_keep - k * (y_keep - v[1]), v[2]) if v[1] < y_keep and (min(z_ax) < v[2] < max(z_ax) or abs(v[0]) < hw * 0.66) else v for v in it_part.V]
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = extract_6panel_and_project(
        obj,
        vid,
        views_dir,
        body_hex,
        finish=finish,
        albedo_size=albedo_size,
        map_size=map_size,
        proj_lo=full_lo,
        proj_hi=full_hi,
        paintpbr_info=paintpbr_info,
        fit_params=fit_params,
        debug_sub=debug_sub or vid,
        livery=st.get("livery"),
    )
    if st.get("beacons"):
        _add_beacons(B, obj)
    bpy.data.objects.remove(obj, do_unlink=True)

    dbg_tag = debug_sub or vid
    albedo_arr = None
    albedo_png = MAPS_DIR / dbg_tag / "albedo.png"
    if albedo_png.exists():
        albedo_arr = p6.load_rgba(albedo_png)[:, :, :3]

    body_c = np.array(_hex_to_rgb01(body_hex), dtype=np.float32)
    body_chroma = float(body_c.max() - body_c.min())
    body_sat = float(body_chroma / max(float(body_c.max()), 1e-4))
    is_colored_body = (body_chroma > 0.12) and (body_sat > 0.22)
    # Exclude wide SUV mirrors (e.g. Ford Everest W_m=1.92m vs 1.56m cabin) when gating side windows
    belt_pts = fitted_tj[(fitted_tj[:, 1] >= y_belt * 0.72) & (fitted_tj[:, 1] <= y_belt * 1.08)]
    body_hw = float(np.percentile(np.abs(belt_pts[:, 0]), 92)) if len(belt_pts) >= 40 else hw
    glass_hw = min(hw, max(hw * 0.72, body_hw))
    x_pillar_g = glass_hw * 0.67
    y_ws_max = H_m * 0.84 if H_m >= 2.15 else min(y_roof_glass - 0.016, H_m * 0.925)
    y_rw_max = min(y_roof_glass - 0.028, H_m * 0.912)
    all_door_zs = [(blo[2], bhi[2]) for k, (blo, bhi) in door_boxes.items() if k.startswith("door_")]
    z_side_min = min((z0 for z0, _ in all_door_zs), default=-L_m * 0.25) + 0.04
    z_side_max = max((z1 for _, z1 in all_door_zs), default=L_m * 0.16) - 0.04
    # (a cab over the axle has its windscreen right at the nose)
    z_ws_f = L_m * 0.475 if st.get("cabover_mini") else min(L_m * 0.39, max(z_side_max + 0.88, L_m * 0.36))
    z_ws_r = max(-0.20, z_side_max - 0.68)
    z_rw_b = max(-L_m * 0.47, min(-L_m * 0.45, z_side_min - 0.95))
    z_rw_f = min(0.20, z_side_min + 0.10)
    # Include fixed rear quarter windows behind front doors (2-door SUVs/hatchbacks like VF3)
    # without slicing into rear curved D-pillar structural trim on large SUVs
    z_side_glass_b = max(z_rw_b + 0.13, min(z_side_min - 0.04, -L_m * 0.335))
    z_side_glass_f = min(z_ws_f - 0.10, max(z_side_max, z_ws_r + 0.04))

    screen = _screen_outline(st, H_m)

    def _is_glass_point(
        vx: float,
        vy: float,
        vz: float,
        vnx_abs: float,
        vny_abs: float,
        vnz: float,
        u_val: float,
        v_val: float,
    ) -> bool:
        if screen and vz > 0.0 and vnz > 0.30 and vy > screen[0][1] - 0.10:
            return _in_convex(screen, vx, vy)
        ws_y_min = (y_belt - 0.08) if (1.80 <= H_m < 2.15) else (y_belt + 0.015)
        if vy < ws_y_min or vy > max(y_roof_glass, y_ws_max) or abs(vx) > glass_hw * 0.90:
            return False
        x_slope = (glass_hw * 0.86) - 0.06 * max(0.0, vy - y_belt)
        in_ws = (
            (z_ws_r <= vz <= z_ws_f - 0.020)
            and (vy <= y_ws_max)
            and abs(vx) < min(x_slope - 0.035, glass_hw * 0.79)
            and (vnz > 0.34)
            and (vnx_abs < 0.44)
            and (0.03 < vny_abs < (0.86 if H_m >= 2.15 else 0.93))
        )
        in_rw = (
            (z_rw_b + 0.020 <= vz <= z_rw_f)
            and (y_belt + 0.015 <= vy <= y_rw_max)
            and abs(vx) < min(x_slope - 0.045, glass_hw * 0.74)
            and (vnz < -0.42)
            and (vnx_abs < 0.36)
            and (0.04 < vny_abs < 0.84)
        )
        is_quarter = vz < z_side_min
        max_side_y = min(y_roof_glass - 0.025, y_belt + 0.82 * max(0.20, y_roof_glass - y_belt)) if is_quarter else (y_roof_glass - 0.020)
        max_side_ny = 0.38 if is_quarter else 0.56
        min_side_x = x_pillar_g + (0.018 if is_quarter else 0.008)
        in_side = (
            (z_side_glass_b <= vz <= z_side_glass_f)
            and abs(vx) > min_side_x
            and (y_belt + 0.015 <= vy <= max_side_y)
            and (vny_abs < max_side_ny)
            and (vnx_abs > 0.50)
        )
        if not (in_ws or in_rw or in_side):
            return False
        if st.get("frosted_rear") and not in_ws:
            return False  # film on the panes, or a small window in a ribbed cab wall: painted, not see-through (nor are slivers of a door pane)
        if albedo_arr is not None:
            ih, iw = albedo_arr.shape[:2]
            col = albedo_arr[min(ih - 1, max(0, int((1.0 - v_val) * (ih - 1)))), min(iw - 1, max(0, int(u_val * (iw - 1))))]
            mx, mn = float(col.max()), float(col.min())
            sat = (mx - mn) / max(mx, 1e-4)
            lum = float(0.2126 * col[0] + 0.7152 * col[1] + 0.0722 * col[2])
            deep_win = (in_ws or in_rw) and abs(vx) < min(x_slope - 0.055, glass_hw * 0.72) and (ws_y_min + 0.005 <= vy <= y_ws_max - 0.010) and (0.03 < vny_abs < 0.92)
            inner_core = (in_ws or in_rw) and abs(vx) < min(x_slope - 0.065, glass_hw * 0.67) and (ws_y_min + 0.010 <= vy <= y_ws_max - 0.032) and (0.03 < vny_abs < 0.90)
            # Inside deep front/rear glass, preserve shadows & studio glare; only filter outer perimeter gasket borders
            if lum < (0.015 if deep_win else 0.14):
                return False
            if (not deep_win) and (lum > 0.78 and sat < 0.16):
                return False
            sat_lim = 0.35 if deep_win else 0.16
            dist_lim = 0.15 if deep_win else 0.25
            if is_colored_body:
                d_body = float(np.linalg.norm(col - body_c))
                if deep_win:
                    if sat > 0.32 or (d_body < 0.11 and sat > 0.18):
                        return False
                elif sat > sat_lim or d_body < dist_lim:
                    return False
            else:
                body_mean = float(body_c.mean())
                # Protect white/silver A/D-pillars & headers while allowing bright studio reflection inside inner glass core
                white_cut = 0.74 if inner_core else (0.50 if deep_win else 0.44)
                if body_mean > 0.42 and lum > white_cut and sat < 0.16:
                    return False
                if (not deep_win) and is_quarter and body_mean < 0.35 and lum > max(0.14, body_mean * 0.85):
                    return False
        return True

    # Build canonical spatial vertex IDs so conformant edge splits & 1-ring smoothing work across unwelded UV seams
    verts_l = [verts_c[i] for i in range(len(verts_c))]
    nrms_l = [nrms_c[i] for i in range(len(nrms_c))]
    uvs_l = [uvs_c[i] for i in range(len(uvs_c))]
    tris_l = [tuple(int(x) for x in t) for t in tris_c]
    sp_map: dict[tuple[int, int, int], int] = {}
    sp_of_vert: list[int] = []
    for p in verts_l:
        key = (int(round(float(p[0]) * 20000.0)), int(round(float(p[1]) * 20000.0)), int(round(float(p[2]) * 20000.0)))
        sid = sp_map.get(key)
        if sid is None:
            sid = len(sp_map)
            sp_map[key] = sid
        sp_of_vert.append(sid)
    next_sp_id = len(sp_map)

    def _v_is_glass(vi: int) -> bool:
        p = verts_l[vi]
        n = nrms_l[vi]
        uv = uvs_l[vi]
        return _is_glass_point(float(p[0]), float(p[1]), float(p[2]), abs(float(n[0])), abs(float(n[1])), float(n[2]), float(uv[0]), float(uv[1]))

    for _pass in range(3):
        v_gf = [_v_is_glass(vi) for vi in range(len(verts_l))]
        split_sp_edges: set[tuple[int, int]] = set()
        for i0, i1, i2 in tris_l:
            cnt = int(v_gf[i0]) + int(v_gf[i1]) + int(v_gf[i2])
            if 0 < cnt < 3:
                for a, b in ((i0, i1), (i1, i2), (i2, i0)):
                    sa, sb = sp_of_vert[a], sp_of_vert[b]
                    if sa != sb:
                        split_sp_edges.add((sa, sb) if sa < sb else (sb, sa))
        if not split_sp_edges:
            break
        tris_l, next_sp_id = _split_tris_at(split_sp_edges, verts_l, nrms_l, uvs_l, tris_l, sp_of_vert, next_sp_id)

    verts_c = [(float(v[0]), float(v[1]), float(v[2])) for v in verts_l]
    nrms_c = [(float(n[0]), float(n[1]), float(n[2])) for n in nrms_l]
    uvs_c = [(float(u[0]), float(u[1])) for u in uvs_l]
    tris_c = tris_l
    poly_wv = [
        [Vector(verts_c[i0]), Vector(verts_c[i1]), Vector(verts_c[i2])]
        for i0, i1, i2 in tris_l
    ]

    body_polys = []
    glass_polys = []
    part_polys = {k: [] for k in door_boxes}
    part_glass = {k: [] for k in door_boxes if k.startswith(("door_", "trunk"))}

    n_polys = len(poly_wv)
    glass_flags = [False] * n_polys
    tri_is_painted = [False] * n_polys
    v_gf_final = [_v_is_glass(vi) for vi in range(len(verts_l))]
    ih_a, iw_a = albedo_arr.shape[:2] if albedo_arr is not None else (0, 0)
    for pi, pvs in enumerate(poly_wv):
        cx = sum(p.x for p in pvs) / 3.0
        cy = sum(p.y for p in pvs) / 3.0
        cz = sum(p.z for p in pvs) / 3.0
        tri_i = tris_c[pi]
        nx_avg = abs(sum(nrms_c[ci][0] for ci in tri_i) / 3.0)
        ny_avg = abs(sum(nrms_c[ci][1] for ci in tri_i) / 3.0)
        nz_avg = sum(nrms_c[ci][2] for ci in tri_i) / 3.0
        u_m = sum(float(uvs_c[ci][0]) for ci in tri_i) / 3.0
        v_m = sum(float(uvs_c[ci][1]) for ci in tri_i) / 3.0
        if albedo_arr is not None and is_colored_body:
            col_m = albedo_arr[min(ih_a - 1, max(0, int((1.0 - v_m) * (ih_a - 1)))), min(iw_a - 1, max(0, int(u_m * (iw_a - 1))))]
            sat_m = (float(col_m.max()) - float(col_m.min())) / max(float(col_m.max()), 1e-4)
            tri_is_painted[pi] = sat_m > 0.34 or float(np.linalg.norm(col_m - body_c)) < 0.18
        c_hit = _is_glass_point(cx, cy, cz, nx_avg, ny_avg, nz_avg, u_m, v_m)
        v_cnt = int(v_gf_final[tri_i[0]]) + int(v_gf_final[tri_i[1]]) + int(v_gf_final[tri_i[2]])
        glass_flags[pi] = c_hit and (v_cnt >= 2)

    # 1-ring spatial-edge neighbor majority smooth removes isolated sawtooth teeth across UV seams cleanly
    edge_polys: dict[tuple[int, int], list[int]] = {}
    tri_edges: list[list[tuple[int, int]]] = []
    for pi, tri_i in enumerate(tris_c):
        s0, s1, s2 = sp_of_vert[tri_i[0]], sp_of_vert[tri_i[1]], sp_of_vert[tri_i[2]]
        es = [
            (s0, s1) if s0 < s1 else (s1, s0),
            (s1, s2) if s1 < s2 else (s2, s1),
            (s2, s0) if s2 < s0 else (s0, s2),
        ]
        tri_edges.append(es)
        for e in es:
            edge_polys.setdefault(e, []).append(pi)
    for _ in range(3):
        nxt_flags = list(glass_flags)
        for pi in range(n_polys):
            nbrs = [np_ for e in tri_edges[pi] for np_ in edge_polys[e] if np_ != pi]
            if len(nbrs) >= 2:
                g_cnt = sum(1 for np_ in nbrs if glass_flags[np_])
                if g_cnt * 2 > len(nbrs):
                    nxt_flags[pi] = True
                elif g_cnt * 2 < len(nbrs):
                    nxt_flags[pi] = False
        glass_flags = nxt_flags

    # Connected-component glass hole-fill & stray-speck purge over true spatial adjacency:
    # only fills small non-painted holes strictly enclosed (>=72% perimeter) inside glass windows
    tri_cy = [sum(p.y for p in pvs) / 3.0 for pvs in poly_wv]
    tri_adj = [set(np_ for e in tri_edges[pi] for np_ in edge_polys[e] if np_ != pi) for pi in range(n_polys)]
    seen = [False] * n_polys
    for start in range(n_polys):
        if seen[start]:
            continue
        target = glass_flags[start]
        comp = []
        stack = [start]
        seen[start] = True
        min_cy = tri_cy[start]
        touches_body_belt = False
        while stack:
            cur = stack.pop()
            comp.append(cur)
            if tri_cy[cur] < y_belt + 0.015:
                touches_body_belt = True
            if tri_cy[cur] < min_cy:
                min_cy = tri_cy[cur]
            for nb in tri_adj[cur]:
                if not seen[nb] and glass_flags[nb] == target:
                    seen[nb] = True
                    stack.append(nb)
        if target and len(comp) < 28:
            for pi in comp:
                glass_flags[pi] = False
        elif (not target) and (not touches_body_belt) and min_cy >= y_belt + 0.022 and len(comp) < 420:
            comp_set = set(comp)
            b_nbrs = [nb for pi in comp for nb in tri_adj[pi] if nb not in comp_set]
            border_glass_frac = (sum(1 for nb in b_nbrs if glass_flags[nb]) / len(b_nbrs)) if b_nbrs else 0.0
            painted_frac = sum(1 for pi in comp if tri_is_painted[pi]) / max(1, len(comp))
            mean_ny = sum(abs(sum(nrms_c[ci][1] for ci in tris_c[pi]) / 3.0) for pi in comp) / max(1, len(comp))
            if border_glass_frac >= 0.64 and painted_frac <= 0.45 and mean_ny < 0.84:
                for pi in comp:
                    glass_flags[pi] = True

    # Convert any leftover inner/checkerboard `_body` triangles sitting strictly behind/inside front or rear windshield hull
    # (measured on the screens alone: with the door panes in it, the box swallowed the pillars too)
    nz_poly = [sum(nrms_c[ci][2] for ci in t) / 3.0 for t in tris_c]
    ws_pts = [p for pi, pvs in enumerate(poly_wv) if glass_flags[pi] and nz_poly[pi] > 0.25 for p in pvs if z_ws_r <= p.z <= z_ws_f]
    rw_pts = [p for pi, pvs in enumerate(poly_wv) if glass_flags[pi] and nz_poly[pi] < -0.25 for p in pvs if z_rw_b <= p.z <= z_rw_f]
    for pts_win, z_lo_w, z_hi_w, min_nz_sign in ((ws_pts, z_ws_r, z_ws_f, 1), (rw_pts, z_rw_b, z_rw_f, -1)):
        if len(pts_win) < 12:
            continue
        wx_max = max(abs(p.x) for p in pts_win) - 0.035
        wy_min = min(p.y for p in pts_win) + 0.025
        wy_max = max(p.y for p in pts_win) - 0.020
        wz_min = min(p.z for p in pts_win) + 0.015
        wz_max = max(p.z for p in pts_win) - 0.015
        if wx_max <= 0.15 or wy_max <= wy_min + 0.05:
            continue
        for pi, pvs in enumerate(poly_wv):
            if glass_flags[pi]:
                continue
            cx = sum(p.x for p in pvs) / 3.0
            cy = sum(p.y for p in pvs) / 3.0
            cz = sum(p.z for p in pvs) / 3.0
            if abs(cx) < wx_max and wy_min < cy < wy_max and wz_min < cz < wz_max and not tri_is_painted[pi]:
                tri_i = tris_c[pi]
                nz_avg = sum(nrms_c[ci][2] for ci in tri_i) / 3.0
                if abs(nz_avg) > 0.12 or (nz_avg * min_nz_sign) < 0.0:
                    glass_flags[pi] = True

    for pi, pvs in enumerate(poly_wv):
        cx = sum(p.x for p in pvs) / 3.0
        cy = sum(p.y for p in pvs) / 3.0
        cz = sum(p.z for p in pvs) / 3.0
        is_g = glass_flags[pi]

        assigned = False
        for pname, (blo, bhi) in door_boxes.items():
            if pname.startswith("trunk"):
                max_w = max(abs(blo[0]), abs(bhi[0])) * 0.88
                if pname == "trunk_l":
                    x_ok = 0.0 <= cx < max_w
                elif pname == "trunk_r":
                    x_ok = -max_w < cx < 0.0
                else:
                    x_ok = abs(cx) < max_w
                tr_z_cut = max(bhi[2] - 0.04, ai_rear_min_z + 0.06)
                if x_ok and cz <= tr_z_cut and cy >= blo[1] + 0.04:
                    if is_g and pname in part_glass:
                        part_glass[pname].append(pi)
                    else:
                        part_polys[pname].append(pi)
                    assigned = True
                    break
            else:
                sx = 1 if "l" in pname.split("_")[1] else -1
                in_side = (cx > x_pillar) if sx > 0 else (cx < -x_pillar)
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

    # Glass specks go back to the panel around them: dropped, they left see-through holes in the painted windows
    for g_list, solid in [(glass_polys, body_polys)] + [(part_glass[k], part_polys[k]) for k in part_glass]:
        kept = _drop_tiny_poly_islands(g_list, tri_edges, edge_polys, min_tris=10)
        solid += sorted(set(g_list) - set(kept))
        g_list[:] = kept
    body_polys = _drop_tiny_poly_islands(body_polys, tri_edges, edge_polys, min_tris=10)
    for k in list(part_polys):
        part_polys[k] = _drop_tiny_poly_islands(part_polys[k], tri_edges, edge_polys, min_tris=10)

    B.parts["body"] = subset_raw_part(f"{vid}_body", body_polys, verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    if glass_polys:
        B.parts["glass"] = subset_raw_part(
            f"{vid}_glass", glass_polys, verts_c, nrms_c, uvs_c, tris_c, None, vert_rgba=_GLASS_VERT_RGBA
        )
    elif B.parts.get("glass") is not None:
        B.parts["glass"].F = []  # the drawn placeholder panes would float beside the generated body

    for ph in B.pivots:
        pname = ph.name
        if pname in part_polys and part_polys[pname]:
            ph.parts[f"{pname}_pbr"] = subset_raw_part(f"{vid}_{pname}_pbr", part_polys[pname], verts_c, nrms_c, uvs_c, tris_c, mat_spec)
            if pname.startswith("door_") and pname in door_boxes:
                blo, bhi = door_boxes[pname]
                sx = 1 if "l" in pname.split("_")[1] else -1
                ph.parts[f"{pname}_card"] = build_recessed_door_card(
                    f"{vid}_{pname}_card", blo, bhi, sx, y_belt, part_polys[pname], poly_wv, recess_m=0.015
                )
        if pname in part_glass and part_glass[pname]:
            ph.parts[f"{pname}_glass"] = subset_raw_part(
                f"{vid}_{pname}_glass", part_glass[pname], verts_c, nrms_c, uvs_c, tris_c, None, vert_rgba=_GLASS_VERT_RGBA
            )

    print(
        f"  [{vid}] body={len(body_polys)} glass={len(glass_polys)} "
        f"doors={ {k: len(v) for k, v in part_polys.items()} } "
        f"tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K WebP)",
        flush=True,
    )


def build_2w_photoreal(
    B,
    sp: dict,
    *,
    mesh_source: str = "auto",
    use_paintpbr: bool = True,
    albedo_size: int = 2048,
    map_size: int = 2048,
    debug_sub: str | None = None,
):
    """Build photoreal motorbike/scooter: keep crisp Blender Hard-Surface wheels/rotors/forks/bars/mirrors + AI fairing."""
    from vehicles.builders_2w import build_2w

    vid = sp["id"]
    raw_glb, paintpbr_info = resolve_vehicle_sources(vid, mesh_source=mesh_source, use_paintpbr=use_paintpbr)
    views_dir = INPUTS_DIR / vid
    if raw_glb is None or not raw_glb.exists() or not (views_dir / "left.png").exists():
        build_2w(B, sp)
        return

    L_m, W_m, H_m = [float(x) for x in sp["dims_m"]]
    paint_spec = sp["paints"][0]
    body_hex = _effective_body_hex(views_dir, paint_spec["hex"])
    finish = paint_spec.get("finish", "solid")

    obj = load_raw_mesh(raw_glb)
    strip_hy3d_base_plate(obj, two_wheeler=True)
    verts_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    is_bicycle = sp.get("category", "") == "bicycle"
    h_ov = 1.24 if vid == "yamaha_exciter" else (H_m * 1.02 if is_bicycle else H_m * 1.04)
    fitted_tj, orient_sc, fit_params = auto_orient_and_fit(
        verts_tj, views_dir, (L_m, W_m, H_m), height_override=h_ov, return_fit=True
    )
    min_orient = 0.36 if is_bicycle else 0.43
    if orient_sc < min_orient:
        print(f"  [SKIP] {vid} orient_score={orient_sc:.3f} < {min_orient:.2f} -> keeping procedural clearcoat", flush=True)
        bpy.data.objects.remove(obj, do_unlink=True)
        build_2w(B, sp)
        return

    # Refine 3D yaw/roll/X symmetry on upper 2W fairing/spine before wheelbase & blob cuts
    refine_symmetry_pose(fitted_tj, L_m, W_m, H_m, fit_params, vehicle_kind="2w")

    style_2w = sp.get("style") or {}
    is_bare_moto = sp.get("builder") == "moto_standard_retro" or bool(style_2w.get("naked"))
    build_2w(B, {**sp, "style": {**style_2w, "ai_head": True}} if is_bare_moto else sp)
    wf = next(w for w in B.wheels if w["name"] == "wheel_f")
    wr = next(w for w in B.wheels if w["name"] == "wheel_r")
    wf_pos, wf_r = wf["pos"], wf["r"]
    wr_pos, wr_r = wr["pos"], wr["r"]

    # Zero out fine Y-axis yaw skew on narrow bicycles so front/rear wheels lie collinearly on x=0
    if is_bicycle and len(fitted_tj) >= 60:
        ft_y = fitted_tj[(fitted_tj[:, 2] > wf_pos[2] * 0.50) & (fitted_tj[:, 1] >= 0.02) & (fitted_tj[:, 1] < wf_r * 0.80) & (np.abs(fitted_tj[:, 0]) < 0.12)]
        rt_y = fitted_tj[(fitted_tj[:, 2] < wr_pos[2] * 0.50) & (fitted_tj[:, 1] >= 0.02) & (fitted_tj[:, 1] < wr_r * 0.80) & (np.abs(fitted_tj[:, 0]) < 0.12)]
        if len(ft_y) >= 12 and len(rt_y) >= 12:
            df_z = float(np.median(ft_y[:, 2]) - np.median(rt_y[:, 2]))
            df_x = float(np.median(ft_y[:, 0]) - np.median(rt_y[:, 0]))
            if abs(df_z) > 0.60 and abs(df_x) > 0.004:
                yaw_fix = -math.atan2(df_x, df_z)
                yaw_fix = max(-math.radians(4.5), min(math.radians(4.5), yaw_fix))
                ym = np.asarray(Euler((0.0, yaw_fix, 0.0), "XYZ").to_matrix(), dtype=np.float32)
                fitted_tj = fitted_tj @ ym.T
                fit_params["fine_yaw_mat"] = ym

    # Anchor AI wheelbase using lower ground-contact tire patches (avoids scooter stand/exhaust Z-shift)
    f_zone = fitted_tj[(fitted_tj[:, 2] > wf_pos[2] * 0.55) & (fitted_tj[:, 1] >= 0.02) & (fitted_tj[:, 1] < wf_r * 0.72) & (np.abs(fitted_tj[:, 0]) < 0.085)]
    r_zone = fitted_tj[(fitted_tj[:, 2] < wr_pos[2] * 0.55) & (fitted_tj[:, 1] >= 0.02) & (fitted_tj[:, 1] < wr_r * 0.72) & (np.abs(fitted_tj[:, 0]) < 0.085)]
    if len(f_zone) < 20:
        f_zone = fitted_tj[(fitted_tj[:, 2] > wf_pos[2] * 0.45) & (fitted_tj[:, 1] < wf_r + 0.04) & (np.abs(fitted_tj[:, 0]) < 0.095)]
    if len(r_zone) < 20:
        r_zone = fitted_tj[(fitted_tj[:, 2] < wr_pos[2] * 0.45) & (fitted_tj[:, 1] < wr_r + 0.04) & (np.abs(fitted_tj[:, 0]) < 0.095)]
    wb_ai = 0.0
    if len(f_zone) >= 20 and len(r_zone) >= 20:
        zf_ai = float(np.median(f_zone[:, 2]))
        zr_ai = float(np.median(r_zone[:, 2]))
        wb_ai = zf_ai - zr_ai
    if wb_ai > 0.78:
        z_scale = max(0.93, min(1.07, (wf_pos[2] - wr_pos[2]) / wb_ai))
        # Clamp net rear-axle translation so noisy tires never overhang tails behind rear wheel
        wr_target_z = wr_pos[2]
        raw_shift = wr_target_z - zr_ai * z_scale
        if abs(raw_shift) > 0.075:
            wr_target_z = zr_ai * z_scale + max(-0.075, min(0.075, raw_shift))
        fitted_tj[:, 2] = (fitted_tj[:, 2] - zr_ai) * z_scale + wr_target_z
        fit_params["zr_ai"] = zr_ai
        fit_params["wr_z"] = wr_target_z
        fit_params["z_scale"] = z_scale

    # Center 2W body spine around x=0 so kickstand lean never shifts AI fairing off B.wheels/steer
    _center_symmetry_x(fitted_tj, H_m, L_m, fit_params, y_lo_frac=0.40, y_hi_frac=0.82, z_frac=0.42, max_shift=0.10)
    _refine_2w_wheel_asset(B, views_dir, is_bicycle=is_bicycle)

    full_lo = fitted_tj.min(axis=0)
    full_hi = fitted_tj.max(axis=0)
    for i, v in enumerate(obj.data.vertices):
        v.co = C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    steer_pos = Vector(B.steer["pos"]) if B.steer else Vector((0.0, 0.85, 0.36))
    rake = abs(float(B.steer["rake"][0] if isinstance(B.steer["rake"], (tuple, list)) else B.steer["rake"])) if B.steer else 0.34
    tan_rake = math.tan(rake)
    # Fine mask with a ~35 mm margin: it drops stray blobs without cutting stair steps into the frame tubes
    bike_side_mask = _build_side_silhouette_mask(views_dir, size=512, dilate_r=10) if is_bicycle else None
    has_spec_mudguard = bool((sp.get("style") or {}).get("mudguard"))
    has_spec_basket = bool((sp.get("style") or {}).get("basket"))
    has_legshield = bool((sp.get("style") or {}).get("legshield"))
    has_windscreen = bool((sp.get("style") or {}).get("windscreen"))
    is_modern_sc = bool((sp.get("style") or {}).get("modern_sc"))
    builder_2w = str(sp.get("builder") or "")
    is_scooter = is_modern_sc or (builder_2w == "scooter_classic_steel")
    # Vespa/Lambretta: one steel shield up to the bars, with the fork hidden behind it
    is_steel_sc = is_scooter and not is_modern_sc
    is_moto_tank = builder_2w in ("moto_sport_adv", "moto_standard_retro")
    is_underbone = builder_2w == "underbone_cub_wave"
    # Classic Vespa and Lambretta: their wide shield reaches the bars, so the procedural head stays there
    is_classic_steel = is_steel_sc and vid.startswith(("moto_vespa_", "moto_lambretta_"))
    keep_ai_head = (is_underbone or (is_scooter and not is_classic_steel)) and not has_windscreen
    grip_lo_y = steer_pos.y + 0.62
    grip_z_med = float(wf_pos[2]) - 0.35
    st_pre = B.parts.get("steer")
    if (not is_bicycle) and st_pre and st_pre.V:
        g_pts = [(float(v[1]), float(v[2])) for v in st_pre.V if abs(float(v[0])) > 0.20]
        if g_pts:
            grip_lo_y = max(steer_pos.y + 0.62, min(p[0] for p in g_pts) - 0.025)
            grip_z_med = float(np.median([p[1] for p in g_pts]))

    # Strip ALL AI wheel/tire/disc blobs AND ALL AI telescopic fork, handlebar & mirror blobs
    # so crisp Blender Hard-Surface B.wheels (alloy rims, grooved dark rubber tires, perforated rotors)
    # and B.parts["steer"] (forks, handlebars, levers, mirrors) attach cleanly onto the AI fairing!
    def _in_2w_blobs(pts_v) -> bool:
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        # Ground contact shadow / center-stand slab beneath scooter floorboards (never real body < 6.2cm)
        if c.y < 0.062 and abs(c.x) < 0.24 and (wr_pos[2] - 0.15 < c.z < wf_pos[2] + 0.15):
            return True
        if is_bicycle:
            if _point_outside_side_mask(c, full_lo, full_hi, bike_side_mask, size=512):
                return True
            if c.y < 0.46 and (wr_pos[2] - 0.15 < c.z < wf_pos[2] + 0.15):
                if abs(c.x) > 0.085 or (abs(c.x) > 0.045 and abs(c.z) < 0.24):
                    return True
            # Strip dark AI front-fender mudflap wing trailing behind lower front wheel (6-7 o'clock)
            dr_f_low = math.hypot(c.y - wf_pos[1], c.z - wf_pos[2])
            if (abs(c.x) < 0.085) and (c.y < wf_pos[1] - 0.04) and (wf_pos[2] - wf_r * 1.15 < c.z < wf_pos[2] - wf_r * 0.35) and (dr_f_low > wf_r + 0.015):
                return True
            # Strip the leftover arc of a slightly larger AI front tyre between the wheel and the down tube
            if (not has_spec_mudguard) and wf_r <= dr_f_low < wf_r + 0.052 and c.z < wf_pos[2] and c.y < wf_pos[1] + wf_r * 0.62:
                return True
            # Strip solid/chopped AI front basket blob around procedural wire basket while keeping frame head tube intact
            if has_spec_basket and (c.y > wf_pos[1] + wf_r * 0.80) and (c.z > wf_pos[2] * 0.35) and (abs(c.z - wf_pos[2]) < 0.34) and (abs(c.x) < 0.26):
                if abs(c.x) > 0.048 or c.z > wf_pos[2] * 0.66:
                    return True
        if vid == "bike_giant_atx":
            # Slices of the AI tyres, larger than ours; between 44 and 58 degrees the seat stay passes through the band
            for w_p, w_r in ((wf_pos, wf_r), (wr_pos, wr_r)):
                dr_t = math.hypot(c.y - w_p[1], c.z - w_p[2]) / w_r
                deg = math.degrees(math.atan2(c.y - w_p[1], (c.z - w_p[2]) * (-1.0 if w_p is wf_pos else 1.0)))
                if abs(c.x) < 0.06 and 0.98 < dr_t < 1.24 and (w_p is wf_pos and deg < 75.0 and c.z < w_p[2] or w_p is wr_pos and (58.0 < deg < 150.0 or 22.0 < deg < 44.0 and dr_t < 1.14)):
                    return True
        if builder_2w == "moped_vintage":
            # The AI's own front fender behind ours: its wheel sat a little further back than the axle we build
            dr_m = math.hypot(c.y - wf_pos[1], c.z - wf_pos[2])
            if abs(c.x) < 0.075 and wf_r < dr_m < wf_r * 1.44 and c.z < wf_pos[2] - wf_r * 0.45 and c.y < wf_pos[1] + wf_r * 1.12:
                return True
        # Front wheel hub & tire blobs (keep tight X/radius on cub legshields so outer apron wings stay intact)
        fw_x_lim = 0.075 if has_legshield else 0.19
        fw_r_pad = 0.032 if (is_bicycle or has_legshield) else 0.080
        if abs(c.x) <= fw_x_lim:
            if math.hypot(c.y - wf_pos[1], c.z - wf_pos[2]) < (wf_r + fw_r_pad) and c.y < (wf_pos[1] + wf_r + 0.040):
                return True
        # Rear wheel hub/disc/chain blobs: widen +X to +0.235 while preserving -X exhaust muffler (x < -0.142)
        dr_r = math.hypot(c.y - wr_pos[1], c.z - wr_pos[2])
        # Bicycle seat stays & chain stays run beside the rear wheel: off the tyre/spoke plane, ahead of and above the axle
        if is_bicycle and 0.022 < abs(c.x) < 0.085 and 0.055 < dr_r < wr_r + 0.05 and c.z > wr_pos[2] and c.y > wr_pos[1] - 0.045:
            # Keep only the two stay corridors, so no slice of the AI tyre, spokes or derailleur survives
            stay_deg = math.degrees(math.atan2(c.y - wr_pos[1], c.z - wr_pos[2]))
            if (abs(c.x) > 0.028 or dr_r < wr_r * 0.80) and (42.0 < stay_deg < 64.0 or c.y < wr_pos[1] + 0.03):
                return False
        if (-0.142 <= c.x <= 0.235) and dr_r < (wr_r + (0.042 if is_bicycle else 0.078)) and c.y < (wr_pos[1] + wr_r - 0.005):
            return True
        if abs(c.x) <= 0.235 and dr_r < (wr_r + 0.088) and c.y < max(0.088, wr_pos[1] - wr_r * 0.35):
            return True
        if abs(c.x) <= 0.16 and dr_r < (wr_r + 0.18) and c.y < (wr_pos[1] + wr_r * 0.94) and c.z < wr_pos[2] - wr_r * 0.30:
            return True
        if is_bicycle and not has_spec_mudguard:
            # Strip bare-MTB hallucinated rear/front mudguards above wheel arcs while keeping saddle & frame tubes
            if (wr_r * 0.96 <= dr_r <= wr_r * 1.40) and (wr_pos[1] + 0.04 < c.y < wr_pos[1] + wr_r + 0.12) and (c.z < wr_pos[2] + 0.12):
                return True
            dr_f = math.hypot(c.y - wf_pos[1], c.z - wf_pos[2])
            if (wf_r * 0.96 <= dr_f <= wf_r * 1.38) and (wf_pos[1] + 0.04 < c.y < wf_pos[1] + wf_r + 0.12) and (c.z > wf_pos[2] - 0.14):
                return True
        # Upper handlebar stalks, mirrors, grips & levers above fairing crown; preserve fuel tanks on sport/ADV/standard bikes
        fork_line_z = wf_pos[2] + (wf_pos[1] - c.y) * tan_rake
        if is_moto_tank:
            # Strip outward handlebar grips, levers & mirrors without carving into the fuel tank or upper fairing nose
            if abs(c.x) > 0.20 and c.y > (grip_lo_y - 0.06) and c.z > (grip_z_med - 0.16):
                return True
            if c.y > (grip_lo_y + (0.015 if has_windscreen else 0.05)) and c.z > (grip_z_med - 0.10):
                return True
            # Lower telescopic fork tubes strictly below upper fairing/headlight nose
            if abs(c.x) <= 0.105 and c.y < (wf_pos[1] + wf_r * 1.18) and c.z > (fork_line_z - 0.035):
                return True
            return False
        cut_bar_y = grip_lo_y if is_scooter else (steer_pos.y + 0.62)
        keep_neck = (not is_bicycle) and abs(c.x) < 0.068 and (c.y <= cut_bar_y + 0.05) and (wf_pos[2] - 0.38 <= c.z <= wf_pos[2] - 0.10)
        # Maxi-scooters: the fairing ahead of the bars rises to meet the windscreen
        keep_neck |= is_scooter and has_windscreen and c.y <= cut_bar_y + 0.07 and c.z > grip_z_med + 0.09
        # Headlight, bar cover and dash come from the sheet; only the grips, levers and mirrors beside them are procedural
        keep_neck |= keep_ai_head and abs(c.x) < 0.17 and c.y <= cut_bar_y + 0.17 and c.z > grip_z_med - 0.17
        if (not keep_neck) and c.y > cut_bar_y and c.z > (steer_pos.z - 0.45):
            return True
        # Keep upper flared cream legshield apron wings intact on step-through cubs
        apron_top = (grip_lo_y - 0.04) if is_scooter else wf_pos[1] + wf_r * (1.72 if has_legshield else 1.45)
        if abs(c.x) > 0.145 and c.y > apron_top and c.z > 0.02:
            return True
        # Lower front fork & front fender zone around steering axis (keep fixed scooter front noses & cub wings intact)
        fk_x_lim = 0.072 if has_legshield else (0.075 if is_scooter else 0.13)
        fk_y_lim = wf_pos[1] + wf_r * (1.14 if is_scooter else 1.45)
        if abs(c.x) <= fk_x_lim and c.y < fk_y_lim and c.z > (fork_line_z - 0.035):
            return True
        return False

    clean_smooth_decimate(
        obj,
        _in_2w_blobs,
        target_tris=22000,
        sym_kind="2w",
        dims_m=(L_m, W_m, H_m),
        taubin_iters=6,
        crease_deg=34.0,
    )
    post_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32) if len(obj.data.vertices) >= 40 else fitted_tj
    # Keep X projection span symmetric around x=0 matching front.png handlebar width
    half_span_2w = 0.5 * float(full_hi[0] - full_lo[0])
    full_lo[0] = -half_span_2w
    full_hi[0] = half_span_2w

    # Strip protruding bare upper fork/stem quads on enclosed scooters & bridge steering-stem gap cleanly on classic cubs/bikes
    st_asset = B.parts.get("steer")
    # The headlamp lens is what glows at night: keep it as a small bulb set into the sheet's own headlight
    bulb = {i for fi, face in enumerate(st_asset.F) if fi < len(st_asset.flamp) and st_asset.flamp[fi] == 1 for i in face} if (keep_ai_head or is_bare_moto) and st_asset else set()
    if bulb:
        ids = sorted(bulb)
        sv_chk = np.array(st_asset.V, dtype=np.float32)
        gz_med = grip_z_med
        ctr = sv_chk[ids].mean(axis=0) - np.array([0.0, 0.035, 0.0])  # the sheets draw the headlight lower than the old box head
        dy_b = 0.035
        if is_bare_moto:  # a bare headlight is the foremost point under the bars
            band = post_tj[(np.abs(post_tj[:, 0]) < 0.05) & (post_tj[:, 1] > ctr[1] - 0.22) & (post_tj[:, 1] < ctr[1] + 0.05)]
            if len(band):
                y_l = float(band[np.argmax(band[:, 2]), 1])
                dy_b += float(ctr[1]) - y_l
                ctr[1] = y_l
        near = post_tj[(np.abs(post_tj[:, 0]) < 0.05) & (np.abs(post_tj[:, 1] - ctr[1]) < 0.03) & (post_tj[:, 2] > gz_med)]
        if len(near):
            front = float(near[:, 2].max()) + 0.002
            z_top = float(sv_chk[ids, 2].max())
            for i in ids:
                st_asset.V[i] = Vector((ctr[0] + (sv_chk[i][0] - ctr[0]) * 0.4, ctr[1] + (sv_chk[i][1] - dy_b - ctr[1]) * 0.35, front + (sv_chk[i][2] - z_top) * 0.4))
        else:
            bulb = set()
    if (is_scooter or is_underbone) and st_asset and st_asset.F:
        sv_chk = np.array(st_asset.V, dtype=np.float32)
        gz_vals = [float(v[2]) for v in sv_chk if abs(float(v[0])) > 0.20]
        gz_med = float(np.median(gz_vals)) if gz_vals else float(wf_pos[2]) - 0.35
        apron_fork_lo = wf_pos[1] + wf_r * (1.50 if is_underbone else 1.05)
        if is_steel_sc or is_underbone:
            # Shorten the long fork tubes along their rake so they end under the front fender
            for face in st_asset.F:
                pts_f = sv_chk[np.asarray(face)]
                if np.abs(pts_f[:, 0]).max() < 0.115 and pts_f[:, 1].min() < apron_fork_lo < pts_f[:, 1].max() - 0.08:
                    for i in face:
                        dy = float(sv_chk[i][1]) - apron_fork_lo
                        if dy > 0:
                            st_asset.V[i] = Vector((float(sv_chk[i][0]), apron_fork_lo, float(sv_chk[i][2]) + dy * tan_rake))
            sv_chk = np.array(st_asset.V, dtype=np.float32)
        keep_st = []
        for fi, face in enumerate(st_asset.F):
            pts_f = sv_chk[np.asarray(face)]
            ymin_f, ymax_f = float(pts_f[:, 1].min()), float(pts_f[:, 1].max())
            cx_f = float(np.abs(pts_f[:, 0]).mean())
            cz_f = float(pts_f[:, 2].mean())
            # Strip bare central steering stem quads, enclosed upper twin fork tubes/boots,
            # and protruding forward horizontal triple-clamp bars on long maxi-scooters
            is_stem_quad = (ymax_f - ymin_f > 0.14) and (ymin_f < grip_lo_y - 0.12) and (cx_f < 0.06) and (cz_f > gz_med + 0.12)
            is_upper_fork = (cx_f < 0.095) and (cz_f > gz_med + 0.08) and (ymin_f > apron_fork_lo) and (ymin_f < grip_lo_y - 0.06)
            is_fwd_bar = (cz_f > gz_med + 0.14) and (ymin_f > apron_fork_lo) and (ymax_f < grip_lo_y + 0.08)
            is_proc_head = keep_ai_head and np.abs(pts_f[:, 0]).max() <= 0.19 and pts_f[:, 1].mean() > grip_lo_y - 0.12 and cz_f > gz_med - 0.10
            if (is_stem_quad or is_upper_fork or is_fwd_bar or is_proc_head) and not bulb.issuperset(face):
                continue
            keep_st.append(fi)
        if len(keep_st) < len(st_asset.F):
            st_asset.F = [st_asset.F[i] for i in keep_st]
            for attr in ("fmat", "fc", "ft", "fuv", "ff", "flamp"):
                seq = getattr(st_asset, attr, None)
                if seq is not None and len(seq) >= max(keep_st, default=0) + 1:
                    setattr(st_asset, attr, [seq[i] for i in keep_st])
    if st_asset and st_asset.V and (not is_bicycle) and (not is_scooter):
        sv_arr = np.array(st_asset.V, dtype=np.float32)
        upper_sv = sv_arr[(sv_arr[:, 1] > steer_pos.y + 0.52) & (np.abs(sv_arr[:, 0]) < 0.06)]
        if len(upper_sv) >= 8:
            st_base_y = float(upper_sv[:, 1].min())
            st_base_z = float(np.median(upper_sv[upper_sv[:, 1] <= st_base_y + 0.04, 2]))
            apron_neck = [v for v in (post_tj if len(obj.data.vertices) >= 40 else fitted_tj)
                          if abs(float(v[0])) < 0.09 and (st_base_z - 0.14 <= float(v[2]) <= st_base_z + 0.12) and float(v[1]) >= st_base_y - 0.18]
            ap_top_y = max((float(v[1]) for v in apron_neck), default=st_base_y - 0.08)
            gap_h = st_base_y - ap_top_y
            if gap_h > -0.02:
                y_bot = min(ap_top_y - 0.045, st_base_y - 0.09)
                y_top = st_base_y + 0.030
                z_bot = st_base_z + (st_base_y - y_bot) * tan_rake * 0.55
                z_top = st_base_z
                r_col = 0.018 if is_modern_sc else 0.026
                n_seg = 10
                v_base_idx = len(st_asset.V)
                for yi, zi, rad in ((y_bot, z_bot, r_col * 1.18), (y_top, z_top, r_col)):
                    for si in range(n_seg):
                        ang = 2.0 * math.pi * si / n_seg
                        st_asset.V.append((rad * math.cos(ang), yi, zi + rad * math.sin(ang)))
                for si in range(n_seg):
                    sn = (si + 1) % n_seg
                    a0, a1 = v_base_idx + si, v_base_idx + sn
                    b0, b1 = v_base_idx + n_seg + si, v_base_idx + n_seg + sn
                    st_asset.F.append([a0, b0, b1, a1])
                    if st_asset.fmat is not None:
                        st_asset.fmat.append("plastic_black" if "plastic_black" in (st_asset.fmat or []) else (st_asset.fmat[0] if st_asset.fmat else "matte"))
                    if st_asset.fc is not None:
                        st_asset.fc.append((0.022, 0.024, 0.028, 0.62, 0.08))
                    if st_asset.ft is not None:
                        st_asset.ft.append(0)
                    if st_asset.fuv is not None:
                        st_asset.fuv.append([(0.5, 0.5)] * 4)
                    if st_asset.ff is not None:
                        st_asset.ff.append(False)
                    if st_asset.flamp is not None:
                        st_asset.flamp.append(False)
        # Align bicycle crank arm phase & handlebar span with top.png silhouette
    if is_bicycle and B.crank and (views_dir / "top.png").exists():
        m_top_c = _view_mask_64(views_dir / "top.png", size=128, view="top")
        if m_top_c is not None and np.any(m_top_c):
            yt_c, xt_c = np.where(m_top_c)
            y0_c, y1_c = int(yt_c.min()), int(yt_c.max())
            x0_c, x1_c = int(xt_c.min()), int(xt_c.max())
            cy_c = 0.5 * (y0_c + y1_c)
            sy_c = max(1, y1_c - y0_c)
            sx_c = max(1, x1_c - x0_c)
            up_xs = xt_c[(yt_c < cy_c - 0.10 * sy_c) & (yt_c > cy_c - 0.34 * sy_c) & (xt_c > x0_c + 0.34 * sx_c) & (xt_c < x0_c + 0.68 * sx_c)]
            lo_xs = xt_c[(yt_c > cy_c + 0.10 * sy_c) & (yt_c < cy_c + 0.34 * sy_c) & (xt_c > x0_c + 0.34 * sx_c) & (xt_c < x0_c + 0.68 * sx_c)]
            if len(up_xs) >= 6 and len(lo_xs) >= 6:
                up_frac = float((up_xs.mean() - x0_c) / sx_c)
                lo_frac = float((lo_xs.mean() - x0_c) / sx_c)
                # Left bike pedal (+X, lower row) is forward in top.png iff lo_frac < up_frac - 0.04
                l_ped_z = float(B.crank["pedals"]["L"][2])
                if (lo_frac - up_frac) * l_ped_z > 0.002:
                    arm_r = float(B.crank["arm_r"])
                    ca = B.crank["crank_asset"]
                    ca.V = [
                        (float(v[0]), -float(v[1]), -float(v[2]))
                        if (abs(float(v[2])) <= arm_r + 0.045 and abs(float(v[1])) <= arm_r + 0.045)
                        else tuple(float(c) for c in v)
                        for v in ca.V
                    ]
                    for pk in ("L", "R"):
                        px, py, pz = B.crank["pedals"][pk]
                        B.crank["pedals"][pk] = (float(px), -float(py), -float(pz))

    if st_asset and st_asset.V and is_bicycle:
        max_bx = max(abs(float(v[0])) for v in st_asset.V)
        top_bar_lim = W_m * 0.505
        if max_bx > top_bar_lim + 0.015:
            sx_k = top_bar_lim / max_bx
            st_asset.V = [(float(v[0]) * sx_k if float(v[1]) > H_m * 0.65 else float(v[0]), float(v[1]), float(v[2])) for v in st_asset.V]
        if has_spec_basket:
            # Slide front wire basket lattice slightly forward over front wheel hub & add dense chrome mesh floor tray
            from vehicles.core import sweep

            b_z_lim = wf_pos[2] * 0.50
            b_y_lo, b_y_hi = wf_pos[1] + wf_r * 0.72, H_m * 0.88
            st_asset.V = [
                (float(v[0]), float(v[1]), float(v[2]) + 0.080)
                if (float(v[2]) > b_z_lim and b_y_lo <= float(v[1]) <= b_y_hi and abs(float(v[0])) < 0.22)
                else tuple(float(c) for c in v)
                for v in st_asset.V
            ]
            bsk_v = [v for v in st_asset.V if float(v[2]) > b_z_lim + 0.080 and b_y_lo <= float(v[1]) <= b_y_hi and abs(float(v[0])) < 0.22]
            if bsk_v:
                by_fl = min(float(v[1]) for v in bsk_v) + 0.004
                bz_c = 0.5 * (min(float(v[2]) for v in bsk_v) + max(float(v[2]) for v in bsk_v))
                for xb in (-0.104, -0.078, -0.052, -0.026, 0.0, 0.026, 0.052, 0.078, 0.104):
                    st_asset.add(sweep([(xb, by_fl, bz_c - 0.082), (xb, by_fl, bz_c + 0.082)], 0.0080, 4), "chrome")
                for zb in (-0.072, -0.048, -0.024, 0.0, 0.024, 0.048, 0.072):
                    st_asset.add(sweep([(-0.114, by_fl, bz_c + zb), (0.114, by_fl, bz_c + zb)], 0.0080, 4), "chrome")
        m_top_b = None if has_spec_basket else _view_mask_64(views_dir / "top.png", size=128, view="top")
        if m_top_b is not None and np.any(m_top_b):
            yt_b, xt_b = np.where(m_top_b)
            x0_t, x1_t = int(xt_b.min()), int(xt_b.max())
            span_t = max(1, x1_t - x0_t)
            c_lo = x0_t + int(0.14 * span_t)
            c_hi = x0_t + int(0.54 * span_t)
            best_span, best_c = 0, (c_lo + c_hi) // 2
            for cc in range(c_lo, min(128, c_hi + 1)):
                rs = np.where(m_top_b[:, cc])[0]
                if len(rs):
                    sp_c = int(rs.max() - rs.min())
                    if sp_c > best_span:
                        best_span = sp_c
                        best_c = cc
            if best_span >= 12:
                in_bar_frac = (best_c - x0_t) / span_t
                sv_b = np.array(st_asset.V, dtype=np.float32)
                grip_pts = sv_b[(sv_b[:, 1] > H_m * 0.68) & (np.abs(sv_b[:, 0]) > 0.16)]
                if len(grip_pts) >= 4:
                    cur_bar_z = float(np.median(grip_pts[:, 2]))
                    z_front = wf_pos[2] + wf_r
                    z_rear = wr_pos[2] - wr_r
                    z_bar_target = z_front - in_bar_frac * (z_front - z_rear)
                    if has_spec_basket:
                        # On basket city bikes, clamp mild forward basket shift cleanly to match top/bottom views
                        dz_bar = max(0.0, min(0.065, z_bar_target - cur_bar_z))
                    else:
                        dz_bar = max(-0.18, min(0.18, z_bar_target - cur_bar_z))
                    if (not has_spec_basket) and has_spec_mudguard:
                        dz_bar = 0.165
                        y_crown = H_m * 0.83
                        y_bar_hi = H_m * 0.905
                    else:
                        y_crown = wf_pos[1] + wf_r + 0.03
                        y_bar_hi = max(y_crown + 0.14, H_m * 0.72)
                    if abs(dz_bar) > 0.015:
                        new_v = []
                        for vx, vy, vz in st_asset.V:
                            ty = max(0.0, min(1.0, (float(vy) - y_crown) / (y_bar_hi - y_crown)))
                            new_v.append((float(vx), float(vy), float(vz) + dz_bar * ty))
                        st_asset.V = new_v
                        for ak in ("grip_l", "grip_r"):
                            if ak in B.anchors:
                                ax, ay, az = B.anchors[ak]
                                B.anchors[ak] = (ax, ay, round(float(az) + dz_bar, 4))
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = extract_6panel_and_project(
        obj,
        vid,
        views_dir,
        body_hex,
        finish=finish,
        albedo_size=albedo_size,
        map_size=map_size,
        proj_lo=full_lo,
        proj_hi=full_hi,
        paintpbr_info=paintpbr_info,
        fit_params=fit_params,
        debug_sub=debug_sub or vid,
    )
    bpy.data.objects.remove(obj, do_unlink=True)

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

    tri_edges_2w, edge_polys_2w = _build_spatial_tri_adjacency(verts_c, tris_c)
    # On bicycles a detached island is a leftover arc of the AI tyre or drivetrain, never a frame part
    min_isl = max(10, len(poly_wv) // 40) if is_bicycle else 10
    body_polys = _drop_tiny_poly_islands(list(range(len(poly_wv))), tri_edges_2w, edge_polys_2w, min_tris=min_isl)
    if is_bicycle:
        body_polys = _drop_loose_islands(vid, body_polys, poly_wv, tri_edges_2w, edge_polys_2w, y_min=0.60 * H_m)
        _drop_loose_steer(vid, B, [v for pi in body_polys for v in poly_wv[pi]])

    B.parts["body"] = subset_raw_part(f"{vid}_body", body_polys, verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    # Bake exact OEM body paint & clearcoat ORM onto tinted procedural `steer` faces (`ft == 1`)
    # so the Hard-Surface front fender & headlamp cowl match the AI body instead of staying untinted white.
    st_asset = B.parts.get("steer")
    if st_asset and st_asset.ft:
        bc_srgb = list(_hex_to_rgb01(body_hex))
        dbg_alb = MAPS_DIR / (debug_sub or vid) / "albedo.png"
        if dbg_alb.exists():
            arr_a = p6.load_rgba(dbg_alb)[:, :, :3]
            mx_a = arr_a.max(axis=2)
            mn_a = arr_a.min(axis=2)
            sat_a = (mx_a - mn_a) / np.maximum(mx_a, 1e-4)
            # Sample projected fairing color matched near OEM hue to unify fender/cowl metallic tone
            oem_a = np.array(bc_srgb, dtype=np.float32)
            dist_a = np.linalg.norm(arr_a - oem_a[None, None, :], axis=2)
            # Most of the atlas is empty margin pre-filled with the catalog colour: leave it out of the sample
            dist_a[np.abs(arr_a - oem_a[None, None, :]).max(axis=2) < 0.01] = 9.0
            oem_sat = (max(bc_srgb) - min(bc_srgb)) / max(max(bc_srgb), 1e-4)
            # 0.205 so a paint at exactly 0.20 (#1c2321) stays neutral despite rounding
            if max(bc_srgb) < 0.20 and max(bc_srgb) - min(bc_srgb) < 0.045:
                fair_px = []  # near-black (#1f2328): only glare or a tail lamp could match, so keep the catalogue colour
            elif oem_sat < 0.205:
                lum_a = 0.2126 * arr_a[:, :, 0] + 0.7152 * arr_a[:, :, 1] + 0.0722 * arr_a[:, :, 2]
                fair_px = arr_a[(sat_a <= 0.20) & (lum_a > 0.22) & (dist_a < 0.28)]
            else:
                fair_px = arr_a[(sat_a > 0.25) & (dist_a < 0.42)]
            if len(fair_px) > 100:
                med_rgb = [float(np.median(fair_px[:, c])) for c in range(3)]
                bc_srgb = [0.30 * bc_srgb[c] + 0.70 * med_rgb[c] for c in range(3)]
        if vid in _SHEET_FENDER:
            bc_srgb = list(_hex_to_rgb01(_SHEET_FENDER[vid]))
        # The game reads untextured vertex colours as sRGB palette values (assets.js), like every other part here
        cal = p6.FINISH_CLEARCOAT_CALIBRATION.get(str(finish or "solid").lower(), p6.FINISH_CLEARCOAT_CALIBRATION["solid"])
        paint_fc = (bc_srgb[0], bc_srgb[1], bc_srgb[2], cal["rough"], cal["metal"])
        for fi, tv in enumerate(st_asset.ft):
            if tv == 1 and fi < len(st_asset.fc):
                st_asset.fc[fi] = paint_fc
                st_asset.ft[fi] = 0
    # Note: B.parts["steer"] (forks, calipers, fender, handlebars, mirrors) and B.wheels (alloy wheels,
    # grooved rubber tires, perforated brake rotors) are intentionally preserved from Blender Hard-Surface `build_2w`!

    print(
        f"  [{vid}] fairing_polys={len(body_polys)} hard_surface_steer={len(B.parts.get('steer').F) if B.parts.get('steer') else 0} "
        f"tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K WebP)",
        flush=True,
    )


def _detect_bus_axles_from_views(
    views_dir: Path,
    fitted_tj: np.ndarray,
    r_w: float,
    eff_H_hw: float,
) -> list[float] | None:
    """Detect front/rear axle Z positions on 2-axle buses from side-view rim+tire matched filters."""
    body_pts = fitted_tj[fitted_tj[:, 1] < 0.72 * eff_H_hw]
    if len(body_pts) < 100:
        body_pts = fitted_tj
    z_body_min = float(body_pts[:, 2].min())
    z_body_max = float(body_pts[:, 2].max())
    L_body = z_body_max - z_body_min
    if L_body < 2.0 or r_w <= 0.15 or eff_H_hw <= 0.5:
        return None

    per_side: list[tuple[float, float]] = []
    for side, flip in (("right", False), ("left", True)):
        p = views_dir / f"{side}.png"
        if not p.exists():
            continue
        arr = (np.clip(p6.load_rgba(p), 0.0, 1.0) * 255.0).astype(np.uint8)
        if flip:
            arr = arr[:, ::-1, :]
        ys, _xs = np.where(arr[:, :, 3] > 20)
        if len(ys) < 50:
            continue
        y0, y1 = int(ys.min()), int(ys.max())
        H_px = y1 - y0
        if H_px < 40:
            continue
        yb_mask = arr[int(y1 - 0.50 * H_px) : int(y1 - 0.15 * H_px), :, 3] > 128
        xs_body = np.where(yb_mask)[1]
        if len(xs_body) < 40:
            continue
        bx0, bx1 = int(xs_body.min()), int(xs_body.max())
        BW = bx1 - bx0
        if BW < 80:
            continue
        r_px = max(12, int(round((r_w / max(0.5, eff_H_hw)) * H_px)))
        yc = y1 - r_px
        ys0 = max(0, yc - r_px)
        ys1 = min(arr.shape[0], yc + r_px + 1)
        sub = arr[ys0:ys1, bx0:bx1]
        if sub.shape[0] < 16:
            continue
        rgb = sub[:, :, :3].astype(np.int16)
        alp = sub[:, :, 3] > 128
        sat = rgb.max(axis=2) - rgb.min(axis=2)
        lum = rgb.mean(axis=2)
        yc_rel = yc - ys0
        hub_h = max(4, int(0.45 * r_px))
        hub_map = alp & (sat < 22) & (lum > 85) & (lum < 215)
        tire_map = alp & (sat < 24) & (lum < 78)
        hub_col = hub_map[max(0, yc_rel - hub_h) : yc_rel + hub_h].mean(axis=0)
        tire_top = tire_map[: max(1, yc_rel - int(0.45 * r_px))].mean(axis=0)
        tire_full = tire_map.mean(axis=0)
        r_in = max(3, int(0.42 * r_px))
        r_out0 = max(r_in + 1, int(0.55 * r_px))
        r_out1 = max(r_out0 + 2, int(0.92 * r_px))
        scores = np.zeros(BW, dtype=np.float64)
        for cx in range(int(0.14 * BW), int(0.86 * BW)):
            h_sc = float(hub_col[max(0, cx - r_in) : cx + r_in + 1].mean())
            t_l = float(tire_full[max(0, cx - r_out1) : max(1, cx - r_out0)].mean())
            t_r = float(tire_full[cx + r_out0 : min(BW, cx + r_out1)].mean())
            t_u = float(tire_top[max(0, cx - r_in) : cx + r_in + 1].mean())
            scores[cx] = h_sc * min(t_l, t_r, t_u)
        f_lo, f_hi = int(0.55 * BW), int(0.86 * BW)
        r_lo, r_hi = int(0.14 * BW), int(0.45 * BW)
        fx = f_lo + int(np.argmax(scores[f_lo:f_hi]))
        rx = r_lo + int(np.argmax(scores[r_lo:r_hi]))
        if scores[fx] < 0.012 or scores[rx] < 0.012:
            continue
        per_side.append((z_body_min + (fx / BW) * L_body, z_body_min + (rx / BW) * L_body))

    if len(per_side) == 2:
        if abs(per_side[0][0] - per_side[1][0]) > 0.35 or abs(per_side[0][1] - per_side[1][1]) > 0.35:
            return None
        zf = 0.5 * (per_side[0][0] + per_side[1][0])
        zr = 0.5 * (per_side[0][1] + per_side[1][1])
    elif len(per_side) == 1:
        zf, zr = per_side[0]
    else:
        return None
    if zf <= 0.18 * L_body or zr >= -0.18 * L_body or (zf - zr) <= 0.35 * L_body:
        return None
    return [zf, zr]


def _detect_truck_4axles_from_views(
    views_dir: Path,
    fitted_tj: np.ndarray,
    eff_H_hw: float,
) -> list[float] | None:
    """Detect 4 distinct tire Z centers `[f1, f2, r1, r2]` on 8x4 multi-axle trucks from side views."""
    body_pts = fitted_tj[fitted_tj[:, 1] < 0.72 * eff_H_hw]
    if len(body_pts) < 100:
        body_pts = fitted_tj
    z_body_min = float(body_pts[:, 2].min())
    z_body_max = float(body_pts[:, 2].max())
    L_body = z_body_max - z_body_min
    if L_body < 4.0:
        return None

    per_side: list[list[float]] = []
    for side, flip in (("right", False), ("left", True)):
        p = views_dir / f"{side}.png"
        if not p.exists():
            return None
        arr = (np.clip(p6.load_rgba(p), 0.0, 1.0) * 255.0).astype(np.uint8)
        if flip:
            arr = arr[:, ::-1, :]
        ys, _xs = np.where(arr[:, :, 3] > 20)
        if len(ys) < 50:
            return None
        y0, y1 = int(ys.min()), int(ys.max())
        H_px = y1 - y0
        if H_px < 40:
            return None
        yb_mask = arr[int(y1 - 0.50 * H_px) : int(y1 - 0.15 * H_px), :, 3] > 128
        xs_body = np.where(yb_mask)[1]
        if len(xs_body) < 40:
            return None
        bx0, bx1 = int(xs_body.min()), int(xs_body.max())
        BW = bx1 - bx0
        if BW < 80:
            return None
        bot_ys = np.array(
            [np.where(arr[:, bx0 + dx, 3] > 128)[0].max() if np.any(arr[:, bx0 + dx, 3] > 128) else 0 for dx in range(BW)],
            dtype=np.int32,
        )
        t_rows = np.clip(bot_ys - 4, 0, arr.shape[0] - 1)
        t_cols = (bot_ys >= y1 - 8) & (arr[t_rows, bx0 + np.arange(BW), :3].mean(axis=1) < 95.0)
        runs: list[tuple[int, int]] = []
        in_r = False
        sx = 0
        for xi in range(BW):
            if t_cols[xi] and not in_r:
                sx = xi
                in_r = True
            elif not t_cols[xi] and in_r:
                if 15 <= (xi - sx) <= int(0.18 * BW):
                    runs.append((sx, xi))
                in_r = False
        if in_r and 15 <= (BW - sx) <= int(0.18 * BW):
            runs.append((sx, BW))
        if len(runs) != 4:
            return None
        zs = sorted((z_body_min + (0.5 * (a + b) / BW) * L_body for a, b in runs), reverse=True)
        if not (zs[0] > zs[1] > 0.35 and -0.35 > zs[2] > zs[3]):
            return None
        per_side.append(zs)

    if len(per_side) != 2:
        return None
    if max(abs(a - b) for a, b in zip(per_side[0], per_side[1])) > 0.25:
        return None
    return [0.5 * (a + b) for a, b in zip(per_side[0], per_side[1])]


def _detect_truck_cargo_box_step(
    poly_wv: list,
    L_m: float,
    full_lo_z: float,
    full_hi_z: float,
) -> tuple[float, float] | None:
    """Return `(H_cab, z_box_front)` when a cab-over truck has a taller cargo box behind the cab."""
    if not poly_wv:
        return None
    yz = np.array([(p.y, p.z) for pvs in poly_wv for p in pvs], dtype=np.float64)
    ys, zs = yz[:, 0], yz[:, 1]
    cab_mask = (zs >= full_hi_z - 0.16 * L_m) & (zs <= full_hi_z - 0.04 * L_m)
    rear_mask = zs <= full_hi_z - 0.30 * L_m
    if not np.any(cab_mask) or not np.any(rear_mask):
        return None
    h_cab = float(ys[cab_mask].max())
    h_rear = float(ys[rear_mask].max())
    if h_rear <= h_cab + 0.18:
        return None
    box_mask = (zs < full_hi_z - 0.06 * L_m) & (ys > h_cab + 0.14)
    if not np.any(box_mask):
        return None
    return (h_cab, float(zs[box_mask].max()))


def _in_convex(hull: list, x: float, y: float) -> bool:
    """Is (x, y) inside the counter-clockwise convex polygon?"""
    return all((bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0.0 for (ax, ay), (bx, by) in zip(hull, hull[1:] + hull[:1]))


def _screen_outline(style: dict, H: float) -> list[tuple[float, float]] | None:
    """Windscreen outline from style["screen"] = (y top, half width there, y bottom, half width there), read off the front
    sheet as shares of its height: for panes whose colours can't be told from the body's (pale, or tinted like the paint)."""
    if not style.get("screen"):
        return None
    y1, w1, y0, w0 = (float(x) * H for x in style["screen"])
    return [(-w0, y0), (w0, y0), (w1, y1), (-w1, y1)]


def _pane_hulls(flags: list[bool], zones: list, tri_edges, edge_polys) -> dict[str, list]:
    """Convex outline of the largest connected pane per zone; lone spikes (no all-glass neighbourhood) don't stretch it."""
    from mathutils.geometry import convex_hull_2d

    nbrs = [[q for e in es for q in edge_polys[e] if q != pi] for pi, es in enumerate(tri_edges)]
    core = {pi for pi, g in enumerate(flags) if g and zones[pi] and all(flags[q] for q in nbrs[pi])}
    best: dict[str, list[int]] = {}
    while core:
        stack, comp = [core.pop()], []
        zone = zones[stack[0]][0]
        while stack:
            pi = stack.pop()
            comp.append(pi)
            for q in nbrs[pi]:
                if q in core and zones[q][0] == zone:
                    core.discard(q)
                    stack.append(q)
        if len(comp) > max(20, len(best.get(zone, ()))):
            best[zone] = comp
    # A mottled pane has no all-glass neighbourhood: outline all of its specks but the outer few
    for zone in {z[0] for z, g in zip(zones, flags) if g and z} - best.keys():
        comp = [pi for pi, g in enumerate(flags) if g and zones[pi] and zones[pi][0] == zone]
        if len(comp) > 60 and zone == "f":
            uv = np.array([zones[pi][1:] for pi in comp])
            lo, hi = np.percentile(uv, (3, 97), axis=0)
            best[zone] = [pi for pi, p in zip(comp, uv) if (lo <= p).all() and (p <= hi).all()]
    out = {}
    for zone, comp in best.items():
        pts = [Vector(zones[pi][1:]) for pi in comp]
        hull = [tuple(pts[i]) for i in convex_hull_2d(pts)]
        area = sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(hull, hull[1:] + hull[:1]))
        out[zone] = hull if area > 0 else hull[::-1]
    return out


def build_heavy3w_photoreal(
    B,
    sp: dict,
    is_heavy: bool,
    *,
    mesh_source: str = "auto",
    use_paintpbr: bool = True,
    albedo_size: int = 2048,
    map_size: int = 2048,
    debug_sub: str | None = None,
):
    """Photoreal 6-view + PaintPBR integration for trikes, buses, and trucks preserving procedural chassis & wheels."""
    vid = sp["id"]
    if is_heavy:
        from vehicles.builders_heavy import build_heavy as base_fn
    else:
        from vehicles.builders_3w import build_3w as base_fn

    raw_glb, paintpbr_info = resolve_vehicle_sources(vid, mesh_source=mesh_source, use_paintpbr=use_paintpbr)
    views_dir = INPUTS_DIR / vid
    if raw_glb is None or not raw_glb.exists() or not (views_dir / "left.png").exists():
        base_fn(B, sp)
        return

    L_m, W_m, H_m = [float(x) for x in sp["dims_m"]]
    paint_spec = sp["paints"][0]
    body_hex = _effective_body_hex(views_dir, paint_spec["hex"])
    finish = paint_spec.get("finish", "solid")

    obj = load_raw_mesh(raw_glb)
    strip_hy3d_base_plate(obj)
    verts_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    is_bus_hw = vid.startswith("bus_") or sp.get("category") == "bus"
    h_ov_hw = None
    if is_heavy and (not is_bus_hw) and sp.get("body_type") == "tarpaulin":
        m_left_hw = _view_mask_64(views_dir / "left.png", size=96, view="left")
        if m_left_hw is not None and np.any(m_left_hw):
            yh_hw, xh_hw = np.where(m_left_hw)
            left_asp = (xh_hw.max() - xh_hw.min() + 1) / max(1.0, yh_hw.max() - yh_hw.min() + 1)
            # Match true open-flatbed side profile cleanly within validate tolerance when spec height assumes tarpaulin
            if left_asp > (L_m / max(0.5, H_m)) * 1.07:
                h_ov_hw = max(H_m * 0.86, min(H_m, L_m / left_asp))
    fitted_tj, orient_sc, fit_params = auto_orient_and_fit(
        verts_tj, views_dir, (L_m, W_m, H_m), height_override=h_ov_hw, return_fit=True, lock_roll=is_heavy
    )
    eff_H_hw = float(h_ov_hw) if h_ov_hw is not None else H_m
    if orient_sc < 0.45:
        print(f"  [SKIP] {vid} orient_score={orient_sc:.3f} < 0.45 -> keeping procedural clearcoat", flush=True)
        bpy.data.objects.remove(obj, do_unlink=True)
        base_fn(B, sp)
        return
    base_fn(B, sp)
    hw_kind = "3w" if not is_heavy else ("bus" if is_bus_hw else "truck")
    _center_symmetry_x(fitted_tj, H_m, L_m, fit_params, y_lo_frac=0.22, y_hi_frac=0.82, z_frac=0.46, max_shift=0.10)
    refine_symmetry_pose(fitted_tj, L_m, W_m, eff_H_hw, fit_params, vehicle_kind=hw_kind)
    full_lo = fitted_tj.min(axis=0)
    full_hi = fitted_tj.max(axis=0)
    for i, v in enumerate(obj.data.vertices):
        v.co = C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    y_tray_cut = _detect_underbody_slab_y(
        obj, L_m, max_slab_y=(min(0.20, min((float(w["r"]) for w in B.wheels), default=0.45) * 0.52) if is_heavy else 0.14)
    )
    if y_tray_cut > 0.0:
        print(f"  [{vid}] detected {'heavy' if is_heavy else 'trike'} underbody turntable slab -> stripping y<{y_tray_cut:.3f}m", flush=True)
    hw_h = W_m * 0.5
    if is_heavy:
        if B.wheels:
            min_wr_h = min(float(w["r"]) for w in B.wheels)
            spec_zs = sorted({round(float(w["pos"][2]), 2) for w in B.wheels}, reverse=True)
            ai_axles: list[float] = []
            if is_bus_hw and len(spec_zs) == 2:
                img_axles = _detect_bus_axles_from_views(views_dir, fitted_tj, min_wr_h, eff_H_hw)
                if img_axles is not None:
                    ai_axles = img_axles
            did_ax4 = False
            if not ai_axles and (not is_bus_hw) and len(spec_zs) == 3:
                ax4 = _detect_truck_4axles_from_views(views_dir, fitted_tj, eff_H_hw)
                if ax4 is not None:
                    spec_sorted = sorted(spec_zs, reverse=True)
                    z_map_4 = {spec_sorted[0]: ax4[0], spec_sorted[1]: ax4[2], spec_sorted[2]: ax4[3]}
                    for w in B.wheels:
                        nearest_sz = min(spec_sorted, key=lambda sz: abs(sz - float(w["pos"][2])))
                        w["pos"] = (w["pos"][0], w["pos"][1], z_map_4[nearest_sz])
                    for nm, sx_v in (("l", 1), ("r", -1)):
                        wf = next((w for w in B.wheels if w["name"] == f"wheel_f{nm}"), None)
                        if wf is not None:
                            B.wheel(
                                f"wheel_f2{nm}",
                                (wf["pos"][0], wf["pos"][1], ax4[1]),
                                float(wf["r"]),
                                float(wf["w"]),
                                steer=True,
                                style="heavy",
                                side=sx_v,
                            )
                    print(f"  [{vid}] aligned 4 (8x4) axles to AI tires: {[round(z, 2) for z in ax4]}", flush=True)
                    did_ax4 = True
            if not ai_axles and not did_ax4:
                y_lo_t = max(y_tray_cut + 0.02, 0.08)
                y_hi_t = max(y_lo_t + 0.06, min_wr_h * 0.55)
                tire_pts = fitted_tj[
                    (fitted_tj[:, 1] > y_lo_t)
                    & (fitted_tj[:, 1] < y_hi_t)
                    & (np.abs(fitted_tj[:, 0]) > hw_h * 0.65)
                ]
                if len(tire_pts) >= 80:
                    bins = np.arange(-L_m * 0.52, L_m * 0.52 + 0.10, 0.10)
                    hist, edges = np.histogram(tire_pts[:, 2], bins=bins)
                    active = hist >= max(10, int(len(tire_pts) * 0.008))
                    active_br = active.copy()
                    for bi in range(1, len(active) - 1):
                        if active[bi - 1] and active[bi + 1]:
                            active_br[bi] = True
                    clusters = []
                    bi = 0
                    while bi < len(active_br):
                        if active_br[bi]:
                            bj = bi
                            while bj + 1 < len(active_br) and active_br[bj + 1]:
                                bj += 1
                            z0, z1 = float(edges[bi]), float(edges[bj + 1])
                            cz_c = 0.5 * (z0 + z1)
                            zt = tire_pts[(tire_pts[:, 2] >= z0) & (tire_pts[:, 2] <= z1), 2]
                            if (z1 - z0) <= 1.05:  # one tyre: its middle, finer than the bins
                                cz_c = 0.5 * float(np.percentile(zt, 1) + np.percentile(zt, 99))
                            if 0.40 <= (z1 - z0) <= 1.65 and not (is_bus_hw and abs(cz_c) > 0.325 * L_m):
                                clusters.append(cz_c)
                            bi = bj + 1
                        else:
                            bi += 1
                    ai_axles = sorted(clusters, reverse=True)
            if len(ai_axles) == len(spec_zs) and ai_axles:
                if max(abs(a - s) for a, s in zip(ai_axles, spec_zs)) > (0.22 if is_bus_hw else 0.05):
                    for w in B.wheels:
                        wz_old = float(w["pos"][2])
                        ax_idx = min(range(len(spec_zs)), key=lambda i: abs(spec_zs[i] - wz_old))
                        w["pos"] = (w["pos"][0], w["pos"][1], ai_axles[ax_idx])
                    print(f"  [{vid}] snapped {len(ai_axles)} axles to AI wheel arches: {[round(z, 2) for z in ai_axles]}", flush=True)
    elif sp.get("builder") == "trike_xichlo":
        # For trike_xichlo, align B.wheels Z centers & tire radius with the AI front carriage & rear fork mudguard arches
        f_tr = fitted_tj[(fitted_tj[:, 2] > 0.12) & (fitted_tj[:, 1] < 0.48) & (np.abs(fitted_tj[:, 0]) > 0.18)]
        r_tr = fitted_tj[(fitted_tj[:, 2] < -0.12) & (fitted_tj[:, 1] < 0.48) & (np.abs(fitted_tj[:, 0]) < 0.12)]
        if len(f_tr) >= 20 and len(r_tr) >= 20:
            zf_tr = float(np.median(f_tr[:, 2])) - 0.03
            zr_tr = float(np.median(r_tr[:, 2])) - 0.015
            r_f = r_r = 0.365
            on_sheet = _sheet_side_wheels(views_dir, L_m)
            if on_sheet is not None:
                (zf_tr, r_f), (zr_tr, r_r) = on_sheet
            if (zf_tr - zr_tr) > 0.65:
                for w in B.wheels:
                    nz, r_arch = (zf_tr, r_f) if float(w["pos"][2]) > 0 else (zr_tr, r_r)
                    old_r = float(w["r"])
                    ast = w.get("asset")
                    if ast and getattr(ast, "V", None) and old_r > 0.15 and abs(r_arch - old_r) > 0.005:
                        sc_r = r_arch / old_r
                        ast.V = [(p[0], p[1] * sc_r, p[2] * sc_r) for p in ast.V]
                    w["r"] = r_arch
                    w["pos"] = (w["pos"][0], r_arch, nz)
                print(f"  [{vid}] aligned trike wheels to AI arches zf={zf_tr:.3f} zr={zr_tr:.3f} r={r_f:.3f}/{r_r:.3f}", flush=True)
        if (sp.get("style") or {}).get("box_cargo") and "steer" in B.parts:
            B.parts["steer"].F = []  # the AI body already has the handlebar
        for w in B.wheels:
            ast = w.get("asset")
            if ast and getattr(ast, "fc", None):
                for fi, c in enumerate(ast.fc):
                    if len(c) >= 3:
                        mx_c, mn_c = max(c[:3]), min(c[:3])
                        if mx_c > 0.28 and (mx_c - mn_c) / max(mx_c, 1e-4) < 0.18:
                            sc = 0.21 / mx_c
                            ast.fc[fi] = (c[0] * sc, c[1] * sc, c[2] * sc, *c[3:])
    else:
        # 1-front-2-rear motorized trike (e.g. trike_tuktuk_ev): align Z axles while preserving compact tire radius & AI painted fender
        wf_spec = next((float(w["pos"][2]) for w in B.wheels if abs(float(w["pos"][0])) < 0.10), 1.0)
        wr_spec = next((float(w["pos"][2]) for w in B.wheels if abs(float(w["pos"][0])) >= 0.10), -1.0)
        f_tk = fitted_tj[(fitted_tj[:, 2] > wf_spec - 0.16) & (fitted_tj[:, 1] >= 0.02) & (fitted_tj[:, 1] < 0.36) & (np.abs(fitted_tj[:, 0]) < 0.12)]
        r_tk = fitted_tj[(fitted_tj[:, 2] < wr_spec + 0.25) & (fitted_tj[:, 1] >= 0.02) & (fitted_tj[:, 1] < 0.40) & (np.abs(fitted_tj[:, 0]) > 0.28)]
        if len(f_tk) >= 20 and len(r_tk) >= 20:
            zf_tk = max(wf_spec - 0.14, min(wf_spec + 0.14, 0.5 * (float(f_tk[:, 2].min()) + float(f_tk[:, 2].max()))))
            zr_tk = max(wr_spec - 0.14, min(wr_spec + 0.14, float(np.median(r_tk[:, 2]))))
            on_sheet = _sheet_side_wheels(views_dir, L_m, 0.17)
            if on_sheet is not None:  # else the sheet's own wheels show next to ours
                zf_tk, zr_tk = on_sheet[0][0], on_sheet[1][0]
            for w in B.wheels:
                nz = zf_tk if float(w["pos"][2]) > 0 else zr_tk
                w["pos"] = (w["pos"][0], w["pos"][1], nz)
            print(f"  [{vid}] aligned 3W tuktuk axles zf={zf_tk:.3f} zr={zr_tk:.3f}", flush=True)
        if "steer" in B.parts:
            B.parts["steer"].F = []
    _tuck_wheels_to_fenders(
        B,
        fitted_tj,
        hw_h,
        y_belt_est=H_m * 0.80,
        clearance_m=0.018,
        max_inward=0.16,
        min_x_frac=0.45,
        pair_axles=True,
        is_heavy=is_heavy,
    )

    def _wheels_under_fenders() -> None:
        if sp.get("builder") == "trike_xichlo":  # the front wheels run outside the crate or cabin, under the fenders
            for w in B.wheels:
                x = float(w["pos"][0])
                if abs(x) > 0.12:
                    w["pos"] = (math.copysign(W_m * 0.5 - 0.045, x), w["pos"][1], w["pos"][2])

    _wheels_under_fenders()

    wheels = [(w["pos"], w["r"]) for w in B.wheels]
    hw_h = W_m * 0.5

    def _in_wheels(pts_v) -> bool:
        if _is_underbody_slab_face(
            pts_v, L_m, hw_h, y_tray_cut,
            y_abs_min=(0.12 if is_heavy else 0.08),
            y_flat_max=(0.205 if is_heavy else 0.14),
        ):
            return True
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        if not is_heavy:
            if sp.get("builder") == "trike_xichlo":
                for wp, r in wheels:
                    if abs(wp[0]) > 0.12:
                        # Clear the AI wheel right through to the outside, but stay off the cabin wall inside
                        xh = 0.16 if abs(c.x) > abs(wp[0]) else 0.055
                    else:
                        xh = 0.145 if c.z < -0.20 else 0.095
                    r_cut = r + (0.036 if abs(wp[0]) > 0.12 else 0.012)  # the rear mudguard hugs its tyre
                    if abs(c.x - wp[0]) < xh and math.hypot(c.y - wp[1], c.z - wp[2]) < r_cut and c.y < (wp[1] + r + 0.025):
                        return True
            else:
                for wp, r in wheels:
                    xh = 0.145 if abs(wp[0]) > 0.12 else 0.095
                    r_p = 0.036 if abs(wp[0]) > 0.12 else 0.052
                    y_lim = wp[1] + (r * 0.90 if abs(wp[0]) > 0.12 else r * 0.80)
                    if abs(c.x - wp[0]) < xh and math.hypot(c.y - wp[1], c.z - wp[2]) < (r + r_p) and c.y < y_lim:
                        return True
            return False
        x_lim_mul = 0.85
        x_min = 0.20
        r_pad = 0.10 if len(wheels) >= 6 else 0.06
        y_pad = 0.09
        for wp, r in wheels:
            if abs(c.x - wp[0]) < max(r * x_lim_mul, x_min) and math.hypot(c.y - wp[1], c.z - wp[2]) < (r + r_pad) and c.y < (wp[1] + r + y_pad):
                return True
        return False

    clean_smooth_decimate(
        obj,
        _in_wheels,
        target_tris=24000,
        sym_kind=hw_kind,
        dims_m=(L_m, W_m, eff_H_hw),
        taubin_iters=7,
        crease_deg=28.0,
    )
    hull_verts_tj = np.array([tuple(C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    hull_tris = [tuple(p.vertices) for p in obj.data.polygons if len(p.vertices) == 3]
    if len(hull_verts_tj) >= 40:
        hw_sym_h = max(abs(float(hull_verts_tj[:, 0].min())), abs(float(hull_verts_tj[:, 0].max())))
        full_lo[0] = -hw_sym_h
        full_hi[0] = hw_sym_h
        _tuck_wheels_to_fenders(
            B,
            hull_verts_tj,
            hw_h,
            y_belt_est=H_m * 0.80,
            clearance_m=0.018,
            max_inward=0.16,
            min_x_frac=0.45,
            pair_axles=True,
            is_heavy=is_heavy,
        )
        _wheels_under_fenders()  # the tuck above pulled them in
    if sp.get("builder") == "trike_xichlo":
        _add_lost_rear_mudguard(B, hull_verts_tj, _SHEET_FENDER.get(vid, body_hex))
    if "glass" in B.parts:
        B.parts["glass"].F = []
    for ph in B.pivots:
        if ph.name.startswith(("door_", "trunk", "dump", "compactor", "mixer_drum", "crane_")):
            for k in list(ph.parts):
                ph.parts[k].F = []
    pruned_h = _prune_interior_protrusions(B, hull_verts_tj, hull_tris, margin_m=(0.035 if is_heavy else 0.025))
    if pruned_h:
        print(f"  [{vid}] pruned {pruned_h} poking {'heavy' if is_heavy else 'trike'} interior faces", flush=True)
    # Darken cab interior faces on heavy trucks/buses so pale cab back walls/headliners never glow white through windows
    if is_heavy:
        it_hw = B.parts.get("interior")
        if it_hw is not None and it_hw.fc:
            for fi, f_verts in enumerate(it_hw.F):
                if fi < len(it_hw.fc):
                    f_cy = sum(it_hw.V[vi][1] for vi in f_verts) / max(1, len(f_verts))
                    if f_cy > eff_H_hw * 0.40:
                        c = it_hw.fc[fi]
                        if max(c[0], c[1], c[2]) > 0.16:
                            it_hw.fc[fi] = (c[0] * 0.24, c[1] * 0.24, c[2] * 0.24, c[3], c[4])
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = extract_6panel_and_project(
        obj,
        vid,
        views_dir,
        body_hex,
        finish=finish,
        albedo_size=albedo_size,
        map_size=map_size,
        proj_lo=full_lo,
        proj_hi=full_hi,
        paintpbr_info=paintpbr_info,
        fit_params=fit_params,
        debug_sub=debug_sub or vid,
    )
    nrms_c = _flat_panel_normals(verts_c, nrms_c, tris_c)
    bpy.data.objects.remove(obj, do_unlink=True)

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
    tri_edges_hw, edge_polys_hw = _build_spatial_tri_adjacency(verts_c, tris_c)
    all_hw_polys = _drop_tiny_poly_islands(list(range(len(poly_wv))), tri_edges_hw, edge_polys_hw, min_tris=10)
    body_polys_hw = all_hw_polys
    glass_polys_hw: list[int] = []
    is_cab_trike = sp.get("builder") == "trike_xe_lam"  # Vespa Ape, Lambretta: a cab with a real windscreen
    if is_heavy or is_cab_trike:
        dbg_tag_hw = debug_sub or vid
        alb_hw_p = MAPS_DIR / dbg_tag_hw / "albedo.png"
        alb_hw = p6.load_rgba(alb_hw_p)[:, :, :3] if alb_hw_p.exists() else None
        is_bus = vid.startswith("bus_") or sp.get("category") == "bus"
        is_short_cab = (not is_bus) and (eff_H_hw < 2.68) and (L_m < 5.6)
        zmax_hw = float(full_hi[2])
        front_z_cut = zmax_hw - (0.22 * L_m if is_bus else (0.24 * L_m if is_short_cab else 0.34 * L_m))
        box_step = None if is_bus or is_cab_trike else _detect_truck_cargo_box_step(poly_wv, L_m, float(full_lo[2]), zmax_hw)
        h_cab_lim = box_step[0] if box_step is not None else eff_H_hw
        z_box_front = box_step[1] if box_step is not None else None
        H_sc = eff_H_hw
        if is_bus:
            yf_lo, yf_hi = eff_H_hw * 0.42, eff_H_hw * 0.79
            ys_lo, ys_hi = eff_H_hw * 0.46, eff_H_hw * 0.84
            side_z_lo = -L_m * 0.44
        elif is_short_cab:
            # Semi-bonnet light pickup trucks (e.g. Kia Frontier): windshield/side glass sit above white hood & door beltline, inside mirrors & headache rack
            if box_step is not None:  # Porter with a tall box: windows go by the height of the cab, not of the box
                H_sc = h_cab_lim
                yf_lo, yf_hi = H_sc * 0.63, H_sc * 0.95
            else:
                yf_lo, yf_hi = eff_H_hw * 0.655, min(eff_H_hw * 0.855, h_cab_lim * 0.93)
            ys_lo, ys_hi = H_sc * 0.575, min(H_sc * 0.835 if box_step is None else H_sc * 0.92, h_cab_lim * 0.91)
            side_z_lo = zmax_hw - 0.335 * L_m
            if is_cab_trike:  # the windows sit higher and, with the wheel out in front, further back
                yf_lo, yf_hi = eff_H_hw * 0.655, eff_H_hw * 0.935
                ys_lo, ys_hi = (eff_H_hw * 0.665, eff_H_hw * 0.92) if (sp.get("style") or {}).get("flat_bed") else (0.0, 0.0)
                front_z_cut, side_z_lo = zmax_hw - 0.32 * L_m, zmax_hw - 0.45 * L_m
        else:
            cab_H = min(eff_H_hw, h_cab_lim)
            if box_step is not None:
                # Clamp tall roof aero fairings so windshield/door glass sills stay around 1.65..2.75m
                cab_ws_H = min(cab_H, 2.58)
                yf_lo, yf_hi = cab_ws_H * 0.67, cab_H * 0.95  # the dark pane itself sets the edge
                ys_lo, ys_hi = cab_ws_H * 0.63, min(cab_H * 0.90, cab_ws_H * 1.05)
            else:
                yf_lo, yf_hi = cab_H * 0.54, cab_H * 0.95
                ys_lo, ys_hi = cab_H * 0.54, cab_H * 0.84
            side_z_lo = zmax_hw - 0.38 * L_m
            if z_box_front is not None:
                front_z_cut = max(front_z_cut, z_box_front + 0.05)
                side_z_lo = max(side_z_lo, z_box_front + 0.10)
        ih_hw, iw_hw = alb_hw.shape[:2] if alb_hw is not None else (0, 0)
        pane_hulls: dict[str, list] = {}  # truck windscreen / door windows: convex outline of the largest pane
        screen = _screen_outline(sp.get("style") or {}, eff_H_hw)
        if screen:
            pane_hulls["f"] = screen
            yf_lo, yf_hi = screen[0][1], screen[2][1]

        def _classify_glass() -> list[bool]:
            zones: list[tuple[str, float, float] | None] = [None] * len(poly_wv)
            raw_g = [False] * len(poly_wv)
            for pi in all_hw_polys:
                pvs = poly_wv[pi]
                cx = sum(p.x for p in pvs) / 3.0
                cy = sum(p.y for p in pvs) / 3.0
                cz = sum(p.z for p in pvs) / 3.0
                tri_i = tris_c[pi]
                nx_a = abs(sum(nrms_c[ci][0] for ci in tri_i) / 3.0)
                nz_a = sum(nrms_c[ci][2] for ci in tri_i) / 3.0
                fw_lim = hw_h * (0.69 if is_short_cab else 0.88)
                if screen:
                    fw_lim = hw_h
                in_front = (nz_a > (-1.1 if screen else 0.48)) and (cz > front_z_cut) and (abs(cx) < fw_lim) and (yf_lo <= cy <= yf_hi)
                if is_bus:
                    in_side = (nx_a > 0.56) and (side_z_lo <= cz <= zmax_hw - 0.10) and (abs(cx) > hw_h * 0.72) and (ys_lo <= cy <= ys_hi)
                elif is_short_cab:
                    in_side = (
                        (nx_a > 0.40)
                        and (side_z_lo <= cz <= zmax_hw - 0.095 * L_m)
                        and (hw_h * 0.56 < abs(cx) < hw_h * 0.91)
                        and (ys_lo <= cy <= ys_hi)
                        and not ((cz < zmax_hw - 0.212 * L_m) and (cy < H_sc * 0.640))
                        and not ((cz > zmax_hw - 0.14 * L_m) and (abs(cx) > hw_h * 0.84))
                    )
                else:
                    # Truck cab side glass curves strongly inward (|nx| >= 0.32); protect front bumper/corner bezel
                    in_side = (
                        (nx_a > 0.32)
                        and (side_z_lo <= cz <= zmax_hw - 0.12)
                        and (abs(cx) > hw_h * 0.38)
                        and (ys_lo <= cy <= ys_hi)
                        and not ((cz > zmax_hw - 0.18 * L_m) and (nx_a < 0.55))
                    )
                if is_short_cab:
                    in_rear_cab = (
                        (nz_a < -0.52)
                        and (zmax_hw - (0.52 if is_cab_trike else 0.39) * L_m <= cz <= zmax_hw - (0.38 if is_cab_trike else 0.24) * L_m)
                        and (abs(cx) < hw_h * 0.46)
                        and (H_sc * 0.635 <= cy <= H_sc * (0.92 if is_cab_trike else 0.82))
                    )
                else:
                    in_rear_cab = (
                        (not is_bus)
                        and (nz_a < -0.48)
                        and (zmax_hw - 0.44 * L_m <= cz <= zmax_hw - 0.20 * L_m)
                        and (abs(cx) < hw_h * 0.74)
                        and (eff_H_hw * 0.53 <= cy <= eff_H_hw * 0.85)
                    )
                if not (in_front or in_side or in_rear_cab):
                    continue
                if z_box_front is not None and (cz <= z_box_front + (0.05 if in_front else 0.10) or cy >= h_cab_lim - 0.04):
                    continue
                if not is_bus:
                    zone = "f" if in_front else ("b" if not in_side else ("l" if cx < 0 else "r"))
                    zones[pi] = (zone, cz if in_side and not in_front else cx, cy)
                    if zone in pane_hulls:
                        raw_g[pi] = _in_convex(pane_hulls[zone], zones[pi][1], cy)
                        continue
                if alb_hw is not None:
                    # Sample each corner UV separately (avoids chart-seam jumps) and take median luminance corner
                    c_samples = []
                    for ci in tri_i:
                        ui, vi = float(uvs_c[ci][0]), float(uvs_c[ci][1])
                        cc = alb_hw[min(ih_hw - 1, max(0, int((1.0 - vi) * (ih_hw - 1)))), min(iw_hw - 1, max(0, int(ui * (iw_hw - 1))))]
                        cl = float(0.2126 * cc[0] + 0.7152 * cc[1] + 0.0722 * cc[2])
                        cs = (float(cc.max()) - float(cc.min())) / max(float(cc.max()), 1e-4)
                        c_samples.append((cl, cs))
                    c_samples.sort(key=lambda t: t[0])
                    lum_g, sat_g = c_samples[len(c_samples) // 2]
                    if sat_g > 0.22:
                        continue
                    # Front bus windshield with baked bright interior curtain/glare OR smoked see-through truck cab glass
                    allow_curtain = is_bus and in_front and (eff_H_hw * 0.44 <= cy <= eff_H_hw * 0.77) and (abs(cx) < hw_h * 0.82) and (nz_a > 0.62) and (sat_g < 0.18) and (lum_g <= 0.80)
                    if is_short_cab:
                        # Strictly exclude white cab door/A-pillar paint (>0.76) while keeping 0.65..0.74 sky-tinted panes
                        max_cab_lum = 0.76 if (in_front or in_side) else 0.66
                        allow_truck_glare = (sat_g < 0.20) and (0.04 <= lum_g <= max_cab_lum)
                    else:
                        cab_H_g = min(eff_H_hw, h_cab_lim)
                        cab_ws_g = min(cab_H_g, 2.58)
                        y_gl_f = cab_ws_g * 0.67 if box_step is not None else cab_H_g * 0.54
                        y_gl_s = cab_ws_g * 0.63 if box_step is not None else cab_H_g * 0.53
                        y_gl_hi = min(cab_H_g * 0.91, cab_ws_g * 1.07) if box_step is not None else cab_H_g * 0.85
                        y_gl_hi = yf_hi if in_front else y_gl_hi
                        allow_truck_glare = (not is_bus) and (
                            (in_front and (y_gl_f <= cy <= y_gl_hi) and (abs(cx) < hw_h * 0.84) and (nz_a > 0.48) and (sat_g < 0.20) and (lum_g <= 0.72))
                            or ((in_side or in_rear_cab) and (y_gl_s <= cy <= y_gl_hi) and (sat_g < 0.20) and (lum_g <= 0.72))
                        )
                    if not allow_curtain and not allow_truck_glare and not (0.02 <= lum_g <= 0.44):
                        continue
                raw_g[pi] = True
            pane_zones[:] = zones
            return raw_g

        pane_zones: list = []
        sp_ids: dict[tuple[float, float, float], int] = {}
        sp_hw = [sp_ids.setdefault((round(v[0], 4), round(v[1], 4), round(v[2], 4)), len(sp_ids)) for v in verts_c]
        next_hw = len(sp_ids)
        verts_c, nrms_c, uvs_c = ([np.asarray(v, dtype=np.float32) for v in seq] for seq in (verts_c, nrms_c, uvs_c))
        raw_g = _classify_glass()
        if not is_bus:
            edges0, polys0 = _build_spatial_tri_adjacency(verts_c, tris_c)
            pane_hulls.update(_pane_hulls(raw_g, pane_zones, edges0, polys0))
            no_pane = [(1e9, 1e9), (1e9 + 1, 1e9), (1e9, 1e9 + 1)]
            pane_hulls.setdefault("b", no_pane)  # dark specks on the cab's back wall are paint, not a window
            if screen:
                pane_hulls["f"] = screen
            ws = [x for x, _y in pane_hulls.get("f", ())]
            print(f"  [{vid}] windscreen pane width {(max(ws) - min(ws)) / (2 * hw_h) if ws else 0:.2f} of the cab", flush=True)
            if ws and not screen and max(ws) - min(ws) < 0.9 * hw_h:
                pane_hulls["f"] = no_pane  # only a dark patch of it: keep the painted screen whole
            raw_g = _classify_glass()
        for _pass in range(3):
            # Refine only the triangles on either side of the window outline: whole ones leave a saw-tooth edge
            by_edge: dict[tuple[int, int], list[int]] = {}
            for pi in all_hw_polys:
                sp3 = [sp_hw[ci] for ci in tris_c[pi]]
                for q in range(3):
                    by_edge.setdefault(tuple(sorted((sp3[q], sp3[(q + 1) % 3]))), []).append(pi)
            rim = {pi for ps in by_edge.values() if len({raw_g[pi] for pi in ps}) > 1 for pi in ps}
            split = {e for e, ps in by_edge.items() if e[0] != e[1] and any(pi in rim for pi in ps)}
            if not split:
                break
            tris_c, next_hw = _split_tris_at(split, verts_c, nrms_c, uvs_c, [tuple(tris_c[pi]) for pi in all_hw_polys], sp_hw, next_hw)
            poly_wv = [[Vector([float(x) for x in verts_c[ci]]) for ci in t] for t in tris_c]
            all_hw_polys = list(range(len(tris_c)))
            raw_g = _classify_glass()
        tri_edges_hw, edge_polys_hw = _build_spatial_tri_adjacency(verts_c, tris_c)
        verts_c, nrms_c, uvs_c = ([tuple(float(x) for x in v) for v in seq] for seq in (verts_c, nrms_c, uvs_c))
        for _ in range(3):
            nxt_g = list(raw_g)
            for pi in all_hw_polys:
                nbrs = [np_ for e in tri_edges_hw[pi] for np_ in edge_polys_hw[e] if np_ != pi]
                if len(nbrs) >= 2:
                    gc = sum(1 for np_ in nbrs if raw_g[np_])
                    if gc * 2 > len(nbrs):
                        nxt_g[pi] = True
                    elif gc * 2 < len(nbrs):
                        nxt_g[pi] = False
            raw_g = nxt_g
        glass_polys_hw = _drop_tiny_poly_islands([pi for pi in all_hw_polys if raw_g[pi]], tri_edges_hw, edge_polys_hw, min_tris=(12 if is_bus else 4))
        g_set_hw = set(glass_polys_hw)
        body_polys_hw = [pi for pi in all_hw_polys if pi not in g_set_hw]
    B.parts["body"] = subset_raw_part(f"{vid}_body", body_polys_hw, verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    if glass_polys_hw:
        g_rgba_hw = (0.030, 0.048, 0.072, 0.58) if ((not vid.startswith("bus_") and sp.get("category") != "bus") and eff_H_hw < 2.68 and L_m < 5.6) else _GLASS_VERT_RGBA
        B.parts["glass"] = subset_raw_part(
            f"{vid}_glass", glass_polys_hw, verts_c, nrms_c, uvs_c, tris_c, None, vert_rgba=g_rgba_hw
        )
    print(f"  [{vid}] body={len(body_polys_hw)} glass={len(glass_polys_hw)} tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K WebP)", flush=True)


def build_vehicle_photoreal(
    B,
    sp: dict,
    *,
    mesh_source: str = "auto",
    use_paintpbr: bool = True,
    albedo_size: int = 2048,
    map_size: int = 2048,
    debug_sub: str | None = None,
):
    cat = sp.get("category", "car")
    if cat in ("2w", "bicycle", "ebike", "moped", "moto", "scooter"):
        return build_2w_photoreal(
            B, sp, mesh_source=mesh_source, use_paintpbr=use_paintpbr,
            albedo_size=albedo_size, map_size=map_size, debug_sub=debug_sub,
        )
    if cat in ("3w", "trike", "bus", "truck", "heavy", "van"):
        return build_heavy3w_photoreal(
            B, sp, is_heavy=(cat not in ("3w", "trike")), mesh_source=mesh_source, use_paintpbr=use_paintpbr,
            albedo_size=albedo_size, map_size=map_size, debug_sub=debug_sub,
        )
    return build_car_photoreal(
        B, sp, mesh_source=mesh_source, use_paintpbr=use_paintpbr,
        albedo_size=albedo_size, map_size=map_size, debug_sub=debug_sub,
    )


def _run_inside_blender(argv: list[str]) -> int:
    from vehicles.catalog import PACKS
    from vehicles.core import build_vehicle

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--ids", nargs="+", default=["car_mazda_3", "car_vinfast_vf3", "yamaha_exciter"])
    ap.add_argument("--mesh-source", default="auto", choices=("auto", "hy3d_mv", "hy3d_21", "trellis"))
    ap.add_argument("--no-paintpbr", action="store_true")
    ap.add_argument("--out-dir", type=Path, default=VEH_OUT)
    ap.add_argument("--albedo-size", type=int, default=2048)
    ap.add_argument("--map-size", type=int, default=2048)
    ap.add_argument("--debug-tag", default=None, help="Optional subdir suffix under maps/<id>_<tag>")
    ap.add_argument("--summary-out", type=Path, default=None, help="Optional JSON summary output path")
    args = ap.parse_args(argv)

    by_id = {sp["id"]: sp for lst in PACKS.values() for sp in lst}
    out_dir = str(args.out_dir.expanduser().resolve())
    results = {}

    for vid in args.ids:
        sp = by_id.get(vid)
        if not sp:
            raise SystemExit(f"Unknown vehicle id: {vid}")
        dbg = f"{vid}_{args.debug_tag}" if args.debug_tag else vid

        def _builder(B, spec, _dbg=dbg):
            build_vehicle_photoreal(
                B,
                spec,
                mesh_source=args.mesh_source,
                use_paintpbr=(not args.no_paintpbr),
                albedo_size=args.albedo_size,
                map_size=args.map_size,
                debug_sub=_dbg,
            )

        vmeta = build_vehicle(sp, _builder, out_dir, reset_scene=True)
        results[vid] = {"file": vmeta["file"], "bytes": vmeta["bytes"], "glb_bytes": vmeta["glb_bytes"], "tris": vmeta["tris"]}
        print(f"  [standalone] {vid} -> {Path(out_dir) / vmeta['file']} ({vmeta['bytes']//1024} KiB gz, {vmeta['tris']:,} tris)", flush=True)

    summary_p = args.summary_out.expanduser().resolve() if args.summary_out else (Path(out_dir) / "integrate_summary.json")
    summary_p.parent.mkdir(parents=True, exist_ok=True)
    summary_p.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    return 0


def main() -> int:
    if _IN_BLENDER:
        argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
        return _run_inside_blender(argv)

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--workers", type=int, default=1, help="Parallel Blender worker processes across --ids")
    ap.add_argument("--summary-out", type=Path, default=None, help="Merged summary output path")
    ap.add_argument("--out-dir", type=Path, default=VEH_OUT)
    args, rest = ap.parse_known_args(sys.argv[1:])

    if not BLENDER_BIN.is_file():
        raise SystemExit(f"Blender binary not found: {BLENDER_BIN}")

    # Extract --ids list for multi-worker sharding when requested
    if args.workers > 1:
        id_ap = argparse.ArgumentParser(add_help=False)
        id_ap.add_argument("--ids", nargs="+", default=["car_mazda_3", "car_vinfast_vf3", "yamaha_exciter"])
        id_ns, other = id_ap.parse_known_args(rest)
        if len(id_ns.ids) > 1:
            import concurrent.futures
            import tempfile

            n_w = min(int(args.workers), len(id_ns.ids))
            shards = [id_ns.ids[i::n_w] for i in range(n_w)]
            out_dir = Path(args.out_dir).expanduser().resolve()
            merged_p = args.summary_out.expanduser().resolve() if args.summary_out else (out_dir / "integrate_summary.json")

            with tempfile.TemporaryDirectory(prefix="vnciv_iv_sum_") as td:
                shard_paths = [Path(td) / f"shard_{si}.json" for si in range(n_w)]

                def _run_shard(item: tuple[int, list[str]]) -> int:
                    si, ids_slice = item
                    cmd = [
                        str(BLENDER_BIN),
                        "--background",
                        "--factory-startup",
                        "--python-exit-code",
                        "1",
                        "--python",
                        str(Path(__file__).resolve()),
                        "--",
                        "--out-dir",
                        str(out_dir),
                        "--summary-out",
                        str(shard_paths[si]),
                        "--ids",
                        *ids_slice,
                        *other,
                    ]
                    return subprocess.run(cmd, check=False).returncode

                with concurrent.futures.ThreadPoolExecutor(max_workers=n_w) as ex:
                    codes = list(ex.map(_run_shard, list(enumerate(shards))))
                rc = max(codes, default=0)
                if rc == 0:
                    merged: dict[str, dict] = {}
                    for sp_f in shard_paths:
                        if sp_f.exists():
                            merged.update(json.loads(sp_f.read_text(encoding="utf-8")))
                    merged_p.parent.mkdir(parents=True, exist_ok=True)
                    merged_p.write_text(json.dumps(merged, indent=2) + "\n", encoding="utf-8")
                return rc

    extra_out = ["--out-dir", str(Path(args.out_dir).expanduser().resolve())]
    if args.summary_out:
        extra_out.extend(["--summary-out", str(args.summary_out.expanduser().resolve())])
    cmd = [
        str(BLENDER_BIN),
        "--background",
        "--factory-startup",
        "--python-exit-code",
        "1",
        "--python",
        str(Path(__file__).resolve()),
        "--",
        *extra_out,
        *rest,
    ]
    return subprocess.run(cmd, check=False).returncode


if __name__ == "__main__":
    raise SystemExit(main())
