"""True heights of the streets (pipeline/build/game_true_heights.py) on a made-up square."""
import json
import pathlib
import unittest

import numpy as np

from pipeline.build import game_true_heights as T

ROOT = pathlib.Path(__file__).resolve().parents[1]


class Streets(unittest.TestCase):
    def test_crossing_edge_and_bridge(self):
        scene = dict(half_m=300, roads=[[0, -300, 0, 300, 0], [4, 0, -90, 0, 90], [4, 0, 90, 0, 190], [4, -100, 3, 100, 6]])
        sample = lambda x, y: 10 + 0.05 * x + 0.04 * y + 2 * np.sin(y / 7)  # (a slope, bumpy along y)
        into = lambda h, x, y: np.where(np.maximum(np.abs(x), np.abs(y)) >= 299.5, 100.0, h)
        pts, hs = T.streets(scene, {2: "bridges"}, sample, into)
        self.assertEqual([len(q) for q in pts], [len(h) for h in hs])
        self.assertEqual((hs[0][0], hs[0][-1]), (100.0, 100.0))  # (the edge stations are the country's)
        self.assertAlmostEqual(T.bilinear(np.array([hs[0]]), np.array([20.0]), np.array([0.0]))[0], hs[1][6], 2)  # (one height where they cross)
        deck = np.array(hs[2])
        self.assertLess(np.abs(np.diff(deck, 2)).max(), 0.02)  # (a straight ramp, though the ground under it is bumpy)
        self.assertEqual(T.measure(pts, hs, {2: "bridges"}, 300)[0], [])  # (the two streets side by side: no step)

    def test_a_cutting_only_this_terrain_shows_is_smoothed_to_the_roads_slope(self):
        scene = dict(half_m=300, roads=[[4, -200, 0, -15, 0, 0, 0, 15, 0, 200, 0]])
        sample = lambda x, y: np.where(np.abs(x) < 10, 30.0, 10.0)  # (20 m up and down again in 30 m)
        pts, hs = T.streets(scene, {}, sample, lambda h, x, y: h, lambda x, y: np.full(len(x), 10.0))  # (flat in the other model)
        self.assertLess(max(abs(b - a) / np.hypot(*np.subtract(q, p)) for p, q, a, b in zip(pts[0], pts[0][1:], hs[0], hs[0][1:])), T.LANE + 0.01)
        hill = T.streets(scene, {}, sample, lambda h, x, y: h, sample)[1]  # (steep in both: left as it is)
        self.assertGreater(max(hill[0]) - min(hill[0]), max(hs[0]) - min(hs[0]))
        self.assertEqual([T.limit(1, 9, 30), T.limit(4, 9, 30), T.limit(4, 1, 30)], [T.MAIN, None, T.LANE])

    def test_built_files_fit_their_scenes(self):
        from pipeline.build.game_city import present_scenes
        scenes = present_scenes()  # (as the player gets them; data/interim/game may hold another day's: red for six towns that fit)
        for f in (ROOT / "web/data/game/heights").glob("*.json"):
            d = json.loads(f.read_text())
            if f.name == "index.json":
                continue
            with self.subTest(f.stem):
                self.assertEqual(len(d["z"]), d["n"] ** 2)
                self.assertEqual([len(d["streets"]), d["licence"]], [d["roads_of"][0], "CC BY-NC-SA 4.0"])
                if f.stem in scenes:
                    rows = scenes[f.stem]["roads"]
                    self.assertEqual([len(T.stations(r)) for r in rows], [len(h) for h in d["streets"]])


if __name__ == "__main__":
    unittest.main()
