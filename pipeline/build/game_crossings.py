"""Level crossings: every place where a railway meets a road at one level (OpenStreetMap railway=level_crossing), with
what protects it as far as it was mapped.

    uv run python -m pipeline build game_crossings       # needs the h3 group (osmium): uv sync --group h3

Writes web/data/game/crossings.json, read by web/js/ext/game/systems/crossings.js. Skips with a message when the extract is absent.
"""
from __future__ import annotations

import collections
import json

from . import game_city as G

OUT = G.OUT / "crossings.json"
BARRIER = {"no": 1, "half": 2, "double_half": 3, "full": 4, "yes": 4, "gate": 4}  # 0: nobody mapped it
YES = {"yes": 2, "no": 1}


def row(lon, lat, t):
    b = max((BARRIER.get(v.strip(), 0) for v in (t.get("crossing:barrier") or "").split(";")), default=0)
    light = 2 if t.get("crossing:light") not in (None, "no", "yes") else YES.get(t.get("crossing:light"), 0)
    bell = 2 if t.get("crossing:bell") not in (None, "no", "yes") else YES.get(t.get("crossing:bell"), 0)
    return [round(lon, 6), round(lat, 6), b, light, bell]


def build(pbf=None):
    pbf = pbf or G.PBF
    if not pbf.exists():
        print("game_crossings: the OpenStreetMap extract is absent; skipped (fetch it with `python -m pipeline fetch h3_osm_vietnam`)")
        return
    import osmium
    rows = []
    for o in osmium.FileProcessor(str(pbf), osmium.osm.NODE).with_filter(osmium.filter.TagFilter(("railway", "level_crossing"))):
        rows.append(row(o.lon, o.lat, {x.k: x.v for x in o.tags}))
    rows.sort()
    n = collections.Counter(r[2] for r in rows)
    doc = dict(version=1, osm_date=G.OSM_DATE, source="h3_osm_vietnam",
               rules=["Map data © OpenStreetMap contributors, ODbL 1.0. rows: [lon, lat, barrier, lamps, bell] of each node "
                      "railway=level_crossing. barrier: 0 not mapped, 1 none, 2 half, 3 two halves, 4 full; lamps and bell: "
                      "0 not mapped, 1 no, 2 yes. What is not mapped is inferred in the game from the road and said to be so."],
               assumed={"note": "Not measured: what the map does not say, and the rule the game fills it in by. Each crossing of the plan names its own in c.assumed.",
                        "kind": "mapped barrier 3 or 4 (whole road shut): moved by hand by a guard; 2 (half) or not mapped: automatic",
                        "barrier": "not mapped: a whole barrier where a street for cars crosses, none at a lane",
                        "lamps": "not mapped: where there is a barrier",
                        "bell": "not mapped: where there are lamps",
                        "house": "only beside a barrier moved by hand, where there is room"},
               totals=dict(rows=len(rows), barrier={str(k): n[k] for k in sorted(n)}, lamps=sum(r[3] == 2 for r in rows), bell=sum(r[4] == 2 for r in rows)),
               rows=rows)
    head = json.dumps({k: v for k, v in doc.items() if k != "rows"}, ensure_ascii=False)[:-1]
    OUT.write_text(head + ',"rows":[\n' + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]}\n")
    print(f"    {len(rows)} level crossings; {doc['totals']}")


if __name__ == "__main__":
    assert row(1, 2, {}) == [1, 2, 0, 0, 0]
    assert row(1, 2, {"crossing:barrier": "yes;double_half", "crossing:light": "yes", "crossing:bell": "no"}) == [1, 2, 4, 2, 1]
    print("ok")
