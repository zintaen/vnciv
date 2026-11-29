# The 2D map's "N" sprites (streams N1-N4 + road signs), step 1 of 2 (Blender 5.3): flora and crops, places of worship
# and landscape icons, craft-village figures, fire / smoke / reef, and Vietnamese road signs, as one sheet "sprites-n".
#
#   blender -b --factory-startup -P tools/blender/atlas/build_n.py -- OUT_DIR [kind,kind,...]
#
# Same scene, camera, sun, materials and conventions as build_wildlife.py: its setup and primitive helpers (everything
# above its "birds" section) are executed here, so the look is identical. Every model is original, built here from
# primitives; no downloaded asset, no brand logos (MIT, like the repository). Buildings face the camera (south, -Y),
# one heading; day and lit-night variants are variants 0 and 1. Road signs follow the shapes and colours of QCVN 41:2019
# (drawn from the regulation's description, not copied from any image). Writes OUT_DIR/<kind>/<variant>_<h>_<f>.png,
# OUT_DIR/meta.json and, when every kind is built, tools/blender/atlas/sprites-n.blend. Step 2: pack_n.py.
import bmesh  # noqa: F401  (used below after the exec)
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "build_wildlife.py")).read()
_cut = _src.index("# --- birds ---")
exec(compile(_src[:_cut], "build_wildlife.py", "exec"))  # noqa: S102 (our own file)

import bmesh  # noqa: E402,F811
from math import sin, cos, pi, radians  # noqa: E402

ROOF, ROOF2, WALL, RED, WOOD, WHITE, STONE, GOLD = "#a8512f", "#7d4a35", "#e0b66a", "#b8322a", "#6a4426", "#efe9dc", "#9a9a94", "#d9a93a"
LIT = "#ffd27a"
GREEN = ["#3f7a3a", "#4f8a3c", "#5f9a45", "#6aa64c"]


def mesh(root, vs, fs, col, emit=False, alpha=1.0):
    """A merged mesh from raw faces; normals made consistent."""
    me = bpy.data.meshes.new("m")
    me.from_pydata(vs, [], fs)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.validate()
    o = bpy.data.objects.new("m", me)
    COLL.objects.link(o)
    o.parent = root
    me.materials.append(mat(col, alpha, emit))
    return o


def bx(root, w, d, h, x, y, z, col, emit=False, rot=0.0):
    """A box standing on z, centred at x, y."""
    return part("box", (w, d, h), col, loc=(x, y, z + h / 2), rot=(0, 0, rot), parent=root, emit=emit)


def cy(root, r, h, x, y, z, col, verts=10, r2=None, emit=False):
    if r2 is None:
        return part("cyl", (2 * r, 2 * r, h), col, loc=(x, y, z + h / 2), parent=root, verts=verts, emit=emit)
    return part("cone", (2 * r, 2 * r, h), col, loc=(x, y, z + h / 2), parent=root, verts=verts, r2=2 * r2 / (2 * r), emit=emit)


def ball(root, r, x, y, z, col, sx=1.0, sy=1.0, sz=1.0, verts=8, emit=False):
    return part("sph", (2 * r * sx, 2 * r * sy, 2 * r * sz), col, loc=(x, y, z), parent=root, verts=verts, emit=emit)


def roof(root, w, d, h, z, col=ROOF, over=0.4, hip=False, curl=0.0, x=0.0, y=0.0, ridge=None, turn=False):
    """A tiled roof, ridge along x: w x d footprint (+over each side), h high; curl = height of the turned-up eave tips."""
    a, b = w / 2 + over, d / 2 + over
    r = (a * 0.55 if hip else a) if ridge is None else ridge
    vs = [(-a, -b, z), (a, -b, z), (a, b, z), (-a, b, z), (-r, 0, z + h), (r, 0, z + h)]
    fs = [(0, 1, 5, 4), (2, 3, 4, 5), (3, 0, 4), (1, 2, 5), (3, 2, 1, 0)]
    t = (lambda px, py: (-py, px)) if turn else (lambda px, py: (px, py))  # turn: ridge along y
    o = mesh(root, [(t(vx, vy)[0] + x, t(vx, vy)[1] + y, vz) for vx, vy, vz in vs], fs, col)
    if curl:
        for sx in (-1, 1):
            for sy in (-1, 1):
                part("cone", (0.16, 0.16, curl), col, loc=(x + sx * (a - 0.05), y + sy * (b - 0.05), z + curl * 0.35), rot=(radians(-sy * 22), radians(sx * 22), 0), parent=root, verts=5)
    return o


def tiers(root, w, d, n, h, z, col=ROOF, step=0.8, x=0.0, y=0.0, curl=0.2, hip=True):
    """n stacked roofs shrinking upward (pagoda tower)."""
    for i in range(n):
        s = 1 - i * step / max(w, d)
        roof(root, w * s, d * s, h, z + i * (h + 0.25), col, 0.35, hip=hip, curl=curl, x=x, y=y)


def poly(root, pts, y0, y1, col, emit=False, x=0.0, z=0.0):
    """A thin prism: polygon pts in the x-z plane extruded from y0 to y1 (a plate facing the camera, -Y)."""
    n = len(pts)
    vs = [(px + x, y0, pz + z) for px, pz in pts] + [(px + x, y1, pz + z) for px, pz in pts]
    fs = [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return mesh(root, vs, fs, col, emit)


def disc(root, r, x, y, z, col, t=0.04, verts=24, emit=False):
    """A round plate facing the camera."""
    return part("cyl", (2 * r, 2 * r, t), col, loc=(x, y, z), rot=(radians(90), 0, 0), parent=root, verts=verts, emit=emit)


def tufts(root, pts, h, r, col, n=4, z=0.0, jit=None):
    """Many small pyramids (grass tufts, rice) as one mesh; pts (x, y[, h scale])."""
    vs, fs = [], []
    for p in pts:
        x, y = p[0], p[1]
        s = p[2] if len(p) > 2 else 1.0
        o = len(vs)
        for i in range(n):
            a = 2 * pi * i / n + 0.5
            vs.append((x + r * s * cos(a), y + r * s * sin(a), z))
        vs.append((x + (jit or 0) * s, y, z + h * s))
        fs += [(o + i, o + (i + 1) % n, o + n) for i in range(n)]
    return mesh(root, vs, fs, col)


def ground(root, w, d, col, z=0.0, t=0.1, x=0.0, y=0.0):
    return bx(root, w, d, t, x, y, z - t + 0.02, col)


def man(root, x, y, shirt, hat="#e3cf8a", trousers="#3a3d52", arm=None, s=1.0, rz=0.0):
    """A small standing / working figure; returns the right arm pivot (rotate it about x to swing)."""
    p = empty("p", root, (x, y, 0))
    p.rotation_euler = (0, 0, rz)
    part("box", (0.16 * s, 0.1 * s, 0.7 * s), trousers, loc=(0, 0, 0.35 * s), parent=p)
    part("box", (0.3 * s, 0.17 * s, 0.5 * s), shirt, loc=(0, 0, 0.95 * s), parent=p)
    part("sph", (0.19 * s, 0.19 * s, 0.2 * s), "#d9a77c", loc=(0, 0, 1.3 * s), parent=p, verts=8)
    if hat:
        part("cone", (0.52 * s, 0.52 * s, 0.2 * s), hat, loc=(0, 0, 1.46 * s), parent=p, verts=10, r2=0.1)
    arms = []
    for sx in (1, -1):
        pv = empty("a", p, (sx * 0.19 * s, 0, 1.15 * s))
        part("box", (0.07 * s, 0.07 * s, 0.4 * s), shirt, loc=(0, 0, -0.18 * s), parent=pv)
        arms.append(pv)
    return arms[0]


# =========================================================== flora ===================================================
def static(fn):
    def build(root):
        fn(root)
        return None, None
    return build


def blobs(root, rnd, cx, cy, cz, rx, ry, rz, n, cols, rmin=0.4, rmax=0.65):
    for _ in range(n):
        while True:
            u, v, w = rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)
            if u * u + v * v + w * w <= 1:
                break
        r = min(rx, ry) * rnd.uniform(rmin, rmax)
        ball(root, r, cx + u * rx * 0.7, cy + v * ry * 0.7, cz + w * rz * 0.7, rnd.choice(cols), sz=0.85)


import random  # noqa: E402


def mangrove(root):
    rnd = random.Random(4)
    for i in range(7):
        a = 2 * pi * i / 7
        for k in range(3):  # stilt roots, arching out and down into the mud
            b = a + k * 0.5
            part("cyl", (0.07, 0.07, 1.3), "#5a4130", loc=(0.9 * cos(b) * 0.5, 0.9 * sin(b) * 0.5, 0.6), rot=(radians(sin(b) * 28), radians(-cos(b) * 28), 0), parent=root, verts=4)
    blobs(root, rnd, 0, 0, 1.9, 1.8, 1.8, 1.0, 9, ["#2f5f33", "#3a6e3a", "#285228", "#356b38"], 0.45, 0.7)
    part("cyl", (0.3, 0.3, 1.2), "#5a4130", loc=(0, 0, 0.9), parent=root, verts=6)
    ground(root, 3.4, 3.0, "#6b5a45", t=0.12)


RICE = {  # state: (soil/water colour, plant colour, height, radius)
    "flooded": ("#7fa9b8", "#9ac37a", 0.05, 0.05), "transplanted": ("#7fa9b8", "#9ccb6a", 0.22, 0.05),
    "green": ("#6a8a45", "#4f9a3c", 0.55, 0.09), "ripe": ("#9a8a45", "#d9b43a", 0.75, 0.09), "stubble": ("#8a7a50", "#c9b27a", 0.12, 0.06),
}


def rice(state):
    def build(root):
        soil, plant, h, r = RICE[state]
        bx(root, 5.4, 5.4, 0.22, 0, 0, -0.02, "#8a7a4a")
        bx(root, 4.9, 4.9, 0.1, 0, 0, 0.18, soil, rot=0)
        n = 10
        pts = [(-2.2 + 4.4 * i / (n - 1), -2.2 + 4.4 * j / (n - 1)) for i in range(n) for j in range(n)]
        if state != "flooded":
            tufts(root, pts, h, r, plant, 4, 0.26)
        else:
            tufts(root, pts[::7], 0.14, 0.04, plant, 4, 0.26)
            disc(root, 1.0, 0.8, -0.8, 0.3, "#d6ecf2")
        return None, None
    return build


def coffee(blossom=False):
    def build(root):
        rnd = random.Random(7)
        for x in (-1.6, 0, 1.6):
            for y in (-1.4, 0, 1.4):
                ball(root, 0.62, x, y, 0.62, "#2f5f2c" if not blossom else "#e9f0e6", 1.0, 1.0, 1.1, verts=8)
                for _ in range(4):
                    ball(root, 0.5, x + rnd.uniform(-.25, .25), y + rnd.uniform(-.25, .25), 0.55 + rnd.uniform(0, .5), "#3f7a3a" if not blossom else "#f4f4ee", verts=6)
                if not blossom:
                    for _ in range(3):
                        ball(root, 0.06, x + rnd.uniform(-.5, .5), y - .5 * rnd.random(), 0.5 + rnd.uniform(0, .6), "#c4302b", verts=4)
        ground(root, 5.0, 4.2, "#8a6a4a", t=0.1)
        return None, None
    return build


def tea(root):
    rnd = random.Random(8)
    for row in range(3):
        y = -1.5 + row * 1.5
        for i in range(8):
            ball(root, 0.5, -2.4 + i * 0.7, y, 0.3, ["#4f8f3a", "#5a9a42", "#488a36"][i % 3], 1.0, 1.0, 0.7, verts=8)
    ground(root, 6.0, 4.6, "#9a7a52", t=0.1)


def sugarcane(root):
    rnd = random.Random(9)
    for i in range(16):
        x, y = rnd.uniform(-0.8, 0.8), rnd.uniform(-0.8, 0.8)
        lean = rnd.uniform(-0.12, 0.12)
        part("cyl", (0.1, 0.1, 3.4), "#b89f4a", loc=(x, y, 1.7), rot=(lean, -lean, 0), parent=root, verts=5)
        for k in range(3):
            a = rnd.uniform(0, 6.28)
            part("box", (0.08, 1.1, 0.02), "#6aa64c", loc=(x + sin(a) * 0.45, y + cos(a) * 0.45, 3.2 + k * 0.1), rot=(radians(-35) * cos(a), radians(35) * sin(a), -a), parent=root)
    ground(root, 2.6, 2.6, "#8a6a4a", t=0.08)


def cassava(root):
    rnd = random.Random(10)
    for i in range(3):
        x, y = rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5)
        part("cyl", (0.07, 0.07, 1.9), "#8a6a50", loc=(x, y, 0.95), rot=(rnd.uniform(-.1, .1), 0, 0), parent=root, verts=5)
        for k in range(7):
            a = 2 * pi * k / 7
            ball(root, 0.3, x + 0.45 * cos(a), y + 0.45 * sin(a), 1.7 + 0.15 * (k % 2), "#5aa045" if k % 2 else "#4a8e3c", 1.0, 0.45, 0.3, verts=5)
    ground(root, 2.4, 2.4, "#9a7a52", t=0.08)


def maize(dry=False):
    def build(root):
        rnd = random.Random(11)
        for i in range(9):
            x, y = (i % 3 - 1) * 0.8 + rnd.uniform(-.1, .1), (i // 3 - 1) * 0.8 + rnd.uniform(-.1, .1)
            part("cyl", (0.07, 0.07, 2.1), "#c9b27a" if dry else "#6aa64c", loc=(x, y, 1.05), parent=root, verts=5)
            for k in range(4):
                a = k * 1.7 + i
                part("box", (0.06, 0.85, 0.02), "#b8a064" if dry else "#5f9a45", loc=(x + sin(a) * 0.3, y + cos(a) * 0.3, 1.1 + 0.28 * k), rot=(radians(-28) * cos(a), radians(28) * sin(a), -a), parent=root)
            part("cone", (0.11, 0.11, 0.4), "#d9c07a" if dry else "#e6d37a", loc=(x + 0.1, y, 1.2), parent=root, verts=5)
        ground(root, 3.0, 3.0, "#8a6a4a", t=0.08)
    return build


def palm(root):
    part("cyl", (0.3, 0.3, 7.0), "#8a7258", loc=(0.4, 0, 3.5), rot=(0, radians(6), 0), parent=root, verts=6, r2=0.6)
    for k in range(9):
        a = 2 * pi * k / 9
        part("box", (0.55, 3.6, 0.05), "#4f8a3c", loc=(0.8 + 1.4 * sin(a), 1.4 * cos(a), 7.0), rot=(radians(-38) * cos(a) + radians(0), radians(38) * sin(a), -a), parent=root)
    for k in range(3):
        ball(root, 0.2, 0.8 + 0.3 * k - 0.3, 0.2, 6.6, "#9a7a3a", verts=6)


def banana(root):
    rnd = random.Random(12)
    part("cyl", (0.34, 0.34, 2.4), "#9bbf6a", loc=(0, 0, 1.2), parent=root, verts=6, r2=0.7)
    for k in range(6):
        a = 2 * pi * k / 6 + 0.3
        part("box", (0.75, 2.3, 0.03), "#5fa545" if k % 2 else "#6ab04c", loc=(sin(a) * 1.0, cos(a) * 1.0, 2.7), rot=(radians(-42) * cos(a), radians(42) * sin(a), -a), parent=root)
    part("cyl", (0.2, 0.2, 0.7), "#c8d04a", loc=(0.3, -0.3, 1.8), rot=(0.4, 0, 0), parent=root, verts=5)


def fruit(col):
    def build(root):
        rnd = random.Random(13)
        part("cyl", (0.3, 0.3, 2.0), "#6b4f35", loc=(0, 0, 1.0), parent=root, verts=6, r2=0.6)
        blobs(root, rnd, 0, 0, 3.0, 2.2, 2.2, 1.9, 8, GREEN, 0.5, 0.7)
        for _ in range(9):
            a, h = rnd.uniform(0, 6.28), rnd.uniform(2.2, 3.7)
            ball(root, 0.17, 1.7 * cos(a) * rnd.uniform(.5, 1), 1.7 * sin(a) * rnd.uniform(.5, 1) - 0.6, h, col, verts=6)
    return build


def vegetables(root):
    for i, c in enumerate(["#4f9a3c", "#7ab648", "#3f8a3a"]):
        bx(root, 4.2, 1.0, 0.18, 0, -1.4 + i * 1.4, 0, "#8a6a4a")
        tufts(root, [(-1.8 + 0.4 * k, -1.4 + i * 1.4) for k in range(10)], 0.34, 0.2, c, 5, 0.18)


def street_tree(root):
    rnd = random.Random(14)
    part("cyl", (0.34, 0.34, 3.0), "#7a6450", loc=(0, 0, 1.5), parent=root, verts=6, r2=0.6)
    blobs(root, rnd, 0, 0, 4.4, 2.2, 2.2, 1.7, 9, ["#4f8a3c", "#5c9845", "#47803a", "#558f3e"], 0.5, 0.72)


def landmark_tree(root):
    rnd = random.Random(15)
    part("cyl", (1.3, 1.3, 4.0), "#8a7258", loc=(0, 0, 2.0), parent=root, verts=8, r2=0.7)
    for k in range(9):  # aerial roots skirt
        a = 2 * pi * k / 9
        part("cyl", (0.12, 0.12, 3.6), "#8a7258", loc=(2.0 * cos(a), 2.0 * sin(a), 1.8), rot=(radians(sin(a) * 9), radians(-cos(a) * 9), 0), parent=root, verts=4)
    blobs(root, rnd, 0, 0, 6.8, 4.6, 4.6, 2.4, 12, ["#3f7a3a", "#4a8a3c", "#356b38", "#558f3e"], 0.5, 0.75)


def blossom(cols):
    def build(root):
        rnd = random.Random(16)
        part("cyl", (0.3, 0.3, 2.8), "#6b4f35", loc=(0, 0, 1.4), parent=root, verts=6, r2=0.6)
        for s in (-1, 1):
            part("cyl", (0.1, 0.1, 1.6), "#6b4f35", loc=(s * 0.5, 0, 2.8), rot=(0, radians(s * 35), 0), parent=root, verts=4)
        blobs(root, rnd, 0, 0, 4.2, 2.2, 2.2, 1.7, 10, cols, 0.5, 0.75)
    return build


def fields_gold(root):
    cols = ["#d9b43a", "#c9a232", "#e0c24a"]
    for i in range(4):
        w = 6.0 - i * 0.9
        y = -1.8 + i * 1.3
        bx(root, w, 1.6, 0.3, 0, y, i * 0.55, "#8a7a4a")
        bx(root, w - 0.3, 1.3, 0.18, 0, y - 0.1, i * 0.55 + 0.3, cols[i % 3])
        tufts(root, [(-w / 2 + 0.5 + 0.4 * k, y - 0.1) for k in range(int(w / 0.4) - 2)], 0.45, 0.14, "#d9b43a", 4, i * 0.55 + 0.45)


# =========================================================== sacred places ==========================================
def win(root, x, y, z, w, h, night, col="#3a3d42"):
    return bx(root, w, 0.06, h, x, y, z, LIT if night else col, emit=night)


def both(fn):
    return [lambda root, f=fn: (f(root, False), (None, None))[1], lambda root, f=fn: (f(root, True), (None, None))[1]]


def steps(root, w, d, z0, n=2, col=STONE):
    for i in range(n):
        bx(root, w + 0.6 * (n - i), d + 0.6 * (n - i), 0.25, 0, 0, z0 + 0.25 * i, col)


def pagoda(root, night):
    steps(root, 8, 5.5, 0, 2, "#b8b2a4")
    bx(root, 7, 4.6, 3.0, 0, 0, 0.5, "#e8c870")
    for x in (-2.4, 0, 2.4):
        bx(root, 1.0, 0.1, 2.2, x, -2.3, 0.5, "#7a3a2a")
    for x in (-3.4, -1.2, 1.2, 3.4):
        bx(root, 0.28, 0.28, 3.0, x, -2.4, 0.5, RED)
    roof(root, 7, 4.6, 1.7, 3.5, ROOF, 0.9, curl=0.45)
    roof(root, 4.5, 3.0, 1.3, 5.2, ROOF, 0.7, curl=0.4)
    for sx in (-1, 1):  # dragon ridge finials
        part("cone", (0.3, 0.3, 0.7), GOLD, loc=(sx * 3.9, 0, 5.4), rot=(0, radians(sx * 40), 0), parent=root, verts=5)
    ball(root, 0.22, 0, 0, 7.0, GOLD, verts=6)
    for k, s in enumerate((1.3, 1.1, 0.9)):  # stupa tower beside the hall
        bx(root, s, s, 1.0, 5.6, 0.8, 0.0 + k * 1.15, WHITE)
        roof(root, s, s, 0.4, 1.0 + k * 1.15, ROOF, 0.25, hip=True)
    if night:
        for x in (-2.4, 0, 2.4):
            bx(root, 0.9, 0.08, 1.9, x, -2.36, 0.6, LIT, emit=True)
        for x in (-3.4, 3.4):
            ball(root, 0.22, x, -2.7, 2.6, "#ff5a3a", emit=True)


def pagoda_small(root, night):
    steps(root, 5, 3.6, 0, 1, "#b8b2a4")
    bx(root, 4.2, 3.0, 2.5, 0, 0, 0.25, "#e8c870")
    win(root, 0, -1.55, 0.6, 1.2, 1.7, night, "#7a3a2a")
    for x in (-1.8, 1.8):
        bx(root, 0.22, 0.22, 2.5, x, -1.6, 0.25, RED)
    roof(root, 4.2, 3.0, 1.4, 2.75, ROOF, 0.7, curl=0.35)
    ball(root, 0.16, 0, 0, 4.3, GOLD, verts=6)


def dinh(root, night):
    steps(root, 7.4, 5.0, 0, 2, "#a8a294")
    for x in (-3.0, -1.0, 1.0, 3.0):
        bx(root, 0.3, 0.3, 2.4, x, -2.2, 0.5, WOOD)
        bx(root, 0.3, 0.3, 2.4, x, 2.0, 0.5, WOOD)
    bx(root, 7.0, 4.2, 2.4, 0, 0, 0.5, "#4a3a2e")
    bx(root, 4.0, 0.08, 2.0, 0, -2.12, 0.5, "#2a1f18" if not night else "#c9822a", emit=night)
    roof(root, 7.0, 4.4, 2.6, 2.9, ROOF2, 1.2, curl=0.5)
    bx(root, 7.4, 0.35, 0.4, 0, 0, 5.45, "#5a3526")
    for sx in (-1, 1):
        part("cone", (0.3, 0.3, 0.9), "#5a3526", loc=(sx * 4.1, 0, 5.6), rot=(0, radians(sx * 35), 0), parent=root, verts=5)


def temple(root, night):
    steps(root, 6.6, 6.0, 0, 2, "#a8a294")
    bx(root, 4.6, 4.0, 2.6, 0, 0.4, 0.5, "#c9482e")
    win(root, 0, -1.6, 0.6, 1.4, 2.0, night, "#3a1f18")
    roof(root, 4.8, 4.2, 1.7, 3.1, ROOF, 0.9, curl=0.45)
    roof(root, 3.0, 2.8, 1.3, 4.9, ROOF, 0.7, curl=0.4)
    for x in (-2.2, 2.2):  # gate pillars in front
        bx(root, 0.5, 0.5, 3.4, x, -2.6, 0.5, "#d9d2c0")
        part("cone", (0.5, 0.5, 0.5), GOLD, loc=(x, -2.6, 4.15), parent=root, verts=4, r2=0.3)
    bx(root, 4.6, 0.3, 0.4, 0, -2.6, 3.2, RED)


def shrine(root, night):
    bx(root, 2.8, 2.8, 0.3, 0, 0, 0, "#a8a294")
    bx(root, 2.0, 1.6, 1.6, 0, 0, 0.3, "#c9482e")
    win(root, 0, -0.82, 0.6, 0.8, 1.0, night, "#2a1f18")
    roof(root, 2.0, 1.6, 0.9, 1.9, ROOF, 0.5, curl=0.28)
    ball(root, 0.1, 0, 0, 2.95, GOLD, verts=5)
    if night:
        ball(root, 0.14, 1.1, -1.2, 1.2, "#ff5a3a", emit=True)


def family_hall(root, night):
    steps(root, 7.0, 4.6, 0, 1, "#b8b2a4")
    bx(root, 6.4, 3.6, 2.6, 0, 0, 0.25, "#d9c8a0")
    for x in (-2.0, 0, 2.0):
        win(root, x, -1.83, 0.7, 1.2, 1.6, night, "#5a3526")
    roof(root, 6.4, 3.6, 1.9, 2.85, ROOF, 0.8, curl=0.3)
    bx(root, 6.9, 0.3, 0.3, 0, 0, 4.7, "#5a3526")
    bx(root, 1.6, 0.1, 0.6, 0, -1.9, 2.3, GOLD)


def assembly_hall(root, night):
    steps(root, 6.8, 5.0, 0, 2, "#b8b2a4")
    bx(root, 6.0, 4.0, 2.8, 0, 0, 0.5, "#b8322a")
    for x in (-2.0, 0, 2.0):
        win(root, x, -2.03, 0.8, 1.2, 1.8, night, "#e0b66a")
    roof(root, 6.0, 4.0, 1.8, 3.3, "#2f7a5a", 1.0, curl=0.7)
    roof(root, 3.6, 2.6, 1.3, 5.1, "#2f7a5a", 0.8, curl=0.6)
    bx(root, 6.6, 0.3, 0.35, 0, 0, 6.35, GOLD)
    for sx in (-1, 1):
        part("cone", (0.3, 0.3, 0.9), GOLD, loc=(sx * 3.6, 0, 6.6), rot=(0, radians(sx * 35), 0), parent=root, verts=5)


def church(root, night):
    bx(root, 4.2, 7.0, 4.2, 0.0, 0.8, 0, "#f1ece0")  # nave, gable to the camera
    poly(root, [(-2.1, 4.2), (2.1, 4.2), (0, 6.0)], -2.7, -2.6, "#f1ece0")
    roof(root, 7.0, 4.2, 1.8, 4.2, "#8a4a34", 0.15, ridge=3.5, y=0.8, turn=True)
    bx(root, 1.8, 1.8, 5.4, 0, -3.1, 0, "#e8dfce")  # bell tower
    part("cone", (2.0, 2.0, 3.0), "#5a4a40", loc=(0, -3.1, 6.9), parent=root, verts=4, r2=0.05, rot=(0, 0, radians(45)))
    bx(root, 0.1, 1.1, 0.1, 0, -3.1, 9.0, WHITE)
    bx(root, 0.1, 0.1, 0.1, 0, -3.1, 9.0, WHITE)
    bx(root, 0.6, 0.12, 0.1, 0, -3.1, 9.45, WHITE)
    bx(root, 0.1, 0.12, 0.8, 0, -3.1, 9.15, WHITE)
    win(root, 0, -4.0, 0.2, 1.2, 2.2, night, "#7a8aa0")
    for y in (-0.4, 1.4, 3.0):
        win(root, 2.15, y, 1.5, 0.06, 1.7, night, "#7a8aa0")


def church_small(root, night):
    bx(root, 3.0, 4.6, 2.8, 0, 0.6, 0, "#f1ece0")
    roof(root, 4.6, 3.0, 1.3, 2.8, "#8a4a34", 0.15, ridge=2.3, y=0.6, turn=True)
    bx(root, 1.1, 1.1, 3.6, 0, -2.0, 0, "#e8dfce")
    part("cone", (1.2, 1.2, 1.6), "#5a4a40", loc=(0, -2.0, 4.4), parent=root, verts=4, r2=0.05, rot=(0, 0, radians(45)))
    bx(root, 0.07, 0.07, 0.7, 0, -2.0, 5.2, WHITE)
    bx(root, 0.4, 0.07, 0.07, 0, -2.0, 5.55, WHITE)
    win(root, 0, -2.58, 0.15, 0.8, 1.6, night, "#7a8aa0")


def caodai(root, night):
    bx(root, 6.8, 3.4, 3.6, 0, 0, 0, "#f3e3a0")
    bx(root, 6.4, 0.1, 0.2, 0, -1.75, 3.6, "#e07a8a")
    win(root, 0, -1.74, 0.4, 1.6, 2.2, night, "#7a4a8a")
    for x in (-2.6, 2.6):  # twin towers
        bx(root, 1.4, 1.4, 6.5, x, -0.6, 0, "#f3e3a0")
        bx(root, 1.6, 1.6, 0.2, x, -0.6, 3.2, "#e07a8a")
        part("cone", (1.5, 1.5, 3.6), "#e8c24a", loc=(x, -0.6, 8.3), parent=root, verts=8, r2=0.06)
        part("cone", (1.2, 1.2, 0.9), "#e07a8a", loc=(x, -0.6, 6.9), parent=root, verts=8, r2=0.8)
    part("cone", (2.6, 2.6, 2.4), "#e8c24a", loc=(0, 0, 4.9), parent=root, verts=8, r2=0.1)
    ball(root, 0.5, 0, -0.5, 4.2, "#ffffff", 1.0, 0.25, 0.8)  # the divine eye
    ball(root, 0.2, 0, -0.7, 4.2, "#2a3a6a", 1.0, 0.3, 1.0, emit=night)


def mosque(root, night):
    bx(root, 4.6, 4.6, 3.0, 0, 0, 0, "#f1f0e6")
    part("sph", (3.8, 3.8, 3.2), "#2f8a6a", loc=(0, 0, 3.0), parent=root, verts=12)
    cy(root, 0.14, 0.9, 0, 0, 4.4, GOLD, 6)
    ball(root, 0.14, 0, 0, 5.4, GOLD, verts=6)
    cy(root, 0.5, 6.0, 3.2, 0.6, 0, "#f1f0e6", 8)
    cy(root, 0.65, 0.3, 3.2, 0.6, 4.4, "#2f8a6a", 8)
    part("cone", (1.1, 1.1, 1.4), "#2f8a6a", loc=(3.2, 0.6, 6.7), parent=root, verts=8, r2=0.05)
    win(root, 0, -2.32, 0.3, 1.0, 2.0, night, "#2f5a8a")
    for x in (-1.5, 1.5):
        win(root, x, -2.32, 0.8, 0.7, 1.3, night, "#2f5a8a")


def hindu_temple(root, night):
    bx(root, 6.0, 5.0, 0.4, 0, 0, 0, "#a8a294")
    for i in range(5):
        s = 1 - i * 0.17
        bx(root, 4.0 * s, 3.2 * s, 1.15, 0, 0, 0.4 + i * 1.1, ["#c9482e", "#c9482e", "#d9a43a", "#c9482e", "#d9a43a"][i])
        bx(root, 4.15 * s, 3.35 * s, 0.14, 0, 0, 1.55 + i * 1.1, "#e8d8b0")
    part("cone", (1.2, 1.2, 1.5), "#d9a43a", loc=(0, 0, 6.4), parent=root, verts=6, r2=0.08)
    win(root, 0, -1.62, 0.5, 0.9, 1.4, night, "#2a1f18")
    for x in (-2.4, 2.4):
        bx(root, 0.7, 0.7, 1.4, x, -1.8, 0.4, "#c9482e")


def lighthouse(root, night):
    part("cyl", (2.2, 2.2, 1.6), "#a8a294", loc=(0, 0, 0.8), parent=root, verts=10, r2=1.6)
    for i, c in enumerate([WHITE, RED, WHITE, RED]):
        cy(root, 1.0 - i * 0.07, 3.0, 0, 0, 1.4 + i * 3.0, c, 10, r2=0.93 - i * 0.07)
    bx(root, 2.0, 2.0, 0.2, 0, 0, 13.4, "#3a3d42")
    part("cyl", (1.4, 1.4, 1.5), "#d8f0f4" if not night else LIT, loc=(0, 0, 14.35), parent=root, verts=10, emit=night, alpha=1.0 if night else 0.8)
    part("cone", (1.8, 1.8, 1.0), RED, loc=(0, 0, 15.6), parent=root, verts=10, r2=0.1)


def waterfall(root, night):
    rnd = random.Random(21)
    for i in range(7):
        ball(root, 1.4 - 0.05 * i, -3.0 + i * 1.0, 2.2 + rnd.uniform(-.3, .3), 3.2 - abs(i - 3) * 0.2, ["#7a766c", "#6a665c", "#8a8678"][i % 3], 1.0, 0.9, 1.5, verts=7)
    bx(root, 3.6, 2.0, 5.0, 0, 2.6, 0, "#7a766c")
    poly(root, [(-1.0, 4.0), (1.0, 4.0), (1.3, 0.3), (-1.3, 0.3)], 0.55, 0.62, "#e9f6fa")
    poly(root, [(-0.5, 4.0), (-0.3, 0.3), (-0.8, 0.3)], 0.5, 0.56, "#c8e4ee")
    disc(root, 1.0, 0, 0, 0.3, "#6aa8c0")
    part("cyl", (4.4, 3.0, 0.12), "#4f9ab5", loc=(0, -0.6, 0.06), parent=root, verts=14)
    for x in (-2.0, 1.8):
        ball(root, 0.35, x, -1.4, 0.2, "#e6f4f8", 1.0, 0.8, 0.5)


def martyrs_cemetery(root, night):
    bx(root, 8, 6.5, 0.2, 0, 0.3, 0, "#b8b2a4")
    bx(root, 0.5, 0.5, 3.0, 0, 1.6, 0.2, "#c8c0b0")  # obelisk
    part("cone", (0.5, 0.5, 0.7), "#c8c0b0", loc=(0, 1.6, 3.55), parent=root, verts=4, r2=0.05, rot=(0, 0, radians(45)))
    poly(root, [(0, 0), (0.9, 0.3), (0, 0.6)], -0.1, 0.0, "#d83a2a", x=0.0, z=3.6)  # a flag on it
    for r in range(3):
        for k in range(9):
            if abs(k - 4) < 1 and r == 0:
                continue
            bx(root, 0.4, 0.3, 0.55, -3.0 + k * 0.75, -0.6 - r * 1.1, 0.2, "#e9e4d6")
            part("cone", (0.4, 0.3, 0.2), "#e9e4d6", loc=(-3.0 + k * 0.75, -0.6 - r * 1.1, 0.85), parent=root, verts=4, r2=0.1, rot=(0, 0, radians(45)))
    for x in (-3.4, 3.4):  # gate posts at the front
        bx(root, 0.5, 0.5, 1.8, x, -3.2, 0.2, "#d9d2c0")


def royal_tomb(root, night):
    bx(root, 8.0, 7.0, 0.5, 0, 0, 0, "#a8a294")
    for x in (-2.0, 2.0):  # mandarin statues
        bx(root, 0.5, 0.4, 1.4, x, -2.0, 0.5, "#8a8678")
        ball(root, 0.22, x, -2.0, 2.05, "#8a8678", verts=6)
    for x in (-3.0, 3.0):
        bx(root, 0.7, 0.4, 0.8, x, -2.0, 0.5, "#8a8678")  # stone horses (blocks)
    for x in (-1.6, 1.6):
        bx(root, 0.3, 0.3, 2.4, x, 0.4, 0.5, WOOD)
    bx(root, 3.6, 2.8, 0.2, 0, 0.8, 0.5, "#6a665c")
    bx(root, 0.9, 0.2, 2.0, 0, 0.8, 0.7, "#2a2622")  # stele
    roof(root, 3.0, 2.2, 1.2, 2.9, "#c9a232", 0.7, hip=True, curl=0.3, y=0.8)
    bx(root, 8.4, 0.3, 1.2, 0, 3.5, 0, "#b8b2a4")


def flag_tower(root, night):
    for i in range(3):
        bx(root, 5.0 - i * 1.0, 5.0 - i * 1.0, 1.1, 0, 0, i * 1.1, "#b89a6a")
    part("cyl", (2.0, 2.0, 5.0), "#b89a6a", loc=(0, 0, 5.9), parent=root, verts=8, r2=1.7)
    part("cyl", (2.6, 2.6, 0.3), "#8a7258", loc=(0, 0, 8.5), parent=root, verts=8)
    part("cyl", (1.6, 1.6, 4.5), "#c9a97a", loc=(0, 0, 10.8), parent=root, verts=8, r2=1.1)
    win(root, 0, -1.0, 6.0, 0.5, 0.9, night, "#2a2622")
    cy(root, 0.06, 4.0, 0, 0, 13.0, "#8a8678", 5)
    poly(root, [(0, 0), (2.6, 0), (2.6, 1.6), (0, 1.6)], -0.03, 0.03, "#d3262a", z=15.2)
    part("cone", (0.7, 0.04, 0.7), "#f4d03a", loc=(1.3, -0.04, 16.0), rot=(radians(90), 0, 0), parent=root, verts=5, r2=0.1)


def old_house(root, night):
    bx(root, 6.0, 4.2, 0.4, 0, 0, 0, "#9a8a70")
    bx(root, 5.2, 3.4, 2.4, 0, 0, 0.4, "#8a6a48")
    for x in (-1.8, -0.6, 0.6, 1.8):
        bx(root, 0.2, 0.2, 2.4, x, -1.8, 0.4, WOOD)
    bx(root, 1.0, 0.06, 1.8, 0, -1.72, 0.4, "#3a2a20" if not night else LIT, emit=night)
    for x in (-1.8, 1.8):
        win(root, x, -1.72, 0.9, 0.7, 1.0, night, "#3a2a20")
    roof(root, 5.2, 3.4, 1.6, 2.8, "#7d4a35", 0.9, hip=True, curl=0.2)


def well(root, night):
    cy(root, 0.8, 0.9, 0, 0, 0, "#a8a294", 12)
    cy(root, 0.6, 0.06, 0, 0, 0.88, "#2a4a5a", 12)
    for x in (-0.7, 0.7):
        bx(root, 0.12, 0.12, 2.0, x, 0, 0.9, WOOD)
    bx(root, 1.6, 0.14, 0.14, 0, 0, 2.8, WOOD)
    roof(root, 1.2, 1.4, 0.55, 2.9, ROOF, 0.3, curl=0.0)
    cy(root, 0.14, 0.3, 0.3, 0, 1.4, "#6a4426", 6)


# =========================================================== crafts, fire, reef =====================================
def stationed(setup, frames=2):
    def build(root):
        pose = setup(root)

        def p(fi, nf):
            if pose:
                pose(fi)
        return p, None
    return build


def swing(arm, a=40):
    return lambda fi: setattr(arm, "rotation_euler", (radians(-a if fi % 2 == 0 else -5), 0, 0))


def artisan(root):
    ground(root, 3.2, 2.4, "#a89a7a", t=0.06)
    for i in range(4):  # a basket taking shape, bamboo strips beside it
        cy(root, 0.5 - 0.02 * i, 0.12, 0.9, -0.2, 0.05 + 0.13 * i, "#d9b45a", 10, r2=0.52 - 0.02 * i)
    for k in range(5):
        bx(root, 0.04, 1.4, 0.03, -1.2 + 0.1 * k, 0.5, 0.05, "#c9a85a")
    return swing(man(root, -0.2, -0.2, "#7a5a3a"), 25)


def carpenter(root):
    ground(root, 3.4, 2.4, "#a89a7a", t=0.06)
    bx(root, 2.0, 0.7, 0.7, 0.3, 0, 0.05, WOOD)
    bx(root, 1.8, 0.3, 0.08, 0.3, 0, 0.75, "#d9b87a")
    for k in range(3):
        bx(root, 1.6, 0.18, 0.05, -1.2, 0.8 + 0.0, 0.05 + 0.06 * k, "#c9a06a")
    return swing(man(root, -0.5, -0.7, "#2f5a8a", hat="#e3cf8a"), 35)


def cook(root):
    ground(root, 3.0, 2.4, "#a89a7a", t=0.06)
    cy(root, 0.6, 0.7, 0.4, 0, 0.05, "#3a3d42", 10, r2=0.5)
    cy(root, 0.5, 0.05, 0.4, 0, 0.75, "#8a6a30", 10)
    for k in range(3):
        ball(root, 0.2 + 0.07 * k, 0.4 + 0.1 * k, 0.1, 1.1 + 0.4 * k, "#f4f4f4", 1, 1, 0.7, verts=6)
    bx(root, 0.9, 0.5, 0.3, -0.7, -0.3, 0.0, "#c9482e")
    return swing(man(root, -0.9, 0.2, "#c9482e"), 30)


def incense(root):
    ground(root, 3.6, 3.0, "#a89a7a", t=0.06)
    for k in range(40):  # a fan of drying incense sticks, red and yellow
        a = radians(-80 + 160 * k / 39)
        part("box", (0.03, 1.5, 0.02), "#c4302b" if k % 3 else "#e0b030", loc=(0.9 * sin(a) + 0.2, 0.6 * cos(a), 0.06), rot=(0, 0, -a), parent=root)
    return swing(man(root, -1.2, -0.9, "#e0b030"), 20)


def kiln(root):
    ground(root, 3.4, 3.4, "#8a7a5a", t=0.06)
    part("sph", (2.6, 2.6, 2.4), "#a8512f", loc=(0, 0, 0.8), parent=root, verts=12)
    bx(root, 2.6, 2.6, 0.8, 0, 0, 0, "#a8512f")
    cy(root, 0.3, 2.4, 0.6, 0.5, 1.6, "#7d4a35", 8)
    bx(root, 0.8, 0.06, 0.6, 0, -1.28, 0.2, "#ff9a3c", emit=True)
    for k in range(6):
        bx(root, 0.4, 0.3, 0.2, -1.1 + 0.4 * k, -1.9, 0.0, "#c9622e")
    return None


def loom(root):
    ground(root, 3.2, 2.8, "#a89a7a", t=0.06)
    for sx in (-1, 1):
        bx(root, 0.12, 0.12, 1.6, sx * 0.9, 0, 0, WOOD)
        bx(root, 0.12, 1.6, 0.12, sx * 0.9, 0, 0.5, WOOD)
    bx(root, 1.8, 0.1, 0.1, 0, -0.7, 1.55, WOOD)
    bx(root, 1.7, 1.4, 0.03, 0, 0.1, 0.9, "#c92a5a")
    bx(root, 1.7, 0.1, 0.5, 0, -0.7, 0.2, "#e8d8b0")
    return swing(man(root, 0, -1.1, "#2f6a8a", hat=None), 20)


def potter(root):
    ground(root, 3.2, 2.6, "#a89a7a", t=0.06)
    cy(root, 0.5, 0.4, 0.3, 0, 0.0, "#6a4426", 10)
    cy(root, 0.38, 0.06, 0.3, 0, 0.42, "#8a6a4a", 10)
    ball(root, 0.22, 0.3, 0, 0.68, "#c9622e", 1, 1, 1.1)
    for k, (x, y) in enumerate([(-1.0, 0.5), (-1.3, -0.1), (-0.8, -0.6), (-1.5, 0.6)]):
        ball(root, 0.28 + 0.04 * (k % 2), x, y, 0.3, "#c9622e", 1, 1, 1.1, verts=7)
    return swing(man(root, 0.3, -0.8, "#8a5a3a"), 15)


def smith(root):
    ground(root, 3.2, 2.6, "#7a6a52", t=0.06)
    bx(root, 0.5, 0.3, 0.7, 0.3, 0, 0.0, "#2a2622")
    bx(root, 0.9, 0.24, 0.16, 0.3, 0, 0.7, "#3a3d42")
    bx(root, 0.4, 0.15, 0.06, 0.4, 0, 0.88, "#ff7a2a", emit=True)
    bx(root, 1.0, 0.9, 0.7, -1.1, 0.5, 0.0, "#5a4a42")
    bx(root, 0.7, 0.5, 0.12, -1.1, 0.5, 0.7, "#ff9a3c", emit=True)
    return swing(man(root, 0.2, -0.7, "#5a3a2a", hat=None), 50)


def fire(seed):
    def build(root):
        rnd = random.Random(seed)
        for i in range(4):
            a = rnd.uniform(0, 6.28)
            x, y = 0.25 * cos(a) * (i > 0), 0.25 * sin(a) * (i > 0)
            h = rnd.uniform(0.9, 1.6) * (1.0 if i else 1.4)
            part("cone", (0.5, 0.4, h), "#ff5a1a", loc=(x, y, h / 2), parent=root, verts=6, r2=0.05, emit=True)
            part("cone", (0.3, 0.25, h * 0.65), "#ffc23a", loc=(x, y - 0.03, h * 0.33), parent=root, verts=6, r2=0.05, emit=True)
        part("cyl", (1.2, 0.9, 0.08), "#2a2622", loc=(0, 0, 0.04), parent=root, verts=10)
    return build


def smoke(root):
    for k, (x, y, z, r, c) in enumerate([(0, 0, 0.4, 0.55, "#8a8a8a"), (0.15, 0, 1.2, 0.7, "#9a9a9a"), (-0.1, 0.1, 2.1, 0.85, "#aaaaaa"), (0.25, 0, 3.1, 0.95, "#b8b8b8"), (0.1, 0, 4.2, 1.05, "#c4c4c4")]):
        ball(root, r, x, y, z, c, verts=8, alpha=0.8) if False else part("sph", (2 * r, 2 * r, 1.7 * r), c, loc=(x, y, z), parent=root, verts=8, alpha=0.85)


def coral(root):
    cols = ["#e0507a", "#f09a3a", "#a05acb", "#e8c84a"]
    part("cyl", (2.6, 2.2, 0.2), "#c9b88a", loc=(0, 0, 0.1), parent=root, verts=14)
    for k in range(14):
        a = 2 * pi * k / 14
        r = 0.7 + 0.35 * (k % 3)
        c = cols[k % 4]
        part("cyl", (0.28, 0.28, 0.9 + 0.2 * (k % 2)), c, loc=(r * 0.8 * cos(a), r * 0.6 * sin(a), 0.6), rot=(radians(sin(a) * 25), radians(-cos(a) * 25), 0), parent=root, verts=5, r2=0.6)
    ball(root, 0.5, 0.1, 0, 0.5, "#f0a0b0", 1, 1, 0.8, verts=8)


def seagrass(root):
    rnd = random.Random(22)
    pts = [(rnd.uniform(-0.7, 0.7), rnd.uniform(-0.5, 0.5), rnd.uniform(0.6, 1.2)) for _ in range(18)]
    tufts(root, pts, 1.0, 0.05, "#3f9a52", 3, 0.0, jit=0.1)
    tufts(root, pts[::2], 0.8, 0.05, "#58b06a", 3, 0.0, jit=-0.12)


# =========================================================== road signs (QCVN 41:2019 shapes and colours) ============
SR, SB, SY = "#d3262a", "#1f5fa8", "#f4c20d"


def post(root, h=2.6, w=1.0):
    cy(root, 0.045, h, 0, 0.1, 0, "#8a8e93", 6)
    cy(root, 0.2, 0.05, 0, 0.1, 0, "#6a6e73", 8)


def sign_prohibit(v):
    def build(root):
        post(root)
        z, r = 2.25, 0.4
        if v == 0:   # cấm đi ngược chiều: red disc, white bar
            disc(root, r, 0, 0, z, SR)
            bx(root, 0.56, 0.05, 0.14, 0, -0.04, z - 0.07, "#ffffff")
        elif v == 1:  # cấm đỗ xe: blue disc, red ring, one red slash
            disc(root, r, 0, 0, z, SR)
            disc(root, r - 0.07, 0, -0.01, z, SB)
            bx(root, 0.07, 0.04, 0.66, 0, -0.04, z - 0.33, SR, rot=0).rotation_euler = (0, radians(45), 0)
        elif v == 2:  # cấm dừng xe: blue disc, red ring, red cross
            disc(root, r, 0, 0, z, SR)
            disc(root, r - 0.07, 0, -0.01, z, SB)
            for a in (45, -45):
                bx(root, 0.07, 0.04, 0.66, 0, -0.04, z - 0.33, SR).rotation_euler = (0, radians(a), 0)
        else:        # tốc độ tối đa: white disc, red ring, a bar standing for the figure
            disc(root, r, 0, 0, z, SR)
            disc(root, r - 0.07, 0, -0.01, z, "#ffffff")
            bx(root, 0.07, 0.04, 0.3, -0.07, -0.04, z - 0.15, "#1a1a1a")
            bx(root, 0.07, 0.04, 0.3, 0.07, -0.04, z - 0.15, "#1a1a1a")
        return None, None
    return build


def sign_warn(v):
    def build(root):
        post(root)
        z = 2.0
        tri = [(-0.5, -0.04), (0.5, -0.04), (0, 0.84)]
        poly(root, tri, -0.04, 0.0, SR, z=z)  # red border
        poly(root, [(-0.38, 0.03), (0.38, 0.03), (0, 0.67)], -0.05, 0.0, SY, z=z)
        if v == 0:   # general warning: an exclamation mark
            bx(root, 0.07, 0.04, 0.3, 0, -0.06, z + 0.26, "#1a1a1a")
            bx(root, 0.07, 0.04, 0.07, 0, -0.06, z + 0.15, "#1a1a1a")
        elif v == 1:  # crossroads
            bx(root, 0.07, 0.04, 0.4, 0, -0.06, z + 0.17, "#1a1a1a")
            bx(root, 0.4, 0.04, 0.07, 0, -0.06, z + 0.33, "#1a1a1a")
        else:        # T-junction
            bx(root, 0.07, 0.04, 0.4, 0, -0.06, z + 0.17, "#1a1a1a")
            bx(root, 0.4, 0.04, 0.07, 0, -0.06, z + 0.37, "#1a1a1a")
        return None, None
    return build


def arrow(root, kind, z, col="#ffffff", s=1.0, y=-0.05):
    if kind == "up":
        bx(root, 0.1 * s, 0.04, 0.34 * s, 0, y, z - 0.25 * s, col)
        poly(root, [(-0.2 * s, 0.0), (0.2 * s, 0.0), (0, 0.24 * s)], y, y + 0.04, col, z=z + 0.07 * s)
    else:
        sg = 1 if kind == "right" else -1
        bx(root, 0.34 * s, 0.04, 0.1 * s, -sg * 0.1 * s, y, z - 0.05 * s, col)
        poly(root, [(0, -0.2 * s), (0, 0.2 * s), (sg * 0.24 * s, 0)], y, y + 0.04, col, x=sg * 0.07 * s, z=z)


def sign_mandatory(v):
    def build(root):
        post(root)
        z = 2.25
        disc(root, 0.4, 0, 0, z, SB)
        arrow(root, ["up", "right", "left"][v], z, s=1.4)
        return None, None
    return build


def sign_indicate(v):
    def build(root):
        post(root)
        z = 2.25
        bx(root, 0.8, 0.05, 0.8, 0, 0, z - 0.4, "#ffffff")
        bx(root, 0.72, 0.05, 0.72, 0, -0.01, z - 0.36, SB)
        if v == 0:   # chỉ dẫn hướng đi: one-way arrow
            arrow(root, "up", z, s=1.7)
        else:        # parking: a P built of bars (no lettering in the 2D sheet)
            bx(root, 0.1, 0.04, 0.5, -0.12, -0.06, z - 0.5 + 0.1, "#ffffff")
            disc(root, 0.13, 0.04, -0.06, z - 0.12, "#ffffff", t=0.04)
            disc(root, 0.06, 0.04, -0.075, z - 0.12, SB, t=0.04)
        return None, None
    return build


def sign_street(root):  # the blue street-name plate on its bracket, a white bar standing for the text
    post(root, 2.8)
    bx(root, 1.5, 0.05, 0.4, 0, 0, 2.15, "#ffffff")
    bx(root, 1.44, 0.05, 0.34, 0, -0.01, 2.18, SB)
    bx(root, 1.0, 0.04, 0.07, 0, -0.06, 2.32, "#ffffff")
    bx(root, 0.55, 0.04, 0.05, 0, -0.06, 2.2, "#ffffff")
    return None, None


def sign_ql(root):  # national-road shield (quốc lộ): blue shield, white rim, "QL" and a bar for the number
    post(root, 2.9)
    sh = [(-0.4, 0.34), (0.4, 0.34), (0.4, -0.05), (0, -0.46), (-0.4, -0.05)]
    poly(root, sh, -0.03, 0.01, "#ffffff", z=2.3)
    poly(root, [(x * 0.88, z * 0.88 - 0.01) for x, z in sh], -0.05, 0.0, SB, z=2.3)
    for k, ch in enumerate("QL"):
        t = bpy.data.curves.new("t", "FONT")
        t.body = ch
        t.size = 0.3
        t.align_x = "CENTER"
        o = bpy.data.objects.new("t", t)
        COLL.objects.link(o)
        o.parent = root
        o.location = (-0.12 + 0.24 * k, -0.07, 2.42)
        o.rotation_euler = (radians(90), 0, 0)
        o.data.materials.append(mat("#ffffff"))
    bx(root, 0.5, 0.04, 0.07, 0, -0.06, 2.3, "#ffffff")
    return None, None


# --- the kinds ------------------------------------------------------------------------------------------------------
def k(id, build, span, cls="prop", n=1, f=1, fps=1, variants=(), shadow=None):
    return dict(id=id, cls=cls, build=build, variants=list(variants), n=n, f=f, fps=fps, ppu=round(64 / span), unit=1.0, span=span, shadow=shadow)


B = "building"
K = [
    # N1 flora and crops
    k("mangrove", static(mangrove), 3.6, "plant"),
    k("rice", rice("flooded"), 4.0, "plant", variants=[rice(s) for s in ("transplanted", "green", "ripe", "stubble")]),
    k("coffee", static(coffee()), 3.5, "plant", variants=[static(coffee(True))]),
    k("tea", static(tea), 3.5, "plant"),
    k("sugarcane", static(sugarcane), 4.4, "plant"),
    k("cassava", static(cassava), 2.8, "plant"),
    k("maize", static(maize()), 3.2, "plant", variants=[static(maize(True))]),
    k("coconut", static(palm), 6.4, "plant"),
    k("banana", static(banana), 3.4, "plant"),
    k("tropical_fruit", static(fruit("#e8902a")), 4.2, "plant", variants=[static(fruit(c)) for c in ("#c4302b", "#d9d24a")]),
    k("vegetables", static(vegetables), 3.0, "plant"),
    k("street_tree", static(street_tree), 5.0, "plant"),
    k("landmark_tree", static(landmark_tree), 8.0, "plant"),
    k("blossom_white", static(blossom(["#f6f2ea", "#ece6da", "#f9f6ee"])), 4.6, "plant"),
    k("blossom_pink", static(blossom(["#f2a0c0", "#e88aae", "#f6b8d0"])), 4.6, "plant"),
    k("blossom_red", static(blossom(["#e0402a", "#c4302b", "#f06a3a"])), 4.6, "plant"),
    k("blossom_yellow", static(blossom(["#f2d23a", "#e8c030", "#f6e060"])), 4.6, "plant"),
    k("blossom_purple", static(blossom(["#9a6ac4", "#8a5ab4", "#b088d4"])), 4.6, "plant"),
    k("fields_gold", static(fields_gold), 3.4, "plant"),
    # N4 sacred places and landscape icons (variant 0 = day, 1 = lit night)
    k("pagoda", *[both(pagoda)[0]], span=6.5, cls=B, variants=[both(pagoda)[1]]),
    k("pagoda_small", both(pagoda_small)[0], 4.0, B, variants=[both(pagoda_small)[1]]),
    k("dinh", both(dinh)[0], 5.0, B, variants=[both(dinh)[1]]),
    k("temple", both(temple)[0], 5.0, B, variants=[both(temple)[1]]),
    k("shrine", both(shrine)[0], 2.6, B, variants=[both(shrine)[1]]),
    k("family_hall", both(family_hall)[0], 4.4, B, variants=[both(family_hall)[1]]),
    k("assembly_hall", both(assembly_hall)[0], 5.0, B, variants=[both(assembly_hall)[1]]),
    k("church", both(church)[0], 6.4, B, variants=[both(church)[1]]),
    k("church_small", both(church_small)[0], 4.0, B, variants=[both(church_small)[1]]),
    k("caodai", both(caodai)[0], 6.0, B, variants=[both(caodai)[1]]),
    k("mosque", both(mosque)[0], 4.6, B, variants=[both(mosque)[1]]),
    k("hindu_temple", both(hindu_temple)[0], 4.6, B, variants=[both(hindu_temple)[1]]),
    k("lighthouse", both(lighthouse)[0], 8.8, B, variants=[both(lighthouse)[1]]),
    k("waterfall", both(waterfall)[0], 5.0, B, variants=[]),
    k("martyrs_cemetery", both(martyrs_cemetery)[0], 5.0, B, variants=[]),
    k("royal_tomb", both(royal_tomb)[0], 5.0, B, variants=[]),
    k("flag_tower", both(flag_tower)[0], 9.0, B, variants=[both(flag_tower)[1]]),
    k("old_house", both(old_house)[0], 4.4, B, variants=[both(old_house)[1]]),
    k("well", both(well)[0], 2.2, B, variants=[]),
    # N3 craft villages (a worker at the station; 2 frames of work)
    k("artisan", stationed(artisan), 2.4, "people", f=2, fps=2),
    k("carpenter", stationed(carpenter), 2.4, "people", f=2, fps=2),
    k("cook", stationed(cook), 2.4, "people", f=2, fps=2),
    k("incense", stationed(incense), 2.6, "people", f=2, fps=2),
    k("kiln", stationed(kiln), 2.6, "people", f=1),
    k("loom", stationed(loom), 2.4, "people", f=2, fps=2),
    k("potter", stationed(potter), 2.4, "people", f=2, fps=2),
    k("smith", stationed(smith), 2.4, "people", f=2, fps=3),
    # N2 nature: fire (3 hash-picked shapes), smoke, reef
    k("fire", static(fire(1)), 1.6, "prop", variants=[static(fire(2)), static(fire(3))]),
    k("smoke", static(smoke), 3.2, "prop"),
    k("coral", static(coral), 1.8, "prop"),
    k("seagrass", static(seagrass), 1.2, "prop"),
    # road signs (world core)
    k("sign_prohibit", sign_prohibit(0), 1.9, "sign", variants=[sign_prohibit(i) for i in (1, 2, 3)]),
    k("sign_warn", sign_warn(0), 1.9, "sign", variants=[sign_warn(1), sign_warn(2)]),
    k("sign_mandatory", sign_mandatory(0), 1.9, "sign", variants=[sign_mandatory(1), sign_mandatory(2)]),
    k("sign_indicate", sign_indicate(0), 1.9, "sign", variants=[sign_indicate(1)]),
    k("sign_street", sign_street, 1.9, "sign"),
    k("sign_ql", sign_ql, 1.9, "sign"),
]
VARIANTS = {"rice": ["flooded", "transplanted", "green", "ripe", "stubble"], "coffee": ["green", "blossom"],
            "maize": ["green", "dry"], "tropical_fruit": ["orange", "red", "yellow"], "fire": ["a", "b", "c"],
            "sign_prohibit": ["no_entry", "no_parking", "no_stopping", "speed_limit"], "sign_warn": ["general", "crossroads", "t_junction"],
            "sign_mandatory": ["ahead", "right", "left"], "sign_indicate": ["one_way", "parking"]}
for kd in K:
    if kd["cls"] == B:
        VARIANTS[kd["id"]] = ["day", "night"] if kd["variants"] else None
        if not kd["variants"]:
            VARIANTS.pop(kd["id"])

# --- render (as build_wildlife.py) ----------------------------------------------------------------------------------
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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "sprites-n.blend"), compress=True)
