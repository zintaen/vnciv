"""Botanical 2048x2048 PBR foliage atlas + 4x 1024x1024 seamless PBR bark textures (original procedural art, seeded).

  uv run --with numpy --with pillow python tools/foliage_tex.py [--png DIR] [--only foliage|bark]

Writes in web/assets/game/tex/:
  * foliage-{1024,2048}.webp, foliage-{1024,2048}_normal.webp, foliage-{1024,2048}_orm.webp + foliage.json
  * bark_{smooth,fissured,palm,bamboo}_{albedo,normal,orm}.webp (1024x1024 seamless periodic PBR triplets)

Both foliage and bark albedos are near-neutral value/grain textures meant to multiply the GLB vertex colour (which
supplies species hue + baked AO) cleanly without crushing colour. Tangent normals follow +Y up (glTF OpenGL convention);
ORM encodes R=AO, G=Roughness, B=Metalness. Transparent leaf texels are bleed-filled so mipmaps never show dark halos.
"""
import argparse
import json
import math
import zlib
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools/blender"))
from foliage_atlas import CELLS, SIZE  # noqa: E402

OUT = ROOT / "web/assets/game/tex"
SS = 2  # supersampling (4096x4096 canvas -> downsampled to 2048 & 1024)
SCALE = SIZE / 1024.0
GREENISH, NEUTRAL, WARM = (0.94, 1.0, 0.87), (1.0, 1.0, 1.0), (1.0, 0.96, 0.86)

# Per-cell ORM defaults: (ao_base, roughness, metalness)
CELL_ORM = {
    "white": (1.0, 0.80, 0.0),
    "frond": (0.90, 0.36, 0.0),
    "banana": (0.92, 0.38, 0.0),
    "bamboo": (0.92, 0.36, 0.0),
    "pine": (0.86, 0.56, 0.0),
    "broad_large": (0.88, 0.46, 0.0),
    "broad_glossy": (0.92, 0.32, 0.0),
    "broad_small": (0.88, 0.50, 0.0),
    "feathery": (0.88, 0.52, 0.0),
    "rice": (0.90, 0.62, 0.0),
    "rice_ripe": (0.88, 0.68, 0.0),
    "grass": (0.88, 0.66, 0.0),
    "reed": (0.88, 0.68, 0.0),
    "stubble": (0.86, 0.78, 0.0),
    "weed": (0.88, 0.58, 0.0),
}


def col(lum, cast=GREENISH, a=255):
    return tuple(int(max(0, min(255, round(255 * lum * c)))) for c in cast) + (a,)


def _hcol(h):
    v = int(max(0, min(255, round(h * 255))))
    return (v, v, v, 255)


class Cell:
    """Drawing in one cell on paired albedo + height + AO canvases."""

    def __init__(self, draw, hdraw, adraw, name, rnd):
        x, y, w, h = CELLS[name]
        self.name = name
        self.d, self.hd, self.ad, self.r = draw, hdraw, adraw, rnd
        self.x, self.y, self.w, self.h = x * SS, y * SS, w * SS, h * SS
        self._layer = 0

    def P(self, s, t):
        return (self.x + s * self.w, self.y + t * self.h)

    def leaf(self, s, t, ang, L, W, shape="ovate", bend=0.0, lum=0.85, cast=GREENISH, rib=True, serrate=False, veins=False):
        k = self.h / self.w
        dx, dy = math.sin(ang), -math.cos(ang)
        px, py = -dy, dx
        n = 18 if (serrate or veins) else 12
        left, right, mid = [], [], []
        for i in range(n + 1):
            u = i / n
            if shape == "ovate":
                w = math.sin(math.pi * min(1, u * 1.15)) ** 0.8 * (1 - 0.3 * u)
            elif shape == "obovate":
                w = math.sin(math.pi * u) ** 0.7 * (0.55 + 0.6 * u) if u < 0.97 else 0.2
            elif shape == "lance":
                w = math.sin(math.pi * u ** 0.7) ** 0.9
            elif shape == "blade":
                w = (1 - u) ** 0.8 * min(1, u * 8)
            else:
                w = 0.25 * (1 - u)
            if serrate and 0.12 < u < 0.94:
                tooth = 1.0 + 0.13 * ((i % 2) * 2 - 1)
                w *= tooth
            c = bend * L * u * u
            cx, cy = s + (dx * L * u + px * c) * k, t + dy * L * u + py * c
            mid.append((cx, cy))
            left.append((cx + px * W * w * k, cy + py * W * w))
            right.append((cx - px * W * w * k, cy - py * W * w))
        lo, hi = lum * (0.85 + 0.07 * self.r.random()), lum * (1.01 + 0.06 * self.r.random())
        hi_cast = (min(1.0, cast[0] * 1.05), cast[1], max(0.74, cast[2] * 0.91))
        lo_cast = (max(0.76, cast[0] * 0.91), min(1.0, cast[1] * 0.96), max(0.72, cast[2] * 0.95))
        p_left = [self.P(*p) for p in left + mid[::-1]]
        p_right = [self.P(*p) for p in right + mid[::-1]]
        self.d.polygon(p_left, fill=col(hi, hi_cast))
        self.d.polygon(p_right, fill=col(lo, lo_cast))

        # Height & self-AO: overlapping leaves rise smoothly from shadow to sunlit ridge
        self._layer += 1
        base_h = 0.34 + 0.26 * ((self._layer % 5) / 4.0)
        self.hd.polygon(p_left, fill=_hcol(base_h + 0.11))
        self.hd.polygon(p_right, fill=_hcol(base_h + 0.04))
        ao_v = int(max(162, min(255, round((0.75 + 0.25 * (0.5 + 0.5 * ((self._layer % 3) / 2.0))) * 255))))
        self.ad.polygon(p_left + p_right, fill=(ao_v, ao_v, ao_v, 255))

        rib_w = max(1, int(W * self.h * 0.11))
        if veins and W * self.h > 8:
            # Herringbone lateral veins on both blade halves (subtle albedo highlight + crisp tangent bump)
            vw = max(1, int(rib_w * 0.65))
            for j in range(2, n - 1, 2):
                mx0, my0 = mid[j]
                lx1, ly1 = left[min(n, j + 1)]
                rx1, ry1 = right[min(n, j + 1)]
                lmx, lmy = mx0 + (lx1 - mx0) * 0.82, my0 + (ly1 - my0) * 0.82
                rmx, rmy = mx0 + (rx1 - mx0) * 0.82, my0 + (ry1 - my0) * 0.82
                self.d.line([self.P(mx0, my0), self.P(lmx, lmy)], fill=col(min(1.0, hi * 1.07), hi_cast), width=vw)
                self.d.line([self.P(mx0, my0), self.P(rmx, rmy)], fill=col(min(1.0, lo * 1.07), lo_cast), width=vw)
                self.hd.line([self.P(mx0, my0), self.P(lmx, lmy)], fill=_hcol(min(1.0, base_h + 0.22)), width=vw)
                self.hd.line([self.P(mx0, my0), self.P(rmx, rmy)], fill=_hcol(min(1.0, base_h + 0.18)), width=vw)

        if rib and W * self.h > 3:
            pm = [self.P(*p) for p in mid]
            self.d.line(pm, fill=col(min(1.0, lum * 1.14), cast), width=rib_w)
            self.hd.line(pm, fill=_hcol(min(1.0, base_h + 0.34)), width=max(1, rib_w + 1))
        return mid[-1]

    def stem(self, pts, width, lum=0.45, cast=GREENISH):
        pw = [self.P(*p) for p in pts]
        w_px = max(1, int(width * SCALE * SS))
        self.d.line(pw, fill=col(lum, cast), width=w_px, joint="curve")
        self.hd.line(pw, fill=_hcol(0.84), width=max(1, w_px))
        self.ad.line(pw, fill=(210, 210, 210, 255), width=max(1, w_px))

    def dot(self, s, t, rx, ry, lum, cast):
        x, y = self.P(s, t)
        rx_s, ry_s = rx * SCALE * SS, ry * SCALE * SS
        box = [x - rx_s, y - ry_s, x + rx_s, y + ry_s]
        self.d.ellipse(box, fill=col(lum, cast))
        self.hd.ellipse(box, fill=_hcol(0.92))
        self.ad.ellipse(box, fill=(245, 245, 245, 255))


def frond(c):
    k = c.w / c.h
    c.stem([(0, 0.5), (1, 0.5)], 3.2, 0.58)
    for side in (-1, 1):
        for i in range(132):
            s = 0.02 + 0.96 * i / 132
            L = 0.49 * math.sin(math.pi * min(1, (s + 0.12) / 1.05)) ** 0.6 + 0.03
            ang = math.pi / 2 + side * (0.75 + 0.25 * c.r.random())
            c.leaf(s, 0.5, ang, L, 0.020, "lance", bend=-side * 0.06, lum=0.80 + 0.13 * c.r.random(), rib=True)


def banana(c):
    k = c.w / c.h
    rnd = c.r
    for side in (-1, 1):
        s = 0.02
        while s < 0.97:
            wdt = 0.008 + 0.015 * rnd.random()
            env = math.sin(math.pi * min(1, s * 1.05)) ** 0.5
            L = 0.46 * env
            if rnd.random() < 0.93:
                lum = 0.84 + 0.07 * rnd.random()
                pts = [(s, 0.5), (s + wdt, 0.5), (s + wdt + 0.04 * L, 0.5 + side * L), (s + 0.04 * L, 0.5 + side * L * 0.97)]
                p_px = [c.P(*p) for p in pts]
                c.d.polygon(p_px, fill=col(lum if side < 0 else lum * 0.90))
                c.hd.polygon(p_px, fill=_hcol(0.45 if side < 0 else 0.40))
                c.ad.polygon(p_px, fill=(240, 240, 240, 255))
                rib_l = [c.P(s + wdt * 0.5, 0.5), c.P(s + wdt * 0.5 + 0.04 * L, 0.5 + side * L)]
                c.d.line(rib_l, fill=col(lum * 1.08), width=max(1, int(SCALE * SS)))
                c.hd.line(rib_l, fill=_hcol(0.62), width=max(1, int(SCALE * SS)))
            s += wdt
    c.stem([(0, 0.5), (1, 0.5)], 5.5 * k / 2, 0.95)


def cluster(c, kind):
    rnd = c.r
    tips = []
    for b in range(5 if kind != "broad_large" else 4):
        a = -0.75 + 1.5 * (b + 0.2 + rnd.random() * 0.6) / (5 if kind != "broad_large" else 4)
        L = (0.6 if kind == "broad_large" else 0.75) + 0.15 * rnd.random()
        pts = [(0.5 + math.sin(a) * L * f * 0.6 + 0.04 * math.sin(f * 5 + b), 1 - math.cos(a * 0.7) * L * f) for f in (0, 0.33, 0.66, 1)]
        c.stem(pts, 3 if kind == "broad_large" else 2, 0.4)
        tips.append(pts)
    for pts in tips:
        for j in range(1, len(pts)):
            (x0, y0), (x1, y1) = pts[j - 1], pts[j]
            ang0 = math.atan2(x1 - x0, -(y1 - y0))
            if kind == "broad_large":
                n = 6 if j == len(pts) - 1 else 2
                for i in range(n):
                    a = ang0 + (i - (n - 1) / 2) * (2.2 / n) + rnd.uniform(-0.15, 0.15)
                    c.leaf(x1, y1, a, rnd.uniform(0.18, 0.26), rnd.uniform(0.07, 0.09), "obovate",
                           rnd.uniform(-0.2, 0.2), rnd.uniform(0.74, 0.92), serrate=True, veins=True)
            elif kind == "broad_glossy":
                for f in (0.3, 0.65, 1.0):
                    x, y = x0 + (x1 - x0) * f, y0 + (y1 - y0) * f
                    for sd in (-1, 1):
                        c.leaf(x, y, ang0 + sd * rnd.uniform(0.6, 1.1), rnd.uniform(0.12, 0.17), rnd.uniform(0.045, 0.06),
                               "ovate", sd * 0.15, rnd.uniform(0.78, 0.98), serrate=True, veins=True)
            elif kind == "broad_small":
                for f in (0.2, 0.4, 0.6, 0.8, 1.0):
                    x, y = x0 + (x1 - x0) * f, y0 + (y1 - y0) * f
                    for sd in (-1, 1):
                        c.leaf(x, y, ang0 + sd * rnd.uniform(0.5, 1.2), rnd.uniform(0.06, 0.1), rnd.uniform(0.022, 0.032),
                               "ovate", 0, rnd.uniform(0.72, 0.95), serrate=True)
            else:
                for f in (0.25, 0.5, 0.75, 1.0):
                    x, y = x0 + (x1 - x0) * f, y0 + (y1 - y0) * f
                    for sd in (-1, 1):
                        a = ang0 + sd * rnd.uniform(0.7, 1.2)
                        L = rnd.uniform(0.14, 0.2)
                        dx, dy = math.sin(a), -math.cos(a)
                        c.stem([(x, y), (x + dx * L, y + dy * L)], 1, 0.6)
                        for q in range(11):
                            u = (q + 0.5) / 11
                            for sd2 in (-1, 1):
                                c.leaf(x + dx * L * u, y + dy * L * u, a + sd2 * 1.1, 0.028, 0.0085, "ovate", 0,
                                       rnd.uniform(0.8, 0.98), rib=False)


def needles(c):
    rnd = c.r
    for b in range(4):
        a = -0.8 + 1.6 * (b + rnd.random() * 0.5) / 4
        x1, y1 = 0.5 + math.sin(a) * 0.45, 1 - math.cos(a) * 0.8
        c.stem([(0.5, 1), (x1, y1)], 3, 0.35, WARM)
        for i in range(16):
            f = 0.25 + 0.75 * i / 15
            x, y = 0.5 + (x1 - 0.5) * f, 1 + (y1 - 1) * f
            for q in range(7):
                ang = a + rnd.uniform(-1.3, 1.3)
                c.leaf(x, y, ang, rnd.uniform(0.12, 0.2), 0.015, "needle", rnd.uniform(-0.1, 0.1),
                       rnd.uniform(0.7, 0.95), rib=False)


def bamboo(c):
    rnd = c.r
    for b in range(3):
        a = -0.7 + 0.7 * b + rnd.uniform(-0.2, 0.2)
        x1, y1 = 0.5 + math.sin(a) * 0.4, 1 - math.cos(a) * 0.85
        c.stem([(0.5, 1), (x1, y1)], 2, 0.6, WARM)
        for i in range(7):
            f = 0.28 + 0.72 * i / 6
            x, y = 0.5 + (x1 - 0.5) * f, 1 + (y1 - 1) * f
            for q in range(3):
                ang = a + rnd.uniform(-1.6, 1.6) + (math.pi * 0.6 if rnd.random() < 0.4 else 0)
                c.leaf(x, y, ang, rnd.uniform(0.16, 0.24), rnd.uniform(0.022, 0.03), "lance",
                       rnd.uniform(-0.25, 0.25), rnd.uniform(0.76, 0.96), veins=True)


def blades(c, n, tall=(0.75, 0.98), width=(0.012, 0.02), spread=0.5, droop=0.25, cast=GREENISH, lum=(0.72, 0.95)):
    rnd = c.r
    tips = []
    for i in range(n):
        a = rnd.uniform(-spread, spread)
        L = rnd.uniform(*tall)
        b = (droop if a > 0 else -droop) * rnd.uniform(0.3, 1.0)
        tips.append(c.leaf(0.5 + rnd.uniform(-0.03, 0.03), 1.0, a, L, rnd.uniform(*width), "blade", b, rnd.uniform(*lum), cast))
    return tips


def rice_ripe(c):
    blades(c, 18, (0.5, 0.75), cast=WARM, lum=(0.7, 0.9))
    rnd = c.r
    for i in range(8):
        a = rnd.uniform(-0.35, 0.35)
        sd = 1 if a >= 0 else -1
        pts = []
        for q in range(12):
            u = q / 11
            pts.append((0.5 + a * 0.6 * u + sd * 0.28 * max(0, u - 0.4) ** 1.2,
                        1 - 0.85 * math.sin(math.pi * 0.5 * min(1, u * 1.35)) + 0.35 * max(0, u - 0.55) ** 1.5))
        c.stem(pts, 1.5, 0.75, WARM)
        for p in pts[5:]:
            for q in range(3):
                c.dot(p[0] + rnd.uniform(-0.02, 0.02), p[1] + rnd.uniform(-0.01, 0.02), 2.2, 3.2,
                      rnd.uniform(0.92, 1.05), (1.0, 0.93, 0.72))


def reed(c):
    blades(c, 16, (0.6, 0.85), (0.008, 0.014), 0.3, 0.2)
    rnd = c.r
    for i in range(4):
        x, y = 0.5 + rnd.uniform(-0.12, 0.12), rnd.uniform(0.0, 0.12)
        c.stem([(0.5, 1), (x, y + 0.12)], 1.5, 0.6, WARM)
        for q in range(32):
            c.leaf(x, y + 0.12, rnd.uniform(-0.6, 0.6) + (0.2 if x > 0.5 else -0.2), rnd.uniform(0.06, 0.14),
                   0.006, "needle", 0.2, rnd.uniform(0.85, 1.0), WARM, rib=False)


def stubble(c):
    rnd = c.r
    for i in range(28):
        x = 0.1 + 0.8 * rnd.random()
        a = rnd.uniform(-0.25, 0.25)
        c.leaf(x, 1.0, a, rnd.uniform(0.5, 0.9), 0.012, "blade" if rnd.random() < 0.3 else "lance", 0,
               rnd.uniform(0.75, 1.0), WARM, rib=False)


def weed(c):
    rnd = c.r
    for i in range(18):
        a = rnd.uniform(-1.4, 1.4)
        c.leaf(0.5 + rnd.uniform(-0.05, 0.05), 1.0, a, rnd.uniform(0.6, 0.95), rnd.uniform(0.18, 0.28),
               "ovate", rnd.uniform(-0.2, 0.2), rnd.uniform(0.75, 0.95), serrate=True)


def paint(seed=20261130):
    n = SIZE * SS
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    h_img = Image.new("RGBA", (n, n), (0, 0, 0, 255))
    a_img = Image.new("RGBA", (n, n), (235, 235, 235, 255))
    d, hd, ad = ImageDraw.Draw(img), ImageDraw.Draw(h_img), ImageDraw.Draw(a_img)
    x, y, w, h = CELLS["white"]
    d.rectangle([x * SS, y * SS, (x + w) * SS - 1, (y + h) * SS - 1], fill=(255, 255, 255, 255))
    hd.rectangle([x * SS, y * SS, (x + w) * SS - 1, (y + h) * SS - 1], fill=(128, 128, 128, 255))
    ad.rectangle([x * SS, y * SS, (x + w) * SS - 1, (y + h) * SS - 1], fill=(255, 255, 255, 255))
    jobs = {
        "frond": frond,
        "banana": banana,
        "bamboo": bamboo,
        "pine": needles,
        "broad_large": lambda c: cluster(c, "broad_large"),
        "broad_glossy": lambda c: cluster(c, "broad_glossy"),
        "broad_small": lambda c: cluster(c, "broad_small"),
        "feathery": lambda c: cluster(c, "feathery"),
        "rice": lambda c: blades(c, 26, (0.7, 0.98), (0.012, 0.018), 0.35, 0.3),
        "rice_ripe": rice_ripe,
        "grass": lambda c: blades(c, 42, (0.45, 0.95), (0.008, 0.014), 0.7, 0.35),
        "reed": reed,
        "stubble": stubble,
        "weed": weed,
    }
    for i, (name, fn) in enumerate(jobs.items()):
        fn(Cell(d, hd, ad, name, random.Random(seed + i)))
    return img, h_img, a_img


def bleed(img):
    """Transparent texels take nearest leaf texels' RGB so mipmaps show zero dark halos."""
    a = np.asarray(img).astype(np.float32) / 255
    rgb, al = a[..., :3].copy(), a[..., 3]
    known = al > 0.02
    for _ in range(28):
        acc, cnt = np.zeros_like(rgb), np.zeros(al.shape, np.float32)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            k = np.roll(known, (dy, dx), (0, 1))
            acc += np.roll(rgb, (dy, dx), (0, 1)) * k[..., None]
            cnt += k
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        known = known | grow
    rgb[~known] = rgb[al > 0.02].mean(0)
    return Image.fromarray(np.dstack([np.clip(rgb * 255 + 0.5, 0, 255), al * 255 + 0.5]).astype(np.uint8), "RGBA")


def height_to_normal(h_arr: np.ndarray, strength: float = 2.6, flat_mask: np.ndarray | None = None) -> np.ndarray:
    """Sobel heightfield -> OpenGL tangent-space normal (+Y up), returned as uint8 HxWx3."""
    h = h_arr.astype(np.float32)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    nx = -dx * strength
    ny = dy * strength  # flipY=false canvas (+y down -> tangent +Y up)
    nz = np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.dstack([nx * inv, ny * inv, nz * inv])
    if flat_mask is not None:
        n[flat_mask] = (0.0, 0.0, 1.0)
    return np.clip((n * 0.5 + 0.5) * 255.0 + 0.5, 0, 255).astype(np.uint8)


def build_foliage_maps(big_a, big_h, big_ao, size):
    alb = bleed(big_a.convert("RGBa").resize((size, size), Image.LANCZOS).convert("RGBA"))
    h_map = np.asarray(big_h.convert("L").resize((size, size), Image.BILINEAR), dtype=np.float32) / 255.0
    ao_map = np.asarray(big_ao.convert("L").resize((size, size), Image.BILINEAR), dtype=np.float32) / 255.0
    rough = np.full((size, size), 0.52, dtype=np.float32)
    ao_mul = np.ones((size, size), dtype=np.float32)
    flat_mask = np.zeros((size, size), dtype=bool)
    sc = size / float(SIZE)
    for name, (x, y, w, h) in CELLS.items():
        x0, y0 = int(round(x * sc)), int(round(y * sc))
        x1, y1 = min(size, int(round((x + w) * sc))), min(size, int(round((y + h) * sc)))
        ao0, r0, _ = CELL_ORM[name]
        ao_mul[y0:y1, x0:x1] = ao0
        rough[y0:y1, x0:x1] = r0
        if name == "white":
            flat_mask[y0:y1, x0:x1] = True

    al = np.asarray(alb)[..., 3] / 255.0
    h_map = np.where(al > 0.02, h_map, 0.45)
    nrm_u8 = height_to_normal(h_map, strength=2.8 if size >= 2048 else 2.2, flat_mask=flat_mask)
    ao_final = np.clip(ao_map * ao_mul - (1.0 - np.clip(h_map * 1.15, 0.0, 1.0)) * 0.14, 0.55, 1.0)
    ao_final[flat_mask] = 1.0
    r_final = np.clip(rough + (0.5 - h_map) * 0.08, 0.25, 0.90)
    r_final[flat_mask] = 0.80
    orm_u8 = np.dstack([
        np.clip(ao_final * 255 + 0.5, 0, 255),
        np.clip(r_final * 255 + 0.5, 0, 255),
        np.zeros((size, size), dtype=np.float32),
    ]).astype(np.uint8)
    return alb, Image.fromarray(nrm_u8, "RGB"), Image.fromarray(orm_u8, "RGB")


# --- 4x 1024x1024 Seamless PBR Bark Triplets -----------------------------------------------------------------------
def _pnoise(n: int, freq: int, rng: np.random.Generator) -> np.ndarray:
    """Periodic 2D value noise interpolated cleanly across [0, n) x [0, n)."""
    g = rng.random((freq, freq), dtype=np.float32)
    y = np.arange(n, dtype=np.float32) * (freq / n)
    x = np.arange(n, dtype=np.float32) * (freq / n)
    iy = np.floor(y).astype(np.int32)
    ix = np.floor(x).astype(np.int32)
    fy = (y - iy)
    fx = (x - ix)
    fy = fy * fy * (3.0 - 2.0 * fy)
    fx = fx * fx * (3.0 - 2.0 * fx)
    iy0, iy1 = iy % freq, (iy + 1) % freq
    ix0, ix1 = ix % freq, (ix + 1) % freq
    g00 = g[iy0[:, None], ix0[None, :]]
    g10 = g[iy0[:, None], ix1[None, :]]
    g01 = g[iy1[:, None], ix0[None, :]]
    g11 = g[iy1[:, None], ix1[None, :]]
    a = g00 + (g10 - g00) * fx[None, :]
    b = g01 + (g11 - g01) * fx[None, :]
    return a + (b - a) * fy[:, None]


def _pfbm(n: int, freqs, weights, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((n, n), dtype=np.float32)
    wsum = 0.0
    for f, w in zip(freqs, weights):
        acc += _pnoise(n, f, rng) * w
        wsum += w
    return acc / max(wsum, 1e-6)


def _aniso_pfbm(n: int, fx: int, fy: int, seed: int) -> np.ndarray:
    """Periodic anisotropic value noise (independent horizontal vs vertical periods)."""
    rng = np.random.default_rng(seed)
    g = rng.random((fy, fx), dtype=np.float32)
    y = np.arange(n, dtype=np.float32) * (fy / n)
    x = np.arange(n, dtype=np.float32) * (fx / n)
    iy, ix = np.floor(y).astype(np.int32), np.floor(x).astype(np.int32)
    ty, tx = y - iy, x - ix
    ty = ty * ty * (3.0 - 2.0 * ty)
    tx = tx * tx * (3.0 - 2.0 * tx)
    g00 = g[iy[:, None] % fy, ix[None, :] % fx]
    g10 = g[iy[:, None] % fy, (ix[None, :] + 1) % fx]
    g01 = g[(iy[:, None] + 1) % fy, ix[None, :] % fx]
    g11 = g[(iy[:, None] + 1) % fy, (ix[None, :] + 1) % fx]
    return (g00 + (g10 - g00) * tx[None, :]) + ((g01 + (g11 - g01) * tx[None, :]) - (g00 + (g10 - g00) * tx[None, :])) * ty[:, None]


def make_bark(kind: str, n: int = 1024):
    """Return (albedo_rgb, normal_rgb, orm_rgb) PIL Images (all near-neutral so GLB vertex colour supplies tree tint)."""
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / float(n)
    fine = _pfbm(n, (32, 64, 128), (0.5, 0.32, 0.18), zlib.crc32(kind.encode()) & 0xFFFF)  # (not hash(): another number in every run)

    if kind == "smooth":
        # Smooth pale tropical trunk (dầu rái, sấu, bằng lăng, phượng vĩ): grey bark that peels in small flakes, a hand to two across, the new
        # bark under them lighter and warmer; dots (lenticels) and hair-fine upright cracks. No rings: those are a palm's or a cherry's.
        macro = _pfbm(n, (3, 7, 15), (0.5, 0.32, 0.18), 4101)
        grain = _aniso_pfbm(n, 64, 10, 4102) * 0.6 + _aniso_pfbm(n, 128, 22, 4103) * 0.4
        gx, gy, rng = 19, 12, np.random.default_rng(4105)  # (the flakes: cells of a periodic grid of scattered points)
        sx, sy, tone, up = (rng.random((gy, gx), dtype=np.float32) for _ in range(4))
        u, v = xx * gx + (_pfbm(n, (9, 20, 44), (0.5, 0.3, 0.2), 4106) - 0.5) * 1.5, yy * gy + (_pfbm(n, (9, 20, 44), (0.5, 0.3, 0.2), 4107) - 0.5) * 1.5
        iu, iv, d1, d2, who = np.floor(u).astype(int), np.floor(v).astype(int), np.full((n, n), 9.0, np.float32), np.full((n, n), 9.0, np.float32), np.zeros((n, n), int)
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                ci, cj = (iu + a) % gx, (iv + b) % gy
                d = np.hypot(iu + a + sx[cj, ci] - u, iv + b + sy[cj, ci] - v)
                d2, who, d1 = np.where(d < d1, d1, np.minimum(d2, d)), np.where(d < d1, cj * gx + ci, who), np.minimum(d1, d)
        edge, fresh = np.clip(1 - (d2 - d1) / 0.10, 0, 1), (up.ravel()[who] > 0.74).astype(np.float32)
        near = fresh * np.clip((d2 - d1) / 0.12, 0, 1)  # (where a flake has gone, softly to its rim)
        crack = np.clip(0.5 - np.abs(_aniso_pfbm(n, 40, 6, 4108) - 0.5) * 16, 0, 1) * np.clip(_pfbm(n, (6, 14), (0.6, 0.4), 4109) * 2.6 - 1.0, 0, 1)
        dots = np.clip((_aniso_pfbm(n, 150, 110, 4110) - 0.80) * 9, 0, 1)
        flat = tone.ravel()[who] - 0.5
        height = np.clip(0.52 + 0.10 * (macro - 0.5) + 0.10 * (grain - 0.5) + 0.08 * (fine - 0.5) - 0.16 * near - 0.10 * edge * (1 - near) - 0.22 * crack + 0.10 * dots, 0.0, 1.0)
        lum = np.clip(0.80 + 0.12 * (macro - 0.5) + 0.10 * (grain - 0.5) + 0.06 * (fine - 0.5) + 0.05 * flat + 0.035 * near - 0.05 * edge * (0.4 + 0.6 * macro) - 0.24 * crack - 0.08 * dots, 0.46, 0.98)
        rgb = np.dstack([lum * (1.01 + 0.008 * near), lum * 0.995, lum * (0.955 - 0.018 * near)])
        ao = np.clip(0.97 - 0.10 * edge - 0.30 * crack, 0.62, 1.0)
        rough = np.clip(0.80 - 0.08 * near + 0.06 * (fine - 0.5), 0.62, 0.92)
        nrm = height_to_normal(height, strength=3.0)

    elif kind == "fissured":
        # Deeply furrowed tropical bark (cây đa/bồ đề, lim, xà cừ): braided longitudinal ridges + craggy crevices
        warp = _pfbm(n, (4, 8, 16), (0.6, 0.25, 0.15), 4201)
        phase = xx * 14.0 + (warp - 0.5) * 2.8
        ridge0 = np.abs(np.sin(phase * math.pi)) ** 0.72
        ridge1 = np.abs(np.sin((xx * 28.0 - (warp - 0.5) * 2.2) * math.pi)) ** 0.85
        vert = _aniso_pfbm(n, 48, 8, 4202) * 0.55 + _aniso_pfbm(n, 96, 20, 4203) * 0.45
        cross_cracks = np.clip(0.5 - np.abs(_aniso_pfbm(n, 16, 48, 4204) - 0.5) * 4.5, 0.0, 1.0) * 0.35
        height = np.clip(0.14 + 0.50 * ridge0 + 0.18 * ridge1 + 0.18 * vert + 0.10 * fine - cross_cracks, 0.0, 1.0)
        lum = np.clip(0.56 + 0.34 * height + 0.08 * (fine - 0.5), 0.42, 0.98)
        warm = 0.025 * (1.0 - height)
        rgb = np.dstack([lum * (1.02 - warm), lum * 0.99, lum * (0.94 - warm * 1.4)])
        ao = np.clip(0.52 + 0.48 * (height ** 0.75), 0.48, 1.0)
        rough = np.clip(0.86 - 0.10 * height + 0.06 * (fine - 0.5), 0.68, 0.95)
        nrm = height_to_normal(height, strength=5.0)

    elif kind == "palm":
        # Coconut / areca / royal palm trunk: stepped annular leaf scars + fibrous longitudinal grain
        warp = _pfbm(n, (6, 12), (0.65, 0.35), 4301)
        ring_p = (yy * 16.0 + (warp - 0.5) * 0.45) % 1.0
        step_wave = np.where(ring_p < 0.18, ring_p / 0.18, 1.0 - 0.45 * ((ring_p - 0.18) / 0.82))
        scar_lip = np.exp(-((ring_p - 0.18) / 0.06) ** 2) * 0.25
        fibers = _aniso_pfbm(n, 64, 12, 4302) * 0.6 + _aniso_pfbm(n, 128, 24, 4303) * 0.4
        height = np.clip(0.28 + 0.36 * step_wave + 0.14 * scar_lip + 0.16 * fibers + 0.08 * fine, 0.0, 1.0)
        ring_dark = np.exp(-((ring_p - 0.07) / 0.045) ** 2) * 0.20
        lum = np.clip(0.76 + 0.16 * step_wave + 0.10 * (fibers - 0.5) - ring_dark, 0.48, 0.98)
        rgb = np.dstack([lum * 1.02, lum * 0.99, lum * 0.95])
        ao = np.clip(0.88 - 0.28 * ring_dark + 0.10 * step_wave, 0.56, 1.0)
        rough = np.clip(0.82 - 0.08 * scar_lip + 0.07 * (fine - 0.5), 0.66, 0.94)
        nrm = height_to_normal(height, strength=4.2)

    elif kind == "bamboo":
        # Bamboo culm: long smooth internodes with waxy vertical silica striation + raised nodal rings
        macro = _pfbm(n, (4, 12), (0.6, 0.4), 4401)
        striation = _aniso_pfbm(n, 96, 6, 4402) * 0.65 + _aniso_pfbm(n, 192, 12, 4403) * 0.35
        # 4 distinct culm nodes repeating vertically
        node_d = np.abs(((yy * 4.0 + 0.12) % 1.0) - 0.5)
        node_ridge = np.exp(-((node_d - 0.035) / 0.014) ** 2) * 0.45 + np.exp(-((node_d + 0.015) / 0.018) ** 2) * 0.30
        node_seam = np.exp(-(node_d / 0.009) ** 2) * 0.35
        height = np.clip(0.45 + 0.06 * (macro - 0.5) + 0.07 * (striation - 0.5) + node_ridge - node_seam, 0.0, 1.0)
        lum = np.clip(0.88 + 0.06 * (striation - 0.5) + 0.05 * (macro - 0.5) - 0.28 * node_seam - 0.08 * node_ridge, 0.50, 0.99)
        rgb = np.dstack([lum * 1.01, lum * 1.02, lum * 0.93])
        ao = np.clip(0.96 - 0.34 * node_seam - 0.06 * (1.0 - striation), 0.58, 1.0)
        rough = np.clip(0.42 + 0.22 * node_seam + 0.12 * node_ridge + 0.05 * (1.0 - striation), 0.34, 0.78)
        nrm = height_to_normal(height, strength=3.6)

    else:
        raise ValueError(f"unknown bark kind: {kind}")

    alb_u8 = np.clip(rgb * 255.0 + 0.5, 0, 255).astype(np.uint8)
    orm_u8 = np.dstack([
        np.clip(ao * 255.0 + 0.5, 0, 255),
        np.clip(rough * 255.0 + 0.5, 0, 255),
        np.zeros((n, n), dtype=np.float32),
    ]).astype(np.uint8)
    return Image.fromarray(alb_u8, "RGB"), Image.fromarray(nrm, "RGB"), Image.fromarray(orm_u8, "RGB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--png")
    ap.add_argument("--only", choices=("foliage", "bark"))
    ap.add_argument("--kinds", default="smooth,fissured,palm,bamboo", help="of bark")
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    if a.only != "bark":
        big_a, big_h, big_ao = paint()
        albedo_tiers, normal_tiers, orm_tiers = [], [], []
        for size in (1024, 2048):
            alb, nrm, orm = build_foliage_maps(big_a, big_h, big_ao, size)
            f_a = f"foliage-{size}.webp"
            f_n = f"foliage-{size}_normal.webp"
            f_o = f"foliage-{size}_orm.webp"
            alb.save(OUT / f_a, "WEBP", quality=88, alpha_quality=100, method=6)
            nrm.save(OUT / f_n, "WEBP", quality=92, method=6)
            orm.save(OUT / f_o, "WEBP", quality=90, method=6)
            albedo_tiers.append({"size": size, "file": f_a, "bytes": (OUT / f_a).stat().st_size})
            normal_tiers.append({"size": size, "file": f_n, "bytes": (OUT / f_n).stat().st_size})
            orm_tiers.append({"size": size, "file": f_o, "bytes": (OUT / f_o).stat().st_size})
            if a.png:
                Path(a.png).mkdir(parents=True, exist_ok=True)
                alb.save(Path(a.png) / f"foliage-{size}.png")
                nrm.save(Path(a.png) / f"foliage-{size}_normal.png")
                orm.save(Path(a.png) / f"foliage-{size}_orm.png")
        man = {
            "generator": "tools/foliage_tex.py",
            "license": "Original procedural art generated by the vnciv project (MIT, same as the repo)",
            "layout": "tools/blender/foliage_atlas.py",
            "colorSpace": "none (values used as they are, like the vertex colours)",
            "flipY": False,
            "alphaTest": 0.45,
            "albedo": albedo_tiers,
            "normal": normal_tiers,
            "orm": orm_tiers,
        }
        (OUT / "foliage.json").write_text(json.dumps(man, indent=1) + "\n")
        print(", ".join(f"{t['file']} {t['bytes']} B" for t in albedo_tiers + normal_tiers + orm_tiers))

    if a.only != "foliage":
        for kind in a.kinds.split(","):
            alb, nrm, orm = make_bark(kind, 1024)
            fa, fn, fo = f"bark_{kind}_albedo.webp", f"bark_{kind}_normal.webp", f"bark_{kind}_orm.webp"
            alb.save(OUT / fa, "WEBP", quality=88, method=6)
            nrm.save(OUT / fn, "WEBP", quality=92, method=6)
            orm.save(OUT / fo, "WEBP", quality=90, method=6)
            print(f"bark_{kind}: {(OUT / fa).stat().st_size} / {(OUT / fn).stat().st_size} / {(OUT / fo).stat().st_size} B")


if __name__ == "__main__":
    main()
