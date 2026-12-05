"""divlife: schools.json (pipeline/build/ext_divlife.py) shape and sanity; the life node tests (core/life.test.mjs run by test_core)."""
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


class Schools(unittest.TestCase):
    def test_schools(self):
        d = json.loads((ROOT / "web/data/schools.json").read_text())
        self.assertEqual(d["cols"], ["x", "y", "name", "state", "level"])
        self.assertIn("osm_poi", d["sources"])
        self.assertGreater(len(d["rows"]), 5000)
        for x, y, nm, st, lv in d["rows"]:
            self.assertTrue(0 <= st < len(d["states"]) and lv in (0, 1, 2, 3, 4))
        named = [r for r in d["rows"] if r[2]]
        self.assertGreater(sum(1 for r in named if r[4]) / len(named), 0.3, "most named schools get a level")


class LifePlaces(unittest.TestCase):
    def test_in_step(self):
        """life_places.json (pipeline/build/ext_sitelife.py) is exactly what the atlas's files give: the role-play's
        places take the atlas's identity from it (F1 parity, core/lifeparity.test.mjs)."""
        from pipeline.build.ext_sitelife import doc
        self.assertEqual(json.loads((ROOT / "web/data/life_places.json").read_text()), json.loads(json.dumps(doc())),
                         "stale: python -c 'from pipeline.build.ext_sitelife import build; build()'")


if __name__ == "__main__":
    unittest.main()
