"""The greenhouses of Đà Lạt's plateau among the machine outlines: "glass_ms" of a street tile, the rows of buildings_ms that are one
(plain numbers, as posts_ms). Neither OpenStreetMap (28 of them) nor the outlines' sources say so; what does: a roof of LARGE m² and
more that Google's height raster shows LOW, not on a school's, factory's or hotel's ground, and at least TOGETHER m² of them in the
square. Measured on 128,084 roofs of the plateau: of the large ones 77 % are that low in the mapped horticulture areas, 13 % on the
other grounds (1 % from 2,000 m²). Counted: some 2,400 ha. What the game draws there is illustrative but for place, outline and height."""
from __future__ import annotations

import json
import sqlite3

import numpy as np

from .game_city import inside_ring
from .game_heights import SRC
from .game_streets import H, M, SIDE
from .h3grid import to_map

BOX = 107.9, 11.5, 108.75, 12.25  # lon, lat: the plateau of Lâm Đồng
LARGE, LOW, TOGETHER = 800, (25, 62), 10000  # m²; dm; m² a square
OTHER = [("landuse", v) for v in ("industrial", "commercial", "retail", "military", "education")] + \
        [("amenity", v) for v in ("school", "university", "college", "hospital", "marketplace")] + [("tourism", "hotel"), ("tourism", "resort")]


def grounds(db):
    """[outline in map units] of the plateau's schools, factories, hotels … (db: osm_full's osm.sqlite)."""
    from .osm_full import dec
    x0, y0, x1, y1 = BOX
    q = " or ".join(f"tags like '%{json.dumps({k: v})[1:-1]}%'" for k, v in OTHER)
    rows = sqlite3.connect(f"file:{db}?mode=ro", uri=True).execute(
        f"select geom from feat where area_m2 > 0 and lon between {x0} and {x1} and lat between {y0} and {y1} and ({q})").fetchall()
    out = []
    for r in (np.array(dec(g)[0]) for (g,) in rows):
        if len(r) > 3:
            out.append(np.column_stack(to_map(r[:, 0], r[:, 1])))
    assert out, "no school on the plateau: is this the whole osm.sqlite?"
    return out


def rows(T, tx, ty, other):
    """The greenhouses of tile T (tx, ty) → row numbers of its own buildings_ms; other: grounds()."""
    n = T["ctx"][1] if T.get("ctx") else len(T["buildings_ms"])
    out, total = [], 0  # (a height by rule, 10 and more, counts for nothing in the total: it goes with its neighbours)
    for i, r in enumerate(T["buildings_ms"][:n]):
        if not (r[1] == SRC or r[1] >= 10) or not LOW[0] <= r[0] <= LOW[1]:
            continue
        x, y = np.array(r[2::2], float), np.array(r[3::2], float)
        m2 = abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2
        if m2 < LARGE:
            continue
        p = (tx + .5) * SIDE + x.mean() / M, (ty + .5) * SIDE - y.mean() / M
        if any(q[:, 0].min() < p[0] < q[:, 0].max() and q[:, 1].min() < p[1] < q[:, 1].max() and inside_ring(*p, q.tolist()) for q in other):
            continue
        out.append(i)
        total += m2 * (r[1] == SRC)
    return out if total >= TOGETHER else []


def on_plateau(tx, ty):
    (x0, x1), (y1, y0) = to_map(np.array(BOX[::2]), np.array(BOX[1::2]))
    return x0 // SIDE <= tx <= x1 // SIDE and y0 // SIDE <= ty <= y1 // SIDE
