# /// script
# requires-python = ">=3.12"
# dependencies = ["pygrib==2.1.8", "numpy==2.5.4", "pyproj==3.8.0"]
# ///
"""Weather now for the map's atmos layer: NOAA GFS 0.25° → a 0.5° grid over Vietnam → one compact JSON.

    uv run --script pipeline/live/gfs.py OUT_DIR        # writes OUT_DIR/now.json (no per-run copies: owner, 2026-11-29)

Picks the newest GFS cycle (00/06/12/18 UTC) whose forecast for the current hour is on NOMADS, downloads only the
box 7.5–24° N, 101.5–118° E (mainland, Hoàng Sa, Trường Sa) and six fields through the NOMADS grib filter
(filter_gfs_0p25.pl), decodes it with pygrib (ecCodes) and keeps every second grid point (0.5°, exact GFS points: no
interpolation). Fields are the model's instantaneous values at the valid time: 2 m temperature, precipitation rate,
total cloud cover, 10 m wind (u, v) and 2 m relative humidity. GFS is a model forecast (or, at hour 0, an analysis),
not an observation; the browser labels it so.

Nothing is written unless the whole file is fetched, decoded and passes validate(), so on any failure the
workflow uploads nothing and the last good now.json stays in place. Pure helpers (pick_cycle, sample, validate)
need no third-party package and are tested in tests/test_live.py.
"""
from __future__ import annotations

import datetime as dt
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

NOMADS = "https://nomads.ncep.noaa.gov"
FILTER = NOMADS + "/cgi-bin/filter_gfs_0p25.pl"
UA = "vnciv-weather/1 (+https://github.com/zintaen/vnciv)"
# The output grid: lat0/lon0 is the south-west point, rows go north, columns east (row-major, lat outer).
GRID = dict(lat0=7.5, lon0=101.5, step=0.5, nlat=34, nlon=34)  # 7.5–24.0° N, 101.5–118.0° E
# key in the JSON → (GRIB shortName, convert, decimals); all "instant" messages
FIELDS = {
    "t": ("2t", lambda k: k - 273.15, 1),          # °C, 2 m
    "rain": ("prate", lambda r: r * 3600, 2),      # mm/h (kg m-2 s-1 × 3600)
    "cloud": ("tcc", lambda c: c, 0),              # %, entire atmosphere
    "u": ("10u", lambda u: u, 1),                  # m/s, 10 m, towards the east
    "v": ("10v", lambda v: v, 1),                  # m/s, 10 m, towards the north
    "rh": ("2r", lambda h: h, 0),                  # %, 2 m
}
RANGES = {"t": (-40, 55), "rain": (0, 500), "cloud": (0, 100), "u": (-100, 100), "v": (-100, 100), "rh": (0, 100)}
SOURCE = "NOAA GFS (public domain)"


def get(url: str, tries: int = 3, timeout: int = 60) -> bytes:
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as err:  # noqa: BLE001 (network: retry, then give up)
            if k == tries - 1:
                raise RuntimeError(f"{url}: {err}") from err
            time.sleep(5 * (k + 1))
    raise AssertionError


def pick_cycle(now: dt.datetime, back: int = 4):
    """Candidate (cycle, forecast hour) pairs, newest cycle first: the hour nearest `now` (1…120; hour 0 has no
    instantaneous precipitation rate)."""
    c0 = now.replace(minute=0, second=0, microsecond=0, hour=now.hour - now.hour % 6)
    out = []
    for k in range(back):
        c = c0 - dt.timedelta(hours=6 * k)
        fh = max(1, round((now - c).total_seconds() / 3600))
        if fh <= 120:
            out.append((c, fh))
    return out


def file_name(c: dt.datetime, fh: int) -> tuple[str, str]:
    return f"/gfs.{c:%Y%m%d}/{c:%H}/atmos", f"gfs.t{c:%H}z.pgrb2.0p25.f{fh:03d}"


def available(c: dt.datetime, fh: int) -> bool:
    d, f = file_name(c, fh)
    try:  # the .idx is written after the GRIB file is complete
        return b":TMP:2 m above ground:" in get(f"{NOMADS}/pub/data/nccf/com/gfs/prod{d}/{f}.idx", tries=1)
    except RuntimeError:
        return False


def filter_url(c: dt.datetime, fh: int) -> str:
    d, f = file_name(c, fh)
    q = {"dir": d, "file": f, "subregion": "", "toplat": 24, "bottomlat": 7.5, "leftlon": 101.5, "rightlon": 118}
    for v in ("TMP", "PRATE", "TCDC", "UGRD", "VGRD", "RH"):
        q[f"var_{v}"] = "on"
    for lev in ("2_m_above_ground", "10_m_above_ground", "surface", "entire_atmosphere"):
        q[f"lev_{lev}"] = "on"
    return FILTER + "?" + urllib.parse.urlencode(q)


def sample(values, lats, lons, grid=GRID) -> list[float]:
    """Values at the output grid's points (row-major, south → north, west → east) from a lat/lon field given as
    nested lists (any scan order). Every output point must be a point of the input grid (0.5° ⊂ 0.25°)."""
    at = {}
    for row_v, row_la, row_lo in zip(values, lats, lons):
        for v, la, lo in zip(row_v, row_la, row_lo):
            at[(round(la * 4), round(lo * 4))] = v
    out = []
    for i in range(grid["nlat"]):
        for j in range(grid["nlon"]):
            key = (round((grid["lat0"] + i * grid["step"]) * 4), round((grid["lon0"] + j * grid["step"]) * 4))
            if key not in at:
                raise ValueError(f"grid point {key[0] / 4}, {key[1] / 4} not in the GFS field")
            out.append(float(at[key]))
    return out


def validate(doc: dict) -> dict:
    """Raise ValueError unless `doc` is a well-formed weather file; return it."""
    g = doc.get("grid") or {}
    if doc.get("schema") != 1 or doc.get("source") != SOURCE:
        raise ValueError("schema / source")
    n = g.get("nlat", 0) * g.get("nlon", 0)
    if n <= 0 or not all(isinstance(g.get(k), (int, float)) for k in ("lat0", "lon0", "step")):
        raise ValueError("grid")
    for k in ("run", "valid", "generated"):
        dt.datetime.strptime(doc.get(k, ""), "%Y-%m-%dT%H:%M:%SZ")
    if not isinstance(doc.get("fhour"), int) or not 0 <= doc["fhour"] <= 384:
        raise ValueError("fhour")
    for k, (lo, hi) in RANGES.items():
        a = doc.get(k)
        if not isinstance(a, list) or len(a) != n:
            raise ValueError(f"{k}: expected {n} values")
        if not all(isinstance(x, (int, float)) and lo <= x <= hi for x in a):
            raise ValueError(f"{k}: value out of range {lo}…{hi}")
    return doc


def validate_series(doc: dict, n: int = GRID["nlat"] * GRID["nlon"]) -> dict:
    """Raise ValueError unless `doc` is a well-formed series.json: {schema, source, generated, series: [{valid, fields}]}."""
    if doc.get("schema") != 1 or doc.get("source") != SOURCE or not doc.get("series"):
        raise ValueError("series schema / source")
    dt.datetime.strptime(doc.get("generated", ""), "%Y-%m-%dT%H:%M:%SZ")
    for e in doc["series"]:
        dt.datetime.strptime(e.get("valid", ""), "%Y-%m-%dT%H:%M:%SZ")
        for k, (lo, hi) in RANGES.items():
            a = e.get(k)
            if not isinstance(a, list) or len(a) != n or not all(isinstance(x, (int, float)) and lo <= x <= hi for x in a):
                raise ValueError(f"series {k}")
    return doc


def decode(path: Path) -> dict[str, list[float]]:
    import pygrib  # only here: the pure helpers above need no third-party package

    out = {}
    with pygrib.open(str(path)) as g:
        for m in g:
            for key, (short, conv, dec) in FIELDS.items():
                if m.shortName == short and m.stepType == "instant" and key not in out:
                    la, lo = m.latlons()
                    vals = sample(m.values.tolist(), la.tolist(), lo.tolist())
                    out[key] = [round(conv(v), dec) if dec else round(conv(v)) for v in vals]
    missing = set(FIELDS) - set(out)
    if missing:
        raise ValueError(f"fields missing from the GRIB file: {sorted(missing)}")
    return out


def iso(t: dt.datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


SERIES_HOURS = 12  # series.json: the next 12 hourly forecasts of the same cycle; the client fetches it only when now.json is > 1 h from now


def fetch_fields(c: dt.datetime, fh: int, out_dir: Path) -> dict[str, list[float]]:
    grib = get(filter_url(c, fh), timeout=120)
    if not grib.startswith(b"GRIB"):
        raise ValueError(f"NOMADS did not return GRIB: {grib[:200]!r}")
    tmp = out_dir / "gfs.grb2"
    out_dir.mkdir(parents=True, exist_ok=True)
    tmp.write_bytes(grib)
    try:
        return decode(tmp)
    finally:
        tmp.unlink(missing_ok=True)


def build(out_dir: Path, now: dt.datetime | None = None) -> dict:
    now = now or dt.datetime.now(dt.UTC).replace(tzinfo=None)
    for c, fh in pick_cycle(now):
        if available(c, fh):
            break
    else:
        raise RuntimeError("no recent GFS cycle on NOMADS")
    fields = fetch_fields(c, fh, out_dir)
    series = []
    for k in range(1, SERIES_HOURS + 1):  # best effort: an hour NOMADS lacks or fails on is left out (the client takes the nearest)
        try:
            if fh + k <= 120:
                series.append({"valid": iso(c + dt.timedelta(hours=fh + k)), **fetch_fields(c, fh + k, out_dir)})
        except (RuntimeError, ValueError) as err:
            print(f"series +{fh + k} h skipped: {err}", file=sys.stderr)
    valid = c + dt.timedelta(hours=fh)
    doc = validate({
        "schema": 1, "source": SOURCE, "model": "GFS 0.25° (NOAA NCEP), sampled every 0.5°",
        "url": "https://www.nco.ncep.noaa.gov/pmb/products/gfs/",
        "note": "Model forecast (analysis at hour 0), not observations. Instantaneous values at the valid time: t °C "
                "(2 m), rain mm/h (precipitation rate), cloud % (total), u/v m/s (10 m wind towards east/north), "
                "rh % (2 m). Arrays are row-major from the south-west point, rows going north.",
        "run": iso(c), "fhour": fh, "valid": iso(valid), "generated": iso(now),
        "grid": GRID, **fields, **({"series": "series.json"} if series else {}),
    })
    text = json.dumps(doc, separators=(",", ":"), ensure_ascii=False)
    (out_dir / "now.json").write_text(text)
    if series:  # lazy: the client reads it only when now.json is more than 1 h old (the cron runs less often than every 3 h)
        sdoc = validate_series({"schema": 1, "source": SOURCE, "generated": iso(now), "series": series})
        (out_dir / "series.json").write_text(json.dumps(sdoc, separators=(",", ":")))
    return doc


if __name__ == "__main__":
    d = build(Path(sys.argv[1] if len(sys.argv) > 1 else "out"))
    print(f"GFS run {d['run']} +{d['fhour']} h → valid {d['valid']}; "
          f"t {min(d['t'])}…{max(d['t'])} °C, rain max {max(d['rain'])} mm/h")
