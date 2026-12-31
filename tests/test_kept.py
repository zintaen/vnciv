"""pipeline/kept.py: the last count at once, a new one behind it, and never an old one after a write of our own."""
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from pipeline import kept


def until(f):
    end = time.time() + 10
    while not f() and time.time() < end:
        time.sleep(0.01)
    return f()


class Keeps(unittest.TestCase):
    def setUp(self):
        self.enterContext(mock.patch.object(kept, "LATER", 0))
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.d = Path(d.name)
        self.n, self.go = 0, threading.Event()
        self.go.set()

    def make(self):
        self.go.wait(10)
        self.n += 1
        return {"n": self.n}

    def test_answers_at_once_and_counts_behind(self):
        k = kept.Kept(self.make)
        self.assertEqual(k.get(), {"n": 1})
        self.go.clear()  # (a count that takes long)
        self.assertEqual([k.get(), k.get()], [{"n": 1}] * 2)
        self.go.set()
        self.assertTrue(until(lambda: k.value == {"n": 2}))
        self.assertEqual(self.n, 2)  # (two questions, one count)

    def test_counts_only_what_changed(self):
        f = self.d / "in/a.txt"
        f.parent.mkdir()
        f.write_text("1")
        k = kept.Kept(self.make, lambda: kept.stamp(self.d / "in", self.d / "not there"))
        k.get()
        k.get()
        self.assertTrue(until(lambda: not k.busy.locked()))
        self.assertEqual(self.n, 1)
        f.write_text("22")
        k.get()
        self.assertTrue(until(lambda: k.value == {"n": 2}))

    def test_waits_after_a_write_of_our_own(self):
        k = kept.Kept(self.make)
        k.get()
        k.old = True
        self.assertEqual(k.get(), {"n": 2})

    def test_stays_for_the_next_start_unless_counted_otherwise(self):
        f, code = self.d / "k.json", self.d / "code.py"
        code.write_text("a")
        kept.Kept(self.make, lambda: 1, f, (code,)).get()
        self.assertEqual(kept.Kept(self.make, lambda: 1, f, (code,)).get(), {"n": 1})
        code.write_text("b")
        self.assertEqual(kept.Kept(self.make, lambda: 1, f, (code,)).get(), {"n": 2})
        f.write_text("[broken")
        self.assertEqual(kept.Kept(self.make, lambda: 1, f, (code,)).get(), {"n": 3})
        self.assertEqual(json.loads(f.read_text())["value"], {"n": 3})

    def test_an_error_is_told_and_the_last_count_stays(self):
        def bad():
            raise ValueError("x")
        with self.assertRaises(ValueError):
            kept.Kept(bad).get()
        k = kept.Kept(self.make)
        k.get()
        k.make = bad
        k.get()
        self.assertTrue(until(lambda: k.old and not k.busy.locked()))
        self.assertEqual(k.value, {"n": 1})
        self.assertRaises(ValueError, k.get)


if __name__ == "__main__":
    unittest.main()
