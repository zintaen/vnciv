"""HQ is one server for work, assets and rules (pipeline/talk.py), and each kind of person may write what docs/agents/RULES.md gives them."""
import contextlib
import io
import json
import os
import shutil
import subprocess
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from pipeline import devapi, progress, review, talk

FREE = {"review", "take", "thumb", "validate-model"}
KEPT = {"entity", "edit", "approve-street", "file", "replace-model", "restore", "job"}
KEY = "veh=car_toyota_vios"
# a browser of nothing: every element is one that swallows all; what the page writes into it stays readable as its `h`
NO_DOM = r"""
const any = (own = {}) => new Proxy(function () {}, { get: (_, k) => k in own ? own[k] : k == "then" ? undefined : k == Symbol.toPrimitive ? () => "" : k == Symbol.iterator ? function* () {} : k == "contains" ? () => false : any(), set: (_, k, v) => (own[k] = v, true), apply: () => any(), has: () => true });
const els = {}, store = {}, el = (q) => els[q] ??= any();
globalThis.document = any({ querySelector: el, hidden: false, body: any(), documentElement: any() });
globalThis.window = any({ BOARD: undefined }); globalThis.getSelection = () => ({ isCollapsed: true });
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => delete store[k] };
globalThis.location = { hash: process.argv[1] || "", search: "", protocol: "http:", pathname: "/" };
globalThis.history = { state: null, replaceState: (a, b, u) => { if (u[0] == "#") location.hash = u; } }; history.pushState = history.replaceState;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} }); globalThis.addEventListener = () => {}; globalThis.innerWidth = 1440;
globalThis.fetch = () => new Promise(() => {}); globalThis.setInterval = globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {};
"""


@unittest.skipUnless(shutil.which("node"), "node not installed")
class Page(unittest.TestCase):
    """the page's own program, run without a browser"""

    def page(self, js, at="", **board):
        html = (Path(progress.__file__).with_name("progress.html")).read_text()
        self.assertNotIn("Hôm nay", html)
        B = {"items": [], "sessions": {}, "notes": {}, "checks": {}, "level": "owner", "versions": ["2099.12.9", "2099.12.10"], "talk": [], **board}
        code = NO_DOM + html.split("<script>\n")[1].split("</script>")[0] + f"\nB={json.dumps(B)};L=W.vi;const out=(()=>{{{js}}})();console.log(JSON.stringify(out));process.exit()"
        with tempfile.NamedTemporaryFile("w", suffix=".cjs") as f:
            f.write(code.replace("process.argv[1]", "process.argv[2]"))
            f.flush()
            r = subprocess.run(["node", f.name, at], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr[-800:])
        return json.loads(r.stdout)

    def test_old_addresses_of_hom_nay_lead_to_the_thing(self):
        for old, new in (("", ""), ("#h", "#w"), ("#h/12", "#12"), ("#h/m%2Fveh%3Dx", "#m/veh=x"), ("#h/m/veh=x", "#m/veh=x"), ("#h/q/mau-thuan-a", "#q/mau-thuan-a"), ("#m/veh=x", "#m/veh=x")):
            self.assertEqual(self.page("return[location.hash,where()]", old)[0], new, old)
        self.assertEqual(self.page("return where()", "#h/m%2Fveh%3Dx"), {"p": "m", "id": "veh=x"})
        self.assertEqual(self.page("return where()", "")["p"], "w")

    WAIT = """KHO={role:"owner",at:now(),doing:{},classes:{},marks:{veh_ok:{mark:"ok"},fixed:{mark:"fix"},old:{mark:"ok"}},models:Object.fromEntries(Object.entries({
      ready:[8,8],unseen:[7,8],begun:[0,7],veh_ok:[8,8],fixed:[8,8],old:[7,8],redo:[3,8]}).map(([k,[d,n]])=>[k,{name:k,cls:"thing",seen:0,redo:k=="redo",stale:k=="old",steps:Array.from({length:8},(_,i)=>({n:i+1,ok:i>=n?null:i<d}))}]))};
      LUAT={conflicts:[{id:"a",title:"A"},{id:"b",title:"B"}],entries:[],at:now()};"""

    def test_a_model_waits_only_when_it_is_finished_and_was_looked_at(self):
        # (unseen: only the eighth step, the second viewer's, is open)
        self.assertEqual(self.page(self.WAIT + "return Object.fromEntries(Object.keys(KHO.models).map(k=>[k,mst(k)]))"),
                         {"ready": "wait", "unseen": "new", "begun": "new", "veh_ok": "ok", "fixed": "fix", "old": "new", "redo": "redo"})

    def test_each_thing_that_waits_is_there_once(self):
        x = {"group": "2099.12.9", "role": "FIX", "rev": 0, "at_time": 1}
        I = [{**x, "n": 1, "title": "ask", "state": "open", "options": [["a", "b", "c"]], "context": "", "advice": ""}, {**x, "n": 2, "title": "new", "state": "mended", "files": ["a.jpg"], "rev": 1, "passed": 5},
             {**x, "n": 3, "title": "plain", "state": "open"}, {**x, "n": 4, "title": "answered", "state": "open", "options": [["a", "b", "c"]], "answer": "a", "context": "", "advice": ""}]
        rows, count, tabs, after = self.page(self.WAIT + """draw();const r=ROW.map(r=>r.k),n=count8(),p=$("#parts").h;B.seen={2:1};seen={2:1};row9();return[r,n,p,ROW.map(r=>[r.k,r.done]).filter(a=>a[1])]""", items=I, rules={"mau-thuan-b": {"choice": "x"}})
        self.assertEqual((rows, count), (["1", "2", "m/ready", "q/mau-thuan-a"], 4))
        self.assertEqual(tabs.count('class="cnt"'), 1)  # (counted at one place only)
        self.assertEqual(tabs.count("<a "), 3)
        self.assertEqual(after, [["2", True]])  # what is done keeps its place: one sees how far one is
        text = self.page("""KHO={role:"owner",at:now(),doing:{},classes:{},marks:{},models:{}};LUAT={conflicts:[],entries:[],at:now()};draw();return[count8(),$("#list").h,$("#day").hidden]""", items=[I[2]])
        self.assertEqual((text[0], "Không có gì chờ bạn." in text[1], text[2]), (0, True, True))

    def test_one_true_state_of_the_agent(self):
        S = self.page("const O=[];for(const w of[0,1,2])for(const i of[0,1])for(const c of[0,1])for(const e of[0,1])O.push([w,i,c,e,L.sum(w,i,c,e)]);return O")
        for w, i, c, e, t in S:
            self.assertEqual(sum(k in t for k in ("cần bạn", "đang làm", "đang rảnh", "chưa nghe", "chưa mở")), 1, t)
            self.assertTrue(("cần bạn" in t) == bool(c) and ("đang làm" in t) == bool(w and not c), t)

    def test_a_closed_version_and_what_a_release_waits_for(self):
        x = {"role": "FIX", "rev": 0, "at_time": 1, "title": "t"}
        I = [{**x, "n": 1, "group": "2099.12.8", "state": "done"}, {**x, "n": 2, "group": "2099.12.8", "state": "merged"}, {**x, "n": 3, "group": "2099.12.9", "state": "open"}]
        t = time.time()
        closed, work = self.page('row9();far();return $("#far").h', items=I, notes={"2099.12.8": "tin cũ", "2099.12.9": "tin mới"}, note_at={"2099.12.8": t - 90000, "2099.12.9": t},
                                 release={"2099.12.8": {"checks": ["404 trên 405", t], "owner": ["đồng ý phát hành", t]}}).split('<div class="vtop">')[1:]
        self.assertIn("đã đóng", closed)
        self.assertIn("1 xong, 1 chờ kiểm lần cuối<", closed)  # only what belongs to it
        self.assertIn("404 trên 405", closed)
        self.assertIn("đồng ý phát hành", closed)
        self.assertNotIn("tin cũ", closed)  # (nobody wrote it again for a day)
        self.assertNotIn("đã đóng", work)
        self.assertIn("tin mới", work)


class Parts(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        for p in (mock.patch.dict(os.environ, VNCIV_PROGRESS=t.name), mock.patch("pipeline.progress.wake")):
            p.start()
            self.addCleanup(p.stop)
        with progress.board():
            pass
        talk.PORTS = (0,)  # (a server lives as long as the tests: ten of them would leave START no address)
        self.url = talk.serve(progress.board, progress.home, progress.live)

    def ask(self, path, body=None, **h):
        r = urllib.request.Request(self.url + path, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json", "Origin": self.url[:-1], **h})
        try:
            with urllib.request.urlopen(r) as a:
                return a.status, a.read(), a.headers
        except urllib.error.HTTPError as e:
            with e:
                return e.code, e.read(), e.headers

    def as_(self, who):
        """who GitHub says is logged in here"""
        devapi._level[0] = 0
        p = mock.patch("pipeline.rights.level", return_value=who)
        p.start()
        self.addCleanup(devapi._level.__setitem__, 0, 0)
        self.addCleanup(p.stop)

    def test_one_address_for_the_three(self):
        for path, kind in (("", "text/html"), ("data.js", "javascript"), ("wiki.json", "json"), ("dev/assets.html?hq=1", "text/html"), ("dev-api/standard", "json"), ("js/core/util.js", "javascript")):
            code, _, h = self.ask(path)
            self.assertEqual((code, kind in h["Content-Type"]), (200, True), path)
        self.assertEqual(self.ask("")[2]["X-Frame-Options"], "DENY")
        self.assertEqual(self.ask("dev/assets.html")[2]["X-Frame-Options"], "SAMEORIGIN")  # it stands inside HQ
        self.assertGreater(len(json.loads(self.ask("wiki.json")[1])["entries"]), 200)
        for path in ("sw.js", "dev/", "board.json", "../pipeline/talk.py", "%2e%2e/pipeline/talk.py", "files/../board.json"):
            self.assertEqual(self.ask(path)[0], 404, path)
        for path in ("dev/assets.html", "wiki.json", "dev-api/standard"):
            self.assertEqual(self.ask(path, Host="evil.example")[0], 403, path)
        self.assertEqual(self.ask("dev-api/review", {}, Origin="http://evil.example")[0], 403)

    def test_owner_writes_everything(self):
        self.as_("owner")
        self.assertEqual({p for p in FREE | KEPT if self.ask("dev-api/" + p, [])[0] == 403}, set())
        self.assertEqual(json.loads(self.ask("dev-api/standard")[1])["role"], "owner")
        self.assertEqual(self.mark("owner"), "ok")

    def test_member_writes_all_but_the_owners_yes(self):
        self.as_("member")
        self.assertEqual({p for p in FREE | KEPT if self.ask("dev-api/" + p, [])[0] == 403}, {"approve-street"})
        self.assertEqual(json.loads(self.ask("dev-api/standard")[1])["level"], "member")
        self.assertEqual(self.mark("member"), "recheck")

    def test_who_takes_in_a_contribution(self):
        """HQ 255, at the server: the owner and a main developer; the "Đạt" of a model and the yes to a street stay the owner's (the two tests above)"""
        n = len(review.EYE["street"])
        for who, code in (("owner", 200), ("member", 200), ("outside", 403), (None, 403)):
            Path(os.environ["VNCIV_PROGRESS"], "contributions.json").write_text(json.dumps({"at": 1, "rows": [{"n": 7, "kind": "street", "what": "hcm-01-02", "title": "[street] hcm-01-02", "who": "khach", "url": "", "draft": False, "sha": "a" * 40, "days": 0,
                "state": "ready", "words": "", "table": [{"t": "x", "ok": True, "why": ""}], "pairs": [{"t": "x", "img": "/x.jpg"}]}]}))
            self.as_(who)
            with mock.patch.object(devapi, "OWNER_KEY", mock.Mock(exists=lambda: False)):
                self.assertEqual(self.ask("dev-api/contribution", {"n": 7, "sha": "a" * 40, "do": "accept", "eye": [True] * n})[0], code, who)

    def test_the_table_says_what_the_server_does(self):
        """every line of "Ai được làm gì" in the help, tried at the server as each of the three"""
        def item(**kw):
            with progress.board() as B:
                B["items"][:] = [{"n": 1, "role": "TALK", "title": "?", "state": "open", "group": "TALK", **kw}]

        def new(role, who):
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                try:
                    progress.main(["new", role, "x"])
                except SystemExit:
                    return False
            return True

        def marked(owners, mine, who):
            """what is left of the owner's mark after `who` wrote or deleted, in a folder of its own"""
            with tempfile.TemporaryDirectory() as t:
                out = Path(t)
                (out / "data").mkdir()
                if owners:
                    devapi.save_review({"marks": {KEY: {"mark": "fix", "fault": "a"}}}, devapi.ROOT, out)
                try:
                    if not owners:
                        devapi.save_review({"marks": {KEY: {"mark": "recheck"}}}, devapi.ROOT, out, who)
                    return devapi.save_review({"marks": {KEY: mine}}, devapi.ROOT, out, who)["marks"].get(KEY)
                except devapi.Bad:
                    return False
        ok = lambda path, body: self.ask(path, body)[0] == 204  # noqa: E731
        api = lambda path: self.ask("dev-api/" + path, [])[0] != 403  # noqa: E731
        T = {"look": lambda w: all(self.ask(p)[0] == 200 for p in ("data.js", "wiki.json", "dev-api/standard")),
             "write": lambda w: (item(), ok("say", {"n": 1, "text": "chào"}))[1],
             "build": lambda w: new("BUILD", w) and api("take"),
             "report": lambda w: self.ask("dev-api/report", {"title": "Xe đi xuyên nhà", "steps": "Mở phố", "seen": "Xe xuyên tường", "area": "play"})[0] == 200,
             "task": lambda w: (item(), ok("say", {"n": 1, "task": True}))[1] and new("FIX", w) and new("FEAT", w),
             "remark": lambda w: bool(marked(False, {"mark": "fix", "fault": "x"}, w)) and api("review"),
             "decide": lambda w: (item(options=[["Có", "a", "b"], ["Không", "a", "b"]]), ok("say", {"n": 1, "pick": 1}))[1] and ok("say", {"n": 0, "rule": "a", "choice": "x"}),
             "edit": lambda w: all(api(p) for p in ("entity", "edit", "file", "replace-model", "restore", "job")),
             "own": lambda w: marked(False, None, w) is None,
             "theirs": lambda w: marked(True, None, w) is None,
             "accept": lambda w: api("contribution"),
             "issue": lambda w: api("issue"),
             "good": lambda w: marked(False, {"mark": "ok"}, w)["mark"] == "ok",
             "street": lambda w: api("approve-street")}
        self.assertEqual([r["id"] for r in talk.RIGHTS], list(T))
        self.assertEqual(json.loads(self.ask("rights.json")[1])[0]["id"], "look")
        for who in ("owner", "member", "outside"):
            self.as_(who)
            with progress.board() as B:
                B["level"] = who
            for r in talk.RIGHTS:
                self.assertEqual(T[r["id"]](who), who in r["who"], (who, r["id"]))

    def test_the_guides_open(self):
        for f in ("BUILD_GUIDE.md", "MAINTAINER_GUIDE.md"):
            self.assertEqual(self.ask("guide/" + f)[0], 200 if (devapi.ROOT / "docs" / f).exists() else 404, f)
        for f in ("CONTRIBUTING.md", "../agents/RULES.md", "%2e%2e/README.md"):
            self.assertEqual(self.ask("guide/" + f)[0], 404, f)

    def test_who_answers_a_question(self):
        for who, may in (("owner", 204), ("member", 204), (None, 204), ("outside", 403)):  # (None: START never ran on this board)
            with progress.board() as B:
                B["items"][:] = [{"n": n, "role": "TALK", "title": "?", "state": "open", "options": [["Có", "a", "b"], ["Không", "a", "b"]], **a} for n, a in ((1, {}), (2, {"answer": "Có"}))]
                B["level"] = who
            self.assertEqual([self.ask("say", {"n": 1, "pick": 1})[0], self.ask("say", {"n": 2, "undo": True})[0], self.ask("say", {"n": 1, "text": "chào"})[0]], [may, may, 204], who)
            with progress.board() as B:
                self.assertEqual([x.get("answer") for x in B["items"]], ["Không", None] if may == 204 else [None, "Có"], who)

    def test_a_rule_is_decided_and_taken_back(self):
        """part Quy luật: what is chosen or proposed is kept on the board and told to the agent; an outside person cannot"""
        v = {"n": 0, "rule": "walk-speed", "choice": "1,4 → 1,5 m/s", "text": "Đề nghị đổi"}
        for who, may in (("outside", 403), ("owner", 204)):
            with progress.board() as B:
                B["level"] = who
            self.assertEqual(self.ask("say", v)[0], may)
        with progress.board() as B:
            self.assertEqual((B["rules"]["walk-speed"]["choice"], [m["text"] for m in B["talk"]]), ("1,4 → 1,5 m/s", ["Đề nghị đổi"]))
        self.assertEqual([self.ask("say", {**v, **bad})[0] for bad in ({"rule": "../x"}, {"choice": " "}, {"rule": "never-said", "undo": True})], [400] * 3)
        self.assertEqual(self.ask("say", {"n": 0, "rule": "walk-speed", "undo": True})[0], 204)
        with progress.board() as B:
            self.assertEqual((B["rules"], B["talk"]), ({}, []))  # nobody had read it: it was never said

    def test_choices_about_rules_come_as_one_message(self):
        unread = lambda B: progress.talk.unread(B, lambda *_: False, "x")
        for r in "abc":
            self.assertEqual(self.ask("say", {"n": 0, "rule": r, "choice": "một", "text": f"{r}: một"})[0], 204)
        self.ask("say", {"n": 0, "rule": "b", "undo": True})
        with progress.board() as B:
            self.assertEqual(([m["text"] for m in B["talk"]], unread(B)), (["a: một\nc: một"], []))  # (still choosing)
            B["talk"][0]["hold"] = 0
            self.assertEqual(len(unread(B)), 1)
            B["talk"][0]["got"] = 1
        self.ask("say", {"n": 0, "rule": "a", "undo": True})  # read already: taking it back is a message
        with progress.board() as B:
            self.assertEqual((len(B["talk"]), "Rút lại" in B["talk"][1]["text"], sorted(B["rules"])), (2, True, ["c"]))

    def test_a_talk_made_a_task_by_mistake(self):
        with progress.board() as B:
            B["level"] = "owner"
            B["items"][:] = [{"n": 1, "role": "TALK", "title": "?", "state": "talk", "group": ""}]
        self.assertEqual([self.ask("say", {"n": 1, **v})[0] for v in ({"task": True}, {"undo": True})], [204, 204])
        with progress.board() as B:
            self.assertEqual({k: B["items"][0].get(k) for k in ("role", "state", "was")}, {"role": "TALK", "state": "talk", "was": None})
        self.ask("say", {"n": 1, "task": True})
        with progress.board() as B:
            B["items"][0]["state"] = "doing"
        self.assertEqual(self.ask("say", {"n": 1, "undo": True})[0], 400)  # begun: too late

    def test_community_has_only_what_build_needs(self):
        self.as_("outside")
        self.assertEqual({p for p in FREE | KEPT if self.ask("dev-api/" + p, [])[0] == 403}, KEPT)
        self.assertEqual(json.loads(self.ask("dev-api/standard")[1])["level"], "outside")
        self.assertEqual(self.mark("outside"), "recheck")

    def test_github_silent(self):
        for there, who in ((True, "owner"), (False, "outside")):
            self.as_(None)
            with mock.patch.object(devapi, "OWNER_KEY", mock.Mock(exists=lambda there=there: there)):
                self.assertEqual(devapi.level(False, {"as": "owner"}), who)

    def mark(self, who):
        """what a "good" of theirs is saved as, in the sandbox"""
        code, b, _ = self.ask(f"dev-api/review?sandbox=1&as={who}", {"marks": {KEY: {"mark": "ok"}}})
        self.assertEqual(code, 200, b)
        return json.loads(b)["marks"][KEY]["mark"]


if __name__ == "__main__":
    unittest.main()
