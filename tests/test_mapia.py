"""Map information architecture (owner, 2026-11-30): "Show on the map" as 40 items by entity domain and purpose
(web/js/app/mapitems.js), presets derived from tiers, data overlays as Data themes, catalog domains → items.
The browser side (default = Lively, Everything = every layer, every switch has a tier) is in tools/regress.py."""
import pathlib
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


class MapItems(unittest.TestCase):
    def node(self, rel):
        out = subprocess.run(["node", str(ROOT / rel)], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_items_and_catalog(self):
        self.node("web/js/app/mapitems.test.mjs")

    def test_toggles_and_presets(self):
        self.node("web/js/app/api.test.mjs")

    def test_no_hand_written_preset_lists(self):
        api = (ROOT / "web/js/app/api.js").read_text(encoding="utf-8")
        self.assertNotIn("const LIVELY", api)
        self.assertNotIn("NOW_IDS", api)


if __name__ == "__main__":
    unittest.main()
