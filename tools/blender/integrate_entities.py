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
# Poses: joints from the tip to the base, in the raw mesh's own units (length 1, +Z ahead, +Y up):
# (z0, z1, y0, y1: where the bend fades in; pivot x, y, z; turn left, nod down in degrees). Each stage starts from the last one's pose.
_BUFFALO_AHEAD = [(.20, .32, -.12, .0, (0, .16, .25), -22, 0), (.06, .22, -.14, -.02, (0, .08, .13), -16, 0)]
POSES = {
    "buffalo": [_BUFFALO_AHEAD],
    "graze": [_BUFFALO_AHEAD, [(.20, .30, -.14, -.02, (0, .15, .24), 0, 24), (.02, .24, -.14, -.02, (0, .05, .10), 0, 50)]],
    "dog": [[(.27, .36, .0, .1, (0, .2, .27), 26, 0), (.12, .3, .0, .12, (0, .1, .2), 10, 0)]],
}
_HORNS = (.085, .17, .165)  # |x|, y, z beyond which a buffalo's vertices are horn: they follow the head whole


def pose(P, name: str):
    import numpy as np

    def ss(a, b, x):
        t = np.clip((x - a) / (b - a), 0, 1)
        return t * t * (3 - 2 * t)

    for i, joints in enumerate(POSES[name]):
        R = P.copy()
        horn = (np.abs(P[:, 0]) > _HORNS[0]) & (P[:, 1] > _HORNS[1]) & (P[:, 2] > _HORNS[2]) if name == "graze" and i else 0
        for z0, z1, y0, y1, c, yaw, nod in joints:
            w = np.maximum(ss(z0, z1, P[:, 2]) * ss(y0, y1, P[:, 1]), horn)[:, None]
            a, b = math.radians(yaw / 8), math.radians(nod / 8)  # (small steps: an arc, not a shear)
            m = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]]) @ \
                np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
            for _ in range(8):
                R = R + w * ((R - c) @ m.T - (R - c))
        P = R
    return P


def _dog_tail(P, C):
    """The scan's tail lost its outer skin (pale lining with flecks of coat): it takes the back's colour. P: raw units, posed; C: linear rgb."""
    import numpy as np
    back = (P[:, 1] > .1) & (np.abs(P[:, 2]) < .25)
    t = np.clip((-.30 - P[:, 2]) / .05, 0, 1) * np.clip((P[:, 1] - .10) / .05, 0, 1)
    return C + t[:, None] * (np.median(C[back], axis=0) - C)


def _dog_socks(P, C):
    """The yellow dog's white: chest, belly line, feet, tail tip."""
    import numpy as np
    C = _dog_tail(P, C)
    ramp = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1)  # noqa: E731
    w = np.maximum.reduce([ramp(-.27, -.33, P[:, 1]), ramp(.06, .03, np.abs(P[:, 0])) * ramp(.20, .26, P[:, 2]) * ramp(.10, .04, P[:, 1]),
                           ramp(.04, .02, np.abs(P[:, 0])) * ramp(-.02, -.06, P[:, 1]), ramp(.36, .40, P[:, 1]) * ramp(-.36, -.40, P[:, 2])])
    return C + (w * .9)[:, None] * (np.array([.72, .66, .56]) - C)


def _langur(kind):
    """One shape, its relatives' coats (after photos): the douc sheet's grey body and the Cat Ba langur's crest are shared.
    P: raw units, the body centred (2 long with the tail, head to +z); C: linear rgb."""
    def coat(P, C):
        import numpy as np
        y, z, lum = P[:, 1], P[:, 2], C.mean(1)
        ramp = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1)  # noqa: E731
        mix = lambda C, w, to: C + np.asarray(w)[:, None] * (np.asarray(to) - C)  # noqa: E731
        skin = C[:, 0] > 1.35 * C[:, 2]
        if kind == "black-shanked":  # dark grey forearms and hands, black legs
            return np.where(((lum > .12) & ~skin & (y < .18) & (y > -.5) & (z > .3))[:, None], C * .16, C)
        if kind == "red-shanked":  # maroon shins, white forearms, a golden face
            mid = np.abs(P[:, 0] - np.median(P[z > .5, 0]))
            C = mix(C, ramp(.14, .06, lum) * ramp(-.02, -.30, y) * ramp(-.66, -.52, y) * ramp(.36, .52, z) * ramp(.84, .76, z) * ramp(.06, .16, mid),
                    np.array([.075, .017, .010]) + lum[:, None] * (1.6, .35, .2))
            face = (C[:, 2] > 1.12 * C[:, 0]) & (y > .32) & (z > .6)
            return np.where(face[:, None], np.array([1.9, 1.05, .42]) * lum[:, None], C)
        C = np.array([.013, .012, .014]) + .03 * lum[:, None]  # black
        spot = lambda y0, z0, ry, rz: ramp(1.25, .8, np.hypot((y - y0) / ry, (z - z0) / rz))  # noqa: E731
        cheek = ramp(.07, .13, np.abs(P[:, 0])) * spot(.40 + .12 * (.72 - z), .70, .055, .19)
        if kind == "hatinh":  # a white band from the mouth past the ears
            return mix(C, cheek, (.62, .60, .56))
        shorts = spot(-.40, .36, .24, .36) * ramp(-.70, -.62, y)
        return mix(mix(C, cheek * .6, (.30, .27, .25)), shorts, (.70, .66, .57))  # delacour: white shorts, grey cheeks
    return coat


HERO_SPECS = {
    "buffalo": {
        "src": "buffalo_skin.glb", "sheet": True,
        "pose": "buffalo",
        "pack": "animals",
        "mode": "vcol",
        "yaw_deg": 0.0,
        "target_axis": "z",
        "target_m": 2.75,
        "ground_y": 0.0,
        "target_tris": 12000,
    },
    "buffalo_graze": {
        "src": "buffalo_skin.glb", "sheet": True, "pack": "animals2", "mode": "vcol", "yaw_deg": 0.0, "target_axis": "z", "target_m": 2.75,
        "ground_y": 0.0, "target_tris": 9000, "pose": "graze", "gain": (.60, .60, .62),
    },
    "dog_yellow": {
        "src": "dog_skin.glb", "sheet": True, "pack": "animals2", "mode": "vcol", "yaw_deg": 0.0, "target_axis": "z", "target_m": 0.80,
        "ground_y": 0.0, "target_tris": 8000, "pose": "dog", "gain": (.62, .44, .30), "coat": _dog_socks,
    },
    "dog_black": {
        "src": "dog_skin.glb", "sheet": True, "pack": "animals2", "mode": "vcol", "yaw_deg": 0.0, "target_axis": "z", "target_m": 0.82,
        "ground_y": 0.0, "target_tris": 8000, "pose": "dog", "grey": True, "gain": (.150, .132, .118), "coat": _dog_tail, "rough": .5,
    },
    "dog": {
        "src": "dog_skin.glb", "sheet": True,
        "pose": "dog",
        "coat": _dog_tail,
        "pack": "animals",
        "mode": "vcol",
        "yaw_deg": 0.0,
        "target_axis": "z",
        "target_m": 0.85,
        "ground_y": 0.0,
        "target_tris": 10000,
    },
    "wild_elephant": {
        "src": "elephant_skin.glb", "sheet": True,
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
        "wind": True,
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


# From six-view sheets (sheets_nb/<id>.png): crop_6view.py → run_hy3d_mv.py → sheet_color.py → hero_entities/<id>.glb.
# id: (pack, the measured axis, metres, triangles)
SHEETS = {  # (another source file and further keys may follow)
    "cow_yellow": ("animals2", "z", 1.85, 8000),
    "cow_calf": ("animals2", "z", 1.05, 7000),
    "buffalo_calf": ("animals2", "z", 1.36, 7000),
    "goat": ("animals2", "z", 1.02, 6000),
    "pig": ("animals2", "z", 1.15, 7000),
    "pig_black": ("animals2", "z", 0.92, 7000),
    "cat": ("animals2", "y", 0.40, 9000),
    "cat_lying": ("animals2", "z", 0.72, 9000),
    "chicken": ("animals", "y", 0.58, 7000),
    "duck": ("animals", "y", 0.47, 7000),
    "wild_macaque": ("wild", "z", 0.96, 8000, "macaque"),
    "buffalo_rider": ("animals2", "z", 2.85, 8000),
    "horse_pack": ("vehicles2", "z", 2.0, 8000),
    "wild_bs_douc": ("wild", "y", 0.62, 7000, "bs_douc", {"coat": _langur("black-shanked")}),
    "wild_rs_douc": ("wild", "y", 0.62, 7000, "bs_douc", {"coat": _langur("red-shanked")}),
    "wild_catba_langur": ("wild", "y", 0.58, 7000, "catba_langur"),
    "wild_delacour_langur": ("wild", "y", 0.60, 7000, "catba_langur", {"coat": _langur("delacour")}),
    "wild_hatinh_langur": ("wild", "y", 0.60, 7000, "catba_langur", {"coat": _langur("hatinh")}),
    "wild_snub_monkey": ("wild", "y", 0.62, 7000, "snub_monkey"),
    "wild_gibbon": ("wild", "y", 0.60, 7000, "gibbon"),
    "_hen": ("", "y", 0.42, 3600, "chicken_flock"),
    "_chick": ("", "y", 0.11, 400, "chicken_flock", {"part": 1}),
}
HERO_SPECS.update({k: {"src": f"{(*r, k)[0]}.glb", "sheet": True, "part": 0, "mode": "vcol", "pack": p, "yaw_deg": 0.0, "target_axis": a, "target_m": m,
                       "ground_y": 0.0, "target_tris": t, **(r[1] if len(r) > 1 else {})} for k, (p, a, m, t, *r) in SHEETS.items()})


# groups: (member, x, z, turn in degrees, scale, triangles, colour gain)
HERO_SPECS["goat_herd"] = {"pack": "animals2", "mode": "vcol", "group": [
    ("goat", 0.0, 0.62, 8, 1.0, 1900, (1, 1, 1)), ("goat", 0.62, -0.1, -14, .93, 1900, (.16, .20, .30)), ("goat", -0.66, 0.12, 20, .96, 1900, (1.5, 1.9, 2.5)),
    ("goat", 0.28, -0.85, 4, .9, 1900, (.62, .56, .55)), ("goat", -0.42, -0.78, -30, .55, 1200, (1.1, 1.2, 1.3))]}
HERO_SPECS["chicken_flock"] = {"pack": "animals2", "mode": "vcol", "group": [
    ("_hen", 0.0, 0.05, 12, 1.0, 2600, (1, 1, 1)), ("chicken", 0.52, -0.12, -25, 1.0, 2800, (1, 1, 1)),
    *(("_chick", x, z, r, 1.0, 360, (1, 1, 1)) for x, z, r in ((-.27, .20, 30), (-.36, .02, -40), (-.22, -.18, 100), (.24, .26, -15), (.02, .36, 60)))]}
HERO_SPECS["duck_flock"] = {"pack": "animals2", "mode": "vcol", "group": [
    ("duck", x, z, r, k, 1100, (1.7, 2.3, 3.4) if w else (1, 1, 1)) for x, z, r, k, w in (
        (0, 1.1, 0, 1.0, 0), (.45, .6, 6, .96, 1), (-.5, .55, -8, 1.0, 0), (.95, .1, 10, .98, 0), (-.9, 0, -4, .95, 1), (1.3, -.5, 3, 1.0, 0),
        (-1.25, -.55, 12, .97, 0), (.1, -.35, -14, .94, 1), (-.3, -1.05, 5, .96, 0))]}


def _prepare_textures(selected: dict, tmp_dir: Path) -> list[str]:
    """Export 1024x1024 WebP hero textures for 'tex' assets and .npy arrays for Blender sampling."""
    import numpy as np
    from PIL import Image

    TEX_DIR.mkdir(parents=True, exist_ok=True)
    ktx_stems = []
    for name, spec in {**selected, **{m[0]: HERO_SPECS[m[0]] for q in selected.values() for m in q.get("group", ())}}.items():
        if "group" in spec or spec.get("sheet"):  # (a sheet's shape has its colours on the vertices)
            continue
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
    only = set(args.ids.split(",")) if args.ids else {k for k in HERO_SPECS if k[0] != "_"}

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

    def _to_vertices(ob, alb, mr, sample):
        """The source's colours to the vertices, so that thinning averages them (a skin has them already: scan_skin.py, sheet_color.py)."""
        me = ob.data
        uvl = me.uv_layers[0].data if alb is not None else None
        if alb is None:  # (sheet_color.py's colours, linear)
            at = me.color_attributes[0]
            c = np.empty(len(at.data) * 4)
            at.data.foreach_get("color", c)
            c = c.reshape(-1, 4)[:, :3]
            if at.domain == "CORNER":
                vi, q = np.empty(len(me.loops), int), np.zeros((len(me.vertices), 3))
                me.loops.foreach_get("vertex_index", vi)
                np.add.at(q, vi, c)
                c = q / np.maximum(np.bincount(vi, minlength=len(q)), 1)[:, None]
            for key, val in (("_alb", c), ("_mr", np.tile((0, .8, 0), (len(me.vertices), 1)))):
                me.attributes.new(key, "FLOAT_VECTOR", "POINT").data.foreach_set("vector", val.astype(np.float32).ravel())
        for key, arr in (("_alb", alb), ("_mr", mr)) if alb is not None else ():
            tot, cnt = np.zeros((len(me.vertices), 3)), np.zeros(len(me.vertices))
            for lp in me.loops:
                tot[lp.vertex_index] += sample(arr, *uvl[lp.index].uv)[:3] ** (2.2 if key == "_alb" else 1)
                cnt[lp.vertex_index] += 1
            at = me.attributes.new(key, "FLOAT_VECTOR", "POINT")
            at.data.foreach_set("vector", (tot / np.maximum(cnt, 1)[:, None]).ravel())

    def prep(name, spec):
        """The source of `name` imported, turned, posed, scaled to life, its holes closed, thinned and coloured → the object."""
        was = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(HERO_DIR / spec["src"]))
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o not in was]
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

        if "part" in spec:  # (0: the body without crumbs; 1: the second one, the hen's chick)
            bpy.ops.mesh.separate(type="LOOSE")
            bodies = sorted((o for o in bpy.context.scene.objects if o not in was and o.type == "MESH"), key=lambda o: -len(o.data.vertices))
            ob = bodies.pop(spec["part"])
            for o in bodies:
                bpy.data.objects.remove(o)
            bpy.context.view_layer.objects.active = ob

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
        if spec.get("pose"):
            co = np.empty(len(ob.data.vertices) * 3)
            ob.data.vertices.foreach_get("co", co)
            q = pose(co.reshape(-1, 3)[:, [0, 2, 1]] * (1, 1, -1), spec["pose"])
            ob.data.vertices.foreach_set("co", (q[:, [0, 2, 1]] * (1, -1, 1)).ravel())
            ob.data.update()
            vs = [v.co for v in ob.data.vertices]
            bx0, bx1, by0, by1, bz0 = min(v.x for v in vs), max(v.x for v in vs), min(v.y for v in vs), max(v.y for v in vs), min(v.z for v in vs)
        sc = spec["target_m"] / max(cur_span, 1e-6)
        cx, cy = (bx0 + bx1) * 0.5, (by0 + by1) * 0.5
        t_m = Matrix.Translation((0.0, 0.0, spec["ground_y"])) @ Matrix.Scale(sc, 4) @ Matrix.Translation((-cx, -cy, -bz0))
        ob.data.transform(t_m)
        ob.data.update()

        if spec["mode"] == "vcol" or spec.get("weld_before_decimate"):  # (texture seams come in split: thinned unwelded, they open as pinholes)
            bm_w = bmesh.new()
            bm_w.from_mesh(ob.data)
            bmesh.ops.remove_doubles(bm_w, verts=bm_w.verts, dist=1e-4)
            bm_w.to_mesh(ob.data)
            bm_w.free()
            ob.data.update()
        if spec["mode"] == "vcol":
            _to_vertices(ob, *(None if spec.get("sheet") else np.load(tmp_dir / f"{name}_{k}.npy") for k in ("alb", "mr")), sample_uv)

        # Keep native manifold topology prior to DECIMATE unless explicit seam weld requested
        cur_tris = len(ob.data.polygons)
        if cur_tris > spec["target_tris"]:
            mod = ob.modifiers.new("Dec", "DECIMATE")
            mod.ratio = spec["target_tris"] / cur_tris
            mod.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=mod.name)
        if spec["mode"] == "vcol":
            me = ob.data
            va, vm = (np.empty(len(me.vertices) * 3) for _ in range(2))
            me.attributes["_alb"].data.foreach_get("vector", va)
            va = va.reshape(-1, 3)
            if spec.get("grey"):
                va = np.repeat((va @ (.2126, .7152, .0722))[:, None], 3, 1)
            va = va * spec.get("gain", (1, 1, 1))
            if spec.get("coat"):
                co = np.array([v.co[:] for v in me.vertices])[:, [0, 2, 1]] * (1, 1, -1) / sc
                co[:, 1] -= (co[:, 1].max() + co[:, 1].min()) / 2
                va = spec["coat"](co, va)
            me.attributes["_alb"].data.foreach_set("vector", va.ravel())
            if spec.get("rough"):
                me.attributes["_mr"].data.foreach_get("vector", vm)
                vm = vm.reshape(-1, 3)
                vm[:, 1] = spec["rough"]
                me.attributes["_mr"].data.foreach_set("vector", vm.ravel())
        return ob

    for name, spec in HERO_SPECS.items():
        if name not in only:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if "group" in spec:
            obs = []
            for i, (mid, x, z, yaw, scale, tris, gain) in enumerate(spec["group"]):
                q = prep(mid, {**HERO_SPECS[mid], "target_tris": tris, "gain": tuple(np.multiply(HERO_SPECS[mid].get("gain", (1, 1, 1)), gain))})
                q.data.transform(Matrix.Translation((x, -z, 0)) @ Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Scale(scale, 4))
                obs.append(q)
            bpy.ops.object.select_all(action="DESELECT")
            for q in obs:
                q.select_set(True)
            bpy.context.view_layer.objects.active = ob = obs[0]
            bpy.ops.object.join()
        else:
            ob = prep(name, spec)

        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
        bm.to_mesh(ob.data)
        bm.free()

        me = ob.data
        for f in me.polygons:
            f.use_smooth = True
        me.update()

        vert_ao = compute_bvh_ao(me, n_rays=16)
        if spec["mode"] == "vcol":
            va, vm = (np.empty(len(me.vertices) * 3) for _ in range(2))
            me.attributes["_alb"].data.foreach_get("vector", va)
            me.attributes["_mr"].data.foreach_get("vector", vm)
            va, vm = va.reshape(-1, 3), vm.reshape(-1, 3)
        mr_arr = np.load(tmp_dir / f"{name}_mr.npy") if spec["mode"] == "tex" else None
        uv_layer = me.uv_layers[0].data if me.uv_layers else None
        cnrm = me.corner_normals

        loops, rms, uvs, corner = [], [], [], []
        for li, lp in enumerate(me.loops):
            co = me.vertices[lp.vertex_index].co
            nrm = cnrm[li].vector
            if nrm.length < .5:  # (thinning folded a fin flat: its two sides cancel out)
                nrm = me.polygons[li // 3].normal if me.polygons[li // 3].area else Vector((0, 0, 1))
            g_co = (float(co.x), float(co.z), float(-co.y))
            g_nrm = (float(nrm.x), float(nrm.z), float(-nrm.y))
            u, bv = (uv_layer[li].uv[0], uv_layer[li].uv[1]) if uv_layer else (0.5, 0.5)
            ao = vert_ao[lp.vertex_index]
            mr_s = vm[lp.vertex_index] if spec["mode"] == "vcol" else sample_uv(mr_arr, u, bv)
            rms.append((float(max(0.05, min(1.0, mr_s[1]))), float(max(0.0, min(1.0, mr_s[2])))))
            if spec["mode"] == "vcol":
                lin = va[lp.vertex_index] * ao  # linear rgb matching vnkit vertex colours, with the AO
                rgba = (float(lin[0]), float(lin[1]), float(lin[2]), 0.0)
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
        elif spec.get("wind"):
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
    ap.add_argument("--ids", help="Comma-separated target model names (default: all)")
    ap.add_argument("--blender-worker", action="store_true", help="Internal Blender entrypoint")
    ap.add_argument("--tmp-dir", help="Internal temp working directory")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    args = ap.parse_args(argv)

    if args.blender_worker:
        _blender_worker(args)
        return

    only = set(args.ids.split(",")) if args.ids else {k for k in HERO_SPECS if k[0] != "_"}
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
