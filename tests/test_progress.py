"""HQ's board: numbers, what comes back after it was seen, BUILD's own rows (pipeline/progress.py)."""
import contextlib
import io
import json
import os
import urllib.error
import urllib.request
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from pipeline import progress, rights, street, talk


class Progress(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.d = Path(t.name)
        for p in (mock.patch.dict(os.environ, VNCIV_PROGRESS=t.name), mock.patch("pipeline.progress.wake")):
            p.start()
            self.addCleanup(p.stop)

    def run_(self, *a):
        with contextlib.redirect_stdout(io.StringIO()) as o:
            progress.main(list(a))
        return o.getvalue().strip()

    def items(self):
        return json.loads((self.d / "board.json").read_text())["items"]

    def test_numbers_and_pictures(self):
        pic = self.d / "a.jpg"
        pic.write_bytes(b"x")
        self.assertEqual(self.run_("new", "fix", "roof"), "1")
        self.assertEqual(self.run_("new", "FEAT", "zoom", "--at", "1", "--of", "4"), "2")
        self.run_("set", "1", "--pic", str(pic), "--state", "mended")
        self.run_("set", "2", "--note", "n")
        a, b = self.items()
        self.assertEqual((a["rev"], a["state"], b["rev"], b["note"]), (1, "mended", 0, "n"))  # only a picture shows it again
        pic.unlink()  # the scratch it came from may go
        self.assertTrue(Path(json.loads(self.run_("show", "1"))["files"][0]).is_file())
        with self.assertRaises(SystemExit):
            self.run_("set", "1", "--pic", "missing.jpg")
        self.assertEqual(len(self.items()[0]["files"]), 1)
        self.assertIn("window.BOARD=", (self.d / "data.js").read_text())

    def test_only_finished_and_passed_pictures_are_the_persons(self):
        p = self.d / "a.jpg"
        p.write_bytes(b"x")
        self.run_("new", "FIX", "roof", "--pic", str(p))
        with self.assertRaises(SystemExit):
            self.run_("set", "1", "--passed")  # still at work
        self.assertNotIn("passed", self.items()[0])
        self.assertIn("--passed", self.run_("set", "1", "--state", "mended"))
        self.run_("set", "1", "--passed")
        t = self.items()[0]["passed"]
        self.run_("set", "1", "--state", "done"), self.assertEqual(self.items()[0]["passed"], t)
        self.run_("set", "1", "--pic", str(p))  # a new picture has not been looked at
        self.assertEqual((self.items()[0].get("passed"), self.items()[0]["shown"]), (None, t))
        self.run_("set", "1", "--passed"), self.run_("step", "1", "s", "--doing")
        self.assertNotIn("passed", self.items()[0])

    def test_versions(self):
        """begun: the version in work; not begun: the next; closed: what is late moves; online: off the page, still known by its number"""
        G = lambda: {x["n"]: x["group"] for x in self.items()}
        self.run_("new", "FIX", "before")  # no version recorded yet
        self.run_("version", "2099.12.7")
        self.run_("new", "FIX", "begun"), self.run_("new", "FIX", "not begun", "--state", "open"), self.run_("new", "TALK", "t")
        self.run_("new", "FIX", "named", "--state", "open", "--group", "2099.12.7")
        self.run_("set", "1", "--state", "done")
        self.assertEqual(G(), {1: "2099.12.7", 2: "2099.12.7", 3: "2099.12.8", 4: "TALK", 5: "2099.12.7"})
        self.run_("step", "3", "s", "--doing")
        self.assertEqual(G()[3], "2099.12.7")
        with self.assertRaises(SystemExit):
            self.run_("released", "2099.12.7")
        self.run_("set", "2", "--state", "mended")
        self.assertIn("still in 2099.12.7: 2", self.run_("close"))
        self.assertEqual(G(), {1: "2099.12.7", 2: "2099.12.7", 3: "2099.12.8", 4: "TALK", 5: "2099.12.8"})
        self.run_("set", "2", "--state", "merged"), self.run_("note", "2099.12.7", "n"), self.run_("note", "2099.12.70", "other")
        self.run_("released", "2099.12.7")
        self.assertEqual(list(G()), [3, 4, 5])
        self.assertEqual(json.loads((self.d / "board.json").read_text())["notes"], {"2099.12.70": "other"})
        self.assertIn("2099.12.7", self.run_("show", "2"))
        with self.assertRaisesRegex(SystemExit, "went online"):
            self.run_("set", "2", "--state", "doing")
        self.assertEqual(self.run_("new", "FIX", "x").split()[0], "6")  # a number is never used twice
        self.run_("version", "2099.12.8", "2100.01.9"), self.run_("new", "FEAT", "y", "--state", "later")
        self.assertEqual((G()[6], G()[7]), ("2099.12.8", "2100.01.9"))

    def test_a_question_needs_options_with_both_sides(self):
        q = ["ask", "FEAT", "A or B", "--context", "c", "--advice", "A"]
        for o in (["--option", "A|good|bad"], ["--option", "A|good", "--option", "B|good|bad"]):
            with self.assertRaises(SystemExit):
                self.run_(*q, *o)
        self.assertEqual(self.run_(*q, "--option", "A|good|bad", "--option", "B|good|bad"), "1")

    def test_sessions_side_by_side_and_cut_off(self):
        """A and B are two open sessions; then A's program is gone."""
        P = {1: (0, "t1", "claude"), 2: (0, "t2", "claude")}

        def as_(s, *a):
            pid = {"A": 1, "B": 2}[s]
            with mock.patch("pipeline.progress.processes", return_value=P), mock.patch("pipeline.progress.me", return_value=(s, pid, "claude")):
                return self.run_(*a)

        def event(s, ev):
            with mock.patch("sys.stdin", io.StringIO(json.dumps({"hook_event_name": ev, "session_id": s}))):
                return as_(s, "hook")
        self.assertEqual(event("A", "SessionStart"), "")
        as_("A", "new", "BUILD", "street")
        self.assertIn("Other open sessions", event("B", "SessionStart"))
        as_("B", "new", "FIX", "roof")
        for c in (["take", "1"], ["set", "1", "--state", "done"]):
            with self.assertRaises(SystemExit):
                as_("B", *c)
        del P[1]
        out = event("B", "SessionStart")
        self.assertIn("UNFINISHED", out)
        self.assertIn("1 street", out)
        as_("B", "take", "1")
        self.assertEqual([x["session"] for x in self.items()], ["B", "B"])
        P[2] = (0, "later", "claude")  # the number went to another program
        as_("A", "show") if P.setdefault(1, (0, "t3", "claude")) else None
        S = json.loads((self.d / "board.json").read_text())["sessions"]
        self.assertEqual(S["B"]["state"], "cut")

    def test_the_watcher_needs_no_agents_help(self):
        """two agents of other makes in the repository, one elsewhere; one works, then it is gone with its entry half done"""
        where = {5: "/repo/a", 6: "/repo", 7: "/other"}
        P = {5: (1, "t", "codex", 10.0), 6: (1, "t", "gemini", 3.0), 7: (1, "t", "claude", 1.0), 8: (1, "t", "zsh", 9.0)}
        B, before = {"sessions": {}, "items": [{"n": 1, "state": "doing", "session": "codex-5"}]}, {}
        look = lambda: progress.look(B, P, before, 15, ["/repo"], where.get)
        self.assertEqual(look(), 2)
        P[5] = (1, "t", "codex", 14.0)
        look()
        self.assertEqual({k: x["state"] for k, x in B["sessions"].items()}, {"codex-5": "working", "gemini-6": "waiting"})
        look()
        self.assertEqual(B["sessions"]["codex-5"]["state"], "working")  # it may be thinking
        B["sessions"]["codex-5"]["seen"] -= 200
        look()
        self.assertEqual(B["sessions"]["codex-5"]["state"], "waiting")
        P[9] = (5, "t", "make", 3.0)  # what it started is at work
        look()
        self.assertEqual(B["sessions"]["codex-5"]["state"], "working")
        del P[9]
        del P[5]
        progress.sweep(B, P)
        self.assertEqual(B["sessions"]["codex-5"]["state"], "cut")

    def start(self, level, *a, code=0):
        with mock.patch("pipeline.rights.level", return_value=level), mock.patch("pipeline.progress.address", return_value="page"), mock.patch("webbrowser.open"), contextlib.redirect_stdout(io.StringIO()) as o:
            self.assertEqual(progress.start(list(a)), code)
        return o.getvalue()

    def test_start_knows_owner_member_and_outside(self):
        self.assertNotIn("never change them", self.start("owner"))
        out = self.start("member")
        self.assertIn("what they want done", out)
        self.assertIn("never change them", out)
        self.assertIn("docs/agents/FIX.md", self.start("member", "fix"))
        self.assertIn("docs/agents/FEATURE.md", self.start(None, "feat"))  # no net: as last time
        self.assertIn("docs/agents/BUILD.md", self.start("outside"))
        for w in ("fix", "feat"):
            self.assertIn("GitHub refuses", self.start("outside", w, code=1))

    def test_what_github_takes_from_whom(self):
        rule, data, code = "docs/agents/RULES.md", "web/data/game/measured/hcm-01-02/a.json", "web/js/core/map.js"
        said = lambda login, a: [f.split(":")[0] for f in rights.refused([rule, data, code, "pipeline/rights.py", "docs/agents/BACKLOG.md"], login, a)]
        self.assertEqual(said("Zintaen", "OWNER"), [])
        self.assertEqual(said("friend", "COLLABORATOR"), [rule, "pipeline/rights.py"])
        for f in ("docs/Agents/rules.md", "claude.md", "web/CLAUDE.md", ".claude/rules/x.md", "pipeline/__init__.py", "pipeline/progress.html", "docs/agentſ/RULES.md", "web/.claude/x.json", ".agents/skills/a/SKILL.md", ".cursor/rules/x.mdc", ".mcp.json"):
            self.assertTrue(rights.kept(f), f)
        with mock.patch("pipeline.rights.subprocess.run", return_value=mock.Mock(stdout=rule + "\0")), contextlib.redirect_stdout(io.StringIO()):
            self.assertFalse(rights.main(["--ci", "a", "b", "zintaen", "OWNER", "zintaen", "OWNER"]))
            self.assertTrue(rights.main(["--ci", "a", "b", "zintaen", "OWNER", "friend", "COLLABORATOR"]))  # pushed to the owner's pull request
            self.assertTrue(rights.main(["--ci", "a", "b"]))
        for a in ("CONTRIBUTOR", "NONE", "FIRST_TIME_CONTRIBUTOR"):
            self.assertEqual(said("someone", a), [rule, code, "pipeline/rights.py", "docs/agents/BACKLOG.md"])

    def test_unfinished_work_is_found_with_and_without_a_goodbye(self):
        """A is cut off with a file not committed; B takes it up, commits, says stop; C is told both times where it lies"""
        repo = self.d / "repo"
        g = lambda *a: subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", *a], check=True, capture_output=True)
        repo.mkdir()
        g("init", "-qb", "wt/roof")
        g("commit", "-qm", "begun", "--allow-empty")
        (repo / "half.txt").write_text("x")
        P = {1: (0, "t1", "claude", 0), 2: (0, "t2", "codex", 0), 3: (0, "t3", "claude", 0)}

        def as_(s, f, *a, **kw):
            pid = " ABC".index(s)
            with mock.patch("pipeline.progress.processes", return_value=P), mock.patch("pipeline.progress.me", return_value=(s, pid, P[pid][2])):
                return f(*a, **kw)
        as_("A", self.run_, "new", "FIX", "roof", "--dir", str(repo), "--note", "half of it")
        self.assertIn("roof", as_("C", self.start, "owner").split("Other open sessions")[1])
        b = json.loads((self.d / "board.json").read_text())  # A is open, but silent for an hour
        b["sessions"]["A"].update(state="waiting", seen=b["sessions"]["A"]["seen"] - 3600)
        (self.d / "board.json").write_text(json.dumps(b))
        self.assertIn("still open but silent", as_("C", self.start, "owner"))
        del P[1]
        out = as_("C", self.start, "owner")
        for w in ("UNFINISHED", "branch wt/roof", "begun", "1 files changed", "half of it", "Go on with it without asking", "go on with the unfinished work above"):
            self.assertIn(w, out)
        out = as_("C", self.start, "outside")
        for w in ("Offer this to the person FIRST",):
            self.assertIn(w, out)
        as_("B", self.run_, "take", "1")

        def stop(*a, code=0):
            with contextlib.redirect_stdout(io.StringIO()) as o:
                self.assertEqual(as_("B", progress.stop, list(a)), code)
            return o.getvalue()
        self.assertIn("say how far", stop(code=1))
        self.assertIn("half.txt", stop("1", "ridge is left", code=1))
        g("add", ".")
        g("commit", "-qm", "ridge begun")
        stop("1", "ridge is left")
        out = as_("C", self.start, "owner")
        for w in ("UNFINISHED", "everything committed", "ridge begun", "ridge is left"):
            self.assertIn(w, out)
        x = {"n": 1, "title": "roof", "dir": str(repo), "branch": "wt/roof"}
        self.assertEqual(progress.lies({"home": str(repo)}, x), str(repo))  # a clone of its own: the work is there
        g("worktree", "add", "-qb", "page", str(self.d / "page"))
        x["dir"] = str(self.d / "page")
        self.assertIsNone(progress.lies({"home": x["dir"]}, x))
        self.assertIn("not recorded", progress.trail({"home": x["dir"]}, x))
        self.assertEqual(progress.lies({"home": x["dir"]}, {**x, "sure": True}), x["dir"])
        self.assertIn("not here either", progress.trail({}, {**x, "dir": str(self.d / "gone"), "branch": "wt/none-such"}))
        as_("C", self.run_, "take", "1")
        with self.assertRaises(SystemExit):
            as_("B", self.run_, "take", "1")
        as_("B", self.run_, "take", "1", "--over")
        self.assertEqual(self.items()[0]["session"], "B")

    def test_the_person_writes_and_the_right_session_hears(self):
        P = {1: (0, "t1", "claude", 0), 2: (0, "t2", "codex", 0)}
        p = mock.patch("pipeline.progress.processes", return_value=P)
        p.start()
        self.addCleanup(p.stop)

        def as_(s, *a):
            with mock.patch("pipeline.progress.me", return_value=(s, " AB".index(s), P[" AB".index(s)][2])):
                return self.run_(*a)
        as_("A", "new", "FIX", "roof")
        as_("B", "ask", "FEAT", "A or B", "--context", "c", "--advice", "A", "--option", "A|good|bad", "--option", "B|good|bad")
        url = talk.serve(progress.board, progress.home, progress.live)

        def post(path, v, code=204, **h):
            r = urllib.request.Request(url + path, json.dumps(v).encode(), {"Content-Type": "application/json", "Origin": url[:-1], **h})
            try:
                self.assertEqual(urllib.request.urlopen(r).status, code)
            except urllib.error.HTTPError as e:
                self.assertEqual(e.code, code)
        for h in ({"Origin": "http://evil.example"}, {"Host": "evil.example"}, {"Content-Type": "text/plain"}, {"Sec-Fetch-Site": "cross-site"}):
            post("say", {"n": 1, "text": "x"}, 403, **h)
        for v in ({"n": 9, "text": "x"}, {"n": 1, "text": " "}, {"n": 2, "pick": 7}, {"n": 1, "pic": "data:image/svg+xml;base64,AAAA"}):
            post("say", v, 400)
        for f, c in (("board.json", 404), ("files/../board.json", 404), ("index.html", 200)):
            try:
                self.assertEqual(urllib.request.urlopen(url + f).status, c)
            except urllib.error.HTTPError as e:
                self.assertEqual(e.code, c)
        post("say", {"n": 1, "text": "steeper", "spot": "picture 2", "pic": "data:image/png;base64,AAAA"})
        post("say", {"n": 2, "pick": 1})
        post("say", {"n": 2, "pick": 0}, 400)
        post("say", {"n": 2, "undo": True})  # the way back: it can be chosen again, until it was carried out
        self.assertNotIn("answer", self.items()[1])
        post("say", {"n": 2, "undo": True}, 400)
        post("say", {"n": 2, "pick": 1})
        post("say", {"n": 1, "text": "x" * 200001}, 400)
        for _ in range(2):  # the answer got lost, the page sends it again
            post("say", {"n": 1, "text": "wider", "key": "k1"})
        for v in ({"1": 1}, {"-3": 1, "2": 4}):  # two tabs
            post("seen", {"seen": v})
        self.assertEqual(json.loads((self.d / "board.json").read_text())["seen"], {"1": 1, "-3": 1, "2": 4})
        self.assertEqual(self.items()[1]["answer"], "B")
        self.assertNotIn("steeper", as_("B", "wait", "--for", "3"))  # another open session's: B gets only what is for nobody else, or for it
        self.assertIn("steeper", out := as_("A", "wait", "--for", "3"))
        self.assertIn("picture 2", out)
        self.assertTrue(Path(out.split("picture: ")[1].split("\n")[0]).is_file())
        self.assertIn("nothing written", as_("A", "wait", "--for", "1"))  # once is enough
        post("say", {"n": 1, "text": "and longer"})
        del P[1]
        self.assertIn("1 new message ", as_("B", "show"))  # (also a moment after it listened)
        b = json.loads((self.d / "board.json").read_text())
        b["sessions"]["B"]["ear"] -= 100
        (self.d / "board.json").write_text(json.dumps(b))
        out = as_("B", "show")  # a helper of B may have typed this: it hears that there is something, and takes nothing away
        self.assertIn("1 new message ", out)
        self.assertNotIn("and longer", out)
        with mock.patch("builtins.print", side_effect=BrokenPipeError), self.assertRaises(BrokenPipeError):
            as_("B", "wait", "--for", "3")
        self.assertIn("and longer", as_("B", "wait", "--for", "3"))  # A is gone: B hears it
        as_("B", "say", "1", "done")
        T = json.loads((self.d / "board.json").read_text())["talk"]
        self.assertEqual([(m["n"], m["by"]) for m in T], [(1, "person"), (2, "person"), (2, "person"), (2, "person"), (1, "person"), (1, "person"), (1, "B")])

    def test_a_damaged_or_lost_board_comes_back(self):
        self.run_("new", "FIX", "roof")
        f, bad = self.d / "board.json", '{"next": 2, "ite'
        f.write_text(bad)
        self.assertEqual(self.run_("new", "FIX", "door"), "2")
        f.unlink()
        self.assertEqual(self.run_("new", "FIX", "wall"), "3")
        for g in (f, self.d / "data.js"):
            g.write_text(bad)
        with self.assertRaises(SystemExit):
            self.run_("new", "FIX", "x")
        self.assertEqual(f.read_text(), bad)

    def test_the_watcher_sleeps_and_fails_without_ending(self):
        """the clock jumps eight hours, and the disk is full for one look: it goes on; half an hour without an agent: it ends"""
        looks, clock = [], [1e9]

        def sleep(s):
            clock[0] += 8 * 3600
        with mock.patch("time.sleep", sleep), mock.patch("time.time", lambda: clock[0]), mock.patch("pipeline.talk.serve", return_value="u"), mock.patch("pipeline.progress.commits", side_effect=[OSError("full"), *[[]] * 200]), \
                mock.patch("os.nice"), mock.patch("pipeline.progress.look", side_effect=lambda *a: looks.append(1) or len(looks) < 9):
            progress.watch()
        self.assertEqual(len(looks), 8 + 1800 // 15)

    def test_what_the_person_wrote_is_kept(self):
        B = {}
        talk.add(B, "person", 0, "first")
        for i in range(600):
            talk.add(B, "A", 0, str(i))
        self.assertEqual((B["talk"][0]["text"], len(B["talk"])), ("first", 501))

    def test_time_and_name_of_a_real_program(self):
        self.assertIn("python", progress.processes()[os.getpid()][2].lower())
        self.assertGreaterEqual(progress.processes()[os.getpid()][3], 0)  # (Linux counts whole seconds)

    def test_which_program_is_the_agent(self):
        """an agent written in JavaScript, a clock in another zone, an agent a Claude session started, a sandbox without ps"""
        me = os.getpid()
        with mock.patch("pipeline.progress.ps", side_effect=[["1 0 Mon Dec 28 11:24:10 2026 0:01.00 node", "2 0 Mon Dec 28 11:24:10 2026 0:01.00 node"], ["1 node --x /opt/lib/@google/gemini-cli/dist/index.js", "2 node /srv/gemini-site/server.js"]]):
            P = progress.processes()
        self.assertEqual((P[1][2], P[2][2]), ("gemini", "node"))
        self.assertTrue(progress.same("Mon Dec 28 11:24:10 2026", "Mon Dec 28 04:24:11 2026"))
        self.assertFalse(progress.same("Mon Dec 28 11:24:10 2026", "Mon Dec 28 11:29:10 2026"))
        env = {"CLAUDE_CODE_SESSION_ID": "S", "CLAUDE_PID": "7"}
        with mock.patch.dict(os.environ, env):
            P = {me: (8, "t", "python", 0), 8: (7, "t", "codex", 0), 7: (1, "t", "claude", 0)}
            self.assertEqual(progress.me(P), ("codex-8", 8, "codex"))
            self.assertEqual(progress.me({me: (7, "t", "zsh", 0), 7: P[7]}), ("S", 7, "claude"))
            B = {"sessions": {}, "items": [{"n": 1, "state": "doing", "session": "S"}]}
            progress.touch(B, {}, progress.me({}), "working")
            progress.sweep(B, {})
            self.assertEqual(B["sessions"]["S"]["state"], "working")

    def test_a_problem_reaches_the_page(self):
        def event(**e):
            with mock.patch("sys.stdin", io.StringIO(json.dumps({"session_id": "A", **e}))), mock.patch("pipeline.progress.me", return_value=("A", os.getpid(), "claude")):
                self.run_("hook")
            return json.loads((self.d / "board.json").read_text())
        for _ in range(2):
            B = event(hook_event_name="Stop", last_assistant_message="the roof is done")
        self.assertEqual([m["text"] for m in B["talk"]], ["the roof is done"])
        x = event(hook_event_name="StopFailure", error="rate_limit", last_assistant_message="API Error: Rate limit reached")["sessions"]["A"]
        self.assertEqual((x["state"], x["why"]), ("stuck", "API Error: Rate limit reached"))
        x = event(hook_event_name="PermissionRequest", tool_name="Bash", tool_input={"command": "secret"})["sessions"]["A"]
        self.assertEqual((x["state"], x["why"]), ("asks", "Bash"))
        self.assertEqual(event(hook_event_name="PostToolUse")["sessions"]["A"]["why"], "")
        self.run_("say", "0", "the site is down", "--alert")
        self.assertTrue(json.loads((self.d / "board.json").read_text())["talk"][-1]["alert"])

    def test_waiting_for_the_page_is_not_work_and_compacting_is(self):
        def event(**e):
            with mock.patch("sys.stdin", io.StringIO(json.dumps({"session_id": "A", **e}))), mock.patch("pipeline.progress.me", return_value=("A", os.getpid(), "claude")):
                self.run_("hook")
            return json.loads((self.d / "board.json").read_text())["sessions"]["A"]["state"]
        task = lambda c: [{"type": "shell", "status": "running", "command": c}]
        self.assertEqual(event(hook_event_name="Stop", background_tasks=task("python3 -m pipeline hq wait")), "waiting")
        self.assertEqual(event(hook_event_name="Stop", background_tasks=task("make")), "working")
        self.assertEqual(event(hook_event_name="SessionStart", source="compact"), "working")

    def test_a_question_goes_back_to_who_asked_and_is_decided_once(self):
        P = {1: (0, "t1", "claude", 0), 2: (0, "t2", "codex", 0)}

        def as_(s, *a):
            with mock.patch("pipeline.progress.processes", return_value=P), mock.patch("pipeline.progress.me", return_value=(s, " AB".index(s), P[" AB".index(s)][2])):
                return self.run_(*a)
        as_("A", "ask", "FEAT", "x", "--context", "c", "--advice", "A", "--option", "A|good|bad", "--option", "B|good|bad")
        as_("B", "new", "FIX", "roof")
        B = json.loads((self.d / "board.json").read_text())
        self.assertEqual(talk.hears(B, progress.live, 1), "A")
        with self.assertRaises(SystemExit):
            as_("A", "leave", "2")
        B["items"][0]["answer"] = "A"
        (self.d / "board.json").write_text(json.dumps(B))
        self.assertIn("Decided by the person", self.start("owner"))
        as_("A", "set", "1", "--state", "open")  # asked anew
        self.assertNotIn("answer", self.items()[0])
        as_("B", "set", "2", "--of", "8")
        self.assertIn("0/8", as_("B", "show"))

    def test_steps_and_talks(self):
        """a task's steps move it as far as they can say; a talk has its own number, begins with the person's words, ends with its outcome"""
        self.run_("new", "FIX", "bridge")
        self.run_("step", "1", "measure", "--done")
        self.assertIn("(1/2)", self.run_("step", "1", "mend", "--blocked", "tonight's count"))
        self.assertEqual(self.items()[0]["steps"][1]["on"], "tonight's count")
        with self.assertRaises(SystemExit):
            self.run_("set", "1", "--state", "done")
        self.run_("step", "1", "Mend", "--done")  # the same words
        self.assertEqual([(s["t"], s["s"], s.get("on")) for s in self.items()[0]["steps"]], [("measure", "done", None), ("mend", "done", None)])
        self.assertEqual(self.items()[0]["state"], "doing")
        self.run_("set", "1", "--state", "mended")
        self.assertRegex(self.items()[0]["commit"], "^[0-9a-f]{40}$")
        self.run_("step", "1", "add a rail")
        self.assertEqual(self.items()[0]["state"], "open")
        with progress.board() as B:
            talk.add(B, "person", 0, "rain?")
        self.run_("new", "TALK", "rain by season", "--msg", "1")
        self.assertEqual(json.loads((self.d / "board.json").read_text())["talk"][0]["entries"], [2])
        self.assertIn("rain by season", self.start("owner"))
        with self.assertRaises(SystemExit):
            self.run_("set", "2", "--state", "done")
        self.run_("set", "2", "--state", "done", "--note", "by region")
        self.run_("set", "2", "--role", "FEAT", "--state", "open")
        self.run_("set", "1", "--msg", "1")  # one message, two entries: it stays where it was written, and stands in both
        self.assertEqual([json.loads((self.d / "board.json").read_text())["talk"][0][k] for k in ("n", "entries")], [0, [2, 1]])
        self.assertEqual((self.items()[1]["role"], self.items()[1]["group"]), ("FEAT", "FEAT"))

    def test_what_was_decided_or_written_outlives_a_session(self):
        """a choice stays when the entry is let go, handed over or gets a step; words a gone session had fetched are told again until answered"""
        P = {1: (0, "t1", "claude", 0), 2: (0, "t2", "codex", 0)}

        def as_(s, f, *a):
            with mock.patch("pipeline.progress.processes", return_value=P), mock.patch("pipeline.progress.me", return_value=(s, {"A": 1, "B": 2}[s], P[{"A": 1, "B": 2}[s]][2])):
                return f(*a)
        as_("A", self.run_, "ask", "FEAT", "colour?", "--context", "c", "--advice", "red", "--option", "red|a|b", "--option", "blue|a|b")
        with progress.board() as B:
            B["items"][0]["answer"] = "red"
        for c in (["take", "1"], ["leave", "1"], ["take", "1"], ["step", "1", "paint"], ["step", "1", "paint", "--drop"], ["set", "1", "--state", "done"], ["step", "1", "a wish"]):
            as_("A", self.run_, *c)
            self.assertEqual(self.items()[0].get("answer"), "red", c)
        with mock.patch("sys.stdout", io.StringIO()):
            as_("A", progress.stop, ["1", "half", "--as-is"])
        self.assertEqual(self.items()[0].get("answer"), "red")
        self.run_("set", "1", "--state", "open")
        self.assertNotIn("answer", self.items()[0])
        as_("A", self.run_, "show")
        with progress.board() as B:
            B["_ps"] = P
            progress.touch(B, P, ("A", 1, "claude"), "working")
            for t in ("a bridge please", "and a boat"):
                talk.add(B, "person", 0, t, "A")
            self.assertIn("a bridge", talk.fetch(B, progress.live, "A", self.d))
            self.assertEqual(talk.owed(B, progress.live), [])
            talk.add(B, "A", 0, "said in the terminal", term=True)
        as_("A", self.run_, "new", "FEAT", "boat", "--msg", "2")
        del P[1]
        self.assertIn("a bridge please", out := as_("B", self.start, "owner"))
        self.assertNotIn("and a boat ->", out)
        self.assertNotIn("a bridge please", as_("B", self.start, "owner") if as_("B", self.run_, "say", "0", "begun") is None else "")

    def test_entries_do_not_contradict_themselves(self):
        self.run_("new", "FIX", "roof", "--state", "open")
        self.run_("step", "1", "measure", "--done")
        self.assertEqual(self.items()[0]["state"], "doing")  # somebody has begun: a cut must not hide it
        self.run_("set", "1", "--role", "FEAT")
        self.assertEqual(self.items()[0]["group"], "FEAT")
        with progress.board() as B:
            B["items"][0].update(dir="/gone", branch="wt/kerb", sure=True, left="half", state="open")
        self.run_("take", "1")
        self.assertEqual(self.items()[0]["branch"], "wt/kerb")
        self.run_("set", "1", "--state", "mended")
        self.run_("step", "1", "a rail")
        self.assertNotIn("left", self.items()[0])
        self.run_("set", "1", "--dir", ".")
        self.assertTrue(Path(self.items()[0]["dir"]).is_absolute())
        for c in (["set", "1", "--dir", "/no/such"], ["new", "FIX", " "], ["say", "1", ""], ["step", "1", "a rail", "--blocked", ""], ["new", "FIX", "x", "--msg", "0"]):
            with self.assertRaises(SystemExit):
                self.run_(*c)
        self.assertEqual(len(self.items()), 1)
        with progress.board() as B:
            B["items"][0].update(state="doing", at_time=int(time.time()))
            B["items"][0].pop("session", None)  # an agent that cannot be seen
        self.assertIn("cannot see", self.start("owner"))
        self.assertNotIn("UNFINISHED", self.start("owner"))

    def test_one_program_is_one_session(self):
        P = {os.getpid(): (1, "t", "claude", 0)}
        B = {"sessions": {}, "items": [{"n": 1, "state": "doing", "session": f"claude-{os.getpid()}"}], "talk": [{"by": "person", "to": f"claude-{os.getpid()}"}]}
        progress.look(B, P, {}, 15, ["/r"], lambda p: "/r")
        progress.touch(B, P, ("S", os.getpid(), "claude"), "working")
        self.assertEqual((list(B["sessions"]), B["items"][0]["session"]), (["S"], "S"))
        self.assertEqual(B["talk"][0]["to"], "S")

    def test_the_page_refuses_what_it_cannot_show(self):
        (self.d / "a.svg").write_text("x")
        with self.assertRaises(SystemExit):
            self.run_("new", "FIX", "x", "--pic", str(self.d / "a.svg"))
        self.assertFalse((self.d / "files").exists())

    def test_a_broken_event_stops_nobody(self):
        with mock.patch("sys.stdin", io.StringIO("no json")):
            self.assertEqual(progress.main(["hook"]), 0)

    def test_build_moves_its_own_row(self):
        with contextlib.redirect_stdout(io.StringIO()):
            with mock.patch("pipeline.street.check.main", return_value=1):
                street.main(["check", "hcm-01-02"])
            x, = self.items()
            self.assertEqual((x["title"], x["at"], x["of"], x["state"]), ("hcm-01-02", 7, 8, "doing"))
            with mock.patch("pipeline.street.plan.submit", return_value=0):
                street.main(["submit", "hcm-01-02", "--person-agreed"])
            x, = self.items()
            self.assertEqual((x["at"], x["state"]), (8, "mended"))
            with mock.patch("pipeline.progress.board", side_effect=OSError("disk full")), mock.patch("pipeline.street.check.main", return_value=0):
                self.assertEqual(street.main(["check", "hcm-01-02"]), 0)  # the page never stops the work


if __name__ == "__main__":
    unittest.main()
