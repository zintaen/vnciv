import json
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


class Ahead(unittest.TestCase):
    def test_every_file_is_there(self):
        """tools/ahead.py's list names files of this tree; the packs on the CDN are listed in kit.json, not in git."""
        L = json.loads((WEB / "data/game/ahead.json").read_text())["files"]
        self.assertGreater(len(L), 20)
        self.assertEqual([u for u in L if not (WEB / u).exists() and "assets/game/" not in u], [])
