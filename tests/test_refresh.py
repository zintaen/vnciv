"""pipeline/refresh.py: the change summary (diff), the rebuild plan, and that every weekly check has a refresh command."""
import contextlib
import io
import tempfile
import unittest
from pathlib import Path

from pipeline import refresh as R
from pipeline.build import full_order


class DiffTest(unittest.TestCase):
    OLD = {("idx", "2025", "Hà Nội"): 101.0, ("idx", "2025", "Huế"): 99.5, ("idx", "2025", "Sơn La"): 100.0,
           ("name", "", "01"): "Xã A"}

    def test_new_period_changed_values_and_units(self):
        new = dict(self.OLD)
        new[("idx", "2025", "Huế")] = 98.0                                 # revised (prel → final)
        del new[("idx", "2025", "Sơn La")]                                 # unit gone
        new.update({("idx", "2026", "Hà Nội"): 104.0, ("idx", "2026", "Huế"): 97.0, ("name", "", "02"): "Phường B"})
        d = R.diff(self.OLD, new)
        self.assertEqual(d["new_periods"], [("idx", "2026")])
        self.assertEqual(d["changed"], [(("idx", "2025", "Huế"), 99.5, 98.0)])
        self.assertEqual(d["new_units"], [("name", "02")])
        self.assertEqual(d["removed"], [("idx", "2025", "Sơn La")])
        self.assertEqual(d["removed_units"], [("idx", "Sơn La")])  # in no period of the new table
        text = "\n".join(R.summary(d, new))
        self.assertIn("New period in idx: 2026 (2 values)", text)
        self.assertIn("idx · 2025 · Huế: 99.5 → 98", text)
        self.assertIn("New in name (1): 02", text)
        self.assertIn("Biggest moves in idx, 2025 → 2026: Hà Nội 101 → 104; Huế 98 → 97", text)

    def test_removed_unit(self):
        new = {k: v for k, v in self.OLD.items() if k[2] != "Sơn La"}
        d = R.diff(self.OLD, new)
        self.assertEqual(d["removed_units"], [("idx", "Sơn La")])
        self.assertIn("Removed from idx (1): Sơn La", R.summary(d, new))

    def test_no_change(self):
        d = R.diff(self.OLD, dict(self.OLD))
        self.assertTrue(R.is_empty(d))
        self.assertEqual(R.summary(d, self.OLD), ["No change: the new release has exactly the data we have."])

    def test_long_lists_are_cut(self):
        new = {**self.OLD, **{("name", "", f"{k:03d}"): "x" for k in range(100, 130)}}
        line = next(l for l in R.summary(R.diff(self.OLD, new), new) if l.startswith("New in name"))
        self.assertTrue(line.endswith("and 18 more"), line)


class PlanTest(unittest.TestCase):
    def test_order_and_closure(self):
        order = full_order()
        for b in (["stats"], ["lenses"], ["trade"], ["ext_communes"], ["ext_depth_indicators"]):
            p = R.plan(b)
            self.assertEqual(p, sorted(p, key=order.index), b)
            self.assertEqual(p[-1], "catalog", b)  # pack runs inside write_web, never as a step
            self.assertNotIn("pack", p)

    def test_lenses_rule(self):
        # lenses.py rewrites lenses.json and _storms: every ext_* appender/reader, disasters and indicators come after it
        p = R.plan(["lenses"])
        for b in ("ext_env", "ext_themes_culture", "ext_society", "ext_themes", "ext_depth_indicators", "ext_motion", "disasters",
                  "indicators", "catalog"):
            self.assertIn(b, p)
            self.assertGreater(p.index(b), p.index("lenses"))
        self.assertNotIn("world", p)
        self.assertNotIn("ext_communes", p)  # does not touch lenses.json

    def test_stats_reaches_lenses_and_cities(self):
        p = R.plan(["stats"])
        for b in ("stats", "cities", "citizens", "districts", "lenses", "trade", "ext_motion", "indicators"):
            self.assertIn(b, p)
        self.assertNotIn("world", p)
        self.assertNotIn("infrastructure", p)

    def test_small_plans_stay_small(self):
        self.assertEqual(R.plan(["trade"]), ["trade", "ext_motion", "catalog"])
        self.assertEqual(R.plan(["ext_communes"]), ["ext_communes", "catalog"])


class CoverageTest(unittest.TestCase):
    def test_every_weekly_check_has_a_refresh(self):
        fc = R.fc()
        self.assertLessEqual({c[0] for c in fc.CHECKS}, set(R.SOURCES))
        for sid, s in R.SOURCES.items():
            self.assertTrue(s["new"] is not None or s.get("steps"), sid)  # automatic parse, or written manual steps
            self.assertTrue(s.get("check") is None or s["check"] in {c[0] for c in fc.CHECKS}, sid)
            R.plan(s["builders"])  # every builder exists

    def test_issue_names_the_command(self):
        fc = R.fc()
        rows = [("IBTrACS typhoon tracks", "ibtracs", "a", "b", "**newer**"), ("Natural Earth", "natural_earth", "v", "v", "current")]
        md = fc.body(rows)
        self.assertIn("| `uv run python -m pipeline refresh ibtracs` |", md)
        self.assertIn("```sh\nuv run python -m pipeline refresh ibtracs\n```", md)
        self.assertNotIn("refresh natural_earth", md)


class ParserTest(unittest.TestCase):
    def test_storms_in_window(self):
        csv_text = ("SID,SEASON,NAME,ISO_TIME,LAT,LON,TRACK_TYPE\n,Year,,,deg,deg,\n"
                    "2026001N10120,2026,ALPHA,2026-01-01 00:00:00,10,110,PROVISIONAL\n"
                    "2026001N10120,2026,ALPHA,2026-01-01 03:00:00,11,111,PROVISIONAL\n"
                    "2026002N30150,2026,FAR,2026-01-02 00:00:00,30,150,PROVISIONAL\n"
                    "1979001N10120,1979,OLD,1979-01-01 00:00:00,10,110,main\n")
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "x.csv"
            p.write_text(csv_text)
            t = R.storms(p)
        self.assertEqual(t, {("storms", "2026", "2026001N10120 ALPHA"): "PROVISIONAL, 2 fixes in the map window"})

    def test_install_writes_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            old = R.ROOT, R.RAW, R.STAGE
            try:
                R.ROOT, R.RAW, R.STAGE = root, root / "data" / "raw", root / "stage"
                st = R.stage_dir("src")
                with contextlib.redirect_stdout(io.StringIO()):
                    R.download(st, "https://example.org/a.csv", "a.csv", ["data/raw/src/a.csv", "data/stats/a.csv"],
                               local=_write(root / "hand.csv", "x,y\n"), note="test")
                    R.install("src")
                man = __import__("json").loads((root / "data/raw/src/manifest.json").read_text())
            finally:
                R.ROOT, R.RAW, R.STAGE = old
            self.assertEqual((root / "data/stats/a.csv").read_text(), "x,y\n")
            self.assertEqual(man["a.csv"]["bytes"], 4)
            self.assertEqual(man["a.csv"]["url"], "https://example.org/a.csv")
            self.assertIn("downloaded by hand", man["a.csv"]["note"])


def _write(p, text):
    p.write_text(text)
    return p


class DownloadTest(unittest.TestCase):
    def test_only_web_urls(self):  # a scraped link must not read local files (urllib opens file://)
        with tempfile.TemporaryDirectory() as d, self.assertRaises(ValueError):
            R.download(Path(d), "file:///etc/hosts", "x.pdf", [])


if __name__ == "__main__":
    unittest.main()

