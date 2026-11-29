"""Sources of the detailed grid (phase I-3: H3 hexagons, pipeline/build/h3grid.py). Big files: downloaded into
data/raw/big/<id>/ (gitignored) by `uv run python -m pipeline.build.h3grid fetch` (about 470 MB)."""

WORLDPOP_100M = ("https://data.worldpop.org/GIS/Population/Global_2015_2030/R2025A/2025/VNM/v1/100m/constrained/"
                 "vnm_pop_2025_CN_100m_R2025A_v1.tif")
GHSL_100M = ("https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_S_GLOBE_R2023A/"
             "GHS_BUILT_S_E2020_GLOBE_R2023A_54009_100/V1-0/tiles/GHS_BUILT_S_E2020_GLOBE_R2023A_54009_100_V1_0_{t}.zip")
# the 1000 km Mollweide tiles covering Vietnam (as sources_living_built.TILES; h3grid.py counts any pixel left uncovered)
GHSL_TILES = ["R7_C28", "R7_C29", "R7_C30", "R8_C29", "R8_C30", "R9_C30"]
# Geofabrik's dated extract of 27 Nov 2026, so a rebuild reads the same file
OSM_PBF = "https://download.geofabrik.de/asia/vietnam-261127.osm.pbf"

SOURCES = [
    dict(id="h3_worldpop_100m", nature="modelled", nature_note="model-based estimate of residents per pixel (census totals spread by covariates)", title="WorldPop population 2025, 100 m (R2025A, constrained)",
         publisher="WorldPop, University of Southampton", homepage="https://www.worldpop.org/", license="CC BY 4.0",
         description="Estimated people per ~100 m pixel (3 arc-seconds) in 2025, constrained to built-up areas, "
         "release R2025A v1 (Global_2015_2030 series, file dated 4 Aug 2025). Summed into H3 cells by pixel centre. "
         "WorldPop (www.worldpop.org), University of Southampton.",
         used_for=["Detailed grid: population and population density per H3 cell"],
         files=[(WORLDPOP_100M, "vnm_pop_2025_CN_100m_R2025A_v1.tif")]),
    dict(id="h3_ghsl_built_100m", title="GHS-BUILT-S R2023A: built-up surface 2020, 100 m (Mollweide)",
         publisher="European Commission, Joint Research Centre (JRC), Global Human Settlement Layer",
         homepage="https://human-settlement.emergency.copernicus.eu/download.php?ds=bu", license="CC BY 4.0",
         description="Built-up surface (m² of buildings per 100 m cell) of epoch 2020, the release's newest observed "
         "epoch (its 2025 and 2030 layers are projections and are not used), 1000 km tiles " + ", ".join(GHSL_TILES)
         + " of the Mollweide (ESRI:54009) grid. Summed into H3 cells by pixel centre. Pesaresi, M. and Politis, P. "
         "2023, GHS-BUILT-S R2023A, JRC, doi:10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA. © European Union, 1995–2026.",
         used_for=["Detailed grid: built-up share per H3 cell"],
         files=[(GHSL_100M.format(t=t), f"GHS_BUILT_S_E2020_GLOBE_R2023A_54009_100_V1_0_{t}.zip") for t in GHSL_TILES]),
    dict(id="h3_osm_vietnam", title="OpenStreetMap Vietnam extract (Geofabrik, 27 Nov 2026)",
         publisher="OpenStreetMap contributors, extract by Geofabrik GmbH",
         homepage="https://download.geofabrik.de/asia/vietnam.html",
         license="ODbL 1.0 (© OpenStreetMap contributors); the H3 grid tiles derived from it are a derived database "
         "under the ODbL",
         description="The whole OpenStreetMap database for Vietnam as of 2026-11-27 (vietnam-261127.osm.pbf). Read "
         "once: road length (the highway classes listed in the grid's rules), buildings (one per way "
         "tagged building=*, at its node centroid) and places by kind (schools, health, markets, ports, factories, "
         "power plants, wind turbines, solar, salt fields, aquaculture; tags in the rules), counted per H3 cell. "
         "What is mapped, not an official count.",
         used_for=["Detailed grid: road length, building count and places per H3 cell"],
         files=[(OSM_PBF, "vietnam-261127.osm.pbf")]),
    dict(id="h3_ms_buildings", title="Microsoft Global ML Building Footprints, Vietnam (release 2026-02-03)",
         publisher="Microsoft (Bing Maps)", homepage="https://github.com/microsoft/GlobalMLBuildingFootprints",
         license="CDLA Permissive 2.0",
         description="Building footprints detected by machine learning in Bing Maps imagery (Maxar, Airbus, IGN France, "
         "Vexcel), the 107 RegionName=Vietnam partitions (level-9 quadkeys) of the 2026-02-03 release listed in "
         "dataset-links.csv. Counted per H3 cell at each footprint's centre. Imagery dates vary by place; the model "
         "misses some buildings and adds some false ones.",
         used_for=["Detailed grid: building footprints per H3 cell (the Buildings theme)"],
         # the partitions themselves are listed in this index and fetched by pipeline/build/h3grid.py fetch()
         files=[("https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv", "dataset-links.csv")]),
]
