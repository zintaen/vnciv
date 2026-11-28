""""Việt Nam lúc này" files for web/js/ext/now (run by .github/workflows/weather.yml every 3 hours; stdlib only).

    python3 pipeline/live/now.py OUT_DIR      # writes quakes.json, storms.json and (with OPENAQ_API_KEY) aq.json

Each file is written only when its source answered and parsed; a failing source is reported and the exit status is
1, but the other files are still written (and uploaded), and the failed one keeps its last good copy in Storage.
The pure parsers (parse_quakes, parse_aq, parse_storm, open_licence) are tested in tests/test_live.py.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

UA = "vnciv-now/1 (+https://github.com/zintaen/vnciv)"
BOX = dict(s=7.5, n=24.0, w=101.5, e=118.0)  # the map's frame (= the weather grid of gfs.py)


def get_json(url: str, headers: dict | None = None, timeout: int = 60):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json", **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def iso(t: dt.datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


# --- earthquakes: USGS FDSN event service (public domain) ------------------------------------------------------------
QUAKES_RULE = ("Every event of magnitude 2.5 or more in the USGS ComCat catalogue in the last 30 days inside "
               "7.5–24° N, 101.5–118° E. USGS lists small events outside the United States only when a regional "
               "network reports them, so smaller quakes in the region may be missing.")


def parse_quakes(gj: dict) -> list[dict]:
    out = []
    for f in gj.get("features", []):
        p, (lon, lat, depth) = f["properties"], f["geometry"]["coordinates"][:3]
        if p.get("mag") is None or p.get("type") != "earthquake":
            continue
        out.append(dict(id=f["id"], mag=round(p["mag"], 1), place=p.get("place") or "", lat=round(lat, 3),
                        lon=round(lon, 3), depth=round(depth, 1) if depth is not None else None,
                        time=iso(dt.datetime.fromtimestamp(p["time"] / 1000, dt.UTC)), url=p.get("url") or ""))
    return sorted(out, key=lambda q: q["time"], reverse=True)


def quakes(now: dt.datetime) -> dict:
    q = dict(format="geojson", minmagnitude=2.5, starttime=iso(now - dt.timedelta(days=30)), minlatitude=BOX["s"],
             maxlatitude=BOX["n"], minlongitude=BOX["w"], maxlongitude=BOX["e"], orderby="time")
    gj = get_json("https://earthquake.usgs.gov/fdsnws/event/1/query?" + urllib.parse.urlencode(q))
    return dict(schema=1, generated=iso(now), source="USGS Earthquake Hazards Program, ComCat (public domain)",
                url="https://earthquake.usgs.gov/earthquakes/search/", rule=QUAKES_RULE, events=parse_quakes(gj))


# --- tropical cyclones: Japan Meteorological Agency, RSMC Tokyo (CC BY 4.0-compatible terms) -------------------------
STORMS_RULE = ("Every tropical cyclone that the Japan Meteorological Agency (RSMC Tokyo, the regional centre for the "
               "western North Pacific and the East Sea) is tracking now: its analysed centre and the forecast centres "
               "it publishes. An empty list means no active tropical cyclone in that basin.")
JMA = "https://www.jma.go.jp/bosai/typhoon/data"


def parse_storm(fc: list) -> dict:
    """JMA forecast.json (a list of parts: a title, the analysis, the forecasts) → name, centre and track."""
    title = next(p for p in fc if p.get("part") == "title")
    pts = []
    for p in fc:
        c, vt = p.get("center"), (p.get("validtime") or {}).get("UTC")
        if isinstance(c, list) and len(c) == 2 and vt:
            pts.append(dict(h=int(p.get("advancedHours") or 0), lat=c[0], lon=c[1], time=vt))
    pts.sort(key=lambda q: q["h"])
    if not pts or pts[0]["h"] != 0:
        raise ValueError("no analysed centre")
    name = title.get("name") or {}
    return dict(number=title.get("typhoonNumber") or "", name=name.get("en") or "", issued=(title.get("issue") or {}).get("UTC"),
                lat=pts[0]["lat"], lon=pts[0]["lon"], time=pts[0]["time"], forecast=pts[1:])


def storms(now: dt.datetime) -> dict:
    out = []
    for e in get_json(f"{JMA}/targetTc.json"):
        tc = e.get("tropicalCyclone") if isinstance(e, dict) else e
        if isinstance(tc, str) and tc.startswith("TC") and tc[2:].isdigit():
            out.append(dict(id=tc, **parse_storm(get_json(f"{JMA}/{tc}/forecast.json"))))
    return dict(schema=1, generated=iso(now), source="Japan Meteorological Agency (RSMC Tokyo)",
                url="https://www.jma.go.jp/bosai/map.html#contents=typhoon", license="JMA Terms of Use (compatible with CC BY 4.0)",
                rule=STORMS_RULE, storms=out)


# --- air quality: OpenAQ v3 (aggregator; each provider's own licence) -----------------------------------------------
OPENAQ = "https://api.openaq.org/v3"
AQ_RULE = ("Every OpenAQ station in Vietnam with a PM2.5 sensor whose latest hourly value is at most 6 hours old, "
           "kept only when every licence OpenAQ lists for it allows commercial use and redistribution (stations "
           "without a licence, or with a non-commercial one, are left out). Values are µg/m³ as reported, not "
           "24-hour averages.")


def open_licence(loc: dict, lic: dict[int, dict]) -> list[dict] | None:
    """The station's licences when all of them allow commercial use and redistribution, else None."""
    ls = loc.get("licenses") or []
    if not ls:
        return None
    for x in ls:
        terms = lic.get(x.get("id"))
        if not terms or not terms.get("commercialUseAllowed") or not terms.get("redistributionAllowed"):
            return None
    return ls


def parse_aq(locs: list, lic: dict[int, dict], latest: dict[int, dict], now: dt.datetime) -> list[dict]:
    """locs: v3 /locations results; latest: location id → its /latest results; → stations with a fresh PM2.5."""
    out = []
    for loc in locs:
        ls = open_licence(loc, lic)
        sensors = {s["id"] for s in loc.get("sensors", []) if (s.get("parameter") or {}).get("name") == "pm25"}
        if not ls or not sensors:
            continue
        for r in latest.get(loc["id"], []):
            t = dt.datetime.strptime(r["datetime"]["utc"][:19], "%Y-%m-%dT%H:%M:%S")
            if r.get("sensorsId") in sensors and r.get("value") is not None and 0 <= r["value"] < 1000 \
                    and dt.timedelta(0) <= now - t <= dt.timedelta(hours=6):
                c = loc["coordinates"]
                out.append(dict(id=loc["id"], name=loc.get("name") or "", lat=round(c["latitude"], 4),
                                lon=round(c["longitude"], 4), pm25=round(r["value"], 1), time=iso(t),
                                provider=(loc.get("provider") or {}).get("name") or "",
                                license=", ".join(x.get("name") or "" for x in ls),
                                attribution=", ".join((x.get("attribution") or {}).get("name") or "" for x in ls)))
                break
    return out


def aq(now: dt.datetime, key: str) -> dict:
    h = {"X-API-Key": key}
    lic = {x["id"]: x for x in get_json(f"{OPENAQ}/licenses?limit=1000", h)["results"]}
    locs, page = [], 1
    while True:
        r = get_json(f"{OPENAQ}/locations?iso=VN&parameters_id=2&limit=1000&page={page}", h)["results"]
        locs += r
        if len(r) < 1000:
            break
        page += 1
    fresh = [x for x in locs if (x.get("datetimeLast") or {}).get("utc", "") >= iso(now - dt.timedelta(hours=6))
             and open_licence(x, lic)]
    latest = {}
    for x in fresh:  # one request per active station (OpenAQ allows 60 a minute)
        latest[x["id"]] = get_json(f"{OPENAQ}/locations/{x['id']}/latest", h)["results"]
        time.sleep(1.1)
    return dict(schema=1, generated=iso(now), source="OpenAQ (data from each station's provider)",
                url="https://explore.openaq.org/", rule=AQ_RULE, unit="µg/m³", stations=parse_aq(locs, lic, latest, now))


def main(out_dir: Path) -> int:
    now = dt.datetime.now(dt.UTC).replace(tzinfo=None, microsecond=0)
    out_dir.mkdir(parents=True, exist_ok=True)
    jobs = {"quakes": lambda: quakes(now), "storms": lambda: storms(now)}
    key = os.environ.get("OPENAQ_API_KEY", "").strip()
    if key:
        jobs["aq"] = lambda: aq(now, key)
    else:
        print("aq: OPENAQ_API_KEY not set, skipped")
    failed = 0
    for name, job in jobs.items():
        try:
            doc = job()
            (out_dir / f"{name}.json").write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False))
            n = len(doc.get("events", doc.get("storms", doc.get("stations", []))))
            print(f"{name}: {n} items")
        except Exception as err:  # noqa: BLE001 (one source down must not stop the others)
            failed = 1
            print(f"{name}: FAILED ({err}); its last uploaded file stays", file=sys.stderr)
    return failed


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1] if len(sys.argv) > 1 else "out")))
