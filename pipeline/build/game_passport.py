"""Passport of the role-play mode (web/data/game/passport.json): for each of the 34 provinces, its scenes (the 63 former
seats and the two archipelagos, web/data/game/manifest.json) and its landmark stamps: the atlas's wonders (UNESCO
World Heritage sites, national parks, national and regional universities, curated landmarks: wonders.json) and the
special national relics (di tích quốc gia đặc biệt: relics.json) that have a position. No new facts: every item is
copied from those files with its source ids.

    uv run python -m pipeline.build.game_passport      # after game_city (reads its manifest); not an ext_* builder
"""
from __future__ import annotations

import json
import time

from ..fetch import ROOT
from ..geo import MapProjection
from .game_city import MANIFEST, slug
from .world import FRAME, MARGIN

OUT = ROOT / "web" / "data" / "game" / "passport.json"


def scene_of(cities, lon, lat):
    """The id of the scene whose square holds the point, or None."""
    for c in cities:
        w, s, e, n = c["bounds"]
        if w <= lon <= e and s <= lat <= n:
            return c["id"]
    return None


def build():
    t0 = time.time()
    proj = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)
    states = json.load(open(ROOT / "web/data/states.json"))
    man = json.loads(MANIFEST.read_text())
    wonders = json.load(open(ROOT / "web/data/wonders.json"))
    relics = json.load(open(ROOT / "web/data/relics.json"))
    cities = man["cities"]
    stamps = []
    for w in wonders["wonders"]:
        lon, lat = proj.inverse(w["x"], w["y"])
        stamps.append(dict(stamp=f"wonder:{w['id']}", name=w["name"], short=w.get("short"), name_en=w.get("name_en"),
                           kind=w["kind"], rule=w["rule"], state_abbr=w["state"], x=w["x"], y=w["y"],
                           lon=round(lon, 5), lat=round(lat, 5), scene=scene_of(cities, lon, lat),
                           year=(w.get("metrics") or {}).get("inscribed"), sources=wonders["sources"], file="wonders.json"))
    cols = relics["cols"]
    seen = set()
    for row in relics["relics"]:
        r = dict(zip(cols, row))
        lon, lat = proj.inverse(r["x"], r["y"])
        key = f"relic:{slug(r['name'])}"
        assert key not in seen, key
        seen.add(key)
        stamps.append(dict(stamp=key, name=r["name"], short=r.get("article"), name_en=None, kind="relic",
                           rule="special_national_relic", state_abbr=relics["states"][r["state"]], x=r["x"], y=r["y"],
                           lon=round(lon, 5), lat=round(lat, 5), scene=scene_of(cities, lon, lat), year=r["year"],
                           category=r["category"], sources=relics["sources"], file="relics.json"))
    provinces = []
    for s in sorted(states, key=lambda s: s["name"]):
        sc = [c for c in cities if c["state_abbr"] == s["abbr"]]
        provinces.append(dict(
            abbr=s["abbr"], name=s["name"], former=s["former"],
            centre=next(c["id"] for c in sc if c["kind"] == "centre"),
            scenes=[c["id"] for c in sorted(sc, key=lambda c: ("centre", "seat", "island").index(c["kind"]))],
            stamps=[t["stamp"] for t in stamps if t["state_abbr"] == s["abbr"]]))
    doc = {
        "version": 1, "built": time.strftime("%Y-%m-%d"),
        "sources": sorted(set(wonders["sources"]) | set(relics["sources"]) | set(man["sources"])),
        "rules": {
            "provinces": "The 34 provinces of 2025 (states.json) with their former provinces; centre = the scene of "
                         "the province's administrative centre; scenes = every scene in the province (manifest.json).",
            "stamps": "One stamp per scene ('city:<scene id>', the client's own key) and one per landmark: every "
                      "wonders.json item ('wonder:<id>': World Heritage, national parks, national and regional "
                      "universities, curated landmarks; their rules in wonders.json) and every special national relic "
                      "of relics.json that has a position ('relic:<name slug>'; " + str(len(relics["unplaced"])) +
                      " listed relics have none and are left out). scene = the scene whose square holds the landmark "
                      "(null: outside every scene; the stamp is given on arrival in the province or when the "
                      "game reaches it some other way). Positions in atlas map units (x, y) and degrees.",
            "vintage": {"wonders": wonders["vintage"], "relics": relics["vintage"]},
        },
        "provinces": provinces,
        "stamps": stamps,
        "stats": {"provinces": len(provinces), "scenes": len(cities), "stamps": len(stamps),
                  "by_rule": {k: sum(t["rule"] == k for t in stamps) for k in sorted({t["rule"] for t in stamps})},
                  "in_a_scene": sum(t["scene"] is not None for t in stamps), "relics_unplaced": len(relics["unplaced"])},
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    print(f"    passport.json: {len(provinces)} provinces, {len(stamps)} stamps ({doc['stats']['in_a_scene']} in a "
          f"scene), {OUT.stat().st_size // 1024} kB; {time.time() - t0:.1f} s")


if __name__ == "__main__":
    build()
