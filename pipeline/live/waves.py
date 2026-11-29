# /// script
# requires-python = ">=3.12"
# dependencies = ["pygrib==2.1.8", "numpy==2.5.4", "pyproj==3.8.0"]
# ///
"""Wave height now for the land layer's surf foam: NOAA GFS-Wave (WAVEWATCH III) 0.25° → the weather's 0.5° grid.

    uv run --script pipeline/live/waves.py OUT_DIR      # writes OUT_DIR/waves.json

Same box, grid and cycle choice as gfs.py (whose pure helpers it reuses): the newest GFS-Wave cycle whose forecast for
the current hour is on NOMADS, one field (HTSGW, significant height of combined wind waves and swell, metres) through
the NOMADS grib filter (filter_gfswave.pl). Land points have no value (null). A model forecast, not observations; NOAA
data is public domain. Nothing is written unless the file is fetched, decoded and passes validate().
"""
from __future__ import annotations

import datetime as dt
import json
import sys
import urllib.parse
from pathlib import Path

try:
    from . import gfs
except ImportError:  # run as a script: pipeline/live is on sys.path
    import gfs

FILTER = gfs.NOMADS + "/cgi-bin/filter_gfswave.pl"
SOURCE = "NOAA GFS-Wave (public domain)"
H_MAX = 25.0  # m: the largest significant wave heights ever modelled are ~20 m


def file_name(c: dt.datetime, fh: int) -> tuple[str, str]:
    return f"/gfs.{c:%Y%m%d}/{c:%H}/wave/gridded", f"gfswave.t{c:%H}z.global.0p25.f{fh:03d}.grib2"


def filter_url(c: dt.datetime, fh: int) -> str:
    d, f = file_name(c, fh)
    q = {"dir": d, "file": f, "var_HTSGW": "on", "subregion": "", "toplat": 24.25, "bottomlat": 7.25, "leftlon": 101.25, "rightlon": 118.25}  # a margin: the wave filter may leave out the edge
    return FILTER + "?" + urllib.parse.urlencode(q)


def validate(doc: dict) -> dict:
    """Raise ValueError unless `doc` is a well-formed wave file; return it."""
    if doc.get("schema") != 1 or doc.get("source") != SOURCE or doc.get("grid") != gfs.GRID:
        raise ValueError("schema / source / grid")
    for k in ("run", "valid", "generated"):
        dt.datetime.strptime(doc.get(k, ""), "%Y-%m-%dT%H:%M:%SZ")
    h = doc.get("h")
    n = gfs.GRID["nlat"] * gfs.GRID["nlon"]
    if not isinstance(h, list) or len(h) != n:
        raise ValueError(f"h: expected {n} values")
    if not all(v is None or (isinstance(v, (int, float)) and 0 <= v <= H_MAX) for v in h):
        raise ValueError("h: value out of range")
    if sum(v is not None for v in h) < n // 4:
        raise ValueError("h: too few sea points")
    return doc


def decode(path: Path) -> list:
    import pygrib  # only here

    with pygrib.open(str(path)) as g:
        for m in g:
            if m.shortName == "swh":
                la, lo = m.latlons()
                vals = m.values  # a masked array over land
                filled = vals.filled(-1).tolist() if hasattr(vals, "filled") else vals.tolist()
                out = gfs.sample(filled, la.tolist(), lo.tolist())
                return [None if v < 0 or v > H_MAX else round(v, 1) for v in out]
    raise ValueError("HTSGW (swh) missing from the GRIB file")


def build(out_dir: Path, now: dt.datetime | None = None) -> dict:
    now = now or dt.datetime.now(dt.UTC).replace(tzinfo=None)
    for c, fh in gfs.pick_cycle(now):
        try:  # a cycle not yet on NOMADS answers with an error page or a 404
            grib = gfs.get(filter_url(c, fh), tries=1, timeout=120)
        except RuntimeError:
            continue
        if grib.startswith(b"GRIB"):
            break
    else:
        raise RuntimeError("no recent GFS-Wave cycle on NOMADS")
    out_dir.mkdir(parents=True, exist_ok=True)
    tmp = out_dir / "waves.grb2"
    tmp.write_bytes(grib)
    try:
        h = decode(tmp)
    finally:
        tmp.unlink(missing_ok=True)
    doc = validate({
        "schema": 1, "source": SOURCE, "model": "GFS-Wave / WAVEWATCH III 0.25° (NOAA NCEP), sampled every 0.5°",
        "url": "https://polar.ncep.noaa.gov/waves/",
        "note": "Model forecast, not observations. h = significant wave height (combined wind waves and swell), metres; "
                "null over land. Row-major from the south-west point, rows going north.",
        "run": gfs.iso(c), "fhour": fh, "valid": gfs.iso(c + dt.timedelta(hours=fh)), "generated": gfs.iso(now),
        "grid": gfs.GRID, "h": h,
    })
    (out_dir / "waves.json").write_text(json.dumps(doc, separators=(",", ":")))
    return doc


if __name__ == "__main__":
    d = build(Path(sys.argv[1] if len(sys.argv) > 1 else "out"))
    sea = [v for v in d["h"] if v is not None]
    print(f"GFS-Wave run {d['run']} +{d['fhour']} h → valid {d['valid']}; {len(sea)} sea points, h {min(sea)}…{max(sea)} m")
