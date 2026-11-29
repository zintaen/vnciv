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


class Base:
    """base.obj: V (n×3 m), faces (index tuples), face groups (body, helper-tights, helper-skirt, helper-hair, …)."""

    def __init__(self, d=None):
        self.d = d or data_dir()
        V, F, G, g = [], [], [], None
        with open(os.path.join(self.d, "3dobjs", "base.obj")) as f:
            for line in f:
                if line.startswith("v "):
                    V.append([float(x) for x in line.split()[1:4]])
                elif line.startswith("g "):
                    g = line.split()[1]
                elif line.startswith("f "):
                    F.append(tuple(int(t.split("/")[0]) - 1 for t in line.split()[1:]))
                    G.append(g)
        self.V = np.array(V) * 0.1
        self.faces, self.fgroup = F, G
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
        """MakeHuman's macro modifiers (apps/human.py: the same interpolation weights) plus `extra` {target: weight}:
        → vertex positions."""
        race = race or {"asian": 1.0}
        G = {"female": 1 - gender, "male": gender}
        if age < 0.5:
            young = max(0.0, (age - 0.1875) * 3.2)
            A = {"baby": max(0.0, 1 - age * 5.333), "young": young, "child": max(0.0, min(1.0, 5.333 * age) - young), "old": 0.0}
        else:
            old = max(0.0, age * 2 - 1)
            A = {"baby": 0.0, "child": 0.0, "young": 1 - old, "old": old}

        def tri(v, lo, hi):
            mx, mn = max(0.0, v * 2 - 1), max(0.0, 1 - v * 2)
            return {lo: mn, "average": 1 - mx - mn, hi: mx}
        Mu = {k + "muscle": x for k, x in tri(muscle, "min", "max").items()}
        We = {k + "weight": x for k, x in tri(weight, "min", "max").items()}
        mxh, mnh = max(0.0, height * 2 - 1), max(0.0, 1 - height * 2)
        H = {"maxheight": mxh, "minheight": mnh}
        ip, up = max(0.0, proportions * 2 - 1), max(0.0, 1 - proportions * 2)
        P = {"idealproportions": ip, "uncommonproportions": up}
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
