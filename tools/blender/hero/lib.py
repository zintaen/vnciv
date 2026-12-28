"""Mesh helpers for the two heroes (Blender side): three.js axes everywhere (y up, faces +z, its left +x), metres.
A mesh is a dict: V (n×3), F (polygons), FU (corner UVs per polygon), W (n×41 weights)."""
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")]
import humans as HU  # noqa: E402
from geo_const import spline  # noqa: E402,F401

BI, NB = HU.BI, HU.NB


def weld(ms):
    """Join meshes (no vertex welding)."""
    V, F, FU, W, o = [], [], [], [], 0
    for m in ms:
        V.append(m["V"]); W.append(m["W"]); FU += list(m["FU"]); F += [tuple(int(i) + o for i in f) for f in m["F"]]
        o += len(m["V"])
    return dict(V=np.vstack(V), F=F, FU=FU, W=np.vstack(W))


def mirror(m):
    """The other side (x → −x, L ↔ R weights), same UVs."""
    W = m["W"].copy()
    for b, i in BI.items():
        if b.endswith("_L"):
            j = BI[b[:-1] + "R"]
            W[:, i], W[:, j] = m["W"][:, j], m["W"][:, i]
    return dict(V=m["V"] * [-1, 1, 1], F=[tuple(reversed(f)) for f in m["F"]], FU=[tuple(reversed(u)) for u in m["FU"]], W=W)


def to_bl(m, name="m"):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(float(x), float(-z), float(y)) for x, y, z in m["V"]], [], [tuple(int(i) for i in f) for f in m["F"]])
    uvl = me.uv_layers.new(name="uv")
    uvl.data.foreach_set("uv", np.array([c for f in m["FU"] for c in f], np.float32).ravel())
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for k in range(NB):
        nz = np.nonzero(m["W"][:, k] > 1e-4)[0]
        if len(nz):
            g = ob.vertex_groups.new(name=HU.BONES[k])
            for i in nz:
                g.add([int(i)], float(m["W"][i, k]), "REPLACE")
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    return ob


def from_bl(ob):
    """The evaluated object (modifiers applied) as a mesh dict."""
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    n = len(me.vertices)
    P = np.empty(n * 3, np.float32); me.vertices.foreach_get("co", P)
    P = P.reshape(-1, 3)[:, [0, 2, 1]] * [1.0, 1.0, -1.0]
    uv = np.zeros(len(me.loops) * 2, np.float32)
    if me.uv_layers:  # (a remesh has none)
        me.uv_layers[0].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    F = [tuple(p.vertices) for p in me.polygons]
    FU = [tuple(map(tuple, uv[p.loop_start:p.loop_start + p.loop_total])) for p in me.polygons]
    W = np.zeros((n, NB)); names = {g.index: BI.get(g.name) for g in ob.vertex_groups}
    for v in me.vertices:
        for g in v.groups:
            k = names.get(g.group)
            if k is not None:
                W[v.index, k] = g.weight
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    bpy.data.meshes.remove(me)
    return dict(V=P, F=F, FU=FU, W=W)


def drop(ob):
    me = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    if me.users == 0:
        bpy.data.meshes.remove(me)


def subdivide(m, n=1):
    ob = to_bl(m); s = ob.modifiers.new("s", "SUBSURF"); s.levels = s.render_levels = n; s.uv_smooth = "PRESERVE_BOUNDARIES"
    out = from_bl(ob); drop(ob)
    return out


def decimate(m, ratio, keep=None):
    """Collapse to `ratio` of the triangles; keep: per-vertex 0 (hold) … 1 (free)."""
    ob = to_bl(m); d = ob.modifiers.new("d", "DECIMATE"); d.ratio = ratio; d.use_collapse_triangulate = True
    if keep is not None:
        g = ob.vertex_groups.new(name="_keep")
        for i, w in enumerate(keep):
            g.add([i], float(w), "REPLACE")
        d.vertex_group = "_keep"
    out = from_bl(ob); drop(ob)
    return out


def smooth(m, n=4, k=0.5):
    """Laplacian smoothing; open edges stay where they are."""
    E = np.array([(f[i], f[(i + 1) % len(f)]) for f in m["F"] for i in range(len(f))]); q, c = np.unique(np.sort(E, 1), axis=0, return_counts=True); V = m["V"].copy(); hold = np.zeros(len(V), bool); hold[q[c == 1].ravel()] = True; deg = np.maximum(np.bincount(q.ravel(), minlength=len(V)), 1)[:, None]
    for _ in range(n):
        S = np.zeros_like(V); np.add.at(S, q[:, 0], V[q[:, 1]]); np.add.at(S, q[:, 1], V[q[:, 0]]); V = np.where(hold[:, None], V, V + (S / deg - V) * k)
    return dict(m, V=V)


def cull(m, cover, dist=0.03, spread=0.7):
    """Without the faces that lie wholly under `cover` (every corner sees it straight ahead and a little to all sides)."""
    t = bvh(cover); N = normals(m); ok = np.zeros(len(m["V"]), bool)
    for i, (p, n) in enumerate(zip(m["V"], N)):
        a = np.cross(n, [0, 1.0, 0.01]); a /= np.linalg.norm(a); b = np.cross(n, a); o = Vector(map(float, p + n * 0.0003))
        ok[i] = all(t.ray_cast(o, Vector(map(float, (n + a * x * spread + b * y * spread))).normalized(), dist)[0] is not None for x, y in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)))
    k = [j for j, f in enumerate(m["F"]) if not ok[list(f)].all()]
    return dict(m, F=[m["F"][j] for j in k], FU=[m["FU"][j] for j in k])


def bvh(m):
    return BVHTree.FromPolygons([Vector(map(float, v)) for v in m["V"]], [tuple(int(i) for i in f) for f in m["F"]])


def normals(m):
    """Smooth vertex normals; vertices that share a place (seams) share theirs."""
    N = HU.vnormals(m["V"], m["F"])
    _, inv = np.unique(np.round(m["V"] * 2e4).astype(int), axis=0, return_inverse=True)
    inv = inv.ravel()
    S = np.zeros((inv.max() + 1, 3))
    np.add.at(S, inv, N)
    N = S[inv]
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)


def grid(P, W=None, close_u=False, uv=(0, 0, 1, 1), us=None, vs=None):
    """A (nv × nu × 3) array of points as quads; close_u joins the last column to the first (give nu points, no repeat).
    uv = (u0, v0, u1, v1); us, vs: the parameters 0..1 of the columns (nu, or nu + 1 when closed) and rows."""
    nv, nu = P.shape[:2]
    cu = nu + 1 if close_u else nu
    us = np.linspace(0, 1, cu) if us is None else us
    vs = np.linspace(0, 1, nv) if vs is None else vs
    F, FU = [], []
    U = lambda i, j: (uv[0] + (uv[2] - uv[0]) * us[i], uv[1] + (uv[3] - uv[1]) * vs[j])  # noqa: E731
    for j in range(nv - 1):
        for i in range(cu - 1):
            a, b = j * nu + i, j * nu + (i + 1) % nu
            f, u = (a, b, b + nu, a + nu), (U(i, j), U(i + 1, j), U(i + 1, j + 1), U(i, j + 1))
            F.append(f); FU.append(u)
    V = P.reshape(-1, 3).astype(float)
    return dict(V=V, F=F, FU=FU, W=np.zeros((len(V), NB)) if W is None else W)


def orient(m, out):
    """Turn the faces outward: `out` = the way out per vertex (or a function of the places)."""
    d = out(m["V"]) if callable(out) else out
    if (HU.vnormals(m["V"], m["F"]) * d).sum() < 0:
        m["F"] = [tuple(reversed(f)) for f in m["F"]]; m["FU"] = [tuple(reversed(f)) for f in m["FU"]]
    return m


def rigid(m, bone):
    m["W"] = np.zeros((len(m["V"]), NB)); m["W"][:, BI[bone]] = 1
    return m


def near_w(m, body, k=6):
    """Weights from the k nearest vertices of a weighted mesh (inverse distance)."""
    from mathutils.kdtree import KDTree
    kd = KDTree(len(body["V"]))
    for i, v in enumerate(body["V"]):
        kd.insert(Vector(map(float, v)), i)
    kd.balance()
    W = np.zeros((len(m["V"]), NB))
    for i, v in enumerate(m["V"]):
        for _, j, d in kd.find_n(Vector(map(float, v)), k):
            W[i] += body["W"][j] / (d + 0.004)
    m["W"] = W / W.sum(1, keepdims=True)
    return m


def blur(a, n=1, wrap=True):
    """Box-ish smoothing of a (rows × columns …) field; columns wrap round when closed."""
    a = a.copy()
    for _ in range(n):
        if wrap:
            a = (np.roll(a, 1, 1) + 2 * a + np.roll(a, -1, 1)) / 4
        else:
            a[:, 1:-1] = (a[:, :-2] + 2 * a[:, 1:-1] + a[:, 2:]) / 4
        a[1:-1] = (a[:-2] + 2 * a[1:-1] + a[2:]) / 4
    return a


def radial(tree, ys, axis, nth=96, default=0.1):
    """Distance from a vertical axis (axis(y) → x, z) to the mesh's outer skin: (len(ys) × nth), θ = 0 at +z, π/2 at +x."""
    R = np.zeros((len(ys), nth))
    for j, y in enumerate(ys):
        ax, az = axis(y)
        for i in range(nth):
            t = 2 * np.pi * i / nth; d = Vector((np.sin(t), 0, np.cos(t))); o = Vector((ax, y, az)); best = 0
            for _ in range(6):
                h = tree.ray_cast(o + d * (best + 1e-4), d, 0.6)
                if h[0] is None:
                    break
                best = (h[0] - Vector((ax, y, az))).dot(d)
            R[j, i] = best or np.nan
    for j in range(len(ys)):
        bad = np.isnan(R[j])
        if bad.all():
            R[j] = default
        elif bad.any():
            x = np.arange(nth); R[j, bad] = np.interp(x[bad], x[~bad], R[j, ~bad], period=nth)
    return R


def bilin(R, ys, th, y):
    """Sample a radial() field at angles th and heights y."""
    n = R.shape[1]
    f = (np.asarray(th) / (2 * np.pi) * n) % n; i = np.floor(f).astype(int); a = f - i
    g = np.interp(y, ys, np.arange(len(ys))); j = np.clip(np.floor(g).astype(int), 0, len(ys) - 2); b = g - j
    i1 = (i + 1) % n; i = i % n
    return (R[j, i] * (1 - a) + R[j, i1] * a) * (1 - b) + (R[j + 1, i] * (1 - a) + R[j + 1, i1] * a) * b


def ao(m, tree, rays=40, dist=0.22, seed=1):
    """Ambient occlusion per vertex (0 dark … 1 open) by rays over the hemisphere."""
    N = normals(m); r = np.random.default_rng(seed)
    D = r.normal(size=(rays, 3)); D /= np.linalg.norm(D, axis=1, keepdims=True)
    out = np.ones(len(m["V"]))
    for i, (p, n) in enumerate(zip(m["V"], N)):
        o = Vector(map(float, p + n * 0.0025)); hit = tot = 0.0
        for d in D:
            c = float(d @ n)
            if c < 0:
                d, c = -d, -c
            tot += c; h = tree.ray_cast(o, Vector(map(float, d)), dist)
            if h[0] is not None:
                hit += c * (1 - h[3] / dist) ** 0.7
        out[i] = 1 - hit / (tot or 1)
    return out


def simulate(m, colliders, frames=40, pin=None, rest=None, mass=0.25, stiff=15.0, bend=0.5, shrink=0.0, wind=None, dist=0.004, gravity=1.0, quality=6, pressure=0, thick=0.003, self_col=False):
    """Blender cloth on a mesh dict; pin: per-vertex 0..1; rest: flat cut pattern (n×3) that gives the rest lengths;
    colliders: mesh dicts; wind: (vector in three.js axes, strength). Returns the draped mesh."""
    sc = bpy.context.scene; obs = []
    sc.gravity = (0, 0, -9.81 * gravity)
    for c in colliders:
        o = to_bl(c, "col"); o.modifiers.new("c", "COLLISION"); o.collision.thickness_outer = thick; o.collision.cloth_friction = 8; obs.append(o)
    ob = to_bl(m, "cloth"); obs.append(ob)
    if rest is not None:
        ob.shape_key_add(name="Basis"); k = ob.shape_key_add(name="rest"); k.value = 0.0
        k.data.foreach_set("co", (np.asarray(rest)[:, [0, 2, 1]] * [1, -1, 1]).astype(np.float32).ravel())
    if pin is not None:
        g = ob.vertex_groups.new(name="_pin")
        for i, w in enumerate(pin):
            if w > 0:
                g.add([i], float(w), "REPLACE")
    c = ob.modifiers.new("cl", "CLOTH"); s = c.settings
    s.quality = quality; s.mass = mass; s.tension_stiffness = s.compression_stiffness = stiff; s.shear_stiffness = stiff * 0.4
    s.bending_stiffness = bend; s.air_damping = 1.0; s.tension_damping = s.compression_damping = 8; s.shrink_min = shrink
    if pin is not None:
        s.vertex_group_mass = "_pin"
    if rest is not None:
        s.rest_shape_key = ob.data.shape_keys.key_blocks["rest"]
    if pressure:
        s.use_pressure = True; s.uniform_pressure_force = pressure
    c.collision_settings.use_collision = bool(colliders); c.collision_settings.distance_min = dist; c.collision_settings.collision_quality = 3
    c.collision_settings.use_self_collision = self_col; c.collision_settings.self_distance_min = 0.004
    if wind is not None:
        bpy.ops.object.effector_add(type="WIND"); w = bpy.context.object; obs.append(w)
        d = Vector((wind[0][0], -wind[0][2], wind[0][1])); w.rotation_mode = "QUATERNION"; w.rotation_quaternion = d.to_track_quat("Z", "Y")
        w.field.strength = wind[1]; w.field.noise = 1.5; w.field.flow = 0.3
    c.point_cache.frame_end = frames + 1; sc.frame_end = frames + 1
    for f in range(1, frames + 2):
        sc.frame_set(f)
    out = from_bl(ob)
    for o in obs:
        if o.data and o.type == "MESH":
            drop(o)
        else:
            bpy.data.objects.remove(o)
    sc.frame_set(1)
    if len(out["V"]) == len(m["V"]):
        out["F"], out["FU"], out["W"] = m["F"], m["FU"], m["W"]
    return out
