"""Extract 9 calibrated, eye-visible Vietnamese portraits + pixel landmarks from NPC ref sheets."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

_HERE = Path(__file__).resolve().parent
_ROOT = _HERE.parent.parent.parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

import crop_6view as c6  # noqa: E402


def _detect_face_landmarks(rgba: Image.Image, eye_y_range: tuple[float, float] = (0.38, 0.51)) -> dict[str, float]:
    """Detect eye pupils, nostrils, mouth line, chin & hairline using dark-iris + sclera-contrast row scanning."""
    arr = np.array(rgba, dtype=np.uint8)
    h, w = arr.shape[:2]
    rgb = arr[..., :3].astype(np.float32)
    a = arr[..., 3] > 128

    # Find uppermost hair/face alpha bound and horizontal face midpoint
    ys_a, xs_a = np.where(a)
    if len(xs_a) < 500:
        return {"cx": 512.0, "eye_y": 420.0, "half_dx": 100.0, "nose_y": 540.0, "mouth_y": 620.0, "chin_y": 730.0, "hairline_y": 240.0}

    y_top = int(np.percentile(ys_a, 1))
    # Scan skin pixels strictly in middle face band [25%..68%] so torso/shoulders don't skew symmetry or span
    mid_skin = a.copy()
    mid_skin[: int(h * 0.22), :] = False
    mid_skin[int(h * 0.72) :, :] = False
    mid_skin &= (rgb[..., 0] > 115) & (rgb[..., 0] > rgb[..., 1] + 5) & (rgb[..., 1] >= rgb[..., 2] - 4)
    ys_s, xs_s = np.where(mid_skin)
    cx = float(np.median(xs_s)) if len(xs_s) > 200 else 512.0
    face_w = float(np.percentile(xs_s, 92) - np.percentile(xs_s, 8)) if len(xs_s) > 200 else 440.0
    icx = int(round(cx))

    lum = rgb.mean(axis=2)
    # Also compute redness/saturation so nostrils/lips (warmer darker skin shadows) stand out cleanly
    sat = rgb.max(axis=2) - rgb.min(axis=2)

    # Search symmetric pupil centers around expected mid-head height [0.39*h .. 0.50*h] and IPD half-width [76..140 px]
    ey0 = max(20, int(h * eye_y_range[0]))
    ey1 = min(h - 40, int(h * eye_y_range[1]))
    half_search_outer = 148
    half_search_inner = 72

    best_score = -1e9
    best_eye_y = 462.0
    best_lx = cx - 98.0
    best_rx = cx + 98.0
    for sy in range(ey0, ey1, 2):
        row_l = lum[max(0, sy - 5) : min(h, sy + 6), max(0, icx - half_search_outer) : max(1, icx - half_search_inner)].mean(axis=0)
        row_r = lum[max(0, sy - 5) : min(h, sy + 6), min(w - 1, icx + half_search_inner) : min(w, icx + half_search_outer)].mean(axis=0)
        if not len(row_l) or not len(row_r):
            continue
        il = int(np.argmin(row_l))
        ir = int(np.argmin(row_r))
        lx_cand = float(max(0, icx - half_search_outer) + il)
        rx_cand = float(min(w - 1, icx + half_search_inner) + ir)
        # Penalize thick dark eyebrow shadow above eyes: eyes sit below brows with bright white sclera beside iris
        sclera_l = float(np.percentile(lum[max(0, sy - 4) : min(h, sy + 5), max(0, int(lx_cand) - 24) : min(w, int(lx_cand) + 25)], 88))
        sclera_r = float(np.percentile(lum[max(0, sy - 4) : min(h, sy + 5), max(0, int(rx_cand) - 24) : min(w, int(rx_cand) + 25)], 88))
        iris_dark = 255.0 - 0.5 * (float(row_l[il]) + float(row_r[ir]))
        sym_pen = abs((icx - lx_cand) - (rx_cand - icx)) * 0.8
        sclera_bonus = max(0.0, 0.5 * (sclera_l + sclera_r) - 140.0) * 1.4
        score = iris_dark + sclera_bonus - sym_pen
        if score > best_score:
            best_score = score
            best_eye_y = float(sy)
            best_lx = lx_cand
            best_rx = rx_cand

    eye_y = best_eye_y
    lx, rx = best_lx, best_rx
    refined_cx = 0.5 * (lx + rx)
    half_dx = max(78.0, min(135.0, 0.5 * (rx - lx)))
    icx_r = int(round(refined_cx))

    # Nose nostrils sit ~ 1.10..1.45 * half_dx below eye_y; mouth sits ~ 1.75..2.25 * half_dx below eye_y
    n_y0 = min(h - 30, int(eye_y + half_dx * 1.05))
    n_y1 = min(h - 20, int(eye_y + half_dx * 1.50))
    nose_y = float(eye_y + half_dx * 1.25)
    if n_y1 > n_y0 + 4:
        nc = lum[n_y0:n_y1, max(0, icx_r - int(half_dx * 0.36)) : min(w, icx_r + int(half_dx * 0.36))].mean(axis=1)
        nose_y = float(n_y0 + int(np.argmin(nc)))

    m_y0 = min(h - 20, int(nose_y + max(32.0, half_dx * 0.48)))
    m_y1 = min(h - 10, int(nose_y + max(85.0, half_dx * 0.92)))
    mouth_y = float(nose_y + half_dx * 0.68)
    if m_y1 > m_y0 + 4:
        mc = lum[m_y0:m_y1, max(0, icx_r - int(half_dx * 0.44)) : min(w, icx_r + int(half_dx * 0.44))].mean(axis=1)
        mouth_y = float(m_y0 + int(np.argmin(mc)))

    chin_y = float(min(h - 12, mouth_y + half_dx * 1.05))
    # Hairline: scan up from eye_y along center where dark hair begins (lum drops < 95, except blonde/white elder hair)
    hl_y0 = max(10, int(eye_y - half_dx * 2.1))
    hl_y1 = max(hl_y0 + 10, int(eye_y - half_dx * 0.45))
    col_hl = lum[hl_y0:hl_y1, max(0, icx_r - 18) : min(w, icx_r + 18)].mean(axis=1)
    # Steepest drop going upward (bright forehead -> darker hair)
    grad = np.diff(col_hl)
    hairline_y = float(hl_y0 + int(np.argmax(grad))) if len(grad) else float(eye_y - half_dx * 1.35)

    return {
        "cx": round(refined_cx, 1),
        "eye_y": round(eye_y, 1),
        "half_dx": round(half_dx, 1),
        "nose_y": round(nose_y, 1),
        "mouth_y": round(mouth_y, 1),
        "chin_y": round(chin_y, 1),
        "hairline_y": round(hairline_y, 1),
    }


def _crop_portrait(img: Image.Image, box_norm: tuple[float, float, float, float], size: int = 1024, thresh: int = 20) -> Image.Image:
    w, h = img.size
    x0, y0, x1, y1 = [int(round(c)) for c in (box_norm[0] * w, box_norm[1] * h, box_norm[2] * w, box_norm[3] * h)]
    cell = img.crop((x0, y0, x1, y1))
    rgba = c6.remove_border_backdrop(cell, thresh=thresh, soft=10, keep_center=True)
    return c6.trim_and_pad(rgba, size=size, margin=0.06)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--refs-index", required=True, type=Path, help="Path to npc_refs/refs_index.json")
    ap.add_argument("--out-dir", default=_ROOT / "data/interim/photoreal_3d/faces", type=Path)
    ap.add_argument("--sheet-out", default=None, type=Path, help="Optional contact sheet path for visual inspection")
    args = ap.parse_args()

    refs = json.loads(args.refs_index.read_text(encoding="utf-8"))
    faces_sheet = Image.open(refs["npc_ref_faces_hats"]).convert("RGB")
    g2_sheet = Image.open(refs["npc_ref_g2_health_edu"]).convert("RGB")
    g3_sheet = Image.open(refs["npc_ref_g3_office_tech"]).convert("RGB")
    g7_sheet = Image.open(refs["npc_ref_g7_agri_culture_life"]).convert("RGB")

    # Tightly cropped head-and-neck portraits so face spans ~75% of height
    specs: list[tuple[str, Image.Image, tuple[float, float, float, float], int, tuple[float, float]]] = [
        ("young_m", faces_sheet, (0.032, 0.210, 0.132, 0.435), 20, (0.38, 0.51)),
        ("ath_m", faces_sheet, (0.152, 0.210, 0.252, 0.435), 20, (0.38, 0.51)),
        ("weath_m", faces_sheet, (0.272, 0.210, 0.372, 0.435), 20, (0.38, 0.51)),
        ("elder_m", g7_sheet, (0.517, 0.278, 0.572, 0.376), 16, (0.42, 0.56)),     # Elder grandfather without glasses
        ("young_f", faces_sheet, (0.512, 0.210, 0.612, 0.435), 20, (0.38, 0.51)),
        ("city_f", g3_sheet, (0.402, 0.032, 0.464, 0.128), 16, (0.38, 0.50)),      # City office woman head (eye-visible, tight head+neck)
        ("auntie_f", faces_sheet, (0.752, 0.210, 0.852, 0.435), 20, (0.38, 0.51)),
        ("elder_f", faces_sheet, (0.872, 0.210, 0.972, 0.435), 20, (0.38, 0.51)),
        ("child", g2_sheet, (0.592, 0.255, 0.675, 0.405), 16, (0.47, 0.58)),       # Schoolboy head (#5 HOC SINH)
    ]

    args.out_dir.mkdir(parents=True, exist_ok=True)
    landmarks: dict[str, dict] = {}
    tiles: list[tuple[str, Image.Image, dict[str, float]]] = []

    for key, src_im, box, thr, e_rng in specs:
        rgba = _crop_portrait(src_im, box, size=1024, thresh=thr)
        lm = _detect_face_landmarks(rgba, eye_y_range=e_rng)
        out_p = args.out_dir / f"{key}.png"
        rgba.save(out_p)
        landmarks[key] = {"path": f"{key}.png", **lm}
        tiles.append((key, rgba, lm))
        print(f"  [face] {key:10s} cx={lm['cx']} eye_y={lm['eye_y']} half_dx={lm['half_dx']} nose_y={lm['nose_y']} mouth_y={lm['mouth_y']}")

    lm_path = args.out_dir / "landmarks.json"
    lm_path.write_text(json.dumps(landmarks, indent=2) + "\n", encoding="utf-8")

    if args.sheet_out:
        cols, tw, th = 3, 380, 420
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
            cd.line([(ox + lm["cx"] * sc - 14, oy + lm["nose_y"] * sc), (ox + lm["cx"] * sc + 14, oy + lm["nose_y"] * sc)], fill=(80, 180, 255), width=2)
            cd.line([(ox + lm["cx"] * sc - 18, oy + lm["mouth_y"] * sc), (ox + lm["cx"] * sc + 18, oy + lm["mouth_y"] * sc)], fill=(255, 200, 50), width=2)
            draw.text((ox + 12, oy + tw + 10), f"{key} | cx={lm['cx']} ey={lm['eye_y']} dx={lm['half_dx']}", fill=(235, 240, 248))
        args.sheet_out.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(args.sheet_out)
        print(f"wrote {args.sheet_out}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
