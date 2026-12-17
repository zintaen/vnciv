"""6-view fidelity, geometry, and material audit across all 462 vehicles and 64 NPCs.

Runs read-only checks on shipped GLB.gz assets, AI 6-view input references,
and studio 6-view contact sheets using multiprocessing, emitting a ranked JSON/MD
defect ledger and annotated PNG contact sheets.

Usage:
    uv run --with pillow python tools/blender/photoreal/audit_6view_fidelity.py \
        --out-dir <dir> --workers 8
"""
from __future__ import annotations

import argparse
import gzip
import io
import json
import math
import os
import struct
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
VEH_DIR = ROOT / "web" / "assets" / "game" / "vehicles"
VEH_MANIFEST = VEH_DIR / "manifest.json"
CHAR_DIR = ROOT / "web" / "assets" / "game" / "chars"
CHAR_MANIFEST = CHAR_DIR / "chars.json"
AI_INPUTS_DIR = ROOT / "data" / "interim" / "photoreal_3d" / "inputs"
REFS_6VIEW_DIR = ROOT / "data" / "interim" / "photoreal_3d" / "refs_6view"

CT_DTYPE = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
TYPE_NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
NORM_DIV = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}

CELL_VIEWS = (
    ("front", 0, 0),
    ("rear", 1, 0),
    ("left", 2, 0),
    ("right", 0, 1),
    ("top", 1, 1),
    ("bottom", 2, 1),
)


# ---------------------------------------------------------------------------
# Shared GLB & image helpers
# ---------------------------------------------------------------------------

def parse_glb(path: Path) -> tuple[dict[str, Any], bytes]:
    """Load a .glb or .glb.gz file into (gltf_json, bin_bytes)."""
    raw = gzip.decompress(path.read_bytes()) if path.name.endswith(".gz") else path.read_bytes()
    jlen = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    bin_off = 20 + jlen + 8
    return doc, raw[bin_off:]


def read_accessor(doc: dict[str, Any], bin_buf: bytes, idx: int) -> np.ndarray:
    """Decode any glTF accessor into a float64 numpy array."""
    acc = doc["accessors"][idx]
    bv = doc["bufferViews"][acc["bufferView"]]
    dt = np.dtype(CT_DTYPE[acc["componentType"]]).newbyteorder("<")
    nc = TYPE_NC[acc["type"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride", nc * dt.itemsize)
    arr = np.ndarray(
        shape=(acc["count"], nc),
        dtype=dt,
        buffer=bin_buf,
        offset=off,
        strides=(stride, dt.itemsize),
    ).astype(np.float64)
    if acc.get("normalized"):
        div = NORM_DIV[acc["componentType"]]
        arr = arr / div
        if acc["componentType"] in (5120, 5122):
            arr = np.maximum(arr, -1.0)
    return arr[:, 0] if nc == 1 else arr


def read_indices(doc: dict[str, Any], bin_buf: bytes, idx: int) -> np.ndarray:
    """Decode triangle index buffer as int32."""
    acc = doc["accessors"][idx]
    bv = doc["bufferViews"][acc["bufferView"]]
    dt = np.dtype(CT_DTYPE[acc["componentType"]]).newbyteorder("<")
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    arr = np.ndarray(shape=(acc["count"],), dtype=dt, buffer=bin_buf, offset=off).astype(np.int32)
    return arr.reshape(-1, 3)


def node_local_mat(node: dict[str, Any]) -> np.ndarray:
    """Compute 4x4 TRS/matrix transform for a glTF node."""
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
    mat = np.eye(4, dtype=np.float64)
    if "translation" in node:
        mat[:3, 3] = node["translation"]
    if "rotation" in node:
        x, y, z, w = node["rotation"]
        rot = np.array([
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ], dtype=np.float64)
        mat[:3, :3] = rot
    if "scale" in node:
        mat[:3, :3] = mat[:3, :3] * np.array(node["scale"], dtype=np.float64)[None, :]
    return mat


def compute_world_mats(nodes: list[dict[str, Any]]) -> list[np.ndarray]:
    """Compute world transform matrix for every node index."""
    parent: dict[int, int] = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parent[c] = i
    cache: dict[int, np.ndarray] = {}

    def _get(i: int) -> np.ndarray:
        if i not in cache:
            loc = node_local_mat(nodes[i])
            p = parent.get(i)
            cache[i] = _get(p) @ loc if p is not None else loc
        return cache[i]

    return [_get(i) for i in range(len(nodes))]


def decode_embedded_images(doc: dict[str, Any], bin_buf: bytes) -> list[np.ndarray | None]:
    """Decode embedded bufferView images into float32 [0..1] RGB arrays."""
    out: list[np.ndarray | None] = []
    for img in doc.get("images", []):
        if "bufferView" not in img:
            out.append(None)
            continue
        bv = doc["bufferViews"][img["bufferView"]]
        off = bv.get("byteOffset", 0)
        blob = bin_buf[off : off + bv["byteLength"]]
        im = Image.open(io.BytesIO(blob)).convert("RGB")
        out.append(np.asarray(im, dtype=np.float32) / 255.0)
    return out


def connected_components_spatial(
    verts: np.ndarray, tris: np.ndarray, cell_m: float = 0.0025
) -> list[np.ndarray]:
    """Find vertex index arrays of spatially-welded mesh components."""
    n = len(verts)
    if n == 0 or len(tris) == 0:
        return []
    q = np.round(verts / cell_m).astype(np.int64)
    _, inv = np.unique(q, axis=0, return_inverse=True)
    m = int(inv.max()) + 1
    parent = np.arange(m, dtype=np.int32)

    def _find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def _union(a: int, b: int) -> None:
        ra, rb = _find(a), _find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    t_mapped = inv[tris]
    edges = np.vstack([t_mapped[:, :2], t_mapped[:, 1:], t_mapped[:, [0, 2]]])
    # Deduplicate undirected edges before union-find for speed
    e_min = np.minimum(edges[:, 0], edges[:, 1])
    e_max = np.maximum(edges[:, 0], edges[:, 1])
    mask = e_min != e_max
    if np.any(mask):
        e_pairs = np.unique(np.column_stack([e_min[mask], e_max[mask]]), axis=0)
        for a, b in e_pairs.tolist():
            _union(a, b)

    roots = np.array([_find(int(r)) for r in inv], dtype=np.int32)
    uniq, comp_ids = np.unique(roots, return_inverse=True)
    comps = [np.where(comp_ids == cid)[0] for cid in range(len(uniq))]
    comps.sort(key=len, reverse=True)
    return comps


def p90_point_cloud_dist(src: np.ndarray, ref: np.ndarray, max_pts: int = 1200) -> float:
    """Compute 90th-percentile nearest distance from src points to ref points."""
    if len(src) == 0 or len(ref) == 0:
        return 0.0
    if len(src) > max_pts:
        src = src[:: max(1, len(src) // max_pts)]
    if len(ref) > max_pts:
        ref = ref[:: max(1, len(ref) // max_pts)]
    # Chunked exact L2 distance to avoid large temporary allocations
    dmins = []
    for i in range(0, len(src), 256):
        chunk = src[i : i + 256]
        d2 = ((chunk[:, None, :] - ref[None, :, :]) ** 2).sum(axis=2)
        dmins.append(np.sqrt(d2.min(axis=1)))
    return float(np.percentile(np.concatenate(dmins), 90))


# ---------------------------------------------------------------------------
# 2D 6-view sheet extraction & comparison
# ---------------------------------------------------------------------------

def p2tris_min_aabb(
    pts: np.ndarray, all_v: np.ndarray, tris: np.ndarray, pad: float = 0.12
) -> tuple[float, float]:
    """Compute exact (min_mm, p90_mm) distance from pts to triangle surfaces using AABB culling."""
    if len(pts) == 0 or len(tris) == 0:
        return 9999.0, 9999.0
    lo = pts.min(axis=0) - pad
    hi = pts.max(axis=0) + pad
    tv = all_v[tris]
    tlo = tv.min(axis=1)
    thi = tv.max(axis=1)
    tv = tv[np.all((thi >= lo) & (tlo <= hi), axis=1)]
    if len(tv) == 0:
        _, p90_v = min_dist_aabb(pts, all_v, pad=pad * 4.0)
        mn_v, _ = min_dist_aabb(pts, all_v, pad=pad * 4.0)
        return mn_v * 1000.0, p90_v * 1000.0
    if len(pts) > 96:
        pts = pts[:: max(1, len(pts) // 96)]
    a, b, c = tv[:, 0], tv[:, 1], tv[:, 2]
    ab, ac = b - a, c - a
    dmins = []
    for p in pts:
        ap = p[None, :] - a
        bp = p[None, :] - b
        cp = p[None, :] - c
        d1 = (ab * ap).sum(1)
        d2 = (ac * ap).sum(1)
        d3 = (ab * bp).sum(1)
        d4 = (ac * bp).sum(1)
        d5 = (ab * cp).sum(1)
        d6 = (ac * cp).sum(1)
        vc = d1 * d4 - d3 * d2
        vb = d5 * d2 - d1 * d6
        va = d3 * d6 - d5 * d4
        out = np.empty_like(a)
        mA = (d1 <= 0) & (d2 <= 0)
        out[mA] = a[mA]
        mB = (d3 >= 0) & (d4 <= d3) & (~mA)
        out[mB] = b[mB]
        mC = (d6 >= 0) & (d5 <= d6) & (~mA) & (~mB)
        out[mC] = c[mC]
        done = mA | mB | mC
        mAB = (~done) & (vc <= 0) & (d1 >= 0) & (d3 <= 0)
        v1 = np.clip(d1[mAB] / np.maximum(1e-12, d1[mAB] - d3[mAB]), 0.0, 1.0)
        out[mAB] = a[mAB] + ab[mAB] * v1[:, None]
        done |= mAB
        mAC = (~done) & (vb <= 0) & (d2 >= 0) & (d6 <= 0)
        w1 = np.clip(d2[mAC] / np.maximum(1e-12, d2[mAC] - d6[mAC]), 0.0, 1.0)
        out[mAC] = a[mAC] + ac[mAC] * w1[:, None]
        done |= mAC
        mBC = (~done) & (va <= 0) & ((d4 - d3) >= 0) & ((d5 - d6) >= 0)
        w2 = np.clip((d4[mBC] - d3[mBC]) / np.maximum(1e-12, (d4[mBC] - d3[mBC]) + (d5[mBC] - d6[mBC])), 0.0, 1.0)
        out[mBC] = b[mBC] + (c[mBC] - b[mBC]) * w2[:, None]
        done |= mBC
        in_tri = ~done
        denom = 1.0 / np.maximum(1e-12, va[in_tri] + vb[in_tri] + vc[in_tri])
        out[in_tri] = (
            a[in_tri]
            + ab[in_tri] * (vb[in_tri] * denom)[:, None]
            + ac[in_tri] * (vc[in_tri] * denom)[:, None]
        )
        dmins.append(float(np.sqrt(((out - p[None, :]) ** 2).sum(1)).min()))
    arr = np.asarray(dmins)
    return float(arr.min()) * 1000.0, float(np.percentile(arr, 90)) * 1000.0


def edges_intersect_tris(
    comp_pts: np.ndarray,
    comp_tris_local: np.ndarray,
    all_v: np.ndarray,
    other_tris: np.ndarray,
    pad: float = 0.02,
) -> bool:
    """Return True if any edge of comp pierces/meets any triangle of other_tris (Möller–Trumbore)."""
    if len(comp_pts) == 0 or len(comp_tris_local) == 0 or len(other_tris) == 0:
        return False
    lo = comp_pts.min(axis=0) - pad
    hi = comp_pts.max(axis=0) + pad
    tv = all_v[other_tris]
    tv = tv[np.all((tv.max(axis=1) >= lo) & (tv.min(axis=1) <= hi), axis=1)]
    if len(tv) == 0:
        return False
    edges = np.vstack([comp_tris_local[:, :2], comp_tris_local[:, 1:], comp_tris_local[:, [0, 2]]])
    e_min = np.minimum(edges[:, 0], edges[:, 1])
    e_max = np.maximum(edges[:, 0], edges[:, 1])
    edges = np.unique(np.column_stack([e_min, e_max]), axis=0)
    p0, p1 = comp_pts[edges[:, 0]], comp_pts[edges[:, 1]]
    d = p1 - p0
    a, b, c = tv[:, 0], tv[:, 1], tv[:, 2]
    e1, e2 = b - a, c - a
    for i in range(0, len(p0), 64):
        dp = d[i : i + 64][:, None, :]
        o = p0[i : i + 64][:, None, :]
        h = np.cross(dp, e2[None, :, :])
        det = (e1[None, :, :] * h).sum(axis=2)
        ok = np.abs(det) > 1e-9
        inv_det = np.where(ok, 1.0 / np.where(ok, det, 1.0), 0.0)
        s = o - a[None, :, :]
        u = (s * h).sum(axis=2) * inv_det
        q = np.cross(s, e1[None, :, :])
        v = (dp * q).sum(axis=2) * inv_det
        t = (e2[None, :, :] * q).sum(axis=2) * inv_det
        if np.any(ok & (u >= -1e-4) & (v >= -1e-4) & (u + v <= 1.0001) & (t >= -1e-4) & (t <= 1.0001)):
            return True
    return False


def min_dist_aabb(src: np.ndarray, ref: np.ndarray, pad: float = 0.14) -> tuple[float, float]:
    """Compute exact (min, p90) Euclidean distance from src to ref using AABB spatial pre-filter."""
    if len(src) == 0 or len(ref) == 0:
        return 0.0, 0.0
    lo = src.min(axis=0) - pad
    hi = src.max(axis=0) + pad
    in_box = np.all((ref >= lo) & (ref <= hi), axis=1)
    near = ref[in_box]
    if len(near) == 0:
        near = ref[:: max(1, len(ref) // 1500)]
    elif len(near) > 4000:
        near = near[:: max(1, len(near) // 4000)]
    if len(src) > 800:
        src = src[:: max(1, len(src) // 800)]
    dmins = []
    for i in range(0, len(src), 256):
        chunk = src[i : i + 256]
        d2 = ((chunk[:, None, :] - near[None, :, :]) ** 2).sum(axis=2)
        dmins.append(np.sqrt(d2.min(axis=1)))
    vals = np.concatenate(dmins)
    return float(vals.min()), float(np.percentile(vals, 90))


def _fill_bg_holes(fg_seed: np.ndarray) -> np.ndarray:
    """Fill enclosed background holes inside foreground silhouettes using border BFS."""
    h, w = fg_seed.shape
    bg = ~fg_seed
    visited = np.zeros((h, w), dtype=bool)
    queue: list[tuple[int, int]] = []
    for x in range(w):
        if bg[0, x]:
            visited[0, x] = True
            queue.append((0, x))
        if bg[h - 1, x] and not visited[h - 1, x]:
            visited[h - 1, x] = True
            queue.append((h - 1, x))
    for y in range(1, h - 1):
        if bg[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            queue.append((y, 0))
        if bg[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            queue.append((y, w - 1))
    head = 0
    while head < len(queue):
        cy, cx = queue[head]
        head += 1
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and bg[ny, nx] and not visited[ny, nx]:
                visited[ny, nx] = True
                queue.append((ny, nx))
    return ~visited


def extract_ref_cells(webp_path: Path) -> dict[str, tuple[np.ndarray, np.ndarray]]:
    """Extract (rgb_01, fg_mask) per view from a 1200x800 studio 6-view sheet."""
    im = np.asarray(Image.open(webp_path).convert("RGB"), dtype=np.uint8)
    out: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    for vname, gx, gy in CELL_VIEWS:
        cell = im[gy * 400 + 4 : gy * 400 + 362, gx * 400 + 4 : (gx + 1) * 400 - 4]
        corners = np.vstack([cell[:8, :8].reshape(-1, 3), cell[:8, -8:].reshape(-1, 3)])
        bg = np.median(corners, axis=0)
        diff = np.abs(cell.astype(np.int16) - bg.astype(np.int16)).max(axis=2)
        fg = _fill_bg_holes(diff > 7)
        out[vname] = (cell.astype(np.float32) / 255.0, fg)
    return out


def _tight_crop_resample(
    rgb: np.ndarray, mask: np.ndarray, size: int = 96
) -> tuple[np.ndarray, np.ndarray]:
    """Crop to tight mask bbox and aspect-fit center into a (size, size) canvas."""
    ys, xs = np.where(mask)
    if len(xs) < 8:
        return np.zeros((size, size, 3), dtype=np.float32), np.zeros((size, size), dtype=bool)
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    crop_m = mask[y0:y1, x0:x1]
    crop_c = rgb[y0:y1, x0:x1]
    h, w = crop_m.shape
    scale = (size - 8) / max(h, w)
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    ox = (size - nw) // 2
    oy = (size - nh) // 2

    m_im = Image.fromarray((crop_m.astype(np.uint8) * 255)).resize((nw, nh), Image.Resampling.NEAREST)
    c_im = Image.fromarray((np.clip(crop_c, 0, 1) * 255).astype(np.uint8)).resize(
        (nw, nh), Image.Resampling.BILINEAR
    )
    out_m = np.zeros((size, size), dtype=bool)
    out_c = np.zeros((size, size, 3), dtype=np.float32)
    out_m[oy : oy + nh, ox : ox + nw] = np.asarray(m_im) > 127
    out_c[oy : oy + nh, ox : ox + nw] = np.asarray(c_im, dtype=np.float32) / 255.0
    return out_c, out_m


def _rgb_sat_lum(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Compute perceptual luminance and HSV saturation."""
    lum = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
    mx = rgb.max(axis=-1)
    mn = rgb.min(axis=-1)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    return sat, lum


def compare_ai_view(
    vname: str,
    ref_rgb: np.ndarray,
    ref_fg: np.ndarray,
    inp_rgba: np.ndarray,
) -> dict[str, Any]:
    """Align one AI input view with its studio render and compute fidelity metrics."""
    inp_rgb_raw = inp_rgba[..., :3].astype(np.float32) / 255.0
    inp_fg_raw = inp_rgba[..., 3] > 128

    rm_c, rm_m = _tight_crop_resample(ref_rgb, ref_fg, size=96)
    best = None
    if vname in ("top", "bottom"):
        rot_cands = ("id", "rot90", "rot270")
    elif vname in ("left", "right"):
        # Studio ortho cameras (-X / +X) render side views horizontally mirrored vs AI inputs
        rot_cands = ("fliplr",)
    else:
        rot_cands = ("id",)
    for op in rot_cands:
        if op == "fliplr":
            ir, im = np.fliplr(inp_rgb_raw), np.fliplr(inp_fg_raw)
        elif op == "rot90":
            ir, im = np.rot90(inp_rgb_raw, 1), np.rot90(inp_fg_raw, 1)
        elif op == "rot270":
            ir, im = np.rot90(inp_rgb_raw, 3), np.rot90(inp_fg_raw, 3)
        else:
            ir, im = inp_rgb_raw, inp_fg_raw
        ic, im_rs = _tight_crop_resample(ir, im, size=96)
        inter = float((rm_m & im_rs).sum())
        union = float((rm_m | im_rs).sum())
        iou = inter / max(1.0, union)
        if best is None or iou > best[0]:
            best = (iou, ic, im_rs, op)

    iou, ic, im_rs, rot_k = best
    overlap = rm_m & im_rs
    ref_sat, ref_lum = _rgb_sat_lum(rm_c)
    inp_sat, inp_lum = _rgb_sat_lum(ic)

    # Exposure-normalized body chroma error (separates AgX studio darkening from hue/saturation shift)
    body_mask = overlap & (inp_lum > 0.14) & (ref_lum < 0.90)
    if body_mask.sum() < 40:
        body_mask = overlap
    if body_mask.sum() > 0:
        mean_r = max(0.05, float(ref_lum[body_mask].mean()))
        mean_i = max(0.05, float(inp_lum[body_mask].mean()))
        lum_scale = float(np.clip(mean_i / mean_r, 0.5, 2.0))
        rm_norm = np.clip(rm_c * lum_scale, 0.0, 1.0)
        drgb = np.sqrt(((rm_norm[body_mask] - ic[body_mask]) ** 2).mean(axis=1))
        chroma_err = float(drgb.mean())
        lum_bias = float(mean_r - mean_i)
    else:
        chroma_err, lum_bias = 1.0, 0.0

    # Chalk-white glass contamination in upper cabin band (front/rear/left/right)
    white_glass_excess = 0.0
    if vname in ("front", "rear", "left", "right") and overlap.sum() > 40:
        ys = np.where(rm_m)[0]
        y_top, y_bot = int(ys.min()), int(ys.max())
        cabin_band = np.zeros_like(rm_m)
        y_a = y_top + int(0.06 * (y_bot - y_top))
        y_b = y_top + int(0.54 * (y_bot - y_top))
        cabin_band[y_a:y_b, :] = True
        cab = rm_m & cabin_band
        if cab.sum() > 25:
            chalk = cab & (ref_lum > 0.60) & (ref_sat < 0.14) & (
                (inp_lum < 0.62) | ((ref_lum - inp_lum) > 0.11)
            )
            white_glass_excess = float(chalk.sum() / cab.sum())

    # Wheel-zone halo on side views
    wheel_halo_ratio = 0.0
    if vname in ("left", "right") and rm_m.sum() > 60:
        ys, _ = np.where(rm_m)
        y0, y1 = int(ys.min()), int(ys.max())
        w_zone = np.zeros_like(rm_m)
        w_zone[y0 + int(0.48 * (y1 - y0)) :, :] = True
        halo_px = (rm_m & (~im_rs) & w_zone) & (ref_lum > 0.56) & (ref_sat < 0.15)
        wheel_halo_ratio = float(halo_px.sum() / max(1, (rm_m & w_zone).sum()))

    return {
        "iou": round(iou, 4),
        "chroma_err": round(chroma_err, 4),
        "lum_bias": round(lum_bias, 4),
        "white_glass_excess": round(white_glass_excess, 4),
        "wheel_halo_ratio": round(wheel_halo_ratio, 4),
        "rot_k": rot_k,
        "ref_crop": rm_c,
        "ref_mask": rm_m,
        "inp_crop": ic,
        "inp_mask": im_rs,
    }


# ---------------------------------------------------------------------------
# Audit 1: 45 AI MV Vehicles
# ---------------------------------------------------------------------------

def audit_ai_vehicle(args: tuple[str, dict[str, Any]]) -> dict[str, Any]:
    """Audit one ai_mv vehicle against 6-view inputs, studio sheet, and GLB mesh."""
    vid, meta = args
    glb_path = VEH_DIR / meta["file"]
    ref_path = REFS_6VIEW_DIR / "vehicle" / f"{vid}.webp"
    inp_dir = AI_INPUTS_DIR / vid

    doc, bin_buf = parse_glb(glb_path)
    nodes = doc.get("nodes", [])
    wmats = compute_world_mats(nodes)

    body_verts = []
    wheel_boxes = []
    wheel_disc_fills = []
    glass_chalk_nodes = []
    for ni, node in enumerate(nodes):
        if "mesh" not in node:
            continue
        name = node.get("name", "")
        nl = name.lower()
        ex = node.get("extras") or {}
        part = str(ex.get("part") or "").lower()
        W = wmats[ni]
        mesh = doc["meshes"][node["mesh"]]
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                continue
            pos = read_accessor(doc, bin_buf, attrs["POSITION"])
            wpos = (W[:3, :3] @ pos.T).T + W[:3, 3]
            if part == "body" or nl.endswith("_body"):
                body_verts.append(wpos)
            elif "wheel" in nl:
                pnode = None
                for pi, pn in enumerate(nodes):
                    if ni in pn.get("children", []):
                        pnode = pn
                        break
                camber = 0.0
                if pnode and "rotation" in pnode:
                    pm = node_local_mat(pnode)
                    camber = float(math.degrees(math.acos(np.clip(abs(pm[1, 1]), -1.0, 1.0))))
                wheel_boxes.append((name, wpos.min(0), wpos.max(0), camber))
                if meta.get("category") in ("bicycle", "ebike", "moto") and "indices" in prim:
                    tris = read_indices(doc, bin_buf, prim["indices"])
                    yc = 0.5 * (wpos[:, 1].min() + wpos[:, 1].max())
                    zc = 0.5 * (wpos[:, 2].min() + wpos[:, 2].max())
                    rad = 0.5 * max(wpos[:, 1].max() - wpos[:, 1].min(), wpos[:, 2].max() - wpos[:, 2].min())
                    if rad > 0.05 and len(tris) > 0:
                        g = np.zeros((64, 64), dtype=bool)
                        tv = wpos[tris]
                        for a, bb, c in ((1,0,0),(0,1,0),(0,0,1),(.33,.33,.34),(.6,.2,.2),(.2,.6,.2),(.2,.2,.6)):
                            pts_s = a * tv[:, 0] + bb * tv[:, 1] + c * tv[:, 2]
                            iy = np.clip(((pts_s[:, 1] - (yc - rad)) / (2 * rad) * 63).astype(int), 0, 63)
                            iz = np.clip(((pts_s[:, 2] - (zc - rad)) / (2 * rad) * 63).astype(int), 0, 63)
                            g[iy, iz] = True
                        yy, zz = np.mgrid[:64, :64]
                        rr = np.sqrt((yy - 31.5) ** 2 + (zz - 31.5) ** 2) / 31.5
                        wheel_disc_fills.append(float(g[(rr >= 0.22) & (rr <= 0.68)].mean()))
            elif "glass" in nl or "glass" in part:
                cmean = 0.5
                if "COLOR_0" in attrs:
                    col = read_accessor(doc, bin_buf, attrs["COLOR_0"])
                    cmean = float(col[:, :3].mean())
                if prim.get("material") is None and cmean > 0.85:
                    glass_chalk_nodes.append(name)

    bpts = np.vstack(body_verts) if body_verts else np.zeros((0, 3))
    x_bias_mm = abs(float(bpts[:, 0].min() + bpts[:, 0].max())) * 1000.0 if len(bpts) else 0.0
    sym_3d_mm = 0.0
    if len(bpts) > 20:
        sub = bpts[:: max(1, len(bpts) // 900)]
        mir = sub * np.array([-1.0, 1.0, 1.0])
        sym_3d_mm = p90_point_cloud_dist(sub, mir, max_pts=900) * 1000.0

    max_protrusion_mm = 0.0
    max_camber_deg = 0.0
    if len(bpts) > 20 and wheel_boxes:
        cat_v = meta.get("category")
        for _, wlo, whi, camber in wheel_boxes:
            max_camber_deg = max(max_camber_deg, camber)
            if cat_v in ("car", "bus", "truck"):
                wy0 = wlo[1] + 0.03
                # Heavy trucks have high dump/cargo beds above dual rear tires; include body/bed above axle
                wy1 = 99.0 if cat_v == "truck" else (whi[1] - 0.02)
                wz0, wz1 = wlo[2] - 0.08, whi[2] + 0.08
                near = bpts[(bpts[:, 1] >= wy0) & (bpts[:, 1] <= wy1) & (bpts[:, 2] >= wz0) & (bpts[:, 2] <= wz1)]
                if len(near) > 8:
                    if wlo[0] + whi[0] < 0:
                        prot = float(near[:, 0].min() - wlo[0]) * 1000.0
                    else:
                        prot = float(whi[0] - near[:, 0].max()) * 1000.0
                    max_protrusion_mm = max(max_protrusion_mm, prot)

    cells = extract_ref_cells(ref_path) if ref_path.exists() else {}
    v_metrics = {}
    for vname, _, _ in CELL_VIEWS:
        ip = inp_dir / f"{vname}.png"
        if vname in cells and ip.exists():
            inp_rgba = np.asarray(Image.open(ip).convert("RGBA"), dtype=np.uint8)
            v_metrics[vname] = compare_ai_view(vname, cells[vname][0], cells[vname][1], inp_rgba)

    ious = [m["iou"] for m in v_metrics.values()]
    iou_mean = float(np.mean(ious)) if ious else 0.0
    iou_min = float(np.min(ious)) if ious else 0.0
    chroma_mean = float(np.mean([m["chroma_err"] for m in v_metrics.values()])) if v_metrics else 0.0
    has_cabin_glass = meta.get("category") in ("car", "bus", "truck")
    glass_white = float(max([m["white_glass_excess"] for m in v_metrics.values()] or [0.0])) if has_cabin_glass else 0.0
    halo_max = float(max([m["wheel_halo_ratio"] for m in v_metrics.values()] or [0.0]))
    disc_fill = max(wheel_disc_fills) if wheel_disc_fills else 0.0

    # 2D L/R mirror symmetry (LEFT vs hflip(RIGHT), FRONT self-flip)
    lr_sym_2d = 1.0
    if "left" in v_metrics and "right" in v_metrics:
        lm = v_metrics["left"]["ref_mask"]
        rm = np.fliplr(v_metrics["right"]["ref_mask"])
        lr_sym_2d = float((lm & rm).sum() / max(1, (lm | rm).sum()))
    if "front" in v_metrics:
        fm = v_metrics["front"]["ref_mask"]
        fsym = float((fm & np.fliplr(fm)).sum() / max(1, (fm | np.fliplr(fm)).sum()))
        lr_sym_2d = min(lr_sym_2d, fsym)

    issues = []
    if glass_white > 0.14 or glass_chalk_nodes:
        issues.append(f"chalk_glass({glass_white:.0%},nodes={len(glass_chalk_nodes)})")
    if iou_mean < 0.72 or iou_min < 0.56:
        issues.append(f"low_iou(avg={iou_mean:.2f},min={iou_min:.2f})")
    if chroma_mean > 0.15:
        issues.append(f"chroma_err({chroma_mean:.2f})")
    if disc_fill > 0.52 and meta.get("category") in ("bicycle", "ebike", "moto"):
        issues.append(f"solid_wheel_disc({disc_fill:.0%})")
    if halo_max > 0.065:
        issues.append(f"wheel_halo({halo_max:.0%})")
    if max_protrusion_mm > 38.0 or max_camber_deg > 1.5:
        issues.append(f"wheel_x({max_protrusion_mm:.0f}mm,cam={max_camber_deg:.1f}d)")
    if lr_sym_2d < 0.78 or x_bias_mm > 32.0:
        issues.append(f"asym(2d={lr_sym_2d:.2f},xb={x_bias_mm:.0f}mm)")

    severity = 0
    if glass_white > 0.22 or len(glass_chalk_nodes) > 0 or disc_fill > 0.56 or iou_min < 0.48 or max_protrusion_mm > 65:
        severity = 2  # P0
    elif issues:
        severity = 1  # P1

    return {
        "id": vid,
        "category": meta.get("category"),
        "pack": meta.get("pack"),
        "severity": "P0" if severity == 2 else ("P1" if severity == 1 else "OK"),
        "iou_mean": round(iou_mean, 4),
        "iou_min": round(iou_min, 4),
        "per_view_iou": {k: v["iou"] for k, v in v_metrics.items()},
        "chroma_err": round(chroma_mean, 4),
        "glass_white_ratio": round(glass_white, 4),
        "glass_chalk_nodes": len(glass_chalk_nodes),
        "wheel_halo_ratio": round(halo_max, 4),
        "solid_wheel_disc": round(disc_fill, 4),
        "wheel_x_protrusion_mm": round(max_protrusion_mm, 1),
        "wheel_camber_deg": round(max_camber_deg, 2),
        "lr_sym_2d": round(lr_sym_2d, 4),
        "body_x_bias_mm": round(x_bias_mm, 1),
        "body_sym_3d_p90_mm": round(sym_3d_mm, 1),
        "issues": issues,
    }


# ---------------------------------------------------------------------------
# Audit 2: 417 Tier-2 Vehicles
# ---------------------------------------------------------------------------

def audit_tier2_vehicle(args: tuple[str, dict[str, Any]]) -> dict[str, Any]:
    """Audit one Tier-2 procedural vehicle GLB for bounds, wheels, tint, and islands."""
    vid, meta = args
    glb_path = VEH_DIR / meta["file"]
    doc, bin_buf = parse_glb(glb_path)
    nodes = doc.get("nodes", [])
    wmats = compute_world_mats(nodes)

    all_verts = []
    body_verts = []
    wheels = []
    tint_bad = []
    floating_islands = []
    child_to_parent = {c: i for i, n in enumerate(nodes) for c in n.get("children", [])}
    root_children = set()
    for sc in doc.get("scenes", [{}]):
        for ri in sc.get("nodes", []):
            root_children.add(ri)

    # First gather major body points for inter-part gap verification
    node_mesh_pts: list[tuple[str, dict[str, Any], np.ndarray, np.ndarray]] = []
    for ni, node in enumerate(nodes):
        if "mesh" not in node:
            continue
        name = node.get("name", "")
        ex = node.get("extras") or {}
        W = wmats[ni]
        mesh = doc["meshes"][node["mesh"]]
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                continue
            pos = read_accessor(doc, bin_buf, attrs["POSITION"])
            wpos = (W[:3, :3] @ pos.T).T + W[:3, 3]
            tris = read_indices(doc, bin_buf, prim["indices"]) if "indices" in prim else np.zeros((0, 3), dtype=np.int32)
            all_verts.append(wpos)

            # Check tint attribute validity
            tint_slots = ex.get("tint")
            if "COLOR_0" not in attrs:
                tint_bad.append(f"{name}:no_COLOR_0")
            else:
                col = read_accessor(doc, bin_buf, attrs["COLOR_0"])
                if not np.isfinite(col).all():
                    tint_bad.append(f"{name}:nan_COLOR_0")
                elif tint_slots:
                    # Expected alpha encodes tint slot >= 1/4 in Tier-2
                    if float(col[:, 3].max()) < 0.05:
                        tint_bad.append(f"{name}:zero_alpha_for_tint")

            nl = name.lower()
            if "wheel" in nl:
                pnode = nodes[child_to_parent[ni]] if ni in child_to_parent else {}
                r_nom = float((pnode.get("extras") or {}).get("r") or ((wpos[:, 1].max() - wpos[:, 1].min()) * 0.5))
                wheels.append((name, wpos, r_nom))
            elif ex.get("part") == "body" or nl.endswith("_body"):
                body_verts.append(wpos)
            node_mesh_pts.append((name, ex, wpos, tris))

    if not all_verts:
        return {"id": vid, "category": meta.get("category"), "severity": "P0", "issues": ["empty_glb"]}

    all_p = np.vstack(all_verts)
    bmin = all_p.min(axis=0)
    bmax = all_p.max(axis=0)
    act = [float(bmax[0] - bmin[0]), float(bmax[1] - bmin[1]), float(bmax[2] - bmin[2])]  # sx, sy, sz
    exp_L, exp_W, exp_H = [float(x) for x in meta["dims_m"]]
    dim_err_pct = max(
        abs(act[2] - exp_L) / max(0.05, exp_L),
        abs(act[0] - exp_W) / max(0.05, exp_W),
        abs(act[1] - exp_H) / max(0.05, exp_H),
    ) * 100.0
    min_y_mm = float(bmin[1]) * 1000.0

    # Wheel grounding & body-fender overlap (cars/buses/trucks tire tread band vs bicycle fork hubs)
    cat = meta.get("category", "")
    wheel_ymin_mm = max((abs(float(wp[:, 1].min())) * 1000.0 for _, wp, _ in wheels), default=0.0)
    bpts = np.vstack(body_verts) if body_verts else np.zeros((0, 3))
    wheel_overlap_verts = 0
    if len(bpts) > 0 and wheels and cat in ("car", "bus", "truck", "trike"):
        for _, wp, _ in wheels:
            wx0, wy0, wz0 = wp.min(axis=0)
            wx1, wy1, wz1 = wp.max(axis=0)
            yc = 0.5 * (wy0 + wy1)
            zc = 0.5 * (wz0 + wz1)
            rad = 0.5 * max(wy1 - wy0, wz1 - wz0)
            in_x = (bpts[:, 0] >= wx0 + 0.015) & (bpts[:, 0] <= wx1 - 0.015)
            d_yz = np.sqrt((bpts[:, 1] - yc) ** 2 + (bpts[:, 2] - zc) ** 2)
            in_tread = (d_yz >= rad * 0.40) & (d_yz <= rad * 0.90)
            wheel_overlap_verts += int((in_x & in_tread).sum())

    # Disconnected floating island check against ALL non-wheel meshes (body, steer, glass, interior, doors, trunks)
    non_wheel = [m for m in node_mesh_pts if "wheel" not in m[0].lower() and len(m[2]) > 0 and len(m[3]) > 0]
    if non_wheel:
        offsets = []
        cur_off = 0
        for _, _, wp, _ in non_wheel:
            offsets.append(cur_off)
            cur_off += len(wp)
        pool_v = np.vstack([m[2] for m in non_wheel])
        pool_t = np.vstack([m[3] + off for m, off in zip(non_wheel, offsets)])
        for (name, ex, wpos, tris), off in zip(non_wheel, offsets):
            nl = name.lower()
            if not (nl.endswith("_body") or nl.endswith("_steer_mesh") or ex.get("part") in ("body", "steer")):
                continue
            if len(wpos) < 30:
                continue
            comps = connected_components_spatial(wpos, tris, cell_m=0.0025)
            if len(comps) <= 1:
                continue
            for ci, comp in enumerate(comps[1:], start=1):
                if len(comp) < 4:
                    continue
                c_pts = wpos[comp]
                mask_other = np.ones(len(pool_v), dtype=bool)
                mask_other[comp + off] = False
                other_pts = pool_v[mask_other]
                if len(other_pts) == 0:
                    continue
                vgap_m, _ = min_dist_aabb(c_pts, other_pts, pad=0.14)
                if vgap_m <= 0.018:
                    continue
                g_comp = np.zeros(len(pool_v), dtype=bool)
                g_comp[comp + off] = True
                other_tris = pool_t[~g_comp[pool_t[:, 0]]]
                # First check if any edge of this sub-part pierces/intersects another mesh face (0mm physical junction)
                remap = np.full(len(wpos), -1, dtype=np.int32)
                remap[comp] = np.arange(len(comp), dtype=np.int32)
                comp_tris = tris[g_comp[tris[:, 0] + off]]
                if len(comp_tris) > 0 and edges_intersect_tris(c_pts, remap[comp_tris], pool_v, other_tris):
                    continue
                tri_gap_mm, _ = p2tris_min_aabb(c_pts, pool_v, other_tris, pad=0.12)
                if tri_gap_mm > 18.0:
                    floating_islands.append((name, ci, len(comp), round(tri_gap_mm, 1)))

    tol_pct = 24.0 if cat in ("bicycle", "ebike", "moto") else 16.0
    issues = []
    if dim_err_pct > tol_pct:
        issues.append(f"dims_err({dim_err_pct:.1f}%)")
    if abs(min_y_mm) > 15.0:
        issues.append(f"min_y({min_y_mm:.0f}mm)")
    if wheel_ymin_mm > 18.0:
        issues.append(f"wheel_y({wheel_ymin_mm:.0f}mm)")
    if wheel_overlap_verts > 60:
        issues.append(f"wheel_overlap({wheel_overlap_verts}v)")
    if tint_bad:
        issues.append(f"tint({','.join(tint_bad[:2])})")
    if floating_islands:
        worst_gap = max(x[3] for x in floating_islands)
        issues.append(f"islands(n={len(floating_islands)},gap={worst_gap:.0f}mm)")

    sev = "P1" if issues else "OK"
    if (len(floating_islands) >= 1 and max(x[3] for x in floating_islands) > 35.0) or wheel_overlap_verts > 220:
        sev = "P0"
    if abs(min_y_mm) > 30.0 or wheel_ymin_mm > 35.0:
        sev = "P0"

    return {
        "id": vid,
        "category": cat,
        "pack": meta.get("pack"),
        "severity": sev,
        "dim_err_pct": round(dim_err_pct, 1),
        "min_y_mm": round(min_y_mm, 1),
        "wheel_ymin_mm": round(wheel_ymin_mm, 1),
        "wheel_overlap_verts": wheel_overlap_verts,
        "tint_ok": len(tint_bad) == 0,
        "floating_islands": len(floating_islands),
        "island_max_gap_mm": max((x[3] for x in floating_islands), default=0.0),
        "issues": issues,
    }


# ---------------------------------------------------------------------------
# Audit 3: 64 NPCs
# ---------------------------------------------------------------------------

def _apply_rest_skin(doc: dict[str, Any], bin_buf: bytes) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Return (skinned_pos, tri_indices, color_0, fab, joints_0) for a character GLB."""
    nodes = doc["nodes"]
    wmats = compute_world_mats(nodes)
    mesh_node = next(n for n in nodes if "mesh" in n)
    mn_mat = node_local_mat(mesh_node)
    prim = doc["meshes"][mesh_node["mesh"]]["primitives"][0]
    attrs = prim["attributes"]

    pos = read_accessor(doc, bin_buf, attrs["POSITION"])
    p_mesh = (mn_mat[:3, :3] @ pos.T).T + mn_mat[:3, 3]
    tris = read_indices(doc, bin_buf, prim["indices"])
    col = read_accessor(doc, bin_buf, attrs["COLOR_0"])
    fab = read_accessor(doc, bin_buf, attrs["_FAB"]).astype(np.int32)
    jnt = read_accessor(doc, bin_buf, attrs["JOINTS_0"]).astype(np.int32)
    wgt = read_accessor(doc, bin_buf, attrs["WEIGHTS_0"])

    skin = doc["skins"][0]
    ibms = read_accessor(doc, bin_buf, skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    bmats = np.array([wmats[ji] @ ibms[k] for k, ji in enumerate(skin["joints"])], dtype=np.float64)

    w_pos = np.zeros((len(pos), 3), dtype=np.float64)
    for slot in range(4):
        ms = bmats[jnt[:, slot]]
        pt = np.einsum("nij,nj->ni", ms[:, :3, :3], p_mesh) + ms[:, :3, 3]
        w_pos += pt * wgt[:, slot : slot + 1]
    return w_pos, tris, col, fab, jnt


def _count_toe_gaps(xz_tris: np.ndarray) -> int:
    """Count separated X-spans in front toe zone (y < 0.026) from triangle footprints."""
    if len(xz_tris) < 4:
        return 0
    all_pts = xz_tris.reshape(-1, 2)
    z0, z1 = float(all_pts[:, 1].min()), float(all_pts[:, 1].max())
    x0, x1 = float(all_pts[:, 0].min()), float(all_pts[:, 0].max())
    if z1 - z0 < 0.08 or x1 - x0 < 0.04:
        return 0
    front_z0 = z0 + 0.72 * (z1 - z0)
    keep = xz_tris[:, :, 1].max(axis=1) >= front_z0
    tris_f = xz_tris[keep]
    if len(tris_f) == 0:
        return 0
    # Dense barycentric sampling over front triangles so solid closed soles have zero vertex holes
    samples = []
    for a in (0.0, 0.2, 0.4, 0.6, 0.8, 1.0):
        for b in (0.0, 0.2, 0.4, 0.6, 0.8, 1.0):
            if a + b <= 1.001:
                c = max(0.0, 1.0 - a - b)
                samples.append(a * tris_f[:, 0] + b * tris_f[:, 1] + c * tris_f[:, 2])
    pts = np.vstack(samples)
    pts = pts[pts[:, 1] >= front_z0]
    if len(pts) < 8:
        return 0
    w, h = 48, 24
    grid = np.zeros((h, w), dtype=bool)
    ix = np.clip(((pts[:, 0] - x0) / max(1e-4, x1 - x0) * (w - 1)).astype(int), 0, w - 1)
    iz = np.clip(((pts[:, 1] - front_z0) / max(1e-4, z1 - front_z0) * (h - 1)).astype(int), 0, h - 1)
    grid[iz, ix] = True
    max_runs = 0
    for row_idx in range(h // 3, h - 1):
        row = grid[row_idx]
        dil = row.copy()
        dil[1:] |= row[:-1]
        dil[:-1] |= row[1:]
        runs = int(((~dil[:-1]) & dil[1:]).sum()) + int(dil[0])
        max_runs = max(max_runs, runs)
    return max(0, max_runs - 1)


def audit_npc(args: tuple[str, dict[str, Any], dict[str, int]]) -> dict[str, Any]:
    """Audit one NPC GLB + 6-view studio sheet for footwear, clipping, sash, skullcap."""
    cid, cmeta, bone_idx = args
    glb_path = CHAR_DIR / f"people-{cid}.glb.gz"
    ref_path = REFS_6VIEW_DIR / "person" / f"{cid}.webp"
    note = str(cmeta.get("note", "")).lower()
    is_sandals = "sandal" in note or "dép" in note or "flip" in note or "bare" in note

    doc, bin_buf = parse_glb(glb_path)
    pos, tris, col, fab, jnt = _apply_rest_skin(doc, bin_buf)
    min_y_mm = float(pos[:, 1].min()) * 1000.0
    max_y = float(pos[:, 1].max())

    # Detect open sandals visually/geometrically via dorsal foot skin in y in [0.012, 0.048]
    dorsal_mask = (pos[:, 1] >= 0.010) & (pos[:, 1] <= 0.048)
    dorsal_skin_pct = 0.0
    if dorsal_mask.any():
        dc = col[dorsal_mask, :3]
        d_warm = (dc[:, 0] > 0.28) & (dc[:, 0] > dc[:, 1] * 1.07) & (dc[:, 1] > dc[:, 2] * 1.04)
        dorsal_skin_pct = float(d_warm.sum() / len(dc))
    is_sandals = is_sandals or dorsal_skin_pct > 0.12

    # 1. Footwear sole vs exposed barefoot toes (y < 0.035)
    low_mask = pos[:, 1] < 0.035
    toe_gaps = 0
    low_skin_ratio = 0.0
    if low_mask.any():
        low_pts = pos[low_mask]
        low_col = col[low_mask, :3]
        warm_skin = (
            (low_col[:, 0] > 0.30)
            & (low_col[:, 0] > low_col[:, 1] * 1.08)
            & (low_col[:, 1] > low_col[:, 2] * 1.05)
        )
        low_skin_ratio = float(warm_skin.sum() / len(low_pts))
        tv_low = pos[tris]
        low_t = (tv_low[:, :, 1].min(axis=1) < 0.026) & (tv_low[:, :, 1].max(axis=1) < 0.045)
        l_tris = tv_low[low_t & (tv_low[:, :, 0].mean(axis=1) >= 0.0)][:, :, [0, 2]]
        r_tris = tv_low[low_t & (tv_low[:, :, 0].mean(axis=1) < 0.0)][:, :, [0, 2]]
        toe_gaps = max(_count_toe_gaps(l_tris), _count_toe_gaps(r_tris))

    # 2. Floating garment / cross-sash & torso self-clipping (exclude arms, hair knots above chin, backpacks)
    arm_bones = {bone_idx[b] for b in ("upperarm_L", "forearm_L", "hand_L", "upperarm_R", "forearm_R", "hand_R") if b in bone_idx}
    comps = connected_components_spatial(pos, tris, cell_m=0.0022)
    max_float_mm = 0.0
    if len(comps) > 1:
        for ci, comp in enumerate(comps):
            if len(comp) >= 1200 or len(comp) < 25:
                continue
            if arm_bones and float(np.isin(jnt[comp, 0], list(arm_bones)).mean()) > 0.35:
                continue
            cpts = pos[comp]
            cy = float(cpts[:, 1].mean())
            cz = float(cpts[:, 2].mean())
            if cz < -0.095:
                continue
            # Exclude hair buns/headwear above neck/chin (max_y - 0.25)
            if 0.80 <= cy <= max_y - 0.25 and abs(float(cpts[:, 0].mean())) < 0.21:
                comp_mask = np.zeros(len(pos), dtype=bool)
                comp_mask[comp] = True
                # Measure against ALL other garment/body surfaces (incl. backpack/coat shells >=100 verts)
                other_tris = tris[~comp_mask[tris[:, 0]]]
                min_mm, p90_mm = p2tris_min_aabb(cpts, pos, other_tris, pad=0.14)
                if min_mm > 8.5:
                    max_float_mm = max(max_float_mm, p90_mm)

    # Rear belt/pants Z-bleed across open lab coats / long tunics (not tucked-shirt duty belts)
    has_coat = any(k in note for k in ("coat", "áo dài", "tunic", "robe", "áo choàng"))
    trunk_mask = (pos[:, 1] >= 0.74) & (pos[:, 1] <= 1.32) & (np.abs(pos[:, 0]) < 0.22)
    dark_rear_bleed = 0.0
    if has_coat and trunk_mask.any():
        rear_t = pos[trunk_mask & (pos[:, 2] < -0.02)]
        rear_c = col[trunk_mask & (pos[:, 2] < -0.02), :3]
        if len(rear_t) > 50:
            lum_r = 0.2126 * rear_c[:, 0] + 0.7152 * rear_c[:, 1] + 0.0722 * rear_c[:, 2]
            if float(np.percentile(lum_r, 85)) > 0.62:
                waist = (rear_t[:, 1] >= 0.80) & (rear_t[:, 1] <= 0.96)
                if waist.sum() > 20:
                    dark_rear_bleed = float((lum_r[waist] < 0.22).sum() / waist.sum())

    # 3. Skullcap / headwear fit on crown (y > max_y - 0.16, dark painted cranium vs sculpted hair)
    crown_mask = pos[:, 1] > (max_y - 0.16)
    skullcap_black_ratio = 0.0
    if crown_mask.any() and not cmeta.get("hat"):
        cc = col[crown_mask, :3]
        clum = 0.2126 * cc[:, 0] + 0.7152 * cc[:, 1] + 0.0722 * cc[:, 2]
        # Bare painted matte-black cap has ultra-low brightness (< 0.045)
        skullcap_black_ratio = float((clum < 0.045).sum() / len(clum))

    # 4. Inspect studio 6-view sheet BOTTOM exposed black soles
    bottom_toe_dark_pct = 0.0
    if ref_path.exists():
        cells = extract_ref_cells(ref_path)
        if "bottom" in cells:
            brgb, bfg = cells["bottom"]
            _, blum = _rgb_sat_lum(brgb)
            if bfg.sum() > 30:
                bottom_toe_dark_pct = float((bfg & (blum < 0.07)).sum() / bfg.sum())

    issues = []
    if not is_sandals and (
        low_skin_ratio > 0.05
        or bottom_toe_dark_pct > 0.05
        or (toe_gaps >= 2 and (bottom_toe_dark_pct > 0.01 or low_skin_ratio > 0.02))
    ):
        issues.append(f"shod_toes(gaps={toe_gaps},botBlk={bottom_toe_dark_pct:.0%},skin={low_skin_ratio:.0%})")
    if abs(min_y_mm) > 12.0:
        issues.append(f"min_y({min_y_mm:.1f}mm)")
    if max_float_mm > 12.0:
        issues.append(f"float_garment({max_float_mm:.1f}mm)")
    if dark_rear_bleed > 0.10:
        issues.append(f"rear_waist_bleed({dark_rear_bleed:.0%})")
    if not cmeta.get("hat") and skullcap_black_ratio > 0.05:
        issues.append(f"skullcap(3d={skullcap_black_ratio:.0%})")

    sev = "OK"
    if (not is_sandals and (low_skin_ratio > 0.08 or bottom_toe_dark_pct > 0.10)) or max_float_mm > 18.0:
        sev = "P0"
    elif issues:
        sev = "P1"

    return {
        "id": cid,
        "hat": cmeta.get("hat"),
        "hair": cmeta.get("hair"),
        "footwear": "sandals" if is_sandals else "shod",
        "severity": sev,
        "min_y_mm": round(min_y_mm, 1),
        "toe_gaps": toe_gaps,
        "low_skin_ratio": round(low_skin_ratio, 3),
        "bottom_dark_ratio": round(bottom_toe_dark_pct, 3),
        "max_float_garment_mm": round(max_float_mm, 1),
        "rear_waist_bleed": round(dark_rear_bleed, 3),
        "skullcap_black_3d": round(skullcap_black_ratio, 3),
        "issues": issues,
    }


# ---------------------------------------------------------------------------
# Contact sheet generation
# ---------------------------------------------------------------------------

def _load_font(px: int = 14) -> ImageFont.ImageFont:
    for p in (
        "/System/Library/Fonts/Menlo.ttc",
        "/System/Library/Fonts/SFNSMono.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
    ):
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, px)
            except Exception:
                pass
    return ImageFont.load_default()


def _sev_color(sev: str) -> tuple[int, int, int]:
    return {"P0": (220, 50, 50), "P1": (235, 160, 40), "OK": (46, 175, 90)}.get(sev, (140, 140, 140))


def build_ai_contact_sheets(ai_rows: list[dict[str, Any]], out_dir: Path) -> list[Path]:
    """Render 3 contact sheets (15 vehicles each) comparing AI inputs vs Studio 6-view."""
    font = _load_font(13)
    small = _load_font(11)
    sorted_rows = sorted(ai_rows, key=lambda r: ({"P0": 0, "P1": 1, "OK": 2}[r["severity"]], r["iou_mean"]))
    paths: list[Path] = []
    per_page = 15
    cols, rows_n = 3, 5
    tw, th = 560, 210
    for pg in range(math.ceil(len(sorted_rows) / per_page)):
        batch = sorted_rows[pg * per_page : (pg + 1) * per_page]
        canvas = Image.new("RGB", (cols * tw + 24, rows_n * th + 40), (22, 24, 30))
        draw = ImageDraw.Draw(canvas)
        draw.text((14, 10), f"Round 1 AI MV Fidelity Audit (Page {pg + 1}/3 — Input vs Studio FRONT+LEFT)", fill=(235, 240, 248), font=font)
        for idx, rec in enumerate(batch):
            vid = rec["id"]
            gx, gy = idx % cols, idx // cols
            x0, y0 = 12 + gx * tw, 36 + gy * th
            draw.rectangle([x0, y0, x0 + tw - 8, y0 + th - 8], outline=_sev_color(rec["severity"]), width=2, fill=(32, 36, 44))
            # Composite 4 small squares: Input FRONT, Studio FRONT, Input LEFT, Studio LEFT
            sx = x0 + 6
            sy = y0 + 46
            sq = 132
            ref_p = REFS_6VIEW_DIR / "vehicle" / f"{vid}.webp"
            inp_d = AI_INPUTS_DIR / vid
            thumbs = []
            if (inp_d / "front.png").exists():
                im = Image.open(inp_d / "front.png").convert("RGBA")
                bg = Image.new("RGBA", im.size, (116, 118, 120, 255))
                bg.paste(im, mask=im.split()[3])
                thumbs.append(bg.convert("RGB").resize((sq, sq), Image.Resampling.BILINEAR))
            else:
                thumbs.append(Image.new("RGB", (sq, sq), (60, 60, 60)))
            if ref_p.exists():
                rim = Image.open(ref_p).convert("RGB")
                thumbs.append(rim.crop((0, 0, 400, 362)).resize((sq, sq), Image.Resampling.BILINEAR))
            else:
                thumbs.append(Image.new("RGB", (sq, sq), (60, 60, 60)))
            if (inp_d / "left.png").exists():
                im = Image.open(inp_d / "left.png").convert("RGBA").transpose(Image.Transpose.FLIP_LEFT_RIGHT)
                bg = Image.new("RGBA", im.size, (116, 118, 120, 255))
                bg.paste(im, mask=im.split()[3])
                thumbs.append(bg.convert("RGB").resize((sq, sq), Image.Resampling.BILINEAR))
            else:
                thumbs.append(Image.new("RGB", (sq, sq), (60, 60, 60)))
            if ref_p.exists():
                rim = Image.open(ref_p).convert("RGB")
                thumbs.append(rim.crop((800, 0, 1200, 362)).resize((sq, sq), Image.Resampling.BILINEAR))
            else:
                thumbs.append(Image.new("RGB", (sq, sq), (60, 60, 60)))

            for ti, tim in enumerate(thumbs):
                canvas.paste(tim, (sx + ti * (sq + 3), sy))

            badge_c = _sev_color(rec["severity"])
            draw.rectangle([x0 + 6, y0 + 6, x0 + 38, y0 + 24], fill=badge_c)
            draw.text((x0 + 11, y0 + 8), rec["severity"], fill=(255, 255, 255), font=small)
            draw.text((x0 + 44, y0 + 7), f"{vid}  IoU={rec['iou_mean']:.2f} Chr={rec['chroma_err']:.2f}", fill=(240, 244, 250), font=font)
            sub = f"GWh={rec['glass_white_ratio']:.0%} Disc={rec['solid_wheel_disc']:.0%} Halo={rec['wheel_halo_ratio']:.0%} WhX={rec['wheel_x_protrusion_mm']:.0f}mm Sym={rec['lr_sym_2d']:.2f}"
            draw.text((x0 + 8, y0 + 27), sub[:72], fill=(185, 195, 210), font=small)
            if rec["issues"]:
                draw.text((x0 + 8, y0 + th - 25), " | ".join(rec["issues"])[:74], fill=(255, 180, 140), font=small)

        p = out_dir / f"cs_ai_mv_{pg + 1}.png"
        canvas.save(p)
        paths.append(p)
    return paths


def build_npc_contact_sheets(npc_rows: list[dict[str, Any]], out_dir: Path) -> list[Path]:
    """Render 2 contact sheets covering all 64 NPCs (FRONT + REAR + BOTTOM crops)."""
    font = _load_font(12)
    small = _load_font(10)
    sorted_rows = sorted(
        npc_rows,
        key=lambda r: ({"P0": 0, "P1": 1, "OK": 2}[r["severity"]], -r["max_float_garment_mm"], -r["toe_gaps"]),
    )
    paths: list[Path] = []
    per_page = 32
    cols, rows_n = 4, 8
    tw, th = 390, 175
    for pg in range(math.ceil(len(sorted_rows) / per_page)):
        batch = sorted_rows[pg * per_page : (pg + 1) * per_page]
        canvas = Image.new("RGB", (cols * tw + 20, rows_n * th + 38), (22, 24, 30))
        draw = ImageDraw.Draw(canvas)
        draw.text((12, 9), f"Round 1 NPC 6-View Fidelity Audit (Page {pg + 1}/2 — FRONT / REAR / BOTTOM)", fill=(235, 240, 248), font=font)
        for idx, rec in enumerate(batch):
            cid = rec["id"]
            gx, gy = idx % cols, idx // cols
            x0, y0 = 10 + gx * tw, 34 + gy * th
            draw.rectangle([x0, y0, x0 + tw - 6, y0 + th - 6], outline=_sev_color(rec["severity"]), width=2, fill=(32, 36, 44))
            ref_p = REFS_6VIEW_DIR / "person" / f"{cid}.webp"
            sq = 118
            if ref_p.exists():
                rim = Image.open(ref_p).convert("RGB")
                crops = [
                    rim.crop((0, 0, 400, 362)),       # FRONT
                    rim.crop((400, 0, 800, 362)),     # REAR
                    rim.crop((800, 400, 1200, 762)),  # BOTTOM
                ]
                for ci, cim in enumerate(crops):
                    canvas.paste(cim.resize((sq, sq), Image.Resampling.BILINEAR), (x0 + 6 + ci * (sq + 4), y0 + 36))
            badge_c = _sev_color(rec["severity"])
            draw.rectangle([x0 + 6, y0 + 5, x0 + 34, y0 + 20], fill=badge_c)
            draw.text((x0 + 10, y0 + 6), rec["severity"], fill=(255, 255, 255), font=small)
            draw.text((x0 + 38, y0 + 5), f"{cid} ({rec['footwear']})", fill=(240, 244, 250), font=font)
            draw.text((x0 + 6, y0 + 21), f"Toes={rec['toe_gaps']} Flt={rec['max_float_garment_mm']:.0f}mm Bld={rec['rear_waist_bleed']:.0%} Cap={rec['skullcap_black_3d']:.0%}", fill=(185, 195, 210), font=small)
            if rec["issues"]:
                draw.text((x0 + 6, y0 + th - 19), " ".join(rec["issues"])[:58], fill=(255, 180, 140), font=small)

        p = out_dir / f"cs_npc_{pg + 1}.png"
        canvas.save(p)
        paths.append(p)
    return paths


def build_tier2_contact_sheet(t2_rows: list[dict[str, Any]], out_dir: Path) -> Path:
    """Render a 24-tile representative Tier-2 contact sheet (worst issues + key packs)."""
    font = _load_font(12)
    small = _load_font(10)
    must_ids = [
        "moto_mobylette_av89", "car_la_dalat", "bus_vinfast_eb12", "bike_peugeot_tho",
        "bike_thong_nhat_ld", "trike_xichlo_may", "car_vinfast_fadil", "truck_howo_a7",
    ]
    by_id = {r["id"]: r for r in t2_rows}
    chosen = [by_id[i] for i in must_ids if i in by_id]
    worst = sorted(t2_rows, key=lambda r: ({"P0": 0, "P1": 1, "OK": 2}[r["severity"]], -r["floating_islands"], -r["wheel_overlap_verts"], -r["dim_err_pct"]))
    for r in worst:
        if len(chosen) >= 24:
            break
        if r["id"] not in {c["id"] for c in chosen}:
            chosen.append(r)

    cols, rows_n = 4, 6
    tw, th = 390, 215
    canvas = Image.new("RGB", (cols * tw + 20, rows_n * th + 38), (22, 24, 30))
    draw = ImageDraw.Draw(canvas)
    draw.text((12, 9), "Round 1 Tier-2 Vehicles Sample (FRONT + LEFT studio refs + geometry checks)", fill=(235, 240, 248), font=font)
    for idx, rec in enumerate(chosen[:24]):
        vid = rec["id"]
        gx, gy = idx % cols, idx // cols
        x0, y0 = 10 + gx * tw, 34 + gy * th
        draw.rectangle([x0, y0, x0 + tw - 6, y0 + th - 6], outline=_sev_color(rec["severity"]), width=2, fill=(32, 36, 44))
        ref_p = REFS_6VIEW_DIR / "vehicle" / f"{vid}.webp"
        if ref_p.exists():
            rim = Image.open(ref_p).convert("RGB")
            canvas.paste(rim.crop((0, 0, 400, 362)).resize((180, 152), Image.Resampling.BILINEAR), (x0 + 6, y0 + 38))
            canvas.paste(rim.crop((800, 0, 1200, 362)).resize((180, 152), Image.Resampling.BILINEAR), (x0 + 194, y0 + 38))
        badge_c = _sev_color(rec["severity"])
        draw.rectangle([x0 + 6, y0 + 5, x0 + 34, y0 + 20], fill=badge_c)
        draw.text((x0 + 10, y0 + 6), rec["severity"], fill=(255, 255, 255), font=small)
        draw.text((x0 + 38, y0 + 5), f"{vid}", fill=(240, 244, 250), font=font)
        draw.text((x0 + 6, y0 + 22), f"Dim={rec['dim_err_pct']:.0f}% WhY={rec['wheel_ymin_mm']:.0f}mm Ovl={rec['wheel_overlap_verts']}v Isl={rec['floating_islands']}", fill=(185, 195, 210), font=small)
        if rec["issues"]:
            draw.text((x0 + 6, y0 + th - 20), " ".join(rec["issues"])[:58], fill=(255, 180, 140), font=small)
    p = out_dir / "cs_tier2_sample.png"
    canvas.save(p)
    return p


def build_tier2_pack_sheets(
    t2_rows: list[dict[str, Any]], pack_order: list[str], out_dir: Path
) -> list[Path]:
    """Render grouped pack-by-pack contact sheets covering all 20 vehicle packs (4 packs/page)."""
    font = _load_font(12)
    small = _load_font(10)
    by_pack: dict[str, list[dict[str, Any]]] = {pk: [] for pk in pack_order}
    for row in t2_rows:
        by_pack.setdefault(row.get("pack", ""), []).append(row)

    paths: list[Path] = []
    packs_per_page = 4
    cols_per_pack = 5
    tw, th = 312, 185
    header_h = 26
    row_h = header_h + th + 6

    for pg in range(math.ceil(len(pack_order) / packs_per_page)):
        batch_packs = pack_order[pg * packs_per_page : (pg + 1) * packs_per_page]
        canvas = Image.new("RGB", (cols_per_pack * tw + 20, len(batch_packs) * row_h + 40), (20, 22, 28))
        draw = ImageDraw.Draw(canvas)
        draw.text(
            (12, 9),
            f"Tier-2 Pack-by-Pack 6-View Fidelity (Page {pg + 1}/{math.ceil(len(pack_order) / packs_per_page)} — Packs {pg * packs_per_page + 1}..{pg * packs_per_page + len(batch_packs)})",
            fill=(235, 240, 248),
            font=font,
        )
        for p_idx, pk in enumerate(batch_packs):
            y_base = 34 + p_idx * row_h
            rows = by_pack.get(pk, [])
            ok_n = sum(1 for r in rows if r["severity"] == "OK")
            p0_n = sum(1 for r in rows if r["severity"] == "P0")
            p1_n = sum(1 for r in rows if r["severity"] == "P1")
            draw.rectangle([10, y_base, cols_per_pack * tw + 10, y_base + header_h - 3], fill=(38, 43, 54))
            draw.text(
                (16, y_base + 5),
                f"{pk}  ({len(rows)} Tier-2: OK={ok_n}, P1={p1_n}, P0={p0_n})",
                fill=(220, 232, 248),
                font=font,
            )
            ranked = sorted(
                rows,
                key=lambda r: (
                    {"P0": 0, "P1": 1, "OK": 2}[r["severity"]],
                    -r["wheel_overlap_verts"],
                    -r["island_max_gap_mm"],
                    -r["floating_islands"],
                ),
            )
            # Pick worst outliers + at least 1 clean sample when pack has both
            picks = ranked[: cols_per_pack - 1]
            if ranked and len(ranked) >= cols_per_pack:
                tail = ranked[-1]
                picks.append(tail if tail not in picks else ranked[cols_per_pack - 1])
            elif len(ranked) >= cols_per_pack:
                picks = ranked[:cols_per_pack]
            for c_idx, rec in enumerate(picks[:cols_per_pack]):
                vid = rec["id"]
                x0 = 10 + c_idx * tw
                y0 = y_base + header_h
                draw.rectangle([x0, y0, x0 + tw - 6, y0 + th - 4], outline=_sev_color(rec["severity"]), width=2, fill=(30, 34, 42))
                ref_p = REFS_6VIEW_DIR / "vehicle" / f"{vid}.webp"
                if ref_p.exists():
                    rim = Image.open(ref_p).convert("RGB")
                    canvas.paste(rim.crop((0, 0, 400, 362)).resize((144, 124), Image.Resampling.BILINEAR), (x0 + 6, y0 + 36))
                    canvas.paste(rim.crop((800, 0, 1200, 362)).resize((144, 124), Image.Resampling.BILINEAR), (x0 + 156, y0 + 36))
                badge_c = _sev_color(rec["severity"])
                draw.rectangle([x0 + 6, y0 + 5, x0 + 32, y0 + 19], fill=badge_c)
                draw.text((x0 + 9, y0 + 6), rec["severity"], fill=(255, 255, 255), font=small)
                draw.text((x0 + 36, y0 + 5), f"{vid[:24]}", fill=(240, 244, 250), font=small)
                draw.text((x0 + 6, y0 + 21), f"Dim={rec['dim_err_pct']:.0f}% Ovl={rec['wheel_overlap_verts']}v Isl={rec['floating_islands']}({rec['island_max_gap_mm']:.0f}mm)", fill=(185, 195, 210), font=small)
                if rec["issues"]:
                    draw.text((x0 + 6, y0 + th - 19), " ".join(rec["issues"])[:44], fill=(255, 180, 140), font=small)

        out_p = out_dir / f"cs_tier2_packs_{pg + 1}.png"
        canvas.save(out_p)
        paths.append(out_p)
    return paths


# ---------------------------------------------------------------------------
# Entrypoint & ledger
# ---------------------------------------------------------------------------

def main() -> int:
    ap = argparse.ArgumentParser(description="Audit 6-view fidelity across 462 vehicles + 64 NPCs.")
    ap.add_argument("--out-dir", type=Path, required=True, help="Output directory for JSON/MD ledger and contact sheets")
    ap.add_argument("--workers", type=int, default=min(10, os.cpu_count() or 8))
    ap.add_argument("--only", choices=("all", "ai", "t2", "tier2", "npc"), default="all")
    ap.add_argument("--no-sheets", action="store_true")
    args = ap.parse_args()
    if args.only == "tier2":
        args.only = "t2"

    args.out_dir.mkdir(parents=True, exist_ok=True)
    vm_full = json.loads(VEH_MANIFEST.read_text())
    vm = vm_full["vehicles"]
    pack_order = vm_full.get("pack_order", sorted({m.get("pack", "") for m in vm.values()}))
    cm = json.loads(CHAR_MANIFEST.read_text())
    chars = cm["characters"]
    bone_idx = {b: i for i, b in enumerate(cm["bones"])}

    ai_items = [(vid, m) for vid, m in sorted(vm.items()) if m.get("tier") == "ai_mv"]
    t2_items = [(vid, m) for vid, m in sorted(vm.items()) if m.get("tier") != "ai_mv"]
    npc_items = [(cid, m, bone_idx) for cid, m in sorted(chars.items())]

    ai_rows, t2_rows, npc_rows = [], [], []
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        if args.only in ("all", "ai"):
            ai_rows = list(pool.map(audit_ai_vehicle, ai_items))
        if args.only in ("all", "t2"):
            t2_rows = list(pool.map(audit_tier2_vehicle, t2_items))
        if args.only in ("all", "npc"):
            npc_rows = list(pool.map(audit_npc, npc_items))

    sheets: list[str] = []
    if not args.no_sheets:
        if ai_rows:
            sheets.extend(str(p) for p in build_ai_contact_sheets(ai_rows, args.out_dir))
        if npc_rows:
            sheets.extend(str(p) for p in build_npc_contact_sheets(npc_rows, args.out_dir))
        if t2_rows:
            sheets.append(str(build_tier2_contact_sheet(t2_rows, args.out_dir)))
            sheets.extend(str(p) for p in build_tier2_pack_sheets(t2_rows, pack_order, args.out_dir))

    def _counts(rows: list[dict[str, Any]]) -> dict[str, int]:
        return {
            "total": len(rows),
            "P0": sum(1 for r in rows if r["severity"] == "P0"),
            "P1": sum(1 for r in rows if r["severity"] == "P1"),
            "OK": sum(1 for r in rows if r["severity"] == "OK"),
        }

    ledger = {
        "summary": {
            "ai_mv": _counts(ai_rows),
            "tier2": _counts(t2_rows),
            "npc": _counts(npc_rows),
            "sheets": sheets,
        },
        "ai_mv": sorted(ai_rows, key=lambda r: ({"P0": 0, "P1": 1, "OK": 2}[r["severity"]], r["iou_mean"])),
        "tier2_issues": [r for r in sorted(t2_rows, key=lambda r: ({"P0": 0, "P1": 1, "OK": 2}[r["severity"]], -r["floating_islands"], -r["wheel_overlap_verts"])) if r["issues"]],
        "tier2_all": t2_rows,
        "npc": sorted(npc_rows, key=lambda r: ({"P0": 0, "P1": 1, "OK": 2}[r["severity"]], -r["max_float_garment_mm"], -r["toe_gaps"])),
    }

    json_path = args.out_dir / "defect_ledger.json"
    json_path.write_text(json.dumps(ledger, indent=2, ensure_ascii=False))

    lines = [
        "# 6-View Fidelity Audit Ledger",
        "",
        f"- **AI MV (45)**: {ledger['summary']['ai_mv']}",
        f"- **Tier-2 (417)**: {ledger['summary']['tier2']}",
        f"- **NPCs (64)**: {ledger['summary']['npc']}",
        "",
        "## Worst AI MV Vehicles",
    ]
    for r in ledger["ai_mv"][:20]:
        lines.append(
            f"- [{r['severity']}] `{r['id']}`: IoU={r['iou_mean']:.2f} (min={r['iou_min']:.2f}), "
            f"Chroma={r['chroma_err']:.2f}, GlassWh={r['glass_white_ratio']:.0%}, Disc={r['solid_wheel_disc']:.0%}, "
            f"Halo={r['wheel_halo_ratio']:.0%}, WhX={r['wheel_x_protrusion_mm']:.0f}mm, Sym={r['lr_sym_2d']:.2f} -> {r['issues']}"
        )
    lines.extend(["", "## Worst NPCs"])
    for r in ledger["npc"][:25]:
        lines.append(
            f"- [{r['severity']}] `{r['id']}` ({r['footwear']}): Toes={r['toe_gaps']}, BotBlk={r['bottom_dark_ratio']:.0%}, "
            f"Float={r['max_float_garment_mm']:.1f}mm, Bleed={r['rear_waist_bleed']:.0%}, Cap={r['skullcap_black_3d']:.0%} -> {r['issues']}"
        )
    lines.extend(["", "## Tier-2 Issues"])
    for r in ledger["tier2_issues"][:30]:
        lines.append(
            f"- [{r['severity']}] `{r['id']}` ({r['category']}): Dim={r['dim_err_pct']:.1f}%, "
            f"MinY={r['min_y_mm']:.0f}mm, WhY={r['wheel_ymin_mm']:.0f}mm, Ovl={r['wheel_overlap_verts']}v, "
            f"Isl={r['floating_islands']} ({r['island_max_gap_mm']:.0f}mm) -> {r['issues']}"
        )

    md_path = args.out_dir / "defect_ledger.md"
    md_path.write_text("\n".join(lines) + "\n")
    print(json.dumps(ledger["summary"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
