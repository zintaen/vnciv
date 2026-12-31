"""2.5D entity layer (ext/twofive): the camera's node test, and the baked fallback sprites cover every shared-sim vehicle
kind (each body paint × heading), every landmark model (scene + country), and every catalog archetype (447/447)."""
import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
TWOFIVE = WEB / "assets/twofive"


class TwoFive(unittest.TestCase):
    def test_proj(self):
        r = subprocess.run(["node", str(WEB / "js/ext/twofive/proj.test.mjs")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr or r.stdout)

    def test_models(self):
        r = subprocess.run(["node", str(WEB / "js/ext/twofive/models.test.mjs")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr or r.stdout)

    def test_sprites_cover_the_models(self):
        idx = json.loads((TWOFIVE / "sprites.json").read_text())
        files = idx.get("files") or [idx["file"]]
        sizes = idx.get("sizes") or [idx["size"]]
        self.assertEqual(len(files), len(sizes))
        for f in files:
            self.assertTrue((TWOFIVE / f).is_file(), f"missing {f}")

        kinds = re.findall(r'\{ id: "([a-z]+)"', (WEB / "js/ext/street/mix.js").read_text().split("export const VEH = [", 1)[1].split("];", 1)[0])
        self.assertEqual(len(kinds), 18)
        mapped = set(re.findall(r'"((?:veh|walker|boat|cable|horse)_[a-z0-9_]+|buffalo|egret|duck)"', (WEB / "js/ext/twofive/models.js").read_text()))
        kit = json.loads((WEB / "assets/game/kit.json").read_text())
        lma_models = {n for p, pk in kit["packs"].items() if p.startswith("lma-") for n in pk["assets"]}
        place_models = {n for n, a in kit["assets"].items() if a.get("place")}

        # All 10 catalog domains (447/447 archetypes) + chars.json figures
        cat_idx = json.loads((WEB / "data/catalog/index.json").read_text())
        cat_models = set()
        total_archs = 0
        for d, info in cat_idx["domains"].items():
            doc = json.loads((WEB / "data/catalog" / info["file"]).read_text())
            for a in doc["archetypes"]:
                total_archs += 1
                v = a["visual"]
                m = v.get("lod_far") or v.get("model")
                if m:
                    ms = m if isinstance(m, list) else [m]
                    cat_models.update(ms)
                else:
                    c = v.get("chars")
                    self.assertTrue(c, f"{a['id']}: neither model/lod_far nor chars")
                    cat_models.add(f"char_{c}")
        self.assertGreaterEqual(total_archs, 447)

        chars = json.loads((WEB / "assets/game/chars/chars.json").read_text())["characters"]
        char_models = {f"char_{cid}" for cid in chars}

        # (three are out of the traffic until they are built anew, web/js/ext/street/fleet.js: the map meets them nowhere, so the bake has no picture of them)
        streets = {n for n in kit["assets"] if n.startswith("st_")} - {"st_car_mazda_2", "st_car_hyundai_kona", "st_moto_piaggio_liberty"}  # (street/fleet.js: what the traffic is)
        expected = {f"veh_{k}" for k in kinds} | streets | mapped | lma_models | place_models | cat_models | char_models
        missing = sorted(expected - set(idx["models"].keys()))
        self.assertEqual(missing, [], f"missing models in sprites.json (rerun tools/twofive_bake.py): {missing}")

        for name in expected:
            e = idx["models"].get(name)
            self.assertIsNotNone(e, f"{name}: rerun tools/twofive_bake.py")
            self.assertEqual(len(e["cells"]), len(e["paints"]) * e["headings"], name)
            for c in e["cells"]:
                self.assertIsNotNone(c, f"{name}: skipped cell")
                pg = c[6] if len(c) > 6 else 0
                self.assertTrue(0 <= pg < len(sizes), (name, c))
                w, h = sizes[pg]
                self.assertTrue(c[0] >= 0 and c[1] >= 0 and c[0] + c[2] <= w and c[1] + c[3] <= h, (name, c))

        for m in idx.get("mips", []):
            self.assertEqual(len(m["files"]), len(m["sizes"]))
            for f in m["files"]:
                self.assertTrue((TWOFIVE / f).is_file(), f"missing {f}")
            for name, cells in m["cells"].items():
                for c in cells:
                    self.assertIsNotNone(c, f"mip {m['pxPerM']} {name}: skipped cell")
                    pg = c[6] if len(c) > 6 else 0
                    self.assertTrue(0 <= pg < len(m["sizes"]), (m["pxPerM"], name, c))
                    mw, mh = m["sizes"][pg]
                    self.assertTrue(c[0] >= 0 and c[1] >= 0 and c[0] + c[2] <= mw and c[1] + c[3] <= mh, (m["pxPerM"], name, c))


if __name__ == "__main__":
    unittest.main()
