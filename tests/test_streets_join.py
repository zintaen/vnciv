"""game_streets.join: a square of the live archive never stands unseen among newly built ones."""
import gzip
import json
import math
import unittest

from pipeline.build.game_streets import CELL, laid_over, none_there, reaches

T = lambda **k: gzip.compress(json.dumps(dict(roads=[], **k) if "roads" not in k else k).encode())  # noqa: E731


class Join(unittest.TestCase):
    def test_a_square_built_anew_and_found_empty_leaves_the_archive(self):
        live = {(1, 1): T(), (1, 2): T(), (9, 9): T(roads=[[1]])}
        empty = none_there("VN1", dict(squares=2, empty=[[1, 2]]), {(1, 1): b"new"})
        assert laid_over(live, {(1, 1): b"new"}, empty) == {(1, 1): b"new", (9, 9): live[9, 9]}  # (9, 9) was not asked for: live's stays

    def test_a_part_that_does_not_name_its_empty_squares_stops_the_join(self):
        for num in (dict(squares=2), dict(squares=2, empty=[]), dict(squares=2, empty=[[1, 1]])):
            with self.assertRaises(SystemExit):
                none_there("VN1", num, {(1, 1): b"new"})

    def test_a_road_never_goes_with_an_empty_square(self):
        with self.assertRaises(SystemExit):
            laid_over({(1, 2): T(roads=[[1]])}, {}, {(1, 2)})

    def test_a_lake_is_water_in_a_square_far_from_its_shore(self):
        lake = [(105 + x * CELL, 21 + y * CELL) for x, y in ((.5, .5), (8.5, .5), (8.5, 5.5), (.5, 5.5))]
        at = lambda x, y: {(math.floor(105 / CELL + x + .5), math.floor(21 / CELL + y + .5))}  # noqa: E731
        assert reaches(lake, at(4, 3)) and reaches(lake, at(7, 1)) and not reaches(lake, at(12, 3)) and not reaches(lake, at(4, 9))


if __name__ == "__main__":
    unittest.main()
