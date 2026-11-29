"""Flows stream (web/js/ext/flows, pipeline/build/ext_flows.py): the helpers in node, and flows.json's invariants."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"


class FlowsTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_model(self):
        out = subprocess.run(["node", str(WEB / "js/ext/flows/model.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_on_the_drawn_map(self):
        """Every craft flows, traffic and street animate stays on the drawn roads, rail, rivers and sea."""
        out = subprocess.run(["node", str(WEB / "js/ext/flows/onroad.test.mjs")], cwd=ROOT, capture_output=True, text=True, timeout=60)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_flows_json(self):
        p = WEB / "data/flows.json"
        if not p.exists():
            self.skipTest("flows.json not built")
        d = json.loads(p.read_text())
        world = json.loads((WEB / "data/world.json").read_text())
        W, H = world["width"], world["height"]
        inside = lambda x, y: 0 <= x <= W and 0 <= y <= H
        for k in ("fishing", "coastal", "barges", "metro", "ports", "roads"):
            self.assertIn(k, d["rules"])
        self.assertTrue(d["fishing"])
        for f in d["fishing"]:
            self.assertTrue(inside(f["x"], f["y"]))
            self.assertTrue(f["osm"].split("/")[0] in ("node", "way", "relation"))
            for path in f["paths"]:
                self.assertEqual(path[0], [f["x"], f["y"]])  # every path starts at its harbour
                self.assertTrue(all(inside(*q) for q in path))
        self.assertGreater(len(d["coastal"]["pts"]), 10)
        for b in d["barges"]:
            self.assertEqual(len(b["pts"]) % 2, 0)
            self.assertTrue(b["name"])
        for m in d["metro"]:
            self.assertTrue(m["paths"] and all(len(p) >= 4 and len(p) % 2 == 0 for p in m["paths"]))
        infra = json.loads((WEB / "data/infrastructure.json").read_text())
        self.assertEqual([p["id"] for p in d["ports"]], [p["id"] for p in infra["ports"]])
        for p in d["ports"]:
            self.assertAlmostEqual(p["dir"][0] ** 2 + p["dir"][1] ** 2, 1, delta=0.01)

    def test_source_registered(self):
        from pipeline import sources
        self.assertIn("osm_fishing", sources.BY_ID)
        for k in d_sources():
            self.assertIn(k, sources.BY_ID)


def d_sources():
    p = WEB / "data/flows.json"
    return json.loads(p.read_text())["sources"] if p.exists() else []


if __name__ == "__main__":
    unittest.main()
