"""Sources of the full-tag OSM store and the street tiles' gap fill (stream osmfull: pipeline/build/osm_full.py,
pipeline/build/game_streets.py). The OSM extract itself is "h3_osm_vietnam" (pipeline/sources_h3.py), the Microsoft
footprints "h3_ms_buildings", the GHSL heights "game_ghsl_height_100m", the province outlines "hdx_cod_ab_vnm".

    uv run --group h3 python -m pipeline.build.osm_full fetch_google   # ~10.6 GB streamed, ~1.9 GB kept (data/raw/big)
    uv run --group h3 python -m pipeline.build.osm_full fetch_mapillary
    uv run --group h3 python -m pipeline.build.mapillary_signs       # → web/data/game/mapillary-signs.json + shards (ODbL)
                                                                     # needs token: ~/.config/vnciv/mapillary_token
                                                                     # (chmod 600) or $MAPILLARY_TOKEN; skipped without
"""

SOURCES = [
    dict(id="game_google_buildings", title="Google Open Buildings v3 (polygons, S2 level-4 tiles 311, 313, 315, 317, "
         "319, 31b, 36b, 36d), Vietnam part",
         publisher="Google Research (Open Buildings)", homepage="https://sites.research.google/gr/open-buildings/",
         license="CC BY 4.0 or, at the user's option, ODbL 1.0 (this project uses it under ODbL with OpenStreetMap)",
         description="Building footprints detected by machine learning in high-resolution satellite imagery (version 3, "
         "imagery up to 2023), each with an area and a confidence score. The tiles meeting Vietnam's box were streamed "
         "and only the footprints whose centre lies in a Vietnamese province (OCHA COD-AB 2025 admin 1) and whose "
         "confidence is at least 0.70 were kept. No heights (those: game_google_heights). "
         "Used only where neither OpenStreetMap nor a kept Microsoft footprint is: centres both ways, then a "
         "bounding-box IoU above 0.3 drops it.",
         used_for=["Role-play street tiles: building footprints where OpenStreetMap and Microsoft have none"],
         files=[("https://openbuildings-public-dot-gweb-research.uw.r.appspot.com/public/tiles.geojson", "tiles.geojson")]),
    dict(id="game_google_heights", title="Google Open Buildings 2.5D Temporal v1: building heights, 2023",
         publisher="Google Research (Open Buildings)", homepage="https://sites.research.google/gr/open-buildings/temporal/",
         license="CC BY 4.0",
         description="Building presence and height estimated by machine learning from Sentinel-2 images, one raster a year (epoch 30 June "
         "2023), 0.5 m pixels of about 4 m effective resolution, heights to about 100 m. Only the squares of the scenes and the "
         "provinces' street tiles it is used for are taken from the public files (python -m pipeline.build.game_heights <scene>, --area "
         "<province>). A footprint with no height in OpenStreetMap takes the raster's median over it, read 2 m west and 4 m north of it "
         "(where the raster has the houses). An estimate: against 3,605 buildings of TP. Hồ Chí Minh with an OpenStreetMap "
         "height or storey count the middle one is 3.9 m off and 44 % are within one storey (3.3 m); far too low above 90 m. Against "
         "452 of Hà Nội with storeys: the middle one 3.9 m off (the GHSL 100 m average: 6.4 m), 71 % within 6.4 m (61 %); nearer "
         "than GHSL on 88 % of those of 20–45 m and on 39 % of those under 10 m. Over a footprint of a few square metres it reads "
         "what stands beside: no height from it is over 3.5 times the side of a square of the footprint's size (or 12 m).",
         used_for=["Role-play scenes and street tiles: a building's own height where OpenStreetMap has none"],
         files=[]),
    dict(id="mapillary_points", title="Mapillary traffic-sign detections (Map Features API), Vietnam",
         publisher="Mapillary", homepage="https://www.mapillary.com",
         license="ODbL 1.0 (derived traffic-sign metadata under Mapillary's OpenStreetMap compatibility guidance; "
                 "covers derived sign data only, not Mapillary photos or tiles)",
         description="Derived traffic-sign positions and types across Vietnam detected in Mapillary street-level imagery "
         "(documented Map Features API v4: value, geometry, last_seen_at; no Mapillary photos or raw vector tiles), "
         "fetched within standard API limits. Published as a separate, publicly downloadable ODbL 1.0 GeoJSON layer "
         "(web/data/game/mapillary-signs.json index + web/data/game/mapillary-signs/*.geojson.gz spatial shards) and "
         "displayed alongside OpenStreetMap data (OpenStreetMap-mapped signs win within 10 m). Attribution: "
         "'Traffic sign data: Mapillary' with the Mapillary logo linked to mapillary.com, separate from OpenStreetMap. "
         "The client token is the user's own (never stored in the repository).",
         used_for=["Role-play 3D scenes and street tiles nationwide: real traffic-sign positions and types where "
                   "OpenStreetMap has none (separate downloadable ODbL layer)"],
         files=[]),
    dict(id="mapillary_surface", title="Mapillary map features on the road surface, Vietnam",
         publisher="Mapillary", homepage="https://www.mapillary.com",
         license="ODbL 1.0 (derived positions; Mapillary Terms of Use, Section 11: the logo shown and linked)",
         description="Positions of manhole covers, kerb inlets, pedestrian crossings, stop lines and lane arrows detected in Mapillary "
         "street-level imagery, with the year each was seen last (map feature tiles; no photos). Where nothing is known the game works the "
         "covers and inlets out by rule and marks them as inferred.",
         used_for=["Role-play streets: covers, kerb inlets, crossings, stop lines and lane arrows at their real places"],
         files=[]),
    dict(id="mapillary_photos", title="Mapillary street-level photos of the measured streets, Ho Chi Minh City",
         publisher="Mapillary contributors", homepage="https://www.mapillary.com",
         license="CC BY-SA 4.0 (photos; only positions, shapes and colours read off them are published, no photo)",
         description="Street-level photos used as a reference to measure single streets for the role-play world: kerbs, "
         "markings, drains, trees, lamps, signs and house fronts as positions, sizes and colours along the street's axis. "
         "No photo or part of one is shipped or shown. Each item says whether it was measured, read or inferred.",
         used_for=["Role-play measured streets (web/data/game/measured/)"],
         files=[]),
    dict(id="kartaview_photos", title="KartaView street-level photos of the measured streets, Ho Chi Minh City",
         publisher="KartaView contributors", homepage="https://kartaview.org",
         license="CC BY-SA 4.0 (photos; only positions, shapes and colours read off them are published, no photo)",
         description="Street-level photos used beside Mapillary's to measure single streets for the role-play world. "
         "No photo or part of one is shipped or shown.",
         used_for=["Role-play measured streets (web/data/game/measured/)"],
         files=[]),
]
