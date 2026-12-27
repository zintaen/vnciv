"""World core roads: one road graph per role-play scene, read from the OpenStreetMap extract with its true node topology
(junctions = OSM nodes shared by ways) and the tags that drive traffic: oneway, junction=roundabout, lanes (+ forward /
backward), turn:lanes, maxspeed, width, layer / bridge / tunnel, surface, access for motorbikes and cars, name, name:en,
ref, destination; control nodes (highway=traffic_signals / stop / give_way / crossing / mini_roundabout), traffic_sign
nodes, and turn restrictions (type=restriction relations with a via node). Both views read the same files
(web/data/core/roads/<scene>.json): the 2D atlas draws them at street zoom, the 3D role-play drives and simulates on them.

    uv run --group h3 python -m pipeline.build.core_roads [scene ...]   # not an ext_* builder: the normal build skips it
    uv run --group h3 python -m pipeline.build.core_roads coverage       # only the tag-coverage report

Scenes and their origins are those of web/data/game/manifest.json (pipeline/build/game_city.py), local metres x east,
y north, the same frame as the scene's own roads. The first pass over the extract is cached in
data/interim/core_roads/raw_<digests of osm_fixes.json and of the tags read>.pkl (delete it after a new extract). Its last
step runs `node tools/lane_room.mjs`, which adds each file's `room` (how much room the houses of the scene in the local
archive leave the lanes): build the scenes first.
"""
from __future__ import annotations

import hashlib
import json
import math
import pickle
import re
import subprocess
import sys
import time
from collections import Counter

from .. import osm_fixes
from ..fetch import ROOT
from ..geo import TRUE_FRAME, scene_scale
from .game_city import GRID, OSM_DATE, PBF, ROAD_EPS, box_index, clip_line, dm, rdp

OUT = ROOT / "web" / "data" / "core" / "roads"
PAD_M = 150  # ways are kept this far beyond the scene square, so junctions just outside still connect

# highway=* → class (0 motorway/trunk … 4 residential, as game_city ROAD_CLS; 5 pedestrian street, 6 service/alley,
# 7 footway/path/steps/cycleway: walked, not driven)
CLS = {"motorway": 0, "trunk": 0, "motorway_link": 0, "trunk_link": 0, "primary": 1, "primary_link": 1,
       "secondary": 2, "secondary_link": 2, "tertiary": 3, "tertiary_link": 3, "residential": 4, "unclassified": 4,
       "living_street": 4, "road": 4, "pedestrian": 5, "service": 6, "footway": 7, "path": 7, "steps": 7,
       "cycleway": 7}
WAY_KEYS = ("highway", "oneway", "junction", "lanes", "lanes:forward", "lanes:backward", "turn:lanes",
            "turn:lanes:forward", "turn:lanes:backward", "maxspeed", "maxspeed:forward", "maxspeed:backward", "width",
            "layer", "bridge", "tunnel", "covered", "surface", "name", "name:en", "ref", "destination", "destination:ref",
            "service", "access", "motor_vehicle", "motorcycle", "motorcar", "footway",
            "sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right")
# (the tags read are part of the cache's name: a read made without one of them is not read again)
CACHE = ROOT / "data" / "interim" / "core_roads" / f"raw_{osm_fixes.DIGEST}_{hashlib.sha256(repr(WAY_KEYS).encode()).hexdigest()[:8]}.pkl"
CTRL = ("traffic_signals", "stop", "give_way", "crossing", "mini_roundabout")
NODE_KEYS = ("highway", "traffic_sign", "traffic_signals:direction", "direction", "crossing", "stop", "name")
# the coverage report's tag groups (a way counts when any key of the group is tagged)
COVER = {"oneway": ("oneway", "junction"), "lanes": ("lanes", "lanes:forward", "lanes:backward"),
         "turn_lanes": ("turn:lanes", "turn:lanes:forward", "turn:lanes:backward"),
         "maxspeed": ("maxspeed", "maxspeed:forward", "maxspeed:backward"), "width": ("width",),
         "layer": ("layer", "bridge", "tunnel"), "surface": ("surface",), "name": ("name",), "name_en": ("name:en",),
         "ref": ("ref",), "destination": ("destination", "destination:ref")}


def scenes():
    m = json.loads((ROOT / "web/data/game/manifest.json").read_text())
    out = []
    for c in m["cities"]:
        kx, ky = scene_scale(c["id"], c["lat"])
        out.append(dict(id=c["id"], name=c["name"], kind=c["kind"], lon=c["lon"], lat=c["lat"], half_m=c["half_m"], ky=ky, kx=kx))
    return out


def boxes(sc, pad_m=PAD_M + 50):
    out = []
    for c in sc:
        dlat = (c["half_m"] + pad_m) / c["ky"]
        dlon = (c["half_m"] + pad_m) / c["kx"]
        out.append((c["lon"] - dlon, c["lat"] - dlat, c["lon"] + dlon, c["lat"] + dlat))
    return out


JOINS = {j for w in osm_fixes.FIX["ways"].values() for j in w.get("joins", [])}  # the ways our own added ones start from


def fix_refs(wid, ll, at):
    """Node ids for one of our own added ways (osm_fixes.json): OSM's where it stands on a point {(lon, lat): id} of the
    way it joins, so that the two are one junction; else ids of our own, below 0."""
    near = lambda p: next((r for q, r in at.items() if abs(q[0] - p[0]) < 2e-7 and abs(q[1] - p[1]) < 2e-7), None)  # noqa: E731
    return [near(p) or wid * 1000 - i for i, p in enumerate(ll)]


def read(sc, path=PBF):
    """One pass → {ways: {id: (tags, [node ids], [(lon, lat)])}, nodes: {id: (lon, lat, tags)}, restrictions: [...]}
    for everything touching a scene box. Cached (the extract takes minutes)."""
    if CACHE.exists():
        return pickle.loads(CACHE.read_bytes())
    import osmium
    bx = boxes(sc)
    idx = box_index(bx)

    def hit(lon, lat):
        for i in idx.get((math.floor(lon / GRID), math.floor(lat / GRID)), ()):
            a, b, c, d = bx[i]
            if a <= lon <= c and b <= lat <= d:
                return True
        return False

    ways, nodes, rels, at = {}, {}, [], {}
    fp = (osmium.FileProcessor(str(path)).with_locations()
          .with_filter(osmium.filter.KeyFilter("highway", "traffic_sign", "type")))
    t0 = time.time()
    for o in fp:
        t = o.tags
        if o.is_node():
            if (t.get("highway") in CTRL or "traffic_sign" in t) and hit(o.location.lon, o.location.lat):
                nodes[o.id] = (o.location.lon, o.location.lat, {k: t[k] for k in NODE_KEYS if k in t})
        elif o.is_way():
            if t.get("highway") not in CLS or t.get("area") == "yes":
                continue
            ll = [(n.lon, n.lat) if n.location.valid() else None for n in o.nodes]
            if not any(p and hit(*p) for p in ll):
                continue
            t = osm_fixes.tags(o.id, dict(t))
            refs = [n.ref for n in o.nodes]
            ll, refs = osm_fixes.line(o.id, ll, refs) if None not in ll else (ll, refs)
            ways[o.id] = ({k: t[k] for k in WAY_KEYS if k in t}, refs, ll)
            at.update(zip(ll, ways[o.id][1]) if o.id in JOINS else ())
        elif o.is_relation() and t.get("type") == "restriction":
            r = {k: v for k, v in t if k.startswith("restriction") or k == "except"}
            mem = [(m.type, m.ref, m.role) for m in o.members]
            rels.append((o.id, r, mem))
    for wid, t, ll in osm_fixes.ways():
        if any(hit(*p) for p in ll):
            ways[wid] = ({k: t[k] for k in WAY_KEYS if k in t}, fix_refs(wid, ll, at), ll)
    rels = [r for r in rels if any(m[0] == "w" and m[1] in ways for m in r[2])]
    print(f"    read the extract in {time.time() - t0:.0f} s: {len(ways)} ways, {len(nodes)} tagged nodes, "
          f"{len(rels)} restrictions")
    raw = dict(ways=ways, nodes=nodes, restrictions=rels)
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_bytes(pickle.dumps(raw, protocol=pickle.HIGHEST_PROTOCOL))
    return raw


def local(c, lon, lat):
    return ((lon - c["lon"]) * c["kx"], (lat - c["lat"]) * c["ky"])


def coverage(c, raw):
    """Share of the scene's ways (drivable: classes 0–4 and 6; inside the square) carrying each tag group, by count and
    by length; control nodes and traffic_sign values inside the square; restrictions whose via node is inside."""
    H = c["half_m"]
    inside = lambda p: abs(p[0]) <= H and abs(p[1]) <= H
    n_w, km, got, got_km, by_cls = 0, 0.0, Counter(), Counter(), Counter()
    in_nodes = set()
    for tags, refs, ll in raw["ways"].values():
        cls = CLS[tags["highway"]]
        pts = [local(c, *p) if p else None for p in ll]
        if not any(p and inside(p) for p in pts):
            continue
        in_nodes.update(r for r, p in zip(refs, pts) if p and inside(p))
        if cls == 5 or cls == 7:
            continue
        L = sum(math.dist(a, b) for a, b in zip(pts, pts[1:]) if a and b and (inside(a) or inside(b))) / 1000
        n_w += 1
        km += L
        by_cls[cls] += 1
        for g, keys in COVER.items():
            if any(k in tags for k in keys):
                got[g] += 1
                got_km[g] += L
    ctrl, signs = Counter(), Counter()
    for nid, (lon, lat, t) in raw["nodes"].items():
        if not inside(local(c, lon, lat)):
            continue
        if t.get("highway") in CTRL:
            ctrl[t["highway"]] += 1
        if "traffic_sign" in t:
            signs[t["traffic_sign"]] += 1
    restr = sum(1 for _, _, mem in raw["restrictions"] if any(m[0] == "n" and m[2] == "via" and m[1] in in_nodes
                                                               for m in mem))
    pct = lambda a, b: round(100 * a / b, 1) if b else 0.0
    return dict(ways=n_w, km=round(km, 1), by_class={str(k): v for k, v in sorted(by_cls.items())},
                pct_ways={g: pct(got[g], n_w) for g in COVER}, pct_km={g: pct(got_km[g], km) for g in COVER},
                nodes={k: ctrl[k] for k in CTRL}, traffic_signs=sum(signs.values()),
                sign_values=dict(signs.most_common(12)), restrictions=restr)


def coverage_report(sc, raw):
    rows = {c["id"]: coverage(c, raw) for c in sc}
    tot_w = sum(r["ways"] for r in rows.values())
    tot_km = sum(r["km"] for r in rows.values())
    summary = dict(scenes=len(rows), ways=tot_w, km=round(tot_km, 1),
                   pct_ways={g: round(sum(r["pct_ways"][g] * r["ways"] for r in rows.values()) / tot_w, 1) for g in COVER},
                   pct_km={g: round(sum(r["pct_km"][g] * r["km"] for r in rows.values()) / tot_km, 1) for g in COVER},
                   nodes={k: sum(r["nodes"][k] for r in rows.values()) for k in CTRL},
                   traffic_signs=sum(r["traffic_signs"] for r in rows.values()),
                   restrictions=sum(r["restrictions"] for r in rows.values()),
                   sign_values=dict(sum((Counter(r["sign_values"]) for r in rows.values()), Counter()).most_common(20)))
    return summary, rows


def main(argv):
    sc = scenes()
    raw = read(sc)
    if argv[:1] == ["coverage"]:
        summary, rows = coverage_report(sc, raw)
        out = ROOT / "data" / "interim" / "core_roads" / "coverage.json"
        out.write_text(json.dumps(dict(osm_date=OSM_DATE, summary=summary, scenes=rows), ensure_ascii=False, indent=1))
        print(json.dumps(summary, ensure_ascii=False, indent=1))
        print(f"    wrote {out}")
        return
    build(argv)


# --- the graph -------------------------------------------------------------------------------------------------------
YES = ("yes", "true", "1")
UNPAVED = {"unpaved", "dirt", "gravel", "ground", "sand", "grass", "earth", "mud", "compacted", "fine_gravel"}
F_ONEWAY, F_REVERSE, F_ROUNDABOUT, F_BRIDGE, F_TUNNEL, F_UNPAVED, F_NO_MOTO, F_NO_CAR, F_ALLEY, F_LAW_NO_MOTO, F_WALK, F_NO_WALK, F_CONCRETE, F_COVERED = (
    1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192)
NUMRE = re.compile(r"^\s*(\d+(?:\.\d+)?)")
SIGN = {"no_left_turn": "P.123a", "no_right_turn": "P.123b", "no_u_turn": "P.124a"}  # QCVN 41:2024 Art. 22
# the sign a control node stands for (QCVN 41:2024: R.122 Dừng lại, W.208 Giao nhau với đường ưu tiên), also for the bare
# traffic_sign values OSM uses for them
CTRL_SIGN = {"stop": "R.122", "give_way": "W.208"}
# a highway=crossing node's crossing=* → ctrl's third field: 0 untagged or other, 1 marked (a zebra), 2 unmarked, 3 with
# pedestrian signals (marked too)
CROSSING = {"zebra": 1, "marked": 1, "uncontrolled": 1, "unmarked": 2, "no": 2, "informal": 2, "traffic_signals": 3}


def crossing_kind(v):
    """crossing=* (values joined by ';' allowed) → ctrl's third field: signals over marked over unmarked, else 0."""
    k = {CROSSING.get(x.strip(), 0) for x in (v or "").split(";")}
    return 3 if 3 in k else 1 if 1 in k else 2 if 2 in k else 0
RULES = [
    "Map data © OpenStreetMap contributors, ODbL 1.0 (Geofabrik extract vietnam-261127.osm.pbf, 2026-11-27); this file "
    "is a derived database under the ODbL.",
    "Ways: every OSM way tagged highway=motorway…living_street/road (classes 0–4 as the scenes' roads), pedestrian (5), "
    "service (6: driveways, alleys = hẻm/ngõ where tagged service=alley, parking aisles) and footway/path/steps/cycleway "
    "(7: walked, not driven) with a vertex inside the scene square; kept up to 150 m beyond it so junctions just outside "
    "connect, split where a way leaves that margin.",
    "Topology: graph nodes are OSM nodes shared by two or more ways (true junctions; ways crossing without a shared node, "
    "e.g. a bridge over a street, do not connect), way ends, and nodes carrying a control or sign tag. Edges run between "
    "consecutive graph nodes along a way, in the way's direction; their inner vertices are simplified by Douglas–Peucker "
    f"at {ROAD_EPS} m and rounded to the decimetre (the files whose origin says m_deg; those not rebuilt since: 1 m, whole metres).",
    "Tags kept as mapped: oneway (yes/true/1 forward, -1 reverse), junction=roundabout/circular (one-way), lanes, "
    "lanes:forward/backward, turn:lanes (+ :forward/:backward), maxspeed (+ :forward/:backward, km/h; non-numeric values "
    "dropped), width (m), layer, bridge, tunnel, covered, surface (unpaved set: " + ", ".join(sorted(UNPAVED)) + "; concrete*), sidewalk (:both, :left, :right; there is one or there is none), name, name:en, "
    "ref, destination, service=alley, access / motor_vehicle / motorcycle / motorcar = no. highway=motorway and "
    "motorway_link are one-way as OSM's convention implies.",
    "Law-derived: motorbikes may not use expressways (highway=motorway and motorway_link): Law 36/2024/QH15 on Road Traffic "
    "Order and Safety, Art. 25(3); a P.104 (Cấm xe máy, QCVN 41:2024/BGTVT Art. 22) sign is placed where a motorway link "
    "leaves a road open to motorbikes.",
    "Control nodes: highway=traffic_signals, stop, give_way, crossing, mini_roundabout as mapped; a crossing node carries "
    "its crossing=* as a third field (1 marked: zebra / marked / uncontrolled, 2 unmarked: unmarked / no / informal, "
    "3 traffic_signals, 0 untagged or other). Untagged junctions get no control here; the consumers' class rules "
    "(illustrative, labelled so) decide right of way and any extra lights.",
    "Turn restrictions: type=restriction relations whose via member is a node; from/to are the edges of the from/to "
    "ways at that node; the scope (restriction:conditional hours, restriction:<vehicle>, except) is kept verbatim as a fifth field. Their sign (P.123a no left turn, P.123b no right turn, P.124a no U-turn; QCVN 41:2024 Art. 22) "
    "stands 8 m before the junction on the right of the from edge: the restriction is OSM data, the sign's position is "
    "illustrative.",
    "Signs: OSM traffic_sign nodes as tagged (src 0); P.127 maximum speed (QCVN 41:2024 Art. 22) with the OSM maxspeed "
    "where a way with it meets other ways that all have another limit (src 1: value from OSM, position "
    "illustrative); P.102 no entry (Cấm đi ngược chiều) at the exit end of one-way streets where they meet other drivable ways (not where the street goes on as another way of the same name, or of the same class and one-way) (src 1); P.104 "
    "at motorway entries (src 2, law); I.407a one-way street (Đường một chiều) at the entry end of one-way streets where they meet other drivable ways (the same exceptions as P.102; not roundabouts or motorways) (src 1); R.122 stop (Dừng lại) and W.208 give way (Giao nhau với đường ưu tiên) for highway=stop / give_way nodes (and traffic_sign=stop / give_way) on the approach they control: direction=forward / backward where tagged, else the way toward the nearest junction within 80 m; a control node on the junction itself, every approach of a lower class than the junction's highest (all of them when all are alike) (src 3: OSM node, the approach's right side). Sign art: placeholder shapes per QCVN 41:2024 group (Art. 12, 29, 33, 38).",
    "Street-name plates: blue plates (QCVN 41:2024 Art. 38 guide-sign colours) with the OSM name at junctions of 3 or "
    "more ways, one per named way at the corner on its right, at most one per name every 150 m.",
]


def parse_int(v):
    m = NUMRE.match(v or "")
    return int(float(m[1])) if m else 0


def way_row(wid, t, strs):
    hw = t["highway"]
    cls = CLS[hw]
    f = 0
    ow = t.get("oneway")
    if ow in YES or (t.get("junction") in ("roundabout", "circular") and ow != "no") or (
            hw in ("motorway", "motorway_link") and ow != "no"):
        f |= F_ONEWAY
    elif ow in ("-1", "reverse"):
        f |= F_ONEWAY | F_REVERSE
    if t.get("junction") in ("roundabout", "circular"):
        f |= F_ROUNDABOUT
    if t.get("bridge") not in (None, "no"):
        f |= F_BRIDGE
    if t.get("tunnel") not in (None, "no"):
        f |= F_TUNNEL
    if t.get("covered") not in (None, "no"):
        f |= F_COVERED
    if t.get("surface") in UNPAVED:
        f |= F_UNPAVED
    if "no" in (t.get("access"), t.get("motor_vehicle"), t.get("motorcycle")):
        f |= F_NO_MOTO
    if "no" in (t.get("access"), t.get("motor_vehicle"), t.get("motorcar")):
        f |= F_NO_CAR
    if hw in ("motorway", "motorway_link"):
        f |= F_NO_MOTO | F_LAW_NO_MOTO
    if t.get("service") == "alley":
        f |= F_ALLEY
    walk = {t.get(k) for k in ("sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right")} - {None}
    if walk & {"yes", "both", "left", "right", "separate"}:
        f |= F_WALK
    elif walk & {"no", "none"}:
        f |= F_NO_WALK
    if str(t.get("surface", "")).startswith("concrete"):
        f |= F_CONCRETE
    w = NUMRE.match(t.get("width") or "")
    return [wid, cls, f, parse_int(t.get("lanes")), parse_int(t.get("lanes:forward")),
            parse_int(t.get("lanes:backward")), parse_int(t.get("maxspeed")),
            parse_int(t.get("maxspeed:forward")), parse_int(t.get("maxspeed:backward")),
            round(float(w[1]) * 10) if w else 0, int(t["layer"]) if re.match(r"^-?\d+$", t.get("layer", "")) else 0,
            strs(t.get("name")), strs(t.get("name:en")), strs(t.get("ref")),
            strs(t.get("destination") or t.get("destination:ref")), strs(t.get("turn:lanes")),
            strs(t.get("turn:lanes:forward")), strs(t.get("turn:lanes:backward"))]


WAY_FIELDS = ["osm", "cls", "flags", "lanes", "lanes_f", "lanes_b", "maxspeed", "maxspeed_f", "maxspeed_b", "width_dm",
              "layer", "name", "name_en", "ref", "dest", "turn", "turn_f", "turn_b"]


def along(pts, d, side, rev=False):
    """The point d m along a polyline (from its end when rev), `side` m to the right of travel → (x, y, heading°)."""
    p = pts[::-1] if rev else pts
    for (ax, ay), (bx, by) in zip(p, p[1:]):
        L = math.hypot(bx - ax, by - ay)
        if L >= d or (bx, by) == p[-1]:
            t = min(1.0, d / L) if L else 0
            hx, hy = ((bx - ax) / L, (by - ay) / L) if L else (1, 0)
            return (round(ax + (bx - ax) * t + hy * side, 1), round(ay + (by - ay) * t - hx * side, 1),
                    round(math.degrees(math.atan2(hy, hx))))
        d -= L
    return None


def control_signs(nodes, edges, epts, ways, adj, nid, tagged):
    """R.122 / W.208 for the highway=stop / give_way nodes (and traffic_sign=stop / give_way): [code, x, y, heading°,
    edge, 3] 3.5 m right of the approach the node controls, heading = that approach's direction of travel (into the
    junction). See RULES "Signs"."""
    out = []
    drivable = lambda k: ways[edges[k][2]][1] <= 6  # noqa: E731
    other = lambda k, v: edges[k][1] if edges[k][0] == v else edges[k][0]  # noqa: E731

    def toward(k, v, d):
        """The sign d m before v on edge k, on the right of travel into v → [x, y, heading°] or None."""
        p = along(epts[k], d, -3.5, rev=edges[k][1] == v)
        return p and [p[0], p[1], (p[2] + 360) % 360 - 180]

    def into(k, v):  # may traffic travel along k into v?
        fl = ways[edges[k][2]][2]
        return not fl & F_ONEWAY or (edges[k][1] == v) != bool(fl & F_REVERSE)

    def reach(v, k, lim=80.0):
        """Metres along k (and on through plain nodes) from v to the first junction (≥ 3 drivable ways), else None."""
        d, cur, e = 0.0, v, k
        for _ in range(20):
            d += sum(math.dist(a, b) for a, b in zip(epts[e], epts[e][1:]))
            u = other(e, cur)
            nxt = [j for j in adj[u] if j != e and drivable(j)]
            if d > lim or u == v:
                return None
            if len(nxt) >= 2:
                return d
            if not nxt:
                return None
            cur, e = u, nxt[0]
        return None

    for ref, (_, _, t) in tagged.items():
        code = CTRL_SIGN.get(t.get("highway")) or CTRL_SIGN.get(t.get("traffic_sign"))
        if ref not in nid or not code:
            continue
        v = nid[ref]
        ks = [k for k in adj[v] if drivable(k)]
        if len(ks) >= 3:  # on the junction: the approaches below its highest class
            top = min(ways[edges[k][2]][1] for k in ks)
            low = [k for k in ks if ways[edges[k][2]][1] > top] or ks
            app = [k for k in low if into(k, v)]
            d = 8
        elif ks:
            dr = t.get("direction") or t.get("traffic_signals:direction")
            if dr in ("forward", "backward"):  # forward: the traffic along the way's direction (edges run with the way)
                app = [k for k in ks if (edges[k][1] == v) == (dr == "forward")]
            else:  # toward the nearest junction: the approach is the edge on the other side
                r = {k: reach(v, k) for k in ks}
                near = [k for k in ks if r[k] is not None]
                if not near:
                    continue
                j = min(near, key=lambda k: r[k])
                app = [k for k in ks if k != j]
            app = [k for k in app if into(k, v)]
            d = 0.5
        else:
            continue
        for k in app:
            p = toward(k, v, d)
            if p:
                out.append([code, p[0], p[1], p[2], k, 3])
    return out


def build_scene(c, raw):
    H, K = c["half_m"], c["half_m"] + PAD_M
    strs_l, strs_i = [], {}

    def strs(v):
        if v is None:
            return -1
        if v not in strs_i:
            strs_i[v] = len(strs_l)
            strs_l.append(v)
        return strs_i[v]

    tagged = raw["nodes"]
    runs = []  # (way id, [(ref, (x, y))])
    for wid, (t, refs, ll) in raw["ways"].items():
        cur, Q = [], [local(c, *p) if p else None for p in ll]
        # (a stretch that crosses the square keeps both its ends, however far: the scene draws it to the edge)
        over = [bool(a and b and clip_line([a, b], H)) for a, b in zip(Q, Q[1:])]
        for i, (r, q) in enumerate(zip(refs, Q)):
            if q and (abs(q[0]) <= K and abs(q[1]) <= K or any(over[max(i - 1, 0):i + 1])):
                cur.append((r, q))
                continue
            if len(cur) > 1:
                runs.append((wid, cur))
            cur = []
        if len(cur) > 1:
            runs.append((wid, cur))
    runs = [(w, r) for w, r in runs if clip_line([q for _, q in r], H)]
    uses = Counter(ref for _, r in runs for ref, _ in r)
    gnode = set(uses[r] > 1 and r for r in uses) - {False}
    for _, r in runs:
        gnode.add(r[0][0])
        gnode.add(r[-1][0])
        gnode.update(ref for ref, _ in r if ref in tagged)
    nodes, nid = [], {}

    def node(ref, q):
        if ref not in nid:
            nid[ref] = len(nodes)
            nodes.append((dm(q[0]), dm(q[1])))
        return nid[ref]

    ways, wix, edges, epts, run_end = [], {}, [], [], set()  # run_end: (edge, 0 = its a end / 1 = b end)
    for wid, r in runs:
        if wid not in wix:
            wix[wid] = len(ways)
            ways.append(way_row(wid, raw["ways"][wid][0], strs))
        seg, first = [r[0]], len(edges)
        for ref, q in r[1:]:
            seg.append((ref, q))
            if ref in gnode:
                a, b = node(*seg[0]), node(ref, q)
                pts = [p for _, p in seg]
                inner = rdp(pts, ROAD_EPS)[1:-1]
                if a != b or len(pts) > 2:
                    edges.append([a, b, wix[wid]] + [dm(v) for p in inner for v in p])
                    epts.append(pts)
                seg = [(ref, q)]
        if len(edges) > first:
            run_end.add((first, 0))
            run_end.add((len(edges) - 1, 1))
    # adjacency for signs / plates
    adj = [[] for _ in nodes]
    for k, e in enumerate(edges):
        adj[e[0]].append(k)
        if e[1] != e[0]:
            adj[e[1]].append(k)
    ctrl = sorted([nid[ref], CTRL.index(t["highway"])] + ([crossing_kind(t.get("crossing"))] if t["highway"] == "crossing" else [])
                  for ref, (_, _, t) in tagged.items() if ref in nid and t.get("highway") in CTRL)
    signs = []
    for ref, (_, _, t) in tagged.items():
        if ref in nid and "traffic_sign" in t and t["traffic_sign"] not in CTRL_SIGN:
            x, y = nodes[nid[ref]]
            signs.append([t["traffic_sign"], x, y, 0, -1, 0])
    signs += control_signs(nodes, edges, epts, ways, adj, nid, tagged)
    # restrictions with a via node
    restr = []
    for rid, kind, mem in raw["restrictions"]:
        via = [m[1] for m in mem if m[0] == "n" and m[2] == "via"]
        fw = [m[1] for m in mem if m[0] == "w" and m[2] == "from"]
        tw = [m[1] for m in mem if m[0] == "w" and m[2] == "to"]
        if len(via) != 1 or via[0] not in nid or not fw or not tw or not kind:
            continue
        # kind: restriction=*, else the one restriction:conditional / restriction:<vehicle> value; scope kept as text
        scope = ";".join(f"{k}={v}" for k, v in sorted(kind.items()) if k != "restriction")
        kind = kind.get("restriction") or (next(iter(kind.values())) if len(kind) == 1 else None)
        if not kind:
            continue
        v = nid[via[0]]
        fe = [k for k in adj[v] if ways[edges[k][2]][0] == fw[0]]
        te = [k for k in adj[v] if ways[edges[k][2]][0] == tw[0]]
        if not fe or not te:
            continue
        kind = kind.partition(" @ ")[0].strip()
        restr.append([fe[0], v, te[0], kind] + ([scope] if scope else []))
        code = SIGN.get(kind.strip())
        if code:
            e = edges[fe[0]]
            p = along(epts[fe[0]], 8, 3.5, rev=e[1] == v)
            if p:
                signs.append([code, p[0], p[1], p[2], fe[0], 1])
    # at the ends of each way's run (where a way meets others): P.102 against a one-way's flow, P.127 when the limit
    # differs from every other way there, P.104 where a motorway (link) leaves roads open to motorbikes
    for k, e in enumerate(edges):
        w = ways[e[2]]
        fl = w[2]
        for side, end in ((0, e[0]), (1, e[1])):
            if (k, side) not in run_end:
                continue
            others = [ways[edges[j][2]] for j in adj[end] if j != k and ways[edges[j][2]][0] != w[0]]
            if not any(o[1] <= 6 for o in others):  # only where another drivable way meets
                continue
            fwd = side == 0  # entering at a = travelling a→b
            allowed = not (fl & F_ONEWAY) or (bool(fl & F_REVERSE) != fwd)
            p = along(epts[k], 6, 3.5, rev=not fwd)  # 6 m in, on the right of whoever enters here
            if not p:
                continue
            goes_on = any((o[11] == w[11] >= 0) or (o[1] == w[1] and o[2] & F_ONEWAY) for o in others)
            if not allowed:  # unless the street goes on as another way (same name, or same class one-way)
                if w[1] <= 6 and not goes_on:
                    signs.append(["P.102", p[0], p[1], p[2], k, 1])
                continue
            if fl & F_ONEWAY and 1 <= w[1] <= 4 and not fl & F_ROUNDABOUT and not goes_on:
                signs.append(["I.407a", p[0], p[1], p[2], k, 1])
            ms = w[6] or (w[7] if fwd else w[8])
            if ms and w[1] <= 4 and all(o[6] != ms for o in others):
                signs.append([f"P.127:{ms}", p[0], p[1], p[2], k, 1])
            if fl & F_LAW_NO_MOTO and any(not (o[2] & F_NO_MOTO) for o in others):
                signs.append(["P.104", p[0], p[1], p[2], k, 2])
    # street-name plates (real junctions only: >= 2 distinct named drivable ways cls <= 4; one corner post per node)
    plates, last = [], {}
    for v, ks in enumerate(adj):
        driv_names = {ways[edges[k][2]][11] for k in ks if ways[edges[k][2]][1] <= 4 and ways[edges[k][2]][11] >= 0}
        if len(driv_names) < 2:
            continue
        x, y = nodes[v]
        seen = set()
        for k in ks:
            w = ways[edges[k][2]]
            if w[11] < 0 or w[1] > 4 or w[11] in seen:
                continue
            seen.add(w[11])
            if any(math.hypot(x - a, y - b) < 150 for a, b in last.get(w[11], ())):
                continue
            p = along(epts[k], 7, 6, rev=edges[k][1] == v)
            if p and abs(p[0]) <= H and abs(p[1]) <= H:
                plates.append([w[11], p[0], p[1], p[2]])
                last.setdefault(w[11], []).append((x, y))
                break
    signs = [s for s in signs if abs(s[1]) <= K and abs(s[2]) <= K]
    return dict(
        schema=1, id=c["id"], name=c["name"], origin=dict(lon=c["lon"], lat=c["lat"], **({"m_deg": [round(c["kx"], 4), round(c["ky"], 4)]} if c["id"] in TRUE_FRAME else {})), half_m=H, pad_m=PAD_M,
        osm_date=OSM_DATE, frame="local metres, x east, y north of the origin (as web/data/game/<scene>.json)",
        way_fields=WAY_FIELDS, flags=dict(oneway=F_ONEWAY, reverse=F_REVERSE, roundabout=F_ROUNDABOUT, bridge=F_BRIDGE,
                                         tunnel=F_TUNNEL, unpaved=F_UNPAVED, no_moto=F_NO_MOTO, no_car=F_NO_CAR,
                                         alley=F_ALLEY, law_no_moto=F_LAW_NO_MOTO, walk=F_WALK, no_walk=F_NO_WALK, concrete=F_CONCRETE, covered=F_COVERED),
        ctrl_kinds=list(CTRL), sign_src=["osm", "osm data, illustrative position", "law", "osm control node, on its approach's right"],
        strings=strs_l, nodes=[v for p in nodes for v in p], ways=ways, edges=edges, ctrl=ctrl, restrictions=restr,
        signs=signs, plates=plates, coverage=coverage(c, raw))


def build(only=()):
    sc = [c for c in scenes() if not only or c["id"] in only]
    raw = read(scenes())
    OUT.mkdir(parents=True, exist_ok=True)
    index = dict(schema=1, osm_date=OSM_DATE, sources=["h3_osm_vietnam", "law36_2024", "core_qcvn41_2024"],
                 rules=RULES, scenes={})
    measured = json.loads((ROOT / "web/data/game/measured/index.json").read_text())  # (streets measured from photos)
    index["sources"] += [x for x in measured["sources"] if x not in index["sources"]]
    old = OUT / "index.json"
    if only and old.exists():
        index["scenes"] = json.loads(old.read_text())["scenes"]
    for c in sc:
        out = build_scene(c, raw)
        txt = json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        names = [n for n, (lon, lat, _) in measured["streets"].items() if max(abs(lon - c["lon"]) * c["kx"], abs(lat - c["lat"]) * c["ky"]) < c["half_m"]]
        if names:
            txt = subprocess.run(["node", str(ROOT / "tools" / "measured_roads.mjs"), *names], input=txt, capture_output=True, text=True, check=True).stdout
        (OUT / f"{c['id']}.json").write_text(txt)
        cv = out["coverage"]
        index["scenes"][c["id"]] = dict(
            name=c["name"], **out["origin"], half_m=c["half_m"], nodes=len(out["nodes"]) // 2, edges=len(out["edges"]), signals=sum(1 for k in out["ctrl"] if k[1] == 0),
            restrictions=len(out["restrictions"]), signs=len(out["signs"]), plates=len(out["plates"]), bytes=len(txt),
            coverage=dict(ways=cv["ways"], km=cv["km"], pct_km=cv["pct_km"], traffic_signs=cv["traffic_signs"]))
    summary, _ = coverage_report(scenes(), raw)
    index["coverage"] = dict(note="share of drivable ways (classes 0–4 and service) inside the scene squares carrying "
                             "each tag group, by length; untagged ways fall back to the consumers' class rules "
                             "(illustrative)", **summary)
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    tot = sum(s["bytes"] for s in index["scenes"].values())
    print(f"    wrote {len(sc)} scenes, {tot // 1024} kB in all")
    subprocess.run(["node", str(ROOT / "tools" / "lane_room.mjs"), *(c["id"] for c in sc)], cwd=ROOT, check=True)


if __name__ == "__main__":
    main(sys.argv[1:])
