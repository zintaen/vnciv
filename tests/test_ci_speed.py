"""CI's speed-ups keep the gates honest: the regress shards split every check once and evenly
(tools/regress/runner.py shard), the memory gate pools journeys measured on several runners by perf_heap's own rule
(tools/ci_memory.py), and only docs-only changes skip the heavy gates (tools/ci_changes.py)."""
import json
import os
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from ci_changes import heavy  # noqa: E402
import ci_memory  # noqa: E402
from regress.runner import TIMES, checks, shard  # noqa: E402

OUT = """PEAK heap (total, sampled, for reference) 297.1 MB · after GC 179.2 MB  errors: {e}
run 1/1: memory B {b} · GPU 54 · churn (c) {c} · true JS 187.0 · renderer RSS 754.7 · sampled 297.1 MB
MEDIAN of 1: memory B {b} MB (budget 300) · GPU 54 MB (budget 100) · churn (c) {c} MB (mean of 1) · true JS 187.0 → ok
"""


class Shards(unittest.TestCase):
    def test_every_check_once_and_even(self):
        os.environ["REGRESS_NO_CMD"] = "1"
        try:
            todo = checks()
        finally:
            del os.environ["REGRESS_NO_CMD"]
        times = json.loads(TIMES.read_text())
        for n in (12, 13):
            parts = [shard(todo, i, n) for i in range(n)]
            self.assertEqual(sorted(id(c) for p in parts for c in p), sorted(id(c) for c in todo))
            loads = [sum(times.get(c["name"], 60) for c in p) for p in parts]
            self.assertLess(max(loads), 1.1 * sum(loads) / n, f"{n} shards: {loads}")

    def test_untimed_round_robin(self):
        todo = [{"name": n} for n in "abcdef"]
        parts = [shard(todo, i, 2, {"a": 100, "b": 10}) for i in range(2)]
        self.assertEqual([[c["name"] for c in p] for p in parts], [["a", "c", "e"], ["b", "d", "f"]])


class Memory(unittest.TestCase):
    def test_journeys(self):
        self.assertEqual(ci_memory.journeys(OUT.format(e="[]", b=279.0, c=440.6), 0), ([[279.0, 54.0, 440.6]], [300.0, 100.0], None))
        self.assertIsNone(ci_memory.journeys(OUT.format(e="[]", b=310.0, c=440.6), 1)[2])  # over budget: the pool decides
        self.assertIn("page errors", ci_memory.journeys(OUT.format(e="['boom']", b=279.0, c=440.6), 1)[2])
        self.assertIn("exit 3", ci_memory.journeys("HUNG at step 'x'", 3)[2])
        self.assertIn("within its budgets", ci_memory.journeys(OUT.format(e="[]", b=279.0, c=440.6), 1)[2])

    def test_pooled_verdict(self):
        def part(d, tree, k, rows):
            p = Path(d) / f"{tree}-{k}.json"
            p.write_text(json.dumps({"j": {"runs": rows, "budget": [300.0, 100.0], "err": None, "s": 1}}))
            return str(p)
        with tempfile.TemporaryDirectory() as d:
            main = [part(d, "main", k, [[250, 50, 300]]) for k in range(3)]
            ok = [part(d, "head", k, [[r, 50, c]]) for k, (r, c) in enumerate([(320, 300), (250, 300), (260, 360)])]
            self.assertEqual(ci_memory.compare(ok + main), 0)  # one journey over 300 MB and one high churn: medians, mean ok
            bad = [part(d, "head", k, [[r, 50, 340]]) for k, r in enumerate([250, 310, 320])]
            self.assertEqual(ci_memory.compare(bad + main), 1)  # median B 310 > 300 and churn 340 > 330

    def test_churn_against_mains_median(self):
        """#129: main's one measurement came out low (250.5) and failed a head at 286.7; main's churn is the median of
        this measurement and the last pushes' (main's own means that day: 288.5 … 329.3)."""
        def part(d, tree, k, churn):
            p = Path(d) / f"{tree}-{k}.json"
            p.write_text(json.dumps({"j": {"runs": [[250, 50, churn]], "budget": [300.0, 100.0], "err": None, "s": 1}}))
            return str(p)
        with tempfile.TemporaryDirectory() as d:
            hist = str(Path(d) / "h" / "churn.json")
            for sha, c in [("a", 288.5), ("b", 290.6), ("c", 329.3), ("d", 289.8), ("e", 267.2), ("f", 300.0), ("g", 280.0), ("h", 270.0)]:
                ci_memory.history(hist, sha, [part(d, "main", 0, c)])
            self.assertEqual(len(json.loads(Path(hist).read_text())["j"]), ci_memory.HIST_N)  # the last HIST_N pushes
            main = [part(d, "main", 0, 250.5)]
            head = [part(d, "head", 0, 286.7)]
            self.assertEqual(ci_memory.compare(head + main), 1)  # against the one low measurement: 286.7 > 275.6
            self.assertEqual(ci_memory.compare(head + main, hist=hist, main_sha="z"), 0)  # median 288.5: 286.7 ok
            self.assertEqual(ci_memory.compare([part(d, "head", 0, 330.0)] + main, hist=hist, main_sha="z"), 1)  # a real rise still fails


class Changes(unittest.TestCase):
    def test_whitelist(self):
        self.assertFalse(heavy(["docs/agents/BACKLOG.md", "README.md", "docs/img/x.png"]))
        for paths in ([], ["web/js/main.js"], ["docs/a.md", "tools/regress/runner.py"], ["web/README.md"], [".github/workflows/gates.yml"]):
            self.assertTrue(heavy(paths), paths)


class Gates(unittest.TestCase):
    def test_cancelled_run_reports_nothing(self):
        """The summing job runs unless the run was cancelled (a newer run on the PR replaces it), never always()."""
        job = (ROOT / ".github/workflows/gates.yml").read_text().split("\n  gates:\n", 1)[1].split("\n    steps:", 1)[0]
        self.assertEqual([ln.strip() for ln in job.splitlines() if ln.strip().startswith("if:")], ["if: ${{ !cancelled() }}"])

    def test_draft_regress_wiring(self):
        """A draft runs the checks of the checks files it adds or changes (#138's broken 210_camera3d.py reached a batch
        merge); "gates" fails when that job fails, and accepts its skip only when the plan listed no checks file."""
        import subprocess
        wf = (ROOT / ".github/workflows/gates.yml").read_text()
        job = lambda name: wf.split(f"\n  {name}:\n", 1)[1].split("\n\n  ", 1)[0]
        self.assertIn("checks=$(git diff --name-only --diff-filter=AMR HEAD^1 HEAD -- 'tools/regress/checks/*.py'", job("plan"))
        draft = job("regress-draft")
        for line in ("if: needs.plan.outputs.checks != ''", "REGRESS_FILES: ${{ needs.plan.outputs.checks }}", 'REGRESS_RETRY: "1"'):
            self.assertIn(line, draft)
        gates = job("gates")
        self.assertIn(" regress-draft,", gates)
        script = textwrap.dedent(gates.split("        run: |\n", 1)[1])

        def verdict(checks, draft_result):
            env = {"PLAN": "success", "HEAVY": "false", "LIGHT": "success", "HEAVY_RESULTS": "skipped",
                   "CHECKS": checks, "DRAFT_REGRESS": draft_result, "PATH": os.environ["PATH"]}
            return subprocess.run(["bash", "-e", "-c", script], env=env, capture_output=True).returncode == 0
        self.assertTrue(verdict("", "skipped"))  # not a draft, or a draft touching no checks file
        self.assertTrue(verdict("210_camera3d.py", "success"))
        self.assertFalse(verdict("210_camera3d.py", "failure"))
        self.assertFalse(verdict("210_camera3d.py", "skipped"))  # skipped though files were listed: a failed need

    def test_files_select_their_checks(self):
        """REGRESS_FILES (the plan's list) keeps exactly the checks of the files named."""
        def names(files):
            os.environ["REGRESS_FILES"] = files
            try:
                return [c["name"] for c in checks()]
            finally:
                del os.environ["REGRESS_FILES"]
        cam, lay = names("210_camera3d.py"), names("010_layout.py")
        self.assertTrue(cam and lay)
        self.assertEqual(names("210_camera3d.py,010_layout.py"), lay + cam)
        self.assertLess(len(cam), len(checks()))


if __name__ == "__main__":
    unittest.main()
