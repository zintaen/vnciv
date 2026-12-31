"""tools/accuracy.py: its measures catch what they are for (synthetic shapes, no data), and the signature landmarks
catalog (web/data/catalog/signature_landmarks.json) is well formed. The measured gate itself needs the local archives
and the full-tag store: tools/regress/checks/230_accuracy.py."""
import json
import math
import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import accuracy as A  # noqa: E402


def rect(w, h, cx=0.0, cy=0.0, deg=0.0):
    t = math.radians(deg)
    return [(cx + x * math.cos(t) + y * math.sin(t), cy - x * math.sin(t) + y * math.cos(t))
            for x, y in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))]


class Measures(unittest.TestCase):
    def test_nearest(self):
        """Grid search = brute force (points to segments), capped at the reach."""
        rng = np.random.default_rng(1)
        S = rng.uniform(-50, 50, (200, 4))
        P = rng.uniform(-60, 60, (500, 2))
        a, d = S[:, :2], S[:, 2:] - S[:, :2]
        t = np.clip(((P[:, None] - a) * d).sum(2) / (d ** 2).sum(1), 0, 1)
        brute = np.minimum(np.hypot(*(a + d * t[..., None] - P[:, None]).transpose(2, 0, 1)).min(1), A.REACH)
        self.assertTrue(np.allclose(A.nearest(P, S), brute))

    def test_tower_middle(self):
        """A great bridge's model is measured against the middle of its two towers, when they stand in its own outline: 40 m off is 40 m."""
        ring, same = rect(1000, 20), lambda q: q
        self.assertEqual(A.tower_middle(ring, [[-60, 0, 140, 0, 200], [-100, 900, 100, 900, 200]], same), (40, 0))
        self.assertIsNone(A.tower_middle(ring, [[-100, 900, 100, 900, 200]], same))
        self.assertTrue(A.lm_fails(dict(anchor_m=40)))

    def test_compare(self):
        """A body on its footprint passes; shifted 3 m or turned 7° it fails; a model larger than its footprint (a
        terrace) is not 'off' as long as it covers it."""
        fp = rect(40, 20, deg=30)
        self.assertEqual(A.lm_fails(A.compare(fp, fp, fp)), [])
        moved = rect(40, 20, 3, 0, 30)
        self.assertTrue(A.lm_fails(A.compare(moved, fp, moved)))
        turned = rect(40, 20, deg=37)
        r = A.compare(turned, fp, turned)
        self.assertAlmostEqual(r["angle_deg"], 7, delta=0.2)
        self.assertTrue(A.lm_fails(r))
        big = rect(70, 50, deg=30)
        self.assertEqual(A.lm_fails(A.compare(big, fp, big)), [])

    def test_joints(self):
        """A cross of two ways: whole; one arm's node dropped = not connected; both = missing; a joint OSM lacks = extra."""
        o = lambda q: np.array(q, float) * 1e-5  # noqa: E731
        ways = [[(-90, 0), (0, 0), (90, 0)], [(0, -90), (0, 0), (0, 90)]]
        ll, ref = [o(w) for w in ways], [np.array(w, float) for w in ways]
        row = lambda *q: [4, *(v for p in q for v in p)]  # noqa: E731
        A1, B1 = row(*ways[0]), row(*ways[1])
        f = lambda rows: [A.joint_stats(rows, ll, ref, 100)[k] for k in ("n", "missing", "loose", "extra")]  # noqa: E731
        self.assertEqual(f([A1, B1]), [1, 0, 0, 0])
        self.assertEqual(f([A1, row((0, -90), (0, 90))]), [1, 0, 1, 0])
        self.assertEqual(f([row((-90, 0), (90, 0)), row((0, -90), (0, 90))]), [1, 1, 0, 0])
        self.assertEqual(f([A1, B1, row((90, 0), (50, 50))]), [1, 0, 0, 1])

    def test_tunnels(self):
        deep, over = np.array([[0.0, 0.0], [400.0, 0.0]]), np.array([[0.0, 50.0], [400.0, 50.0]])
        self.assertEqual(A.tunnels_drawn([[2, 0, 50, 400, 50]], [deep], [over], 500), [])  # (left out, as it should be)
        self.assertEqual(len(A.tunnels_drawn([[2, 0, 0, 400, 0]], [deep], [over], 500)), 1)
        self.assertEqual(A.tunnels_drawn([[2, 0, 0, 400, 0]], [deep], [deep + 1], 500), [])  # (a street of the surface above it)

    def test_listed_move(self):
        """A far sample is named only on a listed line and within MOVED_MAX_M: the same shift unlisted, or a larger one, stays in max."""
        osm = [np.array([[-100.0, 0.0], [100.0, 0.0]])]
        line = lambda y: [[6, -100.0, y, 100.0, y]]  # noqa: E731
        listed = [np.array([[-100.0, 2.0], [100.0, 2.0]])]
        self.assertEqual(A.road_stats(line(2.0), osm, 100)["max"], 2.0)
        s = A.road_stats(line(2.0), osm, 100, listed)
        self.assertEqual((s["max"], s["moved"]), (0.0, 2.0))
        self.assertEqual(A.road_stats(line(-2.0), osm, 100, listed)["max"], 2.0)  # (moved, but not where the list says)
        far = [np.array([[-100.0, 6.5], [100.0, 6.5]])]
        self.assertEqual(A.road_stats(line(6.5), osm, 100, far)["max"], 6.5)  # (listed, but over what the builder may do)

    def test_a_step_aside(self):
        """The archive's column `aside` lets its row off by what it says, in a proven province alone, and never over STEP_MAX_M; the junctions go along and must still join."""
        ll = [np.array([[0.0, 0.0], [0.001, 0.0]]), np.array([[0.0, 0.0], [0.0, 0.001]])]
        osm = [np.array([[0.0, 0.0], [90.0, 0.0]]), np.array([[0.0, 0.0], [0.0, 90.0]])]
        T = lambda dm, off=1.2, prov="HCM", why=1, cls=4: dict(province=prov, roads=[[cls, 0, -off, 90, -off], [cls, 0, -off, 0, 90]], aside=[0, 7, dm, why, 1, 8, dm, why])  # noqa: E731
        run = lambda t: (A.road_stats(t["roads"], osm, 100, (), a := A.stepped(t, {"HCM"}))["max"] <= A.ROAD_MAX_M, sum(A.joint_stats(t["roads"], ll, osm, 100, a)[k] for k in ("missing", "loose", "extra")))  # noqa: E731
        self.assertEqual(run(T(12)), (True, 0))
        for bad in (T(12, prov="HN"), T(12, why=2), T(12, cls=2), T(16, off=1.6), T(4, off=1.2)):
            self.assertFalse(run(bad)[0], bad)
        apart = T(12)
        apart["roads"][1][2] = 0  # (the other street stayed behind: no junction any more)
        self.assertGreater(run(apart)[1], 0)

    def test_seam_named_for_one_archive(self):
        self.assertEqual(A.seam_named("vnciv_streets_c3088b016d.pmtiles")["dong-xoai east"], 2.08)
        self.assertNotIn("dong-xoai east", A.seam_named("vnciv_streets_0123456789.pmtiles"))
        self.assertEqual(A.seam_named("vnciv_streets_0123456789.pmtiles"), A.SEAMS_LIVE)

    def test_geodesic(self):
        """Vincenty's inverse against the length of one degree on WGS84 (110,574.4 m from the equator north; 111,319.5 m along it)."""
        self.assertAlmostEqual(A.geodesic(106, 0, 106, 1)[0], 110574.39, delta=0.02)
        self.assertAlmostEqual(A.geodesic(106, 0, 107, 0)[0], 111319.49, delta=0.02)
        self.assertAlmostEqual(A.geodesic(106, 10, 106.001, 10)[1], 90, delta=0.001)

    def test_round_plan(self):
        """An octagon mapped around a round basin: its corners overshoot the circle (reported), the strip it leaves
        outside is thin (gated), and its orientation is not read."""
        octa = [(28.6 * math.cos(k * math.pi / 4 + 0.39), 28.6 * math.sin(k * math.pi / 4 + 0.39)) for k in range(8)]
        circle = [(26.6 * math.cos(k * math.pi / 32), 26.6 * math.sin(k * math.pi / 32)) for k in range(64)]
        r = A.compare(circle, octa, circle)
        self.assertGreater(r["outside_max_m"], 1.9)
        self.assertLess(r["outside_m"], 1.0)
        self.assertIsNone(r["angle_deg"])

    def test_bridge(self):
        """A deck line 3 m off its OSM bridge outline's axis fails; on it, it passes."""
        outline = rect(300, 20, deg=80)
        on = A.compare_bridge(outline, outline, ((0, 0), math.radians(170) % math.pi), False, outline)
        off = A.compare_bridge(outline, outline, ((3 * math.sin(math.radians(80)), 3 * math.cos(math.radians(80))), math.radians(170) % math.pi), False, outline)
        self.assertLess(on["across_m"], 0.1)
        self.assertAlmostEqual(off["across_m"], 3, delta=0.1)


class Extract(unittest.TestCase):
    def test_covered(self):
        """The extract serves what it holds; asked for more, the gate reads the full store, or stops without one."""
        import sqlite3
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            ext, full = Path(d) / "accuracy.sqlite", Path(d) / "osm.sqlite"
            db = sqlite3.connect(ext)
            db.execute("CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT)")
            db.execute("INSERT INTO meta VALUES ('ways', '[1, 2]')")
            db.execute("INSERT INTO meta VALUES ('regions', '[[105.6478018443024, 19.2194014, 640.0]]')")
            db.commit()
            db.close()
            old = A.EXTRACT, A.FULL, A.STORE
            try:
                A.EXTRACT, A.FULL, A.STORE = ext, full, ext
                A.covered("ways", [2])
                self.assertEqual(A.STORE, ext)
                A.covered("regions", [[105.6478018443024 + 1e-13, 19.2194014, 640.0]])  # (another platform's last bits)
                self.assertEqual(A.STORE, ext)
                with self.assertRaises(SystemExit):
                    A.covered("ways", [2, 3])
                full.touch()
                A.covered("ways", [3])
                self.assertEqual(A.STORE, full)
            finally:
                A.EXTRACT, A.FULL, A.STORE = old


class Catalog(unittest.TestCase):
    def test_catalog(self):
        doc = json.loads(A.CATALOG.read_text())
        rows = doc["landmarks"]
        self.assertGreaterEqual(len(rows), 50)
        self.assertEqual(len({r["id"] for r in rows}), len(rows))
        self.assertEqual(len({r["wikidata"] for r in rows if r["wikidata"]}), sum(bool(r["wikidata"]) for r in rows))
        for r in rows:
            self.assertIn(r["status"], ("verified", "position_checked", "needs_review"), r["name"])
            if r["status"] == "verified":
                self.assertTrue(r["osm_wikidata_tag"] and r["wikidata_offset_m"] <= A.WD_NEAR_M, r["name"])
            if r["osm"]:
                self.assertRegex(r["osm"], r"^(node|way|relation)/\d+$")
                self.assertTrue(8 < r["lat"] < 24 and 102 < r["lon"] < 118, r["name"])
            self.assertEqual(r["needs_model"], not r["models"], r["name"])
            for s in r["sources"]:  # open sources only (no proprietary 3D tiles or imagery)
                self.assertTrue(s.startswith(("OpenStreetMap", "Wikidata")), s)
        self.assertEqual(doc["stats"]["entries"], len(rows))


if __name__ == "__main__":
    unittest.main()
