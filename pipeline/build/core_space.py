"""What stands on a scene's ground, for the builders that must keep things apart (the Python side of web/js/core/space.js):
road widths that fit between the buildings (core_roads.py) and buildings that never stand on a road, a track, water or
another building (game_city.py). Local metres, x east, y north; rings and lines are flat [x0, y0, x1, y1, …] lists.
Pure Python + numpy; tested by tests/test_world_space.py.
"""
from __future__ import annotations

import math

import numpy as np

# drawn carriageway width (m) by class when a way has no width of its own (web/js/core/space.js ROAD_W): 0 motorway /
# trunk, 1 primary, 2 secondary, 3 tertiary, 4 residential, 5 pedestrian, 6 service, 7 footway
ROAD_W = [16, 12, 10, 8, 5.5, 4, 4, 2]
LANE_W = 3.25
ALLEY_W = 3.0      # service=alley (hẻm / ngõ) without a width tag
MIN_W = 1.6        # m: the narrowest drawn drivable way (two motorbikes pass); footways 1.0
MIN_W_FOOT = 1.0
MARGIN = 0.3       # m kept between a carriageway edge and a footprint
TOL = 0.3          # m: an overlap smaller than this is not counted (footprints are simplified at 1 m)
ON_LINE = 1.0      # m: a footprint this close to a road's centre line stands on the road (dropped by game_city)
ON_FOOT = 0.6      # … to a footway's
ON_RAIL = 1.8      # … to a track's (a train is ~3 m wide)
DRIVEN = (0, 1, 2, 3, 4, 6)
F_TUNNEL, F_ALLEY = 16, 256


def base_width(cls, flags, lanes, lanes_f, lanes_b, width_dm):
    """The way's width before fitting (m): the OSM width tag, else lanes × LANE_W, else ALLEY_W for an alley, else
    ROAD_W by class."""
    if width_dm:
        return width_dm / 10
    n = (lanes_f + lanes_b) or lanes
    if n and cls <= 4:
        return n * LANE_W
    if flags & F_ALLEY:
        return ALLEY_W
    return ROAD_W[cls]


class Segs:
    """A grid of segments [ax, ay, bx, by] with a tag each (cell m)."""

    def __init__(self, segs, tags=None, cell=20.0):
        self.s = np.asarray(segs, dtype=float).reshape(-1, 4)
        self.tags = tags
        self.cell = cell
        self.grid = {}
        for k, (ax, ay, bx, by) in enumerate(self.s):
            for i in range(int(math.floor(min(ax, bx) / cell)), int(math.floor(max(ax, bx) / cell)) + 1):
                for j in range(int(math.floor(min(ay, by) / cell)), int(math.floor(max(ay, by) / cell)) + 1):
                    self.grid.setdefault((i, j), []).append(k)

    def near(self, x0, y0, x1, y1):
        c = self.cell
        out = set()
        for i in range(int(math.floor(x0 / c)), int(math.floor(x1 / c)) + 1):
            for j in range(int(math.floor(y0 / c)), int(math.floor(y1 / c)) + 1):
                out.update(self.grid.get((i, j), ()))
        return np.fromiter(out, dtype=np.int64, count=len(out))


def point_seg(px, py, s):
    """Distances from points (n) to segments s (m × 4) → (n, m)."""
    px, py = np.asarray(px, float)[:, None], np.asarray(py, float)[:, None]
    ax, ay, bx, by = s[:, 0][None], s[:, 1][None], s[:, 2][None], s[:, 3][None]
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    L = np.where(L == 0, 1, L)
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / L, 0, 1)
    return np.hypot(ax + dx * t - px, ay + dy * t - py)


def ring_edges(r):
    x, y = np.asarray(r[0::2], float), np.asarray(r[1::2], float)
    return np.stack([x, y, np.roll(x, -1), np.roll(y, -1)], 1)


def in_ring(r, px, py):
    """Points (n) inside a flat ring → bool (n)."""
    e = ring_edges(r)
    px, py = np.asarray(px, float)[:, None], np.asarray(py, float)[:, None]
    yi, yj, xi, xj = e[:, 1][None], e[:, 3][None], e[:, 0][None], e[:, 2][None]
    with np.errstate(divide="ignore", invalid="ignore"):
        cross = ((yi > py) != (yj > py)) & (px < (xj - xi) * (py - yi) / (yj - yi) + xi)
    return (cross.sum(1) % 2) == 1


def seg_ring_dist(s, r):
    """Distance from each segment (m × 4) to a ring's area (0 when it enters it) → (m,)."""
    e = ring_edges(r)
    d = np.minimum(point_seg(s[:, 0], s[:, 1], e).min(1), point_seg(s[:, 2], s[:, 3], e).min(1))
    d = np.minimum(d, point_seg(e[:, 0], e[:, 1], s).min(0))
    # proper crossings
    def orient(ax, ay, bx, by, cx, cy):
        return np.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
    A = [s[:, k][:, None] for k in range(4)]
    B = [e[:, k][None] for k in range(4)]
    o1 = orient(*A[:2], *A[2:], *B[:2]) * orient(*A[:2], *A[2:], *B[2:])
    o2 = orient(*B[:2], *B[2:], *A[:2]) * orient(*B[:2], *B[2:], *A[2:])
    d = np.where(((o1 < 0) & (o2 < 0)).any(1), 0, d)
    inside = in_ring(r, s[:, 0], s[:, 1]) | in_ring(r, s[:, 2], s[:, 3])
    return np.where(inside, 0, d)


def ring_box(r, pad=0.0):
    xs, ys = r[0::2], r[1::2]
    return min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad


def ring_area(r):
    x, y = np.asarray(r[0::2], float), np.asarray(r[1::2], float)
    return abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))) / 2


def overlap_depth(a, b):
    """How deep a vertex of one ring lies inside the other (m; 0 = no overlap)."""
    d = 0.0
    for p, q in ((a, b), (b, a)):
        px, py = np.asarray(p[0::2], float), np.asarray(p[1::2], float)
        ins = in_ring(q, px, py)
        if ins.any():
            d = max(d, float(point_seg(px[ins], py[ins], ring_edges(q)).min(1).max()))
    return d


def contains(a, b):
    """Is ring b inside ring a (every vertex)?"""
    return bool(in_ring(a, b[0::2], b[1::2]).all())


def fit_width(pts, base, minw, rings, grid, q=5):
    """Fit a way's width between the footprints: min(base, 2·(the q-th percentile clearance along its centre line −
    MARGIN)), at least minw. pts: flat line; rings: footprint rings; grid: Segs over the rings' edges (tags = ring
    index)."""
    xs, ys = np.asarray(pts[0::2], float), np.asarray(pts[1::2], float)
    sx, sy = [xs[0]], [ys[0]]
    for i in range(len(xs) - 1):  # samples every ~1 m
        n = max(1, int(math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i])))
        f = np.arange(1, n + 1) / n
        sx.extend(xs[i] + (xs[i + 1] - xs[i]) * f)
        sy.extend(ys[i] + (ys[i + 1] - ys[i]) * f)
    sx, sy = np.asarray(sx), np.asarray(sy)
    r = base / 2 + MARGIN + 1
    cand = grid.near(sx.min() - r, sy.min() - r, sx.max() + r, sy.max() + r)
    if not len(cand):
        return base
    d = point_seg(sx, sy, grid.s[cand]).min(1)
    for k in set(grid.tags[c] for c in cand):  # a sample inside a footprint: no clearance there
        d = np.where(in_ring(rings[k], sx, sy), 0, d)
    clear = float(np.percentile(d, q))
    return max(minw, min(base, 2 * (clear - MARGIN)))
