"""CC0 photo-scanned PBR ground materials for the role-play's country ground (ground.js), as two layer strips per size.

  uv run --with pillow --with numpy python tools/ground_textures.py [--fetch]

Reads web/data/game/ground.json "layers" (each: key, source {site: polyhaven|ambientcg, id}, tint). --fetch downloads
the 1k maps (albedo, OpenGL normal, roughness) into data/raw/big/ground_tex/<id>/ (gitignored). Writes, per size in
ground.json "sizes" (desk 512, phone 256):
  web/assets/game/tex/ground/albedo_<N>_{a,b}.webp   N x (N * 4) each (layers 0-3, 4-7): sRGB albedo (× the layer's tint), alpha = roughness
  web/assets/game/tex/ground/normal_<N>_{a,b}.webp   the same: tangent normal, OpenGL (+Y up in the image)
and each layer's mean linear albedo back into ground.json ("mean": the far colour, so the near texture and the far
paint agree). Layers are stacked top to bottom in ground.json order (a WebGL2 texture array: texImage3D slices an
image vertically). Every source is CC0 (Poly Haven, ambientCG); THIRD_PARTY_NOTICES.md lists them.
"""
import argparse, io, json, sys, urllib.request, zipfile
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web/data/game/ground.json"
RAW = ROOT / "data/raw/big/ground_tex"
OUT = ROOT / "web/assets/game/tex/ground"
UA = {"User-Agent": "vnciv-tex/1.0"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        return r.read()


def fetch(src):
    d = RAW / src["id"]
    d.mkdir(parents=True, exist_ok=True)
    if all((d / f"{k}.jpg").exists() for k in ("albedo", "normal", "rough")):
        return d
    if src["site"] == "polyhaven":
        files = json.loads(get(f"https://api.polyhaven.com/files/{src['id']}"))
        for k, ph in (("albedo", "Diffuse"), ("normal", "nor_gl"), ("rough", "Rough")):
            (d / f"{k}.jpg").write_bytes(get(files[ph]["1k"]["jpg"]["url"]))
    else:  # ambientCG: one zip of the 1K-JPG maps
        z = zipfile.ZipFile(io.BytesIO(get(f"https://ambientcg.com/get?file={src['id']}_1K-JPG.zip")))
        for k, suf in (("albedo", "_Color.jpg"), ("normal", "_NormalGL.jpg"), ("rough", "_Roughness.jpg")):
            (d / f"{k}.jpg").write_bytes(z.read(next(n for n in z.namelist() if n.endswith(suf))))
    return d


def srgb_to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fetch", action="store_true")
    a = ap.parse_args()
    doc = json.loads(DATA.read_text())
    OUT.mkdir(parents=True, exist_ok=True)
    srcs = []
    for L in doc["layers"]:
        d = fetch(L["source"]) if a.fetch else RAW / L["source"]["id"]
        if not (d / "albedo.jpg").exists():
            sys.exit(f"missing {d}: run with --fetch")
        srcs.append(d)
    for tier, N in doc["sizes"].items():
        alb, nor = [], []
        for L, d in zip(doc["layers"], srcs):
            rgb = np.asarray(Image.open(d / "albedo.jpg").convert("RGB").resize((N, N), Image.LANCZOS), dtype=np.float32) / 255
            lin = srgb_to_lin(rgb) * np.array(L.get("tint", [1, 1, 1]), dtype=np.float32)
            rgb = np.clip(np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.clip(lin, 0, None) ** (1 / 2.4) - 0.055), 0, 1)
            rough = np.asarray(Image.open(d / "rough.jpg").convert("L").resize((N, N), Image.LANCZOS), dtype=np.float32) / 255
            alb.append(np.dstack([rgb, np.clip(rough, 0.5, 1)]))
            nor.append(np.asarray(Image.open(d / "normal.jpg").convert("RGB").resize((N, N), Image.LANCZOS), dtype=np.float32) / 255)
            if tier == "desk":
                L["mean"] = [round(float(v), 4) for v in srgb_to_lin(alb[-1][..., :3]).reshape(-1, 3).mean(0)]
                L["rough"] = round(float(rough.mean()), 3)
        A = Image.fromarray((np.vstack(alb) * 255 + 0.5).astype(np.uint8), "RGBA")
        Nm = Image.fromarray((np.vstack(nor) * 255 + 0.5).astype(np.uint8), "RGB")
        for half, sl in (("a", slice(0, N * 4)), ("b", slice(N * 4, None))):  # (two files of 4 layers: each under the payload test's 450 KiB lazy-file cap)
            A.crop((0, sl.start, N, sl.stop or N * len(alb))).save(OUT / f"albedo_{N}_{half}.webp", quality=45, alpha_quality=15, method=6)
            Nm.crop((0, sl.start, N, sl.stop or N * len(nor))).save(OUT / f"normal_{N}_{half}.webp", quality=30, method=6)
        print(tier, N, [(OUT / f"{k}_{N}_{h}.webp").stat().st_size for k in ("albedo", "normal") for h in "ab"])
    DATA.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
