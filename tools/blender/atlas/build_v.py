# The 2D map's "vehicles v2" sprites (phase V), step 1 of 2 (Blender 5.3): regional and cultural vehicles, loaded
# motorbikes, ride-hail riders, buses, boats, cable-car cabins, a pack horse, raincoat riders and night-light overlays.
#
#   blender -b --factory-startup -P tools/blender/atlas/build_v.py -- OUT_DIR [kind,kind,...]
#
# Reuses build_sprites.py's scene, camera, sun, materials, primitives, people, wheels and hulls: that file's text up to
# its "# --- the kinds" marker is executed here (Blender scripts are not importable; its own kinds and render loop are
# not run). Same conventions: a model points +X, heading h of n turns it -h*360/n degrees about Z (heading 0 moves right
# on screen, clockwise), the ground point (0, 0, 0) is the anchor (cable-car cabins: the grip on the cable). Units: road
# vehicles in the street unit (U = 1.9 m, a motorbike's length; long vehicles shorter than life), boats in their own
# length, people / animals / cabins in metres. Every model is original, made here from primitives; no brand colours,
# liveries or logos (ride-hail and delivery jackets and boxes are plain grey, navy or maroon). Writes
# OUT_DIR/<kind>/<variant>_<heading>_<frame>.png, OUT_DIR/meta.json and, when every kind is built,
# tools/blender/atlas/sprites-v.blend. Step 2: pack_v.py.
#
# Light overlays (cls "light"): only the lamps, emissive on transparent, drawn over any vehicle sprite of the class
# (bike, car, big) with additive blending. Frames: 0 head + tail lamps, 1 + left indicator,
# 2 + right indicator, 3 + brake lamps (no beam: the layer may draw one) (the layer picks the frame; atlas-v.js lightFrame()).
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "build_sprites.py")).read()
if "# --- the kinds" not in _src:
    raise SystemExit("build_v.py: build_sprites.py has no '# --- the kinds' marker")
exec(compile(_src.split("# --- the kinds")[0], "build_sprites.py", "exec"))  # noqa: S102 (our own file)
import bpy  # noqa: E402

# --- looks (plain colours only) ----------------------------------------------------------------------------------------
LOOKS.update({  # noqa: F821 (from build_sprites.py)
    "farmer_drive": dict(top="#5b4636", bottom="#2a2622", hat="nonla"),
    "xeom_rider": dict(top="#4a5a3a", bottom="#2a2622", hat="helmet", helmet="#e8e4da"),   # a faded army-green jacket
    "hail_grey": dict(top="#5b6470", bottom="#2a2622", hat="helmet", helmet="#3a3f48"),
    "hail_navy": dict(top="#2c3a5a", bottom="#2a2622", hat="helmet", helmet="#e8e4da"),
    "hail_maroon": dict(top="#6a3a3a", bottom="#2c3a5a", hat="helmet", helmet="#2a2622"),
    "pass_a": dict(top="#e8e4da", bottom="#3a3f48", hat="helmet", helmet="#d8483a"),
    "pass_b": dict(top="#d24a7a", bottom="#2c3a5a", hat="helmet", helmet="#f4f1e8"),
    "leader": dict(top="#3a4a7a", bottom="#2a2622", hat="nonla"),
    "rain_blue": dict(top="#2f7fd8", bottom="#2c3a5a", hat="hood", poncho="#2f7fd8"),
    "rain_yellow": dict(top="#e9c547", bottom="#2c3a5a", hat="hood", poncho="#e9c547"),
    "rain_pink": dict(top="#c8508a", bottom="#2c3a5a", hat="hood", poncho="#c8508a"),
})
U = 1.9
GLOWM = {}


def glow(hexc, alpha=1.0, strength=4.0):
    """An emissive, unlit material (lamps, beams)."""
    key = (hexc, alpha, strength)
    if key in GLOWM:
        return GLOWM[key]
    m = bpy.data.materials.new(f"g{hexc}{alpha}")
    c = tuple(int(hexc[i:i + 2], 16) / 255 for i in (1, 3, 5))
    c = tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (0, 0, 0, 1)
    p.inputs["Emission Color"].default_value = c
    p.inputs["Emission Strength"].default_value = strength
    if alpha < 1:
        p.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    GLOWM[key] = m
    return m


def lamp(root, kind, dims, col, loc, alpha=1.0, strength=4.0, rot=(0, 0, 0), verts=10):
    o = part(kind, dims, "#000000", loc=loc, rot=rot, parent=root, verts=verts)  # noqa: F821
    o.data.materials.clear()
    o.data.materials.append(glow(col, alpha, strength))
    return o


# --- road vehicles ------------------------------------------------------------------------------------------------------
def congnong(load):
    def build(root):  # xe công nông: an exposed single-cylinder engine with a flywheel and radiator in front on two small
        # wheels, long tiller handles back to the driver at the front of an open bed on two big wheels
        body = empty("cn", root)  # noqa: F821
        for y in (0.36, -0.36):
            wheel(body, 1.45, y, 0.28, 0.28, 0.14)  # noqa: F821
        for y in (0.66, -0.66):
            wheel(body, -0.95, y, 0.38, 0.38, 0.18)  # noqa: F821
        part("box", (0.75, 0.48, 0.42), "#3d7a52", loc=(1.35, 0, 0.72), parent=body)            # engine block
        part("box", (0.22, 0.52, 0.5), "#2a2622", loc=(1.78, 0, 0.82), parent=body)             # radiator
        part("cyl", (0.32, 0.32, 0.36), "#3d7a52", loc=(1.62, 0, 1.12), rot=(R(90), 0, 0), parent=body, verts=10)  # noqa: F821 water tank
        fly = empty("fly", body, (1.3, 0.32, 0.78))  # noqa: F821
        part("cyl", (0.56, 0.56, 0.06), "#c8392e", rot=(R(90), 0, 0), parent=fly, verts=14)  # noqa: F821
        spoke = part("box", (0.5, 0.07, 0.06), "#2a2622", loc=(0, 0.04, 0), parent=fly)  # noqa: F821
        part("cyl", (0.07, 0.07, 0.6), "#3a3f48", loc=(1.2, -0.16, 1.2), parent=body, verts=6)  # exhaust
        for y in (0.33, -0.33):
            part("box", (2.7, 0.08, 0.1), "#3a3f48", loc=(0.15, y, 0.5), parent=body)             # chassis
            part("box", (1.0, 0.04, 0.04), "#2a2622", loc=(0.72, y * 0.75, 1.0), rot=(0, R(-10), 0), parent=body)  # tillers
        part("box", (2.0, 1.36, 0.08), "#8a5a2e", loc=(-0.78, 0, 0.78), parent=body)             # bed
        for y in (0.66, -0.66):
            part("box", (2.0, 0.05, 0.34), "#6a4426", loc=(-0.78, y, 0.98), parent=body)
        part("box", (0.05, 1.36, 0.34), "#6a4426", loc=(-1.76, 0, 0.98), parent=body)
        if load == "sacks":
            for i, (x, y, z) in enumerate([(-0.35, 0.3, 1.0), (-0.35, -0.3, 1.0), (-0.95, 0.3, 1.0), (-0.95, -0.3, 1.0),
                                           (-1.45, 0.3, 1.0), (-1.45, -0.3, 1.0), (-0.65, 0, 1.28), (-1.2, 0, 1.28)]):
                part("sph", (0.6, 0.5, 0.34), ["#e2d6b4", "#d8c9a0", "#c9b88a"][i % 3], loc=(x, y, z), parent=body, verts=8)
        else:  # bricks
            for i in range(3):
                for j in range(2):
                    part("box", (0.52, 0.58, 0.36), "#c8603a", loc=(-0.35 - 0.56 * i, (j - 0.5) * 0.62, 1.0), parent=body)
            part("box", (1.0, 0.6, 0.3), "#b8563a", loc=(-0.9, 0, 1.33), parent=body)
        pose = person(body, "farmer_drive", "sit", at=(0.15, 0, 0.82 - 0.78 + 0.05))  # noqa: F821

        def anim(fi, nf):
            pose(fi, nf)
            body.location.z = 0.015 * (fi % 2)        # the single cylinder shakes the whole machine
            spoke.rotation_euler = (0, R(90 * fi), 0)  # noqa: F821
        return anim, None
    return build


def bagac(load):
    def build(root):  # xe ba gác máy: a motorbike front (fork, wheel, bars, rider) pulling a flat bed on two wheels
        wheel(root, 1.05, 0, 0.26, 0.26, 0.09)  # noqa: F821
        for y in (0.5, -0.5):
            wheel(root, -0.6, y, 0.26, 0.26, 0.1)  # noqa: F821
        part("box", (0.12, 0.08, 0.7), "#3a3f48", loc=(0.95, 0, 0.6), rot=(0, R(-18), 0), parent=root)  # fork
        part("box", (0.5, 0.26, 0.26), "#b8322a", loc=(0.65, 0, 0.62), parent=root)               # front body
        part("box", (0.06, 0.62, 0.04), "#2a2622", loc=(0.82, 0, 0.98), parent=root)               # handlebar
        part("box", (0.06, 0.12, 0.08), "#f4f1d0", loc=(1.02, 0, 0.8), parent=root)                # headlight
        part("box", (0.5, 0.24, 0.1), "#2a2622", loc=(0.38, 0, 0.66), parent=root)                 # seat
        part("box", (1.5, 1.05, 0.06), "#5b4636", loc=(-0.5, 0, 0.58), parent=root)                # bed
        for y in (0.52, -0.52):
            part("box", (1.5, 0.04, 0.18), "#3a3f48", loc=(-0.5, y, 0.68), parent=root)
        if load == "furniture":  # a wardrobe lying down and a few chairs
            part("box", (1.2, 0.6, 0.5), "#a87a3e", loc=(-0.5, 0.18, 0.86), parent=root)
            part("box", (1.22, 0.02, 0.4), "#8a5a2e", loc=(-0.5, 0.49, 0.86), parent=root)
            for x in (-0.2, -0.7):
                part("box", (0.4, 0.38, 0.06), "#c9452e", loc=(x, -0.3, 0.9), parent=root)
                part("box", (0.06, 0.38, 0.45), "#c9452e", loc=(x - 0.18, -0.3, 1.1), parent=root)
        else:  # 20-litre water jugs, two layers
            for i in range(3):
                for j in range(3):
                    part("cyl", (0.3, 0.3, 0.42), "#7fb8e8", loc=(-0.05 - 0.4 * i, (j - 1) * 0.33, 0.82), parent=root, verts=8)
            for i in range(2):
                for j in range(2):
                    part("cyl", (0.3, 0.3, 0.42), "#7fb8e8", loc=(-0.25 - 0.4 * i, (j - 0.5) * 0.33, 1.24), parent=root, verts=8)
        pose = person(root, "rider_blue", "sit", at=(0.38, 0, 0.66 - 0.78 + 0.1))  # noqa: F821
        return pose, None
    return build


def ox(parent, at, legs_out):
    """A yellow-brown working ox (bò vàng) facing +X; its four legs go into legs_out."""
    b = empty("ox", parent, at)  # noqa: F821
    part("box", (1.45, 0.55, 0.6), "#b8834a", loc=(0, 0, 0.95), parent=b)
    part("box", (0.3, 0.42, 0.25), "#a8743e", loc=(0.35, 0, 1.3), parent=b)            # hump
    part("box", (0.45, 0.34, 0.36), "#a8743e", loc=(0.88, 0, 1.05), rot=(0, R(30), 0), parent=b)  # noqa: F821 head
    part("box", (0.12, 0.26, 0.14), "#2a2622", loc=(1.08, 0, 0.92), parent=b)            # muzzle
    for s in (1, -1):
        part("box", (0.05, 0.05, 0.2), "#e8e4da", loc=(0.8, s * 0.14, 1.32), rot=(R(s * 25), 0, 0), parent=b)  # noqa: F821 horns
    for x in (0.52, -0.52):
        for y in (0.2, -0.2):
            legs_out.append(part("box", (0.13, 0.13, 0.68), "#8a5a2e", loc=(x, y, 0.68), off=(0, 0, -0.34), parent=b))
    part("box", (0.04, 0.04, 0.5), "#8a5a2e", loc=(-0.74, 0, 1.0), off=(0, 0, -0.25), rot=(0, R(-12), 0), parent=b)  # noqa: F821 tail
    return b


def xebo(root):  # xe bò: an ox pulling a two-wheeled wooden cart with a woven arched roof; the driver sits up front
    legs = []
    ox(root, (0.95, 0, 0), legs)
    for y in (0.62, -0.62):
        wheel(root, -0.95, y, 0.62, 0.62, 0.08, col="#6a4426")  # noqa: F821
        part("cyl", (0.2, 0.2, 0.12), "#3a2a1e", loc=(-0.95, y, 0.62), rot=(R(90), 0, 0), parent=root, verts=8)  # noqa: F821
    part("box", (1.6, 1.1, 0.08), "#8a5a2e", loc=(-0.95, 0, 0.9), parent=root)
    for y in (0.5, -0.5):
        part("box", (1.6, 0.05, 0.28), "#6a4426", loc=(-0.95, y, 1.06), parent=root)
        part("box", (1.5, 0.06, 0.06), "#6a4426", loc=(0.05, y * 0.6, 1.05), rot=(0, R(8), 0), parent=root)  # noqa: F821 shafts
    part("box", (0.08, 0.9, 0.08), "#6a4426", loc=(0.72, 0, 1.38), parent=root)                         # yoke
    part("cyl", (1.2, 1.1, 0.9), "#c9a86a", loc=(-1.2, 0, 1.15), rot=(0, R(90), 0), parent=root, verts=10)  # noqa: F821 roof
    pose = person(root, "farmer_drive", "sitlow", at=(-0.3, 0, 0.94 - 0.78))  # noqa: F821

    def anim(fi, nf):
        pose(fi, nf)
        ph = 2 * math.pi * fi / nf
        for k, l in enumerate(legs):
            l.rotation_euler = (0, R(18) * math.sin(ph + (k in (0, 3)) * math.pi), 0)  # noqa: F821
    return anim, None


def loaded(load, rider="rider_red", paint="#3a3f48"):
    def build(root):  # an underbone motorbike with its load behind the rider
        pose, _ = two_wheeler("underbone", rider, paint)(root)  # noqa: F821
        part("box", (0.62, 0.5, 0.04), "#5a4a3a", loc=(-0.62, 0, 0.82), parent=root)  # the rack and a board across it
        if load == "chicken":  # domed bamboo cages, two low at the sides and one on top, birds peeking out
            for x, y, z in ((-0.62, 0.42, 1.0), (-0.62, -0.42, 1.0), (-0.66, 0, 1.4)):
                part("cyl", (0.62, 0.62, 0.34), "#c9a86a", loc=(x, y, z), parent=root, verts=12)
                part("sph", (0.62, 0.62, 0.24), "#b8955a", loc=(x, y, z + 0.17), parent=root, verts=12)
                for k in range(3):
                    a = k * 2.1 + y
                    part("sph", (0.1, 0.1, 0.12), ["#f6f4ee", "#a8592e", "#e8b84a"][k], loc=(x + 0.22 * math.cos(a), y + 0.22 * math.sin(a), z + 0.06), parent=root, verts=6)
        elif load == "foam":  # white styrofoam boxes tied in a tall stack, wider than the bike
            for i in range(3):
                for j in range(2):
                    part("box", (0.5, 0.62, 0.32), "#f4f4f0", loc=(-0.66, (j - 0.5) * 0.64, 0.98 + 0.34 * i), parent=root)
            part("box", (0.52, 1.3, 0.03), "#d8302a", loc=(-0.66, 0, 1.5), parent=root)  # a strap
        elif load == "kumquat":  # a potted Tết kumquat tree, round, dotted with fruit
            part("cyl", (0.42, 0.42, 0.34), "#8a4a2e", loc=(-0.66, 0, 1.0), parent=root, verts=10)
            part("cyl", (0.06, 0.06, 0.4), "#5b4636", loc=(-0.66, 0, 1.3), parent=root, verts=5)
            part("sph", (0.95, 0.95, 0.95), "#3d7a3a", loc=(-0.66, 0, 1.85), parent=root, verts=10)
            for k in range(14):
                a, h = k * 2.4, 1.55 + (k % 5) * 0.14
                rr = 0.46 * math.sqrt(max(0.05, 1 - ((h - 1.85) / 0.48) ** 2))
                part("sph", (0.11, 0.11, 0.11), "#ff9b1e", loc=(-0.66 + rr * math.cos(a), rr * math.sin(a), h), parent=root, verts=6)
        elif load == "peach":  # a Tết peach-blossom branch, bare dark wood and pink flowers
            part("cyl", (0.3, 0.3, 0.3), "#8a4a2e", loc=(-0.66, 0, 1.0), parent=root, verts=8)
            for a, tilt, Ln in ((0.0, 25, 1.1), (2.1, 30, 0.95), (4.2, 20, 1.2), (1.0, 45, 0.8)):
                part("cyl", (0.05, 0.05, Ln), "#4a3426", loc=(-0.66 + 0.2 * math.cos(a), 0.2 * math.sin(a), 1.15 + Ln * 0.45),
                     rot=(R(tilt) * math.sin(a), R(tilt) * math.cos(a), 0), parent=root, verts=5)  # noqa: F821
            for k in range(16):
                a, h = k * 2.4, 1.45 + (k % 6) * 0.13
                part("sph", (0.2, 0.2, 0.16), "#f2a6c0" if k % 3 else "#e87aa0", loc=(-0.66 + 0.5 * math.cos(a) * (h - 1.1), 0.5 * math.sin(a) * (h - 1.1), h), parent=root, verts=6)
        elif load == "parcels":  # cardboard parcels strapped high
            for i, (x, y, z, w) in enumerate([(-0.62, 0.25, 0.98, 0.42), (-0.62, -0.25, 0.98, 0.42), (-0.66, 0, 1.3, 0.55), (-0.6, 0.1, 1.58, 0.36)]):
                part("box", (0.46, w, 0.3), ["#c9a06a", "#b8905a", "#d8b07a"][i % 3], loc=(x, y, z), parent=root)
        return pose, None
    return build


def two_up(style, rider, pillion, paint):
    def build(root):  # a motorbike with a passenger behind (xe ôm, ride-hail)
        pose, _ = two_wheeler(style, rider, paint)(root)  # noqa: F821
        p2 = person(root, pillion, "sit", at=(-0.52, 0, 0.62 - 0.78 + 0.14))  # noqa: F821

        def both(fi, nf):
            pose(fi, nf); p2(fi, nf)
        return both, None
    return build


def courier(bag, rider):
    def build(root):  # a delivery scooter with a big insulated cube bag (plain colour, no logo)
        pose, _ = two_wheeler("scooter", rider, "#3a3f48")(root)  # noqa: F821
        part("box", (0.5, 0.5, 0.48), bag, loc=(-0.62, 0, 0.96), parent=root)
        part("box", (0.51, 0.51, 0.04), "#c9c2b0", loc=(-0.62, 0, 1.2), parent=root)  # zip line
        return pose, None
    return build


def raincoat(style, look, pillion=None, paint="#3a3f48"):
    def build(root):  # áo mưa: a poncho over the rider (and a passenger), its front flap draped over the handlebar
        pose, _ = two_wheeler(style, look, paint)(root)  # noqa: F821
        P = LOOKS[look]["poncho"]  # noqa: F821
        flap = part("box", (0.6, 0.62, 0.04), P, loc=(0.42, 0, 0.98), rot=(0, R(-28), 0), parent=root)  # noqa: F821
        p2 = None
        if pillion:
            p2 = person(root, pillion, "sit", at=(-0.52, 0, 0.62 - 0.78 + 0.14))  # noqa: F821
            part("box", (0.7, 0.66, 0.05), P, loc=(-0.6, 0, 1.15), rot=(0, R(10), 0), parent=root)  # noqa: F821 one shared poncho

        def anim(fi, nf):
            pose(fi, nf)
            if p2:
                p2(fi, nf)
            flap.rotation_euler = (0, R(-28 - 6 * (fi % 2)), 0)  # noqa: F821
        return anim, None
    return build


def bus(style):
    def build(root):  # a BRT bus (raised floor, doors on the left for island platforms) or a school bus (minibus)
        if style == "brt":
            L, W, H, paint, band = 3.6 * U, 1.3 * U, 2.1, "#f4f1e8", "#3d9a6b"
        else:
            L, W, H, paint, band = 2.8 * U, 1.15 * U, 1.8, "#f2c53a", "#2a2622"
        for x in (L * 0.33, -L * 0.3):
            for y in (W * 0.42, -W * 0.42):
                wheel(root, x, y, 0.42, 0.42, 0.24)  # noqa: F821
        part("box", (L, W, H), paint, loc=(0, 0, 0.3 + H / 2), parent=root)
        part("box", (L * 0.94, W * 1.01, 0.55), GLASS, loc=(-0.05, 0, 0.3 + H * 0.68), parent=root)  # noqa: F821
        part("box", (0.06, W * 0.9, 0.8), GLASS, loc=(L / 2, 0, 0.3 + H * 0.65), parent=root)  # noqa: F821
        part("box", (L * 1.002, W * 1.02, 0.16), band, loc=(0, 0, 0.3 + H * 0.35), parent=root)
        part("box", (L * 0.98, W * 0.96, 0.06), "#e8e4da", loc=(0, 0, 0.3 + H + 0.03), parent=root)
        if style == "brt":
            part("box", (L * 0.2, W * 0.6, 0.24), "#c9c2b0", loc=(-L * 0.2, 0, 0.3 + H + 0.15), parent=root)  # roof unit
            for x in (L * 0.3, -L * 0.05):
                part("box", (0.7, 0.04, H * 0.8), GLASS, loc=(x, W / 2 + 0.01, 0.3 + H * 0.45), parent=root)  # noqa: F821 doors
        else:
            part("box", (0.5, W * 0.6, 0.12), "#f2efe6", loc=(L * 0.3, 0, 0.3 + H + 0.1), parent=root)  # a plain roof sign
        return None, None
    return build


# --- boats (metres, per boat length) ------------------------------------------------------------------------------------
def ghe_bau(root):  # ghe bầu: a broad wooden Central-coast sailing boat, two or three masts with battened lug sails
    hull(root, 15.0, 4.2, 1.5, "#6a4426", deck="#8a6a3c", taper=0.3, stern=0.85)  # noqa: F821
    part("box", (15.0 * 0.62, 4.0, 0.25), "#2f6f8f", loc=(-0.6, 0, 1.25), parent=root)   # a painted band
    part("box", (2.5, 2.6, 1.2), "#a87a3e", loc=(-5.2, 0, 2.1), parent=root)              # deckhouse aft
    sails = []
    for x, h in ((3.2, 9.0), (-1.0, 10.5), (-4.6, 6.5)):
        part("cyl", (0.22, 0.22, h), "#4a3426", loc=(x, 0, 1.5 + h / 2), parent=root, verts=6)
        s = empty("sail", root, (x, 0, 1.5 + h * 0.55))  # noqa: F821
        part("box", (h * 0.42, 0.06, h * 0.72), "#b5452e", loc=(-h * 0.12, 0, 0), parent=s)
        for k in range(4):
            part("box", (h * 0.44, 0.1, 0.08), "#4a3426", loc=(-h * 0.12, 0, -h * 0.3 + k * h * 0.2), parent=s)  # battens
        sails.append(s)
    pr = person(root, "boatman", "walk", at=(-6.0, 0, 1.6))  # noqa: F821

    def anim(fi, nf):
        pr(0, 4)
        for s in sails:
            s.rotation_euler = (0, 0, R(18 + 4 * (fi % 2)))  # noqa: F821
    return anim, None


def pha(root):  # phà: a flat river car ferry, ramps at both ends, a wheelhouse on one side, cars and motorbikes aboard
    L, W = 30.0, 9.0
    part("box", (L * 0.82, W, 1.4), "#3a3f48", loc=(0, 0, 0.7), parent=root)
    for s in (1, -1):
        part("box", (L * 0.1, W * 0.84, 0.25), "#5b5f66", loc=(s * L * 0.45, 0, 1.2), rot=(0, R(-s * 12), 0), parent=root)  # noqa: F821 ramps
        part("box", (L * 0.8, 0.15, 0.9), "#e8e4da", loc=(0, s * W * 0.48, 1.85), parent=root)  # rails
    part("box", (L * 0.8, W * 0.92, 0.05), "#c9c2b0", loc=(0, 0, 1.42), parent=root)  # deck
    part("box", (4.0, 2.0, 3.0), "#f2efe6", loc=(0, -W * 0.5 - 0.6, 2.9), parent=root)  # wheelhouse on a side sponson
    part("box", (3.6, 2.04, 0.8), GLASS, loc=(0, -W * 0.5 - 0.6, 3.6), parent=root)  # noqa: F821
    part("box", (5.0, 2.4, 1.4), "#3a3f48", loc=(0, -W * 0.5 - 0.6, 1.0), parent=root)
    cols = ["#e8e4da", "#3a3f48", "#b8322a", "#4a6fa8", "#9aa3ad", "#f4f1e8"]
    for i in range(3):
        for j in range(2):
            x, y = -8 + i * 5.6, (j - 0.5) * 4.0
            part("box", (4.3, 1.8, 1.0), cols[(i * 2 + j) % 6], loc=(x, y, 1.95), parent=root)
            part("box", (2.2, 1.6, 0.5), GLASS, loc=(x - 0.2, y, 2.6), parent=root)  # noqa: F821
    for k in range(10):  # motorbikes in rows at the front
        part("box", (1.8, 0.4, 0.9), cols[k % 6], loc=(8.5 + (k % 2) * 2.2, -3.6 + (k // 2) * 1.8, 1.9), parent=root)
    return None, None


def fast_ferry(root):  # tàu cao tốc: a high-speed passenger catamaran to the islands, two hulls, two decks of windows
    L, W = 40.0, 10.0
    for y in (W * 0.33, -W * 0.33):
        hull(empty("hull", root, (0, y, 0)), L, W * 0.3, 2.0, "#f4f1e8", taper=0.3)  # noqa: F821
    part("box", (L * 0.86, W, 1.0), "#f4f1e8", loc=(-L * 0.04, 0, 2.5), parent=root)
    part("box", (L * 0.8, W * 0.98, 2.4), "#f4f1e8", loc=(-L * 0.06, 0, 4.1), parent=root)
    part("box", (L * 0.78, W * 1.0, 0.9), GLASS, loc=(-L * 0.06, 0, 4.3), parent=root)  # noqa: F821
    part("box", (L * 0.86, W * 1.01, 0.35), "#2f6db5", loc=(-L * 0.04, 0, 2.4), parent=root)
    part("box", (L * 0.42, W * 0.82, 1.8), "#f4f1e8", loc=(-L * 0.02, 0, 6.2), parent=root)
    part("box", (L * 0.4, W * 0.84, 0.7), GLASS, loc=(-L * 0.02, 0, 6.4), parent=root)  # noqa: F821
    part("box", (3.5, W * 0.6, 1.4), "#f2efe6", loc=(L * 0.16, 0, 7.6), parent=root)  # bridge
    part("box", (0.3, W * 0.56, 0.6), GLASS, loc=(L * 0.16 + 1.8, 0, 7.8), parent=root)  # noqa: F821
    return None, None


# --- cable cars and animals (metres) ------------------------------------------------------------------------------------
def cabin(paint, big=False):
    def build(root):  # a cabin hanging under its grip on the cable (the origin); the layer draws the cable itself
        sway = empty("sway", root)  # noqa: F821
        part("box", (0.5, 0.25, 0.3), "#3a3f48", loc=(0, 0, 0.05), parent=sway)          # grip on the cable
        if big:  # an aerial tramway car (large cabin under a carriage with several wheels)
            part("box", (2.6, 0.6, 0.5), "#5b5f66", loc=(0, 0, 0.1), parent=sway)
            part("box", (0.25, 0.25, 2.2), "#5b5f66", loc=(0, 0, -1.2), parent=sway)
            part("box", (6.5, 4.0, 2.8), paint, loc=(0, 0, -3.8), parent=sway)
            part("box", (6.52, 4.02, 1.4), GLASS, loc=(0, 0, -3.6), parent=sway)  # noqa: F821
            part("box", (6.0, 3.6, 0.15), "#e8e4da", loc=(0, 0, -2.35), parent=sway)
        else:  # a gondola cabin
            part("box", (0.12, 0.12, 1.6), "#5b5f66", loc=(0, 0, -0.75), parent=sway)
            part("box", (1.0, 0.12, 0.12), "#5b5f66", loc=(0, 0, -1.55), parent=sway)
            part("box", (2.0, 1.8, 1.9), paint, loc=(0, 0, -2.6), parent=sway)
            part("box", (2.02, 1.82, 0.85), GLASS, loc=(0, 0, -2.45), parent=sway)  # noqa: F821
            part("box", (1.9, 1.7, 0.12), "#e8e4da", loc=(0, 0, -1.62), parent=sway)

        def anim(fi, nf):
            sway.rotation_euler = (R(4 if fi % 2 else -4), 0, 0)  # noqa: F821
        return anim, None
    return build


def pack_horse(root):  # a small mountain pack horse (ngựa thồ) with a basket each side, led on a rope by a walker
    b = empty("horse", root, (-0.5, 0, 0))  # noqa: F821
    part("box", (1.35, 0.45, 0.55), "#7a4a2a", loc=(0, 0, 1.05), parent=b)
    neck = empty("neck", b, (0.62, 0, 1.2))  # noqa: F821
    part("box", (0.25, 0.22, 0.6), "#7a4a2a", loc=(0.1, 0, 0.2), rot=(0, R(30), 0), parent=neck)  # noqa: F821
    part("box", (0.5, 0.2, 0.22), "#6a3e22", loc=(0.36, 0, 0.42), rot=(0, R(20), 0), parent=neck)  # noqa: F821 head
    part("box", (0.3, 0.06, 0.4), "#2a2622", loc=(-0.02, 0, 0.3), rot=(0, R(30), 0), parent=neck)  # noqa: F821 mane
    legs = []
    for x in (0.5, -0.5):
        for y in (0.15, -0.15):
            legs.append(part("box", (0.1, 0.1, 0.8), "#5b3a22", loc=(x, y, 0.8), off=(0, 0, -0.4), parent=b))
    part("box", (0.06, 0.06, 0.55), "#2a2622", loc=(-0.7, 0, 1.15), off=(0, 0, -0.27), rot=(0, R(-20), 0), parent=b)  # noqa: F821
    part("box", (0.7, 0.55, 0.12), "#8a5a2e", loc=(0, 0, 1.38), parent=b)  # pack saddle
    for s in (1, -1):
        part("cyl", (0.5, 0.45, 0.55), "#c9a86a", loc=(0, s * 0.42, 1.15), parent=b, verts=10)
        part("sph", (0.45, 0.4, 0.2), "#7fae3a" if s > 0 else "#e8b84a", loc=(0, s * 0.42, 1.44), parent=b, verts=8)
    part("box", (0.9, 0.02, 0.02), "#a87a3e", loc=(0.75, 0, 1.35), rot=(0, R(-12), 0), parent=root)  # noqa: F821 lead rope
    walk = person(root, "leader", "walk", at=(1.15, 0.12, 0))  # noqa: F821

    def anim(fi, nf):
        walk(fi, nf)
        ph = 2 * math.pi * fi / nf
        for k, l in enumerate(legs):
            l.rotation_euler = (0, R(22) * math.sin(ph + (k in (0, 3)) * math.pi), 0)  # noqa: F821
        neck.rotation_euler = (0, R(4 * math.sin(2 * ph)), 0)  # noqa: F821
    return anim, None


# --- night lights (overlays) --------------------------------------------------------------------------------------------
def lights(L, W, zh, zt):
    """Lamps of a vehicle L x W m (bike: one head lamp, one tail lamp, two indicators; cars and big: pairs)."""
    def build(root):
        bike = W < 0.6
        heads = [0.0] if bike else [W * 0.36, -W * 0.36]
        for y in heads:
            lamp(root, "sph", (0.16, 0.16, 0.12), "#fff6d8", (L / 2, y, zh))
            lamp(root, "sph", (0.5, 0.5, 0.36), "#fff0b8", (L / 2 + 0.05, y, zh), alpha=0.35, strength=2.5)
        tails = []
        for y in ([0.0] if bike else [W * 0.38, -W * 0.38]):
            tails.append(lamp(root, "sph", (0.2, 0.22, 0.16), "#ff3a2a", (-L / 2, y, zt), strength=3.0))
            lamp(root, "sph", (0.38, 0.38, 0.28), "#ff3a2a", (-L / 2 - 0.03, y, zt), alpha=0.3, strength=2.0)
        brake = [lamp(root, "sph", (0.42, 0.42, 0.3), "#ff3020", (-L / 2 - 0.04, y, zt), alpha=0.5, strength=4.0)
                 for y in ([0.0] if bike else [W * 0.38, -W * 0.38])]
        sig = {}
        for side, s in (("left", 1), ("right", -1)):  # +Y is the vehicle's left
            sy = s * (0.2 if bike else W * 0.48)
            sig[side] = [lamp(root, "sph", (0.3, 0.3, 0.24), "#ffb020", (x, sy, z), alpha=0.85, strength=5.0)
                         for x, z in ((L / 2 - 0.05, zh), (-L / 2 + 0.05, zt))]

        def anim(fi, nf):
            for side, objs in sig.items():
                on = (fi == 1 and side == "left") or (fi == 2 and side == "right")
                for o in objs:
                    o.hide_render = not on
            for o in brake:
                o.hide_render = fi != 3
        return anim, None
    return build


# --- the kinds ----------------------------------------------------------------------------------------------------------
V = dict(cls="vehicle", ppu=21, unit=U, n=16, f=2, fps=6, span=1.6, shadow=(2.1, 0.7))
K = [
    dict(id="congnong", build=congnong("sacks"), variants=[congnong("bricks")], **{**V, "fps": 8, "span": 2.3, "shadow": (3.9, 1.5)}),
    dict(id="bagac", build=bagac("furniture"), variants=[bagac("water")], **{**V, "span": 1.9, "shadow": (2.9, 1.2)}),
    dict(id="xebo", build=xebo, **{**V, "f": 4, "fps": 3, "span": 2.4, "shadow": (3.8, 1.4)}),
    dict(id="moto_chicken", build=loaded("chicken"), **{**V, "span": 1.7}),
    dict(id="moto_foam", build=loaded("foam", "rider_blue", "#b8322a"), **{**V, "span": 1.7}),
    dict(id="moto_tet", build=loaded("kumquat", "rider_yellow"), variants=[loaded("peach", "rider_red", "#2a2622")], **{**V, "span": 1.8}),
    dict(id="xeom", build=two_up("underbone", "xeom_rider", "pass_a", "#2a2622"), variants=[two_wheeler("underbone", "xeom_rider", "#b8322a")], **V),  # noqa: F821
    dict(id="ridehail", build=two_up("scooter", "hail_grey", "pass_b", "#e8e4da"),
         variants=[two_wheeler("scooter", "hail_navy", "#3a3f48"), two_up("underbone", "hail_maroon", "pass_a", "#2a2622")], **V),  # noqa: F821
    dict(id="courier", build=courier("#2c3a5a", "hail_navy"), variants=[courier("#6a3a3a", "hail_maroon"), loaded("parcels", "hail_grey")], **V),
    dict(id="rain_bike", build=raincoat("scooter", "rain_blue"), variants=[raincoat("underbone", "rain_yellow", paint="#b8322a"),
                                                                            raincoat("scooter", "rain_pink", pillion="pass_b", paint="#e8e4da")], **V),
    dict(id="brt", build=bus("brt"), **{**V, "f": 1, "fps": 0, "span": 3.6 * U * 0.6 + 0.6, "shadow": (3.6 * U * 1.04, 1.3 * U * 1.1)}),
    dict(id="schoolbus", build=bus("school"), **{**V, "f": 1, "fps": 0, "span": 2.8 * U * 0.6 + 0.6, "shadow": (2.8 * U * 1.04, 1.15 * U * 1.1)}),
    dict(id="ghe_bau", cls="boat", build=ghe_bau, n=16, f=2, fps=1, ppu=39, unit=15.0, span=15.0 * 0.62),
    dict(id="pha", cls="boat", build=pha, n=16, f=1, fps=0, ppu=45, unit=30.0, span=30.0 * 0.6),
    dict(id="fast_ferry", cls="boat", build=fast_ferry, n=16, f=1, fps=0, ppu=48, unit=40.0, span=40.0 * 0.6),
    dict(id="cabin", cls="aerial", build=cabin("#c8384a"), variants=[cabin("#2f6db5"), cabin("#e8e4da")], n=8, f=2, fps=1, ppu=21,
         unit=1.0, span=3.4),
    dict(id="cabin_big", cls="aerial", build=cabin("#d8813a", big=True), n=8, f=2, fps=1, ppu=21, unit=1.0, span=6.0),
    dict(id="packhorse", cls="animal", build=pack_horse, n=8, f=4, fps=3, ppu=21, unit=1.0, span=1.9, shadow=(2.6, 0.9)),
    # overlays: lamps only (pack_v.py adds no outline to cls "light"); unit = the street unit like the vehicles they light
    dict(id="lights_bike", cls="light", build=lights(1.9, 0.5, 0.82, 0.62), n=16, f=4, fps=0, ppu=21, unit=U, span=1.4),
    dict(id="lights_car", cls="light", build=lights(2.4 * U, 0.95 * U, 0.6, 0.75), n=16, f=4, fps=0, ppu=21, unit=U, span=2.6),
    dict(id="lights_big", cls="light", build=lights(3.4 * U, 1.25 * U, 0.75, 0.75), n=16, f=4, fps=0, ppu=21, unit=U, span=3.6),
]

# --- render (as build_sprites.py) ---------------------------------------------------------------------------------------
os.makedirs(OUT, exist_ok=True)  # noqa: F821
meta = {"elev": ELEV, "kinds": {}}  # noqa: F821
old = os.path.join(OUT, "meta.json")  # noqa: F821
if ONLY and os.path.exists(old):  # noqa: F821
    meta = json.load(open(old))  # noqa: F821
for k in K:
    if ONLY and k["id"] not in ONLY:  # noqa: F821
        continue
    builds = [k["build"]] + k.get("variants", [])
    ppm = k["ppu"] / k["unit"]
    res = int(math.ceil(2 * k["span"] * ppm / 3)) * 3
    cam_data.ortho_scale = res / ppm  # noqa: F821
    S.render.resolution_x = S.render.resolution_y = res  # noqa: F821
    d = os.path.join(OUT, k["id"])  # noqa: F821
    os.makedirs(d, exist_ok=True)
    for vi, b in enumerate(builds):
        COLL = bpy.data.collections.new(f"{k['id']}.{vi}")
        S.collection.children.link(COLL)  # noqa: F821
        root = empty(f"{k['id']}.{vi}")  # noqa: F821
        pose, _ = b(root)
        if k.get("shadow"):
            shadow(root, *k["shadow"])  # noqa: F821
        for h in range(k["n"]):
            root.rotation_euler = (0, 0, -2 * math.pi * h / k["n"])
            for fi in range(k["f"]):
                if pose:
                    pose(fi, k["f"])
                S.render.filepath = os.path.join(d, f"{vi}_{h}_{fi}.png")  # noqa: F821
                bpy.ops.render.render(write_still=True)
        COLL.hide_render = True
    meta["kinds"][k["id"]] = dict(cls=k["cls"], n=k["n"], f=k["f"], v=len(builds), fps=k["fps"], ppu=k["ppu"], res=res)
    print("rendered", k["id"], res, flush=True)
json.dump(meta, open(old, "w"), indent=1)  # noqa: F821
if not ONLY:  # noqa: F821
    for c in bpy.data.collections:
        c.hide_render = False
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "sprites-v.blend"), compress=True)
