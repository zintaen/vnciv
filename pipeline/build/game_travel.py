"""Travel network of the role-play mode (web/data/game/travel.json): rail, air, coach-road and ferry legs between the
65 game cities (pipeline/build/game_city.city_list) plus the island ports the OpenStreetMap ferries reach.

    uv run --group h3 python -m pipeline.build.game_travel
"""
from __future__ import annotations

import datetime as dt
import gzip
import heapq
import json
import math
import re
import time
from collections import Counter, defaultdict

from ..fetch import RAW, ROOT
from ..geo import R_EARTH_KM

PBF = RAW / "big" / "h3_osm_vietnam" / "vietnam-261127.osm.pbf"
OSM_DATE = "2026-11-27"
OUT = ROOT / "web" / "data" / "game" / "travel.json"
MAX_GZ = 400_000

ROADS = ("motorway", "trunk", "primary", "motorway_link", "trunk_link", "primary_link")
RAIL_SKIP_USAGE = {"industrial", "military"}
STATION_SKIP = {"subway", "light_rail", "monorail", "tram"}
STATION_KM = 15      # a city is served by rail if a main-network station lies within this distance of its node
AIRPORT_KM = 60      # an airport maps to the nearest node of its province within this distance, else the nearest node
SNAP_KM = 5          # a node snaps to the nearest road-graph vertex within this distance
FERRY_MAINLAND_KM = 40
ISLAND_KM = 1        # a ferry end is on an island if an island/islet outline vertex (or node) lies within this distance
ROAD_NEIGHBOURS = 4
SIMPLIFY = 0.5       # map units (0.1 km)
FERRY_MIN_KM = 5     # shorter ferries are river crossings (cù lao) and island-hopping in a bay
STATION_ZONE_KM = 1  # a rail path "passes" a served station when it comes this close to that station's track vertex
STATION_SNAP_KM = 0.5
LINE_ACTIVE = 0.9    # a named line is listed when this share of its member ways are active railway=rail
ROAD_ISLAND_KM = 1   # an island pier this close to the mainland road network is reached by road: no ferry leg


def hav(lon1, lat1, lon2, lat2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * R_EARTH_KM * math.asin(min(1.0, math.sqrt(a)))


def read():
    """One tagged pass, then the island relations' member ways, then the needed node locations (no location index:
    about half a minute instead of minutes)."""
    import osmium
    from osmium.filter import IdFilter, TagFilter
    from .game_city import CITIES
    tags = ([("railway", v) for v in ("rail", "station")] + [("public_transport", "station")]
            + [("highway", h) for h in ROADS] + [("route", r) for r in ("ferry", "train", "railway")]
            + [("place", p) for p in ("island", "islet")])
    ways, rels, nodes = {}, {}, {}   # id → (tags, refs | members | (lon, lat))
    for o in osmium.FileProcessor(str(PBF)).with_filter(TagFilter(*tags)):
        t = dict(o.tags)
        if o.is_node():
            nodes[o.id] = (t, (o.location.lon, o.location.lat))
        elif o.is_way():
            ways[o.id] = (t, [n.ref for n in o.nodes])
        else:
            rels[o.id] = (t, [(m.type, m.ref, m.role) for m in o.members])
    want = {c["centre_way"] for c in CITIES}
    want |= {r for t, ms in rels.values() if t.get("place") in ("island", "islet") or t.get("route") == "ferry"
             for k, r, _ in ms if k == "w"}
    want -= set(ways)
    for o in osmium.FileProcessor(str(PBF), osmium.osm.WAY).with_filter(IdFilter(list(want))):
        ways[o.id] = (dict(o.tags), [n.ref for n in o.nodes])
    need = {r for _, refs in ways.values() for r in refs}
    loc = {}
    for o in osmium.FileProcessor(str(PBF), osmium.osm.NODE).with_filter(IdFilter(list(need))):
        loc[o.id] = (o.location.lon, o.location.lat)
    return ways, rels, nodes, loc


# --- pure helpers (tests/test_game_travel.py) --------------------------------------------------------------------------
def line_km(ll):
    return sum(hav(*ll[i], *ll[i + 1]) for i in range(len(ll) - 1))


def dijkstra(adj, src, targets=None):
    """adj {u: [(v, w, tag)]} → (dist, parent {v: (u, tag)}); stops once every target is settled."""
    dist, par, done = {src: 0.0}, {}, set()
    left = set(targets) if targets else None
    q = [(0.0, src)]
    while q:
        d, u = heapq.heappop(q)
        if u in done:
            continue
        done.add(u)
        if left is not None:
            left.discard(u)
            if not left:
                break
        for v, w, tag in adj.get(u, ()):
            nd = d + w
            if nd < dist.get(v, math.inf):
                dist[v], par[v] = nd, (u, tag)
                heapq.heappush(q, (nd, v))
    return dist, par


def walk(par, src, dst):
    """→ [(u, v, tag)] edges from src to dst along the parent tree."""
    out = []
    while dst != src:
        u, tag = par[dst]
        out.append((u, dst, tag))
        dst = u
    return out[::-1]


def mst(pts):
    """Prim over straight-line (haversine) distances → [(i, j)]."""
    n = len(pts)
    best = {j: (hav(*pts[0], *pts[j]), 0) for j in range(1, n)}
    out = []
    while best:
        j = min(best, key=lambda k: best[k][0])
        out.append((best.pop(j)[1], j))
        for k in best:
            d = hav(*pts[j], *pts[k])
            if d < best[k][0]:
                best[k] = (d, j)
    return out


def flat_path(ll):
    """lon/lat list → [x0, y0, x1, y1, …] in map units, simplified to SIMPLIFY and rounded to 0.1."""
    import numpy as np
    from .game_city import rdp
    from .h3grid import to_map
    a = np.array(ll, dtype=float)
    x, y = to_map(a[:, 0], a[:, 1])
    out = []
    for px, py in rdp(list(zip(x.tolist(), y.tolist())), SIMPLIFY):
        p = (round(px, 1), round(py, 1))
        if not out or out[-1] != p:
            out.append(p)
    if len(out) == 1:
        out.append(out[0])
    return [v for p in out for v in p]


def components(adj):
    comp, k = {}, 0
    for s in adj:
        if s in comp:
            continue
        comp[s], stack = k, [s]
        while stack:
            u = stack.pop()
            for v, _, _ in adj[u]:
                if v not in comp:
                    comp[v] = k
                    stack.append(v)
        k += 1
    return comp


def top_refs(edges_len, n=3):
    """Counter {label: km} → the n most used labels."""
    return [k for k, _ in Counter(edges_len).most_common(n) if k]


def same_name(a, b):
    from ..admin import fold
    f = lambda s: re.sub(r"^(tp\. |thanh pho |ga )", "", fold(s).strip())
    return f(a) == f(b)


def loose(name):
    from ..admin import fold
    return re.sub(r"[^a-z0-9]", "", fold(name or ""))


def slug(name):
    from ..admin import fold
    return re.sub(r"[^a-z0-9]+", "-", fold(name)).strip("-")


# --- nodes --------------------------------------------------------------------------------------------------------------
def nodes_of(ways, loc):
    from .game_city import city_list
    out = []
    for c in city_list():
        if c.get("lon") is None:
            ll = [loc[r] for r in ways[c["centre_way"]][1] if r in loc]
            if len(ll) > 1 and ll[0] == ll[-1]:
                ll = ll[:-1]
            c["lon"], c["lat"] = sum(p[0] for p in ll) / len(ll), sum(p[1] for p in ll) / len(ll)
        out.append(dict(id=c["id"], name=c["name"], kind=c["kind"], state_abbr=c["state_abbr"],
                        lon=round(c["lon"], 6), lat=round(c["lat"], 6)))
    return out


def nearest_vertex(pts, lon, lat):
    """pts: numpy (n, 2) lon/lat → (index, km) by an equirectangular distance (fine at these ranges)."""
    import numpy as np
    k = math.cos(math.radians(lat))
    d2 = ((pts[:, 0] - lon) * k) ** 2 + (pts[:, 1] - lat) ** 2
    i = int(np.argmin(d2))
    return i, hav(lon, lat, pts[i, 0], pts[i, 1])


# --- rail ---------------------------------------------------------------------------------------------------------------
def rail(ways, rels, nodes, loc, cities):
    import numpy as np
    keep = {i: (t, refs) for i, (t, refs) in ways.items() if t.get("railway") == "rail" and "service" not in t
            and t.get("usage") not in RAIL_SKIP_USAGE}
    adj = defaultdict(list)
    for wid, (t, refs) in keep.items():
        for u, v in zip(refs, refs[1:]):
            if u in loc and v in loc:
                w = hav(*loc[u], *loc[v])
                adj[u].append((v, w, wid))
                adj[v].append((u, w, wid))
    comp = components(adj)
    main = Counter(comp.values()).most_common(1)[0][0]
    verts = [u for u in adj if comp[u] == main]
    vpts = np.array([loc[u] for u in verts])
    main_km = sum(w for u in verts for _, w, _ in adj[u]) / 2
    stations = []
    for nid, (t, p) in nodes.items():
        if not (t.get("railway") == "station" or (t.get("public_transport") == "station" and t.get("train") == "yes")):
            continue
        if t.get("station") in STATION_SKIP or t.get("station") == "funicular" or not t.get("name"):
            continue
        i, d = nearest_vertex(vpts, *p)
        if d <= STATION_SNAP_KM:
            stations.append(dict(osm=nid, name=t["name"], lon=p[0], lat=p[1], v=verts[i]))
    served = {}
    for c in cities:
        if c["kind"] == "island":
            continue
        near = sorted((hav(c["lon"], c["lat"], s["lon"], s["lat"]), k) for k, s in enumerate(stations))
        near = [(d, k) for d, k in near if d <= STATION_KM]
        named = [(d, k) for d, k in near if same_name(stations[k]["name"], c["name"])]
        if near:
            d, k = (named or near)[0]
            served[c["id"]] = dict(stations[k], km_from_node=round(d, 1), by="name" if named else "nearest")
    # each served station's zone: track vertices within STATION_ZONE_KM of its vertex
    zone = {}
    for cid, s in served.items():
        lon, lat = loc[s["v"]]
        k = math.cos(math.radians(lat))
        d2 = ((vpts[:, 0] - lon) * k) ** 2 + (vpts[:, 1] - lat) ** 2
        for j in np.nonzero(d2 < (STATION_ZONE_KM / 111.2) ** 2)[0]:
            zone.setdefault(verts[j], set()).add(cid)
    legs = {}
    for a, sa in served.items():
        dist, par = dijkstra(adj, sa["v"])
        for b, sb in served.items():
            if b == a or sb["v"] not in dist or tuple(sorted((a, b))) in legs:
                continue
            e = walk(par, sa["v"], sb["v"])
            if any(zone.get(u, set()) - {a, b} for u, _, _ in e[1:]):
                continue
            ll = [loc[sa["v"]]] + [loc[v] for _, v, _ in e]
            names = Counter()
            for u, v, wid in e:
                names[keep[wid][0].get("name") or ""] += hav(*loc[u], *loc[v])
            legs[tuple(sorted((a, b)))] = dict(a=a, b=b, km=dist[sb["v"]], ll=ll, via=top_refs(names, 2))
    return served, legs, keep, main_km, len(stations)


def rail_lines(ways, rels, loc):
    from ..admin import fold
    wd = json.load(open(RAW / "game_wd_rail_lines" / "rail_lines.json"))["results"]["bindings"]
    norm = lambda s: re.sub(r"\s*[-–—]\s*", "-", fold(s)).strip()
    by_osm, by_name = {}, {}
    for b in wd:
        if "len" not in b:
            continue
        row = dict(qid=b["s"]["value"].rsplit("/", 1)[1], name=b["sLabel"]["value"],
                   km=float(b["len"]["value"]), unit=b.get("unitLabel", {}).get("value"))
        if row["unit"] not in ("kilômét", "kilometre"):
            continue
        if "osm" in b:
            by_osm[int(b["osm"]["value"])] = row
        by_name.setdefault(norm(row["name"]), row)
    out = []
    for rid, (t, ms) in sorted(rels.items()):
        name = t.get("name") or ""
        if t.get("route") not in ("railway", "train") or not fold(name).startswith("duong sat"):
            continue
        wids = {r for k, r, _ in ms if k == "w"}
        have = [w for w in wids if w in ways and ways[w][0].get("railway") == "rail"]
        km = 0.0
        for w in have:
            km += line_km([loc[r] for r in ways[w][1] if r in loc])
        if len(have) < LINE_ACTIVE * len(wids):
            continue
        w = by_osm.get(rid) or by_name.get(norm(name))
        out.append(dict(name=name, ref=t.get("ref"), osm=rid, route=t["route"], osm_km=round(km),
                        member_ways=len(wids), rail_ways_measured=len(have),
                        official_km=w["km"] if w else None, wikidata=w["qid"] if w else None))
    return out


# --- air ----------------------------------------------------------------------------------------------------------------
def train_legs(legs, nodes, runs):
    """Direct train legs: one per origin–destination of the North–South line's services in Vietnam Railways' timetable
    (ext_transit.dsvn_runs, regular days only) whose ends are two cities without a rail leg between them. A timetable
    station is the city whose rail station or own name it bears. The path follows the osm_track legs, shortest between
    consecutive cities the train calls at; km is the timetable's."""
    from .ext_transit import fold
    city = {}
    for n in nodes:
        for nm in (n.get("rail_station", {}).get("name"), n["name"]):
            if nm:
                city.setdefault(fold(nm), n["id"])
    track = [L for L in legs if L["basis"] == "osm_track"]
    have = {frozenset((L["a"], L["b"])) for L in track}
    adj = defaultdict(list)
    for L in track:
        adj[L["a"]].append((L["b"], L["km"], L))
        adj[L["b"]].append((L["a"], L["km"], L))
    od = defaultdict(lambda: dict(trains=set(), km=None, calls=None))
    for r in runs:
        if r["day"] != "2026-12-15":
            continue
        a, b = (city.get(fold(r["stops"][i][0])) for i in (0, -1))
        if a and b and a != b and frozenset((a, b)) not in have:
            k = tuple(sorted((a, b)))
            od[k]["trains"].add(r["id"])
            assert od[k]["km"] in (None, r["stops"][-1][1]), (k, r["id"])
            od[k]["km"] = r["stops"][-1][1]
            calls = [c for c in (city.get(fold(s[0])) for s in r["stops"]) if c]
            calls = [c for i, c in enumerate(calls) if not i or c != calls[i - 1]]
            od[k]["calls"] = od[k]["calls"] or (calls if calls[0] == k[0] else calls[::-1])
    out = []
    for (a, b), v in sorted(od.items()):
        steps, km = [], 0
        for u, w in zip(v["calls"], v["calls"][1:]):
            dist, par = dijkstra(adj, u, {w})
            steps += walk(par, u, w)
            km += dist[w]
        pts, u = [], a
        for _, v2, L in steps:
            p = [L["path"][i:i + 2] for i in range(0, len(L["path"]), 2)]
            pts += (p if L["a"] == u else p[::-1])[1 if pts else 0:]
            u = v2
        assert abs(km - v["km"]) <= 0.08 * v["km"], (a, b, km, v["km"])
        first, last = steps[0][2], steps[-1][2]
        out.append(dict(id=f"train-{a}-{b}", mode="rail", a=a, b=b, km=v["km"], estimated=False, basis="dsvn_timetable",
                        via=sorted(v["trains"], key=lambda t: (re.sub(r"\d", "", t), int(re.sub(r"\D", "", t)))),
                        ends=dict(a=first["ends"]["a" if first["a"] == a else "b"], b=last["ends"]["b" if last["b"] == b else "a"]),
                        path=[c for q in pts for c in q], sources=["transit_dsvn", "h3_osm_vietnam"],
                        legs=[L["id"] for _, _, L in steps]))
    return out


def air(cities, ports):
    from ..geo import MapProjection
    from .world import FRAME, MARGIN
    proj = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)
    routes = json.load(open(ROOT / "web/data/air_routes.json"))
    names = {k: v["name"] for k, v in routes["airlines"].items()}
    aps = {}
    for a in json.load(open(ROOT / "web/data/infrastructure.json"))["airports"]:
        lon, lat = proj.inverse(a["x"], a["y"])
        same = [c for c in cities if c["state_abbr"] == a["state"]]
        best = min(same, key=lambda c: hav(lon, lat, c["lon"], c["lat"]), default=None)
        how = "province"
        if best is None or hav(lon, lat, best["lon"], best["lat"]) > AIRPORT_KM:
            best, how = min(cities, key=lambda c: hav(lon, lat, c["lon"], c["lat"])), "nearest"
            port = min(ports, key=lambda c: hav(lon, lat, c["lon"], c["lat"]), default=None)
            if hav(lon, lat, best["lon"], best["lat"]) > AIRPORT_KM and port and \
                    hav(lon, lat, port["lon"], port["lat"]) < hav(lon, lat, best["lon"], best["lat"]):
                best, how = port, "island_port"
        aps[a["id"]] = dict(iata=a["id"], name=a.get("name_vi") or a["name"], lon=round(lon, 5), lat=round(lat, 5),
                            node=best["id"], how=how, km_to_node=round(hav(lon, lat, best["lon"], best["lat"]), 1))
    legs = []
    for r in routes["domestic"]:
        A, B = aps.get(r["a"]), aps.get(r["b"])
        if not A or not B or A["node"] == B["node"]:
            continue
        legs.append(dict(a=A, b=B, km=hav(A["lon"], A["lat"], B["lon"], B["lat"]),
                         via=sorted({names.get(x["id"], x["id"]) for x in r["airlines"]})))
    return aps, legs


# --- road ---------------------------------------------------------------------------------------------------------------
def road(ways, loc, mainland):
    import numpy as np
    rw = {i: (t, refs) for i, (t, refs) in ways.items() if t.get("highway") in ROADS}
    adj = defaultdict(list)
    for wid, (t, refs) in rw.items():
        for u, v in zip(refs, refs[1:]):
            if u in loc and v in loc and u != v:
                w = hav(*loc[u], *loc[v])
                adj[u].append((v, w, wid))
                adj[v].append((u, w, wid))
    comp = components(adj)
    main = Counter(comp.values()).most_common(1)[0][0]
    verts = [u for u in adj if comp[u] == main]
    vpts = np.array([loc[u] for u in verts])
    snap = {}
    for c in mainland:
        i, d = nearest_vertex(vpts, c["lon"], c["lat"])
        if d <= SNAP_KM:
            snap[c["id"]] = (verts[i], d)
    on = [c for c in mainland if c["id"] in snap]
    pts = [(c["lon"], c["lat"]) for c in on]
    pairs = set()
    for i, c in enumerate(on):
        near = sorted(range(len(on)), key=lambda j: hav(*pts[i], *pts[j]))[1:ROAD_NEIGHBOURS + 1]
        pairs |= {tuple(sorted((i, j))) for j in near}
    pairs |= {tuple(sorted(p)) for p in mst(pts)}
    want = defaultdict(set)
    for i, j in pairs:
        want[i].add(j)
    legs = []
    for i in sorted(want):
        src = snap[on[i]["id"]][0]
        dist, par = dijkstra(adj, src, {snap[on[j]["id"]][0] for j in want[i]})
        for j in sorted(want[i]):
            dst = snap[on[j]["id"]][0]
            if dst not in dist:
                continue
            e = walk(par, src, dst)
            refs = Counter()
            for u, v, wid in e:
                for r in (rw[wid][0].get("ref") or "").split(";"):
                    refs[r.strip()] += hav(*loc[u], *loc[v])
            legs.append(dict(a=on[i]["id"], b=on[j]["id"], km=dist[dst], ll=[loc[src]] + [loc[v] for _, v, _ in e],
                             via=top_refs(refs, 3), snap_a=snap[on[i]["id"]], snap_b=snap[on[j]["id"]]))
    return legs, [c["id"] for c in mainland if c["id"] not in snap], len(pairs), vpts


# --- ferry --------------------------------------------------------------------------------------------------------------
def islands(ways, rels, nodes, loc):
    """→ (names, kinds, osm ids, numpy vertex array, vertex → island index) of place=island/islet features."""
    import numpy as np
    feats = []
    for i, (t, p) in nodes.items():
        if t.get("place") in ("island", "islet"):
            feats.append((t.get("name"), t["place"], f"node/{i}", [p]))
    for i, (t, refs) in ways.items():
        if t.get("place") in ("island", "islet"):
            feats.append((t.get("name"), t["place"], f"way/{i}", [loc[r] for r in refs if r in loc]))
    for i, (t, ms) in rels.items():
        if t.get("place") in ("island", "islet"):
            pts = [loc[r] for k, w, ro in ms if k == "w" and ro != "inner" and w in ways for r in ways[w][1] if r in loc]
            feats.append((t.get("name"), t["place"], f"relation/{i}", pts))
    feats = [f for f in feats if f[3]]
    pts = np.array([p for f in feats for p in f[3]])
    idx = np.repeat(np.arange(len(feats)), [len(f[3]) for f in feats])
    return feats, pts, idx


def ferry_routes(ways, rels, loc):
    """Ferry ways chained where exactly two ferry ways meet at an end, plus each route=ferry relation's chained member
    ways → [(name, to, osm refs, lon/lat list)]."""
    fw = {i: (t, refs) for i, (t, refs) in ways.items() if t.get("route") == "ferry" and len(refs) > 1}
    ends = defaultdict(list)
    for i, (t, refs) in fw.items():
        ends[refs[0]].append(i)
        ends[refs[-1]].append(i)

    def chain(start, wids):
        """Follow ways from `start` through degree-2 ends; wids limits the ways allowed."""
        out, used = [], set()
        for w0 in wids:
            if w0 in used:
                continue
            seq, used_now = [w0], {w0}
            for direction in (0, 1):
                while True:
                    w = seq[-1] if direction else seq[0]
                    refs = fw[w][1]
                    # the free end of the chain on this side
                    if len(seq) == 1:
                        node = refs[-1] if direction else refs[0]
                    else:
                        other = seq[-2] if direction else seq[1]
                        oref = fw[other][1]
                        node = refs[0] if refs[-1] in (oref[0], oref[-1]) else refs[-1]
                    nxt = [x for x in ends[node] if x != w and x in wids and x not in used_now]
                    if len(ends[node]) != 2 or len(nxt) != 1:
                        break
                    na, nb = loose(fw[w][0].get("name")), loose(fw[nxt[0]][0].get("name"))
                    if na and nb and na != nb:
                        break
                    used_now.add(nxt[0])
                    if direction:
                        seq.append(nxt[0])
                    else:
                        seq.insert(0, nxt[0])
            used |= used_now
            ll = []
            for k, w in enumerate(seq):
                refs = fw[w][1]
                if ll:
                    tail = ll[-1][0]
                    if refs[-1] == tail:
                        refs = refs[::-1]
                    elif refs[0] != tail and refs[-1] != tail:
                        break
                elif len(seq) > 1:
                    nref = fw[seq[1]][1]
                    if refs[0] in (nref[0], nref[-1]):
                        refs = refs[::-1]
                ll += [(r, loc[r]) for r in (refs if not ll else refs[1:]) if r in loc]
            t = fw[seq[0]][0]
            out.append((t.get("name"), t.get("to"), [f"way/{w}" for w in seq], [p for _, p in ll]))
        return out

    routes = chain(None, list(fw))
    for rid, (t, ms) in rels.items():
        if t.get("route") != "ferry":
            continue
        wids = [r for k, r, _ in ms if k == "w" and r in fw]
        for name, to, refs, ll in chain(None, wids):
            routes.append((t.get("name") or name, t.get("to") or to, [f"relation/{rid}"] + refs, ll))
    return routes


def ferry(ways, rels, nodes, loc, mainland, road_pts):
    feats, ipts, idx = islands(ways, rels, nodes, loc)
    kinds = defaultdict(list)

    def island_at(p):
        i, d = nearest_vertex(ipts, *p)
        return (int(idx[i]), d) if d <= ISLAND_KM else (None, d)

    best = {}
    for name, to, refs, ll in ferry_routes(ways, rels, loc):
        if len(ll) < 2:
            continue
        km = line_km(ll)
        if km < FERRY_MIN_KM:
            continue
        ends = []
        for p in (ll[0], ll[-1]):
            c = min(mainland, key=lambda c: hav(*p, c["lon"], c["lat"]))
            ends.append((hav(*p, c["lon"], c["lat"]), c, p))
        m = 0 if ends[0][0] <= ends[1][0] else 1
        dm, city, pm = ends[m]
        pi = ends[1 - m][2]
        if dm > FERRY_MAINLAND_KM:
            continue
        isl, _ = island_at(pi)
        isl_m, _ = island_at(pm)
        if isl is None or isl == isl_m or nearest_vertex(road_pts, *pi)[1] <= ROAD_ISLAND_KM:
            continue
        iname = feats[isl][0] or to
        if not iname:
            continue
        if m == 1:
            ll = ll[::-1]
        key = (city["id"], iname)
        if key not in best or km < best[key]["km"]:
            best[key] = dict(city=city["id"], island=iname, island_osm=feats[isl][2], km=km, ll=ll, name=name,
                             osm=refs, pier_m=pm, pier_i=pi)
    return list(best.values())


# --- build --------------------------------------------------------------------------------------------------------------

def build(osm=None):
    t0 = time.time()
    from .common import World
    from .h3grid import to_map
    import numpy as np
    ways, rels, nodes, loc = osm or read()
    W = World()
    cities = nodes_of(ways, loc)
    mainland = [c for c in cities if c["kind"] != "island"]
    served, rlegs, keep, main_km, n_st = rail(ways, rels, nodes, loc, cities)
    lines = rail_lines(ways, rels, loc)
    rdlegs, unsnapped, n_pairs, road_pts = road(ways, loc, mainland)
    fl = ferry(ways, rels, nodes, loc, mainland, road_pts)
    # island ports: one node per island, at the pier of its shortest ferry
    ports = {}
    for f in sorted(fl, key=lambda f: f["km"]):
        if f["island"] in ports:
            continue
        pid = slug(f["island"])
        if pid in {c["id"] for c in cities}:
            pid = "dao-" + pid
        lon, lat = f["pier_i"]
        cell, _ = W.place(lon, lat, rings=6)
        abbr = W.state_abbr(cell) if cell is not None else None
        near = min(mainland, key=lambda c: hav(lon, lat, c["lon"], c["lat"]))
        ports[f["island"]] = dict(id=pid, name=f["island"], kind="island_port", state_abbr=abbr or near["state_abbr"],
                                  lon=round(lon, 6), lat=round(lat, 6), osm=f["island_osm"],
                                  state_from="province" if abbr else "nearest_node")
    allnodes = cities + list(ports.values())
    aps, alegs = air(mainland, list(ports.values()))

    def end(name, lon, lat, **k):
        return dict(name=name, **k, lon=round(lon, 6), lat=round(lat, 6))

    legs = []
    for (a, b), L in sorted(rlegs.items()):
        sa, sb = served[L["a"]], served[L["b"]]
        legs.append(dict(id=f"rail-{L['a']}-{L['b']}", mode="rail", a=L["a"], b=L["b"], km=round(L["km"]),
                         estimated=True, basis="osm_track", via=[v for v in L["via"] if v],
                         ends=dict(a=end(sa["name"], sa["lon"], sa["lat"], osm=f"node/{sa['osm']}"),
                                   b=end(sb["name"], sb["lon"], sb["lat"], osm=f"node/{sb['osm']}")),
                         path=flat_path(L["ll"]), sources=["h3_osm_vietnam"]))
    for L in alegs:
        A, B = L["a"], L["b"]
        legs.append(dict(id=f"air-{A['iata']}-{B['iata']}", mode="air", a=A["node"], b=B["node"],
                         km=int(round(L["km"], -1)), estimated=True, basis="great_circle", via=L["via"],
                         ends=dict(a=end(A["name"], A["lon"], A["lat"], iata=A["iata"]),
                                   b=end(B["name"], B["lon"], B["lat"], iata=B["iata"])),
                         path=flat_path([(A["lon"], A["lat"]), (B["lon"], B["lat"])]),
                         sources=["wikipedia_air_routes", "wikidata", "ourairports"]))
    for L in rdlegs:
        (va, _), (vb, _) = L["snap_a"], L["snap_b"]
        legs.append(dict(id=f"road-{L['a']}-{L['b']}", mode="road", a=L["a"], b=L["b"], km=round(L["km"]),
                         estimated=True, basis="osm_road", via=L["via"],
                         ends=dict(a=end("road", *loc[va], osm=f"node/{va}"), b=end("road", *loc[vb], osm=f"node/{vb}")),
                         path=flat_path(L["ll"]), sources=["h3_osm_vietnam"]))
    for f in sorted(fl, key=lambda f: (f["city"], f["island"])):
        p = ports[f["island"]]
        legs.append(dict(id=f"ferry-{f['city']}-{p['id']}", mode="ferry", a=f["city"], b=p["id"], km=round(f["km"]),
                         estimated=True, basis="osm_ferry", via=[f["name"]] if f["name"] else [],
                         ends=dict(a=end(f["name"] or "pier", *f["pier_m"], osm=f["osm"][0]),
                                   b=end(f["island"], *f["pier_i"], osm=f["island_osm"])),
                         path=flat_path(f["ll"]), sources=["h3_osm_vietnam"], osm=f["osm"]))
    for L in legs:
        if L["mode"] == "road":
            L["ends"]["a"]["name"] = f"road graph vertex nearest {L['a']}"
            L["ends"]["b"]["name"] = f"road graph vertex nearest {L['b']}"
    # node fields
    ap_of = defaultdict(list)
    for a in aps.values():
        ap_of[a["node"]].append(a["iata"])
    for c in allnodes:
        x, y = to_map(np.array([c["lon"]]), np.array([c["lat"]]))
        c["x"], c["y"] = round(float(x[0]), 1), round(float(y[0]), 1)
        if c["id"] in served:
            s = served[c["id"]]
            c["rail_station"] = dict(name=s["name"], osm=s["osm"], km_from_node=s["km_from_node"])
        if ap_of.get(c["id"]):
            c["airport"] = ap_of[c["id"]][0] if len(ap_of[c["id"]]) == 1 else ap_of[c["id"]]
    from .ext_transit import dsvn_runs
    legs += train_legs(legs, allnodes, dsvn_runs())
    # HN → HCM along the rail legs (the OSM track ones)
    adj = defaultdict(list)
    for L in legs:
        if L["basis"] == "osm_track":
            adj[L["a"]].append((L["b"], L["km"], L["id"]))
            adj[L["b"]].append((L["a"], L["km"], L["id"]))
    dist, par = dijkstra(adj, "hn", {"hcm"})
    hn_hcm = int(dist["hcm"]) if "hcm" in dist else None
    hn_hcm_path = [u for u, _, _ in walk(par, "hn", "hcm")] + ["hcm"] if hn_hcm is not None else []
    by = lambda m: [L for L in legs if L["mode"] == m]
    stats = dict(legs={m: len(by(m)) for m in ("rail", "air", "road", "ferry")},
                 train_legs=sum(L["basis"] == "dsvn_timetable" for L in legs),
                 km={m: sum(L["km"] for L in by(m)) for m in ("rail", "air", "road", "ferry")},
                 served={m: len({x for L in by(m) for x in (L["a"], L["b"]) if not x in {p["id"] for p in ports.values()}})
                         for m in ("rail", "air", "road", "ferry")},
                 island_ports=len(ports), rail_stations_on_network=n_st, rail_network_km=round(main_km),
                 hn_hcm_rail_km=hn_hcm, hn_hcm_rail_path=hn_hcm_path, road_pairs=n_pairs,
                 road_unsnapped=unsnapped, airports={k: dict(node=v["node"], how=v["how"], km_to_node=v["km_to_node"])
                                                     for k, v in sorted(aps.items())})
    srcs = ["h3_osm_vietnam", "game_wd_rail_lines", "transit_dsvn", "wikipedia_air_routes", "wikidata", "ourairports"]
    out = dict(version=1, built=dt.date.today().isoformat(), osm_date=OSM_DATE, sources=srcs, rules=RULES,
               nodes=allnodes, legs=legs, lines=lines, stats=stats)
    stats["build_s"] = round(time.time() - t0, 1)
    txt = json.dumps(out, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    gz = len(gzip.compress(txt.encode(), 9))
    assert gz <= MAX_GZ, gz
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(txt)
    print(f"game_travel: {len(allnodes)} nodes, legs {stats['legs']}, HN→HCM rail {hn_hcm} km, {len(txt):,} B "
          f"({gz:,} gz), {stats['build_s']} s")
    return out


RULES = {
    "nodes": "The 65 game cities (pipeline/build/game_city.city_list): the 63 former provincial seats (atlas cities.json, "
             "GeoNames) and the Hoàng Sa and Trường Sa scenes (places.json, Wikidata); hcm, hn and dn sit at the mean of "
             "the vertices of OSM ways 39514795 (Chợ Bến Thành), 1582903218 (Hồ Hoàn Kiếm outer ring) and 694831926 "
             "(Cầu Rồng). Island ports (kind island_port) are added where a ferry leg reaches an island: one node per "
             "island, at the island-end pier of its shortest ferry, named after the OSM place=island/islet feature, "
             "with the province of the atlas hex under the pier (else the nearest city's). x, y: atlas map units "
             "(5 per km, y down).",
    "rail": f"Graph of OpenStreetMap railway=rail ways (any gauge) without a service=* tag and not usage=industrial or "
            f"military (construction, abandoned, disused, proposed, subway and light rail are other railway= values "
            f"and never enter); its largest connected piece is the network. Stations: named railway=station nodes (or "
            f"public_transport=station with train=yes), not station=subway, light_rail, monorail, tram or funicular, "
            f"within {STATION_SNAP_KM} km of a network vertex (snapped to it). A city is served when a station lies "
            f"within {STATION_KM} km of its node: the station named like the city if there is one, else the nearest. "
            f"Two served cities get a leg when the shortest track path between their stations never comes within "
            f"{STATION_ZONE_KM} km (along the track vertices) of another served city's station. km: that path's "
            f"length, haversine over the OSM node coordinates, rounded to 1 km. via: the most-travelled way names on "
            f"the path. lines: OSM route=railway or route=train relations named 'Đường sắt …' with at least "
            f"{LINE_ACTIVE:.0%} of their member ways active railway=rail (measured on those ways), with the Wikidata "
            f"length (P2043, km) of the item linked by P402 or with the same name. Direct train legs (basis dsvn_timetable, "
            f"id train-…): one per origin and terminus of a North–South service in Vietnam Railways' timetable "
            f"(giotaugiave.dsvn.vn, 15 Dec 2026) whose two stations are cities without a rail leg between them (e.g. Hà "
            f"Nội – Đà Nẵng, SE17–SE20); km: the timetable's; path: the shortest chain of the track legs (listed in legs); "
            f"via: the trains.",
    "air": f"Every domestic route of air_routes.json (an airline listed at both airports). Each airport (position: "
           f"infrastructure.json, OurAirports, back-projected from map units) maps to the nearest city of its province "
           f"(infrastructure.json state) within {AIRPORT_KM} km, else to the nearest city anywhere; an airport farther "
           f"than {AIRPORT_KM} km from every city maps to the nearest island port when that is closer (Phú Quốc PQC, "
           f"Côn Đảo VCS). Routes whose two airports map to the same node are left out. km: great-circle distance "
           f"between the airports, rounded to 10 km. via: the airlines listed for the route.",
    "road": f"Graph of OpenStreetMap highway=motorway, trunk, primary and their _link ways, both directions (one-way "
            f"tags ignored); its largest connected piece is the network. Each mainland city snaps to the nearest "
            f"network vertex within {SNAP_KM} km. Pairs: each city's {ROAD_NEIGHBOURS} nearest other mainland cities "
            f"by straight line, plus a minimum spanning tree over straight-line distance so the graph is connected. km: "
            f"the shortest path along those roads between the snapped vertices, rounded to 1 km. via: the 3 refs "
            f"covering the most km of the path. A coach-road distance, not a bus timetable or an operated route.",
    "ferry": f"OpenStreetMap route=ferry ways, chained where exactly two ferry ways meet at an end and their names agree "
             f"(or one is unnamed), and the member ways of route=ferry relations. A route counts when it is at least "
             f"{FERRY_MIN_KM} km long (shorter ones are river crossings and bay hops), its end nearer a mainland city "
             f"is within {FERRY_MAINLAND_KM} km of it, and its other end lies within {ISLAND_KM} km of the outline of "
             f"a named place=island/islet (else the ferry's to tag) that is not the island of the first end and is not "
             f"reached by road (no mainland road-network vertex within {ROAD_ISLAND_KM} km of the pier). One leg per "
             f"city and island, the shortest. km: the OSM way length, rounded to 1 km. Hoàng Sa and Trường Sa: no "
             f"public route in the data (the OSM ferries there link islands of the archipelago only).",
    "distances": "Every km in legs is computed by this builder (estimated true) except the direct train legs' (basis "
                 "dsvn_timetable, estimated false: Vietnam Railways' published km): basis osm_track, osm_road and "
                 "osm_ferry are haversine lengths along OSM geometry of 27 Nov 2026, great_circle is the airport-to-"
                 "airport great-circle distance on a sphere of radius 6,371.0088 km. path: the leg's line in atlas map units, "
                 f"Douglas–Peucker simplified to {SIMPLIFY} unit and rounded to 0.1. lines[].official_km is the "
                 "published Wikidata length (not computed).",
}

if __name__ == "__main__":
    build()
