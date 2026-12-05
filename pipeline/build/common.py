"""Shared helpers for builders: the world interim, cell lookups and site snapping."""
from __future__ import annotations

import math
from collections import deque

from ..geo import UNIT, MapProjection
from ..hexgrid import HexGrid
from ..store import load_interim


class World:
    def __init__(self):
        w = load_interim("_world")
        self.raw = w
        self.grid = HexGrid(**w["grid"])
        self.proj = MapProjection(**w["projection"])
        self.owner, self.county, self.water = w["owner"], w["county"], w["water"]
        self.states, self.counties, self.old_new = w["states"], w["counties"], w["old_new"]
        self.samples = w["county_samples"]
        self.pct = w["pct"]

    def land(self, i):
        return i >= 0 and self.owner[i] >= 0

    def state_abbr(self, cell):
        return self.states[self.owner[cell]] if self.land(cell) else None

    def city_of_cell(self, cell):
        """The city id (former province ISO) whose province holds the cell."""
        k = self.county[cell] if cell is not None and cell >= 0 else -1
        return self.counties[k] if k >= 0 else None

    def county_cells(self):
        """{former-province index: [cells]} by the cell's county."""
        out = {}
        for i, k in enumerate(self.county):
            if k >= 0 and self.owner[i] >= 0:
                out.setdefault(k, []).append(i)
        return out

    def point_county(self, lon, lat):
        """Former-province index at a point by the official outlines (not the hex's majority), or -1."""
        if not hasattr(self, "_prov_r"):
            from .world import province_rasters
            self._prov_r = province_rasters()[1] + 1  # +1, 0 = none
        from .world import look
        return look(self._prov_r, lon, lat)

    def place(self, lon, lat, rings=2):
        """(cell, former-province index) for a site: the hex is snapped to land, the province comes from the point,
        and the hex is kept in that province when one within reach is."""
        x, y = self.proj(lon, lat)
        k = self.point_county(lon, lat)
        cell = site_cell(self, x, y, rings, county=k) if k >= 0 else None
        if cell is None:
            cell = site_cell(self, x, y, rings)
            if cell is not None and k < 0:
                k = self.county[cell]
        return cell, k

    def center(self, i):
        return self.grid.center(*self.grid.col_row(i))

    def km(self, d_units):
        return d_units / UNIT


def site_cell(W: World, x, y, rings=1, county=None):
    """The Vietnamese land cell at (x, y), else the nearest one within `rings` hexes (optionally in `county`)."""
    c = W.grid.cell_at(x, y)
    ok = (lambda i: W.land(i) and (county is None or W.county[i] == county))
    if c >= 0 and ok(c):
        return c
    if c < 0:
        return None
    seen, q, best = {c}, deque([(c, 0)]), None
    while q:
        i, d = q.popleft()
        if d > rings:
            break
        if ok(i):
            cx, cy = W.center(i)
            dist = math.hypot(cx - x, cy - y)
            if best is None or dist < best[0]:
                best = (dist, i)
        for j in W.grid.neighbours(i):
            if j not in seen:
                seen.add(j)
                q.append((j, d + 1))
    return best[1] if best else None


def wkt_point(s):
    """'Point(lon lat)' → (lon, lat)."""
    a, b = s[s.index("(") + 1: s.index(")")].split()
    return float(a), float(b)


def stitch(ways):
    """Join way segments ([(lon, lat)...]) into closed rings by matching end points."""
    segs = [list(w) for w in ways if len(w) >= 2]
    rings = []
    while segs:
        ring = segs.pop()
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for k, s in enumerate(segs):
                if s[0] == ring[-1]:
                    ring += s[1:]
                elif s[-1] == ring[-1]:
                    ring += s[-2::-1]
                elif s[-1] == ring[0]:
                    ring = s[:-1] + ring
                elif s[0] == ring[0]:
                    ring = s[:0:-1] + ring
                else:
                    continue
                segs.pop(k)
                changed = True
                break
        if ring[0] == ring[-1] and len(ring) >= 4:
            rings.append(ring)
    return rings


def rings(e):
    """(outer rings, inner rings) [[(lon, lat)…]…] of a way or multipolygon relation, stitched closed."""
    if e["type"] == "way":
        return stitch([[(p["lon"], p["lat"]) for p in e.get("geometry", []) if p]]), []
    mem = [m for m in e.get("members", []) if m.get("type") == "way" and m.get("geometry")]
    pts = lambda m: [(p["lon"], p["lat"]) for p in m["geometry"] if p]
    return (stitch([pts(m) for m in mem if m.get("role") != "inner"]),
            stitch([pts(m) for m in mem if m.get("role") == "inner"]))


OUTSIDE_MAX_M = 1500  # a park or protected-area point may lie this far outside its own outline (edge noise)
INSIDE_M = (200, 100, 400, 800)  # a moved point stands this far inside the edge (the first step that is inside)


def into_outline(W: World, rings, lon, lat):
    """(lon, lat, metres the point lay outside) for a site with closed outline rings [[(lon, lat)…]…] (even-odd): a point
    more than OUTSIDE_MAX_M outside moves across the outline's nearest edge, just inside it (INSIDE_M in)."""
    from ..geo import Shape
    shape = Shape([[W.proj(*p) for p in r] for r in rings])
    px, py = W.proj(lon, lat)
    if not shape.rings or shape.contains(px, py):
        return lon, lat, 0.0

    def near(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        t = max(0.0, min(1.0, ((px - a[0]) * dx + (py - a[1]) * dy) / ((dx * dx + dy * dy) or 1)))
        x, y = a[0] + t * dx, a[1] + t * dy
        return math.hypot(x - px, y - py), x, y
    d, ex, ey = min(near(a, b) for r in shape.rings for a, b in zip(r, r[1:] + r[:1]))
    out_m = d / UNIT * 1000
    if out_m <= OUTSIDE_MAX_M:
        return lon, lat, out_m
    ux, uy = (ex - px) / d, (ey - py) / d
    for m in INSIDE_M:  # past the edge along the same line; a thin spot of the outline may need a longer step
        x, y = ex + ux * m / 1000 * UNIT, ey + uy * m / 1000 * UNIT
        if shape.contains(x, y):
            return (*W.proj.inverse(x, y), out_m)
    return lon, lat, out_m  # no inside point on that line: left as it is
