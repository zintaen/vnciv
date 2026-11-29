"""Live files of the "nature now" stream (phase N2); stdlib only, so a scheduled job can run it like pipeline/live/now.py.

    python3 tools/live_nature.py OUT_DIR    # fires.json (no key); with OPENAQ_API_KEY also aq_months.json
    python3 tools/live_nature.py --snapshot # the small committed snapshot web/data/nature_fires.json

fires.json: NASA FIRMS VIIRS active-fire detections of the last 7 days in the map frame, from the public regional CSV
files (no MAP_KEY needed; FIRMS refreshes them several times a day). aq_months.json: OpenAQ's month-of-year PM2.5
climatology (days aggregated to month of year) of every Vietnamese station whose licences all allow commercial use
and redistribution (the rule of pipeline/live/now.py). Pure parsers (parse_firms, parse_monthofyear) are tested in
tests/test_nature.py. A failing source is reported; the other file is still written; exit status 1.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline" / "live"))
from now import BOX, OPENAQ, get_json, iso, open_licence  # noqa: E402  (same frame, same licence rule)

sys.path.insert(0, str(ROOT))
from pipeline.sources_nature import FIRMS_FILES  # noqa: E402

UA = "vnciv-nature/1 (+https://github.com/zintaen/vnciv)"
FIRE_FIELDS = ["lat", "lon", "time", "sat", "frp", "conf", "night"]
FIRE_RULE = ("Every VIIRS active-fire detection (NOAA-20, NOAA-21, Suomi NPP; 375 m pixels) of the last 7 days inside "
             "7.5–24° N, 101.5–118° E with FIRMS confidence 'nominal' or 'high' ('low' is left out). A detection is the "
             "centre of a hot pixel: open burning of fields and forests, but also gas flares, factories and volcanoes; "
             "one fire seen by two satellites is two rows. Time is the overpass time (UTC). frp is the fire radiative "
             "power in MW. Clouds hide fires, so an empty area is not proof of no fire. When the week's file would pass 950 kB "
             "(burning season), the oldest detections are dropped and trimmed_before gives the first time kept.")
FIRMS_CREDIT = ("We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System "
                "(FIRMS) (https://www.earthdata.nasa.gov/data/tools/firms), part of NASA's Earth Science Data and "
                "Information System (ESDIS).")
AQM_RULE = ("For each OpenAQ station in Vietnam with a PM2.5 sensor whose licences all allow commercial use and "
            "redistribution: OpenAQ's daily means aggregated to the month of year over the station's whole record "
            "(/v3/sensors/{id}/days/monthofyear), kept for a month only when at least 10 days were observed. µg/m³.")
MAX_BYTES = 950_000  # the upload Edge Function takes JSON bodies of at most 1 MB
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]


def fetch_text(url: str, timeout: int = 180) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8")


def parse_firms(text: str, box: dict = BOX) -> list[list]:
    """FIRMS VIIRS CSV → rows [lat, lon, "YYYY-MM-DDTHH:MMZ", sat, frp, "n"|"h", 0|1] in the box, low confidence dropped."""
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        try:
            lat, lon = float(r["latitude"]), float(r["longitude"])
        except (KeyError, ValueError):
            continue
        conf = (r.get("confidence") or "").strip().lower()
        if not (box["s"] <= lat <= box["n"] and box["w"] <= lon <= box["e"]) or conf not in ("nominal", "high"):
            continue
        t = r["acq_time"].zfill(4)
        frp = float(r["frp"]) if r.get("frp") not in (None, "") else None
        out.append([round(lat, 4), round(lon, 4), f"{r['acq_date']}T{t[:2]}:{t[2:]}Z", r.get("satellite") or "",
                    round(frp, 1) if frp is not None else None, conf[0], 1 if r.get("daynight") == "N" else 0])
    return out


def fires(now: dt.datetime) -> dict:
    rows, per_sat = [], {}
    for sat, url in FIRMS_FILES.items():
        r = parse_firms(fetch_text(url))
        per_sat[sat] = len(r)
        rows += r
    rows.sort(key=lambda x: x[2])
    doc = dict(schema=1, generated=iso(now), source="NASA FIRMS (VIIRS 375 m, NRT)", source_id="nasa_firms_viirs",
               url="https://firms.modaps.eosdis.nasa.gov/map/", license="NASA open data (no restriction); acknowledgement below",
               credit=FIRMS_CREDIT, rule=FIRE_RULE, per_satellite=per_sat, fields=FIRE_FIELDS, fires=rows, trimmed_before=None)
    return trim(doc)


def trim(doc: dict, limit: int = MAX_BYTES) -> dict:
    """Drop the oldest detections until the file fits the upload limit (burning season); trimmed_before says from when."""
    rows = doc["fires"]
    while rows and len(json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()) > limit:
        cut = rows[len(rows) // 10][2]  # the oldest tenth, by time
        rows = [r for r in rows if r[2] >= cut] if any(r[2] < cut for r in rows) else rows[len(rows) // 10:]
        doc["fires"], doc["trimmed_before"] = rows, rows[0][2] if rows else None
    return doc


def month_of(item: dict) -> int | None:
    """Month (1-12) of a month-of-year result: the period label ("1".."12" or a month name), else its start date."""
    p = item.get("period") or {}
    lab = str(p.get("label") or "").strip().lower()
    if lab.isdigit() and 1 <= int(lab) <= 12:
        return int(lab)
    if lab[:3] in MONTHS:
        return MONTHS.index(lab[:3]) + 1
    f = ((p.get("datetimeFrom") or {}).get("utc") or "")[5:7]
    return int(f) if f.isdigit() and 1 <= int(f) <= 12 else None


def parse_monthofyear(results: list, min_days: int = 10) -> list:
    """OpenAQ month-of-year results → 12 values (µg/m³, 1 decimal) or None where under `min_days` days were observed."""
    out = [None] * 12
    for it in results:
        m, v = month_of(it), it.get("value")
        n = (it.get("coverage") or {}).get("observedCount") or 0
        if m and v is not None and 0 <= v < 1000 and n >= min_days:
            out[m - 1] = round(v, 1)
    return out


def aq_months(now: dt.datetime, key: str) -> dict:
    h = {"X-API-Key": key}
    lic = {x["id"]: x for x in get_json(f"{OPENAQ}/licenses?limit=1000", h)["results"]}
    locs, page = [], 1
    while True:
        r = get_json(f"{OPENAQ}/locations?iso=VN&parameters_id=2&limit=1000&page={page}", h)["results"]
        locs += r
        if len(r) < 1000:
            break
        page += 1
    out = []
    for loc in locs:
        ls = open_licence(loc, lic)
        sens = [s["id"] for s in loc.get("sensors", []) if (s.get("parameter") or {}).get("name") == "pm25"]
        if not ls or not sens:
            continue
        months = parse_monthofyear(get_json(f"{OPENAQ}/sensors/{sens[0]}/days/monthofyear", h)["results"])
        time.sleep(1.1)  # OpenAQ allows 60 requests a minute
        if any(v is not None for v in months):
            c = loc["coordinates"]
            out.append(dict(id=loc["id"], name=loc.get("name") or "", lat=round(c["latitude"], 4), lon=round(c["longitude"], 4),
                            pm25=months, first=(loc.get("datetimeFirst") or {}).get("utc"), last=(loc.get("datetimeLast") or {}).get("utc"),
                            provider=(loc.get("provider") or {}).get("name") or "", license=", ".join(x.get("name") or "" for x in ls)))
    return dict(schema=1, generated=iso(now), source="OpenAQ (data from each station's provider)", source_id="openaq",
                url="https://explore.openaq.org/", rule=AQM_RULE, unit="µg/m³", stations=out)


def main(argv: list[str]) -> int:
    now = dt.datetime.now(dt.UTC).replace(tzinfo=None, microsecond=0)
    if argv and argv[0] == "--snapshot":
        doc = fires(now)
        (ROOT / "web" / "data" / "nature_fires.json").write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False))
        print(f"nature_fires.json: {len(doc['fires'])} fires {doc['per_satellite']}")
        return 0
    out_dir = Path(argv[0] if argv else "out")
    out_dir.mkdir(parents=True, exist_ok=True)
    jobs = {"fires": lambda: fires(now)}
    key = os.environ.get("OPENAQ_API_KEY", "").strip()
    if key:
        jobs["aq_months"] = lambda: aq_months(now, key)
    else:
        print("aq_months: OPENAQ_API_KEY not set, skipped")
    failed = 0
    for name, job in jobs.items():
        try:
            doc = job()
            (out_dir / f"{name}.json").write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False))
            print(f"{name}: {len(doc.get('fires', doc.get('stations', [])))} items")
        except Exception as err:  # noqa: BLE001 (one source down must not stop the other)
            failed = 1
            print(f"{name}: FAILED ({err}); its last uploaded file stays", file=sys.stderr)
    return failed


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
