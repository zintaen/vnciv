"""home.json: what the welcome card "Hôm nay ở quê bạn" (P1, web/js/ext/home/) needs from two data files the site does
not ship yet (pipeline/licences.py NOT_SHIPPED: flora.json ~150 kB gz, livelihood.json): flora.json's flower / fruit
sights and livelihood.json's market days, copied as they are (no new data; their sources and rules come along)."""
from __future__ import annotations

from ..store import load_web, write_web

SIGHT_KEYS = ("id", "kind", "vi", "en", "months", "source", "source_title", "x", "y")
MARKET_KEYS = ("id", "vi", "en", "kind", "days", "lunar", "wiki", "src")


def build():
    flora, liv = load_web("flora.json"), load_web("livelihood.json")
    if not flora or not liv:
        raise SystemExit("ext_home: build ext_flora and ext_livelihood first")
    sights = [{k: s[k] for k in SIGHT_KEYS if s.get(k) is not None} for s in flora["sights"]]
    # a market with no position (Chợ tình Sa Pa: none in OpenStreetMap or Wikidata) has no province: left out
    markets = [{**{k: m[k] for k in MARKET_KEYS if m.get(k) is not None}, "state": m["at"]["state"]}
               for m in liv["markets"] if m.get("at", {}).get("state")]
    write_web("home.json", {
        "version": 1,
        "sources": {"sights": flora["sources"]["sights"], "markets": liv["sources"]["markets"]},
        "rules": {"sights": "flora.json sights (flowers and fruit), copied: " + flora["rules"]["sights"],
                  "markets": "livelihood.json markets with a position, copied (state = its 2025 province): "
                             + liv["rules"]["markets"]},
        "sights": sights, "markets": markets})
    check(load_web("home.json"))


def check(d):
    assert d["sights"] and d["markets"], "home.json: empty"
    for s in d["sights"]:
        assert s["months"] and all(1 <= m <= 12 for m in s["months"]) and s["source"].startswith("https://"), s
    for m in d["markets"]:
        assert m["state"] and (m.get("days") or m.get("lunar")), m
        assert all(1 <= x <= 7 for x in m.get("days", [])), m  # ISO weekdays, 7 = Sunday
