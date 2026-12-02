"""Role-play mode (phase G0): the Worker's account/presence logic and the game math, run in node; wiring checks."""
import json
import pathlib
import re
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


class GameNodeTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_worker(self):
        out = subprocess.run(["node", "worker/worker.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_game_math(self):
        out = subprocess.run(["node", "web/js/ext/game/game.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_look_tiers(self):
        out = subprocess.run(["node", "web/js/ext/game/look/tier.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_cloud_save(self):
        """The end-to-end encrypted cloud save: seal/unseal, wrong PIN, sync between devices (the GameState itself:
        web/js/core/gamestate.test.mjs, run by test_core; the Worker's endpoint: worker.test.mjs)."""
        out = subprocess.run(["node", "web/js/ext/game/cloud.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)


class GameWiring(unittest.TestCase):
    def test_wrangler(self):
        txt = (ROOT / "wrangler.jsonc").read_text()
        body = json.loads(re.sub(r"^\s*//.*$", "", txt, flags=re.M))
        self.assertEqual(body["main"], "worker/index.js")
        self.assertEqual(body["assets"]["run_worker_first"], ["/api/*"])
        classes = {b["class_name"] for b in body["durable_objects"]["bindings"]}
        self.assertEqual(classes, {"Room", "Counter", "Party"})  # Party: G4b co-op parties
        self.assertEqual(classes, {c for m in body["migrations"] for c in m.get("new_sqlite_classes", [])}, "every class has a migration")
        self.assertTrue(any(r.get("custom_domain") for r in body["routes"]))
        self.assertTrue((ROOT / body["d1_databases"][0]["migrations_dir"]).is_dir())
        self.assertTrue(body["triggers"]["crons"], "the daily purge (worker/index.js scheduled)")

    def test_three_licence_and_lazy(self):
        self.assertIn("MIT License", (ROOT / "web/js/vendor/three/LICENSE").read_text())
        idx = (ROOT / "web/js/ext/game/index.js").read_text()
        # the atlas loads only the menu item: three.js and the mode come by dynamic import
        self.assertNotRegex(idx, r'^import .*(three|mode\.js|world\.js)', msg="static import of the heavy parts")
        self.assertIn('import("./mode.js")', idx)

    def test_no_secrets_logged(self):
        for f in ("worker/auth.js", "worker/index.js", "worker/presence.js", "worker/save.js", "web/js/ext/game/cloud.js"):
            for line in (ROOT / f).read_text().splitlines():
                if "console." in line:
                    self.assertNotRegex(line, r"email|pin\b|code\b|token", f"{f}: {line.strip()}")


if __name__ == "__main__":
    unittest.main()
