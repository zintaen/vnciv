"""The table of states holds together, and the code it points at still says so."""
import re
import unittest
from unittest import mock

from pipeline import model_standard as ms
from pipeline import model_states as S


class States(unittest.TestCase):
    def test_table(self):
        T = S.table()
        for i, s in T["states"].items():
            self.assertRegex(i, r"^[a-z_]+$")
            self.assertIn(s["g"], T["groups"], i)
            self.assertIn(s["how"], T["hows"], i)
            for g in s["game"].values() if isinstance(s["game"], dict) else [s["game"]]:
                if g:
                    S.where(g)  # (raises when the line is gone)
        used = set()
        for k in T["kinds"]:
            L = k["must"] + k["good"]
            self.assertEqual(len(L), len(set(L)), k["id"])
            self.assertLessEqual(set(L), set(T["states"]), k["id"])
            self.assertFalse(set(L) & set(k.get("never", {})), k["id"])
            self.assertLessEqual(set(k.get("never", {})), set(T["states"]), k["id"])
            self.assertIn(k.get("plan", "human"), T["plans"])
            used |= set(L)
        self.assertEqual(used, set(T["states"]), "a state no kind has")

    def test_every_model_has_a_kind(self):
        self.assertEqual([k for k, m in ms.models().items() if not S.kind(m)], [])

    def test_what_is_new_has_its_states_and_what_is_old_may_wait(self):
        car = dict(cls="vehicle", key="veh=x", rec=dict(category="car"), file=S.TABLE, node=None, levels=[9])
        has = {"joint:wheel", "part:body", "anchor:seat", "rim", "burn:engine", "pieces", "levels", "part:lamp_fl", "part:lamp_rl", "part:signal_fl", "part:horn"}
        with mock.patch.object(S, "words", lambda *a: has), mock.patch.object(S, "without", lambda m: set()), mock.patch.object(S, "before", lambda root: {"veh=x": frozenset({"door"}), "veh=y": frozenset({"door"})}):
            self.assertEqual(S.gaps(car), {})  # it lacked the door from the start
            self.assertEqual(S.gaps({**car, "new": True}), {2: ["mở cửa"]})  # built anew
            self.assertEqual(S.gaps({**car, "key": "veh=z"}), {2: ["mở cửa"]})  # new in the list
            has -= {"pieces", "anchor:seat"}
            self.assertEqual(sorted(S.gaps(car)), [2, 6])  # an older one may not lose what it had
            with mock.patch.object(S, "without", lambda m: {"door", "seated", "torn"}):
                self.assertEqual(S.gaps({**car, "new": True}), {})  # the real one has none

    def test_no_species_goes_with_anothers_motions(self):
        cow = dict(cls="animal", key="animal.land.cow_x", rec={}, file=S.TABLE, node=None, levels=[9])
        with mock.patch.object(S, "words", lambda *a: {"clip:walk", "clip:sit", "clip:pee"}):  # the dog's file on a cow
            self.assertEqual(len(S.strange(cow)), 2)
            self.assertEqual(S.strange({**cow, "key": "animal.land.dog_x"}), [])
        for k, m in ms.models().items():
            if k.startswith("animal.") and m["file"] and m["file"].exists():
                self.assertEqual(S.strange(m), [], k)

    def test_the_list_of_older_gaps_is_of_models_that_are_there(self):
        B, M = S.before(ms.ROOT), ms.models()
        self.assertLessEqual(set(B), set(M))
        for k, w in B.items():
            self.assertLessEqual(w, set(S.kind(M[k])["must"]), k)

    def test_the_shared_motions_fit_their_skeleton(self):
        for i, p in S.table()["plans"].items():
            if not p["file"]:
                continue
            clips, bones = S.shared(i, ms.ROOT)
            self.assertLessEqual({"idle", "walk", "sit"}, clips, i)
            self.assertLessEqual(len(bones), p["bones"], i)
        dog = ms.models()["animal.land.dog_yellow"]  # the first on four legs: it plays every state a dog must have
        self.assertFalse([s["id"] for s in S.states(dog) if s["must"] and s["ok"] is False])
        self.assertEqual(S.table()["plans"]["four"]["bones"], len(ms.head(dog["file"])["skins"][0]["joints"]))
        self.assertIn("clip:walk", S.words(dog, "four"))
        with mock.patch.object(S, "shared", lambda *a: (frozenset({"walk"}), frozenset({"a bone it has not"}))):
            self.assertNotIn("clip:walk", S.words(dog, "four"))  # another skeleton: the motions are not its own

    def test_every_kind_has_its_words(self):
        T = S.table()
        for k in T["kinds"]:
            for i in k["must"] + k["good"]:
                self.assertTrue(S.of(T["states"][i]["use"], k, S.cls_of(k)), f"{k['id']}: {i} has no words")

    def test_heritage_never_breaks(self):
        k = next(k for k in S.table()["kinds"] if k["id"] == "sacred")
        self.assertFalse([i for i in k["must"] + k["good"] if S.table()["states"][i]["g"] == "damage"])

    def test_words_are_known(self):
        ok = re.compile(r"^((clip|joint|part|anchor|burn|fit|attr):\w+|collide|pieces|rim|skin|levels)$")
        for i, s in S.table()["states"].items():
            for w in [w for L in s["has"].values() for w in L] if isinstance(s["has"], dict) else s["has"] or ():
                self.assertRegex(w, ok, i)


if __name__ == "__main__":
    unittest.main()
