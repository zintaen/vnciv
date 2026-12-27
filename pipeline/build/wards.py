"""Which commune or ward (web/data/communes.json: the units of 2025) a place of the map is in, for lists kept per ward."""
import json

import numpy as np

from ..fetch import ROOT


def load(path=ROOT / "web" / "data" / "communes.json"):
    """→ [(id, name, province, [(k, 2) map units: its rings])]"""
    d = json.loads(path.read_text())
    arcs = [np.cumsum(np.array(a).reshape(-1, 2), 0) / d["q"] for a in d["arcs"]]
    at = lambda r: arcs[r] if r >= 0 else arcs[~r][::-1]  # noqa: E731
    return [(c["id"], f"{d['kinds'][c['k']]} {c['n']}", c["p"], [np.concatenate([at(r) for r in ring]) for ring in c["r"]]) for c in d["communes"]]


def ward_of(x, y, units):
    """Map points (arrays) → the number of the unit each is in, −1 in none (even-odd over its rings)."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    out = np.full(len(x), -1)
    for k, (_, _, _, rings) in enumerate(units):
        P = np.concatenate(rings)
        at = np.flatnonzero((out < 0) & (x >= P[:, 0].min()) & (x <= P[:, 0].max()) & (y >= P[:, 1].min()) & (y <= P[:, 1].max()))
        if not len(at):
            continue
        odd = np.zeros(len(at), int)
        for R in rings:
            a, b = R, np.roll(R, -1, 0)
            for i in range(0, len(R), 512):
                (x1, y1), (x2, y2) = a[i:i + 512].T[:, None], b[i:i + 512].T[:, None]
                up = (y1 > y[at, None]) != (y2 > y[at, None])
                with np.errstate(divide="ignore", invalid="ignore"):
                    odd += (up & (x[at, None] < x1 + (y[at, None] - y1) * (x2 - x1) / (y2 - y1))).sum(1)
        out[at[odd % 2 == 1]] = k
    return out


if __name__ == "__main__":  # (each unit's own middle, where it is one piece without holes: in it)
    U = load()
    d = json.loads((ROOT / "web/data/communes.json").read_text())["communes"]
    got = ward_of([c["x"] for c in d], [c["y"] for c in d], U)
    print(f"{(got == np.arange(len(U))).mean():.3f} of {len(U)} units hold their own middle")
    assert (got == np.arange(len(U))).mean() > .98
