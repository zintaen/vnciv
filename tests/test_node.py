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
BODY = ROOT / "web/assets/game/people/body.0.gz"
ALONE = "web/js/ext/game/drive/drive.test.mjs"  # it times a traffic step: beside others it read 0.087 of its yardstick, alone 0.072 to 0.076 (30 December 2026)


# two long ones with arguments of their own: beside the others in the pool (alone, one after the other on one core of four, they took 200 s of the job), each said under its own name below
LONG = {"bodies": ["web/js/ext/game/people/people.test.mjs", "nữ thấp mập"],
        "thirty_minutes": ["--expose-gc", "tools/law_count.mjs", "lao-cai", "da-lat"]}
OUT = {}


def run(*args):
    t = time.monotonic()
    # telemetry.test.mjs imports .ts; the flag is a no-op where node strips types by default
    try:
        out = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", *map(str, args)], cwd=ROOT,
                             capture_output=True, text=True, timeout=1500)
    except subprocess.TimeoutExpired as e:  # (one slow test is red by itself: the others still say theirs)
        out = subprocess.CompletedProcess(e.cmd, 1, "", f"no end after {e.timeout:.0f} s")
    TOOK[" ".join(str(a).removeprefix(f"{ROOT}/") for a in args)] = time.monotonic() - t
    return out


class NodeTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_all(self):
        from pipeline.build.pack import ensure
        ensure()  # analysis.test.mjs reads the packed lens index (gitignored; a fresh clone makes it here)
        tests = node_tests()
        self.assertGreater(len(tests), 90)
        alone = ROOT / ALONE
        tests.remove(alone)
        with ThreadPoolExecutor(4) as pool:  # 4: country.test.mjs alone reads ~0.5 GB
            OUT.update({k: pool.submit(run, *a) for k, a in LONG.items() if k == "thirty_minutes" or BODY.exists()})
            outs = [*zip(tests, pool.map(run, tests)), (alone, run(alone))]
            for p, out in outs:
                with self.subTest(str(p.relative_to(ROOT))):
                    self.assertEqual(out.returncode, 0, out.stdout[-3000:] + out.stderr[-3000:])
        print("slowest node tests:", ", ".join(f"{k} {v:.0f} s" for k, v in sorted(TOOK.items(), key=lambda x: -x[1])[:10]))

    def long(self, name):
        out = OUT[name].result() if name in OUT else run(*LONG[name])  # (asked for by itself: it runs now)
        self.assertEqual(out.returncode, 0, (out.stdout + out.stderr)[-3000:])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    @unittest.skipUnless(BODY.exists(), "the body data is on the CDN, not in git")
    def test_bodies(self):
        """One stout figure through every gait: feet, arms, thighs, knees, clothes (all twelve: run the script without a name)."""
        self.long("bodies")

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_thirty_minutes(self):
        """The simulated traffic keeps the law while one simulation runs on for 30 minutes (tools/law_count.mjs: goal 0 for each rule), and
        neither its time per step nor its memory grows. Two small squares here; all the others by hand after a change to the traffic."""
        self.long("thirty_minutes")


if __name__ == "__main__":
    unittest.main()
