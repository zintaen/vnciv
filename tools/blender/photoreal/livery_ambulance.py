"""Draw the livery of `car_ford_transit_ambulance`: one overlay per sheet view, stamped on the van by project_6view.

  uv run --with pillow --with numpy --with fonttools --with brotli python tools/blender/photoreal/livery_ambulance.py

Layout and wording follow photos of ambulances in Viet Nam on Wikimedia Commons (CC BY-SA 4.0; looked at, not copied):
  File:An_Viet_EcoClinic_ambulance_2017.jpg        red waist band, CẤP + CỨU on the bonnet, red bar with chrome siren
  File:Vietnam_ambulance.jpg                       red cross on the nose, red twin light bar
  File:Quang_Ngai_2013-11-16_41.jpg                Ford Transit: cross on the high-roof brow and the front doors
  File:Samaritan_minivan_on_Vũ_Phạm_Hàm_Street_15-02-2026.jpg   mirrored lettering on the bonnet, crosses on the side
"""
from __future__ import annotations

import io
from pathlib import Path

import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[3]
VIEWS = ROOT / "data/interim/photoreal_3d/inputs/car_ford_transit_ambulance"
OUT = Path(__file__).resolve().parent / "livery"
S = 3  # overlay pixels per sheet pixel
RED = (200, 28, 32, 255)
FILM = (222, 229, 231, 255)


def font(px: float) -> ImageFont.FreeTypeFont:
    f = TTFont(ROOT / "web/fonts/be-vietnam-pro-600.woff2")
    f.flavor = None
    buf = io.BytesIO()
    f.save(buf)
    buf.seek(0)
    return ImageFont.truetype(buf, int(px * S))


def word(text: str, cap: float, width: float | None = None) -> Image.Image:
    """Red lettering, `cap` sheet pixels high without its accents, squeezed or stretched to `width`."""
    f = font(cap / 0.70)
    x0, y0, x1, y1 = f.getbbox(text, stroke_width=S // 2)
    im = Image.new("RGBA", (x1 - x0, y1 - y0), RED[:3] + (0,))
    ImageDraw.Draw(im).text((-x0, -y0), text, font=f, fill=RED, stroke_width=S // 2, stroke_fill=RED)
    return im.resize((int(width * S), im.height), Image.LANCZOS) if width else im


def cross(im: Image.Image, cx: float, cy: float, size: float) -> None:
    d, a, t = ImageDraw.Draw(im), size * S / 2, size * S / 6
    cx, cy = cx * S, cy * S
    d.rectangle((cx - a, cy - t, cx + a, cy + t), fill=RED)
    d.rectangle((cx - t, cy - a, cx + t, cy + a), fill=RED)


def put(im: Image.Image, w: Image.Image, cx: float, base: float) -> None:
    """Centre a word at cx with its foot at `base` (sheet pixels)."""
    im.alpha_composite(w, (int(cx * S - w.width / 2), int(base * S - w.height)))


def film(im: Image.Image, src: Image.Image, box: tuple[int, int, int, int], slits: tuple[int, ...]) -> None:
    """Frosted film over the dark panes inside `box`, a black rim left around each pane."""
    lum = np.asarray(src.convert("L"), dtype=np.uint8)
    m = np.zeros(lum.shape, dtype=np.uint8)
    x0, y0, x1, y1 = box
    m[y0:y1, x0:x1] = (lum[y0:y1, x0:x1] < 175) * 255
    mask = Image.fromarray(m).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(17))
    for x in slits:
        ImageDraw.Draw(mask).rectangle((x - 1, 0, x + 1, mask.height), fill=0)
    mask = mask.resize(im.size, Image.LANCZOS).filter(ImageFilter.GaussianBlur(S))
    mask = mask.point(lambda a: 255 if a > 150 else (0 if a < 105 else int((a - 105) * 255 / 45)))
    im.paste(Image.new("RGBA", im.size, FILM), (0, 0), mask)


def side(name: str) -> Image.Image:
    src = Image.open(VIEWS / f"{name}.png").convert("RGBA")
    src = ImageOps.mirror(src) if name == "right" else src  # work with the nose to the left
    im = Image.new("RGBA", (src.width * S, src.height * S), RED[:3] + (0,))
    film(im, src, (428, 388, 880, 508), (630, 776) if name == "left" else (522, 630, 776))
    flat = Image.new("RGBA", im.size, RED[:3] + (0,))
    d = ImageDraw.Draw(flat)
    d.polygon([(x * S, y * S) for x, y in ((196, 541), (896, 541), (896, 566), (228, 566))], fill=RED)
    d.polygon([(x * S, y * S) for x, y in ((236, 570), (896, 570), (896, 574), (241, 574))], fill=RED)
    im.alpha_composite(flat)
    im = ImageOps.mirror(im) if name == "right" else im
    c, t, n = (188, 337, 532) if name == "right" else (464, 612, 806)  # both sides read cross, CẤP CỨU, 115
    cross(im, c, 448, 50)
    put(im, word("CẤP CỨU", 38, 212), t, 468)
    put(im, word("115", 44, 92), n, 470)
    return im


def rear() -> Image.Image:
    src = Image.open(VIEWS / "rear.png").convert("RGBA")
    im = Image.new("RGBA", (src.width * S, src.height * S), RED[:3] + (0,))
    film(im, src, (252, 246, 772, 516), (512,))
    ImageDraw.Draw(im).rectangle((243 * S, 604 * S, 783 * S, 642 * S), fill=RED)
    put(im, word("CẤP", 52), 382, 214)
    put(im, word("CỨU", 52), 642, 214)
    cross(im, 385, 382, 110)
    put(im, word("115", 82), 640, 422)
    return im


def front() -> Image.Image:
    im = Image.new("RGBA", (1024 * S, 1024 * S), RED[:3] + (0,))
    ImageDraw.Draw(im).rectangle((686 * S, 76 * S, 712 * S, 152 * S), fill=(236, 236, 230, 255))  # the aerial's stub
    cross(im, 512, 190, 74)
    half = word("CẤP", 27, 118), word("CỨU", 27, 118)
    sign = Image.new("RGBA", (360 * S, 60 * S), RED[:3] + (0,))
    put(sign, half[0], 92, 58)
    put(sign, half[1], 268, 58)
    cross(sign, 180, 42, 32)
    sign = ImageOps.mirror(sign)  # reads the right way round in the mirror of the car ahead
    im.alpha_composite(sign, (int(512 * S - sign.width / 2), 499 * S))
    return im


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for name, im in (("left", side("left")), ("right", side("right")), ("rear", rear()), ("front", front())):
        im.crop([v * S for v in Image.open(VIEWS / f"{name}.png").getbbox()]).save(OUT / f"ambulance_{name}.png", optimize=True)
        print(name, (OUT / f"ambulance_{name}.png").stat().st_size)
