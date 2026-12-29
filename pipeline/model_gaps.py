"""What is wrong with the far and parked copies of a model, the ones players see most: a machine looks at a copy from 16 sides and holds it against its own full model:

  hole     one sees through it or past it where the full model is closed (faces turned the wrong way are left out, as the game leaves them out)
  picture  another colour than there: a piece of the picture that belongs elsewhere (a window with the seats' cream on it)
  shade    the surface faces another way than there: light falls on it as on a dent

Counting open edges tells nothing: a copy thinned well has thousands of them (the parked Vios with a spoilt window has 3946, the one without has 3946)."""
import gzip
import io
import math
from pathlib import Path

import numpy as np

from . import model_standard as ms

TYPE = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
FULL = {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}
RES = 200  # picture points over the longest side: 2.2 cm for a car
DEEP = 30  # hole: at least 1/30 of the longest side deeper than the full model (15 cm for a car)
OTHER = .3  # picture: this much of black to white
TURNED = .7  # shade: the cosine, 45 degrees
LEAST = 36  # a place counts from (longest side / 36)² on: 150 cm² for a car. ponytail: set by the five parked cars (what one sees in the game: 171 and more; what one does not: 154 and less)
KINDS = {"hole": "lỗ thủng", "picture": "chỗ sai hình", "shade": "chỗ móp"}
VIEWS = [(math.cos(a) * math.cos(u), math.sin(u), math.sin(a) * math.cos(u)) for u in (.1, .55) for a in (math.pi * k / 4 + .2 for k in range(8))]


def triangles(f, node=None):
    """(corners of every triangle, m; what each corner has: the way it faces, its colour in light; whether it is drawn from both sides)"""
    f = Path(f)
    raw = f.read_bytes()
    raw = gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw
    j, b, out, pics = ms.head(f), raw[28 + int.from_bytes(raw[12:16], "little"):], [], {}

    def data(i, w):
        a = j["accessors"][i]
        v, t = j["bufferViews"][a["bufferView"]], np.dtype(TYPE[a["componentType"]])
        q = np.ndarray((a["count"], w), t, b, v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride") or w * t.itemsize, t.itemsize)).astype(float)
        return q / FULL[a["componentType"]] if a.get("normalized") else q

    def picture(i):
        if i not in pics:
            from PIL import Image
            v = j["bufferViews"][j["images"][j["textures"][i]["source"]]["bufferView"]]
            pics[i] = np.asarray(Image.open(io.BytesIO(b[v.get("byteOffset", 0):][:v["byteLength"]])).convert("RGB")) / 255
        return pics[i]
    N = ms.tree(j, node)
    world = {id(n): m for n, m in N}
    for n, m in N:
        if "mesh" not in n:
            continue
        A = np.array(m, float).reshape(4, 4)
        if "skin" in n:  # (a figure's points are placed by its bones, as in model_standard._box)
            s = j["skins"][n["skin"]]
            q = j["nodes"][s["joints"][0]]
            A = data(s["inverseBindMatrices"], 16)[0].reshape(4, 4) @ np.array(world.get(id(q), ms._local(q)), float).reshape(4, 4)
        for p in j["meshes"][n["mesh"]]["primitives"]:
            at, mat = p["attributes"], j["materials"][p["material"]] if "material" in p else {}  # (without one: its own colours, not the first material's picture)
            P = data(at["POSITION"], 3) @ A[:3, :3] + A[3, :3]
            pbr, V = mat.get("pbrMetallicRoughness", {}), np.zeros((len(P), 8))  # normal, colour, place in the picture
            if "NORMAL" in at:
                V[:, :3] = data(at["NORMAL"], 3) @ np.linalg.inv(A[:3, :3]).T
            V[:, 3:6] = (data(at["COLOR_0"], 4 if j["accessors"][at["COLOR_0"]]["type"] == "VEC4" else 3)[:, :3] if "COLOR_0" in at else 1) * np.array(pbr.get("baseColorFactor", [1, 1, 1])[:3])
            tex = pbr.get("baseColorTexture", {}).get("index") if "TEXCOORD_0" in at else None
            if tex is not None:
                V[:, 6:] = data(at["TEXCOORD_0"], 2)
            ix = data(p["indices"], 1).astype(int).reshape(-1, 3) if "indices" in p else np.arange(len(P)).reshape(-1, 3)
            ix = ix[:, ::-1] if np.linalg.det(A[:3, :3]) < 0 else ix
            out.append((P[ix], V[ix], bool(mat.get("doubleSided")), None if tex is None else picture(tex)))
    return out


def corners(M):
    P = np.concatenate([q[0] for q in M])
    return P.min((0, 1)), P.max((0, 1))


def points(M, move, step):
    """Points on the triangles, so close that a picture with this step has no gap between them: place, way the face looks, both sides, normal, colour"""
    out = []
    for T, V, two, pic in M:
        T = move(T)
        n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
        k = np.ceil(np.linalg.norm(T - np.roll(T, 1, 1), axis=2).max(1) / (step * .6)).astype(int) + 1
        for c in np.unique(k):
            i, j = np.meshgrid(range(c + 1), range(c + 1))
            w = np.stack([i.ravel(), j.ravel()], 1)
            w = w[w.sum(1) <= c] / c
            w, m = np.concatenate([w, 1 - w.sum(1, keepdims=True)], 1), k == c
            v = (w @ V[m]).reshape(-1, 8)
            col = v[:, 3:6]
            if pic is not None:
                h, b = pic.shape[:2]
                col = col * pic[np.floor(v[:, 7] % 1 * h).astype(int), np.floor(v[:, 6] % 1 * b).astype(int)] ** 2.2
            face = np.repeat(n[m], len(w), 0)
            out.append(((w @ T[m]).reshape(-1, 3), face, np.full(len(v), two), np.where(np.abs(v[:, :3]).sum(1, keepdims=True) > 0, v[:, :3], face), np.clip(col, 0, 1) ** (1 / 2.2)))
    return [np.concatenate(q) for q in zip(*out)]


def seen(S, d, step):
    """Of the first thing at every point of the picture taken from d (the middle of the model is at 0): how near, the way it faces, its colour"""
    P, F, W, N, C = S
    d, n = np.array(d), RES
    x = np.array([d[2], 0, -d[0]]) / math.hypot(d[0], d[2])
    i = np.flatnonzero(W | (F @ d > 0))
    Q, near = P[i], np.full((2 * n) ** 2, -np.inf)
    z, (u, v) = Q @ d, (np.clip(np.floor(Q @ e / step).astype(int) + n, 0, 2 * n - 1) for e in (x, np.cross(d, x)))
    at = u * 2 * n + v
    np.maximum.at(near, at, z)
    k, first = np.flatnonzero(z == near[at]), np.zeros((2 * n) ** 2, int)
    first[at[k]] = i[k]
    way = N[first] / np.maximum(np.linalg.norm(N[first], axis=1, keepdims=True), 1e-9)
    way = np.where((way @ d < 0)[:, None], -way, way)
    return near.reshape(2 * n, 2 * n), way.reshape(2 * n, 2 * n, 3), C[first].reshape(2 * n, 2 * n, 3)


def round_about(Z):
    """The farthest thing within one point of each point: an outline half a point elsewhere is no hole"""
    q = np.pad(Z, 1, constant_values=-np.inf)
    return np.minimum.reduce([q[1 + a:q.shape[0] - 1 + a, 1 + b:q.shape[1] - 1 + b] for a in (-1, 0, 1) for b in (-1, 0, 1)])


def spread(M, k, grow=True):
    """The marked points grown (or shrunk) by k"""
    for _ in range(k):
        q = np.pad(M, 1, constant_values=not grow)
        S = [q[1 + a:q.shape[0] - 1 + a, 1 + b:q.shape[1] - 1 + b] for a in (-1, 0, 1) for b in (-1, 0, 1)]
        M = np.logical_or.reduce(S) if grow else np.logical_and.reduce(S)
    return M


def patch(M):
    """The most marked points that hang together"""
    todo, best = set(zip(*np.nonzero(M))), []
    while todo:
        q = [todo.pop()]
        for a, b in q:
            for z in ((a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)):
                if z in todo:
                    todo.remove(z)
                    q.append(z)
        best = max(best, q, key=len)
    return len(best)


def marks(full, copy, size=None):
    """{kind: a picture of marks from each side}. size: of the model whose pictures these are laid on"""
    lo, hi = corners(full)
    size = hi - lo if size is None else size
    step = float(size.max()) / RES
    A, B = (points(M, lambda T: (T - (lo + hi) / 2) * (size / np.maximum(hi - lo, 1e-9)), step) for M in (full, copy))
    out, coloured = {k: [] for k in KINDS}, all(any(pic is not None for *_, pic in M) for M in (full, copy))
    for d in VIEWS:
        (a, m, c), (b, n, e) = seen(A, d, step), seen(B, d, step)
        far = round_about(a)
        hole = (far > -np.inf) & (b < np.where(far > -np.inf, far, 0) - size.max() / DEEP)
        both = (far > -np.inf) & ~spread(hole, 1)
        out["hole"].append(hole)
        out["picture"].append(spread(both & (np.abs(c - e).max(2) > OTHER), 1, False) if coloured else both & False)
        out["shade"].append(spread(both & ((m * n).sum(2) < TURNED), 1, False))
    return out


def new_ones(old, new):
    """{kind: (the largest place of the new copy that is wrong where the old copy is right, cm²; the same the other way round; whether that makes the new one worse)}.
    old, new: (full model, copy) as triangles() gives them"""
    lo, hi = corners(old[0])
    A, B = marks(*old), marks(*new, hi - lo)
    long, most = float((hi - lo).max()) * 100, lambda A, B: max(patch(b & ~spread(a, 3)) for a, b in zip(A, B))
    n = {k: (most(A[k], B[k]) * (long / RES) ** 2, most(B[k], A[k]) * (long / RES) ** 2) for k in KINDS}
    return {k: (x, y, x > (long / LEAST) ** 2 and x > y) for k, (x, y) in n.items()}
