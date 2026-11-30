"""Data for the motion streams (Phase 2 and 3 animations), all lazy-loaded:

* motion_routes.json: rail lines chained from the main-line links, illustrative sea lanes from the ports, air arcs.
* night_lights.json: a per-hex brightness derived from WorldPop population density (not satellite night lights).
"""
from __future__ import annotations

import heapq
import math
from collections import defaultdict, deque

from ..store import load_web, write_web
from .common import World

OPEN_SEA_HEXES = 5  # a water hex at least this many hexes (about 43 km) from any land is open sea
LAND_STEP = 4  # a sea lane's cost of crossing a land hex (an inland port reaches the coast the short way)
MIN_BRANCH_LINKS = 4  # rail spurs shorter than this (about 35 km) after their junction are left out
ARC_BEND = 0.15  # air arc: the Bézier control point sits this share of the route length to the left of a → b


def _pt(x, y):
    return [round(x, 1), round(y, 1)]


def rail_lines(W, infra, cities):
    """Ordered polylines through the tier-0 (main line) links: Hà Nội → the southern end first, then each other end."""
    g = defaultdict(set)
    for a, b, t in infra["rail"]:
        if t == 0:
            g[a].add(b)
            g[b].add(a)
    seat = lambda x, y: min(cities, key=lambda c: math.dist((c["x"], c["y"]), (x, y)))
    hn = next(c for c in cities if c["id"] == "HN")
    hub = min(g, key=lambda i: math.dist(W.center(i), (hn["x"], hn["y"])))
    prev = {hub: None}
    q = deque([hub])
    while q:
        i = q.popleft()
        for j in sorted(g[i]):
            if j not in prev:
                prev[j] = i
                q.append(j)

    def path(end):
        p = []
        while end is not None:
            p.append(end)
            end = prev[end]
        return p[::-1]

    ends = [i for i in g if len(g[i]) == 1 and i in prev]
    south = max(ends, key=lambda i: W.center(i)[1])
    rest = sorted((i for i in ends if i != south), key=lambda i: -len(path(i)))
    used, lines = set(), []
    for k, end in enumerate([south] + rest):
        p = path(end)
        start = max((n for n, c in enumerate(p) if c in used), default=0)
        p = p[start:]
        if k and len(p) - 1 < MIN_BRANCH_LINKS:
            continue
        used.update(p)
        pts = [_pt(*W.center(i)) for i in p]
        a, b = seat(*pts[0]), seat(*pts[-1])
        lines.append({"id": "north_south" if k == 0 else f"branch_{len(lines)}", "kind": "main" if k == 0 else "branch",
                      "from": a["name"], "to": b["name"], "from_city": a["id"], "to_city": b["id"],
                      "cells": p, "pts": pts, "km": round(len(p) * W.grid.radius * math.sqrt(3) * 0.2)})
    return lines


def sea_lanes(W, infra):
    """For each placed port: the cheapest hex path to the nearest open-sea hex (water hexes cost 1, land LAND_STEP)."""
    n = len(W.owner)
    water = lambda i: W.water[i] in (1, 2)
    dist = [0 if not water(i) else -1 for i in range(n)]  # hexes from the nearest land (any country)
    q = deque(i for i in range(n) if dist[i] == 0)
    while q:
        i = q.popleft()
        for j in W.grid.neighbours(i):
            if dist[j] < 0:
                dist[j] = dist[i] + 1
                q.append(j)
    lanes = []
    for p in infra["ports"]:
        best, prev, h = {p["cell"]: 0}, {p["cell"]: None}, [(0, p["cell"])]
        goal = None
        while h:
            c, i = heapq.heappop(h)
            if c > best[i]:
                continue
            if water(i) and dist[i] >= OPEN_SEA_HEXES:
                goal = i
                break
            for j in W.grid.neighbours(i):
                cj = c + (1 if water(j) else LAND_STEP)
                if cj < best.get(j, 1e18):
                    best[j], prev[j] = cj, i
                    heapq.heappush(h, (cj, j))
        if goal is None:
            continue
        cells = []
        while goal is not None:
            cells.append(goal)
            goal = prev[goal]
        cells = cells[::-1]
        pts = [_pt(p["x"], p["y"])] + [_pt(*W.center(i)) for i in cells[1:]]
        lanes.append({"port": p["id"], "name": p["name"], "seaport": p["seaport"], "class": p["class"],
                      "land_hexes": sum(1 for i in cells[1:] if not water(i)), "pts": pts})
    return lanes


def air_arcs(infra, trade, width, height):
    ap = {a["id"]: a for a in infra["airports"]}
    out = []
    for r in trade["routes"]:
        # the route's airport in each city; where a city has two of them (Kiên Giang), the busier one
        a, b = (max((ap[c] for c in r["airports"] if ap[c]["cbsa"] == city), key=lambda x: x["enplanements"] or 0)
                for city in (r["a"], r["b"]))
        (ax, ay), (bx, by) = (a["x"], a["y"]), (b["x"], b["y"])
        dx, dy = bx - ax, by - ay
        cx = min(max((ax + bx) / 2 + dy * ARC_BEND, 0), width)  # left of a → b (y is down)
        cy = min(max((ay + by) / 2 - dx * ARC_BEND, 0), height)
        out.append({"a": r["a"], "b": r["b"], "airport_a": a["id"], "airport_b": b["id"], "rank": r["rank"], "airlines": r["airlines"],
                    "dist_km": r["dist_km"], "p0": _pt(ax, ay), "c": _pt(cx, cy), "p1": _pt(bx, by)})
    # international arcs drawn on the air-routes layer: from the Vietnamese airport to the foreign one in the frame
    intl = trade.get("international") or {}
    for r in intl.get("routes", []):
        if not r["drawn"]:
            continue
        a, f = ap[r["vn"]], intl["foreign"][r["foreign"]]
        (ax, ay), (bx, by) = (a["x"], a["y"]), (f["x"], f["y"])
        dx, dy = bx - ax, by - ay
        cx = min(max((ax + bx) / 2 + dy * ARC_BEND, 0), width)
        cy = min(max((ay + by) / 2 - dx * ARC_BEND, 0), height)
        out.append({"a": r["city"], "b": r["foreign"], "airport_a": r["vn"], "airport_b": r["foreign"],
                    "rank": len(trade["routes"]) + r["rank"], "airlines": r["airlines"], "dist_km": r["dist_km"],
                    "international": True, "p0": _pt(ax, ay), "c": _pt(cx, cy), "p1": _pt(bx, by)})
    return out


def night_lights(W, lenses, cities):
    dens = next(l for l in lenses["lenses"] if l["id"] == "density")
    lo = dens["domain"][0]
    hi = max(v for v in dens["values"] if v is not None)
    span = math.log(hi / lo)
    vals = [None if v is None else round(min(max(math.log(max(v, lo) / lo) / span, 0), 1), 2) for v in dens["values"]]
    seats = [{"id": c["id"], "name": c["name"], "x": c["x"], "y": c["y"], "population": c["population"],
              "capital": c["capital"]} for c in cities]
    return {"version": 1, "sources": ["worldpop", "nso_yearbook"],
            "rules": {"brightness": f"Not satellite night lights: derived from population. Each land hex's brightness is "
                                    f"the WorldPop 2025 population density lens on a log scale, from {lo:g} people / km² "
                                    f"(the lens's 2nd percentile; 0 below it) to {hi:g} (the densest hex; 1). Water and "
                                    f"foreign land are null.",
                      "seats": "The 63 former provincial seats (cities.json) with their former province's population."},
            "domain": [lo, hi], "values": vals, "seats": seats}


def build():
    W = World()
    world = load_web("world.json")
    width, height = world["width"], world["height"]
    infra, trade, cities = load_web("infrastructure.json"), load_web("trade.json"), load_web("cities.json")

    lines, lanes, arcs = rail_lines(W, infra, cities), sea_lanes(W, infra), air_arcs(infra, trade, width, height)
    write_web("motion_routes.json", {
        "version": 1, "sources": ["osm_rail", "osm_ports", "qd804", "etopo", "wikipedia_air_routes", "ourairports"],
        "rules": {
            "rail": "Ordered polylines through the main-line (tier 0) rail links of infrastructure.json (OpenStreetMap, "
                    "2026), as hex centres. The North–South line runs from the main-line hex nearest Hà Nội to the "
                    "southern end; each other end of the main-line network gives a branch from where it leaves the "
                    "lines already drawn, longest first; branches shorter than "
                    f"{MIN_BRANCH_LINKS} hex links are left out. from/to name the nearest former provincial seat. "
                    "Stations are not included: the downloaded OpenStreetMap data has no station nodes. Train "
                    "frequency in an animation is illustrative, not a timetable.",
            "sea": "Illustrative, not real shipping lanes: from each placed port of infrastructure.json, the shortest "
                   f"hex path to the nearest open-sea hex (water at least {OPEN_SEA_HEXES} hexes, about "
                   f"{OPEN_SEA_HEXES * 8.66:.0f} km, from any land), crossing land only where the port sits inland "
                   f"(a land hex costs {LAND_STEP} sea hexes; land_hexes counts them). Ship movement is illustrative.",
            "air": f"The {len(trade['routes'])} domestic air routes of trade.json (flown by at least 3 airlines as "
                   "listed in the Wikipedia airport articles' airlines-and-destinations tables, "
                   f"{trade['vintage'].split(', ', 1)[1]}; not a timetable), drawn as quadratic Bézier arcs p0 → c → p1 between the airports of the two cities (where a city "
                   "has two of the route's airports, the one with more passengers), the control point "
                   f"{ARC_BEND:.0%} of the route length to the left; then the {sum(r['drawn'] for r in (trade.get('international') or {}).get('routes', []))} "
                   "international routes drawn on the layer (international: true; b is the foreign airport's IATA code), "
                   "from the Vietnamese airport to the foreign one. Plane frequency is illustrative.",
        },
        "rail": lines, "sea": lanes, "air": arcs})

    write_web("night_lights.json", night_lights(W, load_web("lenses.json"), cities))
    print(f"    {len(lines)} rail lines, {len(lanes)} sea lanes, {len(arcs)} air arcs")
