"""road_lines.json: the expressways, national roads and railways of infrastructure.json as their mapped lines
(OpenStreetMap, the same downloads), simplified for the map, so the 2D map draws a road where it runs and not from hex
centre to hex centre. Read lazily (render/art/improvements.js loadRoads) by the road and rail layers and by everything
that moves along them. Hex links stay in infrastructure.json for what counts by hex."""
from __future__ import annotations

import heapq
import json
import math
from collections import defaultdict

from ..fetch import RAW
from ..store import load_web, write_web
from .common import World
from .infrastructure import route_ref

Q = 10            # steps per map unit (20 m)
TOL = 0.15        # Douglas-Peucker tolerance, map units (30 m)
STEP = 0.25       # the parallel test's sampling, map units (50 m)
NEAR = 0.45       # two carriageways closer than this (90 m) and running the same way are one drawn road
MIN_RUN = 1.5     # a piece shorter than this (300 m) left by the parallel test is a slip road's or a junction's
SPAN = 1.5        # bridges and tunnels from this long (300 m) are listed (the map cuts a road at water 340 m wide and more)
REACH = 1         # and reach this much further (200 m), the drawn shore being wider than the true one
JOIN = 2.4        # a gap up to this (480 m) left where two kept lines meet is closed, if a mapped way lies in it
RULES = {
    "roads": "Every OpenStreetMap way tagged highway=motorway (class 0) or trunk (class 1), the ways of infrastructure.json, "
             "joined end to end into lines. A line running within 90 m of one already kept and in its direction is the other "
             "carriageway of the same road and is left out, as are leftover pieces under 300 m. An end within 480 m of another "
             "line, with a mapped way between them, is joined to it.",
    "bridges": "Every bridge and tunnel way on those roads and rails, joined end to end, 300 m and longer, 200 m added at each end.",
    "rail": "The railway=rail ways of infrastructure.json (tier 0 usage=main, tier 1 the rest), by the same rules.",
    "trains": "Each rail route of motion_routes.json along the mapped main line: the shortest way over the rails between the "
              "tracks nearest its first and last hex.",
    "simplify": "Douglas-Peucker at 30 m, coordinates to 20 m.",
}


def dp(p, tol):
    keep, st = {0, len(p) - 1}, [(0, len(p) - 1)]
    while st:
        i, j = st.pop()
        (ax, ay), (bx, by) = p[i], p[j]
        dx, dy = bx - ax, by - ay
        L2, m, dm = dx * dx + dy * dy, -1, tol
        for k in range(i + 1, j):
            x, y = p[k]
            t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) if L2 else 0
            d = math.hypot(x - ax - t * dx, y - ay - t * dy)
            if d > dm:
                m, dm = k, d
        if m > 0:
            keep.add(m)
            st += [(i, m), (m, j)]
    return [p[k] for k in sorted(keep)]


def strokes(ways):
    """[(tag, pts)] → the ways of one tag joined at shared ends, each end with the way that goes on straightest."""
    ends = defaultdict(list)
    for i, (_, p) in enumerate(ways):
        ends[p[0]].append((i, 0))
        ends[p[-1]].append((i, 1))

    def out(i, e):  # the unit direction leaving way i's end e
        p = ways[i][1]
        (x0, y0), (x1, y1) = (p[0], p[1]) if e == 0 else (p[-1], p[-2])
        d = math.hypot(x0 - x1, y0 - y1) or 1
        return (x0 - x1) / d, (y0 - y1) / d

    link = {}
    for es in ends.values():
        pairs = []
        for a in range(len(es)):
            for b in range(a):
                (i, e), (j, f) = es[a], es[b]
                if i == j or ways[i][0] != ways[j][0]:
                    continue
                u, v = out(i, e), out(j, f)
                pairs.append((u[0] * v[0] + u[1] * v[1], es[a], es[b]))
        for c, a, b in sorted(pairs):
            if c < -0.6 and a not in link and b not in link:
                link[a], link[b] = b, a
    used, res = set(), []
    for i in range(len(ways)):
        if i in used:
            continue
        j, e, seen = i, 0, {i}  # back to the line's first way
        while (j, e) in link and link[(j, e)][0] not in seen:
            j, f = link[(j, e)]
            seen.add(j)
            e = 1 - f
        pts, w, e = [], j, 1 - e  # leave by end e
        while w not in used:
            used.add(w)
            p = ways[w][1] if e == 1 else ways[w][1][::-1]
            pts += p[1:] if pts else p
            if (w, e) not in link:
                break
            w, f = link[(w, e)]
            e = 1 - f
        res.append((ways[i][0], pts))
    return res


def length(p):
    return sum(math.dist(a, b) for a, b in zip(p, p[1:]))


def resample(p):
    out = []
    for a, b in zip(p, p[1:]):
        n = max(1, math.ceil(math.dist(a, b) / STEP))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    return out + [p[-1]]


def single(lines):
    """The lines, best first, without what runs beside one already kept (the other carriageway or track)."""
    grid, res = defaultdict(list), []

    def beside(x, y, dx, dy):
        cx, cy = int(x // NEAR), int(y // NEAR)
        return any(math.hypot(x - q[0], y - q[1]) < NEAR and abs(dx * q[2] + dy * q[3]) > 0.8
                   for i in (-1, 0, 1) for j in (-1, 0, 1) for q in grid.get((cx + i, cy + j), ()))

    for tag, pts in lines:
        p = resample(pts)
        run, wait, lag = [], [], int(3 / STEP)
        runs = []
        for k, (x, y) in enumerate(p):
            a, b = p[max(0, k - 1)], p[min(len(p) - 1, k + 1)]
            d = math.dist(a, b) or 1
            dx, dy = (b[0] - a[0]) / d, (b[1] - a[1]) / d
            if beside(x, y, dx, dy):
                if run:
                    runs.append(run + [(x, y)])
                    run = []
            else:
                if not run and k:
                    run = [p[k - 1]]
                run.append((x, y))
                wait.append((x, y, dx, dy))
            while len(wait) > lag:  # (its own track further back counts too: a line that turns and comes back beside itself)
                q = wait.pop(0)
                grid[(int(q[0] // NEAR), int(q[1] // NEAR))].append(q)
        if run:
            runs.append(run)
        for q in wait:
            grid[(int(q[0] // NEAR), int(q[1] // NEAR))].append(q)
        whole = length(pts)
        res += [(tag, r) for r in runs if length(r) >= min(MIN_RUN, whole * 0.99) and length(r) > 0.3]
    return res


class Near:
    """Segments in a grid: the nearest point of any but line `skip` to (x, y), within a cell (JOIN)."""

    def __init__(self, lines):
        self.g = defaultdict(set)
        for i, p in enumerate(lines):
            for a, b in zip(p, p[1:]):
                n = max(1, math.ceil(math.dist(a, b) / JOIN))
                for k in range(n + 1):
                    x, y = a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n
                    self.g[(int(x // JOIN), int(y // JOIN))].add((i, a, b))

    def at(self, x, y, skip=-1):
        cx, cy, best = int(x // JOIN), int(y // JOIN), (1e9, None)
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for k, a, b in self.g.get((cx + i, cy + j), ()):
                    if k == skip:
                        continue
                    dx, dy = b[0] - a[0], b[1] - a[1]
                    L2 = dx * dx + dy * dy
                    t = max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)) if L2 else 0
                    q = (a[0] + t * dx, a[1] + t * dy)
                    best = min(best, (math.dist(q, (x, y)), q))
        return best


def join(lines, ways):
    """The lines with each end that stops short of another line run on to it, where a mapped way fills the gap."""
    kept, raw = Near([p for _, p in lines]), Near([p for _, p in ways])
    out, n = [], 0
    for i, (tag, p) in enumerate(lines):
        p = list(p)
        for e in (0, -1):
            x, y = p[e]
            d, q = kept.at(x, y, i)
            if not 0.02 < d <= JOIN or any(raw.at(x + (q[0] - x) * t, y + (q[1] - y) * t)[0] > 0.3 for t in (0.25, 0.5, 0.75)):
                continue
            p.insert(0, q) if e == 0 else p.append(q)
            n += 1
        out.append((tag, p))
    print(f"    {n} ends joined to the line they stopped short of")
    return out


def spans(ways):
    out = []
    for _, p in strokes(ways):
        if length(p) < SPAN:
            continue
        for e, f in ((0, 1), (-1, -2)):
            d = math.dist(p[e], p[f]) or 1
            q = tuple(p[e][k] + (p[e][k] - p[f][k]) / d * REACH for k in (0, 1))
            p = [q, *p] if e == 0 else [*p, q]
        out.append((0, p))
    return single(sorted(out, key=lambda l: -length(l[1])))


def pack(p):
    out, x0, y0 = [], 0, 0
    for x, y in dp(p, TOL):
        x, y = round(x * Q), round(y * Q)
        if out and (x, y) == (x0, y0):
            continue
        out += [x - x0, y - y0]
        x0, y0 = x, y
    return out


def ways_of(W, elements, tag):
    out = []
    for w in elements:
        k = tag(w.get("tags", {}))
        if k is None or "geometry" not in w:
            continue
        run = []
        for g in [*w["geometry"], None]:
            q = W.proj(g["lon"], g["lat"]) if g else None
            c = W.grid.cell_at(*q) if q else -1
            if c >= 0 and W.owner[c] != -2:
                run.append(q)
                continue
            if len(run) > 1:
                out.append((k, run))
            run = []
    return out


def order(lines):
    return sorted(lines, key=lambda l: (l[0][0], -length(l[1])))


def train_ways(ways, routes):
    adj, at = defaultdict(list), {}
    for _, p in ways:
        for a, b in zip(p, p[1:]):
            d = math.dist(a, b)
            adj[a].append((b, d))
            adj[b].append((a, d))
    out = {}
    for r in routes:
        s, e = (min(adj, key=lambda n: math.dist(n, tuple(q))) for q in (r["pts"][0], r["pts"][-1]))
        best, prev, heap = {s: 0}, {}, [(0, s)]
        while heap:
            d, n = heapq.heappop(heap)
            if n == e:
                break
            if d > best[n]:
                continue
            for m, c in adj[n]:
                if d + c < best.get(m, 1e18):
                    best[m] = d + c
                    prev[m] = n
                    heapq.heappush(heap, (d + c, m))
        if e not in best:
            print(f"    ! no way over the rails for {r['id']}")
            continue
        p = [e]
        while p[-1] != s:
            p.append(prev[p[-1]])
        out[r["id"]] = pack(p[::-1])
        print(f"    {r['id']}: {best[e] / 5:.0f} km (hexes: {r['km']})")
    return out


def build():
    W = World()
    ways = json.loads((RAW / "osm_roads" / "roads.json").read_text())["elements"]
    cls = {"motorway": 0, "trunk": 1}
    tag = lambda t: (cls[t["highway"]], route_ref(t, ("CT", "QL")[cls[t["highway"]]]) or "") if t.get("highway") in cls else None
    # (joined by class; a line takes the number most of its length carries, but QL.1 stays apart: the north-south road)
    raw = ways_of(W, ways, tag)
    roads = join(single(order(strokes([((k[0], "QL.1" if k[1] == "QL.1" else ""), p) for k, p in raw]))), raw)
    rail_ways = ways_of(W, json.loads((RAW / "osm_rail" / "rail.json").read_text())["elements"],
                        lambda t: None if t.get("usage") in ("tourism", "military") else (0 if t.get("usage") == "main" else 1,))
    rail = join(single(order(strokes(rail_ways))), rail_ways)
    over = lambda t: 0 if any(t.get(k) not in (None, "no") for k in ("bridge", "tunnel")) else None
    bridges = spans(ways_of(W, ways, lambda t: over(t) if t.get("highway") in cls else None)) + spans(
        ways_of(W, json.loads((RAW / "osm_rail" / "rail.json").read_text())["elements"], over))
    trains = train_ways(rail_ways, load_web("motion_routes.json")["rail"])
    doc = {"version": 1, "vintage": "2026-11", "sources": ["osm_roads", "osm_rail"], "rules": RULES, "q": Q,
           "roads": [[k[0], 1 if k[1] else 0, *pack(p)] for k, p in roads],  # [class, 1 on QL.1, dx, dy, …]
           "rail": [[k[0], *pack(p)] for k, p in rail], "trains": trains,
           "bridges": [pack(p) for _, p in bridges]}
    print(f"    {len(doc['roads'])} road lines ({sum(length(p) for _, p in roads) / 5:.0f} km, "
          f"{sum(len(r) for r in doc['roads']) // 2} points), {len(rail)} rail lines, {len(bridges)} bridges and tunnels")
    write_web("road_lines.json", doc)
