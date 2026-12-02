"""Build-time LOD tiers for role-play assets: one authored high-detail asset → LOD0..LOD3 + texture tiers.

  uv run --with pillow python tools/lod.py SRC.glb[.gz] --pack NAME [--kind kit|textured] [--class prop]
      [--tiers 1,2,3] [--encoder DIR] [--out web/assets/game] [--manifest OUT/lod.json]

kit (vertex-colour packs from tools/blender/vnkit.py): LOD0 is the source pack itself, untouched; LOD1..3 are written
as OUT/lod/<pack>-l<N>.glb.gz in the kit's exact format (assets.js parsePack reads them unchanged, same asset names).
textured (glTF with UVs and baseColor / normal / metallicRoughness images): every level, LOD0 included, is written
without its images as OUT/lod/<pack>-l<N>.glb.gz; each lower level gets a normal map baked from the high-poly; every
map is written as WebP tiers (full, 1/2, 1/4, 1/8 size) and, with --encoder (the ktx2-encoder npm package dir, as for
tools/game_textures.py), KTX2 twins with mipmaps. Decimation and baking run in Blender (tools/blender/lod.py).

The asset's entries are merged into the manifest (OUT/lod.json, keyed by asset name; other assets kept), whose
"budgets" are the rules below. An authored LOD0 over its class cap (triangles or texture size) fails the build."""
import argparse, gzip, io, json, os, shutil, subprocess, sys, tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools" / "blender"))
from glb import read_glb  # noqa: E402
sys.path.insert(0, str(ROOT / "tools"))
from kitpacks import gather, write  # noqa: E402

OUT = ROOT / "web/assets/game"
BLENDER = shutil.which("blender") or "/opt/homebrew/bin/blender"
BUDGETS = {
    # share: the level's triangles / LOD0's; screen: the level is used while the asset's bounding-sphere diameter
    # covers at least this fraction of the view height (at refViewH pixels or more; lower views scale it down);
    # cull: connected parts smaller than this × the asset's extent are dropped; minTris: the floor per part left
    "lod": [{"level": 0, "share": 1.0, "screen": 0.25, "cull": 0}, {"level": 1, "share": 0.5, "screen": 0.10, "cull": 0.02},
            {"level": 2, "share": 0.2, "screen": 0.04, "cull": 0.05}, {"level": 3, "share": 0.06, "screen": 0, "cull": 0.1}],
    "minTris": 12, "refViewH": 1080, "texLevels": 4, "minTex": 16,
    # authored LOD0 caps per asset class: triangles and the largest source texture side
    "classes": {"prop": {"tris": 3000, "tex": 1024}, "vehicle": {"tris": 6000, "tex": 1024},
                "human": {"tris": 10000, "tex": 2048}, "building": {"tris": 12000, "tex": 2048},
                "landmark": {"tris": 40000, "tex": 2048}},
    "tiers": {
        # scene triangles include the shadow pass (measured 2026-11-30: real 1.35-1.56 M, phone clean 327-335 k,
        # desktop clean 0.76-1.02 M; frame time well under target, so the budgets are the measurements + headroom)
        "real": {"lodBias": 0, "maxTex": 2048, "sceneTris": 1600000, "drawCalls": 1000, "texMB": 256,
                 "memMB": 400, "frameMs": 8, "device": "desktop / recent laptop GPU"},
        "clean": {"lodBias": 1, "maxTex": 512, "sceneTris": 350000, "drawCalls": 250, "texMB": 48,
                  "memMB": 300, "gpuMB": 100, "frameMs": 16, "device": "phone, measured with 4x CPU throttle"},
        "clean_desktop": {"lodBias": 1, "maxTex": 512, "sceneTris": 1100000, "drawCalls": 500, "texMB": 48,
                          "memMB": 400, "frameMs": 16, "device": "weak desktop / laptop in the clean tier (wider view)"},
    },
}
RULES = (
    "One authored high-detail asset per model; LOD1..LOD3 are made from it at build time (Blender collapse decimation "
    "to 50 % / 20 % / 6 % of LOD0's triangles after dropping connected parts smaller than 2 % / 5 % / 10 % of the asset's "
    "extent, never under 12 triangles per part left, since forcing a box below that makes spikes; a level that does not drop below the level before is "
    "left out, in triangles or, for a kit pack, in gzip bytes). Levels are fetched one file per pack and level, when "
    "an instance first falls in that level's band (assets.js needLevel), never all up front. Levels switch by the asset's projected size: LOD0 while its bounding-sphere diameter covers >= 25 % of "
    "the view height, LOD1 >= 10 %, LOD2 >= 4 %, LOD3 below (fractions at a 1080 px tall view; smaller views scale the "
    "fraction down by viewH / 1080, so phones switch sooner). At 4 % of a 1080 px view an asset is ~43 px tall, where "
    "6 % of its triangles still keep the silhouette. Tier 'real' (near-photoreal PBR, desktop, <= 8 ms/frame) uses the "
    "levels as they are and textures up to 2048 px; tier 'clean' (light, weak devices, <= 16 ms/frame on a phone with "
    "4x CPU throttle) shifts every asset one level coarser (lodBias 1) and caps textures at 512 px. Scene totals (shadow pass included): "
    "real <= 1.6 M triangles, <= 1000 draw calls, <= 256 MB of GPU textures; clean on a phone <= 350 k triangles, <= 250 "
    "draw calls (the throttled CPU is the limit: ~40 us per draw call), <= 48 MB of textures; clean on a desktop <= 1.1 M "
    "triangles, <= 500 draw calls; memory B (true JS peak + ArrayBuffers held + DOM side, tools/perf_heap.py) <= 400 MB on a desktop, <= 300 MB and <= 100 MB of GPU buffers + textures on a phone "
    "(dequantized kit geometry costs ~40 B per vertex). Authored LOD0 caps by class (triangles / largest texture "
    "side): prop 3 k / 1024, vehicle 6 k / 1024, human 10 k / 2048, building 12 k / 2048, landmark 40 k / 2048. "
    "No Draco or meshopt (both need a WebAssembly decoder the CSP forbids): gzip + KHR_mesh_quantization for kit "
    "packs, gzip for textured GLBs; textures as WebP tiers (the GPU makes their mipmaps) and, when encoded, KTX2 with "
    "a full mip chain for pages that allow the Basis transcoder. Plants with leaf cards (TEXCOORD_0 + _WIND, "
    "tools/blender/vnkit_c_foliage.py): the cards are thinned, not collapsed (crossed partners first, one card per clump "
    "or rice hill, then whole clumps by a seeded hash, leaf blades such as palm fronds down to 30 % at most, the kept ones grown up to x1.5 so the crown keeps its cover); "
    "a plant 3 m or taller ends in an impostor: its last level is two crossed cards textured from orthographic renders "
    "of LOD0 (front and side) in a small atlas per pack, lod/<pack>-imp.webp (tools/blender/impostor.py).")


def fail(msg):
    raise SystemExit(f"lod.py: {msg}")


def mesh_tris(js):
    """{node name: triangles} for every mesh node."""
    out = {}
    for n in js.get("nodes", []):
        if "mesh" in n:
            t = 0
            for p in js["meshes"][n["mesh"]]["primitives"]:
                a = p.get("indices", p["attributes"]["POSITION"])
                t += js["accessors"][a]["count"] // 3
            out[n.get("name", f"node{len(out)}")] = t
    return out


def image(js, bin_, tex):
    """The PIL image a textureInfo points at (embedded in the GLB)."""
    v = js["bufferViews"][js["images"][js["textures"][tex["index"]]["source"]]["bufferView"]]
    o = v.get("byteOffset", 0)
    return Image.open(io.BytesIO(bin_[o:o + v["byteLength"]]))


def source_maps(js, bin_, node_name):
    """{map: (PIL image, colour space)} of the node's first material: baseColor, normal, orm."""
    n = next(n for n in js["nodes"] if n.get("name") == node_name)
    mi = js["meshes"][n["mesh"]]["primitives"][0].get("material")
    if mi is None:
        return {}
    m, out = js["materials"][mi], {}
    pbr = m.get("pbrMetallicRoughness", {})
    for key, tex, cs in [("baseColor", pbr.get("baseColorTexture"), "srgb"), ("normal", m.get("normalTexture"), "linear"),
                         ("orm", pbr.get("metallicRoughnessTexture"), "linear")]:
        if tex:
            out[key] = (image(js, bin_, tex), cs)
    return out


def tex_tiers(img, cs, stem, out, ktx_jobs, tmp):
    """WebP tiers (full, 1/2, 1/4, 1/8) of one map; KTX2 jobs queued when encoding. → manifest entries."""
    img = img.convert("RGBA" if img.mode in ("RGBA", "LA", "P") else "RGB")
    entries = []
    for k in range(BUDGETS["texLevels"]):
        w, h = img.width >> k, img.height >> k
        if min(w, h) < BUDGETS["minTex"]:
            break
        im = img if k == 0 else img.resize((w, h), Image.LANCZOS)
        f = f"lod/{stem}-{k}.webp"
        im.save(out / f, quality=80 if cs == "srgb" else 90, method=6)
        e = {"level": k, "file": f, "size": max(w, h), "bytes": (out / f).stat().st_size, "colorSpace": cs}
        if ktx_jobs is not None and w == h:  # (the encoder script takes square images)
            raw = tmp / f"{stem}-{k}.rgba"
            raw.write_bytes(im.convert("RGBA").tobytes())  # top row first: glTF's v=0 (three's flipY false)
            e["ktx2"] = f.replace(".webp", ".ktx2")
            ktx_jobs.append(({"raw": str(raw), "out": str(out / e["ktx2"]), "size": w, "opts": None}, cs, stem, e))
        entries.append(e)
    return entries


def encode_ktx2(jobs, encoder, tmp):
    sys.path.insert(0, str(ROOT / "tools"))
    from game_textures import ENCODE_JS, opts  # the same Basis settings as the detail textures
    for job, cs, stem, _ in jobs:
        job["opts"] = opts("albedo") if cs == "srgb" else {**opts("normal"), "isNormalMap": stem.endswith("normal")}
    (tmp / "jobs.json").write_text(json.dumps([j[0] for j in jobs]))
    subprocess.run(["node", "--input-type=module", "-e", ENCODE_JS, os.path.abspath(encoder), str(tmp / "jobs.json")],
                   check=True, stdout=subprocess.DEVNULL)
    for job, _, _, e in jobs:
        e["ktx2Bytes"] = Path(job["out"]).stat().st_size


def gz(src, dst):
    data = gzip.compress(Path(src).read_bytes(), 9, mtime=0)
    Path(dst).write_bytes(data)
    return len(data)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("src")
    ap.add_argument("--pack", required=True)
    ap.add_argument("--kind", choices=["kit", "textured"], default="kit")
    ap.add_argument("--class", dest="cls", choices=sorted(BUDGETS["classes"]), default="prop")
    ap.add_argument("--tiers", default="1,2,3")
    ap.add_argument("--encoder")
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--manifest")
    ap.add_argument("--atlas", default=str(OUT / "tex/foliage-1024.webp"))  # leaf cards: impostor renders (kit plants)
    a = ap.parse_args()
    out, src = Path(a.out).resolve(), Path(a.src).resolve()
    man_path = Path(a.manifest).resolve() if a.manifest else out / "lod.json"
    levels = sorted({int(x) for x in a.tiers.split(",")})
    if not set(levels) <= {1, 2, 3}:
        fail("--tiers takes levels 1..3")
    data = src.read_bytes()
    data = gzip.decompress(data) if src.suffix == ".gz" else data
    js, bin_ = read_glb(data)

    # budgets: the authored LOD0 against its class caps
    cap = BUDGETS["classes"][a.cls]
    tris = mesh_tris(js)
    over = {n: t for n, t in tris.items() if t > cap["tris"]}
    if over:
        fail(f"LOD0 over the '{a.cls}' cap of {cap['tris']} triangles: {over}; simplify the source or pick its class")
    maps = {n: source_maps(js, bin_, n) for n in tris} if a.kind == "textured" else {}
    big = {f"{n}.{k}": max(im.size) for n, m in maps.items() for k, (im, _) in m.items() if max(im.size) > cap["tex"]}
    if big:
        fail(f"source textures over the '{a.cls}' cap of {cap['tex']} px: {big}")

    tmp = Path(tempfile.mkdtemp(prefix="lod-"))
    try:
        (tmp / "src.glb").write_bytes(data)
        per = lambda k: ",".join(str(BUDGETS["lod"][lv][k]) for lv in (1, 2, 3))
        size = max([max(im.size) for m in maps.values() for im, _ in m.values()] or [1024])
        cmd = [BLENDER, "-b", "--factory-startup", "-P", str(ROOT / "tools/blender/lod.py"), "--",
               "--src", str(tmp / "src.glb"), "--kind", a.kind, "--pack", a.pack, "--out", str(tmp),
               "--stats", str(tmp / "stats.json"), "--levels", ",".join(map(str, levels)), "--shares", per("share"), "--cull", per("cull"),
               "--min-tris", str(BUDGETS["minTris"]), "--bake-size", str(size)] + (["--atlas", a.atlas] if a.kind == "kit" and Path(a.atlas).exists() else [])
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode or not (tmp / "stats.json").exists():
            fail(f"Blender failed:\n{r.stdout[-3000:]}\n{r.stderr[-3000:]}")
        stats = json.loads((tmp / "stats.json").read_text())

        (out / "lod").mkdir(parents=True, exist_ok=True)
        for old in (out / "lod").glob(f"{a.pack}-*"):  # this pack's previous outputs
            old.unlink()
        files = {}  # level → (file, bytes)
        if a.kind == "kit":
            try:
                files[0] = (src.relative_to(out).as_posix(), src.stat().st_size)
            except ValueError:
                fail(f"a kit source must be a pack inside {out}")
        for lv in [0] + levels:
            p = tmp / f"{a.pack}-l{lv}.glb"
            if p.exists() and not (a.kind == "kit" and lv == 0):
                f = f"lod/{a.pack}-l{lv}.glb.gz"
                files[lv] = (f, gz(p, out / f))
        if a.kind == "kit":  # a coarser file that is not smaller than the finer one saves no download: left out (the
            # finer level then covers its band; the people pack's L1 gzipped to 54.6 kB against LOD0's 54.4 kB)
            for lv in sorted(files)[1:]:
                prev = max(k for k in files if k < lv)
                if files[lv][1] >= files[prev][1]:
                    (out / files.pop(lv)[0]).unlink()
        imp = tmp / f"{a.pack}-imp.png"
        if imp.exists():  # plants' impostor renders (tools/blender/impostor.py): one small atlas per pack
            f = out / f"lod/{a.pack}-imp.webp"
            Image.open(imp).save(f, "WEBP", quality=85, alpha_quality=100, method=6)
        ktx = [] if a.encoder else None
        assets = {}
        for name, st in stats.items():
            lods = [{"level": int(lv), "file": files[int(lv)][0], "tris": v["tris"], "verts": v["verts"],
                     "bytes": files[int(lv)][1], "screen": BUDGETS["lod"][int(lv)]["screen"]}
                    for lv, v in sorted(st["lods"].items(), key=lambda x: int(x[0])) if int(lv) in files]
            e = {"pack": a.pack, "kind": a.kind, "class": a.cls, "radius": st["radius"], "lods": lods}
            if st.get("impostor"):  # (its last level: crossed cards textured from this render atlas)
                e["impostor"] = {"level": max(l["level"] for l in lods), "file": st["impostor"], "bytes": (out / st["impostor"]).stat().st_size}
            if a.kind == "textured":
                m = dict(maps.get(name, {}))
                for lv, png in st.get("baked", {}).items():
                    m[f"normal_l{lv}"] = (Image.open(png), "linear")
                e["tex"] = {k: tex_tiers(im, cs, f"{a.pack}-{name}-{k}", out, ktx, tmp) for k, (im, cs) in sorted(m.items())}
            assets[name] = e
        if ktx:
            encode_ktx2(ktx, a.encoder, tmp)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    own = man_path == out / "lod.json"  # the manifest of the game's packs is generated from packs/ (tools/kitpacks.py)
    man = (gather(out)[1] if own else json.loads(man_path.read_text())) if own or man_path.exists() else {}
    kept = {n: v for n, v in man.get("assets", {}).items() if v.get("pack") != a.pack}
    man = {"version": 1,
           "format": "LOD0..LOD3 per asset, made by tools/lod.py from one authored asset. kit: gzip of a GLB "
                     "(KHR_mesh_quantization, COLOR_0 rgb = colour × baked AO, alpha = tint code / 2), one node per "
                     "asset, LOD0 = the kit pack; textured: gzip of a GLB without images plus texture tiers (WebP, "
                     "optional KTX2) per map; paths relative to web/assets/game/",
           "rules": RULES, "budgets": BUDGETS, "assets": dict(sorted({**kept, **assets}.items()))}
    if own:
        kit, _ = gather(out)
        if kit.get("lod") != "lod.json":  # look/lod.js picks the level; readers find lod.json through kit.json "lod"
            kit["lod"] = "lod.json"
        write(kit, man, out)
    else:
        man_path.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    for n, e in assets.items():
        print(f"{n}: " + ", ".join(f"L{l['level']} {l['tris']} tris {l['bytes']} B" for l in e["lods"]))


if __name__ == "__main__":
    main()
