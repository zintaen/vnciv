"""Role-play G5d (the seamless world): node tests (stream rings and fades, the travel journal's data, region-cell
rooms) and the mode's wiring (one renderer, rooms by cell)."""
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
GAME = ROOT / "web/js/ext/game"


class WorldNode(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        for t in ["web/js/ext/game/world.test.mjs", "web/js/ext/game/world/streets.test.mjs", "web/js/ext/game/systems.test.mjs", "web/js/ext/game/flight.test.mjs"]:
            out = subprocess.run(["node", t], cwd=ROOT, capture_output=True, text=True, timeout=300)
            self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


class WorldWiring(unittest.TestCase):
    def setUp(self):
        self.mode = "\n".join(p.read_text(encoding="utf-8") for p in [GAME / "mode.js", *sorted((GAME / "mode").glob("*.js"))])  # (and its split-out parts)

    def test_stream(self):
        # (the walking pace: web/js/ext/game/features.test.mjs reads live.js WALK / RUN)
        self.assertIn("createStream(", self.mode)

    def test_one_renderer_and_rooms_by_cell(self):
        self.assertIn("renderer: this.renderer", self.mode)
        self.assertIn("net.cellOf(", self.mode)


if __name__ == "__main__":
    unittest.main()
