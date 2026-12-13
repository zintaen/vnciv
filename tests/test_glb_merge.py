"""Tests for pipeline/glb_merge.py: inspection, Draco/Meshopt rejection, normalization, pack splicing, and extraction."""
from __future__ import annotations

import gzip
import json
import struct
import unittest

import numpy as np

from pipeline import glb_merge as G
from tools.glbsplit import read_glb


def _make_glb(
    nodes_spec: list[dict],
    *,
    extensions: list[str] | None = None,
    materials: list[dict] | None = None,
    images: list[dict] | None = None,
    textures: list[dict] | None = None,
    samplers: list[dict] | None = None,
    include_normals: bool = True,
    color_mode: str | None = "rgba",  # "rgba", "rgb", or None
    indexed: bool = True,
    node_hierarchy: bool = False,
) -> bytes:
    """Build a valid glTF 2.0 GLB from node/mesh definitions for testing."""
    bvs, accs, meshes, nodes = [], [], [], []
    blob = bytearray()

    def push_view(data: bytes, target: int | None = None) -> int:
        blob.extend(b"\x00" * (-len(blob) % 8))
        bv = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)}
        if target:
            bv["target"] = target
        bvs.append(bv)
        blob.extend(data)
        return len(bvs) - 1

    for idx, spec in enumerate(nodes_spec):
        verts = np.asarray(spec["verts"], dtype=np.float32)
        tris = np.asarray(spec["tris"], dtype=np.uint16)
        pv = push_view(verts.tobytes(), 34962)
        accs.append({
            "bufferView": pv,
            "componentType": G.FLOAT,
            "count": len(verts),
            "type": "VEC3",
            "min": [float(x) for x in verts.min(axis=0)],
            "max": [float(x) for x in verts.max(axis=0)],
        })
        attrs = {"POSITION": len(accs) - 1}
        if include_normals:
            nrms = np.tile(np.array([0.0, 1.0, 0.0], dtype=np.float32), (len(verts), 1))
            nv = push_view(nrms.tobytes(), 34962)
            accs.append({"bufferView": nv, "componentType": G.FLOAT, "count": len(verts), "type": "VEC3"})
            attrs["NORMAL"] = len(accs) - 1
        if color_mode == "rgba":
            cols = np.tile(np.array([200, 180, 140, 128], dtype=np.uint8), (len(verts), 1))
            cv = push_view(cols.tobytes(), 34962)
            accs.append({"bufferView": cv, "componentType": G.UBYTE, "normalized": True, "count": len(verts), "type": "VEC4"})
            attrs["COLOR_0"] = len(accs) - 1
        elif color_mode == "rgb":
            cols = np.tile(np.array([0.7, 0.5, 0.3], dtype=np.float32), (len(verts), 1))
            cv = push_view(cols.tobytes(), 34962)
            accs.append({"bufferView": cv, "componentType": G.FLOAT, "count": len(verts), "type": "VEC3"})
            attrs["COLOR_0"] = len(accs) - 1

        prim: dict = {"attributes": attrs}
        if indexed:
            flat = tris.reshape(-1)
            iv = push_view(flat.tobytes(), 34963)
            accs.append({"bufferView": iv, "componentType": G.USHORT, "count": len(flat), "type": "SCALAR"})
            prim["indices"] = len(accs) - 1
        if spec.get("material") is not None:
            prim["material"] = spec["material"]

        meshes.append({"name": spec["name"], "primitives": [prim]})
        n = {"name": spec["name"], "mesh": len(meshes) - 1}
        for k in ("translation", "rotation", "scale", "matrix", "extras"):
            if k in spec:
                n[k] = spec[k]
        nodes.append(n)

    roots = list(range(len(nodes)))
    if node_hierarchy and len(nodes) >= 1:
        parent = {"name": "WrapperRoot", "translation": [0.0, 2.0, 0.0], "children": roots}
        nodes.append(parent)
        roots = [len(nodes) - 1]

    gl: dict = {
        "asset": {"version": "2.0", "generator": "test_glb_merge"},
        "scene": 0,
        "scenes": [{"nodes": roots}],
        "nodes": nodes,
        "meshes": meshes,
        "accessors": accs,
        "bufferViews": bvs,
        "buffers": [{"byteLength": len(blob) + (-len(blob) % 4)}],
    }
    if extensions:
        gl["extensionsUsed"] = list(extensions)
        gl["extensionsRequired"] = list(extensions)
    if materials:
        gl["materials"] = materials
    if images:
        gl["images"] = images
    if textures:
        gl["textures"] = textures
    if samplers:
        gl["samplers"] = samplers
    return G._pack_glb(gl, bytes(blob))


_CUBE_VERTS = [
    [-0.5, 0.0, -0.5], [0.5, 0.0, -0.5], [0.5, 1.0, -0.5], [-0.5, 1.0, -0.5],
    [-0.5, 0.0, 0.5], [0.5, 0.0, 0.5], [0.5, 1.0, 0.5], [-0.5, 1.0, 0.5],
]
_CUBE_TRIS = [
    [0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6],
    [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2],
    [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0],
]


class GlbMergeTest(unittest.TestCase):
    def test_inspect_and_reject_draco_meshopt(self):
        raw = _make_glb([{"name": "box", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS, "scale": [2.0, 3.0, 1.0]}], node_hierarchy=True)
        info = G.inspect_glb(raw)
        self.assertEqual(info["size"], [2.0, 3.0, 1.0])
        self.assertEqual(info["min"], [-1.0, 2.0, -0.5])
        self.assertEqual((info["verts"], info["tris"]), (8, 12))

        for ext in ("KHR_draco_mesh_compression", "EXT_meshopt_compression"):
            bad = _make_glb([{"name": "box", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS}], extensions=[ext])
            with self.assertRaises(G.GlbError):
                G.unwrap_glb(bad)

    def test_extract_single_glb(self):
        pack_raw = _make_glb([
            {"name": "buffalo", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS},
            {"name": "duck", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS},
            {"name": "egret", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS},
        ])
        pack_gz = gzip.compress(pack_raw, mtime=0)
        one = G.extract_single_glb(pack_gz, "duck")
        j, _ = read_glb(one)
        self.assertEqual([n["name"] for n in j["nodes"]], ["duck"])
        with self.assertRaises(G.GlbError):
            G.extract_single_glb(pack_gz, "missing")

    def test_splice_multi_asset_pack_with_transforms(self):
        pack_raw = _make_glb([
            {"name": "buffalo", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS},
            {"name": "duck", "verts": [[0, 0, 0], [0.4, 0, 0], [0, 0.5, 0]], "tris": [[0, 1, 2]]},
            {"name": "egret", "verts": [[0, 0, 0], [0.2, 0, 0], [0, 1.0, 0]], "tris": [[0, 1, 2]]},
        ])
        pack_gz = gzip.compress(pack_raw, mtime=0)
        # Replacement has offset Y=+5, two child meshes in hierarchy, no normals, no COLOR_0, no material
        upload_verts = [[v[0] + 3.0, v[1] + 5.0, v[2] - 2.0] for v in _CUBE_VERTS]
        upload = _make_glb(
            [
                {"name": "partA", "verts": upload_verts, "tris": _CUBE_TRIS},
                {"name": "partB", "verts": [[x + 0.5, y, z] for x, y, z in upload_verts], "tris": _CUBE_TRIS},
            ],
            include_normals=False,
            color_mode=None,
            node_hierarchy=True,
        )
        out_gz, stats = G.normalize_and_merge_into_pack(
            pack_gz,
            "buffalo",
            upload,
            {"rotate_y": 90, "target_height": 2.0, "center_xz": True, "snap_ground": True},
        )
        self.assertEqual(stats["size"][1], 2.0)
        self.assertEqual(stats["min"][1], 0.0)
        self.assertEqual((stats["verts"], stats["tris"]), (16, 24))
        self.assertTrue(stats["pbr"])

        merged_raw = gzip.decompress(out_gz)
        j, bin_data = read_glb(merged_raw)
        root_names = [j["nodes"][i]["name"] for i in j["scenes"][0]["nodes"]]
        self.assertEqual(sorted(root_names), ["buffalo", "duck", "egret"])
        # Siblings untouched
        duck_node = next(n for n in j["nodes"] if n["name"] == "duck")
        duck_prim = j["meshes"][duck_node["mesh"]]["primitives"][0]
        self.assertEqual(j["accessors"][duck_prim["attributes"]["POSITION"]]["count"], 3)
        # Replaced node flattened onto single node with generated normals + default PBR material
        buf_node = next(n for n in j["nodes"] if n["name"] == "buffalo")
        buf_prims = j["meshes"][buf_node["mesh"]]["primitives"]
        self.assertEqual(len(buf_prims), 2)
        self.assertIn("NORMAL", buf_prims[0]["attributes"])
        self.assertIn("material", buf_prims[0])
        pos = G._accessor_float(j, bin_data, buf_prims[0]["attributes"]["POSITION"])
        self.assertAlmostEqual(float(pos[:, 1].min()), 0.0, places=4)
        self.assertAlmostEqual(float(pos[:, 1].max()), 2.0, places=4)

    def test_negative_det_winding_and_single_asset_pack(self):
        pack_gz = gzip.compress(_make_glb([{"name": "lma_test", "verts": _CUBE_VERTS, "tris": _CUBE_TRIS}]), mtime=0)
        tri_upload = _make_glb(
            [{"name": "m", "verts": [[0, 0, 0], [1, 0, 0], [0, 1, 0]], "tris": [[0, 1, 2]], "scale": [-1.0, 1.0, 1.0]}],
            color_mode="rgb",
        )
        out_gz, stats = G.normalize_and_merge_into_pack(pack_gz, "lma_test", tri_upload, {"snap_ground": True})
        j, _ = read_glb(gzip.decompress(out_gz))
        self.assertEqual([n["name"] for n in j["nodes"]], ["lma_test"])
        prim = j["meshes"][0]["primitives"][0]
        idx = G._accessor_array(j, read_glb(gzip.decompress(out_gz))[1], prim["indices"]).reshape(-1).tolist()
        # Winding flipped from [0, 1, 2] to [0, 2, 1] because det < 0
        self.assertEqual(idx, [0, 2, 1])
        self.assertEqual(stats["tint"], [])


if __name__ == "__main__":
    unittest.main()
