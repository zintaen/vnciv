# The 2D map's regional sprites (phase R), step 1 of 2 (Blender 5.3): model each regional building, animal and figure,
# render each heading and frame.
#
#   blender -b --factory-startup -P tools/blender/atlas/build_regions.py -- OUT_DIR [kind,kind,...]
#
# Same scene, camera, sun, materials and conventions as build_sprites.py (the setup is copied: Blender scripts are not
# importable). Every model is original, built here from primitives and small hand-made meshes; no downloaded asset is
# used (MIT, like the repository). Writes OUT_DIR/<kind>/<variant>_<heading>_<frame>.png (RGBA, the 3x size),
# OUT_DIR/meta.json and, when every kind is built, tools/blender/atlas/regions.blend. Step 2: pack_regions.py.
#
# Camera: orthographic, three-quarter view from the south, ELEV degrees above the horizon, the sun from the north-west.
# A model points +X; heading h of n turns it -h*360/n degrees about Z (heading 0 moves right on screen, headings go
# clockwise). The ground point (0, 0, 0) is the sprite's anchor (for buildings: the middle of the footprint).
# Units: everything here in metres (1 unit = 1 m), buildings included, so the browser scales them like people.
import bpy, json, math, os, sys
from mathutils import Matrix

ELEV = 50
SKIN, HAIR = "#d9a77c", "#2a2622"
STRAW = "#e3cf8a"

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else "region_renders")
ONLY = set(argv[1].split(",")) if len(argv) > 1 and argv[1] else None
HERE = os.path.dirname(os.path.abspath(__file__))

# --- scene (as build_sprites.py) ------------------------------------------------------------------------------------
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
cam.location = (0, -60 * math.sin(tilt), 60 * math.cos(tilt))
cam_data.clip_end = 200

sun_data = bpy.data.lights.new("sun", "SUN")
sun_data.energy = 3.2
sun_data.angle = math.radians(8)
sun = bpy.data.objects.new("sun", sun_data)
S.collection.objects.link(sun)
sun.rotation_euler = (math.radians(40), math.radians(-28), math.radians(-35))

# --- primitives (as build_sprites.py, plus solid() for roofs) -------------------------------------------------------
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
R = math.radians


def part(kind, dims, col, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, off=(0, 0, 0), verts=8, r2=0.0, alpha=1.0, emit=False):
    """A primitive of size dims (x, y, z) in metres, its geometry shifted by off (so the origin is the pivot)."""
    if kind == "box":
        bpy.ops.mesh.primitive_cube_add(size=1)
    elif kind == "cyl":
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
    o.data.materials.append(mat(col, alpha, emit))
    return o


def empty(name, parent=None, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    COLL.objects.link(e)
    e.parent = parent
    e.location = loc
    return e


def shadow(root, lx, ly):
    part("cyl", (lx, ly, 0.004), "#000000", loc=(0.06 * lx, -0.08 * ly, 0.003), parent=root, verts=20, alpha=0.28)


def solid(root, vs, fs, col, loc=(0, 0, 0), rot=(0, 0, 0)):
    me = bpy.data.meshes.new("s")
    me.from_pydata(vs, [], fs)
    me.validate()
    o = bpy.data.objects.new("s", me)
    COLL.objects.link(o)
    o.parent = root
    o.location = loc
    o.rotation_euler = rot
    me.materials.append(mat(col))
    return o


def roof(root, L, W, H, z, col, ridge=0.4, loc=(0, 0, 0), rot=(0, 0, 0), sag=0.0):
    """A roof over an L x W (x, y) rectangle at height z, apex H above it; ridge = ridge length / L
    (0 pyramid, <1 hip, 1 gable, >1 gable ends leaning outwards: the nhà rông axe blade). sag > 0 bows the slopes in
    (a curved Huế roof): each slope gets a middle row of vertices lowered by sag * H."""
    rx, x0, y0 = ridge * L / 2, L / 2, W / 2
    if sag <= 0:
        vs = [(-x0, -y0, z), (x0, -y0, z), (x0, y0, z), (-x0, y0, z), (-rx, 0, z + H), (rx, 0, z + H)]
        fs = [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4), (3, 2, 1, 0)]
        return solid(root, vs, fs, col, loc, rot)
    mx, my, mz = (x0 + rx) / 2, y0 / 2, z + H * (0.5 - sag)
    vs = [(-x0, -y0, z), (x0, -y0, z), (x0, y0, z), (-x0, y0, z), (-rx, 0, z + H), (rx, 0, z + H),
          (-mx, -my, mz), (mx, -my, mz), (mx, my, mz), (-mx, my, mz)]
    fs = [(0, 1, 7, 6), (6, 7, 5, 4), (2, 3, 9, 8), (8, 9, 4, 5), (1, 2, 8, 7), (7, 8, 5), (3, 0, 6, 9), (9, 6, 4),
          (3, 2, 1, 0)]
    return solid(root, vs, fs, col, loc, rot)


def tower_cap(root, w, h, z, col, sides=4):
    return part("cone", (w, w, h), col, loc=(0, 0, z + h / 2), rot=(0, 0, R(45) if sides == 4 else 0), parent=root, verts=sides)


# --- people (a trimmed copy of build_sprites.py's person: plain work clothes only) -----------------------------------
LOOKS = {
    "plain": dict(top="#5b7a9a", bottom="#2c3a5a", hat="nonla"),
    "plain2": dict(top="#7a6a4a", bottom="#2a2622", hat="nonla"),
    "picker": dict(top="#6a8a5a", bottom="#3d3a36", hat="nonla"),
    "vendor": dict(top="#c8584a", bottom="#2a2622", hat="nonla"),
}


def person(root, look, pose="walk", at=(0, 0, 0)):
    L = LOOKS[look]
    body = empty("body", root, at)
    hip = 0.78
    legs, arms = [], []
    pelvis = empty("pelvis", body, (0, 0, hip))
    for side in (1, -1):
        th = part("box", (0.13, 0.12, 0.4), L["bottom"], loc=(0, 0.085 * side, 0), off=(0, 0, -0.2), parent=pelvis)
        sh = part("box", (0.11, 0.11, 0.38), L["bottom"], loc=(0, 0, -0.4), off=(0, 0, -0.19), parent=th)
        part("box", (0.2, 0.11, 0.06), "#2a2622", loc=(0.04, 0, -0.38), parent=sh)
        legs.append((th, sh))
    torso = empty("torso", pelvis, (0, 0, 0))
    part("box", (0.21, 0.34, 0.56), L["top"], off=(0, 0, 0.28), parent=torso)
    for side in (1, -1):
        a = part("box", (0.09, 0.09, 0.52), L["top"], loc=(0, 0.23 * side, 0.53), off=(0, 0, -0.26), parent=torso)
        part("box", (0.08, 0.08, 0.08), SKIN, loc=(0, 0, -0.52), parent=a)
        arms.append(a)
    head = empty("head", torso, (0.01, 0, 0.62))
    part("box", (0.07, 0.07, 0.06), SKIN, parent=head)
    part("sph", (0.21, 0.2, 0.23), SKIN, loc=(0.01, 0, 0.13), parent=head, verts=8)
    part("sph", (0.22, 0.21, 0.16), HAIR, loc=(-0.02, 0, 0.18), parent=head, verts=8)
    part("cone", (0.6, 0.6, 0.2), STRAW, loc=(0, 0, 0.32), parent=head, verts=14)
    if look == "picker":  # a woven basket tied at the left hip
        part("cyl", (0.3, 0.3, 0.28), "#a87a3e", loc=(0.06, -0.26, -0.08), parent=torso, verts=10)
        part("cyl", (0.26, 0.26, 0.04), "#7a3a2a", loc=(0.06, -0.26, 0.05), parent=torso, verts=10)  # cherries inside
        part("box", (0.03, 0.36, 0.03), "#5b4636", loc=(0.05, -0.1, 0.12), rot=(R(30), 0, 0), parent=torso)  # strap

    def sitlow(fi, nf):
        for th, sh in legs:
            th.rotation_euler = (0, R(-82), 0)
            sh.rotation_euler = (0, R(78), 0)
        for a in arms:
            a.rotation_euler = (0, R(-35), 0)

    def ride(fi, nf):  # astride a horse: legs apart and down, hands forward on the reins, a small bob
        body.location = (at[0], at[1], at[2] + 0.025 * (fi % 2))
        for k, (th, sh) in enumerate(legs):
            th.rotation_euler = (R(18 if k == 0 else -18), R(-40), 0)
            sh.rotation_euler = (0, R(55), 0)
        torso.rotation_euler = (0, R(6), 0)
        for a in arms:
            a.rotation_euler = (0, R(-50), 0)

    def pick(fi, nf):  # frame 0 the right hand reaching up into the bush, frame 1 pulling cherries down to the basket
        for th, sh in legs:
            th.rotation_euler = (0, 0, 0)
            sh.rotation_euler = (0, 0, 0)
        torso.rotation_euler = (0, R(12 if fi == 0 else 4), 0)
        arms[0].rotation_euler = (R(-10), R(-120), 0) if fi == 0 else (R(-25), R(-55), 0)
        arms[1].rotation_euler = (0, R(-85), 0) if fi == 0 else (R(20), R(-20), 0)

    return {"sitlow": sitlow, "ride": ride, "pick": pick}[pose]


# --- buildings ------------------------------------------------------------------------------------------------------


def posts(root, xs, ys, h, col, w=0.22):
    for x in xs:
        for y in ys:
            part("box", (w, w, h), col, loc=(x, y, h / 2), parent=root)


def ladder(root, x, y, z, length, col, ang=40, w=0.7):
    """A ladder leaning from the ground at (x, y) up to height z (on the south side, climbing north)."""
    g = empty("ladder", root, (x, y, 0))
    g.rotation_euler = (R(-ang), 0, 0)
    for s in (1, -1):
        part("box", (0.1, 0.1, length), col, loc=(s * w / 2, 0, length / 2), parent=g)
    for i in range(1, int(length / 0.4)):
        part("box", (w, 0.07, 0.06), col, loc=(0, 0, i * 0.4), parent=g)
    return g


def stilt(dark):
    def build(root):  # a highland nhà sàn: 9 x 5 m on posts, floor at 1.9 m, a steep hipped thatch roof, a ladder
        wood, wall, thatch = ("#6a4a30", "#7a5a3c", "#5e4f44") if dark else ("#8a6440", "#b89462", "#c9a65a")
        posts(root, (-4.2, -1.4, 1.4, 4.2), (-2.2, 2.2), 1.9, wood)
        part("box", (9.4, 5.4, 0.3), wood, loc=(0, 0, 2.0), parent=root)  # floor
        part("box", (8.6, 4.6, 1.8), wall, loc=(0, 0, 3.05), parent=root)  # bamboo walls
        part("box", (1.0, 0.05, 1.3), "#3a2a1e", loc=(0.6, -2.31, 2.85), parent=root)  # door
        for x in (-2.8, 2.8):
            part("box", (0.9, 0.05, 0.6), "#3a2a1e", loc=(x, -2.31, 3.2), parent=root)  # windows
        roof(root, 11.0, 7.0, 4.6, 3.9, thatch, ridge=0.55)
        part("box", (5.6, 0.3, 0.25), wood, loc=(0, 0, 8.55), parent=root)  # ridge pole
        for s in (1, -1):
            part("box", (0.15, 0.15, 0.9), wood, loc=(s * 2.9, 0, 8.9), rot=(0, R(s * 25), 0), parent=root)  # crossed ends
        part("box", (2.0, 1.3, 0.2), wood, loc=(0.6, -3.3, 1.9), parent=root)  # landing
        ladder(root, 0.6, -5.0, 1.9, 2.6, wood, ang=40)
        return None, None
    return build


def rong(root):  # a Central Highlands nhà rông: 9 x 5 m on tall posts, an axe-blade thatch roof ~13 m above ground
    wood, thatch = "#6a4a30", "#a88a52"
    posts(root, (-3.6, -1.2, 1.2, 3.6), (-2.0, 2.0), 2.6, wood, w=0.3)
    part("box", (8.0, 4.6, 0.3), wood, loc=(0, 0, 2.7), parent=root)
    part("box", (7.4, 4.0, 1.4), "#8a6a44", loc=(0, 0, 3.5), parent=root)  # low woven walls
    roof(root, 7.6, 7.2, 11.0, 3.6, thatch, ridge=1.75)
    roof(root, 7.62, 7.22, 2.4, 3.6, "#7a6238", ridge=1.17)  # a darker band along the eaves
    part("box", (13.6, 0.35, 0.35), wood, loc=(0, 0, 14.7), parent=root)  # ridge beam
    for s in (1, -1):  # horn-like finials at the ridge ends
        part("box", (0.2, 0.2, 1.6), wood, loc=(s * 6.9, 0, 15.3), rot=(0, R(-s * 20), 0), parent=root)
    part("box", (1.6, 1.2, 0.2), wood, loc=(0, -2.9, 2.6), parent=root)
    ladder(root, 0, -5.4, 2.6, 3.6, wood, ang=44, w=0.6)
    return None, None


def ruong(root):  # a Huế nhà rường: 12 x 8 m, one storey, low walls, a broad curved dark tiled roof with upturned ends
    wood, tile, wall = "#7a4a2e", "#4f4440", "#e8dcc0"
    part("box", (13.0, 9.0, 0.5), "#9a948a", loc=(0, 0, 0.25), parent=root)  # stone plinth
    part("box", (11.0, 7.0, 2.2), wall, loc=(0, 0, 1.6), parent=root)
    for x in (-4.5, -1.5, 1.5, 4.5):  # a front verandah of wooden columns and panelled doors
        part("cyl", (0.3, 0.3, 2.5), wood, loc=(x, -4.0, 1.75), parent=root, verts=8)
    for x in (-3.0, 0.0, 3.0):
        part("box", (2.2, 0.06, 1.9), "#5e3622", loc=(x, -3.52, 1.45), parent=root)
    roof(root, 14.6, 10.4, 3.4, 3.0, tile, ridge=0.62, sag=0.12)
    part("box", (9.4, 0.4, 0.35), "#3a3230", loc=(0, 0, 6.5), parent=root)  # ridge
    for s in (1, -1):  # upturned ridge ends and eave corners (the Huế curl)
        part("box", (1.0, 0.4, 0.4), "#3a3230", loc=(s * 4.95, 0, 6.75), rot=(0, R(-s * 35), 0), parent=root)
        for t in (1, -1):
            part("box", (0.9, 0.3, 0.3), "#3a3230", loc=(s * 7.2, t * 5.1, 3.25), rot=(R(t * 20), R(-s * 30), R(s * t * 35)), parent=root)
    # a bình phong screen wall and two pots in the front garden
    part("box", (3.4, 0.5, 1.9), "#d8ccb0", loc=(0, -8.2, 0.95), parent=root)
    part("box", (3.6, 0.6, 0.2), "#7a6a5a", loc=(0, -8.2, 1.95), parent=root)
    part("box", (1.4, 0.06, 0.9), "#5a8a6a", loc=(0, -8.47, 1.0), parent=root)
    for x in (-3.5, 3.5):
        part("cyl", (0.7, 0.7, 0.6), "#8a6a5a", loc=(x, -6.6, 0.3), parent=root, verts=10)
        part("sph", (1.2, 1.2, 1.1), "#4f8a3e", loc=(x, -6.6, 1.0), parent=root, verts=8)
    return None, None


def phoco(pale):
    def build(root):  # a Hội An row of three narrow joined shophouses along the street (facing south)
        walls = ["#efe4c2", "#f2ead2", "#e8dcb4"] if pale else ["#e2b13c", "#d99a2e", "#e8be4c"]
        shut, tile = ("#3e6a68", "#7a5040") if pale else ("#4a2e1e", "#6e3c2c")
        xs, ws, hs = (-4.2, 0, 4.2), (4.1, 4.2, 4.1), (6.2, 4.4, 5.6)
        for x, w, h, c in zip(xs, ws, hs, walls):
            part("box", (w, 9.0, h), c, loc=(x, 0, h / 2), parent=root)
            part("box", (w * 0.8, 0.06, 2.2), shut, loc=(x, -4.53, 1.2), parent=root)  # shop shutters
            for i in range(-1, 2):
                part("box", (0.04, 0.07, 2.1), "#2a1e14", loc=(x + i * w * 0.27, -4.55, 1.2), parent=root)
            if h > 5:  # an upper floor: a window pair and a tiled awning roof between the storeys
                for s in (1, -1):
                    part("box", (0.9, 0.06, 1.1), shut, loc=(x + s * w * 0.22, -4.53, h - 1.6), parent=root)
                roof(root, w + 0.1, 1.6, 0.7, 2.6, tile, ridge=1.0, loc=(x, -4.9, 0))
            roof(root, w + 0.15, 10.0, 2.2, h, tile, ridge=1.0, loc=(x, 0, 0))  # yin-yang tile roof, ridge along x
            part("box", (w + 0.2, 0.35, 0.3), "#5a3226", loc=(x, 0, h + 2.25), parent=root)
            for s in (1, -1):  # fire-wall gable ends rising a little above the roof
                part("box", (0.25, 9.6, 0.6), c, loc=(x + s * w / 2, 0, h + 0.3), parent=root)
        for x in (-2.1, 2.1, 6.0):  # silk lanterns under the eaves
            part("box", (0.03, 0.03, 0.5), "#2a1e14", loc=(x, -4.9, 2.6), parent=root)
            part("sph", (0.9, 0.9, 1.05), "#e0302a", loc=(x, -4.9, 2.1), parent=root, verts=10, emit=True)
        return None, None
    return build


def khmer(root):  # a southern Khmer Theravada pagoda: raised white base, three tiers of steep orange roofs, a gold spire
    gold, ora, ora2, white = "#e8b830", "#e07a24", "#c85a1e", "#f2ece0"
    part("box", (9.0, 14.0, 1.4), "#e6dccb", loc=(0, 0, 0.7), parent=root)  # raised base
    part("box", (3.0, 1.6, 0.5), "#e6dccb", loc=(0, -7.6, 0.25), parent=root)  # front steps
    part("box", (6.4, 11.0, 4.2), white, loc=(0, 0, 3.5), parent=root)
    for y in (-3.0, 0.0, 3.0):  # tall windows down the side
        part("box", (0.06, 0.8, 2.0), "#8a3a1e", loc=(-3.23, y, 3.6), parent=root)
    part("box", (1.4, 0.06, 2.6), "#8a3a1e", loc=(0, -5.53, 2.7), parent=root)  # front door
    # the roof tiers (ridge along y: the gables face the camera, stepping up and in)
    roof(root, 13.0, 8.4, 3.0, 5.6, ora2, ridge=1.0, rot=(0, 0, R(90)))
    roof(root, 10.6, 6.4, 3.4, 7.0, ora, ridge=1.0, rot=(0, 0, R(90)))
    roof(root, 7.4, 4.4, 3.2, 9.0, ora2, ridge=1.0, rot=(0, 0, R(90)))
    for y, z0, w, h in ((-6.5, 5.6, 8.4, 3.0), (-5.3, 7.0, 6.4, 3.4), (-3.7, 9.0, 4.4, 3.2)):  # gold-trimmed gables
        ln, ang = math.hypot(w / 2, h), math.atan2(h, w / 2)
        for s in (1, -1):  # barge boards along both slopes, chovear horns curling up from the eave ends
            part("box", (ln, 0.25, 0.3), gold, loc=(s * w / 4, y - 0.05, z0 + h / 2), rot=(0, s * ang, 0), parent=root)
            part("box", (0.18, 0.18, 1.1), gold, loc=(s * w / 2, y - 0.05, z0 + 0.4), rot=(0, R(-s * 35), 0), parent=root)
        part("box", (0.18, 0.18, 1.6), gold, loc=(0, y - 0.05, z0 + h + 0.6), parent=root)  # flame finial
    part("cyl", (1.4, 1.4, 1.0), gold, loc=(0, 0, 12.6), parent=root, verts=8)  # the chóp: a tall stepped gold spire
    part("cone", (1.2, 1.2, 1.4), gold, loc=(0, 0, 13.8), parent=root, verts=8)
    part("cone", (0.8, 0.8, 6.0), gold, loc=(0, 0, 17.4), parent=root, verts=8)
    return None, None


def cham_tower(root, at=(0, 0, 0), sc=1.0):
    """One tháp Chăm: a square red-brick tower about 18 m tall, tiers narrowing upwards, a pointed top."""
    brick, dark, light = "#b0503a", "#7a3022", "#c8684a"
    t = empty("tower", root, at)
    t.scale = (sc, sc, sc)
    part("box", (7.6, 7.6, 1.0), dark, loc=(0, 0, 0.5), parent=t)  # plinth
    part("box", (6.2, 6.2, 8.0), brick, loc=(0, 0, 5.0), parent=t)  # main body
    for s in (1, -1):  # corner pilasters
        for u in (1, -1):
            part("box", (0.8, 0.8, 8.2), light, loc=(s * 3.0, u * 3.0, 5.0), parent=t)
    part("box", (1.6, 2.2, 5.0), light, loc=(0, -3.6, 3.5), parent=t)  # the porch on the east side (here: south)
    part("box", (0.9, 0.1, 2.6), "#2a1610", loc=(0, -4.72, 2.4), parent=t)  # door
    part("cone", (2.0, 0.6, 1.6), light, loc=(0, -3.6, 6.6), rot=(0, 0, R(45)), parent=t, verts=4)  # flame arch
    for x, y, rot in ((3.12, 0, R(90)), (-3.12, 0, R(90))):  # false doors on the sides
        part("box", (1.2, 0.1, 3.0), dark, loc=(x, y, 4.6), rot=(0, 0, rot), parent=t)
    z, w = 9.0, 6.6
    for i in range(3):  # three receding tiers, a small corner tower on each
        part("box", (w, w, 0.5), dark, loc=(0, 0, z + 0.25), parent=t)
        w2, h = w * 0.74, 2.2 - 0.4 * i
        part("box", (w2, w2, h), brick, loc=(0, 0, z + 0.5 + h / 2), parent=t)
        part("box", (0.7 * w2 / 4, 0.1, h * 0.6), dark, loc=(0, -w2 / 2 - 0.03, z + 0.5 + h / 2), parent=t)  # false door
        for s in (1, -1):
            for u in (1, -1):
                part("cone", (0.7, 0.7, 1.2), light, loc=(s * w / 2 * 0.86, u * w / 2 * 0.86, z + 1.1), parent=t, verts=4)
        z, w = z + 0.5 + h, w2
    tower_cap(root=t, w=w * 0.9, h=2.6, z=z, col=light)
    return t


def cham(group):
    def build(root):
        if group:  # a group of three towers in a row, the middle one tallest (as at Po Klong Garai or Po Nagar)
            for x, sc in ((-6.8, 0.72), (6.8, 0.72), (0, 1.0)):
                cham_tower(root, (x, 2.5 if x else 0, 0), sc)
        else:
            cham_tower(root)
        return None, None
    return build


# --- animals --------------------------------------------------------------------------------------------------------


def horse(ridden):
    def build(root):  # a small highland horse, 2.0 m long, ~1.3 m at the shoulder; walks at 4 frames
        coat, dark = "#8a5a32", "#3a2a1e"
        body = empty("b", root, (0, 0, 0))
        part("box", (1.2, 0.42, 0.46), coat, loc=(0, 0, 1.08), parent=body)
        part("sph", (0.5, 0.44, 0.52), coat, loc=(-0.56, 0, 1.08), parent=body, verts=8)  # rump
        part("sph", (0.5, 0.44, 0.52), coat, loc=(0.53, 0, 1.1), parent=body, verts=8)  # chest
        neck = empty("neck", body, (0.7, 0, 1.2))
        part("box", (0.3, 0.24, 0.8), coat, loc=(0.12, 0, 0.32), rot=(0, R(28), 0), parent=neck)
        part("box", (0.09, 0.07, 0.75), dark, loc=(-0.03, 0, 0.36), rot=(0, R(28), 0), parent=neck)  # mane
        part("box", (0.24, 0.2, 0.6), coat, loc=(0.42, 0, 0.62), off=(0, 0, -0.2), rot=(0, R(70), 0), parent=neck)  # head
        part("box", (0.14, 0.17, 0.16), dark, loc=(0.78, 0, 0.5), parent=neck)  # muzzle
        for s in (1, -1):
            part("box", (0.06, 0.06, 0.16), dark, loc=(0.36, s * 0.07, 0.8), parent=neck)  # ears
        part("box", (0.12, 0.1, 0.7), dark, loc=(-0.85, 0, 1.22), off=(0, 0, -0.3), rot=(0, R(-25), 0), parent=body)  # tail
        legs = []
        for x in (0.48, -0.5):
            for y in (0.15, -0.15):
                l = part("box", (0.12, 0.12, 0.88), coat, loc=(x, y, 0.9), off=(0, 0, -0.4), parent=body)
                part("box", (0.14, 0.14, 0.1), dark, loc=(0, 0, -0.85), parent=l)  # hoof
                legs.append(l)
        rp = None
        if ridden:
            part("box", (0.55, 0.52, 0.12), "#5a3a26", loc=(0.05, 0, 1.35), parent=body)  # saddle cloth
            rp = person(body, "plain", "ride", at=(0.0, 0, 1.4 - 0.78 + 0.05))

        def pose(fi, nf):
            ph = 2 * math.pi * fi / nf
            for k, l in enumerate(legs):  # a walk: diagonal pairs swing in turn
                l.rotation_euler = (0, R(22) * math.sin(ph + (k in (0, 3)) * math.pi), 0)
            body.location = (0, 0, 0.02 * abs(math.cos(ph)))
            neck.rotation_euler = (0, R(4 * math.sin(ph)), 0)
            if rp:
                rp(fi, nf)
        return pose, None
    return build


def picker(root):  # a coffee picker beside a waist-high bush with red cherries (the bush on the picker's front)
    bx = 0.75
    part("cyl", (0.12, 0.12, 0.4), "#5b4636", loc=(bx, 0, 0.2), parent=root, verts=6)
    for x, y, z, d in ((0, 0, 0.75, 1.1), (0.15, 0.25, 1.05, 0.75), (-0.1, -0.25, 1.0, 0.75), (0.05, 0, 1.35, 0.6)):
        part("sph", (d, d, d * 0.85), "#2f6a32" if z < 1 else "#3d7f3a", loc=(bx + x, y, z), parent=root, verts=10)
    for x, y, z in ((-0.42, 0.1, 0.85), (-0.35, -0.3, 1.0), (-0.2, 0.35, 1.2), (-0.38, 0.0, 1.15), (-0.25, -0.15, 0.7),
                    (0.1, -0.5, 0.9), (0.2, -0.38, 1.25), (-0.1, -0.45, 1.3)):  # clusters of red and orange cherries
        part("sph", (0.15, 0.15, 0.15), "#c8282a" if (x * 10) % 2 < 1 else "#e0602a", loc=(bx + x, y, z), parent=root, verts=6)
    return person(root, "picker", "pick"), None


# --- props ----------------------------------------------------------------------------------------------------------


def stool(root, x, y, col):
    part("cyl", (0.3, 0.3, 0.05), col, loc=(x, y, 0.27), parent=root, verts=10)
    part("cyl", (0.26, 0.26, 0.24), col, loc=(x, y, 0.12), parent=root, verts=6, r2=0)


def steamer(cart):
    def build(root):  # a pavement food stall: a big pot on a charcoal stove, a cone-hat vendor on a low stool
        if not cart:
            part("box", (0.8, 0.55, 0.05), "#3d6ab0", loc=(0.45, 0.2, 0.42), parent=root)  # low table
            for sx in (1, -1):
                for sy in (1, -1):
                    part("box", (0.04, 0.04, 0.4), "#2f4f8a", loc=(0.45 + sx * 0.35, 0.2 + sy * 0.23, 0.2), parent=root)
            for x, y, c in ((0.45, 0.75, "#d8302a"), (1.15, 0.2, "#2f6db5"), (0.45, -0.35, "#d8302a")):
                stool(root, x, y, c)
            part("cyl", (0.12, 0.12, 0.08), "#f2efe6", loc=(0.35, 0.25, 0.48), parent=root, verts=8)  # bowls
            part("cyl", (0.12, 0.12, 0.08), "#f2efe6", loc=(0.6, 0.12, 0.48), parent=root, verts=8)
            part("cyl", (0.44, 0.44, 0.3), "#3a3632", loc=(-0.45, 0.3, 0.15), parent=root, verts=10)  # stove
            part("cyl", (0.3, 0.3, 0.06), "#ff7a2a", loc=(-0.45, 0.3, 0.2), parent=root, verts=10, emit=True)  # embers
            part("cyl", (0.6, 0.6, 0.5), "#b8b4aa", loc=(-0.45, 0.3, 0.55), parent=root, verts=14)  # the big pot
            part("cyl", (0.64, 0.64, 0.05), "#8a8680", loc=(-0.45, 0.3, 0.81), parent=root, verts=14)  # rim
            stool(root, -0.5, -0.3, "#2f6db5")
            pose = person(root, "vendor", "sitlow", at=(-0.5, -0.3, 0.3 - 0.78 + 0.32))
        else:  # a street cart with a glass case on top, the vendor on a stool beside it
            for y in (0.32, -0.32):
                part("cyl", (0.5, 0.5, 0.06), "#2a2622", loc=(0.2, y, 0.25), rot=(R(90), 0, 0), parent=root, verts=12)
            part("box", (1.3, 0.62, 0.55), "#2f7fa0", loc=(0, 0, 0.62), parent=root)
            part("box", (1.34, 0.66, 0.05), "#e8e4da", loc=(0, 0, 0.92), parent=root)
            part("box", (1.0, 0.5, 0.5), "#cfe6ee", loc=(-0.05, 0, 1.2), parent=root, alpha=0.55)  # glass case
            part("box", (1.04, 0.54, 0.04), "#d8302a", loc=(-0.05, 0, 1.47), parent=root)
            for x in (-0.35, 0.0, 0.3):  # bánh mì loaves and jars in the case
                part("sph", (0.25, 0.12, 0.1), "#d8a04a", loc=(x, 0.05, 1.0), parent=root, verts=8)
            part("box", (0.04, 0.04, 0.5), "#3a3f48", loc=(-0.7, 0, 0.9), parent=root)  # push handle
            part("box", (0.04, 0.6, 0.04), "#3a3f48", loc=(-0.72, 0, 1.15), parent=root)
            part("cyl", (0.34, 0.34, 0.36), "#b8b4aa", loc=(0.45, 0, 1.13), parent=root, verts=12)  # a pot on the cart
            stool(root, -0.2, -0.7, "#d8302a")
            pose = person(root, "vendor", "sitlow", at=(-0.2, -0.7, 0.3 - 0.78 + 0.32))
        return pose, None
    return build


# --- the kinds ------------------------------------------------------------------------------------------------------
# id, builder, headings, frames, fps, ppu (px per unit at 3x), unit (m), span (m, framing half-size), yaw (buildings)
B = dict(n=1, f=1, fps=0, ppu=7, unit=1.0)
K = [
    dict(id="stilt", cls="building", build=stilt(False), variants=[stilt(True)], span=8.0, yaw=R(-18), shadow=(11, 7), **B),
    dict(id="rong", cls="building", build=rong, span=11.0, yaw=R(-62), shadow=(12, 7), **B),
    dict(id="ruong", cls="building", build=ruong, span=10.5, yaw=R(-12), shadow=(15, 11), **B),
    dict(id="phoco", cls="building", build=phoco(False), variants=[phoco(True)], span=9.5, yaw=R(-10), shadow=(14, 11), **B),
    dict(id="khmer", cls="building", build=khmer, span=12.0, yaw=R(-35), shadow=(12, 15), **B),
    dict(id="cham", cls="building", build=cham(False), variants=[cham(True)], span=15.0, yaw=R(-8), shadow=(9, 9), **B),
    dict(id="horse", cls="animal", build=horse(False), variants=[horse(True)], n=8, f=4, fps=4, ppu=21, unit=1.0,
         span=1.6, shadow=(2.0, 0.8)),
    dict(id="picker", cls="people", build=picker, n=2, f=2, fps=1, ppu=21, unit=1.0, span=1.3, shadow=(1.6, 1.0)),
    dict(id="steamer", cls="prop", build=steamer(False), variants=[steamer(True)], n=1, f=1, fps=0, ppu=21, unit=1.0,
         span=1.5, shadow=(2.0, 1.4)),
]

# --- render (as build_sprites.py) -----------------------------------------------------------------------------------
os.makedirs(OUT, exist_ok=True)
meta = {"elev": ELEV, "kinds": {}}
old = os.path.join(OUT, "meta.json")
if ONLY and os.path.exists(old):
    meta = json.load(open(old))
for k in K:
    if ONLY and k["id"] not in ONLY:
        continue
    builds = [k["build"]] + k.get("variants", [])
    ppm = k["ppu"] / k["unit"]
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
            root.rotation_euler = (0, 0, k.get("yaw", 0) - 2 * math.pi * h / k["n"])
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
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "regions.blend"), compress=True)
