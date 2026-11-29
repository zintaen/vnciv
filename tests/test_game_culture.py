"""web/data/game/culture.json (pipeline/build/game_culture.py, G5e): every item sourced with a licence and a retrieval
date, places inside Viet Nam and inside their province, no duplicates, no sensitive attributes; and the node test of
web/js/ext/game/npc/culture-topics.js in both languages."""
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

from pipeline.hexgrid import HexGrid

ROOT = Path(__file__).resolve().parents[1]
F = ROOT / "web/data/game/culture.json"
CATS = ["ich", "dishes", "crafts", "festivals", "landscapes", "markets", "architecture"]
SENSITIVE = re.compile(r"ethnic|religio|politic|health|gender|sex|caste|race|orient|faith|disab|age$|birth", re.I)


@unittest.skipUnless(F.exists(), "culture.json not built")
class TestCulture(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads(F.read_text())
        w = json.loads((ROOT / "web/data/world.json").read_text())
        cls.grid, cls.owner = HexGrid(**w["grid"]), w["owner"]
        cls.abbr = [s["abbr"] for s in w["states"]]
        cls.cities = {c["id"]: c["states"][0] for c in json.loads((ROOT / "web/data/cities.json").read_text())}

    def items(self):
        for c in CATS:
            for x in self.d[c]:
                yield c, x

    def test_sourced(self):
        info = self.d["source_info"]
        for sid, s in info.items():
            for k in ("title", "publisher", "url", "license", "retrieved"):
                self.assertTrue(s.get(k), f"{sid}.{k}")
            self.assertRegex(s["retrieved"], r"^\d{4}-\d{2}-\d{2}$")
        for c, x in self.items():
            self.assertIn(x["src"], info, f"{c} {x['id']}")
            self.assertTrue(x["url"].startswith("https://"), x["id"])
            for e in x.get("examples", []):
                self.assertIn(e["src"], info)
        for p in self.d["phrases"]:
            self.assertIn(p["src"], info)
        for k in CATS + ["places", "regions", "phrases", "people", "activities"]:
            self.assertTrue(self.d["rules"].get(k), k)

    def test_unique(self):
        ids = [x["id"] for _, x in self.items()]
        self.assertEqual(len(ids), len(set(ids)))
        for c in CATS:
            seen = set()
            for x in self.d[c]:
                k = (x["vi"].lower(), tuple(x["states"]))
                self.assertNotIn(k, seen, f"{c}: {x['vi']}")
                seen.add(k)

    def test_places(self):
        for c, x in self.items():
            for st in x["states"]:
                self.assertIn(st, self.abbr, x["id"])
            for f in x.get("formers", []):
                self.assertIn(self.cities[f], x["states"], f"{x['id']} former {f}")
            for at in [x.get("at")] + [e.get("at") for e in x.get("examples", [])]:
                if not at:
                    continue
                self.assertTrue(8.0 <= at["lat"] <= 23.5 and 102.0 <= at["lon"] <= 117.5, x["id"])
                self.assertEqual(self.abbr[self.owner[at["cell"]]], at["state"], f"{x['id']}: cell not in its province")
                if at["former"]:
                    self.assertEqual(self.cities[at["former"]], at["state"], x["id"])
                cx, cy = self.grid.center(*self.grid.col_row(at["cell"]))
                self.assertLess(((cx - at["x"]) ** 2 + (cy - at["y"]) ** 2) ** 0.5, 25 * 2 * 5, x["id"])  # ≤ 5 hexes
            if x.get("at") and c != "festivals":
                self.assertIn(x["at"]["state"], x["states"], x["id"])

    def test_provinces_index(self):
        P = self.d["provinces"]
        self.assertEqual(sorted(P), sorted(self.abbr))
        ids = {c: {x["id"] for x in self.d[c]} for c in CATS}
        for ab, p in P.items():
            for c in CATS:
                self.assertTrue(set(p[c]) <= ids[c], f"{ab} {c}")
                self.assertEqual(set(p[c]), {x["id"] for x in self.d[c] if ab in x["states"]})
            for f in p["formers"]:
                self.assertEqual(self.cities[f[0]], ab)
                self.assertIn(f[3], ("bac", "trung", "nam", None))
        for c in ("dishes", "crafts", "landscapes"):
            self.assertGreaterEqual(sum(bool(p[c]) for p in P.values()), 25, c)

    def test_no_sensitive_fields(self):
        def walk(o, path):
            if isinstance(o, dict):
                for k, v in o.items():
                    self.assertFalse(SENSITIVE.search(k), f"field {path}.{k}")
                    walk(v, path + "." + k)
            elif isinstance(o, list):
                for v in o:
                    walk(v, path)
        walk({c: self.d[c] for c in CATS + ["phrases", "provinces"]}, "")

    def test_phrases_polite(self):
        words = {w for p in self.d["phrases"] for w in p["bac"]}
        self.assertFalse(words & {"tao", "mày", "nó", "chúng tao", "chúng mày", "chúng nó"})
        for p in self.d["phrases"]:
            for f in p["trung"] + p["nam"]:
                self.assertTrue(f["area"] is None or f["area"] in self.d["phrase_areas"])

    def test_ich_and_architecture(self):
        ich = self.d["ich"]
        self.assertGreaterEqual(len(ich), 17)
        for e in ich:
            self.assertTrue(e["url"].startswith("https://ich.unesco.org/en/"))
            self.assertIn(e["list"], ("representative", "urgent"))
            self.assertTrue(2008 <= e["year"] <= 2100)
        for a in self.d["architecture"]:
            self.assertTrue(a["own_words"] and a["quote"] and a["dvi"] and a["den"])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_topics_node(self):
        for lang in ("vi", "en"):
            r = subprocess.run(["node", "web/js/ext/game/npc/culture-topics.test.mjs", lang], cwd=ROOT,
                               capture_output=True, text=True, timeout=120)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
