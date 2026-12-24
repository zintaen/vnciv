"""The artifact store (tools/store.py): manifest, hashing, dedupe, compression, split parts, gc vintages and the S3
signature, against a temp folder and an in-memory bucket (no network)."""
import datetime as dt
import hashlib
import http.client
import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("store", ROOT / "tools/store.py")
store = importlib.util.module_from_spec(spec)
spec.loader.exec_module(store)
store.print = lambda *a, **k: None  # quiet progress lines


class Mem:
    """A bucket in a dict, with the transports' interface."""
    def __init__(self):
        self.o = {}

    def put_many(self, pairs):
        for k, p in pairs:
            self.o[k] = Path(p).read_bytes()

    def get(self, key):
        return self.o.get(key)

    def delete(self, keys):
        for k in keys:
            del self.o[k]


def put(root, rel, data, mtime=1_700_000_000):
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)
    os.utime(p, (mtime, mtime))
    return p


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        r = self.root
        put(r, "data/raw/natural_earth/a.geojson", b'{"x": 1}' * 500)
        put(r, "data/raw/natural_earth/manifest.json", json.dumps({"a.geojson": {"retrieved": "2026-11-27"}}).encode())
        put(r, "data/raw/big/h3_osm/v.osm.pbf", os.urandom(3000))
        put(r, "data/raw/other/copy.geojson", b'{"x": 1}' * 500)  # same bytes as a.geojson
        put(r, "data/raw/wb_fx.json", b"[]")
        put(r, "data/interim/nso_dc/NGTK.txt", b"text " * 100)
        put(r, "data/interim/country/huge.npy", b"skip me")
        put(r, "tools/blender/vnkit.blend", os.urandom(500))
        put(r, "tools/blender/vnkit.py", b"code stays in git")
        put(r, "data/raw/natural_earth/b.json.part", b"half a download")

    def tearDown(self):
        self.tmp.cleanup()

    def scan(self):
        return store.scan(self.root, reg={"natural_earth": {"license": "Public domain"}}, quiet=True)

    def test_manifest(self):
        man = self.scan()
        src = man["sources"]
        self.assertEqual(sorted(src), ["blender", "h3_osm", "interim", "natural_earth", "other", "raw"])
        ne = src["natural_earth"]
        self.assertEqual(ne["licence"], "Public domain")
        sha, size, mtime, retrieved = ne["files"]["data/raw/natural_earth/a.geojson"]
        self.assertEqual(sha, hashlib.sha256(b'{"x": 1}' * 500).hexdigest())
        self.assertEqual((size, mtime, retrieved), (4000, 1_700_000_000, "2026-11-27"))
        paths = set(store.entries(man))
        self.assertNotIn("data/interim/country/huge.npy", paths)  # derived cache
        self.assertNotIn("tools/blender/vnkit.py", paths)  # only .blend from tools/blender
        self.assertNotIn("data/raw/natural_earth/b.json.part", paths)
        self.assertEqual(json.loads((self.root / store.MANIFEST).read_text()), man)  # the line-per-file dump is JSON

    def test_rescan_reuses_hash_unless_changed(self):
        self.scan()
        man = json.loads((self.root / store.MANIFEST).read_text())
        man["sources"]["other"]["files"]["data/raw/other/copy.geojson"][0] = "stale"
        (self.root / store.MANIFEST).write_text(json.dumps(man))
        self.assertEqual(store.entries(self.scan())["data/raw/other/copy.geojson"][0], "stale")  # size+mtime same
        put(self.root, "data/raw/other/copy.geojson", b"new", mtime=1_800_000_000)
        self.assertEqual(store.entries(self.scan())["data/raw/other/copy.geojson"][0],
                         hashlib.sha256(b"new").hexdigest())

    def test_encode(self):
        text = b"abc " * 1000
        body, enc = store.encode(Path("x.json"), text)
        self.assertEqual(enc, "gz")
        self.assertEqual(store.decode(body, enc), text)
        self.assertEqual(store.encode(Path("y.json"), text)[0], body)  # deterministic (no timestamp)
        self.assertEqual(store.encode(Path("x.csv.gz"), text), (text, ""))  # compressed formats are left alone
        noise = os.urandom(5000)
        self.assertEqual(store.encode(Path("x.bin"), noise), (noise, ""))  # gzip did not help

    def test_push_dedupe_pull_roundtrip(self):
        be = Mem()
        man = self.scan()
        sent, _ = store.push(be, self.root, man)
        self.assertEqual(sent, len(store.entries(man)) - 1)  # a.geojson and copy.geojson share one object
        idx = json.loads(be.o["index.json"])
        self.assertEqual(len(idx["snapshots"]), 1)
        self.assertEqual(store.push(be, self.root, man)[0], 0)  # nothing new: nothing sent
        out = self.root / "restore"
        self.assertEqual(store.pull(be, self.root, ["natural_earth"], out), 2)
        self.assertEqual((out / "data/raw/natural_earth/a.geojson").read_bytes(), b'{"x": 1}' * 500)
        self.assertEqual(int((out / "data/raw/natural_earth/a.geojson").stat().st_mtime), 1_700_000_000)
        self.assertFalse((out / "data/raw/other").exists())  # one source alone
        self.assertEqual(store.pull(be, self.root, ["data/raw/big/"], out), 1)
        self.assertEqual(store.verify(self.root), [])
        (self.root / "data/raw/wb_fx.json").write_bytes(b"[1]")
        self.assertEqual(store.verify(self.root, ["raw"]), ["changed  data/raw/wb_fx.json"])

    def test_split_parts(self):
        be = Mem()
        old = store.PART
        store.PART = 1000
        try:
            man = self.scan()
            store.push(be, self.root, man)
            sha = store.entries(man)["data/raw/big/h3_osm/v.osm.pbf"][0]
            self.assertEqual(json.loads(be.o["index.json"])["objects"][sha][3], 3)
            self.assertIn(store.obj_key(sha) + ".p2", be.o)
            out = self.root / "restore"
            store.pull(be, self.root, ["h3_osm"], out)
            self.assertEqual(store.sha256_file(out / "data/raw/big/h3_osm/v.osm.pbf"), sha)
        finally:
            store.PART = old

    def test_gc_keeps_newest_vintages(self):
        def snap(ver):
            return {"sources": {"s": {"files": {"data/raw/s/f": [f"v{ver}", 1, 0, None]}},
                                "t": {"files": {"data/raw/t/g": ["t1", 1, 0, None]}}}}
        snaps = [snap(1), snap(2), snap(2), snap(3), snap(1)]  # v1 came back: it is the newest again
        self.assertEqual(store.keep_set(snaps, 0), {"v1", "t1"})
        self.assertEqual(store.keep_set(snaps, 1), {"v1", "v3", "t1"})
        self.assertEqual(store.keep_set(snaps, 5), {"v1", "v2", "v3", "t1"})

    def test_gc_deletes_remote(self):
        be = Mem()
        store.push(be, self.root, self.scan())
        put(self.root, "data/raw/wb_fx.json", b"[2]", mtime=1_800_000_000)
        store.push(be, self.root, self.scan())
        put(self.root, "data/raw/wb_fx.json", b"[3]", mtime=1_900_000_000)
        store.push(be, self.root, self.scan())
        old = hashlib.sha256(b"[]").hexdigest()
        self.assertEqual(store.gc(be, 1, root=self.root), [old])
        self.assertNotIn(store.obj_key(old), be.o)
        self.assertIn(store.obj_key(hashlib.sha256(b"[2]").hexdigest()), be.o)

    def test_sigv4_matches_aws_example(self):
        # the GET example of the AWS S3 "Signature Version 4: header-based auth" documentation
        h = store.sigv4("GET", "examplebucket.s3.amazonaws.com", "/test.txt",
                        hashlib.sha256(b"").hexdigest(), "AKIAIOSFODNN7EXAMPLE",
                        "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "us-east-1",
                        dt.datetime(2013, 5, 24, tzinfo=dt.timezone.utc), {"Range": "bytes=0-9"})
        self.assertTrue(h["authorization"].endswith(
            "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"))


class WebBinariesTest(unittest.TestCase):
    """Large lazy web binaries: data/web-assets.json lists them by content hash; pull --web restores them from the CDN."""

    def test_scan_and_pull(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "data").mkdir()
            big, small = root / "web/assets/game/big.glb.gz", root / "web/assets/game/small.webp"
            big.parent.mkdir(parents=True)
            body = os.urandom(store.WEB_MIN + 1)
            big.write_bytes(body)
            small.write_bytes(b"x" * 10)
            man = store.web_scan(root, files=["web/assets/game/big.glb.gz", "web/assets/game/small.webp"])["files"]
            sha = hashlib.sha256(body).hexdigest()
            self.assertEqual(man, {"web/assets/game/big.glb.gz": {"sha256": sha, "bytes": len(body), "name": sha[:20] + ".glb.gz"}})
            cmd = store.web_push_cmds(root)[0][2]
            self.assertIn(f"vnciv-tiles/assets/{sha[:20]}.glb.gz", cmd)
            self.assertIn("public, max-age=31536000, immutable", cmd)
            cdn = {store.WEB_CDN + sha[:20] + ".glb.gz": body}
            self.assertEqual(store.web_pull(root, get=lambda u: self.fail("no fetch when in place")), 0)
            big.unlink()
            self.assertIn("web/assets/game/big.glb.gz", store.web_scan(root, files=[])["files"], "a file gone to the CDN stays listed")
            self.assertEqual(store.web_pull(root, get=cdn.get), 1)
            self.assertEqual(big.read_bytes(), body)
            big.unlink()
            with self.assertRaises(SystemExit):
                store.web_pull(root, get=lambda u: b"tampered")

    def test_web_cache_and_key(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d) / "tree"
            cache = Path(d) / "cache"
            (root / "data").mkdir(parents=True)
            big = root / "web/assets/game/big.glb.gz"
            big.parent.mkdir(parents=True)
            body = os.urandom(store.WEB_MIN + 7)
            big.write_bytes(body)
            store.web_scan(root, files=["web/assets/game/big.glb.gz"])
            k1 = store.web_key(root)
            self.assertEqual(len(k1), 16)
            self.assertEqual(store.web_key(root), k1)
            prev = os.environ.get("VNCIV_STORE_CACHE")
            os.environ["VNCIV_STORE_CACHE"] = str(cache)
            try:
                self.assertEqual(store.web_pull(root, get=lambda u: self.fail("should populate cache from disk")), 0)
                big.unlink()
                # Cache hit populates without network
                self.assertEqual(store.web_pull(root, get=lambda u: self.fail("should hit VNCIV_STORE_CACHE")), 1)
                self.assertEqual(big.read_bytes(), body)
            finally:
                if prev is None:
                    os.environ.pop("VNCIV_STORE_CACHE", None)
                else:
                    os.environ["VNCIV_STORE_CACHE"] = prev

    def test_scan_disk_gitignore_and_prune(self):
        """Auto web_scan discovers .gitignore'd >= WEB_MIN files on disk, keeps R2-stripped .gitignore entries, and prunes obsolete deleted ones."""
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "data").mkdir()
            (root / "web/assets/game/tex").mkdir(parents=True)
            ignored_new = root / "web/assets/game/tex/trim_new.ktx2"
            ignored_small = root / "web/assets/game/chars/people-small.glb.gz"
            ignored_small.parent.mkdir(parents=True, exist_ok=True)
            small_new = root / "web/assets/game/tex/tiny.webp"
            body_new = os.urandom(store.WEB_MIN + 42)
            body_small = b"small-char-pack"
            ignored_new.write_bytes(body_new)
            ignored_small.write_bytes(body_small)
            small_new.write_bytes(b"small")

            # Seed .gitignore with ignored_new, small ignored char pack, and a missing R2-hosted file (cdn_only)
            (root / ".gitignore").write_text(
                "/web/assets/game/tex/trim_new.ktx2\n"
                "/web/assets/game/chars/people-small.glb.gz\n"
                "/web/assets/game/cdn_only.glb.gz\n"
            )
            (root / "data/web-assets.json").write_text(json.dumps({
                "cdn": store.WEB_CDN,
                "files": {
                    "web/assets/game/cdn_only.glb.gz": {"sha256": "a" * 64, "bytes": store.WEB_MIN + 10, "name": "a" * 20 + ".glb.gz"},
                    "web/assets/game/obsolete_deleted.webp": {"sha256": "b" * 64, "bytes": store.WEB_MIN + 10, "name": "b" * 20 + ".webp"},
                },
            }))

            man = store.web_scan(root)["files"]
            self.assertIn("web/assets/game/tex/trim_new.ktx2", man)
            self.assertEqual(man["web/assets/game/tex/trim_new.ktx2"]["bytes"], len(body_new))
            self.assertIn("web/assets/game/chars/people-small.glb.gz", man)
            self.assertEqual(man["web/assets/game/chars/people-small.glb.gz"]["bytes"], len(body_small))
            self.assertNotIn("web/assets/game/tex/tiny.webp", man)
            self.assertIn("web/assets/game/cdn_only.glb.gz", man, "R2-hosted .gitignore entry missing locally stays listed")
            self.assertNotIn("web/assets/game/obsolete_deleted.webp", man, "deleted entry absent from disk and .gitignore is pruned")

    def test_scan_glob_gitignore_and_parallel_verify(self):
        """Glob patterns in .gitignore match <WEB_MIN on-disk files, preserve absent CDN entries, prune old packs, and web_verify checks concurrently."""
        import hashlib
        import threading

        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "data").mkdir()
            vdir = root / "web/assets/game/vehicles"
            vdir.mkdir(parents=True)
            small_bike = vdir / "veh-xedap_thongnhat.glb.gz"
            small_bike.write_bytes(b"small-standalone-bike")
            small_moto = vdir / "veh-wave_alpha.glb.gz"
            small_moto.write_bytes(b"small-standalone-moto")
            non_matching = vdir / "other.glb.gz"
            non_matching.write_bytes(b"too-small-and-unlisted")

            (root / ".gitignore").write_text("/web/assets/game/vehicles/veh-*.glb.gz\n")
            (root / "data/web-assets.json").write_text(json.dumps({
                "cdn": store.WEB_CDN,
                "files": {
                    "web/assets/game/vehicles/veh-car_mazda_3.glb.gz": {
                        "sha256": "c" * 64,
                        "bytes": 12345,
                        "name": "c" * 20 + ".glb.gz",
                    },
                    "web/assets/game/vehicles/veh_01_bicycles.glb.gz": {
                        "sha256": "d" * 64,
                        "bytes": store.WEB_MIN + 50,
                        "name": "d" * 20 + ".glb.gz",
                    },
                },
            }))

            self.assertIn("web/assets/game/vehicles/veh-*.glb.gz", store.ignored_web_assets(root))
            man = store.web_scan(root)["files"]
            self.assertIn("web/assets/game/vehicles/veh-xedap_thongnhat.glb.gz", man)
            self.assertIn("web/assets/game/vehicles/veh-wave_alpha.glb.gz", man)
            self.assertNotIn("web/assets/game/vehicles/other.glb.gz", man)
            self.assertIn("web/assets/game/vehicles/veh-car_mazda_3.glb.gz", man, "glob-ignored CDN file missing locally stays listed")
            self.assertNotIn("web/assets/game/vehicles/veh_01_bicycles.glb.gz", man, "obsolete monolithic pack not in .gitignore is pruned")

            # Parallel web_verify preserves order & keeps fetch mockable across multiple entries
            payload_ok = b"ok-bytes"
            sha_ok = hashlib.sha256(payload_ok).hexdigest()
            (root / "data/web-assets.json").write_text(json.dumps({
                "cdn": "https://cdn.example/",
                "files": {
                    f"web/assets/game/vehicles/veh-v{i}.glb.gz": {
                        "sha256": sha_ok if i % 2 == 0 else "0" * 64,
                        "bytes": len(payload_ok),
                        "name": f"blob_{i}.glb.gz",
                    }
                    for i in range(6)
                },
            }))
            seen_threads = set()
            lock = threading.Lock()
            old_fetch = store.fetch

            def fake_fetch(url):
                with lock:
                    seen_threads.add(threading.get_ident())
                if url.endswith("blob_3.glb.gz"):
                    return None
                return payload_ok

            store.fetch = fake_fetch
            try:
                bad = store.web_verify(root)
            finally:
                store.fetch = old_fetch
            self.assertEqual(len(bad), 3)
            self.assertIn("missing on https://cdn.example/blob_3.glb.gz", bad[1])
            self.assertIn("wrong bytes at https://cdn.example/blob_1.glb.gz", bad[0])
            self.assertIn("wrong bytes at https://cdn.example/blob_5.glb.gz", bad[2])

    def test_dev_archives(self):
        """pull --dev's list: every archive the tile manifests name (nested at any depth), once per dev_url."""
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "web/data/game").mkdir(parents=True)
            a = {"file": "a.pmtiles", "url": "https://x/a.pmtiles", "dev_url": "dev/h3/a.pmtiles", "sha256": "1" * 64, "bytes": 1}
            b = dict(a, dev_url="dev/country/b.pmtiles", sha256="2" * 64)
            (root / "web/data/h3.json").write_text(json.dumps({"archive": a}))
            (root / "web/data/game/country.json").write_text(json.dumps({"archive": b, "fine": {"archive": a}, "x": [1]}))
            self.assertEqual([x["dev_url"] for x in store.dev_archives(root)], ["dev/country/b.pmtiles", "dev/h3/a.pmtiles"])
        self.assertTrue(all(x["url"].startswith("https://") for x in store.dev_archives()))

    def test_manifest_current(self):
        """Every listed file present in this checkout has the listed hash; every tracked binary of WEB_MIN or more is listed."""
        man = store.load_web()["files"]
        for rel, e in man.items():
            p = ROOT / rel
            if p.exists():
                with self.subTest(file=rel):
                    self.assertEqual(store.sha256_file(p), e["sha256"], "run tools/store.py web-scan")
        import subprocess
        tracked = subprocess.run(["git", "ls-files", "web/assets"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        big = [f for f in tracked if store.web_kind(f) and (ROOT / f).stat().st_size >= store.WEB_MIN]
        self.assertEqual(big, [], "a lazy web binary of 200 kB or more lives on the CDN, not in git: add its path to "
                                  ".gitignore (CDN binaries block), git rm --cached it, run tools/store.py web-scan, "
                                  "and the owner runs web-push + web-verify before the merge")


class RetryTest(unittest.TestCase):
    def test_network_errors_retry_http_errors_do_not(self):
        import urllib.error
        sleep, store.time.sleep = store.time.sleep, lambda s: None
        try:
            n = [0]

            def flaky():
                n[0] += 1
                if n[0] == 1:
                    raise TimeoutError("read timed out")
                if n[0] == 2:
                    raise http.client.IncompleteRead(b"half")  # a body cut short is not an OSError
                return "ok"
            self.assertEqual(store.retried(flaky), "ok")
            self.assertEqual(n[0], 3)

            def gone():
                n[0] += 1
                raise urllib.error.HTTPError("u", 404, "nf", None, None)
            n[0] = 0
            with self.assertRaises(urllib.error.HTTPError):
                store.retried(gone)
            self.assertEqual(n[0], 1)

            def down():
                raise urllib.error.URLError("handshake timed out")
            with self.assertRaises(urllib.error.URLError):
                store.retried(down)
        finally:
            store.time.sleep = sleep


class FakeTilesS3:
    """In-memory vnciv-tiles S3 backend recording uploads and deletions."""
    def __init__(self, items=()):
        self.o = {}
        self.meta = {}
        self.puts = []
        self.deleted = []
        for k, body, lm in items:
            self.o[k] = body
            self.meta[k] = {"key": k, "size": len(body), "last_modified": lm, "content_type": None, "cache_control": None}

    def list_objects(self, prefix: str = "") -> list[dict]:
        return [dict(m) for k, m in sorted(self.meta.items()) if k.startswith(prefix)]

    def put_object(self, key: str, body: bytes, content_type: str | None = None, cache_control: str | None = None):
        self.o[key] = body
        self.meta[key] = {"key": key, "size": len(body), "last_modified": "2026-12-15T00:00:00Z",
                          "content_type": content_type, "cache_control": cache_control}
        self.puts.append((key, content_type, cache_control))

    def delete(self, keys):
        for k in keys:
            self.o.pop(k, None)
            self.meta.pop(k, None)
            self.deleted.append(k)


class TilesCdnLifecycleTest(unittest.TestCase):
    """Incremental web-push, manifest live-key resolution, cdn-gc safety, and cdn-delete protection."""

    def test_sigv4_with_query(self):
        when = dt.datetime(2026, 12, 15, tzinfo=dt.timezone.utc)
        empty = store.sigv4("GET", "acc.r2.cloudflarestorage.com", "/vnciv-tiles",
                            hashlib.sha256(b"").hexdigest(), "KID", "SECRET", "auto", when)
        with_q = store.sigv4("GET", "acc.r2.cloudflarestorage.com", "/vnciv-tiles",
                             hashlib.sha256(b"").hexdigest(), "KID", "SECRET", "auto", when,
                             query="list-type=2&prefix=assets%2F")
        self.assertNotEqual(empty["authorization"], with_q["authorization"])
        # Default empty query keeps AWS S3 test vector unchanged
        aws = store.sigv4("GET", "examplebucket.s3.amazonaws.com", "/test.txt",
                          hashlib.sha256(b"").hexdigest(), "AKIAIOSFODNN7EXAMPLE",
                          "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "us-east-1",
                          dt.datetime(2013, 5, 24, tzinfo=dt.timezone.utc), {"Range": "bytes=0-9"})
        self.assertTrue(aws["authorization"].endswith(
            "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"))

    def test_web_push_incremental_and_force(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "data").mkdir()
            (root / "web/assets/game").mkdir(parents=True)
            b1 = os.urandom(store.WEB_MIN + 11)
            b2 = os.urandom(store.WEB_MIN + 22)
            (root / "web/assets/game/one.glb.gz").write_bytes(b1)
            (root / "web/assets/game/two.webp").write_bytes(b2)
            man = store.web_scan(root, files=["web/assets/game/one.glb.gz", "web/assets/game/two.webp"])["files"]
            k1 = "assets/" + man["web/assets/game/one.glb.gz"]["name"]
            k2 = "assets/" + man["web/assets/game/two.webp"]["name"]

            s3 = FakeTilesS3([(k1, b1, "2026-12-10T00:00:00Z"), (k2, b"wrong", "2026-12-10T00:00:00Z")])
            up, skip = store.web_push(root, dry=True, s3=s3)
            self.assertEqual((up, skip), (1, 1))
            self.assertEqual(s3.puts, [])

            up, skip = store.web_push(root, dry=False, s3=s3)
            self.assertEqual((up, skip), (1, 1))
            self.assertEqual(s3.puts, [(k2, "image/webp", store.IMMUTABLE)])
            self.assertEqual(s3.o[k2], b2)

            s3.puts.clear()
            up, skip = store.web_push(root, dry=False, force=True, s3=s3)
            self.assertEqual((up, skip), (2, 0))
            self.assertEqual({p[0] for p in s3.puts}, {k1, k2})

            # Fallback head_fn path also skips matching Content-Length in dry mode
            heads = {store.WEB_CDN + man["web/assets/game/one.glb.gz"]["name"]: len(b1),
                     store.WEB_CDN + man["web/assets/game/two.webp"]["name"]: len(b2)}
            self.assertEqual(store.web_push(root, dry=True, head_fn=heads.get), (0, 2))

    def _seed_manifests(self, root: Path):
        (root / "data").mkdir(parents=True)
        (root / "web/data/game").mkdir(parents=True)
        (root / "data/web-assets.json").write_text(json.dumps({
            "cdn": store.WEB_CDN,
            "files": {"web/assets/game/live.glb.gz": {"sha256": "1" * 64, "bytes": 100, "name": "live_asset.glb.gz"}},
        }))
        (root / "web/data/h3.json").write_text(json.dumps({
            "archive": {"file": "vnciv_h3_live.pmtiles", "url": store.TILES_ORIGIN + "vnciv_h3_live.pmtiles",
                        "dev_url": "dev/h3/vnciv_h3_live.pmtiles", "sha256": "2" * 64, "bytes": 200},
        }))
        (root / "web/data/game/streets.json").write_text(json.dumps({
            "archive": {"file": "vnciv_streets_live.pmtiles", "url": store.TILES_ORIGIN + "vnciv_streets_live.pmtiles",
                        "dev_url": "dev/streets/vnciv_streets_live.pmtiles", "sha256": "3" * 64, "bytes": 300},
            "pending": {"archive": {"file": "vnciv_streets_pending.pmtiles",
                                    "url": store.TILES_ORIGIN + "vnciv_streets_pending.pmtiles",
                                    "dev_url": "dev/streets/vnciv_streets_pending.pmtiles", "sha256": "4" * 64, "bytes": 400}},
        }))
        (root / "data/accuracy-extract.json").write_text(json.dumps({
            "url": store.TILES_ORIGIN + "osm/accuracy-live.sqlite.gz", "sha256": "5" * 64,
        }))

    def test_cdn_live_keys_and_gc(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            self._seed_manifests(root)
            now = dt.datetime.now(dt.timezone.utc)
            old_ts = (now - dt.timedelta(days=10)).strftime("%Y-%m-%dT%H:%M:%SZ")
            new_ts = (now - dt.timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
            items = [
                ("assets/live_asset.glb.gz", b"x" * 10, old_ts),
                ("vnciv_h3_live.pmtiles", b"x" * 20, old_ts),
                ("vnciv_streets_live.pmtiles", b"x" * 30, old_ts),
                ("vnciv_streets_pending.pmtiles", b"x" * 40, old_ts),
                ("osm/accuracy-live.sqlite.gz", b"x" * 50, old_ts),
                ("assets/dead_old.glb.gz", b"x" * 60, old_ts),
                ("assets/dead_recent.webp", b"x" * 70, new_ts),
                ("vnciv_streets_old.pmtiles", b"x" * 80, old_ts),
                ("osm/accuracy-old.sqlite.gz", b"x" * 90, old_ts),
                ("misc/keep.txt", b"x" * 15, old_ts),
            ]
            s3 = FakeTilesS3(items)

            # Dry-run never deletes
            dead_dry = store.cdn_gc(s3, root=root, apply=False, keep_refs=[])
            self.assertEqual(set(dead_dry), {"assets/dead_old.glb.gz", "assets/dead_recent.webp",
                                             "vnciv_streets_old.pmtiles", "osm/accuracy-old.sqlite.gz"})
            self.assertEqual(s3.deleted, [])

            # Scope="pmtiles" deletes only unused pmtiles, keeps live & pending
            del_pm = store.cdn_gc(s3, root=root, apply=True, scope="pmtiles", keep_refs=[])
            self.assertEqual(del_pm, ["vnciv_streets_old.pmtiles"])
            self.assertNotIn("vnciv_streets_old.pmtiles", s3.o)
            self.assertIn("vnciv_streets_pending.pmtiles", s3.o)

            # min_age_days=7 spares recent dead asset and deletes old ones; unknown never deleted
            del_old = store.cdn_gc(s3, root=root, apply=True, scope="all", min_age_days=7.0, keep_refs=[])
            self.assertEqual(set(del_old), {"assets/dead_old.glb.gz", "osm/accuracy-old.sqlite.gz"})
            self.assertIn("assets/dead_recent.webp", s3.o)
            self.assertIn("misc/keep.txt", s3.o)
            self.assertIn("assets/live_asset.glb.gz", s3.o)

            # Audit protects kept_keys (simulating origin/main assets)
            live = store.cdn_live_keys(root)
            audit = store.cdn_audit(s3.list_objects(), live, kept_keys={"assets/dead_recent.webp"})
            self.assertEqual([o["key"] for o in audit["kept"]], ["assets/dead_recent.webp"])
            self.assertEqual(audit["unused"], [])

    def test_cdn_delete_guards_live(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            self._seed_manifests(root)
            s3 = FakeTilesS3([
                ("assets/live_asset.glb.gz", b"live", "2026-12-10T00:00:00Z"),
                ("assets/obsolete.webp", b"dead", "2026-12-01T00:00:00Z"),
            ])
            with self.assertRaises(SystemExit):
                store.cdn_delete(s3, ["assets/live_asset.glb.gz"], root=root, apply=True, keep_refs=[])
            self.assertIn("assets/live_asset.glb.gz", s3.o)

            self.assertEqual(store.cdn_delete(s3, ["assets/obsolete.webp"], root=root, apply=False, keep_refs=[]),
                             ["assets/obsolete.webp"])
            self.assertIn("assets/obsolete.webp", s3.o)

            self.assertEqual(store.cdn_delete(s3, ["assets/obsolete.webp"], root=root, apply=True, keep_refs=[]),
                             ["assets/obsolete.webp"])
            self.assertNotIn("assets/obsolete.webp", s3.o)


if __name__ == "__main__":
    unittest.main()
