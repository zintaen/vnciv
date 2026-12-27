"""The street's physics (web/js/ext/game/physics): every value inside its allowed range."""

import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class Physics(unittest.TestCase):
    def test_values(self):
        seen = 0

        def walk(o, at):
            nonlocal seen
            if isinstance(o, dict) and "v" in o:
                seen += 1
                self.assertTrue(o.get("src"), f"{at}: no source")
                if isinstance(o["v"], (int, float)) and not isinstance(o["v"], bool):
                    self.assertLessEqual(o["min"], o["v"], at)
                    self.assertLessEqual(o["v"], o["max"], at)
                    self.assertIn("unit", o, at)
            elif isinstance(o, dict):
                for k, v in o.items():
                    walk(v, f"{at}.{k}")

        walk(json.loads((ROOT / "web/data/game/physics.json").read_text(encoding="utf-8")), "physics")
        self.assertGreater(seen, 15)


if __name__ == "__main__":
    unittest.main()
