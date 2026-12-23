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
from math import pi, sin, cos, hypot, atan2

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "vnkit.py")).read()
if not _src.rstrip().endswith("main()"):
    raise SystemExit("vnkit_n.py: vnkit.py no longer ends with main()")
exec(compile(_src.rstrip()[: -len("main()")], "vnkit.py", "exec"))  # noqa: S102 (our own file)
REG.clear()  # noqa: F821
_v = open(os.path.join(HERE, "vnkit_v.py")).read()
exec(compile(_v[_v.index("def sheet("): _v.index("def build():")], "vnkit_v.py:sheet", "exec"))  # noqa: S102
from vnkit_lib import bevel, xf, _signed_volume  # noqa: E402
from vnkit_trim import band_material, trim_uv, band_tile  # noqa: E402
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


def plate3(A, pts, z0, z1, col, tint=0, rough=None, metal=None):
    """A flat plate: polygon pts in the x-y plane extruded from z0 to z1 (faces +z)."""
    A.add(loft([[(x, y, z0) for x, y in pts], [(x, y, z1) for x, y in pts]]), col, tint=tint, rough=rough, metal=metal)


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
def _nt(A, w, h, l, x, y0, z, col, band, sheet, tint=0, bev=0.0, ry=0.0, proj=None, tile=None):
    tr = {"band": band, "sheet": sheet}
    if proj:
        tr["proj"] = proj
    if tile:
        tr["tile"] = tile
    A.add_trim(box(w, h, l), col, tr, M(x, y0 + h / 2, z, 0, ry, 0), tint=tint, bev=bev)


def _nm(A, w, h, l, x, y0, z, col, tint=0, bev=0.0, ry=0.0, rough=None, metal=None):
    A.add(box(w, h, l), col, M(x, y0 + h / 2, z, 0, ry, 0), tint=tint, bev=bev, rough=rough, metal=metal)


def _add_quad_uv(A, V, F, fuv, col, band, sheet, tint=0):
    if _signed_volume(V, F) < 0:
        F = [tuple(reversed(f)) for f in F]
        fuv = [list(reversed(u)) for u in fuv]
    A.add((V, F), col, tint=tint, uv=fuv, mat=band_material(band, sheet))


def _nplinth(A, w, d, h, x=0.0, z=0.0, sheet="heritage", band="be_da_cham", top_band="gach_bat_trang", col="#d8d0c0", top_col="#e8d8cc"):
    h0 = min(0.14, h * 0.35)
    hc = min(0.10, h * 0.28)
    hm = max(0.04, h - h0 - hc)
    _nt(A, w + 0.16, h0, d + 0.16, x, 0.0, z, col, band, sheet, bev=0.012)
    _nt(A, w, hm, d, x, h0, z, col, band, sheet)
    _nt(A, w + 0.10, hc - 0.02, d + 0.10, x, h0 + hm, z, col, band, sheet, bev=0.01)
    _nt(A, w - 0.04, 0.025, d - 0.04, x, h - 0.025, z, top_col, top_band, sheet)


def _nsteps(A, x, y0, z_top, z_bot, w, n=4, sheet="heritage", band="be_da_cham", col="#d8d0c0", cheek=True):
    h = y0
    if h <= 0.02:
        return
    dz = (z_bot - z_top) / n
    dy = h / n
    for i in range(n):
        sh = (n - i) * dy
        zc = z_top + (i + 0.5) * dz
        _nt(A, w, sh, abs(dz) + 0.04, x, 0.0, zc, col, band, sheet, bev=0.008)
    if cheek:
        for sx in (-1, 1):
            cx = x + sx * (w / 2 + 0.12)
            _nt(A, 0.20, h * 0.72, abs(z_bot - z_top) + 0.14, cx, 0.0, (z_top + z_bot) / 2, col, band, sheet, bev=0.012)
            _nt(A, 0.24, 0.12, 0.24, cx, h * 0.72, z_bot, col, band, sheet, bev=0.01)


def _ncol(A, x, y0, z, h, r=0.14, col="wood_lacquer_red", base_col="#d8d0c0", sheet="heritage", band="be_da_cham", seg=10):
    bh = min(0.16, h * 0.10)
    _nt(A, r * 2.5, bh * 0.6, r * 2.5, x, y0, z, base_col, band, sheet, bev=0.01)
    A.add(lathe([(r * 1.18, 0.0), (r * 1.18, bh * 0.25), (r * 0.98, bh * 0.4)], seg), "stone", M(x, y0 + bh * 0.6, z))
    sh = max(0.2, h - bh)
    A.add(lathe([(r, 0.0), (r * 1.03, sh * 0.35), (r * 0.94, sh * 0.85), (r * 0.88, sh)], seg), col, M(x, y0 + bh, z))


def _ncur_roof(A, w, d, h, y0, over=0.75, curl=0.45, ridge_curl=0.22, band="ngoi_mui_hai", sheet="heritage",
               col="#ffffff", x=0.0, z=0.0, n_x=10, n_z=4, rafters=True, ridge_band="son_thep_frieze",
               ridge_col="#ffffff", ridge_sheet=None, finial_col="gold_leaf", hp=True, tint=0, hip_wings=True, ends=None):
    """ends: the walls under the two gables (house width, wall depth, wall centre z, wall top y, colour, band, sheet[, tint]).
    Closed quad-only Vietnamese curved tiled roof (continuous UVs, exposed rafters, ridge & upturned đao corners)."""
    W_tot = w + 2.0 * over
    hd = d / 2.0 + over
    tk = 0.11
    tw, th = band_tile(band, sheet)
    tw = max(float(tw), 0.5)
    m_pts = 2 * n_z + 1

    def roof_y(sx, tz):
        ck = curl * (abs(sx) ** 2.6) if hp or curl else 0.0
        rk = ridge_curl * (abs(sx) ** 2.6) if ridge_curl else 0.0
        return y0 + ((1.0 - tz) ** 1.30) * h + ck * (tz ** 1.55) + rk * (1.0 - tz)

    V, F, fuv = [], [], []
    # Top grid: (n_x+1) x m_pts, then bottom grid: (n_x+1) x m_pts
    for layer in (0, 1):
        dy = 0.0 if layer == 0 else -tk
        for ix in range(n_x + 1):
            sx = -1.0 + 2.0 * ix / n_x
            px = x + sx * (W_tot / 2.0)
            for iz in range(-n_z, n_z + 1):
                tz = abs(iz) / n_z
                pz = z + (iz / n_z) * hd
                py = roof_y(sx, tz) + dy
                V.append((px, py, pz))

    n_top = (n_x + 1) * m_pts
    def ti(ix, k):
        return ix * m_pts + k
    def bi(ix, k):
        return n_top + ix * m_pts + k

    # Top slope quads + bottom soffit quads
    for ix in range(n_x):
        u0 = (ix / n_x) * W_tot / tw
        u1 = ((ix + 1) / n_x) * W_tot / tw
        for k in range(m_pts - 1):
            iz0 = k - n_z
            iz1 = iz0 + 1
            t0 = abs(iz0) / n_z
            t1 = abs(iz1) / n_z
            # Top face
            F.append((ti(ix, k), ti(ix + 1, k), ti(ix + 1, k + 1), ti(ix, k + 1)))
            fuv.append([trim_uv(band, u0, t0, False, sheet=sheet), trim_uv(band, u1, t0, False, sheet=sheet),
                        trim_uv(band, u1, t1, False, sheet=sheet), trim_uv(band, u0, t1, False, sheet=sheet)])
            # Bottom soffit face (reversed)
            F.append((bi(ix, k + 1), bi(ix + 1, k + 1), bi(ix + 1, k), bi(ix, k)))
            fuv.append([trim_uv(band, u0, t1, False, sheet=sheet), trim_uv(band, u1, t1, False, sheet=sheet),
                        trim_uv(band, u1, t0, False, sheet=sheet), trim_uv(band, u0, t0, False, sheet=sheet)])

    # Eave edge quads (front & back)
    for ix in range(n_x):
        u0 = (ix / n_x) * W_tot / tw
        u1 = ((ix + 1) / n_x) * W_tot / tw
        # Back eave (k=0)
        F.append((bi(ix, 0), bi(ix + 1, 0), ti(ix + 1, 0), ti(ix, 0)))
        fuv.append([trim_uv(band, u0, 1.0, False, sheet=sheet), trim_uv(band, u1, 1.0, False, sheet=sheet),
                    trim_uv(band, u1, 0.92, False, sheet=sheet), trim_uv(band, u0, 0.92, False, sheet=sheet)])
        # Front eave (k=m_pts-1)
        km = m_pts - 1
        F.append((ti(ix, km), ti(ix + 1, km), bi(ix + 1, km), bi(ix, km)))
        fuv.append([trim_uv(band, u0, 0.92, False, sheet=sheet), trim_uv(band, u1, 0.92, False, sheet=sheet),
                    trim_uv(band, u1, 1.0, False, sheet=sheet), trim_uv(band, u0, 1.0, False, sheet=sheet)])

    # Gable end quads (ix=0 and ix=n_x)
    for k in range(m_pts - 1):
        t0, t1 = abs(k - n_z) / n_z, abs(k + 1 - n_z) / n_z
        F.append((ti(0, k), ti(0, k + 1), bi(0, k + 1), bi(0, k)))
        fuv.append([trim_uv(band, 0.0, t0, False, sheet=sheet), trim_uv(band, 0.0, t1, False, sheet=sheet),
                    trim_uv(band, 0.1, t1, False, sheet=sheet), trim_uv(band, 0.1, t0, False, sheet=sheet)])
        F.append((bi(n_x, k), bi(n_x, k + 1), ti(n_x, k + 1), ti(n_x, k)))
        fuv.append([trim_uv(band, 0.0, t0, False, sheet=sheet), trim_uv(band, 0.0, t1, False, sheet=sheet),
                    trim_uv(band, 0.1, t1, False, sheet=sheet), trim_uv(band, 0.1, t0, False, sheet=sheet)])

    _add_quad_uv(A, V, F, fuv, col, band, sheet, tint=tint)

    if ends:
        gw, gd, gz, gy, gcol, gband, gsheet, *gt = ends
        zs = [z + iz / n_z * hd for iz in range(-n_z, n_z + 1)]
        zs = sorted({max(gz - gd / 2, min(gz + gd / 2, q)) for q in zs} | {gz - gd / 2, gz + gd / 2})
        for s in (-1, 1):
            under = lambda q: roof_y(s * gw / W_tot, abs(q - z) / hd) - tk + 0.03  # noqa: E731
            A.add_trim(gable_end(x + s * (gw / 2 - 0.07), zs, gy, under), gcol, {"band": gband, "sheet": gsheet}, tint=(gt or [0])[0])

    # Exposed timber rafters & eave fascia under the roof
    if rafters:
        nr = max(5, int(W_tot / 0.55))
        for i in range(nr + 1):
            rx = x - W_tot / 2 + 0.12 + (W_tot - 0.24) * i / nr
            sx = (rx - x) / (W_tot / 2.0)
            (ya, za), (yb, zb) = ((roof_y(sx, t) - tk - 0.045, t * hd) for t in (0.5, 0.97))  # (the part seen under the eave; it follows the curve)
            for sz in (-1, 1):
                A.add(box(0.055, 0.06, hypot(zb - za, yb - ya)), "wood_dark", M(rx, (ya + yb) / 2, z + sz * (za + zb) / 2, sz * atan2(ya - yb, zb - za), 0, 0))
        for ix in range(n_x):
            s0, s1 = -1.0 + 2.0 * ix / n_x, -1.0 + 2.0 * (ix + 1) / n_x
            y_0, y_1, wx = roof_y(s0, 1.0), roof_y(s1, 1.0), W_tot / n_x
            for sz in (-1, 1):
                A.add_trim(box(hypot(wx, y_1 - y_0) + 0.02, 0.08, 0.06), "#d8b494", {"band": "go_lim", "sheet": "heritage"},
                           M(x + (s0 + s1) * W_tot / 4, (y_0 + y_1) / 2 - tk - 0.03, z + sz * (hd - 0.03), 0, 0, atan2(y_1 - y_0, wx)))

    # Ornate ridge beam (bờ nóc) following ridge_curl
    for ix in range(n_x):
        sx0, sx1 = -1.0 + 2.0 * ix / n_x, -1.0 + 2.0 * (ix + 1) / n_x
        sxm = 0.5 * (sx0 + sx1)
        px0, px1 = x + sx0 * (W_tot / 2.0), x + sx1 * (W_tot / 2.0)
        py0, py1 = roof_y(sx0, 0.0), roof_y(sx1, 0.0)
        seg_w = hypot(px1 - px0, py1 - py0) + 0.04
        ang = atan2(py1 - py0, px1 - px0)
        A.add_trim(box(seg_w, 0.18, 0.22), ridge_col, {"band": ridge_band, "sheet": ridge_sheet or sheet},
                   M(0.5 * (px0 + px1), 0.5 * (py0 + py1) + 0.08, z, 0, 0, ang), bev=0.015)

    # Upturned corner đầu đao finials & ridge ends
    if curl > 0.05 and hip_wings:
        for sx in (-1, 1):
            cx0 = x + sx * (W_tot / 2.0 - 0.08)
            cy0 = roof_y(sx, 1.0)
            for sz in (-1, 1):
                cz0 = z + sz * (hd - 0.08)
                pts = [(cx0, cy0, cz0),
                       (cx0 + sx * 0.18, cy0 + curl * 0.35, cz0 + sz * 0.14),
                       (cx0 + sx * 0.28, cy0 + curl * 0.85, cz0 + sz * 0.20)]
                A.add(sweep(pts, [0.09, 0.065, 0.02], 6), finial_col)
    if ridge_curl > 0.02:
        for sx in (-1, 1):
            rx0 = x + sx * (W_tot / 2.0 - 0.05)
            ry0 = roof_y(sx, 0.0) + 0.12
            pts = [(rx0, ry0, z), (rx0 + sx * 0.18, ry0 + 0.26, z), (rx0 + sx * 0.26, ry0 + 0.54, z)]
            A.add(sweep(pts, [0.08, 0.055, 0.018], 6), finial_col)


def _ncua_buc_ban(A, x, y0, z, w, h, sheet="heritage", col="#ffffff", frame_col="wood_dark"):
    _nm(A, w + 0.12, 0.08, 0.14, x, y0, z, frame_col, bev=0.01)  # threshold ngạch cửa
    _nm(A, w + 0.12, 0.09, 0.14, x, y0 + h - 0.05, z, frame_col, bev=0.01)  # lintel
    for sx in (-1, 1):
        _nm(A, 0.08, h, 0.12, x + sx * (w / 2 + 0.02), y0, z, frame_col, bev=0.01)
    A.add_trim(box(w, h - 0.08, 0.05), col, {"band": "cua_buc_ban", "sheet": sheet, "proj": "fit"},
               M(x, y0 + (h + 0.04) / 2, z - 0.02))


def _nwin_arch(A, x, y0, z, w, h, ry=0.0, recess=0.14, shutters=True):
    """Recessed arched/framed Indochine window with two-tone night-lit glazing and optional louvered shutters."""
    m = M(x, y0, z, 0, ry, 0)
    # Stone sill & hood cornice
    A.add_trim(box(w + 0.16, 0.08, 0.16), "#ece6d8", {"band": "phao_chi_cornice", "sheet": "indochine"},
               m @ M(0, -0.02, 0.03), bev=0.01)
    A.add_trim(box(w + 0.18, 0.10, 0.16), "#ece6d8", {"band": "phao_chi_cornice", "sheet": "indochine"},
               m @ M(0, h + 0.04, 0.04), bev=0.01)
    # Recessed dark backing + two-tone glazing (lower TGLASS glows warm at night)
    A.add(box(w - 0.04, h * 0.50, 0.04), SKYGL, m @ M(0, h * 0.72, -recess))
    A.add(box(w - 0.04, h * 0.46, 0.04), TGLASS, m @ M(0, h * 0.24, -recess))
    # Mullions & timber frame
    for sx in (-1, 1):
        A.add(box(0.05, h, 0.08), "wood_dark", m @ M(sx * (w / 2 - 0.025), h / 2, -recess + 0.03))
    A.add(box(0.04, h, 0.06), "wood_dark", m @ M(0, h / 2, -recess + 0.03))
    A.add(box(w, 0.05, 0.06), "wood_dark", m @ M(0, h * 0.62, -recess + 0.03))
    if shutters:
        lw = w * 0.48
        for sx in (-1, 1):
            A.add_trim(box(lw, h - 0.04, 0.04), "#ffffff", {"band": "cua_chop_xanh", "sheet": "indochine"},
                       m @ M(sx * (w / 2 + lw / 2 + 0.03), h / 2, 0.02), bev=0.008)


def _ncross(A, x, y, z, s=1.0):
    _nm(A, 0.10 * s, 0.92 * s, 0.10 * s, x, y, z, "gold_leaf", bev=0.01)
    _nm(A, 0.52 * s, 0.10 * s, 0.10 * s, x, y + 0.48 * s, z, "gold_leaf", bev=0.01)


@asset("pagoda_gate_hall", PACK, wear=0.25, note="chùa Việt: a hall with red columns and a curved two-tier tiled roof, golden finials, a three-door "
       "tam quan gate in front and a small stupa, ~9 m")
def pagoda_gate_hall(A):
    _nplinth(A, 8.6, 6.6, 0.38)
    _nsteps(A, 0.0, 0.38, 3.25, 3.85, 2.2, 3)
    # Main sanctuary hall + engaged corner pilasters + recessed front verandah
    _nt(A, 6.8, 2.95, 4.1, 0, 0.38, -0.15, "#e8c870", "vua_voi_reu", "heritage", bev=0.02)
    _nt(A, 7.0, 0.45, 4.2, 0, 0.38, -0.15, "#ffffff", "da_ong", "heritage")
    # Verandah colonnade (4 red-lacquered lim columns on carved stone bases + tie beam + brackets)
    for x in (-3.5, -1.2, 1.2, 3.5):
        _ncol(A, x, 0.38, 2.25, 2.95, 0.15, col="wood_lacquer_red")
        _nt(A, 0.18, 0.18, 0.55, x, 3.02, 2.08, "#d4b494", "go_lim", "heritage", bev=0.01)
    _nt(A, 7.3, 0.20, 0.22, 0, 3.16, 2.25, "#d88a78", "go_lim", "heritage", bev=0.01)
    # 3 carved cửa bức bàn doors + gilded hoành phi plaque + side lattice vents
    for x in (-2.35, 0.0, 2.35):
        _ncua_buc_ban(A, x, 0.38, 1.92, 1.25, 2.15)
    _nt(A, 1.8, 0.46, 0.07, 0, 2.65, 1.96, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
    for sx in (-1, 1):
        _nt(A, 0.06, 0.9, 1.1, sx * 3.42, 1.4, -0.15, "#ffffff", "bong_gio_co", "indochine")
    # Two-tier curved Vietnamese tiled roof with cổ diêm clerestory
    _ncur_roof(A, 7.0, 4.4, 1.65, 3.33, over=0.90, curl=0.52, ridge_curl=0.22, band="ngoi_mui_hai", sheet="heritage", n_x=8, n_z=3, ends=(6.8, 4.1, -0.15, 3.31, "#e8c870", "vua_voi_reu", "heritage"))
    _nt(A, 4.6, 0.65, 3.1, 0, 4.65, -0.1, "#e8c870", "vua_voi_reu", "heritage")
    _nt(A, 4.4, 0.42, 3.16, 0, 4.76, -0.1, "#ffffff", "bong_gio_co", "indochine")
    _ncur_roof(A, 4.5, 3.0, 1.25, 5.25, over=0.72, curl=0.45, ridge_curl=0.28, band="ngoi_mui_hai", sheet="heritage", n_x=8, n_z=3, ends=(4.6, 3.1, -0.1, 5.28, "#e8c870", "vua_voi_reu", "heritage"))
    A.add(lathe([(0.24, 0), (0.16, 0.14), (0.26, 0.32), (0.12, 0.52), (0.0, 0.72)], 10), "gold_leaf", M(0, 6.62, -0.1))
    # Tam quan 3-bay entrance gate at z=5.2
    _nplinth(A, 4.4, 1.3, 0.30, 0.0, 5.2)
    for x in (-1.8, -0.8, 0.8, 1.8):
        h_p = 3.25 if abs(x) < 1.0 else 2.65
        _nt(A, 0.38, h_p, 0.38, x, 0.30, 5.2, "#e4dcc8", "vua_voi_reu", "heritage", bev=0.015)
        _nt(A, 0.46, 0.16, 0.46, x, 0.30, 5.2, "#d8d0c0", "be_da_cham", "heritage", bev=0.01)
        A.add(lathe([(0.16, 0), (0.20, 0.12), (0.08, 0.28), (0.0, 0.38)], 8), "#d8d0c0", M(x, 0.30 + h_p, 5.2))
    _nt(A, 1.65, 0.40, 0.42, 0, 3.05, 5.2, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
    _ncua_buc_ban(A, 0, 0.30, 5.2, 1.15, 2.2)
    _ncur_roof(A, 2.6, 1.05, 0.68, 3.50, over=0.42, curl=0.30, ridge_curl=0.18, band="ngoi_mui_hai", sheet="heritage", z=5.2, n_x=6, n_z=2, rafters=False)
    for sx in (-1, 1):
        _ncur_roof(A, 1.05, 0.90, 0.45, 2.95, over=0.25, curl=0.20, ridge_curl=0.10, band="ngoi_mui_hai", sheet="heritage", x=sx * 1.32, z=5.2, n_x=4, n_z=2, rafters=False)
    # 3-storey Phổ Đồng stupa (x=6.0, z=-0.5)
    _nplinth(A, 1.85, 1.85, 0.35, 6.0, -0.5)
    for k, s in enumerate((1.35, 1.10, 0.86)):
        yk = 0.35 + k * 1.25
        _nt(A, s, 0.95, s, 6.0, yk, -0.5, "#efe9dc", "vua_voi_reu", "heritage", bev=0.015)
        _nt(A, s * 0.42, 0.55, 0.08, 6.0, yk + 0.18, -0.5 + s / 2 + 0.02, "#3a2216", "cua_buc_ban_panel", "heritage")
        _ncur_roof(A, s, s, 0.42, yk + 0.95, over=0.24, curl=0.18, ridge_curl=0.0, band="ngoi_mui_hai", sheet="heritage", x=6.0, z=-0.5, n_x=4, n_z=2, rafters=False, hip_wings=False)
    A.add(lathe([(0.18, 0), (0.12, 0.25), (0.04, 0.55), (0.0, 0.72)], 8), "gold_leaf", M(6.0, 4.45, -0.5))


@asset("pagoda_small", PACK, wear=0.25, note="a small village pagoda: one hall, curved tiled roof, red doorposts, ~5 m")
def pagoda_small(A):
    _nplinth(A, 5.0, 4.0, 0.28)
    _nsteps(A, 0.0, 0.28, 1.98, 2.48, 1.5, 3)
    _nt(A, 4.1, 2.45, 2.9, 0, 0.28, -0.05, "#e8c870", "vua_voi_reu", "heritage", bev=0.015)
    _nt(A, 4.24, 0.35, 3.04, 0, 0.28, -0.05, "#ffffff", "da_ong", "heritage")
    for x in (-1.75, -0.75, 0.75, 1.75):
        _ncol(A, x, 0.28, 1.56, 2.45, 0.12, col="wood_lacquer_red")
    _nt(A, 4.1, 0.16, 0.18, 0, 2.58, 1.56, "#d88a78", "go_lim", "heritage", bev=0.01)
    _ncua_buc_ban(A, 0, 0.28, 1.42, 1.25, 1.90)
    _nt(A, 1.35, 0.38, 0.06, 0, 2.24, 1.44, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
    for sx in (-1, 1):
        _nt(A, 0.65, 0.72, 0.06, sx * 1.32, 1.25, 1.42, "#ffffff", "bong_gio_co", "indochine")
    _ncur_roof(A, 4.2, 3.0, 1.38, 2.73, over=0.74, curl=0.42, ridge_curl=0.20, band="ngoi_mui_hai", sheet="heritage", n_x=10, n_z=4, ends=(4.1, 2.9, -0.05, 2.71, "#e8c870", "vua_voi_reu", "heritage"))
    A.add(lathe([(0.18, 0), (0.12, 0.12), (0.20, 0.26), (0.08, 0.42), (0.0, 0.56)], 10), "gold_leaf", M(0, 4.25, 0))
    for sx in (-1, 1):
        _nt(A, 0.32, 0.65, 0.32, sx * 2.15, 0.28, 1.72, "#d8d0c0", "be_da_cham", "heritage", bev=0.012)
        _nt(A, 0.38, 0.24, 0.38, sx * 2.15, 0.93, 1.72, "#ffffff", "bong_gio_co", "indochine", bev=0.008)
        A.add(cone(0.28, 0.22, 4), "stone_weathered", M(sx * 2.15, 1.28, 1.72, 0, pi / 4, 0))
    A.add(lathe([(0.20, 0), (0.14, 0.24), (0.22, 0.45), (0.18, 0.56), (0.0, 0.54)], 10), "bronze", M(0, 0.28, 1.92))


@asset("khmer_vihara", PACK, wear=0.20, note="chùa Khmer: a hall under three stacked orange-red roofs, golden pointed finials at the ridge ends, a yellow "
       "wall, ~11 m")
def khmer_vihara(A):
    _nplinth(A, 9.0, 6.0, 0.55, band="be_da_cham", top_band="gach_bat_trang")
    _nt(A, 9.14, 0.22, 6.14, 0, 0.16, 0, "#ffffff", "phu_dieu_khmer_band", "highland")
    _nsteps(A, 0.0, 0.55, 2.95, 3.75, 2.0, 4, sheet="highland", band="sa_thach_cham", col="#e2d2b4")
    # Main ochre sanctuary + carved sandstone pilasters & gilt frieze
    _nt(A, 7.5, 3.35, 4.5, 0, 0.55, 0, "#f0c040", "tuong_vang_kem", "indochine", bev=0.02)
    _nt(A, 7.66, 0.26, 4.66, 0, 3.66, 0, "#ffffff", "phu_dieu_khmer_band", "highland")
    for x in (-3.45, -1.85, 1.85, 3.45):
        _ncol(A, x, 0.55, 2.42, 3.35, 0.15, col="#e0902a", base_col="#e2d2b4", sheet="highland", band="sa_thach_cham")
        _nt(A, 0.34, 0.35, 0.34, x, 3.55, 2.42, "#ffffff", "phu_dieu_khmer_band", "highland", bev=0.01)
    # Ornate Khmer portal + side arched windows with pointed gilded pediments
    _ncua_buc_ban(A, 0, 0.55, 2.28, 1.45, 2.45)
    _nt(A, 1.85, 0.45, 0.14, 0, 3.05, 2.30, "#ffffff", "phu_dieu_khmer", "highland", bev=0.01)
    A.add(cone(0.95, 0.95, 4), "gold_leaf", M(0, 3.82, 2.30, 0, pi / 4, 0, 1, 1, 0.25))
    for sx in (-1, 1):
        for z in (-1.0, 1.0):
            _nwin_arch(A, sx * 3.76, 1.55, z, 0.72, 1.35, ry=sx * pi / 2, recess=0.10, shutters=False)
            A.add(cone(0.45, 0.55, 4), "gold_leaf", M(sx * 3.80, 3.12, z, 0, sx * pi / 2, 0, 0.25, 1, 1))
        for xw in (-2.65, 2.65):
            _nwin_arch(A, xw, 1.55, 2.26, 0.72, 1.35, recess=0.10, shutters=False)
    # Three stacked Khmer steep tiled roofs with golden Naga horns & central spire
    for i, (w, d, y, rh) in enumerate([(7.6, 4.6, 3.90, 1.25), (6.0, 3.4, 5.05, 1.15), (4.2, 2.4, 6.12, 1.05)]):
        if i > 0:
            _nt(A, w + 0.1, 0.38, d + 0.1, 0, y - 0.32, 0, "#ffffff", "phu_dieu_khmer_band", "highland")
        _ncur_roof(A, w, d, rh, y, over=0.68, curl=0.0, ridge_curl=0.14, band="ngoi_khmer", sheet="highland",
                   col="#ffffff" if i != 1 else "#e8b49c", n_x=8, n_z=3, rafters=(i == 0),
                   ridge_band="phu_dieu_khmer_band", hip_wings=False, ends=(w, d, 0.0, y - 0.02, "#ffffff", "phu_dieu_khmer", "highland"))
        for sx in (-1, 1):
            for sz in (-1, 1):
                px, pz = sx * (w / 2 + 0.58), sz * (d / 2 + 0.58)
                A.add(sweep([(px, y, pz), (px + sx * 0.16, y + 0.35, pz + sz * 0.08), (px + sx * 0.10, y + 0.72, pz + sz * 0.04)],
                            [0.08, 0.055, 0.018], 6), "gold_leaf")
            rx = sx * (w / 2 + 0.62)
            A.add(sweep([(rx, y + rh + 0.12, 0), (rx + sx * 0.20, y + rh + 0.55, 0), (rx + sx * 0.14, y + rh + 1.05, 0)],
                        [0.09, 0.06, 0.015], 6), "gold_leaf")
    # Central Khmer tiered golden spire
    A.add(lathe([(0.36, 0), (0.28, 0.4), (0.20, 0.9), (0.10, 1.4), (0.0, 1.85)], 8), "gold_leaf", M(0, 7.22, 0))


@asset("cham_tower", PACK, wear=0.35, note="tháp Chăm: a kalan of three tapering brick storeys with blind niches, a lotus-bud crown and a doorway porch, ~16 m")
def cham_tower(A):
    _nplinth(A, 6.0, 6.0, 0.85, sheet="highland", band="sa_thach_cham", top_band="gach_cham", col="#d8c0a0", top_col="#ffffff")
    _nsteps(A, 0.0, 0.85, 4.15, 4.85, 1.7, 4, sheet="highland", band="sa_thach_cham", col="#d8c0a0")
    for i, (s, h) in enumerate([(4.8, 4.2), (3.7, 3.2), (2.8, 2.6)]):
        y = 0.85 + [0, 4.4, 7.8][i]
        _nt(A, s, h, s, 0, y, 0, "#ffffff", "gach_cham", "highland", bev=0.02)
        # Corbelled brick-and-sandstone cornice tier
        _nt(A, s + 0.36, 0.26, s + 0.36, 0, y + h, 0, "#e2c8a8", "sa_thach_cham", "highland", bev=0.015)
        _nt(A, s + 0.18, 0.18, s + 0.18, 0, y + h - 0.18, 0, "#d8a890", "gach_cham", "highland")
        # Pilasters + blind niche + sandstone tympanum on all 4 faces
        for k_rot in range(4):
            ang = k_rot * pi / 2
            fx, fz = sin(ang) * (s / 2), cos(ang) * (s / 2)
            for sx in (-1, 1):
                px = fx + cos(ang) * sx * (s * 0.34)
                pz = fz - sin(ang) * sx * (s * 0.34)
                _nt(A, 0.34, h * 0.88, 0.24, px, y + 0.10, pz, "#e2b8a0", "gach_cham", "highland", ry=ang, bev=0.01)
            # Blind niche arch + sandstone lintel
            _nm(A, s * 0.34, h * 0.54, 0.14, fx, y + h * 0.16, fz, "#3a2418", ry=ang)
            nx = fx + sin(ang) * 0.08
            nz = fz + cos(ang) * 0.08
            _nt(A, s * 0.42, 0.28, 0.18, nx, y + h * 0.70, nz, "#e6d2b4", "sa_thach_cham", "highland", ry=ang, bev=0.01)
        # Corner miniature Chăm spirelets (tháp góc)
        for sx in (-1, 1):
            for sz in (-1, 1):
                cx, cz = sx * (s / 2 - 0.14), sz * (s / 2 - 0.14)
                _nt(A, 0.42, 0.52, 0.42, cx, y + h + 0.26, cz, "#ffffff", "gach_cham", "highland")
                A.add(cone(0.24 * s, 0.55 * s, 4), "terracotta", M(cx, y + h + 1.04, cz, 0, pi / 4, 0))
    # Tiered brick & lotus-bud amālaka crown
    _nt(A, 2.0, 0.8, 2.0, 0, 11.55, 0, "#ffffff", "gach_cham", "highland", bev=0.02)
    A.add(lathe([(1.15, 0.0), (0.95, 0.9), (0.65, 1.9), (0.35, 2.7), (0.45, 3.0), (0.28, 3.35), (0.0, 3.65)], 8, pi / 8),
          "terracotta", M(0, 12.35, 0))
    # Front sanctuary porch (tiền sảnh at +z)
    _nt(A, 2.3, 2.75, 1.9, 0, 0.85, 3.3, "#ffffff", "gach_cham", "highland", bev=0.02)
    _nt(A, 2.55, 0.26, 2.15, 0, 3.60, 3.3, "#e6d2b4", "sa_thach_cham", "highland", bev=0.015)
    for sx in (-1, 1):
        _ncol(A, sx * 0.72, 0.85, 4.22, 2.05, 0.11, col="terracotta", base_col="#e6d2b4", sheet="highland", band="sa_thach_cham")
    _nm(A, 1.05, 1.95, 0.24, 0, 0.85, 4.18, "#241610")
    _nt(A, 1.35, 0.42, 0.28, 0, 2.80, 4.22, "#e6d2b4", "sa_thach_cham", "highland", bev=0.01)
    _nt(A, 1.9, 0.45, 1.6, 0, 3.86, 3.3, "#ffffff", "gach_cham", "highland", bev=0.02)
    _nt(A, 1.35, 0.40, 1.15, 0, 4.31, 3.3, "#e6d2b4", "sa_thach_cham", "highland", bev=0.015)
    A.add(cone(0.55, 0.75, 4), "terracotta", M(0, 5.05, 3.3, 0, pi / 4, 0))


@asset("dinh_hall", PACK, wear=0.30, note="đình làng: a wide low communal house on stilted wood columns, a huge roof with curled ridge ends, ~8 m")
def dinh_hall(A):
    _nplinth(A, 9.6, 6.6, 0.48)
    _nsteps(A, 0.0, 0.48, 3.25, 3.85, 2.6, 3)
    # Timber frame colonnade (cột cái / cột quân on stone chân tảng)
    for x in (-3.9, -1.3, 1.3, 3.9):
        for z in (-2.5, 2.5):
            _ncol(A, x, 0.48, z, 2.55, 0.16, col="wood")
            _nt(A, 0.22, 0.18, 0.65, x, 2.82, z * 0.85, "#d8b494", "go_lim", "heritage", bev=0.01)
    _nt(A, 8.8, 0.22, 0.26, 0, 2.95, 2.5, "#d8b494", "go_lim", "heritage", bev=0.01)
    # Recessed wooden hall enclosure + 5-bay carved cửa bức bàn facade
    _nt(A, 8.4, 2.48, 4.2, 0, 0.48, -0.2, "#c8a080", "go_lim", "heritage", bev=0.015)
    for x in (-2.6, -1.3, 0.0, 1.3, 2.6):
        _ncua_buc_ban(A, x, 0.48, 1.92, 1.15, 2.05)
    _nt(A, 2.4, 0.52, 0.08, 0, 2.52, 2.48, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
    # Massive sweeping dinh roof in weathered yin-yang clay tiles
    _ncur_roof(A, 8.6, 4.6, 2.65, 2.95, over=1.32, curl=0.62, ridge_curl=0.35, band="ngoi_am_duong", sheet="heritage",
               col="#a67c68", n_x=12, n_z=5, ridge_band="be_da_cham", ridge_col="#c8bdb0", finial_col="wood_dark", ends=(8.4, 4.2, -0.2, 2.94, "#c8a080", "go_lim", "heritage"))
    # Lưỡng long chầu nguyệt central solar disc ornament on ridge
    A.add(cyl(0.28, 0.28, 0.10, 12), "gold_leaf", M(0, 5.88, 0, pi / 2, 0, 0))


@asset("temple_hall", PACK, wear=0.25, note="đền / phủ / Văn Miếu hall: red walls, a double tiled roof, stone steps, two gate pillars, ~8 m")
def temple_hall(A):
    _nplinth(A, 7.0, 7.0, 0.50)
    _nsteps(A, 0.0, 0.50, 3.45, 4.05, 2.0, 3)
    # Sanctuary hall (red lime plaster + laterite dado + front timber porch)
    _nt(A, 5.0, 2.58, 3.9, 0, 0.50, -0.6, "#c9482e", "vua_voi_reu", "heritage", bev=0.015)
    _nt(A, 5.14, 0.44, 4.04, 0, 0.50, -0.6, "#ffffff", "da_ong", "heritage")
    for x in (-2.1, -0.85, 0.85, 2.1):
        _ncol(A, x, 0.50, 1.52, 2.58, 0.13, col="wood_lacquer_red")
    _ncua_buc_ban(A, 0, 0.50, 1.38, 1.55, 2.12)
    _nt(A, 1.75, 0.44, 0.08, 0, 2.65, 1.42, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
    for sx in (-1, 1):
        _nt(A, 0.72, 0.72, 0.06, sx * 1.62, 1.55, 1.37, "#ffffff", "bong_gio_co", "indochine")
    # Double-tier curved roof + cổ diêm clerestory
    _ncur_roof(A, 5.0, 4.0, 1.60, 3.08, over=0.88, curl=0.48, ridge_curl=0.22, band="ngoi_mui_hai", sheet="heritage", z=-0.6, ends=(5.0, 3.9, -0.6, 3.06, "#c9482e", "vua_voi_reu", "heritage"))
    _nt(A, 3.3, 0.58, 2.8, 0, 4.35, -0.6, "#c9482e", "vua_voi_reu", "heritage")
    _ncur_roof(A, 3.2, 2.8, 1.25, 4.92, over=0.70, curl=0.44, ridge_curl=0.26, band="ngoi_mui_hai", sheet="heritage", z=-0.6, ends=(3.3, 2.8, -0.6, 4.91, "#c9482e", "vua_voi_reu", "heritage"))
    A.add(lathe([(0.20, 0), (0.14, 0.15), (0.22, 0.30), (0.08, 0.48), (0.0, 0.65)], 10), "gold_leaf", M(0, 6.26, -0.6))
    # Twin front nghi môn / trụ biểu gate pillars (x=±2.3, z=2.9)
    for x in (-2.3, 2.3):
        _nplinth(A, 0.78, 0.78, 0.28, x, 2.9)
        _nt(A, 0.48, 3.25, 0.48, x, 0.50, 2.9, "#e6dfd0", "vua_voi_reu", "heritage", bev=0.015)
        _nt(A, 0.56, 0.22, 0.56, x, 3.55, 2.9, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
        A.add(lathe([(0.26, 0), (0.30, 0.14), (0.14, 0.34), (0.20, 0.46), (0.0, 0.64)], 10), "gold_leaf", M(x, 3.77, 2.9))
    _nt(A, 4.85, 0.38, 0.42, 0, 3.32, 2.9, "#ffffff", "son_thep_frieze", "heritage", bev=0.015)


@asset("shrine_small", PACK, wear=0.25, note="miếu / am: a tiny shrine on a stone plinth with a curved tiled roof and an offering step, ~3 m")
def shrine_small(A):
    _nplinth(A, 2.8, 2.8, 0.32)
    _nsteps(A, 0.0, 0.32, 1.35, 1.75, 1.1, 2)
    _nt(A, 2.0, 1.58, 1.6, 0, 0.32, 0, "#c9482e", "vua_voi_reu", "heritage", bev=0.015)
    _nt(A, 2.12, 0.32, 1.72, 0, 0.32, 0, "#ffffff", "da_ong", "heritage")
    for sx in (-1, 1):
        _ncol(A, sx * 0.92, 0.32, 0.86, 1.58, 0.09, col="wood_lacquer_red", seg=8)
        _nt(A, 0.14, 0.48, 1.1, sx * 1.32, 0.32, 0.2, "#ffffff", "lan_can_sat", "indochine")
        _nt(A, 0.20, 0.65, 0.20, sx * 1.32, 0.32, 1.25, "#d8d0c0", "be_da_cham", "heritage", bev=0.015)
        _nt(A, 0.26, 0.14, 0.26, sx * 1.32, 0.97, 1.25, "#ffffff", "bong_gio_co", "indochine", bev=0.01)
        A.add(lathe([(0.12, 0), (0.14, 0.08), (0.06, 0.18), (0.0, 0.24)], 8), "stone", M(sx * 1.32, 1.11, 1.25))
    _ncua_buc_ban(A, 0, 0.32, 0.82, 0.95, 1.18)
    _nt(A, 1.15, 0.26, 0.08, 0, 1.54, 0.84, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
    for sx in (-1, 1):
        _nt(A, 0.06, 0.52, 0.62, sx * 1.02, 0.85, 0.0, "#ffffff", "bong_gio_co", "indochine")
    _nt(A, 0.95, 0.10, 0.40, 0, 0.62, 1.02, "#d8d0c0", "be_da_cham", "heritage", bev=0.015)
    for sx in (-0.36, 0.36):
        _nt(A, 0.10, 0.30, 0.10, sx, 0.32, 1.02, "#d8d0c0", "be_da_cham", "heritage", bev=0.01)
    A.add(lathe([(0.12, 0), (0.09, 0.12), (0.14, 0.22), (0.0, 0.24)], 10), "bronze", M(0, 0.72, 1.02))
    _ncur_roof(A, 2.0, 1.6, 0.90, 1.90, over=0.52, curl=0.30, ridge_curl=0.14, band="ngoi_mui_hai", sheet="heritage", n_x=10, n_z=4, ends=(2.0, 1.6, 0.0, 1.88, "#c9482e", "vua_voi_reu", "heritage"))
    A.add(lathe([(0.13, 0), (0.09, 0.10), (0.14, 0.20), (0.05, 0.32), (0.0, 0.42)], 10), "brass", M(0, 2.92, 0))


@asset("family_hall", PACK, wear=0.25, note="nhà thờ họ: a clan ancestral hall, three bays, cream walls and carved doors, tiled roof, ~6 m")
def family_hall(A):
    _nplinth(A, 7.0, 4.6, 0.30)
    _nsteps(A, 0.0, 0.30, 2.25, 2.75, 1.8, 3)
    _nt(A, 6.4, 2.58, 3.6, 0, 0.30, 0, "#d9c8a0", "vua_voi_reu", "heritage", bev=0.015)
    _nt(A, 6.52, 0.42, 3.72, 0, 0.30, 0, "#ffffff", "da_ong", "heritage")
    # Engaged timber columns & 3 carved wooden bays + hoành phi plaque + circular chữ Thọ vents
    for x in (-2.95, -1.0, 1.0, 2.95):
        _ncol(A, x, 0.30, 1.86, 2.58, 0.12, col="wood")
    for x in (-1.95, 0.0, 1.95):
        _ncua_buc_ban(A, x, 0.30, 1.82, 1.28, 1.90)
    _nt(A, 1.8, 0.48, 0.08, 0, 2.30, 1.86, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
    for sx in (-1, 1):
        _nt(A, 0.06, 0.72, 0.90, sx * 3.22, 1.40, 0.0, "#ffffff", "bong_gio_co", "indochine")
    # Stepped gable side parapets (đầu đốc) + curved tile roof
    for sx in (-1, 1):
        _nt(A, 0.22, 1.65, 3.6, sx * 3.16, 2.88, 0, "#d9c8a0", "vua_voi_reu", "heritage", bev=0.01)
    _ncur_roof(A, 6.4, 3.6, 1.85, 2.88, over=0.78, curl=0.32, ridge_curl=0.16, band="ngoi_mui_hai", sheet="heritage",
               ridge_band="be_da_cham", ridge_col="#d8d0c0", finial_col="stone")
    A.add(lathe([(0.16, 0), (0.20, 0.14), (0.08, 0.30), (0.0, 0.42)], 8), "stone", M(0, 4.86, 0))


@asset("assembly_hall", PACK, wear=0.20, note="hội quán (Hoa): red walls under green glazed roofs, golden ridge, curled tips, ~8 m")
def assembly_hall(A):
    _nplinth(A, 7.2, 5.4, 0.50)
    _nsteps(A, 0.0, 0.50, 2.65, 3.25, 2.2, 3)
    _nt(A, 6.0, 2.80, 4.0, 0, 0.50, 0, "#b8322a", "vua_voi_reu", "heritage", bev=0.015)
    _nt(A, 6.14, 0.44, 4.14, 0, 0.50, 0, "#d8d0c0", "phao_chi_plinth", "indochine")
    for x in (-2.75, -1.0, 1.0, 2.75):
        _ncol(A, x, 0.50, 2.08, 2.80, 0.14, col="wood_lacquer_red")
    for x in (-1.85, 0.0, 1.85):
        _ncua_buc_ban(A, x, 0.50, 2.02, 1.15, 2.02)
    _nt(A, 1.85, 0.48, 0.08, 0, 2.68, 2.06, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
    # Hanging red lanterns under front eaves
    for lx in (-2.2, -0.9, 0.9, 2.2):
        A.add(cyl(0.015, 0.015, 0.32, 6), "brass", M(lx, 3.05, 2.48))
        A.add(sphere(0.16, 10, 6), "wood_lacquer_red", M(lx, 2.80, 2.48, 0, 0, 0, 1, 1.25, 1))
        A.add(cyl(0.08, 0.08, 0.06, 8), "brass", M(lx, 2.62, 2.48))
    # Two-tier green glazed yin-yang tile roofs with ornate gilded ridge
    _ncur_roof(A, 6.0, 4.0, 1.75, 3.30, over=0.98, curl=0.68, ridge_curl=0.30, band="ngoi_am_duong", sheet="heritage",
               col="#3f9a6e", ridge_band="son_thep_frieze", ridge_col="#ffffff", finial_col="gold_leaf", ends=(6.0, 4.0, 0.0, 3.28, "#b8322a", "vua_voi_reu", "heritage"))
    _nt(A, 3.7, 0.62, 2.7, 0, 4.72, 0, "#b8322a", "vua_voi_reu", "heritage")
    _ncur_roof(A, 3.6, 2.6, 1.30, 5.10, over=0.78, curl=0.58, ridge_curl=0.32, band="ngoi_am_duong", sheet="heritage",
               col="#3f9a6e", ridge_band="son_thep_frieze", ridge_col="#ffffff", finial_col="gold_leaf", ends=(3.7, 2.7, 0.0, 5.32, "#b8322a", "vua_voi_reu", "heritage"))
    A.add(lathe([(0.22, 0), (0.16, 0.16), (0.24, 0.30), (0.10, 0.48), (0.0, 0.65)], 10), "gold_leaf", M(0, 6.52, 0))


@asset("church_parish", PACK, wear=0.15, note="nhà thờ giáo xứ: a long nave with a front gable, a square bell tower and spire, rose window, cross, ~14 m")
def church_parish(A):
    _nplinth(A, 4.7, 8.2, 0.28, 0.0, 1.1, sheet="indochine", band="phao_chi_plinth", top_band="gach_bong")
    _nsteps(A, 0.0, 0.28, 5.65, 6.25, 1.8, 3, sheet="indochine", band="phao_chi_plinth")
    _nt(A, 4.4, 4.35, 7.4, 0, 0.28, 0.4, "#f1ece0", "tuong_vang_kem", "indochine", bev=0.015)
    _nt(A, 4.52, 0.18, 7.52, 0, 4.50, 0.4, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.01)
    for z in (-2.5, -0.5, 1.5, 3.5):
        for sx in (-1, 1):
            _nt(A, 0.24, 4.2, 0.36, sx * 2.24, 0.28, z, "#e8dfce", "phao_chi_plinth", "indochine", bev=0.015)
            _nt(A, 0.30, 0.22, 0.42, sx * 2.24, 2.2, z, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.01)
            A.add(cone(0.18, 0.45, 4), "stone", M(sx * 2.24, 4.65, z, 0, pi / 4, 0))
            if z > -2.0:
                _nwin_arch(A, sx * 2.21, 1.45, z - 0.5, 0.74, 1.85, ry=sx * pi / 2, recess=0.12, shutters=False)
                for sa in (-1, 1):
                    _nt(A, 0.46, 0.09, 0.16, sx * 2.24, 3.42, z - 0.5 + sa * 0.22, "#f2efe4", "phao_chi_cornice", "indochine", ry=sx * pi / 2)
    A.add_trim(gable(4.4, 7.6, 1.9, 0.16, y0=0), "#ffffff", {"band": "ngoi_ta_reu", "sheet": "indochine"}, M(0, 4.63, 0.4))
    _nt(A, 0.22, 0.20, 7.8, 0, 6.46, 0.4, "#d8cfc0", "phao_chi_cornice", "indochine", bev=0.01)
    for z in (-3.0, -2.0, -1.0, 0.0, 1.0, 2.0, 3.0, 3.8):
        for sx in (-1, 1):
            _nt(A, 0.18, 0.12, 0.10, sx * 2.28, 4.46, z, "#d8cfc0", "phao_chi_cornice", "indochine", bev=0.008)
    _nt(A, 1.95, 6.05, 1.95, 0, 0.28, 4.6, "#e8dfce", "tuong_vang_kem", "indochine", bev=0.015)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _nt(A, 0.26, 6.05, 0.26, sx * 0.90, 0.28, 4.6 + sz * 0.90, "#dfd5c2", "phao_chi_plinth", "indochine", bev=0.012)
            A.add(cone(0.18, 0.55, 4), "stone", M(sx * 0.92, 6.65, 4.6 + sz * 0.92, 0, pi / 4, 0))
    for y_band in (3.0, 4.7, 6.22):
        _nt(A, 2.12, 0.16, 2.12, 0, y_band, 4.6, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.01)
    _nm(A, 1.28, 2.42, 0.18, 0, 0.28, 5.52, "wood_dark", bev=0.01)
    _nt(A, 1.12, 2.28, 0.08, 0, 0.28, 5.58, "#d4b494", "go_lim", "heritage", bev=0.01)
    _nt(A, 1.48, 0.20, 0.22, 0, 2.68, 5.60, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.01)
    A.add(cyl(0.62, 0.62, 0.14, 16), "stone", M(0, 3.85, 5.58, pi / 2, 0, 0))
    A.add(cyl(0.50, 0.50, 0.16, 16), TGLASS, M(0, 3.85, 5.59, pi / 2, 0, 0))
    for k in range(6):
        A.add(box(0.035, 0.96, 0.18), "stone", M(0, 3.85, 5.60, 0, 0, k * pi / 6))
    for k_rot in range(4):
        ang = k_rot * pi / 2
        _nt(A, 0.82, 1.15, 0.10, sin(ang) * 0.96, 5.0, 4.6 + cos(ang) * 0.96, "#ffffff", "cua_chop_xanh", "indochine", ry=ang, bev=0.008)
    A.add(lathe([(0.24, 0), (0.18, 0.25), (0.14, 0.42), (0.0, 0.48)], 10), "gold_leaf", M(0, 5.15, 4.6))
    A.add(cone(1.52, 3.45, 4), "#4c565e", M(0, 8.05, 4.6, 0, pi / 4, 0))
    _ncross(A, 0, 9.75, 4.6, 1.05)


@asset("church_small", PACK, wear=0.15, note="a small parish chapel: one nave, a bell tower with a short spire, ~8 m")
def church_small(A):
    _nplinth(A, 3.2, 5.3, 0.22, 0.0, 0.1, sheet="indochine", band="phao_chi_plinth", top_band="gach_bong")
    _nsteps(A, 0.0, 0.22, 3.45, 3.85, 1.3, 3, sheet="indochine", band="phao_chi_plinth")
    _nt(A, 3.0, 2.75, 5.0, 0, 0.22, 0, "#f1ece0", "tuong_vang_kem", "indochine", bev=0.015)
    _nt(A, 3.12, 0.14, 5.12, 0, 2.86, 0, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.012)
    for sx in (-1, 1):
        for z in (-1.6, 0.0, 1.6):
            _nt(A, 0.20, 2.75, 0.26, sx * 1.52, 0.22, z, "#e8dfce", "phao_chi_plinth", "indochine", bev=0.012)
            _nt(A, 0.24, 0.16, 0.30, sx * 1.52, 1.50, z, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.01)
            A.add(cone(0.14, 0.35, 4), "stone", M(sx * 1.52, 3.14, z, 0, pi / 4, 0))
        for z in (-0.8, 0.8):
            _nwin_arch(A, sx * 1.51, 0.95, z, 0.62, 1.25, ry=sx * pi / 2, recess=0.10, shutters=False)
            for sa in (-1, 1):
                _nt(A, 0.36, 0.08, 0.12, sx * 1.54, 2.28, z + sa * 0.16, "#f2efe4", "phao_chi_cornice", "indochine", ry=sx * pi / 2, bev=0.008)
    for z in (-2.1, -1.3, -0.5, 0.3, 1.1, 1.9):
        for sx in (-1, 1):
            _nt(A, 0.14, 0.10, 0.09, sx * 1.54, 2.80, z, "#d8cfc0", "phao_chi_cornice", "indochine", bev=0.008)
    A.add_trim(gable(3.0, 5.2, 1.3, 0.12, y0=0), "#ffffff", {"band": "ngoi_ta_reu", "sheet": "indochine"}, M(0, 2.97, 0))
    _nt(A, 0.16, 0.14, 5.3, 0, 4.22, 0, "#d8cfc0", "phao_chi_cornice", "indochine", bev=0.01)
    _nt(A, 1.15, 3.98, 1.15, 0, 0.22, 2.9, "#e8dfce", "tuong_vang_kem", "indochine", bev=0.015)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _nt(A, 0.18, 3.98, 0.18, sx * 0.54, 0.22, 2.9 + sz * 0.54, "#dfd5c2", "phao_chi_plinth", "indochine", bev=0.01)
            A.add(cone(0.12, 0.32, 4), "stone", M(sx * 0.54, 4.38, 2.9 + sz * 0.54, 0, pi / 4, 0))
    for yb in (2.3, 3.0, 4.10):
        _nt(A, 1.28, 0.12, 1.28, 0, yb, 2.9, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.012)
    _nm(A, 0.92, 1.68, 0.14, 0, 0.22, 3.44, "wood_dark", bev=0.01)
    _nt(A, 0.80, 1.56, 0.08, 0, 0.22, 3.47, "#d4b494", "go_lim", "heritage", bev=0.01)
    _nt(A, 1.16, 0.14, 0.42, 0, 1.98, 3.62, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.012)
    for k_rot in range(4):
        ang = k_rot * pi / 2
        _nt(A, 0.56, 0.82, 0.08, sin(ang) * 0.58, 3.15, 2.9 + cos(ang) * 0.58, "#ffffff", "cua_chop_xanh", "indochine", ry=ang, bev=0.008)
    A.add(cyl(0.32, 0.32, 0.12, 12), "stone", M(0, 2.65, 3.47, pi / 2, 0, 0))
    A.add(cyl(0.24, 0.24, 0.14, 12), TGLASS, M(0, 2.65, 3.48, pi / 2, 0, 0))
    for k in range(4):
        A.add(box(0.03, 0.46, 0.16), "stone", M(0, 2.65, 3.49, 0, 0, k * pi / 4))
    A.add(cone(0.92, 1.80, 4), "#4c565e", M(0, 5.05, 2.9, 0, pi / 4, 0))
    _ncross(A, 0, 5.95, 2.9, 0.72)


@asset("caodai_temple", PACK, wear=0.10, note="Cao Đài temple: a cream hall with two tall towers topped by gold spires, pink bands, and the divine eye on "
       "the front, ~15 m")
def caodai_temple(A):
    _nplinth(A, 7.2, 4.4, 0.35, 0.0, 0.2, sheet="indochine", band="phao_chi_plinth", top_band="gach_bong")
    _nsteps(A, 0.0, 0.35, 2.05, 2.55, 2.0, 3, sheet="indochine", band="phao_chi_plinth")
    _nt(A, 6.8, 3.75, 3.8, 0, 0.35, 0, "#f3e3a0", "tuong_vang_kem", "indochine", bev=0.02)
    _nt(A, 7.04, 0.24, 4.04, 0, 4.00, 0, "#e07a8a", "phao_chi_cornice", "indochine", bev=0.015)
    _nt(A, 6.96, 0.56, 0.04, 0, 4.24, 1.98, "#ffffff", "lan_can_sat", "indochine")
    for x in (-1.35, 1.35):
        _ncol(A, x, 0.35, 2.02, 3.65, 0.14, col="#f3e3a0", base_col="#e07a8a", sheet="indochine", band="phao_chi_plinth")
    _nm(A, 1.55, 2.38, 0.14, 0, 0.35, 1.92, "#7a4a8a", bev=0.015)
    _nt(A, 1.35, 2.18, 0.08, 0, 0.35, 1.96, "#ffffff", "cua_buc_ban", "heritage", proj="fit")
    for sx in (-1, 1):
        _nwin_arch(A, sx * 1.95, 1.25, 1.91, 0.65, 1.35, recess=0.10, shutters=True)
        for z in (-0.8, 0.8):
            _nwin_arch(A, sx * 3.41, 1.25, z, 0.65, 1.35, ry=sx * pi / 2, recess=0.10, shutters=True)
    A.add(lathe([(1.85, 0), (1.75, 0.6), (1.25, 1.4), (0.60, 2.0), (0.0, 2.45)], 12), "#e8c24a", M(0, 4.24, 0))
    for k in range(6):
        ang = k * pi / 6
        A.add(cyl(0.06, 0.06, 2.1, 6), "gold_leaf", M(0, 5.2, 0, 0, ang, 0.55))
    A.add(lathe([(0.22, 0), (0.14, 0.35), (0.0, 0.85)], 8), "gold_leaf", M(0, 6.65, 0))
    for x in (-2.7, 2.7):
        _nt(A, 1.45, 3.25, 1.45, x, 0.35, 0.6, "#f3e3a0", "tuong_vang_kem", "indochine", bev=0.015)
        for sx in (-1, 1):
            for sz in (-1, 1):
                _nt(A, 0.20, 6.45, 0.20, x + sx * 0.66, 0.35, 0.6 + sz * 0.66, "#e07a8a", "phao_chi_plinth", "indochine", bev=0.01)
        _nt(A, 1.72, 0.24, 1.72, x, 3.55, 0.6, "#e07a8a", "phao_chi_cornice", "indochine", bev=0.012)
        for k_rot in range(4):
            ang = k_rot * pi / 2
            _nt(A, 1.66, 0.62, 0.04, x + sin(ang) * 0.83, 3.79, 0.6 + cos(ang) * 0.83, "#ffffff", "lan_can_sat", "indochine", ry=ang)
        _nt(A, 1.32, 3.05, 1.32, x, 3.79, 0.6, "#f3e3a0", "tuong_vang_kem", "indochine", bev=0.015)
        _nt(A, 1.58, 0.22, 1.58, x, 6.80, 0.6, "#e07a8a", "phao_chi_cornice", "indochine", bev=0.01)
        for k_rot in range(4):
            ang = k_rot * pi / 2
            _nt(A, 0.52, 1.10, 0.08, x + sin(ang) * 0.66, 4.55, 0.6 + cos(ang) * 0.66, "#ffffff", "cua_chop_xanh", "indochine", ry=ang)
        A.add(cone(0.95, 1.05, 8), "#e07a8a", M(x, 7.50, 0.6))
        A.add(lathe([(0.68, 0), (0.44, 1.2), (0.20, 2.5), (0.0, 3.6)], 10), "gold_leaf", M(x, 7.95, 0.6))
    A.add(cyl(0.62, 0.62, 0.14, 16), "gold_leaf", M(0, 3.32, 1.92, pi / 2, 0, 0))
    A.add(sphere(0.46, 10, 6), "#f7f7f2", M(0, 3.32, 1.96, 0, 0, 0, 1, 0.68, 0.25))
    A.add(sphere(0.18, 8, 5), "#2a3a6a", M(0, 3.32, 2.02, 0, 0, 0, 1, 1, 0.3))


@asset("mosque_small", PACK, wear=0.15, note="a small mosque: white block with a green dome and a minaret, ~9 m")
def mosque_small(A):
    _nplinth(A, 4.8, 4.8, 0.26, sheet="indochine", band="phao_chi_plinth", top_band="gach_bong")
    _nsteps(A, 0.0, 0.26, 2.35, 2.75, 1.5, 3, sheet="indochine", band="phao_chi_plinth")
    _nt(A, 4.6, 2.95, 4.6, 0, 0.26, 0, "#f4f2ea", "tuong_vang_kem", "indochine", bev=0.015)
    _nt(A, 4.74, 0.20, 4.74, 0, 3.06, 0, "#ffffff", "phao_chi_cornice", "indochine", bev=0.012)
    for x in (-1.9, -0.95, 0.0, 0.95, 1.9):
        for sz in (-1, 1):
            _nt(A, 0.42, 0.28, 0.16, x, 3.26, sz * 2.24, "#f4f2ea", "phao_chi_cornice", "indochine", bev=0.01)
            _nt(A, 0.16, 0.28, 0.42, sz * 2.24, 3.26, x, "#f4f2ea", "phao_chi_cornice", "indochine", bev=0.01)
    _nm(A, 1.32, 2.20, 0.18, 0, 0.26, 2.26, "#2f5a8a", bev=0.015)
    _nt(A, 1.15, 1.98, 0.08, 0, 0.26, 2.31, "#d4b494", "go_lim", "heritage", bev=0.01)
    for sx in (-1, 1):
        _nwin_arch(A, sx * 1.42, 0.95, 2.30, 0.72, 1.45, recess=0.10, shutters=False)
        _nt(A, 0.68, 1.35, 0.04, sx * 1.42, 0.98, 2.33, "#f4f2ea", "bong_gio_co", "indochine")
        for zw in (-1.1, 1.1):
            _nwin_arch(A, sx * 2.30, 0.95, zw, 0.72, 1.45, ry=sx * pi / 2, recess=0.10, shutters=False)
            _nt(A, 0.68, 1.35, 0.04, sx * 2.33, 0.98, zw, "#f4f2ea", "bong_gio_co", "indochine", ry=sx * pi / 2)
    _nt(A, 3.6, 0.58, 3.6, 0, 3.21, 0, "#f4f2ea", "tuong_vang_kem", "indochine", bev=0.02)
    for k_rot in range(4):
        ang = k_rot * pi / 2
        _nt(A, 1.4, 0.38, 0.06, sin(ang) * 1.81, 3.30, cos(ang) * 1.81, "#f4f2ea", "bong_gio_co", "indochine", ry=ang)
    A.add(lathe([(1.85, 0), (1.96, 0.45), (1.72, 1.05), (1.15, 1.60), (0.45, 1.95), (0.0, 2.22)], 16), "#2f8a6a", M(0, 3.78, 0))
    A.add(lathe([(0.09, 0), (0.06, 0.45), (0.14, 0.62), (0.05, 0.78), (0.0, 0.95)], 8), "gold_leaf", M(0, 5.98, 0))
    _nt(A, 0.92, 0.75, 0.92, 3.3, 0.26, 0.6, "#f4f2ea", "phao_chi_plinth", "indochine", bev=0.015)
    A.add(lathe([(0.50, 0.0), (0.44, 4.0), (0.42, 4.4)], 14), "#f4f2ea", M(3.3, 0.95, 0.6))
    A.add(cyl(0.68, 0.56, 0.22, 14), "#2f8a6a", M(3.3, 4.65, 0.6))
    _nt(A, 1.24, 0.52, 1.24, 3.3, 4.76, 0.6, "#ffffff", "lan_can_sat", "indochine")
    A.add(cyl(0.36, 0.36, 1.35, 12), "#f4f2ea", M(3.3, 5.80, 0.6))
    A.add(lathe([(0.52, 0), (0.56, 0.35), (0.35, 0.85), (0.0, 1.35)], 14), "#2f8a6a", M(3.3, 6.45, 0.6))
    A.add(cyl(0.03, 0.04, 0.55, 6), "gold_leaf", M(3.3, 7.95, 0.6))


@asset("hindu_gopuram", PACK, wear=0.25, note="a Hindu gopuram-style temple: a five-tier stepped tower on a platform with a gold finial, ~8 m")
def hindu_gopuram(A):
    _nplinth(A, 6.2, 5.2, 0.42, sheet="highland", band="sa_thach_cham", top_band="gach_cham")
    _nsteps(A, 0.0, 0.42, 2.25, 2.75, 1.4, 3, sheet="highland", band="sa_thach_cham", col="#e2d0b4")
    for i in range(5):
        s = 1.0 - i * 0.165
        y = 0.42 + i * 1.10
        w, d = 4.0 * s, 3.2 * s
        band = "phu_dieu_khmer" if i in (2, 4) else "gach_cham"
        col = "#ffffff" if i in (2, 4) else "#e8b4a0"
        _nt(A, w, 0.96, d, 0, y, 0, col, band, "highland", bev=0.015)
        _nt(A, w + 0.24, 0.16, d + 0.24, 0, y + 0.96, 0, "#e8d8b8", "sa_thach_cham", "highland", bev=0.012)
        for sx in (-1, 1):
            for sz in (-1, 1):
                _nt(A, 0.42 * s, 0.68 * s, 0.42 * s, sx * (w / 2 - 0.06), y + 0.12, sz * (d / 2 - 0.06), "#ffffff", "phu_dieu_khmer_band", "highland", bev=0.008)
                A.add(cone(0.24 * s, 0.38 * s, 4), "gold_leaf", M(sx * (w / 2 - 0.06), y + 0.12 + 0.87 * s, sz * (d / 2 - 0.06), 0, pi / 4, 0))
        for k_rot in range(4):
            ang = k_rot * pi / 2
            off = (d / 2 if k_rot % 2 == 0 else w / 2) + 0.02
            _nm(A, 0.62 * s, 0.66 * s, 0.12, sin(ang) * off, y + 0.12, cos(ang) * off, "#2a1f18", ry=ang)
            _nt(A, 0.72 * s, 0.20 * s, 0.16, sin(ang) * (off + 0.03), y + 0.78 * s, cos(ang) * (off + 0.03), "#ffffff", "phu_dieu_khmer_band", "highland", ry=ang, bev=0.008)
    _nt(A, 1.10, 0.65, 0.75, 0, 5.98, 0, "#ffffff", "ngoi_khmer", "highland", bev=0.02)
    for kx in (-0.36, 0.0, 0.36):
        A.add(lathe([(0.12, 0), (0.14, 0.22), (0.06, 0.55), (0.0, 0.88)], 8), "gold_leaf", M(kx, 6.62, 0))
    _nt(A, 1.30, 1.65, 0.65, 0, 0.42, 1.68, "#e6d2b4", "sa_thach_cham", "highland", bev=0.015)
    _nm(A, 0.85, 1.35, 0.14, 0, 0.42, 1.98, "#2a1f18")
    for x in (-2.5, 2.5):
        _nt(A, 0.74, 1.30, 0.74, x, 0.42, 1.9, "#ffffff", "gach_cham", "highland", bev=0.015)
        _nt(A, 0.84, 0.14, 0.84, x, 1.72, 1.9, "#e8d8b8", "sa_thach_cham", "highland", bev=0.01)
        A.add(cone(0.42, 0.55, 4), "terracotta", M(x, 2.12, 1.9, 0, pi / 4, 0))


@asset("lighthouse", PACK, wear=0.15, note="hải đăng: a tapering white tower with two red bands, a gallery and a glazed lantern under a red cap, ~18 m; "
       "lights.beam = the lantern")
def lighthouse(A):
    _nplinth(A, 3.4, 3.4, 0.32, sheet="indochine", band="phao_chi_plinth", top_band="phao_chi_plinth")
    _nsteps(A, 0.0, 0.32, 1.72, 2.12, 1.1, 3, sheet="indochine", band="phao_chi_plinth")
    _nt(A, 2.8, 1.4, 2.8, 0, 0.32, 0, "#c8c2b4", "phao_chi_plinth", "indochine", bev=0.02)
    _nt(A, 1.3, 1.9, 0.6, 0, 0.32, 1.48, "#dcd6c8", "phao_chi_plinth", "indochine", bev=0.015)
    _nm(A, 0.76, 1.55, 0.10, 0, 0.32, 1.76, "wood_dark", bev=0.01)
    bands = [(1.5, 4.5, "#f4f2ea"), (4.5, 7.8, "#d3262a"), (7.8, 11.4, "#f4f2ea"), (11.4, 15.0, "#d3262a")]
    for y0, y1, col in bands:
        r0 = 1.32 - (y0 - 1.5) * 0.032
        r1 = 1.32 - (y1 - 1.5) * 0.032
        A.add(lathe([(r0, y0), (r1, y1)], 20), col)
    for yw in (5.8, 9.4, 12.8):
        rw = 1.32 - (yw - 1.5) * 0.032
        A.add(cyl(rw + 0.07, rw + 0.07, 0.16, 20), "stone", M(0, yw - 0.6, 0))
        for ang in (0.0, pi):
            A.add(cyl(0.24, 0.24, 0.14, 14), "steel_dark", M(sin(ang) * (rw + 0.02), yw, cos(ang) * (rw + 0.02), pi / 2, 0, 0))
            A.add(cyl(0.18, 0.18, 0.16, 14), TGLASS, M(sin(ang) * (rw + 0.03), yw, cos(ang) * (rw + 0.03), pi / 2, 0, 0))
    A.add(lathe([(0.95, 14.55), (1.54, 14.95), (1.54, 15.18), (0.0, 15.18)], 20), "steel_dark")
    for k in range(12):
        ang = k * pi / 6
        _nm(A, 0.10, 0.40, 0.45, sin(ang) * 1.18, 14.58, cos(ang) * 1.18, "steel_dark", ry=ang, bev=0.008)
    for k in range(24):
        ang = k * pi / 12
        A.add(cyl(0.028, 0.028, 0.92, 6), "alu", M(sin(ang) * 1.45, 15.64, cos(ang) * 1.45))
    for yr in (15.62, 16.08):
        A.add(lathe([(1.48, yr - 0.025), (1.48, yr + 0.025), (1.42, yr + 0.025), (1.42, yr - 0.025)], 24), "alu")
    A.add(cyl(0.86, 0.86, 0.22, 20), "steel_dark", M(0, 15.29, 0))
    A.add(cyl(0.76, 0.76, 1.42, 20), "#d8f0f4", M(0, 16.0, 0))
    for k in range(12):
        ang = k * pi / 6
        A.add(box(0.045, 1.44, 0.075), "steel_dark", M(sin(ang) * 0.78, 16.0, cos(ang) * 0.78, 0, ang, 0))
    A.add(lathe([(1.06, 16.70), (0.98, 17.05), (0.55, 17.55), (0.12, 17.85), (0.0, 18.12)], 20), "#d3262a")
    A.add(sphere(0.12, 10, 6), "gold_leaf", M(0, 18.06, 0))
    LIGHTS["lighthouse"] = {"beam": [[0, 16.0, 0]]}


@asset("waterfall", PACK, note="thác nước: a stratified mossy rock cliff with cascading water ribs, deep turquoise pool and mist, ~7 m")
def waterfall(A):
    rnd = random.Random(21)
    bxy(A, 3.6, 5.4, 2.4, 0, 0, -2.6, "stone_weathered")
    for i in range(9):
        col = "stone_moss" if i in (1, 4, 7) else "stone_weathered"
        A.add(blob(1.3 - 0.04 * i, 7, 4), col, M(-3.1 + i * 0.78, 2.8 + rnd.uniform(-0.35, 0.35), -2.0 + rnd.uniform(-0.2, 0.2), 0, i, 0, 1.0, 1.35, 0.85))
    for i in range(4):
        A.add(blob(0.85, 6, 4), "stone_moss", M(-2.4 + i * 1.6, 0.65, -1.35, 0, i * 0.8, 0, 1.1, 0.85, 0.9))
    # Layered cascade stream & ribbed fast-water jets
    plate3(A, [(-0.95, 5.05), (0.95, 5.05), (1.28, 0.25), (-1.28, 0.25)], -1.30, -1.18, "#e6f5fa", rough=0.14)
    for ox, w in ((-0.48, 0.28), (0.05, 0.34), (0.55, 0.24)):
        A.add(cyl(w * 0.38, w * 0.52, 4.9, 6), "#f2fafc", M(ox, 2.65, -1.14, 0.06, 0, 0), rough=0.18)
    A.add(cyl(2.6, 2.6, 0.12, 16), "#3b8ba8", M(0, 0.06, 0.45), rough=0.04)  # glossy turquoise pool
    for x, z, r in ((-1.6, 0.1, 0.52), (1.5, 0.2, 0.48), (0.0, -0.7, 0.64), (-0.7, -0.4, 0.42), (0.7, -0.5, 0.44)):
        A.add(blob(r, 6, 4), "#ebf6fa", M(x, 0.32, z, 0, 0, 0, 1.35, 0.55, 1.0), rough=0.86)


@asset("martyrs_cemetery", PACK, wear=0.20, note="nghĩa trang liệt sĩ: a gate, a tall obelisk and rows of white headstones, ~8 m wide")
def martyrs_cemetery(A):
    _nplinth(A, 9.0, 8.0, 0.22, sheet="heritage", band="be_da_cham", top_band="gach_bat_trang")
    _nt(A, 1.4, 0.04, 6.2, 0, 0.21, 0.4, "#d8d0c0", "be_da_cham", "heritage")
    # Monument terrace & fluted stone obelisk (z=-2.6) + incense urn + golden star
    _nplinth(A, 2.4, 2.2, 0.35, 0.0, -2.6)
    _nt(A, 1.65, 0.42, 1.65, 0, 0.35, -2.6, "#d2cab8", "be_da_cham", "heritage", bev=0.02)
    _nt(A, 0.92, 0.35, 0.92, 0, 0.77, -2.6, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)
    A.add(loft([[(-0.34, 1.12, -2.94), (0.34, 1.12, -2.94), (0.34, 1.12, -2.26), (-0.34, 1.12, -2.26)],
                [(-0.22, 4.25, -2.82), (0.22, 4.25, -2.82), (0.22, 4.25, -2.38), (-0.22, 4.25, -2.38)]]), "stone")
    A.add(cone(0.32, 0.68, 4), "stone", M(0, 4.59, -2.6, 0, pi / 4, 0))
    A.add(cone(0.24, 0.08, 5), "gold_leaf", M(0, 3.65, -2.36, pi / 2, 0, 0))
    A.add(lathe([(0.16, 0), (0.12, 0.16), (0.20, 0.32), (0.0, 0.34)], 8), "stone", M(0, 0.35, -1.55))
    # 24 granite headstones with bases, tablets, and incense bowls
    for r in range(3):
        for k in range(9):
            if k == 4:
                continue
            x, z = -3.2 + k * 0.8, -0.8 + r * 1.3
            _nt(A, 0.50, 0.12, 0.42, x, 0.22, z, "#c8c2b4", "be_da_cham", "heritage")
            _nt(A, 0.42, 0.50, 0.24, x, 0.34, z - 0.04, "#ece8dc", "phao_chi_plinth", "indochine", bev=0.01)
            A.add(cone(0.26, 0.18, 4), "stone", M(x, 0.90, z - 0.04, 0, pi / 4, 0))
            A.add(cyl(0.06, 0.05, 0.07, 6), "terracotta", M(x, 0.37, z + 0.12))
    # Perimeter wrought-iron & stone balustrade + corner posts
    for sx in (-1, 1):
        _nt(A, 0.10, 0.62, 6.8, sx * 4.35, 0.22, 0.0, "#ffffff", "lan_can_sat", "indochine")
        _nt(A, 0.34, 0.78, 0.34, sx * 4.35, 0.22, -3.55, "#dcd6c8", "be_da_cham", "heritage", bev=0.012)
        _nt(A, 2.2, 0.62, 0.10, sx * 2.25, 0.22, 3.6, "#ffffff", "lan_can_sat", "indochine")
    _nt(A, 8.6, 0.62, 0.10, 0.0, 0.22, -3.65, "#ffffff", "lan_can_sat", "indochine")
    # Ceremonial entrance gate (z=3.6)
    for x in (-3.4, -1.1, 1.1, 3.4):
        _nt(A, 0.52, 2.05, 0.52, x, 0.22, 3.6, "#dcd6c8", "phao_chi_plinth", "indochine", bev=0.015)
        _nt(A, 0.60, 0.14, 0.60, x, 2.27, 3.6, "#e8e2d4", "phao_chi_cornice", "indochine", bev=0.01)
        A.add(lathe([(0.18, 0), (0.22, 0.12), (0.08, 0.26), (0.0, 0.36)], 8), "stone", M(x, 2.41, 3.6))
    _nt(A, 7.3, 0.34, 0.42, 0, 2.02, 3.6, "#c9482e", "vua_voi_reu", "heritage", bev=0.015)
    _nt(A, 7.42, 0.14, 0.52, 0, 2.36, 3.6, "#dcd6c8", "be_da_cham", "heritage", bev=0.01)
    _nt(A, 2.4, 0.42, 0.48, 0, 2.15, 3.6, "#ffffff", "son_thep_frieze", "heritage", bev=0.01)


@asset("royal_tomb", PACK, wear=0.30, note="lăng vua: a walled court with a stele pavilion, two mandarin statues and stone horses on a stone terrace, ~6 m")
def royal_tomb(A):
    _nplinth(A, 8.6, 8.0, 0.52)
    _nsteps(A, 0.0, 0.52, 3.85, 4.35, 2.0, 3)
    # Imperial Stele Pavilion (Nhà Bia) with 4 timber columns, turtle pedestal, black granite stele, yellow glazed roof
    _nplinth(A, 3.8, 2.8, 0.22, 0.0, 0.2, band="be_da_cham", top_band="gach_bat_trang")
    for x in (-1.6, 1.6):
        for z in (-0.6, 0.9):
            _ncol(A, x, 0.52, z, 2.38, 0.14, col="wood_lacquer_red")
    _nt(A, 3.5, 0.18, 1.8, 0, 2.75, 0.15, "#d88a78", "go_lim", "heritage")
    _nt(A, 1.25, 0.32, 0.68, 0, 0.74, 0.15, "#8a8678", "be_da_cham", "heritage", bev=0.02)
    _nm(A, 0.92, 1.92, 0.24, 0, 1.06, 0.15, "steel_dark", bev=0.02)
    _ncur_roof(A, 3.6, 2.8, 1.15, 2.90, over=0.55, curl=0.35, ridge_curl=0.18, band="ngoi_am_duong", sheet="heritage",
               col="#d9a628", z=0.15, n_x=8, n_z=3, ridge_band="son_thep_frieze", finial_col="gold_leaf",
               ends=(3.5, 1.8, 0.15, 2.88, "#d88a78", "go_lim", "heritage"))
    A.add(lathe([(0.16, 0), (0.12, 0.14), (0.18, 0.26), (0.0, 0.42)], 8), "gold_leaf", M(0, 4.20, 0.15))
    # Stone mandarin statues & horses in honour court
    for x in (-2.0, 2.0):
        _nt(A, 0.62, 0.22, 0.55, x, 0.52, 2.4, "#c8c2b4", "be_da_cham", "heritage", bev=0.01)
        A.add(lathe([(0.24, 0), (0.22, 0.7), (0.20, 1.2), (0.12, 1.35)], 8), "stone", M(x, 0.74, 2.4))
        A.add(sphere(0.17, 8, 5), "stone", M(x, 2.18, 2.4))
        _nm(A, 0.36, 0.12, 0.22, x, 2.28, 2.4, "stone", bev=0.01)
    for x in (-3.2, 3.2):
        _nt(A, 0.62, 0.20, 1.05, x, 0.52, 2.4, "#c8c2b4", "be_da_cham", "heritage", bev=0.01)
        _nm(A, 0.38, 0.48, 0.85, x, 0.95, 2.4, "stone", bev=0.03)
        for dx in (-0.12, 0.12):
            for dz in (-0.30, 0.30):
                _nm(A, 0.10, 0.32, 0.10, x + dx, 0.72, 2.4 + dz, "stone")
        _nm(A, 0.20, 0.45, 0.24, x, 1.32, 2.75, "stone", bev=0.02)
    # Rear screen wall (La Thành) with yin-yang tile coping
    _nt(A, 8.6, 1.25, 0.34, 0, 0.52, -3.7, "#d8d0c0", "vua_voi_reu", "heritage", bev=0.015)
    _nt(A, 8.76, 0.22, 0.48, 0, 1.75, -3.7, "#a67c68", "ngoi_am_duong", "heritage", bev=0.01)


@asset("flag_tower", PACK, wear=0.25, note="cột cờ: a three-step base, a tapering octagonal shaft in three stages and the red flag with a yellow star, ~24 m")
def flag_tower(A):
    # 3-step battered masonry bastion with stone copings, crenellations & arched doorways
    for i in range(3):
        s = 5.0 - i * 1.0
        y = i * 1.10
        _nt(A, s, 1.02, s, 0, y, 0, "#b89a6a", "vua_voi_reu", "heritage", bev=0.025)
        _nt(A, s + 0.16, 0.14, s + 0.16, 0, y + 0.98, 0, "#d8d0c0", "be_da_cham", "heritage", bev=0.012)
        n_m = 5 - i
        for k_rot in range(4):
            ang = k_rot * pi / 2
            for m_i in range(n_m):
                off_u = (-0.40 + 0.80 * m_i / max(1, n_m - 1)) * s
                mx = sin(ang) * (s / 2 - 0.08) + cos(ang) * off_u
                mz = cos(ang) * (s / 2 - 0.08) - sin(ang) * off_u
                _nt(A, 0.34, 0.28, 0.18, mx, y + 1.12, mz, "#c8aa7a", "vua_voi_reu", "heritage", ry=ang, bev=0.01)
            _nt(A, s * 0.42, 0.72, 0.10, sin(ang) * (s / 2 + 0.02), y + 0.05, cos(ang) * (s / 2 + 0.02), "#241a12", "cua_buc_ban_panel", "heritage", ry=ang)
    A.add(lathe([(1.04, 3.3), (0.86, 8.3)], 16, pi / 16), "#b89a6a")
    for k in range(8):
        ang = k * pi / 4
        _nt(A, 0.10, 4.95, 0.10, sin(ang) * 0.94, 3.32, cos(ang) * 0.94, "#c8ae84", "da_ong", "heritage", ry=ang, bev=0.008)
    _nm(A, 0.54, 0.98, 0.14, 0, 3.45, 0.96, "wood_dark", bev=0.015)
    _nt(A, 0.68, 0.16, 0.18, 0, 4.44, 0.98, "#d8d0c0", "be_da_cham", "heritage", bev=0.01)
    A.add(lathe([(1.34, 8.22), (1.34, 8.58)], 16, pi / 16), "stone")
    for k in range(8):
        ang = k * pi / 4
        _nm(A, 0.12, 0.36, 0.36, sin(ang) * 1.05, 7.92, cos(ang) * 1.05, "stone", ry=ang, bev=0.01)
        _nt(A, 1.02, 0.62, 0.04, sin(ang) * 1.20, 8.58, cos(ang) * 1.20, "#ffffff", "lan_can_sat", "indochine", ry=ang)
    A.add(lathe([(0.82, 8.58), (0.58, 13.1)], 16, pi / 16), "#c9a97a")
    for k in range(4):
        ang = k * pi / 2
        _nt(A, 0.36, 0.76, 0.10, sin(ang) * 0.70, 10.4, cos(ang) * 0.70, "#ffffff", "cua_chop_xanh", "indochine", ry=ang, bev=0.008)
    A.add(lathe([(0.76, 12.92), (0.76, 13.24)], 16, pi / 16), "stone")
    for k in range(8):
        ang = k * pi / 4
        _nt(A, 0.56, 0.42, 0.04, sin(ang) * 0.68, 13.24, cos(ang) * 0.68, "#ffffff", "lan_can_sat", "indochine", ry=ang)
    A.add(lathe([(0.075, 13.2), (0.045, 19.6)], 12), "alu")
    A.add(sphere(0.10, 10, 6), "gold_leaf", M(0, 19.65, 0))
    nx_f = 10
    secs = []
    for i in range(nx_f + 1):
        u = i / nx_f
        fx = 0.05 + u * 2.80
        fz = sin(u * pi * 2.0) * 0.15 * u
        secs.append([(fx, 17.0, fz - 0.025), (fx, 18.8, fz - 0.025), (fx, 18.8, fz + 0.025), (fx, 17.0, fz + 0.025)])
    A.add(loft(secs), "#d3262a")
    star_z = sin(0.5 * pi * 2.0) * 0.15 * 0.5
    for sz in (-0.04, 0.04):
        A.add(cone(0.52, 0.04, 5), "#f4d03a", M(1.45, 17.9, star_z + sz, (pi / 2 if sz > 0 else -pi / 2), 0, 0))


@asset("old_house", PACK, wear=0.30, note="nhà cổ: a raised wooden house with a hipped tiled roof, columns and carved doors, ~6 m (not in the plan, "
       "needed by the 2D old_house sprite)")
def old_house(A):
    _nplinth(A, 6.0, 4.2, 0.42)
    _nsteps(A, 0.0, 0.42, 1.95, 2.35, 1.6, 3)
    # Timber plank walls + veranda colonnade + 3-bay carved cửa bức bàn doors
    _nt(A, 5.2, 2.38, 3.3, 0, 0.42, -0.05, "#e2c8ad", "go_lim", "heritage", bev=0.015)
    _nt(A, 5.32, 0.36, 3.42, 0, 0.42, -0.05, "#ffffff", "da_ong", "heritage")
    for x in (-1.9, -0.65, 0.65, 1.9):
        _ncol(A, x, 0.42, 1.82, 2.38, 0.11, col="wood")
    _nt(A, 5.1, 0.14, 0.18, 0, 2.66, 1.82, "#d8b494", "go_lim", "heritage")
    _ncua_buc_ban(A, 0, 0.42, 1.62, 1.15, 1.85)
    for sx in (-1, 1):
        _nwin_arch(A, sx * 1.62, 1.05, 1.60, 0.65, 0.95, recess=0.10, shutters=True)
    # Hipped weathered tile roof with rafters & ridge cap
    _ncur_roof(A, 5.2, 3.4, 1.55, 2.80, over=0.88, curl=0.22, ridge_curl=0.10, band="ngoi_ta_reu", sheet="indochine",
               ridge_band="be_da_cham", ridge_sheet="heritage", ridge_col="#c8c0b0", finial_col="wood_dark", ends=(5.2, 3.3, -0.05, 2.78, "#e2c8ad", "go_lim", "heritage"))


# ======================================================== craft stations ================================================
@asset("workbench", PACK, wear=0.35, note="bàn thợ mộc: laminated hardwood workbench with mortised trestle legs, wood vise, plane, chisel & stacked planks, ~2 m")
def workbench(A):
    _nt(A, 2.0, 0.11, 0.80, 0, 0.70, 0, "#d8c0a0", "go_lim", "heritage", bev=0.01)
    for x in (-0.82, 0.82):
        for z in (-0.28, 0.28):
            _nm(A, 0.09, 0.70, 0.09, x, 0.0, z, "wood_dark", bev=0.008)
        _nm(A, 0.08, 0.09, 0.64, x, 0.20, 0, "wood_dark")
        _nm(A, 0.08, 0.08, 0.64, x, 0.62, 0, "wood_dark")
    _nm(A, 1.72, 0.06, 0.10, 0, 0.22, 0, "wood_dark")
    _nm(A, 1.50, 0.035, 0.56, 0, 0.26, 0, "wood")
    # Front woodworker vise + screw handle
    _nm(A, 0.28, 0.12, 0.06, 0.62, 0.69, 0.43, "wood_dark", bev=0.008)
    A.add(cyl(0.014, 0.014, 0.26, 6), "alu", M(0.62, 0.75, 0.48, 0, 0, pi / 2))
    # Plank being planed + hand plane + chisel
    _nm(A, 1.48, 0.045, 0.34, -0.1, 0.81, 0.05, "bamboo", bev=0.005)
    _nm(A, 0.28, 0.06, 0.09, 0.22, 0.855, 0.08, "wood_dark", bev=0.008)
    _nm(A, 0.05, 0.07, 0.02, 0.22, 0.89, 0.08, "steel", bev=0.003)
    _nm(A, 0.03, 0.025, 0.24, 0.65, 0.81, 0.15, "steel")
    _nm(A, 0.04, 0.04, 0.11, 0.65, 0.81, 0.0, "wood_dark", bev=0.006)
    for k in range(3):
        _nm(A, 1.62, 0.055, 0.22, 0, 0.0 + k * 0.06, 0.75, "bamboo" if k % 2 else "wood", bev=0.005)


@asset("basket_pile", PACK, wear=0.35, note="đống thúng sọt: woven bamboo baskets with rolled rims & stacked bamboo strips, ~1 m")
def basket_pile(A):
    for i, (x, z, y) in enumerate([(-0.4, 0, 0), (0.4, 0.05, 0), (0, -0.1, 0.38), (0.1, 0.55, 0), (-0.55, 0.5, 0)]):
        A.add_trim(lathe([(0.0, 0.01), (0.30, 0.01), (0.42, 0.18), (0.40, 0.36)], 12), "#ffffff",
                   {"band": "phen_tre", "sheet": "highland"}, M(x, y, z))
        A.add(lathe([(0.37, 0.34), (0.42, 0.34), (0.42, 0.38), (0.37, 0.38)], 12), "bamboo_old" if i % 2 else "rattan", M(x, y, z))
    for k in range(5):
        _nm(A, 0.045, 0.025, 1.2, -1.0 + k * 0.08, 0.0, 0.3, "bamboo" if k % 2 else "bamboo_old")
    _nm(A, 0.42, 0.045, 0.06, -0.84, 0.01, 0.3, "rattan")


@asset("drying_rack", PACK, wear=0.25, note="giàn phơi: lashed bamboo A-frame drying rack with hanging rice-paper/noodle sheets, ~2 m")
def drying_rack(A):
    for x in (-1.2, 1.2):
        A.add(cyl(0.032, 0.042, 2.02, 8), "bamboo", M(x, 1.01, 0))
        A.add(cyl(0.028, 0.036, 1.25, 8), "bamboo_old", M(x, 0.52, -0.40, 0.52, 0, 0))
        for y in (1.2, 1.7):
            A.add(box(0.08, 0.07, 0.08), "rattan", M(x, y, 0))
    for y in (1.2, 1.7):
        A.add(cyl(0.026, 0.026, 2.54, 8), "bamboo", M(0, y, 0, 0, 0, pi / 2))
    for k in range(10):
        x = -1.0 + k * 0.22
        y0 = 0.95 if k % 2 else 0.48
        _nm(A, 0.16, 0.72, 0.018, x, y0, 0.02, "canvas", bev=0.004)
        _nm(A, 0.18, 0.025, 0.028, x, y0 + 0.70, 0.02, "bamboo_old")


@asset("incense_fan", PACK, wear=0.2, note="bó hương xòe: fan of drying red and yellow incense sticks on a woven bamboo mat, ~2 m")
def incense_fan(A):
    _nt(A, 2.4, 0.035, 1.6, 0, 0.0, 0.2, "#ffffff", "phen_tre", "highland", bev=0.006)
    A.add(cyl(0.18, 0.22, 0.08, 12), "bamboo_old", M(0, 0.05, -0.35))
    for k in range(24):
        a = -1.25 + 2.5 * k / 23
        mx, mz = sin(a) * 0.75, cos(a) * 0.6 - 0.2
        A.add(box(0.032, 0.028, 1.22), "sign_red" if k % 3 else "sign_yellow", M(mx + sin(a) * 0.19, 0.055, mz + cos(a) * 0.19, 0, a, 0))
        A.add(box(0.024, 0.024, 0.40), "bamboo", M(mx - sin(a) * 0.58, 0.052, mz - cos(a) * 0.58, 0, a, 0))
    _nm(A, 0.24, 0.05, 0.10, 0, 0.05, -0.35, "rattan")


@asset("jar_row", PACK, wear=0.35, note="hàng chum nước mắm: five glazed fermentation jars with terracotta/wooden lids on timber sleepers, ~1 m")
def jar_row(A):
    for z in (-0.18, 0.18):
        _nm(A, 3.05, 0.04, 0.10, 0, 0.0, z, "wood_dark")
    for i in range(5):
        x = (i - 2) * 0.62
        A.add(lathe([(0.0, 0.04), (0.21, 0.04), (0.30, 0.22), (0.32, 0.52), (0.23, 0.84), (0.25, 0.89), (0.20, 0.90), (0.18, 0.85), (0, 0.85)], 14),
              "ceramic_glaze", M(x, 0, 0))
        A.add(cyl(0.265, 0.265, 0.06, 12), "terracotta" if i % 2 else "wood_weathered", M(x, 0.93, 0))
        A.add(cyl(0.04, 0.04, 0.04, 8), "wood_dark", M(x, 0.97, 0))


@asset("kiln", PACK, wear=0.45, note="lò gạch / lò gốm: brick-domed village kiln with tall chimney, arched glowing hearth & stacked bricks, ~4 m")
def kiln(A):
    _nt(A, 2.6, 0.85, 2.6, 0, 0.0, 0, "#ffffff", "gach_bat_trang", "heritage", bev=0.015)
    _nt(A, 2.74, 0.12, 2.74, 0, 0.82, 0, "#d8d0c0", "be_da_cham", "heritage", bev=0.01)
    A.add(sphere(1.38, 16, 8, y0=0), "brick", M(0, 0.88, 0))
    # Tapered chimney + brick bands + cap
    cyy(A, 0.28, 0.40, 3.15, 0.6, 0.85, -0.5, "brick", 12)
    cyy(A, 0.34, 0.34, 0.10, 0.6, 3.92, -0.5, "terracotta", 12)
    # Arched firebox surround + glowing hearth embers
    for sx in (-0.50, 0.50):
        _nm(A, 0.18, 0.72, 0.22, sx, 0.0, 1.32, "terracotta", bev=0.01)
    _nm(A, 1.18, 0.16, 0.24, 0, 0.72, 1.32, "terracotta", bev=0.012)
    _nm(A, 0.80, 0.56, 0.06, 0, 0.14, 1.31, "#ff9a3c", rough=0.40)
    # Stacked fired bricks & two clay vessels outside
    for k in range(6):
        _nm(A, 0.36, 0.18, 0.28, -1.0 + 0.4 * k, 0.0, 1.92, "terracotta", bev=0.008)
        if k % 2 == 0:
            _nm(A, 0.34, 0.16, 0.26, -1.0 + 0.4 * k, 0.18, 1.92, "brick", bev=0.008)


@asset("loom", PACK, wear=0.25, note="khung cửi: hardwood weaving loom with heddles, warp yarns, shuttle & half-woven brocade cloth, ~2 m")
def loom(A):
    for sx in (-1, 1):
        _nt(A, 0.12, 1.62, 0.12, sx * 0.9, 0.0, 0.0, "#d8b494", "go_lim", "heritage", bev=0.008)
        _nt(A, 0.11, 1.40, 0.11, sx * 0.9, 0.0, -0.72, "#d8b494", "go_lim", "heritage", bev=0.008)
        _nm(A, 0.10, 0.10, 1.64, sx * 0.9, 0.50, 0.0, "wood_dark", bev=0.006)
        _nm(A, 0.09, 0.09, 0.78, sx * 0.9, 1.48, -0.36, "wood_dark", bev=0.006)
    _nt(A, 1.92, 0.10, 0.10, 0, 1.54, -0.72, "#d8b494", "go_lim", "heritage", bev=0.006)
    _nm(A, 1.90, 0.10, 0.10, 0, 1.54, 0.0, "wood_dark", bev=0.006)
    # Cloth beam + warp roller + heddle bars
    A.add(cyl(0.06, 0.06, 1.78, 10), "wood", M(0, 0.92, 0.72, 0, 0, pi / 2))
    A.add(cyl(0.07, 0.07, 1.78, 10), "wood_dark", M(0, 0.92, -0.68, 0, 0, pi / 2))
    _nm(A, 1.70, 0.04, 0.04, 0, 1.18, -0.04, "bamboo")
    for k in range(5):
        A.add(cyl(0.005, 0.005, 0.34, 4), "rattan", M(-0.68 + k * 0.34, 1.04, -0.04))
    # Woven red fabric (front) + raw cream warp strands (back) + wooden shuttle
    _nm(A, 1.66, 0.028, 0.72, 0, 0.90, 0.38, "wood_lacquer_red", bev=0.004)
    _nm(A, 1.66, 0.032, 0.06, 0, 0.905, 0.05, "gold_leaf")
    _nm(A, 1.66, 0.02, 0.68, 0, 0.90, -0.34, "canvas")
    _nm(A, 0.24, 0.035, 0.055, 0.32, 0.935, 0.12, "wood", bev=0.01)
    # Weaver's timber bench
    _nm(A, 1.70, 0.07, 0.24, 0, 0.45, 0.88, "wood", bev=0.006)
    for sx in (-0.75, 0.75):
        _nm(A, 0.09, 0.45, 0.20, sx, 0.0, 0.88, "wood_dark")


@asset("salt_heap", PACK, wear=0.25, note="đống muối: glistening crystal salt mounds with timber wheelbarrow & bamboo rake, ~1.5 m")
def salt_heap(A):
    for x, z, r in ((-0.5, 0, 0.8), (0.55, 0.25, 0.55)):
        A.add(lathe([(r, 0), (r * 0.78, r * 0.35), (r * 0.35, r * 0.82), (0, r * 1.10)], 14), "salt_crystal", M(x, 0, z))
    # Wooden wheelbarrow
    _nm(A, 0.60, 0.22, 0.90, 1.1, 0.34, -0.5, "wood", bev=0.015)
    for sx in (-0.24, 0.24):
        A.add(box(0.05, 0.05, 1.32), "wood_dark", M(1.1 + sx, 0.36, -0.68, 0.16, 0, 0))
        _nm(A, 0.05, 0.34, 0.05, 1.1 + sx, 0.0, -0.88, "wood_dark")
    A.add(cyl(0.22, 0.22, 0.055, 12), "steel_dark", M(1.1, 0.22, -0.15, 0, 0, pi / 2))
    A.add(cyl(0.16, 0.16, 0.065, 10), "wood_dark", M(1.1, 0.22, -0.15, 0, 0, pi / 2))
    # Bamboo rake leaning on the large salt pile
    A.add(cyl(0.015, 0.018, 1.45, 6), "bamboo", M(-0.1, 0.62, 0.55, 0.45, 0, -0.3))
    _nm(A, 0.48, 0.04, 0.06, 0.12, 0.04, 0.24, "bamboo_old")


@asset("still", PACK, wear=0.35, note="nồi nấu rượu: brick stove with copper alembic dome, stainless condenser & glazed receiver jar, ~1.6 m")
def still(A):
    _nt(A, 1.0, 0.50, 0.90, 0, 0.0, 0, "#ffffff", "gach_bat_trang", "heritage", bev=0.012)
    _nm(A, 1.06, 0.06, 0.96, 0, 0.47, 0, "terracotta", bev=0.008)
    _nm(A, 0.36, 0.18, 0.18, -0.18, 0.14, 0.47, "#ff7a2a", rough=0.40)
    # Hammered copper alembic pot + swan neck
    A.add(lathe([(0.0, 0), (0.45, 0.05), (0.50, 0.45), (0.30, 0.80), (0.14, 0.98), (0.12, 1.06), (0, 1.06)], 14),
          "copper", M(0, 0.52, 0))
    A.add(sweep([(0, 1.54, 0), (0.28, 1.62, 0), (0.65, 1.42, 0), (0.98, 0.96, 0)], 0.036, 8), "copper")
    # Inox condenser cylinder + receiver ceramic jar
    A.add_trim(cyl(0.18, 0.18, 0.52, 12), "#ffffff", {"band": "inox", "sheet": "modern"}, M(0.98, 0.72, 0))
    A.add(lathe([(0.0, 0), (0.20, 0), (0.22, 0.28), (0.12, 0.44), (0.14, 0.47), (0, 0.45)], 12), "ceramic_glaze", M(1.0, 0, 0))


@asset("stone_block", PACK, wear=0.35, note="đá mỹ nghệ: quarried granite blocks, carved plinth slab, steel chisel & wood mallet, ~1.5 m")
def stone_block(A):
    rnd = random.Random(31)
    for x, z, w, h in ((-0.5, 0, 0.7, 0.55), (0.4, 0.1, 0.8, 0.8), (0.0, -0.7, 0.9, 0.35)):
        _nt(A, w, h, w * 0.9, x, 0.0, z, "#c8c2b6", "be_da_cham", "heritage", bev=0.03, ry=rnd.uniform(-0.3, 0.3))
    _nplinth(A, 0.90, 0.50, 0.18, x=-0.8, z=0.8)
    _nm(A, 0.04, 0.04, 0.35, -0.5, 0.18, 0.85, "steel", bev=0.005)
    A.add(cyl(0.05, 0.05, 0.12, 8), "wood_dark", M(-0.92, 0.24, 0.82, pi / 2, 0.4, 0))
    A.add(cyl(0.015, 0.015, 0.26, 6), "wood", M(-0.80, 0.24, 0.82, 0, 0.4, pi / 2))


@asset("anvil", PACK, wear=0.45, note="lò rèn / đe: forged steel London-pattern anvil on banded timber stump, glowing brick forge, hammer & tongs, ~1.2 m")
def anvil(A):
    # Timber stump + iron hoop
    cyy(A, 0.30, 0.34, 0.55, 0, 0.0, 0, "wood_dark", 12)
    cyy(A, 0.315, 0.315, 0.05, 0, 0.44, 0, "steel_dark", 12)
    # Forged steel anvil (base feet, waist, table, heel, hardy hole, tapered horn)
    _nm(A, 0.68, 0.08, 0.32, 0, 0.55, 0, "steel_dark", bev=0.015)
    _nm(A, 0.42, 0.12, 0.22, 0, 0.62, 0, "steel_dark", bev=0.015)
    _nm(A, 0.72, 0.10, 0.26, -0.04, 0.72, 0, "steel", bev=0.012)
    A.add(cone(0.11, 0.46, 10), "steel", M(0.46, 0.76, 0, 0, 0, -pi / 2))
    # Glowing iron bar + forge hearth + coals + smith hammer
    _nm(A, 0.44, 0.035, 0.09, 0.08, 0.82, 0, "#ff7a2a", rough=0.36)
    _nt(A, 1.0, 0.58, 0.80, -1.2, 0.0, 0.1, "#ffffff", "gach_bat_trang", "heritage", bev=0.015)
    _nm(A, 0.74, 0.10, 0.54, -1.2, 0.58, 0.1, "#ff9a3c", rough=0.40)
    _nm(A, 0.035, 0.035, 0.46, 0.9, 0.0, 0.6, "wood")
    _nm(A, 0.14, 0.065, 0.065, 0.9, 0.02, 0.82, "steel_dark", bev=0.008)


# ======================================================== effects =======================================================
@asset("fx_smoke_column", PACK, note="a tall grey smoke column of stacked swirling puffs widening and lightening upward, ~30 m")
def fx_smoke_column(A):
    rnd = random.Random(41)
    for i in range(14):
        t = i / 13
        r = 1.0 + 4.2 * t
        c = [round(0.32 + 0.36 * t, 2)] * 3
        col = "#" + "".join(f"{int(v * 255):02x}" for v in c)
        dx = rnd.uniform(-0.7, 0.7) + 3.2 * t * t
        dz = rnd.uniform(-0.7, 0.7) + 0.8 * sin(i * 0.7)
        A.add(blob(r, 7, 4), col, M(dx, 1.4 + i * 2.1, dz, 0, i * 0.9, 0, 1.0, 0.78, 1.05), rough=0.92)


@asset("reef_coral_patch", PACK, note="san hô: sandy reef patch with branching staghorn antlers, brain coral domes & plate corals, ~2.5 m")
def reef_coral_patch(A):
    rnd = random.Random(27)
    A.add(lathe([(1.45, 0.0), (1.35, 0.09), (0.0, 0.12)], 14), "#cab88c", rough=0.94)
    cols = ["#e0507a", "#f09a3a", "#9e5acb", "#e8c84a"]
    for k in range(6):  # branching staghorn coral clusters
        a = 6.283 * k / 6 + 0.2
        r = 0.55 + 0.22 * (k % 2)
        bx, bz = sin(a) * r, cos(a) * r
        c = cols[k % 4]
        stem_top = (bx + sin(a) * 0.12, 0.52, bz + cos(a) * 0.12)
        A.add(sweep([(bx, 0.08, bz), stem_top], [0.055, 0.038], 6), c, rough=0.62)
        for j in range(3):
            fa = a + (j - 1) * 0.85
            tip = (stem_top[0] + sin(fa) * 0.22, stem_top[1] + 0.28 + 0.06 * (j % 2), stem_top[2] + cos(fa) * 0.22)
            A.add(sweep([stem_top, tip], [0.036, 0.014], 5), c, rough=0.62)
    # Brain coral hemispheres & layered table coral discs
    A.add(blob(0.38, 8, 5), "#f0a0b0", M(0.1, 0.22, 0.0, 0, 0.4, 0, 1.0, 0.72, 1.0), rough=0.66)
    A.add(blob(0.28, 7, 4), "#9e5acb", M(-0.68, 0.18, 0.58, 0, 1.1, 0, 1.0, 0.75, 1.0), rough=0.66)
    for px, pz, py, pr in ((0.45, -0.55, 0.28, 0.34), (-0.42, -0.65, 0.22, 0.26)):
        A.add(cyl(0.05, 0.07, py, 6), "#e88a68", M(px, py * 0.5, pz), rough=0.66)
        A.add(lathe([(0.0, 0.0), (pr * 0.6, 0.02), (pr, 0.045), (0.0, 0.03)], 10), "#f09a3a", M(px, py, pz, rnd.uniform(-0.1, 0.1), 0, rnd.uniform(-0.1, 0.1)), rough=0.62)


@asset("seagrass_tuft", PACK, ao_r=0.3, note="cỏ biển: a tuft of 12 long green blades, ~1 m")
def seagrass_tuft(A):
    rnd = random.Random(22)
    for i in range(12):
        a = rnd.uniform(0, 6.28)
        h = rnd.uniform(0.6, 1.1)
        A.add(box(0.05, h, 0.012), ["#3f9a52", "#58b06a"][i % 2], M(sin(a) * 0.15, h / 2, cos(a) * 0.15, sin(a) * 0.25, a, cos(a) * 0.25))


# ======================================================== road signs (QCVN 41:2019) =====================================
def spost(A, h=2.6, clamp_y=2.25, striped=True):
    cyy(A, 0.12, 0.14, 0.06, 0, 0.0, 0, "concrete", 10)
    A.add(cyl(0.075, 0.075, 0.025, 8), "steel_dark", M(0, 0.065, 0))
    if striped:
        y = 0.08
        top_stripe = min(h - 0.45, clamp_y - 0.35)
        band = 0.25
        idx = 0
        while y < top_stripe:
            bh = min(band, top_stripe - y)
            col = "sign_red" if (idx % 2 == 0) else "sign_white"
            cyy(A, 0.036, 0.038, bh, 0, y, 0, col, 10)
            y += bh
            idx += 1
        if h > y:
            cyy(A, 0.035, 0.037, h - y, 0, y, 0, "galv", 10)
    else:
        cyy(A, 0.034, 0.038, h, 0, 0.0, 0, "galv", 10)
    cyy(A, 0.04, 0.04, 0.03, 0, h - 0.015, 0, "steel_dark", 10)
    # Mounting channel & U-clamps behind the sign plate (kept behind z <= 0.03)
    bxy(A, 0.09, 0.045, 0.035, 0, clamp_y + 0.14, 0.018, "steel_dark")
    bxy(A, 0.09, 0.045, 0.035, 0, clamp_y - 0.14, 0.018, "steel_dark")


def sdisc(A, r, y, rim, fill, z=0.045):
    A.add(cyl(r + 0.01, r + 0.01, 0.014, 22), "alu", M(0, y, z - 0.018, pi / 2, 0, 0))
    A.add(cyl(r, r, 0.045, 22), rim, M(0, y, z, pi / 2, 0, 0))
    A.add(cyl(r - 0.055, r - 0.055, 0.045, 22), fill, M(0, y, z + 0.010, pi / 2, 0, 0))


def sarrow(A, y, kind="up", s=1.0, z=0.075, col="sign_white"):
    if kind == "up":
        plate3(A, [(-0.045 * s, y - 0.19 * s), (0.045 * s, y - 0.19 * s), (0.045 * s, y + 0.04 * s), (-0.045 * s, y + 0.04 * s)], z, z + 0.01, col)
        plate3(A, [(-0.14 * s, y + 0.04 * s), (0.14 * s, y + 0.04 * s), (0, y + 0.21 * s)], z, z + 0.01, col)
    else:
        g = 1 if kind == "right" else -1
        plate3(A, [(-0.18 * s, y - 0.045 * s), (0.045 * g * s + 0.08 * s * g, y - 0.045 * s), (0.045 * g * s + 0.08 * s * g, y + 0.045 * s), (-0.18 * s, y + 0.045 * s)] if g > 0 else
               [(0.18 * s, y - 0.045 * s), (-0.125 * s, y - 0.045 * s), (-0.125 * s, y + 0.045 * s), (0.18 * s, y + 0.045 * s)], z, z + 0.01, col)
        plate3(A, [(g * 0.08 * s, y - 0.14 * s), (g * 0.08 * s, y + 0.14 * s), (g * 0.28 * s, y)], z, z + 0.01, col)


@asset("sign_prohibit", PACK, wear=0.15, note="biển cấm: QCVN 41 0.70 m red-ringed white disc on red-white striped post (P-series); paint A = ring")
def sign_prohibit(A):
    spost(A, striped=True)
    A.add(cyl(0.36, 0.36, 0.014, 22), "alu", M(0, 2.25, 0.026, pi / 2, 0, 0))
    A.add(cyl(0.35, 0.35, 0.04, 22), "sign_red", M(0, 2.25, 0.042, pi / 2, 0, 0), tint=1)
    A.add(cyl(0.28, 0.28, 0.04, 22), "sign_white", M(0, 2.25, 0.052, pi / 2, 0, 0))
    plate3(A, [(-0.16, 2.21), (0.16, 2.21), (0.16, 2.29), (-0.16, 2.29)], 0.072, 0.08, "plastic_black")
    PLATES["sign_prohibit"] = {"face": {"center": [0, 2.25, 0.082], "size": [0.54, 0.54]}}


@asset("sign_noentry", PACK, wear=0.15, note="cấm đi ngược chiều: QCVN 41 P.102 0.70 m solid red disc with white bar on striped post")
def sign_noentry(A):
    spost(A, striped=True)
    A.add(cyl(0.36, 0.36, 0.014, 22), "alu", M(0, 2.25, 0.026, pi / 2, 0, 0))
    A.add(cyl(0.35, 0.35, 0.04, 22), "sign_red", M(0, 2.25, 0.042, pi / 2, 0, 0))
    plate3(A, [(-0.24, 2.19), (0.24, 2.19), (0.24, 2.31), (-0.24, 2.31)], 0.062, 0.072, "sign_white")


@asset("sign_warn", PACK, wear=0.15, note="biển cảnh báo: QCVN 41 W-series 0.70 m equilateral yellow triangle with red rim on striped post")
def sign_warn(A):
    spost(A, 2.5, clamp_y=2.22, striped=True)
    plate3(A, [(-0.36, 1.97), (0.36, 1.97), (0, 2.60)], 0.028, 0.042, "alu")
    plate3(A, [(-0.35, 1.98), (0.35, 1.98), (0, 2.59)], 0.042, 0.065, "sign_red")
    plate3(A, [(-0.26, 2.04), (0.26, 2.04), (0, 2.48)], 0.065, 0.080, "sign_yellow")
    plate3(A, [(-0.025, 2.18), (0.025, 2.18), (0.025, 2.38), (-0.025, 2.38)], 0.080, 0.088, "plastic_black")
    plate3(A, [(-0.028, 2.10), (0.028, 2.10), (0.028, 2.15), (-0.028, 2.15)], 0.080, 0.088, "plastic_black")


@asset("sign_mandatory", PACK, wear=0.15, note="biển hiệu lệnh: QCVN 41 R-series 0.70 m blue disc with white arrow on striped post")
def sign_mandatory(A):
    spost(A, striped=True)
    A.add(cyl(0.36, 0.36, 0.014, 22), "alu", M(0, 2.25, 0.026, pi / 2, 0, 0))
    A.add(cyl(0.35, 0.35, 0.04, 22), "sign_white", M(0, 2.25, 0.042, pi / 2, 0, 0))
    A.add(cyl(0.32, 0.32, 0.04, 22), "sign_blue", M(0, 2.25, 0.052, pi / 2, 0, 0))
    sarrow(A, 2.25, "up", 1.3, 0.072, "sign_white")


@asset("sign_indicate", PACK, wear=0.15, note="biển chỉ dẫn: QCVN 41 I-series 0.70 m blue square with white rim on striped post")
def sign_indicate(A):
    spost(A, striped=True)
    plate3(A, [(-0.36, 1.89), (0.36, 1.89), (0.36, 2.61), (-0.36, 2.61)], 0.028, 0.042, "alu")
    plate3(A, [(-0.35, 1.90), (0.35, 1.90), (0.35, 2.60), (-0.35, 2.60)], 0.042, 0.058, "sign_white")
    plate3(A, [(-0.31, 1.94), (0.31, 1.94), (0.31, 2.56), (-0.31, 2.56)], 0.058, 0.072, "sign_blue")
    sarrow(A, 2.25, "up", 1.4, 0.072, "sign_white")


@asset("sign_street", PACK, wear=0.15, note="biển tên đường: QCVN 41 I.4xx 0.90 x 0.30 m blue street-name plate on sleek corner post")
def sign_street(A):
    spost(A, 2.75, clamp_y=2.55, striped=False)
    plate3(A, [(-0.46, 2.39), (0.46, 2.39), (0.46, 2.71), (-0.46, 2.71)], 0.025, 0.040, "alu")
    plate3(A, [(-0.45, 2.40), (0.45, 2.40), (0.45, 2.70), (-0.45, 2.70)], 0.040, 0.055, "sign_white")
    plate3(A, [(-0.42, 2.43), (0.42, 2.43), (0.42, 2.67), (-0.42, 2.67)], 0.055, 0.068, "sign_blue")
    PLATES["sign_street"] = {"face": {"center": [0, 2.55, 0.07], "size": [0.84, 0.24]}}


@asset("sign_ql", PACK, wear=0.15, note="biển số hiệu quốc lộ (QL): blue shield with white rim on striped post, ~2.9 m")
def sign_ql(A):
    spost(A, 2.9, clamp_y=2.55, striped=True)
    sh = [(-0.36, 2.86), (0.36, 2.86), (0.36, 2.50), (0, 2.12), (-0.36, 2.50)]
    plate3(A, sh, 0.028, 0.042, "alu")
    plate3(A, sh, 0.042, 0.062, "sign_white")
    plate3(A, [(x * 0.88, 2.5 + (y - 2.5) * 0.88) for x, y in sh], 0.062, 0.075, "sign_blue")
    PLATES["sign_ql"] = {"face": {"center": [0, 2.54, 0.078], "size": [0.54, 0.48]}}


@asset("sign_post_plate", PACK, wear=0.15, note="a long urban street-name board 1.0 x 0.34 m on double post, plates.face = text slot")
def sign_post_plate(A):
    for x in (-0.36, 0.36):
        cyy(A, 0.11, 0.12, 0.05, x, 0.0, 0, "concrete", 8)
        cyy(A, 0.028, 0.032, 2.65, x, 0.0, 0, "galv", 8)
        bxy(A, 0.08, 0.045, 0.035, x, 2.48, 0.018, "steel_dark")
    plate3(A, [(-0.54, 2.33), (0.54, 2.33), (0.54, 2.71), (-0.54, 2.71)], 0.025, 0.040, "alu")
    plate3(A, [(-0.53, 2.34), (0.53, 2.34), (0.53, 2.70), (-0.53, 2.70)], 0.040, 0.055, "sign_white")
    plate3(A, [(-0.49, 2.38), (0.49, 2.38), (0.49, 2.66), (-0.49, 2.66)], 0.055, 0.068, "sign_blue")
    PLATES["sign_post_plate"] = {"face": {"center": [0, 2.52, 0.07], "size": [0.98, 0.28]}}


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
    tmp = os.path.join(OUT, f"_{PACK}.glb")  # noqa: F821
    raw = write_glb(recs, tmp, **trim_glb_resources(recs))  # noqa: F821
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
        is_pbr = bool(r.get("rm")) or any(pr.get("material") is not None for pr in r.get("primitives") or ()) or r.get("material") is not None
        e = {"pack": PACK, "size": r["size"], "min": r["min"], "verts": r["verts"], "tris": r["tri_count"], "tint": r["tint"], "note": r["note"], **({"pbr": True} if is_pbr else {})}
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
