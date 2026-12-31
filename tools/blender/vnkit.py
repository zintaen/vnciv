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
from vnkit_lib import Asset, M, lathe, cyl, cone, sphere, capsule, box, loft, sweep, prism, gable, gable_end, bush, bloom, hip, ico, trim_glb_resources  # noqa: E402
from glb import write_glb  # noqa: E402
from vnkit_mh import dress_panels, mh_figure, mh_rider, mh_pillion  # noqa: E402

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
    """A leafy crown in an ellipsoid (varied greens; rmin, rmax, squash: of the balls it was once made of)."""
    bush(A, rnd, (cx, cy, cz), (rx, ry, rz), 14 * n, greens)


# ======================================================== trees =========================================================
@asset("tree_bang", "trees", note="cây bàng: branches in tiers carrying broad, full leaf layers that close into one wide crown, ~8 m")
def tree_bang(A):
    rnd = random.Random(1)
    A.add(lathe([(0.26, 0), (0.2, 2.4), (0.14, 3.4), (0, 3.6)], 7), "#5f4a36")
    for y, R in [(3.1, 3.3), (4.3, 2.8), (5.4, 2.1), (6.3, 1.3)]:
        for i in range(3 if R > 1.5 else 0):
            a = i * 2.1 + y
            A.add(cyl(0.05, 0.1, R * 0.8, 5), "#5f4a36", M(sin(a) * R * 0.38, y - 0.1, cos(a) * R * 0.38, 0, a, 0) @ M(0, 0, 0, pi / 2.3, 0, 0))
        # (the tiers overlap: each a thick layer of blobs, not a plate, so the crown reads as one canopy with shelves)
        crown(A, rnd, 0, y + 0.2, 0, R, 0.75, R, 6 if R > 2 else 4, LEAF[:5], 0.42, 0.62, 0.7)


@asset("tree_sao", "trees4", note="cây sao / sấu: tall straight trunk, a full rounded crown, ~14 m")
def tree_sao(A):
    rnd = random.Random(2)
    A.add(lathe([(0.32, 0), (0.24, 4), (0.17, 9), (0, 9.4)], 7), "#6e5a48")
    for a in (0.5, 2.6, 4.5):
        A.add(cyl(0.05, 0.09, 2.4, 5), "#6e5a48", M(sin(a) * 0.6, 8.4, cos(a) * 0.6, 0, a, 0) @ M(0, 0, 0, 0.75, 0, 0))
    crown(A, rnd, 0, 10.8, 0, 3.2, 3.0, 3.2, 14, ["#4f8a3c", "#5c9845", "#47803a", "#558f3e", "#3f7434"], 0.45, 0.65, 0.85)


@asset("tree_dau", "trees4", note="cây dầu: very tall pale trunk, small high crown, ~16 m")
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


@asset("palm_coconut", "trees7", note="dừa: leaning curved trunk, drooping fronds, coconuts, ~8 m")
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
def _graft(A, sub, m):
    """Add the faces of a sub-asset under matrix m (colours and tints kept)."""
    from mathutils import Vector
    o = len(A.V)
    A.V.extend(tuple(m @ Vector(v)) for v in sub.V)
    for f, c, t, fl in zip(sub.F, sub.fc, sub.ft, sub.ff):
        A.F.append(tuple(i + o for i in f)); A.fc.append(c); A.ft.append(t); A.ff.append(fl)


@asset("walker_base", "people", note="paint A = top, paint B = trousers")
def walker_base(A):
    mh_figure(A, height=1.69, hair="short", gender=0.6, target_tris=460)


@asset("walker_nonla", "people", note="nón lá; paint A = top, paint B = trousers")
def walker_nonla(A):
    anc = mh_figure(A, height=1.86, hair="bun", hat="nonla", gender=0.1, target_tris=480)
    t = anc["torso"]
    for k in range(3):
        A.add(box(0.025, 0.025, 0.015), "#efe6d2", t @ M(0.0, 0.05 - k * 0.06, 0.095), bev=0.004)


@asset("walker_aodai", "people", note="áo dài with front/back panels; paint A = the dress; white trousers")
def walker_aodai(A):
    anc = mh_figure(A, bottom="#f7f3ea", t_bot=0, hair="long", gender=0.0, height=1.69, target_tris=460)
    t, y = anc["torso"], anc["y"]
    A.add(cyl(0.058, 0.065, 0.055, 10), W, t @ M(0, 0.14, 0.0), tint=1)
    dress_panels(A, y, W, tint=1)
    A.add(box(0.032, 0.09, 0.016), "#d9cfc0", t @ M(0.055, 0.06, 0.088, 0, 0, -0.4))


@asset("walker_aobaba", "people", note="áo bà ba and a khăn rằn scarf; paint A = top, paint B = trousers")
def walker_aobaba(A):
    anc = mh_figure(A, hair="bun", gender=0.1, height=1.70, target_tris=460)
    t, y = anc["torso"], anc["y"]
    A.add(cyl(0.145, 0.185, 0.16, 12), W, M(0, y["hip"] + 0.04, 0.0), tint=1)
    for i in range(10):  # black-and-white checked khăn rằn scarf around neck
        a = 2 * pi * i / 10
        A.add(box(0.045, 0.04, 0.035), "#f2efe6" if i % 2 else "#2a2622",
              M(sin(a) * 0.075, y["neck"] - 0.015, cos(a) * 0.075, 0, a, 0))
    A.add(box(0.05, 0.16, 0.022), "#2a2622", t @ M(0.055, 0.05, 0.108, 0.15, 0, 0.15))


@asset("walker_school", "people", note="school uniform: white shirt, navy trousers, red scarf, a backpack (paint A)")
def walker_school(A):
    A.pbr = True
    anc = mh_figure(A, top="#f7f5ef", bottom="#24304f", t_top=0, t_bot=0, age=0.22, gender=0.5, height=1.53, target_tris=440)
    t, y = anc["torso"], anc["y"]
    A.add(cone(0.07, 0.16, 3), "#d0312d", M(0, y["neck"] - 0.05, 0.072, pi, 0, 0, 1, 1, 0.28))
    A.add(box(0.27, 0.34, 0.14), W, t @ M(0, -0.02, -0.125), tint=1, bev=0.04)


@asset("walker_office", "people", note="office: paint A = shirt, paint B = trousers; a tie and a briefcase")
def walker_office(A):
    anc = mh_figure(A, hair="short", gender=0.85, height=1.68, arms=((0.0, 0.0), (0.0, 0.05)), target_tris=460)
    t, y = anc["torso"], anc["y"]
    A.add(box(0.036, 0.24, 0.016), "#7a2a2a", t @ M(0, 0.02, 0.105), bev=0.006)
    A.add(box(0.15, 0.04, 0.09), W, M(0, y["neck"] - 0.005, 0.03), tint=1)
    A.add(box(0.085, 0.27, 0.36), "#3a2f28", M(-0.26, y["wrist"] - 0.16, 0.02), bev=0.02)


@asset("walker_hivis", "people", note="worker: hi-vis vest, hard hat; paint A = shirt, paint B = trousers")
def walker_hivis(A):
    anc = mh_figure(A, hat="hardhat", hair=None, gender=0.85, height=1.76, target_tris=460)
    t = anc["torso"]
    A.add(cyl(0.158, 0.165, 0.28, 12), "#f26b1d", t @ M(0, -0.01, 0.0, 0, 0, 0, 1.0, 1.0, 0.72))
    for dy in (-0.07, 0.05):
        A.add(cyl(0.163, 0.168, 0.032, 12), "#d9dde0", t @ M(0, dy, 0.0, 0, 0, 0, 1.0, 1.0, 0.72))


@asset("walker_elderly", "people", note="elderly, stooped with a cane; paint A = top, paint B = trousers")
def walker_elderly(A):
    anc = mh_figure(A, hair="bun", hair_c="#c9c6be", stoop=0.28, age=0.9, gender=0.1, height=1.55, target_tris=460)
    y = anc["y"]
    A.add(cyl(0.016, 0.016, 0.84, 6), "#6b4f35", M(-0.23, 0.41, 0.16, 0.14, 0, 0))
    A.add(sphere(0.028, 6, 4), "#6b4f35", M(-0.23, min(0.83, y["wrist"] + 0.04), 0.22))


# ======================================================== vehicles =====================================================
def wheel(A, x, y, z, r, w, seg=10, hub=METAL):
    A.add(cyl(r, r, w, seg), TYRE, M(x, y, z, 0, 0, pi / 2))
    A.add(cyl(r * 0.5, r * 0.5, w + 0.02, 8), hub, M(x, y, z, 0, 0, pi / 2))


def headlamp(A, y, z, r=0.07):
    A.add(sphere(r, 8, 5), "#fff3c4", M(0, y, z, 0, 0, 0, 1, 0.8, 0.6))


def mirrors(A, y, z, half=0.28):
    for sx in (1, -1):
        A.add(cyl(0.008, 0.008, 0.22, 4), DARK, M(sx * half, y + 0.08, z, 0, 0, -sx * 0.4))
        A.add(sphere(0.045, 6, 4), DARK, M(sx * (half + 0.07), y + 0.19, z, 0, 0, 0, 1, 0.7, 0.4))


def scooter_body(A, L=1.85, e=False):
    for zw, rw, ww in ((L * 0.35, 0.25, 0.11), (-L * 0.33, 0.25, 0.12)):
        A.add(cyl(rw, rw, ww, 14), "tyre", M(0, rw, zw, 0, 0, pi / 2))
        A.add(cyl(rw * 0.56, rw * 0.56, ww + 0.015, 10), "alu", M(0, rw, zw, 0, 0, pi / 2))
        A.add(cyl(rw * 0.22, rw * 0.22, ww + 0.03, 8), "steel_dark", M(0, rw, zw, 0, 0, pi / 2))
    for sx in (1, -1):
        A.add(cyl(0.02, 0.02, 0.50, 6), "steel_dark", M(sx * 0.06, 0.52, L * 0.31, -0.32, 0, 0))
    A.add(box(0.44, 0.78, 0.14), "paint", M(0, 0.68, L * 0.3, -0.32), tint=1, bev=0.05)            # front apron
    A.add(box(0.2, 0.12, 0.42), "paint", M(0, 0.33, L * 0.36, 0.25), tint=1, bev=0.04)              # front fender
    A.add(box(0.34, 0.07, 0.58), "plastic_black", M(0, 0.32, 0.02), bev=0.02)                       # floorboard
    A.add(box(0.30, 0.015, 0.50), "rubber", M(0, 0.36, 0.02))                                       # floor mat
    A.add(capsule(0.23, 0.55, 12, 6), "paint", M(0, 0.55, -L * 0.22, pi / 2, 0, 0, 1, 1, 0.82), tint=1)  # rear body
    A.add(box(0.31, 0.1, 0.66), "vinyl", M(0, 0.79, -L * 0.2), bev=0.04)                            # seat
    A.add(box(0.5, 0.1, 0.17), "paint", M(0, 1.02, L * 0.33, -0.2), tint=1, bev=0.04)               # handlebar cover
    A.add(sphere(0.07, 8, 5), "glass_lamp", M(0, 1.0 if e else 0.86, L * (0.39 if e else 0.4), 0, 0, 0, 1, 0.8, 0.6))
    if e:
        A.add(box(0.36, 0.04, 0.03), "glass_lamp", M(0, 0.86, L * 0.38))
    A.add(box(0.14, 0.06, 0.04), "lens_red", M(0, 0.64, -L * 0.48))
    if not e:
        A.add(cyl(0.04, 0.04, 0.5, 8), "steel_dark", M(-0.17, 0.3, -L * 0.3, pi / 2 - 0.15, 0, 0))
    for sx in (1, -1):
        A.add(cyl(0.008, 0.008, 0.22, 5), "steel_dark", M(sx * 0.28, 1.13, L * 0.33, 0, 0, -sx * 0.4))
        A.add(sphere(0.045, 6, 4), "plastic_black", M(sx * 0.35, 1.24, L * 0.33, 0, 0, 0, 1, 0.7, 0.4))
        A.add(cyl(0.015, 0.015, 0.12, 6), "rubber", M(sx * 0.25, 1.02, L * 0.31, 0, 0, pi / 2))


@asset("veh_scooter", "vehicles", note="xe tay ga; paint A = body, paint B = rider's shirt")
def veh_scooter(A):
    scooter_body(A)
    mh_rider(A, -0.3, 0.8, "#c0392b", reach=0.88, bar_y=1.04)


# the rows of parked bikes in front of the shops: the light bodies (~700 triangles; culture3d's detailed ones are ~3 k)
@asset("moto_park_scooter", "props", note="a parked xe tay ga, no rider (the street's rows of parked bikes); paint A = body")
def moto_park_scooter(A):
    scooter_body(A)


@asset("moto_park_underbone", "props", note="a parked xe số, no rider; paint A = body")
def moto_park_underbone(A):
    underbone_body(A)


@asset("veh_underbone", "vehicles", note="xe số (underbone); paint A = body, paint B = rider")
def veh_underbone(A):
    underbone_body(A)
    mh_rider(A, -0.28, 0.8, "#2f6db5", reach=0.75, bar_y=1.03)


def underbone_body(A):
    L = 1.9
    for zw, rw, ww in ((L * 0.33, 0.29, 0.08), (-L * 0.33, 0.29, 0.09)):
        A.add(cyl(rw, rw, ww, 14), "tyre", M(0, rw, zw, 0, 0, pi / 2))
        A.add(cyl(rw * 0.58, rw * 0.58, ww + 0.012, 10), "chrome", M(0, rw, zw, 0, 0, pi / 2))
        A.add(cyl(rw * 0.22, rw * 0.22, ww + 0.025, 8), "alu", M(0, rw, zw, 0, 0, pi / 2))
    A.add(sweep([(0, 0.98, L * 0.27), (0, 0.6, L * 0.12), (0, 0.42, -0.05), (0, 0.6, -0.4), (0, 0.72, -L * 0.33)], 0.05, 8), "paint", tint=1)
    A.add(box(0.36, 0.5, 0.1), "paint", M(0, 0.62, L * 0.2, -0.35), tint=1, bev=0.04)
    A.add(capsule(0.17, 0.4, 10, 4), "paint", M(0, 0.6, -0.42, pi / 2, 0, 0, 1, 1.15, 0.8), tint=1)
    A.add(box(0.26, 0.24, 0.32), "alu", M(0, 0.35, -0.02), bev=0.03)
    A.add(cyl(0.035, 0.035, 0.75, 8), "chrome", M(-0.15, 0.3, -0.42, pi / 2 - 0.1, 0, 0))
    A.add(box(0.27, 0.09, 0.62), "vinyl", M(0, 0.8, -0.32), bev=0.035)
    A.add(box(0.28, 0.03, 0.3), "steel_dark", M(0, 0.86, -L * 0.42))
    A.add(box(0.14, 0.06, 0.04), "lens_red", M(0, 0.76, -L * 0.49))
    for sx in (1, -1):
        A.add(cyl(0.02, 0.02, 0.7, 6), "chrome", M(sx * 0.07, 0.62, L * 0.31, -0.3, 0, 0))
        A.add(cyl(0.008, 0.008, 0.22, 5), "steel_dark", M(sx * 0.28, 1.10, L * 0.25, 0, 0, -sx * 0.4))
        A.add(sphere(0.045, 6, 4), "plastic_black", M(sx * 0.35, 1.21, L * 0.25, 0, 0, 0, 1, 0.7, 0.4))
        A.add(cyl(0.015, 0.015, 0.12, 6), "rubber", M(sx * 0.24, 1.02, L * 0.25, 0, 0, pi / 2))
    A.add(box(0.56, 0.04, 0.04), "steel_dark", M(0, 1.02, L * 0.25))
    A.add(box(0.22, 0.16, 0.16), "paint", M(0, 0.98, L * 0.29, -0.2), tint=1, bev=0.04)
    A.add(sphere(0.06, 8, 5), "glass_lamp", M(0, 0.98, L * 0.34, 0, 0, 0, 1, 0.8, 0.6))
    A.add(box(0.2, 0.08, 0.5), "paint", M(0, 0.6, L * 0.36, 0.3), tint=1, bev=0.03)


def _hs_add_part(A, V, F, col, tint=0, flat=False):
    """Append verified-outward (V, F) directly without _signed_volume reversal."""
    from vnkit_lib import MAT, RM0, hexc
    o = len(A.V)
    A.V.extend(V)
    if col in MAT:
        h, rough, metal = MAT[col]
        A.pbr = True
    else:
        h, rough, metal = col, RM0[0], RM0[1]
    c = hexc(h) + (rough, metal)
    for f in F:
        A.F.append(tuple(i + o for i in f))
        A.fc.append(c)
        A.ft.append(tint)
        A.ff.append(flat)


def _hs_subd_add(A, bm, mat_specs, levels=1, mirror_x=False, edge_creases=None):
    """Subdivide bmesh bm with Catmull-Clark + creases and append outward-facing polygons to Asset A."""
    import bmesh
    if mirror_x:
        layer = bm.edges.layers.float.get("crease")
        vmap = {}
        for v in list(bm.verts):
            if abs(v.co.x) < 1e-4:
                v.co.x = 0.0
                vmap[v] = v
            else:
                vmap[v] = bm.verts.new((-v.co.x, v.co.y, v.co.z))
        edges_orig = list(bm.edges)
        for f in list(bm.faces):
            nf = bm.faces.new(tuple(reversed([vmap[v] for v in f.verts])))
            nf.material_index = f.material_index
        bm.edges.ensure_lookup_table()
        if layer:
            for e in edges_orig:
                if e[layer] > 0.0:
                    ne = bm.edges.get((vmap[e.verts[0]], vmap[e.verts[1]]))
                    if ne:
                        ne[layer] = e[layer]
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.verts.index_update()
    bm.edges.index_update()
    bm.faces.index_update()

    me_in = bpy.data.meshes.new("_hs_tmp_in")
    bm.to_mesh(me_in)
    if edge_creases:
        cl = me_in.attributes.new("crease_edge", 'FLOAT', 'EDGE')
        for ei, val in edge_creases.items():
            if 0 <= ei < len(me_in.edges):
                cl.data[ei].value = val
    elif bm.edges.layers.float.get("crease"):
        layer = bm.edges.layers.float.get("crease")
        cl = me_in.attributes.new("crease_edge", 'FLOAT', 'EDGE')
        for e in bm.edges:
            if e[layer] > 0.0:
                cl.data[e.index].value = e[layer]
    bm.free()

    for idx in range(len(mat_specs)):
        m_tmp = bpy.data.materials.new(f"_hs_m{idx}")
        me_in.materials.append(m_tmp)

    ob = bpy.data.objects.new("_hs_tmp_ob", me_in)
    bpy.context.scene.collection.objects.link(ob)
    if levels > 0:
        mod = ob.modifiers.new("Subsurf", 'SUBSURF')
        mod.levels = levels
        mod.render_levels = levels
        mod.boundary_smooth = 'PRESERVE_CORNERS'
    deps = bpy.context.evaluated_depsgraph_get()
    ob_eval = ob.evaluated_get(deps)
    me_eval = bpy.data.meshes.new_from_object(ob_eval)

    V = [(v.co.x, v.co.y, v.co.z) for v in me_eval.vertices]
    by_mat = {}
    for p in me_eval.polygons:
        by_mat.setdefault(p.material_index, []).append(tuple(p.vertices))
    for mi, faces in by_mat.items():
        col, tint, flat = mat_specs[mi]
        used = {}
        sub_V, sub_F = [], []
        for f in faces:
            nf = []
            for vi in f:
                if vi not in used:
                    used[vi] = len(sub_V)
                    sub_V.append(V[vi])
                nf.append(used[vi])
            sub_F.append(tuple(nf))
        _hs_add_part(A, sub_V, sub_F, col, tint=tint, flat=flat)

    bpy.data.objects.remove(ob, do_unlink=True)
    for m_tmp in list(me_in.materials):
        bpy.data.materials.remove(m_tmp)
    bpy.data.meshes.remove(me_eval)
    bpy.data.meshes.remove(me_in)


def _hs_ring_lathe(prof, seg=16):
    """Closed profile [(r, y)...] revolved around y with NO end caps (open toroid/rim)."""
    V, F, n = [], [], len(prof)
    for i in range(seg):
        a = 2 * pi * i / seg
        V.extend((r * sin(a), y, r * cos(a)) for r, y in prof)
    for i in range(seg):
        i2 = (i + 1) % seg
        for k in range(n):
            k2 = (k + 1) % n
            F.append((i * n + k, i2 * n + k, i2 * n + k2, i * n + k2))
    return V, F


def _hs_wheel(A, x, y, z, r, w, seg=18, spokes=5, rim_col="alu", hub_col="chrome", brake=True):
    """Hard-surface open-spoke wheel: beveled tyre toroid, contoured alloy barrel, radial spokes, lug hub, brake rotor & caliper."""
    hw = w * 0.5
    ri = r * 0.62
    prof = [
        (ri * 0.96, -hw * 0.78), (r * 0.88, -hw), (r * 0.99, -hw * 0.72), (r, 0.0),
        (r * 0.99, hw * 0.72), (r * 0.88, hw), (ri * 0.96, hw * 0.78),
    ]
    A.add(_hs_ring_lathe(prof, seg), "tyre", M(x, y, z, 0, 0, pi / 2))
    rim_prof = [
        (ri * 0.80, -hw * 0.66), (ri * 1.01, -hw * 0.80), (ri * 1.01, hw * 0.80),
        (ri * 0.82, hw * 0.68), (ri * 0.76, hw * 0.35), (ri * 0.76, -hw * 0.35),
    ]
    A.add(_hs_ring_lathe(rim_prof, seg), rim_col, M(x, y, z, 0, 0, pi / 2))
    out_sx = 1.0 if x >= 0 else -1.0
    face_x = x + out_sx * hw * 0.62
    A.add(cyl(ri * 0.28, ri * 0.32, w * 0.24, 10), hub_col, M(x + out_sx * hw * 0.56, y, z, 0, 0, pi / 2))
    for k in range(spokes):
        a = 2 * pi * k / spokes
        sr = ri * 0.60
        A.add(box(w * 0.14, r * 0.08, ri * 0.78), rim_col,
              M(face_x, y + cos(a) * sr * 0.52, z + sin(a) * sr * 0.52, -a + pi / 2, 0, 0))
    if brake:
        bx = x - out_sx * hw * 0.15
        A.add(cyl(ri * 0.72, ri * 0.72, 0.025, 12), "steel", M(bx, y, z, 0, 0, pi / 2))
        A.add(box(0.06, ri * 0.26, ri * 0.18), "steel_dark", M(bx, y + ri * 0.52, z - ri * 0.22))


def _hs_heavy_wheel(A, x, y, z, r, w, seg=14, hub_col="alu"):
    """Truck/coach heavy-duty open-dish wheel: beveled tyre toroid, deep-dish steel rim, lug hub."""
    hw = w * 0.5
    ri = r * 0.54
    prof = [
        (ri * 0.96, -hw * 0.78), (r * 0.89, -hw), (r, -hw * 0.72),
        (r, hw * 0.72), (r * 0.89, hw), (ri * 0.96, hw * 0.78),
    ]
    A.add(_hs_ring_lathe(prof, seg), "tyre", M(x, y, z, 0, 0, pi / 2))
    rim = [(ri * 0.72, -hw * 0.60), (ri * 1.01, -hw * 0.78), (ri * 1.01, hw * 0.78), (ri * 0.72, hw * 0.60)]
    A.add(_hs_ring_lathe(rim, seg), hub_col, M(x, y, z, 0, 0, pi / 2))
    out_sx = 1.0 if x >= 0 else -1.0
    A.add(cyl(ri * 0.42, ri * 0.46, w * 0.34, 10), "steel_dark", M(x + out_sx * hw * 0.32, y, z, 0, 0, pi / 2))


def _hs_arch_tub(A, sx, y_wc, z_w, r_a, depth=0.34, x_outer=0.88):
    """Non-overlapping dark wheel-well cavity liner inside the fender arch."""
    x0 = sx * (x_outer - 0.02)
    x1 = sx * (x_outer - depth)
    xa, xb = min(x0, x1), max(x0, x1)
    A.add(box(xb - xa, r_a * 0.92, r_a * 1.72), "plastic_black",
          M((xa + xb) * 0.5, y_wc + r_a * 0.44, z_w))


def _hs_car(A, L, W_, h0, body, cab, ch, wheel_r=0.33, kind="sedan"):
    """Hard-surface SubD automotive builder: real arched wheel wells, recessed windows, fascia lamps & grilles."""
    import bmesh
    z_f = lambda f: -L / 2 + L * f  # noqa: E731
    y1 = h0 + body
    r0, r1, r2, r3 = cab
    z_fw = L * 0.315
    z_rw = -L * 0.315
    r_a = wheel_r + 0.085
    y_wc = wheel_r + 0.02
    hw = W_ * 0.5

    # 1. 4 Detailed 5-spoke wheels + axles + closed dark wheel wells
    for zw in (z_fw, z_rw):
        A.add(cyl(0.032, 0.032, W_ - 0.30, 8), "steel_dark", M(0, wheel_r, zw, 0, 0, pi / 2))
        for sx in (1, -1):
            _hs_wheel(A, sx * (hw - 0.13), wheel_r, zw, wheel_r, 0.22, seg=18, spokes=5)
            _hs_arch_tub(A, sx, y_wc, zw, r_a * 0.94, depth=0.33, x_outer=hw - 0.02)

    # 2. SubD Lower Hull + Flared Wheel Arches (watertight half-mesh -> symmetrize -> SubD level 1)
    # Stations strictly monotonic in z
    stations = []
    stations.append((-L * 0.50, 0.86, h0 + 0.08, y1 - 0.10, "rear_tip"))
    stations.append((-L * 0.46, 0.96, h0 + 0.02, y1 - 0.02, "rear_bumper"))
    for th in (pi, 0.75 * pi, 0.5 * pi, 0.25 * pi, 0.0):
        zz = z_rw + r_a * cos(th)
        yy = max(h0, y_wc + r_a * sin(th))
        stations.append((zz, 1.03, yy, y1 + (0.01 if th > 0.2 else 0.02), "arch"))
    z_mid = (z_rw + r_a + z_fw - r_a) * 0.5
    stations.append((z_mid, 1.01, h0, y1 + 0.02, "door"))
    for th in (pi, 0.75 * pi, 0.5 * pi, 0.25 * pi, 0.0):
        zz = z_fw + r_a * cos(th)
        yy = max(h0, y_wc + r_a * sin(th))
        stations.append((zz, 1.03, yy, y1 - (0.01 if th < 0.8 else 0.0), "arch"))
    stations.append((L * 0.455, 0.96, h0 + 0.03, y1 - 0.14, "front_bumper"))
    stations.append((L * 0.50, 0.85, h0 + 0.10, y1 - 0.24, "front_tip"))

    bm = bmesh.new()
    crease_layer = bm.edges.layers.float.new("crease")
    rings = []
    for zz, wfac, y_low, y_belt, tag in stations:
        x_f = hw * wfac
        x_in = x_f - (0.28 if tag == "arch" else 0.14)
        x_mid = x_f + (0.02 if tag == "arch" else 0.01)
        x_b = x_f * 0.94
        y_m = y_low + (y_belt - y_low) * 0.52
        if tag == "arch":
            y_m = max(y_low + 0.04, y1 - 0.18)
        # Crown height at centerline
        if kind == "pickup" and zz < z_f(r0) - 0.05:
            y_top = y1 - 0.30
        elif zz > z_f(r3):
            # Sculpted hood power-dome slight crown
            t_hood = (zz - z_f(r3)) / max(0.2, L * 0.5 - z_f(r3))
            y_top = y_belt + 0.035 * (1.0 - t_hood * 0.6)
        else:
            y_top = y_belt + 0.025
        pts = [
            (0.0, h0 + 0.02, zz),
            (x_in, y_low, zz),
            (x_f, y_low + (0.02 if tag != "arch" else 0.0), zz),
            (x_mid, y_m, zz),
            (x_b, y_belt, zz),
            (0.0, y_top, zz),
        ]
        rings.append(([bm.verts.new(p) for p in pts], tag))

    arch_mat = 1 if kind in ("suv", "pickup") else 0  # plastic_black cladding on SUV/pickup arch lip
    for k in range(len(rings) - 1):
        rA, tA = rings[k]
        rB, tB = rings[k + 1]
        for j in range(len(rA) - 1):
            f = bm.faces.new((rA[j], rB[j], rB[j + 1], rA[j + 1]))
            if j == 0:
                f.material_index = 2  # plastic_black underbody/sill
            elif j == 1 and (tA == "arch" or tB == "arch"):
                f.material_index = arch_mat
            else:
                f.material_index = 0  # paint
        # Crease beltline & wheel arch lips
        for j, cval in ((1, 0.85 if (tA == "arch" and tB == "arch") else 0.65),
                        (2, 0.80 if (tA == "arch" and tB == "arch") else 0.45),
                        (4, 0.65)):
            e = bm.edges.get((rA[j], rB[j]))
            if e:
                e[crease_layer] = cval

    # Close front & rear center caps
    for idx, rev in ((0, True), (-1, False)):
        rr = rings[idx][0]
        # Fan quad closure from centerline bottom (rr[0]) -> rr[1..4] -> rr[5]
        pts_cap = [rr[0], rr[1], rr[2], rr[3], rr[4], rr[5]]
        f1 = bm.faces.new((pts_cap[0], pts_cap[1], pts_cap[2], pts_cap[3]) if not rev else (pts_cap[3], pts_cap[2], pts_cap[1], pts_cap[0]))
        f2 = bm.faces.new((pts_cap[0], pts_cap[3], pts_cap[4], pts_cap[5]) if not rev else (pts_cap[5], pts_cap[4], pts_cap[3], pts_cap[0]))
        f1.material_index = 2
        f2.material_index = 0

    mat_specs = [
        ("paint", 1, False),
        ("plastic_black", 0, False),
        ("steel_dark", 0, False),
    ]
    _hs_subd_add(A, bm, mat_specs, levels=1, mirror_x=True)

    # 3. Pickup Open Cargo Bed & Tailgate OR Closed Trunk/Hatch
    if kind == "pickup":
        bed_z0, bed_z1 = -L * 0.5 + 0.12, z_f(r0) - 0.04
        bed_l = bed_z1 - bed_z0
        bed_zc = (bed_z0 + bed_z1) * 0.5
        A.add(box(W_ * 0.82, 0.05, bed_l), "plastic_black", M(0, y1 - 0.28, bed_zc))  # ribbed bedliner floor
        for sx in (1, -1):
            A.add(box(0.11, 0.34, bed_l), "paint", M(sx * (hw - 0.09), y1 - 0.12, bed_zc), tint=1, bev=0.025)
            A.add(box(0.13, 0.03, bed_l), "plastic_black", M(sx * (hw - 0.09), y1 + 0.06, bed_zc))  # bed rail cap
            A.add(box(0.18, 0.20, 0.72), "plastic_black", M(sx * (hw - 0.24), y1 - 0.18, z_rw), bev=0.03)  # inner arch hump
        A.add(box(W_ * 0.90, 0.36, 0.10), "paint", M(0, y1 - 0.12, -L * 0.5 + 0.10), tint=1, bev=0.025)  # tailgate
        A.add(box(0.18, 0.05, 0.03), "chrome", M(0, y1 + 0.0, -L * 0.5 + 0.04))  # tailgate handle

    # 4. Greenhouse: SubD Roof + Pillars + Dark Interior + Recessed Rubber Frames + Inset Glass
    z0, z1, z2, z3 = z_f(r0), z_f(r1), z_f(r2), z_f(r3)
    yr = y1 + ch
    wx_bot = hw * 0.88
    wx_top = hw * 0.78

    # Dark interior cabin core (prevents flat/hollow glass look)
    A.add(box(W_ * 0.68, ch * 0.78, (z2 - z1) * 0.92 + 0.25), "plastic_black",
          M(0, y1 + ch * 0.38, (z1 + z2) * 0.5), bev=0.06)

    # Recessed glass panes (inset 0.025m inside the pillar frame)
    gl_secs = [
        rsec(W_ * 0.84, y1 - 0.01, y1 + 0.04, z0 + 0.02, 0.08),
        rsec(W_ * 0.75, y1 + 0.02, yr - 0.04, z1, 0.08),
        rsec(W_ * 0.75, y1 + 0.02, yr - 0.04, z2, 0.08),
        rsec(W_ * 0.84, y1 - 0.01, y1 + 0.04, z3 - 0.02, 0.08),
    ]
    A.add(loft(gl_secs), "glass")

    # Recessed rubber window gasket surrounds
    for f_pos in (z1 + (z2 - z1) * 0.5,):
        for sx in (1, -1):
            A.add(box(0.05, ch * 0.90, 0.11), "plastic_black", M(sx * hw * 0.78, y1 + ch * 0.45, f_pos, 0, 0, sx * 0.14))  # B-pillar
    # A-pillars, C-pillars, D-pillars (anchored cleanly inside the SubD roof corners)
    for sx in (1, -1):
        # A-pillar
        A.add(sweep([(sx * (wx_bot - 0.03), y1 - 0.01, z3), (sx * (wx_top * 0.84), yr - 0.01, z2 - 0.08)], [0.045, 0.038], 6), "paint", tint=1)
        # C-pillar
        A.add(sweep([(sx * (wx_bot - 0.03), y1 - 0.01, z0), (sx * (wx_top * 0.84), yr - 0.01, z1 + 0.08)], [0.064, 0.050], 6), "paint", tint=1)
        if kind in ("hatch", "suv", "mpv"):
            # Intermediate C2 pillar
            zm = (z0 + z1) * 0.5 + 0.25
            A.add(box(0.055, ch * 0.86, 0.10), "paint", M(sx * hw * 0.79, y1 + ch * 0.44, zm, 0, 0, sx * 0.14), tint=1)

    # Sculpted SubD Roof Panel (meets A/C-pillars seamlessly with no side horns)
    bm_r = bmesh.new()
    cl_r = bm_r.edges.layers.float.new("crease")
    r_z = (z1 - 0.04, (z1 + z2) * 0.5, z2 + 0.04)
    r_rings = []
    for rz in r_z:
        pts_r = [
            (0.0, yr - 0.01, rz),
            (wx_top - 0.02, yr - 0.01, rz),
            (wx_top + 0.02, yr + 0.03, rz),
            (wx_top * 0.55, yr + 0.068, rz),
            (0.0, yr + 0.08, rz),
        ]
        r_rings.append([bm_r.verts.new(p) for p in pts_r])
    for k in range(2):
        for j in range(4):
            f = bm_r.faces.new((r_rings[k][j], r_rings[k + 1][j], r_rings[k + 1][j + 1], r_rings[k][j + 1]))
            f.material_index = 0
        e = bm_r.edges.get((r_rings[k][2], r_rings[k + 1][2]))
        if e:
            e[cl_r] = 0.75
    for idx, rev in ((0, True), (2, False)):
        rr = r_rings[idx]
        pts = (rr[0], rr[1], rr[2], rr[3]) if not rev else (rr[3], rr[2], rr[1], rr[0])
        bm_r.faces.new(pts).material_index = 0
        pts2 = (rr[0], rr[3], rr[4]) if not rev else (rr[4], rr[3], rr[0])
        bm_r.faces.new(pts2).material_index = 0
    _hs_subd_add(A, bm_r, [("paint", 1, False)], levels=1, mirror_x=True)

    # 5. Recessed Front Grille, Headlamps, Bumpers, Mirrors, Door Handles, Rear Tail & Exhaust
    # Front chin spoiler & recessed grille cavity
    A.add(box(W_ * 0.90, 0.09, 0.14), "plastic_black", M(0, h0 + 0.06, L * 0.495), bev=0.02)
    A.add(box(W_ * 0.48, 0.18, 0.06), "plastic_black", M(0, h0 + 0.25, L * 0.494), bev=0.015)  # grille cavity
    A.add(box(W_ * 0.52, 0.21, 0.04), "chrome", M(0, h0 + 0.25, L * 0.486), bev=0.01)          # grille surround
    for dy in (-0.045, 0.0, 0.045):
        A.add(box(W_ * 0.46, 0.018, 0.05), "chrome", M(0, h0 + 0.25 + dy, L * 0.502))        # grille slats
    A.add(box(0.46, 0.11, 0.025), "sign_white", M(0, h0 + 0.13, L * 0.512))                    # front plate

    # Recessed Headlamps & Taillamps + Foglamps + Side Mirrors + Door Handles
    for sx in (1, -1):
        # Front headlamp housing (dark bucket + chrome bezel + clear glass lens + amber corner)
        A.add(box(0.28, 0.12, 0.08), "plastic_black", M(sx * hw * 0.66, y1 - 0.16, L * 0.472, 0, sx * 0.22, 0), bev=0.015)
        A.add(box(0.24, 0.09, 0.06), "glass_lamp", M(sx * hw * 0.66, y1 - 0.16, L * 0.485, 0, sx * 0.22, 0), bev=0.012)
        A.add(box(0.06, 0.08, 0.06), "lens_amber", M(sx * hw * 0.80, y1 - 0.16, L * 0.462, 0, sx * 0.35, 0), bev=0.01)
        A.add(box(0.14, 0.07, 0.05), "plastic_black", M(sx * hw * 0.68, h0 + 0.11, L * 0.488), bev=0.01)  # fog bezel
        A.add(cyl(0.028, 0.028, 0.04, 8), "glass_lamp", M(sx * hw * 0.68, h0 + 0.11, L * 0.498, pi / 2, 0, 0))
        # Rear taillamp housing (dark pocket + red lens + amber turn + clear reverse)
        A.add(box(0.30, 0.12, 0.07), "plastic_black", M(sx * hw * 0.66, y1 - 0.12, -L * 0.472, 0, -sx * 0.18, 0), bev=0.015)
        A.add(box(0.26, 0.08, 0.05), "lens_red", M(sx * hw * 0.66, y1 - 0.12, -L * 0.484, 0, -sx * 0.18, 0), bev=0.01)
        A.add(box(0.10, 0.03, 0.04), "lens_amber", M(sx * hw * 0.72, y1 - 0.14, -L * 0.486, 0, -sx * 0.18, 0))
        # Dual chrome exhaust tips
        A.add(cyl(0.035, 0.035, 0.12, 8), "chrome", M(sx * hw * 0.56, h0 + 0.07, -L * 0.47, pi / 2, 0, 0))
        # Wing mirrors (stalk + painted cap + mirror glass)
        A.add(box(0.07, 0.035, 0.05), "plastic_black", M(sx * (hw + 0.02), y1 + 0.05, z3 - 0.12))
        A.add(box(0.12, 0.085, 0.08), "paint", M(sx * (hw + 0.08), y1 + 0.08, z3 - 0.13, 0, -sx * 0.15, 0), tint=1, bev=0.022)
        A.add(box(0.10, 0.065, 0.02), "glass", M(sx * (hw + 0.08), y1 + 0.08, z3 - 0.165, 0, -sx * 0.15, 0))
        # Flush door handles
        for hz in (z_mid + 0.25, z_mid - 0.55):
            if hz > z0:
                A.add(box(0.035, 0.032, 0.14), "chrome", M(sx * (hw * 0.96 + 0.012), y1 - 0.06, hz), bev=0.008)
        # Windshield wipers
        A.add(box(0.45, 0.018, 0.02), "plastic_black", M(sx * 0.24, y1 + 0.03, z3 + 0.03, 0, 0, sx * 0.12))

    # Rear diffuser + plate + shark-fin antenna
    A.add(box(W_ * 0.86, 0.09, 0.10), "plastic_black", M(0, h0 + 0.07, -L * 0.48), bev=0.02)
    A.add(box(0.48, 0.11, 0.025), "sign_white", M(0, h0 + 0.24 if kind != "pickup" else h0 + 0.14, -L * 0.502))
    A.add(box(0.04, 0.06, 0.14), "paint", M(0, yr + 0.10, z1 + 0.25, -0.25, 0, 0), tint=1, bev=0.01)

    if kind == "suv":
        for sx in (1, -1):
            A.add(box(0.045, 0.045, max(1.4, (z2 - z1) * 0.88)), "alu", M(sx * (wx_top - 0.06), yr + 0.10, (z1 + z2) * 0.5), bev=0.01)
            for zst in (z1 + 0.15, (z1 + z2) * 0.5, z2 - 0.15):
                A.add(box(0.05, 0.05, 0.08), "plastic_black", M(sx * (wx_top - 0.06), yr + 0.07, zst))


def _hs_moto_wheel(A, x, y, z, r, w, seg=28, spokes=6, wire=False, rotor=True):
    """Hard-surface open-spoke motorcycle / bicycle wheel: grooved tyre toroid, contoured rim, Y/wire spokes, brake disc & caliper."""
    hw = w * 0.5
    ri = r * 0.74 if wire else r * 0.68
    prof = [
        (ri * 0.96, -hw * 0.68), (r * 0.87, -hw), (r * 0.96, -hw * 0.65), (r, 0.0),
        (r * 0.96, hw * 0.65), (r * 0.87, hw), (ri * 0.96, hw * 0.68),
    ]
    A.add(_hs_ring_lathe(prof, seg), "tyre", M(x, y, z, 0, 0, pi / 2))
    rim_p = [
        (ri * 0.84, -hw * 0.52), (ri * 1.01, -hw * 0.68),
        (ri * 1.01, hw * 0.68), (ri * 0.84, hw * 0.52),
    ]
    A.add(_hs_ring_lathe(rim_p, seg), "alu" if wire else "steel_dark", M(x, y, z, 0, 0, pi / 2))
    A.add(cyl(ri * 0.22, ri * 0.22, w * 1.12, 12), "alu", M(x, y, z, 0, 0, pi / 2))
    if wire:
        for k in range(spokes):
            a = 2 * pi * k / spokes
            side = (1 if k % 2 == 0 else -1) * hw * 0.30
            p0 = (x + side, y + cos(a) * ri * 0.18, z + sin(a) * ri * 0.18)
            p1 = (x, y + cos(a) * ri * 0.88, z + sin(a) * ri * 0.88)
            A.add(sweep([p0, p1], 0.0045, 5), "chrome")
    else:
        for k in range(spokes):
            a = 2 * pi * k / spokes
            for d_ang in (-0.16, 0.16):
                ang = a + d_ang * 0.5
                sr = ri * 0.58
                A.add(box(w * 0.16, 0.020, ri * 0.58), "alu",
                      M(x + (0.008 if d_ang > 0 else -0.008), y + cos(ang) * sr, z + sin(ang) * sr, -a - d_ang + pi / 2, 0, 0))
    if rotor:
        rx = x + hw * 0.65
        A.add(_hs_ring_lathe([(ri * 0.34, -0.007), (ri * 0.66, -0.007), (ri * 0.66, 0.007), (ri * 0.34, 0.007)], 22),
              "steel", M(rx, y, z, 0, 0, pi / 2))
        A.add(box(0.036, 0.09, 0.07), "steel_dark", M(rx, y + ri * 0.45, z - ri * 0.25))


@asset("veh_sport", "vehicles", note="xe côn tay (manual motorbike); paint A = tank and fairings, paint B = rider")
def veh_sport(A):
    import bmesh
    L = 2.0
    _hs_moto_wheel(A, 0, 0.30, L * 0.34, 0.30, 0.11, seg=28, spokes=6, rotor=True)
    _hs_moto_wheel(A, 0, 0.30, -L * 0.33, 0.30, 0.14, seg=28, spokes=6, rotor=True)
    # Trellis frame, swingarm, engine block with cooling fins & crankcase, exhaust canister
    for sx in (1, -1):
        A.add(cyl(0.022, 0.022, 0.74, 8), "chrome", M(sx * 0.085, 0.64, L * 0.29, -0.34, 0, 0))   # fork tubes
        A.add(cyl(0.030, 0.030, 0.34, 8), "alu", M(sx * 0.085, 0.48, L * 0.32, -0.34, 0, 0))      # lower sliders
        A.add(box(0.035, 0.07, 0.56), "alu", M(sx * 0.095, 0.36, -0.35, -0.14, 0, 0), bev=0.01)   # swingarm
        A.add(sweep([(sx * 0.11, 0.85, 0.42), (sx * 0.12, 0.60, 0.15), (sx * 0.10, 0.52, -0.15)], 0.018, 6), "steel_dark")
        A.add(sweep([(sx * 0.10, 0.85, 0.42), (sx * 0.11, 0.76, -0.15), (sx * 0.09, 0.90, -0.68)], 0.016, 6), "steel_dark")
        # Footpeg + heel guard + mirrors + clip-on bars
        A.add(box(0.08, 0.025, 0.03), "alu", M(sx * 0.18, 0.36, -0.18))
        A.add(cyl(0.016, 0.016, 0.24, 6), "steel_dark", M(sx * 0.23, 1.03, 0.53, 0, 0, sx * 1.3))
        A.add(cyl(0.008, 0.008, 0.19, 5), "plastic_black", M(sx * 0.30, 1.12, 0.57, 0.2, 0, -sx * 0.45))
        A.add(box(0.10, 0.055, 0.025), "plastic_black", M(sx * 0.36, 1.20, 0.58, 0, -sx * 0.2, 0), bev=0.01)
    A.add(box(0.24, 0.28, 0.38), "steel_dark", M(0, 0.47, 0.05), bev=0.04)  # engine crankcase
    for k in range(5):
        A.add(box(0.25, 0.015, 0.26), "alu", M(0, 0.57 + k * 0.026, 0.08))  # cooling fins
    A.add(sweep([(-0.08, 0.42, 0.24), (-0.15, 0.28, 0.0), (-0.16, 0.34, -0.25)], 0.022, 8), "steel")
    A.add(cyl(0.052, 0.044, 0.54, 12), "steel_dark", M(-0.17, 0.44, -0.48, pi / 2 - 0.32, 0, 0))  # muffler
    A.add(cyl(0.054, 0.046, 0.10, 10), "chrome", M(-0.17, 0.53, -0.71, pi / 2 - 0.32, 0, 0))
    # SubD sculpted fuel tank + front cowl + radiator shrouds + tail fairing
    bm = bmesh.new()
    cl = bm.edges.layers.float.new("crease")
    tank_z = [(-0.08, 0.72, 0.12, 0.88), (0.06, 0.72, 0.22, 0.99), (0.24, 0.75, 0.21, 1.03), (0.42, 0.80, 0.13, 0.96)]
    tr = []
    for zz, yb, xw, yt in tank_z:
        pts = [(0.0, yb, zz), (xw, yb + 0.04, zz), (xw * 0.95, yt - 0.04, zz), (0.0, yt, zz)]
        tr.append([bm.verts.new(p) for p in pts])
    for k in range(3):
        for j in range(3):
            bm.faces.new((tr[k][j], tr[k + 1][j], tr[k + 1][j + 1], tr[k][j + 1])).material_index = 0
    for idx, rev in ((0, True), (3, False)):
        rr = tr[idx]
        bm.faces.new((rr[0], rr[1], rr[2], rr[3]) if not rev else (rr[3], rr[2], rr[1], rr[0])).material_index = 0
    bm.edges.ensure_lookup_table()
    for k in range(3):
        for j in (1, 2):
            e = bm.edges.get((tr[k][j], tr[k + 1][j]))
            if e:
                e[cl] = 0.65 if j == 2 else 0.45
    for idx in (0, 3):
        for j in range(3):
            e = bm.edges.get((tr[idx][j], tr[idx][j + 1]))
            if e:
                e[cl] = 0.85
    _hs_subd_add(A, bm, [("paint", 1, False)], levels=2, mirror_x=True)

    # Front fender, cowl fairing, recessed LED headlamp, windscreen, two-up seat, tail & blinkers
    A.add(loft([rsec(0.14, 0.58, 0.65, L * 0.22, 0.04), rsec(0.17, 0.62, 0.69, L * 0.34, 0.04),
                rsec(0.13, 0.58, 0.63, L * 0.46, 0.03)]), "paint", tint=1)
    A.add(loft([rsec(0.24, 0.82, 0.96, 0.50, 0.05), rsec(0.32, 0.82, 1.02, 0.64, 0.07),
                rsec(0.18, 0.86, 0.98, 0.76, 0.05)]), "paint", tint=1)
    A.add(box(0.20, 0.14, 0.04), "glass", M(0, 1.04, 0.66, -0.58, 0, 0), bev=0.01)            # tinted flyscreen
    A.add(box(0.16, 0.09, 0.06), "plastic_black", M(0, 0.91, 0.73), bev=0.015)                # lamp recess
    A.add(box(0.13, 0.06, 0.05), "glass_lamp", M(0, 0.91, 0.75), bev=0.01)                    # LED lamp
    A.add(box(0.26, 0.09, 0.48), "vinyl", M(0, 0.86, -0.34, 0.10), bev=0.03)                  # rider seat
    A.add(box(0.22, 0.11, 0.42), "paint", M(0, 0.93, -0.68, 0.24), tint=1, bev=0.04)          # tail fairing
    A.add(box(0.14, 0.05, 0.04), "lens_red", M(0, 0.96, -0.89))
    for sx in (1, -1):
        A.add(box(0.05, 0.03, 0.03), "lens_amber", M(sx * 0.14, 0.92, -0.86))
    mh_rider(A, -0.35, 0.86, "#2a2622", reach=0.88, bar_y=1.03, lean=0.35)


@asset("veh_escooter", "vehicles", note="xe máy điện: smooth body, LED band; paint A = body, paint B = rider")
def veh_escooter(A):
    import bmesh
    L = 1.75
    _hs_moto_wheel(A, 0, 0.24, L * 0.35, 0.24, 0.11, seg=28, spokes=6, rotor=True)
    _hs_moto_wheel(A, 0, 0.24, -L * 0.33, 0.24, 0.12, seg=28, spokes=6, rotor=True)
    # Front fork + fender
    for sx in (1, -1):
        A.add(cyl(0.020, 0.020, 0.46, 8), "alu", M(sx * 0.075, 0.45, L * 0.34, -0.25, 0, 0))
    A.add(loft([rsec(0.15, 0.38, 0.45, L * 0.25, 0.04), rsec(0.18, 0.46, 0.53, L * 0.35, 0.04),
                rsec(0.13, 0.40, 0.46, L * 0.44, 0.03)]), "paint", tint=1)
    # SubD flowing step-through front shield + rear tail shell
    bm = bmesh.new()
    cl = bm.edges.layers.float.new("crease")
    apron = [(L * 0.18, 0.35, 0.16, 0.58), (L * 0.24, 0.36, 0.22, 0.84), (L * 0.33, 0.42, 0.22, 0.98), (L * 0.40, 0.56, 0.14, 0.95)]
    ar = [[bm.verts.new(p) for p in [(0, yb, zz), (xw, yb + 0.03, zz), (xw * 0.9, yt - 0.03, zz), (0, yt, zz)]] for zz, yb, xw, yt in apron]
    for k in range(3):
        for j in range(3):
            bm.faces.new((ar[k][j], ar[k + 1][j], ar[k + 1][j + 1], ar[k][j + 1])).material_index = 0
    for idx, rev in ((0, True), (3, False)):
        rr = ar[idx]
        bm.faces.new((rr[0], rr[1], rr[2], rr[3]) if not rev else (rr[3], rr[2], rr[1], rr[0])).material_index = 0
    rear = [(-L * 0.08, 0.36, 0.17, 0.72), (-L * 0.22, 0.38, 0.23, 0.76), (-L * 0.36, 0.44, 0.21, 0.74), (-L * 0.48, 0.54, 0.12, 0.68)]
    rr_list = [[bm.verts.new(p) for p in [(0, yb, zz), (xw, yb + 0.03, zz), (xw * 0.9, yt - 0.03, zz), (0, yt, zz)]] for zz, yb, xw, yt in rear]
    for k in range(3):
        for j in range(3):
            bm.faces.new((rr_list[k][j], rr_list[k + 1][j], rr_list[k + 1][j + 1], rr_list[k][j + 1])).material_index = 0
    for idx, rev in ((0, True), (3, False)):
        rr = rr_list[idx]
        bm.faces.new((rr[0], rr[1], rr[2], rr[3]) if not rev else (rr[3], rr[2], rr[1], rr[0])).material_index = 0
    bm.edges.ensure_lookup_table()
    for ring in (ar, rr_list):
        for k in range(len(ring) - 1):
            for j in (1, 2):
                e = bm.edges.get((ring[k][j], ring[k + 1][j]))
                if e:
                    e[cl] = 0.65 if j == 2 else 0.40
        for idx in (0, len(ring) - 1):
            for j in range(3):
                e = bm.edges.get((ring[idx][j], ring[idx][j + 1]))
                if e:
                    e[cl] = 0.85
    _hs_subd_add(A, bm, [("paint", 1, False)], levels=2, mirror_x=True)

    # Floorboard battery deck, handlebar cowl, LED DRL strip & recessed headlamp, seat, mirrors
    A.add(box(0.34, 0.09, 0.56), "plastic_black", M(0, 0.32, 0.02), bev=0.02)
    A.add(box(0.30, 0.02, 0.48), "rubber", M(0, 0.37, 0.02))
    A.add(box(0.32, 0.10, 0.64), "vinyl", M(0, 0.78, -L * 0.21), bev=0.04)
    A.add(box(0.46, 0.09, 0.16), "paint", M(0, 1.01, L * 0.33, -0.18), tint=1, bev=0.035)
    A.add(box(0.14, 0.07, 0.05), "glass_lamp", M(0, 0.99, L * 0.40), bev=0.01)
    A.add(box(0.34, 0.04, 0.04), "glass_lamp", M(0, 0.85, L * 0.39), bev=0.01)       # signature e-scooter LED bar
    A.add(box(0.16, 0.05, 0.04), "lens_red", M(0, 0.64, -L * 0.48), bev=0.01)
    for sx in (1, -1):
        A.add(cyl(0.008, 0.008, 0.18, 5), "plastic_black", M(sx * 0.24, 1.12, L * 0.33, 0, 0, -sx * 0.35))
        A.add(box(0.09, 0.055, 0.025), "plastic_black", M(sx * 0.30, 1.21, L * 0.33), bev=0.01)
    mh_rider(A, -0.28, 0.8, "#f4f1e8", reach=0.85, bar_y=1.04)


@asset("veh_delivery", "vehicles", note="delivery motorbike: box and jacket share paint B (no logos)")
def veh_delivery(A):
    import bmesh
    L = 1.9
    _hs_moto_wheel(A, 0, 0.25, L * 0.35, 0.25, 0.11, seg=28, spokes=6, rotor=True)
    _hs_moto_wheel(A, 0, 0.25, -L * 0.33, 0.25, 0.12, seg=28, spokes=6, rotor=True)
    for sx in (1, -1):
        A.add(cyl(0.020, 0.020, 0.46, 8), "alu", M(sx * 0.08, 0.46, L * 0.34, -0.25, 0, 0))
    A.add(loft([rsec(0.16, 0.40, 0.47, L * 0.25, 0.04), rsec(0.18, 0.46, 0.53, L * 0.35, 0.04),
                rsec(0.14, 0.40, 0.46, L * 0.45, 0.03)]), "paint", tint=1)
    bm = bmesh.new()
    cl = bm.edges.layers.float.new("crease")
    for segs in ([(L * 0.18, 0.36, 0.16, 0.58), (L * 0.25, 0.37, 0.22, 0.86), (L * 0.34, 0.44, 0.21, 0.98), (L * 0.41, 0.58, 0.13, 0.94)],
                 [(-L * 0.06, 0.36, 0.18, 0.74), (-L * 0.20, 0.38, 0.23, 0.78), (-L * 0.36, 0.45, 0.21, 0.75), (-L * 0.48, 0.55, 0.13, 0.68)]):
        rrs = [[bm.verts.new(p) for p in [(0, yb, zz), (xw, yb + 0.03, zz), (xw * 0.9, yt - 0.03, zz), (0, yt, zz)]] for zz, yb, xw, yt in segs]
        for k in range(3):
            for j in range(3):
                bm.faces.new((rrs[k][j], rrs[k + 1][j], rrs[k + 1][j + 1], rrs[k][j + 1])).material_index = 0
        for idx, rev in ((0, True), (3, False)):
            rr = rrs[idx]
            bm.faces.new((rr[0], rr[1], rr[2], rr[3]) if not rev else (rr[3], rr[2], rr[1], rr[0])).material_index = 0
        bm.edges.ensure_lookup_table()
        for k in range(3):
            for j in (1, 2):
                e = bm.edges.get((rrs[k][j], rrs[k + 1][j]))
                if e:
                    e[cl] = 0.65 if j == 2 else 0.40
        for idx in (0, 3):
            for j in range(3):
                e = bm.edges.get((rrs[idx][j], rrs[idx][j + 1]))
                if e:
                    e[cl] = 0.85
    _hs_subd_add(A, bm, [("paint", 1, False)], levels=2, mirror_x=True)
    A.add(box(0.34, 0.08, 0.56), "plastic_black", M(0, 0.32, 0.02), bev=0.02)
    A.add(box(0.31, 0.10, 0.64), "vinyl", M(0, 0.79, -L * 0.19), bev=0.04)
    A.add(box(0.48, 0.09, 0.16), "paint", M(0, 1.02, L * 0.33, -0.2), tint=1, bev=0.035)
    A.add(box(0.15, 0.08, 0.05), "glass_lamp", M(0, 0.87, L * 0.41), bev=0.01)
    A.add(box(0.15, 0.06, 0.04), "lens_red", M(0, 0.64, -L * 0.48), bev=0.01)
    A.add(cyl(0.042, 0.042, 0.52, 8), "steel_dark", M(-0.17, 0.31, -L * 0.30, pi / 2 - 0.15, 0, 0))
    # Steel luggage rack + beveled insulated delivery box (paint B) with lid & latches
    A.add(box(0.44, 0.04, 0.44), "steel_dark", M(0, 0.86, -0.72))
    A.add(box(0.50, 0.44, 0.46), "paint", M(0, 1.11, -0.72), tint=2, bev=0.05)
    A.add(box(0.52, 0.045, 0.48), "plastic_black", M(0, 1.33, -0.72), bev=0.015)
    for sx in (1, -1):
        A.add(box(0.03, 0.06, 0.12), "lens_amber", M(sx * 0.255, 1.08, -0.72))
        A.add(cyl(0.008, 0.008, 0.18, 5), "plastic_black", M(sx * 0.25, 1.12, L * 0.33, 0, 0, -sx * 0.35))
        A.add(box(0.09, 0.055, 0.025), "plastic_black", M(sx * 0.31, 1.21, L * 0.33), bev=0.01)
    mh_rider(A, -0.25, 0.8, "#f4f1e8", reach=0.85, bar_y=1.04)


@asset("veh_cargo", "vehicles", note="motorbike carrying goods (sacks, crates); paint A = body, paint B = rider")
def veh_cargo(A):
    import bmesh
    L = 1.9
    _hs_moto_wheel(A, 0, 0.29, L * 0.33, 0.29, 0.085, seg=20, spokes=16, wire=True, rotor=True)
    _hs_moto_wheel(A, 0, 0.29, -L * 0.33, 0.29, 0.095, seg=20, spokes=16, wire=True, rotor=False)
    for sx in (1, -1):
        A.add(cyl(0.020, 0.020, 0.68, 8), "chrome", M(sx * 0.07, 0.62, L * 0.31, -0.30, 0, 0))
        A.add(cyl(0.008, 0.008, 0.18, 5), "plastic_black", M(sx * 0.26, 1.09, L * 0.25, 0, 0, -sx * 0.35))
        A.add(box(0.09, 0.055, 0.025), "plastic_black", M(sx * 0.32, 1.18, L * 0.25), bev=0.01)
    # SubD underbone backbone + leg shield + rear fairing
    bm = bmesh.new()
    cl = bm.edges.layers.float.new("crease")
    for segs in ([(L * 0.14, 0.42, 0.17, 0.72), (L * 0.22, 0.46, 0.20, 0.86), (L * 0.29, 0.56, 0.12, 0.94)],
                 [(-0.04, 0.42, 0.14, 0.68), (-0.30, 0.50, 0.17, 0.74), (-L * 0.36, 0.58, 0.14, 0.72)]):
        rrs = [[bm.verts.new(p) for p in [(0, yb, zz), (xw, yb + 0.03, zz), (xw * 0.9, yt - 0.03, zz), (0, yt, zz)]] for zz, yb, xw, yt in segs]
        for k in range(len(rrs) - 1):
            for j in range(3):
                bm.faces.new((rrs[k][j], rrs[k + 1][j], rrs[k + 1][j + 1], rrs[k][j + 1])).material_index = 0
        for idx, rev in ((0, True), (len(rrs) - 1, False)):
            rr = rrs[idx]
            bm.faces.new((rr[0], rr[1], rr[2], rr[3]) if not rev else (rr[3], rr[2], rr[1], rr[0])).material_index = 0
        bm.edges.ensure_lookup_table()
        for k in range(len(rrs) - 1):
            for j in (1, 2):
                e = bm.edges.get((rrs[k][j], rrs[k + 1][j]))
                if e:
                    e[cl] = 0.65 if j == 2 else 0.40
        for idx in (0, len(rrs) - 1):
            for j in range(3):
                e = bm.edges.get((rrs[idx][j], rrs[idx][j + 1]))
                if e:
                    e[cl] = 0.85
    _hs_subd_add(A, bm, [("paint", 1, False)], levels=2, mirror_x=True)
    A.add(box(0.24, 0.22, 0.30), "alu", M(0, 0.36, -0.02), bev=0.02)
    A.add(cyl(0.035, 0.035, 0.74, 8), "chrome", M(-0.15, 0.30, -0.42, pi / 2 - 0.1, 0, 0))
    A.add(box(0.27, 0.09, 0.58), "vinyl", M(0, 0.80, -0.28), bev=0.035)
    A.add(box(0.22, 0.15, 0.16), "paint", M(0, 0.98, L * 0.29, -0.2), tint=1, bev=0.04)
    A.add(box(0.12, 0.07, 0.05), "glass_lamp", M(0, 0.98, L * 0.35), bev=0.01)
    A.add(box(0.20, 0.08, 0.44), "paint", M(0, 0.60, L * 0.36, 0.3), tint=1, bev=0.03)
    # Welded steel cargo rack + side pannier bars + tied rice sacks & market crates
    A.add(box(0.76, 0.04, 0.62), "steel_dark", M(0, 0.90, -0.62))
    for sx in (1, -1):
        A.add(box(0.03, 0.30, 0.56), "steel_dark", M(sx * 0.37, 0.76, -0.62))
    for i, (x, y, z) in enumerate([(-0.24, 1.06, -0.60), (0.24, 1.06, -0.60), (0, 1.30, -0.62),
                                   (-0.43, 1.01, -0.62), (0.43, 1.01, -0.62)]):
        A.add(capsule(0.155, 0.28, 10, 5), ["#d8c9a0", "#c9b88a", "#e2d6b4"][i % 3],
              M(x, y, z, pi / 2, 0, 0, 1, 0.82, 1))
    A.add(box(0.70, 0.30, 0.50), "wood", M(0, 1.54, -0.65), bev=0.03)
    A.add(box(0.60, 0.18, 0.42), "plastic_blue", M(0, 1.78, -0.65), bev=0.025)
    mh_rider(A, -0.24, 0.8, "#2f6db5", reach=0.72, bar_y=1.03)


@asset("veh_bicycle", "vehicles", note="xe đạp; paint A = frame, paint B = rider (nón lá)")
def veh_bicycle(A):
    # Wire-spoked wheels (32 spokes each) + alloy rims + tyres + hubs
    for z in (0.55, -0.52):
        _hs_moto_wheel(A, 0, 0.335, z, 0.335, 0.045, seg=32, spokes=32, wire=True, rotor=False)
    # Curved mudguards over front & rear wheels
    for zw in (0.55, -0.52):
        A.add(loft([rsec(0.06, 0.56, 0.60, zw - 0.20, 0.015), rsec(0.065, 0.67, 0.70, zw, 0.015),
                    rsec(0.06, 0.56, 0.60, zw + 0.20, 0.015)]), "paint", tint=1)
    # Lugged diamond frame + curved fork + handlebars + brakes + crankset + chain guard + rear rack
    for a, b, rad in [
        ((0, 0.335, -0.52), (0, 0.85, -0.12), 0.016), ((0, 0.85, -0.12), (0, 0.90, 0.38), 0.020),
        ((0, 0.40, -0.05), (0, 0.85, -0.12), 0.020), ((0, 0.40, -0.05), (0, 0.86, 0.40), 0.022),
        ((0, 0.40, -0.05), (0, 0.335, -0.52), 0.016), ((0, 0.90, 0.38), (0, 0.335, 0.55), 0.018),
    ]:
        A.add(sweep([a, b], rad, 10), "paint", tint=1)
    A.add(cyl(0.028, 0.028, 0.16, 12), "paint", M(0, 0.88, 0.39, -0.25, 0, 0), tint=1)  # head tube
    A.add(cyl(0.09, 0.09, 0.012, 18), "steel", M(0.04, 0.40, -0.05, 0, 0, pi / 2))     # chainring
    A.add(cyl(0.04, 0.04, 0.015, 12), "steel", M(0.04, 0.335, -0.52, 0, 0, pi / 2))    # rear cog
    A.add(box(0.02, 0.05, 0.48), "paint", M(0.045, 0.37, -0.29), tint=1, bev=0.008)     # chain guard
    A.add(cyl(0.010, 0.010, 0.36, 6), "steel_dark", M(-0.04, 0.18, -0.42, 0.25, 0, -0.15))  # kickstand
    A.add(box(0.50, 0.024, 0.024), "chrome", M(0, 1.02, 0.40))                           # handlebar
    for sx in (1, -1):
        A.add(cyl(0.016, 0.016, 0.12, 8), "rubber", M(sx * 0.22, 1.02, 0.40, 0, 0, pi / 2))
        A.add(box(0.06, 0.015, 0.02), "alu", M(sx * 0.20, 1.00, 0.43))                   # brake lever
        A.add(box(0.07, 0.025, 0.08), "plastic_black", M(sx * 0.10, 0.30, -0.05))        # pedal
    A.add(box(0.15, 0.065, 0.24), "vinyl", M(0, 0.95, -0.15), bev=0.02)                 # saddle
    A.add(box(0.24, 0.02, 0.38), "steel", M(0, 0.74, -0.44))                            # rear rack
    for sx in (1, -1):
        A.add(sweep([(sx * 0.08, 0.74, -0.56), (sx * 0.03, 0.335, -0.52)], 0.008, 5), "steel")
    # Open wire front basket (rim + base + ribs, connected via stem bracket to head tube)
    A.add(box(0.04, 0.02, 0.14), "steel", M(0, 0.86, 0.44))
    A.add(box(0.30, 0.015, 0.24), "steel", M(0, 0.86, 0.55))                            # basket bottom
    for dy in (0.86, 0.96, 1.06):
        A.add(box(0.31, 0.012, 0.012), "steel", M(0, dy, 0.67))
        A.add(box(0.31, 0.012, 0.012), "steel", M(0, dy, 0.43))
        for sx in (1, -1):
            A.add(box(0.012, 0.012, 0.25), "steel", M(sx * 0.15, dy, 0.55))
    for rx in (-0.15, -0.08, 0.0, 0.08, 0.15):
        A.add(cyl(0.005, 0.005, 0.20, 5), "steel", M(rx, 0.96, 0.67))
        A.add(cyl(0.005, 0.005, 0.20, 5), "steel", M(rx, 0.96, 0.43))
    A.add(cyl(0.028, 0.028, 0.04, 10), "glass_lamp", M(0, 0.78, 0.52, pi / 2, 0, 0))  # front dynamo lamp
    A.add(box(0.05, 0.04, 0.02), "lens_red", M(0, 0.72, -0.64))                         # rear reflector
    mh_rider(A, -0.18, 0.95, reach=0.55, bar_y=1.03, lean=0.1, hat="nonla")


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
    mh_rider(A, -0.72, 1.02, reach=0.5, bar_y=1.0, lean=0.1, hat="nonla")
    mh_pillion(A, z=0.45, seat=0.61, shirt="#3d7a52", helmet=None, hat=None, t=0, hair=True)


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
    _hs_car(A, 4.5, 1.75, 0.30, 0.62, (0.12, 0.25, 0.62, 0.72), 0.50, kind="sedan")


@asset("veh_hatch", "vehicles", note="hatchback; paint A = body")
def veh_hatch(A):
    _hs_car(A, 3.9, 1.70, 0.30, 0.62, (0.02, 0.10, 0.60, 0.72), 0.55, kind="hatch")


@asset("veh_suv", "vehicles", note="SUV with roof rails; paint A = body")
def veh_suv(A):
    _hs_car(A, 4.6, 1.85, 0.42, 0.72, (0.03, 0.08, 0.66, 0.76), 0.62, wheel_r=0.37, kind="suv")


@asset("veh_mpv", "vehicles", note="MPV / minivan; paint A = body")
def veh_mpv(A):
    _hs_car(A, 4.6, 1.80, 0.32, 0.72, (0.02, 0.06, 0.74, 0.84), 0.72, kind="mpv")


@asset("veh_pickup", "vehicles", note="pickup with an open bed; paint A = body")
def veh_pickup(A):
    _hs_car(A, 5.2, 1.85, 0.42, 0.62, (0.42, 0.46, 0.70, 0.78), 0.60, wheel_r=0.37, kind="pickup")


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
    import bmesh
    L, W_, H = 12.0, 2.5, 3.6
    hw = W_ * 0.5
    wheel_r = 0.50
    r_a = wheel_r + 0.11
    axles = (L * 0.36, -L * 0.22, -L * 0.33)
    for idx_z, zw in enumerate(axles):
        A.add(cyl(0.055, 0.055, W_ - 0.55, 8), "steel_dark", M(0, wheel_r, zw, 0, 0, pi / 2))
        for sx in (1, -1):
            _hs_heavy_wheel(A, sx * (hw - 0.22), wheel_r, zw, wheel_r, 0.32, seg=14, hub_col="alu")
            if idx_z > 0:
                _hs_heavy_wheel(A, sx * (hw - 0.55), wheel_r, zw, wheel_r, 0.30, seg=14, hub_col="steel_dark")
            _hs_arch_tub(A, sx, wheel_r + 0.02, zw, r_a * 0.95, depth=0.55, x_outer=hw - 0.02)

    # SubD coach shell with 3 wheel-arch cutouts per side (12+ stations along z)
    bm = bmesh.new()
    cl = bm.edges.layers.float.new("crease")
    z_pts = [-L * 0.50, -L * 0.47]
    for zw in (-L * 0.33, -L * 0.22, L * 0.36):
        # Avoid overlapping adjacent rear arches (-0.33L=-3.96, -0.22L=-2.64, r_a=0.61 -> gap 0.10m, strictly monotonic!)
        for th in (pi, 0.5 * pi, 0.0):
            z_pts.append(zw + r_a * cos(th))
        if zw < 0 and zw < -3.0:
            pass
    # Insert mid-body station cleanly between -L*0.22+r_a (-2.03) and L*0.36-r_a (3.71)
    # Rebuild monotonic list cleanly
    sts = [
        (-L * 0.50, 0.94, 0.48, H - 0.12, "end"),
        (-L * 0.47, 1.00, 0.42, H, "body"),
    ]
    for zw in (-L * 0.33, -L * 0.22):
        for th in (pi, 0.5 * pi, 0.0):
            sts.append((zw + r_a * cos(th), 1.01, max(0.42, wheel_r + 0.02 + r_a * sin(th)), H, "arch"))
    for zm in (-0.8, 1.6):
        sts.append((zm, 1.00, 0.42, H, "body"))
    for th in (pi, 0.5 * pi, 0.0):
        sts.append((L * 0.36 + r_a * cos(th), 1.01, max(0.42, wheel_r + 0.02 + r_a * sin(th)), H, "arch"))
    sts.extend([
        (L * 0.455, 0.99, 0.42, H - 0.06, "body"),
        (L * 0.488, 0.94, 0.48, H - 0.22, "end"),
    ])

    rings = []
    for zz, wfac, yl, yt, tag in sts:
        xf = hw * wfac
        xin = xf - (0.38 if tag == "arch" else 0.15)
        pts = [
            (0.0, 0.44, zz),
            (xin, yl, zz),
            (xf, yl + (0.02 if tag != "arch" else 0.0), zz),
            (xf, yt - 0.35, zz),
            (xf * 0.95, yt, zz),
            (0.0, yt + 0.04, zz),
        ]
        rings.append(([bm.verts.new(p) for p in pts], tag))
    for k in range(len(rings) - 1):
        rA, tA = rings[k]
        rB, tB = rings[k + 1]
        for j in range(5):
            f = bm.faces.new((rA[j], rB[j], rB[j + 1], rA[j + 1]))
            f.material_index = 1 if (j == 0 or (j == 1 and tA == "arch" and tB == "arch")) else 0
        for j, cv in ((1, 0.85), (3, 0.70), (4, 0.75)):
            e = bm.edges.get((rA[j], rB[j]))
            if e:
                e[cl] = cv
    for idx, rev in ((0, True), (-1, False)):
        rr = rings[idx][0]
        f1 = bm.faces.new((rr[0], rr[1], rr[2], rr[3]) if not rev else (rr[3], rr[2], rr[1], rr[0]))
        f2 = bm.faces.new((rr[0], rr[3], rr[4], rr[5]) if not rev else (rr[5], rr[4], rr[3], rr[0]))
        f1.material_index = 0
        f2.material_index = 0
    _hs_subd_add(A, bm, [("paint", 1, False), ("plastic_black", 0, False)], levels=1, mirror_x=True)

    # Recessed two-tier sleeper windows + dark frames + painted window piers + panoramic windshield
    A.add(box(W_ * 0.88, 1.24, 0.06), "plastic_black", M(0, H - 1.05, L * 0.494, -0.06, 0, 0), bev=0.01)  # windshield frame
    A.add(box(W_ * 0.83, 1.16, 0.05), "glass", M(0, H - 1.05, L * 0.504, -0.06, 0, 0), bev=0.01)
    for y_row, h_row, z_len, z_off in ((H - 0.62, 0.56, L * 0.78, -L * 0.06), (H - 1.54, 0.48, L * 0.72, -L * 0.09)):
        for sx in (1, -1):
            A.add(box(0.04, h_row + 0.05, z_len + 0.06), "plastic_black", M(sx * (hw + 0.004), y_row, z_off))
            A.add(box(0.03, h_row, z_len), "glass", M(sx * (hw + 0.014), y_row, z_off))
        for zp in (-3.6, -1.8, 0.0, 1.8, 3.6):
            if abs(zp - z_off) < z_len * 0.48:
                for sx in (1, -1):
                    A.add(box(0.04, h_row + 0.06, 0.12), "plastic_black", M(sx * (hw + 0.012), y_row, zp))
    # Stripes, luggage bay doors, roof HVAC pods, mirrors, grille, headlamps & taillights
    A.add(box(W_ + 0.025, 0.12, L * 0.88), "#d8483a", M(0, 1.08, -0.2))
    A.add(box(W_ + 0.025, 0.07, L * 0.88), "#e9c547", M(0, 1.22, -0.2))
    for zl in (-1.2, 0.3, 1.8):
        for sx in (1, -1):
            A.add(box(0.035, 0.56, 1.32), "paint", M(sx * (hw + 0.008), 0.82, zl), tint=1, bev=0.01)
            A.add(box(0.03, 0.04, 0.14), "chrome", M(sx * (hw + 0.020), 0.62, zl))
    A.add(box(1.5, 0.24, 2.8), "#dce0e4", M(0, H + 0.12, -0.4), bev=0.06)          # roof HVAC pod
    A.add(box(W_ * 0.56, 0.22, 0.06), "plastic_black", M(0, 0.72, L * 0.496))       # front grille
    for dy in (-0.05, 0.0, 0.05):
        A.add(box(W_ * 0.52, 0.02, 0.05), "chrome", M(0, 0.72 + dy, L * 0.506))
    A.add(box(W_ * 0.54, 0.85, 0.04), "plastic_black", M(0, 1.05, -L * 0.502))      # rear engine louvres
    for sx in (1, -1):
        A.add(box(0.32, 0.13, 0.06), "plastic_black", M(sx * 0.88, 0.80, L * 0.492), bev=0.01)
        A.add(box(0.28, 0.10, 0.05), "glass_lamp", M(sx * 0.88, 0.80, L * 0.502), bev=0.01)
        A.add(box(0.08, 0.10, 0.05), "lens_amber", M(sx * 1.04, 0.80, L * 0.486))
        A.add(box(0.14, 0.42, 0.06), "lens_red", M(sx * 0.94, 0.95, -L * 0.498), bev=0.01)
        A.add(box(0.05, 0.05, 0.42), "plastic_black", M(sx * (hw + 0.10), H - 1.15, L * 0.47, 0.3, 0, 0))
        A.add(box(0.12, 0.34, 0.08), "plastic_black", M(sx * (hw + 0.14), H - 1.32, L * 0.50), bev=0.015)  # coach mirror


def cab(A, z0, W_, h=2.4, depth=2.0):
    A.add(loft([rsec(W_, 0.55, h, z0 - depth / 2, 0.15), rsec(W_, 0.55, h, z0 + depth / 2 - 0.25, 0.2), rsec(W_ * 0.94, 0.6, h - 0.15, z0 + depth / 2, 0.15)]), W, tint=1)
    A.add(box(W_ * 0.9, 0.75, 0.06), GLASS, M(0, h - 0.6, z0 + depth / 2 + 0.01))
    for sx in (1, -1):
        A.add(box(0.04, 0.6, 0.8), GLASS, M(sx * (W_ / 2 + 0.01), h - 0.6, z0 + depth * 0.15))
        A.add(box(0.3, 0.14, 0.05), "#fff3c4", M(sx * W_ * 0.35, 0.85, z0 + depth / 2 + 0.02))
        A.add(box(0.06, 0.4, 0.06), DARK, M(sx * (W_ / 2 + 0.12), h - 0.6, z0 + depth / 2 - 0.2))


def _hs_truck_cab(A, z0, W_, h=2.5, depth=2.0, z_axle=None):
    """Hard-surface SubD cab-over truck cab with recessed windshield, side windows, bumper lamps, grille & mirrors."""
    import bmesh
    hw = W_ * 0.5
    zf = z0 + depth * 0.5
    zb = z0 - depth * 0.5
    bm = bmesh.new()
    cl = bm.edges.layers.float.new("crease")
    sts = [
        (zb, 0.99, 0.62, h),
        (zb + depth * 0.35, 1.00, 0.60, h),
        (zf - 0.26, 0.99, 0.60, h - 0.04),
        (zf - 0.02, 0.94, 0.66, h - 0.20),
    ]
    rings = []
    for zz, wf, yl, yt in sts:
        xf = hw * wf
        pts = [(0.0, yl, zz), (xf, yl, zz), (xf * 0.95, yt, zz), (0.0, yt + 0.03, zz)]
        rings.append([bm.verts.new(p) for p in pts])
    for k in range(3):
        for j in range(3):
            bm.faces.new((rings[k][j], rings[k + 1][j], rings[k + 1][j + 1], rings[k][j + 1])).material_index = 0
        for j, cv in ((1, 0.75), (2, 0.75)):
            e = bm.edges.get((rings[k][j], rings[k + 1][j]))
            if e:
                e[cl] = cv
    for idx, rev in ((0, True), (3, False)):
        rr = rings[idx]
        bm.faces.new((rr[0], rr[1], rr[2], rr[3]) if not rev else (rr[3], rr[2], rr[1], rr[0])).material_index = 0
    _hs_subd_add(A, bm, [("paint", 1, False)], levels=1, mirror_x=True)

    # Recessed windshield + gasket + side windows + wipers + front bumper/grille/headlamps + mirrors + steps
    A.add(box(W_ * 0.90, 0.80, 0.06), "plastic_black", M(0, h - 0.62, zf + 0.01, -0.10, 0, 0))
    A.add(box(W_ * 0.84, 0.72, 0.05), "glass", M(0, h - 0.62, zf + 0.025, -0.10, 0, 0))
    A.add(box(W_ * 0.96, 0.34, 0.16), "plastic_black", M(0, 0.76, zf - 0.02), bev=0.025)          # front bumper
    A.add(box(W_ * 0.64, 0.28, 0.06), "plastic_black", M(0, h - 1.24, zf + 0.015))              # grille opening
    for dy in (-0.07, 0.0, 0.07):
        A.add(box(W_ * 0.58, 0.025, 0.05), "chrome", M(0, h - 1.24 + dy, zf + 0.032))           # chrome grille bars
    A.add(box(0.48, 0.11, 0.025), "sign_white", M(0, 0.74, zf + 0.065))                         # front plate
    for sx in (1, -1):
        A.add(box(0.04, 0.62, 0.82), "plastic_black", M(sx * (hw + 0.004), h - 0.60, z0 + depth * 0.14))
        A.add(box(0.03, 0.54, 0.74), "glass", M(sx * (hw + 0.016), h - 0.60, z0 + depth * 0.14))
        A.add(box(0.30, 0.14, 0.06), "plastic_black", M(sx * hw * 0.72, 0.82, zf + 0.025), bev=0.01)
        A.add(box(0.24, 0.11, 0.05), "glass_lamp", M(sx * hw * 0.72, 0.82, zf + 0.040), bev=0.01)
        A.add(box(0.06, 0.10, 0.05), "lens_amber", M(sx * hw * 0.88, 0.82, zf + 0.025))
        A.add(box(0.05, 0.42, 0.05), "plastic_black", M(sx * (hw + 0.09), h - 0.62, zf - 0.18))
        A.add(box(0.09, 0.34, 0.06), "plastic_black", M(sx * (hw + 0.14), h - 0.62, zf - 0.18), bev=0.01)
        A.add(box(0.14, 0.04, 0.34), "alu", M(sx * (hw - 0.04), 0.58, zf - 0.35))                # cab entry step
        A.add(box(0.44, 0.02, 0.02), "plastic_black", M(sx * 0.25, h - 0.96, zf + 0.052, 0, 0, sx * 0.12))


@asset("veh_boxtruck", "vehicles", note="box truck; paint A = cab")
def veh_boxtruck(A):
    L, W_ = 7.0, 2.3
    hw = W_ * 0.5
    for zw in (L * 0.5 - 1.1, -L * 0.3):
        A.add(cyl(0.055, 0.055, W_ - 0.45, 8), "steel_dark", M(0, 0.48, zw, 0, 0, pi / 2))
    for sx in (1, -1):
        _hs_heavy_wheel(A, sx * (hw - 0.22), 0.48, L * 0.5 - 1.1, 0.48, 0.32, seg=20, hub_col="alu")
        _hs_heavy_wheel(A, sx * (hw - 0.22), 0.48, -L * 0.3, 0.48, 0.32, seg=20, hub_col="alu")
        _hs_heavy_wheel(A, sx * (hw - 0.55), 0.48, -L * 0.3, 0.48, 0.30, seg=20, hub_col="steel_dark")
        _hs_arch_tub(A, sx, 0.50, L * 0.5 - 1.1, 0.58, depth=0.45, x_outer=hw - 0.04)
    _hs_truck_cab(A, L * 0.5 - 1.0, W_, 2.5, 2.0)
    A.add(box(W_ * 0.78, 0.30, 1.4), "paint", M(0, 2.66, L * 0.5 - 1.15, -0.22, 0, 0), tint=1, bev=0.05)  # wind fairing
    # Steel C-channel frame, fuel tank, battery box, air tanks, side underrun bars, mudflaps, rear bumper & tail lamps
    for sx in (1, -1):
        A.add(box(0.12, 0.22, L - 0.4), "steel_dark", M(sx * 0.42, 0.62, 0))
        A.add(box(0.05, 0.14, 1.8), "alu", M(sx * (hw - 0.08), 0.58, -0.35))                    # side underrun guard
        A.add(box(0.34, 0.42, 0.03), "rubber", M(sx * (hw - 0.22), 0.36, -L * 0.3 - 0.52))      # mudflap
        A.add(box(0.24, 0.10, 0.05), "lens_red", M(sx * 0.78, 0.56, -L * 0.5 + 0.02))
        A.add(box(0.08, 0.10, 0.05), "lens_amber", M(sx * 0.96, 0.56, -L * 0.5 + 0.02))
    A.add(cyl(0.22, 0.22, 0.85, 14), "alu", M(hw - 0.32, 0.56, 0.55, pi / 2, 0, 0))             # saddle fuel tank
    A.add(box(0.34, 0.26, 0.46), "plastic_black", M(-(hw - 0.32), 0.58, 0.55), bev=0.02)        # battery box
    A.add(cyl(0.04, 0.04, 1.8, 8), "steel", M(-(hw - 0.36), 1.85, L * 0.5 - 2.08))              # vertical exhaust stack
    A.add(box(W_ * 0.94, 0.12, 0.10), "steel_dark", M(0, 0.52, -L * 0.5 + 0.08))
    # Ribbed insulated box body + corner alu extrusions + side scuff slats + reefer unit + rear doors & locking bars
    box_l = L - 2.25
    A.add(box(W_ + 0.06, 2.48, box_l), "#f4f1e8", M(0, 1.96, -1.10), bev=0.05)
    for i in range(12):
        zr = -1.10 - box_l * 0.45 + i * (box_l * 0.90) / 11
        for sx in (1, -1):
            A.add(box(0.03, 2.28, 0.08), "#e6e2d8", M(sx * (hw + 0.04), 1.96, zr))
        A.add(box(W_ - 0.10, 0.03, 0.08), "#e6e2d8", M(0, 3.21, zr))
    for sx in (1, -1):
        A.add(box(0.05, 2.48, 0.07), "alu", M(sx * (hw + 0.04), 1.96, -1.10 + box_l * 0.5))
        A.add(box(0.05, 2.48, 0.07), "alu", M(sx * (hw + 0.04), 1.96, -1.10 - box_l * 0.5))
        A.add(box(0.04, 0.05, box_l), "alu", M(sx * (hw + 0.04), 3.19, -1.10))
        A.add(box(0.04, 0.08, box_l - 0.1), "alu", M(sx * (hw + 0.04), 0.95, -1.10))
        A.add(cyl(0.018, 0.018, 2.34, 8), "chrome", M(sx * 0.24, 1.96, -1.10 - box_l * 0.5 - 0.035))
    A.add(box(0.03, 2.38, 0.03), "steel_dark", M(0, 1.96, -1.10 - box_l * 0.5 - 0.02))
    A.add(box(1.10, 0.52, 0.34), "#dce0e4", M(0, 2.86, -1.10 + box_l * 0.5 + 0.16), bev=0.04)
    A.add(box(0.75, 0.32, 0.04), "plastic_black", M(0, 2.86, -1.10 + box_l * 0.5 + 0.34))


@asset("veh_container", "vehicles", note="container truck; paint A = cab, paint B = the container")
def veh_container(A):
    L, W_ = 12.5, 2.5
    hw = W_ * 0.5
    for zw in (L * 0.5 - 1.1, L * 0.5 - 3.4, -L * 0.5 + 1.6, -L * 0.5 + 2.8):
        A.add(cyl(0.055, 0.055, W_ - 0.45, 8), "steel_dark", M(0, 0.50, zw, 0, 0, pi / 2))
    # 14 heavy wheels (2 steer + 4 tractor drive + 8 trailer tandem)
    for sx in (1, -1):
        _hs_heavy_wheel(A, sx * (hw - 0.22), 0.50, L * 0.5 - 1.1, 0.50, 0.32, seg=12, hub_col="alu")
        _hs_arch_tub(A, sx, 0.52, L * 0.5 - 1.1, 0.60, depth=0.45, x_outer=hw - 0.04)
        for zw in (L * 0.5 - 3.4, -L * 0.5 + 1.6, -L * 0.5 + 2.8):
            _hs_heavy_wheel(A, sx * (hw - 0.22), 0.50, zw, 0.50, 0.32, seg=10, hub_col="alu")
            _hs_heavy_wheel(A, sx * (hw - 0.55), 0.50, zw, 0.50, 0.30, seg=10, hub_col="steel_dark")
    _hs_truck_cab(A, L * 0.5 - 1.1, W_, 2.9, 2.2)
    A.add(box(W_ * 0.82, 0.34, 1.8), "paint", M(0, 3.06, L * 0.5 - 1.25, -0.22, 0, 0), tint=1, bev=0.06)  # aero roof fairing
    # Skeletal steel tractor + gooseneck trailer chassis, landing gear, fuel tanks, rear bumper & lamps
    for sx in (1, -1):
        A.add(box(0.14, 0.26, L - 0.6), "steel_dark", M(sx * 0.44, 0.72, 0))
        A.add(box(0.08, 0.52, 0.14), "steel_dark", M(sx * 0.58, 0.54, 0.9))                      # landing gear legs
        A.add(cyl(0.24, 0.24, 1.05, 10), "alu", M(sx * (hw - 0.34), 0.68, L * 0.5 - 2.4, pi / 2, 0, 0))
        A.add(box(0.32, 0.42, 0.03), "rubber", M(sx * (hw - 0.22), 0.38, -L * 0.5 + 1.0))
        A.add(box(0.26, 0.10, 0.05), "lens_red", M(sx * 0.85, 0.64, -L * 0.5 + 0.02))
        A.add(box(0.08, 0.10, 0.05), "lens_amber", M(sx * 1.04, 0.64, -L * 0.5 + 0.02))
    A.add(box(W_ * 0.92, 0.12, 0.12), "steel_dark", M(0, 0.60, -L * 0.5 + 0.08))
    # Corrugated 40ft ISO shipping container (paint B, tint=2) with corner castings & locking rods
    c_l = L - 2.65
    c_zc = -1.25
    A.add(box(W_ - 0.06, 2.58, c_l), "paint", M(0, 2.26, c_zc), tint=2, bev=0.02)
    n_ribs = 18
    for i in range(n_ribs):
        zr = c_zc - c_l * 0.46 + i * (c_l * 0.92) / (n_ribs - 1)
        for sx in (1, -1):
            A.add(box(0.045, 2.34, 0.13), "paint", M(sx * (hw - 0.01), 2.26, zr), tint=2)
        A.add(box(W_ - 0.22, 0.04, 0.13), "paint", M(0, 3.55, zr), tint=2)
    for sx in (1, -1):
        A.add(box(0.10, 2.60, 0.12), "paint", M(sx * (hw - 0.04), 2.26, c_zc + c_l * 0.5 - 0.04), tint=2)
        A.add(box(0.10, 2.60, 0.12), "paint", M(sx * (hw - 0.04), 2.26, c_zc - c_l * 0.5 + 0.04), tint=2)
        for bx in (0.28, 0.68):
            A.add(cyl(0.018, 0.018, 2.42, 6), "chrome", M(sx * bx, 2.26, c_zc - c_l * 0.5 - 0.035))
    A.add(box(0.03, 2.48, 0.03), "steel_dark", M(0, 2.26, c_zc - c_l * 0.5 - 0.02))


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
    anc = mh_figure(A, top="#3d5a7a", bottom="#2a2a2c", t_top=0, t_bot=0, hat="nonla",
                    arms=((-0.75, 0.10), (-0.75, 0.10)), stoop=0.18, height=1.60,
                    m=M(0, 0.54, -1.7), target_tris=320)
    hp = tuple(anc["hand_L"].translation)
    A.add(sweep([hp, (0.4, 0.6, -2.1), (0.6, -0.2, -2.7)], [0.03, 0.03, 0.09], 5), "#8a6a3a")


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


def lettering(text, h):
    """Flat letters h m high in Blender's own font, centred, facing +z."""
    cu = bpy.data.curves.new("letters", "FONT")
    cu.body, cu.size, cu.align_x, cu.align_y, cu.resolution_u = text, h / 0.7, "CENTER", "CENTER", 1
    ob = bpy.data.objects.new("letters", cu)
    me = ob.to_mesh()
    part = [tuple(v.co) for v in me.vertices], [tuple(q.vertices) for q in me.polygons]
    ob.to_mesh_clear()
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    return part


def river_barge(A, L, B, D, draft, load=0, house=(4.6, 5.0), bridge=False, number="VC-0000", wall="#efe6c6", trim_c="#2a56b0", roof="#2f6db5"):
    """A self-propelled steel river barge (sà lan tự hành), waterline y = 0, bow +z. Bow, stern, house, tyres, bollards, rails and hatch plates keep
    their own size; between them the hull is straight, so a longer or wider barge has more bays (about 4.6 m each), not bigger ones. D: depth of the
    hull amidships; draft: how much of it is under water; load: heaps of sand in the hold (0: empty, one looks into it). number: fictional."""
    rnd, side, z0, bow = random.Random(int(L * 100)), 0.75, -L / 2, min(6.5, L * 0.17)
    y0, y1, zb, zh0 = -draft, D - draft, L / 2 - bow, z0 + 2.4 + house[1] + 1.4
    zh1 = zb - 0.6
    bays = round((zh1 - zh0) / 4.6)
    plan = [(z0, 0.8, 1.1, 0.25), (z0 + 1.5, 0.95, 0.35, 0.12), (z0 + 3.5, 1, 0, 0), (zh0, 1, 0, 0), (zh1, 1, 0, 0), (zb, 1, 0, 0), (zb + 0.35 * bow, 0.97, 0.05, 0.12),
            (zb + 0.65 * bow, 0.84, 0.35, 0.45), (zb + 0.87 * bow, 0.6, 0.85, 0.8), (L / 2, 0.3, 1.5, 1.0)]  # z, width, keel up, sheer up

    def sec(z, w, up, sh):
        x, lo, hi, s = w * B / 2, y0 + min(up, D * 0.45), y1 + sh, min(side, w * B / 4)
        return [(x, lo + 0.4, z), (x, hi, z), (x - s, hi, z), (s - x, hi, z), (-x, hi, z), (-x, lo + 0.4, z), (0.4 - x, lo, z), (x - 0.4, lo, z)]
    V, F = loft([sec(*q) for q in plan])
    A.add((V, [f for i, f in enumerate(F) if i != 3 * 8 + 2]), "paint", tint=1)  # (the deck is open over the hold)
    A.add(box(B + 0.03, 0.3, zb - z0 - 3.5), "hull_damp" if load else "rust", M(0, 0.02, (zb + z0 + 3.5) / 2))
    for sx in (1, -1):  # a rubbing strake right round, then truck tyres and bollards along it
        A.add(sweep([(sx * (w * B / 2 + 0.02), y1 + sh - 0.16, z) for z, w, _, sh in plan], 0.085, 5), "steel_dark")
        ring = lathe([(0.29, -0.12), (0.46, -0.13), (0.5, 0.0), (0.46, 0.13), (0.29, 0.12), (0.29, -0.12)], 9)
        for k in range(1 + bays // 2):
            z = z0 + 2.6 + k * (zb - z0 - 3.2) / max(1, bays // 2)
            A.add((ring[0], ring[1][:-2]), "tyre", M(sx * (B / 2 + 0.17), y1 - 0.62 if y1 > 1 else 0.12, z, 0, 0, pi / 2))
            for d in (-0.22, 0.22):
                A.add(cyl(0.09, 0.1, 0.36, 7), "steel_dark", M(sx * (B / 2 - 0.3), y1 + 0.18, z + 0.9 + d))
    # the hold: walls that stand 0.75 m over the deck as the coaming, their knees and cap, then sand or the empty floor and its cross beams
    w, yf, top, zm, zl = B - 2 * side, y0 + 0.5, y1 + 0.75, (zh0 + zh1) / 2, zh1 - zh0
    for sx in (1, -1):
        A.add(box(0.06, top - yf, zl), "rust", M(sx * w / 2, (top + yf) / 2, zm))
        A.add(box(w, top - yf, 0.06), "rust", M(0, (top + yf) / 2, zm + sx * zl / 2))
        A.add(box(0.2, 0.07, zl + 0.2), "steel_dark", M(sx * w / 2, top, zm))
        A.add(box(w, 0.07, 0.2), "steel_dark", M(0, top, zm + sx * zl / 2))
        for k in range(2 * bays + 1):
            A.add(box(0.2, 0.66, 0.05), "rust", M(sx * (w / 2 + 0.12), y1 + 0.34, zh0 + k * zl / (2 * bays)))
    if load:
        nx, nz, tall = 9, 4 * bays, 0.6 * w / 2
        hs = [zh0 + (i + 0.5) * zl / load for i in range(load)]
        P = [(-w / 2 + 0.03 + (w - 0.06) * i / nx, 0, zh0 + 0.03 + (zl - 0.06) * j / nz) for j in range(nz + 1) for i in range(nx + 1)]
        P = [(x, y1 + 0.42 + max(0.0, max(tall - 0.6 * hypot(x, (z - h) * min(1.0, 1.15 * w * load / zl)) for h in hs)) + rnd.uniform(-0.05, 0.05), z) for x, _, z in P]
        A.add((P, [(a, a + nx + 1, a + nx + 2, a + 1) for j in range(nz) for i in range(nx) for a in (j * (nx + 1) + i,)]), "#c9a46a", rough=0.9)
    else:
        A.add(box(w, 0.05, zl), "rust", M(0, yf, zm))
        for k in range(1, bays):
            A.add(cyl(0.09, 0.09, w, 6), "steel_dark", M(0, top - 0.12, zh0 + k * zl / bays, 0, 0, pi / 2))
    # the stern: a deck house with steel doors and round-cornered windows, a deep-edged roof on posts, barrels, a rail
    hw, hl = house
    hz, H = z0 + 2.4 + hl / 2, 2.25
    A.add(box(hw, H, hl), wall, M(0, y1 + H / 2, hz), bev=0.05)
    n = int((hl - 0.5) / 1.15)
    for sx in (1, -1):
        for k in range(n):
            z = hz + (k - (n - 1) / 2) * 1.15
            if k == 1:
                A.add(box(0.06, 1.75, 0.72), trim_c, M(sx * hw / 2, y1 + 0.95, z), bev=0.02)
                A.add(cyl(0.14, 0.14, 0.1, 10), "glass", M(sx * hw / 2, y1 + 1.45, z, 0, 0, pi / 2))
            else:
                A.add(box(0.06, 0.66, 0.54), trim_c, M(sx * hw / 2, y1 + 1.45, z), bev=0.02)
                A.add(box(0.1, 0.48, 0.36), "glass", M(sx * hw / 2, y1 + 1.45, z), bev=0.02)
        for x in (-hw / 4, hw / 4):
            A.add(box(0.7, 0.66, 0.06), trim_c, M(x, y1 + 1.45, hz + sx * hl / 2), bev=0.02)
            A.add(box(0.52, 0.48, 0.1), "glass", M(x, y1 + 1.45, hz + sx * hl / 2), bev=0.02)
        A.add(cyl(0.05, 0.05, H, 6), roof, M(sx * (hw / 2 + 0.4), y1 + H / 2, hz - hl / 2 - 0.5))
        A.add(box(0.03, 0.34, 1.5), "#1f3f9a", M(sx * (hw / 2 + 0.5), y1 + H + 0.13, hz))
        A.add(lettering(number, 0.24), "#f4f4f0", M(sx * (hw / 2 + 0.52), y1 + H + 0.13, hz, 0, sx * pi / 2, 0))
    A.add(box(hw + 1.0, 0.26, hl + 1.2), roof, M(0, y1 + H + 0.13, hz), bev=0.03)
    for x, c in ((-1.3, "#2458a8"), (-0.6, "#2458a8"), (1.1, "#b8322a")):
        A.add(cyl(0.29, 0.27, 0.9, 10), c, M(x, y1 + 0.6, z0 + 0.95))
    rail = [(-0.4 * B, z0 + 1.6), (-0.4 * B, z0 + 0.3), (0.4 * B, z0 + 0.3), (0.4 * B, z0 + 1.6)]
    for h in (0.55, 0.95):
        A.add(sweep([(x, y1 + 0.2 + h, z) for x, z in rail], 0.022, 4), "galv")
    for x, z in rail + [(0, z0 + 0.3)]:
        A.add(cyl(0.025, 0.025, 1.0, 5), "galv", M(x, y1 + 0.65, z))
    bw, bz, by = (3.2, hz + hl / 2 - 1.5, y1 + H + 0.26) if bridge else (hw * 0.62, hz + hl / 2 - 1.2, y1 + H - 0.55)  # (the small one's wheelhouse only looks out over the roof)
    A.add(box(bw, 2.0, 2.4), wall, M(0, by + 1.0, bz), bev=0.05)
    A.add(box(bw + 0.05, 0.72, 2.1), "glass", M(0, by + 1.4, bz))
    A.add(box(bw - 0.3, 0.72, 2.45), "glass", M(0, by + 1.4, bz))
    A.add(box(bw + 0.8, 0.14, 3.2), roof, M(0, by + 2.07, bz), bev=0.03)
    A.add(cyl(0.035, 0.05, 2.4, 6), "alu", M(0, by + 3.3, bz - 0.8))
    A.add(sphere(0.1, 7, 5), "glass_lamp", M(0, by + 4.55, bz - 0.8))
    A.add(cyl(0.13, 0.1, 0.2, 9), "alu", M(0.6, by + 2.3, bz + 1.2, pi / 2, 0, 0))  # (search light)
    A.add(box(0.12, 0.2, 0.26), "lens_red", M(bw / 2 + 0.34, by + 1.9, bz + 1.0))  # (port is +x)
    A.add(box(0.12, 0.2, 0.26), "#1f9a4a", M(-bw / 2 - 0.34, by + 1.9, bz + 1.0))
    # the bow: anchor winch, mast with a ladder, hawse pipes with the anchors in them
    zw, yw = zb + 0.45 * bow, y1 + 0.28
    A.add(cyl(0.26, 0.26, 1.3, 10), "steel_dark", M(0, yw + 0.45, zw, 0, 0, pi / 2))
    for x in (-0.7, 0.7):
        A.add(box(0.07, 0.85, 0.75), "#2458a8", M(x, yw + 0.4, zw))
    A.add(cyl(0.06, 0.1, 4.2, 7), "rust", M(0, yw + 2.1, zw + 1.3))
    for x in (-0.16, 0.16):
        A.add(cyl(0.015, 0.015, 3.6, 4), "rust", M(x, yw + 1.9, zw + 1.05))
    for k in range(9):
        A.add(box(0.32, 0.025, 0.025), "rust", M(0, yw + 0.3 + k * 0.4, zw + 1.05))
    A.add(sphere(0.09, 7, 5), "glass_lamp", M(0, yw + 4.28, zw + 1.3))
    for sx in (1, -1):
        m = M(sx * 0.74 * B / 2, y1 - 0.15, zb + 0.77 * bow, 0, sx * 0.75, 0)
        A.add(cyl(0.2, 0.2, 0.26, 10), "steel_dark", m @ M(0, 0, 0.06, pi / 2, 0, 0))
        A.add(box(0.1, 0.62, 0.1), "steel_dark", m @ M(0, -0.3, 0.2))
        A.add(box(0.66, 0.13, 0.16), "steel_dark", m @ M(0, -0.6, 0.2))
        for x in (-0.28, 0.28):
            A.add(box(0.1, 0.34, 0.1), "steel_dark", m @ M(x, -0.46, 0.24))
    return y1 + H + (4.8 if bridge else 4.0)


@asset("boat_barge", "boats", note="sà lan tự hành miền Bắc, chạy không: a 60.5 x 8.9 m self-propelled river barge riding high and empty, its open hold in bays, deck house and wheelhouse at the stern; paint A = hull")
def boat_barge(A):
    river_barge(A, 60.5, 8.92, 3.3, 0.8, house=(5.4, 6.6), bridge=True, number="VC-6050", wall="#f1efe6", trim_c="#a8322a", roof="#a8322a")


# ======================================================== props ========================================================
def _pole(A, coil=False):
    # Tapered spun concrete pole + collar bands + footing pad
    A.add(cyl(0.24, 0.26, 0.08, 12), "concrete", M(0, 0.04, 0))
    A.add(lathe([(0.20, 0), (0.17, 4.0), (0.11, 10.0)], 12), "concrete")
    for y in (2.8, 5.5, 8.4, 9.2):
        r = 0.20 - 0.009 * y
        A.add(cyl(r + 0.022, r + 0.022, 0.06, 10), "galv", M(0, y, 0))
    # Dual galvanized steel crossarms, all to one side ("xà lệch", where trees or houses stand close: +x, the road's side), with diagonal braces & ribbed ceramic insulators where the wires hang (place.js WIRE)
    for y, w in ((9.3, 1.9), (8.5, 1.6)):
        A.add(box(w + 0.35, 0.10, 0.10), "galv", M(w / 2 - 0.075, y, 0.04))
        for q, d in ((0.45, 0.42), (0.75, 0.75)):
            A.add(sweep([(0, y - d, 0.04), (w * q, y - 0.04, 0.04)], 0.015, 4), "galv")
        for x in (0.45, (0.45 + w) / 2, w):
            A.add(cyl(0.018, 0.018, 0.08, 6), "galv", M(x, y + 0.06, 0.04))
            A.add(lathe([(0.055, 0), (0.08, 0.04), (0.045, 0.09), (0.075, 0.14), (0.04, 0.19), (0.065, 0.23), (0, 0.26)], 10),
                  "ceramic_glaze", M(x, y + 0.08, 0.04))
    if coil:  # spare cable tied up behind the pole: an open ring of loose turns, about half a metre wide (a lathe closed it to a solid disc)
        rnd = random.Random(7)
        for k in range(6):
            r, x, y, z = rnd.uniform(0.21, 0.27), rnd.uniform(-0.015, 0.015), 4.75 + rnd.uniform(-0.025, 0.01), -0.21 - 0.013 * k
            A.add(sweep([(x + r * cos(a), y + r * 1.06 * sin(a), z + 0.008 * sin(2 * a + k)) for a in (2 * pi * i / 18 for i in range(19))], 0.0085, 4), "#34363a")
        for a in (0.5 * pi, 1.25 * pi, 1.75 * pi):  # its ties
            A.add(box(0.03, 0.1, 0.1), "#1f2022", M(0.24 * cos(a), 4.75 + 0.25 * sin(a), -0.243, 0, 0, a - pi / 2))
        A.add(box(0.05, 0.05, 0.14), "galv", M(0, 4.98, -0.17))
    # Low-mounted galvanized meter cabinet with warning placard
    A.add(box(0.34, 0.48, 0.22), "alu", M(0, 3.0, 0.22), bev=0.02)
    A.add(box(0.14, 0.12, 0.01), "sign_yellow", M(0, 3.05, 0.335))


@asset("pole_power", "props", wear=0.35, note="concrete power pole with galvanized crossarms, ceramic insulators & meter box")
def pole_power(A):
    _pole(A)


@asset("pole_transformer", "props", wear=0.35, note="concrete power pole with galvanized crossarms, ceramic insulators, finned twin transformers, HV bushings, a coil of spare cable & meter box")
def pole_transformer(A):
    _pole(A, coil=True)
    # Cantilever transformer cradle + gussets + twin finned oil tanks + HV ceramic bushings
    A.add(box(1.6, 0.10, 0.78), "steel_dark", M(0, 5.6, 0.44), bev=0.01)
    for sx in (-1, 1):
        A.add(sweep([(sx * 0.62, 4.95, 0.08), (sx * 0.62, 5.58, 0.72)], 0.025, 5), "steel_dark")
    for x in (-0.45, 0.45):
        A.add(cyl(0.27, 0.27, 0.90, 14), "alu", M(x, 6.10, 0.50))
        A.add(cyl(0.30, 0.30, 0.06, 14), "steel_dark", M(x, 6.58, 0.50))
        # Vertical cooling radiator fins around tank perimeter
        for k in range(6):
            ang = k * pi / 3
            A.add(box(0.025, 0.72, 0.09), "steel", M(x + sin(ang) * 0.28, 6.08, 0.50 + cos(ang) * 0.28, 0, ang, 0))
        for k in range(3):
            bx = x - 0.12 + k * 0.12
            A.add(lathe([(0.032, 0), (0.038, 0.06), (0.022, 0.12), (0.034, 0.18), (0.018, 0.24), (0, 0.26)], 8),
                  "ceramic_glaze", M(bx, 6.61, 0.50))


@asset("street_lamp", "props", wear=0.2, note="street lamp: bolted galvanized fluted column + sweeping arm + finned luminaire housing + diffuser glass (head at z≈1.9, y≈7.3)")
def street_lamp(A):
    A.add(box(0.36, 0.04, 0.36), "steel_dark", M(0, 0.02, 0), bev=0.008)
    for sx in (-1, 1):
        for sz in (-1, 1):
            A.add(cyl(0.014, 0.014, 0.05, 6), "galv", M(sx * 0.13, 0.045, sz * 0.13))
    A.add(lathe([(0.16, 0.04), (0.15, 0.55), (0.105, 0.65), (0.068, 7.20)], 10), "galv")
    A.add(box(0.08, 0.36, 0.03), "steel_dark", M(0, 1.35, 0.115))  # handhole hatch
    A.add(sweep([(0, 7.0, 0), (0, 7.45, 0.4), (0, 7.5, 1.0), (0, 7.4, 1.8)], 0.042, 8), "galv")
    A.add(cyl(0.065, 0.075, 0.12, 8), "steel_dark", M(0, 7.36, 1.56, pi / 2, 0, 0))
    A.add(box(0.36, 0.13, 0.72), "alu", M(0, 7.33, 1.9), bev=0.04)
    for zf in (1.68, 1.82, 1.96, 2.10):
        A.add(box(0.32, 0.02, 0.04), "steel_dark", M(0, 7.40, zf))
    A.add(box(0.28, 0.035, 0.56), "glass_lamp", M(0, 7.25, 1.9), bev=0.01)


@asset("stall_cart", "props", note="xe đẩy street-food cart with a glass case; paint A = awning")
def stall_cart(A):
    A.add(box(1.5, 0.8, 0.7), "wood", M(0, 0.62, 0), bev=0.03)
    A.add(box(1.4, 0.45, 0.6), "glass", M(0, 1.25, 0), bev=0.02)
    for x in (-0.68, 0.68):
        for z in (-0.28, 0.28):
            A.add(box(0.04, 0.47, 0.04), "alu", M(x, 1.25, z))
    for x in (-0.55, 0.55):
        A.add(cyl(0.2, 0.2, 0.05, 10), "tyre", M(x, 0.2, -0.3, 0, 0, pi / 2))
        A.add(cyl(0.1, 0.1, 0.07, 8), "alu", M(x, 0.2, -0.3, 0, 0, pi / 2))
    for x in (-0.7, 0.7):
        A.add(cyl(0.025, 0.025, 1.3, 6), "alu", M(x, 2.1, -0.32))
    A.add(box(1.8, 0.05, 1.3), "paint_matte", M(0, 2.78, 0.1, 0.12, 0, 0), tint=1)
    A.add(box(1.8, 0.2, 0.02), "paint_matte", M(0, 2.66, 0.75), tint=1)
    for i, c in enumerate(["#e8c35a", "#d8483a", "#7bbf6a"]):
        A.add(sphere(0.12, 7, 5), c, M(-0.4 + i * 0.4, 1.16, 0))
    A.add(cyl(0.2, 0.2, 0.25, 10), "alu", M(-0.45, 1.6, 0))


@asset("stool_plastic", "props", note="ghế nhựa: low plastic stool; paint A")
def stool_plastic(A):
    A.add(lathe([(0.15, 0), (0.15, 0.03), (0.13, 0.25), (0.15, 0.27), (0.15, 0.3), (0, 0.3)], 12), "paint_matte", tint=1)


@asset("table_plastic", "props", note="bàn nhựa: low plastic table; paint A")
def table_plastic(A):
    A.add(box(0.7, 0.04, 0.5), "paint_matte", M(0, 0.48, 0), tint=1, bev=0.015)
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(cyl(0.025, 0.03, 0.46, 6), "paint_matte", M(sx * 0.3, 0.23, sz * 0.2), tint=1)


@asset("stools_set", "props", note="a low table (paint A) with four stools (paint B) and two glasses")
def stools_set(A):
    table_plastic(A)
    for i in range(4):
        a = i * pi / 2 + 0.3
        A.add(lathe([(0.15, 0), (0.13, 0.25), (0.15, 0.27), (0.15, 0.3), (0, 0.3)], 12), "paint_matte", M(sin(a) * 0.6, 0, cos(a) * 0.48), tint=2)
    for x in (-0.12, 0.15):
        A.add(cyl(0.035, 0.03, 0.1, 8), "glass", M(x, 0.55, 0.05))


@asset("pot_plant", "props", wear=0.25, note="a glazed pot (paint A) with potting soil, upright canes and a leafy plant")
def pot_plant(A):
    A.add(lathe([(0.15, 0), (0.17, 0.04), (0.22, 0.12), (0.25, 0.40), (0.275, 0.45), (0.24, 0.48), (0.20, 0.44), (0, 0.44)], 14),
          "paint_matte", tint=1)
    A.add(cyl(0.21, 0.21, 0.02, 12), "#3a2a1c", M(0, 0.44, 0))
    for k in range(4):
        ang = k * pi / 2 + 0.4
        A.add(cyl(0.012, 0.016, 0.42, 5), "wood_dark", M(sin(ang) * 0.07, 0.62, cos(ang) * 0.07, cos(ang) * 0.16, 0, -sin(ang) * 0.16))
    rnd = random.Random(9)
    crown(A, rnd, 0, 0.85, 0, 0.356, 0.4, 0.35, 5, LEAF, 0.55, 0.8, 0.9)


@asset("pot_tall", "props", wear=0.25, note="a tall fluted planter with a clipped ornamental bonsai tree (cây cảnh); paint A = pot")
def pot_tall(A):
    A.add(lathe([(0.18, 0), (0.21, 0.05), (0.19, 0.10), (0.24, 0.68), (0.285, 0.74), (0.24, 0.76), (0.20, 0.71), (0, 0.71)], 14),
          "paint_matte", tint=1)
    A.add(cyl(0.22, 0.22, 0.02, 12), "#3a2a1c", M(0, 0.71, 0))
    A.add(sweep([(0, 0.71, 0), (0.04, 1.05, 0.03), (-0.03, 1.38, -0.02)], [0.055, 0.042, 0.028], 7), "wood_dark")
    for a, yb in ((0.4, 1.25), (2.5, 1.35), (4.6, 1.15)):
        A.add(sweep([(0, yb, 0), (sin(a) * 0.22, yb + 0.15, cos(a) * 0.22)], [0.025, 0.015], 5), "wood_dark")
    rnd = random.Random(11)
    crown(A, rnd, 0, 1.75, 0, 0.5, 0.45, 0.5, 6, ["#4f8a3c", "#5c9845", "#3f7a32"], 0.55, 0.75, 0.85)


@asset("planter_box", "props", wear=0.3, note="a brick planter box with coping rim, soil and flowering shrubs")
def planter_box(A):
    A.add_trim(box(0.98, 0.22, 0.28), "#e8d8cc", {"band": "gach_bat_trang", "sheet": "heritage"}, M(0, 0.11, 0), bev=0.01)
    A.add(box(1.02, 0.04, 0.30), "stone", M(0, 0.23, 0), bev=0.008)
    A.add(box(0.92, 0.02, 0.22), "#3a2a1c", M(0, 0.245, 0))
    rnd = random.Random(12)
    bush(A, rnd, (0, 0.33, 0), (0.46, 0.13, 0.15), 90, LEAF, 0.1)
    for i in range(14):  # small open flowers over the leaves
        bloom(A, rnd, (rnd.uniform(-0.42, 0.42), rnd.uniform(0.40, 0.47), rnd.uniform(-0.09, 0.09)), 0.07, rnd.choice(["#e74c3c", "#f1c40f", "#e84393", "#ffffff"]))


@asset("sign_frame_v", "props", wear=0.25, note="biển dọc: a vertical backlit signboard (paint A) in a dark steel box frame with mounting brackets; no text")
def sign_frame_v(A):
    A.add(box(0.7, 2.6, 0.16), "steel_dark", M(0, 1.3, 0), bev=0.02)
    for y in (0.04, 2.56):
        A.add(box(0.70, 0.04, 0.18), "alu", M(0, y, 0))
    A.add(box(0.62, 2.48, 0.18), "paint", M(0, 1.3, 0), tint=1, rough=0.16)
    for y in (0.6, 2.0):
        A.add(box(0.06, 0.06, 0.30), "galv", M(0, y, -0.20))
        A.add(box(0.12, 0.14, 0.025), "steel_dark", M(0, y, -0.34))


@asset("sign_frame_h", "props", wear=0.25, note="a horizontal shop fascia sign (paint A) in a framed box (paint B) with gooseneck lamps; no text")
def sign_frame_h(A):
    A.add(box(3.6, 0.9, 0.14), "paint_matte", M(0, 0.45, 0.07), tint=2, bev=0.02)
    A.add(box(3.4, 0.74, 0.16), "paint", M(0, 0.45, 0.08), tint=1, rough=0.16)
    for sx in (-1, 1):
        A.add(box(0.06, 0.90, 0.15), "alu", M(sx * 1.77, 0.45, 0.07))
    for x in (-1.1, 0.0, 1.1):
        A.add(sweep([(x, 0.88, 0.08), (x, 1.06, 0.24), (x, 0.98, 0.34)], 0.015, 5), "steel_dark")
        A.add(cone(0.07, 0.08, 8), "steel_dark", M(x, 0.96, 0.34))
        A.add(sphere(0.035, 6, 4), "glass_lamp", M(x, 0.92, 0.34))


@asset("water_tank_h", "props", wear=0.2, note="bồn inox: a horizontal stainless-steel water tank (modern inox trim) with stiffening ribs, manhole & galvanized cradle")
def water_tank_h(A):
    for x in (-0.5, 0.5):
        for z in (-0.35, 0.35):
            A.add(box(0.055, 0.62, 0.055), "galv", M(x, 0.31, z), bev=0.006)
        A.add(box(0.04, 0.05, 0.72), "galv", M(x, 0.25, 0))
    A.add(box(1.32, 0.05, 0.82), "galv", M(0, 0.62, 0), bev=0.008)
    A.add(box(0.04, 0.68, 0.04), "galv", M(0, 0.34, 0, 0, 0, 0.65))
    A.add_trim(lathe([(0, -0.8), (0.3, -0.78), (0.42, -0.7), (0.45, -0.6), (0.45, 0.6), (0.42, 0.7), (0.3, 0.78), (0, 0.8)], 14),
               "#ffffff", {"band": "inox", "sheet": "modern"}, M(0, 1.08, 0, 0, 0, pi / 2))
    for x in (-0.42, -0.14, 0.14, 0.42):
        A.add(cyl(0.465, 0.465, 0.045, 14), "chrome", M(x, 1.08, 0, 0, 0, pi / 2))
    A.add(cyl(0.11, 0.11, 0.09, 10), "alu", M(0, 1.56, 0))
    A.add(cyl(0.125, 0.125, 0.025, 10), "chrome", M(0, 1.615, 0))
    A.add(cyl(0.022, 0.022, 0.14, 6), "gold_leaf", M(0.62, 1.02, 0.36, pi / 2, 0, 0))


@asset("water_tank_v", "props", wear=0.2, note="bồn inox đứng: vertical ribbed stainless-steel water tank (modern inox trim) on a galvanized tripod/quad stand")
def water_tank_v(A):
    A.add(cyl(0.46, 0.48, 0.05, 14), "galv", M(0, 0.32, 0))
    for k in range(4):
        ang = k * pi / 2 + pi / 4
        A.add(box(0.05, 0.32, 0.05), "galv", M(sin(ang) * 0.38, 0.16, cos(ang) * 0.38, 0, ang, 0), bev=0.006)
    for k in range(2):
        A.add(box(0.76, 0.04, 0.04), "galv", M(0, 0.14, 0, 0, k * pi / 2, 0))
    A.add_trim(lathe([(0.42, 0.34), (0.45, 0.39), (0.45, 1.38), (0.42, 1.46), (0.20, 1.54), (0, 1.56)], 14),
               "#ffffff", {"band": "inox", "sheet": "modern"})
    for y in (0.58, 0.84, 1.12):
        A.add(cyl(0.46, 0.46, 0.035, 14), "chrome", M(0, y, 0))
    A.add(cyl(0.11, 0.11, 0.06, 10), "alu", M(0.14, 1.55, 0))
    A.add(cyl(0.02, 0.02, 0.18, 6), "steel", M(-0.14, 1.61, 0))


@asset("antenna_tv", "props", wear=0.15, note="a galvanized TV Yagi antenna on a clamped mast")
def antenna_tv(A):
    A.add(cyl(0.025, 0.032, 3.0, 8), "galv", M(0, 1.5, 0))
    for y in (0.15, 0.85):
        A.add(cyl(0.045, 0.045, 0.04, 8), "steel_dark", M(0, y, 0))
    A.add(box(0.035, 0.035, 1.4), "alu", M(0, 2.9, 0))
    A.add(box(0.05, 0.06, 0.08), "plastic_black", M(0, 2.9, -0.35))
    for k in range(6):
        w = 1.1 - k * 0.12
        A.add(cyl(0.008, 0.008, w, 5), "alu", M(0, 2.9, -0.6 + k * 0.24, 0, 0, pi / 2))


@asset("antenna_dish", "props", wear=0.15, note="a small parabolic satellite dish on a galvanized bracket with LNB horn")
def antenna_dish(A):
    A.add(box(0.14, 0.03, 0.14), "steel_dark", M(0, 0.015, 0))
    A.add(cyl(0.03, 0.035, 0.8, 8), "galv", M(0, 0.4, 0))
    A.add(box(0.09, 0.11, 0.09), "steel_dark", M(0, 0.84, 0.04))
    A.add(lathe([(0.02, 0), (0.25, 0.04), (0.38, 0.1), (0.36, 0.11), (0.0, 0.05)], 16), "sign_white", M(0, 0.95, 0.1, -1.1, 0, 0))
    A.add(sweep([(0, 0.86, 0.06), (0, 1.02, 0.28), (0, 1.16, 0.42)], 0.014, 5), "galv")
    A.add(cyl(0.032, 0.022, 0.09, 8), "plastic_black", M(0, 1.18, 0.44, -0.9, 0, 0))


# ======================================================== animals ======================================================
def legs4(A, xs, zs, h, r, col, hoof=None):
    for x in xs:
        for z in zs:
            A.add(capsule(r, h - 2 * r, 6, 4), col, M(x, h / 2, z))
            if hoof:
                A.add(cyl(r * 1.05, r * 1.1, 0.08, 6), hoof, M(x, 0.04, z))


if "_org_sculpt_bake" not in globals():
    import math as _wmath
    import random as _wrand
    import bmesh as _wbm
    import bpy as _wbpy
    from mathutils import Vector as _WV, Matrix as _WM
    _wsrc = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "vnkit_d_wild.py")).read()
    exec(compile(_wsrc[_wsrc.index("# --- ORGANIC SCULPT ENGINE START ---"):_wsrc.index("# --- ORGANIC SCULPT ENGINE END ---")],
                 "vnkit_d_wild.py:sculpt", "exec"), globals())


@asset("buffalo", "animals", note="con trâu: grey water buffalo with swept-back horns, ~2.6 m")
def buffalo(A):
    c, dark_c = "#4a4a50", "#3a3a40"
    bm = _org_bm()
    _org_ell(bm, 0, 1.04, 0.0, 0.45, 0.47, 0.76)
    _org_ell(bm, 0, 1.12, 0.62, 0.44, 0.50, 0.48)
    _org_ell(bm, 0, 1.06, -0.58, 0.42, 0.44, 0.44)
    _org_ell(bm, 0, 1.48, 0.56, 0.24, 0.22, 0.28, rx_a=-0.2)
    for x in (-0.30, 0.30):
        _org_ell(bm, x * 0.92, 0.92, 0.66, 0.16, 0.22, 0.20, rx_a=-0.15)
        _org_tube(bm, [(x, 0.88, 0.66), (x, 0.42, 0.65), (x, 0.18, 0.67), (x, 0.03, 0.68)], [0.15, 0.11, 0.088, 0.095], 8)
        _org_ell(bm, x * 0.95, 0.96, -0.68, 0.18, 0.24, 0.22, rx_a=0.22)
        _org_tube(bm, [(x, 0.92, -0.68), (x, 0.50, -0.52), (x, 0.24, -0.78), (x, 0.03, -0.72)], [0.16, 0.12, 0.092, 0.095], 8)
    _org_tube(bm, [(0, 1.24, 0.68), (0, 1.14, 1.00), (0, 1.04, 1.28)], [0.30, 0.24, 0.20], 10)
    _org_ell(bm, 0, 1.04, 1.38, 0.21, 0.21, 0.26, rx_a=0.35)
    _org_ell(bm, 0, 0.88, 1.62, 0.14, 0.12, 0.18, rx_a=0.35)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=2050, smooth_iters=4)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: "#5a5a60" if (z > 1.50 and y < 0.98) else (
        dark_c if y < 0.11 else ("#3f3f45" if ny < -0.35 else c)), rough=0.86)
    for sx in (1, -1):
        _org_part(A, sweep([(sx * 0.16, 1.16, 1.36), (sx * 0.52, 1.34, 1.16), (sx * 0.64, 1.38, 0.84), (sx * 0.44, 1.48, 0.64)],
                           [0.085, 0.075, 0.055, 0.018], 8), "#d8cfba", rough=0.58)
        _org_part(A, sphere(0.034, 6, 5), DARK, M(sx * 0.17, 1.08, 1.48), rough=0.18)
        _org_part(A, capsule(0.055, 0.12, 6, 3), dark_c, M(sx * 0.28, 1.12, 1.32, 0.2, 0, sx * 1.15, 0.6, 1.0, 1.3), rough=0.86)
        for z in (0.68, -0.72):
            _org_part(A, cyl(0.095, 0.105, 0.07, 8), "#2a2a2c", M(sx * 0.30, 0.035, z), rough=0.65)
    _org_part(A, sweep([(0, 1.24, -0.98), (0, 0.88, -1.10), (0, 0.54, -1.12)], [0.042, 0.030, 0.048], 6), dark_c, rough=0.86)


@asset("duck", "animals", note="con vịt, ~0.45 m")
def duck(A):
    bm = _org_bm()
    _org_ell(bm, 0, 0.21, 0.0, 0.145, 0.135, 0.215, rx_a=-0.12)
    _org_ell(bm, 0, 0.23, 0.11, 0.125, 0.12, 0.13)
    for sx in (1, -1):
        _org_ell(bm, sx * 0.11, 0.23, -0.02, 0.045, 0.09, 0.16, rx_a=-0.10, rz_a=sx * 0.15)
    _org_tube(bm, [(0, 0.27, 0.12), (0, 0.34, 0.14), (0, 0.40, 0.15)], [0.068, 0.055, 0.060], 8)
    _org_ell(bm, 0, 0.41, 0.16, 0.078, 0.075, 0.088)
    _org_tube(bm, [(0, 0.24, -0.17), (0, 0.29, -0.27)], [0.065, 0.022], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1580, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: "#e6e1d6" if ny < -0.25 or z < -0.20 else "#f4f1e8", rough=0.84)
    _org_part(A, loft([[(0.032 * cos(a), 0.395 + 0.018 * sin(a), 0.22) for a in [i * 2 * pi / 8 for i in range(8)]],
                       [(0.040 * cos(a), 0.382 + 0.012 * sin(a), 0.33) for a in [i * 2 * pi / 8 for i in range(8)]],
                       [(0.014 * cos(a), 0.382 + 0.008 * sin(a), 0.355) for a in [i * 2 * pi / 8 for i in range(8)]]]),
              "#e8902a", rough=0.45)
    for sx in (1, -1):
        _org_part(A, sphere(0.015, 6, 4), DARK, M(sx * 0.058, 0.425, 0.205), rough=0.18)
        _org_part(A, cyl(0.014, 0.012, 0.11, 5), "#e8902a", M(sx * 0.05, 0.06, 0.01), rough=0.65)
        _org_part(A, prism([(0, -0.02), (0.045, 0.06), (-0.045, 0.06)], 0.015, 0.0), "#e8902a", M(sx * 0.05, 0.0, 0.01), rough=0.65)


@asset("egret", "animals", note="con cò: white egret with long legs, ~0.9 m")
def egret(A):
    bm = _org_bm()
    _org_ell(bm, 0, 0.62, 0.0, 0.125, 0.13, 0.24, rx_a=-0.28)
    for sx in (1, -1):
        _org_ell(bm, sx * 0.095, 0.63, -0.02, 0.042, 0.09, 0.19, rx_a=-0.24)
    _org_tube(bm, [(0, 0.68, 0.14), (0, 0.78, 0.10), (0, 0.90, 0.15), (0, 0.99, 0.21)], [0.058, 0.044, 0.038, 0.042], 8)
    _org_ell(bm, 0, 1.00, 0.22, 0.052, 0.048, 0.068)
    _org_tube(bm, [(0, 0.56, -0.18), (0, 0.50, -0.32)], [0.060, 0.018], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1560, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: "#f0eee6" if ny < -0.3 else "#fbfaf6", rough=0.84)
    _org_part(A, cone(0.024, 0.16, 6), "#e8c33a", M(0, 0.995, 0.34, pi / 2, 0, 0), rough=0.45)
    for sx in (1, -1):
        _org_part(A, cyl(0.013, 0.012, 0.54, 5), "#2a2622", M(sx * 0.05, 0.27, 0.0), rough=0.65)
        _org_part(A, prism([(0, -0.04), (0.04, 0.07), (-0.04, 0.07)], 0.014, 0.0), "#2a2622", M(sx * 0.05, 0.0, 0.01), rough=0.65)
        _org_part(A, sphere(0.013, 5, 4), DARK, M(sx * 0.036, 1.01, 0.255), rough=0.18)


@asset("dog", "animals", note="chó ta: tan village dog with a curled tail, ~0.7 m")
def dog(A):
    c = "#c08a52"
    bm = _org_bm()
    _org_ell(bm, 0, 0.39, 0.08, 0.11, 0.13, 0.17, rx_a=0.1)
    _org_ell(bm, 0, 0.38, -0.12, 0.095, 0.11, 0.14)
    for x in (-0.075, 0.075):
        _org_tube(bm, [(x, 0.34, 0.17), (x, 0.16, 0.17), (x, 0.02, 0.18)], [0.042, 0.032, 0.035], 7)
        _org_ell(bm, x * 0.95, 0.35, -0.17, 0.055, 0.09, 0.075, rx_a=0.2)
        _org_tube(bm, [(x, 0.34, -0.17), (x, 0.18, -0.21), (x, 0.02, -0.19)], [0.045, 0.032, 0.035], 7)
    _org_tube(bm, [(0, 0.42, 0.18), (0, 0.51, 0.28)], [0.085, 0.072], 8)
    _org_ell(bm, 0, 0.53, 0.31, 0.095, 0.095, 0.105)
    _org_ell(bm, 0, 0.50, 0.41, 0.052, 0.045, 0.075)
    _org_tube(bm, [(0, 0.45, -0.23), (0, 0.59, -0.28), (0, 0.65, -0.19), (0, 0.60, -0.12)], [0.035, 0.030, 0.024, 0.018], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1800, smooth_iters=4)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: "#a8743e" if z > 0.36 else ("#d8aa72" if ny < -0.35 else c), rough=0.86)
    _org_part(A, sphere(0.022, 6, 5), DARK, M(0, 0.51, 0.48), rough=0.20)
    for sx in (1, -1):
        _org_part(A, cone(0.038, 0.085, 5), "#a8743e", M(sx * 0.055, 0.64, 0.28, -0.15, 0, -sx * 0.25), rough=0.86)
        _org_part(A, sphere(0.015, 5, 4), DARK, M(sx * 0.044, 0.555, 0.388), rough=0.18)


@asset("chicken", "animals", note="con gà: a rooster, ~0.5 m")
def chicken(A):
    bm = _org_bm()
    _org_ell(bm, 0, 0.30, 0.0, 0.125, 0.135, 0.17, rx_a=-0.22)
    for sx in (1, -1):
        _org_ell(bm, sx * 0.10, 0.30, -0.02, 0.04, 0.09, 0.14, rx_a=-0.2)
    _org_tube(bm, [(0, 0.34, 0.09), (0, 0.42, 0.12), (0, 0.48, 0.13)], [0.075, 0.055, 0.058], 8)
    _org_ell(bm, 0, 0.49, 0.14, 0.068, 0.068, 0.075)
    _org_tube(bm, [(0, 0.32, -0.14), (0, 0.39, -0.22)], [0.065, 0.025], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1650, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: "#c86a2a" if y > 0.40 else ("#9e4420" if ny < -0.3 else "#b8562a"), rough=0.84)
    _org_part(A, cone(0.024, 0.068, 5), "#e8c33a", M(0, 0.475, 0.225, pi / 2, 0, 0), rough=0.45)
    _org_part(A, box(0.022, 0.065, 0.095), "#d0312d", M(0, 0.565, 0.135), bev=0.008, rough=0.60)
    _org_part(A, sphere(0.024, 6, 4), "#d0312d", M(0, 0.42, 0.19), rough=0.60)
    for i in range(4):
        _org_part(A, sweep([(0, 0.34, -0.12), (0, 0.50 + i * 0.03, -0.22 - i * 0.02), (0, 0.42, -0.30 - i * 0.02)],
                           [0.028, 0.024, 0.010], 5), "#1f3a2a" if i % 2 else "#2a2622", rough=0.72)
    for sx in (1, -1):
        _org_part(A, cyl(0.012, 0.011, 0.18, 5), "#e8c33a", M(sx * 0.05, 0.09, 0.0), rough=0.65)
        _org_part(A, prism([(0, -0.02), (0.032, 0.05), (-0.032, 0.05)], 0.012, 0.0), "#e8c33a", M(sx * 0.05, 0.0, 0.01), rough=0.65)
        _org_part(A, sphere(0.012, 5, 4), DARK, M(sx * 0.042, 0.50, 0.182), rough=0.18)


# ======================================================== nhà ống modules ==============================================
NW, NH, GH = 4.0, 3.3, 3.6  # module width, floor height, ground floor height
TGLASS = "#162a3a"  # dark enough for the night-window rule (world.js holed "kit": luminance <= 0.16, blue > red + 0.04)


def wall(A, h, holes, depth=0.28, trim_band="plaster", col=W, tint=1):
    """The facade wall (paint A) from y=0 to h, front face at z=0, depth back to -depth, with rectangular openings
    [(x, y, w, hh)…] cut cleanly around them (pure convex boxes, zero overlapping faces)."""
    xs = sorted({-NW / 2, NW / 2, *[x - w / 2 for x, y, w, hh in holes], *[x + w / 2 for x, y, w, hh in holes]})
    for a, b in zip(xs, xs[1:]):
        if b - a < 0.005:
            continue
        mid = (a + b) / 2
        cut = [o for o in holes if o[0] - o[2] / 2 + 1e-4 < mid < o[0] + o[2] / 2 - 1e-4]
        ys = [0.0]
        for x, y, w, hh in sorted(cut, key=lambda o: o[1]):
            ys += [max(0.0, y), min(h, y + hh)]
        ys.append(h)
        for y0, y1 in zip(ys[::2], ys[1::2]):
            if y1 - y0 > 0.01:
                A.add_trim(box(b - a, y1 - y0, depth), col, trim_band, M(mid, (y0 + y1) / 2, -depth / 2), tint=tint)


def recessed_reveal(A, x, y, w, h, depth=0.24, jamb_col="#e8e2d4", sill_col="#dfd7c6", sill_h=0.07, sill_proj=0.08,
                    lintel_h=0.09, tint=0, trim_band="stone_cornice"):
    """True 3D jambs, soffit, projecting sill and lintel around a recessed opening at z=0..-depth."""
    jt = 0.045
    for sx in (-1, 1):  # left/right jamb reveals
        A.add_trim(box(jt, h, depth), jamb_col, "plaster", M(x + sx * (w / 2 - jt / 2), y + h / 2, -depth / 2), tint=tint)
    A.add_trim(box(w, jt, depth), jamb_col, "plaster", M(x, y + h - jt / 2, -depth / 2), tint=tint)  # soffit
    if sill_h > 0:
        A.add_trim(box(w + 0.14, sill_h, depth + sill_proj), sill_col, trim_band,
                   M(x, y - sill_h / 2 + 0.01, -depth / 2 + sill_proj / 2), tint=tint)
    if lintel_h > 0:
        A.add_trim(box(w + 0.16, lintel_h, 0.12), sill_col, trim_band,
                   M(x, y + h + lintel_h / 2, 0.04), tint=tint)


def window(A, x, y, w, h, shutters=True, recess=0.22, grille=False, tint=0):
    """Recessed architectural window with real jambs/soffit/sill, two-tone night-lit glazing, mullions & louvered shutters."""
    recessed_reveal(A, x, y, w, h, depth=recess + 0.04, tint=tint)
    gz = -recess
    # Upper daylight reflection glass + lower night-lit dark glass (satisfies holed 'kit' night glow rule)
    A.add_trim(box(w - 0.08, h * 0.52, 0.04), "#5b7a91", "glass_pane", M(x, y + h * 0.72, gz))
    A.add_trim(box(w - 0.08, h * 0.44, 0.04), TGLASS, "glass_pane", M(x, y + h * 0.24, gz))
    # Timber/aluminium casement frame + center mullion + transom
    fcol = "wood" if shutters else "alu"
    for sx in (-1, 1):
        A.add(box(0.045, h - 0.06, 0.06), fcol, M(x + sx * (w / 2 - 0.045), y + h / 2, gz + 0.02))
    A.add(box(w - 0.06, 0.045, 0.06), fcol, M(x, y + h * 0.65, gz + 0.025))
    A.add(box(0.04, h - 0.06, 0.06), fcol, M(x, y + h / 2, gz + 0.025))
    if shutters:
        lw = w * 0.48
        for sx in (-1, 1):
            px = x + sx * (w / 2 + lw / 2 + 0.03)
            # Shutter frame + trim-textured louvered panel
            A.add_trim(box(lw, h - 0.04, 0.04), "#3a7550", "shutter", M(px, y + h / 2, 0.035), bev=0.008)
            for k in range(3):
                A.add(box(0.025, 0.05, 0.05), "steel_dark", M(x + sx * (w / 2 + 0.02), y + 0.25 + k * (h - 0.5) / 2, 0.02))
    if grille:
        A.add_trim(box(w - 0.04, h - 0.04, 0.02), "#ffffff", "grille", M(x, y + h / 2, -0.05))


def arch_spandrel_quads(x, y, w, h, z0, z1, seg=16, pad_x=0.04, pad_top=0.20):
    """Convex quad decomposition of a rectangular spandrel around a semicircular arch (zero concave n-gons)."""
    r = w / 2
    ys = max(0.01, h - r)
    hx = w / 2 + pad_x
    top = y + h + pad_top
    V, F = [], []
    # Front (z1) and back (z0) rings of outer boundary points matching seg+1 arc points
    arc = [(x - r * cos(pi * k / seg), y + ys + r * sin(pi * k / seg)) for k in range(seg + 1)]
    outer = []
    for k in range(seg + 1):
        u = k / seg
        if u <= 0.25:
            t = u / 0.25
            outer.append((x - hx, y + ys + (top - (y + ys)) * t))
        elif u >= 0.75:
            t = (1.0 - u) / 0.25
            outer.append((x + hx, y + ys + (top - (y + ys)) * t))
        else:
            t = (u - 0.25) / 0.5
            outer.append((x - hx + 2 * hx * t, top))
    n = seg + 1
    for px, py in arc:
        V.append((px, py, z1))
    for px, py in outer:
        V.append((px, py, z1))
    for px, py in arc:
        V.append((px, py, z0))
    for px, py in outer:
        V.append((px, py, z0))
    for k in range(n - 1):
        a0, a1, o0, o1 = k, k + 1, n + k, n + k + 1
        ba0, ba1, bo0, bo1 = 2 * n + k, 2 * n + k + 1, 3 * n + k, 3 * n + k + 1
        F.append((a0, a1, o1, o0))      # front face
        F.append((bo0, bo1, ba1, ba0))  # back face
        F.append((a0, ba0, ba1, a1))    # curved intrados soffit!
        F.append((o0, o1, bo1, bo0))    # outer perimeter
    F.append((0, n, 3 * n, 2 * n))      # left spring cap
    F.append((n - 1, 2 * n - 1, 4 * n - 1, 3 * n - 1))  # right spring cap
    return V, F


@asset("no_shop", "nhaong", ground=True, note="ground floor shop front 4 × 3.6 m: paint A = facade, paint B = awning and sign")
def no_shop(A):
    # Piers + lintel wall around 3.2 × 2.85 m shopfront bay
    wall(A, GH, [(0, 0, 3.2, 2.85)], depth=0.30)
    # Stone plinths at pier bases
    for sx in (-1, 1):
        A.add_trim(box(0.44, 0.45, 0.34), "#c8c2b4", "stone_plinth", M(sx * 1.80, 0.225, -0.14), tint=1)
        A.add_trim(box(0.42, 2.85, 0.08), "#ebe5d8", "plaster", M(sx * 1.80, 1.425, 0.02), tint=1)
    # Deep recessed shop interior (tiled floor, plastered back & side walls, shelving, counter, goods)
    A.add_trim(box(3.2, 0.06, 1.25), "#c9bea8", "stone_plinth", M(0, 0.03, -0.62))
    A.add_trim(box(3.2, 2.85, 0.08), "#463f38", "plaster", M(0, 1.425, -1.25))
    for sx in (-1, 1):
        A.add_trim(box(0.06, 2.85, 1.15), "#6e655a", "plaster", M(sx * 1.57, 1.425, -0.68))
    A.add_trim(box(3.2, 0.06, 1.15), "#b8b0a0", "plaster", M(0, 2.82, -0.68))  # ceiling soffit
    # Shop goods & counter inside recess
    for x, h, c in ((-1.15, 1.55, "#e2bd56"), (-0.70, 1.25, "#c94638"), (0.95, 1.75, "#6aa85c"), (1.30, 1.10, "#2c7ab5")):
        A.add(box(0.36, h, 0.38), c, M(x, h / 2 + 0.05, -0.98), bev=0.02)
    A.add(box(1.45, 0.78, 0.56), "wood", M(0.15, 0.42, -0.36), bev=0.02)
    A.add(box(1.50, 0.05, 0.62), "stone", M(0.15, 0.82, -0.36))
    # Partially rolled steel rolling shutter (cửa cuốn) + top housing drum & side guide channels
    A.add_trim(box(3.24, 0.28, 0.28), "#a8adb2", "shutter_roll", M(0, 2.74, -0.06))
    A.add_trim(box(3.20, 0.48, 0.04), "#c2c7cc", "shutter_roll", M(0, 2.40, -0.05))
    for sx in (-1, 1):
        A.add(box(0.05, 2.75, 0.06), "steel_dark", M(sx * 1.57, 1.38, -0.05))
    # Corrugated awning (paint B = tint 2) with steel frame arms & front valance
    A.add_trim(box(3.92, 0.05, 1.32), W, "ton", M(0, 2.96, 0.62, 0.24, 0, 0), tint=2)
    A.add_trim(box(3.92, 0.22, 0.03), W, "ton", M(0, 2.71, 1.26), tint=2)
    for sx in (-1.75, 0.0, 1.75):
        A.add(box(0.04, 0.04, 1.28), "steel_dark", M(sx, 2.88, 0.60, 0.24, 0, 0))
    # Shop fascia signboard (paint B = tint 2) in steel surround
    A.add(box(3.86, 0.60, 0.10), "steel_dark", M(0, 3.28, 0.04))
    A.add(box(3.74, 0.50, 0.12), W, M(0, 3.28, 0.06), tint=2, bev=0.015)


@asset("no_floor", "nhaong", ground=False, note="upper floor 4 × 3.3 m with two shuttered windows; paint A = facade")
def no_floor(A):
    wall(A, NH, [(-0.95, 0.88, 0.92, 1.64), (0.95, 0.88, 0.92, 1.64)], depth=0.28)
    for x in (-0.95, 0.95):
        window(A, x, 0.88, 0.92, 1.64, shutters=True, recess=0.22)
    # Moulded floor cornice & subtle pilaster strips
    A.add_trim(box(NW, 0.14, 0.14), "#f0eadc", "stone_cornice", M(0, NH - 0.07, 0.04), tint=1)
    A.add_trim(box(NW, 0.08, 0.08), "#e6dfd0", "stone_cornice", M(0, 0.04, 0.02), tint=1)
    for sx in (-1, 1):
        A.add_trim(box(0.18, NH, 0.06), "#f2ede0", "plaster", M(sx * (NW / 2 - 0.09), NH / 2, 0.01), tint=1)


@asset("no_floor_balcony", "nhaong", ground=False, note="upper floor with a balcony, railing, plants and laundry; paint A = facade")
def no_floor_balcony(A):
    wall(A, NH, [(-0.45, 0.12, 1.55, 2.38)], depth=0.28)
    recessed_reveal(A, -0.45, 0.12, 1.55, 2.38, depth=0.26, sill_h=0.0, lintel_h=0.10)
    # Recessed double French door + transom
    A.add_trim(box(1.48, 0.65, 0.04), "#5b7a91", "glass_pane", M(-0.45, 2.15, -0.22))
    A.add_trim(box(1.48, 1.65, 0.04), TGLASS, "glass_pane", M(-0.45, 0.98, -0.22))
    for sx in (-1, 1):
        A.add(box(0.05, 2.34, 0.06), "wood", M(-0.45 + sx * 0.72, 1.30, -0.20))
    A.add(box(0.05, 2.34, 0.06), "wood", M(-0.45, 1.30, -0.19))
    A.add(box(1.48, 0.05, 0.06), "wood", M(-0.45, 1.82, -0.19))
    # Small side window next to balcony door
    # Cantilevered tiled balcony slab with moulded edge
    A.add_trim(box(NW, 0.14, 1.12), "#d6cfc0", "stone_plinth", M(0, 0.07, 0.56))
    A.add_trim(box(NW + 0.04, 0.06, 1.16), "#e8e2d4", "stone_cornice", M(0, 0.15, 0.56), tint=1)
    # Wrought-iron balcony railing (cutout grille panel + solid handrail + corner posts)
    A.add_trim(box(NW - 0.10, 0.90, 0.03), "#ffffff", "grille", M(0, 0.62, 1.08))
    for sx in (-1, 1):
        A.add_trim(box(0.03, 0.90, 1.06), "#ffffff", "grille", M(sx * (NW / 2 - 0.04), 0.62, 0.55))
        A.add(box(0.05, 0.98, 0.05), "steel_dark", M(sx * (NW / 2 - 0.04), 0.64, 1.08))
    A.add(box(NW, 0.05, 0.07), "steel_dark", M(0, 1.08, 1.08))
    # Terracotta flower pots & plants + laundry rail
    rnd = random.Random(21)
    for x in (-1.52, 1.38):
        A.add(lathe([(0.11, 0), (0.15, 0.23), (0, 0.22)], 10), "terracotta", M(x, 0.16, 0.56))
        crown(A, rnd, x, 0.58, 0.56, 0.22, 0.26, 0.22, 4, LEAF, 0.55, 0.8, 0.9)
    A.add(cyl(0.014, 0.014, 2.4, 6), "alu", M(0.1, 2.25, 0.84, 0, 0, pi / 2))
    for i, c in enumerate(["#e74c3c", "#2e86c1", "#f4f1e8"]):
        A.add(box(0.38, 0.54, 0.025), c, M(-0.5 + i * 0.58, 1.95, 0.84))
    A.add_trim(box(NW, 0.12, 0.12), "#f0eadc", "stone_cornice", M(0, NH - 0.06, 0.04), tint=1)


@asset("no_floor_cage", "nhaong", ground=False, note="upper floor with an iron window cage (chuồng cọp) and plants; paint A = facade")
def no_floor_cage(A):
    wall(A, NH, [(0, 0.78, 2.40, 1.84)], depth=0.28)
    window(A, 0, 0.78, 2.40, 1.84, shutters=False, recess=0.22)
    x0, x1, y0, y1, d = -1.42, 1.42, 0.60, 2.82, 0.70
    # Chuồng cọp welded steel cage: cutout grille panels + structural angle posts & floor tray + mini tôn roof
    A.add_trim(box(x1 - x0, y1 - y0, 0.025), "#ffffff", "grille", M(0, (y0 + y1) / 2, d))
    for sx in (x0, x1):
        A.add_trim(box(0.025, y1 - y0, d), "#ffffff", "grille", M(sx, (y0 + y1) / 2, d / 2))
        A.add(box(0.04, y1 - y0, 0.04), "steel_dark", M(sx, (y0 + y1) / 2, d))
    for y in (y0, y1):
        A.add(box(x1 - x0 + 0.04, 0.045, 0.045), "steel_dark", M(0, y, d))
    A.add(box(x1 - x0, 0.05, d), "steel_dark", M(0, y0, d / 2))
    A.add_trim(box(x1 - x0 + 0.14, 0.04, d + 0.14), "#9ea6ac", "ton", M(0, y1 + 0.04, d / 2, 0.12, 0, 0))
    rnd = random.Random(23)
    for px in (-0.75, 0.75):
        A.add(box(0.52, 0.16, 0.20), "terracotta", M(px, y0 + 0.10, 0.30))
    crown(A, rnd, -0.75, 0.86, 0.30, 0.28, 0.20, 0.18, 4, LEAF, 0.6, 0.85, 0.9)
    crown(A, rnd, 0.75, 0.86, 0.30, 0.26, 0.20, 0.18, 3, LEAF, 0.6, 0.85, 0.9)
    A.add_trim(box(NW, 0.12, 0.12), "#f0eadc", "stone_cornice", M(0, NH - 0.06, 0.04), tint=1)


def parapet(A, h=0.9):
    for x, z, w, l in ((0, NW / 2 - 0.08, NW, 0.16), (0, -NW / 2 + 0.08, NW, 0.16),
                       (NW / 2 - 0.08, 0, 0.16, NW - 0.32), (-NW / 2 + 0.08, 0, 0.16, NW - 0.32)):
        A.add_trim(box(w, h, l), W, "plaster", M(x, h / 2, z), tint=1)
        A.add_trim(box(w + 0.04, 0.07, l + 0.04), "#ece6d8", "stone_cornice", M(x, h + 0.035, z), tint=1)
    A.add_trim(box(NW - 0.32, 0.06, NW - 0.32), "#b4ae9e", "stone_plinth", M(0, 0.03, 0))


@asset("no_roof_flat", "nhaong", ground=False, note="flat roof 4 × 4 m (scale to the footprint): parapet and a stair hut; paint A = walls")
def no_roof_flat(A):
    parapet(A)
    # Staircase bulkhead (tum) with recessed doorway & cantilevered roof slab
    A.add_trim(box(1.65, 2.38, 1.85), W, "plaster", M(0.85, 1.19, -0.98), tint=1, bev=0.03)
    A.add_trim(box(1.98, 0.12, 2.18), "#dbd5c8", "stone_cornice", M(0.85, 2.44, -0.98), tint=1)
    A.add(box(0.86, 1.94, 0.08), "steel_dark", M(0.85, 0.98, -0.05))
    A.add_trim(box(0.76, 1.86, 0.04), "#4e6e58", "shutter", M(0.85, 0.96, -0.03))


@asset("no_roof_ton", "nhaong", ground=False, note="corrugated tôn shed on the roof (4 × 4 m); paint A = posts, paint B = sheets")
def no_roof_ton(A):
    parapet(A, 0.6)
    for x in (-1.8, 1.8):
        for z, h in ((1.8, 2.2), (-1.8, 2.8)):
            A.add(box(0.09, h, 0.09), "steel_dark", M(x, h / 2, z))
    for z, y in ((-1.8, 2.75), (0.0, 2.45), (1.8, 2.15)):
        A.add(box(3.8, 0.06, 0.06), "steel_dark", M(0, y, z))
    zig = [(-2.2 + i * 0.2, 0.055 if i % 2 else 0.0) for i in range(23)]
    sec = [(x, y) for x, y in zig] + [(x, y - 0.04) for x, y in reversed(zig)]
    slope = atan2(0.6, 4.2)
    A.add_trim(loft([[(x, y, z) for x, y in sec] for z in (-2.18, 2.18)]), W, "ton", M(0, 2.52, 0, -slope, 0, 0), tint=2)


@asset("no_roof_ngoi", "nhaong", ground=False, note="clay-tile gable roof, ridge along x (4 × 4 m); paint A = gable walls")
def no_roof_ngoi(A):
    A.add_trim(gable(NW, NW, 1.6), W, "plaster", M(0, 0, 0, 0, pi / 2, 0, 1, 1, 0.98), tint=1)
    # Recessed louvered attic vents on gable ends
    for sx in (-1, 1):
        A.add(box(0.06, 0.45, 0.45), "wood_dark", M(sx * (NW / 2 - 0.03), 0.72, 0))
        A.add_trim(box(0.04, 0.36, 0.36), "#6a4c32", "shutter", M(sx * (NW / 2 - 0.01), 0.72, 0))
    s = hypot(NW / 2 + 0.3, 1.6)
    ang = atan2(1.6, NW / 2 + 0.3)
    for sz in (1, -1):
        A.add_trim(box(NW + 0.46, 0.08, s + 0.06), "#ffffff", "ngoi",
                   M(0, 0.88, sz * (NW / 2 + 0.3) * 0.5, sz * ang, 0, 0))
        A.add(box(NW + 0.48, 0.11, 0.06), "wood_dark", M(0, 0.02, sz * (NW / 2 + 0.3)))  # fascia
    A.add_trim(cyl(0.11, 0.11, NW + 0.52, 10), "#ffffff", "ngoi", M(0, 1.66, 0, 0, 0, pi / 2))


@asset("no_roof_terrace", "nhaong", ground=False, note="roof terrace 4 × 4 m: parapet, pergola and potted plants; paint A = walls")
def no_roof_terrace(A):
    parapet(A)
    for x in (-1.7, 1.7):
        for z in (-1.7, 0.6):
            A.add(box(0.11, 2.32, 0.11), "wood", M(x, 1.16, z))
    for k in range(7):
        A.add(box(3.76, 0.09, 0.065), "wood", M(0, 2.34, -1.7 + k * 0.38))
    rnd = random.Random(31)
    crown(A, rnd, 0, 2.52, -0.6, 1.4, 0.22, 1.0, 6, LEAF, 0.4, 0.6, 0.4)
    for x, z in ((-1.4, 1.4), (1.4, 1.4), (1.4, -1.5)):
        A.add(lathe([(0.15, 0), (0.22, 0.4), (0, 0.38)], 10), "terracotta", M(x, 0.06, z))
        crown(A, rnd, x, 0.76, z, 0.3, 0.3, 0.3, 3, LEAF, 0.6, 0.85, 0.9)


# ======================================================== helpers ======================================================
def arch_hole(A, x, y, w, h, z, depth=0.3, col="#2f2a26", ry=0.0, at=(0.0, 0.0), seg=16):
    """Recessed arched opening (box + smooth half-cylinder seg >= 16) set into a wall face."""
    m = M(at[0], 0, at[1], 0, ry, 0)
    A.add(box(w, h - w / 2, depth), col, m @ M(x, y + (h - w / 2) / 2, z))
    A.add(cyl(w / 2, w / 2, depth, max(16, seg)), col, m @ M(x, y + h - w / 2, z, pi / 2, 0, 0))


# ======================================================== mid-rise, towers, colonial (G1.7) ==========================
MGH, MFH, TFH = 4.2, 3.3, 3.6  # block ground floor, block floor, tower floor
SILVER = "#c9d1d6"
SKYGL = "#5d7b93"  # the sky in the upper panes (the dark lower panes light up at night)


def ac_unit(A, x, y, z):
    """An air-conditioner condenser on steel brackets (housing, recessed fan grille, piping)."""
    A.add(box(0.82, 0.56, 0.32), "#d9dcde", M(x, y, z), bev=0.02)
    A.add(cyl(0.21, 0.21, 0.04, 14), "steel_dark", M(x - 0.13, y, z + 0.155, pi / 2, 0, 0))
    A.add(box(0.18, 0.38, 0.03), "alu", M(x + 0.24, y, z + 0.155))
    for sx in (-0.28, 0.28):
        A.add(box(0.04, 0.04, 0.38), "steel_dark", M(x + sx, y - 0.30, z - 0.02))
        A.add(box(0.04, 0.26, 0.04), "steel_dark", M(x + sx, y - 0.18, z - 0.18))


def pane(A, x, y, w, h, z=-0.20):
    """Two-tone glazing: sky reflection above, night-lit dark room below."""
    A.add_trim(box(w, h * 0.54, 0.04), SKYGL, "glass_pane", M(x, y + h * 0.73, z))
    A.add_trim(box(w, h * 0.46, 0.04), TGLASS, "glass_pane", M(x, y + h * 0.23, z))


def bay_frame(A, h=MFH):
    """The block's bay rhythm: a pilaster on the left edge and a projecting floor ledge."""
    A.add_trim(box(0.30, h, 0.32), "#e6e4dc", "plaster", M(-1.85, h / 2, 0.06), tint=1)
    A.add_trim(box(4.0, 0.18, 0.36), "#eceae2", "stone_cornice", M(0, 0.09, 0.08), tint=1)


def mwin(A, x, y, w, h, recess=0.20):
    """A recessed aluminium window with jambs/soffit/sill, two-tone glass & silver mullions."""
    recessed_reveal(A, x, y, w, h, depth=recess + 0.04, tint=0)
    pane(A, x, y, w - 0.06, h - 0.06, -recess)
    for mx in (-w * 0.17, w * 0.17):
        A.add(box(0.045, h - 0.04, 0.055), "alu", M(x + mx, y + h / 2, -recess + 0.02))
    A.add(box(w - 0.04, 0.045, 0.055), "alu", M(x, y + h * 0.62, -recess + 0.02))


@asset("mr_shop", "midrise", ground=True, note="block ground floor 4 × 4.2 m: glass shop front, roll shutter box, a blank sign panel; paint A = facade, paint B = sign")
def mr_shop(A):
    wall(A, MGH, [(0, 0, 3.4, 3.0)], depth=0.30)
    for sx in (-1, 1):
        A.add_trim(box(0.32, 0.65, 0.34), "#b8b4aa", "stone_plinth", M(sx * 1.84, 0.325, -0.14), tint=1)
    recessed_reveal(A, 0, 0, 3.4, 3.0, depth=0.28, sill_h=0.0, lintel_h=0.08)
    # Recessed interior floor/wall + glass storefront + mullions + double entrance doors
    A.add_trim(box(3.4, 0.06, 1.15), "#c5beb0", "stone_plinth", M(0, 0.03, -0.58))
    A.add_trim(box(3.4, 3.0, 0.08), "#3e3a36", "plaster", M(0, 1.5, -1.14))
    A.add_trim(box(3.36, 3.0, 0.04), TGLASS, "glass_pane", M(0, 1.5, -0.24))
    for x in (-0.85, 0.0, 0.85):
        A.add(box(0.055, 3.0, 0.07), "alu", M(x, 1.5, -0.21))
    A.add(box(3.36, 0.06, 0.07), "alu", M(0, 2.28, -0.21))
    # Rolling shutter box & steel fascia trim + signboard (paint B)
    A.add_trim(box(3.52, 0.30, 0.28), "#a6acb0", "shutter_roll", M(0, 3.14, -0.02))
    A.add(box(3.96, 0.06, 0.14), "steel_dark", M(0, 3.30, 0.07))
    A.add(box(3.92, 0.86, 0.10), W, M(0, 3.74, 0.06), tint=2, bev=0.02)
    for i, (x, h, c) in enumerate([(-1.2, 1.4, "#e8c35a"), (1.1, 1.1, "#d8483a")]):
        A.add(box(0.48, h, 0.48), c, M(x, h / 2 + 0.04, -0.82))


@asset("mr_floor_ac", "midrise", ground=False, note="block floor 4 × 3.3 m: a wide window and an AC unit under it; paint A = facade")
def mr_floor_ac(A):
    wall(A, MFH, [(-0.3, 0.95, 2.6, 1.6)], depth=0.28)
    mwin(A, -0.3, 0.95, 2.6, 1.6, recess=0.22)
    bay_frame(A)
    ac_unit(A, 1.32, 0.56, 0.20)


@asset("mr_floor_balc", "midrise", ground=False, note="block floor 4 × 3.3 m: balcony with a solid parapet, glass door, AC unit and plants; paint A = facade")
def mr_floor_balc(A):
    wall(A, MFH, [(-0.5, 0.14, 1.9, 2.38)], depth=0.28)
    recessed_reveal(A, -0.5, 0.14, 1.9, 2.38, depth=0.24, sill_h=0.0, lintel_h=0.08)
    pane(A, -0.5, 0.14, 1.84, 2.34, -0.22)
    A.add(box(0.05, 2.34, 0.06), "alu", M(-0.5, 1.31, -0.20))
    # Balcony slab + plaster parapet + metal top rail + AC unit + planter
    A.add_trim(box(4.0, 0.16, 1.02), "#d8d2c4", "stone_plinth", M(0, 0.08, 0.51))
    A.add_trim(box(4.0, 0.76, 0.12), W, "plaster", M(0, 0.54, 0.96), tint=1)
    for sx in (1, -1):
        A.add_trim(box(0.12, 0.76, 0.92), W, "plaster", M(sx * 1.94, 0.54, 0.50), tint=1)
    A.add(box(4.0, 0.05, 0.07), "steel_dark", M(0, 1.06, 0.96))
    ac_unit(A, 1.2, 0.48, 0.45)
    rnd = random.Random(41)
    A.add(lathe([(0.13, 0), (0.18, 0.28), (0, 0.27)], 10), "terracotta", M(-1.55, 0.16, 0.55))
    crown(A, rnd, -1.55, 0.95, 0.55, 0.35, 0.45, 0.35, 2, LEAF, 0.7, 0.9, 0.9)


@asset("mr_floor_sign", "midrise", ground=False, note="block floor 4 × 3.3 m: a blank sign board on the facade and a vertical blade sign; paint A = facade, paint B = signs")
def mr_floor_sign(A):
    wall(A, MFH, [(-0.6, 2.2, 2.2, 0.8)], depth=0.28)
    mwin(A, -0.6, 2.2, 2.2, 0.8, recess=0.20)
    bay_frame(A)
    A.add(box(3.8, 1.6, 0.06), "steel_dark", M(-0.05, 1.15, 0.03))
    A.add(box(3.7, 1.5, 0.12), W, M(-0.05, 1.15, 0.10), tint=2, bev=0.02)
    A.add(box(0.16, 2.7, 0.06), "steel_dark", M(1.86, 1.6, 0.08))
    A.add(box(0.12, 2.6, 0.9), W, M(1.86, 1.6, 0.55), tint=2, bev=0.02)


@asset("mr_cap", "midrise", ground=False, note="block cornice cap 4 m: a projecting slab and band over the top floor; paint A = facade")
def mr_cap(A):
    A.add_trim(box(4.0, 0.22, 0.46), W, "stone_cornice", M(0, 0.11, 0.10), tint=1)
    A.add_trim(box(4.0, 0.70, 0.22), "#eceae2", "plaster", M(0, 0.57, 0.0), tint=1)
    A.add_trim(box(4.0, 0.08, 0.28), "#f0ede4", "stone_cornice", M(0, 0.94, 0.02), tint=1)


@asset("tw_lobby", "midrise", ground=True, note="glass tower lobby 4 × 6 m: tall glazing, stone piers and a canopy; paint A = piers and canopy")
def tw_lobby(A):
    # Recessed curtain-wall glazing + deep clad stone piers + cantilevered canopy
    A.add_trim(box(3.64, 5.4, 0.14), TGLASS, "glass", M(0, 2.7, -0.26))
    for x in (-1.0, 0.0, 1.0):
        A.add(box(0.07, 5.4, 0.12), "alu", M(x, 2.7, -0.18))
    for y in (2.3, 3.9):
        A.add(box(3.64, 0.08, 0.12), "alu", M(0, y, -0.18))
    A.add_trim(box(0.38, 6.0, 0.44), W, "stone_plinth", M(-1.81, 3.0, -0.02), tint=1)
    A.add_trim(box(4.0, 0.60, 0.44), W, "stone_cornice", M(0, 5.7, -0.02), tint=1)
    A.add_trim(box(4.0, 0.18, 1.82), W, "stone_cornice", M(0, 4.3, 0.88), tint=1)
    for sx in (-1.4, 1.4):
        A.add(cyl(0.025, 0.025, 1.8, 6), "steel", M(sx, 4.95, 0.80, -0.82, 0, 0))


@asset("tw_glass", "midrise", ground=False, note="glass tower: 4 storeys of curtain wall 4 × 14.4 m, spandrel bands and mullions; paint A = spandrels")
def tw_glass(A):
    # Recessed glazing behind projecting spandrel bands and deep vertical mullions
    A.add_trim(box(4.0, 4 * TFH, 0.22), TGLASS, "glass", M(0, 2 * TFH, -0.14))
    for k in range(4):
        A.add_trim(box(4.0, 0.76, 0.10), W, "stone_cornice", M(0, k * TFH + 0.38, 0.0), tint=1)
        pane(A, 0, k * TFH + 0.76, 4.0, TFH - 0.76, -0.02)
    A.add(box(0.14, 4 * TFH, 0.16), "alu", M(-1.93, 2 * TFH, 0.04))
    for x in (-0.65, 0.65):
        A.add(box(0.07, 4 * TFH, 0.10), "alu", M(x, 2 * TFH, 0.02))


@asset("tw_fins", "midrise", ground=False, note="glass tower: 4 storeys 4 × 14.4 m with vertical sun fins and thin floor lines; paint A = fins")
def tw_fins(A):
    A.add_trim(box(4.0, 4 * TFH, 0.22), TGLASS, "glass", M(0, 2 * TFH, -0.14))
    for k in range(4):
        A.add(box(4.0, 0.12, 0.10), "alu", M(0, k * TFH + 0.06, 0.02))
        pane(A, 0, k * TFH + 0.12, 4.0, TFH - 0.12, -0.02)
    for x in (-1.5, -0.5, 0.5, 1.5):
        A.add_trim(box(0.11, 4 * TFH, 0.52), W, "plaster", M(x, 2 * TFH, 0.24), tint=1)


@asset("tw_crown", "midrise", ground=False, note="glass tower crown 4 × 3 m: a louvred screen over the roof plant; paint A = frame")
def tw_crown(A):
    A.add_trim(box(4.0, 0.30, 0.32), W, "stone_cornice", M(0, 0.15, 0.0), tint=1)
    A.add_trim(box(4.0, 0.30, 0.32), W, "stone_cornice", M(0, 2.85, 0.0), tint=1)
    A.add(box(3.8, 2.4, 0.10), "steel_dark", M(0, 1.5, -0.10))
    for k in range(6):
        A.add(box(3.84, 0.08, 0.26), "alu", M(0, 0.6 + k * 0.38, 0.02, -0.5, 0, 0))
    A.add_trim(box(0.22, 3.0, 0.32), W, "plaster", M(-1.89, 1.5, 0.0), tint=1)


CO_GH, CO_FH = 4.6, 4.2  # colonial ground floor, upper floor


@asset("co_ground", "midrise", ground=True, note="colonial-era ground floor 4 × 4.6 m: rusticated base, an arched door with a fanlight and keystone; paint A = facade")
def co_ground(A):
    # True pierced arched doorway (seg=16!) with stone plinth, rustication channels, recessed timber/glass door & keystone
    for sx in (-1, 1):
        A.add_trim(box(0.96, CO_GH, 0.30), W, "stone_plinth", M(sx * 1.52, CO_GH / 2, -0.15), tint=1)
        A.add_trim(box(0.04, 2.60, 0.30), W, "plaster", M(sx * 1.02, 1.30, -0.15), tint=1)
    V_sp, F_sp = arch_spandrel_quads(0.0, 0.0, 2.0, 3.6, -0.30, 0.0, seg=16, pad_x=0.04, pad_top=0.20)
    A.add_trim((V_sp, F_sp), W, "plaster", tint=1)
    A.add_trim(box(2.08, CO_GH - 3.80, 0.30), W, "plaster", M(0, 3.80 + (CO_GH - 3.80) / 2, -0.15), tint=1)
    # Recessed door + radial arched fanlight inside the 0.30 m opening reveal
    arch_hole(A, 0, 0, 2.0, 3.6, -0.25, depth=0.06, col=TGLASS, seg=16)
    A.add(box(1.92, 2.58, 0.05), "wood_dark", M(0, 1.29, -0.21))
    A.add(box(0.06, 2.60, 0.07), "wood", M(0, 1.30, -0.19))
    A.add(box(1.96, 0.08, 0.08), "wood", M(0, 2.60, -0.19))
    for ang in (-0.85, -0.42, 0.0, 0.42, 0.85):
        A.add(box(0.035, 0.96, 0.05), "wood", M(0.48 * sin(ang), 2.60 + 0.48 * cos(ang), -0.20, 0, 0, -ang))
    # Rustication channels + plinth + impost + keystone + cornice
    for y in (0.9, 1.8, 2.7, 3.6):
        for sx in (-1, 1):
            A.add_trim(box(0.98, 0.07, 0.05), "#d4d0c4", "stone_cornice", M(sx * 1.51, y, 0.02), tint=1)
    A.add_trim(box(0.34, 0.48, 0.14), "#f2efe4", "stone_cornice", M(0, 3.55, 0.04), tint=1)
    A.add_trim(box(4.0, 0.30, 0.32), "#f2efe4", "stone_cornice", M(0, 4.45, 0.06), tint=1)
    A.add_trim(box(4.0, 0.36, 0.12), "#c2beb4", "stone_plinth", M(0, 0.18, 0.04), tint=1)


@asset("co_floor", "midrise", ground=False, note="colonial-era upper floor 4 × 4.2 m: a tall French window with green shutters, pediment, pilasters and an iron balconette; paint A = facade")
def co_floor(A):
    wall(A, CO_FH, [(0, 0.5, 1.32, 2.6)], depth=0.28)
    window(A, 0, 0.5, 1.32, 2.6, shutters=True, recess=0.22)
    for sx in (-1, 1):
        A.add_trim(box(0.32, CO_FH, 0.14), "#f8f6ee", "plaster", M(sx * 1.84, CO_FH / 2, 0.05), tint=1)
    # Moulded pediment & frieze
    A.add_trim(box(1.86, 0.16, 0.24), "#f2efe4", "stone_cornice", M(0, 3.25, 0.10), tint=1)
    A.add_trim(gable(1.94, 0.24, 0.44), "#f2efe4", "plaster", M(0, 3.33, 0.10), tint=1)
    # Stone balconette + wrought-iron grille
    A.add_trim(box(1.74, 0.12, 0.56), "#d8d2c4", "stone_plinth", M(0, 0.44, 0.28))
    A.add_trim(box(1.70, 0.94, 0.03), "#ffffff", "grille", M(0, 0.97, 0.53))
    A.add(box(1.74, 0.05, 0.06), "steel_dark", M(0, 1.45, 0.53))
    for sx in (-0.84, 0.84):
        A.add(box(0.04, 0.96, 0.04), "steel_dark", M(sx, 0.98, 0.53))
    A.add_trim(box(4.0, 0.14, 0.18), "#f2efe4", "stone_cornice", M(0, 0.07, 0.05), tint=1)


@asset("co_cornice", "midrise", ground=False, note="colonial-era cornice 4 × 1.5 m: a moulded cornice and a balustrade; paint A = facade")
def co_cornice(A):
    A.add_trim(box(4.0, 0.18, 0.56), "#f2efe4", "stone_cornice", M(0, 0.09, 0.16), tint=1)
    A.add_trim(box(4.0, 0.14, 0.40), "#e4e0d4", "stone_cornice", M(0, 0.25, 0.10), tint=1)
    A.add_trim(box(4.0, 0.12, 0.30), W, "stone_cornice", M(0, 0.38, 0.05), tint=1)
    for i in range(8):
        A.add_trim(lathe([(0.07, 0), (0.10, 0.18), (0.055, 0.40), (0.08, 0.62)], 12), "#f2efe4", "stone",
                   M(-1.75 + i * 0.5, 0.44, 0.02), tint=1)
    A.add_trim(box(4.0, 0.14, 0.32), W, "stone_cornice", M(0, 1.15, 0.02), tint=1)
    A.add_trim(box(0.36, 0.84, 0.36), W, "plaster", M(-1.82, 0.86, 0.02), tint=1)


# ======================================================== build =========================================================
LANDMARK_PACKS = {"hcm": ["midrise"], "hn": ["midrise"], "dn": ["midrise"]}  # (+ G1.7 big-city facades)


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
        for a, r in zip(assets, recs):
            has_mat_prim = any(pr.get("material") is not None for pr in r.get("primitives") or ()) or r.get("material") is not None
            if (r.get("rm") or has_mat_prim or getattr(a, "pbr", False)) and not r.get("rm"):
                me = col.objects[a.name].data
                rms = [tuple(a.fc[p.index][3:5]) for p in me.polygons for _ in p.loop_indices] if hasattr(a, "fc") else []
                if len(rms) != len(r.get("loops", ())):
                    rms = [(0.8, 0.0)] * len(r["loops"])
                r["rm"] = rms
                r.setdefault("attrs", {})["_RM"] = {"componentType": 5121, "normalized": True, "type": "VEC2", "values": rms}
            elif r.get("rm"):
                r.setdefault("attrs", {}).setdefault("_RM", {"componentType": 5121, "normalized": True, "type": "VEC2", "values": r["rm"]})
        raw = write_glb(recs, os.path.join(OUT, f"_{pack}.glb"), **trim_glb_resources(recs))
        os.remove(os.path.join(OUT, f"_{pack}.glb"))
        gz = gzip.compress(raw, 9, mtime=0)
        with open(os.path.join(OUT, f"{pack}.glb.gz"), "wb") as f:
            f.write(gz)
        kit["packs"][pack] = {"file": f"{pack}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw), "assets": [r["name"] for r in recs]}
        for k in [k for k, v in kit["assets"].items() if v["pack"] == pack]:
            del kit["assets"][k]
        for r in recs:
            is_pbr = bool(r.get("rm")) or any(pr.get("material") is not None for pr in r.get("primitives") or ()) or r.get("material") is not None
            kit["assets"][r["name"]] = {"pack": pack, "size": r["size"], "min": r["min"], "verts": r["verts"], "tris": r["tri_count"], "tint": r["tint"], "note": r["note"], **({"pbr": True} if is_pbr else {})}
        print(f"pack {pack}: {len(recs)} assets, glb {len(raw)} B, gz {len(gz)} B")
    kit["version"] = 1
    kit["format"] = "gzip of a GLB (KHR_mesh_quantization), one node per asset; COLOR_0 rgb = colour × baked AO, alpha = tint code / 2"
    kit["source"] = "tools/blender/vnkit.py (models made in code; 29 animals, 2 boats and a stall with the help of AI models: THIRD_PARTY_NOTICES.md)"
    kit["scenes"] = {s: [p for p in kit.get("scenes", {}).get(s, []) if p.startswith("lma-")] + v  # (vnkit_lm.py's packs first)
                     for s, v in LANDMARK_PACKS.items()}
    kit["core"] = ["trees", "vehicles", "people", "props", "nhaong", "boats", "animals"]
    kit["packs"] = dict(sorted(kit["packs"].items()))
    kit["assets"] = dict(sorted(kit["assets"].items()))
    kit["total_bytes"] = sum(p["bytes"] for p in kit["packs"].values())
    if os.path.exists(os.path.join(OUT, "lod.json")):  # LOD tiers (tools/lod.py); rerun it after changing a pack
        kit["lod"] = "lod.json"
    with open(kit_path, "w") as f:
        json.dump(kit, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(kit)
    if not want:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "tools", "blender", "vnkit.blend"), compress=True)
    print("total gz bytes", kit["total_bytes"])


main()
