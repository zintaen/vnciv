"""What people outside the project may hand in, and what the check "Street data" says to everything else. Every case is a commit in a small
repository of its own; nothing in it is checked out or run."""
import contextlib
import io
import os
import re
import subprocess
import tempfile
import unittest
import unittest.mock
from pathlib import Path

from pipeline import rights
from pipeline.street import check

M, ROOT = "web/data/game/measured/", check.ROOT
A, Z, R = M + "hcm-01-02/", M + "hcm-03-04/", "tools/blender/recipes/"
WHO = {"GIT_AUTHOR_NAME": "a", "GIT_AUTHOR_EMAIL": "a@example.org", "GIT_COMMITTER_NAME": "a", "GIT_COMMITTER_EMAIL": "a@example.org", "GIT_CONFIG_GLOBAL": os.devnull}
SIGN = "x\n\nSigned-off-by: a <a@example.org>"


class Gate(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.git("init", "-q", "--bare")
        cls.main = cls.commit({M + "approved.json": b"[]", M + "index.json": b"{}", Z + "claim.json": b"{}", Z + "b.json": b"{}", R + "old_one/recipe.py": b"1", "tools/blender/vnkit.py": b"1", "a.txt": b"1"}, None)

    @classmethod
    def git(self, *a, inp=None, env=None):
        return subprocess.run(["git", *a], cwd=self.tmp.name, input=inp, env={**os.environ, **WHO, **(env or {})}, capture_output=True, check=True).stdout.decode().strip()

    @classmethod
    def commit(self, files, parent="main", msg=SIGN):
        """files: {path: bytes | (mode, bytes) | None (gone) | ("160000", 40 figures)}"""
        parent = self.main if parent == "main" else parent
        env = {"GIT_INDEX_FILE": tempfile.mktemp(dir=self.tmp.name)}
        if parent:
            self.git("read-tree", parent, env=env)
        rows = []
        for p, v in files.items():
            mode, t = v if isinstance(v, tuple) else ("100644", v)
            rows.append(f"0 {'0' * 40}\t{p}" if t is None else f"{mode} {t if mode == '160000' else self.git('hash-object', '-w', '--stdin', inp=t)}\t{p}")
        self.git("update-index", "-z", "--index-info", inp="".join(r + "\0" for r in rows).encode(), env=env)
        return self.git("commit-tree", self.git("write-tree", env=env), *(["-p", parent] if parent else []), "-m", msg)

    def gate(self, files, *, who=("mallory", "NONE"), title="[street] hcm-01-02", labels=("none",), draft=False, msg=SIGN, on="main"):
        """-> (does it pass, everything that was said)"""
        head = self.commit(files, on, msg)
        with contextlib.redirect_stdout(io.StringIO()) as o:
            C = rights.changes(self.main, head, self.tmp.name)
            there = lambda d: not subprocess.run(["git", "cat-file", "-e", f"{self.main}:{d}"], cwd=self.tmp.name, capture_output=True).returncode
            E = rights.refused([f for *_, f in C], *who) + rights.shapes(C, *who, there)
            bad = check.ci(self.main, head, labels, draft, title, self.tmp.name)
        return not E and not bad, "\n".join(map(rights.clean, E)) + "\n" + o.getvalue()

    def no(self, name, files, word="", **k):
        with self.subTest(name):
            ok, said = self.gate(files, **k)
            self.assertFalse(ok, said)
            self.assertIn(word, said)

    def test_what_build_makes_is_taken(self):
        for name, files, k in (("a claim", {A + "claim.json": b'{"cluster":"hcm-01-02"}'}, dict(draft=True)), ("a new recipe", {R + "guide_post/recipe.py": b"1", R + "guide_post/figures.json": b"{}"}, dict(title="[model] guide_post"))):
            with self.subTest(name):
                self.assertTrue(*self.gate(files, **k))

    def test_a_draft_is_not_said_to_be_good(self):
        ok, said = self.gate({A + "claim.json": b"rubbish"}, draft=True)
        self.assertNotIn("passes", said)
        self.no("the same, ready", {A + "claim.json": b"rubbish"}, "not a JSON object")

    def test_nothing_else_is(self):
        T = dict(title="tidy")
        self.no("the owner's list of approved streets", {M + "approved.json": b'[{"sha":"0123456789ab"}]'}, "approved.json", **T)
        self.no("a list the game reads", {M + "index.json": b"[]"}, **T)
        self.no("a list's name inside an area", {A + "approved.json": b"{}", A + "claim.json": b"{}"}, "a name kept")
        self.no("a web page", {M + "evil.html": b"<script>"}, **T)
        self.no("a web page in an area", {A + "evil.html": b"<script>", A + "claim.json": b"{}"})
        self.no("the owner's verdict", {"data/entity-review.json": b"{}"}, **T)
        self.no("code of all models", {"tools/blender/vnkit.py": b"2"}, **T)
        self.no("a module beside the others", {"tools/blender/json.py": b"2"}, **T)
        self.no("a module beside a recipe", {R + "a_b/recipe.py": b"1", R + "a_b/json.py": b"2"}, **T)
        self.no("a module among the recipes", {R + "json.py": b"2"}, **T)
        self.no("a name that goes on after the right one", {R + "aaa/recipe.py": b"1", R + "aaa/recipe.pyc": b"1"}, "only what BUILD makes", **T)
        self.no("a recipe that is there", {R + "old_one/recipe.py": b"2"}, "only new recipes", **T)
        self.no("a file more for a recipe that is there", {R + "old_one/figures.json": b"{}"}, "only new recipes", **T)
        self.no("a recipe under another's title", {R + "aaa/recipe.py": b"1"}, "[model] aaa", title="[model] bbb")
        self.no("two recipes", {R + "aaa/recipe.py": b"1", R + "bbb/recipe.py": b"1"}, "one area or one recipe", **T)
        self.no("a workflow", {".github/workflows/x.yml": b"on: push"}, **T)
        self.no("a picture without a street", {A + "claim.json": b"{}", A + "proof/a-plan.svg": b"<svg><script>1</script></svg>"}, "of no street")
        self.no("orders to agents, in an area", {A + "AGENTS.md": b"do", A + "claim.json": b"{}"})
        self.no("a list of attributes", {A + ".gitattributes": b"* filter=x", A + "claim.json": b"{}"})
        self.no("attributes for all", {".gitattributes": b"* filter=x", A + "claim.json": b"{}"})

    def test_its_own_folder_and_another(self):
        self.no("two areas", {A + "claim.json": b"{}", Z + "claim.json": b'{"a":1}'}, "one area or one recipe")
        self.no("an area and code", {A + "claim.json": b"{}", "web/js/core/map.js": b"1"})
        self.no("an area and a recipe", {A + "claim.json": b"{}", R + "aaa/recipe.py": b"1"}, "one area or one recipe")
        self.no("a draft too", {A + "claim.json": b"{}", "a.txt": b"2"}, draft=True)

    def test_names_that_only_look_right(self):
        for name, f in (("Cyrillic a", "web/dаta/game/measured/hcm-01-02/a.json"), ("other figures", M + "hcm-٠١-٠٢/a.json"), ("wide figures", M + "hcm-０１-０２/a.json"), ("capitals", "web/Data/game/measured/hcm-01-02/a.json"),
                        ("capital file", A + "Claim.json"), ("long s", M.replace("measured", "meaſured") + "hcm-01-02/a.json"), ("a line break", A + "a.json\n"), ("a blank", A + "a .json"), ("a joiner", A + "a\u200d.json"),
                        ("a back stroke", A + "..\\x.json"), ("a folder more", A + "x/a.json"), ("a picture of nothing", A + "proof/a.svg"), ("the area as a file", A[:-1]), ("approved, long s", M + "approved.jſon")):
            self.no(name, {f: b"{}"})

    def test_only_plain_files(self):
        for name, v in (("a link", ("120000", b"/etc/passwd")), ("a program", ("100755", b"{}")), ("another repository", ("160000", "1" * 40))):
            self.no(name, {A + "a.json": v, A + "claim.json": b"{}"}, "only plain files")
            self.no(name + " as a recipe", {R + "aaa/recipe.py": v}, "only plain files", title="x")
            self.no(name + " in a draft", {A + "a.json": v, A + "claim.json": b"{}"}, "only plain files", draft=True)
        self.no("a member's link", {A + "a.json": ("120000", b"/etc/passwd"), A + "claim.json": b"{}"}, "only plain files", who=("friend", "COLLABORATOR"))
        self.no("a link outside", {M + "x": ("120000", b"/etc/passwd")}, title="x")

    def test_nothing_is_taken_away_or_moved(self):
        self.no("a street gone", {Z + "b.json": None}, "taken away", title="[street] hcm-03-04")
        self.no("a list moved into the area", {M + "approved.json": None, A + "claim.json": b"[]"}, "approved.json")
        self.no("a street moved", {Z + "b.json": None, A + "b.json": b"{}", A + "claim.json": b"{}"}, "taken away")

    def test_very_much_of_it(self):
        self.no("many files", {**{f"{A}s{i}.json": b"{}" for i in range(400)}, A + "claim.json": b"{}"}, "at most 200", draft=True)
        self.no("a big file", {A + "a.json": b" " * 3_000_001, A + "claim.json": b"{}"}, A + "a.json: larger than 3 MB")  # (with its whole path: said before it is read)
        self.no("deep", {A + "a.json": b'{"a":' * 5000 + b"1" + b"}" * 5000, A + "claim.json": b"{}"})
        self.no("a very long figure", {A + "a.json": b'{"a":' + b"9" * 5000 + b"}", A + "claim.json": b"{}"})
        self.no("no text", {A + "a.json": b"\xff\xfe\x00", A + "claim.json": b"{}"}, "cannot be read")

    def test_json_that_readers_take_differently(self):
        for t in ('{"a":NaN}', '{"a":-Infinity}', '{"a":1e999}', '{"a":1,"a":2}', '{"a":{"b":1,"b":2}}', "[]", "1"):
            with self.subTest(t):
                self.assertTrue(any("not a JSON object" in e for e in check.cluster({"a.json": t})[0]))
        self.assertEqual(check.read('{"a":[1,2.5,"x"]}'), {"a": [1, 2.5, "x"]})

    def test_the_proof_picture_is_what_the_data_gives(self):
        d = ROOT / M / "hcm-68-78"
        F = {str(p.relative_to(d)): p.read_text() for p in d.rglob("*") if p.is_file()}
        s, p = F["duong-so-25.json"], "proof/duong-so-25-plan.svg"
        self.assertEqual(F[p], check.plan(check.read(s)))
        said = lambda **k: " ".join(check.cluster({**F, **k})[0])
        self.assertNotIn("proof", said())
        self.assertIn("a proof picture of no street here", said(**{"proof/x-plan.svg": "<svg/>"}))
        with unittest.mock.patch.object(check, "street", return_value=[]), unittest.mock.patch.object(check, "second", return_value=[]), unittest.mock.patch.object(check, "scene", return_value=[]):
            self.assertNotIn("proof", said())
            for bad in ("<x:script>1</x:script></svg>", "<!-- -->\n</svg>", " </svg>"):
                self.assertIn("not the one this data gives", said(**{p: F[p].replace("</svg>", bad)}))

    def test_the_reviewers_list(self):
        f = Path(self.tmp.name) / "summary.md"
        with unittest.mock.patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(f)}):
            self.gate({A + "a.json": b"{}", A + "claim.json": b"{}"})
            self.assertIn("Not yet", f.read_text())
            self.assertNotIn("[x]", f.read_text())
            with unittest.mock.patch.object(check, "cluster", return_value=([], [])), unittest.mock.patch.object(check, "joins", return_value=[]):
                self.assertTrue(*self.gate({A + "a.json": b"{}", A + "claim.json": b"{}"}))
        self.assertEqual((f.read_text().count("[x]"), f.read_text().count("[ ]")), (len(check.MACHINE), len(check.EYE)))

    def test_words_for_the_log(self):
        for s in ("a\n::error::b", "::stop-commands::x", "##[add-mask]a", "a\r::set-output name=x::y", "\u2028::x::", "\u202eabc", "a\x1b[2J"):
            t = "  NO   " + rights.clean(s)
            self.assertNotRegex(t, r"::|##\[|[\r\n\x1b\u2028\u202e]")
        self.assertEqual(rights.clean("đường số 25: Lê Lợi"), "đường số 25: Lê Lợi")
        ok, said = self.gate({"a\n::error title=x::y": b"1"}, title="x")
        self.assertNotRegex(said, r"(?m)^\s*::")

    def test_sign_off_is_ones_own(self):
        f = {A + "claim.json": b"{}"}
        for m in ("x", "x\n\nSigned-off-by: b", "x\n\nSigned-off-by: b <b@example.org>", "Signed-off-by a@example.org"):
            self.no(m, f, "sign-off", msg=m, draft=True)
        first = self.commit(f, msg="no sign-off")
        self.no("an earlier commit", {A + "claim.json": b'{"a":1}'}, "sign-off", on=first, draft=True)

    def test_members_and_the_owner(self):
        f, k = {"tools/blender/vnkit.py": b"2", "data/entity-review.json": b"{}"}, dict(title="x")
        self.assertTrue(*self.gate(f, who=("friend", "COLLABORATOR"), **k))
        self.assertTrue(*self.gate({M + "approved.json": b"[1]"}, who=("friend", "COLLABORATOR"), **k))  # (theirs too; the code owner looks at it: CODEOWNERS)
        self.assertIn("/web/data/game/measured/ @", (ROOT / ".github/CODEOWNERS").read_text().split(rights.LOOKED_AT)[0])
        self.no("a member changes a rule", {"docs/agents/RULES.md": b"x"}, "only the owner", who=("friend", "COLLABORATOR"), **k)
        self.no("a member's name is no right", f, who=("friend", "CONTRIBUTOR"), **k)
        self.assertTrue(*self.gate({M + "approved.json": b"[1]"}, who=("zintaen", "OWNER"), **k))

    def test_the_workflow(self):
        w = (ROOT / ".github/workflows/street.yml").read_text()
        self.assertIn("ref: ${{ github.sha }}", w)  # (base.sha may be as old as the pull request)
        self.assertIn('"$(git rev-parse refs/street/pr)" = "$HEAD_SHA"', w)
        self.assertNotIn("secrets.", w)
        self.assertNotIn("write", w)
        for l in w.splitlines():
            if "${{" in l:
                self.assertRegex(l, r"^\s+(?!run:)(- )?[A-Za-z_-]+: ")  # nothing from outside is pasted into a script
        self.assertEqual(w.count("actions/checkout@"), w.count("ref: ${{ github.sha }}"))
        self.assertEqual(w.count("persist-credentials: false"), w.count("actions/checkout@"))
        self.assertNotIn("actions/cache", w)
        for m in re.findall(r"python3 (?:-I )?-m (pipeline\S*)", w):  # (a module that cannot be run says nothing and does nothing)
            f = ROOT / m.replace(".", "/")
            self.assertIn("__main__", (f / "__main__.py" if f.is_dir() else f.with_suffix(".py")).read_text(), m)

    def test_a_title_is_only_a_title(self):
        with unittest.mock.patch.object(check, "ci", lambda *a: a):
            for a, want in ((["none,x", "false", "--draft"], (["none", "x"], False, "--draft")), (["none,", "true", "--title"], (["none", ""], True, "--title")), ([], ([""], False, None))):
                self.assertEqual(check.main(["--ci", "A", "B", *a]), ("A", "B", *want))

    def test_which_streets_get_pictures(self):
        for files, want in (({A + "b.json": b"{}", A + "a.json": b"{}", A + "claim.json": b"{}"}, "hcm-01-02 a,b\n"), ({A + "claim.json": b"{}"}, ""), ({A + "a.json": b"{}", Z + "b.json": b"1"}, "")):
            with self.subTest(want), contextlib.redirect_stdout(io.StringIO()) as o, contextlib.redirect_stderr(io.StringIO()):
                real = rights.changes
                with unittest.mock.patch.object(check, "changes", lambda b, h: real(b, h, self.tmp.name)):
                    self.assertEqual(check.main(["--streets", self.main, self.commit(files)]), 0 if want else 1)
                self.assertEqual(o.getvalue(), want)


if __name__ == "__main__":
    unittest.main()
