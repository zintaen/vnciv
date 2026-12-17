"""Headless Blender 6-angle orthographic studio reference sheet renderer (1200x800 WebP).

Outputs 3x2 studio sheets (`FRONT, REAR, LEFT / RIGHT, TOP, BOTTOM`) to:
    data/interim/photoreal_3d/refs_6view/<domain>/<id>.webp

Can be run either directly with system Python (`python3 render_6view_sheets.py ...`,
automatically forwarding to headless Blender) or via:
    blender --background --factory-startup -P render_6view_sheets.py -- ...
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_OUT_ROOT = ROOT / "data" / "interim" / "photoreal_3d" / "refs_6view"
BLENDER_BIN = Path(os.environ.get("BLENDER_BIN", "/opt/homebrew/bin/blender"))
NON_PV_DOMAINS = ("animal", "flora", "building", "structure", "prop", "vessel", "rail", "fx")
DOMAIN_ALIASES = {
    "people": "person",
    "char": "person",
    "chars": "person",
    "vehicles": "vehicle",
    "landmark": "structure",
    "landmarks": "structure",
}

SHEET_W = 1200
SHEET_H = 800
CELL_W = 400
CELL_H = 400
VIEWS = (
    ("FRONT",  0, 0, (0.0, -1.0, 0.0), (0.0, 0.0, 1.0)),
    ("REAR",   1, 0, (0.0,  1.0, 0.0), (0.0, 0.0, 1.0)),
    ("LEFT",   2, 0, (-1.0, 0.0, 0.0), (0.0, 0.0, 1.0)),
    ("RIGHT",  0, 1, ( 1.0, 0.0, 0.0), (0.0, 0.0, 1.0)),
    ("TOP",    1, 1, (0.0,  0.0, 1.0), (0.0, -1.0, 0.0)),
    ("BOTTOM", 2, 1, (0.0,  0.0,-1.0), (0.0, -1.0, 0.0)),
)

# Minimal 5x7 uppercase pixel glyph table for clean standalone caption stamps (no PIL needed in Blender).
_FONT_5X7 = {
    " ": ("00000", "00000", "00000", "00000", "00000", "00000", "00000"),
    "A": ("01110", "10001", "10001", "11111", "10001", "10001", "10001"),
    "B": ("11110", "10001", "10001", "11110", "10001", "10001", "11110"),
    "E": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "F": ("11111", "10000", "10000", "11110", "10000", "10000", "10000"),
    "G": ("01110", "10001", "10000", "10111", "10001", "10001", "01110"),
    "H": ("10001", "10001", "10001", "11111", "10001", "10001", "10001"),
    "I": ("01110", "00100", "00100", "00100", "00100", "00100", "01110"),
    "L": ("10000", "10000", "10000", "10000", "10000", "10000", "11111"),
    "M": ("10001", "11011", "10101", "10101", "10001", "10001", "10001"),
    "N": ("10001", "11001", "10101", "10011", "10001", "10001", "10001"),
    "O": ("01110", "10001", "10001", "10001", "10001", "10001", "01110"),
    "P": ("11110", "10001", "10001", "11110", "10000", "10000", "10000"),
    "R": ("11110", "10001", "10001", "11110", "10100", "10010", "10001"),
    "T": ("11111", "00100", "00100", "00100", "00100", "00100", "00100"),
}


def _stamp_label(canvas, text: str, cx: int, cy: int, scale: int = 2) -> None:
    import numpy as np

    txt = text.upper()
    tw = len(txt) * 6 * scale
    x0 = cx - tw // 2
    y0 = cy - (7 * scale) // 2
    ink = np.array([0.24, 0.27, 0.32, 1.0], dtype=np.float32)
    for idx, ch in enumerate(txt):
        rows = _FONT_5X7.get(ch, _FONT_5X7[" "])
        gx = x0 + idx * 6 * scale
        for ry, row in enumerate(rows):
            for rx, bit in enumerate(row):
                if bit == "1":
                    py0 = y0 + ry * scale
                    px0 = gx + rx * scale
                    canvas[py0:py0 + scale, px0:px0 + scale] = ink


def _reset_scene_and_lighting() -> None:
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = CELL_W
    scene.render.resolution_y = CELL_H
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = -0.35

    world = bpy.data.worlds.new("StudioWorld")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.68, 0.70, 0.74, 1.0)
        bg.inputs["Strength"].default_value = 0.48
    scene.world = world

    def _add_sun(name: str, rot_deg: tuple[float, float, float], energy: float):
        ld = bpy.data.lights.new(name=name, type="SUN")
        ld.energy = energy
        ld.angle = math.radians(24.0)
        lo = bpy.data.objects.new(name, ld)
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        scene.collection.objects.link(lo)

    _add_sun("KeySun", (48.0, 12.0, -35.0), 1.35)
    _add_sun("FillSun", (-42.0, -18.0, 145.0), 0.70)
    _add_sun("RimSun", (130.0, 0.0, 25.0), 0.45)


def _canonical_domain(raw: str) -> str:
    dom = raw.strip().lower()
    return DOMAIN_ALIASES.get(dom, dom)


def _is_helper_object(obj) -> bool:
    if obj.hide_render:
        return True
    return any(
        c.name == "glTF_not_exported" or c.name.startswith("glTF_not_exported")
        for c in obj.users_collection
    )


def _match_node_prefix(name: str, prefix: str, exact_only: bool = True) -> bool:
    if exact_only:
        return name == prefix or name.startswith((f"{prefix}_", f"{prefix}.", f"{prefix}:"))
    return prefix in name


def _import_asset(model_path: Path, node_prefix: str | None = None) -> list:
    import bpy

    with tempfile.TemporaryDirectory(prefix="r6v_") as tmp:
        work_dir = Path(tmp) / "work"
        work_dir.mkdir(parents=True, exist_ok=True)
        for tex_cand in (
            model_path.parent / "tex",
            model_path.parent.parent / "tex",
            ROOT / "web" / "assets" / "game" / "tex",
        ):
            if tex_cand.is_dir():
                resolved_tex = tex_cand.resolve()
                if not (work_dir / "tex").exists():
                    (work_dir / "tex").symlink_to(resolved_tex)
                if not (Path(tmp) / "tex").exists():
                    (Path(tmp) / "tex").symlink_to(resolved_tex)
                break

        src = model_path
        if src.name.endswith(".glb.gz"):
            unz = work_dir / src.name[:-3]
            with gzip.open(src, "rb") as fin, open(unz, "wb") as fout:
                shutil.copyfileobj(fin, fout)
            src = unz

        ext = src.suffix.lower()
        before = set(bpy.data.objects)
        if ext in (".glb", ".gltf"):
            if ext == ".glb":
                raw_glb = src.read_bytes()
                if len(raw_glb) >= 20 and raw_glb[:4] == b"glTF":
                    jlen = struct.unpack("<I", raw_glb[12:16])[0]
                    if raw_glb[16:20] == b"JSON" and 20 + jlen <= len(raw_glb):
                        doc = json.loads(raw_glb[20:20 + jlen].decode("utf-8"))
                        stripped = False
                        for mesh in doc.get("meshes", []):
                            for prim in mesh.get("primitives", []):
                                attrs = prim.get("attributes")
                                if attrs:
                                    bad = [k for k in list(attrs) if k.startswith("_")]
                                    for k in bad:
                                        del attrs[k]
                                        stripped = True
                        if stripped:
                            jb = json.dumps(doc, separators=(",", ":")).encode("utf-8")
                            jb += b" " * ((4 - len(jb) % 4) % 4)
                            rest_bin = raw_glb[20 + jlen:]
                            out_bytes = struct.pack("<3I", 0x46546C67, 2, 12 + 8 + len(jb) + len(rest_bin)) + struct.pack("<I", len(jb)) + b"JSON" + jb + rest_bin
                            san = work_dir / "sanitized.glb"
                            san.write_bytes(out_bytes)
                            src = san
            bpy.ops.import_scene.gltf(filepath=str(src))
        elif ext == ".obj":
            bpy.ops.wm.obj_import(filepath=str(src))
        elif ext == ".fbx":
            bpy.ops.import_scene.fbx(filepath=str(src))
        else:
            raise ValueError(f"Unsupported 3D asset format: {model_path}")
        imported = [o for o in bpy.data.objects if o not in before]

    for o in imported:
        if _is_helper_object(o):
            o.hide_render = True

    if node_prefix:
        keep = set()
        for exact_only in (True, False):
            for o in imported:
                if _match_node_prefix(o.name, node_prefix, exact_only=exact_only):
                    cur = o
                    while cur is not None:
                        keep.add(cur)
                        cur = cur.parent
                    stack = [o]
                    while stack:
                        c = stack.pop()
                        keep.add(c)
                        stack.extend(c.children)
            if keep:
                break
        if keep:
            for o in list(imported):
                if o not in keep:
                    bpy.data.objects.remove(o, do_unlink=True)
            imported = [o for o in imported if o in keep]

    return [
        o for o in imported
        if o.type == "MESH" and len(o.data.vertices) > 0 and not _is_helper_object(o)
    ]


def _evaluated_points(meshes: list):
    import bpy
    import numpy as np

    dg = bpy.context.evaluated_depsgraph_get()
    chunks = []
    for ob in meshes:
        eo = ob.evaluated_get(dg)
        em = eo.to_mesh()
        try:
            n = len(em.vertices)
            if n > 0:
                buf = np.empty(n * 3, dtype=np.float32)
                em.vertices.foreach_get("co", buf)
                coords = buf.reshape(n, 3)
                if n > 6000:
                    stride = max(1, n // 3000)
                    coords = coords[::stride]
                mw = np.array(eo.matrix_world, dtype=np.float32)
                chunks.append(coords @ mw[:3, :3].T + mw[:3, 3])
        finally:
            eo.to_mesh_clear()

    if chunks:
        return np.vstack(chunks)

    pts = []
    for ob in meshes:
        mw = np.array(ob.matrix_world, dtype=np.float32)
        bb = np.array(ob.bound_box, dtype=np.float32)
        pts.append(bb @ mw[:3, :3].T + mw[:3, 3])
    return np.vstack(pts)


def _ensure_studio_materials(meshes: list) -> None:
    import bpy

    for ob in meshes:
        if len(ob.data.materials) > 0:
            continue
        mat = bpy.data.materials.new("StudioAuto")
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        if bsdf:
            color_attrs = getattr(ob.data, "color_attributes", None)
            if color_attrs and len(color_attrs) > 0:
                vcol = nt.nodes.new("ShaderNodeVertexColor")
                vcol.layer_name = color_attrs[0].name
                nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
                bsdf.inputs["Roughness"].default_value = 0.55
            else:
                bsdf.inputs["Base Color"].default_value = (0.56, 0.58, 0.62, 1.0)
                bsdf.inputs["Roughness"].default_value = 0.45
        ob.data.materials.append(mat)


def _render_sheet(model_path: Path, out_webp: Path, node_prefix: str | None = None) -> None:
    import bpy
    import numpy as np
    from mathutils import Vector

    _reset_scene_and_lighting()
    meshes = _import_asset(model_path, node_prefix=node_prefix)
    if not meshes:
        raise RuntimeError(f"No meshes imported from {model_path}")

    bpy.context.view_layer.update()
    pts = _evaluated_points(meshes)
    bmin = pts.min(axis=0)
    bmax = pts.max(axis=0)
    center_arr = 0.5 * (bmin + bmax)
    span = np.maximum(0.05, bmax - bmin)
    center = Vector((float(center_arr[0]), float(center_arr[1]), float(center_arr[2])))
    dist = float(span.max()) * 3.0 + 1.0

    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.clip_start = 0.05
    cam_data.clip_end = max(50.0, dist * 4.0)
    cam_obj = bpy.data.objects.new("OrthoCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    canvas = np.ones((SHEET_H, SHEET_W, 4), dtype=np.float32)
    canvas[:, :, :3] = np.array([0.74, 0.76, 0.79], dtype=np.float32)

    _ensure_studio_materials(meshes)
    rel_pts = pts - center_arr

    with tempfile.TemporaryDirectory(prefix="r6v_cells_") as tmp:
        tmp_dir = Path(tmp)
        for label, gx, gy, direction, up_vec in VIEWS:
            v_dir = Vector(direction).normalized()
            v_up = Vector(up_vec).normalized()
            # Target looks toward center from +v_dir; camera forward is -Z, up is +Y
            z_axis = v_dir
            x_axis = v_up.cross(z_axis).normalized()
            y_axis = z_axis.cross(x_axis).normalized()

            u_proj = rel_pts @ np.array((x_axis.x, x_axis.y, x_axis.z), dtype=np.float32)
            v_proj = rel_pts @ np.array((y_axis.x, y_axis.y, y_axis.z), dtype=np.float32)
            umin, umax = float(u_proj.min()), float(u_proj.max())
            vmin, vmax = float(v_proj.min()), float(v_proj.max())
            w_proj = max(0.05, umax - umin)
            h_proj = max(0.05, vmax - vmin)
            ortho_scale = max(w_proj / 0.86, h_proj / 0.80, 0.05)
            u_mid = 0.5 * (umin + umax)
            v_mid = 0.5 * (vmin + vmax) - 0.035 * ortho_scale
            cam_origin = center + x_axis * u_mid + y_axis * v_mid + v_dir * dist

            mat = cam_obj.matrix_world.copy()
            mat[0][0], mat[1][0], mat[2][0] = x_axis.x, x_axis.y, x_axis.z
            mat[0][1], mat[1][1], mat[2][1] = y_axis.x, y_axis.y, y_axis.z
            mat[0][2], mat[1][2], mat[2][2] = z_axis.x, z_axis.y, z_axis.z
            mat[0][3], mat[1][3], mat[2][3] = cam_origin.x, cam_origin.y, cam_origin.z
            cam_obj.matrix_world = mat
            cam_data.ortho_scale = ortho_scale

            cell_png = tmp_dir / f"{label.lower()}.png"
            scene.render.image_settings.file_format = "PNG"
            scene.render.image_settings.color_mode = "RGBA"
            scene.render.filepath = str(cell_png)
            bpy.ops.render.render(write_still=True)

            img = bpy.data.images.load(str(cell_png))
            px = np.array(img.pixels[:], dtype=np.float32).reshape(CELL_H, CELL_W, 4)
            bpy.data.images.remove(img)
            # Flip vertically from Blender bottom-up to image top-down; place inside cell
            cell_top = np.flipud(px)
            x0, y0 = gx * CELL_W, gy * CELL_H
            canvas[y0:y0 + CELL_H, x0:x0 + CELL_W] = cell_top

    # Clean 1px cell dividers + crisp studio view labels in bottom margin of each cell
    line_rgba = np.array([0.78, 0.80, 0.84, 1.0], dtype=np.float32)
    canvas[CELL_H, :] = line_rgba
    canvas[:, CELL_W] = line_rgba
    canvas[:, 2 * CELL_W] = line_rgba
    for label, gx, gy, _, _ in VIEWS:
        _stamp_label(canvas, label, gx * CELL_W + CELL_W // 2, gy * CELL_H + CELL_H - 22, scale=2)

    out_webp.parent.mkdir(parents=True, exist_ok=True)
    # Convert back to bottom-up for bpy.data.images.pixels and encode native WEBP
    out_img = bpy.data.images.new("SheetOut", width=SHEET_W, height=SHEET_H, alpha=False)
    out_img.pixels.foreach_set(np.flipud(canvas).reshape(-1))
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.quality = 90
    out_img.save_render(filepath=str(out_webp), scene=scene)
    bpy.data.images.remove(out_img)
    print(f"[render_6view_sheets] saved {out_webp} ({SHEET_W}x{SHEET_H})", flush=True)


def _parse_id_filter(raw: str | None) -> set[str]:
    if not raw:
        return set()
    raw = raw.strip()
    if raw.startswith("@"):
        lines = Path(raw[1:]).read_text(encoding="utf-8").splitlines()
        items = []
        for ln in lines:
            clean = ln.split("#", 1)[0].strip()
            if clean:
                items.extend(part.strip() for part in clean.split(",") if part.strip())
        return set(items)
    p = Path(raw)
    if p.is_file():
        items = []
        for ln in p.read_text(encoding="utf-8").splitlines():
            clean = ln.split("#", 1)[0].strip()
            if clean:
                items.extend(part.strip() for part in clean.split(",") if part.strip())
        return set(items)
    return {part.strip() for part in raw.split(",") if part.strip()}


def _build_domain_jobs(
    batch_domain: str,
    out_root: Path,
    only_ids: set[str],
    exclude_ids: set[str],
    skip_existing: bool,
) -> list[dict]:
    jobs: list[dict] = []
    target = batch_domain.strip().lower()
    game_dir = ROOT / "web" / "assets" / "game"

    def _keep(aliases: set[str], out_path: Path) -> bool:
        if only_ids and not (aliases & only_ids):
            return False
        if exclude_ids and (aliases & exclude_ids):
            return False
        if skip_existing and out_path.is_file() and out_path.stat().st_size > 128:
            return False
        return True

    if target in ("people", "person", "all"):
        chars_doc = json.loads((game_dir / "chars" / "chars.json").read_text(encoding="utf-8"))
        files = chars_doc.get("files") or {}
        for cid in sorted((chars_doc.get("characters") or {}).keys()):
            rel_file = (files.get(f"people-{cid}") or {}).get("file") or f"people-{cid}.glb.gz"
            model_p = game_dir / "chars" / rel_file
            if not model_p.is_file():
                continue
            out_p = out_root / "person" / f"{cid}.webp"
            if _keep({cid, f"people-{cid}"}, out_p):
                jobs.append({"domain": "person", "id": cid, "model": str(model_p), "out": str(out_p)})

    if target in ("entities", "landmarks", "all"):
        kit = json.loads((game_dir / "kit.json").read_text(encoding="utf-8"))
        kit_assets = kit.get("assets") or {}
        kit_packs = kit.get("packs") or {}
        for dom in NON_PV_DOMAINS:
            cat_doc = json.loads((ROOT / "web" / "data" / "catalog" / f"{dom}.json").read_text(encoding="utf-8"))
            for item in cat_doc.get("archetypes") or []:
                cid = item.get("id")
                vis = item.get("visual") or {}
                mname = vis.get("model")
                if not cid or not mname:
                    continue
                ka = kit_assets.get(mname) or {}
                is_lma = bool(ka.get("landmark")) or str(mname).startswith("lma_") or str(ka.get("pack") or "").startswith("lma-")
                if target == "landmarks" and not is_lma:
                    continue
                sf = ka.get("standalone_file")
                if sf and (game_dir / sf).is_file():
                    model_p = game_dir / sf
                    npfx = None
                else:
                    pk = ka.get("pack") or vis.get("pack")
                    pf = (kit_packs.get(pk) or {}).get("file")
                    if not pf or not (game_dir / pf).is_file():
                        continue
                    model_p = game_dir / pf
                    npfx = mname
                out_p = out_root / dom / f"{cid}.webp"
                aliases = {cid, mname}
                if mname == "non_la":
                    aliases.add("prop_nonla")
                if _keep(aliases, out_p):
                    job = {"domain": dom, "id": cid, "model": str(model_p), "out": str(out_p)}
                    if npfx:
                        job["node_prefix"] = npfx
                    jobs.append(job)

    if target in ("vehicles", "vehicle", "all"):
        veh_doc = json.loads((game_dir / "vehicles" / "manifest.json").read_text(encoding="utf-8"))
        for vid, info in sorted((veh_doc.get("vehicles") or {}).items()):
            vfile = info.get("file")
            if vfile and (game_dir / "vehicles" / vfile).is_file():
                model_p = game_dir / "vehicles" / vfile
                npfx = None
            else:
                pk = info.get("pack")
                if not pk or not (game_dir / "vehicles" / f"{pk}.glb.gz").is_file():
                    continue
                model_p = game_dir / "vehicles" / f"{pk}.glb.gz"
                npfx = vid
            out_p = out_root / "vehicle" / f"{vid}.webp"
            if _keep({vid}, out_p):
                job = {"domain": "vehicle", "id": vid, "model": str(model_p), "out": str(out_p)}
                if npfx:
                    job["node_prefix"] = npfx
                jobs.append(job)

    return jobs


def _run_inside_blender(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    ap.add_argument("--model", type=Path, default=None, help="Input GLB/GLB.GZ/OBJ/FBX asset")
    ap.add_argument("--domain", default="vehicle")
    ap.add_argument("--id", dest="item_id", default=None)
    ap.add_argument("--node-prefix", default=None)
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--out-root", type=Path, default=DEFAULT_OUT_ROOT)
    ap.add_argument("--batch-json", type=Path, default=None)
    args = ap.parse_args(argv)

    if args.batch_json:
        jobs = json.loads(args.batch_json.read_text(encoding="utf-8"))
        for job in jobs:
            dom = _canonical_domain(job.get("domain", args.domain))
            jid = job["id"]
            out = Path(job["out"]) if job.get("out") else (args.out_root / dom / f"{jid}.webp")
            _render_sheet(Path(job["model"]), out, node_prefix=job.get("node_prefix"))
        return 0

    if not args.model:
        raise SystemExit("--model or --batch-json is required")
    dom = _canonical_domain(args.domain)
    jid = args.item_id or args.model.name.split(".")[0]
    out = args.out or (args.out_root / dom / f"{jid}.webp")
    _render_sheet(args.model, out, node_prefix=args.node_prefix)
    return 0


def main() -> int:
    try:
        import bpy  # noqa: F401
        in_blender = True
    except ImportError:
        in_blender = False

    if in_blender:
        argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
        return _run_inside_blender(argv)

    ap = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    ap.add_argument("--workers", type=int, default=1, help="Parallel Blender processes across batch jobs")
    ap.add_argument("--batch-json", type=Path, default=None)
    ap.add_argument(
        "--batch-domain",
        choices=("people", "person", "entities", "landmarks", "vehicles", "vehicle", "all"),
        default=None,
        help="Auto-build studio 6-view batch for a canonical asset domain",
    )
    ap.add_argument("--out-root", type=Path, default=DEFAULT_OUT_ROOT)
    ap.add_argument("--ids", default=None, help="Comma-separated IDs or @path/to/ids.txt")
    ap.add_argument("--exclude-ids", default=None, help="Comma-separated IDs or @path/to/exclude.txt to skip")
    ap.add_argument("--skip-existing", action="store_true", help="Skip jobs whose output .webp already exists")
    ap.add_argument("--dry-run", action="store_true", help="Print resolved job summary and exit")
    args, rest = ap.parse_known_args(sys.argv[1:])

    if not BLENDER_BIN.is_file() and not args.dry_run:
        raise SystemExit(f"Blender binary not found: {BLENDER_BIN}")

    jobs: list[dict] | None = None
    tmp_batch_path: Path | None = None
    if args.batch_domain:
        jobs = _build_domain_jobs(
            args.batch_domain,
            args.out_root,
            _parse_id_filter(args.ids),
            _parse_id_filter(args.exclude_ids),
            args.skip_existing,
        )
        if args.dry_run:
            print(f"[render_6view_sheets] dry-run batch-domain={args.batch_domain}: {len(jobs)} jobs")
            for j in jobs[:5]:
                print(" ", j["domain"], j["id"], "->", j["out"])
            if len(jobs) > 5:
                print("  ...")
                print(" ", jobs[-1]["domain"], jobs[-1]["id"], "->", jobs[-1]["out"])
            return 0
        if not jobs:
            print(f"[render_6view_sheets] nothing to render for batch-domain={args.batch_domain}")
            return 0
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
            json.dump(jobs, tf)
            tmp_batch_path = Path(tf.name)
        batch_path = tmp_batch_path
    else:
        batch_path = args.batch_json
        if batch_path and (args.skip_existing or args.ids or args.exclude_ids):
            raw_jobs = json.loads(batch_path.read_text(encoding="utf-8"))
            only = _parse_id_filter(args.ids)
            excl = _parse_id_filter(args.exclude_ids)
            filtered = []
            for j in raw_jobs:
                jid = str(j.get("id", ""))
                dom = _canonical_domain(str(j.get("domain", "vehicle")))
                out_p = Path(j["out"]) if j.get("out") else (args.out_root / dom / f"{jid}.webp")
                if only and jid not in only:
                    continue
                if excl and jid in excl:
                    continue
                if args.skip_existing and out_p.is_file() and out_p.stat().st_size > 128:
                    continue
                filtered.append(j)
            jobs = filtered
            if args.dry_run:
                print(f"[render_6view_sheets] dry-run batch-json: {len(jobs)} jobs")
                return 0
            if not jobs:
                print("[render_6view_sheets] nothing to render after filters")
                return 0
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
                json.dump(jobs, tf)
                tmp_batch_path = Path(tf.name)
            batch_path = tmp_batch_path
        elif batch_path:
            jobs = json.loads(batch_path.read_text(encoding="utf-8"))

    try:
        if args.workers > 1 and batch_path and jobs is not None:
            import concurrent.futures

            if len(jobs) > 1:
                n_w = min(int(args.workers), len(jobs))
                shards = [jobs[i::n_w] for i in range(n_w)]

                def _run_shard(sub_jobs: list[dict]) -> int:
                    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
                        json.dump(sub_jobs, tf)
                        shard_p = Path(tf.name)
                    try:
                        cmd = [
                            str(BLENDER_BIN), "--background", "--factory-startup",
                            "--python", str(Path(__file__).resolve()), "--",
                            "--batch-json", str(shard_p), "--out-root", str(args.out_root), *rest,
                        ]
                        return subprocess.run(cmd, check=False).returncode
                    finally:
                        shard_p.unlink(missing_ok=True)

                with concurrent.futures.ThreadPoolExecutor(max_workers=n_w) as ex:
                    codes = list(ex.map(_run_shard, shards))
                return max(codes, default=0)

        pass_args = [*rest]
        if batch_path:
            pass_args.extend(["--batch-json", str(batch_path), "--out-root", str(args.out_root)])
        elif args.out_root != DEFAULT_OUT_ROOT:
            pass_args.extend(["--out-root", str(args.out_root)])
        cmd = [
            str(BLENDER_BIN),
            "--background",
            "--factory-startup",
            "--python",
            str(Path(__file__).resolve()),
            "--",
            *pass_args,
        ]
        return subprocess.run(cmd, check=False).returncode
    finally:
        if tmp_batch_path is not None:
            tmp_batch_path.unlink(missing_ok=True)


if __name__ == "__main__":
    raise SystemExit(main())
