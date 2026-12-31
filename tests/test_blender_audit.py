"""Tests for offline Blender expert skills, headless mesh/rig audit gate, and upgraded trees pack."""
import ast
import json
import re
import math
import pathlib
import random
import shutil
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
SKILLS_DIR = ROOT / ".agents/skills"
BLENDER = shutil.which("blender") or ("/opt/homebrew/bin/blender" if pathlib.Path("/opt/homebrew/bin/blender").exists() else None)

EXPECTED_BLENDER_SKILLS = (
    "scenario-blender-expert",
    "scenario-blender-animation",
    "scenario-blender-export",
    "scenario-blender-geometry-nodes",
    "scenario-blender-grease-pencil",
    "scenario-blender-hair",
    "scenario-blender-hard-surface",
    "scenario-blender-lighting-rendering",
    "scenario-blender-previs-storyboard",
    "scenario-blender-retopology",
    "scenario-blender-rigging",
    "scenario-blender-sculpting",
    "scenario-blender-texturing-shading",
    "scenario-blender-uv-baking",
)


def _load_foliage_math():
    """Extract pure-Python branching helpers from vnkit_c_foliage.py without requiring bpy."""
    src_path = ROOT / "tools/blender/vnkit_c_foliage.py"
    tree = ast.parse(src_path.read_text(encoding="utf-8"), filename=str(src_path))
    wanted = {"F_v", "F_s", "F_n", "F_x", "F_pipe_radii", "F_curved_pts"}
    body = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in wanted]
    mod = ast.Module(body=body, type_ignores=[])
    ast.fix_missing_locations(mod)
    ns = {"F_sqrt": math.sqrt, "F_sin": math.sin, "F_cos": math.cos, "F_UP": (0.0, 1.0, 0.0)}
    exec(compile(mod, str(src_path), "exec"), ns)  # noqa: S102
    return ns


class OfflineBlenderSkillsTest(unittest.TestCase):
    def test_offline_blender_skills_installed(self):
        for skill in EXPECTED_BLENDER_SKILLS:
            sdir = SKILLS_DIR / skill
            self.assertTrue(sdir.is_dir(), f"missing skill dir: {skill}")
            sfile = sdir / "SKILL.md"
            self.assertTrue(sfile.is_file() and sfile.stat().st_size > 200, f"missing/empty SKILL.md: {skill}")
        self.assertFalse((SKILLS_DIR / "scenario-blender-blockout").exists(), "MCP-only blockout skill must be excluded")
        lic = SKILLS_DIR / "scenario-blender-expert/LICENSE"
        self.assertTrue(lic.is_file())
        self.assertIn("MIT License", lic.read_text(encoding="utf-8"))
        for rel in (
            "scenario-blender-expert/scripts/bx_audit.py",
            "scenario-blender-expert/scripts/bx_review.py",
            "scenario-blender-rigging/scripts/bx_rig.py",
        ):
            self.assertTrue((SKILLS_DIR / rel).is_file(), f"missing helper script: {rel}")


class TreesBranchingTest(unittest.TestCase):
    def test_trees_pack_budget_and_branch_richness(self):
        kit = json.loads((ROOT / "web/assets/game/kit.json").read_text(encoding="utf-8"))
        lod = json.loads((ROOT / "web/assets/game/lod.json").read_text(encoding="utf-8"))
        pack_doc = json.loads((ROOT / "web/assets/game/packs/trees.json").read_text(encoding="utf-8"))

        trees_gz = ROOT / "web/assets/game/trees.glb.gz"
        self.assertTrue(trees_gz.is_file())
        self.assertLess(trees_gz.stat().st_size, 240 * 1024, "trees.glb.gz (its leaves are bent sprays of true size, no big flat cards)")

        bang = kit["assets"]["tree_bang"]
        self.assertEqual(bang["pack"], "trees")
        self.assertGreaterEqual(bang["tris"], 1500)
        self.assertLessEqual(bang["tris"], 4000)
        self.assertGreaterEqual(bang["size"][1], 9.0)
        self.assertLessEqual(bang["size"][1], 12.0)

        for name in kit["packs"]["trees"]["assets"]:
            self.assertIn("life", pack_doc["assets"][re.sub(r"_s\d$", "", name)], f"missing life metadata on {name}")
            self.assertIn(name, lod["assets"], f"missing lod entry on {name}")
            self.assertGreaterEqual(len(lod["assets"][name]["lods"]), 3)
            if name != "palm_royal":
                self.assertIn("impostor", lod["assets"][name], f"missing impostor on {name}")

    def test_branching_math_helpers(self):
        ns = _load_foliage_math()
        F_pipe_radii = ns["F_pipe_radii"]
        F_curved_pts = ns["F_curved_pts"]

        radii = F_pipe_radii(0.25, [1.0, 0.58], exp=2.3)
        self.assertEqual(len(radii), 2)
        self.assertTrue(all(0.0 < r < 0.25 for r in radii))
        self.assertGreater(radii[0], radii[1])
        self.assertAlmostEqual(sum(r ** 2.3 for r in radii), 0.25 ** 2.3, places=7)
        self.assertEqual(F_pipe_radii(0.0, [1.0, 1.0]), [])
        self.assertEqual(F_pipe_radii(0.2, []), [])

        pts1 = F_curved_pts((0.0, 3.5, 0.0), (4.0, 3.8, 0.5), arch=-0.2, lift=0.35, bend=0.15, steps=4, rnd=random.Random(7))
        pts2 = F_curved_pts((0.0, 3.5, 0.0), (4.0, 3.8, 0.5), arch=-0.2, lift=0.35, bend=0.15, steps=4, rnd=random.Random(7))
        self.assertEqual(pts1, pts2)
        self.assertEqual(len(pts1), 5)
        self.assertEqual(pts1[0], (0.0, 3.5, 0.0))
        self.assertAlmostEqual(pts1[-1][0], 4.0, places=6)
        self.assertAlmostEqual(pts1[-1][1], 3.8 + 0.35, places=6)
        self.assertAlmostEqual(pts1[-1][2], 0.5, places=6)
        for p in pts1:
            self.assertTrue(all(math.isfinite(c) for c in p))


@unittest.skipUnless(BLENDER, "blender not installed")
class HeadlessBlenderAuditTest(unittest.TestCase):
    def _run_audit(self, *extra_args):
        with tempfile.TemporaryDirectory() as td:
            out_json = pathlib.Path(td) / "report.json"
            cmd = [
                BLENDER, "-b", "--factory-startup", "--python-exit-code", "1",
                "-P", "tools/blender/audit_kit.py", "--",
                *extra_args, "--strict", "--json", str(out_json),
            ]
            proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=180)
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            return json.loads(out_json.read_text(encoding="utf-8"))

    def test_blender_audit_trees_strict(self):
        kit = []
        for pack, count in (("trees", 5), ("trees4", 6), ("trees5", 6), ("trees6", 6), ("trees7", 6), ("trees8", 9)):  # (a species and its shapes: one pack)
            rep = self._run_audit("--pack", pack)
            self.assertTrue(rep["ok"])
            self.assertEqual(len(rep["kit"]), count)
            kit += rep["kit"]
        for item in kit:
            self.assertTrue(item["ok"], item)
            self.assertEqual(item["non_planar_ngons"], 0, item["name"])
            self.assertEqual(item["zero_area_faces"], 0, item["name"])
            self.assertEqual(item["degenerate_export_tris"], 0, item["name"])
            self.assertEqual(item["bad_normals"], 0, item["name"])
            self.assertEqual(item["loose_verts"], 0, item["name"])
            self.assertEqual(item["loose_edges"], 0, item["name"])

    def test_blender_audit_chars_strict(self):
        rep = self._run_audit("--chars", "man,aodai")
        self.assertTrue(rep["ok"])
        self.assertEqual(len(rep["chars"]), 2)
        for item in rep["chars"]:
            self.assertTrue(item["ok"], item)
            self.assertEqual(item["unweighted"], 0, item["id"])
            self.assertEqual(item["over_4_influences"], 0, item["id"])
            self.assertEqual(item["ngons"], 0, item["id"])
            self.assertEqual(item["zero_area_faces"], 0, item["id"])
            self.assertEqual(item["loose_verts"], 0, item["id"])


if __name__ == "__main__":
    unittest.main()
