"""ext_shores: areas cut to their square, stream ways joined, delta encoding."""
import unittest

import numpy as np

from pipeline.build.ext_shores import Q, clip, enc, join, on_water, once


class Shores(unittest.TestCase):
    def test_clip_cuts_a_ring_to_the_box(self):
        r = np.array([(-5.0, 2.0), (5.0, 2.0), (5.0, 8.0), (-5.0, 8.0)])
        c = clip(r, 0, 0, 10, 10)
        assert c[:, 0].min() == 0 and c[:, 0].max() == 5 and c[:, 1].min() == 2 and c[:, 1].max() == 8
        assert clip(r, 20, 20, 30, 30) is None

    def test_join_chains_ways_and_stops_at_a_fork(self):
        a, b, c = np.array([(0.0, 0), (1, 0)]), np.array([(2.0, 0), (1, 0)]), np.array([(2.0, 0), (3, 0)])
        out = join([(1, 2, a), (3, 2, b), (3, 4, c)])
        assert len(out) == 1 and sorted(p[0] for p in out[0].tolist()) == [0, 1, 2, 3] and abs(np.diff(out[0][:, 0]).sum()) == 3
        assert len(join([(1, 2, a), (3, 2, b), (2, 5, c)])) == 3

    def test_a_building_on_the_water_but_not_on_an_island(self):
        ring = lambda a, b: np.array([(a, a), (b, a), (b, b), (a, b)], dtype=float)
        hit = on_water([[ring(0, 10), ring(4, 6)]], np.array([(2.0, 2.0), (5.0, 5.0), (11.0, 2.0)]))
        assert hit.tolist() == [True, False, False]

    def test_enc_is_deltas_from_the_corner(self):
        assert enc(np.array([(100.0, 50.0), (100.0, 50.0), (101.0, 49.5)]), 100, 50) == [0, 0, Q, -Q // 2]

    def test_a_lake_mapped_twice_keeps_its_island(self):
        lake, isle, other = [0, 0, 400, 0, 0, 400, -400, 0], [100, 100, 50, 0, 0, 50], [900, 0, 400, 0, 0, 400, -400, 0]
        assert once([[lake], [lake, isle], [other]]) == [[lake, isle], [other]]


if __name__ == "__main__":
    unittest.main()
