"""livelihood.json + livelihood_fishing.json: people at work (phase N3; data + plan only, drawn later by the wiring stream).

* fishing (livelihood_fishing.json, its own file so the CC BY-NC licence stays with it): Global Fishing Watch apparent fishing hours of 2024 (CC BY-NC 4.0, non-commercial), summed over flags and gears
  per 0.1° cell inside the atlas's map box (a yearly grid), a coarser 0.5° grid with the month profile, the month totals
  and the gear shares. No vessel, MMSI or flag is kept (flags around China are unreliable: GFW's known-issues README).
* markets: markets that meet on given days (weekly, or once a year), the day quoted from Vietnamese Wikipedia (the day is
  parsed from the quote, which must be in the downloaded text) and/or OpenStreetMap opening_hours of a named market
  that opens on at most three weekdays; positioned at the OpenStreetMap market, else its Wikidata coordinate.
* crafts: the craft villages of game/culture.json (Wikipedia list + OpenStreetMap), with a fixed table of what each
  craft looks like at work (illustrative); placed villages carry map coordinates, the others count per province.
* reuse: pointers to the livelihood data other files already carry (salt fields, ponds, fishing harbours, ports,
  provincial fishery output) so they are not copied.
"""
from __future__ import annotations

import collections
import csv
import datetime as dt
import io
import json
import math
import re
import zipfile

from ..fetch import RAW, manifest
from ..sources_livelihood import GFW_YEAR, WIKI_VI, wiki_file
from ..store import load_web, write_web
from .common import World

FINE_MIN_H = 5      # a 0.1° cell is kept when it holds at least this many fishing hours in the year
COARSE_DEG = 0.5
DEDUP = 2.5  # map units (0.5 km): OSM markets with the same days closer than this are one market
WEEKLY_MAX_DAYS = 3  # an OSM market whose opening_hours name at most this many weekdays is a periodic market
DOW = {"thứ hai": 1, "thứ 2": 1, "thứ ba": 2, "thứ 3": 2, "thứ tư": 3, "thứ 4": 3, "thứ năm": 4, "thứ 5": 4,
       "thứ sáu": 5, "thứ 6": 5, "thứ bảy": 6, "thứ 7": 6, "chủ nhật": 7}
OSM_DOW = {"Mo": 1, "Tu": 2, "We": 3, "Th": 4, "Fr": 5, "Sa": 6, "Su": 7}
GEAR_FAMILY = {"trawlers": "trawl", "dredge_fishing": "trawl",
               "set_gillnets": "net", "fixed_gear": "net", "pots_and_traps": "net",
               "set_longlines": "line", "drifting_longlines": "line", "pole_and_line": "line", "trollers": "line",
               "squid_jigger": "light", "purse_seines": "seine", "tuna_purse_seines": "seine",
               "other_purse_seines": "seine", "other_seines": "seine", "fishing": "unknown"}

# Markets: id, names, where (OSM element "type/id" or Wikidata id), the Wikipedia article and the sentence quoted from
# it (the days are parsed from the quote), kind weekly | annual (lunar day/month in `lunar`).
MARKETS = [
    dict(id="bac_ha", vi="Chợ phiên Bắc Hà", en="Bắc Hà market", osm="way/234956885", wiki="Chợ phiên Bắc Hà",
         q="chợ Bắc Hà bao giờ cũng chỉ họp mỗi tuần một phiên vào ngày Chủ nhật"),
    dict(id="can_cau", vi="Chợ phiên Cán Cấu", en="Cán Cấu market", osm="node/1754984136", wiki="Chợ phiên Cán Cấu",
         q="Chợ thường họp vào các ngày: thứ Bảy hàng tuần", also="Đây còn là chợ trâu lớn nhất Tây Bắc"),
    dict(id="coc_ly", vi="Chợ phiên Cốc Ly", en="Cốc Ly market", osm="node/1755563883", wiki="Chợ phiên Cốc Ly",
         q="Chợ Cốc Ly được họp vào mỗi thứ 3 hàng tuần"),
    dict(id="sin_cheng", vi="Chợ phiên Sín Chéng", en="Sín Chéng market", osm="node/4887485025", wiki="Sín Chéng",
         q="chợ phiên Sín Chéng tổ chức vào thứ 4 hàng tuần"),
    dict(id="sa_pa_love", vi="Chợ tình Sa Pa", en="Sa Pa love market", wd="Q10748812", wiki="Chợ tình Sa Pa",
         q="xuất phát từ ngày hôm trước (tức ngày thứ bảy) và ngủ qua đêm tại thị trấn, để dễ dàng cho buôn bán vào phiên "
           "chợ ngày chủ nhật"),
    dict(id="khau_vai", vi="Chợ tình Khâu Vai", en="Khâu Vai love market", wd="Q10748777", wiki="Chợ Khau Vai",
         q="Hàng năm chợ chỉ họp một lần vào ngày 27 tháng 3 âm lịch", kind="annual", lunar=(3, 27)),
]
# A regional rule quoted without a place (shown as a note, not drawn)
CYCLE_NOTES = [dict(id="bac_kan_5day", wiki="Bắc Kạn (tỉnh)", former="Bắc Kạn",
                    q="Ở vùng cao, do điều kiện đi lại khó khăn, nên thường năm ngày mới họp chợ phiên một lần")]

# What a craft looks like at work (illustrative, not data): act = the animation, sprite = 2D atlas kind (existing ones
# in sprites*.json where one fits, else a NEW kind for the sprite stream), kit = 3D role-play asset (existing in
# web/assets/game/kit.json, else NEW), fx = smoke | glow | drying | none, out = work is outdoors (drying racks, yards).
CRAFT_ACTS = {
    "gốm": dict(act="throw_and_fire", vi="nặn và nung gốm", en="throwing and firing pottery", sprite="potter", kit="kiln", fx="smoke"),
    "gạch": dict(act="fire_kiln", vi="nung gạch", en="firing bricks", sprite="kiln", kit="kiln", fx="smoke", out=True),
    "ngói": dict(act="fire_kiln", vi="nung ngói", en="firing roof tiles", sprite="kiln", kit="kiln", fx="smoke", out=True),
    "rèn": dict(act="forge", vi="rèn", en="forging", sprite="smith", kit="anvil", fx="glow"),
    "đúc": dict(act="cast", vi="đúc đồng", en="casting bronze", sprite="smith", kit="anvil", fx="glow"),
    "đồng": dict(act="cast", vi="đúc đồng", en="casting bronze", sprite="smith", kit="anvil", fx="glow"),
    "bạc": dict(act="hammer_small", vi="chạm bạc", en="silversmithing", sprite="artisan", kit="workbench", fx="none"),
    "vàng": dict(act="hammer_small", vi="làm vàng", en="goldsmithing", sprite="artisan", kit="workbench", fx="none"),
    "dệt": dict(act="weave", vi="dệt vải", en="weaving", sprite="loom", kit="loom", fx="none"),
    "lụa": dict(act="weave", vi="dệt lụa", en="weaving silk", sprite="loom", kit="loom", fx="drying", out=True),
    "thổ cẩm": dict(act="weave", vi="dệt thổ cẩm", en="weaving brocade", sprite="loom", kit="loom", fx="none"),
    "thêu": dict(act="embroider", vi="thêu", en="embroidering", sprite="artisan", kit="workbench", fx="none"),
    "đan": dict(act="weave_basket", vi="đan lát", en="basket weaving", sprite="artisan", kit="basket_pile", fx="none", out=True),
    "mây tre": dict(act="weave_basket", vi="đan mây tre", en="rattan and bamboo weaving", sprite="artisan", kit="basket_pile", fx="none", out=True),
    "cói": dict(act="weave_basket", vi="dệt cói", en="sedge weaving", sprite="artisan", kit="basket_pile", fx="drying", out=True),
    "chiếu": dict(act="weave_mat", vi="dệt chiếu", en="mat weaving", sprite="loom", kit="loom", fx="drying", out=True),
    "nón": dict(act="sew_hat", vi="chằm nón", en="making conical hats", sprite="artisan", kit="workbench", fx="none"),
    "mộc": dict(act="carpentry", vi="làm mộc", en="woodworking", sprite="carpenter", kit="workbench", fx="none"),
    "chạm": dict(act="carve", vi="chạm khắc", en="carving", sprite="carpenter", kit="workbench", fx="none"),
    "khảm": dict(act="inlay", vi="khảm trai", en="mother-of-pearl inlay", sprite="artisan", kit="workbench", fx="none"),
    "sơn mài": dict(act="lacquer", vi="sơn mài", en="lacquering", sprite="artisan", kit="workbench", fx="none"),
    "đá": dict(act="carve_stone", vi="chạm đá", en="stone carving", sprite="carpenter", kit="stone_block", fx="none", out=True),
    "tranh": dict(act="print", vi="in tranh", en="printing pictures", sprite="artisan", kit="workbench", fx="drying"),
    "giấy": dict(act="paper", vi="làm giấy", en="papermaking", sprite="artisan", kit="drying_rack", fx="drying", out=True),
    "hương": dict(act="dry_incense", vi="làm hương", en="making incense", sprite="incense", kit="incense_fan", fx="drying", out=True),
    "nhang": dict(act="dry_incense", vi="làm nhang", en="making incense", sprite="incense", kit="incense_fan", fx="drying", out=True),
    "trống": dict(act="drum", vi="làm trống", en="drum making", sprite="carpenter", kit="workbench", fx="none"),
    "kèn": dict(act="carve", vi="làm kèn", en="making horns", sprite="carpenter", kit="workbench", fx="none"),
    "rối": dict(act="carve", vi="làm rối", en="making puppets", sprite="carpenter", kit="workbench", fx="none"),
    "bánh": dict(act="cook", vi="làm bánh", en="making cakes", sprite="cook", kit="stall_cart", fx="smoke"),
    "bún": dict(act="noodles", vi="làm bún", en="making noodles", sprite="cook", kit="drying_rack", fx="smoke"),
    "phở": dict(act="noodles", vi="làm bánh phở", en="making noodles", sprite="cook", kit="drying_rack", fx="smoke"),
    "miến": dict(act="dry_noodles", vi="phơi miến", en="drying glass noodles", sprite="cook", kit="drying_rack", fx="drying", out=True),
    "rượu": dict(act="distil", vi="nấu rượu", en="distilling", sprite="cook", kit="still", fx="smoke"),
    "đường": dict(act="boil_sugar", vi="nấu đường", en="boiling sugar", sprite="cook", kit="still", fx="smoke"),
    "chè": dict(act="roast_tea", vi="sao chè", en="roasting tea", sprite="cook", kit="still", fx="smoke"),
    "thuốc": dict(act="dry_leaves", vi="làm thuốc", en="drying leaves", sprite="cook", kit="drying_rack", fx="drying", out=True),
    "nước mắm": dict(act="ferment", vi="ủ nước mắm", en="fermenting fish sauce", sprite="cook", kit="jar_row", fx="none", out=True),
    "mắm": dict(act="ferment", vi="làm mắm", en="fermenting fish", sprite="cook", kit="jar_row", fx="none", out=True),
    "muối": dict(act="rake_salt", vi="cào muối", en="raking salt", sprite="reap", kit="salt_heap", fx="none", out=True),
    "hoa": dict(act="tend_flowers", vi="trồng hoa", en="growing flowers", sprite="plant", kit="pot_plant", fx="none", out=True),
    "cây cảnh": dict(act="tend_flowers", vi="trồng cây cảnh", en="growing ornamental plants", sprite="plant", kit="pot_plant", fx="none", out=True),
}
CRAFT_DEFAULT = dict(act="workshop", vi="làm nghề", en="craft work", sprite="artisan", kit="workbench", fx="none")
EXISTING_SPRITES = {"reap", "plant", "carry", "stall", "vendor", "worker", "picker", "packhorse", "buffalo"}


def _wiki_text(title):
    p = json.loads((RAW / "wikipedia_livelihood" / wiki_file(title)).read_text())["query"]["pages"][0]
    return p.get("extract", ""), p.get("pageprops", {}).get("wikibase_item")


def _wiki_url(title):
    return "https://vi.wikipedia.org/wiki/" + title.replace(" ", "_")


def quote_days(q):
    """ISO weekdays (1 = Monday … 7 = Sunday) named in a quote."""
    s = q.lower()
    return sorted({d for w, d in DOW.items() if re.search(r"(?<!\w)" + w + r"(?!\w)", s)})


def osm_hours(oh):
    """'Su 07:00-14:00' / 'Fr-Su 18:00-00:00' / 'Tu 05:00-15:00' → (days, [open, close] decimal hours), else None.
    Only one rule with a day or a day range is read; anything else (PH, several rules) is skipped."""
    m = re.fullmatch(r"\s*([A-Z][a-z])(?:-([A-Z][a-z]))?\s+(\d{1,2}):(\d\d)-(\d{1,2}):(\d\d)\s*", oh or "")
    if not m or m[1] not in OSM_DOW or (m[2] and m[2] not in OSM_DOW):
        return None
    a, b = OSM_DOW[m[1]], OSM_DOW[m[2] or m[1]]
    days = list(range(a, b + 1)) if a <= b else list(range(a, 8)) + list(range(1, b + 1))
    close = int(m[5]) + int(m[6]) / 60
    return days, [int(m[3]) + int(m[4]) / 60, 24.0 if close == 0 else close]


def _at(W, lon, lat):
    cell, k = W.place(lon, lat)
    x, y = W.proj(lon, lat)
    return {"cell": cell, "x": round(x, 1), "y": round(y, 1), "lon": round(lon, 5), "lat": round(lat, 5),
            "state": W.state_abbr(cell) if cell is not None else None,
            "former": W.counties[k] if k is not None and k >= 0 else None}


# --- fishing --------------------------------------------------------------------------------------------------------
def fishing(W, width, height):
    z = zipfile.ZipFile(RAW / "gfw_fishing_effort" / f"fleet-monthly-csvs-10-v3-{GFW_YEAR}.zip")
    fine, coarse = collections.Counter(), collections.defaultdict(lambda: [0.0] * 12)
    months, gears = [0.0] * 12, collections.Counter()
    inside = {}
    for n in sorted(z.namelist()):
        if not n.endswith(".csv"):
            continue
        for r in csv.DictReader(io.TextIOWrapper(z.open(n), encoding="utf-8")):
            h = float(r["fishing_hours"])
            if h <= 0:
                continue
            key = (round(float(r["cell_ll_lon"]) * 10), round(float(r["cell_ll_lat"]) * 10))
            if key not in inside:
                x, y = W.proj(key[0] / 10 + 0.05, key[1] / 10 + 0.05)
                inside[key] = (x, y) if 0 <= x <= width and 0 <= y <= height else None
            if inside[key] is None:
                continue
            m = int(r["month"]) - 1
            fine[key] += h
            months[m] += h
            gears[GEAR_FAMILY.get(r["geartype"], "unknown")] += h
            ck = (int(key[0] // (COARSE_DEG * 10)), int(key[1] // (COARSE_DEG * 10)))
            coarse[ck][m] += h
    total = sum(months)
    cells = sorted([[*map(lambda v: round(v, 1), inside[k]), round(h)] for k, h in fine.items() if h >= FINE_MIN_H],
                   key=lambda c: (c[1], c[0]))
    co = []
    for (i, j), ms in sorted(coarse.items(), key=lambda kv: (kv[0][1], kv[0][0])):
        lon, lat = (i + .5) * COARSE_DEG, (j + .5) * COARSE_DEG
        x, y = W.proj(lon, lat)
        if sum(ms) >= 100:
            co.append([round(x, 1), round(y, 1), [round(v) for v in ms]])
    # the cell's size on the map (0.1° at the map's centre latitude), for drawing
    x0, y0 = W.proj(106.0, 16.0)
    x1, y1 = W.proj(106.1, 16.1)
    man = manifest("gfw_fishing_effort").get(f"fleet-monthly-csvs-10-v3-{GFW_YEAR}.zip", {})
    return {
        "year": GFW_YEAR, "unit": "apparent fishing hours", "license": "CC BY-NC 4.0",
        "license_label": "CC BY-NC 4.0: non-commercial use only", "non_commercial": True,
        "attribution": "Global Fishing Watch. 2025. Global AIS-based Apparent Fishing Effort Dataset, Version 3.0. "
                       "https://doi.org/10.5281/zenodo.14982712",
        "retrieved": man.get("retrieved"),
        "cell_deg": 0.1, "cell_units": [round(x1 - x0, 1), round(y0 - y1, 1)],
        "coarse_deg": COARSE_DEG,
        "total_hours": round(total), "months": [round(v) for v in months],
        "gear_share": {g: round(v / total, 4) for g, v in gears.most_common()},
        "cells": cells, "coarse": co,
        "caveats": [
            "AIS-equipped fishing vessels only: most of Viet Nam's small boats carry no AIS, so coastal small-scale "
            "fishing is largely missing; the grid shows the larger, mostly offshore fleets.",
            "Apparent fishing hours come from GFW's machine-learning model, not from logbooks or catch.",
            "Flags are not shown: around China many vessels broadcast invalid or other countries' identifiers "
            "(GFW README-known-issues-v3).",
            "Satellite AIS reception improved in the East Sea (South China Sea) from 2022 (Spire dynamic AIS), so comparisons "
            "with earlier years are not like for like.",
            "The grid covers the whole map frame (including waters of neighbouring countries); no maritime boundary "
            "is drawn or implied.",
        ],
    }


# --- markets --------------------------------------------------------------------------------------------------------
def markets(W):
    osm = {f"{e['type']}/{e['id']}": e for e in json.loads((RAW / "osm_poi" / "markets.json").read_text())["elements"]}
    wd = json.loads((RAW / "wikidata_livelihood" / "markets.json").read_text())["entities"]
    from .ext_seasons import lunar_to_solar, year_codes
    codes = year_codes()
    out, used = [], set()
    for m in MARKETS:
        text, qid = _wiki_text(m["wiki"])
        for q in (m["q"], m.get("also")):
            if q and q not in text:
                raise ValueError(f"livelihood: quote not in {m['wiki']}: {q}")
        it = {"id": m["id"], "vi": m["vi"], "en": m["en"], "kind": m.get("kind", "weekly"),
              "quote": m["q"], "note_quote": m.get("also"), "wiki": _wiki_url(m["wiki"]), "wd": qid,
              "src": ["wikipedia_livelihood"]}
        if it["kind"] == "weekly":
            it["days"] = quote_days(m["q"])
            assert it["days"], m["id"]
        else:
            lm, ld = m["lunar"]
            it["lunar"] = {"month": lm, "day": ld}
            it["solar"] = {str(y): d.isoformat() for y in (2025, 2026, 2027, 2028)
                           if (d := lunar_to_solar(y, lm, ld, codes))}
        e = osm.get(m.get("osm"))
        if e:
            used.add(m["osm"])
            c = e.get("center", e)
            it["at"] = _at(W, c["lon"], c["lat"])
            it["osm"] = m["osm"]
            it["src"].append("osm_poi")
            oh = osm_hours(e["tags"].get("opening_hours"))
            if oh:
                it["osm_days"], it["hours"] = oh
                if it.get("days") and oh[0] != it["days"]:
                    it["conflict"] = [{"value": it["days"], "source": "wikipedia_livelihood", "quote": m["q"]},
                                      {"value": oh[0], "source": "osm_poi", "quote": e["tags"]["opening_hours"]}]
        elif m.get("wd"):
            p = wd[m["wd"]]["claims"].get("P625")
            if p:
                v = p[0]["mainsnak"]["datavalue"]["value"]
                it["at"] = _at(W, v["longitude"], v["latitude"])
                it["src"].append("wikidata_livelihood")
        out.append(it)
    # OpenStreetMap markets that open on a few named weekdays
    for k, e in osm.items():
        t = e.get("tags", {})
        oh = osm_hours(t.get("opening_hours"))
        if k in used or not t.get("name") or not oh or len(oh[0]) > WEEKLY_MAX_DAYS:
            continue
        c = e.get("center", e)
        at = _at(W, c["lon"], c["lat"])
        if any(o.get("at") and o.get("osm_days") == oh[0] and math.hypot(o["at"]["x"] - at["x"], o["at"]["y"] - at["y"]) < DEDUP
               for o in out):
            continue  # the same market mapped twice (a node and an area)
        night = oh[1][0] >= 15
        out.append({"id": "osm-" + k.replace("/", "-"), "vi": t["name"], "en": t.get("name:en"),
                    "kind": "weekly_night" if night else "weekly", "days": oh[0], "osm_days": oh[0], "hours": oh[1],
                    "at": at, "osm": k, "src": ["osm_poi"]})
    notes = []
    for n in CYCLE_NOTES:
        text, _ = _wiki_text(n["wiki"])
        if n["q"] not in text:
            raise ValueError(f"livelihood: quote not in {n['wiki']}: {n['q']}")
        states = sorted({s for c in load_web("cities.json") if c["province_old"] == n["former"] for s in c["states"]})
        assert states, n["former"]
        notes.append({"id": n["id"], "quote": n["q"], "former": n["former"], "states": states, "wiki": _wiki_url(n["wiki"]),
                      "src": ["wikipedia_livelihood"]})
    return out, notes


# --- crafts ---------------------------------------------------------------------------------------------------------
def crafts():
    cul = load_web("game/culture.json")
    kinds = collections.Counter(c["kind"] or "" for c in cul["crafts"])
    acts = {}
    for k in sorted(kinds, key=lambda k: -kinds[k]):
        a = {**CRAFT_DEFAULT, **CRAFT_ACTS.get(k, {})}
        acts[k or "_"] = {**a, "out": bool(a.get("out")), "villages": kinds[k],
                          "sprite_new": a["sprite"] not in EXISTING_SPRITES}
    placed = [[c["id"], c["kind"] or "_", c["at"]["x"], c["at"]["y"], c["at"]["cell"]] for c in cul["crafts"] if c.get("at")]
    per = collections.defaultdict(collections.Counter)
    for c in cul["crafts"]:
        for s in c["states"]:
            per[s][c["kind"] or "_"] += 1
    return {"acts": acts, "placed": placed, "per_state": {s: dict(v.most_common()) for s, v in sorted(per.items())},
            "total": len(cul["crafts"])}


RULES = {
    "fishing": (f"Global Fishing Watch v3 fleet-monthly 0.1° grid, {GFW_YEAR}: apparent fishing hours summed over every "
                f"flag and gear per cell whose centre lies inside the atlas's map frame; cells with at least {FINE_MIN_H} "
                f"hours in the year are kept (cells: [x, y, hours], x/y = the cell centre in map units). coarse: the same "
                f"hours per {COARSE_DEG}° cell and month (cells with at least 100 hours), for the season. Gear families: "
                "trawl = trawlers + dredges; net = set gillnets, fixed gear, pots and traps; line = longlines, pole and "
                "line, trollers; seine = purse and other seines; light = squid jiggers; unknown = GFW's 'fishing' class. "
                "CC BY-NC 4.0: non-commercial use only, cite Global Fishing Watch."),
    "markets": ("Markets that meet on given days: (1) a market whose Vietnamese Wikipedia article (or its commune's) "
                "states its day — the sentence is quoted word for word and the weekdays are read from it (thứ hai … "
                "chủ nhật, thứ 2 … thứ 7); positioned at the OpenStreetMap market of that name (osm), else the "
                "article's Wikidata coordinate, else no position (Chợ tình Sa Pa: none in either); (2) every named OpenStreetMap marketplace whose opening_hours is one "
                f"rule naming at most {WEEKLY_MAX_DAYS} weekdays (e.g. 'Su 07:00-14:00'), one per place (same days within 0.5 km = one market); weekly_night when it opens at "
                "15:00 or later. days are ISO weekdays (1 = Monday, 7 = Sunday); hours [open, close] from "
                "OpenStreetMap, else none (the article says 'từ sáng sớm đến quá trưa' at most). Where Wikipedia and "
                "OpenStreetMap disagree both are kept (conflict: [{value: days, source, quote}], the OpenStreetMap quote being its opening_hours). Annual markets carry the lunar day and its solar dates "
                "(Hồ Ngọc Đức's calendar, as seasons.json)."),
    "crafts": ("The craft villages of game/culture.json (its rule: Vietnamese Wikipedia list Làng nghề Việt Nam by "
               "province plus OpenStreetMap craft villages; not the official register). acts maps each craft word to "
               "how it is shown at work: an illustrative animation, the 2D sprite kind and the 3D kit asset, smoke / "
               "glow / drying racks and whether the work is outdoors. Hours and seasons of craft work are not in any "
               "source used here: the plan's work hours are a display convention, stated as such."),
    "reuse": "Pointers to livelihood data that other atlas files already carry; read them there, they are not copied.",
}


def build():
    W = World()
    world = load_web("world.json")
    fish = fishing(W, world["width"], world["height"])
    write_web("livelihood_fishing.json", {
        "version": 1, "built": dt.date.today().isoformat(), "sources": ["gfw_fishing_effort"],
        "rules": {"fishing": RULES["fishing"]}, **fish,
        "counts": {"fishing_cells": len(fish["cells"]), "coarse_cells": len(fish["coarse"])}})
    mk, notes = markets(W)
    cr = crafts()
    land = load_web("land.json")
    flows = load_web("flows.json")
    out = {
        "version": 1, "built": dt.date.today().isoformat(),
        "sources": {"markets": ["wikipedia_livelihood", "osm_poi", "wikidata_livelihood"],
                    "crafts": ["culture_wikipedia_vi", "osm_geo"]},
        "rules": {k: v for k, v in RULES.items() if k != "fishing"},
        "markets": mk, "market_notes": notes,
        "crafts": cr,
        "reuse": {
            "salt_fields": {"file": "land.json", "key": "salt", "shape": "[x, y, ha]", "count": len(land["salt"]),
                            "sources": land["sources"]["salt"]},
            "aquaculture_ponds": {"file": "land.json", "key": "ponds", "shape": "[x, y, ha, shrimp]",
                                  "count": len(land["ponds"]), "sources": land["sources"]["ponds"]},
            "fishing_harbours": {"file": "flows.json", "key": "fishing", "count": len(flows["fishing"]),
                                 "sources": ["osm_fishing"]},
            "seaports": {"file": "flows.json", "key": "ports", "count": len(flows["ports"]), "sources": ["osm_ports", "qd804"]},
            "province_fishery": {"file": "timeline.json", "keys": ["capture_fishery", "aquaculture_production",
                                                                    "shrimp_aquaculture", "fishery_production"],
                                 "sources": ["nso_yearbook"]},
        },
        "counts": {"markets": len(mk),
                   "craft_villages": cr["total"], "craft_placed": len(cr["placed"])},
    }
    write_web("livelihood.json", out)
    print(f"    livelihood: {len(fish['cells'])} fishing cells ({fish['total_hours']:,} h), {len(mk)} markets, "
          f"{cr['total']} craft villages ({len(cr['placed'])} placed)")
