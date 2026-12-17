"""Depth-buffered 6-view 2K PBR orthographic projector + ORM/Normal synthesizer.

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
# Each entry maps normalized coords (nx, ny, nz in [0..1]) -> (view_u, view_v in [0..1] top-down),
# view outward normal (pointing toward camera), and depth = hi[axis] - p[axis] or p[axis] - lo[axis].
VIEW_NAMES = ("front", "rear", "left", "right", "top", "bottom")


def _encode_png_bytes(arr_u8: np.ndarray) -> bytes:
    """Encode a top-down HxWx(3|4) uint8 numpy array to uncompressed/zlib PNG bytes."""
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


def encode_webp_bytes(arr_u8: np.ndarray, quality: int = 88, sharp_yuv: bool = True) -> bytes:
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
        # Blender pixels are bottom-up; flip vertically to top-down row order
        return px.reshape(h, w, 4)[::-1].copy()
    finally:
        bpy.data.images.remove(img)


def _prepare_view(rgba: np.ndarray, dilate_px: int = 12) -> tuple[np.ndarray, np.ndarray, tuple[int, int, int, int]]:
    """Compute tight foreground bbox from opaque pixels and dilate foreground RGB outward into fringe.

    Returns (rgb_dilated [H,W,3], alpha_orig [H,W], (x0, y0, x1, y1)).
    """
    h, w = rgba.shape[:2]
    a = rgba[:, :, 3]
    fg = a >= 0.72
    if not np.any(fg):
        fg = a >= 0.15
    if not np.any(fg):
        return rgba[:, :, :3].copy(), a.copy(), (0, 0, w - 1, h - 1)
    ys, xs = np.where(fg)
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())

    rgb = rgba[:, :, :3].copy()
    valid = a >= 0.90
    if not np.any(valid):
        valid = a >= 0.65
    cur_mask = valid.copy()
    cur_rgb = np.where(cur_mask[:, :, None], rgb, 0.0)
    # 8-neighbor iterative dilation into semi-transparent/transparent border so silhouette edges never pull white
    for _ in range(dilate_px):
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
    # Keep solid weight 1.0 on original foreground, 0.22 on dilated safety halo
    soft_a = np.where(valid, 1.0, np.where(cur_mask, 0.22, 0.0)).astype(np.float32)
    return cur_rgb.astype(np.float32), soft_a, (x0, y0, x1, y1)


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


def _view_coords_and_depth(pts: np.ndarray, lo: np.ndarray, hi: np.ndarray, view: str):
    """Map Three.js world points (N, 3) -> (u [0..1], v [0..1], depth [meters], view_normal [3])."""
    span = np.maximum(hi - lo, 1e-6)
    nx = (pts[..., 0] - lo[0]) / span[0]
    ny = (pts[..., 1] - lo[1]) / span[1]
    nz = (pts[..., 2] - lo[2]) / span[2]
    if view == "front":
        return nx, 1.0 - ny, hi[2] - pts[..., 2], np.array([0.0, 0.0, 1.0], dtype=np.float32)
    if view == "rear":
        return 1.0 - nx, 1.0 - ny, pts[..., 2] - lo[2], np.array([0.0, 0.0, -1.0], dtype=np.float32)
    if view == "left":
        return 1.0 - nz, 1.0 - ny, hi[0] - pts[..., 0], np.array([1.0, 0.0, 0.0], dtype=np.float32)
    if view == "right":
        return nz, 1.0 - ny, pts[..., 0] - lo[0], np.array([-1.0, 0.0, 0.0], dtype=np.float32)
    if view == "top":
        return 1.0 - nz, nx, hi[1] - pts[..., 1], np.array([0.0, 1.0, 0.0], dtype=np.float32)
    if view == "bottom":
        return 1.0 - nz, 1.0 - nx, pts[..., 1] - lo[1], np.array([0.0, -1.0, 0.0], dtype=np.float32)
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


def _rasterize_uv_atlas(
    verts: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    tris: np.ndarray,
    res: int,
    part_tags: np.ndarray | None = None,
    fallback_vcols: np.ndarray | None = None,
):
    """Rasterize world P, N, (optional part tag & fallback RGB) into a top-down res x res UV atlas."""
    P = np.zeros((res, res, 3), dtype=np.float32)
    N = np.zeros((res, res, 3), dtype=np.float32)
    cov = np.zeros((res, res), dtype=bool)
    tags_out = np.zeros((res, res), dtype=np.uint8) if part_tags is not None else None
    fb_out = np.zeros((res, res, 3), dtype=np.float32) if fallback_vcols is not None else None

    # Map Blender UV (u, v where v=0 bottom) -> top-down image pixel (px_x, px_y where py=0 top)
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
            # Nearest corner tag
            idx_max = np.argmax(np.stack([a[:, 0], b[:, 0], c[:, 0]], axis=1), axis=1)
            corners = np.array([part_tags[i0], part_tags[i1], part_tags[i2]], dtype=np.uint8)
            tags_out[py, px] = corners[idx_max]
        if fb_out is not None:
            fb_out[py, px] = np.clip(
                a * fallback_vcols[i0] + b * fallback_vcols[i1] + c * fallback_vcols[i2], 0.0, 1.0
            )
    return P, N, cov, tags_out, fb_out


def _dilate_atlas(rgb: np.ndarray, cov: np.ndarray, iters: int = 8) -> np.ndarray:
    """Extend valid UV texels outward into gutter pixels so bilinear mipmaps have no dark seams."""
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
    """Downsample even-sized HxWxC float32 image by 2x via 2x2 box average."""
    h, w, c = arr.shape
    return arr.reshape(h // 2, 2, w // 2, 2, c).mean(axis=(1, 3))


def _normal_from_albedo(albedo_m: np.ndarray, strength: float = 1.65) -> np.ndarray:
    """Generate subtle tangent-space normal relief from albedo micro-contrast (panel gaps, badges, vents)."""
    luma = (
        0.2126 * albedo_m[:, :, 0]
        + 0.7152 * albedo_m[:, :, 1]
        + 0.0722 * albedo_m[:, :, 2]
    ).astype(np.float32)
    p = np.pad(luma, 1, mode="edge")
    gx = (p[1:-1, 2:] + 0.5 * p[:-2, 2:] + 0.5 * p[2:, 2:]) - (
        p[1:-1, :-2] + 0.5 * p[:-2, :-2] + 0.5 * p[2:, :-2]
    )
    gy = (p[2:, 1:-1] + 0.5 * p[2:, :-2] + 0.5 * p[2:, 2:]) - (
        p[:-2, 1:-1] + 0.5 * p[:-2, :-2] + 0.5 * p[:-2, 2:]
    )
    # Suppress noise, keep panel seams & emblem relief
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
    fallback_vcols: np.ndarray | None = None,
    albedo_size: int = 2048,
    map_size: int = 1024,
    body_hex: str | None = None,
    debug_dir: Path | None = None,
) -> dict[str, bytes]:
    """Project 6 clean orthographic PNG views onto a vehicle's UV atlas and synthesize 2K/1K PBR WebPs.

    Inputs must already be in Three.js world space (+X Left, +Y Up, +Z Forward) and normalized to dims_m.
    Returns dict with keys 'albedo', 'orm', 'normal' containing WebP bytes.
    """
    verts = np.asarray(verts, dtype=np.float32)
    normals = np.asarray(normals, dtype=np.float32)
    uvs = np.asarray(uvs, dtype=np.float32)
    tris = np.asarray(tris, dtype=np.int32)
    if fallback_vcols is not None:
        fallback_vcols = np.asarray(fallback_vcols, dtype=np.float32)

    lo = verts.min(axis=0)
    hi = verts.max(axis=0)

    views = {}
    for vn in VIEW_NAMES:
        vp = Path(views_dir) / f"{vn}.png"
        if vp.exists():
            views[vn] = _prepare_view(load_rgba(vp), dilate_px=12)

    zbufs = _build_depth_buffers(verts, tris, lo, hi, d_res=768)
    P, N, cov, _, fb_map = _rasterize_uv_atlas(verts, normals, uvs, tris, albedo_size, fallback_vcols=fallback_vcols)

    ys_cov, xs_cov = np.where(cov)
    pts = P[ys_cov, xs_cov]
    nrms = N[ys_cov, xs_cov]

    acc_rgb = np.zeros((len(ys_cov), 3), dtype=np.float32)
    acc_w = np.zeros(len(ys_cov), dtype=np.float32)
    # Depth tolerance ~6.5cm (2.2% of max axis span) so front doesn't bleed onto rear / inner wall
    max_span = float(max(hi - lo))
    depth_tol = max(0.055, 0.022 * max_span)

    for vn, (img_rgb, img_a, (x0, y0, x1, y1)) in views.items():
        ih, iw = img_rgb.shape[:2]
        u, v, depth, vdir = _view_coords_and_depth(pts, lo, hi, vn)
        # Map unit view coords [0..1] into the view's tight content bounding box [x0..x1, y0..y1]
        su = (x0 + np.clip(u, 0.0, 1.0) * max(1, x1 - x0)) / max(1, iw - 1)
        sv = (y0 + np.clip(v, 0.0, 1.0) * max(1, y1 - y0)) / max(1, ih - 1)

        z_ref = _depth_sample_min(zbufs[vn], u, v)
        vis = (depth <= z_ref + depth_tol) & (z_ref < 1e5)

        ndot = nrms @ vdir
        facing = np.clip(ndot - 0.06, 0.0, 1.0) ** 3.2
        samp_a = _bilinear_sample(img_a, su, sv)
        # Slight penalty for top/bottom so crisp side/front/rear profiles dominate near silhouettes
        view_bias = 0.72 if vn in ("top", "bottom") else 1.0
        w = np.where(vis, facing * samp_a * view_bias, 0.0)

        samp_rgb = _bilinear_sample(img_rgb, su, sv)
        acc_rgb += samp_rgb * w[:, None]
        acc_w += w

    # Fallback color for occluded crevices / inner wheel wells / missed seams
    body_c = _hex_to_rgb01(body_hex)
    if body_c is None:
        body_c = np.array([0.22, 0.22, 0.24], dtype=np.float32)
    crevice_c = np.clip(body_c * 0.24 + np.array([0.04, 0.04, 0.045], dtype=np.float32), 0.02, 0.35)
    if fb_map is not None:
        fb_pix = fb_map[ys_cov, xs_cov]
        # Blend AI fallback slightly darker in occluded crevices so undercarriage looks grounded
        fb_pix = np.where(acc_w[:, None] < 1e-4, fb_pix * 0.85, fb_pix)
    else:
        fb_pix = np.broadcast_to(crevice_c, (len(ys_cov), 3)).copy()

    blend_alpha = np.clip(acc_w / 0.02, 0.0, 1.0)[:, None]
    ortho_rgb = acc_rgb / np.maximum(acc_w[:, None], 1e-6)
    final_pix = blend_alpha * ortho_rgb + (1.0 - blend_alpha) * fb_pix

    albedo_f = np.zeros((albedo_size, albedo_size, 3), dtype=np.float32)
    albedo_f[ys_cov, xs_cov] = np.clip(final_pix, 0.0, 1.0)
    albedo_f = _dilate_atlas(albedo_f, cov, iters=10)
    albedo_u8 = np.clip(albedo_f * 255.0 + 0.5, 0, 255).astype(np.uint8)

    # Synthesize 1K ORM (Occlusion, Roughness, Metallic) & 1K Tangent Normal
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

    # Ambient occlusion from world height + slight darkening in occluded crevices
    h_span = max(float(hi[1] - lo[1]), 0.1)
    h_norm = np.clip((p_m[:, :, 1] - lo[1]) / h_span, 0.0, 1.0)
    ao = np.clip(0.55 + 0.45 * np.sqrt(h_norm), 0.45, 1.0)
    ao = np.where(cov_m, ao, 1.0)

    # Classify car paint vs bright chrome/LED vs matte plastic/grille/seat/rubber
    is_painted = (sat > 0.22) & (lum > 0.06)
    if body_c is not None:
        dist_b = np.linalg.norm(alb_m - body_c[None, None, :], axis=2)
        b_lum = float(0.2126 * body_c[0] + 0.7152 * body_c[1] + 0.0722 * body_c[2])
        is_painted = is_painted | ((dist_b < 0.32) & (abs(b_lum - lum) < 0.35))
    is_chrome = (~is_painted) & (sat < 0.20) & (lum > 0.48)
    is_dark = (~is_painted) & (lum < 0.16)

    rough = np.full((map_size, map_size), 0.38, dtype=np.float32)
    metal = np.full((map_size, map_size), 0.12, dtype=np.float32)

    rough = np.where(is_painted, 0.18, rough)
    metal = np.where(is_painted, 0.24, metal)

    rough = np.where(is_chrome, 0.16, rough)
    metal = np.where(is_chrome, 0.88, metal)

    rough = np.where(is_dark, 0.68, rough)
    metal = np.where(is_dark, 0.06, metal)

    orm_f = np.stack([ao, rough, metal], axis=-1)
    orm_f = _dilate_atlas(orm_f, cov_m, iters=6)
    orm_u8 = np.clip(orm_f * 255.0 + 0.5, 0, 255).astype(np.uint8)
    nrm_u8 = _normal_from_albedo(alb_m, strength=1.55)

    if debug_dir is not None:
        debug_dir.mkdir(parents=True, exist_ok=True)
        save_debug_png(albedo_u8, debug_dir / "albedo.png")
        save_debug_png(orm_u8, debug_dir / "orm.png")
        save_debug_png(nrm_u8, debug_dir / "normal.png")

    return {
        "albedo": encode_webp_bytes(albedo_u8, quality=88, sharp_yuv=True),
        "orm": encode_webp_bytes(orm_u8, quality=86, sharp_yuv=False),
        "normal": encode_webp_bytes(nrm_u8, quality=86, sharp_yuv=False),
    }


def project_npc_pbr(
    verts: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    tris: np.ndarray,
    part_tags: np.ndarray,
    views_dir: Path,
    fallback_vcols: np.ndarray | None = None,
    albedo_size: int = 2048,
    map_size: int = 1024,
    head_y_min: float = 1.44,
    neck_y_min: float = 1.38,
    debug_dir: Path | None = None,
) -> dict[str, bytes]:
    """Project clean orthographic NPC portrait (face_ref + front + rear) onto a rigged character UV atlas.

    part_tags uint8 per vertex:
      0 = skin / face / hands / arms / neck
      1 = primary uniform / shirt / trousers / fabric
      2 = reflective sash / high-vis trim
      3 = leather boots / holster / dark trim
      4 = metallic brass / rank tabs / buckle
    """
    verts = np.asarray(verts, dtype=np.float32)
    normals = np.asarray(normals, dtype=np.float32)
    uvs = np.asarray(uvs, dtype=np.float32)
    tris = np.asarray(tris, dtype=np.int32)
    part_tags = np.asarray(part_tags, dtype=np.uint8)
    if fallback_vcols is not None:
        fallback_vcols = np.asarray(fallback_vcols, dtype=np.float32)

    lo = verts.min(axis=0)
    hi = verts.max(axis=0)

    front_rgb, front_a, front_box = _prepare_view(load_rgba(Path(views_dir) / "front.png"), dilate_px=10)
    rear_rgb, rear_a, rear_box = _prepare_view(load_rgba(Path(views_dir) / "rear.png"), dilate_px=10)
    face_p = Path(views_dir) / "face_ref.png"
    face_data = _prepare_view(load_rgba(face_p), dilate_px=10) if face_p.exists() else None

    zbufs = _build_depth_buffers(verts, tris, lo, hi, d_res=768)
    P, N, cov, tag_map, fb_map = _rasterize_uv_atlas(
        verts, normals, uvs, tris, albedo_size, part_tags=part_tags, fallback_vcols=fallback_vcols
    )

    ys_cov, xs_cov = np.where(cov)
    pts = P[ys_cov, xs_cov]
    nrms = N[ys_cov, xs_cov]
    ptags = tag_map[ys_cov, xs_cov]

    # Separate head vs body zones in MakeHuman character space:
    # front.png/rear.png project uniform & limbs up to neck (~1.335m, below chin); face_ref projects eye-locked facial skin.
    # hair (tag=5) & eyes/lashes (tag=6) stay pure their own base colors and are excluded from face/uniform projections.
    is_head_skin = (ptags == 0) & (pts[:, 1] >= neck_y_min)
    is_face_or_hair = (ptags == 5) | (ptags == 6) | (pts[:, 1] >= 1.335)
    skin_pts = (ptags == 0)

    out_rgb = np.zeros((len(ys_cov), 3), dtype=np.float32)
    w_tot = np.zeros(len(ys_cov), dtype=np.float32)

    body_lo_f = lo.copy()
    body_hi_f = hi.copy()
    body_hi_f[1] = hi[1] + 0.065
    body_lo_r = lo.copy()
    body_lo_r[1] = lo[1] + 0.36 * (hi[1] - lo[1])
    depth_tol = 0.065

    for vn, blo, bhi, (img_rgb, img_a, (x0, y0, x1, y1)) in (
        ("front", body_lo_f, body_hi_f, (front_rgb, front_a, front_box)),
        ("rear", body_lo_r, body_hi_f, (rear_rgb, rear_a, rear_box)),
    ):
        ih, iw = img_rgb.shape[:2]
        u, v, depth, vdir = _view_coords_and_depth(pts, blo, bhi, vn)
        # In rear.png (knees-up), fade cleanly before bottom edge so lower calves blend into trouser fabric
        v_safe = np.clip(v, 0.0, 0.94 if vn == "rear" else 1.0)
        su = (x0 + np.clip(u, 0.0, 1.0) * max(1, x1 - x0)) / max(1, iw - 1)
        sv = (y0 + v_safe * max(1, y1 - y0)) / max(1, ih - 1)

        u_z, v_z, _, _ = _view_coords_and_depth(pts, lo, hi, vn)
        z_ref = _depth_sample_min(zbufs[vn], u_z, v_z)
        vis = (depth <= z_ref + depth_tol) & (z_ref < 1e5)
        if vn == "rear":
            in_y = np.where(pts[:, 1] >= blo[1] + 0.06, 1.0, np.clip((pts[:, 1] - (blo[1] - 0.14)) / 0.20, 0.0, 1.0))
        else:
            in_y = np.ones(len(pts), dtype=np.float32)
        body_gate = (~is_face_or_hair) & (ptags != 5) & (ptags != 6)
        facing = np.clip((nrms @ vdir) + 0.18, 0.0, 1.0) ** 2.0
        samp_a = _bilinear_sample(img_a, su, sv)
        w = np.where(vis & body_gate, facing * samp_a * in_y, 0.0)
        samp_rgb = _bilinear_sample(img_rgb, su, sv)
        out_rgb += samp_rgb * w[:, None]
        w_tot += w

    # 2) Eye-locked affine face_ref projection ONLY onto head/neck skin (ptags == 0)
    if face_data is not None:
        f_rgb, f_a, _ = face_data
        fh, fw = f_rgb.shape[:2]
        head_pts = pts[is_head_skin]
        head_nrm = nrms[is_head_skin]
        if len(head_pts):
            # MakeHuman m_ath calibrated landmarks: eyes Y=1.4529, nose Y=1.412, mouth Y=1.391, chin Y=1.348
            # face_ref.png (1024x1024): eyes=(512, 462), nostrils=595, mouth=664 -> 202px / 0.062m = 3250 px/m
            ref_cx = 512.0 / max(1, fw)
            ref_ey = 462.0 / max(1, fh)
            px_per_m_x = 2450.0 / max(1, fw)
            px_per_m_y = 3250.0 / max(1, fh)

            ax = head_pts[:, 0]
            # Slight cylindrical wrap only outside central face +/-5.5cm (cheeks/ears)
            outer_x = np.sign(ax) * np.maximum(0.0, np.abs(ax) - 0.055)
            ang_x = ax + 0.30 * outer_x
            su_h = np.clip(ref_cx + ang_x * px_per_m_x, 0.27, 0.73)

            dy_eye = 1.4529 - head_pts[:, 1]
            # Clamp vertically before grey t-shirt collar (~735/1024), holding warm jawline skin on neck
            sv_raw = ref_ey + dy_eye * px_per_m_y
            sv_h = np.clip(sv_raw, 0.29, 0.71)
            neck_fade = np.where(head_pts[:, 1] >= 1.34, 1.0, 0.55)

            f_sample = _bilinear_sample(f_rgb, su_h, sv_h)
            f_alpha = _bilinear_sample(f_a, su_h, sv_h)
            front_w = np.clip(head_nrm[:, 2] + 0.40, 0.0, 1.0) ** 1.6 * f_alpha * 1.6 * neck_fade
            idx_h = np.where(is_head_skin)[0]
            out_rgb[idx_h] += f_sample * front_w[:, None]
            w_tot[idx_h] += front_w

    # Fallback color (clean base vertex colors from MakeHuman / uniform palette where views don't reach)
    if fb_map is not None:
        fb_pix = fb_map[ys_cov, xs_cov]
    else:
        fb_pix = np.where(skin_pts[:, None], np.array([[0.76, 0.56, 0.44]], np.float32), np.array([[0.70, 0.56, 0.28]], np.float32))
    # Force pure base vertex colors for hair & eyes/lashes (tags 5, 6)
    keep_base = (ptags == 5) | (ptags == 6)

    # Blend orthographic projection with fallback on side/underarm seams for continuous seamless transition
    blend = np.where(keep_base, 0.0, np.clip(w_tot / 0.12, 0.0, 1.0))[:, None]
    ortho = out_rgb / np.maximum(w_tot[:, None], 1e-6)
    final_pix = blend * ortho + (1.0 - blend) * fb_pix

    albedo_f = np.zeros((albedo_size, albedo_size, 3), dtype=np.float32)
    albedo_f[ys_cov, xs_cov] = np.clip(final_pix, 0.0, 1.0)
    albedo_f = _dilate_atlas(albedo_f, cov, iters=10)
    albedo_u8 = np.clip(albedo_f * 255.0 + 0.5, 0, 255).astype(np.uint8)

    if map_size == albedo_size // 2:
        alb_m = _downsample_box2(albedo_f)
        tags_m = tag_map.reshape(map_size, 2, map_size, 2).max(axis=(1, 3))
        cov_m = cov.reshape(map_size, 2, map_size, 2).any(axis=(1, 3))
    else:
        alb_m = albedo_f
        tags_m = tag_map
        cov_m = cov

    # Material classification per part_tag: 0=skin, 1=cloth, 2=reflective sash, 3=leather/boots, 4=brass/metal
    rough = np.full((map_size, map_size), 0.78, dtype=np.float32)
    metal = np.zeros((map_size, map_size), dtype=np.float32)
    ao = np.full((map_size, map_size), 0.92, dtype=np.float32)

    rough = np.where(tags_m == 0, 0.48, rough)
    rough = np.where(tags_m == 2, 0.28, rough)
    metal = np.where(tags_m == 2, 0.18, metal)
    rough = np.where(tags_m == 3, 0.26, rough)
    metal = np.where(tags_m == 3, 0.06, metal)
    rough = np.where(tags_m == 4, 0.22, rough)
    metal = np.where(tags_m == 4, 0.88, metal)
    rough = np.where(tags_m == 5, 0.46, rough)
    rough = np.where(tags_m == 6, 0.12, rough)

    orm_f = np.stack([ao, rough, metal], axis=-1)
    orm_f = _dilate_atlas(orm_f, cov_m, iters=6)
    orm_u8 = np.clip(orm_f * 255.0 + 0.5, 0, 255).astype(np.uint8)
    nrm_u8 = _normal_from_albedo(alb_m, strength=1.25)

    if debug_dir is not None:
        debug_dir.mkdir(parents=True, exist_ok=True)
        save_debug_png(albedo_u8, debug_dir / "albedo.png")
        save_debug_png(orm_u8, debug_dir / "orm.png")
        save_debug_png(nrm_u8, debug_dir / "normal.png")

    return {
        "albedo": encode_webp_bytes(albedo_u8, quality=88, sharp_yuv=True),
        "orm": encode_webp_bytes(orm_u8, quality=85, sharp_yuv=False),
        "normal": encode_webp_bytes(nrm_u8, quality=85, sharp_yuv=False),
    }
