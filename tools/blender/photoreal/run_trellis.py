"""Run local TRELLIS.2 (MIT, Apple Silicon MPS / CPU sparse fallback) to output PBR GLB.

Exact MPS / CPU sparse execution path on M-series macOS without CUDA / MetalToolchain:
  - Environment: PYTORCH_ENABLE_MPS_FALLBACK=1, PYTORCH_MPS_HIGH_WATERMARK_RATIO=0.0,
    ATTN_BACKEND=sdpa, SPARSE_ATTN_BACKEND=sdpa, SPARSE_CONV_BACKEND=none.
  - Sparse 3D convolutions: pure-PyTorch `conv_none` backend from trellis-mac.
  - Sparse/dense attention: PyTorch SDPA (`scaled_dot_product_attention`) with padded
    ragged sequence batching; Metal unsupported ops (`segment_reduce`, etc.) fall back
    automatically to CPU via `PYTORCH_ENABLE_MPS_FALLBACK=1`.
  - Dual-grid mesh decode: pure-Python `o_voxel_override_convert.flexible_dual_grid_to_mesh`
    stub instead of Metal/CUDA native `cumesh` / `o_voxel.convert`.
  - PBR texture bake: `fast_simplification` + `xatlas` UV unwrap + vectorized numpy UV
    rasterizer + `scipy.spatial.cKDTree` inverse-distance voxel attribute lookup,
    producing albedo, metallic, roughness, ORM maps, and valid glTF-2.0 GLB (`metallicFactor=1.0`,
    `roughnessFactor=1.0`).
  - Ungated weights patch: redirects `facebook/dinov3-vitl16-pretrain-lvd1689m` to the
    ungated `camenduru/dinov3-vitl16-pretrain-lvd1689m` mirror and keeps `BiRefNet` lazy
    on `ZhengPeng7/BiRefNet` so pre-cutout RGBA inputs need no HF token or `RMBG-2.0`.
"""
from __future__ import annotations

import argparse
import gc
import json
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("PYTORCH_MPS_HIGH_WATERMARK_RATIO", "0.0")
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
os.environ.setdefault("ATTN_BACKEND", "sdpa")
os.environ.setdefault("SPARSE_ATTN_BACKEND", "sdpa")
os.environ.setdefault("SPARSE_CONV_BACKEND", "none")

SPARSE_PATH_DOC = {
    "sparse_conv_backend": "none (trellis-mac pure-PyTorch conv_none fallback)",
    "attn_backend": "sdpa (PyTorch scaled_dot_product_attention)",
    "sparse_attn_backend": "sdpa (ragged-batch padded SDPA)",
    "mesh_extract": "stubs/o_voxel_override_convert.flexible_dual_grid_to_mesh (pure-Python)",
    "texture_baker": "xatlas + numpy rasterizer + scipy.spatial.cKDTree (CPU, no MetalToolchain needed)",
    "mps_fallback": "PYTORCH_ENABLE_MPS_FALLBACK=1 for segment_reduce & sparse index ops",
    "dinov3_repo": "camenduru/dinov3-vitl16-pretrain-lvd1689m (ungated drop-in mirror)",
}


def _find_trellis_dir(explicit: Path | None) -> Path:
    if explicit:
        return explicit.expanduser().resolve()
    env = os.environ.get("TRELLIS_MAC_DIR")
    if env:
        return Path(env).expanduser().resolve()
    return (Path.home() / ".local/share/vnciv-3dgen/trellis2/trellis-mac").resolve()


def _install_ungated_patches(trellis_dir: Path, pipeline_type: str) -> None:
    """Redirect gated HF model IDs and skip unused 1024 checkpoints in 512 mode."""
    from trellis2.modules import image_feature_extractor
    from trellis2.pipelines import base as pipe_base
    from trellis2.pipelines import rembg as rembg_pkg

    import torch.nn.functional as F

    orig_dinov3_init = image_feature_extractor.DinoV3FeatureExtractor.__init__

    def _patched_dinov3_init(self, model_name: str, image_size: int = 512):
        if model_name == "facebook/dinov3-vitl16-pretrain-lvd1689m":
            model_name = "camenduru/dinov3-vitl16-pretrain-lvd1689m"
        return orig_dinov3_init(self, model_name, image_size=image_size)

    def _patched_extract_features(self, image):
        image = image.to(self.model.embeddings.patch_embeddings.weight.dtype)
        hidden_states = self.model.embeddings(image, bool_masked_pos=None)
        if hasattr(self.model, "rope_embeddings"):
            position_embeddings = self.model.rope_embeddings(image)
            layers = (
                self.model.model.layer
                if hasattr(self.model, "model") and hasattr(self.model.model, "layer")
                else self.model.layer
            )
            for layer_module in layers:
                hidden_states = layer_module(hidden_states, position_embeddings=position_embeddings)
        else:
            # transformers 5.x uses rotary_emb + self.model(hidden_states, position_embeddings=...)
            position_embeddings = self.model.rotary_emb(image)
            enc_out = self.model.model(hidden_states, position_embeddings=position_embeddings)
            hidden_states = enc_out.last_hidden_state if hasattr(enc_out, "last_hidden_state") else enc_out[0]
        return F.layer_norm(hidden_states, hidden_states.shape[-1:])

    image_feature_extractor.DinoV3FeatureExtractor.__init__ = _patched_dinov3_init
    image_feature_extractor.DinoV3FeatureExtractor.extract_features = _patched_extract_features

    class _LazyBiRefNet:
        def __init__(self, model_name: str = "ZhengPeng7/BiRefNet"):
            if model_name == "briaai/RMBG-2.0":
                model_name = "ZhengPeng7/BiRefNet"
            self.model_name = model_name
            self._inner = None

        def _ensure(self):
            if self._inner is None:
                from trellis2.pipelines.rembg.BiRefNet import BiRefNet
                self._inner = BiRefNet(self.model_name)
            return self._inner

        def to(self, device):
            if self._inner is not None:
                self._inner.to(device)
            return self

        def cpu(self):
            if self._inner is not None:
                self._inner.cpu()

        def __call__(self, image):
            return self._ensure()(image)

    rembg_pkg.BiRefNet = _LazyBiRefNet

    # In 512 mode, avoid downloading or loading the 5.16 GB 1024-resolution checkpoints.
    if pipeline_type == "512":
        from trellis2.pipelines import trellis2_image_to_3d
        cls = trellis2_image_to_3d.Trellis2ImageTo3DPipeline
        cls.model_names_to_load = [
            name for name in cls.model_names_to_load
            if not name.endswith("_1024")
        ]


def _clean_for_unwrap(verts, faces):
    """Merge duplicate verts, drop degenerate faces, and prune tiny noisy shards."""
    import numpy as np
    import trimesh

    tm = trimesh.Trimesh(vertices=np.asarray(verts, dtype=np.float32), faces=np.asarray(faces, dtype=np.int64), process=True)
    tm.update_faces(tm.nondegenerate_faces())
    tm.update_faces(tm.unique_faces())
    tm.remove_unreferenced_vertices()
    if len(tm.faces) > 5000:
        parts = [p for p in tm.split(only_watertight=False) if len(p.faces) >= 32]
        if parts:
            tm = trimesh.util.concatenate(parts)
            tm.remove_unreferenced_vertices()
    if not tm.is_winding_consistent:
        trimesh.repair.fix_winding(tm)
        trimesh.repair.fix_normals(tm, multibody=True)
    return np.asarray(tm.vertices, dtype=np.float32), np.asarray(tm.faces, dtype=np.int32)


def _fast_uv_unwrap(verts, faces, tex_size: int):
    """Run xatlas with non-blocking PackOptions (bilinear/bruteForce off)."""
    import numpy as np
    import xatlas

    atlas = xatlas.Atlas()
    atlas.add_mesh(verts, faces)
    co = xatlas.ChartOptions()
    co.max_iterations = 1
    co.fix_winding = False
    po = xatlas.PackOptions()
    po.resolution = min(1024, int(tex_size))
    po.padding = max(2, int(tex_size) // 512)
    po.bilinear = False
    po.bruteForce = False
    atlas.generate(chart_options=co, pack_options=po)
    vmapping, indices, uvs = atlas[0]
    new_verts = np.asarray(verts, dtype=np.float32)[vmapping]
    new_faces = np.asarray(indices, dtype=np.int32)
    uvs = np.asarray(uvs, dtype=np.float32)
    return new_verts, new_faces, uvs


def _bake_pbr_fixed(mesh_out, out_dir: Path, stem: str, tex_size: int, max_faces: int) -> None:
    """Bake TRELLIS.2 voxel attributes cleanly via KDTree with glTF-valid PBR factors."""
    import fast_simplification
    import numpy as np
    import trimesh
    from PIL import Image
    from scipy.ndimage import binary_dilation, uniform_filter
    from scipy.spatial import cKDTree
    from backends.texture_baker import _rasterize_uv_triangles

    verts = mesh_out.vertices.cpu().numpy()
    faces = mesh_out.faces.cpu().numpy()
    verts, faces = _clean_for_unwrap(verts, faces)
    if len(faces) > max_faces:
        ratio = 1.0 - (max_faces / len(faces))
        verts, faces = fast_simplification.simplify(verts, faces, ratio)
        verts, faces = _clean_for_unwrap(verts, faces)

    print(f"[run_trellis] xatlas unwrap ({len(verts):,} verts, {len(faces):,} faces)...", flush=True)
    new_verts, new_faces, uvs = _fast_uv_unwrap(verts, faces, tex_size)
    print(f"[run_trellis] rasterize & KDTree bake ({tex_size}x{tex_size})...", flush=True)

    coords_np = mesh_out.coords.cpu().float().numpy()
    attrs_np = mesh_out.attrs.cpu().float().numpy()
    origin_np = mesh_out.origin.cpu().float().numpy()
    vs = float(mesh_out.voxel_size)

    voxel_world = coords_np.astype(np.float32) * vs + origin_np + vs * 0.5
    tree = cKDTree(voxel_world)
    positions, mask = _rasterize_uv_triangles(new_verts, new_faces, uvs, tex_size)

    H = W = int(tex_size)
    base_color = np.zeros((H, W, 3), dtype=np.float32)
    metallic = np.zeros((H, W), dtype=np.float32)
    roughness = np.ones((H, W), dtype=np.float32) * 0.75

    ys, xs = np.where(mask)
    if len(ys) > 0:
        query_points = positions[ys, xs]
        dists, idxs = tree.query(query_points, k=8, workers=-1)
        max_dist = vs * 2.0
        eps = vs * 0.1
        w = 1.0 / (dists + eps)
        w[dists > max_dist] = 0.0
        wsum = w.sum(axis=1, keepdims=True)
        valid = (wsum > 0).squeeze()
        w = np.where(wsum > 0, w / np.maximum(wsum, 1e-10), 0.0)
        sampled = (attrs_np[idxs] * w[..., None]).sum(axis=1)

        base_color[ys[valid], xs[valid]] = np.clip(sampled[valid, 0:3], 0.0, 1.0)
        if attrs_np.shape[1] > 3:
            metallic[ys[valid], xs[valid]] = np.clip(sampled[valid, 3], 0.0, 1.0)
        if attrs_np.shape[1] > 4:
            roughness[ys[valid], xs[valid]] = np.clip(sampled[valid, 4], 0.0, 1.0)

        cur = np.zeros((H, W), dtype=bool)
        cur[ys[valid], xs[valid]] = True
        for _ in range(8):
            dil = binary_dilation(cur, iterations=1)
            fill = dil & ~cur
            if not fill.any():
                break
            den = uniform_filter(cur.astype(np.float32), size=3)
            ok = fill & (den > 1e-6)
            for ch in range(3):
                num = uniform_filter(np.where(cur, base_color[:, :, ch], 0.0), size=3)
                base_color[:, :, ch][ok] = num[ok] / den[ok]
            m_num = uniform_filter(np.where(cur, metallic, 0.0), size=3)
            r_num = uniform_filter(np.where(cur, roughness, 0.0), size=3)
            metallic[ok] = m_num[ok] / den[ok]
            roughness[ok] = r_num[ok] / den[ok]
            cur = dil

    albedo_u8 = (np.power(np.clip(base_color, 0.0, 1.0), 1.0 / 2.2) * 255.0).round().astype(np.uint8)
    rough_u8 = np.clip(roughness * 255.0, 0, 255).round().astype(np.uint8)
    metal_u8 = np.clip(metallic * 255.0, 0, 255).round().astype(np.uint8)

    orm_u8 = np.zeros((H, W, 3), dtype=np.uint8)
    orm_u8[:, :, 0] = 255
    orm_u8[:, :, 1] = rough_u8
    orm_u8[:, :, 2] = metal_u8

    out_dir.mkdir(parents=True, exist_ok=True)
    Image.fromarray(albedo_u8).save(out_dir / f"{stem}_albedo.png")
    Image.fromarray(metal_u8).save(out_dir / f"{stem}_metallic.png")
    Image.fromarray(rough_u8).save(out_dir / f"{stem}_roughness.png")
    Image.fromarray(orm_u8).save(out_dir / f"{stem}_orm.png")

    mat = trimesh.visual.material.PBRMaterial(
        name="TRELLIS2_PBR",
        baseColorTexture=Image.fromarray(albedo_u8),
        metallicRoughnessTexture=Image.fromarray(orm_u8),
        metallicFactor=1.0,
        roughnessFactor=1.0,
    )
    # TRELLIS.2 outputs Z-up; convert to glTF Y-up (+X, +Z, -Y) and compensate trimesh V-flip
    # so TEXCOORD_0 matches top-down rasterization rows (`py = v * (H - 1)`).
    verts_yup = np.column_stack([new_verts[:, 0], new_verts[:, 2], -new_verts[:, 1]]).astype(np.float32)
    uvs_export = np.column_stack([uvs[:, 0], 1.0 - uvs[:, 1]]).astype(np.float32)
    mesh = trimesh.Trimesh(vertices=verts_yup, faces=new_faces, process=False)
    mesh.visual = trimesh.visual.TextureVisuals(uv=uvs_export, material=mat)
    mesh.export(str(out_dir / f"{stem}.glb"))


def _run_one(
    pipeline,
    torch_mod,
    image_path: Path,
    out_dir: Path,
    out_name: str,
    pipeline_type: str,
    texture_size: int,
    steps: int | None,
    seed: int,
    max_faces: int,
    no_texture: bool,
) -> float:
    from PIL import Image
    import trimesh

    if not image_path.is_file():
        raise FileNotFoundError(f"Input image not found: {image_path}")

    out_dir.mkdir(parents=True, exist_ok=True)
    stem = Path(out_name).with_suffix("").name
    t0 = time.time()
    img = Image.open(image_path)
    sampler_overrides = {"steps": int(steps)} if steps else {}

    outputs = pipeline.run(
        img,
        seed=int(seed),
        pipeline_type=pipeline_type,
        sparse_structure_sampler_params=sampler_overrides,
        shape_slat_sampler_params=sampler_overrides,
        tex_slat_sampler_params=sampler_overrides,
    )
    mesh_out = outputs[0] if isinstance(outputs, list) else outputs
    verts = mesh_out.vertices.cpu().numpy()
    faces = mesh_out.faces.cpu().numpy()
    if verts.shape[0] == 0 or faces.shape[0] == 0:
        raise RuntimeError(f"TRELLIS.2 produced empty mesh for {image_path}")

    has_voxels = hasattr(mesh_out, "attrs") and mesh_out.attrs is not None
    if has_voxels and not no_texture:
        _bake_pbr_fixed(mesh_out, out_dir, stem, texture_size, max_faces)
    else:
        trimesh.Trimesh(vertices=verts, faces=faces).export(str(out_dir / f"{stem}.glb"))

    trimesh.Trimesh(vertices=verts, faces=faces).export(str(out_dir / f"{stem}.obj"))
    dt = time.time() - t0
    print(
        f"[run_trellis] saved {out_dir / f'{stem}.glb'} "
        f"({len(verts):,} verts, {len(faces):,} faces) in {dt:.1f}s",
        flush=True,
    )
    gc.collect()
    if hasattr(torch_mod, "mps") and torch_mod.backends.mps.is_available():
        torch_mod.mps.empty_cache()
    return dt


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--image", type=Path, default=None, help="Clean RGBA input image")
    ap.add_argument("--out-dir", type=Path, default=None)
    ap.add_argument("--out-name", default="trellis.glb")
    ap.add_argument("--batch-json", type=Path, default=None, help="JSON list of {id, image, out_dir, out_name?}")
    ap.add_argument("--trellis-dir", type=Path, default=None)
    ap.add_argument("--model-id", default="microsoft/TRELLIS.2-4B")
    ap.add_argument("--pipeline-type", default="512", choices=("512", "1024", "1024_cascade"))
    ap.add_argument("--texture-size", type=int, default=2048, choices=(512, 1024, 2048))
    ap.add_argument("--steps", type=int, default=None)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--max-faces", type=int, default=90000)
    ap.add_argument("--no-texture", action="store_true")
    ap.add_argument("--overwrite", action="store_true")
    ap.add_argument("--print-path-info", action="store_true")
    args = ap.parse_args()

    if args.print_path_info:
        print(json.dumps(SPARSE_PATH_DOC, indent=2))
        if not args.image and not args.batch_json:
            return 0

    trellis_dir = _find_trellis_dir(args.trellis_dir)
    if not (trellis_dir / "TRELLIS.2").is_dir():
        raise SystemExit(f"TRELLIS.2 directory not found under {trellis_dir}")

    sys.path.insert(0, str(trellis_dir))
    sys.path.insert(0, str(trellis_dir / "TRELLIS.2"))
    sys.path.append(str(trellis_dir / "stubs"))

    import torch
    _install_ungated_patches(trellis_dir, args.pipeline_type)

    from trellis2.pipelines.trellis2_image_to_3d import Trellis2ImageTo3DPipeline

    device = torch.device("mps") if torch.backends.mps.is_available() else torch.device("cpu")
    print(
        f"[run_trellis] device={device} pipeline={args.pipeline_type} "
        f"attn={os.environ['ATTN_BACKEND']} sparse_conv={os.environ['SPARSE_CONV_BACKEND']}",
        flush=True,
    )
    t0 = time.time()
    pipeline = Trellis2ImageTo3DPipeline.from_pretrained(args.model_id)
    pipeline.to(device)
    print(f"[run_trellis] model ready in {time.time() - t0:.1f}s", flush=True)

    if args.batch_json:
        jobs = json.loads(args.batch_json.read_text(encoding="utf-8"))
        for idx, job in enumerate(jobs, 1):
            out_dir = Path(job["out_dir"])
            out_name = job.get("out_name", args.out_name)
            marker = out_dir / out_name
            jid = job.get("id", out_dir.name)
            if not args.overwrite and marker.exists() and marker.stat().st_size > 10000:
                print(f"[run_trellis] [{idx}/{len(jobs)}] skip cached {jid}", flush=True)
                continue
            print(f"[run_trellis] [{idx}/{len(jobs)}] generating {jid}...", flush=True)
            _run_one(
                pipeline,
                torch,
                Path(job["image"]),
                out_dir,
                out_name,
                job.get("pipeline_type", args.pipeline_type),
                int(job.get("texture_size", args.texture_size)),
                job.get("steps", args.steps),
                int(job.get("seed", args.seed)),
                int(job.get("max_faces", args.max_faces)),
                args.no_texture,
            )
        return 0

    if not args.image or not args.out_dir:
        raise SystemExit("--image and --out-dir are required unless --batch-json is specified")
    _run_one(
        pipeline,
        torch,
        args.image,
        args.out_dir,
        args.out_name,
        args.pipeline_type,
        args.texture_size,
        args.steps,
        args.seed,
        args.max_faces,
        args.no_texture,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
