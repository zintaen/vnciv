"""Heights read from Google's raster (pipeline/build/game_heights.py): what a small outline reads of its neighbours is cut."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from pipeline.build import game_heights as H
from pipeline.build.game_streets import Lines


class Slim(unittest.TestCase):
    def test_a_few_square_metres_are_no_tower(self):
        import rasterio
        from rasterio.transform import from_origin
        from rasterio.warp import transform
        x0, y0 = 580_000.0, 2_325_000.0  # UTM 48N, by Hà Nội
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "area").mkdir()
            with rasterio.open(Path(d) / "area" / "a.tif", "w", driver="GTiff", width=200, height=200, count=1, dtype="uint16",
                               crs="EPSG:32648", transform=from_origin(x0, y0 + 100, .5, .5)) as t:
                t.write(np.full((200, 200), 370, np.uint16), 1)  # 37 m everywhere
            L = Lines()
            for a, b, s in ((20, 20, 3), (40, 40, 20)):  # 9 m² and 400 m²
                c = [(x0 + a - H.OFF[0], y0 + b - H.OFF[1]), (x0 + a + s - H.OFF[0], y0 + b - H.OFF[1]),
                     (x0 + a + s - H.OFF[0], y0 + b + s - H.OFF[1]), (x0 + a - H.OFF[0], y0 + b + s - H.OFF[1])]
                L.add(list(zip(*transform("EPSG:32648", "EPSG:4326", *zip(*c)))), 0)
            with mock.patch.object(H, "DIR", Path(d)):
                got = H.area_heights(L.freeze())[0]
        self.assertEqual([round(float(v)) for v in got], [12, 37])


if __name__ == "__main__":
    unittest.main()
