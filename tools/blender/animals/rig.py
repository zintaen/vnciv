"""A sculpted skin → a four-legged model with the shared skeleton, its coat and its far copies; and the motions' own file.

    python rig.py skin.blend OUT_FOLDER NAME [size of the pictures, 1024]

Writes NAME.glb (skeleton named as in four.py, two pictures, no motion in it), NAME_lod1.glb and NAME_lod2.glb (simpler, coloured by corner), and
four.glb: the skeleton's motions alone, which every animal of this build shares. One half is made and mirrored, so both sides are the same."""
import io
import json
import math
import struct
import sys

import bpy
import bmesh  # (it comes with bpy, after it)
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

import dog as S
import dog_numbers as N
import four as F

TRIS = (13000, 2600, 800)
LONG = .032  # m: the longest hair the file can say (world/fur.js)
FPS = {"idle": 12, "sit": 12, "lie": 12, "sleep": 10, "rise": 24, "struck": 30, "sniff": 15, "scratch": 40, "bark": 40, "walk": 38, "trot": 60, "run": 100, "limp": 30, "graze": 15, "poo": 15, "pee": 18, "pee_squat": 15, "scrape": 38, "pant": 38, "swish": 20, "wallow": 12, "rear": 20, "ruminate": 24}
g2b = lambda p: (p[0], -p[2], p[1])  # noqa: E731  (glTF's space to Blender's)
b2g = lambda P: np.stack([P[..., 0], P[..., 2], -P[..., 1]], -1)  # noqa: E731
ramp = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1)  # noqa: E731
soft = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(ramp(a, b, x))  # noqa: E731
A = F.Animal(N.JOINTS)
A.shut = F.SHUT  # (its jaw is built open)
MOVES, EXTRA = "four", dict(plan="four", kg=15.)  # the motions' file; what the model says of itself
# What is the yellow dog's own here: keep, own, flow, coat, length, small, lid_axis, open_skin. herd.py puts other animals' in their place.


def lin(c):
    c = np.asarray(c, float) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)


def keep(V):
    """How much of its corners a place keeps when the skin is thinned, 0..1 (Blender's space)"""
    return .30 + .70 * (1 - ramp(.01, .03, np.linalg.norm(S.headframe(V) - S.EYE, axis=1))) + .35 * ((V[:, 1] < -.22) & (V[:, 2] > .46)) + .40 * (V[:, 2] < .05)


def open_skin(src):
    bpy.ops.wm.open_mainfile(filepath=src)
    return bpy.data.objects["skin"]


# --- the skin's half, thinned and unwrapped -----------------------------------------------------------------------------------------
def half(src, tris):
    """(points, faces, a corner's uv, of x >= 0), Blender's space, from the full skin"""
    bpy.ops.object.select_all(action="DESELECT")
    o = src.copy()
    o.data = src.data.copy()
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    b = bmesh.new()
    b.from_mesh(o.data)
    bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True, dist=1e-6)
    b.to_mesh(o.data)
    head = o.vertex_groups.new(name="head")  # the head and the paws keep more of their corners: the lids, the lips, the toes
    V = np.array([v.co for v in o.data.vertices])
    w = keep(V)
    for q in range(1, 21):
        i = np.nonzero(np.round(np.clip(w, .05, 1) * 20) == q)[0]
        if len(i):
            head.add(i.tolist(), q / 20, "REPLACE")
    m = o.modifiers.new("d", "DECIMATE")
    if tris > 5000:
        m.vertex_group, m.invert_vertex_group, m.vertex_group_factor = "head", True, 1.
    m.ratio = tris / 2 / len(o.data.polygons)
    for _ in range(9):  # (the weights change what a ratio gives)
        n = sum(len(p.vertices) - 2 for p in o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons)
        if abs(n - tris / 2) < .03 * tris:
            break
        m.ratio *= (tris / 2) / n
    bpy.ops.object.modifier_apply(modifier="d")
    b = bmesh.new()
    b.from_mesh(o.data)
    bmesh.ops.triangulate(b, faces=b.faces)
    for e in b.edges:
        if e.is_boundary:
            for v in e.verts:
                v.co.x = 0
    bmesh.ops.dissolve_degenerate(b, dist=1e-5, edges=b.edges)
    bmesh.ops.triangulate(b, faces=b.faces)
    b.to_mesh(o.data)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=.003, area_weight=.4)
    bpy.ops.uv.pack_islands(rotate=True, margin=.003)
    bpy.ops.object.mode_set(mode="OBJECT")
    U = np.array([u.uv for u in o.data.uv_layers.active.data])
    T = np.array([p.vertices[:] for p in o.data.polygons])
    P = np.array([v.co for v in o.data.vertices])
    P[:, 2] = np.maximum(P[:, 2], 0)  # (thinning leaves no corner under the ground)
    bpy.data.objects.remove(o)
    return P, T, U.reshape(-1, 3, 2)


def whole(P, T, U):
    """Both sides: (points, faces, uv a corner, which point of the half each is, side of each point)"""
    mid = np.abs(P[:, 0]) < 1e-6
    to = np.where(mid, np.arange(len(P)), len(P) + np.cumsum(~mid) - 1)
    Q = np.concatenate([P, P[~mid] * [-1, 1, 1]])
    of = np.concatenate([np.arange(len(P)), np.nonzero(~mid)[0]])
    return Q, np.concatenate([T, to[T][:, ::-1]]), np.concatenate([U, U[:, ::-1]]), of, np.concatenate([np.zeros(len(P), int), np.ones((~mid).sum(), int)])


# --- which bone moves which point ----------------------------------------------------------------------------------------------------
def heat(Q, T, cell=0):
    """Blender's bone heat, on the closed skin. → weights by F.BONES. cell: on a copy made of even cells of that size (the solver gives up on some skins)"""
    m = bpy.data.meshes.new("w")
    m.from_pydata(Q.tolist(), [], T.tolist())
    o = bpy.data.objects.new("w", m)
    if cell:
        r = o.modifiers.new("r", "REMESH")
        r.mode, r.voxel_size = "VOXEL", cell
        bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="r")
        bpy.context.scene.collection.objects.unlink(o)
        m = o.data
    a = bpy.data.objects.new("rig", bpy.data.armatures.new("rig"))
    for x in (o, a):
        bpy.context.scene.collection.objects.link(x)
    bpy.context.view_layer.objects.active = a
    bpy.ops.object.mode_set(mode="EDIT")
    tips = {"head": (0, .515, .385), "tail5": (0, .600, -.262), **{f"{q}toe_{s}": A.ball[q + s] + [0, -.012, .036] for q in "fh" for s in "LR"}}
    nxt = {"pelvis": "spine1", "spine1": "spine2", "spine2": "chest", "chest": "neck1", "neck1": "neck2", "neck2": "head", **{f"tail{i}": f"tail{i + 1}" for i in range(1, 5)},
           **{f"{x}_{s}": f"{y}_{s}" for s in "LR" for x, y in (("scapula", "humerus"), ("humerus", "radius"), ("radius", "fpaw"), ("fpaw", "ftoe"), ("femur", "tibia"), ("tibia", "hpaw"), ("hpaw", "htoe"))}}
    for b in F.BONES:
        if b in tips or b in nxt:
            e = a.data.edit_bones.new(b)
            e.head, e.tail = g2b(A.at[b]), g2b(tips[b] if b in tips else A.at[nxt[b]])
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    a.select_set(True)
    bpy.context.view_layer.objects.active = a
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    W = np.zeros((len(m.vertices), len(F.BONES)))
    names = [F.BONES.index(g.name) for g in o.vertex_groups]
    for v in m.vertices:
        for g in v.groups:
            W[v.index, names[g.group]] = g.weight
    at = np.array([v.co for v in m.vertices])
    bpy.data.objects.remove(o)
    bpy.data.objects.remove(a)
    bad = int((W.sum(1) < .01).sum())
    print("points no bone took:", bad, "of", len(W))
    if bad > len(W) / 2:
        if cell > .03:
            sys.exit("no bone takes this skin")
        return heat(Q, T, cell * 1.4 or np.ptp(Q[:, 1]) / 110)
    return W[cKDTree(at).query(Q)[1]] if cell else W


def weights(Q, T):
    """Four bones a point; what heat cannot know (jaw, ears, belly, what must stay stiff) by rule."""
    B, W = {b: i for i, b in enumerate(F.BONES)}, heat(Q, T)
    G = b2g(Q)
    bad = W.sum(1) < .01
    if bad.any():
        W[bad] = W[~bad][cKDTree(Q[~bad]).query(Q[bad])[1]]
    W /= W.sum(1, keepdims=True)
    for s, q in (("L", 1), ("R", -1)):  # a leg's bones leave the other side alone
        off = [B[b] for b in F.BONES if b.endswith("_" + s) and b[:3] not in ("ear", "lid")]
        W[:, off] *= soft(-.004, .010, G[:, 0] * q)[:, None]
    stiff, fold = own(W, Q, G, B)
    # smoothed a little along the skin where it bends most
    E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    n = np.bincount(E.ravel(), minlength=len(Q))[:, None]
    for k_ in range(14):
        soft_ = 1 - stiff if k_ < 2 else (1 - stiff) * np.clip(fold, 0, 1)[:, None]
        M = np.zeros_like(W)
        np.add.at(M, E[:, 0], W[E[:, 1]])
        np.add.at(M, E[:, 1], W[E[:, 0]])
        W = W * (1 - soft_) + (W * .5 + M / np.maximum(n, 1) * .5) * soft_
    I = np.argsort(-W, 1)[:, :4]
    w4 = np.take_along_axis(W, I, 1)
    w4[w4 < .02] = 0
    return I, w4 / w4.sum(1, keepdims=True)


def own(W, Q, G, B):
    """The dog's rules, on the weights W in place → (what stays stiff, where the skin is smoothed further)"""
    legs = [B[b] for b in F.BONES if b.startswith(("scapula", "humerus"))]
    c = .9 * soft(.052, .022, np.abs(G[:, 0])) * soft(-.02, .03, G[:, 2]) * soft(.20, .23, G[:, 1])  # the breastbone goes with the ribs, not with the arms
    W[:, B["spine2"]] += (W[:, legs] * c[:, None]).sum(1)
    W[:, legs] *= (1 - c)[:, None]
    h = S.headframe(Q, fold=False)
    hf = np.abs(h[:, 0])
    # the head is one stiff thing from just behind the cheeks forward
    above = soft(.38, .43, G[:, 1])  # (the forelegs stand under the head)
    k = soft(-.100, -.060, h[:, 1]) * above
    W *= (1 - k)[:, None]
    W[:, B["head"]] += k
    H = np.stack([hf, h[:, 1], h[:, 2]], -1).astype(np.float32)
    j = S.shut(H)
    low = np.minimum(S.cone(j, (0, -.045, -.046), (0, .054, -.0465), *S.CHIN), S.ell(j, (0, .010, -.0395), (.0125, .036, .0042)))
    up = np.minimum(S.cone(H, (0, -.012, -.013), (0, .060, -.0185), *S.MUZ), S.cone(H, (.011, .040, -.029), (.010, .066, -.030), (.0110, .0095), (.0100, .0085)))
    jw = soft(-.002, .006, up - low) * soft(-.050, -.012, h[:, 1]) * (h[:, 2] < .005)
    jw = np.maximum(jw, soft(-.034, -.044, h[:, 2]) * soft(-.050, -.012, h[:, 1]) * (hf < .04) * (j[:, 2] < -.030)) * above
    U = (H - np.array([.031, -.050, .034], np.float32)) @ F.unit(np.array([.30, -.10, .95])).astype(np.float32)
    ew = soft(.000, .022, U) * (S.ear(H) < .006)
    for b, w in (("jaw", jw), *((f"ear_{s}", ew * (np.sign(h[:, 0]) == q)) for s, q in (("L", 1), ("R", -1)))):
        W *= (1 - w)[:, None]
        W[:, B[b]] += w
    tr = [B[b] for b in ("spine1", "spine2", "chest")]  # the belly and the ribs' lower half breathe
    w = .75 * soft(.40, .31, G[:, 1]) * soft(-.16, -.09, G[:, 2]) * soft(.09, .02, G[:, 2])
    W[:, B["belly"]] += (W[:, tr] * w[:, None]).sum(1)
    W[:, tr] *= (1 - w)[:, None]
    th = [B[f"{b}_{q}"] for b in ("femur", "tibia") for q in "LR"]  # the flank in front of the knee and the groin stay with the hip (else a lifted thigh drags a web of skin from the belly)
    c = np.maximum(.95 * soft(A.at["tibia_L"][2] + .025, A.at["tibia_L"][2] + .075, G[:, 2]), .8 * soft(.030, .008, np.abs(G[:, 0])) * soft(.24, .29, G[:, 1]))
    W[:, B["pelvis"]] += (W[:, th] * c[:, None]).sum(1)
    W[:, th] *= (1 - c)[:, None]
    stiff = np.maximum(k, jw)[:, None]
    fold = np.exp(-(((G[:, 1] - .29) / .075) ** 2 + ((G[:, 2] - .12) / .095) ** 2)) + np.exp(-(((G[:, 1] - .30) / .07) ** 2 + ((G[:, 2] + .16) / .08) ** 2)) + np.exp(-(((G[:, 1] - A.at["radius_L"][1]) / .04) ** 2 + ((G[:, 2] - A.at["radius_L"][2]) / .04) ** 2))  # the skin of armpit and groin: it goes a long way with either side
    return stiff, fold


# --- the coat --------------------------------------------------------------------------------------------------------------------------
def noise(P, cell, seed=0):
    """Smooth noise in space, 0..1"""
    q = P / cell
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for c in np.ndindex(2, 2, 2):
        k = (i + c) * [73856093, 19349663, 83492791]
        n = (k[..., 0] ^ k[..., 1] ^ k[..., 2]) + seed * 1013
        n = (n ^ (n >> 13)) * 1274126177 & 0x7FFFFFFF
        out = out + np.prod(np.where(c, f, 1 - f), -1) * ((n ^ (n >> 16)) & 0xFFFF) / 65535
    return out


def flow(P, I, w):
    """Which way the hair lies: back along head and trunk, down the legs, out along the tail."""
    d = {b: (0, -.35, -1) for b in F.BONES}
    d |= {b: (0, -.55, -.85) for b in ("neck1", "neck2")} | {"head": (0, .25, -1), "jaw": (0, -.1, -1)}
    for s in "LR":
        d |= {f"{b}_{s}": (0, -1, -.25) for b in ("scapula", "humerus", "radius", "fpaw", "femur", "tibia", "hpaw")} | {f"{b}toe_{s}": (0, -.3, 1) for b in "fh"} | {f"ear_{s}": (0, 1, -.1)}
    for i in range(1, 6):
        d[f"tail{i}"] = tuple(A.at[f"tail{i + 1}"] - A.at[f"tail{i}"]) if i < 5 else (0, .1, 1)
    V = np.array([F.unit(np.array(d[b], float)) for b in F.BONES])
    return (V[I] * w[..., None]).sum(-2)


def coat(P, nrm, bone):
    """The yellow dog's colour (linear) and how rough it is, at points P of the right-handed space; bone(name): the weight of bones that begin so."""
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    mix = lambda C, w, to: C + np.clip(w, 0, 1)[..., None] * (lin(to) - C)  # noqa: E731
    h = S.headframe(np.stack([P[..., 0], -z, y], -1))
    j = S.shut(h)
    C = np.broadcast_to(lin((203, 157, 103)), P.shape).copy()
    patch = noise(P, .055, 3) * .6 + noise(P, .021, 4) * .4
    up = nrm[..., 1]
    hd = np.clip(bone("head") + bone("jaw") + bone("ear"), 0, 1)
    tail = np.clip(bone("tail"), 0, 1)
    trunk = 1 - np.clip(hd + tail, 0, 1)
    leg = np.clip(sum(bone(b) for b in ("radius", "fpaw", "ftoe", "tibia", "hpaw", "htoe")), 0, 1)
    C = mix(C, trunk * soft(-.1, .9, up) * (.55 + .35 * patch) * (1 - leg), (158, 96, 42))  # darker along the back
    C = mix(C, trunk * soft(.034, .006, x + .010 * (patch - .5)) * soft(.40, .43, y) * .62, (84, 52, 30))  # and black-tipped along the spine
    C = mix(C, trunk * np.exp(-((z - .085 - .35 * (y - .45)) / .016) ** 2) * soft(.36, .43, y) * .45, (104, 64, 34))  # a dark stripe down behind the shoulder blade
    C = mix(C, trunk * soft(.10, -.70, up) * .9 * (1 - leg), (232, 204, 162))  # pale below
    C = mix(C, soft(.050, .014, x) * soft(.12, .20, z) * soft(.46, .37, y) * soft(.20, .27, y) * .9, (238, 220, 190))  # the chest
    C = mix(C, leg * (.12 + .5 * soft(.12, .03, y)), (228, 190, 138))  # legs pale towards the paws
    C = mix(C, (leg + .5 * bone("femur") + .5 * bone("humerus")) * soft(.0, -.7, nrm[..., 0] * np.sign(P[..., 0])) * .6, (232, 200, 152))  # and on their inner side
    C = mix(C, tail * soft(-.2, .8, up * .4 + nrm[..., 2] * -.6) * .5 * (1 - bone("tail5")), (140, 84, 38))
    C = mix(C, np.clip(bone("tail5") + .35 * bone("tail4"), 0, 1) * .75, (236, 212, 172))  # a pale tip
    C = C * (1 + .20 * (patch - .5))[..., None]
    C = mix(C, hd * soft(-.004, -.036, h[..., 2]) * soft(.045, .005, h[..., 1]) * .75, (234, 206, 164))  # cheeks and throat
    C = mix(C, hd * soft(.008, .060, h[..., 1] + .014 * (patch - .5) - .30 * np.clip(h[..., 2] + .010, 0, 1)) * .95, (32, 25, 23))  # the black muzzle
    C = mix(C, hd * soft(.030, .0, h[..., 0]) * soft(.010, .040, h[..., 2]) * soft(-.02, .02, h[..., 1]) * .35, (120, 76, 44))
    s, u, n, ball = S.eyeframe(h)
    r = np.sqrt((s / 1.35) ** 2 + (u / .85) ** 2)
    C = mix(C, hd * soft(.0122, .0096, r) * (n > -.004) * np.where(u > 0, .55, .9), (30, 22, 19))  # the lids' dark rim
    C = mix(C, hd * soft(.0075, .0035, np.hypot(np.minimum(np.abs(s + .013), np.abs(s - .013)), (u + .001) * 1.4)) * (n > -.010) * np.where(h[..., 1] > S.EYE[1], .12, .6), (30, 22, 18))  # drawn out at the corners
    C = mix(C, hd * soft(.019, .013, np.hypot(s, u - .015)) * soft(-.012, -.002, n) * .16, (226, 186, 130))
    lip = np.abs(S.cone(h, *S.GAP))
    inside = S.cone(h, *S.GAP) < .0012
    C = mix(C, hd * soft(.0050, .0016, lip) * (h[..., 1] > -.008), (30, 22, 20))  # dark lips
    C = mix(C, hd * inside * (h[..., 1] > -.006), (122, 62, 58))  # the mouth
    C = mix(C, hd * (S.ell(j, (0, .010, -.0395), (.0125, .036, .0042)) < .0009), (196, 106, 104))  # the tongue
    cup = bone("ear") * soft(.1, .6, nrm @ F.unit(np.array([0., .1, 1.]))) * soft(.0, .012, h[..., 2] - .04)
    C = mix(C, cup * (.45 + .4 * patch), (188, 146, 120))  # inside of the ears
    C = mix(C, bone("ear") * (1 - cup) * (.45 + .4 * soft(.075, .115, h[..., 2])), (92, 58, 36))
    nose = hd * (S.ell(h, (0, .0765, -.0118), (.0122, .0098, .0100)) < .0012)
    C = mix(C, nose, (24, 21, 22))
    for x0, y0, k in S.PAWS:  # the clefts between the toes lie in the dark
        qx, qy = (x - x0) / k, (z + y0) / k
        C = mix(C, np.clip(bone("ftoe") + bone("htoe"), 0, 1) * sum(np.exp(-((qx - c * (1 + 9 * (qy - .036))) / .0016) ** 2) for c in (-.0107, 0., .0107)) * soft(.024, .032, qy) * soft(.044, .034, y) * (np.abs(qy - .04) < .03) * .75, (70, 48, 32))
    pads = np.clip(bone("ftoe") + bone("htoe"), 0, 1) * soft(.014, .009, y) * soft(-.45, -.8, up)
    C = mix(C, pads, (44, 36, 34))
    wet = np.maximum(nose, hd * inside)
    hair = np.clip(1 - wet - .5 * cup - pads - (r < .0105) * hd, 0, 1)
    return C, np.where(wet > .5, .34, .95), hair


def length(P, nrm, bone, hair):
    """How long the coat is (m) at points P: short on face and legs, longer on the nape, the breast, the back of the thighs, the tail and the ears' edges."""
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    h = S.headframe(np.stack([P[..., 0], -z, y], -1))
    hd, tail, ear = np.clip(bone("head") + bone("jaw"), 0, 1), np.clip(bone("tail"), 0, 1), np.clip(bone("ear"), 0, 1)
    leg = np.clip(sum(bone(b) for b in ("radius", "tibia", "fpaw", "hpaw")), 0, 1)
    toe = np.clip(bone("ftoe") + bone("htoe"), 0, 1)
    L = np.full(P.shape[:-1], .0058)
    L = L + .0040 * np.clip(bone("neck"), 0, 1) + .003 * soft(.12, .19, z) * soft(.45, .36, y) * soft(.22, .28, y)
    L = L + .007 * soft(-.225, -.255, z) * soft(.26, .30, y) * soft(.42, .38, y)  # the breeches
    L = L * (1 - leg) + .0034 * leg
    L = L * (1 - toe) + .0018 * toe
    L = L * (1 - tail) + (.013 + .008 * soft(.3, -.6, nrm[..., 2] * -.6 + nrm[..., 1] * .4)) * tail
    face = .0024 + .0036 * soft(.018, -.045, h[..., 1])
    L = L * (1 - hd) + face * hd
    A_ = np.array([.30, -.10, .95])
    U = (h - np.array([.031, -.050, .034])) @ (A_ / np.linalg.norm(A_))
    n = np.array([.45, .90, 0]) - A_ / np.linalg.norm(A_) * (np.array([.45, .90, 0]) @ (A_ / np.linalg.norm(A_)))
    a = np.abs((h - np.array([.031, -.050, .034])) @ (lambda v: v / np.linalg.norm(v))(np.cross(n, A_)))
    w = .0285 * np.sqrt(np.clip(1 - np.clip(U / .082, 0, 1) ** 1.7, 0, 1))
    L = L * (1 - ear) + (.0030 + .0065 * soft(-.007, -.001, a - w)) * ear
    return L * hair


def paint(P, T, U, I, w, nrm, size):
    """The half's pictures: colour (sRGB) with roughness, and the hair as a normal map. P, nrm in glTF's space."""
    n = size
    at, no, way, bw = (np.zeros((n, n, k), np.float32) for k in (3, 3, 3, len(F.BONES)))
    cov = np.zeros((n, n), bool)
    fl, full = flow(P, I, w), np.zeros((len(P), len(F.BONES)), np.float32)
    np.put_along_axis(full, I, w.astype(np.float32), 1)
    for t, uv in zip(T, U):
        q = uv * [n, n] - .5
        a, b = np.floor(q.min(0) - 1.5).astype(int), np.ceil(q.max(0) + 1.5).astype(int)
        a, b = np.maximum(a, 0), np.minimum(b, n - 1)
        gx, gy = np.meshgrid(np.arange(a[0], b[0] + 1), np.arange(a[1], b[1] + 1))
        e1, e2 = q[1] - q[0], q[2] - q[0]
        det = e1[0] * e2[1] - e1[1] * e2[0]
        if abs(det) < 1e-9:
            continue
        dx, dy = gx - q[0][0], gy - q[0][1]
        l1, l2 = (dx * e2[1] - dy * e2[0]) / det, (dy * e1[0] - dx * e1[1]) / det
        l0 = 1 - l1 - l2
        inn = np.minimum(np.minimum(l0, l1), l2)
        ok = (inn > -1e-6) | ((inn > -1.6 / math.sqrt(abs(det))) & ~cov[gy, gx])
        L = np.stack([l0, l1, l2], -1)[ok].astype(np.float32)
        yy, xx = gy[ok], gx[ok]
        at[yy, xx], no[yy, xx], way[yy, xx], bw[yy, xx] = L @ P[t], L @ nrm[t], L @ fl[t], L @ full[t]
        cov[yy[inn[ok] > -1e-6], xx[inn[ok] > -1e-6]] = True
    use = np.abs(no).sum(-1) > 0
    p, m, v, bwu = at[use].astype(np.float64), no[use], way[use], bw[use]
    m = m / np.linalg.norm(m, axis=1, keepdims=True)
    v = v - m * (v * m).sum(1, keepdims=True)
    v = v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-6)
    names = {b: i for i, b in enumerate(F.BONES)}
    col, rough, hairy = coat(p, m, lambda q: bwu[:, [i for b, i in names.items() if b.startswith(q)]].sum(1))
    v = v + (noise(p, .012, 8) - .5)[:, None] * np.cross(m, v) * .9  # hair does not lie like a comb
    hair = sum(noise(p + v * d, .0011, 1) for d in np.linspace(-.006, .006, 11)) / 11
    tuft = sum(noise(p + v * d, .0038, 2) for d in np.linspace(-.012, .012, 9)) / 9
    hair = np.clip((hair - .5) * 3.2, -1, 1) * .6 + np.clip((tuft - .5) * 2.6, -1, 1) * .4
    col = col * (1 + .44 * hair * hairy)[:, None]
    img = np.zeros((n, n, 4), np.float32)
    img[use, :3], img[use, 3] = srgb(col), rough
    # the hair's height → its slope along the picture's own axes
    H = np.zeros((n, n), np.float32)
    H[use] = hair * hairy
    w8 = use.astype(np.float32)
    sm = ndimage.gaussian_filter(H * w8, .6) / np.maximum(ndimage.gaussian_filter(w8, .6), 1e-3)
    gx, gy = np.gradient(sm, axis=1), np.gradient(sm, axis=0)
    edge = ndimage.binary_erosion(use, iterations=2)
    N3 = np.stack([-gx * 1.1 * edge, -gy * 1.1 * edge, np.ones_like(H)], -1)
    N3 /= np.linalg.norm(N3, axis=-1, keepdims=True)
    fill = ndimage.distance_transform_edt(~use, return_distances=False, return_indices=True)
    img = img[fill[0], fill[1]]
    print("of the picture used: %.0f %%, a point of it is %.2f mm" % (100 * cov.mean(), 1000 * math.sqrt(area(P, T) / cov.sum())))
    # (row 0 of an array is the bottom in Blender's uv and the top in a file)
    return img[::-1], (N3 * .5 + .5)[::-1]


def area(P, T):
    return np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1).sum() / 2


# --- eyes, lids, teeth: small stiff parts --------------------------------------------------------------------------------------------------
def ball(rings, segs, a0, a1):
    """A sphere's cap about +z from angle a0 to a1 (degrees)"""
    P = [(0, 0, 1)] if a0 == 0 else []
    first = len(P)
    A_ = np.radians(np.linspace(a0, a1, rings + 1))[1 if a0 == 0 else 0:]
    for a in A_:
        P += [(math.sin(a) * math.cos(t), math.sin(a) * math.sin(t), math.cos(a)) for t in np.linspace(0, 2 * math.pi, segs, endpoint=False)]
    T = [(0, first + i, first + (i + 1) % segs) for i in range(segs)] if a0 == 0 else []
    for r in range(len(A_) - 1):
        for i in range(segs):
            a, b, c, d = (first + q * segs + k % segs for q, k in ((r, i), (r, i + 1), (r + 1, i), (r + 1, i + 1)))
            T += [(a, c, d), (a, d, b)]
    return np.array(P, float), np.array(T)


def small(q=1):
    """[(points in glTF's space, normals, faces, bone, colour(s) sRGB, roughness)] of both sides; q: how fine"""
    out = []
    d = F.unit(np.array([.70, .70, .12]))
    s = np.array(S.SLIT)
    s = F.unit(s - d * (s @ d))
    u = np.cross(d, s)
    u *= np.sign(u[2])
    R = np.stack([s if np.linalg.det(np.stack([s, u, d], 1)) > 0 else -s, u, d], 1)
    put = lambda L: b2g(S.world(L))  # noqa: E731
    turned = lambda M: b2g(S.world(M)) - b2g(S.world(np.zeros(3)))  # noqa: E731
    p, t = ball(int(9 * q), int(18 * q), 0, 88)
    a = np.degrees(np.arccos(np.clip(p[:, 2], -1, 1)))
    C = np.zeros((len(p), 3)) + (52, 32, 19)
    C = np.where((a < 44)[:, None], (104, 62, 32), C)
    C = np.where((a < 24)[:, None], (8, 7, 8), C)
    C = np.where((a > 48)[:, None], (52, 34, 24), C)
    C = np.where((a > 60)[:, None], (196, 180, 164), C)
    C[np.argmin(np.linalg.norm(p - F.unit(np.array([.10, .42, .90])), axis=1))] = 255  # a small light from the sky
    eye = (put(S.EYE + p @ R.T * S.REYE), turned(p @ R.T), t, "head", C, .06)
    p, t = ball(int(6 * q), int(16 * q), 0, 56)
    open_ = lid_axis()[1]
    L = p @ R.T
    lid = (put(S.EYE + (L * (S.REYE + .0013)) @ open_.T), turned(L @ open_.T), t, "lid_L", np.where(p[:, 1:2] < -.52, (34, 25, 21), (176, 134, 88)), .9)  # furred, a dark edge where it meets the lower one
    out += [eye, lid]

    def tooth(at, to, r, bone, k=6, colour=(232, 222, 198), rough=.35, own=False):
        """A thin cone; own: at and to stand in Blender's space, else in the head's frame"""
        at, to = np.array(at, float), np.array(to, float)
        v = F.unit(to - at)
        e1 = F.unit(np.cross(v, [1, 0, 0] if abs(v[0]) < .7 else [0, 1, 0]))
        e2 = np.cross(v, e1)
        P = np.array([*(at + r * (math.cos(x) * e1 + math.sin(x) * e2) for x in np.linspace(0, 2 * math.pi, k, endpoint=False)), to])
        P = b2g(P) if own else put(unshut(P) if bone == "jaw" else P)
        c = P[:k].mean(0)
        nn = np.array([F.unit(p - c) for p in P])
        T = np.array([(i, (i + 1) % k, k) for i in range(k)])
        out.append((P, nn, T, bone, np.zeros((k + 1, 3)) + colour, rough))
    if q >= 1:
        tooth((.0095, .064, -.0305), (.0098, .0655, -.0415), .0024, "head")
        tooth((.0066, .0560, -.0410), (.0070, .0580, -.0362), .0017, "jaw")
        for i in range(5):
            f = .046 - i * .011
            tooth((.0112 + i * .0013, f, -.0310), (.0110 + i * .0013, f - .001, -.0360 - .0008 * i), .0033, "head")
            tooth((.0078 + i * .0011, f - .004, -.0415), (.0078 + i * .0011, f - .005, -.0372 + .0003 * i), .0030, "jaw")
        for (x0, y0, k), b in zip(S.PAWS, ("ftoe_L", "htoe_L")):  # nails
            for x, f in S.TOES:
                tooth((x0 + x * 1.06 * k, y0 - (f - .006) * k, .0122 * k), (x0 + x * 1.09 * k, y0 - (f + .0068) * k, .0042 * k), .0038 * k, b, 6, (46, 38, 34), .45, True)
        rnd = np.random.default_rng(5)
        for i in range(9):  # whiskers, and two over the eye
            f, z = .034 + .009 * (i % 3) + rnd.uniform(-.002, .002), -.0165 - .0055 * (i // 3)
            tooth((.0215 - .16 * (f - .034), f, z), (.0215 + rnd.uniform(.028, .040), f - rnd.uniform(.004, .022), z - rnd.uniform(.002, .016)), .00032, "head", 3, (36, 28, 24), .6)
        for i in range(2):
            tooth((.0265 + .003 * i, .0065, .0245), (.040 + .006 * i, .022, .044 - .006 * i), .0003, "head", 3, (40, 30, 24), .6)
    both = []
    for P, n, t, b, C, r in out:
        c = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]])
        t = np.where(((c * n[t].sum(1)).sum(1) < 0)[:, None], t[:, ::-1], t)  # (the head's frame is a mirrored one)
        both += [(P, n, t, b, C, r), (P * [-1, 1, 1], n * [-1, 1, 1], t[:, ::-1], b.replace("_L", "_R"), C, r)]
    return both


def unshut(j):
    """The inverse of dog.shut: from the shut jaw to where it is built, open."""
    c, s = math.cos(S.OPEN), math.sin(S.OPEN)
    f, z = j[..., 1] - S.JAW[0], j[..., 2] - S.JAW[1]
    return np.stack([j[..., 0], S.JAW[0] + f * c + z * s, S.JAW[1] - f * s + z * c], -1)


def lid_axis():
    """(the axis a left lid turns about, glTF's space; its turn from shut to open in the head's frame)"""
    d = F.unit(np.array([.70, .70, .12]))
    s = np.array(S.SLIT)
    s = F.unit(s - d * (s @ d))
    M = F.about(s, F.LID)
    if (M @ d)[2] < 0:
        s, M = -s, M.T
    return b2g(S.world(s)) - b2g(S.world(np.zeros(3))), M


# --- the file ----------------------------------------------------------------------------------------------------------------------------
class Glb:
    def __init__(self):
        self.b, self.j = bytearray(), {"asset": {"version": "2.0", "generator": "vnciv tools/blender/animals"}, "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "accessors": [], "bufferViews": []}

    def view(self, raw, **k):
        while len(self.b) % 4:
            self.b.append(0)
        self.j["bufferViews"].append({"buffer": 0, "byteOffset": len(self.b), "byteLength": len(raw), **k})
        self.b += raw
        return len(self.j["bufferViews"]) - 1

    def acc(self, a, kind, norm=False, box=False, **k):
        t = {np.dtype("float32"): 5126, np.dtype("uint16"): 5123, np.dtype("int16"): 5122, np.dtype("uint8"): 5121, np.dtype("int8"): 5120, np.dtype("uint32"): 5125}[a.dtype]
        w = a
        if a.ndim == 2 and (a.shape[1] * a.itemsize) % 4 and "target" in k:  # (corner data lies on fours)
            pad = (4 - a.shape[1] * a.itemsize % 4) // a.itemsize
            w = np.concatenate([a, np.zeros((len(a), pad), a.dtype)], 1)
            k["byteStride"] = w.shape[1] * a.itemsize
        d = {"bufferView": self.view(w.tobytes(), **k), "componentType": t, "count": len(a), "type": kind}
        if norm:
            d["normalized"] = True
        if box:
            d["min"], d["max"] = np.atleast_1d(a.min(0)).astype(float).tolist(), np.atleast_1d(a.max(0)).astype(float).tolist()
        self.j["accessors"].append(d)
        return len(self.j["accessors"]) - 1

    def bones(self, extras):
        """The skeleton's nodes under one top node → {bone: node}"""
        n0 = len(self.j["nodes"])
        at = {b: n0 + 1 + i for i, b in enumerate(F.BONES)}
        self.j["nodes"].append({"name": extras.pop("name"), "children": [at["root"]], "extras": extras})
        for b in F.BONES:
            p = F.PARENT[b]
            kids = [at[c] for c in F.BONES if F.PARENT[c] == b]
            self.j["nodes"].append({"name": b, "translation": (A.at[b] - (A.at[p] if p else 0)).round(6).tolist(), **({"children": kids} if kids else {})})
        self.j["scenes"][0]["nodes"].append(n0)
        return n0, at

    def save(self, path):
        self.j["buffers"] = [{"byteLength": len(self.b)}]
        s = json.dumps(self.j, ensure_ascii=False, separators=(",", ":")).encode()
        s += b" " * (-len(s) % 4)
        self.b += b"\0" * (-len(self.b) % 4)
        with open(path, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(s) + 8 + len(self.b)) + struct.pack("<II", len(s), 0x4E4F534A) + s + struct.pack("<II", len(self.b), 0x004E4942) + bytes(self.b))


def corners(P, n, T, U, I, w):
    """One entry a corner that differs: (points, normals, uv, bones, weights, faces)"""
    q = np.concatenate([np.repeat(np.arange(len(T)), 3)[:, None] * 0 + T.ravel()[:, None], np.round(U.reshape(-1, 2) * 65535).astype(int)], 1)
    k, inv = np.unique(q, axis=0, return_inverse=True)
    return P[k[:, 0]], n[k[:, 0]], k[:, 1:] / 65535, I[k[:, 0]], w[k[:, 0]], inv.reshape(-1, 3), k[:, 0]


def prim(g, P, n, T, I, w, mat, U=None, C=None, RM=None, fur=None):
    w8 = np.floor(w * 255 + .5).astype(int)
    w8[np.arange(len(w8)), w8.argmax(1)] += 255 - w8.sum(1)
    # (places to 0.12 mm: the file packs a third smaller)
    a = {"POSITION": g.acc((np.round(P * 8192) / 8192).astype(np.float32), "VEC3", box=True, target=34962), "NORMAL": g.acc(np.round(n / np.linalg.norm(n, axis=1, keepdims=True) * 127).astype(np.int8), "VEC3", True, target=34962),
         "JOINTS_0": g.acc(I.astype(np.uint8), "VEC4", target=34962), "WEIGHTS_0": g.acc(w8.astype(np.uint8), "VEC4", True, target=34962)}
    if U is not None:
        a["TEXCOORD_0"] = g.acc(np.round(np.stack([U[:, 0], 1 - U[:, 1]], 1).clip(0, 1) * 65535).astype(np.uint16), "VEC2", True, target=34962)
    if C is not None:
        a["COLOR_0"] = g.acc(np.round(np.c_[C, np.ones(len(C))].clip(0, 1) * 255).astype(np.uint8), "VEC4", True, target=34962)
        a["_RM"] = g.acc(np.round(np.c_[RM, np.zeros(len(RM))] * 255).astype(np.uint8), "VEC2", True, target=34962)
    if fur is not None:
        a["_FUR"] = g.acc(np.round(fur * 127).astype(np.int8), "VEC4", True, target=34962)
    return {"attributes": a, "indices": g.acc(T.ravel().astype(np.uint16), "SCALAR", target=34963), "material": mat}


def model(path, name, body, bits, pictures, extras):
    g = Glb()
    top, at = g.bones({"name": name, **extras})
    ib = np.tile(np.eye(4), (len(F.BONES), 1, 1))
    ib[:, 3, :3] = [-A.at[b] for b in F.BONES]
    g.j["skins"] = [{"joints": [at[b] for b in F.BONES], "skeleton": at["root"], "inverseBindMatrices": g.acc(ib.reshape(-1, 16).astype(np.float32), "MAT4")}]
    g.j["materials"] = []
    P, n, T, U, I, w, C, RM, fur = body
    prims = []
    if pictures:
        g.j["images"], g.j["samplers"] = [], [{"magFilter": 9729, "minFilter": 9987}]
        for q, im in pictures:
            g.j["images"].append({"bufferView": g.view(im), "mimeType": "image/webp", "name": q})
        g.j["textures"] = [{"sampler": 0, "extensions": {"EXT_texture_webp": {"source": i}}} for i in range(len(pictures))]
        g.j["extensionsUsed"] = g.j["extensionsRequired"] = ["EXT_texture_webp"]
        g.j["materials"].append({"name": "coat", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 0}, "normalTexture": {"index": 1, "scale": .8}})
        prims.append(prim(g, P, n, T, I, w, 0, U=U, fur=fur))
    else:
        g.j["materials"].append({"name": "coat", "pbrMetallicRoughness": {"roughnessFactor": .86, "metallicFactor": 0}})
        prims.append(prim(g, P, n, T, I, w, 0, C=C, RM=RM))
    g.j["materials"] += [{"name": "eye", "pbrMetallicRoughness": {"roughnessFactor": .06, "metallicFactor": 0}}, {"name": "horn", "pbrMetallicRoughness": {"roughnessFactor": .5, "metallicFactor": 0}}]
    for m, L in ((1, [b for b in bits if b[5] < .1]), (2, [b for b in bits if b[5] >= .1])):
        if L:
            o = np.cumsum([0] + [len(b[0]) for b in L])
            J = np.concatenate([np.full(len(b[0]), F.BONES.index(b[3])) for b in L])
            prims.append(prim(g, np.concatenate([b[0] for b in L]), np.concatenate([b[1] for b in L]), np.concatenate([b[2] + i for b, i in zip(L, o)]), np.c_[J, J * 0, J * 0, J * 0], np.c_[np.ones(len(J)), np.zeros((len(J), 3))], m,
                              C=np.concatenate([lin(b[4]) for b in L]), RM=np.concatenate([np.full(len(b[0]), b[5]) for b in L])))
    g.j["meshes"] = [{"name": name, "primitives": prims}]
    g.j["nodes"].append({"name": name + "_skin", "mesh": 0, "skin": 0, "extras": {"part": "body"}})
    g.j["nodes"][top]["children"].append(len(g.j["nodes"]) - 1)
    g.save(path)
    return sum(len(b[2]) for b in bits) + len(T)


def still(path, P, T, I, w, C, bits):
    """The same animal standing, its mouth shut, without bones, coloured by corner: what the kit's stiff copies are made from (tools/blender/integrate_entities.py)."""
    c = F.Clips(A, N.GAITS, N.POSES)
    R, at = A.solve(c.pose("idle", 0.))
    M, o, z = np.stack([R[b] for b in F.BONES]), np.stack([at[b] for b in F.BONES]), np.stack([A.at[b] for b in F.BONES])
    go = lambda P, I, w: sum(w[:, [k]] * (np.einsum("nij,nj->ni", M[I[:, k]], P - z[I[:, k]]) + o[I[:, k]]) for k in range(I.shape[1]))  # noqa: E731
    parts = [(go(P, I, w), T, C)] + [(go(b[0], np.full((len(b[0]), 1), F.BONES.index(b[3])), np.ones((len(b[0]), 1))), b[2], lin(b[4])) for b in bits]
    g, k = Glb(), np.cumsum([0] + [len(q[0]) for q in parts])
    P, T, C = np.concatenate([q[0] for q in parts]), np.concatenate([q[1] + i for q, i in zip(parts, k)]), np.concatenate([q[2] for q in parts])
    a = {"POSITION": g.acc(P.astype(np.float32), "VEC3", box=True, target=34962), "COLOR_0": g.acc(np.round(np.c_[C, np.ones(len(C))].clip(0, 1) * 65535).astype(np.uint16), "VEC4", True, target=34962)}
    g.j["meshes"] = [{"name": "still", "primitives": [{"attributes": a, "indices": g.acc(T.ravel().astype(np.uint32), "SCALAR", target=34963)}]}]
    g.j["nodes"] = [{"name": "still", "mesh": 0}]
    g.j["scenes"][0]["nodes"] = [0]
    g.save(path)
    print("standing copy: size", np.ptp(P, axis=0).round(3))


def motions(path):
    """four.glb: the skeleton and every clip; places move only at the pelvis and the belly, all else turns."""
    c = F.Clips(A, N.GAITS, N.POSES)
    g = Glb()
    _, at = g.bones({"name": MOVES, "plan": "four", "hip": round(float(A.at["pelvis"][1]), 4), "speed": {k: v["v"] for k, v in N.GAITS.items()}, "loop": sorted(c.loop), "lie_at": 1.1})
    g.j["animations"], miss, still = [], {}, None
    for k in c.len:
        A.missed = 0.
        t, Q, P = F.bake(c, k, FPS[k])
        miss[k] = A.missed
        ti = g.acc(t.astype(np.float32), "SCALAR", box=True)
        S_, C_ = [], []

        def add(b, way, a, kind, norm):
            S_.append({"input": ti, "output": g.acc(a, kind, norm)})
            C_.append({"sampler": len(S_) - 1, "target": {"node": at[b], "path": way}})
        for b, q in Q.items():
            if np.abs(q - [0, 0, 0, 1]).max() > 2e-4:
                same = np.abs(q - q[0]).max() < 2e-4
                a = np.round(q.clip(-1, 1) * 32767).astype(np.int16)
                if same:
                    still = still or g.acc(np.array([0], np.float32), "SCALAR", box=True)
                    S_.append({"input": still, "output": g.acc(a[:1], "VEC4", True)})
                    C_.append({"sampler": len(S_) - 1, "target": {"node": at[b], "path": "rotation"}})
                else:
                    add(b, "rotation", a, "VEC4", True)
        add("pelvis", "translation", (P["pelvis"] - A.at["root"]).astype(np.float32), "VEC3", False)
        if np.abs(P["belly"] - P["belly"][0]).max() > 1e-5:
            add("belly", "translation", P["belly"].astype(np.float32), "VEC3", False)
        g.j["animations"].append({"name": k, "samplers": S_, "channels": C_})
    g.save(path)
    print("a standing paw short of its place, mm:", {k: round(v * 1000, 1) for k, v in miss.items()})


def main(src, out, name, size=1024):
    skin = open_skin(src)
    A.lid = lid_axis()[0]
    motions(f"{out}/{MOVES}.glb")
    fine = np.array([v.co for v in skin.data.vertices])
    fn = np.array([v.vector for v in skin.data.vertex_normals])
    tree = cKDTree(fine)
    pics, near, U0 = None, None, None
    for level, tris in enumerate(TRIS):
        P, T, U = half(skin, tris)
        Q, T2, U2, of, side = whole(P, T, U)
        G = b2g(Q)
        d, i = tree.query(Q, 4)
        nn = b2g((fn[i] / (d[..., None] + 1e-4)).sum(1))
        nn /= np.linalg.norm(nn, axis=1, keepdims=True)
        nn[np.abs(Q[:, 0]) < 1e-6, 0] = 0
        m = np.nonzero(side == 1)[0]
        nn[m] = nn[of[m]] * [-1, 1, 1]
        if level == 0:
            I, w = weights(Q, T2)
            near = cKDTree(Q), I, w, Q
            hl = len(P)
            img, nor = paint(G[:hl], T, U, I[:hl], w[:hl], nn[:hl], int(size))
            webp = lambda a, q: (lambda b: (Image.fromarray(np.round(a * 255).astype(np.uint8)).save(b, "WEBP", quality=q, method=6), b.getvalue())[1])(io.BytesIO())  # noqa: E731
            rm = np.stack([np.ones_like(img[..., 3]), img[..., 3], np.zeros_like(img[..., 3])], -1)[::4, ::4]
            pics = [("colour", webp(img[..., :3], 76)), ("hair", webp(nor, 70)), ("rough", webp(rm, 80))]
            Image.fromarray(np.round(img[..., :3] * 255).astype(np.uint8)).save(f"{out}/colour.png")
            print("pictures, kB:", [len(b) // 1024 for _, b in pics])
        else:
            I, w = near[1][near[0].query(Q)[1]], near[2][near[0].query(Q)[1]]
        full = np.zeros((len(Q), len(F.BONES)))
        np.put_along_axis(full, I, w, 1)
        by = lambda q: full[:, [k for k, b in enumerate(F.BONES) if b.startswith(q)]].sum(1)  # noqa: E731
        C, R, hair = coat(G, nn, by)
        way = flow(G, I, w)
        way -= nn * (way * nn).sum(1, keepdims=True)
        fur = np.c_[way / np.maximum(np.linalg.norm(way, axis=1, keepdims=True), 1e-6), (length(G, nn, by, hair) / LONG).clip(0, 1)]  # which way the hair lies, how long it is
        body = (*(lambda p, n, u, i, w_, f, k: (p, n, f, u, i, w_, None, None, fur[k]))(*corners(G, nn, T2, U2, I, w)),) if level == 0 else (G, nn, T2, None, I, w, C, R, None)
        x = EXTRA if level == 0 else {}
        if level == 0:
            still(f"{out}/{name}_still.glb", G, T2, I, w, C, small())
        n = model(f"{out}/{name}{f'_lod{level}' if level else ''}.glb", name, body, small() if level == 0 else [b for b in small(.5) if b[3] in ("head", "lid_L", "lid_R")] if level == 1 else [], pics if level == 0 else None, x)
        print(f"level {level}: {n} triangles, {len(body[0])} corners")


if __name__ == "__main__":
    main(*sys.argv[1:])
