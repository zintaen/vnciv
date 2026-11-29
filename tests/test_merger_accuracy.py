"""The 2025 commune arrangement read from the 34 resolutions (pipeline/build/ext_former.py) and web/data/former.json."""
import json
import unittest
from pathlib import Path

from pipeline.build.ext_former import fix, loose, parse_clause
from pipeline.fetch import RAW

WEB = Path(__file__).resolve().parent.parent / "web" / "data" / "former.json"


class TestParse(unittest.TestCase):
    def test_shares_and_hints(self):
        c = fix("Sắp xếp toàn bộ diện tích tự nhiên, quy mô dân số của xã Dương Xá, xã Kiêu Kỵ, một phần diện tích tự "
                "nhiên, toàn bộ quy mô dân số của thị trấn Trâu Quỳ, một phần diện tích tự nhiên, quy mô dân số của "
                "phường Thạch Bàn và các xã Phú Sơn (huyện Gia Lâm), Cổ Bi, một phần diện tích tự nhiên của xã Bát "
                "Tràng thành xã mới có tên gọi là xã Gia Lâm .")
        r = parse_clause(c)
        self.assertEqual((r["kind"], r["name"]), ("xã", "Gia Lâm"))
        got = [(s, k, n, h) for s, k, n, h, _ in r["from"]]
        self.assertEqual(got, [("w", "xã", "Dương Xá", None), ("w", "xã", "Kiêu Kỵ", None),
                               ("a", "thị trấn", "Trâu Quỳ", None), ("p", "phường", "Thạch Bàn", "huyện Gia Lâm"),
                               ("p", "xã", "Phú Sơn", "huyện Gia Lâm"), ("p", "xã", "Cổ Bi", None),
                               ("o", "xã", "Bát Tràng", None)])
        self.assertEqual([own for *_, own in r["from"]][3:5], [False, True])  # the hint is printed after Phú Sơn

    def test_glued_words_and_rest(self):
        c = fix("9.Sắp xếptoàn bộ diện tích tự nhiên, quy mô dân sốcủa xã Cẩm Đoài,phần còn lạicủa phường Tứ Minh "
                "sau khi sắp xếp theo quy định tại khoản 27 Điều nàythành phường mới có tên gọi là phườngTứ Minh .")
        r = parse_clause(c.split(". ", 1)[1])
        self.assertEqual([(s, k, n) for s, k, n, *_ in r["from"]],
                         [("w", "xã", "Cẩm Đoài"), ("r", "phường", "Tứ Minh")])

    def test_special_zone(self):
        r = parse_clause("Sắp xếp toàn bộ diện tích tự nhiên, quy mô dân số của huyện Hoàng Sa thành đặc khu có tên "
                         "gọi là đặc khu Hoàng Sa .")
        self.assertEqual((r["kind"], r["name"], r["from"][0][:3]), ("đặc khu", "Hoàng Sa", ("w", "huyện", "Hoàng Sa")))

    def test_loose(self):
        self.assertEqual(loose("Xã Đăk Pxi"), loose("Xã Đắk PXi"))
        self.assertEqual(loose("Thị trấn N.T Phong Hải"), loose("thị trấn Nông trường Phong Hải"))
        self.assertNotEqual(loose("Xã Phú Tân"), loose("Xã Phú Tâm"))


@unittest.skipUnless((RAW / "nq_communes_2025" / "1687.html").exists()
                     and (RAW / "nso_dvhc" / "DanhMucPhuongXa_2025-06-30.xml").exists(), "raw resolutions not fetched")
class TestAgainstResolutions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from pipeline.build.ext_former import check
        cls.r = check()
        cls.s = cls.r["stats"]

    def test_every_new_unit_in_its_resolution(self):
        # name and type (xã, phường, đặc khu) of all 3,321 units as in the NSO register of 1 July 2025
        self.assertEqual(self.s["new_units_in_text"], 3321)
        for k in ("new_not_in_text", "new_not_in_register", "new_twice", "count_mismatch"):
            self.assertFalse(self.r["report"].get(k), k)

    def test_former_units(self):
        self.assertGreaterEqual(self.s["former_matched"], 10300)
        un = self.r["report"]["former_unmatched"]
        # 192 are Bắc Giang's (the register's list for 30 June 2025 has none of them); the rest are listed
        self.assertEqual(sum(x.startswith("1658/") and x.endswith("not in the register") for x in un), 192)
        self.assertLessEqual(len(un), 260)

    def test_official_map_agrees(self):
        self.assertGreaterEqual(self.s["official_map_agrees"], 3300)
        self.assertLessEqual(self.s["official_map_differs"], 20)

    def test_samples(self):
        u, f = self.r["units"], {x[0]: x for x in self.r["former"]}
        # 1656, clause 1: phường Hoàn Kiếm from the whole of Hàng Bạc (00061) and part of Tràng Tiền (00079)
        self.assertIn(["00061", "w"], u["00070"]["f"])
        self.assertIn(["00079", "p"], u["00070"]["f"])
        self.assertEqual(f["00061"][5], "00070")      # Hàng Bạc went wholly to Hoàn Kiếm
        self.assertIsNone(f["00079"][5])               # Tràng Tiền was split


@unittest.skipUnless(WEB.exists(), "former.json not built")
class TestFile(unittest.TestCase):
    def test_sole_is_consistent(self):
        d = json.loads(WEB.read_text())
        self.assertEqual(len(d["units"]), 3321)
        for code, name, di, pi, to, sole in d["former"]:
            people = [t[0] for t in to if t[1] in "wapr"]
            if sole:
                self.assertEqual(people, [sole], code)
                self.assertTrue(all(len(t) == 2 or t[2] != "d" for t in to), code)
            self.assertLess(di, len(d["districts"]))
            self.assertLess(pi, len(d["provinces"]))


if __name__ == "__main__":
    unittest.main()
