"""MakeHuman 1.x base mesh, morph targets, skeleton joints and skin weights (all CC0 since 2020, see
web/assets/game/chars/CHARS.md), read with numpy only, for tools/blender/chars.py.

The data is the `makehuman/data` folder of github.com/makehumancommunity/makehuman at commit PIN (3dobjs, rigs, targets;
~130 MB, not committed). It is looked for in $MH_DATA, else data/raw/big/makehuman/makehuman/data, and fetched there
with a sparse git clone when missing (`python3 tools/blender/mh.py fetch`).

Units: metres, three.js axes (MakeHuman's own: y up, the figure faces +z, its left side on +x; decimetres → ×0.1).
"""
import json
import os
import subprocess
import sys

import numpy as np

PIN = "a8bc2d54ff0ac92e78ff71431b1023eda42bf482"
REPO = "https://github.com/makehumancommunity/makehuman.git"
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT = os.path.join(ROOT, "data", "raw", "big", "makehuman")
PARTS = ["3dobjs", "rigs", "targets"]


def data_dir():
    d = os.environ.get("MH_DATA") or os.path.join(DEFAULT, "makehuman", "data")
    if not os.path.exists(os.path.join(d, "3dobjs", "base.obj")):
        raise SystemExit(f"MakeHuman data not found in {d}: run `python3 tools/blender/mh.py fetch` (or set MH_DATA)")
    return d


def fetch(dest=DEFAULT):
    """Sparse clone of the pinned commit (only the folders used here)."""
    if not os.path.exists(dest):
        subprocess.check_call(["git", "clone", "-q", "--filter=blob:none", "--no-checkout", REPO, dest])
    subprocess.check_call(["git", "-C", dest, "sparse-checkout", "set"] + [f"makehuman/data/{p}" for p in PARTS])
    subprocess.check_call(["git", "-C", dest, "checkout", "-q", PIN])
    print("MakeHuman data in", os.path.join(dest, "makehuman", "data"))


def tent(v, knots, names):
    """Piecewise-linear weights of v over sorted knots: the two knots around v share 1 in proportion to closeness
    (standard linear interpolation); every other knot gets 0. Returns {name: weight} (weights > 0 only)."""
    v = min(max(v, knots[0]), knots[-1])
    for i in range(len(knots) - 1):
        a, b = knots[i], knots[i + 1]
        if v <= b:
            t = (v - a) / (b - a)
            return {k: w for k, w in ((names[i], 1 - t), (names[i + 1], t)) if w > 0}
    return {names[-1]: 1.0}


class Base:
    """base.obj: V (n×3 m), faces (index tuples), face groups (body, helper-tights, helper-skirt, helper-hair, …)."""

    def __init__(self, d=None):
        self.d = d or data_dir()
        V, F, G, g, VT, FT = [], [], [], None, [], []
        with open(os.path.join(self.d, "3dobjs", "base.obj")) as f:
            for line in f:
                if line.startswith("v "):
                    V.append([float(x) for x in line.split()[1:4]])
                elif line.startswith("vt "):
                    VT.append((float(line.split()[1]), float(line.split()[2])))
                elif line.startswith("g "):
                    g = line.split()[1]
                elif line.startswith("f "):
                    c = [t.split("/") for t in line.split()[1:]]
                    F.append(tuple(int(t[0]) - 1 for t in c))
                    FT.append(tuple(VT[int(t[1]) - 1] if len(t) > 1 and t[1] else (0.0, 0.0) for t in c))
                    G.append(g)
        self.V = np.array(V) * 0.1
        self.faces, self.fgroup = F, G
        self.fuv = dict(zip(F, FT))  # face (vertex tuple) → its corners' UVs (MakeHuman's standard body layout)
        self._t = {}
        sk = json.load(open(os.path.join(self.d, "rigs", "default.mhskel")))
        self.joint_idx = {k: np.array(v) for k, v in sk["joints"].items()}
        self.bones = sk["bones"]
        w = json.load(open(os.path.join(self.d, "rigs", "default_weights.mhw")))["weights"]
        self.mh_weights = w

    def group(self, name):
        return [f for f, g in zip(self.faces, self.fgroup) if g == name]

    def target(self, rel, w=1.0):
        """A target (path under targets/, no extension) as a dense n×3 delta × w."""
        if rel not in self._t:
            idx, dv = [], []
            with open(os.path.join(self.d, "targets", rel + ".target")) as f:
                for line in f:
                    if line[:1] in "#\n" or not line.strip():
                        continue
                    p = line.split()
                    idx.append(int(p[0])); dv.append([float(x) for x in p[1:4]])
            D = np.zeros_like(self.V)
            if idx:
                D[np.array(idx)] = np.array(dv) * 0.1
            self._t[rel] = D
        return self._t[rel] * w

    def macro(self, gender=1.0, age=0.5, muscle=0.5, weight=0.5, height=0.5, proportions=0.5, race=None, extra=None):
        """Vertex positions for a body: base + Σ (product of the factor weights) × target delta, plus `extra`
        {target: weight}. Written here from first principles (see tent() below), not copied from MakeHuman's code:
        each macro factor (gender, age, muscle, weight, height, proportions) has named endpoint targets in the CC0 data
        (e.g. `macrodetails/universal-female-young-averagemuscle-maxweight.target`) and a value in 0..1 is split
        between its two nearest endpoints by linear ("tent") interpolation; a combined target is weighted by the
        product of its factors' weights (multilinear blending, as in any morph-target rig)."""
        race = race or {"asian": 1.0}
        G = tent(gender, [0.0, 1.0], ["female", "male"])
        A = tent(age, [0.0, 0.1875, 0.5, 1.0], ["baby", "child", "young", "old"])  # the data's age keys: 1, 11, 25, 90 years
        Mu = {k + "muscle": x for k, x in tent(muscle, [0.0, 0.5, 1.0], ["min", "average", "max"]).items()}
        We = {k + "weight": x for k, x in tent(weight, [0.0, 0.5, 1.0], ["min", "average", "max"]).items()}
        H = {k: x for k, x in tent(height, [0.0, 0.5, 1.0], ["minheight", None, "maxheight"]).items() if k}
        P = {k: x for k, x in tent(proportions, [0.0, 0.5, 1.0], ["uncommonproportions", None, "idealproportions"]).items() if k}
        out = self.V.copy()
        md = "macrodetails/"
        for g, gw in G.items():
            for a, aw in A.items():
                if gw * aw < 1e-6:
                    continue
                for r, rw in race.items():
                    if rw > 1e-6:
                        out += self.target(f"{md}{r}-{g}-{a}", gw * aw * rw)
                for m, mw in Mu.items():
                    for w_, ww in We.items():
                        k = gw * aw * mw * ww
                        if k < 1e-6:
                            continue
                        out += self.target(f"{md}universal-{g}-{a}-{m}-{w_}", k)
                        for h, hw in H.items():
                            if hw > 1e-6:
                                out += self.target(f"{md}height/{g}-{a}-{m}-{w_}-{h}", k * hw)
                        for p, pw in P.items():
                            if pw > 1e-6:
                                out += self.target(f"{md}proportions/{g}-{a}-{m}-{w_}-{p}", k * pw)
        for rel, w in (extra or {}).items():
            out += self.target(rel, w)
        return out

    def joint(self, V, name):
        return V[self.joint_idx[name]].mean(0)

    def bone_head(self, V, bone):
        return self.joint(V, self.bones[bone]["head"])


if __name__ == "__main__" and sys.argv[1:2] == ["fetch"]:
    fetch()
