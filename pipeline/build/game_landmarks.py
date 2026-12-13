"""Landmark registry of the role-play mode (web/data/game/landmarks.json): the famous built places of Vietnam, ranked by a
published fame score, with a modelling tier and, inside the 65 role-play scene squares, the OpenStreetMap footprint,
parts, height and roof that place and shape the model.

    uv run --group h3 python -m pipeline.build.game_landmarks          # not an ext_* builder (needs the OSM extract)

Candidates: wonders.json (World Heritage sites and the curated landmarks), relics.json (special national relics),
sacred.json (Cham towers, flag towers, old houses, royal tombs), regions.json (architecture items), passport.json stamps,
culture.json architecture examples, plus every OpenStreetMap feature in a scene square that names a Wikidata item or is
a historic / worship / tourist building, bridge or tower. Fame = Wikipedia sitelinks of the Wikidata item (all
languages) + list bonuses (rules in the file). Skips with a message when the OSM extract is absent.
"""
from __future__ import annotations

import gzip
import json
import math
import re
import time
import urllib.parse
import urllib.request

from ..fetch import RAW, ROOT, UA
from ..geo import MapProjection, R_EARTH_KM
from .world import FRAME, MARGIN

PBF = RAW / "big" / "h3_osm_vietnam" / "vietnam-261127.osm.pbf"
OSM_DATE = "2026-11-27"
WD_DIR = RAW / "game_landmarks_wd"
CACHE = ROOT / "data" / "interim" / "game_landmarks"
OUT = ROOT / "web" / "data" / "game" / "landmarks.json"
R_M = R_EARTH_KM * 1000
M_UNIT = 200         # metres per atlas map unit (world.json km_per_unit 0.2; country.js M_PER_UNIT)
SITE_M = 2000        # a site's read box: this many metres around the list point
NEAR_M = 60          # roads, rail and water kept with a site row (for the placement check) within this of its outline
TOP_N = 40           # tier A nationally: the top N structural candidates by fame
SCENE_A = 6          # tier A inside a scene: fame at least this (or a curated model exists)
SCENE_B = 3          # tier B inside a scene: fame at least this (else it stays a plain OSM building)
MATCH_M = 250        # a national candidate takes the OSM feature with its Wikidata item, else the same name within this

# fame bonuses (points added to the sitelink count)
BONUS = {"world_heritage": 40, "wonder": 30, "special_relic": 20, "passport": 10, "region_architecture": 10,
         "sacred": 5, "culture": 5, "curated": 0}
# places no list names but the role-play models (tools/blender/lm): (name, name_en, Wikidata, lon, lat, state) at the
# OSM feature carrying that Wikidata tag (way/205794912, way/631074476)
CURATED = [("Chùa Thiên Mụ", "Thiên Mụ Pagoda", "Q975568", 107.54503, 16.45239, "HUE"),
           ("Chùa Cầu", "Japanese Covered Bridge", "Q1091054", 108.32603, 15.87715, "DNA"),
           ("Cầu Cần Thơ", "Cần Thơ Bridge", None, 105.81214, 10.03445, "CTH"),
           ("Chợ nổi Cái Răng", "Cái Răng Floating Market", None, 105.74501, 10.00316, "CTH"),
           ("Nhà rông Kon Klor", "Kon Klor Communal House", None, 108.03442, 14.34824, "QNG"),
           ("Nhà thờ chính tòa Kon Tum", "Kon Tum Wooden Cathedral", None, 108.01321, 14.34508, "QNG"),
           ("Ga Đà Lạt", "Đà Lạt Railway Station", "Q3096348", 108.45445, 11.94158, "LDO"),
           ("Nhà hát Lớn Hải Phòng", "Haiphong Opera House", "Q5639462", 106.68182, 20.85750, "HPH"),
           ("Nhà thờ đá Sa Pa", "Sa Pa Stone Church", None, 103.84228, 22.33512, "LCA"),
           ("Tòa Thánh Tây Ninh", "Tây Ninh Holy See", "Q10831162", 106.13349, 11.30387, "TNI"),
           ("Hải đăng Kê Gà", "Kê Gà Lighthouse", None, 107.99158, 10.69529, "LDO"),
           ("Nhà giàn DK1", "DK1 Offshore Platform", None, 110.65000, 8.15000, "HCM")]
BONUS_TEXT = ("fame = the number of Wikipedia language editions with an article on the place (Wikidata sitelinks, "
              "read {date}; 0 when no Wikidata item is known) + {world_heritage} if it is (a component of) a UNESCO World "
              "Heritage site in wonders.json + {wonder} if it is one of wonders.json's curated landmarks + "
              "{special_relic} if it is a special national relic (relics.json) + {passport} if it is a passport stamp + "
              "{region_architecture} if regions.json lists it as architecture + {sacred} if sacred.json lists it "
              "(Cham tower, flag tower, old house, Huế royal tomb) + {culture} if culture.json names it as an example "
              "(+ {curated} for the few places curated in game_landmarks.CURATED because a model stands there); "
              "a bonus counts once per list.")

# what is a built / structural landmark (national parks, universities, bays, caves and mountains are not)
STRUCT_TAGS = {
    "historic": {"monument", "memorial", "castle", "city_gate", "fort", "temple", "tomb", "building", "archaeological_site",
                 "ruins", "church", "wayside_shrine", "palace", "tower", "manor", "citywalls", "pagoda", "heritage"},
    "amenity": {"place_of_worship", "marketplace", "theatre", "townhall", "post_office"},
    "tourism": {"attraction", "museum"},
    "man_made": {"bridge", "tower", "lighthouse", "flagpole", "obelisk"},
    "building": {"cathedral", "church", "temple", "pagoda", "shrine", "chapel", "mosque", "palace", "castle",
                 "government", "civic", "public", "museum", "train_station", "transportation", "tower"},
    "bridge:structure": None, "wikidata": None,
}
NOT_STRUCT = re.compile(r"^(Vườn quốc gia|Vịnh|Hang|Động|Núi|Đảo|Hồ|Sông|Bãi|Biển|Đại học|Trường|Khu bảo tồn|Rừng|"
                        r"Công viên|Ga (?!Đà Lạt\b)|Bến xe|Bệnh viện|Sân bay|Phố đi bộ)", re.I)
NAT_KINDS = {"natural"}


# --- geometry helpers (tests/test_game_landmarks.py) -------------------------------------------------------------------
def ring_area(r):
    """Signed area (positive counter-clockwise, x east, y north)."""
    return 0.5 * sum(r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1] for i in range(len(r)))


def centroid(r):
    """Area centroid of a ring [(x, y)…] (vertex mean when degenerate)."""
    a = ring_area(r)
    if abs(a) < 1e-9:
        return sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
    cx = cy = 0.0
    for i in range(len(r)):
        (x0, y0), (x1, y1) = r[i - 1], r[i]
        k = x0 * y1 - x1 * y0
        cx += (x0 + x1) * k
        cy += (y0 + y1) * k
    return cx / (6 * a), cy / (6 * a)


def inside(r, x, y):
    c = False
    j = len(r) - 1
    for i in range(len(r)):
        (xi, yi), (xj, yj) = r[i], r[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def seg_dist(px, py, x0, y0, x1, y1):
    dx, dy = x1 - x0, y1 - y0
    L2 = dx * dx + dy * dy
    t = max(0.0, min(1.0, ((px - x0) * dx + (py - y0) * dy) / L2)) if L2 else 0.0
    return math.hypot(x0 + t * dx - px, y0 + t * dy - py)


def segs_cross(a, b, c, d):
    def o(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return (o(a, b, c) > 0) != (o(a, b, d) > 0) and (o(c, d, a) > 0) != (o(c, d, b) > 0)


def ring_hits_line(r, line, half_w):
    """True when the ribbon of half-width half_w around polyline line [(x, y)…] overlaps ring r."""
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        if inside(r, x0, y0) or inside(r, x1, y1):
            return True
        for i in range(len(r)):
            a, b = r[i - 1], r[i]
            if segs_cross(a, b, (x0, y0), (x1, y1)):
                return True
            if seg_dist(a[0], a[1], x0, y0, x1, y1) < half_w or seg_dist(x0, y0, a[0], a[1], b[0], b[1]) < half_w:
                return True
    return False


def main_axis(r):
    """Bearing (radians, 0 = north, east positive, in [0, π)) of the longest side of the ring's minimum-area rectangle."""
    best = None
    for i in range(len(r)):
        (x0, y0), (x1, y1) = r[i - 1], r[i]
        a = math.atan2(x1 - x0, y1 - y0)
        ca, sa = math.cos(a), math.sin(a)
        us = [x * sa + y * ca for x, y in r]
        vs = [x * ca - y * sa for x, y in r]
        L, W = max(us) - min(us), max(vs) - min(vs)
        if best is None or L * W < best[0]:
            best = (L * W, a if L >= W else a + math.pi / 2, max(L, W), min(L, W))
    return best[1] % math.pi, best[2], best[3]


def fame(sitelinks, flags):
    return (sitelinks or 0) + sum(BONUS[f] for f in set(flags))


def fold(s):
    from ..admin import fold as f
    return re.sub(r"\s+", " ", f(s or "")).strip()


def norm_name(s):
    """Name for matching: folded, without leading generic words and bracketed parts."""
    s = re.sub(r"\(.*?\)", "", fold(s))
    s = re.sub(r"^(di tich|khu di tich|quan the di tich|quan the|khu luu niem|khu tuong niem)\s+", "", s)
    return re.sub(r"[^a-z0-9 ]+", " ", s).split()


def same_name(a, b):
    """Same place name: one folded word list contains the other (at least two words)."""
    A, B = norm_name(a), norm_name(b)
    if len(A) < 2 or len(B) < 2:
        return A == B and bool(A)
    s, t = (A, B) if len(A) <= len(B) else (B, A)
    return any(t[i:i + len(s)] == s for i in range(len(t) - len(s) + 1))


# --- the OSM extract ---------------------------------------------------------------------------------------------------
MASONRY = {"stone", "brick", "laterite", "concrete", "granite", "masonry"}  # a wall's material: else an earthen rampart
KEEP_TAGS = ("name", "name:en", "name:vi", "wikidata", "wikipedia", "building", "building:part", "height", "min_height",
             "building:levels", "building:min_level", "roof:shape", "roof:height", "roof:levels", "roof:colour",
             "roof:material", "building:colour", "building:material", "historic", "amenity", "tourism", "man_made",
             "religion", "denomination", "heritage", "start_date", "architect", "bridge:structure", "layer",
             "highway", "bridge", "natural", "water", "leisure", "tower:type", "tower:construction")
ROAD_CLS = {"motorway": 0, "trunk": 0, "motorway_link": 0, "trunk_link": 0, "primary": 1, "primary_link": 1,
            "secondary": 2, "secondary_link": 2, "tertiary": 3, "tertiary_link": 3, "residential": 4,
            "unclassified": 4, "living_street": 4, "pedestrian": 5}  # = game_city.ROAD_CLS (what the scenes draw)


def scenes():
    m = json.loads((ROOT / "web/data/game/manifest.json").read_text())
    out = []
    for c in m["cities"]:
        ky = R_M * math.pi / 180
        out.append(dict(id=c["id"], name=c["name"], lat=c["lat"], lon=c["lon"], half_m=c["half_m"],
                        state=c["state_abbr"], ky=ky, kx=ky * math.cos(math.radians(c["lat"])), bounds=c["bounds"]))
    return out


def notable(t):
    """Read filter of the extract (wide; structural() narrows it)."""
    if t.get("wikidata") or t.get("wikipedia"):
        return True
    if not t.get("name"):
        return False
    return any(t.get(k) and (v is None or t[k] in v) for k, v in STRUCT_TAGS.items() if k not in ("wikidata",))


def structural(t, line=False):
    """A named built thing: a structural tag (STRUCT_TAGS), or any building with a Wikidata / Wikipedia tag. A way that
    is a road (a highway with bridge=yes) counts only when its name starts with "Cầu" (else the bridge carries the
    street's name, often of a person or a date)."""
    name = t.get("name:vi") or t.get("name")
    if not name:
        return False
    if t.get("highway"):
        return bool(t.get("bridge")) and fold(name).startswith("cau ")
    if any(t.get(k) and (v is None or t[k] in v) for k, v in STRUCT_TAGS.items() if k not in ("wikidata",)):
        return True
    return t.get("building", "no") != "no" and bool(t.get("wikidata") or t.get("wikipedia"))


def read_osm(sc, extra=False):
    """One pass over the extract → per scene id: features (notable areas/ways/nodes with tags and lon/lat rings),
    buildings (every building / building:part outline with height tags) and roads ([cls, ring]); with extra, also rail
    (railway=rail without a service tag) and water (natural=water / waterway=riverbank outer rings, waterway=river|canal
    lines) as lon/lat lines."""
    import osmium
    out = {s["id"]: dict(features=[], buildings=[], roads=[], rail=[], water=[], walls=[]) for s in sc}
    boxes = [(s["id"],) + tuple(s["bounds"]) for s in sc]

    def where(ll):
        hit = set()
        for lon, lat in ll:
            for sid, a, b, c, d in boxes:
                if a <= lon <= c and b <= lat <= d:
                    hit.add(sid)
        return hit

    keys = ("building", "building:part", "highway", "historic", "amenity", "tourism", "man_made", "wikidata",
            "wikipedia") + (("railway", "waterway", "natural", "barrier") if extra else ())
    akeys = ("building", "building:part", "historic", "amenity", "tourism", "man_made", "wikidata") + (
        ("waterway", "natural") if extra else ())
    fp = (osmium.FileProcessor(str(PBF)).with_locations()
          .with_areas(osmium.filter.KeyFilter(*akeys))
          .with_filter(osmium.filter.KeyFilter(*keys)))
    for o in fp:
        t = o.tags
        wet = extra and (t.get("natural") == "water" or t.get("waterway") == "riverbank")
        tags = {k: t.get(k) for k in KEEP_TAGS if t.get(k) is not None}
        if o.is_node():
            if not notable(tags):
                continue
            ll = [(o.location.lon, o.location.lat)]
            for sid in where(ll):
                out[sid]["features"].append(dict(osm=f"node/{o.id}", tags=tags, ring=None, pt=ll[0]))
            continue
        if o.is_area():
            rings = [[(n.lon, n.lat) for n in r if n.location.valid()] for r in o.outer_rings()]
            rings = [r[:-1] if r and r[0] == r[-1] else r for r in rings if len(r) >= 4]
            if not rings:
                continue
            if wet:
                for r in rings:
                    for sid in where(r):
                        out[sid]["water"].append(r + r[:1])
            ring = max(rings, key=lambda r: abs(ring_area([(x * 1e5, y * 1e5) for x, y in r])))
            sids = where(ring)
            if not sids:
                continue
            ref = f"{'way' if o.from_way() else 'relation'}/{o.orig_id()}"
            for sid in sids:
                if tags.get("building", "no") != "no" or tags.get("building:part"):
                    out[sid]["buildings"].append(dict(osm=ref, tags=tags, ring=ring))
                if notable(tags):
                    out[sid]["features"].append(dict(osm=ref, tags=tags, ring=ring, pt=None))
            continue
        if not o.is_way():
            continue
        hw = tags.get("highway")
        ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(ll) < 2:
            continue
        closed = ll[0] == ll[-1]
        sids = where(ll)
        if extra:
            for sid in sids:
                if t.get("railway") == "rail" and not t.get("service"):
                    out[sid]["rail"].append(ll)
                if t.get("waterway") in ("river", "canal"):
                    out[sid]["water"].append(ll)
                if t.get("barrier") == "city_wall" or t.get("historic") == "citywalls":  # ramparts and city walls
                    out[sid]["walls"].append([1 if t.get("material", t.get("wall", "")) in MASONRY else 0, ll])
        for sid in sids:
            if hw in ROAD_CLS and not closed:
                out[sid]["roads"].append([ROAD_CLS[hw], ll])
            if not closed and notable(tags) and tags.get("man_made") == "bridge" or (not closed and tags.get("wikidata")
                                                                                       and not hw):
                out[sid]["features"].append(dict(osm=f"way/{o.id}", tags=tags, ring=None, line=ll, pt=None))
            if hw and tags.get("bridge") and tags.get("name") and not closed:  # named bridges drawn only as a road
                out[sid]["features"].append(dict(osm=f"way/{o.id}", tags=tags, ring=None, line=ll, pt=None))
    return out


def osm(sc, refresh=False):
    """read_osm, cached in data/interim/game_landmarks/osm.json.gz (delete it after a new extract)."""
    p = CACHE / "osm.json.gz"
    if p.exists() and not refresh:
        return json.loads(gzip.decompress(p.read_bytes()))
    t0 = time.time()
    d = read_osm(sc)
    CACHE.mkdir(parents=True, exist_ok=True)
    p.write_bytes(gzip.compress(json.dumps(d, ensure_ascii=False).encode(), 6))
    print(f"    read OSM in {time.time() - t0:.0f} s")
    return d


def site_boxes(rows, proj, sc):
    """Read boxes: a SITE_M box (a pseudo scene in the atlas map frame) around the list point of each tier A/B row
    outside the scene squares; for a scene row with an outline, its extent plus NEAR_M (frame = its scene)."""
    out, by = [], {s["id"]: s for s in sc}
    ky = R_M * math.pi / 180
    for r in rows:
        if r["tier"] not in "AB":
            continue
        if not r["scene"]:
            dy = SITE_M / ky
            dx = dy / math.cos(math.radians(r["lat"]))
            out.append(dict(id=r["id"], lon=r["lon"], lat=r["lat"], half_m=SITE_M, proj=proj, m=proj(r["lon"], r["lat"]),
                            bounds=[r["lon"] - dx, r["lat"] - dy, r["lon"] + dx, r["lat"] + dy]))
            continue
        if "x" not in r:
            continue
        s, xy = by[r["scene"]], extent(r)
        out.append(dict(id=r["id"], frame=s["id"], lon=s["lon"], lat=s["lat"], bounds=[
            s["lon"] + (xy[0] - NEAR_M) / s["kx"], s["lat"] + (xy[1] - NEAR_M) / s["ky"],
            s["lon"] + (xy[2] + NEAR_M) / s["kx"], s["lat"] + (xy[3] + NEAR_M) / s["ky"]]))
    return out


def extent(r):
    """(x0, y0, x1, y1) of a row's outline, parts and lines (its x, y when it has none)."""
    f = (r.get("ring") or []) + [v for p in r.get("parts") or [] for v in p[6:]] + [v for ln in r.get("lines") or []
                                                                                    for v in ln]
    for m in r.get("models") or []:  # (a site's kit models, 100 m around their anchors)
        if m.get("map") and r.get("map"):
            mx, my = (m["map"][0] - r["map"][0]) * M_UNIT, (r["map"][1] - m["map"][1]) * M_UNIT
            f += [mx - 100, my - 100, mx + 100, my + 100]
    xs, ys = f[0::2] or [r["x"]], f[1::2] or [r["y"]]
    return min(xs), min(ys), max(xs), max(ys)


def osm_sites(boxes):
    """read_osm(extra) of the site boxes, cached in data/interim/game_landmarks/osm_sites.json.gz for the same boxes."""
    p, key = CACHE / "osm_sites.json.gz", ["v2"] + sorted([b["id"], round(b["lon"], 5), round(b["lat"], 5)] for b in boxes)
    if p.exists():
        d = json.loads(gzip.decompress(p.read_bytes()))
        if d["key"] == key:
            return d["osm"]
    t0 = time.time()
    d = read_osm(boxes, extra=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    p.write_bytes(gzip.compress(json.dumps(dict(key=key, osm=d), ensure_ascii=False).encode(), 6))
    print(f"    read OSM (sites) in {time.time() - t0:.0f} s")
    return d


# --- Wikidata / Wikipedia (cached in data/raw/game_landmarks_wd/) ------------------------------------------------------
WD_PROPS = {"P2048": "height_m", "P2049": "width_m", "P2043": "length_m", "P2046": "area", "P571": "inception",
            "P1435": "heritage", "P149": "style", "P84": "architect", "P625": "coord"}


def _get(url):
    req = urllib.request.Request(url, headers=UA)
    for k in range(7):
        try:
            time.sleep(1.0)  # polite: one request a second
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001 (retry, then give up loudly)
            if k == 6:
                raise
            ra = getattr(e, "headers", None) and e.headers.get("Retry-After")
            time.sleep(int(ra) if ra and ra.isdigit() else 5 * (k + 1))


def _cached(name, keys, fetch_batch, batch=50):
    """{key: value} for keys, from data/raw/game_landmarks_wd/<name>.json, fetching the missing ones in batches."""
    import datetime as dt
    WD_DIR.mkdir(parents=True, exist_ok=True)
    p = WD_DIR / f"{name}.json"
    have = json.loads(p.read_text()) if p.exists() else {"retrieved": dt.date.today().isoformat(), "items": {}}
    miss = sorted({k for k in keys if k not in have["items"]})
    for i in range(0, len(miss), batch):
        part = miss[i:i + batch]
        got = fetch_batch(part)
        for k in part:
            have["items"][k] = got.get(k)
        p.write_text(json.dumps(have, ensure_ascii=False, indent=0))
    return have


def wd_entities(qids):
    """{Q: {sitelinks, label_vi, label_en, height_m…}} (Wikidata wbgetentities)."""
    def batch(part):
        u = ("https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=sitelinks|labels|claims"
             "&languages=vi|en&ids=" + "|".join(part))
        ents = _get(u).get("entities", {})
        out = {}
        for q, e in ents.items():
            if "missing" in e:
                continue
            q2 = e.get("id", q)
            r = dict(sitelinks=len([k for k in e.get("sitelinks", {}) if k.endswith("wiki") and k != "commonswiki"]),
                     label_vi=e.get("labels", {}).get("vi", {}).get("value"),
                     label_en=e.get("labels", {}).get("en", {}).get("value"),
                     vi_title=e.get("sitelinks", {}).get("viwiki", {}).get("title"),
                     en_title=e.get("sitelinks", {}).get("enwiki", {}).get("title"))
            for pid, key in WD_PROPS.items():
                for c in e.get("claims", {}).get(pid, [])[:1]:
                    v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
                    if isinstance(v, dict) and "amount" in v:
                        unit = v.get("unit", "").rsplit("/", 1)[-1]
                        r[key] = [float(v["amount"]), unit]
                    elif isinstance(v, dict) and "time" in v:
                        r[key] = v["time"][1:5]
                    elif isinstance(v, dict) and "latitude" in v:
                        r[key] = [v["longitude"], v["latitude"]]
                    elif isinstance(v, dict) and "id" in v:
                        r[key] = v["id"]
            out[q] = r
            if q2 != q:
                out[q2] = r
        return out
    return _cached("entities", qids, batch)["items"]


def vi_titles(titles):
    """{vi.wikipedia title: Q id or None} (pageprops.wikibase_item, redirects followed)."""
    def batch(part):
        u = ("https://vi.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageprops&ppprop=wikibase_item"
             "&titles=" + urllib.parse.quote("|".join(part)))
        q = _get(u).get("query", {})
        back = {}
        for m in q.get("normalized", []) + q.get("redirects", []):
            back.setdefault(m["to"], []).append(m["from"])
        out = {}
        for pg in q.get("pages", {}).values():
            item = pg.get("pageprops", {}).get("wikibase_item")
            t = pg.get("title")
            for name in [t] + back.get(t, []) + [f for x in back.get(t, []) for f in back.get(x, [])]:
                out[name] = item
        return out
    return _cached("vi_titles", titles, batch)["items"]


# --- candidates --------------------------------------------------------------------------------------------------------
def _ll(proj, x, y):
    return proj.inverse(x, y)


def national(proj):
    """Candidates from the atlas's own lists → [dict(name, name_en, wd, title, lon, lat, state, flags, from)]."""
    D = lambda f: json.loads((ROOT / "web/data" / f).read_text())  # noqa: E731
    out = []
    w = D("wonders.json")
    for x in w["wonders"]:
        if x["rule"] not in ("world_heritage", "landmark") or x["kind"] in NAT_KINDS:
            continue
        lon, lat = _ll(proj, x["x"], x["y"])
        q = x["id"].split("-", 1)[1]
        out.append(dict(name=x["name"], name_en=x.get("name_en"), wd=q if q.startswith("Q") else None, lon=lon, lat=lat,
                        state=x.get("state"), flags=["world_heritage" if x["rule"] == "world_heritage" else "wonder"],
                        src=f"wonders.json {x['id']}", whc=None if q.startswith("Q") else q))
    r = D("relics.json")
    st = r["states"]
    for row in r["relics"]:
        x, y, name, s, year, cat, art, _ = row
        lon, lat = _ll(proj, x, y)
        out.append(dict(name=name, wd=None, title=art, lon=lon, lat=lat, state=st[s], flags=["special_relic"],
                        src=f"relics.json ({year}, {cat})"))
    s = D("sacred.json")
    st = s["states"]
    for key in ("cham_towers", "flag_towers", "old_houses", "tombs"):
        for row in s[key]:
            if key == "tombs" and not row[4]:
                continue
            lon, lat = _ll(proj, row[0], row[1])
            out.append(dict(name=row[2], wd=None, title=row[2], lon=lon, lat=lat, state=st[row[3]], flags=["sacred"],
                            src=f"sacred.json {key}"))
    for it in D("regions.json")["items"]:
        if it["cat"] != "architecture":
            continue
        t = urllib.parse.unquote(it.get("source", "").split("/wiki/")[-1]).replace("_", " ") if "vi.wikipedia" in \
            it.get("source", "") else None
        out.append(dict(name=it["vi"], name_en=it.get("en"), wd=None, title=t, lon=it["lon"], lat=it["lat"], state=None,
                        flags=["region_architecture"], src=f"regions.json {it['id']}"))
    for a in D("game/culture.json")["architecture"]:
        for e in a["examples"]:
            if e.get("at"):
                out.append(dict(name=e["vi"], wd=e.get("wd"), lon=e["at"]["lon"], lat=e["at"]["lat"],
                                state=e["at"]["state"], flags=["culture"], src=f"culture.json {a['id']}"))
    for p in D("game/passport.json")["stamps"]:
        if p["rule"] in ("national_park", "research_university"):
            continue
        q = p["stamp"].split(":", 1)[1].split("-", 1)[-1]
        out.append(dict(name=p["name"], name_en=p.get("name_en"), wd=q if re.match(r"^Q\d+$", q) else None,
                        lon=p["lon"], lat=p["lat"], state=p["state_abbr"], flags=["passport"], src=f"passport {p['stamp']}",
                        whc=q if q.isdigit() else None))
    for name, en, q, lon, lat, st in CURATED:
        out.append(dict(name=name, name_en=en, wd=q, lon=lon, lat=lat, state=st, flags=["curated"], src="curated"))
    return out


def merge_candidates(cands):
    """Same Wikidata item, same WHC ref, or the same name within 2 km → one candidate (flags and sources united)."""
    out = []
    for c in cands:
        hit = None
        for o in out:
            if (c.get("wd") and c["wd"] == o.get("wd")) or (c.get("whc") and c["whc"] == o.get("whc")) or (
                    same_name(c["name"], o["name"]) and _dist(c, o) < (20000 if norm_name(c["name"]) == norm_name(
                        o["name"]) else 2000) and not (c.get("wd") and o.get("wd"))):
                hit = o
                break
        if hit is None:
            c = dict(c, flags=list(c["flags"]), srcs=[c.pop("src")])
            out.append(c)
            continue
        hit["flags"] = sorted(set(hit["flags"]) | set(c["flags"]))
        hit["srcs"].append(c["src"])
        for k in ("wd", "title", "name_en", "whc", "state"):
            if not hit.get(k) and c.get(k):
                hit[k] = c[k]
    return out


def _dist(a, b):
    ky = R_M * math.pi / 180
    return math.hypot((a["lon"] - b["lon"]) * ky * math.cos(math.radians(a["lat"])), (a["lat"] - b["lat"]) * ky)


# --- types (the parametric templates; also the worship rules of sacred.json) -------------------------------------------
CHAMPA = {"QTR", "HUE", "DNA", "QNG", "GLA", "DLA", "KHO", "LDO"}
TYPE_NAMES = [  # (template, name regex on the folded name)
    ("khmer", r"^(chua|wat|vat)\b.*\b(khmer|kh'mer)|\bsomrong|\bxiem can\b|\bang\b|\bchua doi\b"),
    ("cham_tower", r"^(thap|po )\b.*\b(po|cham|ba|nhan|banh it|doi|duong long|hoa lai|my son|cham)\b|^thap ba ponagar"),
    ("flag_tower", r"^cot co\b"),
    ("tower", r"^(hai dang|nha gian)\b"),
    ("church", r"^(nha tho|giao xu|giao ho|nha nguyen|dan vien|thanh duong(?! hoi giao)|hoi thanh|vuong cung thanh duong|"
               r"cathedral|church)"),
    ("caodai", r"^(thanh that|toa thanh|dien tho phat mau)"),
    ("mosque", r"^(thanh duong hoi giao|masjid|mosque)"),
    ("hindu", r"^(den|chua) (sri|mariamman|subramaniam|thandayuthapani)"),
    ("chinese", r"^(hoi quan|mieu quan|chua ba thien hau|chua ong|ong bon)"),
    ("dinh", r"^dinh (lang |than )?(?!doc lap|thong nhat|norodom|bao dai|toan quyen|xa tay|tinh truong)"),
    ("citadel", r"^(co loa\b|di tich thanh co loa|thanh co loa|thanh nha ho|thanh co\b|thanh luy\b|luy )"),
    ("palace", r"^(cung |dien |hoang thanh|kinh thanh|dai noi|ngo mon|doan mon|hien lam cac|the mieu)"),
    ("tomb", r"^(lang |mo |lăng )"),
    ("pagoda", r"^(chua|tinh xa|thien vien|tu vien|niem phat duong|am )"),
    ("temple", r"^(den|mieu|mieu|phu |van mieu|van thanh|van chi|nha tho ho|tu duong|lang ong)"),
    ("bridge", r"^(cau)\b"),
    ("market", r"^(cho)\b"),
    ("monument", r"^(tuong|bia|dai tuong niem|dai liet si|dai chien thang|tuong dai|dai)\b"),
    ("colonial", r"^(nha hat|buu dien|bao tang|tru so|toa thi chinh|ga |khach san|bac bo phu|phu toan quyen|toa an)"),
]
TYPE_RE = [(t, re.compile(r)) for t, r in TYPE_NAMES]


def template(name, tags, state=None):
    n = fold(name)
    h = height_of(tags)
    if h and h >= 60:
        return "tower_modern"
    if tags.get("denomination") == "theravada":
        return "khmer"
    if tags.get("religion") == "hindu" and state in CHAMPA and n.startswith("thap"):
        return "cham_tower"
    for t, r in TYPE_RE:
        if r.search(n):
            if t == "cham_tower" and state not in CHAMPA:
                continue
            return t
    rel = tags.get("religion")
    if rel == "christian":
        return "church"
    if rel == "buddhist":
        return "pagoda"
    if rel == "caodaism":
        return "caodai"
    if rel == "muslim":
        return "mosque"
    if rel == "hindu":
        return "hindu"
    if tags.get("man_made") == "bridge" or tags.get("bridge"):
        return "bridge"
    if tags.get("man_made") in ("tower", "lighthouse", "flagpole", "obelisk"):
        return "tower"
    if tags.get("amenity") == "marketplace":
        return "market"
    if tags.get("historic") in ("monument", "memorial") or tags.get("memorial"):
        return "monument"
    if tags.get("historic") == "tomb":
        return "tomb"
    if tags.get("historic") in ("city_gate", "castle", "fort", "palace", "citywalls"):
        return "palace"
    sd = re.match(r"\d{4}", tags.get("start_date", ""))
    if sd and int(sd.group()) < 1955:
        return "colonial"
    return "civic"


def height_of(tags):
    """OSM height (m) or building:levels × 3.2 m, else None."""
    m = re.match(r"^\s*(\d+(?:\.\d+)?)\s*(m)?\s*$", tags.get("height", "") or "")
    if m:
        return float(m.group(1))
    m = re.match(r"^\s*(\d+(?:\.\d+)?)\s*$", tags.get("building:levels", "") or "")
    return float(m.group(1)) * 3.2 if m else None


# --- per scene ---------------------------------------------------------------------------------------------------------
def local(s, lon, lat):
    if s.get("proj"):  # a site (a place outside the scene squares): metres of the atlas map frame around its point
        mx, my = s["proj"](lon, lat)
        return (mx - s["m"][0]) * M_UNIT, (s["m"][1] - my) * M_UNIT
    return (lon - s["lon"]) * s["kx"], (lat - s["lat"]) * s["ky"]


def in_square(s, x, y):
    return abs(x) <= s["half_m"] and abs(y) <= s["half_m"]


def scene_items(s, raw, keep=frozenset()):
    """OSM in one scene → [dict(name, tags, osm, ring (local m) or None, x, y, parts)] notable features, with the
    building outlines that make them (the feature's own outline when it is a building, else every building whose
    vertex mean is inside its outline, else the building holding its point, else the nearest within 15 m)."""
    L = lambda ll: [local(s, lon, lat) for lon, lat in ll]  # noqa: E731
    blds = []
    for b in raw["buildings"]:
        r = L(b["ring"])
        blds.append(dict(osm=b["osm"], tags=b["tags"], ring=r, c=centroid(r),
                         part=bool(b["tags"].get("building:part")) and b["tags"].get("building", "no") == "no"))
    grid = {}
    for i, b in enumerate(blds):
        grid.setdefault((int(b["c"][0] // 100), int(b["c"][1] // 100)), []).append(i)

    def near(x, y, r=1):
        gx, gy = int(x // 100), int(y // 100)
        for i in range(gx - r, gx + r + 1):
            for j in range(gy - r, gy + r + 1):
                yield from (blds[k] for k in grid.get((i, j), ()))

    out = []
    for f in raw["features"]:
        t = f["tags"]
        name = t.get("name:vi") or t.get("name")
        if not structural(t) and t.get("wikidata") not in keep:  # (keep: a site's own Wikidata item, whatever its tags)
            continue
        if f.get("ring"):
            ring = L(f["ring"])
            x, y = centroid(ring)
        elif f.get("line"):
            line = L(f["line"])
            ring, (x, y) = None, line[len(line) // 2]
        else:
            ring, line = None, None
            x, y = local(s, *f["pt"])
        if not in_square(s, x, y):
            continue
        parts = []
        if ring and (t.get("building", "no") != "no"):
            x0, x1 = min(p[0] for p in ring), max(p[0] for p in ring)
            r_ = max(1, int((x1 - x0) // 200) + 1)
            # Simple 3D Buildings: an outline with building:part ways inside is drawn by its parts only
            parts = [b for b in near(x, y, r_) if b["part"] and inside(ring, *b["c"])] or [dict(osm=f["osm"], tags=t,
                                                                                                 ring=ring)]
        elif ring:
            if abs(ring_area(ring)) < 60_000:  # a compound up to 6 ha: its buildings
                x0, x1 = min(p[0] for p in ring), max(p[0] for p in ring)
                r_ = max(1, int((x1 - x0) // 200) + 1)
                parts = [b for b in near(x, y, r_) if inside(ring, *b["c"])]
        elif not f.get("line"):
            hold = [b for b in near(x, y) if not b["part"] and inside(b["ring"], x, y)]
            if not hold:
                d = [(math.dist(b["c"], (x, y)), b) for b in near(x, y) if not b["part"]]
                d = [p for p in d if p[0] < 15]
                hold = [min(d, key=lambda p: p[0])[1]] if d else []
            if hold:
                b = min(hold, key=lambda b: abs(ring_area(b["ring"])))
                parts = [p for p in near(x, y) if p["part"] and inside(b["ring"], *p["c"])] or [b]
            elif t.get("wikidata") == "Q3096348":  # Ga Đà Lạt node sits beside the station hall way
                st = [(math.dist(b["c"], (x, y)), b) for b in near(x, y, 2)
                      if not b["part"] and b["tags"].get("building") == "train_station"]
                if st:
                    b = min(st, key=lambda p: p[0])[1]
                    ring, (x, y), parts = b["ring"], b["c"], [b]
        out.append(dict(name=name, name_en=t.get("name:en"), tags=t, osm=f["osm"], ring=ring, x=x, y=y, parts=parts,
                        line=line if f.get("line") else None,
                        wd=t.get("wikidata") if re.match(r"^Q\d+$", t.get("wikidata", "")) else None,
                        wp=t.get("wikipedia")))
    # one entry per place: the same Wikidata item, or the same name within 100 m (the outline wins over a point)
    out.sort(key=lambda o: (o["ring"] is None, o["line"] is not None, -len(o["parts"])))
    keep = []
    for o in out:
        if any((o["wd"] and o["wd"] == k["wd"]) or (fold(o["name"]) == fold(k["name"]) and math.hypot(
                o["x"] - k["x"], o["y"] - k["y"]) < 100) for k in keep):
            continue
        keep.append(o)
    return keep, blds


def merge_same_item(items):
    """Features of one scene with the same Wikidata item are one place: the bridge ways of one bridge become its lines
    (longest first); otherwise the feature with an outline and the most parts is kept."""
    by, out = {}, []
    for o in items:
        o["lines"] = [o["line"]] if o.get("line") else []
        if o["wd"] and o["wd"] in by:
            k = by[o["wd"]]
            if o["lines"] and (k["lines"] or not k["parts"]):
                k["lines"] += o["lines"]
                continue
            if (o["ring"] is not None, len(o["parts"])) > (k["ring"] is not None, len(k["parts"])):
                o["lines"] = k["lines"] + o["lines"]
                out[out.index(k)] = o
                by[o["wd"]] = o
            continue
        if o["wd"]:
            by[o["wd"]] = o
        out.append(o)
    for o in out:
        o["lines"].sort(key=lambda ln: -sum(math.dist(a, b) for a, b in zip(ln, ln[1:])))
        o["line"] = o["lines"][0] if o["lines"] else None
    return out


# --- the registry ------------------------------------------------------------------------------------------------------
def r1(v):
    return round(v, 1)


def flat_ring(r):
    return [r1(v) for p in r for v in p]


def part_row(b):
    """[h_m or 0, min_h_m, roof shape or '', roof h or 0, colour or '', roof colour or '', x0, y0, …]"""
    t = b["tags"]
    rh = re.match(r"^\s*(\d+(?:\.\d+)?)", t.get("roof:height", "") or "")
    mh = re.match(r"^\s*(\d+(?:\.\d+)?)", t.get("min_height", "") or "")
    return [r1(height_of(t) or 0), r1(float(mh.group(1)) if mh else 0), t.get("roof:shape", ""),
            r1(float(rh.group(1)) if rh else 0), t.get("building:colour", ""), t.get("roof:colour", "")] + flat_ring(b["ring"])


def geom_fields(o, dx=0.0, dy=0.0):
    """A feature's placement fields (x, y, osm, ring, lines, parts, tags, axis), its coordinates less dx, dy."""
    rel = lambda pts: [(x - dx, y - dy) for x, y in pts]  # noqa: E731
    ring, lines = rel(o["ring"]) if o["ring"] else None, [rel(ln) for ln in o["lines"]]
    parts = [dict(b, ring=rel(b["ring"])) for b in o["parts"][:60]]
    f = dict(x=r1(o["x"] - dx), y=r1(o["y"] - dy), osm=o["osm"], ring=flat_ring(ring) if ring else None,
             lines=[flat_ring(ln) for ln in lines] or None, parts=[part_row(b) for b in parts],
             tags={k: v for k, v in o["tags"].items() if k in ("height", "building:levels", "roof:shape", "roof:colour",
                                                               "building:colour", "building:material", "start_date",
                                                               "denomination", "religion", "historic", "man_made",
                                                               "amenity", "tourism", "building")})
    ref = ring or (sum(lines, []) if lines else None) or (parts[0]["ring"] if parts else None)
    if ref and len(ref) > 2:
        ax, L, W = main_axis(ref)
        f["axis"] = [round(math.degrees(ax), 1), r1(L), r1(W)]
    return f


def seg_in_box(a, b, box):
    x0, y0, x1, y1 = box
    if any(x0 <= p[0] <= x1 and y0 <= p[1] <= y1 for p in (a, b)):
        return True
    c = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return any(segs_cross(a, b, c[i - 1], c[i]) for i in range(4))


def clip_runs(line, box):
    """The runs of a polyline whose segments touch a box (x0, y0, x1, y1)."""
    runs, cur = [], []
    for a, b in zip(line, line[1:]):
        if seg_in_box(a, b, box):
            cur = cur or [a]
            cur.append(b)
        elif cur:
            runs.append(cur)
            cur = []
    return runs + [cur] if cur else runs


def place_sites(rows, proj, sc):
    """Tier A/B rows outside the scene squares: the OSM feature with the row's Wikidata item (else the same name within
    1 km of the list point, nearest first, no longer than the list's name) in a SITE_M box gives map (atlas map units
    of its centroid), x = y = 0 and the outline, lines and parts in metres around it (x east, y north, map-aligned);
    each of its kit models (models: [{asset, osm, lon, lat, front}], tools/blender/vnkit_lm.py anchor()) gets map too.
    Every tier A/B row with a place: near = the main roads (cls ≤ 3), rail and water (outlines, river lines) of OSM
    within NEAR_M of it, in its frame (the placement check, tests/test_game_landmarks.py)."""
    boxes = site_boxes(rows, proj, sc)
    if not boxes:
        return
    raw, by, scn = osm_sites(boxes), {r["id"]: r for r in rows}, {s["id"]: s for s in sc}
    for r in rows:
        for m in r.get("models") or []:
            m["map"] = [round(v, 5) for v in proj(m["lon"], m["lat"])]
    for b in boxes:
        r = by[b["id"]]
        if b.get("frame"):  # a scene row: its scene's frame
            s = scn[b["frame"]]
            L = lambda ll, s=s: [local(s, *p) for p in ll]  # noqa: E731
        else:
            items = merge_same_item(scene_items(b, raw[b["id"]], {r["wd"]} if r["wd"] else frozenset())[0])
            # (a name match: the OSM name no longer than the list's, so "Công an phường Văn Miếu …" is not Văn Miếu)
            hit = [o for o in items if r["wd"] and o["wd"] == r["wd"]] or sorted(
                (o for o in items if same_name(r["name"], o["name"]) and len(norm_name(o["name"])) <= len(norm_name(
                    r["name"])) and math.hypot(o["x"], o["y"]) < 1000),
                key=lambda o: (o["ring"] is None and not o["lines"], math.hypot(o["x"], o["y"])))
            if not hit:
                if not r.get("models"):
                    continue
                m0 = r["models"][0]  # (no OSM feature of its own: its models stand at their anchors)
                o = dict(x=(m0["map"][0] - b["m"][0]) * M_UNIT, y=(b["m"][1] - m0["map"][1]) * M_UNIT, ring=None,
                         lines=[], parts=[], osm=m0["osm"], tags={})
            else:
                o = hit[0]
            if not o["ring"] and not o["lines"] and o["parts"] and not inside(o["parts"][0]["ring"], o["x"], o["y"]):
                o["parts"] = []  # (a point names a place, not the nearest house: only a building holding it is the place)
            f = geom_fields(o, o["x"], o["y"])
            r["template"] = template(r["name"], o["tags"], r["state"])
            r.update(map=[round(b["m"][0] + o["x"] / M_UNIT, 5), round(b["m"][1] - o["y"] / M_UNIT, 5)], **f)
            r["sources"] = [f"OSM {o['osm']}"] + r["sources"]
            r["status"] = "modelled" if r["asset"] else "parametric" if f["parts"] or f["lines"] else "pending"
            L = lambda ll, o=o, b=b: [(x - o["x"], y - o["y"]) for x, y in (local(b, *p) for p in ll)]  # noqa: E731
        x0, y0, x1, y1 = extent(r)
        box = (x0 - NEAR_M, y0 - NEAR_M, x1 + NEAR_M, y1 + NEAR_M)
        rb = raw[b["id"]]
        near = dict(roads=[[c] + flat_ring(run) for c, ll in rb["roads"] if c <= 3 for run in clip_runs(L(ll), box)],
                    rail=[flat_ring(run) for ll in rb["rail"] for run in clip_runs(L(ll), box)],
                    water=[flat_ring(run) for ll in rb["water"] for run in clip_runs(L(ll), box)])
        r["near"] = {k: v for k, v in near.items() if v}
        wb = (x0 - 20, y0 - 20, x1 + 20, y1 + 20)  # ramparts / city walls of OSM on its extent: [masonry 1 | earth 0, x0, y0, …]
        walls = [[k] + flat_ring(run) for k, ll in rb.get("walls", []) for run in clip_runs(L(ll), wb)]
        if walls and r["template"] != "bridge":  # (a bridge passing an old wall does not own it)
            r["walls"] = walls
            if r["status"] == "pending":
                r["status"] = "parametric"


def placement_issues(r, roads, rail, water, model=None):
    """Where a tier A/B row stands, checked: its x, y within 5 m of its outline's area centroid; no part (and no kit
    model's body, kit.json foot, its middle within 5 m of its outline's and parts'; else its footprint rectangle, kit.json
    min/size, whose centre must also be within 5 m of x, y) on a main road (cls ≤ 3) or
    a rail line (2 m either side of the centre line) or across a shore (a water outline or river line crossing it; a
    place on an islet stands inside the lake's outline without crossing it; ponds inside the place's own outline, or
    `grounds` for a model at its own anchor, do not count). roads [(cls, [(x, y)…])], rail and water
    [[(x, y)…]] in the row's frame. Bridges stand on roads and over water: only the centroid rule. → [problems]."""
    P = lambda f: [(f[i], f[i + 1]) for i in range(0, len(f) - 1, 2)]  # noqa: E731

    def cuts(a, b, c, d):  # a proper crossing (a pond or pool that only touches the outline, sharing its vertices or
        o = lambda p, q, t: (q[0] - p[0]) * (t[1] - p[1]) - (q[1] - p[1]) * (t[0] - p[0])  # noqa: E731
        return o(a, b, c) * o(a, b, d) < -1e-6 and o(c, d, a) * o(c, d, b) < -1e-6  # edges, is not a shore across it)
    out = []
    if r.get("ring"):
        cx, cy = centroid(P(r["ring"]))
        if math.hypot(cx - r["x"], cy - r["y"]) > 5:
            out.append(f"x, y {math.hypot(cx - r['x'], cy - r['y']):.1f} m from the outline's centroid")
    if r["template"] == "bridge" or r.get("lines") or (r.get("tags") or {}).get("building") == "bridge":
        return out
    shapes = [P(p[6:]) for p in r.get("parts") or []]
    if model and model.get("foot"):  # (a tier-A model's body: its convex hull above the ground context, vnkit_lm.py)
        foot = [(r["x"] + x, r["y"] + y) for x, y in model["foot"]]
        refs = [q for q in ([q for p in r.get("parts") or [] for q in P(p[6:])], P(r["ring"]) if r.get("ring") else []) if q]
        if refs and not (model.get("landmark") or {}).get("site"):  # its middle (bounding box) against its buildings' or its
            # outline's (a site's outline may be its compound; a model that brings its islet, landmark.site, is wider)
            box = lambda q: ((min(p[0] for p in q) + max(p[0] for p in q)) / 2, (min(p[1] for p in q) + max(p[1] for p in q)) / 2)  # noqa: E731
            (ax, ay) = box(foot)
            d = min(math.hypot(ax - bx, ay - by) for bx, by in map(box, refs))
            if d > 5:
                out.append(f"model body {d:.1f} m off its outline")
        shapes.append(foot)
    elif model:
        (x0, _, z0), (sx, _, sz) = model["min"], model["size"]
        rect = [(r["x"] + x0, r["y"] - z0), (r["x"] + x0 + sx, r["y"] - z0), (r["x"] + x0 + sx, r["y"] - z0 - sz),
                (r["x"] + x0, r["y"] - z0 - sz)]
        d = math.hypot(x0 + sx / 2, z0 + sz / 2)
        if d > 5:
            out.append(f"model footprint centre {d:.1f} m from x, y")
        shapes.append(rect)
    own = r.get("grounds") or r.get("ring")  # (ponds inside the place's own grounds are not a shore across it)
    if own:
        own = P(own)
        water = [ln for ln in water if not all(inside(own, x, y) for x, y in ln)]
    for g in shapes:
        if any(c <= 3 and ring_hits_line(g, ln, 2.0) for c, ln in roads):
            out.append("on a main road")
        if any(ring_hits_line(g, ln, 2.0) for ln in rail):
            out.append("on a railway")
        if any(cuts(g[i - 1], g[i], a, b) for ln in water for a, b in zip(ln, ln[1:]) for i in range(len(g))):
            out.append("across a shore")
    return sorted(set(out))


def kit_models():
    """{(scene or None, wd or name): [(asset, landmark)]} from kit.json assets that carry a "landmark" key
    (tools/blender/vnkit_lm.py; scene None: a place outside the scenes, landmark carrying osm, lon, lat, front)."""
    import os
    from pathlib import Path
    p = Path(os.environ.get("VN_KIT_JSON", ROOT / "web/assets/game/kit.json"))
    kit = json.loads(p.read_text()) if p.exists() else {"assets": {}}
    out = {}
    for n, a in sorted(kit["assets"].items()):
        if a.get("landmark"):
            out.setdefault((a["landmark"]["scene"], a["landmark"]["key"]), []).append((n, a["landmark"]))
    return out


def build():
    if not PBF.exists():
        print(f"game_landmarks: {PBF.relative_to(ROOT)} is absent; skipped")
        return
    import datetime as dt
    proj = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)
    sc = scenes()
    raw = osm(sc)
    nat = merge_candidates(national(proj))
    per = {}
    for s in sc:
        per[s["id"]] = scene_items(s, raw[s["id"]])[0]
    # Wikidata ids: OSM tags, the lists, then vi.wikipedia titles (an article's item is kept only when its coordinate,
    # if any, is within 1 km of an OSM feature or 5 km of a list's point)
    titles = {c["title"] for c in nat if c.get("title") and not c.get("wd")}
    for items in per.values():
        for o in items:
            if not o["wd"]:
                wp = o["wp"] or ""
                titles.add(wp[3:] if wp.startswith("vi:") else o["name"])
    tq = vi_titles(sorted(t for t in titles if t))
    cand_q = {q for q in tq.values() if q}
    ents = wd_entities(sorted({c["wd"] for c in nat if c.get("wd")} | {o["wd"] for v in per.values() for o in v if o["wd"]}
                              | cand_q))

    def placed(q, lon, lat, max_m):
        """q when its item has a coordinate within max_m of lon, lat (an item with none is a person, a date, a
        company or a generic concept that OSM's tag or a plain name pointed to, not this place), else None."""
        e = ents.get(q) if q else None
        if not e or not e.get("coord"):
            return None
        return q if _dist(dict(lon=e["coord"][0], lat=e["coord"][1]), dict(lon=lon, lat=lat)) <= max_m else None

    def by_title(t, lon, lat, max_m):
        return placed(tq.get(t), lon, lat, max_m)
    for c in nat:
        if not c.get("wd") and c.get("title"):
            c["wd"] = by_title(c["title"], c["lon"], c["lat"], 5000)
    nat = merge_candidates([dict(c, src=" + ".join(c.pop("srcs"))) for c in nat])
    models = kit_models()
    country_wds = {c[2] for c in CURATED if c[2]}
    entries, used = [], set()
    for s in sc:
        items = per[s["id"]]
        for o in items:
            lon, lat = s["lon"] + o["x"] / s["kx"], s["lat"] + o["y"] / s["ky"]
            o["wd"] = placed(o["wd"], lon, lat, 1000)
            if not o["wd"]:
                wp = o["wp"] or ""
                o["wd"] = by_title(wp[3:] if wp.startswith("vi:") else o["name"], lon, lat, 1000)
        items = per[s["id"]] = [o for o in merge_same_item(items)
                                if not (s["id"] not in ("dn", "hcm", "hn") and o["wd"] in country_wds)]
        # a list item joins one feature: the one with its Wikidata item, else the nearest of the same name
        hits = {}
        for k, c in enumerate(nat):
            if abs(c["lat"] - s["lat"]) > 0.05 or abs(c["lon"] - s["lon"]) > 0.05:
                continue
            cx, cy = local(s, c["lon"], c["lat"])
            best = None
            for i, o in enumerate(items):
                d = math.hypot(cx - o["x"], cy - o["y"])
                if c.get("wd") and c["wd"] == o["wd"]:
                    score = -1.0
                elif same_name(c["name"], o["name"]) and d < MATCH_M and not (c.get("wd") and o["wd"]):
                    score = d + (0 if fold(c["name"]) == fold(o["name"]) else MATCH_M)
                else:
                    continue
                if best is None or score < best[0]:
                    best = (score, i)
            if best:
                hits.setdefault(best[1], []).append(k)
                used.add(k)
        for i, o in enumerate(items):
            flags, srcs = [], [f"OSM {o['osm']}"]
            for k in hits.get(i, []):
                flags += nat[k]["flags"]
                srcs.append(nat[k]["srcs"][0])
            e = ents.get(o["wd"]) or {}
            entries.append(dict(name=o["name"], name_en=o["name_en"] or e.get("label_en"), wd=o["wd"], sitelinks=e.get(
                "sitelinks", 0), flags=sorted(set(flags)), scene=s["id"], state=s["state"], o=o, srcs=srcs, e=e))
    for k, c in enumerate(nat):
        if k in used:
            continue
        e = ents.get(c.get("wd")) or {}
        sid = next((s["id"] for s in sc if in_square(s, *local(s, c["lon"], c["lat"]))), None)
        entries.append(dict(name=c["name"], name_en=c.get("name_en") or e.get("label_en"), wd=c.get("wd"),
                            sitelinks=e.get("sitelinks", 0), flags=c["flags"], scene=None, near_scene=sid,
                            state=c.get("state"), o=None, srcs=c["srcs"], e=e, lon=c["lon"], lat=c["lat"]))
    # structural only; scored, ranked
    reg = []
    for en in entries:
        if NOT_STRUCT.search(en["name"]):
            continue
        o = en["o"]
        tags = o["tags"] if o else {}
        en["template"] = template(en["name"], tags, en["state"])
        en["fame"] = fame(en["sitelinks"], en["flags"])
        if o is None and not en["flags"]:
            continue
        reg.append(en)
    reg.sort(key=lambda e: (-e["fame"], fold(e["name"])))
    # tiers: A = the top N nationally (one per Wikidata item) + scene landmarks with fame ≥ SCENE_A + modelled ones
    nat_rank, seen = {}, set()
    for en in reg:
        key = en["wd"] or en["name"]
        if key in seen:
            continue
        seen.add(key)
        nat_rank[id(en)] = len(nat_rank) + 1
    rows = []
    for en in reg:
        o = en["o"]
        key = en["wd"] or en["name"]
        mods = models.get((en["scene"], key), [])
        asset = mods[0][0] if mods else None
        rank = nat_rank.get(id(en))
        tier = "A" if asset or (rank and rank <= TOP_N) or (o and en["fame"] >= SCENE_A) else \
            "B" if o and en["fame"] >= SCENE_B and (o["parts"] or o["line"]) else "C"
        e = en["e"]
        rid = f"{en['scene'] or 'vn'}:{slug(key)}"
        if not en["wd"] and o:  # (unnamed in Wikidata: the OSM id keeps same-name places apart)
            rid += "-" + o["osm"].split("/")[1]
        row = dict(id=rid, name=en["name"], name_en=en["name_en"], wd=en["wd"],
                   sitelinks=en["sitelinks"], flags=en["flags"], fame=en["fame"], rank=rank, tier=tier,
                   template=en["template"], state=en["state"], scene=en["scene"], asset=asset,
                   status="modelled" if asset else "parametric" if tier in "AB" and o and (o["parts"] or o["line"])
                   else "pending" if tier == "A" else "listed",
                   facts={k: e[k] for k in ("height_m", "width_m", "length_m", "inception", "style") if e.get(k)},
                   sources=en["srcs"])
        if mods and not en["scene"]:  # outside the scenes: where each model stands (the country layer places them)
            row["models"] = [dict(asset=n, osm=m["osm"], lon=m["lon"], lat=m["lat"], front=m["front"]) for n, m in mods]
        if o and tier == "C":  # listed only: where it is, no geometry
            row.update(x=r1(o["x"]), y=r1(o["y"]), osm=o["osm"])
        elif o:
            row.update(geom_fields(o))
        else:
            row.update(lon=round(en["lon"], 5), lat=round(en["lat"], 5), near_scene=en.get("near_scene"))
        rows.append(row)
    place_sites(rows, proj, sc)
    ents_date = json.loads((WD_DIR / "entities.json").read_text())["retrieved"]
    stats = dict(entries=len(rows), by_tier={t: sum(r["tier"] == t for r in rows) for t in "ABC"},
                 in_scenes=sum(bool(r["scene"]) for r in rows),
                 by_status={k: sum(r["status"] == k for r in rows) for k in ("modelled", "parametric", "pending", "listed")},
                 by_template={})
    for r in rows:
        if r["tier"] in "AB":
            stats["by_template"][r["template"]] = stats["by_template"].get(r["template"], 0) + 1
    out = dict(
        version=1, built=dt.date.today().isoformat(), osm_date=OSM_DATE,
        sources=["h3_osm_vietnam", "game_landmarks_wd", "wikidata"],
        rules=dict(
            candidates="Built or structural places only (not national parks, bays, caves, mountains, universities, "
                       "parks, lakes, rivers, stations, hospitals): wonders.json World Heritage sites and curated "
                       "landmarks (natural ones left out), relics.json special national relics, sacred.json Cham towers, "
                       "flag towers, old houses and Huế royal tombs, regions.json architecture items, culture.json "
                       "architecture examples, passport stamps (not national parks or universities); plus every "
                       "OpenStreetMap feature in a role-play scene square that has a name and is tagged historic, "
                       "amenity=place_of_worship|marketplace|theatre|townhall|post_office, tourism=attraction|museum, "
                       "man_made=bridge|tower|lighthouse|flagpole|obelisk, a religious / civic / palace building type, "
                       "any building with a wikidata / wikipedia tag, or a road bridge whose name starts with Cầu.",
            merge="List items with the same Wikidata item or World Heritage ref, or the same folded name (at least two "
                  "words, one name inside the other) within 2 km (20 km when the folded names are equal), are one place. A list item joins the OSM feature of "
                  f"its scene with its Wikidata item, else the same name within {MATCH_M} m. In a scene, the same "
                  "Wikidata item or the same name within 100 m is one place (an outline wins over a point).",
            wikidata="Wikidata item: the list's own id, the OSM wikidata tag, else the item of the vi.wikipedia "
                     "article named by the OSM wikipedia tag, the list's article or the place's name; an item from OSM "
                     "or from an article title is kept only if it has a coordinate within 1 km (OSM feature) / 5 km "
                     "(list point) (an item without one is a person, a date, a company or a concept the tag or a plain "
                     "name pointed to).",
            fame=BONUS_TEXT.format(date=ents_date, **BONUS),
            tiers=f"A (hand-modelled from measured facts): the top {TOP_N} places nationally by fame (one row per "
                  f"Wikidata item), every scene place with fame ≥ {SCENE_A}, and every place that has a model; B "
                  f"(parametric: its OSM outlines, height or levels and roof tags shaped by a type template): other "
                  f"scene places with fame ≥ {SCENE_B} that have an outline; C: listed only (the scene keeps its plain "
                  f"OSM building or the passport marker).",
            status="modelled = a kit asset (tools/blender/vnkit_lm.py) stands there; parametric = drawn from its OSM "
                   "parts with the template (world.js in a scene, stream.js on the country layer outside); pending = tier A without a model yet (drawn parametric when "
                   "it has parts); listed = tier C.",
            geometry="Tier C rows carry only x, y and osm. x, y: metres from the scene origin (x east, y north, as "
                     "the scene JSON): the area centroid of "
                     "the OSM outline, else the middle vertex of a bridge line, else the node. ring / lines: the "
                     "outline, or the bridge's lines (its OSM ways with the same Wikidata item, longest first), same "
                     "frame, 0.1 m. parts: the building outlines that make the place (the outline "
                     "itself when it is a building, or its building:part ways when it has some (Simple 3D Buildings); for a compound up to 6 ha every "
                     "building whose area centroid is inside it; for a point the building holding it, else the nearest "
                     "within 15 m), rows [height m (OSM height, else building:levels × 3.2; 0 = none), min_height m, "
                     "roof:shape, roof:height m, building:colour, roof:colour, x0, y0, …], at most 60. axis: [bearing "
                     "of the long side of the minimum-area rectangle (degrees from north, 0–180), length, width]. "
                     "Tier A/B places outside the scene squares: the OSM feature with the row's Wikidata item (else the "
                     "same name, no longer than the list's, within 1 km of its point) in a 2 km box; map = atlas map "
                     "units of its centroid, x = y = 0 and ring / lines / parts in metres around it (x east, y north, "
                     "map-aligned); a point keeps a building only when it stands inside one. near (every tier A/B row "
                     f"with a place): the OSM main roads (cls ≤ 3), rail and water within {NEAR_M} m, in its frame, for "
                     "the placement check (within 5 m of the centroid, off main roads, rail and shores).",
            template="Template from the name's first words (Chùa → pagoda, Đình → dinh, Đền / Miếu / Phủ / Văn Miếu → "
                     "temple, Nhà thờ → church, Tháp … in the Champa provinces → cham_tower, Thánh thất → caodai, Hội "
                     "quán → chinese, Cột cờ → flag_tower, Lăng / Mộ → tomb, Cầu → bridge, Chợ → market, Tượng / Bia / "
                     "Đài → monument, Nhà hát / Bưu điện / Bảo tàng / Trụ sở … → colonial; Cung / Điện / "
                     "Hoàng thành / Ngọ Môn … → palace; Cổ Loa / Thành nhà Hồ / Thành cổ / Lũy … → citadel; a height of 60 m or more → tower_modern first), else the OSM tags (denomination=theravada → khmer; religion; "
                     "man_made; amenity=marketplace; historic), else start_date before 1955 → colonial, "
                     "else civic.",
            copyright="Modern buildings under copyright (e.g. Landmark 81, Bitexco) are modelled at massing level only."),
        stats=stats, landmarks=rows)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    gz = len(gzip.compress(OUT.read_bytes(), 9))
    print(f"    landmarks.json: {len(rows)} places, tiers {stats['by_tier']}, {gz // 1024} kB gz")


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", fold(s)).strip("-")


if __name__ == "__main__":
    build()
