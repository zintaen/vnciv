"""No regress check reads a state that fills asynchronously after a fixed wait: a ("wait", N ≥ 500) right before a
("save") or the expect is a race CI's slower runners lose (batch E: the data hub's almanac= rewrite read after 600 ms,
the coast's shore chunks after 1.5 s; both passed locally). Wait on the condition instead: ("until", <expr>, cap). A
wait that is a window on purpose (frames counted over it, nothing may happen in it, a teardown whose errors the check
catches) carries its reason as a third element: ("wait", N, "why"). A "js" step that records state (window.__x = …) is a read
too (060's advisor link and 070's dock, read after a fixed 2.5 s)."""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from regress.runner import checks  # noqa: E402

LONG = 500
RECORDS = re.compile(r"\b(?:window\.)?__\w+\s*=(?!=)")  # (a js step that keeps a value for the expect)


def bare_waits(c):
    """The steps of check c that are a wait of ≥ LONG ms with no reason, just before a save or the expect."""
    st = c.get("steps", [])
    return [i for i, s in enumerate(st) if s[0] == "wait" and s[1] >= LONG and len(s) < 3
            and (i + 1 == len(st) or st[i + 1][0] == "save" or (st[i + 1][0] == "js" and RECORDS.search(str(st[i + 1][1]))))]


def unwaited_hash(c):
    """The reads of location.hash (a save, or the expect) right after an until that does not wait on the hash: the address
    bar is rewritten a beat after the state it follows (batch G: Esc left journey=mekong in the hash after the mode
    closed), so an until on the state alone races the read."""
    st, out = c.get("steps", []), []
    for i, s in enumerate(st + [("expect", c.get("expect", ""))]):
        if s[0] in ("save", "expect") and "location.hash" in str(s[-1]) and i and st[i - 1][0] == "until" and "location.hash" not in st[i - 1][1]:
            out.append(i)
    return out


class RegressWaits(unittest.TestCase):
    def test_no_hash_read_before_the_hash(self):
        bad = [f"{c['name'][:90]} (step {i})" for c in checks() for i in unwaited_hash(c)]
        self.assertEqual(bad, [], "an until before a read of location.hash waits for the hash too")
        self.assertEqual(unwaited_hash({"steps": [("until", "__app.mode===null")], "expect": "!location.hash.includes('j=')"}), [1])
        self.assertEqual(unwaited_hash({"steps": [("until", "!location.hash.includes('j=')")], "expect": "!location.hash.includes('j=')"}), [])

    def test_no_fixed_wait_before_a_read(self):
        bad = [f"{c['name'][:90]} (step {i}: {c['steps'][i - 1][0] if i else 'start'} then wait {c['steps'][i][1]})" for c in checks() for i in bare_waits(c)]
        self.assertEqual(bad, [], "wait on the condition, ('until', expr, cap), or give the wait its reason, ('wait', N, 'why')")

    def test_the_lint_sees_one(self):
        self.assertEqual(bare_waits({"steps": [("js", "x()"), ("wait", 600)]}), [1])
        self.assertEqual(bare_waits({"steps": [("wait", 800), ("save", "a", "1"), ("wait", 300)]}), [0])
        self.assertEqual(bare_waits({"steps": [("wait", 800, "a frame window"), ("until", "y")]}), [])
        self.assertEqual(bare_waits({"steps": [("wait", 900), ("js", "window.__h = location.hash")]}), [0])
        self.assertEqual(bare_waits({"steps": [("wait", 900), ("js", "history.back()"), ("until", "__a === 1")]}), [])


if __name__ == "__main__":
    unittest.main()
