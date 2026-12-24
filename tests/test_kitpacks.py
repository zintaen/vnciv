"""web/assets/game/packs/<pack>.json are the source of kit.json, lod.json and ASSETS.md (tools/kitpacks.py)."""
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import kitpacks  # noqa: E402

OUT = kitpacks.OUT
REGEN = "run `python tools/kitpacks.py` (or `... explode` after a tool wrote kit.json / lod.json)"


class KitPacks(unittest.TestCase):
    def test_generated_files_match_packs(self):
        kit, lod = kitpacks.gather()
        self.assertEqual(kitpacks.dumps(kit), (OUT / "kit.json").read_text(), "kit.json drifted from packs/: " + REGEN)
        self.assertEqual(kitpacks.dumps(lod), (OUT / "lod.json").read_text(), "lod.json drifted from packs/: " + REGEN)
        with tempfile.TemporaryDirectory() as t:
            shutil.copy(OUT / "ASSETS.md", t)
            kitpacks.write_table(kit, Path(t))
            self.assertEqual((Path(t) / "ASSETS.md").read_text(), (OUT / "ASSETS.md").read_text(), "ASSETS.md drifted: " + REGEN)

    def test_new_pack_is_one_file(self):
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            shutil.copytree(OUT / "packs", t / "packs")
            shutil.copy(OUT / "ASSETS.md", t)
            kit0, lod0 = kitpacks.gather(t)
            entry = {"file": "zz_fixture.glb.gz", "bytes": 1234, "glb_bytes": 2000, "assets": ["zz_asset"]}
            asset = {"pack": "zz_fixture", "size": [1, 1, 1], "tris": 12, "tint": [], "note": "fixture"}
            (t / "packs/zz_fixture.json").write_text(json.dumps(
                {"pack": entry, "assets": {"zz_asset": asset}, "lod": {"zz_asset": {"pack": "zz_fixture", "lods": []}}}))
            kit, lod = kitpacks.gather(t)
            self.assertEqual(kit["packs"]["zz_fixture"], entry)
            self.assertEqual(kit["assets"]["zz_asset"], asset)
            self.assertIn("zz_asset", lod["assets"])
            self.assertEqual(kit["total_bytes"], kit0["total_bytes"] + 1234)
            for k in kit0:  # the rest is unchanged
                if k not in ("packs", "assets", "total_bytes"):
                    self.assertEqual(kit[k], kit0[k])
            self.assertEqual({n: a for n, a in kit["assets"].items() if n != "zz_asset"}, kit0["assets"])
            self.assertEqual({n: a for n, a in lod["assets"].items() if n != "zz_asset"}, lod0["assets"])
            kitpacks.write(kit, lod, t)  # and the generated files regenerate from it
            self.assertIn("zz_asset", (t / "kit.json").read_text())
            self.assertIn("zz_asset", (t / "ASSETS.md").read_text())

    def test_every_asset_in_exactly_one_pack_file(self):
        seen = {}
        for f in (OUT / "packs").glob("*.json"):
            if f.stem == "_index":
                continue
            j = json.loads(f.read_text())
            self.assertEqual(set(j["pack"]["assets"]), set(j["assets"]), f.name)
            for n, a in [*j["assets"].items(), *j["lod"].items()]:
                self.assertEqual(a["pack"], f.stem, f"{n} in {f.name}")
            for n in j["assets"]:
                self.assertNotIn(n, seen, f"{n} in {f.name} and {seen.get(n)}")
                seen[n] = f.name
        self.assertEqual(set(seen), set(json.loads((OUT / "kit.json").read_text())["assets"]))

    def test_composed_models_have_a_far_level_the_maps_can_draw_by_the_thousand(self):
        lod = json.loads((OUT / "lod.json").read_text())["assets"]
        for n in json.loads((ROOT / "tools/compose/specs.json").read_text())["assets"]:
            tris = [q["tris"] for q in lod[n]["lods"]]
            self.assertEqual(len(tris), 4, n)
            self.assertLessEqual(tris[3], 430, f"{n}: tools/compose (FAR); was its pack reduced again by tools/lod.py?")


if __name__ == "__main__":
    unittest.main()
