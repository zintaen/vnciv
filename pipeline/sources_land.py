"""Sources of the land stream (web/js/ext/land, pipeline/build/ext_land.py): salt fields, shrimp / fish ponds, wind
turbines and solar farms from OpenStreetMap, and the NOAA WaveWatch III wave heights read by pipeline/live/waves.py."""
from .sources import overpass

SOURCES = [
    dict(id="osm_land", title="OpenStreetMap salt fields, aquaculture ponds, wind turbines and solar farms of Vietnam",
         publisher="OpenStreetMap contributors (via Overpass API)", homepage="https://www.openstreetmap.org/",
         license="ODbL 1.0 (© OpenStreetMap contributors)",
         description="Salt evaporation fields (landuse=salt_pond), aquaculture ponds (landuse=aquaculture), single wind "
         "turbines (power=generator + generator:source=wind) and solar power plants (power=plant + plant:source=solar) "
         "mapped in Vietnam, with their centres and bounding boxes. Coverage depends on mappers: many shrimp ponds of the "
         "Mekong Delta and many turbines are not mapped.",
         used_for=["Living land: salt fields, shrimp ponds, wind turbines, solar glints"],
         files=[(overpass('nwr["landuse"="salt_pond"](area.vn);out center tags bb;', 300), "salt_ponds.json"),
                (overpass('nwr["landuse"="aquaculture"](area.vn);out center tags bb;', 300), "aquaculture.json"),
                (overpass('node["power"="generator"]["generator:source"="wind"](area.vn);out;', 300), "wind_turbines.json"),
                (overpass('nwr["power"="plant"]["plant:source"="solar"](area.vn);out center tags bb;', 300), "solar_farms.json")]),
    dict(id="noaa_ww3", title="NOAA GFS-Wave (WAVEWATCH III) global 0.25° forecast", publisher="NOAA National Centers for "
         "Environmental Prediction (NOMADS)", homepage="https://polar.ncep.noaa.gov/waves/", license="Public domain (U.S. "
         "Government work)",
         description="Significant wave height (HTSGW) of the newest GFS-Wave cycle for the current hour, read every 3 hours "
         "by pipeline/live/waves.py over the same box as the GFS weather. A model forecast, not observations.",
         used_for=["Living land: surf foam by wave height"], files=[]),
]
