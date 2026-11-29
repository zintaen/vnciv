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


if __name__ == "__main__":
    unittest.main()
