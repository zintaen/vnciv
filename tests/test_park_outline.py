"""Park and protected-area points lie inside their own OpenStreetMap outline, or at most OUTSIDE_MAX_M outside it
(wonders.json national parks, poi.json protected areas): Chư Yang Sin's Wikidata point was once 41 km from its park."""
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROT = ROOT / "data/raw/osm_protected/protected.json"
WORLD = ROOT / "data/interim/_world.json"


@unittest.skipUnless(PROT.exists() and WORLD.exists(), "raw OpenStreetMap outlines or the world interim absent")
class ParkInOutline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from pipeline.admin import fold
        from pipeline.build.common import OUTSIDE_MAX_M, World
        cls.W, cls.max_m = World(), OUTSIDE_MAX_M + 30  # + the 0.1-unit rounding of the published x, y
        els = [e for e in json.loads(PROT.read_text())["elements"] if e.get("tags")]
        cls.fold = fold
        cls.by_q = {e["tags"]["wikidata"]: e for e in els if e["tags"].get("wikidata")}
        cls.by_name = {cls.pname(e["tags"].get("name")): e for e in els if e["tags"].get("name")}
        cls.by_raw = {e["tags"].get("name"): e for e in els}

    @classmethod
    def pname(cls, n):
        return cls.fold(n or "").replace("vuon quoc gia ", "").strip()

    def outside_m(self, e, x, y):
        from pipeline.build.common import into_outline, rings
        outers, inners = rings(e)
        return into_outline(self.W, outers + inners, *self.W.proj.inverse(x, y))[2]

    def test_parks(self):
        n = 0
        for w in json.loads((ROOT / "web/data/wonders.json").read_text())["wonders"]:
            if w["rule"] != "national_park":
                continue
            e = self.by_q.get(w["id"][3:]) or self.by_name.get(self.pname(w["name"]))
            if e:
                n += 1
                self.assertLess(self.outside_m(e, w["x"], w["y"]), self.max_m, w["name"])
        self.assertGreater(n, 20)

    def test_protected_areas(self):
        poi = json.loads((ROOT / "web/data/poi.json").read_text())
        cols = poi["cols"]["protected"]
        for r in poi["points"]["protected"]:
            r = dict(zip(cols, r))
            e = self.by_raw.get(r["name"])
            if e:
                self.assertLess(self.outside_m(e, r["x"], r["y"]), self.max_m, r["name"])


if __name__ == "__main__":
    unittest.main()
