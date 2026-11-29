"""Living land (web/js/ext/land): where the map's industry, power and coastal farms are, for the ambient motion.

Writes web/data/land.json: positions (map units) of industrial parks and thermal power plants (smoke / steam), hydro
dams (spillway foam), wind turbines and wind farms (rotors turning with the GFS wind), solar farms (glints by sun
angle), salt fields and aquaculture ponds. Every list comes from OpenStreetMap (osm_geo, osm_power, osm_land) through
the rules in RULES; the motion drawn on them is illustrative and the browser says so.
"""
from __future__ import annotations

import json
import math

from ..fetch import RAW
from ..store import load_web, write_web
from .common import World
from .resources import parse_mw

THERMAL = {"coal": 1, "gas": 2, "oil": 2, "gas;oil": 2}  # plant:source → plume kind (1 coal smoke, 2 gas / oil steam)
THERMAL_MIN_MW = 50
DAM_MIN_MW = 30
SOLAR_MIN_HA = 5   # by bounding box, or SOLAR_MIN_MW
SOLAR_MIN_MW = 5
POND_MIN_HA = 1
NOT_IN_SERVICE = ("disused", "abandoned", "construction", "construction:power", "planned:power", "proposed:power")  # as resources.py
RULES = {
    "plumes": "Industrial parks of OpenStreetMap with at least 100 ha (geo.json parks), and coal, gas and oil power "
              f"plants (OpenStreetMap power=plant) of at least {THERMAL_MIN_MW} MW or with no capacity tag, in service (plants tagged "
              "disused, abandoned, under construction, planned or proposed are left out). kind 0 = park "
              "(size in ha), 1 = coal plant, 2 = gas / oil plant (size in MW, 0 = untagged). The smoke and steam drawn "
              "are illustrative: no emission data.",
    "dams": f"Hydropower dams of geo.json (OpenStreetMap dams matched to hydropower plants) of at least {DAM_MIN_MW} MW. "
            "The spillway foam is illustrative: no data on gate openings.",
    "turbines": "Every wind turbine mapped in OpenStreetMap as a node (power=generator, generator:source=wind).",
    "windfarms": "Wind power plants of OpenStreetMap (power=plant, plant:source=wind) with fewer than 3 mapped turbines "
                 "within 3 km (their rotors are drawn at the plant's centre); size in MW (0 = untagged).",
    "solar": f"Solar power plants of OpenStreetMap (power=plant, plant:source=solar) of at least {SOLAR_MIN_MW} MW, or "
             f"with a bounding box of at least {SOLAR_MIN_HA} ha (rooftop plants are smaller); size = bounding-box ha.",
    "salt": f"Salt fields of OpenStreetMap (landuse=salt_pond), bounding box of at least {POND_MIN_HA} ha.",
    "ponds": f"Aquaculture ponds of OpenStreetMap (landuse=aquaculture), bounding box of at least {POND_MIN_HA} ha; "
             "shrimp = 1 where tagged aquaculture=shrimp. Many of the Mekong Delta's ponds are not mapped.",
}


def osm(src, name):
    p = RAW / src / name
    if not p.exists():
        print(f"    ! {src}/{name} not fetched: python -m tools.fetch_retry {src} {name}")
        return []
    return json.loads(p.read_text())["elements"]


def where(e):
    """(lon, lat) of an Overpass element: node position, centre, or the middle of its bounding box."""
    if "lon" in e:
        return e["lon"], e["lat"]
    if "center" in e:
        return e["center"]["lon"], e["center"]["lat"]
    b = e.get("bounds")
    return ((b["minlon"] + b["maxlon"]) / 2, (b["minlat"] + b["maxlat"]) / 2) if b else (None, None)


def bbox_ha(e):
    b = e.get("bounds")
    if not b:
        return 0.0
    lat = math.radians((b["minlat"] + b["maxlat"]) / 2)
    return (b["maxlon"] - b["minlon"]) * 111.32 * math.cos(lat) * (b["maxlat"] - b["minlat"]) * 110.57 * 100


def build():
    W = World()
    wj = load_web("world.json")
    w, h = wj["width"], wj["height"]

    def xy(lon, lat):
        if lon is None:
            return None
        x, y = W.proj(lon, lat)
        return (round(x, 1), round(y, 1)) if 0 <= x <= w and 0 <= y <= h else None

    geo = load_web("geo.json")
    plumes = [[p["x"], p["y"], p["ha"], 0] for p in geo["parks"] if p.get("ha", 0) >= 100]
    for e in osm("osm_power", "power_plants.json"):
        t = e.get("tags", {})
        kind = THERMAL.get(t.get("plant:source")) if not any(t.get(k) for k in NOT_IN_SERVICE) else None
        mw = parse_mw(t.get("plant:output:electricity"))
        if kind and (mw is None or mw >= THERMAL_MIN_MW) and (q := xy(*where(e))):
            plumes.append([*q, round(mw or 0), kind])
    dams = [[d["x"], d["y"], round(d["mw"])] for d in geo["dams"] if (d.get("mw") or 0) >= DAM_MIN_MW]

    turbines = [q for e in osm("osm_land", "wind_turbines.json") if (q := xy(*where(e)))]
    near = 3 * 5  # 3 km in map units (5 per km)
    farms = []
    for e in osm("osm_power", "power_plants.json"):
        t = e.get("tags", {})
        if t.get("plant:source") != "wind" or any(t.get(k) for k in NOT_IN_SERVICE) or not (q := xy(*where(e))):
            continue
        if sum(1 for a in turbines if abs(a[0] - q[0]) < near and abs(a[1] - q[1]) < near) < 3:
            farms.append([*q, round(parse_mw(t.get("plant:output:electricity")) or 0)])

    solar = []
    for e in osm("osm_land", "solar_farms.json"):
        ha, mw = bbox_ha(e), parse_mw(e.get("tags", {}).get("plant:output:electricity"))
        if (ha >= SOLAR_MIN_HA or (mw or 0) >= SOLAR_MIN_MW) and (q := xy(*where(e))):
            solar.append([*q, round(max(ha, 1))])
    salt = [[*q, round(bbox_ha(e))] for e in osm("osm_land", "salt_ponds.json")
            if bbox_ha(e) >= POND_MIN_HA and (q := xy(*where(e)))]
    ponds = [[*q, round(bbox_ha(e)), int(e.get("tags", {}).get("aquaculture") == "shrimp")]
             for e in osm("osm_land", "aquaculture.json") if bbox_ha(e) >= POND_MIN_HA and (q := xy(*where(e)))]

    out = {"version": 1, "rules": RULES,
           "sources": {"plumes": ["osm_geo", "osm_power"], "dams": ["osm_geo", "osm_power"], "turbines": ["osm_land"],
                       "windfarms": ["osm_power"], "solar": ["osm_land"], "salt": ["osm_land"], "ponds": ["osm_land"],
                       "waves": ["noaa_ww3"], "wind": ["noaa_gfs"]},
           "plumes": plumes, "dams": dams, "turbines": turbines, "windfarms": farms, "solar": solar, "salt": salt, "ponds": ponds}
    out["counts"] = {k: len(out[k]) for k in ("plumes", "dams", "turbines", "windfarms", "solar", "salt", "ponds")}
    write_web("land.json", out)
    print("    " + ", ".join(f"{v} {k}" for k, v in out["counts"].items()))
