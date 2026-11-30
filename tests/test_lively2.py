"""Phase H lively2: storm alert only with an active storm, time-lapse sound synthesised, lightning threshold stated."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "web/js/ext"


class Lively2(unittest.TestCase):
    def test_storm_alert_needs_a_storm(self):
        src = (JS / "now/index.js").read_text()
        self.assertIn("alert.hidden = !list.length", src)  # no storm in storms.json: no chip
        self.assertIn('l.status === "ok" && !l.stale ? l.pts : []', src)  # no file / offline / outdated file: no chip

    def test_timelapse_sound_is_synthesised(self):
        src = "\n".join(p.read_text() for p in (JS / "timelapse").glob("*.js"))
        self.assertNotRegex(src, r"\.(mp3|ogg|wav|m4a)\b")
        self.assertIn("createOscillator", src)
        self.assertIn("app.atmos?.sound?.on", src)  # muted unless the sound setting is on

    def test_lightning_rule(self):
        geo = (JS / "atmos/geo.js").read_text()
        self.assertRegex(geo, r"export const LIGHTNING_MM = 10;")
        vi = (ROOT / "web/js/i18n/vi-atmos.js").read_text()
        self.assertIn("minh họa", vi)  # labelled illustrative
        self.assertTrue(re.search(r'"Wind flow": "Gió"', vi))


if __name__ == "__main__":
    unittest.main()
