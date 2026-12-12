"""The asset manager's write API (pipeline/devapi.py): path and Origin validation, traversal attempts, file checks,
entity edits against the catalog's shape, atomic writes. Every write goes to a temporary root, never the repo."""
import gzip
import json
import os
import shutil
import struct
import tempfile
import unittest
from pathlib import Path

from pipeline import devapi as D
from tests.test_glb_merge import _CUBE_TRIS, _CUBE_VERTS, _make_glb


def glb(names):
    j = json.dumps({"asset": {"version": "2.0"}, "nodes": [{"name": n} for n in names]}).encode()
    j += b" " * (-len(j) % 4)
    return b"glTF" + struct.pack("<II", 2, 20 + len(j)) + struct.pack("<II", len(j), 0x4E4F534A) + j


class DevApi(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        g = self.root / D.GAME
        shutil.copytree(D.ROOT / D.PACKS, self.root / D.PACKS)
        (g / "chars").mkdir()
        shutil.copy2(D.ROOT / D.CHARS, self.root / D.CHARS)
        (g / "animals.glb.gz").write_bytes(gzip.compress(glb(["buffalo"])))
        (g / "tex" / "ground").mkdir(parents=True)
        (g / "tex" / "a.webp").write_bytes(b"RIFF\0\0\0\0WEBPVP8 ")
        (g / "tex" / "ground" / "soil.webp").write_bytes(b"RIFF\0\0\0\0WEBPVP8 ")

    def test_origin(self):
        self.assertTrue(D.origin_ok("http://127.0.0.1:8765", "127.0.0.1:8765", 8765))
        self.assertTrue(D.origin_ok("http://localhost:8765", "localhost:8765", 8765))
        for origin, host in [(None, "127.0.0.1:8765"), ("null", "127.0.0.1:8765"), ("http://evil.com", "127.0.0.1:8765"),
                             ("http://127.0.0.1:9999", "127.0.0.1:8765"), ("https://127.0.0.1:8765", "127.0.0.1:8765"),
                             ("http://127.0.0.1:8765", "evil.com:8765"), ("http://127.0.0.1:8765.evil.com", "127.0.0.1:8765")]:
            self.assertFalse(D.origin_ok(origin, host, 8765), (origin, host))

    def test_paths(self):
        self.assertEqual(D.safe_path("web/assets/game/animals.glb.gz", self.root), (self.root / D.GAME / "animals.glb.gz").resolve())
        self.assertTrue(D.safe_path("web/assets/game/tex/a.webp", self.root))
        self.assertTrue(D.safe_path("web/assets/game/tex/ground/soil.webp", self.root))
        bad = ["", "/etc/passwd", "C:/x", "web/assets/game/../game/animals.glb.gz", "web/assets/game/./animals.glb.gz",
               "../web/assets/game/animals.glb.gz", "web/assets/game//animals.glb.gz", "web\\assets\\game\\animals.glb.gz",
               "web/assets/game/animals.glb.gz\0", "web/assets/game/packs/animals.json", "web/assets/game/kit.json",
               "web/index.html", "web/assets/game/missing.glb.gz", "web/assets/game/tex/a.webp/..", "web/assets/game/tex/../animals.glb.gz",
               "web/assets/game/%2e%2e/x.glb.gz", None, 5]
        for p in bad:
            with self.assertRaises(D.Bad, msg=repr(p)):
                D.safe_path(p, self.root)

    def test_symlinks(self):
        outside = self.root / "outside.glb.gz"
        outside.write_bytes(b"x")
        (self.root / D.GAME / "link.glb.gz").symlink_to(outside)
        with self.assertRaises(D.Bad):
            D.safe_path("web/assets/game/link.glb.gz", self.root)
        os.symlink(self.root / D.GAME / "tex", self.root / D.GAME / "lod")  # an allowed folder that is a symlink
        with self.assertRaises(D.Bad):
            D.safe_path("web/assets/game/lod/a.webp", self.root)

    def test_files(self):
        D.save_file("web/assets/game/animals.glb.gz", glb(["buffalo", "chicken", "dog", "duck", "egret", "x"]), self.root, self.root)  # a raw GLB is gzipped
        self.assertEqual(gzip.decompress((self.root / D.GAME / "animals.glb.gz").read_bytes())[:4], b"glTF")
        pack = json.loads((self.root / D.PACKS / "animals.json").read_text())["pack"]
        self.assertEqual(pack["bytes"], (self.root / D.GAME / "animals.glb.gz").stat().st_size)  # its size rows follow
        with self.assertRaises(D.Bad):  # a kit pack's GLB must hold every asset the pack lists
            D.save_file("web/assets/game/animals.glb.gz", glb(["other"]), self.root, self.root)
        for name, data in [("web/assets/game/animals.glb.gz", b"not a glb"), ("web/assets/game/tex/a.webp", b"\x89PNG\r\n\x1a\nxx")]:
            with self.assertRaises(D.Bad):
                D.save_file(name, data, self.root, self.root)
        self.assertEqual([p for p in (self.root / D.GAME).rglob("*.tmp")], [])  # (no temp file left behind)

    def test_entities(self):
        D.save_entity("kit", "buffalo", {"note": "trâu", "life": {**D.source("kit", "buffalo", self.root)["life"], "paints": [["#112233", "#445566"]]},
                                         "size": [9, 9, 9]}, self.root)
        rec = D.source("kit", "buffalo", self.root)
        self.assertEqual((rec["note"], rec["life"]["paints"]), ("trâu", [["#112233", "#445566"]]))
        self.assertEqual(rec["size"], [1.38, 1.7, 2.95])  # (measured from the GLB: not editable here)
        for kind, name, new in [("kit", "buffalo", {"life": {"group": "x"}}), ("kit", "buffalo", {"life": {"paints": [["red"]]}}),
                                ("kit", "nope", {}), ("char", "man", {"scale": 9}), ("char", "man", {"paints": ["#fff", "#000000"]}),
                                ("char", "man", {"hair": "../x"}), ("bad", "man", {})]:
            with self.assertRaises(D.Bad, msg=(kind, name, new)):
                D.save_entity(kind, name, new, self.root)
        D.save_entity("char", "man", {"scale": 1.1, "skin": "#c89a74"}, self.root)
        self.assertEqual(D.source("char", "man", self.root)["scale"], 1.1)
        self.assertTrue((self.root / D.CHARS).read_text().endswith("}\n"))

    def test_replace_export_restore_and_overview(self):
        pack_raw = _make_glb([
            {"name": "buffalo", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS},
            {"name": "chicken", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS},
            {"name": "dog", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS},
            {"name": "duck", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS},
            {"name": "egret", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS},
        ])
        (self.root / D.GAME / "animals.glb.gz").write_bytes(gzip.compress(pack_raw, mtime=0))
        (self.root / D.GAME / "chars" / "people-man.glb.gz").write_bytes(gzip.compress(glb(["man"]), mtime=0))
        bdir = self.root / "_backups"

        # Export kit & char
        kit_glb, kit_fn = D.export_model("kit", "buffalo", self.root, self.root)
        self.assertEqual(kit_fn, "buffalo.glb")
        self.assertEqual(kit_glb[:4], b"glTF")
        char_glb, char_fn = D.export_model("char", "man", self.root, self.root)
        self.assertEqual((char_fn, char_glb[:4]), ("people-man.glb", b"glTF"))

        # Replace single model in pack + verify stats, LOD0 & backup
        old_bytes = (self.root / D.GAME / "animals.glb.gz").read_bytes()
        upload = _make_glb([{"name": "new_buffalo", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS}], color_mode=None)
        res = D.replace_model(
            "buffalo",
            upload,
            {"target_height": 2.0, "center_xz": True, "snap_ground": True},
            root=self.root,
            out=self.root,
            backup_dir=bdir,
        )
        self.assertTrue(res["ok"])
        self.assertTrue(res["backup_id"])
        self.assertEqual(res["new_stats"]["size"][1], 2.0)
        self.assertEqual(res["new_stats"]["min"][1], 0.0)
        pack_doc = json.loads((self.root / D.PACKS / "animals.json").read_text())
        self.assertEqual(pack_doc["assets"]["buffalo"]["tris"], 12)
        self.assertEqual(pack_doc["lod"]["buffalo"]["lods"][0]["tris"], 12)
        self.assertEqual(pack_doc["pack"]["bytes"], (self.root / D.GAME / "animals.glb.gz").stat().st_size)

        # Backup listing + restore roundtrip + traversal guard
        backups = D.list_backups(bdir)
        self.assertEqual(len(backups), 1)
        with self.assertRaises(D.Bad):
            D.restore_backup("../evil", self.root, self.root, backup_dir=bdir)
        restored = D.restore_backup(res["backup_id"], self.root, self.root, backup_dir=bdir)
        self.assertTrue(restored["ok"])
        self.assertEqual((self.root / D.GAME / "animals.glb.gz").read_bytes(), old_bytes)

        # Overview & job validation
        ov = D.overview(self.root, self.root, backup_dir=bdir)
        self.assertIn("tools", ov)
        self.assertIn("packs", ov)
        self.assertIn("textures", ov)
        self.assertGreaterEqual(len(ov["textures"]), 2)
        for bad_action, bad_pack in [("rm_rf", None), ("lod", "../bad"), ("lod", "nope")]:
            with self.assertRaises(D.Bad):
                D.start_job(bad_action, bad_pack, self.root)


if __name__ == "__main__":
    unittest.main()
