"""Every node self-test in the repo: each *.test.mjs under web/js (not vendor), worker/ and tools/ runs here, found by name, so
none can sit unrun (8 did before: game/countrylife, cover, cities, sound-plan, app/declutter, flora, timeseek/find,
analysis/when). A feature test runs one of them itself only to read its
output or to give it other arguments: a second run of the same proves nothing and took a third of the time."""
import pathlib
import shutil
import subprocess
import time
import unittest
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parent.parent


def node_tests():
    out = [*(ROOT / "web/js").rglob("*.test.mjs"), *(ROOT / "worker").rglob("*.test.mjs"), *(ROOT / "tools").glob("*.test.mjs")]
    return sorted(p for p in out if "vendor" not in p.relative_to(ROOT).parts)


TOOK = {}


def run(p):
    t = time.monotonic()
    # telemetry.test.mjs imports .ts; the flag is a no-op where node strips types by default
    try:
        out = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", str(p)], cwd=ROOT,
                             capture_output=True, text=True, timeout=1500)
    except subprocess.TimeoutExpired as e:  # (one slow test is red by itself: the others still say theirs)
        out = subprocess.CompletedProcess(e.cmd, 1, "", f"no end after {e.timeout:.0f} s")
    TOOK[str(p.relative_to(ROOT))] = time.monotonic() - t
    return out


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
        print("slowest node tests:", ", ".join(f"{k} {v:.0f} s" for k, v in sorted(TOOK.items(), key=lambda x: -x[1])[:10]))


if __name__ == "__main__":
    unittest.main()
