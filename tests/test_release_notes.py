"""Owner's rule, 2026-12-30: every release has its notes, docs/releases/<number>.md."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).parent.parent


class ReleaseNotes(unittest.TestCase):
    def test_this_release_has_notes(self):
        number = re.search(r'RELEASE = "([^"]+)"', (ROOT / "web/js/app/version.js").read_text())[1]
        notes = ROOT / f"docs/releases/{number}.md"
        self.assertTrue(notes.is_file(), f"no release without notes: write {notes.relative_to(ROOT)}")
        text = notes.read_text()
        self.assertIn(number, text.splitlines()[0])
        self.assertIn("**Có gì mới**", text)


if __name__ == "__main__":
    unittest.main()
