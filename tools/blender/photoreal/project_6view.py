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
from collections import deque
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


def normalize_view_orientation(rgba: np.ndarray, view: str) -> np.ndarray:
    """Rotate portrait top/bottom studio renders (front-at-top) into canonical landscape space."""
    if view not in ("top", "bottom") or rgba.ndim < 2 or rgba.shape[2] < 4:
        return rgba
    fg = rgba[:, :, 3] >= 0.90
    if not np.any(fg):
        return rgba
    ys, xs = np.where(fg)
    fg_h = int(ys.max() - ys.min())
    fg_w = int(xs.max() - xs.min())
    if fg_h > max(16, int(fg_w * 1.15)):
        return np.rot90(rgba, k=1).copy()
    return rgba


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


def _strip_interior_backdrop_holes(
    valid: np.ndarray,
    rgb: np.ndarray,
    bg_rgb: np.ndarray,
    bbox: tuple[int, int, int, int],
    *,
    is_white_body: bool,
    view_name: str,
) -> np.ndarray:
    """Invalidate enclosed studio backdrop pockets (spokes, frame gaps, wheel arches) inside opaque crops."""
    from collections import deque

    h, w = valid.shape
    x0, y0, x1, y1 = bbox
    bh = max(1, y1 - y0)
    bw = max(1, x1 - x0)

    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    lum = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
    bg_dist = np.linalg.norm(rgb - bg_rgb[None, None, :], axis=2)

    if is_white_body:
        if view_name not in ("left", "right"):
            return valid
        # On white cars, only inspect lower wheel-arch pockets adjacent to dark tires/shadows
        cand = valid & (sat < 0.10) & (lum > 0.76) & (bg_dist < 0.22)
        cand[: y0 + int(0.46 * bh), :] = False
        min_hole_area = 24
    else:
        cand = valid & (sat < 0.10) & (lum > 0.78) & (bg_dist < 0.22)
        if view_name in ("front", "rear"):
            # Preserve small bright white headlamps/emblems; only strip sizable lower/gap studio pockets
            cand[: y0 + int(0.48 * bh), :] = False
            min_hole_area = 24
        else:
            cand[: y0 + int(0.06 * bh), :] = False
            min_hole_area = 6

    if int(np.sum(cand)) < min_hole_area:
        return valid

    visited = np.zeros((h, w), dtype=bool)
    out_valid = valid.copy()
    max_area = int(bh * bw * (0.14 if is_white_body else 0.32))
    step_scan = 1 if min_hole_area <= 8 else 2
    for sy in range(y0, y1 + 1, step_scan):
        for sx in range(x0, x1 + 1, step_scan):
            if not cand[sy, sx] or visited[sy, sx]:
                continue
            q: deque[tuple[int, int]] = deque([(sx, sy)])
            visited[sy, sx] = True
            pts: list[tuple[int, int]] = []
            b_tot = 0
            b_dark = 0
            while q:
                px, py = q.popleft()
                pts.append((px, py))
                for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                    if not (0 <= nx < w and 0 <= ny < h):
                        continue
                    if cand[ny, nx]:
                        if not visited[ny, nx]:
                            visited[ny, nx] = True
                            q.append((nx, ny))
                    elif valid[ny, nx]:
                        b_tot += 1
                        if lum[ny, nx] < 0.34:
                            b_dark += 1
            area = len(pts)
            if area < min_hole_area or area > max_area:
                continue
            if is_white_body and (b_tot < 12 or (b_dark / b_tot) < 0.28):
                continue
            if (not is_white_body) and view_name in ("front", "rear") and (area < 64 or b_tot < 12 or (b_dark / b_tot) < 0.30):
                continue
            if (not is_white_body) and area < 24 and (b_tot < 4 or (b_dark / max(1, b_tot)) < 0.20):
                continue
            for px, py in pts:
                out_valid[py, px] = False
    return out_valid


def _prepare_view(
    rgba: np.ndarray,
    erode_px: int = 5,
    dilate_px: int = 28,
    strip_white_edge: bool = True,
    chroma_dehalo: bool = False,
    *,
    strip_interior_holes: bool = False,
    strip_floor_shadow: bool = False,
    is_white_body: bool = False,
    view_name: str = "left",
) -> tuple[np.ndarray, np.ndarray, tuple[int, int, int, int]]:
    """Compute tight foreground bbox from solid pixels, strip chroma/gray halos, and dilate pure edge colors outward."""
    h, w = rgba.shape[:2]
    a = rgba[:, :, 3]
    fg = a >= 0.92
    if not np.any(fg):
        fg = a >= 0.65
    if not np.any(fg):
        return rgba[:, :, :3].copy(), a.copy(), (0, 0, w - 1, h - 1)
    ys, xs = np.where(fg)
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())

    rgb = rgba[:, :, :3].copy()
    valid = a >= 0.94
    if np.sum(valid) < 64:
        valid = a >= 0.65

    # Estimate studio border background chromaticity from exterior transparent/edge pixels
    ext_mask = a < 0.08
    if np.sum(ext_mask) >= 32:
        bg_rgb = np.median(rgb[ext_mask], axis=0)
    else:
        border = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0)
        bg_rgb = np.median(border, axis=0)
    bg_lum = float(0.2126 * bg_rgb[0] + 0.7152 * bg_rgb[1] + 0.0722 * bg_rgb[2])

    if strip_floor_shadow and bg_lum > 0.80:
        mx_s = rgb.max(axis=2)
        mn_s = rgb.min(axis=2)
        sat_s = (mx_s - mn_s) / np.maximum(mx_s, 1e-4)
        lum_s = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
        # Strip exterior-connected neutral floor cast shadow (e.g. top-view bike/scooter gray ovals & tire shadows)
        sh_upper = 0.90 if is_white_body else min(0.95, bg_lum - 0.02)
        sh_cand = valid & (sat_s <= 0.08) & (lum_s >= 0.62) & (lum_s <= sh_upper)
        ext0 = ~valid
        seed_m = sh_cand & (
            np.pad(ext0[:-1, :], ((1, 0), (0, 0)))
            | np.pad(ext0[1:, :], ((0, 1), (0, 0)))
            | np.pad(ext0[:, :-1], ((0, 0), (1, 0)))
            | np.pad(ext0[:, 1:], ((0, 0), (0, 1)))
        )
        ys_sh, xs_sh = np.where(seed_m)
        if len(ys_sh) > 0:
            sh_vis = np.zeros((h, w), dtype=bool)
            sq: deque[tuple[int, int]] = deque()
            for sy, sx in zip(ys_sh.tolist(), xs_sh.tolist()):
                sh_vis[sy, sx] = True
                sq.append((sx, sy))
            while sq:
                px, py = sq.popleft()
                valid[py, px] = False
                for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                    if 0 <= nx < w and 0 <= ny < h and sh_cand[ny, nx] and not sh_vis[ny, nx]:
                        if abs(float(lum_s[ny, nx]) - float(lum_s[py, px])) <= 0.07:
                            sh_vis[ny, nx] = True
                            sq.append((nx, ny))
        if np.any(valid):
            ys_v, xs_v = np.where(valid)
            y0, y1 = int(ys_v.min()), int(ys_v.max())
            x0, x1 = int(xs_v.min()), int(xs_v.max())

    if is_white_body and view_name == "top" and np.any(valid):
        # Fill small enclosed alpha pinholes (e.g. truck flatbed ribs) BEFORE border erosion so holes don't grow dark
        ext_h = ~valid
        h_vis = np.zeros((h, w), dtype=bool)
        hq_e: deque[tuple[int, int]] = deque()
        for xx in range(w):
            for yy in (0, h - 1):
                if ext_h[yy, xx] and not h_vis[yy, xx]:
                    h_vis[yy, xx] = True
                    hq_e.append((xx, yy))
        for yy in range(1, h - 1):
            for xx in (0, w - 1):
                if ext_h[yy, xx] and not h_vis[yy, xx]:
                    h_vis[yy, xx] = True
                    hq_e.append((xx, yy))
        while hq_e:
            px, py = hq_e.popleft()
            for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                if 0 <= nx < w and 0 <= ny < h and ext_h[ny, nx] and not h_vis[ny, nx]:
                    h_vis[ny, nx] = True
                    hq_e.append((nx, ny))
        int_pinholes = ext_h & (~h_vis)
        if np.any(int_pinholes):
            p_vis = np.zeros((h, w), dtype=bool)
            pys, pxs = np.where(int_pinholes)
            for sy, sx in zip(pys.tolist(), pxs.tolist()):
                if p_vis[sy, sx]:
                    continue
                pq: deque[tuple[int, int]] = deque([(sx, sy)])
                p_vis[sy, sx] = True
                comp: list[tuple[int, int]] = []
                rim_cols: list[np.ndarray] = []
                while pq:
                    px, py = pq.popleft()
                    comp.append((px, py))
                    for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                        if 0 <= nx < w and 0 <= ny < h:
                            if int_pinholes[ny, nx] and not p_vis[ny, nx]:
                                p_vis[ny, nx] = True
                                pq.append((nx, ny))
                            elif valid[ny, nx]:
                                rim_cols.append(rgb[ny, nx])
                if len(comp) <= 400 and rim_cols:
                    fill_col = np.median(np.asarray(rim_cols, dtype=np.float32), axis=0)
                    if float(0.2126 * fill_col[0] + 0.7152 * fill_col[1] + 0.0722 * fill_col[2]) > 0.50:
                        for px, py in comp:
                            valid[py, px] = True
                            rgb[py, px] = fill_col

    if strip_interior_holes:
        valid = _strip_interior_backdrop_holes(
            valid,
            rgb,
            bg_rgb,
            (x0, y0, x1, y1),
            is_white_body=is_white_body,
            view_name=view_name,
        )

    eff_erode = int(erode_px)
    valid_dark = None
    if chroma_dehalo and eff_erode > 2:
        v2 = _erode4(valid, 2)
        if np.sum(v2) >= 128:
            mx2 = rgb.max(axis=2)
            mn2 = rgb.min(axis=2)
            sat2 = (mx2 - mn2) / np.maximum(mx2, 1e-4)
            lum2 = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
            # Preserve clean dark trim (lower black bumpers/diffusers/window gaskets) against deep halo erosion
            valid_dark = v2 & (lum2 < 0.22) & (sat2 < 0.22)
    while eff_erode > 0:
        eroded = _erode4(valid, eff_erode)
        if np.sum(eroded) >= 128:
            valid = eroded
            break
        eff_erode = eff_erode // 2

    if strip_white_edge or chroma_dehalo:
        deep = _erode4(valid, 8 if chroma_dehalo else 4)
        rim = valid & (~deep)
        mx = rgb.max(axis=2)
        mn = rgb.min(axis=2)
        sat = (mx - mn) / np.maximum(mx, 1e-4)
        lum = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]

        halo = np.zeros_like(rim)
        if strip_white_edge:
            halo |= rim & (mn > 0.44) & (sat < 0.18)
        if chroma_dehalo:
            # Strip studio neutral/milky-gray JPEG halo rings matching background tint
            bg_dist = np.linalg.norm(rgb - bg_rgb[None, None, :], axis=2)
            neutral_halo = rim & (sat < 0.18) & (bg_dist < 0.34) & (lum > max(0.24, bg_lum - 0.55))
            if not strip_white_edge:
                # Even on white/cream paint, reject mid-gray milky fringes darker than clean white/cream paint
                neutral_halo &= (lum < 0.78) & (sat < 0.10)
            halo |= neutral_halo
        if np.sum(valid & (~halo)) >= 64:
            valid = valid & (~halo)

    if chroma_dehalo:
        # Decontaminate remaining 3px outer border by propagating pure interior pixels over it
        core = _erode4(valid, 3)
        if np.sum(core) >= 64:
            valid = core
        if valid_dark is not None:
            valid = valid | valid_dark

    cur_rgb, cur_mask = _dilate8(valid, rgb, dilate_px)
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


def _pack_hidden_tris(tri_pts: np.ndarray, tris: np.ndarray, facing: np.ndarray, rect: tuple[float, float, float, float], pad: float = 0.0016):
    """UVs of the triangles hidden from their own view, each patch flat in its own place of `rect`.

    They used to share one side-view projection: a wall facing front or up collapsed to a line there and showed up as
    stripes, and both walls of a crate wrote over each other.
    """
    root = list(range(len(tris)))

    def find(i: int) -> int:
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i

    by_edge: dict[tuple[int, int, int], int] = {}
    for i, ((a, b, c), f) in enumerate(zip(tris.tolist(), facing.tolist())):
        for e0, e1 in ((a, b), (b, c), (c, a)):
            j = by_edge.setdefault((min(e0, e1), max(e0, e1), f), i)
            root[find(i)] = find(j)
    patches: dict[int, list[int]] = {}
    for i in range(len(tris)):
        patches.setdefault(find(i), []).append(i)
    # Image right and up of each view, so that text and the normal map keep their handedness
    axes = {"front": (0, 1, 1, 1), "rear": (0, -1, 1, 1), "left": (2, -1, 1, 1), "right": (2, 1, 1, 1), "top": (2, -1, 0, -1), "bottom": (2, -1, 0, 1)}
    flat = []
    for ids in patches.values():
        ax_u, sg_u, ax_v, sg_v = axes[VIEW_NAMES[int(facing[ids[0]])]]
        p = np.stack([tri_pts[ids][:, :, ax_u] * sg_u, tri_pts[ids][:, :, ax_v] * sg_v], axis=-1)
        p = p - p.reshape(-1, 2).min(axis=0)
        flat.append((ids, p, p.reshape(-1, 2).max(axis=0)))
    flat.sort(key=lambda f: -float(f[2][1]))
    u0, u1, v0, v1 = rect
    scale = 0.5  # atlas widths per metre
    while True:
        at, x, y, row = [], u0, v0, 0.0
        for _ids, _p, (w, h) in flat:
            if x + w * scale > u1 and x > u0:
                x, y, row = u0, y + row + pad, 0.0
            at.append((x, y))
            x, row = x + w * scale + pad, max(row, float(h) * scale)
            if x - pad > u1 or y + row > v1:
                break
        if len(at) == len(flat) and x - pad <= u1 and y + row <= v1:
            break
        scale *= 0.93
        if scale < 1e-4:  # more patches than the gutters leave room for: let them touch
            pad, scale = pad * 0.5, 0.5
    out = np.zeros((len(tris), 3, 2), dtype=np.float32)
    for (ids, p, _wh), xy in zip(flat, at):
        out[ids] = p * scale + np.array(xy, dtype=np.float32)
    return out


def assign_6panel_uvs(verts: np.ndarray, tris: np.ndarray, lo: np.ndarray | None = None, hi: np.ndarray | None = None):
    """Build smooth contiguous 6-panel + crevice UV charts per triangle corner (eliminates Smart-UV micro-confetti).

    Inputs:
      verts: (V, 3) float32 Three.js vertex positions
      tris:  (F, 3) int32 triangle indices into verts
    Returns:
      corner_uvs: (F, 3, 2) float32 Blender bottom-up UV coordinates in [0..1]
      zbufs: dict of depth buffers computed over the full mesh
      order: (F,) triangle order to bake in: where two share a texel, the one the view sees is written last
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

    # Re-route deeply occluded cavities into "crevice" chart (#6) while keeping shallow bumper indents sharp
    max_span = float(max(hi - lo))
    occ_tol = max(0.145, 0.065 * max_span)
    facing_idx = chart_idx.copy()
    tri_depth = np.zeros(n_f, dtype=np.float32)
    for ci, vn in enumerate(VIEW_NAMES):
        sel = chart_idx == ci
        if not np.any(sel):
            continue
        uc, vc, dc, _ = _view_coords_and_depth(centroids[sel], lo, hi, vn)
        tri_depth[sel] = dc
        z_ref = _depth_sample_min(zbufs[vn], uc, vc)
        occluded = (dc > z_ref + occ_tol) | (z_ref >= 1e5)
        if max_span > 5.0:
            # A truck's box above its cab, only partly covered, would share the texels of the windscreen in front of it
            uk, vk, dk, _ = _view_coords_and_depth(verts[tris[sel]], lo, hi, vn)
            z_k = _depth_sample_min(zbufs[vn], uk.ravel(), vk.ravel()).reshape(uk.shape)
            occluded |= ((dk > z_k + 0.60) & (z_k < 1e5)).any(axis=1)
        sel_idx = np.where(sel)[0]
        chart_idx[sel_idx[occluded]] = 6

    # Project each triangle's 3 corners cleanly into its assigned UV chart rectangle
    corner_uvs = np.zeros((n_f, 3, 2), dtype=np.float32)
    tri_pts = verts[tris]  # (F, 3, 3)

    for ci, vn in enumerate(VIEW_NAMES):
        sel = chart_idx == ci
        if not np.any(sel):
            continue
        u0, u1, v0_c, v1_c = _VEHICLE_CHARTS[vn]
        pts_c = tri_pts[sel]  # (K, 3, 3)
        uu, vv, _, _ = _view_coords_and_depth(pts_c, lo, hi, vn)
        # Note: uu, vv are [0..1] where vv=0 is image TOP; Blender UV v=1 is TOP!
        cu = u0 + np.clip(uu, 0.0, 1.0) * (u1 - u0)
        cv = v0_c + (1.0 - np.clip(vv, 0.0, 1.0)) * (v1_c - v0_c)
        corner_uvs[sel, :, 0] = cu
        corner_uvs[sel, :, 1] = cv
    hidden = np.where(chart_idx == 6)[0]
    if len(hidden):
        corner_uvs[hidden] = _pack_hidden_tris(tri_pts[hidden], tris[hidden], facing_idx[hidden], _VEHICLE_CHARTS["crevice"])

    return corner_uvs, zbufs, np.argsort(-tri_depth, kind="stable")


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

    # Guarantee sliver / edge-on triangles still mark their centroid texel so zero triangles fall outside `cov`
    cx_tri = np.clip(np.round((x0 + x1 + x2) / 3.0).astype(np.int32), 0, res - 1)
    cy_tri = np.clip(np.round((y0 + y1 + y2) / 3.0).astype(np.int32), 0, res - 1)
    missed = ~cov[cy_tri, cx_tri]
    if np.any(missed):
        m_idx = np.where(missed)[0]
        m_px = cx_tri[m_idx]
        m_py = cy_tri[m_idx]
        i0m, i1m, i2m = t0[m_idx], t1[m_idx], t2[m_idx]
        P[m_py, m_px] = (verts[i0m] + verts[i1m] + verts[i2m]) / 3.0
        mnrm = normals[i0m] + normals[i1m] + normals[i2m]
        mnrm /= np.maximum(np.linalg.norm(mnrm, axis=1, keepdims=True), 1e-8)
        N[m_py, m_px] = mnrm
        cov[m_py, m_px] = True
        if tags_out is not None:
            tags_out[m_py, m_px] = part_tags[i0m]
        if fabs_out is not None:
            fabs_out[m_py, m_px] = fab_tags[i0m]
        if ao_out is not None:
            ao_out[m_py, m_px] = np.clip((vert_ao[i0m] + vert_ao[i1m] + vert_ao[i2m]) / 3.0, 0.35, 1.0)
        if fb_out is not None:
            fb_out[m_py, m_px] = np.clip((fallback_vcols[i0m] + fallback_vcols[i1m] + fallback_vcols[i2m]) / 3.0, 0.0, 1.0)

    if fab_tags is not None:
        return P, N, cov, tags_out, ao_out, fb_out, fabs_out
    return P, N, cov, tags_out, ao_out, fb_out


def _dilate_atlas(
    rgb: np.ndarray,
    cov: np.ndarray,
    iters: int = 12,
    fill_bg: np.ndarray | None = None,
) -> np.ndarray:
    """Extend valid UV texels outward into gutter pixels so bilinear mipmaps have no seam halos or black voids."""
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
    if fill_bg is not None and np.any(~mask):
        out = np.where(mask[:, :, None], out, fill_bg[None, None, :])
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


FINISH_CLEARCOAT_CALIBRATION = {
    "metallic": {"rough": 0.18, "metal": 0.22, "r_min": 0.14, "r_max": 0.24, "m_min": 0.15, "m_max": 0.30},
    "pearl": {"rough": 0.18, "metal": 0.11, "r_min": 0.16, "r_max": 0.24, "m_min": 0.06, "m_max": 0.15},
    "solid": {"rough": 0.26, "metal": 0.02, "r_min": 0.22, "r_max": 0.32, "m_min": 0.00, "m_max": 0.06},
    "matte": {"rough": 0.68, "metal": 0.06, "r_min": 0.62, "r_max": 0.76, "m_min": 0.02, "m_max": 0.12},
}


def bake_hard_surface_pbr(
    kind: str,
    base_hex: str | None = None,
    size: int = 512,
    quality_albedo: int = 90,
) -> dict[str, bytes]:
    """Generate clean procedural PBR WebP maps for Blender Hard-Surface vehicle components (tires, rims, rotors, trim)."""
    rng = np.arange(size, dtype=np.float32)
    yy, xx = np.meshgrid(rng / max(1, size - 1), rng / max(1, size - 1), indexing="ij")

    if kind == "tire":
        tread = 0.5 + 0.5 * np.sin(xx * 96.0 * np.pi) * np.cos(yy * 48.0 * np.pi)
        col = np.array([0.065, 0.068, 0.074], dtype=np.float32)[None, None, :] + 0.018 * tread[..., None]
        rough = np.full((size, size), 0.78, dtype=np.float32) - 0.04 * tread
        metal = np.full((size, size), 0.03, dtype=np.float32)
        ao = 0.84 + 0.16 * tread
        nrm_u8 = _normal_from_height(tread, strength=1.2)
    elif kind == "rotor":
        dx = xx - 0.5
        dy = yy - 0.5
        rad = np.sqrt(dx * dx + dy * dy)
        ang = np.arctan2(dy, dx)
        brushed = 0.5 + 0.5 * np.sin(rad * 180.0 * np.pi)
        holes = ((np.sin(rad * 36.0 * np.pi) > 0.72) & (np.cos(ang * 18.0) > 0.72)).astype(np.float32)
        col = np.array([0.62, 0.64, 0.67], dtype=np.float32)[None, None, :] * (1.0 - 0.55 * holes[..., None] + 0.06 * brushed[..., None])
        rough = np.clip(0.24 + 0.06 * brushed + 0.35 * holes, 0.16, 0.68)
        metal = np.where(holes > 0.5, 0.35, 0.90).astype(np.float32)
        ao = 1.0 - 0.45 * holes
        nrm_u8 = _normal_from_height(brushed * 0.4 - holes, strength=1.1)
    elif kind == "rim":
        base = _hex_to_rgb01(base_hex)
        if base is None:
            base = np.array([0.68, 0.70, 0.74], dtype=np.float32)
        sheen = 0.5 + 0.5 * np.sin((xx + yy) * 40.0 * np.pi)
        col = np.clip(base[None, None, :] * (0.96 + 0.06 * sheen[..., None]), 0.0, 1.0)
        rough = np.full((size, size), 0.20, dtype=np.float32)
        metal = np.full((size, size), 0.86, dtype=np.float32)
        ao = np.full((size, size), 0.95, dtype=np.float32)
        nrm_u8 = _normal_from_height(sheen * 0.2, strength=0.35)
    else:
        base = _hex_to_rgb01(base_hex)
        if base is None:
            base = np.array([0.11, 0.12, 0.13], dtype=np.float32)
        col = np.broadcast_to(base[None, None, :], (size, size, 3)).copy()
        rough = np.full((size, size), 0.68, dtype=np.float32)
        metal = np.full((size, size), 0.06, dtype=np.float32)
        ao = np.full((size, size), 0.90, dtype=np.float32)
        nrm_u8 = np.full((size, size, 3), 128, dtype=np.uint8)
        nrm_u8[:, :, 2] = 255

    alb_u8 = np.clip(col * 255.0 + 0.5, 0, 255).astype(np.uint8)
    orm_u8 = np.clip(np.stack([ao, rough, metal], axis=-1) * 255.0 + 0.5, 0, 255).astype(np.uint8)
    return {
        "albedo": encode_webp_bytes(alb_u8, quality=quality_albedo, sharp_yuv=True),
        "orm": encode_webp_bytes(orm_u8, quality=88, sharp_yuv=False),
        "normal": encode_webp_bytes(nrm_u8, quality=88, sharp_yuv=False),
    }


def _white_panel_share(rgba) -> float:
    """Share of a side sheet's own pixels (backdrop excluded) that are plain white, below the seat and above the axles."""
    h = rgba.shape[0]
    band = rgba[int(h * 0.42) : int(h * 0.80)]
    fg = band[:, :, 3] >= 0.90
    mx, mn = band[:, :, :3].max(axis=2), band[:, :, :3].min(axis=2)
    return float((fg & (mn > 0.70) & (mx - mn < 0.10)).sum() / max(1, fg.sum()))


def _nearest_seen_rgb(pts: np.ndarray, nrms: np.ndarray, rgb: np.ndarray, seen: np.ndarray, want: np.ndarray, walls: bool = False) -> np.ndarray:
    """Colour of the closest surface the sheet shows, for the texels in `want`: first of walls lying the same way, over
    growing boxes, averaged over four shifted grids so that the boxes leave no edges. `walls`: large flat sides (a truck's
    box) take their own plane's median colour, so a few cab texels at the edge do not spread over them."""
    src, dst = np.where(seen)[0], np.where(want)[0]
    if len(src) > 400000:
        src = src[:: len(src) // 400000 + 1]
    out = np.zeros((len(dst), 3), dtype=np.float32)
    if not len(src) or not len(dst):
        return out
    axis = np.abs(nrms).argmax(axis=1)
    side = axis * 2 + (nrms[np.arange(len(nrms)), axis] > 0)
    steps = [(0.04, True), (0.08, True), (0.16, True), (0.32, True), (0.32, False), (0.7, True), (1.5, False), (50.0, False)]
    if walls:
        steps[:0] = [(1.2, "wall"), (3.0, "wall")]
    lum = rgb[src] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    total = np.zeros(len(dst), dtype=np.float32)
    for shift in ((0.0, 0.0, 0.0), (0.5, 0.5, 0.0), (0.5, 0.0, 0.5), (0.0, 0.5, 0.5)):
        todo = np.ones(len(dst), dtype=bool)
        for box, same_way in steps:
            q = np.where(todo)[0]
            if not len(q):
                break
            both = np.concatenate([src, dst[q]])
            size = np.full((len(both), 3), box, dtype=np.float32)
            if same_way == "wall":
                size[np.arange(len(both)), axis[both]] = 0.15
            cell = np.floor(pts[both] / size + np.array(shift)).astype(np.int64) + 5000
            key = ((cell[:, 0] * 10007 + cell[:, 1]) * 10007 + cell[:, 2]) * 6 + (side[both] if same_way == "wall" else axis[both] if same_way else 0)
            _, inv = np.unique(key, return_inverse=True)
            inv = inv.ravel()
            i_src, i_dst = inv[: len(src)], inv[len(src) :]
            n = np.bincount(i_src, minlength=int(inv.max()) + 1)
            got = n[i_dst] >= 12
            if not got.any():
                continue
            if same_way == "wall":
                mean = rgb[src[np.lexsort((lum, i_src))[np.minimum(np.cumsum(n) - n + n // 2, len(src) - 1)]]]
            else:
                mean = np.stack([np.bincount(i_src, weights=rgb[src, c], minlength=len(n)) for c in range(3)], axis=1) / np.maximum(n, 1)[:, None]
            out[q[got]] += mean[i_dst[got]].astype(np.float32)
            total[q[got]] += 1.0
            todo[q[got]] = False
    return out / np.maximum(total, 1.0)[:, None]


def _stamp_livery(rgb: np.ndarray, pts: np.ndarray, nrms: np.ndarray, lo: np.ndarray, hi: np.ndarray, zbufs: dict, stem: str) -> np.ndarray:
    """Lay `livery/<stem>_<view>.png` (same frame as the sheet view) over the paint: vinyl lettering and frosted film stay
    sharp and in their own colour, where the sheet blending would mix two views or take red on white for a stain."""
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    shade = np.where(lum > 0.50, np.clip(lum / 0.90, 0.75, 1.0), 1.0)[:, None]
    for vn in ("left", "right", "rear", "front"):
        path = Path(__file__).resolve().parent / "livery" / f"{stem}_{vn}.png"
        if not path.exists():
            continue
        u, v, depth, vdir = _view_coords_and_depth(pts, lo, hi, vn)
        on = ((nrms @ vdir) > {"front": 0.12, "rear": 0.60}.get(vn, 0.30)) & (depth <= _depth_sample_min(zbufs[vn], u, v) + 0.12)
        px = _bilinear_sample(load_rgba(path), u, v)
        a = np.where(on, px[:, 3], 0.0)[:, None]
        rgb = rgb * (1.0 - a) + px[:, :3] * shade * a
    return rgb.astype(np.float32)


def project_vehicle_6view(
    verts: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    tris: np.ndarray,
    views_dir: Path,
    zbufs: dict[str, np.ndarray] | None = None,
    albedo_size: int = 2048,
    map_size: int = 2048,
    body_hex: str | None = None,
    finish: str = "solid",
    paintpbr_maps: dict[str, np.ndarray] | None = None,
    debug_dir: Path | None = None,
    proj_lo: np.ndarray | None = None,
    proj_hi: np.ndarray | None = None,
    open_top: bool = False,
    is_bicycle: bool = False,
    livery: str | None = None,
    race_livery: bool = False,  # white and several colours: neither glare nor a one-colour scooter
) -> dict[str, bytes]:
    """Project 6 eroded-clean orthographic views blended with PaintPBR / OEM fallback and calibrated clearcoat ORM.

    - Primary facing pixels (`dot(N, view) >= 0.55`) get studio multi-view ortho sharpness
      with aggressive border erosion + chroma halo decontamination (zero gray edge bleed).
    - Grazing / occluded faces (`dot(N, view) < 0.55` or low visibility weight) blend smoothly
      into PaintPBR maps (if supplied) or clean OEM base paint, reserving dark underbody color
      exclusively for genuine chassis undercarriages.
    - Calibrates ORM roughness & metalness to `finish` (`metallic` / `pearl` / `matte` / `solid`)
      matching `assets_vehicles.js` clearcoat thresholds (`smoothstep(0.62, 0.30, roughness)`).
    """
    verts = np.asarray(verts, dtype=np.float32)
    normals = np.asarray(normals, dtype=np.float32)
    uvs = np.asarray(uvs, dtype=np.float32)
    tris = np.asarray(tris, dtype=np.int32)

    lo = np.asarray(proj_lo, dtype=np.float32) if proj_lo is not None else verts.min(axis=0)
    hi = np.asarray(proj_hi, dtype=np.float32) if proj_hi is not None else verts.max(axis=0)

    body_c = _hex_to_rgb01(body_hex)
    # Override mismatched spec paint when input studio views show a strongly distinct saturated paint (e.g. blue VF8)
    raw_views: dict[str, np.ndarray] = {}
    for vn in VIEW_NAMES:
        vp = Path(views_dir) / f"{vn}.png"
        if vp.exists():
            raw_views[vn] = normalize_view_orientation(load_rgba(vp), vn)

    left_raw = raw_views.get("left")
    if left_raw is not None:
        l_m = left_raw[:, :, 3] >= 0.90
        if int(np.sum(l_m)) >= 120:
            l_rgb = left_raw[:, :, :3][l_m]
            l_mx, l_mn = l_rgb.max(axis=1), l_rgb.min(axis=1)
            l_sat = (l_mx - l_mn) / np.maximum(l_mx, 1e-4)
            l_lum = 0.2126 * l_rgb[:, 0] + 0.7152 * l_rgb[:, 1] + 0.0722 * l_rgb[:, 2]
            sat_fg = l_rgb[(l_sat > 0.28) & (l_lum > 0.06) & (l_lum < 0.88)]
            if len(sat_fg) >= max(120, int(len(l_rgb) * 0.20)):
                inp_c = np.median(sat_fg, axis=0).astype(np.float32)
                if body_c is None or float(np.linalg.norm(inp_c - body_c)) > 0.34:
                    body_c = inp_c

    is_white_body = False
    is_colored_body = False
    b_lum = 0.0
    b_sat = 0.0
    if body_c is not None:
        b_lum = float(0.2126 * body_c[0] + 0.7152 * body_c[1] + 0.0722 * body_c[2])
        b_chroma = float(body_c.max() - body_c.min())
        b_sat = float(b_chroma / max(float(body_c.max()), 1e-4))
        is_white_body = b_lum > 0.72 and b_sat < 0.14
        is_colored_body = b_chroma > 0.12 and b_sat > 0.22
    def _apron_cream_frac(arr: np.ndarray | None, is_left: bool) -> float:
        if arr is None:
            return 0.0
        fg_y, fg_x = np.where(arr[:, :, 3] >= 0.90)
        if len(fg_y) < 50:
            return 0.0
        y0, y1, x0, x1 = int(fg_y.min()), int(fg_y.max()), int(fg_x.min()), int(fg_x.max())
        if is_left:
            sub = arr[int(y0 + 0.44 * (y1 - y0)) : int(y0 + 0.78 * (y1 - y0)), int(x0 + 0.62 * (x1 - x0)) : int(x0 + 0.84 * (x1 - x0))]
        else:
            s1 = arr[int(y0 + 0.35 * (y1 - y0)) : int(y0 + 0.78 * (y1 - y0)), int(x0 + 0.18 * (x1 - x0)) : int(x0 + 0.38 * (x1 - x0))]
            s2 = arr[int(y0 + 0.35 * (y1 - y0)) : int(y0 + 0.78 * (y1 - y0)), int(x0 + 0.62 * (x1 - x0)) : int(x0 + 0.82 * (x1 - x0))]
            sub = np.concatenate([s1, s2], axis=1)
        m = sub[:, :, 3] >= 0.90
        if int(m.sum()) < 50:
            return 0.0
        rgb_s = sub[:, :, :3][m]
        mx_s, mn_s = rgb_s.max(axis=1), rgb_s.min(axis=1)
        sat_s = (mx_s - mn_s) / np.maximum(mx_s, 1e-4)
        lum_s = 0.2126 * rgb_s[:, 0] + 0.7152 * rgb_s[:, 1] + 0.0722 * rgb_s[:, 2]
        return float(((lum_s >= 0.68) & (lum_s <= 0.94) & (sat_s <= 0.22)).mean())

    w_span_pre = float(hi[0] - lo[0])
    has_two_tone_dark_2w = (
        (body_c is not None)
        # Dark paint, or any clearly coloured mid-tone (green/blue/red Cubs); never cream or white scooters
        and (b_lum < 0.28 or (b_lum < 0.70 and float(body_c.max() - body_c.min()) > 0.12))
        and (w_span_pre <= 1.2)
        and (_apron_cream_frac(raw_views.get("front"), False) >= 0.30)
        and (_apron_cream_frac(left_raw, True) >= (0.06 if b_lum < 0.28 else 0.03))
    )

    views = {}
    views_deep = {}
    view_paint_lums: dict[str, float] = {}
    for vn, rgba in raw_views.items():
        fg_m = rgba[:, :, 3] >= 0.90
        if np.any(fg_m):
            fg_rgb = rgba[:, :, :3][fg_m]
            fg_mx = fg_rgb.max(axis=1)
            fg_mn = fg_rgb.min(axis=1)
            fg_sat = (fg_mx - fg_mn) / np.maximum(fg_mx, 1e-4)
            fg_lum = 0.2126 * fg_rgb[:, 0] + 0.7152 * fg_rgb[:, 1] + 0.0722 * fg_rgb[:, 2]
            if is_colored_body:
                painted_fg = fg_rgb[fg_sat > 0.22]
            elif is_white_body:
                painted_fg = fg_rgb[(fg_sat < 0.20) & (fg_lum > 0.45) & (fg_lum < 0.95)]
            else:
                painted_fg = fg_rgb[(fg_sat < 0.24) & (fg_lum > 0.10) & (fg_lum < 0.80)]
            if len(painted_fg) >= 120:
                pl = 0.2126 * painted_fg[:, 0] + 0.7152 * painted_fg[:, 1] + 0.0722 * painted_fg[:, 2]
                view_paint_lums[vn] = float(np.median(pl))

    # Pairwise equalize left/right luminance to enforce clean L/R symmetry across side doors/fenders
    if "left" in view_paint_lums and "right" in view_paint_lums:
        lr_mid = 0.5 * (view_paint_lums["left"] + view_paint_lums["right"])
        if lr_mid > 0.08:
            for side_vn in ("left", "right"):
                r_lr = float(np.clip(lr_mid / max(view_paint_lums[side_vn], 0.05), 0.86, 1.16))
                arr_s = raw_views[side_vn].copy()
                arr_s[:, :, :3] = np.clip(arr_s[:, :, :3] * r_lr, 0.0, 1.0)
                raw_views[side_vn] = arr_s
                view_paint_lums[side_vn] = lr_mid

    ref_paint_lum = float(np.median(list(view_paint_lums.values()))) if len(view_paint_lums) >= 2 else 0.0
    # Coloured cab with a white cargo box (seen from above behind the cab): the box is no studio backdrop to strip away
    white_box = False
    if is_colored_body and float(hi[2] - lo[2]) > 5.55 and "top" in raw_views:
        t_a = raw_views["top"]
        t_ys, t_xs = np.where(t_a[:, :, 3] >= 0.92)
        if len(t_ys) > 500:
            tall = np.ptp(t_ys) > np.ptp(t_xs)
            along = (t_ys - t_ys.min()) / max(1, np.ptp(t_ys)) if tall else (t_xs - t_xs.min()) / max(1, np.ptp(t_xs))
            box_px = t_a[t_ys, t_xs, :3][(along > 0.45) & (along < 0.90)]
            white_box = float(np.mean((box_px.min(axis=1) > 0.60) & (np.ptp(box_px, axis=1) < 0.10))) > 0.60
    for vn, rgba in raw_views.items():
        # Harmonize exposure differences across studio angles (prevents C-pillar / trunk brightness steps)
        if ref_paint_lum > 0.08 and vn in view_paint_lums and view_paint_lums[vn] > 0.05:
            hi_r = 1.06 if (is_white_body and vn in ("front", "rear")) else 1.28
            ratio = float(np.clip(ref_paint_lum / view_paint_lums[vn], 0.78, hi_r))
            gain = 1.0 + 0.78 * (ratio - 1.0)
            rgba = rgba.copy()
            rgba[:, :, :3] = np.clip(rgba[:, :, :3] * gain, 0.0, 1.0)
        if has_two_tone_dark_2w and vn != "bottom":
            # On two-tone cubs (e.g. Dream II), use gentle erosion without dark shadow-edge flood over cream aprons
            er_p = 2
            er_d = 2
            dil_p = 20
            dehalo_p = False
        else:
            er_p = 12 if vn == "bottom" else (8 if vn in ("front", "rear") else 6)
            er_d = 16 if vn == "bottom" else 11
            dil_p = 16
            dehalo_p = True
        views[vn] = _prepare_view(
            rgba,
            erode_px=er_p,
            dilate_px=dil_p,
            strip_white_edge=(not is_white_body) and (not has_two_tone_dark_2w),
            chroma_dehalo=dehalo_p,
            strip_interior_holes=(vn != "bottom" and not white_box),
            strip_floor_shadow=(vn != "bottom" and not white_box),
            is_white_body=is_white_body,
            view_name=vn,
        )
        views_deep[vn] = _prepare_view(
            rgba,
            erode_px=er_d,
            dilate_px=dil_p,
            strip_white_edge=(not is_white_body) and (not has_two_tone_dark_2w),
            chroma_dehalo=dehalo_p,
            strip_interior_holes=(vn != "bottom" and not white_box),
            strip_floor_shadow=(vn != "bottom" and not white_box),
            is_white_body=is_white_body,
            view_name=vn,
        )

    if zbufs is None:
        zbufs = _build_depth_buffers(verts, tris, lo, hi, d_res=768)

    P, N, cov, _, _, _ = _rasterize_uv_atlas(verts, normals, uvs, tris, albedo_size)
    ys_cov, xs_cov = np.where(cov)
    pts = P[ys_cov, xs_cov]
    nrms = N[ys_cov, xs_cov]
    w_span = float(hi[0] - lo[0])
    h_span = max(float(hi[1] - lo[1]), 0.1)
    z_span = max(float(hi[2] - lo[2]), 0.1)
    # Behind the bars and this high up, a two-wheeler's dark or brown pixels are its saddle: keep the sides too
    saddle_high = (pts[:, 1] >= lo[1] + 0.68 * h_span) & (pts[:, 2] < 0.05)
    is_heavy_commercial = (z_span > 5.55) or (h_span > 2.25) or (w_span > 2.22)
    on_cab_front = pts[:, 2] >= (hi[2] - 0.28 * z_span)

    is_crevice_uv = (xs_cov >= int(albedo_size * 0.67)) & (ys_cov >= int(albedo_size * 0.66))

    behind = np.zeros(len(ys_cov), dtype=bool)  # turned to a view, but something stands in front of it there
    acc_rgb = np.zeros((len(ys_cov), 3), dtype=np.float32)
    acc_w = np.zeros(len(ys_cov), dtype=np.float32)
    soft_rgb = np.zeros((len(ys_cov), 3), dtype=np.float32)
    soft_w = np.zeros(len(ys_cov), dtype=np.float32)
    soft_any_rgb = np.zeros((len(ys_cov), 3), dtype=np.float32)
    soft_any_w = np.zeros(len(ys_cov), dtype=np.float32)
    max_span = float(max(hi - lo))
    depth_tol = max(0.06, 0.024 * max_span)

    for vn, (img_rgb, img_a, (x0, y0, x1, y1)) in views.items():
        ih, iw = img_rgb.shape[:2]
        u, v, depth, vdir = _view_coords_and_depth(pts, lo, hi, vn)
        su = (x0 + np.clip(u, 0.0, 1.0) * max(1, x1 - x0)) / max(1, iw - 1)
        sv = (y0 + np.clip(v, 0.0, 1.0) * max(1, y1 - y0)) / max(1, ih - 1)

        z_ref = _depth_sample_min(zbufs[vn], u, v)
        vis = (depth <= z_ref + depth_tol) & (z_ref < 1e5)
        seen = vis | (~is_crevice_uv)  # hidden patches have their own texels: only what the view does see of them

        if vn == "top" and w_span > 1.2:
            # Thin pickup beds lost some of their upper skin: there the lower one is what shows from above, not underbody
            seen_back = (nrms[:, 1] < -0.75) & (depth <= z_ref + 0.008) & (z_ref < 1e5) & (pts[:, 1] > lo[1] + 0.25 * h_span)
            nrms = np.where(seen_back[:, None], -nrms, nrms)
        # Strict dot(N, view) >= 0.55 cutoff eliminates edge bleed on grazing faces
        ndot = nrms @ vdir
        if vn == "bottom":
            # Bottom photo ONLY maps to flat chassis undersides (never upward/angled visible bumper bevels)
            bottom_zone = (ndot >= 0.78) & (pts[:, 1] < lo[1] + 0.16 * h_span)
            facing = np.where(bottom_zone, np.clip((ndot - 0.78) / 0.22, 0.0, 1.0) ** 1.35, 0.0)
        else:
            facing = np.where(ndot >= 0.55, np.clip((ndot - 0.55) / 0.45, 0.0, 1.0) ** 1.35, 0.0)
        behind |= (facing > 0.0) & (~vis)
        samp_a = _bilinear_sample(img_a, su, sv)
        view_bias = 0.68 if vn == "top" else (0.45 if vn == "bottom" else 1.0)
        w = np.where(vis, facing * samp_a * view_bias, 0.0)

        samp_rgb = _bilinear_sample(img_rgb, su, sv)
        if vn == "top":
            # Under the pillion overhang too, where the step itself is hidden
            top_rgb, top_seen = samp_rgb.copy(), (samp_a > 0.6) & (vis | (nrms[:, 1] > 0.45))
        if is_white_body and (w_span < 0.95) and (vn in ("front", "rear")):
            # Do not project front/rear black rubber tires onto the white inner legshield behind stripped 2W wheels
            s_mx = samp_rgb.max(axis=1)
            s_mn = samp_rgb.min(axis=1)
            s_sat = (s_mx - s_mn) / np.maximum(s_mx, 1e-4)
            s_lum = 0.2126 * samp_rgb[:, 0] + 0.7152 * samp_rgb[:, 1] + 0.0722 * samp_rgb[:, 2]
            in_tire_corridor = (
                (np.abs(pts[:, 0]) < 0.115)
                & (pts[:, 1] < lo[1] + 0.44 * h_span)
                & (pts[:, 2] < hi[2] - 0.12)
                & (pts[:, 2] > lo[2] + 0.12)
                & (s_sat < 0.20)
                & (s_lum < 0.40)
            )
            w = np.where(in_tire_corridor, w * 0.04, w)
        acc_rgb += samp_rgb * w[:, None]
        acc_w += w

        # Secondary deep-eroded soft projection preserves dark curved bumpers without yellow/gray bleed
        if vn == "bottom":
            continue
        d_rgb, d_a, (dx0, dy0, dx1, dy1) = views_deep[vn]
        dh, dw = d_rgb.shape[:2]
        dsu = (dx0 + np.clip(u, 0.0, 1.0) * max(1, dx1 - dx0)) / max(1, dw - 1)
        dsv = (dy0 + np.clip(v, 0.0, 1.0) * max(1, dy1 - dy0)) / max(1, dh - 1)
        if vn == "top":
            # Keep top view overhang paint off lower bumper skirts
            top_ok = (ndot >= 0.38) & (pts[:, 1] > lo[1] + 0.32 * h_span)
            soft_f = np.where(top_ok & (ndot < 0.55), np.clip((ndot - 0.38) / 0.17, 0.0, 1.0), 0.0)
            uw = np.where(top_ok & seen, np.clip(ndot, 0.0, 1.0) * _bilinear_sample(d_a, dsu, dsv) * view_bias, 0.0)
        else:
            soft_lo = 0.08 if has_two_tone_dark_2w else 0.18
            soft_f = np.where((ndot >= soft_lo) & (ndot < 0.55), np.clip((ndot - soft_lo) / (0.55 - soft_lo), 0.0, 1.0), 0.0)
            uw = np.where((ndot >= (0.12 if has_two_tone_dark_2w else 0.22)) & seen, np.clip(ndot, 0.0, 1.0) * _bilinear_sample(d_a, dsu, dsv) * view_bias, 0.0)
        sw = np.where(vis, soft_f * _bilinear_sample(d_a, dsu, dsv) * view_bias, 0.0)
        d_samp = _bilinear_sample(d_rgb, dsu, dsv)
        soft_rgb += d_samp * sw[:, None]
        soft_w += sw
        if vn in ("front", "rear"):
            uw = uw * 1.4
        soft_any_rgb += d_samp * uw[:, None]
        soft_any_w += uw

    # Prepare PaintPBR & OEM fallback RGB on grazing/occluded pixels instead of gray halo or zebra bumper stripes
    oem_base = body_c if body_c is not None else np.array([0.48, 0.50, 0.54], dtype=np.float32)
    under_c = np.array([0.085, 0.090, 0.098], dtype=np.float32)
    is_genuine_underbody = (
        ((nrms[:, 1] < -0.55) & (pts[:, 1] < lo[1] + 0.15 * h_span))
        | ((nrms[:, 1] < -0.72) & (pts[:, 1] < lo[1] + 0.42 * h_span))
    )
    is_lower_trim_zone = pts[:, 1] < (lo[1] + 0.28 * h_span)

    has_soft = soft_w > 0.02
    soft_samp = np.where(
        has_soft[:, None],
        soft_rgb / np.maximum(soft_w[:, None], 1e-6),
        soft_any_rgb / np.maximum(soft_any_w[:, None], 1e-6),
    )
    has_soft_any = has_soft | (soft_any_w > 0.05)
    smx = soft_samp.max(axis=1)
    smn = soft_samp.min(axis=1)
    ssat = (smx - smn) / np.maximum(smx, 1e-4)
    slum = 0.2126 * soft_samp[:, 0] + 0.7152 * soft_samp[:, 1] + 0.0722 * soft_samp[:, 2]
    is_soft_dark_trim = has_soft_any & (ssat < 0.20) & (slum < 0.28)
    if is_white_body or b_lum > 0.58:
        # On white/bright scooters and cars, prevent upper curved fairing edges from catching dark tire/backdrop shadows
        is_soft_dark_trim = is_soft_dark_trim & (pts[:, 1] < lo[1] + 0.42 * h_span)
    # Clamp chalky white specular/backdrop bleed inside soft_samp on non-white lower bumper/body regions
    if (not is_white_body) and (not has_two_tone_dark_2w):
        soft_lim = 0.46 if b_lum < 0.28 else (0.56 if is_colored_body else 0.70)
        soft_glare = has_soft_any & (ssat < 0.18) & (slum > soft_lim)
        if is_heavy_commercial:
            soft_glare &= on_cab_front
        glare_fill = np.where(is_lower_trim_zone[:, None], under_c[None, :], oem_base[None, :])
        soft_samp = np.where(soft_glare[:, None], glare_fill, soft_samp)

    # Smoothly transition downward-angled lower bumper bevels onto soft view colors instead of bright paint bleed
    if (not is_white_body) and (not has_two_tone_dark_2w):
        is_lower_skirt_dark = (pts[:, 1] < lo[1] + 0.17 * h_span) & (nrms[:, 1] < 0.15)
    else:
        is_lower_skirt_dark = np.zeros(len(pts), dtype=bool)
    fallback_rgb = np.where((is_genuine_underbody | is_lower_skirt_dark)[:, None], under_c, oem_base[None, :])
    allow_soft_fb = (~is_white_body) | (pts[:, 1] < lo[1] + 0.42 * h_span) | (ssat >= 0.20) | (slum >= 0.48)
    fallback_rgb = np.where((has_soft_any & (~is_genuine_underbody) & allow_soft_fb)[:, None], soft_samp, fallback_rgb)
    fallback_rgb = np.where((is_soft_dark_trim & (~is_genuine_underbody))[:, None], soft_samp, fallback_rgb)
    crevice_h = 0.38 if is_white_body else 0.55
    own_soft = ~(behind & is_heavy_commercial)  # behind a truck's cab the sheet shows the cab's dark windscreen, not this wall
    crevice_dark = is_crevice_uv & (pts[:, 1] < lo[1] + crevice_h * h_span) & ((is_soft_dark_trim & own_soft) | (nrms[:, 1] < -0.35))
    fallback_rgb = np.where(crevice_dark[:, None], under_c, fallback_rgb)

    pb_alb_pix = None
    pb_white = np.zeros(len(ys_cov), dtype=bool)
    pb_met_m = None
    pb_rgh_m = None
    pb_valid_m = None
    if paintpbr_maps is not None:
        pb_a = paintpbr_maps.get("albedo")
        pb_v = paintpbr_maps.get("valid")
        pb_m_raw = paintpbr_maps.get("metallic")
        if pb_a is not None:
            pb_alb_pix = pb_a[ys_cov, xs_cov].copy()
            if pb_v is not None:
                v_pix = pb_v[ys_cov, xs_cov].copy()
            else:
                v_pix = np.ones(len(ys_cov), dtype=bool)
            pb_met_pix = pb_m_raw[ys_cov, xs_cov] if pb_m_raw is not None else None
            # Harmonize PaintPBR painted body luminance with orthographic studio exposure
            pb_mx0 = pb_alb_pix.max(axis=1)
            pb_mn0 = pb_alb_pix.min(axis=1)
            pb_sat0 = (pb_mx0 - pb_mn0) / np.maximum(pb_mx0, 1e-4)
            pb_lum0 = 0.2126 * pb_alb_pix[:, 0] + 0.7152 * pb_alb_pix[:, 1] + 0.0722 * pb_alb_pix[:, 2]
            pb_white = v_pix & (pb_sat0 < 0.15) & (pb_lum0 > 0.60)
            pb_painted_m = v_pix & (pb_sat0 > 0.22) & (pb_lum0 > 0.06)
            if ref_paint_lum > 0.08 and np.sum(pb_painted_m) >= 120:
                pb_med_lum = float(np.median(pb_lum0[pb_painted_m]))
                if pb_med_lum > 0.05:
                    pb_ratio = float(np.clip(ref_paint_lum / pb_med_lum, 0.80, 1.25))
                    pb_gain = 1.0 + 0.65 * (pb_ratio - 1.0)
                    pb_alb_pix = np.clip(pb_alb_pix * pb_gain, 0.0, 1.0)
            # Decontaminate pale studio glare / neutral wash and pitch-black UV seams from PaintPBR
            pb_mx = pb_alb_pix.max(axis=1)
            pb_mn = pb_alb_pix.min(axis=1)
            pb_sat = (pb_mx - pb_mn) / np.maximum(pb_mx, 1e-4)
            pb_lum = 0.2126 * pb_alb_pix[:, 0] + 0.7152 * pb_alb_pix[:, 1] + 0.0722 * pb_alb_pix[:, 2]
            # Reject unpainted pitch-black PaintPBR void regions cleanly so UV seams never get black slashes
            void_floor = np.where(is_lower_trim_zone, 0.045, 0.095)
            v_pix = v_pix & (pb_lum > void_floor)
            lower_halo = is_lower_trim_zone & (pb_sat < 0.20) & (pb_lum > 0.28)
            pb_alb_pix = np.where(
                lower_halo[:, None],
                np.where(is_soft_dark_trim[:, None], soft_samp, fallback_rgb),
                pb_alb_pix,
            )
            on_saddle_2w = (
                (w_span < 0.95)
                & ((nrms[:, 1] >= 0.25) | saddle_high)
                & (np.abs(pts[:, 0]) <= 0.21)
                & (pts[:, 2] >= lo[2] + 0.10 * z_span)
                & (pts[:, 2] <= 0.12)
                & (pts[:, 1] >= lo[1] + 0.54 * h_span)
                & ((pb_lum < 0.56) | (slum < 0.56))
            )
            if is_white_body:
                # Strip PaintPBR dark/grey ink & chrome hallucinations on upper white fairings while sparing brown 2W saddles
                outward_w_cowl = (w_span < 0.95) & (pts[:, 1] > lo[1] + 0.18 * h_span) & ((np.abs(nrms[:, 0]) > 0.30) | (nrms[:, 2] > 0.40))
                upper_w = ((pts[:, 1] > (lo[1] + 0.34 * h_span)) | outward_w_cowl) & (~on_saddle_2w)
                dark_ink = upper_w & (pb_lum < 0.60) & (pb_sat < 0.22) & (~is_soft_dark_trim)
                overhang_pb = (pts[:, 1] > lo[1] + 0.36 * h_span) & (nrms[:, 1] < -0.25)
                v_pix = v_pix & (~dark_ink) & (~overhang_pb)
                if pb_met_pix is not None:
                    v_pix = v_pix & (~(upper_w & (pb_met_pix > 0.65) & (pb_lum < 0.62)))
                soft_white = has_soft_any & (slum > 0.52) & (ssat < 0.18)
                bed_seam = soft_white & (
                    (np.linalg.norm(pb_alb_pix - soft_samp, axis=1) > 0.18)
                    | ((nrms[:, 1] > 0.45) & ((pb_sat > 0.20) | (pb_lum < 0.48)))
                )
                v_pix = v_pix & (~bed_seam)
            if (body_c is not None) and (b_lum < 0.28) and float(hi[0] - lo[0]) <= 1.2:
                # Suppress spurious PaintPBR cyan/teal/green artifacts on dark-burgundy/cream two-tone cubs (e.g. Dream II)
                teal_fleck = (pb_sat > 0.16) & ((pb_alb_pix[:, 2] > pb_alb_pix[:, 0] + 0.04) | (pb_alb_pix[:, 1] > pb_alb_pix[:, 0] + 0.04))
                v_pix = v_pix & (~teal_fleck)
            w_span = float(hi[0] - lo[0])
            if (body_c is not None) and (not is_colored_body) and (not is_white_body) and (w_span > 1.2):
                # Suppress PaintPBR sky/Fresnel cyan/blue/green hallucinations on neutral black/charcoal/silver cars
                # while keeping red/amber brake & turn-signal lamps intact.
                is_warm_lamp = (pb_alb_pix[:, 0] > pb_alb_pix[:, 1] + 0.08) & (pb_alb_pix[:, 0] > pb_alb_pix[:, 2] + 0.12)
                chroma_halluc = (pb_sat > 0.24) & (~is_warm_lamp)
                v_pix = v_pix & (~chroma_halluc)
                if b_lum < 0.24:
                    # Prevent pale chalky PaintPBR glare on dark black/charcoal bumpers & pillars when ortho shows dark
                    dark_ortho_ok = has_soft_any & (slum < 0.36) & (ssat < 0.22)
                    pale_pb_on_dark = dark_ortho_ok & (pb_lum > 0.42) & (pb_sat < 0.28)
                    pb_alb_pix = np.where(pale_pb_on_dark[:, None], soft_samp, pb_alb_pix)
            elif (body_c is not None) and is_colored_body and (w_span > 1.2) and (body_c[2] < max(body_c[0], body_c[1]) - 0.04):
                # Suppress spurious blue/cyan PaintPBR studio reflections on warm-painted vehicles & rear cargo tarps
                cyan_halluc = (pb_sat > 0.26) & (pb_alb_pix[:, 2] > np.maximum(pb_alb_pix[:, 0], pb_alb_pix[:, 1]) + 0.14) & (pts[:, 1] > lo[1] + 0.40 * h_span)
                v_pix = v_pix & (~cyan_halluc)
            if (body_c is not None) and (not is_white_body) and (not has_two_tone_dark_2w) and ((is_colored_body and b_lum > 0.28) or (w_span > 1.2 and b_lum < 0.28)):
                # Keep dark front grille / lower air-dam trim dark; only de-glare upper/outer painted panels
                in_dark_grille = has_soft_any & (slum < 0.36) & (ssat < 0.24)
                wash_sat = 0.24 if (is_colored_body and b_sat > 0.40) else 0.16
                neutral_wash = (~is_lower_trim_zone) & (~in_dark_grille) & (pb_sat < wash_sat) & (pb_lum > (0.34 if b_lum < 0.28 else 0.28)) & (pb_lum < 0.88)
                spec_glare = (~is_lower_trim_zone) & (~in_dark_grille) & (pb_lum > (0.52 if b_lum < 0.28 else 0.62)) & (pb_sat < 0.28)
                if is_heavy_commercial:
                    # Never flood galvanized/canvas rear cargo bodies with front cab paint color
                    neutral_wash &= on_cab_front
                    spec_glare &= on_cab_front
                glare_repl = np.where((has_soft_any & (ssat > 0.25))[:, None], 0.65 * soft_samp + 0.35 * oem_base[None, :], oem_base[None, :])
                pb_alb_pix = np.where(
                    neutral_wash[:, None],
                    0.25 * pb_alb_pix + 0.75 * oem_base[None, :],
                    pb_alb_pix,
                )
                pb_alb_pix = np.where(spec_glare[:, None], glare_repl, pb_alb_pix)
                # Strip bright white HVAC/studio projection flecks on painted colored roofs (e.g. VinBus EB12)
                if is_colored_body and float(hi[0] - lo[0]) > 1.5:
                    roof_paint = (nrms[:, 1] > 0.48) & (pts[:, 1] > lo[1] + 0.78 * h_span) & has_soft_any & (ssat > 0.20) & (slum < 0.62)
                    roof_white_fleck = roof_paint & (pb_sat < 0.18) & (pb_lum > 0.55)
                    v_pix = v_pix & (~roof_white_fleck)
            pb_also_dark_trim = (pb_sat < 0.16) & (pb_lum < 0.24)
            allow_pb = (
                v_pix
                & (~is_genuine_underbody)
                & (~crevice_dark)
                & ((~is_soft_dark_trim) | pb_also_dark_trim)
            )
            if has_two_tone_dark_2w:
                # On two-tone burgundy/cream cubs (e.g. Dream II), trust clean 6-view soft ortho over noisy PaintPBR soup
                pb_close = np.linalg.norm(pb_alb_pix - soft_samp, axis=1) < 0.16
                allow_pb &= (~has_soft_any) | pb_close
            fallback_rgb = np.where(allow_pb[:, None], pb_alb_pix, fallback_rgb)

    blend_primary = np.clip((acc_w - 0.015) / 0.065, 0.0, 1.0)[:, None]
    ortho_rgb = acc_rgb / np.maximum(acc_w[:, None], 1e-6)
    unseen = (is_crevice_uv | behind) & (acc_w < 0.08) & (~crevice_dark)
    if unseen.any() and (acc_w > 0.30).any():
        # No view shows this patch (box front behind the cab, inside of a crate): go on with the colour of what lies next
        # to it. PaintPBR invents colours there, so it only keeps its say where it nearly agrees
        near = _nearest_seen_rgb(pts, nrms, ortho_rgb, acc_w > 0.30, unseen, walls=is_heavy_commercial)
        odd = np.linalg.norm(fallback_rgb[unseen] - near, axis=1) > 0.16
        fallback_rgb[unseen] = np.where(odd[:, None], near, fallback_rgb[unseen])
    blended_rgb = blend_primary * ortho_rgb + (1.0 - blend_primary) * fallback_rgb
    # Suppress trapped pure-white studio backdrop pockets on lower non-white wheel-arch skirts (e.g. trike_xichlo)
    # and desaturated pale studio edge halos on outer colored car A/D-pillars & mirrors (e.g. vf8, mazda_3)
    bmx, bmn = blended_rgb.max(axis=1), blended_rgb.min(axis=1)
    bsat = (bmx - bmn) / np.maximum(bmx, 1e-4)
    blum_p = 0.2126 * blended_rgb[:, 0] + 0.7152 * blended_rgb[:, 1] + 0.0722 * blended_rgb[:, 2]
    w_span = float(hi[0] - lo[0])
    is_vivid_solid_scooter = is_colored_body and w_span <= 1.2 and b_sat > 0.50 and b_lum > 0.42
    if is_white_body and w_span > 1.2:
        # Clean dark/blue chassis & PaintPBR flecks through punched alpha pinholes in top.png white flatbed floors
        z_span = max(float(hi[2] - lo[2]), 0.1)
        bed_floor = (
            (nrms[:, 1] > 0.45)
            & (pts[:, 1] >= lo[1] + 0.18 * h_span)
            & (pts[:, 1] <= lo[1] + 0.52 * h_span)
            & (pts[:, 2] < hi[2] - 0.34 * z_span)
        )
        bed_fleck = bed_floor & ((blum_p < 0.72) | (bsat > 0.14))
        bed_fill = np.clip(oem_base * 0.88, 0.72, 0.88).astype(np.float32)
        blended_rgb = np.where(bed_fleck[:, None], bed_fill[None, :], blended_rgb)
    if has_two_tone_dark_2w and left_raw is not None:
        # Keep two-tone cream legshield apron wings cleanly cream-colored across front/bevel/inner rider surfaces
        l_fg = left_raw[:, :, 3] >= 0.90
        l_rgb_f = left_raw[:, :, :3][l_fg] if np.any(l_fg) else np.zeros((0, 3), dtype=np.float32)
        if len(l_rgb_f) > 50:
            lmx, lmn = l_rgb_f.max(axis=1), l_rgb_f.min(axis=1)
            lsat = (lmx - lmn) / np.maximum(lmx, 1e-4)
            llum = 0.2126 * l_rgb_f[:, 0] + 0.7152 * l_rgb_f[:, 1] + 0.0722 * l_rgb_f[:, 2]
            cream_px = l_rgb_f[(llum >= 0.68) & (llum <= 0.93) & (lsat <= 0.20)]
            if len(cream_px) >= 120:
                cream_c = np.median(cream_px, axis=0).astype(np.float32)
                z_span_2w = max(float(hi[2] - lo[2]), 0.1)
                apron_wing = (
                    (np.abs(pts[:, 0]) >= 0.082)
                    & (pts[:, 1] >= lo[1] + 0.22 * h_span)
                    & (pts[:, 1] <= lo[1] + 0.56 * h_span)
                    & (pts[:, 2] >= lo[2] + 0.62 * z_span_2w)
                    & (pts[:, 2] <= lo[2] + 0.84 * z_span_2w)
                )
                is_amber_ref = (blended_rgb[:, 0] > 0.55) & (blended_rgb[:, 1] > 0.28) & (blended_rgb[:, 2] < 0.15)
                apron_bleed = apron_wing & (blum_p < 0.60) & (~is_amber_ref)
                if b_lum >= 0.28:
                    apron_bleed &= bsat < 0.30  # painted fork covers share this zone; keep their colour
                blended_rgb = np.where(apron_bleed[:, None], cream_c[None, :], blended_rgb)
    # A panel both the sheet (seen head-on) and PaintPBR call white is white paint, not glare or backdrop
    true_white = pb_white & (acc_w > 0.30) & (bsat < 0.12) & (blum_p > 0.70)
    if w_span < 0.95 and left_raw is not None and _white_panel_share(left_raw) > 0.12:
        true_white |= (acc_w > 0.08) & (bsat < 0.12) & (blum_p > 0.70)  # white leg shield of a cub, PaintPBR or not
    if not is_white_body:
        if not has_two_tone_dark_2w:
            arch_h = 0.54 if b_lum < 0.35 else 0.44
            arch_lum = 0.72 if b_lum < 0.35 else 0.80
            arch_white_bleed = (pts[:, 1] < lo[1] + arch_h * h_span) & (bsat < 0.07) & (blum_p > arch_lum) & (~true_white)
            if b_lum >= 0.35:
                arch_white_bleed &= np.abs(nrms[:, 0]) > 0.35
            if is_heavy_commercial:
                arch_white_bleed &= on_cab_front  # behind the cab this is the white cargo box itself
            blended_rgb = np.where(arch_white_bleed[:, None], under_c if b_lum < 0.35 else oem_base[None, :] * 0.75, blended_rgb)
        if is_colored_body and (not has_two_tone_dark_2w) and w_span <= 1.2 and b_sat > 0.42 and b_lum > 0.35 and not race_livery:
            # Guard bright solid/metallic scooters (e.g. yellow Vespa) against glare without overwriting 2-tone white aprons or dark leather saddles
            on_vespa_saddle = (
                (nrms[:, 1] >= 0.32)
                & (np.abs(pts[:, 0]) <= 0.185)
                & (pts[:, 2] >= -0.52)
                & (pts[:, 2] <= 0.15)
                & (pts[:, 1] >= lo[1] + 0.54 * h_span)
            )
            is_dark_leather = (bsat < 0.45) & (blum_p < 0.46)
            not_trim_or_lamp = (~is_lower_trim_zone) & (~on_vespa_saddle) & (~is_dark_leather) & (bsat < 0.25) & (blum_p > 0.52)
            moto_glare = not_trim_or_lamp & (~true_white) & (pts[:, 1] > lo[1] + 0.26 * h_span)
            blended_rgb = np.where(moto_glare[:, None], 0.25 * blended_rgb + 0.75 * oem_base[None, :], blended_rgb)
            if is_vivid_solid_scooter:
                # Boost yellow/orange painted body panels while strictly sparing saddle/trim and suppressing blue-sky Fresnel wash
                vivid_base = np.asarray(oem_base, dtype=np.float32)  # the paint itself: zeroing blue turned rust and gold into neon
                in_dark_clip = has_soft_any & (slum < 0.26) & (ssat < 0.24)
                keep_body = (~is_lower_trim_zone) & (~on_vespa_saddle) & (~is_dark_leather) & (~in_dark_clip)
                vivid_panel = keep_body & (pts[:, 1] > lo[1] + 0.20 * h_span) & (bsat > 0.32) & (blum_p > 0.28)
                dull_yellow = keep_body & (pts[:, 1] > lo[1] + 0.24 * h_span) & (bsat < 0.65) & (blum_p > 0.40)
                blended_rgb = np.where(vivid_panel[:, None], 0.20 * blended_rgb + 0.80 * vivid_base[None, :], blended_rgb)
                blended_rgb = np.where(dull_yellow[:, None], 0.15 * blended_rgb + 0.85 * vivid_base[None, :], blended_rgb)
        if is_colored_body and w_span > 1.2 and (not is_heavy_commercial):
            hw_max = max(abs(float(lo[0])), abs(float(hi[0])), 0.1)
            upper_halo = (
                (pts[:, 1] > lo[1] + 0.55 * h_span)
                & (bsat < 0.16)
                & (blum_p > 0.46)
                & (np.abs(nrms[:, 0]) < 0.65)
                & (nrms[:, 1] < 0.60)
                & ((np.abs(pts[:, 0]) > 0.62 * hw_max) | (pts[:, 1] > lo[1] + 0.84 * h_span))
            )
            blended_rgb = np.where(upper_halo[:, None], 0.20 * blended_rgb + 0.80 * oem_base[None, :], blended_rgb)
    elif w_span < 0.95:
        # Clean upper dark shadow, black-chrome stains, and off-saddle brown bleed off white scooter cowls
        # while strictly preserving the full 2-person brown/black saddle and dark inner legshield/mudflap
        on_saddle = (
            ((nrms[:, 1] >= 0.25) | saddle_high)
            & (np.abs(pts[:, 0]) <= 0.21)
            & (pts[:, 2] >= lo[2] + 0.10 * z_span)
            & (pts[:, 2] <= 0.12)
            & (pts[:, 1] >= lo[1] + 0.54 * h_span)
            & ((blum_p < 0.56) | (bsat > 0.14))
        )
        is_inner_legshield = (nrms[:, 2] < -0.35) & (pts[:, 2] > -0.15) & (pts[:, 2] < 0.45) & (blum_p < 0.28)
        is_rear_mudflap = (pts[:, 1] < lo[1] + 0.48 * h_span) & (pts[:, 2] < lo[2] + 0.18 * z_span) & (blum_p < 0.28)
        keep_dark_2w = on_saddle | is_inner_legshield | is_rear_mudflap
        upper_scooter_shadow = (
            (~keep_dark_2w)
            & (
                (pts[:, 1] > lo[1] + 0.44 * h_span)
                | ((pts[:, 2] > 0.10) & (pts[:, 1] > lo[1] + 0.30 * h_span) & (nrms[:, 2] > 0.15))
            )
            & (bsat < 0.14)
            & (blum_p < 0.72)
        )
        overhang_lip_shadow = (~keep_dark_2w) & (pts[:, 1] > lo[1] + 0.36 * h_span) & (nrms[:, 1] < -0.15) & (bsat < 0.12) & (blum_p < 0.60)
        not_red_lamp = (blended_rgb[:, 0] - blended_rgb[:, 1] <= 0.22) | (blended_rgb[:, 0] <= 0.40)
        brown_bleed = (
            (~keep_dark_2w)
            & not_red_lamp
            & (pts[:, 1] > lo[1] + 0.36 * h_span)
            & (blended_rgb[:, 0] > blended_rgb[:, 2] + 0.025)
            & (bsat > 0.07)
            & (blum_p < 0.76)
        )
        blended_rgb = np.where((upper_scooter_shadow | overhang_lip_shadow)[:, None], 0.08 * blended_rgb + 0.92 * oem_base[None, :], blended_rgb)
        blended_rgb = np.where(brown_bleed[:, None], 0.10 * blended_rgb + 0.90 * oem_base[None, :], blended_rgb)
    if w_span < 0.95 and (not is_bicycle) and "top" in views:
        # Saddle steps are too steep for the top view to paint, so body colour or sky blue leaked in: where the sheet
        # shows dark or brown upholstery from above, keep that
        t_mx, t_mn = top_rgb.max(axis=1), top_rgb.min(axis=1)
        t_warm = (top_rgb[:, 0] >= top_rgb[:, 1]) & (top_rgb[:, 1] >= top_rgb[:, 2]) & (t_mx - t_mn < 0.16)
        upholstery = top_seen & (t_mx < 0.50) & ((t_mx - t_mn < 0.07) | t_warm)
        b_mx, b_mn = blended_rgb.max(axis=1), blended_rgb.min(axis=1)
        leak = (
            upholstery
            & (np.abs(pts[:, 0]) <= 0.13)
            & (pts[:, 1] >= lo[1] + 0.54 * h_span)
            & (pts[:, 2] <= 0.12)
            & (pts[:, 2] >= lo[2] + 0.10 * z_span)
            & (nrms[:, 1] > 0.0)
            & (np.abs(nrms[:, 0]) < 0.45)  # tank and side panels belong to the side views
            & (b_mx - b_mn > 0.10)
            & (np.linalg.norm(blended_rgb - top_rgb, axis=1) > 0.12)
        )
        blended_rgb = np.where(leak[:, None], top_rgb, blended_rgb)
    if open_top:
        # Roadster cabin: seats, dash and tub hide from most views and fell back to body paint; the sheets show black trim
        along = (hi[2] - pts[:, 2]) / z_span
        cabin = (along > 0.31) & (along < 0.76) & (np.abs(pts[:, 0]) < 0.34 * w_span) & (pts[:, 1] > lo[1] + 0.25 * h_span)
        bmx = blended_rgb.max(axis=1)
        cabin &= (bmx - blended_rgb.min(axis=1)) > 0.22 * np.maximum(bmx, 1e-4)
        blended_rgb = np.where(cabin[:, None], np.float32(0.055), blended_rgb)
    final_pix = np.where(
        (is_crevice_uv & (is_genuine_underbody | crevice_dark))[:, None],
        under_c,
        blended_rgb,
    )

    if livery:
        final_pix = _stamp_livery(final_pix, pts, nrms, lo, hi, zbufs, livery)
    albedo_f = np.zeros((albedo_size, albedo_size, 3), dtype=np.float32)
    albedo_f[ys_cov, xs_cov] = np.clip(final_pix, 0.0, 1.0)
    albedo_f = _dilate_atlas(albedo_f, cov, iters=24, fill_bg=oem_base.astype(np.float32))
    albedo_u8 = np.clip(albedo_f * 255.0 + 0.5, 0, 255).astype(np.uint8)

    if map_size == albedo_size // 2:
        alb_m = _downsample_box2(albedo_f)
        p_m = _downsample_box2(P)
        n_m = _downsample_box2(N)
        cov_m = cov.reshape(map_size, 2, map_size, 2).any(axis=(1, 3))
    else:
        alb_m = albedo_f
        p_m = P
        n_m = N
        cov_m = cov

    if paintpbr_maps is not None:
        raw_pb_r = paintpbr_maps.get("roughness")
        raw_pb_m = paintpbr_maps.get("metallic")
        raw_pb_v = paintpbr_maps.get("valid")
        if raw_pb_r is not None and raw_pb_r.shape[:2] == (albedo_size, albedo_size) and map_size == albedo_size // 2:
            pb_rgh_m = _downsample_box2(raw_pb_r)
        else:
            pb_rgh_m = raw_pb_r
        if raw_pb_m is not None and raw_pb_m.shape[:2] == (albedo_size, albedo_size) and map_size == albedo_size // 2:
            pb_met_m = _downsample_box2(raw_pb_m)
        else:
            pb_met_m = raw_pb_m
        if raw_pb_v is not None and raw_pb_v.shape[:2] == (albedo_size, albedo_size) and map_size == albedo_size // 2:
            pb_valid_m = raw_pb_v.reshape(map_size, 2, map_size, 2).any(axis=(1, 3))
        else:
            pb_valid_m = raw_pb_v

    mx = alb_m.max(axis=2)
    mn = alb_m.min(axis=2)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    lum = 0.2126 * alb_m[:, :, 0] + 0.7152 * alb_m[:, :, 1] + 0.0722 * alb_m[:, :, 2]

    h_norm = np.clip((p_m[:, :, 1] - lo[1]) / h_span, 0.0, 1.0)
    ao = np.where(cov_m, np.clip(0.72 + 0.28 * np.sqrt(h_norm), 0.68, 1.0), 1.0)

    cal = FINISH_CLEARCOAT_CALIBRATION.get(str(finish or "solid").lower(), FINISH_CLEARCOAT_CALIBRATION["solid"])
    is_light_neutral_body = (body_c is not None) and (b_lum > 0.50) and (b_sat < 0.22)
    is_dark_neutral_body = (body_c is not None) and (b_lum < 0.24) and (b_sat < 0.24)
    is_painted = (sat > 0.16) & (lum > 0.05)
    if body_c is not None:
        dist_b = np.linalg.norm(alb_m - body_c[None, None, :], axis=2)
        is_painted = is_painted | ((dist_b < 0.34) & (np.abs(b_lum - lum) < 0.34))
    if is_white_body:
        is_painted = is_painted | ((sat < 0.24) & (lum > 0.38))
    elif is_light_neutral_body:
        is_painted = is_painted | ((sat < 0.24) & (lum > 0.28))
    elif is_dark_neutral_body:
        # Keep specular highlights on black/charcoal metallic paint inside calibrated clearcoat instead of raw chrome
        is_painted = is_painted | ((sat < 0.20) & (lum < 0.52) & (p_m[:, :, 1] > lo[1] + 0.18 * h_span))

    is_rim_metal = np.zeros_like(is_painted)
    if pb_met_m is not None and pb_valid_m is not None:
        if w_span > 1.2:
            # On cars/heavy vehicles (procedural wheels), only bright chrome badges/trim qualify as raw metal
            is_rim_metal = (~is_painted) & pb_valid_m & (pb_met_m > 0.78) & (lum > 0.66) & (sat < 0.14)
        else:
            rim_lum_min = 0.68 if (is_white_body or is_light_neutral_body) else 0.46
            rim_y_ok = (p_m[:, :, 1] < lo[1] + 0.50 * h_span) if is_white_body else (p_m[:, :, 1] > lo[1] + 0.18 * h_span)
            is_rim_metal = (~is_painted) & pb_valid_m & (pb_met_m > 0.72) & (lum > rim_lum_min) & rim_y_ok
    is_chrome = (~is_painted) & (sat < 0.10) & (lum > np.where(p_m[:, :, 1] < lo[1] + 0.24 * h_span, 0.84, 0.80))
    if pb_met_m is not None and pb_valid_m is not None:
        # White paint (bus roofs, stripes) is as bright as chrome; PaintPBR's metal map tells them apart
        is_chrome &= ~(pb_valid_m & (pb_met_m < 0.50))
    if float((is_chrome & cov_m).sum()) > 0.015 * float(cov_m.sum()):
        # Real chrome trim covers under ~1.2 % of a body; more than that is white livery, whatever the metal map says
        is_chrome[:] = False
        is_rim_metal &= lum < 0.80
    if is_white_body or is_light_neutral_body or is_dark_neutral_body:
        is_chrome = is_rim_metal
    dark_lim = 0.24 if is_light_neutral_body else (0.14 if is_dark_neutral_body else 0.34)
    is_dark = (~is_painted) & (~is_chrome) & (~is_rim_metal) & (lum < dark_lim) & (sat < 0.16)

    rough = np.full((map_size, map_size), cal["rough"], dtype=np.float32)
    metal = np.full((map_size, map_size), min(0.10, cal["metal"]), dtype=np.float32)

    p_rough = np.full((map_size, map_size), cal["rough"], dtype=np.float32)
    p_metal = np.full((map_size, map_size), cal["metal"], dtype=np.float32)
    if pb_rgh_m is not None and pb_valid_m is not None:
        # Modulate within calibrated clearcoat corridor so glossy paint stays <= 0.28 & matte stays >= 0.64
        blended_r = 0.72 * cal["rough"] + 0.28 * pb_rgh_m
        p_rough = np.where(pb_valid_m, np.clip(blended_r, cal["r_min"], cal["r_max"]), p_rough)
    if pb_met_m is not None and pb_valid_m is not None:
        blended_m = 0.75 * cal["metal"] + 0.25 * pb_met_m
        p_metal = np.where(pb_valid_m, np.clip(blended_m, cal["m_min"], cal["m_max"]), p_metal)
    if is_colored_body and b_sat > 0.42 and str(finish or "solid").lower() == "solid":
        # Prevent mirror-like clearcoat Fresnel from grey-washing rich solid colors (e.g. yellow Vespa)
        min_r = 0.70 if is_vivid_solid_scooter else 0.27
        p_rough = np.maximum(p_rough, min_r)
        p_metal = np.minimum(p_metal, 0.00 if is_vivid_solid_scooter else 0.02)

    rough = np.where(is_painted, p_rough, rough)
    metal = np.where(is_painted, p_metal, metal)

    rough = np.where(is_chrome | is_rim_metal, 0.14, rough)
    metal = np.where(is_chrome | is_rim_metal, 0.88, metal)

    if has_two_tone_dark_2w:
        # Cream/white ABS plastic legshield apron on two-tone cubs must be glossy plastic (metal=0, never mirror chrome)
        z_span_m = max(float(hi[2] - lo[2]), 0.1)
        is_apron_plastic = (
            (lum > 0.54)
            & (sat < 0.24)
            & (p_m[:, :, 1] > lo[1] + 0.20 * h_span)
            & (p_m[:, :, 2] > lo[2] + 0.55 * z_span_m)
        )
        rough = np.where(is_apron_plastic, 0.36, rough)
        metal = np.where(is_apron_plastic, 0.00, metal)

    rough = np.where(is_dark, 0.78, rough)
    metal = np.where(is_dark, 0.03, metal)

    # Genuine chassis underside gets matte rubberized underbody ORM (clearcoat=0)
    is_under_m = (n_m[:, :, 1] < -0.45) & (p_m[:, :, 1] < lo[1] + 0.16 * h_span)
    rough = np.where(is_under_m, 0.80, rough)
    metal = np.where(is_under_m, 0.03, metal)

    # Knock down metallic glare on narrow white 2W rear mudguards / fenders past z < -0.58m
    if is_white_body and w_span < 0.95:
        rear_mudguard = (p_m[:, :, 2] < -0.58) & (p_m[:, :, 1] < lo[1] + 0.60 * h_span) & (lum < 0.56) & (sat < 0.18)
        rough = np.where(rear_mudguard, np.maximum(rough, 0.30), rough)
        metal = np.where(rear_mudguard, np.minimum(metal, 0.06), metal)

    orm_f = np.stack([ao, rough, metal], axis=-1)
    orm_bg = np.array([1.0, 0.70 if is_vivid_solid_scooter else cal["rough"], 0.0 if is_vivid_solid_scooter else min(0.12, cal["metal"])], dtype=np.float32)
    orm_f = _dilate_atlas(orm_f, cov_m, iters=16, fill_bg=orm_bg)
    orm_u8 = np.clip(orm_f * 255.0 + 0.5, 0, 255).astype(np.uint8)
    nrm_u8 = _normal_from_height(lum, strength=0.90)

    if debug_dir is not None:
        debug_dir.mkdir(parents=True, exist_ok=True)
        save_debug_png(albedo_u8, debug_dir / "albedo.png")
        save_debug_png(orm_u8, debug_dir / "orm.png")
        save_debug_png(nrm_u8, debug_dir / "normal.png")

    return {
        "albedo": encode_webp_bytes(albedo_u8, quality=92, sharp_yuv=True),
        "orm": encode_webp_bytes(orm_u8, quality=90, sharp_yuv=False),
        "normal": encode_webp_bytes(nrm_u8, quality=90, sharp_yuv=False),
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
