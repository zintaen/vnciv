"""World Heritage points sit in the core of their site (wonders.json): a site made of many places is never placed at a
mean of its scattered parts (the Complex of Huế Monuments once fell among the tombs, 3.6 km from the citadel)."""
import json
import math
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
POI = ROOT / "data/raw/osm_poi"
WONDERS = ROOT / "web/data/wonders.json"
CORE_M = 1000
# each cultural World Heritage site: OpenStreetMap features of its core (osm_poi file, type, id)
CORE = {"678": [("historic.json", "way", 172657562)],     # Ngọ Môn, Huế citadel
        "948": [("worship.json", "way", 631064893)],      # Quan Công Miếu, Hội An old town
        "949": [("historic.json", "way", 198804483)],     # Thánh địa Mỹ Sơn
        "1328": [("historic.json", "way", 1582902152)],   # Hoàng thành Thăng Long
        "1358": [("historic.json", "way", 242169982)],    # Thành Nhà Hồ
        "1732": [("worship.json", "way", 1579506026)]}    # Chùa Hoa Yên, Yên Tử


def metres(a, b):
    k = math.cos(math.radians(a[1]))
    return 6371000 * math.hypot(math.radians(a[0] - b[0]) * k, math.radians(a[1] - b[1]))


@unittest.skipUnless((POI / "historic.json").exists() and (POI / "worship.json").exists() and WONDERS.exists(),
                     "raw OpenStreetMap POIs absent")
class WonderCore(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from pipeline.build.world import FRAME, MARGIN
        from pipeline.geo import MapProjection
        proj = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)
        cls.wh = {w["id"][3:]: proj.inverse(w["x"], w["y"]) for w in json.loads(WONDERS.read_text())["wonders"]
                  if w["rule"] == "world_heritage" and w["kind"] == "landmark"}
        cls.osm = {}
        for f in {f for v in CORE.values() for f, _, _ in v}:
            for e in json.loads((POI / f).read_text())["elements"]:
                c = e.get("center") or e
                cls.osm[(f, e["type"], e["id"])] = (c["lon"], c["lat"])

    def test_hue_at_ngo_mon(self):
        self.assertLess(metres(self.wh["678"], self.osm[CORE["678"][0]]), 150)

    def test_every_site_in_its_core(self):
        self.assertEqual(set(self.wh), set(CORE), "a cultural World Heritage site needs its core features in CORE")
        for ref, feats in CORE.items():
            d = min(metres(self.wh[ref], self.osm[f]) for f in feats)
            self.assertLess(d, CORE_M, f"wh-{ref} is {d:.0f} m from its core")


if __name__ == "__main__":
    unittest.main()
