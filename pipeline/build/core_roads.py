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
data/interim/core_roads/raw.pkl (delete it after a new extract).
"""
from __future__ import annotations

import json
import math
import pickle
import re
import sys
import time
from collections import Counter

from ..fetch import ROOT
from ..geo import R_EARTH_KM
from .game_city import GRID, OSM_DATE, PBF, box_index, rdp

OUT = ROOT / "web" / "data" / "core" / "roads"
CACHE = ROOT / "data" / "interim" / "core_roads" / "raw.pkl"
R_M = R_EARTH_KM * 1000
PAD_M = 150  # ways are kept this far beyond the scene square, so junctions just outside still connect

# highway=* → class (0 motorway/trunk … 4 residential, as game_city ROAD_CLS; 5 pedestrian street, 6 service/alley,
# 7 footway/path/steps/cycleway: walked, not driven)
CLS = {"motorway": 0, "trunk": 0, "motorway_link": 0, "trunk_link": 0, "primary": 1, "primary_link": 1,
       "secondary": 2, "secondary_link": 2, "tertiary": 3, "tertiary_link": 3, "residential": 4, "unclassified": 4,
       "living_street": 4, "road": 4, "pedestrian": 5, "service": 6, "footway": 7, "path": 7, "steps": 7,
       "cycleway": 7}
WAY_KEYS = ("highway", "oneway", "junction", "lanes", "lanes:forward", "lanes:backward", "turn:lanes",
            "turn:lanes:forward", "turn:lanes:backward", "maxspeed", "maxspeed:forward", "maxspeed:backward", "width",
            "layer", "bridge", "tunnel", "surface", "name", "name:en", "ref", "destination", "destination:ref",
            "service", "access", "motor_vehicle", "motorcycle", "motorcar", "footway")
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
        ky = R_M * math.pi / 180
        out.append(dict(id=c["id"], name=c["name"], kind=c["kind"], lon=c["lon"], lat=c["lat"], half_m=c["half_m"],
                        ky=ky, kx=ky * math.cos(math.radians(c["lat"]))))
    return out


def boxes(sc, pad_m=PAD_M + 50):
    out = []
    for c in sc:
        dlat = (c["half_m"] + pad_m) / c["ky"]
        dlon = (c["half_m"] + pad_m) / c["kx"]
        out.append((c["lon"] - dlon, c["lat"] - dlat, c["lon"] + dlon, c["lat"] + dlat))
    return out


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

    ways, nodes, rels = {}, {}, []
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
            ways[o.id] = ({k: t[k] for k in WAY_KEYS if k in t}, [n.ref for n in o.nodes], ll)
        elif o.is_relation() and t.get("type") == "restriction":
            r = t.get("restriction") or next((v for k, v in t if k.startswith("restriction:")), None)
            mem = [(m.type, m.ref, m.role) for m in o.members]
            rels.append((o.id, r, mem))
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


def build(only=()):
    raise NotImplementedError


if __name__ == "__main__":
    main(sys.argv[1:])
