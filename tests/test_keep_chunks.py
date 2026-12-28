"""tools/keep_chunks.py: the live build's chunks go along, one build back and no more."""
import tempfile
import unittest
from pathlib import Path

from tools.keep_chunks import keep

B = "https://x.test/"
SITE = {
    "": '<link rel="modulepreload" href="js/chunks/chunk-A1.js"><script type="module" src="js/main.js"></script>',
    "travel": '<script type="module" src="js/travel.js"></script>',
    "js/main.js": 'import{a}from"./chunks/chunk-A1.js";const x=()=>import("./ext/game/index.js"),s="https://else.test/js/chunks/no.js";',
    "js/travel.js": 'import"./chunks/mode-B2.js"',
    "js/ext/game/index.js": 'import("../../chunks/mode-B2.js")',
    "js/chunks/chunk-A1.js": 'export const a=1,list=["./advisors/index.js"]',  # (a name in a list is no import)
    "js/chunks/mode-B2.js": 'import("./late.module-C3.js");import("./gone-D4.js")',
    "js/chunks/late.module-C3.js": "late",
    "js/chunks/older-Z9.js": "kept by the last deploy: nobody live names it",
}


class KeepChunks(unittest.TestCase):
    def test_one_build_back(self):
        def fetch(u):
            return SITE[u.removeprefix(B)].encode()
        with tempfile.TemporaryDirectory() as d:
            c = Path(d) / "js/chunks"
            c.mkdir(parents=True)
            (c / "chunk-A1.js").write_text("the new build's own")
            n, size, bad = keep(B, d, fetch, 2)
            self.assertEqual({p.name for p in c.iterdir()}, {"chunk-A1.js", "mode-B2.js", "late.module-C3.js"})
            self.assertEqual((c / "chunk-A1.js").read_text(), "the new build's own")
            self.assertEqual([p.name for p in Path(d).rglob("*") if p.name in ("main.js", "index.js")], [], "only chunks")
            self.assertEqual((n, len(bad)), (2, 1))
            self.assertIn("gone-D4.js", bad[0])

    def test_the_deploy_uses_it(self):
        y = (Path(__file__).parent.parent / ".github/workflows/pages.yml").read_text()
        self.assertLess(y.index("tools/smoke_built.py dist"), y.index("tools/keep_chunks.py https://atlasvn.online/ dist"))
        self.assertLess(y.index("tools/keep_chunks.py https://atlasvn.online/ dist"), y.index("wrangler@4.169.0 deploy"))


if __name__ == "__main__":
    unittest.main()
