"""Modelling helpers for the role-play asset kit (tools/blender/vnkit.py). Pure Python geometry in three.js space
(x right, y up, z forward = the model's front), so numbers port 1:1 from web/js/ext/game/world.js. Blender is used
for bevels, normals (sharp by angle), the icosphere and to keep a .blend copy of every model.

A part = (verts, faces); an Asset collects parts with a colour, a tint code (0 keep, 1 instance paint A, 2 paint B,
as merge()/tinted() in world.js) and a flat flag, then bakes ambient occlusion into the vertex colours (BVH rays,
optional ground plane) and writes everything for the GLB writer (glb.py)."""
import math
from math import sin, cos, pi

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

# three space -> Blender space (x, y, z) -> (x, -z, y), and back
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
CI = C.inverted()


def hexc(h):
    return tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))


def M(x=0, y=0, z=0, rx=0, ry=0, rz=0, sx=1, sy=None, sz=None):
    """Like world.js M(): translate @ (Rx @ Ry @ Rz, three's Euler XYZ) @ scale."""
    sy = sx if sy is None else sy
    sz = sx if sz is None else sz
    R = Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rz, 4, 'Z')
    S = Matrix.Diagonal((sx, sy, sz, 1))
    return Matrix.Translation((x, y, z)) @ R @ S


# --- primitives (closed meshes; orientation is fixed afterwards by signed volume) ---------------------------------
def lathe(prof, seg=12, phase=0.0):
    """Revolve [(r, y), …] (bottom to top) around y. r = 0 makes a pole; open ends get a cap."""
    V, F, rings = [], [], []
    for r, y in prof:
        if r <= 1e-6:
            rings.append([len(V)]); V.append((0.0, y, 0.0))
        else:
            ring = []
            for i in range(seg):
                a = phase + 2 * pi * i / seg
                ring.append(len(V)); V.append((r * sin(a), y, r * cos(a)))
            rings.append(ring)
    for A, B in zip(rings, rings[1:]):
        if len(A) == 1 and len(B) == 1:
            continue
        for i in range(seg):
            j = (i + 1) % seg
            if len(A) == 1:
                F.append((A[0], B[j], B[i]))
            elif len(B) == 1:
                F.append((A[i], A[j], B[0]))
            else:
                F.append((A[i], A[j], B[j], B[i]))
    if len(rings[0]) > 1:
        F.append(tuple(reversed(rings[0])))
    if len(rings[-1]) > 1:
        F.append(tuple(rings[-1]))
    return V, F


def cyl(rt, rb, h, seg=10, phase=0.0):
    """A cylinder/frustum along y, centred (three's CylinderGeometry argument order)."""
    return lathe([(rb, -h / 2), (rt, h / 2)], seg, phase)


def cone(r, h, seg=10, phase=0.0):
    return lathe([(r, -h / 2), (0, h / 2)], seg, phase)


def sphere(r, seg=12, rings=8, y0=-1.0, y1=1.0):
    """A uv sphere; y0/y1 in -1..1 clip it (a dome is y0=0)."""
    prof = []
    for k in range(rings + 1):
        t = -pi / 2 + pi * k / rings
        y = sin(t)
        if y < y0 - 1e-6 or y > y1 + 1e-6:
            continue
        prof.append((r * cos(t), r * y))
    if prof[0][1] > -r + 1e-6 and y0 > -1:
        prof[0] = (prof[0][0], r * y0)
    return lathe(prof, seg)


def capsule(r, L, seg=10, rings=6):
    """A capsule along y: length L between the two hemisphere centres."""
    h = max(1, rings // 2)
    prof = [(r * cos(t), r * sin(t) - L / 2) for t in (-pi / 2 + pi / 2 * k / h for k in range(h + 1))]
    prof += [(r * cos(t), r * sin(t) + L / 2) for t in (pi / 2 * k / h for k in range(h + 1))]
    return lathe(prof, seg)


def box(w, h, l):
    x, y, z = w / 2, h / 2, l / 2
    V = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)]
    return V, F


def loft(sections, caps=True):
    """Join closed sections (lists of 3D points, same count) with quads; cap both ends."""
    V, F, n = [], [], len(sections[0])
    for s in sections:
        V.extend(tuple(p) for p in s)
    for k in range(len(sections) - 1):
        a, b = k * n, (k + 1) * n
        for i in range(n):
            j = (i + 1) % n
            F.append((a + i, a + j, b + j, b + i))
    if caps:
        F.append(tuple(range(n - 1, -1, -1)))
        F.append(tuple(range((len(sections) - 1) * n, len(sections) * n)))
    return V, F


def sweep(pts, radius, seg=8, scale_y=1.0):
    """A tube along pts [(x, y, z)…]; radius = number or list per point (parallel-transport frames)."""
    pts = [Vector(p) for p in pts]
    rad = radius if isinstance(radius, (list, tuple)) else [radius] * len(pts)
    secs, prev_n = [], None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if prev_n is None:
            up = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
            nrm = t.cross(up).normalized()
        else:
            nrm = (prev_n - t * prev_n.dot(t)).normalized()
        prev_n = nrm
        bi = t.cross(nrm).normalized()
        secs.append([p + (nrm * cos(2 * pi * k / seg) + bi * sin(2 * pi * k / seg) * scale_y) * rad[i] for k in range(seg)])
    return loft(secs)


def prism(poly, h, y0=0.0):
    """Extrude a plan polygon [(x, z)…] from y0 up by h."""
    return loft([[(x, y0, z) for x, z in poly], [(x, y0 + h, z) for x, z in poly]])


def gable(w, l, h, eave=0.0, y0=0.0):
    """A gable roof prism: ridge along z, width w (+eaves), height h."""
    x = w / 2 + eave
    tri = lambda z: [(-x, y0, z), (x, y0, z), (0, y0 + h, z)]  # noqa: E731
    return loft([tri(-l / 2), tri(l / 2)])


def hip(w, l, h, y0=0.0):
    """A hip roof: rectangle base w × l, ridge shortened by w."""
    x, z, r = w / 2, l / 2, max(0.0, l / 2 - w / 2)
    V = [(-x, y0, -z), (x, y0, -z), (x, y0, z), (-x, y0, z), (0, y0 + h, -r), (0, y0 + h, r)]
    F = [(0, 1, 2, 3), (0, 4, 1), (2, 5, 3), (1, 4, 5, 2), (3, 5, 4, 0)]
    return V, F


def ico(r, sub=1):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    V = [tuple(CI @ v.co) for v in bm.verts]
    F = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V, F


def bevel(part, off, seg=1):
    """Bevel every edge of a part (soft edges that catch the light)."""
    V, F = part
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in V]
    for f in F:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=off, segments=seg, affect='EDGES', clamp_overlap=True)
    bm.verts.index_update()
    V2 = [tuple(v.co) for v in bm.verts]
    F2 = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V2, F2


def xf(part, m):
    V, F = part
    return [tuple(m @ Vector(v)) for v in V], F


def _signed_volume(V, F):
    s = 0.0
    for f in F:
        a = Vector(V[f[0]])
        for i in range(1, len(f) - 1):
            s += a.dot(Vector(V[f[i]]).cross(Vector(V[f[i + 1]])))
    return s


# --- an asset ------------------------------------------------------------------------------------------------------
class Asset:
    def __init__(self, name, pack, ground=True, ao_r=None, note=""):
        self.name, self.pack, self.ground, self.ao_r, self.note = name, pack, ground, ao_r, note
        self.V, self.F, self.fc, self.ft, self.ff = [], [], [], [], []

    def add(self, part, col, m=None, tint=0, flat=False, bev=0.0):
        if bev:
            part = bevel(part, bev)
        V, F = xf(part, m) if m is not None else part
        if _signed_volume(V, F) < 0:  # inside out (or mirrored by a negative scale): flip
            F = [tuple(reversed(f)) for f in F]
        o = len(self.V)
        self.V.extend(V)
        c = hexc(col)
        for f in F:
            self.F.append(tuple(i + o for i in f)); self.fc.append(c); self.ft.append(tint); self.ff.append(flat)
        return self

    def build(self, collection):
        """Make the Blender object (normals sharp by angle, AO baked into the 'Col' corner colours); returns the
        export record {name, loops: [(pos, normal, rgba)…], tris: [(i, j, k)…]} in three space."""
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([tuple(C @ Vector(v)) for v in self.V], [], self.F)
        me.validate(clean_customdata=False)
        if len(me.polygons) != len(self.F):
            raise SystemExit(f"{self.name}: degenerate faces ({len(self.F)} → {len(me.polygons)})")
        me.polygons.foreach_set("use_smooth", [not f for f in self.ff])
        me.set_sharp_from_angle(angle=math.radians(46))
        ob = bpy.data.objects.new(self.name, me)
        collection.objects.link(ob)
        # AO: cosine-weighted rays from each corner, against the model (+ the ground plane when it stands on it)
        lo = [min(v[i] for v in self.V) for i in range(3)]
        hi = [max(v[i] for v in self.V) for i in range(3)]
        size = max(hi[i] - lo[i] for i in range(3))
        R = self.ao_r or max(0.25, min(4.0, size * 0.3))
        polys = [list(f) for f in self.F]
        verts = [Vector(v) for v in self.V]
        if self.ground:
            g = size * 2 + 5
            o = len(verts)
            verts += [Vector((-g, 0, -g)), Vector((g, 0, -g)), Vector((g, 0, g)), Vector((-g, 0, g))]
            polys.append([o, o + 3, o + 2, o + 1])
        bvh = BVHTree.FromPolygons(verts, polys, epsilon=0.0)
        dirs = []
        for k in range(20):  # a fixed spiral of cosine-weighted directions around +z
            u, a = (k + 0.5) / 20, k * 2.39996
            r = math.sqrt(u)
            dirs.append(Vector((r * cos(a), r * sin(a), math.sqrt(1 - u))))
        nrm = [CI.to_3x3() @ Vector(n.vector) for n in me.corner_normals]
        cache, loops = {}, []
        col_attr = me.color_attributes.new("Col", 'FLOAT_COLOR', 'CORNER')
        for p in me.polygons:
            base, tint = self.fc[p.index], self.ft[p.index]
            for li in p.loop_indices:
                vi = me.loops[li].vertex_index
                n = nrm[li].normalized()
                key = (vi, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                ao = cache.get(key)
                if ao is None:
                    pos = Vector(self.V[vi])
                    t = n.orthogonal().normalized()
                    b = n.cross(t)
                    occ = 0.0
                    for d in dirs:
                        w = t * d.x + b * d.y + n * d.z
                        hit = bvh.ray_cast(pos + n * 0.004 + w * 0.002, w, R)
                        if hit[0] is not None:
                            occ += 1.0 - (hit[3] / R) * 0.6
                    ao = cache[key] = 1.0 - 0.62 * occ / len(dirs)
                rgba = (base[0] * ao, base[1] * ao, base[2] * ao, tint / 2)
                col_attr.data[li].color = rgba
                loops.append((tuple(self.V[vi]), tuple(n), rgba))
        me.color_attributes.active_color = col_attr
        print(f"  {self.name}: {len(self.V)} verts, AO {min(cache.values()):.2f}..{max(cache.values()):.2f}")
        me.calc_loop_triangles()
        tris = [tuple(t.loops) for t in me.loop_triangles]
        return {"name": self.name, "pack": self.pack, "loops": loops, "tris": tris, "note": self.note,
                "size": [round(hi[i] - lo[i], 2) for i in range(3)], "min": [round(x, 3) for x in lo],
                "tint": sorted({t for t in self.ft if t})}
