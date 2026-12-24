"""Rebuild the distance models (people-lod1*.glb.gz: LOD1 + LOD2, six characters a pack) from the current clothes.

`integrate_npc_batch.py` builds only the near figures; run this after it when clothes change shape. One pack per process:
  for k in $(seq 0 10); do blender -b --factory-startup -P tools/blender/photoreal/build_npc_lods.py -- --part $k --out-dir DIR; done
Then copy the packs into web/assets/game/chars and run with `--finalize` (sizes and triangle counts into chars.json).
"""
import argparse
import gzip
import json
import struct
import sys
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT / "tools" / "blender"), str(ROOT / "tools")]
import chars as CH  # noqa: E402
from chars_split import LOD1_PART, OUT, gzbytes  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

# the box every shipped pack is quantized in (chars.build_people: CDN_CTR, CDN_HALF)
CTR, HALF = [0.00014859437942504883, 0.8045068979263306, -0.006241127848625183], 0.8159632682800293


def name_of(k: int) -> str:
    return "people-lod1" + ("" if k == 0 else chr(ord("a") + k))


def build(k: int, out: Path) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    col, g, nodes = bpy.context.scene.collection, CH.GLB(), {}
    for b, p, pos in CH.BONES:
        rel = Vector(pos) - (CH.REST[p] if p else Vector((0, 0, 0)))
        nodes[b] = g.node(b, nodes[p] if p else None, translation=list(rel) if rel.length > 0 else None)
    skin = g.skin([nodes[b] for b, _, _ in CH.BONES],
                  [CH.col_m(Matrix.Translation(Vector(CTR) - CH.REST[b]) @ Matrix.Diagonal((HALF, HALF, HALF, 1))) for b, _, _ in CH.BONES])
    for cid, bid, fn, meta in CH.CHARS[k * LOD1_PART:(k + 1) * LOD1_PART]:
        D, _ = CH.dress(cid, bid, fn, meta)
        if bid in CH.SWAP and not meta.get("headwrap") and meta.get("hair") != "shaved":
            CH.hair(D, meta["hair"], meta["hair_col"], cover=False, female=CH.BODIES[bid]["gender"] < 0.5)
        for lod in (1, 2):
            m = CH.lod_mesh(D, lod, col, f"{cid}_lod{lod}")
            assert abs(m["V"] - CTR).max() <= HALF, f"{cid}: outside the quantization box"
            mi, _, tris = g.skinned(cid, m, CTR, HALF)
            g.node(f"{cid}_lod{lod}", None, mesh=mi, skin=skin, extras={"kind": f"lod{lod}", "id": cid})
            print(f"  {cid} lod{lod}: {tris} tris")
    (out / f"{name_of(k)}.glb.gz").write_bytes(gzbytes(g.write(None)))


def finalize() -> None:
    p = OUT / "chars.json"
    man = json.loads(p.read_text())
    for k in range(-(-len(CH.CHARS) // LOD1_PART)):
        gz = (OUT / f"{name_of(k)}.glb.gz").read_bytes()
        raw = gzip.decompress(gz)
        j = json.loads(raw[20:20 + struct.unpack_from("<I", raw, 12)[0]])
        man["files"][name_of(k)] = {"file": f"{name_of(k)}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw)}
        for n in j["nodes"]:
            e = n.get("extras", {})
            if e.get("kind") in ("lod1", "lod2"):
                prim = j["meshes"][n["mesh"]]["primitives"][0]
                man["characters"][e["id"]][e["kind"] + "_tris"] = j["accessors"][prim["indices"]]["count"] // 3
    man["total_bytes"] = sum(f["bytes"] for k, f in man["files"].items() if k != "faces")
    p.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    CH.write_table(man)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--part", type=int)
    ap.add_argument("--out-dir", type=Path)
    ap.add_argument("--finalize", action="store_true")
    a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
    finalize() if a.finalize else build(a.part, a.out_dir)
