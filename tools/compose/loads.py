"""What the kit's everyday vehicles carry (cages, boxes, flowers, a taxi's roof light, a poncho ...) and what its people
hold or work at, modelled to sit on the good models tools/compose/compose.mjs poses. One vertex-coloured mesh each, baked
AO, tint codes as the kit. The craft scenes are the kit's own (vnkit_d_street.py) without their old figures, whose place
and hands are written beside the mesh.

  blender -b --factory-startup -P tools/compose/loads.py -- COMP      → COMP/loads/<asset>.json (read by fleet.py)

Foliage is made of small two-sided leaves and petals, never of balls."""
import json
import os
import random
import sys
from math import atan2, cos, pi, sin

os.environ["VNKIT_D_PARTS"] = "vehicles,street"
_d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../blender/vnkit_d.py")
_s = open(_d).read()
__file__ = _d  # (the kit's modules find each other by their own folder)
exec(compile(_s[: _s.rindex("build()")] if _s.rstrip().endswith("build()") else _s.split("\nif __name__")[0], "vnkit_d.py", "exec"))  # noqa: S102
from vnkit_lib import hexc, xf  # noqa: E402

LOADS = {}
W1 = "#ffffff"


def load(*names):
    def deco(fn):
        for n in names:
            LOADS[n] = fn
        return fn
    return deco


def leaves(A, pts, size, cols, rnd, droop=0.3, petals=1):
    """A leaf (a folded lozenge) at each point, turned at random and hanging a little; petals > 1: a small flower."""
    for x, y, z in pts:
        yaw, c = rnd.uniform(0, 2 * pi), rnd.choice(cols)
        for k in range(petals):
            a = yaw + k * 2 * pi / petals
            s = size * rnd.uniform(0.75, 1.2)
            w, up = s * (0.28 if petals == 1 else 0.45), rnd.uniform(-droop, 0.5) if petals == 1 else 0.35
            d, n = (cos(a), sin(a)), (-sin(a), cos(a))
            V = [(x, y, z), (x + d[0] * s * 0.5 + n[0] * w, y + up * s * 0.6, z + d[1] * s * 0.5 + n[1] * w),
                 (x + d[0] * s, y + up * s * 0.7 - droop * s * 0.4, z + d[1] * s), (x + d[0] * s * 0.5 - n[0] * w, y + up * s * 0.6, z + d[1] * s * 0.5 - n[1] * w)]
            A.add((V, [(0, 1, 2, 3)]), c, flat=True)


def in_ball(rnd, n, c, r, lo=0.55):
    out = []
    while len(out) < n:
        p = [rnd.uniform(-1, 1) for _ in range(3)]
        d = sum(q * q for q in p) ** 0.5
        if lo < d < 1:
            out.append(tuple(c[i] + p[i] * r[i] for i in range(3)))
    return out


def board(A, y=0.83, w=0.5, d=0.6, z=-0.7):
    A.add(box(w, 0.03, d), "wood_weathered", M(0, y, z))
    for sx in (1, -1):
        vh_rod(A, (sx * w * 0.4, y - 0.01, z + d * 0.35), (sx * 0.1, y - 0.12, z + d * 0.45), 0.01, "steel_dark", 4)


def strap(A, x, y0, y1, z, d, col="#c8302a"):
    """An elastic cord over a load."""
    A.add(sweep([(x, y0, z + d), (x, y1, z + d * 0.9), (x, y1 + 0.01, z - d * 0.9), (x, y0, z - d)], 0.009, 4), col)


def crate(A, x, y, z, w=0.46, h=0.27, d=0.34, col="plastic_red"):
    """A slatted plastic crate."""
    for sx in (1, -1):
        for k in range(3):
            A.add(box(0.012, h * 0.24, d), col, M(x + sx * w / 2, y + h * (0.16 + 0.34 * k), z))
            A.add(box(w, h * 0.24, 0.012), col, M(x, y + h * (0.16 + 0.34 * k), z + sx * d / 2))
        for sz in (1, -1):
            A.add(box(0.03, h, 0.03), col, M(x + sx * (w / 2 - 0.01), y + h / 2, z + sz * (d / 2 - 0.01)))
    A.add(box(w, 0.015, d), col, M(x, y + 0.01, z))


def sack(A, x, y, z, r=0.2, l=0.3, col="#d8c9a0", yaw=0.0, flat=0.6):
    A.add(capsule(r, l, 10, 3), col, M(x, y, z, 0, pi / 2 + yaw, pi / 2, 1, flat, 1))


@load("veh_cargo")
def cargo(A):
    board(A, w=0.62)
    crate(A, 0.0, 0.85, -0.68, 0.6, 0.3, 0.42, "plastic_blue")
    rnd = random.Random(2)
    leaves(A, in_ball(rnd, 90, (0, 1.14, -0.68), (0.26, 0.1, 0.17), 0.2), 0.13, ["#3f7a34", "#5d9a45", "#2f6a34"], rnd)
    for sx in (1, -1):
        sack(A, sx * 0.36, 0.62, -0.66, 0.17, 0.26, ["#e6e0d0", "#b9c8d4"][sx > 0], 0, 0.8)
    strap(A, 0.12, 0.84, 1.2, -0.68, 0.24)


@load("veh_moto_chicken")
def chicken(A):
    board(A, w=0.9)
    rnd = random.Random(4)
    for x, y, z in ((0.44, 0.62, -0.68), (-0.44, 0.62, -0.68), (0.0, 0.86, -0.7)):
        R, H = 0.29, 0.42  # a woven cage: hoops and ribs
        for h in (0.0, 0.14, 0.28, 0.38):
            r = R * (1 if h < 0.2 else 0.9 if h < 0.3 else 0.5)
            A.add(sweep([(x + r * cos(k * pi / 6), y + h, z + r * sin(k * pi / 6)) for k in range(13)], 0.008, 3), "rattan")
        for k in range(14):
            a = k * 2 * pi / 14
            A.add(sweep([(x + R * cos(a), y, z + R * sin(a)), (x + R * cos(a), y + 0.17, z + R * sin(a)), (x + R * 0.87 * cos(a), y + 0.3, z + R * 0.87 * sin(a)), (x + 0.08 * cos(a), y + H, z + 0.08 * sin(a))], 0.006, 3), "rattan")
        A.add(cyl(R, R, 0.02, 12), "rattan", M(x, y, z))
        for k in range(4):  # hens: body, neck, comb, tail
            a, c = k * 1.6 + x, ["#e9e4d8", "#a8592e", "#7a4326", "#d9a14a"][k]
            px, pz = x + 0.14 * cos(a), z + 0.14 * sin(a)
            A.add(sphere(0.085, 8, 5), c, M(px, y + 0.1, pz, 0, a, 0, 1.35, 0.95, 0.85))
            A.add(cone(0.035, 0.12, 6), c, M(px + 0.09 * cos(a), y + 0.18, pz - 0.09 * sin(a)))
            A.add(box(0.035, 0.03, 0.01), "#c8302a", M(px + 0.09 * cos(a), y + 0.25, pz - 0.09 * sin(a), 0, a, 0))
            leaves(A, [(px - 0.1 * cos(a), y + 0.12, pz + 0.1 * sin(a))] * 2, 0.1, [c], rnd)


@load("veh_moto_foam")
def foam(A):
    board(A, w=0.8)
    for i in range(3):
        for sx in (1, -1):
            y = 0.86 + 0.33 * i
            A.add(box(0.6, 0.27, 0.42), "#f1f1ec", M(sx * 0.31, y + 0.135, -0.72), bev=0.02)
            A.add(box(0.62, 0.05, 0.44), "#fbfbf7", M(sx * 0.31, y + 0.295, -0.72), bev=0.012)
            A.add(box(0.605, 0.27, 0.05), "#d9c79a", M(sx * 0.31, y + 0.14, -0.72))  # tape
    for x in (0.3, -0.3):
        strap(A, x, 0.86, 1.86, -0.72, 0.235)


@load("veh_moto_kumquat")
def kumquat(A):
    board(A, w=0.46)
    rnd = random.Random(8)
    A.add(lathe([(0.0, 0.0), (0.15, 0.0), (0.2, 0.26), (0.22, 0.28), (0.22, 0.31), (0.18, 0.31), (0.17, 0.27), (0.0, 0.27)], 14), "terracotta" if "terracotta" in MAT else "#8a4a2e", M(0, 0.845, -0.72))
    for k in range(5):
        a = k * 1.3
        A.add(sweep([(0, 1.1, -0.72), (0.05 * cos(a), 1.4, -0.72 + 0.05 * sin(a)), (0.2 * cos(a), 1.75, -0.72 + 0.2 * sin(a))], 0.014, 5), "#5b4636")
    pts = in_ball(rnd, 620, (0, 1.76, -0.72), (0.42, 0.5, 0.42), 0.6)
    pts = [(x * (1 - max(0, y - 1.76) * 0.9), y, -0.72 + (z + 0.72) * (1 - max(0, y - 1.76) * 0.9)) for x, y, z in pts]  # (narrower at the top)
    leaves(A, pts, 0.1, ["#2f6a2c", "#3f7f35", "#2a5a2a", "#4f8f3c"], rnd)
    for x, y, z in in_ball(rnd, 60, (0, 1.72, -0.72), (0.43, 0.48, 0.43), 0.9):
        k = 1 - max(0, y - 1.76) * 0.9
        A.add(sphere(0.026, 6, 4), rnd.choice(["#f28c1a", "#f5a52a", "#ef7d12"]), M(x * k, y, -0.72 + (z + 0.72) * k))
    strap(A, 0.1, 0.84, 1.12, -0.72, 0.22)


@load("veh_moto_peach")
def peach(A):
    board(A, w=0.42)
    rnd = random.Random(3)
    A.add(lathe([(0.0, 0.0), (0.13, 0.0), (0.16, 0.24), (0.14, 0.26), (0.0, 0.25)], 12), "#7a5a3a", M(0, 0.845, -0.72))
    pts = []
    for k in range(9):  # a branching tree: limb, then twigs with blossom along them
        a, t, L = k * 2.4, 0.25 + 0.1 * (k % 4), 0.75 + 0.12 * (k % 3)
        p = [(sin(t * s * 1.5) * L * s * cos(a) * 0.9, 1.08 + L * s * (1 - 0.25 * s), -0.72 + sin(t * s * 1.5) * L * s * sin(a) * 0.9) for s in (0, 0.35, 0.7, 1.0)]
        A.add(sweep(p, 0.013, 4), "#4a3426")
        for j in range(6):
            q = p[1 + j % 3]
            b = rnd.uniform(0, 2 * pi)
            e = (q[0] + 0.2 * cos(b), q[1] + 0.22, q[2] + 0.2 * sin(b))
            A.add(sweep([q, e], 0.005, 3), "#4a3426")
            for f in range(5):
                s = f / 4
                pts.append(tuple(q[i] + (e[i] - q[i]) * s + rnd.uniform(-0.02, 0.02) for i in range(3)))
    leaves(A, pts, 0.032, ["#f2a0bd", "#ee86ab", "#f7bfd2"], rnd, petals=5)
    leaves(A, pts[::6], 0.06, ["#6a9a45"], rnd)
    strap(A, 0.08, 0.84, 1.08, -0.72, 0.2)


@load("veh_rain_scooter")
def poncho(A):
    """A thin plastic poncho over the rider and the handlebar: folds in the hem, a hood round the helmet."""
    n, V, F = 40, [], []
    rings = [(1.375, 0.105, 0.105, 0.0), (1.35, 0.2, 0.15, 0.01), (1.28, 0.29, 0.2, 0.02), (1.12, 0.38, 0.3, 0.04), (0.92, 0.42, 0.42, 0.07), (0.72, 0.42, 0.5, 0.11), (0.56, 0.4, 0.52, 0.13)]
    for y, rx, rz, f in rings:
        for k in range(n):
            a = 2 * pi * k / n
            r = 1 + f * sin(9 * a) + f * 0.6 * sin(5 * a + 1)
            front = max(0, sin(a)) if y < 1.3 else 0  # (drawn forward over the bars)
            V.append((rx * r * cos(a), y + 0.3 * front * (1.3 - y), -0.04 + rz * r * sin(a) + 0.18 * front))
    for i in range(len(rings) - 1):
        for k in range(n):
            F.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
    A.add((V, F), W1, tint=2)
    m, V, F = 18, [], []  # (the hood, open round the face)
    prof = [(0.115, -0.06, 0.3), (0.16, 0.03, 0.85), (0.172, 0.16, 0.85), (0.158, 0.25, 0.72), (0.11, 0.315, 0.35), (0.02, 0.34, 0.05)]
    for r, y, gap in prof:
        for k in range(m + 1):
            a = gap + (2 * pi - 2 * gap) * k / m
            V.append((r * sin(a), 1.42 + y, -0.07 + r * 1.05 * cos(a)))
    for i in range(len(prof) - 1):
        for k in range(m):
            q = i * (m + 1) + k
            F.append((q, q + 1, q + m + 2, q + m + 1))
    A.add((V, F), W1, tint=2)
    A.add((V, [tuple(reversed(f)) for f in F]), "#d8d4c8", tint=2)


@load("veh_taxi")
def taxi(A):
    A.add(loft([rsec(0.3, 1.475, 1.575, z, 0.03) for z in (0.06, -0.06)]), "sign_white", M(0, 0, -0.1, 0, 0, 0, 1.8, 1, 1.4))
    A.add(box(0.56, 0.02, 0.2), "plastic_black", M(0, 1.472, -0.1))


@load("veh_moto_family")
def child(A):
    pass


@load("veh_moto_boxes")
def cartons(A):
    board(A, w=0.6)
    y, rnd = 0.845, random.Random(1)
    for i, (w, h, d) in enumerate(((0.7, 0.4, 0.5), (0.62, 0.34, 0.48), (0.66, 0.38, 0.5), (0.52, 0.28, 0.42))):
        m = M(rnd.uniform(-0.02, 0.02), y + h / 2, -0.72, 0, rnd.uniform(-0.05, 0.05), 0)
        A.add(box(w, h, d), ["#b08a5a", "#a57d4e", "#bb9767", "#9c7647"][i], m, bev=0.008)
        for s in (1, -1):
            A.add(box(0.05, 0.004, d * 1.002), "#d8c79c", m @ M(0, s * h / 2, 0))
            A.add(box(0.05, h * 0.3, 0.004), "#d8c79c", m @ M(0, h * 0.35, s * d / 2))
        A.add(box(w * 0.4, h * 0.3, 0.004), "#e9e6dc", m @ M(-w * 0.2, -h * 0.1, -d / 2 - 0.001))
        y += h
    for x in (0.17, -0.17):
        strap(A, x, 0.84, y, -0.72, 0.27)


JUG = [(0.0, 0.0), (0.12, 0.0), (0.135, 0.02), (0.135, 0.1), (0.128, 0.12), (0.135, 0.14), (0.135, 0.22), (0.128, 0.24), (0.135, 0.26), (0.13, 0.33), (0.09, 0.39), (0.032, 0.42), (0.03, 0.46), (0.0, 0.46)]


def jug(A, x, y, z):
    A.add(lathe(JUG, 14), "#8fc3e6", M(x, y, z))
    A.add(cyl(0.036, 0.036, 0.035, 10), "plastic_blue", M(x, y + 0.465, z))


@load("veh_moto_water")
def water(A):
    for sx in (1, -1):
        jug(A, sx * 0.34, 0.36, -0.68)
        A.add(box(0.3, 0.015, 0.3), "steel_dark", M(sx * 0.34, 0.35, -0.68))
        for dz in (0.145, -0.145):
            vh_rod(A, (sx * 0.12, 0.8, -0.68 + dz), (sx * 0.2, 0.8, -0.68 + dz), 0.009, "steel_dark", 4)
            for x in (0.2, 0.48):
                vh_rod(A, (sx * x, 0.8 if x < 0.3 else 0.62, -0.68 + dz), (sx * x, 0.35, -0.68 + dz), 0.009, "steel_dark", 4)
        vh_rod(A, (sx * 0.48, 0.6, -0.535), (sx * 0.48, 0.6, -0.825), 0.009, "steel_dark", 4)
    jug(A, 0, 0.83, -0.68)
    strap(A, 0.0, 0.82, 1.32, -0.68, 0.16)


def basket(A, x, y, z, r0, r1, h, n=18):
    A.add(lathe([(0.0, 0.0), (r0, 0.0), (r1, h), (r1 + 0.012, h + 0.012), (r1 - 0.015, h + 0.005), (r0 * 0.95, 0.02), (0.0, 0.02)], n), "rattan", M(x, y, z))


@load("veh_moto_flowers")
def flowers(A):
    basket(A, 0, 0.74, -0.6, 0.34, 0.42, 0.13)
    basket(A, 0, 0.8, 0.72, 0.12, 0.17, 0.2, 12)
    rnd = random.Random(6)
    cols = [["#d8344e", "#c22a44"], ["#f0c030", "#f6d35a"], ["#f4f1e8", "#fbf6e6"], ["#d24a9a", "#e06ab0"], ["#f08a3a"], ["#b79ad8"]]
    for k in range(17):  # bunches: stems, leaves and open flowers, the kinds kept together
        a, r = k * 2.4, 0.33 * ((k % 5) + 0.6) / 5
        c, x, z, h = cols[k % 6], r * cos(a), -0.6 + r * sin(a), 0.3 + 0.12 * (k % 3)
        for j in range(8):
            b = j * 0.8 + k
            e = (x + (0.05 + r * 0.25) * cos(b), 0.84 + h + rnd.uniform(-0.04, 0.05), z + (0.05 + r * 0.25) * sin(b))
            A.add(sweep([(x, 0.84, z), e], 0.004, 3), "#4a7a34")
            leaves(A, [e], 0.05, c, rnd, petals=6)
            leaves(A, [((x + e[0]) / 2, 0.84 + h * 0.6, (z + e[2]) / 2)], 0.11, ["#3f7a34", "#5d9a45"], rnd)
    for k in range(9):
        a = k * 2.4
        leaves(A, [(0.08 * cos(a), 1.06 + 0.03 * (k % 3), 0.72 + 0.08 * sin(a))], 0.05, cols[k % 6], rnd, petals=6)
        leaves(A, [(0.09 * cos(a), 1.02, 0.72 + 0.09 * sin(a))], 0.1, ["#3f7a34"], rnd)


@load("veh_bicycle_vendor")
def fruit(A):
    rnd = random.Random(7)
    for sx in (1, -1):
        basket(A, sx * 0.34, 0.5, -0.55, 0.15, 0.21, 0.26, 14)
        vh_rod(A, (0, 0.76, -0.55), (sx * 0.34, 0.76, -0.55), 0.012, "bamboo" if "bamboo" in MAT else "#b8955a", 5)
        c = ["#e58a22", "#d9702a"] if sx > 0 else ["#7aa63c", "#8fb84a"]
        for k in range(22):
            a, r = k * 2.4, 0.17 * (k / 22) ** 0.5
            A.add(sphere(0.042, 8, 5), rnd.choice(c), M(sx * 0.34 + r * cos(a), 0.78 + 0.05 * (1 - r / 0.17), -0.55 + r * sin(a)))
    crate(A, 0, 0.75, -0.58, 0.32, 0.16, 0.36, "plastic_blue")
    for k in range(10):  # bánh mì: tapered loaves with a scored crust
        x, y = -0.12 + 0.06 * (k % 5), 0.87 + 0.055 * (k // 5)
        A.add(loft([rsec(w, y - w / 2, y + w / 2, z, w * 0.45) for z, w in ((-0.74, 0.018), (-0.7, 0.045), (-0.58, 0.058), (-0.46, 0.045), (-0.42, 0.018))]), rnd.choice(["#c98f45", "#d6a05a", "#bd8138"]), M(x, 0, 0))


@load("veh_moto_highland")
def maize(A):
    rnd = random.Random(9)
    board(A, 0.76, 0.9, 0.55)
    for x, y in ((0.26, 0.9), (-0.26, 0.9), (0.0, 1.17)):
        A.add(lathe([(0.0, -0.32), (0.12, -0.32), (0.17, -0.24), (0.18, 0.1), (0.15, 0.25), (0.05, 0.32), (0.0, 0.32)], 12), rnd.choice(["#cbbd92", "#d8cba6", "#e4dfd0"]), M(x, y, -0.7, pi / 2, 0, 0, 1, 1, 0.85))
    for k in range(16):  # maize in the husk, tied in pairs over the sacks
        a = k * 2.4
        x, z = 0.3 * cos(a) * (k % 4) / 3, -0.7 + 0.2 * sin(a)
        y = 1.36 - 0.35 * abs(x)
        A.add(loft([rsec(w, -w / 2, w / 2, q, w * 0.45) for q, w in ((-0.09, 0.02), (-0.06, 0.045), (0.05, 0.04), (0.09, 0.012))]), rnd.choice(["#e2b13a", "#d99f2a", "#ecc45a"]), M(x, y, z, 0.3, a, 0))
        leaves(A, [(x, y, z)] * 2, 0.13, ["#d8cfa0", "#c9bd84"], rnd)
    for k in range(9):
        A.add(cyl(rnd.uniform(0.018, 0.032), rnd.uniform(0.015, 0.028), 1.05, 6), rnd.choice(["#6a4c33", "#7a5a3e", "#5a4030"]), M(0.0, 0.6 + 0.05 * (k % 3), -0.98 - 0.045 * (k // 3), 0.04 * (k % 2), rnd.uniform(-0.05, 0.05), pi / 2))


def bed(fn):
    """A load for the three-wheeler's tray: floor 0.6 m up, x ±0.55, z -1.45 to -0.05."""
    return lambda A: fn(A, 0.6)


@load("veh_bagac")
@bed
def jugs(A, y):
    for i in range(4):
        for j in range(3):
            jug(A, (j - 1) * 0.33, y, -0.24 - 0.34 * i)


@load("veh_bagac_sand")
@bed
def cement(A, y):
    for lay in range(3):
        for i in range(3 if lay < 2 else 2):
            for j in range(2):
                sack(A, (j - 0.5) * 0.52, y + 0.09 + 0.17 * lay, -0.35 - 0.42 * i - 0.1 * (lay % 2), 0.19, 0.3, ["#b9b6ae", "#aaa79e", "#c4c0b6"][(i + j + lay) % 3], 0.05 * (i - j), 0.5)


@load("veh_bagac_scrap")
@bed
def scrap(A, y):
    rnd = random.Random(5)
    for k in range(16):  # flattened cartons, tied in bales
        A.add(box(rnd.uniform(0.8, 1.02), 0.03, rnd.uniform(0.6, 0.72)), rnd.choice(["#b08a5a", "#a57d4e", "#c4a274", "#94744a"]), M(rnd.uniform(-0.03, 0.03), y + 0.02 + 0.033 * (k // 2), -0.42 - 0.68 * (k % 2), 0, rnd.uniform(-0.06, 0.06), rnd.uniform(-0.02, 0.02)))
    top = y + 0.3
    for x, z, c in ((0.28, -0.4, "#dfe4e2"), (-0.27, -0.55, "#7f9db5"), (0.05, -1.1, "#e8e4da")):  # knotted sacks of bottles
        A.add(lathe([(0.0, 0.0), (0.2, 0.02), (0.26, 0.16), (0.24, 0.32), (0.12, 0.44), (0.04, 0.48), (0.07, 0.55), (0.0, 0.55)], 12), c, M(x, top, z, 0.08, x, 0.06))
    for k in range(6):
        A.add(cyl(0.035, 0.035, 0.24, 8), rnd.choice(["#4f8f5a", "#c9dbe0", "#7a4a26"]), M(-0.3 + 0.1 * k, top + 0.05, -0.85 + 0.03 * (k % 2), pi / 2, 0.3 * k, 0))
    for k in range(4):
        A.add(box(0.5, 0.012, 0.36), "rust", M(-0.25, top + 0.03 + 0.05 * k, -1.15, 0.1 * k, 0.5 * k, 0.12))
    R, c = 0.19, (0.3, top + 0.42, -1.05)  # a floor fan: guard rings, blades, foot
    for r in (R, R * 0.6, R * 0.25):
        A.add(sweep([(c[0] + r * cos(k * pi / 8), c[1] + r * sin(k * pi / 8), c[2]) for k in range(17)], 0.005, 3), "#dcd9d0")
    for k in range(3):
        A.add(box(0.07, 0.15, 0.006), "#5a8ab0", M(c[0] + 0.08 * sin(k * 2.1), c[1] + 0.08 * cos(k * 2.1), c[2], 0, 0.4, -k * 2.1))
    vh_rod(A, (c[0], top, c[2]), c, 0.014, "#dcd9d0", 6)
    A.add(cyl(0.13, 0.15, 0.03, 12), "#dcd9d0", M(c[0], top + 0.015, c[2]))


@load("veh_bagac_furniture")
@bed
def furniture(A, y):
    A.add(box(0.98, 1.5, 0.46), "wood", M(0, y + 0.77, -1.15), bev=0.008)  # wardrobe: two panelled doors, plinth, cornice
    A.add(box(1.04, 0.05, 0.5), "wood_dark", M(0, y + 1.54, -1.15), bev=0.01)
    A.add(box(1.0, 0.07, 0.47), "wood_dark", M(0, y + 0.035, -1.15))
    for sx in (1, -1):
        for yy, h in ((0.45, 0.55), (1.12, 0.65)):
            A.add(box(0.38, h, 0.012), "wood_dark", M(sx * 0.245, y + yy, -1.385), bev=0.004)
        A.add(cyl(0.009, 0.009, 0.12, 6), "chrome", M(sx * 0.03, y + 0.8, -1.395))
    A.add(box(0.012, 1.42, 0.012), "#2a1f16", M(0, y + 0.79, -1.382))
    for sx in (1, -1):  # two chairs, one upside down on the other's seat
        for lx in (1, -1):
            for lz in (1, -1):
                A.add(box(0.032, 0.44 if lz > 0 else 0.86, 0.032), "wood_dark", M(sx * 0.27 + lx * 0.17, y + (0.22 if lz > 0 else 0.43), -0.5 + lz * 0.17))
        A.add(box(0.4, 0.03, 0.4), "wood", M(sx * 0.27, y + 0.45, -0.5), bev=0.006)
        for h in (0.62, 0.72, 0.82):
            A.add(box(0.32, 0.045, 0.018), "wood", M(sx * 0.27, y + h, -0.67))
    A.add(lathe([(0.0, -0.45), (0.13, -0.45), (0.17, -0.42), (0.17, 0.42), (0.13, 0.45), (0.0, 0.45)], 14), "#c98f98", M(0, y + 0.64, -0.46, 0, 0, pi / 2))
    for x in (0.25, -0.25):
        A.add(lathe([(0.172, -0.012), (0.176, 0.0), (0.172, 0.012)], 14), "#f0ede2", M(x, y + 0.64, -0.46, 0, 0, pi / 2))


@load("veh_cargo_trike")
@bed
def crates(A, y):
    crate(A, 0.28, y, -0.35, col="plastic_red")
    crate(A, -0.28, y, -0.35, col="plastic_blue")
    crate(A, 0.28, y + 0.28, -0.35, col="plastic_blue")
    crate(A, 0.28, y, -0.75, col="plastic_blue")
    rnd = random.Random(12)
    for x, yy, z in ((-0.28, y + 0.2, -0.35), (0.28, y + 0.48, -0.35), (0.28, y + 0.2, -0.75)):
        for k in range(12):
            A.add(sphere(0.06, 8, 5), rnd.choice(["#c23a2a", "#d65a35"]) if x > 0 else rnd.choice(["#6f9a3a", "#86ad48"]), M(x + 0.15 * cos(k * 2.4) * (k % 4) / 3, yy + 0.02 * (k % 3), z + 0.1 * sin(k * 2.4)))
    for i in range(2):
        sack(A, -0.26, y + 0.12 + 0.19 * i, -0.95, 0.2, 0.32, ["#e6e0d0", "#d8c9a0"][i], 0.1 * i, 0.55)
    sack(A, 0.27, y + 0.12, -1.2, 0.2, 0.3, "#c9d2d8", 0.1, 0.55)


@load("veh_schoolbus")
def school(A):
    A.add(box(1.0, 0.24, 0.05), "sign_white", M(0, 3.05, 3.85), bev=0.02)  # the roof boards, no text
    A.add(box(1.0, 0.24, 0.05), "sign_white", M(0, 3.02, -4.05), bev=0.02)


# ---------------------------------------------------------------- craft and field scenes of vnkit_d_street.py
FIGS, _FIG, _BLOB, _ADD = [], st_fig, blob, Asset.add  # noqa: F821
BAND = {"go_lim": "wood", "gach_bat_trang": "brick", "be_da_cham": "#d8d0c0", "phen_tre": "bamboo", "inox": "steel"}


def _figure(A, m=None, pose="stand", s=1.0, hat=None, **kw):
    """The scene's worker: nothing drawn, its place and hands kept for compose.mjs."""
    m = m or M()
    torso, hands = _FIG(Asset("_", "_"), m, pose, s=s, hat=hat, **{k: v for k, v in kw.items() if k != "apron"})
    FIGS.append({"at": [round(m[i][3], 3) for i in range(3)], "yaw": round(atan2(m[0][2], m[2][2]), 3), "pose": pose, "s": s,
                 "hands": [[round(h[i][3], 3) for i in range(3)] for h in hands]})
    if hat == "veil":  # a net on the hat: hoops and threads
        c = m @ M(0, 1.5 * s, 0.02)
        for y, r in ((0.1, 0.2), (-0.04, 0.2), (-0.18, 0.19)):
            A.add(sweep([(r * cos(k * pi / 8), y, r * sin(k * pi / 8)) for k in range(17)], 0.004, 3), "#3c3a36", c)
        for k in range(24):
            a = k * pi / 12
            A.add(sweep([(0.2 * cos(a), 0.1, 0.2 * sin(a)), (0.19 * cos(a), -0.18, 0.19 * sin(a))], 0.002, 3), "#3c3a36", c)
    return torso, hands


def _add(self, part, col, m=None, **kw):
    """Asset.add for the scenes: a trim sheet's band as its plain material; a round clump of leaves as leaves."""
    kw = {k: v for k, v in kw.items() if k in ("tint", "flat", "bev", "rough", "metal")}
    if getattr(part, "leafy", False) and col not in MAT and hexc(col)[1] > max(hexc(col)[0], hexc(col)[2]):  # noqa: F821
        V = xf(part, m or M())[0]  # noqa: F821
        lo, hi = ([f(v[i] for v in V) for i in range(3)] for f in (min, max))
        rnd = random.Random(len(self.F))
        c, r = [(lo[i] + hi[i]) / 2 for i in range(3)], [(hi[i] - lo[i]) / 2 for i in range(3)]
        _ADD(self, ([tuple(c[i] + (v[i] - c[i]) * 0.84 for i in range(3)) for v in V], part[1]), "#35602a")  # (the dark inside of the bush)
        return leaves(self, in_ball(rnd, round(330 * r[0] * r[2] / 0.16), c, r, 0.82), 0.13, [col, "#5f9446", "#3f7a34"], rnd)
    return _ADD(self, part, W1 if kw.get("tint") and col == "#c4302b" else col, m, **kw)  # (the cherries take the whole paint)


class Clump(tuple):
    leafy = True


def scene(fn):
    def run(A):
        g = [fn.__globals__] + [ST_NK]  # noqa: F821
        old = [{k: d.get(k) for k in ("st_fig", "st_puff", "blob")} for d in g]
        for d in g:
            d.update(st_fig=_figure, st_puff=lambda *a, **k: None, blob=lambda *a, **k: Clump(_BLOB(*a, **k)))
        Asset.add, Asset.add_trim = _add, lambda self, part, col, trim, m=None, **k: _add(self, part, BAND.get(trim["band"] if isinstance(trim, dict) else trim, col), m, **k)
        try:
            fn(A)
        finally:
            Asset.add = _ADD
            for d, o in zip(g, old):
                d.update(o)
    return run


for _n in ("artisan_artisan", "artisan_carpenter", "artisan_cook", "artisan_incense", "artisan_kiln", "artisan_loom", "artisan_potter", "artisan_smith",
           "picker_coffee", "picker_tea", "worker_salt", "beekeeper", "kite_flyers", "fish_traps", "fisher_chai", "vendor_ganh_flowers"):
    LOADS[_n] = scene(globals()[_n])


# ---------------------------------------------------------------- what the walkers hold (figure at the origin, facing +z, 1.66 m)
@load("walker_child")
def ball(A):
    A.add(sphere(0.11, 12, 8), "#e8463a", M(-0.16, 0.11, 0.3))
    A.add(lathe([(0.111, -0.016), (0.1135, 0.0), (0.111, 0.016)], 14), "#f6f2ea", M(-0.16, 0.11, 0.3, 0.5, 0, 0.3))


@load("walker_teen")
def phone(A):
    A.add(box(0.074, 0.15, 0.009), "#1c1e22", M(0.05, 1.17, 0.36, -0.75), bev=0.003)
    A.add(box(0.066, 0.138, 0.002), "#bcd8e8", M(0.05, 1.17, 0.36, -0.75) @ M(0, 0, -0.0055))


@load("walker_tourist")
def backpack(A):
    m = M(0, 1.17, -0.235)
    A.add(loft([rsec(w, -h, h, z, 0.05) for z, w, h in ((-0.13, 0.13, 0.24), (-0.09, 0.16, 0.29), (0.06, 0.17, 0.31), (0.1, 0.15, 0.29))]), W1, m, tint=2)
    A.add(loft([rsec(w, -h, h, z, 0.03) for z, w, h in ((-0.05, 0.1, 0.09), (0.02, 0.12, 0.11))]), W1, m @ M(0, -0.1, -0.13), tint=2)
    A.add(capsule(0.06, 0.3, 10, 3), "#6a7a52", m @ M(0, 0.36, 0, 0, 0, pi / 2))  # the sleeping mat
    for sx in (1, -1):
        A.add(sweep([(sx * 0.1, 0.26, 0.09), (sx * 0.12, 0.31, 0.19), (sx * 0.13, 0.22, 0.335), (sx * 0.14, 0.02, 0.345), (sx * 0.16, -0.18, 0.2), (sx * 0.12, -0.24, 0.09)], 0.019, 5), "#2c3036", m)
        A.add(cyl(0.035, 0.035, 0.2, 10), "#8fc3e6", m @ M(sx * 0.19, -0.16, 0.0))


@load("walker_school_ao_trang")
def satchel(A):
    m = M(-0.23, 0.92, -0.03, 0, 0.1, 0.06)
    A.add(box(0.1, 0.27, 0.34), W1, m, tint=1, bev=0.02)
    A.add(box(0.012, 0.15, 0.33), W1, m @ M(-0.056, 0.06, 0), tint=1)
    A.add(sweep([(-0.2, 1.04, 0.12), (-0.16, 1.3, 0.09), (-0.1, 1.4, 0.0), (-0.15, 1.3, -0.12), (-0.2, 1.04, -0.17)], 0.013, 4), "#5a4636")


@load("walker_umbrella")
def umbrella(A):
    c, n = (0.12, 1.86, 0.14), 8
    A.add(cyl(0.007, 0.007, 0.92, 6), "steel", M(c[0], 1.53, c[2]))
    A.add(sweep([(c[0], 1.1, c[2]), (c[0], 1.02, c[2]), (c[0] + 0.03, 0.99, c[2])], 0.013, 6), "#2a2622")
    rim = lambda r, y, k, dip=0.0: (c[0] + r * cos(k * pi / n), y - dip * (k % 2 == 0), c[2] + r * sin(k * pi / n))  # noqa: E731  (rib, then the slack of the cloth between two)
    V = [(c[0], c[1] + 0.27, c[2])] + [rim(r * (1 if k % 2 == 0 else 0.955), y, k) for r, y in ((0.2, 2.1), (0.4, 2.02), (0.55, 1.88)) for k in range(2 * n)]
    F = [(0, 1 + (k + 1) % (2 * n), 1 + k) for k in range(2 * n)] + [(1 + i * 2 * n + k, 1 + i * 2 * n + (k + 1) % (2 * n), 1 + (i + 1) * 2 * n + (k + 1) % (2 * n), 1 + (i + 1) * 2 * n + k) for i in range(2) for k in range(2 * n)]
    A.add((V, F), W1, tint=1)
    for k in range(0, 2 * n, 2):
        vh_rod(A, rim(0.54, 1.875, k), (c[0], 2.105, c[2]), 0.003, "steel", 3)
    A.add(cyl(0.006, 0.01, 0.06, 6), "steel", M(c[0], 2.16, c[2]))


@load("walker_lottery")
def tickets(A):
    m, rnd = M(0, 1.0, 0.36, -0.6), random.Random(4)
    A.add(box(0.44, 0.012, 0.32), "wood", m @ M(0, 0, 0, pi / 2) @ M(0, 0, 0), bev=0.003)
    for r in range(4):
        for k in range(5):
            A.add(box(0.078, 0.066, 0.003), rnd.choice(["#e6b23a", "#e6798a", "#8fc0e0", "#a8d08a", "#f0e6c8"]), m @ M(-0.168 + 0.084 * k, 0.112 - 0.075 * r, 0.009, 0, 0, rnd.uniform(-0.04, 0.04)))
    A.add(sweep([(0.2, 1.08, 0.3), (0.14, 1.36, 0.06), (0.0, 1.43, -0.07), (-0.14, 1.36, 0.06), (-0.2, 1.08, 0.3)], 0.007, 4), "#3a332c")


@load("walker_vendor_basket")
def tray(A):
    m, rnd = M(0.29, 0.98, 0.12, 0, 0, 0.1), random.Random(5)
    A.add(lathe([(0.0, 0.0), (0.24, 0.0), (0.27, 0.05), (0.28, 0.055), (0.255, 0.055), (0.23, 0.012), (0.0, 0.012)], 20), "rattan", m)
    for k in range(26):
        a, r = k * 2.4, 0.2 * (k / 26) ** 0.5
        kind = (k // 9) % 3
        A.add(sphere((0.042, 0.036, 0.048)[kind], 9, 6), (["#e8b030", "#dca22c"], ["#7ab048", "#8dbd52"], ["#d8483a", "#c93a34"])[kind][k % 2], m @ M(r * cos(a), 0.045 + 0.03 * (r < 0.1), r * sin(a), 0, a, 0, 1, 0.92, 1))


@load("walker_farmer_hoe")
def hoe(A):
    m = M(0.19, 1.36, 0.0, -1.2, 0.05, 0)
    A.add(cyl(0.015, 0.018, 1.35, 8), "wood", m @ M(0, 0.05, 0))
    A.add(loft([rsec(w, -0.004, 0.004, z, 0.002) for z, w in ((0.0, 0.05), (0.08, 0.085), (0.22, 0.09))]), "steel_dark", m @ M(0, -0.61, 0.0, 0.15))
    A.add(box(0.045, 0.06, 0.05), "steel_dark", m @ M(0, -0.61, 0))


@load("walker_buffalo_herder")
def switch(A):
    A.add(sweep([(-0.2, 0.86, 0.22), (-0.2, 1.05, 0.55), (-0.19, 1.16, 0.95)], [0.009, 0.007, 0.003], 5), "bamboo")


@load("walker_construction")
def bucket(A):
    m = M(-0.27, 0.36, 0.06)
    A.add(lathe([(0.0, 0.0), (0.1, 0.0), (0.135, 0.24), (0.142, 0.245), (0.13, 0.245), (0.12, 0.2), (0.0, 0.2)], 16), "#2b2d31", m)
    A.add(sweep([(0.0, 0.24, 0.135), (0.0, 0.38, 0.05), (0.0, 0.4, 0.0), (0.0, 0.38, -0.05), (0.0, 0.24, -0.135)], 0.005, 5), "steel", m)
    A.add(cyl(0.12, 0.12, 0.01, 14), "#9b978e", m @ M(0, 0.205, 0))


@load("duck_herder")
def pole(A):
    A.add(sweep([(-0.3, 0.0, 0.26), (-0.32, 1.5, 0.12), (-0.36, 3.05, -0.1)], [0.017, 0.014, 0.008], 7), "bamboo")
    n = 8  # a red rag tied near the tip, hanging in folds
    V = [(-0.355 - 0.42 * u / n, 2.9 - 0.34 * v / 3 - 0.09 * u / n, -0.08 + 0.05 * sin(u * 1.5 + v)) for v in range(4) for u in range(n + 1)]
    A.add((V, [(v * (n + 1) + u, v * (n + 1) + u + 1, (v + 1) * (n + 1) + u + 1, (v + 1) * (n + 1) + u) for v in range(3) for u in range(n)]), "#c0392b")


if __name__ == "__main__":
    import bpy
    comp = sys.argv[sys.argv.index("--") + 1]
    os.makedirs(os.path.join(comp, "loads"), exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    col = bpy.data.collections.new("loads")
    bpy.context.scene.collection.children.link(col)
    for name, fn in LOADS.items():
        A = Asset(name, "loads", ground=False)  # noqa: F821
        FIGS.clear()
        fn(A)
        if not A.F:
            continue
        r = A.build(col)
        L = r["loops"]
        g = {"sheet": None, "char": None, "load": True, "pos": [round(float(q), 4) for p in L for q in p[0]], "nrm": [round(float(q), 3) for p in L for q in p[1]],
             "col": [round(float(q), 4) for p in L for q in p[2][:3]], "tint": [round(p[2][3] * 2) for p in L], "idx": [i for t in r["tris"] for i in t]}
        json.dump({"figs": FIGS, "groups": [g]}, open(os.path.join(comp, "loads", f"{name}.json"), "w"))
        print("LOAD", name, len(r["tris"]))
