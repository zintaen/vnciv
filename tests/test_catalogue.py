"""The shared catalogue (pipeline/catalogue.py): one row for one thing, nothing private, and in no release before the owner opens it."""
import datetime as dt
import json
import os
import re
import tempfile
import unittest
import unittest.mock
from pathlib import Path

from pipeline import catalogue as C
from pipeline import model_gate as G
from tools.build import left_out

WEB, HERE = C.ROOT / "web", C.ROOT / C.OUT


class Catalogue(unittest.TestCase):
    def test_a_release_leaves_it_out(self):
        with unittest.mock.patch.object(C, "PUBLIC", False):
            self.left_out()

    def test_one_switch(self):
        """Page, form and claims open together and close together; what is in the repository agrees with itself."""
        if C.PUBLIC:
            self.assertTrue((C.ROOT / C.FORM).exists())
        with tempfile.TemporaryDirectory() as d, unittest.mock.patch.object(C, "ROOT", Path(d)):
            me, form = Path(d) / "pipeline/catalogue.py", Path(d) / C.FORM
            me.parent.mkdir()
            form.parent.mkdir(parents=True)
            me.write_text("PUBLIC = False  # x\n")
            form.write_text("a")
            for on, twice in ((False, 1), (True, 2), (False, 1)):
                for _ in range(twice):
                    self.assertEqual(C.switch(on), 0)
                self.assertEqual((me.read_text(), form.exists(), Path(f"{form}.off").exists()), (f"PUBLIC = {on}  # x\n", on, not on))
        for on, who, shut in ((False, "outside", True), (False, None, True), (False, "member", False), (False, "owner", False), (True, "outside", False)):
            with unittest.mock.patch.object(C, "PUBLIC", on), unittest.mock.patch("pipeline.rights.level", return_value=who):
                self.assertEqual(bool(C.closed()), shut)

    def left_out(self):
        for f in C.PAGE:
            at, name = (WEB / f).parent, Path(f).name
            self.assertTrue((WEB / f).exists(), f)
            self.assertIn(name, left_out(at, os.listdir(at)) | ({name} if at == WEB / "js" else set()), f)  # (js/ is bundled from its entries, never copied)
            with unittest.mock.patch.object(C, "PUBLIC", True):
                self.assertNotIn(name, left_out(at, os.listdir(at)), f)
        self.assertIn("js", left_out(WEB, os.listdir(WEB)))
        mine = {WEB / f for f in C.PAGE} | {WEB / "js/core/level_table.js"}
        for f in [*WEB.glob("*.html"), *WEB.glob("*.xml"), *WEB.glob("*.js"), *(WEB / "js").rglob("*.js")]:  # linked from nowhere
            if f not in mine and "vendor" not in f.parts:
                self.assertNotRegex(f.read_text(encoding="utf-8"), r"danh-muc|catalogue\.js|data/catalogue", f)

    def test_private_names(self):
        for n in ("Đường vào nhà ông Ba", "lối vào nhà", "Nhà cô Lan", "Ngõ nhà bà Tư", "Số nhà 23, 25", "ĐƯỜNG VÔ NHÀ VŨ", "Hẻm 0912 345 678", "https://x.vn"):
            self.assertRegex(n, C.PRIVATE)
        for n in ("Phố Nhà Thờ", "Đường Cô Giang", "Ngõ Nhà Chung", "Đường vào Nhà máy nước", "Cầu Nhà Bè", "Ngõ 1 Nhà văn hoá Thôn 2", "Đường Bà Huyện Thanh Quan", "Ngách 532/2/15 Ngọc Thụy", "Đường vào nhà văn hóa"):
            self.assertNotRegex(n, C.PRIVATE)

    def test_one_row_for_one_thing(self):
        """An outfit and its wearer are one row, a general body that stands for listed vehicles is none, what exists is to be built anew."""
        M = {"veh=a": dict(name="A", cls="vehicle", node="a"), "vehicle.bus.bus": dict(name="xe buýt", cls="vehicle", node="veh_bus"), "char=nurse": dict(name="Y tá", cls="person", node="n"),
             "tree.x": dict(name="Cây x", cls="plant", node="x")}
        cars = dict(codes={"class": {"bus": "Xe buýt"}}, vehicles=[dict(id="a", name="A", **{"class": "bus"}), dict(id="b", name="B", kit=["veh_bus"], **{"class": "bus"}), dict(id="c", name="C", dropped=True, **{"class": "bus"})])
        people = [dict(id="person.uniform.yta", ten="Y tá", loai="dong_phuc", lam="ghep"), dict(id="person.role.nurse", ten="Y tá", loai="vai", lam="ghep", id_cu=["person.service.nurse"]), dict(id="person.move.walk", ten="Đi", loai="dong_tac")]
        with unittest.mock.patch("pipeline.model_standard.models", return_value=M):
            R, redo, _ = C.model_rows(cars, people)
            self.assertNotIn("veh=a", C.model_rows(cars, people, {"veh=a"})[1], "its new model is in")
        self.assertEqual(sorted(R), ["person.move.walk", "person.role.nurse", "tree.x", "veh=a", "veh=b"])
        self.assertEqual(C.model_states(R, redo, M, {"tree.x": {"mark": "ok"}}), {"veh=a": "redo", "veh=b": "none", "person.role.nurse": "redo", "person.move.walk": "none", "tree.x": "ok"})

    def test_the_movements_said_to_be_there_are(self):
        import gzip
        import struct
        b = gzip.decompress((WEB / "assets/game/people/moves.bin.gz").read_bytes())
        clips = {c["name"] for c in json.loads(b[4:4 + struct.unpack("<I", b[:4])[0]])["clips"]} | set(json.loads((WEB / "assets/game/chars/chars.json").read_text())["clips"])
        code = "".join((WEB / "js/ext/game" / f).read_text() for f in ("pose.js", "hero/pose.js", "rise.js"))
        listed = {r[0]: r[3] for r in C.read("m-move.json")["rows"]}
        for k, w in C.MOVES.items():
            self.assertTrue(w in clips or re.search(rf"\b{w}\b", code), (k, w))
            self.assertEqual(listed["person.move." + k], "look", k)

    def test_claims_never_say_who(self):
        S = C.states({"hcm-55-57": (12, 1.0, False), "hcm-55-58": (13, 9.0, True)}, {"moc_go": (14, 2.0, False)}, dt.date(2027, 1, 1))
        self.assertEqual({k: v[0] for k, v in S["street"].items()}, {"hcm-55-57": "2027-01-03"})
        self.assertEqual(S["model"], {"moc_go": "2027-01-06"})
        self.assertEqual(C.states(None, None)["street"], C.read("state.json")["street"])  # GitHub silent: the last known stay

    def test_the_files(self):
        """Every province and kind has its file, as many rows as the index says, and nothing beside name, place and state."""
        ix, seen = C.read("index.json"), set()
        for p, _, n, *_ in ix["provinces"]:
            D = C.read(f"s-{p}.json")["communes"]
            self.assertEqual(sum(len(c[5]) for c in D), n)
            self.assertFalse([r[0] for c in D for r in c[5] if C.PRIVATE.search(r[0]) or len(r) > 5])
        for k, _, n, by in ix["kinds"]:
            R = C.read(f"m-{k}.json")["rows"]
            self.assertEqual(len(R), n)
            self.assertEqual({w: sum(r[3] == w for r in R) for w in by}, by)
            self.assertEqual(sum(by.values()), n)
            for r in R:
                self.assertEqual(len(r), 4)
                self.assertNotRegex(r[1] + r[2], r"https?:|www\.|/User[s]/")
                self.assertIn(r[3], ("none", "redo", "look", "fix", "ok"))
                self.assertNotIn(r[0], seen)
                seen.add(r[0])
        self.assertEqual({f.name for f in HERE.glob("*.json")}, {"index.json", "state.json", *(f"s-{p[0]}.json" for p in ix["provinces"]), *(f"m-{k[0]}.json" for k in ix["kinds"])})
        self.assertLess(max(f.stat().st_size for f in HERE.glob("*.json")), 2_000_000)

    def test_models_open_with_their_claim_command(self):
        """No line to copy before pipeline/model_claim.py is there; with it, nothing has to be written anew."""
        for there in (False, True):
            with tempfile.TemporaryDirectory() as d, unittest.mock.patch.object(C, "ROOT", Path(d)):
                (Path(d) / C.OUT).mkdir(parents=True)
                (Path(d) / C.OUT / "state.json").write_text('{"day": "2027-01-01"}')
                if there:
                    (Path(d) / "pipeline").mkdir()
                    (Path(d) / "pipeline/model_claim.py").write_text("")
                self.assertEqual(json.loads(C.state_now()), {"day": "2027-01-01", "take": there})

    def test_measured_streets_have_a_row(self):
        """By its name in a commune of the list, or one of its own with the commune it lies in."""
        for s in json.loads((WEB / "data/game/level.json").read_text())["streets"]:
            r = C.measured(s)
            self.assertIn(r[4], [p[0] for p in C.read("index.json")["provinces"]], s["name"])
            self.assertTrue(len(r) == 5 or r[5], s["name"])

    def test_the_page_says_what_is_closed(self):
        """What HQ and the page read is written anew with the switch, and names every class that waits."""
        self.assertEqual(C.read("index.json")["notes"], C.NOTES)
        self.assertEqual({k: C.NOTES.get(k) for k in G.WAIT}, G.WAIT)
        self.assertEqual(C.NOTES.get("outfit"), G.WAIT.get("wear"))

    def test_free_shows_only_what_can_be_taken(self):
        import contextlib
        import io
        read = C.read

        def free(*a, held=({}, None), shut=False):
            """shut: every kind of model waits; else only what is worn"""
            K = (*G.WAIT, *G.OPEN)
            W = dict.fromkeys(K if shut else ("wear",), "Chưa mở")
            N = {k: v for k, v in C.NOTES.items() if k not in K} | W | {"outfit": "Chưa mở"}
            with contextlib.redirect_stdout(io.StringIO()) as t, unittest.mock.patch.object(C, "claims", return_value=held), \
                    unittest.mock.patch.object(C, "read", lambda f: read(f) | ({"notes": N} if f == "index.json" else {})), \
                    unittest.mock.patch.multiple(G, WAIT=W, OPEN=tuple(k for k in K if k not in W)):
                self.assertEqual(C.free(list(a)), 0)
            return t.getvalue()
        for a in (("vios",), ("vios", "--in", "vehicle"), ("ghế",), ("--in", "outfit"), ("tôn thất thiệp",)):  # closed: streets as before, no model and no line that claims one
            t = free(*a, "--all", shut=True)
            self.assertNotIn("model_claim", t)
            self.assertIn("Mẫu vật. Chưa mở", t)
        self.assertIn("BUILD: nhận dựng đường", t)
        t = free("ton that thiep", "--all")
        self.assertIn('BUILD: nhận dựng đường "Tôn Thất Thiệp", ', t)
        self.assertNotIn("Sài Gòn, ", t)  # somebody is at that one
        self.assertIn("--all", free("--in", "HN"))
        self.assertTrue(free("--in", "move").startswith("0 "))
        self.assertIn("nhựa", free("ghế").split("\n")[1].lower())  # (the thing itself, not a coach with seats or a street of that name)
        self.assertEqual(C.free(["--in", "moto"]), 2)  # (a word that is no part of the catalogue is said to be wrong, not "nothing is free")
        self.assertIn("máy", free("xe", "máy").split("\n")[1].lower())
        with unittest.mock.patch.object(C, "state_now", return_value=json.dumps(C.read("state.json") | {"take": True}).encode()):
            t = free("vios", "--in", "vehicle", held=(None, None))
        self.assertIn("python3 -m pipeline.model_claim veh=", t)
        self.assertIn('--better "', t)
        self.assertIn("GitHub không trả lời", t)

    def test_the_form_asks_for_nothing_private(self):
        t = next(f for f in (C.ROOT / C.FORM, C.ROOT / (C.FORM + ".off")) if f.exists()).read_text(encoding="utf-8")
        self.assertEqual(re.findall(r"^    id: (\w+)", t, re.M), ["kind", "name", "where", "source", "clean"])
        for w in ("địa chỉ nhà", "số điện thoại", "ảnh có người"):
            self.assertIn(w, t)
        self.assertEqual(json.dumps(re.findall(r'"(Đường phố|Mẫu đồ vật)"', t)), json.dumps(["Đường phố", "Mẫu đồ vật"]))


if __name__ == "__main__":
    unittest.main()
