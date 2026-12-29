"""Machine outlines put right beside the streets, and ground reclaimed from still water (pipeline/build/house_places.py)."""
import unittest

import numpy as np

from pipeline.build import house_places as P

STREET = [4, -200, 0, 200, 0]  # (residential, along y = 0: 5.5 m of carriageway)


def box(x, y, w=6, h=6):
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]


class Streets(unittest.TestCase):
    def test_a_little_over_is_cut_mostly_on_is_left_out_clear_is_kept(self):
        over, on, clear = box(0, 0.5, h=8), box(20, -3), box(40, 10)
        res = P.off_streets(100, [over, on, clear], [STREET])
        self.assertIsNone(res[2])
        self.assertEqual(res[1], [])
        self.assertAlmostEqual(min(y for _, y in res[0]), 2.75)
        self.assertAlmostEqual(max(y for _, y in res[0]), 8.5)

    def test_a_middle_line_clears_the_machine_outlines_it_runs_into(self):
        street = [8.0, -200, 0, 200, 0]  # (rows [carriageway width, …])
        over, on, close, clear = box(0, -1, h=12), box(20, -3), box(40, 0.3, h=20), box(60, 1)
        res = P.clear_middle([over, on, close, clear, None], [street])
        self.assertAlmostEqual(min(y for _, y in res[0]), 4)
        self.assertIsNone(res[1])
        self.assertAlmostEqual(min(y for _, y in res[2]), 4)
        self.assertEqual(res[3:], [clear, None])

    def test_a_large_roof_is_cut_along_the_street_and_both_sides_stay(self):
        street, wide = [[5.5, -200, 0, 200, 0]], [[10, -200, 0, 200, 0]]
        hall, shed, on = box(0, -30, 40, 60), box(60, -30, 20, 31), box(100, -3)
        (a, b, c), why = P.split_streets([hall, shed, on], street, wide)
        self.assertEqual([round(P.area(q)) for q in a], [1000, 1000])
        self.assertEqual([round(P.area(q)) for q in b], [545])  # (what stands today stays as it is)
        self.assertEqual([len(v) for v in P.split_streets([hall, list(hall)], street, wide)[0]], [2, 0])  # (a roof the source has twice)
        self.assertTrue(all(abs(y) >= 5 for q in a for _, y in q))
        self.assertEqual((c, [w[1] for w in why]), ([], [36]))
        self.assertEqual(P.split_streets([hall], street, wide, lambda q: .4)[0], [[]])  # (a yard: little is built)
        self.assertEqual(len(P.split_streets([shed], street, wide, lambda q: 0)[0][0]), 1)  # (what stood stays)
        homes = [box(x, y, 9, 9) for x in (0, 10, 20, 30) for y in (6, 16)]
        (q,), why = P.split_streets([hall], street, wide, lambda q: 1, homes)
        self.assertEqual((len(q), why[0][1]), (1, 1000))  # (a block of houses drawn as one)
        (q,), _ = P.split_streets([hall], street, wide, lambda q: 1, [box(-12, 8, 20, 9)])
        self.assertTrue(q and all(P.area(v) >= 40 for v in q) and not any(0 < x < 8 and 8 < y < 17 for v in q for x, y in v))  # (the neighbour it reaches into stays)
        (q, _), _ = P.split_streets([hall, box(10, 10, 9, 9)], street, wide)
        self.assertAlmostEqual(sum(P.area(v) for v in q), 2 * 40 * 25 - 81, delta=5)  # (nor over a house of its own source that stands)
        tail = [(-3, 40), (3, 40), (1, -4), (20, -10), (20, -40), (-20, -40), (-20, -10), (-1, -4)]
        (q,), _ = P.split_streets([tail], street, wide)
        self.assertFalse(any(abs(y) < 2.7 for v in q for _, y in v))  # (a tail that tapers off at the street grows no spike over it)
        round_ = [[2, 10, 10, 30, 10, 30, 20, 10, 20, 10, 10]]  # (a street that goes round inside)
        (q,), _ = P.split_streets([box(0, 0, 40, 30)], round_, round_)
        self.assertAlmostEqual(sum(P.area(v) for v in q), 1200 - 120, delta=5)

    def test_a_house_that_stood_beside_a_roof_stays_and_a_new_part_takes_only_its_own_ground(self):
        from pipeline.build.game_streets import google_new
        roof, part = box(0, 0, 10, 10), box(50, 0, 10, 10)
        house = [(6, 1), (16, 1), (16, 9), (6, 9)]  # (over 40 % of itself in the roof: both have always stood)
        cand = [house, [(0, 0)], box(51, 1, 8, 8), box(57, 0, 12, 10)]
        was = google_new([roof], [], cand[:1])
        self.assertEqual(google_new([roof], [part], cand), was + [3])  # (one in the part goes, one 3 m into it stays)
        added = []
        P.split_streets([box(0, -30, 40, 60), box(60, -30, 20, 31)], [[5.5, -200, 0, 200, 0]], [[10, -200, 0, 200, 0]], added=added)
        self.assertEqual([round(P.area(q)) for q in added], [1000, 1000])  # (the second roof is as clear_middle always left it: no new part)

    def test_a_house_mostly_on_the_street_steps_aside_and_goes_only_without_free_ground(self):
        on = box(0, -2)
        [to] = P.step_aside(None, 100, [on], [], [STREET])
        self.assertAlmostEqual(min(y for _, y in to), 2.75, delta=1)
        self.assertGreaterEqual(P.area(to), 25)
        walls = [box(-20, 2.75, 60, 40), box(-20, -42.75, 60, 40)]  # (built up to the edge on both sides)
        self.assertEqual(P.step_aside(None, 100, [on], walls, [STREET]), ["other_house"])

    def test_a_block_lying_off_the_raster_and_on_the_street_moves_whole(self):
        H = 250
        true = [box(x, y) for x in range(-240, 0, 12) for y in (6, 30, 54)]
        n = int(2 * H / P.STEP)
        lab, _ = P._labels(true, H, P.STEP)
        R = np.where(lab > 0, 60.0, 0.0).reshape(n, n)
        drawn = [[(x, y - 8) for x, y in r] for r in true]  # (the sheet lies 8 m south: the first row on the street)
        moved = P.sheet_shifts(R, H, drawn, [STREET])
        self.assertEqual(set(moved), {(0.0, 8.0)})
        self.assertEqual(set(P.sheet_shifts(R, H, true, [STREET])), {(0.0, 0.0)})
        said = [P.mid_of(r) for r in drawn]  # (OpenStreetMap has the houses where the sheet drew them: it has the last word)
        self.assertEqual(set(P.sheet_shifts(R, H, drawn, [STREET], said)), {(0.0, 0.0)})
        self.assertEqual(set(P.sheet_shifts(R, H, drawn, [STREET], [P.mid_of(r) for r in true])), {(0.0, 8.0)})


class Error(unittest.TestCase):
    def test_the_distance_to_the_same_house_in_openstreetmap(self):
        mapped = [box(x, y) for x in range(0, 150, 15) for y in (0, 30)]
        drawn = [[(x + 3, y) for x, y in r] for r in mapped]
        self.assertEqual(P.outline_error(drawn, mapped), dict(against="OpenStreetMap", pairs=20, median_m=3.0, p95_m=3.0))
        self.assertIsNone(P.outline_error(drawn[:5], mapped)["median_m"])  # (too few to say)


class NeverThere(unittest.TestCase):
    def test_one_source_on_the_carriageway_and_unseen(self):
        H, n = 100, int(200 / P.STEP)
        beside = [box(x, 8) for x in range(-40, 40, 10)]
        lab, _ = P._labels(beside, H, P.STEP)
        R, covered = np.where(lab > 0, 60.0, 0.0).reshape(n, n), np.ones((n, n), bool)
        ghost, off = box(0, -3, 4, 6), box(0, -30)
        self.assertEqual(P.never_there(R, covered, H, [ghost, off], [ghost, off, *beside], [STREET]), ([0], []))
        self.assertEqual(P.never_there(R, ~covered, H, [ghost], [ghost, *beside], [STREET]), ([], []))  # (no value: kept)
        self.assertEqual(P.never_there(R * 0, covered, H, [ghost], [ghost, *beside], [STREET]), ([], [0]))  # (sees nothing round)
        self.assertEqual(P.never_there(R, covered, H, [box(0, -6, 12, 12)], beside, [STREET]), ([], [0]))  # (too big to drop)
        by = box(8, -2, 13, 2)  # another outline on the carriageway beside it: a row, the street is in doubt
        self.assertEqual(P.never_there(R, covered, H, [ghost], [ghost, by, *beside], [STREET]), ([], [0]))


class Reclaimed(unittest.TestCase):
    LAGOON = [box(-300, -200, 600, 400)]
    HOUSES = [box(x, y) for x in range(-90, 90, 15) for y in (8, -14)]

    def test_a_quarter_in_the_lagoon_is_land(self):
        got = P.reclaimed(400, self.LAGOON, [], [[(-120, 0), (120, 0)]], self.HOUSES)
        self.assertEqual(len(got), 1)
        ring, holes, street_m, houses = got[0]
        self.assertGreaterEqual(street_m, 200)
        self.assertEqual(houses, len(self.HOUSES))
        xs, ys = zip(*ring)
        self.assertLess(max(ys), 40)  # (the street, the block and a few metres, not the lagoon)
        self.assertLess(max(xs), 140)

    def test_stilt_houses_a_jetty_and_a_lone_road_stay_over_water(self):
        self.assertEqual(P.reclaimed(400, self.LAGOON, [], [], self.HOUSES), [])  # (stilts: no street)
        self.assertEqual(P.reclaimed(400, self.LAGOON, [], [[(0, 0), (40, 0)]], self.HOUSES[:4]), [])  # (a jetty's road)
        self.assertEqual(P.reclaimed(400, self.LAGOON, [], [[(-250, 0), (250, 0)]], []), [])  # (a causeway: no house)

    def test_a_causeway_gets_its_bank_and_no_more(self):
        [(ring, holes, street_m)] = P.banks(400, self.LAGOON, [], [[4, -250, 0, 250, 0]])
        xs, ys = zip(*ring)
        self.assertGreaterEqual(street_m, 490)
        self.assertTrue(4 <= max(ys) <= 10 and -10 <= min(ys) <= -4, (min(ys), max(ys)))
        self.assertEqual(P.banks(400, self.LAGOON, [], []), [])

    def test_a_carriageway_whose_edge_alone_is_wet(self):
        water = [[(-90, 2), (90, 2), (90, 40), (-90, 40)]]  # (the street's middle is dry, 2 m from the shore)
        self.assertEqual(P.banks(100, water, [], [STREET]), [])
        self.assertTrue(P.banks(100, water, [], [STREET], least=0))

    def test_a_narrow_strip_on_the_pavement_is_no_house(self):
        strip, wide, far = box(0, 4, 8, 2.4), box(20, 4, 8, 6), box(40, 30, 8, 2.4)
        self.assertEqual(P.slabs(100, [strip, wide, far], [STREET]), [0])


if __name__ == "__main__":
    unittest.main()
