"""Generalized Wave-1 Photoreal 6-View 2K PBR integration for hero cars, motorbikes, trikes, buses, and trucks.

Usage:
  blender --background --python tools/blender/photoreal/integrate_wave1.py -- --packs veh_06_cars_vn,veh_07_cars_toyota_honda
  blender --background --python tools/blender/photoreal/integrate_wave1.py -- --finalize
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

_HERE = Path(__file__).resolve().parent
_BLENDER_DIR = _HERE.parent
_ROOT = _BLENDER_DIR.parent.parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))
if str(_BLENDER_DIR) not in sys.path:
    sys.path.insert(0, str(_BLENDER_DIR))

import integrate_poc as ip  # noqa: E402
import project_6view as p6  # noqa: E402
import wave1_catalog as w1  # noqa: E402

INPUTS_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "inputs"
RAW_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "raw"
MAPS_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "maps"
VEH_OUT = _ROOT / "web" / "assets" / "game" / "vehicles"

WAVE1_MAP = {vid: (ref_k, pk, cat) for vid, ref_k, pk, cat in w1.WAVE1_HERO_VEHICLES}


def _hex_to_rgb01(hx: str) -> np.ndarray:
    hx = (hx or "#888888").strip()
    if len(hx) != 7 or not hx.startswith("#"):
        return np.array([0.5, 0.5, 0.5], dtype=np.float32)
    return np.array([int(hx[1:3], 16), int(hx[3:5], 16), int(hx[5:7], 16)], dtype=np.float32) / 255.0


def build_car_photoreal(B, sp: dict, albedo_size: int = 2048, map_size: int = 1024):
    """Generalized car/SUV/MPV/pickup 6-view PBR builder with dynamic door/glass/wheel-well cuts."""
    vid = sp["id"]
    if vid == "car_mazda_3":
        ip.build_mazda3_photoreal(B, sp)
        return

    from vehicles.builders_cars import build_car

    raw_glb = RAW_DIR / vid / "shape.glb"
    views_dir = INPUTS_DIR / vid
    if not raw_glb.exists() or not (views_dir / "left.png").exists():
        build_car(B, sp)
        return

    L_m, W_m, H_m = [float(x) for x in sp["dims_m"]]
    hw = W_m * 0.5

    obj = ip.load_raw_hy3d(raw_glb)
    ip.strip_hy3d_base_plate(obj)
    verts_tj = np.array([tuple(ip.C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    fitted_tj, orient_sc = ip.auto_orient_and_fit(verts_tj, views_dir, (L_m, W_m, H_m), return_score=True)
    if orient_sc < 0.35:
        print(f"  [SKIP] {vid} orient_score={orient_sc:.3f} < 0.35 -> keeping procedural clearcoat", flush=True)
        bpy.data.objects.remove(obj, do_unlink=True)
        build_car(B, sp)
        return
    build_car(B, sp)

    # Measure orientation sanity by checking quick bounding box IoU proxy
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
            print(f"  [{vid}] wheelbase Z nudge dz={dz:+.4f}m", flush=True)

    full_lo = fitted_tj.min(axis=0)
    full_hi = fitted_tj.max(axis=0)
    for i, v in enumerate(obj.data.vertices):
        v.co = ip.C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    # Record procedural door/trunk boxes and remove procedural outer shells
    door_boxes: dict[str, tuple[list[float], list[float]]] = {}
    for ph in B.pivots:
        if ph.name.startswith("door_") and ph.name in ph.parts:
            door_boxes[ph.name] = ip._asset_bbox(ph.parts[ph.name])
            ph.parts[ph.name].F = []
            gkey = f"{ph.name}_glass"
            if gkey in ph.parts:
                ph.parts[gkey].F = []
        elif ph.name == "trunk" and "trunk" in ph.parts:
            door_boxes["trunk"] = ip._asset_bbox(ph.parts["trunk"])
            ph.parts["trunk"].F = []
            if "trunk_glass" in ph.parts:
                ph.parts["trunk_glass"].F = []

    wheel_wells = [(w["pos"], w["r"]) for w in B.wheels]
    max_wy = max((wp[1] + r for wp, r in wheel_wells), default=0.72)

    def _in_wheel_well(pts_v: list[Vector]) -> bool:
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        if abs(c.x) < hw * 0.54 or c.y > (max_wy + 0.08):
            return False
        for wp, r in wheel_wells:
            if (c.x * wp[0] > 0) and math.hypot(c.y - wp[1], c.z - wp[2]) < (r + 0.038):
                return True
        return False

    # Dynamic beltline, roof-rail & door/trunk bisect planes
    door_heights = [bhi[1] for k, (_, bhi) in door_boxes.items() if k.startswith("door_")]
    y_belt = max(0.75, min(H_m * 0.68, (min(door_heights) - 0.14) if door_heights else H_m * 0.64))
    y_roof = H_m * 0.90
    x_pillar = hw * 0.66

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
    for y_cut in (round(y_belt, 3), round(y_roof, 3)):
        bisect_planes.append((Vector((0.0, y_cut, 0.0)), Vector((0, 1, 0))))
    for x_cut in (round(x_pillar, 3), -round(x_pillar, 3)):
        bisect_planes.append((Vector((x_cut, 0.0, 0.0)), Vector((1, 0, 0))))

    ip._clean_smooth_decimate(
        obj,
        _in_wheel_well,
        target_tris=22000,
        smooth_iters=2,
        smooth_factor=0.35,
        bisect_planes=bisect_planes,
    )
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = ip._extract_6panel_and_project(
        obj, vid, views_dir, sp["paints"][0]["hex"], albedo_size=albedo_size, map_size=map_size,
        proj_lo=full_lo, proj_hi=full_hi,
    )
    bpy.data.objects.remove(obj, do_unlink=True)

    albedo_arr = None
    albedo_png = MAPS_DIR / vid / "albedo.png"
    if albedo_png.exists():
        albedo_arr = p6.load_rgba(albedo_png)[:, :, :3]

    body_c = _hex_to_rgb01(sp["paints"][0]["hex"])
    body_sat = float((body_c.max() - body_c.min()) / max(float(body_c.max()), 1e-4))
    all_door_zs = [(blo[2], bhi[2]) for k, (blo, bhi) in door_boxes.items() if k.startswith("door_")]
    z_side_min = min((z0 for z0, _ in all_door_zs), default=-L_m * 0.25) + 0.04
    z_side_max = max((z1 for _, z1 in all_door_zs), default=L_m * 0.16) - 0.04
    z_ws_f = min(L_m * 0.28, z_side_max + 0.56)
    z_ws_r = max(-0.20, z_side_max - 0.30)
    z_rw_b = max(-L_m * 0.42, z_side_min - 0.55)
    z_rw_f = min(0.20, z_side_min + 0.10)

    def _is_glass_poly(pi: int, cx: float, cy: float, cz: float, ny_abs: float) -> bool:
        if cy < y_belt or cy > y_roof - 0.015 or abs(cx) > hw * 0.86:
            return False
        x_slope = (x_pillar - 0.02) - 0.14 * max(0.0, cy - y_belt)
        in_ws = (z_ws_r <= cz <= z_ws_f) and abs(cx) < x_slope and ny_abs > 0.36
        in_rw = (z_rw_b <= cz <= z_rw_f) and abs(cx) < (x_slope - 0.02) and ny_abs > 0.34
        in_side = (z_side_min <= cz <= z_side_max) and abs(cx) > (x_pillar + 0.01) and (y_belt <= cy <= y_roof - 0.02) and ny_abs < 0.55
        if not (in_ws or in_rw or in_side):
            return False
        if albedo_arr is not None:
            tri = tris_c[pi]
            u_m = sum(uvs_c[ci][0] for ci in tri) / 3.0
            v_m = sum(uvs_c[ci][1] for ci in tri) / 3.0
            ih, iw = albedo_arr.shape[:2]
            col = albedo_arr[min(ih - 1, max(0, int((1.0 - v_m) * (ih - 1)))), min(iw - 1, max(0, int(u_m * (iw - 1))))]
            mx, mn = float(col.max()), float(col.min())
            sat = (mx - mn) / max(mx, 1e-4)
            # Protect painted bodywork pillars matching primary body color or vivid chromatic paint
            if body_sat > 0.18 and (sat > 0.14 or float(np.linalg.norm(col - body_c)) < 0.28):
                return False
            if body_sat <= 0.18:
                lum = float(0.2126 * col[0] + 0.7152 * col[1] + 0.0722 * col[2])
                if lum > 0.58 and sat < 0.15:
                    return False
        return True

    body_polys: list[int] = []
    glass_polys: list[int] = []
    part_polys: dict[str, list[int]] = {k: [] for k in door_boxes}
    part_glass: dict[str, list[int]] = {k: [] for k in door_boxes if k.startswith("door_")}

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

    B.parts["body"] = ip._subset_raw_part(f"{vid}_body", body_polys, verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    if glass_polys:
        B.parts["glass"] = ip._subset_raw_part(f"{vid}_glass", glass_polys, verts_c, nrms_c, uvs_c, tris_c, None)

    for ph in B.pivots:
        pname = ph.name
        if pname in part_polys and part_polys[pname]:
            ph.parts[f"{pname}_pbr"] = ip._subset_raw_part(f"{vid}_{pname}_pbr", part_polys[pname], verts_c, nrms_c, uvs_c, tris_c, mat_spec)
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
                ph.parts[f"{pname}_card"] = ip._build_inner_door_card(f"{vid}_{pname}_card", blo, bhi, sx, skin_min_abs_x=skin_min_x)
        if pname in part_glass and part_glass[pname]:
            ph.parts[f"{pname}_glass"] = ip._subset_raw_part(f"{vid}_{pname}_glass", part_glass[pname], verts_c, nrms_c, uvs_c, tris_c, None)

    print(
        f"  [{vid}] body={len(body_polys)} glass={len(glass_polys)}"
        f" tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K WebP)",
        flush=True,
    )


def build_2w_photoreal(B, sp: dict, albedo_size: int = 1536, map_size: int = 768):
    """Generalized 2-wheel motorbike/scooter 6-view PBR builder preserving articulated wheels & steering."""
    vid = sp["id"]
    if vid == "yamaha_exciter":
        ip.build_exciter_photoreal(B, sp)
        return

    from vehicles.builders_2w import build_2w

    raw_glb = RAW_DIR / vid / "shape.glb"
    views_dir = INPUTS_DIR / vid
    if not raw_glb.exists() or not (views_dir / "left.png").exists():
        build_2w(B, sp)
        return

    L_m, W_m, H_m = [float(x) for x in sp["dims_m"]]
    obj = ip.load_raw_hy3d(raw_glb)
    ip.strip_hy3d_base_plate(obj)
    verts_tj = np.array([tuple(ip.C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    fitted_tj, orient_sc = ip.auto_orient_and_fit(verts_tj, views_dir, (L_m, W_m, H_m), height_override=H_m * 1.14, return_score=True)
    if orient_sc < 0.35:
        print(f"  [SKIP] {vid} orient_score={orient_sc:.3f} < 0.35 -> keeping procedural clearcoat", flush=True)
        bpy.data.objects.remove(obj, do_unlink=True)
        build_2w(B, sp)
        return
    build_2w(B, sp)

    wf = next(w for w in B.wheels if w["name"] == "wheel_f")
    wr = next(w for w in B.wheels if w["name"] == "wheel_r")
    wf_pos, wf_r = wf["pos"], wf["r"]
    wr_pos, wr_r = wr["pos"], wr["r"]

    f_zone = fitted_tj[(fitted_tj[:, 2] > 0.22) & (fitted_tj[:, 1] < wf_r + 0.08) & (np.abs(fitted_tj[:, 0]) < 0.10)]
    r_zone = fitted_tj[(fitted_tj[:, 2] < -0.22) & (fitted_tj[:, 1] < wr_r + 0.08) & (np.abs(fitted_tj[:, 0]) < 0.10)]
    if len(f_zone) > 30 and len(r_zone) > 30:
        zf_ai = float(np.median(f_zone[:, 2]))
        zr_ai = float(np.median(r_zone[:, 2]))
        wb_ai = zf_ai - zr_ai
        if wb_ai > 0.78:
            z_scale = max(0.84, min(1.18, (wf_pos[2] - wr_pos[2]) / wb_ai))
            fitted_tj[:, 2] = (fitted_tj[:, 2] - zr_ai) * z_scale + wr_pos[2]
            print(f"  [{vid}] axle lock: scale={z_scale:.3f}", flush=True)

    full_lo = fitted_tj.min(axis=0)
    full_hi = fitted_tj.max(axis=0)
    for i, v in enumerate(obj.data.vertices):
        v.co = ip.C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    def _in_2w_wheels(pts_v: list[Vector]) -> bool:
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        if abs(c.x) > 0.13:
            return False
        for wp, r in ((wf_pos, wf_r), (wr_pos, wr_r)):
            if math.hypot(c.y - wp[1], c.z - wp[2]) < (r + 0.072) and c.y < (wp[1] + r - 0.02):
                return True
        if math.hypot(c.y - wr_pos[1], c.z - wr_pos[2]) < (wr_r + 0.11) and c.y < (wr_pos[1] + 0.16) and c.z < wr_pos[2] - 0.10:
            return True
        return False

    ip._clean_smooth_decimate(obj, _in_2w_wheels, target_tris=18000, smooth_iters=2, smooth_factor=0.30)
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = ip._extract_6panel_and_project(
        obj, vid, views_dir, sp["paints"][0]["hex"], albedo_size=albedo_size, map_size=map_size,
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
        is_handlebar = cy > (steer_pos.y - 0.08) and cz > 0.08
        is_fork_fender = cy < (steer_pos.y - 0.09) and cz > (fork_line_z - 0.015) and cy < (wf_r * 2.1) and cz > wf_pos[2] - wf_r * 0.85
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

    B.parts["body"] = ip._subset_raw_part(f"{vid}_body", body_polys, verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    if steer_polys:
        B.parts["steer"] = ip._subset_raw_part(f"{vid}_steer", steer_polys, verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    elif "steer" in B.parts:
        B.parts["steer"].F = []
    if "steer_glass" in B.parts:
        B.parts["steer_glass"].F = []

    print(
        f"  [{vid}] body={len(body_polys)} steer={len(steer_polys)}"
        f" tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K WebP)",
        flush=True,
    )


def build_heavy3w_photoreal(B, sp: dict, is_heavy: bool, albedo_size: int = 1536, map_size: int = 768):
    """Photoreal 6-view PBR integration for trikes, buses, and trucks preserving procedural chassis & wheels."""
    vid = sp["id"]
    if is_heavy:
        from vehicles.builders_heavy import build_heavy as base_fn
    else:
        from vehicles.builders_3w import build_3w as base_fn

    raw_glb = RAW_DIR / vid / "shape.glb"
    views_dir = INPUTS_DIR / vid
    if not raw_glb.exists() or not (views_dir / "left.png").exists():
        base_fn(B, sp)
        return

    L_m, W_m, H_m = [float(x) for x in sp["dims_m"]]
    obj = ip.load_raw_hy3d(raw_glb)
    ip.strip_hy3d_base_plate(obj)
    verts_tj = np.array([tuple(ip.C_B2T @ v.co) for v in obj.data.vertices], dtype=np.float32)
    fitted_tj, orient_sc = ip.auto_orient_and_fit(verts_tj, views_dir, (L_m, W_m, H_m), return_score=True)
    if orient_sc < 0.35:
        print(f"  [SKIP] {vid} orient_score={orient_sc:.3f} < 0.35 -> keeping procedural clearcoat", flush=True)
        bpy.data.objects.remove(obj, do_unlink=True)
        base_fn(B, sp)
        return
    base_fn(B, sp)
    full_lo = fitted_tj.min(axis=0)
    full_hi = fitted_tj.max(axis=0)
    for i, v in enumerate(obj.data.vertices):
        v.co = ip.C_T2B @ Vector(fitted_tj[i].tolist())
    obj.data.update()

    wheels = [(w["pos"], w["r"]) for w in B.wheels]

    def _in_wheels(pts_v: list[Vector]) -> bool:
        c = sum(pts_v, Vector((0, 0, 0))) / max(1, len(pts_v))
        for wp, r in wheels:
            if abs(c.x - wp[0]) < (r * 0.68) and math.hypot(c.y - wp[1], c.z - wp[2]) < (r + 0.045) and c.y < (wp[1] + r + 0.05):
                return True
        return False

    ip._clean_smooth_decimate(obj, _in_wheels, target_tris=20000, smooth_iters=2, smooth_factor=0.30)
    verts_c, nrms_c, uvs_c, tris_c, poly_wv, maps = ip._extract_6panel_and_project(
        obj, vid, views_dir, sp["paints"][0]["hex"], albedo_size=albedo_size, map_size=map_size,
        proj_lo=full_lo, proj_hi=full_hi,
    )
    bpy.data.objects.remove(obj, do_unlink=True)

    # Clear procedural body/door/steer shells so photoreal shell takes over cleanly while pivots/wheels/seats stay articulated
    if "body" in B.parts:
        B.parts["body"].F = []
    if "glass" in B.parts:
        B.parts["glass"].F = []
    if "steer" in B.parts:
        B.parts["steer"].F = []
    if "steer_glass" in B.parts:
        B.parts["steer_glass"].F = []
    for ph in B.pivots:
        if ph.name.startswith(("door_", "trunk")):
            for A in ph.parts.values():
                A.F = []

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
    B.parts["body"] = ip._subset_raw_part(f"{vid}_body", list(range(len(tris_c))), verts_c, nrms_c, uvs_c, tris_c, mat_spec)
    print(
        f"  [{vid}] heavy3w tris={len(tris_c)}"
        f" tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K WebP)",
        flush=True,
    )


def _pack_builder_for(pk: str):
    from vehicles.builders_2w import build_2w
    from vehicles.builders_3w import build_3w
    from vehicles.builders_cars import build_car
    from vehicles.builders_heavy import build_heavy

    if pk in ("veh_01_bicycles", "veh_02_moto_pre1975", "veh_03_moto_baocap_misc", "veh_04a_moto_honda", "veh_04b_moto_yamaha_suzuki"):
        base_fn = build_2w
    elif pk == "veh_05_trikes":
        base_fn = build_3w
    elif pk == "veh_14_heavy_bus_truck":
        base_fn = build_heavy
    else:
        base_fn = build_car

    def _fn(B, sp):
        info = WAVE1_MAP.get(sp["id"])
        if not info:
            base_fn(B, sp)
            return
        cat = info[2]
        if cat == "car":
            build_car_photoreal(B, sp, albedo_size=2048, map_size=1024)
        elif cat == "2w":
            build_2w_photoreal(B, sp, albedo_size=2048 if sp["id"] == "yamaha_exciter" else 1536, map_size=1024 if sp["id"] == "yamaha_exciter" else 768)
        else:
            albedo_sz = 2048 if pk == "veh_05_trikes" else 1536
            build_heavy3w_photoreal(B, sp, is_heavy=(pk == "veh_14_heavy_bus_truck"), albedo_size=albedo_sz, map_size=albedo_sz // 2)

    return _fn


def finalize_manifest():
    from vehicles.build_all import _update_manifest

    all_res = {}
    for mp in sorted(MAPS_DIR.glob("pack_res_*.json")):
        d = json.loads(mp.read_text(encoding="utf-8"))
        all_res.update(d)
    if all_res:
        _update_manifest(str(VEH_OUT), all_res, full_reset=False)
        print(f"[finalize] merged {len(all_res)} vehicle packs into manifest.json", flush=True)


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--packs", default="", help="Comma-separated pack IDs to rebuild")
    ap.add_argument("--finalize", action="store_true", help="Merge pack_res_*.json into vehicles manifest.json")
    args = ap.parse_args(argv)

    if args.finalize:
        finalize_manifest()
        return

    from vehicles.catalog import PACKS
    from vehicles.core import build_pack

    out_dir = str(VEH_OUT)
    affected = sorted({pk for _, _, pk, _ in w1.WAVE1_HERO_VEHICLES})
    want = [p.strip() for p in args.packs.split(",") if p.strip()] if args.packs else affected

    MAPS_DIR.mkdir(parents=True, exist_ok=True)
    results = {}
    for pk in want:
        if pk not in PACKS:
            raise SystemExit(f"Unknown pack {pk}")
        results[pk] = build_pack(pk, PACKS[pk], _pack_builder_for(pk), out_dir)
        (MAPS_DIR / f"pack_res_{pk}.json").write_text(json.dumps({pk: results[pk]}) + "\n", encoding="utf-8")

    if not args.packs:
        finalize_manifest()


if __name__ == "__main__":
    main()
