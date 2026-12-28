"""What may never be broken in a scene: heritage, places of worship, museums, government seats, the scene's landmarks.

A scene gets "kept": {"b": [...], "ms": [...], "ground": [...]}: b and ms are delta lists (as "google") of the rows of
buildings and buildings_ms that never break; ground is the outlines of sites with grounds (metres, not closed), inside which
trees, posts and things are kept too, and a 10 m square where a site known by a point alone has no building. No name and no
kind goes into the page. Empty lists: none here; no key: older data. Run on finished scenes: it counts their rows.

    uv run --group h3 python -m pipeline.build.game_kept <scene.json> …   # in place; prints the counts
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

from . import game_city as G

WORSHIP = ("temple", "pagoda", "church", "cathedral", "mosque", "shrine", "monastery", "chapel", "religious")
# what the state runs or may run: a school or a hospital is kept unless the map says it is private (in doubt, keep)
STATE = ("townhall", "courthouse", "police", "post_office", "post_depot", "fire_station", "prison", "school", "college", "university",
         "kindergarten", "hospital", "clinic", "community_centre", "library")
STATE_HOUSE = ("government", "public", "civic", "school", "university", "college", "kindergarten", "hospital", "military", "barracks", "fire_station")
TOMBS = ("mausoleum", "tomb")
KEYS = ("historic", "heritage", "tourism", "amenity", "building", "office", "government", "military", "landuse", "man_made", "cemetery")
# the pairs relations (multipolygons) are assembled for; a closed way needs none of this
PAIRS = [("amenity", v) for v in ("place_of_worship", "monastery", "grave_yard", *STATE)] + \
    [("tourism", "museum"), ("office", "government"), ("office", "diplomatic"), ("landuse", "cemetery"), ("landuse", "religious"),
     ("landuse", "military"), ("man_made", "obelisk")] + \
    [("building", v) for v in (*WORSHIP, *STATE_HOUSE, *TOMBS)] + \
    [("historic", v) for v in ("yes", "castle", "citadel", "fort", "archaeological_site", "building", "monument", "memorial", "tomb",
                               "ruins", "temple", "pagoda", "church", "monastery", "district", "city_gate")]
NEAR, SQUARE = 15.0, 5.0  # m: a site known by a point takes the building it lies in, else the nearest this close, else a square


def kind(t):
    """The OSM tags of one feature → what it is, or None."""
    a, b, h = t.get("amenity"), t.get("building"), t.get("historic")
    if a in ("place_of_worship", "monastery") or b in WORSHIP or t.get("landuse") == "religious":
        return "worship"
    if a == "grave_yard" or t.get("landuse") == "cemetery" or t.get("cemetery") not in (None, "no") or b in TOMBS or h == "tomb":
        return "cemetery"
    if h in ("monument", "memorial") or t.get("man_made") == "obelisk" or (t.get("tourism") == "artwork" and t.get("artwork_type") in ("statue", "bust")):
        return "monument"
    if h not in (None, "no") or t.get("heritage") not in (None, "no"):
        return "heritage"
    if t.get("tourism") == "museum":
        return "museum"
    if t.get("military") not in (None, "no") or t.get("landuse") == "military":
        return "military"
    if (t.get("office") in ("government", "diplomatic") or t.get("government") not in (None, "no") or b in STATE_HOUSE
            or (a in STATE and t.get("operator:type") != "private")):
        return "government"
    return None


def features(path):
    """Every kept thing of an OSM file → (kind, name, [(lon, lat)…] ring or one point, is a building)."""
    import osmium
    fp = (osmium.FileProcessor(str(path)).with_locations().with_areas(osmium.filter.TagFilter(*PAIRS))
          .with_filter(osmium.filter.KeyFilter(*KEYS)))
    for o in fp:
        t = o.tags
        k = kind(t)
        if not k:
            continue
        house, name = t.get("building") not in (None, "no"), t.get("name", "")
        if o.is_node():
            yield k, name, [(o.location.lon, o.location.lat)], False
        elif o.is_area():
            for r in o.outer_rings():
                yield k, name, [(n.lon, n.lat) for n in r if n.location.valid()][:-1], house
        elif o.is_way() and not t.get("highway"):
            ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(ll) > 3 and ll[0] == ll[-1]:
                yield k, name, ll[:-1], house


def sites(path, boxes):
    """One pass over an OSM file → per box [(kind, ring [(lon, lat)…] or one point, is a building)]."""
    idx = G.box_index(boxes)
    out, seen = [[] for _ in boxes], [set() for _ in boxes]
    for k, _, ll, house in features(path):
        hit = set()
        for lon, lat in ll:
            for i in idx.get((math.floor(lon / G.GRID), math.floor(lat / G.GRID)), ()):
                a, b, c, d = boxes[i]
                if a <= lon <= c and b <= lat <= d:
                    hit.add(i)
        for i in hit:
            key = frozenset(ll)
            if key not in seen[i]:  # (a closed way is met twice: as a way and as an area)
                seen[i].add(key)
                out[i].append((k, ll, house))
    return out


def mark(scene, found):
    """Adds scene["kept"] from the sites found round it (and its landmarks) → counts."""
    o = scene["origin"]
    kx, ky = G.scene_scale(scene["id"], o["lat"])
    H = scene["half_m"]
    rows = dict(b=scene["buildings"], ms=G.unpack_rows(scene["buildings_ms"]))
    houses = [(key, i, list(zip(r[2::2], r[3::2]))) for key, rr in rows.items() for i, r in enumerate(rr)]
    mids = [(sum(x for x, _ in q) / len(q), sum(y for _, y in q) / len(q)) for _, _, q in houses]
    cells = {}
    for n, (x, y) in enumerate(mids):
        cells.setdefault((int(x // 100), int(y // 100)), []).append(n)
    within = lambda x0, y0, x1, y1: (n for a in range(int(x0 // 100), int(x1 // 100) + 1) for b in range(int(y0 // 100), int(y1 // 100) + 1)
                                     for n in cells.get((a, b), ()))
    kept, ground, counts = set(), [], {}

    def at_point(x, y):
        near = list(within(x - 100, y - 100, x + 100, y + 100))
        held = [n for n in near if G.inside_ring(x, y, houses[n][2])]
        if not held and near:
            n = min(near, key=lambda n: math.dist((x, y), mids[n]))
            held = [n] if math.dist((x, y), mids[n]) <= NEAR else []
        kept.update(held)
        if not held and abs(x) <= H and abs(y) <= H:
            s = SQUARE
            ground.append([round(v) for v in (x - s, y - s, x + s, y - s, x + s, y + s, x - s, y + s)])
            counts["point, no building"] = counts.get("point, no building", 0) + 1

    for k, ll, house in found:
        q = [((lon - o["lon"]) * kx, (lat - o["lat"]) * ky) for lon, lat in ll]
        xs, ys = zip(*q)
        if max(xs) < -H or min(xs) > H or max(ys) < -H or min(ys) > H:
            continue
        counts[k] = counts.get(k, 0) + 1
        if len(q) < 3:
            at_point(*q[0])
            continue
        kept.update(n for n in within(max(min(xs), -H), max(min(ys), -H), min(max(xs), H), min(max(ys), H)) if G.inside_ring(*mids[n], q))
        if not house:  # (grounds: what else stands inside is kept too)
            r = G.simplify_ring(q, 2.0)
            if r:
                ground.append([round(v) for p in r for v in p])
    for lm in scene.get("landmarks", []):
        if lm.get("kind") != "island":
            counts["landmark"] = counts.get("landmark", 0) + 1
            at_point(lm["x"], lm["y"])
    out = {}
    for key in ("b", "ms"):
        ids = sorted(houses[n][1] for n in kept if houses[n][0] == key)
        out[key] = [b - a for a, b in zip([0] + ids, ids)]
    scene["kept"] = dict(out, ground=ground)
    return dict(counts, buildings=len(kept), grounds=len(ground))


def add(scenes):
    """scenes: [scene dicts] → each gets "kept"; → {id: counts}. Islands are read from their own extracts."""
    def box(s):
        o, h = s["origin"], s["half_m"]
        kx, ky = G.scene_scale(s["id"], o["lat"])
        return o["lon"] - h / kx, o["lat"] - h / ky, o["lon"] + h / kx, o["lat"] + h / ky

    groups = [(G.PBF, [s for s in scenes if s["kind"] != "island"])] + \
        [(G.RAW / "big" / "game_osm_islands" / f"{s['id']}.osm", [s]) for s in scenes if s["kind"] == "island"]
    out = {}
    for path, group in groups:
        if group:
            for s, found in zip(group, sites(path, [box(s) for s in group])):
                out[s["id"]] = mark(s, found)
    return out


if __name__ == "__main__":
    files = [Path(p) for p in sys.argv[1:]]
    scenes = [json.loads(p.read_text()) for p in files]
    total = {}
    for sid, c in add(scenes).items():
        print(f"    {sid}: {c}")
        for k, v in c.items():
            total[k] = total.get(k, 0) + v
    print("all:", total)
    for p, s in zip(files, scenes):
        p.write_text(json.dumps(s, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
