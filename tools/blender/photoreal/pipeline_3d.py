"""Unified 4-Backend 3D Pipeline Orchestrator (Hy3D-2.1, Hy3D-2mv, PaintPBR, TRELLIS.2).

Enforces strict single-process MPS GPU serialization via a POSIX file lock on
`~/.local/share/vnciv-3dgen/.mps_gpu.lock` so 32 GB Apple Silicon hosts never OOM
from concurrent Metal diffusion allocations.

Stages:
  refs      -> Wikimedia Commons CC0/PD/CC-BY multi-angle fetcher (`fetch_refs.py`)
  sheets    -> Headless Blender 1200x800 6-view studio sheet renderer (`render_6view_sheets.py`)
  shape_mv  -> Hunyuan3D-2mv 4-view shape generation (`run_hy3d_mv.py`)
  shape_21  -> Hunyuan3D-2.1 single-view fallback (`run_hy3d.py`)
  paintpbr  -> Hunyuan3D-PaintPBR PBR Albedo/Metallic/Roughness (`run_paintpbr.py`)
  trellis   -> TRELLIS.2 MIT single-image PBR 3D (`run_trellis.py`)
  integrate -> Blender 6-view + PaintPBR + Hard-Surface vehicle export (`integrate_vehicles.py`)
"""
from __future__ import annotations

import argparse
import contextlib
import fcntl
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PHOTOREAL_DIR = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "interim" / "photoreal_3d" / "raw"
INPUTS_DIR = ROOT / "data" / "interim" / "photoreal_3d" / "inputs"

V3D_ROOT = Path(os.environ.get("VNCIV_3DGEN_DIR", Path.home() / ".local/share/vnciv-3dgen"))
HY3D_VENV_PY = V3D_ROOT / "venv" / "bin" / "python"
TRELLIS_VENV_PY = V3D_ROOT / "venv-trellis" / "bin" / "python"
GPU_LOCK_PATH = V3D_ROOT / ".mps_gpu.lock"

HERO_IDS = ("car_mazda_3", "car_vinfast_vf3", "yamaha_exciter")


@contextlib.contextmanager
def mps_gpu_lock():
    """Serialize heavy MPS GPU inference jobs across processes."""
    GPU_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(GPU_LOCK_PATH, "w", encoding="utf-8") as lock_f:
        print(f"[pipeline_3d] acquiring MPS GPU lock ({GPU_LOCK_PATH})...", flush=True)
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)
            print("[pipeline_3d] released MPS GPU lock", flush=True)


def _run(cmd: list[str], extra_env: dict[str, str] | None = None) -> None:
    env = dict(os.environ)
    if extra_env:
        env.update(extra_env)
    print(f"[pipeline_3d] $ {' '.join(cmd)}", flush=True)
    subprocess.run(cmd, cwd=str(ROOT), env=env, check=True)


def _hero_image(vdir: Path) -> Path:
    for name in ("hero_34.png", "left.png", "front.png"):
        p = vdir / name
        if p.exists():
            return p
    raise FileNotFoundError(f"No hero/ortho view PNG in {vdir}")


def run_shape_mv(
    ids: list[str],
    overwrite: bool = False,
    steps: int | None = None,
    variant: str = "base",
) -> None:
    jobs = [
        {
            "id": vid,
            "views_dir": str(INPUTS_DIR / vid),
            "out_dir": str(RAW_DIR / vid),
            **({"steps": int(steps)} if steps is not None else {}),
        }
        for vid in ids
    ]
    with tempfile.TemporaryDirectory(prefix="p3d_mv_") as tmp:
        jp = Path(tmp) / "jobs.json"
        jp.write_text(json.dumps(jobs, indent=2), encoding="utf-8")
        cmd = [
            str(HY3D_VENV_PY), str(PHOTOREAL_DIR / "run_hy3d_mv.py"),
            "--batch-json", str(jp), "--variant", variant,
        ]
        if steps is not None:
            cmd.extend(["--steps", str(steps)])
        if overwrite:
            cmd.append("--overwrite")
        with mps_gpu_lock():
            _run(cmd)


def run_shape_21(ids: list[str], steps: int = 30) -> None:
    jobs = [
        {"id": vid, "image": str(_hero_image(INPUTS_DIR / vid)), "out_dir": str(RAW_DIR / vid)}
        for vid in ids
    ]
    with tempfile.TemporaryDirectory(prefix="p3d_21_") as tmp:
        jp = Path(tmp) / "jobs.json"
        jp.write_text(json.dumps(jobs, indent=2), encoding="utf-8")
        cmd = [
            str(HY3D_VENV_PY), str(PHOTOREAL_DIR / "run_hy3d.py"),
            "--batch-json", str(jp), "--steps", str(steps), "--skip-texture",
        ]
        with mps_gpu_lock():
            _run(cmd)


def run_paintpbr(ids: list[str], mesh_name: str = "shape_mv.glb", preset: str = "safe", overwrite: bool = False) -> None:
    jobs = []
    for vid in ids:
        mesh_p = RAW_DIR / vid / mesh_name
        if not mesh_p.exists():
            mesh_p = RAW_DIR / vid / "shape.glb"
        jobs.append({
            "id": vid,
            "mesh": str(mesh_p),
            "image": str(_hero_image(INPUTS_DIR / vid)),
            "out_dir": str(RAW_DIR / vid),
            "prefix": "paintpbr",
        })
    with tempfile.TemporaryDirectory(prefix="p3d_pb_") as tmp:
        jp = Path(tmp) / "jobs.json"
        jp.write_text(json.dumps(jobs, indent=2), encoding="utf-8")
        cmd = [
            str(HY3D_VENV_PY), str(PHOTOREAL_DIR / "run_paintpbr.py"),
            "--batch-json", str(jp), "--preset", preset,
        ]
        if overwrite:
            cmd.append("--overwrite")
        with mps_gpu_lock():
            _run(cmd)


def run_trellis(ids: list[str], pipeline_type: str = "512", tex_size: int = 2048, overwrite: bool = False) -> None:
    jobs = [
        {
            "id": vid,
            "image": str(_hero_image(INPUTS_DIR / vid)),
            "out_dir": str(RAW_DIR / vid),
            "out_name": "trellis.glb",
            "pipeline_type": pipeline_type,
            "texture_size": tex_size,
        }
        for vid in ids
    ]
    with tempfile.TemporaryDirectory(prefix="p3d_tr_") as tmp:
        jp = Path(tmp) / "jobs.json"
        jp.write_text(json.dumps(jobs, indent=2), encoding="utf-8")
        cmd = [
            str(TRELLIS_VENV_PY), str(PHOTOREAL_DIR / "run_trellis.py"),
            "--batch-json", str(jp), "--pipeline-type", pipeline_type, "--texture-size", str(tex_size),
        ]
        if overwrite:
            cmd.append("--overwrite")
        with mps_gpu_lock():
            _run(cmd)


def run_integrate(
    ids: list[str],
    mesh_source: str = "auto",
    use_paintpbr: bool = True,
    out_dir: Path | None = None,
    albedo_size: int = 2048,
    map_size: int = 2048,
    debug_tag: str | None = None,
    workers: int = 8,
) -> None:
    cmd = [
        sys.executable,
        str(PHOTOREAL_DIR / "integrate_vehicles.py"),
        "--ids", *ids,
        "--mesh-source", mesh_source,
        "--albedo-size", str(albedo_size),
        "--map-size", str(map_size),
        "--workers", str(int(workers)),
    ]
    if not use_paintpbr:
        cmd.append("--no-paintpbr")
    if out_dir:
        cmd.extend(["--out-dir", str(out_dir)])
    if debug_tag:
        cmd.extend(["--debug-tag", debug_tag])
    _run(cmd)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--stage",
        default="hybrid",
        choices=("refs", "sheets", "shape_mv", "shape_21", "paintpbr", "trellis", "integrate", "hybrid", "ab"),
    )
    ap.add_argument("--ids", nargs="+", default=list(HERO_IDS))
    ap.add_argument("--mesh-source", default="auto", choices=("auto", "hy3d_mv", "hy3d_21", "trellis"))
    ap.add_argument(
        "--mv-variant",
        default=os.environ.get("HY3D_MV_VARIANT", "base"),
        choices=("base", "fast", "turbo"),
    )
    ap.add_argument("--paintpbr-preset", default="safe", choices=("safe", "low", "normal"))
    ap.add_argument("--trellis-type", default="512", choices=("512", "1024", "1024_cascade"))
    ap.add_argument("--steps", type=int, default=None)
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--out-dir", type=Path, default=None)
    ap.add_argument("--overwrite", action="store_true")
    args = ap.parse_args()

    if args.stage == "refs":
        _run([sys.executable, str(PHOTOREAL_DIR / "fetch_refs.py"), "--heroes"])
    elif args.stage == "sheets":
        for vid in args.ids:
            model_p = ROOT / "web" / "assets" / "game" / "vehicles" / f"veh-{vid}.glb.gz"
            if not model_p.exists():
                model_p = RAW_DIR / vid / "shape_mv.glb"
            _run([
                sys.executable, str(PHOTOREAL_DIR / "render_6view_sheets.py"),
                "--model", str(model_p), "--domain", "vehicle", "--id", vid,
            ])
    elif args.stage == "shape_mv":
        run_shape_mv(args.ids, overwrite=args.overwrite, steps=args.steps, variant=args.mv_variant)
    elif args.stage == "shape_21":
        run_shape_21(args.ids, steps=30 if args.steps is None else args.steps)
    elif args.stage == "paintpbr":
        run_paintpbr(args.ids, preset=args.paintpbr_preset, overwrite=args.overwrite)
    elif args.stage == "trellis":
        run_trellis(args.ids, pipeline_type=args.trellis_type, overwrite=args.overwrite)
    elif args.stage == "integrate":
        run_integrate(args.ids, mesh_source=args.mesh_source, out_dir=args.out_dir, workers=args.workers)
    elif args.stage == "hybrid":
        run_shape_mv(args.ids, overwrite=args.overwrite, steps=args.steps, variant=args.mv_variant)
        run_paintpbr(args.ids, preset=args.paintpbr_preset, overwrite=args.overwrite)
        run_integrate(
            args.ids, mesh_source="hy3d_mv", use_paintpbr=True,
            out_dir=args.out_dir, workers=args.workers,
        )
    elif args.stage == "ab":
        ab_root = ROOT / "data" / "interim" / "photoreal_3d" / "ab_benchmark"
        run_integrate(args.ids, mesh_source="hy3d_21", use_paintpbr=False, out_dir=ab_root / "hy3d_21", debug_tag="ab_21", workers=args.workers)
        run_integrate(args.ids, mesh_source="hy3d_mv", use_paintpbr=True, out_dir=ab_root / "hybrid_mv", debug_tag="ab_mv", workers=args.workers)
        run_integrate(args.ids, mesh_source="trellis", use_paintpbr=False, out_dir=ab_root / "trellis", debug_tag="ab_tr", workers=args.workers)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
