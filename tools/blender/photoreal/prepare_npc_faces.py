"""Extract 30+ calibrated, eye-visible Vietnamese portraits + pixel landmarks from NPC ref sheets."""
from __future__ import annotations

import argparse
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

_HERE = Path(__file__).resolve().parent
_ROOT = _HERE.parent.parent.parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

import crop_6view as c6  # noqa: E402


def _flood_clean_backdrop(cell: Image.Image, thresh: int = 26) -> Image.Image:
    """Flood-fill studio grey/white backdrop from image borders + keep largest central component."""
    rgba = c6.remove_border_backdrop(cell, thresh=thresh, soft=8, keep_center=True)
    arr = np.array(rgba, dtype=np.uint8)
    h, w = arr.shape[:2]
    rgb = arr[..., :3].astype(np.float32)
    a = arr[..., 3] > 128

    edge_px = np.concatenate([
        rgb[:3, :].reshape(-1, 3), rgb[-3:, :].reshape(-1, 3),
        rgb[:, :3].reshape(-1, 3), rgb[:, -3:].reshape(-1, 3),
    ], axis=0)
    bg_med = np.median(edge_px, axis=0)
    sat = rgb.max(axis=2) - rgb.min(axis=2)
    dist = np.linalg.norm(rgb - bg_med[None, None, :], axis=2)
    bg_cand = (dist < float(thresh + 10)) & (sat < 18.0)

    vis = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_cand[y, x] and not vis[y, x]:
                vis[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if bg_cand[y, x] and not vis[y, x]:
                vis[y, x] = True
                q.append((y, x))
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not vis[ny, nx] and bg_cand[ny, nx]:
                vis[ny, nx] = True
                q.append((ny, nx))

    keep = a & (~vis)
    arr[..., 3] = np.where(keep, arr[..., 3], 0)
    return Image.fromarray(arr, mode="RGBA")


def _detect_face_landmarks(
    rgba: Image.Image,
    eye_y_range: tuple[float, float] = (0.36, 0.54),
    has_headgear: bool = False,
    max_half_dx: int = 132,
) -> dict[str, float]:
    """Detect eye pupils, nostrils, mouth line, chin & hairline using symmetry + sclera contrast."""
    arr = np.array(rgba, dtype=np.uint8)
    h, w = arr.shape[:2]
    rgb = arr[..., :3].astype(np.float32)
    a = arr[..., 3] > 128

    ys_a, xs_a = np.where(a)
    if len(xs_a) < 500:
        return {"cx": 512.0, "eye_y": 420.0, "half_dx": 100.0, "nose_y": 540.0, "mouth_y": 620.0, "chin_y": 730.0, "hairline_y": 240.0}

    mid_skin = a.copy()
    mid_skin[: int(h * 0.20), :] = False
    mid_skin[int(h * 0.74) :, :] = False
    mid_skin[:, : int(w * 0.20)] = False
    mid_skin[:, int(w * 0.80) :] = False
    mid_skin &= (rgb[..., 0] > 95) & (rgb[..., 0] > rgb[..., 1] + 5) & (rgb[..., 1] >= rgb[..., 2] - 6)
    ys_s, xs_s = np.where(mid_skin)
    cx = float(np.median(xs_s)) if len(xs_s) > 200 else 512.0
    face_w = float(np.percentile(xs_s, 92) - np.percentile(xs_s, 8)) if len(xs_s) > 200 else 440.0
    icx = int(round(cx))

    lum = rgb.mean(axis=2)
    half_inner = 64
    half_outer = max_half_dx

    ey0 = max(20, int(h * eye_y_range[0]))
    ey1 = min(h - 40, int(h * eye_y_range[1]))

    best_score = -1e9
    best_eye_y = float(0.45 * h)
    best_lx = cx - face_w * 0.22
    best_rx = cx + face_w * 0.22
    for sy in range(ey0, ey1, 2):
        row_l = lum[max(0, sy - 4) : min(h, sy + 5), max(0, icx - half_outer) : max(1, icx - half_inner)].mean(axis=0)
        row_r = lum[max(0, sy - 4) : min(h, sy + 5), min(w - 1, icx + half_inner) : min(w, icx + half_outer)].mean(axis=0)
        if not len(row_l) or not len(row_r):
            continue
        il = int(np.argmin(row_l))
        ir = int(np.argmin(row_r))
        lx_cand = float(max(0, icx - half_outer) + il)
        rx_cand = float(min(w - 1, icx + half_inner) + ir)
        sclera_l = float(np.percentile(lum[max(0, sy - 4) : min(h, sy + 5), max(0, int(lx_cand) - 22) : min(w, int(lx_cand) + 23)], 88))
        sclera_r = float(np.percentile(lum[max(0, sy - 4) : min(h, sy + 5), max(0, int(rx_cand) - 22) : min(w, int(rx_cand) + 23)], 88))
        # Anti-eyebrow check: if a dark pupil exists 10..34px BELOW candidate row, this row is the eyebrow, NOT the eye!
        by0, by1 = min(h - 2, sy + 10), min(h, sy + 36)
        brow_pen = 0.0
        if by1 > by0 + 4:
            sub_l = float(np.min(lum[by0:by1, max(0, int(lx_cand) - 8) : min(w, int(lx_cand) + 9)].mean(axis=1)))
            sub_r = float(np.min(lum[by0:by1, max(0, int(rx_cand) - 8) : min(w, int(rx_cand) + 9)].mean(axis=1)))
            cand_iris = 0.5 * (float(row_l[il]) + float(row_r[ir]))
            below_iris = 0.5 * (sub_l + sub_r)
            if below_iris < cand_iris + 24.0:
                brow_pen = (cand_iris + 24.0 - below_iris) * 3.0
        iris_dark = 255.0 - 0.5 * (float(row_l[il]) + float(row_r[ir]))
        sym_pen = abs((icx - lx_cand) - (rx_cand - icx)) * 1.15
        sclera_bonus = max(0.0, 0.5 * (sclera_l + sclera_r) - 135.0) * 1.6
        score = iris_dark + sclera_bonus - sym_pen - brow_pen
        if score > best_score:
            best_score = score
            best_eye_y = float(sy)
            best_lx = lx_cand
            best_rx = rx_cand

    eye_y = best_eye_y
    lx, rx = best_lx, best_rx
    refined_cx = 0.5 * (lx + rx)
    half_dx = max(72.0, min(145.0, 0.5 * (rx - lx)))
    icx_r = int(round(refined_cx))

    n_y0 = min(h - 30, int(eye_y + half_dx * 1.00))
    n_y1 = min(h - 20, int(eye_y + half_dx * 1.48))
    nose_y = float(eye_y + half_dx * 1.24)
    if n_y1 > n_y0 + 4:
        nc = lum[n_y0:n_y1, max(0, icx_r - int(half_dx * 0.34)) : min(w, icx_r + int(half_dx * 0.34))].mean(axis=1)
        nose_y = float(n_y0 + int(np.argmin(nc)))

    m_y0 = min(h - 20, int(nose_y + max(28.0, half_dx * 0.44)))
    m_y1 = min(h - 10, int(nose_y + max(82.0, half_dx * 0.90)))
    mouth_y = float(nose_y + half_dx * 0.66)
    if m_y1 > m_y0 + 4:
        patch_m = rgb[m_y0:m_y1, max(0, icx_r - int(half_dx * 0.38)) : min(w, icx_r + int(half_dx * 0.38))]
        row_lum = patch_m.mean(axis=(1, 2))
        row_warm = (patch_m[..., 0] - patch_m[..., 2]).mean(axis=1)
        m_score = (255.0 - row_lum) + 0.55 * row_warm
        mouth_y = float(m_y0 + int(np.argmax(m_score)))

    chin_default = mouth_y + half_dx * 0.95
    chin_y = float(min(h - 12, chin_default))
    ch_y0 = min(h - 20, int(mouth_y + half_dx * 0.62))
    ch_y1 = min(h - 6, int(mouth_y + half_dx * 1.25))
    if ch_y1 > ch_y0 + 6:
        chin_col = lum[ch_y0:ch_y1, max(0, icx_r - int(half_dx * 0.25)) : min(w, icx_r + int(half_dx * 0.25))].mean(axis=1)
        if np.min(chin_col) < np.median(chin_col) * 0.92:
            chin_cand = float(ch_y0 + int(np.argmin(chin_col)))
            chin_y = float(0.65 * chin_default + 0.35 * chin_cand)

    if has_headgear:
        # Stay strictly below cap/hat brim on clean lower-forehead/brow band
        hairline_y = float(max(12.0, eye_y - half_dx * 0.85))
    else:
        hl_y0 = max(10, int(eye_y - half_dx * 2.05))
        hl_y1 = max(hl_y0 + 10, int(eye_y - half_dx * 0.55))
        col_hl = lum[hl_y0:hl_y1, max(0, icx_r - 18) : min(w, icx_r + 18)].mean(axis=1)
        grad = np.diff(col_hl)
        hairline_y = float(hl_y0 + int(np.argmax(grad))) if len(grad) else float(eye_y - half_dx * 1.35)
        hairline_y = float(max(eye_y - half_dx * 1.75, min(eye_y - half_dx * 0.95, hairline_y)))

    return {
        "cx": round(refined_cx, 1),
        "eye_y": round(eye_y, 1),
        "half_dx": round(half_dx, 1),
        "nose_y": round(nose_y, 1),
        "mouth_y": round(mouth_y, 1),
        "chin_y": round(chin_y, 1),
        "hairline_y": round(hairline_y, 1),
    }


def _clean_mouth_and_forehead(
    rgba: Image.Image,
    lm: dict[str, float],
    has_headgear: bool = False,
    clean_teeth: bool = False,
) -> Image.Image:
    """Seamlessly close open-smile teeth by interpolating upper/lower lip colors column-wise."""
    if not clean_teeth:
        return rgba
    arr = np.array(rgba, dtype=np.uint8)
    rgb = arr[..., :3].astype(np.float32)
    h, w = rgb.shape[:2]
    cx = float(lm["cx"])
    dx = float(lm["half_dx"])
    my = float(lm["mouth_y"])

    mx0 = max(0, int(round(cx - dx * 0.68)))
    mx1 = min(w, int(round(cx + dx * 0.68)))
    my0 = max(0, int(round(my - 4)))
    my1 = min(h, int(round(my + dx * 0.42)))
    if mx1 > mx0 + 8 and my1 > my0 + 8:
        lip_patch = rgb[my0:my1, mx0:mx1].copy()
        patch_lum = lip_patch.mean(axis=2)
        patch_chroma = (lip_patch[..., 0] - lip_patch[..., 2]) / np.maximum(lip_patch[..., 0], 1.0)
        yy, xx = np.mgrid[my0:my1, mx0:mx1]
        y_center = my + dx * 0.18
        x_norm = np.abs(xx - cx) / max(1.0, dx * 0.64)
        # Smiling mouth arcs upward at outer corners
        smile_curve = y_center - (x_norm * x_norm) * (dx * 0.09)
        y_half = max(10.0, dx * 0.22)
        y_norm = np.abs(yy - smile_curve) / y_half
        oval = (x_norm * x_norm + y_norm * y_norm) < 1.0
        teeth_mask = oval & (patch_lum > 136.0) & (patch_chroma < 0.28)
        if np.sum(teeth_mask) >= 6:
            t_outer = np.array(Image.fromarray(teeth_mask.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(15)), dtype=np.uint8) > 128
            fill = lip_patch.copy()
            ph, pw = lip_patch.shape[:2]
            for col in range(pw):
                ys = np.where(t_outer[:, col])[0]
                if not len(ys):
                    continue
                y_a = int(ys[0])
                y_b = int(ys[-1])
                top_c = lip_patch[max(0, y_a - 6) : max(1, y_a + 1), col].mean(axis=0)
                bot_c = lip_patch[min(ph - 1, y_b) : min(ph, y_b + 7), col].mean(axis=0)
                mid_y = 0.48 * (y_a + y_b)
                y_pad0 = max(0, y_a - 16)
                y_pad1 = min(ph - 1, y_b + 16)
                for row_y in range(y_pad0, y_pad1 + 1):
                    t = np.clip((row_y - y_a) / max(1.0, float(y_b - y_a)), 0.0, 1.0)
                    base = (1.0 - t) * top_c + t * bot_c
                    d_mid = abs(row_y - mid_y) / max(2.8, dx * 0.030)
                    crease = 1.0 - 0.28 * float(np.exp(-0.5 * d_mid * d_mid))
                    fill[row_y, col] = np.clip(base * np.array([1.06, 0.94, 0.91], dtype=np.float32) * crease, 45.0, 220.0)
            fill_s = np.array(Image.fromarray(fill.astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=2.5)), dtype=np.float32)
            blur_m = np.array(Image.fromarray(t_outer.astype(np.uint8) * 255).filter(ImageFilter.GaussianBlur(radius=4.0)), dtype=np.float32) / 255.0
            lip_patch = blur_m[..., None] * fill_s + (1.0 - blur_m[..., None]) * lip_patch
            rgb[my0:my1, mx0:mx1] = np.clip(lip_patch, 0.0, 255.0)
            t_ys = np.where(teeth_mask)[0] + my0
            lm["mouth_y"] = round(float(np.median(t_ys)), 1)

    arr[..., :3] = np.clip(rgb, 0.0, 255.0).astype(np.uint8)
    return Image.fromarray(arr, mode="RGBA")


def _crop_portrait(img: Image.Image, box_norm: tuple[float, float, float, float], size: int = 1024, thresh: int = 24) -> Image.Image:
    w, h = img.size
    x0, y0, x1, y1 = [int(round(c)) for c in (box_norm[0] * w, box_norm[1] * h, box_norm[2] * w, box_norm[3] * h)]
    cell = img.crop((x0, y0, x1, y1))
    rgba = _flood_clean_backdrop(cell, thresh=thresh)
    padded = c6.trim_and_pad(rgba, size=size, margin=0.14)
    # Place foreground within vertical band [0.05..0.77] so chin_y never hits project_6view's 0.84 bottom clamp
    arr = np.array(padded, dtype=np.uint8)
    ys, xs = np.where(arr[..., 3] > 64)
    if len(ys):
        y_top, y_bot = int(ys.min()), int(ys.max())
        x_l, x_r = int(xs.min()), int(xs.max())
        max_bot = int(size * 0.77)
        if y_bot > max_bot:
            crop = padded.crop((x_l, y_top, x_r + 1, y_bot + 1))
            cw, ch = crop.size
            max_h = int(size * 0.71)
            max_w = int(size * 0.72)
            sc = min(max_w / max(1, cw), max_h / max(1, ch), 1.0)
            nw, nh = max(1, int(round(cw * sc))), max(1, int(round(ch * sc)))
            res = crop.resize((nw, nh), Image.Resampling.LANCZOS)
            out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
            oy = max(int(size * 0.05), max_bot - nh)
            ox = (size - nw) // 2
            out.paste(res, (ox, oy))
            return out
    return padded


def _studio_flood_backdrop(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Flood-fill uniform light neutral studio backdrop from cell borders."""
    h, w = rgb.shape[:2]
    f = rgb.astype(np.float32)
    edge_px = np.concatenate(
        [f[:3, :].reshape(-1, 3), f[-3:, :].reshape(-1, 3), f[:, :3].reshape(-1, 3), f[:, -3:].reshape(-1, 3)],
        axis=0,
    )
    bg_med = np.median(edge_px, axis=0)
    sat = f.max(axis=2) - f.min(axis=2)
    dist = np.linalg.norm(f - bg_med[None, None, :], axis=2)
    bg_cand = (dist < 28.0) & (sat < 16.0)
    vis = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_cand[y, x] and not vis[y, x]:
                vis[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if bg_cand[y, x] and not vis[y, x]:
                vis[y, x] = True
                q.append((y, x))
    while q:
        cy, cx = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < h and 0 <= nx < w and not vis[ny, nx] and bg_cand[ny, nx]:
                vis[ny, nx] = True
                q.append((ny, nx))
    return (~vis), bg_med


def _blur2d(arr: np.ndarray, sigma: float) -> np.ndarray:
    im = Image.fromarray(np.clip(arr, 0.0, 255.0).astype(np.uint8) if arr.max() > 1.5 else np.clip(arr * 255.0, 0.0, 255.0).astype(np.uint8), mode="L")
    # Run float convolution via ImageFilter.GaussianBlur cleanly in float scale
    sc = float(np.max(np.abs(arr))) if arr.size else 1.0
    if sc <= 1e-6:
        return np.zeros_like(arr, dtype=np.float32)
    u8 = np.clip((arr / sc) * 255.0, 0.0, 255.0).astype(np.uint8)
    bl = Image.fromarray(u8, mode="L").filter(ImageFilter.GaussianBlur(radius=max(0.5, float(sigma))))
    return np.array(bl, dtype=np.float32) * (sc / 255.0)


def _detect_studio_eyes(rgb: np.ndarray) -> dict[str, object]:
    """Locate straight-on pupil centers + rough hairline/backdrop avoiding thick-brow traps."""
    import math as _m

    h, w = rgb.shape[:2]
    fg, bg = _studio_flood_backdrop(rgb)
    f = rgb.astype(np.float32)
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    skin = fg & (r > g + 4.0) & (r > b + 12.0) & (g >= b - 4.0) & (r > 65.0) & ((r - b) < 115.0)
    ys_fg, _ = np.where(fg)
    y_top_fg = int(ys_fg.min()) if len(ys_fg) else int(0.05 * h)
    sat = f.max(axis=2) - f.min(axis=2)
    dark_shirt = fg & (lum < 82.0) & (sat < 22.0)
    mid_x0, mid_x1 = int(0.35 * w), int(0.65 * w)
    s0 = y_top_fg + int(0.55 * (h - y_top_fg))
    s_rows = np.where(dark_shirt[s0:, mid_x0:mid_x1].mean(axis=1) > 0.40)[0]
    y_shirt = (s0 + int(s_rows[0])) if len(s_rows) else int(0.86 * h)
    person_h = max(60.0, float(y_shirt - y_top_fg))

    hb0, hb1 = y_top_fg + int(0.32 * person_h), min(h, y_top_fg + int(0.65 * person_h))
    col_counts = skin[hb0:hb1, :].sum(axis=0)
    if col_counts.max() > 5:
        good_x = np.where(col_counts > 0.32 * col_counts.max())[0]
        x0, x1 = int(good_x.min()), int(good_x.max())
    else:
        x0, x1 = int(0.28 * w), int(0.72 * w)
    cx_est = 0.5 * (x0 + x1)
    fw = max(24.0, float(x1 - x0))
    core_x0, core_x1 = max(0, int(cx_est - 0.22 * fw)), min(w, int(cx_est + 0.22 * fw))
    row_skin = skin[:, core_x0:core_x1].mean(axis=1)
    up_rows = np.where(row_skin[y_top_fg:y_shirt] > 0.55)[0]
    hairline_y = float(y_top_fg + int(up_rows[0])) if len(up_rows) else float(y_top_fg + 0.18 * person_h)

    c_nx0, c_nx1 = max(0, int(cx_est - 0.12 * fw)), min(w, int(cx_est + 0.12 * fw))
    sm_c = np.convolve(lum[:, c_nx0:c_nx1].mean(axis=1), np.ones(5) / 5.0, mode="same")
    dg = np.diff(sm_c)
    js0 = int(hairline_y + 0.62 * max(30.0, y_shirt - hairline_y))
    js1 = max(js0 + 10, y_shirt - int(0.06 * person_h))
    c_cand = np.arange(js0, min(len(dg), js1))
    chin_r = float(c_cand[int(np.argmin(dg[c_cand]))]) if len(c_cand) else float(hairline_y + 1.18 * fw)
    est_fh = max(1.0 * fw, min(1.55 * fw, chin_r - hairline_y))
    eb_y0 = max(0, int(hairline_y + 0.18 * est_fh))
    eb_y1 = min(h, int(max(hairline_y + 0.62 * est_fh, y_top_fg + 0.52 * person_h)))

    def _imap(bx0: int, bx1: int) -> np.ndarray:
        patch = lum[eb_y0:eb_y1, bx0:bx1].astype(np.float32)
        bg_loc = _blur2d(patch, max(3.0, 0.06 * fw))
        score = np.clip(bg_loc - patch, 0.0, None)
        score *= np.linspace(0.75, 1.15, patch.shape[0], dtype=np.float32)[:, None]
        imap = _blur2d(score, max(1.8, 0.025 * fw))
        imap[:3, :] = 0
        imap[-3:, :] = 0
        imap[:, :3] = 0
        imap[:, -3:] = 0
        return imap

    lb0, lb1 = max(0, int(cx_est - 0.38 * fw)), max(1, int(cx_est - 0.09 * fw))
    rb0, rb1 = min(w - 1, int(cx_est + 0.09 * fw)), min(w, int(cx_est + 0.38 * fw))
    il, ir = _imap(lb0, lb1), _imap(rb0, rb1)
    prof_y = il.max(axis=1) + ir.max(axis=1)
    top_py = int(np.argmax(prof_y))
    sep = max(4, int(round(0.08 * fw)))
    l0 = min(len(prof_y) - 1, top_py + sep)
    l1 = min(len(prof_y), top_py + max(sep + 4, int(round(0.36 * fw))))
    yr0 = 0
    if l1 > l0 + 1:
        lp = l0 + int(np.argmax(prof_y[l0:l1]))
        dip = float(prof_y[top_py:lp].min()) if lp > top_py else float(prof_y[top_py])
        if float(prof_y[lp]) >= 0.45 * float(prof_y[top_py]) and dip <= 0.85 * float(prof_y[lp]):
            yr0 = max(0, (top_py + lp) // 2)

    def _ext(im: np.ndarray, bx0: int, ym: int) -> tuple[float, float]:
        sub = im.copy()
        if ym > 0:
            sub[:ym, :] = 0
        py, px = np.unravel_index(np.argmax(sub), sub.shape)
        wy0, wy1 = max(0, py - 2), min(sub.shape[0], py + 3)
        wx0, wx1 = max(0, px - 2), min(sub.shape[1], px + 3)
        wp = np.maximum(0.0, sub[wy0:wy1, wx0:wx1] - 0.5 * sub[py, px])
        s = float(wp.sum()) + 1e-6
        yy, xx = np.mgrid[wy0:wy1, wx0:wx1]
        return float((xx * wp).sum() / s) + bx0, float((yy * wp).sum() / s) + eb_y0

    lx, ly = _ext(il, lb0, yr0)
    rx, ry = _ext(ir, rb0, yr0)
    if abs(ly - ry) > 0.055 * fw:
        yb = max(ly, ry) - eb_y0
        blo = max(0, int(round(yb - 0.06 * fw)))
        bhi = min(il.shape[0], int(round(yb + 0.06 * fw)) + 1)
        il_b = il.copy(); il_b[:blo, :] = 0; il_b[bhi:, :] = 0
        ir_b = ir.copy(); ir_b[:blo, :] = 0; ir_b[bhi:, :] = 0
        lx, ly = _ext(il_b, lb0, 0)
        rx, ry = _ext(ir_b, rb0, 0)

    dx, dy = rx - lx, ry - ly
    return {
        "cx": 0.5 * (lx + rx),
        "eye_y": 0.5 * (ly + ry),
        "half_dx": max(0.16 * fw, 0.5 * _m.hypot(dx, dy)),
        "tilt_deg": _m.degrees(_m.atan2(dy, dx)) if abs(_m.degrees(_m.atan2(dy, dx))) <= 12.0 else 0.0,
        "hairline_y": hairline_y,
        "bg": bg.tolist(),
    }


def align_studio_portrait(img: Image.Image, cid: str, out_dir: Path) -> tuple[Image.Image, dict[str, object]]:
    """Align a clean studio headshot onto 1024x1024 RGBA (cx=512, eye_y=445, half_dx=102) & calibrate lower-face Y."""
    import math as _m

    rgb = np.array(img.convert("RGB"), dtype=np.uint8)
    lm = _detect_studio_eyes(rgb)
    tgt_cx, tgt_eye_y, tgt_half_dx = 512.0, 445.0, 102.0
    cur_hdx = float(lm["half_dx"])
    scale = tgt_half_dx / max(12.0, cur_hdx)
    rad = _m.radians(float(lm["tilt_deg"]))
    ca, sa = _m.cos(rad) / scale, _m.sin(rad) / scale
    a, b = ca, -sa
    c = float(lm["cx"]) - a * tgt_cx - b * tgt_eye_y
    d, e = sa, ca
    f_off = float(lm["eye_y"]) - d * tgt_cx - e * tgt_eye_y
    bg = lm["bg"]
    aligned = img.convert("RGB").transform(
        (1024, 1024),
        Image.Transform.AFFINE,
        (a, b, c, d, e, f_off),
        resample=Image.Resampling.BICUBIC,
        fillcolor=(int(round(bg[0])), int(round(bg[1])), int(round(bg[2]))),
    )
    if cur_hdx < 75.0:
        aligned = aligned.filter(ImageFilter.UnsharpMask(radius=1.2, percent=42, threshold=4))

    arr = np.array(aligned, dtype=np.uint8)
    fg, _ = _studio_flood_backdrop(arr)
    alpha = np.clip((_blur2d(fg.astype(np.float32), 1.1) - 0.15) / 0.70, 0.0, 1.0)
    rgba = np.dstack([arr, (alpha * 255.0).round().astype(np.uint8)])
    out_img = Image.fromarray(rgba, mode="RGBA")
    out_img.save(out_dir / f"{cid}.png")

    af = arr.astype(np.float32)
    alum = 0.299 * af[..., 0] + 0.587 * af[..., 1] + 0.114 * af[..., 2]
    cx_i = int(tgt_cx)
    col_lum = alum[:, cx_i - 42 : cx_i + 42].mean(axis=1)
    col_red = (af[:, cx_i - 42 : cx_i + 42, 0] - af[:, cx_i - 42 : cx_i + 42, 1]).mean(axis=1)
    nose_y = float(545 + int(np.argmin(col_lum[545:615])))
    m_lo, m_hi = max(635, int(nose_y) + 52), min(715, int(nose_y) + 115)
    m_smooth = np.convolve(col_lum, np.ones(11) / 11.0, mode="same")[m_lo:m_hi]
    mouth_y = float(m_lo + int(np.argmax((m_smooth - col_lum[m_lo:m_hi]) + 0.35 * np.clip(col_red[m_lo:m_hi], 0.0, 45.0))))
    c_lo, c_hi = int(mouth_y) + 68, min(820, int(mouth_y) + 135)
    shirt_rows = np.where(col_lum[730:] < 80.0)[0]
    if len(shirt_rows):
        c_hi = min(c_hi, 730 + int(shirt_rows[0]) - 10)
    if c_hi > c_lo + 6:
        dg_c = np.diff(np.convolve(col_lum, np.ones(11) / 11.0, mode="same"))
        chin_y = float(c_lo + int(np.argmin(dg_c[c_lo:c_hi])))
    else:
        chin_y = float(mouth_y + 105.0)
    chin_y = max(mouth_y + 72.0, min(815.0, chin_y))
    hairline_y = max(130.0, min(tgt_eye_y - 0.85 * tgt_half_dx, tgt_eye_y + (float(lm["hairline_y"]) - float(lm["eye_y"])) * scale))

    return out_img, {
        "path": f"{cid}.png",
        "cx": round(tgt_cx, 1),
        "eye_y": round(tgt_eye_y, 1),
        "half_dx": round(tgt_half_dx, 1),
        "nose_y": round(nose_y, 1),
        "mouth_y": round(mouth_y, 1),
        "chin_y": round(chin_y, 1),
        "hairline_y": round(hairline_y, 1),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--refs-index", default=None, type=Path, help="Legacy npc_refs/refs_index.json")
    ap.add_argument("--studio-manifest", default=None, type=Path, help="JSON mapping {grids: [[path, {slot: cid}]], standalone: {cid: path}}")
    ap.add_argument("--out-dir", default=_ROOT / "data/interim/photoreal_3d/faces", type=Path)
    ap.add_argument("--sheet-out", default=None, type=Path, help="Optional contact sheet path for visual inspection")
    args = ap.parse_args()

    if args.studio_manifest is not None:
        spec = json.loads(args.studio_manifest.read_text(encoding="utf-8"))
        args.out_dir.mkdir(parents=True, exist_ok=True)
        lm_path = args.out_dir / "landmarks.json"
        landmarks: dict[str, dict] = json.loads(lm_path.read_text(encoding="utf-8")) if lm_path.exists() else {}
        tiles = []
        for gpath, slot_map in spec.get("grids", []):
            im = Image.open(gpath).convert("RGB")
            cw, ch = im.width // 4, im.height // 2
            for slot_s, cid in slot_map.items():
                r, c = divmod(int(slot_s), 4)
                crop = im.crop((c * cw + 3, r * ch + 3, (c + 1) * cw - 3, (r + 1) * ch - 3))
                rgba, lm = align_studio_portrait(crop, cid, args.out_dir)
                landmarks[cid] = lm
                tiles.append((cid, rgba, lm))
        for cid, spath in spec.get("standalone", {}).items():
            rgba, lm = align_studio_portrait(Image.open(spath).convert("RGB"), cid, args.out_dir)
            landmarks[cid] = lm
            tiles.append((cid, rgba, lm))
        lm_path.write_text(json.dumps(landmarks, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        print(f"Studio extracted {len(tiles)} portraits -> {args.out_dir}")
        return 0

    if args.refs_index is None:
        ap.error("Provide either --studio-manifest or --refs-index")

    refs = json.loads(args.refs_index.read_text(encoding="utf-8"))
    faces_sheet = Image.open(refs["npc_ref_faces_hats"]).convert("RGB")
    g1_sheet = Image.open(refs["npc_ref_g1_safety"]).convert("RGB")
    g2_sheet = Image.open(refs["npc_ref_g2_health_edu"]).convert("RGB")
    g3_sheet = Image.open(refs["npc_ref_g3_office_tech"]).convert("RGB")
    g4_sheet = Image.open(refs["npc_ref_g4_transport"]).convert("RGB")
    g5_sheet = Image.open(refs["npc_ref_g5_food_service"]).convert("RGB")
    g6_sheet = Image.open(refs["npc_ref_g6_trades_env"]).convert("RGB")
    g7_sheet = Image.open(refs["npc_ref_g7_agri_culture_life"]).convert("RGB")

    # (key, sheet, norm_box(x0,y0,x1,y1), bg_thresh, eye_y_range, has_headgear)
    specs: list[tuple[str, Image.Image, tuple[float, float, float, float], int, tuple[float, float], bool]] = [
        # --- faces_hats sheet (tight head+neck crops exclude background guide lines & collars) ---
        ("young_m", faces_sheet, (0.044, 0.194, 0.120, 0.392), 22, (0.36, 0.51), False),
        ("ath_m", faces_sheet, (0.164, 0.194, 0.240, 0.392), 22, (0.36, 0.51), False),
        ("weath_m", faces_sheet, (0.284, 0.194, 0.360, 0.392), 22, (0.36, 0.51), False),
        ("young_f", faces_sheet, (0.524, 0.194, 0.600, 0.392), 22, (0.36, 0.51), False),
        ("auntie_f", faces_sheet, (0.764, 0.194, 0.840, 0.392), 22, (0.36, 0.51), False),
        ("elder_f", faces_sheet, (0.884, 0.194, 0.960, 0.392), 22, (0.36, 0.51), False),
        # --- g1 safety (uniformed officers & soldier) ---
        ("cop_m", g1_sheet, (0.068, 0.232, 0.128, 0.340), 20, (0.35, 0.51), True),
        ("csgt_m", g1_sheet, (0.228, 0.232, 0.288, 0.340), 20, (0.35, 0.51), True),
        ("soldier_m", g1_sheet, (0.550, 0.230, 0.608, 0.338), 20, (0.35, 0.51), True),
        # --- g2 health & education ---
        ("doctor_m", g2_sheet, (0.072, 0.212, 0.132, 0.322), 22, (0.34, 0.50), False),
        ("nurse_f", g2_sheet, (0.210, 0.244, 0.264, 0.344), 22, (0.38, 0.54), False),
        ("aodai_f", g2_sheet, (0.468, 0.252, 0.526, 0.354), 22, (0.36, 0.52), False),
        ("child", g2_sheet, (0.600, 0.286, 0.658, 0.392), 22, (0.42, 0.56), False),
        ("student_m", g2_sheet, (0.730, 0.214, 0.788, 0.324), 22, (0.36, 0.52), False),
        # --- g3 office & executive ---
        ("office_m", g3_sheet, (0.076, 0.022, 0.126, 0.114), 22, (0.34, 0.50), False),
        ("city_f", g3_sheet, (0.408, 0.032, 0.458, 0.120), 22, (0.34, 0.50), False),
        ("exec_m", g3_sheet, (0.728, 0.022, 0.778, 0.114), 22, (0.34, 0.50), False),
        ("bank_f", g3_sheet, (0.732, 0.518, 0.780, 0.608), 22, (0.34, 0.50), False),
        # --- g4 transport ---
        ("driver_m", g4_sheet, (0.474, 0.074, 0.526, 0.168), 22, (0.34, 0.50), False),
        # --- g5 food & service ---
        ("chef_m", g5_sheet, (0.072, 0.205, 0.130, 0.308), 22, (0.34, 0.48), False),
        ("vendor_f", g5_sheet, (0.390, 0.238, 0.450, 0.335), 22, (0.35, 0.51), True),
        ("barber_m", g5_sheet, (0.548, 0.192, 0.604, 0.296), 22, (0.36, 0.52), False),
        ("sales_f", g5_sheet, (0.712, 0.210, 0.768, 0.312), 22, (0.36, 0.52), False),
        # --- g6 trades & industry ---
        ("sanit_f", g6_sheet, (0.222, 0.238, 0.282, 0.336), 22, (0.35, 0.51), True),
        ("mechanic_m", g6_sheet, (0.554, 0.198, 0.608, 0.300), 22, (0.36, 0.52), False),
        ("factory_f", g6_sheet, (0.718, 0.222, 0.774, 0.320), 22, (0.36, 0.52), True),
        ("porter_m", g6_sheet, (0.872, 0.196, 0.924, 0.298), 22, (0.36, 0.52), False),
        # --- g7 agriculture, culture, elders, monks & highland ethnic ---
        ("labor_m", g7_sheet, (0.194, 0.264, 0.246, 0.362), 22, (0.36, 0.52), False),
        ("photo_m", g7_sheet, (0.310, 0.268, 0.364, 0.366), 22, (0.39, 0.52), False),
        ("jogger_f", g7_sheet, (0.420, 0.288, 0.472, 0.382), 22, (0.36, 0.52), False),
        ("elder_m", g7_sheet, (0.526, 0.288, 0.580, 0.382), 22, (0.35, 0.51), True),
        ("elder_kinh_f", g7_sheet, (0.594, 0.308, 0.650, 0.398), 22, (0.38, 0.55), False),
        ("monk_m", g7_sheet, (0.692, 0.278, 0.744, 0.366), 22, (0.34, 0.50), False),
        ("monk_khmer", g7_sheet, (0.778, 0.282, 0.822, 0.372), 22, (0.36, 0.43), False),
        ("hmong_f", g7_sheet, (0.888, 0.292, 0.940, 0.386), 22, (0.36, 0.52), False),
    ]

    args.out_dir.mkdir(parents=True, exist_ok=True)
    landmarks: dict[str, dict] = {}
    tiles: list[tuple[str, Image.Image, dict[str, float]]] = []

    for key, src_im, box, thr, e_rng, has_hat in specs:
        raw_rgba = _crop_portrait(src_im, box, size=1024, thresh=thr)
        max_dx = 136 if key == "child" else 112
        lm = _detect_face_landmarks(raw_rgba, eye_y_range=e_rng, has_headgear=has_hat, max_half_dx=max_dx)
        rgba = _clean_mouth_and_forehead(raw_rgba, lm, has_headgear=has_hat, clean_teeth=(key == "child"))
        out_p = args.out_dir / f"{key}.png"
        rgba.save(out_p)
        landmarks[key] = {"path": f"{key}.png", **lm}
        tiles.append((key, rgba, lm))
        print(f"  [face] {key:14s} cx={lm['cx']} eye_y={lm['eye_y']} dx={lm['half_dx']} nose={lm['nose_y']} mouth={lm['mouth_y']} chin={lm['chin_y']}")

    lm_path = args.out_dir / "landmarks.json"
    lm_path.write_text(json.dumps(landmarks, indent=2) + "\n", encoding="utf-8")

    if args.sheet_out:
        cols, tw, th = 5, 320, 360
        rows = (len(tiles) + cols - 1) // cols
        canvas = Image.new("RGB", (cols * tw, rows * th), (24, 28, 34))
        draw = ImageDraw.Draw(canvas)
        for idx, (key, rgba, lm) in enumerate(tiles):
            r, c = divmod(idx, cols)
            ox, oy = c * tw, r * th
            bg = Image.new("RGBA", (1024, 1024), (218, 221, 226, 255))
            comp = Image.alpha_composite(bg, rgba).convert("RGB").resize((tw, tw), Image.Resampling.LANCZOS)
            canvas.paste(comp, (ox, oy))
            cd = ImageDraw.Draw(canvas)
            sc = tw / 1024.0
            ex0, ex1, ey = (lm["cx"] - lm["half_dx"]) * sc, (lm["cx"] + lm["half_dx"]) * sc, lm["eye_y"] * sc
            cd.line([(ox + ex0 - 12, oy + ey), (ox + ex1 + 12, oy + ey)], fill=(0, 230, 120), width=2)
            cd.ellipse([ox + ex0 - 4, oy + ey - 4, ox + ex0 + 4, oy + ey - 4], outline=(255, 70, 70), width=2)
            cd.ellipse([ox + ex1 - 4, oy + ey - 4, ox + ex1 + 4, oy + ey - 4], outline=(255, 70, 70), width=2)
            cd.line([(ox + lm["cx"] * sc - 12, oy + lm["nose_y"] * sc), (ox + lm["cx"] * sc + 12, oy + lm["nose_y"] * sc)], fill=(80, 180, 255), width=2)
            cd.line([(ox + lm["cx"] * sc - 16, oy + lm["mouth_y"] * sc), (ox + lm["cx"] * sc + 16, oy + lm["mouth_y"] * sc)], fill=(255, 200, 50), width=2)
            cd.line([(ox + lm["cx"] * sc - 12, oy + lm["chin_y"] * sc), (ox + lm["cx"] * sc + 12, oy + lm["chin_y"] * sc)], fill=(255, 90, 220), width=2)
            draw.text((ox + 8, oy + tw + 8), f"{key} | ey={lm['eye_y']:.0f} dx={lm['half_dx']:.0f} ch={lm['chin_y']:.0f}", fill=(235, 240, 248))
        args.sheet_out.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(args.sheet_out)
        print(f"wrote {args.sheet_out}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
