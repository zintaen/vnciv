"""The level of building (pipeline/street/level.py): nothing without data is ever built; the file in the repository says what the repository holds."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from pipeline import devapi as D
from pipeline.street import level as L

DUONG = "hcm-1-1/duong-thu"  # (a street of the test's own: the sample's data under another name, one thing missing where it was drawn)


class Level(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        shutil.copytree(L.ROOT / L.DATA, self.root / L.DATA)
        shutil.copy2(L.ROOT / L.FILE, self.root / L.FILE)
        for f in (self.root / L.DATA).glob("hcm-*--*"):  # (a copy for one's own look, not in git)
            f.unlink()
        d = self.root / L.DATA / DUONG.split("/")[0]
        d.mkdir()
        (d / "duong-thu.json").write_text(json.dumps({**json.loads((L.ROOT / L.DATA / f"{L.SAMPLE}.json").read_text()), "id": "duong-thu", "name": "Đường Thử"}))
        (d / "built.json").write_text(json.dumps({"duong-thu": {"sha": "0" * 12, "missing": {"lamp 1": ""}, "extra": {}}}))
        self.index = self.root / L.DATA / "index.json"
        I = json.loads(self.index.read_text())
        I["streets"] = {L.SAMPLE: I["streets"][L.SAMPLE]}
        self.index.write_text(json.dumps(I))
        (self.root / L.APPROVED).write_text("[]\n")
        (self.root / L.OPEN).parent.mkdir(parents=True)
        shutil.copy2(L.ROOT / L.OPEN, self.root / L.OPEN)

    def finish(self):
        """The sample street with nothing open any more."""
        (self.root / L.OPEN).write_text("")
        f = self.root / L.DATA / f"{L.SAMPLE}.json"
        f.write_text(json.dumps({**json.loads(f.read_text()), "complete": {"fronts": {"state": "counted"}}}))

    def rows(self, claimed=()):
        return {r["id"]: r for r in L.streets(claimed, self.root)}

    def test_file_claims_nothing(self):
        """What the file calls built or approved is so in the repository. (It may lag behind: a builder's pull request brings data alone, a maintainer runs `street level`.)"""
        doc = json.loads((L.ROOT / L.FILE).read_text())
        (self.root / L.APPROVED).write_text((L.ROOT / L.APPROVED).read_text())
        now = {r["id"]: r for r in L.streets(doc["claimed"], self.root)}
        for r in doc["streets"]:
            if r["l"] > 2:
                self.assertEqual((r["l"], r["sha"]), (now[r["id"]]["l"], now[r["id"]]["sha"]), "run: python -m pipeline street level")
        self.assertLess((L.ROOT / L.FILE).stat().st_size, 600_000)
        self.assertNotRegex(json.dumps(doc["streets"]), r"#\d|@|github", "no request numbers, no names")

    def test_levels(self):
        R = self.rows()
        self.assertEqual((R[L.SAMPLE]["l"], R[DUONG]["l"]), (2, 2), "both have open points")
        self.assertIn("chưa có bộ hình so sánh ban đêm", R[L.SAMPLE]["miss"])
        self.assertTrue(any("vật chưa khớp" in m for m in R[DUONG]["miss"]))
        notes = json.loads((L.ROOT / "pipeline/street/notes.json").read_text())["areas"]
        for a, N in notes.items():  # (begun)
            for n in N:
                self.assertIn(f"{a}/{n['street'].split()[0]}", R)
        self.assertTrue(all(r["l"] in (2, 3, 4) and r["miss"] for r in R.values() if r["l"] < 4))
        self.assertGreater(len(self.rows(["hcm-59-60"])), len(R))
        # listed for the game, but its drawing is older than its data
        I = json.loads(self.index.read_text())
        I["streets"][DUONG.replace("/", "--")] = [0, 0, 1]
        self.index.write_text(json.dumps(I))
        r = self.rows()[DUONG]
        self.assertEqual(r["l"], 2)
        self.assertIn("bản trong game cũ hơn số liệu đo", r["miss"])

    def test_no_data_is_never_built(self):
        shutil.rmtree(self.root / L.DATA / "hcm-1-1")
        (self.root / L.APPROVED).write_text(json.dumps([dict(street=DUONG, sha="0" * 12, date="2026-12-25")]))
        self.assertTrue(all(r["l"] == 2 for k, r in self.rows(["hcm-1-1"]).items() if k != L.SAMPLE))

    def test_open_points(self):
        self.finish()
        self.assertEqual(self.rows()[L.SAMPLE]["l"], 3)
        (self.root / L.OPEN).write_text("## Open points of the sample street\n\n| Point | State | Next step |\n|---|---|---|\n| A crooked lamp | x | y |\n\n## Cost\n\n| Other | z |\n")
        r = self.rows()[L.SAMPLE]
        self.assertEqual((r["l"], r["miss"]), (2, ["A crooked lamp"]))
        (self.root / L.OPEN).unlink()  # no list is not an empty list
        self.assertRaises(FileNotFoundError, self.rows)

    def test_approve(self):
        with self.assertRaises(ValueError):  # (open points: not even the owner's click lifts it unseen)
            L.approve(L.SAMPLE, self.rows()[L.SAMPLE]["sha"], True, self.root)
        self.finish()
        s = self.rows()[L.SAMPLE]["sha"]
        for bad in [(DUONG, self.rows()[DUONG]["sha"], True), (L.SAMPLE, "0" * 12, True), ("nowhere", s, True), (None, s, True), (L.SAMPLE, s, 1), ("../x", s, True)]:
            with self.assertRaises(ValueError, msg=bad):
                L.approve(*bad, self.root)
        self.assertEqual(json.loads((self.root / L.APPROVED).read_text()), [])
        r = L.approve(L.SAMPLE, s, True, self.root, today="2026-12-25")
        self.assertEqual((r["l"], r["day"]), (4, "2026-12-25"))
        f = self.root / L.DATA / f"{L.SAMPLE}.json"
        was = f.read_text()
        D = json.loads(was)
        f.write_text(json.dumps({**D, "length": D["length"] + 1}))  # other data: the approval does not hold for it
        self.assertEqual(self.rows()[L.SAMPLE]["l"], 3)
        f.write_text(was)
        self.assertEqual(L.approve(L.SAMPLE, s, False, self.root)["l"], 3)

    def test_api(self):
        self.finish()
        s = self.rows()[L.SAMPLE]["sha"]
        b = self.root / "_backups"
        got = D.approve_street({"id": L.SAMPLE, "sha": s, "yes": True}, self.root, self.root, b)
        self.assertEqual(got["row"]["l"], 4)
        self.assertEqual({r["id"]: r["l"] for r in json.loads((self.root / L.FILE).read_text())["streets"]}[L.SAMPLE], 4)
        with self.assertRaises(D.Bad):
            D.approve_street({"id": DUONG, "sha": s, "yes": True}, self.root, self.root, b)
        D.restore_backup(got["backup_id"], self.root, self.root, b)
        self.assertEqual(self.rows()[L.SAMPLE]["l"], 3)


if __name__ == "__main__":
    unittest.main()
