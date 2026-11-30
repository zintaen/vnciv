"""Ambient sound manifest (web/assets/game/sounds/sounds.json): CC0, sourced, present, within budget, all in the mixer."""
import json
import re
import subprocess
import unittest
from pathlib import Path

D = Path(__file__).resolve().parents[1] / "web/assets/game/sounds"
JS = Path(__file__).resolve().parents[1] / "web/js/ext/game"


class Sounds(unittest.TestCase):
    m = json.loads((D / "sounds.json").read_text())

    def test_each_sound_is_synthesised_or_a_cc0_file_with_source(self):
        for s in self.m["sounds"]:
            self.assertTrue(s["licence"].startswith("CC0"), s["id"])
            if s["source"] == "synthesised":
                self.assertIsNone(s["file"], s["id"])
            else:
                self.assertTrue(s["source_url"].startswith("https://"), s["id"])
                self.assertTrue(s["author"] and s["retrieved"], s["id"])
                self.assertTrue((D / s["file"]).is_file() and (D / s["file_fallback"]).is_file(), s["id"])
                self.assertNotIn("token", s["source_url"], s["id"])
                self.assertRegex(s["source_url"], r"^https://freesound\.org/people/[^/]+/sounds/\d+/$", s["id"])

    def test_budget(self):
        total = sum(p.stat().st_size for p in D.iterdir() if p.suffix in {".ogg", ".opus", ".webm", ".m4a", ".mp3", ".wav"})
        self.assertLessEqual(total, self.m["budget_bytes"])

    def test_documented_and_planned(self):
        md = (D / "SOUNDS.md").read_text()
        plan = (JS / "sound-plan.js").read_text()
        for s in self.m["sounds"]:
            self.assertIn(f"| {s['id']} |", md)
            self.assertRegex(plan, rf"\b{s['id']}\b")
        ids = {s["id"] for s in self.m["sounds"]}
        beds = set(re.findall(r"beds: \{([^}]*)\}", plan)[0].replace("\n", " ").split(","))
        self.assertTrue({b.split(":")[0].strip() for b in beds if b.strip()} <= ids)

    def test_switch(self):
        """3D-5: the sound switch (sound.js) in a fake browser: one source of truth, a restored "on", phone taps, hidden tab."""
        out = subprocess.run(["node", str(JS / "sound.test.mjs")], cwd=JS.parents[3], capture_output=True, text=True, timeout=60)
        self.assertEqual(out.returncode, 0, out.stderr[-2000:])

    def test_atlas_sound_quiet_under_the_game(self):
        """The atlas's ambient sound fades while a view covers the map (the role-play has its own switch)."""
        self.assertIn("!M.paused?.()", (JS.parent / "atmos/sound.js").read_text())


if __name__ == "__main__":
    unittest.main()
