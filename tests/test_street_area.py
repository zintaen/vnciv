"""One more area for the list everybody claims from (pipeline/street/area.py)."""
import contextlib
import copy
import io
import json
import subprocess
import tempfile
import unittest
import unittest.mock
from pathlib import Path

from pipeline import model_gate as G
from pipeline.street import area, cover, plan, rules


class Area(unittest.TestCase):
    def test_the_list_keeps_its_shape_and_its_squares(self):
        t = (area.HERE / "clusters.json").read_text(encoding="utf-8")
        J = json.loads(t)
        self.assertEqual(area.text(J), t)
        for c in J["clusters"]:
            self.assertRegex(c["id"], r"^[a-z]{2,5}-\d{2,3}-\d{2,3}$")
        g = area.grid({}, "hcm", 0, 0)
        w, s, e, n = area.box(g, "hcm-60-60")
        self.assertEqual({area.square(g, "hcm", x, y) for x in (w + 1e-5, e - 1e-5) for y in (s + 1e-5, n - 1e-5)}, {"hcm-60-60"})
        J = {}
        self.assertEqual(area.square(area.grid(J, "dn", 16.06, 108.22), "dn", *J["grids"]["dn"][:2]), "dn-60-60")

    def test_a_square_joins_its_neighbour(self):
        g = [108., 16., 16.]
        kx, ky = area.scale(16.)
        at = lambda x, y: (108 + x / kx, 16 + y / ky)  # noqa: E731
        W = [(1, "A", "residential", [at(0, 0), at(180, 0), at(350, 0)]), (2, "B", "residential", [at(180, 0), at(180, 150)])]
        round_ = [(*at(x, 1), True) for x in range(0, 180, 2)]
        J = {"grids": {"xx": g}, "clusters": [], "junctions": []}
        for cid in ("xx-60-60", "xx-61-60"):
            S, P = area.build(W, round_, lambda lo, la: area.square(g, "xx", lo, la) == cid, 16.)
            area.join(J, cid, S, P, lambda p: area.square(g, "xx", *p))
        a, b = J["clusters"]
        self.assertEqual((sorted(s["id"] for s in a["stretches"]), [s["id"] for s in b["stretches"]]), (["1:0-1", "2:0-1"], ["1:1-2"]))
        self.assertEqual((a["neighbours"], b["neighbours"], len(a["shared"]), J["junctions"][0]["owner"]), (["xx-61-60"], ["xx-60-60"], 1, "xx-60-60"))
        self.assertEqual([rules.measurable(s) for s in sorted(a["stretches"], key=lambda s: s["id"])], [True, False])
        self.assertEqual(area.text(json.loads(area.text(J))), area.text(copy.deepcopy(J)))

    def test_metres_are_right_away_from_the_south(self):
        from pipeline.street.work import pieces
        c = next((c for c in plan.clusters() if c["id"].startswith("dn-")), None)
        for p in pieces(c)[0]:
            self.assertAlmostEqual(p["m"], sum(s["m"] for s in c["stretches"] if s["id"] in p["stretches"]), delta=.3)

    def test_a_claim_that_stopped_goes_on(self):
        with tempfile.TemporaryDirectory() as d, unittest.mock.patch.object(plan, "ROOT", Path(d)):
            g = lambda *a: subprocess.run(["git", "-c", "user.name=a", "-c", "user.email=a@example.org", *a], cwd=d, capture_output=True, text=True, check=True).stdout.strip()  # noqa: E731
            g("init", "-q", "-b", "main")
            g("config", "user.name", "a")
            g("config", "user.email", "a@example.org")
            g("commit", "-q", "--allow-empty", "-m", "x")
            for again in range(2):
                g("fetch", "-q", d, "main")
                plan.branch("street/xx-60-60")
                (Path(d) / "claim.json").write_text("{}")
                g("add", "claim.json")
                plan.commit("claim")
                self.assertEqual((g("branch", "--show-current"), g("rev-list", "--count", "HEAD")), ("street/xx-60-60", "2"))
                g("switch", "-q", "main")

    def test_a_newcomer_is_told_before_anything_else(self):
        P = {"aa": dict(name="Có Ảnh", lat=16.0, lon=108.0, squares=[["aa-60-60", 900, ["Lê Lợi", "Đường Số 1"], 16.0, 108.0], ["aa-61-60", 1500, ["Trần Phú"], 16.0, 108.0036]]), "bb": dict(name="Không Ảnh", lat=17.0, lon=107.0, squares=[])}
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "cover.json"
            f.write_text(json.dumps(dict(made="2026-12-29", places=P)))

            def ask(*a):
                with contextlib.redirect_stdout(io.StringIO()) as o, unittest.mock.patch.object(cover, "FILE", f):
                    return cover.main(list(a)), o.getvalue()
            self.assertEqual(ask("co anh", "le loi")[0], 0)
            self.assertIn("aa-60-60", ask("Có Ảnh", "Lê Lợi")[1])
            for a, words in ((("Có Ảnh", "Phố Khác"), ("CHƯA đủ", "aa-61-60", "mapillary.com")), (("Không Ảnh",), ("chưa có con phố nào", "Có Ảnh (2,4 km đường đo được)", "mapillary.com", "area bb 17.0 107.0")),
                             (("16.02", "108.0"), ("CHƯA đủ", "aa-60-60")), (("12", "109"), ("ngoài các vùng",)), (("Xa Lạ",), ("Chưa xem sẵn",))):
                bad, said = ask(*a)
                self.assertTrue(bad)
                for w in words:
                    self.assertIn(w, said)
            ALL, offer = (*G.WAIT, *G.OPEN), "catalogue free"
            for shut in (True, False):  # (models closed, then open: other work is offered only when it can be taken)
                with unittest.mock.patch.multiple(G, WAIT=dict.fromkeys(ALL, "Chưa mở") if shut else {}, OPEN=() if shut else ALL):
                    said = ask("Có Ảnh", "Phố Khác")[1]
                    with contextlib.redirect_stdout(io.StringIO()) as o:
                        plan.show([])
                for t in (said, o.getvalue()):
                    self.assertEqual((offer in t, "Chưa mở" in t), (not shut, shut), t)
            self.assertEqual((ask("16.0005", "108.0")[0], ask("Có Ảnh")[0]), (0, 0))
        with contextlib.redirect_stdout(io.StringIO()):  # the table itself: people write the big town in many ways
            self.assertEqual([cover.main([w]) for w in ("TP.HCM", "Sài Gòn", "hcm", "TP. Hồ Chí Minh", "ha noi", "Huế")], [0, 0, 0, 0, 0, 1])
        C = cover.codes([{"id": i} for i in ("dong-hoi", "dong-ha", "hcm")])
        self.assertEqual(len(C), 3)
        self.assertTrue(all(area.re.fullmatch("[a-z]{2,5}", k) for k in C))


if __name__ == "__main__":
    unittest.main()
