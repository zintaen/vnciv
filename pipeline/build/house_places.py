"""Machine outlines (Microsoft, Google) that stand on a street, put right before a square is written (tools/accuracy.py gates it).

Their releases were drawn from satellite pictures that lie metres off; the nationwide table (pipeline/outline_shift.py)
measures what it can from pairs of outlines and OpenStreetMap, and is unsure where those are few. Here a block of a square
moves once more only on evidence: Google's height raster (another picture, 4 m sharp) fits its outlines clearly better 5 m
off or more, that frees them from the streets, and OpenStreetMap's own houses there, where there are any, do not say no.
What still stands on a street is cut back to its edge or steps aside. OpenStreetMap's houses are never touched.
Measured 2026-12-27 on 17,000 pairs: Microsoft's outlines stand 2.2 to 2.6 m (median) and 8 to 9 m (p95) from the same house
in OpenStreetMap, a fifth of them within 1 m. Smaller moves made that worse; one offset per 500 m cell, learned on half of
its pairs and tried on the other half, took only 5 % off the median (worse in four squares): not used.
ponytail: one shift per BLOCK and source; a picture's edge inside a block leaves some of it wrong (cut or left out then).
"""
from __future__ import annotations

import math

PASSES = ((500, 24), (250, 8))  # m: the block's side and the shifts tried, coarse and then fine on what the first moved
STEP = 2               # m: the grid the raster and the outlines are compared on
ENOUGH = 40            # outlines a block needs to speak for itself
GAIN = 3.0             # dm: how much more the raster must stand up over its surroundings, under the moved outlines
MOVE = 5.0             # m: a smaller move is below what the raster and its own offset settle (measured against OpenStreetMap)
TWINS, TWIN = 5, 12.0  # and where OpenStreetMap has TWINS of a block's houses within TWIN m, the move must bring them nearer
HELD, FREED = 8, 0.7   # and the streets: at least HELD outlines of the block stand on one, at most FREED of them after the move
ROAD_W = [16, 12, 10, 8, 5.5]  # m of carriageway by class (web/js/core/space.js ROAD_W)
MID, ON = 1.5, 0.15    # the gate's: an outline with over ON of itself on the middle 2 x MID m of a street stands on it
LEFT = 0.5             # more of it than this on the carriageway: no house there
LEAST = 12.0           # m²: what a cut must leave to be a house


def strips(roads, half):
    """Street rows [cls, x0, y0, …] as strips half(cls) m to each side, segment by segment (GeoJSON polygons)."""
    out = []
    for r in roads:
        for x0, y0, x1, y1 in zip(r[1::2], r[2::2], r[3::2], r[4::2]):
            d = math.hypot(x1 - x0, y1 - y0)
            if d:
                nx, ny = -(y1 - y0) / d * half(r[0]), (x1 - x0) / d * half(r[0])
                out.append({"type": "Polygon", "coordinates": [[(x0 + nx, y0 + ny), (x1 + nx, y1 + ny), (x1 - nx, y1 - ny), (x0 - nx, y0 - ny), (x0 + nx, y0 + ny)]]})
    return out


def _labels(rings, H, step):
    import numpy as np
    from rasterio.features import rasterize
    from rasterio.transform import Affine
    n = int(2 * H / step)
    shapes = [({"type": "Polygon", "coordinates": [[*r, r[0]]]}, i + 1) for i, r in enumerate(rings)]
    grid = dict(out_shape=(n, n), transform=Affine(step, 0, -H, 0, -step, H))
    return rasterize(shapes, dtype="int32", **grid) if shapes else np.zeros((n, n), "int32"), grid


def sheet_shifts(R, H, rings, streets, mapped=()):
    """R: the height raster over the square (dm, STEP m a cell, north row first). rings: one source's outlines [(x, y)…] m.
    streets: the rows of the streets drivable. mapped: the middles of OpenStreetMap's houses, where rings are a sheet that
    holds the same houses. → [(east, north) m for each ring], (0, 0) where the block stays."""
    out = [(0.0, 0.0)] * len(rings)
    if R is None or not rings:
        return out
    for block, reach in PASSES:
        step = _shift_blocks(R, H, [[(x + dx, y + dy) for x, y in r] for r, (dx, dy) in zip(rings, out)], streets, block, reach)
        out = [(dx + a, dy + b) for (dx, dy), (a, b) in zip(out, step)]
    out = [d if math.hypot(*d) >= MOVE else (0.0, 0.0) for d in out]
    return _as_mapped(rings, out, mapped)


def _as_mapped(rings, out, mapped):
    """OpenStreetMap, where it has the same houses, has the last word on a move."""
    cells = {}
    for x, y in mapped:
        cells.setdefault((int(x // TWIN), int(y // TWIN)), []).append((x, y))
    groups = {}
    for i, (ring, d) in enumerate(zip(rings, out)):
        if any(d):
            x, y = mid_of(ring)
            groups.setdefault((math.floor(x / 250), math.floor(y / 250), d), []).append((i, x, y))
    for (_, _, (dx, dy)), who in groups.items():
        was, then = [], []
        for _, x, y in who:
            half = (x + dx / 2, y + dy / 2)  # (matched half way: neither place is favoured)
            a, b = int(half[0] // TWIN), int(half[1] // TWIN)
            near = [q for u in (-1, 0, 1) for v in (-1, 0, 1) for q in cells.get((a + u, b + v), ())]
            q = min(near, key=lambda q: math.dist(half, q), default=None)
            if q and math.dist(half, q) <= TWIN:
                was.append(math.dist((x, y), q))
                then.append(math.dist((x + dx, y + dy), q))
        if len(was) >= TWINS and sorted(then)[len(then) // 2] >= sorted(was)[len(was) // 2]:
            for i, _, _ in who:
                out[i] = (0.0, 0.0)
    return out


def _shift_blocks(R, H, rings, streets, block, reach):
    import numpy as np
    from rasterio.features import rasterize
    out = [(0.0, 0.0)] * len(rings)
    lab, grid = _labels(rings, H, STEP)
    n = lab.shape[0]
    road = rasterize(strips(streets, lambda c: MID), dtype="uint8", **grid) if streets else np.zeros_like(lab)
    mid = [(sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)) for r in rings]
    blocks = {}
    for i, (x, y) in enumerate(mid):
        blocks.setdefault((math.floor(x / block), math.floor(y / block)), []).append(i)
    k = reach // STEP
    cells = int(block / STEP)
    for (bx, by), ids in blocks.items():
        if len(ids) < ENOUGH:
            continue
        x0, x1 = max(0, int((bx * block + H) / STEP) - 20), min(n, int((bx * block + H) / STEP) + cells + 20)
        y0, y1 = max(0, int((H - (by + 1) * block) / STEP) - 20), min(n, int((H - by * block) / STEP) + 20)
        mine = np.isin(lab[y0:y1, x0:x1], np.array(ids) + 1)
        if not mine.any():
            continue
        near = mine.copy()
        for ax in (0, 1):  # (the ring 6 m round them)
            near = np.logical_or.reduce([np.roll(near, d, ax) for d in range(-3, 4)])
        (iy, ix), (oy, ox) = np.nonzero(mine), np.nonzero(near & (lab[y0:y1, x0:x1] == 0))
        if not len(oy):
            continue
        at = lambda M, yy, xx, i, j: M[np.clip(yy + y0 - j, 0, n - 1), np.clip(xx + x0 + i, 0, n - 1)]
        fit = lambda i, j: float(at(R, iy, ix, i, j).mean()) - float(at(R, oy, ox, i, j).mean())
        score = {(i, j): fit(i, j) for i in range(-k, k + 1) for j in range(-k, k + 1)}
        (i, j), top = max(score.items(), key=lambda q: q[1])
        if (i, j) == (0, 0) or top - score[0, 0] < GAIN or max(abs(i), abs(j)) == k:
            continue
        who = lab[y0:y1, x0:x1][iy, ix]
        u, inv = np.unique(who, return_inverse=True)
        cnt = np.bincount(inv)
        on = lambda i, j: int((np.bincount(inv, weights=at(road, iy, ix, i, j)) > ON * cnt).sum())
        was = on(0, 0)
        if was < HELD or on(i, j) > FREED * was:  # (the streets, the second witness, must say the same)
            continue
        for r in ids:
            out[r] = (float(i * STEP), float(j * STEP))
    return out


def twins(rings, mapped):
    """The same house in a sheet and in OpenStreetMap: mutual nearest middles within TWIN m, areas alike. → [(i, j)]."""
    mids = [[mid_of(r) for r in q] for q in (rings, mapped)]
    areas = [[area(r) for r in q] for q in (rings, mapped)]
    cells = [{}, {}]
    for side in (0, 1):
        for i, (x, y) in enumerate(mids[side]):
            cells[side].setdefault((int(x // TWIN), int(y // TWIN)), []).append(i)

    def nearest(p, side):
        a, b = int(p[0] // TWIN), int(p[1] // TWIN)
        near = [i for u in (-1, 0, 1) for v in (-1, 0, 1) for i in cells[side].get((a + u, b + v), ())]
        i = min(near, key=lambda i: math.dist(p, mids[side][i]), default=None)
        return i if i is not None and math.dist(p, mids[side][i]) <= TWIN else None

    out = []
    for i, p in enumerate(mids[0]):
        j = nearest(p, 1)
        if j is not None and nearest(mids[1][j], 0) == i and 0.6 <= areas[0][i] / max(areas[1][j], 1) <= 1.6:
            out.append((i, j))
    return out


def outline_error(rings, mapped):
    """How far a sheet's houses stand from the same houses in OpenStreetMap, for the square's record."""
    d = sorted(math.dist(mid_of(rings[i]), mid_of(mapped[j])) for i, j in twins(rings, mapped))
    q = lambda f: round(d[min(len(d) - 1, int(f * len(d)))], 1) if len(d) >= 20 else None
    return dict(against="OpenStreetMap", pairs=len(d), median_m=q(0.5), p95_m=q(0.95))


def area(ring):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1]))) / 2


def half_plane(ring, nx, ny, c):
    """The part of ring [(x, y)…] where nx x + ny y >= c."""
    out = []
    for a, b in zip(ring, ring[1:] + ring[:1]):
        da, db = nx * a[0] + ny * a[1] - c, nx * b[0] + ny * b[1] - c
        if da >= 0:
            out.append(a)
        if (da >= 0) != (db >= 0):
            t = da / (da - db)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def cut_back(ring, streets, width=lambda c: ROAD_W[c]):
    """ring cut to the edge of each street it lies over, on the side its middle is; None: nothing of a house is left."""
    for r in streets:
        half = width(r[0]) / 2
        for x0, y0, x1, y1 in zip(r[1::2], r[2::2], r[3::2], r[4::2]):
            d = math.hypot(x1 - x0, y1 - y0)
            if not d or len(ring) < 3:
                continue
            ux, uy = (x1 - x0) / d, (y1 - y0) / d
            along = [(p[0] - x0) * ux + (p[1] - y0) * uy for p in ring]
            off = [(p[1] - y0) * ux - (p[0] - x0) * uy for p in ring]
            if max(along) <= 0 or min(along) >= d or min(off) >= half or max(off) <= -half:
                continue
            side = 1 if sum(off) >= 0 else -1
            nx, ny = -uy * side, ux * side
            ring = half_plane(ring, nx, ny, nx * x0 + ny * y0 + half)
    return ring if len(ring) >= 3 and area(ring) >= LEAST else None


NUDGE, CLEAR, SHARED = 12, 0.1, 0.3  # m a house left on a street may be stepped aside; how much of it may then still lie on a
# carriageway (cut off) and on another house (more: it is that house, seen twice)


def step_aside(R, H, rings, standing, streets):
    """A house may only go if it has no true place: rings that off_streets would leave out, each stepped straight off the
    nearest street, to the nearest free ground on either side (where both are as near, to the one the raster stands higher
    on). standing: every outline that stays. → for each ring the ring moved and cut to the edge, or why it has no true place:
    "street" (no ground off the carriageway near), "other_house" (that ground is another house's), "too_small"."""
    import numpy as np
    from rasterio.features import rasterize
    out = ["street"] * len(rings)
    if not rings or not streets:
        return out
    lab, grid = _labels(rings, H, 1)
    n = lab.shape[0]
    car = rasterize(strips(streets, lambda c: ROAD_W[c] / 2), dtype="uint8", **grid).astype(bool)
    taken = (_labels(standing, H, 1)[0] > 0) if standing else np.zeros_like(car)
    fine = None if R is None else np.repeat(np.repeat(R, STEP, 0), STEP, 1)[:n, :n]
    yy, xx = np.nonzero(lab)
    order = np.argsort(lab[yy, xx], kind="stable")
    yy, xx = yy[order], xx[order]
    cuts = np.searchsorted(lab[yy, xx], np.arange(1, len(rings) + 2))
    segs = [(r, seg) for r in streets for seg in zip(r[1::2], r[2::2], r[3::2], r[4::2])]
    S = np.array([s for _, s in segs], float)
    for i, ring in enumerate(rings):
        ys, xs = yy[cuts[i]:cuts[i + 1]], xx[cuts[i]:cuts[i + 1]]
        if not len(ys):
            continue
        mx, my = mid_of(ring)
        d = S[:, 2:] - S[:, :2]
        t = np.clip(((mx - S[:, 0]) * d[:, 0] + (my - S[:, 1]) * d[:, 1]) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
        near = int(np.argmin(np.hypot(mx - S[:, 0] - t * d[:, 0], my - S[:, 1] - t * d[:, 1])))
        ux, uy = d[near] / max(math.hypot(*d[near]), 1e-9)
        side = 1 if (my - S[near, 1]) * ux - (mx - S[near, 0]) * uy >= 0 else -1
        best = None  # (metres stepped, -height, east, north)
        for s in (side, -side):
            for m in range(1, NUDGE + 1):
                e, no = round(-uy * s * m), round(ux * s * m)
                at_y, at_x = np.clip(ys - no, 0, n - 1), np.clip(xs + e, 0, n - 1)
                if car[at_y, at_x].mean() > CLEAR:
                    continue
                if taken[at_y, at_x].mean() > SHARED:
                    out[i] = "other_house"
                else:
                    seen = 0.0 if fine is None else float(fine[at_y, at_x].mean())
                    if best is None or (m, -seen) < best[:2]:
                        best = (m, -seen, e, no, at_y, at_x)
                    break
        if best:
            *_, e, no, at_y, at_x = best
            cut = cut_back([(x + e, y + no) for x, y in ring], _beside(streets, mx + e, my + no))
            out[i] = cut or "too_small"
            if cut:
                taken[at_y, at_x] = True
    return out


def _beside(streets, x, y, reach=60):
    """The segments within reach of (x, y), each as a street row of its own."""
    return [[r[0], *seg] for r in streets for seg in zip(r[1::2], r[2::2], r[3::2], r[4::2])
            if min(seg[0], seg[2]) - reach <= x <= max(seg[0], seg[2]) + reach and min(seg[1], seg[3]) - reach <= y <= max(seg[1], seg[3]) + reach]


def off_streets(H, rings, streets):
    """rings: machine outlines [(x, y)…] m; streets: rows [cls, x0, y0, …] with cls <= 4. → [None (stays as it is) | [] (left
    out: mostly on a street) | the cut ring] for each."""
    import numpy as np
    from rasterio.features import rasterize
    out = [None] * len(rings)
    if not rings or not streets:
        return out
    lab, grid = _labels(rings, H, 1)
    n = np.bincount(lab.ravel(), minlength=len(rings) + 1)[1:]
    share = lambda half: np.bincount(lab.ravel(), weights=rasterize(strips(streets, half), dtype="uint8", **grid).ravel(), minlength=len(rings) + 1)[1:] / np.maximum(n, 1)
    mid, car = share(lambda c: MID), share(lambda c: ROAD_W[c] / 2)
    cell, near = 50.0, {}
    for r in streets:
        for seg in zip(r[1::2], r[2::2], r[3::2], r[4::2]):
            for a in range(math.floor(min(seg[0], seg[2]) / cell) - 1, math.floor(max(seg[0], seg[2]) / cell) + 2):
                for b in range(math.floor(min(seg[1], seg[3]) / cell) - 1, math.floor(max(seg[1], seg[3]) / cell) + 2):
                    near.setdefault((a, b), []).append([r[0], *seg])
    for i in np.nonzero(mid > ON)[0]:
        ring = rings[i]
        c = (math.floor(sum(p[0] for p in ring) / len(ring) / cell), math.floor(sum(p[1] for p in ring) / len(ring) / cell))
        cut = None if car[i] > LEFT else cut_back(list(ring), near.get(c, []))
        out[i] = cut or []
    return out


CLOSED = 0.65  # m: a house this near a street's middle line leaves no lane to drive (traffic's measure)


def clear_middle(rings, streets):
    """Machine outlines a street's middle line runs into or closer than CLOSED (streets: rows [carriageway width m, x0, y0, …]):
    cut back to the carriageway's edge, or None where less than half would stay (the road is newer than the outline, or there
    is no house). → rings, the untouched ones as they were."""
    import numpy as np
    S = np.array([(r[0], *seg) for r in streets for seg in zip(r[1::2], r[2::2], r[3::2], r[4::2]) if seg[:2] != seg[2:]], float)
    out = list(rings)
    if not len(S):
        return out
    d = S[:, 3:5] - S[:, 1:3]
    L = np.hypot(d[:, 0], d[:, 1])
    u = d / L[:, None]
    for i, ring in enumerate(rings):
        if not ring:
            continue
        P = np.array(ring, float)
        near = np.flatnonzero((np.minimum(S[:, 1], S[:, 3]) <= P[:, 0].max() + 20) & (np.maximum(S[:, 1], S[:, 3]) >= P[:, 0].min() - 20)
                              & (np.minimum(S[:, 2], S[:, 4]) <= P[:, 1].max() + 20) & (np.maximum(S[:, 2], S[:, 4]) >= P[:, 1].min() - 20))
        if not len(near):
            continue
        q = P[None, :, :] - S[near, None, 1:3]
        along = q[..., 0] * u[near, 0, None] + q[..., 1] * u[near, 1, None]
        off = q[..., 1] * u[near, 0, None] - q[..., 0] * u[near, 1, None]
        hit = (along.max(1) > 0) & (along.min(1) < L[near]) & (off.min(1) < CLOSED) & (off.max(1) > -CLOSED)
        if not hit.any():
            continue
        cut = cut_back(list(ring), [list(S[k]) for k in near[hit]], width=float)
        out[i] = cut if cut and area(cut) >= area(ring) / 2 else None
    return out


BIG, PART, THIN, FINER, BUILT = 200.0, 40.0, 1.5, 1 / 3, .5  # m²: a roof this large is cut in parts; the least part; m: half the width of a strip that is
# no house; share of a part under houses of another source: those are the houses


def split_streets(rings, streets, wide, seen=None, finer=(), reach=math.inf, solid=(), added=None):
    """clear_middle, and no large roof goes for a street across it: the outlines a street's middle runs into, of BIG m² and more, are
    cut along the street (wide: the same rows as streets, their width with the pavements, and the bridges': a deck is no roof) and every part of PART m² and more stays.
    A smaller one that clear_middle leaves out stays where one part of it is half of it or more. What clear_middle keeps stays as it is.
    seen(polygon): the share of it where the height raster shows a building, or None: no value (a new part needs BUILT of it: a wood
    or a yard with a few sheds is often one outline). finer: rings of the other sources, known up to reach m from the middle; solid: rings that stand,
    as this source's own untouched ones do: a new part gives way to them. added: a list that takes the parts that are new here, beyond what clear_middle keeps.
    → ([the rings that take each one's place], [why nothing of it, or some large part of it, stays: (reason, m², x, y)])."""
    from shapely import STRtree
    from shapely.geometry import LineString, Polygon, box as sbox
    from shapely.ops import unary_union
    from .game_city import keyhole
    old = clear_middle(rings, streets)
    out, why = [[q] if q else [] for q in old], []
    hit = [i for i, (r, q) in enumerate(zip(rings, old)) if r and q is not r and (q is None or area(r) >= BIG)]
    if not hit:
        return out, why
    lines = [LineString(list(zip(r[1::2], r[2::2]))).buffer(r[0] / 2, cap_style="flat", join_style="mitre", mitre_limit=2) for r in wide]
    tree = STRtree(lines)
    small = [Polygon(r).buffer(0) for r in finer if r and len(r) > 2]
    on, known = STRtree(small), sbox(-min(reach, 1e6), -min(reach, 1e6), min(reach, 1e6), min(reach, 1e6))
    # without its strips narrower than 2 THIN; inside what it was: widened again, a sharp corner grows a spike, over the street too
    broad = lambda p: p.buffer(-THIN, join_style="mitre").buffer(THIN, join_style="mitre").intersection(p)  # noqa: E731
    say = lambda reason, m2, r: why.append((reason, round(m2), *(round(v) for v in mid_of(r))))  # noqa: E731
    solid = [Polygon(r).buffer(0) for r in [*solid, *(q for r, q in zip(rings, old) if q)] if r and len(r) > 2]
    stand, placed = STRtree(solid), []
    for i in hit:
        ring, size, was = rings[i], area(rings[i]), out[i]
        whole = Polygon(ring).buffer(0)
        left = broad(whole.difference(unary_union([lines[k] for k in tree.query(whole)] + [Polygon(q).buffer(0) for q in was])))
        parts = [q for q in getattr(left, "geoms", [left]) if q.geom_type == "Polygon" and q.area >= max(LEAST, PART if size >= BIG else size / 2)]
        if not parts and not was:
            say("on a street: no part of a house's size beside it", size, ring)
        for q in parts:
            under, here = [small[k] for k in on.query(q)], q.intersection(known)
            walls = [v for v in (solid[k] for k in stand.query(q)) if v.intersection(q).area > 1]
            beside = walls + [s for s in under if 1 < s.intersection(q).area < s.area / 2]  # (a house it reaches into, not one it covers: both stay)
            if under and unary_union(under).intersection(here).area > FINER * here.area:
                reason = "houses of another source stand there"
            elif walls and unary_union(walls).intersection(q).area > FINER * q.area or any(p.intersection(q).area > FINER * min(p.area, q.area) for p in placed):
                reason = "the same roof twice"
            elif size >= BIG and seen and (share := seen(q)) is not None and share < BUILT:
                reason = "a street across it and the height raster shows no building on most of it"
            else:
                reason = None
            if not reason and beside:
                rest = broad(q.difference(unary_union(beside)))
                rest = max((v for v in getattr(rest, "geoms", [rest]) if v.geom_type == "Polygon"), key=lambda v: v.area, default=Polygon())
                if rest.area < max(LEAST, PART if size >= BIG else size / 2):
                    reason = "houses of another source stand there"
                else:
                    q = rest
            if reason:
                say(reason, q.area, list(q.exterior.coords)[:-1])
                continue
            q = q.simplify(.3)
            placed.append(q)
            out[i] = out[i] + [part := keyhole([(round(a, 1), round(b, 1)) for a, b in q.exterior.coords[:-1]], [[(round(a, 1), round(b, 1)) for a, b in h.coords[:-1]] for h in q.interiors if Polygon(h).area > LEAST])]
            if added is not None:
                added.append(part)
    return out, why


def mid_of(ring):
    return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)


SEEN_DM, ROW = 30, 3  # a house the raster sees too (a second source, dm), and so many of them along one street: a row it runs through


def street_faults(R, H, rings, drop, streets):
    """Of the Microsoft outlines that would be left out (indices drop), those the raster sees too, ROW or more within 40 m
    along one street: the street is drawn through a row of houses. → (the indices that stay, [(x, y) of each])."""
    import numpy as np
    seen = []
    if R is not None and drop:
        lab, _ = _labels([rings[i] for i in drop], H, STEP)
        n = np.bincount(lab.ravel(), minlength=len(drop) + 1)[1:]
        tall = np.bincount(lab.ravel(), weights=R.ravel(), minlength=len(drop) + 1)[1:] / np.maximum(n, 1)
        seen = [drop[k] for k in np.nonzero(tall >= SEEN_DM)[0]]

    def off(p, r):
        best = math.inf
        for x0, y0, x1, y1 in zip(r[1::2], r[2::2], r[3::2], r[4::2]):
            dx, dy = x1 - x0, y1 - y0
            L2 = dx * dx + dy * dy
            t = max(0, min(1, ((p[0] - x0) * dx + (p[1] - y0) * dy) / L2)) if L2 else 0
            best = min(best, math.hypot(p[0] - x0 - t * dx, p[1] - y0 - t * dy))
        return best

    mids = [mid_of(rings[i]) for i in seen]
    on = [min(range(len(streets)), key=lambda s: off(m, streets[s])) for m in mids]
    stay = [k for k, m in enumerate(mids) if sum(on[j] == on[k] and math.dist(m, q) <= 40 for j, q in enumerate(mids)) >= ROW]
    return {seen[k] for k in stay}, [mids[k] for k in stay]


CLOSE_BY, AROUND, FEW, SEEN_AROUND = 50, 100, 5, 0.5  # m, m, outlines, share: the raster sees enough of what stands round it to be
SMALL = 100.0  # trusted there (round CLOSE_BY; under FEW outlines there, round AROUND); and no bigger than this (m²) is dropped
ROW = 10.0  # m: another outline on the carriageway this close makes it a row: there the street is in doubt, not the house


def never_there(R, covered, H, rings, others, streets):
    """Of Microsoft's outlines (none of them OpenStreetMap's too), those no second witness has: the middle on a carriageway,
    and nothing under them in the height raster, which covers the spot. → (dropped: small, and the raster sees most of what
    stands round them, else it may be older than the house, and no other outline on the carriageway by them; doubtful: the
    rest, kept: is the street or the house wrong?),
    indices both. others: every machine outline of the square."""
    import numpy as np
    from rasterio.features import rasterize
    from rasterio.transform import Affine
    if R is None or not rings or not streets:
        return [], []

    car = rasterize(strips(streets, lambda c: ROAD_W[c] / 2), out_shape=(int(2 * H), int(2 * H)), transform=Affine(1, 0, -H, 0, -1, H), dtype="uint8")
    at_1m = lambda p: car[min(int(2 * H) - 1, max(0, int(H - p[1]))), min(int(2 * H) - 1, max(0, int(p[0] + H)))]
    on = [i for i, q in enumerate(rings) if at_1m(mid_of(q))]
    if not on:
        return [], []

    def read(q):
        xs, ys = zip(*q)
        c0, r0 = max(0, int((min(xs) + H) // STEP)), max(0, int((H - max(ys)) // STEP))
        c1, r1 = min(n, int((max(xs) + H) // STEP) + 1), min(n, int((H - min(ys)) // STEP) + 1)
        if c1 <= c0 or r1 <= r0:
            return False, False
        at = rasterize([{"type": "Polygon", "coordinates": [[*q, q[0]]]}], out_shape=(r1 - r0, c1 - c0), dtype="uint8",
                       transform=Affine(STEP, 0, c0 * STEP - H, 0, -STEP, H - r0 * STEP)).astype(bool)
        return bool(at.any()) and bool(covered[r0:r1, c0:c1][at].all()), bool((R[r0:r1, c0:c1][at] > 0).any())

    n = int(2 * H / STEP)
    mids = np.array([mid_of(q) for q in others]).reshape(-1, 2)
    cell = lambda p: (min(n - 1, max(0, int((H - p[1]) // STEP))), min(n - 1, max(0, int((p[0] + H) // STEP))))
    seen = np.array([R[cell(p)] > 0 for p in mids])
    also = [j for j, q in enumerate(others) if at_1m(mid_of(q))]
    gone, doubt = [], []
    for i in on:
        known, stands = read(rings[i])
        if not known or stands:
            continue
        away = np.hypot(*(mids - mid_of(rings[i])).T)
        near = (away > 1) & (away <= CLOSE_BY)
        if near.sum() < FEW:
            near = (away > 1) & (away <= AROUND)
        trusted = near.sum() >= FEW and seen[near].mean() >= SEEN_AROUND
        m = mid_of(rings[i])
        row = any(math.dist(m, mid_of(others[j])) > 1 and min(math.dist(m, p) for p in [mid_of(others[j]), *others[j]]) <= ROW for j in also)
        (gone if trusted and not row and area(rings[i]) <= SMALL else doubt).append(i)
    return gone, doubt


# --- reclaimed ground ------------------------------------------------------------------------------------------------------
CELL = 2                       # m
KERB, YARD, CLOSE = 8, 6, 10   # m of land round a street's middle and round a house; gaps up to twice CLOSE are the block's
STREET_M, HOUSES = 100, 8      # a quarter: at least so much street and so many houses in the water, else a jetty or stilts
LEAST_LAND = 2000.0            # m²


def _grow(m, n):
    """Boolean grid m grown by n cells (squares and diamonds in turn: near enough a circle)."""
    import numpy as np
    m = np.pad(m, 1)
    for k in range(n):
        g = m.copy()
        g[1:] |= m[:-1]
        g[:-1] |= m[1:]
        g[:, 1:] |= g[:, :-1] if k % 2 else m[:, :-1]
        g[:, :-1] |= g[:, 1:] if k % 2 else m[:, 1:]
        m = g
    return m[1:-1, 1:-1]


BANK = 2.0  # m of bank each side of the carriageway of a street lying in water


def banks(H, water, land, streets, least=4):
    """A carriageway never lies in water: a causeway, or a shore road the outline overlaps, stands on a bank. streets: rows
    [cls, x0, y0, …] of the streets on the ground (no bridge, no tunnel). → [(outer ring, hole rings, street m)].
    least: m of a street's middle a bank must carry; 0: every wet piece of a carriageway, its edge alone too."""
    import numpy as np
    from rasterio.features import rasterize, shapes
    from rasterio.transform import Affine
    n = int(2 * H / CELL)
    grid = dict(out_shape=(n, n), transform=Affine(CELL, 0, -H, 0, -CELL, H))
    mask = lambda shp: rasterize(shp, dtype="uint8", **grid).astype(bool) if shp else np.zeros((n, n), bool)
    poly = lambda rings: [{"type": "Polygon", "coordinates": [[*r, r[0]]]} for r in rings if len(r) >= 3]
    wet = mask(poly(water)) & ~mask(poly(land))
    mid = mask([{"type": "LineString", "coordinates": list(zip(r[1::2], r[2::2]))} for r in streets if len(r) > 4])
    if least and not (mid & wet).any():
        return []
    if not least:
        wet = _grow(wet, 1)  # (the raster takes a cell by its middle: the water's rim would stay wet under a kerb)
    add = _grow(mask(strips(streets, lambda c: ROAD_W[c] / 2 + BANK)), 1) & wet
    if not add.any():
        return []
    out = []
    for geom, _ in shapes(add.astype("uint8"), mask=add, transform=grid["transform"], connectivity=8):
        rings = [[tuple(p) for p in r[:-1]] for r in geom["coordinates"]]
        street_m = int((mask([geom]) & mid).sum()) * CELL
        if street_m >= least:
            out.append((rings[0], rings[1:], street_m))
    return out


NARROW, PAVE_W = 3.0, 4.5  # m: a strip this wide or less; the pavement beside a carriageway


def slabs(H, rings, streets):
    """Outlines too narrow to be a house that stand mostly on a street's pavement or edge. → their indices."""
    import numpy as np
    from rasterio.features import rasterize

    def width(ring):
        best = math.inf
        for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
            d = math.hypot(x1 - x0, y1 - y0)
            if d:
                off = [((y1 - y0) * (x - x0) - (x1 - x0) * (y - y0)) / d for x, y in ring]
                best = min(best, max(off) - min(off))
        return best

    thin = [i for i, r in enumerate(rings) if width(r) <= NARROW]
    if not thin or not streets:
        return []
    lab, grid = _labels([rings[i] for i in thin], H, 1)
    n = np.bincount(lab.ravel(), minlength=len(thin) + 1)[1:]
    band = rasterize(strips(streets, lambda c: ROAD_W[c] / 2 + PAVE_W), dtype="uint8", **grid)
    on = np.bincount(lab.ravel(), weights=band.ravel(), minlength=len(thin) + 1)[1:]
    return [thin[k] for k in np.nonzero(on > n / 2)[0]]


def reclaimed(H, water, land, streets, houses):
    """Water and sea drawn where a mapped quarter stands: the outline is older than the ground. water, land: rings;
    streets: the lines of the streets on the ground (no bridge) [(x, y)…]; houses: rings. → [(outer ring, hole rings, street m,
    houses)] of the ground to lay over the water."""
    import numpy as np
    from rasterio.features import rasterize, shapes
    from rasterio.transform import Affine
    n = int(2 * H / CELL)
    grid = dict(out_shape=(n, n), transform=Affine(CELL, 0, -H, 0, -CELL, H))
    poly = lambda rings: [{"type": "Polygon", "coordinates": [[*r, r[0]]]} for r in rings if len(r) >= 3]
    mask = lambda shp: rasterize(shp, dtype="uint8", **grid).astype(bool) if shp else np.zeros((n, n), bool)
    wet = mask(poly(water)) & ~mask(poly(land))
    if not wet.any():
        return []
    mid = mask([{"type": "LineString", "coordinates": s} for s in streets if len(s) > 1])
    deep = ~_grow(~wet, 3)  # (6 m from the shore: a shore road grazing the outline is no quarter)
    if not (mid & deep).any():
        return []
    lab, _ = _labels(houses, H, CELL)
    ids = np.unique(lab[wet & (lab > 0)])
    built = np.isin(lab, ids) & _grow(mid & wet, 30 // CELL)  # (the block: houses in the water within 30 m of such a street)
    add = _grow(mid & wet, KERB // CELL) | _grow(built, YARD // CELL)
    add = ~_grow(~_grow(add, CLOSE // CELL), CLOSE // CELL) | add
    add &= wet
    out = []
    for geom, _ in shapes(add.astype("uint8"), mask=add, transform=grid["transform"], connectivity=8):
        rings = [[tuple(p) for p in r[:-1]] for r in geom["coordinates"]]
        part = mask([geom])
        street_m = int((part & mid).sum()) * CELL
        k = len(np.unique(lab[part & built & (lab > 0)]))
        if area(rings[0]) >= LEAST_LAND and street_m >= STREET_M and k >= HOUSES:
            out.append((rings[0], rings[1:], street_m, k))
    return out
