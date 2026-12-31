"""tools/house_check.py: a house that goes without a reason is found, one a mended road or water takes is named."""
import gzip
import json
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
        self.assertEqual(dict(H.faults(tile(T))), {1: 1, 2: 1, 5: 1, 10: 1, "houses": 3, "overlap": 2, "over_half": 2, "over_rule": 0})
        self.assertEqual(dict(H.faults(tile(T, flags=8))), {1: 0, 2: 0, 5: 0, 10: 0, "houses": 3, "overlap": 2, "over_half": 2, "over_rule": 0})  # (under a bridge)

    def test_verdict(self):
        c = dict(archive="o", gone=dict(road=3), on_street={"1": [5, 5]}, houses=[1000000, 1100000], over_rule=[0, 0], over_half=[10000, 11000], overlap=[2, 9], rows=[])
        self.assertEqual(H.verdict(dict(archive="n", against=[c]), "n", set()), [])
        self.assertEqual(len(H.verdict(dict(archive="n", against=[c]), "m", set())), 1)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[dict(c, over_rule=[0, 1], over_half=[10000, 12000])]), "n", set())), 2)
        new = lambda half, more: dict(c, houses=[1000000, 1100000], over_half=[10000, 10000 + half + more], new_squares=dict(squares=9, houses=100000, over_half=half))  # noqa: E731
        self.assertEqual(H.verdict(dict(archive="n", against=[new(H.NEW_HALF, 0)]), "n", set()), [])  # (the new squares by themselves ...)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[new(H.NEW_HALF + 1, 0)]), "n", set())), 1)  # (... no more than today)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[new(0, 1)]), "n", set())), 1)  # (one more in the squares both have is red as before)
        self.assertIn("245 of 100000 in the 9 squares", H.told(new(245, 0)))
        bad = dict(c, gone=dict(none=1), on_street={"1": [5, 6]}, rows=[[1, 2, 30, 0, 0, 0, ""]])
        self.assertEqual(len(H.verdict(dict(archive="n", against=[bad]), "n", set())), 2)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[bad]), "n", {(1, 2, 30, 0, 0)})), 1)  # (named: only the street is left)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[c]), "n", {(1, 2, 30, 0, 0)})), 1)  # (it stands again: off the list)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[]), "n", set())), 1)

    def test_the_builders_rule(self):
        """Google's outlines are counted with the builder's own function: 30 % on Microsoft's house may stay, half may not."""
        for x, bad in ((37, 0), (35, 1)):
            t = dict(tile([box(30, 0), box(x, 0)]), gob=[1, 0])
            self.assertEqual((H.faults(t)["over_rule"], H.faults(dict(t, gob=[0, 0]))["over_rule"]), (bad, 0))

    def pair(self, old, new, shown=lambda rows: [1.0] * len(rows)):
        """The comparison of two archives {square: tile}."""
        H._tile.cache_clear()
        A = dict(o=old, n=new)
        H._read = lambda f, k: gzip.compress(json.dumps(A[f][k]).encode()) if k in A[f] else None
        return H.tally("o", [H._one(("o", "n", k)) for k in sorted({*old, *new})], shown)

    def test_against_what_is_drawn(self):
        """A Google house in a roof that the next square draws is counted, whether the square's own rows know that roof or not; a row kept of a neighbour is no house."""
        roof, small = [50, 5, *box(390, -50, 60, 60)[2:]], dict(tile([box(385, 0)]), gob=[1, 0])
        beside = tile([[50, 5, *(v - 800 * (i % 2 == 0) for i, v in enumerate(roof[2:]))]])
        knows = dict(small, buildings_ms=[*small["buildings_ms"], roof], ctx=[0, 1])
        far = dict(small, buildings_ms=[box(360, 0)])
        for a, b in ((small, small), (small, knows), (knows, small)):
            self.assertEqual(self.pair({(1, 2): a, (2, 2): beside}, {(1, 2): b, (2, 2): beside})["over_rule"], [1, 1])
        self.assertEqual(self.pair({(1, 2): small}, {(1, 2): knows})["over_rule"], [0, 0])
        self.assertEqual(self.pair({(1, 2): far, (2, 2): beside}, {(1, 2): small, (2, 2): beside})["over_rule"], [0, 1])

    def test_only_a_proven_house_is_lost(self):
        """Lost: the raster shows it and none stands within 8 m, in the squares around neither; a whole square is asked house by house, and none with streets may go."""
        A, B = tile([box(20, 0), box(100, 0)]), tile([box(20, 0)])
        why = lambda c: [r[6] for r in c["rows"]]  # noqa: E731
        self.assertEqual(why(self.pair({(1, 2): A}, {(1, 2): B})), [""])
        self.assertEqual(why(self.pair({(1, 2): A}, {(1, 2): B}, lambda rows: [.4] * len(rows))), ["no proof"])
        self.assertEqual(why(self.pair({(1, 2): A}, {(1, 2): tile([box(20, 0), box(115, 0)])})), ["beside"])
        edge = tile([box(380, 0)])
        self.assertEqual(why(self.pair({(1, 2): edge}, {(1, 2): tile([]), (2, 2): tile([box(-405, 0)])})), ["beside"])
        self.assertEqual(sorted(why(self.pair({(1, 2): A}, {}))), ["", "", "street"])
        c = self.pair({(1, 2): A}, {(1, 2): A, (2, 2): tile([box(20, 0), box(.5, 0)])})  # (a square that is new: its houses count, its faults too)
        self.assertEqual((c["houses"], c["squares"], c["on_street"]["1"], c["rows"]), ([2, 4], 2, [0, 1], []))
        self.assertEqual((c["new_squares"], self.pair({(1, 2): A}, {(1, 2): A})["new_squares"]["squares"]), (dict(squares=1, houses=2, over_half=0), 0))
        bare = dict(A, roads=[], way=[])
        self.assertEqual(why(self.pair({(1, 2): bare}, {}, lambda rows: [0.0] * len(rows))), ["no proof"] * 2)
        c = dict(self.pair({(1, 2): A}, {(1, 2): B}), houses=[100000, 100000])
        named = {tuple(r[:5]) for r in c["rows"]}
        self.assertEqual(H.verdict(dict(archive="n", against=[c]), "n", named), [])
        self.assertEqual(len(H.verdict(dict(archive="n", against=[c]), "n", set())), 1)
        self.assertEqual(len(H.verdict(dict(archive="n", against=[dict(c, houses=[90000, 90000])]), "n", named)), 1)  # (over 0.01 of a thousand)

    def test_pushed_onto_the_street(self):
        """A house on the street is a fault of its archive; one cut as deep at the edge of a street drawn narrower since is none."""
        def red(a, b):
            c = self.pair({(1, 2): a}, {(1, 2): b})
            return c, [w for w in H.verdict(dict(archive="n", against=[c]), "n", set()) if "carriageway" in w]
        way = lambda dm: [dm << 3]  # noqa: E731
        old, new = dict(tile([box(1.35, 0)]), way=way(30)), dict(tile([box(1.25, 0)]), way=way(28))  # (1.5 m² each on their own street)
        c, bad = red(old, new)
        self.assertEqual((bad, c["on_street"]["1"], c["on_new_streets"]["1"]), ([], [1, 1], [0, 1]))
        self.assertEqual(len(red(old, dict(new, buildings_ms=[box(.6, 0)]))[1]), 2)   # (8 m²: over the lines of 2 and 5)
        self.assertEqual(len(red(dict(old, buildings_ms=[box(9, 0)]), dict(new, buildings_ms=[box(-.5, 0)]))[1]), 4)


if __name__ == "__main__":
    unittest.main()
