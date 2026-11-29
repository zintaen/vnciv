"""Journeys (phase J, web/js/ext/story/reel.js + journeys.js): the node self-test builds every journey from the real
chapters, tour stops and borders frames (60–90 s each, facts with sources), and the old entry points stay wired."""
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
STORY = ROOT / "web/js/ext/story"


class JourneysTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_journeys_build_from_data(self):
        out = subprocess.run(["node", str(STORY / "reel.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr or out.stdout)

    def test_old_links_and_handles(self):
        src = (STORY / "journeys.js").read_text(encoding="utf-8")
        for key in ('register("journey"', 'register("story"', 'register("tour"', 'register("borders"', 'id: "btn-journeys"'):
            self.assertIn(key, src)
        # the game is opened through its public API (no teleport: it suggests the trip), never by editing its state
        self.assertIn("app.game?.open(", src)
        self.assertNotIn("game/mode.js", src)
        self.assertIn("app.tour = {", (ROOT / "web/js/ext/tour/index.js").read_text(encoding="utf-8"))
        self.assertIn("apply: (k, o) => show(k, o)", (ROOT / "web/js/ext/borders/index.js").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
