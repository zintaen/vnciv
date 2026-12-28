"""Where a commune's name stands: on its settlement, not on a reservoir or in the woods at the outline's middle.

The settled weight of a 200 m square is its houses (the country tiles': Microsoft footprints) plus HOUSES_A_CELL for each
100 m cell of built-up land (GHSL, OpenStreetMap), for whole districts have built-up land and no footprints. A label
whose square kilometre holds less than FEW of the weight of its commune's most settled one moves there; where a commune
has next to nothing of either (the high hills), to the village mapped nearest its middle. ext_communes.py
calls seat(); `python -m pipeline.build.ext_commune_seats` does it to the published communes.json alone."""
from __future__ import annotations

import gzip
import json

import numpy as np

from ..fetch import ROOT
from ..store import load_web, write_web
from .ext_communes_land import decode, rings_of, signed_dist

SIDE, FEW, LEAST, HOUSES_A_CELL = 16384, 0.15, 8, 4
RULE = ("Where the square kilometre round that point holds less than 15% of the houses and built-up land of the "
        "commune's most settled one (Microsoft footprints, GHSL and OpenStreetMap, by the country tiles), the label "
        "stands on the latter: on the settlement, not on a lake or in the woods. Where a commune has hardly any of "
        "either, it stands on the village OpenStreetMap maps nearest that point.")


def weights():
    """→ (settled weight of every 200 m square, summed over the square kilometre round it: SIDE × SIDE, by y, x; the villages' points)."""
    from pmtiles.reader import MmapSource, Reader, all_tiles
    from .game_country import decode_tile
    man = json.loads((ROOT / "web/data/game/country.json").read_text())
    g, villages = np.zeros((SIDE, SIDE), np.int32), []
    with open(ROOT / "web" / man["archive"]["dev_url"], "rb") as f:
        for (z, x, y), buf in all_tiles(MmapSource(f)):
            if z != 9:
                continue
            t = decode_tile(gzip.decompress(buf))
            s, n = 32, t["G"]
            villages += [p[2:4] for p in t["meta"].get("points", []) if p[0] in ("town", "village", "hamlet")]
            if len(t["hx"]):
                np.add.at(g, (y * s + (t["hy"].astype(int) * s >> 16), x * s + (t["hx"].astype(int) * s >> 16)), 1)
            j, i = np.nonzero(np.isin(t["cls"], (7, 8)))
            np.add.at(g, (y * s + j * s // n, x * s + i * s // n), HOUSES_A_CELL)
    return around(g), np.array(villages)


def around(g, r=2):
    c = np.pad(np.pad(g, r).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    k = 2 * r + 1
    return c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]


def best(rings, W):
    """The most settled square inside an outline → (x, y, weight) or None."""
    xs, ys = [p[0] for r in rings for p in r], [p[1] for r in rings for p in r]
    x0, y0 = max(0, int(min(xs))), max(0, int(min(ys)))
    w = W[y0:int(max(ys)) + 1, x0:int(max(xs)) + 1]
    for i in np.argsort(-w, axis=None, kind="stable"):
        j, k = divmod(int(i), w.shape[1])
        if not w[j, k]:
            return None
        if signed_dist(rings, x0 + k + 0.5, y0 + j + 0.5) > 0.5:
            return x0 + k + 0.5, y0 + j + 0.5, int(w[j, k])


def seat(communes, arcs, q, W=None, villages=()):
    """Move the labels (x, y) that stand off their settlement → how many."""
    if W is None:
        W, villages = weights()
    arcs, n = decode(arcs, q), 0
    for c in communes:
        if c.get("n") in ("Hoàng Sa", "Trường Sa"):  # (the archipelagos' names stand over their islands, not on one of them)
            continue
        rings = rings_of(c["r"], arcs)
        b = best(rings, W)
        if not b or b[2] < LEAST:
            d = np.hypot(*(villages - [c["x"], c["y"]]).T) if len(villages) else np.array([])
            at = next((villages[i] for i in np.argsort(d)[:40] if signed_dist(rings, *villages[i]) > 0.2), None)
            if at is not None:
                c["x"], c["y"], n = round(float(at[0]), 1), round(float(at[1]), 1), n + 1
        elif W[int(c["y"]), int(c["x"])] < FEW * b[2]:
            c["x"], c["y"], n = round(b[0], 1), round(b[1], 1), n + 1
    return n


if __name__ == "__main__":
    d = load_web("communes.json")
    print(seat(d["communes"], d["arcs"], d["q"]), "labels moved to the settlement")
    if RULE not in d["rules"]["label"]:
        d["rules"]["label"] += " " + RULE
    d["sources"] += [s for s in ("h3_ms_buildings",) if s not in d["sources"]]
    write_web("communes.json", d)
