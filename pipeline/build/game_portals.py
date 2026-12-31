"""The mouths of the country's long tunnels: where a tunnel of OpenStreetMap (roads 300 m and more, which the street tiles leave out; railways 60 m) meets the open line.

    uv run python -m pipeline build game_portals       # needs the h3 group (osmium): uv sync --group h3

Writes web/data/game/portals.json, drawn by web/js/ext/game/world/portals.js. Skips with a message when the extract is absent.
"""
from __future__ import annotations

import collections
import json
import math

from . import game_city as G
from . import game_profiles as P

OUT = G.OUT / "portals.json"
LONG = {False: 300, True: 60}  # m: of a road's tunnel, of a railway's


def length(p):
    return sum(math.hypot((b[0] - a[0]) * math.cos(math.radians(a[1])) * 111320, (b[1] - a[1]) * 110574) for a, b in zip(p, p[1:]))


def mouths(ways):
    """[[lon, lat, the way in (degrees from east, north about), 1 a railway's]] of game_profiles.lines' ways: a chain of tunnel ways counts whole."""
    tube = [w for w in ways if w[3]]
    use = collections.Counter(n for w in ways for n in {w[6][0], w[6][-1]})
    up = list(range(len(tube)))

    def top(i):
        while up[i] != i:
            i = up[i]
        return i

    ends = collections.defaultdict(list)
    for i, w in enumerate(tube):
        for n in (w[6][0], w[6][-1]):
            ends[n, w[1] == P.RAIL].append(i)
    for v in ends.values():
        for j in v[1:]:
            up[top(v[0])] = top(j)
    long = collections.Counter()
    for i, w in enumerate(tube):
        long[top(i)] += length(w[7])
    out = []
    for i, w in enumerate(tube):
        rail = w[1] == P.RAIL
        if long[top(i)] < LONG[rail]:
            continue
        for n, p in ((w[6][0], w[7]), (w[6][-1], w[7][::-1])):
            if len(ends[n, rail]) == 1 and use[n] > 1:
                a, b = p[0], p[1]
                out.append([round(a[0], 6), round(a[1], 6), round(math.degrees(math.atan2(b[1] - a[1], (b[0] - a[0]) * math.cos(math.radians(a[1]))))), int(rail)])
    return sorted(out)


SPAN_RULE = "spans: [lon, lat, lon, lat, m] the two towers of a great bridge's main span (the map's bridge:support) and the published length between them, sources in pipeline/build/bridge_heights.json: no pier stands between them"


def trusses():
    """[[lon, lat, lon, lat]] from end to end of every railway bridge that the map names a truss (bridge:structure=truss)."""
    import osmium
    out = []
    for o in osmium.FileProcessor(str(P.PBF)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.TagFilter(("bridge:structure", "truss"))):
        if o.tags.get("railway") == "rail" and o.tags.get("bridge", "no") != "no":
            out.append([round(v, 6) for q in (o.nodes[0], o.nodes[-1]) for v in (q.lon, q.lat)])
    return sorted(out)


def build():
    if not P.PBF.exists():
        print("game_portals: the OpenStreetMap extract is absent; skipped (fetch it with `python -m pipeline fetch h3_osm_vietnam`)")
        return
    rows = mouths(P.lines([102, 7, 118, 24]))
    doc = dict(version=1, osm_date=G.OSM_DATE, source="h3_osm_vietnam",
               rules=["Map data © OpenStreetMap contributors, ODbL 1.0. rows: [lon, lat, the way into the hill in degrees from east (north 90), 1 a railway's | 0 a road's] of each end of a tunnel: roads 300 m and more, railways 60 m. "
                      "The place is the map's; the portal is not measured: one plain frame of concrete for all of them, as wide as its road is drawn."],
               truss_rule="truss: [lon, lat, lon, lat] of the railway bridges the map names a truss; every other one is a plain slab, its kind not known",
               truss=trusses(), span_rule=SPAN_RULE, spans=[[*q, r["span"]] for r in json.loads((G.ROOT / "pipeline/build/bridge_heights.json").read_text())["clear"] for q in r.get("towers", [])], rows=rows)
    head = json.dumps({k: v for k, v in doc.items() if k != "rows"}, ensure_ascii=False)[:-1]
    OUT.write_text(head + ',"rows":[\n' + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]}\n")
    print(f"    {len(rows)} tunnel mouths, {sum(r[3] for r in rows)} of railways")


if __name__ == "__main__":
    line = lambda i, tu, a, b, n: (i, 2, False, tu, False, 0, [a, b], n)  # noqa: E731
    W = [line(1, False, 1, 2, [(106.0, 20.0), (106.01, 20.0)]), line(2, True, 2, 3, [(106.01, 20.0), (106.012, 20.0)]), line(3, True, 3, 4, [(106.012, 20.0), (106.014, 20.0)]), line(4, False, 4, 5, [(106.014, 20.0), (106.02, 20.0)]),
         line(5, True, 5, 6, [(106.02, 20.0), (106.0201, 20.0)])]
    assert mouths(W) == [[106.01, 20.0, 0, 0], [106.014, 20.0, 180, 0]], mouths(W)
    print("ok")
