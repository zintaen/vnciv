"""Blender headless batch builder & per-vehicle packager for every catalogue vehicle.

Usage:
  blender --background --python tools/blender/vehicles/build_all.py
  blender --background --python tools/blender/vehicles/build_all.py -- --workers 8
  blender --background --python tools/blender/vehicles/build_all.py -- --skip-ai --workers 8
  blender --background --python tools/blender/vehicles/build_all.py -- --pack veh_01_bicycles,veh_05_trikes --workers 8
  blender --background --python tools/blender/vehicles/build_all.py -- --ids xedap_thongnhat,car_mazda_3
  uv run python tools/blender/vehicles/build_all.py --rebuild-manifest
"""
from __future__ import annotations

import concurrent.futures as cf
import fcntl
import gzip
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.abspath(os.path.join(_HERE, "..", "..", ".."))
if os.path.dirname(_HERE) not in sys.path:
    sys.path.insert(0, os.path.dirname(_HERE))

from vehicles.catalog import BY_ID, CATALOG, PACK_ORDER, PACKS  # noqa: E402


def _has_6view_ref(vid: str) -> bool:
    refs_dir = os.path.join(_ROOT, "data", "interim", "photoreal_3d", "refs_6view", "vehicle")
    for ext in (".webp", ".png", ".jpg", ".jpeg"):
        if os.path.isfile(os.path.join(refs_dir, f"{vid}{ext}")):
            return True
    return False


def _builder_for(builder_name):
    if builder_name.startswith(("bicycle_", "moped_", "scooter_", "underbone_", "moto_")):
        from vehicles.builders_2w import build_2w
        return build_2w
    if builder_name.startswith("trike_"):
        from vehicles.builders_3w import build_3w
        return build_3w
    if builder_name == "car_monocoque":
        from vehicles.builders_cars import build_car
        return build_car
    if builder_name.startswith(("bus_", "truck_")):
        from vehicles.builders_heavy import build_heavy
        return build_heavy
    raise ValueError(f"Unknown vehicle builder: {builder_name}")


def _dispatch_pack(pack_name, specs, out_dir):
    from vehicles.core import build_pack

    def _build_one(B, sp):
        fn = _builder_for(sp["builder"])
        return fn(B, sp)

    return build_pack(pack_name, specs, _build_one, out_dir)


def _dispatch_vehicle(sp, out_dir):
    from vehicles.core import build_vehicle

    fn = _builder_for(sp["builder"])
    return build_vehicle(sp, fn, out_dir, reset_scene=True)


def _pack_results_from_vehicles(vmetas: dict[str, dict]) -> dict[str, dict]:
    by_pack: dict[str, dict[str, dict]] = {}
    for vid, vmeta in vmetas.items():
        sp = BY_ID.get(vid)
        pk = vmeta.get("pack") or (sp["pack"] if sp else "")
        if pk:
            by_pack.setdefault(pk, {})[vid] = vmeta
    out = {}
    for pk, mmap in by_pack.items():
        ids = [sp["id"] for sp in PACKS.get(pk, []) if sp["id"] in mmap] or list(mmap.keys())
        out[pk] = {
            "pack": pk,
            "layout": "per_vehicle",
            "ids": ids,
            "count": len(mmap),
            "glb_bytes": sum(int(m.get("glb_bytes") or 0) for m in mmap.values()),
            "bytes": sum(int(m.get("bytes") or 0) for m in mmap.values()),
            "vehicles": mmap,
        }
    return out


def _node_local_mat(node: dict) -> tuple[tuple[float, float, float, float], ...]:
    if "matrix" in node:
        m = node["matrix"]
        return (
            (float(m[0]), float(m[4]), float(m[8]), float(m[12])),
            (float(m[1]), float(m[5]), float(m[9]), float(m[13])),
            (float(m[2]), float(m[6]), float(m[10]), float(m[14])),
            (float(m[3]), float(m[7]), float(m[11]), float(m[15])),
        )
    sx, sy, sz = (float(c) for c in (node.get("scale") or (1.0, 1.0, 1.0)))
    x, y, z, w = (float(c) for c in (node.get("rotation") or (0.0, 0.0, 0.0, 1.0)))
    tx, ty, tz = (float(c) for c in (node.get("translation") or (0.0, 0.0, 0.0)))
    return (
        ((1.0 - 2.0 * (y * y + z * z)) * sx, 2.0 * (x * y - z * w) * sy, 2.0 * (x * z + y * w) * sz, tx),
        (2.0 * (x * y + z * w) * sx, (1.0 - 2.0 * (x * x + z * z)) * sy, 2.0 * (y * z - x * w) * sz, ty),
        (2.0 * (x * z - y * w) * sx, 2.0 * (y * z + x * w) * sy, (1.0 - 2.0 * (x * x + y * y)) * sz, tz),
        (0.0, 0.0, 0.0, 1.0),
    )


def _mat_mul4(a: tuple[tuple[float, float, float, float], ...], b: tuple[tuple[float, float, float, float], ...]) -> tuple[tuple[float, float, float, float], ...]:
    return tuple(
        tuple(sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4))
        for i in range(4)
    )


def _glb_world_bounds(raw: bytes, gltf: dict, bin_off: int) -> tuple[list[float], list[float]] | None:
    if bin_off + 8 > len(raw):
        return None
    blen, btype = struct.unpack_from("<II", raw, bin_off)
    if btype != 0x004E4942 or bin_off + 8 + blen > len(raw):
        return None
    bin_buf = memoryview(raw)[bin_off + 8 : bin_off + 8 + blen]
    nodes = gltf.get("nodes") or []
    meshes = gltf.get("meshes") or []
    bvs = gltf.get("bufferViews") or []
    accs = gltf.get("accessors") or []
    scenes = gltf.get("scenes") or []
    if not scenes or not nodes:
        return None

    ident = ((1.0, 0.0, 0.0, 0.0), (0.0, 1.0, 0.0, 0.0), (0.0, 0.0, 1.0, 0.0), (0.0, 0.0, 0.0, 1.0))
    world_mats: dict[int, tuple[tuple[float, float, float, float], ...]] = {}

    def _walk(idx: int, parent_m):
        wm = _mat_mul4(parent_m, _node_local_mat(nodes[idx]))
        world_mats[idx] = wm
        for ch in nodes[idx].get("children") or ():
            _walk(ch, wm)

    for root_idx in scenes[0].get("nodes") or ():
        _walk(root_idx, ident)

    lo = [math.inf, math.inf, math.inf]
    hi = [-math.inf, -math.inf, -math.inf]
    found = False

    try:
        import numpy as np  # fast vectorized transform when available in venv/Blender
    except ImportError:
        np = None

    for nidx, M in world_mats.items():
        mi = nodes[nidx].get("mesh")
        if mi is None or mi >= len(meshes):
            continue
        r0, r1, r2 = M[0], M[1], M[2]
        for prim in meshes[mi].get("primitives") or ():
            pos_i = (prim.get("attributes") or {}).get("POSITION")
            if pos_i is None or pos_i >= len(accs):
                continue
            acc = accs[pos_i]
            bv_i = acc.get("bufferView")
            if bv_i is None or bv_i >= len(bvs):
                continue
            bv = bvs[bv_i]
            cnt = int(acc.get("count") or 0)
            if cnt <= 0:
                continue
            off = int(bv.get("byteOffset", 0)) + int(acc.get("byteOffset", 0))
            ct = acc.get("componentType")
            norm = bool(acc.get("normalized"))
            if ct == 5122:
                stride = int(bv.get("byteStride") or 6)
                fmt, elem_sz, scale = "<3h", 2, (1.0 / 32767.0 if norm else 1.0)
            elif ct == 5126:
                stride = int(bv.get("byteStride") or 12)
                fmt, elem_sz, scale = "<3f", 4, 1.0
            else:
                continue
            found = True
            if np is not None:
                dt = "<i2" if ct == 5122 else "<f4"
                arr = np.ndarray(shape=(cnt, 3), dtype=dt, buffer=bin_buf, offset=off, strides=(stride, elem_sz)).astype(np.float64)
                if scale != 1.0:
                    arr *= scale
                mat = np.array([r0[:3], r1[:3], r2[:3]], dtype=np.float64)
                tvec = np.array([r0[3], r1[3], r2[3]], dtype=np.float64)
                pts = arr @ mat.T + tvec
                pmin = pts.min(axis=0)
                pmax = pts.max(axis=0)
                for k in range(3):
                    lo[k] = min(lo[k], float(pmin[k]))
                    hi[k] = max(hi[k], float(pmax[k]))
            else:
                for vi in range(cnt):
                    vx, vy, vz = struct.unpack_from(fmt, bin_buf, off + vi * stride)
                    if scale != 1.0:
                        vx, vy, vz = vx * scale, vy * scale, vz * scale
                    wx = r0[0] * vx + r0[1] * vy + r0[2] * vz + r0[3]
                    wy = r1[0] * vx + r1[1] * vy + r1[2] * vz + r1[3]
                    wz = r2[0] * vx + r2[1] * vy + r2[2] * vz + r2[3]
                    if wx < lo[0]: lo[0] = wx
                    if wx > hi[0]: hi[0] = wx
                    if wy < lo[1]: lo[1] = wy
                    if wy > hi[1]: hi[1] = wy
                    if wz < lo[2]: lo[2] = wz
                    if wz > hi[2]: hi[2] = wz

    if not found or not all(math.isfinite(v) for v in lo + hi):
        return None
    return [round(v, 4) for v in lo], [round(v, 4) for v in hi]


def _inspect_glb_meta(sp: dict, gz_path: str, existing: dict | None = None) -> dict:
    vid = sp["id"]
    gz_raw = open(gz_path, "rb").read()
    gz_bytes = len(gz_raw)
    raw = gzip.decompress(gz_raw)
    glb_bytes = len(raw)

    magic, _ver, _tot = struct.unpack_from("<III", raw, 0)
    if magic != 0x46546C67:
        raise ValueError(f"{gz_path}: invalid glTF magic")
    jlen, jtype = struct.unpack_from("<II", raw, 12)
    if jtype != 0x4E4F534A:
        raise ValueError(f"{gz_path}: missing JSON chunk")
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))

    nodes = gltf.get("nodes") or []
    meshes = gltf.get("meshes") or []
    accessors = gltf.get("accessors") or []

    # Reuse expensive geometric bounds when unchanged, while always reading GLB counts/nodes/pbr flags
    reuse_geom = (
        isinstance(existing, dict)
        and existing.get("bytes") == gz_bytes
        and existing.get("glb_bytes") == glb_bytes
        and existing.get("bbox_min")
        and existing.get("bbox_max")
    )

    verts = 0
    tris = 0
    has_rm = False
    for mesh in meshes:
        for prim in mesh.get("primitives") or []:
            attrs = prim.get("attributes") or {}
            if "_RM" in attrs:
                has_rm = True
            pos_i = attrs.get("POSITION")
            if pos_i is not None and pos_i < len(accessors):
                verts += int(accessors[pos_i].get("count") or 0)
            idx_i = prim.get("indices")
            if idx_i is not None and idx_i < len(accessors):
                tris += int(accessors[idx_i].get("count") or 0) // 3
            elif pos_i is not None and pos_i < len(accessors):
                tris += int(accessors[pos_i].get("count") or 0) // 3

    has_embedded_pbr = bool(gltf.get("materials"))
    anchors = {}
    joints = []
    wheels = []
    plates = {}
    crank = None
    kickstand = None
    has_glass = False

    node_by_idx = list(nodes)
    crank_pos = None
    crank_r = 0.0
    for nd in node_by_idx:
        ex = nd.get("extras") or {}
        if ex.get("part") in ("glass",) or str(ex.get("part") or "").endswith("_glass"):
            has_glass = True
        anc = ex.get("anchor")
        if anc and isinstance(nd.get("translation"), list):
            anchors[anc] = [round(float(c), 3) for c in nd["translation"]]
        jnt = ex.get("joint")
        if jnt:
            t = nd.get("translation") or [0.0, 0.0, 0.0]
            if jnt == "wheel":
                wheels.append({
                    "node": nd.get("name", "").replace(f"{vid}_", "", 1),
                    "r": round(float(ex.get("r") or 0.0), 4),
                    "steer": bool(ex.get("steer", False)),
                    "pos": [round(float(c), 3) for c in t],
                })
            elif jnt == "kickstand":
                kickstand = {
                    "pos": ex.get("pivotPos") or [round(float(c), 4) for c in t],
                    "deployed_rot": ex.get("deployedRot") or [0.0, 0.0, 0.0],
                    "lean_rz": float(ex.get("leanRz") or 0.0),
                    "foot_local": ex.get("footLocal") or [0.0, 0.0, 0.0],
                }
                joints.append({"name": "kickstand", "joint": "kickstand"})
            elif jnt == "crank":
                crank_pos = [round(float(c), 3) for c in t]
                crank_r = round(float(ex.get("r") or 0.0), 4)
                joints.append({"name": "crank", "joint": "crank"})
            elif jnt in ("steer", "steering"):
                joints.append({"name": jnt, "joint": jnt})
            elif not str(jnt).startswith("pedal_"):
                pname = nd.get("name", "")
                if pname.startswith(f"{vid}_"):
                    pname = pname[len(vid) + 1 :]
                joints.append({"name": pname, "joint": jnt})
        if "plate" in ex and isinstance(nd.get("translation"), list):
            pname = nd.get("name", "")
            if pname.startswith(f"{vid}_"):
                pname = pname[len(vid) + 1 :]
            plates[pname] = {
                "pos": [round(float(c), 4) for c in nd["translation"]],
                "rot": (existing or {}).get("plates", {}).get(pname, {}).get("rot", [0.0, 0.0, 0.0]),
                "size": [round(float(s), 4) for s in (ex.get("size") or [0.0, 0.0])],
            }

    # (plates, lamps and seats are fitted on the body that ships, by fit.py: the file's nodes are the builder's own, older places)
    fitted = {k: existing[k] for k in ("plates", "lamps", "fit", "edit", "base") if k in existing} if (existing or {}).get("fit") == gz_bytes else {}
    if fitted:
        anchors = existing["anchors"]

    if crank_pos is not None:
        crank = {"pos": crank_pos, "r": crank_r}

    if reuse_geom:
        bbox_min = existing["bbox_min"]
        bbox_max = existing["bbox_max"]
        actual_size = existing.get("actual_size") or [round(bbox_max[i] - bbox_min[i], 3) for i in range(3)]
    else:
        bounds = _glb_world_bounds(raw, gltf, 20 + jlen)
        if bounds is not None:
            bbox_min, bbox_max = bounds
        else:
            dl, dw, dh = sp.get("dims_m", [2.0, 1.0, 1.5])
            bbox_min = [round(-dw * 0.5, 4), 0.0, round(-dl * 0.5, 4)]
            bbox_max = [round(dw * 0.5, 4), round(dh, 4), round(dl * 0.5, 4)]
        actual_size = [round(bbox_max[i] - bbox_min[i], 3) for i in range(3)]

    zs = [w["pos"][2] for w in wheels] if wheels else []
    cat = sp.get("category", "car")
    clip_main = sp.get("clip", "drive")
    seats = {}
    for k in anchors:
        if not k.startswith("seat"):
            continue
        if k == "seat":
            seats[k] = clip_main
        elif cat in ("bicycle", "ebike", "moto"):
            seats[k] = "pillion"
        else:
            seats[k] = "passenger"

    tier = sp.get("tier") or ("cc0" if sp.get("cc0") else ("ai_mv" if has_embedded_pbr else "hard_surface"))
    return {
        "id": vid,
        "file": f"veh-{vid}.glb.gz",
        "bytes": gz_bytes,
        "glb_bytes": glb_bytes,
        "tier": tier,
        "pbr": bool(has_embedded_pbr or has_rm),
        "has_6view": _has_6view_ref(vid),
        "name": sp.get("name", vid),
        "brand": sp.get("brand", ""),
        "country": sp.get("country", ""),
        "era": sp.get("era", ""),
        "pdf_section": sp.get("pdf_section", ""),
        "pack": sp.get("pack", ""),
        "category": cat,
        "chassis": sp.get("chassis", cat),
        "dims_m": list(sp.get("dims_m", [actual_size[2], actual_size[0], actual_size[1]])),
        "actual_size": actual_size,
        "bbox_min": bbox_min,
        "bbox_max": bbox_max,
        "wheelbase": (existing or {}).get("wheelbase", round(max(zs) - min(zs), 3) if zs else 0.0),
        "seats": seats,
        "anchors": anchors,
        "joints": joints,
        "kickstand": kickstand,
        "crank": crank,
        "wheels": wheels,
        "plates": plates,
        "paints": sp.get("paints", []),
        "colors": sp.get("colors", ["#d8dde2", "#1e2128", "#b42424"]),
        "vn_law_class": sp.get("vn_law_class", ""),
        "vn_law_sub": sp.get("vn_law_sub", ""),
        "ref_sheet": sp.get("ref_sheet"),
        "ref_exact": bool(sp.get("ref_exact", False)),
        "glass": has_glass,
        "verts": verts,
        "tris": tris,
        **fitted,
    }


def _update_manifest(out_dir, pack_results, full_reset=False):
    os.makedirs(out_dir, exist_ok=True)
    lock_path = os.path.join(out_dir, ".manifest.lock")
    man_path = os.path.join(out_dir, "manifest.json")
    try:
        with open(lock_path, "w", encoding="utf-8") as lf:
            fcntl.flock(lf, fcntl.LOCK_EX)
            if not full_reset and os.path.exists(man_path):
                with open(man_path, encoding="utf-8") as f:
                    man = json.load(f)
            else:
                man = {"version": 2, "layout": "per_vehicle", "pack_order": [], "packs": {}, "vehicles": {}}
            man["version"] = 2
            man["layout"] = "per_vehicle"
            packs = man.setdefault("packs", {})
            vehs = man.setdefault("vehicles", {})

            for pk, res in pack_results.items():
                for vid, vmeta in (res.get("vehicles") or {}).items():
                    sp = BY_ID.get(vid)
                    entry = dict(vmeta)
                    entry["file"] = entry.get("file") or f"veh-{vid}.glb.gz"
                    entry.setdefault("tier", (sp or {}).get("tier") or "hard_surface")
                    entry.setdefault("pbr", True)
                    entry["has_6view"] = _has_6view_ref(vid)
                    if sp:
                        entry["paints"] = sp["paints"]
                        entry["colors"] = sp["colors"]
                        entry["vn_law_class"] = sp["vn_law_class"]
                        entry["vn_law_sub"] = sp["vn_law_sub"]
                        entry["ref_sheet"] = sp["ref_sheet"]
                        entry["ref_exact"] = sp["ref_exact"]
                    vehs[vid] = entry

            # Rebuild pack summaries accurately from all known vehicles in each pack
            affected_packs = set(pack_results.keys()) | set(packs.keys())
            for pk in list(affected_packs):
                if pk in PACKS:
                    pack_ids = [sp["id"] for sp in PACKS[pk] if sp["id"] in vehs]
                else:
                    pack_ids = [vid for vid, vm in vehs.items() if vm.get("pack") == pk]
                if not pack_ids:
                    packs.pop(pk, None)
                    continue
                packs[pk] = {
                    "layout": "per_vehicle",
                    "count": len(pack_ids),
                    "bytes": sum(int(vehs[vid].get("bytes") or 0) for vid in pack_ids),
                    "glb_bytes": sum(int(vehs[vid].get("glb_bytes") or 0) for vid in pack_ids),
                    "ids": pack_ids,
                }

            man["pack_order"] = [p for p in PACK_ORDER if p in packs]
            man["total_vehicles"] = len(vehs)
            man["total_bytes"] = sum(int(v.get("bytes") or 0) for v in vehs.values())
            tmp = man_path + f".tmp.{os.getpid()}"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(man, f, indent=1, ensure_ascii=False)
            os.replace(tmp, man_path)
        print(
            f"manifest.json updated (v2 per_vehicle): {man['total_vehicles']} vehicles "
            f"across {len(packs)} packs ({man['total_bytes'] / (1024 * 1024):.2f} MiB)"
        )
        # plates, lamps and seats of what was rebuilt go to their places on the new body
        subprocess.run(["uv", "run", "--no-project", "--with", "numpy", "--with", "pillow", "python", os.path.join(_HERE, "fit.py"), "--dir", out_dir], check=True)
    finally:
        try:
            os.unlink(lock_path)
        except OSError:
            pass


def _cleanup_legacy_packs(out_dir: str, vehs: dict[str, dict]):
    for pk in PACK_ORDER:
        pack_specs = PACKS.get(pk, [])
        if pack_specs and all(os.path.isfile(os.path.join(out_dir, f"veh-{sp['id']}.glb.gz")) for sp in pack_specs):
            legacy = os.path.join(out_dir, f"{pk}.glb.gz")
            if os.path.exists(legacy) and not os.path.islink(legacy):
                os.unlink(legacy)
                print(f"removed obsolete monolithic pack: {legacy}")


def _resolve_blender_bin() -> str:
    try:
        import bpy
        if getattr(bpy.app, "binary_path", None):
            return bpy.app.binary_path
    except ImportError:
        pass
    found = shutil.which("blender")
    if found:
        return found
    mac_bin = "/opt/homebrew/bin/blender"
    if os.path.isfile(mac_bin):
        return mac_bin
    raise SystemExit("Blender executable not found on PATH or /opt/homebrew/bin/blender")


def _run_parallel_workers(target_specs: list[dict], out_dir: str, workers: int) -> dict[str, dict]:
    blender_bin = _resolve_blender_bin()
    tmp_dir = tempfile.mkdtemp(prefix="veh_workers_")
    shards: list[list[str]] = [[] for _ in range(workers)]
    for idx, sp in enumerate(target_specs):
        shards[idx % workers].append(sp["id"])
    shards = [s for s in shards if s]

    def _run_one(shard_idx: int, ids: list[str]) -> dict[str, dict]:
        meta_path = os.path.join(tmp_dir, f"shard_{shard_idx}.json")
        cmd = [
            blender_bin,
            "--background",
            "--factory-startup",
            "--python",
            os.path.abspath(__file__),
            "--",
            "--worker-ids",
            ",".join(ids),
            "--out",
            out_dir,
            "--meta-out",
            meta_path,
        ]
        res = subprocess.run(cmd, cwd=_ROOT, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(
                f"Worker {shard_idx} ({len(ids)} vehicles) failed with code {res.returncode}:\n"
                f"{res.stdout[-1500:]}\n{res.stderr[-1500:]}"
            )
        with open(meta_path, encoding="utf-8") as f:
            return json.load(f)

    merged: dict[str, dict] = {}
    try:
        with cf.ThreadPoolExecutor(max_workers=len(shards)) as pool:
            futs = [pool.submit(_run_one, idx, ids) for idx, ids in enumerate(shards)]
            for fut in cf.as_completed(futs):
                merged.update(fut.result())
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
    return _pack_results_from_vehicles(merged)


def _default_workers() -> int:
    return min(8, max(1, (os.cpu_count() or 8) - 2))


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    sel_packs = []
    sel_ids = []
    worker_ids = []
    meta_out = None
    workers: int | None = None
    rebuild_manifest = False
    skip_ai = False
    no_manifest = False
    out_dir = os.path.join(_ROOT, "web", "assets", "game", "vehicles")

    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ("-h", "--help"):
            print((__doc__ or "").strip())
            return
        if a == "--pack" and i + 1 < len(argv):
            sel_packs.extend(p.strip() for p in argv[i + 1].split(",") if p.strip())
            i += 2
        elif a == "--ids" and i + 1 < len(argv):
            sel_ids.extend(v.strip() for v in argv[i + 1].split(",") if v.strip())
            i += 2
        elif a == "--worker-ids" and i + 1 < len(argv):
            worker_ids.extend(v.strip() for v in argv[i + 1].split(",") if v.strip())
            i += 2
        elif a == "--meta-out" and i + 1 < len(argv):
            meta_out = argv[i + 1]
            i += 2
        elif a == "--workers" and i + 1 < len(argv):
            val = int(argv[i + 1])
            workers = _default_workers() if val <= 0 else val
            i += 2
        elif a == "--rebuild-manifest":
            rebuild_manifest = True
            i += 1
        elif a in ("--skip-ai", "--tier2-only"):
            skip_ai = True
            i += 1
        elif a == "--no-manifest":
            no_manifest = True
            i += 1
        elif a == "--out" and i + 1 < len(argv):
            out_dir = argv[i + 1]
            i += 2
        else:
            i += 1

    if worker_ids:
        for vid in worker_ids:
            if vid not in BY_ID:
                raise SystemExit(f"Unknown vehicle id: {vid}")
        out_map = {}
        for vid in worker_ids:
            t1 = time.monotonic()
            out_map[vid] = _dispatch_vehicle(BY_ID[vid], out_dir)
            print(f"  built {vid} in {time.monotonic() - t1:.2f}s", flush=True)
        if not meta_out:
            raise SystemExit("--worker-ids requires --meta-out")
        with open(meta_out, "w", encoding="utf-8") as f:
            json.dump(out_map, f, ensure_ascii=False)
        return

    if rebuild_manifest:
        t0 = time.monotonic()
        man_path = os.path.join(out_dir, "manifest.json")
        old_vehs = {}
        if os.path.isfile(man_path):
            with open(man_path, encoding="utf-8") as f:
                old_vehs = (json.load(f).get("vehicles") or {})
        vmetas = {}
        for sp in CATALOG:
            vid = sp["id"]
            fpath = os.path.join(out_dir, f"veh-{vid}.glb.gz")
            if not os.path.isfile(fpath):
                raise SystemExit(f"Missing standalone GLB for --rebuild-manifest: {fpath}")
            vmetas[vid] = _inspect_glb_meta(sp, fpath, existing=old_vehs.get(vid))
        results = _pack_results_from_vehicles(vmetas)
        _update_manifest(out_dir, results, full_reset=True)
        _cleanup_legacy_packs(out_dir, vmetas)
        print(f"REBUILT MANIFEST in {time.monotonic() - t0:.2f}s")
        return

    for p in sel_packs:
        if p not in PACKS:
            raise SystemExit(f"Unknown pack: {p}")
    for vid in sel_ids:
        if vid not in BY_ID:
            raise SystemExit(f"Unknown vehicle id: {vid}")

    target_packs = sel_packs or list(PACK_ORDER)
    id_filter = set(sel_ids) if sel_ids else None
    skip_ids = set()
    if skip_ai:
        man_path = os.path.join(out_dir, "manifest.json")
        if os.path.isfile(man_path):
            with open(man_path, encoding="utf-8") as f:
                old_man = json.load(f)
            skip_ids.update(
                vid for vid, vm in (old_man.get("vehicles") or {}).items()
                if vm.get("tier") == "ai_mv"
            )
        skip_ids.update(sp["id"] for sp in CATALOG if sp.get("tier") == "ai_mv")
    target_specs = [
        sp for p in target_packs for sp in PACKS[p]
        if (id_filter is None or sp["id"] in id_filter) and sp["id"] not in skip_ids
    ]
    if not target_specs:
        raise SystemExit("No matching vehicles selected")

    t0 = time.monotonic()
    full_reset = (not sel_packs and not sel_ids and not skip_ai)
    eff_req_workers = _default_workers() if workers is None else workers
    if eff_req_workers > 1 and len(target_specs) > 1:
        eff_workers = min(eff_req_workers, len(target_specs))
        print(f"Building {len(target_specs)} standalone vehicles with {eff_workers} Blender workers...", flush=True)
        results = _run_parallel_workers(target_specs, out_dir, eff_workers)
    elif id_filter is None:
        results = {}
        for p in target_packs:
            t1 = time.monotonic()
            results[p] = _dispatch_pack(p, PACKS[p], out_dir)
            print(f"  finished {p} in {time.monotonic() - t1:.1f}s", flush=True)
    else:
        vmetas = {}
        for sp in target_specs:
            t1 = time.monotonic()
            vmetas[sp["id"]] = _dispatch_vehicle(sp, out_dir)
            print(f"  built {sp['id']} in {time.monotonic() - t1:.2f}s", flush=True)
        results = _pack_results_from_vehicles(vmetas)

    if not no_manifest:
        _update_manifest(out_dir, results, full_reset=full_reset)
        all_built = {vid: vm for res in results.values() for vid, vm in (res.get("vehicles") or {}).items()}
        _cleanup_legacy_packs(out_dir, all_built)
    print(f"ALL DONE ({len(target_specs)} vehicles) in {time.monotonic() - t0:.1f}s")


if __name__ == "__main__":
    main()
