"""Run local Hunyuan3D-PaintPBR (`hunyuan3d-paintpbr-v2-1`) on Apple Silicon MPS / CPU.

Generates PBR Albedo + Metallic + Roughness maps (+ textured GLB & OBJ) for
arbitrary meshes (`shape_mv.glb`, `shape.glb`, etc.). Outputs are normalized to
`<prefix>_{albedo,metallic,roughness}.png` and `<prefix>_textured.{glb,obj}`
so `project_6view.py` and `integrate_vehicles.py` can blend PaintPBR onto
grazing angles while locking primary faces (`dot(N, view) >= 0.55`) to crisp
studio projections.
"""
from __future__ import annotations

import argparse
import gc
import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("PYTORCH_MPS_HIGH_WATERMARK_RATIO", "0.0")


def _find_hy3d_dir(explicit: Path | None) -> Path:
    if explicit:
        return explicit.expanduser().resolve()
    env = os.environ.get("HY3D_DIR")
    if env:
        return Path(env).expanduser().resolve()
    return (Path.home() / ".local/share/vnciv-3dgen/hunyuan3d").resolve()


def _save_clean_png(src_path: Path, dst_path: Path, mode: str = "RGB") -> None:
    from PIL import Image

    with Image.open(src_path) as im:
        im.convert(mode).save(dst_path, format="PNG")


def _run_one(
    paint_mod,
    backend_obj,
    torch_mod,
    mesh_path: Path,
    image_path: Path,
    out_dir: Path,
    prefix: str,
    preset: str,
    overrides: dict,
    use_remesh: bool,
) -> dict:
    from PIL import Image

    if not mesh_path.is_file():
        raise FileNotFoundError(f"Input mesh not found: {mesh_path}")
    if not image_path.is_file():
        raise FileNotFoundError(f"Conditioning image not found: {image_path}")

    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="hy3d_paintpbr_") as tmp:
        tmp_dir = Path(tmp)
        img = Image.open(image_path).convert("RGBA")
        # Upstream PaintPBR expects a PIL image or path; passing an isolated RGB/white
        # or RGBA PIL image keeps conditioning consistent with shape inference.
        saved = paint_mod.texture_mesh(
            mesh_path=str(mesh_path),
            image=img,
            b=backend_obj,
            preset=preset,
            overrides=overrides or None,
            use_remesh=use_remesh,
            output_dir=str(tmp_dir),
        )

        maps = saved.get("maps", {})
        if "albedo" in maps and Path(maps["albedo"]).exists():
            _save_clean_png(Path(maps["albedo"]), out_dir / f"{prefix}_albedo.png", mode="RGB")
        if "metallic" in maps and Path(maps["metallic"]).exists():
            _save_clean_png(Path(maps["metallic"]), out_dir / f"{prefix}_metallic.png", mode="L")
        if "roughness" in maps and Path(maps["roughness"]).exists():
            _save_clean_png(Path(maps["roughness"]), out_dir / f"{prefix}_roughness.png", mode="L")
        if "normal" in maps and Path(maps["normal"]).exists():
            _save_clean_png(Path(maps["normal"]), out_dir / f"{prefix}_normal.png", mode="RGB")

        glb_src = saved.get("glb")
        if glb_src and Path(glb_src).exists():
            shutil.copy2(glb_src, out_dir / f"{prefix}_textured.glb")

        obj_src = saved.get("obj")
        if obj_src and Path(obj_src).exists():
            obj_p = Path(obj_src)
            shutil.copy2(obj_p, out_dir / f"{prefix}_textured.obj")
            mtl_p = obj_p.with_suffix(".mtl")
            if mtl_p.exists():
                shutil.copy2(mtl_p, out_dir / f"{prefix}_textured.mtl")
            # Also copy upstream texture JPGs referenced inside the MTL so OBJ viewers work
            for suffix in ("", "_metallic", "_roughness", "_normal"):
                cand = obj_p.with_name(f"{obj_p.stem}{suffix}.jpg")
                if cand.exists():
                    shutil.copy2(cand, out_dir / cand.name)

    gc.collect()
    if hasattr(torch_mod, "mps") and torch_mod.backends.mps.is_available():
        torch_mod.mps.empty_cache()
    return saved


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--mesh", type=Path, default=None, help="Input geometry (.glb or .obj)")
    ap.add_argument("--image", type=Path, default=None, help="Clean RGBA conditioning hero image")
    ap.add_argument("--out-dir", type=Path, default=None)
    ap.add_argument("--prefix", default="paintpbr")
    ap.add_argument("--batch-json", type=Path, default=None, help="JSON list of {id, mesh, image, out_dir, prefix?}")
    ap.add_argument("--hy3d-dir", type=Path, default=None)
    ap.add_argument("--preset", default="safe", choices=("safe", "low", "normal"))
    ap.add_argument("--tex-views", type=int, default=None)
    ap.add_argument("--tex-res", type=int, default=None)
    ap.add_argument("--render-size", type=int, default=None)
    ap.add_argument("--tex-size", type=int, default=None)
    ap.add_argument("--no-remesh", action="store_true")
    ap.add_argument("--overwrite", action="store_true")
    args = ap.parse_args()

    hy_dir = _find_hy3d_dir(args.hy3d_dir)
    if not hy_dir.is_dir():
        raise SystemExit(f"Hunyuan3D directory not found: {hy_dir}")

    sys.path.insert(0, str(hy_dir))
    import backend as backend_mod
    import paint as paint_mod
    import torch

    ok, reason = paint_mod.availability()
    if not ok:
        raise SystemExit(f"PaintPBR unavailable: {reason}")

    b = backend_mod.detect()
    overrides = {}
    if args.tex_views is not None:
        overrides["max_num_view"] = args.tex_views
    if args.tex_res is not None:
        overrides["resolution"] = args.tex_res
    if args.render_size is not None:
        overrides["render_size"] = args.render_size
    if args.tex_size is not None:
        overrides["texture_size"] = args.tex_size

    print(
        f"[run_paintpbr] backend={b.kind} device={b.device} dtype={b.dtype} "
        f"raster={b.raster} preset={args.preset}",
        flush=True,
    )

    try:
        if args.batch_json:
            jobs = json.loads(args.batch_json.read_text(encoding="utf-8"))
            for idx, job in enumerate(jobs, 1):
                out_dir = Path(job["out_dir"])
                prefix = job.get("prefix", args.prefix)
                marker = out_dir / f"{prefix}_albedo.png"
                jid = job.get("id", out_dir.name)
                if not args.overwrite and marker.exists() and marker.stat().st_size > 10000:
                    print(f"[run_paintpbr] [{idx}/{len(jobs)}] skip cached {jid}", flush=True)
                    continue
                print(f"[run_paintpbr] [{idx}/{len(jobs)}] painting {jid}...", flush=True)
                t0 = time.time()
                _run_one(
                    paint_mod,
                    b,
                    torch,
                    Path(job["mesh"]),
                    Path(job["image"]),
                    out_dir,
                    prefix,
                    job.get("preset", args.preset),
                    overrides,
                    not args.no_remesh,
                )
                print(f"[run_paintpbr] [{idx}/{len(jobs)}] {jid} done in {time.time() - t0:.1f}s", flush=True)
            return 0

        if not args.mesh or not args.image or not args.out_dir:
            raise SystemExit("--mesh, --image, and --out-dir are required unless --batch-json is specified")
        t0 = time.time()
        _run_one(
            paint_mod,
            b,
            torch,
            args.mesh,
            args.image,
            args.out_dir,
            args.prefix,
            args.preset,
            overrides,
            not args.no_remesh,
        )
        print(f"[run_paintpbr] finished in {time.time() - t0:.1f}s -> {args.out_dir}", flush=True)
        return 0
    finally:
        paint_mod.unload()


if __name__ == "__main__":
    raise SystemExit(main())
