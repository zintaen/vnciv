"""nature_*.json: the "nature now" data of phase N2 (rendering is wired later; plan: web/js/ext/nature/plan.js).

* nature_lights.json: satellite night lights (VIIRS VNL V2.1, 2014 and 2024), mean radiance per land hex, nW/cm²/sr.
* nature_air.json: monthly PM2.5 of 2024 (SatPM2.5 V6.GL.03 monthly, 0.01°) on a 0.25° grid over Vietnam and per province.
* nature_quakes.json: USGS ComCat M 4.5+ since 1900 in the map frame (history; the live 30-day file is ext/now's).
* nature_reefs.json: Allen Coral Atlas coral/algae and seagrass area on a 0.05° grid (only after fetch_reefs() has read
  the Atlas's WFS; it was down when this stream ran).
nature_fires.json (FIRMS, last 7 days) is written by tools/live_nature.py, not here.
"""
from __future__ import annotations

import datetime as dt
import json
import re

import numpy as np

from ..fetch import RAW
from ..sources_nature import BOX, SATPM_M, VNL
from ..store import write_web
from .common import World

FRAME = (101.5, 7.5, 118.5, 24.0)  # lon/lat window read from the rasters (mainland, Hoàng Sa, Trường Sa)
AIR_RES = 0.25
# The Zenodo copy is not on one scale: 2012-2021 are stored × 10, 2022-2024 as the original nW/cm²/sr (Hà Nội's
# 105.7-106.0° E, 20.9-21.1° N window reads mean 138.6 in 2021 and 15.2 in 2022; checked again in lights()).
VNL_SCALE = {2014: 10.0, 2024: 1.0}
SATPM_GRID = dict(lon0=65.0, lat1=60.0, res=0.01, nrow=7000, ncol=8000)  # the AS files' grid (netCDF driver, north-up)


def _hex_mean(W, lon, lat, val, ok):
    from .ext_themes import hex_mean
    return hex_mean(W, lon, lat, val, ok)


# --- night lights ------------------------------------------------------------------------------------------------------
def lights_year(W, year):
    import rasterio
    from rasterio.windows import from_bounds
    with rasterio.open(RAW / "vnl_v2_zenodo" / VNL[year]) as src:
        win = from_bounds(*FRAME, src.transform).round_offsets().round_lengths()
        v = src.read(1, window=win).astype(np.float64)
        t = src.window_transform(win)
    rows, cols = np.indices(v.shape)
    lon, lat = t * (cols.ravel() + 0.5, rows.ravel() + 0.5)
    v = v.ravel()
    ok = v >= 0  # nodata -32768
    hn = (np.asarray(lon) > 105.7) & (np.asarray(lon) < 106.0) & (np.asarray(lat) > 20.9) & (np.asarray(lat) < 21.1)
    vals = _hex_mean(W, np.asarray(lon), np.asarray(lat), v / VNL_SCALE[year], ok)
    return [None if x is None else round(x, 2) for x in vals], float(v[hn].mean() / VNL_SCALE[year])


def lights(W):
    (a, ha), (b, hb) = lights_year(W, 2014), lights_year(W, 2024)
    assert 0.5 < hb / ha < 3, ("night-light scales changed in the Zenodo copy", ha, hb)
    land = [x for x in b if x is not None]
    return dict(
        version=1, sources=["vnl_v2_zenodo"], unit="nW/cm²/sr", years=[2014, 2024],
        rules=dict(
            values="Mean of the 500 m VIIRS annual night-light pixels (VNL V2.1 'average', Earth Observation Group; "
                   "Zenodo copy 17294744, which stores 2012-2021 × 10 and 2022-2024 unscaled: divided accordingly) whose centre falls in the hex and inside Vietnam's provinces. "
                   "Water and foreign hexes are null. 2014 and 2024 are both measured years (the copy's back-extrapolated "
                   "2000-2011 are not used).",
            caveat="Radiance seen from space at night: lit roads, cities, ports, industry and "
                   "fishing harbours; it is not population and not electricity use. Pixels of about 500 m blur bright "
                   "spots into their neighbours. The copy keeps whole numbers (2024: 1 nW/cm²/sr steps, 2014: 0.1), "
                   "so faint rural light reads as 0. Glare from brightly lit offshore fishing boats can spill into coastal "
                   "pixels."),
        domain=[float(np.percentile(land, 2)), float(max(land))],
        v2014=a, v2024=b)


# --- air: monthly PM2.5 ------------------------------------------------------------------------------------------------
def satpm_month(m):
    """The Vietnam window (north-up) of one monthly SatPM file, cached as .npy; read over HTTP ranges (HDF5 driver)."""
    d = RAW / "satpm_v6gl03_monthly"
    d.mkdir(parents=True, exist_ok=True)
    g = SATPM_GRID
    r0, r1 = int(round((g["lat1"] - FRAME[3]) / g["res"])), int(round((g["lat1"] - FRAME[1]) / g["res"]))
    c0, c1 = int(round((FRAME[0] - g["lon0"]) / g["res"])), int(round((FRAME[2] - g["lon0"]) / g["res"]))
    url = SATPM_M.format(m=m)
    name = url.rsplit("/", 1)[1].replace(".nc", f".r{r0}-{r1}.c{c0}-{c1}.npy")
    p, man_p = d / name, d / "manifest.json"
    man = json.loads(man_p.read_text()) if man_p.exists() else {}
    if p.exists() and name in man:
        return np.load(p), (r0, c0)
    import rasterio
    from rasterio.windows import Window
    print(f"  ↓ {url} (rows {r0}-{r1}, cols {c0}-{c1})")
    # the netCDF driver cannot read /vsicurl on macOS; GDAL's HDF5 one can (its rows run south-up)
    with rasterio.open(f'HDF5:"/vsicurl/{url}"://PM25') as src:
        assert src.shape == (g["nrow"], g["ncol"]), src.shape
        tags = src.tags()
        assert tags.get("LAT_DELTA") == "0.01" and tags.get("SPATIALCOVERAGE") == "AS", tags
        v = src.read(1, window=Window(c0, g["nrow"] - r1, c1 - c0, r1 - r0))[::-1].astype(np.float32)
    np.save(p, v)
    man[name] = {"url": url, "retrieved": dt.date.today().isoformat(), "window": f"rows {r0}-{r1}, cols {c0}-{c1} (north-up)",
                 "bytes": p.stat().st_size}
    man_p.write_text(json.dumps(man, indent=1))
    return v, (r0, c0)


def air(W):
    from .ext_env import provinces_of
    g = SATPM_GRID
    first, (r0, c0) = satpm_month(1)
    rows, cols = np.indices(first.shape)
    lat = g["lat1"] - (r0 + rows.ravel() + 0.5) * g["res"]
    lon = g["lon0"] + (c0 + cols.ravel() + 0.5) * g["res"]
    prov = provinces_of(W, lon, lat)
    inside = prov >= 0
    ci = np.floor((lon - FRAME[0]) / AIR_RES).astype(np.int64)
    cj = np.floor((FRAME[3] - lat) / AIR_RES).astype(np.int64)
    ncol = int(round((FRAME[2] - FRAME[0]) / AIR_RES))
    key = cj * ncol + ci
    cells = np.unique(key[inside])
    pos = {int(k): n for n, k in enumerate(cells)}
    grid = np.full((len(cells), 12), np.nan)
    nprov = len(W.states)
    per_prov = np.full((nprov, 12), np.nan)
    nat = []
    for m in range(1, 13):
        v = (first if m == 1 else satpm_month(m)[0]).ravel().astype(np.float64)
        ok = inside & np.isfinite(v) & (v >= 0) & (v < 1000)
        idx = np.array([pos[int(k)] for k in key[ok]]) if ok.any() else np.array([], int)
        n = np.bincount(idx, minlength=len(cells))
        s = np.bincount(idx, weights=v[ok], minlength=len(cells))
        grid[:, m - 1] = np.where(n > 0, s / np.maximum(n, 1), np.nan)
        pn = np.bincount(prov[ok], minlength=nprov)
        ps = np.bincount(prov[ok], weights=v[ok], minlength=nprov)
        per_prov[:, m - 1] = np.where(pn > 0, ps / np.maximum(pn, 1), np.nan)
        nat.append(round(float(v[ok].mean()), 1))
    r1 = lambda x: None if not np.isfinite(x) else round(float(x), 1)  # noqa: E731
    out_cells = [[round(FRAME[0] + (int(k) % ncol) * AIR_RES, 2), round(FRAME[3] - (int(k) // ncol + 1) * AIR_RES, 2)]
                 + [r1(x) for x in grid[n]] for n, k in enumerate(cells)]
    return dict(
        version=1, sources=["satpm_v6gl03_monthly"], unit="µg/m³", year=2024, res=AIR_RES,
        rules=dict(
            cells="Each 0.25° cell (west and south edge given; the cell spans +0.25° east and north) with at least one "
                  "0.01° SatPM2.5 pixel inside Vietnam's provinces: the mean of those pixels for each month of 2024 "
                  "(area mean, not population-weighted).",
            provinces="Area mean of the pixels inside each of the 34 provinces (2025 outlines), each month of 2024.",
            national="Area mean of all pixels inside Vietnam, each month of 2024.",
            caveat="Satellite-and-model estimate (Shen et al. 2024), not station measurements; one year (2024), not a "
                   "multi-year climatology. The US EPA bands used by the live station layer (ext/now) are defined for "
                   "24-hour means."),
        fields=["lon", "lat"] + [f"m{m}" for m in range(1, 13)],
        national=nat,
        provinces={W.states[k]: [r1(x) for x in per_prov[k]] for k in range(nprov)},
        cells=out_cells)


# --- earthquakes in history --------------------------------------------------------------------------------------------
SEA_EN, SEA_VI = "East Sea (Biển Đông)", "Biển Đông"
_DIR_VI = {"N": "Bắc", "S": "Nam", "E": "Đông", "W": "Tây", "NE": "Đông Bắc", "NW": "Tây Bắc", "SE": "Đông Nam", "SW": "Tây Nam"}


def sea_place(place):
    """USGS place text → (en, vi): 'South China Sea' is written East Sea (Biển Đông), the distance/direction kept
    ('12 km NNE of …' → '12 km về phía Bắc Đông Bắc của …'); vi is None for a place that does not name the sea."""
    if "South China Sea" not in place:
        return place, None
    en = place.replace("South China Sea", SEA_EN)
    m = re.match(r"(\d+) km ([NSEW]{1,3}) of (.*)$", place)
    if not m:
        return en, place.replace("South China Sea", SEA_VI)
    d = m[2]
    dv = _DIR_VI.get(d) or f"{_DIR_VI[d[0]]} {_DIR_VI[d[1:]]}"
    return en, f"{m[1]} km về phía {dv} của {m[3].replace('South China Sea', SEA_VI)}"


def quakes(W):
    from .ext_env import provinces_of
    gj = json.loads((RAW / "usgs_comcat_history" / "quakes_m45_1900_2026.geojson").read_text())
    ev = []
    for f in gj["features"]:
        p = f["properties"]
        if p.get("type") != "earthquake" or p.get("mag") is None:
            continue
        lon, lat, depth = f["geometry"]["coordinates"][:3]
        t = dt.datetime(1970, 1, 1) + dt.timedelta(milliseconds=p["time"])
        en, vi = sea_place(p.get("place") or "")
        ev.append([t.strftime("%Y-%m-%d"), round(lat, 3), round(lon, 3), None if depth is None else round(depth, 1),
                   round(p["mag"], 1), p.get("magType") or "", en, f["id"], vi])
    lon = np.array([e[2] for e in ev])
    lat = np.array([e[1] for e in ev])
    pv = provinces_of(W, lon, lat)
    for e, k in zip(ev, pv):
        e.insert(8, W.states[k] if k >= 0 else None)  # province stays at index 8; place_vi is last
    ev.sort(key=lambda e: e[0])
    early = sum(e[0] < "1970" for e in ev)
    return dict(
        version=1, sources=["usgs_comcat_history"], frame=BOX,
        rules=dict(
            events="Every ComCat event of type 'earthquake' with magnitude 4.5 or more from 1900-01-01 to 2026-11-01 "
                   "inside 7.5-24° N, 101.5-118° E, as published (date UTC, magnitude and its type, depth km, USGS place "
                   "text, event id). 'province' is the 2025 province whose outline holds the epicentre, else null "
                   "(sea or a neighbouring country).",
            caveat=f"Early events are far fewer in the catalogue ({early} before 1970, {len(ev) - early} from 1970 on): "
                   "a gap in recording, not in earthquakes. Place texts are USGS's English descriptions, except that "
                   "USGS's name for the sea off Vietnam's coast is written East Sea (Biển Đông) (distance and direction "
                   "kept); place_vi is the Vietnamese for those, null elsewhere."),
        fields=["date", "lat", "lon", "depth", "mag", "mag_type", "place", "id", "province", "place_vi"],
        events=ev)


# --- coral reefs and seagrass ------------------------------------------------------------------------------------------
REEF_RES = 0.05
REEF_CLASSES = {"Coral/Algae": "coral", "Seagrass": "seagrass"}


def reef_point(geom):
    """A representative point of a (Multi)Polygon: the mean vertex of its largest outer ring (polygons are small)."""
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    ring = max((p[0] for p in polys), key=len)
    return sum(c[0] for c in ring) / len(ring), sum(c[1] for c in ring) / len(ring)


def reef_grid(features, res=REEF_RES):
    """Allen Coral Atlas benthic features → {(lon0, lat0): {class: km²}} on a res° grid (each feature counted once, at
    its representative point; feature ids deduplicate polygons returned by two tiles)."""
    seen, out = set(), {}
    for f in features:
        cls = REEF_CLASSES.get((f.get("properties") or {}).get("class_name"))
        if not cls or f.get("id") in seen or not f.get("geometry"):
            continue
        seen.add(f.get("id"))
        lon, lat = reef_point(f["geometry"])
        k = (round(float(np.floor(lon / res)) * res, 2), round(float(np.floor(lat / res)) * res, 2))
        c = out.setdefault(k, {})
        c[cls] = c.get(cls, 0.0) + float(f["properties"].get("area_sqkm") or 0)
    return out


def fetch_reefs(tile=1.0, cap=200_000):
    """Download the Allen Coral Atlas benthic polygons (coral/algae, seagrass) of the map frame from its public WFS, one
    1° tile at a time (gzip-cached per tile in data/raw/allen_coral_atlas/tiles/; rerun to resume), then write the grid
    summary benthic_vn_grid.json that build() turns into nature_reefs.json. The service cannot page (no primary key), so a
    tile whose answer is cut short is split into quarters. A polygon touching two tiles comes back for both: it is kept
    only in the tile that holds its representative point (reef_point). Run:
        uv run python -c "from pipeline.build.ext_nature import fetch_reefs; fetch_reefs()"
    """
    import gzip
    import urllib.parse
    import urllib.request
    from ..sources_nature import ACA_WFS
    d = RAW / "allen_coral_atlas"
    (d / "tiles").mkdir(parents=True, exist_ok=True)
    man_p = d / "manifest.json"
    man = json.loads(man_p.read_text()) if man_p.exists() else {}

    def get(w, s, size):
        q = dict(request="GetFeature", typeNames="coral-atlas:benthic_data_verbose", outputFormat="application/json",
                 count=cap, srsName="EPSG:4326",
                 CQL_FILTER=f"class_name IN ('Coral/Algae','Seagrass') AND BBOX(geom,{w},{s},{w + size},{s + size},'CRS:84')")
        url = ACA_WFS + "&" + urllib.parse.urlencode(q)
        req = urllib.request.Request(url, headers={"User-Agent": "vnciv-pipeline/0.1 (+static map project)"})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=300) as r:
                    fc = json.load(r)
                break
            except OSError:  # the Atlas's gateway answers 502 now and then
                if attempt == 3:
                    raise
                import time
                time.sleep(60)
        if fc.get("numberReturned", 0) < fc.get("numberMatched", 0):
            h = size / 2
            return [f for x in (w, w + h) for y in (s, s + h) for f in get(x, y, h)[0]], url
        keep = []
        for f in fc.get("features", []):
            x, y = reef_point(f["geometry"]) if f.get("geometry") else (None, None)
            if x is not None and w <= x < w + size and s <= y < s + size:
                keep.append(f)
        return keep, url

    feats = []
    for lon in np.arange(FRAME[0], FRAME[2], tile):
        for lat in np.arange(FRAME[1], FRAME[3], tile):
            lon, lat = round(float(lon), 3), round(float(lat), 3)
            name = f"tiles/benthic_{lon:.1f}_{lat:.1f}.json.gz"
            p = d / name
            if not p.exists():
                got, url = get(lon, lat, tile)
                p.write_bytes(gzip.compress(json.dumps(dict(type="FeatureCollection", features=got)).encode()))
                man[name] = {"url": url, "retrieved": dt.date.today().isoformat(), "features": len(got)}
                man_p.write_text(json.dumps(man, indent=1))
                print(f"  reefs {lon:.1f} {lat:.1f}: {len(got)}", flush=True)
            feats += json.loads(gzip.decompress(p.read_bytes()))["features"]
    g = reef_grid(feats)
    cells = sorted([lo, la, round(c.get("coral", 0), 4), round(c.get("seagrass", 0), 4)] for (lo, la), c in g.items())
    cells = [c for c in cells if c[2] + c[3] > 0]  # under 50 m² in all rounds to 0
    doc = dict(version=1, sources=["allen_coral_atlas"], res=REEF_RES, unit="km²",
               rules=dict(cells="Allen Coral Atlas benthic polygons of class Coral/Algae or Seagrass, each counted once at its "
                          "mean outer-ring vertex, their areas (area_sqkm) summed per 0.05° cell (west and south edge given). "
                          "Cells with under 50 m² in all (0 after rounding) are left out. No polygon is redistributed. The cells cover the whole map frame (7.5-24° N, 101.5-118.5° E), "
                          "neighbouring countries' coasts and the Spratly and Paracel reefs included.",
                          caveat="Shallow reefs mapped from 3.7 m satellite imagery: deeper reefs and seagrass are missing. "
                          "'Coral/Algae' is 'any hardbottom area supporting living coral and/or algae' (the Atlas's class "
                          "descriptions), not live coral cover. CC BY 4.0, Allen Coral Atlas (2022) doi:10.5281/zenodo.3833242."),
               fields=["lon", "lat", "coral_km2", "seagrass_km2"], cells=cells)
    (d / "benthic_vn_grid.json").write_text(json.dumps(doc, ensure_ascii=False))
    return doc


def reefs():
    """The grid summary written by fetch_reefs() (None when the Atlas's service has not been read yet)."""
    p = RAW / "allen_coral_atlas" / "benthic_vn_grid.json"
    return json.loads(p.read_text()) if p.exists() else None


def build():
    W = World()
    write_web("nature_lights.json", lights(W))
    write_web("nature_air.json", air(W))
    write_web("nature_quakes.json", quakes(W))
    r = reefs()
    if r:
        write_web("nature_reefs.json", r)
    else:
        print("    nature_reefs.json: no Allen Coral Atlas cache (data/raw/allen_coral_atlas/), skipped")
