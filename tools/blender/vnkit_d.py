"""Stream divassets: the kit packs that give the map and the role-play the variety of everyday life (wildlife, sea-going
ships and regional fleets, farm and town animals, more road vehicles and loads, more kinds of people, street trades,
regional houses and crops). Every model is original work made in code, no brand colours or logos.

    blender -b --factory-startup -P tools/blender/vnkit_d.py                        # every divassets pack → web/assets/game/
    blender -b --factory-startup -P tools/blender/vnkit_d.py -- --packs wild,ships  # only these packs
    blender -b --factory-startup -P tools/blender/vnkit_d.py -- --ids stall_che     # only this model, put into its pack (any vnkit pack)
    blender -b --factory-startup -P tools/blender/vnkit_d.py -- --dry --sheet DIR   # build + 3/4 renders, write nothing
    VNKIT_D_PARTS=wild blender ... -- --dry --sheet DIR                             # load only vnkit_d_wild.py

Same approach as vnkit_n.py: vnkit.py's helpers (box, cyl, lathe, sweep, person, rider, wheel, car, hull, ...) are
executed here without its main() and its registry is emptied; then the part files vnkit_d_<part>.py register models
with @asset(name, pack) into the packs below. kit.json gets only these packs' entries (others kept). Conventions as
vnkit.py: metres, facing +z, origin on the ground, COLOR_0 = colour x baked AO, alpha = tint code / 2.

Per asset the parts may also fill LIGHTS[name] (vehicles: {head, tail, left, right} model metres) and LIFE[name], the
metadata the living layers (stream divlife) pick by; it goes to kit.json assets[name].life:
  {"cls": people|vehicle|boat|animal|wildlife|prop|stall|building|plant,
   "regions": [red_river|north_mountains|central_coast|highlands|south_east|mekong] | null (everywhere; vehmix.json ids),
   "where": [city|town|village|field|highway|port|river|sea|coast|market|forest|highland|wetland|island],
   "months": [1..12] | null (all year), "hours": [[from, to, weight 0..1]…] (24 h, a window may wrap past midnight;
   a part may write one [from, to]: the build makes it [[from, to, 1]]) | null (any time),
   "weather": "rain" | "dry" | "cold" | null, "group": [min, max] (a typical group), "share": 0..1 (rough frequency
   among its class where it lives, illustrative), "species": wildlife.json id (wildlife), "sticker": [sheet, kind, v]}
Not in kit.json "core": every pack here loads by need (assets.js loadPack)."""
import gzip
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "vnkit.py")).read()
if not _src.rstrip().endswith("main()"):
    raise SystemExit("vnkit_d.py: vnkit.py no longer ends with main()")
exec(compile(_src.rstrip()[: -len("main()")], "vnkit.py", "exec"))  # noqa: S102 (our own file)
OTHERS = list(REG)  # noqa: F821 (vnkit.py's and vnkit_c.py's packs: reached by --ids only)
REG.clear()  # noqa: F821
_v = open(os.path.join(HERE, "vnkit_v.py")).read()
exec(compile(_v[_v.index("def sheet("): _v.index("def build():")], "vnkit_v.py:sheet", "exec"))  # noqa: S102

PACKS = ("wild", "ships", "boats2", "animals2", "vehicles3", "vehicles4", "people2", "street2", "work2", "regional", "service", "trees2", "trees3", "trees5", "trees6", "trees7", "trees8", "railway", "drains", "railworks", "streetiron")
# finer lazy loading (each pack ≤ ~350 kB): a part registers into its pack, these rules move some models to a sibling
SPLIT = [(r"^veh_(truck_.+|container_.+|minibus|coach_seats|garbage.*|tractor.*|cargo_trike|bagac_.+)$", "vehicles4"),
         (r"^boat_(barge_.+|xuong|tourist_river|trang_an|do_ngang|net_raft|kayak|motor)$", "boats2"),
         (r"^(artisan_.+|picker_.+|worker_salt|beekeeper|kite_flyers|fish_traps|fisher_chai)$", "work2"),
         (r"^(forest_.+|plantation_.+|bamboo_grove)$", "trees3")]  # (real3: leaf cards made trees2 ~480 kB)
PARTS = ("life", "wild", "ships", "animals", "vehicles", "people", "ethnic", "street", "regional", "service", "trees", "rail", "loco", "drain", "works", "iron")
LIGHTS, PLATES, LIFE, SERVICE, PROOF, PIECES, MADE = {}, {}, {}, {}, {}, {}, {}  # (MADE: who made a model, its licence and link; PROOF: photos and sizes, docs/MODEL_STANDARD.md; they go into the file)
for _part in os.environ.get("VNKIT_D_PARTS", ",".join(PARTS)).split(","):
    _pp = os.path.join(HERE, f"vnkit_d_{_part}.py")
    if os.path.exists(_pp):
        exec(compile(open(_pp).read(), os.path.basename(_pp), "exec"))  # noqa: S102
import re as _re  # noqa: E402
for _i, (_fn, _n, _p, _kw) in enumerate(REG):  # noqa: F821
    _to = next((pk for rx, pk in SPLIT if _re.match(rx, _n)), _p)
    REG[_i] = (_fn, _n, _to, _kw)  # noqa: F821


def _norm(life):
    """life.hours as windows [[from, to, weight]…] (catalog schema time.hours)."""
    h = (life or {}).get("hours")
    if h and isinstance(h[0], (int, float)):
        life["hours"] = [[h[0], h[1], 1]]
    elif h:
        life["hours"] = [[w[0], w[1], w[2] if len(w) > 2 else 1] for w in h]


def dress_crown(a, r):
    """A tree's leaves as crowns.json has them, (size, light, nearness): each spray grown about its middle, its light laid over the baked shade, its middle
    drawn to the crown's. Fitted so that a crown covers as much of its outline, is as wide and as bright as with the crossed cards it had before, seen from
    25, 70 and 110 m; "1" and "2" there: the coarser levels', over this (lod.py thin_cards)."""
    if not hasattr(dress_crown, "of"):
        with open(os.path.join(HERE, "crowns.json"), encoding="utf-8") as f:
            dress_crown.of = json.load(f)
    size, light, near = dress_crown.of.get(a.name, {}).get("0", (1, 1, 1))
    if (size, light, near) == (1, 1, 1):
        return
    L, w = r["loops"], r["attrs"]["_WIND"]["values"]
    up = {}

    def top(k):
        while up.setdefault(k, k) != k:
            k = up[k]
        return k
    key = [tuple(round(x, 4) for x in q[0]) for q in L]
    leaf = [t for t in r["tris"] if any(w[i][1] >= 0.01 for i in t)]
    for t in leaf:
        for i in t[1:]:
            up[top(key[i])] = top(key[t[0]])
    sprays = {}
    for i in {i for t in leaf for i in t}:
        sprays.setdefault(top(key[i]), set()).add(i)
    mids = {k: [sum(x) / len(x) for x in zip(*{key[i] for i in s})] for k, s in sprays.items()}
    mid = [sum(x) / len(x) for x in zip(*mids.values())]
    for k, s in sprays.items():
        for i in s:
            p, n, c = L[i]
            L[i] = (tuple(mid[j] + near * (mids[k][j] - mid[j]) + size * (p[j] - mids[k][j]) for j in range(3)), n, (*(min(1.0, light * q) for q in c[:3]), *c[3:]))
    P = [q[0] for q in L]
    lo, hi = [min(x) for x in zip(*P)], [max(x) for x in zip(*P)]
    r.update(size=[round(b - e, 2) for e, b in zip(lo, hi)], min=[round(x, 3) for x in lo], reach=round(max((p[0] ** 2 + p[2] ** 2) ** 0.5 for p in P) + 0.005, 2))


def write_pieces(r, cuts):
    """The pieces' file of model r (docs/MODEL_STANDARD.md): each closed bit of it goes whole to the first of cuts [(name, test of its middle)]."""
    up = {}

    def top(k):
        while up.setdefault(k, k) != k:
            k = up[k]
        return k
    key = [tuple(round(c, 5) for c in p[0]) for p in r["loops"]]
    for a, b, c in r["tris"]:
        up[top(key[a])] = up[top(key[b])] = top(key[c])
    box, bits = {}, {n: [] for n, _ in cuts}
    for t in r["tris"]:
        k, P = top(key[t[0]]), [key[i] for i in t]
        lo, hi = box.get(k, (P[0], P[0]))
        box[k] = tuple(map(min, lo, *P)), tuple(map(max, hi, *P))
    for t in r["tris"]:
        lo, hi = box[top(key[t[0]])]
        bits[next(n for n, f in cuts if f(*((a + b) / 2 for a, b in zip(lo, hi))))].append(t)
    bad = [n for n, t in bits.items() if not t]
    assert not bad and 2 <= len(bits) <= 12, (r["name"], bad)
    os.makedirs(os.path.join(OUT, "pieces"), exist_ok=True)  # noqa: F821
    out, tmp = [], os.path.join(OUT, "pieces", "_.glb")  # noqa: F821
    for i, (n, tris) in enumerate(bits.items()):
        use = {j: q for q, j in enumerate(sorted({j for t in tris for j in t}))}
        out.append({"name": f"{r['name']}_{n}", "part": n, "piece": i + 1, "loops": [r["loops"][j] for j in use], "tris": [tuple(use[j] for j in t) for t in tris],
                    "attrs": {k: {**v, "values": [v["values"][j] for j in use]} for k, v in r["attrs"].items()}})
    with open(os.path.join(OUT, "pieces", f"{r['name']}.glb.gz"), "wb") as f:  # noqa: F821
        f.write(gzip.compress(write_glb(out, tmp), 9, mtime=0))
    os.remove(tmp)
    print("PIECES", r["name"], {n: len(t) for n, t in bits.items()})


def build():
    import bpy
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    sheet_dir = args[args.index("--sheet") + 1] if "--sheet" in args else None
    only = set(args[args.index("--packs") + 1].split(",")) if "--packs" in args else set(PACKS)
    only_ids = set(args[args.index("--ids") + 1].split(",")) if "--ids" in args else None
    dry = "--dry" in args
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bad = {p for _, _, p, _ in REG if p not in PACKS}  # noqa: F821
    if bad:
        raise SystemExit(f"vnkit_d: unknown packs {bad}")
    by = {}
    mine = {n for _, n, _, _ in REG}  # noqa: F821
    # (vnkit_n.py's pack: its models that vnkit_c_foliage.py replaces)
    more = [(f, n, p, kw) for f, n, p, kw in OTHERS + [(f, n, "nature", kw) for n, (f, kw) in OVR.items()] if n not in mine] if only_ids else []  # noqa: F821
    for fn, name, pack, kw in REG + list({n: r for r in reversed(more) for n in [r[1]]}.values()):  # noqa: F821
        if (only_ids and name in only_ids) if only_ids else pack in only:
            A = Asset(name, pack, **kw)  # noqa: F821
            fn(A)
            by.setdefault(pack, []).append(A)
    kit_path = os.path.join(OUT, "kit.json")  # noqa: F821
    kit = json.load(open(kit_path))
    objs = []
    for pack, assets in by.items():
        col = bpy.data.collections.new(pack)
        bpy.context.scene.collection.children.link(col)
        recs = [a.build(col) for a in assets]
        for a, r in zip(assets, recs):
            dress_crown(a, r)
        objs += list(col.objects)
        for r in recs:
            r.update(PROOF.get(r["name"], {}))
            print(f"ASSET {pack}/{r['name']}: {len(r['tris'])} tris, size {r['size']}")
        if dry:
            continue
        for a, r in zip(assets, recs):
            has_mat_prim = any(pr.get("material") is not None for pr in r.get("primitives") or ()) or r.get("material") is not None
            if (r.get("rm") or has_mat_prim or getattr(a, "pbr", False)) and not r.get("rm"):
                me = col.objects[a.name].data
                rms = [tuple(a.fc[p.index][3:5]) for p in me.polygons for _ in p.loop_indices] if hasattr(a, "fc") else []
                if len(rms) != len(r.get("loops", ())):
                    rms = [(0.8, 0.0)] * len(r["loops"])
                r["rm"] = rms
                r.setdefault("attrs", {})["_RM"] = {"componentType": 5121, "normalized": True, "type": "VEC2", "values": rms}
            elif r.get("rm"):
                r.setdefault("attrs", {}).setdefault("_RM", {"componentType": 5121, "normalized": True, "type": "VEC2", "values": r["rm"]})
        tmp = os.path.join(OUT, f"_{pack}.glb")  # noqa: F821
        raw = write_glb(recs, tmp, **trim_glb_resources(recs))  # noqa: F821
        os.remove(tmp)
        for r in recs:
            if r["name"] in PIECES:
                write_pieces(r, PIECES[r["name"]])
        names, old = [r["name"] for r in recs], {}
        if only_ids is not None and pack in kit["packs"]:  # --ids: only these models change, the pack keeps its others
            sys.path[:0] = [os.path.dirname(os.path.dirname(HERE)), os.path.dirname(HERE)]
            from glbsplit import read_glb, subset
            from pipeline.glb_merge import _merge_two_glbs
            with gzip.open(os.path.join(OUT, f"{pack}.glb.gz")) as f:  # noqa: F821
                raw = _merge_two_glbs(subset(f.read(), lambda n, mine=set(names): n.get("name") not in mine), raw)
            names = [n["name"] for n in read_glb(raw)[0]["nodes"] if "mesh" in n]
            old = {n: kit["assets"][n] for n in names if n in kit["assets"]}
        gz = gzip.compress(raw, 9, mtime=0)
        with open(os.path.join(OUT, f"{pack}.glb.gz"), "wb") as f:  # noqa: F821
            f.write(gz)
        kit["packs"][pack] = {"file": f"{pack}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw), "assets": names}
        for k in [k for k, v in kit["assets"].items() if v["pack"] == pack]:
            del kit["assets"][k]
        kit["assets"].update(old)
        for r in recs:
            n = r["name"]
            _norm(LIFE.get(n))
            is_pbr = bool(r.get("rm")) or any(pr.get("material") is not None for pr in r.get("primitives") or ()) or r.get("material") is not None
            kit["assets"][n] = {"pack": pack, "size": r["size"], "min": r["min"], "verts": r["verts"], "tris": r["tri_count"],
                                "tint": r["tint"], "note": r["note"], **({"pbr": True} if is_pbr else {}),
                                **({"reach": r["reach"]} if "_WIND" in r.get("attrs", {}) else {}),  # (how wide a tree's crown is: treeform.js crownAt)
                                **({"lights": LIGHTS[n]} if n in LIGHTS else {}), **({"plates": PLATES[n]} if n in PLATES else {}),
                                **({"life": LIFE[n]} if n in LIFE else {}), **({"service": SERVICE[n]} if n in SERVICE else {}), **({"made": MADE[n]} if n in MADE else {}),
                                **{k: old[n][k] for k in ("standalone_file", "rig") if k in old.get(n, {})}}
        print(f"pack {pack}: {len(recs)} assets, glb {len(raw)} B, gz {len(gz)} B")
    if not dry:
        for n, life in LIFE.items():  # (vnkit_d_life.py: the metadata of models other scripts make)
            if n in kit["assets"] and kit["assets"][n]["pack"] not in PACKS:
                _norm(life)
                kit["assets"][n]["life"] = life
        kit["packs"] = dict(sorted(kit["packs"].items()))
        kit["assets"] = dict(sorted(kit["assets"].items()))
        kit["total_bytes"] = sum(p["bytes"] for p in kit["packs"].values())
        with open(kit_path, "w") as f:
            json.dump(kit, f, indent=1, ensure_ascii=False)
            f.write("\n")
        write_table(kit)  # noqa: F821
    if sheet_dir:
        sheet(objs, sheet_dir)  # noqa: F821


build()
