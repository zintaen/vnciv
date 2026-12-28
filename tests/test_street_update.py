"""How a built street is kept up to date (pipeline/street/update.py, news.py, works.py; docs/STREET_RULES.md, "A place that changed")."""
import copy
import json
import tempfile
import unittest
import unittest.mock
from pathlib import Path

from pipeline.street import check, dated, news, update, works
from pipeline.street.measure.judge import put
from tests.test_build_role import S, T, broken

NEW = dict(photo="123456789012399", date="2026-03-01")
C = dict(a0=8, a1=26, side="left", day="2026-02-01", work="w", what="widened")


def lonlat(a, o):
    return dict(zip(("lon", "lat"), check.lonlat(S, a, o)))


def house(i, a0, a1, o0, o1, **tags):
    return dict(type="way", id=i, tags={"building": "yes", **tags}, geometry=[lonlat(*q) for q in ((a0, o0), (a1, o0), (a1, o1), (a0, o1), (a0, o0))])


class Update(unittest.TestCase):
    def test_an_old_file_is_told_what_to_run(self):
        E = broken(looked=None)
        self.assertEqual([e for e in E if "street update AREA x" in e and "looked" in e], E)
        self.assertTrue(E)

    def test_no_photo_from_before_holds_anything_in_a_changed_place(self):
        E = broken(changes=[C])
        self.assertTrue(any(e.startswith("fronts at 10:") and "2025-08-21" in e and "2026-02-01" in e for e in E), E)
        self.assertTrue(any(e.startswith("trees at 10:") for e in E))
        self.assertFalse(any(" at 30:" in e or " at 60:" in e or "lamps" in e for e in E))  # further along, or on the other side
        old = {"sized": {"photo": T["photo"], "date": T["date"]}}
        t = dict(S["trees"][0], **NEW)
        c = {**C, "kinds": ["trees"], "a1": 15}
        self.assertEqual(broken(changes=[c], trees=[t] + S["trees"][1:]), [])
        self.assertTrue(any("leans on a photo of 2025-08-21" in e for e in broken(changes=[c], trees=[{**t, **old}] + S["trees"][1:])))  # (size from the old photo: outside a changed place that is right)
        self.assertEqual(broken(trees=[{**t, **old}] + S["trees"][1:]), [])
        self.assertTrue(any("not older" in e for e in broken(trees=[{**t, "sized": NEW}] + S["trees"][1:])))
        self.assertTrue(any("witness" in e for e in broken(changes=[{k: v for k, v in C.items() if k != "work"}])))
        self.assertTrue(any("nobody knows the kinds" in e for e in broken(changes=[{**C, "kinds": ["tree"]}])))

    def test_answers_sort_the_things(self):
        t = dict(S["trees"][0], newest=NEW)
        Q = [dict(q=i, kind="trees", n=i, looks=[[T["photo"], T["date"], [0, 0, 0], 20], [NEW["photo"], NEW["date"], [0, 0, 0], 20]]) for i in range(5)]
        D = dict(fronts=[], trees=[dict(t, a=i, sized=dict(photo="1", date="2024-01-01")) for i in range(5)])
        put(D, Q, [dict(q=0, conf=.9, look=2), dict(q=1, conf=.9, look=2, changed=True, set={"sp": "palm"}), dict(q=2, left=True), dict(q=3, gone=True), dict(q=4, shape=dict(a0=0, a1=9, what="house pulled down"))])
        self.assertEqual([(x["a"], x["date"], x.get("sized", {}).get("date")) for x in D["trees"]], [(0, NEW["date"], "2024-01-01"), (1, NEW["date"], None), (4, T["date"], "2024-01-01")])
        self.assertEqual(D["gone"], [dict(kind="trees", a=2, o=5, since=NEW["date"], photo=NEW["photo"])])
        self.assertEqual((D["changes"][0]["day"], D["changes"][0]["waiting"]), (NEW["date"], True))

    def test_a_changed_place_without_photo_waits(self):
        D = {**copy.deepcopy(S), "changes": [{**C, "waiting": True}]}
        n = update.counts(D)
        self.assertEqual(update.settle(D, [house(7, 12, 20, 9, 20, **{"building:levels": "3"}), house(8, 60, 70, 9, 20)]), 6)
        update.recount(D, n)
        F = [f for f in D["fronts"] if f.get("waiting")]
        self.assertEqual([(f["a0"], f["a1"], f["o"], f["top"], f["waiting"]) for f in F], [(12, 20, 9, 9.9, {"since": C["day"], "osm": "way/7"})])
        self.assertEqual(sorted({(g["kind"], g["since"], g["work"]) for g in D["gone"]}), [("fronts", C["day"], "w"), ("trees", C["day"], "w")])
        E = check.street(D)
        self.assertEqual([e for e in E if "changed" in e or "waiting" in e or "complete" in e or "leans" in e], [])
        F[0]["mat"] = "render"  # (nobody has seen what it is made of)
        self.assertTrue(any("waiting" in e for e in check.street(D)))
        self.assertTrue(dated.behind({**F[0], "newest": NEW}))
        self.assertFalse(dated.behind({**F[0], "newest": {**NEW, "date": "2026-01-31"}}))

    def test_measured_again_goes_back_into_its_place(self):
        D = {**copy.deepcopy(S), "changes": [{**C, "side": None, "waiting": True}]}
        N = dict(fronts=[dict(T, side="left", a0=0, a1=12, o=11, line=[[0, 11], [12, 11]], **{"date": NEW["date"]})], kerbs=[dict(T, a0=0, a1=18, left=8, right=-4)], trees=[], lamps=[])
        update.splice(D, N, D["changes"][0])
        self.assertEqual([(f["a0"], f["a1"], f["o"]) for f in D["fronts"][:2]], [(8, 20, 11), (50, 55, 7)])
        self.assertEqual(D["fronts"][0]["line"], [[8, 11], [20, 11]])
        self.assertEqual([(k["a0"], k["a1"], k["left"]) for k in D["kerbs"]], [(0, 8, 4), (8, 26, 8), (26, 110, 4)])
        self.assertEqual([t["a"] for t in D["trees"]], [30, 60, 70])
        self.assertNotIn("waiting", D["changes"][0])

    def test_the_data_file_goes_before_an_old_work_folder(self):
        with tempfile.TemporaryDirectory() as x:
            d, c = Path(x), {"a0": 1, "a1": 2, "day": "2026-01-01"}
            f, read = d / "s.json", lambda: json.loads((d / "street.json").read_text())
            f.write_text(json.dumps({"signs": [{"code": "P.106b"}], "colours": {}}))
            (d / "street.json").write_text(json.dumps({"signs": [{"code": "P.106b", "date": "2026-01-02"}], "auto": 1}))
            update.catch_up(d, f)
            self.assertEqual(read()["signs"][0]["date"], "2026-01-02")
            (d / "street.json").write_text(json.dumps({"signs": [{"code": "P.106a"}], "auto": 1, "changes": [c]}))
            update.catch_up(d, f)
            self.assertEqual(read(), {"auto": 1, "signs": [{"code": "P.106b"}], "changes": [c]})
            self.assertTrue((d / "before/street.json").exists())

    def test_large_works(self):
        w = dict(id="m", name="M", what="x", state="under way", began="2026-02-01", wide=5, area=[[106.7003, 10.7695], [106.7003, 10.7705]], source="https://a", read="2026-12-26")
        (q,) = works.lacking(S, [w])
        self.assertTrue(q[2] <= 30 <= q[3] and q[3] - q[2] < 20, q)
        self.assertEqual(works.lacking(S, [{**w, "state": "planned"}]), [])
        self.assertEqual(works.lacking({**S, "changes": [{**C, "work": "m"}]}, [w]), [])
        self.assertEqual([r["what"] for r in news.big(S, [w, {**w, "id": "p", "state": "planned"}])], ["work", "planned"])
        with unittest.mock.patch.object(works, "load", lambda: [w]):
            self.assertTrue(any("M changed this street on 2026-02-01" in e for e in broken()))

    def test_the_list_of_works(self):
        W = works.load()
        self.assertEqual(len({w["id"] for w in W}), len(W))
        for w in W:
            self.assertTrue(w["state"] in works.STATES and w["source"].startswith("https://") and dated.DAY.fullmatch(w["read"]) and w["wide"] > 0 and len(w["area"]) > 1, w["id"])
            self.assertTrue(w["state"] == "planned" or w.get("began") or w.get("opened"), w["id"])
            self.assertTrue(all(dated.DAY.fullmatch(w[k]) and w[k] <= w["read"] for k in ("began", "opened") if k in w), w["id"])
            self.assertTrue(all(102 < x < 118 and 8 < y < 24 for x, y in w["area"]), w["id"])

    def test_the_map_then_and_now(self):
        road = lambda *A, **k: dict(type="way", id=1, tags={"highway": "residential", "oneway": "no", **k}, geometry=[lonlat(a, 0) for a in A])
        old = [road(0, 109), house(2, 10, 18, 7, 20), house(3, 30, 38, 7, 20), house(4, 50, 58, 7, 20)]
        self.assertEqual(news.changes(S, old, copy.deepcopy(old)), [])  # a square built again from the same map is no change
        self.assertEqual(news.changes(S, old, [road(0, 33, 71, 109), *old[1:]]), [])  # nor is a line with other points on it
        self.assertEqual(news.changes(S, old, [old[0], house(2, 10.5, 18.5, 7.5, 20), *old[2:]]), [])  # nor an outline within its own error
        two = [{**road(0, 50), "id": 8}, {**road(50, 109), "id": 9}]
        self.assertEqual(news.changes(S, old, [*two, *old[1:]]), [])  # nor a road cut in two, whose pieces have other ids
        self.assertEqual([r["osm"] for r in news.changes(S, old, [two[0], {**two[1], "tags": {"highway": "residential", "oneway": "yes"}}, *old[1:]])], ["way/1", "way/9"])  # (but one of them is one-way now)
        R = news.changes(S, old, [road(0, 109, oneway="yes"), house(3, 30, 38, 11, 20), old[3], house(5, 70, 78, -20, -7), house(6, 70, 78, 60, 70)])
        self.assertEqual([(r["osm"], r["what"], r.get("side")) for r in R], [("way/1", "road", "right"), ("way/2", "building", "left"), ("way/3", "building", "left"), ("way/5", "building", "right")])
        self.assertEqual((R[1]["a0"], R[1]["a1"]), (10, 18))
        for r, word in zip(R, ("oneway: no → yes", "đã bỏ", "lệch tới 4,0 m", "có thêm")):
            self.assertIn(word, r["text"])

    def test_the_days_of_the_sources_not_the_builder(self):
        B = news.base()
        self.assertTrue(all(dated.DAY.fullmatch(B[k]) for k in ("OpenStreetMap", "Microsoft", "Google Open Buildings")), B)
        self.assertEqual(news.since({}, B["OpenStreetMap"])[0]["osm"], B["OpenStreetMap"])
        self.assertEqual(news.since(S, None), (S["looked"], False))

    def test_new_photos_in_one_line(self):
        P = [dict(id=str(i), day=f"2026-0{1 + i % 3}-05", pano=i == 5, **lonlat(10 * i, 3)) for i in range(1, 9)] + [dict(id="far", day="2026-09-01", pano=True, **lonlat(50, 60))]
        (r,) = news.photos(S, P, "Mapillary")
        self.assertEqual((r["a0"], r["a1"], r["day"], r["photo"], r["n"]), (10, 80, "2026-03-05", "5", 8))
        self.assertEqual(len(update.pick(P, S)), 8)

    def test_a_day_that_moves_on_keeps_the_approval(self):
        s = lambda D: dated.seal(json.dumps(D))
        D = copy.deepcopy(S)
        D["trees"][0].update(NEW, sized={"photo": T["photo"], "date": T["date"]}, newest=NEW)
        D["looked"] = {"photos": "2026-12-26", "osm": "2026-12-26"}
        self.assertEqual(s(D), s(S))
        self.assertNotEqual(s({**D, "trees": D["trees"][1:]}), s(S))
        self.assertNotEqual(s({**D, "trees": [dict(D["trees"][0], sp="palm")] + D["trees"][1:]}), s(S))

    def test_the_second_reader_sees_only_what_changed(self):
        from pipeline.street import reread
        ids = lambda D: {q["q"] for q in reread.sample(D)}
        D = copy.deepcopy(S)
        for t in D["trees"]:
            t.update(NEW)
        self.assertEqual(ids(D), ids(S))  # days alone ask nothing anew
        R = dict(answers={q["q"]: q["true"] for q in reread.sample(S)}, now=[p["id"] for V in reread.askable(S).values() for p in V])
        self.assertEqual(check.second(R, S), [])
        D["trees"][3]["a"] = 61.5
        Q = reread.todo(D, R)
        self.assertTrue(any(q["kind"] == "trees" and q["a"] == 61.5 for q in Q))
        self.assertLess(len(Q), len(ids(S)))
        self.assertTrue(any("1 things are others" in e for e in check.second(R, D)))
