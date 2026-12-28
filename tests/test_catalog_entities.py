"""The entity catalog (web/data/catalog/*.json, pipeline/build/catalog_entities.py) against its schema and its sources."""
import json
import unittest
from pathlib import Path

from pipeline import edits as E
from pipeline.build.catalog_entities import validate, classify, symbol_px_by_zoom, OUT, SCHEMA

WEB = Path(__file__).resolve().parents[1] / "web"


class Catalog(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.schema = json.loads(SCHEMA.read_text())
        cls.index = json.loads((OUT / "index.json").read_text())
        cls.docs = {d: json.loads((OUT / e["file"]).read_text()) for d, e in cls.index["domains"].items()}
        cls.kit = json.loads((WEB / "assets/game/kit.json").read_text())

    def test_schema(self):
        for d, doc in self.docs.items():
            self.assertEqual(validate(doc, self.schema), [], d)
            self.assertEqual(doc["domain"], d)
            self.assertEqual(len(doc["archetypes"]), self.index["domains"][d]["count"])

    def test_ids(self):
        ids = [a["id"] for doc in self.docs.values() for a in doc["archetypes"]]
        self.assertEqual(len(ids), len(set(ids)))
        for doc in self.docs.values():
            for a in doc["archetypes"]:
                self.assertTrue(a["id"].startswith(f"{a['domain']}.{a['class']}.{a['kind']}"), a["id"])

    def test_everyday_models_are_made_of_the_good_ones(self):
        """tools/compose/specs.json: each kit vehicle and person is composed from installed models, and its pack says so."""
        specs = json.loads((WEB.parent / "tools/compose/specs.json").read_text())["assets"]
        vehicles = json.loads((WEB / "assets/game/vehicles/manifest.json").read_text())["vehicles"]
        chars = json.loads((WEB / "assets/game/chars/chars.json").read_text())["characters"]
        for name, spec in specs.items():
            for p in spec["parts"]:
                self.assertIn(p.get("veh") or p.get("char"), vehicles if p.get("veh") else chars, name)
            self.assertEqual(self.kit["assets"][name].get("ref"), [p.get("veh") or p.get("char") for p in spec["parts"]], name)

    def test_vehicle_parts_are_fitted_to_the_shipped_bodies(self):
        """tools/blender/vehicles/fit.py ran after the last model change (validate.py measures the fit on the models)."""
        edits = E.check_all(E.load(WEB / "assets/game/vehicles/edits.json"), "kinds", "vehicles")
        fitted = json.loads((WEB / "assets/game/vehicles/manifest.json").read_text())["vehicles"]
        self.assertLessEqual(set(edits["vehicles"]), set(fitted))
        self.assertLessEqual(set(edits["kinds"]), {v["chassis"] for v in fitted.values()})
        for k, v in fitted.items():
            for part, vals in edits["vehicles"].get(k, {}).items():  # (its own value over its kind's)
                self.assertEqual({f: v["edit"][part].get(f) for f in vals}, vals, f"{k}: run tools/blender/vehicles/fit.py")
            self.assertEqual(v.get("fit"), v["bytes"], f"{k}: run tools/blender/vehicles/fit.py")
            for n, p in v["plates"].items():
                self.assertIn(tuple(p["size"]), {(0.52, 0.11), (0.33, 0.165), (0.19, 0.14)}, f"{k} {n}")
                self.assertEqual(len(p["rot"]), 3, f"{k} {n}")

    def test_models_exist(self):
        chars = json.loads((WEB / "assets/game/chars/chars.json").read_text())["characters"]
        for doc in self.docs.values():
            for a in doc["archetypes"]:
                m, c = a["visual"]["model"] or a["visual"].get("lod_far"), a["visual"]["chars"]
                self.assertTrue(m or c, a["id"])
                self.assertFalse(a["visual"]["model"] and c, f"{a['id']}: one source (a rigged figure's kit model is its lod_far)")
                if a["visual"].get("lod_far"):
                    self.assertTrue(c and not a["visual"]["model"], a["id"])
                    self.assertAlmostEqual(a["visual"]["scale"]["true_m"][1], round(1.66 * chars[c].get("scale", 1), 2), 2, a["id"])  # (one height)
                    far = self.kit["assets"][a["visual"]["lod_far"]]  # the far LOD drawn at it: made of the figure itself, or scaled to it
                    want = 1 / far.get("ref_scale", 1) if far.get("ref") else a["visual"]["scale"]["true_m"][1] / far["size"][1]
                    self.assertAlmostEqual(a["visual"]["scale"]["lod_k"], want, delta=0.01, msg=a["id"])
                if m:
                    self.assertIn(m, self.kit["assets"], a["id"])
                    self.assertEqual(self.index["models"][m], a["id"])
                if c:
                    self.assertIn(c, chars, a["id"])

    def test_every_life_model_listed(self):  # a model with life metadata is an archetype (nothing silently dropped)
        for n, a in self.kit["assets"].items():
            if a.get("life"):
                self.assertIn(n, self.index["models"], n)

    def test_size_law_from_formula(self):  # scale.symbol_px_by_zoom is the formula's output (2D curve + A1 descent)
        self.assertEqual(self.index["scale"]["symbol_px_by_zoom"], symbol_px_by_zoom())
        r, p = self.index["scale"]["symbol_px_by_zoom"][-1]
        self.assertLess(abs(p / (r / 5000) - 1), 0.05)  # (the A1 end is at true scale)

    def test_taxonomy(self):
        self.assertEqual(classify("veh_underbone"), ("vehicle", "motorbike", "underbone"))
        self.assertEqual(classify("boat_thung"), ("vessel", "fishing", "thung"))
        self.assertEqual(classify("walker_hmong_f"), ("person", "ethnic", "hmong_f"))
        self.assertIsNone(classify("no_shop"))
        self.assertEqual(validate({"version": 1, "domain": "x", "archetypes": []}, self.schema), ["$.domain: 'x' not in enum"])


if __name__ == "__main__":
    unittest.main()
