"""Role-play "playlife" (C10 interiors, C11 seasonal activities, C13 group guide, P4 locals remember you): the node
tests of the rules, life.json against its sources, the mode's hooks (prompts only: no new button or menu), translations."""
import json
import pathlib
import re
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
GAME = ROOT / "web/js/ext/game"
rd = lambda p: json.loads((ROOT / "web/data" / p).read_text())


class PlaylifeNode(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        for f in ("web/js/ext/game/life/life.test.mjs", "worker/g4b.test.mjs"):
            out = subprocess.run(["node", f], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, f + out.stdout + out.stderr)


class PlaylifeData(unittest.TestCase):
    def setUp(self):
        self.life = rd("game/life.json")

    def test_sources_registered(self):
        from pipeline import sources
        for s in self.life["sources"]:
            self.assertIn(s, sources.BY_ID, s)

    def test_every_type_and_activity_is_quoted_and_linked(self):
        for k, v in {**self.life["interiors"], **self.life["activities"]}.items():
            if k == "rice":  # (the crop calendar of living.json, read through core/clock.js)
                self.assertEqual(v["src"], "usda_ipad_cropcal")
                continue
            self.assertTrue(v["quote"] and v["url"].startswith("https://vi.wikipedia.org/wiki/"), k)
        self.assertEqual(set(self.life["interiors"]), {"pagoda", "dinh", "market", "garden", "stilt"})
        self.assertEqual(set(self.life["activities"]), {"trungthu", "banhchung", "rice", "thung", "pottery"})

    def test_places_in_vietnam(self):
        for a in ("thung", "pottery"):
            for p in self.life["activities"][a]["places"]:
                x, y = p["map"]
                self.assertTrue(3000 < x < 7000 and 500 < y < 9000, p)
        self.assertLess(len(json.dumps(self.life)), 20000)

    @unittest.skipUnless((ROOT / "data/raw/playlife_wikipedia_vi").exists(), "raw sources not downloaded")
    def test_quotes_still_in_the_articles(self):
        raw = ROOT / "data/raw/playlife_wikipedia_vi"
        text = " ".join(p.read_text() for p in raw.glob("*.wiki")).replace("[[", "").replace("]]", "")
        for k in ("trungthu", "banhchung", "thung", "pottery"):
            self.assertIn(self.life["activities"][k]["quote"], text, k)


class PlaylifeHooks(unittest.TestCase):
    def test_no_new_opener(self):
        # contextual only: the life module adds no data-opens control and no button to the top bar
        for f in (GAME / "life").glob("*.js"):
            src = f.read_text()
            self.assertNotIn("data-opens", src, f.name)
            self.assertNotIn("gm-actions", src, f.name)

    def test_mode_hooks(self):
        m = "\n".join(p.read_text() for p in [GAME / "mode.js", *sorted((GAME / "features").glob("*.js"))])  # (mode.js and its features)
        for hook in ('import("../life/index.js")', "S.life.near(best", "if (it.use) return it.use()", "if (this.inside) return this.inside.update(dt)",
                     "if (this.inside) return this.inside.draw()", "S.party?.pick?.(it)", "S.life?.dispose()"):
            self.assertIn(hook, m)

    def test_sacred_rooms_walk_only(self):
        src = (GAME / "life/interior.js").read_text()
        self.assertIn("!info.sacred &&", src)
        self.assertIn("setGain?.(QUIET)", src)  # a gain while inside, never the saved volume
        self.assertNotIn("setVolume", src)
        self.assertTrue(self_sacred := [k for k, v in rd("game/life.json")["interiors"].items() if v["sacred"]])
        self.assertEqual(set(self_sacred), {"pagoda", "dinh"})

    def test_translations(self):
        vi = (ROOT / "web/js/i18n/vi-playlife.js").read_text()
        keys = set(re.findall(r'^\s*"((?:[^"\\]|\\.)+)":', vi, re.M))
        used = set()
        for f in [*(GAME / "life").glob("*.js"), GAME / "party.js"]:
            src = f.read_text()
            used |= set(re.findall(r'\bt\("((?:[^"\\]|\\.)+)"', src))
            if f.name == "logic.js":  # the steps, translated where shown
                used |= set(re.findall(r'"([A-Z][^"]+)"', src.split("export const STEPS")[1].split("};")[0]))
            for tbl in ("const TYPE", "const ACT"):  # (index.js ACT, interior.js TYPE: translated where shown)
                if tbl in src:
                    used |= set(re.findall(r':\s*"([^"]+)"', src.split(tbl)[1].split("};")[0]))
        known = keys | set(re.findall(r'^\s*"((?:[^"\\]|\\.)+)":', "".join(p.read_text() for p in (ROOT / "web/js/i18n").glob("vi-*.js")), re.M))
        self.assertFalse(used - known, used - known)


if __name__ == "__main__":
    unittest.main()
