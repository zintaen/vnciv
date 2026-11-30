"""The seams (docs/ARCHITECTURE.md "Seams"): adding a feature, a dictionary, a regress check or a budget means adding its
own file; no shared file is edited. Each test adds a fixture the way a new stream would and checks it is picked up."""
import importlib.util
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import regen  # noqa: E402


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class ExtSeam(unittest.TestCase):
    def test_committed_list_is_generated(self):
        before = (ROOT / "web/js/ext/list.js").read_text()
        with tempfile.TemporaryDirectory() as tmp:
            ext = Path(tmp) / "ext"
            shutil.copytree(ROOT / "web/js/ext", ext, ignore=lambda d, n: [x for x in n if x not in ("index.js", "manifest.json") and "." in x])
            self.assertEqual(regen.ext_list(ext), before, "web/js/ext/list.js is stale: run tools/regen.py")
        self.assertNotIn("./basemap/index.js", (ROOT / "web/js/ext/index.js").read_text(), "ext/index.js holds no module list")

    def test_new_feature_is_one_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            ext = Path(tmp)
            for name, m in {"a": {"order": 10}, "c": {"order": 30, "late": "[#&]c="}, "fixture": {"order": 20}}.items():
                (ext / name).mkdir()
                (ext / name / "index.js").write_text("export function install() {}\n")
                (ext / name / "manifest.json").write_text(json.dumps(m))
            text = regen.ext_list(ext)
            self.assertIn('MODULES = ["./a/index.js", "./fixture/index.js", "./c/index.js"]', text)
            self.assertIn('"./c/index.js": /[#&]c=/', text)
            (ext / "nomanifest").mkdir()
            (ext / "nomanifest" / "index.js").write_text("")
            with self.assertRaises(SystemExit):
                regen.ext_list(ext)


if __name__ == "__main__":
    unittest.main()
