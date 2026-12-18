"""Batch-upgrade all 64 NPC character GLB packs to 1.5K-2K PBR with portrait faces, BVH AO, and intact hair."""
from __future__ import annotations

import argparse
import gzip
import json
import math
import os
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

_HERE = Path(__file__).resolve().parent
_BLENDER_DIR = _HERE.parent
_ROOT = _BLENDER_DIR.parent.parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))
if str(_BLENDER_DIR) not in sys.path:
    sys.path.insert(0, str(_BLENDER_DIR))

import integrate_poc as ip  # noqa: E402
import project_6view as p6  # noqa: E402

FACES_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "faces"
MAPS_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "maps"
CHARS_OUT = _ROOT / "web" / "assets" / "game" / "chars"

# Dedicated 64-NPC mapping onto 35 calibrated Vietnamese portraits covering ages, genders, roles & ethnic groups
NPC_PORTRAIT_MAP: dict[str, str] = {
    "man": "young_m",
    "woman": "young_f",
    "aodai": "aodai_f",
    "farmer": "weath_m",
    "vendor": "vendor_f",
    "office": "office_m",
    "worker": "mechanic_m",
    "elder": "elder_f",
    "farmer_f": "auntie_f",
    "office_f": "city_f",
    "rider": "driver_m",
    "child": "child",
    "pyjama_f": "auntie_f",
    "sunjacket_f": "sales_f",
    "shorts_m": "ath_m",
    "elder_m": "elder_m",
    "winter_m": "office_m",
    "hmong_f": "hmong_f",
    "thai_f": "aodai_f",
    "dao_f": "vendor_f",
    "ede_f": "sanit_f",
    "vendor_ganh": "auntie_f",
    "artisan": "labor_m",
    "monk": "monk_m",
    "monk_khmer": "monk_khmer",
    "tay_f": "bank_f",
    "cham_f": "jogger_f",
    "elder_f": "elder_kinh_f",
    "student_aodai": "aodai_f",
    "school_boy": "student_m",
    "xeom_driver": "driver_m",
    "hmong_m": "photo_m",
    "dao_m": "labor_m",
    "fisherman": "labor_m",
    "guard": "cop_m",
    "porter": "porter_m",
    "police": "cop_m",
    "doctor": "doctor_m",
    "csgt": "csgt_m",
    "firefighter": "soldier_m",
    "soldier": "soldier_m",
    "militia": "ath_m",
    "nurse": "nurse_f",
    "pharmacist": "bank_f",
    "teacher_f": "city_f",
    "teacher_m": "exec_m",
    "univ_student": "student_m",
    "businessman": "exec_m",
    "engineer": "mechanic_m",
    "tech_dev": "photo_m",
    "bank_staff": "bank_f",
    "shipper": "barber_m",
    "taxi_driver": "driver_m",
    "cyclo_driver": "elder_m",
    "chef": "chef_m",
    "barista_waiter": "sales_f",
    "barber_salon": "barber_m",
    "tour_guide": "jogger_f",
    "mechanic": "porter_m",
    "electrician": "mechanic_m",
    "sanitation": "sanit_f",
    "factory_worker": "factory_f",
    "artist_photographer": "photo_m",
    "athlete_jogger": "jogger_f",
}

FACE_PORTRAIT_MAP: dict[str, str] = {
    "face_m1": "young_m",
    "face_m4": "student_m",
    "face_m3": "ath_m",
    "face_m7": "doctor_m",
    "face_m2": "weath_m",
    "face_m5": "chef_m",
    "face_m6": "mechanic_m",
    "face_m8": "porter_m",
    "face_el_m": "elder_m",
    "face_f1": "young_f",
    "face_f3": "nurse_f",
    "face_f7": "bank_f",
    "face_f4": "jogger_f",
    "face_f5": "city_f",
    "face_f2": "auntie_f",
    "face_f6": "vendor_f",
    "face_el": "elder_f",
    "face_ch": "child",
}

CDN_CTR = [0.00014859437942504883, 0.8045068979263306, -0.006241127848625183]
CDN_HALF = 0.8159632682800293


def _hex_to_rgb01(hx: str) -> np.ndarray:
    hx = hx.strip()
    if len(hx) != 7 or not hx.startswith("#"):
        return np.array([0.8, 0.8, 0.8], dtype=np.float32)
    return np.array([int(hx[1:3], 16), int(hx[3:5], 16), int(hx[5:7], 16)], dtype=np.float32) / 255.0


def _classify_piece_tag(cid: str, pname: str, dec_v: np.ndarray, fab_val: int, is_shaved: bool = False) -> int:
    if pname == "skin":
        return 0
    if pname == "hair" and is_shaved:
        return 0
    if pname.startswith("hair"):
        return 5
    if pname in ("eyes", "lashes", "lids"):
        return 6
    if pname in ("sash_cross", "sash", "sash_trim", "vest_stripe", "reflective_trim", "whistle_cord", "band") or (int(fab_val) & 15) == 4:
        return 2
    if pname in ("belt", "holster"):
        return 7
    if cid in ("csgt", "police", "guard", "militia") and pname in ("pocket_flap", "pocket"):
        y_mean = float(dec_v[:, 1].mean()) if len(dec_v) else 1.1
        return 7 if y_mean < 1.0 else 1
    if pname in ("boots", "shoes", "sneakers", "sole", "outsole", "shoe_trim", "clogs", "sandals"):
        return 3
    if pname == "strap" and (int(fab_val) & 31) in (21, 23):
        return 3
    if pname in (
        "buckle", "buckle_star", "button", "pocket_btn", "chest_crest",
        "epaulette_bar", "epaulette_btn", "steth_bell", "steth_tip",
        "watch_case", "zipper", "zipper_pull", "piping",
        "necklace", "earring", "bracelet", "backpack_zip",
    ):
        return 4
    if pname in ("collar_tab", "epaulette", "badge", "badge_115", "badge_115_cross", "scarf_red", "pompom"):
        return 8
    if pname in ("chest_badge", "watch_dial"):
        return 9
    return 1


_TRIM_PIECE_TOKENS = (
    "collar", "lapel", "epaulette", "tie", "scarf", "pocket", "badge", "crest",
    "button", "btn", "piping", "placket", "binding", "cord", "sash", "lanyard",
    "steth", "buckle", "zipper", "zip", "watch", "medal", "necklace", "earring",
    "bracelet", "holster", "pompom",
)

_UPPER_PIECE_TOKENS = (
    "top", "inner_top", "vest", "apron", "coat_skirt", "dress", "robe",
    "poncho", "panel_f", "panel_b", "headwrap", "backpack", "clipboard", "bag",
)


def _piece_hi_ratio(pname: str, raw_ratio: float | None) -> float:
    """Keep collars, lapels, chest shells, badges, buttons, trim, and head features at 1.0 with zero tearing."""
    r = float(raw_ratio) if raw_ratio is not None else 0.65
    if pname.startswith("hair") or pname in ("eyes", "lashes", "lids", "headwrap", "headwrap_band"):
        return 1.0
    if any(tok in pname for tok in _TRIM_PIECE_TOKENS):
        return 1.0
    if pname in _UPPER_PIECE_TOKENS or any(
        pname.startswith(tok) for tok in ("panel_", "coat_", "apron", "vest", "skirt", "dress", "robe", "poncho", "sash")
    ):
        return 1.0
    if pname == "skin":
        return max(r, 0.85)
    return max(r, 0.85)


def _zone_of_piece(pname: str, ptag: int, is_shaved: bool) -> str:
    """Assign each non-head triangle to an isolated material UV zone so colors never bleed."""
    if ptag == 6:
        return "eyes"
    if ptag == 5:
        return "hair"
    if ptag == 0 or (pname == "hair" and is_shaved):
        return "skin_body"
    if ptag == 3:
        return "shoes"
    if ptag in (2, 4, 8, 9) or any(tok in pname for tok in _TRIM_PIECE_TOKENS) or pname.startswith("headwrap"):
        return "trim"
    if pname in _UPPER_PIECE_TOKENS or any(pname.startswith(tok) for tok in ("panel_", "coat_", "apron", "vest", "bag", "clipboard")):
        return "upper"
    return "lower"


def _cluster_pieces_by_color(
    polys: np.ndarray,
    poly_piece: np.ndarray,
    poly_rgb: np.ndarray,
    max_k: int = 3,
    dist_thr: float = 0.20,
) -> list[np.ndarray]:
    """Group polygon indices into <= max_k distinct vertex-color buckets so white & dark garments never share pixels."""
    if not len(polys):
        return []
    pids = np.unique(poly_piece[polys])
    p_cols = []
    for pid in pids:
        m = polys[poly_piece[polys] == pid]
        p_cols.append((pid, poly_rgb[m].mean(axis=0)))

    clusters: list[tuple[np.ndarray, list[int]]] = []
    for pid, col in p_cols:
        best_i = -1
        best_d = 1e9
        for ci, (ccol, _) in enumerate(clusters):
            d = float(np.linalg.norm(col - ccol))
            if d < best_d:
                best_d = d
                best_i = ci
        if best_i >= 0 and (best_d < dist_thr or len(clusters) >= max_k):
            ccol, plist = clusters[best_i]
            plist.append(int(pid))
            clusters[best_i] = (0.5 * (ccol + col), plist)
        else:
            clusters.append((col, [int(pid)]))

    return [polys[np.isin(poly_piece[polys], plist)] for _, plist in clusters if len(plist)]


def _split_rect_vertical(
    rect: tuple[float, float, float, float],
    buckets: list[np.ndarray],
    verts: np.ndarray,
    tris: np.ndarray,
    gutter: float = 0.016,
) -> list[tuple[np.ndarray, tuple[float, float, float, float]]]:
    """Split a zone UV rect vertically across color buckets with generous gutter >= dilation width."""
    if len(buckets) <= 1:
        return [(b, rect) for b in buckets if len(b)]
    u0, v0, u1, v1 = rect
    # Compute 3D surface area weight per bucket (min 20% height share so small bright badges keep crisp texels)
    areas = []
    for b in buckets:
        v = verts[tris[b]]
        a = 0.5 * np.linalg.norm(np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0]), axis=1).sum()
        areas.append(math.sqrt(max(float(a), 1e-5)))
    total = sum(areas) or 1.0
    weights = [max(0.20, a / total) for a in areas]
    wsum = sum(weights)
    weights = [w / wsum for w in weights]

    n = len(buckets)
    avail = max(0.05, (v1 - v0) - gutter * (n - 1))
    out: list[tuple[np.ndarray, tuple[float, float, float, float]]] = []
    cur_v = v0
    for idx, (b, w) in enumerate(zip(buckets, weights)):
        h = avail * w
        top_v = v1 if idx == n - 1 else min(v1, cur_v + h)
        out.append((b, (u0, cur_v, u1, top_v)))
        cur_v = top_v + gutter
    return out


def _unwrap_zone_polys(
    me,
    verts: np.ndarray,
    tris: np.ndarray,
    uv_out: np.ndarray,
    polys: np.ndarray,
    rect: tuple[float, float, float, float],
    island_margin: float = 0.045,
):
    """Unwrap one isolated polygon bucket cleanly into rect [u0, v0, u1, v1] with planar fallback."""
    if not len(polys):
        return
    u0, v0, u1, v1 = rect
    du, dv = max(1e-4, u1 - u0), max(1e-4, v1 - v0)

    bpy.ops.object.mode_set(mode="OBJECT")
    for x in me.vertices:
        x.select = False
    for x in me.edges:
        x.select = False
    for x in me.polygons:
        x.select = False
    for pi in polys:
        p = me.polygons[int(pi)]
        p.select = True
        for vi in p.vertices:
            me.vertices[vi].select = True

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.uv.smart_project(angle_limit=1.40, island_margin=island_margin)
    bpy.ops.object.mode_set(mode="OBJECT")

    uv_l = me.uv_layers.active.data
    us = [float(uv_l[li].uv[0]) for pi in polys for li in me.polygons[int(pi)].loop_indices]
    vs = [float(uv_l[li].uv[1]) for pi in polys for li in me.polygons[int(pi)].loop_indices]
    u_lo, u_hi = min(us), max(us)
    v_lo, v_hi = min(vs), max(vs)
    if (u_hi - u_lo) < 1e-4 or (v_hi - v_lo) < 1e-4:
        # Clean planar fallback if degenerate sliver
        pts_b = verts[tris[polys]].reshape(-1, 3)
        px0, px1 = float(pts_b[:, 0].min()), max(float(pts_b[:, 0].max()), float(pts_b[:, 0].min()) + 1e-4)
        py0, py1 = float(pts_b[:, 1].min()), max(float(pts_b[:, 1].max()), float(pts_b[:, 1].min()) + 1e-4)
        for pi in polys:
            for li in me.polygons[int(pi)].loop_indices:
                pt = verts[me.loops[li].vertex_index]
                uu = (float(pt[0]) - px0) / (px1 - px0)
                vv = (float(pt[1]) - py0) / (py1 - py0)
                uv_out[li, 0] = u0 + uu * du
                uv_out[li, 1] = v0 + vv * dv
        return

    for pi in polys:
        for li in me.polygons[int(pi)].loop_indices:
            uu = (float(uv_l[li].uv[0]) - u_lo) / (u_hi - u_lo)
            vv = (float(uv_l[li].uv[1]) - v_lo) / (v_hi - v_lo)
            uv_out[li, 0] = u0 + uu * du
            uv_out[li, 1] = v0 + vv * dv


def _pack_npc_uvs(
    verts: np.ndarray,
    normals: np.ndarray,
    tris: np.ndarray,
    head_skin_mask: np.ndarray,
    poly_zone: np.ndarray,
    poly_piece: np.ndarray,
    poly_rgb: np.ndarray,
    head_ctr: np.ndarray | None = None,
):
    """Unwrap character cleanly: full intact cylindrical head skin on left half; color-isolated material zones on right half."""
    me = bpy.data.meshes.new("npc_uv_tmp")
    obj = bpy.data.objects.new("npc_uv_tmp", me)
    bpy.context.scene.collection.objects.link(obj)
    bl_verts = [tuple(ip.C_T2B @ Vector(v.tolist())) for v in verts]
    me.from_pydata(bl_verts, [], tris.tolist())
    me.update()

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")

    h_ctr = np.asarray(head_ctr, dtype=np.float32) if head_ctr is not None else np.array([0.0, 1.43, 0.03], dtype=np.float32)
    uv_out = np.zeros((len(me.loops), 2), dtype=np.float32)

    # Keep outer forward/side head triangles (positive cylindrical UV winding & outward-facing normal); route inner mouth/eye/ear cavities to skin_body
    face_is_head = np.array([bool(head_skin_mask[tris[pi]].all()) for pi in range(len(me.polygons))], dtype=bool)
    z_axis_ref = float(h_ctr[2])
    for pi in np.where(face_is_head)[0]:
        t = tris[int(pi)]
        v0, v1, v2 = verts[t[0]], verts[t[1]], verts[t[2]]
        fn = np.cross(v1 - v0, v2 - v0)
        fn_len = float(np.linalg.norm(fn))
        if fn_len < 1e-10:
            face_is_head[int(pi)] = False
            poly_zone[int(pi)] = "skin_body"
            continue
        fn /= fn_len
        ctr = (v0 + v1 + v2) / 3.0
        rad = ctr - h_ctr
        rad_len = float(np.linalg.norm(rad))
        if rad_len > 1e-8:
            rad /= rad_len
        is_front_vis = float(fn[2]) > 0.05 and float(ctr[2]) > z_axis_ref + 0.050 and abs(float(ctr[0])) < 0.075
        if float(np.dot(fn, rad)) <= (-0.42 if is_front_vis else -0.25):
            face_is_head[int(pi)] = False
            poly_zone[int(pi)] = "skin_body"
            continue
        a = [math.atan2(float(verts[vi][0]), float(verts[vi][2] - z_axis_ref)) for vi in t]
        if max(a) - min(a) > math.pi:
            a = [ang + 2.0 * math.pi if ang < 0 else ang for ang in a]
        uv_det = (a[1] - a[0]) * float(v2[1] - v0[1]) - (a[2] - a[0]) * float(v1[1] - v0[1])
        if uv_det <= 0.0 or (max(a) - min(a)) > 0.32:
            face_is_head[int(pi)] = False
            poly_zone[int(pi)] = "skin_body"
    for pi in np.where(~face_is_head)[0]:
        if poly_zone[int(pi)] not in ("skin_body", "eyes", "hair", "shoes", "trim", "upper", "lower"):
            poly_zone[int(pi)] = "skin_body"
    h_polys = np.where(face_is_head)[0]
    b_polys = np.where(~face_is_head)[0]

    # Left half [0.03..0.47, 0.04..0.96]: continuous cylindrical UV unwrap of head skin centered on +Z nose
    hy_pts = verts[tris[h_polys]] if len(h_polys) else np.zeros((0, 3, 3), dtype=np.float32)
    hy_min = float(hy_pts[:, :, 1].min()) if len(hy_pts) else 1.32
    hy_max = float(hy_pts[:, :, 1].max()) if len(hy_pts) else 1.51
    hy_span = max(0.05, hy_max - hy_min)
    for pi in h_polys:
        p = me.polygons[int(pi)]
        angles = []
        vs_v = []
        for li in p.loop_indices:
            pt = verts[me.loops[li].vertex_index]
            ang = math.atan2(float(pt[0]), float(pt[2] - z_axis_ref))
            angles.append(ang)
            vs_v.append((float(pt[1]) - hy_min) / hy_span)
        if max(angles) - min(angles) > math.pi:
            angles = [a + 2.0 * math.pi if a < 0 else a for a in angles]
        for ci, li in enumerate(p.loop_indices):
            u_norm = 0.5 + angles[ci] / (2.0 * math.pi)
            uv_out[li, 0] = 0.03 + max(0.0, min(1.0, u_norm)) * 0.44
            uv_out[li, 1] = 0.04 + max(0.0, min(1.0, vs_v[ci])) * 0.92

    # Right half [0.505..0.985, 0.015..0.985]: strict non-overlapping material zones + color-bucket split (>=0.016 gutter)
    zone_rects: dict[str, tuple[float, float, float, float]] = {
        "skin_body": (0.505, 0.015, 0.785, 0.195),
        "eyes": (0.805, 0.015, 0.985, 0.115),
        "hair": (0.805, 0.132, 0.985, 0.345),
        "shoes": (0.805, 0.362, 0.985, 0.545),
        "trim": (0.805, 0.562, 0.985, 0.985),
        "lower": (0.505, 0.212, 0.785, 0.525),
        "upper": (0.505, 0.542, 0.785, 0.985),
    }
    zone_max_k = {"skin_body": 1, "eyes": 2, "hair": 1, "shoes": 2, "trim": 3, "lower": 2, "upper": 3}

    for zname, rect in zone_rects.items():
        z_polys = b_polys[poly_zone[b_polys] == zname]
        if not len(z_polys):
            continue
        k = zone_max_k[zname]
        if k <= 1:
            _unwrap_zone_polys(me, verts, tris, uv_out, z_polys, rect, island_margin=0.045)
        else:
            buckets = _cluster_pieces_by_color(z_polys, poly_piece, poly_rgb, max_k=k, dist_thr=0.22)
            for b_polys_sub, sub_rect in _split_rect_vertical(rect, buckets, verts, tris, gutter=0.016):
                _unwrap_zone_polys(me, verts, tris, uv_out, b_polys_sub, sub_rect, island_margin=0.045)

    src_idx: list[int] = []
    out_uv: list[tuple[float, float]] = []
    out_tris: list[tuple[int, int, int]] = []
    vmap: dict[tuple[int, int, int], int] = {}
    for p in me.polygons:
        t = []
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            uv = uv_out[li]
            key = (vi, round(float(uv[0]) * 65535), round(float(uv[1]) * 65535))
            if key not in vmap:
                vmap[key] = len(src_idx)
                src_idx.append(vi)
                out_uv.append((float(uv[0]), float(uv[1])))
            t.append(vmap[key])
        out_tris.append(tuple(t))

    src_arr = np.asarray(src_idx, dtype=np.int32)
    uv_arr = np.asarray(out_uv, dtype=np.float32)
    tri_arr = np.asarray(out_tris, dtype=np.int32)
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(me)
    return verts[src_arr], src_arr, uv_arr, tri_arr


def _box_blur_2d(field: np.ndarray, rad: int) -> np.ndarray:
    """Fast O(H*W) separable 2D box blur with edge clamping for smooth illumination fields."""
    if rad <= 0:
        return field
    k = 2 * rad + 1
    p = np.pad(field, ((rad, rad), (rad, rad)), mode="edge")
    cs = np.empty((p.shape[0] + 1, p.shape[1]), dtype=np.float32)
    cs[0] = 0.0
    np.cumsum(p, axis=0, dtype=np.float32, out=cs[1:])
    v = (cs[k:] - cs[:-k]) / float(k)
    cs2 = np.empty((v.shape[0], v.shape[1] + 1), dtype=np.float32)
    cs2[:, 0] = 0.0
    np.cumsum(v, axis=1, dtype=np.float32, out=cs2[:, 1:])
    return (cs2[:, k:] - cs2[:, :-k]) / float(k)


def _harmonize_portrait_to_skin(
    cid: str,
    face_png: Path,
    face_lm: dict[str, float],
    skin_target_rgb: np.ndarray,
) -> Path:
    """Shift portrait cheek tone smoothly toward the character's target skin RGB for seamless chin-to-neck blending."""
    arr = p6.load_rgba(face_png)  # top-down float32 (H, W, 4) in [0, 1]
    rgb = arr[..., :3]
    fh, fw = rgb.shape[:2]
    rcx = float(face_lm["cx"])
    rey = float(face_lm["eye_y"])
    rdx = max(55.0, float(face_lm["half_dx"]))
    rny = float(face_lm["nose_y"])
    rmy = float(face_lm["mouth_y"])

    cy0, cy1 = max(0, int(rey + 0.45 * (rny - rey))), min(fh, int(rmy))
    cl0, cl1 = max(0, int(rcx - rdx * 1.40)), max(1, int(rcx - rdx * 0.55))
    cr0, cr1 = min(fw - 1, int(rcx + rdx * 0.55)), min(fw, int(rcx + rdx * 1.40))
    a_chan = np.clip(arr[..., 3:4], 0.0, 1.0)
    fg_mask = a_chan[..., 0] > 0.85
    cheek_l = rgb[cy0:cy1, cl0:cl1]
    cheek_r = rgb[cy0:cy1, cr0:cr1]
    ml = fg_mask[cy0:cy1, cl0:cl1]
    mr = fg_mask[cy0:cy1, cr0:cr1]
    l_valid = cheek_l[ml] if ml.sum() >= 20 else cheek_l.reshape(-1, 3)
    r_valid = cheek_r[mr] if mr.sum() >= 20 else cheek_r.reshape(-1, 3)
    if l_valid.shape[0] >= 20 and r_valid.shape[0] >= 20:
        l_lum = float(np.median(0.2126 * l_valid[:, 0] + 0.7152 * l_valid[:, 1] + 0.0722 * l_valid[:, 2]))
        r_lum = float(np.median(0.2126 * r_valid[:, 0] + 0.7152 * r_valid[:, 1] + 0.0722 * r_valid[:, 2]))
        mid_lum = 0.5 * (l_lum + r_lum)
        if min(l_lum, r_lum) > 0.08:
            gl = max(0.84, min(1.22, (mid_lum / l_lum) ** 0.70))
            gr = max(0.84, min(1.22, (mid_lum / r_lum) ** 0.70))
            xs = np.arange(fw, dtype=np.float32)
            gain = np.interp(xs, [rcx - rdx * 1.15, rcx, rcx + rdx * 1.15], [gl, 1.0, gr]).astype(np.float32)
            rgb = np.clip(rgb * (1.0 - a_chan + a_chan * gain[None, :, None]), 0.0, 1.0)

    cheek = np.concatenate([l_valid, r_valid], axis=0)
    if len(cheek) < 20:
        return face_png

    p_cheek = np.clip(np.median(cheek, axis=0), 0.18, 0.92).astype(np.float32)
    cheek_lum = float(0.2126 * p_cheek[0] + 0.7152 * p_cheek[1] + 0.0722 * p_cheek[2])

    # Replace transparent/feathered (0,0,0) backdrop pixels with clean skin tone so bilinear filtering never bruises jaw/cheeks
    w_bg = np.clip((0.92 - a_chan) / 0.62, 0.0, 1.0).astype(np.float32)
    rgb = rgb * (1.0 - w_bg) + p_cheek[None, None, :] * w_bg

    # Feature-masked 2D Retinex + jaw/eye-socket shadow neutralizer (smooth elliptical weights, zero rectangular stamps)
    ys_g = np.arange(fh, dtype=np.float32)[:, None]
    xs_g = np.arange(fw, dtype=np.float32)[None, :]
    d_y_en = max(26.0, rny - rey)
    d_y_nm = max(20.0, rmy - rny)
    brow_top_y = rey - 0.42 * max(30.0, rny - rey)
    rchin_y = float(face_lm.get("chin_y", rmy + 1.15 * d_y_nm))

    def _feat_ell(cx0: float, cy0_e: float, rx: float, ry: float) -> np.ndarray:
        d2 = ((xs_g - cx0) / rx) ** 2 + ((ys_g - cy0_e) / ry) ** 2
        return np.clip(1.0 - np.maximum(d2 - 0.30, 0.0) / 0.70, 0.0, 1.0).astype(np.float32)

    # Protect strictly irises/lashes, brows, nostrils, and closed mouth — leave under-eye/socket cast shadows open for equalization
    feat_w = np.maximum.reduce([
        _feat_ell(rcx - rdx, rey, 0.30 * rdx, 0.17 * d_y_en),
        _feat_ell(rcx + rdx, rey, 0.30 * rdx, 0.17 * d_y_en),
        _feat_ell(rcx - rdx, rey - 0.34 * d_y_en, 0.44 * rdx, 0.12 * d_y_en),
        _feat_ell(rcx + rdx, rey - 0.34 * d_y_en, 0.44 * rdx, 0.12 * d_y_en),
        _feat_ell(rcx, rny + 0.04 * d_y_en, 0.36 * rdx, 0.18 * d_y_en),
        _feat_ell(rcx, rmy, 0.58 * rdx, 0.32 * d_y_nm),
    ])

    face_cy = 0.5 * (brow_top_y - 0.70 * d_y_en + rchin_y + 0.35 * d_y_en)
    face_ry = max(65.0, 0.5 * ((rchin_y + 0.35 * d_y_en) - (brow_top_y - 0.70 * d_y_en)))
    d2_face = ((xs_g - rcx) / (2.25 * rdx)) ** 2 + ((ys_g - face_cy) / face_ry) ** 2
    w_ell = np.clip(1.0 - np.maximum(d2_face - 0.65, 0.0) / 0.35, 0.0, 1.0).astype(np.float32)

    # Measure brighter cheek reference after L-R balancing so heavily shaded half-faces equalize cleanly up toward lit skin
    chk_eq_l = rgb[cy0:cy1, cl0:cl1][ml] if ml.sum() >= 20 else cheek_l.reshape(-1, 3)
    chk_eq_r = rgb[cy0:cy1, cr0:cr1][mr] if mr.sum() >= 20 else cheek_r.reshape(-1, 3)
    chk_all = np.concatenate([chk_eq_l, chk_eq_r], axis=0)
    chk_lums = 0.2126 * chk_all[:, 0] + 0.7152 * chk_all[:, 1] + 0.0722 * chk_all[:, 2]
    lit_mask = chk_lums >= float(np.percentile(chk_lums, 62))
    p_lit = np.clip(np.median(chk_all[lit_mask], axis=0) if np.any(lit_mask) else p_cheek, 0.20, 0.92).astype(np.float32)
    lit_lum = max(cheek_lum, float(0.2126 * p_lit[0] + 0.7152 * p_lit[1] + 0.0722 * p_lit[2]))

    pix_lum = (0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]).astype(np.float32)
    # Keep dark forehead hair (< 0.45 * cheek_lum) out of illumination estimation without touching shaded forehead skin
    is_dark_bangs = (ys_g < brow_top_y) & (pix_lum < cheek_lum * 0.45)
    w_skin = np.clip((a_chan[..., 0] - 0.45) / 0.45, 0.0, 1.0) * (1.0 - feat_w) * (~is_dark_bangs)
    lum_in = pix_lum * w_skin + lit_lum * (1.0 - w_skin)
    rad_illum = max(28, int(0.45 * rdx))
    illum = _box_blur_2d(_box_blur_2d(lum_in, rad_illum), rad_illum)

    rad_det = max(14, int(0.20 * rdx))
    rgb_in = rgb * w_skin[..., None] + p_lit[None, None, :] * (1.0 - w_skin[..., None])
    rgb_blur = np.stack([_box_blur_2d(rgb_in[..., c], rad_det) for c in range(3)], axis=-1)
    detail = rgb - rgb_blur

    illum_target = np.where(
        illum < lit_lum * 0.98,
        0.08 * illum + 0.92 * lit_lum,
        np.where(illum > lit_lum * 1.12, 0.45 * illum + 0.55 * lit_lum, illum),
    )
    eq_gain = np.clip(illum_target / np.maximum(illum, 0.08), 0.82, 2.45)
    eq_eff = 1.0 + (eq_gain - 1.0) * w_skin * w_ell
    rgb = np.clip(rgb * eq_eff[..., None], 0.0, 1.0)

    # Neutralize remaining muddy/bruised lower-cheek, eye-socket, or jaw shadow blotches while keeping micro-pores crisp
    lum_eq = (0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]).astype(np.float32)
    blotch = (w_ell > 0.02) & (lum_eq < 0.89 * lit_lum) & (~is_dark_bangs)
    if np.any(blotch):
        w_lift = np.where(
            blotch,
            np.clip((0.91 * lit_lum - lum_eq) / max(0.06, 0.20 * lit_lum), 0.0, 0.95) * (1.0 - feat_w) * w_ell,
            0.0,
        )
        lum_floor = np.maximum(lum_eq, 0.89 * lit_lum)
        clean_shadow = p_lit[None, None, :] * (lum_floor / max(0.10, lit_lum))[..., None] + detail * 0.68
        rgb = np.clip(rgb * (1.0 - w_lift[..., None]) + clean_shadow * w_lift[..., None], 0.0, 1.0)

    # Smooth elliptical bangs fade ONLY for genuinely dark hair (< 0.48 * cheek_lum) over forehead (no square stamps)
    fore_w = np.clip((brow_top_y - ys_g) / max(12.0, 0.28 * d_y_en), 0.0, 1.0) * np.exp(-0.5 * ((xs_g - rcx) / (1.35 * rdx)) ** 4)
    in_fore_zone = (fore_w > 0.05) & (pix_lum < cheek_lum * 0.48)
    if np.any(in_fore_zone):
        fade = np.clip((pix_lum - cheek_lum * 0.30) / max(0.04, cheek_lum * 0.18), 0.0, 1.0)
        eff_fade = 1.0 - (1.0 - fade) * fore_w
        a_chan = np.where(in_fore_zone, a_chan[..., 0] * eff_fade, a_chan[..., 0])[..., None]
        rgb = np.where(in_fore_zone[..., None], p_cheek[None, None, :], rgb)

    target = np.clip(skin_target_rgb * 0.96, 0.22, 0.90)
    ratio = target / np.maximum(p_cheek, 0.08)
    p_lum = max(0.15, float(0.2126 * p_cheek[0] + 0.7152 * p_cheek[1] + 0.0722 * p_cheek[2]))
    t_lum = max(0.15, float(0.2126 * target[0] + 0.7152 * target[1] + 0.0722 * target[2]))
    lum_scale = max(0.76, min(1.26, 0.25 + 0.75 * (t_lum / p_lum)))
    # Blend scalar luminance scaling (60%) with gentle channel balance (40%) so portrait shadow hues never over-redden
    chan_scale = np.clip(0.35 + 0.65 * ratio, 0.76, 1.26)
    scale = (0.60 * lum_scale + 0.40 * chan_scale).astype(np.float32)

    out_arr = np.empty((fh, fw, 4), dtype=np.float32)
    out_arr[..., :3] = np.clip(rgb * scale[None, None, :], 0.0, 1.0)
    out_arr[..., 3] = a_chan[..., 0]
    out_dir = MAPS_DIR / cid
    out_dir.mkdir(parents=True, exist_ok=True)
    out_p = out_dir / "face_matched.png"
    out_p.write_bytes(p6._encode_png_bytes(np.clip(out_arr * 255.0 + 0.5, 0, 255).astype(np.uint8)))
    return out_p


def _extract_3d_landmarks(D) -> dict[str, float]:
    skin_p = next(p for p in D.pieces if p.name == "skin")
    V_skin = np.asarray(skin_p.V, dtype=np.float32)
    eyes_p = next((p for p in D.pieces if p.name == "eyes"), None)
    if eyes_p is not None and len(eyes_p.V):
        V_eyes = np.asarray(eyes_p.V, dtype=np.float32)
        eye_y = float(V_eyes[:, 1].mean())
        eye_hx = max(0.018, float(np.abs(V_eyes[:, 0]).mean()))
        eye_z = float(V_eyes[:, 2].mean())
    else:
        eye_y, eye_hx, eye_z = 1.45, 0.027, 0.11

    lips_pts = D.V[D.B.lips > 0.35] if hasattr(D.B, "lips") and np.any(D.B.lips > 0.35) else np.zeros((0, 3), dtype=np.float32)
    mouth_y = float(lips_pts[:, 1].mean()) if len(lips_pts) else (eye_y - 0.065)

    head_skin = V_skin[V_skin[:, 1] >= (mouth_y - 0.08)]
    if len(head_skin) < 20:
        head_skin = V_skin[V_skin[:, 1] >= (eye_y - 0.14)]

    fm = (head_skin[:, 2] > eye_z - 0.04) & (np.abs(head_skin[:, 0]) < 0.045)
    forehead_y = float(head_skin[fm, 1].max()) if np.any(fm) else (eye_y + 0.048)

    cm = (head_skin[:, 2] > eye_z - 0.04) & (np.abs(head_skin[:, 0]) < 0.035) & (head_skin[:, 1] > mouth_y - 0.07)
    chin_y = float(head_skin[cm, 1].min()) if np.any(cm) else (mouth_y - 0.034)

    nm = (np.abs(head_skin[:, 0]) < 0.016) & (head_skin[:, 1] > mouth_y + 0.008) & (head_skin[:, 1] < eye_y - 0.008)
    nose_y = float(head_skin[nm][np.argmax(head_skin[nm, 2]), 1]) if np.any(nm) else 0.5 * (eye_y + mouth_y)

    head_ctr_y = 0.5 * (chin_y + forehead_y)
    # Use full un-clipped cranium center Z (occiput-to-brow midpoint ~0.036 m) so cylindrical UV pole never crosses nostrils or chin
    import humans as HU
    head_full = D.V[D.B.body][D.B.W18[D.B.body, HU.BI["head"]] > 0.5]
    hf_up = head_full[head_full[:, 1] >= forehead_y - 0.12]
    if len(hf_up):
        head_ctr_z = 0.5 * float(hf_up[:, 2].min() + hf_up[:, 2].max())
    else:
        head_ctr_z = eye_z - 0.072

    # Calibrate 3D nose_y to nostril base (subnasale) and chin_y to front menton (+0.012 offset expected by bake_npc_pbr)
    sk_ps = [p for p in D.pieces if p.name == "skin"]
    if sk_ps:
        sv = np.asarray(sk_ps[0].V, dtype=np.float32)
        sag_n = sv[
            (np.abs(sv[:, 0]) < 0.008)
            & (sv[:, 1] < eye_y - 0.015)
            & (sv[:, 1] > mouth_y + 0.008)
            & (sv[:, 2] > head_ctr_z + 0.068)
        ]
        if len(sag_n):
            tip = sag_n[int(np.argmax(sag_n[:, 2]))]
            sub_c = sag_n[(sag_n[:, 1] < tip[1] - 0.002) & (sag_n[:, 1] > mouth_y + 0.010)]
            drops = sub_c[sub_c[:, 2] <= tip[2] - 0.0085]
            sub_y = float(drops[:, 1].max()) if len(drops) else (float(tip[1]) - 0.006)
            nose_y = 0.25 * float(tip[1]) + 0.75 * sub_y
            nose_y = min(eye_y - 1.28 * eye_hx, max(mouth_y + 0.78 * eye_hx, nose_y))

        sag_c = sv[
            (np.abs(sv[:, 0]) < 0.014)
            & (sv[:, 1] < mouth_y - 0.008)
            & (sv[:, 1] > mouth_y - 0.055)
            & (sv[:, 2] > head_ctr_z + 0.062)
        ]
        if len(sag_c):
            ment_z = float(sag_c[:, 2].max())
            front_c = sag_c[sag_c[:, 2] >= ment_z - 0.0115]
            ment_y = float(front_c[:, 1].min()) if len(front_c) else (mouth_y - 1.05 * eye_hx)
            ment_y = max(mouth_y - 1.25 * eye_hx, min(mouth_y - 0.85 * eye_hx, ment_y))
            chin_y = ment_y + 0.012

    return {
        "eye_y": eye_y,
        "eye_half_x": eye_hx,
        "nose_y": nose_y,
        "mouth_y": mouth_y,
        "chin_y": chin_y,
        "forehead_y": forehead_y,
        "head_ctr_y": head_ctr_y,
        "head_ctr_z": head_ctr_z,
    }


def _triangulate_faces(faces) -> list[list[int]]:
    tris: list[list[int]] = []
    for f in faces:
        if len(f) == 3:
            tris.append([int(f[0]), int(f[1]), int(f[2])])
        elif len(f) >= 4:
            for k in range(1, len(f) - 1):
                tris.append([int(f[0]), int(f[k]), int(f[k + 1])])
    return tris


def _build_bvh_and_weights(pieces, arm_idxs: tuple[int, ...] = ()):
    from mathutils.bvhtree import BVHTree

    all_v, all_w, all_t = [], [], []
    off = 0
    for pp in pieces:
        vv = np.asarray(pp.V, dtype=np.float32)
        ww = np.asarray(pp.W, dtype=np.float32)
        tt = _triangulate_faces(pp.F)
        if not len(vv) or not tt:
            continue
        if arm_idxs and len(ww):
            arm_w = ww[:, list(arm_idxs)].sum(axis=1)
            tt = [f for f in tt if max(float(arm_w[f[0]]), float(arm_w[f[1]]), float(arm_w[f[2]])) < 0.42]
            if not tt:
                continue
        all_v.append(vv)
        all_w.append(ww)
        all_t.extend([[a + off, b + off, c + off] for a, b, c in tt])
        off += len(vv)
    if not all_t:
        return None, None, None, None
    V = np.vstack(all_v)
    W = np.vstack(all_w)
    T = np.asarray(all_t, dtype=np.int32)
    bvh = BVHTree.FromPolygons(V.tolist(), T.tolist())
    return bvh, V, W, T


def _subdivide_piece_edges(p, max_len: float = 0.026, max_iters: int = 3):
    """Watertight 1-to-4 midpoint subdivision on coarse straps/cords so segments hug curved chests smoothly."""
    tris = _triangulate_faces(p.F)
    if not tris:
        return
    V = np.array(p.V, dtype=np.float32, copy=True)
    W = np.array(p.W, dtype=np.float32, copy=True)
    C = np.array(p.C, dtype=np.float32, copy=True)
    tint = np.array(p.tint, dtype=np.int32, copy=True)
    fabv = np.array(p.fabv, dtype=np.int32, copy=True) if getattr(p, "fabv", None) is not None else None
    T = np.asarray(tris, dtype=np.int32)

    for _ in range(max_iters):
        e0 = np.linalg.norm(V[T[:, 1]] - V[T[:, 0]], axis=1)
        e1 = np.linalg.norm(V[T[:, 2]] - V[T[:, 1]], axis=1)
        e2 = np.linalg.norm(V[T[:, 0]] - V[T[:, 2]], axis=1)
        if float(max(e0.max(), e1.max(), e2.max())) <= max_len:
            break
        v_list = list(V)
        w_list = list(W)
        c_list = list(C)
        t_list = list(tint)
        f_list = list(fabv) if fabv is not None else None
        edge_mid: dict[tuple[int, int], int] = {}

        def get_mid(a: int, b: int) -> int:
            k = (a, b) if a < b else (b, a)
            if k in edge_mid:
                return edge_mid[k]
            idx = len(v_list)
            v_list.append(0.5 * (v_list[a] + v_list[b]))
            mw = 0.5 * (w_list[a] + w_list[b])
            ms = float(mw.sum())
            w_list.append(mw / ms if ms > 1e-6 else mw)
            c_list.append(0.5 * (c_list[a] + c_list[b]))
            t_list.append(t_list[a])
            if f_list is not None:
                f_list.append(f_list[a])
            edge_mid[k] = idx
            return idx

        new_tris = []
        for a, b, c in T.tolist():
            ab = get_mid(a, b)
            bc = get_mid(b, c)
            ca = get_mid(c, a)
            new_tris.extend([[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]])
        V = np.asarray(v_list, dtype=np.float32)
        W = np.asarray(w_list, dtype=np.float32)
        C = np.asarray(c_list, dtype=np.float32)
        tint = np.asarray(t_list, dtype=np.int32)
        if f_list is not None:
            fabv = np.asarray(f_list, dtype=np.int32)
        T = np.asarray(new_tris, dtype=np.int32)

    p.V = V
    p.W = W
    p.C = C
    p.tint = tint
    if fabv is not None:
        p.fabv = fabv
    p.F = T.tolist()
    p.FU = None
    p.src = None


def _sample_surface_weight(bvh, V: np.ndarray, W: np.ndarray, T: np.ndarray, pt: np.ndarray, jaw_idx: int) -> np.ndarray | None:
    from mathutils import Vector

    loc, _, fi, _ = bvh.find_nearest(Vector(pt))
    if loc is None or fi is None:
        return None
    ia, ib, ic = int(T[fi, 0]), int(T[fi, 1]), int(T[fi, 2])
    a, b, c = V[ia], V[ib], V[ic]
    p = np.array([loc.x, loc.y, loc.z], dtype=np.float32)
    v0, v1, v2 = b - a, c - a, p - a
    d00, d01, d11 = float(np.dot(v0, v0)), float(np.dot(v0, v1)), float(np.dot(v1, v1))
    d20, d21 = float(np.dot(v2, v0)), float(np.dot(v2, v1))
    denom = d00 * d11 - d01 * d01
    if abs(denom) < 1e-12:
        wb = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    else:
        vb = (d11 * d20 - d01 * d21) / denom
        vc = (d00 * d21 - d01 * d20) / denom
        va = 1.0 - vb - vc
        wb = np.clip(np.array([va, vb, vc], dtype=np.float32), 0.0, 1.0)
        s = float(wb.sum())
        wb = wb / s if s > 1e-8 else np.array([1.0, 0.0, 0.0], dtype=np.float32)
    w_out = wb[0] * W[ia] + wb[1] * W[ib] + wb[2] * W[ic]
    if 0 <= jaw_idx < len(w_out):
        w_out[jaw_idx] = 0.0
    s = float(w_out.sum())
    return (w_out / s) if s > 1e-6 else None


def _stabilize_chest_layers(D, CH):
    """Eliminate chest/collar interpenetration in rest pose and sync cloth bone weights with underlying torso layers."""
    from mathutils import Vector

    bnames = [b for b, _, _ in CH.BONES]
    jaw_idx = bnames.index("jaw") if "jaw" in bnames else -1
    arm_idxs = tuple(bnames.index(n) for n in ("upperarm_L", "upperarm_R", "forearm_L", "forearm_R") if n in bnames)
    hand_idxs = [bnames.index(n) for n in ("hand_L", "hand_R", "forearm_L", "forearm_R") if n in bnames]

    top_ps = [p for p in D.pieces if p.name == "top"]
    in_ps = [p for p in D.pieces if p.name == "inner_top"]
    vest_ps = [p for p in D.pieces if p.name == "vest"]
    lapel_ps = [p for p in D.pieces if p.name == "lapel"]
    collar_ps = [p for p in D.pieces if p.name in ("collar", "binding")]
    collar_only_ps = [p for p in collar_ps if p.name == "collar"]
    scarf_only_ps = [p for p in D.pieces if p.name in ("scarf", "scarf_red")]
    zc_n = 0.018

    def outside_in_raycast(bvh, v: np.ndarray, z_axis: float = 0.018):
        """Cast strictly from a local +2.5cm offset outside v toward the neck axis so arm sleeves never intercept collar/scarf rays."""
        if bvh is None:
            return None, 0.0
        dx, dz = float(v[0]), float(v[2]) - z_axis
        rv = float(math.hypot(dx, dz))
        if rv < 1e-4:
            return None, 0.0
        ux, uz = dx / rv, dz / rv
        r_start = rv + 0.026
        org = Vector((r_start * ux, float(v[1]), z_axis + r_start * uz))
        loc, _, _, _ = bvh.ray_cast(org, Vector((-ux, 0.0, -uz)), 0.060)
        if loc is None:
            return None, rv
        return float(math.hypot(float(loc.x), float(loc.z) - z_axis)), rv

    def down_raycast_y(bvh, v: np.ndarray):
        """Cast straight downward onto shoulder/trapezius slopes where radial horizontal rays miss."""
        if bvh is None:
            return None
        loc, _, _, _ = bvh.ray_cast(Vector((float(v[0]), float(v[1]) + 0.08, float(v[2]))), Vector((0.0, -1.0, 0.0)), 0.14)
        return float(loc.y) if loc is not None else None

    def front_raycast_z(bvh, v: np.ndarray):
        """Cast from +Z front (0.35m) along -Z onto chest/lapel surfaces so flat bust contours never miss radial rays."""
        if bvh is None:
            return None
        loc, _, _, _ = bvh.ray_cast(Vector((float(v[0]), float(v[1]), 0.35)), Vector((0.0, 0.0, -1.0)), 0.34)
        return float(loc.z) if loc is not None else None

    def _lapel_x_curves():
        if not lapel_ps:
            return None, None, 1.185, 1.295
        Vl_all = np.vstack([np.asarray(lp.V, dtype=np.float32) for lp in lapel_ps])
        y_lo = float(Vl_all[:, 1].min())
        y_hi = float(Vl_all[:, 1].max())
        ys_b = np.linspace(y_lo, y_hi, 8)
        in_xs, mid_xs = [], []
        for k in range(len(ys_b)):
            band = Vl_all[np.abs(Vl_all[:, 1] - ys_b[k]) < 0.022]
            if len(band):
                xi = float(np.abs(band[:, 0]).min())
                xo = float(np.abs(band[:, 0]).max())
            else:
                xi, xo = 0.042, 0.072
            in_xs.append(xi)
            mid_xs.append(0.5 * (xi + xo))
        in_xs = np.array(in_xs, dtype=np.float32)
        mid_xs = np.array(mid_xs, dtype=np.float32)
        return (
            lambda yq: float(np.interp(yq, ys_b, in_xs)),
            lambda yq: float(np.interp(yq, ys_b, mid_xs)),
            y_lo,
            y_hi,
        )

    lapel_in_fn, lapel_mid_fn, y_lap_lo, y_lap_hi = _lapel_x_curves()

    # 0. Determine actual open V-slit lower bound on shirt_open coats/blazers (garments.py already cuts clean front_cut & lapel clearances)
    y_cut_lo = 1.185
    if top_ps and in_ps and lapel_ps:
        for tp in top_ps:
            Vt = np.asarray(tp.V, dtype=np.float32)
            has_lower_front = any(
                Vt[list(f), 2].min() > 0.05
                and (y_lap_lo - 0.015) < float(Vt[list(f), 1].mean()) < (y_lap_lo + 0.055)
                and abs(float(Vt[list(f), 0].mean())) < 0.025
                for f in tp.F
            )
            y_cut_lo = (y_lap_lo + 0.055) if has_lower_front else (y_lap_lo - 0.010)

    # Tuck top neck-rim & upper shoulder vertices cleanly underneath collar / scarf (fixes aodai pin, child V-seam, farmer krama poke-through!)
    if top_ps and (collar_only_ps or scarf_only_ps):
        b_col_outer, _, _, _ = _build_bvh_and_weights(collar_only_ps)
        b_sc_outer, _, _, _ = _build_bvh_and_weights(scarf_only_ps)
        zc_n = 0.018
        for tp in top_ps:
            Vt_new = np.array(tp.V, dtype=np.float32, copy=True)
            ch_t = False
            for i in range(len(Vt_new)):
                vy = float(Vt_new[i, 1])
                if vy <= 1.245 or abs(float(Vt_new[i, 0])) > 0.125:
                    continue
                for b_out, margin in ((b_col_outer, 0.0034), (b_sc_outer, 0.0040)):
                    if b_out is None:
                        continue
                    r_out, r_v = outside_in_raycast(b_out, Vt_new[i], z_axis=zc_n)
                    if r_out is not None and (r_out - 0.022) < r_v and r_v > (r_out - margin + 0.0008):
                        sc = max(0.2, (r_out - margin) / max(1e-5, r_v))
                        Vt_new[i, 0] *= sc
                        Vt_new[i, 2] = zc_n + (Vt_new[i, 2] - zc_n) * sc
                        ch_t = True
                if b_sc_outer is not None:
                    y_sc = down_raycast_y(b_sc_outer, Vt_new[i])
                    if y_sc is not None and (y_sc - 0.022) < float(Vt_new[i, 1]) < (y_sc + 0.025):
                        Vt_new[i, 1] = min(float(Vt_new[i, 1]), y_sc - 0.0045)
                        ch_t = True
            if ch_t:
                tp.V = Vt_new

    b_top, V_top, W_top, T_top = _build_bvh_and_weights(top_ps, arm_idxs=arm_idxs)
    b_top_all, _, _, _ = _build_bvh_and_weights(top_ps)
    b_in, V_in, W_in, T_in = _build_bvh_and_weights(in_ps, arm_idxs=arm_idxs)
    b_cover, _, _, _ = _build_bvh_and_weights(top_ps + in_ps + vest_ps)

    def radial_raycast(bvh, v: np.ndarray, min_dot: float = 0.20, max_r: float = 0.45):
        rv = float(math.hypot(float(v[0]), float(v[2])))
        if rv < 1e-4 or bvh is None:
            return None, rv
        dx, dz = float(v[0]) / rv, float(v[2]) / rv
        loc, nor, _, dist = bvh.ray_cast(Vector((0.0, float(v[1]), 0.0)), Vector((dx, 0.0, dz)), max_r)
        if loc is None or (dx * float(nor.x) + dz * float(nor.z)) < min_dot:
            return None, rv
        return float(dist), rv

    # Tuck chef collar binding cleanly underneath when scarf_red sits over it so navy piping never chops the red scarf
    if any(p.name == "scarf_red" for p in D.pieces):
        for bp in D.pieces:
            if bp.name == "binding":
                Vb = np.array(bp.V, dtype=np.float32, copy=True)
                for i in range(len(Vb)):
                    rv = math.hypot(float(Vb[i, 0]), float(Vb[i, 2]))
                    if rv > 1e-4:
                        s = max(0.2, (rv - 0.012) / rv)
                        Vb[i, 0] *= s
                        Vb[i, 2] *= s
                    Vb[i, 1] -= 0.006
                bp.V = Vb

    # 1. Pull skin inward ONLY where it genuinely pokes outside covering top/inner_top/vest (avoids front throat craters)
    has_one_shoulder = any(p.name == "sash" for p in D.pieces) and not any(p.name == "necklace" for p in D.pieces)
    if b_cover is not None:
        for p in D.pieces:
            if p.name != "skin":
                continue
            V_new = np.array(p.V, dtype=np.float32, copy=True)
            changed = False
            for i in range(len(V_new)):
                vx, vy, vz = float(V_new[i, 0]), float(V_new[i, 1]), float(V_new[i, 2])
                if not (1.02 < vy < 1.375) or abs(vx) > 0.175:
                    continue
                if not has_one_shoulder and vy > 1.275 and vz > 0.0 and abs(vx) < 0.085:
                    continue
                rv = math.hypot(vx, vz)
                r_hit, rv = radial_raycast(b_cover, V_new[i], min_dot=0.25, max_r=rv + 0.04)
                if r_hit is not None and rv > r_hit - 0.0005:
                    target_r = max(r_hit - 0.0030, rv - 0.0055)
                    scale = max(0.2, target_r / max(1e-5, rv))
                    V_new[i, 0] *= scale
                    V_new[i, 2] *= scale
                    changed = True
                if vz > 0.04 and abs(vx) < 0.145 and vy < 1.275:
                    z_hit = front_raycast_z(b_cover, V_new[i])
                    if z_hit is not None and float(V_new[i, 2]) > z_hit - 0.0028:
                        V_new[i, 2] = z_hit - 0.0035
                        changed = True
            if changed:
                p.V = V_new
            # Tuck rare sleeve-cap/chest skin poke-throughs along surface normal (strictly within <5mm)
            if b_top_all is not None:
                V_new = np.array(p.V, dtype=np.float32, copy=True)
                changed_arm = False
                for i in range(len(V_new)):
                    vx, vy, vz = float(V_new[i, 0]), float(V_new[i, 1]), float(V_new[i, 2])
                    if not (1.02 < vy < 1.32) or (abs(vx) <= 0.165 and not (vz > 0.04 and vy < 1.27 and abs(vx) >= 0.06)):
                        continue
                    loc, nor, _, dist = b_top_all.find_nearest(Vector(V_new[i]))
                    if loc is not None and dist < 0.008:
                        lp = np.array([loc.x, loc.y, loc.z], dtype=np.float32)
                        ln = np.array([nor.x, nor.y, nor.z], dtype=np.float32)
                        sd = float(np.dot(V_new[i] - lp, ln))
                        if -0.0010 < sd < 0.006:
                            V_new[i] = lp - ln * 0.0032
                            changed_arm = True
                if changed_arm:
                    p.V = V_new

    # 2. Sync inner_top and vest bone weights to top torso triangles & tuck inner_top strictly behind top AND lapels
    b_skin_tor0, _, _, _ = _build_bvh_and_weights([p for p in D.pieces if p.name == "skin"])
    b_lap_raw, V_lap_raw, W_lap_raw, T_lap_raw = _build_bvh_and_weights(lapel_ps)
    if b_top is not None:
        for p in in_ps:
            V_new = np.array(p.V, dtype=np.float32, copy=True)
            W_new = np.array(p.W, dtype=np.float32, copy=True)
            changed_v = False
            for i in range(len(V_new)):
                vx, vy, vz = float(V_new[i, 0]), float(V_new[i, 1]), float(V_new[i, 2])
                if vy > 0.90:
                    sw = _sample_surface_weight(b_top, V_top, W_top, T_top, V_new[i], jaw_idx)
                    if sw is not None:
                        W_new[i] = sw
                in_chest_slit = bool(lapel_ps) and vz > 0.03 and vy > (y_cut_lo - 0.01) and abs(vx) < (lapel_in_fn(vy) - 0.003)
                if 0.94 < vy < 1.36 and abs(vx) <= 0.195 and not in_chest_slit:
                    is_open_neck = bool(lapel_ps) and vy > 1.24 and abs(vx) < 0.095
                    if b_top_all is not None:
                        if vz > 0.03 and abs(vx) < 0.155:
                            z_t = front_raycast_z(b_top_all, V_new[i])
                            if z_t is not None and float(V_new[i, 2]) > z_t - 0.0038:
                                V_new[i, 2] = z_t - 0.0044
                                changed_v = True
                        if vy > 1.22 and not is_open_neck:
                            loc, nor, _, dist = b_top_all.find_nearest(Vector(V_new[i]))
                            if loc is not None and dist < 0.020:
                                lp = np.array([loc.x, loc.y, loc.z], dtype=np.float32)
                                ln = np.array([nor.x, nor.y, nor.z], dtype=np.float32)
                                if float(np.dot(V_new[i] - lp, ln)) > -0.0035:
                                    V_new[i] = lp - ln * 0.0042
                                    changed_v = True
                            y_hit = down_raycast_y(b_top_all, V_new[i])
                            if y_hit is not None and (y_hit - 0.0035) < float(V_new[i, 1]) < (y_hit + 0.025):
                                V_new[i, 1] = y_hit - 0.0042
                                changed_v = True
                        else:
                            r_hit, rv = outside_in_raycast(b_top_all, V_new[i], z_axis=zc_n)
                            if r_hit is not None and (r_hit - 0.018) < rv and rv > r_hit - 0.0024:
                                scale = max(0.2, (r_hit - 0.0042) / max(1e-5, rv))
                                V_new[i, 0] *= scale
                                V_new[i, 2] = zc_n + (V_new[i, 2] - zc_n) * scale
                                changed_v = True
                    if b_lap_raw is not None and vz > 0.03 and (y_lap_lo - 0.02) <= vy <= (y_lap_hi + 0.03):
                        z_l = front_raycast_z(b_lap_raw, V_new[i])
                        if z_l is not None and float(V_new[i, 2]) > z_l - 0.0040:
                            V_new[i, 2] = min(float(V_new[i, 2]), z_l - 0.0046)
                            changed_v = True
                    if changed_v and b_skin_tor0 is not None:
                        ls, ns, _, ds = b_skin_tor0.find_nearest(Vector(V_new[i]))
                        if ls is not None and ds < 0.012:
                            lsp = np.array([ls.x, ls.y, ls.z], dtype=np.float32)
                            lsn = np.array([ns.x, ns.y, ns.z], dtype=np.float32)
                            if float(np.dot(V_new[i] - lsp, lsn)) < 0.0010:
                                V_new[i] = lsp + lsn * 0.0012
            p.W = W_new
            if changed_v:
                p.V = V_new

        for vp in vest_ps:
            V_new = np.array(vp.V, dtype=np.float32, copy=True)
            W_new = np.array(vp.W, dtype=np.float32, copy=True)
            changed_v = False
            for i in range(len(V_new)):
                sw = _sample_surface_weight(b_top, V_top, W_top, T_top, V_new[i], jaw_idx)
                if sw is not None:
                    W_new[i] = sw
                vx, vy, vz = float(V_new[i, 0]), float(V_new[i, 1]), float(V_new[i, 2])
                if 0.85 < vy < 1.36 and abs(vx) < 0.195:
                    r_hit, rv = radial_raycast(b_top_all, V_new[i], min_dot=0.20, max_r=0.45)
                    if r_hit is not None and rv < r_hit + 0.0050:
                        scale = (r_hit + 0.0055) / max(1e-5, rv)
                        V_new[i, 0] *= scale
                        V_new[i, 2] *= scale
                        changed_v = True
            vp.W = W_new
            if changed_v:
                vp.V = V_new

    # Subdivide flat strap belts and sparse chest lanyards so curves hug rounded bust surfaces smoothly
    strap_pieces = {"lanyard", "backpack_strap", "whistle_cord", "sash_cross"}
    for p in D.pieces:
        if p.name in strap_pieces:
            _subdivide_piece_edges(p, max_len=(0.016 if p.name == "lanyard" else 0.022), max_iters=2)

    b_top, V_top, W_top, T_top = _build_bvh_and_weights(top_ps, arm_idxs=arm_idxs)
    b_top_all, _, _, _ = _build_bvh_and_weights(top_ps)
    b_in, V_in, W_in, T_in = _build_bvh_and_weights(in_ps, arm_idxs=arm_idxs)
    b_in_all, _, _, _ = _build_bvh_and_weights(in_ps)
    b_skin_tor, _, _, _ = _build_bvh_and_weights([p for p in D.pieces if p.name == "skin"])

    # Stabilize collar & lapel cleanly WITHOUT crushing two-sided/folded thickness
    for p in D.pieces:
        if p.name not in ("collar", "lapel") or b_top is None:
            continue
        V_cur = np.array(p.V, dtype=np.float32, copy=True)
        W_new = np.array(p.W, dtype=np.float32, copy=True)
        blend = 0.78 if p.name == "collar" else 1.0
        for i in range(len(V_cur)):
            sw = _sample_surface_weight(b_top, V_top, W_top, T_top, V_cur[i], jaw_idx)
            if sw is not None:
                W_new[i] = blend * sw + (1.0 - blend) * W_new[i]
            if 0 <= jaw_idx < W_new.shape[1]:
                W_new[i, jaw_idx] = 0.0
            s = float(W_new[i].sum())
            if s > 1e-6:
                W_new[i] /= s
        p.W = W_new
        if p.name == "collar" and b_top_all is not None:
            # Lift only collar verts submerged near outer top wall (within 20mm inside outer top); keep inner neck wall intact
            for i in range(len(V_cur)):
                if float(V_cur[i, 1]) > 1.24:
                    r_hit, rv = outside_in_raycast(b_top_all, V_cur[i], z_axis=zc_n)
                    if r_hit is not None and (r_hit - 0.020) < rv < (r_hit + 0.0028):
                        sc = (r_hit + 0.0032) / max(1e-5, rv)
                        V_cur[i, 0] *= sc
                        V_cur[i, 2] = zc_n + (V_cur[i, 2] - zc_n) * sc
                    y_hit = down_raycast_y(b_top_all, V_cur[i])
                    if y_hit is not None and (y_hit - 0.024) < float(V_cur[i, 1]) < (y_hit + 0.0028):
                        V_cur[i, 1] = y_hit + 0.0032
            p.V = V_cur
        elif p.name == "lapel":
            # Preserve two_sided lapel thickness and keep front surface strictly +4.2mm in front of top and inner_top
            n_v = len(V_cur)
            half_n = n_v // 2 if (n_v % 2 == 0 and n_v >= 16) else n_v
            for i in range(half_n):
                if abs(float(V_cur[i, 0])) <= 0.014 or float(V_cur[i, 2]) <= 0.025:
                    continue
                delta = np.zeros(3, dtype=np.float32)
                if b_top_all is not None:
                    z_t = front_raycast_z(b_top_all, V_cur[i])
                    if z_t is not None and (float(V_cur[i, 2]) + delta[2]) < (z_t + 0.0042):
                        delta[2] = max(delta[2], (z_t + 0.0044) - float(V_cur[i, 2]))
                    r_hit, rv = outside_in_raycast(b_top_all, V_cur[i] + delta, z_axis=zc_n)
                    if r_hit is not None and (r_hit - 0.035) < rv < (r_hit + 0.0036):
                        sc = (r_hit + 0.0040) / max(1e-5, rv) - 1.0
                        delta[0] += (V_cur[i, 0] + delta[0]) * sc
                        delta[2] += (V_cur[i, 2] + delta[2] - zc_n) * sc
                if b_in_all is not None:
                    z_i = front_raycast_z(b_in_all, V_cur[i] + delta)
                    if z_i is not None and (float(V_cur[i, 2]) + delta[2]) < (z_i + 0.0042):
                        delta[2] = max(delta[2], (z_i + 0.0044) - float(V_cur[i, 2]))
                    r_in, rv2 = outside_in_raycast(b_in_all, V_cur[i] + delta, z_axis=zc_n)
                    if r_in is not None and (r_in - 0.035) < rv2 < (r_in + 0.0032):
                        sc2 = (r_in + 0.0036) / max(1e-5, rv2) - 1.0
                        delta[0] += (V_cur[i, 0] + delta[0]) * sc2
                        delta[2] += (V_cur[i, 2] + delta[2] - zc_n) * sc2
                if np.any(delta):
                    V_cur[i] += delta
                    if half_n < n_v:
                        V_cur[i + half_n] += delta
            p.V = V_cur

    # Also keep monk_khmer sash cleanly outside skin shoulder/chest so skin never pokes sawteeth through robe
    if b_skin_tor is not None:
        for sp_p in D.pieces:
            if sp_p.name == "sash":
                Vs_new = np.array(sp_p.V, dtype=np.float32, copy=True)
                ch_s = False
                for i in range(len(Vs_new)):
                    if float(Vs_new[i, 1]) < 0.90:
                        continue
                    loc, nor, _, dist = b_skin_tor.find_nearest(Vector(Vs_new[i]))
                    if loc is not None and dist < 0.015:
                        lp = np.array([loc.x, loc.y, loc.z], dtype=np.float32)
                        ln = np.array([nor.x, nor.y, nor.z], dtype=np.float32)
                        if float(np.dot(Vs_new[i] - lp, ln)) < 0.0036:
                            Vs_new[i] = lp + ln * 0.0040
                            ch_s = True
                if ch_s:
                    sp_p.V = Vs_new

    # Rebuild outer garment BVHs EXCLUDING hidden binding so drapes ride cleanly over real outer surfaces
    b_outer_wrap, V_wrap, W_wrap, T_wrap = _build_bvh_and_weights(top_ps + vest_ps + in_ps + lapel_ps + collar_only_ps, arm_idxs=arm_idxs)
    b_outer_geo, _, _, _ = _build_bvh_and_weights(top_ps + vest_ps + in_ps + lapel_ps + collar_only_ps)

    rigid_trim = {
        "button", "pocket_btn", "badge_115", "badge_115_cross", "chest_badge",
        "chest_crest", "steth_bell", "steth_tip", "badge", "scarf_knot", "buckle", "buckle_star",
    }
    outer_drape = {
        "stethoscope", "steth_bell", "steth_tip", "lanyard", "piping", "scarf_red", "scarf", "scarf_tail",
        "scarf_knot", "scarf_tails", "sash", "sash_cross", "whistle_cord", "backpack_strap",
        "necklace", "chest_badge", "chest_crest", "badge_115", "badge_115_cross",
        "pocket", "pocket_flap", "pocket_btn", "button", "placket", "vest_stripe",
    }

    # Keep surgical face masks cleanly outside nose/cheeks without poking through skin
    mask_ps = [p for p in D.pieces if p.name == "mask"]
    if mask_ps:
        b_skin_h, V_sk, W_sk, T_sk = _build_bvh_and_weights([p for p in D.pieces if p.name == "skin"])
        if b_skin_h is not None:
            for mp in mask_ps:
                Vm = np.array(mp.V, dtype=np.float32, copy=True)
                Wm = np.array(mp.W, dtype=np.float32, copy=True)
                for i in range(len(Vm)):
                    sw = _sample_surface_weight(b_skin_h, V_sk, W_sk, T_sk, Vm[i], jaw_idx)
                    if sw is not None:
                        Wm[i] = sw
                    loc, nor, _, dist = b_skin_h.find_nearest(Vector(Vm[i]))
                    if loc is not None and dist < 0.015:
                        lp = np.array([loc.x, loc.y, loc.z], dtype=np.float32)
                        ln = np.array([nor.x, nor.y, nor.z], dtype=np.float32)
                        sd = float(np.dot(Vm[i] - lp, ln))
                        if sd < 0.0032:
                            Vm[i] = lp + ln * 0.0036
                    if float(Vm[i, 2]) > 0.05:
                        lh, _, _, _ = b_skin_h.ray_cast(Vector((float(Vm[i, 0]), float(Vm[i, 1]), 0.30)), Vector((0.0, 0.0, -1.0)), 0.30)
                        if lh is not None and float(Vm[i, 2]) < float(lh.z) + 0.0042:
                            Vm[i, 2] = float(lh.z) + 0.0045
                mp.V = Vm
                mp.W = Wm

    # 3. Sync bone weights and outside-in / downward clearance on chest drapes (no double-walled normal traps!)
    for p in D.pieces:
        pname = p.name
        W_cur = np.asarray(p.W, dtype=np.float32)
        if not len(W_cur):
            continue
        is_handheld = any(float(W_cur[:, hi].mean()) > 0.35 for hi in hand_idxs)
        if is_handheld or pname in ("collar", "lapel"):
            continue
        V_cur = np.array(p.V, dtype=np.float32, copy=True)
        y_mean = float(V_cur[:, 1].mean())
        is_chest_badge = pname == "badge" and y_mean > 1.05
        is_tie = pname == "tie"

        if is_tie and (b_in is not None or b_top is not None):
            hb, hV, hW, hT = (b_in, V_in, W_in, T_in) if b_in is not None else (b_top, V_top, W_top, T_top)
            W_new = W_cur.copy()
            for i in range(len(V_cur)):
                sw = _sample_surface_weight(hb, hV, hW, hT, V_cur[i], jaw_idx)
                if sw is not None:
                    W_new[i] = sw
                r_hit, rv = outside_in_raycast(hb, V_cur[i], z_axis=zc_n)
                if r_hit is not None and (r_hit - 0.015) < rv < (r_hit + 0.0028):
                    scale = (r_hit + 0.0032) / max(1e-5, rv)
                    V_cur[i, 0] *= scale
                    V_cur[i, 2] = zc_n + (V_cur[i, 2] - zc_n) * scale
            p.W = W_new
            p.V = V_cur
            continue

        if (pname in outer_drape or is_chest_badge) and b_outer_wrap is not None:
            is_neck_drape = pname in ("stethoscope", "lanyard", "scarf_red", "scarf", "scarf_tail", "scarf_knot", "scarf_tails", "whistle_cord", "backpack_strap", "vest_stripe", "necklace")
            hb, hV, hW, hT = (b_outer_wrap, V_wrap, W_wrap, T_wrap) if is_neck_drape else (
                (b_lap_raw, V_lap_raw, W_lap_raw, T_lap_raw) if (pname == "piping" and "b_lap_raw" in locals() and b_lap_raw is not None) else
                (b_top, V_top, W_top, T_top) if b_top is not None else (b_in, V_in, W_in, T_in)
            )
            if hb is None:
                continue
            W_new = W_cur.copy()
            if pname in rigid_trim and len(V_cur) <= 96:
                cw = _sample_surface_weight(hb, hV, hW, hT, V_cur.mean(axis=0), jaw_idx)
                if cw is not None:
                    W_new[:] = cw[None, :]
            else:
                for i in range(len(V_cur)):
                    sw = _sample_surface_weight(hb, hV, hW, hT, V_cur[i], jaw_idx)
                    if sw is not None:
                        W_new[i] = sw
            p.W = W_new

            if pname in ("stethoscope", "lanyard", "scarf_red", "scarf", "scarf_tail", "scarf_knot", "scarf_tails", "sash", "sash_cross", "whistle_cord", "backpack_strap", "necklace", "chest_badge", "badge_115", "badge_115_cross", "vest_stripe"):
                clear = (
                    0.0054 if pname == "scarf_red" else
                    0.0048 if pname in ("scarf", "scarf_tail", "scarf_tails") else
                    0.0068 if pname == "lanyard" else
                    0.0054 if pname in ("stethoscope", "backpack_strap", "necklace") else
                    0.0032
                )
                geo_bvh = b_outer_geo if is_neck_drape else b_top_all
                use_slope = pname in ("scarf_red", "scarf", "scarf_tail", "scarf_tails", "lanyard", "stethoscope", "backpack_strap", "necklace") and geo_bvh is not None
                if pname == "scarf" and b_top_all is not None:
                    # Group unshared quads of krama scarf by 48 angular sectors so each ring cross-section lifts uniformly above shoulders
                    n_sec = 48
                    sec_dr = np.zeros(n_sec, dtype=np.float32)
                    sec_dy = np.zeros(n_sec, dtype=np.float32)
                    angs = np.arctan2(V_cur[:, 0], V_cur[:, 2] - zc_n)
                    secs = (np.floor(((angs + math.pi) / (2.0 * math.pi)) * n_sec).astype(np.int32)) % n_sec
                    for i in range(len(V_cur)):
                        s_i = int(secs[i])
                        r_hit, rv = outside_in_raycast(b_top_all, V_cur[i], z_axis=zc_n)
                        if r_hit is not None and (r_hit - 0.022) < rv < (r_hit + clear):
                            sec_dr[s_i] = max(sec_dr[s_i], float(r_hit + clear - rv))
                        y_hit = down_raycast_y(b_top_all, V_cur[i])
                        if y_hit is not None and (y_hit - 0.028) < float(V_cur[i, 1]) < (y_hit + clear):
                            sec_dy[s_i] = max(sec_dy[s_i], float(y_hit + clear - V_cur[i, 1]))
                    for _ in range(2):
                        sec_dr = 0.5 * sec_dr + 0.25 * (np.roll(sec_dr, 1) + np.roll(sec_dr, -1))
                        sec_dy = 0.5 * sec_dy + 0.25 * (np.roll(sec_dy, 1) + np.roll(sec_dy, -1))
                    for i in range(len(V_cur)):
                        s_i = int(secs[i])
                        rv = math.hypot(float(V_cur[i, 0]), float(V_cur[i, 2]) - zc_n)
                        if sec_dr[s_i] > 0.0 and rv > 1e-4:
                            sc = (rv + float(sec_dr[s_i])) / rv
                            V_cur[i, 0] *= sc
                            V_cur[i, 2] = zc_n + (V_cur[i, 2] - zc_n) * sc
                        V_cur[i, 1] += float(sec_dy[s_i])
                elif pname in ("stethoscope", "lanyard") and geo_bvh is not None:
                    # Compute smooth ring-averaged displacement + front +Z chest clearance so cords ride cleanly outside coat/lapel/bust
                    delta = np.zeros_like(V_cur)
                    for i in range(len(V_cur)):
                        if abs(float(V_cur[i, 0])) > 0.21:
                            continue
                        if float(V_cur[i, 2]) > 0.04 and abs(float(V_cur[i, 0])) < 0.145 and 1.04 < float(V_cur[i, 1]) < 1.32:
                            z_f = front_raycast_z(geo_bvh, V_cur[i])
                            if z_f is not None and float(V_cur[i, 2]) < z_f + clear:
                                delta[i, 2] = max(delta[i, 2], float(z_f + clear - V_cur[i, 2]))
                        r_hit, rv = outside_in_raycast(geo_bvh, V_cur[i] + delta[i], z_axis=zc_n)
                        if r_hit is not None and (r_hit - 0.024) < rv < (r_hit + clear):
                            sc = (r_hit + clear + 0.0005) / max(1e-5, rv) - 1.0
                            delta[i, 0] += (V_cur[i, 0] + delta[i, 0]) * sc
                            delta[i, 2] += (V_cur[i, 2] + delta[i, 2] - zc_n) * sc
                        if float(V_cur[i, 1]) > 1.23:
                            y_hit = down_raycast_y(geo_bvh, V_cur[i])
                            if y_hit is not None and (y_hit - 0.024) < float(V_cur[i, 1]) < (y_hit + clear):
                                delta[i, 1] = max(delta[i, 1], float(y_hit + clear - V_cur[i, 1]))
                    adj = [[] for _ in range(len(V_cur))]
                    for f in _triangulate_faces(p.F):
                        for a_, b_ in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])):
                            adj[a_].append(b_)
                            adj[b_].append(a_)
                    for _ in range(4):
                        d_sm = delta.copy()
                        for vi, nbs in enumerate(adj):
                            if nbs:
                                d_sm[vi] = 0.45 * delta[vi] + 0.55 * delta[nbs].mean(axis=0)
                        delta = d_sm
                    V_cur += delta
                    if pname == "lanyard":
                        for i in range(len(V_cur)):
                            if float(V_cur[i, 2]) > 0.04 and abs(float(V_cur[i, 0])) < 0.145 and 1.04 < float(V_cur[i, 1]) < 1.32:
                                z_f = front_raycast_z(geo_bvh, V_cur[i])
                                if z_f is not None and float(V_cur[i, 2]) < z_f + 0.0044:
                                    V_cur[i, 2] = z_f + 0.0048
                else:
                    for i in range(len(V_cur)):
                        if abs(float(V_cur[i, 0])) > 0.21:
                            continue
                        r_hit, rv = outside_in_raycast(geo_bvh, V_cur[i], z_axis=zc_n)
                        if r_hit is not None and (r_hit - 0.018) < rv < (r_hit + clear):
                            scale = (r_hit + clear + 0.0005) / max(1e-5, rv)
                            V_cur[i, 0] *= scale
                            V_cur[i, 2] = zc_n + (V_cur[i, 2] - zc_n) * scale
                        if use_slope and float(V_cur[i, 1]) > 1.23:
                            y_hit = down_raycast_y(geo_bvh, V_cur[i])
                            if y_hit is not None and (y_hit - 0.028) < float(V_cur[i, 1]) < (y_hit + clear):
                                V_cur[i, 1] = y_hit + clear
                p.V = V_cur


def _stabilize_hair_layers(D, lm3: dict[str, float]):
    """Subdivide & smooth forehead hairline rims on hair caps, keep outside skull skin, and tuck cap behind clumps."""
    from mathutils import Vector

    skin_ps = [p for p in D.pieces if p.name == "skin"]
    base_hs = [p for p in D.pieces if p.name == "hair"]
    scalp_fills = [p for p in D.pieces if p.name == "hair_scalp_fill"]
    clumps = [p for p in D.pieces if p.name.startswith("hair_") and p.name != "hair_scalp_fill"]
    cap_hs = base_hs + scalp_fills
    all_hs = cap_hs + clumps

    for hp in cap_hs:
        _subdivide_piece_edges(hp, max_len=0.015, max_iters=1)

    if skin_ps and all_hs:
        b_skin, _, _, _ = _build_bvh_and_weights(skin_ps)
        if b_skin is not None:
            y_fore = lm3["eye_y"] + 0.018
            z_lim = lm3["head_ctr_z"] - 0.025
            for hp in cap_hs:
                # 1D Laplacian smooth on jagged forehead hairline rim vertices, snapping smoothly outside skin
                tris = _triangulate_faces(hp.F)
                ec: dict[tuple[int, int], int] = {}
                for f in tris:
                    for k in range(3):
                        a, b = int(f[k]), int(f[(k + 1) % 3])
                        ek = (a, b) if a < b else (b, a)
                        ec[ek] = ec.get(ek, 0) + 1
                V_sm = np.array(hp.V, dtype=np.float32, copy=True)
                rim_adj: dict[int, list[int]] = {}
                for (a, b), c in ec.items():
                    if c == 1 and float(V_sm[a, 1]) > y_fore and float(V_sm[b, 1]) > y_fore and float(V_sm[a, 2]) > lm3["head_ctr_z"] + 0.02 and float(V_sm[b, 2]) > lm3["head_ctr_z"] + 0.02:
                        rim_adj.setdefault(a, []).append(b)
                        rim_adj.setdefault(b, []).append(a)
                if rim_adj:
                    for _ in range(16):
                        V_next = V_sm.copy()
                        for vi, nbs in rim_adj.items():
                            if len(nbs) == 2:
                                V_next[vi] = 0.40 * V_sm[vi] + 0.60 * (V_sm[nbs[0]] + V_sm[nbs[1]]) * 0.5
                        V_sm = V_next
                    hp.V = V_sm

            for hp in all_hs:
                V_new = np.array(hp.V, dtype=np.float32, copy=True)
                ch = False
                min_clear = 0.0028 if hp.name in ("hair", "hair_scalp_fill") else 0.0024
                for i in range(len(V_new)):
                    if float(V_new[i, 1]) <= y_fore or float(V_new[i, 2]) <= z_lim:
                        continue
                    loc, nor, _, dist = b_skin.find_nearest(Vector(V_new[i]))
                    if loc is not None and dist < 0.018:
                        lp = np.array([loc.x, loc.y, loc.z], dtype=np.float32)
                        ln = np.array([nor.x, nor.y, nor.z], dtype=np.float32)
                        sd = float(np.dot(V_new[i] - lp, ln))
                        if -0.016 < sd < min_clear:
                            V_new[i] = lp + ln * (min_clear + 0.0004)
                            ch = True
                if ch:
                    hp.V = V_new

    if not base_hs or not clumps:
        return
    b_clump, _, _, _ = _build_bvh_and_weights(clumps)
    if b_clump is None:
        return
    ctr = np.array([0.0, lm3["head_ctr_y"] + 0.045, lm3["head_ctr_z"]], dtype=np.float32)
    for hp in base_hs:
        V_new = np.array(hp.V, dtype=np.float32, copy=True)
        changed = False
        for i in range(len(V_new)):
            dv = V_new[i] - ctr
            rv = float(np.linalg.norm(dv))
            if rv < 0.03:
                continue
            dvec = dv / rv
            loc, _, _, dist = b_clump.ray_cast(Vector(ctr), Vector(dvec), rv + 0.03)
            if loc is not None and (dist - 0.0020) < rv < (dist + 0.0022):
                V_new[i] = ctr + dvec * max(0.03, float(dist) - 0.0024)
                changed = True
        if changed:
            hp.V = V_new


def _postprocess_npc_maps(cid: str, maps: dict[str, bytes]) -> dict[str, bytes]:
    """Refine material ORM roughness (matte keratin hair, satin shoes/skin) without modifying project_6view.py."""
    import tempfile
    import project_6view as p6

    orm_raw = maps.get("orm")
    if not orm_raw:
        return maps
    with tempfile.TemporaryDirectory(prefix=f"vnciv_orm_{cid}_") as td:
        orm_p = Path(td) / "orm.webp"
        orm_p.write_bytes(orm_raw)
        img = bpy.data.images.load(str(orm_p), check_existing=False)
        img.colorspace_settings.name = "Non-Color"
        w, h = int(img.size[0]), int(img.size[1])
        # bpy.data.images.pixels is bottom-up RGBA float32 (row 0 == UV v=0)
        arr = np.asarray(img.pixels[:], dtype=np.float32).reshape(h, w, 4).copy()
        bpy.data.images.remove(img)

        us = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
        vs = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
        cov = arr[..., 0] > 0.03

        # Hair UV zone (0.805..0.985, 0.132..0.345): natural keratin sheen 0.48..0.58 instead of flat chalkboard 0.74..0.84
        m_hair = cov & (us >= 0.798) & (us <= 0.992) & (vs >= 0.125) & (vs <= 0.352)
        if np.any(m_hair):
            arr[..., 1] = np.where(m_hair, np.clip(arr[..., 1] * 0.65 + 0.18, 0.46, 0.58), arr[..., 1])

        # Shoes UV zone (0.805..0.985, 0.362..0.545): satin leather/rubber 0.46 instead of wet 0.28
        m_shoes = cov & (us >= 0.798) & (us <= 0.992) & (vs >= 0.355) & (vs <= 0.552)
        if np.any(m_shoes):
            arr[..., 1] = np.where(m_shoes & (arr[..., 1] < 0.42), 0.46, arr[..., 1])

        # Face (0..0.495) & Skin body (0.500..0.792, 0.010..0.202): soft skin roughness 0.56
        m_skin = cov & ((us <= 0.492) | ((us >= 0.498) & (us <= 0.792) & (vs >= 0.010) & (vs <= 0.202)))
        if np.any(m_skin):
            arr[..., 1] = np.where(m_skin & (arr[..., 1] < 0.55), 0.57, arr[..., 1])

        # Silk garments & non-metallic cloth trims/sashes: woven satin 0.66 instead of plastic 0.46
        m_cloth_silk = cov & (
            ((us >= 0.498) & (us <= 0.792) & (vs >= 0.205) & (vs <= 0.992))
            | ((us >= 0.798) & (us <= 0.992) & (vs >= 0.555) & (vs <= 0.992) & (arr[..., 2] < 0.25))
        )
        if np.any(m_cloth_silk):
            arr[..., 1] = np.where(m_cloth_silk & (arr[..., 1] < 0.62), 0.66, arr[..., 1])

        # Flip back to top-down RGB u8 for WebP encode
        rgb_u8 = np.clip(arr[::-1, :, :3] * 255.0 + 0.5, 0, 255).astype(np.uint8)
        maps["orm"] = p6.encode_webp_bytes(rgb_u8, quality=92)
    return maps


def _feather_hairline_rims(D, HU) -> None:
    """Taper border vertices of hair & hair_scalp_fill flush onto skull skin so no 3mm swim-cap step appears."""
    from mathutils import Vector

    skin_ps = [p for p in D.pieces if p.name == "skin"]
    hair_ps = [p for p in D.pieces if p.name in ("hair", "hair_scalp_fill")]
    if not skin_ps or not hair_ps:
        return
    sk_bvh, _, _, _ = _build_bvh_and_weights(skin_ps)
    if sk_bvh is None:
        return
    for hp in hair_ps:
        if len(hp.V) < 4 or len(hp.F) == 0:
            continue
        ring = HU.border_rings(len(hp.V), hp.F, 2)
        if not ((ring <= 1).any()):
            continue
        V_new = np.array(hp.V, dtype=np.float32, copy=True)
        changed = False
        for i in range(len(V_new)):
            r_i = int(ring[i])
            if r_i > 1:
                continue
            loc, nrm, _, dist = sk_bvh.find_nearest(Vector(V_new[i]))
            if loc is None or dist > 0.014:
                continue
            lp = np.array([float(loc.x), float(loc.y), float(loc.z)], dtype=np.float32)
            ln = np.array([float(nrm.x), float(nrm.y), float(nrm.z)], dtype=np.float32)
            ln /= max(float(np.linalg.norm(ln)), 1e-6)
            sd = float(np.dot(V_new[i] - lp, ln))
            tgt = -0.00025 if r_i == 0 else 0.0010
            if -0.004 < sd < 0.008 and abs(sd - tgt) > 0.0002:
                V_new[i] = lp + ln * tgt
                changed = True
        if changed:
            hp.V = V_new


def _stabilize_lower_body_layers(D, HU) -> None:
    """Enforce clean rest-pose nesting across skin < trousers < skirt/apron/coat_skirt and tuck calf border pokes."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    skin_ps = [p for p in D.pieces if p.name == "skin"]
    tr_ps = [p for p in D.pieces if p.name == "trousers"]
    band_ps = [p for p in D.pieces if p.name == "band"]
    if not skin_ps:
        return

    # 1. Trunk/leg skin BVH (excludes arms/hands and lower feet)
    sk_verts, sk_polys = [], []
    sk_off = 0
    for sp in skin_ps:
        if len(sp.V) == 0:
            continue
        m_sk = (sp.V[:, 1] >= 0.075) & (sp.V[:, 1] <= D.y["waist"] + 0.08)
        if sp.src is not None:
            m_sk &= (D.arm[sp.src] < 0.42)
        ps = [[int(vi) + sk_off for vi in f] for f in sp.F if all(m_sk[vi] for vi in f)]
        if ps:
            sk_verts.extend(Vector(v) for v in sp.V)
            sk_polys.extend(ps)
            sk_off += len(sp.V)
    skin_bvh = BVHTree.FromPolygons(sk_verts, sk_polys) if sk_polys else None
    if skin_bvh is None:
        return

    # Compute pelvis center from lower trunk skin
    pelvis_pts = np.vstack([p.V[(p.V[:, 1] > D.y["hip"] - 0.06) & (p.V[:, 1] < D.y["waist"] + 0.04)] for p in skin_ps if len(p.V)])
    cz_p = float(pelvis_pts[:, 2].mean()) if len(pelvis_pts) else float(D.neck_z)

    # 2. Push crushed trouser vertices cleanly >= +4.8mm outside bare hip/thigh/calf skin (fixes farmer hip pokes)
    for tp in tr_ps:
        if len(tp.V) == 0 or len(tp.F) == 0:
            continue
        V_t = np.array(tp.V, dtype=np.float32, copy=True)
        Nt = HU.vnormals(V_t, tp.F)
        ch = False
        for i in range(len(V_t)):
            loc, nrm, _, dist = skin_bvh.find_nearest(Vector(V_t[i]))
            if loc is None or dist > 0.022:
                continue
            lp = np.array([float(loc.x), float(loc.y), float(loc.z)], dtype=np.float32)
            ln = np.array([float(nrm.x), float(nrm.y), float(nrm.z)], dtype=np.float32)
            ln /= max(float(np.linalg.norm(ln)), 1e-6)
            if float(np.dot(Nt[i], ln)) < 0.35:
                continue
            sd = float(np.dot(V_t[i] - lp, ln))
            if sd < 0.0046:
                V_t[i] = lp + ln * 0.0048
                ch = True
        if ch:
            tp.V = V_t

    # 3. Tuck bare shin/ankle/waist skin poking through trouser/rolled cuffs (fixes farmer 24 shin tris)
    cov_tr_ps = tr_ps + [bp for bp in band_ps if len(bp.V) and float(np.asarray(bp.V)[:, 1].max()) < D.y["waist"] + 0.02]
    tr_bvh, _, _, _ = _build_bvh_and_weights(cov_tr_ps)
    if tr_bvh is not None and cov_tr_ps:
        tr_y_all = np.concatenate([np.asarray(p.V, dtype=np.float32)[:, 1] for p in cov_tr_ps])
        tr_y_min = float(tr_y_all.min())
        tr_y_max = float(tr_y_all.max())
        for sp in skin_ps:
            if len(sp.V) == 0 or len(sp.F) == 0:
                continue
            V_sk = np.array(sp.V, dtype=np.float32, copy=True)
            Ns = HU.vnormals(V_sk, sp.F)
            is_arm = (D.arm[sp.src] >= 0.42) if sp.src is not None else np.zeros(len(V_sk), bool)
            ch = False
            for i in range(len(V_sk)):
                if is_arm[i] or V_sk[i, 1] < tr_y_min - 0.004 or V_sk[i, 1] > tr_y_max - 0.004:
                    continue
                loc, nrm, _, dist = tr_bvh.find_nearest(Vector(V_sk[i]))
                if loc is None or dist > 0.018:
                    continue
                lp = np.array([float(loc.x), float(loc.y), float(loc.z)], dtype=np.float32)
                ln = np.array([float(nrm.x), float(nrm.y), float(nrm.z)], dtype=np.float32)
                ln /= max(float(np.linalg.norm(ln)), 1e-6)
                if float(np.dot(Ns[i], ln)) < 0.35:
                    continue
                sd = float(np.dot(V_sk[i] - lp, ln))
                if sd > -0.0028:
                    V_sk[i] = lp - ln * 0.0034
                    ch = True
            if ch:
                sp.V = V_sk

    # 4. Nest trousers cleanly (-4.2mm) inside covering outer drapes (coat_skirt, skirt, apron, long top)
    outer_candidates = []
    for p in D.pieces:
        if p.name in ("coat_skirt", "skirt", "apron", "panel_f", "panel_b"):
            outer_candidates.append(p)
        elif p.name == "top" and len(p.V) and float(np.asarray(p.V)[:, 1].min()) < D.y["waist"] - 0.025:
            outer_candidates.append(p)
    if not outer_candidates or not tr_ps:
        return

    out_verts, out_polys = [], []
    out_off = 0
    for op in outer_candidates:
        if len(op.V) == 0:
            continue
        m_o = (D.arm[op.src] < 0.42) if (op.name == "top" and op.src is not None) else np.ones(len(op.V), bool)
        m_o &= (np.asarray(op.V)[:, 1] <= D.y["waist"] + 0.03)
        ps = [[int(vi) + out_off for vi in f] for f in op.F if all(m_o[vi] for vi in f)]
        if ps:
            out_verts.extend(Vector(v) for v in op.V)
            out_polys.extend(ps)
            out_off += len(op.V)
    out_bvh = BVHTree.FromPolygons(out_verts, out_polys) if out_polys else None
    if out_bvh is None:
        return

    out_y_all = np.concatenate([
        np.asarray(p.V, dtype=np.float32)[((D.arm[p.src] < 0.42) if (p.name == "top" and p.src is not None) else np.ones(len(p.V), bool)), 1]
        for p in outer_candidates if len(p.V)
    ])
    if len(out_y_all) == 0:
        return
    y_out_lo = float(out_y_all.min()) + 0.008
    y_out_hi = min(float(out_y_all.max()), D.y["waist"] + 0.025)

    for tp in tr_ps:
        if len(tp.V) == 0:
            continue
        V_t = np.array(tp.V, dtype=np.float32, copy=True)
        ch = False
        push_reqs: list[tuple[np.ndarray, float]] = []
        for i in range(len(V_t)):
            vy = float(V_t[i, 1])
            if vy < y_out_lo or vy > y_out_hi:
                continue
            dx, dz = float(V_t[i, 0]), float(V_t[i, 2]) - cz_p
            r_v = math.hypot(dx, dz)
            if r_v < 0.045:
                continue
            ux, uz = dx / r_v, dz / r_v
            org = Vector((ux * 0.45, vy, cz_p + uz * 0.45))
            d_in = Vector((-ux, 0.0, -uz))
            hit, _, _, _ = out_bvh.ray_cast(org, d_in, 0.42)
            if hit is None or abs(float(hit.y) - vy) > 0.032:
                continue
            r_out = math.hypot(float(hit.x), float(hit.z) - cz_p)
            if r_out < 0.045 or r_v <= r_out - 0.0040:
                continue
            hs, _, _, _ = skin_bvh.ray_cast(org, d_in, 0.42)
            r_skin = math.hypot(float(hs.x), float(hs.z) - cz_p) if hs is not None else 0.0
            r_lim = r_out - 0.0044
            if r_lim >= r_skin + 0.0040:
                V_t[i, 0] = ux * r_lim
                V_t[i, 2] = cz_p + uz * r_lim
                ch = True
            else:
                r_tr = r_skin + 0.0042
                V_t[i, 0] = ux * r_tr
                V_t[i, 2] = cz_p + uz * r_tr
                ch = True
                push_reqs.append((np.array([float(hit.x), float(hit.y), float(hit.z)], dtype=np.float32), r_tr + 0.0046))
        if ch:
            tp.V = V_t
        if push_reqs:
            for op in outer_candidates:
                if len(op.V) == 0:
                    continue
                V_o = np.array(op.V, dtype=np.float32, copy=True)
                m_trunk = (D.arm[op.src] < 0.42) if (op.name == "top" and op.src is not None) else np.ones(len(V_o), bool)
                ch_o = False
                for pt_hit, r_min_o in push_reqs:
                    d2 = ((V_o - pt_hit) ** 2).sum(axis=1)
                    near = np.nonzero(m_trunk & (d2 < 0.032 ** 2))[0]
                    for j in near:
                        dx_o, dz_o = float(V_o[j, 0]), float(V_o[j, 2]) - cz_p
                        r_o = math.hypot(dx_o, dz_o)
                        if 0.04 < r_o < r_min_o:
                            sc_o = r_min_o / r_o
                            V_o[j, 0] *= sc_o
                            V_o[j, 2] = cz_p + dz_o * sc_o
                            ch_o = True
                if ch_o:
                    op.V = V_o


def build_npc_photoreal(
    cid: str,
    bid: str,
    fn,
    meta: dict,
    landmarks_db: dict[str, dict],
    albedo_size: int = 1536,
    map_size: int = 768,
    save_debug: bool = False,
) -> dict:
    """Build a single upgraded PBR NPC GLB and return updated manifest fields."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import chars as CH
    import chars_glb
    import humans as HU

    col = bpy.data.collections.new(f"npc_{cid}")
    bpy.context.scene.collection.children.link(col)

    D, _scale = CH.dress(cid, bid, fn, dict(meta))
    is_shaved = meta.get("hair") == "shaved"
    has_builtin_hair = any(p.name.startswith("hair") for p in D.pieces)
    # Add feathered textured hair base ONLY when hair is swappable; zero bathing-cap rim step
    if not has_builtin_hair and not is_shaved and not meta.get("headwrap"):
        sc_mask, h_top, zf_s, zb_s = D.scalp(front=0.0040, nape=-0.006, sides=0.006, notch_ear=True)
        s_ids, s_faces = HU._sub(sc_mask, D.B.body_faces)
        if len(s_ids) and len(s_faces):
            ring_s = HU.border_rings(len(s_ids), s_faces, 2)
            offs = np.where(ring_s == 0, -0.0003, np.where(ring_s == 1, 0.0010, 0.0020)).astype(np.float32)
            V_cap = D.V[s_ids] + D.N[s_ids] * offs[:, None]
            h_col = meta.get("hair_col", "#1b1714")
            base_rgb = HU.hexc(h_col)
            zc_s = 0.5 * (zf_s + zb_s)
            az_s = np.arctan2(V_cap[:, 0], V_cap[:, 2] - zc_s)
            up_s = np.clip((V_cap[:, 1] - (h_top - 0.11)) / 0.11, 0.0, 1.0)
            strand_s = 0.94 + 0.06 * np.sin(az_s * 72.0) + 0.04 * np.sin(az_s * 131.0 + V_cap[:, 1] * 38.0)
            C_cap = (base_rgb[None, :] * (0.86 + 0.16 * up_s)[:, None] * strand_s[:, None]).clip(0.0, 1.0)
            D.add_mesh("hair_scalp_fill", V_cap, s_faces, h_col, "head", colors=C_cap, mat=3, fab="cotton", ratio=1.0)

    has_closed_shoes = any(p.name in ("boots", "shoes") for p in D.pieces) and not any(
        p.name in ("sneakers", "sandals", "clogs") for p in D.pieces
    )
    if has_closed_shoes:
        ip._add_sleek_outsole_to_pieces(D, HU)

    lm3 = _extract_3d_landmarks(D)
    _stabilize_chest_layers(D, CH)
    _stabilize_lower_body_layers(D, HU)
    if not is_shaved:
        _stabilize_hair_layers(D, lm3)
        _feather_hairline_rims(D, HU)
    sub = bpy.data.collections.new(f"npc_{cid}_hi")
    col.children.link(sub)

    strap_pieces = {"lanyard", "stethoscope", "scarf_red", "backpack_strap", "whistle_cord", "sash_cross"}
    parts = []
    piece_tags: list[np.ndarray] = []
    piece_face_skin: list[np.ndarray] = []
    poly_zones: list[np.ndarray] = []
    poly_pieces: list[np.ndarray] = []
    for p_idx, p in enumerate(D.pieces):
        pname = p.name
        hi_ratio = _piece_hi_ratio(pname, p.ratio)
        dec = HU.decimate(p, min(1.0, hi_ratio), sub, keep=True, uv=True)
        parts.append(dec)
        tag = _classify_piece_tag(cid, pname, dec["V"], int(p.fab) if p.fab is not None else 0, is_shaved=is_shaved)
        zname = _zone_of_piece(pname, tag, is_shaved=is_shaved)
        n_v = len(dec["V"])
        piece_tags.append(np.full(n_v, tag, dtype=np.uint8))
        piece_face_skin.append(np.full(n_v, pname == "skin" or (is_shaved and pname == "hair"), dtype=bool))
        n_tris = len(dec["T"])
        poly_zones.append(np.full(n_tris, zname, dtype=object))
        poly_pieces.append(np.full(n_tris, p_idx, dtype=np.int32))

    m0 = HU.merge(parts, D.morphs)
    ptags_raw = np.concatenate(piece_tags)
    is_face_skin_v = np.concatenate(piece_face_skin)
    poly_zone = np.concatenate(poly_zones) if poly_zones else np.empty((0,), dtype=object)
    poly_piece = np.concatenate(poly_pieces) if poly_pieces else np.empty((0,), dtype=np.int32)

    t1_c = _hex_to_rgb01(meta["paints"][0])
    t2_c = _hex_to_rgb01(meta["paints"][1])
    sk_c = _hex_to_rgb01(meta["skin"])
    pre_c = m0["C"].copy()
    pre_tint = m0["tint"] & 3
    pre_c[pre_tint == 1] *= t1_c
    pre_c[pre_tint == 2] *= t2_c
    pre_c[pre_tint == 3] *= sk_c
    poly_rgb = pre_c[m0["T"]].mean(axis=1)

    head_skin_mask = is_face_skin_v & (m0["V"][:, 1] >= (lm3["chin_y"] - 0.025))
    head_ctr = np.array([0.0, lm3["head_ctr_y"], lm3["head_ctr_z"]], dtype=np.float32)
    V_s, src, uv_new, T_new = _pack_npc_uvs(
        m0["V"], m0["N"], m0["T"],
        head_skin_mask, poly_zone, poly_piece, poly_rgb,
        head_ctr=head_ctr,
    )
    N_s = m0["N"][src]
    J_s = m0["J"][src]
    w_s = m0["w"][src]
    fab_s = m0["fab"][src]
    tags_s = ptags_raw[src]

    raw_c = pre_c[src].copy()
    head_skin_s = head_skin_mask[src]
    body_skin_s = (tags_s == 0) & (~head_skin_s)
    skin_med_clean = np.median(raw_c[body_skin_s], axis=0) if np.any(body_skin_s) else sk_c
    if np.any(head_skin_s):
        raw_c[head_skin_s] = skin_med_clean
    morphs_s = {k: v[src] for k, v in (m0.get("morphs") or {}).items()} if m0.get("morphs") else None

    vert_ao = ip._bake_vertex_ao(V_s, N_s, T_new, n_rays=20)
    # Keep thin cords/scarves/straps free of dark crevice occlusion shadows from nearby collar/chest layers
    strap_mask_s = np.concatenate([
        np.full(len(parts[idx]["V"]), (D.pieces[idx].name in strap_pieces or D.pieces[idx].name.startswith("scarf")), dtype=bool)
        for idx in range(len(parts))
    ])[src]
    if np.any(strap_mask_s):
        vert_ao[strap_mask_s] = np.maximum(vert_ao[strap_mask_s], 0.74)

    face_key = NPC_PORTRAIT_MAP.get(cid) or FACE_PORTRAIT_MAP.get(meta.get("face", "face_m1"), "young_m")
    face_lm = landmarks_db.get(face_key)
    face_png = (FACES_DIR / face_lm["path"]) if face_lm else None
    if face_png is not None and face_png.exists() and face_lm:
        face_png = _harmonize_portrait_to_skin(cid, face_png, face_lm, skin_med_clean)

    # Keep exported mesh normals N_s untouched, while smoothly boosting inward-curled frontal lip/lid/nostril Z-normals
    # with Gaussian falloff (zero hard cutoff band beneath lower eyelids!) and relieving under-eye socket AO.
    is_front_skin = (tags_s == 0) & (V_s[:, 2] > (lm3["head_ctr_z"] + 0.045))
    eye_crease = is_front_skin & (np.abs(V_s[:, 0]) < 0.048) & (np.abs(V_s[:, 1] - lm3["eye_y"]) < 0.012)
    if np.any(eye_crease):
        w_eye_ao = np.exp(-0.5 * ((V_s[eye_crease, 1] - lm3["eye_y"]) / 0.0065) ** 2)
        vert_ao[eye_crease] = np.maximum(vert_ao[eye_crease], 0.68 + 0.18 * w_eye_ao)

    N_bake = N_s.copy()
    # Keep full front facial feature zone (including tucked lower-eyelid & nostril rim triangles in skin_body) smoothly at
    # w_front = 1.0 in bake_npc_pbr so zero tan/grey border line outlines the eye sockets or nostrils.
    wx_f = np.clip((0.062 - np.abs(V_s[:, 0])) / 0.016, 0.0, 1.0)
    wy_lo = np.clip((V_s[:, 1] - (lm3["chin_y"] - 0.010)) / 0.018, 0.0, 1.0)
    wy_hi = np.clip(((lm3["forehead_y"] + 0.004) - V_s[:, 1]) / 0.016, 0.0, 1.0)
    w_nz = np.where(is_front_skin, wx_f * wy_lo * wy_hi, 0.0).astype(np.float32)
    nz_lift = w_nz > 0.05
    if np.any(nz_lift):
        target_nz = np.maximum(N_bake[nz_lift, 2], 0.62 * w_nz[nz_lift] + N_bake[nz_lift, 2] * (1.0 - w_nz[nz_lift]))
        N_bake[nz_lift, 2] = target_nz
        nlen = np.maximum(np.linalg.norm(N_bake[nz_lift], axis=1, keepdims=True), 1e-8)
        N_bake[nz_lift] /= nlen

    maps = p6.bake_npc_pbr(
        V_s,
        N_bake,
        uv_new,
        T_new,
        tags_s,
        fab_s,
        vert_ao,
        raw_c,
        face_png_path=face_png,
        face_px_lm=face_lm,
        landmarks_3d=lm3,
        albedo_size=albedo_size,
        map_size=map_size,
        debug_dir=(MAPS_DIR / cid) if save_debug else None,
    )
    maps = _postprocess_npc_maps(cid, maps)
    if "albedo" in maps:
        import tempfile as _tmp
        with _tmp.TemporaryDirectory(prefix=f"vnciv_skin_{cid}_") as td_s:
            alb_p = Path(td_s) / "albedo.webp"
            alb_p.write_bytes(maps["albedo"])
            arr = (np.clip(p6.load_rgba(alb_p), 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8)
        H_a, W_a = arr.shape[:2]
        t_arr = np.asarray(m0["tint"][src], dtype=np.int32)
        mat_arr = t_arr // 4
        skin_mat = mat_arr == 1
        bright_cloth = (mat_arr == 2) & (np.asarray(raw_c, dtype=np.float32).mean(axis=1) >= 0.35)
        heal_pts = []
        for tri in T_new:
            is_sk = bool(skin_mat[tri[0]] and skin_mat[tri[1]] and skin_mat[tri[2]])
            is_bc = bool(bright_cloth[tri[0]] and bright_cloth[tri[1]] and bright_cloth[tri[2]])
            if not (is_sk or is_bc):
                continue
            us = uv_new[tri, 0]
            vs = uv_new[tri, 1]
            if float(us.min()) < 0.50:
                continue
            px0 = max(1, int(np.floor(us.min() * W_a)) - 1)
            px1 = min(W_a - 2, int(np.ceil(us.max() * W_a)) + 1)
            py0 = max(1, int(np.floor((1.0 - vs.max()) * H_a)) - 1)
            py1 = min(H_a - 2, int(np.ceil((1.0 - vs.min()) * H_a)) + 1)
            patch = arr[py0:py1 + 1, px0:px1 + 1, :3]
            if (patch.max(axis=2) < 22).any():
                fb = np.clip(np.asarray(raw_c[tri], dtype=np.float32).mean(axis=0) * 235.0, 40.0, 240.0).astype(np.uint8)
                heal_pts.append((px0, px1, py0, py1, is_sk, fb))
        if heal_pts:
            arr_orig = arr.copy()
            for px0, px1, py0, py1, is_sk, fb in heal_pts:
                rad = 10 if is_sk else 14
                rx0, rx1 = max(0, px0 - rad), min(W_a, px1 + rad + 1)
                ry0, ry1 = max(0, py0 - rad), min(H_a, py1 + rad + 1)
                nb = arr_orig[ry0:ry1, rx0:rx1, :3]
                ok = (nb.max(axis=2) >= 28) & (nb[:, :, 0] >= nb[:, :, 2]) if is_sk else (nb.max(axis=2) >= 48)
                fill = np.median(nb[ok], axis=0).astype(np.uint8) if ok.any() else fb
                sub = arr[py0:py1 + 1, px0:px1 + 1, :3]
                sub[sub.max(axis=2) < 22] = fill
            maps["albedo"] = p6.encode_webp_bytes(arr[:, :, :3], quality=92, sharp_yuv=True)
    if save_debug:
        (MAPS_DIR / cid).mkdir(parents=True, exist_ok=True)
        (MAPS_DIR / cid / "orm.webp").write_bytes(maps["orm"])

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

    lo, hi = V_s.min(0), V_s.max(0)
    if not (np.all(np.abs(lo - CDN_CTR) <= CDN_HALF) and np.all(np.abs(hi - CDN_CTR) <= CDN_HALF)):
        raise RuntimeError(f"{cid} vertices exceed shared CDN_CTR/CDN_HALF box: lo={lo}, hi={hi}")

    g = chars_glb.GLB()
    nodes = {}
    for b, p, pos in CH.BONES:
        rel = Vector(pos) - (CH.REST[p] if p else Vector((0, 0, 0)))
        nodes[b] = g.node(b, nodes[p] if p else None, translation=list(rel) if rel.length > 0 else None)
    skin = g.skin(
        [nodes[b] for b, _, _ in CH.BONES],
        [CH.col_m(Matrix.Translation(Vector(CDN_CTR) - CH.REST[b]) @ Matrix.Diagonal((CDN_HALF, CDN_HALF, CDN_HALF, 1))) for b, _, _ in CH.BONES],
    )
    mat_i = g.add_pbr_material(
        albedo_bytes=maps["albedo"],
        orm_bytes=maps["orm"],
        normal_bytes=maps["normal"],
        mime="image/webp",
        roughness=1.0,
        metalness=1.0,
        double_sided=True,
        name=f"{cid}_pbr",
        key=f"{cid}_pbr",
    )
    mi, verts_cnt, tris_cnt = g.skinned(cid, m_out, CDN_CTR, CDN_HALF, material=mat_i)
    g.node(f"{cid}_mesh", None, mesh=mi, skin=skin, extras={"kind": "char", "id": cid})

    raw_bytes = g.write(None)
    gz_bytes = gzip.compress(raw_bytes, 9, mtime=0)
    out_gz = CHARS_OUT / f"people-{cid}.glb.gz"
    out_gz.write_bytes(gz_bytes)

    meta_out = {
        "cid": cid,
        "file": f"people-{cid}.glb.gz",
        "bytes": len(gz_bytes),
        "glb_bytes": len(raw_bytes),
        "verts": int(verts_cnt),
        "tris": int(tris_cnt),
    }
    (MAPS_DIR / cid).mkdir(parents=True, exist_ok=True)
    (MAPS_DIR / cid / "npc_meta.json").write_text(json.dumps(meta_out) + "\n", encoding="utf-8")

    print(
        f"  [{cid}] face={face_key} verts={verts_cnt} tris={tris_cnt} gz={len(gz_bytes)//1024}K"
        f" tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K)",
        flush=True,
    )
    return meta_out


def finalize_manifest():
    import chars as CH

    man_path = CHARS_OUT / "chars.json"
    man = json.loads(man_path.read_text(encoding="utf-8"))
    updated = 0
    for cid in man["characters"]:
        mp = MAPS_DIR / cid / "npc_meta.json"
        if mp.exists():
            info = json.loads(mp.read_text(encoding="utf-8"))
            man["files"][f"people-{cid}"] = {
                "file": info["file"],
                "bytes": info["bytes"],
                "glb_bytes": info["glb_bytes"],
            }
            man["characters"][cid]["verts"] = info["verts"]
            man["characters"][cid]["tris"] = info["tris"]
            updated += 1
    man["total_bytes"] = sum(f["bytes"] for k, f in man["files"].items() if k != "faces")
    man_path.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    CH.write_table(man)
    print(f"[finalize] updated {updated} NPCs in chars.json & CHARS.md (total_bytes={man['total_bytes']})", flush=True)


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", default="", help="Comma-separated char IDs (empty = all 64)")
    ap.add_argument("--shard", default="", help="i/N 0-based shard index/count for parallel runs")
    ap.add_argument("--include-csgt", action="store_true", help="Also rebuild csgt cleanly with shared pipeline")
    ap.add_argument("--albedo-size", type=int, default=1536)
    ap.add_argument("--map-size", type=int, default=768)
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--out-dir", default="", help="Optional staging output directory (keeps web/assets untouched)")
    ap.add_argument("--finalize", action="store_true", help="Merge all npc_meta.json files into chars.json & CHARS.md")
    args = ap.parse_args(argv)

    if args.out_dir:
        global CHARS_OUT, MAPS_DIR
        CHARS_OUT = Path(args.out_dir)
        CHARS_OUT.mkdir(parents=True, exist_ok=True)
        MAPS_DIR = CHARS_OUT / "_maps"
        MAPS_DIR.mkdir(parents=True, exist_ok=True)

    if args.finalize:
        finalize_manifest()
        return

    lm_path = FACES_DIR / "landmarks.json"
    if not lm_path.exists():
        raise SystemExit(f"Missing {lm_path}; run prepare_npc_faces.py first")
    landmarks_db = json.loads(lm_path.read_text(encoding="utf-8"))

    import chars as CH

    rows = list(CH.CHARS)
    if args.only:
        want = {x.strip() for x in args.only.split(",") if x.strip()}
        rows = [r for r in rows if r[0] in want]
    elif not args.include_csgt:
        rows = [r for r in rows if r[0] != "csgt"]

    if args.shard:
        idx_s, cnt_s = args.shard.split("/")
        si, sn = int(idx_s), int(cnt_s)
        rows = [r for k, r in enumerate(rows) if k % sn == si]

    print(f"[integrate_npc_batch] building {len(rows)} NPCs (albedo={args.albedo_size}, map={args.map_size})...", flush=True)
    for cid, bid, fn, meta in rows:
        build_npc_photoreal(
            cid, bid, fn, meta, landmarks_db,
            albedo_size=args.albedo_size, map_size=args.map_size, save_debug=args.debug,
        )


if __name__ == "__main__":
    main()
