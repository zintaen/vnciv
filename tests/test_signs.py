"""The road signs' table and faces (web/data/signs) against QCVN 41:2024's appendix M, as tools/signs41/check.py last compared them."""
import gzip
import json
import re
import unittest
from pathlib import Path

from tools.signs41 import check

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "tools/signs41"
OFF = 3  # per cent of the plate that may differ from the drawing


class Signs(unittest.TestCase):
    def setUp(self):
        self.signs, self.faces = check.load()
        self.seen = json.loads((WORK / "checked.json").read_text())
        self.sheets = json.loads((WORK / "sheets.json").read_text())
        self.but = json.loads((WORK / "exceptions.json").read_text())

    def test_every_code_of_the_text_has_a_face(self):
        bare = [c for c, s in self.signs.items() if c not in self.faces and not s.get("of")]
        self.assertEqual(bare, [], "a sign without a face")
        self.assertEqual([c for c in self.faces if c not in self.signs], [], "a face the table does not know")

    def test_every_face_was_checked_as_it_is(self):
        self.assertEqual([c for c, f in self.faces.items() if self.seen.get(c, {}).get("face") != check.stamp(self.signs[c], f)], [], "changed since tools/signs41/check.py ran")

    def test_faces_match_the_gazette(self):
        head, alike, off = self.but["heading"], self.but["alike"], self.but["off"]
        for c, v in self.seen.items():
            if v["sheet"] is None:
                self.assertTrue(self.signs[c]["g"] in ("IE", "K") or c in ("R.412x", "R.412y"))  # (expressway signs are as long as their names: composed from appendix P's measures, compared by eye)
                continue
            with self.subTest(c):
                self.assertTrue(v["heading"] or c in head, f"the sheet names another code: {v['read']}")
                self.assertLessEqual(v["off"], off.get(c, [OFF])[0])
                self.assertTrue(not v["closer"] or c in alike, f"{v['closer']} fits this drawing as well")

    def test_plates_have_the_drawings_size(self):
        for c, (_, _, _, (w, h)) in self.sheets.items():
            s = self.signs[c]
            self.assertTrue(abs(s["w"] / w - 1) <= 0.02 and abs(s["h"] / h - 1) <= 0.02, f"{c}: {s['w']} x {s['h']} z, drawn {w} x {h}")

    def test_the_data_use_no_other_code(self):
        used = set()
        for f in (ROOT / "web/data/game/mapillary-signs").glob("*.geojson.gz"):
            used |= {p.split(":")[0] for p in re.findall(r'"qcvn": ?"([^"]+)"', gzip.decompress(f.read_bytes()).decode())}
        # I.423 without its letter is drawn as the variant for its side of the road (world/spots.js codeOf); delineators are no sign
        self.assertEqual(sorted(c for c in used if c not in self.signs and c not in ("I.423", "H.34a", "H.34b")), [])

    def test_photographed_signs_know_their_side_and_the_left_out_are_counted(self):
        n = h = 0
        for f in (ROOT / "web/data/game/mapillary-signs").glob("*.geojson.gz"):
            for x in json.loads(gzip.decompress(f.read_bytes()))["features"]:
                p = x["properties"]
                n += bool(p.get("qcvn"))
                h += "h" in p
                self.assertTrue(0 <= p.get("h", 0) < 360)
        self.assertGreater(h, 0.95 * n)
        d = json.loads((ROOT / "web/data/signs/left_out.json").read_text())
        against = sum(n for w in d["wards"].values() for _, why, n in w if why == "against_map")
        self.assertEqual(len(d["against"]) - d["outside"], against)
        self.assertTrue(all(way and s in d["scenes"] for _, _, _, _, way, s in d["against"]))
        self.assertGreater(sum(x[3] is not None for x in d["against"]), 0.95 * len(d["against"]))  # (the day it was last photographed)
        self.assertEqual(sum(c["out"] for c in d["codes"].values()), d["outside"] + sum(k for L in d["wards"].values() for *_, k in L))
        self.assertLess(sum(c["out"] for c in d["codes"].values()), 0.04 * sum(c["kept"] + c["turned"] for c in d["codes"].values()))
        self.assertLessEqual({y for L in d["wards"].values() for _, y, _ in L}, {"against_map", "no_sense", "beside"})

    def test_facing_goes_to_the_same_sign_only(self):
        from pipeline.build.mapillary_signs import with_facing
        F = [dict(geometry=dict(coordinates=[106.7, 10.8]), properties=dict(v=v)) for v in ("a", "b")]
        self.assertEqual(with_facing(F, [["a", 106.70001, 10.8, 270], ["b", 106.7001, 10.8, 90]]), 1)  # 1 m off: the same one; 11 m: another
        self.assertEqual((F[0]["properties"].get("h"), F[1]["properties"].get("h")), (270, None))


if __name__ == "__main__":
    unittest.main()
