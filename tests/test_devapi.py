"""The asset manager's write API (pipeline/devapi.py): path and Origin validation, traversal attempts, file checks,
entity edits against the catalog's shape, atomic writes. Every write goes to a temporary root, never the repo."""
import gzip
import json
import os
import shutil
import struct
import tempfile
import unittest
import unittest.mock as mock
from pathlib import Path

import numpy as np

try:
    from PIL import Image
except ImportError:
    Image = None

from pipeline import devapi as D
from pipeline import glb_merge as G
from tests.test_glb_merge import _CUBE_TRIS, _CUBE_VERTS, _make_glb
from tools import twofive_bake as TB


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
        (g / "vehicles").mkdir()
        for rel in (D.E.EDITS, D.E.VEHICLES):
            shutil.copy2(D.ROOT / rel, self.root / rel)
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
        before = D.source("kit", "buffalo", self.root)
        orig_size = before["size"]
        D.save_entity("kit", "buffalo", {"note": "trâu", "life": {**before["life"], "paints": [["#112233", "#445566"]]},
                                         "size": [9, 9, 9]}, self.root)
        rec = D.source("kit", "buffalo", self.root)
        self.assertEqual((rec["note"], rec["life"]["paints"]), ("trâu", [["#112233", "#445566"]]))
        self.assertNotEqual(orig_size, [9, 9, 9])
        self.assertEqual(rec["size"], orig_size)  # (measured from the GLB: not editable here)
        for kind, name, new in [("kit", "buffalo", {"life": {"group": "x"}}), ("kit", "buffalo", {"life": {"paints": [["red"]]}}),
                                ("kit", "nope", {}), ("char", "man", {"scale": 9}), ("char", "man", {"paints": ["#fff", "#000000"]}),
                                ("char", "man", {"hair": "../x"}), ("bad", "man", {})]:
            with self.assertRaises(D.Bad, msg=(kind, name, new)):
                D.save_entity(kind, name, new, self.root)
        D.save_entity("char", "man", {"scale": 1.1, "skin": "#c89a74"}, self.root)
        self.assertEqual(D.source("char", "man", self.root)["scale"], 1.1)
        self.assertTrue((self.root / D.CHARS).read_text().endswith("}\n"))

    def test_hand_edits_stay_beside_the_generated(self):
        """A hand edit never goes into the pack, can be taken back, and its range is refused on the server."""
        pack = (self.root / D.PACKS / "animals.json").read_text()
        gen = D.source("kit", "buffalo", self.root)
        D.save_edit({"section": "kit", "id": "buffalo", "set": {"text": {"label_vi": "Con trâu"}, "life": {"share": 0.5}}}, self.root, self.root)
        self.assertEqual((self.root / D.PACKS / "animals.json").read_text(), pack)
        rec = D.source("kit", "buffalo", self.root)
        self.assertEqual((rec["life"]["share"], rec["base"]["life.share"]), (0.5, [gen["life"]["share"]]))
        for bad in ({"life": {"share": 1.5}}, {"life": {"share": "1"}}, {"text": {"label_vi": ""}}, {"text": {"nope": 1}}, {"life": {"group": "x"}}):
            with self.assertRaises(D.Bad, msg=bad):
                D.save_edit({"section": "kit", "id": "buffalo", "set": bad}, self.root, self.root)
        rows = D.E.history(self.root, "kit/buffalo")
        self.assertEqual([(r["part"], r["field"], r["to"], "from" in r) for r in rows], [("life", "share", 0.5, False), ("text", "label_vi", "Con trâu", False)])
        self.assertEqual(set(rows[0]), {"t", "id", "part", "field", "to"})  # (when and what, never who)
        D.save_edit({"section": "kit", "id": "buffalo", "drop": [["life", "share"], ["text"]]}, self.root, self.root)
        self.assertEqual(D.source("kit", "buffalo", self.root), gen)
        D.save_edit({"section": "kit", "id": "buffalo", "set": {"look": {"vary": 20, "night": "windows"}}}, self.root, self.root)
        self.assertEqual([D.source("kit", "buffalo", self.root)[f] for f in ("vary", "night")], [20, "windows"])
        D.save_edit({"section": "kit", "id": "buffalo", "drop": [["look"]]}, self.root, self.root)
        self.assertEqual(D.source("kit", "buffalo", self.root), gen)
        for sec, i, bad in [("kit", "lma_caurong", {"k": 1.2}), ("kit", "buffalo", {"vary": 51}), ("kit", "buffalo", {"night": "red"}), ("char", "man", {"hat": "crown"}), ("char", "man", {"paints": ["#123456"]})]:
            with self.assertRaises(D.Bad, msg=bad):  # (a real place keeps its measured size)
                D.save_edit({"section": sec, "id": i, "set": {"look": bad}}, self.root, self.root)
        man = json.loads((self.root / D.CHARS).read_text())["characters"]["man"]
        D.save_edit({"section": "char", "id": "man", "set": {"look": {"scale": 1.2}}}, self.root, self.root)
        self.assertFalse(D.E.apply_chars(self.root))  # (laid over once: running it again changes nothing)
        self.assertEqual(json.loads((self.root / D.CHARS).read_text())["characters"]["man"]["scale"], 1.2)
        D.save_edit({"section": "char", "id": "man", "drop": [["look"]]}, self.root, self.root)
        self.assertEqual(json.loads((self.root / D.CHARS).read_text())["characters"]["man"], man)

    def test_vehicle_edit(self):
        vid, kind = "bike_thong_nhat_tho", "bicycle"
        man = json.loads((D.ROOT / D.VEHICLES_MANIFEST).read_text())
        man["vehicles"] = {vid: man["vehicles"][vid]}
        v0 = man["vehicles"][vid]
        if not (D.ROOT / D.GAME / "vehicles" / v0["file"]).exists() or not (shutil.which("uv") or Image):
            self.skipTest("the vehicle models are not here (pipeline/cdn.py)")
        (self.root / D.VEHICLES_MANIFEST).write_text(json.dumps(man))
        doc = D.E.load(self.root / D.E.VEHICLES)
        doc["vehicles"] = {k: v for k, v in doc["vehicles"].items() if k == vid}
        (self.root / D.E.VEHICLES).write_text(D.E.dumps(doc))
        now = lambda: json.loads((self.root / D.VEHICLES_MANIFEST).read_text())["vehicles"][vid]
        save = lambda sec, i, **k: D.save_edit({"section": sec, "id": i, **k}, D.ROOT, self.root)
        y = v0["anchors"]["seat"][1]
        save("vehicles", vid, set={"seat": {"y": round(y + 0.05, 3)}, "paint_1": {"hex": "#123456"}, "box": {"up": 0.1}})
        v = now()
        self.assertEqual((v["anchors"]["seat"][1], v["colors"][0], v["box"]), (round(y + 0.05, 3), "#123456", {"up": 0.1}))
        self.assertEqual((v["base"]["seat"]["y"], v["base"]["paint_1"]["hex"]), (y, v0["colors"][0]))
        save("kinds", v0["chassis"], set={"seat": {"dy": 0.02}, "grip_l": {"dy": 0.01}})
        self.assertEqual(now()["anchors"]["seat"][1], round(y + 0.05, 3))  # (the vehicle's own place wins over its kind's shift)
        self.assertAlmostEqual(now()["anchors"]["grip_l"][1], v0["anchors"]["grip_l"][1] + 0.01, 3)
        before = (self.root / D.E.VEHICLES).read_bytes()
        for sec, i, bad in [("vehicles", vid, {"seat": {"y": 99}}), ("vehicles", vid, {"seat": {"dy": 0.1}}), ("kinds", kind, {"seat": {"y": 1}}),
                            ("vehicles", "nope", {"seat": {"y": 1}}), ("vehicles", vid, {f"paint_{k}": {"off": True} for k in range(1, 7)})]:
            with self.assertRaises(D.Bad, msg=bad):
                save(sec, i, set=bad)
        self.assertEqual((self.root / D.E.VEHICLES).read_bytes(), before)
        save("vehicles", vid, drop=[["seat"], ["paint_1"], ["box"]])
        save("kinds", v0["chassis"], drop=[["seat"], ["grip_l"]])
        self.assertEqual(now(), v0)

    def test_review(self):
        for k in ("index.json", *(d["file"] for d in json.loads((D.ROOT / "web/data/catalog/index.json").read_text())["domains"].values())):
            (self.root / "web/data/catalog").mkdir(parents=True, exist_ok=True)
            shutil.copy2(D.ROOT / "web/data/catalog" / k, self.root / "web/data/catalog" / k)
        shutil.copy2(D.ROOT / D.VEHICLES_MANIFEST, self.root / D.VEHICLES_MANIFEST)
        save = lambda **j: D.save_review(j, self.root, self.root)["marks"]
        m = save(marks={"veh=honda_vision": {"mark": "fix", "fault": "thân nhòe"}, "animal.land.buffalo": {"mark": "ok"}})
        self.assertEqual((m["veh=honda_vision"]["fault"], m["animal.land.buffalo"]["mark"]), ("thân nhòe", "ok"))
        m = save(keep=True, marks={"veh=honda_vision": {"mark": "ok"}, "char=man": {"mark": "ok"}, "veh=gone": {"mark": "ok"}})
        self.assertEqual((m["veh=honda_vision"]["mark"], m["char=man"]["mark"], "veh=gone" in m), ("fix", "ok", False))  # (a browser's old marks never win)
        self.assertNotIn("char=man", save(marks={"char=man": None}))
        for bad in ({"veh=gone": {"mark": "ok"}}, {"char=man": {"mark": "great"}}, {"char=man": {"mark": "fix", "fault": "x" * 2001}}):
            with self.assertRaises(D.Bad, msg=bad):
                save(marks=bad)
        self.assertLessEqual(set(json.loads((D.ROOT / D.REVIEW).read_text())["marks"]), D.review_ids(D.ROOT, D.ROOT))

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

    def test_validate_upload_glb(self):
        # 1. Clean grounded GLB -> ok=True, no error/warn
        valid = _make_glb([{"name": "b", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS}], color_mode=None)
        r_ok = G.validate_upload_glb(valid, old_rec={"size": [1.0, 1.0, 1.0], "tris": 12}, opts={"snap_ground": True, "center_xz": True})
        self.assertTrue(r_ok["ok"])
        self.assertEqual([c["level"] for c in r_ok["checks"] if c["level"] == "error"], [])

        # 2. Warnings: floating minY, low roughness < 0.14, large scale ratio
        shiny_mat = [{"pbrMetallicRoughness": {"baseColorFactor": [0.8, 0.8, 0.8, 1.0], "roughnessFactor": 0.05}}]
        shiny = _make_glb([{"name": "b", "verts": _CUBE_VERTS + np.array([0, 2.0, 0], dtype=np.float32), "tris": _CUBE_TRIS, "material": 0}],
                          materials=shiny_mat, color_mode=None)
        r_warn = G.validate_upload_glb(shiny, old_rec={"size": [1.0, 1.0, 1.0], "tris": 12}, opts={"snap_ground": False, "scale": 10.0})
        self.assertTrue(r_warn["ok"])
        warn_ids = {c["id"] for c in r_warn["checks"] if c["level"] == "warn"}
        self.assertTrue({"roughness", "ground", "scale_ratio"}.issubset(warn_ids), warn_ids)

        # 3. Blocking errors: NaN vertices & Draco compression
        nan_verts = np.array(_CUBE_VERTS, dtype=np.float32)
        nan_verts[0, 0] = np.nan
        nan_glb = _make_glb([{"name": "b", "verts": nan_verts, "tris": _CUBE_TRIS}], color_mode=None)
        r_nan = G.validate_upload_glb(nan_glb)
        self.assertFalse(r_nan["ok"])
        self.assertTrue(any(c["level"] == "error" for c in r_nan["checks"]))

        draco_glb = _make_glb([{"name": "b", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS}], extensions=["KHR_draco_mesh_compression"], color_mode=None)
        r_draco = G.validate_upload_glb(draco_glb)
        self.assertFalse(r_draco["ok"])
        self.assertEqual(r_draco["checks"][1]["id"], "gltf_valid")
        self.assertEqual(r_draco["checks"][1]["level"], "error")

    def test_job_commands_bake2d_and_rebake(self):
        cmds_one = D._job_commands("bake2d-one", None, self.root, model="buffalo")
        self.assertEqual(len(cmds_one), 1)
        self.assertIn("--only", cmds_one[0])
        self.assertIn("buffalo", cmds_one[0])

        cmds_rebake = D._job_commands("rebake-asset", "animals", self.root, model="buffalo")
        flat = " ".join(" ".join(c) for c in cmds_rebake)
        self.assertIn("tools/twofive_bake.py --only buffalo", flat)
        self.assertIn("tools/regen.py", flat)

        for bad_model in ("", "../evil", "bad/id", "BadName"):
            with self.assertRaises(D.Bad):
                D._job_commands("bake2d-one", None, self.root, model=bad_model)
            with self.assertRaises(D.Bad):
                D._job_commands("rebake-asset", "animals", self.root, model=bad_model)

    @unittest.skipUnless(Image is not None, "pillow not installed")
    def test_patch_atlas_layer(self):
        import io
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)

        base_img = Image.new("RGBA", (TB.ATLAS_W, 128), (0, 0, 0, 0))
        base_img.paste(Image.new("RGBA", (32, 32), (255, 0, 0, 255)), (0, 0))
        base_img.paste(Image.new("RGBA", (32, 32), (0, 255, 0, 255)), (64, 0))
        base_img.save(tmp / "sprites.webp", "WEBP", lossless=True)

        # In-place patch when new cell fits inside old slot (24x24 <= 32x32)
        src1 = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        src1.paste(Image.new("RGBA", (24, 24), (0, 0, 255, 255)), (0, 0))
        b1 = io.BytesIO()
        src1.save(b1, "PNG")
        files1, sizes1, cells1 = TB.patch_atlas_layer(
            tmp, "sprites", ["sprites.webp"], [[TB.ATLAS_W, 128]],
            {"buffalo": [[0, 0, 32, 32, 10, 20]], "dog": [[64, 0, 32, 32, 12, 22]]},
            [b1.getvalue()],
            {"buffalo": [[0, 0, 24, 24, 8, 16]]},
        )
        self.assertEqual(files1, ["sprites.webp"])
        self.assertEqual(sizes1, [[TB.ATLAS_W, 128]])
        self.assertEqual(cells1["buffalo"][0][:4], [0, 0, 24, 24])
        patched = Image.open(tmp / "sprites.webp").convert("RGBA")
        self.assertGreater(patched.getpixel((5, 5))[2], 200)
        self.assertEqual(patched.getpixel((28, 28))[3], 0)  # cleared old margin
        self.assertGreater(patched.getpixel((70, 10))[1], 200)  # sibling untouched

        # Shelf-append when new cell grows beyond old 24x24 slot (64x64)
        src2 = Image.new("RGBA", (64, 64), (240, 200, 40, 255))
        b2 = io.BytesIO()
        src2.save(b2, "PNG")
        files2, sizes2, cells2 = TB.patch_atlas_layer(
            tmp, "sprites", files1, sizes1, cells1,
            [b2.getvalue()],
            {"buffalo": [[0, 0, 64, 64, 30, 50]]},
        )
        self.assertEqual(sizes2, [[TB.ATLAS_W, 192]])
        self.assertEqual(cells2["buffalo"][0][:4], [0, 128, 64, 64])
        appended = Image.open(tmp / "sprites.webp").convert("RGBA")
        self.assertEqual(appended.getpixel((5, 5))[3], 0)  # old slot cleared
        self.assertGreater(appended.getpixel((10, 140))[0], 200)  # newly appended crop present
        self.assertGreater(appended.getpixel((70, 10))[1], 200)  # sibling still untouched

    def test_ref_sheets_endpoints_and_overview(self):
        import http.server
        import threading
        import urllib.error
        import urllib.request

        # Seed studio 6-view sheet (.webp), wikimedia real sheet (.jpg), vehicle manifest & refs_index, NPC refs, animal catalog
        studio_veh = self.root / D.REFS_6VIEW_REL / "vehicle" / "xedap_thongnhat.webp"
        studio_veh.parent.mkdir(parents=True, exist_ok=True)
        studio_veh.write_bytes(b"RIFF\0\0\0\0WEBPVP8 studio-veh")

        wiki_ani = self.root / D.WIKIMEDIA_REFS_REL / "animal" / "animal.land.buffalo.jpg"
        wiki_ani.parent.mkdir(parents=True, exist_ok=True)
        wiki_ani.write_bytes(b"\xff\xd8\xff\xe0wiki-buffalo")
        (self.root / D.WIKIMEDIA_REFS_REL / "animal" / "animal.land.buffalo__1.jpg").write_bytes(b"\xff\xd8\xff\xe0extra-angle")

        cat_dir = self.root / "web" / "data" / "catalog"
        cat_dir.mkdir(parents=True, exist_ok=True)
        (cat_dir / "animal.json").write_text(json.dumps({
            "version": 1,
            "domain": "animal",
            "archetypes": [
                {"id": "animal.land.buffalo", "visual": {"model": "buffalo"}},
                {"id": "animal.air.egret", "visual": {"model": "egret"}},
            ],
        }), encoding="utf-8")
        (cat_dir / "prop.json").write_text(json.dumps({
            "version": 1,
            "domain": "prop",
            "archetypes": [
                {"id": "prop.culture.non_la", "visual": {"model": "non_la"}},
            ],
        }), encoding="utf-8")
        (cat_dir / "person.json").write_text(json.dumps({
            "version": 1,
            "domain": "person",
            "archetypes": [
                {"id": "person.everyday.base", "visual": {"chars": "man"}},
            ],
        }), encoding="utf-8")
        studio_prop = self.root / D.REFS_6VIEW_REL / "prop" / "prop_nonla.webp"
        studio_prop.parent.mkdir(parents=True, exist_ok=True)
        studio_prop.write_bytes(b"RIFF\0\0\0\0WEBPVP8 studio-nonla")
        wiki_prop = self.root / D.WIKIMEDIA_REFS_REL / "prop" / "prop_nonla.jpg"
        wiki_prop.parent.mkdir(parents=True, exist_ok=True)
        wiki_prop.write_bytes(b"\xff\xd8\xff\xe0real-nonla")
        extra_prop = self.root / D.WIKIMEDIA_REFS_REL / "prop" / "prop_helmet.jpg"
        extra_prop.write_bytes(b"\xff\xd8\xff\xe0real-helmet")

        veh_dir = self.root / D.GAME / "vehicles"
        veh_dir.mkdir(parents=True, exist_ok=True)
        (veh_dir / "manifest.json").write_text(json.dumps({
            "version": 2,
            "layout": "per_vehicle",
            "total_vehicles": 2,
            "vehicles": {
                "xedap_thongnhat": {"id": "xedap_thongnhat", "ref_sheet": "sheet_a.jpg"},
                "wave_alpha": {"id": "wave_alpha", "ref_sheet": "sheet_a.jpg"},
            },
        }), encoding="utf-8")

        fake_brain = self.root / "fake_brain"
        (fake_brain / "vehicle_refs").mkdir(parents=True)
        real_veh = fake_brain / "vehicle_refs" / "sheet_a.jpg"
        real_veh.write_bytes(b"\xff\xd8\xff\xe0real-veh-sheet")
        idx_file = fake_brain / "vehicle_refs" / "refs_index.json"
        idx_file.write_text(json.dumps({"xedap_thongnhat": str(real_veh)}), encoding="utf-8")
        real_npc = fake_brain / D.NPC_REF_FILES["agri_culture_life"]
        real_npc.write_bytes(b"\xff\xd8\xff\xe0real-npc-sheet")

        # Symlink attack must be rejected
        outside = self.root / "secret.webp"
        outside.write_bytes(b"RIFF\0\0\0\0WEBPVP8 secret")
        (self.root / D.REFS_6VIEW_REL / "animal").mkdir(parents=True, exist_ok=True)
        (self.root / D.REFS_6VIEW_REL / "animal" / "animal.air.egret.webp").symlink_to(outside)

        old_v, old_n = os.environ.get("VNCIV_VEHICLE_REFS_INDEX"), os.environ.get("VNCIV_NPC_REFS_DIR")
        os.environ["VNCIV_VEHICLE_REFS_INDEX"] = str(idx_file)
        os.environ["VNCIV_NPC_REFS_DIR"] = str(fake_brain)
        try:
            root_ref = self.root

            class Handler(http.server.BaseHTTPRequestHandler):
                def do_GET(self):
                    D.handle(self, root_ref)

                def log_message(self, *args):
                    pass

            srv = http.server.HTTPServer(("127.0.0.1", 0), Handler)
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()
            self.addCleanup(srv.shutdown)
            self.addCleanup(srv.server_close)
            base = f"http://127.0.0.1:{srv.server_address[1]}"

            # 1) /dev-api/overview carries ref_sheets counts + vehicles v2 total
            ov = json.loads(urllib.request.urlopen(f"{base}/dev-api/overview").read())
            self.assertTrue(ov["vehicles_manifest"])
            self.assertEqual(ov["vehicles_total"], 2)
            self.assertIn("ref_sheets", ov)
            self.assertEqual(ov["ref_sheets"]["vehicle"], {"total": 2, "studio": 1, "real": 2})
            self.assertEqual(ov["ref_sheets"]["animal"], {"total": 2, "studio": 0, "real": 1})
            self.assertEqual(ov["ref_sheets"]["prop"], {"total": 1, "studio": 1, "real": 1})
            self.assertEqual(ov["ref_sheets"]["person"]["total"], 64)
            self.assertGreater(ov["ref_sheets"]["person"]["real"], 0)

            # 2) /dev-api/ref-sheets full contract
            idx = json.loads(urllib.request.urlopen(f"{base}/dev-api/ref-sheets").read())
            self.assertEqual(idx["counts"], ov["ref_sheets"])
            v_item = idx["items"]["vehicle/xedap_thongnhat"]
            self.assertTrue(v_item["studio"] and v_item["real"])
            self.assertEqual(v_item["studio_url"], "/dev-api/ref-sheet?domain=vehicle&id=xedap_thongnhat&source=studio")
            self.assertEqual(v_item["real_url"], "/dev-api/ref-sheet?domain=vehicle&id=xedap_thongnhat&source=real")
            self.assertIsNone(idx["items"]["vehicle/wave_alpha"]["studio_url"])
            self.assertTrue(idx["items"]["vehicle/wave_alpha"]["real"])
            self.assertTrue(idx["items"]["prop/prop.culture.non_la"]["studio"])
            self.assertTrue(idx["items"]["prop/prop.culture.non_la"]["real"])

            # 3) /dev-api/ref-sheet source=auto|studio|real & aliases (people/char, catalog<->model, prop_nonla)
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=vehicle&id=xedap_thongnhat").read(),
                b"RIFF\0\0\0\0WEBPVP8 studio-veh",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=vehicle&id=xedap_thongnhat&source=real").read(),
                b"\xff\xd8\xff\xe0real-veh-sheet",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=vehicle&id=xedap_thongnhat&source=target").read(),
                b"\xff\xd8\xff\xe0real-veh-sheet",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/vehicle-ref?id=xedap_thongnhat").read(),
                b"\xff\xd8\xff\xe0real-veh-sheet",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=people&id=man&source=real").read(),
                b"\xff\xd8\xff\xe0real-npc-sheet",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=person&id=person.everyday.base&source=real").read(),
                b"\xff\xd8\xff\xe0real-npc-sheet",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=char&id=man").read(),
                b"\xff\xd8\xff\xe0real-npc-sheet",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=animal&id=animal.land.buffalo").read(),
                b"\xff\xd8\xff\xe0wiki-buffalo",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=animal&id=buffalo").read(),
                b"\xff\xd8\xff\xe0wiki-buffalo",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=prop&id=prop.culture.non_la&source=studio").read(),
                b"RIFF\0\0\0\0WEBPVP8 studio-nonla",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=prop&id=non_la&source=real").read(),
                b"\xff\xd8\xff\xe0real-nonla",
            )
            self.assertEqual(
                urllib.request.urlopen(f"{base}/dev-api/ref-sheet?domain=prop&id=prop_helmet").read(),
                b"\xff\xd8\xff\xe0real-helmet",
            )

            # 3b) Wave 2 + Wave 3 curated target filenames must remain relative basenames
            self.assertEqual(len(D.WAVE2_VEHICLE_REF_FILES), 20)
            self.assertEqual(len(D.WAVE3_VEHICLE_REF_FILES), 15)
            for wave_map in (D.WAVE2_VEHICLE_REF_FILES, D.WAVE3_VEHICLE_REF_FILES):
                for vid, fname in wave_map.items():
                    self.assertTrue(vid and fname)
                    self.assertNotIn("/", fname)
                    self.assertNotIn("\\", fname)

            # 4) 404 JSON on missing, symlink, or traversal id
            for bad_q in (
                "domain=animal&id=animal.air.egret&source=studio",
                "domain=vehicle&id=../secret",
                "domain=unknown&id=x",
                "domain=vehicle&id=xedap_thongnhat&source=bogus",
            ):
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(f"{base}/dev-api/ref-sheet?{bad_q}")
                self.assertEqual(ctx.exception.code, 404)
                err_body = json.loads(ctx.exception.read())
                self.assertIn("error", err_body)
        finally:
            if old_v is None:
                os.environ.pop("VNCIV_VEHICLE_REFS_INDEX", None)
            else:
                os.environ["VNCIV_VEHICLE_REFS_INDEX"] = old_v
            if old_n is None:
                os.environ.pop("VNCIV_NPC_REFS_DIR", None)
            else:
                os.environ["VNCIV_NPC_REFS_DIR"] = old_n

    def test_approve_street_over_http(self):
        """The owner's click writes in the sandbox only, and only from this server's own page."""
        import http.server
        import threading
        import urllib.error
        import urllib.request

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                D.handle(self)

            do_POST = do_GET

            def log_message(self, *args):
                pass

        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        base = f"http://127.0.0.1:{srv.server_address[1]}"
        real = [D.ROOT / D.L.APPROVED, D.ROOT / D.L.FILE]
        was = [f.read_bytes() for f in real]
        levels = lambda: {r["id"]: r for r in json.loads(urllib.request.urlopen(f"{base}/dev-api/doc?name=levels&sandbox=1").read())["streets"]}

        def post(body, origin=base):
            r = urllib.request.Request(f"{base}/dev-api/approve-street?sandbox=1", json.dumps(body).encode(), {"Content-Type": "application/json", **({"Origin": origin} if origin else {})})
            return json.loads(urllib.request.urlopen(r).read())
        d = D.sandbox()  # (a street with nothing open, in the temporary copy alone)
        keep = {f: (d / f).read_bytes() for f in (D.L.OPEN, D.L.FILE, D.L.APPROVED, f"{D.L.DATA}{D.L.SAMPLE}.json")}
        self.addCleanup(lambda: [(d / f).write_bytes(b) for f, b in keep.items()])
        s = D.L.streets((), d)
        s = next(r for r in s if r["id"] == D.L.SAMPLE)
        if s["l"] == 2:
            with self.assertRaises(urllib.error.HTTPError) as e:
                post({"id": s["id"], "sha": s["sha"], "yes": True})
            self.assertEqual(e.exception.code, 400, "open points: no approval")
        f = d / D.L.DATA / f"{D.L.SAMPLE}.json"
        f.write_text(json.dumps({**json.loads(f.read_text()), "complete": {"fronts": {"state": "counted"}}}))
        (d / D.L.OPEN).write_text("")
        D.L.write(root=d)
        r = levels()[D.L.SAMPLE]
        want = {"id": r["id"], "sha": r["sha"], "yes": True}
        for body, origin, code in [(want, "http://evil.example", 403), (want, None, 403), ({**want, "sha": "0" * 12}, base, 400), ({**want, "yes": "x"}, base, 400), ({}, base, 400), ([], base, 400)]:
            with self.assertRaises(urllib.error.HTTPError) as e:
                post(body, origin)
            self.assertEqual(e.exception.code, code, body)
        self.assertEqual(post(want)["row"]["l"], 4)
        self.assertEqual(levels()[r["id"]]["l"], 4)
        self.assertEqual([f.read_bytes() for f in real], was, "the project's own files stay as they are")
        with mock.patch.object(D.review, "gh", side_effect=AssertionError("GitHub was asked")):  # (judging contributions: never from the sandbox, never by somebody from outside)
            for q, who in (("?sandbox=1", "owner"), ("", "outside")):
                r = urllib.request.Request(f"{base}/dev-api/contribution{q}", json.dumps({"n": 1, "sha": "a" * 40, "do": "accept", "eye": [True] * 6}).encode(), {"Content-Type": "application/json", "Origin": base})
                with mock.patch.object(D.rights, "level", return_value=who), self.assertRaises(urllib.error.HTTPError) as e:
                    urllib.request.urlopen(r)
                self.assertEqual(e.exception.code, 403, who)


if __name__ == "__main__":
    unittest.main()
