"""Sources of the full-tag OSM store and the street tiles' gap fill (stream osmfull: pipeline/build/osm_full.py,
pipeline/build/game_streets.py). The OSM extract itself is "h3_osm_vietnam" (pipeline/sources_h3.py), the Microsoft
footprints "h3_ms_buildings", the GHSL heights "game_ghsl_height_100m", the province outlines "hdx_cod_ab_vnm".

    uv run --group h3 python -m pipeline.build.osm_full fetch_google   # ~10.6 GB streamed, ~1.9 GB kept (data/raw/big)
    uv run --group h3 python -m pipeline.build.osm_full fetch_mapillary --cities hn,dn,hcm
    uv run --group h3 python -m pipeline.build.mapillary_signs       # → web/data/game/mapillary-signs.json (ODbL)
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
         "confidence is at least 0.70 were kept. No heights (the 2.5D Temporal heights are only on Earth Engine). "
         "Used only where neither OpenStreetMap nor a kept Microsoft footprint is: centres both ways, then a "
         "bounding-box IoU above 0.3 drops it.",
         used_for=["Role-play street tiles: building footprints where OpenStreetMap and Microsoft have none"],
         files=[("https://openbuildings-public-dot-gweb-research.uw.r.appspot.com/public/tiles.geojson", "tiles.geojson")]),
    dict(id="mapillary_points", title="Mapillary traffic-sign detections (Map Features API), Vietnam",
         publisher="Mapillary", homepage="https://www.mapillary.com",
         license="ODbL 1.0 (derived traffic-sign metadata under Mapillary's OpenStreetMap compatibility guidance; "
                 "covers derived sign data only, not Mapillary photos or tiles)",
         description="Derived traffic-sign positions and types detected in Mapillary street-level imagery (documented "
         "Graph API map_features: object_value, geometry, last_seen_at; no Mapillary photos or tiles), fetched within "
         "standard API limits starting with Hà Nội, Đà Nẵng and Hồ Chí Minh City. Published as a separate, publicly "
         "downloadable ODbL 1.0 GeoJSON layer (web/data/game/mapillary-signs.json) and displayed alongside "
         "OpenStreetMap data (OpenStreetMap-mapped signs win within 10 m). Attribution: 'Traffic sign data: Mapillary' "
         "with the Mapillary logo linked to mapillary.com, separate from OpenStreetMap. The client token is the user's "
         "own (never stored in the repository).",
         used_for=["Role-play 3D scenes and street tiles: real traffic-sign positions and types where OpenStreetMap "
                   "has none (separate downloadable ODbL layer, starting with Hà Nội, Đà Nẵng and Hồ Chí Minh City)"],
         files=[]),
]
