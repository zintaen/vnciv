"""Schools as places for daily life (divlife stream): web/data/schools.json from the OpenStreetMap schools already
downloaded for the poi stream (data/raw/osm_poi/schools.json, amenity=school). Read by core/life (school gate scenes:
arrival, dismissal, the Monday flag ceremony) in the atlas (ext/people life2d.js) and the role-play (ext/game/life3d.js)."""
import re

from ..fetch import manifest
from ..store import write_web
from .ext_poi import World, Placer, osm, centre, name_of, dedup
# the school level from the name (Vietnamese and English); 0 unknown
LEVELS = [(1, r"mầm non|mẫu giáo|nhà trẻ|kindergarten|preschool"), (2, r"tiểu học|primary"),
          (3, r"trung học cơ sở|thcs|secondary"), (4, r"trung học phổ thông|thpt|high school"), (2, r"liên cấp")]


def level(nm):
    for k, rx in LEVELS:
        if nm and re.search(rx, nm, re.I):
            return k
    return 0


def build():
    W = World()
    P = Placer(W)
    rows = []
    for e in osm("osm_poi", "schools.json"):
        t = e.get("tags", {})
        p = P(*centre(e))
        if p:
            nm = name_of(t)
            rows.append([*p[:2], nm, p[2], level(nm)])
    rows = dedup(rows)
    doc = {
        "version": 1,
        "sources": ["osm_poi"],
        "retrieved": manifest("osm_poi").get("schools.json", {}).get("retrieved"),
        "rules": ["OpenStreetMap features tagged amenity=school (nodes, and ways / relations by their centre), placed in "
                  "a province by the atlas's outlines; outside Vietnam's land left out; the same name within the poi "
                  "stream's dedup distance merged.",
                  "level: from the name only (1 mầm non / kindergarten, 2 tiểu học / primary or liên cấp, 3 THCS / lower "
                  "secondary, 4 THPT / upper secondary, 0 unknown). Mapping is far better in cities: absence is not data.",
                  "Used for illustrative school-gate life (core/life activities 'school' and 'flag'): the hours are typical "
                  "(HCMC 2025–26 school hours, diversity.json), not this school's timetable."],
        "states": list(W.states),
        "cols": ["x", "y", "name", "state", "level"],
        "rows": rows,
    }
    write_web("schools.json", doc)
    print(f"  schools.json: {len(rows)} schools")
