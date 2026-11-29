"""sacred_relics.json: every national relic (di tích quốc gia) of the Vietnamese Wikipedia list, by province, placed
from the articles its rows link to or a named OpenStreetMap feature; plus positions for the special national relics
that relics.json leaves unplaced and for the festivals that geo.json leaves unplaced."""
from __future__ import annotations

import json
import re
from collections import Counter, defaultdict

from .. import sources  # noqa: F401  (loads the sources registry before the stream's own sources module)
from ..admin import fold
from ..fetch import RAW, manifest
from ..sources_sacred_relics import DIR, FESTIVAL_HELD, PREFIX, _title
from .ext_sacred import write_web
from . import ext_geo
from .common import World
from .ext_poi import (COORD, RELIC_PREFIX, Placer, fix_typos, hav_m, in_provinces, osm_named, parse_coord,
                      province_names, relic_category, relic_link, relic_rows, relics, strip_wiki)

CLUSTER_M = 5000  # OSM matches farther apart than this are different places: the name is ambiguous
REF = re.compile(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", re.S)
ATTR = re.compile(r'^\s*((?:(?:rowspan|colspan|style|align|bgcolor|width)\s*=\s*"?[^|"\[\]]*"?\s*)+)\|(?!\|)', re.I)
LINK = re.compile(r"\[\[([^\]|#]+)")
NATIONWIDE = ("nhieu quoc gia", "nhieu noi o viet nam", "")

RULES = {
    "relic": "Every row of the Vietnamese Wikipedia list “Danh sách Di tích quốc gia Việt Nam” (national relics, by region "
             "and province heading; special national relics are the rows whose category says “đặc biệt”). The province is "
             "the ===heading=== the row sits under (or the region heading for Hà Nội). A row is placed at the "
             "coordinates of the article its relic cell links (a link that starts the name, is the whole name after a "
             "generic prefix, or gives its other name in brackets): the article's GeoData coordinates, else its "
             "Wikidata item's coordinate location (P625); else at a named OpenStreetMap feature — a historic feature or "
             "place of worship (Overpass download), or a node or way of the Geofabrik extract tagged historic, heritage, "
             "tourism, religion, building, amenity or memorial (not a road) — whose folded name contains the relic's name (category prefix and bracketed part removed) or its "
             "article title, at least two words and 8 letters, every match within 5 km of the others. Every coordinate "
             "must lie within 3 km of the heading's province, else it is not used. Rows none of these place are kept "
             "with x and y empty (placed_by empty). Positions are of the article or feature, not survey points; a relic "
             "that spans several places is shown at its article's point.",
    "special_placed": "Special national relics that relics.json leaves unplaced, placed here by the first that works: "
                      "their own article (linked in the special list, else an article titled as the relic's name with or "
                      "without its category prefix) — GeoData, else Wikidata P625 (via article / wikidata); the same relic "
                      "in the national list above, same province and same name or article (via national_list); the one "
                      "commune, ward or district the special list's place cell links, when it links only one (via "
                      "location: the centre of that unit, so approximate). Each point must lie within 3 km of the "
                      "province the special list names.",
    "festivals_placed": "Festivals that geo.json leaves unplaced, placed by the first that works: the festival cell "
                        "links a section of a place's article (Đền Hùng#Lễ hội đền Hùng → Đền Hùng; via festival_of); "
                        "the festival's own Wikipedia article says where it is held, quoted in the sources file "
                        "(FESTIVAL_HELD; via held_at; checked in that article's place's province); the article the festival cell links, when it has coordinates (via "
                        "article / wikidata); a named OpenStreetMap historic feature or place of worship whose name "
                        "contains the festival's name without “Lễ hội”/“Hội” (rules as for relics; via osm); the most "
                        "specific place the place cell links (a city, district; approximate; via place). The point must "
                        "lie within 3 km of the province the place cell names (a former province such as Hà Tây: the "
                        "province of the place cell's most specific linked place). Festivals with no single place in the "
                        "table (“Nhiều quốc gia”, “Nhiều nơi ở Việt Nam”, empty) are “nationwide”; ones whose table and "
                        "article name a region, several provinces or many sites stay unplaced with the reason.",
}


# --- coordinates of the downloaded articles --------------------------------------------------------------------------

def article_coords():
    """{title (also redirect/normalized sources): ((lon, lat), "article" | "wikidata")} from geo_*/extra_* + wikidata_*."""
    wd = {}
    for f in sorted(DIR.glob("wikidata_*.json")) + sorted((RAW / "wikidata_national_relics").glob("wikidata_*.json")):
        for b in json.loads(f.read_text())["results"]["bindings"]:
            lon, lat = b["c"]["value"][6:-1].split()
            wd[b["s"]["value"].rsplit("/", 1)[1]] = (float(lon), float(lat))
    out, alias = {}, []
    for f in sorted(DIR.glob("geo_*.json")) + sorted(DIR.glob("extra_*.json")):
        q = json.loads(f.read_text())["query"]
        for pg in q.get("pages", []):
            c = (pg.get("coordinates") or [None])[0]
            qid = (pg.get("pageprops") or {}).get("wikibase_item")
            if c:
                out[pg["title"]] = ((c["lon"], c["lat"]), "article")
            elif qid in wd:
                out[pg["title"]] = (wd[qid], "wikidata")
        alias += q.get("normalized", []) + q.get("redirects", [])
    for _ in range(2):  # normalized → redirect → target
        for r in alias:
            if r["to"] in out and r["from"] not in out:
                out[r["from"]] = out[r["to"]]
    return out


def look(coords, title):
    return coords.get(_title(title)) if title else None


# --- OSM name matching (ext_poi's rule, indexed by word for 1,900 rows) --------------------------------------------------

PBF = RAW / "big" / "h3_osm_vietnam" / "vietnam-261127.osm.pbf"
PBF_KEYS = ("historic", "heritage", "tourism", "religion", "building", "amenity", "memorial")


def pbf_named():
    """{folded name: [(lon, lat)]} of the Geofabrik extract's named nodes and ways that carry one of PBF_KEYS and are
    not roads (a way's point: the mean of its nodes). Empty when the extract is not on this machine."""
    out = defaultdict(list)
    if not PBF.exists():
        return out
    import osmium
    from .ext_poi import name_of
    fp = osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.KeyFilter(*PBF_KEYS))
    for o in fp:
        if o.is_relation():
            continue
        t = dict(o.tags)
        nm = name_of(t)
        if not nm or "highway" in t or "boundary" in t or "place" in t:
            continue
        if o.is_node():
            pt = (o.location.lon, o.location.lat)
        else:
            ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if not ll:
                continue
            pt = (sum(x for x, _ in ll) / len(ll), sum(y for _, y in ll) / len(ll))
        out[fold(nm)].append(pt)
    return out


class Named:
    def __init__(self):
        self.named = osm_named()
        for k, v in pbf_named().items():
            self.named.setdefault(k, [])
            self.named[k] += [p for p in v if all(hav_m(p, q) > 50 for q in self.named[k])]
        self.by_word = defaultdict(set)
        for nm in self.named:
            for w in nm.split():
                self.by_word[w].add(nm)

    def hits(self, W, keys, ok):
        hits = []
        for key in set(keys) - {""}:
            if len(key) < 8 or " " not in key:
                continue  # too generic to look up by name
            pat = re.compile(rf"(^|\s){re.escape(key)}($|\s)")
            cand = set.intersection(*(self.by_word.get(w, set()) for w in key.split()))
            hits += [h for nm in cand if pat.search(nm) for h in self.named[nm] if ok and in_provinces(W, *h, ok)]
        if hits and max(hav_m(hits[0], h) for h in hits) < CLUSTER_M:
            return hits[0]
        return None


def name_keys(name, article):
    bare = re.sub(r"\s*\([^)]*\)", "", name).strip()
    return [fold(RELIC_PREFIX.sub("", bare)), fold(re.sub(r"\s*\(.*\)$", "", article or ""))]


def place(P, W, cands, ok):
    """First candidate (lon, lat, via, article[, its own provinces]) inside the provinces `ok` (3 km slack) and on the
    map."""
    for c in cands:
        lon, lat, via, art = c[:4]
        okc = c[4] if len(c) > 4 else ok
        if via != "list" and not (okc and in_provinces(W, lon, lat, okc)):
            continue
        p = P(lon, lat)
        if p:
            return p, via, art, (lon, lat)
    return None, None, None, None


# --- the national list -----------------------------------------------------------------------------------------------

def split_cell(c):
    m = ATTR.match(c)
    if not m:
        return c, 1, 1
    span = lambda k: int((re.search(k + r'\s*=\s*"?(\d+)', m.group(1)) or [0, 1])[1])
    return c[m.end():], span("rowspan"), span("colspan")


def list_rows():
    """[{name, article, place, category, year, special, prov}] from the list's tables under province headings."""
    text = json.loads((DIR / "national_list.json").read_text())["parse"]["wikitext"]
    text = text[:text.find("\n== Tham khảo")]
    names = province_names()
    parts = re.split(r"\n(={2,3})\s*([^=\n]+?)\s*={2,3}[ \t]*(?=\n)", text)
    out, prov = [], None
    for lvl, head, body in zip(parts[1::3], parts[2::3], parts[3::3]):
        bare = re.sub(r"^(Thủ đô|Thành phố|Tỉnh)\s+", "", head)
        k = next((names[fold(n)] for n in (bare, "TP. " + bare) if fold(n) in names), None)  # "TP. Hồ Chí Minh"
        assert k is not None or lvl == "==", head  # every ===province=== heading is a province
        prov = k
        pending = {}  # column: [text, rows left] (rowspan)
        for row in body.split("\n|-")[1:]:
            row = REF.sub("", row).strip()
            if "{|" in row:
                pending = {}
            if not row.startswith("|") or row.startswith(("|}", "|+")):
                continue
            row = row.split("\n|}")[0]
            own = iter(re.split(r"\|\||\n\|", row[1:]))
            cells, col, spanned = [], 0, False
            while True:
                if col in pending:
                    cells.append(pending[col][0])
                    pending[col][1] -= 1
                    if pending[col][1] == 0:
                        del pending[col]
                    spanned |= col == 0
                    col += 1
                    continue
                c = next(own, None)
                if c is None:
                    break
                c, rs, cs = split_cell(c)
                cells += [""] * (cs - 1) + [c]
                if rs > 1 and cs == 1:
                    pending[col] = [c, rs - 1]
                col += cs
            for c in [c for c in pending if c >= col]:
                pending[c][1] -= 1
                if pending[c][1] == 0:
                    del pending[c]
            if spanned or len(cells) < 4 or not strip_wiki(cells[0]):
                continue  # a continuation of the row above (Hồ Ba Bể's titles) or not a relic row
            assert prov is not None, head
            cat = relic_category(strip_wiki(cells[2])) if strip_wiki(cells[2]) else ""
            y = re.search(r"\b(1[89]\d\d|20\d\d)\b", strip_wiki(cells[3]))
            link = relic_link(cells[0])
            cm = COORD.search(row)
            out.append({"name": fix_typos(strip_wiki(cells[0])), "article": _title(link.group(1)) if link else None,
                        "place": strip_wiki(cells[1]), "category": cat, "year": int(y.group(1)) if y else None,
                        "special": "đặc biệt" in cat.lower(), "prov": prov,
                        "coord": parse_coord(cm.group(1)) if cm else None})
    return out


def national(P, W, coords, named):
    rows, lonlat = [], []
    for r in list_rows():
        ok = {r["prov"]}
        cands = [(*r["coord"], "list", None)] if r["coord"] else []
        hit = look(coords, r["article"])
        if hit:
            cands.append((*hit[0], hit[1], r["article"]))
        h = named.hits(W, name_keys(r["name"], r["article"]), ok)
        if h:
            cands.append((*h, "osm", None))
        pos, via, _, ll = place(P, W, cands, ok)
        lonlat.append(ll)
        rows.append([pos[0] if pos else None, pos[1] if pos else None, r["name"], r["prov"], r["place"], r["category"],
                     r["year"], int(r["special"]), r["article"], via])
    return rows, lonlat


# --- special national relics left unplaced by relics.json -------------------------------------------------------------

def special_cells():
    """{name as relic_rows() gives it: raw place cell} of the special list."""
    text = json.loads((RAW / "wikipedia_vi_relics" / "relics_list.json").read_text())["parse"]["wikitext"]
    out = {}
    for row in text.split("\n|-")[1:]:
        cells = [c for c in re.split(r"\n\|", "\n" + row.strip("\n"))[1:] if not c.startswith("}")]
        if len(cells) >= 4:
            out[fix_typos(strip_wiki(cells[0]))] = REF.sub("", cells[2])
    return out


def cell_provinces(cell, names):
    """Province indices a place cell names: words after tỉnh / thành phố, else the last linked title that is a province."""
    ok = {names[fold(t)] for t in re.findall(r"(?:[Tt]ỉnh|[Tt]hành phố)\s+(?:\[\[(?:[^\]|]*\|)?)?([^\],.|(]+)", cell)
          if fold(t.strip()) in names}
    if not ok:
        links = [re.sub(r"\s*\(.*\)$", "", t).strip() for t in LINK.findall(cell)]
        if links and fold(links[-1]) in names:
            ok = {names[fold(links[-1])]}
    return ok


def sub_places(cell, names):
    return [t.strip() for t in LINK.findall(cell) if fold(re.sub(r"\s*\(.*\)$", "", t).strip()) not in names]


def special(P, W, coords, nat, lonlat):
    names = province_names()
    cells = special_cells()
    by_name = {(r["name"], r["year"]): r for r in relic_rows()}
    _, unplaced = relics(P, W)
    placed, still = [], []
    nat_key = defaultdict(list)
    for x, ll in zip(nat, lonlat):
        if ll:
            nat_key[(x[3], name_keys(x[2], None)[0])].append((x, ll))
            if x[8]:
                nat_key[(x[3], "@" + x[8])].append((x, ll))
    for u in unplaced:
        r = by_name.get((u["name"], u["year"]), {"article": None})
        cell = cells.get(u["name"], "")
        ok = cell_provinces(cell, names)
        cands = []
        for t in ([r["article"]] if r["article"] else [u["name"], PREFIX.sub("", u["name"])]):
            hit = look(coords, t)
            if hit:
                cands.append((*hit[0], hit[1], _title(t)))
                break
        for k in ok:
            for x, ll in nat_key.get((k, name_keys(u["name"], None)[0]), []) + nat_key.get((k, "@" + (r["article"] or "")), []):
                cands.append((*ll, "national_list", x[8]))
        subs = sub_places(cell, names)
        if len(subs) == 1 and look(coords, subs[0]):
            cands.append((*look(coords, subs[0])[0], "location", _title(subs[0])))
        pos, via, art, _ = place(P, W, cands, ok)
        if pos:
            placed.append({"name": u["name"], "x": pos[0], "y": pos[1], "state": pos[2], "via": via, "article": art})
        else:
            why = ("the place cell names several places" if len(subs) > 1 else
                   "no article with coordinates in the named province, and no single linked place")
            still.append({"name": u["name"], "location": u["location"], "year": u["year"], "reason": why})
    return placed, still


# --- festivals left unplaced by geo.json ------------------------------------------------------------------------------

def festival_rows():
    """{festival name: (place cell, festival cell)} of the festival table (as ext_geo reads it)."""
    text = json.loads((RAW / "wikipedia_vi_festivals" / "festivals_list.json").read_text())["parse"]["wikitext"]
    body = text[text.find("==Danh sách một số lễ hội=="):]
    out = {}
    for row in body[body.find("{|"): body.find("\n|}")].split("\n|-")[2:]:
        cells = []
        for line in row.split("\n"):
            if line.startswith(("|", "!")):
                cells += line[1:].split("||")
        if len(cells) >= 3:
            out[strip_wiki(cells[2])] = (cells[1], cells[2])
    return out


def festival_text():
    q = json.loads((DIR / "festival_articles.json").read_text())["query"]
    return {pg["title"]: pg["revisions"][0]["slots"]["main"]["content"] for pg in q["pages"] if "revisions" in pg}


def festivals(P, W, coords, named):
    names = province_names()
    rows = festival_rows()
    arts = "\n".join(festival_text().values())
    _, skipped = ext_geo.festivals(P, W)
    placed, nationwide, still = [], [], []
    for name in skipped:
        pcell, fcell = rows[name]
        f = fold(strip_wiki(pcell)).strip()
        link = LINK.search(fcell)
        sect = re.search(r"\[\[([^\]|#]+)#", fcell)
        if f in NATIONWIDE and not sect:
            nationwide.append({"name": name, "place": strip_wiki(pcell),
                               "reason": "the festival table gives no single place (" + (strip_wiki(pcell) or "empty") + ")"})
            continue
        ok = {k for nm, k in names.items() if re.search(r"(^|[ ,(])" + re.escape(nm) + r"($|[ ,)])", f)}
        subs = [t for s in sub_places(pcell, names) for t in ([s] if look(coords, s) or "," not in s else
                                                              reversed([x.strip() for x in s.split(",")]))]
        subs = [t for t in subs if look(coords, t)]
        if not ok and len(LINK.findall(pcell)) >= 2 and subs:  # a former province (Hà Tây): its linked district's
            p = P(*look(coords, subs[-1])[0])
            ok = {p[2]} if p else ok
        if len(ok) > 1:
            ok = set()  # several provinces: no single place from the table
        cands = []
        if sect and look(coords, sect.group(1)):
            cands.append((*look(coords, sect.group(1))[0], "festival_of", _title(sect.group(1))))
        for t, words in FESTIVAL_HELD.get(name, []):
            assert words in arts, (name, words)  # the festival's article says so
            if look(coords, t):
                cands.append((*look(coords, t)[0], "held_at", t, cell_provinces(words, names) or ok))
        if link and not sect and look(coords, link.group(1)):
            cands.append((*look(coords, link.group(1))[0], look(coords, link.group(1))[1], _title(link.group(1))))
        h = named.hits(W, [fold(re.sub(r"^(lễ hội|hội|lễ)\s+(ahdt\s+)?", "", name, flags=re.I))], ok)
        if h:
            cands.append((*h, "osm", None))
        if subs:
            cands.append((*look(coords, subs[-1])[0], "place", _title(subs[-1])))
        if sect and not ok:  # "Nhiều nơi ở Việt Nam": the festival of the linked place, wherever that is
            ok = {P(*cands[0][:2])[2]} if cands and P(*cands[0][:2]) else ok
        pos, via, art, _ = place(P, W, cands, ok)
        if pos:
            placed.append({"name": name, "x": pos[0], "y": pos[1], "state": pos[2], "via": via, "article": art})
        else:
            why = ("the table names several provinces or a region" if len(ok) != 1 else
                   "no linked article, festival article or OpenStreetMap feature gives one place in the province")
            still.append({"name": name, "place": strip_wiki(pcell), "reason": why})
    return placed, nationwide, still


# --- build -------------------------------------------------------------------------------------------------------------

def build():
    W = World()
    P = Placer(W)
    coords = article_coords()
    named = Named()
    rows, lonlat = national(P, W, coords, named)
    sp, sp_left = special(P, W, coords, rows, lonlat)
    fp, fn, f_left = festivals(P, W, coords, named)
    m = manifest("wikipedia_vi_national_relics")
    by = Counter(r[9] for r in rows if r[9])
    data = {
        "version": 1,
        "vintage": f"Vietnamese Wikipedia list retrieved {m.get('national_list.json', {}).get('retrieved')}; article "
                   f"coordinates retrieved {m.get('geo_000.json', {}).get('retrieved')}; OpenStreetMap retrieved "
                   f"{manifest('osm_poi').get('historic.json', {}).get('retrieved')} (Overpass) and "
                   f"{manifest('h3_osm_vietnam').get(PBF.name, {}).get('retrieved')} (Geofabrik extract)",
        "sources": ["wikipedia_vi_national_relics", "wikidata_national_relics", "osm_poi", "wikipedia_vi_relics",
                    "wikipedia_vi_festivals", "h3_osm_vietnam"],
        "rules": RULES,
        "states": list(W.states),
        "cols": ["x", "y", "name", "state", "place", "category", "year", "special", "article", "placed_by"],
        "rows": rows,
        "special_placed": sp, "special_unplaced": sp_left,
        "festivals_placed": fp, "festivals_nationwide": fn, "festivals_unplaced": f_left,
    }
    data["counts"] = {"listed": len(rows), "placed": sum(by.values()), "unplaced": len(rows) - sum(by.values()),
                      "by_placed_by": dict(by), "special_listed": sum(r[7] for r in rows),
                      "special_placed_in_list": sum(1 for r in rows if r[7] and r[9]),
                      "special_extra_placed": len(sp), "special_extra_unplaced": len(sp_left),
                      "festivals_placed": len(fp), "festivals_nationwide": len(fn), "festivals_unplaced": len(f_left)}
    write_web("sacred_relics.json", data)
    print(f"    sacred_relics: {data['counts']}")
