"""Our corrections to OpenStreetMap (osm_fixes.json): one place, read by every builder that reads roads.
    tags = osm_fixes.tags(way_id, tags)          while reading a way (a measured width goes out as `width`)
    pts = osm_fixes.line(way_id, pts)            the way's points [(lon, lat), ...] as OSM has them, uncut -> the
    pts, refs = osm_fixes.line(way_id, pts, refs)    corrected ones; a point OSM lacks gets a negative node id
    for id, tags, line in osm_fixes.ways(box):   after the last way; line = [(lon, lat), ...]
A corrected line in `lines` holds `osm` (the whole way as OSM had it), `line` (the whole way as measured) and `refs` (for
each point of `line` the index in `osm` it stands for, or null). Every other way with a point on one of those moves along."""
import hashlib
import json
import sys
from pathlib import Path

_RAW = (Path(__file__).parent / "osm_fixes.json").read_bytes()
FIX = json.loads(_RAW)
DIGEST = hashlib.sha256(_RAW).hexdigest()[:8]  # (part of the name of every cache read through this table)


def _key(p):
    return round(p[0] * 1e7), round(p[1] * 1e7)


def _moved():
    return {_key(f["osm"][j]): tuple(f["line"][i]) for f in FIX.get("lines", {}).values() for i, j in enumerate(f["refs"]) if j is not None}


MOVED = _moved()


def tags(oid, t):
    f, n = FIX["tags"].get(str(oid)), FIX.get("lines", {}).get(str(oid))
    t = {**t, **f["set"]} if f else t
    return {**t, "width": str(n["width_m"])} if n and n.get("width_m") else t


def line(oid, pts, refs=None):
    f = FIX.get("lines", {}).get(str(oid))
    if f and [_key(p) for p in pts] != [_key(p) for p in f["osm"]]:
        print(f"osm_fixes: way {oid} is no longer as OpenStreetMap had it: its measured line is left out, look at it again", file=sys.stderr)
        return (pts, refs) if refs is not None else pts
    if f:
        out = [tuple(p) for p in f["line"]]
        new = [refs[j] if j is not None else -(int(oid) * 1000 + i) for i, j in enumerate(f["refs"])] if refs is not None else None
    else:
        out, new = [MOVED.get(_key(p), p) for p in pts] if MOVED else pts, refs
    return (out, new) if refs is not None else out


def tower(oid, t):
    """A tall building's storeys (Wikidata's count, its outline matched by name) where OSM gives neither height nor storeys."""
    f = FIX["towers"].get(str(oid))
    return {**t, "building:levels": str(f["levels"])} if f and "height" not in t and "building:levels" not in t else t


def ways(box=(-180, -90, 180, 90)):
    for i, w in FIX["ways"].items():
        q = [tuple(p) for p in line(i, w["line"])]
        if any(box[0] <= x <= box[2] and box[1] <= y <= box[3] for x, y in q):
            t = dict(w["tags"])
            yield int(i), {**t, "width": str(w["width_m"])} if w.get("width_m") else t, q


def dead_ends():
    return {tuple(MOVED.get(_key(p), p)) for part in ("tags", "ways") for f in FIX[part].values() for p in f.get("dead_ends", [])}
