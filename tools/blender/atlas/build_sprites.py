# The 2D map's sprite atlas, step 1 of 2 (Blender 5.3): model every figure, render each heading and frame.
#
#   blender -b --factory-startup -P tools/blender/atlas/build_sprites.py -- OUT_DIR [kind,kind,...]
#
# Every model is original, built here from primitives (boxes, cylinders, cones, low spheres); no downloaded asset is
# used, so the renders and the saved sprites.blend are the project's own work (MIT, like the repository). Writes
# OUT_DIR/<kind>/<variant>_<heading>_<frame>.png (RGBA, the 3x size), OUT_DIR/meta.json and, when every kind is
# built, tools/blender/atlas/sprites.blend (all the models, one collection each). Step 2: pack.py.
#
# Camera: orthographic, three-quarter view from the south, ELEV degrees above the horizon, the sun from the north-west
# (the map's light). A model points +X; heading h of n turns it -h*360/n degrees about Z, so heading 0 moves right on
# screen and headings go clockwise (screen y points down), matching atan2(dy, dx) in map space. The ground point
# (0, 0, 0) is the sprite's anchor. Units: people and animals in metres (1 unit = 1 m); road vehicles in the street
# layer's "unit" (a motorbike's length, 1.9 m; long vehicles are modelled shorter than life, as on the map); boats in
# their own length (1 unit = the boat).
import bpy, json, math, os, sys
from mathutils import Matrix

ELEV = 50
SKIN, HAIR, GREYH = "#d9a77c", "#2a2622", "#c9c6bf"
STRAW = "#e3cf8a"
TYRE = "#2a2622"
GLASS = "#24303c"

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else "sprite_renders")
ONLY = set(argv[1].split(",")) if len(argv) > 1 and argv[1] else None
HERE = os.path.dirname(os.path.abspath(__file__))

# --- scene ----------------------------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
S.render.engine = "BLENDER_EEVEE"
S.eevee.taa_render_samples = 24
S.render.film_transparent = True
S.render.image_settings.file_format = "PNG"
S.render.image_settings.color_mode = "RGBA"
S.view_settings.view_transform = "Standard"
S.view_settings.look = "None"
world = bpy.data.worlds.new("w")
S.world = world
try:
    world.use_nodes = True
except Exception:
    pass
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.62, 0.66, 0.72, 1)
bg.inputs[1].default_value = 0.9

cam_data = bpy.data.cameras.new("cam")
cam_data.type = "ORTHO"
cam = bpy.data.objects.new("cam", cam_data)
S.collection.objects.link(cam)
S.camera = cam
tilt = math.radians(90 - ELEV)
cam.rotation_euler = (tilt, 0, 0)
cam.location = (0, -30 * math.sin(tilt), 30 * math.cos(tilt))
cam_data.clip_end = 100

sun_data = bpy.data.lights.new("sun", "SUN")
sun_data.energy = 3.2
sun_data.angle = math.radians(8)
sun = bpy.data.objects.new("sun", sun_data)
S.collection.objects.link(sun)
sun.rotation_euler = (math.radians(40), math.radians(-28), math.radians(-35))  # from the upper left (north-west)

# --- primitives ---------------------------------------------------------------------------------------------------------
MATS = {}


def mat(hexc, alpha=1.0, emit=False):
    key = (hexc, alpha, emit)
    if key in MATS:
        return MATS[key]
    m = bpy.data.materials.new(f"m{hexc}{alpha}{int(emit)}")
    c = tuple(int(hexc[i:i + 2], 16) / 255 for i in (1, 3, 5))
    c = tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = c
    p.inputs["Roughness"].default_value = 0.75
    if emit:
        p.inputs["Emission Color"].default_value = c
        p.inputs["Emission Strength"].default_value = 1.0
    if alpha < 1:
        p.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    MATS[key] = m
    return m


COLL = None


def part(kind, dims, col, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, off=(0, 0, 0), verts=8, r2=0.0, alpha=1.0):
    """A primitive of size dims (x, y, z) in metres, its geometry shifted by off (so the origin is the pivot)."""
    if kind == "box":
        bpy.ops.mesh.primitive_cube_add(size=1)
    elif kind == "cyl":  # axis along Z
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=0.5, depth=1)
    elif kind == "sph":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=verts, ring_count=max(4, verts // 2), radius=0.5)
    elif kind == "cone":
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=0.5, radius2=r2 / 2, depth=1)
    o = bpy.context.active_object
    for c in list(o.users_collection):
        c.objects.unlink(o)
    COLL.objects.link(o)
    o.data.transform(Matrix.Diagonal((*dims, 1)))
    o.data.transform(Matrix.Translation(off))
    o.parent = parent
    o.location = loc
    o.rotation_euler = rot
    o.data.materials.append(mat(col, alpha))
    return o


def empty(name, parent=None, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    COLL.objects.link(e)
    e.parent = parent
    e.location = loc
    return e


def shadow(root, lx, ly):
    """A soft ground shadow under the model (flat ellipse, a little to the south-east)."""
    part("cyl", (lx, ly, 0.004), "#000000", loc=(0.06 * lx, -0.08 * ly, 0.003), parent=root, verts=20, alpha=0.28)


R = math.radians

# --- people -------------------------------------------------------------------------------------------------------------
# A person faces +X. LOOK: top, bottom colours and extras. pose: walk | sit (motorbike) | pedal | row | sitlow
LOOKS = {
    "nonla": dict(top="#4a7fc0", bottom="#2c3a5a", hat="nonla"),
    "aodai": dict(top="#f4f1ea", bottom="#f4f1ea", hat="hairlong", tunic="#f4f1ea"),
    "aodai_red": dict(top="#c8384a", bottom="#f4f1ea", hat="hairlong", tunic="#c8384a"),
    "baba": dict(top="#5b4636", bottom="#2a2622", hat="nonla", scarf="#e8e4da"),
    "school": dict(top="#f6f4ee", bottom="#1f3554", hat="hair", scale=0.76, redscarf=True, backpack="#2f6db5"),
    "elder": dict(top="#7f9fbf", bottom="#3d3a36", hat="grey", stoop=14, cane=True),
    "office": dict(top="#f6f4ee", bottom="#2c3a5a", hat="hair", bag="#3a2a1e"),
    "vendor": dict(top="#3d5a3a", bottom="#2a2622", hat="nonla", ganh=True),
    "farmer_carry": dict(top="#4a7fc0", bottom="#2c3a5a", hat="nonla", ganh="sheaves"),  # rice sheaves home on a pole
    "worker": dict(top="#ff8a1e", bottom="#3a3f48", hat="hardhat", vis=True),
    "rain": dict(top="#2f7fd8", bottom="#2c3a5a", hat="hood", poncho="#2f7fd8"),
    "winter": dict(top="#b8433a", bottom="#2c3a5a", hat="woolly", scarf="#e8b84a", bulky=True),
    "pattern": dict(top="#3a4a7a", bottom="#3a4a7a", hat="headcloth", bands=("#d8302a", "#e8b84a", "#d24a7a")),
    # riders
    "rider_red": dict(top="#d8483a", bottom="#2c3a5a", hat="helmet", helmet="#f4f1e8"),
    "rider_blue": dict(top="#2f6db5", bottom="#3a3f48", hat="helmet", helmet="#d8302a"),
    "rider_green": dict(top="#3d9a5b", bottom="#2c3a5a", hat="helmet", helmet="#2a2622"),
    "rider_yellow": dict(top="#e9c547", bottom="#2c3a5a", hat="helmet", helmet="#2f6db5"),
    "kid_pillion": dict(top="#f6f4ee", bottom="#1f3554", hat="helmet", helmet="#e9c547", scale=0.72, redscarf=True),
    "cyclist": dict(top="#e8e4da", bottom="#3d3a36", hat="nonla"),
    "passenger": dict(top="#c8384a", bottom="#f4f1ea", hat="hair"),
    "boatman": dict(top="#5b4636", bottom="#2a2622", hat="nonla"),
}


def person(root, look, pose="walk", at=(0, 0, 0)):
    L = LOOKS[look]
    sc = L.get("scale", 1.0)
    body = empty("body", root, at)
    body.scale = (sc, sc, sc)
    hip = 0.78
    legs, arms = [], []
    pelvis = empty("pelvis", body, (0, 0, hip))
    for side in (1, -1):
        th = part("box", (0.13, 0.12, 0.4), L["bottom"], loc=(0, 0.085 * side, 0), off=(0, 0, -0.2), parent=pelvis)
        sh = part("box", (0.11, 0.11, 0.38), L["bottom"], loc=(0, 0, -0.4), off=(0, 0, -0.19), parent=th)
        part("box", (0.2, 0.11, 0.06), "#2a2622", loc=(0.04, 0, -0.38), parent=sh)
        legs.append((th, sh))
    torso = empty("torso", pelvis, (0, 0, 0))
    bulk = 1.18 if L.get("bulky") else 1.0
    part("box", (0.21 * bulk, 0.34 * bulk, 0.56), L["top"], off=(0, 0, 0.28), parent=torso)
    if L.get("tunic"):  # áo dài: front and back flaps to below the knee
        for sx in (1, -1):
            part("box", (0.03, 0.26, 0.5), L["tunic"], loc=(0.1 * sx, 0, 0.05), off=(0, 0, -0.2), parent=torso)
    if L.get("vis"):
        for z in (0.2, 0.38):
            part("box", (0.22, 0.35, 0.04), "#f2e23a", loc=(0, 0, z), parent=torso)
    if L.get("bands"):
        for i, c in enumerate(L["bands"]):
            part("box", (0.22, 0.35, 0.05), c, loc=(0, 0, 0.12 + 0.12 * i), parent=torso)
        part("box", (0.24, 0.38, 0.36), L["top"], loc=(0, 0, -0.05), off=(0, 0, -0.15), parent=torso)  # skirt
        part("box", (0.25, 0.39, 0.05), L["bands"][0], loc=(0, 0, -0.33), parent=torso)
    if L.get("poncho"):
        part("cone", (0.62, 0.66, 0.85), L["poncho"], loc=(0, 0, 0.6), off=(0, 0, -0.42), parent=torso, verts=10, r2=0.35)
    if L.get("scarf"):
        part("box", (0.2, 0.3, 0.08), L["scarf"], loc=(0, 0, 0.53), parent=torso)
    if L.get("redscarf"):
        part("box", (0.04, 0.16, 0.1), "#d8302a", loc=(0.11, 0, 0.47), parent=torso)
    if L.get("backpack"):
        part("box", (0.14, 0.3, 0.34), L["backpack"], loc=(-0.17, 0, 0.3), parent=torso)
    if L.get("stoop"):
        torso.rotation_euler = (0, R(L["stoop"]), 0)
    for side in (1, -1):
        a = part("box", (0.09, 0.09, 0.52), L["top"] if not L.get("poncho") else L["poncho"], loc=(0, (0.2 * bulk + 0.03) * side, 0.53),
                 off=(0, 0, -0.26), parent=torso)
        part("box", (0.08, 0.08, 0.08), SKIN, loc=(0, 0, -0.52), parent=a)
        arms.append(a)
    head = empty("head", torso, (0.01, 0, 0.62))
    part("box", (0.07, 0.07, 0.06), SKIN, loc=(0, 0, 0), parent=head)
    part("sph", (0.21, 0.2, 0.23), SKIN, loc=(0.01, 0, 0.13), parent=head, verts=8)
    hat = L["hat"]
    if hat in ("hair", "hairlong", "grey"):
        part("sph", (0.22, 0.21, 0.16), GREYH if hat == "grey" else HAIR, loc=(-0.02, 0, 0.19), parent=head, verts=8)
        if hat == "hairlong":
            part("box", (0.06, 0.16, 0.3), HAIR, loc=(-0.1, 0, 0.12), off=(0, 0, -0.1), parent=head)
    elif hat == "nonla":
        part("sph", (0.22, 0.21, 0.16), HAIR, loc=(-0.02, 0, 0.18), parent=head, verts=8)
        part("cone", (0.6, 0.6, 0.2), STRAW, loc=(0, 0, 0.32), parent=head, verts=14)
    elif hat == "helmet":
        part("sph", (0.27, 0.25, 0.24), L["helmet"], loc=(0, 0, 0.18), parent=head, verts=10)
        part("box", (0.04, 0.2, 0.06), GLASS, loc=(0.12, 0, 0.14), parent=head)
    elif hat == "hardhat":
        part("sph", (0.28, 0.26, 0.2), "#f2e23a", loc=(0, 0, 0.21), parent=head, verts=10)
        part("cyl", (0.32, 0.3, 0.02), "#f2e23a", loc=(0.01, 0, 0.18), parent=head, verts=12)
    elif hat == "hood":
        part("sph", (0.28, 0.27, 0.28), L["poncho"], loc=(-0.02, 0, 0.15), parent=head, verts=10)
    elif hat == "woolly":
        part("sph", (0.24, 0.23, 0.18), L["scarf"], loc=(-0.01, 0, 0.2), parent=head, verts=8)
        part("sph", (0.07, 0.07, 0.07), "#f2efe6", loc=(-0.01, 0, 0.3), parent=head, verts=6)
    elif hat == "headcloth":
        part("box", (0.25, 0.24, 0.12), L["bands"][0], loc=(-0.01, 0, 0.22), parent=head)
    extras = {}
    if L.get("cane"):
        extras["cane"] = part("cyl", (0.025, 0.025, 0.8), "#8a5a2e", loc=(0.25, -0.2, 0.4), parent=body, verts=5)
    if L.get("bag"):
        part("box", (0.25, 0.06, 0.18), L["bag"], loc=(0, -0.05, -0.45), parent=arms[1])
    if L.get("ganh"):  # a carrying pole over the right shoulder, a basket at each end
        g = empty("ganh", torso, (0, -0.16, 0.6))
        part("box", (1.3, 0.035, 0.035), "#a87a3e", parent=g)
        for x, c in ((0.62, "#7fae3a"), (-0.62, "#e8b84a")):
            if L["ganh"] == "sheaves":  # a bundle of cut rice hanging from each end, tied at the middle
                part("cyl", (0.3, 0.3, 0.62), "#e3c25a", loc=(x, -0.02, -0.34), parent=g, verts=8)
                part("cyl", (0.32, 0.32, 0.05), "#8a6a2e", loc=(x, -0.02, -0.3), parent=g, verts=8)
                continue
            part("cyl", (0.34, 0.34, 0.2), "#a87a3e", loc=(x, -0.02, -0.55), parent=g, verts=10)
            part("sph", (0.3, 0.3, 0.12), c, loc=(x, -0.02, -0.44), parent=g, verts=8)
            for dy in (0.12, -0.12):
                part("box", (0.012, 0.012, 0.42), "#5b4636", loc=(x, -0.02 + dy, -0.25), parent=g)
        extras["ganh"] = g
        arms[1].rotation_euler = (R(-15), R(-150), 0)
    if pose == "plant":  # a bundle of seedlings in the left hand
        part("cyl", (0.09, 0.09, 0.2), "#7fc24a", loc=(0, 0, -0.58), parent=arms[1], verts=6)
    if pose == "reap":  # a sickle in the right hand, a handful of cut stalks in the left
        part("box", (0.03, 0.03, 0.14), "#8a5a2e", loc=(0, 0, -0.6), parent=arms[0])
        part("box", (0.2, 0.03, 0.03), "#c9c6bf", loc=(0.09, 0, -0.67), rot=(0, R(-20), 0), parent=arms[0])
        part("cyl", (0.1, 0.1, 0.3), "#e3c25a", loc=(0.03, 0, -0.6), parent=arms[1], verts=6)

    def walk(fi, nf, speed=1.0):
        ph = 2 * math.pi * fi / nf
        amp = R(26) * speed
        for k, (th, sh) in enumerate(legs):
            a = amp * math.sin(ph + k * math.pi)
            th.rotation_euler = (0, a, 0)
            sh.rotation_euler = (0, max(0.0, a) * 1.1, 0)
        for k, a in enumerate(arms):
            if L.get("ganh") and k == 1:
                continue
            a.rotation_euler = (0, -0.8 * amp * math.sin(ph + k * math.pi), 0)
        body.location = (at[0], at[1], at[2] + 0.02 * abs(math.cos(ph)) * sc)
        if "ganh" in extras:
            extras["ganh"].location = (0, -0.16, 0.6 + 0.025 * math.cos(2 * ph))

    def sit(fi, nf, lean=12, reach=-62):
        body.location = (at[0], at[1], at[2] + 0.012 * (fi % 2))
        for th, sh in legs:
            th.rotation_euler = (0, R(-82), 0)
            sh.rotation_euler = (0, R(78), 0)
        torso.rotation_euler = (0, R(lean), 0)
        for a in arms:
            a.rotation_euler = (0, R(reach), 0)

    def pedal(fi, nf):
        ph = 2 * math.pi * fi / nf
        body.location = at
        for k, (th, sh) in enumerate(legs):
            a = R(-55) + R(22) * math.sin(ph + k * math.pi)
            th.rotation_euler = (0, a, 0)
            sh.rotation_euler = (0, -a * 0.9, 0)
        torso.rotation_euler = (0, R(16), 0)
        for a in arms:
            a.rotation_euler = (0, R(-55), 0)

    def row(fi, nf):  # standing at the stern, pushing an oar (Mekong style)
        ph = 2 * math.pi * fi / nf
        body.location = at
        torso.rotation_euler = (0, R(10 + 8 * math.sin(ph)), 0)
        for k, a in enumerate(arms):
            a.rotation_euler = (0, R(-50 - 20 * math.sin(ph)), 0)
        for th, sh in legs:
            th.rotation_euler = (0, 0, 0)
            sh.rotation_euler = (0, 0, 0)

    def plant(fi, nf):  # bent double in the paddy, pushing seedlings into the mud and straightening the arm again
        body.location = (at[0], at[1], at[2] - 0.05)
        for k, (th, sh) in enumerate(legs):
            th.rotation_euler = (0, R(-12 if k else 6), 0)
            sh.rotation_euler = (0, R(14), 0)
        torso.rotation_euler = (0, R(72), 0)
        head.rotation_euler = (0, R(-25), 0)
        arms[0].rotation_euler = (0, R(-40 if fi % 2 == 0 else -88), 0)
        arms[1].rotation_euler = (R(-12), R(-62), 0)

    def reap(fi, nf):  # bent over the stalks, the sickle sweeping in, the left hand gathering
        body.location = (at[0], at[1], at[2] - 0.04)
        for k, (th, sh) in enumerate(legs):
            th.rotation_euler = (0, R(-14 if k else 10), 0)
            sh.rotation_euler = (0, R(16), 0)
        torso.rotation_euler = (0, R(52), 0)
        head.rotation_euler = (0, R(-20), 0)
        arms[0].rotation_euler = (R(-35), R(-45), 0) if fi % 2 == 0 else (R(15), R(-75), 0)
        arms[1].rotation_euler = (R(10), R(-55 if fi % 2 == 0 else -40), 0)

    poses = {"walk": walk, "sit": sit, "pedal": pedal, "row": row, "plant": plant, "reap": reap,
             "sitlow": lambda fi, nf: sit(fi, nf, lean=0, reach=-20)}
    return poses[pose]


# --- vehicles -----------------------------------------------------------------------------------------------------------
U = 1.9  # metres per street unit (a motorbike's length)


def wheel(parent, x, y, z, r, w=0.09, col=TYRE):
    part("cyl", (2 * r, 2 * r, w), col, loc=(x, y, z), rot=(R(90), 0, 0), parent=parent, verts=10)


def two_wheeler(style, rider, paint="#3a3f48"):
    def build(root):
        L = 1.9
        wheel(root, 0.66, 0, 0.24, 0.24)
        wheel(root, -0.66, 0, 0.24, 0.24)
        if style in ("scooter", "escooter", "delivery"):
            part("box", (1.2, 0.36, 0.34), paint, loc=(-0.12, 0, 0.42), parent=root)  # body
            part("box", (0.3, 0.42, 0.62), paint, loc=(0.48, 0, 0.6), rot=(0, R(-14), 0), parent=root)  # front shield
            part("box", (0.62, 0.3, 0.1), "#2a2622", loc=(-0.2, 0, 0.66), parent=root)  # seat
            if style == "delivery":
                part("box", (0.42, 0.44, 0.42), "#d8483a", loc=(-0.62, 0, 0.92), parent=root)
                part("box", (0.43, 0.45, 0.05), "#f2efe6", loc=(-0.62, 0, 0.98), parent=root)
        elif style in ("underbone", "cargo"):
            part("box", (1.25, 0.18, 0.2), paint, loc=(0, 0, 0.42), parent=root)
            part("box", (0.36, 0.3, 0.3), paint, loc=(0.42, 0, 0.62), parent=root)
            part("box", (0.6, 0.24, 0.1), "#2a2622", loc=(-0.2, 0, 0.66), parent=root)
            if style == "cargo":  # a big bundle of goods behind the rider
                part("box", (0.7, 1.4, 0.55), "#8a5a2e", loc=(-0.72, 0, 0.98), parent=root)
                part("box", (0.6, 1.0, 0.25), "#e3cf8a", loc=(-0.72, 0, 1.36), parent=root)
                part("box", (0.72, 0.06, 0.58), "#2f6db5", loc=(-0.72, 0.3, 0.98), parent=root)
        elif style == "sport":
            part("box", (1.3, 0.22, 0.26), paint, loc=(0, 0, 0.46), parent=root)
            part("box", (0.46, 0.34, 0.24), paint, loc=(0.18, 0, 0.7), parent=root)  # tank
            part("box", (0.5, 0.26, 0.1), "#2a2622", loc=(-0.32, 0, 0.72), parent=root)
        part("box", (0.06, 0.62, 0.04), "#2a2622", loc=(0.5, 0, 0.98), parent=root)  # handlebar
        part("box", (0.06, 0.12, 0.08), "#f4f1d0", loc=(0.68, 0, 0.78), parent=root)  # headlight
        pose = person(root, rider, "sit", at=(-0.16, 0, 0.62 - 0.78 + 0.1))
        return pose, None
    return build


def scooter_pillion(paint, rider, kid):
    def build(root):
        pose, _ = two_wheeler("scooter", rider, paint)(root)
        p2 = person(root, kid, "sit", at=(-0.56, 0, 0.62 - 0.78 * 0.72 + 0.1))
        def both(fi, nf):
            pose(fi, nf); p2(fi, nf)
        return both, None
    return build


def bicycle(rider):
    def build(root):
        wheel(root, 0.55, 0, 0.33, 0.33, 0.05)
        wheel(root, -0.55, 0, 0.33, 0.33, 0.05)
        part("box", (1.0, 0.05, 0.05), "#2f5f9a", loc=(0, 0, 0.55), parent=root)
        part("box", (0.05, 0.05, 0.45), "#2f5f9a", loc=(-0.15, 0, 0.5), parent=root)
        part("box", (0.05, 0.5, 0.04), "#2a2622", loc=(0.48, 0, 0.92), parent=root)
        part("box", (0.25, 0.14, 0.05), "#2a2622", loc=(-0.2, 0, 0.82), parent=root)
        pose = person(root, rider, "pedal", at=(-0.22, 0, 0.84 - 0.78))
        return pose, None
    return build


def xichlo():
    def build(root):  # passenger seat in front on two wheels, the driver pedalling behind
        for y in (0.42, -0.42):
            wheel(root, 0.55, y, 0.3, 0.3, 0.05)
        wheel(root, -0.95, 0, 0.3, 0.3, 0.05)
        part("box", (0.6, 0.8, 0.12), "#2a2622", loc=(0.5, 0, 0.48), parent=root)
        part("box", (0.12, 0.8, 0.55), "#2a2622", loc=(0.22, 0, 0.75), parent=root)  # back rest
        part("box", (0.7, 0.86, 0.05), "#f4f1e8", loc=(0.32, 0, 1.15), rot=(0, R(-12), 0), parent=root)  # hood
        part("box", (1.0, 0.06, 0.06), "#2a2622", loc=(-0.45, 0, 0.5), parent=root)
        part("box", (0.25, 0.14, 0.05), "#2a2622", loc=(-0.85, 0, 0.92), parent=root)
        p1 = person(root, "passenger", "sitlow", at=(0.42, 0, 0.55 - 0.78))
        p2 = person(root, "cyclist", "pedal", at=(-0.85, 0, 0.94 - 0.78))
        def both(fi, nf):
            p1(fi, nf); p2(fi, nf)
        return both, None
    return build


def car(body, paint, length, width):
    """Cars and lorries, modelled length x width in metres (street units x 1.9)."""
    def build(root):
        L, W = length, width
        wr = 0.32 if body not in ("bus", "coach", "boxtruck", "container") else 0.42
        for x in (L * 0.32, -L * 0.32):
            for y in (W * 0.42, -W * 0.42):
                wheel(root, x, y, wr, wr, 0.22)
        if body in ("sedan", "taxi", "hatch", "suv", "mpv"):
            h = {"sedan": 0.62, "taxi": 0.62, "hatch": 0.66, "suv": 0.78, "mpv": 0.78}[body]
            ch = {"sedan": 0.42, "taxi": 0.42, "hatch": 0.46, "suv": 0.52, "mpv": 0.62}[body]
            cl = {"sedan": 0.5, "taxi": 0.5, "hatch": 0.62, "suv": 0.66, "mpv": 0.76}[body]
            cx = {"sedan": -0.04, "taxi": -0.04, "hatch": -0.12, "suv": -0.08, "mpv": -0.06}[body]
            part("box", (L, W, h), paint, loc=(0, 0, 0.2 + h / 2), parent=root)
            part("box", (L * cl, W * 0.9, ch), GLASS, loc=(L * cx, 0, 0.2 + h + ch / 2 - 0.02), parent=root)
            part("box", (L * cl * 0.86, W * 0.86, 0.06), paint, loc=(L * cx, 0, 0.2 + h + ch), parent=root)
            part("box", (0.05, W * 0.8, 0.1), "#f4f1d0", loc=(L / 2, 0, 0.2 + h * 0.7), parent=root)
            if body == "taxi":
                part("box", (0.3, 0.5, 0.14), "#ffd85a", loc=(L * cx, 0, 0.2 + h + ch + 0.1), parent=root)
        elif body == "pickup":
            part("box", (L, W, 0.62), paint, loc=(0, 0, 0.51), parent=root)
            part("box", (L * 0.42, W * 0.9, 0.48), GLASS, loc=(L * 0.1, 0, 1.04), parent=root)
            part("box", (L * 0.36, W * 0.86, 0.06), paint, loc=(L * 0.1, 0, 1.28), parent=root)
            part("box", (L * 0.36, W * 0.8, 0.05), "#2a2622", loc=(-L * 0.3, 0, 0.84), parent=root)  # the open bed
        elif body in ("bus", "coach"):
            part("box", (L, W, 2.0), paint, loc=(0, 0, 1.25), parent=root)
            part("box", (L * 0.96, W * 1.01, 0.5), GLASS, loc=(0, 0, 1.6), parent=root)
            if body == "coach":
                part("box", (L * 0.96, W * 1.01, 0.4), GLASS, loc=(0, 0, 0.95), parent=root)
                part("box", (L * 1.001, W * 1.02, 0.12), "#2f6db5", loc=(0, 0, 1.28), parent=root)
            part("box", (0.06, W * 0.9, 0.8), GLASS, loc=(L / 2, 0, 1.5), parent=root)
            part("box", (L * 0.98, W * 0.96, 0.06), "#f4f1e8" if body == "bus" else paint, loc=(0, 0, 2.27), parent=root)
            part("box", (L * 0.2, W * 0.5, 0.2), "#c9c2b0", loc=(-L * 0.25, 0, 2.35), parent=root)  # roof unit
        elif body in ("boxtruck", "container"):
            cab = 1.5
            part("box", (cab, W, 1.7), paint, loc=(L / 2 - cab / 2, 0, 1.15), parent=root)
            part("box", (0.06, W * 0.86, 0.6), GLASS, loc=(L / 2, 0, 1.55), parent=root)
            part("box", (cab * 0.4, W * 0.9, 0.06), GLASS, loc=(L / 2 - cab * 0.25, 0, 2.02), rot=(0, 0, 0), parent=root)
            bl = L - cab - 0.1
            if body == "boxtruck":
                part("box", (bl, W * 1.02, 2.2), "#f4f1e8", loc=(-L / 2 + bl / 2, 0, 1.4), parent=root)
            else:
                part("box", (bl, W * 0.9, 0.2), "#3a3f48", loc=(-L / 2 + bl / 2, 0, 0.6), parent=root)
                part("box", (bl * 0.98, W * 1.0, 2.0), "#b5452e", loc=(-L / 2 + bl / 2, 0, 1.7), parent=root)
                for i in range(9):
                    part("box", (0.05, W * 1.02, 1.9), "#8a3524", loc=(-L / 2 + 0.2 + i * bl / 9, 0, 1.7), parent=root)
        return None, None
    return build


# --- boats (modelled in metres, rendered per boat length) ------------------------------------------------------------


def prism(root, outline, z0, z1, col, shrink=0.75):
    """A hull-like solid: the outline (x, y pairs, counter-clockwise) at z1, shrunk towards its middle at z0."""
    n = len(outline)
    vs = [(x * shrink, y * shrink, z0) for x, y in outline] + [(x, y, z1) for x, y in outline]
    fs = [list(range(n))[::-1], list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    me = bpy.data.meshes.new("hull")
    me.from_pydata(vs, [], fs)
    o = bpy.data.objects.new("hull", me)
    COLL.objects.link(o)
    o.parent = root
    me.materials.append(mat(col))
    return o


def hull(root, L, W, H, col, deck=None, taper=0.3, stern=0.8, pointed=False):
    bl = L * taper
    sw = W / 2 * (0.2 if pointed else stern)
    out = [(-L / 2, -sw), (L / 2 - bl, -W / 2), (L / 2, 0), (L / 2 - bl, W / 2), (-L / 2, sw)]
    if pointed:
        out = [(-L / 2, 0), (-L / 2 + bl, -W / 2), (L / 2 - bl, -W / 2), (L / 2, 0), (L / 2 - bl, W / 2), (-L / 2 + bl, W / 2)]
    prism(root, out, 0, H, col)
    if deck:
        prism(root, [(x * 0.9, y * 0.82) for x, y in out], H, H + 0.03 * H + 0.01, deck, shrink=1.0)


def boat(kind):
    def build(root):
        pose = None
        if kind == "thung":  # round basket boat with a fisher and an oar
            part("cyl", (2.0, 2.0, 0.45), "#8a6a3c", loc=(0, 0, 0.22), parent=root, verts=16)
            part("cyl", (2.08, 2.08, 0.08), "#c9a86a", loc=(0, 0, 0.45), parent=root, verts=16)
            part("cyl", (1.8, 1.8, 0.04), "#5b4636", loc=(0, 0, 0.44), parent=root, verts=16)
            pr = person(root, "boatman", "sitlow", at=(-0.1, 0, 0.45 - 0.78 + 0.2))
            oar = part("box", (0.05, 1.8, 0.05), "#a87a3e", loc=(0.3, 0, 0.9), parent=root)
            def pose(fi, nf):
                pr(fi, nf); oar.rotation_euler = (R(20 if fi % 2 else -20), 0, R(15 if fi % 2 else -15))
        elif kind in ("sampan", "ghe"):
            L, W = (6.0, 1.3) if kind == "sampan" else (9.0, 2.0)
            hull(root, L, W, 0.5, "#8a5a2e", deck="#6a4426", taper=0.25, pointed=True)
            if kind == "ghe":  # an arched woven roof amidships
                part("cyl", (3.2, 1.8, 1.6), "#d9c79a", loc=(-0.6, 0, 0.55), rot=(0, R(90), 0), parent=root, verts=10)
            else:
                for x, c in ((0.6, "#7fae3a"), (-0.4, "#e8b84a"), (-1.2, "#d8483a")):
                    part("box", (0.6, 0.8, 0.25), c, loc=(x, 0, 0.6), parent=root)
            pr = person(root, "boatman", "row", at=(-L * 0.4, 0, 0.5))
            oar = part("box", (1.8, 0.05, 0.05), "#a87a3e", loc=(-L * 0.4 - 0.6, -0.3, 1.2), rot=(0, R(30), R(15)), parent=root)
            def pose(fi, nf):
                pr(fi, nf); oar.rotation_euler = (0, R(30), R(15 if fi % 2 else -10))
        elif kind == "motorboat":
            hull(root, 5.0, 1.8, 0.6, "#f4f1e8", deck="#c9c2b0", taper=0.3)
            part("box", (1.2, 1.3, 0.6), "#2f6f8f", loc=(0, 0, 0.9), parent=root)
            part("box", (0.3, 1.2, 0.4), GLASS, loc=(0.6, 0, 0.9), parent=root)
        elif kind == "trawler":
            hull(root, 14.0, 4.6, 1.6, "#3b7fc4", deck="#c8392e", taper=0.28)
            part("box", (3.0, 3.0, 2.0), "#f4f1e6", loc=(-1.0, 0, 2.6), parent=root)
            part("box", (0.3, 2.6, 0.7), GLASS, loc=(0.52, 0, 3.0), parent=root)
            part("cyl", (0.2, 0.2, 5.0), "#3a3f48", loc=(2.8, 0, 4.0), parent=root, verts=6)
            for i in range(8):  # squid lamps on a line
                part("sph", (0.4, 0.4, 0.4), "#fff6c8", loc=(-5 + i * 1.4, 0, 2.3), parent=root, verts=6)
            part("box", (11.0, 0.06, 0.06), "#2a2622", loc=(-0.2, 0, 2.3), parent=root)
        elif kind in ("barge", "sandbarge"):
            L, W = 22.0, 6.0
            part("box", (L, W, 1.6), "#3a3f48" if kind == "sandbarge" else "#7a5a34", loc=(0, 0, 0.8), parent=root)
            part("box", (2.4, 4.6, 2.0), "#f2efe6", loc=(-L / 2 + 1.6, 0, 2.6), parent=root)
            part("box", (0.2, 4.0, 0.6), GLASS, loc=(-L / 2 + 2.85, 0, 3.0), parent=root)
            if kind == "sandbarge":
                part("sph", (15.0, 4.6, 2.6), "#d8c08a", loc=(1.6, 0, 1.6), parent=root, verts=12)
            else:
                part("box", (16.0, 5.2, 1.0), "#d9c49a", loc=(1.6, 0, 2.1), parent=root)
                for i in range(6):
                    part("box", (0.15, 5.3, 1.05), "#a8916a", loc=(-5.5 + i * 2.8, 0, 2.15), parent=root)
        elif kind in ("container", "tanker", "bulk"):
            L, W = 120.0, 20.0
            col = {"container": "#2f5f8a", "tanker": "#9a3a30", "bulk": "#2b2f36"}[kind]
            hull(root, L, W, 10.0, col, deck="#c9c2b0" if kind != "tanker" else "#7a4a3a", taper=0.18)
            part("box", (10.0, 18.0, 14.0), "#f2f2ee", loc=(-L / 2 + 10, 0, 17), parent=root)  # the bridge, aft
            part("box", (1.0, 16.0, 4.0), GLASS, loc=(-L / 2 + 15.1, 0, 21), parent=root)
            part("cyl", (4.0, 4.0, 8.0), "#d8302a", loc=(-L / 2 + 6, 0, 26), parent=root, verts=8)
            if kind == "container":
                cols = ["#b5452e", "#3c6e9e", "#d8813a", "#6f7a3a", "#c8503c", "#e8e4da", "#3d9a5b"]
                for i in range(7):
                    for j in range(3):
                        h = 2.6 * (2 + (i * 3 + j) % 3)
                        part("box", (11.0, 5.6, h), cols[(i * 2 + j) % len(cols)], loc=(-L / 2 + 26 + i * 11.6, (j - 1) * 5.9, 10 + h / 2), parent=root)
            elif kind == "tanker":
                part("box", (L * 0.6, 2.0, 1.0), "#d9d4c8", loc=(6, 0, 10.6), parent=root)
                for i in range(4):
                    part("cyl", (4, 4, 1.5), "#d9d4c8", loc=(-10 + i * 16, 0, 10.8), parent=root, verts=10)
            else:
                for i in range(5):
                    part("box", (9.0, 14.0, 1.5), "#7a6a4a", loc=(-14 + i * 15, 0, 10.8), parent=root)
        return pose, None
    return build


# --- animals ------------------------------------------------------------------------------------------------------------


def buffalo(graze=False):
    def build(root):
        body = empty("b", root, (0, 0, 0))
        part("box", (1.8, 0.8, 0.75), "#4a4644", loc=(0, 0, 1.0), parent=body)
        neck = empty("neck", body, (0.85, 0, 1.15))  # the head pivots at the neck (grazing: down to the grass)
        part("box", (0.5, 0.45, 0.45), "#3d3a36", loc=(0.25, 0, -0.15), rot=(0, R(25), 0), parent=neck)
        if graze:
            part("box", (0.45, 0.36, 0.36), "#433f3c", loc=(0.0, 0, 0.0), parent=neck)  # the neck, seen when the head is down
        for s in (1, -1):  # swept-back horns
            part("box", (0.08, 0.55, 0.08), "#c9c2b0", loc=(0.2, s * 0.3, 0.17), rot=(R(s * 20), 0, R(s * 30)), parent=neck)
        legs = []
        for x in (0.65, -0.65):
            for y in (0.28, -0.28):
                legs.append(part("box", (0.16, 0.16, 0.65), "#3d3a36", loc=(x, y, 0.65), off=(0, 0, -0.32), parent=body))
        part("box", (0.04, 0.04, 0.5), "#3d3a36", loc=(-0.92, 0, 1.0), off=(0, 0, -0.25), rot=(0, R(-15), 0), parent=body)

        def pose(fi, nf):
            if graze:  # frame 0 head down cropping the grass, frame 1 head up chewing
                neck.location = (1.05, 0, 0.78) if fi == 0 else (0.85, 0, 1.15)
                neck.rotation_euler = (0, R(50 if fi == 0 else 0), R(8 if fi == 0 else -6))
                return
            ph = 2 * math.pi * fi / nf
            for k, l in enumerate(legs):
                l.rotation_euler = (0, R(18) * math.sin(ph + (k in (0, 3)) * math.pi), 0)
        return pose, None
    return build


def ducks():
    def build(root):
        spots = [(0.0, 0.0), (0.5, 0.35), (0.45, -0.4), (-0.5, 0.2), (-0.45, -0.35), (0.95, 0.0), (-0.05, 0.6), (-0.1, -0.65), (-0.95, -0.05)]
        bods = []
        for i, (x, y) in enumerate(spots):
            d = empty("d", root, (x, y, 0))
            part("sph", (0.42, 0.24, 0.2), "#f6f4ee", loc=(0, 0, 0.14), parent=d, verts=8)
            part("sph", (0.14, 0.13, 0.14), "#f6f4ee", loc=(0.2, 0, 0.3), parent=d, verts=6)
            part("box", (0.1, 0.05, 0.03), "#ff9b3a", loc=(0.3, 0, 0.29), parent=d)
            bods.append(d)

        def pose(fi, nf):
            for i, d in enumerate(bods):
                d.location.z = 0.04 if (i + fi) % 2 else 0.0
                d.rotation_euler = (0, 0, R(10 if (i + fi) % 2 else -10))
        return pose, None
    return build


def stall(awning):
    def build(root):  # a market stall: a table of goods under a two-colour striped awning on four poles
        part("box", (1.4, 0.9, 0.08), "#a87a3e", loc=(0, 0, 0.75), parent=root)
        for x, y, c in ((-0.4, -0.15, "#7fae3a"), (0.0, 0.15, "#e8b84a"), (0.4, -0.1, "#d8483a"), (-0.1, -0.2, "#f2efe6")):
            part("sph", (0.38, 0.3, 0.16), c, loc=(x, y, 0.84), parent=root, verts=8)
        for x in (-0.68, 0.68):
            for y in (-0.42, 0.42):
                part("box", (0.04, 0.04, 1.7), "#5b4636", loc=(x, y, 0.85), parent=root)
        for i in range(5):
            part("box", (0.3, 1.2, 0.04), awning[i % 2], loc=(-0.6 + i * 0.3, 0, 1.75), rot=(R(12), 0, 0), parent=root)
        return None, None
    return build


def egret():
    def build(root):  # in flight, about 1 m up; wings flap through four frames
        b = empty("b", root, (0, 0, 1.0))
        part("sph", (0.5, 0.16, 0.16), "#f8f6f0", parent=b, verts=8)
        part("box", (0.3, 0.06, 0.06), "#f8f6f0", loc=(0.3, 0, 0.04), rot=(0, R(-10), 0), parent=b)
        part("sph", (0.1, 0.09, 0.09), "#f8f6f0", loc=(0.47, 0, 0.07), parent=b, verts=6)
        part("box", (0.14, 0.025, 0.025), "#e8b84a", loc=(0.58, 0, 0.06), parent=b)
        part("box", (0.35, 0.03, 0.03), "#2a2622", loc=(-0.38, 0, -0.02), parent=b)  # legs trailing
        wings = []
        for s in (1, -1):
            wings.append((s, part("box", (0.32, 0.75, 0.025), "#f8f6f0", loc=(0.02, s * 0.06, 0.02), off=(0, s * 0.375, 0), parent=b)))

        def pose(fi, nf):
            a = [35, 8, -25, 8][fi % 4]
            for s, w in wings:
                w.rotation_euler = (R(-s * a), 0, 0)
        return pose, None
    return build


def egret_stand():
    def build(root):  # landed in the paddy on long legs; frame 0 neck up, frame 1 head down to feed
        b = empty("b", root, (0, 0, 0.55))
        part("sph", (0.42, 0.2, 0.22), "#f8f6f0", parent=b, verts=8)
        part("box", (0.22, 0.08, 0.12), "#f8f6f0", loc=(-0.25, 0, 0.0), rot=(0, R(15), 0), parent=b)  # folded wing tips
        for s in (1, -1):
            part("box", (0.03, 0.03, 0.55), "#2a2622", loc=(0.0, s * 0.05, -0.28), parent=b)
        neck = empty("n", b, (0.16, 0, 0.06))
        part("box", (0.06, 0.06, 0.34), "#f8f6f0", loc=(0, 0, 0.17), parent=neck)
        part("sph", (0.11, 0.09, 0.09), "#f8f6f0", loc=(0.03, 0, 0.36), parent=neck, verts=6)
        part("box", (0.16, 0.025, 0.025), "#e8b84a", loc=(0.15, 0, 0.35), parent=neck)

        def pose(fi, nf):
            neck.rotation_euler = (0, R(10 if fi == 0 else 115), 0)
        return pose, None
    return build


# --- the kinds ----------------------------------------------------------------------------------------------------------
# id, builder, headings, frames, fps (frames per second of motion), ppu (px per unit at 3x), unit (m), span (m, framing)
WALKERS = ["nonla", "aodai", "aodai_red", "baba", "school", "elder", "office", "vendor", "worker", "rain", "winter", "pattern"]
K = []
for w in WALKERS:
    K.append(dict(id=w, cls="people", build=(lambda w: lambda root: (person(root, w, "walk"), None))(w), n=8, f=4,
                  fps=4 if w == "elder" else 6, ppu=21, unit=1.0, span=1.25 if w != "vendor" else 1.5, shadow=(0.55, 0.45)))
V = dict(cls="vehicle", ppu=21, unit=U, shadow=(2.1, 0.7))
K += [
    dict(id="scooter", build=two_wheeler("scooter", "rider_red", "#f4f1e8"), variants=[
        two_wheeler("scooter", "rider_blue", "#3a3f48"), two_wheeler("scooter", "rider_yellow", "#b8322a"),
        scooter_pillion("#4a6fa8", "rider_green", "kid_pillion")], n=16, f=2, fps=6, span=1.5, **V),
    dict(id="underbone", build=two_wheeler("underbone", "rider_blue", "#b8322a"), variants=[two_wheeler("underbone", "rider_green", "#2a2622")],
         n=16, f=2, fps=6, span=1.5, **V),
    dict(id="sport", build=two_wheeler("sport", "rider_green", "#2a2622"), n=16, f=2, fps=6, span=1.5, **V),
    dict(id="escooter", build=two_wheeler("escooter", "rider_yellow", "#c7d9d2"), n=16, f=2, fps=6, span=1.5, **V),
    dict(id="delivery", build=two_wheeler("delivery", "rider_green", "#3a3f48"), n=16, f=2, fps=6, span=1.5, **V),
    dict(id="cargo", build=two_wheeler("cargo", "rider_red", "#3a3f48"), n=16, f=2, fps=6, span=1.7, **V),
    dict(id="bicycle", build=bicycle("cyclist"), variants=[bicycle("school")], n=16, f=2, fps=4, span=1.4, **V),
    dict(id="xichlo", build=xichlo(), n=16, f=2, fps=3, span=1.9, **V),
]
# (paint variants only where the kind is common: white and dark sedans and SUVs; one paint for the rest, to keep the atlas small)
for body, paints, lu, wu in [("sedan", ["#e8e4da", "#3a3f48"], 2.4, 0.95), ("hatch", ["#4a6fa8"], 2.0, 0.92),
                             ("suv", ["#3a3f48", "#e8e4da"], 2.5, 1.05), ("mpv", ["#9aa3ad"], 2.5, 1.0),
                             ("pickup", ["#7a2f2a"], 2.7, 1.0), ("taxi", ["#f4f1e8"], 2.4, 0.95),
                             ("bus", ["#2f7f8f"], 3.4, 1.25), ("coach", ["#f4f1e8"], 3.8, 1.25),
                             ("boxtruck", ["#4a6fa8"], 2.9, 1.15), ("container", ["#5b5f66"], 4.2, 1.25)]:
    builds = [car(body, p, lu * U, wu * U) for p in paints]
    K.append(dict(id=body, build=builds[0], variants=builds[1:], n=16, f=1, fps=0, span=lu * U * 0.6 + 0.6, **{**V, "shadow": (lu * U * 1.04, wu * U * 1.1)}))
for b, Lm, ppu, n, f in [("thung", 2.0, 15, 8, 2), ("sampan", 6.0, 39, 16, 2), ("ghe", 9.0, 39, 16, 2), ("motorboat", 5.0, 39, 16, 1),
                         ("trawler", 14.0, 30, 16, 1), ("barge", 22.0, 36, 16, 1), ("sandbarge", 22.0, 36, 16, 1),
                         ("container_ship", 120.0, 60, 16, 1), ("tanker", 120.0, 60, 16, 1), ("bulk", 120.0, 60, 16, 1)]:
    kind = "container" if b == "container_ship" else b
    K.append(dict(id=b, cls="boat", build=boat(kind), n=n, f=f, fps=2, ppu=ppu, unit=Lm, span=Lm * 0.62))
K += [
    dict(id="buffalo", cls="animal", build=buffalo(), n=8, f=4, fps=3, ppu=21, unit=1.0, span=1.6, shadow=(2.2, 1.0)),
    dict(id="ducks", cls="animal", build=ducks(), n=8, f=2, fps=4, ppu=21, unit=1.0, span=1.4),
    dict(id="egret", cls="animal", build=egret(), n=8, f=4, fps=7, ppu=21, unit=1.0, span=1.3),
    # posed frames for living animation (people/index.js picks the frame: fps 1, t = frame index + 0.5)
    dict(id="buffalo_graze", cls="animal", build=buffalo(graze=True), n=8, f=2, fps=1, ppu=21, unit=1.0, span=1.6, shadow=(2.2, 1.0)),
    dict(id="egret_stand", cls="animal", build=egret_stand(), n=8, f=2, fps=1, ppu=21, unit=1.0, span=1.0),
    dict(id="plant", cls="people", build=lambda root: (person(root, "nonla", "plant"), None),
         variants=[lambda root: (person(root, "baba", "plant"), None)], n=8, f=2, fps=1, ppu=21, unit=1.0, span=1.25, shadow=(0.6, 0.45)),
    dict(id="reap", cls="people", build=lambda root: (person(root, "nonla", "reap"), None),
         variants=[lambda root: (person(root, "baba", "reap"), None)], n=8, f=2, fps=1, ppu=21, unit=1.0, span=1.25, shadow=(0.6, 0.45)),
    dict(id="carry", cls="people", build=lambda root: (person(root, "farmer_carry", "walk"), None), n=8, f=4, fps=6, ppu=21, unit=1.0,
         span=1.5, shadow=(0.55, 0.45)),
    dict(id="stall", cls="prop", build=stall(("#2f6db5", "#f2efe6")), variants=[stall(("#d8302a", "#f2efe6")), stall(("#3d9a5b", "#e9c547"))],
         n=1, f=1, fps=0, ppu=21, unit=1.0, span=2.1, shadow=(1.6, 1.1)),
]

# --- render -------------------------------------------------------------------------------------------------------------
os.makedirs(OUT, exist_ok=True)
meta = {"elev": ELEV, "kinds": {}}
old = os.path.join(OUT, "meta.json")
if ONLY and os.path.exists(old):
    meta = json.load(open(old))
for k in K:
    if ONLY and k["id"] not in ONLY:
        continue
    builds = [k["build"]] + k.get("variants", [])
    ppm = k["ppu"] / k["unit"] * float(os.environ.get("SPRITE_ZOOM", "1"))  # px per metre at 3x
    res = int(math.ceil(2 * k["span"] * ppm / 3)) * 3
    cam_data.ortho_scale = res / ppm
    S.render.resolution_x = S.render.resolution_y = res
    d = os.path.join(OUT, k["id"])
    os.makedirs(d, exist_ok=True)
    for vi, b in enumerate(builds):
        COLL = bpy.data.collections.new(f"{k['id']}.{vi}")
        S.collection.children.link(COLL)
        root = empty(f"{k['id']}.{vi}")
        pose, _ = b(root)
        if k.get("shadow"):
            shadow(root, *k["shadow"])
        for h in range(k["n"]):
            root.rotation_euler = (0, 0, -2 * math.pi * h / k["n"])
            for fi in range(k["f"]):
                if pose:
                    pose(fi, k["f"])
                S.render.filepath = os.path.join(d, f"{vi}_{h}_{fi}.png")
                bpy.ops.render.render(write_still=True)
        COLL.hide_render = True
    meta["kinds"][k["id"]] = dict(cls=k["cls"], n=k["n"], f=k["f"], v=len(builds), fps=k["fps"], ppu=k["ppu"], res=res)
    print("rendered", k["id"], res, flush=True)
json.dump(meta, open(old, "w"), indent=1)
if not ONLY:
    for c in bpy.data.collections:
        c.hide_render = False
    bpy.context.preferences.filepaths.save_version = 0  # no sprites.blend1 backup
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "sprites.blend"), compress=True)
