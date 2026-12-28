"""The order in which the country's street squares (game_streets.py, 800 m) are built when there is not time for all of them, and
the builder that follows it.

    python -m pipeline.build.street_order list             the jobs with their squares, and what is done
    python -m pipeline.build.street_order run [hours]      job after job until the hours are used up; stopped at any time it goes on where it was
    python -m pipeline.build.street_order run - VN56-1 …   these jobs (one on each machine)
    python -m pipeline.build.street_order join             what is done laid over the live archive → a new archive beside it

Only squares with houses (level.json `data`). Stages: 1 round towns and
the inhabited islands whole, 2 along national roads, 3 round famous places, 4 the rest,
5 those of the live archive anew (they can be walked already). A job is one stage in one province."""
from __future__ import annotations

import base64
import gzip
import json
import math
import sys
import time

import numpy as np

from . import game_streets as GS

DATA = GS.ROOT / "web" / "data"
TOWN_M, ROAD_M, PLACE_M = 3000, 800, 2000
STAGES = {1: "round towns, islands", 2: "along national roads", 3: "round famous places", 4: "the rest", 5: "live ones anew"}


def _json(p):
    return json.loads((DATA / p).read_text())


def near(points, r_m):
    """Squares any part of which lies within r_m of a point (map units)."""
    out, r = set(), r_m / GS.M
    for px, py in points:
        for x in range(math.floor((px - r) / GS.SIDE), math.floor((px + r) / GS.SIDE) + 1):
            for y in range(math.floor((py - r) / GS.SIDE), math.floor((py + r) / GS.SIDE) + 1):
                dx, dy = max(x * GS.SIDE - px, 0, px - (x + 1) * GS.SIDE), max(y * GS.SIDE - py, 0, py - (y + 1) * GS.SIDE)
                if dx * dx + dy * dy <= r * r:
                    out.add((x, y))
    return out


def towns():
    """Former provincial seats, wards and special zones, larger towns, and hospitals (each former district had one)."""
    yield from ((c["x"], c["y"]) for c in _json("cities.json"))
    yield from ((c["x"], c["y"]) for c in _json("communes.json")["communes"] if c["k"])
    yield from ((t["x"], t["y"]) for t in _json("places.json")["towns"])
    yield from (p[:2] for p in _json("poi.json")["points"]["hospital"])


def islands(squares):
    """Those of the squares that lie in one of the 13 special zones, which are islands (Phú Quốc, Cát Hải, Côn Đảo …): whole, not only
    round their seat. (An island that is a commune of a mainland province has its seat in SEATS.)"""
    from ..street.level import rings
    q, out = np.array(sorted(squares)), set()
    for w, R in rings():
        if w["k"] != 2:
            continue
        for u, v in ((.5, .5), (.05, .05), (.95, .05), (.05, .95), (.95, .95)):
            x, y = ((q + (u, v)) * GS.SIDE).T
            n = np.zeros(len(q), int)
            for r in R:
                b = np.roll(r, -1, axis=0)
                for (x0, y0), (x1, y1) in zip(r, b):
                    if y0 != y1:
                        n += ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
            out |= set(map(tuple, q[n % 2 == 1].tolist()))
    return out


SEATS = {"Tân Hiệp": "DNA", "Nhơn Châu": "GLA", "Cái Chiên": "QNI", "Vĩnh Thực": "QNI", "Tiên Hải": "AGI", "Sơn Hải": "AGI", "Hòn Nghệ": "AGI", "Long Sơn": "HCM"}


def seats():
    return [(c["x"], c["y"]) for c in _json("communes.json")["communes"] if SEATS.get(c["n"]) == c["p"]]


def roads():
    """Along the motorways and national roads (road_lines.json: class, _, x, y, then steps, in tenths), a point each 400 m."""
    from .game_country import densify
    D = _json("road_lines.json")
    for r in D["roads"]:
        q = np.cumsum(np.array(r[2:], float).reshape(-1, 2), axis=0) / D["q"]
        yield from densify(q.ravel().tolist(), 2.0)


def places():
    yield from ((w["x"], w["y"]) for w in _json("wonders.json")["wonders"])
    yield from (p[:2] for p in _json("relics.json")["relics"])
    yield from (p[:2] for p in _json("poi.json")["points"]["beach"])


def jobs():
    """→ {"VN56-1": sorted squares}, in the order to build."""
    D = _json("game/level.json")
    _, w, h = D["grid"]
    bits = {k: np.unpackbits(np.frombuffer(gzip.decompress(base64.b64decode(D[k])), np.uint8)).reshape(h, w).astype(bool) for k in ("cells", "data")}
    prov = {k: c for c, sq in GS.squares().items() for k in sq}
    stage = {k: 5 for k in zip(*(v.tolist() for v in np.nonzero(bits["cells"])[::-1]))}
    left = {k for k in zip(*(v.tolist() for v in np.nonzero(bits["data"] & ~bits["cells"])[::-1]))}
    for n, want in ((1, near(towns(), TOWN_M) | near(seats(), TOWN_M) | islands(left)), (2, near(roads(), ROAD_M)), (3, near(places(), PLACE_M)), (4, set(left))):
        stage |= {k: n for k in left & want}
        left -= want
    out = {}
    for k, n in stage.items():
        if k in prov:
            out.setdefault(f"{prov[k]}-{n}", []).append(k)
    return {j: sorted(out[j]) for j in sorted(out, key=lambda j: (j[-1], -len(out[j])))}


def done(job, squares):
    """Built from just these squares? (its numbers are written last)"""
    f = GS.PARTS / f"{job}.json"
    return f.exists() and json.loads(f.read_text()).get("squares") == len(squares) and (GS.PARTS / f"{job}.pmtiles").exists()


def run(hours=None, only=()):
    J, t0 = jobs(), time.time()
    for j in only or J:
        if hours and time.time() - t0 > hours * 3600:
            return print(f"    {hours} hours used up before {j}", flush=True)
        if not done(j, J[j]):
            print(f"    {j}: {len(J[j]):,} squares", flush=True)
            GS.part(j, set(J[j]))


if __name__ == "__main__":
    a = sys.argv[1:] or ["list"]
    if a[0] == "run":
        run(None if a[1:2] in ([], ["-"]) else float(a[1]), a[2:])
    elif a[0] == "join":
        J = jobs()
        GS.join([j for j in J if done(j, J[j])])
    else:
        J = jobs()
        for n, what in STAGES.items():
            q = {j: s for j, s in J.items() if j.endswith(f"-{n}")}
            print(f"{n} {what}: {sum(map(len, q.values())):,} squares in {len(q)} jobs, done {sum(done(j, s) for j, s in q.items())}; largest", ", ".join(f"{j} {len(s):,}" for j, s in list(q.items())[:3]))
        if a[1:]:
            open(a[1], "w").write(json.dumps(J))
