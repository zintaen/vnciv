"""wonders.json: UNESCO World Heritage sites, national parks, the national and regional universities, landmarks."""
from __future__ import annotations

import json
import re

from ..admin import fold, vi_key
from ..fetch import RAW
from ..sources import LANDMARKS
from ..store import save_interim, write_web
from .common import OUTSIDE_MAX_M, World, into_outline, rings, site_cell, wkt_point
from .military import covered_cells, outline

# Wikidata items of the national and regional universities. Which ones count comes from Wikipedia tiếng Việt's
# article "Đại học (Việt Nam)" (national_regional_universities() below); the Law on Higher Education names none.
UNI_QID = {"Đại học Quốc gia Hà Nội": "Q1076729", "Đại học Quốc gia Thành phố Hồ Chí Minh": "Q943759",
           "Đại học Huế": "Q1310048", "Đại học Đà Nẵng": "Q945839", "Đại học Cần Thơ": "Q5029090",
           "Đại học Thái Nguyên": "Q10841229"}
# Plaque names: (Vietnamese, English) where the full name is too long
# where Wikidata's coordinates are an office away from the main campus: the campus outline in OpenStreetMap
# (Q943759 ĐHQG TP.HCM: Wikidata has its former office in Quận 3; the campus and executive office are in Thủ Đức)
UNI_CAMPUS = {"Q943759": "osm_vnu_hcm_campus/vnu_hcm_campus.json"}
UNI_SHORT = {"Đại học Quốc gia Hà Nội": ("ĐHQG Hà Nội", "VNU Hà Nội"),
             "Đại học Quốc gia Thành phố Hồ Chí Minh": ("ĐHQG TP.HCM", "VNU TP.HCM")}
RULES = [
    {"id": "world_heritage", "kind": "landmark", "kinds": ["natural", "landmark"], "year": 2025,
     "text": "Every UNESCO World Heritage site in Vietnam (World Heritage list as of 2025), at its Wikidata coordinates, "
             "except two sites made of many places, which are placed at the centre of one OpenStreetMap feature of their "
             "core: the Complex of Huế Monuments at Ngọ Môn, the citadel's main gate (way 172657562; Wikidata gives the "
             "complex no point of its own, and the mean of its components fell among the tombs, 3.6 km south-southwest of the "
             "citadel), and Yên Tử – Vĩnh Nghiêm – Côn Sơn, Kiếp Bạc at Chùa Hoa Yên on Yên Tử (way 1579506026; "
             "Wikidata's point lies 8 km south of it, at none of the site's places). Ranked by year of inscription."},
    {"id": "national_park", "kind": "natural", "kinds": ["natural"], "year": 2026,
     "text": "Every national park (vườn quốc gia) in the Vietnamese Wikipedia list of national parks (each park is "
             "established by a Government or Prime Minister decision), except those that are themselves World Heritage "
             "wonders (Phong Nha–Kẻ Bàng) or lie inside one (Cát Bà, part of Hạ Long Bay–Cát Bà since 2023). Placed at its "
             "Wikidata coordinates (OpenStreetMap's park outline where Wikidata has none); where that point lies more than "
             f"{OUTSIDE_MAX_M / 1000:g} km outside the park's own OpenStreetMap outline, just inside the outline, "
             "200 m in across its nearest edge (a point less far outside is left where it is). Ranked by the listed area (largest "
             "first), then by name. Vietnam publishes no visitor counts per park, so parks are not ranked by visits."},
    {"id": "research_university", "kind": "university", "kinds": ["university"], "year": 2025,
     "text": "The national universities and the regional universities (đại học vùng), the multi-campus university "
             "systems, as listed by Wikipedia tiếng Việt's article \"Đại học (Việt Nam)\" (2 national, 4 regional in "
             "2026); the Law on Higher Education defines the type but names none. Placed at their Wikidata coordinates, "
             "or at the campus OpenStreetMap maps under the same name where Wikidata has none; Đại học Quốc gia TP.HCM "
             "at the centre of its main campus in Thủ Đức as OpenStreetMap outlines it (way 1420728808, Khu đô thị Đại "
             "học Quốc gia), because Wikidata's point is its former office in Quận 3. Ranked national first, "
             "then in the article's order."},
    {"id": "landmark", "kind": "landmark", "kinds": ["landmark"], "curated": True,
     "text": "Hand-picked by this project: famous monuments not already covered by the World Heritage list, placed at "
             "their Wikidata coordinates. Ranked alphabetically, not by importance."},
]
# UNESCO inscription years (whc.unesco.org), used when Wikidata lacks the qualifier
INSCRIBED = {"678": 1993, "672": 1994, "948": 1999, "949": 1999, "951": 2003, "1328": 2010, "1358": 2011, "1438": 2014,
             "1732": 2025}
# national parks inside a World Heritage site (Cát Bà joined Hạ Long Bay's site 672 in 2023)
PARK_IN_WH = {"Q1537215", "Q23513"}  # Cát Bà; Phong Nha–Kẻ Bàng is itself World Heritage site 951
# Củ Chi tunnels are in TP. Hồ Chí Minh (the old geoBoundaries border put the point in Bình Dương; kept as a guard)
WONDER_PROVINCE = {"Q192721": "SG",
                   "Q10779404": "21"}  # Xuân Liên (Thanh Hóa): its OSM outline's centre falls just over the Nghệ An line
# sites made of many places, placed at one OpenStreetMap feature of their core (osm_poi; centre of the way)
WH_CORE = {"678": ("historic.json", "way", 172657562),   # Ngọ Môn, the main gate of the Huế citadel
           "1732": ("worship.json", "way", 1579506026)}  # Chùa Hoa Yên, Yên Tử
NATURAL_WH = {"672", "951", "1438"}  # Hạ Long Bay–Cát Bà, Phong Nha–Kẻ Bàng, Tràng An (mixed)
SHORT = {"672": "Vịnh Hạ Long", "951": "Phong Nha–Kẻ Bàng", "1438": "Tràng An", "678": "Cố đô Huế", "948": "Phố cổ Hội An",
         "949": "Mỹ Sơn", "1328": "Hoàng thành Thăng Long", "1358": "Thành nhà Hồ", "1732": "Yên Tử"}


def national_parks():
    """[(qid, name, short, area_km2, name_en, (lon, lat))] for the parks in the Vietnamese Wikipedia list."""
    text = json.loads((RAW / "wikipedia_vi_parks" / "parks_list.json").read_text())["parse"]["wikitext"]
    table = text.split("{|", 1)[1].split("|}", 1)[0]
    links = json.loads((RAW / "wikipedia_vi_parks" / "parks_links.json").read_text())["query"]
    redirect = {r["from"]: r["to"] for r in links.get("redirects", [])}
    wd = {}
    for r in bindings("parks.json"):
        t = r["t"]["value"]
        if t not in wd or (r.get("c") and not wd[t].get("c")):
            wd[t] = r
    osm = [e for e in json.loads((RAW / "osm_parks" / "parks.json").read_text())["elements"] if "center" in e]
    out = []
    for row in table.split("\n|-")[1:]:
        cells = [c[1:].strip() for c in row.strip().split("\n") if c.startswith("|")]
        cells = [c.split("|", 1)[1].strip() if re.match(r"(rowspan|align|style)", c) else c for c in cells][-4:]
        m = re.match(r"\[\[([^|\]]+)(?:\|([^\]]+))?\]\]", cells[0])
        target, short = (m.group(1), m.group(2) or m.group(1)) if m else ("Vườn quốc gia " + cells[0], cells[0])
        title = redirect.get(target, target)
        r = wd.get(title)
        if not r:
            print(f"    ! {title}: not in Wikidata")
            continue
        q = r["s"]["value"].rsplit("/", 1)[1]
        area = re.sub(r"[^\d,]", "", cells[2]).replace(",", ".")
        area = round(float(area) / 100, 1) if area else None  # hectares → km²
        if r.get("c"):
            lonlat = wkt_point(r["c"]["value"])
        else:  # no coordinates in Wikidata: the OpenStreetMap park of the same name
            hit = next((e for e in osm if short.split(" – ")[0] in e["tags"].get("name", "")), None)
            if not hit:
                print(f"    ! {title}: no position")
                continue
            lonlat = (hit["center"]["lon"], hit["center"]["lat"])
        out.append((q, title, "VQG " + short.replace(" - ", " – "), area, r.get("enLabel", {}).get("value"), lonlat))
    return out


def national_regional_universities():
    """[(name, "national" | "regional")] from the sentence "… có 02 đại học quốc gia là A và B, 04 đại học vùng là C, D,
    E và F, và …" of the Wikipedia article; the stated counts must match the names."""
    x = json.loads((RAW / "wikipedia_vi_universities" / "dai_hoc_viet_nam.json").read_text())["query"]["pages"][0]["extract"]
    out = []
    for kind, pat in (("national", r"(\d+) đại học quốc gia là (.+?), \d+ đại học vùng"),
                      ("regional", r"(\d+) đại học vùng là (.+?), và \d+")):
        m = re.search(pat, x)
        if not m:
            raise SystemExit(f"wonders: the {kind} university sentence is gone from the Wikipedia article")
        names = re.split(r", | và ", m.group(2))
        if len(names) != int(m.group(1)):
            raise SystemExit(f"wonders: {m.group(0)!r} lists {len(names)} names")
        out += [(n.strip(), kind) for n in names]
    return out


def bindings(name):
    return json.loads((RAW / "wikidata" / name).read_text())["results"]["bindings"]


def build():
    W = World()
    wonders = []

    def add(id_, name, short, kind, rule, lon, lat, metrics, en=None, curated=False, short_en=None):
        x, y = W.proj(lon, lat)
        cell, k = W.place(lon, lat, rings=2)
        if id_.split("-", 1)[1] in WONDER_PROVINCE:  # generalised outlines put a border site in the neighbour
            k = W.counties.index(WONDER_PROVINCE[id_.split("-", 1)[1]])
            cell = site_cell(W, x, y, 2, county=k) or cell
        if cell is None:
            print(f"    ! {name}: no land hex")
            return
        wonders.append({"id": id_, "name": name, "short": short, "name_en": en, "kind": kind, "rule": rule, "rank": 0,
                        "metrics": metrics, "x": round(x, 1), "y": round(y, 1), "cell": cell, "cells": None,
                        "county": W.counties[k], "cbsa": W.counties[k], "state": W.states[W.old_new[k]],
                        "curated": curated, **({"short_en": short_en} if short_en else {})})

    # World Heritage: main entries have a plain numeric ref (components such as "678-005" are not placed: a mean of
    # scattered components falls outside the site's core, so a site made of many places takes WH_CORE's feature)
    sites = {}
    for r in bindings("heritage.json"):
        ref = r["ref"]["value"]
        m = re.fullmatch(r"(\d+)(bis)?", ref)
        if m:
            s = sites.setdefault(m.group(1), {"name": r["sLabel"]["value"], "en": r.get("enLabel", {}).get("value"),
                                              "c": None, "year": None, "date": None})
            if r.get("c"):
                s["c"] = wkt_point(r["c"]["value"])
            if r.get("year"):
                y = int(r["year"]["value"][:4])
                s["year"] = min(s["year"] or y, y)
                # Wikidata stores a year-precision date as 1 January: only other days are real inscription dates
                d = r["year"]["value"][:10]
                if not d.endswith("-01-01") and (s["date"] is None or d < s["date"]):
                    s["date"] = d
    for ref, s in sites.items():
        c = s["c"]
        if ref in WH_CORE:
            f, typ, oid = WH_CORE[ref]
            el = next((e for e in json.loads((RAW / "osm_poi" / f).read_text())["elements"]
                       if e["type"] == typ and e["id"] == oid and "center" in e), None)
            if not el:
                raise SystemExit(f"wonders: osm_poi/{f} has no {typ} {oid} with a centre (World Heritage {ref})")
            c = (el["center"]["lon"], el["center"]["lat"])
        if not c:
            raise SystemExit(f"wonders: World Heritage {ref} has no Wikidata point: add its core feature to WH_CORE")
        add(f"wh-{ref}", s["name"], SHORT.get(ref, s["name"]), "natural" if ref in NATURAL_WH else "landmark",
            "world_heritage", *c, {"inscribed": s["year"] or INSCRIBED.get(ref),
             "inscribed_date": s["date"] if s["date"] and int(s["date"][:4]) == s["year"] else None, "whc_ref": ref}, en=s["en"])
    wh_names = {w["name"] for w in wonders}

    # the parks' OpenStreetMap outlines (osm_protected; by Wikidata item, else by name)
    outlines = json.loads((RAW / "osm_protected" / "protected.json").read_text())["elements"]
    by_q = {e["tags"]["wikidata"]: e for e in outlines if e.get("tags", {}).get("wikidata")}
    pname = lambda n: fold(n or "").replace("vuon quoc gia ", "").strip()
    by_name = {pname(e["tags"].get("name")): e for e in outlines if e.get("tags", {}).get("name")}
    moved = []
    for q, name, short, area, en, lonlat in national_parks():
        if q in PARK_IN_WH or name in wh_names:
            continue
        e = by_q.get(q) or by_name.get(pname(name))
        if e:  # a point far outside the park's own outline: moved just inside it
            outers, inners = rings(e)
            lon, lat, out_m = into_outline(W, outers + inners, *lonlat)
            if (lon, lat) != tuple(lonlat):
                moved.append(f"{short} {out_m / 1000:.1f} km")
            lonlat = (lon, lat)
        add(f"np-{q}", name, short, "natural", "national_park", *lonlat,
            {"area_km2": area, "visits": None}, en=en)

    unis = {r["s"]["value"].rsplit("/", 1)[1]: r for r in bindings("universities.json")}
    osm_unis = [e for e in json.loads((RAW / "osm_poi" / "universities.json").read_text())["elements"]
                if e.get("tags", {}).get("amenity") == "university"]
    for name, _ in national_regional_universities():
        q = UNI_QID.get(name)
        if not q:
            raise SystemExit(f"wonders: no Wikidata item for {name!r}: add it to UNI_QID")
        r = unis.get(q, {})
        if q in UNI_CAMPUS:  # Wikidata's point is not the main campus: the OSM outline of the campus
            f = RAW / UNI_CAMPUS[q]
            el = json.loads(f.read_text())["elements"]
            if len(el) != 1 or "center" not in el[0]:
                raise SystemExit(f"wonders: {f} does not hold one way with a centre")
            lonlat = (el[0]["center"]["lon"], el[0]["center"]["lat"])
        elif r.get("c"):
            lonlat = wkt_point(r["c"]["value"])
        else:  # no coordinates in Wikidata: the OpenStreetMap campus of exactly that name
            hit = next((e for e in osm_unis if e["tags"].get("name") == name), None)
            if not hit:
                print(f"    ! {name}: no position")
                continue
            c = hit.get("center") or hit
            lonlat = (c["lon"], c["lat"])
        inc = r.get("inception", {}).get("value")
        short, short_en = UNI_SHORT.get(name, (name, None))
        add(f"uni-{q}", name, short, "university", "research_university", *lonlat,
            {"founded": int(inc[:4]) if inc else None}, en=r.get("enLabel", {}).get("value"), short_en=short_en)

    by_label = {}
    for r in bindings("landmarks.json"):
        by_label.setdefault(r["label"]["value"], r)
    for label in LANDMARKS:
        r = by_label.get(label)
        if r:
            add(f"lm-{r['s']['value'].rsplit('/', 1)[1]}", r["sLabel"]["value"], label, "landmark", "landmark",
                *wkt_point(r["c"]["value"]), {}, en=r.get("enLabel", {}).get("value"), curated=True)

    print("    parks moved inside their outline: " + (", ".join(moved) or "none"))
    # natural wonders: the hexes inside their OpenStreetMap outline (the outlines above), drawn
    # as the park's dotted outline and its hover area; fewer than 2 hexes (or no outline): none, only the site
    for w in wonders:
        if w["kind"] != "natural":
            continue
        e = by_q.get(w["id"].split("-", 1)[1]) or by_name.get(pname(w["name"]))
        cells = sorted(set(covered_cells(W, outline(e))) | {w["cell"]}) if e else []
        w["cells"] = cells if len(cells) > 1 else None
    print(f"    park outlines: {sum(1 for w in wonders if w['cells'])} of {sum(1 for w in wonders if w['kind'] == 'natural')} natural wonders")

    order = {r["id"]: k for k, r in enumerate(RULES)}
    key = {"world_heritage": lambda w: (w["metrics"]["inscribed"] or 9999, w["name"]),
           "national_park": lambda w: (-(w["metrics"]["area_km2"] or 0), w["name"]),
           "research_university": lambda w: [UNI_QID[n] for n, _ in national_regional_universities()].index(w["id"][4:]),
           "landmark": lambda w: vi_key(w["short"])}
    wonders.sort(key=lambda w: (order[w["rule"]], key[w["rule"]](w)))
    rank = {}
    for w in wonders:
        rank[w["rule"]] = rank.get(w["rule"], 0) + 1
        w["rank"] = rank[w["rule"]]
    print("    " + ", ".join(f"{k} {v}" for k, v in rank.items()))
    doc = {"version": 1, "vintage": {"heritage": "UNESCO World Heritage list via Wikidata, 2025", "parks": "Wikipedia tiếng Việt list, 2026; positions Wikidata/OpenStreetMap",
                                     "universities": "Wikipedia tiếng Việt, 2026; positions Wikidata/OpenStreetMap", "landmarks": "Wikidata"},
           "sources": ["wikidata", "wikipedia_vi_parks", "osm_parks", "osm_protected", "wikipedia_vi_universities", "osm_poi", "osm_vnu_hcm_campus"], "rules": RULES,
           "national": {"world_heritage": rank.get("world_heritage", 0), "national_parks": rank.get("national_park", 0),
                        "park_visits": None, "r1_universities": rank.get("research_university", 0)},
           "wonders": wonders}
    write_web("wonders.json", doc)
    save_interim("_wonders", doc)
