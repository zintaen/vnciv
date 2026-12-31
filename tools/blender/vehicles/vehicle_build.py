"""A vehicle by our own recipe, to the model standard (docs/MODEL_STANDARD.md): bodies.py gives each part as a smooth solid; here it becomes
triangles, its materials are cut along the outlines the recipe draws, so that a border is a clean line at every level and the model needs no
picture.

  sh tools/heavy.sh blender -b --factory-startup -P tools/blender/vehicles/vehicle_build.py -- honda_vision

Writes vehicles/veh-<id>.glb.gz, parked/<id>.glb.gz and parked/<id>-close.glb.gz (two far copies and the street's near one)
and pieces/<id>.glb.gz. Then: python tools/blender/vehicles/fit.py --ids <id> (plates, lamps, seats)."""
import gzip, heapq, json, math, struct, sys, tempfile
from pathlib import Path

import bmesh, bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
ROOT = Path(__file__).resolve().parents[3]
GAME = ROOT / "web/assets/game"
from bodies import PUBLISHED, VEHICLES, parts as recipe
from sculpt import MAT, VIEW, ZONES, field, grad, mesh, sdf, zone
A3 = np.array

# --- triangles ------------------------------------------------------------------------------------------------------------
def weld(P):
    """Corners (n, 3, 3) -> vertices, triangles."""
    q, i = np.unique(np.round(P.reshape(-1, 3) * 1e6).astype(np.int64), axis=0, return_inverse=True)
    return q / 1e6, i.reshape(-1, 3)

def pack(v, f):
    """Without the vertices no triangle uses, and without triangles of no size."""
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    u, i = np.unique(f, return_inverse=True)
    return v[u], i.reshape(-1, 3)

def normals(v, f):
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]

def vnormals(v, f):
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]); out = np.zeros_like(v)
    for k in range(3): np.add.at(out, f[:, k], n)
    return out / np.maximum(np.linalg.norm(out, axis=1), 1e-12)[:, None]

def cut(v, f, d, where=None, eps=3e-4):
    """The mesh split along d = 0 (a number per vertex) in the triangles `where`; a neighbour takes the new corner of the edge they share, so nothing opens."""
    d = np.where(np.abs(d) < eps, 0, d); s = np.sign(d)[f]; mix = (s.max(1) > 0) & (s.min(1) < 0)
    if where is not None: mix &= where
    if not mix.any(): return v, f
    e = np.concatenate([f[mix][:, k] for k in ([0, 1], [1, 2], [2, 0])]); e = np.unique(np.sort(e[d[e[:, 0]] * d[e[:, 1]] < 0], 1), axis=0); t = d[e[:, 0]] / (d[e[:, 0]] - d[e[:, 1]]); new = v[e[:, 0]] + (v[e[:, 1]] - v[e[:, 0]]) * t[:, None]
    at = {tuple(k): len(v) + i for i, k in enumerate(e.tolist())}; V = np.concatenate([v, new]); hit = np.zeros(len(v), bool); hit[e] = True; some = hit[f].sum(1) > 1; out = []
    for t in f[some].tolist():
        m = [at.get((min(t[i], t[i - 2]), max(t[i], t[i - 2]))) for i in range(3)]; n = sum(x is not None for x in m)  # (m[i]: on the edge i, i + 1)
        if not n: out.append(t)
        elif n == 1: i = next(i for i in range(3) if m[i] is not None); a, b, c = t[i], t[i - 2], t[i - 1]; out += [(a, m[i], c), (m[i], b, c)]
        elif n == 2:
            i = next(i for i in range(3) if m[i] is None); c, a, b = t[i], t[i - 2], t[i - 1]; p, q = m[i - 2], m[i - 1]; out.append((p, b, q))  # (c-a is whole; p on a-b, q on b-c)
            out += [(c, a, p), (c, p, q)] if np.linalg.norm(V[c] - V[p]) < np.linalg.norm(V[a] - V[q]) else [(a, p, q), (a, q, c)]
        else: out += [(t[0], m[0], m[2]), (m[0], t[1], m[1]), (m[2], m[1], t[2]), (m[0], m[1], m[2])]
    return V, np.concatenate([f[~some], A3(out)])

def even(v, f, m, longest, of=("paint",)):
    """No edge of the outer panels longer than `longest`: a blow can then push corners in where it lands."""
    for _ in range(8):
        on = np.isin(m, of); e = np.unique(np.sort(np.concatenate([f[on][:, k] for k in ([0, 1], [1, 2], [2, 0])]), 1), axis=0) if on.any() else np.zeros((0, 2), int); e = e[np.linalg.norm(v[e[:, 0]] - v[e[:, 1]], axis=1) > longest]
        if not len(e): break
        old = len(v); at = {tuple(k): len(v) + i for i, k in enumerate(e.tolist())}; v = np.concatenate([v, v[e].mean(1)]); out, own = [], []
        for t, q in zip(f.tolist(), m.tolist()):
            r = [x for i in range(3) for x in (t[i], at.get((min(t[i], t[i - 2]), max(t[i], t[i - 2])))) if x is not None]; k = next((i for i, x in enumerate(r) if x >= old), 0)
            r = r[k:] + r[:k]; T = [(r[0], r[i], r[i + 1]) for i in range(1, len(r) - 1)] if len(r) < 6 else [(r[0], r[1], r[2]), (r[2], r[3], r[4]), (r[4], r[5], r[0]), (r[0], r[2], r[4])]; out += T; own += [q] * len(T)
        g = [np.linalg.norm(np.cross(v[t[1]] - v[t[0]], v[t[2]] - v[t[0]])) > 1e-12 for t in out]; f, m = A3(out)[g], A3(own)[g]
    return v, f, m

def grown(poly, g):
    """The outline moved outward by g."""
    p = A3(poly, float); q = np.roll(p, 1, 0); r = np.roll(p, -1, 0); s = np.sign(np.sum(p[:, 0] * r[:, 1] - r[:, 0] * p[:, 1])); u, w = p - q, r - p; u /= np.linalg.norm(u, axis=1)[:, None]; w /= np.linalg.norm(w, axis=1)[:, None]
    n = lambda e: np.stack([e[:, 1], -e[:, 0]], 1) * s; a, b = n(u), n(w); return p + g * (a + b) / np.maximum(1 + (a * b).sum(1), .35)[:, None]

def carve(v, f, r):
    """The mesh cut along everything that bounds region r, its outline's own edges first: sharp at any fineness."""
    if "fn" in r: return cut(v, f, r["fn"](v))
    a, b = VIEW[r["on"]]; P0 = grown(r["poly"], r.get("grow", 0)); L = [P0] + ([P0 * ([-1, 1] if a == 0 else [1, -1])] if r.get("mirror") else []); lim = [(c, x) for k, c in (("x", 0), ("y", 1), ("z", 2)) for x in r.get(k, ())] + [(0, x * g) for x in r.get("ax", ()) for g in (1, -1) if x]
    def within(slack, but=None):
        c = v[f]; ok = np.ones(len(f), bool)
        for k, i in (("x", 0), ("y", 1), ("z", 2)):
            if k in r: ok &= (c[:, :, i].max(1) > r[k][0]) & (c[:, :, i].min(1) < r[k][1])
        if "ax" in r: x = np.abs(c[:, :, 0]); ok &= (x.max(1) > r["ax"][0]) & (x.min(1) < r["ax"][1])
        if "n" in r and but != "n": ok &= vnormals(v, f)[f].mean(1)[:, r["n"][0]] * np.sign(r["n"][1]) > abs(r["n"][1]) - .25
        if slack is not None: q = c.mean(1)[:, [a, b]]; ok &= np.minimum.reduce([sdf(q, p) for p in L]) < slack
        return ok
    for p in L:
        for A, B in zip(p, np.roll(p, -1, 0)):
            e = B - A; n = np.linalg.norm(e); e = e / n; w = v[:, [a, b]] - A; d = w @ A3([-e[1], e[0]]); t = w @ e; F, T = d[f], t[f]; near = (F.max(1) > 0) & (F.min(1) < 0) & (T.max(1) > 0) & (T.min(1) < n)
            near[near] = within(None)[near]
            if not near.any(): continue
            lo, hi = np.full(len(f), 9.), np.full(len(f), -9.)  # (where the line enters and leaves the triangle)
            for i in range(3):
                x, y = F[:, i], F[:, i - 2]; ok = x * y < 0; q = np.where(ok, T[:, i] + (T[:, i - 2] - T[:, i]) * x / np.where(ok, x - y, 1), 0); lo = np.where(ok, np.minimum(lo, q), lo); hi = np.where(ok, np.maximum(hi, q), hi)
            v, f = cut(v, f, d, near & (hi > -1e-3) & (lo < n + 1e-3))
    for c, x in lim: v, f = cut(v, f, v[:, c] - x, within(.004))
    if "n" in r: v, f = cut(v, f, vnormals(v, f)[:, r["n"][0]] * np.sign(r["n"][1]) - abs(r["n"][1]), within(.001, "n"), eps=.01)
    return v, f

def inside(v, f, r):
    n = vnormals(v, f)[f].mean(1); return field(v[f].mean(1), n / np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None], r) < 0

def thin(v, f, want):
    """Decimated to about `want` triangles; open edges stay where they are as far as they can."""
    if len(f) <= want: return v, f
    me = bpy.data.meshes.new("t"); me.from_pydata(v.tolist(), [], f.tolist()); o = bpy.data.objects.new("t", me); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.objects.active = o
    m = o.modifiers.new("d", "DECIMATE"); m.ratio = want / len(f); m.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier="d")
    v = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get("co", v); q = np.zeros(len(me.loops), np.int32); me.loops.foreach_get("vertex_index", q); bpy.data.objects.remove(o)
    return pack(v.reshape(-1, 3), q.reshape(-1, 3))

def spare(v, f, m, deg):
    """Without the slivers the cuts left: flat ground (to `deg`) is merged, borders between materials and open edges stay."""
    names, k = np.unique(m, return_inverse=True); me = bpy.data.meshes.new("s"); me.from_pydata(v.tolist(), [], f.tolist()); [me.materials.append(bpy.data.materials.new(x)) for x in names]; me.polygons.foreach_set("material_index", k.astype(np.int32))
    b = bmesh.new(); b.from_mesh(me); bmesh.ops.dissolve_limit(b, angle_limit=math.radians(deg), use_dissolve_boundaries=False, verts=b.verts, edges=b.edges, delimit={"MATERIAL"}); bmesh.ops.triangulate(b, faces=b.faces, quad_method="SHORT_EDGE", ngon_method="BEAUTY"); b.verts.index_update()
    out = A3([x.co for x in b.verts]), A3([[q.index for q in x.verts] for x in b.faces]), names[[x.material_index for x in b.faces]]; b.free(); bpy.data.meshes.remove(me); return out

def coarse(v, f, m, want):
    """About `want` triangles left, the outline of every material and every open edge kept: edges are drawn together where that moves the
    surface least (Garland's quadrics), and an upright wall along each border makes leaving it dear and sliding along it free."""
    if len(f) <= want: return v, f, m
    v, f, m = v.astype(float).copy(), f.astype(int).copy(), m.copy(); Q = np.zeros((len(v), 4, 4)); g = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]); A = np.linalg.norm(g, axis=1); g = g / np.maximum(A, 1e-12)[:, None]
    def plane(i, n, p, w): q = np.append(n, -n @ p); Q[i] += w * np.outer(q, q)
    side = {}
    for t, (a, b, c) in enumerate(f):
        for i in (a, b, c): plane(i, g[t], v[a], A[t] * (3 if m[t] in ("paint", "seat") else 1))  # (what the light plays on)
        for i, j in ((a, b), (b, c), (c, a)): side.setdefault((min(i, j), max(i, j)), []).append(t)
    for (i, j), T in side.items():
        if len(T) == 2 and m[T[0]] == m[T[1]]: continue
        e = v[j] - v[i]; w = (e @ e) * (4 if len(T) == 2 else .3)
        for t in T: n = np.cross(e, g[t]); n /= max(np.linalg.norm(n), 1e-12); plane(i, n, v[i], w); plane(j, n, v[i], w)
    at = [set() for _ in v]; [at[i].add(t) for t, T in enumerate(f) for i in T]; live, age, left, heap, back = np.ones(len(f), bool), np.zeros(len(v), int), len(f), [], []
    def push(a, b):
        q = Q[a] + Q[b]; best = min(((float(h @ q @ h), k) for k, h in enumerate(np.append(p, 1) for p in (v[a], v[b], (v[a] + v[b]) / 2))))
        heapq.heappush(heap, (best[0] + 1e-9 * float((v[a] - v[b]) @ (v[a] - v[b])), int(a), int(b), best[1], int(age[a]), int(age[b])))
    for a, b in side: push(a, b)
    done, loose = 0, False
    while left > want:
        if not heap:  # (what could not go before may go now that its neighbours have; in the end tunnels may close)
            if not back or not done and loose: break
            loose = loose or not done
            for a, b in {(a, b) for a, b in back if age[a] >= 0 and age[b] >= 0}: push(a, b)
            back, done = [], 0; continue
        _c, a, b, k, x, y = heapq.heappop(heap)
        if x != age[a] or y != age[b]: continue
        p = (v[a], v[b], (v[a] + v[b]) / 2)[k].copy(); both = at[a] & at[b]; near = [{int(i) for t in at[z] for i in f[t]} for z in (a, b)]
        if not loose and len(near[0] & near[1]) > 2 + len(both): back.append((a, b)); continue  # (it would pinch the surface)
        ok = True
        for z in (a, b):
            for t in at[z] - both:
                q = v[f[t]]; o = np.cross(q[1] - q[0], q[2] - q[0]); q = np.where((f[t] == z)[:, None], p, q); n = np.cross(q[1] - q[0], q[2] - q[0])
                if np.linalg.norm(o) > 4e-5 and n @ o <= .25 * np.linalg.norm(n) * np.linalg.norm(o) or np.linalg.norm(n) > 2e-4 and n @ o < 0: ok = False; break  # (a sliver may turn, a face may not)
            if not ok: break
        if not ok: back.append((a, b)); continue
        done += 1
        for t in both: live[t] = False; left -= 1; [at[i].discard(t) for i in f[t]]
        for t in at[b]: f[t][f[t] == b] = a
        at[a] |= at[b]; at[b] = set(); v[a] = p; Q[a] += Q[b]; age[a] += 1; age[b] = -1
        for i in {int(i) for t in at[a] for i in f[t]} - {a}: push(a, i)
    u, i = np.unique(f[live], return_inverse=True); return v[u], i.reshape(-1, 3), m[live]

def outer(parts, least=1, px=.005, views=90):
    """{part: which of its triangles are seen from outside, from any side but underneath, in `least` of the views}: what a shape has inside costs as much as its skin. parts: {name: (v, f)}."""
    P = np.concatenate([v[f] for v, f in parts.values()]); N = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); L = np.linalg.norm(N, axis=1); N = N / np.maximum(L, 1e-12)[:, None]; pts, own = [], []
    for k in range(1, 40):  # (points over each triangle, a pixel apart)
        t = np.flatnonzero(np.ceil(np.sqrt(L) / px).clip(1, 39) == k)
        if not len(t): continue
        a, b = np.meshgrid((np.arange(k) + 1 / 3) / k, (np.arange(k) + 1 / 3) / k); w = np.stack([a.ravel(), b.ravel()], 1); w = w[w.sum(1) < 1]; w = np.concatenate([w, [[1 / 3, 1 / 3]]]); w = np.concatenate([1 - w.sum(1, keepdims=True), w], 1); pts.append(np.einsum("wi,tij->twj", w, P[t]).reshape(-1, 3)); own.append(np.repeat(t, len(w)))
    pts, own = np.concatenate(pts), np.concatenate(own); seen = np.zeros(len(P), int)
    for i in range(views):
        y = 1 - 1.3 * (i + .5) / views; q = math.sqrt(1 - y * y); d = A3([q * math.cos(i * 2.39996), y, q * math.sin(i * 2.39996)]); a = np.cross(d, [0, 1, 0]); a /= np.linalg.norm(a); b = np.cross(a, d); c = np.round(np.stack([pts @ a, pts @ b], 1) / px).astype(int) + 600; z = pts @ d
        far = np.full((1200, 1200), -9.); np.maximum.at(far, (c[:, 0], c[:, 1]), z); seen[np.unique(own[(z > far[c[:, 0], c[:, 1]] - .006) & (N[own] @ d > .02)])] += 1
    out, at = {}, 0
    for k, (v, f) in parts.items(): out[k] = seen[at:at + len(f)] >= least; at += len(f)
    return out

def shells(f, n):
    """Which connected piece each triangle belongs to."""
    up = np.arange(n)
    while True:
        lo = up[f].min(1); new = up.copy()
        for k in range(3): np.minimum.at(new, f[:, k], lo)
        new = new[new]
        if (new == up).all(): return up[f[:, 0]]
        up = new

def tidy(v, f, least):
    """Without the loose crumbs smaller than `least` m2."""
    k = shells(f, len(v)); a = np.linalg.norm(np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]), axis=1) / 2; area = np.bincount(k, a, len(v)); return pack(v, f[area[k] > least])

# --- made parts: soups of (corners, normals, material) ------------------------------------------------------------------------
class Soup:
    def __init__(self): self.p, self.n, self.m = [], [], []
    def tri(self, p, n, m): self.p.append(p); self.n.append(n); self.m.append(m)
    def quad(self, a, b, c, d, na, nb, nc, nd, m): self.tri((a, b, c), (na, nb, nc), m); self.tri((a, c, d), (na, nc, nd), m)
    def get(self): return A3(self.p, float).reshape(-1, 3, 3), A3(self.n, float).reshape(-1, 3, 3), A3(self.m)

def turn(s, prof, m, seg, flat=False):
    """A profile [(x, r)] turned round the x axis; its outside is to the right of the way the profile runs with x."""
    prof = A3(prof, float); d = np.diff(prof, axis=0); fn = np.stack([-d[:, 1], d[:, 0]], 1); fn /= np.maximum(np.linalg.norm(fn, axis=1), 1e-9)[:, None]
    vn = np.concatenate([fn[:1], fn[:-1] + fn[1:], fn[-1:]]); vn /= np.maximum(np.linalg.norm(vn, axis=1), 1e-9)[:, None]
    at = lambda q, t: (q[0], q[1] * math.cos(t), q[1] * math.sin(t))
    for i in range(seg):
        t, u = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
        for k in range(len(prof) - 1):
            a, b = (fn[k], fn[k]) if flat else (vn[k], vn[k + 1]); s.quad(at(prof[k], t), at(prof[k + 1], t), at(prof[k + 1], u), at(prof[k], u), at(a, t), at(b, t), at(b, u), at(a, u), m)

def sweep(s, path, size, m, sides=8, up=(1, 0, 0), square=False):
    """A tube (or a flat bar) along points; size: (across, thick) at each."""
    path = [Vector(p) for p in path]; R = []
    for i, p in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized(); x = Vector(up); x = (x - d * x.dot(d)).normalized(); y = d.cross(x); w, h = size[i] if isinstance(size, list) else size; r = []
        for k in range(sides):
            t = 2 * math.pi * (k + 0.5) / sides; c, q = math.cos(t), math.sin(t)
            if square: g = max(abs(c), abs(q)); c, q = c / g, q / g
            r.append((p + x * c * h + y * q * w, (x * c / max(h, 1e-5) + y * q / max(w, 1e-5)).normalized()))
        R.append(r)
    for a, b in zip(R, R[1:]):
        for k in range(sides): j = (k + 1) % sides; s.quad(a[k][0], a[j][0], b[j][0], b[k][0], a[k][1], a[j][1], b[j][1], b[k][1], m)
    for r, w in ((R[0], -1), (R[-1], 1)):
        c = sum((q[0] for q in r), Vector()) / sides; n = tuple((R[1][0][0] - R[0][0][0] if w < 0 else R[-1][0][0] - R[-2][0][0]).normalized() * w)
        for k in range(sides): a, b = r[k][0], r[(k + 1) % sides][0]; s.tri((c, b, a) if w < 0 else (c, a, b), (n, n, n), m)

def fix(P, N):
    """Triangles wound the way their normals point."""
    g = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); bad = (g * N.mean(1)).sum(1) < 0; P[bad] = P[bad][:, ::-1]; N[bad] = N[bad][:, ::-1]; return P, N

def wheel(R, w, rim, spokes, fine, disc=0):
    """A scooter's cast wheel round x: tyre, rim, bent spokes, hub; disc: on which side the brake disc sits."""
    s, seg = Soup(), (44, 30, 16, 12)[fine]; T = lambda q: (w * q[0], rim + (R - rim) * q[1])
    turn(s, [T(q) for q in ([(-.55, 0), (-.9, .16), (-1, .42), (-.9, .72), (-.55, .94), (0, 1), (.55, .94), (.9, .72), (1, .42), (.9, .16), (.55, 0)] if fine < 2 else [(-.6, 0), (-1, .4), (-.6, .93), (0, 1), (.6, .93), (1, .4), (.6, 0)] if fine < 3 else [(-.85, 0), (-.8, .9), (.8, .9), (.85, 0)])], "tyre", (seg, seg, 24, seg)[fine])  # (24: the street's physics takes a tyre's hull from the near copy's points)
    turn(s, [(-.55 * w, rim), (-.6 * w, rim - .008), (-.3 * w, rim - .02), (.3 * w, rim - .02), (.6 * w, rim - .008), (.55 * w, rim)][::-1] if fine < 2 else [(-.6 * w, rim), (0, rim - .02), (.6 * w, rim)][::-1], "rim", seg); turn(s, [(-.55 * w, rim), (.55 * w, rim)], "rim", seg) if fine < 1 else None
    r0, r1 = 0.026, rim - .012
    for i in range(spokes):
        t = 2 * math.pi * i / spokes; n = (6, 3, 1, 1)[fine]
        if fine > 2:  # (a spoke seen from both sides)
            q = lambda r, a: (0, r * math.cos(t + a), r * math.sin(t + a)); c = (q(r0, -.25), q(r1, .33), q(r1, .51), q(r0, .25)); s.quad(*c, *[(1, 0, 0)] * 4, "rim"); s.quad(*c[::-1], *[(-1, 0, 0)] * 4, "rim"); continue
        sweep(s, [(0, (r0 + (r1 - r0) * k / n) * math.cos(t + .42 * (k / n) ** 1.6), (r0 + (r1 - r0) * k / n) * math.sin(t + .42 * (k / n) ** 1.6)) for k in range(n + 1)], [(.0155 - .0045 * math.sin(math.pi * k / n) + (.006 if k == n else 0), .011) for k in range(n + 1)], "rim", 4 if fine else 6, square=fine > 0)
    turn(s, [(-w * .95, .012), (-w * .95, .03), (-w * .5, .036), (w * .5, .036), (w * .95, .03), (w * .95, .012)][::-1] if fine < 3 else [(-w * .8, 0), (-w * .8, .03), (w * .8, .03), (w * .8, 0)][::-1], "alu_dark", (24, 14, 8, 6)[fine])
    if disc and fine < 3:
        x = disc * (w + .012); turn(s, [(x - .002, .06), (x - .002, .097), (x + .002, .097), (x + .002, .06), (x - .002, .06)][::-1], "steel", (44, 24, 12)[fine], True)
        for i in range(5 if fine < 2 else 0): t = 2 * math.pi * i / 5; sweep(s, [(x * .8, .03 * math.cos(t), .03 * math.sin(t)), (x, .066 * math.cos(t + .3), .066 * math.sin(t + .3))], (.009, .003), "alu_dark", 4)
    return fix(*s.get()[:2]) + (s.get()[2],)

def alloy(R, w, rim, spokes, fine, side):
    """A car's wheel round x, its face to `side`: tyre, rim barrel, pairs of spokes from a dished hub, brake disc behind."""
    s, seg = Soup(), (48, 24, 18, 12)[fine]; T = lambda q: (w * q[0], rim + (R - rim) * q[1])
    turn(s, [T(q) for q in ([(-.80, 0), (-.95, .12), (-1, .45), (-.95, .80), (-.80, .97), (-.4, 1), (.4, 1), (.80, .97), (.95, .80), (1, .45), (.95, .12), (.80, 0)] if fine < 2 else [(-.85, 0), (-1, .45), (-.8, .97), (.8, .97), (1, .45), (.85, 0)] if fine < 3 else [(-.9, 0), (-.85, .97), (.85, .97), (.9, 0)])], "tyre", seg)
    turn(s, [(-.80 * w, rim), (-.84 * w, rim - .010), (-.60 * w, rim - .022), (.60 * w, rim - .022), (.84 * w, rim - .010), (.80 * w, rim)][::-1] if fine < 2 else [(-.84 * w, rim), (0, rim - .022), (.84 * w, rim)][::-1], "rim_silver", seg)
    f = side * w * .74; hub = side * w * .52
    if fine < 3:
        for i in range(spokes):
            for o in (-1, 1) if fine < 2 else (0,):
                t = 2 * math.pi * i / spokes; r0, r1, n = .045, rim - .010, (4, 2, 1)[fine]; p = [(hub + (f - hub) * math.sin(math.pi / 2 * k / n), (r0 + (r1 - r0) * k / n) * math.cos(t + o * (.10 + .16 * k / n)), (r0 + (r1 - r0) * k / n) * math.sin(t + o * (.10 + .16 * k / n))) for k in range(n + 1)]
                sweep(s, p, [((.014 if o else .034) + .004 * k / n, .010) for k in range(n + 1)], "rim_silver", 4, square=True)
        turn(s, [(hub - side * .02, .058), (hub + side * .012, .052), (hub + side * .016, .030), (hub + side * .016, 0)][::-side], "rim_silver", (24, 14, 8)[fine])
        turn(s, [(-side * .02, .135), (-side * .004, .135), (-side * .004, .0)][::-side], "steel", (32, 18, 10)[fine], True)
    else: turn(s, [(f * .8, rim - .01), (hub, .05), (hub, 0)][::-side], "rim_silver", seg)
    if fine < 2: turn(s, [(-side * w * .6, rim - .03), (-side * w * .6, 0)][::side], "plastic", 24, True)  # (seen through from behind it is dark)
    return fix(*s.get()[:2]) + (s.get()[2],)

# --- the work --------------------------------------------------------------------------------------------------------------------
FINE = {"gloss", "steel", "dash", "satin", "mirror", "gap", "rubber"}
def taken(v, f, r):
    """Cuts the mesh along region r -> v, f, which triangles lie in it."""
    v, f = carve(v, f, r); return v, f, inside(v, f, r)

def dress(v, f, R, base, crisp=True, far=False):
    """Materials by the drawn regions, later ones over earlier -> v, f, material of each triangle. far: without the trims nobody sees at 16 m."""
    R = [r for r in R if not (far and r[0] in FINE)]
    if crisp:
        for r in R: v, f = carve(v, f, r[1])
        v, f = pack(v, f)
    m = np.full(len(f), base, dtype="U10")
    for r in R: m[inside(v, f, r[1])] = r[0]
    return v, f, m

def light(P, F, d, round_=.45):
    """Corner normals from the solid itself (so a thin mesh takes the light as the fine one does); where that is of another face, the triangle's own."""
    q = (P * .85 + P.mean(1, keepdims=True) * .15).reshape(-1, 3); g = grad(d, q)
    for _ in range(2): q = q - np.clip(d(q), -.02, .02)[:, None] * g / np.maximum((g * g).sum(1), .3)[:, None]; g = grad(d, q)
    g = (g / np.maximum(np.linalg.norm(g, axis=1), 1e-9)[:, None]).reshape(P.shape); N = np.repeat(F[:, None], 3, 1); return shared(P, np.where(((g * N).sum(2) > round_)[..., None], g, N), .72 if round_ > .3 else .35)

def shared(P, N, least=.72):
    """Corners at one place that take nearly the same light take exactly the same, so they are one vertex."""
    _, at = np.unique(np.round(P.reshape(-1, 3) * 1e5).astype(np.int64), axis=0, return_inverse=True); at = at.reshape(-1); n = N.reshape(-1, 3).copy(); o = np.argsort(at, kind="stable"); ends = np.flatnonzero(np.diff(at[o])) + 1
    for g in np.split(o, ends):
        left = list(g)
        while left:
            a = n[left[0]].copy(); own = [left[0]] + [i for i in left[1:] if n[i] @ a > least]; m = n[own].sum(0); n[own] = m / max(np.linalg.norm(m), 1e-9); left = [i for i in left if i not in own]
    return n.reshape(N.shape)

def shade(parts):
    """How much of the sky each corner sees, 0.35-1: {part: (n, 3)}."""
    P = np.concatenate([q[0] for q in parts.values()]); g = 1.2; P = np.concatenate([P, A3([[[-g, 0, -g], [-g, 0, g], [g, 0, g]], [[-g, 0, -g], [g, 0, g], [g, 0, -g]]])]); v, f = weld(P); tree = BVHTree.FromPolygons(v.tolist(), f.tolist()); K = 40
    D = [Vector((math.cos(i * 2.39996) * math.sqrt(1 - z * z), math.sin(i * 2.39996) * math.sqrt(1 - z * z), z)) for i in range(K) for z in [1 - 2 * (i + .5) / K]]; out = {}
    for name, (p, n, _m) in parts.items():
        u, ix = np.unique(np.round(np.concatenate([p.reshape(-1, 3), n.reshape(-1, 3)], 1), 3), axis=0, return_inverse=True); a = np.zeros(len(u))
        for i, r in enumerate(u):
            q, nn = Vector(r[:3]), Vector(r[3:]); hit = w = 0
            for d in D:
                c = d.dot(nn)
                if c < .1: continue
                w += c; h = tree.ray_cast(q + nn * .008 + d * .002, d, .45)[3]
                if h is not None: hit += c * (1 - h / .45)
            a[i] = 1 - .72 * hit / max(w, 1e-6)
        vv, ff = weld(p); b = np.zeros(len(vv)); c = np.zeros(len(vv)); np.add.at(b, ff.reshape(-1), a[ix.reshape(-1)]); np.add.at(c, ff.reshape(-1), 1); b /= c
        for _ in range(3): t = np.zeros(len(vv)); np.add.at(t, ff.reshape(-1), np.repeat(b[ff].mean(1), 3)); b = np.minimum(t / c, 1)  # (one buried corner is no smudge)
        a = np.minimum(a[ix.reshape(-1)] * .5 + b[ff].reshape(-1) * .5, b[ff].reshape(-1) + .12); ix = np.arange(len(a))
        out[name] = np.clip(a[ix.reshape(-1)], .3, 1).reshape(-1, 3)
    return out

def rows(P, N, M, ao):
    """Vertices as they are stored: place, normal, colour + tint, roughness + metal, lamp."""
    L = len(P) * 3; col = A3([MAT[m][0] for m in M], float) / 255; lin = (col ** 2.2)[:, None] * ao[..., None]; c = np.repeat(A3([[MAT[m][1], MAT[m][2], MAT[m][3] / 2, MAT[m][4] / 4] for m in M]), 3, 0)
    return P.reshape(L, 3), N.reshape(L, 3), np.concatenate([lin.reshape(L, 3) ** (1 / 2.2), c[:, 2:3]], 1), np.concatenate([c[:, :2], np.repeat([[zone(x) / 255] for x in M], 3, 0)], 1), c[:, 3:4]

class File:
    def __init__(self): self.b = bytearray(); self.j = {"asset": {"version": "2.0", "generator": "vnciv vehicle_build"}, "scene": 0, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"], "bufferViews": [], "accessors": [], "meshes": [], "nodes": [], "scenes": [{"nodes": [0]}]}
    def view(self, b, **k): self.b.extend(b"\0" * (-len(self.b) % 4)); self.j["bufferViews"].append({"buffer": 0, "byteOffset": len(self.b), "byteLength": len(b), **k}); self.b.extend(b); return len(self.j["bufferViews"]) - 1
    def acc(self, a, t, typ, **k): self.j["accessors"].append({"bufferView": self.view(a.tobytes(), **({"byteStride": a.shape[1] * a.itemsize} if a.ndim > 1 else {})), "componentType": t, "count": len(a), "type": typ, **k}); return len(self.j["accessors"]) - 1
    def node(self, name, up=None, **k):
        self.j["nodes"].append({"name": name, **k}); i = len(self.j["nodes"]) - 1
        if up is not None: self.j["nodes"][up].setdefault("children", []).append(i)
        return i
    def mesh(self, name, up, R, extras=None, ply=None):
        """One mesh node: R of rows(), its places already in the parent's frame."""
        p, n, c, rm, lamp = R; lo, hi = p.min(0), p.max(0); mid, k = (lo + hi) / 2, float((hi - lo).max() / 2)
        q = np.concatenate([np.round((p - mid) / k * 32767), np.round(n * 127), np.round(np.clip(c, 0, 1) * 255), np.round(rm * 255), np.round(lamp * 255)], 1)
        u, ix = np.unique(q, axis=0, return_inverse=True); first = {}; ix = A3([first.setdefault(int(a), len(first)) for a in ix.reshape(-1)]); u = u[list(first)]; T = ix.reshape(-1, 3); T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
        four = lambda a, d: np.concatenate([a, np.zeros((len(a), -a.shape[1] % 4))], 1).astype(d)
        at = {"POSITION": self.acc(four(u[:, :3], np.int16), 5122, "VEC3", normalized=True, min=u[:, :3].min(0).astype(int).tolist(), max=u[:, :3].max(0).astype(int).tolist()), "NORMAL": self.acc(four(u[:, 3:6], np.int8), 5120, "VEC3", normalized=True), "COLOR_0": self.acc(u[:, 6:10].astype(np.uint8), 5121, "VEC4", normalized=True), "_RM": self.acc(four(u[:, 10:13], np.uint8), 5121, "VEC3", normalized=True)}
        if lamp.any(): at["_LAMP"] = self.acc(four(u[:, 13:14], np.uint8), 5121, "SCALAR", normalized=True)
        self.j["meshes"].append({"name": f"geo_{name}", "primitives": [{"attributes": at, "indices": self.acc(T.reshape(-1).astype(np.uint16 if len(u) < 65536 else np.uint32), 5123 if len(u) < 65536 else 5125, "SCALAR")}]})
        i = self.node(name, up, mesh=len(self.j["meshes"]) - 1, translation=mid.tolist(), scale=[k] * 3, **({"extras": extras} if extras else {})); return i, len(T), len(u)
    def save(self, path):
        self.b.extend(b"\0" * (-len(self.b) % 4)); self.j["buffers"] = [{"byteLength": len(self.b)}]; t = json.dumps(self.j, separators=(",", ":")).encode(); t += b" " * (-len(t) % 4)
        raw = b"glTF" + struct.pack("<II", 2, 28 + len(t) + len(self.b)) + struct.pack("<I", len(t)) + b"JSON" + t + struct.pack("<I", len(self.b)) + b"BIN\0" + bytes(self.b)
        path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(gzip.compress(raw, 9, mtime=0)); print("wrote", path.relative_to(ROOT), "raw", len(raw), "gzip", path.stat().st_size); return len(raw), path.stat().st_size

def kick(vid, S):
    """The side stand, folded back along the floor: leg, foot; in the pivot's frame, the numbers the game already has."""
    M = json.loads((GAME / "vehicles/manifest.json").read_text())["vehicles"][vid]["kickstand"]; f = M["foot_local"]; s = Soup()
    sweep(s, [(0, 0, 0), (.012, .003, -.09), (.012, .004, -.2), (f[0], f[1], f[2])], [(.0085, .0085)] * 4, "alu_dark", 8); sweep(s, [(f[0] - .012, f[1], f[2] + .012), (f[0] + .03, f[1], f[2] - .006)], (.016, .0035), "alu_dark", 6); turn(s, [(-.016, 0), (-.016, .014), (.016, .014), (.016, 0)][::-1], "alu_dark", 10)
    P, N, m = s.get(); P, N = fix(P, N); return (P, N, m), M

def join(L): return tuple(np.concatenate(x) for x in zip(*L))
def main(vid):
    """The recipe's solids -> the model, the street's copies, the pieces. What goes together into one drawn part stands in the vehicle's `draw`: {name: {of: solids, at: pivot (the body has none), up: the part it hangs on, rake, extras,
    levels: triangles of the model, the street's close copy, near, far}}."""
    bpy.ops.wm.read_factory_settings(use_empty=True); S = VEHICLES[vid][1]["build"]; solid = recipe(vid); S["cuts"] = VEHICLES[vid][1].get("cuts"); draw = S["draw"]; back = A3([0, 0, S["back"]]); lo, hi = A3(S["box"]); wheels = {n: (A3([x, R, z]), *q) for n, x, z, R, *q in S["wheels"]}; rim_ = alloy if S["category"] == "car" else wheel; K, KM = kick(vid, S) if S.get("stand") else (None, None)
    once = {k: tidy(*mesh(solid[k][0], lo, hi, S["grid"]), 2e-4) for k in {k: 1 for d in draw.values() for k in d["of"]}}; made, cutup, full = [], {}, {}
    for n, d in draw.items():
        for k in d["of"]: v, f = once[k]; full[n, k] = pack(v, f[v[f].mean(1)[:, 0] * d["half"] > 0]) if d.get("half") else (v, f)
    for (n, k), (v, f) in full.items():
        if len(solid[k]) > 3: full[n, k] = pack(v, f[np.abs(solid[k][3](v[f].mean(1))) < .003])
        o = draw[n].get("cut"); own = lambda q, v, f: q(v[f].mean(1)) < 0
        if o: full[n, k] = pack(full[n, k][0], full[n, k][1][own(S["cuts"][o], *full[n, k])])  # (a door's window goes with the door)
        elif S.get("cuts") and n == "glass": full[n, k] = pack(full[n, k][0], full[n, k][1][~np.any([own(q, *full[n, k]) for q in S["cuts"].values()], 0)])
    print({k: len(q[1]) for k, q in once.items()}, flush=True)
    area = lambda q: np.linalg.norm(np.cross(q[0][q[1][:, 1]] - q[0][q[1][:, 0]], q[0][q[1][:, 2]] - q[0][q[1][:, 0]]), axis=1).sum() / 2
    dents = 0
    for lv in range(4):
        skin, whole = {}, {}
        for name, d in draw.items():
            if lv and d.get("clear") == "near": continue
            A = {k: area(full[name, k]) ** .6 * S.get("fine", {}).get(k, 1) for k in d["of"]}
            for k in d["of"]: whole[name, k] = spare(*dress(*thin(*full[name, k], int(d["levels"][min(lv, 1)] * A[k] / sum(A.values()))), *solid[k][1:3], far=lv > 1), (1.2, 3)[min(lv, 1)])
        see = outer({q: x[:2] for q, x in whole.items()}, 1 if lv < 3 else 4, px=S["px"]) if lv or not S.get("inside") else {q: np.ones(len(x[1]), bool) for q, x in whole.items()}  # (what nobody sees goes; the model itself keeps what an opened door or seat shows)
        for name, d in draw.items():
            L = []
            for k in d["of"]:
                if (name, k) not in whole: continue
                a, b, m = whole[name, k]; g = see[name, k] | (lv < 1 and k in d.get("keep", ())); b, m = b[g], m[g]
                if len(b): s = shells(b, len(a)); q = a[b]; big = np.bincount(s, np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) / 2, len(a))[s] > (4e-5, 2e-4, 4e-4, .003)[lv]; b, m = b[big], m[big]
                if len(b): L.append((k, *pack(a, b), m))
            if lv > 1 and L:
                n = sum(len(x[2]) for x in L); L = [(k, *coarse(a, b, m, max(12, int(d["levels"][lv] * len(b) / n)))) for k, a, b, m in L]
            L = [x for x in L if len(x[2]) > 3]
            if lv < 1: n = sum(len(x[2]) for x in L); L = [(x[0], *even(*x[1:], S["dent"])) for x in L]; dents = dents + sum(len(x[2]) for x in L) - n
            if L and d["levels"][lv]: skin[name] = L
        parts = {n: join([(a[b], light(a[b], normals(a, b), solid[k][0], .45 if lv < 2 else .1), m) for k, a, b, m in L]) for n, L in skin.items()}
        if lv < 1: cutup = skin
        for n, (c, w, rim, sp, disc) in wheels.items(): P, N, m = rim_(c[1], w, rim, sp, lv, disc); parts[n] = (P + c, N, m)
        if lv < 2 and K: parts["kickstand"] = (K[0] + A3(KM["pos"]) - back, K[1], K[2])
        ao = shade(parts); made.append({k: rows(*q, ao[k]) for k, q in parts.items()}); print("level", lv, {k: len(q[0]) for k, q in parts.items()}, sum(len(q[0]) for q in parts.values()), flush=True)
        if lv == 0: first = parts
    shift = lambda R, o=0: (R[0] + back - o, *R[1:])
    # the model: a named node a part, each on its pivot
    print("evened for dents: +", dents, "triangles"); top = {**({"crumple": S["crumple"]} if "crumple" in S else {}), "zones": ZONES, "dent": S["dent"], "kind": "vehicle", "id": vid, "category": S["category"], "gen": S["gen"], "made": {"by": "recipe", "licence": "MIT", "link": "LICENSE"}, **({"ref": S["ref"]} if S.get("ref") else {}), "measured": {"size": [PUBLISHED[vid][k] for k in ("width", "height", "length")], "src": S["src"]}, "kg": S["kg"], "pieces": f"pieces/{vid}.glb.gz"}
    F, joints = File(), []; r0 = F.node(vid, extras=top); M = made[0]; tris = verts = 0; at = {"": (r0, A3([0, 0, 0.]), np.eye(3))}
    def put(name, up, R, part):
        nonlocal tris, verts; i, t, u = F.mesh(name, up, R, {"part": part, "tint": [1] if R[2][:, 3].max() > .4 else []}); tris += t; verts += u; return i
    def hang(n, o, up, extras, rake=0):
        """A joint's node in its parent's frame -> what brings a part's vertices into it."""
        i, p, B = at[up]; o = A3(o, float); q = Quaternion((1, 0, 0), rake); j = F.node(f"{vid}_{n}", i, translation=((o - p) @ B).tolist(), **({"rotation": [q.x, q.y, q.z, q.w]} if rake else {}), extras=extras); at[n] = (j, o, B @ A3(q.to_matrix())); joints.append({"name": n, "joint": extras["joint"]}) if extras["joint"] != "wheel" else None
    def into(n, R): _i, o, B = at[n]; return (R[0] - o) @ B, R[1] @ B, *R[2:]
    for n, d in draw.items():
        if "at" in d: hang(n, A3(d["at"]) + back, d.get("up", ""), d["extras"], d.get("rake", 0))
        j = n if "at" in d else d.get("up", ""); put(f"{vid}_{n}" + ("_mesh" if "at" in d else ""), at[j][0], into(j, shift(M[n])), n)
    for i, (n, (c, *_r)) in enumerate(wheels.items()): front = n[6] == "f"; up = "steer" if front and "steer" in at else ""; hang(n, c + back, up, {"joint": "wheel", "r": float(c[1]), "rim": S["wheels"][i][5], "w": S["wheels"][i][4], "steer": front}); put(f"{vid}_{n}_mesh", at[n][0], into(n, shift(M[n])), n)
    if K: hang("kickstand", KM["pos"], "", {"joint": "kickstand", "deployedRot": KM["deployed_rot"], "leanRz": KM["lean_rz"], "footLocal": KM["foot_local"], "pivotPos": KM["pos"], "deployedQuat": [-.3568, -.3009, -.0155, .8843]}); put(f"{vid}_kickstand_mesh", at["kickstand"][0], into("kickstand", shift(M["kickstand"])), "kickstand")
    for k, p in S["anchors"].items(): F.node(f"{vid}_{k}", r0, translation=(A3(p) + back).tolist(), extras={"anchor": k})
    body = np.concatenate([q[0] for n, q in first.items() if n in ("body", "trunk")]); t = BVHTree.FromPolygons(body.reshape(-1, 3).tolist(), np.arange(len(body) * 3).reshape(-1, 3).tolist())
    for k, ((px, py), size, tilt) in S["plates"].items():
        s = 1 if k == "F" else -1; z = s * max(s * h.z - y * math.tan(abs(tilt)) for x in (-.3, 0, .3) for y in (-.35, 0, .35) for h in [t.ray_cast(Vector((px + x * size[0], py + y * size[1], s * 4)), Vector((0, 0, -s)))[0]] if h) + s * .004
        q = (Matrix.Rotation(tilt, 4, "X") @ Matrix.Rotation(0 if s > 0 else math.pi, 4, "Y")).to_quaternion(); F.node(f"{vid}_plate_{k}", r0, translation=[px, py, z + S["back"]], rotation=[q.x, q.y, q.z, q.w], extras={"plate": k, "size": list(size)})
    for i, (kind, how, p) in enumerate(S["collide"]): F.node(f"{vid}_collide{i}", r0, translation=(A3(p) + back).tolist(), extras={"collide": kind, **how})
    # empty points: where an accessory goes (y up, z to the front, its room), where a sticker lies flat (z off the panel; its box is a projector, so no second set of picture places is stored)
    n0 = len(F.j["nodes"]); turn_ = lambda q: [q.x, q.y, q.z, q.w]
    for k, p in S["burn"].items(): F.node(f"{vid}_burn_{k}", r0, translation=(A3(p) + back).tolist(), extras={"burn": k})
    for k, (p, most) in S.get("bend", {}).items(): F.node(f"{vid}_bend_{k}", r0, translation=(A3(p) + back).tolist(), extras={"bend": k, "axis": "x", "most": most})
    for k, (p, size) in S["fit"].items(): F.node(f"{vid}_fit_{k}", r0, translation=(A3(p) + back).tolist(), extras={"fit": k, "size": list(size)})
    skin_ = np.concatenate([q[0] for q in first.values()]); t = BVHTree.FromPolygons(skin_.reshape(-1, 3).tolist(), np.arange(len(skin_) * 3).reshape(-1, 3).tolist())
    for k, (side, (a, b), (w, h)) in S["decals"].items():
        ax, s = "xyz".index(side[-1]), -1 if side[0] == "-" else 1; i, j = ((2, 1), (0, 2), (0, 1))[ax]; D = np.zeros(3); D[ax] = -s; H = []
        for u, x in np.ndindex(9, 9): o = np.zeros(3); o[ax] = 5 * s; o[i] = a + (u / 8 - .5) * w; o[j] = b + (x / 8 - .5) * h; q = t.ray_cast(Vector(o), Vector(D)); H.append((*q[0], *q[1]) if q[0] else [np.nan] * 6)
        H = A3(H, float); H[:, 3:] *= np.sign(H[:, 3 + ax] * s)[:, None]; n = np.nanmean(H[:, 3:], 0); n /= np.linalg.norm(n); bend = float(np.degrees(np.arccos(np.clip(np.nanmin(H[:, 3:] @ n), -1, 1)))); c = np.nanmean(H[:, :3], 0); d = float(np.nanmax(np.abs((H[:, :3] - c) @ n))) + .01; assert not np.isnan(H).any() and bend < 35, f"decal {k}: not flat ({bend:.0f} degrees) or off the body"
        up = A3([0, 1., 0]) if ax != 1 else A3([0, 0, -1. if s > 0 else 1.]); x = np.cross(up, n); x /= np.linalg.norm(x); y = np.cross(n, x); q = Matrix(A3([x, y, n]).T.tolist()).to_quaternion(); F.node(f"{vid}_decal_{k}", r0, translation=(c + back).tolist(), rotation=turn_(q), extras={"decal": k, "size": [w, h, round(2 * d, 3)], "bend": round(bend, 1)})
    pts = F.j["nodes"][n0:]; print("points for damage, fittings and decals:", len(json.dumps(pts, separators=(",", ":"))), "bytes,", len(gzip.compress(json.dumps(pts, separators=(",", ":")).encode(), 9)), "packed")
    raw, gz = F.save(GAME / f"vehicles/veh-{vid}.glb.gz"); P = np.concatenate([shift(q)[0] for q in M.values()]); lo, hi_ = P.min(0), P.max(0)
    # the manifest's own line about it
    path = GAME / "vehicles/manifest.json"; J = json.loads(path.read_text()); L = J["vehicles"][vid]; J["total_bytes"] += gz - L["bytes"]; four = lambda a, n=4: [round(float(x), n) for x in a]
    L.update(made=top["made"], bytes=gz, glb_bytes=raw, tier="recipe", pbr=True, verts=verts, tris=tris, actual_size=four(hi_ - lo, 3), bbox_min=four(lo), bbox_max=four(hi_), anchors={k: four(A3(p) + back, 3) for k, p in S["anchors"].items()}, joints=joints)
    for w in L["wheels"]: c = wheels[w["node"]][0]; w.update(r=float(c[1]), pos=four(c + back, 3))
    path.write_text(json.dumps(J, ensure_ascii=False, indent=1) + "\n")
    # the street's copies: one mesh a level, as measured/parked.js reads them (colour x a white picture; alpha: 1 painted, 0.75 not to be coated, 0 as it is)
    for end, levels in (("", made[2:]), ("-close", made[1:2])):
        F = File(); F.j["scenes"][0]["nodes"] = []
        if not end:
            im = bpy.data.images.new("white", 8, 8, alpha=False); im.pixels.foreach_set(np.ones(256, np.float32)); sc = bpy.context.scene; sc.render.image_settings.file_format = "WEBP"; sc.view_settings.view_transform = "Standard"
            with tempfile.TemporaryDirectory() as d: im.save_render(str(Path(d) / "w.webp")); b = (Path(d) / "w.webp").read_bytes()
            F.j.update(materials=[{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}], textures=[{"source": 0}], images=[{"mimeType": "image/webp", "bufferView": F.view(b)}])
        else: F.j["materials"] = [{}]
        for i, M in enumerate(levels):
            R = [np.concatenate(x) for x in zip(*(shift(q) for q in M.values()))]; k = float(np.abs(R[0]).max()); c = R[2].copy(); c[:, 3] = np.where(c[:, 3] > .4, 1, 0); q = np.concatenate([np.round(R[0] / k * 32767), np.round(R[1] * 63) * 2, np.round(c * 63) * 4], 1)
            u, ix = np.unique(q, axis=0, return_inverse=True); seen = {}; ix = A3([seen.setdefault(int(a), len(seen)) for a in ix.reshape(-1)], np.uint16); u = u[list(seen)]; P4 = np.pad(u[:, :3], ((0, 0), (0, 1))).astype(np.int16); n = f"{vid}-{i if not end else 2}"
            at = {"POSITION": F.acc(P4, 5122, "VEC3", normalized=True, min=u[:, :3].min(0).astype(int).tolist(), max=u[:, :3].max(0).astype(int).tolist()), "NORMAL": F.acc(np.pad(np.clip(u[:, 3:6], -127, 127), ((0, 0), (0, 1))).astype(np.int8), 5120, "VEC3", normalized=True), "TEXCOORD_0": F.acc(np.full((len(u), 2), 32767, np.uint16), 5123, "VEC2", normalized=True), "COLOR_0": F.acc(np.clip(u[:, 6:10], 0, 255).astype(np.uint8), 5121, "VEC4", normalized=True)}
            F.j["meshes"].append({"name": n, "primitives": [{"attributes": at, "indices": F.acc(ix, 5123, "SCALAR"), "material": 0}]}); F.j["scenes"][0]["nodes"].append(F.node(n, mesh=len(F.j["meshes"]) - 1, scale=[k] * 3)); print(n, len(ix) // 3, "triangles", len(u), "vertices")
        F.save(GAME / f"parked/{vid}{end}.glb.gz")
    # what it breaks into: the same parts cut along the pieces' own outlines (what is not a solid of the recipe goes whole with its part's last piece)
    whole = {}
    for n, q in first.items():
        if n not in cutup: whole[n] = [("", q)]; continue
        whole[n] = []
        for k, v, f, _m in cutup[n]:
            for *_x, w, only, r in S["pieces"]:
                if n in w.split("+") and r and (not only or k in only): v, f = carve(v, f, r)
            v, f, m = dress(*pack(v, f), *solid[k][1:3], False); whole[n].append((k, (v[f], light(v[f], normals(v, f), solid[k][0]), m)))
    ao = shade({(n, k): q for n, L in whole.items() for k, q in L}); whole = {n: [(k, q, rows(*q, ao[n, k])) for k, q in L] for n, L in whole.items()}
    F, left, kg = File(), {(n, k): np.ones(len(q[0]), bool) for n, L in whole.items() for k, q, _r in L}, 0; r0 = F.node(f"{vid}_pieces", extras={"of": vid})
    for i, (name, w, part, only, r) in enumerate(S["pieces"]):
        got = []
        for n_, k, q, R in ((n, *x) for n in part.split("+") for x in whole.get(n, ())):
            if only and k not in only: continue
            g = left[n_, k].copy()
            if r: n = q[1].mean(1); g &= field(q[0].mean(1), n, r) < 0
            left[n_, k] &= ~g; c = np.repeat(g, 3); got.append([x[c] for x in shift(R)])
        R = join(got); assert len(R[0]) > 24, f"piece {name} is empty"
        o = (R[0].min(0) + R[0].max(0)) / 2; up = F.node(f"{vid}_piece_{name}", r0, translation=o.tolist(), extras={"piece": i, "kg": w, "part": name, **({"hurt": S["hurt"][name]} if name in S.get("hurt", {}) else {}), **({"hang": (A3(S["hang"][name]) + back).tolist()} if name in S.get("hang", {}) else {})}); F.mesh(f"{vid}_piece_{name}_mesh", up, (R[0] - o, *R[1:])); kg += w
    assert not any(x.any() for x in left.values()) and abs(kg - S["kg"]) < .1 * S["kg"], (kg, {k: int(x.sum()) for k, x in left.items() if x.any()})
    F.save(GAME / f"pieces/{vid}.glb.gz"); print(len(S["pieces"]), "pieces", round(kg, 1), "kg")

if __name__ == "__main__":
    for vid in sys.argv[sys.argv.index("--") + 1:]: main(vid)
