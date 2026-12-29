"""tools/house_check.py: a house that goes without a reason is found, one a mended road or water takes is named."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import house_check as H  # noqa: E402


def box(x, y, w=10, h=10):
    return [50, 5, x, y, x + w, y, x + w, y + h, x, y + h]


def tile(houses, road=(0, -300, 0, 300), water=(), flags=0):
    x0, y0, x1, y1 = road
    return dict(ctx=[0, len(houses)], buildings=[], buildings_ms=houses, water=[list(w) for w in water], land=[], roads=[[4, *road]], way=[0],
                core=dict(nodes=[x0, y0, x1, y1], ways=[[7, 4, flags]], edges=[[0, 1, 0]]))


class Check(unittest.TestCase):
    def test_gone(self):
        A = tile([box(20, 0), box(60, 0), box(100, 0), box(140, 0, 4, 4)])
        self.assertEqual(H.gone(A, A), [])
        self.assertEqual([r[4] for r in H.gone(A, tile([box(60, 0)]))], ["", ""])  # (the shed of 16 m2 is not asked for)
        self.assertEqual(H.gone(A, tile([box(19, 0, 9), box(60, 0), box(100, 0)])), [])  # (cut, most of it stands)
        self.assertEqual([r[4] for r in H.gone(A, tile([box(60, 0), box(100, 0)], road=(24, -300, 24, 300)))], ["road"])
        self.assertEqual([r[4] for r in H.gone(tile([box(-2, 0)]), tile([]))], [""])  # (the road was always there: no reason)
        self.assertEqual([r[4] for r in H.gone(A, tile([box(20, 0), box(60, 0)], water=[box(90, -10, 40, 40)[2:]]))], ["water"])

    def test_faults(self):
        T = [box(-2, 0), box(30, 0), box(34, 1)]
        self.assertEqual(dict(H.faults(tile(T))), {"on_street": 1, "overlap": 2})
        self.assertEqual(dict(H.faults(tile(T, flags=8))), {"on_street": 0, "overlap": 2})  # (under a bridge)

    def test_verdict(self):
        c = dict(archive="o", gone=dict(road=3), on_street=[5, 5], overlap=[2, 1], rows=[])
        self.assertEqual(H.verdict(dict(archive="n", against=[c]), "n", set()), [])
        self.assertEqual(len(H.verdict(dict(archive="n", against=[c]), "m", set())), 1)
        bad = dict(c, gone=dict(none=1), on_street=[5, 6], rows=[[1, 2, 30, 0, 0, 0, ""]])
        self.assertEqual(len(H.verdict(dict(archive="n", against=[bad]), "n", set())), 2)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[bad]), "n", {(1, 2, 30, 0, 0)})), 1)  # (named: only the street is left)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[c]), "n", {(1, 2, 30, 0, 0)})), 1)  # (it stands again: off the list)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[]), "n", set())), 1)


if __name__ == "__main__":
    unittest.main()
