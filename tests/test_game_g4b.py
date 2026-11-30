"""Role-play G4b (co-op parties, room sharding, the generation journey, the "Hỏi thêm" flag): node tests of the Worker
rules and the client logic, journey.json against the files it is copied from, the flag shipped off, the mode's hooks,
translations."""
import json
import pathlib
import re
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
GAME = ROOT / "web/js/ext/game"
rd = lambda p: json.loads((ROOT / "web/data" / p).read_text())


class G4bNode(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        for f in ("worker/g4b.test.mjs", "web/js/ext/game/journey.test.mjs"):
            out = subprocess.run(["node", f], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, f + out.stdout + out.stderr)


class G4bJourney(unittest.TestCase):
    def setUp(self):
        self.j = rd("game/journey.json")

    def test_sources_registered(self):
        reg = {s["id"] for s in rd("sources.json")}
        for s in self.j["sources"]:
            self.assertIn(s, reg)

    def test_events_copied_from_history(self):
        hist = {e["id"]: e for e in rd("history.json")["events"]}
        for st in self.j["stops"]:
            self.assertTrue(st["decade"] in self.j["decades"])
            for e in st["events"]:
                h = hist[e["id"]]
                self.assertEqual((e["title"], e["cite"], e["year"]), (h["title"], h["cite"], h["year"]))
                self.assertTrue(st["decade"] <= e["year"] < st["decade"] + 10)
        for p in self.j["provinces"].values():
            for e in p["events"]:
                self.assertEqual(e["cite"], hist[e["id"]]["cite"])

    def test_stats_copied_from_the_series(self):
        from pipeline.build.indicators import population_series, read_series
        s = read_series()
        tl = {"population": population_series(s), "income_per_capita_monthly": s["income_per_capita_monthly"]}
        counties = rd("counties.json")
        geoid = {r[1]: r[0] for r in counties["rows"]}
        for st in self.j["stops"]:
            for key, sid in (("population", "population"), ("income", "income_per_capita_monthly")):
                v = st["stats"].get(key)
                if v:
                    self.assertEqual(tl[sid]["levels"]["63"][geoid[v["area"]]][str(v["year"])], v["value"])
        states = {s["abbr"]: s for s in rd("states.json")}
        self.assertEqual(set(self.j["provinces"]), set(states))
        for a, p in self.j["provinces"].items():
            self.assertEqual(p["population"]["value"], states[a]["population"])

    def test_roads_copied(self):
        routes = rd("living_roads.json")["routes"]
        for st in self.j["stops"]:
            for r in st["roads"]:
                self.assertEqual(routes[r["name"]]["year"], r["year"])
                self.assertTrue(st["decade"] <= r["year"] < st["decade"] + 10)

    def test_size(self):
        self.assertLess((ROOT / "web/data/game/journey.json").stat().st_size, 300_000)


class G4bWiring(unittest.TestCase):
    def test_flag_off_and_bindings(self):
        cfg = (ROOT / "wrangler.jsonc").read_text()
        self.assertIn('"ASK_ENABLED": ""', cfg)
        self.assertIn('"class_name": "Party"', cfg)
        self.assertIn('"g4b-party"', cfg)
        self.assertNotRegex(cfg, r"ASK_PROVIDER\"\s*:")
        self.assertIn("PROVIDERS = {}", (ROOT / "worker/ask.js").read_text())

    def test_mode_hooks(self):
        mode = "\n".join(p.read_text() for p in [GAME / "mode.js", *sorted((GAME / "mode").glob("*.js"))])  # (mode.js and its split-out parts)
        for hook in ('import("./party.js")', 'import("./journey.js")', 'import("./ask.js")', "this.party?.trip(o)",
                     "this.party?.welcome(m)", "this.party?.query(id)", "this.journey?.entered(id)", "this.party?.detach()"):
            self.assertIn(hook, mode)

    def test_translations(self):
        vi = (ROOT / "web/js/i18n/vi-game4.js").read_text()
        self.assertIn('"vi-game4": game4Dict', (ROOT / "web/js/i18n/vi-more.js").read_text())
        have = set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)":', vi, re.M))
        for f in ("party.js", "journey.js", "ask.js"):
            for k in re.findall(r'\bt\(\s*"((?:[^"\\]|\\.)*)"', (GAME / f).read_text()):
                if k in ("Close", "Code", "Population", "Income", "History", "Loading…", "No connection to the server. Try again."):
                    continue  # translated in earlier dictionaries
                self.assertIn(k, have, f"{f}: {k}")


if __name__ == "__main__":
    unittest.main()
