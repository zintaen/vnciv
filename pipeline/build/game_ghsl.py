"""GHSL height de-biasing following OpenGeoWorld's unmappedShare & estimateHeight.

GHSL R2023A provides 100 m average net building height. When a 100 m cell also
contains mapped OSM heights/levels (src 1, 2, or 4), using the cell average raw
for every unmapped building (src == 3) biases heights toward outliers. This module
computes per-cell unmapped volume share and classifies detached vs attached
footprints into discrete floor counts.
"""
from __future__ import annotations

import math
import re

FLOOR_M = 3.2
CELL_M = 100.0
ATTACH_PAD_M = 0.8
ATTACH_GRID_M = 40.0

_RELIGIOUS_RE = re.compile(
    r"(?:church|temple|mosque|stupa|worship|pagoda|shrine|monastery|cathedral|chapel|place_of_worship)",
    re.IGNORECASE,
)
_SHED_RE = re.compile(r"^(?:garage|garages|shed|carport|kiosk|roof|hut)$", re.IGNORECASE)
_HOUSE_RE = re.compile(
    r"^(?:castle|monument|house|detached|semidetached_house|bungalow|villa|farm|farmhouse|cabin|terrace)$",
    re.IGNORECASE,
)
_MAPPED_SRCS = frozenset((1, 2, 4, 5))


def jsround(v: float) -> int:
    """Match JavaScript Math.round() half-toward-+infinity semantics for Python parity."""
    return math.floor(v + 0.5)


def ring_area_centroid(row: list[float] | tuple[float, ...]) -> tuple[float, float, float]:
    """Return (unsigned_area_m2, centroid_x, centroid_y) for a packed row [h_dm, src, x0, y0, ...]."""
    n_pts = (len(row) - 2) // 2
    if n_pts < 3:
        if n_pts <= 0:
            return 0.0, 0.0, 0.0
        sx = sum(row[2 + 2 * k] for k in range(n_pts))
        sy = sum(row[3 + 2 * k] for k in range(n_pts))
        return 0.0, sx / n_pts, sy / n_pts
    area2 = 0.0
    sx = 0.0
    sy = 0.0
    for k in range(n_pts):
        x0 = row[2 + 2 * k]
        y0 = row[3 + 2 * k]
        nk = (k + 1) % n_pts
        x1 = row[2 + 2 * nk]
        y1 = row[3 + 2 * nk]
        area2 += x0 * y1 - x1 * y0
        sx += x0
        sy += y0
    return abs(area2) * 0.5, sx / n_pts, sy / n_pts


def _point_seg_dist2(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx = bx - ax
    dy = by - ay
    len2 = dx * dx + dy * dy
    if len2 <= 1e-12:
        qx, qy = px - ax, py - ay
        return qx * qx + qy * qy
    t = ((px - ax) * dx + (py - ay) * dy) / len2
    if t < 0.0:
        t = 0.0
    elif t > 1.0:
        t = 1.0
    qx = px - (ax + t * dx)
    qy = py - (ay + t * dy)
    return qx * qx + qy * qy


def _rings_touch(row_a: list[float] | tuple[float, ...], row_b: list[float] | tuple[float, ...], pad2: float) -> bool:
    na = (len(row_a) - 2) // 2
    nb = (len(row_b) - 2) // 2
    if na < 2 or nb < 2:
        return False
    # Vertices of A against edges of B
    for ia in range(na):
        px = row_a[2 + 2 * ia]
        py = row_a[3 + 2 * ia]
        for ib in range(nb):
            ib2 = (ib + 1) % nb
            if (
                _point_seg_dist2(
                    px,
                    py,
                    row_b[2 + 2 * ib],
                    row_b[3 + 2 * ib],
                    row_b[2 + 2 * ib2],
                    row_b[3 + 2 * ib2],
                )
                < pad2
            ):
                return True
    # Vertices of B against edges of A
    for ib in range(nb):
        px = row_b[2 + 2 * ib]
        py = row_b[3 + 2 * ib]
        for ia in range(na):
            ia2 = (ia + 1) % na
            if (
                _point_seg_dist2(
                    px,
                    py,
                    row_a[2 + 2 * ia],
                    row_a[3 + 2 * ia],
                    row_a[2 + 2 * ia2],
                    row_a[3 + 2 * ia2],
                )
                < pad2
            ):
                return True
    return False


def _tag_min_height(tag: dict | None) -> float:
    if not tag:
        return 0.0
    if "min" in tag and tag["min"]:
        return float(tag["min"])
    mh = tag.get("min_height")
    if mh is not None:
        try:
            return float(str(mh).strip().split()[0])
        except ValueError:
            pass
    ml = tag.get("building:min_level")
    if ml is not None:
        try:
            return float(ml) * FLOOR_M
        except ValueError:
            pass
    return 0.0


def touching_buildings(
    buildings: list[list[float]] | tuple[list[float], ...],
    tags: list[dict | None] | None = None,
    pad_m: float = ATTACH_PAD_M,
) -> list[bool]:
    """Return per-building boolean indicating whether another footprint sits within pad_m."""
    n = len(buildings)
    attached = [False] * n
    if n < 2:
        return attached

    bboxes: list[tuple[float, float, float, float] | None] = [None] * n
    grid: dict[tuple[int, int], list[int]] = {}
    min_h = [_tag_min_height(tags[i]) if tags and i < len(tags) else 0.0 for i in range(n)]

    for i, row in enumerate(buildings):
        n_pts = (len(row) - 2) // 2
        if n_pts < 3:
            continue
        xs = row[2::2]
        ys = row[3::2]
        x0 = min(xs) - pad_m
        x1 = max(xs) + pad_m
        y0 = min(ys) - pad_m
        y1 = max(ys) + pad_m
        bboxes[i] = (x0, y0, x1, y1)
        gx0 = math.floor(x0 / ATTACH_GRID_M)
        gx1 = math.floor(x1 / ATTACH_GRID_M)
        gy0 = math.floor(y0 / ATTACH_GRID_M)
        gy1 = math.floor(y1 / ATTACH_GRID_M)
        for gx in range(gx0, gx1 + 1):
            for gy in range(gy0, gy1 + 1):
                grid.setdefault((gx, gy), []).append(i)

    pad2 = pad_m * pad_m
    seen_pairs: set[int] = set()
    for cell_list in grid.values():
        m = len(cell_list)
        if m < 2:
            continue
        for a_idx in range(m):
            i = cell_list[a_idx]
            bi = bboxes[i]
            if bi is None:
                continue
            for b_idx in range(a_idx + 1, m):
                j = cell_list[b_idx]
                if attached[i] and attached[j]:
                    continue
                pair_key = (i << 24) | j if i < j else (j << 24) | i
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)
                if min_h[i] != min_h[j]:
                    continue
                bj = bboxes[j]
                if bj is None:
                    continue
                if bi[2] < bj[0] or bj[2] < bi[0] or bi[3] < bj[1] or bj[3] < bi[1]:
                    continue
                if _rings_touch(buildings[i], buildings[j], pad2):
                    attached[i] = True
                    attached[j] = True
    return attached


def _classify_tag(tag: dict | None) -> str:
    if not tag:
        return ""
    look_type = str(tag.get("type") or "")
    bld = str(tag.get("building") or "")
    amenity = str(tag.get("amenity") or "")
    if look_type == "religious" or _RELIGIOUS_RE.search(bld) or _RELIGIOUS_RE.search(amenity):
        return "religious"
    if _SHED_RE.match(bld):
        return "shed"
    if look_type in ("house", "villa") or _HOUSE_RE.match(bld):
        return "house"
    return ""


def _variation_factor(cx: float, cy: float) -> float:
    s = math.sin(cx * 12.9898 + cy * 78.233 + 5.31) * 43758.5453
    frac = s - math.floor(s)
    return 0.8 + 0.4 * frac


def debias_ghsl_buildings(
    buildings: list[list[float]],
    cell_m: float = CELL_M,
    floor_m: float = FLOOR_M,
    tags: list[dict | None] | None = None,
) -> list[list[float]]:
    """Return a non-mutating copy of building rows with src == 3 heights de-biased.

    Rows use packed game format ``[h_dm, src, x0, y0, x1, y1, ...]``. Mapped heights
    (src in {1, 2, 4}) and zero/inferred heights (src != 3) keep their h_dm unchanged.
    """
    out = [list(r) for r in buildings]
    n = len(out)
    if n == 0:
        return out

    areas = [0.0] * n
    cxs = [0.0] * n
    cys = [0.0] * n
    bins: dict[tuple[int, int], list[int]] = {}
    has_ghsl = False

    for i, row in enumerate(out):
        area, cx, cy = ring_area_centroid(row)
        areas[i] = area
        cxs[i] = cx
        cys[i] = cy
        if row[1] == 3 and row[0] > 0:
            has_ghsl = True
        bkey = (math.floor(cx / cell_m), math.floor(cy / cell_m))
        bins.setdefault(bkey, []).append(i)

    if not has_ghsl:
        return out

    attached = touching_buildings(out, tags=tags, pad_m=ATTACH_PAD_M)

    # Compute per-cell unmapped volume share
    shares: dict[tuple[int, int], float] = {}
    for bkey, idxs in bins.items():
        mapped_vol = 0.0
        mapped_area = 0.0
        ghsl_vol = 0.0
        ghsl_area = 0.0
        unmapped_area = 0.0
        for i in idxs:
            area = areas[i]
            if area <= 0.0:
                continue
            h_dm = out[i][0]
            src = out[i][1]
            if src in _MAPPED_SRCS and h_dm > 0:
                h_m = h_dm / 10.0
                mapped_area += area
                mapped_vol += area * h_m
            else:
                unmapped_area += area
                if src == 3 and h_dm > 0:
                    ghsl_area += area
                    ghsl_vol += area * (h_dm / 10.0)
        if ghsl_area <= 0.0 or unmapped_area <= 0.0:
            continue
        cell_h = ghsl_vol / ghsl_area
        if cell_h <= 0.0:
            continue
        all_area = mapped_area + unmapped_area
        raw_share = (cell_h * all_area - mapped_vol) / (unmapped_area * cell_h)
        shares[bkey] = max(0.35, min(1.2, raw_share))

    min_dm = jsround(floor_m * 10.0)
    for i, row in enumerate(out):
        if row[1] != 3 or row[0] <= 0:
            continue
        bkey = (math.floor(cxs[i] / cell_m), math.floor(cys[i] / cell_m))
        share = shares.get(bkey, 1.0)
        eff_h = (row[0] / 10.0) * share
        kind = _classify_tag(tags[i] if tags and i < len(tags) else None)

        if kind == "religious":
            row[0] = jsround(6.4 * 10.0)
            continue
        if kind == "shed":
            floors = 1.0
        elif kind == "house":
            floors = min(eff_h / floor_m, 2.0)
        elif not attached[i]:
            if areas[i] < 25.0:
                floors = 1.0
            elif areas[i] < 220.0:
                floors = min(eff_h / floor_m, 2.0)
            else:
                floors = eff_h / floor_m
        else:
            floors = eff_h / floor_m

        n_floors = max(1, jsround(floors * _variation_factor(cxs[i], cys[i])))
        row[0] = max(min_dm, jsround(n_floors * floor_m * 10.0))

    return out
