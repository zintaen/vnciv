"""Crop 6-view vehicle sheets and multi-column NPC reference sheets into clean padded RGBA inputs."""
from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image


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

    # Drop faint darker-than-backdrop cast shadow under tires/shoes without eroding white paint
    sat = np.max(rgb, axis=-1) - np.min(rgb, axis=-1)
    darker_than_bg = np.mean(rgb, axis=-1) < (float(np.mean(bg)) - 6.0)
    near_bg = (diff <= eff_thresh + 10) & (sat <= 14) & (alpha > 0) & darker_than_bg
    shadow_zone = np.zeros((h, w), dtype=bool)
    shadow_zone[int(h * 0.78):, :] = True
    alpha[near_bg & shadow_zone] = 0

    if strip_holes and float(np.mean(bg)) > 205.0:
        # Remove enclosed studio backdrop pockets (spokes, bicycle frame triangles, wheel-arch gaps)
        # without touching smooth painted white car body panels.
        bg_lum = float(np.mean(bg))
        hole_cand = (
            (alpha > 20)
            & (diff <= max(eff_thresh, 20))
            & (sat <= 12)
            & (np.mean(rgb, axis=-1) >= bg_lum - 18.0)
        )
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
                            if int(rgb[ny, nx].mean()) < int(bg_lum) - 38:
                                b_dark += 1
                area = len(pts)
                if 24 <= area <= int(h * w * 0.22) and b_tot >= 12 and (b_dark / b_tot) >= 0.45:
                    for px, py in pts:
                        alpha[py, px] = 0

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


def crop_grid6(src_path: Path, out_dir: Path, size: int = 1024) -> dict[str, str]:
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
    out: dict[str, str] = {}
    for label, gx, gy in names:
        x0 = int(round(gx * cw))
        x1 = int(round((gx + 1) * cw))
        y0 = int(round(gy * ch))
        y1 = int(round((gy + 0.84) * ch))
        cell = im.crop((x0, y0, x1, y1))
        rgba = remove_border_backdrop(cell, thresh=26, soft=12, keep_center=True)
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


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--kind", required=True, choices=("grid6", "npc_safety", "single"))
    ap.add_argument("--input", required=True, type=Path, help="Primary reference image sheet")
    ap.add_argument("--faces", type=Path, default=None, help="Faces/hats guide sheet (for npc_safety)")
    ap.add_argument("--col", type=int, default=1, help="0-based column index for npc_safety (1 = CSGT)")
    ap.add_argument("--out", required=True, type=Path, help="Output directory (or file path for single)")
    ap.add_argument("--size", type=int, default=1024)
    args = ap.parse_args()

    if args.kind == "grid6":
        res = crop_grid6(args.input, args.out, size=args.size)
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
