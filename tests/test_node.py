"""Every node self-test in the repo: each *.test.mjs under web/js (not vendor) and worker/ runs here, found by name, so
none can sit unrun (8 did before: game/countrylife, cover, cities, sound-plan, app/declutter, flora, timeseek/find,
analysis/when). The feature tests that also run one of them to read its output keep doing so."""
import pathlib
import shutil
import subprocess
import unittest
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parent.parent


def node_tests():
    out = [*(ROOT / "web/js").rglob("*.test.mjs"), *(ROOT / "worker").rglob("*.test.mjs")]
    return sorted(p for p in out if "vendor" not in p.relative_to(ROOT).parts)


def run(p):
    # telemetry.test.mjs imports .ts; the flag is a no-op where node strips types by default
    return subprocess.run(["node", "--experimental-strip-types", "--no-warnings", str(p)], cwd=ROOT,
                          capture_output=True, text=True, timeout=600)


class NodeTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_all(self):
        from pipeline.build.pack import ensure
        ensure()  # analysis.test.mjs reads the packed lens index (gitignored; a fresh clone makes it here)
        tests = node_tests()
        self.assertGreater(len(tests), 90)
        with ThreadPoolExecutor(4) as pool:  # 4: country.test.mjs alone reads ~0.5 GB
            for p, out in zip(tests, pool.map(run, tests)):
                with self.subTest(str(p.relative_to(ROOT))):
                    self.assertEqual(out.returncode, 0, out.stdout[-3000:] + out.stderr[-3000:])


if __name__ == "__main__":
    unittest.main()
