"""The game's asset kit, one file per pack: web/assets/game/packs/<pack>.json is the edited source.

  packs/<pack>.json   {"pack": kit.packs entry, "assets": {name: kit asset}, "lod": {name: lod.json asset}}
  edits.json          "kit": the values set by hand (pipeline/edits.py); they are laid over the packs' in kit.json only
  packs/_index.json   the rest of kit.json / lod.json (version, scenes, rules, budgets ...) and their key order
A stream that adds a pack adds one file; nobody edits kit.json, lod.json or ASSETS.md by hand: they are generated.
After a merge run `python tools/kitpacks.py` (regenerates all three). After a tool that writes kit.json / lod.json
directly (tools/blender/*.py) run `python tools/kitpacks.py explode` (syncs them back into packs/).
tests/test_kitpacks.py fails when the generated files drift from packs/."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import edits as E  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "web/assets/game"
KIT_OWN = ("packs", "assets", "total_bytes")  # kit.json keys made from the pack files (placeholders in _index.json)


def dumps(j) -> str:
    return json.dumps(j, indent=1, ensure_ascii=False) + "\n"


def explode(kit: dict, lod: dict, out: Path = OUT):
    """Write packs/*.json (and _index.json) from kit / lod dicts; pack files of packs that are gone are removed."""
    d = out / "packs"
    d.mkdir(exist_ok=True)
    for what, assets in (("kit", kit["assets"]), ("lod", lod["assets"])):
        lost = sorted(n for n, a in assets.items() if a["pack"] not in kit["packs"])
        if lost:
            raise SystemExit(f"kitpacks: {what} assets of a pack that is not in kit.json packs: {lost[:5]}")
    index = {"kit": {k: None if k in KIT_OWN else v for k, v in kit.items()},
             "lod": {k: None if k == "assets" else v for k, v in lod.items()}}
    (d / "_index.json").write_text(dumps(index))
    for pack, p in kit["packs"].items():
        (d / f"{pack}.json").write_text(dumps({
            "pack": p,
            "assets": {n: E.strip({**a, "life": dict(a["life"])} if a.get("life") else dict(a)) for n, a in sorted(kit["assets"].items()) if a["pack"] == pack},
            "lod": {n: a for n, a in sorted(lod["assets"].items()) if a["pack"] == pack}}))
    for f in d.glob("*.json"):
        if f.stem != "_index" and f.stem not in kit["packs"]:
            f.unlink()


def gather(out: Path = OUT) -> tuple:
    """(kit, lod) dicts assembled from packs/ : packs and assets sorted by name, total_bytes recomputed."""
    d = out / "packs"
    index = json.loads((d / "_index.json").read_text())
    files = {f.stem: json.loads(f.read_text()) for f in sorted(d.glob("*.json")) if f.stem != "_index"}
    packs = {n: f["pack"] for n, f in files.items()}
    assets = E.overlay_all(dict(sorted(a for f in files.values() for a in f["assets"].items())),
                           E.check_all(E.load(out / "edits.json"), "kit").get("kit", {}))
    lods = dict(sorted(a for f in files.values() for a in f["lod"].items()))
    made = {"packs": packs, "assets": assets, "total_bytes": sum(p["bytes"] for p in packs.values())}
    return ({k: made.get(k, v) if k in KIT_OWN else v for k, v in index["kit"].items()},
            {k: lods if k == "assets" else v for k, v in index["lod"].items()})


def write_table(kit: dict, out: Path = OUT):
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


def write(kit: dict, lod: dict, out: Path = OUT):
    """packs/*.json from the dicts, then kit.json, lod.json and ASSETS.md from packs/ (so they are always its output)."""
    kit = {**kit, "packs": dict(sorted(kit["packs"].items()))}
    kit["total_bytes"] = sum(p["bytes"] for p in kit["packs"].values())
    explode(kit, lod, out)
    kit, lod = gather(out)
    (out / "kit.json").write_text(dumps(kit))
    (out / "lod.json").write_text(dumps(lod))
    write_table(kit, out)


if __name__ == "__main__":
    if sys.argv[1:] == ["explode"]:
        explode(json.loads((OUT / "kit.json").read_text()), json.loads((OUT / "lod.json").read_text()))
    elif sys.argv[1:]:
        raise SystemExit(__doc__)
    write(*gather())
