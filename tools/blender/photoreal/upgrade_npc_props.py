"""Surgically rebuild upgraded Hard-Surface PBR head hats (tools/blender/chars_props.py) into people-base.glb.gz,
verify MakeHuman 12-body geometric clearance, and update chars.json + CHARS.md without disturbing skeleton/clips/LOD2.

Run via Blender:
    /Applications/Blender.app/Contents/MacOS/Blender -b --python tools/blender/photoreal/upgrade_npc_props.py
"""
from __future__ import annotations

import gzip
import json
import sys
from pathlib import Path

import bpy
import numpy as np

_HERE = Path(__file__).resolve().parent
_BLENDER_DIR = _HERE.parent
_ROOT = _BLENDER_DIR.parent.parent
_TOOLS_DIR = _ROOT / "tools"
for p in (str(_BLENDER_DIR), str(_TOOLS_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from glbsplit import gz as gzbytes, read_glb, subset, write_glb  # noqa: E402

_CDN_CTR = np.array([0.00014859437942504883, 0.8045068979263306, -0.006241127848625183], dtype=np.float64)
_CDN_HALF = 0.8159632682800293
_SKULL_WRAP_STYLES = ("short", "side-part", "slick-back", "undercut", "pixie")
_TIEBACK_TEMPLE_STYLES = ("bun", "ponytail", "topknot")


def _clamp_hair_card_floaters(man: dict, out_dir: Path) -> int:
    """Smoothly pull stray temple/crown hair-card ribbons back near skull skin (fixes doctor/businessman/child wings)."""
    import chars as CH
    import humans as HU

    B = HU.base()
    head_mask = B.W18[B.body, HU.BI["head"]] > 0.3
    body_ids = sorted({c["body"] for c in man["characters"].values()}, key=len, reverse=True)
    skull_cache: dict[str, tuple[np.ndarray, np.ndarray, float]] = {}
    for bid in body_ids:
        V_b, _ = CH.body(bid)
        N_b = HU.vnormals(V_b, B.body_faces)
        HV = V_b[B.body][head_mask]
        HN = N_b[B.body][head_mask]
        skull_cache[bid] = (HV, HN, float(HV[:, 1].max()))

    updated = 0
    for glb_path in sorted(out_dir.glob("people-hair-cards-*.glb.gz")):
        fn = glb_path.name
        stem = fn[:-len(".glb.gz")]
        short_mode = any(f"-{s}-" in stem for s in _SKULL_WRAP_STYLES)
        tieback_mode = any(f"-{s}-" in stem for s in _TIEBACK_TEMPLE_STYLES)
        if not (short_mode or tieback_mode):
            continue
        style_body = stem[len("people-hair-cards-"):]
        bid = next((b for b in body_ids if style_body.endswith("-" + b.replace("_", "-"))), None)
        if bid is None:
            continue

        HV, HN, crown_y = skull_cache[bid]
        raw = gzip.decompress(glb_path.read_bytes())
        j, b = read_glb(raw)
        buf = bytearray(b)
        file_changed = False

        for m in j.get("meshes", []):
            for pr in m.get("primitives", []):
                pos_idx = pr.get("attributes", {}).get("POSITION")
                if pos_idx is None:
                    continue
                acc = j["accessors"][pos_idx]
                bv = j["bufferViews"][acc["bufferView"]]
                stride = bv.get("byteStride", 8)
                off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
                n_v = acc["count"]
                step = stride // 2
                arr = np.frombuffer(buf, dtype=np.int16, count=n_v * step, offset=off).reshape(n_v, step).copy()
                pos = (arr[:, :3].astype(np.float64) / 32767.0) * _CDN_HALF + _CDN_CTR

                dists = np.linalg.norm(pos[:, None, :] - HV[None, :, :], axis=-1)
                ni = np.argmin(dists, axis=1)
                sd = ((pos - HV[ni]) * HN[ni]).sum(axis=1)

                if short_mode:
                    zone = np.ones(n_v, dtype=bool)
                else:
                    # Keep rear bun/ponytail/topknot untouched; only tether stray front/temple wisps
                    zone = (pos[:, 1] > crown_y - 0.115) & (pos[:, 2] > 0.005)
                if not zone.any():
                    continue

                is_crown = (pos[:, 1] >= crown_y - 0.038) & (np.abs(pos[:, 0]) < 0.055)
                sd_cap = np.where(is_crown, 0.0085, 0.0044)
                sd_knee = np.where(is_crown, 0.0058, 0.0028)
                buried_temple = zone & (pos[:, 2] > 0.01) & (np.abs(pos[:, 0]) > 0.045) & (sd < -0.0012)
                if not ((zone & (sd > sd_cap + 0.0005)).any() or buried_temple.any()):
                    continue

                mask = zone & (sd > sd_knee)
                span = sd_cap - sd_knee
                sd_new = np.where(
                    mask,
                    sd_knee + span * np.tanh((sd - sd_knee) / np.maximum(span * 1.6, 1e-4)),
                    sd,
                )
                sd_new = np.where(buried_temple, -0.0004, sd_new)
                pos_new = pos + HN[ni] * (sd_new - sd)[:, None]
                q_new = np.clip(np.round(((pos_new - _CDN_CTR) / _CDN_HALF) * 32767.0), -32767, 32767).astype(np.int16)
                arr[:, :3] = q_new
                buf[off:off + arr.nbytes] = arr.tobytes()
                acc["min"] = q_new.min(axis=0).astype(int).tolist()
                acc["max"] = q_new.max(axis=0).astype(int).tolist()
                file_changed = True

        if file_changed:
            new_raw = write_glb(j, bytes(buf))
            new_gz = gzbytes(new_raw)
            glb_path.write_bytes(new_gz)
            if stem in man.get("files", {}):
                man["files"][stem] = {
                    "file": fn,
                    "bytes": len(new_gz),
                    "glb_bytes": len(new_raw),
                }
            updated += 1
    if updated:
        print(f"  [hair-cards] clamped floating ribbons across {updated} hair-card GLBs", flush=True)
    return updated


def _append_props_glb(j_base: dict, b_base: bytes, j_add: dict, b_add: bytes) -> tuple[dict, bytes]:
    """Append standalone prop meshes/nodes from j_add into j_base cleanly without breaking skeleton/anim indices."""
    if j_add.get("images") or j_add.get("textures"):
        raise RuntimeError("people-base.glb.gz forbids embedded images/textures (chars.test.mjs contract)")
    blob = bytearray(b_base)
    blob.extend(b"\0" * (-len(blob) % 8))
    b_off = len(blob)
    blob.extend(b_add)

    bv_off = len(j_base.get("bufferViews", []))
    acc_off = len(j_base.get("accessors", []))
    mesh_off = len(j_base.get("meshes", []))
    node_off = len(j_base.get("nodes", []))

    for bv in j_add.get("bufferViews", []):
        v = dict(bv)
        v["buffer"] = 0
        v["byteOffset"] = v.get("byteOffset", 0) + b_off
        j_base.setdefault("bufferViews", []).append(v)

    for acc in j_add.get("accessors", []):
        a = dict(acc)
        if "bufferView" in a:
            a["bufferView"] += bv_off
        if "sparse" in a:
            s = dict(a["sparse"])
            s["indices"] = {**s["indices"], "bufferView": s["indices"]["bufferView"] + bv_off}
            s["values"] = {**s["values"], "bufferView": s["values"]["bufferView"] + bv_off}
            a["sparse"] = s
        j_base.setdefault("accessors", []).append(a)

    for m in j_add.get("meshes", []):
        mm = dict(m)
        prims = []
        for p in mm.get("primitives", []):
            pr = dict(p)
            pr["attributes"] = {k: v + acc_off for k, v in pr.get("attributes", {}).items()}
            if "indices" in pr:
                pr["indices"] += acc_off
            prims.append(pr)
        mm["primitives"] = prims
        j_base.setdefault("meshes", []).append(mm)

    sc_nodes = j_base["scenes"][j_base.get("scene", 0)]["nodes"]
    for ni, node in enumerate(j_add.get("nodes", [])):
        nn = dict(node)
        if "mesh" in nn:
            nn["mesh"] += mesh_off
        if "children" in nn:
            nn["children"] = [c + node_off for c in nn["children"]]
        idx = len(j_base.setdefault("nodes", []))
        j_base["nodes"].append(nn)
        if ni in j_add.get("scenes", [{}])[0].get("nodes", []):
            sc_nodes.append(idx)

    if "buffers" in j_base and j_base["buffers"]:
        j_base["buffers"][0]["byteLength"] = len(blob)
    return j_base, bytes(blob)


def upgrade_props(verify_clearance: bool = True) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import chars as CH
    import chars_glb
    import chars_props as CP
    import humans as HU
    from vnkit_lib import Asset

    CP.configure(CH.HEAD_TOP, CH.HEAD_Z_REF, hs_bevel=CH.hs_bevel, two_sided=CH.two_sided)

    out_dir = _ROOT / "web" / "assets" / "game" / "chars"
    base_gz = out_dir / "people-base.glb.gz"
    man_path = out_dir / "chars.json"
    man = json.loads(man_path.read_text(encoding="utf-8"))

    col = bpy.data.collections.new("upgrade_npc_props")
    bpy.context.scene.collection.children.link(col)

    g_props = chars_glb.GLB()
    head_prop_pts: dict[str, np.ndarray] = {}
    props_meta = dict(man.get("props", {}))
    upgrade_ids = set(CP.HEAD_PROP_BUILDERS.keys())

    for name, bone, fn, note, file in CH.PROPS:
        if name not in upgrade_ids:
            continue
        A = Asset(name, "people", ground=False, pbr=True)
        fn(A)
        if bone == "head":
            head_prop_pts[name] = np.array(A.V, dtype=float)
        rec = CH.offset(A.build(col), CH.REST[bone])
        g_props.leaf(rec, None, name, extras={"kind": "prop", "id": name, "bone": bone})
        props_meta[name] = dict(
            bone=bone,
            note=note,
            verts=rec["verts"],
            tris=rec["tri_count"],
            **({"file": file} if file else {}),
        )
        print(f"  [prop] {name:16s} verts={rec['verts']:5d} tris={rec['tri_count']:5d}", flush=True)

    if verify_clearance:
        checked = 0
        for cid, cmeta in man["characters"].items():
            bid = cmeta["body"]
            V_b, _ = CH.body(bid)
            B_b = HU.base()
            hv_b = V_b[B_b.body][B_b.W18[B_b.body, HU.BI["head"]] > 0.5]
            dy, hs, dz = cmeta["hat_fit"]
            hv_up = hv_b[hv_b[:, 1] > CH.HEAD_TOP + dy - 0.065]
            for hname, hpts in head_prop_pts.items():
                hf = hpts * hs + np.array([0.0, CH.HEAD_TOP + dy - CH.HEAD_TOP * hs, CH.HEAD_Z_REF + dz - CH.HEAD_Z_REF * hs])
                assert hf[:, 1].max() >= hv_up[:, 1].max() + 0.012, f"{cid}/{hname}: crown clearance too small"
                assert hf[:, 2].max() >= hv_up[:, 2].max() + 0.004, f"{cid}/{hname}: forehead Z clearance failed ({hf[:, 2].max():.4f} < {hv_up[:, 2].max():.4f})"
                assert hf[:, 2].min() <= hv_up[:, 2].min() - 0.004, f"{cid}/{hname}: back-head Z clearance failed ({hf[:, 2].min():.4f} > {hv_up[:, 2].min():.4f})"
                assert np.abs(hf[:, 0]).max() >= np.abs(hv_up[:, 0]).max() + 0.004, f"{cid}/{hname}: side X clearance failed"
                checked += 1
        print(f"  [clearance] verified {checked} (char x hat) pairs cleanly!", flush=True)

    raw_base = gzip.decompress(base_gz.read_bytes())
    raw_kept = subset(
        raw_base,
        lambda n: not (n.get("extras", {}).get("kind") == "prop" and n.get("extras", {}).get("id") in upgrade_ids),
        anims=True,
    )
    j_kept, b_kept = read_glb(raw_kept)
    j_new, b_new = read_glb(g_props.write(None))
    j_merged, b_merged = _append_props_glb(j_kept, b_kept, j_new, b_new)
    new_raw = write_glb(j_merged, b_merged)
    new_gz = gzbytes(new_raw)
    base_gz.write_bytes(new_gz)

    man["props"] = props_meta
    man["files"]["people-base"] = {
        "file": "people-base.glb.gz",
        "bytes": len(new_gz),
        "glb_bytes": len(new_raw),
    }
    _clamp_hair_card_floaters(man, out_dir)
    man["total_bytes"] = sum(f["bytes"] for k, f in man["files"].items() if k != "faces")
    man_path.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    CH.write_table(man)
    print(f"[upgrade_npc_props] updated people-base.glb.gz ({len(new_gz)//1024}K gz / {len(new_raw)//1024}K glb), total_bytes={man['total_bytes']}", flush=True)


def main():
    upgrade_props(verify_clearance=True)


if __name__ == "__main__":
    main()
