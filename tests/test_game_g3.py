"""Role-play G3 (quests, province teams, shared events, cards): node tests of the Worker rules and the quest logic,
quests.json invariants against the files it is built from, the migration's columns, translations, the mode's hooks."""
import json
import math
import pathlib
import re
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
GAME = ROOT / "web/js/ext/game"
rd = lambda p: json.loads((ROOT / "web/data" / p).read_text())


class G3Node(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        for f in ("worker/progress.test.mjs", "web/js/ext/game/quests.test.mjs"):
            out = subprocess.run(["node", f], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, f + out.stdout + out.stderr)


class G3Data(unittest.TestCase):
    def setUp(self):
        self.q = rd("game/quests.json")

    def test_scenes_and_sources(self):
        man = rd("game/manifest.json")
        self.assertEqual(set(self.q["scenes"]), {c["id"] for c in man["cities"]})
        reg = {s["id"] for s in rd("sources.json")}
        for s in self.q["sources"]:
            self.assertIn(s, reg)
        for src in ("osm_poi", "osm_fishing", "usda_ipad_cropcal", "wikipedia_vi_festivals", "hnd_amlich", "wikidata",
                    "wikipedia_vi_relics", "h3_osm_vietnam", "sapnhap_bando_official"):
            self.assertIn(src, self.q["source_info"])

    def test_harbours_within_rule(self):
        fish = {h["osm"]: h for h in rd("flows.json")["fishing"]}
        for sid, s in self.q["scenes"].items():
            if s["harbour"]:
                h = fish[s["harbour"]["osm"]]
                km = math.hypot(h["x"] - s["map"][0], h["y"] - s["map"][1]) * 0.2
                self.assertLessEqual(km, 15, sid)
                self.assertAlmostEqual(km, s["harbour"]["km"], delta=0.06)

    def test_copied_facts(self):
        self.assertEqual(self.q["tet"], rd("living.json")["tet"]["dates"])
        self.assertEqual(self.q["crop"], rd("living.json")["crop_calendar"])
        self.assertEqual(self.q["trung_thu"]["2026"], "2026-09-25")
        travel = {l["id"]: l for l in rd("game/travel.json")["legs"]}
        self.assertEqual(len(self.q["legs"]), len(travel))
        for lid, mode, a, b, km in self.q["legs"]:
            self.assertEqual((mode, a, b, km), (travel[lid]["mode"], travel[lid]["a"], travel[lid]["b"], travel[lid]["km"]))
        pp = rd("game/passport.json")
        centre = {p["abbr"]: p["centre"] for p in pp["provinces"]}
        for f in self.q["festivals"]:
            self.assertEqual(f["scene"], centre[f["state"]])
        stamps = {s["stamp"]: s for s in pp["stamps"]}
        for st, scene, x, y, src in self.q["stamps"]:
            self.assertEqual((scene, x, y), (stamps[st]["scene"], stamps[st]["x"], stamps[st]["y"]))

    def test_migration_no_pii(self):
        sql = (ROOT / "worker/migrations/0002_progress.sql").read_text().lower()
        cols = re.findall(r"^\s+(\w+) (?:text|integer)", sql, re.M)
        self.assertEqual(set(cols), {"player_id", "city", "at", "seq", "week", "key", "kind", "pts", "home"})

    def test_translations(self):
        vi = ""
        for f in (ROOT / "web/js/i18n").glob("vi-*.js"):
            vi += f.read_text()
        src = (GAME / "play.js").read_text()
        for k in re.findall(r'\bt\(\s*"((?:[^"\\]|\\.)*)"', src):
            self.assertIn(json.dumps(json.loads(f'"{k}"'), ensure_ascii=False) + ":", vi, k)

    def test_mode_hooks_and_lazy(self):
        mode = "\n".join(p.read_text() for p in [GAME / "mode.js", *sorted((GAME / "mode").glob("*.js")), *sorted((GAME / "features").glob("*.js"))])  # (mode.js, its split-out parts and its features)
        self.assertIn('import("../play.js")', mode)
        for hook in ("S.play?.entered(id, S.via)", "this.via = o.leg.id", "S.play?.events(m)", "S.play?.detach()"):
            self.assertIn(hook, mode)
        self.assertNotRegex((GAME / "index.js").read_text(), r'^import .*(play|quests|cards|events)\.js', "lazy")
        # the pure modules stay importable by the Worker: no DOM or i18n imports
        for f in ("quests.js", "events.js"):
            imports = re.findall(r'^import .* from "([^"]+)"', (GAME / f).read_text(), re.M)
            self.assertTrue(all(i in ("../daynight/sun.js", "./quests.js", "../../core/util.js", "../../core/clock.js") for i in imports), (f, imports))


if __name__ == "__main__":
    unittest.main()
