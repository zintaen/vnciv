"""An animal scanned from drawings (one closed skin, coloured by corner) → a four-legged model with the shared skeleton, by rig.py: cattle, goats, pigs.

    python herd.py FOLDER_OF_SOURCES OUT_FOLDER NAME [size of the pictures, 1024]     (NAME: one of herd_numbers.py)

What differs from the dog, whose skin and coat are made by formula: the colours are the scan's own, the mouth is shut in the rest shape (it only chews), the
eyes are put into the scan's painted ones. Writes the same files as rig.py, the motions as <moves>.glb."""
import json
import struct
import sys

import bpy
import numpy as np
from scipy.spatial import cKDTree

import four as F
import herd_numbers
import rig
import straight
from rig import b2g, lin, noise, soft

H = tree = tint = None  # the animal's numbers; the scan's points and their colours


def begin(name):
    global H
    H = herd_numbers.HERD[name]
    N = type("N", (), dict(JOINTS=H["joints"], GAITS=herd_numbers.gaits_of(H), POSES=dict(H["poses"], tail=list(H["tail"]), clips=H["clips"], tail_tip=np.array(H["tail_tip"]), tail_r=.028 * H["length"], muzzle=H["muzzle"], len=dict(rise=3.2 if H["poses"]["rise"].get("first") else 2.6))))
    N.POSES["tail"] = [0, 0, 0, 0, 0]  # (it stands in the scan as it hangs)
    rig.N, rig.A = N, F.Animal(H["joints"])
    rig.A.hoof, rig.A.sole, rig.A.wrist, rig.A.hangs = H["hoof"], H["sole"], H["wrist"], H["joints"]["tail3"][1] < H["joints"]["tail1"][1]
    rig.MOVES, rig.EXTRA = H["moves"], dict(plan="four", moves=H["moves"], kg=H["kg"])
    for f in (keep, own, coat, length, small, lid_axis, open_skin):
        setattr(rig, f.__name__, f)


def open_skin(folder):
    """The scan, in metres, on its feet, in the middle"""
    global tree, tint
    b = open(f"{folder}/{H['src']}.glb", "rb").read()
    l = struct.unpack("<I", b[12:16])[0]
    g, B = json.loads(b[20:20 + l]), b[28 + l:]

    def acc(i):
        a = g["accessors"][i]
        v, n = g["bufferViews"][a["bufferView"]], {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        t = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}[a["componentType"]]
        s = v.get("byteStride", 0) or n * t().nbytes
        return np.ndarray((a["count"], n), t, B, v.get("byteOffset", 0) + a.get("byteOffset", 0), (s, t().nbytes)).copy()
    q = g["meshes"][0]["primitives"][0]
    P, T, C = acc(q["attributes"]["POSITION"]).astype(float), acc(q["indices"]).reshape(-1, 3), acc(q["attributes"]["COLOR_0"])
    C = C[:, :3] / (1. if C.dtype == np.float32 else np.iinfo(C.dtype).max)
    if H.get("straight"):
        P = straight.ahead(P)
    C = C * np.array(H.get("gain", 1.))
    P *= H["length"] / np.ptp(P[:, 2])
    P -= [0 if H.get("straight") else (P[:, 0].min() + P[:, 0].max()) / 2, P[:, 1].min(), (P[:, 2].min() + P[:, 2].max()) / 2]
    k, first, to = np.unique(np.round(P * 1e5).astype(np.int64), axis=0, return_index=True, return_inverse=True)  # (corners that lie on one another become one)
    P, C, T = P[first], C[first], to.reshape(-1)[T]
    T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    m = bpy.data.meshes.new("skin")
    m.from_pydata(np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1).tolist(), [], T.tolist())
    o = bpy.data.objects.new("skin", m)
    bpy.context.scene.collection.objects.link(o)
    tree, tint = cKDTree(P), C
    set_eye(P, T)
    return o


# --- the head's places -------------------------------------------------------------------------------------------------------------------
EYE = OUT = None  # the left eye's middle, and the way it looks


def set_eye(P, T):
    global EYE, OUT
    x, y, z = H["joints"]["lid_L"]
    e, r = np.array([x, y, z]), H["eye"]["r"]
    near = (np.linalg.norm(P - e, axis=1) < r * 1.6) & (P[:, 0] > 0)
    c = P[near] - P[near].mean(0)
    n = np.linalg.svd(c, full_matrices=False)[2][2]
    OUT = F.unit(n * np.sign(n[0]))
    EYE = P[near].mean(0) - OUT * r * H["eye"]["deep"]
    rig.A.at["lid_L"], rig.A.at["lid_R"] = EYE, EYE * [-1, 1, 1]
    print("the eye lies at", EYE.round(4), "and looks", OUT.round(2))


def keep(V):
    G = b2g(V)
    k = H["length"] / 1.85
    return .30 + .70 * (np.linalg.norm(G - EYE, axis=1) < 2 * H["eye"]["r"]) + .30 * soft(.0, .10 * k, along(G)) + .30 * (G[:, 1] < .12 * k)


def along(G):
    """How far ahead of the neck's end a point lies, on the head's own axis"""
    return (G - rig.A.at["head"]) @ F.unit(np.array(H["head"]["look"], float))


def ear(G):
    c, r, _, _ = H["ear"]
    return np.linalg.norm((G * np.where(G[..., :1] < 0, [-1, 1, 1], [1, 1, 1]) - c) / r, axis=-1)


def beside(G, a, b):
    """How far each point lies above the line a → b in the side view"""
    a, b = np.array(a[::-1]), np.array(b[::-1])  # (y, z)
    v = b - a
    q = G[:, 1:] - a
    n = np.array([v[1], -v[0]]) / np.linalg.norm(v)
    return q @ n * np.sign(n[0])


def own(W, Q, G, B):
    A, s, k = rig.A, rate(), H["length"] / 1.85
    legs = [B[b] for b in F.BONES if b.startswith(("scapula", "humerus"))]
    hx, el = A.at["humerus_L"][0], A.at["radius_L"]
    x, y, z = np.abs(G[:, 0]), G[:, 1], G[:, 2]
    c = .9 * soft(.75 * hx, .30 * hx, x) * soft(el[2] - .20 * s, el[2] - .12 * s, z) * soft(el[1] - .20 * s, el[1] - .10 * s, y)  # the breastbone goes with the ribs
    W[:, B["spine2"]] += (W[:, legs] * c[:, None]).sum(1)
    W[:, legs] *= (1 - c)[:, None]
    # the udder and the skin between the thighs go with the pelvis: a leg that swings drew them out like a sail
    th, tx = [B[f"{b}_{q}"] for b in ("femur", "tibia", "hpaw") for q in "LR"], A.at["tibia_L"][0]
    c = .92 * soft(.72 * tx, .30 * tx, x) * soft(A.at["hpaw_L"][1] - .02 * s, A.at["hpaw_L"][1] + .03 * s, y)
    c = np.maximum(c, .95 * soft(A.at["tibia_L"][2] + .03 * s, A.at["tibia_L"][2] + .09 * s, z))  # (and the belly in front of the knee: lying down hung it over the thigh like a skirt)
    W[:, B["pelvis"]] += (W[:, th] * c[:, None]).sum(1)
    W[:, th] *= (1 - c)[:, None]
    # a hoof is one stiff thing under its joint
    hoof, mid = np.zeros(len(G)), (A.ball["fL"][2] + A.ball["hL"][2]) / 2
    for q in F.FEET:
        c = A.ball[q]
        v = soft(c[1] + .030 * k + .006, c[1] - .012 * k, y) * (np.sign(G[:, 0]) == np.sign(c[0])) * ((z > mid) == (c[2] > mid))
        W *= (1 - v)[:, None]
        W[:, B[f"{q[0]}toe_{q[1]}"]] += v
        hoof = np.maximum(hoof, v)
    # the tail: what hangs behind the rump, and nothing else
    t1, tb = A.at["tail1"], [B[f"tail{i}"] for i in range(1, 6)]
    at = np.array([A.at[f"tail{i}"] for i in range(1, 6)] + [H["tail_tip"]], float)
    d = np.stack([seg(G, at[i], at[i + 1]) for i in range(5)], 1)
    low = .06 * k * soft(at[1][1], at[2][1], y) * rig.A.hangs  # (the tuft is wider than the tail)
    is_ = soft(.060 * k + .01 + low / 2, .042 * k + .008 + low / 2, d.min(1)) * soft(t1[2] + .03 * k + low, t1[2] - .005 * k + low, z) * np.where(low > 0, soft(.075 * k, .055 * k, x), 1)
    w = np.exp(-(d / (.04 * k)) ** 2) + 1e-9
    w /= w.sum(1, keepdims=True)
    W[:, B["pelvis"]] += W[:, tb].sum(1)
    W[:, tb] = 0
    W *= (1 - is_)[:, None]
    W[:, tb] += w * is_[:, None]
    # the head is one stiff thing; what hangs under the throat is not of it
    u = along(G)
    a, b = H["head"]["soft"]
    k_ = soft(a, b, u) * soft(.50 * A.at["head"][1], .62 * A.at["head"][1], y) * (soft(*H["head"]["low"], y) if H["head"]["low"][1] else 1)
    k_ = np.maximum(k_, horns(G))
    hd = [B[b] for b in ("head", "jaw", "ear_L", "ear_R")]  # (what the heat gave the head beyond its own: the brisket's to the ribs, the rest to the neck)
    v = soft(.62 * A.at["head"][1], .74 * A.at["head"][1], y)
    W[:, B["chest"]] += W[:, hd].sum(1) * (1 - v)
    W[:, B["neck2"]] += W[:, hd].sum(1) * v
    W[:, hd] = 0
    W *= (1 - k_)[:, None]
    W[:, B["head"]] += k_
    if H["head"]["low"][1]:  # the dewlap hangs from the breast: the neck takes little of it along
        nk = [B["neck1"], B["neck2"], B["head"]]
        a, b = H["head"]["low"]
        v = .85 * soft(b, a - .06 * k, y) * soft(A.at["neck1"][2] - .05, A.at["neck1"][2] + .05, z)
        W[:, B["chest"]] += (W[:, nk] * v[:, None]).sum(1)
        W[:, nk] *= (1 - v)[:, None]
    c0, c1, hinge = H["mouth"]
    up = beside(G, (c0[0], c0[1]), (c1[0], c1[1]))
    jw = soft(.008 * k, -.012 * k, up) * soft(hinge, c0[0], z) * (k_ > .5) * .9
    ew = soft(H["ear"][2], H["ear"][3], x) * soft(1.35, 1.0, ear(G)) * (k_ > .2)
    for b_, v in (("jaw", jw), *((f"ear_{q}", ew * (np.sign(G[:, 0]) == g)) for q, g in (("L", 1), ("R", -1)))):
        W *= (1 - v)[:, None]
        W[:, B[b_]] += v
    tr = [B[b_] for b_ in ("spine1", "spine2", "chest")]
    bl, sp = A.at["belly"], A.at["spine2"]
    v = .75 * soft(sp[1] - .12 * s, bl[1] - .02 * s, y) * soft(bl[2] - .62 * s, bl[2] - .32 * s, z) * soft(bl[2] + .42 * s, bl[2] + .12 * s, z)
    W[:, B["belly"]] += (W[:, tr] * v[:, None]).sum(1)
    W[:, tr] *= (1 - v)[:, None]
    g = lambda p, r: np.exp(-((y - p[1]) ** 2 + (z - p[2]) ** 2) / (r * s) ** 2)  # noqa: E731
    fold = g(el + [0, .04 * s, -.03 * s], .20) + g(A.at["tibia_L"] + [0, .06 * s, .02 * s], .20) + .7 * g(A.at["fpaw_L"], .08) + .7 * g(A.at["hpaw_L"], .08)
    return np.maximum(k_ * (1 - ew), hoof)[:, None], fold


def rate():
    """How high it stands, a cow being 1"""
    return rig.A.at["pelvis"][1] / 1.02


def seg(P, a, b):
    v = b - a
    t = np.clip((P - a) @ v / (v @ v), 0, 1)
    return np.linalg.norm(P - a - t[:, None] * v, axis=1)


# --- the coat -----------------------------------------------------------------------------------------------------------------------------
def coat(P, nrm, bone):
    """The scan's own colour, as measured from its nearest points; (colour, roughness, how much hair shows)"""
    d, i = tree.query(P * np.where(P[..., :1] < 0, [-1, 1, 1], [1, 1, 1]), 3)
    w = 1 / (d + 1e-4)
    C = (tint[i] * w[..., None]).sum(-2) / w.sum(-1, keepdims=True)
    r = np.linalg.norm((np.stack([np.abs(P[..., 0]), P[..., 1], P[..., 2]], -1) - EYE), axis=-1) / H["eye"]["r"]
    C = C + (soft(1.45, 1.12, r) * .6)[..., None] * (lin((30, 23, 20)) - C)  # the lids' dark rim
    k = H["length"] / 1.85
    bare = bare_at(P, k)
    if "dark" in H:  # muzzle, horns and hooves, which the drawings left as pale as the skin
        C = C * (1 - (1 - H["dark"]) * bare[..., None])
    return C, np.where(bare > .5, .55, .92), (1 - bare) * (H["moves"] != "swine") + .25 * (H["moves"] == "swine")


def bare_at(P, k):
    """Hooves, horns, the wet muzzle: no hair"""
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    hoof = soft(.075 * k, .060 * k, y)
    m = np.array(H["muzzle"], float)
    nose = soft(.085 * k, .060 * k, np.linalg.norm((np.stack([x, y, z], -1) - m), axis=-1))
    return np.clip(hoof + nose + horns(P), 0, 1)


def horns(P):
    if "horn" not in H:
        return np.zeros(P.shape[:-1])
    *p, r = H["horn"]
    p, q = np.array(p, float), (P * np.where(P[..., :1] < 0, [-1, 1, 1], [1, 1, 1])).reshape(-1, 3)
    return soft(r * 1.3, r, np.min([seg(q, a, b) for a, b in zip(p, p[1:])], 0)).reshape(P.shape[:-1])


def length(P, nrm, bone, hair):
    """How long the hair is, metres"""
    f = H.get("fur")
    if not f:
        return np.zeros(P.shape[:-1])
    k = H["length"] / 1.85
    y = P[..., 1]
    L = np.full(P.shape[:-1], f["body"]) + f["ear"] * bone("ear") + f["tuft"] * np.clip(bone("tail5") + .5 * bone("tail4"), 0, 1)
    L = L * (1 - .6 * np.clip(bone("head"), 0, 1)) * (.6 + .4 * soft(.15 * k, .40 * k, y))
    r = np.linalg.norm(np.stack([np.abs(P[..., 0]), y, P[..., 2]], -1) - EYE, axis=-1) / H["eye"]["r"]
    return L * (1 - bare_at(P, k)) * soft(1.2, 2.2, r) * (.9 + .2 * noise(P, .03, 6))


# --- the eyes -----------------------------------------------------------------------------------------------------------------------------
def frame():
    """(along the slit, across it upward, outward) as columns"""
    s = np.array(H["eye"]["slit"], float)
    s = F.unit(s - OUT * (s @ OUT))
    u = np.cross(OUT, s)
    u *= np.sign(u[1])
    return s, u


def lid_axis():
    """(what a left lid turns about, its turn from shut to open)"""
    s, u = frame()
    M = F.about(s, F.LID)
    if (M @ OUT)[1] < 0:
        s = -s
    return -s, F.about(s, .8 * F.LID)  # (it stands a little lower than a dog's: these look out from under it)


def small(q=1):
    """Both eyes and their lids: rig.py small()"""
    E, (s, u) = H["eye"], frame()
    R = np.stack([s, u, OUT], 1)
    if np.linalg.det(R) < 0:
        R[:, 0] *= -1
    r = E["r"]
    p, t = rig.ball(int(13 * q), int(30 * q), 0, 88)
    a = np.degrees(np.arccos(np.clip(p[:, 2], -1, 1)))
    C = np.zeros((len(p), 3)) + (38, 28, 24)
    C = np.where((a < 46)[:, None], E["iris"], C)
    slot = np.hypot(p[:, 0] / max(1., E["pupil"]), p[:, 1]) < (.20 if E["pupil"] else .42)  # (a grazer's pupil lies along the slit)
    C = np.where(slot[:, None], (8, 7, 8), C)
    C[np.argmin(np.linalg.norm(p - F.unit(np.array([.10, .45, .88])), axis=1))] = 235
    out = [(EYE + p @ R.T * r, p @ R.T, t, "head", C, .06)]
    p, t = rig.ball(int(11 * q), int(24 * q), 0, 62)
    M = lid_axis()[1]
    L = p @ R.T
    c = tint[tree.query(EYE + OUT * r + u * r * 1.9)[1]]
    fur = np.array(rig.srgb(c)) * 255 * .80
    out.append((EYE + (L * r * 1.07) @ M.T, L @ M.T, t, "lid_L", np.where(np.abs(p[:, 1:2] + .30 - .25 * p[:, :1] ** 2) < .075, (30, 23, 20), fur), .97))
    both = []
    for P, n, t, b, C, ro in out:
        c = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]])
        t = np.where(((c * n[t].sum(1)).sum(1) < 0)[:, None], t[:, ::-1], t)
        both += [(P, n, t, b, C, ro), (P * [-1, 1, 1], n * [-1, 1, 1], t[:, ::-1], b.replace("_L", "_R"), C, ro)]
    return both


if __name__ == "__main__":
    begin(sys.argv[3])
    rig.main(*sys.argv[1:4], *(sys.argv[4:5] or [1024]))
