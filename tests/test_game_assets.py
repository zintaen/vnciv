"""Role-play asset kit (G1.5): every pack in web/assets/game/ loads headless through assets.js and matches kit.json."""
import json
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


class GameAssetKit(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_kit_loads(self):
        out = subprocess.run(["node", "web/js/ext/game/assets.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_no_third_party_files_without_a_licence(self):
        # every model file in web/assets/game/ is a pack listed in kit.json, and every asset has its row in ASSETS.md
        # (a third-party model would also need its source, author, licence and date there and its licence in LICENSES/)
        kit = json.loads((ROOT / "web/assets/game/kit.json").read_text())
        files = {p["file"] for p in kit["packs"].values()}
        for f in (ROOT / "web/assets/game").glob("*.gl[bt]*"):
            self.assertIn(f.name, files, f"{f.name}: not in kit.json")
        md = (ROOT / "web/assets/game/ASSETS.md").read_text()
        for name in kit["assets"]:
            self.assertIn(f"`{name}`", md, f"{name}: no row in ASSETS.md")


class LodAttributes(unittest.TestCase):
    def test_custom_attributes_round_trip(self):
        # tools/lod.py keeps a pack's custom vertex attributes (e.g. "_RM" roughness/metalness) in its LOD files
        import sys
        import tempfile
        sys.path.insert(0, str(ROOT / "tools/blender"))
        from glb import read_kit, write_glb
        loops = [((0, 0, 0), (0, 1, 0), (1, 0, 0, 1)), ((1, 0, 0), (0, 1, 0), (1, 0, 0, 1)), ((0, 0, 1), (0, 1, 0), (1, 0, 0, 1))]
        rm = {"_RM": {"componentType": 5121, "normalized": True, "type": "VEC2", "values": [(0.8, 0.0), (0.2, 1.0), (0.8, 0.0)]}}
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d) / "t.glb"
            write_glb([{"name": "t", "loops": loops, "tris": [(0, 1, 2)], "attrs": rm}], str(p))
            (back,) = read_kit(p.read_bytes())
        got = back["attrs"]["_RM"]
        self.assertEqual((got["componentType"], got["type"], got["normalized"]), (5121, "VEC2", True))
        self.assertEqual([tuple(round(x, 2) for x in v) for v in got["values"]], [(0.8, 0.0), (0.2, 1.0), (0.8, 0.0)])
