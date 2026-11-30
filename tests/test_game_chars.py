"""G5a / humans characters and drivable vehicles: web/assets/game/chars/ loads headless through chars.js (feet planted,
seats, wheels, options, crowd tiers: chars.test.mjs), streams in parts of <= 200 kB gz (faces, the lazy face tier,
<= 450 kB; the whole set <= 3.0 MB, never fetched at once), every file / item is documented in
CHARS.md and the only third-party source (MakeHuman, CC0) has its row and licence text."""
import json
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
DIR = ROOT / "web/assets/game/chars"


class GameChars(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_chars_load_and_feet_stay_planted(self):
        out = subprocess.run(["node", "web/js/ext/game/chars.test.mjs"], cwd=ROOT, capture_output=True, text=True, timeout=300)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_manifest_files_budget_and_docs(self):
        man = json.loads((DIR / "chars.json").read_text())
        files = {f["file"] for f in man["files"].values()}
        for f in DIR.glob("*.gl[bt]*"):
            self.assertIn(f.name, files, f"{f.name}: not in chars.json")
        total = 0
        for k, f in man["files"].items():
            n = (DIR / f["file"]).stat().st_size
            self.assertEqual(n, f["bytes"], f["file"])
            total += n if k != "faces" else 0
            self.assertLessEqual(n, 450e3 if k == "faces" else 200e3, f["file"])  # (tools/chars_split.py; DATA_CONTRACTS)
        self.assertLessEqual(total, 3.0e6)  # (was 1.8 MB; owner 2026-11-30 "không cần giới hạn dung lượng" while per-user loading stays lazy: 21 characters for variety, each LOD0 streamed per character on approach; eager and first-entry caps unchanged)
        lod = json.loads((DIR / "tex/lod.json").read_text())
        self.assertLessEqual(total + lod["bytes"]["m"], 3.2e6)
        self.assertLessEqual(total + lod["bytes"]["m"] + lod["bytes"]["f"] + man["files"]["faces"]["bytes"], 3.6e6)
        md = (DIR / "CHARS.md").read_text()
        self.assertIn("No third-party motion data", md)
        self.assertIn("makehumancommunity/makehuman", md)
        self.assertTrue((DIR.parent / "LICENSES/makehuman-CC0-1.0.md").exists())
        self.assertIn(man["source"].split("commit ")[1][:10], md)
        for group in ("characters", "clips", "vehicles", "props", "hair"):
            for name in man[group]:
                self.assertIn(f"`{name}`", md, f"{name}: no row in CHARS.md")
        for c in man["characters"].values():  # aliases and props point at real clips / props
            for a in c["alias"].values():
                self.assertIn(a, man["clips"])
            for p in c["props"]:
                self.assertIn(p, man["props"])
        for v in man["vehicles"].values():
            self.assertIn("seat", v["anchors"])
            for clip in v["seats"].values():
                self.assertIn(clip, man["clips"])


if __name__ == "__main__":
    unittest.main()
