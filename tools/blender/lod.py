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
import collections
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glb import read_glb, read_kit, write_glb  # noqa: E402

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
    ap.add_argument("--atlas")  # the foliage atlas (web/assets/game/tex/foliage-2048.webp): leaf cards, impostor renders
    ap.add_argument("--letters", action="store_true")  # LOD1 keeps written words whole (a weak machine shows it from near)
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


def joined(parts):
    """{i: the part through which parts[i] joins what stands on the ground (None: it stands there itself)}; parts that cut
    each other are joined; a part in the air is not in it."""
    from mathutils.bvhtree import BVHTree
    tree, box = [], []
    for p in parts:
        ix, vs, fs = {}, [], []
        for f in p:
            for v in f.verts:
                if v not in ix:
                    ix[v] = len(vs)
                    vs.append(v.co.copy())
            fs.append([ix[v] for v in f.verts])
        tree.append(BVHTree.FromPolygons(vs, fs, epsilon=0.001))
        box.append([(min(v[k] for v in vs), max(v[k] for v in vs)) for k in range(3)])
    todo = [i for i, b in enumerate(box) if b[1][0] < 0.3]  # (y is up)
    up = {i: None for i in todo}
    for i in todo:  # (breadth first, over the whole model)
        if sum(len({tuple(round(c, 2) for c in v.co) for v in f.verts}) > 2 for f in parts[i]) <= 3 or extent(parts[i]) <= 0.25:
            continue  # (a chip carries nothing, nor does a limb collapsed to a line or a sliver under 1 cm, which the rounding of the file closes: limbs.test.mjs)
        for j in range(len(parts)):
            if j not in up and all(a[0] <= b[1] and b[0] <= a[1] for a, b in zip(box[i], box[j])) and tree[i].overlap(tree[j]):
                up[j] = i
                todo.append(j)
    return up


def carriers(parts, small):
    """The small parts to keep all the same: the limbs through which a kept part joins the stem. Dropped by its own size
    alone, a short bough left its longer twigs in the air."""
    up, gone, keep = joined(parts), {id(p) for p in small}, set()
    for i in (i for i, p in enumerate(parts) if id(p) not in gone):
        while i is not None and i not in keep:
            keep.add(i)
            i = up.get(i)
    return [p for i, p in enumerate(parts) if id(p) in gone and i in keep]


def flat(faces):
    """A sheet without thickness: a letter, a mark over it, a painted line."""
    n = faces[0].normal
    return all(f.normal.dot(n) > 0.9999 for f in faces) and any(e.is_boundary for f in faces for e in f.edges)


def reduced(ob, tris0, share, cull, floor, wood=False, letters=False):
    """A new mesh from ob's: parts smaller than cull × the whole's extent dropped (unseen at that distance), then a
    collapse Decimate to share × tris0 triangles but at least floor per part left (a box needs 12; forcing parts
    below that turns them into spikes); smooth, with sharp edges by angle. wood (a plant's): what carries a kept limb
    stays, and a part of no more than floor triangles is left as it is (the collapse pinched such twigs to a point)."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    parts, whole, kept = islands(bm), extent(bm.faces), None
    if letters:
        words = [p for p in parts if flat(p)]
        if words and len(words) < len(parts):
            keep = {f for p in words for f in p}
            two = bm.copy()
            two.faces.ensure_lookup_table()
            gone = [two.faces[f.index] for f in bm.faces if f not in keep]
            bmesh.ops.delete(two, geom=gone, context="FACES")
            kept = bpy.data.meshes.new(ob.name + "_words")
            two.to_mesh(kept)
            two.free()
            tris0 = max(1, tris0 - round(sum(len(f.verts) - 2 for f in keep) / share))
            bmesh.ops.delete(bm, geom=list(keep), context="FACES")
            parts = islands(bm)
    small = [p for p in parts if extent(p) < cull * whole]
    if len(small) == len(parts):
        small = sorted(parts, key=extent)[:-1]
    if wood and small:
        carry = {id(p) for p in carriers(parts, small)}
        small = [p for p in small if id(p) not in carry]
    away = {f.index for p in small for f in p}
    thin = {f.index for p in parts for f in p if wood and sum(len(g.verts) - 2 for g in p) <= floor} - away
    thick = sum(p[0].index not in away and p[0].index not in thin for p in parts)
    bm.free()

    def part_of(keep):
        q = bmesh.new()
        q.from_mesh(ob.data)
        bmesh.ops.delete(q, geom=[f for f in q.faces if not keep(f.index)], context="FACES")
        me = bpy.data.meshes.new(ob.name + "_lod")
        q.to_mesh(me)
        q.free()
        return me
    me = part_of(lambda i: i not in away and i not in thin)
    left = sum(len(f.vertices) - 2 for f in me.polygons)
    for mat in ob.data.materials:
        me.materials.append(mat)
    tmp = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(tmp)
    m = tmp.modifiers.new("lod", "DECIMATE")
    m.decimate_type, m.use_collapse_triangulate = "COLLAPSE", True
    m.ratio = min(1.0, max(share * (left if thin else tris0), floor * thick) / max(left, 1))
    for _ in range(6 if wood else 1):  # (a thick limb that the collapse drew off its stem: less of it, once more)
        out = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        loose = []
        if wood:
            q = bmesh.new()
            q.from_mesh(out)
            if thin:
                twigs = part_of(thin.__contains__)
                q.from_mesh(twigs)
                bpy.data.meshes.remove(twigs)
            q.faces.index_update()
            ps = islands(q)
            up = joined(ps)
            loose = [p for i, p in enumerate(ps) if i not in up and len(p) > floor]
            # (a twig whose limb the collapse drew away goes with it)
            bmesh.ops.delete(q, geom=[f for i, p in enumerate(ps) if i not in up and len(p) <= floor for f in p], context="FACES")
            q.to_mesh(out)
            q.free()
        if not loose or m.ratio >= 1:
            break
        m.ratio = min(1.0, 1.15 * m.ratio)
    bpy.data.objects.remove(tmp)
    bpy.data.meshes.remove(me)
    if kept:
        bm = bmesh.new()
        bm.from_mesh(out)
        bm.from_mesh(kept)
        bm.to_mesh(out)
        bm.free()
        bpy.data.meshes.remove(kept)
    if "custom_normal" in out.attributes:  # imported split normals no longer fit the new surface
        out.attributes.remove(out.attributes["custom_normal"])
    out.polygons.foreach_set("use_smooth", [True] * len(out.polygons))
    out.set_sharp_from_angle(angle=SHARP)
    return out


# kit packs ---------------------------------------------------------------------------------------------------------

def _slot_mat(idx):
    name = f"_lod_slot_{idx}"
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def kit_object(rec, none_slot=None):
    """A Blender object from a kit record: corners welded by position, back-to-back faces on their own layer.
    Preserves material indices on faces and puts TEXCOORD_0 into a native UVMap (TANGENT is recomputed post-decimate)."""
    bm = bmesh.new()
    col = bm.loops.layers.float_color.new("Col")
    attrs = rec.get("attrs", {})
    has_uv = "TEXCOORD_0" in attrs
    uv_lay = bm.loops.layers.uv.new("UVMap") if has_uv else None
    xl = {name: bm.loops.layers.float_color.new("X" + name)
          for name in attrs if name not in ("TEXCOORD_0", "TANGENT")}

    tri_mats = None
    prims = rec.get("primitives")
    if prims:
        tri_mats = [0] * (len(rec["idx"]) // 3)
        for tri0, n_tris, mat_idx in prims:
            slot = none_slot if mat_idx is None else int(mat_idx)
            for t in range(tri0, tri0 + n_tris):
                tri_mats[t] = slot
    elif rec.get("material") is not None:
        tri_mats = [int(rec["material"])] * (len(rec["idx"]) // 3)

    verts, seen = {}, {}
    q = [tuple(round(c, 5) for c in p) for p in rec["pos"]]
    for t_idx, k in enumerate(range(0, len(rec["idx"]), 3)):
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
        if tri_mats is not None:
            f.material_index = tri_mats[t_idx]
        for loop, i in zip(f.loops, tri):
            loop[col] = rec["rgba"][i]
            if uv_lay is not None:
                u, v = attrs["TEXCOORD_0"]["values"][i]
                loop[uv_lay].uv = (u, 1.0 - v)
            for name, lay in xl.items():  # custom attributes ("_RM", "_WIND" ...) ride along as corner colours (<= 4 components)
                v = attrs[name]["values"][i]
                loop[lay] = tuple(v) + (0.0,) * (4 - len(v))
    me = bpy.data.meshes.new(rec["name"])
    bm.to_mesh(me)
    bm.free()
    if tri_mats is not None:
        n_slots = max(max(tri_mats, default=0) + 1, (none_slot + 1) if none_slot is not None else 1)
        for si in range(n_slots):
            me.materials.append(_slot_mat(si))
    ob = bpy.data.objects.new(rec["name"], me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _compute_tangents(loops, tris, loop_uvs, corner):
    """Lengyel tangent-space VEC4 (tx, ty, tz, handedness) per corner, matching vnkit_lib.Asset.build."""
    tan_s, tan_t = {}, {}
    for l0, l1, l2 in tris:
        p0, p1, p2 = Vector(loops[l0][0]), Vector(loops[l1][0]), Vector(loops[l2][0])
        u0, u1, u2 = loop_uvs[l0], loop_uvs[l1], loop_uvs[l2]
        dp1, dp2 = p1 - p0, p2 - p0
        du1, dv1 = u1[0] - u0[0], u1[1] - u0[1]
        du2, dv2 = u2[0] - u0[0], u2[1] - u0[1]
        det = du1 * dv2 - du2 * dv1
        if abs(det) < 1e-12:
            continue
        r = 1.0 / det
        sd = (dp1 * dv2 - dp2 * dv1) * r
        td = (dp2 * du1 - dp1 * du2) * r
        for li in (l0, l1, l2):
            nn = loops[li][1]
            k = (corner[li], round(nn[0], 2), round(nn[1], 2), round(nn[2], 2))
            tan_s[k] = tan_s.get(k, Vector((0, 0, 0))) + sd
            tan_t[k] = tan_t.get(k, Vector((0, 0, 0))) + td
    out = []
    for li in range(len(loops)):
        nn = Vector(loops[li][1])
        k = (corner[li], round(nn.x, 2), round(nn.y, 2), round(nn.z, 2))
        sd = tan_s.get(k)
        if sd is None or sd.length < 1e-9:
            t_orth = nn.orthogonal().normalized()
            out.append((t_orth.x, t_orth.y, t_orth.z, 1.0))
        else:
            t_orth = sd - nn * nn.dot(sd)
            if t_orth.length < 1e-9:
                t_orth = nn.orthogonal()
            t_orth.normalize()
            td = tan_t[k]
            w = -1.0 if nn.cross(sd).dot(td) < 0.0 else 1.0
            out.append((t_orth.x, t_orth.y, t_orth.z, w))
    return out


def kit_record(rec, me, steps=2, none_slot=None):
    """A write_glb record from a decimated mesh (corner normals and colours; alpha snapped to k / steps: the tint code,
    or a tier-A landmark's surface class, steps 15; preserves UVMap, material primitives, and regenerates TANGENT)."""
    tris = tri_count(me)
    col = me.color_attributes["Col"].data
    nrm = me.corner_normals
    loops, corner = [], []
    for li, lp in enumerate(me.loops):
        r, g, b, a = col[li].color
        loops.append((tuple(me.vertices[lp.vertex_index].co), tuple(nrm[li].vector), (r, g, b, round(a * steps) / steps)))
        corner.append(lp.vertex_index)
    all_tris = [tuple(t.loops) for t in me.loop_triangles]
    out = {"name": rec["name"], "loops": loops, "tris": all_tris}

    if rec.get("attrs"):  # (decimation interpolates custom attributes & UVs; TANGENT is recomputed on new geometry)
        w = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
        out_attrs = {}
        loop_uvs = None
        if "TEXCOORD_0" in rec["attrs"] and me.uv_layers:
            m = rec["attrs"]["TEXCOORD_0"]
            uv_data = me.uv_layers[0].data
            loop_uvs = [(uv_data[li].uv[0], 1.0 - uv_data[li].uv[1]) for li in range(len(me.loops))]
            if m.get("normalized"):
                loop_uvs = [(max(0.0, min(1.0, u)), max(0.0, min(1.0, v))) for u, v in loop_uvs]
            out_attrs["TEXCOORD_0"] = {**{k: m[k] for k in ("componentType", "normalized", "type")}, "values": loop_uvs}
        for name, m in rec["attrs"].items():
            if name in ("TEXCOORD_0", "TANGENT"):
                continue
            out_attrs[name] = {**{k: m[k] for k in ("componentType", "normalized", "type")},
                               "values": [tuple(me.color_attributes["X" + name].data[li].color)[:w[m["type"]]] for li in range(len(me.loops))]}
        if "TANGENT" in rec["attrs"] and loop_uvs is not None:
            m = rec["attrs"]["TANGENT"]
            out_attrs["TANGENT"] = {**{k: m[k] for k in ("componentType", "normalized", "type")},
                                    "values": _compute_tangents(loops, all_tris, loop_uvs, corner)}
        if out_attrs:
            out["attrs"] = out_attrs

    if rec.get("primitives") is not None or rec.get("material") is not None:
        by_mat, mat_order = {}, []
        for lt in me.loop_triangles:
            slot = me.polygons[lt.polygon_index].material_index
            mat_id = None if (none_slot is not None and slot == none_slot) else slot
            if mat_id not in by_mat:
                by_mat[mat_id] = []
                mat_order.append(mat_id)
            by_mat[mat_id].append(tuple(lt.loops))
        if rec.get("primitives") is not None or len(mat_order) > 1:
            out["primitives"] = [
                {"tris": by_mat[m_id], **({"material": m_id} if m_id is not None else {})}
                for m_id in mat_order
            ]
        elif mat_order and mat_order[0] is not None:
            out["material"] = mat_order[0]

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


def standing(rec, tl, rnd):
    """A spray bent in the middle (two quads that share two corners) as one flat card about the same middle, as wide as it was: → ([corner indices of its
    two triangles], {corner: its new place}, its normal); None: no such spray. The card stands at a slant of its own, any way round but more up and out of
    the crown: laid flat from end to end they were all nearly level, seen from the street a stack of thin dark layers with sky between them."""
    tris = [rec["idx"][3 * t:3 * t + 3] for t in tl]
    if len(tl) != 4:
        return None
    key = lambda i: tuple(round(v, 4) for v in rec["pos"][i])  # noqa: E731
    dist = lambda p, q: sum((x - y) ** 2 for x, y in zip(p, q)) ** 0.5  # noqa: E731
    unit = lambda v: [x / (sum(y * y for y in v) ** 0.5 or 1.0) for x in v]  # noqa: E731
    cross = lambda u, v: [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]  # noqa: E731
    outer = lambda ts: [e for e, n in collections.Counter(frozenset((key(t[k]), key(t[k - 1]))) for t in ts for k in range(3)).items() if n == 1]  # noqa: E731
    for near, far in ((h, [q for q in tris if q not in h]) for h in ([tris[0], q] for q in tris[1:])):
        N, F = ({key(i) for t in half for i in t} for half in (near, far))
        mid = N & F
        if len(N) != 4 or len(F) != 4 or len(mid) != 2:
            continue
        over = {m: next((next(iter(e - {m})) for e in outer(far) if m in e and e != mid), None) for m in mid}  # (the end above each middle corner)
        foot = {m: next((next(iter(e - {m})) for e in outer(near) if m in e and e != mid), None) for m in mid}  # (and the root below it)
        if None in over.values() or None in foot.values():
            continue
        m1, m2 = sorted(mid)
        c = [sum(v) / 6 for v in zip(*(N | F))]
        o = unit([c[0], 0.0, c[2]])
        d = unit([rnd.gauss(0, 1) + 0.7 * o[0], rnd.gauss(0, 1) + 0.5, rnd.gauss(0, 1) + 0.7 * o[2]])  # (y is up)
        a = rnd.uniform(0, 6.283)
        s = unit(cross(d, (math.sin(a), 0.3, math.cos(a))))
        h = 0.5 * dist(m1, m2)
        to = {key(i): i for t in far for i in t}
        place, tri = {}, [[to[over[key(i)]] if key(i) in mid else i for i in t] for t in near]
        for m, q in ((m1, h), (m2, -h)):
            for k, e in ((foot[m], -h), (over[m], h)):
                place[k] = tuple(c[x] + q * s[x] + e * d[x] for x in range(3))
        nrm = tuple(unit([sum(v) for v in zip(*(rec["nrm"][i] for t in tris for i in t))]))
        return tri, {i: place[key(i)] for t in tri for i in t}, nrm
    return None


def thin_cards(rec, sets, share, crown=(1, 1, 1)):
    """Loops of the cards a level keeps: crossed partners go first (one card per set left), then whole sets by a seeded
    hash, the kept ones grown about their centre so the crown keeps its cover (×1.5 at most; blades ×1.25).
    crown: a tree's own (size, light, nearness to the crown's middle) at this level, over that (crowns.json; vnkit_d.py dress_crown)."""
    import random
    rnd = random.Random(len(rec["idx"]))
    picked, qs = [], []
    # leaf blades (fronds, banana leaves: units of more than two quads) keep 30 % at least: below it a palm keeps a handful of
    # fronds and reads as a bare pole. A tree's bent sprays (two quads) come three or four to a twig: from afar a fifth fewer do, each one standing card: two triangles for four.
    # (Grown ×1.2 at most in the middle level: at ×1.5 it had half as much leaf again to paint as before, and a street of old trees took 8 % longer a frame.)
    kind = lambda us: (lambda n: 2 if n > 4 else 1 if n > 2 else 0)(max(len(t) for t in us))  # noqa: E731
    for blades in (0, 1, 2):
        sh = (share, 0.8 * share, max(share, 0.3))[blades]
        mine = [(c, us) for c, us in sets if kind(us) == blades]
        total = sum(len(t) for _, us in mine for t in us)
        pk = [(c, us[:max(1, int(len(us) * sh)) if len(us) > 1 else 1]) for c, us in mine]
        kept = sum(len(t) for _, us in pk for t in us)
        picked += pk
        qs += [max(0.0, 1 - sh * total / max(kept, 1))] * len(pk)
    loops, tris = [], []
    names = list(rec["attrs"])
    out_attrs = {n: [] for n in names}
    drop = [rnd.random() < q for q in qs]
    # (a tree's sprays evenly in the order they were set, three or four to a twig: by chance some boughs lost all of theirs and stood bare)
    due = 0.5
    for i in sorted((i for i, (_, us) in enumerate(picked) if kind(us) == 1), key=lambda i: min(t for tl in picked[i][1] for t in tl)):
        due += 1 - qs[i]
        drop[i] = due < 1
        due -= not drop[i]
    if all(drop) and drop:  # (never none: the biggest set stays)
        drop[max(range(len(picked)), key=lambda i: sum(len(t) for t in picked[i][1]))] = False
    left = [c for (c, _), dr in zip(picked, drop) if not dr]
    mid = [sum(x) / len(x) for x in zip(*left)]
    for (c, us), dr, q in zip(picked, drop, qs):
        if dr:
            continue
        to = [mid[k] + crown[2] * (c[k] - mid[k]) for k in range(3)]
        for tl in us:
            g = min(1.25 if len(tl) > 4 else 1.2 if len(tl) == 4 and share > 0.3 else 1.5, (1 / (1 - q)) ** 0.5) if q else 1.0
            g *= crown[0]
            card = standing(rec, tl, rnd)
            for t in card[0] if card else [rec["idx"][3 * t:3 * t + 3] for t in tl]:
                tri = []
                for i in t:
                    p, nn = (card[1][i], card[2]) if card else (rec["pos"][i], rec["nrm"][i])
                    r, gg, b, al = rec["rgba"][i]
                    loops.append((tuple(to[k] + (p[k] - c[k]) * g for k in range(3)), nn, (*(min(1.0, crown[1] * v) for v in (r, gg, b)), round(al * 2) / 2)))
                    for n in names:
                        out_attrs[n].append(rec["attrs"][n]["values"][i])
                    tri.append(len(loops) - 1)
                tris.append(tuple(tri))
    return loops, tris, out_attrs


def _card_material(rec):
    """Material index carried by foliage card triangles in `rec` (or None)."""
    prims = rec.get("primitives")
    if not prims:
        return rec.get("material")
    w = rec.get("attrs", {}).get("_WIND")
    if w:
        T = len(rec["idx"]) // 3
        tri_mat = [None] * T
        for tri0, n_tris, mat_idx in prims:
            for t in range(tri0, tri0 + n_tris):
                tri_mat[t] = mat_idx
        card_mats = [tri_mat[t] for t in range(T) if all(w["values"][i][1] > 0.02 for i in rec["idx"][3 * t:3 * t + 3])]
        if card_mats:
            return card_mats[-1]
    for _, _, mat_idx in prims:
        if mat_idx is not None:
            return mat_idx
    return prims[-1][2]


def merged(rec, rest, cards):
    """One write_glb record: the decimated rest (kit_record) and the kept cards."""
    loops, tris, attrs = cards
    card_mat = _card_material(rec)
    if rest is None:
        out = {"name": rec["name"], "loops": [], "tris": [], "attrs": {n: {**{k: m[k] for k in ("componentType", "normalized", "type")}, "values": []} for n, m in rec["attrs"].items()}}
        out.update({k: rec["extras"][k] for k in ("size", "min", "tint", "note", "rail", "hide") if k in rec["extras"]})
        if card_mat is not None:
            out["material"] = card_mat
    else:
        out = rest
    o = len(out["loops"])
    out["loops"] = out["loops"] + loops
    card_tris = [tuple(i + o for i in t) for t in tris]
    out["tris"] = out["tris"] + card_tris
    for n in out.get("attrs", {}):
        out["attrs"][n]["values"] = list(out["attrs"][n]["values"]) + attrs[n]
    if card_tris:
        if "primitives" in out:
            prims = [dict(pr, tris=list(pr["tris"])) for pr in out["primitives"]]
            match = next((pr for pr in prims if pr.get("material") == card_mat), None)
            if match is not None:
                match["tris"].extend(card_tris)
            else:
                prims.append({"tris": card_tris, **({"material": card_mat} if card_mat is not None else {})})
            out["primitives"] = prims
        elif "material" in out and out["material"] != card_mat:
            rest_tris = out["tris"][:len(out["tris"]) - len(card_tris)]
            rest_mat = out.pop("material")
            out["primitives"] = [
                {"tris": rest_tris, **({"material": rest_mat} if rest_mat is not None else {})},
                {"tris": card_tris, **({"material": card_mat} if card_mat is not None else {})},
            ]
        elif "material" not in out and card_mat is not None:
            if len(out["tris"]) == len(card_tris):
                out["material"] = card_mat
            else:
                rest_tris = out["tris"][:len(out["tris"]) - len(card_tris)]
                out["primitives"] = [
                    {"tris": rest_tris},
                    {"tris": card_tris, "material": card_mat},
                ]
    return out


def _level_gl_resources(rs, src_js, src_bin):
    """Collect and remap only the materials/textures/images/samplers referenced by `rs` for a single LOD level."""
    if not src_js.get("materials"):
        return {}
    mat_map, tex_map, img_map, samp_map = {}, {}, {}, {}
    mats, texs, imgs, samps = [], [], [], []

    def samp(i):
        if i not in samp_map:
            samp_map[i] = len(samps)
            samps.append(dict(src_js["samplers"][i]))
        return samp_map[i]

    def img(i):
        if i not in img_map:
            im = dict(src_js["images"][i])
            if "bufferView" in im:
                bv = src_js["bufferViews"][im.pop("bufferView")]
                off = bv.get("byteOffset", 0)
                im["data"] = src_bin[off:off + bv["byteLength"]]
            img_map[i] = len(imgs)
            imgs.append(im)
        return img_map[i]

    def tex(i):
        if i not in tex_map:
            t = dict(src_js["textures"][i])
            if t.get("sampler") is not None:
                t["sampler"] = samp(t["sampler"])
            if t.get("source") is not None:
                t["source"] = img(t["source"])
            tex_map[i] = len(texs)
            texs.append(t)
        return tex_map[i]

    def remap_tex(obj, key=None):
        if isinstance(obj, dict):
            if key and key.endswith("Texture") and "index" in obj:
                return {**obj, "index": tex(obj["index"])}
            return {k: remap_tex(v, k) for k, v in obj.items()}
        if isinstance(obj, list):
            return [remap_tex(v) for v in obj]
        return obj

    def mat(i):
        if i not in mat_map:
            mat_map[i] = len(mats)
            mats.append(remap_tex(src_js["materials"][i]))
        return mat_map[i]

    for r in rs:
        for pr in r.get("primitives", ()):
            if pr.get("material") is not None:
                pr["material"] = mat(pr["material"])
        if r.get("material") is not None:
            r["material"] = mat(r["material"])

    out = {}
    if mats:
        out["materials"] = mats
    if texs:
        out["textures"] = texs
    if imgs:
        out["images"] = imgs
    if samps:
        out["samplers"] = samps
    return out


def run_kit(a):
    raw_src = open(a.src, "rb").read()
    src_js, src_bin = read_glb(raw_src)
    recs = read_kit(raw_src)
    none_slot = len(src_js.get("materials", []))
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "crowns.json"), encoding="utf-8") as f:
        crowns = json.load(f)
    stats, packs = {}, {lv: [] for lv in a.levels}
    imp = []
    for rec in recs:
        tris0 = len(rec["idx"]) // 3
        st = stats[rec["name"]] = {"radius": radius(rec["pos"]), "lods": {0: {"tris": tris0, "verts": len(rec["pos"])}}}
        sets = card_units(rec)
        incard = {t for _, us in sets for u in us for t in u}
        rest = _sub(rec, [t not in incard for t in range(tris0)]) if incard else rec
        ob, prev = (kit_object(rest, none_slot=none_slot) if rest["idx"] else None), tris0
        tall = sets and rec["extras"].get("size", [0, 0, 0])[1] >= a.impostor_min and a.atlas
        for lv in a.levels:
            if tall and lv == max(a.levels):  # the last level: crossed billboards of a render (below)
                imp.append((rec, lv))
                break
            rt = len(rest["idx"]) // 3
            r = kit_record(rest, reduced(ob, rt, a.shares[lv], a.cull[lv], a.min_tris, wood=bool(sets), letters=a.letters and lv == 1), 15 if a.pack.startswith("lma-") else 2, none_slot=none_slot) if ob else None
            if sets:
                r = merged(rec, r, thin_cards(rec, sets, a.shares[lv], crowns.get(rec["name"], {}).get(str(lv), (1, 1, 1))))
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
            gl_res = _level_gl_resources(rs, src_js, src_bin)
            write_glb(rs, os.path.join(a.out, f"{a.pack}-l{lv}.glb"), extras={"lod": lv, "source": os.path.basename(a.src)}, **gl_res)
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


if __name__ == "__main__":
    main()
