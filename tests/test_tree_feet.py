"""No tree of a street stands on a forest giant's foot (the owner: the white paint looks like a plant pot): tools/tree_feet.py."""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import tree_feet  # noqa: E402


class Feet(unittest.TestCase):
    def test_street_species(self):
        rows, along = tree_feet.feet(), tree_feet.street()
        self.assertLessEqual({"tree_dau", "tree_sao", "tree_bang", "tree_sau", "tree_me"}, along)
        self.assertLessEqual(along, set(rows), "a street species without a model")
        self.assertEqual(tree_feet.needs_street_form(rows, along), [])

    def test_the_game_knows_each_trunk(self):
        """Number plate, white paint and collision take a trunk's radius from KIT_TRUNK (world/tree_numbers.js): the model's own at 1.3 m."""
        src = (ROOT / "web/js/ext/game/world/tree_numbers.js").read_text(encoding="utf-8")
        said = {n: float(r) for n, r in re.findall(r"(\w+): ([\d.]+)", src[src.index("const KIT_TRUNK"):src.index("const PROC_TRUNK")])}
        rows = tree_feet.feet()
        along = {n for n in rows if re.sub(r"_s\d$", "", n) in tree_feet.street()}
        self.assertEqual(along - set(said), set())
        self.assertEqual({n: (said[n], round(rows[n][2], 2)) for n in along if abs(said[n] - rows[n][2]) > 0.05 + 0.1 * rows[n][2]}, {})

    def test_it_sees_a_pot(self):
        self.assertEqual(tree_feet.needs_street_form({"tree_x": (1.2, 0.9, 0.6), "tree_y": (0.4, 0.33, 0.3), "tree_far": (3, 3, 1)}, {"tree_x", "tree_y"}), ["tree_x"])


if __name__ == "__main__":
    unittest.main()
