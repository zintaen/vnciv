"""Batch-upgrade all 64 NPC character GLB packs to 1.5K-2K PBR with portrait faces, BVH AO, and intact hair."""
from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

_HERE = Path(__file__).resolve().parent
_BLENDER_DIR = _HERE.parent
_ROOT = _BLENDER_DIR.parent.parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))
if str(_BLENDER_DIR) not in sys.path:
    sys.path.insert(0, str(_BLENDER_DIR))

import integrate_poc as ip  # noqa: E402
import project_6view as p6  # noqa: E402

FACES_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "faces"
MAPS_DIR = _ROOT / "data" / "interim" / "photoreal_3d" / "maps"
CHARS_OUT = _ROOT / "web" / "assets" / "game" / "chars"

FACE_PORTRAIT_MAP: dict[str, str] = {
    "face_m1": "young_m",
    "face_m4": "young_m",
    "face_m3": "ath_m",
    "face_m7": "ath_m",
    "face_m2": "weath_m",
    "face_m5": "weath_m",
    "face_m6": "weath_m",
    "face_m8": "weath_m",
    "face_el_m": "elder_m",
    "face_f1": "young_f",
    "face_f3": "young_f",
    "face_f7": "young_f",
    "face_f4": "city_f",
    "face_f5": "city_f",
    "face_f2": "auntie_f",
    "face_f6": "auntie_f",
    "face_el": "elder_f",
    "face_ch": "child",
}

CDN_CTR = [0.00014859437942504883, 0.8045068979263306, -0.006241127848625183]
CDN_HALF = 0.8159632682800293


def _hex_to_rgb01(hx: str) -> np.ndarray:
    hx = hx.strip()
    if len(hx) != 7 or not hx.startswith("#"):
        return np.array([0.8, 0.8, 0.8], dtype=np.float32)
    return np.array([int(hx[1:3], 16), int(hx[3:5], 16), int(hx[5:7], 16)], dtype=np.float32) / 255.0


def _classify_piece_tag(cid: str, pname: str, dec_v: np.ndarray, fab_val: int) -> int:
    if pname == "skin":
        return 0
    if pname.startswith("hair"):
        return 5
    if pname in ("eyes", "lashes"):
        return 6
    if pname in ("sash_cross", "sash", "sash_trim", "vest_stripe", "reflective_trim", "whistle_cord", "band") or (int(fab_val) & 15) == 4:
        return 2
    if pname in ("belt", "holster"):
        return 7
    if cid in ("csgt", "police", "guard", "militia") and pname in ("pocket_flap", "pocket"):
        y_mean = float(dec_v[:, 1].mean()) if len(dec_v) else 1.1
        return 7 if y_mean < 1.0 else 1
    if pname in ("boots", "shoes", "sneakers", "sole", "shoe_trim", "clogs", "sandals"):
        return 3
    if pname in (
        "buckle", "buckle_star", "button", "pocket_btn", "chest_crest",
        "epaulette_bar", "epaulette_btn", "steth_bell", "steth_tip",
        "watch_case", "zipper", "zipper_pull", "piping",
    ):
        return 4
    if pname in ("collar_tab", "epaulette", "badge", "badge_115", "badge_115_cross", "scarf_red", "pompom"):
        return 8
    if pname in ("chest_badge", "watch_dial"):
        return 9
    return 1


def _extract_3d_landmarks(D) -> dict[str, float]:
    skin_p = next(p for p in D.pieces if p.name == "skin")
    V_skin = np.asarray(skin_p.V, dtype=np.float32)
    eyes_p = next((p for p in D.pieces if p.name == "eyes"), None)
    if eyes_p is not None and len(eyes_p.V):
        V_eyes = np.asarray(eyes_p.V, dtype=np.float32)
        eye_y = float(V_eyes[:, 1].mean())
        eye_hx = max(0.018, float(np.abs(V_eyes[:, 0]).mean()))
        eye_z = float(V_eyes[:, 2].mean())
    else:
        eye_y, eye_hx, eye_z = 1.45, 0.027, 0.11

    lips_pts = D.V[D.B.lips > 0.35] if hasattr(D.B, "lips") and np.any(D.B.lips > 0.35) else np.zeros((0, 3), dtype=np.float32)
    mouth_y = float(lips_pts[:, 1].mean()) if len(lips_pts) else (eye_y - 0.065)

    head_skin = V_skin[V_skin[:, 1] >= (mouth_y - 0.08)]
    if len(head_skin) < 20:
        head_skin = V_skin[V_skin[:, 1] >= (eye_y - 0.14)]

    fm = (head_skin[:, 2] > eye_z - 0.04) & (np.abs(head_skin[:, 0]) < 0.045)
    forehead_y = float(head_skin[fm, 1].max()) if np.any(fm) else (eye_y + 0.048)

    cm = (head_skin[:, 2] > eye_z - 0.04) & (np.abs(head_skin[:, 0]) < 0.035) & (head_skin[:, 1] > mouth_y - 0.07)
    chin_y = float(head_skin[cm, 1].min()) if np.any(cm) else (mouth_y - 0.034)

    nm = (np.abs(head_skin[:, 0]) < 0.016) & (head_skin[:, 1] > mouth_y + 0.008) & (head_skin[:, 1] < eye_y - 0.008)
    nose_y = float(head_skin[nm][np.argmax(head_skin[nm, 2]), 1]) if np.any(nm) else 0.5 * (eye_y + mouth_y)

    head_ctr_y = 0.5 * (chin_y + forehead_y)
    head_ctr_z = float(head_skin[:, 2].mean()) if len(head_skin) else 0.03

    return {
        "eye_y": eye_y,
        "eye_half_x": eye_hx,
        "nose_y": nose_y,
        "mouth_y": mouth_y,
        "chin_y": chin_y,
        "forehead_y": forehead_y,
        "head_ctr_y": head_ctr_y,
        "head_ctr_z": head_ctr_z,
    }


def build_npc_photoreal(
    cid: str,
    bid: str,
    fn,
    meta: dict,
    landmarks_db: dict[str, dict],
    albedo_size: int = 1024,
    map_size: int = 512,
    save_debug: bool = False,
) -> dict:
    """Build a single upgraded PBR NPC GLB and return updated manifest fields."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import chars as CH
    import chars_glb
    import humans as HU

    col = bpy.data.collections.new(f"npc_{cid}")
    bpy.context.scene.collection.children.link(col)

    D, _scale = CH.dress(cid, bid, fn, dict(meta))
    if meta.get("hair") != "shaved" and not meta.get("headwrap"):
        sc_mask, _, _, _ = D.scalp(front=0.002, nape=-0.010, sides=0.002, notch_ear=True)
        s_ids, s_faces = HU._sub(sc_mask, D.B.body_faces)
        if len(s_ids) and len(s_faces):
            V_cap = D.V[s_ids] - D.N[s_ids] * 0.0025
            h_col = meta.get("hair_col", "#1b1714")
            D.add_mesh("hair_scalp_fill", V_cap, s_faces, h_col, "head", mat=3, fab="cotton", ratio=1.0)

    has_closed_shoes = any(p.name in ("boots", "shoes") for p in D.pieces) and not any(
        p.name in ("sneakers", "sandals", "clogs") for p in D.pieces
    )
    if has_closed_shoes:
        ip._add_sleek_outsole_to_pieces(D, HU)

    lm3 = _extract_3d_landmarks(D)
    sub = bpy.data.collections.new(f"npc_{cid}_hi")
    col.children.link(sub)

    parts = []
    piece_tags: list[np.ndarray] = []
    for p in D.pieces:
        pname = p.name
        if pname.startswith("hair") or pname in ("eyes", "lashes", "lids"):
            hi_ratio = 1.0
        elif pname == "skin":
            hi_ratio = max(p.ratio if p.ratio is not None else 0.25, 0.38)
        else:
            hi_ratio = max(p.ratio if p.ratio is not None else 0.35, 0.44)
        dec = HU.decimate(p, min(1.0, hi_ratio), sub, keep=True, uv=True)
        parts.append(dec)
        tag = _classify_piece_tag(cid, pname, dec["V"], int(p.fab) if p.fab is not None else 0)
        piece_tags.append(np.full(len(dec["V"]), tag, dtype=np.uint8))

    m0 = HU.merge(parts, D.morphs)
    ptags_raw = np.concatenate(piece_tags)

    head_skin_mask = (ptags_raw == 0) & (m0["V"][:, 1] >= (lm3["chin_y"] - 0.025))
    head_ctr = np.array([0.0, lm3["head_ctr_y"], lm3["head_ctr_z"]], dtype=np.float32)
    V_s, src, uv_new, T_new = ip._pack_csgt_uvs(m0["V"], m0["N"], m0["T"], head_skin_mask, head_ctr=head_ctr)
    N_s = m0["N"][src]
    J_s = m0["J"][src]
    w_s = m0["w"][src]
    fab_s = m0["fab"][src]
    tags_s = ptags_raw[src]

    raw_c = m0["C"][src].copy()
    raw_tint = m0["tint"][src] & 3
    t1_c = _hex_to_rgb01(meta["paints"][0])
    t2_c = _hex_to_rgb01(meta["paints"][1])
    sk_c = _hex_to_rgb01(meta["skin"])
    raw_c[raw_tint == 1] *= t1_c
    raw_c[raw_tint == 2] *= t2_c
    raw_c[raw_tint == 3] *= sk_c
    morphs_s = {k: v[src] for k, v in (m0.get("morphs") or {}).items()} if m0.get("morphs") else None

    vert_ao = ip._bake_vertex_ao(V_s, N_s, T_new, n_rays=20)

    face_key = FACE_PORTRAIT_MAP.get(meta.get("face", "face_m1"), "young_m")
    face_lm = landmarks_db.get(face_key)
    face_png = (FACES_DIR / face_lm["path"]) if face_lm else None

    maps = p6.bake_npc_pbr(
        V_s,
        N_s,
        uv_new,
        T_new,
        tags_s,
        fab_s,
        vert_ao,
        raw_c,
        face_png_path=face_png,
        face_px_lm=face_lm,
        landmarks_3d=lm3,
        albedo_size=albedo_size,
        map_size=map_size,
        debug_dir=(MAPS_DIR / cid) if save_debug else None,
    )

    m_out = {
        "V": V_s,
        "N": N_s,
        "C": m0["C"][src],
        "tint": m0["tint"][src],
        "J": J_s,
        "w": w_s,
        "T": T_new,
        "UV": uv_new,
        "fab": fab_s,
    }
    if morphs_s:
        m_out["morphs"] = morphs_s

    lo, hi = V_s.min(0), V_s.max(0)
    if not (np.all(np.abs(lo - CDN_CTR) <= CDN_HALF) and np.all(np.abs(hi - CDN_CTR) <= CDN_HALF)):
        raise RuntimeError(f"{cid} vertices exceed shared CDN_CTR/CDN_HALF box: lo={lo}, hi={hi}")

    g = chars_glb.GLB()
    nodes = {}
    for b, p, pos in CH.BONES:
        rel = Vector(pos) - (CH.REST[p] if p else Vector((0, 0, 0)))
        nodes[b] = g.node(b, nodes[p] if p else None, translation=list(rel) if rel.length > 0 else None)
    skin = g.skin(
        [nodes[b] for b, _, _ in CH.BONES],
        [CH.col_m(Matrix.Translation(Vector(CDN_CTR) - CH.REST[b]) @ Matrix.Diagonal((CDN_HALF, CDN_HALF, CDN_HALF, 1))) for b, _, _ in CH.BONES],
    )
    mat_i = g.add_pbr_material(
        albedo_bytes=maps["albedo"],
        orm_bytes=maps["orm"],
        normal_bytes=maps["normal"],
        mime="image/webp",
        roughness=1.0,
        metalness=1.0,
        double_sided=True,
        name=f"{cid}_pbr",
        key=f"{cid}_pbr",
    )
    mi, verts_cnt, tris_cnt = g.skinned(cid, m_out, CDN_CTR, CDN_HALF, material=mat_i)
    g.node(f"{cid}_mesh", None, mesh=mi, skin=skin, extras={"kind": "char", "id": cid})

    raw_bytes = g.write(None)
    gz_bytes = gzip.compress(raw_bytes, 9, mtime=0)
    out_gz = CHARS_OUT / f"people-{cid}.glb.gz"
    out_gz.write_bytes(gz_bytes)

    meta_out = {
        "cid": cid,
        "file": f"people-{cid}.glb.gz",
        "bytes": len(gz_bytes),
        "glb_bytes": len(raw_bytes),
        "verts": int(verts_cnt),
        "tris": int(tris_cnt),
    }
    (MAPS_DIR / cid).mkdir(parents=True, exist_ok=True)
    (MAPS_DIR / cid / "npc_meta.json").write_text(json.dumps(meta_out) + "\n", encoding="utf-8")

    print(
        f"  [{cid}] face={face_key} verts={verts_cnt} tris={tris_cnt} gz={len(gz_bytes)//1024}K"
        f" tex=({len(maps['albedo'])//1024}K/{len(maps['orm'])//1024}K/{len(maps['normal'])//1024}K)",
        flush=True,
    )
    return meta_out


def finalize_manifest():
    import chars as CH

    man_path = CHARS_OUT / "chars.json"
    man = json.loads(man_path.read_text(encoding="utf-8"))
    updated = 0
    for cid in man["characters"]:
        mp = MAPS_DIR / cid / "npc_meta.json"
        if mp.exists():
            info = json.loads(mp.read_text(encoding="utf-8"))
            man["files"][f"people-{cid}"] = {
                "file": info["file"],
                "bytes": info["bytes"],
                "glb_bytes": info["glb_bytes"],
            }
            man["characters"][cid]["verts"] = info["verts"]
            man["characters"][cid]["tris"] = info["tris"]
            updated += 1
    man["total_bytes"] = sum(f["bytes"] for k, f in man["files"].items() if k != "faces")
    man_path.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    CH.write_table(man)
    print(f"[finalize] updated {updated} NPCs in chars.json & CHARS.md (total_bytes={man['total_bytes']})", flush=True)


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", default="", help="Comma-separated char IDs (empty = all 64)")
    ap.add_argument("--shard", default="", help="i/N 0-based shard index/count for parallel runs")
    ap.add_argument("--include-csgt", action="store_true", help="Also rebuild csgt (otherwise keep PoC 2K csgt)")
    ap.add_argument("--albedo-size", type=int, default=1024)
    ap.add_argument("--map-size", type=int, default=512)
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--finalize", action="store_true", help="Merge all npc_meta.json files into chars.json & CHARS.md")
    args = ap.parse_args(argv)

    if args.finalize:
        finalize_manifest()
        return

    lm_path = FACES_DIR / "landmarks.json"
    if not lm_path.exists():
        raise SystemExit(f"Missing {lm_path}; run prepare_npc_faces.py first")
    landmarks_db = json.loads(lm_path.read_text(encoding="utf-8"))

    import chars as CH

    rows = list(CH.CHARS)
    if args.only:
        want = {x.strip() for x in args.only.split(",") if x.strip()}
        rows = [r for r in rows if r[0] in want]
    elif not args.include_csgt:
        rows = [r for r in rows if r[0] != "csgt"]

    if args.shard:
        idx_s, cnt_s = args.shard.split("/")
        si, sn = int(idx_s), int(cnt_s)
        rows = [r for k, r in enumerate(rows) if k % sn == si]

    print(f"[integrate_npc_batch] building {len(rows)} NPCs (albedo={args.albedo_size}, map={args.map_size})...", flush=True)
    for cid, bid, fn, meta in rows:
        build_npc_photoreal(
            cid, bid, fn, meta, landmarks_db,
            albedo_size=args.albedo_size, map_size=args.map_size, save_debug=args.debug,
        )


if __name__ == "__main__":
    main()
