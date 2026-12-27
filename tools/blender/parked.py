"""Parked vehicles for the measured streets: a few models of the vehicle catalog (web/assets/game/vehicles) as one closed
body each, decimated to two levels, with one picture, so a whole row of them is one mesh (measured/parked.js).

  sh tools/heavy.sh blender -b --factory-startup -P tools/blender/parked.py [-- honda_sh …]

Writes web/assets/game/parked/<id>.glb.gz (each under 200 kB): a mesh <id>-<level> a level; TEXCOORD_0 into the picture; COLOR_0 (sRGB-coded) what the
picture is multiplied by; its alpha over 0.5 = painted: whoever draws it multiplies the owner's paint in as well (0.75: and gives it no clear coat)."""
import gzip, json, math, os, struct, sys, tempfile
from pathlib import Path

import bmesh, bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
V = Path(os.environ.get("VEHICLES", ROOT / "web/assets/game/vehicles"))  # (the files with their windows cut along the outline: vehicles/windows.py)
CLOSE, CAR = 11000, 23000  # (CAR: a car's, before its wheels: under half its triangles, its arches and bonnet edges were gone)
# a vehicle seen from a few steps: its picture's seams stay whole; in a file of its own, parked/<id>-close.glb.gz, without the picture
# id: triangles aimed at for the levels (those of honda_vision come from vehicles/vehicle_build.py, with the model itself)
MODELS = {"car_honda_crv": (6000, 1600, CAR), "car_mazda_cx5": (6000, 1600, CAR), "car_hyundai_accent": (6000, 1600, CAR), "car_toyota_innova": (5200, 2500, CAR + 1200), "car_toyota_vios": (6000, 1600, CAR),
          "honda_wave_rs": (4200, 1100, CLOSE), "yamaha_sirius": (4200, 1100, CLOSE), "honda_sh": (4200, 1100, CLOSE)}
if "--" in sys.argv: MODELS = {k: MODELS[k] for k in sys.argv[sys.argv.index("--") + 1:]}
SIZE, SKIP = 1024, ("interior", "steering", "_card", "kickstand")
def rays(meshes):
    bm = bmesh.new()
    for m, M in meshes: t = m.copy(); t.transform(M); bm.from_mesh(t)
    return BVHTree.FromBMesh(bm)
def torn(ref, got, step=0.04):
    """Percent of what one sees of the vehicle (8 sides, two heights) that lies over 15 cm deeper than in the full model. (Open edges tell nothing: thinning alone triples their share.)"""
    n = bad = 0
    for up in (0.12, 0.6):
        for k in range(8):
            a = math.pi * k / 4 + 0.2; d = -Vector((math.cos(a), math.sin(a), up)).normalized(); x = d.cross(Vector((0, 0, 1))).normalized(); y = x.cross(d); o = Vector((0, 0, 0.8)) - d * 8
            for i in range(-68, 69):
                for j in range(-38, 39):
                    p = o + x * i * step + y * j * step; h = ref.ray_cast(p, d); g = got.ray_cast(p, d) if h[0] else (None,)
                    if g[0]: n += 1; bad += g[3] > h[3] + 0.15
    return 100 * bad / n
def weld(bm):
    """Joins the points of a mesh that lie on each other and do not face opposite ways (a glTF is split along every seam of its picture); the two skins of a sheet stay two, or the outer one may go."""
    at, to = {}, {}; bm.normal_update()
    for v in bm.verts:
        same = at.setdefault(tuple(round(q * 4000) for q in v.co), []); w = next((w for w in same if w.normal.dot(v.normal) > -0.7), None)
        if w: to[v] = w
        else: same.append(v)
    bmesh.ops.weld_verts(bm, targetmap=to)
def hide(objs, grow=0):
    """Deletes the faces nobody outside can see (door frames, linings, the engine): no ray from them leaves the vehicle; not those within `grow` faces of what is seen (a jamb closes the gap round a door)."""
    all_, bms = bmesh.new(), []
    for o in objs:
        bm = bmesh.new(); bm.from_mesh(o.data); bms.append(bm); grow and weld(bm); t = o.data.copy(); t.transform(o.matrix_world); all_.from_mesh(t)
    tree = BVHTree.FromBMesh(all_); n = 160; rays = [Vector((math.cos(k * 2.39996) * math.sqrt(1 - z * z), math.sin(k * 2.39996) * math.sqrt(1 - z * z), z)) for k in range(n) for z in [1 - 1.25 * (k + 0.5) / n]]
    for o, bm in zip(objs, bms):
        M, N = o.matrix_world, o.matrix_world.to_3x3().inverted().transposed(); gone = []
        for f in bm.faces:
            c, nn = M @ f.calc_center_median(), (N @ f.normal).normalized()
            if not any(abs(d.dot(nn)) > 0.12 and tree.ray_cast(c + d * 0.004, d)[0] is None for d in rays): gone.append(f)
        for _ in range(grow): lost = set(gone); gone = [f for f in gone if all(q in lost for v in f.verts for q in v.link_faces)]
        bmesh.ops.delete(bm, geom=gone, context="FACES"); bm.to_mesh(o.data); bm.free()
    all_.free()
def wheel(o, bike, n=16):
    """A plain wheel in the place of a modelled one, whose spokes no decimation leaves whole: a tyre, a rim, five spokes; a car's stands on a dark disc."""
    P = [o.matrix_world @ v.co for v in o.data.vertices]; lo, hi = (Vector([f(p[i] for p in P) for i in range(3)]) for f in (min, max))
    c, R = (lo + hi) / 2, (hi.z - lo.z) / 2; w = min((hi.x - lo.x) / 2, R * (0.2 if bike else 0.36)); V, F, C = [], [], []
    at = lambda x, r, t: (c.x + x, c.y + r * math.cos(t), c.z + r * math.sin(t))
    def quad(a, b, d, e, k, both=False):
        a, b, d, e = map(Vector, (a, b, d, e)); m = (a + b + d + e) / 4 - c; turn = (b - a).cross(e - a).dot(m) < 0  # (faces away from the hub)
        for q4 in ([(a, b, d, e), (e, d, b, a)] if both else [(e, d, b, a) if turn else (a, b, d, e)]): i = len(V); V.extend(q4); F.extend(((i, i + 1, i + 2), (i, i + 2, i + 3))); C.extend([(k, k, k * 1.03, 1)] * 6)
    q = 0.74 if bike else 0.68
    for i in range(n):
        t, u = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n; prof = [(.7, 1), (1, q)] if n < 20 else [(.42, 1), (.78, .965), (.97, .9), (1, .83), (.9, q)]  # (seen from near: a round tyre)
        quad(at(-w * prof[0][0], R, t), at(-w * prof[0][0], R, u), at(w * prof[0][0], R, u), at(w * prof[0][0], R, t), 0.022)
        for x in (-1, 1):
            for (a0, r0), (a1, r1) in zip(prof, prof[1:]): quad(at(x * w * a0, R * r0, t), at(x * w * a0, R * r0, u), at(x * w * a1, R * r1, u), at(x * w * a1, R * r1, t), 0.026)
            quad(at(x * w, R * q, t), at(x * w, R * q, u), at(x * w * .5, R * (q - .08), u), at(x * w * .5, R * (q - .08), t), 0.1 if bike else 0.3)
        if not bike: quad(at(0, R * q, t), at(0, R * q, u), at(0, 0, u), at(0, 0, t), 0.03, True)
    for i in range(5):
        for x in ((0,) if bike else (-w * .75, w * .75)): t = 2 * math.pi * i / 5; quad(at(x, R * .1, t - .8), at(x, R * q, t - .1), at(x, R * q, t + .1), at(x, R * .1, t + .8), 0.12 if bike else 0.36, bike)
    me = bpy.data.meshes.new("wheel"); me.from_pydata(V, [], F); at_ = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER"); at_.data.foreach_set("color", np.array(C, np.float32).reshape(-1))
    g = bpy.data.objects.new(o.name.replace("mesh", "") + "_plain", me); bpy.context.scene.collection.objects.link(g); return g
def thin(c, ratio):
    """Object c thinned to `ratio` of its triangles, each loose piece by itself: a door's or a wing's big flat panels go for next to nothing, and with
    them the door; a piece that has lost a tenth of its area gets half as many triangles again, until it is all there."""
    c.modifiers.clear(); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.separate(type="LOOSE"); bpy.ops.object.mode_set(mode="OBJECT"); parts = list(bpy.context.selected_objects)
    for q in parts:
        whole, area = q.data, sum(f.area for f in q.data.polygons); bpy.context.view_layer.objects.active = q
        for k in range(6):
            q.data = whole.copy(); m = q.modifiers.new("d", "DECIMATE"); m.ratio = min(1, ratio * 1.5 ** k); m.use_collapse_triangulate = True; bpy.ops.object.select_all(action="DESELECT"); q.select_set(True); bpy.ops.object.modifier_apply(modifier="d")
            if ratio * 1.5 ** k >= 1 or sum(f.area for f in q.data.polygons) > 0.9 * area: break
    for q in parts: q.select_set(True)
    bpy.context.view_layer.objects.active = c; bpy.ops.object.join(); return c
def edges(c):
    """Welds object c (a glTF comes split along every seam of its picture; thinned so, each side goes its own way and leaves a slit) and returns the group of its open borders, which
    then stay where they are while it is thinned: wheel arches, the bonnet's and the doors' edges."""
    bm = bmesh.new(); bm.from_mesh(c.data); weld(bm); bm.verts.index_update()
    keep = sorted({v.index for e in bm.edges if len(e.link_faces) != 2 for v in e.verts}); print(c.name, len(bm.faces), "faces", len(keep), "kept points"); bm.to_mesh(c.data); bm.free(); g = c.vertex_groups.new(name="keep"); g.add(keep, 1, "REPLACE"); return g.name
def shed(me, size):
    """Takes out of a mesh the pieces smaller than `size` m and what only the road sees."""
    bm = bmesh.new(); bm.from_mesh(me); seen, gone = set(), [f for f in bm.faces if f.normal.z < -0.7 and f.calc_center_median().z < 0.3]
    for v0 in bm.verts:
        if v0 in seen: continue
        part, todo = [], [v0]; seen.add(v0)
        while todo:
            v = todo.pop(); part.append(v)
            for e in v.link_edges:
                o = e.other_vert(v)
                if o not in seen: seen.add(o); todo.append(o)
        lo, hi = (Vector([f(v.co[i] for v in part) for i in range(3)]) for f in (min, max))
        if (hi - lo).length < size: gone += [f for v in part for f in v.link_faces]
    bmesh.ops.delete(bm, geom=list(set(gone)), context="FACES"); bm.to_mesh(me); bm.free()
def box(a, r):
    """The mean over the square of 2r + 1 texels round each."""
    for ax in (0, 1): p = [(0, 0)] * a.ndim; p[ax] = (r + 1, r); c = np.cumsum(np.pad(a, p, "edge"), ax, np.float64); n = c.shape[ax]; c = np.take(c, range(2 * r + 1, n), ax) - np.take(c, range(n - 2 * r - 1), ax); a = c / (2 * r + 1)
    return a
def calm(me, paint, least=0.014):
    """paint (corners in the paint, 0-4, a face) without its spots: a patch of either kind smaller than `least` m2 takes its surroundings'. -> which faces turned"""
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); turned = np.zeros(len(paint), bool)
    for own in (False, True):  # (dark spots in the paint first)
        seen = (paint >= 2) != own
        for i in range(len(paint)):
            if seen[i]: continue
            part, todo, area = [], [i], 0.0; seen[i] = True
            while todo:
                k = todo.pop(); part.append(k); area += bm.faces[k].calc_area()
                for e in bm.faces[k].edges:
                    for f in e.link_faces:
                        if not seen[f.index]: seen[f.index] = True; todo.append(f.index)
            if area < least and any(len(e.link_faces) > 1 and ((paint[f.index] >= 2) != own) for k in part for e in bm.faces[k].edges for f in e.link_faces): paint[part] = 0 if own else 4; turned[part] = True
    bm.free(); return turned
for name, levels in MODELS.items():
    out = []
    bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete()
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "m.glb"; b = gzip.decompress((V / f"veh-{name}.glb.gz").read_bytes()); L = struct.unpack("<I", b[12:16])[0]; j = json.loads(b[20:20 + L])
        for q in (q for m in j["meshes"] for q in m["primitives"]): q["attributes"] = {k: v for k, v in q["attributes"].items() if k[0] != "_"}  # (the importer cannot read ours)
        t = json.dumps(j).encode(); t += b" " * (-len(t) % 4); p.write_bytes(b"glTF" + struct.pack("<II", 2, 20 + len(t) + len(b) - 20 - L) + struct.pack("<I", len(t)) + b"JSON" + t + b[20 + L:]); bpy.ops.import_scene.gltf(filepath=str(p))
    base = next(n.image for m in bpy.data.materials if m.name.startswith(name) for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and any(l.to_socket.name == "Base Color" or l.to_node.type in ("MIX", "MIX_RGB") for l in n.outputs[0].links))
    w = base.size[0]; pic = np.array(base.pixels[:], np.float32).reshape(w, w, 4)
    # the paint: near white, or the hue of the picture's ground, which then turns grey so that any paint can go over it
    hi, lo = pic[..., :3].max(2), pic[..., :3].min(2); bg = pic[2, 2, :3]
    if np.ptp(bg) > 0.25: d = (pic[..., :3] - lo[..., None]) / np.maximum(hi - lo, 1e-3)[..., None]; paint_at = (hi - lo > 0.35 * hi) & (hi > 0.15) & (np.abs(d - (bg - bg.min()) / np.ptp(bg)).max(2) < 0.3); pic[paint_at, :3] = np.minimum(1, hi[paint_at] / bg.max() * 0.9)[:, None]
    else: paint_at = (lo > 0.5) & (hi - lo < 0.22) if name[:4] == "car_" else (lo > 0.55) & (hi - lo < 0.14)  # (a white car's picture is cream here and there: white splinters in any other paint)
    if name[:4] == "car_": pic[~paint_at & (hi < 0.42), :3] *= 0.5; pic[~paint_at & (hi >= 0.42) & (hi < 0.66) & (hi - lo < 0.12), :3] *= 0.3  # (glass and rubber are near black in the street's light)
    else:  # (a motorbike's picture is a photo laid on: torn highlights in the paint, white flecks in the dark parts. The paint turns one calm ground, softly shaded; the rest loses its flecks)
        if np.ptp(bg) <= 0.25: paint_at |= (lo > 0.36) & (hi - lo < 0.12 * hi)
        paint_at = box(paint_at.astype(np.float32), 14) > 0.5; P = paint_at[..., None].astype(np.float32); own, rest = (box(pic[..., :3] * q, k) / np.maximum(box(q, k), 1e-3) for q, k in ((P, 40), (1 - P, 4)))
        g = own.mean(2, keepdims=True); pic[..., :3] = np.where(P > 0, 0.94 + np.clip(g - 0.85, -0.1, 0.05), np.minimum(rest, 0.2 + 0.7 * (rest - rest.min(2, keepdims=True))))
    n = SIZE
    ix = (np.arange(n) * w / n).astype(int); small = np.mean([pic[np.minimum(w - 1, ix + a)][:, np.minimum(w - 1, ix + b)] for a in range(max(1, w // n)) for b in range(max(1, w // n))], axis=0)
    atlas = small.astype(np.float32); atlas[:8, :8] = 1  # (a white corner for what has no picture)
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH" and not any(s in o.name for s in SKIP)]
    own = lambda o: (c := o.copy(), setattr(c, "data", o.data.copy()), setattr(c, "name", o.name.replace("mesh", "") + "_near"), bpy.context.scene.collection.objects.link(c))[0]
    fine = [wheel(o, True, 30) if "wheel" in o.name else own(o) if name[:4] == "car_" else o for o in objs] if len(levels) > 2 else None
    objs = [wheel(o, name[:4] != "car_") if "wheel" in o.name else o for o in objs]; bpy.context.view_layer.update()
    full = rays([(o.data, o.matrix_world) for o in objs]); hide([o for o in objs if "wheel" not in o.name])
    if fine and name[:4] == "car_": hide([o for o in fine if "wheel" not in o.name], 4)
    top = [p.y for o in objs for p in (o.matrix_world @ v.co for v in o.data.vertices) if p.z > 0.95]; ahead = 1 if sum(top) > 0 else -1  # (the mirrors are in front)
    for lv, want in enumerate(levels):
        parts = []
        if lv == 1 and name[:4] == "car_":  # (a car from afar: the near one, its sheets welded into one. Thinned from the full model, sheet by sheet, a quarter of what one saw of it was torn open)
            c = near.copy(); c.data = near.data.copy(); bpy.context.scene.collection.objects.link(c); bpy.ops.object.select_all(action="DESELECT"); c.select_set(True); bpy.context.view_layer.objects.active = c
            bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=0.03); bpy.ops.object.mode_set(mode="OBJECT"); shed(c.data, 0.12)
            m = c.modifiers.new("d", "DECIMATE"); m.ratio = min(1, 1.1 * want / len(c.data.polygons)); m.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier="d")
            bpy.ops.mesh.customdata_custom_splitnormals_clear(); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(62)); c.name = c.data.name = f"{name}-1"; c.data.use_fake_user = True; out.append(c.data); print(c.name, len(c.data.polygons), [round(v, 2) for v in c.dimensions]); continue
        total = sum(len(o.data.polygons) for o in (fine if lv == 2 else objs))
        glass = sum(len(o.data.polygons) for o in (fine if lv == 2 else objs) if "glass" in o.name) if name[:4] == "car_" else 0
        for o in fine if lv == 2 else objs:
            c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c); c.parent = None; c.data.transform(o.matrix_world); c.matrix_world = Matrix()
            textured = any(m and m.name.startswith(name) for m in c.data.materials) and "glass" not in o.name and "wheel" not in o.name
            bpy.ops.object.select_all(action="DESELECT"); c.select_set(True); bpy.context.view_layer.objects.active = c
            bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=0.03 if lv and name[:4] == "car_" and "wheel" not in o.name else 0.002) if lv < 2 else None; bpy.ops.object.mode_set(mode="OBJECT")
            if "wheel" not in o.name: shed(c.data, (0.07, 0.3, 0)[lv])
            pane = "glass" in o.name and name[:4] == "car_"
            if pane:  # (a flat pane needs its outline and little else)
                bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=0.0015); bpy.ops.mesh.dissolve_limited(angle_limit=math.radians((5, 14, 4)[lv])); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode="OBJECT")
            m = c.modifiers.new("d", "DECIMATE"); m.ratio = 1 if "wheel" in o.name else min(1, 0.17 * want * len(o.data.polygons) / glass / len(c.data.polygons)) if pane else min(1, want * (0.83 if glass else 1) / (total - glass)); m.use_collapse_triangulate = True
            if lv == 2 and name[:4] == "car_" and not pane and "wheel" not in o.name: m.vertex_group = edges(c); m.invert_vertex_group, m.vertex_group_factor, m.ratio = True, 1, min(1, m.ratio * (1.6 if "door" in o.name else 1))
            if lv == 2 or "wheel" in o.name: bpy.ops.object.modifier_apply(modifier="d")
            else: c = thin(c, 0.93 * m.ratio)  # (0.93: what the torn pieces get on top)
            if lv == 2: bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=0.0015 if textured else 0.0006); bpy.ops.object.mode_set(mode="OBJECT")  # (smooth over the seams)
            if lv == 2 and textured: m = c.modifiers.new("s", "LAPLACIANSMOOTH"); m.lambda_factor, m.lambda_border, m.iterations = 0.12, 0, 2; bpy.ops.object.modifier_apply(modifier="s")  # (its dents, which a clear coat would show)
            bpy.ops.mesh.customdata_custom_splitnormals_clear(); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(62))
            was = np.zeros(len(c.data.loops) * 3, np.float32); c.data.corner_normals.foreach_get("vector", was); was = was.reshape(-1, 3)
            if textured:  # (the shapes keep their edges; the light falls on them as on their smoothed selves, or the coat shows every dent)
                g = c.copy(); g.data = c.data.copy(); bpy.context.scene.collection.objects.link(g); bpy.context.view_layer.objects.active = g; g.select_set(True); c.select_set(False)
                bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=0.006); bpy.ops.object.mode_set(mode="OBJECT")
                m = g.modifiers.new("s", "SMOOTH"); m.factor, m.iterations = 0.5, 10; bpy.ops.object.modifier_apply(modifier="s"); bpy.ops.mesh.customdata_custom_splitnormals_clear(); bpy.ops.object.shade_smooth()
                bpy.context.view_layer.objects.active = c; c.select_set(True); m = c.modifiers.new("t", "DATA_TRANSFER"); m.object = g; m.use_loop_data = True; m.data_types_loops = {"CUSTOM_NORMAL"}; m.loop_mapping = "POLYINTERP_LNORPROJ"; m.mix_factor = 0.85; bpy.ops.object.modifier_apply(modifier="t"); bpy.data.objects.remove(g)
                now = np.zeros(len(was) * 3, np.float32); c.data.corner_normals.foreach_get("vector", now); now = now.reshape(-1, 3); off = (now * was).sum(1) < 0.8; now[off] = was[off]; c.data.normals_split_custom_set(now)  # (at a sheet's edge the nearest smoothed face may be its other side: black flecks along the doors and arches)
            me = c.data; L = len(me.loops); T = len(me.polygons)
            if not T: bpy.data.objects.remove(c); continue
            uv = np.zeros(L * 2, np.float32); lay = me.uv_layers.active or me.uv_layers.new(name="UVMap")
            col = np.ones((L, 4), np.float32); ca = me.color_attributes[0] if me.color_attributes else None
            if ca:
                buf = np.zeros(len(ca.data) * 4, np.float32); ca.data.foreach_get("color", buf); buf = buf.reshape(-1, 4); vi = np.zeros(L, np.int32); me.loops.foreach_get("vertex_index", vi); col[:] = buf[vi] if ca.domain == "POINT" else buf
            if textured:
                lay.data.foreach_get("uv", uv); q = uv.reshape(-1, 3, 2) % 1.0; paint = np.zeros(T)
                for a, b, e in ((1/3, 1/3, 1/3), (.6, .2, .2), (.2, .6, .2), (.2, .2, .6)):
                    s = q[:, 0] * a + q[:, 1] * b + q[:, 2] * e; paint += paint_at[np.minimum(w - 1, (s[:, 1] * w).astype(int)), np.minimum(w - 1, (s[:, 0] * w).astype(int))]
                turned = calm(me, paint, 0.014 if name[:4] != "car_" else 0.05); q[turned] = 3 / SIZE  # (a turned face leaves the picture for its white corner)
                metal = np.zeros(T, bool)
                if name[:4] != "car_":  # (engine, exhaust and swing arm: low down and behind; in the picture as pale as the paint)
                    co = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co); vi = np.zeros(L, np.int32); me.loops.foreach_get("vertex_index", vi); m3 = co.reshape(-1, 3)[vi].reshape(-1, 3, 3).mean(1)
                    metal = (m3[:, 2] < 0.45) & (m3[:, 1] * ahead < 0.1)
                col[:, :3] = np.repeat(np.where((metal & (paint >= 1)) | (turned & (paint == 0)), 0.06, 1), 3)[:, None]; col[:, 3] = np.repeat(np.where((paint >= 1) & ~metal, 1, 0 if name[:4] == "car_" else np.where(metal | (turned & (paint == 0)), 0, 0.75)), 3)  # (0.75, a triangle across the paint's edge: the paint goes over it too, what is dark in the picture stays dark)
                uv = q.reshape(-1)
            else:
                uv = np.tile([3 / SIZE, 3 / SIZE], L).astype(np.float32); col[:, 3] = 0
                if name[:4] != "car_" and "wheel" not in o.name: own = (np.abs(col[:, :3] - bg).max(1) < 0.14) | ((np.ptp(col[:, :3], axis=1) > 0.25) & (o.dimensions.length > 0.3)); col[:, :3] **= 2.2; col[own] = 1  # (its colours are sRGB-coded; the paint's own gives way to any)
                if "glass" in o.name: col[:, :3] = np.where(col[:, :3].max(1, keepdims=True) > 0.25, col[:, :3], [0.012, 0.014, 0.016])
            lay.data.foreach_set("uv", uv.astype(np.float32))
            for a in list(me.color_attributes): me.color_attributes.remove(a)
            for a in [a.name for a in me.attributes if a.name.startswith("_")]: me.attributes.remove(me.attributes[a])
            na = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER"); na.data.foreach_set("color", col.reshape(-1)); me.materials.clear(); lay.name = "UVMap"; parts.append(c)
        bpy.ops.object.select_all(action="DESELECT")
        for c in parts: c.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); j = bpy.context.object
        j.parent = None; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); j.name = j.data.name = f"{name}-{lv}"; j.data.use_fake_user = True; out.append(j.data); near = j if lv == 0 else near; print(j.name, len(j.data.polygons), [round(v, 2) for v in j.dimensions])
    for me in out:
        t = torn(full, rays([(me, Matrix())])); print(me.name, "torn open %.2f %%" % t); assert t < 4, f"{me.name}: {t:.1f} % of what one sees is torn open"
    im = bpy.data.images.new("parked", SIZE, SIZE, alpha=False); im.pixels.foreach_set(atlas.reshape(-1))
    for end, meshes in (("", out[:2]), ("-close", out[2:])):
        if not meshes: continue
        buf, j = bytearray(), {"asset": {"version": "2.0"}, "scene": 0, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"], "bufferViews": [], "accessors": [], "meshes": [], "nodes": [],
                              "materials": [{}], **({} if end else {"materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}], "textures": [{"source": 0}], "images": [{"mimeType": "image/webp", "bufferView": 0}]})}
        def view(b, **k):
            buf.extend(b" " * (-len(buf) % 4)); j["bufferViews"].append({"buffer": 0, "byteOffset": len(buf), "byteLength": len(b), **k}); buf.extend(b); return len(j["bufferViews"]) - 1
        def acc(a, t, typ, **k): j["accessors"].append({"bufferView": view(a.tobytes(), **({"byteStride": a.shape[1] * a.itemsize} if a.ndim > 1 else {})), "componentType": t, "count": len(a), "type": typ, **k}); return len(j["accessors"]) - 1
        if not end:
          with tempfile.TemporaryDirectory() as d:
            sc = bpy.context.scene.render.image_settings; sc.file_format = "WEBP"; sc.quality = 58; sc.color_mode = "RGB"; bpy.context.scene.view_settings.view_transform = "Standard"
            im.save_render(str(Path(d) / "o.webp")); pic = (Path(d) / "o.webp").read_bytes(); view(pic)
        for me in meshes:
            assert all(len(f.vertices) == 3 for f in me.polygons), me.name
            L = len(me.loops); vi, co, no, uv, col = np.zeros(L, np.int32), np.zeros(len(me.vertices) * 3, np.float32), np.zeros(L * 3, np.float32), np.zeros(L * 2, np.float32), np.zeros(L * 4, np.float32)
            me.loops.foreach_get("vertex_index", vi); me.vertices.foreach_get("co", co); me.corner_normals.foreach_get("vector", no); me.uv_layers.active.data.foreach_get("uv", uv); me.color_attributes[0].data.foreach_get("color", col)
            co, no, uv, col = co.reshape(-1, 3)[vi][:, [0, 2, 1]] * [1, 1, -1], no.reshape(-1, 3)[:, [0, 2, 1]] * [1, 1, -1], uv.reshape(-1, 2) * [1, -1] + [0, 1], col.reshape(-1, 4)  # (z up to y up)
            k = float(np.abs(co).max()); row = np.concatenate([np.round(co / k * 32767), np.round(no * (127 if end else 31)) * (1 if end else 4), np.round(np.clip(uv, 0, 1) * 65535), np.round(np.clip(col, 0, 1) ** [1 / 2.2, 1 / 2.2, 1 / 2.2, 1] * 63) * 4], 1)
            u, ix = np.unique(row, axis=0, return_inverse=True); first = {}; ix = np.array([first.setdefault(int(a), len(first)) for a in ix.reshape(-1)], np.uint16); u = u[list(first)]  # (in the order they are used: packs better)
            P = np.pad(u[:, :3], ((0, 0), (0, 1))).astype(np.int16); lo, hi = u[:, :3].min(0) / 32767, u[:, :3].max(0) / 32767
            a = {"POSITION": acc(P, 5122, "VEC3", normalized=True, min=lo.tolist(), max=hi.tolist()), "NORMAL": acc(np.pad(np.clip(u[:, 3:6], -127, 127), ((0, 0), (0, 1))).astype(np.int8), 5120, "VEC3", normalized=True), "TEXCOORD_0": acc(u[:, 6:8].astype(np.uint16), 5123, "VEC2", normalized=True), "COLOR_0": acc(np.clip(u[:, 8:], 0, 255).astype(np.uint8), 5121, "VEC4", normalized=True)}
            j["meshes"].append({"name": me.name, "primitives": [{"attributes": a, "indices": acc(ix, 5123, "SCALAR"), "material": 0}]}); j["nodes"].append({"name": me.name, "mesh": len(j["meshes"]) - 1, "scale": [k] * 3}); print(me.name, len(ix) // 3, "triangles", len(u), "vertices")
        j["scenes"] = [{"nodes": list(range(len(j["nodes"])))}]; buf.extend(b" " * (-len(buf) % 4)); j["buffers"] = [{"byteLength": len(buf)}]
        t = json.dumps(j).encode(); t += b" " * (-len(t) % 4)
        b = b"glTF" + struct.pack("<II", 2, 28 + len(t) + len(buf)) + struct.pack("<I", len(t)) + b"JSON" + t + struct.pack("<I", len(buf)) + b"BIN\0" + bytes(buf)
        OUT = Path(os.environ.get("OUT", ROOT / "web/assets/game/parked")) / f"{name}{end}.glb.gz"; OUT.write_bytes(gzip.compress(b, 9, mtime=0)); print("wrote", OUT.name, "picture", len(pic), "raw", len(b), "gzip", OUT.stat().st_size)
