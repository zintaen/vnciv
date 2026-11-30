"""Culture & tourism themes: per-province counts from the atlas's own culture datasets, appended to
web/data/lenses.json (34 provinces; every hex takes its province's value). No download: it reads web/data/relics.json,
sacred_relics.json, geo.json, poi.json, sacred.json, wonders.json and states.json, so it runs after the builders that
write them (the file name sorts after ext_geo, ext_poi and ext_sacred*; wonders runs before every ext_*).

A province with nothing counted gets 0. Each lens's description states what was counted, from which file, and the year.
Earlier copies of this builder's own lenses are replaced; no other lens is touched.
"""
from __future__ import annotations

import json
import re
from collections import Counter

from ..admin import NEW, fold, old_units
from ..fetch import ROOT
from ..store import load_web, write_web
from .common import World

RAMPS = json.loads((ROOT / "pipeline" / "ramps.json").read_text())
NEW_OF = {fold(n.removeprefix("TP. ")): a for n, (a, _) in NEW.items()} | {fold(u["name"].removeprefix("TP. ")): NEW[u["new"]][0] for u in old_units()}
UNIT_RE = re.compile(r"(?:tỉnh|thành phố)\s+([^,.;:()]+)", re.I)


def provinces_named(text):
    """The 2025 provinces a place cell names after "tỉnh" / "thành phố" (a former province counts in its 2025
    province); a district-level city such as "thành phố Gò Công" matches none. With none, the cell's last part
    when it is a province name ("Phường Tam Chúc, Ninh Bình")."""
    out = []
    for m in UNIT_RE.finditer(text or ""):
        a = NEW_OF.get(fold(m.group(1).strip()))
        if a and a not in out:
            out.append(a)
    last = NEW_OF.get(fold((text or "").split(",")[-1].strip(" .")))
    return out or ([last] if last else [])


def special_relics():
    """Counter{abbr} of the special national relics (relics.json): a placed relic in its province; an unplaced one in
    every province its place cell names. Returns (counts, listed, multi)."""
    R = load_web("relics.json")
    st = R["states"]
    c = Counter(st[r[3]] for r in R["relics"])
    multi = 0
    for u in R["unplaced"]:
        ps = provinces_named(u["location"])
        assert ps, u
        multi += len(ps) > 1
        c.update(ps)
    # cross-check: the relics sacred_relics.json places by its own rules lie in the province the place cell names
    S = load_web("sacred_relics.json")
    loc = {u["name"]: u["location"] for u in R["unplaced"]}
    for p in S["special_placed"]:
        if p["name"] in loc and S["states"][p["state"]] not in provinces_named(loc[p["name"]]):
            print(f"    sacred_relics.json places {p['name']} in {S['states'][p['state']]}; its place cell: {loc[p['name']]}")
    assert len(R["relics"]) + len(R["unplaced"]) == R["listed"]
    return c, R["listed"], multi


def festivals():
    """Counter{abbr} of the festivals placed in one province: geo.json's, plus those sacred_relics.json places that
    geo.json left unplaced."""
    G, S = load_web("geo.json"), load_web("sacred_relics.json")
    c = Counter(G["states"][f["p"]] for f in G["festivals"])
    names = {f["n"] for f in G["festivals"]}
    extra = [f for f in S["festivals_placed"] if f["name"] not in names]
    c.update(S["states"][f["state"]] for f in extra)
    return c, len(G["festivals"]) + len(extra), len(S["festivals_nationwide"]), len(S["festivals_unplaced"])


def lens(lid, name, icon, emoji, unit, fmt, ramp, source, year, desc, by, W, agg, note=None):
    abbr = list(W.states)
    vals = [by.get(abbr[o], 0) if o >= 0 else None for o in W.owner]
    v = sorted(x for x in vals if x is not None)
    lo, hi = v[int(len(v) * 0.02)], v[min(len(v) - 1, int(len(v) * 0.98))]
    d = {"id": lid, "group": "culture", "name": name, "icon": icon, "emoji": emoji, "unit": unit, "format": fmt,
         "scale": "linear", "domain": [lo, hi] if hi > lo else [v[0], v[-1]], "ramp": RAMPS[ramp], "higher_is": "neutral",
         "source": source, "year": year, "level": "34", "agg": agg, "nature": "measured", "description": desc,
         "values": vals}
    if note:
        d["note"] = note
    return d


def build():
    W = World()
    states = {s["abbr"]: s for s in load_web("states.json")}
    assert set(states) == set(W.states)

    rel, listed, multi = special_relics()
    fes, n_fes, n_nation, n_unpl = festivals()
    G = load_web("geo.json")
    crafts = Counter(G["states"][c["p"]] for c in G["crafts"])
    P = load_web("poi.json")
    i_state = P["cols"]["worship"].index("state")
    worship = Counter(P["states"][w[i_state]] for w in P["points"]["worship"])
    assert sum(worship.values()) == load_web("sacred.json")["worship"]["count"]
    per100k = {a: round(worship.get(a, 0) / s["population"] * 1e5, 2) for a, s in states.items()}
    WD = load_web("wonders.json")
    wh = [w for w in WD["wonders"] if w["rule"] == "world_heritage"]
    whc = Counter(w["state"] for w in wh)
    wh_year = next(r["year"] for r in WD["rules"] if r["id"] == "world_heritage")
    yr = lambda f: str(load_web(f)["vintage"])
    osm_year = re.search(r"OpenStreetMap retrieved (\d{4})", yr("poi.json")).group(1)
    wiki_year = re.search(r"Vietnamese Wikipedia list retrieved (\d{4})", yr("sacred_relics.json")).group(1)

    lenses = [
        lens("relics_special", "Special national relics", "w-landmark", "🏛️", "special national relics", "int",
             "faith", "wikipedia_vi_relics", wiki_year,
             f"Special national relics (di tích quốc gia đặc biệt) in each province, from web/data/relics.json: all "
             f"{listed} relics of the Vietnamese Wikipedia list (retrieved {wiki_year}), which follows the Prime "
             "Minister's ranking decisions. A relic on the map counts in its province; one the map cannot place "
             "counts in every province its place cell names (tỉnh / thành phố, a former province in its 2025 "
             f"province); {multi} name several provinces and count in each.", rel, W, "sum",
             note="A count, not a measure of importance or size: a relic complex counts once."),
        lens("festivals", "Festivals", "y-culture", "🎎", "festivals", "int", "veterans", "wikipedia_vi_festivals",
             wiki_year,
             f"Festivals held in each province: the {n_fes} festivals of the table “Danh sách một số lễ hội” "
             f"(Vietnamese Wikipedia article Lễ hội Việt Nam, retrieved {wiki_year}) that web/data/geo.json and "
             "sacred_relics.json place in one province.",
             fes, W, "sum",
             note=f"A short list of well-known festivals, not a census: {n_nation} nationwide festivals (Tết Trung thu "
                  f"…) and {n_unpl} with no single place are not counted. Most provinces have none on the list."),
        lens("craft_villages", "Craft villages (mapped)", "i-arts", "🏺", "craft villages mapped", "int", "amenities",
             "osm_geo", osm_year,
             f"Craft villages mapped in OpenStreetMap (retrieved {osm_year}) in each province, from web/data/geo.json: "
             "features named as craft villages (Làng nghề …, or Làng + a craft such as gốm, lụa, đúc, mây).",
             crafts, W, "sum",
             note="What volunteers have mapped, not the official register of recognised craft villages: a 0 means "
                  "none mapped, not none there."),
        lens("worship_places", "Places of worship (mapped)", "l-faith", "🛕", "places of worship per 100,000 residents",
             "float", "faith", "osm_poi", osm_year,
             f"Places of worship mapped in OpenStreetMap (retrieved {osm_year}; pagodas, communal houses, temples, "
             "shrines, churches and others, as typed in web/data/sacred.json) in each province, from "
             "web/data/poi.json, per 100,000 residents (the province's average population 2025, NSO, "
             "web/data/states.json).", per100k, W, "weighted:population",
             note="What volunteers have mapped, not an official count: cities are mapped far more completely than "
                  "the countryside."),
        lens("world_heritage", "UNESCO World Heritage", "w-landmark", "🌏", "World Heritage sites", "int", "forest",
             "wikidata", str(wh_year),
             f"UNESCO World Heritage sites in each province, from web/data/wonders.json ({len(wh)} sites, the World "
             f"Heritage list as of {wh_year} via Wikidata). A site counts once, in the province of its map point.",
             whc, W, "sum",
             note="A site that spans several provinces (Yên Tử – Vĩnh Nghiêm – Côn Sơn, Kiếp Bạc) counts only where "
                  "its point lies."),
    ]
    L = load_web("lenses.json")
    ids = {l["id"] for l in lenses}
    L["lenses"] = [l for l in L["lenses"] if l["id"] not in ids] + lenses
    if "culture" not in {g["id"] for g in L["groups"]}:
        L["groups"].append({"id": "culture", "name": "Culture & tourism"})
    write_web("lenses.json", L)
    print(f"    {len(lenses)} culture lenses: relics {sum(rel.values())}, festivals {sum(fes.values())}, crafts "
          f"{sum(crafts.values())}, worship {sum(worship.values())}, World Heritage {sum(whc.values())}")
