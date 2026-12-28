"""docs/MODEL_STANDARD.md: the steps are read from a model's file (a made-up street sign that has everything, then with one thing
taken away at a time), and only the owner's computer can say yes."""
import gzip
import itertools
import json
import os
import shutil
import struct
import tempfile
import time
import unittest
from pathlib import Path

import numpy as np

from pipeline import devapi as D
from pipeline import model_standard as M

KEY = "prop.sign.test"
TICK = itertools.count(time.time_ns(), 10**9)
RECIPE = {"by": "recipe", "licence": "MIT", "link": "LICENSE"}


def glb(path, nodes, wide=None):
    """A one-metre cube [0..1 high] as every mesh; nodes: glTF nodes, the first is the top."""
    P = np.array([[x, y, z] for x in (-.5, .5) for y in (0, 1) for z in (-.5, .5)], "<f4")
    j = {"asset": {"version": "2.0"}, "nodes": nodes, "buffers": [{"byteLength": P.nbytes}], "bufferViews": [{"buffer": 0, "byteLength": P.nbytes}],
         "accessors": [{"bufferView": 0, "componentType": 5126, "count": 8, "type": "VEC3", "min": P.min(0).tolist(), "max": P.max(0).tolist()}],
         "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 0}}, "normalTexture": {"index": 0}}],
         "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 0}, "material": 0}]}]}
    raw = P.tobytes()
    if wide:  # (one painted triangle, `wide` m its longest edge)
        extra = np.array([[0, 0, 0], [wide, 0, 0], [0, .01, 0]], "<f4").tobytes() + np.array([[1, 1, 1, .5]] * 3, "<f4").tobytes() + np.array([0, 1, 2], "<u2").tobytes() + b"\0\0"
        j["bufferViews"] += [{"buffer": 0, "byteOffset": len(raw), "byteLength": 36}, {"buffer": 0, "byteOffset": len(raw) + 36, "byteLength": 48}, {"buffer": 0, "byteOffset": len(raw) + 84, "byteLength": 6}]
        j["accessors"] += [{"bufferView": 1, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0, 0, 0], "max": [wide, .01, 0]}, {"bufferView": 2, "componentType": 5126, "count": 3, "type": "VEC4"}, {"bufferView": 3, "componentType": 5123, "count": 3, "type": "SCALAR"}]
        j["meshes"][0]["primitives"][0].update(attributes={"POSITION": 1, "COLOR_0": 2}, indices=3)
        raw += extra
    b = json.dumps(j).encode()
    b += b" " * (-len(b) % 4)
    b = b"glTF" + struct.pack("<II", 2, 28 + len(b) + len(raw)) + struct.pack("<II", len(b), 0x4E4F534A) + b + struct.pack("<II", len(raw), 0x4E4942) + raw
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(b, mtime=0))
    t = next(TICK)
    os.utime(path, ns=(t, t))  # (a time of its own: where file times tick coarsely, two writes of one size looked like one file to the readers' cache)


class Pictures(unittest.TestCase):
    def test_only_a_known_model_has_one(self):
        self.assertEqual(D.thumb_path("veh=honda_vision", D.ROOT).name, "veh-honda_vision.webp")
        for bad in (None, "", "../../x", "veh=../x"):
            with self.assertRaises(D.Bad):
                D.thumb_path(bad, D.ROOT)

    def test_a_photo_is_served_covered(self):
        root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, root)
        raw, cov = root / D.WIKIMEDIA_REFS_REL / "vehicle/x.jpg", (root / D.WIKIMEDIA_REFS_REL).parent / "wikimedia_covered/vehicle/x.jpg"
        for f in (raw, cov):
            f.parent.mkdir(parents=True)
            f.write_bytes(b"\xff\xd8\xff")
        self.assertEqual(D._ref_sheet_path("vehicle", "x", "real", root, root), cov)
        self.assertIs(D._ref_sheets_index(root, root)["items"]["vehicle/x"]["covered"], True)
        cov.unlink()
        self.assertIs(D._ref_sheets_index(root, root)["items"]["vehicle/x"]["covered"], False)


class Standard(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        self.f = self.root / M.GAME / "entities/sign.glb.gz"
        self.m = dict(cls="thing", name="biển", file=self.f, node="sign", rec={}, levels=[4000, 1500, 400])
        glb(self.root / M.GAME / "pieces/sign.glb.gz", [{"name": "p"}, {"extras": {"piece": 0, "kg": 20}}, {"extras": {"piece": 1, "kg": 10}}])

    def make(self, top=(), drop=None, **mesh):
        ex = {"made": RECIPE, "ref": [{"photo": "https://commons.wikimedia.org/x", "date": "2025-01-01"}], "measured": {"size": [1, 1, 1], "src": "QCVN 41"}, "kg": 30, "pieces": "pieces/sign.glb.gz", **dict(top)}
        ex.pop(drop, None)
        glb(self.f, [{"name": "sign", "children": [1, 2], "extras": ex}, {"name": "plate", "mesh": 0, "extras": {"part": "plate"}, **mesh}, {"name": "col", "extras": {"collide": "box", "half": [.5, .5, .5]}}])

    def open(self, look=None):
        return [s["n"] for s in M.steps(self.m, look, self.root) if s["ok"] is False]

    def test_steps_come_from_the_file(self):
        self.make()
        seen = {"mark": "ok", "sha": M.sha(self.f), "turned": 8}
        self.assertEqual(self.open(seen), [])
        self.assertIsNone(M.steps(self.m, seen, self.root)[3]["ok"], "a sign has no muscles")
        self.assertEqual(self.open(), [8], "nobody looked")
        self.assertEqual(self.open({**seen, "turned": 3}), [8])
        for top, drop, n in [({}, "ref", 1), ({"ref": [{"photo": "https://maps.google.com/x"}]}, None, 1), ({"measured": {"size": [1, 2, 1], "src": "x"}}, None, 1),
                             ({}, "kg", 6), ({}, "pieces", 6), ({"kg": 90}, None, 6), ({"pieces": "../../../../etc/hosts"}, None, 6), ({"heritage": True}, None, 6)]:
            self.make(top, drop)
            self.assertEqual(self.open(), [n, 8], (top, drop))
        self.make(extras={})
        self.assertEqual(self.open(), [2, 8], "one nameless lump")
        self.make(translation=[0, 0.3, 0])
        self.assertEqual(self.open(), [3, 8], "it floats")
        self.assertIn("30 cm", M.steps(self.m, None, self.root)[2]["why"])
        self.make()
        self.assertEqual(self.open(seen), [], "the same bytes again")
        self.make({"note": "changed"})
        self.assertEqual(self.open(seen), [8], "a changed file wants a new look")
        self.m["levels"] = [4000, 5000, 400]
        self.assertEqual(self.open(), [7, 8])

    def test_a_model_says_who_made_it(self):
        says = lambda: M.steps(self.m, None, self.root)[0]
        for made, word in [(None, "làm bằng gì, giấy phép, địa chỉ nguồn"), ({**RECIPE, "licence": ""}, "chưa ghi giấy phép"), ({**RECIPE, "link": None}, "chưa ghi địa chỉ"), ({**RECIPE, "by": "x"}, "chưa có trong bảng"),
                           ({"by": "kenney", "licence": "CC0", "link": "https://kenney.nl/"}, "trang của chính tệp")]:
            self.make({"made": made})
            self.assertFalse(says()["ok"], made)
            self.assertIn(word, says()["why"][:1].lower() + says()["why"][1:])
        self.make({"made": {"by": "kenney", "licence": "CC0", "link": "https://kenney.nl/assets/car-kit"}})
        self.assertTrue(says()["ok"])

    def test_every_model_here_has_a_maker(self):
        """A new model without its source, licence and link fails here; the list of the older ones only gets shorter."""
        doc, old = M.makers(), {"hunyuan3d": 492, "recipe": 392, "makehuman": 64, "trellis2": 3}
        for by, keys in doc["before"].items():
            self.assertLessEqual(len(keys), old[by], f"{by}: say it in the model's own file (`made`), not under `before`")
        for k, m in M.models().items():
            own = None
            if not m.get("made") and m["file"] and m["file"].exists():
                own = (M.tree(M.head(m["file"]), m["node"])[0][0].get("extras") or {}).get("made")
            if made := own or m["rec"].get("made"):
                self.assertEqual(M.unmade(made, doc), "", k)
            else:
                self.assertTrue(m.get("made"), f"{k}: no source, licence and link (docs/MODEL_STANDARD.md, `made`)")
        text = (M.ROOT / "docs/MODEL_STANDARD.md").read_text()
        for w in doc["makers"]:
            self.assertTrue(w["link"].removeprefix("https://") in text, w["id"])

    def test_a_vehicle_needs_a_photo_of_its_generation(self):
        self.m.update(cls="vehicle", key="veh=x", rec={"category": "car"})
        says = lambda: M.steps(self.m, None, self.root)[0]
        photo = {"photo": "https://commons.wikimedia.org/x"}
        for top, ok in [({}, False), ({"gen": "2023"}, False), ({"gen": "2023", "ref": [{**photo, "gen": "2013"}]}, False), ({"gen": "2023", "ref": [{**photo, "gen": "2013"}, {**photo, "gen": 2023}]}, True)]:
            self.make(top)
            self.assertIs(says()["ok"], ok, (top, says()["why"]))

    def test_how_deep_a_motorbike_goes(self):
        """What opens, paint zones, sticker places, fittings, panels that dent; each missing one is named, and the far copies carry none of it."""
        self.m.update(cls="vehicle", key="veh=x", rec={"category": "moto"})
        opens = ("seat_lid", "fuel_cap", "centre_stand")
        def lack(drop="", wide=.1, far=None, rimless=False, pieces=({"part": "block"}, {"part": "fork"}, {"part": "wheel_f"}, {"part": "wheel_r"}), **top):
            kids = [{"name": f"x_{k}", "extras": {"joint": "special"}} for k in opens] + [{"name": "decal_", "extras": {"decal": "side", "size": [.2, .1, .02]}}, {"name": "fit_", "extras": {"fit": "rack", "size": [.3, .1, .2]}}, {"name": "b", "mesh": 0}] + [{"name": f"burn_{k}", "extras": {"burn": k}} for k in ("engine", "tank")] + [{"name": f"bend_{k}", "extras": {"bend": k}} for k in ("head", "swing")] + [{"name": "w", "extras": {"joint": "wheel", "r": .3, **({} if rimless else {"rim": .2})}}]
            kids = [k for k in kids if not k["name"].endswith(drop or "-")]
            glb(self.f, [{"name": "sign", "children": list(range(1, len(kids) + 1)), "extras": {"id": "x", "zones": {"body": 1, "rims": 3, "seat": 4}, "pieces": "pieces/x.glb.gz", **top}}, *kids], wide)
            glb(self.root / M.GAME / "pieces/x.glb.gz", [{"name": f"p{i}", "extras": {"piece": i, **x}} for i, x in enumerate(pieces)])
            glb(self.root / M.GAME / "parked/x-close.glb.gz", [{"name": "x-2", "mesh": 0, **({"extras": far} if far else {})}])
            j = M.head(self.f)
            N = [(n, n.get("extras") or {}) for n, _ in M.tree(j, "sign")]
            return {k: w for k, w in M.depth(self.m, N[0][1], N, self.root).items() if w}
        self.assertEqual(lack(), {})
        for k in opens:
            self.assertEqual(list(lack(k)), [2], k)
        self.assertEqual(lack("fuel_cap", without=["fuel_cap"]), {})
        self.assertEqual([list(lack(zones={"body": 1})), list(lack("decal_")), list(lack("fit_")), list(lack(wide=.5)), list(lack(wide=None)), list(lack(far={"fit": "rack"}))], [[5], [5], [6], [6], [6], [7]])
        for how in (dict(drop="burn_tank"), dict(drop="bend_head"), dict(rimless=True), dict(pieces=[{}]), dict(pieces=[{"part": "block"}, {"part": "nose"}]), dict(pieces=[{"part": "fork"}]), dict(pieces=[{"part": "block", "hurt": {"loose": 2}}])):
            self.assertEqual(list(lack(**how)), [6], how)

    def test_every_class_says_how_it_gives_way(self):
        """hurt.json has a row for each class of model and for what a street is made of, with a material physics.json knows or one named as missing there."""
        T = json.loads((M.ROOT / M.HURT).read_text())["classes"]
        self.assertLessEqual({*M.CLASSES, "wall", "road", "paving", "ground", "water"}, {*T})
        known = {*json.loads((M.ROOT / "web/data/game/physics.json").read_text())["materials"], "asphalt", "soil", "water", None}
        for k in set(T) - {"read me"}:
            self.assertTrue(T[k]["material"] in known or T[k]["material"].endswith("physics.json"), k)
            self.assertIn(k, " ".join([k, M.hurts(k)]))
        self.assertEqual([k for k in T if k != "read me" and not T[k]["broken"]], ["person", "animal", "water", "effect"])

    def test_what_is_met_most_comes_first(self):
        r = M.seen()
        self.assertEqual(set(r), set(M.models()))
        self.assertLess(r["veh=honda_vision"], r["veh=car_audi_a1"])  # (the lists of live.js and parked.js are still read)
        self.assertLess(r["char=man"], 20)

    def test_a_turned_part_is_measured_by_its_points(self):
        self.make(rotation=[0, 0.3826834, 0, 0.9238795])  # 45 degrees about the vertical
        lo, hi = M.box(self.f, "sign")
        self.assertAlmostEqual(hi[0], 2 ** .5 / 2, 4)
        self.f.write_bytes(b"nonsense")
        self.assertEqual(self.open()[0], 1, "a broken file meets nothing")
        self.assertFalse(any(s["ok"] for s in M.steps(self.m, None, self.root)))

    def test_a_makers_width_leaves_the_mirrors_out(self):
        self.make()
        glb(self.f, [{"name": "sign", "children": [1, 2], "extras": {}}, {"name": "body", "mesh": 0, "extras": {"part": "body"}}, {"name": "glass", "mesh": 0, "translation": [2, 1, 0], "extras": {"part": "mirror_l"}}])
        self.assertAlmostEqual(M.box(self.f, "sign")[1][0], 2.5, 4)
        self.assertAlmostEqual(M.box(self.f, "sign", bare=True)[1][0], .5, 4)

    def test_every_model_of_the_page_has_its_steps(self):
        self.assertEqual(set(M.models()), D.review_ids(D.ROOT, D.ROOT))
        doc = (M.ROOT / "docs/MODEL_STANDARD.md").read_text()
        for s in M.STEPS:
            self.assertIn(f"({s})", doc)
        for v in M.looks().values():
            self.assertFalse(v["mark"] == "ok" and v.get("by") == "builder")


class WhoSaysYes(unittest.TestCase):
    def setUp(self):
        self.out = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.out)
        (self.out / "data").mkdir()

    def save(self, m, who="owner"):
        return D.save_review({"marks": {"char=man": m}}, D.ROOT, self.out, who)["marks"].get("char=man")

    def test_only_the_owner(self):
        self.assertEqual(self.save({"mark": "ok"}, "builder"), {**self.save({"mark": "recheck"}, "builder"), "by": "builder"})
        self.assertEqual(self.save({"mark": "ok", "turned": 8})["mark"], "ok")
        with self.assertRaises(D.Bad):
            self.save(None, "builder")
        was, D.OWNER_KEY = D.OWNER_KEY, self.out / "nokey"
        self.addCleanup(setattr, D, "OWNER_KEY", was)
        self.assertEqual((D.role(False, {}), D.role(False, {"as": "owner"}), D.role(True, {}), D.role(True, {"as": "builder"})), ("builder", "builder", "owner", "builder"))
        D.OWNER_KEY.touch()
        self.assertEqual(D.role(False, {}), "owner")

    def test_spots(self):
        n = {"text": " tay ngắn ", "at": [0.1, 1.23456, 0], "part": "forearm_L"}
        self.assertEqual(self.save({"mark": "fix", "notes": [n]})["notes"], [{"text": "tay ngắn", "at": [0.1, 1.235, 0], "part": "forearm_L"}])
        for bad in ({"at": [0, 1]}, {"at": [0, 1, float("nan")]}, {"at": [0, 1, True]}, {"at": [0, 1, 1e9]}, {"text": " "}, {"text": "x" * 501}, {"part": 3}):
            with self.assertRaises(D.Bad, msg=bad):
                self.save({"mark": "fix", "notes": [{**n, **bad}]})

    def test_take_and_send(self):
        go = lambda do, key="char=man": D.take({"id": key, "do": do}, D.ROOT, self.out)  # noqa: E731
        self.assertIn("char=man", go("take")["doing"])
        with self.assertRaisesRegex(D.Bad, "bước"):
            go("send")  # (its steps are not all met)
        self.assertEqual(go("drop")["doing"], {})
        for bad in [("take", "char=nobody"), ("eat", "char=man"), ("take", 5)]:
            with self.assertRaises(D.Bad):
                go(*bad)


if __name__ == "__main__":
    unittest.main()
