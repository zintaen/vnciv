"""What the finished files say of the motions: python measure.py MODEL.glb four.glb [--in]   (numpy; --in also scipy)

For every clip: how deep the skin goes under the ground, how far a paw slides while it stands, and with --in how much of the skin lies inside
another part of the body. Read from the files, between the keys too, as a player sees it."""
import json
import struct
import sys

import numpy as np

import four as F


def load(p):
    b = open(p, "rb").read()
    n = struct.unpack_from("<I", b, 12)[0]
    j, bin_ = json.loads(b[20:20 + n]), b[28 + n:]

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        t = {5126: "<f4", 5123: "<u2", 5122: "<i2", 5121: "u1", 5120: "i1", 5125: "<u4"}[a["componentType"]]
        k = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
        s = v.get("byteStride") or k * np.dtype(t).itemsize
        o = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        x = np.ndarray((a["count"], k), t, bin_, o, (s, np.dtype(t).itemsize)).astype(float)
        return x / {"<u2": 65535, "<i2": 32767, "u1": 255, "i1": 127}[t] if a.get("normalized") else x
    return j, acc


class Rig:
    def __init__(self, model, moves):
        j, acc = load(model)
        P = j["meshes"][0]["primitives"]
        o = np.cumsum([0] + [j["accessors"][p["attributes"]["POSITION"]]["count"] for p in P])
        self.P = np.concatenate([acc(p["attributes"]["POSITION"]) for p in P])
        self.T = [acc(p["indices"]).astype(int).reshape(-1, 3) + i for p, i in zip(P, o)]
        self.I = np.concatenate([acc(p["attributes"]["JOINTS_0"]) for p in P]).astype(int)
        self.w = np.concatenate([acc(p["attributes"]["WEIGHTS_0"]) for p in P])
        self.names = [j["nodes"][k]["name"] for k in j["skins"][0]["joints"]]
        self.at = -acc(j["skins"][0]["inverseBindMatrices"]).reshape(-1, 4, 4)[:, 3, :3]
        m, macc = load(moves)
        self.x = next(n["extras"] for n in m["nodes"] if "speed" in (n.get("extras") or {}))
        self.clips = {}
        for a in m["animations"]:
            C = {}
            for c in a["channels"]:
                s = a["samplers"][c["sampler"]]
                C[m["nodes"][c["target"]["node"]]["name"], c["target"]["path"]] = (macc(s["input"])[:, 0], macc(s["output"]))
            self.clips[a["name"]] = C
        self.rest = {n["name"]: np.array(n.get("translation", [0, 0, 0]), float) for n in j["nodes"] if "name" in n}

    def length(self, k):
        return max(t[-1] for t, _ in self.clips[k].values())

    def pose(self, k, t):
        """(turns, places) of every bone in the world"""
        C, R, p = self.clips[k], {}, {}

        def val(b, way, rest):
            if (b, way) not in C:
                return rest
            x, v = C[b, way]
            i = min(max(np.searchsorted(x, t) - 1, 0), max(len(x) - 2, 0))
            if len(x) == 1:
                return v[0]
            u = np.clip((t - x[i]) / (x[i + 1] - x[i]), 0, 1)
            q = v[i] * (1 - u) + v[i + 1] * u
            return q / np.linalg.norm(q) if way == "rotation" else q
        for b in F.BONES:
            x, y, z, w = val(b, "rotation", np.array([0, 0, 0, 1.]))
            M = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
            q, o = val(b, "translation", self.rest[b]), F.PARENT[b]
            R[b], p[b] = (M, q) if o is None else (R[o] @ M, p[o] + R[o] @ q)
        return R, p

    def skin(self, R, p):
        M = np.stack([R[b] for b in self.names])
        o = np.stack([p[b] for b in self.names])
        return sum(self.w[:, [k]] * (np.einsum("nij,nj->ni", M[self.I[:, k]], self.P - self.at[self.I[:, k]]) + o[self.I[:, k]]) for k in range(4))


def inside(V, T, own, rest):
    """Share of the skin, %, that lies under skin of another place, and the deepest, mm. own: which region each face is of, rest: where it is when it stands."""
    from scipy.spatial import cKDTree
    n = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    a = np.linalg.norm(n, axis=1)
    c = V[T].mean(1)
    n = n / np.maximum(a, 1e-12)[:, None]
    some = slice(None, None, 11)  # (every eleventh face speaks for its neighbours)
    a, P = a[some], (c + n * .0015)[some]
    # just outside its own face: whoever holds this point has swallowed it
    wind = np.zeros(len(P))
    Q, P4 = V[T].astype(np.float32), P.astype(np.float32)
    for k in range(0, len(P), 200):  # how often the skin goes round each point: the sum of the faces' solid angles
        q = Q[None] - P4[k:k + 200, None, None]
        l = np.linalg.norm(q, axis=3)
        x, y, z = q[:, :, 0], q[:, :, 1], q[:, :, 2]
        num = np.einsum("pti,pti->pt", x, np.cross(y, z))
        den = l.prod(2) + (x * y).sum(2) * l[:, :, 2] + (y * z).sum(2) * l[:, :, 0] + (z * x).sum(2) * l[:, :, 1]
        wind[k:k + 200] = (2 * np.arctan2(num, den)).sum(1) / (4 * np.pi)
    bad = np.nonzero(wind > .5)[0]
    if not len(bad):
        return 0., 0., ""
    # under whose skin: the nearest that lay 5 cm away or more when it stood; none near = the skin's own crease at a bent joint, as every body has
    d, i = cKDTree(c).query(P[bad], 80)
    far = np.linalg.norm(rest[i] - rest[some][bad][:, None], axis=2) > .05
    hit = far.any(1)
    if not hit.any():
        return 0., 0., ""
    d = d[np.arange(len(bad)), far.argmax(1)][hit]
    w = int(d.argmax())
    return 100 * a[bad][hit].sum() / a.sum(), d[w] * 1000, f"{REGIONS[own[some][bad][hit][w]]} in {REGIONS[own[i[hit][w][far[hit][w].argmax()]]]}"


REGIONS = ["trunk", "head", "tail", "front leg L", "front leg R", "hind leg L", "hind leg R", "ear", "jaw"]


def region(b):
    if b.startswith("tail"):
        return 2
    if b == "jaw":
        return 8
    if b == "head" or b.startswith("lid"):
        return 1
    if b.startswith("ear"):
        return 7
    for i, (n, s) in enumerate((n, s) for n in (("humerus", "radius", "fpaw", "ftoe"), ("femur", "tibia", "hpaw", "htoe")) for s in "LR"):
        if b[:-2] in n and b.endswith(s):
            return 3 + i
    return 0


def main(a):
    r = Rig(*a[:2])
    A = F.Animal({b: r.at[r.names.index(b)] for b in F.BONES})
    own = np.array([region(r.names[i]) for i in r.I[np.arange(len(r.I)), r.w.argmax(1)]])
    T = r.T[0]
    paw = {k: np.nonzero((np.array(r.names)[r.I[:, 0]] == f"{k[0]}toe_{k[1]}") & (r.P[:, 1] < .012))[0] for k in F.FEET}
    print(f"{'clip':8} {'lowest mm':>9} {'slide mm':>9}" + (f" {'inside %':>9} {'deepest mm':>11}" if "--in" in a else ""))
    ok = True
    for k in r.clips:
        L, v = r.length(k), r.x["speed"].get(k, 0)
        t = np.linspace(0, L, 97)[:-1] + L / 400
        X = [r.pose(k, x) for x in t]
        V = [r.skin(R, p) for R, p in X]
        low = min(x[:, 1].min() for x in V)
        slide = 0.
        for f in F.FEET:
            Y = np.array([x[paw[f]].mean(0) for x in V])
            down = Y[:, 1] < Y[:, 1].min() + .0015 if k in r.x["speed"] else Y[:, 1] < .014
            G = Y[:, [0, 2]] + np.outer(t, [0, v])  # where the paw is on the ground that goes by
            if k in ("rise", "struck"):  # while it falls or rolls over its paws are swung, not stood on: only the end counts
                down &= t > (r.x["lie_at"] if k == "rise" else .8)
            for i in np.split(np.arange(len(t)), np.nonzero(np.diff(down.astype(int)))[0] + 1):
                if down[i[0]] and len(i) > 2:
                    slide = max(slide, np.linalg.norm(G[i] - G[i].mean(0), axis=1).max())
        line = f"{k:8} {low * 1000:9.1f} {slide * 1000:9.1f}"
        if "--in" in a:
            W = [inside(V[i], T, own[T[:, 0]], r.P[T].mean(1)) for i in range(0, 96, 12)]
            line += f" {max(w[0] for w in W):9.2f} {max(w[1] for w in W):11.1f}  {max(W, key=lambda w: w[1])[2]}"
        print(line, flush=True)
    return ok


if __name__ == "__main__":
    main(sys.argv[1:])
