"""Build the role-play asset kit: every model is original work made in code here (no third-party meshes).

    blender -b --factory-startup -P tools/blender/vnkit.py                    # all packs → web/assets/game/
    blender -b --factory-startup -P tools/blender/vnkit.py -- trees people    # only these packs

Units are metres; models face +z (three.js space; Blender gets them as -Y forward), origin at the ground (or, for
nhà ống facade modules, at the bottom of the front wall line; roofs at the top of the building). Writes per pack
<pack>.glb.gz (gzip of a KHR_mesh_quantization GLB, see glb.py) and kit.json (the manifest assets.js reads), and saves
tools/blender/vnkit.blend with one collection per pack. Colours follow world.js: sRGB palette values in COLOR_0 (with
baked AO), alpha = tint code / 2 (0 keep, 1 instance paint A, 2 paint B)."""
import gzip
import json
import os
import random
import sys
from math import pi, sin, cos, atan2, hypot

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vnkit_lib import Asset, M, lathe, cyl, cone, sphere, capsule, box, loft, sweep, prism, gable, hip, ico  # noqa: E402
from glb import write_glb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "web", "assets", "game")
REG = []  # (fn, name, pack, kwargs)


def asset(name, pack, **kw):
    def deco(fn):
        REG.append((fn, name, pack, kw))
        return fn
    return deco


W = "#ffffff"  # a tinted part's base colour (the paint replaces / multiplies it)
SKIN, HAIR, DARK, TYRE, METAL, GLASS = "#e9c3a0", "#1d1a18", "#2a2622", "#22201e", "#9a9ea3", "#22303c"
LEAF = ["#5f9a45", "#6aa64c", "#76b055", "#558f3e", "#4f8a3c", "#68a24a"]


def blob(r, seg=6, rings=4):
    return sphere(r, seg, rings)


def crown(A, rnd, cx, cy, cz, rx, ry, rz, n, greens, rmin=0.45, rmax=0.7, squash=0.8):
    """n soft leaf blobs inside an ellipsoid (varied greens)."""
    for _ in range(n):
        while True:
            u, v, w = rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)
            if u * u + v * v + w * w <= 1:
                break
        r = min(rx, rz) * rnd.uniform(rmin, rmax)
        A.add(blob(r), rnd.choice(greens), M(cx + u * rx * 0.75, cy + v * ry * 0.7, cz + w * rz * 0.75, 0, rnd.uniform(0, 6.28), 0, 1, squash, 1))


# ======================================================== trees =========================================================
@asset("tree_bang", "trees", note="cây bàng: tiered flat crowns, ~8 m")
def tree_bang(A):
    rnd = random.Random(1)
    A.add(lathe([(0.24, 0), (0.19, 2.4), (0.13, 3.4), (0, 3.6)], 7), "#6b4f35")
    for y, R, k in [(3.0, 3.1, 6), (4.3, 2.5, 5), (5.4, 1.8, 4), (6.3, 1.0, 1)]:
        for i in range(3 if R > 1.5 else 0):
            a = i * 2.1 + y
            A.add(cyl(0.05, 0.09, R * 0.8, 5), "#6b4f35", M(sin(a) * R * 0.38, y - 0.1, cos(a) * R * 0.38, 0, a, 0) @ M(0, 0, 0, pi / 2.3, 0, 0))
        A.add(blob(R * 0.55), rnd.choice(LEAF[:4]), M(0, y + 0.15, 0, 0, rnd.uniform(0, 6), 0, 1, 0.42, 1))
        for i in range(k if R > 1.2 else 0):
            a = 2 * pi * i / k + y
            A.add(blob(R * 0.42), rnd.choice(LEAF[:4]), M(sin(a) * R * 0.62, y + rnd.uniform(-0.1, 0.15), cos(a) * R * 0.62, 0, a, 0, 1, 0.45, 1))


@asset("tree_sao", "trees", note="cây sao: tall straight trunk, narrow oval crown, ~14 m")
def tree_sao(A):
    rnd = random.Random(2)
    A.add(lathe([(0.32, 0), (0.24, 4), (0.17, 9), (0, 9.4)], 7), "#7a6450")
    A.add(cyl(0.05, 0.08, 2.2, 5), "#7a6450", M(0.5, 8.2, 0, 0, 0, -0.7))
    crown(A, rnd, 0, 11.0, 0, 2.3, 2.9, 2.3, 10, ["#4f8a3c", "#5c9845", "#47803a", "#558f3e"], 0.5, 0.72, 0.85)


@asset("tree_dau", "trees", note="cây dầu: very tall pale trunk, small high crown, ~16 m")
def tree_dau(A):
    rnd = random.Random(3)
    A.add(lathe([(0.45, 0), (0.3, 0.8), (0.24, 6), (0.16, 12.5), (0, 12.8)], 8), "#9a9184")
    for a in (0.4, 2.5, 4.4):
        A.add(cyl(0.05, 0.1, 2.6, 5), "#8a8174", M(sin(a) * 0.8, 12.0, cos(a) * 0.8, 0, a, 0) @ M(0, 0, 0, 0.9, 0, 0))
    crown(A, rnd, 0, 13.6, 0, 3.0, 1.5, 3.0, 9, ["#557f3a", "#628f44", "#4a7a36", "#6a9a4a"], 0.42, 0.62, 0.65)


def frond(A, top, a, L, droop, w, col, up=0.6):
    pts, rad = [], []
    for k in range(7):
        s = k / 6
        d = L * s
        pts.append((top[0] + sin(a) * d, top[1] + up * L * s - droop * L * s * s, top[2] + cos(a) * d))
        rad.append(max(0.02, w * sin(pi * (0.08 + s * 0.88))))
    A.add(sweep(pts, rad, 4, 0.12), col)


@asset("palm_coconut", "trees", note="dừa: leaning curved trunk, drooping fronds, coconuts, ~8 m")
def palm_coconut(A):
    pts = [(0.9 * (k / 7) ** 1.8, 8 * k / 7, 0) for k in range(8)]
    A.add(sweep(pts, [0.24, 0.21, 0.19, 0.18, 0.17, 0.16, 0.15, 0.15], 7), "#8a7660")
    top = (pts[-1][0], pts[-1][1] + 0.1, 0)
    A.add(blob(0.32), "#6f6a3a", M(*top))
    for i in range(10):
        frond(A, top, 2 * pi * i / 10 + 0.3, 3.6, 1.5 + (i % 3) * 0.25, 0.45, ["#3f7a32", "#4a8a3a", "#36702c"][i % 3], up=0.45)
    for i in range(4):
        a = i * 1.6
        A.add(sphere(0.16, 7, 5), "#7a8a3a" if i % 2 else "#8a6a3a", M(top[0] + sin(a) * 0.25, top[1] - 0.35, cos(a) * 0.25))


@asset("palm_royal", "trees", note="cau vua: straight grey trunk with a bulge, green crownshaft, ~12 m")
def palm_royal(A):
    A.add(lathe([(0.3, 0), (0.33, 1.5), (0.38, 3.5), (0.3, 6.5), (0.24, 9.0)], 9), "#b5b0a5")
    A.add(lathe([(0.24, 9.0), (0.27, 10.0), (0.22, 11.0), (0, 11.4)], 9), "#6f9a4a")
    top = (0, 11.2, 0)
    for i in range(9):
        frond(A, top, 2 * pi * i / 9 + 0.2, 3.8, 1.35 + (i % 2) * 0.35, 0.4, ["#3f7a32", "#4a8a3a", "#36702c"][i % 3], up=0.7)
    for i in range(4):  # young fronds standing up in the middle
        frond(A, top, 2 * pi * i / 4, 2.2, 0.2, 0.25, "#4f8a3c", up=1.6)


@asset("bamboo_clump", "trees", note="bụi tre: a clump of leaning culms with leaf clusters, ~7 m")
def bamboo_clump(A):
    rnd = random.Random(5)
    for i in range(10):
        a, r0, L = rnd.uniform(0, 6.28), rnd.uniform(0.1, 0.55), rnd.uniform(5.5, 8)
        lean = rnd.uniform(0.15, 0.35)
        pts = [(sin(a) * (r0 + L * lean * (k / 4) ** 1.6), L * k / 4, cos(a) * (r0 + L * lean * (k / 4) ** 1.6)) for k in range(5)]
        A.add(sweep(pts, [0.06, 0.055, 0.05, 0.04, 0.03], 5), rnd.choice(["#7a9a3c", "#8aa444", "#9aab4a"]))
        for k in (2, 3, 4):
            x, y, z = pts[k]
            for j in range(2):
                b = a + rnd.uniform(-0.9, 0.9)
                A.add(blob(rnd.uniform(0.35, 0.5), 5, 3), rnd.choice(["#4f8a3c", "#5c9845", "#477f36", "#6a9d48"]),
                      M(x + sin(b) * 0.5, y - 0.4 - j * 0.3, z + cos(b) * 0.5, 0, b, 0) @ M(0, 0, 0, 0.5, 0, 0, 0.55, 0.45, 1.6))


# ======================================================== people =======================================================
def head(A, y, hair="short", hair_c=HAIR, hat=None, s=1.0):
    A.add(sphere(0.3 * s, 12, 9), SKIN, M(0, y, 0, 0, 0, 0, 1, 0.94, 0.96))
    for sx in (1, -1):
        A.add(sphere(0.05 * s, 6, 5), "#241c18", M(sx * 0.105 * s, y - 0.01 * s, 0.272 * s, 0, 0, 0, 0.85, 1.15, 0.5))
        A.add(sphere(0.04 * s, 6, 4), "#f29a8e", M(sx * 0.17 * s, y - 0.08 * s, 0.235 * s, 0, 0, 0, 1, 0.6, 0.4))
        A.add(sphere(0.06 * s, 6, 4), SKIN, M(sx * 0.29 * s, y - 0.02 * s, 0))
    A.add(sphere(0.03 * s, 6, 4), "#9c3b2e", M(0, y - 0.13 * s, 0.272 * s, 0, 0, 0, 1.3, 0.55, 0.5))
    if hair:
        A.add(sphere(0.315 * s, 12, 8, y0=-0.1), hair_c, M(0, y + 0.02 * s, -0.015 * s, -0.25))
        A.add(box(0.42 * s, 0.08 * s, 0.1 * s), hair_c, M(0, y + 0.18 * s, 0.22 * s, -0.5), bev=0.02)
    if hair == "long":
        A.add(box(0.5 * s, 0.6 * s, 0.12 * s), hair_c, M(0, y - 0.22 * s, -0.2 * s), bev=0.04)
    if hair == "bun":
        A.add(sphere(0.12 * s, 8, 6), hair_c, M(0, y + 0.2 * s, -0.27 * s))
    if hat == "nonla":
        A.add(cone(0.56 * s, 0.34 * s, 16), "#e9d8a6", M(0, y + 0.33 * s, 0))
        A.add(lathe([(0.56 * s, 0), (0.5 * s, 0.02 * s)], 16), "#d6c38c", M(0, y + 0.15 * s, 0))
    elif hat == "hardhat":
        A.add(sphere(0.34 * s, 12, 8, y0=0), "#f2c230", M(0, y + 0.03 * s, -0.02 * s))
        A.add(cyl(0.4 * s, 0.4 * s, 0.03 * s, 14), "#e0b020", M(0, y + 0.05 * s, 0.02 * s))


def person(A, top=W, bottom=W, t_top=1, t_bot=2, hair="short", hat=None, skirt=False, stoop=0.0, sleeves=True, s=1.0):
    """A standing chibi figure about 1.55 m tall (proportions of world.js avatar()), facing +z."""
    for sx, st in ((1, 0.06), (-1, -0.06)):
        if not skirt:
            A.add(capsule(0.1 * s, 0.32 * s, 8, 4), bottom, M(sx * 0.1 * s, 0.31 * s, st * s), tint=t_bot)
        else:
            A.add(capsule(0.06 * s, 0.3 * s, 6, 4), SKIN, M(sx * 0.09 * s, 0.28 * s, st * s))
        A.add(sphere(0.1 * s, 7, 5), DARK, M(sx * 0.1 * s, 0.06 * s, st * s + 0.04 * s, 0, 0, 0, 1, 0.6, 1.5))
    if skirt:
        A.add(lathe([(0.24 * s, 0.32 * s), (0.2 * s, 0.62 * s)], 10), bottom, tint=t_bot)
    torso = M(0, 0.56 * s, 0, stoop) @ M(0, 0.28 * s, 0)
    A.add(capsule(0.2 * s, 0.26 * s, 10, 6), top, torso @ M(0, -0.02 * s, 0, 0, 0, 0, 1, 1, 0.82), tint=t_top)
    A.add(cyl(0.06 * s, 0.07 * s, 0.1 * s, 8), SKIN, torso @ M(0, 0.24 * s, 0))
    for sx in (1, -1):
        arm = torso @ M(sx * 0.26 * s, 0.17 * s, 0, 0, 0, sx * 0.12)
        A.add(capsule(0.065 * s, 0.24 * s, 6, 4), top if sleeves else SKIN, arm @ M(0, -0.14 * s, 0), tint=t_top if sleeves else 0)
        A.add(sphere(0.065 * s, 6, 5), SKIN, arm @ M(0, -0.33 * s, 0))
    hm = torso @ M(0, 0.52 * s, 0, -stoop * 0.6)
    sub = Asset("_", "_")  # the head is built at the origin, then placed on the (maybe stooped) neck
    head(sub, 0, hair, "#b9b6ae" if stoop else HAIR, hat, s)
    _graft(A, sub, hm)
    return torso


def _graft(A, sub, m):
    """Add the faces of a sub-asset under matrix m (colours and tints kept)."""
    from mathutils import Vector
    o = len(A.V)
    A.V.extend(tuple(m @ Vector(v)) for v in sub.V)
    for f, c, t, fl in zip(sub.F, sub.fc, sub.ft, sub.ff):
        A.F.append(tuple(i + o for i in f)); A.fc.append(c); A.ft.append(t); A.ff.append(fl)


@asset("walker_base", "people", note="paint A = top, paint B = trousers")
def walker_base(A):
    person(A)


@asset("walker_nonla", "people", note="nón lá; paint A = top, paint B = trousers")
def walker_nonla(A):
    t = person(A, hat="nonla", hair="bun")
    for k in range(4):
        A.add(sphere(0.016, 5, 4), "#efe6d2", t @ M(0, 0.13 - k * 0.07, 0.165))


@asset("walker_aodai", "people", note="áo dài with front/back panels; paint A = the dress; white trousers")
def walker_aodai(A):
    t = person(A, bottom="#f7f3ea", t_bot=0, hair="long")
    A.add(cyl(0.075, 0.08, 0.07, 10), W, t @ M(0, 0.22, 0), tint=1)
    for z, w in ((0.13, 0.3), (-0.13, 0.32)):
        A.add(box(w, 0.66, 0.025), W, M(0, 0.38, z * 1.05, 0.06 if z > 0 else -0.06), tint=1, bev=0.008)
    A.add(box(0.04, 0.12, 0.02), "#d9cfc0", t @ M(0.07, 0.1, 0.165, 0, 0, -0.5))


@asset("walker_aobaba", "people", note="áo bà ba and a khăn rằn scarf; paint A = top, paint B = trousers")
def walker_aobaba(A):
    t = person(A)
    for k in range(4):
        A.add(sphere(0.016, 5, 4), "#efe6d2", t @ M(0, 0.12 - k * 0.07, 0.165))
    A.add(cyl(0.2, 0.25, 0.14, 10), W, t @ M(0, -0.2, 0), tint=1)
    for i in range(10):  # a black-and-white checked scarf
        a = 2 * pi * i / 10
        A.add(box(0.07, 0.06, 0.05), "#f2efe6" if i % 2 else "#2a2622", t @ M(sin(a) * 0.12, 0.2, cos(a) * 0.12, 0, a, 0))
    A.add(box(0.07, 0.2, 0.03), "#2a2622", t @ M(0.08, 0.08, 0.17, 0.2, 0, 0.2))


@asset("walker_school", "people", note="school uniform: white shirt, navy trousers, red scarf, a backpack (paint A)")
def walker_school(A):
    t = person(A, top="#f7f5ef", bottom="#24304f", t_top=0, t_bot=0, s=0.9)
    A.add(cone(0.09, 0.2, 3), "#d0312d", t @ M(0, 0.1, 0.16, pi, 0, 0, 1, 1, 0.3))
    A.add(box(0.36, 0.42, 0.18), W, t @ M(0, 0.0, -0.22), tint=1, bev=0.05)


@asset("walker_office", "people", note="office: paint A = shirt, paint B = trousers; a tie and a briefcase")
def walker_office(A):
    t = person(A, hair="short")
    A.add(box(0.05, 0.28, 0.02), "#7a2a2a", t @ M(0, 0.04, 0.165), bev=0.01)
    A.add(box(0.2, 0.05, 0.12), W, t @ M(0, 0.22, 0.08), tint=1)
    A.add(box(0.1, 0.3, 0.4), "#3a2f28", M(-0.32, 0.32, 0.02), bev=0.02)


@asset("walker_hivis", "people", note="worker: hi-vis vest, hard hat; paint A = shirt, paint B = trousers")
def walker_hivis(A):
    t = person(A, hat="hardhat", hair=None)
    A.add(capsule(0.212, 0.2, 10, 4), "#f26b1d", t @ M(0, 0.0, 0, 0, 0, 0, 1, 1, 0.84))
    for y in (-0.06, 0.08):
        A.add(cyl(0.216, 0.216, 0.035, 12), "#d9dde0", t @ M(0, y, 0, 0, 0, 0, 1, 1, 0.84))


@asset("walker_elderly", "people", note="elderly, stooped with a cane; paint A = top, paint B = trousers")
def walker_elderly(A):
    person(A, hair="bun", stoop=0.32, s=0.94)
    A.add(cyl(0.02, 0.02, 0.9, 6), "#6b4f35", M(-0.32, 0.45, 0.25, 0.25, 0, 0))
    A.add(sphere(0.035, 6, 4), "#6b4f35", M(-0.32, 0.88, 0.36))


# ======================================================== vehicles =====================================================
def wheel(A, x, y, z, r, w, seg=10, hub=METAL):
    A.add(cyl(r, r, w, seg), TYRE, M(x, y, z, 0, 0, pi / 2))
    A.add(cyl(r * 0.5, r * 0.5, w + 0.02, 8), hub, M(x, y, z, 0, 0, pi / 2))


def rider(A, z, seat, helmet="#c0392b", reach=0.5, bar_y=1.0, lean=0.18, hat="helmet", t_shirt=2, shirt=W):
    """A seated rider: shirt = paint B (t_shirt), a helmet or a nón lá, hands on the bars."""
    A.add(capsule(0.19, 0.26, 10, 4), shirt, M(0, seat + 0.36, z, -lean, 0, 0, 1, 1, 0.82), tint=t_shirt)
    A.add(sphere(0.17, 10, 7), SKIN, M(0, seat + 0.86, z + 0.06))
    for sx in (1, -1):
        A.add(sphere(0.03, 5, 4), "#241c18", M(sx * 0.06, seat + 0.86, z + 0.22))
    if hat == "helmet":
        A.add(sphere(0.195, 10, 7, y0=-0.05), helmet, M(0, seat + 0.9, z + 0.04, -0.2))
    elif hat == "nonla":
        A.add(cone(0.4, 0.25, 14), "#e9d8a6", M(0, seat + 1.08, z + 0.04))
    hx, hz = 0.22, z + reach
    for sx in (1, -1):
        a = (sx * 0.2, seat + 0.55, z + 0.05)
        b = (sx * hx, bar_y, hz)
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.04, (a[2] + b[2]) / 2)
        A.add(sweep([a, mid, b], [0.06, 0.055, 0.05], 6), shirt, tint=t_shirt)
        A.add(sphere(0.05, 6, 4), SKIN, M(*b))
        # thighs forward along the seat, shins down
        A.add(sweep([(sx * 0.12, seat + 0.08, z - 0.05), (sx * 0.15, seat + 0.1, z + 0.32), (sx * 0.17, 0.32, z + 0.42)], [0.08, 0.075, 0.06], 6), "#2f3a4f")
        A.add(box(0.1, 0.07, 0.22), DARK, M(sx * 0.17, 0.28, z + 0.48), bev=0.02)


def headlamp(A, y, z, r=0.07):
    A.add(sphere(r, 8, 5), "#fff3c4", M(0, y, z, 0, 0, 0, 1, 0.8, 0.6))


def mirrors(A, y, z, half=0.28):
    for sx in (1, -1):
        A.add(cyl(0.008, 0.008, 0.22, 4), DARK, M(sx * half, y + 0.08, z, 0, 0, -sx * 0.4))
        A.add(sphere(0.045, 6, 4), DARK, M(sx * (half + 0.07), y + 0.19, z, 0, 0, 0, 1, 0.7, 0.4))


def scooter_body(A, L=1.85, e=False):
    wheel(A, 0, 0.25, L * 0.35, 0.25, 0.11)
    wheel(A, 0, 0.25, -L * 0.33, 0.25, 0.12)
    A.add(box(0.44, 0.78, 0.14), W, M(0, 0.68, L * 0.3, -0.32), tint=1, bev=0.05)            # front apron
    A.add(box(0.2, 0.12, 0.42), W, M(0, 0.33, L * 0.36, 0.25), tint=1, bev=0.04)              # front fender
    A.add(box(0.34, 0.07, 0.58), "#3a3d42", M(0, 0.32, 0.02), bev=0.02)                        # floorboard
    A.add(capsule(0.23, 0.55, 10, 6), W, M(0, 0.55, -L * 0.22, pi / 2, 0, 0, 1, 1, 0.82), tint=1)  # rear body
    A.add(box(0.31, 0.1, 0.66), DARK, M(0, 0.79, -L * 0.2), bev=0.04)                          # seat
    A.add(box(0.5, 0.1, 0.17), W, M(0, 1.02, L * 0.33, -0.2), tint=1, bev=0.04)               # handlebar cover
    headlamp(A, 1.0, L * 0.39) if e else headlamp(A, 0.86, L * 0.4)
    if e:
        A.add(box(0.36, 0.04, 0.03), "#e8f4ff", M(0, 0.86, L * 0.38))
    A.add(box(0.14, 0.06, 0.04), "#b8322a", M(0, 0.64, -L * 0.48))
    if not e:
        A.add(cyl(0.04, 0.04, 0.5, 6), "#8a8e93", M(-0.17, 0.3, -L * 0.3, pi / 2 - 0.15, 0, 0))
    mirrors(A, 1.05, L * 0.33)


@asset("veh_scooter", "vehicles", note="xe tay ga; paint A = body, paint B = rider's shirt")
def veh_scooter(A):
    scooter_body(A)
    rider(A, -0.3, 0.8, "#c0392b", reach=0.88, bar_y=1.04)


@asset("veh_underbone", "vehicles", note="xe số (underbone); paint A = body, paint B = rider")
def veh_underbone(A):
    L = 1.9
    wheel(A, 0, 0.29, L * 0.33, 0.29, 0.08, 12)
    wheel(A, 0, 0.29, -L * 0.33, 0.29, 0.09, 12)
    A.add(sweep([(0, 0.98, L * 0.27), (0, 0.6, L * 0.12), (0, 0.42, -0.05), (0, 0.6, -0.4), (0, 0.72, -L * 0.33)], 0.05, 6), W, tint=1)
    A.add(box(0.36, 0.5, 0.1), W, M(0, 0.62, L * 0.2, -0.35), tint=1, bev=0.04)
    A.add(capsule(0.17, 0.4, 8, 4), W, M(0, 0.6, -0.42, pi / 2, 0, 0, 1, 1.15, 0.8), tint=1)
    A.add(box(0.26, 0.24, 0.32), "#6a6e73", M(0, 0.35, -0.02), bev=0.03)
    A.add(cyl(0.035, 0.035, 0.75, 6), "#b9bdc2", M(-0.15, 0.3, -0.42, pi / 2 - 0.1, 0, 0))
    A.add(box(0.27, 0.09, 0.62), DARK, M(0, 0.8, -0.32), bev=0.035)
    A.add(box(0.28, 0.03, 0.3), "#3a3d42", M(0, 0.86, -L * 0.42))
    for sx in (1, -1):
        A.add(cyl(0.02, 0.02, 0.7, 5), "#b9bdc2", M(sx * 0.07, 0.62, L * 0.31, -0.3, 0, 0))
    A.add(box(0.56, 0.04, 0.04), DARK, M(0, 1.02, L * 0.25))
    A.add(box(0.22, 0.16, 0.16), W, M(0, 0.98, L * 0.29, -0.2), tint=1, bev=0.04)
    headlamp(A, 0.98, L * 0.34, 0.06)
    A.add(box(0.2, 0.08, 0.5), W, M(0, 0.6, L * 0.36, 0.3), tint=1, bev=0.03)
    mirrors(A, 1.02, L * 0.25)
    rider(A, -0.28, 0.8, "#2f6db5", reach=0.75, bar_y=1.03)


@asset("veh_sport", "vehicles", note="xe côn tay (manual motorbike); paint A = tank and fairings, paint B = rider")
def veh_sport(A):
    L = 2.0
    wheel(A, 0, 0.3, L * 0.34, 0.3, 0.11, 12, "#4a4e53")
    wheel(A, 0, 0.3, -L * 0.33, 0.3, 0.14, 12, "#4a4e53")
    A.add(capsule(0.17, 0.3, 10, 6), W, M(0, 0.86, 0.15, pi / 2 - 0.15, 0, 0, 1.2, 1, 0.9), tint=1)
    A.add(box(0.24, 0.3, 0.42), "#55595e", M(0, 0.45, 0.05), bev=0.04)
    A.add(sweep([(0, 0.95, 0.5), (0, 0.7, 0.3), (0, 0.55, -0.2), (0, 0.85, -0.55)], 0.04, 6), DARK)
    A.add(box(0.26, 0.1, 0.5), DARK, M(0, 0.9, -0.42, 0.12), bev=0.035)
    A.add(box(0.22, 0.12, 0.4), W, M(0, 0.93, -0.72, 0.25), tint=1, bev=0.04)
    A.add(cyl(0.05, 0.04, 0.6, 7), "#3a3d42", M(-0.18, 0.45, -0.45, pi / 2 - 0.35, 0, 0))
    for sx in (1, -1):
        A.add(cyl(0.025, 0.025, 0.75, 5), "#b9bdc2", M(sx * 0.08, 0.66, L * 0.3, -0.35, 0, 0))
    A.add(box(0.62, 0.04, 0.04), DARK, M(0, 1.05, 0.55))
    A.add(sphere(0.12, 9, 6), W, M(0, 0.95, 0.68, 0, 0, 0, 1, 0.9, 0.7), tint=1)
    headlamp(A, 0.95, 0.75, 0.07)
    A.add(box(0.18, 0.07, 0.42), W, M(0, 0.62, L * 0.37, 0.3), tint=1, bev=0.03)
    mirrors(A, 1.05, 0.55, 0.3)
    rider(A, -0.35, 0.86, "#2a2622", reach=0.85, bar_y=1.06, lean=0.35)


@asset("veh_escooter", "vehicles", note="xe máy điện: smooth body, LED band; paint A = body, paint B = rider")
def veh_escooter(A):
    scooter_body(A, 1.75, e=True)
    rider(A, -0.28, 0.8, "#f4f1e8", reach=0.85, bar_y=1.04)


@asset("veh_delivery", "vehicles", note="delivery motorbike: box and jacket share paint B (no logos)")
def veh_delivery(A):
    scooter_body(A, 1.9)
    A.add(box(0.5, 0.45, 0.46), W, M(0, 1.12, -0.72), tint=2, bev=0.05)
    A.add(box(0.52, 0.03, 0.48), "#2a2622", M(0, 1.33, -0.72))
    rider(A, -0.25, 0.8, "#f4f1e8", reach=0.85, bar_y=1.04)


@asset("veh_cargo", "vehicles", note="motorbike carrying goods (sacks, crates); paint A = body, paint B = rider")
def veh_cargo(A):
    veh_underbone(A)
    A.add(box(0.75, 0.04, 0.6), "#5a4a3a", M(0, 0.9, -0.62))
    for i, (x, y, z) in enumerate([(-0.25, 1.05, -0.6), (0.25, 1.05, -0.6), (0, 1.3, -0.62), (-0.42, 1.0, -0.62), (0.42, 1.0, -0.62)]):
        A.add(capsule(0.16, 0.3, 8, 4), ["#d8c9a0", "#c9b88a", "#e2d6b4"][i % 3], M(x, y, z, pi / 2, 0, 0, 1, 0.8, 1))
    A.add(box(0.7, 0.3, 0.5), "#8a5a2e", M(0, 1.55, -0.65), bev=0.03)
    A.add(box(0.6, 0.18, 0.42), "#c7d9d2", M(0, 1.79, -0.65), bev=0.02)


@asset("veh_bicycle", "vehicles", note="xe đạp; paint A = frame, paint B = rider (nón lá)")
def veh_bicycle(A):
    for z in (0.55, -0.52):
        A.add(lathe([(0.3, -0.022), (0.335, -0.012), (0.335, 0.012), (0.3, 0.022)], 14), TYRE, M(0, 0.335, z, 0, 0, pi / 2))
        A.add(cyl(0.04, 0.04, 0.06, 6), METAL, M(0, 0.335, z, 0, 0, pi / 2))
    for a, b in [((0, 0.335, -0.52), (0, 0.85, -0.12)), ((0, 0.85, -0.12), (0, 0.9, 0.38)), ((0, 0.4, -0.05), (0, 0.85, -0.12)),
                 ((0, 0.4, -0.05), (0, 0.88, 0.4)), ((0, 0.4, -0.05), (0, 0.335, -0.52)), ((0, 0.9, 0.38), (0, 0.335, 0.55))]:
        A.add(sweep([a, b], 0.025, 5), W, tint=1)
    A.add(box(0.5, 0.03, 0.03), DARK, M(0, 1.02, 0.4))
    A.add(box(0.15, 0.06, 0.24), DARK, M(0, 0.95, -0.15), bev=0.02)
    A.add(box(0.3, 0.2, 0.25), "#8a6a3a", M(0, 0.95, 0.55))  # a front basket
    rider(A, -0.18, 0.95, reach=0.55, bar_y=1.03, lean=0.1, hat="nonla")


@asset("veh_xichlo", "vehicles", note="xích lô: passenger seat in front (paint A), driver behind (paint B)")
def veh_xichlo(A):
    for x in (0.42, -0.42):
        wheel(A, x, 0.3, 0.55, 0.3, 0.06, 12)
    A.add(lathe([(0.3, -0.03), (0.33, 0), (0.3, 0.03)], 14), TYRE, M(0, 0.33, -0.95, 0, 0, pi / 2))
    A.add(box(0.95, 0.12, 0.7), W, M(0, 0.55, 0.55), tint=1, bev=0.04)
    A.add(box(0.95, 0.6, 0.12), W, M(0, 0.85, 0.2, -0.15), tint=1, bev=0.04)
    for sx in (1, -1):
        A.add(box(0.08, 0.3, 0.6), W, M(sx * 0.48, 0.72, 0.5), tint=1, bev=0.02)
    A.add(box(0.7, 0.05, 0.4), "#3a3d42", M(0, 0.3, 0.98, -0.2))
    A.add(loft([[(0.5 * cos(a), 0.62 + 0.55 * sin(a), z) for a in [i * pi / 8 for i in range(9)]] for z in (0.08, 0.5)]), "#2f6a58")
    A.add(sweep([(0, 0.5, 0.2), (0, 0.55, -0.4), (0, 0.8, -0.75), (0, 0.33, -0.95)], 0.035, 6), DARK)
    A.add(box(0.2, 0.07, 0.26), DARK, M(0, 1.02, -0.72), bev=0.02)
    rider(A, -0.72, 1.02, reach=0.5, bar_y=1.0, lean=0.1, hat="nonla")
    A.add(capsule(0.17, 0.2, 8, 4), "#3d7a52", M(0, 0.95, 0.35, -0.3, 0, 0))   # a passenger
    A.add(sphere(0.16, 9, 6), SKIN, M(0, 1.35, 0.4))
    A.add(sphere(0.17, 9, 6, y0=-0.1), HAIR, M(0, 1.38, 0.37, -0.25))


def rsec(w, y0, y1, z, c=0.12):
    """A rounded-corner car section (8 points) of width w between heights y0 and y1 at z."""
    x = w / 2
    c = min(c, x * 0.9, (y1 - y0) * 0.45)
    return [(x, y0 + c, z), (x, y1 - c, z), (x - c, y1, z), (-x + c, y1, z), (-x, y1 - c, z), (-x, y0 + c, z), (-x + c, y0, z), (x - c, y0, z)]


def car(A, L, W_, h0, body, cab, ch, roof_c=None, wheel_r=0.33, pickup=False):
    """cab = (rear end, rear roof, front roof, windscreen base) as fractions of L from the back (0) to the front (1)."""
    z = lambda f: -L / 2 + L * f  # noqa: E731
    y1 = h0 + body
    for sx, sz in ((1, 0.32), (-1, 0.32), (1, -0.32), (-1, -0.32)):
        wheel(A, sx * (W_ / 2 - 0.13), wheel_r, sz * L, wheel_r, 0.22, 12, "#b9bdc2")
        A.add(cyl(wheel_r + 0.06, wheel_r + 0.06, 0.06, 12), "#2a2a2c", M(sx * (W_ / 2 - 0.02), wheel_r + 0.02, sz * L, 0, 0, pi / 2))
    secs = [rsec(W_ * 0.9, h0 + 0.05, y1 - 0.12, z(0)), rsec(W_, h0, y1, z(0.04)), rsec(W_, h0, y1 + 0.02, z(0.5)), rsec(W_, h0, y1, z(0.95)), rsec(W_ * 0.92, h0 + 0.08, y1 - 0.15, z(1))]
    A.add(loft(secs), W, tint=1)
    r0, r1, r2, r3 = cab
    gl = [rsec(W_ * 0.9, y1 - 0.02, y1 + 0.05, z(r0)), rsec(W_ * 0.84, y1, y1 + ch, z(r1)), rsec(W_ * 0.84, y1, y1 + ch, z(r2)), rsec(W_ * 0.9, y1 - 0.02, y1 + 0.05, z(r3))]
    A.add(loft(gl), GLASS)
    A.add(loft([rsec(W_ * 0.86, y1 + ch - 0.02, y1 + ch + 0.07, z(r1 + 0.01), 0.04), rsec(W_ * 0.86, y1 + ch - 0.02, y1 + ch + 0.07, z(r2 - 0.01), 0.04)]), roof_c or W, tint=0 if roof_c else 1)
    for f in (r1 + (r2 - r1) * 0.5,):  # B pillars
        for sx in (1, -1):
            A.add(box(0.05, ch, 0.12), W, M(sx * W_ * 0.425, y1 + ch / 2, z(f)), tint=1)
    for sx in (1, -1):
        A.add(box(0.3, 0.12, 0.05), "#fff3c4", M(sx * W_ * 0.33, y1 - 0.15, L / 2 - 0.02), bev=0.02)
        A.add(box(0.3, 0.1, 0.05), "#b8322a", M(sx * W_ * 0.34, y1 - 0.12, -L / 2 + 0.02), bev=0.02)
        A.add(box(0.06, 0.1, 0.16), W, M(sx * (W_ / 2 + 0.04), y1 + 0.08, z(r3) - 0.1), tint=1)
    A.add(box(W_ * 0.5, 0.14, 0.04), "#2c2f33", M(0, h0 + 0.22, L / 2))
    A.add(box(0.5, 0.12, 0.03), "#f4f1e8", M(0, h0 + 0.14, L / 2 + 0.03))
    A.add(box(0.5, 0.12, 0.03), "#f4f1e8", M(0, h0 + 0.2, -L / 2 - 0.03))
    A.add(box(W_ * 1.01, 0.1, L * 0.98), "#3a3d42", M(0, h0 + 0.05, 0))


@asset("veh_sedan", "vehicles", note="paint A = body")
def veh_sedan(A):
    car(A, 4.5, 1.75, 0.3, 0.62, (0.12, 0.25, 0.62, 0.72), 0.5)


@asset("veh_hatch", "vehicles", note="hatchback; paint A = body")
def veh_hatch(A):
    car(A, 3.9, 1.7, 0.3, 0.62, (0.02, 0.1, 0.6, 0.72), 0.55)


@asset("veh_suv", "vehicles", note="SUV with roof rails; paint A = body")
def veh_suv(A):
    car(A, 4.6, 1.85, 0.42, 0.72, (0.03, 0.08, 0.66, 0.76), 0.62, wheel_r=0.37)
    for sx in (1, -1):
        A.add(box(0.05, 0.05, 2.3), DARK, M(sx * 0.7, 0.42 + 0.72 + 0.62 + 0.1, -0.35))


@asset("veh_mpv", "vehicles", note="MPV / minivan; paint A = body")
def veh_mpv(A):
    car(A, 4.6, 1.8, 0.32, 0.72, (0.02, 0.06, 0.74, 0.84), 0.72)


@asset("veh_pickup", "vehicles", note="pickup with an open bed; paint A = body")
def veh_pickup(A):
    car(A, 5.2, 1.85, 0.42, 0.62, (0.42, 0.46, 0.7, 0.78), 0.6, wheel_r=0.37)
    A.add(box(1.6, 0.06, 2.0), "#3a3530", M(0, 1.05, -1.4))
    A.add(box(1.7, 0.36, 0.08), W, M(0, 1.2, -2.5), tint=1)


@asset("veh_taxi", "vehicles", note="taxi with a plain roof light (no text); paint A = body")
def veh_taxi(A):
    car(A, 4.4, 1.72, 0.3, 0.62, (0.12, 0.25, 0.62, 0.72), 0.5)
    A.add(box(0.55, 0.16, 0.26), "#f4f1e8", M(0, 0.3 + 0.62 + 0.5 + 0.15, -0.25), bev=0.04)
    A.add(box(0.57, 0.05, 0.28), "#ffd85a", M(0, 0.3 + 0.62 + 0.5 + 0.12, -0.25))


def big_wheels(A, L, W_, zs, r=0.5, dual=False):
    for z in zs:
        for sx in (1, -1):
            wheel(A, sx * (W_ / 2 - 0.22), r, z, r, 0.32, 12, "#b9bdc2")
            if dual:
                wheel(A, sx * (W_ / 2 - 0.55), r, z, r, 0.3, 12, "#7a7e83")


@asset("veh_bus", "vehicles", note="city bus; paint A = body; doors on the right (-x)")
def veh_bus(A):
    L, W_, H = 10.5, 2.5, 3.0
    big_wheels(A, L, W_, (L * 0.33, -L * 0.3))
    A.add(loft([rsec(W_ * 0.96, 0.4, H - 0.1, -L / 2, 0.25), rsec(W_, 0.35, H, -L / 2 + 0.2, 0.3), rsec(W_, 0.35, H, L / 2 - 0.25, 0.3), rsec(W_ * 0.97, 0.4, H - 0.05, L / 2, 0.25)]), W, tint=1)
    A.add(box(W_ + 0.02, 0.95, L * 0.84), GLASS, M(0, H - 0.85, -L * 0.04))
    A.add(box(W_ * 0.88, 1.25, 0.06), GLASS, M(0, H - 1.0, L / 2 + 0.01))
    A.add(box(W_ * 0.7, 0.28, 0.06), "#2a2a2c", M(0, H - 0.22, L / 2 + 0.02))
    A.add(box(W_ * 0.6, 0.2, 0.07), "#ffb347", M(0, H - 0.22, L / 2 + 0.03))
    for z in (L * 0.38, -L * 0.05):
        A.add(box(0.04, 2.1, 1.1), GLASS, M(-W_ / 2 - 0.01, 1.4, z))
    A.add(box(W_ + 0.03, 0.18, L * 0.95), "#f4f1e8", M(0, 0.9, 0))
    A.add(box(1.4, 0.3, 2.2), "#d9dcdf", M(0, H + 0.15, -L * 0.1), bev=0.08)
    for sx in (1, -1):
        A.add(box(0.3, 0.12, 0.05), "#fff3c4", M(sx * 0.9, 0.75, L / 2 + 0.02))
        A.add(box(0.06, 0.4, 0.06), DARK, M(sx * (W_ / 2 + 0.15), H - 0.8, L / 2 - 0.2))


@asset("veh_coach", "vehicles", note="sleeper coach (xe giường nằm): two window rows; paint A = body")
def veh_coach(A):
    L, W_, H = 12.0, 2.5, 3.6
    big_wheels(A, L, W_, (L * 0.36, -L * 0.22, -L * 0.33))
    A.add(loft([rsec(W_ * 0.96, 0.45, H - 0.1, -L / 2, 0.3), rsec(W_, 0.4, H, -L / 2 + 0.2, 0.35), rsec(W_, 0.4, H, L / 2 - 0.4, 0.35), rsec(W_ * 0.95, 0.45, H - 0.25, L / 2, 0.3)]), W, tint=1)
    A.add(box(W_ + 0.02, 0.6, L * 0.8), GLASS, M(0, H - 0.6, -L * 0.06))
    A.add(box(W_ + 0.02, 0.5, L * 0.72), GLASS, M(0, H - 1.55, -L * 0.1))
    A.add(box(W_ * 0.9, 1.3, 0.06), GLASS, M(0, H - 1.05, L / 2 + 0.01))
    A.add(box(W_ + 0.03, 0.14, L * 0.9), "#d8483a", M(0, 1.05, -0.2))
    A.add(box(W_ + 0.03, 0.08, L * 0.9), "#e9c547", M(0, 1.22, -0.2))
    for z in (-3, -1, 1):
        A.add(box(W_ + 0.03, 0.55, 0.02), "#6a6e73", M(0, 0.75, z))
    for sx in (1, -1):
        A.add(box(0.3, 0.12, 0.05), "#fff3c4", M(sx * 0.9, 0.8, L / 2 + 0.02))


def cab(A, z0, W_, h=2.4, depth=2.0):
    A.add(loft([rsec(W_, 0.55, h, z0 - depth / 2, 0.15), rsec(W_, 0.55, h, z0 + depth / 2 - 0.25, 0.2), rsec(W_ * 0.94, 0.6, h - 0.15, z0 + depth / 2, 0.15)]), W, tint=1)
    A.add(box(W_ * 0.9, 0.75, 0.06), GLASS, M(0, h - 0.6, z0 + depth / 2 + 0.01))
    for sx in (1, -1):
        A.add(box(0.04, 0.6, 0.8), GLASS, M(sx * (W_ / 2 + 0.01), h - 0.6, z0 + depth * 0.15))
        A.add(box(0.3, 0.14, 0.05), "#fff3c4", M(sx * W_ * 0.35, 0.85, z0 + depth / 2 + 0.02))
        A.add(box(0.06, 0.4, 0.06), DARK, M(sx * (W_ / 2 + 0.12), h - 0.6, z0 + depth / 2 - 0.2))


@asset("veh_boxtruck", "vehicles", note="box truck; paint A = cab")
def veh_boxtruck(A):
    L, W_ = 7.0, 2.3
    big_wheels(A, L, W_, (L / 2 - 1.1,), 0.48)
    big_wheels(A, L, W_, (-L * 0.3,), 0.48, dual=True)
    cab(A, L / 2 - 1.0, W_, 2.5)
    A.add(box(W_ * 0.9, 0.25, L), "#2a2a2c", M(0, 0.55, 0))
    A.add(box(W_ + 0.1, 2.5, L - 2.25), "#f4f1e8", M(0, 1.95, -1.1), bev=0.06)
    A.add(box(0.03, 2.3, 0.03), "#9a9ea3", M(0, 1.95, -L / 2 + 0.04))


@asset("veh_container", "vehicles", note="container truck; paint A = cab, paint B = the container")
def veh_container(A):
    L, W_ = 12.5, 2.5
    big_wheels(A, L, W_, (L / 2 - 1.1,), 0.5)
    big_wheels(A, L, W_, (L / 2 - 3.4, -L / 2 + 1.6, -L / 2 + 2.8), 0.5, dual=True)
    cab(A, L / 2 - 1.1, W_, 2.9, 2.2)
    A.add(box(W_ * 0.6, 0.3, L), "#2a2a2c", M(0, 0.7, 0))
    A.add(box(W_, 2.6, L - 2.6), W, M(0, 2.25, -1.25), tint=2, bev=0.03)
    for i in range(18):
        z = -L / 2 + 1.5 + i * (L - 3.0) / 17
        for sx in (1, -1):
            A.add(box(0.04, 2.4, 0.12), W, M(sx * (W_ / 2 + 0.01), 2.25, z), tint=2)


# ======================================================== boats ========================================================
def hull(A, L, Wd, H, col=W, tint=1, bow_rise=0.4, stern=0.65, n=9, keel=0.0, band=None):
    """A displacement hull along z (bow at +z); deck at H; U sections; a band colour at the sheer."""
    secs = []
    for k in range(n):
        f = k / (n - 1)
        w = Wd / 2 * (stern + (1 - stern) * sin(pi * min(1, f * 1.15)) if f < 0.6 else sin(pi * 0.5 * (1 - f) / 0.4) ** 0.8)
        w = max(w, 0.03)
        top = H + bow_rise * max(0, f - 0.6) ** 2 / 0.16 + 0.1 * (1 - f) ** 2
        z = -L / 2 + L * f
        bot = keel * (1 - abs(2 * f - 1))
        secs.append([(w, top, z), (w * 0.92, top * 0.45, z), (w * 0.55, bot + 0.05, z), (-w * 0.55, bot + 0.05, z), (-w * 0.92, top * 0.45, z), (-w, top, z)])
    A.add(loft(secs), col, tint=tint)
    if band:
        for side in (0, 5):
            A.add(sweep([(sc[side][0] * 1.03, sc[side][1] - 0.06, sc[side][2]) for sc in secs], 0.09, 5), band)


@asset("boat_thung", "boats", note="thuyền thúng: round woven basket boat, ~2 m")
def boat_thung(A):
    A.add(lathe([(0, 0), (0.7, 0.03), (0.95, 0.2), (1.02, 0.45), (0.98, 0.52), (0.9, 0.5), (0.84, 0.28), (0.6, 0.17), (0, 0.14)], 16), "#a8834e")
    A.add(lathe([(0, -0.01), (0.72, 0.01), (0.92, 0.16), (0.9, 0.2), (0, 0.04)], 16), "#3a3028")
    A.add(lathe([(0.97, 0.48), (1.06, 0.5), (1.06, 0.56), (0.97, 0.56)], 16), "#4a3a28")
    A.add(sweep([(0.3, 0.55, -0.5), (0.9, 0.3, 0.6), (1.2, 0.0, 1.1)], [0.03, 0.03, 0.08], 5), "#8a6a3a")
    A.add(box(0.5, 0.15, 0.3), "#5a7a6a", M(-0.3, 0.27, -0.3, 0.1, 0.4, 0), bev=0.05)


@asset("boat_ghe", "boats", note="ghe (Mekong wooden boat): arched cabin, painted eyes at the bow; paint A = hull")
def boat_ghe(A):
    L = 8.0
    hull(A, L, 2.0, 0.9, bow_rise=0.5, band="#c0392b")
    A.add(box(1.7, 0.06, 6.0), "#8a6a4a", M(0, 0.86, -0.5))
    A.add(loft([[(0.85 * cos(a), 0.9 + 0.95 * sin(a), z) for a in [i * pi / 8 for i in range(9)]] for z in (-2.8, 0.6)]), "#4f4a3e")
    A.add(box(1.6, 1.2, 0.08), "#7a5a3a", M(0, 1.5, -2.8))
    for sx in (1, -1):  # mắt ghe
        A.add(cyl(0.16, 0.16, 0.04, 12), "#f4f1e8", M(sx * 0.62, 0.72, 3.1, 0, 0, pi / 2) @ M(0, 0, 0, 0, sx * 0.4, 0))
        A.add(cyl(0.08, 0.08, 0.05, 10), DARK, M(sx * 0.64, 0.72, 3.14, 0, 0, pi / 2))
    A.add(cyl(0.05, 0.05, 1.4, 6), "#6a5a4a", M(0, 1.2, -3.5, 0.3, 0, 0))


@asset("boat_sampan", "boats", note="xuồng with a woven canopy and a rower in a nón lá; paint A = hull")
def boat_sampan(A):
    L = 5.0
    hull(A, L, 1.25, 0.55, bow_rise=0.3, stern=0.5)
    A.add(box(1.0, 0.04, 3.6), "#8a6a4a", M(0, 0.52, 0))
    A.add(loft([[(0.6 * cos(a), 0.55 + 0.7 * sin(a), z) for a in [i * pi / 8 for i in range(9)]] for z in (-0.6, 0.9)]), "#c2a46e")
    A.add(capsule(0.17, 0.2, 8, 4), "#3d5a7a", M(0, 0.95, -1.7, -0.3, 0, 0))
    A.add(sphere(0.16, 9, 6), SKIN, M(0, 1.38, -1.62))
    A.add(cone(0.42, 0.26, 14), "#e9d8a6", M(0, 1.6, -1.62))
    A.add(sweep([(0.1, 1.4, -1.5), (0.4, 0.6, -2.1), (0.6, -0.2, -2.7)], [0.03, 0.03, 0.09], 5), "#8a6a3a")


@asset("boat_trawler", "boats", note="tàu cá (wooden fishing boat): wheelhouse, mast, squid-lamp racks; paint A = hull")
def boat_trawler(A):
    L = 15.0
    hull(A, L, 4.4, 1.9, bow_rise=0.9, stern=0.75, keel=-0.4, band="#f4f1e8")
    A.add(box(3.8, 0.1, 10.5), "#9a7a5a", M(0, 1.85, -1.5))
    A.add(box(2.6, 2.0, 3.2), "#f4f1e8", M(0, 2.9, -3.5), bev=0.08)
    A.add(box(2.64, 0.6, 3.24), GLASS, M(0, 3.3, -3.5))
    A.add(box(3.0, 0.15, 3.6), "#2f6db5", M(0, 3.98, -3.5))
    A.add(cyl(0.08, 0.1, 6.0, 6), "#6a5a4a", M(0, 5.0, 1.5))
    A.add(box(3.6, 0.08, 0.08), "#6a5a4a", M(0, 6.8, 1.5))
    for sx in (1, -1):
        A.add(cyl(0.025, 0.025, 9.0, 4), DARK, M(sx * 1.5, 4.4, -0.5, pi / 2, 0, 0))
        for k in range(8):
            A.add(sphere(0.16, 6, 4), "#fff6dc", M(sx * 1.5, 4.25, -4.5 + k * 1.15))
    A.add(cyl(0.6, 0.6, 0.12, 10), "#c0392b", M(0, 1.97, 3.5))


@asset("boat_barge", "boats", note="sà lan: river sand barge with a stern wheelhouse; paint A = hull")
def boat_barge(A):
    L, Wd = 26.0, 6.0
    A.add(loft([rsec(Wd * 0.9, 0.0, 1.6, -L / 2, 0.4), rsec(Wd, 0.0, 1.6, -L / 2 + 1, 0.5), rsec(Wd, 0.0, 1.6, L / 2 - 2.5, 0.5), rsec(Wd * 0.85, 0.5, 1.8, L / 2, 0.4)]), W, tint=1)
    A.add(box(Wd + 0.04, 0.25, L * 0.96), "#2a2a2c", M(0, 0.2, 0))
    A.add(lathe([(2.6, 0), (2.2, 0.8), (1.2, 1.5), (0, 1.8)], 10), "#c9a46a", M(0, 1.6, 2.0, 0, 0, 0, 1, 1, 3.2))
    A.add(box(3.0, 2.2, 2.6), "#f4f1e8", M(0, 2.7, -L / 2 + 2.0), bev=0.08)
    A.add(box(3.04, 0.6, 2.64), GLASS, M(0, 3.2, -L / 2 + 2.0))
    A.add(box(3.4, 0.15, 3.0), "#3d7a52", M(0, 3.88, -L / 2 + 2.0))


# ======================================================== props ========================================================
@asset("pole_transformer", "props", note="concrete power pole with crossarms, insulators, a transformer platform, cable coils")
def pole_transformer(A):
    A.add(lathe([(0.2, 0), (0.17, 4), (0.11, 10)], 8), "#b9b4aa")
    for y, w in ((9.3, 2.2), (8.5, 1.8)):
        A.add(box(w, 0.12, 0.12), "#8f8a80", M(0, y, 0))
        for x in (-w / 2 + 0.15, 0.25, w / 2 - 0.15):
            A.add(lathe([(0.06, 0), (0.08, 0.06), (0.05, 0.12), (0.07, 0.18), (0, 0.24)], 6), "#e8e4dc", M(x, y + 0.06, 0))
    A.add(box(1.6, 0.1, 0.8), "#6f6a62", M(0, 5.6, 0.45))
    for x in (-0.45, 0.45):
        A.add(cyl(0.28, 0.28, 0.9, 10), "#8a9096", M(x, 6.1, 0.5))
        A.add(cyl(0.3, 0.3, 0.06, 10), "#6f757b", M(x, 6.58, 0.5))
        for k in range(3):
            A.add(cyl(0.025, 0.025, 0.25, 5), "#e8e4dc", M(x - 0.12 + k * 0.12, 6.72, 0.5))
    for y in (7.2, 4.8):  # coils of spare cable
        A.add(lathe([(0.25, -0.06), (0.32, 0), (0.25, 0.06), (0.18, 0)], 10), DARK, M(0, y, -0.25, pi / 2, 0, 0))
    A.add(box(0.3, 0.45, 0.2), "#7a7e83", M(0, 3.0, 0.22), bev=0.02)


@asset("street_lamp", "props", note="street lamp: the arm reaches +z over the road (head at z≈1.9, y≈7.3)")
def street_lamp(A):
    A.add(lathe([(0.16, 0), (0.16, 0.5), (0.1, 0.6), (0.07, 7.2)], 8), "#5f666b")
    A.add(sweep([(0, 7.0, 0), (0, 7.45, 0.4), (0, 7.5, 1.0), (0, 7.4, 1.8)], 0.045, 6), "#5f666b")
    A.add(box(0.36, 0.14, 0.72), "#4f565b", M(0, 7.33, 1.9), bev=0.04)
    A.add(box(0.28, 0.03, 0.56), "#fff2c8", M(0, 7.25, 1.9))


@asset("stall_cart", "props", note="xe đẩy street-food cart with a glass case; paint A = awning")
def stall_cart(A):
    A.add(box(1.5, 0.8, 0.7), "#c9a46a", M(0, 0.62, 0), bev=0.03)
    A.add(box(1.4, 0.45, 0.6), "#d8e6ea", M(0, 1.25, 0), bev=0.02)
    for x in (-0.68, 0.68):
        for z in (-0.28, 0.28):
            A.add(box(0.04, 0.47, 0.04), METAL, M(x, 1.25, z))
    for x in (-0.55, 0.55):
        wheel(A, x, 0.2, -0.3, 0.2, 0.05, 10)
    for x in (-0.7, 0.7):
        A.add(cyl(0.025, 0.025, 1.3, 5), METAL, M(x, 2.1, -0.32))
    A.add(box(1.8, 0.05, 1.3), W, M(0, 2.78, 0.1, 0.12, 0, 0), tint=1)
    A.add(box(1.8, 0.2, 0.02), W, M(0, 2.66, 0.75), tint=1)
    for i, c in enumerate(["#e8c35a", "#d8483a", "#7bbf6a"]):
        A.add(sphere(0.12, 7, 5), c, M(-0.4 + i * 0.4, 1.16, 0))
    A.add(cyl(0.2, 0.2, 0.25, 10), "#b9bdc2", M(-0.45, 1.6, 0))


@asset("stool_plastic", "props", note="ghế nhựa: low plastic stool; paint A")
def stool_plastic(A):
    A.add(lathe([(0.15, 0), (0.15, 0.03), (0.13, 0.25), (0.15, 0.27), (0.15, 0.3), (0, 0.3)], 12), W, tint=1)


@asset("table_plastic", "props", note="bàn nhựa: low plastic table; paint A")
def table_plastic(A):
    A.add(box(0.7, 0.04, 0.5), W, M(0, 0.48, 0), tint=1, bev=0.015)
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(cyl(0.025, 0.03, 0.46, 6), W, M(sx * 0.3, 0.23, sz * 0.2), tint=1)


@asset("stools_set", "props", note="a low table (paint A) with four stools (paint B) and two glasses")
def stools_set(A):
    table_plastic(A)
    for i in range(4):
        a = i * pi / 2 + 0.3
        A.add(lathe([(0.15, 0), (0.13, 0.25), (0.15, 0.27), (0.15, 0.3), (0, 0.3)], 12), W, M(sin(a) * 0.6, 0, cos(a) * 0.48), tint=2)
    for x in (-0.12, 0.15):
        A.add(cyl(0.035, 0.03, 0.1, 8), "#c88a3a", M(x, 0.55, 0.05))


@asset("pot_plant", "props", note="a glazed pot (paint A) with a leafy plant")
def pot_plant(A):
    A.add(lathe([(0.16, 0), (0.22, 0.1), (0.25, 0.4), (0.27, 0.45), (0.22, 0.47), (0, 0.45)], 12), W, tint=1)
    rnd = random.Random(9)
    crown(A, rnd, 0, 0.85, 0, 0.35, 0.4, 0.35, 5, LEAF, 0.55, 0.8, 0.9)


@asset("pot_tall", "props", note="a tall planter with a small clipped tree (cây cảnh); paint A = pot")
def pot_tall(A):
    A.add(lathe([(0.2, 0), (0.24, 0.7), (0.28, 0.75), (0, 0.72)], 10), W, tint=1)
    A.add(lathe([(0.05, 0.7), (0.04, 1.4), (0, 1.5)], 6), "#6b4f35")
    rnd = random.Random(11)
    crown(A, rnd, 0, 1.75, 0, 0.5, 0.45, 0.5, 6, ["#4f8a3c", "#5c9845", "#3f7a32"], 0.55, 0.75, 0.85)


@asset("planter_box", "props", note="a balcony flower box with flowers")
def planter_box(A):
    A.add(box(1.0, 0.25, 0.3), "#b4502e", M(0, 0.125, 0), bev=0.02)
    rnd = random.Random(12)
    for i in range(6):
        x = -0.4 + i * 0.16
        A.add(blob(0.12), rnd.choice(LEAF), M(x, 0.33, 0, 0, i, 0, 1, 0.8, 1))
        A.add(sphere(0.045, 5, 4), rnd.choice(["#e74c3c", "#f1c40f", "#e84393", "#ffffff"]), M(x + 0.03, 0.43, 0.06))


@asset("sign_frame_v", "props", note="biển dọc: a vertical blank signboard (paint A) in a frame; no text")
def sign_frame_v(A):
    A.add(box(0.7, 2.6, 0.16), "#3a3d42", M(0, 1.3, 0), bev=0.02)
    A.add(box(0.62, 2.5, 0.18), W, M(0, 1.3, 0), tint=1)
    for y in (0.6, 2.0):
        A.add(box(0.06, 0.06, 0.3), METAL, M(0, y, -0.2))


@asset("sign_frame_h", "props", note="a horizontal blank shop sign (paint A) with a frame (paint B); no text")
def sign_frame_h(A):
    A.add(box(3.6, 0.9, 0.14), W, M(0, 0.45, 0.07), tint=2, bev=0.02)
    A.add(box(3.4, 0.74, 0.16), W, M(0, 0.45, 0.08), tint=1)


@asset("water_tank_h", "props", note="bồn inox: a horizontal stainless water tank on a stand")
def water_tank_h(A):
    for x in (-0.5, 0.5):
        for z in (-0.35, 0.35):
            A.add(box(0.05, 0.6, 0.05), "#7a7e83", M(x, 0.3, z))
    A.add(box(1.3, 0.05, 0.8), "#7a7e83", M(0, 0.6, 0))
    A.add(lathe([(0, -0.8), (0.3, -0.78), (0.42, -0.7), (0.45, -0.6), (0.45, 0.6), (0.42, 0.7), (0.3, 0.78), (0, 0.8)], 12), "#d5d9dd", M(0, 1.08, 0, 0, 0, pi / 2))
    for x in (-0.4, 0.4):
        A.add(cyl(0.47, 0.47, 0.06, 12), "#a9aeb3", M(x, 1.08, 0, 0, 0, pi / 2))
    A.add(cyl(0.08, 0.08, 0.12, 8), "#a9aeb3", M(0, 1.58, 0))


@asset("water_tank_v", "props", note="a vertical water tank on a low stand")
def water_tank_v(A):
    A.add(box(0.9, 0.3, 0.9), "#8a8e93", M(0, 0.15, 0))
    A.add(lathe([(0.42, 0.3), (0.45, 0.35), (0.45, 1.4), (0.42, 1.48), (0.2, 1.55), (0, 1.56)], 12), "#d5d9dd")
    for y in (0.6, 1.1):
        A.add(cyl(0.46, 0.46, 0.04, 12), "#a9aeb3", M(0, y, 0))


@asset("antenna_tv", "props", note="a TV antenna on a mast")
def antenna_tv(A):
    A.add(cyl(0.025, 0.03, 3.0, 5), "#8a8e93", M(0, 1.5, 0))
    A.add(box(0.03, 0.03, 1.4), "#8a8e93", M(0, 2.9, 0))
    for k in range(6):
        w = 1.1 - k * 0.12
        A.add(box(w, 0.02, 0.02), "#8a8e93", M(0, 2.9, -0.6 + k * 0.24))


@asset("antenna_dish", "props", note="a small satellite dish on a bracket")
def antenna_dish(A):
    A.add(cyl(0.03, 0.03, 0.8, 6), "#8a8e93", M(0, 0.4, 0))
    A.add(lathe([(0.02, 0), (0.25, 0.04), (0.38, 0.1), (0.36, 0.11), (0.0, 0.05)], 12), "#e8e6e0", M(0, 0.95, 0.1, -1.1, 0, 0))
    A.add(cyl(0.012, 0.012, 0.42, 4), "#8a8e93", M(0, 1.05, 0.3, -1.1, 0, 0))


# ======================================================== animals ======================================================
def legs4(A, xs, zs, h, r, col, hoof=None):
    for x in xs:
        for z in zs:
            A.add(capsule(r, h - 2 * r, 6, 4), col, M(x, h / 2, z))
            if hoof:
                A.add(cyl(r * 1.05, r * 1.1, 0.08, 6), hoof, M(x, 0.04, z))


@asset("buffalo", "animals", note="con trâu: grey water buffalo with swept-back horns, ~2.6 m")
def buffalo(A):
    c = "#4a4a50"
    legs4(A, (-0.3, 0.3), (-0.75, 0.7), 0.8, 0.11, c, "#2a2a2c")
    A.add(capsule(0.48, 1.3, 12, 8), c, M(0, 1.05, 0, pi / 2, 0, 0, 1.0, 1.0, 0.95))
    A.add(sphere(0.5, 10, 7), c, M(0, 1.15, 0.7, 0, 0, 0, 1.0, 1.05, 0.9))
    hm = M(0, 1.05, 1.3, 0.5, 0, 0)
    A.add(capsule(0.22, 0.35, 10, 6), c, hm @ M(0, -0.1, 0.1, 0.6, 0, 0))
    A.add(sphere(0.2, 8, 6), "#5a5a60", hm @ M(0, -0.12, 0.42, 0, 0, 0, 1.2, 0.9, 1))
    for sx in (1, -1):
        A.add(sweep([(sx * 0.15, 0.95 + 0.25, 1.3), (sx * 0.5, 1.4, 1.15), (sx * 0.62, 1.42, 0.85), (sx * 0.45, 1.5, 0.65)], [0.09, 0.08, 0.06, 0.02], 6), "#d8cfba")
        A.add(sphere(0.035, 5, 4), DARK, M(sx * 0.18, 1.18, 1.52))
        A.add(sphere(0.09, 6, 4), c, M(sx * 0.3, 1.22, 1.32, 0, 0, sx * 0.6, 1.6, 0.6, 1))
    A.add(sweep([(0, 1.25, -1.05), (0, 0.9, -1.15), (0, 0.55, -1.18)], [0.04, 0.03, 0.05], 5), c)


@asset("duck", "animals", note="con vịt, ~0.45 m")
def duck(A):
    A.add(sphere(0.17, 10, 7), "#f4f1e8", M(0, 0.2, 0, 0, 0, 0, 0.85, 0.8, 1.25))
    A.add(sphere(0.09, 8, 6), "#f4f1e8", M(0, 0.4, 0.15))
    A.add(cone(0.04, 0.12, 6), "#e8902a", M(0, 0.39, 0.27, pi / 2, 0, 0, 1, 1, 0.5))
    for sx in (1, -1):
        A.add(sphere(0.015, 4, 3), DARK, M(sx * 0.06, 0.42, 0.2))
        A.add(box(0.06, 0.08, 0.03), "#e8902a", M(sx * 0.05, 0.04, 0.02))
    A.add(cone(0.06, 0.12, 6), "#e6e1d6", M(0, 0.28, -0.23, -pi / 2 - 0.5, 0, 0))


@asset("egret", "animals", note="con cò: white egret with long legs, ~0.9 m")
def egret(A):
    A.add(sphere(0.16, 10, 7), "#fbfaf6", M(0, 0.62, 0, -0.3, 0, 0, 0.8, 0.8, 1.5))
    A.add(sweep([(0, 0.7, 0.15), (0, 0.85, 0.12), (0, 0.98, 0.2)], [0.05, 0.045, 0.04], 6), "#fbfaf6")
    A.add(sphere(0.06, 8, 6), "#fbfaf6", M(0, 1.0, 0.22))
    A.add(cone(0.025, 0.16, 6), "#e8c33a", M(0, 0.99, 0.33, pi / 2, 0, 0))
    for sx in (1, -1):
        A.add(cyl(0.012, 0.012, 0.55, 4), "#2a2622", M(sx * 0.05, 0.28, 0))
        A.add(sphere(0.012, 4, 3), DARK, M(sx * 0.035, 1.01, 0.25))


@asset("dog", "animals", note="chó ta: tan village dog with a curled tail, ~0.7 m")
def dog(A):
    c = "#c08a52"
    legs4(A, (-0.08, 0.08), (-0.18, 0.18), 0.3, 0.035, c)
    A.add(capsule(0.12, 0.28, 10, 6), c, M(0, 0.38, 0, pi / 2, 0, 0))
    A.add(sphere(0.11, 9, 6), c, M(0, 0.52, 0.3))
    A.add(capsule(0.05, 0.08, 6, 4), "#a8743e", M(0, 0.49, 0.42, pi / 2, 0, 0))
    A.add(sphere(0.022, 5, 4), DARK, M(0, 0.5, 0.48))
    for sx in (1, -1):
        A.add(cone(0.04, 0.09, 4), "#a8743e", M(sx * 0.06, 0.64, 0.28))
        A.add(sphere(0.015, 4, 3), DARK, M(sx * 0.045, 0.55, 0.39))
    A.add(sweep([(0, 0.45, -0.25), (0, 0.6, -0.3), (0, 0.66, -0.2), (0, 0.6, -0.12)], [0.035, 0.03, 0.025, 0.02], 5), c)


@asset("chicken", "animals", note="con gà: a rooster, ~0.5 m")
def chicken(A):
    A.add(sphere(0.15, 10, 7), "#b8562a", M(0, 0.3, 0, 0, 0, 0, 0.85, 0.9, 1.15))
    A.add(sphere(0.08, 8, 6), "#c86a2a", M(0, 0.47, 0.13))
    A.add(cone(0.025, 0.07, 5), "#e8c33a", M(0, 0.46, 0.22, pi / 2, 0, 0))
    A.add(box(0.02, 0.07, 0.09), "#d0312d", M(0, 0.56, 0.13), bev=0.008)
    A.add(sphere(0.025, 5, 4), "#d0312d", M(0, 0.41, 0.19))
    for i in range(4):
        A.add(sweep([(0, 0.34, -0.12), (0, 0.5 + i * 0.03, -0.22 - i * 0.02), (0, 0.42, -0.3 - i * 0.02)], [0.03, 0.025, 0.01], 4), "#1f3a2a" if i % 2 else "#2a2622")
    for sx in (1, -1):
        A.add(cyl(0.012, 0.012, 0.18, 4), "#e8c33a", M(sx * 0.05, 0.09, 0))
        A.add(sphere(0.012, 4, 3), DARK, M(sx * 0.04, 0.49, 0.18))


# ======================================================== nhà ống modules ==============================================
NW, NH, GH = 4.0, 3.3, 3.6  # module width, floor height, ground floor height


def wall(A, h, holes):
    """The facade wall (paint A) from y=0 to h, front face at z=0, with rectangular openings [(x, y, w, hh)…] cut
    as pieces around them (column strips between openings)."""
    xs = sorted({-NW / 2, NW / 2, *[x - w / 2 for x, y, w, hh in holes], *[x + w / 2 for x, y, w, hh in holes]})
    for a, b in zip(xs, xs[1:]):
        mid = (a + b) / 2
        cut = [o for o in holes if o[0] - o[2] / 2 <= mid <= o[0] + o[2] / 2]
        ys = [0.0]
        for x, y, w, hh in sorted(cut, key=lambda o: o[1]):
            ys += [y, y + hh]
        ys.append(h)
        for y0, y1 in zip(ys[::2], ys[1::2]):
            if y1 - y0 > 0.01:
                A.add(box(b - a, y1 - y0, 0.25), W, M(mid, (y0 + y1) / 2, -0.125), tint=1)


def window(A, x, y, w, h, shutters=True):
    A.add(box(w, h, 0.05), GLASS, M(x, y + h / 2, -0.2))
    A.add(box(w + 0.12, 0.08, 0.3), "#efe9dc", M(x, y - 0.02, -0.05))
    A.add(box(w + 0.12, 0.1, 0.12), "#efe9dc", M(x, y + h + 0.05, 0.0))
    A.add(box(0.04, h, 0.06), "#efe9dc", M(x, y + h / 2, -0.17))
    if shutters:
        for sx in (1, -1):
            A.add(box(w / 2, h, 0.05), "#3d7a52", M(x + sx * (w * 0.75 + 0.02), y + h / 2, 0.04))
            for k in range(5):
                A.add(box(w / 2 - 0.06, 0.02, 0.03), "#2f6a45", M(x + sx * (w * 0.75 + 0.02), y + 0.2 + k * h / 5.5, 0.07))


@asset("no_shop", "nhaong", ground=True, note="ground floor shop front 4 × 3.6 m: paint A = facade, paint B = awning and sign")
def no_shop(A):
    wall(A, GH, [(0, 0, 3.0, 2.8)])
    A.add(box(3.0, 2.8, 0.1), "#3a3530", M(0, 1.4, -1.2))
    A.add(box(3.0, 0.05, 1.2), "#c9b9a0", M(0, 0.02, -0.6))
    for i, (x, h, c) in enumerate([(-1.1, 1.6, "#e8c35a"), (-0.6, 1.2, "#d8483a"), (0.9, 1.8, "#7bbf6a"), (1.2, 1.0, "#2e86c1")]):
        A.add(box(0.4, h, 0.4), c, M(x, h / 2, -0.95), bev=0.02)
    A.add(box(1.4, 0.75, 0.6), "#c9a46a", M(0.2, 0.375, -0.3), bev=0.02)
    A.add(cyl(0.18, 0.18, 3.0, 10), "#8c9196", M(0, 2.62, -0.05, 0, 0, pi / 2))
    A.add(box(3.9, 0.05, 1.3), W, M(0, 2.95, 0.6, 0.25, 0, 0), tint=2)
    A.add(box(3.9, 0.25, 0.03), W, M(0, 2.7, 1.25), tint=2)
    A.add(box(3.8, 0.55, 0.12), W, M(0, 3.25, 0.06), tint=2, bev=0.02)


@asset("no_floor", "nhaong", ground=False, note="upper floor 4 × 3.3 m with two shuttered windows; paint A = facade")
def no_floor(A):
    wall(A, NH, [(-0.95, 0.9, 0.9, 1.6), (0.95, 0.9, 0.9, 1.6)])
    for x in (-0.95, 0.95):
        window(A, x, 0.9, 0.9, 1.6)
    A.add(box(NW, 0.12, 0.12), "#efe9dc", M(0, NH - 0.06, 0.06))


@asset("no_floor_balcony", "nhaong", ground=False, note="upper floor with a balcony, railing, plants and laundry; paint A = facade")
def no_floor_balcony(A):
    wall(A, NH, [(0, 0.1, 1.6, 2.4)])
    A.add(box(1.6, 2.4, 0.05), GLASS, M(0, 1.3, -0.2))
    A.add(box(0.05, 2.4, 0.08), "#efe9dc", M(0, 1.3, -0.17))
    A.add(box(NW, 0.15, 1.1), "#d8d2c4", M(0, 0.075, 0.55))
    A.add(box(NW, 0.06, 0.08), "#2f3236", M(0, 1.05, 1.06))
    for i in range(21):
        A.add(box(0.025, 0.95, 0.025), "#2f3236", M(-NW / 2 + 0.05 + i * (NW - 0.1) / 20, 0.6, 1.06))
    for sx in (1, -1):
        A.add(box(0.06, 0.95, 1.1), "#2f3236", M(sx * (NW / 2 - 0.03), 0.6, 0.55))
    rnd = random.Random(21)
    for x in (-1.5, 1.4):
        A.add(lathe([(0.12, 0), (0.17, 0.25), (0, 0.24)], 8), "#b4502e", M(x, 0.15, 0.75))
        crown(A, rnd, x, 0.75, 0.75, 0.3, 0.35, 0.3, 4, LEAF, 0.55, 0.8, 0.9)
    A.add(cyl(0.012, 0.012, 2.4, 4), "#8a8e93", M(0, 2.2, 0.85, 0, 0, pi / 2))
    for i, c in enumerate(["#e74c3c", "#2e86c1", "#f4f1e8"]):
        A.add(box(0.4, 0.55, 0.02), c, M(-0.6 + i * 0.6, 1.9, 0.85))


@asset("no_floor_cage", "nhaong", ground=False, note="upper floor with an iron window cage (chuồng cọp) and plants; paint A = facade")
def no_floor_cage(A):
    wall(A, NH, [(0, 0.8, 2.4, 1.8)])
    window(A, 0, 0.8, 2.4, 1.8, shutters=False)
    x0, x1, y0, y1, d = -1.4, 1.4, 0.6, 2.8, 0.7
    for i in range(9):
        x = x0 + i * (x1 - x0) / 8
        A.add(box(0.03, y1 - y0, 0.03), "#2f3236", M(x, (y0 + y1) / 2, d))
    for y in (y0, y1, (y0 + y1) / 2):
        A.add(box(x1 - x0, 0.04, 0.04), "#2f3236", M(0, y, d))
        for sx in (x0, x1):
            A.add(box(0.04, 0.04, d), "#2f3236", M(sx, y, d / 2))
    A.add(box(x1 - x0, 0.05, d), "#6a6e73", M(0, y0, d / 2))
    rnd = random.Random(23)
    crown(A, rnd, -0.7, 0.85, 0.4, 0.4, 0.25, 0.25, 4, LEAF, 0.6, 0.85, 0.9)
    crown(A, rnd, 0.8, 0.85, 0.4, 0.35, 0.25, 0.25, 3, LEAF, 0.6, 0.85, 0.9)


def parapet(A, h=0.9):
    for x, z, w, l in ((0, NW / 2 - 0.075, NW, 0.15), (0, -NW / 2 + 0.075, NW, 0.15), (NW / 2 - 0.075, 0, 0.15, NW), (-NW / 2 + 0.075, 0, 0.15, NW)):
        A.add(box(w, h, l), W, M(x, h / 2, z), tint=1)
    A.add(box(NW - 0.3, 0.05, NW - 0.3), "#a8a296", M(0, 0.025, 0))


@asset("no_roof_flat", "nhaong", ground=False, note="flat roof 4 × 4 m (scale to the footprint): parapet and a stair hut; paint A = walls")
def no_roof_flat(A):
    parapet(A)
    A.add(box(1.6, 2.4, 1.8), W, M(0.9, 1.2, -1.0), tint=1, bev=0.03)
    A.add(box(1.9, 0.12, 2.1), "#9f9a92", M(0.9, 2.46, -1.0))
    A.add(box(0.8, 1.9, 0.05), "#5a4a3a", M(0.9, 0.95, -0.08))


@asset("no_roof_ton", "nhaong", ground=False, note="corrugated tôn shed on the roof (4 × 4 m); paint A = posts, paint B = sheets")
def no_roof_ton(A):
    parapet(A, 0.6)
    for x in (-1.8, 1.8):
        for z, h in ((1.8, 2.2), (-1.8, 2.8)):
            A.add(box(0.08, h, 0.08), "#6a6e73", M(x, h / 2, z))
    zig = [(-2.2 + i * 0.2, 0.06 if i % 2 else 0.0) for i in range(23)]
    sec = [(x, y) for x, y in zig] + [(x, y - 0.04) for x, y in reversed(zig)]
    slope = atan2(0.6, 4.2)
    A.add(loft([[(x, y, z) for x, y in sec] for z in (-2.2, 2.2)]), W, M(0, 2.5, 0, -slope, 0, 0), tint=2)


@asset("no_roof_ngoi", "nhaong", ground=False, note="clay-tile gable roof, ridge along x (4 × 4 m); paint A = gable walls")
def no_roof_ngoi(A):
    A.add(gable(NW, NW, 1.6), W, M(0, 0, 0, 0, pi / 2, 0, 1, 1, 0.98), tint=1)
    s = hypot(NW / 2 + 0.3, 1.6)
    ang = atan2(1.6, NW / 2 + 0.3)
    for sz in (1, -1):
        for k in range(7):
            f = (k + 0.5) / 7
            A.add(box(NW + 0.4, 0.07, s / 7 + 0.04), "#b4502e" if k % 2 else "#a8462a", M(0, 1.6 * (1 - f) + 0.08, sz * (NW / 2 + 0.3) * f, sz * ang, 0, 0))
    A.add(cyl(0.12, 0.12, NW + 0.5, 8), "#8e3a22", M(0, 1.66, 0, 0, 0, pi / 2))


@asset("no_roof_terrace", "nhaong", ground=False, note="roof terrace 4 × 4 m: parapet, pergola and potted plants; paint A = walls")
def no_roof_terrace(A):
    parapet(A)
    for x in (-1.7, 1.7):
        for z in (-1.7, 0.6):
            A.add(box(0.1, 2.3, 0.1), "#7a5a3a", M(x, 1.15, z))
    for k in range(7):
        A.add(box(3.7, 0.08, 0.06), "#7a5a3a", M(0, 2.33, -1.7 + k * 0.38))
    rnd = random.Random(31)
    crown(A, rnd, 0, 2.5, -0.6, 1.4, 0.2, 1.0, 6, LEAF, 0.4, 0.6, 0.4)
    for x, z in ((-1.4, 1.4), (1.4, 1.4), (1.4, -1.5)):
        A.add(lathe([(0.15, 0), (0.22, 0.4), (0, 0.38)], 8), "#b4502e", M(x, 0.05, z))
        crown(A, rnd, x, 0.75, z, 0.3, 0.3, 0.3, 3, LEAF, 0.6, 0.85, 0.9)


# ======================================================== landmarks (original stylised models) ==========================
def arch_hole(A, x, y, w, h, z, depth=0.3, col="#2f2a26", ry=0.0, at=(0.0, 0.0)):
    """A dark arched opening (a box with a half-round top) set into a wall face; ry turns it about `at` (x, z)."""
    m = M(at[0], 0, at[1], 0, ry, 0)
    A.add(box(w, h - w / 2, depth), col, m @ M(x, y + (h - w / 2) / 2, z))
    A.add(cyl(w / 2, w / 2, depth, 10), col, m @ M(x, y + h - w / 2, z, pi / 2, 0, 0))


@asset("lm_benthanh_tower", "lm-hcm", ao_r=3.0, note="market clock tower with its front wings (stylised, original)")
def lm_benthanh_tower(A):
    cream, trim, roof = "#efe2bc", "#d9c690", "#a8462a"
    A.add(box(6.5, 14, 6.5), cream, M(0, 7, 0), bev=0.1)
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(box(0.9, 14.2, 0.9), trim, M(sx * 3.0, 7.1, sz * 3.0))
    for ry in (0, pi / 2, pi, -pi / 2):
        arch_hole(A, 0, 0, 3.2, 6.5, 3.2, 0.3, "#3a3028", ry)
        A.add(box(4.8, 0.5, 0.4), trim, M(0, 9.4, 0) @ M(0, 0, 0, 0, ry, 0) @ M(0, 0, 3.3))
        A.add(box(1.2, 2.0, 0.2), "#3a3028", M(0, 0, 0, 0, ry, 0) @ M(0, 11.6, 3.28))
    A.add(box(7.4, 0.9, 7.4), trim, M(0, 14.4, 0), bev=0.1)
    A.add(box(4.8, 4.6, 4.8), cream, M(0, 17.1, 0), bev=0.08)
    for k in range(4):
        a = k * pi / 2
        A.add(cyl(1.55, 1.55, 0.18, 20), trim, M(sin(a) * 2.42, 17.1, cos(a) * 2.42, 0, a, 0) @ M(0, 0, 0, pi / 2, 0, 0))
        A.add(cyl(1.35, 1.35, 0.22, 20), "#fbfbf2", M(sin(a) * 2.45, 17.1, cos(a) * 2.45, 0, a, 0) @ M(0, 0, 0, pi / 2, 0, 0))
        A.add(box(0.12, 1.0, 0.06), DARK, M(0, 0, 0, 0, a, 0) @ M(0, 17.5, 2.58))
        A.add(box(0.7, 0.12, 0.06), DARK, M(0, 0, 0, 0, a, 0) @ M(0.3, 17.1, 2.58))
    A.add(box(5.6, 0.5, 5.6), trim, M(0, 19.6, 0))
    A.add(cone(4.0, 3.0, 4), roof, M(0, 21.3, 0, 0, pi / 4, 0))
    A.add(lathe([(0.25, 0), (0.18, 0.8), (0.3, 1.0), (0, 1.8)], 8), trim, M(0, 22.6, 0))
    for sx in (1, -1):  # front wings with arched windows and a tiled eave
        A.add(box(12, 7.5, 6), cream, M(sx * 9.2, 3.75, -0.5), bev=0.08)
        A.add(box(12.6, 0.6, 6.6), trim, M(sx * 9.2, 7.6, -0.5))
        A.add(hip(6.6, 12.6, 2.0, 0), roof, M(sx * 9.2, 7.9, -0.5, 0, pi / 2, 0))
        for k in range(3):
            arch_hole(A, sx * (5.5 + k * 3.4), 1.2, 1.6, 4.0, 2.55, 0.12)


@asset("lm_benthanh_hall", "lm-hcm", ao_r=4.0, note="the market hall behind the tower: long nave with a raised clerestory (front at z=0)")
def lm_benthanh_hall(A):
    cream, trim, roof = "#efe2bc", "#d9c690", "#9c4a2c"
    L, Wd = 70.0, 44.0
    A.add(box(Wd, 8, L), cream, M(0, 4, -L / 2), bev=0.1)
    A.add(box(Wd + 0.8, 0.7, L + 0.8), trim, M(0, 8.1, -L / 2))
    A.add(gable(Wd, L, 5.0, 0.8), roof, M(0, 8.4, -L / 2))
    A.add(box(14, 4, L - 4), cream, M(0, 12.2, -L / 2))
    A.add(box(14.2, 2.0, L - 4.2), GLASS, M(0, 12.4, -L / 2))
    A.add(gable(14, L - 4, 2.8, 0.6), roof, M(0, 14.2, -L / 2))
    for side in (1, -1):
        for k in range(10):
            arch_hole(A, 0, 1.0, 2.2, 5.0, 0, 0.15, "#3a3028", pi / 2, (side * (Wd / 2 + 0.02), -4 - k * 6.6))


@asset("lm_ducba", "lm-hcm", ao_r=5.0, note="red-brick cathedral with twin spired towers, rose window, apse (front at +z)")
def lm_ducba(A):
    brick, slate, stone = "#b8644a", "#4f5a62", "#d9cfc0"
    L, Wd = 60.0, 22.0
    A.add(box(Wd, 18, L), brick, M(0, 9, -L / 2 + 4), bev=0.12)
    A.add(gable(Wd, L, 9, 0.6), slate, M(0, 18, -L / 2 + 4))
    A.add(lathe([(11, 0), (11, 18), (0, 26)], 12), brick, M(0, 0, -L + 4, 0, 0, 0, 1, 1, 0.8))
    A.add(box(32, 14, 12), brick, M(0, 7, -L * 0.62), bev=0.1)  # the transept
    A.add(gable(12, 32, 6, 0.4), slate, M(0, 14, -L * 0.62, 0, pi / 2, 0))
    for sx in (1, -1):
        tx = sx * 9.5
        A.add(box(8, 34, 8), brick, M(tx, 17, 5), bev=0.15)
        for y in (12, 24, 33.5):
            A.add(box(8.6, 0.8, 8.6), stone, M(tx, y, 5))
        for ry in (0, pi / 2, pi, -pi / 2):
            A.add(box(1.8, 5.5, 0.3), "#2f2a26", M(tx, 0, 5) @ M(0, 0, 0, 0, ry, 0) @ M(0, 28.5, 4.0))
        A.add(cone(5.4, 17, 4), slate, M(tx, 42.5, 5, 0, pi / 4, 0))
        for px in (-3.6, 3.6):
            for pz in (-3.6, 3.6):
                A.add(cone(0.6, 3.5, 4), slate, M(tx + px, 35.5, 5 + pz))
        A.add(box(0.25, 2.4, 0.25), stone, M(tx, 52.2, 5))
        A.add(box(1.3, 0.25, 0.25), stone, M(tx, 52.6, 5))
    A.add(box(11, 20, 3), brick, M(0, 10, 5.5), bev=0.1)
    A.add(gable(11, 3, 5, 0.2), brick, M(0, 20, 5.5))
    A.add(cyl(2.6, 2.6, 0.3, 20), stone, M(0, 15.5, 7.0, pi / 2, 0, 0))
    A.add(cyl(2.1, 2.1, 0.35, 20), "#5f7f9a", M(0, 15.5, 7.05, pi / 2, 0, 0))
    for x, w, h in ((0, 3.2, 7), (-6.5, 2.2, 5.5), (6.5, 2.2, 5.5)):
        arch_hole(A, x, 0, w, h, 7.0 if x == 0 else 9.05, 0.3)
    for k in range(9):
        for sx in (1, -1):
            arch_hole(A, 0, 6, 2.0, 7, 0, 0.15, "#3f4a5a", pi / 2, (sx * (Wd / 2 + 0.02), -6 - k * 5.4))


@asset("lm_thaprua", "lm-hn", ao_r=1.5, note="small three-tier tower on a lake islet with arched openings (stylised, original)")
def lm_thaprua(A):
    stone, moss, roof = "#d9cfb4", "#9a957e", "#8e8a78"
    A.add(lathe([(8.5, -0.4), (8.2, 0.2), (6.5, 0.6), (3, 0.8), (0, 0.85)], 20), "#7f8f62")
    A.add(lathe([(8.6, -0.4), (8.7, 0.1), (8.3, 0.25)], 20), "#8a8578")
    for i, (w, h, y) in enumerate(((4.6, 3.4, 0.8), (3.7, 2.7, 4.2), (2.7, 2.3, 6.9))):
        A.add(box(w, h, w), stone if i else moss, M(0, y + h / 2, 0), bev=0.06)
        A.add(box(w + 0.4, 0.22, w + 0.4), stone, M(0, y + h + 0.11, 0))
        for ry in (0, pi / 2, pi, -pi / 2):
            m = M(0, 0, 0, 0, ry, 0)
            n = 3 if i == 0 else 1
            for k in range(n):
                x = (k - (n - 1) / 2) * (w / 3.2)
                bw = 0.75 if i == 0 else 0.7
                A.add(box(bw, h * 0.55 - bw / 2, 0.2), "#3a3830", m @ M(x, y + 0.35 + (h * 0.55 - bw / 2) / 2, w / 2))
                A.add(cyl(bw / 2, bw / 2, 0.2, 8), "#3a3830", m @ M(x, y + 0.35 + h * 0.55 - bw / 2, w / 2, pi / 2, 0, 0))
    A.add(cone(2.3, 1.5, 4), roof, M(0, 10.2, 0, 0, pi / 4, 0))
    A.add(lathe([(0.25, 0), (0.35, 0.3), (0.15, 0.6), (0, 1.0)], 8), stone, M(0, 10.9, 0))
    rnd = random.Random(41)
    for a in (2.2, 4.0):
        crown(A, rnd, sin(a) * 6, 2.3, cos(a) * 6, 1.4, 1.5, 1.4, 4, LEAF, 0.5, 0.75, 0.9)
        A.add(cyl(0.12, 0.16, 1.6, 6), "#6b4f35", M(sin(a) * 6, 1.4, cos(a) * 6))


def dragon_scales(A, pts, every=2, h=0.9):
    for i in range(1, len(pts) - 1, every):
        p, q = pts[i - 1], pts[i + 1]
        a = atan2(q[1] - p[1], q[2] - p[2])
        A.add(cone(0.5, h, 4), "#c48a12", M(pts[i][0], pts[i][1] + 1.3, pts[i][2], -a, 0, 0, 0.5, 1, 1.2))


@asset("lm_caurong_seg", "lm-dn", ao_r=3.0, note="Cầu Rồng: one 40 m hump of the golden dragon arch (tile along the bridge; deck at y=0)")
def lm_caurong_seg(A):
    L = 40.0
    pts = [(0, 1.0 + 13.0 * sin(pi * k / 24), -L / 2 + L * k / 24) for k in range(25)]
    A.add(sweep(pts, 1.6, 10), "#d9a521")
    dragon_scales(A, pts)
    for k in range(4, 21, 4):
        x, y, z = pts[k]
        A.add(cyl(0.12, 0.12, y, 5), "#8a8e93", M(0, y / 2, z))
    A.add(box(4.0, 1.0, L), "#c9c4b8", M(0, -0.5, 0))


@asset("lm_caurong_head", "lm-dn", ao_r=2.0, note="Cầu Rồng: the dragon's head on a rising neck (faces +z; deck at y=0)")
def lm_caurong_head(A):
    gold, deep = "#d9a521", "#b3801a"
    pts = [(0, 1.0 + 10 * sin(pi * 0.5 * k / 10), -16 + 16 * k / 10) for k in range(11)]
    A.add(sweep(pts, [1.6] * 8 + [1.8, 2.0, 2.1], 10), gold)
    dragon_scales(A, pts)
    hy, hz = pts[-1][1] + 1.2, 1.5
    A.add(sphere(2.6, 12, 8), gold, M(0, hy, hz, 0, 0, 0, 1, 0.85, 1.4))
    A.add(capsule(1.0, 2.2, 10, 6), gold, M(0, hy - 0.4, hz + 3.4, pi / 2, 0, 0, 1.3, 1, 0.8))
    A.add(capsule(0.7, 2.0, 8, 4), deep, M(0, hy - 1.6, hz + 3.0, pi / 2 - 0.25, 0, 0, 1.2, 1, 0.6))
    for sx in (1, -1):
        A.add(sweep([(sx * 0.9, hy + 1.5, hz - 0.5), (sx * 1.6, hy + 3.0, hz - 1.6), (sx * 1.8, hy + 3.6, hz - 3.2)], [0.35, 0.22, 0.05], 6), deep)
        A.add(sphere(0.45, 8, 6), "#f4f1e8", M(sx * 1.35, hy + 0.7, hz + 1.6))
        A.add(sphere(0.24, 6, 4), DARK, M(sx * 1.52, hy + 0.75, hz + 1.85))
        A.add(sweep([(sx * 0.8, hy - 0.5, hz + 4.2), (sx * 2.2, hy - 1.0, hz + 4.6), (sx * 3.2, hy - 0.4, hz + 3.6)], [0.14, 0.1, 0.03], 5), deep)
    for k in range(6):
        A.add(cone(0.35, 1.4, 4), deep, M(0, hy + 2.1 - k * 0.2, hz - 0.5 - k * 0.8, -0.6, 0, 0))


@asset("lm_caurong_tail", "lm-dn", ao_r=2.0, note="Cầu Rồng: the tail curling up from the deck (faces +z; deck at y=0)")
def lm_caurong_tail(A):
    pts, rad = [], []
    for k in range(22):
        f = k / 21
        a = f * 1.6 * pi
        pts.append((0, 1.0 + 6.0 * (1 - cos(a)) * (1 - 0.35 * f), 12 * f - 6 * sin(a) * f))
        rad.append(1.6 * (1 - 0.85 * f) + 0.1)
    A.add(sweep(pts, rad, 10), "#d9a521")
    dragon_scales(A, pts, 2, 0.7)
    A.add(cone(1.0, 2.4, 6), "#b3801a", M(*pts[-1], 2.2, 0, 0))


# ======================================================== mid-rise, towers, colonial (G1.7) ==========================
# Facade modules for the big-city centres (pack "midrise", loaded for hcm/hn/dn): the same convention as the nhà ống
# modules (4 m wide, origin at the bottom centre of the front wall line, the wall going back to z = -0.25, details
# forward; world.js scales x to the wall's bays and y to the storeys). Shophouse blocks of 5–12 floors (shop, AC,
# balcony, sign floors and a cornice cap), glass towers (lobby, a 4-storey curtain-wall module in two patterns and a
# crown) and colonial-era facades (arcaded ground floor, shuttered French windows, cornice with a balustrade).
MGH, MFH, TFH = 4.2, 3.3, 3.6  # block ground floor, block floor, tower floor
TGLASS = "#182a38"  # dark enough for the night-window rule (world.js holed "kit": luminance < 0.16, blue > red)
SILVER = "#c9d1d6"


def ac_unit(A, x, y, z):
    """An air-conditioner condenser on a bracket (grey box, dark fan grille)."""
    A.add(box(0.8, 0.55, 0.32), "#d9dcde", M(x, y, z), bev=0.02)
    A.add(cyl(0.2, 0.2, 0.03, 10), "#3a3d40", M(x - 0.12, y, z + 0.16, pi / 2, 0, 0))
    A.add(box(0.85, 0.04, 0.4), "#6a6e73", M(x, y - 0.3, z - 0.02))


SKYGL = "#5d7b93"  # the sky in the upper panes (the dark lower panes light up at night)


def pane(A, x, y, w, h, z=-0.18):
    """Glass in two tones: the sky reflected above, the dark room below."""
    A.add(box(w, h * 0.55, 0.05), SKYGL, M(x, y + h * 0.725, z))
    A.add(box(w, h * 0.45, 0.05), TGLASS, M(x, y + h * 0.225, z))


def bay_frame(A, h=MFH):
    """The block's bay rhythm: a pilaster on the left edge and a floor ledge (they catch the light and the baked AO)."""
    A.add(box(0.3, h, 0.32), "#e4e4e4", M(-1.85, h / 2, 0.1), tint=1)
    A.add(box(4.0, 0.18, 0.36), "#ececec", M(0, 0.09, 0.12), tint=1)


def mwin(A, x, y, w, h):
    """A plain aluminium window: two-tone glass, a silver frame and a sill."""
    pane(A, x, y, w, h)
    A.add(box(w + 0.1, 0.08, 0.22), "#e6e2d8", M(x, y - 0.03, -0.06))
    A.add(box(0.05, h, 0.05), SILVER, M(x, y + h / 2, -0.15))


@asset("mr_shop", "midrise", ground=True, note="block ground floor 4 × 4.2 m: glass shop front, roll shutter box, a blank sign panel; paint A = facade, paint B = sign")
def mr_shop(A):
    wall(A, MGH, [(0, 0, 3.4, 3.0)])
    A.add(box(3.4, 3.0, 0.05), "#4a5862", M(0, 1.5, -0.2))
    for x in (-0.85, 0.85):
        A.add(box(0.05, 3.0, 0.06), SILVER, M(x, 1.5, -0.16))
    A.add(box(3.4, 0.06, 0.06), SILVER, M(0, 2.3, -0.16))
    A.add(box(3.5, 0.28, 0.3), "#8c9196", M(0, 3.12, -0.02))
    A.add(box(3.9, 0.85, 0.1), W, M(0, 3.72, 0.07), tint=2, bev=0.02)
    A.add(box(3.96, 0.05, 0.14), "#3a3d40", M(0, 3.28, 0.07))
    for i, (x, h, c) in enumerate([(-1.2, 1.4, "#e8c35a"), (1.1, 1.1, "#d8483a")]):
        A.add(box(0.5, h, 0.5), c, M(x, h / 2, -0.9))


@asset("mr_floor_ac", "midrise", ground=False, note="block floor 4 × 3.3 m: a wide window and an AC unit under it; paint A = facade")
def mr_floor_ac(A):
    wall(A, MFH, [(-0.3, 0.95, 2.6, 1.6)])
    mwin(A, -0.3, 0.95, 2.6, 1.6)
    bay_frame(A)
    ac_unit(A, 1.35, 0.55, 0.18)


@asset("mr_floor_balc", "midrise", ground=False, note="block floor 4 × 3.3 m: balcony with a solid parapet, glass door, AC unit and plants; paint A = facade")
def mr_floor_balc(A):
    wall(A, MFH, [(-0.5, 0.1, 1.9, 2.4)])
    pane(A, -0.5, 0.1, 1.9, 2.4, -0.2)
    A.add(box(0.05, 2.4, 0.06), SILVER, M(-0.5, 1.3, -0.16))
    A.add(box(4.0, 0.16, 1.0), "#d8d2c4", M(0, 0.08, 0.5))
    A.add(box(4.0, 0.75, 0.1), W, M(0, 0.53, 0.95), tint=1)
    for sx in (1, -1):
        A.add(box(0.1, 0.75, 0.9), W, M(sx * 1.95, 0.53, 0.5), tint=1)
    A.add(box(4.0, 0.05, 0.06), "#2f3236", M(0, 1.05, 0.95))
    ac_unit(A, 1.2, 0.45, 0.45)
    rnd = random.Random(41)
    A.add(lathe([(0.13, 0), (0.18, 0.28), (0, 0.27)], 7), "#b4502e", M(-1.55, 0.16, 0.55))
    crown(A, rnd, -1.55, 0.95, 0.55, 0.35, 0.45, 0.35, 2, LEAF, 0.7, 0.9, 0.9)


@asset("mr_floor_sign", "midrise", ground=False, note="block floor 4 × 3.3 m: a blank sign board on the facade and a vertical blade sign; paint A = facade, paint B = signs")
def mr_floor_sign(A):
    wall(A, MFH, [(-0.6, 2.2, 2.2, 0.8)])
    mwin(A, -0.6, 2.2, 2.2, 0.8)
    bay_frame(A)
    A.add(box(3.7, 1.5, 0.12), W, M(-0.05, 1.15, 0.1), tint=2, bev=0.02)
    A.add(box(3.8, 1.6, 0.06), "#3a3d40", M(-0.05, 1.15, 0.02))
    A.add(box(0.12, 2.6, 0.9), W, M(1.86, 1.6, 0.55), tint=2, bev=0.02)
    A.add(box(0.16, 2.7, 0.06), "#3a3d40", M(1.86, 1.6, 0.08))


@asset("mr_cap", "midrise", ground=False, note="block cornice cap 4 m: a projecting slab and band over the top floor; paint A = facade")
def mr_cap(A):
    A.add(box(4.0, 0.22, 0.45), W, M(0, 0.11, 0.1), tint=1)
    A.add(box(4.0, 0.7, 0.2), "#e8e8e8", M(0, 0.57, 0.0), tint=1)


@asset("tw_lobby", "midrise", ground=True, note="glass tower lobby 4 × 6 m: tall glazing, stone piers and a canopy; paint A = piers and canopy")
def tw_lobby(A):
    A.add(box(4.0, 6.0, 0.25), TGLASS, M(0, 3.0, -0.2))
    for x in (-1.0, 0.0, 1.0):
        A.add(box(0.06, 5.4, 0.08), SILVER, M(x, 2.7, -0.04))
    A.add(box(4.0, 0.08, 0.08), SILVER, M(0, 3.2, -0.04))
    A.add(box(0.36, 6.0, 0.4), W, M(-1.82, 3.0, 0.05), tint=1)
    A.add(box(4.0, 0.6, 0.4), W, M(0, 5.7, 0.05), tint=1)
    A.add(box(4.0, 0.2, 1.8), W, M(0, 4.3, 0.9), tint=1)


@asset("tw_glass", "midrise", ground=False, note="glass tower: 4 storeys of curtain wall 4 × 14.4 m, spandrel bands and mullions; paint A = spandrels")
def tw_glass(A):
    A.add(box(4.0, 4 * TFH, 0.25), TGLASS, M(0, 2 * TFH, -0.125))
    for k in range(4):
        A.add(box(4.0, 0.75, 0.05), W, M(0, k * TFH + 0.375, 0.02), tint=1)
        pane(A, 0, k * TFH + 0.75, 4.0, TFH - 0.75, 0.01)
    A.add(box(0.14, 4 * TFH, 0.14), SILVER, M(-1.93, 2 * TFH, 0.05))
    for x in (-0.65, 0.65):
        A.add(box(0.06, 4 * TFH, 0.08), SILVER, M(x, 2 * TFH, 0.03))


@asset("tw_fins", "midrise", ground=False, note="glass tower: 4 storeys 4 × 14.4 m with vertical sun fins and thin floor lines; paint A = fins")
def tw_fins(A):
    A.add(box(4.0, 4 * TFH, 0.25), TGLASS, M(0, 2 * TFH, -0.125))
    for k in range(4):
        A.add(box(4.0, 0.12, 0.08), SILVER, M(0, k * TFH + 0.06, 0.03))
        pane(A, 0, k * TFH + 0.12, 4.0, TFH - 0.12, 0.01)
    for x in (-1.5, -0.5, 0.5, 1.5):
        A.add(box(0.1, 4 * TFH, 0.5), W, M(x, 2 * TFH, 0.25), tint=1)


@asset("tw_crown", "midrise", ground=False, note="glass tower crown 4 × 3 m: a louvred screen over the roof plant; paint A = frame")
def tw_crown(A):
    A.add(box(4.0, 0.3, 0.3), W, M(0, 0.15, 0.0), tint=1)
    A.add(box(4.0, 0.3, 0.3), W, M(0, 2.85, 0.0), tint=1)
    for k in range(6):
        A.add(box(4.0, 0.08, 0.26), SILVER, M(0, 0.6 + k * 0.38, 0.0, -0.5, 0, 0))
    A.add(box(0.2, 3.0, 0.3), W, M(-1.9, 1.5, 0.0), tint=1)


CO_GH, CO_FH = 4.6, 4.2  # colonial ground floor, upper floor


@asset("co_ground", "midrise", ground=True, note="colonial-era ground floor 4 × 4.6 m: rusticated base, an arched door with a fanlight and keystone; paint A = facade")
def co_ground(A):
    wall(A, CO_GH, [(0, 0, 2.0, 2.6)])
    arch_hole(A, 0, 0, 2.0, 3.6, -0.1, depth=0.22, col="#2a3a46")
    A.add(box(0.05, 2.6, 0.06), "#5a4a3a", M(0, 1.3, -0.08))
    for y in (0.9, 1.8, 2.7, 3.6):
        A.add(box(0.95, 0.06, 0.04), "#d0d0d0", M(-1.52, y, 0.02), tint=1)
        A.add(box(0.95, 0.06, 0.04), "#d0d0d0", M(1.52, y, 0.02), tint=1)
    A.add(box(0.36, 0.5, 0.12), "#f4f4f4", M(0, 3.45, 0.04), tint=1)
    A.add(box(4.0, 0.3, 0.3), "#f4f4f4", M(0, 4.45, 0.08), tint=1)
    A.add(box(4.0, 0.35, 0.1), "#b8b8b8", M(0, 0.18, 0.04), tint=1)


@asset("co_floor", "midrise", ground=False, note="colonial-era upper floor 4 × 4.2 m: a tall French window with green shutters, pediment, pilasters and an iron balconette; paint A = facade")
def co_floor(A):
    wall(A, CO_FH, [(0, 0.5, 1.3, 2.6)])
    A.add(box(1.3, 2.6, 0.05), GLASS, M(0, 1.8, -0.2))
    A.add(box(0.05, 2.6, 0.06), "#efe9dc", M(0, 1.8, -0.17))
    for sx in (1, -1):
        A.add(box(0.62, 2.6, 0.05), "#3d7a52", M(sx * 0.98, 1.8, 0.04))
        for k in range(6):
            A.add(box(0.5, 0.025, 0.03), "#2f6a45", M(sx * 0.98, 0.75 + k * 0.42, 0.07))
        A.add(box(0.32, CO_FH, 0.14), "#fafafa", M(sx * 1.84, CO_FH / 2, 0.07), tint=1)
    A.add(box(1.8, 0.16, 0.24), "#f4f4f4", M(0, 3.25, 0.1), tint=1)
    A.add(gable(1.9, 0.24, 0.42), "#f4f4f4", M(0, 3.33, 0.1), tint=1)
    A.add(box(1.7, 0.1, 0.55), "#d8d2c4", M(0, 0.45, 0.28))
    A.add(box(1.7, 0.05, 0.05), "#2f3236", M(0, 1.45, 0.53))
    for i in range(9):
        A.add(box(0.025, 0.95, 0.025), "#2f3236", M(-0.8 + i * 0.2, 0.97, 0.53))
    A.add(box(4.0, 0.14, 0.18), "#f4f4f4", M(0, 0.07, 0.05), tint=1)


@asset("co_cornice", "midrise", ground=False, note="colonial-era cornice 4 × 1.5 m: a moulded cornice and a balustrade; paint A = facade")
def co_cornice(A):
    A.add(box(4.0, 0.18, 0.55), "#f4f4f4", M(0, 0.09, 0.17), tint=1)
    A.add(box(4.0, 0.14, 0.4), "#e0e0e0", M(0, 0.25, 0.1), tint=1)
    A.add(box(4.0, 0.12, 0.3), W, M(0, 0.38, 0.05), tint=1)
    for i in range(8):
        A.add(lathe([(0.07, 0), (0.1, 0.18), (0.05, 0.4), (0.08, 0.62)], 4, pi / 4), "#f4f4f4", M(-1.75 + i * 0.5, 0.44, 0.02), tint=1)
    A.add(box(4.0, 0.14, 0.32), W, M(0, 1.15, 0.02), tint=1)
    A.add(box(0.36, 0.84, 0.36), W, M(-1.82, 0.86, 0.02), tint=1)


# ======================================================== build =========================================================
LANDMARK_PACKS = {"hcm": ["lm-hcm", "midrise"], "hn": ["lm-hn", "midrise"], "dn": ["lm-dn", "midrise"]}  # (+ G1.7 big-city facades)


def write_table(kit):
    """Refresh the "## Assets" section of web/assets/game/ASSETS.md from kit.json (the text above it is kept)."""
    path = os.path.join(OUT, "ASSETS.md")
    head = open(path).read().split("## Assets")[0] if os.path.exists(path) else "# Role-play asset kit\n\n"
    out = [f"## Assets (mirrors kit.json; total {kit['total_bytes'] / 1024:.0f} kB)\n"]
    for pack, v in kit["packs"].items():
        out.append(f"\n### `{pack}` — {v['file']}, {v['bytes'] / 1024:.1f} kB ({len(v['assets'])} assets)\n\n"
                   "| asset | size x×y×z m | tris | paints | what |\n|---|---|---|---|---|")
        for n in v["assets"]:
            a = kit["assets"][n]
            paints = {(): "—", (1,): "A", (2,): "B", (1, 2): "A+B"}[tuple(a["tint"])]
            out.append(f"| `{n}` | {'×'.join(f'{x:.1f}' for x in a['size'])} | {a['tris']} | {paints} | {a['note']} |")
    with open(path, "w") as f:
        f.write(head + "\n".join(out) + "\n")


# culture3d: the iconic objects (vehicles, boats, street culture, signs) are made in vnkit_c.py, executed here in this
# namespace (it uses the helpers above). It replaces models by id (same id, same pack: code keeps working) and adds the
# "culture" pack; vnkit_v.py / vnkit_n.py run this file's text, so their replaced ids go through it too.
exec(compile(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "vnkit_c.py")).read(), "vnkit_c.py", "exec"))  # noqa: S102


def main():
    want = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0  # no vnkit.blend1 backups
    os.makedirs(OUT, exist_ok=True)
    kit_path = os.path.join(OUT, "kit.json")
    kit = json.load(open(kit_path)) if want and os.path.exists(kit_path) else {"packs": {}, "assets": {}}
    packs = {}
    for fn, name, pack, kw in REG:
        if want and pack not in want:
            continue
        A = Asset(name, pack, **kw)
        fn(A)
        packs.setdefault(pack, []).append(A)
    for pack, assets in packs.items():
        col = bpy.data.collections.new(pack)
        bpy.context.scene.collection.children.link(col)
        recs = [a.build(col) for a in assets]
        raw = write_glb(recs, os.path.join(OUT, f"_{pack}.glb"))
        os.remove(os.path.join(OUT, f"_{pack}.glb"))
        gz = gzip.compress(raw, 9, mtime=0)
        with open(os.path.join(OUT, f"{pack}.glb.gz"), "wb") as f:
            f.write(gz)
        kit["packs"][pack] = {"file": f"{pack}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw), "assets": [r["name"] for r in recs]}
        for k in [k for k, v in kit["assets"].items() if v["pack"] == pack]:
            del kit["assets"][k]
        for r in recs:
            kit["assets"][r["name"]] = {"pack": pack, "size": r["size"], "min": r["min"], "verts": r["verts"], "tris": r["tri_count"], "tint": r["tint"], "note": r["note"], **({"pbr": True} if r.get("rm") else {})}
        print(f"pack {pack}: {len(recs)} assets, glb {len(raw)} B, gz {len(gz)} B")
    kit["version"] = 1
    kit["format"] = "gzip of a GLB (KHR_mesh_quantization), one node per asset; COLOR_0 rgb = colour × baked AO, alpha = tint code / 2"
    kit["source"] = "tools/blender/vnkit.py (original models made in code; no third-party meshes)"
    kit["scenes"] = LANDMARK_PACKS
    kit["core"] = ["trees", "vehicles", "people", "props", "nhaong", "boats", "animals"]
    kit["packs"] = dict(sorted(kit["packs"].items()))
    kit["assets"] = dict(sorted(kit["assets"].items()))
    kit["total_bytes"] = sum(p["bytes"] for p in kit["packs"].values())
    # light devices load a pack's LOD1 file instead of LOD0 when tools/lod.py made one (assets.js setLite; same names)
    kit["lite"] = {p: f"lod/{p}-l1.glb.gz" for p in kit["packs"] if os.path.exists(os.path.join(OUT, "lod", f"{p}-l1.glb.gz"))}
    with open(kit_path, "w") as f:
        json.dump(kit, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(kit)
    if not want:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "tools", "blender", "vnkit.blend"), compress=True)
    print("total gz bytes", kit["total_bytes"])


main()
