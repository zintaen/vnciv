"""Sources of the live stream: the weather layer (ext/atmos) and "Việt Nam lúc này" (ext/now). Nothing is downloaded by
`pipeline fetch`: .github/workflows/weather.yml fetches them every 3 hours (pipeline/live/) into Supabase Storage."""

SOURCES = [
    dict(id="noaa_gfs", title="Global Forecast System (GFS) 0.25°, latest run", publisher="NOAA National Centers for Environmental Prediction (NCEP)",
         homepage="https://www.nco.ncep.noaa.gov/pmb/products/gfs/", license="Public domain (U.S. Government work)",
         description="Weather model forecast (analysis at hour 0) for the current hour from the newest GFS cycle on NOAA NOMADS: "
         "2 m temperature, precipitation rate, total cloud cover, 10 m wind and 2 m relative humidity over 7.5–24° N, "
         "101.5–118° E, kept every 0.5° (exact model grid points, no interpolation). Model data, not observations. "
         "Updated every 3 hours by a scheduled job.",
         used_for=["Weather layer (GFS model)"], files=[]),
    dict(id="usgs_comcat", title="USGS ComCat earthquake catalogue (FDSN event service)", publisher="U.S. Geological Survey, Earthquake Hazards Program",
         homepage="https://earthquake.usgs.gov/earthquakes/search/", license="Public domain (U.S. Government work)",
         description="Every earthquake of magnitude 2.5 or more in the last 30 days inside 7.5–24° N, 101.5–118° E. "
         "Outside the United States USGS lists small events only when a regional network reports them, so smaller quakes "
         "may be missing. Updated every 3 hours.",
         used_for=["Earthquakes (30 days)"], files=[]),
    dict(id="jma_typhoon", title="Tropical cyclone information (RSMC Tokyo)", publisher="Japan Meteorological Agency",
         homepage="https://www.jma.go.jp/bosai/map.html#contents=typhoon",
         license="JMA Terms of Use (Public Data License 1.0, compatible with CC BY 4.0): source cited",
         description="The tropical cyclones JMA, the regional centre for the western North Pacific and the East Sea, is "
         "tracking now: name, analysed centre and forecast centres from JMA's typhoon data files. Positions are shown as "
         "published (edited only by selecting fields). Updated every 3 hours.",
         used_for=["Tropical storms now"], files=[]),
    dict(id="openaq", title="OpenAQ API v3: latest PM2.5 at stations in Vietnam", publisher="OpenAQ (data from each station's provider)",
         homepage="https://openaq.org/", license="Per station: only licences that allow commercial use and redistribution are kept",
         description="The latest hourly PM2.5 (µg/m³) of every OpenAQ location in Vietnam with a PM2.5 sensor, at most 6 hours "
         "old, kept only when every licence OpenAQ lists for the location allows commercial use and redistribution; each "
         "station shows its provider and licence. Coloured by the US EPA PM2.5 AQI bands (2024 breakpoints 9.0, 35.4, "
         "55.4, 125.4, 225.4 µg/m³, defined for 24-hour averages: indicative only). Updated every 3 hours.",
         used_for=["Air quality (PM2.5)"], files=[]),
]
