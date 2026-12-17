"""Run local Hunyuan3D-2.1 (Apple Silicon MPS / GPU / CPU) on a clean RGBA hero image to output textured PBR GLB."""
from __future__ import annotations

import argparse
import os
import shutil
import sys
import time
from pathlib import Path


def _find_hy3d_dir(explicit: Path | None) -> Path:
    if explicit:
        return explicit.expanduser().resolve()
    env = os.environ.get("HY3D_DIR")
    if env:
        return Path(env).expanduser().resolve()
    return (Path.home() / ".local/share/vnciv-3dgen/hunyuan3d").resolve()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--image", default=None, type=Path, help="Clean RGBA hero image")
    ap.add_argument("--out-dir", default=None, type=Path, help="Directory for shape.glb, textured.glb, and PNG maps")
    ap.add_argument("--batch-json", default=None, type=Path, help="JSON list of {id, image, out_dir} shape jobs to run in one model session")
    ap.add_argument("--hy3d-dir", type=Path, default=None, help="Path to local hunyuan3d-2.1-mac-rocm checkout")
    ap.add_argument("--steps", type=int, default=30)
    ap.add_argument("--guidance", type=float, default=5.0)
    ap.add_argument("--octree", type=int, default=256)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--tex-preset", default="safe", choices=("safe", "low", "normal"))
    ap.add_argument("--tex-views", type=int, default=6)
    ap.add_argument("--tex-res", type=int, default=256)
    ap.add_argument("--skip-texture", action="store_true")
    args = ap.parse_args()

    hy_dir = _find_hy3d_dir(args.hy3d_dir)
    if not hy_dir.is_dir():
        raise SystemExit(f"Hunyuan3D directory not found: {hy_dir}")

    os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
    os.environ.setdefault("PYTORCH_MPS_HIGH_WATERMARK_RATIO", "0.0")
    sys.path.insert(0, str(hy_dir))

    import json as _json
    import backend as backend_mod
    import gradio_app
    import paint
    import torch
    from PIL import Image

    b = backend_mod.detect()
    print(f"[run_hy3d] backend={b.kind} device={b.device} dtype={b.dtype} raster={b.raster}", flush=True)

    if args.batch_json:
        jobs = _json.loads(args.batch_json.read_text(encoding="utf-8"))
        for idx, job in enumerate(jobs, 1):
            out_d = Path(job["out_dir"])
            shape_dst = out_d / "shape.glb"
            if shape_dst.exists() and shape_dst.stat().st_size > 10000:
                print(f"[run_hy3d] [{idx}/{len(jobs)}] skip cached {job.get('id', out_d.name)}", flush=True)
                continue
            out_d.mkdir(parents=True, exist_ok=True)
            img_p = Path(job["image"])
            img = Image.open(img_p).convert("RGBA")
            t0 = time.time()
            print(f"[run_hy3d] [{idx}/{len(jobs)}] generating {job.get('id', out_d.name)} from {img_p.name}...", flush=True)
            raw_glb, mesh_state, shape_log, _ = gradio_app.generate_3d(
                img, True, args.steps, args.guidance, args.octree, args.seed, False, "en"
            )
            dt = time.time() - t0
            if not raw_glb or not mesh_state:
                print(f"[run_hy3d] FAILED {job.get('id', out_d.name)}: {shape_log}", file=sys.stderr, flush=True)
            else:
                shutil.copy2(raw_glb, shape_dst)
                print(f"[run_hy3d] [{idx}/{len(jobs)}] {job.get('id', out_d.name)} finished in {dt:.1f}s -> {shape_dst}", flush=True)
            if hasattr(torch, "mps") and torch.backends.mps.is_available():
                torch.mps.empty_cache()
        return 0

    if not args.image or not args.out_dir:
        raise SystemExit("--image and --out-dir are required unless --batch-json is specified")

    args.out_dir.mkdir(parents=True, exist_ok=True)
    img = Image.open(args.image).convert("RGBA")
    t0 = time.time()
    raw_glb, mesh_state, shape_log, _ = gradio_app.generate_3d(
        img, True, args.steps, args.guidance, args.octree, args.seed, False, "en"
    )
    print(f"[run_hy3d] shape finished in {time.time() - t0:.1f}s -> {raw_glb}", flush=True)
    if not raw_glb or not mesh_state:
        print(shape_log, file=sys.stderr)
        return 1

    shape_dst = args.out_dir / "shape.glb"
    shutil.copy2(raw_glb, shape_dst)

    if args.skip_texture:
        return 0

    ok, reason = paint.availability()
    if not ok:
        raise SystemExit(f"Paint pipeline unavailable: {reason}")

    safe, why = paint.attention_preflight(b, args.tex_views, args.tex_res)
    if not safe:
        raise SystemExit(f"Attention preflight refused ({args.tex_views} views @ {args.tex_res}px): {why}")

    gradio_app.unload_shape_pipeline()
    if hasattr(torch, "mps") and torch.backends.mps.is_available():
        torch.mps.empty_cache()

    t1 = time.time()
    tex_path, gallery, _tex_state, tex_log = gradio_app.texture_3d_handler(
        mesh_state,
        img,
        args.tex_preset,
        args.tex_views,
        args.tex_res,
        "auto",
        True,
        "en",
        str(shape_dst),
    )
    print(f"[run_hy3d] texture finished in {time.time() - t1:.1f}s -> {tex_path}", flush=True)
    if not tex_path:
        print(tex_log, file=sys.stderr)
        return 1

    tex_p = Path(tex_path)
    out_glb = args.out_dir / "textured.glb"
    if tex_p.suffix.lower() != ".glb":
        glb_candidate = tex_p.with_suffix(".glb")
        if glb_candidate.exists():
            tex_p = glb_candidate
    shutil.copy2(tex_p, out_glb)
    # Copy sidecar textures if present next to obj/glb
    for side in tex_p.parent.glob(f"{tex_p.stem}*"):
        if side.suffix.lower() in (".png", ".jpg", ".webp", ".mtl"):
            shutil.copy2(side, args.out_dir / side.name)
    print(f"[run_hy3d] saved {out_glb}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
