"""Crop 6-view vehicle sheets and multi-column NPC reference sheets into clean padded RGBA inputs."""
from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image


def _flood_rgba_cast_shadow(
    alpha: np.ndarray,
    rgb: np.ndarray,
    sat: np.ndarray,
    mean_lum: np.ndarray,
    sh_cand: np.ndarray,
    *,
    y_min: int = 0,
    grad_lim: float = 14.0,
    seed_dilate: int = 1,
    cross_semi_edge: bool = False,
) -> np.ndarray:
    """In-place 4-connected flood-fill from exterior borders across smooth cast floor shadows."""
    h, w = alpha.shape
    seed_ext = alpha <= 20
    if cross_semi_edge:
        # Cross 1-3px premultiplied anti-alias rim walls cleanly without erasing solid wires elsewhere
        seed_ext = seed_ext | ((alpha < 230) & (sat <= 12) & (mean_lum <= 218.0))
    for _ in range(max(1, seed_dilate)):
        seed_ext = (
            seed_ext
            | np.pad(seed_ext[:-1, :], ((1, 0), (0, 0)))
            | np.pad(seed_ext[1:, :], ((0, 1), (0, 0)))
            | np.pad(seed_ext[:, :-1], ((0, 0), (1, 0)))
            | np.pad(seed_ext[:, 1:], ((0, 0), (0, 1)))
        )
    edge_sh = sh_cand & seed_ext
    if y_min > 0:
        edge_sh[:y_min, :] = False
    sh_vis = np.zeros((h, w), dtype=bool)
    sq: deque[tuple[int, int]] = deque()
    ys_s, xs_s = np.where(edge_sh)
    for sy, sx in zip(ys_s.tolist(), xs_s.tolist()):
        sh_vis[sy, sx] = True
        sq.append((sx, sy))
    while sq:
        px, py = sq.popleft()
        alpha[py, px] = 0
        for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
            if y_min <= ny < h and 0 <= nx < w and sh_cand[ny, nx] and not sh_vis[ny, nx]:
                if abs(float(mean_lum[ny, nx]) - float(mean_lum[py, px])) <= grad_lim:
                    sh_vis[ny, nx] = True
                    sq.append((nx, ny))
    return sh_vis


def _keep_main_island(alpha: np.ndarray, min_area: int = 48, *, strict_single: bool = False) -> None:
    """Remove disconnected tiny spiderweb/speck artifacts while preserving 8-connected thin cranks/wires."""
    h, w = alpha.shape
    fg = alpha > 24
    comp_id = np.zeros((h, w), dtype=np.int32)
    cid = 0
    best_cid, best_area = 0, 0
    areas: dict[int, int] = {}
    ys_all, xs_all = np.where(fg)
    for sy, sx in zip(ys_all.tolist(), xs_all.tolist()):
        if comp_id[sy, sx]:
            continue
        cid += 1
        cq: deque[tuple[int, int]] = deque([(sx, sy)])
        comp_id[sy, sx] = cid
        area = 0
        while cq:
            px, py = cq.popleft()
            area += 1
            for dy in (-1, 0, 1):
                ny = py + dy
                if not (0 <= ny < h):
                    continue
                for dx in (-1, 0, 1):
                    if dx == 0 and dy == 0:
                        continue
                    nx = px + dx
                    if 0 <= nx < w and fg[ny, nx] and not comp_id[ny, nx]:
                        comp_id[ny, nx] = cid
                        cq.append((nx, ny))
        areas[cid] = area
        if area > best_area:
            best_area = area
            best_cid = cid
    if best_cid:
        if strict_single:
            keep_ids = {best_cid}
        else:
            keep_ids = {
                k
                for k, v in areas.items()
                if k == best_cid or (v >= min_area and (v >= int(best_area * 0.015) or float(alpha[comp_id == k].mean()) >= 238.0))
            }
        keep_mask = np.isin(comp_id, list(keep_ids))
        alpha[~keep_mask] = 0


def _strip_dark_bordered_holes(
    alpha: np.ndarray,
    sat: np.ndarray,
    mean_lum: np.ndarray,
    hole_cand: np.ndarray,
    dark_thresh: float,
    *,
    dark_frac: float = 0.45,
    max_area_frac: float = 0.22,
    min_b_tot: int = 12,
    contrast_mask: np.ndarray | None = None,
) -> None:
    """In-place strip of enclosed neutral studio backdrop pockets bordered by contrasting subject lines."""
    h, w = alpha.shape
    h_id = np.zeros((h, w), dtype=np.int32)
    hid = 0
    for sy in range(2, h - 2, 2):
        for sx in range(2, w - 2, 2):
            if not hole_cand[sy, sx] or h_id[sy, sx]:
                continue
            hid += 1
            hq: deque[tuple[int, int]] = deque([(sx, sy)])
            h_id[sy, sx] = hid
            pts: list[tuple[int, int]] = []
            b_dark = 0
            b_tot = 0
            while hq:
                px, py = hq.popleft()
                pts.append((px, py))
                for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                    if not (0 <= nx < w and 0 <= ny < h):
                        continue
                    if hole_cand[ny, nx]:
                        if not h_id[ny, nx]:
                            h_id[ny, nx] = hid
                            hq.append((nx, ny))
                    elif alpha[ny, nx] > 40:
                        b_tot += 1
                        if contrast_mask is not None:
                            hit_c = bool(contrast_mask[ny, nx])
                            if not hit_c:
                                sx2, sy2 = nx + (nx - px), ny + (ny - py)
                                if 0 <= sx2 < w and 0 <= sy2 < h and alpha[sy2, sx2] > 40:
                                    hit_c = bool(contrast_mask[sy2, sx2])
                            if hit_c:
                                b_dark += 1
                        elif float(mean_lum[ny, nx]) < dark_thresh:
                            b_dark += 1
            area = len(pts)
            if 18 <= area <= int(h * w * max_area_frac) and b_tot >= min_b_tot and (b_dark / b_tot) >= dark_frac:
                for px, py in pts:
                    alpha[py, px] = 0


def strip_rgba_cast_shadows(
    img: Image.Image,
    view: str,
    *,
    strip_holes: bool | None = None,
    recenter: bool = True,
    white_body: bool | None = None,
) -> Image.Image:
    """Clean exterior cast floor drop-shadows (and optional wireframe backdrop pockets) on RGBA view cutouts."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    arr = np.array(rgba, dtype=np.uint8)
    rgb = arr[..., :3].astype(np.int16)
    alpha = arr[..., 3].copy()
    sat = np.max(rgb, axis=-1) - np.min(rgb, axis=-1)
    mean_lum = np.mean(rgb, axis=-1)

    fg_c = alpha[int(h * 0.30):int(h * 0.70), int(w * 0.15):int(w * 0.85)] > 180
    lum_c = mean_lum[int(h * 0.30):int(h * 0.70), int(w * 0.15):int(w * 0.85)]
    sat_c = sat[int(h * 0.30):int(h * 0.70), int(w * 0.15):int(w * 0.85)]
    if white_body is None:
        white_body_frac = float(np.sum(fg_c & (sat_c <= 8) & (lum_c >= 232))) / max(1, int(np.sum(fg_c)))
        has_white_body = white_body_frac > 0.10
    else:
        has_white_body = bool(white_body)

    if view == "top":
        lum_bg_safe = np.where(alpha > 20, mean_lum, 202.0 if has_white_body else 224.0)
        pad_l = np.pad(lum_bg_safe, 1, mode="edge")
        loc_min = pad_l[1 : 1 + h, 1 : 1 + w].copy()
        loc_max = loc_min.copy()
        for dy in range(3):
            for dx in range(3):
                sl = pad_l[dy : dy + h, dx : dx + w]
                loc_min = np.minimum(loc_min, sl)
                loc_max = np.maximum(loc_max, sl)
        loc_rng = loc_max - loc_min

        if has_white_body:
            # White scooters (e.g. Honda SH): protect 214+ white fairings in flood/flat shadow, leaving hanging_rim to strip pale outer rim strings
            wp = (alpha > 200) & (sat <= 10) & (mean_lum >= 214.0)
            wp_guard = wp.copy()
            for _ in range(3):
                wp_guard = (
                    wp_guard
                    | np.pad(wp_guard[:-1, :], ((1, 0), (0, 0)))
                    | np.pad(wp_guard[1:, :], ((0, 1), (0, 0)))
                    | np.pad(wp_guard[:, :-1], ((0, 0), (1, 0)))
                    | np.pad(wp_guard[:, 1:], ((0, 0), (0, 1)))
                )
            sh_cand = (alpha > 20) & (sat <= 9) & (mean_lum >= 140.0) & (mean_lum <= 210.0) & (~wp_guard)
            sh_vis = _flood_rgba_cast_shadow(
                alpha, rgb, sat, mean_lum, sh_cand, y_min=0, grad_lim=11.0, seed_dilate=1, cross_semi_edge=True
            )
            flat_sh = sh_cand & (loc_rng <= 18.0)
            min_flat = 60
        else:
            # Open-frame bicycles: spare 235+ bright chrome speculars while clearing flat matte grey floor shadow ovals
            sh_cand = (alpha > 20) & (sat <= 10) & (mean_lum >= 148.0) & (mean_lum <= 236.0)
            sh_vis = _flood_rgba_cast_shadow(
                alpha, rgb, sat, mean_lum, sh_cand, y_min=0, grad_lim=14.0, seed_dilate=1, cross_semi_edge=True
            )
            flat_sh = (alpha > 20) & (sat <= 9) & (mean_lum >= 158.0) & (mean_lum <= 236.0) & (loc_rng <= 34.0)
            min_flat = 12

        h_id = np.zeros((h, w), dtype=np.int32)
        hid = 0
        ys_f, xs_f = np.where(flat_sh)
        for sy, sx in zip(ys_f.tolist(), xs_f.tolist()):
            if h_id[sy, sx]:
                continue
            hid += 1
            hq: deque[tuple[int, int]] = deque([(sx, sy)])
            h_id[sy, sx] = hid
            pts_f: list[tuple[int, int]] = []
            while hq:
                px, py = hq.popleft()
                pts_f.append((px, py))
                for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                    if 0 <= nx < w and 0 <= ny < h and flat_sh[ny, nx] and not h_id[ny, nx]:
                        h_id[ny, nx] = hid
                        hq.append((nx, ny))
            if len(pts_f) >= min_flat:
                for px, py in pts_f:
                    alpha[py, px] = 0
                    sh_vis[py, px] = True
        sh_near = sh_vis.copy()
        for _ in range(4):
            sh_near = (
                sh_near
                | np.pad(sh_near[:-1, :], ((1, 0), (0, 0)))
                | np.pad(sh_near[1:, :], ((0, 1), (0, 0)))
                | np.pad(sh_near[:, :-1], ((0, 0), (1, 0)))
                | np.pad(sh_near[:, 1:], ((0, 0), (0, 1)))
            )
            peel = sh_near & (alpha > 0) & (alpha < 245) & (sat <= 12) & ((~wp_guard) if has_white_body else True)
            if not np.any(peel):
                break
            alpha[peel] = 0
            sh_near = sh_near | peel
        if has_white_body:
            # Morphological 5px open drops <=10px hanging premultiplied-alpha shadow rim strings while protecting dark stalks & mirror heads
            fg_m = alpha > 24
            core = fg_m.copy()
            for _ in range(5):
                core = (
                    core
                    & np.pad(core[:-1, :], ((1, 0), (0, 0)))
                    & np.pad(core[1:, :], ((0, 1), (0, 0)))
                    & np.pad(core[:, :-1], ((0, 0), (1, 0)))
                    & np.pad(core[:, 1:], ((0, 0), (0, 1)))
                )
            core_u8 = np.where(core, np.uint8(255), np.uint8(0))
            _keep_main_island(core_u8, min_area=180, strict_single=False)
            keep_core = core_u8 > 0
            for _ in range(6):
                keep_core = (
                    keep_core
                    | np.pad(keep_core[:-1, :], ((1, 0), (0, 0)))
                    | np.pad(keep_core[1:, :], ((0, 1), (0, 0)))
                    | np.pad(keep_core[:, :-1], ((0, 0), (1, 0)))
                    | np.pad(keep_core[:, 1:], ((0, 0), (0, 1)))
                )
            hanging_rim = fg_m & (~keep_core) & (sat <= 12) & ((alpha < 225) | (mean_lum >= 62.0)) & (mean_lum <= 238.0)
            alpha[hanging_rim] = 0
            # Re-strip disconnected outer shadow corner lobes after thin perimeter bridge breaks
            _keep_main_island(alpha, min_area=48, strict_single=True)
    elif view in ("front", "rear"):
        y_cut = int(h * 0.77)
        sh_cand = (alpha > 20) & (sat <= 13) & (mean_lum >= 165.0) & (mean_lum <= 246.0)
        sh_vis = _flood_rgba_cast_shadow(
            alpha, rgb, sat, mean_lum, sh_cand, y_min=y_cut, grad_lim=15.0, seed_dilate=1, cross_semi_edge=True
        )
        sh_near = sh_vis.copy()
        for _ in range(4):
            sh_near = (
                sh_near
                | np.pad(sh_near[:-1, :], ((1, 0), (0, 0)))
                | np.pad(sh_near[1:, :], ((0, 1), (0, 0)))
                | np.pad(sh_near[:, :-1], ((0, 0), (1, 0)))
                | np.pad(sh_near[:, 1:], ((0, 0), (0, 1)))
            )
            peel = sh_near & (alpha > 0) & (alpha < 235) & (sat <= 12)
            peel[:y_cut, :] = False
            if not np.any(peel):
                break
            alpha[peel] = 0
            sh_near = sh_near | peel

    do_holes = False if strip_holes is None else strip_holes
    if do_holes:
        hole_cand = (alpha > 20) & (sat <= 10) & (mean_lum >= 212.0) & (mean_lum <= 248.0)
        _strip_dark_bordered_holes(
            alpha, sat, mean_lum, hole_cand, dark_thresh=202.0, dark_frac=0.22, max_area_frac=0.12, min_b_tot=6
        )

    _keep_main_island(alpha, min_area=48, strict_single=has_white_body)
    arr[..., 3] = alpha
    out_im = Image.fromarray(arr)
    return trim_and_pad(out_im, size=w, margin=0.08) if recenter else out_im


def remove_border_backdrop(
    img: Image.Image,
    thresh: int = 24,
    soft: int = 12,
    keep_center: bool = True,
    adaptive: bool = False,
    strip_holes: bool = True,
    strip_hairlines: bool = False,
) -> Image.Image:
    """Flood-fill remove studio backdrop from borders and enclosed gaps, keeping the center subject."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    arr = np.array(rgba, dtype=np.uint8)
    rgb = arr[..., :3].astype(np.int16)

    border_samples = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0)
    bg = np.median(border_samples, axis=0)
    noise_samples = border_samples
    if h > 8 and w > 8:
        inset_samples = np.concatenate([rgb[3, 3:-3], rgb[-4, 3:-3], rgb[3:-3, 3], rgb[3:-3, -4]], axis=0)
        noise_samples = inset_samples
        if np.median(border_samples) < 210 and np.percentile(inset_samples, 90) > 235:
            bg = np.median(inset_samples, axis=0)

    if adaptive:
        bord_med = float(np.median(np.max(np.abs(noise_samples - bg[None, :]), axis=-1)))
        eff_thresh = min(thresh, 6 if bord_med <= 1.5 else (9 if bord_med <= 3.5 else thresh))
        eff_soft = min(soft, max(3, eff_thresh // 2)) if eff_thresh < thresh else soft
    else:
        eff_thresh = thresh
        eff_soft = soft

    diff = np.max(np.abs(rgb - bg[None, None, :]), axis=-1)
    visited = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        q.append((x, 0))
        q.append((x, h - 1))
    for y in range(1, h - 1):
        q.append((0, y))
        q.append((w - 1, y))
    if h > 8 and w > 8:
        for x in range(3, w - 3):
            q.append((x, 3))
            q.append((x, h - 4))
        for y in range(4, h - 4):
            q.append((3, y))
            q.append((w - 4, y))

    limit = eff_thresh + eff_soft
    alpha = arr[..., 3].copy()
    while q:
        x, y = q.popleft()
        if visited[y, x]:
            continue
        d = int(diff[y, x])
        if d > limit:
            continue
        visited[y, x] = True
        if d <= eff_thresh:
            alpha[y, x] = 0
            for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if 0 <= nx < w and 0 <= ny < h and not visited[ny, nx]:
                    q.append((nx, ny))
        else:
            a = int(255 * (d - eff_thresh) / max(1, eff_soft))
            alpha[y, x] = min(alpha[y, x], a)

    # Drop faint darker-than-backdrop cast shadow under tires/shoes on white studio sheets without eroding grey car bumpers
    sat = np.max(rgb, axis=-1) - np.min(rgb, axis=-1)
    mean_lum = np.mean(rgb, axis=-1)
    bg_lum_val = float(np.mean(bg))
    if bg_lum_val > 205.0:
        darker_than_bg = mean_lum < (bg_lum_val - 6.0)
        near_bg = (diff <= eff_thresh + 10) & (sat <= 14) & (alpha > 0) & darker_than_bg
        shadow_zone = np.zeros((h, w), dtype=bool)
        shadow_zone[int(h * 0.74):, :] = True
        alpha[near_bg & shadow_zone] = 0

    # Flood-fill softer exterior-connected studio cast shadows (e.g. grey oval halos in top/elevation bike sheets)
    if bg_lum_val > 215.0:
        sh_cand = (
            (alpha > 0)
            & (sat <= 13)
            & (mean_lum >= 168.0)
            & (mean_lum <= bg_lum_val - 4.0)
            & (diff <= 82)
        )
        _flood_rgba_cast_shadow(alpha, rgb, sat, mean_lum, sh_cand, y_min=0, grad_lim=18.0)

    if strip_holes and bg_lum_val > 95.0:
        # Remove enclosed studio backdrop pockets (spokes, bicycle frame triangles, wheel-arch gaps)
        # matching exact uniform studio backdrop color without touching car windshields or painted panels.
        pad_l = np.pad(mean_lum, 1, mode="edge")
        loc_min = pad_l[1 : 1 + h, 1 : 1 + w].copy()
        loc_max = loc_min.copy()
        for dy in range(3):
            for dx in range(3):
                sl = pad_l[dy : dy + h, dx : dx + w]
                loc_min = np.minimum(loc_min, sl)
                loc_max = np.maximum(loc_max, sl)
        loc_rng = loc_max - loc_min
        if bg_lum_val > 205.0:
            hole_cand = (
                (alpha > 20)
                & (diff <= max(eff_thresh, 20))
                & (sat <= 12)
                & (mean_lum >= bg_lum_val - 18.0)
            )
            _strip_dark_bordered_holes(
                alpha, sat, mean_lum, hole_cand, dark_thresh=bg_lum_val - 38.0, dark_frac=0.45, max_area_frac=0.22, min_b_tot=12
            )
        else:
            # Neutral #808080 backdrop: strip ONLY exact uniform studio backdrop pockets
            # (e.g. bicycle frame triangles & spoke gaps), never shaded matte-grey car doors.
            hole_cand = (
                (alpha > 20)
                & (diff <= 4)
                & (sat <= 4)
                & (loc_rng <= 5.0)
                & (np.abs(mean_lum - bg_lum_val) <= 4.0)
            )
            border_contrast = (diff >= 12) | (sat >= 12) | (np.abs(mean_lum - bg_lum_val) >= 12.0)
            _strip_dark_bordered_holes(
                alpha, sat, mean_lum, hole_cand, dark_thresh=bg_lum_val - 22.0,
                dark_frac=0.52, max_area_frac=0.14, min_b_tot=8, contrast_mask=border_contrast,
            )

    if strip_hairlines and h > 16 and w > 16:
        # Remove thin <=3px light-grey drafting guide hairlines crossing studio margins
        fg_hl = alpha > 20
        cand_hl = fg_hl & (sat <= 22) & (diff <= 72)
        pad_v = np.pad(fg_hl.astype(np.int16), ((4, 4), (0, 0)), mode="constant")
        v_sum = sum(pad_v[k : k + h, :] for k in range(9))
        pad_h = np.pad(fg_hl.astype(np.int16), ((0, 0), (4, 4)), mode="constant")
        h_sum = sum(pad_h[:, k : k + w] for k in range(9))
        alpha[cand_hl & ((v_sum <= 3) | (h_sum <= 3))] = 0

    if keep_center:
        # Keep only the main connected foreground island intersecting the central band
        fg = alpha > 24
        comp_id = np.zeros((h, w), dtype=np.int32)
        cid = 0
        best_cid, best_score = 0, -1.0
        cx0, cy0 = w * 0.5, h * 0.5
        for sy in range(0, h, 4):
            for sx in range(0, w, 4):
                if not fg[sy, sx] or comp_id[sy, sx]:
                    continue
                cid += 1
                cq: deque[tuple[int, int]] = deque([(sx, sy)])
                comp_id[sy, sx] = cid
                area = 0
                sum_x = 0.0
                sum_y = 0.0
                while cq:
                    px, py = cq.popleft()
                    area += 1
                    sum_x += px
                    sum_y += py
                    for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                        if 0 <= nx < w and 0 <= ny < h and fg[ny, nx] and not comp_id[ny, nx]:
                            comp_id[ny, nx] = cid
                            cq.append((nx, ny))
                mx, my = sum_x / area, sum_y / area
                dist_norm = ((mx - cx0) / max(1.0, w)) ** 2 + ((my - cy0) / max(1.0, h)) ** 2
                score = area / (1.0 + 18.0 * dist_norm)
                if area >= 64 and score > best_score:
                    best_score = score
                    best_cid = cid
        if best_cid:
            keep = comp_id == best_cid
            alpha[~keep] = 0

    arr[..., 3] = alpha
    return Image.fromarray(arr)


def trim_and_pad(rgba: Image.Image, size: int = 1024, margin: float = 0.08) -> Image.Image:
    """Trim transparent borders and center subject onto a square RGBA canvas."""
    alpha = rgba.getchannel("A")
    mask = alpha.point(lambda a: 255 if a > 20 else 0)
    bbox = mask.getbbox()
    if not bbox:
        return rgba.resize((size, size), Image.Resampling.LANCZOS)
    cropped = rgba.crop(bbox)
    cw, ch = cropped.size
    inner = int(size * (1.0 - 2.0 * margin))
    scale = min(inner / max(1, cw), inner / max(1, ch))
    nw, nh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(resized, ((size - nw) // 2, (size - nh) // 2), resized)
    return canvas


def _find_caption_cut_y(cell_rgb: Image.Image, default_frac: float = 0.895) -> int:
    """Locate the clean horizontal gap between a grid6 vehicle view and its bottom label caption."""
    arr = np.asarray(cell_rgb, dtype=np.int16)
    ch, cw = arr.shape[:2]
    bg = np.median(arr[min(6, ch - 1), :, :], axis=0)
    diff = np.max(np.abs(arr - bg[None, None, :]), axis=2)
    row_fg = np.sum(diff > 16, axis=1)
    y_scan_lo = int(round(ch * 0.78))
    y_scan_hi = int(round(ch * 0.96))
    # Look for a text-label band near the bottom separated from the vehicle by >= 4 empty background rows
    empty_runs: list[tuple[int, int]] = []
    cur_start: int | None = None
    for y in range(y_scan_lo, min(ch, y_scan_hi)):
        if int(row_fg[y]) <= max(2, int(cw * 0.004)):
            if cur_start is None:
                cur_start = y
        else:
            if cur_start is not None:
                empty_runs.append((cur_start, y - 1))
                cur_start = None
    if cur_start is not None:
        empty_runs.append((cur_start, min(ch, y_scan_hi) - 1))
    # Pick the lowest clear gap below any foreground content above y=0.80*ch that precedes a label band
    for g0, g1 in reversed(empty_runs):
        if g1 - g0 >= 3 and g0 >= int(round(ch * 0.80)):
            has_label_below = bool(np.any(row_fg[g1 + 1 : min(ch, y_scan_hi + 8)] > 4))
            if has_label_below:
                return (g0 + g1) // 2
    return int(round(ch * default_frac))


def crop_grid6(
    src_path: Path,
    out_dir: Path,
    size: int = 1024,
    *,
    inset_px: int = 6,
    thresh: int = 24,
    soft: int = 10,
    adaptive: bool = True,
    strip_hairlines: bool = False,
    rembg: bool = False,
    y_max_frac: float = 0.895,
) -> dict[str, str]:
    """Crop a 3x2 sheet (`FRONT, REAR, LEFT / RIGHT, TOP, BOTTOM`) into padded RGBA views."""
    out_dir.mkdir(parents=True, exist_ok=True)
    im = Image.open(src_path).convert("RGB")
    w, h = im.size
    cw, ch = w / 3.0, h / 2.0
    names = [
        ("front", 0, 0),
        ("rear", 1, 0),
        ("left", 2, 0),
        ("right", 0, 1),
        ("top", 1, 1),
        ("bottom", 2, 1),
    ]
    rembg_fn = None
    rembg_sess = None
    if rembg:
        try:
            import rembg as _rembg  # type: ignore

            rembg_fn = _rembg.remove
            rembg_sess = _rembg.new_session("u2net")
        except ImportError:
            rembg_fn = None

    out: dict[str, str] = {}
    for label, gx, gy in names:
        x0 = min(w - 1, max(0, int(round(gx * cw)) + inset_px))
        x1 = max(x0 + 1, min(w, int(round((gx + 1) * cw)) - inset_px))
        y0 = min(h - 1, max(0, int(round(gy * ch)) + inset_px))
        y_cell_end = min(h, int(round((gy + 1) * ch)))
        raw_cell = im.crop((x0, y0, x1, y_cell_end))
        cut_rel = _find_caption_cut_y(raw_cell, default_frac=y_max_frac)
        cell = raw_cell.crop((0, 0, raw_cell.width, max(32, min(raw_cell.height, cut_rel))))

        if rembg_fn is not None:
            rgba = rembg_fn(cell, session=rembg_sess).convert("RGBA")
            arr_rb = np.array(rgba, dtype=np.uint8)
            rgb_rb = arr_rb[..., :3].astype(np.int16)
            sat_rb = np.max(rgb_rb, axis=-1) - np.min(rgb_rb, axis=-1)
            lum_rb = np.mean(rgb_rb, axis=-1)
            bg_est = float(np.median(np.concatenate([rgb_rb[0, :], rgb_rb[:, 0], rgb_rb[:, -1]], axis=0)))
            if bg_est > 205.0:
                rgba = strip_rgba_cast_shadows(rgba, label, strip_holes=True, recenter=False)
            else:
                alpha_rb = arr_rb[..., 3].copy()
                _keep_main_island(alpha_rb, min_area=48, strict_single=False)
                arr_rb[..., 3] = alpha_rb
                rgba = Image.fromarray(arr_rb)
        else:
            rgba = remove_border_backdrop(
                cell, thresh=thresh, soft=soft, keep_center=True, adaptive=adaptive,
                strip_holes=(label in ("left", "right")), strip_hairlines=strip_hairlines,
            )
        padded = trim_and_pad(rgba, size=size)
        dst = out_dir / f"{label}.png"
        padded.save(dst)
        out[label] = str(dst)
    return out


def crop_custom6(
    src_path: Path,
    out_dir: Path,
    boxes: dict[str, tuple],
    size: int = 1024,
    inset_px: int = 6,
    thresh: int = 24,
    soft: int = 10,
    adaptive: bool = False,
    strip_hairlines: bool = False,
) -> dict[str, str]:
    """Crop custom normalized view boxes (`(x0, y0, x1, y1[, rot_ccw])`) into padded RGBA views."""
    out_dir.mkdir(parents=True, exist_ok=True)
    im = Image.open(src_path).convert("RGB")
    w, h = im.size
    out: dict[str, str] = {}
    for label, spec in boxes.items():
        if len(spec) == 5:
            nx0, ny0, nx1, ny1, rot_ccw = spec
        else:
            nx0, ny0, nx1, ny1 = spec
            rot_ccw = 0
        x0 = min(w - 1, max(0, int(round(nx0 * w)) + inset_px))
        y0 = min(h - 1, max(0, int(round(ny0 * h)) + inset_px))
        x1 = max(x0 + 1, min(w, int(round(nx1 * w)) - inset_px))
        y1 = max(y0 + 1, min(h, int(round(ny1 * h)) - inset_px))
        cell = im.crop((x0, y0, x1, y1))
        if rot_ccw:
            cell = cell.rotate(rot_ccw, expand=True)
        rgba = remove_border_backdrop(
            cell, thresh=thresh, soft=soft, keep_center=True, adaptive=adaptive, strip_hairlines=strip_hairlines
        )
        padded = trim_and_pad(rgba, size=size)
        dst = out_dir / f"{label}.png"
        padded.save(dst)
        out[label] = str(dst)
    return out


def crop_npc_safety(safety_sheet: Path, faces_sheet: Path, col_idx: int, out_dir: Path, size: int = 1024) -> dict[str, str]:
    """Crop front/rear character crops from a 6-col safety sheet + face portrait crop."""
    out_dir.mkdir(parents=True, exist_ok=True)
    im = Image.open(safety_sheet).convert("RGB")
    w, h = im.size
    col_w = w / 6.0
    # Slightly inset left/right bounds to exclude neighboring officers' sleeves/legs
    inset = int(col_w * 0.04)
    x0 = max(0, int(round(col_idx * col_w)) + inset)
    x1 = min(w, int(round((col_idx + 1) * col_w)) - inset)

    front_crop = im.crop((x0, int(h * 0.21), x1, int(h * 0.905)))
    # Top-row rear thumbnails align directly above each officer center: ~0.16..0.32..0.48..0.64..0.80..0.95
    rx_center = w * (0.163 + col_idx * 0.161)
    rx_half = w * 0.036
    rx0 = max(0, int(round(rx_center - rx_half)))
    rx1 = min(w, int(round(rx_center + rx_half)))
    rear_crop = im.crop((rx0, int(h * 0.025), rx1, int(h * 0.215)))

    out: dict[str, str] = {}
    front_rgba = remove_border_backdrop(front_crop, thresh=24, soft=10, keep_center=True)
    trim_and_pad(front_rgba, size=size, margin=0.06).save(out_dir / "front.png")
    out["front"] = str(out_dir / "front.png")

    rear_rgba = remove_border_backdrop(rear_crop, thresh=16, soft=8, keep_center=False)
    trim_and_pad(rear_rgba, size=size, margin=0.06).save(out_dir / "rear.png")
    out["rear"] = str(out_dir / "rear.png")

    fim = Image.open(faces_sheet).convert("RGB")
    fw, fh = fim.size
    gx0, gx1 = int(fw * 0.252), int(fw * 0.415)
    hat_crop = fim.crop((gx0, int(fh * 0.655), gx1, int(fh * 0.880)))
    hat_dst = out_dir / "head_kepi_ref.png"
    trim_and_pad(remove_border_backdrop(hat_crop, thresh=18, soft=8, keep_center=False), size=size).save(hat_dst)
    out["head_kepi_ref"] = str(hat_dst)

    px0, px1 = int(fw * 0.145), int(fw * 0.255)
    face_crop = fim.crop((px0, int(fh * 0.175), px1, int(fh * 0.435)))
    face_dst = out_dir / "face_ref.png"
    trim_and_pad(remove_border_backdrop(face_crop, thresh=24, soft=10, keep_center=True), size=size).save(face_dst)
    out["face_ref"] = str(face_dst)
    return out


def crop_single(src_path: Path, out_path: Path, size: int = 1024) -> dict[str, str]:
    """Strip studio backdrop and center-pad a single 3/4 hero image."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    im = Image.open(src_path).convert("RGB")
    rgba = remove_border_backdrop(im, thresh=22, soft=10, keep_center=True)
    trim_and_pad(rgba, size=size, margin=0.08).save(out_path)
    return {"hero": str(out_path)}


def open_backdrop_pockets(src_path: Path, out_dir: Path, thresh: int = 12, min_px: int = 60) -> int:
    """Clear backdrop trapped inside open frames and spokes: flat areas in the sheet's own backdrop colour. For 2/3-wheelers only."""
    from scipy import ndimage

    sheet = np.asarray(Image.open(src_path).convert("RGB"))
    bg = np.median(sheet[:12].reshape(-1, 3), axis=0)
    cleared = 0
    for name in ("front", "rear", "left", "right", "top", "bottom"):
        f = out_dir / f"{name}.png"
        a = np.asarray(Image.open(f).convert("RGBA")).copy()
        flat = (np.abs(a[:, :, :3].astype(int) - bg).max(axis=2) <= thresh) & (a[:, :, 3] > 0)
        lab, n = ndimage.label(flat)
        if n:
            big = np.bincount(lab.ravel()) >= min_px
            big[0] = False
            hole = big[lab]
            a[hole] = 0
            cleared += int(hole.sum())
            Image.fromarray(a).save(f)
    return cleared


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--kind", required=True, choices=("grid6", "npc_safety", "single"))
    ap.add_argument("--input", required=True, type=Path, help="Primary reference image sheet")
    ap.add_argument("--faces", type=Path, default=None, help="Faces/hats guide sheet (for npc_safety)")
    ap.add_argument("--col", type=int, default=1, help="0-based column index for npc_safety (1 = CSGT)")
    ap.add_argument("--out", required=True, type=Path, help="Output directory (or file path for single)")
    ap.add_argument("--size", type=int, default=1024)
    ap.add_argument("--rembg", action="store_true", help="Use rembg neural segmentation for grid6 when available")
    ap.add_argument("--open-pockets", action="store_true", help="grid6: clear backdrop trapped in open frames and spokes (2/3-wheelers)")
    ap.add_argument("--strip-hairlines", action="store_true", help="grid6: drop hair-thin parts (e.g. a roof mast that inflates the height)")
    args = ap.parse_args()

    if args.kind == "grid6":
        res = crop_grid6(args.input, args.out, size=args.size, rembg=args.rembg, strip_hairlines=args.strip_hairlines)
        if args.open_pockets:
            print("pocket px cleared:", open_backdrop_pockets(Path(args.input), Path(args.out)))
    elif args.kind == "single":
        dst = args.out if args.out.suffix else args.out / "hero_34.png"
        res = crop_single(args.input, dst, size=args.size)
    else:
        if not args.faces:
            ap.error("--faces is required when --kind=npc_safety")
        res = crop_npc_safety(args.input, args.faces, args.col, args.out, size=args.size)
    for k, v in res.items():
        print(f"{k}: {v}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
