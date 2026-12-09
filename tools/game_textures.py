"""Procedural tileable detail albedo textures for the role-play city (original art, seeded): the curtain-wall glass's
roughness on real (houses.js), and the clean tier's small albedo maps (tiles, asphalt, paving, grass; world/materials.js).
On real, the other street surfaces wear the shared surface atlas instead: tools/lm_textures.py.

  uv run --with numpy --with pillow python tools/game_textures.py --png-dir DIR [--encoder DIR]

Writes <name>_albedo.png previews to --png-dir. With --encoder (the ktx2-encoder npm package dir, e.g.
`npm i --prefix X ktx2-encoder@0.6.0` -> X/node_modules/ktx2-encoder) it also encodes
web/assets/game/tex/*_albedo.ktx2 (Basis Universal, mipmaps), *_albedo.webp, and manifest.json.

Albedo maps are near-neutral detail maps (sRGB mean ~#ec) meant to be multiplied by per-vertex paint.
The KTX2 files are stored bottom row first, so with three's KTX2 default (flipY false) the texture reads
the same way up as the PNG.
"""
import argparse, json, os, subprocess, tempfile
from pathlib import Path
import numpy as np
from PIL import Image

N = 256
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web/assets/game/tex"
CC0 = {"asphalt": "asphalt_02", "grass": "Grass004"}  # --cc0: Poly Haven / ambientCG, CC0 1.0 (THIRD_PARTY_NOTICES.md)
TILE_M = {"tiles": 1.6, "glass": 6, "asphalt": 4, "paving": 3.2, "grass": 3}
SEED_OFF = {"tiles": 1, "glass": 2, "asphalt": 3, "paving": 4, "grass": 5}  # (kept from the original 6-material order)
ENCODER = {"name": "Basis Universal (via ktx2-encoder 0.6.0 WASM build, upstream commit 1b33fd5)",
           "version": "ktx2-encoder 0.6.0 / basis_universal 1b33fd5098c6",
           "url": "https://github.com/BinomialLLC/basis_universal",
           "license": "Apache-2.0 (Basis Universal); ktx2-encoder wrapper MIT"}


def noise(rng, scale, power=2.0):
    """Tileable fractal noise: white noise shaped in the frequency domain (FFT is periodic). ~[-1,1]."""
    f = np.fft.fftfreq(N)[:, None] ** 2 + np.fft.fftfreq(N)[None, :] ** 2
    f = np.sqrt(f) * N / scale
    amp = 1.0 / (1.0 + f ** power)
    amp[0, 0] = 0
    n = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * amp))
    return n / (np.abs(n).max() + 1e-9)






def lines(rng, count, steps, width, jitter):
    """Wrapped random-walk polylines (cracks, seams, blades) rasterised as a 0..1 mask."""
    m = np.zeros((N, N))
    for _ in range(count):
        x, y, a = rng.uniform(0, N), rng.uniform(0, N), rng.uniform(0, 2 * np.pi)
        for _ in range(steps):
            a += rng.normal(0, jitter)
            x, y = x + np.cos(a), y + np.sin(a)
            for dx in range(-width, width + 1):
                for dy in range(-width, width + 1):
                    m[int(y + dy) % N, int(x + dx) % N] = max(m[int(y + dy) % N, int(x + dx) % N], 1 - (abs(dx) + abs(dy)) / (width + 1))
    return m


def blur(a, r=1):
    out = a.copy()
    for _ in range(r):
        out = (out * 4 + np.roll(out, 1, 0) + np.roll(out, -1, 0) + np.roll(out, 1, 1) + np.roll(out, -1, 1)) / 8
    return out


def finish(lum, tint=(1, 1, 1), contrast=1.0, target=0.925):
    """Scale a luminance field to a near-neutral sRGB detail map with mean ~target."""
    lum = (lum - lum.mean()) * contrast
    rgb = np.clip(target + lum[..., None] * 0.5, 0, 1) * np.array(tint)
    return np.clip(rgb * (target / rgb.mean()), 0, 1)






def tiles(rng):
    """Ngói mũi (fish-scale clay tiles): 4 rows down the texture, 8 tiles per row, alternate rows offset."""
    y, x = np.mgrid[0:N, 0:N].astype(float)
    rows, per = 4, 8
    rh, tw = N / rows, N / per
    row = (y // rh).astype(int)
    xs = (x + (row % 2) * tw / 2) % N
    col = (xs // tw).astype(int)
    u = (xs % tw) / tw * 2 - 1                      # -1..1 across a tile
    t = (y % rh) / rh                               # 0 top of row (under the row above) .. 1 eave edge
    edge = 1 - 0.28 * u ** 2                        # rounded lower edge
    under = t > edge                                # below this tile's rounded edge: the next row shows
    shade = np.where(under, 0.15 * (1 - (t - edge) / 0.3).clip(0, 1), 0)  # shadow cast by the overlap
    tint = rng.normal(0, 0.035, (rows, per))[row, col]
    grain = noise(rng, 70, 1.3)
    joint = np.exp(-((np.abs(u) - 1) * tw / 1.5) ** 2) * (~under)
    lum = tint + grain * 0.05 + t * 0.06 - shade - joint * 0.12
    return finish(lum, tint=(1.0, 0.985, 0.97))


def glass(rng):
    y, x = np.mgrid[0:N, 0:N]
    panel = rng.normal(0, 0.025, (4, 4))[y // 64, x // 64]
    smudge = noise(rng, 5) * 0.04 + noise(rng, 30, 1.5) * 0.015
    return finish(panel + smudge, target=0.93)


def asphalt(rng):
    grain = noise(rng, 128, 0.8)
    stones = (noise(rng, 110, 0.6) > 0.35) * 1.0
    patch = (noise(rng, 3) > 0.45) * 1.0
    patch = blur(patch, 2)
    seams = blur(lines(rng, 3, 140, 1, 0.08), 1)
    lum = grain * 0.12 + stones * 0.12 - patch * 0.06 - seams * 0.16
    return finish(lum)


def paving(rng):
    y, x = np.mgrid[0:N, 0:N]
    tile = N // 8
    tx, ty = x % tile, y % tile
    d = np.minimum(np.minimum(tx, tile - 1 - tx), np.minimum(ty, tile - 1 - ty)).astype(float)
    grout = d < 1.5
    bevel = np.clip(d / 4, 0, 1)
    tint = rng.normal(0, 0.04, (8, 8))[y // tile, x // tile]
    grain = noise(rng, 80, 1.2)
    lum = tint + grain * 0.06 - grout * 0.25 - (1 - bevel) * 0.04
    return finish(lum, tint=(1.0, 0.99, 0.98))


def grass(rng):
    blades = blur(lines(rng, 900, 7, 0, 0.25), 0)
    clumps = noise(rng, 12)
    fine = noise(rng, 100, 1.0)
    dry = np.clip((noise(rng, 3) - 0.35) * 3, 0, 1)
    lum = blades * 0.14 + clumps * 0.1 + fine * 0.06 + dry * 0.06
    rgb = finish(lum, tint=(0.985, 1.0, 0.975))
    rgb = rgb * (1 - dry[..., None] * np.array([0, 0.015, 0.06]))  # dry patches: slightly warmer
    return np.clip(rgb * (0.925 / rgb.mean()), 0, 1)


MATERIALS = {"tiles": tiles, "glass": glass, "asphalt": asphalt, "paving": paving, "grass": grass}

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
    # ETC1S with Basis's normal-map preset (linear): far smaller than UASTC at this size, fine for detail normals
    return {"isUASTC": False, "isNormalMap": True, "qualityLevel": 255, "compressionLevel": 4,
            "isPerceptual": False, "isSetKTX2SRGBTransferFunc": False}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--png-dir", required=True)
    ap.add_argument("--encoder")
    ap.add_argument("--seed", type=int, default=20261129)
    ap.add_argument("--cc0", action="store_true", help="asphalt and grass from the CC0 photo scans of tools/ground_textures.py (data/raw/big/ground_tex)")
    a = ap.parse_args()
    png = Path(a.png_dir); png.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp())
    jobs, entries = [], []
    for name, fn in MATERIALS.items():
        albedo = fn(np.random.default_rng(a.seed + SEED_OFF[name]))
        if a.cc0 and name in CC0:  # clean tier: the photo scan as a near-neutral detail map (its luminance about the mean)
            d = ROOT / "data/raw/big/ground_tex" / CC0[name]
            lum = np.asarray(Image.open(d / "albedo.jpg").convert("L").resize((N, N), Image.LANCZOS), dtype=np.float64) / 255
            albedo = finish(lum - lum.mean(), contrast=1.6)
        lin = (albedo.mean(-1) ** 2.2).mean()
        print(f"{name:8s} albedo sRGB mean {albedo.mean():.3f} (#{int(albedo.mean() * 255):02x}) linear {lin:.3f} std {albedo.mean(-1).std():.3f}")
        kind, img = "albedo", albedo
        rgba = np.concatenate([np.round(img * 255).astype(np.uint8), np.full((N, N, 1), 255, np.uint8)], -1)
        Image.fromarray(rgba[..., :3]).save(png / f"{name}_{kind}.png")
        # a WebP twin for pages whose CSP blocks the Basis transcoder (a blob: worker + WebAssembly): world.js picks
        if a.encoder:
            OUT.mkdir(parents=True, exist_ok=True)
            Image.fromarray(rgba[..., :3]).save(OUT / f"{name}_{kind}.webp", quality=80, method=6)
        raw = tmp / f"{name}_{kind}.rgba"
        raw.write_bytes(np.ascontiguousarray(rgba[::-1]).tobytes())  # bottom row first: v=0 at row 0
        f = f"{name}_{kind}.ktx2"
        jobs.append({"raw": str(raw), "out": str(OUT / f), "size": N, "opts": opts(kind)})
        entries.append({"name": name, "file": f, "kind": kind, "size": N,
                        "colorSpace": "srgb", "tile_m": TILE_M[name]})
    if not a.encoder:
        return
    OUT.mkdir(parents=True, exist_ok=True)
    (tmp / "jobs.json").write_text(json.dumps(jobs))
    subprocess.run(["node", "--input-type=module", "-e", ENCODE_JS, os.path.abspath(a.encoder), str(tmp / "jobs.json")],
                   check=True, stdout=subprocess.DEVNULL)  # the WASM build prints its encode log
    for e in entries:
        e["bytes"] = (OUT / e["file"]).stat().st_size
        e["webp"] = e["file"].replace(".ktx2", ".webp"); e["webp_bytes"] = (OUT / e["webp"]).stat().st_size
    man = {"generator": "tools/game_textures.py",
           "license": "Original procedural art generated by the vnciv project (MIT, same as the repo)" + ("; asphalt and grass derived from CC0 1.0 photo scans (Poly Haven asphalt_02, ambientCG Grass004)" if a.cc0 else ""),
           "encoder": ENCODER, "textures": entries}
    (OUT / "manifest.json").write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    print("total", sum(e["bytes"] for e in entries), "bytes")


if __name__ == "__main__":
    main()
