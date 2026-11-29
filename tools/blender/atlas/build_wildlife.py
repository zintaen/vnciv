# The 2D map's wildlife sprites (phase W), step 1 of 2 (Blender 5.3): model each animal of the wildlife & migration
# layer, render each heading and frame of its behaviour.
#
#   blender -b --factory-startup -P tools/blender/atlas/build_wildlife.py -- OUT_DIR [kind,kind,...]
#
# Same scene, camera, sun, materials and conventions as build_sprites.py (the setup is copied: Blender scripts are not
# importable). Every model is original, built here from primitives; no downloaded asset is used (MIT, like the
# repository). The figures are symbolic (the map draws them far larger than life): shapes and colours read at 30 px,
# not anatomy. Writes OUT_DIR/<kind>/<variant>_<heading>_<frame>.png (RGBA, the 3x size), OUT_DIR/meta.json and, when
# every kind is built, tools/blender/atlas/wildlife.blend. Step 2: pack_wildlife.py (→ data/sprites-w*.).
#
# Camera: orthographic, three-quarter view from the south, ELEV degrees above the horizon, the sun from the north-west.
# A model points +X; heading h of n turns it -h*360/n degrees about Z (heading 0 moves right on screen, clockwise).
# The ground (or water) point (0, 0, 0) is the sprite's anchor. Units: metres (1 unit = 1 m).
import bpy, json, math, os, sys
from mathutils import Matrix

ELEV = 50



argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else "wildlife_renders")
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

# --- primitives (as build_sprites.py, plus solid()) -------------------------------------------------------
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




# --- birds ----------------------------------------------------------------------------------------------------------
def legs2(parent, z, col, w=0.035, x=0.0, spread=0.07):
    """Two thin legs hanging from z (pivots at the hip), returned for posing."""
    return [part("box", (w, w, z), col, loc=(x, s * spread, 0), off=(0, 0, -z / 2), parent=parent) for s in (1, -1)]


def crane(fly=False):
    """The sarus crane: grey, a bare red head and upper neck, long pink legs. Walking (4 frames) or flying (4 flaps)."""
    def build(root):
        b = empty("b", root, (0, 0, 0.45 if fly else 0.95))
        part("sph", (0.8, 0.36, 0.38), "#a9adb3", parent=b, verts=10)
        part("box", (0.34, 0.3, 0.12), "#7f848b", loc=(-0.42, 0, 0.02), rot=(0, R(-12), 0), parent=b)  # tail plumes
        neck = empty("n", b, (0.32, 0, 0.1))
        if fly:
            neck.rotation_euler = (0, R(80), 0)
        part("cyl", (0.09, 0.09, 0.62), "#b8bcc2", loc=(0, 0, 0.3), parent=neck, verts=6)
        part("cyl", (0.1, 0.1, 0.2), "#d8302a", loc=(0, 0, 0.58), parent=neck, verts=6)
        part("sph", (0.16, 0.12, 0.13), "#d8302a", loc=(0.03, 0, 0.7), parent=neck, verts=8)
        part("cone", (0.06, 0.05, 0.22), "#4a4644", loc=(0.17, 0, 0.69), rot=(0, R(90), 0), parent=neck, verts=6)
        if fly:
            legs = [part("box", (0.6, 0.03, 0.03), "#d89a9a", loc=(-0.65, s * 0.05, -0.05), parent=b) for s in (1, -1)]
            wings = [(s, part("box", (0.42, 1.2, 0.03), "#9ea3a9", loc=(0.05, s * 0.12, 0.05), off=(0, s * 0.6, 0), parent=b)) for s in (1, -1)]
            for s, w in wings:  # dark primaries at the tips
                part("box", (0.3, 0.32, 0.035), "#4a4e55", loc=(-0.03, s * 1.05, 0), parent=w)

            def pose(fi, nf):
                a = [38, 10, -28, 10][fi % 4]
                for s, w in wings:
                    w.rotation_euler = (R(-s * a), 0, 0)
                b.location.z = 0.45 + [0.0, 0.04, 0.06, 0.03][fi % 4]
            return pose, None
        legs = legs2(b, 0.95, "#d89a9a", spread=0.08)

        def pose(fi, nf):
            ph = 2 * math.pi * fi / nf
            for k, l in enumerate(legs):
                l.rotation_euler = (0, R(24) * math.sin(ph + k * math.pi), 0)
            neck.rotation_euler = (0, R(8 + 10 * math.sin(ph * 2)), 0)  # the head bobs with each step
        return pose, None
    return build


def flock():
    """Migrating shorebirds: seven small waders in a loose V, wings beating out of step."""
    def build(root):
        spots = [(0.0, 0.0), (-0.45, 0.35), (-0.45, -0.35), (-0.9, 0.7), (-0.9, -0.68), (-1.3, 1.0), (-1.35, -0.95)]
        wings = []
        for i, (x, y) in enumerate(spots):
            b = empty("b", root, (x + 0.6, y * 0.8, 0.3 + 0.05 * (i % 3)))
            part("sph", (0.3, 0.12, 0.11), "#d9d2c3" if i % 2 else "#a08f78", parent=b, verts=8)
            part("sph", (0.09, 0.08, 0.08), "#8a7a64", loc=(0.16, 0, 0.03), parent=b, verts=6)
            part("box", (0.14, 0.015, 0.015), "#2a2622", loc=(0.27, 0, 0.02), rot=(0, R(10), 0), parent=b)
            for s in (1, -1):
                wings.append((i, s, part("box", (0.16, 0.36, 0.015), "#7d6e5a", loc=(0.0, s * 0.04, 0.02), off=(0, s * 0.18, 0), parent=b)))

        def pose(fi, nf):
            for i, s, w in wings:
                a = [40, 10, -30, 10][(fi + i) % 4]
                w.rotation_euler = (R(-s * a), 0, 0)
        return pose, None
    return build


def wader(kind):
    """A wading bird feeding: the black-faced spoonbill sweeps its bill side to side (2 frames); the pelican dips."""
    def build(root):
        white = "#f6f4ee" if kind == "spoonbill" else "#e7e3dc"
        H = 0.42 if kind == "spoonbill" else 0.5
        b = empty("b", root, (0, 0, H))
        size = (0.55, 0.24, 0.26) if kind == "spoonbill" else (0.8, 0.36, 0.36)
        part("sph", size, white, parent=b, verts=10)
        legs2(b, H, "#2a2622", spread=0.06)
        neck = empty("n", b, (size[0] * 0.38, 0, 0.06))
        part("cyl", (0.07, 0.07, 0.3), white, loc=(0, 0, 0.15), parent=neck, verts=6)
        part("sph", (0.12, 0.1, 0.1), white if kind == "pelican" else "#2a2622", loc=(0.02, 0, 0.32), parent=neck, verts=8)
        if kind == "spoonbill":  # the black spoon-shaped bill
            part("box", (0.26, 0.03, 0.025), "#2a2622", loc=(0.17, 0, 0.3), parent=neck)
            part("cyl", (0.09, 0.09, 0.02), "#2a2622", loc=(0.31, 0, 0.3), parent=neck, verts=8)
        else:  # the long bill with its pouch
            part("box", (0.42, 0.06, 0.03), "#e8b84a", loc=(0.24, 0, 0.3), parent=neck)
            part("sph", (0.34, 0.07, 0.1), "#d9b08a", loc=(0.2, 0, 0.25), parent=neck, verts=8)

        def pose(fi, nf):
            neck.rotation_euler = (0, R(100), R(25 if fi % 2 == 0 else -25))  # head down, sweeping
        return pose, None
    return build


def hornbill():
    """The great hornbill in flight: black with a white neck and wing bars, the big yellow bill and casque."""
    def build(root):
        b = empty("b", root, (0, 0, 0.4))
        part("sph", (0.6, 0.24, 0.24), "#24221f", parent=b, verts=10)
        part("sph", (0.2, 0.18, 0.18), "#f2ecd8", loc=(0.33, 0, 0.04), parent=b, verts=8)
        part("cone", (0.12, 0.08, 0.34), "#f2c230", loc=(0.55, 0, 0.02), rot=(0, R(100), 0), parent=b, verts=8)
        part("box", (0.22, 0.07, 0.06), "#e8a020", loc=(0.48, 0, 0.12), parent=b)  # casque
        part("box", (0.45, 0.22, 0.03), "#f2ecd8", loc=(-0.48, 0, 0.0), parent=b)  # white tail with a black band
        part("box", (0.1, 0.23, 0.035), "#24221f", loc=(-0.6, 0, 0.0), parent=b)
        wings = [(s, part("box", (0.38, 0.85, 0.025), "#24221f", loc=(0.02, s * 0.1, 0.04), off=(0, s * 0.42, 0), parent=b)) for s in (1, -1)]
        for s, w in wings:
            part("box", (0.12, 0.84, 0.03), "#f2ecd8", loc=(-0.06, s * 0.42, 0), parent=w)

        def pose(fi, nf):
            a = [36, 10, -26, 10][fi % 4]
            for s, w in wings:
                w.rotation_euler = (R(-s * a), 0, 0)
        return pose, None
    return build


# --- reptiles, fish, mammals of the water -----------------------------------------------------------------------------
def turtle():
    """A sea turtle crawling up the sand (4 frames of the front flippers' rowing stroke)."""
    def build(root):
        b = empty("b", root, (0, 0, 0.12))
        part("sph", (0.95, 0.75, 0.3), "#5f6b3a", parent=b, verts=12)
        part("sph", (0.82, 0.62, 0.22), "#7c8452", loc=(0, 0, 0.05), parent=b, verts=12)
        part("sph", (0.22, 0.18, 0.15), "#8a8a5e", loc=(0.55, 0, 0.04), parent=b, verts=8)
        fl = []
        for s in (1, -1):
            fl.append((s, part("box", (0.22, 0.55, 0.04), "#6f7550", loc=(0.22, s * 0.32, -0.04), off=(0, s * 0.27, 0), parent=b)))
            part("box", (0.16, 0.22, 0.04), "#6f7550", loc=(-0.38, s * 0.24, -0.06), rot=(0, 0, R(s * -30)), parent=b)

        def pose(fi, nf):
            a = [35, 10, -25, 0][fi % 4]
            for s, f in fl:
                f.rotation_euler = (0, 0, R(s * a))
            b.location.x = [0.0, 0.03, 0.05, 0.02][fi % 4]
        return pose, None
    return build


def croc():
    """The Siamese crocodile resting on a bank; the tail swings slowly (2 frames)."""
    def build(root):
        b = empty("b", root, (0, 0, 0.14))
        part("box", (1.1, 0.42, 0.24), "#5d6448", parent=b)
        part("box", (0.62, 0.22, 0.14), "#5d6448", loc=(0.82, 0, -0.03), parent=b)
        for s in (1, -1):
            part("sph", (0.08, 0.07, 0.07), "#c9b85a", loc=(0.62, s * 0.08, 0.06), parent=b, verts=6)
            for x in (0.38, -0.38):
                part("box", (0.14, 0.12, 0.14), "#4f563c", loc=(x, s * 0.26, -0.07), parent=b)
        tail = empty("t", b, (-0.55, 0, 0))
        part("cone", (0.9, 0.36, 0.2), "#5d6448", loc=(-0.45, 0, -0.02), rot=(0, R(-90), 0), parent=tail, verts=6)

        def pose(fi, nf):
            tail.rotation_euler = (0, 0, R(18 if fi % 2 == 0 else -18))
        return pose, None
    return build


def ripple(root, r, alpha=0.35):
    part("cyl", (r, r * 0.8, 0.004), "#e8f4f8", loc=(0, 0, 0.003), parent=root, verts=20, alpha=alpha)


def dugong():
    """The dugong at the surface over the seagrass: a grey back and the fluke beating (2 frames)."""
    def build(root):
        ripple(root, 1.9, 0.22)
        b = empty("b", root, (0, 0, 0.05))
        part("sph", (1.5, 0.55, 0.36), "#8a8f94", parent=b, verts=12)
        part("sph", (0.34, 0.3, 0.26), "#9a9fa4", loc=(0.7, 0, 0.0), parent=b, verts=8)
        tail = empty("t", b, (-0.7, 0, 0))
        part("box", (0.32, 0.7, 0.04), "#7a7f84", loc=(-0.2, 0, 0), parent=tail)

        def pose(fi, nf):
            tail.rotation_euler = (0, R(16 if fi % 2 == 0 else -16), 0)
        return pose, None
    return build


def fishes():
    """A shoal of cá linh (small silvery carps) swimming just under the surface (2 frames of tail beats)."""
    def build(root):
        ripple(root, 1.5, 0.16)
        spots = [(0, 0), (0.3, 0.25), (0.28, -0.22), (-0.3, 0.3), (-0.32, -0.28), (0.6, 0.02), (-0.6, 0.0), (0.05, 0.5), (0.0, -0.5)]
        tails = []
        for i, (x, y) in enumerate(spots):
            f = empty("f", root, (x, y, 0.02))
            part("sph", (0.26, 0.08, 0.07), "#d9e2e8", parent=f, verts=8)
            part("box", (0.02, 0.06, 0.02), "#2a2f36", loc=(0.06, 0, 0.03), parent=f)
            tl = empty("tl", f, (-0.13, 0, 0))
            part("box", (0.08, 0.1, 0.012), "#7a8a96", loc=(-0.04, 0, 0), parent=tl)
            tails.append((i, tl, f))

        def pose(fi, nf):
            for i, tl, f in tails:
                tl.rotation_euler = (0, 0, R(28 if (fi + i) % 2 else -28))
                f.rotation_euler = (0, 0, R(6 if (fi + i) % 2 else -6))
        return pose, None
    return build


def otter():
    """The hairy-nosed otter swimming with its head up (2 frames)."""
    def build(root):
        ripple(root, 0.9, 0.2)
        b = empty("b", root, (0, 0, 0.04))
        part("sph", (0.7, 0.24, 0.18), "#5b4636", parent=b, verts=10)
        part("sph", (0.2, 0.17, 0.17), "#6a5442", loc=(0.38, 0, 0.08), parent=b, verts=8)
        part("sph", (0.06, 0.06, 0.05), "#e8e0d0", loc=(0.48, 0, 0.06), parent=b, verts=6)
        tail = empty("t", b, (-0.33, 0, 0))
        part("cone", (0.42, 0.1, 0.08), "#4f3c2e", loc=(-0.2, 0, 0), rot=(0, R(-90), 0), parent=tail, verts=6)

        def pose(fi, nf):
            tail.rotation_euler = (0, 0, R(20 if fi % 2 == 0 else -20))
            b.location.z = 0.04 if fi % 2 == 0 else 0.07
        return pose, None
    return build


# --- land mammals ---------------------------------------------------------------------------------------------------
def quadruped(L, W, H, body, leg, head, legh, horns=None, hump=None, socks=None, trunk=False, ears=None, tail=0.5):
    """A walking four-legged animal (4 frames): body L x W x H on legs of height legh."""
    def build(root):
        b = empty("b", root, (0, 0, 0))
        part("box", (L, W, H), body, loc=(0, 0, legh + H / 2), parent=b)
        if hump:
            part("sph", (L * 0.35, W * 0.8, H * 0.5), body, loc=(L * 0.22, 0, legh + H * 0.95), parent=b, verts=8)
        neck = empty("neck", b, (L / 2, 0, legh + H * 0.7))
        part("box", (head[0], head[1], head[2]), body, loc=(head[0] * 0.4, 0, -head[2] * 0.1), parent=neck)
        if trunk:
            tr = empty("tr", neck, (head[0] * 0.85, 0, -head[2] * 0.3))
            part("cyl", (0.2, 0.2, 1.1), body, loc=(0.02, 0, -0.5), parent=tr, verts=8)
            for s in (1, -1):  # tusks
                part("cone", (0.06, 0.06, 0.4), "#f2ecd8", loc=(0.12, s * 0.16, -0.2), rot=(0, R(120), 0), parent=neck, verts=6)
        else:
            tr = None
        if ears:
            for s in (1, -1):
                part("box", (0.08, ears[0], ears[1]), ears[2], loc=(-0.05, s * (head[1] / 2 + ears[0] / 2 - 0.05), 0.05), parent=neck)
        if horns:
            for s in (1, -1):
                part("cone", (0.07, 0.07, horns[0]), horns[1], loc=(0.05, s * head[1] * 0.45, head[2] * 0.5), rot=(R(-s * 35), 0, 0), parent=neck, verts=6)
        legs = []
        for x in (L / 2 - 0.15 * L, -L / 2 + 0.15 * L):
            for y in (W / 2 - leg[0] / 2, -W / 2 + leg[0] / 2):
                l = part("box", (leg[0], leg[0], legh + 0.05), leg[1], loc=(x, y, legh + 0.02), off=(0, 0, -(legh + 0.05) / 2), parent=b)
                if socks:
                    part("box", (leg[0] * 1.02, leg[0] * 1.02, legh * 0.35), socks, loc=(0, 0, -legh * 0.85), parent=l)
                legs.append(l)
        part("box", (0.04, 0.04, tail), body, loc=(-L / 2 - 0.02, 0, legh + H * 0.85), off=(0, 0, -tail / 2), rot=(0, R(-12), 0), parent=b)

        def pose(fi, nf):
            ph = 2 * math.pi * fi / nf
            for k, l in enumerate(legs):
                l.rotation_euler = (0, R(16) * math.sin(ph + (k in (0, 3)) * math.pi), 0)
            if tr:
                tr.rotation_euler = (0, R(-10 + 14 * math.sin(ph)), R(8 * math.cos(ph)))
            neck.rotation_euler = (0, R(3 * math.sin(2 * ph)), 0)
        return pose, None
    return build


# --- primates in the canopy -------------------------------------------------------------------------------------------
PRIMATES = {  # body, limbs (lower), arms, head, face, tail (None = no tail), rump patch
    "douc": dict(body="#8a8f96", legs="#9a2f24", arms="#f2efe6", head="#2a2622", face="#e8b84a", tail="#f2efe6"),
    "delacour": dict(body="#1f1d1b", legs="#1f1d1b", arms="#1f1d1b", head="#1f1d1b", face="#3a3632", tail="#1f1d1b", rump="#f4f1ea"),
    "catba": dict(body="#3a2f26", legs="#3a2f26", arms="#3a2f26", head="#efcf6a", face="#3a3230", tail="#3a2f26"),
    "gibbon": dict(body="#e2c28a", legs="#e2c28a", arms="#e2c28a", head="#2a2622", face="#3a3230", tail=None),
    "macaque": dict(body="#8a7258", legs="#8a7258", arms="#8a7258", head="#8a7258", face="#d9a08a", tail="#7a6450"),
    "snub": dict(body="#24221f", legs="#24221f", arms="#24221f", head="#24221f", face="#a8c6d8", tail="#24221f", belly="#efe9dc"),
    "hatinh": dict(body="#1c1a18", legs="#1c1a18", arms="#1c1a18", head="#1c1a18", face="#3a3632", tail="#1c1a18", cheek="#f2efe6"),
}


def primate(look):
    """A langur, douc, gibbon or macaque in the canopy: perched on a branch (the branch is part of the sprite), then
    reaching up, shifting along and settling again (4 frames). Variants: PRIMATES."""
    P = PRIMATES[look]

    def build(root):
        part("cyl", (0.12, 0.12, 2.0), "#6a4a2e", loc=(0, 0, 1.0), rot=(0, R(90), 0), parent=root, verts=6)  # branch
        for x, y in ((-0.7, 0.15), (0.75, -0.1), (0.1, 0.3)):  # leaves on it
            part("sph", (0.5, 0.4, 0.3), "#3f7a3a", loc=(x, y, 1.15), parent=root, verts=8)
        b = empty("b", root, (0, 0, 1.06))
        part("box", (0.26, 0.24, 0.42), P["body"], loc=(0, 0, 0.24), rot=(0, R(-10), 0), parent=b)
        if P.get("rump"):
            part("box", (0.28, 0.26, 0.14), P["rump"], loc=(-0.06, 0, 0.06), parent=b)
        if P.get("belly"):
            part("box", (0.05, 0.2, 0.3), P["belly"], loc=(0.12, 0, 0.24), parent=b)
        head = empty("h", b, (0.05, 0, 0.5))
        part("sph", (0.22, 0.22, 0.22), P["head"], parent=head, verts=8)
        part("box", (0.04, 0.14, 0.12), P["face"], loc=(0.1, 0, -0.01), parent=head)
        if P.get("cheek"):
            for s in (1, -1):
                part("box", (0.08, 0.03, 0.12), P["cheek"], loc=(0.06, s * 0.1, -0.03), parent=head)
        arms = [part("box", (0.07, 0.07, 0.36), P["arms"], loc=(0.04, s * 0.15, 0.4), off=(0, 0, -0.18), parent=b) for s in (1, -1)]
        for s in (1, -1):
            part("box", (0.26, 0.08, 0.08), P["legs"], loc=(0.1, s * 0.09, 0.02), parent=b)
            part("box", (0.08, 0.08, 0.2), P["legs"], loc=(0.22, s * 0.09, -0.07), parent=b)
        tl = None
        if P["tail"]:
            tl = empty("tl", b, (-0.12, 0, 0.02))
            part("box", (0.045, 0.045, 0.8), P["tail"], loc=(0, 0, -0.4), off=(0, 0, 0), parent=tl)

        def pose(fi, nf):
            k = fi % 4
            b.location = (0, 0, 1.06) if k != 2 else (0.18, 0, 1.06)
            arms[0].rotation_euler = (0, R([20, 160, 40, 20][k]), 0)  # reach up to the branch above, then rest
            arms[1].rotation_euler = (0, R([10, 30, 150, 10][k]), 0)
            head.rotation_euler = (0, 0, R([0, 20, -15, 30][k]))
            if tl:
                tl.rotation_euler = (R([4, -6, 8, -3][k]), R([0, 6, -6, 0][k]), 0)
        return pose, None
    return build


# --- the kinds ------------------------------------------------------------------------------------------------------
# id, builder, headings, frames, fps, ppu (px per metre at 3x: about 64 px of framing span), span (m, framing)
def k(id, build, n, f, fps, span, shadow=None, variants=(), cls="animal"):
    return dict(id=id, cls=cls, build=build, variants=list(variants), n=n, f=f, fps=fps, ppu=round(64 / span), unit=1.0,
                span=span, shadow=shadow)


K = [
    k("crane", crane(), 8, 4, 4, 1.45, (0.9, 0.4)),
    k("crane_fly", crane(True), 8, 4, 5, 1.45),
    k("flock", flock(), 8, 4, 7, 1.6),
    k("wader", wader("spoonbill"), 8, 2, 2, 0.8, (0.6, 0.35), variants=[wader("pelican")]),
    k("hornbill", hornbill(), 8, 4, 5, 1.0),
    k("turtle", turtle(), 8, 4, 3, 0.8, (1.1, 0.9)),
    k("croc", croc(), 8, 2, 1, 1.6, (2.6, 0.6)),
    k("dugong", dugong(), 8, 2, 1.5, 1.6),
    k("fishes", fishes(), 8, 2, 4, 1.0),
    k("otter", otter(), 8, 2, 2, 0.75),
    k("elephant", quadruped(2.4, 1.2, 1.4, "#7d7a76", (0.36, "#6f6c68"), (0.8, 0.8, 0.85), 1.25, trunk=True,
                            ears=(0.7, 0.75, "#8a8682"), tail=0.7), 8, 4, 3, 2.9, (3.0, 1.4)),
    k("gaur", quadruped(1.9, 0.75, 0.95, "#3a2a20", (0.18, "#3a2a20"), (0.55, 0.42, 0.45), 0.85, horns=(0.36, "#d9cfa8"),
                        hump=True, socks="#efe8d6", tail=0.55), 8, 4, 3, 2.0, (2.3, 0.9)),
    k("primate", primate("douc"), 2, 4, 1, 1.45, variants=[primate(x) for x in ("delacour", "catba", "gibbon", "macaque", "snub", "hatinh")]),
]
VARIANTS = {"primate": ["douc", "delacour", "catba", "gibbon", "macaque", "snub", "hatinh"], "wader": ["spoonbill", "pelican"]}

# --- render (as build_sprites.py) -----------------------------------------------------------------------------------
os.makedirs(OUT, exist_ok=True)
meta = {"elev": ELEV, "kinds": {}}
old = os.path.join(OUT, "meta.json")
if ONLY and os.path.exists(old):
    meta = json.load(open(old))
for kd in K:
    if ONLY and kd["id"] not in ONLY:
        continue
    builds = [kd["build"]] + kd.get("variants", [])
    ppm = kd["ppu"] / kd["unit"]
    res = int(math.ceil(2 * kd["span"] * ppm / 3)) * 3
    cam_data.ortho_scale = res / ppm
    S.render.resolution_x = S.render.resolution_y = res
    d = os.path.join(OUT, kd["id"])
    os.makedirs(d, exist_ok=True)
    for vi, b in enumerate(builds):
        COLL = bpy.data.collections.new(f"{kd['id']}.{vi}")
        S.collection.children.link(COLL)
        root = empty(f"{kd['id']}.{vi}")
        pose, _ = b(root)
        if kd.get("shadow"):
            shadow(root, *kd["shadow"])
        for h in range(kd["n"]):
            root.rotation_euler = (0, 0, -2 * math.pi * h / kd["n"])
            for fi in range(kd["f"]):
                if pose:
                    pose(fi, kd["f"])
                S.render.filepath = os.path.join(d, f"{vi}_{h}_{fi}.png")
                bpy.ops.render.render(write_still=True)
        COLL.hide_render = True
    meta["kinds"][kd["id"]] = dict(cls=kd["cls"], n=kd["n"], f=kd["f"], v=len(builds), fps=kd["fps"], ppu=kd["ppu"], res=res,
                                   span=kd["span"], variants=VARIANTS.get(kd["id"]))
    print("rendered", kd["id"], res, flush=True)
json.dump(meta, open(old, "w"), indent=1)
if not ONLY:
    for c in bpy.data.collections:
        c.hide_render = False
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "wildlife.blend"), compress=True)
