"""Procedural 1024x1024 seamless PBR detail textures for the role-play city (original art, seeded):
world ground/road/sidewalk surfaces (asphalt, paving, grass, tiles), curtain-wall glass (glass),
and pitched roofs (roof_ngoi clay tiles, roof_ton corrugated metal sheets).

  uv run --with numpy --with pillow python tools/game_textures.py [--png-dir DIR] [--encoder DIR]

Writes <name>_{albedo,normal,orm}.png previews to --png-dir (when set), WebP twins to web/assets/game/tex/,
and with --encoder (the ktx2-encoder npm package dir, e.g. `npm i --prefix X ktx2-encoder@0.6.0` ->
X/node_modules/ktx2-encoder) also encodes web/assets/game/tex/*_{albedo,normal,orm}.ktx2 (Basis Universal,
mipmaps) and updates web/assets/game/tex/manifest.json.

Albedo maps are near-neutral detail maps (sRGB mean ~#ec) meant to be multiplied by per-vertex paint.
Normal maps are tangent-space OpenGL (+Y up in the image). ORM maps pack R=AO, G=Roughness, B=Metalness.
The KTX2 files are stored bottom row first, so with three's KTX2 default (flipY false) the texture reads
the same way up as the PNG/WebP.
"""
import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path
import numpy as np
from PIL import Image

N = 1024
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web/assets/game/tex"
CC0 = {"asphalt": "asphalt_02", "grass": "Grass004"}  # --cc0: Poly Haven / ambientCG, CC0 1.0 (THIRD_PARTY_NOTICES.md)
TILE_M = {
    "tiles": 1.6,
    "glass": 6,
    "asphalt": 4,
    "paving": 3.2,
    "grass": 3,
    "roof_ngoi": 2.0,
    "roof_ton": 2.0,
}
SEED_OFF = {
    "tiles": 1,
    "glass": 2,
    "asphalt": 3,
    "paving": 4,
    "grass": 5,
    "roof_ngoi": 6,
    "roof_ton": 7,
}
ENCODER = {
    "name": "Basis Universal (via ktx2-encoder 0.6.0 WASM build, upstream commit 1b33fd5)",
    "version": "ktx2-encoder 0.6.0 / basis_universal 1b33fd5098c6",
    "url": "https://github.com/BinomialLLC/basis_universal",
    "license": "Apache-2.0 (Basis Universal); ktx2-encoder wrapper MIT",
}


def noise(rng, scale, power=2.0):
    """Tileable fractal noise: white noise shaped in the frequency domain (FFT is periodic). ~[-1,1]."""
    f = np.fft.fftfreq(N)[:, None] ** 2 + np.fft.fftfreq(N)[None, :] ** 2
    f = np.sqrt(f) * N / scale
    amp = 1.0 / (1.0 + f ** power)
    amp[0, 0] = 0
    n = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * amp))
    return n / (np.abs(n).max() + 1e-9)


def lines(rng, count, steps, width, jitter, step_len=1.5):
    """Wrapped random-walk polylines (cracks, seams, blades) rasterised as a 0..1 mask."""
    m = np.zeros((N, N), dtype=np.float64)
    x = rng.uniform(0, N, count)
    y = rng.uniform(0, N, count)
    a = rng.uniform(0, 2 * np.pi, count)
    for _ in range(steps):
        a = a + rng.normal(0, jitter, count)
        x = (x + np.cos(a) * step_len) % N
        y = (y + np.sin(a) * step_len) % N
        m[y.astype(int), x.astype(int)] = 1.0
    if width > 0:
        acc = m.copy()
        for dx in range(-width, width + 1):
            for dy in range(-width, width + 1):
                if dx == 0 and dy == 0:
                    continue
                w = max(0.0, 1.0 - (abs(dx) + abs(dy)) / (width + 1.0))
                if w > 0:
                    acc = np.maximum(acc, np.roll(np.roll(m, dy, 0), dx, 1) * w)
        m = acc
    return m


def blur(a, r=1):
    out = a.copy()
    for _ in range(r):
        out = (out * 4 + np.roll(out, 1, 0) + np.roll(out, -1, 0) + np.roll(out, 1, 1) + np.roll(out, -1, 1)) / 8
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


def finish(lum, tint=(1, 1, 1), contrast=1.0, target=0.925):
    """Scale a luminance field to a near-neutral sRGB detail map with mean ~target."""
    lum = (lum - lum.mean()) * contrast
    rgb = np.clip(target + lum[..., None] * 0.5, 0, 1) * np.array(tint)
    return np.clip(rgb * (target / (rgb.mean() + 1e-9)), 0, 1)


def tiles(rng):
    """Courtyard/terrace ceramic & terracotta pavers (gach lat san): 8x8 tiles with beveled mortar joints."""
    y, x = np.mgrid[0:N, 0:N].astype(np.float64)
    per = 8
    tw = N / per
    row = (y // tw).astype(int)
    col = (x // tw).astype(int)
    tx, ty = x % tw, y % tw
    d = np.minimum(np.minimum(tx, tw - 1 - tx), np.minimum(ty, tw - 1 - ty))
    grout = d < 4.5
    bevel = np.clip((d - 4.5) / 10.0, 0.0, 1.0)
    tint = rng.normal(0, 0.032, (per, per))[row, col]
    tilt_x = rng.normal(0, 0.025, (per, per))[row, col] * ((tx / tw) - 0.5)
    tilt_y = rng.normal(0, 0.025, (per, per))[row, col] * ((ty / tw) - 0.5)
    grain = noise(rng, 180, 1.2)
    mottle = noise(rng, 16, 1.6)
    wear = np.clip(noise(rng, 8, 1.8), -0.4, 0.4)
    lum = tint + grain * 0.045 + mottle * 0.04 + wear * 0.03 - grout * 0.24 - (1.0 - bevel) * 0.05
    albedo = finish(lum, tint=(1.0, 0.985, 0.965))
    h = bevel * 0.65 - grout * 0.55 + tilt_x + tilt_y + grain * 0.05 + mottle * 0.04
    nrm = normal_map(h, 4.0)
    ao = np.clip(0.62 + 0.38 * bevel - grout * 0.14 - np.clip(-mottle, 0, 1) * 0.06, 0.35, 1.0)
    rough = np.clip(0.56 + 0.14 * grain + 0.12 * (1.0 - bevel) + grout * 0.24 - wear * 0.08, 0.35, 0.96)
    return albedo, nrm, pack_orm(ao, rough, 0.0)


def glass(rng):
    """Reflective curtain-wall facade glass: 4x4 panes, crisp anodized aluminum mullions, subtle wind ripple."""
    y, x = np.mgrid[0:N, 0:N].astype(np.float64)
    panes = 4
    pw = N / panes
    row = (y // pw).astype(int)
    col = (x // pw).astype(int)
    px, py = x % pw, y % pw
    d = np.minimum(np.minimum(px, pw - 1 - px), np.minimum(py, pw - 1 - py))
    mullion = d < 6.0
    gasket = (d >= 6.0) & (d < 9.5)
    pane_tint = rng.normal(0, 0.025, (panes, panes))[row, col]
    tilt_x = rng.normal(0, 0.035, (panes, panes))[row, col] * ((px / pw) - 0.5)
    tilt_y = rng.normal(0, 0.035, (panes, panes))[row, col] * ((py / pw) - 0.5)
    ripple = noise(rng, 10, 1.8) * 0.04 + noise(rng, 36, 1.5) * 0.015
    smudge = np.clip(noise(rng, 6, 1.6) - 0.2, 0, 1)
    edge_dirt = np.exp(-np.maximum(d - 8.0, 0.0) / 14.0) * (~mullion)
    lum = pane_tint + ripple * 0.35 - mullion * 0.14 - gasket * 0.22 - edge_dirt * 0.06
    albedo = finish(lum, tint=(0.97, 0.99, 1.0), target=0.93)
    h = np.where(mullion, 0.55, np.where(gasket, 0.15, 0.0)) + tilt_x + tilt_y + ripple * 0.45
    nrm = normal_map(h, 2.2)
    ao = np.clip(np.where(mullion, 0.92, np.where(gasket, 0.65, 1.0 - edge_dirt * 0.16)), 0.5, 1.0)
    rough = np.clip(np.where(mullion, 0.32 + smudge * 0.10, np.where(gasket, 0.78, 0.07 + smudge * 0.09 + edge_dirt * 0.18)), 0.04, 0.95)
    metal = np.where(mullion, 0.85, np.where(gasket, 0.05, 0.18))
    return albedo, nrm, pack_orm(ao, rough, metal)


def asphalt(rng):
    """Vietnamese patched asphalt: mineral aggregate grain, wheel tracks, tar cold-patch repairs, sealed cracks."""
    grain = noise(rng, 340, 0.75)
    stones = (noise(rng, 280, 0.6) > 0.32).astype(np.float64)
    macro = noise(rng, 10, 1.6)
    # Cold-patch repair slabs with irregular edges
    patch_field = noise(rng, 4.5, 1.7) + noise(rng, 18, 1.3) * 0.22
    patch = blur((patch_field > 0.38).astype(np.float64), 4)
    # Crack repairs (tar-sealed random walks)
    cracks = blur(lines(rng, 7, 320, 2, 0.075, step_len=2.2), 2)
    # Subtle faint wheel-path wear along y
    wheel = (np.sin(np.linspace(0, 4 * np.pi, N))[None, :] * 0.5 + 0.5) * 0.5
    lum = grain * 0.11 + stones * 0.11 + macro * 0.06 - patch * 0.09 - cracks * 0.20 + wheel * 0.03
    albedo = finish(lum, tint=(0.995, 0.995, 1.0))
    h = grain * 0.26 + stones * 0.22 + macro * 0.08 + patch * 0.14 - cracks * 0.32
    nrm = normal_map(h, 4.2)
    ao = np.clip(0.95 - cracks * 0.32 - (1.0 - stones) * 0.08 + macro * 0.04, 0.45, 1.0)
    rough = np.clip(0.84 + grain * 0.08 - wheel * 0.08 - patch * 0.22 - cracks * 0.36, 0.34, 0.96)
    return albedo, nrm, pack_orm(ao, rough, 0.0)


def paving(rng):
    """Vietnamese sidewalk pavers (gach con sau interlocking blocks + terrazzo stone chips): 16x8 blocks."""
    y, x = np.mgrid[0:N, 0:N].astype(np.float64)
    rows, cols = 16, 8
    rh, cw = N / rows, N / cols
    # Interlocking wave along row edge (gach con sau)
    wave_amp = cw * 0.14
    wave = np.sin(2.0 * np.pi * (y / rh)) * wave_amp
    xw = (x + wave) % N
    row = (y // rh).astype(int)
    xs = (xw + (row % 2) * (cw * 0.5)) % N
    col = (xs // cw).astype(int)
    u = xs % cw
    v = y % rh
    dx = np.minimum(u, cw - 1.0 - u)
    dy = np.minimum(v, rh - 1.0 - v)
    d = np.minimum(dx, dy)
    grout = d < 3.6
    bevel = np.clip((d - 3.6) / 6.5, 0.0, 1.0)
    tint = rng.normal(0, 0.045, (rows, cols))[row, col]
    tilt_x = rng.normal(0, 0.025, (rows, cols))[row, col] * ((u / cw) - 0.5)
    tilt_y = rng.normal(0, 0.025, (rows, cols))[row, col] * ((v / rh) - 0.5)
    # Terrazzo stone aggregate flecks + concrete pores
    grain = noise(rng, 220, 1.0)
    chips = (noise(rng, 160, 0.7) > 0.42).astype(np.float64) * 0.08
    damp = np.clip(noise(rng, 7, 1.6) - 0.25, 0, 1)
    lum = tint + grain * 0.055 + chips - grout * 0.26 - (1.0 - bevel) * 0.05 - damp * 0.06
    albedo = finish(lum, tint=(1.0, 0.99, 0.975))
    h = bevel * 0.60 - grout * 0.50 + tilt_x + tilt_y + grain * 0.08 + chips * 0.35
    nrm = normal_map(h, 4.4)
    ao = np.clip(0.56 + 0.42 * bevel - grout * 0.16 - damp * 0.06, 0.35, 1.0)
    rough = np.clip(0.76 + grain * 0.09 + (1.0 - bevel) * 0.10 + grout * 0.16 - damp * 0.10, 0.48, 0.97)
    return albedo, nrm, pack_orm(ao, rough, 0.0)


def grass(rng):
    """Humid tropical park & verge grass: multi-directional blades, turf clumps, organic soil flecks."""
    blades = blur(lines(rng, 5200, 16, 0, 0.24, step_len=2.0), 1)
    fine_blades = lines(rng, 4000, 10, 0, 0.32, step_len=1.4)
    clumps = noise(rng, 18, 1.6)
    fine = noise(rng, 220, 0.9)
    dry = np.clip((noise(rng, 4.5, 1.7) - 0.35) * 2.6, 0, 1)
    lum = blades * 0.14 + fine_blades * 0.08 + clumps * 0.10 + fine * 0.06 + dry * 0.05
    albedo = finish(lum, tint=(0.98, 1.0, 0.97))
    albedo = albedo * (1 - dry[..., None] * np.array([0.0, 0.018, 0.065]))
    albedo = np.clip(albedo * (0.925 / (albedo.mean() + 1e-9)), 0, 1)
    h = clumps * 0.35 + blades * 0.48 + fine_blades * 0.25 + fine * 0.12 - dry * 0.14
    nrm = normal_map(h, 3.6)
    ao = np.clip(0.68 + 0.22 * blades + 0.12 * clumps - dry * 0.08, 0.45, 1.0)
    rough = np.clip(0.76 + (1.0 - blades) * 0.12 + dry * 0.14 + fine * 0.05, 0.55, 0.96)
    return albedo, nrm, pack_orm(ao, rough, 0.0)


def roof_ngoi(rng):
    """Vietnamese clay roof tiles (ngoi do vay / mui hai): 6 overlapping courses x 12 tiles,
    curved lower nibs, side overlap ribs, clay grain, and subtle tropical moss/weathering."""
    y, x = np.mgrid[0:N, 0:N].astype(np.float64)
    rows, per = 6, 12
    rh, tw = N / rows, N / per
    # Note: image row 0 is top (ridge, v=1), row N-1 is bottom (eave, v=0) after flip.
    # Tile row overlaps downwards (+y in image = down the slope towards eave).
    row = (y // rh).astype(int)
    xs = (x + (row % 2) * (tw * 0.5)) % N
    col = (xs // tw).astype(int)
    u = (xs % tw) / tw * 2.0 - 1.0  # -1..1 across tile
    t = (y % rh) / rh               # 0 top (tucked under upper row) .. 1 lower tip
    edge = 1.0 - 0.26 * (u ** 2)    # rounded lower nib (ngoi mui)
    under = t > edge
    overlap_dist = np.where(under, (t - edge) / 0.26, 0.0)
    # Shadow cast under the rounded lower edge onto the row below
    shade = np.where(under, 0.22 * np.exp(-overlap_dist * 3.2), 0.0)
    # Subtle side groove & central spine curvature
    ridge_arch = (1.0 - 0.35 * (u ** 2)) * (~under)
    side_joint = np.exp(-((1.0 - np.abs(u)) * tw / 4.0) ** 2) * (~under)
    tint = rng.normal(0, 0.042, (rows, per))[row, col]
    grain = noise(rng, 200, 1.2)
    moss = np.clip(noise(rng, 14, 1.6) - 0.34, 0, 1) * (0.45 + 0.55 * (under | (side_joint > 0.3)))
    lum = tint + grain * 0.045 + t * 0.06 + ridge_arch * 0.04 - shade - side_joint * 0.13 - moss * 0.16
    albedo = finish(lum, tint=(1.0, 0.975, 0.95))
    albedo = albedo * (1.0 - moss[..., None] * np.array([0.08, 0.02, 0.10]))
    albedo = np.clip(albedo * (0.925 / (albedo.mean() + 1e-9)), 0, 1)
    # Height field: each tile slopes up from top (t=0) to lower nib (t=edge), dropping sharply at nib
    h_tile = (t * 0.72 + 0.28 * (1.0 - u ** 2) - side_joint * 0.25)
    h_under = (t - edge) * 0.35 - 0.35
    h = np.where(under, h_under, h_tile) + grain * 0.045
    nrm = normal_map(h, 4.8)
    ao = np.clip(0.96 - shade * 1.9 - side_joint * 0.26 - moss * 0.18, 0.38, 1.0)
    rough = np.clip(0.68 + grain * 0.10 + moss * 0.20 + shade * 0.45 - ridge_arch * 0.06, 0.48, 0.96)
    return albedo, nrm, pack_orm(ao, rough, 0.0)


def roof_ton(rng):
    """Vietnamese corrugated painted/galvanized metal roof sheets (ton gon song):
    16 vertical corrugation ribs, horizontal lap seams, purlin fasteners, metallic zinc/paint sheen."""
    y, x = np.mgrid[0:N, 0:N].astype(np.float64)
    ribs = 16
    phase = 2.0 * np.pi * ribs * (x / N)
    # Trapezoidal-sinusoidal profile typical of Vietnamese ton 5-9 song
    wave = np.tanh(1.65 * np.sin(phase)) / np.tanh(1.65)  # -1 trough .. +1 crest
    crest = np.clip(wave * 0.5 + 0.5, 0.0, 1.0)
    # 2 horizontal sheet overlap courses per tile
    lap_y = y % (N / 2)
    lap_seam = np.exp(-((lap_y - 4.0) / 3.5) ** 2)
    lap_shadow = np.where((lap_y >= 4.0) & (lap_y < 24.0), np.exp(-(lap_y - 4.0) / 7.0), 0.0)
    # Hex-head washer fasteners along crest lines near purlins (4 rows)
    fasteners = np.zeros((N, N), dtype=np.float64)
    rib_w = N / ribs
    for py in (128, 384, 640, 896):
        for r_idx in range(ribs):
            if (r_idx + (py // 256)) % 2 != 0:
                continue
            cx = (r_idx + 0.25) * rib_w  # sin(phase) = +1 at 0.25 of period
            dx = np.minimum(np.abs(x - cx), N - np.abs(x - cx))
            dy = np.minimum(np.abs(y - py), N - np.abs(y - py))
            dist = np.hypot(dx, dy)
            fasteners = np.maximum(fasteners, np.clip(1.0 - dist / 7.5, 0.0, 1.0))
    # Subtle brushed vertical roll marks & weathered zinc/rust streaks in troughs
    streak = blur(np.repeat(rng.standard_normal((1, N)), N, 0), 2) * 0.04
    weather = np.clip(noise(rng, 12, 1.6) - 0.35, 0, 1) * (1.0 - crest)
    zinc_grain = noise(rng, 160, 1.0) * 0.035
    lum = (crest - 0.5) * 0.16 + streak + zinc_grain - lap_shadow * 0.16 + fasteners * 0.14 - weather * 0.14
    albedo = finish(lum, tint=(0.99, 0.995, 1.0))
    albedo = albedo * (1.0 - weather[..., None] * np.array([0.0, 0.04, 0.08]))  # slight warm rust tint in troughs
    albedo = np.clip(albedo * (0.925 / (albedo.mean() + 1e-9)), 0, 1)
    h = wave * 0.65 + (lap_y / (N / 2)) * 0.12 - lap_seam * 0.22 + fasteners * 0.32 + zinc_grain * 0.25
    nrm = normal_map(h, 5.5)
    ao = np.clip(0.76 + 0.24 * crest - lap_shadow * 0.24 - weather * 0.12, 0.45, 1.0)
    rough = np.clip(0.30 + (1.0 - crest) * 0.14 + weather * 0.32 + fasteners * 0.10 + np.abs(zinc_grain) * 0.8, 0.20, 0.88)
    metal = np.clip(0.68 + crest * 0.14 - weather * 0.38 + fasteners * 0.18, 0.22, 0.92)
    return albedo, nrm, pack_orm(ao, rough, metal)


MATERIALS = {
    "tiles": tiles,
    "glass": glass,
    "asphalt": asphalt,
    "paving": paving,
    "grass": grass,
    "roof_ngoi": roof_ngoi,
    "roof_ton": roof_ton,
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


def opts(kind):
    if kind == "albedo":  # ETC1S, sRGB transfer in the DFD
        return {"isUASTC": False, "qualityLevel": 200, "compressionLevel": 4,
                "isPerceptual": True, "isSetKTX2SRGBTransferFunc": True}
    if kind == "orm":  # ETC1S linear (non-perceptual, high quality for AO/Roughness/Metalness)
        return {"isUASTC": False, "isNormalMap": False, "qualityLevel": 255, "compressionLevel": 4,
                "isPerceptual": False, "isSetKTX2SRGBTransferFunc": False}
    # ETC1S with Basis's normal-map preset (linear)
    return {"isUASTC": False, "isNormalMap": True, "qualityLevel": 255, "compressionLevel": 4,
            "isPerceptual": False, "isSetKTX2SRGBTransferFunc": False}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--png-dir")
    ap.add_argument("--encoder")
    ap.add_argument("--seed", type=int, default=20261129)
    ap.add_argument("--cc0", action="store_true", help="blend asphalt and grass albedo luminance from CC0 photo scans (data/raw/big/ground_tex)")
    a = ap.parse_args()
    png = Path(a.png_dir) if a.png_dir else None
    if png:
        png.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        jobs, entries = [], []
        for name, fn in MATERIALS.items():
            albedo, nrm, orm = fn(np.random.default_rng(a.seed + SEED_OFF[name]))
            if a.cc0 and name in CC0:
                d = ROOT / "data/raw/big/ground_tex" / CC0[name]
                if (d / "albedo.jpg").exists():
                    lum = np.asarray(Image.open(d / "albedo.jpg").convert("L").resize((N, N), Image.LANCZOS), dtype=np.float64) / 255
                    albedo = finish(lum - lum.mean(), contrast=1.6)
            lin = (albedo.mean(-1) ** 2.2).mean()
            print(f"{name:10s} albedo sRGB mean {albedo.mean():.3f} (#{int(albedo.mean() * 255):02x}) linear {lin:.3f} std {albedo.mean(-1).std():.3f}")
            for kind, img, q in (("albedo", albedo, 82), ("normal", nrm, 86), ("orm", orm, 86)):
                rgba = np.concatenate([np.round(img * 255).astype(np.uint8), np.full((N, N, 1), 255, np.uint8)], -1)
                if png:
                    Image.fromarray(rgba[..., :3]).save(png / f"{name}_{kind}.png")
                Image.fromarray(rgba[..., :3]).save(OUT / f"{name}_{kind}.webp", quality=q, method=6)
                raw = tmp / f"{name}_{kind}.rgba"
                raw.write_bytes(np.ascontiguousarray(rgba[::-1]).tobytes())  # bottom row first: v=0 at row 0
                f = f"{name}_{kind}.ktx2"
                jobs.append({"raw": str(raw), "out": str(OUT / f), "size": N, "opts": opts(kind)})
                entries.append({
                    "name": name,
                    "file": f,
                    "kind": kind,
                    "size": N,
                    "colorSpace": "srgb" if kind == "albedo" else "linear",
                    "tile_m": TILE_M[name],
                })
        if a.encoder:
            (tmp / "jobs.json").write_text(json.dumps(jobs))
            subprocess.run(
                ["node", "--input-type=module", "-e", ENCODE_JS, os.path.abspath(a.encoder), str(tmp / "jobs.json")],
                check=True, stdout=subprocess.DEVNULL,
            )
            for e in entries:
                e["bytes"] = (OUT / e["file"]).stat().st_size
                e["webp"] = e["file"].replace(".ktx2", ".webp")
                e["webp_bytes"] = (OUT / e["webp"]).stat().st_size
            man = {
                "generator": "tools/game_textures.py",
                "license": "Original procedural art generated by the vnciv project (MIT, same as the repo)"
                + ("; asphalt and grass derived from CC0 1.0 photo scans (Poly Haven asphalt_02, ambientCG Grass004)" if a.cc0 else ""),
                "encoder": ENCODER,
                "textures": entries,
            }
            (OUT / "manifest.json").write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
            print("total", sum(e["bytes"] for e in entries), "bytes")


if __name__ == "__main__":
    main()
