"""tools/house_loss.py --named: a named house is accepted once and only with no less floor than named."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import house_loss as H  # noqa: E402


class NamedHouses(unittest.TestCase):
    def test_named_houses_are_accepted_once_and_no_worse(self):
        listed = H.named("square (3, 4) house at -90.3, -191.7 m: gone (0% of the floor left)\nsquare (3, 4) house at 5.0, 5.0 m: cut (71% of the floor left)\n")
        self.assertFalse(H.accepted(listed, (3, 5), -90.3, -191.7, 0.0))  # (another square)
        self.assertFalse(H.accepted(listed, (3, 4), 5.0, 5.0, 0.3))  # (named as cut, now worse)
        self.assertTrue(H.accepted(listed, (3, 4), 5.5, 5.0, 0.8))
        self.assertTrue(H.accepted(listed, (3, 4), -90.3, -191.7, 0.0))
        self.assertFalse(H.accepted(listed, (3, 4), -90.3, -191.7, 0.0))  # (one name, one house)
