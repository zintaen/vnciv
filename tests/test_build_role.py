"""The BUILD role (pipeline/street): the gate refuses what must not land, claims are fair, the second reader is blind."""
import copy
import datetime as dt
import json
import re
import subprocess
import tempfile
import types
import unittest
import unittest.mock
from pathlib import Path

from pipeline.street import check, dated, place, plan, proof, reread, rules, state, work
from tests import small_street

T = dict(newest=None, src="read", date="2025-08-21", photo="123456789012345", conf=.8)
S = dict(id="x", name="X", looked=dict(photos="2025-09-20", osm="2025-09-20"), axis=[[106.7, 10.77], [106.701, 10.77]], length=109.4, day="2025-08-21", sources=["mapillary", "osm"], inferred=0,
         kerbs=[dict(T, a0=0, a1=110, left=4, right=-4)], openings=[dict(T, side="left", a0=40, a1=46)],
         fronts=[dict(T, side="left", a0=5 * i, a1=5 * i + 5, o=7, top=3.5 * (1 + i % 4), storeys=1 + i % 4, mat="render", age="worn", reveal=.1, seen="photo", no="not readable" if i > 3 else str(2 * i), shops=[]) for i in (1, 2, 3, 4, 10, 11)],
         trees=[dict(T, a=a, o=5, sp="unknown", d=.3) for a in (10, 20, 30, 60, 70)], lamps=[dict(T, a=a, o=-5, h=7) for a in (15, 45, 75)],
         signs=[dict(T, a=33, o=5, y=2.5, code="P.131a", on="pole")], marks=[], covers=[], bays=[], furniture=[], paving=[],
         colours=dict(way="balanced-1", photos={"123456789012345": dict(gain=[1, 1, 1], by=["asphalt"])}))
if check.colours is None:  # (docs/STREET_COLOURS.md is not here yet: the street check then says no, whatever the data)
    def setUpModule():
        check.colours = types.SimpleNamespace(check=lambda D: [], seams=lambda S: [], balanced=copy.deepcopy)

    def tearDownModule():
        check.colours = None

def counted(D):
    """The table of a street that was counted right."""
    n = {k: len([x for p in r["in"] for x in check.pick(D, p)]) for k, r in rules.KINDS.items()}
    return {**D, "rules": rules.version(), "frame": check.FRAME, "complete": {k: dict(state="counted", first=v, second=v, final=v) if v else dict(state="none") for k, v in n.items()}}


S = counted(S)


def broken(**k):
    D = {**copy.deepcopy(S), **k}
    return check.street(D if "complete" in k else counted(D))


class Gate(unittest.TestCase):
    def test_good_street_passes(self):
        self.assertEqual(check.street(S), [])

    def test_geometry(self):
        for word, k in (("carriageway", dict(trees=[dict(T, a=30, o=0)])), ("side street", dict(fronts=[dict(T, side="left", a0=35, a1=45, o=7)])),
                        ("overlap", dict(fronts=[dict(T, side="left", a0=5, a1=12, o=7), dict(T, side="left", a0=10, a1=15, o=7)])),
                        ("wide", dict(kerbs=[dict(a0=0, a1=110, left=40, right=-40)])), ("within", dict(trees=[dict(T, a=30, o=5), dict(T, a=30.2, o=5)]))):
            self.assertTrue(any(word in e for e in broken(**k)), word)

    def test_no_kind_is_left_out_silently(self):
        C = S["complete"]
        self.assertTrue(any("signs is not mentioned" in e for e in broken(complete={k: v for k, v in C.items() if k != "signs"})))
        self.assertTrue(any("trees says 4" in e for e in broken(complete={**C, "trees": dict(state="counted", first=4, second=4, final=4)})))
        self.assertTrue(any("note" in e for e in broken(complete={**C, "trees": dict(state="counted", first=5, second=9, final=5)})))
        self.assertTrue(any("note" in e for e in broken(complete={**C, "pits": dict(state="not visible")})))
        self.assertTrue(any("two independent" in e for e in broken(complete={**C, "trees": dict(state="counted", final=5)})))
        self.assertTrue(any("house number" in e for e in broken(fronts=[{k: v for k, v in S["fronts"][0].items() if k != "no"}])))
        self.assertTrue(any("without `light`" in e for e in broken(fronts=[dict(S["fronts"][0], shops=[dict(sign=dict(text="A", date="2025-01-01"))])])))

    def test_the_newest_source_first(self):
        t = S["trees"][0]
        new = dict(photo="123456789012346", date="2025-09-17")
        why = lambda **k: [e for e in broken(trees=[{**t, **k}] + S["trees"][1:])]
        self.assertTrue(any("older photo" in e for e in why(newest=new)))
        self.assertEqual(why(newest=new, date="2025-09-17"), [])
        self.assertEqual(why(newest=new, older=dict(why="hidden", to="2025-09-17")), [])
        self.assertTrue(any("older photo" in e for e in why(newest=new, older=dict(why="hidden", to="2025-08-30"))))
        self.assertTrue(any("needs `why`" in e for e in why(newest=new, older=dict(why="lazy", to="2025-09-17"))))
        self.assertTrue(any("inferred where" in e for e in why(newest=new, src="inferred")))
        self.assertTrue(any("not compared" in e for e in broken(trees=[{k: v for k, v in t.items() if k != "newest"}] + S["trees"][1:])))
        self.assertTrue(any("have no day" in e for e in broken(kerbs=[{k: v for k, v in S["kerbs"][0].items() if k != "date"}])))
        from pipeline.street.measure.judge import put
        D = dict(trees=[dict(t, newest=new)])
        Q = [dict(q=0, kind="trees", n=0, looks=[[t["photo"], t["date"], [0, 0, 0], 20], [new["photo"], new["date"], [0, 0, 0], 20]])]
        put(D, Q, [dict(q=0, conf=.9, look=2)])
        self.assertEqual((D["trees"][0]["date"], D["trees"][0]["sized"]["date"]), ("2025-09-17", "2025-08-21"))
        D = dict(trees=[dict(t, newest=new)])
        put(D, Q, [dict(q=0, older="hidden")])
        self.assertEqual((D["trees"][0]["date"], D["trees"][0]["older"]), (t["date"], dict(why="hidden", to="2025-09-17")))

    def test_what_things_are_made_of(self):
        f = S["fronts"][0]
        b = dict(text="A", date="2025-01-01", light="box", make="film", body="film", age="worn", mount="wall", newest=None, depth=.2, lit=None, seen="photo", photo="1234567890123456", readers=2, **{"raise": 0})
        self.assertEqual(broken(fronts=[dict(f, shops=[dict(sign=b)])] + S["fronts"][1:], ), broken(fronts=S["fronts"]))
        for word, g in (("`seen`", {k: v for k, v in f.items() if k != "seen"}), ("not on the list", dict(f, mat="marble")), ("without reveal", dict(f, reveal=None)),
                        ("second witness", dict(f, top=30)), ("without lit", dict(f, shops=[dict(sign={k: v for k, v in b.items() if k != "lit"})])),
                        ("only one reader", dict(f, shops=[dict(sign=dict(b, readers=1))]))):
            self.assertTrue(any(word in e for e in broken(fronts=[g])), word)
        for word, g in (("which photo", dict(b, photo=None)), ("plainest", dict(b, seen="inferred", lit="on")), ("plainest", dict(b, seen="inferred", make="letters")), ("not assessed", dict(b, seen="unknown")), ("without mount", dict(b, mount=None))):
            self.assertTrue(any(word in e for e in broken(fronts=[dict(f, shops=[dict(sign=g)])])), word)
        D = dict(fronts=[dict(f, shops=[dict(sign=dict(b, make=m)) for m in ["letters"] * 8 + ["film"] * 2])])
        self.assertEqual((len(check.alike(D)), len(check.alike(dict(fronts=[dict(f, shops=D["fronts"][0]["shops"][4:])])))), (1, 0))
        self.assertFalse(any("second witness" in e for e in broken(fronts=[dict(f, top=30, photos=["1234567890123456", "2234567890123456"])])))

    def test_days_and_lengths_are_no_phone_numbers(self):
        for t in ("print seen 2026-05-13, before 2024-05-11", "window 193.7-195.0"):
            self.assertFalse(check.phone(t), t)
        for t in ("0901 234 567", "(028) 3821-1234", "since 2024-05-11 call 0901234567"):
            self.assertTrue(check.phone(t), t)

    def test_the_sentence_for_the_player_says_how_old(self):
        from pipeline.street import dated
        D = lambda *m: dict(fronts=[], signs=[dict(date=f"{x}-05") for x in m])
        self.assertEqual(dated.asof(D(*["2025-08"] * 6, *["2025-09"] * 5, "2024-05")), "theo ảnh tháng 8 và 9/2025, vài thứ từ tháng 5/2024")
        self.assertEqual(dated.asof(D("2025-08", "2025-08", "2025-08", "2024-05", "2025-02")), "theo ảnh tháng 8/2025, gần một nửa từ tháng 5/2024 đến 2/2025")
        self.assertIsNone(dated.asof(D()))

    def test_materials_reach_the_street_and_the_game_file_loses_nothing(self):
        from pipeline.street import game
        from pipeline.street.measure.materials import put
        f = dict(S["fronts"][0], shops=[dict(a0=1, a1=5, sign=dict(text="Bánh Mì", src="measured"))])
        D, m = dict(copy.deepcopy(S), fronts=[f]), (f["a0"] + f["a1"]) / 2
        R = [dict(kind="front", side=f["side"], a=m, mat="brick", age="worn", seen="photo", photo="1", date="2025-01-01"),
             dict(kind="sign", side=f["side"], a=3, text="BÁNH MÌ 24", make="film", lit=None, seen="photo", photo="1", date="2025-01-01"),
             dict(kind="part", side=f["side"], a=m, t="pier", mat="stone", seen="photo", photo="2", date="2025-01-02")]
        self.assertEqual([r["kind"] for r in put(D, R)], ["part"])
        once = copy.deepcopy(D)
        put(D, R)
        self.assertEqual(once, D)
        self.assertEqual((f["mat"], f["shops"][0]["sign"]["make"], f["also"][0]["t"]), ("brick", "film", "pier"))
        g, F = game.small(D)
        self.assertEqual((F["photos"], F["fronts"][0]["photo"], F["fronts"][0]["also"][0]["photo"]), ([["123456789012345", "2025-08-21"], ["1", "2025-01-01"], ["2", "2025-01-02"]], 0, 2))
        self.assertEqual(f["mat_seen"], dict(photo="1", date="2025-01-01"))  # (an older look at the material does not take the newer day away)
        self.assertNotIn("src", F["fronts"][0]["shops"][0]["sign"])
        self.assertEqual({k: D[k] for k in g}, g)
        self.assertEqual(set(D) - set(g) - set(F) - set(game.PROOF), set())

    def test_the_page_and_the_limits_agree(self):
        t = (check.ROOT / rules.FILES[0]).read_text()
        shown = dict(re.findall(r"^\| `(\w+)` \| [^|]+ \| ([\d. to]+?)(?: m| %| degree)? \|$", t, re.M))
        want = {k: " to ".join(map(str, v)) if isinstance(v, list) else str(v) for k, v in rules.LIMITS.items() if not isinstance(v, dict) and not (isinstance(v, list) and isinstance(v[0], str))}
        self.assertEqual(shown, want)
        for k, v in rules.LIMITS.items():
            if isinstance(v, list) and isinstance(v[0], str):
                self.assertIn(f"- `{k}`: " + ", ".join(v) + "\n", t)
        for part in (t[t.index("## Gate"):t.index("## 1.")], t[t.index("## 4."):t.index("## 5.")]):
            self.assertEqual(re.findall(r"\d[\d.]* (?:m|%|degrees?)\b", part), [], "limits belong in limits.json")
        for k, r in rules.KINDS.items():
            row = next(l for l in t.splitlines() if l.startswith("| ") and f"`{k}`" in l.split("|")[1])
            self.assertIn(f"| {r['doubt']} |", row)

    def test_two_readings_of_materials(self):
        from pipeline.street.measure import materials as M
        R = [dict(side="left", a=1, kind="front", mat="tile", age="new", y=5), dict(side="left", a=2, kind="sign", text="A", make="film", y=4, date="2025-01-01")]
        self.assertEqual([q["height_m"] for q in M.ask(R)], [5, 4])
        with self.assertRaises(SystemExit):
            M.ask([dict(R[0], y=None)])
        A = [dict(mat="tile", age="worn"), dict(make="letters", body="film")]
        self.assertEqual(len(M.settle(R, A, {})[1]), 1)  # nobody decided: it stops
        got, todo = M.settle(R, A, {"1": {"set": {"make": "letters"}, "why": "edges show"}})
        self.assertEqual((todo, got[0]["agree"], got[0]["unsure"], got[1]["agree"], got[1]["make"], got[1]["second"]), ([], True, ["age"], False, "letters", "letters"))

    def test_only_ordinary_photos_is_map_only(self):
        self.assertTrue(rules.measurable(dict(m=100, round=60)))
        self.assertFalse(rules.measurable(dict(m=100, round=10, flat=90)))

    def test_old_rules_are_refused(self):
        self.assertTrue(any("checked by the rules" in e for e in check.street({**S, "rules": "000000000000"})))
        self.assertEqual(state.one(json.dumps({**S, "rules": "0"}), set(), rules.version())[0]["state"], "again")
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            up, me = d / "up", d / "me"
            for f in rules.FILES:
                (up / f).parent.mkdir(parents=True, exist_ok=True)
                (up / f).write_bytes((check.ROOT / f).read_bytes())
            g = lambda *a, cwd=up: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *a], cwd=cwd, check=True, capture_output=True)
            g("init", "-qb", "main"), g("add", "."), g("commit", "-qm", "1"), g("clone", "-q", str(up), str(me))
            self.assertIsNone(rules.newest(me))
            old = rules.version(cwd=me)
            (up / rules.FILES[2]).write_text(json.dumps({**rules.LIMITS, "axis_m": 9})), g("commit", "-qam", "2")
            self.assertIn("older", rules.newest(me))
            self.assertIn("changed: axis_m", rules.changed(old, cwd=up))

    def test_judging_fills_in_what_was_seen_and_leaves_the_rest_open(self):
        from pipeline.street.measure.judge import UNREAD, put
        self.assertEqual(UNREAD, check.UNREAD)
        D = {"signs": [{"a": 1, "src": "auto"}, {"a": 2}, {"a": 3}]}
        Q = [{"kind": "signs", "n": i, "looks": [["123456789012345", "2025-08-21", [0, 0, 0], 30], None]} for i in (0, 1, 2)]
        self.assertEqual(put(D, Q, [{"q": 0, "conf": .9, "look": 1}, {"q": 1, "conf": None}, {"q": 2, "gone": True}]), (2, 1))
        self.assertEqual(D["signs"], [{"a": 1, "src": "read", "conf": .9, "photo": "123456789012345", "date": "2025-08-21"}, {"a": 2, "judged": False}])

    def test_what_only_the_machine_has_seen_is_refused(self):
        E = broken(lamps=[dict(t, src="auto") for t in S["lamps"]], trees=[dict(t, src="auto") for t in S["trees"]])
        self.assertEqual(sum("only the machine" in e for e in E), 3)  # (the lamps, not the trees)

    def test_a_round_corner_is_no_carriageway(self):
        D = {"kerbs": [{"a0": 0, "a1": 50, "left": 3, "right": -3}], "kerb_line": {"left": [[0, 3], [10, 3], [20, 0]]}}
        self.assertEqual([check.edge(D, a, "left") for a in (5, 15, 30)], [3, 1.5, 3])
        self.assertEqual(check.edge(D, 15, "right"), -3)

    def test_every_item_says_where_it_was_seen(self):
        for k, w in (("photo", "photo id"), ("date", "date"), ("conf", "certainty"), ("src", "src")):
            t = {q: v for q, v in T.items() if q != k}
            self.assertTrue(any(w in e for e in broken(trees=[dict(t, a=10, o=5)])), k)
        self.assertTrue(any("guessed" in e for e in broken(trees=[dict(a=10, o=5, src="inferred")])))

    def test_no_street_brings_its_own_light(self):
        no = ["colours are not balanced yet (docs/STREET_COLOURS.md)"]
        self.assertEqual(broken(colours={}), no)
        self.assertEqual(len(broken(colours=dict(S["colours"], done=True))), 1)
        self.assertIn("phone", broken(colours=dict(S["colours"], photos={"0901234567": dict(gain=[1, 1, 1], by=["asphalt"])}))[0])  # (an id is no way round the text rules)
        with unittest.mock.patch.object(check, "colours", None):
            self.assertEqual(check.street(S), no)

    def test_text_is_only_text(self):
        for t in ("call 0901 234 567", "0901234567", "see https://x.y", "<b>x</b>", "a\u202eb"):
            self.assertTrue(broken(signs=[dict(T, a=33, o=5, text=t)]), t)
        self.assertTrue(broken(sources=["mapillary", "google street view"]))  # (the name is google_look)
        self.assertEqual(broken(sources=["mapillary", "google_look"]), broken())
        only = {**S, "trees": [{**t, "photo": "google_look"} for t in S["trees"]]}
        self.assertEqual(check.looked_at(only), {"trees": len(S["trees"])})
        self.assertNotIn("trees", reread.askable(only))
        self.assertIn("trees", reread.askable(S))

    def test_a_change_of_words_sends_no_street_back(self):
        """After a change that asks nothing new, name the older version for the new one; any later change makes that void."""
        self.assertTrue(all(rules.stands(v, k) and not rules.stands(v, "0" * 12) for k, V in rules.NO_NEW_DEMAND.items() for v in V))
        self.assertTrue(broken(note="x"))

    def test_only_its_own_files(self):
        ok = "web/data/game/measured/hcm-60-60/"
        self.assertEqual(check.paths([ok + "le-loi.json", ok + "claim.json", ok + "proof/le-loi-plan.svg"]), ("hcm-60-60", []))
        for bad in (ok + "x.js", ok + "approved.json/../../x", "pipeline/street/check.py", ".github/workflows/street.yml", "web/data/game/measured/hcm-60-61/a.json", ok + "a.jpg"):
            self.assertTrue(check.paths([ok + "le-loi.json", bad])[1], bad)
        self.assertEqual(check.paths(["README.md"]), (None, []))

    def test_joins(self):
        B = copy.deepcopy(S)
        B["axis"] = [[106.701, 10.77], [106.702, 10.77]]
        B["trees"] = B["lamps"] = B["signs"] = []
        self.assertEqual(check.joins({"a/x.json": S, "b/x.json": B}), [])
        B["kerbs"] = [dict(a0=0, a1=110, left=5, right=-4)]
        self.assertTrue(any("kerb" in e for e in check.joins({"a/x.json": S, "b/x.json": B})))
        B["trees"] = [dict(T, a=check_a, o=5) for check_a in (-39.4,)]
        self.assertTrue(any("same thing" in e for e in check.joins({"a/x.json": S, "b/y.json": B})))

    def test_ci_reads_a_pull_request_as_data(self):
        with tempfile.TemporaryDirectory() as d:
            g = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", *a], cwd=d, check=True, capture_output=True)
            g("init", "-qb", "main")
            g("commit", "-qm", "0", "--allow-empty")
            o = Path(d, check.DATA, small_street.AREA)
            (o / "proof").mkdir(parents=True)
            for n, v in small_street.files().items():
                (o / n).write_text(v)
            g("switch", "-qc", "pr")
            g("add", ".")
            g("commit", "-qm", "1")
            run = lambda *a, **k: check.ci("main", "pr", *a, **k, cwd=d)
            self.assertEqual(run(["entry-passed"], title="[street] " + small_street.AREA), 1)  # not signed off
            g("commit", "-sqm", "1", "--amend")
            self.assertEqual(run(["entry-passed"], title="[street] " + small_street.AREA), 0)
            g("commit", "-qm", "1b", "--allow-empty")
            self.assertEqual(run(["entry-passed"], title="[street] " + small_street.AREA), 1)  # one of two is not
            g("reset", "-q", "HEAD~")
            self.assertEqual(run([]), 1)
            self.assertEqual(run(["entry-passed"], title="other"), 1)
            Path(d, "evil.py").write_text("raise SystemExit")
            g("add", ".")
            g("commit", "-sqm", "2")
            self.assertEqual(run(["entry-passed"], draft=True), 1)

    def test_the_built_scene_is_compared(self):
        R = dict(sha=dated.seal("{}"), kinds=dict(trees=[5, 5]), missing={}, extra={})
        self.assertEqual(check.scene(R, "{}"), [])
        for bad in (None, dict(R, sha="0"), dict(R, kinds=dict(blade=[3, 0])), dict(R, missing={"trees at 3": ""}), dict(R, extra={"3, 4": " "})):
            self.assertTrue(check.scene(bad, "{}"))
        self.assertEqual(check.scene(dict(R, missing={"trees at 3": "behind the kiosk"}), "{}"), [])

    def test_everything_stands_in_its_place(self):
        kx, ky = place.scale(10.77)
        m = lambda x, y: [106.7 + x / kx, 10.77 + y / ky]
        W = {"1": dict(name="A", pts=[m(0, 0), m(400, 0)]), "2": dict(name="B", pts=[m(400, 0), m(400, 300)]), "3": dict(name="A", pts=[m(400, 0), m(800, 0)])}
        C = dict(origin=dict(lat=10.77, lon=106.7), roads=[[3, 0., 0, 400, 0, 800, 0], [4, 400., 0, 400, 300]], buildings=[[90, 0, 20., 20, 50, 20, 50, 40, 20, 40]])
        P = [dict(name="market", outline=[m(20, 20), m(50, 20), m(50, 40), m(20, 40)])]
        self.assertEqual(place.rows(dict(h=[9, 9], s=[1, 1], n=[2, 1], x=[5, 1, 1], y=[0, 2, 0]), 2), [[(5, 0), (6, 2)], [(7, 2)]])
        go = lambda C=C, P=P, T=(), W=W: " ".join(place.compare(W, C, P, T)[0])
        self.assertEqual(go(), "")
        self.assertIn("not in the scene", go(dict(C, roads=C["roads"][:1])))
        self.assertIn("arms are missing", go(dict(C, roads=C["roads"][:1])))
        self.assertIn("beside its place", go(dict(C, roads=[C["roads"][0], [4, 402., 0, 402, 300]])))
        self.assertIn("follow no way", go(dict(C, roads=[*C["roads"], [4, 100., 0, 100, 14, 180, 14]])) + go(dict(C, roads=[*C["roads"], [4, 100., 9, 700, 9]])))
        self.assertIn("shifted", go(dict(C, roads=[[3, 0., .7, 800, .7], [4, 400.7, 0, 400.7, 300]])))
        self.assertIn("stretched", go(dict(C, roads=[C["roads"][0], [4, 400., 0, 400, 300], [4, -2., 0, -2, 300], [4, 802., 0, 802, 300]]), W={**W, "4": dict(name="C", pts=[m(0, 0), m(0, 300)]), "5": dict(name="C", pts=[m(800, 0), m(800, 300)])}))
        self.assertIn("market: 3.0 m", go(dict(C, buildings=[[90, 0, 23., 20, 53, 20, 53, 40, 23, 40]])))
        self.assertIn("look whether", go(P=[dict(name="bridge", at=m(5, 5))]))
        self.assertIn("a person decides", go(T=[m(x, 4) for x in range(100, 300, 10)]))

    def test_proof_picture_is_only_a_drawing(self):
        F = {"claim.json": "{}", "proof/x-plan.svg": '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'}
        self.assertTrue(any("proof" in e for e in check.cluster(F)[0]))
        self.assertNotIn("<script", proof.plan({**S, "name": "<script>"}))
        self.assertFalse(any("proof" in e for e in check.cluster({"claim.json": "{}", "x.json": json.dumps(S), "proof/x-plan.svg": proof.plan(S)})[0]))


class Claims(unittest.TestCase):
    def test_lowest_number_wins_until_stale(self):
        now = dt.datetime(2026, 12, 24, tzinfo=dt.timezone.utc)
        p = lambda n, day, draft=True: dict(number=n, title="[street] hcm-60-60", isDraft=draft, commits=[dict(committedDate=f"2026-12-{day}T00:00:00Z")])
        self.assertEqual(plan.claims([p(9, 23), p(7, 22)], now)["hcm-60-60"][0], 7)
        self.assertEqual(plan.claims([p(9, 23), p(7, 20)], now)["hcm-60-60"][0], 9)
        self.assertTrue(plan.claims([p(7, 20)], now)["hcm-60-60"][2])
        self.assertFalse(plan.claims([p(7, 10, False)], now)["hcm-60-60"][2])

    def test_every_stretch_is_in_one_piece(self):
        for c in plan.clusters():
            P, small = work.pieces(c)
            self.assertEqual(sorted(i for p in P + small for i in p["stretches"]), sorted(x["id"] for x in c["stretches"]), c["id"])
            self.assertEqual(len({p["slug"] for p in P}), len(P))


class SecondReader(unittest.TestCase):
    def test_questions_are_fixed_and_do_not_tell(self):
        A = reread.sample(S)
        self.assertEqual(A, reread.sample(copy.deepcopy(S)))
        self.assertTrue(all("true" not in q for q in reread.sheet(S)))
        self.assertEqual({q["true"] for q in A if q["kind"] == "trees"}, {"yes", "no"})

    def test_yes_to_everything_fails(self):
        ok, n = reread.agreement(S, {q["q"]: "yes" for q in reread.sample(S)})["trees"]
        self.assertLess(ok / n, .7)

    def test_names(self):
        self.assertTrue(reread.same("name", "QUÁN ĂN GIA ĐÌNH", "Quan an Gia Dinh"))
        self.assertFalse(reread.same("name", "QUÁN ĂN", ""))


class NewComputer(unittest.TestCase):
    def test_what_the_page_tells_the_agent_to_type_exists(self):
        import re
        from pipeline import street
        known = re.search(r"<(.+?)>", street.__doc__)[1].split("|")
        for w in set(re.findall(r"pipeline street ([a-z]+)", (check.ROOT / "docs/agents/BUILD.md").read_text())):
            self.assertIn(w, known)

    def test_notes_are_about_areas_on_the_list(self):
        ids = {c["id"] for c in plan.clusters()}
        for area, N in json.loads((check.ROOT / "pipeline/street/notes.json").read_text())["areas"].items():
            self.assertIn(area, ids)
            self.assertTrue(all({"street", "date", "done", "next"} == set(n) for n in N))


class Codes(unittest.TestCase):
    def test_a_reader_can_answer_with_every_sign_there_is(self):
        import tempfile
        from pipeline.street import work
        with tempfile.TemporaryDirectory() as d:
            work.codes(Path(d))
            C = json.loads((Path(d) / "codes.json").read_text(encoding="utf-8"))
        for k in ("W.225", "R.415a", "I.423b", "P.102", "none", "text"):
            self.assertIn(k, C)
        self.assertNotIn("trang", C["W.225"])


class Newcomer(unittest.TestCase):
    """What a clean clone meets first (docs/BUILD_GUIDE.md)."""
    def sh(self, *a, **k):
        import sys
        return subprocess.run([sys.executable, *a], cwd=check.ROOT, capture_output=True, text=True, timeout=60, **k)

    def test_the_bare_command_downloads_nothing(self):
        for a in ([], ["nonsense"]):
            r = self.sh("-m", "pipeline", *a)
            self.assertEqual((r.returncode, r.stdout), (1, ""))
            self.assertIn("street start", r.stderr)

    def test_the_maintainers_own_list_is_not_in_the_repository_nor_needed(self):
        f = "pipeline/street/places.json"
        self.assertEqual(subprocess.run(["git", "ls-files", f], cwd=check.ROOT, capture_output=True, text=True).stdout, "")
        self.assertNotIn("places.json", (check.ROOT / "docs/BUILD_GUIDE.md").read_text())

    def test_the_sizes_people_are_told_are_true(self):
        import sys
        sys.path.insert(0, str(check.ROOT / "tools"))
        import store
        from pipeline.street.machine import M
        mb = lambda n: float(n.replace(".", "").replace(",", ""))
        guide = (check.ROOT / "docs/BUILD_GUIDE.md").read_text()
        web = sum(e["bytes"] for e in store.load_web()["files"].values()) / 1e6
        for words, real in (("mẫu có sẵn của game, để xem và so", web), ("the game's own models, to look at and compare", web),
                            ("máy nhận diện và đọc ảnh", sum(f["bytes"] for f in M["files"]) / 1e6), ("what finds and reads things in photos", sum(f["bytes"] for f in M["files"]) / 1e6),
                            ("công cụ xử lý ảnh", M["packages_mb"]), ("tools that work on photos", M["packages_mb"])):
            told = mb(re.search(re.escape(words) + r" \| ([\d.,]+) MB", guide)[1])
            self.assertLess(abs(told - real), .15 * real, f"{words}: {told} MB told, {real:.0f} MB real")

    def test_every_command_in_the_two_guides_exists(self):
        """Run with --help (or bare, where that only says how to use it); a `street`, `hq` or tool name that is gone is found at once."""
        ran = set()
        for page in ("BUILD_GUIDE.md", "MAINTAINER_GUIDE.md"):
            t = (check.ROOT / "docs" / page).read_text()
            vi, en = t.split("\n# Build Vietnam with us" if page[0] == "B" else "\n# The main developer's handbook")
            C = [sorted(set(re.findall(r"python3? (?:-m pipeline[\w.]*(?: (?:street|catalogue|hq) [a-z]+(?: grade)?| [a-z]+)?|tools/\S+\.py)", x))) for x in (vi, en)]
            self.assertEqual(*C, f"{page}: the two languages name other commands")
            self.assertGreater(len(C[0]), 9)
            ran |= {re.sub(r"^python3? ", "", c) for c in C[0]}
            for f in re.findall(r"\]\((?!http|#)([^)#]+)", t):
                self.assertTrue((check.ROOT / "docs" / f).exists(), f)
        known = (check.ROOT / "pipeline/street/__init__.py").read_text()
        for c in sorted(ran):
            a = c.split()
            if a[:3] == ["-m", "pipeline", "street"]:
                self.assertRegex(known, rf"""["']{a[3]}["']""", c)
            elif a[1:2] == ["pipeline"]:
                self.assertIn(f"def cmd_{a[2]}(", (check.ROOT / "pipeline/__main__.py").read_text(), c)
            else:
                r = self.sh(*a, "--help")
                self.assertNotRegex(r.stderr, "No module named|can't open file|Traceback", c)

    def test_the_small_example_meets_the_check_and_a_wrong_one_does_not(self):
        from pipeline import model_standard as m
        f = check.ROOT / "data/interim/example/post.glb"
        rec = lambda: m.steps(dict(cls="thing", name="post", file=f, node=None, rec={}, levels=[18], beside=f.parent))
        for a, want in ((["--wrong"], False), ([], True)):  # (the right one last: it stays on the disk)
            self.assertEqual(self.sh("tools/blender/example_post.py", *a).returncode, 0)
            S = rec()
            self.assertEqual(S[0]["ok"], want, S[0]["why"])
        self.assertEqual([s["ok"] for s in S], [True, True, True, None, True, True, True, False])


class InnerLinks(unittest.TestCase):
    def test_every_link_to_a_file_of_the_repository_leads_somewhere(self):
        from tools.check_links import inside
        n, bad = inside()
        self.assertGreater(n, 100)
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()


def test_a_drifted_row_is_no_lane():
    import pytest
    pytest.importorskip("numpy")
    from pipeline.street.measure.gaps import beside
    way = [(1, {}, [(0, 0), (100, 0)])]
    assert beside((10, 15), (90, 17), way) and not beside((10, 40), (90, 40), way) and not beside((50, 5), (50, 60), way)


def test_shift_of_the_whole_survey():
    """A street and a side street whose lines the map draws 3 m off; the survey is laid 2 m too far east: only that is found."""
    import random
    from pipeline.street import shift
    from pipeline.street.measure.metres import scale
    x0, y0 = 106.7, 10.77
    kx, ky = scale(y0)
    ll = lambda x, y: [x0 + x / kx, y0 + y / ky]
    W = {"a": dict(name="A", pts=[ll(0, 3), ll(200, 3)]), "b": dict(name="B", pts=[ll(103, 0), ll(103, -200)])}
    W |= {f"e{i}": dict(name=f"E{i}", pts=[ll(-300, 150 + 80 * i), ll(300, 150 + 80 * i)]) for i in range(4)} | {f"n{i}": dict(name=f"N{i}", pts=[ll(-400 - 80 * i, -200), ll(-400 - 80 * i, 200)]) for i in range(4)}
    rnd, P = random.Random(3), []
    for n in range(240):
        name = rnd.choice(list(W))
        (ax, ay), (bx, by) = [((p[0] - x0) * kx, (p[1] - y0) * ky) for p in W[name]["pts"]]
        if name == "a":
            ay = by = 0
        if name == "b":
            ax = bx = 100
        ex, ey, back = rnd.gauss(0, 2), rnd.gauss(0, 2), rnd.random() < .5
        L = ((bx - ax) ** 2 + (by - ay) ** 2) ** .5
        for i in range(int(L // 8)):
            t = (L - 8 * i if back else 8 * i) / L
            P.append(dict(sequence=str(n), captured_at=i * 1000, geometry=dict(coordinates=ll(ax + (bx - ax) * t + ex, ay + (by - ay) * t + ey))))
    D = dict(axis=[ll(2, 0), ll(202, 0)], kerbs=[dict(a0=a, a1=a + 20, left=3, right=-3) for a in range(0, 200, 20)], side_streets=[dict(name="B", road=[97, 103], o1=-12)])
    r = shift.shift(D, P, W, rounds=30)
    assert abs(r["shift"][0] - 2) < 1 and abs(r["shift"][1]) < 1, r
