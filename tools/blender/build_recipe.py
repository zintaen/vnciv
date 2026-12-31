"""Builds one handed-in recipe (tools/blender/recipes/NAME/) into a folder: the one way for its maker, for the sandbox of the review and for the game.

    python3 tools/blender/build_recipe.py NAME [OUT]        OUT: data/interim/recipes/NAME

OUT/NAME.glb, and what the recipe has besides: NAME_lod1.glb, NAME_lod2.glb, pieces/, of a vehicle NAME_parked.glb.gz and NAME_parked-close.glb.gz. A recipe with
VEHICLES is a vehicle: it is laid over tools/blender/vehicles/bodies.py and built by vehicle_build.py. Any other is run with the path of the .glb as its last word;
in Blender when it loads bpy. The game's own files are as they were afterwards. A stranger's recipe: only through tools/review_box.py."""
import ast
import contextlib
import gzip
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GAME, VEH = ROOT / "web/assets/game", ROOT / "tools/blender/vehicles"
MANIFEST = GAME / "vehicles/manifest.json"


def is_vehicle(text):
    return any(isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "VEHICLES" for t in n.targets) for n in ast.parse(text).body)


def blender():
    f = shutil.which("blender") or "/Applications/Blender.app/Contents/MacOS/Blender"
    if not Path(f).exists():
        raise SystemExit("This recipe needs Blender 5.3 (docs/agents/BUILD.md, \"A new computer\").")
    return [f, "-b", "--factory-startup", "--python-exit-code", "1"]


def bodies(folder):
    """vehicles/bodies.py with this recipe laid over it -> (module, id)"""
    sys.path[:0] = [str(VEH), str(VEH.parent)]
    import bodies as B
    F, was = json.loads((folder / "figures.json").read_text(encoding="utf-8")), set(B.VEHICLES)
    own = {**vars(B), "VEHICLES": {}, "PUBLISHED": {}, "__name__": "recipe", "__file__": str(folder / "recipe.py")}
    exec(compile((folder / "recipe.py").read_text(encoding="utf-8"), "recipe.py", "exec"), own)
    if len(own["VEHICLES"]) != 1:
        raise SystemExit(f"one vehicle in a recipe, not {sorted(own['VEHICLES'])}")
    vid = next(iter(own["VEHICLES"]))
    want = str(F.get("key", "")).removeprefix("veh=")
    if vid != want:
        raise SystemExit(f"the recipe draws {vid}, figures.json says veh={want}")
    B.VEHICLES[vid] = own["VEHICLES"][vid]
    B.PUBLISHED[vid] = F.get("published") or own["PUBLISHED"].get(vid) or {}
    if not {"length", "width", "height", "wheelbase"} <= set(B.PUBLISHED[vid]):
        raise SystemExit('figures.json lacks "published": {"length", "width", "height", "wheelbase"} in metres')
    B.RECIPES.update({k: v for k, v in own.get("RECIPES", {}).items() if k not in ("scooter", "car") or vid in was})
    return B, vid


@contextlib.contextmanager
def as_it_was(files):
    """What the vehicle's build writes over in the game's folders is put back, whatever happens"""
    keep = {f: f.read_bytes() if f.exists() else None for f in files}
    try:
        yield
    finally:
        for f, b in keep.items():
            f.unlink(missing_ok=True) if b is None else f.write_bytes(b)


def vehicle(name, folder, out):
    F = json.loads((folder / "figures.json").read_text(encoding="utf-8"))
    vid = str(F.get("key", "")).removeprefix("veh=")
    if not re.fullmatch(r"[a-z0-9_]{3,64}", vid):
        raise SystemExit(f"{vid}: small letters, figures and _")
    made = {GAME / f"vehicles/veh-{vid}.glb.gz": f"{name}.glb", GAME / f"parked/{vid}.glb.gz": f"{name}_parked.glb.gz", GAME / f"parked/{vid}-close.glb.gz": f"{name}_parked-close.glb.gz", GAME / f"pieces/{vid}.glb.gz": f"pieces/{vid}.glb.gz"}
    with as_it_was([*made, MANIFEST]):
        J = json.loads(MANIFEST.read_text(encoding="utf-8"))
        if vid not in J["vehicles"]:  # (a vehicle the game does not have yet: the build fills this line in)
            J["vehicles"][vid] = dict(id=vid, file=f"veh-{vid}.glb.gz", bytes=0, name=F.get("vi") or vid, category=F.get("category", ""), wheels=[], joints=[], **({"kickstand": F["kickstand"]} if "kickstand" in F else {}))
            MANIFEST.write_text(json.dumps(J, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        for f in made:
            f.unlink(missing_ok=True)
        subprocess.run([*blender(), "-P", str(Path(__file__)), "--", "--vehicle", str(folder)], cwd=ROOT, check=True)
        for f, n in made.items():
            if not f.exists():
                raise SystemExit(f"the build wrote no {f.name}")
            b = f.read_bytes()
            (out / n).parent.mkdir(parents=True, exist_ok=True)
            (out / n).write_bytes(gzip.decompress(b) if n.endswith(".glb") else b)
        row = json.loads(MANIFEST.read_text(encoding="utf-8"))["vehicles"][vid]
        (out / "row.json").write_text(json.dumps(row, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def build(name, out):
    folder = ROOT / "tools/blender/recipes" / name
    if not re.fullmatch(r"[a-z][a-z0-9_]{2,63}", name) or not (folder / "recipe.py").is_file():
        raise SystemExit(f"Không có tệp tools/blender/recipes/{name}/recipe.py (no recipe)")
    text = (folder / "recipe.py").read_text(encoding="utf-8")
    if out.exists() and not (out / "figures.json").exists() and any(out.iterdir()):
        raise SystemExit(f"{out} holds other things: give an empty folder")
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    shutil.copy(folder / "figures.json", out / "figures.json")
    if is_vehicle(text):
        vehicle(name, folder, out)
    else:
        run = [*blender(), "-P"] if re.search(r"^\s*(import|from) (bpy|bmesh|mathutils)\b", text, re.M) else [sys.executable]
        env = {**os.environ, "PYTHONPATH": os.pathsep.join([str(ROOT / "tools/blender"), str(VEH)])}
        subprocess.run([*run, str(folder / "recipe.py"), *(["--"] if len(run) > 1 else []), str(out / f"{name}.glb")], cwd=ROOT, env=env, check=True)
        if not (out / f"{name}.glb").is_file():
            raise SystemExit(f"Công thức chạy xong mà không ghi ra {name}.glb (wrote no file). Trợ lý: nơi ghi là chữ cuối của lệnh, sys.argv[-1]")
    return out


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    if a[:1] == ["--vehicle"]:  # (inside Blender)
        _, vid = bodies(Path(a[1]))
        import vehicle_build
        vehicle_build.main(vid)
    elif 1 <= len(a) <= 2 and a[0][:1] != "-":
        out = build(a[0], Path(a[1]).resolve() if len(a) > 1 else ROOT / "data/interim/recipes" / a[0])
        print(out)
        if len(a) == 1:
            sys.path.insert(0, str(ROOT))
            from pipeline.say import say
            key, at = json.loads((out / "figures.json").read_text(encoding="utf-8")).get("key", a[0]), out.relative_to(ROOT)
            next_ = f"uv run --with pillow --with playwright==1.66.0 python tools/model_pairs.py {key} {at}/{a[0]}.glb {at}-pictures"
            print(say(f"Bước 2 trên 3 đạt: đã dựng xong, tệp của game giữ nguyên.\nTiếp, chụp hình và kiểm tám bước: {next_}\nLần đầu, trước đó cần trình duyệt để chụp (vài trăm MB, hỏi người dùng trước): uv run --with playwright==1.66.0 playwright install chromium",
                      f"Step 2 of 3 passed: built, the game's files are as they were.\nNext, the pictures and the check: {next_}\nThe first time a browser is needed before that (a few hundred MB, ask first): uv run --with playwright==1.66.0 playwright install chromium"))
    else:
        raise SystemExit(__doc__)
