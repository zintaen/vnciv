"""Pure-Python single-asset GLB inspection, normalization, extraction, and pack-splicing for the local asset manager.

Allows `pipeline/devapi.py` to export any single asset from a multi-asset kit pack as an uncompressed `.glb` for Blender,
and to normalize + replace a single asset inside its `.glb.gz` pack without disturbing sibling nodes in the same pack.
Reuses `tools.glbsplit` (`read_glb`, `subset`, `gz`) so buffer-view strides and `KHR_mesh_quantization` stay intact.
"""
from __future__ import annotations

import io
import json
import math
import struct
import zlib
from pathlib import Path
import sys

try:
    import numpy as np
except ImportError:  # (a computer without it opens HQ and the asset manager; only a model cannot be put in)
    np = None

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools.glbsplit import gz, read_glb, subset  # noqa: E402

BYTE, UBYTE, SHORT, USHORT, UINT, FLOAT = 5120, 5121, 5122, 5123, 5125, 5126
_DTYPE = np and {
    BYTE: np.dtype("<i1"),
    UBYTE: np.dtype("<u1"),
    SHORT: np.dtype("<i2"),
    USHORT: np.dtype("<u2"),
    UINT: np.dtype("<u4"),
    FLOAT: np.dtype("<f4"),
}
_NORM_DIV = {BYTE: 127.0, UBYTE: 255.0, SHORT: 32767.0, USHORT: 65535.0}
_COMP_COUNT = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}
_FORBIDDEN_EXTS = {
    "KHR_draco_mesh_compression": "Draco",
    "EXT_meshopt_compression": "Meshopt",
}


class GlbError(ValueError):
    """Invalid or unsupported GLB uploaded to the asset manager."""


def _gunzip_capped(data: bytes, cap: int = 256 << 20) -> bytes:
    dec = zlib.decompressobj(16 + zlib.MAX_WBITS)
    out = dec.decompress(data, cap)
    if dec.unconsumed_tail:
        raise GlbError("Tệp .glb.gz sau khi giải nén vượt quá giới hạn 256 MiB")
    return out


def unwrap_glb(data: bytes) -> bytes:
    """Return uncompressed GLB bytes from raw `.glb` or `.glb.gz`, rejecting Draco/Meshopt and malformed containers."""
    if np is None:
        raise GlbError("Máy này thiếu thư viện numpy. Nhắn trợ lý: “cài numpy cho python3”")
    if not isinstance(data, (bytes, bytearray)) or len(data) < 20:
        raise GlbError("Tệp không phải GLB hợp lệ (quá ngắn)")
    raw = bytes(data)
    if raw[:2] == b"\x1f\x8b":
        try:
            raw = _gunzip_capped(raw)
        except zlib.error as exc:
            raise GlbError(f"Không giải nén được tệp gzip: {exc}") from exc
    if raw[:4] != b"glTF" or len(raw) < 20:
        raise GlbError("Tệp không phải GLB hợp lệ (thiếu header glTF)")
    version, total_len = struct.unpack_from("<II", raw, 4)
    if version != 2 or total_len > len(raw):
        raise GlbError("Tệp GLB không đúng phiên bản glTF 2.0 hoặc bị cắt cụt")
    chunk_len, chunk_type = struct.unpack_from("<II", raw, 12)
    if chunk_type != 0x4E4F534A or 20 + chunk_len > len(raw):
        raise GlbError("GLB thiếu chunk JSON hợp lệ")
    try:
        j = json.loads(raw[20:20 + chunk_len])
    except json.JSONDecodeError as exc:
        raise GlbError(f"Chunk JSON trong GLB bị lỗi: {exc}") from exc
    used = set(j.get("extensionsUsed") or []) | set(j.get("extensionsRequired") or [])
    for ext, label in _FORBIDDEN_EXTS.items():
        if ext in used:
            raise GlbError(
                f"GLB dùng nén {label} ({ext}); CSP của vnciv không cho phép decoder WebAssembly — "
                "hãy xuất GLB thường (tắt Draco/Meshopt trong Blender)."
            )
    return raw


def _pack_glb(j: dict, bin_data: bytes) -> bytes:
    js = json.dumps(j, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    js += b" " * (-len(js) % 4)
    bin_bytes = bytes(bin_data) + b"\x00" * (-len(bin_data) % 4)
    total = 12 + 8 + len(js) + (8 + len(bin_bytes) if bin_bytes else 0)
    out = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js
    if bin_bytes:
        out += struct.pack("<II", len(bin_bytes), 0x004E4942) + bin_bytes
    return out


def _accessor_array(j: dict, bin_data: bytes, idx: int) -> np.ndarray:
    acc = j["accessors"][idx]
    ct = acc["componentType"]
    dtype = _DTYPE.get(ct)
    if dtype is None:
        raise GlbError(f"componentType không hỗ trợ: {ct}")
    comps = _COMP_COUNT[acc["type"]]
    count = int(acc["count"])
    if "bufferView" in acc:
        bv = j["bufferViews"][acc["bufferView"]]
        base_off = int(bv.get("byteOffset", 0)) + int(acc.get("byteOffset", 0))
        elem_bytes = dtype.itemsize * comps
        stride = int(bv.get("byteStride") or elem_bytes)
        if stride == elem_bytes:
            arr = np.frombuffer(bin_data, dtype=dtype, count=count * comps, offset=base_off).reshape(count, comps).copy()
        else:
            raw = np.frombuffer(bin_data, dtype=np.uint8, count=(count - 1) * stride + elem_bytes if count else 0, offset=base_off)
            arr = np.empty((count, comps), dtype=dtype)
            for k in range(count):
                arr[k] = np.frombuffer(raw[k * stride:k * stride + elem_bytes].tobytes(), dtype=dtype)
    else:
        arr = np.zeros((count, comps), dtype=dtype)

    if acc.get("sparse"):
        sp = acc["sparse"]
        sc = int(sp["count"])
        iv = j["bufferViews"][sp["indices"]["bufferView"]]
        ioff = int(iv.get("byteOffset", 0)) + int(sp["indices"].get("byteOffset", 0))
        idtype = _DTYPE[sp["indices"]["componentType"]]
        s_idx = np.frombuffer(bin_data, dtype=idtype, count=sc, offset=ioff)
        vv = j["bufferViews"][sp["values"]["bufferView"]]
        voff = int(vv.get("byteOffset", 0)) + int(sp["values"].get("byteOffset", 0))
        s_val = np.frombuffer(bin_data, dtype=dtype, count=sc * comps, offset=voff).reshape(sc, comps)
        arr[s_idx] = s_val

    if acc.get("normalized") and ct in _NORM_DIV:
        arr = arr.astype(np.float64) / _NORM_DIV[ct]
        if ct in (BYTE, SHORT):
            arr = np.maximum(arr, -1.0)
        return arr
    return arr.astype(np.float64 if ct == FLOAT else np.int64 if ct != FLOAT else np.float64)


def _accessor_float(j: dict, bin_data: bytes, idx: int) -> np.ndarray:
    acc = j["accessors"][idx]
    arr = _accessor_array(j, bin_data, idx)
    return arr.astype(np.float64)


def _node_local_matrix(node: dict) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
    m = np.eye(4, dtype=np.float64)
    if "scale" in node:
        sx, sy, sz = node["scale"]
        m = np.diag([sx, sy, sz, 1.0]) @ m
    if "rotation" in node:
        qx, qy, qz, qw = node["rotation"]
        xx, yy, zz = qx * qx, qy * qy, qz * qz
        xy, xz, yz = qx * qy, qx * qz, qy * qz
        wx, wy, wz = qw * qx, qw * qy, qw * qz
        r = np.array([
            [1.0 - 2.0 * (yy + zz), 2.0 * (xy - wz), 2.0 * (xz + wy), 0.0],
            [2.0 * (xy + wz), 1.0 - 2.0 * (xx + zz), 2.0 * (yz - wx), 0.0],
            [2.0 * (xz - wy), 2.0 * (yz + wx), 1.0 - 2.0 * (xx + yy), 0.0],
            [0.0, 0.0, 0.0, 1.0],
        ], dtype=np.float64)
        m = r @ m
    if "translation" in node:
        tx, ty, tz = node["translation"]
        t = np.eye(4, dtype=np.float64)
        t[:3, 3] = [tx, ty, tz]
        m = t @ m
    return m


def _scene_mesh_instances(j: dict) -> list[tuple[int, np.ndarray]]:
    nodes = j.get("nodes") or []
    scenes = j.get("scenes") or []
    if not nodes or not scenes:
        return []
    roots = scenes[j.get("scene", 0)].get("nodes") or []
    out: list[tuple[int, np.ndarray]] = []

    def walk(ni: int, parent_m: np.ndarray):
        node = nodes[ni]
        world_m = parent_m @ _node_local_matrix(node)
        if "mesh" in node:
            out.append((ni, world_m))
        for ch in node.get("children") or []:
            walk(ch, world_m)

    eye = np.eye(4, dtype=np.float64)
    for r in roots:
        walk(r, eye)
    return out


def _tri_indices(j: dict, bin_data: bytes, prim: dict, n_verts: int) -> np.ndarray:
    mode = prim.get("mode", 4)
    if "indices" in prim:
        raw_idx = _accessor_array(j, bin_data, prim["indices"]).reshape(-1).astype(np.uint32)
    else:
        raw_idx = np.arange(n_verts, dtype=np.uint32)
    if mode == 4:
        usable = (len(raw_idx) // 3) * 3
        return raw_idx[:usable].reshape(-1, 3)
    if mode == 5:  # TRIANGLE_STRIP
        tris = []
        for i in range(len(raw_idx) - 2):
            a, b, c = int(raw_idx[i]), int(raw_idx[i + 1]), int(raw_idx[i + 2])
            if a == b or b == c or a == c:
                continue
            tris.append((a, b, c) if i % 2 == 0 else (a, c, b))
        return np.array(tris, dtype=np.uint32) if tris else np.zeros((0, 3), dtype=np.uint32)
    if mode == 6:  # TRIANGLE_FAN
        if len(raw_idx) < 3:
            return np.zeros((0, 3), dtype=np.uint32)
        root = int(raw_idx[0])
        tris = [(root, int(raw_idx[i]), int(raw_idx[i + 1])) for i in range(1, len(raw_idx) - 1)]
        return np.array(tris, dtype=np.uint32)
    raise GlbError(f"Primitive mode {mode} không phải lưới tam giác")


def inspect_glb(data: bytes) -> dict:
    """Inspect a raw or gzipped GLB and return world-space bounds, vertex/triangle counts, and material metadata."""
    raw = unwrap_glb(data)
    j, bin_data = read_glb(raw)
    instances = _scene_mesh_instances(j)
    if not instances:
        raise GlbError("GLB không có lưới 3D nào trong scene mặc định")

    lo = np.array([math.inf, math.inf, math.inf], dtype=np.float64)
    hi = np.array([-math.inf, -math.inf, -math.inf], dtype=np.float64)
    total_verts = 0
    total_tris = 0
    prim_count = 0
    has_color0 = False
    has_rm = False
    has_materials = bool(j.get("materials"))

    for ni, world_m in instances:
        mesh = j["meshes"][j["nodes"][ni]["mesh"]]
        for prim in mesh.get("primitives") or []:
            attrs = prim.get("attributes") or {}
            if "POSITION" not in attrs:
                continue
            pos = _accessor_float(j, bin_data, attrs["POSITION"])
            if len(pos) == 0:
                continue
            ones = np.ones((len(pos), 1), dtype=np.float64)
            wpos = (np.hstack([pos, ones]) @ world_m.T)[:, :3]
            lo = np.minimum(lo, wpos.min(axis=0))
            hi = np.maximum(hi, wpos.max(axis=0))
            tris = _tri_indices(j, bin_data, prim, len(pos))
            total_verts += int(len(pos))
            total_tris += int(len(tris))
            prim_count += 1
            has_color0 |= "COLOR_0" in attrs
            has_rm |= "_RM" in attrs
            if prim.get("material") is not None:
                has_materials = True

    if prim_count == 0 or not np.all(np.isfinite(lo)):
        raise GlbError("GLB không có dữ liệu đỉnh POSITION hợp lệ")

    size = hi - lo
    scenes = j.get("scenes") or [{}]
    root_ids = scenes[j.get("scene", 0)].get("nodes") or []
    nodes = j.get("nodes") or []
    return {
        "size": [round(float(x), 3) for x in size],
        "min": [round(float(x), 3) for x in lo],
        "max": [round(float(x), 3) for x in hi],
        "verts": total_verts,
        "tris": total_tris,
        "primitives": prim_count,
        "mesh_nodes": len(instances),
        "nodes": [nodes[i].get("name", f"node_{i}") for i in root_ids],
        "has_materials": has_materials,
        "has_textures": bool(j.get("textures") or j.get("images")),
        "has_color0": has_color0,
        "has_rm": has_rm,
        "extensions": list(j.get("extensionsUsed") or []),
    }


def extract_single_glb(pack_glb_gz: bytes, target_name: str) -> bytes:
    """Extract a single named top-level asset from a kit `.glb.gz` as uncompressed `.glb` bytes."""
    raw = unwrap_glb(pack_glb_gz)
    j, _ = read_glb(raw)
    sc = (j.get("scenes") or [{}])[j.get("scene", 0)]
    root_names = {j["nodes"][i].get("name") for i in sc.get("nodes") or []}
    if target_name not in root_names:
        raise GlbError(f"Không tìm thấy mô hình '{target_name}' trong gói")
    return subset(raw, lambda n: n.get("name") == target_name, anims=False)


def _compute_vertex_normals(pos: np.ndarray, tris: np.ndarray) -> np.ndarray:
    vn = np.zeros_like(pos, dtype=np.float64)
    if len(tris):
        p0, p1, p2 = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
        fn = np.cross(p1 - p0, p2 - p0)
        np.add.at(vn, tris[:, 0], fn)
        np.add.at(vn, tris[:, 1], fn)
        np.add.at(vn, tris[:, 2], fn)
    lens = np.linalg.norm(vn, axis=1, keepdims=True)
    bad = lens[:, 0] < 1e-12
    lens[bad] = 1.0
    vn = vn / lens
    vn[bad] = np.array([0.0, 1.0, 0.0], dtype=np.float64)
    return vn


def _copy_image_or_view(
    src_j: dict,
    src_bin: bytes,
    src_bv_map: dict[int, int],
    dst_bvs: list[dict],
    dst_bin: bytearray,
    bv_idx: int,
) -> int:
    if bv_idx in src_bv_map:
        return src_bv_map[bv_idx]
    v = dict(src_j["bufferViews"][bv_idx])
    off = int(v.get("byteOffset", 0))
    ln = int(v["byteLength"])
    dst_bin.extend(b"\x00" * (-len(dst_bin) % 8))
    v["buffer"] = 0
    v["byteOffset"] = len(dst_bin)
    dst_bin.extend(src_bin[off:off + ln])
    new_idx = len(dst_bvs)
    dst_bvs.append(v)
    src_bv_map[bv_idx] = new_idx
    return new_idx


def _remap_material_tree(obj, tex_fn):
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if k.endswith("Texture") and isinstance(v, dict) and "index" in v:
                out[k] = {**v, "index": tex_fn(v["index"])}
            else:
                out[k] = _remap_material_tree(v, tex_fn)
        return out
    if isinstance(obj, list):
        return [_remap_material_tree(v, tex_fn) for v in obj]
    return obj


def _append_raw_attr(dst_bvs: list[dict], dst_accs: list[dict], dst_bin: bytearray, arr: np.ndarray, acc_type: str, ct: int, normalized: bool = False, bounds: bool = False) -> int:
    dtype = _DTYPE[ct]
    data = np.ascontiguousarray(arr, dtype=dtype)
    dst_bin.extend(b"\x00" * (-len(dst_bin) % 8))
    bv_idx = len(dst_bvs)
    dst_bvs.append({"buffer": 0, "byteOffset": len(dst_bin), "byteLength": data.nbytes, "target": 34962})
    dst_bin.extend(data.tobytes())
    acc = {"bufferView": bv_idx, "componentType": ct, "count": int(arr.shape[0]), "type": acc_type}
    if normalized:
        acc["normalized"] = True
    if bounds and len(arr):
        acc["min"] = [float(x) for x in data.min(axis=0)]
        acc["max"] = [float(x) for x in data.max(axis=0)]
    dst_accs.append(acc)
    return len(dst_accs) - 1


def _append_indices(dst_bvs: list[dict], dst_accs: list[dict], dst_bin: bytearray, tris: np.ndarray) -> int:
    flat = tris.reshape(-1)
    big = bool(len(flat) and flat.max() > 65535)
    ct = UINT if big else USHORT
    data = np.ascontiguousarray(flat, dtype=_DTYPE[ct])
    dst_bin.extend(b"\x00" * (-len(dst_bin) % 8))
    bv_idx = len(dst_bvs)
    dst_bvs.append({"buffer": 0, "byteOffset": len(dst_bin), "byteLength": data.nbytes, "target": 34963})
    dst_bin.extend(data.tobytes())
    dst_accs.append({"bufferView": bv_idx, "componentType": ct, "count": int(len(flat)), "type": "SCALAR"})
    return len(dst_accs) - 1


def _compute_post_matrix(lo0: np.ndarray, hi0: np.ndarray, opts: dict | None = None) -> tuple[np.ndarray, np.ndarray]:
    """Compute user scale/rotation + snap/center helpers without touching vertex buffers."""
    opts = opts or {}
    rotate_y = float(opts.get("rotate_y") or 0.0)
    scale = float(opts.get("scale") if opts.get("scale") is not None else 1.0)
    target_height = float(opts.get("target_height") or 0.0)
    if not (0.001 <= scale <= 1000.0):
        raise GlbError("Tỉ lệ scale phải nằm trong khoảng 0.001 … 1000")
    if target_height < 0.0 or target_height > 5000.0:
        raise GlbError("Chiều cao mục tiêu không hợp lệ")
    raw_dy = float(hi0[1] - lo0[1])
    eff_scale = (target_height / max(raw_dy, 1e-4)) if target_height > 0.0 else scale

    piv = np.array([(lo0[0] + hi0[0]) * 0.5, lo0[1], (lo0[2] + hi0[2]) * 0.5], dtype=np.float64)
    rad = math.radians(rotate_y)
    c_y, s_y = math.cos(rad), math.sin(rad)
    rs3 = np.array([
        [c_y * eff_scale, 0.0, s_y * eff_scale],
        [0.0, eff_scale, 0.0],
        [-s_y * eff_scale, 0.0, c_y * eff_scale],
    ], dtype=np.float64)
    m_user = np.eye(4, dtype=np.float64)
    if abs(rotate_y) > 1e-9 or abs(eff_scale - 1.0) > 1e-9:
        t_back = np.eye(4, dtype=np.float64)
        t_back[:3, 3] = piv
        t_piv = np.eye(4, dtype=np.float64)
        t_piv[:3, 3] = -piv
        m_rs = np.eye(4, dtype=np.float64)
        m_rs[:3, :3] = rs3
        m_user = t_back @ m_rs @ t_piv
    return m_user, np.array([eff_scale], dtype=np.float64)


def _image_dim(blob: bytes) -> tuple[int, int]:
    if len(blob) >= 24 and blob[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack_from(">II", blob, 16)
        return int(w), int(h)
    try:
        from PIL import Image
        with Image.open(io.BytesIO(blob)) as im:
            return int(im.width), int(im.height)
    except Exception:
        return 0, 0


def validate_upload_glb(upload_bytes: bytes, old_rec: dict | None = None, opts: dict | None = None) -> dict:
    """Inspect a raw or gzipped upload GLB against vnciv budgets/rules without modifying pack files."""
    opts = opts or {}
    checks: list[dict] = []
    file_bytes = len(upload_bytes or b"")
    cap_bytes = 25 << 20
    if file_bytes > cap_bytes:
        checks.append({"id": "size_cap", "level": "error", "label": "Giới hạn Cloudflare 25 MiB",
                       "detail": f"{file_bytes / (1024 * 1024):.2f} MB vượt 25 MB"})
    else:
        checks.append({"id": "size_cap", "level": "ok", "label": "Giới hạn Cloudflare 25 MiB",
                       "detail": f"{file_bytes / 1024:.1f} kB"})

    try:
        raw = unwrap_glb(upload_bytes)
        j, bin_data = read_glb(raw)
    except GlbError as exc:
        checks.append({"id": "gltf_valid", "level": "error", "label": "Định dạng glTF 2.0 / không nén", "detail": str(exc)})
        return {"ok": False, "stats": {"file_bytes": file_bytes}, "checks": checks}

    checks.append({"id": "gltf_valid", "level": "ok", "label": "Định dạng glTF 2.0 / không nén", "detail": "Hợp lệ, không Draco/Meshopt"})

    instances = _scene_mesh_instances(j)
    raw_prims = []
    lo0 = np.array([math.inf, math.inf, math.inf], dtype=np.float64)
    hi0 = np.array([-math.inf, -math.inf, -math.inf], dtype=np.float64)
    non_finite = 0
    missing_normals = False
    missing_uvs_tex = False
    total_verts = 0
    total_tris = 0

    for ni, world_m in instances:
        mesh = j["meshes"][j["nodes"][ni]["mesh"]]
        for prim in mesh.get("primitives") or []:
            attrs = prim.get("attributes") or {}
            if "POSITION" not in attrs:
                continue
            pos = _accessor_float(j, bin_data, attrs["POSITION"])
            if len(pos) == 0:
                continue
            tris = _tri_indices(j, bin_data, prim, len(pos))
            if len(tris) == 0:
                continue
            wpos = (np.hstack([pos, np.ones((len(pos), 1), dtype=np.float64)]) @ world_m.T)[:, :3]
            bad = int(len(wpos) - np.isfinite(wpos).all(axis=1).sum())
            non_finite += bad
            if bad == 0:
                lo0 = np.minimum(lo0, wpos.min(axis=0))
                hi0 = np.maximum(hi0, wpos.max(axis=0))
            if "NORMAL" not in attrs:
                missing_normals = True
            if prim.get("material") is not None and "TEXCOORD_0" not in attrs:
                mat_def = (j.get("materials") or [])[int(prim["material"])]
                pbr_def = mat_def.get("pbrMetallicRoughness") or {}
                if pbr_def.get("baseColorTexture") or pbr_def.get("metallicRoughnessTexture") or mat_def.get("normalTexture"):
                    missing_uvs_tex = True
            total_verts += int(len(pos))
            total_tris += int(len(tris))
            raw_prims.append((prim, world_m, pos, tris))

    if non_finite > 0 or not raw_prims or not np.all(np.isfinite(lo0)) or float(np.max(hi0 - lo0)) < 1e-5:
        detail = f"{non_finite} đỉnh NaN/Infinity" if non_finite > 0 else "Không có lưới 3D hợp lệ hoặc kích thước bằng 0"
        checks.append({"id": "geometry", "level": "error", "label": "Hình học hữu hạn & hợp lệ", "detail": detail})
        return {"ok": False, "stats": {"file_bytes": file_bytes, "verts": total_verts, "tris": total_tris, "non_finite": non_finite}, "checks": checks}

    m_user, _ = _compute_post_matrix(lo0, hi0, opts)
    lo1 = np.array([math.inf, math.inf, math.inf], dtype=np.float64)
    hi1 = np.array([-math.inf, -math.inf, -math.inf], dtype=np.float64)
    for _, world_m, pos, _ in raw_prims:
        m_tot = m_user @ world_m
        tpos = (np.hstack([pos, np.ones((len(pos), 1), dtype=np.float64)]) @ m_tot.T)[:, :3]
        lo1 = np.minimum(lo1, tpos.min(axis=0))
        hi1 = np.maximum(hi1, tpos.max(axis=0))

    shift = np.zeros(3, dtype=np.float64)
    if opts.get("center_xz", False):
        shift[0] = -(lo1[0] + hi1[0]) * 0.5
        shift[2] = -(lo1[2] + hi1[2]) * 0.5
    if opts.get("snap_ground", False):
        shift[1] = -lo1[1]
    lo = lo1 + shift
    hi = hi1 + shift
    size = [round(float(x), 2) for x in (hi - lo)]
    min_pt = [round(float(x), 3) for x in lo]

    checks.append({"id": "geometry", "level": "ok", "label": "Hình học hữu hạn & hợp lệ",
                   "detail": f"{total_verts} đỉnh · {total_tris} tam giác"})

    if missing_normals or missing_uvs_tex:
        parts = []
        if missing_normals:
            parts.append("thiếu NORMAL (sẽ tự tính)")
        if missing_uvs_tex:
            parts.append("có texture nhưng thiếu UV")
        checks.append({"id": "attrs", "level": "warn", "label": "Thuộc tính NORMAL & UV", "detail": "; ".join(parts)})
    else:
        checks.append({"id": "attrs", "level": "ok", "label": "Thuộc tính NORMAL & UV", "detail": "Đầy đủ"})

    max_tex_dim = 0
    for im in j.get("images") or []:
        if "bufferView" in im:
            bv = j["bufferViews"][int(im["bufferView"])]
            off = int(bv.get("byteOffset", 0))
            w, h = _image_dim(bin_data[off:off + int(bv["byteLength"])])
            max_tex_dim = max(max_tex_dim, w, h)
    if max_tex_dim > 2048:
        checks.append({"id": "tex_dim", "level": "warn", "label": "Độ phân giải texture (<= 2048 px)", "detail": f"{max_tex_dim} px vượt 2048 px"})
    else:
        checks.append({"id": "tex_dim", "level": "ok", "label": "Độ phân giải texture (<= 2048 px)", "detail": f"{max_tex_dim} px" if max_tex_dim else "Không dùng texture nhúng"})

    min_rough = None
    for mat in j.get("materials") or []:
        rf = (mat.get("pbrMetallicRoughness") or {}).get("roughnessFactor")
        if rf is not None:
            rval = float(rf)
            min_rough = rval if min_rough is None else min(min_rough, rval)
    if min_rough is not None and min_rough < 0.14:
        checks.append({"id": "roughness", "level": "warn", "label": "Sàn roughness (>= 0.14)", "detail": f"Thấp ({min_rough:.2f}), dễ loé bloom"})
    else:
        checks.append({"id": "roughness", "level": "ok", "label": "Sàn roughness (>= 0.14)",
                       "detail": f"min {min_rough:.2f}" if min_rough is not None else "Mặc định PBR"})

    if abs(min_pt[1]) > 0.03:
        checks.append({"id": "ground", "level": "warn", "label": "Đáy sát mặt đất (minY ≈ 0)", "detail": f"minY = {min_pt[1]} m"})
    else:
        checks.append({"id": "ground", "level": "ok", "label": "Đáy sát mặt đất (minY ≈ 0)", "detail": f"minY = {min_pt[1]} m"})

    old_h = float((old_rec or {}).get("size", [0, 0, 0])[1] or 0)
    if old_h > 0:
        ratio = size[1] / old_h
        if ratio < 0.25 or ratio > 4.0:
            checks.append({"id": "scale_ratio", "level": "warn", "label": "Tỉ lệ chiều cao so với gốc",
                           "detail": f"{size[1]} m / {old_h} m ({ratio:.2f}x)"})
        else:
            checks.append({"id": "scale_ratio", "level": "ok", "label": "Tỉ lệ chiều cao so với gốc",
                           "detail": f"{size[1]} m ({ratio:.2f}x gốc)"})

    old_tris = int((old_rec or {}).get("tris") or 0)
    if total_tris > 25000 or (old_tris > 0 and total_tris > old_tris * 5 and total_tris > 4000):
        checks.append({"id": "tris", "level": "warn", "label": "Ngân sách tam giác",
                       "detail": f"{total_tris} tris (gốc {old_tris})"})
    else:
        checks.append({"id": "tris", "level": "ok", "label": "Ngân sách tam giác", "detail": f"{total_tris} tris"})

    return {
        "ok": not any(c["level"] == "error" for c in checks),
        "stats": {
            "file_bytes": file_bytes,
            "size": size,
            "min": min_pt,
            "verts": total_verts,
            "tris": total_tris,
            "max_tex_dim": max_tex_dim,
            "min_roughness": min_rough,
        },
        "checks": checks,
    }


def _build_single_asset_glb(target_name: str, upload_bytes: bytes, opts: dict | None = None) -> tuple[bytes, dict]:
    opts = opts or {}
    center_xz = bool(opts.get("center_xz", False))
    snap_ground = bool(opts.get("snap_ground", False))

    raw = unwrap_glb(upload_bytes)
    j, bin_data = read_glb(raw)
    instances = _scene_mesh_instances(j)
    if not instances:
        raise GlbError("GLB tải lên không có lưới 3D nào")

    # First pass: collect primitives in world space to measure raw AABB
    raw_prims = []
    lo0 = np.array([math.inf, math.inf, math.inf], dtype=np.float64)
    hi0 = np.array([-math.inf, -math.inf, -math.inf], dtype=np.float64)
    for ni, world_m in instances:
        mesh = j["meshes"][j["nodes"][ni]["mesh"]]
        for prim in mesh.get("primitives") or []:
            attrs = prim.get("attributes") or {}
            if "POSITION" not in attrs:
                continue
            pos = _accessor_float(j, bin_data, attrs["POSITION"])
            if len(pos) == 0:
                continue
            tris = _tri_indices(j, bin_data, prim, len(pos))
            if len(tris) == 0:
                continue
            wpos = (np.hstack([pos, np.ones((len(pos), 1), dtype=np.float64)]) @ world_m.T)[:, :3]
            if not np.all(np.isfinite(wpos)):
                raise GlbError("Mô hình chứa đỉnh NaN/Infinity không hợp lệ")
            lo0 = np.minimum(lo0, wpos.min(axis=0))
            hi0 = np.maximum(hi0, wpos.max(axis=0))
            raw_prims.append((prim, world_m, pos, tris))

    if not raw_prims or not np.all(np.isfinite(lo0)):
        raise GlbError("GLB tải lên không có tam giác hợp lệ")
    if float(np.max(hi0 - lo0)) < 1e-5:
        raise GlbError("Kích thước mô hình bằng 0")

    m_user, _ = _compute_post_matrix(lo0, hi0, opts)

    # Second pass: compute transformed AABB for center_xz / snap_ground shift
    lo1 = np.array([math.inf, math.inf, math.inf], dtype=np.float64)
    hi1 = np.array([-math.inf, -math.inf, -math.inf], dtype=np.float64)
    for _, world_m, pos, _ in raw_prims:
        m_tot = m_user @ world_m
        tpos = (np.hstack([pos, np.ones((len(pos), 1), dtype=np.float64)]) @ m_tot.T)[:, :3]
        if not np.all(np.isfinite(tpos)):
            raise GlbError("Mô hình chứa đỉnh NaN/Infinity không hợp lệ")
        lo1 = np.minimum(lo1, tpos.min(axis=0))
        hi1 = np.maximum(hi1, tpos.max(axis=0))
    if float(np.max(hi1 - lo1)) < 1e-5:
        raise GlbError("Kích thước mô hình bằng 0")

    shift = np.zeros(3, dtype=np.float64)
    if center_xz:
        shift[0] = -(lo1[0] + hi1[0]) * 0.5
        shift[2] = -(lo1[2] + hi1[2]) * 0.5
    if snap_ground:
        shift[1] = -lo1[1]
    t_shift = np.eye(4, dtype=np.float64)
    t_shift[:3, 3] = shift
    m_post = t_shift @ m_user

    # Third pass: emit single-node GLB with all primitives flattened onto node `target_name`
    dst_bvs: list[dict] = []
    dst_accs: list[dict] = []
    dst_mats: list[dict] = []
    dst_texs: list[dict] = []
    dst_imgs: list[dict] = []
    dst_samps: list[dict] = []
    dst_bin = bytearray()
    bv_map: dict[int, int] = {}
    mat_map: dict[int, int] = {}
    tex_map: dict[int, int] = {}
    img_map: dict[int, int] = {}
    samp_map: dict[int, int] = {}

    def get_samp(si: int) -> int:
        if si not in samp_map:
            samp_map[si] = len(dst_samps)
            dst_samps.append(dict(j["samplers"][si]))
        return samp_map[si]

    def get_img(ii: int) -> int:
        if ii not in img_map:
            im = dict(j["images"][ii])
            if "bufferView" in im:
                im["bufferView"] = _copy_image_or_view(j, bin_data, bv_map, dst_bvs, dst_bin, im["bufferView"])
            img_map[ii] = len(dst_imgs)
            dst_imgs.append(im)
        return img_map[ii]

    def get_tex(ti: int) -> int:
        if ti not in tex_map:
            tx = dict(j["textures"][ti])
            if tx.get("sampler") is not None:
                tx["sampler"] = get_samp(tx["sampler"])
            if tx.get("source") is not None:
                tx["source"] = get_img(tx["source"])
            tex_map[ti] = len(dst_texs)
            dst_texs.append(tx)
        return tex_map[ti]

    def get_mat(mi: int) -> int:
        if mi not in mat_map:
            mat_map[mi] = len(dst_mats)
            dst_mats.append(_remap_material_tree(j["materials"][mi], get_tex))
        return mat_map[mi]

    default_mat_idx: int | None = None

    def get_default_mat() -> int:
        nonlocal default_mat_idx
        if default_mat_idx is None:
            default_mat_idx = len(dst_mats)
            dst_mats.append({
                "name": "default_pbr",
                "pbrMetallicRoughness": {
                    "baseColorFactor": [0.85, 0.85, 0.85, 1.0],
                    "roughnessFactor": 0.8,
                    "metallicFactor": 0.0,
                },
            })
        return default_mat_idx

    lo = np.array([math.inf, math.inf, math.inf], dtype=np.float64)
    hi = np.array([-math.inf, -math.inf, -math.inf], dtype=np.float64)
    total_verts = 0
    total_tris = 0
    has_pbr = False
    tint_codes: set[int] = set()
    out_prims: list[dict] = []

    for prim, world_m, pos, tris in raw_prims:
        attrs = prim.get("attributes") or {}
        m_tot = m_post @ world_m
        m3 = m_tot[:3, :3]
        if np.linalg.det(m3) < 0:
            tris = tris[:, [0, 2, 1]]
        try:
            n_mat = np.linalg.inv(m3).T
        except np.linalg.LinAlgError:
            n_mat = m3
        tpos = (np.hstack([pos, np.ones((len(pos), 1), dtype=np.float64)]) @ m_tot.T)[:, :3]
        lo = np.minimum(lo, tpos.min(axis=0))
        hi = np.maximum(hi, tpos.max(axis=0))

        if "NORMAL" in attrs:
            nrm_raw = _accessor_float(j, bin_data, attrs["NORMAL"]) @ n_mat.T
            nl = np.linalg.norm(nrm_raw, axis=1, keepdims=True)
            nl[nl < 1e-12] = 1.0
            nrm = nrm_raw / nl
        else:
            nrm = _compute_vertex_normals(tpos, tris)

        out_attrs: dict[str, int] = {
            "POSITION": _append_raw_attr(dst_bvs, dst_accs, dst_bin, tpos, "VEC3", FLOAT, bounds=True),
            "NORMAL": _append_raw_attr(dst_bvs, dst_accs, dst_bin, nrm, "VEC3", FLOAT),
        }

        if "TANGENT" in attrs:
            tan = _accessor_float(j, bin_data, attrs["TANGENT"])
            t3 = tan[:, :3] @ m3.T
            tl = np.linalg.norm(t3, axis=1, keepdims=True)
            tl[tl < 1e-12] = 1.0
            tan[:, :3] = t3 / tl
            out_attrs["TANGENT"] = _append_raw_attr(dst_bvs, dst_accs, dst_bin, tan, "VEC4", FLOAT)

        if "COLOR_0" in attrs:
            col = _accessor_float(j, bin_data, attrs["COLOR_0"])
            if col.shape[1] == 3:
                col = np.hstack([col, np.zeros((len(col), 1), dtype=np.float64)])
            col_u8 = np.clip(np.rint(col * 255.0), 0, 255).astype(np.uint8)
            out_attrs["COLOR_0"] = _append_raw_attr(dst_bvs, dst_accs, dst_bin, col_u8, "VEC4", UBYTE, normalized=True)
            if prim.get("material") is None:
                for q in np.unique(np.rint(col[:, 3] * 2.0)).astype(int):
                    if q in (1, 2):
                        tint_codes.add(int(q))

        for k, acc_idx in attrs.items():
            if k in ("POSITION", "NORMAL", "TANGENT", "COLOR_0"):
                continue
            src_acc = j["accessors"][acc_idx]
            arr = _accessor_array(j, bin_data, acc_idx)
            ct = src_acc["componentType"]
            norm = bool(src_acc.get("normalized"))
            if norm and ct in _NORM_DIV:
                arr = np.clip(np.rint(arr * _NORM_DIV[ct]), -128 if ct == BYTE else -32768 if ct == SHORT else 0, _NORM_DIV[ct])
            out_attrs[k] = _append_raw_attr(dst_bvs, dst_accs, dst_bin, arr, src_acc["type"], ct, normalized=norm)
            if k == "_RM":
                has_pbr = True

        idx_acc = _append_indices(dst_bvs, dst_accs, dst_bin, tris)
        gp: dict = {"attributes": out_attrs, "indices": idx_acc}
        if prim.get("material") is not None:
            gp["material"] = get_mat(int(prim["material"]))
            has_pbr = True
        elif "COLOR_0" not in attrs:
            # assets.js parsePack requires COLOR_0 on single-primitive material-less meshes; attach default PBR safely
            gp["material"] = get_default_mat()
            has_pbr = True

        out_prims.append(gp)
        total_verts += int(len(tpos))
        total_tris += int(len(tris))

    stats = {
        "size": [round(float(x), 2) for x in (hi - lo)],
        "min": [round(float(x), 3) for x in lo],
        "verts": total_verts,
        "tris": total_tris,
        "pbr": bool(has_pbr),
        "tint": sorted(tint_codes),
    }
    gl: dict = {
        "asset": {"version": "2.0", "generator": "vnciv pipeline/glb_merge.py"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{
            "name": target_name,
            "mesh": 0,
            "extras": {"size": stats["size"], "min": stats["min"], "tint": stats["tint"]},
        }],
        "meshes": [{"name": target_name, "primitives": out_prims}],
        "accessors": dst_accs,
        "bufferViews": dst_bvs,
        "buffers": [{"byteLength": len(dst_bin) + (-len(dst_bin) % 4)}],
    }
    if dst_mats:
        gl["materials"] = dst_mats
    if dst_texs:
        gl["textures"] = dst_texs
    if dst_imgs:
        gl["images"] = dst_imgs
    if dst_samps:
        gl["samplers"] = dst_samps
    exts_used = [e for e in (j.get("extensionsUsed") or []) if e not in _FORBIDDEN_EXTS and e != "KHR_mesh_quantization"]
    exts_req = [e for e in (j.get("extensionsRequired") or []) if e not in _FORBIDDEN_EXTS and e != "KHR_mesh_quantization"]
    if exts_used:
        gl["extensionsUsed"] = exts_used
    if exts_req:
        gl["extensionsRequired"] = exts_req
    return _pack_glb(gl, bytes(dst_bin)), stats


def _merge_two_glbs(a_raw: bytes, b_raw: bytes) -> bytes:
    """Merge two single-buffer GLB 2.0 files, preserving every node, mesh, material, texture, sampler, and extension."""
    ja, ba = read_glb(a_raw)
    jb, bb = read_glb(b_raw)

    bvs: list[dict] = []
    accs: list[dict] = []
    meshes: list[dict] = []
    nodes: list[dict] = []
    mats: list[dict] = []
    texs: list[dict] = []
    imgs: list[dict] = []
    samps: list[dict] = []
    roots: list[int] = []
    blob = bytearray()
    exts_used: list[str] = []
    exts_req: list[str] = []

    def add_exts(src_j: dict):
        for e in src_j.get("extensionsUsed") or []:
            if e not in exts_used:
                exts_used.append(e)
        for e in src_j.get("extensionsRequired") or []:
            if e not in exts_req:
                exts_req.append(e)

    def append_doc(src_j: dict, src_bin: bytes):
        add_exts(src_j)
        bv_map: dict[int, int] = {}
        acc_map: dict[int, int] = {}
        samp_map: dict[int, int] = {}
        img_map: dict[int, int] = {}
        tex_map: dict[int, int] = {}
        mat_map: dict[int, int] = {}
        mesh_map: dict[int, int] = {}
        node_map: dict[int, int] = {}

        def bv(i: int) -> int:
            return _copy_image_or_view(src_j, src_bin, bv_map, bvs, blob, i)

        def acc(i: int) -> int:
            if i not in acc_map:
                a = dict(src_j["accessors"][i])
                if "bufferView" in a:
                    a["bufferView"] = bv(a["bufferView"])
                if "sparse" in a:
                    sp = a["sparse"]
                    a["sparse"] = {
                        **sp,
                        "indices": {**sp["indices"], "bufferView": bv(sp["indices"]["bufferView"])},
                        "values": {**sp["values"], "bufferView": bv(sp["values"]["bufferView"])},
                    }
                acc_map[i] = len(accs)
                accs.append(a)
            return acc_map[i]

        def samp(i: int) -> int:
            if i not in samp_map:
                samp_map[i] = len(samps)
                samps.append(dict(src_j["samplers"][i]))
            return samp_map[i]

        def img(i: int) -> int:
            if i not in img_map:
                im = dict(src_j["images"][i])
                if "bufferView" in im:
                    im["bufferView"] = bv(im["bufferView"])
                img_map[i] = len(imgs)
                imgs.append(im)
            return img_map[i]

        def tex(i: int) -> int:
            if i not in tex_map:
                t = dict(src_j["textures"][i])
                if t.get("sampler") is not None:
                    t["sampler"] = samp(t["sampler"])
                if t.get("source") is not None:
                    t["source"] = img(t["source"])
                tex_map[i] = len(texs)
                texs.append(t)
            return tex_map[i]

        def mat(i: int) -> int:
            if i not in mat_map:
                mat_map[i] = len(mats)
                mats.append(_remap_material_tree(src_j["materials"][i], tex))
            return mat_map[i]

        def mesh(i: int) -> int:
            if i not in mesh_map:
                m = dict(src_j["meshes"][i])
                prims = []
                for p in m.get("primitives") or []:
                    p = dict(p)
                    p["attributes"] = {k: acc(v) for k, v in p["attributes"].items()}
                    if "indices" in p:
                        p["indices"] = acc(p["indices"])
                    if "material" in p:
                        p["material"] = mat(p["material"])
                    if "targets" in p:
                        p["targets"] = [{k: acc(v) for k, v in tg.items()} for tg in p["targets"]]
                    prims.append(p)
                m["primitives"] = prims
                mesh_map[i] = len(meshes)
                meshes.append(m)
            return mesh_map[i]

        src_nodes = src_j.get("nodes") or []
        for idx in range(len(src_nodes)):
            node_map[idx] = len(nodes)
            nodes.append(dict(src_nodes[idx]))
        for idx, n in enumerate(src_nodes):
            dst_n = nodes[node_map[idx]]
            if "children" in dst_n:
                dst_n["children"] = [node_map[c] for c in dst_n["children"]]
            if "mesh" in dst_n:
                dst_n["mesh"] = mesh(dst_n["mesh"])
        src_sc = (src_j.get("scenes") or [{}])[src_j.get("scene", 0)]
        for r in src_sc.get("nodes") or []:
            roots.append(node_map[r])

    append_doc(ja, ba)
    append_doc(jb, bb)

    out: dict = {
        "asset": {"version": "2.0", "generator": ja.get("asset", {}).get("generator", "vnciv pipeline/glb_merge.py")},
        "scene": 0,
        "scenes": [{"nodes": roots}],
        "nodes": nodes,
        "meshes": meshes,
        "accessors": accs,
        "bufferViews": bvs,
        "buffers": [{"byteLength": len(blob) + (-len(blob) % 4)}],
    }
    if exts_used:
        out["extensionsUsed"] = exts_used
    if exts_req:
        out["extensionsRequired"] = exts_req
    for k, v in (("materials", mats), ("textures", texs), ("images", imgs), ("samplers", samps)):
        if v:
            out[k] = v
    return _pack_glb(out, bytes(blob))


def normalize_and_merge_into_pack(
    pack_glb_gz: bytes,
    target_name: str,
    upload_bytes: bytes,
    opts: dict | None = None,
) -> tuple[bytes, dict]:
    """Normalize `upload_bytes` as node `target_name` and splice it into `pack_glb_gz`, keeping all sibling nodes."""
    existing_raw = unwrap_glb(pack_glb_gz)
    ej, _ = read_glb(existing_raw)
    esc = (ej.get("scenes") or [{}])[ej.get("scene", 0)]
    existing_roots = [ej["nodes"][i].get("name") for i in esc.get("nodes") or []]
    if target_name not in existing_roots:
        raise GlbError(f"Không tìm thấy '{target_name}' trong gói hiện tại")

    new_single_raw, stats = _build_single_asset_glb(target_name, upload_bytes, opts)
    siblings = [n for n in existing_roots if n != target_name]
    if not siblings:
        merged_raw = new_single_raw
    else:
        kept_raw = subset(existing_raw, lambda n: n.get("name") != target_name, anims=False)
        merged_raw = _merge_two_glbs(kept_raw, new_single_raw)
    return gz(merged_raw), stats
