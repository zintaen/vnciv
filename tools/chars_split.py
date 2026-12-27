"""Split the people GLB (tools/blender/chars.py builds it whole) into the files the game streams, each <= 200 kB gz:

    people-base.glb.gz      skeleton, every clip, props and hats, the LOD2 figures (crowds far off), but the lazy parts'
    people-air.glb.gz       a lazy part: the clips off the ground: jump, fall, swim (chars.py `file`), fetched at first need
    people-lod1.glb.gz      the LOD1 figures (crowds; the impostor atlas is rendered from them), LOD1_PART characters
    people-lod1b.glb.gz     ... per part in chars.py's order (b, c, ...: every part is eager, so each stays <= 200 kB)
    people-<id>.glb.gz      one character's LOD0 (near figures, the player), fetched on approach
    people-hair-<body>.glb.gz  that body's compact hair meshes (with any LOD0 of the body)
    people-hair-cards-<body>*.glb.gz  lazy alpha-card hair strips ("real" quality, fetched on demand)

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
LOD1_PART = 6  # characters per LOD1/LOD2 part (64 chars -> 10 packs people-lod1..lod1j matching BASE_FILES)
CARDS_PART = 1  # hair-card meshes per lazy part (each <= 200 kB gz)


def lazy_of(man: dict) -> dict:
    """The lazy parts in a chars.json: part name → the clips and props (ids) it carries (their `file`)."""
    out = {}
    for k in ("clips", "props"):
        for n, m in man.get(k, {}).items():
            if m.get("file"):
                out.setdefault(m["file"], set()).add(n)
    return out


def parts(raw: bytes, lazy: dict | None = None) -> dict:
    """name → (keep predicate, animations: True or a name predicate) for the whole people GLB; lazy: lazy_of()."""
    j, _ = read_glb(raw)
    top = [j["nodes"][i] for i in j["scenes"][0]["nodes"]]
    ex = lambda n: n.get("extras", {})  # noqa: E731
    root = lambda n: n.get("name") == "root"  # noqa: E731
    away = set().union(*(lazy or {}).values())
    out = {"people-base": (lambda n: root(n) or (ex(n).get("kind") == "prop" and ex(n).get("id") not in away), lambda a: a not in away)}
    for name, ids in (lazy or {}).items():
        out[name] = (lambda n, ids=ids: root(n) or (ex(n).get("kind") == "prop" and ex(n).get("id") in ids), lambda a, ids=ids: a in ids)
    lod1 = [ex(n)["id"] for n in top if ex(n).get("kind") == "lod1"]
    for k in range(0, len(lod1), LOD1_PART):
        ids = set(lod1[k:k + LOD1_PART])
        out["people-lod1" + ("" if k == 0 else chr(ord("a") + k // LOD1_PART))] = (lambda n, ids=ids: root(n) or (ex(n).get("kind") in ("lod1", "lod2") and ex(n).get("id") in ids), False)
    cards_by_body = {}
    for n in top:
        k, i = ex(n).get("kind"), ex(n).get("id")
        if k == "char":
            out[f"people-{i}"] = (lambda m, i=i: root(m) or (ex(m).get("kind") == "char" and ex(m).get("id") == i), False)
        elif k == "hair":
            body = i.rsplit("_", 1)[1]
            out.setdefault(f"people-hair-{body}", (lambda m, b=body: root(m) or (ex(m).get("kind") == "hair" and ex(m)["id"].endswith("_" + b)), False))
        elif k == "cards":
            body = i.rsplit("_", 1)[1]
            cards_by_body.setdefault(body, []).append(i)
    card_part_of = {}
    for body, cids in sorted(cards_by_body.items()):
        for k in range(0, len(cids), CARDS_PART):
            ids = set(cids[k:k + CARDS_PART])
            pname = f"people-hair-{cids[k].replace('_', '-')}" if CARDS_PART == 1 else (f"people-hair-cards-{body}" + ("" if k == 0 else chr(ord("a") + k // CARDS_PART)))
            out[pname] = (lambda m, ids=ids: root(m) or (ex(m).get("kind") == "cards" and ex(m).get("id") in ids), False)
            for cid in ids:
                card_part_of[cid] = pname
    parts.card_part_of = card_part_of
    return out


def split(raw: bytes, out: Path = OUT, lazy: dict | None = None, hair_meta: dict | None = None) -> dict:
    """Write the parts; return chars.json `files` rows for them (old people-*.glb.gz removed first)."""
    for old in out.glob("people*.glb.gz"):
        old.unlink()
    files = {}
    p_map = parts(raw, lazy)
    if hair_meta is not None:
        for cid, pname in getattr(parts, "card_part_of", {}).items():
            if cid in hair_meta:
                hair_meta[cid]["file"] = pname
    for name, (keep, anims) in p_map.items():
        glb = subset(raw, keep, anims)
        gz = gzbytes(glb)
        (out / f"{name}.glb.gz").write_bytes(gz)
        files[name] = {"file": f"{name}.glb.gz", "bytes": len(gz), "glb_bytes": len(glb)}
    return files


if __name__ == "__main__":
    p = OUT / "chars.json"
    man = json.loads(p.read_text())
    files = split(gzip.decompress(Path(sys.argv[1]).read_bytes()), lazy=lazy_of(man), hair_meta=man.get("hair"))
    man["files"] = {**{k: v for k, v in man["files"].items() if not k.startswith("people")}, **files}
    man["total_bytes"] = sum(f["bytes"] for k, f in man["files"].items() if k != "faces")
    p.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    for k, f in sorted(files.items()):
        print(f"{f['file']:<28} {f['bytes'] / 1024:6.0f} kB")
