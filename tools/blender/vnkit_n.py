"""Streams N1-N4 + world core: the role-play kit's "nature" pack (crops and trees, places of worship and landscape
landmarks, craft-village stations, fire/reef effects, Vietnamese road signs).

    blender -b --factory-startup -P tools/blender/vnkit_n.py                 # → web/assets/game/nature.glb.gz + kit.json
    blender -b --factory-startup -P tools/blender/vnkit_n.py -- --sheet DIR  # also a 3/4 render of every model in DIR

Same approach as vnkit_v.py: vnkit.py's helpers are executed here without its final main() call and its registry is
emptied; kit.json gets only the "nature" pack entry and its assets (other packs are kept). Conventions as vnkit.py:
metres, facing +z, origin on the ground, COLOR_0 = colour x baked AO, alpha = tint code / 2 (1 = paint A, 2 = paint B).
Every model is original work made in code, no brand colours or logos. Signs follow the shapes and colours of QCVN
41:2019 (prohibitory red ring, warning yellow triangle, mandatory blue disc, indication blue square, blue street-name
plate, national-road shield). The pack has no textures (CSP), so a sign's lettering is a "plate" anchor recorded in
kit.json: assets[name].plates = {slot: {center: [x, y, z], size: [w, h]}} in model metres, the plate facing +z; the
wiring draws a CanvasTexture quad on it. Not in kit.json "core": loaded on demand."""
import gzip
import json
import os
import sys
from math import pi, sin, cos

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "vnkit.py")).read()
if not _src.rstrip().endswith("main()"):
    raise SystemExit("vnkit_n.py: vnkit.py no longer ends with main()")
exec(compile(_src.rstrip()[: -len("main()")], "vnkit.py", "exec"))  # noqa: S102 (our own file)
REG.clear()  # noqa: F821
_v = open(os.path.join(HERE, "vnkit_v.py")).read()
exec(compile(_v[_v.index("def sheet("): _v.index("def build():")], "vnkit_v.py:sheet", "exec"))  # noqa: S102
PACK = "nature"
PLATES = {}
LIGHTS = {}

TILE, TILE2, WALLC, REDC, WOODC, WHITEC, STONEC, GOLDC = "#a8512f", "#7d4a35", "#e0b66a", "#b8322a", "#6a4426", "#efe9dc", "#9a9a94", "#d9a93a"
BLUE, SREDC, SYEL = "#1f5fa8", "#d3262a", "#f4c20d"
GR = ["#3f7a3a", "#4f8a3c", "#5f9a45", "#6aa64c"]


def bxy(A, w, h, l, x, y0, z, col, tint=0, ry=0.0):
    A.add(box(w, h, l), col, M(x, y0 + h / 2, z, 0, ry, 0), tint=tint)


def cyy(A, rt, rb, h, x, y0, z, col, seg=8, tint=0):
    A.add(cyl(rt, rb, h, seg), col, M(x, y0 + h / 2, z), tint=tint)


def roofx(A, w, d, h, y0, col=TILE, over=0.4, hp=False, curl=0.0, x=0.0, z=0.0):
    """A tiled roof with the ridge along x (the facade side): w x d footprint, h high; curl = turned-up eave tips."""
    if hp:
        A.add(hip(d + 2 * over, w + 2 * over, h), col, M(x, y0, z, 0, pi / 2, 0))
    else:
        A.add(gable(d, w + 2 * over, h, over, y0=0), col, M(x, y0, z, 0, pi / 2, 0))
    if curl:
        for sx in (-1, 1):
            for sz in (-1, 1):
                A.add(cone(0.1, curl, 4), col, M(x + sx * (w / 2 + over - 0.05), y0 + curl * 0.45, z + sz * (d / 2 + over - 0.05), -sz * 0.4, 0, sx * 0.4))


def pad(A, w, l, h=0.3, col="#b8b2a4", x=0.0, z=0.0):
    bxy(A, w, h, l, x, 0, z, col)


def plate3(A, pts, z0, z1, col, tint=0):
    """A flat plate: polygon pts in the x-y plane extruded from z0 to z1 (faces +z)."""
    A.add(loft([[(x, y, z0) for x, y in pts], [(x, y, z1) for x, y in pts]]), col, tint=tint)


# ======================================================== flora =========================================================
@asset("mangrove_clump", PACK, note="đước/mắm clump: dark crowns on a tangle of stilt roots over mud, ~4 m")
def mangrove_clump(A):
    rnd = random.Random(4)
    A.add(cyl(1.6, 1.8, 0.15, 10), "#5a4a3a", M(0, 0.07, 0))
    for i in range(7):
        a = 2 * pi * i / 7
        A.add(cyl(0.04, 0.07, 1.9, 4), "#5a4130", M(sin(a) * 0.7, 0.85, cos(a) * 0.7, cos(a) * 0.45, 0, -sin(a) * 0.45))
    A.add(cyl(0.12, 0.22, 1.6, 5), "#5a4130", M(0, 1.0, 0))
    for _ in range(6):
        a = rnd.uniform(0, 6.28)
        r = rnd.uniform(0, 0.9)
        A.add(blob(rnd.uniform(0.75, 1.0), 6, 3), rnd.choice(["#2f5f33", "#3a6e3a", "#285228"]), M(sin(a) * r, 2.3 + rnd.uniform(-.3, .5), cos(a) * r, 0, a, 0, 1, 0.8, 1))


def bush_row(A, n, col, cols_, r=0.5, step=0.75, y=0.4, seed=1, flower=None):
    rnd = random.Random(seed)
    for i in range(n):
        x = (i - (n - 1) / 2) * step
        A.add(blob(r, 6, 3), rnd.choice(cols_), M(x, y, rnd.uniform(-0.06, 0.06), 0, rnd.uniform(0, 6), 0, 1, 0.75, 1))
        if flower:
            A.add(blob(0.07, 4, 2), flower, M(x + rnd.uniform(-.3, .3), y + 0.35, rnd.uniform(0.25, 0.4)))


@asset("tea_bush_row", PACK, note="hàng chè: a 6 m row of rounded tea bushes, flat-topped, on a low earth ridge")
def tea_bush_row(A):
    bxy(A, 0.9, 0.12, 6.4, 0, 0, 0, "#8a6a4a")
    for i in range(9):
        A.add(blob(0.5, 6, 3), ["#4f8f3a", "#5a9a42", "#488a36"][i % 3], M(0, 0.4, -3.0 + i * 0.75, 0, i, 0, 1.05, 0.7, 0.95))


@asset("coffee_shrub", PACK, note="cà phê: one glossy dark-green shrub with red cherries, ~1.8 m; paint A = the cherries (red ripe, "
       "white blossom)", )
def coffee_shrub(A):
    rnd = random.Random(7)
    cyy(A, 0.04, 0.06, 0.6, 0, 0, 0, "#6b4f35", 5)
    for _ in range(6):
        a = rnd.uniform(0, 6.28)
        A.add(blob(rnd.uniform(0.4, 0.55), 6, 3), rnd.choice(["#2f5f2c", "#3a6e34", "#2a552a"]), M(sin(a) * 0.35, 0.9 + rnd.uniform(0, .5), cos(a) * 0.35, 0, a, 0, 1, 0.85, 1))
    for _ in range(9):
        a = rnd.uniform(0, 6.28)
        A.add(blob(0.07, 4, 2), "#c4302b", M(sin(a) * 0.62, 0.8 + rnd.uniform(0, .8), cos(a) * 0.62), tint=1)


@asset("rubber_tree_row", PACK, note="cao su: a row of 4 straight pale rubber trees with small crowns and collecting cups, ~12 m")
def rubber_tree_row(A):
    rnd = random.Random(5)
    for i in range(4):
        x = -4.5 + i * 3
        A.add(lathe([(0.17, 0), (0.13, 5), (0.09, 8.5), (0, 8.8)], 6), "#b4aa98", M(x, 0, 0))
        A.add(cyl(0.05, 0.05, 0.12, 5), "#2a2622", M(x + 0.14, 1.2, 0.1))
        for _ in range(3):
            a = rnd.uniform(0, 6.28)
            A.add(blob(rnd.uniform(0.9, 1.25), 6, 3), rnd.choice(["#3f7a3a", "#4a8a3c", "#356b38"]), M(x + sin(a) * 0.6, 9.2 + rnd.uniform(-.4, .6), cos(a) * 0.6, 0, a, 0, 1, 0.75, 1))


RICE_STAGE = {"flooded": ("#7fa9b8", None, 0.05), "young": ("#7fa9b8", "#9ccb6a", 0.25), "green": ("#6a8a45", "#4f9a3c", 0.7),
              "ripe": ("#9a8a45", "#d9b43a", 0.95), "stubble": ("#8a7a50", "#c9b27a", 0.14)}


def paddy(A, stage):
    soil, plant, h = RICE_STAGE[stage]
    bxy(A, 4.4, 0.16, 4.4, 0, 0, 0, "#8a7a4a")
    bxy(A, 3.9, 0.08, 3.9, 0, 0.12, 0, soil)
    if plant:
        n = 8
        for i in range(n):
            for j in range(n):
                x, z = -1.6 + 3.2 * i / (n - 1), -1.6 + 3.2 * j / (n - 1)
                A.add(cone(0.1 if stage != "ripe" else 0.12, h, 4), plant, M(x, 0.2 + h / 2, z, 0.12 if stage == "ripe" else 0, 0, 0))
    else:
        A.add(cyl(0.7, 0.7, 0.01, 12), "#d6ecf2", M(0.5, 0.215, -0.4))


for _s in RICE_STAGE:
    asset(f"rice_paddy_patch_{_s}", PACK, ao_r=0.3, note=f"ruộng lúa, stage {_s}: a 4.4 m paddy tile with its dyke ("
          + {"flooded": "water just before planting", "young": "transplanted seedlings, light green", "green": "tillering, green",
             "ripe": "ripe, gold, drooping", "stubble": "after harvest, stubble"}[_s] + ")")(lambda A, s=_s: paddy(A, s))


@asset("banyan_landmark", PACK, note="cây đa: a huge banyan with a buttressed trunk, a skirt of aerial roots and a wide dark crown, ~14 m")
def banyan_landmark(A):
    rnd = random.Random(15)
    A.add(lathe([(1.3, 0), (0.95, 2.0), (0.8, 5.0), (0, 5.4)], 8), "#8a7258")
    for k in range(10):
        a = 2 * pi * k / 10
        A.add(cyl(0.07, 0.12, 5.0, 4), "#8a7258", M(sin(a) * 2.3, 2.5, cos(a) * 2.3, cos(a) * 0.18, 0, -sin(a) * 0.18))
    for k in range(3):
        a = k * 2.1
        A.add(cyl(0.12, 0.28, 3.4, 5), "#8a7258", M(sin(a) * 1.4, 5.4, cos(a) * 1.4, cos(a) * 0.9, 0, -sin(a) * 0.9))
    for _ in range(11):
        while True:
            u, w = rnd.uniform(-1, 1), rnd.uniform(-1, 1)
            if u * u + w * w <= 1:
                break
        A.add(blob(rnd.uniform(1.7, 2.4), 6, 3), rnd.choice(["#3f7a3a", "#4a8a3c", "#356b38", "#558f3e"]), M(u * 4.3, 8.2 + rnd.uniform(-0.6, 0.9), w * 4.3, 0, rnd.uniform(0, 6), 0, 1, 0.65, 1))


@asset("blossom_tree", PACK, note="hoa: a spreading flowering tree (đào, mai, phượng, bằng lăng…), ~6 m; paint A = the blossom, "
       "so white / pink / red / yellow / purple are paints", )
def blossom_tree(A):
    rnd = random.Random(16)
    A.add(lathe([(0.26, 0), (0.18, 1.6), (0.12, 2.8), (0, 3.0)], 6), "#6b4f35")
    for s in (-1, 1):
        A.add(cyl(0.05, 0.09, 1.6, 4), "#6b4f35", M(s * 0.5, 2.9, 0, 0, 0, -s * 0.6))
    for _ in range(9):
        while True:
            u, v, w = rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)
            if u * u + v * v + w * w <= 1:
                break
        A.add(blob(rnd.uniform(0.85, 1.2), 6, 3), W, M(u * 1.8, 4.3 + v * 1.1, w * 1.8, 0, rnd.uniform(0, 6), 0, 1, 0.85, 1), tint=1)


@asset("banana_plant", PACK, note="chuối: a pseudo-stem with 7 broad arching leaves and a hanging bunch, ~4 m")
def banana_plant(A):
    A.add(cyl(0.13, 0.22, 2.6, 6), "#9bbf6a", M(0, 1.3, 0))
    for k in range(7):
        a = 2 * pi * k / 7 + 0.3
        pts = [(sin(a) * d, 2.6 + 0.9 * sin(d * 0.9) - 0.12 * d * d * 0.5, cos(a) * d) for d in (0, 0.8, 1.6, 2.2)]
        A.add(sweep(pts, [0.03, 0.04, 0.03, 0.02], 3, 0.12), "#4a8a2c")
        a2 = a
        A.add(box(0.55, 0.02, 1.9), "#5fa545" if k % 2 else "#6ab04c", M(sin(a2) * 1.15, 3.0, cos(a2) * 1.15, -0.45 * cos(a2) * 0 + 0.35, a2, 0))
    A.add(cyl(0.1, 0.12, 0.6, 5), "#c8d04a", M(0.25, 2.1, 0.2, 0.3, 0, 0))
    A.add(blob(0.14, 5, 3), "#7a2a4a", M(0.3, 1.75, 0.28))


@asset("sugarcane_clump", PACK, note="mía: a dense clump of tall jointed canes with arching leaf blades, ~3.5 m")
def sugarcane_clump(A):
    rnd = random.Random(9)
    for i in range(11):
        x, z = rnd.uniform(-0.7, 0.7), rnd.uniform(-0.7, 0.7)
        lean = rnd.uniform(-0.1, 0.1)
        A.add(cyl(0.045, 0.055, 3.3, 5), "#b89f4a", M(x, 1.65, z, lean, 0, -lean))
        for k in range(2):
            a = rnd.uniform(0, 6.28)
            A.add(box(0.07, 0.02, 1.0), "#6aa64c", M(x + sin(a) * 0.4, 3.2 + k * 0.1, z + cos(a) * 0.4, 0.5, a, 0))


# ======================================================== sacred places =================================================
@asset("pagoda_gate_hall", PACK, note="chùa Việt: a hall with red columns and a curved two-tier tiled roof, golden finials, a three-door "
       "tam quan gate in front and a small stupa, ~9 m")
def pagoda_gate_hall(A):
    pad(A, 8.6, 6.6, 0.35, "#b8b2a4")
    bxy(A, 7.0, 3.0, 4.4, 0, 0.35, 0, "#e8c870")
    for x in (-3.5, -1.2, 1.2, 3.5):
        bxy(A, 0.3, 3.0, 0.3, x, 0.35, 2.3, REDC)
    for x in (-2.4, 0, 2.4):
        bxy(A, 1.0, 2.2, 0.1, x, 0.35, 2.22, "#7a3a2a")
    roofx(A, 7.0, 4.4, 1.7, 3.35, TILE, 0.9, curl=0.5)
    roofx(A, 4.5, 3.0, 1.3, 5.2, TILE, 0.7, curl=0.45)
    for sx in (-1, 1):
        A.add(cone(0.15, 0.8, 4), GOLDC, M(sx * 3.8, 5.6, 0, 0, 0, -sx * 0.7))
    A.add(blob(0.25, 5, 3), GOLDC, M(0, 7.2, 0))
    for x in (-1.6, 1.6):  # tam quan
        bxy(A, 0.4, 3.6, 0.4, x, 0.35, 5.2, "#d9d2c0")
    bxy(A, 4.0, 0.4, 0.5, 0, 3.0, 5.2, REDC)
    roofx(A, 3.4, 1.0, 0.7, 3.4, TILE, 0.3, curl=0.3, z=5.2)
    for k, s in enumerate((1.3, 1.1, 0.9)):
        bxy(A, s, 1.0, s, 6.0, 0.35 + k * 1.15, -0.5, WHITEC)
        A.add(hip(s + 0.3, s + 0.3, 0.35), TILE, M(6.0, 1.35 + k * 1.15, -0.5))


@asset("pagoda_small", PACK, note="a small village pagoda: one hall, curved tiled roof, red doorposts, ~5 m")
def pagoda_small(A):
    pad(A, 5.0, 4.0, 0.25, "#b8b2a4")
    bxy(A, 4.2, 2.5, 3.0, 0, 0.25, 0, "#e8c870")
    bxy(A, 1.2, 1.8, 0.1, 0, 0.25, 1.55, "#7a3a2a")
    for x in (-1.8, 1.8):
        bxy(A, 0.25, 2.5, 0.25, x, 0.25, 1.6, REDC)
    roofx(A, 4.2, 3.0, 1.4, 2.75, TILE, 0.7, curl=0.4)
    A.add(blob(0.16, 5, 3), GOLDC, M(0, 4.3, 0))


@asset("khmer_vihara", PACK, note="chùa Khmer: a hall under three stacked orange-red roofs, golden pointed finials at the ridge ends, a yellow "
       "wall, ~11 m")
def khmer_vihara(A):
    pad(A, 9.0, 6.0, 0.5, "#c8bfa8")
    bxy(A, 7.6, 3.4, 4.6, 0, 0.5, 0, "#f0c040")
    bxy(A, 1.4, 2.6, 0.1, 0, 0.5, 2.35, "#7a3a2a")
    for x in (-3.4, -1.8, 1.8, 3.4):
        bxy(A, 0.28, 3.4, 0.28, x, 0.5, 2.4, "#e0902a")
    for i, (w, d, y) in enumerate([(7.6, 4.6, 3.9), (6.0, 3.4, 5.1), (4.2, 2.4, 6.2)]):
        roofx(A, w, d, 1.15, y, "#d8602a" if i != 1 else "#c9482e", 0.7, hp=False, curl=0.0)
        for sx in (-1, 1):  # naga-like horns at the ridge ends
            A.add(cone(0.12, 1.0, 4), GOLDC, M(sx * (w / 2 + 0.55), y + 1.35, 0, 0, 0, -sx * 0.5))
    A.add(cone(0.15, 1.6, 4), GOLDC, M(0, 8.2, 0))


@asset("cham_tower", PACK, note="tháp Chăm: a kalan of three tapering brick storeys with blind niches, a lotus-bud crown and a doorway porch, ~16 m")
def cham_tower(A):
    brick, dark = "#b0623e", "#8a4a2e"
    bxy(A, 6.0, 0.8, 6.0, 0, 0, 0, "#9a6a4a")
    for i, (s, h) in enumerate([(4.8, 4.2), (3.7, 3.2), (2.8, 2.6)]):
        y = 0.8 + [0, 4.4, 7.8][i]
        bxy(A, s, h, s, 0, y, 0, brick)
        bxy(A, s + 0.35, 0.25, s + 0.35, 0, y + h, 0, dark)
        for sx in (-1, 1):
            bxy(A, 0.3, h * 0.85, 0.3, sx * (s / 2 - 0.15), y + 0.1, s / 2 + 0.05, dark)
        bxy(A, s * 0.35, h * 0.55, 0.12, 0, y + h * 0.2, s / 2 + 0.05, "#3a2418")
    A.add(cone(1.3, 2.6, 6), brick, M(0, 12.6 + 1.3 + 0.2, 0))
    A.add(blob(0.25, 5, 3), dark, M(0, 15.7, 0))
    bxy(A, 2.2, 2.6, 1.8, 0, 0.8, 3.3, brick)
    A.add(hip(2.6, 2.2, 0.8), dark, M(0, 3.4, 3.3, 0, pi / 2, 0))


@asset("dinh_hall", PACK, note="đình làng: a wide low communal house on stilted wood columns, a huge roof with curled ridge ends, ~8 m")
def dinh_hall(A):
    pad(A, 9.4, 6.4, 0.45, "#a8a294")
    for x in (-3.9, -1.3, 1.3, 3.9):
        for z in (-2.5, 2.5):
            bxy(A, 0.3, 2.7, 0.3, x, 0.45, z, WOODC)
    bxy(A, 8.6, 2.5, 4.6, 0, 0.45, 0, "#4a3a2e")
    bxy(A, 5.0, 2.2, 0.08, 0, 0.45, 2.34, "#1a120c")
    roofx(A, 8.6, 4.6, 2.7, 2.95, TILE2, 1.3, curl=0.6)
    bxy(A, 9.4, 0.4, 0.35, 0, 5.55, 0, "#5a3526")
    for sx in (-1, 1):
        A.add(cone(0.16, 1.0, 4), "#5a3526", M(sx * 4.9, 6.0, 0, 0, 0, -sx * 0.55))


@asset("temple_hall", PACK, note="đền / phủ / Văn Miếu hall: red walls, a double tiled roof, stone steps, two gate pillars, ~8 m")
def temple_hall(A):
    pad(A, 7.0, 7.0, 0.5, "#a8a294")
    bxy(A, 5.0, 2.6, 4.0, 0, 0.5, -0.6, "#c9482e")
    bxy(A, 1.5, 2.0, 0.1, 0, 0.5, 1.44, "#3a1f18")
    roofx(A, 5.0, 4.0, 1.7, 3.1, TILE, 0.9, curl=0.5, z=-0.6)
    roofx(A, 3.2, 2.8, 1.3, 4.9, TILE, 0.7, curl=0.45, z=-0.6)
    for x in (-2.3, 2.3):
        bxy(A, 0.5, 3.4, 0.5, x, 0.5, 2.9, "#d9d2c0")
        A.add(cone(0.28, 0.6, 4), GOLDC, M(x, 4.2, 2.9))
    bxy(A, 4.9, 0.35, 0.4, 0, 3.4, 2.9, REDC)


@asset("shrine_small", PACK, note="miếu / am: a tiny shrine on a stone plinth with a curved tiled roof and an offering step, ~3 m")
def shrine_small(A):
    pad(A, 2.8, 2.8, 0.3, "#a8a294")
    bxy(A, 2.0, 1.6, 1.6, 0, 0.3, 0, "#c9482e")
    bxy(A, 0.8, 1.0, 0.08, 0, 0.3, 0.84, "#2a1f18")
    roofx(A, 2.0, 1.6, 0.9, 1.9, TILE, 0.5, curl=0.3)
    A.add(blob(0.1, 5, 3), GOLDC, M(0, 3.0, 0))


@asset("family_hall", PACK, note="nhà thờ họ: a clan ancestral hall, three bays, cream walls and carved doors, tiled roof, ~6 m")
def family_hall(A):
    pad(A, 7.0, 4.6, 0.25, "#b8b2a4")
    bxy(A, 6.4, 2.6, 3.6, 0, 0.25, 0, "#d9c8a0")
    for x in (-2.0, 0, 2.0):
        bxy(A, 1.2, 1.7, 0.08, x, 0.25, 1.84, "#5a3526")
    roofx(A, 6.4, 3.6, 1.9, 2.85, TILE, 0.8, curl=0.35)
    bxy(A, 6.9, 0.3, 0.3, 0, 4.7, 0, "#5a3526")
    bxy(A, 1.6, 0.6, 0.08, 0, 2.35, 1.86, GOLDC)


@asset("assembly_hall", PACK, note="hội quán (Hoa): red walls under green glazed roofs, golden ridge, curled tips, ~8 m")
def assembly_hall(A):
    pad(A, 7.0, 5.2, 0.5, "#b8b2a4")
    bxy(A, 6.0, 2.8, 4.0, 0, 0.5, 0, REDC)
    for x in (-2.0, 0, 2.0):
        bxy(A, 1.2, 1.8, 0.08, x, 0.5, 2.04, WALLC)
    roofx(A, 6.0, 4.0, 1.8, 3.3, "#2f7a5a", 1.0, curl=0.7)
    roofx(A, 3.6, 2.6, 1.3, 5.1, "#2f7a5a", 0.8, curl=0.6)
    bxy(A, 6.6, 0.3, 0.35, 0, 6.35, 0, GOLDC)
    for sx in (-1, 1):
        A.add(cone(0.15, 0.9, 4), GOLDC, M(sx * 3.7, 6.6, 0, 0, 0, -sx * 0.55))


def cross(A, x, y, z, s=1.0):
    bxy(A, 0.1 * s, 0.9 * s, 0.1 * s, x, y, z, WHITEC)
    bxy(A, 0.5 * s, 0.1 * s, 0.1 * s, x, y + 0.5 * s, z, WHITEC)


@asset("church_parish", PACK, note="nhà thờ giáo xứ: a long nave with a front gable, a square bell tower and spire, rose window, cross, ~14 m")
def church_parish(A):
    bxy(A, 4.4, 4.4, 7.4, 0, 0, 0.4, "#f1ece0")
    A.add(gable(4.4, 7.6, 1.9, 0.12, y0=0), "#8a4a34", M(0, 4.4, 0.4))
    bxy(A, 1.9, 6.0, 1.9, 0, 0, 4.6, "#e8dfce")
    A.add(cone(1.5, 3.4, 4), "#5a4a40", M(0, 7.7, 4.6, 0, pi / 4, 0))
    cross(A, 0, 9.4, 4.6, 1.1)
    A.add(cyl(0.55, 0.55, 0.1, 10), "#7a8aa0", M(0, 3.4, 4.1, pi / 2, 0, 0))
    bxy(A, 1.2, 2.4, 0.1, 0, 0, 5.62, "#6a5a4a")
    for z in (1.0, 3.0, 5.0):
        for sx in (-1, 1):
            bxy(A, 0.08, 1.8, 0.7, sx * 2.22, 1.4, z - 0.4, "#7a8aa0")


@asset("church_small", PACK, note="a small parish chapel: one nave, a bell tower with a short spire, ~8 m")
def church_small(A):
    bxy(A, 3.0, 2.8, 5.0, 0, 0, 0, "#f1ece0")
    A.add(gable(3.0, 5.2, 1.3, 0.1, y0=0), "#8a4a34", M(0, 2.8, 0))
    bxy(A, 1.1, 4.0, 1.1, 0, 0, 2.9, "#e8dfce")
    A.add(cone(0.9, 1.8, 4), "#5a4a40", M(0, 4.9, 2.9, 0, pi / 4, 0))
    cross(A, 0, 5.9, 2.9, 0.7)
    bxy(A, 0.8, 1.6, 0.08, 0, 0, 3.47, "#6a5a4a")


@asset("caodai_temple", PACK, note="Cao Đài temple: a cream hall with two tall towers topped by gold spires, pink bands, and the divine eye on "
       "the front, ~15 m")
def caodai_temple(A):
    bxy(A, 6.8, 3.8, 3.8, 0, 0, 0, "#f3e3a0")
    bxy(A, 7.0, 0.2, 4.0, 0, 3.8, 0, "#e07a8a")
    bxy(A, 1.6, 2.4, 0.1, 0, 0.1, 1.92, "#7a4a8a")
    A.add(cone(1.7, 2.4, 8), "#e8c24a", M(0, 5.0, 0))
    for x in (-2.7, 2.7):
        bxy(A, 1.4, 6.6, 1.4, x, 0, 0.6, "#f3e3a0")
        bxy(A, 1.65, 0.2, 1.65, x, 3.3, 0.6, "#e07a8a")
        A.add(cone(0.95, 1.0, 8), "#e07a8a", M(x, 7.1, 0.6))
        A.add(cone(0.7, 3.6, 8), "#e8c24a", M(x, 8.4, 0.6))
    A.add(blob(0.5, 8, 4), WHITEC, M(0, 3.3, 1.9, 0, 0, 0, 1, 0.8, 0.25))
    A.add(blob(0.2, 6, 3), "#2a3a6a", M(0, 3.3, 2.0, 0, 0, 0, 1, 1, 0.3))


@asset("mosque_small", PACK, note="a small mosque: white block with a green dome and a minaret, ~9 m")
def mosque_small(A):
    bxy(A, 4.6, 3.0, 4.6, 0, 0, 0, "#f1f0e6")
    A.add(sphere(1.9, 12, 6, y0=0), "#2f8a6a", M(0, 3.0, 0, 0, 0, 0, 1, 1.0, 1))
    cyy(A, 0.07, 0.07, 0.9, 0, 4.7, 0, GOLDC, 5)
    for sx in (-1, 1):
        bxy(A, 0.7, 1.6, 0.1, sx * 1.4, 0.8, 2.32, "#2f5a8a")
    bxy(A, 1.2, 2.0, 0.1, 0, 0, 2.32, "#2f5a8a")
    cyy(A, 0.42, 0.5, 6.2, 3.3, 0, 0.6, "#f1f0e6", 8)
    cyy(A, 0.6, 0.6, 0.3, 3.3, 4.5, 0.6, "#2f8a6a", 8)
    A.add(cone(0.55, 1.5, 8), "#2f8a6a", M(3.3, 7.0, 0.6))


@asset("hindu_gopuram", PACK, note="a Hindu gopuram-style temple: a five-tier stepped tower on a platform with a gold finial, ~8 m")
def hindu_gopuram(A):
    pad(A, 6.2, 5.2, 0.4, "#a8a294")
    for i in range(5):
        s = 1 - i * 0.17
        bxy(A, 4.0 * s, 1.15, 3.2 * s, 0, 0.4 + i * 1.1, 0, ["#c9482e", "#c9482e", "#d9a43a", "#c9482e", "#d9a43a"][i])
        bxy(A, 4.2 * s, 0.14, 3.4 * s, 0, 1.55 + i * 1.1, 0, "#e8d8b0")
    A.add(cone(0.6, 1.5, 6), "#d9a43a", M(0, 6.9, 0))
    bxy(A, 0.9, 1.4, 0.1, 0, 0.4, 1.65, "#2a1f18")
    for x in (-2.5, 2.5):
        bxy(A, 0.7, 1.4, 0.7, x, 0.4, 1.9, "#c9482e")


@asset("lighthouse", PACK, note="hải đăng: a tapering white tower with two red bands, a gallery and a glazed lantern under a red cap, ~18 m; "
       "lights.beam = the lantern")
def lighthouse(A):
    A.add(lathe([(1.7, 0), (1.5, 1.4), (1.2, 4), (1.2, 4.0)], 12), "#a8a294")
    for i, c in enumerate([WHITEC, REDC, WHITEC, REDC]):
        A.add(lathe([(1.15 - i * 0.12, 3.0 + i * 3.0), (1.03 - i * 0.12, 6.0 + i * 3.0)], 12), c)
    A.add(cyl(1.5, 1.5, 0.25, 12), "#3a3d42", M(0, 15.1, 0))
    A.add(cyl(0.8, 0.8, 1.5, 12), "#d8f0f4", M(0, 16.0, 0))
    A.add(cone(1.05, 1.1, 12), REDC, M(0, 17.3, 0))
    A.add(blob(0.12, 5, 3), GOLDC, M(0, 18.0, 0))
    LIGHTS["lighthouse"] = {"beam": [[0, 16.0, 0]]}


@asset("waterfall", PACK, note="thác nước: a grey rock cliff with a white sheet of falling water, a green-blue pool and mist; the water sheet is "
       "a flat plate, ~7 m")
def waterfall(A):
    rnd = random.Random(21)
    for i in range(7):
        A.add(blob(1.4 - 0.05 * i, 6, 3), ["#7a766c", "#6a665c", "#8a8678"][i % 3], M(-3.0 + i, 3.0 + rnd.uniform(-.3, .3), -2.0, 0, i, 0, 1, 1.3, 0.9))
    bxy(A, 3.4, 5.4, 2.4, 0, 0, -2.6, "#7a766c")
    plate3(A, [(-0.9, 5.0), (0.9, 5.0), (1.2, 0.3), (-1.2, 0.3)], -1.28, -1.2, "#e9f6fa")
    plate3(A, [(-0.4, 5.0), (-0.2, 0.3), (-0.8, 0.3)], -1.22, -1.16, "#c8e4ee")
    A.add(cyl(2.4, 2.4, 0.12, 14), "#4f9ab5", M(0, 0.06, 0.4))
    for x, z in ((-1.6, 0.1), (1.5, 0.2), (0, -0.7)):
        A.add(blob(0.5, 5, 3), "#e6f4f8", M(x, 0.35, z, 0, 0, 0, 1.3, 0.6, 1))


@asset("martyrs_cemetery", PACK, note="nghĩa trang liệt sĩ: a gate, a tall obelisk and rows of white headstones, ~8 m wide")
def martyrs_cemetery(A):
    bxy(A, 9.0, 0.2, 8.0, 0, 0, 0, "#b8b2a4")
    bxy(A, 0.6, 4.0, 0.6, 0, 0.2, -2.6, "#c8c0b0")
    A.add(cone(0.5, 0.8, 4), "#c8c0b0", M(0, 4.6, -2.6, 0, pi / 4, 0))
    bxy(A, 1.6, 0.4, 1.6, 0, 0.2, -2.6, "#a8a294")
    for r in range(3):
        for k in range(9):
            if k == 4:
                continue
            x, z = -3.2 + k * 0.8, -0.8 + r * 1.3
            bxy(A, 0.42, 0.55, 0.3, x, 0.2, z, "#e9e4d6")
            A.add(cone(0.3, 0.2, 4), "#e9e4d6", M(x, 0.85, z, 0, pi / 4, 0))
    for x in (-3.4, 3.4):
        bxy(A, 0.5, 2.0, 0.5, x, 0.2, 3.6, "#d9d2c0")
    bxy(A, 7.3, 0.3, 0.4, 0, 2.0, 3.6, REDC)


@asset("royal_tomb", PACK, note="lăng vua: a walled court with a stele pavilion, two mandarin statues and stone horses on a stone terrace, ~6 m")
def royal_tomb(A):
    bxy(A, 8.6, 0.5, 8.0, 0, 0, 0, "#a8a294")
    for x in (-2.0, 2.0):
        bxy(A, 0.5, 1.4, 0.4, x, 0.5, 2.4, "#8a8678")
        A.add(blob(0.22, 5, 3), "#8a8678", M(x, 2.1, 2.4))
    for x in (-3.2, 3.2):
        bxy(A, 0.5, 0.8, 0.9, x, 0.5, 2.4, "#8a8678")
    for x in (-1.6, 1.6):
        bxy(A, 0.3, 2.4, 0.3, x, 0.5, -0.6, WOODC)
        bxy(A, 0.3, 2.4, 0.3, x, 0.5, 0.9, WOODC)
    bxy(A, 3.6, 0.2, 2.6, 0, 0.5, 0.2, "#6a665c")
    bxy(A, 0.9, 2.0, 0.2, 0, 0.7, 0.2, "#2a2622")
    A.add(hip(3.0, 3.8, 1.2), "#c9a232", M(0, 2.9, 0.2, 0, pi / 2, 0))
    bxy(A, 8.6, 1.2, 0.3, 0, 0.5, -3.7, "#b8b2a4")


@asset("flag_tower", PACK, note="cột cờ: a three-step base, a tapering octagonal shaft in three stages and the red flag with a yellow star, ~24 m")
def flag_tower(A):
    for i in range(3):
        bxy(A, 5.0 - i * 1.0, 1.1, 5.0 - i * 1.0, 0, i * 1.1, 0, "#b89a6a")
    A.add(lathe([(1.0, 3.3), (0.85, 8.3)], 8), "#b89a6a")
    A.add(lathe([(1.3, 8.3), (1.3, 8.6)], 8), "#8a7258")
    A.add(lathe([(0.8, 8.6), (0.55, 13.1)], 8), "#c9a97a")
    cyy(A, 0.05, 0.06, 6.5, 0, 13.1, 0, "#8a8678", 5)
    plate3(A, [(0, 0), (2.8, 0), (2.8, 1.8), (0, 1.8)], -0.03, 0.03, "#d3262a")
    A.add(box(2.8, 1.8, 0.06), "#d3262a", M(1.4 + 0.05, 17.9, 0))
    A.add(cone(0.55, 0.06, 5), "#f4d03a", M(1.45, 17.9, 0.05, pi / 2, 0, 0))
    bxy(A, 0.5, 0.9, 0.1, 0, 3.4, 0.9, "#2a2622")


@asset("old_house", PACK, note="nhà cổ: a raised wooden house with a hipped tiled roof, columns and carved doors, ~6 m (not in the plan, "
       "needed by the 2D old_house sprite)")
def old_house(A):
    pad(A, 6.0, 4.2, 0.4, "#9a8a70")
    bxy(A, 5.2, 2.4, 3.4, 0, 0.4, 0, "#8a6a48")
    for x in (-1.8, -0.6, 0.6, 1.8):
        bxy(A, 0.2, 2.4, 0.2, x, 0.4, 1.8, WOODC)
    bxy(A, 1.0, 1.8, 0.08, 0, 0.4, 1.74, "#3a2a20")
    roofx(A, 5.2, 3.4, 1.6, 2.8, "#7d4a35", 0.9, hp=True, curl=0.2)


# ======================================================== craft stations ================================================
@asset("workbench", PACK, note="a craftsman's bench: a thick wooden top on trestles with planks and a few tools, ~2 m")
def workbench(A):
    bxy(A, 2.0, 0.12, 0.8, 0, 0.7, 0, "#8a5a2e")
    for x in (-0.8, 0.8):
        bxy(A, 0.1, 0.7, 0.7, x, 0, 0, WOODC)
    bxy(A, 1.5, 0.05, 0.35, -0.1, 0.82, 0.05, "#d9b87a")
    bxy(A, 0.3, 0.06, 0.1, 0.65, 0.82, 0.15, "#9a9ea3")
    for k in range(3):
        bxy(A, 1.6, 0.06, 0.2, 0, 0.0 + k * 0.07, 0.75, "#c9a06a")


@asset("basket_pile", PACK, note="a stack of woven bamboo baskets and a few strips, ~1 m")
def basket_pile(A):
    for i, (x, z, y) in enumerate([(-0.4, 0, 0), (0.4, 0.05, 0), (0, -0.1, 0.38), (0.1, 0.55, 0), (-0.55, 0.5, 0)]):
        A.add(lathe([(0.3, 0), (0.42, 0.18), (0.4, 0.36)], 8), ["#d9b45a", "#c9a24a"][i % 2], M(x, y, z))
    for k in range(5):
        bxy(A, 0.04, 0.03, 1.2, -1.0 + k * 0.1, 0, 0.3, "#c9a85a")


@asset("drying_rack", PACK, note="giàn phơi: a bamboo frame with hanging sheets (noodles, paper, rice paper), ~2 m")
def drying_rack(A):
    for x in (-1.2, 1.2):
        A.add(cyl(0.03, 0.04, 2.0, 4), "#8a6a4a", M(x, 1.0, 0, 0, 0, 0))
        A.add(cyl(0.03, 0.04, 1.2, 4), "#8a6a4a", M(x, 0.5, -0.4, 0.5, 0, 0))
    for y in (1.2, 1.7):
        A.add(cyl(0.025, 0.025, 2.5, 4), "#8a6a4a", M(0, y, 0, 0, 0, pi / 2))
    for k in range(10):
        bxy(A, 0.16, 0.7, 0.02, -1.0 + k * 0.22, 0.95 if k % 2 else 0.5, 0.0, "#f1ece0")


@asset("incense_fan", PACK, note="a fan of drying incense sticks (red and yellow) on a ground sheet, ~2 m")
def incense_fan(A):
    bxy(A, 2.4, 0.03, 1.6, 0, 0, 0.2, "#c9a06a")
    for k in range(24):
        a = -1.25 + 2.5 * k / 23
        A.add(box(0.035, 0.03, 1.6), "#c4302b" if k % 3 else "#e0b030", M(sin(a) * 0.75, 0.05, cos(a) * 0.6 - 0.2, 0, a, 0))


@asset("jar_row", PACK, note="a row of five big glazed jars (fish sauce, shrimp paste) with round lids, ~1 m")
def jar_row(A):
    for i in range(5):
        x = (i - 2) * 0.62
        A.add(lathe([(0.0, 0), (0.22, 0), (0.3, 0.2), (0.32, 0.5), (0.22, 0.85), (0.2, 0.9)], 8), "#7a4a2a", M(x, 0, 0))
        A.add(cyl(0.26, 0.26, 0.08, 8), "#c9a06a", M(x, 0.93, 0))


@asset("kiln", PACK, note="lò gạch / lò gốm: a brick kiln with a domed top, a chimney, a glowing mouth and stacked bricks, ~4 m")
def kiln(A):
    bxy(A, 2.6, 0.8, 2.6, 0, 0, 0, "#a8512f")
    A.add(sphere(1.4, 10, 5, y0=0), "#a8512f", M(0, 0.8, 0))
    cyy(A, 0.3, 0.4, 3.2, 0.6, 0.8, -0.5, "#7d4a35", 8)
    bxy(A, 0.8, 0.6, 0.06, 0, 0.2, 1.31, "#ff9a3c")
    for k in range(6):
        bxy(A, 0.4, 0.2, 0.3, -1.0 + 0.4 * k, 0, 1.9, "#c9622e")


@asset("loom", PACK, note="khung cửi: a wooden loom frame with a stretched warp, a half-woven red cloth and the bench, ~2 m")
def loom(A):
    for sx in (-1, 1):
        bxy(A, 0.12, 1.6, 0.12, sx * 0.9, 0, 0, WOODC)
        bxy(A, 0.12, 0.12, 1.6, sx * 0.9, 0.5, 0, WOODC)
    bxy(A, 1.9, 0.1, 0.1, 0, 1.55, -0.7, WOODC)
    bxy(A, 1.7, 0.03, 1.4, 0, 0.9, 0.1, "#c92a5a")
    bxy(A, 1.7, 0.5, 0.1, 0, 0.2, 0.9, "#e8d8b0")


@asset("salt_heap", PACK, note="muối: two white salt mounds and a wooden barrow, ~1.5 m")
def salt_heap(A):
    for x, z, r in ((-0.5, 0, 0.8), (0.55, 0.25, 0.55)):
        A.add(cone(r, r * 1.1, 9), "#f4f4f0", M(x, r * 0.55, z))
    bxy(A, 0.6, 0.2, 0.9, 1.1, 0.35, -0.5, "#8a5a2e")
    A.add(cyl(0.22, 0.22, 0.05, 8), WOODC, M(1.1, 0.22, -0.2, 0, 0, pi / 2))


@asset("still", PACK, note="a rice-spirit / sugar still: a copper pot on a clay stove with a condenser pipe and a jar, ~1.6 m")
def still(A):
    bxy(A, 1.0, 0.5, 0.9, 0, 0, 0, "#a8512f")
    A.add(lathe([(0.0, 0), (0.45, 0.05), (0.5, 0.45), (0.3, 0.8), (0.12, 1.0)], 10), "#b86a2a", M(0, 0.5, 0))
    A.add(cyl(0.04, 0.04, 1.0, 5), "#b86a2a", M(0.5, 1.4, 0, 0, 0, 1.2))
    A.add(lathe([(0.0, 0), (0.2, 0), (0.22, 0.3), (0.12, 0.45)], 8), "#7a4a2a", M(1.0, 0, 0))
    bxy(A, 0.35, 0.18, 0.2, -0.2, 0.2, 0.55, "#ff7a2a")


@asset("stone_block", PACK, note="rough-cut granite blocks and a carved slab with a chisel, ~1.5 m")
def stone_block(A):
    rnd = random.Random(31)
    for x, z, w, h in ((-0.5, 0, 0.7, 0.55), (0.4, 0.1, 0.8, 0.8), (0.0, -0.7, 0.9, 0.35)):
        A.add(box(w, h, w * 0.9), "#9a9a94", M(x, h / 2, z, 0, rnd.uniform(-0.3, 0.3), 0), bev=0.04)
    bxy(A, 0.9, 0.12, 0.5, -0.8, 0, 0.8, "#b8b2a4")
    bxy(A, 0.04, 0.04, 0.35, -0.5, 0.12, 0.85, "#6a6e73")


@asset("anvil", PACK, note="a smith's anvil on a stump with a glowing forge, tongs and a hammer, ~1.2 m")
def anvil(A):
    cyy(A, 0.3, 0.34, 0.55, 0, 0, 0, "#6a4426", 8)
    bxy(A, 0.9, 0.2, 0.3, 0, 0.55, 0, "#3a3d42")
    bxy(A, 0.3, 0.1, 0.2, 0.6, 0.6, 0, "#3a3d42")
    bxy(A, 0.45, 0.04, 0.12, 0.1, 0.75, 0, "#ff7a2a")
    bxy(A, 1.0, 0.6, 0.8, -1.2, 0, 0.1, "#5a4a42")
    bxy(A, 0.7, 0.1, 0.5, -1.2, 0.6, 0.1, "#ff9a3c")
    bxy(A, 0.04, 0.04, 0.5, 0.9, 0, 0.6, WOODC)


# ======================================================== effects =======================================================
@asset("fx_smoke_column", PACK, note="a tall grey smoke column of stacked puffs widening and lightening upward, ~30 m: seen from far when a "
       "fire is within 15 km")
def fx_smoke_column(A):
    rnd = random.Random(41)
    for i in range(10):
        t = i / 9
        r = 1.2 + 4.0 * t
        c = [round(0.38 + 0.28 * t, 2)] * 3
        col = "#" + "".join(f"{int(v * 255):02x}" for v in c)
        A.add(blob(r, 7, 4), col, M(rnd.uniform(-0.6, 0.6) + 3.0 * t * t, 1.5 + i * 2.8, rnd.uniform(-0.6, 0.6), 0, i, 0, 1, 0.75, 1))


@asset("reef_coral_patch", PACK, note="san hô: a sandy patch with branching and round coral heads in pink, orange, purple and yellow, ~2.5 m")
def reef_coral_patch(A):
    A.add(cyl(1.3, 1.4, 0.12, 12), "#c9b88a", M(0, 0.06, 0))
    cols = ["#e0507a", "#f09a3a", "#a05acb", "#e8c84a"]
    for k in range(12):
        a = 2 * pi * k / 12
        r = 0.45 + 0.3 * (k % 3)
        A.add(cone(0.16, 0.8 + 0.2 * (k % 2), 5), cols[k % 4], M(sin(a) * r, 0.5, cos(a) * r, cos(a) * 0.3, 0, -sin(a) * 0.3))
    A.add(blob(0.4, 7, 4), "#f0a0b0", M(0.1, 0.35, 0.0, 0, 0, 0, 1, 0.8, 1))
    A.add(blob(0.3, 6, 3), "#a05acb", M(-0.7, 0.25, 0.6, 0, 0, 0, 1, 0.8, 1))


@asset("seagrass_tuft", PACK, ao_r=0.3, note="cỏ biển: a tuft of 12 long green blades, ~1 m")
def seagrass_tuft(A):
    rnd = random.Random(22)
    for i in range(12):
        a = rnd.uniform(0, 6.28)
        h = rnd.uniform(0.6, 1.1)
        A.add(box(0.05, h, 0.012), ["#3f9a52", "#58b06a"][i % 2], M(sin(a) * 0.15, h / 2, cos(a) * 0.15, sin(a) * 0.25, a, cos(a) * 0.25))


# ======================================================== road signs (QCVN 41:2019) =====================================
def spost(A, h=2.6):
    cyy(A, 0.035, 0.04, h, 0, 0, 0, "#8a8e93", 6)
    cyy(A, 0.14, 0.16, 0.05, 0, 0, 0, "#6a6e73", 8)


def sdisc(A, r, y, rim, fill, z=0.05):
    A.add(cyl(r, r, 0.05, 20), rim, M(0, y, z, pi / 2, 0, 0))
    A.add(cyl(r - 0.06, r - 0.06, 0.05, 20), fill, M(0, y, z + 0.012, pi / 2, 0, 0))


def sarrow(A, y, kind="up", s=1.0, z=0.09, col="#ffffff"):
    if kind == "up":
        plate3(A, [(-0.05 * s, y - 0.22 * s), (0.05 * s, y - 0.22 * s), (0.05 * s, y + 0.05 * s), (-0.05 * s, y + 0.05 * s)], z, z + 0.01, col)
        plate3(A, [(-0.17 * s, y + 0.05 * s), (0.17 * s, y + 0.05 * s), (0, y + 0.25 * s)], z, z + 0.01, col)
    else:
        g = 1 if kind == "right" else -1
        plate3(A, [(-0.2 * s, y - 0.05 * s), (0.05 * g * s + 0.1 * s * g, y - 0.05 * s), (0.05 * g * s + 0.1 * s * g, y + 0.05 * s), (-0.2 * s, y + 0.05 * s)] if g > 0 else
               [(0.2 * s, y - 0.05 * s), (-0.15 * s, y - 0.05 * s), (-0.15 * s, y + 0.05 * s), (0.2 * s, y + 0.05 * s)], z, z + 0.01, col)
        plate3(A, [(g * 0.1 * s, y - 0.17 * s), (g * 0.1 * s, y + 0.17 * s), (g * 0.33 * s, y)], z, z + 0.01, col)


@asset("sign_prohibit", PACK, note="biển cấm: a red-ringed white disc with a black bar on a post (QCVN 41 prohibitory, P-series); paint A = the "
       "ring, so it can be recoloured for the no-entry red disc; no lettering")
def sign_prohibit(A):
    spost(A)
    A.add(cyl(0.4, 0.4, 0.05, 20), SREDC, M(0, 2.25, 0.05, pi / 2, 0, 0), tint=1)
    A.add(cyl(0.33, 0.33, 0.05, 20), "#ffffff", M(0, 2.25, 0.062, pi / 2, 0, 0))
    plate3(A, [(-0.2, 2.2), (0.2, 2.2), (0.2, 2.3), (-0.2, 2.3)], 0.09, 0.1, "#1a1a1a")
    PLATES["sign_prohibit"] = {"face": {"center": [0, 2.25, 0.1], "size": [0.6, 0.6]}}


@asset("sign_noentry", PACK, note="cấm đi ngược chiều: a solid red disc with a white bar (QCVN 41 P.102)")
def sign_noentry(A):
    spost(A)
    A.add(cyl(0.4, 0.4, 0.05, 20), SREDC, M(0, 2.25, 0.05, pi / 2, 0, 0))
    plate3(A, [(-0.28, 2.18), (0.28, 2.18), (0.28, 2.32), (-0.28, 2.32)], 0.08, 0.09, "#ffffff")


@asset("sign_warn", PACK, note="biển cảnh báo: a yellow triangle with a red border and a black exclamation mark on a post (QCVN 41 warning, W-series)")
def sign_warn(A):
    spost(A, 2.5)
    plate3(A, [(-0.55, 1.88), (0.55, 1.88), (0, 2.88)], 0.05, 0.08, SREDC)
    plate3(A, [(-0.4, 1.97), (0.4, 1.97), (0, 2.68)], 0.08, 0.1, SYEL)
    plate3(A, [(-0.035, 2.2), (0.035, 2.2), (0.035, 2.5), (-0.035, 2.5)], 0.1, 0.11, "#1a1a1a")
    plate3(A, [(-0.04, 2.08), (0.04, 2.08), (0.04, 2.16), (-0.04, 2.16)], 0.1, 0.11, "#1a1a1a")


@asset("sign_mandatory", PACK, note="biển hiệu lệnh: a blue disc with a white arrow ahead on a post (QCVN 41 mandatory, R-series)")
def sign_mandatory(A):
    spost(A)
    A.add(cyl(0.4, 0.4, 0.05, 20), "#ffffff", M(0, 2.25, 0.05, pi / 2, 0, 0))
    A.add(cyl(0.37, 0.37, 0.05, 20), BLUE, M(0, 2.25, 0.062, pi / 2, 0, 0))
    sarrow(A, 2.25, "up", 1.5, 0.09)


@asset("sign_indicate", PACK, note="biển chỉ dẫn: a blue square with a white rim and a one-way arrow on a post (QCVN 41 indication, I-series)")
def sign_indicate(A):
    spost(A)
    plate3(A, [(-0.42, 1.83), (0.42, 1.83), (0.42, 2.67), (-0.42, 2.67)], 0.05, 0.07, "#ffffff")
    plate3(A, [(-0.37, 1.88), (0.37, 1.88), (0.37, 2.62), (-0.37, 2.62)], 0.07, 0.09, BLUE)
    sarrow(A, 2.25, "up", 1.7, 0.09)


@asset("sign_street", PACK, note="biển tên đường: a wide blue plate with a white rim on a post (QCVN 41 I.4xx street-name plate); texture slot "
       "plates.face = where the street name is drawn (a CanvasTexture quad facing +z), ~2.8 m")
def sign_street(A):
    spost(A, 2.8)
    plate3(A, [(-0.8, 2.3), (0.8, 2.3), (0.8, 2.7), (-0.8, 2.7)], 0.05, 0.08, "#ffffff")
    plate3(A, [(-0.76, 2.34), (0.76, 2.34), (0.76, 2.66), (-0.76, 2.66)], 0.08, 0.1, BLUE)
    PLATES["sign_street"] = {"face": {"center": [0, 2.5, 0.1], "size": [1.52, 0.32]}}


@asset("sign_ql", PACK, note="biển số hiệu quốc lộ (QL): a blue shield with a white rim on a post; texture slot plates.face = where the route "
       "number is drawn (a CanvasTexture quad facing +z; the shield colour is the model's), ~2.9 m")
def sign_ql(A):
    spost(A, 2.9)
    sh = [(-0.42, 2.9), (0.42, 2.9), (0.42, 2.5), (0, 2.05), (-0.42, 2.5)]
    plate3(A, sh, 0.05, 0.08, "#ffffff")
    plate3(A, [(x * 0.88, 2.5 + (y - 2.5) * 0.88) for x, y in sh], 0.08, 0.1, BLUE)
    PLATES["sign_ql"] = {"face": {"center": [0, 2.55, 0.1], "size": [0.62, 0.56]}}


@asset("sign_post_plate", PACK, note="a generic two-post street board: a blank blue plate 1.2 x 0.4 m on two posts, plates.face = the text slot, ~2.5 m")
def sign_post_plate(A):
    for x in (-0.5, 0.5):
        cyy(A, 0.03, 0.035, 2.5, x, 0, 0, "#8a8e93", 6)
    plate3(A, [(-0.64, 1.95), (0.64, 1.95), (0.64, 2.45), (-0.64, 2.45)], 0.05, 0.08, "#ffffff")
    plate3(A, [(-0.6, 1.99), (0.6, 1.99), (0.6, 2.41), (-0.6, 2.41)], 0.08, 0.1, BLUE)
    PLATES["sign_post_plate"] = {"face": {"center": [0, 2.2, 0.1], "size": [1.2, 0.42]}}


def build():
    import bpy
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    sheet_dir = args[args.index("--sheet") + 1] if "--sheet" in args else None
    bpy.ops.wm.read_factory_settings(use_empty=True)
    assets = []
    for fn, name, pack, kw in REG:  # noqa: F821
        A = Asset(name, pack, **kw)  # noqa: F821
        fn(A)
        assets.append(A)
    col = bpy.data.collections.new(PACK)
    bpy.context.scene.collection.children.link(col)
    recs = [a.build(col) for a in assets]
    tmp = os.path.join(OUT, f"_{PACK}.glb")  # noqa: F821
    raw = write_glb(recs, tmp)  # noqa: F821
    os.remove(tmp)
    gz = gzip.compress(raw, 9, mtime=0)
    with open(os.path.join(OUT, f"{PACK}.glb.gz"), "wb") as f:  # noqa: F821
        f.write(gz)
    kit_path = os.path.join(OUT, "kit.json")  # noqa: F821
    kit = json.load(open(kit_path))
    kit["packs"][PACK] = {"file": f"{PACK}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw), "assets": [r["name"] for r in recs]}
    for k in [k for k, v in kit["assets"].items() if v["pack"] == PACK]:
        del kit["assets"][k]
    for r in recs:
        e = {"pack": PACK, "size": r["size"], "min": r["min"], "verts": r["verts"], "tris": r["tri_count"], "tint": r["tint"], "note": r["note"], **({"pbr": True} if r.get("rm") else {})}
        if r["name"] in PLATES:
            e["plates"] = PLATES[r["name"]]
        if r["name"] in LIGHTS:
            e["lights"] = LIGHTS[r["name"]]
        kit["assets"][r["name"]] = e
    kit["packs"] = dict(sorted(kit["packs"].items()))
    kit["assets"] = dict(sorted(kit["assets"].items()))
    kit["total_bytes"] = sum(p["bytes"] for p in kit["packs"].values())
    with open(kit_path, "w") as f:
        json.dump(kit, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(kit)  # noqa: F821
    print(f"pack {PACK}: {len(recs)} assets, glb {len(raw)} B, gz {len(gz)} B")
    if sheet_dir:
        sheet([o for o in col.objects], sheet_dir)


build()
