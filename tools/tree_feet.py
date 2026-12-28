"""The foot of every tree as one number: how much thicker the stem is half a metre up than at breast height (1.3 m).

    python tools/tree_feet.py        # every tree and palm; exit 1 when one that stands in streets needs a street form

A street's white paint reaches 0.8 to 1.2 m, so a forest giant's buttresses under it look like a plant pot. Over LIMIT
the species needs a form of its own for the street (tools/blender/vnkit_c_foliage.py F_dau is one)."""
import gzip
import json
import math
import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "web/assets/game"
LIMIT = 1.25
TYPES = {5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f", 5120: "b"}


def _read(j, b, i):
    a = j["accessors"][i]
    v, t, n = j["bufferViews"][a["bufferView"]], TYPES[a["componentType"]], {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    size = struct.calcsize(t)
    k = 1 / (2 ** (8 * size - (t in "bh")) - 1) if a.get("normalized") else 1
    at, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride", n * size)
    return [[x * k for x in struct.unpack_from(f"<{n}{t}", b, at + q * step)] for q in range(a["count"])]


def _radius(P, F, y):
    """Half the stem's width at height y, the mean of 24 sides: where its triangles cross that height."""
    q = []
    for t in F:
        for i, k in ((0, 1), (1, 2), (2, 0)):
            a, b = P[t[i]], P[t[k]]
            if (a[1] - y) * (b[1] - y) < 0:
                s = (y - a[1]) / (b[1] - a[1])
                x, z = a[0] + (b[0] - a[0]) * s, a[2] + (b[2] - a[2]) * s
                if math.hypot(x, z) < 2.5:
                    q.append((x, z))
    w = [[x * math.cos(k * math.pi / 24) + z * math.sin(k * math.pi / 24) for x, z in q] for k in range(24)]
    return sum(max(c) - min(c) for c in w) / 48


def feet(game=GAME):
    """{tree: (radius at the ground, 0.5 m, 1.3 m)} of the models as they are shipped, their wood only."""
    out = {}
    for pack in sorted({a["pack"] for n, a in json.loads((game / "kit.json").read_text())["assets"].items() if re.match(r"(tree|palm)_", n)}):
        raw = gzip.decompress((game / f"{pack}.glb.gz").read_bytes())
        n = struct.unpack("<I", raw[12:16])[0]
        j, b = json.loads(raw[20:20 + n]), raw[28 + n:]
        for o in j["nodes"]:
            if "mesh" not in o or not re.match(r"(tree|palm)_", o.get("name", "")):
                continue
            s, m, P, F = o.get("scale", [1, 1, 1]), o.get("translation", [0, 0, 0]), [], []
            for p in j["meshes"][o["mesh"]]["primitives"]:
                A, base = p["attributes"], len(P)
                pos, wind, ix = _read(j, b, A["POSITION"]), _read(j, b, A["_WIND"]) if "_WIND" in A else None, [int(x[0]) for x in _read(j, b, p["indices"])]
                P += [[v[k] * s[k] + m[k] for k in range(3)] for v in pos]
                F += [[i + base for i in t] for t in zip(ix[::3], ix[1::3], ix[2::3]) if not wind or all(wind[i][1] < .01 for i in t)]
            out[o["name"]] = tuple(_radius(P, F, y) for y in (.02, .5, 1.3))
    return out


def street(root=ROOT):
    """The species that stand along streets: the game's rule and the catalog's."""
    src = (root / "web/js/ext/game/detail/tiles.js").read_text()
    names = set(re.findall(r'"(tree_\w+)"', re.search(r"const STREET_TREES = \{.*", src)[0]))
    slot = json.loads((root / "web/data/catalog/spawn.json").read_text())["slots"]
    text = json.dumps([v for k, v in (slot.items() if isinstance(slot, dict) else enumerate(slot)) if "street_tree" in json.dumps([k, v])])
    return names | set(re.findall(r"flora\.tree\.(\w+)", text))


def needs_street_form(rows, along):
    return sorted(n for n, (_g, half, breast) in rows.items() if re.sub(r"_s\d$", "", n) in along and half > LIMIT * breast)


if __name__ == "__main__":
    rows, along = feet(), street()
    bad = needs_street_form(rows, along)
    for n, (g, h, c) in sorted(rows.items(), key=lambda x: -x[1][1] / x[1][2]):
        print(f"{n:20s} ground {g:.2f}  0.5 m {h:.2f}  1.3 m {c:.2f}  0.5:1.3 {h / c:.2f}  girth {200 * math.pi * c:.0f} cm{'  street' if re.sub(r'_s.$', '', n) in along else ''}{'  NEEDS A STREET FORM' if n in bad else '  not for a street as it is' if h > LIMIT * c else ''}")
    sys.exit(1 if bad else 0)
