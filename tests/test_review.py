"""Judging what comes from outside (pipeline/review.py, model_gate.py, tools/review_box.py): who may, what must be met first, and that GitHub is asked for nothing more."""
import json
import os
import subprocess
import tempfile
import unittest
import unittest.mock as mock
from pathlib import Path

from pipeline import model_gate, review
from tools import review_box

SHA = "a" * 40
EMPTY = {"recipe.py": b'"""x: claimed"""\n'}
FIG = {"key": "ghe_da", "vi": "Ghế đá", "kind": "furniture", "sources": [{"for": "dài, rộng, cao", "title": "Trang của nhà sản xuất", "link": "https://example.org/ghe", "licence": "chỉ lấy số đo"}]}
CODE = "import sys\nfrom pathlib import Path\nfrom glb import write_glb\nPath(sys.argv[-1]).write_bytes(b'x')\n"


def files(code=CODE, **kw):
    return {"recipe.py": code.encode(), "figures.json": json.dumps({**FIG, **kw}, ensure_ascii=False).encode()}


def pull(**kw):
    return {"number": 7, "title": "[street] hcm-01-02", "author": {"login": "khach"}, "isDraft": False, "headRefOid": SHA, "updatedAt": "2027-01-01T00:00:00Z", "isCrossRepository": True, "reviews": [], "autoMergeRequest": None,
            "statusCheckRollup": [{"workflowName": "Street data", "name": n, "status": "COMPLETED", "conclusion": "SUCCESS", "detailsUrl": "https://github.com/x/y/actions/runs/5/job/6"} for n in ("street data", "street pictures")], **kw}


class Review(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.home = Path(t.name)
        p = mock.patch.dict(os.environ, VNCIV_PROGRESS=t.name)
        p.start()
        self.addCleanup(p.stop)

    def board(self, **kw):
        r = {"n": 7, "kind": "street", "what": "hcm-01-02", "title": "[street] hcm-01-02", "who": "khach", "url": "", "draft": False, "sha": SHA, "days": 0, "state": "ready", "words": review.SAY["ready"],
             "table": [{"t": "Dữ liệu", "ok": True, "why": ""}], "pairs": [{"t": "gần", "img": "/x.jpg"}], **kw}
        (self.home / "contributions.json").write_text(json.dumps({"at": 1, "rows": [r]}))
        return {"n": 7, "sha": SHA, "do": "accept", "eye": [True] * len(review.EYE["street"])}

    def no(self, j, words, level="owner"):
        with self.assertRaises(review.No) as e:
            review.act(j, level)
        self.assertIn(words, str(e.exception))

    def test_a_trial_board_asks_and_tells_github_nothing(self):
        j = self.board()
        with mock.patch.object(review, "gh", side_effect=AssertionError("GitHub was asked")):
            self.assertEqual(review.contributions(fresh=True)["rows"][0]["state"], "ready")
            self.assertNotIn("table", review.contributions()["rows"][0])
            self.assertIn("Bản thử", review.act(j, "owner")["words"])
        self.assertEqual(review.contributions()["rows"][0]["state"], "accepted")

    def test_yes_only_from_who_may_and_only_when_all_is_met(self):
        j = self.board()
        for who in ("outside", None, ""):
            self.no(j, "Chỉ chủ dự án", who)
        self.no({**j, "sha": "b" * 40}, "bản mới")
        for eye in (None, [], [True], [True] * 5 + [False], [1] * 6, "xxxxxx"):
            self.no({**j, "eye": eye}, "đánh dấu")
        self.no({**j, "do": "merge"}, "Không có việc")
        for kw, words in ((dict(table=[{"t": "Dữ liệu", "ok": False, "why": ""}]), "Dữ liệu"), (dict(table=[{"t": "Hình", "ok": None, "why": ""}]), "Hình"), (dict(table=[]), "đánh dấu"), (dict(pairs=[]), "xem hình"), (dict(draft=True), "chưa tới lượt"), (dict(state="asked"), "chưa tới lượt")):
            self.no(self.board(**kw), words)

    def test_each_of_the_three_levels(self):
        """HQ 255: the owner and a main developer take in a street or a model from outside, nobody else; neither press makes a release or touches a rule"""
        for kind, what in (("street", "hcm-01-02"), ("model", "ghe_da")):
            for who, may in (("owner", True), ("member", True), ("outside", False), (None, False)):
                j = {**self.board(kind=kind, title=f"[{kind}] {what}"), "eye": [True] * len(review.EYE[kind])}
                if may:
                    self.assertTrue(review.act(j, who)["ok"], (kind, who))
                    self.assertEqual(review.contributions()["rows"][0]["state"], "accepted")
                for do in () if may else ("accept", "changes", "pictures", "agree", "undo"):
                    self.no({**j, "do": do, "words": "Cây số 3 đứng giữa đường"}, "Chỉ chủ dự án", who)

    def test_a_yes_reaches_two_folders_only(self):
        """also when a main developer sent it, who may change more by a pull request on GitHub"""
        good, ok = ["web/data/game/measured/hcm-01-02/x.json", "tools/blender/recipes/ghe_da/recipe.py"], mock.Mock(returncode=0, stdout="", stderr="")
        for f in (*good, "docs/agents/RULES.md", "web/js/core/util.js", "data/entity-review.json", "web/data/game/measured/places.json", ".github/workflows/pages.yml", "tools/blender/recipes/ghe_da/more.py"):
            with mock.patch.object(review.rights, "changes", return_value=[("100644", "M", good[0]), ("100644", "M", f)]), mock.patch.object(review, "run", return_value=ok), mock.patch.object(review, "places", return_value=[]):
                T, _ = review.gate("b", "h", "[street] hcm-01-02", "x", "COLLABORATOR", [], False)
            self.assertEqual(next(t["ok"] for t in T if t["t"].startswith("Chỉ có dữ liệu")), f in good, f)

    def test_nothing_goes_online_by_a_yes(self):
        """While a push to main is published by itself, nobody can say yes."""
        self.no(self.board(shut="Chưa mở"), "Chưa mở")
        for y, ok in (("on: push\n    steps:\n      - if: x\n", False), ("    if: github.ref_type == 'tag'\n", False), ("        if: github.ref_type == 'tag' && x\n    if: github.ref_type == 'tag'\n", True), ("# if: github.ref_type == 'tag'\n" * 2, False), ("", False)):
            with mock.patch.object(review.subprocess, "run", return_value=mock.Mock(stdout=y)):
                self.assertEqual(review.waits(), ok, y)

    def test_words_for_everybody(self):
        j = {**self.board(), "do": "changes"}
        for w, say in (("", "viết rõ"), ("ngắn", "viết rõ"), ("Gọi cho tôi số 0912 345 678 nhé", "số điện thoại"), ("Gửi vào ai@example.org giúp tôi nhé", "địa chỉ thư")):
            self.no({**j, "words": w}, say)
        self.assertEqual(review.wish({"words": "Nhờ @abc xem lại cây số 3"}), "Nhờ @\u200babc xem lại cây số 3")
        self.assertTrue(review.act({**j, "words": "Cây số 3 đứng giữa lòng đường"}, "member")["undo"])

    def test_state_of_a_pull_request(self):
        S = lambda **kw: review.row(pull(**kw))["state"]  # noqa: E731
        roll = pull()["statusCheckRollup"]
        self.assertEqual(S(), "ready")
        self.assertEqual(S(isDraft=True), "claimed")
        self.assertEqual(S(statusCheckRollup=[]), "checking")
        self.assertEqual(S(statusCheckRollup=[roll[0], {**roll[1], "status": "IN_PROGRESS"}]), "building")
        self.assertEqual(S(statusCheckRollup=[{**roll[0], "conclusion": "FAILURE"}]), "wrong")
        self.assertEqual(S(statusCheckRollup=[{**roll[0], "workflowName": "Another"}]), "checking")  # (a check of the same name that came along)
        self.assertEqual(S(title="hello"), "wrong")
        self.assertEqual(S(autoMergeRequest={"x": 1}), "accepted")
        self.assertEqual(S(reviews=[{"state": "CHANGES_REQUESTED", "commit": {"oid": SHA}}]), "asked")
        self.assertEqual(S(reviews=[{"state": "CHANGES_REQUESTED", "commit": {"oid": "b" * 40}}]), "ready")  # (put right since)
        r = review.row(pull(title="[street] hcm-01-02 \u202exx\n::set-output"))
        self.assertNotRegex(r["title"], "\u202e|\n|::")

    def test_yes_keeps_to_the_commit_and_the_checks(self):
        asked = []

        def gh(*a, seconds=60, body=None):
            asked.append((a, body))
            return json.dumps({"workflow_runs": [{"id": 9}]}) if "action_required" in " ".join(a) else json.dumps({"state": "OPEN", "mergeStateStatus": "BEHIND"}) if "view" in a else ""
        self.board()
        with mock.patch.object(review, "gh", gh):
            self.assertIn("chậm hơn main", review.accept({"n": 7, "sha": SHA})["words"])
        merge = next(a for a, _ in asked if "merge" in a)
        self.assertIn("--auto", merge)
        self.assertEqual(merge[merge.index("--match-head-commit") + 1], SHA)
        self.assertFalse([a for a, _ in asked if "--admin" in a])
        self.assertEqual(next(b for a, b in asked if b)["commit_id"], SHA)

    def test_pictures_only_from_the_projects_own_run(self):
        with mock.patch.object(review, "gh", side_effect=AssertionError("fetched")), mock.patch.object(review, "api", return_value={"event": "pull_request", "path": ".github/workflows/street.yml"}):
            self.assertEqual(review.pictures(pull(), "street", self.home)[0], "failed")
        for f in ("../../etc/passwd", "a/b.jpg", "x.svg", "x.html", ""):
            self.assertIsNone(review.picture(7, SHA, f))


class Place(unittest.TestCase):
    def test_a_street_lies_where_its_area_has_it(self):
        D = json.loads((review.ROOT / "web/data/game/measured/hcm-68-78/duong-so-25.json").read_text(encoding="utf-8"))
        self.assertLess(review.astray("hcm-68-78", D), 5)
        self.assertGreater(review.astray("hcm-68-78", {**D, "axis": [[x + .0003, y] for x, y in D["axis"]]}), review.NEAR)
        self.assertEqual(review.astray("hcm-57-59", D), float("inf"))
        self.assertEqual(review.astray("hcm-68-78", {**D, "name": "Phố bịa"}), float("inf"))


class Closed(unittest.TestCase):
    def test_no_kind_of_model_is_open(self):
        """The owner, 31 December 2026: streets only, until he has looked at the sample models. Whoever opens a kind on his word changes this line with WAIT."""
        self.assertEqual(model_gate.OPEN, ())
        self.assertEqual(set(model_gate.WAIT), {"thing", "plant", "house", "vehicle", "wear"})

    def test_the_gate_says_so_for_every_kind(self):
        for kw in (dict(kind=k["id"]) for k in model_gate.model_states.table()["kinds"]):
            self.assertIn("figures.json: Chưa mở: đang chờ duyệt mẫu chuẩn.", model_gate.problems(files(**kw)), kw)
        self.assertIn("Chưa mở", "; ".join(model_gate.problems(files(kind=None, replaces="ghe_da"))))  # (one built anew, its kind left out)


class Recipe(unittest.TestCase):
    def setUp(self):  # (as when models are open)
        p = mock.patch.multiple(model_gate, WAIT={}, OPEN=(*model_gate.WAIT, *model_gate.OPEN))
        p.start()
        self.addCleanup(p.stop)

    def test_a_good_one_passes(self):
        self.assertEqual(model_gate.problems(files()), [])
        self.assertEqual(model_gate.problems(files(sources=[{**FIG["sources"][0], "link": "https://www.google.com/maps/x", "licence": "chỉ lấy số đo"}])), [])
        self.assertEqual(model_gate.problems({"recipe.py": (review.ROOT / "tools/blender/vehicles/bodies.py").read_bytes(), "figures.json": files(key="veh=a", kind="moto")["figures.json"]}), [])

    def test_what_is_refused(self):
        S = FIG["sources"][0]
        for F, words in ((EMPTY, "thiếu figures.json"), (files('"""x: claimed"""\n'), "còn trống"), (files("import os\n"), "nạp os"), (files("from subprocess import run\n"), "nạp subprocess"), (files("import urllib.request\n"), "nạp urllib"),
                         (files("x = eval('1')\n"), "eval"), (files("x = (1).__class__\n"), ".__class__"), (files("import sys\nsys.modules['os']\n"), ".modules"), (files("x = '" + "a" * 3000 + "'\n"), "khối dữ liệu"), (files(f"x = [{'1.5,' * 21000}]\n"), "lưới chép"),
                         (files("def ("), "không đọc được"), (files("x = 1 # gọi 0912 345 678\n"), "số điện thoại"), (files("x = 1\n#" + "a" * 600_000), "nặng"), (files(sources=[]), "chưa ghi nguồn"), (files(kind="tank"), "loại"),
                         (files(sources=[{**S, "link": "https://www.google.com/maps/x", "licence": "CC BY 4.0"}]), "chỉ lấy số đo"), (files(sources=[{**S, "link": "https://lh5.googleusercontent.com/p/x"}]), "dẫn thẳng tới hình"), (files(sources=[{**S, "licence": "CC BY-NC 4.0"}]), "không cho dùng lại"), (files(sources=[{**S, "licence": "All rights reserved"}]), "không cho dùng lại"),
                         (files(sources=[{**S, "licence": ""}]), "giấy phép"), (files(sources=[{**S, "link": "https://sketchfab.com/3d-models/x"}]), "trang mẫu 3D"), (files(sources=[{**S, "link": "javascript:alert(1)"}]), "https"),
                         (files(note="Mẫu theo anh Ba, ba@example.org"), "địa chỉ thư"), (files(better="<img src=x>"), "thẻ mã"), ({"recipe.py": b"x = 1\n", "figures.json": b"[" * 100_000}, "figures.json")):
            self.assertIn(words, "; ".join(model_gate.problems(F)), words)

    def test_what_comes_out_of_the_sandbox(self):
        head = b"glTF\x02\0\0\0"
        ok = head + (12).to_bytes(4, "little")
        self.assertTrue(review_box.good("x.glb", ok))
        for n, b in (("x.glb", b"#!/bin/sh\n"), ("x.glb", head + (99).to_bytes(4, "little")), ("x_parked.glb.gz", b"\x1f\x8bxx"), ("row.json", b"[]"), ("row.json", b"[" * 100_000)):
            self.assertFalse(review_box.good(n, b), n)
        self.assertNotIn("../x.glb.gz", " ".join(review_box.outputs("x", "veh=../x")))
        for f in ("pipeline/street/places.json", ".env", "worker/.env.local", "a/b.env"):
            self.assertRegex(f, review_box.LEFT_OUT)
        self.assertNotRegex("web/data/places.json.md", review_box.LEFT_OUT)

    def test_nobody_but_the_page_says_yes(self):
        """No command of this module reaches act()."""
        self.assertEqual(review.main(["accept", "7"]), 2)
        self.assertNotIn("act(", (review.ROOT / "pipeline/review.py").read_text(encoding="utf-8").split("def main(a)")[1])


class Builder(unittest.TestCase):
    def test_a_vehicle_handed_in_is_judged_by_its_own_pieces(self):
        from pipeline import model_standard as ms
        with tempfile.TemporaryDirectory() as t:
            (Path(t) / "pieces").mkdir()
            (Path(t) / "x.glb").touch()
            (Path(t) / "pieces/x.glb").touch()
            with mock.patch.object(ms, "_panels", return_value=0), mock.patch.object(ms, "head", return_value={"nodes": [{"extras": {"piece": 0, "part": "mirror_l", "kg": .4}}]}):
                said = ms.depth({"rec": {"category": "moto"}, "file": Path(t) / "x.glb", "node": None, "beside": Path(t)}, {"pieces": "pieces/x.glb"}, [], Path(t) / "game")[6]
            self.assertFalse([s for s in said if "chưa ghi là bộ phận nào" in s])

    def test_the_recipe_writes_where_it_is_told(self):
        from tools.blender import build_recipe as B
        with tempfile.TemporaryDirectory() as t:
            d = Path(t) / "tools/blender/recipes/ghe_da"
            d.mkdir(parents=True)
            for n, b in files("import sys\nopen(sys.argv[-1], 'wb').write(b'glTF')\n").items():
                (d / n).write_bytes(b)
            with mock.patch.object(B, "ROOT", Path(t)):
                out = B.build("ghe_da", Path(t) / "out")
                self.assertEqual(sorted(p.name for p in out.iterdir()), ["figures.json", "ghe_da.glb"])
                (d / "recipe.py").write_text("x = 1\n")
                with self.assertRaises(SystemExit):
                    B.build("ghe_da", Path(t) / "out")
                (Path(t) / "other").mkdir()
                (Path(t) / "other/mine.txt").write_text("x")
                with self.assertRaises(SystemExit):
                    B.build("ghe_da", Path(t) / "other")
                self.assertTrue((Path(t) / "other/mine.txt").exists())

    def test_the_games_files_are_as_they_were(self):
        from tools.blender import build_recipe as B
        with tempfile.TemporaryDirectory() as t:
            a, b = Path(t) / "a", Path(t) / "b"
            a.write_bytes(b"1")
            with self.assertRaises(subprocess.CalledProcessError), B.as_it_was([a, b]):
                a.write_bytes(b"2")
                b.write_bytes(b"3")
                raise subprocess.CalledProcessError(1, "x")
            self.assertEqual((a.read_bytes(), b.exists()), (b"1", False))


if __name__ == "__main__":
    unittest.main()
