"""The 2D map's sprite atlas, step 2 of 2: pack build_sprites.py's renders into WebP atlases and a JSON index.

    uv run --with pillow python tools/blender/atlas/pack.py RENDER_DIR [web/data]

Each render (3x) is also scaled to 2x; every cell gets a thin dark outline (readable on any terrain), is trimmed to
its pixels and shelf-packed. Writes sprites@2x.webp, sprites@3x.webp and sprites.json:
  {v, elev, note, w: {2: width, 3: width}, h: {...}, kinds: {id: {cls, n, f, v, fps, ppu: {2, 3}, c: {2: [...], 3: [...]}}}}
c holds 6 ints per cell, x, y, w, h, ax, ay (ax, ay: the ground anchor inside the cell), cell index
((variant * n + heading) * f + frame). ppu: atlas px per unit (see build_sprites.py for the units).
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageFilter

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else Path(__file__).resolve().parents[3] / "web/data")
WIDTH = {2: 1024, 3: 1536}
OUTLINE = (26, 20, 14, 150)


def outlined(im):
    a = im.getchannel("A")
    ring = a.filter(ImageFilter.MaxFilter(3)).point(lambda v: OUTLINE[3] if v > 40 else 0)
    base = Image.new("RGBA", im.size, OUTLINE[:3] + (0,))
    base.putalpha(ring)
    base.alpha_composite(im)
    return base


def main():
    meta = json.loads((SRC / "meta.json").read_text())
    cells = {2: [], 3: []}  # (kind, index, image, ax, ay)
    for kid, k in meta["kinds"].items():
        for v in range(k["v"]):
            for h in range(k["n"]):
                for f in range(k["f"]):
                    im3 = Image.open(SRC / kid / f"{v}_{h}_{f}.png").convert("RGBA")
                    res = im3.width
                    im2 = im3.convert("RGBa").resize((res * 2 // 3,) * 2, Image.LANCZOS).convert("RGBA")
                    idx = (v * k["n"] + h) * k["f"] + f
                    for s, im in ((3, im3), (2, im2)):
                        im = outlined(im)
                        box = im.getchannel("A").point(lambda x: 255 if x > 6 else 0).getbbox() or (0, 0, 1, 1)
                        c = im.crop(box)
                        half = im.width / 2
                        cells[s].append((kid, idx, c, round(half - box[0]), round(half - box[1])))
    index = {"v": 1, "elev": meta["elev"], "w": {}, "h": {},
             "note": "Original low-poly models made for vnciv in Blender 5.3.0 (tools/blender/atlas/build_sprites.py), MIT like the repository; no third-party assets.",
             "kinds": {kid: {"cls": k["cls"], "n": k["n"], "f": k["f"], "v": k["v"], "fps": k["fps"],
                             "ppu": {"2": round(k["ppu"] * 2 / 3, 3), "3": k["ppu"]},
                             "c": {"2": [0] * (6 * k["v"] * k["n"] * k["f"]), "3": [0] * (6 * k["v"] * k["n"] * k["f"])}}
                       for kid, k in meta["kinds"].items()}}
    total = 0
    for s, lst in cells.items():
        W = WIDTH[s]
        order = sorted(range(len(lst)), key=lambda i: -lst[i][2].height)
        x = y = row = 0
        pos = {}
        for i in order:
            c = lst[i][2]
            if x + c.width + 1 > W:
                x, y, row = 0, y + row + 1, 0
            pos[i] = (x, y)
            x += c.width + 1
            row = max(row, c.height)
        H = y + row
        sheet = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        for i, (kid, idx, c, ax, ay) in enumerate(lst):
            px, py = pos[i]
            sheet.alpha_composite(c, (px, py))
            index["kinds"][kid]["c"][str(s)][idx * 6: idx * 6 + 6] = [px, py, c.width, c.height, ax, ay]
        p = OUT / f"sprites@{s}x.webp"
        sheet.save(p, "WEBP", quality=70, alpha_quality=55, method=6)
        index["w"][str(s)], index["h"][str(s)] = W, H
        total += p.stat().st_size
        print(f"{p.name}: {W}x{H}, {len(lst)} cells, {p.stat().st_size // 1024} kB")
    j = OUT / "sprites.json"
    j.write_text(json.dumps(index, separators=(",", ":"), ensure_ascii=False))
    total += j.stat().st_size
    print(f"sprites.json: {j.stat().st_size // 1024} kB; total {total // 1024} kB")


if __name__ == "__main__":
    main()
