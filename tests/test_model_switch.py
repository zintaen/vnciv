"""One model over to the new one and back, in a small repository of its own; the asset server is a dictionary."""
import hashlib
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from pipeline import model_switch as ms

V, P, L, W = ms.GAME + "vehicles/", ms.GAME + "parked/", ms.GAME + "vehicles/manifest.json", ms.store.WEB_MANIFEST


class Switch(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root, self.server = Path(t.name), {}
        self.git("init", "-q")
        (self.root / ".git/info/exclude").write_text("paint/\n")  # (ignored, yet in git: it must not be missing in the commit)
        self.put(dict(car_a=1, car_a_sport=1), {V + "veh-car_a.glb.gz": b"a1", V + "veh-car_a_sport.glb.gz": b"s1", P + "car_a-close.glb.gz": b"c1"}, {P + "car_a.glb.gz": b"p1"})
        self.old = self.commit()
        self.put(dict(car_a=2, car_a_sport=2), {V + "veh-car_a.glb.gz": b"a2", V + "veh-car_a_sport.glb.gz": b"s2", V + "tex/car_a_albedo.ktx2": b"t2"}, {P + "car_a.glb.gz": b"p2", V + "paint/car_a.webp": b"w2"})
        self.new = self.commit()
        self.git("checkout", "-q", self.old)

    def git(self, *a):
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", "-c", "commit.gpgsign=false", *a], cwd=self.root, check=True, capture_output=True, text=True).stdout.strip()

    def put(self, rows, big, small):
        files = {}
        for f, b in {**big, **small}.items():
            (self.root / f).parent.mkdir(parents=True, exist_ok=True)
            (self.root / f).write_bytes(b)
        for f, b in sorted(big.items()):
            h = hashlib.sha256(b).hexdigest()
            files[f] = dict(sha256=h, bytes=len(b), name=h[:20])
            self.server["cdn/" + h[:20]] = b
        self.small = small
        (self.root / L).write_text(json.dumps(dict(vehicles={k: dict(v=v) for k, v in rows.items()}), indent=1))
        (self.root / W).parent.mkdir(exist_ok=True)
        (self.root / W).write_text(json.dumps(dict(cdn="cdn/", files=files), indent=1) + "\n")

    def commit(self):
        self.git("add", "-f", L, W, *self.small)
        self.git("commit", "-qm", "x")
        return self.git("rev-parse", "HEAD")

    def go(self, key, commit, **k):
        return ms.switch(key, commit, root=self.root, get=self.server.get, **k)

    def rows(self):
        return {k: v["v"] for k, v in json.loads((self.root / L).read_text())["vehicles"].items()}

    def test_over_and_back(self):
        before = {f: (self.root / f).read_text() for f in (L, W)}
        self.go("veh=car_a", self.new)
        self.assertEqual(self.rows(), dict(car_a=2, car_a_sport=1))  # (its neighbour of a longer name stays)
        self.assertEqual([(self.root / f).read_bytes() for f in (V + "veh-car_a.glb.gz", P + "car_a.glb.gz", V + "paint/car_a.webp", V + "tex/car_a_albedo.ktx2")], [b"a2", b"p2", b"w2", b"t2"])
        self.assertFalse((self.root / P / "car_a-close.glb.gz").exists())
        files = json.loads((self.root / W).read_text())["files"]
        self.assertEqual(sorted(files), sorted([V + "veh-car_a.glb.gz", V + "veh-car_a_sport.glb.gz", V + "tex/car_a_albedo.ktx2"]))
        self.assertEqual(files[V + "veh-car_a_sport.glb.gz"]["sha256"], hashlib.sha256(b"s1").hexdigest())
        self.assertIn(V + "paint/car_a.webp", self.git("diff", "--cached", "--name-only"))
        self.go("veh=car_a", self.old)
        self.assertEqual({f: (self.root / f).read_text() for f in (L, W)}, before)
        self.assertEqual((self.root / P / "car_a-close.glb.gz").read_bytes(), b"c1")
        self.assertFalse((self.root / V / "paint/car_a.webp").exists())

    def test_nothing_is_written_when_a_file_is_missing_or_another(self):
        n = hashlib.sha256(b"a2").hexdigest()[:20]
        for b in (None, b"other"):
            with self.subTest(b):
                self.server["cdn/" + n] = b
                (self.root / V / "veh-car_a.glb.gz").write_bytes(b"a1")
                with self.assertRaises(SystemExit):
                    self.go("veh=car_a", self.new)
                self.assertEqual(self.rows()["car_a"], 1)
                self.assertEqual((self.root / P / "car_a.glb.gz").read_bytes(), b"p1")

    def test_a_list_from_outside_names_neither_the_paths_nor_the_server(self):
        self.git("checkout", "-q", self.new)
        man, b = json.loads((self.root / W).read_text()), b"evil"
        man["cdn"] = "elsewhere/"
        bad = [V + "../../../../car_a.py", V + "tex/../../car_a.txt", V + "..\\..\\car_a.txt"]
        for f in bad:
            man["files"][f] = dict(sha256=hashlib.sha256(b).hexdigest(), bytes=len(b), name="evil")
        (self.root / W).write_text(json.dumps(man))
        self.git("commit", "-qam", "x")
        sha = self.git("rev-parse", "HEAD")
        self.git("checkout", "-q", self.old)
        self.server["cdn/evil"] = b
        (self.root / V / "veh-car_a.glb.gz").write_bytes(b"a1")  # (so that the new one is asked for)
        asked = []
        ms.switch("veh=car_a", sha, root=self.root, get=lambda u: asked.append(u) or self.server.get(u))
        self.assertEqual(self.rows()["car_a"], 2)
        self.assertTrue(asked and all(u.startswith("cdn/") and u != "cdn/evil" for u in asked), asked)
        self.assertFalse([f for f in bad if (self.root / f).exists()])
        web = json.loads((self.root / W).read_text())
        self.assertEqual((web["cdn"], set(bad) & set(web["files"])), ("cdn/", set()))

    def test_what_it_does_not_do(self):
        for key, commit in (("antenna_dish", self.new), ("veh=nobody", self.new), ("veh=car_a", "no-such"), ("veh=car_a", "--all")):
            with self.subTest(key), self.assertRaises(SystemExit):
                self.go(key, commit)


if __name__ == "__main__":
    unittest.main()
