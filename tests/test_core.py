"""World core (phase S): the core modules stay pure (their node tests run in test_node.py)."""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


class CoreNodeTests(unittest.TestCase):
    # the node self-tests of core/** run in test_node.py with every other *.test.mjs

    def test_pure(self):
        """The core modules run in node and in both views: no DOM, no three.js, no unseeded randomness."""
        for p in (ROOT / "web/js/core").rglob("*.js"):
            if p.name.endswith(".test.mjs") or p.name in ("signs.js", "markings.js", "build_level.js"):  # (the painters of the road signs, the markings and the building level draw on canvases)
                continue
            s = p.read_text()
            for bad in ("document.", "window.", "vendor/three", "Math.random", "../ext/game/"):
                self.assertNotIn(bad, s, f"{p.name}: {bad}")


if __name__ == "__main__":
    unittest.main()
