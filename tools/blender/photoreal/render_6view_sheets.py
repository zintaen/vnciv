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
_FINISH_PRESETS = {
    "solid": (0.22, 0.0, 1.0),
    "metallic": (0.19, 0.55, 1.0),
    "pearl": (0.20, 0.25, 1.0),
    "matte": (0.68, 0.0, 0.0),
    "satin": (0.40, 0.0, 0.35),
    "chrome": (0.14, 0.95, 1.0),
}
_VEHICLES_META_CACHE: dict | None = None
_CHARS_META_CACHE: dict | None = None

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
    ink = np.array([0.08, 0.09, 0.11, 1.0], dtype=np.float32)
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
    scene.view_settings.exposure = -0.05

    world = bpy.data.worlds.new("StudioWorld")
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    world_out = nt.nodes.new("ShaderNodeOutputWorld")
    lp = nt.nodes.new("ShaderNodeLightPath")
    bg_diff = nt.nodes.new("ShaderNodeBackground")
    bg_gloss = nt.nodes.new("ShaderNodeBackground")
    bg_cam = nt.nodes.new("ShaderNodeBackground")
    mix_gloss = nt.nodes.new("ShaderNodeMixShader")
    mix_cam = nt.nodes.new("ShaderNodeMixShader")

    # Diffuse ambient fill keeps shadowed underbody/tires and dark garments readable without graying glossy surfaces.
    bg_diff.inputs["Color"].default_value = (0.54, 0.56, 0.60, 1.0)
    bg_diff.inputs["Strength"].default_value = 0.72

    # Dark studio reflection surround prevents grazing-angle Fresnel haze on sloped windshields & hoods.
    bg_gloss.inputs["Color"].default_value = (0.14, 0.15, 0.17, 1.0)
    bg_gloss.inputs["Strength"].default_value = 0.38

    # Camera rays stay uniform across all 6 orthographic views.
    bg_cam.inputs["Color"].default_value = (0.50, 0.52, 0.56, 1.0)
    bg_cam.inputs["Strength"].default_value = 1.0

    nt.links.new(lp.outputs["Is Glossy Ray"], mix_gloss.inputs["Fac"])
    nt.links.new(bg_diff.outputs["Background"], mix_gloss.inputs[1])
    nt.links.new(bg_gloss.outputs["Background"], mix_gloss.inputs[2])
    nt.links.new(lp.outputs["Is Camera Ray"], mix_cam.inputs["Fac"])
    nt.links.new(mix_gloss.outputs["Shader"], mix_cam.inputs[1])
    nt.links.new(bg_cam.outputs["Background"], mix_cam.inputs[2])
    nt.links.new(mix_cam.outputs["Shader"], world_out.inputs["Surface"])
    scene.world = world

    def _add_area(name: str, color: tuple[float, float, float]):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.shape = "RECTANGLE"
        ld.color = color
        if hasattr(ld, "spread"):
            ld.spread = math.radians(105.0)
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        return lo

    _add_area("KeyArea", (1.0, 0.985, 0.96))
    _add_area("FillArea", (0.90, 0.94, 1.0))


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


def _load_vehicles_meta() -> dict:
    global _VEHICLES_META_CACHE
    if _VEHICLES_META_CACHE is None:
        mp = ROOT / "web" / "assets" / "game" / "vehicles" / "manifest.json"
        merged = dict(json.loads(mp.read_text(encoding="utf-8")).get("vehicles") or {}) if mp.is_file() else {}
        r3p = ROOT / "data" / "interim" / "photoreal_3d" / "ai_mv_round3.json"
        if r3p.is_file():
            r3 = json.loads(r3p.read_text(encoding="utf-8"))
            r3_vehs = r3.get("vehicles") if isinstance(r3.get("vehicles"), dict) else r3
            if isinstance(r3_vehs, dict):
                for vid, patch in r3_vehs.items():
                    if isinstance(patch, dict):
                        merged[vid] = {**(merged.get(vid) or {}), **patch}
        _VEHICLES_META_CACHE = merged
    return _VEHICLES_META_CACHE


def _load_chars_meta() -> dict:
    global _CHARS_META_CACHE
    if _CHARS_META_CACHE is None:
        cp = ROOT / "web" / "assets" / "game" / "chars" / "chars.json"
        _CHARS_META_CACHE = json.loads(cp.read_text(encoding="utf-8")) if cp.is_file() else {}
    return _CHARS_META_CACHE


def _hex_to_linear(hx: str) -> tuple[float, float, float]:
    s = (hx or "#d8dde2").strip().lstrip("#")
    if len(s) != 6:
        s = "d8dde2"
    vals = [int(s[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in vals)


def _read_accessor_f32(doc: dict, bin_buf: bytearray, acc_idx: int):
    import numpy as np

    acc = doc["accessors"][acc_idx]
    bv = doc["bufferViews"][acc["bufferView"]]
    comp_map = {
        "SCALAR": 1,
        "VEC2": 2,
        "VEC3": 3,
        "VEC4": 4,
    }
    n_comp = comp_map[acc["type"]]
    ctype = acc["componentType"]
    dtype_map = {
        5126: (np.float32, 4, 1.0),
        5120: (np.int8, 1, 127.0),
        5121: (np.uint8, 1, 255.0),
        5122: (np.int16, 2, 32767.0),
        5123: (np.uint16, 2, 65535.0),
    }
    np_dt, bpc, norm_div = dtype_map[ctype]
    count = int(acc["count"])
    offset = int(bv.get("byteOffset", 0)) + int(acc.get("byteOffset", 0))
    stride = int(bv.get("byteStride", 0)) or (n_comp * bpc)
    if stride == n_comp * bpc:
        arr = np.frombuffer(bin_buf, dtype=np_dt, count=count * n_comp, offset=offset).reshape(count, n_comp)
    else:
        raw = np.frombuffer(bin_buf, dtype=np.uint8, count=count * stride, offset=offset).reshape(count, stride)
        arr = raw[:, :n_comp * bpc].copy().view(np_dt).reshape(count, n_comp)
    out = arr.astype(np.float32)
    if acc.get("normalized") and ctype != 5126:
        out = np.clip(out / norm_div, -1.0 if ctype in (5120, 5122) else 0.0, 1.0)
    return out


def _sanitize_glb_bytes(raw_glb: bytes) -> bytes | None:
    import numpy as np

    if len(raw_glb) < 20 or raw_glb[:4] != b"glTF":
        return None
    jlen = struct.unpack("<I", raw_glb[12:16])[0]
    if raw_glb[16:20] != b"JSON" or 20 + jlen > len(raw_glb):
        return None
    doc = json.loads(raw_glb[20:20 + jlen].decode("utf-8"))

    bin_hdr_off = 20 + jlen
    bin_data = bytearray()
    has_bin = False
    if bin_hdr_off + 8 <= len(raw_glb) and raw_glb[bin_hdr_off + 4:bin_hdr_off + 8] == b"BIN\x00":
        blen = struct.unpack("<I", raw_glb[bin_hdr_off:bin_hdr_off + 4])[0]
        bin_data = bytearray(raw_glb[bin_hdr_off + 8:bin_hdr_off + 8 + blen])
        has_bin = True

    modified = False
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes")
            if not attrs:
                continue
            bad = [k for k in list(attrs) if k.startswith("_")]
            if not bad:
                continue
            if has_bin and "_RM" in attrs and "COLOR_1" not in attrs and doc.get("buffers"):
                rm_arr = _read_accessor_f32(doc, bin_data, attrs["_RM"])
                n = rm_arr.shape[0]
                packed = np.ones((n, 4), dtype=np.float32)
                packed[:, 0] = np.clip(rm_arr[:, 0], 0.0, 1.0)
                packed[:, 1] = np.clip(rm_arr[:, 1], 0.0, 1.0) if rm_arr.shape[1] > 1 else 0.0
                if "_LAMP" in attrs:
                    lamp_arr = _read_accessor_f32(doc, bin_data, attrs["_LAMP"])
                    packed[:, 2] = np.clip(lamp_arr[:, 0], 0.0, 1.0)
                while len(bin_data) % 4:
                    bin_data.append(0)
                bv_off = len(bin_data)
                raw_pack = packed.tobytes()
                bin_data.extend(raw_pack)
                bv_idx = len(doc.setdefault("bufferViews", []))
                doc["bufferViews"].append({
                    "buffer": 0,
                    "byteOffset": bv_off,
                    "byteLength": len(raw_pack),
                })
                acc_idx = len(doc.setdefault("accessors", []))
                doc["accessors"].append({
                    "bufferView": bv_idx,
                    "componentType": 5126,
                    "count": n,
                    "type": "VEC4",
                })
                attrs["COLOR_1"] = acc_idx
            for k in bad:
                del attrs[k]
                modified = True

    if not modified:
        return None
    if has_bin and doc.get("buffers"):
        while len(bin_data) % 4:
            bin_data.append(0)
        doc["buffers"][0]["byteLength"] = len(bin_data)
        rest_bin = struct.pack("<I4s", len(bin_data), b"BIN\x00") + bytes(bin_data)
    else:
        rest_bin = raw_glb[bin_hdr_off:]
    jb = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    jb += b" " * ((4 - len(jb) % 4) % 4)
    total_len = 12 + 8 + len(jb) + len(rest_bin)
    return struct.pack("<3I", 0x46546C67, 2, total_len) + struct.pack("<I", len(jb)) + b"JSON" + jb + rest_bin


def _import_asset(model_path: Path, node_prefix: str | None = None, return_all: bool = False) -> list:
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
                sanitized = _sanitize_glb_bytes(src.read_bytes())
                if sanitized is not None:
                    san = work_dir / "sanitized.glb"
                    san.write_bytes(sanitized)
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

    if return_all:
        return imported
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


def _attach_person_hat(imported: list, cid: str | None) -> list:
    import bpy
    import numpy as np

    if not cid:
        return []
    chars_doc = _load_chars_meta()
    spec = (chars_doc.get("characters") or {}).get(cid)
    if not isinstance(spec, dict) or not spec.get("hat"):
        return []
    hat_name = str(spec["hat"])
    base_glb = ROOT / "web" / "assets" / "game" / "chars" / "people-base.glb.gz"
    if not base_glb.is_file():
        return []

    hat_objs = _import_asset(base_glb, return_all=True)
    hat_obj = next((o for o in hat_objs if o.type == "MESH" and o.name == hat_name), None)
    for o in list(hat_objs):
        if o is not hat_obj:
            bpy.data.objects.remove(o, do_unlink=True)
    if hat_obj is None or len(hat_obj.data.vertices) == 0:
        return []

    hat_obj.hide_render = False
    arm = next((o for o in imported if o.type == "ARMATURE"), None)
    rig = chars_doc.get("rig") or {}
    bones_rest = chars_doc.get("bones_rest") or {}
    head_rest = bones_rest.get("head") or [0.0, 1.3289, 0.0013]
    if arm is not None and arm.pose and (arm.pose.bones.get("head") or arm.pose.bones.get("Head")):
        hb = arm.pose.bones.get("head") or arm.pose.bones.get("Head")
        head_w = arm.matrix_world @ hb.head
        hx, hy, hz = float(head_w.x), float(head_w.y), float(head_w.z)
    else:
        hx, hy, hz = float(head_rest[0]), -float(head_rest[2]), float(head_rest[1])

    hat_fit = spec.get("hat_fit") or [0.0, 1.0, 0.0]
    dy = float(hat_fit[0])
    hs = float(hat_fit[1]) if len(hat_fit) > 1 else 1.0
    dz = float(hat_fit[2]) if len(hat_fit) > 2 else 0.0
    top = float(rig.get("head_top", 1.5654)) - float(head_rest[1])
    zref = float(rig.get("head_z", head_rest[2])) - float(head_rest[2])

    hat_obj.scale = (hat_obj.scale[0] * hs, hat_obj.scale[1] * hs, hat_obj.scale[2] * hs)
    hat_obj.location.x = hx + hat_obj.location.x * hs
    hat_obj.location.y = hy + hat_obj.location.y * hs - (zref + dz - zref * hs)
    hat_obj.location.z = hz + hat_obj.location.z * hs + (top + dy - top * hs)

    color_attrs = getattr(hat_obj.data, "color_attributes", None)
    if color_attrs and len(color_attrs) > 0:
        ca0 = color_attrs[0]
        buf = np.empty(len(ca0.data) * 4, dtype=np.float32)
        ca0.data.foreach_get("color", buf)
        arr = buf.reshape(-1, 4)
        mask1 = np.rint(arr[:, 3] * 2.0) == 1
        if np.any(mask1):
            paints = spec.get("paints") or []
            hat_hex = spec.get("hat_col") or (paints[0] if paints else "#d8dde2")
            lin = np.array(_hex_to_linear(str(hat_hex)), dtype=np.float32)
            arr[mask1, :3] *= lin
            arr[:, 3] = 1.0
            ca0.data.foreach_set("color", arr.reshape(-1))
            hat_obj.data.update()

    return [hat_obj]


def _apply_vehicle_oem_finish(meshes: list, vid: str | None) -> None:
    import bpy
    import numpy as np

    if not vid:
        return
    veh_info = _load_vehicles_meta().get(vid)
    if not isinstance(veh_info, dict):  # textured (AI) meshes are skipped one by one below
        return

    paints = veh_info.get("paints") or []
    colors = veh_info.get("colors") or []
    p0 = paints[0] if paints and isinstance(paints[0], dict) else {}
    p1 = paints[1] if len(paints) > 1 and isinstance(paints[1], dict) else {}
    hex_a = p0.get("hex") or (colors[0] if colors else "#d8dde2")
    hex_b = p1.get("hex") or (colors[1] if len(colors) > 1 else hex_a)
    cat = str(veh_info.get("category") or "").lower()
    default_fin = "metallic" if cat in ("car", "moto") else "solid"
    fin_r, fin_m, fin_coat = _FINISH_PRESETS.get(str(p0.get("finish") or default_fin).lower(), _FINISH_PRESETS["solid"])
    lin_a = np.array(_hex_to_linear(str(hex_a)), dtype=np.float32)
    lin_b = np.array(_hex_to_linear(str(hex_b)), dtype=np.float32)

    glass_mat = None
    for ob in meshes:
        has_tex_mat = any(
            m and m.use_nodes and any(n.type == "TEX_IMAGE" for n in m.node_tree.nodes)
            for m in ob.data.materials
        )
        if has_tex_mat:
            continue
        ob.data.materials.clear()
        if ob.name.lower().endswith("_glass") or "_glass." in ob.name.lower():
            if glass_mat is None:
                glass_mat = bpy.data.materials.new("StudioVehGlass")
                glass_mat.use_nodes = True
                if hasattr(glass_mat, "surface_render_method"):
                    glass_mat.surface_render_method = "BLENDED"
                bsdf = glass_mat.node_tree.nodes.get("Principled BSDF")
                if bsdf:
                    bsdf.inputs["Base Color"].default_value = (0.008, 0.012, 0.018, 1.0)
                    bsdf.inputs["Roughness"].default_value = 0.12
                    bsdf.inputs["Metallic"].default_value = 0.05
                    if "Specular IOR Level" in bsdf.inputs:
                        bsdf.inputs["Specular IOR Level"].default_value = 0.28
                    if "Coat Weight" in bsdf.inputs:
                        bsdf.inputs["Coat Weight"].default_value = 0.35
                        bsdf.inputs["Coat Roughness"].default_value = 0.12
                    bsdf.inputs["Alpha"].default_value = 0.92
            ob.data.materials.append(glass_mat)
            continue

        color_attrs = getattr(ob.data, "color_attributes", None)
        if not color_attrs or len(color_attrs) == 0:
            continue
        ca0 = color_attrs[0]
        ca1 = color_attrs[1] if len(color_attrs) > 1 else None

        buf0 = np.empty(len(ca0.data) * 4, dtype=np.float32)
        ca0.data.foreach_get("color", buf0)
        arr0 = buf0.reshape(-1, 4)
        t = np.rint(arr0[:, 3] * 2.0).astype(np.int32)
        arr0[:, :3] = np.power(np.clip(arr0[:, :3], 0.0, 1.0), 2.2)  # sRGB palette values, as the game reads them
        m1 = t == 1
        m2 = t == 2
        if np.any(m1):
            arr0[m1, :3] *= lin_a
        if np.any(m2):
            arr0[m2, :3] *= lin_b
        arr0[:, 3] = 1.0
        ca0.data.foreach_set("color", arr0.reshape(-1))

        if ca1 is not None:
            buf1 = np.empty(len(ca1.data) * 4, dtype=np.float32)
            ca1.data.foreach_get("color", buf1)
            arr1 = buf1.reshape(-1, 4)
            r_out = np.clip(arr1[:, 0], 0.14, 1.0)
            m_out = np.clip(arr1[:, 1], 0.0, 1.0)
            if np.any(m1):
                r_out[m1] = fin_r
                m_out[m1] = fin_m
            coat_out = np.where(m1, fin_coat * 0.30, np.where(m2 & (r_out < 0.40), 0.30, np.where(r_out < 0.25, 0.15, 0.0)))
            arr1[:, 0] = r_out
            arr1[:, 1] = m_out
            arr1[:, 2] = np.clip(coat_out, 0.0, 1.0)
            arr1[:, 3] = 1.0
            ca1.data.foreach_set("color", arr1.reshape(-1))
        ob.data.update()

        mat = bpy.data.materials.new(f"StudioVehOem_{ob.name[:24]}")
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        if bsdf:
            a0 = nt.nodes.new("ShaderNodeAttribute")
            a0.attribute_name = ca0.name
            nt.links.new(a0.outputs["Color"], bsdf.inputs["Base Color"])
            if "Specular IOR Level" in bsdf.inputs:
                bsdf.inputs["Specular IOR Level"].default_value = 0.36
            if ca1 is not None:
                a1 = nt.nodes.new("ShaderNodeAttribute")
                a1.attribute_name = ca1.name
                sep = nt.nodes.new("ShaderNodeSeparateColor")
                nt.links.new(a1.outputs["Color"], sep.inputs["Color"])
                nt.links.new(sep.outputs["Red"], bsdf.inputs["Roughness"])
                nt.links.new(sep.outputs["Green"], bsdf.inputs["Metallic"])
                if "Coat Weight" in bsdf.inputs:
                    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Coat Weight"])
                    bsdf.inputs["Coat Roughness"].default_value = 0.16
            else:
                bsdf.inputs["Roughness"].default_value = fin_r
                bsdf.inputs["Metallic"].default_value = fin_m
        ob.data.materials.append(mat)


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


def _render_sheet(
    model_path: Path,
    out_webp: Path,
    node_prefix: str | None = None,
    domain: str | None = None,
    item_id: str | None = None,
) -> None:
    import bpy
    import numpy as np
    from mathutils import Vector

    _reset_scene_and_lighting()
    imported = _import_asset(model_path, node_prefix=node_prefix, return_all=True)
    meshes = [
        o for o in imported
        if o.type == "MESH" and len(o.data.vertices) > 0 and not _is_helper_object(o)
    ]
    if not meshes:
        raise RuntimeError(f"No meshes imported from {model_path}")

    norm_dom = _canonical_domain(domain) if domain else ""
    base_stem = model_path.name.split(".")[0]
    eff_id = item_id or (
        base_stem[4:] if norm_dom == "vehicle" and base_stem.startswith("veh-")
        else base_stem[7:] if norm_dom == "person" and base_stem.startswith("people-")
        else base_stem
    )
    if norm_dom == "person":
        meshes.extend(_attach_person_hat(imported, eff_id))
    elif norm_dom == "vehicle":
        _apply_vehicle_oem_finish(meshes, eff_id)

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

    bg_lin = np.array([0.46, 0.48, 0.52], dtype=np.float32)
    canvas = np.ones((SHEET_H, SHEET_W, 4), dtype=np.float32)
    canvas[:, :, :3] = bg_lin

    _ensure_studio_materials(meshes)
    rel_pts = pts - center_arr
    key_light = bpy.data.objects.get("KeyArea")
    fill_light = bpy.data.objects.get("FillArea")
    light_dist = float(span.max()) * 3.4 + 1.2

    with tempfile.TemporaryDirectory(prefix="r6v_cells_") as tmp:
        tmp_dir = Path(tmp)
        for label, gx, gy, direction, up_vec in VIEWS:
            v_dir = Vector(direction).normalized()
            v_up = Vector(up_vec).normalized()
            # Target looks toward center from +v_dir; camera forward is -Z, up is +Y
            z_axis = v_dir
            x_axis = v_up.cross(z_axis).normalized()
            y_axis = z_axis.cross(x_axis).normalized()

            # Position Key/Fill Area lights ~45 deg oblique off the active ortho optical axis
            # so sloped hoods and front windshields never wash out into camera reflections.
            if key_light:
                k_dir = (-0.62 * x_axis + 0.38 * y_axis + 0.68 * z_axis).normalized()
                key_light.location = center + k_dir * light_dist
                key_light.rotation_euler = (center - key_light.location).to_track_quat("-Z", "Y").to_euler()
                key_light.data.size = light_dist * 0.60
                key_light.data.size_y = light_dist * 0.48
                key_light.data.energy = 2.85 * math.pi * (light_dist ** 2)
            if fill_light:
                f_dir = (0.70 * x_axis - 0.12 * y_axis + 0.70 * z_axis).normalized()
                fill_light.location = center + f_dir * light_dist
                fill_light.rotation_euler = (center - fill_light.location).to_track_quat("-Z", "Y").to_euler()
                fill_light.data.size = light_dist * 0.85
                fill_light.data.size_y = light_dist * 0.70
                fill_light.data.energy = 1.30 * math.pi * (light_dist ** 2)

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
            # Flip vertically from Blender bottom-up to image top-down and composite cleanly onto neutral studio backdrop
            cell_top = np.flipud(px)
            alpha = np.clip(cell_top[:, :, 3:4], 0.0, 1.0)
            comp = np.ones((CELL_H, CELL_W, 4), dtype=np.float32)
            comp[:, :, :3] = cell_top[:, :, :3] * alpha + bg_lin * (1.0 - alpha)
            x0, y0 = gx * CELL_W, gy * CELL_H
            canvas[y0:y0 + CELL_H, x0:x0 + CELL_W] = comp

    # Clean 1px cell dividers + crisp studio view labels in bottom margin of each cell
    line_rgba = np.array([0.36, 0.38, 0.42, 1.0], dtype=np.float32)
    canvas[CELL_H, :] = line_rgba
    canvas[:, CELL_W] = line_rgba
    canvas[:, 2 * CELL_W] = line_rgba
    for label, gx, gy, _, _ in VIEWS:
        _stamp_label(canvas, label, gx * CELL_W + CELL_W // 2, gy * CELL_H + CELL_H - 22, scale=2)

    out_webp.parent.mkdir(parents=True, exist_ok=True)
    # Single-pass AgX preservation: save_render must encode sRGB once via Standard view transform
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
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
        for vid, info in sorted(_load_vehicles_meta().items()):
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
            _render_sheet(Path(job["model"]), out, node_prefix=job.get("node_prefix"), domain=dom, item_id=jid)
        return 0

    if not args.model:
        raise SystemExit("--model or --batch-json is required")
    dom = _canonical_domain(args.domain)
    jid = args.item_id or args.model.name.split(".")[0]
    out = args.out or (args.out_root / dom / f"{jid}.webp")
    _render_sheet(args.model, out, node_prefix=args.node_prefix, domain=dom, item_id=jid)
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
