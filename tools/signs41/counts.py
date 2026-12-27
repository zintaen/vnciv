"""How many of each sign stand in the country, and where a sign was seen whose code nobody knows -> web/data/signs/counts.json.

    uv run python tools/signs41/counts.py

Reads the published sign positions (web/data/game/mapillary-signs/), the wards (communes.json) and the table. The asset
manager shows both: the count beside each sign, the unknown ones under "Còn thiếu" by ward.
"""
import gzip
import json
import re
import sys
from collections import Counter
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT), str(Path(__file__).parent)]
from inside import inside  # noqa: E402
from pipeline.build.h3grid import to_map  # noqa: E402
from pipeline.street.level import rings  # noqa: E402


NAMES = dict(line.split("=") for line in (Path(__file__).parent / "class_names.txt").read_text().splitlines())


def named(v):
    """A class of Mapillary in plain Vietnamese ("warning--turn-left--g2" -> "Rẽ trái"); a class without a name stops the run."""
    return NAMES[v.split("--")[1]]


def main():
    G = ROOT / "web/data/game"
    doc = json.loads((G / "mapillary-signs.json").read_text())
    F = [f for s in doc["shards"] for f in json.loads(gzip.decompress((G / s["file"]).read_bytes()))["features"]]
    T = json.loads((ROOT / "web/data/signs/qcvn41.json").read_text())["signs"]

    def code(f):  # as world/spots.js codeOf reads it; a code the table does not hold counts as unknown
        q = {"H.34a:left": "IE.469b", "H.34a:right": "IE.469a", "H.34b:left": "H.34b2", "H.34b:right": "H.34b1"}.get(f["properties"].get("qcvn"), f["properties"].get("qcvn")) or ""
        q = re.split("[:|]", q)[0]
        return q if q in T or q == "I.423" else None

    codes = Counter(code(f) for f in F if code(f))
    U = [f for f in F if not code(f)]
    P = np.stack(to_map(*np.array([f["geometry"]["coordinates"] for f in U]).T), 1)
    wards, done = {}, np.zeros(len(P), bool)
    for w, R in rings():
        A = np.concatenate(R)
        near = np.flatnonzero(~done & (P >= A.min(0)).all(1) & (P <= A.max(0)).all(1))
        if len(near):
            hit = near[inside(P[near], R)]
            done[hit] = True
            if len(hit):
                wards[w["id"]] = len(hit)
    out = dict(built=doc["built"], sources=["mapillary_points"], source="Mapillary Map Features (ODbL 1.0), ngoài các biển đã có trong OpenStreetMap", total=len(F),
               codes=dict(sorted(codes.items())), unknown=dict(total=len(U), outside=int((~done).sum()), wards=dict(sorted(wards.items())),
                                                               classes={v: [n, named(v)] for v, n in Counter(f["properties"]["v"] for f in U).most_common()}))
    (ROOT / "web/data/signs/counts.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(len(F), "signs,", len(U), "unknown in", len(wards), "wards;", out["unknown"]["outside"], "outside every ward")


main()
