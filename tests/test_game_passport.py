"""Passport of the role-play mode (web/data/game/passport.json, pipeline/build/game_passport.py)."""
import json
import unittest
from pathlib import Path

from pipeline import sources

ROOT = Path(__file__).resolve().parent.parent


class Passport(unittest.TestCase):
    def test_file(self):
        d = json.loads((ROOT / "web/data/game/passport.json").read_text())
        man = json.loads((ROOT / "web/data/game/manifest.json").read_text())
        wonders = json.loads((ROOT / "web/data/wonders.json").read_text())["wonders"]
        relics = json.loads((ROOT / "web/data/relics.json").read_text())["relics"]
        scenes = {c["id"]: c for c in man["cities"]}
        states = {s["abbr"] for s in json.loads((ROOT / "web/data/states.json").read_text())}
        self.assertEqual({p["abbr"] for p in d["provinces"]}, states)
        self.assertEqual(sorted(i for p in d["provinces"] for i in p["scenes"]), sorted(scenes))  # each scene once
        keys = [t["stamp"] for t in d["stamps"]]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual(len(keys), len(wonders) + len(relics))
        self.assertEqual(sum(t["rule"] == "world_heritage" for t in d["stamps"]), 9)
        by = {t["stamp"]: t for t in d["stamps"]}
        for p in d["provinces"]:
            self.assertEqual(scenes[p["centre"]]["kind"], "centre")
            self.assertEqual(scenes[p["centre"]]["state_abbr"], p["abbr"])
            for k in p["stamps"]:
                self.assertEqual(by[k]["state_abbr"], p["abbr"])
        for t in d["stamps"]:
            self.assertIn(t["state_abbr"], states)
            for s in t["sources"]:
                self.assertIn(s, sources.BY_ID)
            if t["scene"]:
                w, s, e, n = scenes[t["scene"]]["bounds"]
                self.assertTrue(w <= t["lon"] <= e and s <= t["lat"] <= n)
        for s in d["sources"]:
            self.assertIn(s, sources.BY_ID)


if __name__ == "__main__":
    unittest.main()
