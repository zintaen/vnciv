"""True heights inside every square: the ground on a grid and the height of every street, from FABDEM.

web/data/game/heights/<id>.json, beside the scene file and never mixed into it: FABDEM is CC BY-NC-SA 4.0, the scenes are
OpenStreetMap's (ODbL).

    {id, source, licence, url, unit: 0.1, half_m, n, step_m, z[n²], roads_of: [rows, vertices], streets: [[h]],
     bridges: [row], tunnels: [row]}

z: decimetres above the sea, row 0 south, west to east, the last point on +half_m. streets[i] belongs to the scene's
roads[i]: each leg between two vertices is cut into m = max(1, ceil(leg / 15 m)) equal parts, one height at the start of
each part and one at the row's last vertex. Over the last 200 m both go over into the country's own ground (z9 and the fine
archive), so the outermost row equals what is drawn outside. Bridges and tunnels are straight ramps between their ends.

    uv run --group h3 python -m pipeline.build.game_true_heights [ids…]     # data/raw/big/game_fabdem_30/<cell>.tif
"""
from __future__ import annotations

import gzip
import json
import math
import struct
import sys

import numpy as np

from ..fetch import RAW, ROOT
from ..geo import scene_scale
from . import game_city as G
from . import game_country as C
from .h3grid import to_map

SRC = RAW / "big" / "game_fabdem_30"
OUT = ROOT / "web" / "data" / "game" / "heights"
PLAIN = ROOT / "data" / "interim" / "game" / "heights-plain"  # (not served, not in git)
URL = "https://data.bris.ac.uk/data/dataset/s5hqmjcdj8yo2ibzi9b4ew3sn"
STEP, PART = 30.0, 15.0          # m: the ground's grid; the longest stretch of street without a height of its own
BLEND, AVERAGE, CROSS = 200.0, 70.0, 8.0  # m: into the country at the edge; how far a street is averaged; a crossing
NEAR_EDGE = 50.0                 # m: the averaging fades out over this much before the square's edge
STEP_MAX = 0.3                   # m: more than this between streets that touch is a step
NEAR_WATER = 150.0               # m: a water point's level is taken from the water this near
SHARP, BEND = 25.0, 2.0          # m: the shorter averaging, taken over as the long one leaves the ground by BEND … 2 BEND
BY_DECK = 40.0                   # m: a leg this near a bridge or tunnel is held to LANE whatever the models show
MAIN, LANE, HILL = 0.12, 0.15, 0.10  # slopes: a main road's most; a lane's where only this terrain is steep; a hill's in both models


class Country:
    """The height (m) the country draws at (lon, lat): z9 tiles, and the fine ones where built (country.js withFine)."""

    def __init__(self):
        from pmtiles.reader import MmapSource, Reader
        man = json.loads((ROOT / "web/data/game/country.json").read_text())
        self.base, self.fine = (Reader(MmapSource(open(C.OUT_DIR / man[k]["file"], "rb"))) for k in ("archive", "fine"))
        self.tiles = {}

    def tile(self, x, y):
        if (x, y) not in self.tiles:
            raw = self.base.get(9, x, y)
            if raw is None:
                self.tiles[x, y] = None
                return None
            h = C.decode_tile(gzip.decompress(raw))["h"].astype(np.float64)
            f = self.fine.get(9, x, y)
            if f is not None:
                f = gzip.decompress(f)
                F = struct.unpack_from("<H", f, 6)[0]
                v = np.cumsum(np.frombuffer(f, "<i2", (F + 1) ** 2, 16).reshape(F + 1, F + 1), axis=1, dtype=np.int16).astype(np.float64)
                i = np.arange(F + 1) * (h.shape[0] - 1) / F
                c = bilinear(h, *np.meshgrid(i, i))
                k = np.arange(F + 1)
                edge = np.minimum(k, F - k)
                e = np.clip(np.minimum(*np.meshgrid(edge, edge)) / (BLEND * F / (C.side(9) * 200)), 0, 1)
                h = np.where((v <= 0) & (c <= 0), c, c + (v - c) * e * e * (3 - 2 * e))
            self.tiles[x, y] = h
        return self.tiles[x, y]

    def __call__(self, lon, lat):
        px, py = to_map(np.atleast_1d(lon), np.atleast_1d(lat))
        s = C.side(9)
        tx, ty = (px // s).astype(int), (py // s).astype(int)
        out = np.zeros(len(px))
        for x, y in set(zip(tx.tolist(), ty.tolist())):
            h = self.tile(x, y)
            if h is None:
                continue
            m = (tx == x) & (ty == y)
            g = (h.shape[0] - 1) / s
            out[m] = bilinear(h, (px[m] - x * s) * g, (py[m] - y * s) * g) / 10
        return out


def bilinear(a, x, y):
    """a[row, col] at fractional (x = col, y = row), held at the border."""
    x, y = np.clip(x, 0, a.shape[1] - 1), np.clip(y, 0, a.shape[0] - 1)
    i, j = np.minimum(x.astype(int), a.shape[1] - 2), np.minimum(y.astype(int), a.shape[0] - 2)
    u, v = x - i, y - j
    return (a[j, i] * (1 - u) * (1 - v) + a[j, i + 1] * u * (1 - v) + a[j + 1, i] * (1 - u) * v + a[j + 1, i + 1] * u * v)


def fabdem(lon, lat):
    """FABDEM (m) at the points, bilinear between its pixels (1° tiles, a little over their edges from the neighbours)."""
    import rasterio
    out = np.full(len(lon), np.nan)
    key = np.floor(lat).astype(int) * 1000 + np.floor(lon).astype(int)
    for k in np.unique(key):
        la, lo = divmod(int(k), 1000)
        if not (f := SRC / f"N{la:02d}E{lo:03d}.tif").exists():
            continue  # (abroad, or open sea: nan)
        with rasterio.open(f) as t:
            m = key == k
            x, y = (lon[m] - t.transform.c) / t.transform.a - 0.5, (lat[m] - t.transform.f) / t.transform.e - 0.5
            x0, y0 = max(0, int(x.min()) - 1), max(0, int(y.min()) - 1)
            a = t.read(1, window=((y0, min(t.height, int(y.max()) + 3)), (x0, min(t.width, int(x.max()) + 3)))).astype(np.float64)
            a[a == t.nodata] = 0  # (the open sea)
            out[m] = bilinear(a, x - x0, y - y0)
    return out


def inside(rings, x, y):
    """Which points lie in any of the flat rings."""
    hit = np.zeros(x.shape, bool)
    for r in rings:
        q = np.array(r, float).reshape(-1, 2)
        box = (x >= q[:, 0].min()) & (x <= q[:, 0].max()) & (y >= q[:, 1].min()) & (y <= q[:, 1].max())
        if not box.any():
            continue
        px, py, odd = x[box], y[box], np.zeros(box.sum(), bool)
        for (ax, ay), (bx, by) in zip(q, np.roll(q, -1, axis=0)):
            if ay != by:
                odd ^= ((ay > py) != (by > py)) & (px < ax + (py - ay) / (by - ay) * (bx - ax))
        hit[box] |= odd
    return hit


def water_mask(scene, x, y):
    dry = inside(scene.get("land", []), x, y)
    wet = np.ones(x.shape, bool) if scene.get("base") == "sea" else inside(scene["water"], x, y)
    for r in scene["rivers"]:
        w, q = r[0], np.array(r[1:], float).reshape(-1, 2)
        for (ax, ay), (bx, by) in zip(q, q[1:]):
            d = (bx - ax) ** 2 + (by - ay) ** 2
            t = np.clip(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (d or 1), 0, 1)
            wet |= np.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) <= w / 2
    return wet & ~dry


def ground(scene, lonlat):
    """→ (grid heights before the edge, water mask, xs): water level, banks no lower than it, nothing below the sea."""
    H = scene["half_m"]
    n = math.ceil(2 * H / STEP) + 1
    xs = np.linspace(-H, H, n)
    x, y = np.meshgrid(xs, xs)
    z = fabdem(*lonlat(x.ravel(), y.ravel())).reshape(n, n)
    wet = water_mask(scene, x, y)
    k = round(NEAR_WATER / (2 * H / (n - 1)))
    level = z.copy()
    for j, i in zip(*np.nonzero(wet)):
        win = (slice(max(0, j - k), j + k + 1), slice(max(0, i - k), i + k + 1))
        level[j, i] = np.percentile(z[win][wet[win]], 20)
    z = np.where(wet, level, z)
    bank = np.where(wet, level, -np.inf)
    pad = np.pad(bank, 1, constant_values=-np.inf)
    near = np.max([pad[1 + a:n + 1 + a, 1 + b:n + 1 + b] for a in (-1, 0, 1) for b in (-1, 0, 1)], axis=0)
    z = np.where(wet, z, np.maximum(z, near))
    return np.maximum(z, 0), wet, xs


def stations(row):
    """A road row → [(x, y)]: the places of its heights (see the module's head)."""
    q = list(zip(row[1::2], row[2::2]))
    out = []
    for (ax, ay), (bx, by) in zip(q, q[1:]):
        m = max(1, math.ceil(math.hypot(bx - ax, by - ay) / PART - 1e-9))
        out += [(ax + (bx - ax) * k / m, ay + (by - ay) * k / m) for k in range(m)]
    return out + [q[-1]]


def decks(path, boxes):
    """One pass over an OSM file → per box [("bridges" | "tunnels", [(lon, lat)…])]."""
    import osmium
    idx = G.box_index(boxes)
    out = [[] for _ in boxes]
    for o in osmium.FileProcessor(str(path)).with_locations().with_filter(osmium.filter.KeyFilter("bridge", "tunnel")):
        t = o.tags
        if not o.is_way() or not t.get("highway"):
            continue
        kind = ("bridges" if t.get("bridge") not in (None, "no") else
                "tunnels" if t.get("tunnel") not in (None, "no", "building_passage", "covered") else None)
        if not kind:
            continue
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        hit = {i for lon, lat in ll for i in idx.get((math.floor(lon / G.GRID), math.floor(lat / G.GRID)), ())
               if boxes[i][0] <= lon <= boxes[i][2] and boxes[i][1] <= lat <= boxes[i][3]}
        for i in hit:
            out[i].append((kind, ll))
    return out


def which_rows(roads, ways, H):
    """ways: [(kind, [(x, y)…])] → {row index: kind}: a row is a deck when all its vertices are nodes of one deck way (a
    vertex made by the square's edge excepted)."""
    at = {}
    for w, (_, q) in enumerate(ways):
        for x, y in q:
            at.setdefault((round(x), round(y)), set()).add(w)
    out = {}
    for i, r in enumerate(roads):
        common = None
        for x, y in zip(r[1::2], r[2::2]):
            if max(abs(x), abs(y)) >= H - 0.15:
                continue
            here = set().union(*(at.get((round(x) + a, round(y) + b), set()) for a in (-1, 0, 1) for b in (-1, 0, 1)))
            here = {w for w in here if min(math.dist((x, y), p) for p in ways[w][1]) <= 0.3}
            common = here if common is None else common & here
            if not common:
                break
        if common:
            out[i] = ways[min(common)][0]
    return out


def crossings(rows, pts, deck):
    """Places where two ground streets cross without a shared vertex → [((row, k), (row, k+1), (row', k'), (row', k'+1))]."""
    cells, out = {}, []
    for i, p in enumerate(pts):
        if i in deck:
            continue
        for k in range(len(p) - 1):
            (ax, ay), (bx, by) = p[k], p[k + 1]
            for c in {(int(min(ax, bx) // 30) + u, int(min(ay, by) // 30) + v)
                      for u in range(int(abs(bx - ax) // 30) + 2) for v in range(int(abs(by - ay) // 30) + 2)}:
                cells.setdefault(c, []).append((i, k))
    seen = set()
    for legs in cells.values():
        for a, (i, k) in enumerate(legs):
            for j, m in legs[a + 1:]:
                if i == j or (i, k, j, m) in seen:
                    continue
                seen.add((i, k, j, m))
                p, q, r, s = pts[i][k], pts[i][k + 1], pts[j][m], pts[j][m + 1]
                side = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
                if side(p, q, r) * side(p, q, s) < 0 and side(r, s, p) * side(r, s, q) < 0:
                    out.append(((i, k), (i, k + 1), (j, m), (j, m + 1)))
    return out


def touching(pts, deck):
    """Where two ground streets come within 2 m of each other → [(point, (row, k, f), (row', k', f'))]: the place on each as
    leg k and the part f of it walked (sampled every 2 m)."""
    cells, out = {}, []
    for i, q in enumerate(pts):
        if i in deck:
            continue
        for k in range(len(q) - 1):
            d = math.dist(q[k], q[k + 1])
            for t in range(int(d // 2) + 1):
                f = t * 2 / d if d else 0
                p = (q[k][0] + (q[k + 1][0] - q[k][0]) * f, q[k][1] + (q[k + 1][1] - q[k][1]) * f)
                cx, cy = int(p[0] // 2), int(p[1] // 2)
                for a in (-1, 0, 1):
                    for b in (-1, 0, 1):
                        for j, o, at in cells.get((cx + a, cy + b), ()):
                            if j != i and math.dist(o, p) <= 2:
                                out.append((p, (i, k, f), at))
                cells.setdefault((cx, cy), []).append((i, p, (i, k, f)))
    return out


def limit(cls, drop, d):
    """The steepest a leg d m long may be, given the other height model's drop over it (m): a main road never over MAIN; a
    lane whose steepness only this terrain shows (a cutting, a bank, a house left in) never over LANE; None: a hill lane."""
    return MAIN if cls <= 2 else None if abs(drop) >= HILL * d else LANE


def streets(scene, deck, sample, into, second=None):
    """sample: (x[], y[]) → the ground's height (m) before the edge; into: (h[], x[], y[]) → h gone over into the
    country → per row the heights of its stations (m)."""
    rows = scene["roads"]
    pts = [stations(r) for r in rows]
    flat = [p for q in pts for p in q]
    first = np.cumsum([0] + [len(q) for q in pts]).tolist()
    up = list(range(len(flat)))

    def find(a):
        while up[a] != a:
            up[a] = up[up[a]]
            a = up[a]
        return a

    def join(a, b):
        up[find(a)] = find(b)

    key = lambda p: (round(p[0] * 10), round(p[1] * 10))
    same, legs, grid = {}, {}, {}
    for i, q in enumerate(pts):
        for k, p in enumerate(q):
            a = first[i] + k
            if key(p) in same:
                join(a, same[key(p)])
            else:
                same[key(p)] = a
            if i not in deck and max(abs(p[0]), abs(p[1])) < scene["half_m"] - 0.5:  # (an edge station stands at the country's, alone)
                grid.setdefault((int(p[0] // CROSS), int(p[1] // CROSS)), []).append(a)
        for x, y in zip(rows[i][1::2], rows[i][2::2]):
            legs[key((x, y))] = legs.get(key((x, y)), 0) + 2
        for x, y in (q[0], q[-1]):
            legs[key((x, y))] -= 1
    ground_keys = {key(p) for i, q in enumerate(pts) if i not in deck for p in q}
    for (x, y), n in legs.items():  # (a crossing: every ground station near it at one height)
        if n < 3 or (x, y) not in ground_keys:
            continue
        x, y = x / 10, y / 10
        cx, cy = int(x // CROSS), int(y // CROSS)
        near = [a for u in (-1, 0, 1) for v in (-1, 0, 1) for a in grid.get((cx + u, cy + v), ()) if math.dist(flat[a], (x, y)) <= CROSS]
        for a in near[1:]:
            join(a, near[0])
    ends = [first[i] + k for i, q in enumerate(pts) if i not in deck for k, p in enumerate(q) if max(map(abs, p)) >= scene["half_m"] - 0.5]
    for n, a in enumerate(ends):  # (lanes leaving the square side by side share one cross-section)
        for b in ends[n + 1:]:
            if math.dist(flat[a], flat[b]) <= 5:
                join(a, b)
    for c in crossings(rows, pts, deck):
        for i, k in c[1:]:
            join(first[i] + k, first[c[0][0]] + c[0][1])
    g = [find(a) for a in range(len(flat))]
    fx, fy = np.array([p[0] for p in flat]), np.array([p[1] for p in flat])
    raw = into(sample(fx, fy), fx, fy)  # (into the country before the averaging, which smooths the way over)
    links, total, count = {}, {}, {}
    for i, q in enumerate(pts):
        for k in range(len(q) - 1):
            a, b = g[first[i] + k], g[first[i] + k + 1]
            if a != b:
                for u, v in ((a, b), (b, a)):
                    links.setdefault(u, []).append((v, math.dist(q[k], q[k + 1]), i in deck))
    for a, r in enumerate(g):
        total[r], count[r] = total.get(r, 0) + raw[a], count.get(r, 0) + 1
    own = {r: total[r] / count[r] for r in total}
    grounded = {g[first[i] + k] for i, q in enumerate(pts) if i not in deck for k in range(len(q))}
    value = dict(own)
    def mean(r, reach):  # (each stretch by its length, the nearer counting more)
        dist, todo = {r: (0.0, min(PART, max((d for _, d, _ in links.get(r, ())), default=PART)))}, [r]
        while todo:
            u = todo.pop()
            for v, d, on_deck in links.get(u, ()):
                far = dist[u][0] + d
                if not on_deck and far < min(dist.get(v, (reach,))[0], reach):
                    dist[v] = far, d
                    todo.append(v)
        w = {u: (1 - d / reach) * leg for u, (d, leg) in dist.items()}
        return sum(w[u] * own[u] for u in w) / sum(w.values())

    for r in grounded:  # (the profile averaged along the streets; over less where the ground bends sharply: a spur, a gully)
        v = mean(r, AVERAGE)
        sharp = min(1.0, max(0.0, (abs(v - own[r]) - BEND) / BEND))
        if sharp:
            v += (mean(r, SHARP) - v) * sharp
        x, y = flat[r]  # (by the edge a street keeps its own ground: it meets the country there)
        a = min(1.0, max(0.0, (scene["half_m"] - max(abs(x), abs(y))) / NEAR_EDGE))
        value[r] = own[r] + (v - own[r]) * a
    edge = {}  # (a group with a station on the square's edge stands exactly at the country there)
    for i, q in enumerate(pts):
        for k, p in enumerate(q):
            if i not in deck and max(map(abs, p)) >= scene["half_m"] - 0.5:
                edge.setdefault(g[first[i] + k], []).append(p)
    pinned = set(edge)
    if pinned:
        xy = np.array([np.mean(m, axis=0) for m in edge.values()])
        for r, v in zip(edge, into(np.zeros(len(edge)), xy[:, 0], xy[:, 1]).tolist()):
            value[r] = v
    pairs = []
    for _, a, b in touching(pts, deck):
        c = {}
        for (i, k, f), sign in ((a, 1), (b, -1)):
            for r, w in ((g[first[i] + k], 1 - f), (g[first[i] + k + 1], f)):
                c[r] = c.get(r, 0) + sign * w
        norm = sum(w * w for r, w in c.items() if r not in pinned)
        if norm > 0.01:
            pairs.append((list(c.items()), norm, STEP_MAX - 0.05, STEP_MAX - 0.1))
    decks = np.array([p for i in deck for p in pts[i]] or [(1e9, 1e9)], float)
    for i, row in enumerate(scene["roads"] if second else ()):
        if i in deck:
            continue
        ends, k = list(zip(row[1::2], row[2::2])), first[i]
        drops = np.diff(second(np.array([x for x, _ in ends], float), np.array([y for _, y in ends], float))).tolist()
        for p0, p1, drop in zip(ends, ends[1:], drops):
            d = math.dist(p0, p1)
            n = max(1, math.ceil(d / PART - 1e-9))
            by_deck = np.hypot(*(decks - np.add(p0, p1) / 2).T).min() < BY_DECK  # (a bridge's bank left in the ground: no hill)
            lim = limit(row[0], 0 if by_deck else drop, max(d, 1.0))
            for _ in range(n if lim else 0):
                a, b = g[k], g[k + 1]
                k += 1
                norm = (a not in pinned) + (b not in pinned)
                if a != b and norm:
                    pairs.append(([(a, 1), (b, -1)], norm, lim * d / n + 0.02, lim * d / n))
            k += 0 if lim else n
    for _ in range(400):  # (streets that touch are one ground there: pulled together until no step is left)
        moved = False
        for c, norm, over, to in pairs:
            gap = sum(value[r] * w for r, w in c)
            if abs(gap) > over:
                take = (gap - math.copysign(to, gap)) / norm
                for r, w in c:
                    if r not in pinned:
                        value[r] -= take * w
                moved = True
        if not moved:
            break
    free = [r for r in value if r not in grounded]
    for _ in range(3000):  # (decks: straight between their ends)
        moved = 0.0
        for r in free:
            near = [(value[v], 1 / max(d, 0.5)) for v, d, _ in links.get(r, ())]
            if near:
                new = sum(h * w for h, w in near) / sum(w for _, w in near)
                moved, value[r] = max(moved, abs(new - value[r])), new
        if moved < 0.005:
            break
    return pts, [[value[g[first[i] + k]] for k in range(len(q))] for i, q in enumerate(pts)]


def measure(pts, hs, deck, H):
    """Steps: two ground street pieces within 2 m of each other more than STEP_MAX apart in height. Slopes over 12 %."""
    steep, steep_m = [], 0.0
    for i, (q, h) in enumerate(zip(pts, hs)):
        for k in range(len(q) - 1):
            d = math.dist(q[k], q[k + 1])
            if d >= 3 and abs(h[k + 1] - h[k]) / d > 0.12:
                steep.append((abs(h[k + 1] - h[k]) / d, q[k]))
                steep_m += d
    val = lambda i, k, f: hs[i][k] + (hs[i][k + 1] - hs[i][k]) * f
    steps = [(abs(val(*a) - val(*b)), p) for p, a, b in touching(pts, deck) if abs(val(*a) - val(*b)) > STEP_MAX]
    where = []
    for d, p in sorted(steps, reverse=True):
        if all(math.dist(p, q) > 30 for _, q in where):
            where.append((d, p))
    return where, sorted(steep, reverse=True), steep_m


def smoothed(z):
    """The grid averaged over about 100 m, its outer row kept: the way out should the per-street heights (computed along
    OpenStreetMap's lines) not be allowed: the client would take the streets from the ground."""
    k = np.exp(-0.5 * np.arange(-3, 4) ** 2.0)
    out = z
    for ax in (0, 1):
        out = np.apply_along_axis(lambda a: np.convolve(np.pad(a, 3, mode="edge"), k / k.sum(), mode="valid"), ax, out)
    out[[0, -1], :], out[:, [0, -1]] = z[[0, -1], :], z[:, [0, -1]]
    return out


def build(scene, country, ways):
    """→ (the heights file's content, its measures)."""
    sid, o, H = scene["id"], scene["origin"], scene["half_m"]
    kx, ky = scene_scale(sid, o["lat"])
    lonlat = lambda x, y: (o["lon"] + x / kx, o["lat"] + y / ky)
    z, wet, xs = ground(scene, lonlat)
    n = len(xs)

    def into_country(h, x, y):
        w = np.clip((H - np.maximum(np.abs(x), np.abs(y))) / BLEND, 0, 1)
        c = country(*lonlat(x, y))
        h = c + (h - c) * w * w * (3 - 2 * w)
        return np.where(w > 0, np.maximum(h, 0), h)  # (no coast below the sea; the outer row stays the country's)

    x, y = np.meshgrid(xs, xs)
    final = into_country(z.ravel(), x.ravel(), y.ravel()).reshape(n, n)
    local = [(k, [((lon - o["lon"]) * kx, (lat - o["lat"]) * ky) for lon, lat in ll]) for k, ll in ways]
    deck = which_rows(scene["roads"], local, H)
    to_i = (n - 1) / (2 * H)
    pts, hs = streets(scene, deck, lambda x, y: bilinear(z, (x + H) * to_i, (y + H) * to_i), into_country, lambda x, y: country(*lonlat(x, y)))
    out = dict(id=sid, sources=["game_fabdem_30", "game_cop_dem_30", "game_cop_dem_90"], source="FABDEM V1-2 (University of Bristol), from Copernicus GLO-30", licence="CC BY-NC-SA 4.0", url=URL,
               unit=0.1, half_m=H, n=n, step_m=round(2 * H / (n - 1), 4), z=np.rint(final.ravel() * 10).astype(int).tolist(),
               roads_of=[len(scene["roads"]), sum(len(r) // 2 for r in scene["roads"])],
               streets=[[int(round(v * 10)) for v in h] for h in hs],
               bridges=sorted(i for i, k in deck.items() if k == "bridges"), tunnels=sorted(i for i, k in deck.items() if k == "tunnels"))
    steps, steep, steep_m = measure(pts, hs, deck, H)
    edge = np.zeros((n, n), bool)
    edge[[0, -1], :] = edge[:, [0, -1]] = True
    ex, ey = x[edge], y[edge]
    c = country(*lonlat(ex, ey))
    ter = scene["terrain"]
    tz = np.array(ter["z"], float).reshape(ter["n"], ter["n"])
    level = tz.max() - tz.min() <= 15  # (world.js draws such a town flat)
    g = (ter["n"] - 1) / (2 * H)
    before = np.abs((np.median(tz) if level else bilinear(tz, (ex + H) * g, (ey + H) * g)) - c)
    after = np.abs(final[edge] - c)
    ll = lambda p: f"{o['lat'] + p[1] / ky:.6f},{o['lon'] + p[0] / kx:.6f}"
    m = dict(id=sid, level=bool(level), decks=len(deck), water_points=int(wet.sum()), steps=len(steps),
             worst_steps=[[round(float(d), 2), ll(p)] for d, p in steps[:5]], steep_m=round(steep_m),
             worst_slopes=[[round(float(s) * 100), ll(p)] for s, p in steep[:3]],
             edge_before=[round(float(v), 2) for v in np.percentile(before, [50, 95, 100])],
             edge_after_max=round(float(after.max()), 3), below_sea=int((final[~edge & ~wet] < 0).sum()))
    steep_legs, off_ground = [], []  # (lists to look at: legs over 15 %, street points more than 5 m off the ground)
    for i, (r, q, h) in enumerate(zip(scene["roads"], pts, hs)):
        if i in deck:
            continue
        a = np.array(q)
        under = bilinear(final, (a[:, 0] + H) * to_i, (a[:, 1] + H) * to_i)
        k = int(np.argmax(np.abs(under - h)))
        if abs(under[k] - h[k]) > 5:
            off_ground.append([round(float(h[k] - under[k]), 1), i, ll(q[k])])
        v, k = list(zip(r[1::2], r[2::2])), 0
        for p0, p1 in zip(v, v[1:]):
            d = math.dist(p0, p1)
            n_ = max(1, math.ceil(d / PART - 1e-9))
            if d > 5 and abs(h[k + n_] - h[k]) / d > 0.15:
                steep_legs.append([round(100 * abs(h[k + n_] - h[k]) / d), i, ll(p0), round(d)])
            k += n_
    m.update(legs_over_15=sorted(steep_legs, reverse=True), off_ground_over_5=sorted(off_ground, key=lambda e: -abs(e[0])),
             roads_of=out["roads_of"])
    plain = {k: v for k, v in out.items() if k not in ("roads_of", "streets", "bridges", "tunnels")}
    plain["z"] = np.rint(smoothed(final).ravel() * 10).astype(int).tolist()
    return out, m, plain


def main(ids):
    from .. import fetch  # noqa: F401  (RAW)
    files = [ROOT / "data" / "interim" / "game" / f"{i}.json" for i in ids] or sorted((ROOT / "data" / "interim" / "game").glob("*.json"))
    scenes = [s for s in (json.loads(f.read_text()) for f in files) if "roads" in s]

    def box(s):
        o, h = s["origin"], s["half_m"]
        kx, ky = scene_scale(s["id"], o["lat"])
        return o["lon"] - h / kx, o["lat"] - h / ky, o["lon"] + h / kx, o["lat"] + h / ky

    ways = {}
    groups = [(G.PBF, [s for s in scenes if s["kind"] != "island"])] + \
        [(RAW / "big" / "game_osm_islands" / f"{s['id']}.osm", [s]) for s in scenes if s["kind"] == "island"]
    for path, group in groups:
        if group:
            for s, w in zip(group, decks(path, [box(s) for s in group])):
                ways[s["id"]] = w
    country, out = Country(), []
    OUT.mkdir(parents=True, exist_ok=True)
    PLAIN.mkdir(parents=True, exist_ok=True)
    for s in scenes:
        data, m, plain = build(s, country, ways[s["id"]])
        (OUT / f"{s['id']}.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
        (PLAIN / f"{s['id']}.json").write_text(json.dumps(plain, separators=(",", ":")) + "\n")
        out.append(m)
        print(json.dumps(dict(m, legs_over_15=len(m["legs_over_15"]), off_ground_over_5=len(m["off_ground_over_5"])), ensure_ascii=False), flush=True)
    have = {f.stem: f.stat().st_size for f in sorted(OUT.glob("*.json")) if f.name != "index.json"}
    (OUT / "index.json").write_text(json.dumps({"sources": ["game_fabdem_30", "game_cop_dem_30", "game_cop_dem_90"], "scenes": have},
                                              separators=(",", ":")) + "\n")
    report = PLAIN.parent / "heights-report.json"
    old = {e["id"]: e for e in json.loads(report.read_text())} if ids and report.exists() else {}
    report.write_text(json.dumps(list((old | {e["id"]: e for e in out}).values()), ensure_ascii=False, separators=(",", ":")) + "\n")
    return out


if __name__ == "__main__":
    main(sys.argv[1:])
