"""Sources of the role-play country layer (G4: web/dev/country/vnciv_country_<sha>.pmtiles + web/data/game/country.json,
pipeline/build/game_country.py).

The builder also reads sources registered elsewhere: the OpenStreetMap extract "h3_osm_vietnam", the Microsoft
footprints "h3_ms_buildings" and the GHSL built-up surface "h3_ghsl_built_100m" (pipeline/sources_h3.py, through the
detailed grid's res-9 cells), ESA WorldCover "worldcover" and ETOPO1 "etopo" (pipeline/sources.py), the islands' OSM
"game_osm_islands" (pipeline/sources_game.py) and the province outlines "hdx_cod_ab_vnm". Download the DEM tiles with

    uv run python -m pipeline.build.game_country fetch     # ~83 tiles, ~400 MB into data/raw/big/game_cop_dem_90/
"""

COP90 = "https://copernicus-dem-90m.s3.amazonaws.com"
COP90_NOTICE = ("produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH "
                "2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved")

SOURCES = [
    dict(id="game_cop_dem_90", title="Copernicus DEM GLO-90 (COP-DEM_GLO-90-DGED, 2021 release, cloud-optimised tiles)",
         publisher="European Space Agency, Copernicus Programme (tiles hosted by the AWS Open Data programme, Sinergise)",
         homepage="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/"
         "collections-description/COP-DEM",
         license="Copernicus DEM licence (GLO-90: free for the general public, attribution required): " + COP90_NOTICE,
         description="Global digital surface model at 3 arc-seconds (about 90 m): heights of the top surface, so "
         "forests and buildings are included; water bodies are flattened. 1° × 1° tiles with no tiles over the sea. "
         "Used for the terrain of the role-play country layer: the 1° tiles that the layer's tiles touch, sampled "
         "bilinearly (block means first for the coarser levels); ETOPO1 where no tile was read.",
         used_for=["Role-play mode: terrain of the country layer between the city scenes"],
         files=[(f"{COP90}/tileList.txt", "tileList.txt")]),
]
