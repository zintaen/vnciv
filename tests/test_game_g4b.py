"""Role-play G4b (co-op parties, room sharding, the "Hỏi thêm" flag; the generation journey was removed 2026-11-30): node
tests of the Worker rules, the flag shipped off, the mode's hooks,
translations."""
import json
import pathlib
import re
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
GAME = ROOT / "web/js/ext/game"
rd = lambda p: json.loads((ROOT / "web/data" / p).read_text())


class G4bNode(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_node(self):
        for f in ("worker/g4b.test.mjs",):
            out = subprocess.run(["node", f], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, f + out.stdout + out.stderr)



class G4bWiring(unittest.TestCase):
    def test_flag_off_and_bindings(self):
        cfg = (ROOT / "wrangler.jsonc").read_text()
        self.assertIn('"ASK_ENABLED": ""', cfg)
        self.assertIn('"class_name": "Party"', cfg)
        self.assertIn('"g4b-party"', cfg)
        self.assertNotRegex(cfg, r"ASK_PROVIDER\"\s*:")
        self.assertIn("PROVIDERS = {}", (ROOT / "worker/ask.js").read_text())

    def test_mode_hooks(self):
        mode = "\n".join(p.read_text() for p in [GAME / "mode.js", *sorted((GAME / "mode").glob("*.js")), *sorted((GAME / "features").glob("*.js"))])  # (mode.js, its split-out parts and its features)
        for hook in ('import("../party.js")', 'import("../ask.js")', "S.party?.trip(o)",
                     "S.party?.welcome(m)", "S.party?.query(id)", "S.party?.detach()"):
            self.assertIn(hook, mode)

    def test_translations(self):
        vi = (ROOT / "web/js/i18n/vi-game4.js").read_text()
        self.assertIn('"vi-game4": game4Dict', (ROOT / "web/js/i18n/vi-more.js").read_text())
        have = set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)":', vi, re.M))
        for f in ("party.js", "ask.js"):
            for k in re.findall(r'\bt\(\s*"((?:[^"\\]|\\.)*)"', (GAME / f).read_text()):
                if k in ("Close", "Code", "Population", "Income", "History", "Loading…", "No connection to the server. Try again."):
                    continue  # translated in earlier dictionaries
                self.assertIn(k, have, f"{f}: {k}")


if __name__ == "__main__":
    unittest.main()
