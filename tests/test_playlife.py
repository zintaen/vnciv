"""Role-play "playlife" data (life.json against its sources) and the Worker's node test. The 3D client (interiors,
seasonal activities) was cut to match the reference (owner 2026-12-08; tag archive/game3d-extras-2026-12)."""
import json
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
GAME = ROOT / "web/js/ext/game"
rd = lambda p: json.loads((ROOT / "web/data" / p).read_text())


class PlaylifeNode(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        for f in ("worker/g4b.test.mjs",):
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


if __name__ == "__main__":
    unittest.main()
