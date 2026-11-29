"""One pass over the OpenStreetMap extract for stream N4 (landscapes & sacred places), cached in
data/interim/_sacred_osm.json (rebuilt when the extract's checksum changes). Not a builder: ext_sacred.py reads it.

Lines (waterways, ridges, ferries) are projected to map units and lightly simplified (SIMPLIFY_U) here so the cache
stays small; points keep lon/lat (the builders place them with the province outlines)."""
from __future__ import annotations

import json
import math
import time

from ..fetch import RAW, manifest
from ..store import INTERIM

PBF = RAW / "big" / "h3_osm_vietnam" / "vietnam-261127.osm.pbf"
CACHE = INTERIM / "_sacred_osm.json"
SIMPLIFY_U = 0.1  # map units (20 m): the cache's tolerance; the published lines are simplified further
WATERWAYS = ("river", "canal", "stream")
AREA_TAGS = (("landuse", "cemetery"), ("amenity", "grave_yard"), ("place", "island"), ("place", "islet"),
             ("place", "archipelago"), ("historic", "tomb"))
KEYS = ("waterway", "man_made", "route", "place", "historic", "tomb", "landuse", "amenity", "natural", "seamark:type",
        "name")
KEEP = ("name", "name:vi", "name:en", "wikidata", "ele", "height", "waterway", "historic", "tomb", "man_made", "natural", "place",
        "landuse", "amenity", "tourism", "building", "start_date", "operator", "motor_vehicle", "motorcar", "duration",
        "intermittent", "seamark:type", "memorial", "highway", "public_transport", "religion")


def dp(pts, tol):
    """Douglas–Peucker on [(x, y)] (iterative)."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1
        L = math.hypot(dx, dy) or 1e-12
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            x, y = pts[i]
            d = abs(dy * (x - x1) - dx * (y - y1)) / L if (dx or dy) else math.hypot(x - x1, y - y1)
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def tags_of(t):
    out = {k: t.get(k) for k in KEEP if t.get(k) is not None}
    out.update({k: v for k, v in t if k.startswith("seamark:light")})
    return out


def is_point_feature(t):
    n = t.get("name") or ""
    return (t.get("waterway") == "waterfall" or t.get("natural") in ("waterfall", "mountain_range", "valley")
            or t.get("man_made") in ("lighthouse", "flagpole", "water_well")
            or t.get("seamark:type") in ("light_major", "light_minor")
            or t.get("place") in ("island", "islet", "archipelago") or t.get("historic") or t.get("tomb")
            or n.startswith(("Cột cờ", "Nhà cổ", "Giếng", "Nghĩa trang", "Lăng")))


def extract(proj):
    """{"points": [[osm type, id, lon, lat, tags]], "areas": [[type, id, lon, lat, km2, tags]],
    "lines": {"waterway": [[id, cls, name, [x, y, …]]], "ridge": […], "ferry": […]}}."""
    import osmium
    sha = manifest("h3_osm_vietnam").get(PBF.name, {}).get("sha256")
    if CACHE.exists():
        c = json.loads(CACHE.read_text())
        if c.get("sha256") == sha:
            return c
    t0 = time.time()
    pts, areas, lines = [], [], {"waterway": [], "ridge": [], "ferry": []}

    def xy(nodes):
        ll = [(n.lon, n.lat) for n in nodes if n.location.valid()]
        return [proj(lon, lat) for lon, lat in ll], ll

    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_areas(osmium.filter.TagFilter(*AREA_TAGS))
          .with_filter(osmium.filter.KeyFilter(*KEYS)))
    for o in fp:
        t = o.tags
        if o.is_area():
            if not any(t.get(k) == v for k, v in AREA_TAGS) or not t.get("name"):
                continue
            km2, sx, sy, n = 0.0, 0.0, 0.0, 0
            for ring in o.outer_rings():
                ll = [(p.lon, p.lat) for p in ring if p.location.valid()]
                if len(ll) < 3:
                    continue
                lat0 = math.radians(ll[0][1])
                a = 0.0
                for (x1, y1), (x2, y2) in zip(ll, ll[1:] + ll[:1]):
                    a += (x1 * math.cos(lat0)) * y2 - (x2 * math.cos(lat0)) * y1
                km2 += abs(a) / 2 * 111.32 ** 2
                sx += sum(p[0] for p in ll)
                sy += sum(p[1] for p in ll)
                n += len(ll)
                for inner in o.inner_rings(ring):
                    li = [(p.lon, p.lat) for p in inner if p.location.valid()]
                    b = sum((x1 * math.cos(lat0)) * y2 - (x2 * math.cos(lat0)) * y1
                            for (x1, y1), (x2, y2) in zip(li, li[1:] + li[:1])) if len(li) > 2 else 0
                    km2 -= abs(b) / 2 * 111.32 ** 2
            if n:
                areas.append(["w" if o.from_way() else "r", o.orig_id(), round(sx / n, 6), round(sy / n, 6),
                              round(km2, 4), tags_of(t)])
            continue
        if o.is_node():
            if is_point_feature(t):
                pts.append(["n", o.id, round(o.location.lon, 6), round(o.location.lat, 6), tags_of(t)])
            continue
        if not o.is_way():
            continue
        ww, nat, route = t.get("waterway"), t.get("natural"), t.get("route")
        if ww in WATERWAYS or nat in ("ridge", "arete") or route == "ferry":
            p, _ = xy(o.nodes)
            if len(p) < 2:
                continue
            flat = [round(v, 1) for q in dp(p, SIMPLIFY_U) for v in q]
            kind = "waterway" if ww in WATERWAYS else "ridge" if nat in ("ridge", "arete") else "ferry"
            row = [o.id, ww or nat or "ferry", t.get("name:vi") or t.get("name"), flat]
            if kind == "ferry":
                row.append(tags_of(t))
            elif kind == "waterway" and t.get("intermittent") == "yes":
                row.append({"intermittent": "yes"})
            lines[kind].append(row)
            continue
        if is_point_feature(t) and not (o.is_closed() and any(t.get(k) == v for k, v in AREA_TAGS)):
            _, ll = xy(o.nodes)
            if ll:
                if len(ll) > 1 and ll[0] == ll[-1]:
                    ll = ll[:-1]
                pts.append(["w", o.id, round(sum(p[0] for p in ll) / len(ll), 6),
                            round(sum(p[1] for p in ll) / len(ll), 6), tags_of(t)])
    out = {"sha256": sha, "points": pts, "areas": areas, "lines": lines}
    INTERIM.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(f"    OSM pass {time.time() - t0:.0f}s: {len(pts)} points, {len(areas)} areas, "
          + ", ".join(f"{len(v)} {k}" for k, v in lines.items()))
    return out


def build():
    """Refresh the cache (ext_sacred reads it; a no-op while the extract is unchanged)."""
    from .common import World
    extract(World().proj)
