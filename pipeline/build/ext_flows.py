"""flows.json: the geometry of the flows stream (web/js/ext/flows), lazy-loaded.

* fishing: OpenStreetMap fishing harbours and, for each, illustrative paths out to inshore fishing grounds.
* coastal: an illustrative coastal shipping lane linking the main areas of the special and class I seaports.
* barges: the lowland stretches of the base map's big rivers inside Vietnam (barge lanes, illustrative).
* metro: the urban rail lines of poi.json, their ways joined into continuous polylines.
* ports: the seaport areas of infrastructure.json with the direction of their sea lane (where the cranes face).
Road traffic needs no file: the browser chains infrastructure.json's road links and weights them by night_lights.json.
"""
from __future__ import annotations

import heapq
import json
import math
import re
from collections import deque

from ..fetch import RAW
from ..store import load_web, write_web
from .common import World

FISH_MERGE_KM = 3  # harbours closer than this are one harbour (OSM maps some as both a node and an area)
FISH_PATHS = 4  # paths out to sea per harbour
FISH_SEA = (3, 8)  # fishing grounds: water hexes this many hexes (about 26–70 km) from the nearest land
FISH_APART = 3  # hexes between two grounds of one harbour
LAND_STEP = 4  # a path's cost of crossing a land hex (a harbour up a river reaches the sea the short way)
COAST_MIN = 2  # the coastal lane keeps at least this many hexes from land where it can (each hex closer costs extra)
BARGE_MAX_ELEV = 20  # m: barge stretches run over hexes at most this high (the deltas and lower valleys)
BARGE_RANK = 6  # rivers of the base map with rank ≤ this (1 = biggest)
BARGE_MIN_PTS = 8  # shorter runs are left out
NAME = re.compile(r"^(cảng cá|bến cá|khu neo đậu)(\s|$)")


def _pt(x, y):
    return [round(x, 1), round(y, 1)]


def sea_dist(W):
    """Hexes from each water hex to the nearest land hex (any country); 0 on land."""
    n = len(W.owner)
    water = lambda i: W.water[i] in (1, 2)
    dist = [0 if not water(i) else -1 for i in range(n)]
    q = deque(i for i in range(n) if dist[i] == 0)
    while q:
        i = q.popleft()
        for j in W.grid.neighbours(i):
            if dist[j] < 0:
                dist[j] = dist[i] + 1
                q.append(j)
    return dist


def dijkstra(W, start, cost, done, limit=400):
    """Cheapest hex paths from start; stops when done(i) has returned True `limit` times or the queue empties.
    Returns (best, prev, goals in order of cost)."""
    best, prev, h, goals = {start: 0}, {start: None}, [(0, start)], []
    while h and len(goals) < limit:
        c, i = heapq.heappop(h)
        if c > best[i]:
            continue
        if done(i):
            goals.append(i)
        for j in W.grid.neighbours(i):
            cj = c + cost(j)
            if cj < best.get(j, 1e18):
                best[j], prev[j] = cj, i
                heapq.heappush(h, (cj, j))
    return best, prev, goals


def path_to(prev, goal):
    cells = []
    while goal is not None:
        cells.append(goal)
        goal = prev[goal]
    return cells[::-1]


def fishing(W, dist):
    els = json.loads((RAW / "osm_fishing" / "fishing.json").read_text())["elements"]
    water = lambda i: W.water[i] in (1, 2)
    picked = []
    for e in els:
        t = e.get("tags", {})
        name = (t.get("name:vi") or t.get("name") or "").strip()
        tagged = "fishing" in (t.get("harbour"), t.get("port"), t.get("harbour:category"), t.get("seamark:harbour:category"))
        if not tagged and not NAME.match(name.lower()):
            continue
        c = e.get("center") or e
        if "lat" not in c:
            continue
        x, y = W.proj(c["lon"], c["lat"])
        if any(math.dist((x, y), (p["x"], p["y"])) < FISH_MERGE_KM * 5 for p in picked):
            continue
        picked.append({"name": name or None, "osm": f"{e['type']}/{e['id']}", "x": round(x, 1), "y": round(y, 1)})
    out = []
    for p in picked:
        cell = W.grid.cell_at(p["x"], p["y"])
        if cell < 0:
            continue
        lo, hi = FISH_SEA
        best, prev, goals = dijkstra(W, cell, lambda j: 1 if water(j) else LAND_STEP,
                                     lambda i: water(i) and lo <= dist[i] <= hi, limit=200)
        chosen = []
        for g in goals:
            gx, gy = W.center(g)
            if all(math.dist((gx, gy), W.center(o)) >= FISH_APART * 2 * W.grid.radius for o in chosen):
                chosen.append(g)
            if len(chosen) == FISH_PATHS:
                break
        if not chosen:
            continue
        paths = [[_pt(p["x"], p["y"])] + [_pt(*W.center(i)) for i in path_to(prev, g)[1:]] for g in chosen]
        out.append({**p, "paths": paths})
    return out


def coastal(W, dist, infra, lanes):
    """One lane through the open-sea ends of the main areas' sea lanes, north to south along the coast."""
    end = {l["port"]: l["pts"][-1] for l in lanes}
    stops = [p for p in infra["ports"] if p["class"] in ("special", "I") and p.get("main") and p["id"] in end]
    # along the coast: from the north-easternmost stop, each next stop the nearest one not yet visited
    order = []
    left = sorted(stops, key=lambda p: end[p["id"]][1] - end[p["id"]][0])
    while left:
        cur = left.pop(0) if not order else min(left, key=lambda p: math.dist(end[p["id"]], end[order[-1]["id"]]))
        if order:
            left.remove(cur)
        order.append(cur)
    water = lambda i: W.water[i] in (1, 2)
    cost = lambda j: (1 + 3 * max(0, COAST_MIN - dist[j])) if water(j) else 1e6
    pts, names = [], []
    for a, b in zip(order, order[1:]):
        ca, cb = W.grid.cell_at(*end[a["id"]]), W.grid.cell_at(*end[b["id"]])
        _, prev, goals = dijkstra(W, ca, cost, lambda i: i == cb, limit=1)
        if not goals:
            continue
        seg = [_pt(*W.center(i)) for i in path_to(prev, cb)]
        pts += seg if not pts else seg[1:]
    for p in order:
        names.append(p["seaport"])
    return {"stops": list(dict.fromkeys(names)), "pts": pts}


def barges(W, world):
    elev, out = world["elev"], []
    for r in world["rivers"]:
        if r["rank"] > BARGE_RANK or not r["name"]:
            continue
        f, run = r["pts"], []
        for k in range(0, len(f), 2):
            c = W.grid.cell_at(f[k], f[k + 1])
            ok = c >= 0 and W.owner[c] >= 0 and elev[c] <= BARGE_MAX_ELEV
            if ok:
                run += [round(f[k], 1), round(f[k + 1], 1)]
            if not ok or k + 2 >= len(f):
                if len(run) >= 2 * BARGE_MIN_PTS:
                    out.append({"name": r["name"], "pts": run})
                run = []
    return out


def join_paths(paths):
    """Greedily join flat polylines end to end (either direction) into as few lines as possible."""
    segs = [list(zip(p[::2], p[1::2])) for p in paths if len(p) >= 4]
    lines = []
    while segs:
        line = segs.pop(0)
        grown = True
        while grown and segs:
            grown = False
            best = None
            for k, s in enumerate(segs):
                for flip_s in (False, True):
                    ss = s[::-1] if flip_s else s
                    for at_end in (True, False):
                        d = math.dist(line[-1], ss[0]) if at_end else math.dist(ss[-1], line[0])
                        if best is None or d < best[0]:
                            best = (d, k, ss, at_end)
            if best and best[0] <= 2.5:  # 0.5 km: the ways meet
                _, k, ss, at_end = best
                segs.pop(k)
                line = line + ss[1:] if at_end else ss[:-1] + line
                grown = True
        lines.append([v for p in line for v in p])
    return lines


def metro(poi):
    out = []
    for m in poi.get("metro", []):
        lines = join_paths(m["paths"])
        out.append({"name": m["name"], "ref": m["ref"], "colour": m["colour"], "km": m["km"], "state": m["state"],
                    "paths": lines})
    return out


def ports(infra, lanes):
    lane = {l["port"]: l["pts"] for l in lanes}
    out = []
    for p in infra["ports"]:
        pts = lane.get(p["id"])
        dx, dy = 0.0, 1.0
        if pts and len(pts) > 1:
            q = pts[min(3, len(pts) - 1)]
            L = math.dist(pts[0], q) or 1
            dx, dy = (q[0] - pts[0][0]) / L, (q[1] - pts[0][1]) / L
        out.append({"id": p["id"], "name": p["name"], "seaport": p["seaport"], "class": p["class"],
                    "x": p["x"], "y": p["y"], "dir": [round(dx, 3), round(dy, 3)]})
    return out


def build():
    W = World()
    world, infra, motion, poi = load_web("world.json"), load_web("infrastructure.json"), load_web("motion_routes.json"), load_web("poi.json")
    dist = sea_dist(W)
    fish, lane, river, rail, port = fishing(W, dist), coastal(W, dist, infra, motion["sea"]), barges(W, world), metro(poi), ports(infra, motion["sea"])
    write_web("flows.json", {
        "version": 1, "sources": ["osm_fishing", "osm_roads", "osm_ports", "qd804", "osm_poi", "natural_earth", "osm_rivers", "etopo", "worldpop"],
        "rules": {
            "fishing": "Every OpenStreetMap feature in Vietnam mapped as a fishing harbour (harbour=fishing, port=fishing, "
                       "harbour:category or seamark:harbour:category=fishing) or named as one (Cảng cá, Bến cá, Khu neo "
                       f"đậu …), features within {FISH_MERGE_KM} km of one already kept merged into it. Coverage follows "
                       "the mappers: many harbours are not mapped. From each, up to "
                       f"{FISH_PATHS} hex paths to the nearest fishing grounds, water hexes {FISH_SEA[0]}–{FISH_SEA[1]} "
                       f"hexes (about {FISH_SEA[0] * 8.66:.0f}–{FISH_SEA[1] * 8.66:.0f} km) from any land, at least "
                       f"{FISH_APART} hexes apart (a land hex costs {LAND_STEP} water hexes). Illustrative: the data has no "
                       "fleet sizes or fishing grounds; boats leave as the sun sets at the harbour and come back at dawn.",
            "coastal": "Illustrative, not real shipping lanes or AIS tracks: one lane through the open-sea ends of the "
                       "sea lanes (motion_routes.json) of the main areas of the special and class I seaports, from the "
                       "north-easternmost along the coast (each next stop the nearest one not yet visited), each stretch the shortest water "
                       f"path that keeps {COAST_MIN} hexes from land where it can.",
            "barges": f"The rivers of the base map (world.json, rank ≤ {BARGE_RANK}) where they cross Vietnamese hexes no "
                      f"higher than {BARGE_MAX_ELEV} m (ETOPO mean elevation), in runs of at least {BARGE_MIN_PTS} points. "
                      "Illustrative barge lanes: river traffic is not in the data.",
            "metro": "The urban rail lines of poi.json (OpenStreetMap), their ways joined end to end where they meet "
                     "(within 0.5 km). Train frequency is illustrative, not a timetable.",
            "ports": "The seaport areas of infrastructure.json; dir is the unit direction of the first stretch of the "
                     "area's sea lane (where its cranes face). The number of cranes drawn follows the seaport's class "
                     "and is illustrative.",
            "roads": "Not in this file: the browser chains the expressway and national-road links of infrastructure.json "
                     "and spaces their moving lights by the population density along each chain (night_lights.json, "
                     "from WorldPop) and by an illustrative daily rhythm (busier at 7:00 and 17:30).",
        },
        "fishing": fish, "coastal": lane, "barges": river, "metro": rail, "ports": port})
    print(f"    {len(fish)} fishing harbours ({sum(len(f['paths']) for f in fish)} paths), coastal lane through "
          f"{len(lane['stops'])} seaports ({len(lane['pts'])} pts), {len(river)} barge stretches, {len(rail)} metro lines "
          f"({sum(len(m['paths']) for m in rail)} paths), {len(port)} port areas")


def check(web_dir):
    p = web_dir / "flows.json"
    if not p.exists():
        return [("NOTE", "flows.json missing")]
    d = json.loads(p.read_text())
    out = []
    for k in ("fishing", "coastal", "barges", "metro", "ports", "rules"):
        if k not in d:
            out.append(("FAIL", f"flows.json has no {k}"))
    if out:
        return out
    bad = [f["name"] for f in d["fishing"] if not f["paths"] or any(len(p) < 2 for p in f["paths"])]
    out.append(("FAIL" if bad else "PASS", f"{len(d['fishing'])} fishing harbours" + (f"; without a path: {bad[:5]}" if bad else "")))
    out.append(("PASS" if len(d["coastal"]["pts"]) > 10 else "WARN", f"coastal lane: {len(d['coastal']['pts'])} pts"))
    out.append(("PASS", f"{len(d['barges'])} barge stretches, {len(d['metro'])} metro lines, {len(d['ports'])} port areas"))
    return out
