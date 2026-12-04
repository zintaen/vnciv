"""Role-play G5d (the seamless world): node tests (stream rings and fades, the travel journal, region-cell rooms,
rides and cruises against the Worker's minimums, the expressway rule) and the mode's wiring (no cut-scene, one
renderer, the walking speeds, the law cited)."""
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
GAME = ROOT / "web/js/ext/game"


class WorldNode(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        for t in ["web/js/ext/game/world.test.mjs", "web/js/ext/game/world/streets.test.mjs", "web/js/ext/game/systems.test.mjs"]:
            out = subprocess.run(["node", t], cwd=ROOT, capture_output=True, text=True, timeout=300)
            self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


class WorldWiring(unittest.TestCase):
    def setUp(self):
        self.mode = "\n".join(p.read_text(encoding="utf-8") for p in [GAME / "mode.js", *sorted((GAME / "mode").glob("*.js"))])  # (and its split-out parts)

    def test_no_old_speeds_or_cutscene(self):
        # (the walking pace: web/js/ext/game/features.test.mjs reads live.js WALK / RUN)
        self.assertNotIn("R.ride(", self.mode)  # (the G1.5 vignettes are gone: ride.js createRide in the world)
        self.assertIn("createRide(", self.mode)
        self.assertIn("createStream(", self.mode)

    def test_one_renderer_and_rooms_by_cell(self):
        self.assertIn("renderer: this.renderer", self.mode)
        self.assertIn("net.cellOf(", self.mode)

    def test_law_cited(self):
        self.assertIn("36/2024/QH15", self.mode)
        self.assertIn("Article 25(3)", (GAME / "drive/cruise.js").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
