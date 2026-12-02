"""tools/regress/known_failures.txt, the regress checks CI reports but does not block on: each is a real check name with
its cause written next to it (a runner-environment difference: it passes on main locally), and the list only shrinks."""
import datetime as dt
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from regress.runner import checks, known_failures, verdict  # noqa: E402

MAX = 10  # the list as it started (2026-12-01) less motion3d (151103a) and the pile-up [models] precondition (loop2d 173f973); lower it with each fix, never raise it


class KnownFailures(unittest.TestCase):
    def test_list(self):
        known, names = known_failures(), {c["name"] for c in checks()}
        print(f"known_failures.txt: {len(known)} checks (max {MAX})")
        self.assertLessEqual(len(known), MAX, "the list only shrinks: fix the check instead of listing it")
        for name, cause in known.items():
            with self.subTest(name=name):
                self.assertIn(name, names, "not a regress check's exact name")
                self.assertGreaterEqual(len(cause), 20, "write the cause after ' | '")


    def test_real_bug_exceptions_expire(self):
        """An owner exception for a real bug ("REAL BUG until YYYY-MM-DD") fails this test once its date has passed."""
        for name, cause in known_failures().items():
            if cause.startswith("REAL BUG"):
                with self.subTest(name=name):
                    m = re.match(r"REAL BUG until (\d{4}-\d{2}-\d{2})", cause)
                    self.assertIsNotNone(m, "a REAL BUG entry names its end date: 'REAL BUG until YYYY-MM-DD'")
                    self.assertLessEqual(dt.date.today(), dt.date.fromisoformat(m[1]), "the exception expired: fix the check")

    def test_verdict(self):
        known = {"k1": "cause", "k2": "cause"}
        self.assertEqual(verdict({"a", "k1", "k2"}, ["a", "k1"], known), (["a"], ["k1"], ["k2"]))


if __name__ == "__main__":
    unittest.main()
