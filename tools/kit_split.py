"""Split the tier-A landmark packs (lma-<scene>, lma-vn-<site>) into one pack per landmark, LOD levels included, so the
game streams each landmark by proximity after the first frame instead of one 0.8 MB file before it.

    python tools/kit_split.py            # after tools/blender/vnkit_lm.py and tools/lod.py (which build whole packs)

A pack lma-hn with lma_hoalo, lma_thaprua … becomes lma-hn-hoalo.glb.gz, lma-hn-thaprua.glb.gz … (gzip of the same
nodes, byte-identical buffers: tools/glbsplit.py) and lod/lma-hn-hoalo-l1.glb.gz …; kit.json (packs, assets[].pack,
scenes, total_bytes, and the node extras the world build reads: landmark.rail/hide) and lod.json (assets[].pack,
lods[].file/bytes) follow. A pack of one landmark stays as it is.
Run again after a rebuild: a whole pack replaces its earlier parts.
"""
import gzip
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glbsplit import read_glb, subset  # noqa: E402

EXTRAS = ("rail", "hide")  # node extras world.js reads while it builds (a rail deck; the blocks a model replaces)
OUT = Path(__file__).resolve().parent.parent / "web/assets/game"


def gz(data: bytes) -> bytes:
    return gzip.compress(data, 9, mtime=0)


def write_table(kit: dict, out: Path):
    """ASSETS.md's "## Assets" section from kit.json, as tools/blender/vnkit.py write_table makes it (the packs changed)."""
    path = out / "ASSETS.md"
    head = path.read_text().split("## Assets")[0] if path.exists() else "# Role-play asset kit\n\n"
    rows = [f"## Assets (mirrors kit.json; total {kit['total_bytes'] / 1024:.0f} kB)\n"]
    for pack, v in kit["packs"].items():
        rows.append(f"\n### `{pack}` — {v['file']}, {v['bytes'] / 1024:.1f} kB ({len(v['assets'])} assets)\n\n"
                    "| asset | size x×y×z m | tris | paints | what |\n|---|---|---|---|---|")
        for n in v["assets"]:
            a = kit["assets"][n]
            paints = {(): "—", (1,): "A", (2,): "B", (1, 2): "A+B"}[tuple(a["tint"])]
            rows.append(f"| `{n}` | {'×'.join(f'{x:.1f}' for x in a['size'])} | {a['tris']} | {paints} | {a['note']} |")
    path.write_text(head + "\n".join(rows) + "\n")


def split(out: Path = OUT) -> list:
    kit_p, lod_p = out / "kit.json", out / "lod.json"
    kit, lod = json.loads(kit_p.read_text()), json.loads(lod_p.read_text())
    done = []
    for pack, p in sorted(kit["packs"].items()):
        if not pack.startswith("lma-") or len(p["assets"]) < 2:
            continue
        for old in [k for k in kit["packs"] if k.startswith(pack + "-") and k not in p["assets"]]:  # an earlier split
            for f in [kit["packs"][old]["file"], *(f"lod/{old}-l{lv}.glb.gz" for lv in (1, 2, 3))]:
                (out / f).unlink(missing_ok=True)
            del kit["packs"][old]
        src = {0: gzip.decompress((out / p["file"]).read_bytes())}
        for lv in (1, 2, 3):
            f = out / f"lod/{pack}-l{lv}.glb.gz"
            if f.exists():
                src[lv] = gzip.decompress(f.read_bytes())
        names = {lv: {n.get("name") for n in read_glb(b)[0]["nodes"]} for lv, b in src.items()}
        parts = []
        for a in p["assets"]:
            name = f"{pack}-{a.removeprefix('lma_')}"
            files = {}
            for lv, b in src.items():
                if a not in names[lv]:
                    continue
                glb = subset(b, lambda n: n.get("name") == a)
                f = f"{name}.glb.gz" if lv == 0 else f"lod/{name}-l{lv}.glb.gz"
                data = gz(glb)
                (out / f).write_bytes(data)
                files[lv] = (f, len(data), len(glb))
            kit["packs"][name] = {"file": files[0][0], "bytes": files[0][1], "glb_bytes": files[0][2], "assets": [a]}
            kit["assets"][a]["pack"] = name
            e = lod["assets"].get(a)
            if e:
                e["pack"] = name
                e["lods"] = [{**l, "file": files[l["level"]][0], "bytes": files[l["level"]][1]} for l in e["lods"] if l["level"] in files]
            parts.append(name)
        (out / p["file"]).unlink()
        for lv in (1, 2, 3):
            (out / f"lod/{pack}-l{lv}.glb.gz").unlink(missing_ok=True)
        del kit["packs"][pack]
        for sc, lst in kit["scenes"].items():
            if pack in lst:
                i = lst.index(pack)
                kit["scenes"][sc] = [x for x in lst[:i] if not x.startswith(pack + "-")] + parts + [x for x in lst[i + 1:] if not x.startswith(pack + "-")]
        done.append((pack, parts))
    for pack, p in kit["packs"].items():  # what world.js reads at build time comes from kit.json, not the model (streamed later)
        if pack.startswith("lma-"):
            j, _ = read_glb(gzip.decompress((out / p["file"]).read_bytes()))
            for n in j["nodes"]:
                for k in EXTRAS:
                    if n.get("name") in kit["assets"] and k in n.get("extras", {}):
                        kit["assets"][n["name"]].setdefault("landmark", {})[k] = n["extras"][k]
    kit["packs"] = dict(sorted(kit["packs"].items()))
    kit["total_bytes"] = sum(p["bytes"] for p in kit["packs"].values())
    for f, j in ((kit_p, kit), (lod_p, lod)):
        f.write_text(json.dumps(j, indent=1, ensure_ascii=False) + "\n")
    write_table(kit, out)
    return done


if __name__ == "__main__":
    for pack, parts in split():
        print(f"{pack} → {len(parts)} packs: {', '.join(parts)}")
    assert not [k for k in json.loads((OUT / "kit.json").read_text())["packs"] if re.fullmatch(r"lma-[a-z]+", k)], "a scene pack left whole"
