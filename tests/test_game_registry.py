"""The role-play's seams (web/js/ext/game/registry.js, tools/registry.py): world systems, tile systems and feature hooks
are files in their folder, loaded by a generated list. A new one needs no edit to a shared file."""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import registry  # noqa: E402


class Registry(unittest.TestCase):
    def test_lists_current(self):
        """The committed lists are what tools/registry.py writes (run it after adding a module or a merge)."""
        self.assertEqual(registry.main(check=True), [], "run python3 tools/registry.py")

    def test_fixture_module_needs_no_shared_edit(self):
        """A fixture system dropped into a copy of the folders is in the regenerated list; nothing else changes."""
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            for f in registry.FOLDERS:
                shutil.copytree(ROOT / f, tmp / f)
            before = {f: (tmp / f / "index.js").read_text() for f in registry.FOLDERS}
            (tmp / registry.FOLDERS[0] / "zz_fixture.js").write_text('import { register } from "../registry.js";\nregister("scene", { id: "fixture", order: 999, build: () => null });\n')
            self.assertEqual(registry.main(root=tmp), [registry.FOLDERS[0]])
            after = (tmp / registry.FOLDERS[0] / "index.js").read_text()
            self.assertEqual(after, before[registry.FOLDERS[0]] + 'import "./zz_fixture.js";\n')
            for f in registry.FOLDERS[1:]:
                self.assertEqual((tmp / f / "index.js").read_text(), before[f])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_registry_node(self):
        out = subprocess.run(["node", "web/js/ext/game/registry.test.mjs"], cwd=ROOT, capture_output=True, text=True, timeout=60)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
