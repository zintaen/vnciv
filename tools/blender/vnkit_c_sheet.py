"""Preview renders of kit models (culture3d), day and night, without writing any pack or kit.json.

    blender -b --factory-startup -P tools/blender/vnkit_c_sheet.py -- OUT_DIR [id ...]     # ids default: every culture3d model

Builds the named models from vnkit.py, vnkit_v.py and vnkit_n.py (with vnkit_c.py's replacements) and renders each with
Eevee using the baked vertex colour and the RM corner colour (roughness, metalness) in a Principled BSDF: OUT_DIR/<id>
_day.png (sun + sky) and <id>_night.png (dim blue sky, a warm street lamp and the model's lamps if any), 3/4 view from
the front-left, plus a second, lower front view <id>_front_day.png. Montage them with tools/culture3d_sheet.py."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT_DIR, WANT = args[0], set(args[1:])


def load(fname, tail):
    src = open(os.path.join(HERE, fname)).read().rstrip()
    if not src.endswith(tail):
        raise SystemExit(f"{fname} no longer ends with {tail}")
    ns = {"__file__": os.path.join(HERE, fname), "__name__": "vnkit_sheet"}
    exec(compile(src[: -len(tail)], fname, "exec"), ns)  # noqa: S102
    return ns


import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

regs = []
for f, t in (("vnkit.py", "main()"), ("vnkit_v.py", "build()"), ("vnkit_n.py", "build()"), ("vnkit_d.py", "build()")):
    ns = load(f, t)
    ours = set(ns["OVR"]) | {n for _, n, p, _ in ns["REG"] if p.startswith(ns["CPACK"])}
    for fn, name, pack, kw in ns["REG"]:
        if (name in WANT) if WANT else (name in ours):
            regs.append((ns, fn, name, pack, kw))
seen, todo = set(), []
for r in regs:
    if r[2] not in seen:
        seen.add(r[2]); todo.append(r)

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
col = bpy.data.collections.new("sheet")
S.collection.children.link(col)
objs = []
PAINTS = [((0.62, 0.1, 0.08), (0.2, 0.35, 0.6)), ((0.15, 0.2, 0.32), (0.75, 0.7, 0.6)), ((0.8, 0.8, 0.78), (0.55, 0.15, 0.12))]
for ns, fn, name, pack, kw in todo:
    A = ns["Asset"](name, pack, **kw)
    fn(A)
    rec = A.build(col)
    print(f"SHEET {name}: {len(rec['tris'])} tris, size {rec['size']}")
    ob = col.objects[name]
    pa, pb = PAINTS[len(objs) % len(PAINTS)]
    for c in ob.data.color_attributes["Col"].data:  # preview paints: tint 1 x paint A, tint 2 x paint B
        r, g, b, a = c.color
        k = pa if 0.25 < a < 0.75 else pb if a >= 0.75 else (1, 1, 1)
        c.color = ((r * k[0]) ** 2.2, (g * k[1]) ** 2.2, (b * k[2]) ** 2.2, 1.0)  # (sRGB-coded values, as world.js reads them)
    objs.append(ob)

S.render.engine = "BLENDER_EEVEE"
S.render.resolution_x, S.render.resolution_y = 520, 400
S.view_settings.view_transform = "AgX"
S.render.film_transparent = False
m = bpy.data.materials.new("kit_pbr")
nt = m.node_tree
bsdf = nt.nodes["Principled BSDF"]
vc = nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "Col"
rm = nt.nodes.new("ShaderNodeVertexColor"); rm.layer_name = "RM"
sep = nt.nodes.new("ShaderNodeSeparateColor")
nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
nt.links.new(rm.outputs["Color"], sep.inputs["Color"])
nt.links.new(sep.outputs[0], bsdf.inputs["Roughness"])
nt.links.new(sep.outputs[1], bsdf.inputs["Metallic"])
m_flat = bpy.data.materials.new("kit_flat")  # assets without RM: matte
nt2 = m_flat.node_tree
vc2 = nt2.nodes.new("ShaderNodeVertexColor"); vc2.layer_name = "Col"
nt2.links.new(vc2.outputs["Color"], nt2.nodes["Principled BSDF"].inputs["Base Color"])
nt2.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8
for o in objs:
    o.data.materials.append(m if "RM" in o.data.color_attributes else m_flat)

ground = bpy.data.objects.new("ground", bpy.data.meshes.new("ground"))
ground.data.from_pydata([(-200, -200, 0), (200, -200, 0), (200, 200, 0), (-200, 200, 0)], [], [(0, 1, 2, 3)])
gm = bpy.data.materials.new("asphalt")
gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.09, 0.09, 0.085, 1)
gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
ground.data.materials.append(gm)
S.collection.objects.link(ground)

world = bpy.data.worlds.new("w"); S.world = world
bg = world.node_tree.nodes["Background"]
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); S.collection.objects.link(cam); S.camera = cam
cam.data.lens = 50
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); S.collection.objects.link(sun)
sun.rotation_euler = (0.75, -0.25, -0.7)
sun.data.angle = 0.02
lamp = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "POINT")); S.collection.objects.link(lamp)
lamp.data.color = (1.0, 0.8, 0.55)
os.makedirs(OUT_DIR, exist_ok=True)

MODES = {
    "day": dict(bg=(0.55, 0.68, 0.85), bgs=0.9, sun=4.0, lamp=0.0),
    "night": dict(bg=(0.02, 0.03, 0.07), bgs=0.5, sun=0.0, lamp=1.0),
}
for o in objs:
    for p in objs:
        p.hide_render = p is not o
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo = Vector([min(v[i] for v in bb) for i in range(3)])
    hi = Vector([max(v[i] for v in bb) for i in range(3)])
    ctr, size = (lo + hi) / 2, (hi - lo).length
    ground.location.z = min(0.0, lo.z - 0.01)  # hanging models (gondola) and ones below their origin (well, landing)
    for view, d in (("", Vector((-1.0, -1.25, 0.75))), ("_front", Vector((-0.35, -1.0, 0.28)))):
        d = d.normalized()
        dist = size * 1.05 / (2 * 0.36) + 0.5
        cam.location = ctr + d * dist
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        cam.data.clip_end = dist * 10
        for mode, cfg in MODES.items():
            if view and mode == "night":
                continue
            bg.inputs["Color"].default_value = (*cfg["bg"], 1)
            bg.inputs["Strength"].default_value = cfg["bgs"]
            sun.data.energy = cfg["sun"]
            lamp.data.energy = cfg["lamp"] * 250 * max(1.0, size) ** 2
            lamp.location = ctr + Vector((size * 0.5, -size * 0.6, size * 0.6 + 2.0))
            S.render.filepath = os.path.join(OUT_DIR, f"{o.name}{view}_{mode}.png")
            bpy.ops.render.render(write_still=True)
print("SHEET done", len(objs))
