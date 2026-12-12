"""OpenStreetMap around the tier-A landmarks that stand outside the scene squares (vnkit_lm.py models them; the
country layer places them): one pass over the extract → tools/blender/lm/sites.json, per site {lon, lat (the frame
origin), osm_date, ways: [{osm, tags, pts (m: x east, y north of the origin), closed}], nodes: [{osm, tags, x, y}]}.

    uv run --group h3 python tools/blender/osm_sites.py
"""
import json
import math
from pathlib import Path

import osmium

ROOT = Path(__file__).resolve().parents[2]
PBF = ROOT / "data/raw/big/h3_osm_vietnam/vietnam-261127.osm.pbf"
OUT = Path(__file__).resolve().parent / "lm" / "sites.json"
R_M = 6371008.8
# site → (lon, lat, radius m): the origin is refined to the main feature's centroid by each model module
SITES = {
    "hue": (107.5790, 16.4660, 420), "thienmu": (107.5446, 16.4535, 160), "vanmieu": (105.8355, 21.0287, 260),
    "badinh": (105.8342, 21.0362, 220), "cauvang": (107.99624, 15.99483, 160), "hoian": (108.3262, 15.8772, 90),
    "ponagar": (109.1953, 12.2654, 130), "myson": (108.1245, 15.7632, 450),
    "cantho": (105.81214, 10.03445, 1400), "cairang": (105.74501, 10.00316, 450), "chuadoi": (105.97189, 9.57864, 250),
    "kontum": (108.02350, 14.34650, 1500), "lungcu": (105.31632, 23.36346, 150), "denhung": (105.32418, 21.36961, 450),
    "sapa": (103.84228, 22.33512, 150), "trangan": (105.91808, 20.25276, 300), "tayninh": (106.13349, 11.30387, 300),
    "kega": (107.99158, 10.69529, 250), "dk1": (110.65000, 8.15000, 200),
    "dalat": (108.45445, 11.94158, 250), "haiphong": (106.68182, 20.85750, 200),
}
KEYS = ("building", "building:part", "historic", "man_made", "amenity", "tourism", "barrier", "natural", "waterway",
        "bridge", "highway", "religion", "wikidata", "leisure", "landuse", "water", "area")
KEEP = KEYS + ("name", "name:vi", "name:en", "height", "min_height", "building:levels", "roof:shape", "roof:height",
               "building:colour", "roof:colour", "building:material", "roof:material", "layer", "start_date", "ruins",
               "wikipedia", "denomination", "width")


def main():
    loc = {k: (lo, la, r, R_M * math.pi / 180) for k, (lo, la, r) in SITES.items()}
    out = {k: dict(lon=lo, lat=la, radius=r, osm_date="2026-11-27", ways=[], nodes=[]) for k, (lo, la, r) in SITES.items()}

    def xy(k, lon, lat):
        lo, la, r, ky = loc[k]
        return round((lon - lo) * ky * math.cos(math.radians(la)), 2), round((lat - la) * ky, 2)

    def near(lon, lat):
        for k, (lo, la, r, ky) in loc.items():
            if abs(lat - la) * ky < r and abs(lon - lo) * ky * math.cos(math.radians(la)) < r:
                yield k

    fp = osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.KeyFilter(*KEYS))
    for o in fp:
        tags = {k: o.tags.get(k) for k in KEEP if o.tags.get(k) is not None}
        if o.is_node():
            if not (tags.get("name") or tags.get("historic") or tags.get("man_made")):
                continue
            for k in near(o.location.lon, o.location.lat):
                x, y = xy(k, o.location.lon, o.location.lat)
                out[k]["nodes"].append(dict(osm=f"node/{o.id}", tags=tags, x=x, y=y))
        elif o.is_way():
            ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(ll) < 2:
                continue
            hit = set()
            for lon, lat in ll:
                hit.update(near(lon, lat))
            for k in hit:
                out[k]["ways"].append(dict(osm=f"way/{o.id}", tags=tags, closed=ll[0] == ll[-1],
                                           pts=[c for lon, lat in ll for c in xy(k, lon, lat)]))
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    for k, v in out.items():
        print(k, len(v["ways"]), "ways", len(v["nodes"]), "nodes")


if __name__ == "__main__":
    main()
