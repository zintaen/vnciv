"""tools/spare_host.py: the spare host's copy without the vehicles' models."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import spare_host  # noqa: E402


class SpareHost(unittest.TestCase):
    def test_models_come_from_the_store_and_the_limit_holds(self):
        listed = json.loads((ROOT / "data/web-assets.json").read_text())
        man = json.loads((ROOT / "web" / spare_host.DIR / "manifest.json").read_text())
        a, b = list(man["vehicles"].items())[:2]
        with tempfile.TemporaryDirectory() as t:
            d = Path(t) / spare_host.DIR
            d.mkdir(parents=True)

            def fill():
                (d / a[1]["file"]).write_bytes(b"x" * 100)
                (d / "manifest.json").write_text(json.dumps({"vehicles": dict([a, b])}))
            fill()
            spare_host.main(Path(t))
            got = json.loads((d / "manifest.json").read_text())["vehicles"]
            self.assertEqual(got[a[0]]["file"], listed["cdn"] + listed["files"][f"web/{spare_host.DIR}/{a[1]['file']}"]["name"])
            self.assertEqual(got[b[0]]["file"], b[1]["file"])  # (not in the build: left as it is)
            self.assertFalse((d / a[1]["file"]).exists())
            with self.assertRaises(SystemExit):  # nothing left to take out: said, not passed over
                spare_host.main(Path(t))
            fill()
            with self.assertRaises(SystemExit):
                spare_host.main(Path(t), limit=10)

    def test_the_reader_takes_a_whole_address(self):
        src = (ROOT / "web/js/ext/game/vehicles_catalog.js").read_text()
        self.assertIn('new URL(p, new URL("assets/game/vehicles/", E().base))', src)


if __name__ == "__main__":
    unittest.main()
