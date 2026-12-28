"""Joining kept outlines and points to a tile's houses (pipeline/build/game_kept_country.py)."""
import gzip
import json
import unittest

import numpy as np

from pipeline.build import game_kept_country as C


def box(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


class Join(unittest.TestCase):
    def test_grounds_points_and_a_shared_wall(self):
        houses = [box(2, 2, 8, 8), box(20, 0, 30, 10), box(100, 0, 110, 10), box(200, 200, 210, 210)]
        sites = [(box(0, 0, 20, 20), False),     # a yard: holds house 0, only shares a wall with house 1
                 ([(105, 5)], False),            # a point in house 2
                 ([(-200, -200)], False)]        # a point with no house: a square of ground
        kept, ground = C.join(houses, sites)
        self.assertEqual(sorted(kept), [0, 2])
        self.assertEqual(len(ground), 2)
        self.assertEqual(len(C.join([], [(box(0, 0, 20, 20), True)])[1]), 1)  # (no house row: the outline itself)

    def test_a_tile_carries_plain_row_numbers_and_always_the_key(self):
        row = lambda x, y: [6, 0, x, y, x + 6, y, x + 6, y + 6, x, y + 6]  # noqa: E731
        tile = dict(buildings=[row(0, 0), row(20, 0)], buildings_ms=[row(40, 0), row(60, 0)])
        job = ((12, 0, 0), gzip.compress(json.dumps(tile).encode()))
        at = lambda x, y: np.array([(C.SIDE / 2 + x / C.M, C.SIDE / 2 - y / C.M)])  # (a point of the tile's metres, in map units)
        C.FEATURES, C.BY_TILE = [(None, None, None, at(23, 3), False), (None, None, None, at(63, 3), False)], {(0, 0): [0, 1]}
        self.assertEqual(json.loads(gzip.decompress(C.one(job)[1]))["kept"], {"b": [1], "ms": [1], "ground": []})
        C.BY_TILE = {}
        self.assertEqual(json.loads(gzip.decompress(C.one(job)[1]))["kept"], {"b": [], "ms": [], "ground": []})
        C.FEATURES = []


if __name__ == "__main__":
    unittest.main()
