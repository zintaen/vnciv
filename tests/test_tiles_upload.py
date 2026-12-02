"""tools/tiles_upload.py --promote: the pending archive becomes live and the licence catalog follows it."""
import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from pipeline import licences
from pipeline.fetch import ROOT

spec = importlib.util.spec_from_file_location("tiles_upload", ROOT / "tools" / "tiles_upload.py")
TU = importlib.util.module_from_spec(spec)
spec.loader.exec_module(TU)
MAN = ROOT / "web" / "data" / "game" / "streets.json"


class Promote(unittest.TestCase):
    def test_promote_leaves_the_licence_catalog_current(self):
        man = json.loads(MAN.read_text())
        pend = man.get("pending") or {**man, "sources": [s for s in man["sources"] if s != "game_google_buildings"] + ["game_google_buildings"]}  # (once promoted, no pending: a pretend one, the Google source last and once)
        with tempfile.TemporaryDirectory() as d:
            web = Path(d) / "data"
            (web / "game").mkdir(parents=True)
            shutil.copy(MAN, web / "game" / "streets.json")
            (web / "data-licences.json").write_text(json.dumps(licences.build(web)))  # (the catalog before the switch)
            TU.promote(web / "game" / "streets.json", pend, web)
            live = json.loads((web / "game" / "streets.json").read_text())
            cat = json.loads((web / "data-licences.json").read_text())
            self.assertEqual(live["archive"], pend["archive"])
            self.assertNotIn("pending", live)
            self.assertEqual(cat, json.loads(json.dumps(licences.build(web))), "the catalog is rebuilt after the switch")
            self.assertEqual(cat["files"]["game/streets.json"]["sources"], pend["sources"])
            self.assertIn("Google", cat["files"]["game/streets.json"]["attribution"])


if __name__ == "__main__":
    unittest.main()
