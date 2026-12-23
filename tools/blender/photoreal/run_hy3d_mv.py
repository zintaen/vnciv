"""Run local Hunyuan3D-2mv (4-view shape generation) on Apple Silicon MPS / CPU.

Consumes 4 clean RGBA views {front, back/rear, left, right} and runs
tencent/Hunyuan3D-2mv (`hunyuan3d-dit-v2-mv`) using the cached local
Hunyuan3D-2.1 shape runtime (`hy3dshape`) and compatibility patches.
"""
from __future__ import annotations

import argparse
import gc
import importlib
import json
import os
import sys
import time
import types
from pathlib import Path

# Must be set BEFORE importing torch anywhere so MPS fallback and unified
# memory allocation limits take effect cleanly on Apple Silicon 32 GB hosts.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("PYTORCH_MPS_HIGH_WATERMARK_RATIO", "0.0")


VARIANT_SUBDIRS = {
    "base": "hunyuan3d-dit-v2-mv",
    "fast": "hunyuan3d-dit-v2-mv-fast",
    "turbo": "hunyuan3d-dit-v2-mv-turbo",
}
VARIANT_DEFAULT_STEPS = {
    "base": 30,
    "fast": 15,
    "turbo": 7,
}


def _find_hy3d_dir(explicit: Path | None) -> Path:
    if explicit:
        return explicit.expanduser().resolve()
    env = os.environ.get("HY3D_DIR")
    if env:
        return Path(env).expanduser().resolve()
    return (Path.home() / ".local/share/vnciv-3dgen/hunyuan3d").resolve()


def _register_hy3dgen_aliases() -> None:
    """Expose `hy3dshape` under legacy `hy3dgen.shapegen` module paths used by 2mv config.yaml."""
    hy3dshape = importlib.import_module("hy3dshape")
    hy3dgen = sys.modules.setdefault("hy3dgen", types.ModuleType("hy3dgen"))
    hy3dgen.shapegen = hy3dshape
    sys.modules["hy3dgen.shapegen"] = hy3dshape
    for sub in ("models", "preprocessors", "schedulers", "pipelines", "utils"):
        mod = importlib.import_module(f"hy3dshape.{sub}")
        sys.modules[f"hy3dgen.shapegen.{sub}"] = mod
    # Also ensure subpackages referenced directly inside config/target resolve
    for deep in ("models.autoencoders", "models.denoisers", "models.conditioner"):
        mod = importlib.import_module(f"hy3dshape.{deep}")
        sys.modules[f"hy3dgen.shapegen.{deep}"] = mod


def _empty_device_cache(torch_mod) -> None:
    gc.collect()
    if hasattr(torch_mod, "mps") and torch_mod.backends.mps.is_available():
        torch_mod.mps.empty_cache()
    elif torch_mod.cuda.is_available():
        torch_mod.cuda.empty_cache()


def _resolve_4views(args_or_job: dict, views_dir: Path | None) -> dict[str, Path]:
    """Resolve {front, back, left, right} PNG paths from explicit keys or views_dir."""
    explicit = args_or_job.get("views") or {}
    mapping = {}
    candidates = {
        "front": ("front", "front.png"),
        "back": ("back", "rear", "back.png", "rear.png"),
        "left": ("left", "left.png"),
        "right": ("right", "right.png"),
    }
    for target_key, keys in candidates.items():
        p: Path | None = None
        for k in keys:
            if not k.endswith(".png"):
                val = args_or_job.get(k) or explicit.get(k)
                if val:
                    p = Path(val)
                    break
        if p is None and views_dir is not None:
            for fname in keys:
                if fname.endswith(".png"):
                    cand = views_dir / fname
                    if cand.exists():
                        p = cand
                        break
        if p is None or not p.exists():
            raise FileNotFoundError(
                f"Missing 2mv view '{target_key}' (checked {keys} in {views_dir})"
            )
        mapping[target_key] = p
    return mapping


def _patch_consistency_scheduler_timestep_lookup(torch_mod) -> bool:
    """Apply nearest-timestep fallback to ConsistencyFlowMatchEulerDiscreteScheduler (`mv-turbo`)."""
    try:
        from hy3dshape import schedulers
    except Exception as e:
        print(f"[compat] consistency scheduler patch skipped ({type(e).__name__}: {e})", flush=True)
        return False

    target = getattr(schedulers, "ConsistencyFlowMatchEulerDiscreteScheduler", None)
    if target is None or not hasattr(target, "index_for_timestep"):
        print("[compat] consistency scheduler patch skipped: unexpected upstream layout", flush=True)
        return False
    if getattr(target.index_for_timestep, "_hy3d_patched", False):
        return True

    original = target.index_for_timestep

    def index_for_timestep(self, timestep, schedule_timesteps=None):
        try:
            return original(self, timestep, schedule_timesteps)
        except IndexError:
            steps = self.timesteps if schedule_timesteps is None else schedule_timesteps
            if steps is None or len(steps) == 0:
                raise
            t = timestep
            if isinstance(t, torch_mod.Tensor):
                t = t.to(steps.device)
            idx = int(torch_mod.argmin((steps - t).abs()).item())
            print(
                f"[compat] consistency scheduler: timestep {float(t):g} had no exact match; "
                f"using nearest index {idx} ({float(steps[idx]):g})",
                flush=True,
            )
            return idx

    index_for_timestep._hy3d_patched = True
    target.index_for_timestep = index_for_timestep
    return True


def _load_mv_pipeline(hy_dir: Path, weights_dir: Path, variant: str = "base"):
    import backend as backend_mod
    import compat_patches
    import torch

    b = backend_mod.detect()
    compat_patches.apply(b)

    repo_dir = hy_dir / "Hunyuan3D-2.1"
    sys.path.insert(0, str(repo_dir))
    sys.path.insert(0, str(repo_dir / "hy3dshape"))

    _register_hy3dgen_aliases()
    compat_patches.patch_scheduler_timestep_lookup()
    _patch_consistency_scheduler_timestep_lookup(torch)

    from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline

    sub_name = VARIANT_SUBDIRS[variant]
    sub_dir = weights_dir / sub_name
    if not sub_dir.is_dir():
        if variant == "base" and (weights_dir / "config.yaml").is_file():
            sub_dir = weights_dir
        else:
            raise FileNotFoundError(
                f"Missing Hunyuan3D-2mv '{variant}' weights directory: {sub_dir}"
            )
    cfg_path = sub_dir / "config.yaml"
    ckpt_path = sub_dir / "model.fp16.safetensors"
    if not cfg_path.is_file() or not ckpt_path.is_file():
        raise FileNotFoundError(
            f"Missing Hunyuan3D-2mv '{variant}' weights in {sub_dir} "
            f"(expected config.yaml + model.fp16.safetensors)"
        )

    print(
        f"[run_hy3d_mv] loading variant={variant} ({sub_dir.name}/{ckpt_path.name}) "
        f"on backend={b.kind} device={b.device} dtype={b.dtype}",
        flush=True,
    )
    pipe = Hunyuan3DDiTFlowMatchingPipeline.from_single_file(
        str(ckpt_path),
        str(cfg_path),
        use_safetensors=True,
        device=b.device,
        dtype=b.dtype,
    )
    # Upstream .to() does NOT return self; move components explicitly and match dtype.
    if hasattr(pipe, "to"):
        try:
            pipe.to(b.device)
        except Exception:
            pass
    for attr in ("model", "vae", "conditioner"):
        mod = getattr(pipe, attr, None)
        if mod is not None and hasattr(mod, "to"):
            mod.to(device=b.device, dtype=b.dtype if attr != "conditioner" else None)
    return pipe, b, torch


def _run_one(
    pipe,
    torch_mod,
    view_paths: dict[str, Path],
    out_glb: Path,
    steps: int,
    guidance: float,
    octree: int,
    num_chunks: int,
    seed: int,
) -> float:
    from PIL import Image
    import trimesh

    t0 = time.time()
    images = {k: Image.open(p).convert("RGBA") for k, p in view_paths.items()}
    gen = torch_mod.Generator(device="cpu").manual_seed(int(seed))
    with torch_mod.inference_mode():
        result = pipe(
            image=images,
            num_inference_steps=int(steps),
            guidance_scale=float(guidance),
            octree_resolution=int(octree),
            num_chunks=int(num_chunks),
            output_type="trimesh",
            generator=gen,
        )
    mesh = result[0] if isinstance(result, (list, tuple)) else result
    if isinstance(mesh, (list, tuple)):
        mesh = mesh[0]
    if not isinstance(mesh, trimesh.Trimesh):
        mesh = getattr(mesh, "mesh", mesh)
    if len(mesh.vertices) == 0 or len(mesh.faces) == 0:
        raise RuntimeError(f"Hunyuan3D-2mv produced empty mesh for {out_glb}")

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    mesh.export(str(out_glb))
    dt = time.time() - t0
    print(
        f"[run_hy3d_mv] saved {out_glb} "
        f"({len(mesh.vertices):,} verts, {len(mesh.faces):,} faces) in {dt:.1f}s",
        flush=True,
    )
    _empty_device_cache(torch_mod)
    return dt


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--views-dir", type=Path, default=None, help="Directory containing front/back(or rear)/left/right.png")
    ap.add_argument("--front", type=Path, default=None)
    ap.add_argument("--back", "--rear", dest="back", type=Path, default=None)
    ap.add_argument("--left", type=Path, default=None)
    ap.add_argument("--right", type=Path, default=None)
    ap.add_argument("--out-dir", type=Path, default=None)
    ap.add_argument("--out-name", default="shape_mv.glb")
    ap.add_argument("--batch-json", type=Path, default=None, help="JSON list of {id, views_dir/views, out_dir, out_name?}")
    ap.add_argument("--hy3d-dir", type=Path, default=None)
    ap.add_argument("--weights-dir", type=Path, default=None)
    ap.add_argument("--variant", default="base", choices=("base", "fast", "turbo"))
    ap.add_argument("--steps", type=int, default=None)
    ap.add_argument("--guidance", type=float, default=5.0)
    ap.add_argument("--octree", type=int, default=256)
    ap.add_argument("--num-chunks", type=int, default=8000)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--overwrite", action="store_true")
    args = ap.parse_args()

    default_steps = VARIANT_DEFAULT_STEPS[args.variant] if args.steps is None else int(args.steps)

    hy_dir = _find_hy3d_dir(args.hy3d_dir)
    if not hy_dir.is_dir():
        raise SystemExit(f"Hunyuan3D directory not found: {hy_dir}")
    weights_dir = (
        args.weights_dir.expanduser().resolve()
        if args.weights_dir
        else (hy_dir / "weights" / "Hunyuan3D-2mv")
    )

    sys.path.insert(0, str(hy_dir))
    pipe, _b, torch_mod = _load_mv_pipeline(hy_dir, weights_dir, variant=args.variant)

    if args.batch_json:
        jobs = json.loads(args.batch_json.read_text(encoding="utf-8"))
        for idx, job in enumerate(jobs, 1):
            out_dir = Path(job["out_dir"])
            out_glb = out_dir / job.get("out_name", args.out_name)
            jid = job.get("id", out_dir.name)
            if not args.overwrite and out_glb.exists() and out_glb.stat().st_size > 10000:
                print(f"[run_hy3d_mv] [{idx}/{len(jobs)}] skip cached {jid}", flush=True)
                continue
            vdir = Path(job["views_dir"]) if job.get("views_dir") else None
            view_paths = _resolve_4views(job, vdir)
            print(f"[run_hy3d_mv] [{idx}/{len(jobs)}] generating {jid}...", flush=True)
            _run_one(
                pipe,
                torch_mod,
                view_paths,
                out_glb,
                steps=job.get("steps", default_steps),
                guidance=job.get("guidance", args.guidance),
                octree=job.get("octree", args.octree),
                num_chunks=job.get("num_chunks", args.num_chunks),
                seed=job.get("seed", args.seed),
            )
        return 0

    if not args.out_dir:
        raise SystemExit("--out-dir is required unless --batch-json is specified")
    spec = {
        "front": str(args.front) if args.front else None,
        "back": str(args.back) if args.back else None,
        "left": str(args.left) if args.left else None,
        "right": str(args.right) if args.right else None,
    }
    view_paths = _resolve_4views(spec, args.views_dir)
    _run_one(
        pipe,
        torch_mod,
        view_paths,
        args.out_dir / args.out_name,
        steps=default_steps,
        guidance=args.guidance,
        octree=args.octree,
        num_chunks=args.num_chunks,
        seed=args.seed,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
