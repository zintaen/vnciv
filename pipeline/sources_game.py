"""Sources of the city dioramas (web/data/game/<city>.json, pipeline/build/game_city.py).

The builder also reads sources registered elsewhere: the OpenStreetMap extract "h3_osm_vietnam"
(pipeline/sources_h3.py), ETOPO1 "etopo" (pipeline/sources.py) and the atlas's wonders.json (Wikidata positions,
"wikidata"). Big files go to data/raw/big/<id>/ (gitignored):

    uv run python -c "from pipeline import fetch, sources; s=sources.BY_ID['game_ghsl_height_100m']; \
[fetch.download('big/' + s['id'], u, n) for u, n in s['files']]"
"""

GHSL_H_100M = ("https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/"
               "GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_54009_100/V1-0/tiles/"
               "GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_54009_100_V1_0_{t}.zip")
# the 1000 km Mollweide tiles over Vietnam (the same six as the built-up surface in sources_h3.py)
GHSL_H_TILES = ["R7_C28", "R7_C29", "R7_C30", "R8_C29", "R8_C30", "R9_C30"]

SOURCES = [
    dict(id="game_ghsl_height_100m", title="GHS-BUILT-H R2023A: average net building height 2018, 100 m (Mollweide)",
         publisher="European Commission, Joint Research Centre (JRC), Global Human Settlement Layer",
         homepage="https://human-settlement.emergency.copernicus.eu/download.php?ds=builtH", license="CC BY 4.0",
         description="Average net building height (ANBH, metres) of epoch 2018 per 100 m cell of the Mollweide "
         "(ESRI:54009) grid, modelled from ALOS AW3D30, SRTM30 and Sentinel-2 composites; release R2023A V1-0, 1000 km "
         "tiles " + ", ".join(GHSL_H_TILES) + ". Used only for a diorama building whose OpenStreetMap way has no height "
         "and no building:levels: the building gets the value of the cell holding its outline's vertex mean. A cell "
         "average, not that building's height. Pesaresi, M. and Politis, P. 2023, GHS-BUILT-H R2023A - GHS building "
         "height, derived from AW3D30, SRTM30, and Sentinel2 composite (2018), European Commission, Joint Research "
         "Centre (JRC), doi:10.2905/85005901-3A49-48DD-9D19-6261354F56FE. © European Union, 1995–2026.",
         used_for=["City dioramas: fallback building height where OpenStreetMap has none"],
         files=[(GHSL_H_100M.format(t=t), f"GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_54009_100_V1_0_{t}.zip")
                for t in GHSL_H_TILES]),
]

# The archipelago scenes: the Geofabrik extract has the Hoàng Sa / Trường Sa features only partly (its clipping polygon
# leaves the islands' outlines out), so the two scene squares are read from the live OpenStreetMap database through the
# Overpass API (nodes and ways in the box and the nodes of those ways; relations are left out), saved as OSM XML.
ISLAND_BOXES = {"hoang-sa": (16.5172, 111.5861, 16.5572, 111.6277), "truong-sa": (8.6247, 111.8998, 8.6647, 111.9402)}
_OVERPASS = "https://overpass-api.de/api/interpreter?data="
SOURCES.append(dict(
    id="game_osm_islands", title="OpenStreetMap around Đảo Hoàng Sa and Đảo Trường Sa Lớn (Overpass API)",
    publisher="OpenStreetMap contributors (via Overpass API)", homepage="https://www.openstreetmap.org/",
    license="ODbL 1.0 (© OpenStreetMap contributors)",
    description="Every OpenStreetMap node and way in a box about 4 km across around Đảo Hoàng Sa (Pattle Island) and "
    "Đảo Trường Sa Lớn (Spratly Island), with the nodes of those ways, as OSM XML: coastline, reefs, buildings, "
    "roads, landmarks. Relations (multipolygons) are not fetched. Used only for the two archipelago scenes of the "
    "role-play mode, built with the same rules as the city dioramas.",
    used_for=["Role-play mode: Hoàng Sa and Trường Sa island scenes"],
    files=[(_OVERPASS + "[out:xml][timeout:180];(node({0},{1},{2},{3});way({0},{1},{2},{3}););(._;>;);out;"
            .format(*b), f"{k}.osm") for k, b in ISLAND_BOXES.items()]))

# Đại học Quốc gia TP.HCM: Wikidata's point (Q943759, 10.7828 N 106.695 E) is its old office in Quận 3; the university's
# executive office and main campus are in Linh Trung, Thủ Đức (round 22). The OSM outline of that campus, operated by
# the university, places it in wonders.json.
SOURCES.append(dict(
    id="osm_vnu_hcm_campus", title="OpenStreetMap: Khu đô thị Đại học Quốc gia Thành phố Hồ Chí Minh (way 1420728808)",
    publisher="OpenStreetMap contributors (via Overpass API)", homepage="https://www.openstreetmap.org/way/1420728808",
    license="ODbL 1.0 (© OpenStreetMap contributors)",
    description="The outline of the main campus of Đại học Quốc gia TP.HCM in Thủ Đức (landuse=residential, operator="
    "Đại học Quốc gia Thành phố Hồ Chí Minh), with its centre as Overpass computes it. Used to place the university in "
    "the wonders list instead of Wikidata's point, which is its former office in Quận 3.",
    used_for=["Wonders: position of Đại học Quốc gia TP.HCM"],
    files=[(_OVERPASS + "[out:json][timeout:60];way(1420728808);out%20center%20tags;", "vnu_hcm_campus.json")]))
