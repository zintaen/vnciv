"""Split the people GLB (tools/blender/chars.py builds it whole) into the files the game streams, each <= 200 kB gz:

    people-base.glb.gz      skeleton, every clip, props and hats, the LOD2 figures (crowds far off)
    people-lod1.glb.gz      the LOD1 figures (crowds; the impostor atlas is rendered from them), LOD1_PART characters
    people-lod1b.glb.gz     ... per part in chars.py's order (b, c, ...: every part is eager, so each stays <= 200 kB)
    people-<id>.glb.gz      one character's LOD0 (near figures, the player), fetched on approach
    people-hair-<body>.glb.gz  that body's hair meshes and hair cards (with any LOD0 of the body)

Each part carries its own copy of the skeleton `root`, so chars.js binds a part's meshes to that part's bones.

    python3 tools/chars_split.py whole-people.glb.gz      # writes the parts next to chars.json and their rows in it

chars.py calls split() at the end of its export; run by hand only to re-split an existing whole file.
"""
import gzip
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glbsplit import gz as gzbytes, read_glb, subset  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "web/assets/game/chars"
LOD1_PART = 12  # characters per LOD1 part (~13 kB gz each)


def parts(raw: bytes) -> dict:
    """name → (keep predicate, with animations) for the whole people GLB."""
    j, _ = read_glb(raw)
    top = [j["nodes"][i] for i in j["scenes"][0]["nodes"]]
    ex = lambda n: n.get("extras", {})  # noqa: E731
    root = lambda n: n.get("name") == "root"  # noqa: E731
    out = {"people-base": (lambda n: root(n) or ex(n).get("kind") in ("prop", "lod2"), True)}
    lod1 = [ex(n)["id"] for n in top if ex(n).get("kind") == "lod1"]
    for k in range(0, len(lod1), LOD1_PART):
        ids = set(lod1[k:k + LOD1_PART])
        out["people-lod1" + ("" if k == 0 else chr(ord("a") + k // LOD1_PART))] = (lambda n, ids=ids: root(n) or (ex(n).get("kind") == "lod1" and ex(n).get("id") in ids), False)
    for n in top:
        k, i = ex(n).get("kind"), ex(n).get("id")
        if k == "char":
            out[f"people-{i}"] = (lambda m, i=i: root(m) or (ex(m).get("kind") == "char" and ex(m).get("id") == i), False)
        elif k in ("hair", "cards"):
            body = i.rsplit("_", 1)[1]
            out.setdefault(f"people-hair-{body}", (lambda m, b=body: root(m) or (ex(m).get("kind") in ("hair", "cards") and ex(m)["id"].endswith("_" + b)), False))
    return out


def split(raw: bytes, out: Path = OUT) -> dict:
    """Write the parts; return chars.json `files` rows for them (old people-*.glb.gz removed first)."""
    for old in out.glob("people*.glb.gz"):
        old.unlink()
    files = {}
    for name, (keep, anims) in parts(raw).items():
        glb = subset(raw, keep, anims)
        gz = gzbytes(glb)
        (out / f"{name}.glb.gz").write_bytes(gz)
        files[name] = {"file": f"{name}.glb.gz", "bytes": len(gz), "glb_bytes": len(glb)}
    return files


if __name__ == "__main__":
    files = split(gzip.decompress(Path(sys.argv[1]).read_bytes()))
    p = OUT / "chars.json"
    man = json.loads(p.read_text())
    man["files"] = {**{k: v for k, v in man["files"].items() if not k.startswith("people")}, **files}
    man["total_bytes"] = sum(f["bytes"] for k, f in man["files"].items() if k != "faces")
    p.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    for k, f in sorted(files.items()):
        print(f"{f['file']:<28} {f['bytes'] / 1024:6.0f} kB")
