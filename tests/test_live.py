"""live: the NOAA GFS weather pipeline (pipeline/live/gfs.py), the "Việt Nam lúc này" files (pipeline/live/now.py),
the scheduled workflow and the browser layer web/js/ext/now. No network: fixtures are a real GFS file made by gfs.py
(tests/fixtures/weather_now.json) and a JMA forecast.json from the Wayback Machine (Surigae, April 2021)."""
import datetime as dt
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

from pipeline.live import gfs, now

ROOT = Path(__file__).resolve().parent.parent
FIX = ROOT / "tests/fixtures"


class Gfs(unittest.TestCase):
    def test_fixture_schema(self):
        doc = gfs.validate(json.loads((FIX / "weather_now.json").read_text()))
        self.assertEqual(doc["source"], "NOAA GFS (public domain)")
        self.assertEqual(doc["grid"], gfs.GRID)
        self.assertEqual(len(doc["t"]), 34 * 34)
        run, valid = (dt.datetime.strptime(doc[k], "%Y-%m-%dT%H:%M:%SZ") for k in ("run", "valid"))
        self.assertEqual(valid - run, dt.timedelta(hours=doc["fhour"]))
        self.assertIn("not observations", doc["note"])

    def test_series_validates(self):  # series.json: hourly entries the client picks from when now.json is old
        doc = json.loads((FIX / "weather_now.json").read_text())
        e = {k: doc[k] for k in ("t", "rain", "cloud", "u", "v", "rh")}
        ok = {"schema": 1, "source": gfs.SOURCE, "generated": doc["generated"], "series": [{"valid": "2026-11-28T14:00:00Z", **e}]}
        gfs.validate_series(ok)
        gfs.validate({**doc, "series": "series.json"})
        for bad in ({"valid": "x", **e}, {"valid": "2026-11-28T14:00:00Z", **e, "t": [99] * len(e["t"])}):
            with self.assertRaises(ValueError):
                gfs.validate_series({**ok, "series": [bad]})

    def test_validate_rejects(self):
        doc = json.loads((FIX / "weather_now.json").read_text())
        for bad in ({"t": doc["t"][:-1]}, {"cloud": [101] * len(doc["cloud"])}, {"source": "Open-Meteo"}, {"valid": "today"},
                    {"rain": [-1] * len(doc["rain"])}):
            with self.assertRaises(ValueError, msg=bad):
                gfs.validate({**doc, **bad})

    def test_sampler(self):
        # a 0.25° field scanned north → south (as GFS is), value = lat * 1000 + lon
        lats = [[24 - 0.25 * i] * 67 for i in range(67)]
        lons = [[101.5 + 0.25 * j for j in range(67)] for _ in range(67)]
        vals = [[la * 1000 + lo for la, lo in zip(ra, ro)] for ra, ro in zip(lats, lons)]
        out = gfs.sample(vals, lats, lons)
        g = gfs.GRID
        self.assertEqual(len(out), g["nlat"] * g["nlon"])
        self.assertAlmostEqual(out[0], 7.5 * 1000 + 101.5)  # south-west first
        self.assertAlmostEqual(out[g["nlon"] - 1], 7.5 * 1000 + 118.0)  # then east along the row
        self.assertAlmostEqual(out[-1], 24.0 * 1000 + 118.0)  # north-east last
        self.assertAlmostEqual(out[5 * g["nlon"] + 3], 10.0 * 1000 + 103.0)
        with self.assertRaises(ValueError):  # a point missing from the field
            gfs.sample([r[:10] for r in vals], [r[:10] for r in lats], [r[:10] for r in lons])

    def test_pick_cycle(self):
        c = gfs.pick_cycle(dt.datetime(2026, 11, 28, 16, 10))
        self.assertEqual(c[0], (dt.datetime(2026, 11, 28, 12), 4))
        self.assertEqual(c[1], (dt.datetime(2026, 11, 28, 6), 10))
        self.assertEqual(gfs.pick_cycle(dt.datetime(2026, 11, 28, 0, 20))[0], (dt.datetime(2026, 11, 28, 0), 1))  # hour ≥ 1
        url = gfs.filter_url(*c[0])
        self.assertTrue(url.startswith("https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl?"))
        self.assertIn("file=gfs.t12z.pgrb2.0p25.f004", url)
        self.assertIn("toplat=24", url)


class Now(unittest.TestCase):
    T = dt.datetime(2026, 11, 28, 16, 0)

    def test_quakes(self):
        gj = {"features": [
            {"id": "a", "properties": {"mag": 5.06, "place": "X", "time": 1795828662722, "type": "earthquake", "url": "u"},
             "geometry": {"coordinates": [101.7463, 22.2546, 10]}},
            {"id": "b", "properties": {"mag": 3.0, "place": "Y", "time": 1, "type": "quarry blast"}, "geometry": {"coordinates": [1, 2, 0]}}]}
        q = now.parse_quakes(gj)
        self.assertEqual([x["id"] for x in q], ["a"])
        self.assertEqual((q[0]["mag"], q[0]["lat"], q[0]["lon"]), (5.1, 22.255, 101.746))
        self.assertTrue(q[0]["time"].endswith("Z"))

    def test_storm(self):
        st = now.parse_storm(json.loads((FIX / "jma_forecast_tc2102.json").read_text()))
        self.assertEqual((st["name"], st["number"], st["lat"], st["lon"]), ("Surigae", "2102", 8.6, 136.5))
        self.assertEqual([p["h"] for p in st["forecast"]], [24, 48, 72, 96, 120])

    def test_aq_licences(self):
        lic = {1: {"commercialUseAllowed": True, "redistributionAllowed": True}, 2: {"commercialUseAllowed": False, "redistributionAllowed": True}}
        loc = lambda i, ls: {"id": i, "name": f"s{i}", "coordinates": {"latitude": 21.0, "longitude": 105.8}, "provider": {"name": "P"},
                             "licenses": [{"id": x, "name": f"L{x}", "attribution": {"name": "A"}} for x in ls],
                             "sensors": [{"id": 10 * i, "parameter": {"name": "pm25"}}, {"id": 10 * i + 1, "parameter": {"name": "pm10"}}]}
        locs = [loc(1, [1]), loc(2, [2]), loc(3, []), loc(4, [1, 2]), loc(5, [1])]
        r = lambda s, v, h: {"sensorsId": s, "value": v, "datetime": {"utc": (self.T - dt.timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M:%SZ")}}
        latest = {1: [r(11, 99, 1), r(10, 42.04, 1)], 2: [r(20, 5, 1)], 3: [r(30, 5, 1)], 4: [r(40, 5, 1)], 5: [r(50, 5, 7)]}
        out = now.parse_aq(locs, lic, latest, self.T)
        self.assertEqual([(s["id"], s["pm25"]) for s in out], [(1, 42.0)])  # NC, no licence, mixed and stale are dropped
        self.assertEqual(out[0]["license"], "L1")


class Workflow(unittest.TestCase):
    def test_pinned_and_least_privilege(self):
        y = (ROOT / ".github/workflows/weather.yml").read_text()
        uses = re.findall(r"uses:\s*(\S+)", y)
        self.assertTrue(uses)
        for u in uses:
            self.assertRegex(u, r"^[\w.-]+/[\w.-]+@[0-9a-f]{40}$", u)
        self.assertRegex(y, r"(?m)^permissions:\n  contents: read\n\n")
        self.assertIn("cron:", y)
        self.assertIn("workflow_dispatch", y)
        self.assertIn("secrets.VNCIV_WEATHER_TOKEN", y)
        self.assertNotIn("SERVICE_ROLE", y)  # the shared project's service key never goes to GitHub
        self.assertNotIn("SERVICE_ROLE", (ROOT / "pipeline/live/upload.py").read_text())
        self.assertIn("persist-credentials: false", y)
        # B8: fires (+ monthly aq_months) in the same run; a failing source never stops the upload of the others
        step = y[y.index("tools/live_nature.py \"$OUT\"") - 600:y.index("tools/live_nature.py \"$OUT\"")]
        self.assertIn("continue-on-error: true", step)
        self.assertIn('date -u +%d%H)" != "0100"', step)
        self.assertIn("steps.nature.outcome == 'failure'", y)
        self.assertIn("MAX_BYTES", (ROOT / "pipeline/live/upload.py").read_text())
        self.assertIn("--locked", y)
        self.assertNotRegex(y, r"echo[^\n]*\$\{\{\s*secrets")  # secrets never echoed
        self.assertTrue((ROOT / "pipeline/live/gfs.py.lock").exists())
        self.assertIn('"pygrib==2.1.8"', (ROOT / "pipeline/live/gfs.py").read_text())


class UploadCap(unittest.TestCase):
    def test_too_big_is_not_sent(self):  # no request is made for a file over the cap (the run then ends red)
        import os
        import tempfile
        from unittest import mock
        from pipeline.live import upload
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(os.environ, {"VNCIV_WEATHER_TOKEN": "x"}), \
                mock.patch("urllib.request.urlopen") as op:
            (Path(d) / "fires.json").write_bytes(b"0" * (upload.MAX_BYTES + 1))
            self.assertEqual(upload.main(Path(d)), 1)
            op.assert_not_called()


@unittest.skipUnless(shutil.which("node"), "node not installed")
class QuakePlace(unittest.TestCase):
    def test_vietnamese(self):  # web/js/ext/now/place.test.mjs: "73 km NNW of X" -> "73 km phía bắc tây bắc X"
        out = subprocess.run(["node", str(ROOT / "web/js/ext/now/place.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


@unittest.skipUnless(shutil.which("node"), "node not installed")
class Pwa(unittest.TestCase):
    def test_service_worker(self):  # tests/sw.mjs: install, cache rules, live files offline, the update flow
        out = subprocess.run(["node", str(ROOT / "tests/sw.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)
        self.assertIn("sw ok", out.stdout)

    def test_no_install_prompt(self):  # no install nagging: the browser's own install UI only
        src = "".join(p.read_text() for p in (ROOT / "web/js").rglob("*.js") if "vendor" not in p.parts)
        self.assertNotIn("beforeinstallprompt", src)
        self.assertIn("worker-src 'self'", (ROOT / "web/index.html").read_text())


@unittest.skipUnless(shutil.which("node"), "node not installed")
class UploadFunction(unittest.TestCase):
    def test_token_names_and_limits(self):  # tests/weather_upload.mjs runs the Edge Function under Node
        out = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", str(ROOT / "tests/weather_upload.mjs")],
                             cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)
        self.assertIn("weather upload ok", out.stdout)


class NowExt(unittest.TestCase):
    EXT = ROOT / "web/js/ext/now/index.js"

    def test_strings_hosts_defaults(self):
        src = self.EXT.read_text()
        vi = (ROOT / "web/js/i18n/vi-now.js").read_text()
        keys = set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)":', vi, re.M))
        used = set(re.findall(r'\bt\("((?:[^"\\]|\\.)*)"', src)) | set(re.findall(r'#[0-9a-f]{6}", "([^"]+)"\]', src))
        self.assertEqual(sorted(used - keys), [])
        hosts = set(re.findall(r"https?://([a-z0-9.-]+)", re.sub(r"(?m)^\s*//.*$", "", src)))
        self.assertLessEqual(hosts, {"lvnzcwjxreamelewdwql.supabase.co"})  # (the bucket URL lives in core/clock.js FEED_BASE)
        self.assertIn("loadFeed", src)
        self.assertIn('default: false', src)
        self.assertNotIn("X-API-Key", src)  # the OpenAQ key stays in the workflow
        self.assertIn('"./now/index.js"', (ROOT / "web/js/ext/list.js").read_text())
        self.assertIn('"vi-now": nowDict', "".join((ROOT / "web/js/i18n" / f).read_text() for f in ("vi-core.js", "vi-more.js")))

    def test_csp(self):
        html = (ROOT / "web/index.html").read_text()
        csp = re.search(r'Content-Security-Policy" content="([^"]+)"', html).group(1)
        connect = re.search(r"connect-src ([^;]+)", csp).group(1).split()
        self.assertIn("https://lvnzcwjxreamelewdwql.supabase.co", connect)
        self.assertNotIn("https://api.open-meteo.com", connect)


if __name__ == "__main__":
    unittest.main()
