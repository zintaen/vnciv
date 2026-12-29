import contextlib
import datetime as dt
import io
import re
import unittest
from unittest import mock

from pipeline import model_claim as mc
from pipeline import rights
from pipeline.model_standard import models
from pipeline.street import plan

NOW = dt.datetime(2026, 12, 24, tzinfo=dt.timezone.utc)
PR = lambda n, day, title="[model] a_thing", draft=True: dict(number=n, title=title, isDraft=draft, commits=[dict(committedDate=f"2026-12-{day}T00:00:00Z")])


class ModelClaim(unittest.TestCase):
    def test_one_thing_one_holder(self):
        c = lambda *L: {k: v[0] for k, v in plan.claims(list(L), NOW, mc.TITLE, mc.DAYS).items()}
        self.assertEqual(c(PR(9, 23), PR(7, 22)), {"a_thing": 7})
        self.assertEqual(c(PR(9, 23), PR(7, 16)), {"a_thing": 9})  # 8 days without a push
        self.assertEqual(c(PR(9, 23), PR(7, 18)), {"a_thing": 7})  # (longer than a street's 3)
        self.assertEqual(c(PR(9, 23, "[model] a_thing__r2"), PR(7, 22)), {"a_thing": 7})  # a rebuilt one is the same thing
        self.assertEqual(c(PR(9, 23), PR(7, 30)), {"a_thing": 9})  # a day to come holds nothing
        self.assertEqual(c(PR(7, 22, "[street] hcm-60-60"), PR(8, 22, "[model] A_Thing"), PR(9, 22, "x [model] a_thing"), PR(10, 22, "[model] a_thing\u200b")), {})
        self.assertEqual(plan.claims([PR(7, 22, "[street] hcm-60-60 again")], NOW)["hcm-60-60"][0], 7)

    def test_every_key_is_a_folder_of_its_own(self):
        N = [mc.folder(k) for k in models()]
        self.assertEqual(len(set(N)), len(N))
        for n in N:
            self.assertEqual(re.fullmatch(mc.TITLE, f"[model] {n}")[1], n)  # (yamaha_r15 and audi_r8 are no second builds)
            self.assertTrue(rights.MAY.fullmatch(f"{mc.FOLDER}{n}/recipe.py"), n)
            self.assertTrue(rights.MAY.fullmatch(f"{mc.FOLDER}{n}__r2/figures.json"), n)

    def test_names_that_exist(self):
        M = {"thing.post": dict(name="Cọc tiêu"), "veh=honda_vision": dict(name="Honda Vision"), "tree.sao": dict(name="Cây sao đen")}
        near = lambda *a: [k for k, _ in mc.near(*a, M)]
        self.assertEqual(near("guide_post", "Coc tieu"), ["thing.post"])
        self.assertEqual(near("vision", "Xe Honda Vision 2024"), ["veh=honda_vision"])
        self.assertEqual(near("cay_sao_den", "x y"), ["tree.sao"])
        self.assertEqual(near("fire_hydrant", "Trụ nước chữa cháy"), [])

    def run_it(self, *a, claims=None):
        M = {"thing.post": dict(name="Cọc tiêu", file="x"), "thing.stall": dict(name="Quầy", file=None)}
        with mock.patch("pipeline.model_standard.models", return_value=M), mock.patch.object(plan, "open_claims", return_value=claims) as q, mock.patch.object(plan, "run", side_effect=AssertionError("published")), \
                contextlib.redirect_stdout(io.StringIO()) as o, contextlib.redirect_stderr(io.StringIO()):
            return mc.main(list(a)), o.getvalue(), q

    def test_nothing_is_published_without_a_yes(self):
        for a, code, word in ((["thing.post"], 1, "--better"), (["thing.post", "--better", "rounder"], 3, "Ask the person"), (["new_thing"], 2, "--vi"), (["post_2", "--vi", "Cọc tiêu"], 3, "thing.post"),
                              (["post_2", "--vi", "Cọc tiêu", "--different"], 3, "Ask the person"), (["9"], 2, "small letters"), ([], 2, "Take one model")):
            with self.subTest(a):
                got = self.run_it(*a, claims={})
                self.assertEqual(got[0], code, got[1])
                self.assertIn(word, got[1])
        self.assertIn("held by #7", self.run_it("thing.stall", "--better", "x", claims={"thing_stall": (7, 1, False)})[1])
        self.assertIn("gh auth login", self.run_it("thing.stall", "--better", "x")[1])

    def test_built_anew_only_after_a_yes(self):
        k = mc.folder(next(iter(models())))
        self.assertIn("exists", mc.agreed(k, ["none", mc.YES])[0])  # never in the old one's place
        self.assertIn(mc.YES, mc.agreed(k + "__r2", ["none"])[0])
        self.assertEqual(mc.agreed(k + "__r2", ["none", mc.YES]), [])
        self.assertIn("not in the game", mc.agreed("no_such_thing__r2", [mc.YES])[0])
        self.assertEqual(mc.agreed("no_such_thing", ["none"]), [])

    def test_the_gate_asks_who_holds_it(self):
        self.assertEqual(self.run_it("--holder", "[model] a_thing__r2 wheels", claims={"a_thing": (7, 1, False)})[:2], (0, "7\n"))
        self.assertEqual(self.run_it("--holder", "[street] hcm-60-60 x", claims={"hcm-60-60": (4, 1, False)})[:2], (0, "4\n"))
        self.assertEqual(self.run_it("--holder", "[model] a_thing", claims={})[:2], (0, "\n"))
        self.assertEqual(self.run_it("--holder", "tidy")[:2], (0, ""))
        self.assertEqual(self.run_it("--holder", "[model] a_thing")[0], 1)  # GitHub does not answer: no is safer than yes

    def test_the_token_never_meets_a_file_from_outside(self):
        J = (plan.ROOT / ".github/workflows/street.yml").read_text().split("\n      - ")
        T = [s for s in J if "GH_TOKEN" in s]
        self.assertEqual(len(T), 1)
        self.assertNotIn("git ", T[0].split("run:")[1])
        self.assertLess(J.index(T[0]), next(i for i, s in enumerate(J) if "git fetch" in s))


if __name__ == "__main__":
    unittest.main()
