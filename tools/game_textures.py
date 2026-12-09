"""Procedural tileable detail texture of the role-play city's curtain-wall glass (original art, seeded; its roughness on
the glass facades, houses.js). The other street surfaces wear the shared surface atlas: tools/lm_textures.py.

  uv run --with numpy --with pillow python tools/game_textures.py --png-dir DIR [--encoder DIR]

Writes <name>_albedo.png / <name>_normal.png previews to --png-dir. With --encoder (the ktx2-encoder npm
package dir, e.g. `npm i --prefix X ktx2-encoder@0.6.0` -> X/node_modules/ktx2-encoder) it also encodes
web/assets/game/tex/*.ktx2 (Basis Universal, mipmaps) and manifest.json.

Albedo maps are near-neutral detail maps (sRGB mean ~#ec) meant to be multiplied by per-vertex paint.
Normal maps are tangent space, OpenGL (+Y = +v = up in the PNG). The KTX2 files are stored bottom row
first, so with three's KTX2 default (flipY false) the texture reads the same way up as the PNG.
"""
import argparse, json, os, subprocess, tempfile
from pathlib import Path
import numpy as np
from PIL import Image

N = 256
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web/assets/game/tex"
TILE_M = {"glass": 6}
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






def normal_map(h, strength):
    """Height (image rows top->bottom) -> OpenGL tangent normal, +Y = up in the image (wraps)."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 0.5 * strength  # row above minus row below = d/dv
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def finish(lum, tint=(1, 1, 1), contrast=1.0, target=0.925):
    """Scale a luminance field to a near-neutral sRGB detail map with mean ~target."""
    lum = (lum - lum.mean()) * contrast
    rgb = np.clip(target + lum[..., None] * 0.5, 0, 1) * np.array(tint)
    return np.clip(rgb * (target / rgb.mean()), 0, 1)






def glass(rng):
    y, x = np.mgrid[0:N, 0:N]
    panel = rng.normal(0, 0.025, (4, 4))[y // 64, x // 64]
    smudge = noise(rng, 5) * 0.04 + noise(rng, 30, 1.5) * 0.015
    return finish(panel + smudge, target=0.93), None, 0








MATERIALS = {"glass": glass}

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
    a = ap.parse_args()
    png = Path(a.png_dir); png.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp())
    jobs, entries = [], []
    for name, fn in MATERIALS.items():
        albedo, h, strength = fn(np.random.default_rng(a.seed + 2))  # (glass was the third of six materials: its seed kept)
        maps = [("albedo", albedo)] + ([("normal", normal_map(h, strength))] if h is not None else [])
        lin = (albedo.mean(-1) ** 2.2).mean()
        print(f"{name:8s} albedo sRGB mean {albedo.mean():.3f} (#{int(albedo.mean() * 255):02x}) linear {lin:.3f} std {albedo.mean(-1).std():.3f}")
        for kind, img in maps:
            rgba = np.concatenate([np.round(img * 255).astype(np.uint8), np.full((N, N, 1), 255, np.uint8)], -1)
            Image.fromarray(rgba[..., :3]).save(png / f"{name}_{kind}.png")
            # a WebP twin for pages whose CSP blocks the Basis transcoder (a blob: worker + WebAssembly): world.js picks
            if a.encoder:
                OUT.mkdir(parents=True, exist_ok=True)
                Image.fromarray(rgba[..., :3]).save(OUT / f"{name}_{kind}.webp", quality=80 if kind == "albedo" else 90, method=6)
            raw = tmp / f"{name}_{kind}.rgba"
            raw.write_bytes(np.ascontiguousarray(rgba[::-1]).tobytes())  # bottom row first: v=0 at row 0
            f = f"{name}_{kind}.ktx2"
            jobs.append({"raw": str(raw), "out": str(OUT / f), "size": N, "opts": opts(kind)})
            entries.append({"name": name, "file": f, "kind": kind, "size": N,
                            "colorSpace": "srgb" if kind == "albedo" else "linear", "tile_m": TILE_M[name]})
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
           "license": "Original procedural art generated by the vnciv project (MIT, same as the repo)",
           "encoder": ENCODER, "textures": entries}
    (OUT / "manifest.json").write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    print("total", sum(e["bytes"] for e in entries), "bytes")


if __name__ == "__main__":
    main()
