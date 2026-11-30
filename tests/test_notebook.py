"""📔 Sổ tay của tôi (ext/notebook): node tests of its pure parts, and the rules it must keep (one opener per surface,
personal data on-device only, documented in the privacy page)."""
import pathlib
import re
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
NB = ROOT / "web/js/ext/notebook"


class NotebookNode(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        out = subprocess.run(["node", "web/js/ext/notebook/notebook.test.mjs"], cwd=ROOT, capture_output=True, text=True, timeout=300)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


class NotebookRules(unittest.TestCase):
    def test_one_opener_per_surface(self):
        js = "\n".join(p.read_text(encoding="utf-8") for p in ROOT.joinpath("web/js").rglob("*.js") if "vendor" not in p.parts)
        self.assertEqual(len(re.findall(r'opens: "notebook"', js)), 1, "the ⋯ entry")
        self.assertEqual(len(re.findall(r'data-opens="notebook"', js)), 1, "the game's 📔")
        self.assertNotIn('data-opens="game-journal"', js)

    def test_nothing_uploaded(self):
        src = "\n".join(p.read_text(encoding="utf-8") for p in NB.glob("*.js") if not p.name.endswith(".test.mjs"))
        src += (ROOT / "web/js/ext/game/myphotos.js").read_text(encoding="utf-8")
        for bad in ("method: \"POST\"", "sendBeacon", "XMLHttpRequest", "/api/"):
            self.assertNotIn(bad, src)
        # the only fetches: the site's own data files (and a data: URL on import)
        for m in re.findall(r"fetch\(([^)]*)\)", src):
            self.assertTrue("data/" in m or m.strip() == "src", m)

    def test_privacy_documented(self):
        doc = (ROOT / "PRIVACY.md").read_text(encoding="utf-8")
        for k in ("vnciv-notebook", "IndexedDB", "EXIF", "#pc=", "Delete all"):
            self.assertIn(k, doc)


if __name__ == "__main__":
    unittest.main()
