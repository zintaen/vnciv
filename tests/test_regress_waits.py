"""No regress check reads a state that fills asynchronously after a fixed wait: a ("wait", N ≥ 500) right before a
("save") or the expect is a race CI's slower runners lose (batch E: the data hub's almanac= rewrite read after 600 ms,
the coast's shore chunks after 1.5 s; both passed locally). Wait on the condition instead: ("until", <expr>, cap). A
wait that is a window on purpose (frames counted over it, nothing may happen in it, a teardown whose errors the check
catches) carries its reason as a third element: ("wait", N, "why"). A "js" step that records state (window.__x = …) is a read
too (060's advisor link and 070's dock, read after a fixed 2.5 s).

A stepping loop draws only the frames it reads: a for/while body that steps the game (.update() and draws on every
step (.render() not under an if) cost ~1 s a frame on CI's software GL and ran shards past their limit (260/261/262
before 2b6689e3). Step game time every step, draw the last ~12 or every Nth (if (i >= n - 12) G.render()); a loop
that must draw every step says why in it: /* (draws every step: why) */. The same cost hides in a 3D script that polls
against the wall clock (for (t0 = Date.now(); !f() && Date.now() - t0 < ms;) await …) without stepping the game: the
page's own frames drive what it waits on, at ~1 s a frame on CI (270/271 before b057a691: one street tile in 150 s).
Step game time in the poll (window blurred, G.update at 30 Hz, a yield every few steps), or say why right before or
after the loop: /* (wall clock: why) */."""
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


LOOP = re.compile(r"\b(for|while)\s*\(")
RENDER = re.compile(r"[\w$.]*\.render\(")


def _close(s, i, o, c):
    """The index just past the bracket that closes s[i] (an o), or len(s)."""
    d = 0
    for j in range(i, len(s)):
        d += (s[j] == o) - (s[j] == c)
        if d == 0:
            return j + 1
    return len(s)


def _open(s, j, o, c):
    """The index of the o that opens the c at s[j] (walking back), or -1."""
    d = 0
    for k in range(j, -1, -1):
        d += (s[k] == c) - (s[k] == o)
        if d == 0:
            return k
    return -1


def _block(s, k, b):
    """The index of the innermost unclosed { before s[k], at or after b (b - 1 if none)."""
    d = 0
    for j in range(k - 1, b - 1, -1):
        if s[j] == "}":
            d += 1
        elif s[j] == "{":
            if d == 0:
                return j
            d -= 1
    return b - 1


def _guard(s, k):
    """Is the code at s[k] run only under a condition, judged from what stands just before it: an if / else, a && || ?
    :, or an if-block (its opening brace)."""
    t = s[:k].rstrip()
    if t.endswith(("&&", "||", "?", ":", "else")):
        return True
    if t.endswith(")"):
        return re.search(r"\bif\s*$", t[:_open(t, len(t) - 1, "(", ")")]) is not None
    return False


def drawn_every_step(js):
    """The loops of js whose body steps the game (.update() and draws (.render() on every step: unguarded within its
    statement and in every block between it and the loop's body."""
    out = []
    for m in LOOP.finditer(js):
        h = _close(js, m.end() - 1, "(", ")")
        b = len(js) - len(js[h:].lstrip())
        end = _close(js, b, "{", "}") if js[b:b + 1] == "{" else js.find(";", b) + 1 or len(js)
        body = js[b:end]
        if ".update(" not in body or "draws every step" in body:
            continue
        for r in RENDER.finditer(js, b, end):
            k = r.start()
            while not _guard(js, k):
                k = _block(js, k, b)  # the brace of the block around it
                if k <= b:
                    out.append(js[m.start():end][:160])
                    break
            else:
                continue
            break
    return out


WALL = re.compile(r"(?:performance|Date)\.now\(\)\s*-\s*\w+\s*<")


def wall_polls(js):
    """The loops of a 3D script (one that reads __game) that wait on the wall clock (their test: now() - t0 < ms) and
    await without stepping the game (.update()."""
    out = []
    if "__game" not in js:
        return out
    for m in LOOP.finditer(js):
        h = _close(js, m.end() - 1, "(", ")")
        b = len(js) - len(js[h:].lstrip())
        end = _close(js, b, "{", "}") if js[b:b + 1] == "{" else js.find(";", b) + 1 or len(js)
        loop = js[m.start():end]
        before = js[:m.start()].rstrip()
        said = js[end:].lstrip().startswith("/* (wall clock:") or (before.endswith("*/") and before.rsplit("/*", 1)[-1].startswith(" (wall clock:"))
        if WALL.search(js, m.end(), h) and "await" in loop and ".update(" not in loop and not said:
            out.append(loop[:160])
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

    def test_no_loop_draws_every_step(self):
        bad = sorted({f"{c['name'][:70]}: {hit}" for c in checks() for st in c.get("steps", []) for x in st if isinstance(x, str) for hit in drawn_every_step(x)})
        self.assertEqual(bad, [], "step game time every step, draw only the last ~12 or every Nth, or say why: /* (draws every step: why) */")

    def test_no_wall_clock_poll_in_3d(self):
        bad = sorted({f"{c['name'][:70]}: {hit}" for c in checks() for st in c.get("steps", []) for x in st if isinstance(x, str) for hit in wall_polls(x)})
        self.assertEqual(bad, [], "step game time in the poll (G.update at 30 Hz, a yield every few steps), or say why before or after the loop: /* (wall clock: why) */")

    def test_the_frame_lint_sees_one(self):
        poll = "const G = __game; const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); return f(); };"
        self.assertTrue(wall_polls(poll))
        self.assertFalse(wall_polls(poll.replace("await T(50);", "await T(50); /* (wall clock: a server reply) */")))
        self.assertFalse(wall_polls(poll.replace("{ for", "{ /* (wall clock: a server reply) */ for")))
        self.assertFalse(wall_polls(poll.replace("__game", "__app")))
        self.assertFalse(wall_polls("__game; for (let i = 0; i < n && !f(); i++) { G.update(1 / 30, ts); if (i % 3 === 2) await T(10); }"))
        old = "for (let i = 0; i < n; i++) { ts += 33; G.update(1 / 30, ts / 1000); G.render(); }"
        self.assertTrue(drawn_every_step(old))
        self.assertTrue(drawn_every_step("while (k--) { try { G.update(dt); w.renderer.render(a, b); } catch (e) {} }"))
        self.assertTrue(drawn_every_step("for (;;) { G.update(dt); for (let j = 0; j < 2; j++) G.render(); }"))
        self.assertFalse(drawn_every_step("for (let i = 0; i < n; i++) { G.update(dt); if (i >= n - 12) G.render(); }"))
        self.assertFalse(drawn_every_step("for (;;) { G.update(dt); if (i % 10 === 9) { x(); G.render(); } }"))
        self.assertFalse(drawn_every_step("for (;;) { G.update(dt); i > 3 && G.render(); }"))
        self.assertFalse(drawn_every_step("for (let i = 0; i < 8; i++) G.render(); G.update(dt);"))
        self.assertFalse(drawn_every_step("for (;;) { G.update(dt); G.render(); /* (draws every step: 3 steps of a fade) */ }"))

    def test_the_lint_sees_one(self):
        self.assertEqual(bare_waits({"steps": [("js", "x()"), ("wait", 600)]}), [1])
        self.assertEqual(bare_waits({"steps": [("wait", 800), ("save", "a", "1"), ("wait", 300)]}), [0])
        self.assertEqual(bare_waits({"steps": [("wait", 800, "a frame window"), ("until", "y")]}), [])
        self.assertEqual(bare_waits({"steps": [("wait", 900), ("js", "window.__h = location.hash")]}), [0])
        self.assertEqual(bare_waits({"steps": [("wait", 900), ("js", "history.back()"), ("until", "__a === 1")]}), [])


if __name__ == "__main__":
    unittest.main()
