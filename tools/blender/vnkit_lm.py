"""Tier-A landmark models (web/data/game/landmarks.json): one pack per scene, lma-<scene>.glb.gz (lm-<scene> stays
vnkit.py's stylised pack), built from measured facts: the OpenStreetMap outline, parts, height and roof tags in landmarks.json shape and place each model, and the
dimensions its module cites (Wikipedia / official pages); Wikimedia Commons photos are visual reference only (no
texture is copied: the models carry their own materials).

    blender -b --factory-startup -P tools/blender/vnkit_lm.py                     # every lm_*.py + lm/*.py module → packs + kit.json
    blender -b --factory-startup -P tools/blender/vnkit_lm.py -- hcm hn           # only these scenes
    blender -b --factory-startup -P tools/blender/vnkit_lm.py -- --preview DIR hcm  # renders only (scenes or asset names)

Models live in tools/blender/lm_<scene>.py (scene helpers and older models) and tools/blender/lm/<id>.py (one module
per model), executed here in that order; each registers its assets with @landmark. Frame: three.js space, metres; the model's origin is the place's x, y in landmarks.json (the OSM outline's
area centroid) on the ground, x east, z SOUTH (map north is -z), so the scene places it with no rotation. Same vertex
format as the rest of the kit (COLOR_0 = colour × baked AO; alpha = the surface class × 8 / 255, see SURF_RULES), so this is LOD0 for the quality-tier
pipeline; every colour is a named PBR material (MAT: base colour, roughness, metalness) recorded per asset in
kit.json ("materials"), and the .blend (tools/blender/vnkit_lm.blend, not in git: the artifact store keeps it) carries
them as Principled BSDF materials on the faces, for the texture / shader tiers to build on."""
import gzip
import json
import os
import sys
from math import pi, sin, cos, atan2, hypot, radians

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "vnkit.py")).read()
if not _src.rstrip().endswith("main()"):
    raise SystemExit("vnkit_lm.py: vnkit.py no longer ends with main()")
exec(compile(_src.rstrip()[: -len("main()")], "vnkit.py", "exec"))  # noqa: S102 (our own file)
REG.clear()  # noqa: F821

LMJ = os.path.join(ROOT, "web", "data", "game", "landmarks.json")  # noqa: F821
_REG = json.load(open(LMJ))["landmarks"] if os.path.exists(LMJ) else []
LMREG = []  # (fn, name, scene, key, kw)

# --- named PBR materials: name → (sRGB hex, roughness, metalness). Hexes are unique (a face's colour names its
# material in the .blend); a landmark module may add its own with mat_add().
MAT = {
    "plaster_cream": ("#eadfc4", 0.85, 0.0), "plaster_ochre": ("#e4c27a", 0.85, 0.0), "plaster_white": ("#eeeae0", 0.8, 0.0),
    "plaster_yellow": ("#ecc75a", 0.85, 0.0), "plaster_pink": ("#e8b7a4", 0.85, 0.0), "plaster_grey": ("#c9c4b8", 0.85, 0.0),
    "stucco_trim": ("#f4efe2", 0.75, 0.0), "stone_grey": ("#a9a69c", 0.9, 0.0), "stone_light": ("#d4cdbd", 0.85, 0.0),
    "stone_dark": ("#6f6a60", 0.9, 0.0), "laterite": ("#9a5a3c", 0.95, 0.0), "brick_red": ("#b0563b", 0.9, 0.0),
    "brick_cham": ("#a8553a", 0.95, 0.0), "brick_dark": ("#7e3d2a", 0.95, 0.0), "granite": ("#8c8a86", 0.7, 0.0),
    "marble": ("#e8e6e0", 0.35, 0.0), "concrete": ("#bcb8ae", 0.9, 0.0),
    "tile_red": ("#a54a2c", 0.7, 0.0), "tile_old": ("#7c4a36", 0.8, 0.0), "tile_yin": ("#8a3c2a", 0.75, 0.0),
    "tile_glazed_yellow": ("#d9a628", 0.35, 0.0), "tile_glazed_green": ("#3f7a4e", 0.35, 0.0), "slate": ("#4c565e", 0.6, 0.0),
    "zinc": ("#8d969b", 0.45, 0.6), "copper_green": ("#6f9c8a", 0.55, 0.4),
    "wood_red": ("#8e2c22", 0.6, 0.0), "lacquer_red": ("#a3221c", 0.4, 0.0), "wood_dark": ("#4e3322", 0.7, 0.0),
    "wood": ("#7a5434", 0.7, 0.0), "gold": ("#d4a637", 0.3, 0.9), "gilt": ("#c99a3a", 0.35, 0.8),
    "iron_dark": ("#2e3236", 0.5, 0.8), "iron_grey": ("#5d646a", 0.5, 0.8), "steel": ("#9aa2a8", 0.35, 0.9),
    "iron_green": ("#3e5b4c", 0.55, 0.7), "glass_dark": ("#1a2a36", 0.1, 0.0), "glass_blue": ("#3d5f78", 0.1, 0.2),
    "glass_stained": ("#4a5f8a", 0.2, 0.0), "clock_face": ("#f6f3e8", 0.4, 0.0), "dark_opening": ("#2b2622", 0.95, 0.0),
    "water": ("#4f7f86", 0.05, 0.0), "grass": ("#6f9a4c", 0.95, 0.0), "moss": ("#7f8a5e", 0.95, 0.0),
    "earth": ("#8b7656", 0.95, 0.0), "paving": ("#bdb29c", 0.9, 0.0), "flag_red": ("#d02a20", 0.7, 0.0),
    "flag_yellow": ("#f5d000", 0.7, 0.0), "white": ("#f7f7f2", 0.6, 0.0), "black": ("#1c1b1a", 0.6, 0.0),
    "leaf": ("#4f8a3c", 0.9, 0.0), "leaf_dark": ("#3c6e33", 0.9, 0.0), "bark": ("#5c4430", 0.95, 0.0),
    "glass_lit": ("#162433", 0.1, 0.0),  # (dark blue glass: the night-window rule lights it)
    "lamp_globe": ("#f4f0dc", 0.3, 0.0),
}
USED = {}  # asset → set of material names


def mat_add(name, hexc, rough, metal):
    if name not in MAT:
        MAT[name] = (hexc, rough, metal)
    return name


# surface classes (web/js/ext/game/lmsurf.js draws each one's pattern in world space): 0 none (glass, paint, metal),
# 1 lime plaster, 2 clay roof tiles, 3 brick, 4 dressed stone, 5 slate / zinc, 6 paving, 7 smooth stucco trim. A material
# gets its class from its name; stored in COLOR_0's alpha as class × 8 / 255 (below the kit's tint codes, so tint stays 0).
SURF_RULES = ((r"glass|glazed|clock|flag|black|white$|gold|gilt|iron|steel|opening|water|leaf|bark|grass|lacquer|wood", 0),
              (r"trim", 7), (r"paving", 6), (r"slate|zinc|spire|vault|copper", 5),
              (r"brick|laterite|cham|shaft", 3), (r"stone|granite|marble|plinth|concrete|base$", 4),
              (r"tile|roof|dome", 2), (r"plaster|wall|stucco|ochre|lantern", 1))


def surf_of(name):
    import re
    for pat, k in SURF_RULES:
        if re.search(pat, name):
            return k
    return 0


class LmAsset(Asset):  # noqa: F821
    """An Asset whose colours are material names (MAT); records which are used and each face's surface class."""

    def add(self, part, col, m=None, tint=0, flat=False, bev=0.0):
        k = 0
        if col in MAT:
            USED.setdefault(self.name, set()).add(col)
            k = surf_of(col)
            col = MAT[col][0]
        return super().add(part, col, m, k * 16 / 255, flat, bev)


def landmark(name, scene, key, note="", ao_r=None, night=None, at=None):
    """Register a model for the landmarks.json row of `scene` whose Wikidata id (or name when it has none) is key.
    night: None (dark) or "flood" (lit at night: the scene floodlights it). at: (x, y) scene metres for a place with
    no registry row (a square, a fountain): kit.json then gives it "place" instead of "landmark" (world.js places it)."""
    def deco(fn):
        LMREG.append((fn, name, scene, key, dict(note=note, ao_r=ao_r, night=night, at=at)))
        return fn
    return deco


def row(scene, key):
    for r in _REG:
        if r["scene"] == scene and (r["wd"] == key or r["name"] == key):
            return r
    raise SystemExit(f"vnkit_lm: no landmarks.json row for {scene}:{key} (rebuild pipeline.build.game_landmarks)")


# --- footprint helpers: map frame (x east, y north) relative to the row's x, y → three (x, z = -y) --------------------
def pts(flat, L):
    return [(flat[i] - L["x"], flat[i + 1] - L["y"]) for i in range(0, len(flat) - 1, 2)]


def ring(L):
    return pts(L["ring"], L) if L.get("ring") else None


def parts(L):
    """[(h, min_h, roof, roof_h, colour, roof_colour, ring (map frame, relative))…]"""
    return [(p[0], p[1], p[2], p[3], p[4], p[5], pts(p[6:], L)) for p in L.get("parts", [])]


def to3(p):
    return [(x, -y) for x, y in p]


def extrude(A, poly, y0, h, col, **kw):
    """Prism of a map-frame polygon from y0 up by h (counter-clockwise or not: Asset.add fixes the winding)."""
    A.add(prism(to3(poly), h, y0), col, **kw)  # noqa: F821


def frame(bearing, cx=0.0, cy=0.0, y=0.0):
    """Matrix from a 'building frame' (front facing +z, x to its right... as built in the kit) to the model frame: the
    front faces compass bearing `bearing` (radians, 0 north, east positive), centre at map cx, cy."""
    return M(cx, y, -cy, 0, pi - bearing, 0)  # noqa: F821


def obb(poly):
    """Minimum-area rectangle of a map-frame polygon → (bearing of the long side, length, width, cx, cy)."""
    best = None
    n = len(poly)
    for i in range(n):
        (x0, y0), (x1, y1) = poly[i - 1], poly[i]
        a = atan2(x1 - x0, y1 - y0)
        ca, sa = cos(a), sin(a)
        us = [x * sa + y * ca for x, y in poly]
        vs = [x * ca - y * sa for x, y in poly]
        L, W = max(us) - min(us), max(vs) - min(vs)
        if best is None or L * W < best[0]:
            uc, vc = (max(us) + min(us)) / 2, (max(vs) + min(vs)) / 2
            cx, cy = uc * sa + vc * ca, uc * ca - vc * sa
            best = (L * W, a, L, W, cx, cy) if L >= W else (L * W, a + pi / 2, W, L, cx, cy)
    return best[1] % (2 * pi), best[2], best[3], best[4], best[5]


# --- material assignment in the .blend and the preview renders ---------------------------------------------------------
def srgb_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def blend_materials(ob, A):
    """Principled BSDF materials on the object's faces (base colour = the vertex colours with their AO, as the game)."""
    import bpy
    by_hex = {v[0]: k for k, v in MAT.items()}
    names = []
    for c in A.fc:
        h = "#%02x%02x%02x" % tuple(round(x * 255) for x in c)
        names.append(by_hex.get(h, "other"))
    order = sorted(set(names))
    for nm in order:
        m = bpy.data.materials.get("lm_" + nm)
        if m is None:
            m = bpy.data.materials.new("lm_" + nm)
            nt = m.node_tree
            p = nt.nodes["Principled BSDF"]
            hexc, rough, metal = MAT.get(nm, ("#888888", 0.8, 0.0))
            p.inputs["Roughness"].default_value = rough
            p.inputs["Metallic"].default_value = metal
            a = nt.nodes.new("ShaderNodeVertexColor")
            a.layer_name = "Col"
            nt.links.new(a.outputs["Color"], p.inputs["Base Color"])
            m.diffuse_color = tuple(srgb_lin(int(hexc[i:i + 2], 16) / 255) for i in (1, 3, 5)) + (1,)
        ob.data.materials.append(m)
    idx = {nm: i for i, nm in enumerate(order)}
    ob.data.polygons.foreach_set("material_index", [idx[n] for n in names])


def preview(objs, out_dir, rows):
    """Renders of every model (EEVEE, sun + sky): 3/4 from its front side, from above-behind, and near its front →
    out_dir/<name>_<view>.png."""
    import bpy
    from mathutils import Vector
    S = bpy.context.scene
    S.render.engine = "BLENDER_EEVEE"
    S.render.resolution_x, S.render.resolution_y = 960, 640
    S.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("sky")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.55, 0.68, 0.85, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
    S.world = w
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 35
    cam.data.clip_end = 5000
    S.collection.objects.link(cam)
    S.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.0
    sun.rotation_euler = (0.75, 0.25, -0.9)
    S.collection.objects.link(sun)
    g = bpy.data.meshes.new("ground")
    g.from_pydata([(-3000, -3000, 0), (3000, -3000, 0), (3000, 3000, 0), (-3000, 3000, 0)], [], [(0, 1, 2, 3)])
    gm = bpy.data.materials.new("ground")
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.32, 0.30, 0.26, 1)
    g.materials.append(gm)
    go = bpy.data.objects.new("ground", g)
    S.collection.objects.link(go)
    os.makedirs(out_dir, exist_ok=True)
    for o in objs:
        for p in objs:
            p.hide_render = p is not o
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
        ctr = sum(bb, Vector()) / 8
        size = max((max(v[i] for v in bb) - min(v[i] for v in bb)) for i in range(3))
        f = rows.get(o.name, {}).get("front", 0.0)  # bearing the front faces
        fx, fy = sin(f), cos(f)  # Blender: x east, y north
        for tag, (a, el, dist, fwd) in {"front": (0.55, 0.22, 1.9, 0), "aerial": (2.4, 0.75, 1.8, 0),
                                         "near": (0.35, 0.1, 0.75, 0.3)}.items():
            dx, dy = fx * cos(a) - fy * sin(a), fy * cos(a) + fx * sin(a)
            d = Vector((dx * cos(el), dy * cos(el), sin(el))).normalized()
            tgt = ctr + Vector((fx, fy, 0)) * size * fwd  # (near: toward the front)
            cam.location = tgt + d * size * dist
            cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
            S.render.filepath = os.path.join(out_dir, f"{o.name}_{tag}.png")
            bpy.ops.render.render(write_still=True)


# --- build ---------------------------------------------------------------------------------------------------------------
def build():
    import bpy
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    prev = args[args.index("--preview") + 1] if "--preview" in args else None
    want = [a for a in args if a != "--preview" and a != prev]
    # the scene modules (lm_<scene>.py: shared helpers + models) first, then one module per model (lm/<id>.py)
    mods = [os.path.join(HERE, f) for f in sorted(os.listdir(HERE)) if f.startswith("lm_") and f.endswith(".py")]
    sub = os.path.join(HERE, "lm")
    mods += [os.path.join(sub, f) for f in sorted(os.listdir(sub)) if f.endswith(".py")] if os.path.isdir(sub) else []
    for f in mods:
        exec(compile(open(f).read(), os.path.basename(f), "exec"), globals())  # noqa: S102
    if want:  # scenes or asset names (asset names: renders only, a pack needs all its scene's models)
        if any(e[1] in want for e in LMREG) and not prev:
            raise SystemExit("vnkit_lm: asset names only with --preview")
        LMREG[:] = [e for e in LMREG if e[1] in want or e[2] in want]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    by_scene, rows = {}, {}
    for fn, name, scene, key, kw in LMREG:
        L = {"x": kw["at"][0], "y": kw["at"][1], "id": None} if kw["at"] else row(scene, key)
        A = LmAsset(name, f"lma-{scene}", ao_r=kw["ao_r"], note=kw["note"])
        A.front = 0.0
        fn(A, L)
        rows[name] = dict(L=L, kw=kw, front=A.front, key=key, scene=scene)
        by_scene.setdefault(scene, []).append(A)
    kit_path = os.path.join(OUT, "kit.json")  # noqa: F821
    kit = json.load(open(kit_path))
    objs = []
    for scene, assets in sorted(by_scene.items()):
        pack = f"lma-{scene}"
        col = bpy.data.collections.new(pack)
        bpy.context.scene.collection.children.link(col)
        recs = []
        for A in assets:
            r = A.build(col)
            r["tint"] = []  # (the tint slot carries the surface classes)
            ob = col.objects[A.name]
            blend_materials(ob, A)
            objs.append(ob)
            recs.append(r)
        if prev:
            continue
        tmp = os.path.join(OUT, f"_{pack}.glb")  # noqa: F821
        raw = write_glb(recs, tmp)  # noqa: F821
        os.remove(tmp)
        gz = gzip.compress(raw, 9, mtime=0)
        with open(os.path.join(OUT, f"{pack}.glb.gz"), "wb") as f:  # noqa: F821
            f.write(gz)
        kit["packs"][pack] = {"file": f"{pack}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw),
                              "assets": [r["name"] for r in recs]}
        for k in [k for k, v in kit["assets"].items() if v["pack"] == pack]:
            del kit["assets"][k]
        for r in recs:
            m = rows[r["name"]]
            where = ({"place": {"scene": scene, "key": m["key"], "x": m["L"]["x"], "y": m["L"]["y"], "front": round(m["front"], 4)}}
                     if m["kw"]["at"] else
                     {"landmark": {"scene": scene, "key": m["key"], "id": m["L"]["id"], "front": round(m["front"], 4)}})
            e = {"pack": pack, "size": r["size"], "min": r["min"], "verts": r["verts"], "tris": r["tri_count"],
                 "tint": r["tint"], "note": r["note"], "lod": 0, **where,
                 "materials": {k: list(MAT[k]) for k in sorted(USED.get(r["name"], ()))}}
            if m["kw"]["night"]:
                e["night"] = m["kw"]["night"]
            kit["assets"][r["name"]] = e
        sc = kit["scenes"].setdefault(scene, [])
        if pack not in sc:
            sc.insert(0, pack)
        print(f"pack {pack}: {len(recs)} assets, glb {len(raw)} B, gz {len(gz)} B")
    if prev:
        preview(objs, prev, rows)
        return
    kit["packs"] = dict(sorted(kit["packs"].items()))
    kit["assets"] = dict(sorted(kit["assets"].items()))
    kit["scenes"] = dict(sorted(kit["scenes"].items()))
    kit["total_bytes"] = sum(p["bytes"] for p in kit["packs"].values())
    with open(kit_path, "w") as f:
        json.dump(kit, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(kit)  # noqa: F821
    if not want:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "vnkit_lm.blend"), compress=True)


build()
