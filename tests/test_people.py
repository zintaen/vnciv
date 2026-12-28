"""People stream (phase I-2 lively3): the tiny people's clock and festival dates (web/js/ext/people), node self-test."""
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(shutil.which("node"), "node not installed")
class PeopleTest(unittest.TestCase):
    def test_plan(self):  # market / field / rush hours, eras, every festival on its lunar day
        out = subprocess.run(["node", "web/js/ext/people/people.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    @unittest.skipUnless((ROOT / "web/assets/game/people/body.0.gz").exists(), "the body data is on the CDN, not in git")
    def test_bodies(self):  # one stout figure through every gait: feet, arms, thighs, knees, clothes (all twelve: run the script without a name)
        out = subprocess.run(["node", "web/js/ext/game/people/people.test.mjs", "nữ thấp mập"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    @unittest.skipUnless((ROOT / "web/assets/game/people/body.0.gz").exists(), "the body data is on the CDN, not in git")
    def test_raised_arms(self):  # arms go up without wringing the skin (all fourteen: run the script without a name)
        out = subprocess.run(["node", "web/js/ext/game/people/raise.test.mjs", "nữ thấp mập"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
