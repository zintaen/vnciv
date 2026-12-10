"""divassets "wild" pack (exec'd by vnkit_d.py in vnkit.py's namespace): one model per species of web/data/wildlife.json
(wild_<id>), wildlife stickers (crane_fly, flock, fishes), and common everyday birds / fish for the animals layer.
Rebuilt via Blender Voxel-Sculpt + Smooth -> Decimate Retopo -> Cycles Selected-to-Active AO & Normal Bake
(1,500-3,500 tris LOD0, real anatomical silhouettes, Cycles-baked cavity/normal relief, _RM roughness/metalness).
"""
import math as _wmath
import random as _wrand
import bmesh as _wbm
import bpy as _wbpy
from mathutils import Vector as _WV, Matrix as _WM

_WSP = {s["id"]: s for s in json.load(open(os.path.join(ROOT, "web", "data", "wildlife.json")))["species"]}  # noqa: F821


# --- ORGANIC SCULPT ENGINE START ---
from vnkit_lib import MAT as _ORG_MAT  # noqa: E402
_ORG_C = _WM(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def _org_hexc(h):
    if isinstance(h, (tuple, list)):
        return tuple(float(x) for x in h[:3])
    if h in _ORG_MAT:
        h = _ORG_MAT[h][0]
    return (int(h[1:3], 16) / 255.0, int(h[3:5], 16) / 255.0, int(h[5:7], 16) / 255.0)


def _org_bm():
    return _wbm.new()


def _org_ell(bm, cx, cy, cz, rx, ry=None, rz=None, rx_a=0.0, ry_a=0.0, rz_a=0.0, seg=12, rings=8):
    ry = rx if ry is None else ry
    rz = rx if rz is None else rz
    R = _WM.Rotation(rx_a, 4, 'X') @ _WM.Rotation(ry_a, 4, 'Y') @ _WM.Rotation(rz_a, 4, 'Z')
    S = _WM.Diagonal((max(1e-4, rx), max(1e-4, ry), max(1e-4, rz), 1.0))
    xf_m = _ORG_C @ _WM.Translation((cx, cy, cz)) @ R @ S
    _wbm.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0, matrix=xf_m)


def _org_box(bm, cx, cy, cz, w, h, l, rx_a=0.0, ry_a=0.0, rz_a=0.0):
    R = _WM.Rotation(rx_a, 4, 'X') @ _WM.Rotation(ry_a, 4, 'Y') @ _WM.Rotation(rz_a, 4, 'Z')
    S = _WM.Diagonal((max(1e-4, w), max(1e-4, h), max(1e-4, l), 1.0))
    xf_m = _ORG_C @ _WM.Translation((cx, cy, cz)) @ R @ S
    _wbm.ops.create_cube(bm, size=1.0, matrix=xf_m)


def _org_tube(bm, pts, radii, seg=10, cap=True):
    P = [_WV(p) for p in pts]
    rad = list(radii) if isinstance(radii, (list, tuple)) else [radii] * len(P)
    secs, prev_n = [], None
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)])
        t = t.normalized() if t.length > 1e-6 else _WV((0, 1, 0))
        if prev_n is None:
            up = _WV((0, 1, 0)) if abs(t.y) < 0.9 else _WV((1, 0, 0))
            nrm = t.cross(up).normalized()
        else:
            nrm = (prev_n - t * prev_n.dot(t))
            nrm = nrm.normalized() if nrm.length > 1e-6 else _WV((1, 0, 0))
        prev_n = nrm
        bi = t.cross(nrm).normalized()
        r = max(1e-4, rad[i])
        secs.append([bm.verts.new(_ORG_C @ (p + (nrm * _wmath.cos(2 * _wmath.pi * k / seg) + bi * _wmath.sin(2 * _wmath.pi * k / seg)) * r))
                     for k in range(seg)])
    for A_r, B_r in zip(secs, secs[1:]):
        for k in range(seg):
            k2 = (k + 1) % seg
            bm.faces.new((A_r[k], A_r[k2], B_r[k2], B_r[k]))
    if cap:
        d0 = (P[1] - P[0])
        d0 = d0.normalized() if d0.length > 1e-6 else _WV((0, 1, 0))
        d1 = (P[-1] - P[-2])
        d1 = d1.normalized() if d1.length > 1e-6 else _WV((0, 1, 0))
        t0 = bm.verts.new(_ORG_C @ (P[0] - d0 * (rad[0] * 0.55)))
        t1 = bm.verts.new(_ORG_C @ (P[-1] + d1 * (rad[-1] * 0.55)))
        for k in range(seg):
            k2 = (k + 1) % seg
            bm.faces.new((secs[0][k2], secs[0][k], t0))
            bm.faces.new((secs[-1][k], secs[-1][k2], t1))


def _org_sculpt_bake(bm, target_tris=1800, voxel_size=None, smooth_iters=4, sculpt_fn=None, samples=6):
    """Voxel-remesh anatomical blockout -> Smooth -> Sculpt -> Decimate Retopo -> Cycles AO & Normal Bake."""
    me_raw = _wbpy.data.meshes.new("_org_raw")
    _wbm.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me_raw)
    bm.free()

    ob_hi = _wbpy.data.objects.new("_org_hi", me_raw)
    _wbpy.context.scene.collection.objects.link(ob_hi)
    _wbpy.context.view_layer.objects.active = ob_hi

    diag = ob_hi.dimensions.length or 1.0
    vx = voxel_size if voxel_size is not None else max(0.0018, min(0.042, diag * 0.0115))

    rm = ob_hi.modifiers.new("Remesh", "REMESH")
    rm.mode = 'VOXEL'
    rm.voxel_size = vx
    rm.use_smooth_shade = True

    sm = ob_hi.modifiers.new("Smooth", "SMOOTH")
    sm.factor = 0.5
    sm.iterations = smooth_iters

    _wbpy.ops.object.modifier_apply(modifier="Remesh")
    _wbpy.ops.object.modifier_apply(modifier="Smooth")

    if sculpt_fn:
        bm_s = _wbm.new()
        bm_s.from_mesh(ob_hi.data)
        for v in bm_s.verts:
            nx, ny, nz = sculpt_fn(v.co.x, v.co.z, -v.co.y)
            v.co.x, v.co.y, v.co.z = nx, -nz, ny
        _wbm.ops.recalc_face_normals(bm_s, faces=bm_s.faces[:])
        bm_s.to_mesh(ob_hi.data)
        bm_s.free()
    ob_hi.data.polygons.foreach_set("use_smooth", [True] * len(ob_hi.data.polygons))

    me_lo = ob_hi.data.copy()
    ob_lo = _wbpy.data.objects.new("_org_lo", me_lo)
    _wbpy.context.scene.collection.objects.link(ob_lo)
    cur_tris = sum(max(1, len(p.vertices) - 2) for p in me_lo.polygons)
    if cur_tris > target_tris:
        dec = ob_lo.modifiers.new("Dec", "DECIMATE")
        dec.ratio = max(0.015, min(1.0, target_tris / cur_tris))
        dec.use_collapse_triangulate = True
        _wbpy.context.view_layer.objects.active = ob_lo
        _wbpy.ops.object.modifier_apply(modifier="Dec")

    bm_l = _wbm.new()
    bm_l.from_mesh(ob_lo.data)
    _wbm.ops.remove_doubles(bm_l, verts=bm_l.verts[:], dist=max(1e-5, diag * 2e-4))
    _wbm.ops.dissolve_degenerate(bm_l, dist=max(1e-5, diag * 2e-4), edges=bm_l.edges[:])
    _wbm.ops.triangulate(bm_l, faces=bm_l.faces[:])
    bad_f = [f for f in bm_l.faces if f.calc_area() < 1e-10]
    if bad_f:
        _wbm.ops.delete(bm_l, geom=bad_f, context='FACES')
    bad_v = [v for v in bm_l.verts if not v.link_faces]
    if bad_v:
        _wbm.ops.delete(bm_l, geom=bad_v, context='VERTS')
    _wbm.ops.recalc_face_normals(bm_l, faces=bm_l.faces[:])
    bm_l.to_mesh(ob_lo.data)
    bm_l.free()
    ob_lo.data.polygons.foreach_set("use_smooth", [True] * len(ob_lo.data.polygons))

    # Cycles Selected-to-Active AO + Object-Space Normal Bake
    sc = _wbpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.render.bake.target = "VERTEX_COLORS"
    sc.render.bake.use_selected_to_active = True
    sc.render.bake.cage_extrusion = min(0.06, diag * 0.028)
    sc.render.bake.max_ray_distance = min(0.35, diag * 0.14)
    mat = _wbpy.data.materials.new("_org_bake")
    ob_lo.data.materials.append(mat)
    col_ao = ob_lo.data.color_attributes.new("BakeAO", "FLOAT_COLOR", "CORNER")
    col_nm = ob_lo.data.color_attributes.new("BakeNrm", "FLOAT_COLOR", "CORNER")

    _wbpy.ops.object.select_all(action="DESELECT")
    ob_hi.hide_render = False
    ob_hi.select_set(True)
    ob_lo.select_set(True)
    _wbpy.context.view_layer.objects.active = ob_lo
    ob_lo.data.color_attributes.active_color = col_ao
    _wbpy.ops.object.bake(type="AO")
    ob_lo.data.color_attributes.active_color = col_nm
    _wbpy.ops.object.bake(type="NORMAL", normal_space="OBJECT")

    me = ob_lo.data
    V = [(float(v.co.x), float(v.co.z), float(-v.co.y)) for v in me.vertices]
    F = [tuple(int(vi) for vi in p.vertices) for p in me.polygons]
    face_ao = []
    vn_sum = [_WV((0.0, 0.0, 0.0)) for _ in V]
    for p in me.polygons:
        s_ao = 0.0
        for li in p.loop_indices:
            s_ao += col_ao.data[li].color[0]
            nc = col_nm.data[li].color
            tn = _WV((nc[0] * 2.0 - 1.0, nc[2] * 2.0 - 1.0, -(nc[1] * 2.0 - 1.0)))
            if tn.length > 1e-4:
                vn_sum[me.loops[li].vertex_index] += tn.normalized()
        face_ao.append(s_ao / max(1, len(p.loop_indices)))

    vert_nrm = []
    for vi, vns in enumerate(vn_sum):
        if vns.length > 1e-4:
            vert_nrm.append(tuple(vns.normalized()))
        else:
            bn = me.vertices[vi].normal
            tn = _WV((bn.x, bn.z, -bn.y))
            vert_nrm.append(tuple(tn.normalized()) if tn.length > 1e-4 else (0.0, 1.0, 0.0))

    _wbpy.data.objects.remove(ob_lo, do_unlink=True)
    _wbpy.data.objects.remove(ob_hi, do_unlink=True)
    _wbpy.data.meshes.remove(me_lo)
    _wbpy.data.meshes.remove(me_raw)
    _wbpy.data.materials.remove(mat)
    return V, F, face_ao, vert_nrm


def _org_emit(A, V, F, face_ao, vert_nrm, coat_fn, rough=0.86, metal=0.0, m=None, tint=0):
    """Emit baked organic mesh into Asset A with per-face coat_fn(cx,cy,cz,nx,ny,nz), Cycles AO, and baked normals."""
    if not F:
        return
    if m is not None:
        V2 = [tuple(m @ _WV(v)) for v in V]
        nm = m.to_3x3().inverted_safe().transposed()
        N2 = []
        for n in vert_nrm:
            nv = nm @ _WV(n)
            N2.append(tuple(nv.normalized()) if nv.length > 1e-4 else (0.0, 1.0, 0.0))
        F2 = [tuple(reversed(f)) for f in F] if m.determinant() < 0 else F
    else:
        V2, F2, N2 = V, F, vert_nrm

    v0 = len(A.V)
    f0 = len(A.F)
    A.add((V2, F2), "#ffffff", tint=tint)
    if len(A.V) - v0 == len(V2):
        for vi in range(len(V2)):
            A.NN[v0 + vi] = N2[vi]
    A.pbr = True
    for fi, f in enumerate(F2):
        p0, p1, p2 = V[f[0]], V[f[1]], V[f[2]]
        cx = (p0[0] + p1[0] + p2[0]) / 3.0
        cy = (p0[1] + p1[1] + p2[1]) / 3.0
        cz = (p0[2] + p1[2] + p2[2]) / 3.0
        n0, n1, n2 = vert_nrm[f[0]], vert_nrm[f[1]], vert_nrm[f[2]]
        nx, ny, nz = (n0[0] + n1[0] + n2[0]) / 3.0, (n0[1] + n1[1] + n2[1]) / 3.0, (n0[2] + n1[2] + n2[2]) / 3.0
        res = coat_fn(cx, cy, cz, nx, ny, nz) if callable(coat_fn) else coat_fn
        if isinstance(res, tuple) and len(res) == 3 and isinstance(res[0], (str, tuple)):
            col, rr, mm = res
        else:
            col, rr, mm = res, rough, metal
        r, g, b = _org_hexc(col)
        ao_k = min(1.06, 0.78 + 0.28 * face_ao[fi]) * (0.95 + 0.07 * max(-1.0, min(1.0, ny)))
        A.fc[f0 + fi] = (min(1.0, r * ao_k), min(1.0, g * ao_k), min(1.0, b * ao_k), rr, mm)


def _org_part(A, part, col, m=None, rough=0.5, metal=0.0, tint=0, flat=False, bev=0.0):
    """Add secondary sculpted/crisp anatomical part with explicit _RM roughness/metalness."""
    f0 = len(A.F)
    A.add(part, col, m, tint=tint, flat=flat, bev=bev)
    A.pbr = True
    r, g, b = _org_hexc(col)
    for fi in range(f0, len(A.F)):
        A.fc[fi] = (r, g, b, rough, metal)


def _org_graft(A, sub, m=None):
    """Graft baked sub-Asset into A preserving per-face colors, _RM, and baked vertex normals."""
    for L, val in ((A.UV, None), (A.FL, 0.0), (A.NN, None)):
        L.extend([val] * (len(A.V) - len(L)))
    o = len(A.V)
    if m is not None:
        A.V.extend(tuple(m @ _WV(v)) for v in sub.V)
        nm = m.to_3x3().inverted_safe().transposed()
        for n in sub.NN:
            if n is None:
                A.NN.append(None)
            else:
                nv = nm @ _WV(n)
                A.NN.append(tuple(nv.normalized()) if nv.length > 1e-4 else (0.0, 1.0, 0.0))
        flip = m.determinant() < 0
    else:
        A.V.extend(sub.V)
        A.NN.extend(sub.NN)
        flip = False
    for f, c, t, fl in zip(sub.F, sub.fc, sub.ft, sub.ff):
        A.F.append(tuple(i + o for i in (reversed(f) if flip else f)))
        A.fc.append(c)
        A.ft.append(t)
        A.ff.append(fl)
    A.UV.extend([None] * len(sub.V))
    A.FL.extend([0.0] * len(sub.V))
    A.pbr = A.pbr or sub.pbr
# --- ORGANIC SCULPT ENGINE END ---


def wE(A, c, x, y, z, rx, ry=None, rz=None, p=0.0, yw=0.0, rl=0.0, seg=7, rings=4, rough=0.82, metal=0.0):
    _org_part(A, sphere(1, seg, rings), c, M(x, y, z, p, yw, rl, rx, ry if ry is not None else rx, rz if rz is not None else rx), rough=rough, metal=metal)


def wT(A, c, pts, r, seg=6, rough=0.82, metal=0.0):
    _org_part(A, sweep(pts, r, seg), c, rough=rough, metal=metal)


def wS(A, c, p, q, r, seg=6, rough=0.35, metal=0.0):
    p, q = _WV(p), _WV(q)
    d = q - p
    R = _WV((0, 1, 0)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    _org_part(A, cone(r, d.length, seg), c, M(*((p + q) / 2)) @ R, rough=rough, metal=metal)


def wLegs(A, c, h, dx, z=0.0, r=0.012, toe=None):
    for sx in (1, -1):
        _org_part(A, sweep([(sx * dx, h, z), (sx * dx, h * 0.48, z - r * 0.8), (sx * dx, r * 0.4, z)],
                           [r * 1.25, r * 0.9, r * 0.85], 6), c, rough=0.65)
        t = toe or h * 0.12
        for a in (-0.55, 0.0, 0.55):
            _org_part(A, sweep([(sx * dx, r * 0.5, z), (sx * dx + sin(a) * t, r * 0.35, z + cos(a) * t)],
                               [r * 0.7, r * 0.3], 4), c, rough=0.65)
        _org_part(A, sweep([(sx * dx, r * 0.5, z), (sx * dx, r * 0.35, z - t * 0.4)],
                           [r * 0.6, r * 0.25], 4), c, rough=0.65)


def wEyes(A, x, y, z, r=0.01, c=DARK):  # noqa: F821
    for sx in (1, -1):
        _org_part(A, sphere(r, 6, 4), c, M(sx * x, y, z), rough=0.06, metal=0.0)


def wSub(fn, *a, **k):
    s = Asset("_", "_")  # noqa: F821
    fn(s, *a, **k)
    return s


def wPlace(A, sub, x, y, z, yaw=0.0, s=1.0, pitch=0.0, roll=0.0):
    _org_graft(A, sub, M(x, y, z, 0, yaw, 0) @ M(0, 0, 0, pitch, 0, roll, s, s, s))


def wLife(name, where, regions, months=None, species=None, sticker=None, group=None, hours=None):
    sp = name[5:] if species is None and name[5:] in _WSP else species
    st = sticker or (["w", *_WSP[sp]["sprite"]] if sp in _WSP else None)
    LIFE[name] = {"cls": "wildlife", "species": sp, "where": where, "regions": regions, "months": months,  # noqa: F821
                  "hours": hours, "weather": None, "group": group, "share": None, "sticker": st}


# --- birds -----------------------------------------------------------------------------------------------------------
def _w_bird_body(A, *, y0, rx, ry, rz, pitch, neck_pts, neck_r, head_pos, head_r, tail_len, wing_col, body_col,
                 belly_col=None, neck_coat=None, target_tris=1400, bustle=False, crest=None):
    bm = _org_bm()
    _org_ell(bm, 0, y0, 0, rx, ry, rz, rx_a=pitch)
    _org_ell(bm, 0, y0 - ry * 0.25, rz * 0.25, rx * 0.86, ry * 0.72, rz * 0.65, rx_a=pitch)
    for sx in (1, -1):
        _org_ell(bm, sx * rx * 0.72, y0 + ry * 0.15, -rz * 0.15, rx * 0.35, ry * 0.62, rz * 0.75, rx_a=pitch + 0.1)
    if bustle:
        _org_ell(bm, 0, y0 - ry * 0.05, -rz * 0.9, rx * 0.75, ry * 0.68, rz * 0.55, rx_a=0.55)
    else:
        _org_tube(bm, [(0, y0 - ry * 0.1, -rz * 0.65), (0, y0 - ry * 0.25, -rz * 0.85 - tail_len)], [rx * 0.45, rx * 0.16], 8)
    _org_tube(bm, neck_pts, neck_r, 10)
    _org_ell(bm, head_pos[0], head_pos[1], head_pos[2], head_r * 0.92, head_r * 0.92, head_r * 1.15)
    if crest:
        _org_ell(bm, head_pos[0], head_pos[1] + head_r * 0.7, head_pos[2] - head_r * 0.8, head_r * 0.5, head_r * 0.55, head_r * 0.8, rx_a=-0.6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=target_tris, smooth_iters=3)

    def coat(x, y, z, nx, ny, nz):
        if neck_coat:
            res = neck_coat(x, y, z, nx, ny, nz)
            if res is not None:
                return res
        if abs(x) > rx * 0.72 and z < rz * 0.15:
            return wing_col
        if belly_col and ny < -0.25 and y < y0 + ry * 0.2:
            return belly_col
        return body_col

    _org_emit(A, V, F, ao, vn, coat, rough=0.84)


def w_sarus(A):
    G, Gd, RED = "#a9adb0", "#80858a", "#c4392f"
    wLegs(A, "#c98f88", 0.76, 0.06, r=0.016, toe=0.09)
    _w_bird_body(
        A, y0=0.93, rx=0.17, ry=0.17, rz=0.35, pitch=0.12,
        neck_pts=[(0, 0.98, 0.24), (0, 1.18, 0.30), (0, 1.36, 0.32), (0, 1.50, 0.37)],
        neck_r=[0.072, 0.048, 0.042, 0.044], head_pos=(0, 1.52, 0.40), head_r=0.052, tail_len=0.22,
        wing_col="#5e6266", body_col=G, bustle=True, target_tris=1500,
        neck_coat=lambda x, y, z, nx, ny, nz: ("#c6c9c8" if y > 1.555 and z > 0.35 else RED) if y > 1.33 else (Gd if z < -0.28 else None),
    )
    wS(A, "#5f6659", (0, 1.52, 0.45), (0, 1.48, 0.63), 0.022, rough=0.38)
    wEyes(A, 0.036, 1.535, 0.44, 0.010, "#e0802a")


@asset("wild_sarus_crane", "wild", note="Sếu đầu đỏ: grey crane, bare red head and upper neck, pink legs, 1.58 m tall")
def wild_sarus_crane(A):
    w_sarus(A)


wLife("wild_sarus_crane", ["wetland", "field"], ["mekong"], [12, 1, 2, 3, 4, 5], group=[2, 12])


@asset("wild_crane_fly", "wild", ground=False, note="Sếu đầu đỏ bay: sarus in flight at ~3 m, wings spread 2.4 m")
def wild_crane_fly(A):
    G, RED, Y = "#a9adb0", "#c4392f", 3.0
    bm = _org_bm()
    _org_ell(bm, 0, Y, 0, 0.15, 0.15, 0.40)
    _org_tube(bm, [(0, Y + 0.02, 0.34), (0, Y + 0.05, 0.62), (0, Y + 0.06, 0.85)], [0.065, 0.042, 0.045], 10)
    _org_ell(bm, 0, Y + 0.06, 0.88, 0.05, 0.046, 0.072)
    _org_tube(bm, [(0, Y, -0.32), (0, Y - 0.02, -0.52)], [0.09, 0.04], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1600, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: RED if z > 0.60 else ("#80858a" if z < -0.35 else G), rough=0.84)
    wS(A, "#5f6659", (0, Y + 0.06, 0.93), (0, Y + 0.04, 1.09), 0.02, rough=0.38)
    wEyes(A, 0.035, Y + 0.07, 0.92, 0.009, "#e0802a")
    for sx in (1, -1):
        wT(A, "#c98f88", [(sx * 0.04, Y - 0.04, -0.3), (sx * 0.04, Y - 0.06, -0.95)], [0.016, 0.012], 5, rough=0.65)
        inner = [(sx * 0.08, 0.22), (sx * 0.72, 0.16), (sx * 0.72, -0.24), (sx * 0.08, -0.26)]
        outer = [(sx * 0.72, 0.16), (sx * 1.12, 0.06), (sx * 1.24, -0.10), (sx * 0.72, -0.24)]
        m = M(0, Y, 0, 0, 0, sx * 0.12)
        _org_part(A, prism(inner, 0.032, -0.016), G, m, rough=0.82)
        _org_part(A, prism(outer, 0.024, -0.012), "#2a2c2e", m, rough=0.82)


wLife("wild_crane_fly", ["wetland", "field"], ["mekong"], [12, 1, 2, 3, 4, 5], species="sarus_crane",
      sticker=["w", "crane_fly", 0], group=[2, 12])


def w_wader(A, L, up, low, bill, leg, bill_L, legh, feed=False, spoon=False, upturn=0.0, tris=1200):
    s = L / 0.3
    p = 0.45 if feed else 0.05
    by = legh + 0.045 * s
    wLegs(A, leg, legh, 0.02 * s, r=0.005 * s, toe=0.025 * s)
    hx, hy, hz = (0, by - 0.02 * s, 0.105 * s) if feed else (0, by + 0.05 * s, 0.085 * s)
    bm = _org_bm()
    _org_ell(bm, 0, by, 0, 0.046 * s, 0.044 * s, 0.092 * s, rx_a=p)
    _org_tube(bm, [(0, by + 0.015 * s, 0.055 * s), (hx, hy, hz)], [0.032 * s, 0.024 * s], 8)
    _org_ell(bm, hx, hy, hz, 0.027 * s, 0.027 * s, 0.032 * s)
    _org_tube(bm, [(0, by + 0.01 * s, -0.07 * s), (0, by - 0.01 * s, -0.12 * s)], [0.022 * s, 0.008 * s], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=tris, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: low if ny < -0.15 and z < 0.08 * s else up, rough=0.84)
    a = 1.0 if feed else -upturn
    tip = (0, hy - sin(a) * bill_L, hz + 0.02 * s + cos(a) * bill_L)
    wS(A, bill, (0, hy, hz + 0.02 * s), tip, 0.007 * s, 5, rough=0.36)
    if spoon:
        wE(A, bill, *tip, 0.012 * s, 0.004 * s, 0.01 * s, p=a, seg=6, rings=3, rough=0.36)
    wEyes(A, 0.018 * s, hy + 0.006 * s, hz + 0.012 * s, 0.0045 * s)


def w_sandpiper(A, feed=False, tris=1250):
    w_wader(A, 0.15, "#8a8378", "#f2f0ea", "#1c1a18", "#2a2622", 0.022, 0.03, feed, spoon=True, tris=tris)


def w_greenshank(A, feed=False, tris=1250):
    w_wader(A, 0.31, "#9a9c98", "#f4f3ee", "#3a3a36", "#c9b24a", 0.06, 0.07, feed, upturn=0.12, tris=tris)


@asset("wild_sb_sandpiper", "wild", note="Rẽ mỏ thìa: tiny 15 cm sandpiper, winter grey-brown/white, spoon bill")
def wild_sb_sandpiper(A):
    w_sandpiper(A, tris=1400)


@asset("wild_nordmann", "wild", note="Choắt lớn mỏ vàng: 31 cm grey/white shorebird, yellow legs, upturned bill")
def wild_nordmann(A):
    w_greenshank(A, tris=1400)


@asset("wild_flock", "wild", note="Đàn chim lội: 7 small waders (sandpipers, greenshanks) feeding")
def wild_flock(A):
    sp_s, sp_f = wSub(w_sandpiper, False, 220), wSub(w_sandpiper, True, 220)
    gs_s, gs_f = wSub(w_greenshank, False, 220), wSub(w_greenshank, True, 220)
    for b, x, z, yaw in ((sp_f, -0.45, 0.1, 0.3), (sp_s, -0.2, -0.25, 1.2), (sp_f, 0.05, 0.25, -0.4), (gs_s, 0.35, -0.1, 0.6),
                         (gs_f, -0.05, -0.02, -1.0), (sp_f, 0.5, 0.28, 2.4), (gs_f, -0.55, -0.22, 0.9)):
        wPlace(A, b, x, 0.0, z, yaw)


for _n in ("wild_sb_sandpiper", "wild_nordmann"):
    wLife(_n, ["coast", "wetland"], ["red_river"], [10, 11, 12, 1, 2, 3, 4], group=[1, 30])
wLife("wild_flock", ["coast", "wetland"], ["red_river"], [10, 11, 12, 1, 2, 3, 4], species="sb_sandpiper",
      sticker=["w", "flock", 0], group=[1, 3])


@asset("wild_bf_spoonbill", "wild", note="Cò thìa: white spoonbill, black face and spatulate bill, 0.7 m long")
def wild_bf_spoonbill(A):
    Wt, K = "#f6f5f0", "#1c1a18"
    wLegs(A, K, 0.26, 0.04, r=0.011, toe=0.06)
    _w_bird_body(
        A, y0=0.36, rx=0.11, ry=0.10, rz=0.20, pitch=0.15,
        neck_pts=[(0, 0.40, 0.14), (0, 0.50, 0.18), (0, 0.57, 0.24)],
        neck_r=[0.048, 0.036, 0.032], head_pos=(0, 0.58, 0.26), head_r=0.042, tail_len=0.09,
        wing_col=Wt, body_col=Wt, target_tris=1450,
        neck_coat=lambda x, y, z, nx, ny, nz: K if z > 0.275 and y > 0.54 else None,
    )
    _org_part(A, box(0.025, 0.012, 0.17), K, M(0, 0.56, 0.38, 0.25, 0, 0), rough=0.35)
    wE(A, K, 0, 0.535, 0.47, 0.032, 0.01, 0.036, p=0.25, rough=0.35)


wLife("wild_bf_spoonbill", ["wetland", "coast"], ["red_river"], [10, 11, 12, 1, 2, 3, 4], group=[1, 20])


@asset("wild_pelican", "wild", note="Bồ nông chân xám: grey-white pelican, spotted pink bill and pouch, 1.4 m long")
def wild_pelican(A):
    Wt, G = "#d9d8d2", "#8f8f8c"
    wLegs(A, "#55524e", 0.28, 0.07, r=0.022, toe=0.1)
    _w_bird_body(
        A, y0=0.60, rx=0.24, ry=0.25, rz=0.41, pitch=0.20,
        neck_pts=[(0, 0.72, 0.30), (0, 0.90, 0.30), (0, 1.01, 0.36)],
        neck_r=[0.085, 0.062, 0.056], head_pos=(0, 1.03, 0.40), head_r=0.072, tail_len=0.16,
        wing_col="#4a4846", body_col=Wt, crest=True, target_tris=1650,
        neck_coat=lambda x, y, z, nx, ny, nz: G if (y > 1.04 and z < 0.37) or z < -0.38 else None,
    )
    _org_part(A, box(0.06, 0.03, 0.36), "#d6b48a", M(0, 1.02, 0.60, 0.2, 0, 0), rough=0.36, bev=0.008)
    wE(A, "#c9a0a8", 0, 0.94, 0.56, 0.045, 0.07, 0.17, p=0.25, seg=8, rings=5, rough=0.55)
    for k in range(5):
        _org_part(A, sphere(0.008, 4, 3), "#2c3f5a", M(0, 1.035 - k * 0.012, 0.48 + k * 0.05), rough=0.35)
    wEyes(A, 0.052, 1.05, 0.44, 0.013)


wLife("wild_pelican", ["wetland", "coast"], ["red_river"], [10, 11, 12, 1, 2, 3, 4], group=[1, 10])


@asset("wild_hornbill", "wild", note="Hồng hoàng: black-and-white hornbill, big yellow casque, on a fallen log, 1.2 m long")
def wild_hornbill(A):
    K, Wt, Y = "#1e1c1a", "#efe8cc", "#f0c22e"
    _org_part(A, cyl(0.11, 0.125, 1.1, 10), "wood_dark", M(0, 0.11, 0, 0, 0, pi / 2), rough=0.88)
    y = 0.22
    for sx in (1, -1):
        _org_part(A, cyl(0.016, 0.016, 0.11, 5), "#3a3532", M(sx * 0.06, y + 0.05, 0.02), rough=0.65)
    _w_bird_body(
        A, y0=y + 0.30, rx=0.17, ry=0.19, rz=0.25, pitch=-0.48,
        neck_pts=[(0, y + 0.43, 0.07), (0, y + 0.58, 0.14)],
        neck_r=[0.095, 0.076], head_pos=(0, y + 0.63, 0.18), head_r=0.082, tail_len=0.36,
        wing_col=K, body_col=K, belly_col=Wt, target_tris=1550,
        neck_coat=lambda x, y2, z, nx, ny, nz: (K if y2 > y - 0.11 and y2 < y - 0.03 else Wt) if z < -0.2 else (Wt if y2 > y + 0.42 and y2 < y + 0.59 else (Wt if abs(x) > 0.12 and z < 0.0 and y2 > y + 0.28 and y2 < y + 0.38 else None)),
    )
    wS(A, Y, (0, y + 0.62, 0.24), (0, y + 0.48, 0.55), 0.06, 8, rough=0.30)
    _org_part(A, box(0.07, 0.09, 0.20), Y, M(0, y + 0.71, 0.30, 0.3, 0, 0), bev=0.02, rough=0.30)
    _org_part(A, box(0.072, 0.03, 0.05), K, M(0, y + 0.74, 0.39, 0.3, 0, 0), rough=0.32)
    wEyes(A, 0.072, y + 0.65, 0.22, 0.013, "#c0301e")


wLife("wild_hornbill", ["forest"], ["south_east"], group=[1, 2])


# --- reptiles, sea mammal, fish --------------------------------------------------------------------------------------
def w_turtle(A, L, shell, skin, beak=False, scute=None):
    s = L / 0.95
    bm = _org_bm()
    _org_ell(bm, 0, 0.10 * s, 0, 0.36 * s, 0.14 * s, 0.47 * s)
    _org_ell(bm, 0, 0.06 * s, 0, 0.33 * s, 0.06 * s, 0.43 * s)
    _org_tube(bm, [(0, 0.09 * s, 0.38 * s), (0, 0.12 * s, 0.53 * s)], [0.09 * s, 0.08 * s], 10)
    _org_ell(bm, 0, 0.125 * s, 0.56 * s, 0.085 * s, 0.075 * s, 0.105 * s)
    for sx in (1, -1):
        _org_tube(bm, [(sx * 0.26 * s, 0.07 * s, 0.22 * s), (sx * 0.45 * s, 0.06 * s, 0.14 * s), (sx * 0.60 * s, 0.045 * s, -0.02 * s)],
                  [0.065 * s, 0.055 * s, 0.025 * s], 8)
        _org_tube(bm, [(sx * 0.18 * s, 0.05 * s, -0.35 * s), (sx * 0.29 * s, 0.04 * s, -0.48 * s)],
                  [0.048 * s, 0.022 * s], 8)

    def turtle_sculpt(x, y, z):
        if y < 0.01 * s:
            y = 0.01 * s
        if abs(x) > 0.33 * s:
            y = 0.055 * s + (y - 0.055 * s) * 0.45
        return x, y, z

    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1900, smooth_iters=4, sculpt_fn=turtle_sculpt)

    def coat(x, y, z, nx, ny, nz):
        if z > 0.42 * s or abs(x) > 0.36 * s or (z < -0.42 * s and abs(x) > 0.14 * s):
            return (skin, 0.42, 0.0)
        if ny < -0.3 and y < 0.08 * s:
            return ("#d8c98c", 0.48, 0.0)
        if scute:
            idx = int(abs(round(x * 7.5)) + abs(round(z * 6.5))) % len(scute)
            return (scute[idx], 0.34, 0.0)
        return (shell, 0.34, 0.0)

    _org_emit(A, V, F, ao, vn, coat, rough=0.36)
    if beak:
        wS(A, "#4a3a2a", (0, 0.115 * s, 0.62 * s), (0, 0.09 * s, 0.71 * s), 0.034 * s, 6, rough=0.35)
    wEyes(A, 0.068 * s, 0.145 * s, 0.60 * s, 0.013 * s)


@asset("wild_green_turtle", "wild", note="Vích: green sea turtle on the sand, olive-brown shell, 0.95 m carapace")
def wild_green_turtle(A):
    w_turtle(A, 0.95, "#5f6238", "#7a7558", scute=["#6e6a3c", "#55582f"])


wLife("wild_green_turtle", ["coast", "sea", "island"], ["south_east"], [4, 5, 6, 7, 8, 9, 10], hours=[20, 4], group=[1, 1])


@asset("wild_hawksbill", "wild", note="Đồi mồi: hawksbill turtle, amber tortoiseshell scutes, hooked beak, 0.85 m")
def wild_hawksbill(A):
    w_turtle(A, 0.85, "#7a4a22", "#8a6a48", beak=True, scute=["#b07a34", "#5a3418", "#c8923e"])


wLife("wild_hawksbill", ["sea", "coast", "island"], ["south_east"], group=[1, 1])


@asset("wild_siamese_croc", "wild", note="Cá sấu Xiêm: olive-green crocodile resting, broad snout, bony crest, 3.0 m")
def wild_siamese_croc(A):
    C, P = "#4c5636", "#a8a47a"
    bm = _org_bm()
    _org_ell(bm, 0, 0.20, 0.05, 0.30, 0.155, 0.62)
    _org_tube(bm, [(0, 0.20, -0.45), (0.05, 0.15, -0.88), (0.16, 0.10, -1.28), (0.28, 0.07, -1.55)], [0.20, 0.14, 0.085, 0.03], 10)
    _org_tube(bm, [(0, 0.21, 0.58), (0, 0.18, 0.88), (0, 0.14, 1.18), (0, 0.11, 1.45)], [0.19, 0.16, 0.125, 0.085], 10)
    for sx in (1, -1):
        _org_ell(bm, sx * 0.08, 0.29, 0.85, 0.045, 0.035, 0.055)
        _org_ell(bm, sx * 0.07, 0.30, 0.68, 0.04, 0.035, 0.05)
        for z, a in ((0.38, 0.4), (-0.30, -0.3)):
            _org_tube(bm, [(sx * 0.22, 0.17, z), (sx * 0.41, 0.12, z + a * 0.3), (sx * 0.46, 0.03, z + a * 0.42)],
                      [0.068, 0.052, 0.048], 8)
            _org_ell(bm, sx * 0.47, 0.025, z + a * 0.46, 0.072, 0.025, 0.065)

    def croc_sculpt(x, y, z):
        if z > 0.65 and y > 0.14:
            y = 0.14 + (y - 0.14) * 0.72
        if y < 0.0:
            y = 0.0
        return x, y, z

    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=2200, smooth_iters=3, sculpt_fn=croc_sculpt)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: P if ny < -0.25 and y < 0.16 else C, rough=0.48)
    for k in range(6):
        z = -0.55 - k * 0.17
        xc = 0.028 * k * k / 3.0
        yc = 0.28 - k * 0.038
        for sx in (1, -1):
            _org_part(A, box(0.028, 0.045, 0.075), C, M(xc + sx * 0.045, yc, z), rough=0.52)
    wEyes(A, 0.095, 0.305, 0.87, 0.015, "#c8b04a")


wLife("wild_siamese_croc", ["river", "wetland"], ["south_east"], group=[1, 2])


@asset("wild_dugong", "wild", note="Bò biển: grey dugong resting on the seagrass, fluked tail, 2.7 m")
def wild_dugong(A):
    G = "#8a8580"
    bm = _org_bm()
    pts = [(0, 0.22, 1.22), (0, 0.30, 0.90), (0, 0.31, 0.50), (0, 0.31, 0.0), (0, 0.29, -0.50), (0, 0.28, -0.90), (0, 0.28, -1.20)]
    _org_tube(bm, pts, [0.13, 0.25, 0.33, 0.34, 0.25, 0.14, 0.085], 12)
    _org_ell(bm, 0, 0.17, 1.20, 0.135, 0.105, 0.105, rx_a=0.6)
    for sx in (1, -1):
        _org_tube(bm, [(sx * 0.24, 0.22, 0.58), (sx * 0.44, 0.16, 0.48)], [0.065, 0.032], 8)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1650, smooth_iters=4)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: "#a9a49c" if z > 1.05 or ny < -0.35 else G, rough=0.35)
    _org_part(A, prism([(0, -1.15), (0.5, -1.45), (0.4, -1.5), (0, -1.35), (-0.4, -1.5), (-0.5, -1.45)], 0.04, -0.02), G, M(0, 0.28, 0), rough=0.35)
    wEyes(A, 0.115, 0.32, 1.0, 0.013)
    for x, z in ((-0.6, 0.6), (0.7, -0.3), (-0.5, -0.9), (0.55, 1.1)):
        for k in range(3):
            _org_part(A, box(0.03, 0.25, 0.01), "#5d7a3a", M(x + k * 0.05, 0.125, z, 0.2 * (k - 1), k, 0), rough=0.85)


wLife("wild_dugong", ["sea", "island"], ["mekong", "south_east"], group=[1, 2])


def w_fish(A, L, back, belly, fin, spot=None, stripes=None, deep=1.0, tris=1200):
    s = L / 0.16
    bm = _org_bm()
    _org_ell(bm, 0, 0, 0, 0.024 * s, 0.036 * s * deep, 0.082 * s)
    _org_tube(bm, [(0, 0, -0.055 * s), (0, 0, -0.095 * s)], [0.015 * s, 0.008 * s], 8)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=tris, smooth_iters=3)

    def coat(x, y, z, nx, ny, nz):
        if spot and z < -0.06 * s:
            return (spot, 0.28, 0.15)
        for k, sc in enumerate(stripes or ()):
            if abs(z - (0.03 - k * 0.04) * s) < 0.01 * s:
                return (sc, 0.28, 0.1)
        return (back, 0.24, 0.25) if y > 0.006 * s * deep else (belly, 0.24, 0.35)

    _org_emit(A, V, F, ao, vn, coat, rough=0.25, metal=0.25)
    _org_part(A, cone(0.038 * s * deep, 0.052 * s, 4), fin, M(0, 0, -0.10 * s, pi / 2, 0, 0, 0.12, 1, 1), rough=0.35)
    _org_part(A, cone(0.018 * s * deep, 0.034 * s, 4), fin, M(0, 0.038 * s * deep, -0.005 * s, -0.4, 0, 0, 0.15, 1, 1), rough=0.35)
    for sx in (1, -1):
        _org_part(A, cone(0.011 * s * deep, 0.024 * s, 4), fin, M(sx * 0.022 * s, -0.01 * s * deep, 0.02 * s, 1.2, sx * 0.6, 0, 0.15, 1, 1), rough=0.35)
    wEyes(A, 0.017 * s, 0.008 * s, 0.06 * s, 0.0065 * s)


def w_calinh(A, tris=1400):
    w_fish(A, 0.16, "#7d8a86", "#d6dcdc", "#b7a98a", spot="#2a2a2a", tris=tris)


@asset("wild_ca_linh", "wild", ground=False, note="Cá linh: one 16 cm silver mud carp at y 0.2, dark tail spot")
def wild_ca_linh(A):
    sub = wSub(w_calinh, 1450)
    _org_graft(A, sub, M(0, 0.2, 0))


@asset("wild_fishes", "wild", ground=False, note="Đàn cá linh: a shoal of 8 cá linh at y≈0.2 in shallow flood water, ~0.8 m across")
def wild_fishes(A):
    f, rnd = wSub(w_calinh, 340), _wrand.Random(7)
    for k in range(8):
        a = k * 2.4
        wPlace(A, f, sin(a) * 0.12 * (1 + k % 3), 0.17 + rnd.uniform(0, 0.07), cos(a) * 0.1 * (1 + k % 3), rnd.uniform(-0.3, 0.3),
               rnd.uniform(0.85, 1.1))


for _n in ("wild_ca_linh", "wild_fishes"):
    wLife(_n, ["river", "wetland"], ["mekong"], [7, 8, 9, 10, 11, 12], species="ca_linh",
          sticker=["w", "fishes", 0], group=[1, 1] if _n == "wild_fishes" else [20, 500])


# --- primates --------------------------------------------------------------------------------------------------------
def w_primate(A, P, hb=0.6, tail=0.8, perch="rock"):
    s, h0 = hb / 0.6, 0.32
    if perch == "rock":
        bm_p = _org_bm()
        _org_ell(bm_p, 0, h0 / 2, -0.02, 0.24, h0 / 2 + 0.015, 0.20)
        _org_ell(bm_p, 0.08, h0 * 0.4, 0.06, 0.14, h0 * 0.35, 0.12)
        Vp, Fp, aop, vnp = _org_sculpt_bake(bm_p, target_tris=320, smooth_iters=2)
        _org_emit(A, Vp, Fp, aop, vnp, "#9c988e", rough=0.90)
    else:
        _org_part(A, cyl(0.16, 0.19, h0, 10), "wood_dark", M(0, h0 / 2, -0.02), rough=0.82)
    y = h0 + 0.01
    bm = _org_bm()
    _org_ell(bm, 0, y + 0.08 * s, -0.03 * s, 0.15 * s, 0.10 * s, 0.13 * s)
    _org_ell(bm, 0, y + 0.25 * s, -0.01 * s, 0.12 * s, 0.17 * s, 0.10 * s, rx_a=0.12)
    hy, hz = y + 0.50 * s, 0.05 * s
    _org_tube(bm, [(0, y + 0.38 * s, 0.02 * s), (0, hy, hz)], [0.055 * s, 0.05 * s], 8)
    _org_ell(bm, 0, hy, hz, 0.082 * s, 0.086 * s, 0.078 * s)
    _org_ell(bm, 0, hy - 0.01 * s, hz + 0.055 * s, 0.05 * s, 0.055 * s, 0.032 * s)
    for sx in (1, -1):
        kn = (sx * 0.08 * s, y + 0.07 * s, 0.17 * s)
        ft = (sx * 0.085 * s, y - 0.17 * s, 0.20 * s)
        _org_tube(bm, [(sx * 0.08 * s, y + 0.08 * s, 0.0), kn, ft], [0.06 * s, 0.044 * s, 0.032 * s], 8)
        _org_ell(bm, ft[0], ft[1] - 0.01 * s, ft[2] + 0.02 * s, 0.03 * s, 0.02 * s, 0.05 * s)
        sh = (sx * 0.12 * s, y + 0.37 * s, 0.02 * s)
        el = (sx * 0.15 * s, y + 0.20 * s, 0.07 * s)
        hd = (sx * 0.10 * s, y + 0.12 * s, 0.19 * s)
        _org_tube(bm, [sh, el, hd], [0.042 * s, 0.036 * s, 0.030 * s], 8)
        _org_ell(bm, *hd, 0.028 * s, 0.028 * s, 0.028 * s)
    t = tail * s
    _org_tube(bm, [(0, y + 0.06 * s, -0.12 * s), (0.02, y - 0.05, -0.27), (0.05, 0.05, -0.32), (0.05 + t * 0.35, 0.02, -0.32 - t * 0.3)],
              [0.03 * s, 0.028 * s, 0.026 * s, 0.022 * s], 7)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1850, smooth_iters=3)

    def coat(x, py, pz, nx, ny, nz):
        if pz < -0.13 * s and py < y + 0.12 * s:
            return P["tail"]
        if py > hy - 0.08 * s and pz > hz - 0.08 * s:
            if pz > hz + 0.04 * s and abs(x) < 0.055 * s:
                return P["face"]
            if P.get("cap") and py > hy + 0.02 * s:
                return P["cap"]
            return P["head"]
        if abs(x) > 0.095 * s and py > y + 0.10 * s:
            return P["uparm"] if py > y + 0.22 * s else (P["hand"] if py < y + 0.14 * s else P["forearm"])
        if pz > 0.08 * s and py < y + 0.14 * s:
            return P["hand"] if py < y - 0.14 * s else (P["thigh"] if py > y + 0.02 * s else P["shank"])
        if py < y + 0.14 * s:
            return P["thigh"]
        if pz > 0.02 * s:
            return P.get("chest", P["body"])
        return P["body"]

    _org_emit(A, V, F, ao, vn, coat, rough=0.86)
    if P.get("crest"):
        wS(A, P["crest"], (0, hy + 0.06 * s, hz - 0.01 * s), (0, hy + 0.13 * s, hz - 0.03 * s), 0.03 * s, 5, rough=0.86)
    if P.get("cheek"):
        for sx in (1, -1):
            wT(A, P["cheek"], [(sx * 0.06 * s, hy - 0.02 * s, hz + 0.04 * s), (sx * 0.08 * s, hy, hz - 0.01 * s),
                               (sx * 0.06 * s, hy - 0.08 * s, hz - 0.04 * s)], [0.02 * s, 0.022 * s, 0.012 * s], 5)
    if P.get("ring"):
        for sx in (1, -1):
            _org_part(A, sphere(0.016 * s, 6, 3), P["ring"], M(sx * 0.022 * s, hy + 0.005 * s, hz + 0.08 * s, 0, 0, 0, 1, 1, 0.4), rough=0.75)
    if P.get("lips"):
        _org_part(A, sphere(0.014 * s, 6, 3), P["lips"], M(0, hy - 0.04 * s, hz + 0.085 * s, 0, 0, 0, 1.3, 0.7, 0.6), rough=0.55)
    if P.get("beard"):
        wE(A, P["beard"], 0, hy - 0.05 * s, hz + 0.04 * s, 0.042 * s, 0.025 * s, 0.022 * s)
    wEyes(A, 0.022 * s, hy + 0.005 * s, hz + 0.088 * s, 0.008 * s)


DOUC_RS = dict(body="#8d9096", chest="#a7a9ac", thigh="#26221f", shank="#7a2420", uparm="#8d9096", forearm="#f1eee6",
               hand="#1e1c1a", head="#a7a9ac", cap="#26221f", face="#e0b04a", tail="#f1eee6", beard="#f6f3ec")


@asset("wild_rs_douc", "wild", note="Chà vá chân nâu: grey douc, maroon shins, white forearms, golden face, on a stump")
def wild_rs_douc(A):
    w_primate(A, DOUC_RS, 0.65, 0.65, "stump")


@asset("wild_bs_douc", "wild", note="Chà vá chân đen: grey back, black limbs, blue face with yellow eye-rings, on a stump")
def wild_bs_douc(A):
    w_primate(A, dict(body="#5a5c60", chest="#b8babb", thigh="#1e1c1a", shank="#1e1c1a", uparm="#1e1c1a", forearm="#1e1c1a",
                      hand="#1e1c1a", head="#5a5c60", cap="#151413", face="#7fa3bf", ring="#e6c44a", tail="#3a3a3c",
                      beard="#f2efe6"), 0.53, 0.69, "stump")


@asset("wild_delacour_langur", "wild", note="Voọc mông trắng: black langur with white 'shorts', pointed crest, on limestone")
def wild_delacour_langur(A):
    K = "#1c1a18"
    w_primate(A, dict(body=K, thigh="#f2efe8", shank=K, uparm=K, forearm=K, hand=K, head=K, face="#3a3632", tail=K, crest=K),
              0.6, 0.85)


@asset("wild_catba_langur", "wild", note="Voọc Cát Bà: dark brown langur, golden-white head and shoulders, on limestone")
def wild_catba_langur(A):
    B, G = "#2e2622", "#e8d79a"
    w_primate(A, dict(body=B, chest=G, thigh=B, shank=B, uparm=G, forearm=B, hand=B, head=G, face="#3a3230", tail=B, crest=G),
              0.55, 0.8)


@asset("wild_hatinh_langur", "wild", note="Voọc Hà Tĩnh: black langur, white cheek band past the ears to the neck, on limestone")
def wild_hatinh_langur(A):
    K = "#1c1a18"
    w_primate(A, dict(body=K, thigh=K, shank=K, uparm=K, forearm=K, hand=K, head=K, face="#3a3632", tail=K, crest=K,
                      cheek="#f2efe6"), 0.58, 0.82)


@asset("wild_snub_monkey", "wild", note="Voọc mũi hếch: black back, cream front, blue face, pink lips, on a stump")
def wild_snub_monkey(A):
    K, Cr = "#24221f", "#ece4d2"
    w_primate(A, dict(body=K, chest=Cr, thigh=Cr, shank=K, uparm=K, forearm=Cr, hand=K, head=K, face="#a8c6d8", lips="#d98a8a",
                      tail=K), 0.58, 0.8, "stump")


@asset("wild_gibbon", "wild", note="Vượn đen má vàng: black male gibbon, golden cheeks, upright with long arms raised, 0.8 m")
def wild_gibbon(A):
    K, G = "#1c1a18", "#e2b866"
    bm = _org_bm()
    _org_ell(bm, 0, 0.42, 0, 0.11, 0.09, 0.09)
    _org_ell(bm, 0, 0.56, 0.01, 0.125, 0.155, 0.095)
    _org_tube(bm, [(0, 0.68, 0.02), (0, 0.80, 0.03)], [0.05, 0.045], 8)
    _org_ell(bm, 0, 0.80, 0.03, 0.08, 0.085, 0.075)
    for sx in (1, -1):
        _org_tube(bm, [(sx * 0.07, 0.36, -0.02), (sx * 0.10, 0.20, 0.06), (sx * 0.09, 0.04, 0.0)], [0.048, 0.04, 0.035], 8)
        _org_ell(bm, sx * 0.09, 0.02, 0.05, 0.035, 0.02, 0.07)
        _org_tube(bm, [(sx * 0.12, 0.66, 0.0), (sx * 0.32, 0.80, 0.02), (sx * 0.45, 1.02, 0.05), (sx * 0.50, 1.24, 0.08)],
                  [0.042, 0.036, 0.03, 0.026], 8)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=2050, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: G if (y > 0.74 and y < 0.84 and abs(x) > 0.038 and z > 0.04) else ("#3a3230" if y > 0.75 and z > 0.07 else K), rough=0.86)
    wEyes(A, 0.02, 0.80, 0.105, 0.008)


@asset("wild_macaque", "wild", note="Khỉ đuôi dài: grey-brown macaque on all fours, long arched tail, 0.45 m body")
def wild_macaque(A):
    C, F_c = "#8a7a62", "#d6a890"
    bm = _org_bm()
    _org_ell(bm, 0, 0.33, 0.0, 0.10, 0.10, 0.22, rx_a=0.1)
    _org_tube(bm, [(0, 0.36, 0.16), (0, 0.42, 0.25)], [0.06, 0.05], 8)
    _org_ell(bm, 0, 0.42, 0.25, 0.072, 0.072, 0.068)
    _org_ell(bm, 0, 0.41, 0.27, 0.084, 0.058, 0.04)
    for sx in (1, -1):
        for z in (0.15, -0.13):
            _org_tube(bm, [(sx * 0.07, 0.28, z), (sx * 0.075, 0.14, z + 0.02), (sx * 0.07, 0.02, z + 0.03)],
                      [0.038, 0.03, 0.025], 8)
            _org_ell(bm, sx * 0.07, 0.015, z + 0.05, 0.025, 0.015, 0.04)
    _org_tube(bm, [(0, 0.36, -0.20), (0, 0.50, -0.35), (0, 0.48, -0.55), (0, 0.30, -0.62)], [0.025, 0.022, 0.02, 0.015], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=2050, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: F_c if z > 0.29 and y > 0.37 else ("#a8987e" if z > 0.24 and abs(x) > 0.055 else ("#3a3028" if y < 0.04 else C)), rough=0.86)
    wEyes(A, 0.018, 0.425, 0.325, 0.007)


for _n, _r, _w in (("wild_rs_douc", ["central_coast"], ["forest"]), ("wild_bs_douc", ["highlands", "south_east"], ["forest"]),
                   ("wild_delacour_langur", ["red_river"], ["forest"]), ("wild_catba_langur", ["red_river"], ["forest", "island"]),
                   ("wild_hatinh_langur", ["central_coast"], ["forest"]), ("wild_snub_monkey", ["north_mountains"], ["forest"]),
                   ("wild_gibbon", ["south_east"], ["forest"]), ("wild_macaque", ["south_east"], ["forest", "coast"])):
    wLife(_n, _w, _r, hours=[5, 19], group=[1, 12])


# --- large mammals ---------------------------------------------------------------------------------------------------
@asset("wild_elephant", "wild", note="Voi châu Á: grey Asian elephant, twin-domed head, small ears, short tusks, 2.75 m")
def wild_elephant(A):
    G = "#7d7975"
    bm = _org_bm()
    _org_ell(bm, 0, 1.68, -0.05, 0.64, 0.70, 1.18)
    _org_ell(bm, 0, 2.12, 0.28, 0.54, 0.45, 0.64)
    _org_ell(bm, 0, 2.20, 1.05, 0.44, 0.48, 0.42)
    for sx in (1, -1):
        _org_ell(bm, sx * 0.16, 2.58, 1.00, 0.20, 0.17, 0.20)
        _org_ell(bm, sx * 0.44, 2.15, 0.85, 0.065, 0.40, 0.34, ry_a=-sx * 0.3)
        for z in (0.70, -0.75):
            _org_tube(bm, [(sx * 0.38, 1.45, z), (sx * 0.38, 0.75, z), (sx * 0.38, 0.06, z)], [0.24, 0.22, 0.24], 10)
    _org_tube(bm, [(0, 1.95, 1.38), (0, 1.50, 1.60), (0, 0.90, 1.62), (0, 0.45, 1.60), (0, 0.32, 1.72)],
              [0.20, 0.17, 0.12, 0.08, 0.06], 10)
    _org_tube(bm, [(0, 1.90, -1.18), (0, 1.40, -1.30), (0, 1.00, -1.28)], [0.055, 0.038, 0.032], 6)

    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=2550, voxel_size=0.042, smooth_iters=4, sculpt_fn=lambda x, y, z: (x, max(0.0, y), z))
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: "#9a948a" if y < 0.12 and z < 1.3 else ("#736f6b" if abs(x) > 0.40 and y > 1.7 else G), rough=0.88)
    for sx in (1, -1):
        wS(A, "#ece4cc", (sx * 0.18, 1.82, 1.35), (sx * 0.20, 1.60, 1.68), 0.055, 8, rough=0.28)
        _org_part(A, sphere(0.028, 5, 4), DARK, M(sx * 0.27, 2.24, 1.33), rough=0.06)  # noqa: F821


wLife("wild_elephant", ["forest", "highland"], ["highlands", "south_east"], group=[1, 8])


@asset("wild_gaur", "wild", note="Bò tót: dark brown gaur, white stockings, dorsal ridge, pale brow, curved horns, 1.85 m")
def wild_gaur(A):
    C, St = "#2a1d16", "#ebe3cc"
    bm = _org_bm()
    _org_ell(bm, 0, 1.22, -0.05, 0.42, 0.46, 1.05)
    _org_ell(bm, 0, 1.56, 0.35, 0.26, 0.32, 0.56)
    _org_ell(bm, 0, 1.02, 1.04, 0.12, 0.22, 0.14)
    _org_tube(bm, [(0, 1.28, 0.85), (0, 1.34, 1.12), (0, 1.15, 1.32)], [0.24, 0.21, 0.15], 10)
    for sx in (1, -1):
        for z in (0.72, -0.78):
            _org_tube(bm, [(sx * 0.25, 1.05, z), (sx * 0.25, 0.52, z), (sx * 0.25, 0.05, z)], [0.13, 0.085, 0.068], 8)
    _org_tube(bm, [(0, 1.45, -1.04), (0, 1.00, -1.15), (0, 0.65, -1.15)], [0.042, 0.032, 0.055], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=2350, smooth_iters=4, sculpt_fn=lambda x, y, z: (x, max(0.0, y), z))

    def coat(x, y, z, nx, ny, nz):
        if y < 0.08:
            return ("#1a1612", 0.42, 0.0)
        if y < 0.52 and abs(x) > 0.14:
            return (St, 0.85, 0.0)
        if z > 1.26 and y < 1.24:
            return ("#6a6860", 0.65, 0.0)
        if z > 1.08 and y > 1.40:
            return ("#b8a978", 0.84, 0.0)
        return (C, 0.86, 0.0)

    _org_emit(A, V, F, ao, vn, coat, rough=0.86)
    for sx in (1, -1):
        wT(A, "#cfc4a0", [(sx * 0.13, 1.52, 1.17), (sx * 0.33, 1.58, 1.15), (sx * 0.36, 1.76, 1.13), (sx * 0.27, 1.86, 1.12)],
           [0.06, 0.05, 0.035, 0.012], 6, rough=0.34)
        wE(A, C, sx * 0.24, 1.42, 1.08, 0.1, 0.05, 0.07, rl=sx * 0.4, rough=0.85)
        _org_part(A, sphere(0.024, 5, 4), "#1a1612", M(sx * 0.13, 1.34, 1.24), rough=0.06)


wLife("wild_gaur", ["forest", "highland"], ["south_east", "highlands"], group=[1, 10])


@asset("wild_saola", "wild", note="Sao la: chocolate-brown forest bovid, long straight parallel horns, white face marks, 0.84 m")
def wild_saola(A):
    C, Wt = "#4a2e1e", "#f0ece2"
    bm = _org_bm()
    _org_ell(bm, 0, 0.66, 0.0, 0.18, 0.21, 0.58)
    _org_tube(bm, [(0, 0.74, 0.46), (0, 0.85, 0.66), (0, 0.88, 0.78), (0, 0.82, 0.90)], [0.105, 0.085, 0.08, 0.05], 10)
    for sx in (1, -1):
        for z in (0.44, -0.44):
            _org_tube(bm, [(sx * 0.10, 0.60, z), (sx * 0.10, 0.26, z + 0.02), (sx * 0.10, 0.03, z)], [0.052, 0.032, 0.026], 8)
    _org_tube(bm, [(0, 0.78, -0.58), (0, 0.62, -0.62)], [0.026, 0.024], 6)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=2100, smooth_iters=3, sculpt_fn=lambda x, y, z: (x, max(0.0, y), z))

    def coat(x, y, z, nx, ny, nz):
        if y < 0.05:
            return ("#1a1410", 0.42, 0.0)
        if z < -0.57:
            return ("#1a1410" if y < 0.66 else (Wt if y < 0.72 else C), 0.86, 0.0)
        if abs(x) < 0.025 and y > 0.83 and z < 0.52:
            return ("#1a1410", 0.86, 0.0)
        if ny < -0.35 and y < 0.58 and abs(x) < 0.13 and z < 0.45:
            return ("#7a5a40", 0.86, 0.0)
        if y < 0.76 and 0.56 < z < 0.68 and abs(x) < 0.09:
            return (Wt, 0.86, 0.0)
        if abs(x) > 0.045 and 0.78 < y < 0.94 and 0.76 < z < 0.90:
            return (Wt, 0.86, 0.0)
        return (C, 0.86, 0.0)

    _org_emit(A, V, F, ao, vn, coat, rough=0.86)
    for sx in (1, -1):
        wS(A, "#2a2420", (sx * 0.035, 0.95, 0.72), (sx * 0.04, 1.27, 0.48), 0.018, 6, rough=0.35)
        wE(A, C, sx * 0.09, 0.93, 0.7, 0.06, 0.03, 0.03, rl=sx * 0.3, rough=0.85)
        _org_part(A, sphere(0.016, 5, 4), "#100c0a", M(sx * 0.07, 0.9, 0.82), rough=0.06)


wLife("wild_saola", ["forest"], ["central_coast"], group=[1, 2])


@asset("wild_otter", "wild", note="Rái cá lông mũi: dark brown otter, white chin and throat, on a riverbank, 1.1 m")
def wild_otter(A):
    C = "#4a3626"
    bm = _org_bm()
    _org_tube(bm, [(0, 0.15, -0.32), (0, 0.17, -0.05), (0, 0.19, 0.20), (0, 0.25, 0.33), (0, 0.29, 0.41)],
              [0.08, 0.105, 0.095, 0.065, 0.06], 10)
    _org_ell(bm, 0, 0.29, 0.40, 0.065, 0.055, 0.08)
    _org_tube(bm, [(0, 0.15, -0.32), (0, 0.08, -0.50), (0.05, 0.03, -0.72)], [0.06, 0.035, 0.014], 8)
    for sx in (1, -1):
        for z in (0.18, -0.20):
            _org_tube(bm, [(sx * 0.06, 0.14, z), (sx * 0.065, 0.02, z + 0.02)], [0.032, 0.025], 6)
            _org_ell(bm, sx * 0.065, 0.015, z + 0.045, 0.032, 0.015, 0.042)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1850, smooth_iters=3, sculpt_fn=lambda x, y, z: (x, max(0.0, y), z))
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: "#efe8dc" if z > 0.30 and y < 0.26 else ("#3a2a1e" if z > 0.45 else C), rough=0.45)
    for sx in (1, -1):
        _org_part(A, sphere(0.015, 4, 3), C, M(sx * 0.055, 0.33, 0.36), rough=0.5)
    wEyes(A, 0.035, 0.31, 0.45, 0.009)


wLife("wild_otter", ["river", "wetland", "forest"], ["mekong"], hours=[17, 7], group=[1, 4])


# --- everyday birds and fish (not wildlife.json species) ------------------------------------------------------------
@asset("wild_heron", "wild", note="Diệc xám: grey heron standing, white neck, black eye stripe and plume, 0.95 m")
def wild_heron(A):
    G, Wt, K = "#8e9498", "#f0f0ea", "#1e1e20"
    wLegs(A, "#a8924a", 0.42, 0.045, r=0.012, toe=0.08)
    _w_bird_body(
        A, y0=0.56, rx=0.12, ry=0.12, rz=0.22, pitch=0.48,
        neck_pts=[(0, 0.62, 0.12), (0, 0.72, 0.20), (0, 0.80, 0.16), (0, 0.88, 0.20)],
        neck_r=[0.046, 0.035, 0.032, 0.032], head_pos=(0, 0.92, 0.23), head_r=0.042, tail_len=0.10,
        wing_col=G, body_col=G, target_tris=1550,
        neck_coat=lambda x, y, z, nx, ny, nz: K if z < -0.15 else (Wt if y > 0.64 else None),
    )
    for sx in (1, -1):
        wT(A, K, [(sx * 0.025, 0.93, 0.25), (sx * 0.025, 0.95, 0.19), (sx * 0.01, 0.93, 0.08)], [0.01, 0.012, 0.006], 4)
    wS(A, "#e0b030", (0, 0.92, 0.27), (0, 0.90, 0.42), 0.017, 6, rough=0.36)
    wEyes(A, 0.03, 0.935, 0.26, 0.0075, "#e8d040")


wLife("wild_heron", ["wetland", "field", "river"], None, group=[1, 3])


@asset("wild_stork", "wild", note="Cò nhạn (Asian openbill): grey-white stork, black wings/tail, gaping bill, 0.85 m")
def wild_stork(A):
    Wt, K = "#e6e4dc", "#1c1c1e"
    wLegs(A, "#c99a92", 0.38, 0.05, r=0.013, toe=0.08)
    _w_bird_body(
        A, y0=0.53, rx=0.13, ry=0.13, rz=0.24, pitch=0.25,
        neck_pts=[(0, 0.60, 0.17), (0, 0.72, 0.21), (0, 0.78, 0.24)],
        neck_r=[0.056, 0.045, 0.042], head_pos=(0, 0.80, 0.27), head_r=0.048, tail_len=0.10,
        wing_col=K, body_col=Wt, target_tris=1500,
        neck_coat=lambda x, y, z, nx, ny, nz: K if z < -0.18 else None,
    )
    wS(A, "#8a8470", (0, 0.81, 0.31), (0, 0.76, 0.50), 0.022, 6, rough=0.38)
    wS(A, "#7a7462", (0, 0.78, 0.31), (0, 0.745, 0.49), 0.016, 6, rough=0.38)
    wEyes(A, 0.035, 0.815, 0.29, 0.0085)


wLife("wild_stork", ["wetland", "field"], ["mekong", "south_east"], group=[1, 20])


def w_cattle_egret(A, feed=False, tris=500):
    Wt = "#f8f7f2"
    p = 0.50 if feed else 0.15
    wLegs(A, "#4a4a3a", 0.20, 0.03, r=0.008, toe=0.05)
    hy, hz = (0.25, 0.20) if feed else (0.42, 0.13)
    _w_bird_body(
        A, y0=0.28, rx=0.08, ry=0.08, rz=0.15, pitch=p,
        neck_pts=[(0, 0.32, 0.09), (0, hy - 0.02, hz)],
        neck_r=[0.038, 0.028], head_pos=(0, hy, hz + 0.01), head_r=0.035, tail_len=0.06,
        wing_col=Wt, body_col=Wt, target_tris=tris,
        neck_coat=lambda x, y, z, nx, ny, nz: "#eed8a0" if y > hy + 0.01 else ("#e8c890" if y > 0.31 and abs(z) < 0.07 else None),
    )
    a = 0.9 if feed else 0.1
    wS(A, "#e8c030", (0, hy, hz + 0.04), (0, hy - sin(a) * 0.07, hz + 0.04 + cos(a) * 0.07), 0.012, 5, rough=0.36)
    wEyes(A, 0.022, hy + 0.008, hz + 0.03, 0.006)


@asset("wild_egret_flock", "wild", note="Đàn cò: 6 white cattle egrets standing and feeding")
def wild_egret_flock(A):
    st, fd = wSub(w_cattle_egret, False, 300), wSub(w_cattle_egret, True, 300)
    for b, x, z, yaw in ((st, -0.5, 0.1, 0.3), (fd, -0.1, 0.35, -0.5), (st, 0.3, -0.2, 0.9), (fd, 0.6, 0.2, 2.0),
                         (fd, -0.3, -0.35, 1.4), (st, 0.15, 0.1, -1.2)):
        wPlace(A, b, x, 0.0, z, yaw)


wLife("wild_egret_flock", ["field", "wetland"], None, group=[1, 4])


def w_flyer(A, span, body, under, wing_poly, tail_poly, face=None, tris=420):
    s = span / 0.33
    bm = _org_bm()
    _org_ell(bm, 0, 0, 0, 0.012 * s, 0.012 * s, 0.045 * s)
    if face:
        _org_ell(bm, 0, 0, 0.04 * s, 0.009 * s, 0.009 * s, 0.012 * s)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=tris, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: face if (face and z > 0.032 * s) else (under if ny < -0.2 else body), rough=0.80)
    for sx in (1, -1):
        _org_part(A, prism([(sx * x * s, z * s) for x, z in wing_poly], 0.003 * s, -0.0015 * s), body, M(0, 0, 0, 0, 0, sx * 0.15), rough=0.82)
    _org_part(A, prism([(x * s, z * s) for x, z in tail_poly], 0.002 * s, -0.001 * s), body, rough=0.82)


def w_swallow(A, tris=420):
    w_flyer(A, 0.33, "#1f2c4a", "#e8d8b8", [(0.008, 0.02), (0.09, 0.01), (0.165, -0.03), (0.08, -0.025), (0.008, -0.015)],
            [(-0.012, -0.04), (0.012, -0.04), (0.025, -0.11), (0.008, -0.06), (0, -0.065), (-0.008, -0.06), (-0.025, -0.11)],
            face="#b8582e", tris=tris)


def w_swift(A, tris=380):
    w_flyer(A, 0.3, "#2e2a26", "#4a4440", [(0.006, 0.015), (0.08, 0.02), (0.15, -0.01), (0.16, -0.025), (0.08, -0.005), (0.006, -0.012)],
            [(-0.01, -0.035), (0.01, -0.035), (0.014, -0.06), (0, -0.05), (-0.014, -0.06)], tris=tris)


def w_flight_flock(A, bird, n, seed):
    b, rnd = wSub(bird), _wrand.Random(seed)
    for k in range(n):
        a = k * 2.4 + rnd.uniform(-0.3, 0.3)
        wPlace(A, b, sin(a) * rnd.uniform(0.4, 1.6), rnd.uniform(2.0, 4.0), cos(a) * rnd.uniform(0.4, 1.4), rnd.uniform(-0.6, 0.6),
               pitch=rnd.uniform(-0.15, 0.15), roll=rnd.uniform(-0.5, 0.5))


@asset("wild_swallow_flock", "wild", ground=False, note="Đàn chim én: 6 barn swallows in flight at 2-4 m")
def wild_swallow_flock(A):
    w_flight_flock(A, w_swallow, 6, 3)


@asset("wild_swift_flock", "wild", ground=False, note="Đàn chim yến: 7 swiftlets in flight at 2-4 m, scythe wings")
def wild_swift_flock(A):
    w_flight_flock(A, w_swift, 7, 5)


wLife("wild_swallow_flock", ["field", "village", "wetland", "river"], None, [9, 10, 11, 12, 1, 2, 3, 4], group=[1, 3], hours=[6, 18])
wLife("wild_swift_flock", ["coast", "town", "island"], ["central_coast", "south_east", "mekong"], group=[1, 3], hours=[5, 19])


@asset("wild_kite", "wild", ground=False, note="Diều hâu (black kite) soaring at ~6 m, brown, wings spread 1.45 m, forked tail")
def wild_kite(A):
    B, Y = "#5a4232", 6.0
    bm = _org_bm()
    _org_ell(bm, 0, Y, 0, 0.06, 0.06, 0.20)
    _org_ell(bm, 0, Y + 0.01, 0.20, 0.045, 0.045, 0.05)
    V, F, ao, vn = _org_sculpt_bake(bm, target_tris=1650, smooth_iters=3)
    _org_emit(A, V, F, ao, vn, lambda x, y, z, nx, ny, nz: "#8a7058" if z > 0.16 else B, rough=0.84)
    wS(A, "#2a2420", (0, Y, 0.24), (0, Y - 0.02, 0.29), 0.015, 5, rough=0.35)
    for sx in (1, -1):
        m = M(0, Y, 0, 0, 0, sx * 0.08)
        _org_part(A, prism([(sx * 0.04, 0.08), (sx * 0.45, 0.06), (sx * 0.72, -0.02), (sx * 0.7, -0.12), (sx * 0.4, -0.12), (sx * 0.04, -0.08)],
                           0.02, -0.01), B, m, rough=0.84)
        _org_part(A, prism([(sx * 0.3, -0.04), (sx * 0.5, -0.03), (sx * 0.5, -0.08), (sx * 0.3, -0.08)], 0.022, -0.011), "#9a8468", m, rough=0.84)
    _org_part(A, prism([(-0.04, -0.17), (0.04, -0.17), (0.09, -0.42), (0, -0.37), (-0.09, -0.42)], 0.015, -0.0075), B, M(0, Y, 0), rough=0.84)


wLife("wild_kite", ["field", "coast", "wetland", "town"], None, [10, 11, 12, 1, 2, 3, 4], group=[1, 2], hours=[7, 17])


@asset("wild_reef_fish", "wild", note="Đàn cá rạn san hô: 9 colourful reef fish at y≈0.3 (clear water), ~1 m across")
def wild_reef_fish(A):
    kinds = [
        wSub(w_fish, 0.1, "#2f6fd0", "#4a8ae0", "#f0d040", None, None, 1.2, 260),
        wSub(w_fish, 0.15, "#f2d23a", "#f6e27a", "#1c1c1c", None, ("#1c1c1c",), 1.9, 260),
        wSub(w_fish, 0.09, "#e8742a", "#f08a3a", "#1c1c1c", None, ("#ffffff", "#ffffff"), 1.3, 260),
    ]
    rnd = _wrand.Random(11)
    for k in range(9):
        a = k * 2.2
        wPlace(A, kinds[k % 3], sin(a) * rnd.uniform(0.15, 0.5), 0.3 + rnd.uniform(-0.08, 0.1), cos(a) * rnd.uniform(0.15, 0.45),
               rnd.uniform(-0.5, 0.5) + (pi if k % 4 == 0 else 0))
    rnd2 = _wrand.Random(2)
    for x, z, c in ((-0.35, -0.2, "#d86a7a"), (0.3, 0.15, "#e0b070"), (0.05, -0.4, "#a86ab0")):
        for j in range(4):
            wS(A, c, (x, 0, z), (x + rnd2.uniform(-0.08, 0.08), rnd2.uniform(0.1, 0.18), z + rnd2.uniform(-0.08, 0.08)), 0.03, 5, rough=0.85)


wLife("wild_reef_fish", ["sea", "island", "coast"], ["central_coast", "south_east", "mekong"], group=[1, 2])


@asset("wild_fish_river", "wild", ground=False, note="Cá sông: 3 larger river fish (carp / pangasius-like, 0.4-0.6 m) at y≈0.2")
def wild_fish_river(A):
    carp = wSub(w_fish, 0.45, "#7a6a3a", "#c8b47a", "#9a6a3a", None, None, 1.3, 620)
    tra = wSub(w_fish, 0.6, "#5a6670", "#c8ccd0", "#6a7078", None, None, 0.9, 680)
    for b, x, z, yaw in ((tra, -0.2, 0.0, 0.2), (carp, 0.3, 0.35, -0.3), (carp, 0.25, -0.35, 0.1)):
        wPlace(A, b, x, 0.2, z, yaw)


wLife("wild_fish_river", ["river", "wetland"], ["mekong", "red_river", "south_east"], group=[1, 2])


# self-check: every wildlife.json species has its model and LIFE row
_wnames = {n for _, n, p, _ in REG if p == "wild"}  # noqa: F821
assert {f"wild_{k}" for k in _WSP} <= _wnames, sorted({f"wild_{k}" for k in _WSP} - _wnames)
assert all(LIFE[n]["sticker"] is None or LIFE[n]["sticker"][0] == "w" for n in _wnames if n in LIFE)  # noqa: F821
assert _wnames <= set(LIFE), sorted(_wnames - set(LIFE))  # noqa: F821
