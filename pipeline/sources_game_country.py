"""Sources of the role-play country layer (G4: web/dev/country/vnciv_country_<sha>.pmtiles + web/data/game/country.json,
pipeline/build/game_country.py).

The builder also reads sources registered elsewhere: the OpenStreetMap extract "h3_osm_vietnam", the Microsoft
footprints "h3_ms_buildings" and the GHSL built-up surface "h3_ghsl_built_100m" (pipeline/sources_h3.py, through the
detailed grid's res-9 cells), ESA WorldCover "worldcover" and ETOPO1 "etopo" (pipeline/sources.py), the islands' OSM
"game_osm_islands" (pipeline/sources_game.py) and the province outlines "hdx_cod_ab_vnm". Download the DEM tiles with

    uv run python -m pipeline.build.game_country fetch     # ~83 tiles, ~400 MB into data/raw/big/game_cop_dem_90/

and the finer heights near the player (GLO-30, the mountain cells first; game_country.FINE_CELLS) with

    uv run python -m pipeline.build.game_country fine [N22E103 …]   # ~25 MB a 1° cell into data/raw/big/game_cop_dem_30/
"""

COP90 = "https://copernicus-dem-90m.s3.amazonaws.com"
COP30_NOTICE = ("produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH "
                "2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved")
FABDEM_NOTICE = ("FABDEM V1-2, © University of Bristol (Hawker et al. 2022), CC BY-NC-SA 4.0: these heights may be shared and "
                 "changed for non-commercial use under the same licence.")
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
    dict(id="game_cop_dem_30", title="Copernicus DEM GLO-30 (COP-DEM_GLO-30-DGED, 2021 release, cloud-optimised tiles)",
         publisher="European Space Agency, Copernicus Programme (tiles hosted by the AWS Open Data programme, Sinergise)",
         homepage="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/"
         "collections-description/COP-DEM",
         license="Copernicus DEM licence (GLO-30: free for the general public, attribution required): " + COP30_NOTICE,
         description="Global digital surface model at 1 arc-second (about 30 m), same surface and tiling as GLO-90. "
         "Used for the finer terrain near the player in the role-play country layer (a 25 m grid per 6.4 km tile, "
         "web/dev/country/vnciv_fine_<sha>.pmtiles) where its 1° tiles were read; GLO-90 elsewhere. Roofs and crowns are taken off "
         "first (pipeline/ground.py). Known limit: where roofs stand more than 330 m wide without an open cell, about 2 to 4 m "
         "of them stay in the ground (Hà Nội's Old Quarter).",
         used_for=["Role-play mode: the terrain near the player (mountain slopes, ridges, valleys)"],
         files=[]),
    # The heights are stored per street point (computed along OpenStreetMap's lines). The way out, should that not be
    # allowed: a plain smoothed grid (data/interim/game/heights-plain/, not served). Measured on Cao Bằng: 16 kB gzip
    # against 26; street pieces steeper than 15 %: 188 against 124 of 7,233; no steps either way.
    dict(id="game_fabdem_30", title="FABDEM V1-2 (Forest And Buildings removed Copernicus DEM, 30 m)",
         publisher="University of Bristol (Hawker et al. 2022)", homepage="https://data.bris.ac.uk/data/dataset/s5hqmjcdj8yo2ibzi9b4ew3sn",
         license="CC BY-NC-SA 4.0 (non-commercial, share-alike)",
         description="Copernicus GLO-30 with tree and building heights removed by a model, 1° × 1° tiles at 30 m. Used for "
         "the ground and street heights inside the role-play town squares, for the country's fine ground and for the long "
         "profiles of the roads. Under CC BY-NC-SA 4.0: the files web/data/game/heights/*.json and the archives "
         "vnciv_fine_<sha>.pmtiles and vnciv_road_heights_<sha>.pmtiles, which hold heights and nothing else; its values are "
         "not written into the town scenes, the street tiles or any other OpenStreetMap-derived file.",
         used_for=["Role-play mode: ground and street heights inside the town squares"],
         files=[]),
]
