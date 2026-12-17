"""Integrate vetted TRELLIS.2 hero entity GLBs into scene packs and standalone entities.

    uv run --with pillow --with numpy python tools/blender/integrate_entities.py
    uv run --with pillow --with numpy python tools/blender/integrate_entities.py --ids buffalo,cay_quat

For non-textured packs (animals, wild), bakes TRELLIS.2 BaseColor + Roughness/Metallic onto vertex
attributes (COLOR_0 + BVH AO, _RM) to preserve !images && !textures. For textured pbrPack packs
(boats2, vehicles2, street2, culture-home), writes 1024x1024 WebP + KTX2 maps into web/assets/game/tex/
and exports KHR_mesh_quantization GLBs referencing external tex/hero_<id>_*.webp URIs, then splices
each upgraded node cleanly into its scene pack via pipeline.glb_merge._merge_two_glbs.
"""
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

ROOT = Path(__file__).resolve().parent.parent.parent
HERO_DIR = ROOT / "data" / "interim" / "photoreal_3d" / "hero_entities"
GAME = ROOT / "web" / "assets" / "game"
TEX_DIR = GAME / "tex"

# Only promote TRELLIS.2 hero entities that passed strict silhouette/watertight/scale inspection.
# Rejected (upgraded procedural Blender PBR kept): chicken (rooster.glb rear/tail holes),
# boat_thung (rim gaps & pitch-black base), boat_ghebau (eroded planks), pho_stall (fragmented),
# tra_da (severed table legs & pitcher holes).
HERO_SPECS = {
    "buffalo": {
        "src": "buffalo.glb",
        "pack": "animals",
        "mode": "vcol",
        "yaw_deg": 0.0,
        "target_axis": "z",
        "target_m": 2.75,
        "ground_y": 0.0,
        "target_tris": 12000,
    },
    "dog": {
        "src": "dog.glb",
        "pack": "animals",
        "mode": "vcol",
        "yaw_deg": 0.0,
        "target_axis": "z",
        "target_m": 0.85,
        "ground_y": 0.0,
        "target_tris": 10000,
    },
    "wild_elephant": {
        "src": "elephant.glb",
        "pack": "wild",
        "mode": "vcol",
        "yaw_deg": -90.0,
        "target_axis": "y",
        "target_m": 2.70,
        "ground_y": 0.0,
        "target_tris": 12000,
    },
    "boat_xuong": {
        "src": "boat_xuong.glb",
        "pack": "boats2",
        "mode": "tex",
        "yaw_deg": -90.0,
        "target_axis": "z",
        "target_m": 4.55,
        "ground_y": -0.27,
        "target_tris": 18000,
        "double_sided": True,
        "weld_before_decimate": True,
    },
    "boat_pha": {
        "src": "boat_pha.glb",
        "pack": "vehicles2",
        "mode": "tex",
        "yaw_deg": -90.0,
        "target_axis": "z",
        "target_m": 30.0,
        "ground_y": 0.0,
        "target_tris": 16000,
        "double_sided": True,
    },
    "stall_banhmi": {
        "src": "cart_banhmi.glb",
        "pack": "street2",
        "mode": "tex",
        "yaw_deg": 0.0,
        "target_axis": "x",
        "target_m": 1.82,
        "ground_y": 0.0,
        "target_tris": 14000,
        "double_sided": True,
        "open_showcase": True,
    },
    "cay_quat": {
        "src": "pot_kumquat.glb",
        "pack": "culture-home",
        "mode": "vcol",
        "yaw_deg": 0.0,
        "target_axis": "y",
        "target_m": 1.40,
        "ground_y": 0.0,
        "target_tris": 18000,
    },
}


def _read_glb_textures(glb_path: Path):
    """Return (albedo_PIL, mr_PIL) extracted from a TRELLIS.2 GLB."""
    import io
    from PIL import Image

    data = glb_path.read_bytes()
    jl = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20:20 + jl])
    bin_off = 28 + jl
    bin_data = data[bin_off:]

    def load_tex(tex_info):
        tex = j["textures"][tex_info["index"]]
        im = j["images"][tex["source"]]
        bv = j["bufferViews"][im["bufferView"]]
        off = bv.get("byteOffset", 0)
        blob = bin_data[off:off + bv["byteLength"]]
        return Image.open(io.BytesIO(blob))

    pbr = (j["materials"][0]).get("pbrMetallicRoughness") or {}
    alb = load_tex(pbr["baseColorTexture"]).convert("RGB")
    mr = load_tex(pbr["metallicRoughnessTexture"]).convert("RGB")
    return alb, mr


def _prepare_textures(selected: dict, tmp_dir: Path) -> list[str]:
    """Export 1024x1024 WebP hero textures for 'tex' assets and .npy arrays for Blender sampling."""
    import numpy as np
    from PIL import Image

    TEX_DIR.mkdir(parents=True, exist_ok=True)
    ktx_stems = []
    for name, spec in selected.items():
        alb, mr = _read_glb_textures(HERO_DIR / spec["src"])
        if spec["mode"] == "tex":
            alb_r = alb.resize((1024, 1024), Image.Resampling.LANCZOS)
            mr_r = mr.resize((1024, 1024), Image.Resampling.LANCZOS)
            # Pack R=255 (neutral AO), G=roughness, B=metalness into ORM WebP
            mr_arr = np.asarray(mr_r, dtype=np.uint8).copy()
            mr_arr[:, :, 0] = 255
            orm_r = Image.fromarray(mr_arr, mode="RGB")

            alb_path = TEX_DIR / f"hero_{name}_albedo.webp"
            orm_path = TEX_DIR / f"hero_{name}_orm.webp"
            alb_r.save(alb_path, "WEBP", quality=86, method=6)
            orm_r.save(orm_path, "WEBP", quality=90, method=6)
            ktx_stems.append(f"hero_{name}_")
            mr_arr_full = np.asarray(mr, dtype=np.uint8)
            np.save(tmp_dir / f"{name}_mr.npy", mr_arr_full)
        else:
            np.save(tmp_dir / f"{name}_alb.npy", np.asarray(alb, dtype=np.uint8))
            np.save(tmp_dir / f"{name}_mr.npy", np.asarray(mr, dtype=np.uint8))
    return ktx_stems


def _blender_worker(args):
    """Run inside Blender headless: orient, scale, decimate, compute AO/RM, and emit single-asset GLBs."""
    import bpy
    import bmesh
    import numpy as np
    from mathutils import Euler, Matrix, Vector
    from mathutils.bvhtree import BVHTree

    sys.path.insert(0, str(ROOT / "tools" / "blender"))
    from glb import write_glb  # noqa: E402
    from lod import _compute_tangents  # noqa: E402

    tmp_dir = Path(args.tmp_dir)
    kit = json.loads((GAME / "kit.json").read_text())
    only = set(args.ids.split(",")) if args.ids else set(HERO_SPECS)

    def sample_uv(arr: np.ndarray, u: float, bl_v: float) -> np.ndarray:
        h, w = arr.shape[:2]
        gv = 1.0 - bl_v
        x = min(w - 1, max(0, int(round((u % 1.0 if u < 0.0 or u > 1.0 else u) * (w - 1)))))
        y = min(h - 1, max(0, int(round((gv % 1.0 if gv < 0.0 or gv > 1.0 else gv) * (h - 1)))))
        return arr[y, x].astype(np.float64) / 255.0

    def compute_bvh_ao(me, n_rays: int = 16) -> list[float]:
        bm_ao = bmesh.new()
        bm_ao.from_mesh(me)
        bmesh.ops.triangulate(bm_ao, faces=bm_ao.faces)
        bvh = BVHTree.FromBMesh(bm_ao)
        bm_ao.free()
        bb = [Vector(v.co) for v in me.vertices]
        span = max(max(v[i] for v in bb) - min(v[i] for v in bb) for i in range(3)) if bb else 1.0
        ao_r = max(0.25, span * 0.30)
        dirs = []
        phi = math.pi * (3.0 - math.sqrt(5.0))
        for k in range(n_rays):
            u = (k + 0.5) / n_rays
            r = math.sqrt(u)
            ang = k * phi
            dirs.append(Vector((r * math.cos(ang), r * math.sin(ang), math.sqrt(max(0.0, 1.0 - u)))))
        out = []
        for v in me.vertices:
            n = v.normal
            if n.length < 1e-6:
                out.append(1.0)
                continue
            n = n.normalized()
            t = n.orthogonal().normalized()
            b = n.cross(t)
            hits = 0
            origin = v.co + n * (span * 0.002)
            for d in dirs:
                wd = t * d.x + b * d.y + n * d.z
                if bvh.ray_cast(origin, wd, ao_r)[0] is not None:
                    hits += 1
            out.append(max(0.45, 1.0 - 0.52 * (hits / n_rays)))
        return out

    for name, spec in HERO_SPECS.items():
        if name not in only:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(HERO_DIR / spec["src"]))
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        if not meshes:
            raise RuntimeError(f"{name}: no meshes imported")
        bpy.ops.object.select_all(action="DESELECT")
        for o in meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        if len(meshes) > 1:
            bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        if spec.get("open_showcase"):
            bm = bmesh.new()
            bm.from_mesh(ob.data)
            to_del = []
            for f in bm.faces:
                c = f.calc_center_median()
                n = f.normal
                if 0.08 < c.z < 0.44 and abs(c.x) < 0.43 and abs(n.y) > 0.78 and abs(c.y) > 0.14:
                    to_del.append(f)
                elif 0.10 < c.z < 0.43 and abs(c.y) < 0.22 and abs(c.x) > 0.42 and abs(n.x) > 0.78:
                    to_del.append(f)
            if to_del:
                bmesh.ops.delete(bm, geom=to_del, context="FACES")
                bm.to_mesh(ob.data)
            bm.free()

        # Rotate around Blender Z (+Y in glTF) so front faces Blender -Y (glTF +Z)
        if spec["yaw_deg"]:
            rot_m = Euler((0.0, 0.0, math.radians(spec["yaw_deg"])), "XYZ").to_matrix().to_4x4()
            ob.data.transform(rot_m)

        # Center X/Y in Blender (X/Z in glTF) and ground min_z (Y in glTF)
        vs = [v.co for v in ob.data.vertices]
        bx0, bx1 = min(v.x for v in vs), max(v.x for v in vs)
        by0, by1 = min(v.y for v in vs), max(v.y for v in vs)
        bz0, bz1 = min(v.z for v in vs), max(v.z for v in vs)
        cur_span = {"x": bx1 - bx0, "y": bz1 - bz0, "z": by1 - by0}[spec["target_axis"]]
        sc = spec["target_m"] / max(cur_span, 1e-6)
        cx, cy = (bx0 + bx1) * 0.5, (by0 + by1) * 0.5
        t_m = Matrix.Translation((0.0, 0.0, spec["ground_y"])) @ Matrix.Scale(sc, 4) @ Matrix.Translation((-cx, -cy, -bz0))
        ob.data.transform(t_m)
        ob.data.update()

        if spec.get("weld_before_decimate"):
            bm_w = bmesh.new()
            bm_w.from_mesh(ob.data)
            bmesh.ops.remove_doubles(bm_w, verts=bm_w.verts, dist=1e-4)
            bm_w.to_mesh(ob.data)
            bm_w.free()
            ob.data.update()

        # Keep native manifold topology prior to DECIMATE unless explicit seam weld requested
        cur_tris = len(ob.data.polygons)
        if cur_tris > spec["target_tris"]:
            mod = ob.modifiers.new("Dec", "DECIMATE")
            mod.ratio = spec["target_tris"] / cur_tris
            mod.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=mod.name)

        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(ob.data)
        bm.free()

        me = ob.data
        for f in me.polygons:
            f.use_smooth = True
        me.update()

        vert_ao = compute_bvh_ao(me, n_rays=16)
        mr_arr = np.load(tmp_dir / f"{name}_mr.npy")
        alb_arr = np.load(tmp_dir / f"{name}_alb.npy") if spec["mode"] == "vcol" else None
        uv_layer = me.uv_layers[0].data if me.uv_layers else None
        cnrm = me.corner_normals

        loops, rms, uvs, corner = [], [], [], []
        for li, lp in enumerate(me.loops):
            co = me.vertices[lp.vertex_index].co
            nrm = cnrm[li].vector
            g_co = (float(co.x), float(co.z), float(-co.y))
            g_nrm = (float(nrm.x), float(nrm.z), float(-nrm.y))
            u, bv = (uv_layer[li].uv[0], uv_layer[li].uv[1]) if uv_layer else (0.5, 0.5)
            ao = vert_ao[lp.vertex_index]
            mr_s = sample_uv(mr_arr, u, bv)
            rms.append((float(max(0.05, min(1.0, mr_s[1]))), float(max(0.0, min(1.0, mr_s[2])))))
            if spec["mode"] == "vcol":
                c_s = sample_uv(alb_arr, u, bv)
                # Convert sRGB PNG pixels to linear RGB matching vnkit vertex colors + AO
                rgba = (
                    (c_s[0] ** 2.2) * ao,
                    (c_s[1] ** 2.2) * ao,
                    (c_s[2] ** 2.2) * ao,
                    0.0,
                )
            else:
                rgba = (ao, ao, ao, 0.0)
                uvs.append((float(u), float(1.0 - bv)))
            loops.append((g_co, g_nrm, rgba))
            corner.append(lp.vertex_index)

        me.calc_loop_triangles()
        tris = [tuple(t.loops) for t in me.loop_triangles]
        xs = [l[0][0] for l in loops]
        ys = [l[0][1] for l in loops]
        zs = [l[0][2] for l in loops]
        lo = [min(xs), min(ys), min(zs)]
        hi = [max(xs), max(ys), max(zs)]
        size = [round(hi[i] - lo[i], 2) for i in range(3)]
        min_pt = [round(lo[i], 3) for i in range(3)]

        old_meta = kit["assets"].get(name, {})
        rec = {
            "name": name,
            "loops": loops,
            "tris": tris,
            "size": size,
            "min": min_pt,
            "tint": [],
            "note": old_meta.get("note", f"{name} photoreal hero upgrade"),
            "rm": rms,
        }

        kwargs = {}
        if spec["mode"] == "tex":
            tans = _compute_tangents(loops, tris, uvs, corner)
            rec["attrs"] = {
                "TEXCOORD_0": {"componentType": 5126, "normalized": False, "type": "VEC2", "values": uvs},
                "TANGENT": {"componentType": 5120, "normalized": True, "type": "VEC4", "values": tans},
                "_RM": {"componentType": 5121, "normalized": True, "type": "VEC2", "values": rms},
            }
            rec["material"] = 0
            kwargs["materials"] = [{
                "name": f"hero_{name}",
                "doubleSided": bool(spec.get("double_sided", False)),
                "pbrMetallicRoughness": {
                    "baseColorTexture": {"index": 0},
                    "metallicRoughnessTexture": {"index": 1},
                    "roughnessFactor": 1.0,
                    "metallicFactor": 1.0,
                },
            }]
            kwargs["textures"] = [
                {"sampler": 0, "source": 0},
                {"sampler": 0, "source": 1},
            ]
            kwargs["images"] = [
                {"uri": f"tex/hero_{name}_albedo.webp"},
                {"uri": f"tex/hero_{name}_orm.webp"},
            ]
            kwargs["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
        elif name == "cay_quat":
            h_max = max(hi[1], 0.3)
            amp = min(1.0, 0.15 + h_max / 25.0)
            wind_vals = []
            for g_co, _, _ in loops:
                wy = max(0.0, (g_co[1] - 0.35) / max(0.1, h_max - 0.35))
                wind_vals.append((min(1.0, wy) ** 2 * amp, 0.35 * min(1.0, wy)))
            rec["attrs"] = {
                "_RM": {"componentType": 5121, "normalized": True, "type": "VEC2", "values": rms},
                "_WIND": {"componentType": 5121, "normalized": True, "type": "VEC2", "values": wind_vals},
            }

        out_glb = tmp_dir / f"{name}.glb"
        write_glb([rec], str(out_glb), **kwargs)
        (tmp_dir / f"{name}.meta.json").write_text(json.dumps({
            "name": name,
            "pack": spec["pack"],
            "size": size,
            "min": min_pt,
            "verts": rec["verts"],
            "tris": rec["tri_count"],
            "tint": [],
            "pbr": True,
        }))
        print(f"[integrate_entities] built {name}: {rec['verts']} verts, {rec['tri_count']} tris, size={size}, min={min_pt}", flush=True)


def _splice_packs(selected: dict, tmp_dir: Path):
    """Splice rebuilt single-asset GLBs cleanly into their scene packs and update kit.json."""
    sys.path.insert(0, str(ROOT))
    sys.path.insert(0, str(ROOT / "tools"))
    from glbsplit import gz, read_glb, subset  # noqa: E402
    from pipeline.glb_merge import _merge_two_glbs  # noqa: E402
    import kitpacks  # noqa: E402

    kit = json.loads((GAME / "kit.json").read_text())
    lod = json.loads((GAME / "lod.json").read_text())

    by_pack = {}
    for name, spec in selected.items():
        by_pack.setdefault(spec["pack"], []).append(name)

    for pack, names in sorted(by_pack.items()):
        pack_path = GAME / kit["packs"][pack]["file"]
        cur_raw = gzip.decompress(pack_path.read_bytes())
        target_set = set(names)
        kept_raw = subset(cur_raw, lambda n, ts=target_set: n.get("name") not in ts, anims=False)
        merged_raw = kept_raw
        for name in names:
            single_raw = (tmp_dir / f"{name}.glb").read_bytes()
            merged_raw = _merge_two_glbs(merged_raw, single_raw)
            meta = json.loads((tmp_dir / f"{name}.meta.json").read_text())
            kit["assets"][name].update({
                "size": meta["size"],
                "min": meta["min"],
                "verts": meta["verts"],
                "tris": meta["tris"],
                "tint": meta["tint"],
                "pbr": True,
            })
        comp = gz(merged_raw)
        pack_path.write_bytes(comp)
        kit["packs"][pack]["bytes"] = len(comp)
        kit["packs"][pack]["glb_bytes"] = len(merged_raw)
        j_m, _ = read_glb(merged_raw)
        assert len(j_m["nodes"]) == len(kit["packs"][pack]["assets"]), f"{pack}: node count mismatch"
        kit["packs"][pack]["assets"] = [n["name"] for n in j_m["nodes"]]
        print(f"[integrate_entities] spliced pack {pack}: {len(comp)} B gz", flush=True)

    kitpacks.write(kit, lod, GAME)


def main():
    ap = argparse.ArgumentParser(description="Integrate TRELLIS.2 hero entities into scene packs")
    ap.add_argument("--ids", help="Comma-separated target model names (default: all 7 promoted)")
    ap.add_argument("--blender-worker", action="store_true", help="Internal Blender entrypoint")
    ap.add_argument("--tmp-dir", help="Internal temp working directory")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    args = ap.parse_args(argv)

    if args.blender_worker:
        _blender_worker(args)
        return

    only = set(args.ids.split(",")) if args.ids else set(HERO_SPECS)
    unknown = only - set(HERO_SPECS)
    if unknown:
        raise SystemExit(f"Unknown hero IDs: {sorted(unknown)}")
    selected = {k: v for k, v in HERO_SPECS.items() if k in only}

    blender_bin = os.environ.get("BLENDER_BIN") or shutil.which("blender") or "/opt/homebrew/bin/blender"
    with tempfile.TemporaryDirectory(prefix="hero_int_") as td:
        tmp_dir = Path(td)
        ktx_stems = _prepare_textures(selected, tmp_dir)
        cmd = [
            blender_bin, "-b", "--factory-startup", "--python-exit-code", "1",
            "-P", str(Path(__file__).resolve()),
            "--", "--blender-worker", "--tmp-dir", str(tmp_dir),
        ]
        if args.ids:
            cmd.extend(["--ids", args.ids])
        res = subprocess.run(cmd, cwd=ROOT)
        if res.returncode != 0:
            raise SystemExit(res.returncode)
        _splice_packs(selected, tmp_dir)

    if ktx_stems:
        enc_js = "/tmp/ktx2enc/node_modules/ktx2-encoder"
        if Path(enc_js).exists():
            cmd = [sys.executable, str(ROOT / "tools/ktx2_twins.py"), "--encoder", enc_js, *ktx_stems]
            subprocess.run(cmd, cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
