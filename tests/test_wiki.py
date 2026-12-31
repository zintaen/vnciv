"""The rules wiki (pipeline/wiki.py): every value it names is still in the game, and a value that is gone is noticed."""
import json
import unittest

from pipeline import wiki


class Wiki(unittest.TestCase):
    def test_nothing_is_missing(self):
        b = wiki.build()
        json.dumps(b, allow_nan=False)  # (a browser reads no infinity)
        self.assertEqual(b["errors"], [])
        self.assertTrue(all(t["count"] for t in b["topics"]), [t["id"] for t in b["topics"] if not t["count"]])
        self.assertEqual(b["technical"]["total"], b["technical"]["listed"] + sum(f["count"] for f in b["technical"]["files"]))
        json.dumps(b, allow_nan=False)

    def test_values_are_the_files_own(self):
        phys = json.loads((wiki.ROOT / "web/data/game/physics.json").read_text())
        self.assertEqual(wiki.look("web/data/game/physics.json#rewind.speed")["value"], phys["rewind"]["speed"]["v"])
        self.assertEqual(wiki.look("web/data/game/physics.json#rewind.speed")["max"], phys["rewind"]["speed"]["max"])
        # a table over several lines, one constant among others on a line, arithmetic, a frozen list
        for ref, line in (("web/js/core/graph.js#LIMITS.urban.dual", "urban"), ("web/js/ext/game/live.js#RUN", "RUN = "), ("web/js/core/graph.js#NARROW_V", "NARROW_V = "), ("web/js/ext/game/social/combat.js#MELEE_MOVES[1].dmg", "hook")):
            o = wiki.look(ref)
            self.assertIsInstance(o["value"], (int, float), ref)
            self.assertIn(line, (wiki.ROOT / o["src"]).read_text().split("\n")[o["line"] - 1], ref)

    def test_a_lost_value_is_noticed(self):
        for ref in ("web/js/ext/game/live.js#NO_SUCH", "web/data/game/physics.json#rewind.no_such", "web/js/gone.js#A", "web/js/core/graph.js#LIMITS.moon", "web/js/ext/game/live.js#~no such (line)"):
            errors = []
            self.assertIsNone(wiki._val(["x", ref], errors, "t"))
            self.assertEqual(len(errors), 1, ref)

    def test_vietnamese_numbers(self):
        self.assertEqual([wiki.shown(x) for x in (1234.5, 0.03 * 100, 7850, 0.003, [1, None], float("inf"))], ["1.234,5", "3", "7.850", "0,003", "1 / không", "không giới hạn"])


if __name__ == "__main__":
    unittest.main()
