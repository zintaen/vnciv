"""The simulated traffic keeps the law while one simulation runs on for 30 minutes (tools/law_count.mjs: goal 0 for each rule),
and neither its time per step nor its memory grows. Two small squares here; all the others by hand after a change to the traffic."""
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


@unittest.skipUnless(shutil.which("node"), "no node")
class LawCount(unittest.TestCase):
    def test_thirty_minutes(self):
        r = subprocess.run(["node", "--expose-gc", "tools/law_count.mjs", "lao-cai", "da-lat"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, (r.stdout + r.stderr)[-3000:])


if __name__ == "__main__":
    unittest.main()
