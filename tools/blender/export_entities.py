"""Export every non-landmark catalog world entity to its own standalone GLB.gz at web/assets/game/entities/<name>.glb.gz.

    uv run python tools/blender/export_entities.py             # export all 274 entities + update kit.json & packs/
    uv run python tools/blender/export_entities.py --verify    # validate every exported file & kit.json field

Uses lossless top-level node extraction via tools/glbsplit.py on the freshly built scene packs so every mesh,
KHR_mesh_quantization attribute (_RM, _WIND, _LAMP, TEXCOORD_0, TANGENT), material, external tex/ URI, and node
extras matches the packed asset byte-for-byte, with < 24 MiB hard Cloudflare ceiling per file.
"""
import argparse
import gzip
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from glbsplit import gz, read_glb, subset  # noqa: E402
import kitpacks  # noqa: E402

CAT_DIR = ROOT / "web/data/catalog"
GAME = ROOT / "web/assets/game"
ENT_DIR = GAME / "entities"
WORLD_CATS = ("animal", "flora", "building", "structure", "prop", "vessel", "rail", "fx")
MAX_BYTES = 24 * 1024 * 1024


def catalog_entity_models() -> dict[str, str]:
    """Return {model_name: category} for every non-landmark world entity in web/data/catalog/*.json."""
    models = {}
    for cat in WORLD_CATS:
        p = CAT_DIR / f"{cat}.json"
        if not p.exists():
            continue
        data = json.loads(p.read_text())
        for it in data.get("archetypes", []):
            m = (it.get("visual") or {}).get("model")
            if m and not m.startswith("lma_"):
                models[m] = cat
    return dict(sorted(models.items()))


def _validate_single_glb(raw: bytes, name: str):
    j, _ = read_glb(raw)
    nodes = j.get("nodes") or []
    assert len(nodes) >= 1 and nodes[0].get("name") == name, f"{name}: unexpected root nodes {nodes[:2]}"
    assert "meshes" in j and j["meshes"], f"{name}: missing meshes"
    assert "KHR_mesh_quantization" in (j.get("extensionsRequired") or []), f"{name}: missing KHR_mesh_quantization"


def export_all(only_ids=None, dry=False, verify=False):
    kit_path = GAME / "kit.json"
    lod_path = GAME / "lod.json"
    kit = json.loads(kit_path.read_text())
    lod = json.loads(lod_path.read_text())

    models = catalog_entity_models()
    if only_ids:
        models = {k: v for k, v in models.items() if k in only_ids}
    missing = [m for m in models if m not in kit["assets"]]
    if missing:
        raise SystemExit(f"export_entities: missing from kit.json: {missing[:10]}")

    by_pack = {}
    for m in models:
        by_pack.setdefault(kit["assets"][m]["pack"], []).append(m)

    if not dry:
        ENT_DIR.mkdir(parents=True, exist_ok=True)
    exported = {}
    max_gz = 0
    max_name = ""

    for pack, names in sorted(by_pack.items()):
        pack_file = GAME / kit["packs"][pack]["file"]
        raw_pack = gzip.decompress(pack_file.read_bytes())
        for name in names:
            raw = subset(raw_pack, lambda n, target=name: n.get("name") == target, anims=False)
            _validate_single_glb(raw, name)
            compressed = gz(raw)
            if len(compressed) >= MAX_BYTES or len(raw) >= MAX_BYTES:
                raise SystemExit(f"export_entities: {name} exceeds 24 MiB ceiling ({len(compressed)} B gz / {len(raw)} B raw)")
            rel = f"entities/{name}.glb.gz"
            out_path = GAME / rel
            if verify:
                assert out_path.exists(), f"missing {rel}"
                _validate_single_glb(gzip.decompress(out_path.read_bytes()), name)
                assert kit["assets"][name].get("standalone_file") == rel, f"{name}: standalone_file mismatch"
            elif not dry:
                out_path.write_bytes(compressed)
            exported[name] = rel
            if len(compressed) > max_gz:
                max_gz = len(compressed)
                max_name = name

    if not dry and not verify:
        if not only_ids:
            keep_files = {f"{name}.glb.gz" for name in exported}
            for old in ENT_DIR.glob("*.glb.gz"):
                if old.name not in keep_files:
                    old.unlink()
        for name, rel in exported.items():
            kit["assets"][name]["standalone_file"] = rel
        kitpacks.write(kit, lod, GAME)

    print(f"export_entities: {'verified' if verify else 'exported'} {len(exported)} standalone entities "
          f"(max {max_name} = {max_gz} B gz < {MAX_BYTES} B)")


def main():
    ap = argparse.ArgumentParser(description="Export standalone world entities to web/assets/game/entities/<name>.glb.gz")
    ap.add_argument("--ids", help="Comma-separated asset names to export")
    ap.add_argument("--dry", action="store_true", help="Validate extraction without writing files")
    ap.add_argument("--verify", action="store_true", help="Verify existing entities/*.glb.gz and kit.json")
    a = ap.parse_args()
    only = set(a.ids.split(",")) if a.ids else None
    export_all(only_ids=only, dry=a.dry, verify=a.verify)


if __name__ == "__main__":
    main()
