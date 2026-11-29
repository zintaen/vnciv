"""Sources of the 2D map stream (map2d): the archipelagos' coastlines for the true island outlines
(web/data/islands2d.json, pipeline/build/ext_islands2d.py)."""
from urllib.parse import quote

_OVERPASS = "https://overpass-api.de/api/interpreter?data="
# south, west, north, east (°): the whole of Hoàng Sa and of Trường Sa
ARCHIPELAGO_BOXES = {"hoang-sa": (15.6, 110.9, 17.3, 113.0), "truong-sa": (7.3, 111.3, 12.2, 117.9)}

SOURCES = [
    dict(id="map2d_osm_islands", title="OpenStreetMap coastlines of Hoàng Sa and Trường Sa (Overpass API)",
         publisher="OpenStreetMap contributors (via Overpass API)", homepage="https://www.openstreetmap.org/",
         license="ODbL 1.0 (© OpenStreetMap contributors)",
         description="Every way tagged natural=coastline in a box round each archipelago, with its nodes, as OSM XML "
         "(the Geofabrik Vietnam extract leaves the archipelagos out). Used for the 2D map's true island outlines: the "
         "map's hex grid draws an islet of a few hundred metres as a 5 km lobe.",
         used_for=["2D map: island outlines (islands2d.json)"],
         files=[(_OVERPASS + quote(f'[out:xml][timeout:240];(way["natural"="coastline"]({s},{w},{n},{e}););(._;>;);out;'), f"{k}.osm")
                for k, (s, w, n, e) in ARCHIPELAGO_BOXES.items()]),
]
