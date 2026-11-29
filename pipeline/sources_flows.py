"""Sources of the flows stream (web/js/ext/flows, pipeline/build/ext_flows.py): OpenStreetMap fishing harbours."""
from .sources import overpass

OSM = dict(publisher="OpenStreetMap contributors (via Overpass API)", homepage="https://www.openstreetmap.org/",
           license="ODbL 1.0 (© OpenStreetMap contributors)")

SOURCES = [
    dict(id="osm_fishing", title="OpenStreetMap fishing harbours of Vietnam", **OSM,
         description="Features mapped in Vietnam as fishing harbours (harbour=fishing, port=fishing, harbour:category or "
         "seamark:harbour:category=fishing) or named as one (a name starting Cảng cá, Bến cá or Khu neo đậu), with "
         "their centres and tags. Coverage depends on mappers; boat numbers are not in the data.",
         used_for=["Fishing fleets (where the boats leave from)"],
         files=[(overpass('(nwr["harbour"="fishing"](area.vn);nwr["port"="fishing"](area.vn);'
                          'nwr["harbour:category"="fishing"](area.vn);nwr["seamark:harbour:category"="fishing"](area.vn);'
                          'nwr["name"~"^(Cảng cá|Bến cá|Khu neo đậu)",i](area.vn););out center tags;', 300),
                 "fishing.json")]),
]
