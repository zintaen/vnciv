import json
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


class Ahead(unittest.TestCase):
    def test_every_file_is_there(self):
        """tools/ahead.py's list names files of this tree; the packs on the CDN are listed in kit.json, not in git."""
        doc = json.loads((WEB / "data/game/ahead.json").read_text())
        L, Q = doc["files"], doc["files"][:doc["quiet"]]
        self.assertGreater(len(L), 20)
        self.assertEqual([u for u in L if not (WEB / u).exists() and "assets/game/" not in u], [])
        # what everybody fetches who rests over a city, whether he ever goes down or not: 5 MB at most
        # (tools/ahead.py counts them where the packs are; here those in git)
        self.assertGreater(len(Q), 20)
        self.assertLessEqual(sum((WEB / u).stat().st_size for u in Q if (WEB / u).exists()), 5e6)
