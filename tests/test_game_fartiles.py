"""The far city's blocks (pipeline/build/game_far.py, game_fartiles.py): what lies across two blocks is in one of them."""

import numpy as np

from pipeline.build import game_far as F


def test_a_road_across_two_blocks_is_drawn_once(monkeypatch):
    side, x0, y0 = 16.0, 4576.0, 7216.0
    line = np.array([[x0 + 10, y0 + 5], [x0 + 15, y0 + 5], [x0 + 18, y0 + 6.5], [x0 + 30, y0 + 7]])  # map units
    monkeypatch.setattr(F, "osm_box", lambda *a: iter([("road", "l", {"highway": "primary"}, [line])]))
    a, b = F.ways(None, x0, y0, side), F.ways(None, x0 + side, y0, side)
    assert len(a) + len(b) == len(line) - 1
    ends = sorted([(r[0] / F.M + 8, r[2] / F.M + 8) for r in a] + [(r[0] / F.M + 24, r[2] / F.M + 24) for r in b])
    np.testing.assert_allclose(np.ravel(ends), [10, 15, 15, 18, 18, 30], atol=0.01)
