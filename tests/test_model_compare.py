"""A model built anew against the one it replaces, with the worked example of BUILD: tools/blender/example_post.py."""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from pipeline import model_compare as mc
from pipeline import model_gaps as mg

sys.path.insert(0, str(mc.ms.ROOT / "tools/blender"))
import example_post  # noqa: E402


class Compare(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        t = tempfile.TemporaryDirectory()
        cls.addClassCleanup(t.cleanup)
        cls.f = {}
        for k, a in (("right", []), ("wrong", ["--wrong"])):
            with mock.patch.object(example_post, "OUT", Path(t.name) / k), contextlib.redirect_stdout(io.StringIO()):
                example_post.main(a)
            cls.f[k] = Path(t.name) / k / "post.glb"
        f = cls.f["right"]
        cls.old = dict(cls="thing", name="Cọc tiêu", file=f, node=None, rec={}, levels=[mc.triangles(f)], beside=f.parent)

    def no(self, new, **F):
        return [t for ok, t in mc.compare(self.old, new, dict(better="x", **F)) if not ok]

    def test_the_same_one_is_not_worse(self):
        n = mc.new_one(self.old, self.f["right"], {})
        self.assertEqual([t for t in self.no(n) if ": mất" in t or ": 1 " in t], [])
        self.assertTrue(all(t.startswith(("kém hơn", "bằng mẫu cũ", "tốt hơn")) and ok != t.startswith("kém hơn") for ok, t in mc.compare(self.old, n, {})))
        self.assertTrue([t for ok, t in mc.compare(self.old, n, {}) if not ok and "chưa nói" in t])

    def test_a_wrong_size_is(self):
        self.assertTrue(any(t.startswith("kém hơn: 1 ") and "0,77" in t for t in self.no(mc.new_one(self.old, self.f["wrong"], {}))))

    def test_a_part_goes_only_with_a_reason_and_its_source(self):
        n, of = mc.new_one(self.old, self.f["right"], {}), mc.of
        with mock.patch.object(mc, "of", lambda m: {**of(m), "part": of(m)["part"] - ({"head"} if m is n else set())}):
            for left, gone in (({}, True), ({"head": "x"}, True), ({"head": dict(why="none on this type")}, True), ({"head": dict(why="none on this type", source="QCVN 41:2024")}, False)):
                with self.subTest(left):
                    self.assertEqual(any("mất bộ phận head" in t for t in self.no(n, left_out=left)), gone)

    def test_a_state_is_not_lost_and_the_wanted_ones_are_there(self):
        n = mc.new_one(self.old, self.f["right"], {})
        s = lambda i, ok, must=False: dict(id=i, vi=i.upper(), ok=ok, must=must)  # noqa: E731
        for new, left, word in (([s("door", True), s("sit", True, True)], {}, None), ([s("door", False), s("sit", True, True)], {}, "mất chế độ door"), ([s("sit", True, True)], {}, "mất chế độ door"),
                                ([s("sit", True, True)], {"door": dict(why="none on this type", source="the maker's sheet")}, None), ([s("door", True), s("sit", False, True)], {}, "chưa có chế độ phải có: SIT (sit)")):
            with self.subTest(new=new, left=left), mock.patch.object(mc.model_states, "gaps", lambda *a: {}), mock.patch.object(mc.model_states, "states", lambda m: new if m is n else [s("door", True), s("sit", False, True)]):
                L = [t for t in self.no(n, left_out=left) if "chế độ" in t]
                self.assertEqual(len(L), int(bool(word)), L)
                self.assertTrue(not word or word in L[0], L)

    def test_heavier_only_with_a_reason(self):
        n = {**mc.new_one(self.old, self.f["right"], {}), "levels": [4000, 900, 100]}
        self.assertTrue(any("4.000 tam giác, mẫu cũ 18" in t for t in self.no(n)))
        self.assertFalse(any("tam giác" in t for t in self.no(n, heavier="round edges")))

    def test_the_packed_old_one_is_held_against_the_packed_new_one(self):
        import gzip
        g = self.f["right"].with_name("packed.glb.gz")
        g.write_bytes(gzip.compress(self.f["right"].read_bytes()))
        old, n = {**self.old, "file": g, "rec": dict(bytes=g.stat().st_size)}, mc.new_one(self.old, self.f["right"], {})
        self.assertEqual([t for ok, t in mc.compare(old, n, dict(better="x")) if "byte" in t and not ok], [])


def box(gone=(), turned=(), other=(), dent=()):
    """A model as model_gaps.triangles() gives it: a box of 4 x 1.5 x 2 m with its sides cut in squares; numbers of triangles that are missing, face inwards, have another colour, are shaded otherwise"""
    T, n = [], 8
    for ax in range(3):
        for side in (0, 1):
            for i in range(n):
                for j in range(n):
                    q = np.zeros((4, 3))
                    q[:, ax], q[:, (ax + 1) % 3], q[:, (ax + 2) % 3] = side, np.array([i, i + 1, i + 1, i]) / n, np.array([j, j, j + 1, j + 1]) / n
                    q = (q if side else q[::-1]) * (2, 1.5, 4)
                    T += [q[[0, 1, 2]], q[[0, 2, 3]]]
    T = np.array(T)
    N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    V = np.zeros((len(T), 3, 8))
    V[..., :3], V[..., 3:6] = (N / np.linalg.norm(N, axis=1, keepdims=True))[:, None], .8
    V[list(other), :, 3:6] = .01
    V[list(dent), :, :3] = V[list(dent), :, :3][..., [1, 2, 0]] + .3
    T[list(turned)] = T[list(turned), ::-1]
    k = [i for i in range(len(T)) if i not in gone]
    return [(T[k], V[k], False, np.ones((2, 2, 3)))]


def file_of(parts):
    """A glb: for each (has it the material, has it a place in the picture) one dark triangle; the only material's picture is red"""
    from PIL import Image
    p = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(p, "PNG")
    tri, col, uv = (np.array(q, "<f4").tobytes() for q in ([[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[.2, .2, .2]] * 3, [[0, 0]] * 3))
    b, views = b"", []
    for q in (tri, col, uv, p.getvalue()):
        views.append(dict(buffer=0, byteOffset=len(b), byteLength=len(q)))
        b += q + b"\0" * (-len(q) % 4)
    j = dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(mesh=0)], bufferViews=views, buffers=[dict(byteLength=len(b))], images=[dict(bufferView=3, mimeType="image/png")],
             textures=[dict(source=0)], materials=[dict(pbrMetallicRoughness=dict(baseColorTexture=dict(index=0)))],
             accessors=[dict(bufferView=i, componentType=5126, count=3, type=t) for i, t in enumerate(("VEC3", "VEC3", "VEC2"))],
             meshes=[dict(primitives=[dict(attributes=dict(POSITION=0, COLOR_0=1, **(dict(TEXCOORD_0=2) if u else {})), **(dict(material=0) if m else {})) for m, u in parts])])
    h = json.dumps(j).encode()
    h += b" " * (-len(h) % 4)
    n = lambda x: len(x).to_bytes(4, "little")  # noqa: E731
    return b"glTF" + (2).to_bytes(4, "little") + (28 + len(h) + len(b)).to_bytes(4, "little") + n(h) + b"JSON" + h + n(b) + b"BIN\0" + b


class Gaps(unittest.TestCase):
    def setUp(self):
        q = mock.patch.object(mg, "RES", 80)
        q.start()
        self.addCleanup(q.stop)

    SPOT = range(128 + 36, 128 + 42)  # six triangles that hang together on one side

    def test_each_fault_is_found_and_named(self):
        full = box()
        for kind, copy in (("hole", box(gone=self.SPOT)), ("hole", box(turned=self.SPOT)), ("picture", box(other=self.SPOT)), ("shade", box(dent=self.SPOT))):
            with self.subTest(kind):
                self.assertEqual([k for k, (x, y, no) in mg.new_ones((full, full), (full, copy)).items() if no], [kind])
                self.assertFalse(any(no for *_, no in mg.new_ones((full, copy), (full, copy)).values()), "the old one has it too")
                self.assertFalse(any(no for *_, no in mg.new_ones((full, copy), (full, full)).values()), "mended")

    def test_a_part_without_a_material_keeps_its_own_colour(self):
        try:
            import PIL  # noqa: F401
        except ImportError as e:
            self.skipTest(str(e))
        with tempfile.TemporaryDirectory() as t:
            (Path(t) / "x.glb").write_bytes(file_of([(True, True), (False, True), (True, False), (False, False)]))
            self.assertEqual([pic is not None for *_, pic in mg.triangles(Path(t) / "x.glb")], [True, False, False, False])

    def test_the_new_one_needs_every_copy_the_game_has(self):
        full, old = box(), dict(file=Path("old"), node=None)
        with mock.patch.object(mc, "copies", lambda old, f=None: {"far-1": ("new1", None), "parked-0": ("newp", None)} if f else {"far-1": ("a", None), "far-2": ("b", None), "parked-0": ("c", None), "parked-1": ("d", None)}), \
                mock.patch.object(mg, "triangles", lambda f, node=None: box(gone=self.SPOT) if f == "newp" else full):
            R = mc.faults(old, dict(file=Path("new"), node=None))
        self.assertEqual([ok for ok, _ in R], [True, True, False, False])
        self.assertIn("bản đỗ nhìn gần có lỗ thủng", R[2][1])
        self.assertIn("chưa dựng lại bản đỗ nhìn xa", R[3][1])


class Pictures(unittest.TestCase):
    def test_the_outlines_in_centimetres(self):
        try:
            from PIL import Image
            from tools import model_pairs as mp
        except ImportError as e:
            self.skipTest(str(e))

        def png(x0, x1):
            m = Image.new("RGB", (200, 100), "white")
            m.paste("black", (x0, 20, x1, 80))
            b = io.BytesIO()
            m.save(b, "PNG")
            return b.getvalue()
        with tempfile.TemporaryDirectory() as t:
            self.assertEqual(mp.outlines(png(50, 150), png(44, 160), 50, Path(t) / "o.png"), ((200, 120), (232, 120), 20, 0))
            self.assertEqual(mp.outlines(png(50, 150), png(0, 0), 50, Path(t) / "o.png")[1], (0, 0))
        g = {"nodes": [dict(name="a-0"), dict(name="a-1", extras=dict(ref=[dict(photo="https://x.org/1", licence="CC BY 4.0", gen="2018"), dict(photo="https://lh5.googleusercontent.com/x")]))]}
        with mock.patch.object(mp.ms, "head", lambda f: g):
            self.assertEqual(mp.photos("f", "a-1"), [("https://x.org/1", "2018, giấy phép: CC BY 4.0")])
        h = mp.page("x", [(True, "bằng mẫu cũ"), (False, "kém hơn")], [("https://x.org/1", "<b>", "mẫu cũ"), ("javascript:alert(1)", "", "mẫu mới")], [], [])
        self.assertIn('href="https://x.org/1"', h)
        self.assertNotIn('href="javascript', h)
        self.assertIn("&lt;b&gt;", h)
        self.assertLess(h.index("kém hơn"), h.index("bằng mẫu cũ"))


class Alone(unittest.TestCase):
    def test_the_heaviest_is_only_known_where_all_models_are(self):
        new = dict(cls="house", levels=[900])
        for file, n, want in ((Path(__file__), 1000, True), (Path(__file__), 100, False), (Path("not-fetched.glb"), 100, True)):
            M = {"a": dict(cls="house", levels=[n], file=Path(__file__)), "b": dict(cls="house", levels=[], file=file)}
            with mock.patch.object(mc.ms, "models", return_value=M), mock.patch.object(mc.ms, "steps", return_value=[]), mock.patch.object(mc.model_states, "without", return_value=()):
                self.assertEqual([ok for ok, _ in mc.alone(new)], [want])


if __name__ == "__main__":
    unittest.main()
