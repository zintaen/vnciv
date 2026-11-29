"""The vehicles v2 sprites (phase V), step 2 of 2: pack build_v.py's renders into sprites-v@2x.webp, sprites-v@3x.webp and
sprites-v.json (the same index format as sprites.json, see pack.py).

    uv run --with pillow python tools/blender/atlas/pack_v.py RENDER_DIR [web/data]

As pack.py (its outline, trim and shelf packing), except that light overlays (cls "light") get no dark outline (they
are drawn additively over a vehicle) and are saved at a higher alpha quality so the glows keep their soft edges.
"""
import importlib.util
import json
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("pack", HERE / "pack.py")
pack = importlib.util.module_from_spec(_spec)
_argv, sys.argv = sys.argv, [sys.argv[0], "-"]  # pack.py reads sys.argv at import
_spec.loader.exec_module(pack)
sys.argv = _argv

WIDTH = {2: 1024, 3: 1536}


def main(src, out):
    meta = json.loads((src / "meta.json").read_text())
    cells = {2: [], 3: []}
    for kid, k in meta["kinds"].items():
        for v in range(k["v"]):
            for h in range(k["n"]):
                for f in range(k["f"]):
                    im3 = Image.open(src / kid / f"{v}_{h}_{f}.png").convert("RGBA")
                    im2 = im3.convert("RGBa").resize((im3.width * 2 // 3,) * 2, Image.LANCZOS).convert("RGBA")
                    idx = (v * k["n"] + h) * k["f"] + f
                    for s, im in ((3, im3), (2, im2)):
                        if k["cls"] != "light":
                            im = pack.outlined(im)
                        box = im.getchannel("A").point(lambda x: 255 if x > 6 else 0).getbbox() or (0, 0, 1, 1)
                        half = im.width / 2
                        cells[s].append((kid, idx, im.crop(box), round(half - box[0]), round(half - box[1])))
    index = {"v": 1, "elev": meta["elev"], "w": {}, "h": {},
             "note": "Original low-poly models made for vnciv in Blender 5.3.0 (tools/blender/atlas/build_v.py), MIT like the "
                     "repository; no third-party assets, no brand colours or logos.",
             "kinds": {kid: {"cls": k["cls"], "n": k["n"], "f": k["f"], "v": k["v"], "fps": k["fps"],
                             "ppu": {"2": round(k["ppu"] * 2 / 3, 3), "3": k["ppu"]},
                             "c": {s: [0] * (6 * k["v"] * k["n"] * k["f"]) for s in ("2", "3")}}
                       for kid, k in meta["kinds"].items()}}
    total = 0
    for s, lst in cells.items():
        W, x, y, row, pos = WIDTH[s], 0, 0, 0, {}
        for i in sorted(range(len(lst)), key=lambda i: -lst[i][2].height):
            c = lst[i][2]
            if x + c.width + 1 > W:
                x, y, row = 0, y + row + 1, 0
            pos[i] = (x, y)
            x += c.width + 1
            row = max(row, c.height)
        sheet = Image.new("RGBA", (W, y + row), (0, 0, 0, 0))
        for i, (kid, idx, c, ax, ay) in enumerate(lst):
            px, py = pos[i]
            sheet.alpha_composite(c, (px, py))
            index["kinds"][kid]["c"][str(s)][idx * 6: idx * 6 + 6] = [px, py, c.width, c.height, ax, ay]
        p = out / f"sprites-v@{s}x.webp"
        sheet.save(p, "WEBP", quality=72, alpha_quality=70, method=6)
        index["w"][str(s)], index["h"][str(s)] = W, sheet.height
        total += p.stat().st_size
        print(f"{p.name}: {W}x{sheet.height}, {len(lst)} cells, {p.stat().st_size // 1024} kB")
    j = out / "sprites-v.json"
    j.write_text(json.dumps(index, separators=(",", ":"), ensure_ascii=False))
    total += j.stat().st_size
    print(f"sprites-v.json: {j.stat().st_size // 1024} kB; total {total // 1024} kB")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2] if len(sys.argv) > 2 else HERE.parents[2] / "web/data"))
