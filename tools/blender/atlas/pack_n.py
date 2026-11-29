"""The N sprites (flora, sacred places, crafts, fire and reef, road signs), step 2 of 2: pack build_n.py's renders with pack.py's logic.

    uv run --with pillow python tools/blender/atlas/pack_wildlife.py RENDER_DIR [web/data]

Runs pack.py unchanged (narrower sheets) into a temporary folder, then writes sprites-n.json,
sprites-n@2x.webp and sprites-n@3x.webp to the output folder (same index format as sprites.json).
"""
import importlib.util
import json
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
src = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2] if len(sys.argv) > 2 else HERE.parents[2] / "web/data")

with tempfile.TemporaryDirectory() as tmp:
    sys.argv = [str(HERE / "pack.py"), str(src), tmp]
    spec = importlib.util.spec_from_file_location("pack", HERE / "pack.py")
    pack = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(pack)  # pack.py only runs main() as __main__
    pack.WIDTH = {2: 512, 3: 768}
    pack.main()
    j = Path(tmp) / "sprites.json"
    index = json.loads(j.read_text())
    index["note"] = index["note"].replace("build_sprites.py", "build_n.py")
    meta = json.loads((src / "meta.json").read_text())["kinds"]
    for kid, K in index["kinds"].items():  # framing span (m) and variant names, for the browser's sizes
        K["span"] = meta[kid].get("span")
        if meta[kid].get("variants"):
            K["vn"] = meta[kid]["variants"]
    j.write_text(json.dumps(index, separators=(",", ":"), ensure_ascii=False))
    for name in ("sprites.json", "sprites@2x.webp", "sprites@3x.webp"):
        shutil.move(Path(tmp) / name, out / name.replace("sprites", "sprites-n"))
        print("wrote", out / name.replace("sprites", "sprites-n"))
