"""Quest data of the role-play mode (web/data/game/quests.json, phase G3): the facts the daily and weekly quests are
made from, gathered from files the atlas already has, so the page (web/js/ext/game/quests.js) and the Worker
(worker/progress.js, which re-checks every claim) build the same quests from the same bytes. No new facts.

    uv run python -m pipeline.build.game_quests      # after game_city, game_travel and game_passport (reads their output)
"""
from __future__ import annotations

import json
import math
import time

from .. import sources as S
from ..fetch import ROOT

GAME = ROOT / "web" / "data" / "game"
OUT = GAME / "quests.json"
KM_PER_UNIT = 0.2  # atlas map units (world.json km_per_unit)
HARBOUR_KM = 15  # a scene is "coastal" for the dusk-fishing quest when an OSM fishing harbour is this close to its centre
NORTH_LAT = 16.2
# the source behind each passport rule (wonders.json and relics.json list these among their sources)
STAMP_SRC = {"world_heritage": "wikidata", "national_park": "wikipedia_vi_parks", "research_university": "wikipedia_vi_universities",
             "landmark": "wikidata", "special_national_relic": "wikipedia_vi_relics"}  # living.json crop_calendar: hexes north of 16.2°N follow the North row


def build():
    t0 = time.time()
    rd = lambda p: json.loads((ROOT / "web" / "data" / p).read_text())
    man, travel, passport = rd("game/manifest.json"), rd("game/travel.json"), rd("game/passport.json")
    living, seasons, flows, poi = rd("living.json"), rd("seasons.json"), rd("flows.json"), rd("poi.json")
    states = rd("states.json")
    abbr = [s["abbr"] for s in states]
    assert poi["states"] == abbr and len(abbr) == 34
    mcol = poi["cols"]["market"].index("state")
    prov_markets = {a: 0 for a in abbr}
    for row in poi["points"]["market"]:
        prov_markets[poi["states"][row[mcol]]] += 1

    scenes = {}
    for c in man["cities"]:
        best = None
        for h in flows["fishing"]:
            km = math.hypot(h["x"] - c["map"]["x"], h["y"] - c["map"]["y"]) * KM_PER_UNIT
            if km <= HARBOUR_KM and (best is None or km < best[2]):
                best = (h["name"], h["osm"], round(km, 1))
        scenes[c["id"]] = dict(
            state=c["state_abbr"], kind=c["kind"], lat=round(c["lat"], 5), lon=round(c["lon"], 5),
            map=[c["map"]["x"], c["map"]["y"]], half_m=c["half_m"], markets=c["counts"]["markets"],
            region="north" if c["lat"] > NORTH_LAT else "south",
            harbour=dict(name=best[0], osm=best[1], km=best[2]) if best else None)

    centre = {p["abbr"]: p["centre"] for p in passport["provinces"]}
    festivals = [dict(name=f["n"], state=abbr[f["p"]], scene=centre[abbr[f["p"]]], month=f["month"], day=f["day"],
                      solar=f["solar"]) for f in seasons["festivals"]]
    # Trung thu (Tết Trung thu) = day 15 of lunar month 8: the solar dates seasons.json gives that lunar day
    trung = {}
    for f in seasons["festivals"]:
        if f["month"] == 8 and f["day"] == 15:
            for y, d in f["solar"].items():
                assert trung.get(y, d) == d
                trung[y] = d

    ids = sorted(set(living["sources"]) & {"usda_ipad_cropcal", "hnd_amlich"}
                 | set(seasons["sources"]["festivals"]) | {"osm_fishing", "osm_poi"} | set(travel["sources"])
                 | set(passport["sources"]))
    info = {i: dict(title=S.BY_ID[i]["title"], publisher=S.BY_ID[i]["publisher"], url=S.BY_ID[i]["homepage"],
                    license=S.BY_ID[i]["license"]) for i in ids if i in S.BY_ID}
    doc = {
        "version": 1, "built": time.strftime("%Y-%m-%d"), "sources": sorted(info), "source_info": info,
        "rules": {
            "scenes": "Every scene of manifest.json: province, kind, centre (lat, lon; atlas map x, y), half side in "
                      "metres, OSM marketplaces in its square (manifest counts.markets), region = north when the "
                      f"centre is north of {NORTH_LAT}°N (the crop calendar's rule), harbour = the nearest "
                      f"OpenStreetMap fishing harbour of flows.json within {HARBOUR_KM} km of the centre (null: none).",
            "prov_markets": "OpenStreetMap marketplaces per province (poi.json market points, amenity=marketplace).",
            "crop": "living.json crop_calendar as it is (USDA FAS IPAD rice calendar, North and South rows).",
            "festivals": "seasons.json festivals (Vietnamese Wikipedia list, placed ones; lunar day → solar date by "
                         "Hồ Ngọc Đức's calendar), each with its province's centre scene (passport.json).",
            "tet": "living.json tet dates (mùng 1 Tết per year, Hồ Ngọc Đức, UTC+7).",
            "trung_thu": "The solar date of day 15 of lunar month 8 per lunar year, from seasons.json festivals held "
                         "on that day (Hồ Ngọc Đức, UTC+7); only the years that table covers.",
            "legs": "travel.json legs as [id, mode, a, b, km] (km estimated; undirected).",
            "stamps": "passport.json landmark stamps that lie inside a scene, as [stamp, scene, x, y, source id] (atlas "
                      "map units; the source the stamp's rule comes from: wonders.json / relics.json sources).",
            "travel": "travel.json stats: legs per mode and the rail distance Hà Nội → TP. Hồ Chí Minh; the number of "
                      "provinces in passport.json.",
        },
        "scenes": scenes,
        "prov_markets": prov_markets,
        "crop": living["crop_calendar"],
        "festivals": festivals,
        "tet": living["tet"]["dates"],
        "trung_thu": dict(sorted(trung.items())),
        "legs": [[l["id"], l["mode"], l["a"], l["b"], l["km"]] for l in travel["legs"]],
        "stamps": [[s["stamp"], s["scene"], s["x"], s["y"], STAMP_SRC[s["rule"]]] for s in passport["stamps"] if s["scene"]],
        "travel": dict(legs=travel["stats"]["legs"], hn_hcm_rail_km=travel["stats"]["hn_hcm_rail_km"],
                       provinces=len(passport["provinces"])),
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    print(f"    quests.json: {len(scenes)} scenes ({sum(1 for s in scenes.values() if s['harbour'])} with a harbour), "
          f"{len(festivals)} festivals, {len(doc['legs'])} legs, {len(doc['stamps'])} stamps, "
          f"{OUT.stat().st_size // 1024} kB; {time.time() - t0:.1f} s")


if __name__ == "__main__":
    build()
