"""The measured streets' own surfaces (web/js/ext/game/measured/surfaces.js), from CC0 1.0 photo scans of Poly Haven
(THIRD_PARTY_NOTICES.md): detail maps that keep the scan's real contrast, multiplied by the colours of the street's file.
With --matter only the walls' material classes (street_m_*: 512 px, colour variation, relief and roughness).

    uv run --with numpy --with pillow python tools/street_textures.py [--fetch]     # → web/assets/game/tex/street_*.webp
    (then tools/ktx2_twins.py --encoder … street_ for the KTX2 twins; --fetch downloads into data/raw/big/ground_tex/<id>/)

Linear brightness, mean MEAN: the material's colour is 1 / MEAN, so a surface keeps the colour measured for it."""
import io
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
RAW, OUT, MEAN = ROOT / "data/raw/big/ground_tex", ROOT / "web/assets/game/tex", 0.5
# name: scan, contrast, the darkest and the brightest share of the mean (asphalt_02's three long cracks would show as a
# pattern every 3 m: other parts of the picture are laid over them, and the street draws its own)
MAPS = {"street_asphalt": ("asphalt_02", 1.15, 0.62, 1.9)}
WEAR = "aerial_asphalt_01"  # 30 m of tyre marks, stains and cracks: how much darker than the road around


# the walls' material classes (web/js/ext/game/measured/matter.js, the same order): name: scan, spread of its light and
# contrast of its colour, softening of its large blotches (they would show as a pattern; the shader adds its own over many
# metres), spread of its relief (a street is seen from 10–40 m, where a scan's true relief is gone)
MATTER = {"render": ("white_plaster_rough_01", 0.05, 0.5, 0.75, 0.07), "old": ("yellow_plaster", 0.09, 1.0, 0.3, 0.08), "peel": ("peeling_painted_wall", 0.1, 0.3, 0, 0.1), "concrete": ("concrete_wall_006", 0.075, 0.7, 0.4, 0.09),
          "ceramic": ("long_white_tiles", 0.09, 0.8, 0.5, 0.09), "granite": ("granite_tile", 0.075, 0.7, 0.5, 0.06), "brick": ("red_brick", 0.09, 0.8, 0.4, 0.11), "washed": ("granular_concrete", 0.12, 1.0, 0.7, 0.1),
          "corrugated": ("box_profile_metal_sheet", 0.05, 0.5, 0.3, 0.16), "shutter": ("painted_metal_shutter", 0.075, 0.7, 0.5, 0.17), "sheet": ("blue_metal_plate", 0.045, 0.3, 0.6, 0.03), "wood": ("wood_table_001", 0.1, 0.7, 0.4, 0.04), "canvas": ("cotton_jersey", 0.05, 0.3, 0.6, 0.1)}


def fetch(name, kind="Diffuse", file="albedo"):
    f = RAW / name / f"{file}.jpg"
    if not f.exists() or "--fetch" in sys.argv:
        get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "tex/1.0"}), timeout=120).read()  # noqa: E731
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(get(json.loads(get(f"https://api.polyhaven.com/files/{name}"))[kind]["1k"]["jpg"]["url"]))
    return Image.open(io.BytesIO(f.read_bytes())).convert("RGB")


def linear(im):
    v = np.asarray(im, np.float64) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def seen(v):
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * np.maximum(v, 1e-9) ** (1 / 2.4) - 0.055)


def scan(name):
    return (linear(fetch(name).resize((1024, 1024), Image.LANCZOS)) * [0.2126, 0.7152, 0.0722]).sum(-1)


def soft(a, s):
    """a blurred over s texels, across the edges as the picture repeats."""
    f = np.fft.fftfreq(len(a)) * 2 * np.pi * s
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-(f[:, None] ** 2 + f[None] ** 2) / 2)))


def save(name, v, q):  # (each under the 200 kB that git holds)
    Image.fromarray(np.round(np.clip(v, 0, 1) * 255).astype(np.uint8)).convert("RGB").save(OUT / f"{name}.webp", quality=q, method=6)
    print(name, (OUT / f"{name}.webp").stat().st_size, "spread", round(float(np.std(v)), 3))


for name, (src, k, lo, hi) in MAPS.items() if "--matter" not in sys.argv else ():
    v = scan(src)
    if name == "street_asphalt":
        for dy, dx in ((311, 173), (97, 421), (523, 640)):
            m = soft((soft(v, 2.5) < 0.86 * soft(v, 40)).astype(float), 5) > 0.06  # (a crack: darker than its surroundings, and what lies beside it)
            m = np.clip(soft(m.astype(float), 3), 0, 1)
            v = v * (1 - m) + np.roll(v, (dy, dx), (0, 1)) * m
    v = np.clip(1 + (v / v.mean() - 1) * k, lo, hi)
    v = np.clip(v / v.mean() * MEAN, 0, 1)
    save(name, seen(v), 14)
for name, (src, k, kc, flat, deep) in MATTER.items():  # street_m_<name>_c: how the colour varies, mean MEAN; _n: the relief (x, y) and in blue the roughness, mean 0.5
    P = 512
    v = linear(fetch(src).resize((P, P), Image.LANCZOS))
    g = v @ [0.2126, 0.7152, 0.0722]
    tone = v / np.maximum(g, 1e-4)[..., None]
    tone = 1 + (tone / tone.mean((0, 1)) - 1) * kc  # (the scan's own colour goes, its patches of another colour stay)
    g = g / (1 + (soft(g, 60) / g.mean() - 1) * flat)
    k *= 2 / max(0.02, float(np.std(g / g.mean())))
    c = np.clip((1 + (g / g.mean() - 1) * k)[..., None] * tone, 0.1, 2)
    save(f"street_m_{name}_c", seen(np.clip(c / c.mean() * MEAN, 0, 1)), 74)
    n = np.asarray(fetch(src, "nor_gl", "normal").resize((P, P), Image.LANCZOS), np.float64) / 255
    r = np.asarray(fetch(src, "Rough", "rough").resize((P, P), Image.LANCZOS), np.float64)[..., 0] / 255
    n[..., :2] -= n[..., :2].mean((0, 1))
    n[..., :2] = np.clip(n[..., :2] * deep / np.std(n[..., :2]) + 0.5, 0, 1)
    n[..., 2] = np.clip(0.5 + (r - r.mean()) * 1.6, 0, 1)
    save(f"street_m_{name}_n", n, 82)
if "--matter" in sys.argv:
    sys.exit()
v = scan(WEAR)
v = np.asarray(Image.fromarray(np.clip(v * 255 / v.max(), 0, 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(21)), np.float64) / 255  # (its joints and cracks go: the street has its own)
save("street_wear", np.clip((1 - v / soft(v, 120)) * 2.2 + 0.04, 0, 1).reshape(512, 2, 512, 2).mean((1, 3)), 40)
