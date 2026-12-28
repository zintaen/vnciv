"""Faces in one plane and floating parts of a model (tools/blender/surface_audit.py); the colours a vehicle was sold in
(tools/blender/vehicles/paint_mask.py)."""
import json
import pathlib
import subprocess
import sys
import unittest

try:
    import numpy as np
    from PIL import Image  # noqa: F401
except ImportError:
    np = None

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tools/blender")]


def slab(y, x0, x1, h=0.1):
    """The six faces of a box as triangles."""
    v = [(x, y + k, z) for x in (x0, x1) for k in (0, h) for z in (0, 1)]
    q = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return [[v[a], v[b], v[c]] for a, b, c, d in q] + [[v[a], v[c], v[d]] for a, b, c, d in q]


@unittest.skipUnless(np, "needs numpy and pillow")
class SurfaceAuditTest(unittest.TestCase):
    def test_faces_in_one_plane(self):
        import surface_audit as s

        two = lambda up: np.array(slab(0, 0, 2) + slab(up, 0.5, 1.5), float)  # noqa: E731
        look = [0] * 12 + [1] * 12
        self.assertAlmostEqual(sum(f[2] for f in s.fights(two(0.002), look)[0] if abs(f[3][1] - 0.1) < 0.01), 1.0, 2)  # (the tops)
        self.assertEqual(sum(1 for f in s.fights(two(0.02), look)[0] if f[3][1] > 0.09), 0)
        self.assertEqual(s.fights(two(0.002), [0] * 24)[0], [])  # (they look the same)

    def test_floating_part(self):
        import surface_audit as s

        P = np.array(slab(0, 0, 2) + slab(0.1, 0, 1) + slab(1.0, 0, 1), float)
        got = s.loose(P)
        self.assertEqual([(q[0], q[3]) for q in got], [(12, 1.0)])


@unittest.skipUnless(np, "needs numpy and pillow")
class PaintColoursTest(unittest.TestCase):
    def test_colours(self):
        from vehicles import paint_mask as p

        spec = {"colors": ["#b82424"], "paints": [{"hex": h} for h in ("#b82424", "#f4f3ee", "#26589c")]}
        self.assertEqual(p.colours(spec, None), (["#b82424", "#f4f3ee", "#26589c"], "inferred"))
        got = p.colours(spec, {"colours": ["đỏ", "trắng", "đen"], "url": "u"})  # (never sold in blue; black was not in the list)
        self.assertEqual(got, (["#b82424", "#f4f3ee", p.HEX["đen"]], "u"))
        for w, h in p.HEX.items():
            self.assertEqual(p.word(h), w)

    def test_sources_name_a_page(self):
        man = json.loads((ROOT / "web/assets/game/vehicles/manifest.json").read_text())["vehicles"]
        for k, v in json.loads((ROOT / "tools/blender/vehicles/paint_sources.json").read_text()).items():
            self.assertIn(k, man)
            self.assertTrue(v["url"].startswith("https://") and v["colours"], k)

    def test_nearest_in_the_page(self):
        js = ("import('./web/js/ext/game/veh_paint.js').then(({nearest}) => { const L = ['#b82424', '#f4f3ee', '#1d2026', '#26589c'];"
              "console.log(['#9a2e22', '#c4cbd3', '#4c5159', '#284b7a'].map((h) => L.indexOf(nearest(L, h))).join()); })")
        self.assertEqual(subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, text=True).stdout.strip(), "0,1,2,3")


class WindowsTest(unittest.TestCase):
    """tools/blender/vehicles/windows.py: the cut along a window's outline."""

    def setUp(self):
        try:
            sys.path[:0] = [str(ROOT / "tools/blender/vehicles")]
            import windows
        except ImportError:
            self.skipTest("needs numpy, scipy, pillow and opencv")
        self.w = windows

    def test_cut_keeps_every_bit_on_its_side(self):
        rng = np.random.default_rng(1)
        P = rng.random((400, 3, 3))
        m = {"P": P, "N": np.ones((400, 3, 3)), "C": np.ones((400, 3, 4)), "UV": P[..., :2]}
        inside, outside = self.w.split(m, P[..., 0] - 0.5)
        area = lambda q: np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1).sum() / 2  # noqa: E731
        self.assertGreater(inside["P"][..., 0].min(), 0.5 - 1e-9)
        self.assertLess(outside["P"][..., 0].max(), 0.5 + 1e-9)
        self.assertAlmostEqual(area(inside["P"]) + area(outside["P"]), area(P), 5)
        self.assertTrue(np.allclose(inside["UV"], inside["P"][..., :2]))  # the picture stays where it was

    def test_a_bump_on_the_upper_edge_goes(self):
        M = np.zeros((120, 200), bool)
        M[40:100, 20:180] = True
        M[20:40, 85:115] = True
        self.assertFalse(self.w.even_top(M)[:36].any())
        self.assertTrue(self.w.even_top(M)[42:100, 20:180].all())


if __name__ == "__main__":
    unittest.main()
