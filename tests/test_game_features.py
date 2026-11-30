"""The role-play mode's feature seam (web/js/ext/game/features/*.js, registry.js "feature"): each feature registers its
hooks and mode.js calls them at its call sites, so a new feature is a new file there and no edit to mode.js."""
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "web/js/ext/game"
sys.path.insert(0, str(ROOT / "tools"))
import registry  # noqa: E402

FEATURES = "web/js/ext/game/features"


def called_hooks():
    """The hook names mode.js (and its split-out parts) call."""
    src = "\n".join(p.read_text() for p in [GAME / "mode.js", *sorted((GAME / "mode").glob("*.js"))])
    return set(re.findall(r'this\.(?:hooks|answer)\("(\w+)"', src)) | set(re.findall(r'registered\("feature"\)[^;]*?\bf\.(\w+)', src))


class Features(unittest.TestCase):
    def test_features_use_called_hooks(self):
        """Every key a feature registers is a hook mode.js calls (no dead hook, no hook it would need an edit for)."""
        hooks = called_hooks()
        self.assertTrue({"open", "live", "entered", "exit", "exited", "button", "act", "key", "back", "near"} <= hooks, hooks)
        for f in sorted((ROOT / FEATURES).glob("*.js")):
            if f.name == "index.js":
                continue
            src = f.read_text()
            body = re.search(r'register\("feature", \{(.*)\n\}\);', src, re.S)
            self.assertTrue(body, f.name)
            keys = set(re.findall(r"^\s+(\w+): ", body.group(1), re.M)) | set(re.findall(r'\{\s*(id): "', body.group(1)))
            self.assertLessEqual(keys - {"id", "order"}, hooks, f.name)

    def test_mode_imports_no_feature_module(self):
        """The features' own modules are fetched by their features/*.js wrappers only (lazy: literal dynamic imports)."""
        mode = "\n".join(p.read_text() for p in [GAME / "mode.js", *sorted((GAME / "mode").glob("*.js")), GAME / "live.js", GAME / "index.js"])
        for m in ("play.js", "party.js", "journal.js", "life/index.js", "npc/culture-topics.js", "myphotos.js", "ask.js"):
            self.assertNotIn(f'"./{m}"', mode, m)
            self.assertIn(f'import("../{m}")', "\n".join(p.read_text() for p in (ROOT / FEATURES).glob("*.js")), m)

    def test_fixture_feature_needs_no_shared_edit(self):
        """A fixture feature dropped into a copy of the folder is in the regenerated list; nothing else changes."""
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            for f in registry.FOLDERS:
                shutil.copytree(ROOT / f, tmp / f)
            before = {f: (tmp / f / "index.js").read_text() for f in registry.FOLDERS}
            (tmp / FEATURES / "zz_fixture.js").write_text('import { register } from "../registry.js";\nregister("feature", { id: "fixture", order: 45, open: () => {} });\n')
            self.assertEqual(registry.main(root=tmp), [FEATURES])
            self.assertEqual((tmp / FEATURES / "index.js").read_text(), before[FEATURES] + 'import "./zz_fixture.js";\n')
            for f in registry.FOLDERS:
                if f != FEATURES:
                    self.assertEqual((tmp / f / "index.js").read_text(), before[f])


if __name__ == "__main__":
    unittest.main()
