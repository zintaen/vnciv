"""Depth-buffered 6-view 2K PBR orthographic projector, 6-panel UV packer, and AAA NPC PBR baker.

Works inside Blender (using NumPy + bpy.data.images + cwebp) as well as standard Python
(using Pillow if installed + NumPy). All paths passed in via arguments; zero hardcoded machine paths.
"""
from __future__ import annotations

import os
import shutil
import struct
import subprocess
import tempfile
import zlib
from pathlib import Path

import numpy as np

# View definitions in Three.js world space: +X = Left, +Y = Up, +Z = Forward.
VIEW_NAMES = ("front", "rear", "left", "right", "top", "bottom")
VIEW_DIRS = {
    "front": np.array([0.0, 0.0, 1.0], dtype=np.float32),
    "rear": np.array([0.0, 0.0, -1.0], dtype=np.float32),
    "left": np.array([1.0, 0.0, 0.0], dtype=np.float32),
    "right": np.array([-1.0, 0.0, 0.0], dtype=np.float32),
    "top": np.array([0.0, 1.0, 0.0], dtype=np.float32),
    "bottom": np.array([0.0, -1.0, 0.0], dtype=np.float32),
}


def _encode_png_bytes(arr_u8: np.ndarray) -> bytes:
    """Encode a top-down HxWx(3|4) uint8 numpy array to PNG bytes."""
    h, w, ch = arr_u8.shape
    if ch not in (3, 4):
        raise ValueError(f"Expected 3 or 4 channels, got {ch}")
    color_type = 2 if ch == 3 else 6
    raw_rows = b"".join(b"\x00" + arr_u8[y].tobytes() for y in range(h))

    def _chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, color_type, 0, 0, 0)
    idat = zlib.compress(raw_rows, level=4)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")


def encode_webp_bytes(arr_u8: np.ndarray, quality: int = 90, sharp_yuv: bool = True) -> bytes:
    """Encode top-down uint8 HxWx(3|4) image to WebP bytes via Pillow or cwebp."""
    try:
        from PIL import Image  # type: ignore
        import io

        mode = "RGBA" if arr_u8.shape[2] == 4 else "RGB"
        buf = io.BytesIO()
        Image.fromarray(arr_u8, mode=mode).save(buf, format="WEBP", quality=quality, method=4)
        return buf.getvalue()
    except ImportError:
        pass

    cwebp_bin = shutil.which("cwebp") or ("/opt/homebrew/bin/cwebp" if os.path.exists("/opt/homebrew/bin/cwebp") else None)
    if not cwebp_bin:
        raise RuntimeError("Neither Pillow nor cwebp is available to encode WebP textures")

    png_bytes = _encode_png_bytes(arr_u8)
    with tempfile.TemporaryDirectory(prefix="vnciv_webp_") as td:
        in_p = os.path.join(td, "in.png")
        out_p = os.path.join(td, "out.webp")
        with open(in_p, "wb") as f:
            f.write(png_bytes)
        cmd = [cwebp_bin, "-quiet", "-q", str(int(quality)), "-m", "4"]
        if sharp_yuv:
            cmd.append("-sharp_yuv")
        cmd.extend([in_p, "-o", out_p])
        subprocess.run(cmd, check=True)
        with open(out_p, "rb") as f:
            return f.read()


def save_debug_png(arr_u8: np.ndarray, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(_encode_png_bytes(arr_u8))


def load_rgba(path: Path) -> np.ndarray:
    """Load an image into a top-down float32 (H, W, 4) array in [0, 1] sRGB."""
    try:
        from PIL import Image  # type: ignore

        im = Image.open(path).convert("RGBA")
        return np.asarray(im, dtype=np.float32) / 255.0
    except ImportError:
        pass

    import bpy  # type: ignore

    img = bpy.data.images.load(str(path), check_existing=False)
    try:
        w, h = img.size[0], img.size[1]
        px = np.empty(h * w * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        return px.reshape(h, w, 4)[::-1].copy()
    finally:
        bpy.data.images.remove(img)


def _erode4(mask: np.ndarray, iters: int) -> np.ndarray:
    cur = mask.copy()
    for _ in range(iters):
        p = np.pad(cur, 1, mode="constant", constant_values=False)
        cur = p[1:-1, 1:-1] & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    return cur


def _dilate8(mask: np.ndarray, rgb: np.ndarray, iters: int) -> tuple[np.ndarray, np.ndarray]:
    h, w = mask.shape
    cur_mask = mask.copy()
    cur_rgb = np.where(cur_mask[:, :, None], rgb, 0.0).astype(np.float32)
    for _ in range(iters):
        pad_m = np.pad(cur_mask, 1, mode="constant", constant_values=False)
        pad_c = np.pad(cur_rgb, ((1, 1), (1, 1), (0, 0)), mode="constant", constant_values=0.0)
        cnt = np.zeros((h, w), dtype=np.float32)
        acc = np.zeros((h, w, 3), dtype=np.float32)
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                if dy == 1 and dx == 1:
                    continue
                nm = pad_m[dy : dy + h, dx : dx + w]
                cnt += nm
                acc += pad_c[dy : dy + h, dx : dx + w]
        fill = (~cur_mask) & (cnt > 0)
        if not np.any(fill):
            break
        cur_rgb[fill] = acc[fill] / cnt[fill, None]
        cur_mask[fill] = True
    return cur_rgb, cur_mask


def _prepare_view(
    rgba: np.ndarray,
    erode_px: int = 5,
    dilate_px: int = 28,
    strip_white_edge: bool = True,
) -> tuple[np.ndarray, np.ndarray, tuple[int, int, int, int]]:
    """Compute tight foreground bbox from solid opaque pixels, strip white halo fringe, and dilate outward."""
    h, w = rgba.shape[:2]
    a = rgba[:, :, 3]
    fg = a >= 0.90
    if not np.any(fg):
        fg = a >= 0.65
    if not np.any(fg):
        return rgba[:, :, :3].copy(), a.copy(), (0, 0, w - 1, h - 1)
    ys, xs = np.where(fg)
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())

    rgb = rgba[:, :, :3].copy()
    valid = a >= 0.92
    if np.sum(valid) < 64:
        valid = a >= 0.65

    if erode_px > 0:
        eroded = _erode4(valid, erode_px)
        if np.sum(eroded) >= 64:
            valid = eroded

    if strip_white_edge:
        deep = _erode4(valid, 4)
        rim = valid & (~deep)
        mx = rgb.max(axis=2)
        mn = rgb.min(axis=2)
        sat = (mx - mn) / np.maximum(mx, 1e-4)
        white_halo = rim & (mn > 0.72) & (sat < 0.14)
        valid = valid & (~white_halo)

    cur_rgb, cur_mask = _dilate8(valid, rgb, dilate_px)
    # Full confidence inside eroded interior + dilated pure body apron (never semi-transparent milky halo)
    soft_a = np.where(cur_mask, 1.0, 0.0).astype(np.float32)
    return cur_rgb, soft_a, (x0, y0, x1, y1)


def _bilinear_sample(img: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Sample top-down image [H, W, ...] at normalized u, v in [0, 1]."""
    h, w = img.shape[:2]
    fx = np.clip(u, 0.0, 1.0) * (w - 1)
    fy = np.clip(v, 0.0, 1.0) * (h - 1)
    x0 = np.floor(fx).astype(np.int32)
    y0 = np.floor(fy).astype(np.int32)
    x1 = np.minimum(x0 + 1, w - 1)
    y1 = np.minimum(y0 + 1, h - 1)
    tx = fx - x0
    ty = fy - y0
    if img.ndim == 2:
        return (
            img[y0, x0] * (1 - tx) * (1 - ty)
            + img[y0, x1] * tx * (1 - ty)
            + img[y1, x0] * (1 - tx) * ty
            + img[y1, x1] * tx * ty
        )
    tx = tx[..., None]
    ty = ty[..., None]
    return (
        img[y0, x0] * (1 - tx) * (1 - ty)
        + img[y0, x1] * tx * (1 - ty)
        + img[y1, x0] * (1 - tx) * ty
        + img[y1, x1] * tx * ty
    )


def _depth_sample_min(zbuf: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Sample nearest minimum depth across 2x2 depth buffer neighborhood without Inf*0 NaNs."""
    h, w = zbuf.shape
    fx = np.clip(u, 0.0, 1.0) * (w - 1)
    fy = np.clip(v, 0.0, 1.0) * (h - 1)
    x0 = np.floor(fx).astype(np.int32)
    y0 = np.floor(fy).astype(np.int32)
    x1 = np.minimum(x0 + 1, w - 1)
    y1 = np.minimum(y0 + 1, h - 1)
    return np.minimum(
        np.minimum(zbuf[y0, x0], zbuf[y0, x1]),
        np.minimum(zbuf[y1, x0], zbuf[y1, x1]),
    )


def _view_coords_and_depth(pts: np.ndarray, lo: np.ndarray, hi: np.ndarray, view: str):
    """Map Three.js world points (..., 3) -> (u [0..1], v [0..1] top-down, depth [m], view_normal [3])."""
    span = np.maximum(hi - lo, 1e-6)
    nx = (pts[..., 0] - lo[0]) / span[0]
    ny = (pts[..., 1] - lo[1]) / span[1]
    nz = (pts[..., 2] - lo[2]) / span[2]
    if view == "front":
        return nx, 1.0 - ny, hi[2] - pts[..., 2], VIEW_DIRS["front"]
    if view == "rear":
        return 1.0 - nx, 1.0 - ny, pts[..., 2] - lo[2], VIEW_DIRS["rear"]
    if view == "left":
        return 1.0 - nz, 1.0 - ny, hi[0] - pts[..., 0], VIEW_DIRS["left"]
    if view == "right":
        return nz, 1.0 - ny, pts[..., 0] - lo[0], VIEW_DIRS["right"]
    if view == "top":
        return 1.0 - nz, nx, hi[1] - pts[..., 1], VIEW_DIRS["top"]
    if view == "bottom":
        return 1.0 - nz, 1.0 - nx, pts[..., 1] - lo[1], VIEW_DIRS["bottom"]
    raise ValueError(view)


def _build_depth_buffers(
    verts: np.ndarray,
    tris: np.ndarray,
    lo: np.ndarray,
    hi: np.ndarray,
    d_res: int = 768,
) -> dict[str, np.ndarray]:
    """Rasterize orthographic Z-buffers for all 6 views so projected panels never bleed through walls."""
    v0 = verts[tris[:, 0]]
    v1 = verts[tris[:, 1]]
    v2 = verts[tris[:, 2]]
    face_n = np.cross(v1 - v0, v2 - v0)
    n_len = np.linalg.norm(face_n, axis=1, keepdims=True)
    face_n = face_n / np.maximum(n_len, 1e-12)

    out: dict[str, np.ndarray] = {}
    for view in VIEW_NAMES:
        u_all, v_all, d_all, vdir = _view_coords_and_depth(verts, lo, hi, view)
        facing = (face_n @ vdir) > -0.05
        sel = np.where(facing)[0]
        zbuf = np.full((d_res, d_res), 1e6, dtype=np.float32)

        px_x = u_all * (d_res - 1)
        px_y = v_all * (d_res - 1)
        tx = px_x[tris[sel]]
        ty = px_y[tris[sel]]
        td = d_all[tris[sel]]

        ix0 = np.maximum(0, np.floor(tx.min(axis=1)).astype(np.int32))
        ix1 = np.minimum(d_res - 1, np.ceil(tx.max(axis=1)).astype(np.int32))
        iy0 = np.maximum(0, np.floor(ty.min(axis=1)).astype(np.int32))
        iy1 = np.minimum(d_res - 1, np.ceil(ty.max(axis=1)).astype(np.int32))

        x0, x1, x2 = tx[:, 0], tx[:, 1], tx[:, 2]
        y0, y1, y2 = ty[:, 0], ty[:, 1], ty[:, 2]
        denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        valid_tri = np.abs(denom) > 1e-8

        for k in np.where(valid_tri)[0]:
            ax0, ax1 = int(ix0[k]), int(ix1[k])
            ay0, ay1 = int(iy0[k]), int(iy1[k])
            if ax1 < ax0 or ay1 < ay0:
                continue
            xs = np.arange(ax0, ax1 + 1, dtype=np.float32)[None, :]
            ys = np.arange(ay0, ay1 + 1, dtype=np.float32)[:, None]
            inv_d = 1.0 / denom[k]
            w0 = ((y1[k] - y2[k]) * (xs - x2[k]) + (x2[k] - x1[k]) * (ys - y2[k])) * inv_d
            w1 = ((y2[k] - y0[k]) * (xs - x2[k]) + (x0[k] - x2[k]) * (ys - y2[k])) * inv_d
            w2 = 1.0 - w0 - w1
            inside = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
            if not np.any(inside):
                continue
            d_patch = w0 * td[k, 0] + w1 * td[k, 1] + w2 * td[k, 2]
            sub = zbuf[ay0 : ay1 + 1, ax0 : ax1 + 1]
            upd = inside & (d_patch < sub)
            if np.any(upd):
                sub[upd] = d_patch[upd]
        out[view] = zbuf
    return out


# 7-slot non-overlapping 2D chart rects (u0, u1, v0, v1) in Blender bottom-up UV [0..1]
_VEHICLE_CHARTS = {
    "left": (0.015, 0.485, 0.680, 0.985),
    "right": (0.515, 0.985, 0.680, 0.985),
    "top": (0.015, 0.485, 0.350, 0.655),
    "bottom": (0.515, 0.985, 0.350, 0.655),
    "front": (0.015, 0.325, 0.015, 0.325),
    "rear": (0.345, 0.655, 0.015, 0.325),
    "crevice": (0.685, 0.985, 0.015, 0.325),
}


def assign_6panel_uvs(verts: np.ndarray, tris: np.ndarray, lo: np.ndarray | None = None, hi: np.ndarray | None = None):
    """Build smooth contiguous 6-panel + crevice UV charts per triangle corner (eliminates Smart-UV micro-confetti).

    Inputs:
      verts: (V, 3) float32 Three.js vertex positions
      tris:  (F, 3) int32 triangle indices into verts
    Returns:
      corner_uvs: (F, 3, 2) float32 Blender bottom-up UV coordinates in [0..1]
      zbufs: dict of depth buffers computed over the full mesh
    """
    verts = np.asarray(verts, dtype=np.float32)
    tris = np.asarray(tris, dtype=np.int32)
    if lo is None:
        lo = verts.min(axis=0)
    if hi is None:
        hi = verts.max(axis=0)

    zbufs = _build_depth_buffers(verts, tris, lo, hi, d_res=768)
    v0 = verts[tris[:, 0]]
    v1 = verts[tris[:, 1]]
    v2 = verts[tris[:, 2]]
    centroids = (v0 + v1 + v2) / 3.0
    face_n = np.cross(v1 - v0, v2 - v0)
    face_n /= np.maximum(np.linalg.norm(face_n, axis=1, keepdims=True), 1e-12)

    dir_mat = np.stack([VIEW_DIRS[vn] for vn in VIEW_NAMES], axis=0)  # (6, 3)
    dots = face_n @ dir_mat.T
    # Bias side/front/rear slightly over top/bottom on 45-degree fillets so emblems & grille edges stay ultra-sharp
    dots[:, 4] *= 0.92
    dots[:, 5] *= 0.90
    chart_idx = np.argmax(dots, axis=1).astype(np.int32)  # 0..5 = VIEW_NAMES

    # Edge-adjacency majority vote smoothing (2 passes) to keep contiguous panels without isolated 1-tri islands
    n_f = len(tris)
    edge_faces: dict[tuple[int, int], list[int]] = {}
    for fi, (a, b, c) in enumerate(tris.tolist()):
        for e0, e1 in ((a, b), (b, c), (c, a)):
            key = (e0, e1) if e0 < e1 else (e1, e0)
            edge_faces.setdefault(key, []).append(fi)
    nbrs: list[list[int]] = [[] for _ in range(n_f)]
    for flist in edge_faces.values():
        if len(flist) == 2:
            f0, f1 = flist
            nbrs[f0].append(f1)
            nbrs[f1].append(f0)

    for _ in range(2):
        nxt = chart_idx.copy()
        for fi in range(n_f):
            nb = nbrs[fi]
            if len(nb) < 2:
                continue
            cur_c = int(chart_idx[fi])
            counts = [0] * 6
            for nf in nb:
                counts[int(chart_idx[nf])] += 1
            best_c = int(np.argmax(counts))
            # Only flip if strict majority of neighbors disagree and face still has positive alignment
            if best_c != cur_c and counts[best_c] >= len(nb) and dots[fi, best_c] > 0.08:
                nxt[fi] = best_c
        chart_idx = nxt

    # Re-route deeply occluded faces into "crevice" chart (#6) so they never get bright panel bleed
    max_span = float(max(hi - lo))
    occ_tol = max(0.065, 0.025 * max_span)
    for ci, vn in enumerate(VIEW_NAMES):
        sel = chart_idx == ci
        if not np.any(sel):
            continue
        uc, vc, dc, _ = _view_coords_and_depth(centroids[sel], lo, hi, vn)
        z_ref = _depth_sample_min(zbufs[vn], uc, vc)
        occluded = (dc > z_ref + occ_tol) | (z_ref >= 1e5)
        sel_idx = np.where(sel)[0]
        chart_idx[sel_idx[occluded]] = 6

    # Project each triangle's 3 corners cleanly into its assigned UV chart rectangle
    corner_uvs = np.zeros((n_f, 3, 2), dtype=np.float32)
    tri_pts = verts[tris]  # (F, 3, 3)

    for ci, vn in enumerate((*VIEW_NAMES, "crevice")):
        sel = chart_idx == ci
        if not np.any(sel):
            continue
        u0, u1, v0_c, v1_c = _VEHICLE_CHARTS[vn]
        pts_c = tri_pts[sel]  # (K, 3, 3)
        proj_v = "left" if vn == "crevice" else vn
        uu, vv, _, _ = _view_coords_and_depth(pts_c, lo, hi, proj_v)
        # Note: uu, vv are [0..1] where vv=0 is image TOP; Blender UV v=1 is TOP!
        cu = u0 + np.clip(uu, 0.0, 1.0) * (u1 - u0)
        cv = v0_c + (1.0 - np.clip(vv, 0.0, 1.0)) * (v1_c - v0_c)
        corner_uvs[sel, :, 0] = cu
        corner_uvs[sel, :, 1] = cv

    return corner_uvs, zbufs


def _rasterize_uv_atlas(
    verts: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    tris: np.ndarray,
    res: int,
    part_tags: np.ndarray | None = None,
    vert_ao: np.ndarray | None = None,
    fallback_vcols: np.ndarray | None = None,
    fab_tags: np.ndarray | None = None,
):
    """Rasterize world P, N, (optional part tag, AO, fallback RGB & fabric id) into a top-down res x res UV atlas."""
    P = np.zeros((res, res, 3), dtype=np.float32)
    N = np.zeros((res, res, 3), dtype=np.float32)
    cov = np.zeros((res, res), dtype=bool)
    tags_out = np.zeros((res, res), dtype=np.uint8) if part_tags is not None else None
    fabs_out = np.zeros((res, res), dtype=np.uint8) if fab_tags is not None else None
    ao_out = np.ones((res, res), dtype=np.float32) if vert_ao is not None else None
    fb_out = np.zeros((res, res, 3), dtype=np.float32) if fallback_vcols is not None else None

    ux = uvs[:, 0] * (res - 1)
    uy = (1.0 - uvs[:, 1]) * (res - 1)

    t0, t1, t2 = tris[:, 0], tris[:, 1], tris[:, 2]
    x0, x1, x2 = ux[t0], ux[t1], ux[t2]
    y0, y1, y2 = uy[t0], uy[t1], uy[t2]

    ix0 = np.maximum(0, np.floor(np.minimum(np.minimum(x0, x1), x2)).astype(np.int32))
    ix1 = np.minimum(res - 1, np.ceil(np.maximum(np.maximum(x0, x1), x2)).astype(np.int32))
    iy0 = np.maximum(0, np.floor(np.minimum(np.minimum(y0, y1), y2)).astype(np.int32))
    iy1 = np.minimum(res - 1, np.ceil(np.maximum(np.maximum(y0, y1), y2)).astype(np.int32))

    denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
    valid = np.where(np.abs(denom) > 1e-7)[0]

    for k in valid:
        ax0, ax1 = int(ix0[k]), int(ix1[k])
        ay0, ay1 = int(iy0[k]), int(iy1[k])
        if ax1 < ax0 or ay1 < ay0:
            continue
        xs = np.arange(ax0, ax1 + 1, dtype=np.float32)[None, :]
        ys = np.arange(ay0, ay1 + 1, dtype=np.float32)[:, None]
        inv_d = 1.0 / denom[k]
        w0 = ((y1[k] - y2[k]) * (xs - x2[k]) + (x2[k] - x1[k]) * (ys - y2[k])) * inv_d
        w1 = ((y2[k] - y0[k]) * (xs - x2[k]) + (x0[k] - x2[k]) * (ys - y2[k])) * inv_d
        w2 = 1.0 - w0 - w1
        inside = (w0 >= -0.008) & (w1 >= -0.008) & (w2 >= -0.008)
        if not np.any(inside):
            continue

        ry, rx = np.where(inside)
        py = ay0 + ry
        px = ax0 + rx
        a = w0[ry, rx][:, None]
        b = w1[ry, rx][:, None]
        c = w2[ry, rx][:, None]

        i0, i1, i2 = int(t0[k]), int(t1[k]), int(t2[k])
        P[py, px] = a * verts[i0] + b * verts[i1] + c * verts[i2]
        nrm = a * normals[i0] + b * normals[i1] + c * normals[i2]
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-8)
        N[py, px] = nrm
        cov[py, px] = True
        if tags_out is not None:
            idx_max = np.argmax(np.stack([a[:, 0], b[:, 0], c[:, 0]], axis=1), axis=1)
            corners = np.array([part_tags[i0], part_tags[i1], part_tags[i2]], dtype=np.uint8)
            tags_out[py, px] = corners[idx_max]
            if fabs_out is not None:
                fcorners = np.array([fab_tags[i0], fab_tags[i1], fab_tags[i2]], dtype=np.uint8)
                fabs_out[py, px] = fcorners[idx_max]
        elif fabs_out is not None:
            idx_max = np.argmax(np.stack([a[:, 0], b[:, 0], c[:, 0]], axis=1), axis=1)
            fcorners = np.array([fab_tags[i0], fab_tags[i1], fab_tags[i2]], dtype=np.uint8)
            fabs_out[py, px] = fcorners[idx_max]
        if ao_out is not None:
            ao_out[py, px] = np.clip(a[:, 0] * vert_ao[i0] + b[:, 0] * vert_ao[i1] + c[:, 0] * vert_ao[i2], 0.35, 1.0)
        if fb_out is not None:
            fb_out[py, px] = np.clip(
                a * fallback_vcols[i0] + b * fallback_vcols[i1] + c * fallback_vcols[i2], 0.0, 1.0
            )
    if fab_tags is not None:
        return P, N, cov, tags_out, ao_out, fb_out, fabs_out
    return P, N, cov, tags_out, ao_out, fb_out


def _dilate_atlas(rgb: np.ndarray, cov: np.ndarray, iters: int = 12) -> np.ndarray:
    """Extend valid UV texels outward into gutter pixels so bilinear mipmaps have no seam halos."""
    h, w = cov.shape
    mask = cov.copy()
    out = np.where(mask[:, :, None], rgb, 0.0).astype(np.float32)
    for _ in range(iters):
        pm = np.pad(mask, 1, mode="constant", constant_values=False)
        pc = np.pad(out, ((1, 1), (1, 1), (0, 0)), mode="constant", constant_values=0.0)
        cnt = np.zeros((h, w), dtype=np.float32)
        acc = np.zeros((h, w, 3), dtype=np.float32)
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                if dy == 1 and dx == 1:
                    continue
                nm = pm[dy : dy + h, dx : dx + w]
                cnt += nm
                acc += pc[dy : dy + h, dx : dx + w]
        fill = (~mask) & (cnt > 0)
        if not np.any(fill):
            break
        out[fill] = acc[fill] / cnt[fill, None]
        mask[fill] = True
    return out


def _downsample_box2(arr: np.ndarray) -> np.ndarray:
    h, w = arr.shape[:2]
    if arr.ndim == 2:
        return arr.reshape(h // 2, 2, w // 2, 2).mean(axis=(1, 3))
    c = arr.shape[2]
    return arr.reshape(h // 2, 2, w // 2, 2, c).mean(axis=(1, 3))


def _normal_from_height(height: np.ndarray, strength: float = 1.0) -> np.ndarray:
    """Convert scalar heightfield (0..1) to standard tangent-space RGB uint8 normal map."""
    p = np.pad(height.astype(np.float32), 1, mode="edge")
    gx = (p[1:-1, 2:] + 0.5 * p[:-2, 2:] + 0.5 * p[2:, 2:]) - (
        p[1:-1, :-2] + 0.5 * p[:-2, :-2] + 0.5 * p[2:, :-2]
    )
    gy = (p[2:, 1:-1] + 0.5 * p[2:, :-2] + 0.5 * p[2:, 2:]) - (
        p[:-2, 1:-1] + 0.5 * p[:-2, :-2] + 0.5 * p[:-2, 2:]
    )
    nx = -gx * strength * 0.25
    ny = gy * strength * 0.25
    nz = np.ones_like(nx, dtype=np.float32)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm = np.stack([nx / ln * 0.5 + 0.5, ny / ln * 0.5 + 0.5, nz / ln * 0.5 + 0.5], axis=-1)
    return np.clip(nrm * 255.0 + 0.5, 0, 255).astype(np.uint8)


def _hex_to_rgb01(hx: str | None) -> np.ndarray | None:
    if not hx or not isinstance(hx, str) or len(hx) != 7 or not hx.startswith("#"):
        return None
    return np.array([int(hx[1:3], 16), int(hx[3:5], 16), int(hx[5:7], 16)], dtype=np.float32) / 255.0


def project_vehicle_6view(
    verts: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    tris: np.ndarray,
    views_dir: Path,
    zbufs: dict[str, np.ndarray] | None = None,
    albedo_size: int = 2048,
    map_size: int = 1024,
    body_hex: str | None = None,
    debug_dir: Path | None = None,
    proj_lo: np.ndarray | None = None,
    proj_hi: np.ndarray | None = None,
) -> dict[str, bytes]:
    """Project 6 eroded-clean orthographic PNG views onto a 6-panel vehicle UV atlas -> 2K Albedo + 1K ORM/Normal."""
    verts = np.asarray(verts, dtype=np.float32)
    normals = np.asarray(normals, dtype=np.float32)
    uvs = np.asarray(uvs, dtype=np.float32)
    tris = np.asarray(tris, dtype=np.int32)

    lo = np.asarray(proj_lo, dtype=np.float32) if proj_lo is not None else verts.min(axis=0)
    hi = np.asarray(proj_hi, dtype=np.float32) if proj_hi is not None else verts.max(axis=0)

    body_c = _hex_to_rgb01(body_hex)
    is_white_body = False
    b_lum = 0.0
    b_sat = 0.0
    if body_c is not None:
        b_lum = float(0.2126 * body_c[0] + 0.7152 * body_c[1] + 0.0722 * body_c[2])
        b_sat = float((body_c.max() - body_c.min()) / max(float(body_c.max()), 1e-4))
        is_white_body = b_lum > 0.72 and b_sat < 0.14

    views = {}
    for vn in VIEW_NAMES:
        vp = Path(views_dir) / f"{vn}.png"
        if vp.exists():
            views[vn] = _prepare_view(
                load_rgba(vp), erode_px=5, dilate_px=28, strip_white_edge=(not is_white_body)
            )

    if zbufs is None:
        zbufs = _build_depth_buffers(verts, tris, lo, hi, d_res=768)

    P, N, cov, _, _, _ = _rasterize_uv_atlas(verts, normals, uvs, tris, albedo_size)
    ys_cov, xs_cov = np.where(cov)
    pts = P[ys_cov, xs_cov]
    nrms = N[ys_cov, xs_cov]

    # Identify texels inside the dedicated crevice chart (right-bottom corner: u >= 0.67, v_blender <= 0.34 -> top-down py >= 0.66*res)
    is_crevice_uv = (xs_cov >= int(albedo_size * 0.67)) & (ys_cov >= int(albedo_size * 0.66))

    acc_rgb = np.zeros((len(ys_cov), 3), dtype=np.float32)
    acc_w = np.zeros(len(ys_cov), dtype=np.float32)
    max_span = float(max(hi - lo))
    depth_tol = max(0.06, 0.024 * max_span)

    for vn, (img_rgb, img_a, (x0, y0, x1, y1)) in views.items():
        ih, iw = img_rgb.shape[:2]
        u, v, depth, vdir = _view_coords_and_depth(pts, lo, hi, vn)
        su = (x0 + np.clip(u, 0.0, 1.0) * max(1, x1 - x0)) / max(1, iw - 1)
        sv = (y0 + np.clip(v, 0.0, 1.0) * max(1, y1 - y0)) / max(1, ih - 1)

        z_ref = _depth_sample_min(zbufs[vn], u, v)
        vis = (depth <= z_ref + depth_tol) & (z_ref < 1e5)

        ndot = nrms @ vdir
        facing = np.clip(ndot + 0.08, 0.0, 1.0) ** 4.0
        samp_a = _bilinear_sample(img_a, su, sv)
        view_bias = 0.58 if vn == "top" else (0.72 if vn == "bottom" else 1.0)
        w = np.where(vis & (~is_crevice_uv), facing * samp_a * view_bias, 0.0)

        samp_rgb = _bilinear_sample(img_rgb, su, sv)
        acc_rgb += samp_rgb * w[:, None]
        acc_w += w

    # Clean dark charcoal chassis color for occluded wheel arches, under-frame & crevice chart (zero AI brown/cyan blobs)
    crevice_c = np.array([0.085, 0.090, 0.100], dtype=np.float32)
    blend_alpha = np.clip(acc_w / 0.04, 0.0, 1.0)[:, None]
    ortho_rgb = acc_rgb / np.maximum(acc_w[:, None], 1e-6)
    final_pix = np.where(is_crevice_uv[:, None], crevice_c, blend_alpha * ortho_rgb + (1.0 - blend_alpha) * crevice_c)

    albedo_f = np.zeros((albedo_size, albedo_size, 3), dtype=np.float32)
    albedo_f[ys_cov, xs_cov] = np.clip(final_pix, 0.0, 1.0)
    albedo_f = _dilate_atlas(albedo_f, cov, iters=12)
    albedo_u8 = np.clip(albedo_f * 255.0 + 0.5, 0, 255).astype(np.uint8)

    if map_size == albedo_size // 2:
        alb_m = _downsample_box2(albedo_f)
        p_m = _downsample_box2(P)
        cov_m = cov.reshape(map_size, 2, map_size, 2).any(axis=(1, 3))
    else:
        alb_m = albedo_f
        p_m = P
        cov_m = cov

    mx = alb_m.max(axis=2)
    mn = alb_m.min(axis=2)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    lum = 0.2126 * alb_m[:, :, 0] + 0.7152 * alb_m[:, :, 1] + 0.0722 * alb_m[:, :, 2]

    h_span = max(float(hi[1] - lo[1]), 0.1)
    h_norm = np.clip((p_m[:, :, 1] - lo[1]) / h_span, 0.0, 1.0)
    ao = np.where(cov_m, np.clip(0.68 + 0.32 * np.sqrt(h_norm), 0.65, 1.0), 1.0)

    is_light_neutral_body = (body_c is not None) and (b_lum > 0.50) and (b_sat < 0.22)
    is_painted = (sat > 0.20) & (lum > 0.05)
    if body_c is not None:
        dist_b = np.linalg.norm(alb_m - body_c[None, None, :], axis=2)
        is_painted = is_painted | ((dist_b < 0.30) & (abs(b_lum - lum) < 0.32))
    if is_light_neutral_body:
        is_painted = is_painted | ((sat < 0.22) & (lum > 0.26))
        is_chrome = np.zeros_like(is_painted)
        paint_metal = 0.05
    else:
        is_chrome = (~is_painted) & (sat < 0.14) & (lum > 0.72)
        paint_metal = 0.18
    is_dark = (~is_painted) & (lum < 0.16)

    rough = np.full((map_size, map_size), 0.42, dtype=np.float32)
    metal = np.full((map_size, map_size), 0.08, dtype=np.float32)

    rough = np.where(is_painted, 0.14, rough)
    metal = np.where(is_painted, paint_metal, metal)

    rough = np.where(is_chrome, 0.16, rough)
    metal = np.where(is_chrome, 0.78, metal)

    rough = np.where(is_dark, 0.74, rough)
    metal = np.where(is_dark, 0.04, metal)

    # Force crevice chart to crisp matte black rubber/plastic (clearcoat=0 via roughness >= 0.65)
    crev_m = np.zeros((map_size, map_size), dtype=bool)
    crev_m[int(map_size * 0.66) :, int(map_size * 0.67) :] = True
    rough = np.where(crev_m, 0.76, rough)
    metal = np.where(crev_m, 0.04, metal)

    orm_f = np.stack([ao, rough, metal], axis=-1)
    orm_f = _dilate_atlas(orm_f, cov_m, iters=8)
    orm_u8 = np.clip(orm_f * 255.0 + 0.5, 0, 255).astype(np.uint8)
    nrm_u8 = _normal_from_height(lum, strength=0.95)

    if debug_dir is not None:
        debug_dir.mkdir(parents=True, exist_ok=True)
        save_debug_png(albedo_u8, debug_dir / "albedo.png")
        save_debug_png(orm_u8, debug_dir / "orm.png")
        save_debug_png(nrm_u8, debug_dir / "normal.png")

    return {
        "albedo": encode_webp_bytes(albedo_u8, quality=90, sharp_yuv=True),
        "orm": encode_webp_bytes(orm_u8, quality=88, sharp_yuv=False),
        "normal": encode_webp_bytes(nrm_u8, quality=88, sharp_yuv=False),
    }


def bake_npc_pbr(
    verts: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    tris: np.ndarray,
    part_tags: np.ndarray,
    fab_tags: np.ndarray,
    vert_ao: np.ndarray,
    fallback_vcols: np.ndarray,
    face_png_path: Path | None,
    face_px_lm: dict[str, float] | None,
    landmarks_3d: dict[str, float],
    albedo_size: int = 1536,
    map_size: int = 768,
    debug_dir: Path | None = None,
) -> dict[str, bytes]:
    """Synthesize halo-free PBR WebP maps (Albedo + ORM + Normal) for any of the 64 VN NPC archetypes.

    Preserves exact authentic vertex colors (`fallback_vcols`) per outfit/profession/ethnic brocade, applies
    material-specific roughness/metalness and weave micro-normals (`FABRICS` 0..15 + piece part_tags 0..9),
    projects the calibrated eye-locked portrait smoothly onto the frontal head skin, and embeds BVH contact AO.
    """
    verts = np.asarray(verts, dtype=np.float32)
    normals = np.asarray(normals, dtype=np.float32)
    uvs = np.asarray(uvs, dtype=np.float32)
    tris = np.asarray(tris, dtype=np.int32)
    part_tags = np.asarray(part_tags, dtype=np.uint8)
    fab_tags = np.asarray(fab_tags, dtype=np.uint8) & 15
    vert_ao = np.asarray(vert_ao, dtype=np.float32)
    fallback_vcols = np.asarray(fallback_vcols, dtype=np.float32)

    P, N, cov, tag_map, ao_map, fb_map, fab_map = _rasterize_uv_atlas(
        verts, normals, uvs, tris, albedo_size,
        part_tags=part_tags, vert_ao=vert_ao, fallback_vcols=fallback_vcols, fab_tags=fab_tags,
    )
    ys_cov, xs_cov = np.where(cov)
    pts = P[ys_cov, xs_cov]
    nrms = N[ys_cov, xs_cov]
    ptags = tag_map[ys_cov, xs_cov]
    pfabs = fab_map[ys_cov, xs_cov]
    pao = ao_map[ys_cov, xs_cov]
    pfb = fb_map[ys_cov, xs_cov]

    px, py, pz = pts[:, 0], pts[:, 1], pts[:, 2]
    twill_u = px * 420.0 + pz * 320.0 + py * 420.0
    twill_wave = np.sin(twill_u) * 0.5 + np.sin(px * 420.0 - py * 420.0) * 0.25
    silk_wave = np.sin(py * 680.0 + px * 160.0) * 0.35
    denim_wave = np.sin(px * 520.0 + py * 520.0) * 0.65
    micro = _hash_noise_2d(xs_cov.astype(np.float32), ys_cov.astype(np.float32))

    pix = pfb.copy()
    bump = np.zeros(len(ys_cov), dtype=np.float32)

    # 0 = Skin (pore grain + seamless cheek-harmonized portrait projection on frontal face)
    is_skin = ptags == 0
    chin_y = float(landmarks_3d.get("chin_y", 1.34))
    is_head_skin = is_skin & (py >= chin_y - 0.015)
    # Harmonize subtle tone between skin vertex color and portrait cheeks
    skin_base = np.median(pfb[is_skin], axis=0) if np.any(is_skin) else np.array([0.76, 0.57, 0.44], dtype=np.float32)
    pix[is_skin] = pix[is_skin] * (1.0 + 0.014 * micro[is_skin, None])
    bump[is_skin] = 0.06 * micro[is_skin]

    if face_png_path is not None and face_png_path.exists() and face_px_lm and np.any(is_head_skin):
        f_raw = load_rgba(face_png_path)
        f_rgb, f_a, _ = _prepare_view(f_raw, erode_px=3, dilate_px=12, strip_white_edge=True)
        fh, fw = f_rgb.shape[:2]
        rcx = float(face_px_lm["cx"])
        rey = float(face_px_lm["eye_y"])
        rdx = max(55.0, float(face_px_lm["half_dx"]))
        rny = float(face_px_lm["nose_y"])
        rmy = float(face_px_lm["mouth_y"])
        rchy = float(face_px_lm["chin_y"])
        rhly = float(face_px_lm["hairline_y"])

        # Measure portrait cheek color cleanly & match exposure smoothly toward character's skin_base
        c_y0, c_y1 = int(rey + 0.45 * (rny - rey)), int(rmy)
        c_xl0, c_xl1 = int(max(0, rcx - rdx * 1.45)), int(max(1, rcx - rdx * 0.55))
        c_xr0, c_xr1 = int(min(fw - 1, rcx + rdx * 0.55)), int(min(fw, rcx + rdx * 1.45))
        cheek_pts = np.concatenate([
            f_rgb[c_y0:c_y1, c_xl0:c_xl1].reshape(-1, 3),
            f_rgb[c_y0:c_y1, c_xr0:c_xr1].reshape(-1, 3),
        ], axis=0)
        if len(cheek_pts) > 20:
            p_cheek = np.clip(np.median(cheek_pts, axis=0), 0.25, 0.90)
            tone_scale = np.clip(skin_base / np.maximum(p_cheek, 0.08), 0.85, 1.18).astype(np.float32)
            # Pull arms/neck slightly halfway toward portrait cheek so neck-collar seam is invisible
            arm_blend = np.clip(0.55 * skin_base + 0.45 * p_cheek, 0.25, 0.90).astype(np.float32)
            pix[is_skin] = pix[is_skin] * (arm_blend / np.maximum(skin_base, 0.08))[None, :]
        else:
            tone_scale = np.ones(3, dtype=np.float32)

        eye_y3 = float(landmarks_3d["eye_y"])
        eye_hx3 = max(0.018, float(landmarks_3d["eye_half_x"]))
        nose_y3 = float(landmarks_3d["nose_y"])
        mouth_y3 = float(landmarks_3d["mouth_y"])
        fore_y3 = max(eye_y3 + 0.03, float(landmarks_3d["forehead_y"]))

        hpts = pts[is_head_skin]
        hnrm = nrms[is_head_skin]
        hx = hpts[:, 0]
        hy = hpts[:, 1]

        v_scale_mid = (rny - rey) / max(0.014, eye_y3 - nose_y3)
        fore_px_y = max(rhly, rey - 0.82 * max(40.0, rny - rey))
        fore_y3_match = min(fore_y3, eye_y3 + (rey - fore_px_y) / max(1800.0, v_scale_mid))
        su_h = np.clip((rcx / fw) + hx * ((rdx * 0.94 / eye_hx3) / fw), 0.26, 0.74)
        xp_3d = np.array([chin_y - 0.012, mouth_y3, nose_y3, eye_y3, fore_y3_match], dtype=np.float32)
        yp_px = np.array([rchy, rmy, rny, rey, fore_px_y], dtype=np.float32) / max(1, fh)
        sv_h = np.clip(np.interp(hy, xp_3d, yp_px), fore_px_y / max(1, fh), 0.84)

        f_samp = np.clip(_bilinear_sample(f_rgb, su_h, sv_h) * (0.45 + 0.55 * tone_scale[None, :]), 0.0, 1.0)
        # Prevent bright painted teeth showing over closed 3D lips (keep natural soft closed lip tone)
        lip_zone = (np.abs(hx) < 0.020) & (np.abs(hy - mouth_y3) < 0.011)
        f_lum = 0.2126 * f_samp[:, 0] + 0.7152 * f_samp[:, 1] + 0.0722 * f_samp[:, 2]
        f_sat = (f_samp.max(axis=1) - f_samp.min(axis=1)) / np.maximum(f_samp.max(axis=1), 1e-4)
        teeth_px = lip_zone & (f_lum > 0.60) & (f_sat < 0.24)
        if np.any(teeth_px):
            f_samp[teeth_px] = np.clip(skin_base * np.array([1.02, 0.78, 0.72], dtype=np.float32), 0.2, 0.85)
        f_alpha = _bilinear_sample(f_a, su_h, sv_h)
        w_front = np.clip((hnrm[:, 2] - 0.16) / 0.44, 0.0, 1.0)
        w_front = w_front * w_front * (3.0 - 2.0 * w_front)
        w_chin = np.clip((hy - (chin_y - 0.012)) / 0.028, 0.0, 1.0)
        w_top = np.clip((fore_y3_match + 0.005 - hy) / 0.014, 0.0, 1.0)
        w_lat = np.clip((0.064 - np.abs(hx)) / 0.018, 0.0, 1.0)
        w_face = (w_front * w_chin * w_top * w_lat * f_alpha)[:, None]
        pix[is_head_skin] = w_face * f_samp + (1.0 - w_face) * pix[is_head_skin]

    # 1 = General clothing / outfit fabrics
    is_cloth = ptags == 1
    is_silk = is_cloth & np.isin(pfabs, [1, 8, 12])
    is_denim = is_cloth & (pfabs == 2)
    is_brocade = is_cloth & (pfabs == 9)
    is_leather_c = is_cloth & np.isin(pfabs, [5, 7, 11])
    is_std_cloth = is_cloth & (~(is_silk | is_denim | is_brocade | is_leather_c))

    pix[is_std_cloth] *= (1.0 + 0.024 * twill_wave[is_std_cloth, None] + 0.012 * micro[is_std_cloth, None])
    bump[is_std_cloth] = 0.22 * twill_wave[is_std_cloth]

    pix[is_silk] *= (1.0 + 0.018 * silk_wave[is_silk, None] + 0.008 * micro[is_silk, None])
    bump[is_silk] = 0.14 * silk_wave[is_silk]

    pix[is_denim] *= (1.0 + 0.032 * denim_wave[is_denim, None] + 0.016 * micro[is_denim, None])
    bump[is_denim] = 0.30 * denim_wave[is_denim]

    pix[is_brocade] *= (1.0 + 0.028 * twill_wave[is_brocade, None] + 0.015 * micro[is_brocade, None])
    bump[is_brocade] = 0.32 * twill_wave[is_brocade]

    pix[is_leather_c] *= (1.0 + 0.018 * micro[is_leather_c, None])
    bump[is_leather_c] = 0.12 * micro[is_leather_c]

    # 2 = Reflective high-vis sash / safety vest strips
    is_sash = ptags == 2
    sash_prism = np.sin((px * 260.0 + py * 260.0)) * 0.5 + 0.5
    pix[is_sash] *= (0.94 + 0.08 * sash_prism[is_sash, None])
    bump[is_sash] = 0.14 * sash_prism[is_sash]

    # 3 = Footwear (boots/shoes/sneakers/sandals/soles)
    is_shoes = ptags == 3
    pix[is_shoes] *= (1.0 + 0.04 * micro[is_shoes, None])
    bump[is_shoes] = 0.10 * micro[is_shoes]

    # 4 = Metal buckles/buttons/badges/zippers/steth/watches
    is_gold = ptags == 4
    pix[is_gold] *= (1.0 + 0.03 * micro[is_gold, None])
    bump[is_gold] = 0.14 * micro[is_gold]

    # 5 = Hair (strand directional normal + subtle sheen)
    is_hair = ptags == 5
    strand = np.sin(px * 450.0 + pz * 450.0)
    pix[is_hair] *= (0.92 + 0.12 * strand[is_hair, None])
    bump[is_hair] = 0.28 * strand[is_hair]

    # 6 = Eyes / lashes; 7 = Belt / holster / white trim; 8 = Collar tab / crimson scarf; 9 = Dark badge / nameplate
    for sub_m in (ptags == 7, ptags == 8, ptags == 9):
        pix[sub_m] *= (1.0 + 0.018 * micro[sub_m, None])
        bump[sub_m] = 0.10 * micro[sub_m]

    ao_shade = np.where(is_head_skin, 0.92 + 0.08 * pao, 0.74 + 0.26 * pao)
    pix *= ao_shade[:, None]

    albedo_f = np.zeros((albedo_size, albedo_size, 3), dtype=np.float32)
    albedo_f[ys_cov, xs_cov] = np.clip(pix, 0.0, 1.0)
    albedo_f = _dilate_atlas(albedo_f, cov, iters=12)
    albedo_u8 = np.clip(albedo_f * 255.0 + 0.5, 0, 255).astype(np.uint8)

    bump_f = np.zeros((albedo_size, albedo_size), dtype=np.float32)
    bump_f[ys_cov, xs_cov] = bump
    if map_size == albedo_size // 2:
        bump_m = _downsample_box2(bump_f)
        tags_m = tag_map.reshape(map_size, 2, map_size, 2).max(axis=(1, 3))
        fabs_m = fab_map.reshape(map_size, 2, map_size, 2).max(axis=(1, 3))
        ao_m = _downsample_box2(ao_map)
        cov_m = cov.reshape(map_size, 2, map_size, 2).any(axis=(1, 3))
    else:
        bump_m = bump_f
        tags_m = tag_map
        fabs_m = fab_map
        ao_m = ao_map
        cov_m = cov

    rough = np.full((map_size, map_size), 0.78, dtype=np.float32)
    metal = np.zeros((map_size, map_size), dtype=np.float32)
    ao = np.where(cov_m, np.where(tags_m == 0, np.clip(ao_m, 0.78, 1.0), np.clip(ao_m, 0.48, 1.0)), 1.0)

    # Fabric-aware PBR roughness & metalness
    silk_m = (tags_m == 1) & np.isin(fabs_m, [1, 8, 12])
    denim_m = (tags_m == 1) & (fabs_m == 2)
    lth_m = (tags_m == 1) & np.isin(fabs_m, [5, 7, 11])
    rough = np.where(silk_m, 0.46, rough)
    rough = np.where(denim_m, 0.84, rough)
    rough = np.where(lth_m, 0.36, rough)
    metal = np.where(lth_m, 0.03, metal)

    rough = np.where(tags_m == 0, 0.52, rough)
    rough = np.where(tags_m == 2, 0.24, rough)
    metal = np.where(tags_m == 2, 0.26, metal)
    rough = np.where(tags_m == 3, 0.28, rough)
    metal = np.where(tags_m == 3, 0.04, metal)
    rough = np.where(tags_m == 4, 0.20, rough)
    metal = np.where(tags_m == 4, 0.86, metal)
    rough = np.where(tags_m == 5, 0.44, rough)
    rough = np.where(tags_m == 6, 0.08, rough)
    rough = np.where(tags_m == 7, 0.34, rough)
    metal = np.where(tags_m == 7, 0.02, metal)
    rough = np.where(tags_m == 8, 0.52, rough)
    rough = np.where(tags_m == 9, 0.28, rough)
    metal = np.where(tags_m == 9, 0.20, metal)

    orm_f = np.stack([ao, rough, metal], axis=-1)
    orm_f = _dilate_atlas(orm_f, cov_m, iters=8)
    orm_u8 = np.clip(orm_f * 255.0 + 0.5, 0, 255).astype(np.uint8)
    nrm_u8 = _normal_from_height(bump_m * 0.35 + 0.5, strength=1.40)

    if debug_dir is not None:
        debug_dir.mkdir(parents=True, exist_ok=True)
        save_debug_png(albedo_u8, debug_dir / "albedo.png")
        save_debug_png(orm_u8, debug_dir / "orm.png")
        save_debug_png(nrm_u8, debug_dir / "normal.png")

    return {
        "albedo": encode_webp_bytes(albedo_u8, quality=90, sharp_yuv=True),
        "orm": encode_webp_bytes(orm_u8, quality=88, sharp_yuv=False),
        "normal": encode_webp_bytes(nrm_u8, quality=88, sharp_yuv=False),
    }


def _hash_noise_2d(px: np.ndarray, py: np.ndarray) -> np.ndarray:
    """Deterministic zero-mean pseudo-random float in [-1, 1] per pixel without external deps."""
    ix = np.floor(px).astype(np.int64)
    iy = np.floor(py).astype(np.int64)
    n = (ix * 374761393 + iy * 668265263) ^ ((ix + iy) * 2147483647)
    n = (n ^ (n >> 13)) * 1274126177
    return ((n ^ (n >> 16)) & 0xFFFF).astype(np.float32) / 32767.5 - 1.0


def bake_csgt_pbr(
    verts: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    tris: np.ndarray,
    part_tags: np.ndarray,
    vert_ao: np.ndarray,
    views_dir: Path,
    fallback_vcols: np.ndarray | None = None,
    albedo_size: int = 2048,
    map_size: int = 1024,
    debug_dir: Path | None = None,
) -> dict[str, bytes]:
    """Synthesize clean, halo-free 2K Albedo + 1K ORM + 1K Normal for CSGT officer.

    Avoids projecting white-backdrop full-body PNGs onto arms/uniform seams (no milky stripes or double sashes),
    projects eye-locked crisp portrait `face_ref.png` ONLY onto frontal head hemisphere, and applies per-part
    K07 cotton twill weave, white CAND duty leather, reflective prism cross-sash, crimson/gold insignia, and
    baked 3D BVH contact ambient occlusion.

    part_tags uint8:
      0 = skin / face / neck / arms / hands
      1 = K07 goldenrod shirt / collar / trousers
      2 = high-vis reflective green/silver Sam Browne cross-sash & cord
      3 = black leather duty shoes
      4 = brushed brass/gold metal (buttons, belt buckle, stars, epaulette bars, crest)
      5 = espresso-black hair
      6 = eyes / lashes
      7 = white leather CAND duty belt & holster/pouches
      8 = crimson collar tabs & shoulder epaulette backing
      9 = dark-green CSGT chest nameplate
    """
    verts = np.asarray(verts, dtype=np.float32)
    normals = np.asarray(normals, dtype=np.float32)
    uvs = np.asarray(uvs, dtype=np.float32)
    tris = np.asarray(tris, dtype=np.int32)
    part_tags = np.asarray(part_tags, dtype=np.uint8)
    vert_ao = np.asarray(vert_ao, dtype=np.float32)

    P, N, cov, tag_map, ao_map, fb_map = _rasterize_uv_atlas(
        verts, normals, uvs, tris, albedo_size, part_tags=part_tags, vert_ao=vert_ao, fallback_vcols=fallback_vcols
    )
    ys_cov, xs_cov = np.where(cov)
    pts = P[ys_cov, xs_cov]
    nrms = N[ys_cov, xs_cov]
    ptags = tag_map[ys_cov, xs_cov]
    pao = ao_map[ys_cov, xs_cov]

    # Calibrate authentic reference palette cleanly from interior pixels of front.png & face_ref.png
    k07_shirt = np.array([0.785, 0.655, 0.420], dtype=np.float32)
    k07_trousers = np.array([0.735, 0.605, 0.378], dtype=np.float32)
    skin_base = np.array([0.745, 0.545, 0.425], dtype=np.float32)

    front_p = Path(views_dir) / "front.png"
    if front_p.exists():
        fr = load_rgba(front_p)
        fh, fw = fr.shape[:2]
        # Clean shirt center patch (left pectoral area away from sash/white background)
        patch = fr[int(fh * 0.34) : int(fh * 0.41), int(fw * 0.54) : int(fw * 0.60)]
        ok = patch[:, :, 3] > 0.9
        if np.any(ok):
            k07_shirt = np.clip(np.median(patch[ok, :3], axis=0), 0.35, 0.92).astype(np.float32)
            k07_trousers = (k07_shirt * np.array([0.94, 0.93, 0.91], dtype=np.float32)).astype(np.float32)

    face_data = None
    face_p = Path(views_dir) / "face_ref.png"
    if face_p.exists():
        face_raw = load_rgba(face_p)
        face_data = _prepare_view(face_raw, erode_px=4, dilate_px=12, strip_white_edge=True)
        fh, fw = face_raw.shape[:2]
        cheeks = np.concatenate([
            face_raw[int(fh * 0.49) : int(fh * 0.55), int(fw * 0.40) : int(fw * 0.46), :3].reshape(-1, 3),
            face_raw[int(fh * 0.49) : int(fh * 0.55), int(fw * 0.54) : int(fw * 0.60), :3].reshape(-1, 3),
        ], axis=0)
        if len(cheeks):
            skin_base = np.clip(np.median(cheeks, axis=0), 0.35, 0.88).astype(np.float32)

    px, py, pz = pts[:, 0], pts[:, 1], pts[:, 2]
    twill_u = px * 420.0 + pz * 320.0 + py * 420.0
    twill_wave = np.sin(twill_u) * 0.5 + np.sin(px * 420.0 - py * 420.0) * 0.25
    micro = _hash_noise_2d(xs_cov.astype(np.float32), ys_cov.astype(np.float32))

    # Base colors per part_tag
    pix = np.zeros((len(ys_cov), 3), dtype=np.float32)
    bump = np.zeros(len(ys_cov), dtype=np.float32)

    # 0 = Skin (arms/hands/neck default to calibrated cheek tone + soft AO + tiny skin pores)
    is_skin = ptags == 0
    pix[is_skin] = skin_base * (1.0 + 0.014 * micro[is_skin, None])
    bump[is_skin] = 0.06 * micro[is_skin]

    # Overlay crisp eye-locked face_ref onto frontal head skin seamlessly
    is_head_skin = is_skin & (py >= 1.335)
    if face_data is not None and np.any(is_head_skin):
        f_rgb, f_a, _ = face_data
        fh, fw = f_rgb.shape[:2]
        hpts = pts[is_head_skin]
        hnrm = nrms[is_head_skin]
        hx = hpts[:, 0]
        hy = hpts[:, 1]
        ref_cx = 527.5 / max(1, fw)
        su_h = np.clip(ref_cx + hx * (3944.0 / max(1, fw)), 0.30, 0.72)
        sv_h = np.interp(
            hy,
            np.array([1.340, 1.3864, 1.4190, 1.4529, 1.5013], dtype=np.float32),
            np.array([790.0, 664.0, 594.0, 461.0, 290.0], dtype=np.float32) / max(1, fh),
        )
        f_samp = _bilinear_sample(f_rgb, su_h, sv_h)
        f_alpha = _bilinear_sample(f_a, su_h, sv_h)
        # Smooth cosine blend strictly across frontal face normal, fade above chin & laterally toward temples
        w_front = np.clip((hnrm[:, 2] - 0.18) / 0.42, 0.0, 1.0)
        w_front = w_front * w_front * (3.0 - 2.0 * w_front)
        w_chin = np.clip((hy - 1.340) / 0.028, 0.0, 1.0)
        w_lat = np.clip((0.062 - np.abs(hx)) / 0.018, 0.0, 1.0)
        w_face = (w_front * w_chin * w_lat * f_alpha)[:, None]
        pix_h = w_face * f_samp + (1.0 - w_face) * (pix[is_head_skin] * 0.98)
        pix[is_head_skin] = pix_h

    # 1 = K07 Uniform Shirt & Trousers (crisp woven cotton twill + subtle front press crease + pocket seam shading)
    is_uni = ptags == 1
    is_trouser = is_uni & (py < 0.942)
    base_uni = np.where(is_trouser[:, None], k07_trousers, k07_shirt)
    # Sharp pressed front trouser crease along x ~ +-0.095m in front/back + subtle side seam line
    lat_c = np.where(px >= 0, px - 0.098, px + 0.098)
    crease = np.where(is_trouser & (np.abs(nrms[:, 2]) > 0.45), np.exp(-(lat_c * lat_c) / 0.00018) * 0.045, 0.0)
    weave_lum = 1.0 + 0.022 * twill_wave + 0.010 * micro - crease * 0.5
    pix[is_uni] = base_uni[is_uni] * weave_lum[is_uni, None]
    bump[is_uni] = 0.20 * twill_wave[is_uni] - crease[is_uni] * 1.4

    # 2 = Reflective Sam Browne Cross-Sash (vivid lime borders + silver reflective central core strip)
    is_sash = ptags == 2
    # Alternating bright central reflective core vs vibrant lime edge from vertex color fallback luminance/saturation
    sash_prism = np.sin((px * 260.0 + py * 260.0)) * 0.5 + 0.5
    if fb_map is not None:
        fb_sash = fb_map[ys_cov[is_sash], xs_cov[is_sash]]
        is_stripe = (fb_sash.min(axis=1) > 0.72)
        sash_col = np.where(is_stripe[:, None], np.array([0.88, 0.91, 0.94], np.float32), np.array([0.74, 0.91, 0.26], np.float32))
    else:
        sash_col = np.array([0.76, 0.91, 0.28], dtype=np.float32)
    pix[is_sash] = sash_col * (0.94 + 0.08 * sash_prism[is_sash, None])
    bump[is_sash] = 0.14 * sash_prism[is_sash]

    # 7 = White CAND Leather Duty Belt & Holster
    is_wbelt = ptags == 7
    pix[is_wbelt] = np.array([0.87, 0.86, 0.83], dtype=np.float32) * (1.0 + 0.018 * micro[is_wbelt, None])
    bump[is_wbelt] = 0.12 * micro[is_wbelt]

    # 3 = Black Leather Shoes
    is_shoes = ptags == 3
    pix[is_shoes] = np.array([0.085, 0.086, 0.092], dtype=np.float32) * (1.0 + 0.06 * micro[is_shoes, None])
    bump[is_shoes] = 0.10 * micro[is_shoes]

    # 4 = Brushed Gold / Brass Hardware & Stars
    is_gold = ptags == 4
    pix[is_gold] = np.array([0.86, 0.69, 0.28], dtype=np.float32) * (1.0 + 0.04 * micro[is_gold, None])
    bump[is_gold] = 0.16 * micro[is_gold]

    # 8 = Crimson Collar Tabs & Epaulettes
    is_crim = ptags == 8
    pix[is_crim] = np.array([0.72, 0.13, 0.14], dtype=np.float32) * (1.0 + 0.02 * twill_wave[is_crim, None])
    bump[is_crim] = 0.12 * twill_wave[is_crim]

    # 9 = Dark Green CSGT Chest Nameplate
    is_name = ptags == 9
    pix[is_name] = np.array([0.10, 0.36, 0.25], dtype=np.float32)
    bump[is_name] = 0.05 * micro[is_name]

    # 5 = Espresso Black Hair (subtle strand grain)
    is_hair = ptags == 5
    strand = np.sin(px * 450.0 + pz * 450.0)
    pix[is_hair] = np.array([0.085, 0.078, 0.072], dtype=np.float32) * (0.92 + 0.12 * strand[is_hair, None])
    bump[is_hair] = 0.28 * strand[is_hair]

    # 6 = Eyes / Lashes (keep calibrated base eyeball shading)
    is_eye = ptags == 6
    if fb_map is not None:
        pix[is_eye] = fb_map[ys_cov[is_eye], xs_cov[is_eye]]
    else:
        pix[is_eye] = np.array([0.12, 0.09, 0.08], dtype=np.float32)

    # Apply subtle baked BVH contact shading softly in albedo + ORM.R (lighter on head skin to prevent double-AO)
    ao_shade = np.where(is_head_skin, 0.92 + 0.08 * pao, 0.74 + 0.26 * pao)
    pix *= ao_shade[:, None]

    albedo_f = np.zeros((albedo_size, albedo_size, 3), dtype=np.float32)
    albedo_f[ys_cov, xs_cov] = np.clip(pix, 0.0, 1.0)
    albedo_f = _dilate_atlas(albedo_f, cov, iters=12)
    albedo_u8 = np.clip(albedo_f * 255.0 + 0.5, 0, 255).astype(np.uint8)

    bump_f = np.zeros((albedo_size, albedo_size), dtype=np.float32)
    bump_f[ys_cov, xs_cov] = bump
    if map_size == albedo_size // 2:
        bump_m = _downsample_box2(bump_f)
        tags_m = tag_map.reshape(map_size, 2, map_size, 2).max(axis=(1, 3))
        ao_m = _downsample_box2(ao_map) if ao_map is not None else np.ones((map_size, map_size), np.float32)
        cov_m = cov.reshape(map_size, 2, map_size, 2).any(axis=(1, 3))
    else:
        bump_m = bump_f
        tags_m = tag_map
        ao_m = ao_map if ao_map is not None else np.ones((map_size, map_size), np.float32)
        cov_m = cov

    rough = np.full((map_size, map_size), 0.80, dtype=np.float32)
    metal = np.zeros((map_size, map_size), dtype=np.float32)
    ao = np.where(cov_m, np.where(tags_m == 0, np.clip(ao_m, 0.78, 1.0), np.clip(ao_m, 0.48, 1.0)), 1.0)

    rough = np.where(tags_m == 0, 0.52, rough)
    rough = np.where(tags_m == 2, 0.26, rough)
    metal = np.where(tags_m == 2, 0.24, metal)
    rough = np.where(tags_m == 3, 0.24, rough)
    metal = np.where(tags_m == 3, 0.05, metal)
    rough = np.where(tags_m == 4, 0.20, rough)
    metal = np.where(tags_m == 4, 0.88, metal)
    rough = np.where(tags_m == 5, 0.44, rough)
    rough = np.where(tags_m == 6, 0.08, rough)
    rough = np.where(tags_m == 7, 0.34, rough)
    metal = np.where(tags_m == 7, 0.02, metal)
    rough = np.where(tags_m == 8, 0.52, rough)
    rough = np.where(tags_m == 9, 0.28, rough)
    metal = np.where(tags_m == 9, 0.22, metal)

    orm_f = np.stack([ao, rough, metal], axis=-1)
    orm_f = _dilate_atlas(orm_f, cov_m, iters=8)
    orm_u8 = np.clip(orm_f * 255.0 + 0.5, 0, 255).astype(np.uint8)
    nrm_u8 = _normal_from_height(bump_m * 0.35 + 0.5, strength=1.45)

    if debug_dir is not None:
        debug_dir.mkdir(parents=True, exist_ok=True)
        save_debug_png(albedo_u8, debug_dir / "albedo.png")
        save_debug_png(orm_u8, debug_dir / "orm.png")
        save_debug_png(nrm_u8, debug_dir / "normal.png")

    return {
        "albedo": encode_webp_bytes(albedo_u8, quality=90, sharp_yuv=True),
        "orm": encode_webp_bytes(orm_u8, quality=88, sharp_yuv=False),
        "normal": encode_webp_bytes(nrm_u8, quality=88, sharp_yuv=False),
    }


def bake_npc_pbr(
    verts: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    tris: np.ndarray,
    part_tags: np.ndarray,
    fab_tags: np.ndarray,
    vert_ao: np.ndarray,
    fallback_vcols: np.ndarray,
    face_png_path: Path | None,
    face_px_lm: dict[str, float] | None,
    landmarks_3d: dict[str, float],
    albedo_size: int = 1536,
    map_size: int = 768,
    debug_dir: Path | None = None,
) -> dict[str, bytes]:
    """Synthesize halo-free PBR WebP maps (Albedo + ORM + Normal) for any of the 64 VN NPC archetypes.

    Preserves exact authentic vertex colors (`fallback_vcols`) per outfit/profession/ethnic brocade, applies
    material-specific roughness/metalness and weave micro-normals (`FABRICS` 0..15 + piece part_tags 0..9),
    projects the calibrated eye-locked portrait smoothly onto the frontal head skin, and embeds BVH contact AO.
    """
    verts = np.asarray(verts, dtype=np.float32)
    normals = np.asarray(normals, dtype=np.float32)
    uvs = np.asarray(uvs, dtype=np.float32)
    tris = np.asarray(tris, dtype=np.int32)
    part_tags = np.asarray(part_tags, dtype=np.uint8)
    fab_tags = np.asarray(fab_tags, dtype=np.uint8) & 15
    vert_ao = np.asarray(vert_ao, dtype=np.float32)
    fallback_vcols = np.asarray(fallback_vcols, dtype=np.float32)

    P, N, cov, tag_map, ao_map, fb_map, fab_map = _rasterize_uv_atlas(
        verts, normals, uvs, tris, albedo_size,
        part_tags=part_tags, vert_ao=vert_ao, fallback_vcols=fallback_vcols, fab_tags=fab_tags,
    )
    ys_cov, xs_cov = np.where(cov)
    pts = P[ys_cov, xs_cov]
    nrms = N[ys_cov, xs_cov]
    ptags = tag_map[ys_cov, xs_cov]
    pfabs = fab_map[ys_cov, xs_cov]
    pao = ao_map[ys_cov, xs_cov]
    pfb = fb_map[ys_cov, xs_cov]

    px, py, pz = pts[:, 0], pts[:, 1], pts[:, 2]
    twill_u = px * 420.0 + pz * 320.0 + py * 420.0
    twill_wave = np.sin(twill_u) * 0.5 + np.sin(px * 420.0 - py * 420.0) * 0.25
    silk_wave = np.sin(py * 680.0 + px * 160.0) * 0.35
    denim_wave = np.sin(px * 520.0 + py * 520.0) * 0.65
    micro = _hash_noise_2d(xs_cov.astype(np.float32), ys_cov.astype(np.float32))

    pix = pfb.copy()
    bump = np.zeros(len(ys_cov), dtype=np.float32)

    # 0 = Skin (pore grain + seamless cheek-harmonized portrait projection on frontal face)
    is_skin = ptags == 0
    chin_y = float(landmarks_3d.get("chin_y", 1.34))
    is_head_skin = is_skin & (py >= chin_y - 0.015)
    # Harmonize subtle tone between skin vertex color and portrait cheeks
    skin_base = np.median(pfb[is_skin], axis=0) if np.any(is_skin) else np.array([0.76, 0.57, 0.44], dtype=np.float32)
    pix[is_skin] = pix[is_skin] * (1.0 + 0.014 * micro[is_skin, None])
    bump[is_skin] = 0.06 * micro[is_skin]

    if face_png_path is not None and face_png_path.exists() and face_px_lm and np.any(is_head_skin):
        f_raw = load_rgba(face_png_path)
        f_rgb, f_a, _ = _prepare_view(f_raw, erode_px=3, dilate_px=12, strip_white_edge=True)
        fh, fw = f_rgb.shape[:2]
        rcx = float(face_px_lm["cx"])
        rey = float(face_px_lm["eye_y"])
        rdx = max(55.0, float(face_px_lm["half_dx"]))
        rny = float(face_px_lm["nose_y"])
        rmy = float(face_px_lm["mouth_y"])
        rchy = float(face_px_lm["chin_y"])
        rhly = float(face_px_lm["hairline_y"])

        # Measure portrait cheek color cleanly & match exposure smoothly toward character's skin_base
        c_y0, c_y1 = int(rey + 0.45 * (rny - rey)), int(rmy)
        c_xl0, c_xl1 = int(max(0, rcx - rdx * 1.45)), int(max(1, rcx - rdx * 0.55))
        c_xr0, c_xr1 = int(min(fw - 1, rcx + rdx * 0.55)), int(min(fw, rcx + rdx * 1.45))
        cheek_pts = np.concatenate([
            f_rgb[c_y0:c_y1, c_xl0:c_xl1].reshape(-1, 3),
            f_rgb[c_y0:c_y1, c_xr0:c_xr1].reshape(-1, 3),
        ], axis=0)
        if len(cheek_pts) > 20:
            p_cheek = np.clip(np.median(cheek_pts, axis=0), 0.25, 0.90)
            tone_scale = np.clip(skin_base / np.maximum(p_cheek, 0.08), 0.85, 1.18).astype(np.float32)
            # Pull arms/neck slightly halfway toward portrait cheek so neck-collar seam is invisible
            arm_blend = np.clip(0.55 * skin_base + 0.45 * p_cheek, 0.25, 0.90).astype(np.float32)
            pix[is_skin] = pix[is_skin] * (arm_blend / np.maximum(skin_base, 0.08))[None, :]
        else:
            tone_scale = np.ones(3, dtype=np.float32)

        eye_y3 = float(landmarks_3d["eye_y"])
        eye_hx3 = max(0.018, float(landmarks_3d["eye_half_x"]))
        nose_y3 = float(landmarks_3d["nose_y"])
        mouth_y3 = float(landmarks_3d["mouth_y"])
        fore_y3 = max(eye_y3 + 0.03, float(landmarks_3d["forehead_y"]))

        hpts = pts[is_head_skin]
        hnrm = nrms[is_head_skin]
        hx = hpts[:, 0]
        hy = hpts[:, 1]

        v_scale_mid = (rny - rey) / max(0.014, eye_y3 - nose_y3)
        fore_px_y = max(rhly, rey - 0.82 * max(40.0, rny - rey))
        fore_y3_match = min(fore_y3, eye_y3 + (rey - fore_px_y) / max(1800.0, v_scale_mid))
        su_h = np.clip((rcx / fw) + hx * ((rdx * 0.94 / eye_hx3) / fw), 0.26, 0.74)
        xp_3d = np.array([chin_y - 0.012, mouth_y3, nose_y3, eye_y3, fore_y3_match], dtype=np.float32)
        yp_px = np.array([rchy, rmy, rny, rey, fore_px_y], dtype=np.float32) / max(1, fh)
        sv_h = np.clip(np.interp(hy, xp_3d, yp_px), fore_px_y / max(1, fh), 0.84)

        f_samp = np.clip(_bilinear_sample(f_rgb, su_h, sv_h) * (0.45 + 0.55 * tone_scale[None, :]), 0.0, 1.0)
        # Prevent bright painted teeth showing over closed 3D lips (keep natural soft closed lip tone)
        lip_zone = (np.abs(hx) < 0.020) & (np.abs(hy - mouth_y3) < 0.011)
        f_lum = 0.2126 * f_samp[:, 0] + 0.7152 * f_samp[:, 1] + 0.0722 * f_samp[:, 2]
        f_sat = (f_samp.max(axis=1) - f_samp.min(axis=1)) / np.maximum(f_samp.max(axis=1), 1e-4)
        teeth_px = lip_zone & (f_lum > 0.60) & (f_sat < 0.24)
        if np.any(teeth_px):
            f_samp[teeth_px] = np.clip(skin_base * np.array([1.02, 0.78, 0.72], dtype=np.float32), 0.2, 0.85)
        f_alpha = _bilinear_sample(f_a, su_h, sv_h)
        w_front = np.clip((hnrm[:, 2] - 0.16) / 0.44, 0.0, 1.0)
        w_front = w_front * w_front * (3.0 - 2.0 * w_front)
        w_chin = np.clip((hy - (chin_y - 0.012)) / 0.028, 0.0, 1.0)
        w_top = np.clip((fore_y3_match + 0.005 - hy) / 0.014, 0.0, 1.0)
        w_lat = np.clip((0.064 - np.abs(hx)) / 0.018, 0.0, 1.0)
        w_face = (w_front * w_chin * w_top * w_lat * f_alpha)[:, None]
        pix[is_head_skin] = w_face * f_samp + (1.0 - w_face) * pix[is_head_skin]

    # 1 = General clothing / outfit fabrics
    is_cloth = ptags == 1
    is_silk = is_cloth & np.isin(pfabs, [1, 8, 12])
    is_denim = is_cloth & (pfabs == 2)
    is_brocade = is_cloth & (pfabs == 9)
    is_leather_c = is_cloth & np.isin(pfabs, [5, 7, 11])
    is_std_cloth = is_cloth & (~(is_silk | is_denim | is_brocade | is_leather_c))

    pix[is_std_cloth] *= (1.0 + 0.024 * twill_wave[is_std_cloth, None] + 0.012 * micro[is_std_cloth, None])
    bump[is_std_cloth] = 0.22 * twill_wave[is_std_cloth]

    pix[is_silk] *= (1.0 + 0.018 * silk_wave[is_silk, None] + 0.008 * micro[is_silk, None])
    bump[is_silk] = 0.14 * silk_wave[is_silk]

    pix[is_denim] *= (1.0 + 0.032 * denim_wave[is_denim, None] + 0.016 * micro[is_denim, None])
    bump[is_denim] = 0.30 * denim_wave[is_denim]

    pix[is_brocade] *= (1.0 + 0.028 * twill_wave[is_brocade, None] + 0.015 * micro[is_brocade, None])
    bump[is_brocade] = 0.32 * twill_wave[is_brocade]

    pix[is_leather_c] *= (1.0 + 0.018 * micro[is_leather_c, None])
    bump[is_leather_c] = 0.12 * micro[is_leather_c]

    # 2 = Reflective high-vis sash / safety vest strips
    is_sash = ptags == 2
    sash_prism = np.sin((px * 260.0 + py * 260.0)) * 0.5 + 0.5
    pix[is_sash] *= (0.94 + 0.08 * sash_prism[is_sash, None])
    bump[is_sash] = 0.14 * sash_prism[is_sash]

    # 3 = Footwear (boots/shoes/sneakers/sandals/soles)
    is_shoes = ptags == 3
    pix[is_shoes] *= (1.0 + 0.04 * micro[is_shoes, None])
    bump[is_shoes] = 0.10 * micro[is_shoes]

    # 4 = Metal buckles/buttons/badges/zippers/steth/watches
    is_gold = ptags == 4
    pix[is_gold] *= (1.0 + 0.03 * micro[is_gold, None])
    bump[is_gold] = 0.14 * micro[is_gold]

    # 5 = Hair (strand directional normal + subtle sheen)
    is_hair = ptags == 5
    strand = np.sin(px * 450.0 + pz * 450.0)
    pix[is_hair] *= (0.92 + 0.12 * strand[is_hair, None])
    bump[is_hair] = 0.28 * strand[is_hair]

    # 6 = Eyes / lashes; 7 = Belt / holster / white trim; 8 = Collar tab / crimson scarf; 9 = Dark badge / nameplate
    for sub_m in (ptags == 7, ptags == 8, ptags == 9):
        pix[sub_m] *= (1.0 + 0.018 * micro[sub_m, None])
        bump[sub_m] = 0.10 * micro[sub_m]

    ao_shade = np.where(is_head_skin, 0.92 + 0.08 * pao, 0.74 + 0.26 * pao)
    pix *= ao_shade[:, None]

    albedo_f = np.zeros((albedo_size, albedo_size, 3), dtype=np.float32)
    albedo_f[ys_cov, xs_cov] = np.clip(pix, 0.0, 1.0)
    albedo_f = _dilate_atlas(albedo_f, cov, iters=12)
    albedo_u8 = np.clip(albedo_f * 255.0 + 0.5, 0, 255).astype(np.uint8)

    bump_f = np.zeros((albedo_size, albedo_size), dtype=np.float32)
    bump_f[ys_cov, xs_cov] = bump
    if map_size == albedo_size // 2:
        bump_m = _downsample_box2(bump_f)
        tags_m = tag_map.reshape(map_size, 2, map_size, 2).max(axis=(1, 3))
        fabs_m = fab_map.reshape(map_size, 2, map_size, 2).max(axis=(1, 3))
        ao_m = _downsample_box2(ao_map)
        cov_m = cov.reshape(map_size, 2, map_size, 2).any(axis=(1, 3))
    else:
        bump_m = bump_f
        tags_m = tag_map
        fabs_m = fab_map
        ao_m = ao_map
        cov_m = cov

    rough = np.full((map_size, map_size), 0.78, dtype=np.float32)
    metal = np.zeros((map_size, map_size), dtype=np.float32)
    ao = np.where(cov_m, np.where(tags_m == 0, np.clip(ao_m, 0.78, 1.0), np.clip(ao_m, 0.48, 1.0)), 1.0)

    # Fabric-aware PBR roughness & metalness
    silk_m = (tags_m == 1) & np.isin(fabs_m, [1, 8, 12])
    denim_m = (tags_m == 1) & (fabs_m == 2)
    lth_m = (tags_m == 1) & np.isin(fabs_m, [5, 7, 11])
    rough = np.where(silk_m, 0.46, rough)
    rough = np.where(denim_m, 0.84, rough)
    rough = np.where(lth_m, 0.36, rough)
    metal = np.where(lth_m, 0.03, metal)

    rough = np.where(tags_m == 0, 0.52, rough)
    rough = np.where(tags_m == 2, 0.24, rough)
    metal = np.where(tags_m == 2, 0.26, metal)
    rough = np.where(tags_m == 3, 0.28, rough)
    metal = np.where(tags_m == 3, 0.04, metal)
    rough = np.where(tags_m == 4, 0.20, rough)
    metal = np.where(tags_m == 4, 0.86, metal)
    rough = np.where(tags_m == 5, 0.44, rough)
    rough = np.where(tags_m == 6, 0.08, rough)
    rough = np.where(tags_m == 7, 0.34, rough)
    metal = np.where(tags_m == 7, 0.02, metal)
    rough = np.where(tags_m == 8, 0.52, rough)
    rough = np.where(tags_m == 9, 0.28, rough)
    metal = np.where(tags_m == 9, 0.20, metal)

    orm_f = np.stack([ao, rough, metal], axis=-1)
    orm_f = _dilate_atlas(orm_f, cov_m, iters=8)
    orm_u8 = np.clip(orm_f * 255.0 + 0.5, 0, 255).astype(np.uint8)
    nrm_u8 = _normal_from_height(bump_m * 0.35 + 0.5, strength=1.40)

    if debug_dir is not None:
        debug_dir.mkdir(parents=True, exist_ok=True)
        save_debug_png(albedo_u8, debug_dir / "albedo.png")
        save_debug_png(orm_u8, debug_dir / "orm.png")
        save_debug_png(nrm_u8, debug_dir / "normal.png")

    return {
        "albedo": encode_webp_bytes(albedo_u8, quality=90, sharp_yuv=True),
        "orm": encode_webp_bytes(orm_u8, quality=88, sharp_yuv=False),
        "normal": encode_webp_bytes(nrm_u8, quality=88, sharp_yuv=False),
    }
