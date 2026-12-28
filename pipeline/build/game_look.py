"""Building tags sidecar for the 3D city: per scene, the OSM tags that change a building's look (type, roof shape,
start year, materials, colour, architecture), keyed by the rounded centroid of the building's row in the scene JSON
(web/data/game/<id>.json or the archive), so the client joins them without the scenes changing.

    uv run python -m pipeline build game_look       # needs the h3 group (osmium): uv sync --group h3

Writes web/data/game/look/<scene id>.json (only scenes with at least one row) and web/data/game/look/index.json.
Skips with a message when the extract (data/raw/big/h3_osm_vietnam/vietnam-261127.osm.pbf) is absent.
"""
from __future__ import annotations

import gzip
import json
import math
import re
import time

from ..fetch import ROOT
from ..geo import scene_scale
from . import game_city as G

OUT = G.OUT / "look"
MAX_GZ = 60_000
TYPES = ["", "apt", "house", "villa", "office", "retail", "hotel", "industrial", "civic", "religious"]
TYPE_OF = {**dict.fromkeys(("apartments", "residential", "dormitory"), "apt"),
           **dict.fromkeys(("house", "detached", "semidetached_house", "terrace"), "house"),
           "villa": "villa",
           **dict.fromkeys(("commercial", "office"), "office"),
           **dict.fromkeys(("retail", "supermarket", "mall", "kiosk"), "retail"),
           "hotel": "hotel",
           **dict.fromkeys(("industrial", "warehouse", "factory", "hangar", "manufacture"), "industrial"),
           **dict.fromkeys(("school", "university", "college", "kindergarten", "hospital", "government", "public",
                            "civic", "train_station", "transportation"), "civic"),
           **dict.fromkeys(("church", "cathedral", "chapel", "temple", "pagoda", "shrine", "mosque", "religious",
                            "monastery"), "religious")}
ROOFS = ["", "flat", "gabled", "hipped", "half-hipped", "pyramidal", "skillion", "dome", "onion", "mansard", "gambrel",
         "round", "saltbox"]
KEYS = ("building", "house", "roof:shape", "start_date", "building:start_date", "building:material", "roof:material",
        "building:colour", "building:architecture", "roof:colour", "min_height", "building:min_level")
# OSM colour names (the wiki's common values) → hex
NAMED = {"white": "#f4f2ec", "red": "#b23a2e", "grey": "#8f8f8c", "gray": "#8f8f8c", "brown": "#7a5236", "yellow": "#e3c550",
         "beige": "#d9cba6", "blue": "#3f6fa8", "green": "#4f8a4a", "orange": "#d9853b", "black": "#2b2b2b", "pink": "#e6a5b4",
         "cream": "#efe4c4", "maroon": "#7a2d2d", "tan": "#c9ad84", "silver": "#bfc2c4", "darkred": "#8b2a22",
         "lightgrey": "#c8c8c4", "lightgray": "#c8c8c4", "darkgrey": "#5c5c5a", "darkgray": "#5c5c5a", "terracotta": "#b5603c"}
TOKEN = re.compile(r"^[a-z][a-z0-9_]{0,29}$")
HEX = re.compile(r"^#([0-9a-f]{3}|[0-9a-f]{6})$")
YEAR = re.compile(r"(?<!\d)(\d{4})(?!\d)")


def token(v):
    v = (v or "").strip().lower()
    return v if TOKEN.match(v) else ""


def year(*vals):
    for v in vals:
        m = YEAR.search(v or "")
        if m and 1600 <= int(m.group(1)) <= 2026:
            return int(m.group(1))
    return 0


def colour(v):
    v = (v or "").strip().lower()
    v = NAMED.get(v.replace(" ", "").replace("_", ""), v)
    if not HEX.match(v):
        return 0
    return v if len(v) == 7 else "#" + "".join(ch * 2 for ch in v[1:])


def look(t):
    """OSM tags → dict(type, roof, year, material, roof_material, colour, architecture); '' / 0 where absent."""
    ty = TYPE_OF.get(t.get("building"), "")
    if t.get("house") == "villa" and ty in ("", "house"):
        ty = "villa"
    rs = t.get("roof:shape")
    return dict(type=ty, roof=rs if rs in ROOFS else "", year=year(t.get("start_date"), t.get("building:start_date")),
                material=token(t.get("building:material")), roof_material=token(t.get("roof:material")),
                colour=colour(t.get("building:colour")), architecture=token(t.get("building:architecture")),
                roof_colour=colour(t.get("roof:colour")), min=min_dm(t))


def min_dm(t):
    """The height (dm) a building part starts at: min_height, else building:min_level × LEVEL_M; 0 = the ground."""
    try:
        v = float(str(t.get("min_height", "")).replace("m", "").strip() or "nan")
    except ValueError:
        v = float("nan")
    if v == v and v > 0:
        return round(v * 10)
    try:
        lv = float(t.get("building:min_level") or 0)
    except ValueError:
        lv = 0
    return round(lv * G.LEVEL_M * 10) if lv > 0 else 0


def jsround(v):
    return math.floor(v + 0.5)  # JS Math.round


def read_buildings(cities):
    """One pass over the extract → c["raw"] = [(tags, lon/lat ring without the repeated vertex)] per city box."""
    import osmium
    boxes = G.boxes_of(cities)
    idx = G.box_index(boxes)
    for c in cities:
        c["raw"] = []
    fp = (osmium.FileProcessor(str(G.PBF)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
          .with_filter(osmium.filter.KeyFilter("building")))
    for o in fp:
        t = o.tags
        if t.get("building") == "no":
            continue
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) < 2 or ll[0] != ll[-1]:
            continue
        hs = set()
        for lon, lat in ll:
            for i in idx.get((math.floor(lon / G.GRID), math.floor(lat / G.GRID)), ()):
                a, b, cc, d = boxes[i]
                if a <= lon <= cc and b <= lat <= d:
                    hs.add(i)
        if hs:
            tg = G.tagget(t, *KEYS)
            for i in hs:
                cities[i]["raw"].append((tg, ll[:-1]))


def scene_rows(c, n_kept):
    """The OSM buildings exactly as build_city selects them (every vertex in the square, simplify_ring at 1 m), nearest
    first, the first n_kept (the scene's own cap) → [(dist, cx, cy, look)]; plus the count kept."""
    H = c["half_m"]
    P = lambda ll: [((lon - c["lon"]) * c["kx"], (lat - c["lat"]) * c["ky"]) for lon, lat in ll]
    bl = []
    for tags, ll in c["raw"]:
        pts = P(ll)
        if not all(abs(x) <= H and abs(y) <= H for x, y in pts):
            continue
        r = G.simplify_ring(pts, 1.0)
        if not r:
            continue
        cx, cy = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
        bl.append((math.hypot(cx, cy), jsround(cx), jsround(cy), tags))
    bl.sort(key=lambda b: b[0])  # stable, as game_city's sort of OSM + Microsoft rows
    if n_kept is not None:
        bl = bl[:n_kept]
    return [(d, x, y, look(t)) for d, x, y, t in bl], len(bl)


def rules(c, capped, n, k):
    r = ["Map data © OpenStreetMap contributors, ODbL 1.0 (Geofabrik extract vietnam-261127.osm.pbf, 2026-11-27); "
         "this file is a derived database under the ODbL.",
         "Rows: the OSM buildings of the scene web/data/game/<id>.json (closed ways tagged building=*, not building=no, "
         "every vertex in the square, simplified with Douglas-Peucker at 1 m to integer metres, nearest the origin first "
         "under the scene's own cap) that carry at least one of the tags below. Key: cx, cy = Math.round of the mean of "
         "the scene row's vertex values (row indices 2, 3, …). Two buildings with the same key: the nearer one is kept. "
         "Microsoft footprints and the archipelago scenes (another OSM source) have no rows.",
         "type (building=*): apartments/residential/dormitory → apt; house/detached/semidetached_house/terrace → "
         "house; building=villa or house=villa → villa; commercial/office → office; retail/supermarket/mall/kiosk → "
         "retail; hotel → hotel; industrial/warehouse/factory/hangar/manufacture → industrial; school/university/"
         "college/kindergarten/hospital/government/public/civic/train_station/transportation → civic; church/cathedral/"
         "chapel/temple/pagoda/shrine/mosque/religious/monastery → religious; yes and other values → '' (none).",
         "roof: roof:shape verbatim when one of " + ", ".join(ROOFS[1:]) + ", else ''. year: the first 4-digit year in "
         "start_date, else in building:start_date, kept when 1600–2026, else 0. material, roof_material, architecture: "
         "building:material, roof:material, building:architecture lower-cased, kept when one short token "
         "([a-z][a-z0-9_]{0,29}). colour: building:colour only when a #rgb or #rrggbb hex, as #rrggbb, else 0.",
         "b row: [cx, cy, type, roof, year, material, roof_material, colour, architecture, roof_colour, min (decimetres the part starts at)]; type, roof, material, "
         "roof_material and architecture are indices into tables (index 0 = '' = none). Sorted by (cx, cy).",
         "OSM shows what volunteers have tagged: a building without a row is untagged, not plain."]
    if capped:
        r.append(f"Capped: the {k} of {n} rows nearest the scene origin are kept so the file stays under "
                 f"{MAX_GZ // 1000} kB gzipped.")
    return r


# Towers whose front is seen in a photo and has no building:material in OSM: (scene, cx, cy) of the sidecar's own key → fields.
SEEN = {("hcm", 288, 43): dict(material="glass")}  # Saigon Centre: blue glass over a white podium (Mapillary, Tôn Thất Thiệp, 8:34)


def dump(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"))


def scene_file(c, rows):
    """rows (nearest first) → (json text, rows kept, capped)."""
    seen, uniq = set(), []
    for d, x, y, lk in rows:
        lk = {**lk, **SEEN.get((c["id"], x, y), {})}
        if any(lk.values()) and (x, y) not in seen:
            seen.add((x, y))
            uniq.append((x, y, lk))
    tabs = {"type": TYPES, "roof": ROOFS}
    for f in ("material", "roof_material", "architecture"):
        tabs[f] = [""] + sorted({lk[f] for _, _, lk in uniq} - {""})
    ix = {f: {v: i for i, v in enumerate(tab)} for f, tab in tabs.items()}

    def text(k):
        b = sorted([x, y, ix["type"][lk["type"]], ix["roof"][lk["roof"]], lk["year"], ix["material"][lk["material"]],
                    ix["roof_material"][lk["roof_material"]], lk["colour"], ix["architecture"][lk["architecture"]],
                    lk.get("roof_colour", 0), lk.get("min", 0)]
                   for x, y, lk in uniq[:k])
        return dump(dict(version=1, osm_date=G.OSM_DATE, source="h3_osm_vietnam",
                         rules=rules(c, k < len(uniq), len(uniq), k), tables=tabs, b=b))
    gz = lambda k: len(gzip.compress(text(k).encode(), 9, mtime=0))
    k = len(uniq)
    if gz(k) > MAX_GZ:
        lo, hi = 0, k
        while lo < hi:
            mid = (lo + hi + 1) // 2
            lo, hi = (mid, hi) if gz(mid) <= MAX_GZ else (lo, mid - 1)
        k = lo
    return text(k), k, k < len(uniq)


def build():
    if not G.PBF.exists():
        print(f"game_look: {G.PBF.relative_to(ROOT)} is absent; skipped (fetch it with "
              "`uv run python -m pipeline.build.h3grid fetch`)")
        return
    t0 = time.time()
    man = G.MANIFEST.exists() and json.loads(G.MANIFEST.read_text())
    kept = {m["id"]: m["counts"]["buildings"] for m in man["cities"]} if man else {}
    cl = [c for c in G.city_list() if c["kind"] != "island"]
    G.centres(cl)
    for c in cl:
        c["kx"], c["ky"] = scene_scale(c["id"], c["lat"])
    read_buildings(cl)
    print(f"    read OSM buildings in {time.time() - t0:.0f} s")
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.json"):
        old.unlink()
    scenes, cov, n_all = {}, dict(type=0, roof=0, year=0, material=0, roof_material=0, colour=0, architecture=0), 0
    for c in sorted(cl, key=lambda c: c["id"]):
        rows, n = scene_rows(c, kept.get(c["id"]))
        c.pop("raw")
        n_all += n
        for f in cov:
            cov[f] += sum(bool(lk[f]) for *_, lk in rows)
        txt, k, capped = scene_file(c, rows)
        if not k:
            continue
        (OUT / f"{c['id']}.json").write_text(txt)
        gz = len(gzip.compress(txt.encode(), 9, mtime=0))
        scenes[c["id"]] = dict(n=k, osm=n, bytes=len(txt.encode()), gz=gz)
        print(f"    {c['id']}: {k} rows of {n} OSM buildings{' (capped)' if capped else ''}; {gz // 1024} kB gz")
    index = dict(version=1, osm_date=G.OSM_DATE, source="h3_osm_vietnam",
                 rules=["Map data © OpenStreetMap contributors, ODbL 1.0. scenes: the scene ids with a file "
                        "web/data/game/look/<id>.json (n rows, osm = the scene's OSM buildings, bytes, gz); a scene "
                        "not listed has no tagged building. coverage: share of the scenes' OSM buildings with each "
                        "field (see a scene file's rules for the mapping)."],
                 scenes=scenes,
                 totals=dict(scenes=len(scenes), rows=sum(s["n"] for s in scenes.values()), osm_buildings=n_all,
                             bytes=sum(s["bytes"] for s in scenes.values()), gz=sum(s["gz"] for s in scenes.values())),
                 coverage={f: round(v / n_all, 4) if n_all else 0 for f, v in cov.items()})
    (OUT / "index.json").write_text(json.dumps(index, indent=1, ensure_ascii=False) + "\n")
    print(f"    {len(scenes)} files, {index['totals']['gz'] / 1e3:.0f} kB gz; coverage {index['coverage']}; "
          f"total {time.time() - t0:.0f} s")


if __name__ == "__main__":
    assert look({"building": "yes", "house": "villa", "roof:shape": "hipped", "start_date": "c. 1925-03",
                 "building:colour": "#AbC"}) == dict(type="villa", roof="hipped", year=1925, material="",
                                                     roof_material="", colour="#aabbcc", architecture="")
    assert look({"building": "yes", "start_date": "2099", "building:colour": "red"})["year"] == 0
    assert jsround(-2.5) == -2 and jsround(2.5) == 3
    print("ok")
