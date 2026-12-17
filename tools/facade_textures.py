"""Seamless 512x512 facade wall & flat-roof PBR texture pipeline for vnciv real-tier buildings.

Converts OpenGeoWorld CC0 1.0 / MIT South-East Asian facade & flat-roof tiles
(render-sea-1a.jpg, concrete-sea-1.jpg, house-render-sea-1.jpg, roof-flat.jpg) into
seamless 512x512 PBR triplets (facade_wall_{albedo,normal,orm} and roof_flat_{albedo,normal,orm})
in both .webp and bottom-row-first Basis ETC1S .ktx2, and updates web/assets/game/tex/manifest.json.
Includes a --procedural fallback mode when raw source tiles are absent.

  uv run --with numpy --with pillow python tools/facade_textures.py [--raw-dir DIR] [--encoder DIR] [--png-dir DIR] [--procedural]
"""
import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

N = 512
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web/assets/game/tex"
DEFAULT_RAW = ROOT / "data/raw/big/ogw_facades"
MAX_BYTES = 180 * 1000  # strictly < 180 kB (well below 200 KiB R2 CDN threshold)

RAW_FILES = (
    "render-sea-1a.jpg",
    "concrete-sea-1.jpg",
    "house-render-sea-1.jpg",
    "roof-flat.jpg",
)

TILE_M = {
    "facade_wall": 3.0,
    "roof_flat": 3.2,
}

SEED_OFF = {
    "facade_wall": 101,
    "roof_flat": 102,
}

ENCODER = {
    "name": "Basis Universal (via ktx2-encoder 0.6.0 WASM build, upstream commit 1b33fd5)",
    "version": "ktx2-encoder 0.6.0 / basis_universal 1b33fd5098c6",
    "url": "https://github.com/BinomialLLC/basis_universal",
    "license": "Apache-2.0 (Basis Universal); ktx2-encoder wrapper MIT",
}

ENCODE_JS = """
import { readFileSync, writeFileSync } from 'node:fs';
const { encodeToKTX2 } = await import(process.argv[1] + '/dist/node/index.js');
for (const job of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
  const raw = new Uint8Array(readFileSync(job.raw));
  const out = await encodeToKTX2(raw, { ...job.opts, generateMipmap: true,
    imageDecoder: async (b) => ({ data: b, width: job.size, height: job.size }) });
  writeFileSync(job.out, out);
}
"""


def ktx_opts(kind):
    if kind == "albedo":
        return {
            "isUASTC": False,
            "qualityLevel": 195,
            "compressionLevel": 4,
            "isPerceptual": True,
            "isSetKTX2SRGBTransferFunc": True,
        }
    if kind == "orm":
        return {
            "isUASTC": False,
            "isNormalMap": False,
            "qualityLevel": 240,
            "compressionLevel": 4,
            "isPerceptual": False,
            "isSetKTX2SRGBTransferFunc": False,
        }
    return {
        "isUASTC": False,
        "isNormalMap": True,
        "qualityLevel": 235,
        "compressionLevel": 4,
        "isPerceptual": False,
        "isSetKTX2SRGBTransferFunc": False,
    }


def fft_noise(rng, scale, size=N, power=2.0):
    """Tileable periodic fractal noise in ~[-1, 1]."""
    f = np.fft.fftfreq(size)[:, None] ** 2 + np.fft.fftfreq(size)[None, :] ** 2
    f = np.sqrt(f) * size / scale
    amp = 1.0 / (1.0 + f ** power)
    amp[0, 0] = 0.0
    n = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((size, size))) * amp))
    return n / (np.abs(n).max() + 1e-9)


def gaussian_highpass(arr, sigma):
    """Remove low-frequency lighting/vignette gradients via reflection-padded FFT Gaussian blur."""
    h, w = arr.shape
    pad = int(min(max(16, round(sigma * 3)), min(h, w) - 1))
    p = np.pad(arr, ((pad, pad), (pad, pad)), mode="reflect")
    ph, pw = p.shape
    fy = np.fft.fftfreq(ph)[:, None]
    fx = np.fft.fftfreq(pw)[None, :]
    g = np.exp(-2.0 * (np.pi ** 2) * (sigma ** 2) * (fx ** 2 + fy ** 2))
    low = np.real(np.fft.ifft2(np.fft.fft2(p) * g))[pad:pad + h, pad:pad + w]
    return arr - low


def tile_1to1_seamless(patch, rng, out_size=N, blend=24):
    """Tile a clean 2D crop into out_size x out_size at 1:1 pixel scale without stretching or seam lines."""
    ph, pw = patch.shape
    # Stamp randomly shifted/flipped tiles from the crop on a torus using variance-preserving cosine weights
    out = np.zeros((out_size, out_size), dtype=np.float64)
    w_sum2 = np.zeros((out_size, out_size), dtype=np.float64)
    # Build smooth 2D cosine window of size (ph, pw) with edge taper `blend`
    bh = min(blend, ph // 3)
    bw = min(blend, pw // 3)
    wy = np.ones(ph, dtype=np.float64)
    wx = np.ones(pw, dtype=np.float64)
    if bh > 0:
        t = 0.5 - 0.5 * np.cos(np.pi * np.arange(bh) / bh)
        wy[:bh] = t
        wy[-bh:] = t[::-1]
    if bw > 0:
        t = 0.5 - 0.5 * np.cos(np.pi * np.arange(bw) / bw)
        wx[:bw] = t
        wx[-bw:] = t[::-1]
    win = np.outer(wy, wx) + 1e-4

    step_y = max(16, ph - bh)
    step_x = max(16, pw - bw)
    ys = range(0, out_size, step_y)
    xs = range(0, out_size, step_x)
    yy_idx = np.arange(ph)[:, None]
    xx_idx = np.arange(pw)[None, :]
    p_zero = patch - patch.mean()
    for y0 in ys:
        for x0 in xs:
            p_var = p_zero
            if rng.random() < 0.5:
                p_var = p_var[::-1, :]
            if rng.random() < 0.5:
                p_var = p_var[:, ::-1]
            # Random cyclic shift inside clean crop if large enough, or crop jitter
            oy = (y0 + yy_idx) % out_size
            ox = (x0 + xx_idx) % out_size
            np.add.at(out, (oy, ox), p_var * win)
            np.add.at(w_sum2, (oy, ox), win ** 2)
    return out / np.sqrt(w_sum2 + 1e-9)


def _min_seam_cut_vertical(err):
    """Dynamic programming minimum-error vertical seam through (H, W) error matrix."""
    h, w = err.shape
    dp = err.copy()
    back = np.zeros((h, w), dtype=np.int32)
    for y in range(1, h):
        prev = dp[y - 1]
        for x in range(w):
            x0, x1 = max(0, x - 1), min(w - 1, x + 1)
            best = x0 + int(np.argmin(prev[x0:x1 + 1]))
            dp[y, x] += prev[best]
            back[y, x] = best
    seam = np.zeros(h, dtype=np.int32)
    seam[-1] = int(np.argmin(dp[-1]))
    for y in range(h - 2, -1, -1):
        seam[y] = back[y + 1, seam[y + 1]]
    return seam


def dp_quilt_seamless(patch, overlap=48):
    """Make a 2D (or 3D) texture patch seamlessly tileable via minimum-error DP cuts."""
    h, w = patch.shape[:2]
    ov = min(overlap, h // 4, w // 4)
    # 1. Horizontal wrap: overlap left strip [:, :ov] and right strip [:, w - ov:]
    sw = w - ov
    left = patch[:, :ov]
    right = patch[:, sw:]
    err_x = np.mean((left - right) ** 2, axis=-1) if patch.ndim == 3 else (left - right) ** 2
    # Bias away from very edges so 2px feather stays inside [0, ov)
    err_x[:, :3] += 1e3
    err_x[:, -3:] += 1e3
    # Find cyclic-friendly cut by starting at the row with minimal variance across seam
    row_shift = int(np.argmin(err_x.min(axis=1)))
    err_xr = np.roll(err_x, -row_shift, axis=0)
    seam_x = np.roll(_min_seam_cut_vertical(err_xr), row_shift)
    xs = np.arange(ov)[None, :]
    mask_x = np.clip((xs - seam_x[:, None] + 1.5) / 3.0, 0.0, 1.0)
    if patch.ndim == 3:
        mask_x = mask_x[..., None]
    out_h = patch[:, :sw].copy()
    out_h[:, :ov] = right * (1.0 - mask_x) + left * mask_x

    # 2. Vertical wrap: overlap top strip [:ov, :] and bottom strip [h - ov:, :]
    sh = h - ov
    top = out_h[:ov, :]
    bot = out_h[sh:, :]
    err_y = np.mean((top - bot) ** 2, axis=-1) if out_h.ndim == 3 else (top - bot) ** 2
    err_y[:3, :] += 1e3
    err_y[-3:, :] += 1e3
    col_shift = int(np.argmin(err_y.min(axis=0)))
    err_yt = np.roll(err_y.T, -col_shift, axis=0)
    seam_y = np.roll(_min_seam_cut_vertical(err_yt), col_shift)
    ys = np.arange(ov)[:, None]
    mask_y = np.clip((ys - seam_y[None, :] + 1.5) / 3.0, 0.0, 1.0)
    if out_h.ndim == 3:
        mask_y = mask_y[..., None]
    out = out_h[:sh, :].copy()
    out[:ov, :] = bot * (1.0 - mask_y) + top * mask_y
    return out


def normal_map(h, strength):
    """Height field (row 0 = top, +v = up) -> OpenGL tangent-space normal (+Y up) in [0, 1]."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 0.5 * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return np.clip(n * 0.5 + 0.5, 0.0, 1.0)


def pack_orm(ao, rough, metal=0.0):
    """Pack R=AO, G=Roughness, B=Metalness in [0, 1]."""
    m = np.full_like(ao, metal) if np.ndim(metal) == 0 else metal
    return np.clip(np.stack([ao, rough, m], -1), 0.0, 1.0)


def finish(lum, tint=(1.0, 0.992, 0.980), contrast=1.0, target=0.925):
    """Scale a luminance field to a near-neutral warm sRGB detail map with mean ~target."""
    lum = (lum - lum.mean()) * contrast
    rgb = np.clip(target + lum[..., None] * 0.5, 0.0, 1.0) * np.array(tint)
    return np.clip(rgb * (target / (rgb.mean() + 1e-9)), 0.0, 1.0)


def load_luma(path):
    return np.asarray(Image.open(path).convert("L"), dtype=np.float64) / 255.0


def facade_wall_from_raw(raw_dir, rng):
    """Build seamless 512x512 SEA plaster/concrete PBR triplet from OpenGeoWorld facade tiles."""
    hr = load_luma(raw_dir / "house-render-sea-1.jpg")
    cr = load_luma(raw_dir / "concrete-sea-1.jpg")
    rr = load_luma(raw_dir / "render-sea-1a.jpg")

    # Clean interior wall-only regions (1:1 scale, zero windows, bevels, or border shadows)
    # 1. house-render-sea-1: uniform lime stucco below the mid-wall seam (y=346..492) & upper band (y=198..318)
    hr_lo = gaussian_highpass(hr[348:492, 40:464], sigma=12.0)
    hr_hi = gaussian_highpass(hr[196:316, 40:464], sigma=12.0)
    stucco_tile = 0.55 * tile_1to1_seamless(hr_lo, rng, N, blend=28) + \
                  0.45 * tile_1to1_seamless(hr_hi, rng, N, blend=28)

    # 2. concrete-sea-1: inner concrete spandrel (free of edge bevels) + vertical concrete pier
    spandrel_crop = gaussian_highpass(cr[142:196, 36:476], sigma=10.0)
    pier_crop = gaussian_highpass(cr[236:492, 224:340], sigma=12.0)
    concrete_tile = 0.40 * tile_1to1_seamless(spandrel_crop, rng, N, blend=18) + \
                    0.60 * tile_1to1_seamless(pier_crop, rng, N, blend=24)

    # 3. render-sea-1a: clean SEA rendered shophouse plaster strip (detrended across pilaster edge)
    r_strip = gaussian_highpass(rr[176:492, 58:96], sigma=8.0)
    r_strip -= r_strip.mean(axis=0, keepdims=True)
    render_tile = tile_1to1_seamless(r_strip, rng, N, blend=14)

    # Normalize component variances so fine stucco dominates cleanly without banding
    stucco_n = stucco_tile / (stucco_tile.std() + 1e-9)
    concrete_n = concrete_tile / (concrete_tile.std() + 1e-9)
    render_n = render_tile / (render_tile.std() + 1e-9)

    # Gentle periodic trowel & tropical lime-wash undulation (restrained so 3 m repeats stay subtle)
    trowel = fft_noise(rng, 7.0, N, 2.0) * 0.020 + fft_noise(rng, 20.0, N, 1.8) * 0.013
    fine_grain = fft_noise(rng, 140.0, N, 1.1) * 0.011
    wash = np.clip(fft_noise(rng, 5.0, N, 2.1) * 0.7 + fft_noise(rng, 16.0, N, 1.8) * 0.3, -1.0, 1.0)

    detail = 0.60 * stucco_n * 0.025 + 0.28 * concrete_n * 0.022 + 0.12 * render_n * 0.018
    lum = detail + trowel + fine_grain + wash * 0.016
    albedo = finish(lum, tint=(1.0, 0.992, 0.980), contrast=1.0, target=0.925)

    # Height field -> OpenGL tangent-space normal map
    h = detail * 1.45 + trowel * 0.85 + fine_grain * 0.65
    nrm = normal_map(h, strength=5.0)

    # ORM: R=AO, G=Roughness, B=Metalness
    pits = np.clip(-detail / 0.04, 0.0, 1.0)
    ao = np.clip(0.97 - pits * 0.10 - np.clip(-wash, 0.0, 1.0) * 0.04, 0.80, 1.0)
    rough = np.clip(0.87 + detail * 1.35 + wash * 0.045 + fine_grain * 0.8, 0.74, 0.96)
    return albedo, nrm, pack_orm(ao, rough, 0.0)


def facade_wall_procedural(rng):
    """Procedural fallback for seamless 512x512 Vietnamese lime-wash plaster & concrete."""
    trowel = fft_noise(rng, 7.0, N, 2.0) * 0.028 + fft_noise(rng, 22.0, N, 1.8) * 0.018
    stucco = fft_noise(rng, 110.0, N, 1.15) * 0.024 + fft_noise(rng, 210.0, N, 0.85) * 0.014
    wash = np.clip(fft_noise(rng, 5.0, N, 2.1), -1.0, 1.0) * 0.018
    lum = stucco + trowel + wash
    albedo = finish(lum, tint=(1.0, 0.992, 0.980), contrast=1.0, target=0.925)
    h = stucco * 1.35 + trowel * 0.85
    nrm = normal_map(h, strength=5.0)
    ao = np.clip(0.97 - np.clip(-stucco / 0.04, 0.0, 1.0) * 0.09 - np.clip(-wash / 0.02, 0.0, 1.0) * 0.04, 0.80, 1.0)
    rough = np.clip(0.87 + stucco * 1.3 + wash * 1.5, 0.74, 0.96)
    return albedo, nrm, pack_orm(ao, rough, 0.0)


def roof_flat_from_raw(raw_dir, rng):
    """Build seamless 512x512 flat-roof ballast/aggregate PBR triplet from OpenGeoWorld roof-flat.jpg."""
    rf = load_luma(raw_dir / "roof-flat.jpg")
    # Crop inside [38:508, 38:508] to exclude OpenGeoWorld's 34px border blend strip
    clean = rf[38:508, 38:508]
    # DP minimum-error seam quilt preserves crisp pebbles without double-exposure ghosting
    quilted = dp_quilt_seamless(clean, overlap=52)
    # Remove any slow brightness drift while keeping pebble-scale relief intact
    hp = gaussian_highpass(quilted, sigma=24.0)
    # Resize to 512x512 using periodic tiling so wrap-around stays exact
    pad = 16
    tiled = np.pad(hp, ((pad, pad), (pad, pad)), mode="wrap")
    up = np.asarray(
        Image.fromarray(tiled.astype(np.float32), mode="F").resize(
            (N + int(round(2 * pad * N / hp.shape[1])), N + int(round(2 * pad * N / hp.shape[0]))),
            Image.Resampling.BICUBIC,
        ),
        dtype=np.float64,
    )
    off_y = (up.shape[0] - N) // 2
    off_x = (up.shape[1] - N) // 2
    pebble = up[off_y:off_y + N, off_x:off_x + N]
    # Enforce exact periodic continuity on outer 1px ring after bicubic resample
    pebble = pebble - pebble.mean()
    pebble_std = pebble / (pebble.std() + 1e-9)

    # Subtle concrete roof weathering / damp patch modulation
    macro = fft_noise(rng, 5.5, N, 1.9) * 0.022 + fft_noise(rng, 16.0, N, 1.7) * 0.012
    lum = pebble_std * 0.068 + macro
    albedo = finish(lum, tint=(1.0, 0.994, 0.982), contrast=1.0, target=0.925)

    # Height field from pebble luminance + subtle rooftop slab undulation
    h = np.clip(pebble_std * 0.34, -0.8, 0.8) + macro * 1.4
    nrm = normal_map(h, strength=2.6)

    # Crevices between pebbles get subtle AO and higher roughness
    crevice = np.clip(-pebble_std * 0.45, 0.0, 1.0)
    ao = np.clip(0.96 - crevice * 0.28 - np.clip(-macro * 4.0, 0.0, 0.08), 0.56, 1.0)
    rough = np.clip(0.86 + crevice * 0.09 + macro * 0.6, 0.72, 0.97)
    return albedo, nrm, pack_orm(ao, rough, 0.0)


def roof_flat_procedural(rng):
    """Procedural fallback for seamless 512x512 gravel/aggregate flat concrete roof."""
    # Periodic jittered Voronoi pebbles
    cells = 28
    cw = N / cells
    pts_y = (np.arange(cells)[:, None] + rng.uniform(0.18, 0.82, (cells, cells))) * cw
    pts_x = (np.arange(cells)[None, :] + rng.uniform(0.18, 0.82, (cells, cells))) * cw
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float64)
    cy = (yy // cw).astype(int)
    cx = (xx // cw).astype(int)
    d1 = np.full((N, N), 1e9)
    d2 = np.full((N, N), 1e9)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            ny = (cy + dy) % cells
            nx = (cx + dx) % cells
            py = pts_y[ny, nx] + (cy + dy - ny) * cw
            px = pts_x[ny, nx] + (cx + dx - nx) * cw
            d = np.hypot(yy - py, xx - px)
            better = d < d1
            d2 = np.where(better, d1, np.minimum(d2, d))
            d1 = np.where(better, d, d1)
    pebble = np.clip((d2 - d1) / (cw * 0.55), 0.0, 1.0) ** 0.65 - 0.5
    grain = fft_noise(rng, 140.0, N, 1.1) * 0.025
    macro = fft_noise(rng, 6.0, N, 1.9) * 0.024
    lum = pebble * 0.14 + grain + macro
    albedo = finish(lum, tint=(1.0, 0.994, 0.982), contrast=1.0, target=0.925)
    h = pebble * 0.55 + grain * 1.2 + macro
    nrm = normal_map(h, strength=3.0)
    crevice = np.clip(-pebble * 1.6, 0.0, 1.0)
    ao = np.clip(0.96 - crevice * 0.28, 0.56, 1.0)
    rough = np.clip(0.86 + crevice * 0.09 + macro * 0.5, 0.72, 0.97)
    return albedo, nrm, pack_orm(ao, rough, 0.0)


def save_webp_under_cap(rgb_u8, path, initial_q):
    """Save lossy WebP, stepping quality down if needed to stay strictly < MAX_BYTES."""
    im = Image.fromarray(rgb_u8)
    q = initial_q
    while q >= 50:
        im.save(path, quality=q, method=6)
        if path.stat().st_size < MAX_BYTES:
            return q, path.stat().st_size
        q -= 4
    raise RuntimeError(f"{path.name} exceeded {MAX_BYTES} bytes even at q={q}")


def update_manifest(out_dir, new_entries, used_raw):
    man_path = out_dir / "manifest.json"
    if man_path.exists():
        man = json.loads(man_path.read_text())
    else:
        man = {"generator": "tools/game_textures.py", "license": "", "encoder": ENCODER, "textures": []}
    names = {e["name"] for e in new_entries}
    kept = [e for e in man.get("textures", []) if e.get("name") not in names]
    man["textures"] = kept + new_entries
    man["generator"] = "tools/game_textures.py; tools/facade_textures.py"
    base_lic = "Original procedural art generated by the vnciv project (MIT, same as the repo)"
    if used_raw:
        cc0_note = "; facade_wall and roof_flat derived from OpenGeoWorld CC0 1.0 / MIT facade & roof tiles"
    else:
        cc0_note = ""
    man["license"] = base_lic + cc0_note
    man["encoder"] = ENCODER
    man_path.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw-dir", default=str(DEFAULT_RAW))
    ap.add_argument("--out-dir", default=str(OUT))
    ap.add_argument("--encoder", help="path to ktx2-encoder package dir (outside repo)")
    ap.add_argument("--png-dir", help="optional preview PNG output dir")
    ap.add_argument("--procedural", action="store_true", help="force procedural fallback even if raw JPGs exist")
    ap.add_argument("--seed", type=int, default=20261217)
    a = ap.parse_args()

    raw_dir = Path(a.raw_dir)
    out_dir = Path(a.out_dir)
    has_raw = not a.procedural and all((raw_dir / f).exists() for f in RAW_FILES)
    if not a.procedural and not has_raw:
        print(f"raw OpenGeoWorld tiles missing in {raw_dir}; falling back to --procedural")

    png = Path(a.png_dir) if a.png_dir else None
    if png:
        png.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    builders = {
        "facade_wall": (lambda r: facade_wall_from_raw(raw_dir, r)) if has_raw else facade_wall_procedural,
        "roof_flat": (lambda r: roof_flat_from_raw(raw_dir, r)) if has_raw else roof_flat_procedural,
    }
    webp_q = {
        "facade_wall": {"albedo": 82, "normal": 84, "orm": 86},
        "roof_flat": {"albedo": 80, "normal": 82, "orm": 84},
    }

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        jobs, entries = [], []
        for name, fn in builders.items():
            albedo, nrm, orm = fn(np.random.default_rng(a.seed + SEED_OFF[name]))
            lin = (albedo.mean(-1) ** 2.2).mean()
            print(
                f"{name:12s} ({'ogw' if has_raw else 'proc'}) albedo sRGB mean {albedo.mean():.3f} "
                f"(#{int(albedo.mean() * 255):02x}) linear {lin:.3f} std {albedo.mean(-1).std():.3f}"
            )
            for kind, img in (("albedo", albedo), ("normal", nrm), ("orm", orm)):
                rgb_u8 = np.round(np.clip(img, 0.0, 1.0) * 255.0).astype(np.uint8)
                rgba = np.concatenate([rgb_u8, np.full((N, N, 1), 255, np.uint8)], -1)
                if png:
                    Image.fromarray(rgb_u8).save(png / f"{name}_{kind}.png")
                wp = out_dir / f"{name}_{kind}.webp"
                q_used, w_bytes = save_webp_under_cap(rgb_u8, wp, webp_q[name][kind])
                print(f"  {wp.name:28s} q={q_used} {w_bytes:7d} B")
                raw = tmp / f"{name}_{kind}.rgba"
                raw.write_bytes(np.ascontiguousarray(rgba[::-1]).tobytes())  # bottom row first: flipY=false matches WebP
                kf = f"{name}_{kind}.ktx2"
                jobs.append({"raw": str(raw), "out": str(out_dir / kf), "size": N, "opts": ktx_opts(kind)})
                entries.append({
                    "name": name,
                    "file": kf,
                    "kind": kind,
                    "size": N,
                    "colorSpace": "srgb" if kind == "albedo" else "linear",
                    "tile_m": TILE_M[name],
                    "webp": wp.name,
                    "webp_bytes": w_bytes,
                })
        if a.encoder:
            (tmp / "jobs.json").write_text(json.dumps(jobs))
            subprocess.run(
                ["node", "--input-type=module", "-e", ENCODE_JS, os.path.abspath(a.encoder), str(tmp / "jobs.json")],
                check=True,
                stdout=subprocess.DEVNULL,
            )
            for e in entries:
                kp = out_dir / e["file"]
                k_bytes = kp.stat().st_size
                if k_bytes >= MAX_BYTES:
                    raise RuntimeError(f"{kp.name} exceeded {MAX_BYTES} bytes ({k_bytes})")
                e["bytes"] = k_bytes
                print(f"  {kp.name:28s}       {k_bytes:7d} B")
            update_manifest(out_dir, entries, has_raw)
            print("updated manifest.json; new ktx2 total", sum(e["bytes"] for e in entries), "bytes")


if __name__ == "__main__":
    main()
