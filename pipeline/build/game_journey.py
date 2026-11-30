"""The "Hành trình thế hệ" of the role-play mode (web/data/game/journey.json, phase G4b): one stop per decade from the 1950s
to now, each in a real scene that the travel network reaches, with the atlas's own facts for that decade (History list
events, expressways opened, the stop province's population and income where NSO has them), each with its source.
The page (web/js/ext/game/journey.js) starts the route at the player's generation (decade of birth, kept in the
browser only) and the player rides the travel legs between stops (no teleport). The "Hỏi thêm" NPC (worker/ask.js,
behind a flag) answers only from the `provinces` block. No new facts: everything is copied from files the atlas has.

    uv run python -m pipeline.build.game_journey     # after game_city and game_travel (reads their output)
"""
from __future__ import annotations

import json
import math
import time
from collections import Counter, defaultdict

from .. import sources as S
from ..fetch import ROOT

DATA = ROOT / "web" / "data"
OUT = DATA / "game" / "journey.json"
KM_PER_UNIT = 0.2  # atlas map units (world.json km_per_unit)
DECADES = list(range(1950, 2030, 10))  # mode.js GENS (1950s … 2010s) through the current decade
NEAR_KM = 60  # an event belongs to the nearest scene within this distance (else: no scene)
EVENTS_PER_STOP = 6
ROADS_PER_STOP = 8
POP_TABLE = ("https://pxweb.nso.gov.vn/api/v1/vi/D%C3%A2n%20s%E1%BB%91%20v%C3%A0%20lao%20%C4%91%E1%BB%99ng/V02.03-07.px",
             "NSO PX-Web V02.03-07")
SRC_IDS = ["wikipedia_events", "osm_roads", "wikidata_roads", "viwiki_roads", "nso_yearbooks_2010_2018", "nso_yearbooks_2019_2024"]


def _reachable(scenes, legs):
    """Scene ids in the largest connected part of the travel graph (legs between two scenes)."""
    adj = defaultdict(set)
    for l in legs:
        if l["a"] in scenes and l["b"] in scenes:
            adj[l["a"]].add(l["b"]); adj[l["b"]].add(l["a"])
    best = set()
    seen = set()
    for s in scenes:
        if s in seen:
            continue
        part, todo = set(), [s]
        while todo:
            n = todo.pop()
            if n in part:
                continue
            part.add(n); todo.extend(adj[n] - part)
        seen |= part
        if len(part) > len(best):
            best = part
    return best


def _value(series, level, code, years):
    """The first year in `years` that the series has for this unit → (year, value, table url) or None."""
    d = series["levels"].get(level, {}).get(code) or {}
    for y in years:
        v = d.get(str(y))
        if v is not None:
            idx = (series.get("table_of", {}).get(level, {}).get(str(y)) or [None])[0]
            url = series["tables"][idx].split(" ", 1)[0] if idx is not None and series.get("tables") else None
            return [y, v, url]
    return None


def build():
    t0 = time.time()
    rd = lambda p: json.loads((DATA / p).read_text())
    from .indicators import population_series, read_series
    man, travel, hist, roads, counties = (rd("game/manifest.json"), rd("game/travel.json"), rd("history.json"),
                                          rd("living_roads.json"), rd("counties.json"))
    states = rd("states.json")
    scenes = {c["id"]: c for c in man["cities"]}
    ok = _reachable(scenes, travel["legs"])
    cols = counties["columns"]
    geoid = {r[cols.index("name")]: r[cols.index("geoid")] for r in counties["rows"]}
    series = read_series()  # every year as published (indicators.py keeps only the latest in indicators.json)
    pop, inc = population_series(series), series["income_per_capita_monthly"]

    def nearest(x, y):
        best = None
        for sid in ok:
            c = scenes[sid]
            km = math.hypot(c["map"]["x"] - x, c["map"]["y"] - y) * KM_PER_UNIT
            if km <= NEAR_KM and (best is None or km < best[1]):
                best = (sid, km)
        return best[0] if best else None

    def ev(e):
        return dict(id=e["id"], date=e["date"], year=e["year"], category=e["category"], title=e["title"], text=e["text"],
                    title_vi=e.get("title_vi"), text_vi=e.get("text_vi"), cite=e["cite"], place=e.get("place"))

    placed = lambda e: e["x"] is not None and str(e.get("placed", "")).startswith("At ")
    nationwide = lambda e: str(e.get("placed", "")).startswith("Nationwide")
    events = [e for e in hist["events"] if e["year"] is not None and DECADES[0] <= e["year"] < DECADES[-1] + 10]
    scene_of = {e["id"]: nearest(e["x"], e["y"]) for e in events if placed(e)}
    routes = sorted(([n, r["year"], r.get("quote"), r.get("source")] for n, r in roads["routes"].items() if r.get("year")),
                    key=lambda r: (r[1], r[0]))

    stops, prev = [], None
    for d in DECADES:
        in_d = [e for e in events if d <= e["year"] < d + 10]
        cnt = Counter(scene_of[e["id"]] for e in in_d if scene_of.get(e["id"]))
        first = {}
        for e in sorted(in_d, key=lambda e: e["date"]):
            first.setdefault(scene_of.get(e["id"]), e["date"])
        # the scene with the most placed events; ties: the earliest event; never the previous stop when another exists
        cands = sorted((s for s in cnt if s), key=lambda s: (-cnt[s], first[s], s))
        pick = next((s for s in cands if s != prev), cands[0] if cands else None)
        if pick is None:  # no placed event this decade: the national capital's scene
            pick = "hn" if prev != "hn" else "hcm"
        c = scenes[pick]
        mine = [e for e in in_d if scene_of.get(e["id"]) == pick]
        nat = [e for e in in_d if nationwide(e) and e not in mine]
        evs = sorted(mine, key=lambda e: e["date"])[:EVENTS_PER_STOP]
        evs += sorted(nat, key=lambda e: e["date"])[:max(0, EVENTS_PER_STOP - len(evs))]
        code = geoid.get(c["former"] or "") or geoid.get(c["province"])
        yrs = list(range(d, d + 10))
        stats = {}
        if code:
            p = _value(pop, "63", code, yrs)
            if p:
                stats["population"] = dict(year=p[0], value=p[1], unit="people", level="63", area=c["former"] or c["province"],
                                           url=POP_TABLE[0], label=POP_TABLE[1])
            i = _value(inc, "63", code, yrs)
            if i:
                stats["income"] = dict(year=i[0], value=i[1], unit=inc["unit"], level="63", area=c["former"] or c["province"],
                                       url=i[2], label="NSO Statistical Yearbook")
        stops.append(dict(
            decade=d, scene=pick, state=c["state_abbr"], why=dict(placed_events=cnt.get(pick, 0)),
            events=[dict(ev(e), here=e in mine) for e in evs],
            roads=[dict(name=r[0], year=r[1], quote=r[2], source=r[3]) for r in routes if d <= r[1] < d + 10][:ROADS_PER_STOP],
            roads_total=sum(1 for r in routes if d <= r[1] < d + 10),
            stats=stats))
        prev = pick

    # "Hỏi thêm" facts per province (34): the latest population and income at the 2025 borders, the expressways with a
    # quoted opening year whose name says the province, the latest placed History events nearest one of its scenes
    provinces = {}
    for st in states:
        a = st["abbr"]
        i = _value(inc, "34", a, range(2026, 2009, -1)) or None
        evs = sorted((e for e in events if scene_of.get(e["id"]) and scenes[scene_of[e["id"]]]["state_abbr"] == a),
                     key=lambda e: e["date"], reverse=True)[:4]
        names = [n.removeprefix("TP. ") for n in [st["name"], *(st.get("former") or [])]]
        provinces[a] = dict(
            name=st["name"],
            population=dict(year=int(str(st["years"]["population"])[:4]), value=st["population"], url="https://www.nso.gov.vn/",
                            label="NSO Statistical Yearbook") if st.get("population") else None,
            income=dict(year=i[0], value=i[1], unit=inc["unit"], url=i[2], label="NSO Statistical Yearbook") if i else None,
            roads=[dict(name=r[0], year=r[1], source=r[3]) for r in routes if any(n in r[0] for n in names)][-4:],
            events=[ev(e) for e in evs])

    info = {i: dict(title=S.BY_ID[i]["title"], publisher=S.BY_ID[i]["publisher"], url=S.BY_ID[i]["homepage"],
                    license=S.BY_ID[i]["license"]) for i in SRC_IDS if i in S.BY_ID}
    doc = {
        "version": 1, "built": time.strftime("%Y-%m-%d"), "sources": sorted(info), "source_info": info,
        "rules": {
            "decades": f"One stop per decade {DECADES[0]}s–{DECADES[-1]}s; the page starts at the player's decade of "
                       "birth (kept in the browser only, never sent) and goes on to now.",
            "scene": "The stop's scene: History list events of the decade with a specific place (placed 'At …') are "
                     f"given to the nearest scene within {NEAR_KM} km among the scenes the travel network connects "
                     "(the islands have no leg); the scene with the most wins, ties to the earliest event, and never the "
                     "previous stop when another scene has events (so every stop is a trip). A decade without a placed "
                     "event goes to Hà Nội (or TP. Hồ Chí Minh after a Hà Nội stop).",
            "events": f"Up to {EVENTS_PER_STOP}: that scene's events of the decade by date, then events placed "
                      "nationwide (at the capital of the time), each with its cited article (history.json).",
            "roads": "Expressways whose opening year (living_roads.json: OSM opening_date/start_date, Wikidata P1619 or a "
                     f"quoted Vietnamese Wikipedia sentence) falls in the decade, oldest first (up to {ROADS_PER_STOP}; "
                     "roads_total = all of them). OpenStreetMap maps only what is open now.",
            "stats": "The stop's former province (63-province frame; counties.json geoid by the manifest's `former`): "
                     "population (NSO PX-Web V02.03-07, average) and monthly income per head (NSO yearbooks, thousand "
                     "VND, survey years) in the first year of the decade that the series has. The atlas's province "
                     "series start in 2010, so earlier stops have none.",
            "provinces": "For the 'Hỏi thêm' NPC: per province (34, 2025 borders) the population (states.json, NSO) and the "
                         "latest monthly income per head (NSO yearbook series, data/stats/series), "
                         "expressways whose name holds the province's or a former province's name, and the latest 4 "
                         "placed History events whose nearest scene is in the province.",
        },
        "decades": DECADES,
        "stops": stops,
        "provinces": provinces,
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    print(f"    journey.json: {len(stops)} stops ({', '.join(s['scene'] for s in stops)}), "
          f"{sum(len(s['events']) for s in stops)} events, {OUT.stat().st_size // 1024} kB; {time.time() - t0:.1f} s")


if __name__ == "__main__":
    build()
