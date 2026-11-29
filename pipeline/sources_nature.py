"""Sources of the "nature now" stream (phase N2): fires, coral reefs and seagrass, air (monthly PM2.5), earthquakes in
history and night lights. Builder: pipeline/build/ext_nature.py → web/data/nature_*.json. The live fire file is fetched by
tools/live_nature.py (no key needed); the live earthquakes (30 days) and station PM2.5 already come from
pipeline/live/now.py (sources usgs_comcat and openaq in sources_live.py) and are not duplicated here."""
import urllib.parse

ZEN = "https://zenodo.org/api/records/17294744/files/"
VNL = {y: f"nightlights.average_viirs.v21_m_500m_s_{y}0101_{y}1231_go_epsg4326_v20250904.tif" for y in (2014, 2024)}
SATPM_M = "https://satpmdata.s3.amazonaws.com/V6GL03/CNNPM25/Monthly/AS/V6GL03.CNNPM25.AS.2024{m:02d}-2024{m:02d}.nc"
BOX = dict(s=7.5, n=24.0, w=101.5, e=118.0)  # the map frame of pipeline/live/now.py
QUAKE_HISTORY = "https://earthquake.usgs.gov/fdsnws/event/1/query?" + urllib.parse.urlencode(dict(
    format="geojson", starttime="1900-01-01", endtime="2026-11-01", minmagnitude=4.5, minlatitude=BOX["s"],
    maxlatitude=BOX["n"], minlongitude=BOX["w"], maxlongitude=BOX["e"], orderby="time-asc"))
FIRMS = "https://firms.modaps.eosdis.nasa.gov/data/active_fire/"
FIRMS_FILES = {"N20": FIRMS + "noaa-20-viirs-c2/csv/J1_VIIRS_C2_SouthEast_Asia_7d.csv",
               "N21": FIRMS + "noaa-21-viirs-c2/csv/J2_VIIRS_C2_SouthEast_Asia_7d.csv",
               "SNPP": FIRMS + "suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_SouthEast_Asia_7d.csv"}
ACA_WMS = "https://allencoralatlas.org/geoserver/wms"
ACA_WFS = "https://allencoralatlas.org/geoserver/ows?service=WFS&version=2.0.0"

SOURCES = [
    dict(id="nasa_firms_viirs", title="NASA FIRMS active fires, VIIRS 375 m (NOAA-20, NOAA-21, Suomi NPP), last 7 days, South-East Asia",
         publisher="NASA Fire Information for Resource Management System (FIRMS), LANCE / Earth Science Data and Information System",
         homepage="https://firms.modaps.eosdis.nasa.gov/active_fire/",
         license="NASA open data: no restriction on reuse; FIRMS asks to be acknowledged",
         description="Thermal anomalies (fires, also gas flares, industrial heat and volcanoes) detected by the VIIRS sensors, "
         "near-real-time, from the public 7-day regional CSV files (no key needed). "
         "Kept: detections inside the map frame with nominal or high confidence. A hotspot is the centre of a 375 m pixel, "
         "not an exact fire position. Acknowledge: 'We acknowledge the use of data and/or imagery from NASA's Fire "
         "Information for Resource Management System (FIRMS), part of NASA's ESDIS'. Snapshot by tools/live_nature.py.",
         used_for=["Fires now (7 days)"], files=[]),
    dict(id="allen_coral_atlas", title="Allen Coral Atlas: benthic habitat map (coral/algae, seagrass) v2",
         publisher="Allen Coral Atlas partnership (Arizona State University, University of Queensland, Planet, National Geographic Society)",
         homepage="https://allencoralatlas.org/", license="CC BY 4.0",
         description="Shallow coral reef benthic habitat classes mapped from Planet Dove 3.7 m satellite imagery (class "
         "descriptions PDF below: 'Coral Habitat is any hardbottom area supporting living coral and/or algae'). "
         "Read through the Atlas's public map service (GeoServer, AccessConstraints CC BY 4.0) and summarised on a coarse grid "
         "(no polygons are redistributed). Cite: Allen Coral Atlas (2022). Imagery, maps and monitoring of the world's "
         "tropical coral reefs. doi:10.5281/zenodo.3833242.",
         used_for=["Coral reefs and seagrass"],
         files=[("https://storage.googleapis.com/coral-atlas-static-files/download-package-materials/"
                 "Class-Descriptions-Benthic-Maps-v3.pdf", "Class-Descriptions-Benthic-Maps-v3.pdf")]),
    dict(id="vnl_v2_zenodo", title="Annual VIIRS Nighttime Lights (VNL V2.1), 2014 and 2024, 500 m (Cloud-Optimized GeoTIFF copy)",
         publisher="Earth Observation Group, Colorado School of Mines (Elvidge et al. 2021); COG copy on Zenodo by T. Hengl (OpenGeoHub)",
         homepage="https://zenodo.org/records/17294744", license="CC BY 4.0",
         description="Annual average night-time radiance from the VIIRS Day/Night Band, cloud-free, sunlit and moonlit "
         "data excluded (Elvidge, C.D. et al. 2021, Annual time series of global VIIRS nighttime "
         "lights derived from monthly averages: 2012 to 2019, Remote Sensing 13(5):922). The Zenodo copy stores the "
         "original 'average' values as whole numbers, 2012-2021 × 10 and 2022-2024 unscaled (the build checks the jump and "
         "divides accordingly, nW/cm²/sr; the record does not say whether EOG's background/fire mask was applied); its "
         "back-extrapolated years 2000-2011 are not used. Averaged per hex.",
         used_for=["Night lights (satellite)"], files=[(ZEN + f + "/content", f) for f in VNL.values()]),
    dict(id="satpm_v6gl03_monthly", nature="modelled", nature_note="satellite + chemical-transport-model estimate of surface PM2.5, calibrated to ground monitors", title="SatPM2.5 V6.GL.03 monthly surface PM2.5, Asia, 0.01°, 2024",
         publisher="Atmospheric Composition Analysis Group, Washington University in St. Louis (van Donkelaar, Martin et al.)",
         homepage="https://www.satpm.org/v6-gl-03", license="CC BY 4.0",
         description="Monthly mean ground-level PM2.5 (µg/m³) for each month of 2024 at 0.01°, estimated from satellite "
         "aerosol optical depth, the GEOS-Chem model and ground monitors (Shen et al. 2024, ACS ES&T Air, "
         "doi:10.1021/acsestair.3c00054). Averaged on a 0.25° grid over Vietnam: one year's months, not a multi-year "
         "climatology. Only the Vietnam window of each 92 MB file is read (HTTP range requests); the clipped arrays are "
         "cached in data/raw/satpm_v6gl03_monthly/ with the URL and date in its manifest.",
         used_for=["Air quality by month (PM2.5)"], files=[]),
    dict(id="usgs_comcat_history", title="USGS ComCat earthquake catalogue: M 4.5+ since 1900 around Vietnam",
         publisher="U.S. Geological Survey, Earthquake Hazards Program", homepage="https://earthquake.usgs.gov/earthquakes/search/",
         license="Public domain (U.S. Government work)",
         description="Every event of magnitude 4.5 or more in ComCat from 1900-01-01 to 2026-11-01 inside 7.5-24° N, "
         "101.5-118° E (the frame of the live 30-day layer). The catalogue holds far fewer early events (a gap in "
         "recording, not in earthquakes).",
         used_for=["Earthquakes in history"], files=[(QUAKE_HISTORY, "quakes_m45_1900_2026.geojson")]),
]
