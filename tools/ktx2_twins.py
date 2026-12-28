"""KTX2 (Basis ETC1S) twins of the game's largest WebP textures: the ground layer arrays, the leaf atlas, the everyday vehicles' and
people's sheets and the landmark detail atlas. The game uploads them compressed (ASTC / BC7 / ETC2 / BC1 on the GPU, 0.5-1 byte a texel in
place of 4) where the page and the browser allow the Basis transcoder (world/ktx2.js), else the WebP files as before.

  npm i --prefix X ktx2-encoder@0.6.0      # the same pinned encoder as tools/game_textures.py
  uv run --with numpy --with pillow python tools/ktx2_twins.py --encoder X/node_modules/ktx2-encoder

Made from the shipped WebP files, except the landmark detail atlas: from tools/lm_textures.py's own atlas at full size
(its WebP twin is half size; the CC0 scans in data/raw/big/ground_tex, lm_textures.py --fetch). Rows go in the order each WebP is drawn: KTX2 textures are never
flipped, so a WebP read with flipY (the landmark atlas) is written bottom row first. Each ground array is one file of
eight layers (Basis 2D array: mipmaps per layer, no bleeding across layers)."""
import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "web/assets/game"
TEX = GAME / "tex"
CHARS_TEX = GAME / "chars/tex"
ALBEDO = {"isUASTC": False, "qualityLevel": 200, "compressionLevel": 4, "isPerceptual": True, "isSetKTX2SRGBTransferFunc": True}
LINEAR = {**ALBEDO, "isPerceptual": False, "isSetKTX2SRGBTransferFunc": False}
ORM = {**LINEAR, "qualityLevel": 255}
NORMAL = {**LINEAR, "isNormalMap": True, "qualityLevel": 255}
WORLD_TEX = ("tiles", "glass", "asphalt", "paving", "grass", "roof_ngoi", "roof_ton")
TRIM_SHEETS = ("heritage", "indochine", "modern", "highland")
BARK_KINDS = ("smooth", "fissured", "palm", "bamboo")
CHAR_FACES = ("young_m", "young_f", "mid_m", "mid_f")
CHAR_TEX = (
    ("skin_m", ALBEDO), ("skinn_m", NORMAL),
    ("fabric_m", ALBEDO), ("fabricn_m", NORMAL),
    ("cloth_m", ALBEDO), ("clothn_m", NORMAL),
    ("hair_m", ALBEDO),
    *[(f"face_{s}", ALBEDO) for s in CHAR_FACES],
    *[(f"facen_{s}", NORMAL) for s in CHAR_FACES],
)

ENCODE_JS = """
import { readFileSync, writeFileSync } from 'node:fs';
const { NodeBasisEncoder } = await import(process.argv[1] + '/dist/node/index.js');
const { encodeWithModule } = await import(process.argv[1] + '/dist/encodeCore.js');
const mod = await new NodeBasisEncoder().init(), set = mod.BasisEncoder.prototype.setTexType;
let tex = 0; // (the wrapper only knows 2D and cube maps: a 2D array is texture type 1)
mod.BasisEncoder.prototype.setTexType = function () { return set.call(this, tex); };
for (const job of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
  tex = job.raws.length > 1 ? 1 : 0;
  const out = await encodeWithModule(mod, job.raws.map((f) => new Uint8Array(readFileSync(f))), { ...job.opts, generateMipmap: true,
    imageDecoder: async (b) => ({ data: b, width: job.w, height: job.h }) });
  writeFileSync(job.out, out);
}
"""


def jobs(tmp: Path):
    """[(output, [rgba layers], opts)]"""
    rgba = lambda f: np.asarray(Image.open(TEX / f).convert("RGBA"))  # noqa: E731
    for kind in ("albedo", "normal"):
        n = 512  # ground.json desktop size; the two strips of four layers, top layer first
        strip = np.concatenate([rgba(f"ground/{kind}_{n}_{h}.webp") for h in "ab"])
        yield f"ground/{kind}_{n}.ktx2", [strip[i * n:(i + 1) * n] for i in range(8)], ALBEDO if kind == "albedo" else NORMAL
    for n in (1024, 2048):  # foliage.json: albedo values as they are, flipY false + paired normal/ORM
        yield f"foliage-{n}.ktx2", [rgba(f"foliage-{n}.webp")], LINEAR
        yield f"foliage-{n}_normal.ktx2", [rgba(f"foliage-{n}_normal.webp")], NORMAL
        yield f"foliage-{n}_orm.ktx2", [rgba(f"foliage-{n}_orm.webp")], ORM
    for kind in BARK_KINDS:  # 1024x1024 seamless PBR bark triplets (flipY=false parity)
        yield f"bark_{kind}_albedo.ktx2", [rgba(f"bark_{kind}_albedo.webp")], ALBEDO
        yield f"bark_{kind}_normal.ktx2", [rgba(f"bark_{kind}_normal.webp")], NORMAL
        yield f"bark_{kind}_orm.ktx2", [rgba(f"bark_{kind}_orm.webp")], ORM
    # Packed 4-layer Basis 2D array KTX2s (smooth=0, fissured=1, palm=2, bamboo=3) so plantMat uses 3 sampler slots total
    yield "bark_albedo.ktx2", [rgba(f"bark_{k}_albedo.webp") for k in BARK_KINDS], ALBEDO
    yield "bark_normal.ktx2", [rgba(f"bark_{k}_normal.webp") for k in BARK_KINDS], NORMAL
    yield "bark_orm.ktx2", [rgba(f"bark_{k}_orm.webp") for k in BARK_KINDS], ORM
    yield "arch_trim_albedo.ktx2", [rgba("arch_trim_albedo.webp")], ALBEDO
    yield "arch_trim_normal.ktx2", [rgba("arch_trim_normal.webp")], NORMAL
    yield "arch_trim_orm.ktx2", [rgba("arch_trim_orm.webp")], LINEAR
    for sheet in TRIM_SHEETS:  # 2048x2048 PBR trim sheets (rows as WebP: glTF flipY=false parity with arch_trim)
        yield f"trim_{sheet}_albedo.ktx2", [rgba(f"trim_{sheet}_albedo.webp")], ALBEDO
        yield f"trim_{sheet}_normal.ktx2", [rgba(f"trim_{sheet}_normal.webp")], NORMAL
        yield f"trim_{sheet}_orm.ktx2", [rgba(f"trim_{sheet}_orm.webp")], ORM
    for sheet in ("fleet", "folk"):  # the everyday vehicles and people (tools/compose/fleet.py; albedo alpha = how much paint)
        im = Image.open(TEX / f"{sheet}_albedo.webp").convert("RGBA")
        im.thumbnail((2560, 2560), Image.LANCZOS)  # (the encoder runs out of memory above; these are seen from 34 m on)
        yield f"{sheet}_albedo.ktx2", [np.asarray(im)], ALBEDO
        yield f"{sheet}_orm.ktx2", [rgba(f"{sheet}_orm.webp")], ORM
    for wp in sorted(TEX.glob("hero_*_albedo.webp")):  # 1024x1024 hero entity PBR maps (glTF flipY=false parity)
        stem = wp.stem.removesuffix("_albedo")
        yield f"{stem}_albedo.ktx2", [rgba(f"{stem}_albedo.webp")], ALBEDO
        if (TEX / f"{stem}_orm.webp").exists():
            yield f"{stem}_orm.ktx2", [rgba(f"{stem}_orm.webp")], ORM
    for name in WORLD_TEX:  # 1024x1024 world & roof PBR triplets (flipY: bottom row first to match WebP flipY=true)
        yield f"{name}_albedo.ktx2", [rgba(f"{name}_albedo.webp")[::-1]], ALBEDO
        yield f"{name}_normal.ktx2", [rgba(f"{name}_normal.webp")[::-1]], NORMAL
        yield f"{name}_orm.ktx2", [rgba(f"{name}_orm.webp")[::-1]], ORM
    for name in ("street_asphalt", "street_wear"):  # tools/street_textures.py (bottom row first)
        yield f"{name}.ktx2", [rgba(f"{name}.webp")[::-1]], {**(LINEAR if name == "street_wear" else ALBEDO), "qualityLevel": 150}
    import lm_textures as LT
    u8 = lambda a: np.dstack([np.round(a * 255).astype(np.uint8), np.full(a.shape[:2], 255, np.uint8)])  # noqa: E731
    alb, nrm = LT.atlas()
    yield "lm_detail_albedo.ktx2", [u8(alb)[::-1]], ALBEDO  # (flipY: bottom row first)
    yield "lm_detail_normal.ktx2", [u8(nrm)[::-1]], {**NORMAL, "qualityLevel": 180}  # (B = roughness: linear)
    for stem, opts in CHAR_TEX:  # chars/tex/*.webp (flipY: bottom row first to match TextureLoader)
        wp = CHARS_TEX / f"{stem}.webp"
        if wp.exists():
            yield f"chars/tex/{stem}.ktx2", [np.asarray(Image.open(wp).convert("RGBA"))[::-1]], opts


def _out_path(out: str) -> Path:
    return (GAME / out) if out.startswith("chars/") else (TEX / out)


def _sync_chars_lod():
    lod_path = CHARS_TEX / "lod.json"
    if not lod_path.exists():
        return
    lod = json.loads(lod_path.read_text())
    files = {}
    for stem, _ in CHAR_TEX:
        kp = CHARS_TEX / f"{stem}.ktx2"
        if kp.exists():
            with Image.open(CHARS_TEX / f"{stem}.webp") as im:
                w, h = im.size
            files[stem] = {"file": f"{stem}.ktx2", "size": [w, h], "bytes": kp.stat().st_size}
    if files:
        lod["ktx2"] = {"format": "ktx2 (Basis ETC1S + mipmaps; bottom row first for flipY=false)",
                       "files": files, "bytes": sum(v["bytes"] for v in files.values())}
        lod_path.write_text(json.dumps(lod, indent=1) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--encoder", required=True)
    ap.add_argument("only", nargs="*", help="output name prefixes to remake (default: all), e.g. lm_detail or chars")
    a = ap.parse_args()
    tmp, todo = Path(tempfile.mkdtemp()), []
    did_chars = False
    for i, (out, layers, opts) in enumerate(jobs(tmp)):
        if a.only and not any(out.startswith(o) for o in a.only):
            continue
        if out.startswith("chars/"):
            did_chars = True
        raws = []
        for j, im in enumerate(layers):
            (tmp / f"{i}_{j}.rgba").write_bytes(np.ascontiguousarray(im).tobytes())
            raws.append(str(tmp / f"{i}_{j}.rgba"))
        todo.append({"out": str(_out_path(out)), "raws": raws, "w": layers[0].shape[1], "h": layers[0].shape[0], "opts": opts})
    (tmp / "jobs.json").write_text(json.dumps(todo))
    subprocess.run(["node", "--input-type=module", "-e", ENCODE_JS, os.path.abspath(a.encoder), str(tmp / "jobs.json")],
                   check=True, stdout=subprocess.DEVNULL)  # (the WASM build prints its encode log)
    if did_chars:
        _sync_chars_lod()
    for j in todo:
        print(f"{Path(j['out']).relative_to(ROOT)}\t{Path(j['out']).stat().st_size}")


if __name__ == "__main__":
    main()
