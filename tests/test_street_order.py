import unittest

from pipeline.build import street_order as O


class Islands(unittest.TestCase):
    def test_whole_islands_and_seats(self):
        sq = {c["n"]: (int(c["x"] // 4), int(c["y"] // 4)) for c in O._json("communes.json")["communes"] if c["k"] == 2 or c["n"] == "Tương Mai"}
        self.assertEqual({n for n, k in sq.items() if n in ("Phú Quốc", "Côn Đảo", "Tương Mai") and k in O.islands(set(sq.values()))}, {"Phú Quốc", "Côn Đảo"})
        self.assertEqual(len(O.seats()), len(O.SEATS))


if __name__ == "__main__":
    unittest.main()
