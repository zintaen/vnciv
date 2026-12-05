"""Life places for the role-play (F1 parity): web/data/life_places.json, the atlas's own records of the places core/life
fills, cut to what the role-play needs to give a place the atlas's identity (core/life.js lifePlace): its position, kind
and weekday, plus every commune's density (core/life.js landcoverOf). Read from the atlas's files, so it runs after
them (builders run by name: "sitelife" sorts after communes, diversity, livelihood and poi):
  pagoda, church  poi.json worship points (church: religion christian, as the atlas draws them), flat [x, y, …]
  park            diversity.json parks, flat [x, y, …]
  market          livelihood.json markets with days and a position, flat [x, y, weekday (0 = Sunday), …]
  density         communes.json, flat [x, y, people per km², …]
Positions in map units, exactly as in their files (the place id is the kind and the position: both views compute it
from the same numbers). ext/game/life3d.js fetches it with the scene's life, never at first paint."""
from ..store import WEB, write_web
import json


def doc():
    rd = lambda n: json.loads((WEB / f"{n}.json").read_text())  # noqa: E731
    poi, com, div, liv = rd("poi"), rd("communes"), rd("diversity"), rd("livelihood")
    chr_ = poi["religions"].index("christian")
    W = poi["points"]["worship"]
    flat = lambda rows: [v for r in rows for v in r]  # noqa: E731
    src = sorted({"osm_poi", "osm_city_parks", *liv["sources"]["markets"], *com["sources"]})
    return {
        "version": 1,
        "sources": src,
        "rules": {"what": "The atlas's places with daily life (worship, parks, weekly markets) and every commune's density, "
                          "copied from poi.json, diversity.json, livelihood.json and communes.json so the role-play gives "
                          "each place the atlas's identity and land cover (core/life.js)."},
        "pagoda": flat([r[0], r[1]] for r in W if r[4] != chr_),
        "church": flat([r[0], r[1]] for r in W if r[4] == chr_),
        "park": flat([r[0], r[1]] for r in div["parks"]),
        "market": flat([m["at"]["x"], m["at"]["y"], m["days"][0] % 7] for m in liv["markets"] if m.get("days") and m.get("at")),
        "density": flat([c["x"], c["y"], round(c["density"])] for c in com["communes"] if c.get("density") is not None),
    }


def build():
    write_web("life_places.json", doc())
