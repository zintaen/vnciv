"""Make LOD1..LOD3 of an authored asset (run by tools/lod.py; Blender 4.2+):

    blender -b --factory-startup -P tools/blender/lod.py -- --src X.glb --kind kit|textured --pack P --out DIR
        --stats S.json [--levels 1,2,3] [--shares 0.5,0.2,0.06] [--cull 0.02,0.05,0.1] [--min-tris 12]
        [--bake-size 1024]

Each mesh is reduced from the source: connected parts smaller than cull × the asset's extent are dropped, then a
collapse Decimate (triangulated) takes it to share × its triangles but never under --min-tris per part left; a level
that does not drop below the level before is left out for that asset. Normals: smooth, sharp by angle (46°, as
vnkit.py does), so hard edges stay hard.

kit: the source is a pack as glb.py writes it. Corners are welded by position (back-to-back faces stay apart) with
COLOR_0 kept as a corner colour (decimation interpolates it; alpha, the tint code, is snapped back to 0 / ½ / 1, or for
the tier-A landmark packs lma-* to k / 15, their surface class), and
each level is written as DIR/<pack>-l<N>.glb with glb.write_glb, same names and node extras, so assets.js parsePack
reads it unchanged.

textured: any glTF with UVs and PBR images. For each level the high-poly's shading normals (its normal map included)
are baked into a tangent-space normal map on the decimated mesh (Cycles, selected to active, cage extrusion and ray
distance from the bounds, 1 sample) saved as DIR/<pack>-l<N>-<asset>-normal.png; each level is exported with Blender's
glTF exporter (no Draco, no images: tools/lod.py writes the texture tiers) as DIR/<pack>-l<N>.glb, plus the source
without its images as DIR/<pack>-l0.glb.

Writes the per-asset counts to --stats: {name: {radius, lods: {level: {tris, verts}}, baked: {level: png}}}."""
import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glb import read_kit, write_glb  # noqa: E402

SHARP = math.radians(46)


def args():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--kind", choices=["kit", "textured"], default="kit")
    ap.add_argument("--pack", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--stats", required=True)
    ap.add_argument("--levels", default="1,2,3")
    ap.add_argument("--shares", default="0.5,0.2,0.06")  # triangle share of LOD1, LOD2, LOD3
    ap.add_argument("--cull", default="0.02,0.05,0.1")  # parts under this × the asset's extent go at LOD1, 2, 3
    ap.add_argument("--min-tris", type=int, default=12)  # per part
    ap.add_argument("--bake-size", type=int, default=1024)
    ap.add_argument("--atlas")  # the foliage atlas (web/assets/game/tex/foliage-1024.webp): leaf cards, impostor renders
    ap.add_argument("--impostor-min", type=float, default=3.0)  # plants at least this tall (m) end in an impostor
    a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
    a.levels = [int(x) for x in a.levels.split(",")]
    a.shares = [1.0] + [float(x) for x in a.shares.split(",")]
    a.cull = [0.0] + [float(x) for x in a.cull.split(",")]
    return a


def tri_count(me):
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def radius(points):
    lo = [min(p[i] for p in points) for i in range(3)]
    hi = [max(p[i] for p in points) for i in range(3)]
    c = [(lo[i] + hi[i]) / 2 for i in range(3)]
    return round(max(math.dist(c, p) for p in points), 3)


def islands(bm):
    """The connected parts of a bmesh, as face lists."""
    for f in bm.faces:
        f.tag = False
    out = []
    for f in bm.faces:
        if f.tag:
            continue
        f.tag, part, stack = True, [], [f]
        while stack:
            g = stack.pop()
            part.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if not h.tag:
                        h.tag = True
                        stack.append(h)
        out.append(part)
    return out


def extent(faces):
    pts = [v.co for f in faces for v in f.verts]
    return math.dist([min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)])


def reduced(ob, tris0, share, cull, floor):
    """A new mesh from ob's: parts smaller than cull × the whole's extent dropped (unseen at that distance), then a
    collapse Decimate to share × tris0 triangles but at least floor per part left (a box needs 12; forcing parts
    below that turns them into spikes); smooth, with sharp edges by angle."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    parts, whole = islands(bm), extent(bm.faces)
    small = [p for p in parts if extent(p) < cull * whole]
    if len(small) == len(parts):
        small = sorted(parts, key=extent)[:-1]
    bmesh.ops.delete(bm, geom=[f for p in small for f in p], context="FACES")
    left = sum(len(f.verts) - 2 for f in bm.faces)
    me = bpy.data.meshes.new(ob.name + "_lod")
    bm.to_mesh(me)
    bm.free()
    tmp = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(tmp)
    m = tmp.modifiers.new("lod", "DECIMATE")
    m.decimate_type, m.use_collapse_triangulate = "COLLAPSE", True
    m.ratio = min(1.0, max(share * tris0, floor * (len(parts) - len(small))) / max(left, 1))
    out = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    bpy.data.meshes.remove(me)
    if "custom_normal" in out.attributes:  # imported split normals no longer fit the new surface
        out.attributes.remove(out.attributes["custom_normal"])
    out.polygons.foreach_set("use_smooth", [True] * len(out.polygons))
    out.set_sharp_from_angle(angle=SHARP)
    return out


# kit packs ---------------------------------------------------------------------------------------------------------

def kit_object(rec):
    """A Blender object from a kit record: corners welded by position, back-to-back faces on their own layer."""
    bm = bmesh.new()
    col = bm.loops.layers.float_color.new("Col")
    xl = {name: bm.loops.layers.float_color.new("X" + name) for name in rec.get("attrs", {})}
    verts, seen = {}, {}
    q = [tuple(round(c, 5) for c in p) for p in rec["pos"]]
    for k in range(0, len(rec["idx"]), 3):
        tri = rec["idx"][k:k + 3]
        key = frozenset(q[i] for i in tri)
        if len(key) < 3:
            continue
        layer = seen[key] = seen.get(key, -1) + 1
        vs = []
        for i in tri:
            if (q[i], layer) not in verts:
                verts[q[i], layer] = bm.verts.new(rec["pos"][i])
            vs.append(verts[q[i], layer])
        f = bm.faces.new(vs)
        for loop, i in zip(f.loops, tri):
            loop[col] = rec["rgba"][i]
            for name, lay in xl.items():  # custom attributes ("_RM" …) ride along as corner colours (≤ 4 components)
                v = rec["attrs"][name]["values"][i]
                loop[lay] = tuple(v) + (0.0,) * (4 - len(v))
    me = bpy.data.meshes.new(rec["name"])
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(rec["name"], me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def kit_record(rec, me, steps=2):
    """A write_glb record from a decimated mesh (corner normals and colours; alpha snapped to k / steps: the tint code,
    or a tier-A landmark's surface class, steps 15)."""
    tris = tri_count(me)
    col = me.color_attributes["Col"].data
    nrm = me.corner_normals
    loops = []
    for li, lp in enumerate(me.loops):
        r, g, b, a = col[li].color
        loops.append((tuple(me.vertices[lp.vertex_index].co), tuple(nrm[li].vector), (r, g, b, round(a * steps) / steps)))
    out = {"name": rec["name"], "loops": loops, "tris": [tuple(t.loops) for t in me.loop_triangles]}
    if rec.get("attrs"):  # (decimation interpolates them like the colour)
        w = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
        out["attrs"] = {name: {**{k: m[k] for k in ("componentType", "normalized", "type")},
                               "values": [tuple(me.color_attributes["X" + name].data[li].color)[:w[m["type"]]] for li in range(len(me.loops))]}
                        for name, m in rec["attrs"].items()}
    out.update({k: rec["extras"][k] for k in ("size", "min", "tint", "note", "rail", "hide") if k in rec["extras"]})
    assert len(out["tris"]) == tris
    return out


def _sub(rec, keep):
    """rec with only the triangles keep[t] (indices kept; unused vertices are dropped by the Blender weld)."""
    idx = [i for t in range(len(rec["idx"]) // 3) if keep[t] for i in rec["idx"][3 * t:3 * t + 3]]
    return {**rec, "idx": idx}


def card_units(rec):
    """Leaf cards (triangles whose corners all flutter: vnkit_lib _WIND) as units (a card, or a whole blade: parts sharing
    corners) grouped into crossed sets (units with the same centre: a clump's crossed cards, a rice hill)."""
    w = rec["attrs"].get("_WIND")
    if not w or "TEXCOORD_0" not in rec["attrs"]:
        return []
    T = len(rec["idx"]) // 3
    card = [all(w["values"][i][1] > 0.02 for i in rec["idx"][3 * t:3 * t + 3]) for t in range(T)]
    par = {}

    def find(x):
        while par.setdefault(x, x) != x:
            par[x] = par[par[x]]
            x = par[x]
        return x
    q = lambda i: tuple(round(c, 3) for c in rec["pos"][i])  # noqa: E731
    for t in range(T):
        if card[t]:
            a, b, c = (q(i) for i in rec["idx"][3 * t:3 * t + 3])
            find(("t", t))
            for v in (a, b, c):
                par[find(("t", t))] = find(("p", v))
    units = {}
    for t in range(T):
        if card[t]:
            units.setdefault(find(("t", t)), []).append(t)
    sets = {}
    for tris in units.values():
        vs = {i for t in tris for i in rec["idx"][3 * t:3 * t + 3]}
        c = tuple(round(sum(rec["pos"][i][k] for i in vs) / len(vs), 2) for k in range(3))
        sets.setdefault(c, []).append(tris)
    return [(c, us) for c, us in sorted(sets.items())]


def thin_cards(rec, sets, share):
    """Loops of the cards a level keeps: crossed partners go first (one card per set left), then whole sets by a seeded
    hash, the kept ones grown about their centre so the crown keeps its cover (×1.5 at most; blades ×1.25)."""
    import random
    rnd = random.Random(len(rec["idx"]))
    picked, qs = [], []
    for blades in (False, True):  # leaf blades (fronds, banana leaves: units of more than one quad) keep 30 % at least:
        sh = max(share, 0.3) if blades else share  # below it a palm keeps a handful of fronds and reads as a bare pole
        mine = [(c, us) for c, us in sets if any(len(t) > 2 for t in us) == blades]
        total = sum(len(t) for _, us in mine for t in us)
        pk = [(c, us[:max(1, int(len(us) * sh)) if len(us) > 1 else 1]) for c, us in mine]
        kept = sum(len(t) for _, us in pk for t in us)
        picked += pk
        qs += [max(0.0, 1 - sh * total / max(kept, 1))] * len(pk)
    loops, tris = [], []
    names = list(rec["attrs"])
    out_attrs = {n: [] for n in names}
    drop = [rnd.random() < q for q in qs]
    if all(drop) and drop:  # (never none: the biggest set stays)
        drop[max(range(len(picked)), key=lambda i: sum(len(t) for t in picked[i][1]))] = False
    for (c, us), dr, q in zip(picked, drop, qs):
        if dr:
            continue
        for tl in us:
            g = min(1.25 if len(tl) > 2 else 1.5, (1 / (1 - q)) ** 0.5) if q else 1.0
            for t in tl:
                tri = []
                for i in rec["idx"][3 * t:3 * t + 3]:
                    p = rec["pos"][i]
                    r, gg, b, al = rec["rgba"][i]
                    loops.append((tuple(c[k] + (p[k] - c[k]) * g for k in range(3)), rec["nrm"][i], (r, gg, b, round(al * 2) / 2)))
                    for n in names:
                        out_attrs[n].append(rec["attrs"][n]["values"][i])
                    tri.append(len(loops) - 1)
                tris.append(tuple(tri))
    return loops, tris, out_attrs


def merged(rec, rest, cards):
    """One write_glb record: the decimated rest (kit_record) and the kept cards."""
    loops, tris, attrs = cards
    if rest is None:
        out = {"name": rec["name"], "loops": [], "tris": [], "attrs": {n: {**{k: m[k] for k in ("componentType", "normalized", "type")}, "values": []} for n, m in rec["attrs"].items()}}
        out.update({k: rec["extras"][k] for k in ("size", "min", "tint", "note", "rail", "hide") if k in rec["extras"]})
    else:
        out = rest
    o = len(out["loops"])
    out["loops"] = out["loops"] + loops
    out["tris"] = out["tris"] + [tuple(i + o for i in t) for t in tris]
    for n in out.get("attrs", {}):
        out["attrs"][n]["values"] = list(out["attrs"][n]["values"]) + attrs[n]
    return out


def run_kit(a):
    recs = read_kit(open(a.src, "rb").read())
    stats, packs = {}, {lv: [] for lv in a.levels}
    imp = []
    for rec in recs:
        tris0 = len(rec["idx"]) // 3
        st = stats[rec["name"]] = {"radius": radius(rec["pos"]), "lods": {0: {"tris": tris0, "verts": len(rec["pos"])}}}
        sets = card_units(rec)
        incard = {t for _, us in sets for u in us for t in u}
        rest = _sub(rec, [t not in incard for t in range(tris0)]) if incard else rec
        ob, prev = (kit_object(rest) if rest["idx"] else None), tris0
        tall = sets and rec["extras"].get("size", [0, 0, 0])[1] >= a.impostor_min and a.atlas
        for lv in a.levels:
            if tall and lv == max(a.levels):  # the last level: crossed billboards of a render (below)
                imp.append((rec, lv))
                break
            rt = len(rest["idx"]) // 3
            r = kit_record(rest, reduced(ob, rt, a.shares[lv], a.cull[lv], a.min_tris), 15 if a.pack.startswith("lma-") else 2) if ob else None
            if sets:
                r = merged(rec, r, thin_cards(rec, sets, a.shares[lv]))
            if len(r["tris"]) >= prev:  # no gain: stop this asset's chain
                break
            packs[lv].append(r)
            prev = len(r["tris"])
    if imp:
        import impostor
        for r in impostor.bake([x[0] for x in imp], a.atlas, os.path.join(a.out, f"{a.pack}-imp.png"), f"lod/{a.pack}-imp.webp"):
            lv = next(lv for rec, lv in imp if rec["name"] == r["name"])
            packs[lv].append(r)
            stats[r["name"]]["impostor"] = r["impostor"]
    for lv, rs in packs.items():
        if rs:
            write_glb(rs, os.path.join(a.out, f"{a.pack}-l{lv}.glb"), extras={"lod": lv, "source": os.path.basename(a.src)})
            for r in rs:
                stats[r["name"]]["lods"][lv] = {"tris": r["tri_count"], "verts": r["verts"]}
    return stats


# textured assets ---------------------------------------------------------------------------------------------------

def export(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_image_format="NONE",
                              export_draco_mesh_compression_enable=False, export_animations=False)


def bake_normal(hi, lo, size, path):
    """Bake hi's shading normals onto lo's UVs as a tangent-space normal map (OpenGL, as glTF expects)."""
    img = bpy.data.images.new(os.path.basename(path), size, size)
    img.colorspace_settings.name = "Non-Color"
    for i, m in enumerate(lo.data.materials):
        m = lo.data.materials[i] = m.copy()
        n = m.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = img
        m.node_tree.nodes.active = n
    bb = [hi.matrix_world @ Vector(c) for c in hi.bound_box]
    diag = math.dist([min(v[i] for v in bb) for i in range(3)], [max(v[i] for v in bb) for i in range(3)])
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 1
    sc.cycles.device = "CPU"
    bpy.ops.object.select_all(action="DESELECT")
    hi.select_set(True)
    lo.select_set(True)
    bpy.context.view_layer.objects.active = lo
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", use_selected_to_active=True,
                        cage_extrusion=diag * 0.02, max_ray_distance=diag * 0.1, margin=4)
    img.filepath_raw, img.file_format = path, "PNG"
    img.save()


def run_textured(a):
    bpy.ops.import_scene.gltf(filepath=a.src)
    his = sorted((o for o in bpy.context.scene.objects if o.type == "MESH"), key=lambda o: o.name)
    names = [o.name for o in his]
    export(his, os.path.join(a.out, f"{a.pack}-l0.glb"))
    stats = {}
    for o in his:
        pts = [tuple(o.matrix_world @ v.co) for v in o.data.vertices]
        stats[o.name] = {"radius": radius(pts), "lods": {0: {"tris": tri_count(o.data), "verts": len(o.data.vertices)}},
                         "baked": {}}
        o.name = o.name + "__src"  # the levels take the asset names
    prev = {n: stats[n]["lods"][0]["tris"] for n in names}
    for lv in a.levels:
        los = []
        for n, hi in zip(names, his):
            me = reduced(hi, stats[n]["lods"][0]["tris"], a.shares[lv], a.cull[lv], a.min_tris)
            t = tri_count(me)
            if t >= prev[n]:
                continue
            lo = bpy.data.objects.new(n, me)
            lo.matrix_world = hi.matrix_world
            bpy.context.scene.collection.objects.link(lo)
            png = os.path.join(a.out, f"{a.pack}-l{lv}-{n}-normal.png")
            bake_normal(hi, lo, max(64, a.bake_size >> lv), png)
            stats[n]["lods"][lv] = {"tris": t, "verts": len(me.vertices)}
            stats[n]["baked"][lv] = png
            prev[n] = t
            los.append(lo)
        if los:
            export(los, os.path.join(a.out, f"{a.pack}-l{lv}.glb"))
        for lo in los:
            bpy.data.objects.remove(lo)
    return stats


def main():
    a = args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(a.out, exist_ok=True)
    stats = run_kit(a) if a.kind == "kit" else run_textured(a)
    with open(a.stats, "w") as f:
        json.dump(stats, f, indent=1)
    for n, s in stats.items():
        print(f"  {n}: " + ", ".join(f"L{lv} {v['tris']}" for lv, v in s["lods"].items()))


main()
