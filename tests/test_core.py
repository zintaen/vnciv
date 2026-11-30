"""World core (phase S): node tests of web/js/core/**/*.test.mjs (util, roads, clock, sim, places)."""
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


class CoreNodeTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        for t in sorted((ROOT / "web/js/core").rglob("*.test.mjs")):
            with self.subTest(t.name):
                out = subprocess.run(["node", str(t)], cwd=ROOT, capture_output=True, text=True, timeout=300)
                self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


    def test_pure(self):
        """The core modules run in node and in both views: no DOM, no three.js, no unseeded randomness."""
        for p in (ROOT / "web/js/core").rglob("*.js"):
            if p.name.endswith(".test.mjs"):
                continue
            s = p.read_text()
            for bad in ("document.", "window.", "vendor/three", "Math.random", "../ext/game/"):
                self.assertNotIn(bad, s, f"{p.name}: {bad}")


if __name__ == "__main__":
    unittest.main()
