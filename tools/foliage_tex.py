"""The foliage atlas of the role-play kit's plants (original procedural art, seeded): leaf-card albedo + alpha for palm
fronds, banana leaves, bamboo, pine needles, broadleaf clusters, rice, grass, reeds, stubble and weeds.

  uv run --with numpy --with pillow python tools/foliage_tex.py [--png DIR]

Writes web/assets/game/tex/foliage-1024.webp and foliage-512.webp (+ foliage.json, the tiers assets.js picks from by
lod.json budgets.tiers[tier].maxTex). Layout: tools/blender/foliage_atlas.py. The albedo is near-neutral with a light
green cast (sRGB-encoded values used as they are, like the kit's vertex colours: the model's vertex colour gives the
hue and the instance paint, the map gives the leaf shapes, veins and light/dark halves); alpha is the leaf mask (the
material alpha-tests it). Transparent texels carry their neighbours' colour, so mipmaps keep no dark fringe."""
import argparse
import json
import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools/blender"))
from foliage_atlas import CELLS, SIZE  # noqa: E402

OUT = ROOT / "web/assets/game/tex"
SS = 2  # supersampling
GREENISH, NEUTRAL, WARM = (0.93, 1.0, 0.86), (1.0, 1.0, 1.0), (1.0, 0.96, 0.86)


def col(lum, cast=GREENISH, a=255):
    return tuple(int(max(0, min(255, round(255 * lum * c)))) for c in cast) + (a,)


class Cell:
    """Drawing in one cell: coordinates 0..1 (s across, t down), scaled to the supersampled canvas."""

    def __init__(self, draw, name, rnd):
        x, y, w, h = CELLS[name]
        self.d, self.r, self.x, self.y, self.w, self.h = draw, rnd, x * SS, y * SS, w * SS, h * SS

    def P(self, s, t):
        return (self.x + s * self.w, self.y + t * self.h)

    def leaf(self, s, t, ang, L, W, shape="ovate", bend=0.0, lum=0.85, cast=GREENISH, rib=True):
        """A leaf from (s, t) heading ang (radians, 0 = up the cell), length L and half-width W (cell units, on the
        cell's height); shape: ovate | obovate | lance | blade | needle; bend curls the tip sideways (× L)."""
        k = self.h / self.w  # (cell units of s are narrower when the cell is wide)
        dx, dy = math.sin(ang), -math.cos(ang)
        px, py = -dy, dx
        n = 10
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
            c = bend * L * u * u
            cx, cy = s + (dx * L * u + px * c) * k, t + dy * L * u + py * c
            mid.append((cx, cy))
            left.append((cx + px * W * w * k, cy + py * W * w))
            right.append((cx - px * W * w * k, cy - py * W * w))
        lo, hi = lum * (0.88 + 0.08 * self.r.random()), lum * (1.0 + 0.06 * self.r.random())
        self.d.polygon([self.P(*p) for p in left + mid[::-1]], fill=col(hi, cast))
        self.d.polygon([self.P(*p) for p in right + mid[::-1]], fill=col(lo, cast))
        if rib and W * self.h > 3:
            self.d.line([self.P(*p) for p in mid], fill=col(min(1.0, lum * 1.12), cast), width=max(1, int(W * self.h * 0.12)))
        return mid[-1]

    def stem(self, pts, width, lum=0.45, cast=GREENISH):
        self.d.line([self.P(*p) for p in pts], fill=col(lum, cast), width=max(1, int(width * SS)), joint="curve")

    def dot(self, s, t, rx, ry, lum, cast):
        x, y = self.P(s, t)
        self.d.ellipse([x - rx * SS, y - ry * SS, x + rx * SS, y + ry * SS], fill=col(lum, cast))


def frond(c):
    """Palm frond: rachis along t 0.5 from s 0 to 1; leaflets either side, angled forward, longest a third of the way."""
    k = c.w / c.h
    c.stem([(0, 0.5), (1, 0.5)], 3, 0.55)
    for side in (-1, 1):
        for i in range(110):
            s = 0.02 + 0.96 * i / 110
            L = 0.5 * math.sin(math.pi * min(1, (s + 0.12) / 1.05)) ** 0.6 + 0.03
            ang = math.pi / 2 + side * (0.75 + 0.25 * c.r.random())  # forward-swept, above (side -1) and below
            c.leaf(s, 0.5, ang, L, 0.022, "lance", bend=-side * 0.06, lum=0.8 + 0.12 * c.r.random())


def banana(c):
    k = c.w / c.h
    rnd = c.r
    # the blade as many thin lateral strips (tears read as gaps between strips)
    for side in (-1, 1):
        s = 0.02
        while s < 0.97:
            wdt = 0.008 + 0.016 * rnd.random()
            env = math.sin(math.pi * min(1, s * 1.05)) ** 0.5
            L = 0.46 * env
            if rnd.random() < 0.93:
                lum = 0.84 + 0.06 * rnd.random()
                pts = [(s, 0.5), (s + wdt, 0.5), (s + wdt + 0.04 * L, 0.5 + side * L), (s + 0.04 * L, 0.5 + side * L * 0.97)]
                c.d.polygon([c.P(*p) for p in pts], fill=col(lum if side < 0 else lum * 0.9))
                c.d.line([c.P(s + wdt * 0.5, 0.5), c.P(s + wdt * 0.5 + 0.04 * L, 0.5 + side * L)], fill=col(lum * 1.08), width=SS)
            s += wdt
    c.stem([(0, 0.5), (1, 0.5)], 6 * k / 2, 0.95)


def cluster(c, kind):
    """A branchlet from the bottom centre with leaves: kind = broad_large | broad_glossy | broad_small | feathery."""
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
            if kind == "broad_large":  # whorl of 5-7 big obovate leaves at the tip, a pair along the way
                n = 6 if j == len(pts) - 1 else 2
                for i in range(n):
                    a = ang0 + (i - (n - 1) / 2) * (2.2 / n) + rnd.uniform(-0.15, 0.15)
                    c.leaf(x1, y1, a, rnd.uniform(0.18, 0.26), rnd.uniform(0.07, 0.09), "obovate", rnd.uniform(-0.2, 0.2), rnd.uniform(0.74, 0.92))
            elif kind == "broad_glossy":
                for f in (0.3, 0.65, 1.0):
                    x, y = x0 + (x1 - x0) * f, y0 + (y1 - y0) * f
                    for sd in (-1, 1):
                        c.leaf(x, y, ang0 + sd * rnd.uniform(0.6, 1.1), rnd.uniform(0.12, 0.17), rnd.uniform(0.045, 0.06), "ovate", sd * 0.15, rnd.uniform(0.78, 0.98))
            elif kind == "broad_small":
                for f in (0.2, 0.4, 0.6, 0.8, 1.0):
                    x, y = x0 + (x1 - x0) * f, y0 + (y1 - y0) * f
                    for sd in (-1, 1):
                        c.leaf(x, y, ang0 + sd * rnd.uniform(0.5, 1.2), rnd.uniform(0.06, 0.1), rnd.uniform(0.022, 0.032), "ovate", 0, rnd.uniform(0.72, 0.95))
            else:  # feathery: pinnae with tiny leaflets
                for f in (0.25, 0.5, 0.75, 1.0):
                    x, y = x0 + (x1 - x0) * f, y0 + (y1 - y0) * f
                    for sd in (-1, 1):
                        a = ang0 + sd * rnd.uniform(0.7, 1.2)
                        L = rnd.uniform(0.14, 0.2)
                        dx, dy = math.sin(a), -math.cos(a)
                        c.stem([(x, y), (x + dx * L, y + dy * L)], 1, 0.6)
                        for q in range(9):
                            u = (q + 0.5) / 9
                            for sd2 in (-1, 1):
                                c.leaf(x + dx * L * u, y + dy * L * u, a + sd2 * 1.1, 0.03, 0.009, "ovate", 0, rnd.uniform(0.8, 0.98), rib=False)


def needles(c):
    rnd = c.r
    for b in range(4):
        a = -0.8 + 1.6 * (b + rnd.random() * 0.5) / 4
        x1, y1 = 0.5 + math.sin(a) * 0.45, 1 - math.cos(a) * 0.8
        c.stem([(0.5, 1), (x1, y1)], 3, 0.35, WARM)
        for i in range(14):
            f = 0.25 + 0.75 * i / 13
            x, y = 0.5 + (x1 - 0.5) * f, 1 + (y1 - 1) * f
            for q in range(7):
                ang = a + rnd.uniform(-1.3, 1.3)
                c.leaf(x, y, ang, rnd.uniform(0.12, 0.2), 0.016, "needle", rnd.uniform(-0.1, 0.1), rnd.uniform(0.7, 0.95), rib=False)


def bamboo(c):
    rnd = c.r
    for b in range(3):
        a = -0.7 + 0.7 * b + rnd.uniform(-0.2, 0.2)
        x1, y1 = 0.5 + math.sin(a) * 0.4, 1 - math.cos(a) * 0.85
        c.stem([(0.5, 1), (x1, y1)], 2, 0.6, WARM)
        for i in range(6):
            f = 0.3 + 0.7 * i / 5
            x, y = 0.5 + (x1 - 0.5) * f, 1 + (y1 - 1) * f
            for q in range(3):
                ang = a + rnd.uniform(-1.6, 1.6) + (math.pi * 0.6 if rnd.random() < 0.4 else 0)
                c.leaf(x, y, ang, rnd.uniform(0.16, 0.24), rnd.uniform(0.022, 0.03), "lance", rnd.uniform(-0.25, 0.25), rnd.uniform(0.76, 0.96))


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
    for i in range(7):  # panicles: stalks rising then arching over, grains along the drooping part
        a = rnd.uniform(-0.35, 0.35)
        sd = 1 if a >= 0 else -1
        pts = []
        for q in range(12):
            u = q / 11
            pts.append((0.5 + a * 0.6 * u + sd * 0.28 * max(0, u - 0.4) ** 1.2, 1 - 0.85 * math.sin(math.pi * 0.5 * min(1, u * 1.35)) + 0.35 * max(0, u - 0.55) ** 1.5))
        c.stem(pts, 1.5, 0.75, WARM)
        for p in pts[5:]:
            for q in range(3):
                c.dot(p[0] + rnd.uniform(-0.02, 0.02), p[1] + rnd.uniform(-0.01, 0.02), 2.2, 3.2, rnd.uniform(0.92, 1.05), (1.0, 0.93, 0.72))


def reed(c):
    tips = blades(c, 16, (0.6, 0.85), (0.008, 0.014), 0.3, 0.2)
    rnd = c.r
    for i in range(4):  # plumes
        x, y = 0.5 + rnd.uniform(-0.12, 0.12), rnd.uniform(0.0, 0.12)
        c.stem([(0.5, 1), (x, y + 0.12)], 1.5, 0.6, WARM)
        for q in range(30):
            c.leaf(x, y + 0.12, rnd.uniform(-0.6, 0.6) + (0.2 if x > 0.5 else -0.2), rnd.uniform(0.06, 0.14), 0.006, "needle", 0.2, rnd.uniform(0.85, 1.0), WARM, rib=False)


def stubble(c):
    rnd = c.r
    for i in range(26):
        x = 0.1 + 0.8 * rnd.random()
        a = rnd.uniform(-0.25, 0.25)
        c.leaf(x, 1.0, a, rnd.uniform(0.5, 0.9), 0.012, "blade" if rnd.random() < 0.3 else "lance", 0, rnd.uniform(0.75, 1.0), WARM, rib=False)


def weed(c):
    rnd = c.r
    for i in range(16):
        a = rnd.uniform(-1.4, 1.4)
        c.leaf(0.5 + rnd.uniform(-0.05, 0.05), 1.0, a, rnd.uniform(0.6, 0.95), rnd.uniform(0.18, 0.28), "ovate", rnd.uniform(-0.2, 0.2), rnd.uniform(0.75, 0.95))


def paint(seed=20261130):
    n = SIZE * SS
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    x, y, w, h = CELLS["white"]
    d.rectangle([x * SS, y * SS, (x + w) * SS - 1, (y + h) * SS - 1], fill=(255, 255, 255, 255))
    jobs = {"frond": frond, "banana": banana, "bamboo": bamboo, "pine": needles,
            "broad_large": lambda c: cluster(c, "broad_large"), "broad_glossy": lambda c: cluster(c, "broad_glossy"),
            "broad_small": lambda c: cluster(c, "broad_small"), "feathery": lambda c: cluster(c, "feathery"),
            "rice": lambda c: blades(c, 26, (0.7, 0.98), (0.012, 0.018), 0.35, 0.3),
            "rice_ripe": rice_ripe, "grass": lambda c: blades(c, 40, (0.45, 0.95), (0.008, 0.014), 0.7, 0.35),
            "reed": reed, "stubble": stubble, "weed": weed}
    for i, (name, fn) in enumerate(jobs.items()):
        fn(Cell(d, name, random.Random(seed + i)))
    return img


def bleed(img):
    """Transparent texels take the colour of the nearest leaf texels (dilation, then the mean): no fringe in the mips."""
    a = np.asarray(img).astype(np.float32) / 255
    rgb, al = a[..., :3].copy(), a[..., 3]
    known = al > 0.02
    for _ in range(24):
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


def down(img, size):
    return img.convert("RGBa").resize((size, size), Image.LANCZOS).convert("RGBA")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--png")
    a = ap.parse_args()
    big = paint()
    OUT.mkdir(parents=True, exist_ok=True)
    tiers = []
    for size in (1024, 512):
        im = bleed(down(big, size))
        f = f"foliage-{size}.webp"
        im.save(OUT / f, "WEBP", quality=86, alpha_quality=100, method=6)
        tiers.append({"size": size, "file": f, "bytes": (OUT / f).stat().st_size})
        if a.png:
            Path(a.png).mkdir(parents=True, exist_ok=True)
            im.save(Path(a.png) / f"foliage-{size}.png")
    man = {"generator": "tools/foliage_tex.py", "license": "Original procedural art generated by the vnciv project (MIT, same as the repo)",
           "layout": "tools/blender/foliage_atlas.py", "colorSpace": "none (values used as they are, like the vertex colours)",
           "flipY": False, "alphaTest": 0.45, "albedo": tiers}
    (OUT / "foliage.json").write_text(json.dumps(man, indent=1) + "\n")
    print(", ".join(f"{t['file']} {t['bytes']} B" for t in tiers))


if __name__ == "__main__":
    main()
