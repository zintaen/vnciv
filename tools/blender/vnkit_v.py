"""Phase V: the role-play kit's "vehicles2" pack (regional and cultural vehicles, boats, cable-car cabins, a pack horse).

    blender -b --factory-startup -P tools/blender/vnkit_v.py                 # → web/assets/game/vehicles2.glb.gz + kit.json
    blender -b --factory-startup -P tools/blender/vnkit_v.py -- --sheet DIR  # also a 3/4 render of every model in DIR

Reuses vnkit.py's helpers (wheel, rider, scooter_body, veh_underbone, hull, legs4, …): its text is executed here
without its final main() call and its registry is emptied, so only this file's models are built. Same conventions as
vnkit.py: metres, facing +z, origin on the ground (cable-car cabins: the grip on the cable, the cabin hangs below),
COLOR_0 = colour × baked AO, alpha = tint code / 2 (1 = paint A, 2 = paint B). Every model is original work made in
code; no brand colours, liveries or logos (ride-hail and delivery jackets and boxes take a plain paint B).

kit.json: only the "vehicles2" pack entry and its assets are replaced (other packs are kept). Each vehicles2 asset also
carries "lights": {head: [[x, y, z]…], tail: […], left: […], right: […]} in model metres (the 3D getter
web/js/ext/game/vehicles_v.js places night glows and blinking indicators there). The pack is not in kit.json "core":
nothing loads it until phase S / G5d asks (see docs/DATA_CONTRACTS.md "Vehicles v2"). Note: a bare `vnkit.py` run (no
pack list) rewrites kit.json from scratch; run this script again afterwards.
"""
import gzip
import json
import os
import sys
from math import pi, sin, cos

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "vnkit.py")).read()
if not _src.rstrip().endswith("main()"):
    raise SystemExit("vnkit_v.py: vnkit.py no longer ends with main()")
exec(compile(_src.rstrip()[: -len("main()")], "vnkit.py", "exec"))  # noqa: S102 (our own file)
REG.clear()  # noqa: F821 (from vnkit.py)
PACK = "vehicles2"
LIGHTS = {}


def _graft(A, sub, m):
    """Add the faces of a sub-asset under matrix m (colours, tints, UVs, trim materials, PBR kept)."""
    from mathutils import Vector
    o = len(A.V)
    for L, v in ((sub.UV, None), (sub.FL, 0.0), (sub.NN, None)):
        L.extend([v] * (len(sub.V) - len(L)))
    for L, v in ((A.UV, None), (A.FL, 0.0), (A.NN, None)):
        L.extend([v] * (o - len(L)))
    sub.fuv.extend([None] * (len(sub.F) - len(sub.fuv)))
    sub.fmat.extend([None] * (len(sub.F) - len(sub.fmat)))
    A.fuv.extend([None] * (len(A.F) - len(A.fuv)))
    A.fmat.extend([None] * (len(A.F) - len(A.fmat)))
    A.V.extend(tuple(m @ Vector(v)) for v in sub.V)
    A.UV.extend(sub.UV)
    A.FL.extend(sub.FL)
    nm = m.to_3x3()
    A.NN.extend(tuple((nm @ Vector(n)).normalized()) if n is not None else None for n in sub.NN)
    if getattr(sub, "has_uv", False):
        A.has_uv = True
    if getattr(sub, "has_trim", False):
        A.has_trim = True
    if getattr(sub, "pbr", False):
        A.pbr = True
    for f, c, t, fl, fuv, fm in zip(sub.F, sub.fc, sub.ft, sub.ff, sub.fuv, sub.fmat):
        A.F.append(tuple(i + o for i in f))
        A.fc.append(c); A.ft.append(t); A.ff.append(fl)
        A.fuv.append(fuv); A.fmat.append(fm)


def lit(name, head, tail, half):
    """Lamp anchors: head / tail lists of (x, y, z); indicators at ±half on the outermost head and tail lamps."""
    hy, hz = head[0][1], head[0][2]
    ty, tz = tail[0][1], tail[0][2]
    LIGHTS[name] = {"head": [list(p) for p in head], "tail": [list(p) for p in tail],
                    "left": [[half, hy, hz], [half, ty, tz]], "right": [[-half, hy, hz], [-half, ty, tz]]}


BIKE_L = ([(0, 0.86, 0.68)], [(0, 0.64, -0.9)], 0.22)  # scooter_body lamps (L = 1.85)


def lamps(A, head, tail):
    for p in head:
        A.add(sphere(0.07, 8, 5), "#fff3c4", M(*p, 0, 0, 0, 1, 0.8, 0.6))
    for p in tail:
        A.add(box(0.14, 0.06, 0.04), "#b8322a", M(*p))


# ======================================================== road =========================================================
@asset("veh_congnong", PACK, note="xe công nông: exposed engine, flywheel and radiator on two small front wheels, tiller "
       "handles, an open bed of sacks on two big wheels; paint A = engine, paint B = driver's shirt")
def veh_congnong(A):
    for sx in (1, -1):
        wheel(A, sx * 0.38, 0.28, 1.45, 0.28, 0.14)  # noqa: F821
        wheel(A, sx * 0.68, 0.4, -1.0, 0.4, 0.2, 12)  # noqa: F821
        A.add(box(0.08, 0.1, 2.8), "#3a3d42", M(sx * 0.33, 0.5, 0.15))
        A.add(cyl(0.02, 0.02, 1.0, 5), DARK, M(sx * 0.25, 1.0, 0.75, pi / 2 - 0.18, 0, 0))  # noqa: F821 tillers
    A.add(box(0.48, 0.42, 0.75), W, M(0, 0.72, 1.35), tint=1, bev=0.03)  # noqa: F821 engine
    A.add(box(0.52, 0.5, 0.22), "#2a2622", M(0, 0.82, 1.78), bev=0.02)                        # radiator
    for i in range(6):
        A.add(box(0.5, 0.02, 0.23), "#55595e", M(0, 0.62 + i * 0.07, 1.8))
    A.add(cyl(0.16, 0.16, 0.36, 10), W, M(0, 1.12, 1.62, 0, 0, pi / 2), tint=1)  # noqa: F821 water tank
    A.add(cyl(0.28, 0.28, 0.06, 14), "#c8392e", M(0.3, 0.78, 1.3, 0, 0, pi / 2))               # flywheel
    A.add(cyl(0.035, 0.035, 0.6, 6), "#3a3d42", M(-0.16, 1.2, 1.2))                             # exhaust
    A.add(box(1.36, 0.08, 2.0), "#8a5a2e", M(0, 0.82, -0.8))
    for sx in (1, -1):
        A.add(box(0.05, 0.34, 2.0), "#6a4426", M(sx * 0.66, 1.0, -0.8))
    A.add(box(1.36, 0.34, 0.05), "#6a4426", M(0, 1.0, -1.78))
    for i, (x, z) in enumerate([(0.3, -0.35), (-0.3, -0.35), (0.3, -0.95), (-0.3, -0.95), (0.3, -1.45), (-0.3, -1.45)]):
        A.add(capsule(0.2, 0.3, 8, 4), ["#e2d6b4", "#d8c9a0", "#c9b88a"][i % 3], M(x, 1.05, z, pi / 2, 0, 0, 1, 0.8, 1))
    mh_rider(A, 0.15, 0.86, reach=0.45, bar_y=1.0, lean=0.05, hat="nonla")  # noqa: F821
    head = [(0, 0.95, 1.92)]
    lamps(A, head, [(0.5, 0.95, -1.8), (-0.5, 0.95, -1.8)])
    lit("veh_congnong", head, [(0.5, 0.95, -1.8), (-0.5, 0.95, -1.8)], 0.55)


@asset("veh_bagac", PACK, note="xe ba gác máy: a motorbike front pulling a flat bed of water jugs on two wheels; paint A = "
       "front body, paint B = rider")
def veh_bagac(A):
    wheel(A, 0, 0.26, 1.05, 0.26, 0.09)  # noqa: F821
    for sx in (1, -1):
        wheel(A, sx * 0.52, 0.26, -0.6, 0.26, 0.1)  # noqa: F821
    A.add(cyl(0.025, 0.025, 0.75, 6), "#b9bdc2", M(0, 0.6, 0.95, -0.3, 0, 0))
    A.add(box(0.28, 0.28, 0.55), W, M(0, 0.62, 0.62), tint=1, bev=0.04)
    A.add(box(0.27, 0.09, 0.5), DARK, M(0, 0.8, 0.35), bev=0.03)  # noqa: F821
    A.add(box(0.56, 0.04, 0.04), DARK, M(0, 1.02, 0.85))  # noqa: F821
    A.add(box(1.05, 0.06, 1.5), "#5b4636", M(0, 0.58, -0.5))
    for sx in (1, -1):
        A.add(box(0.04, 0.18, 1.5), "#3a3d42", M(sx * 0.52, 0.68, -0.5))
    for i in range(3):
        for j in range(3):
            A.add(cyl(0.15, 0.15, 0.42, 10), "#7fb8e8", M((j - 1) * 0.33, 0.82, -0.05 - 0.4 * i))
    head = [(0, 0.9, 1.1)]
    tail = [(0.45, 0.62, -1.26), (-0.45, 0.62, -1.26)]
    lamps(A, head, tail)
    mh_rider(A, 0.35, 0.82, reach=0.5, bar_y=1.03)  # noqa: F821
    lit("veh_bagac", head, tail, 0.5)


@asset("veh_xebo", PACK, note="xe bò: a yellow-brown ox pulling a two-wheeled wooden cart with a woven arched roof, the "
       "driver up front; paint B = driver's shirt")
def veh_xebo(A):
    c = "#b8834a"
    sub = Asset("_", "_")  # noqa: F821 the ox, built at the origin and placed ahead of the cart
    legs4(sub, (-0.2, 0.2), (-0.5, 0.5), 0.7, 0.07, "#8a5a2e", "#3a2a1e")  # noqa: F821
    sub.add(capsule(0.3, 1.0, 10, 6), c, M(0, 0.98, 0, pi / 2, 0, 0, 1, 1, 1.05))
    sub.add(sphere(0.22, 8, 6), "#a8743e", M(0, 1.3, 0.35))                                     # hump
    sub.add(capsule(0.15, 0.25, 8, 4), "#a8743e", M(0, 1.05, 0.85, 0.7, 0, 0))                  # head
    sub.add(sphere(0.1, 6, 4), DARK, M(0, 0.9, 1.02))  # noqa: F821
    for sx in (1, -1):
        sub.add(cone(0.035, 0.2, 5), "#e8e4da", M(sx * 0.12, 1.3, 0.8, 0, 0, -sx * 0.4))
    _graft(A, sub, M(0, 0, 1.2))  # noqa: F821
    for sx in (1, -1):
        A.add(lathe([(0.56, -0.04), (0.62, -0.04), (0.62, 0.04), (0.56, 0.04)], 16), "#6a4426", M(sx * 0.62, 0.62, -1.0, 0, 0, pi / 2))
        for k in range(4):
            A.add(box(0.04, 1.12, 0.05), "#6a4426", M(sx * 0.62, 0.62, -1.0, k * pi / 4, 0, 0))
        A.add(box(0.06, 0.06, 1.7), "#6a4426", M(sx * 0.3, 1.0, 0.25, -0.1, 0, 0))  # shafts
    A.add(box(1.1, 0.08, 1.6), "#8a5a2e", M(0, 0.9, -1.0))
    A.add(box(0.9, 0.08, 0.08), "#6a4426", M(0, 1.4, 1.0))  # yoke
    A.add(loft([[(0.58 * cos(a), 0.95 + 0.75 * sin(a), z) for a in [i * pi / 8 for i in range(9)]] for z in (-1.75, -0.45)]), "#c9a86a")
    mh_rider(A, -0.2, 0.95, reach=0.4, bar_y=1.0, lean=0.0, hat="nonla")  # noqa: F821 (hands on the reins)
    LIGHTS["veh_xebo"] = {"head": [], "tail": [], "left": [], "right": []}


def load_base(A, base=None):
    (base or veh_underbone)(A)  # noqa: F821 (an underbone, or the lighter scooter, with its rider; paint A = body, paint B = rider)
    A.add(box(0.5, 0.04, 0.62), "#5a4a3a", M(0, 0.9, -0.66))


UNDER_L = ([(0, 0.98, 0.65)], [(0, 0.86, -0.86)], 0.2)
SCOOT_L = ([(0, 0.945, 0.57)], [(0, 0.74, -1.02)], 0.12)  # culture3d veh_scooter lamps (the Tết loads ride on it: ~1k fewer tris)


@asset("veh_moto_chicken", PACK, note="motorbike carrying domed bamboo chicken cages; paint A = body, paint B = rider")
def veh_moto_chicken(A):
    load_base(A)
    for x, y, z in ((0.42, 1.0, -0.62), (-0.42, 1.0, -0.62), (0, 1.38, -0.66)):
        A.add(cyl(0.3, 0.3, 0.34, 12), "#c9a86a", M(x, y, z))
        A.add(sphere(0.3, 12, 6, y0=0), "#b8955a", M(x, y + 0.17, z))
        for k in range(3):
            a = k * 2.1 + x
            A.add(sphere(0.06, 6, 4), ["#f6f4ee", "#a8592e", "#e8b84a"][k], M(x + 0.22 * cos(a), y + 0.08, z + 0.22 * sin(a)))
    lit("veh_moto_chicken", *UNDER_L)


@asset("veh_moto_foam", PACK, note="motorbike with a tall stack of white styrofoam boxes; paint A = body, paint B = rider")
def veh_moto_foam(A):
    load_base(A)
    for i in range(3):
        for j in range(2):
            A.add(box(0.62, 0.32, 0.5), "#f4f4f0", M((j - 0.5) * 0.64, 1.08 + 0.34 * i, -0.66), bev=0.02)
    A.add(box(1.3, 0.03, 0.52), "#d8302a", M(0, 1.6, -0.66))
    lit("veh_moto_foam", *UNDER_L)


@asset("veh_moto_kumquat", PACK, note="Tết: a potted kumquat tree strapped behind the rider; paint A = body, paint B = rider")
def veh_moto_kumquat(A):
    load_base(A, veh_scooter)  # noqa: F821
    A.add(cyl(0.2, 0.16, 0.32, 10), "#8a4a2e", M(0, 1.08, -0.66))
    A.add(cyl(0.03, 0.03, 0.4, 5), "#5b4636", M(0, 1.4, -0.66))
    A.add(sphere(0.48, 12, 8), "#3d7a3a", M(0, 1.95, -0.66))
    for k in range(18):
        a, h = k * 2.4, 1.62 + (k % 6) * 0.11
        r = 0.47 * max(0.25, 1 - ((h - 1.95) / 0.5) ** 2) ** 0.5
        A.add(sphere(0.05, 6, 4), "#ff9b1e", M(r * cos(a), h, -0.66 + r * sin(a)))
    lit("veh_moto_kumquat", *SCOOT_L)


@asset("veh_moto_peach", PACK, note="Tết: a peach-blossom branch strapped behind the rider; paint A = body, paint B = rider")
def veh_moto_peach(A):
    load_base(A, veh_scooter)  # noqa: F821
    A.add(cyl(0.15, 0.13, 0.3, 8), "#8a4a2e", M(0, 1.06, -0.66))
    for a, t, L in ((0.0, 0.45, 1.1), (2.1, 0.5, 0.95), (4.2, 0.35, 1.2), (1.0, 0.7, 0.8)):
        A.add(cyl(0.025, 0.035, L, 5), "#4a3426", M(0.2 * cos(a), 1.15 + L * 0.45, -0.66 + 0.2 * sin(a), t * sin(a), 0, t * cos(a)))
    for k in range(20):
        a, h = k * 2.4, 1.45 + (k % 7) * 0.12
        A.add(sphere(0.09, 6, 4), "#f2a6c0" if k % 3 else "#e87aa0", M(0.5 * cos(a) * (h - 1.1), h, -0.66 + 0.5 * sin(a) * (h - 1.1)))
    lit("veh_moto_peach", *SCOOT_L)


def pillion(A, shirt="#e8e4da", helmet="#d8483a"):
    """A passenger sitting behind the rider, hands on the knees."""
    mh_pillion(A, -0.72, 0.8, shirt=shirt, helmet=helmet, t=0)  # noqa: F821


@asset("veh_xeom", PACK, note="xe ôm: an underbone with its rider (faded jacket = paint B) and a passenger; paint A = body")
def veh_xeom(A):
    veh_underbone(A)  # noqa: F821
    pillion(A)
    lit("veh_xeom", *UNDER_L)


@asset("veh_ridehail", PACK, note="ride-hail scooter: rider in a plain jacket (paint B, never a brand colour, no logo) and a "
       "passenger; paint A = body")
def veh_ridehail(A):
    scooter_body(A)  # noqa: F821
    mh_rider(A, -0.3, 0.8, "#3a3f48", reach=0.88, bar_y=1.04)  # noqa: F821
    pillion(A, "#d24a7a", "#f4f1e8")
    lit("veh_ridehail", *BIKE_L)


@asset("veh_courier", PACK, note="delivery scooter with a big insulated cube bag (paint B, plain, no logo) and a matching "
       "plain jacket; paint A = body")
def veh_courier(A):
    scooter_body(A)  # noqa: F821
    A.add(box(0.5, 0.48, 0.5), W, M(0, 1.2, -0.68), tint=2, bev=0.05)  # noqa: F821
    A.add(box(0.51, 0.03, 0.51), "#c9c2b0", M(0, 1.42, -0.68))
    mh_rider(A, -0.25, 0.8, reach=0.85, bar_y=1.04)  # noqa: F821
    lit("veh_courier", *BIKE_L)


@asset("veh_rain_scooter", PACK, note="scooter rider in an áo mưa poncho (paint B) draped over the handlebar; paint A = body")
def veh_rain_scooter(A):
    scooter_body(A)  # noqa: F821
    mh_rider(A, -0.3, 0.8, "#e8e4da", reach=0.88, bar_y=1.04)  # noqa: F821
    A.add(lathe([(0.5, 0.0), (0.42, 0.35), (0.22, 0.75), (0.0, 0.85)], 12), W, M(0, 0.85, -0.25, 0, 0, 0, 1, 1, 1.15), tint=2)  # noqa: F821
    A.add(box(0.62, 0.04, 0.62), W, M(0, 1.0, 0.45, 0.45, 0, 0), tint=2)  # noqa: F821 the front flap
    A.add(sphere(0.22, 10, 7, y0=-0.2), W, M(0, 1.72, -0.28), tint=2)  # noqa: F821 hood over the helmet
    lit("veh_rain_scooter", *BIKE_L)


def _v_plate(A, x, y, z, w=0.44, h=0.12, rx=0.0, ry=0.0, face="sign_yellow"):
    """Bordered Vietnamese commercial/civilian plate with dark frame + inox studs."""
    m = M(x, y, z, rx, ry, 0)
    A.add(box(w + 0.02, h + 0.02, 0.012), "steel_dark", m)
    A.add(box(w, h, 0.014), face, M(x, y, z, rx, ry, 0) @ M(0, 0, 0.004))
    for sx in (-1, 1):
        A.add(cyl(0.007, 0.007, 0.018, 6), "chrome", M(x, y, z, rx, ry, 0) @ M(sx * (w * 0.42), 0, 0.005, pi / 2, 0, 0))


def _v_lamps(A, head, tail, w_head=0.34, w_tail=0.22):
    """Multi-element headlamp/taillamp clusters with chrome bezels and amber blinkers."""
    for p in head:
        px, py, pz = p
        A.add(box(w_head + 0.05, 0.14, 0.045), "chrome", M(px, py, pz - 0.01))
        A.add(box(w_head * 0.65, 0.10, 0.05), "glass_lamp", M(px - (0.04 if px > 0 else -0.04), py, pz))
        A.add(box(w_head * 0.28, 0.10, 0.05), "lens_amber", M(px + (0.09 if px > 0 else -0.09), py, pz))
    for p in tail:
        px, py, pz = p
        A.add(box(w_tail + 0.04, 0.34, 0.045), "steel_dark", M(px, py, pz + 0.01))
        A.add(box(w_tail, 0.16, 0.05), "lens_red", M(px, py + 0.06, pz))
        A.add(box(w_tail, 0.08, 0.05), "lens_amber", M(px, py - 0.07, pz))
        A.add(box(w_tail * 0.6, 0.05, 0.05), "glass_lamp", M(px, py - 0.13, pz))


def bus_body(A, L, W_, H, band, doors, sign=False):
    big_wheels(A, L, W_, (L * 0.33, -L * 0.3))  # noqa: F821
    A.add(loft([rsec(W_ * 0.96, 0.4, H - 0.1, -L / 2, 0.25), rsec(W_, 0.35, H, -L / 2 + 0.2, 0.3),  # noqa: F821
                rsec(W_, 0.35, H, L / 2 - 0.25, 0.3), rsec(W_ * 0.97, 0.4, H - 0.05, L / 2, 0.25)]), "paint", tint=1)  # noqa: F821
    # UV-mapped aluminium window frames + dark glass + metallic rubbing trim
    A.add(box(W_ + 0.02, 0.98, L * 0.85), "#ffffff", M(0, H - 0.85, -L * 0.04), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(W_ * 0.88, 1.22, 0.07), "#ffffff", M(0, H - 1.0, L / 2 + 0.01), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(W_ + 0.03, 0.22, L * 0.95), band, M(0, 1.0, 0))
    A.add(box(W_ + 0.04, 0.06, L * 0.94), "#ffffff", M(0, 0.86, 0), trim="inox", sheet="modern")
    # Front/rear bumpers, grille, side mirrors, wipers
    A.add(box(W_ * 0.98, 0.26, 0.14), "steel_dark", M(0, 0.48, L / 2 + 0.02), bev=0.03)
    A.add(box(W_ * 0.98, 0.24, 0.12), "steel_dark", M(0, 0.48, -L / 2 - 0.02), bev=0.03)
    A.add(box(1.15, 0.26, 0.04), "steel_dark", M(0, 0.78, L / 2 + 0.02))
    for k in range(3):
        A.add(box(1.06, 0.02, 0.05), "chrome", M(0, 0.71 + k * 0.07, L / 2 + 0.025))
    for sx in (1, -1):
        A.add(cyl(0.018, 0.018, 0.35, 6), "steel_dark", M(sx * (W_ * 0.5 + 0.12), H - 0.75, L / 2 + 0.08, 0.2, 0, -sx * 0.6))
        A.add(box(0.08, 0.24, 0.05), "steel_dark", M(sx * (W_ * 0.5 + 0.22), H - 0.82, L / 2 + 0.18), bev=0.01)
        A.add(box(0.55, 0.025, 0.03), "rubber", M(sx * 0.45, H - 1.42, L / 2 + 0.04, 0, 0, sx * 0.18))
    for sx, z in doors:
        A.add(box(0.04, 2.0, 1.12), "steel_dark", M(sx * (W_ / 2 + 0.01), 1.45, z))
        A.add(box(0.05, 1.75, 0.96), "#ffffff", M(sx * (W_ / 2 + 0.015), 1.52, z), trim="khung_kinh_nhom", sheet="modern")
        A.add(cyl(0.016, 0.016, 0.7, 6), "chrome", M(sx * (W_ / 2 + 0.04), 1.25, z))
    if sign:
        A.add(box(0.96, 0.24, 0.08), "steel_dark", M(0, H + 0.12, L * 0.3))
        A.add(box(0.88, 0.18, 0.09), "sign_yellow", M(0, H + 0.12, L * 0.3))
    _v_plate(A, 0, 0.50, L / 2 + 0.09, 0.46, 0.12, face="sign_yellow")
    _v_plate(A, 0, 0.50, -L / 2 - 0.08, 0.46, 0.12, ry=pi, face="sign_yellow")
    _v_lamps(A, [(0.85, 0.75, L / 2 + 0.02), (-0.85, 0.75, L / 2 + 0.02)],
             [(0.95, 0.9, -L / 2 - 0.02), (-0.95, 0.9, -L / 2 - 0.02)])


@asset("veh_brt", PACK, note="BRT bus, 12 m: raised floor, doors on the left for island platforms (+x); paint A = body")
def veh_brt(A):
    L, W_, H = 12.0, 2.5, 3.2
    bus_body(A, L, W_, H, "#3d9a6b", [(1, L * 0.36), (1, -L * 0.02), (1, -L * 0.36)])
    A.add(box(1.42, 0.3, 2.6), "#d9dcdf", M(0, H + 0.15, -L * 0.15), bev=0.08, trim="ton_chong_nong", sheet="modern")
    A.add(box(1.25, 0.24, 0.14), "steel_dark", M(0, H - 0.2, L / 2 + 0.01))
    A.add(box(1.12, 0.16, 0.15), "lens_amber", M(0, H - 0.2, L / 2 + 0.015))
    lit("veh_brt", [(0.85, 0.75, 6.02), (-0.85, 0.75, 6.02)], [(0.95, 0.9, -6.02), (-0.95, 0.9, -6.02)], 1.25)


@asset("veh_schoolbus", PACK, note="school minibus, 7.5 m, yellow with a dark band and a plain roof sign; paint A = body")
def veh_schoolbus(A):
    L, W_, H = 7.5, 2.2, 2.7
    bus_body(A, L, W_, H, "#2a2622", [(-1, L * 0.3)], sign=True)
    lit("veh_schoolbus", [(0.85, 0.75, 3.77), (-0.85, 0.75, 3.77)], [(0.95, 0.9, -3.77), (-0.95, 0.9, -3.77)], 1.1)


# ======================================================== water ========================================================
@asset("boat_ghebau", PACK, note="ghe bầu: a broad Central-coast wooden sailing boat, ~15 m, three masts with battened lug "
       "sails; paint A = hull")
def boat_ghebau(A):
    L = 15.0
    hull(A, L, 4.2, 1.5, col="paint", bow_rise=0.6, stern=0.8, band="#2f6f8f")  # noqa: F821
    # UV-mapped planked deck, coaming, deckhouse, gunwale rails
    A.add(box(3.6, 0.08, 12.0), "#ffffff", M(0, 1.45, -0.3), trim="go_nha_san", sheet="highland")
    for z in range(-5, 6, 2):
        A.add(box(3.4, 0.08, 0.24), "#ffffff", M(0, 1.51, z), trim="go_lim", sheet="heritage")
    A.add(box(2.6, 1.2, 2.5), "#ffffff", M(0, 2.05, -5.2), trim="go_lim", sheet="heritage")
    A.add(box(2.75, 0.12, 2.7), "#ffffff", M(0, 2.68, -5.2), trim="tranh_la", sheet="highland")
    A.add(box(0.08, 0.95, 2.2), "wood_dark", M(0, 1.1, -7.2, 0.18, 0, 0))  # rudder
    for sx in (1, -1):
        A.add(cyl(0.19, 0.19, 0.05, 12), "sign_white", M(sx * 1.1, 1.32, 5.2, 0, 0, pi / 2) @ M(0, 0, 0, 0, sx * 0.35, 0))
        A.add(cyl(0.09, 0.09, 0.06, 10), "steel_dark", M(sx * 1.13, 1.32, 5.25, 0, 0, pi / 2) @ M(0, 0, 0, 0, sx * 0.35, 0))
    for z, h in ((3.2, 9.0), (-1.0, 10.5), (-4.6, 6.5)):
        A.add(cyl(0.1, 0.12, h, 6), "wood_dark", M(0, 1.5 + h / 2, z))
        A.add(box(0.05, h * 0.72, h * 0.42), "#c86c48", M(0.12, 1.5 + h * 0.55, z - h * 0.12, 0, 0.25, 0), trim="phen_tre", sheet="highland")
        for k in range(5):
            A.add(box(0.08, 0.065, h * 0.44), "bamboo_old", M(0.12, 1.5 + h * 0.22 + k * h * 0.17, z - h * 0.12, 0, 0.25, 0))
    A.add(cyl(0.12, 0.14, 0.28, 8), "glass_lamp", M(0, 11.4, 3.2))
    A.add(cyl(0.14, 0.08, 0.08, 8), "chrome", M(0, 11.56, 3.2))
    LIGHTS["boat_ghebau"] = {"head": [[0, 11.5, 3.2]], "tail": [], "left": [], "right": []}  # a mast-head lantern


@asset("boat_pha", PACK, note="phà: a 30 m river car ferry, ramps at both ends, a side wheelhouse, cars and motorbikes on "
       "deck; paint A = hull")
def boat_pha(A):
    L, W_ = 30.0, 9.0
    A.add(box(W_, 1.4, L * 0.82), W, M(0, 0.7, 0), tint=1)  # noqa: F821
    A.add(box(W_ * 0.92, 0.05, L * 0.8), "#c9c2b0", M(0, 1.42, 0))
    for s in (1, -1):
        A.add(box(W_ * 0.84, 0.25, L * 0.1), "#5b5f66", M(0, 1.2, s * L * 0.45, s * 0.2, 0, 0))
        A.add(box(0.12, 0.9, L * 0.8), "#e8e4da", M(s * W_ * 0.48, 1.85, 0))
    A.add(box(2.4, 1.4, 5.0), "#3a3f48", M(-W_ * 0.5 - 0.6, 1.0, 0))
    A.add(box(2.0, 3.0, 4.0), "#f2efe6", M(-W_ * 0.5 - 0.6, 3.1, 0))
    A.add(box(2.04, 0.8, 3.6), GLASS, M(-W_ * 0.5 - 0.6, 3.9, 0))  # noqa: F821
    cols = ["#e8e4da", "#3a3f48", "#b8322a", "#4a6fa8", "#9aa3ad", "#f4f1e8"]
    for i in range(3):
        for j in range(2):
            z, x = -8 + i * 5.6, (j - 0.5) * 4.0
            A.add(box(1.8, 1.0, 4.3), cols[(i * 2 + j) % 6], M(x, 1.95, z), bev=0.12)
            A.add(box(1.6, 0.5, 2.2), GLASS, M(x, 2.7, z - 0.2), bev=0.08)  # noqa: F821
    for k in range(10):
        A.add(box(0.4, 0.9, 1.8), cols[k % 6], M(-3.6 + (k // 2) * 1.8, 1.9, 8.5 + (k % 2) * 2.2))
    LIGHTS["boat_pha"] = {"head": [[-W_ * 0.5 - 0.6, 4.8, 0]], "tail": [], "left": [[W_ * 0.5, 2.3, 0]], "right": [[-W_ * 0.5, 2.3, 0]]}


@asset("boat_fastferry", PACK, note="tàu cao tốc: a 40 m high-speed passenger catamaran to the islands; paint A = hulls and band")
def boat_fastferry(A):
    L, W_ = 40.0, 10.0
    for sx in (1, -1):
        sub = Asset("_", "_")  # noqa: F821
        hull(sub, L, W_ * 0.3, 2.0, col="#f4f1e8", tint=0, bow_rise=0.5, stern=0.9)  # noqa: F821
        _graft(A, sub, M(sx * W_ * 0.33, 0, 0))  # noqa: F821
        A.add(cyl(0.32, 0.26, 0.7, 10), "steel_dark", M(sx * W_ * 0.33, 1.0, -L * 0.5, pi / 2, 0, 0))
    A.add(box(W_, 1.0, L * 0.86), "#f4f1e8", M(0, 2.5, -L * 0.04))
    A.add(box(W_ * 1.01, 0.35, L * 0.86), "paint", M(0, 2.4, -L * 0.04), tint=1)  # noqa: F821
    A.add(box(W_ * 0.98, 2.4, L * 0.8), "#f4f1e8", M(0, 4.1, -L * 0.06), bev=0.3)
    A.add(box(W_ * 1.0, 0.92, L * 0.78), "#ffffff", M(0, 4.3, -L * 0.06), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(W_ * 0.82, 1.8, L * 0.42), "#f4f1e8", M(0, 6.2, -L * 0.02), bev=0.3)
    A.add(box(W_ * 0.84, 0.72, L * 0.4), "#ffffff", M(0, 6.4, -L * 0.02), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(W_ * 0.6, 1.4, 3.5), "#f2efe6", M(0, 7.6, L * 0.16), bev=0.2, trim="son_ngoai_that", sheet="modern")
    # Stainless side railings, radar arch, navigation lights
    for sx in (1, -1):
        A.add(cyl(0.04, 0.04, L * 0.78, 6), "alu", M(sx * (W_ * 0.49), 5.65, -L * 0.06, pi / 2, 0, 0))
        A.add(box(0.45, 0.25, 0.35), "lens_red" if sx < 0 else "sign_blue", M(sx * W_ * 0.49, 5.4, L * 0.1))
    A.add(cyl(0.08, 0.1, 1.6, 8), "alu", M(0, 8.6, L * 0.16))
    A.add(box(2.2, 0.18, 0.32), "alu", M(0, 9.2, L * 0.16))
    A.add(sphere(0.16, 8, 5), "glass_lamp", M(0, 8.4, L * 0.16))
    A.add(box(0.4, 0.25, 0.1), "glass_lamp", M(0, 5.4, -L * 0.46))
    LIGHTS["boat_fastferry"] = {"head": [[0, 8.4, L * 0.16]], "tail": [[0, 5.4, -L * 0.46]],
                                "left": [[W_ * 0.5, 5.4, L * 0.1]], "right": [[-W_ * 0.5, 5.4, L * 0.1]]}  # mast, stern, side lights


# ======================================================== air and animals ==============================================
@asset("cable_gondola", PACK, ground=False, note="cable-car gondola cabin hanging under its grip (origin = the cable); paint A = cabin")
def cable_gondola(A):
    A.add(box(0.25, 0.3, 0.5), "#3a3f48", M(0, 0.0, 0), bev=0.04)
    A.add(cyl(0.05, 0.05, 1.6, 6), "#5b5f66", M(0, -0.85, 0))
    A.add(box(1.0, 0.1, 0.1), "#5b5f66", M(0, -1.6, 0))
    A.add(box(1.8, 1.9, 2.0), W, M(0, -2.65, 0), tint=1, bev=0.18)  # noqa: F821
    A.add(box(1.82, 0.8, 2.02), GLASS, M(0, -2.45, 0), bev=0.1)  # noqa: F821
    A.add(box(1.7, 0.1, 1.9), "#e8e4da", M(0, -1.66, 0))
    LIGHTS["cable_gondola"] = {"head": [[0, -2.45, 0]], "tail": [], "left": [], "right": []}  # cabin light


@asset("cable_tram", PACK, ground=False, note="aerial tramway car (large cabin under a wheeled carriage; origin = the "
       "cable); paint A = cabin")
def cable_tram(A):
    A.add(box(0.6, 0.5, 2.6), "steel_dark", M(0, 0.1, 0), bev=0.05)
    for z in (-0.9, -0.3, 0.3, 0.9):
        A.add(cyl(0.18, 0.18, 0.1, 10), "alu", M(0, 0.3, z, 0, 0, pi / 2))
    A.add(box(0.25, 2.2, 0.25), "alu", M(0, -1.2, 0))
    A.add(box(4.0, 2.8, 6.5), "paint", M(0, -3.8, 0), tint=1, bev=0.25)
    A.add(box(4.02, 1.4, 6.52), "#ffffff", M(0, -3.6, 0), bev=0.15, trim="khung_kinh_nhom", sheet="modern")
    A.add(box(3.6, 0.15, 6.0), "#ffffff", M(0, -2.35, 0), trim="inox", sheet="modern")
    for sx in (1, -1):
        A.add(box(0.08, 0.12, 6.1), "rubber", M(sx * 1.98, -5.05, 0))
    A.add(sphere(0.14, 8, 5), "glass_lamp", M(0, -3.6, 0))
    LIGHTS["cable_tram"] = {"head": [[0, -3.6, 0]], "tail": [], "left": [], "right": []}


@asset("horse_pack", PACK, note="ngựa thồ: a small brown mountain pack horse with a basket each side, ~2 m")
def horse_pack(A):
    legs4(A, (-0.15, 0.15), (-0.42, 0.42), 0.9, 0.065, "rattan", "steel_dark")  # noqa: F821
    A.add(capsule(0.26, 0.85, 10, 6), "wood", M(0, 1.08, 0, pi / 2, 0, 0, 0.85, 1, 1))
    A.add(capsule(0.12, 0.4, 8, 4), "wood", M(0, 1.35, 0.7, 0.6, 0, 0))
    A.add(capsule(0.1, 0.32, 8, 4), "wood_dark", M(0, 1.6, 0.95, 1.2, 0, 0))
    A.add(box(0.06, 0.4, 0.45), "vinyl", M(0, 1.45, 0.62, 0.6, 0, 0))  # mane
    A.add(sweep([(0, 1.15, -0.65), (0, 0.9, -0.8), (0, 0.6, -0.85)], [0.05, 0.05, 0.03], 5), "vinyl")
    A.add(box(0.55, 0.12, 0.7), "wood_dark", M(0, 1.38, 0), bev=0.02)
    A.add(box(0.58, 0.06, 0.74), "canvas", M(0, 1.33, 0))
    for sx in (1, -1):
        A.add(cyl(0.25, 0.22, 0.55, 10), "#ffffff", M(sx * 0.42, 1.15, 0), trim="phen_tre", sheet="highland")
        A.add(cyl(0.26, 0.26, 0.05, 10), "bamboo_old", M(sx * 0.42, 1.41, 0))
        A.add(sphere(0.22, 8, 5, y0=0), "#7fae3a" if sx > 0 else "#e8b84a", M(sx * 0.42, 1.42, 0))
    LIGHTS["horse_pack"] = {"head": [], "tail": [], "left": [], "right": []}


# ======================================================== build =========================================================
def sheet(objs, out_dir):
    """A 3/4 render of every model (vertex colours, a sun, transparent film) into out_dir/<name>.png."""
    import bpy
    from mathutils import Vector
    S = bpy.context.scene
    S.render.engine = "BLENDER_EEVEE"
    S.render.film_transparent = True
    S.render.resolution_x = S.render.resolution_y = 360
    S.view_settings.view_transform = "Standard"
    m = bpy.data.materials.new("vc")
    nt = m.node_tree
    a = nt.nodes.new("ShaderNodeVertexColor")
    a.layer_name = "Col"
    nt.links.new(a.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    S.collection.objects.link(cam)
    S.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.0
    sun.rotation_euler = (0.7, -0.4, -0.6)
    S.collection.objects.link(sun)
    os.makedirs(out_dir, exist_ok=True)
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(m)
        for p in objs:
            p.hide_render = p is not o
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
        ctr = sum(bb, Vector()) / 8
        size = max((max(v[i] for v in bb) - min(v[i] for v in bb)) for i in range(3))
        d = Vector((1.0, -1.3, 0.9)).normalized()
        cam.location = ctr + d * size * 3
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        cam.data.ortho_scale = size * 1.25
        S.render.filepath = os.path.join(out_dir, o.name + ".png")
        bpy.ops.render.render(write_still=True)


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
        kit["assets"][r["name"]] = {"pack": PACK, "size": r["size"], "min": r["min"], "verts": r["verts"], "tris": r["tri_count"],
                                    "tint": r["tint"], "note": r["note"], "lights": LIGHTS.get(r["name"], {}), **({"pbr": True} if is_pbr else {})}
    kit["packs"] = dict(sorted(kit["packs"].items()))
    kit["assets"] = dict(sorted(kit["assets"].items()))
    kit["total_bytes"] = sum(p["bytes"] for p in kit["packs"].values())
    with open(kit_path, "w") as f:
        json.dump(kit, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(kit)  # noqa: F821 (vnkit.py: refreshes the "## Assets" tables of ASSETS.md from kit.json)
    print(f"pack {PACK}: {len(recs)} assets, glb {len(raw)} B, gz {len(gz)} B")
    if sheet_dir:
        sheet([o for o in col.objects], sheet_dir)


build()
