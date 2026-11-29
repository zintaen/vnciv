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
# the 1000 km Mollweide tiles holding the three diorama cities: Hà Nội R7_C29; Đà Nẵng and TP. Hồ Chí Minh R8_C29
GHSL_H_TILES = ["R7_C29", "R8_C29"]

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
