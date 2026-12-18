"""Structured 3D tailored garment, footwear, utility belt, and accessory builders for tools/blender/chars.py.

Reuses humans.Dresser & vnkit_lib primitives to give Vietnamese societal uniforms and everyday wear real
3D silhouette depth: straight-draped trousers (never vacuum-sealed to calves), layered open coats/blazers/overshirts
with real chest lapels over inner shirts/ties/scrubs, 3D cargo pockets, reflective stripes, aprons, utility belts,
and thick-soled footwear.
"""
from math import atan2, cos, pi, radians, sin

import numpy as np

import humans as HU
from vnkit_lib import box, cyl, sphere, sweep, xf

W = "#ffffff"
SK = HU.skeleton()
REST = {b: np.array(p, dtype=float) for b, p in SK["rest"].items()}
ANKLE = SK["ankle"]
GRIP = 0.075
_HELPERS = {}


def bind_helpers(**kw):
    """Register chars.py cloth/drape/sandal helpers without creating a circular module import."""
    _HELPERS.update(kw)


def P(part, m):
    """Transform a vnkit_lib (V, F) primitive by 4x4 matrix m."""
    V, F = xf(part, m)
    return [tuple(v) for v in V], F


def two_sided(V, F, N=None, back=0.003):
    """Turn a single-sided garment sheet into a clean manifold double-sided shell."""
    V = np.asarray(V, float)
    if N is None:
        N = HU.vnormals(V, F)
    n = len(V)
    return np.vstack([V, V - N * back]), list(F) + [tuple(i + n for i in reversed(f)) for f in F]


def bevel(part, off=0.004, seg=2, min_angle=32, profile=0.85):
    """Bevel sharp feature edges in bmesh (seg=1 for compact micro-parts, seg>=2 for smooth hero gear)."""
    import bmesh
    V, F = part
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in V]
    for f in F:
        bm.faces.new([vs[i] for i in f])
    bm.normal_update()
    lim = radians(min_angle)
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= lim]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=off, segments=max(1, seg), profile=profile, affect="EDGES", clamp_overlap=True)
    bm.verts.index_update()
    V2 = [tuple(v.co) for v in bm.verts]
    F2 = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V2, F2


def _m(tx=0.0, ty=0.0, tz=0.0, rx=0.0, ry=0.0, rz=0.0, sx=1.0, sy=1.0, sz=1.0):
    from mathutils import Euler, Matrix
    rot = Euler((rx, ry, rz), "XYZ").to_matrix().to_4x4()
    scl = Matrix.Diagonal((sx, sy, sz, 1.0))
    return Matrix.Translation((tx, ty, tz)) @ rot @ scl


def trunk_pts(D, piece_names=("top",), all_pieces=False):
    """Surface vertices & outward normals for torso garments (excluding far sleeves)."""
    if all_pieces:
        vs, ns = [], []
        for p in D.pieces:
            if p.name in piece_names:
                mask = (D.arm[p.src] < 0.55) if p.src is not None else np.ones(len(p.V), bool)
                if mask.any():
                    vs.append(p.V[mask])
                    ns.append(HU.vnormals(p.V, p.F)[mask])
        if vs:
            return np.vstack(vs), np.vstack(ns)
    for nm in reversed(piece_names):
        p = next((q for q in reversed(D.pieces) if q.name == nm), None)
        if p is not None:
            mask = (D.arm[p.src] < 0.55) if p.src is not None else np.ones(len(p.V), bool)
            return p.V[mask], HU.vnormals(p.V, p.F)[mask]
    b = D.B.body[D.arm[D.B.body] < 0.55]
    return D.V[b], D.N[b]


def _front_bvh(D, piece_names=("top",), arm_limit=0.55, z_cut=None):
    """Front-facing BVHTree aggregated across all torso pieces matching `piece_names`."""
    try:
        from mathutils import Vector
        from mathutils.bvhtree import BVHTree
    except ImportError:
        return None
    z0 = (D.neck_z - 0.015) if z_cut is None else z_cut
    verts, polys = [], []
    off = 0
    for p in D.pieces:
        if p.name not in piece_names or len(p.V) == 0:
            continue
        m = p.V[:, 2] > z0
        if arm_limit is not None and p.src is not None:
            m &= (D.arm[p.src] < arm_limit)
        ps = [[int(vi) + off for vi in t] for t in p.F if all(m[vi] for vi in t)]
        if ps:
            verts.extend(Vector(v) for v in p.V)
            polys.extend(ps)
            off += len(p.V)
    return BVHTree.FromPolygons(verts, polys) if polys else None


def lift_front_clear(V, bvh, min_gap=0.003, z_min=None, y_max=None):
    """Push front-chest vertices strictly forward (+Z) past any raycast hit on `bvh`."""
    arr = np.asarray(V, dtype=float).copy()
    if bvh is None or len(arr) == 0:
        return arr
    from mathutils import Vector
    z_lim = -1e9 if z_min is None else z_min
    y_lim = 1e9 if y_max is None else y_max
    for i, v in enumerate(arr):
        if v[2] <= z_lim or v[1] > y_lim:
            continue
        hit, _, _, _ = bvh.ray_cast(Vector((float(v[0]), float(v[1]), 0.5)), Vector((0.0, 0.0, -1.0)), 1.0)
        if hit is not None and arr[i, 2] < float(hit.z) + min_gap:
            arr[i, 2] = float(hit.z) + min_gap
    return arr


def lift_front_clear_piece(D, piece_names, over=("collar", "lapel", "piping", "top"), min_gap=0.0036):
    """Ensure named finished pieces sit strictly proud (+Z) of all underlying front garments."""
    bvh = _front_bvh(D, over)
    if bvh is None:
        return
    names = {piece_names} if isinstance(piece_names, str) else set(piece_names)
    for p in D.pieces:
        if p.name in names and len(p.V):
            p.V = lift_front_clear(p.V, bvh, min_gap=min_gap, z_min=D.neck_z + 0.012)


def snap_front_over(D, pts, offset=0.005, piece_names=("collar", "lapel", "piping", "top"), z_min=None):
    """Snap front spline points onto the outermost hit across `piece_names` (+Z raycast + side/back fallback)."""
    pts_arr = np.asarray(pts, dtype=float)
    out = snap_on_trunk(D, pts_arr, offset=offset, piece_names=piece_names, clamp_z_front=True, all_pieces=True)
    bvh = _front_bvh(D, piece_names)
    if bvh is not None:
        from mathutils import Vector
        z_lim = (D.neck_z + 0.01) if z_min is None else z_min
        for i, p in enumerate(pts_arr):
            if p[2] <= z_lim:
                # Preserve back-of-neck contour cleanly outside collar/top
                Vt_b, Nt_b = trunk_pts(D, piece_names, all_pieces=True)
                j = int(np.argmin(((Vt_b - p) ** 2).sum(1)))
                nrm = Nt_b[j] / max(np.linalg.norm(Nt_b[j]), 1e-6)
                out[i] = Vt_b[j] + nrm * offset
                continue
            hit, hn, _, _ = bvh.ray_cast(Vector((float(p[0]), float(p[1]), 0.5)), Vector((0.0, 0.0, -1.0)), 1.0)
            if hit is not None:
                nz = max(float(hn.z) if hn is not None else 1.0, 0.55)
                out[i] = np.array([float(p[0]), float(p[1]), float(hit.z) + offset / max(nz, 0.72)], dtype=float)
    return out


def _trunk_bvh(D, piece_names=("top",), arm_limit=0.55, all_pieces=False):
    """Build a BVHTree over non-arm torso polygons of `piece_names` for exact smooth triangle-surface snapping."""
    try:
        from mathutils import Vector
        from mathutils.bvhtree import BVHTree
    except ImportError:
        return None
    verts, faces = [], []
    picked = []
    if all_pieces:
        wanted = set(piece_names)
        picked = [q for q in D.pieces if q.name in wanted and len(q.V) and len(q.F)]
    else:
        for nm in reversed(piece_names):
            p = next((q for q in reversed(D.pieces) if q.name == nm and len(q.V) and len(q.F)), None)
            if p is not None:
                picked = [p]
                break
    for p in picked:
        mask = (D.arm[p.src] < arm_limit) if p.src is not None else np.ones(len(p.V), bool)
        v_off = len(verts)
        verts.extend(Vector(tuple(v)) for v in p.V)
        for f in p.F:
            if all(mask[vi] for vi in f):
                faces.append(tuple(v_off + int(vi) for vi in f))
    if not faces and picked:
        for p in picked:
            v_off = len(verts)
            verts.extend(Vector(tuple(v)) for v in p.V)
            for f in p.F:
                faces.append(tuple(v_off + int(vi) for vi in f))
    return BVHTree.FromPolygons(verts, faces) if faces else None


def snap_on_trunk(D, pts, offset=0.004, piece_names=("top",), clamp_z_front=False, all_pieces=False):
    """Project (N, 3) points onto nearest torso garment surface + outward normal offset."""
    Vt, Nt = trunk_pts(D, piece_names, all_pieces=all_pieces)
    pts = np.asarray(pts, dtype=float)
    out = np.empty_like(pts)
    front_m = Vt[:, 2] > D.neck_z
    bvh_surf = None if clamp_z_front else _trunk_bvh(D, piece_names, all_pieces=all_pieces)
    bvh_front = _front_bvh(D, piece_names) if clamp_z_front else None
    for i, p in enumerate(pts):
        if clamp_z_front and front_m.any():
            if bvh_front is not None:
                from mathutils import Vector
                hit, hn, _, _ = bvh_front.ray_cast(Vector((float(p[0]), float(p[1]), 0.5)), Vector((0.0, 0.0, -1.0)), 1.0)
                if hit is not None:
                    n_arr = np.array([float(hn.x), float(hn.y), float(hn.z)], dtype=float)
                    if n_arr[2] < 0.0:
                        n_arr = -n_arr
                    n_len = float(np.linalg.norm(n_arr))
                    n_arr = (n_arr / n_len) if n_len > 1e-6 else np.array([0.0, 0.0, 1.0])
                    out[i] = np.array([float(hit.x), float(hit.y), float(hit.z)], dtype=float) + n_arr * offset
                    continue
            cand, cand_n = Vt[front_m], Nt[front_m]
            d2 = (cand[:, 0] - p[0]) ** 2 + (cand[:, 1] - p[1]) ** 2
            top4 = np.argsort(d2)[:min(4, len(cand))]
            w = 1.0 / np.maximum(np.sqrt(d2[top4]), 1e-4)
            w /= w.sum()
            surf = (cand[top4] * w[:, None]).sum(0)
            nrm = (cand_n[top4] * w[:, None]).sum(0)
            nrm /= max(np.linalg.norm(nrm), 1e-6)
            out[i] = np.array([p[0], p[1], surf[2]]) + nrm * offset
        elif bvh_surf is not None:
            from mathutils import Vector
            loc, hn, _, _ = bvh_surf.find_nearest(Vector((float(p[0]), float(p[1]), float(p[2]))))
            if loc is not None:
                loc_arr = np.array([float(loc.x), float(loc.y), float(loc.z)], dtype=float)
                nrm = np.array([float(hn.x), float(hn.y), float(hn.z)], dtype=float)
                j = int(np.argmin(((Vt - loc_arr) ** 2).sum(1)))
                if float(np.dot(nrm, Nt[j])) < 0.0:
                    nrm = -nrm
                nrm /= max(float(np.linalg.norm(nrm)), 1e-6)
                out[i] = loc_arr + nrm * offset
                continue
            j = int(np.argmin(((Vt - p) ** 2).sum(1)))
            nrm = Nt[j] / max(np.linalg.norm(Nt[j]), 1e-6)
            out[i] = Vt[j] + nrm * offset
        else:
            j = int(np.argmin(((Vt - p) ** 2).sum(1)))
            nrm = Nt[j] / max(np.linalg.norm(Nt[j]), 1e-6)
            out[i] = Vt[j] + nrm * offset
    return out


def neck_loop(D, piece_name="top", lift=0.0, out=0.004, bins=28):
    """Smooth loop around the neckline edge of a torso garment."""
    p = next(q for q in reversed(D.pieces) if q.name == piece_name)
    ring = HU.border_rings(len(p.V), p.F, 1)
    E = p.V[(ring == 0) & (p.V[:, 1] > D.y["shoulder"] - 0.045)]
    if len(E) < 4:
        E = p.V[p.V[:, 1] > D.y["shoulder"] - 0.055]
    ang = np.arctan2(E[:, 0], E[:, 2] - D.neck_z)
    k = ((ang + pi) / (2 * pi) * bins).astype(int) % bins
    pts = np.full((bins, 3), np.nan)
    for b in range(bins):
        if (k == b).any():
            pts[b] = E[k == b].mean(0)
    ok = ~np.isnan(pts[:, 0])
    for c in range(3):
        idx = np.arange(bins)
        pts[:, c] = np.interp(idx, idx[ok], pts[ok, c], period=bins)
    for _ in range(3):
        pts = (np.roll(pts, 1, 0) + 2 * pts + np.roll(pts, -1, 0)) / 4
    ctr = np.array([0.0, pts[:, 1].mean(), D.neck_z])
    d = pts - ctr
    d[:, 1] = 0
    pts = pts + d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9) * out + [0, lift, 0]
    return pts


def _add_thigh_pocket(D, col, side_x, y_mid, z_off=0.0, tint=2, fab="khaki"):
    """Add a thigh-conformed 3D beveled cargo pocket with box pleat, angled overhanging flap & snap stud."""
    tr_p = next((p for p in reversed(D.pieces) if p.name == "trousers"), None)
    if tr_p is None:
        return
    V_t = tr_p.V
    N_t = HU.vnormals(V_t, tr_p.F)
    m = (np.abs(V_t[:, 1] - y_mid) < 0.055) & (V_t[:, 0] * side_x > 0.04)
    if not m.any():
        return
    band = V_t[m]
    nband = N_t[m]
    k = int(np.argmax(np.abs(band[:, 0])))
    pt = band[k]
    w_pt = tr_p.W[np.nonzero(m)[0][k]]
    # Local outer-thigh surface frame so pocket tilts cleanly with thigh taper
    near_m = ((band[:, 0] - pt[0]) ** 2 + (band[:, 1] - y_mid) ** 2 + (band[:, 2] - pt[2]) ** 2) < 0.045 ** 2
    out_d = nband[near_m].mean(0) if near_m.any() else nband[k]
    out_d[1] = np.clip(out_d[1], -0.15, 0.15)
    out_d /= max(np.linalg.norm(out_d), 1e-6)
    # Estimate leg axis slope from upper vs lower outer thigh vertices
    up_pts = band[band[:, 1] > y_mid + 0.018]
    dn_pts = band[band[:, 1] < y_mid - 0.018]
    if len(up_pts) and len(dn_pts):
        up_d = up_pts[np.argmax(np.abs(up_pts[:, 0]))] - dn_pts[np.argmax(np.abs(dn_pts[:, 0]))]
        up_d -= out_d * float(np.dot(up_d, out_d))
        up_d /= max(np.linalg.norm(up_d), 1e-6)
    else:
        up_d = np.array([0.0, 1.0, 0.0])
    fwd_d = np.cross(up_d, out_d)
    fwd_d /= max(np.linalg.norm(fwd_d), 1e-6)
    if fwd_d[2] < 0:
        fwd_d = -fwd_d

    def place_loc(local_pts, ctr):
        arr = np.asarray(local_pts, dtype=float)
        return [tuple(ctr + out_d * p[0] + up_d * p[1] + fwd_d * p[2]) for p in arr]

    ctr = np.array([pt[0], y_mid, pt[2] + z_off]) + out_d * 0.0045
    W_fn = lambda V_: np.tile(w_pt, (len(V_), 1))
    # Main pocket pouch + subtle center vertical box-pleat ridge
    Vp_l, Fp = xf(bevel(box(0.014, 0.098, 0.080), 0.003, 1), _m(0.003, -0.006, 0.0))
    Vp = place_loc(Vp_l, ctr)
    D.add_mesh("pocket", Vp, Fp, col, W_fn(Vp), tint=tint, fab=fab, ratio=1.0)
    Vpl_l, Fpl = xf(bevel(box(0.006, 0.092, 0.014), 0.0015, 1), _m(0.009, -0.008, 0.0))
    Vpl = place_loc(Vpl_l, ctr)
    D.add_mesh("pocket", Vpl, Fpl, col, W_fn(Vpl), tint=tint, fab=fab, ratio=1.0)
    # Dark seam shadow lip directly under flap edge + crisp overhanging beveled flap + snap stud
    Vs_l, Fs = xf(box(0.015, 0.004, 0.082), _m(0.0045, 0.025, 0.0))
    Vs = place_loc(Vs_l, ctr)
    D.add_mesh("pocket", Vs, Fs, "#1c1e22", W_fn(Vs), tint=0, fab=fab, ratio=1.0)
    Vf_l, Ff = xf(bevel(box(0.016, 0.032, 0.086), 0.0028, 1), _m(0.0065, 0.038, 0.0))
    # Taper bottom corners slightly inward for a tailored cargo flap profile
    Vf_arr = np.asarray(Vf_l, dtype=float)
    bot_f = Vf_arr[:, 1] < 0.032
    Vf_arr[bot_f, 2] *= 0.92
    Vf = place_loc(Vf_arr, ctr)
    D.add_mesh("pocket_flap", Vf, Ff, col, W_fn(Vf), tint=tint, fab=fab, ratio=1.0)
    Vb_l, Fb = xf(cyl(0.0048, 0.0048, 0.004, 8), _m(0.0145, 0.031, 0.0, 0.0, 0.0, pi / 2))
    Vb = place_loc(Vb_l, ctr)
    D.add_mesh("pocket_btn", Vb, Fb, "#c8c4b8", W_fn(Vb), mat=0)


def _add_knee_patch(D, col, side_x, y_k, fab="canvas"):
    """Add reinforced padded knee guard panel on workwear/turnout trousers."""
    tr_p = next((p for p in reversed(D.pieces) if p.name == "trousers"), None)
    if tr_p is None:
        return
    V_t = tr_p.V
    m = (np.abs(V_t[:, 1] - y_k) < 0.055) & (V_t[:, 0] * side_x > 0.02) & (V_t[:, 2] > 0.02)
    if not m.any():
        return
    band = V_t[m]
    pt = band.mean(0)
    z_f = float(band[:, 2].max()) + 0.003
    w_pt = tr_p.W[np.nonzero(m)[0][int(np.argmax(band[:, 2]))]]
    Vp, Fp = P(bevel(box(0.072, 0.095, 0.014), 0.003, 1), _m(pt[0], y_k, z_f))
    D.add_mesh("knee_pad", Vp, Fp, col, np.tile(w_pt, (len(Vp), 1)), fab=fab, ratio=1.0)


def _add_leg_band(D, col, y_band, h=0.028, fab="plastic", tint=0):
    """Wrap crisp 3D shin/calf reflective strip around both trouser legs."""
    tr_p = next((p for p in reversed(D.pieces) if p.name == "trousers"), None)
    if tr_p is None:
        return
    V_t = tr_p.V
    for sx in (1, -1):
        sl = V_t[(np.abs(V_t[:, 1] - y_band) < 0.028) & (V_t[:, 0] * sx > 0.01)]
        if len(sl) < 6:
            continue
        cx, cz = float(sl[:, 0].mean()), float(sl[:, 2].mean())
        V_b, F_b = [], []
        n_s = 14
        for i in range(n_s):
            a = 2 * pi * i / n_s
            da = np.abs((np.arctan2(sl[:, 0] - cx, sl[:, 2] - cz) - a + pi) % (2 * pi) - pi)
            near = da < 0.35
            r = (float(np.hypot(sl[near, 0] - cx, sl[near, 2] - cz).max()) if near.any() else float(np.hypot(sl[:, 0] - cx, sl[:, 2] - cz).mean())) + 0.0045
            V_b.extend([(cx + r * sin(a), y_band - h * 0.5, cz + r * cos(a)),
                        (cx + r * sin(a), y_band + h * 0.5, cz + r * cos(a))])
        for i in range(n_s):
            i2 = (i + 1) % n_s
            F_b.append((2 * i, 2 * i2, 2 * i2 + 1, 2 * i + 1))
        V_b, F_b = two_sided(V_b, F_b, back=0.002)
        D.add_mesh("band", V_b, F_b, col, D.nearest_w(V_b), tint=tint, fab=fab, ratio=1.0)


def trousers_tailored(D, style="straight", tint=2, col=W, fab="khaki", off=None, loose=False, ratio=0.40,
                      cargo_pockets=False, knee_pads=False, knee_col="#23252a", leg_stripes=None, waist=None):
    """Build tailored trousers with true straight/wide/cargo/rolled/cuffed/checked/shorts 3D leg drape."""
    cuff = None
    if style == "shorts":
        cuff = D.y["knee"] + 0.055
    elif style == "rolled":
        cuff = D.y["knee"] - 0.14
    elif style == "cuffed":
        cuff = ANKLE + 0.068
    straight = style in ("straight", "cargo", "checked", "cuffed")
    if style == "wide":
        loose = True
    eff_off = off if off is not None else (0.014 if (loose or style == "cargo") else 0.0115)
    eff_flare = 0.028 if loose else (0.010 if style == "cargo" else 0.0)
    cuff_mesh = (cuff - 0.012) if style in ("rolled", "cuffed") else cuff
    D.garment(
        "trousers",
        D.bottom(waist or D.y["waist"] - 0.01, cuff_mesh or (ANKLE + 0.056)),
        col,
        tint=tint,
        off=eff_off,
        flare=eff_flare,
        ratio=ratio,
        smooth=8 if (loose or style == "cargo") else 5,
        fab=fab,
        straight_leg=straight,
    )
    tr_p = next((p for p in reversed(D.pieces) if p.name == "trousers"), None)
    if tr_p is not None and style == "checked":
        # Chef black-and-white houndstooth/checkered trouser pattern baked softly onto trouser color
        gx = np.floor(tr_p.V[:, 0] * 48.0).astype(int)
        gy = np.floor(tr_p.V[:, 1] * 48.0).astype(int)
        gz = np.floor(tr_p.V[:, 2] * 48.0).astype(int)
        chk = np.where((gx + gy + gz) % 2 == 0, 1.0, 0.56)
        tr_p.C *= chk[:, None]
    if style in ("rolled", "cuffed") and tr_p is not None:
        # Turned-up hem roll cuff ring around calves or ankles
        y_r = cuff or (D.y["knee"] - 0.14)
        _add_leg_band(D, col, y_r + (0.012 if style == "cuffed" else 0.015), h=(0.024 if style == "cuffed" else 0.030), fab=fab, tint=tint)
    if cargo_pockets:
        ym = 0.5 * (D.y["hip"] + D.y["knee"]) + 0.02
        for sx in (1, -1):
            _add_thigh_pocket(D, col, sx, ym, tint=tint, fab=fab)
    if knee_pads:
        for sx in (1, -1):
            _add_knee_patch(D, knee_col, sx, D.y["knee"])
    for ys, sc in (leg_stripes or ()):
        _add_leg_band(D, sc, ys, h=0.028, fab="plastic", tint=0)


def shirt_open(D, inner_col=W, outer_col=W, inner_tint=0, outer_tint=1, outer_fab="cotton",
               sleeve="long", slit_w=0.048, y_open_bot=None, tie_col=None,
               collar_col=None, lapel_col=None, lapel_trim=None, skirt_len=0.0,
               double_breasted=False, waistcoat=False, neck=0.012, front_drop=0.115):
    """Real layered open outerwear (suit blazer, medical coat, overshirt, waistcoat) over a separate inner shirt/tee."""
    hem_in = D.y["waist"] - 0.060
    # 1. Inner shirt/tee/scrubs covering trunk cleanly
    inner_sl = (D.y["wrist"] + 0.025) if waistcoat else 9.0
    in_neck = 0.014 if (waistcoat or tie_col) else 0.036
    in_fdrop = 0.045 if (waistcoat or tie_col) else 0.085
    D.garment("inner_top", D.top(hem_in, inner_sl, in_neck, in_fdrop), inner_col, tint=inner_tint,
              off=(0.0108 if waistcoat else 0.0105), cover=True, ratio=0.72, smooth=3, cloth_sim=False,
              solidify=0.0014, fab="cotton")
    in_p = next((p for p in reversed(D.pieces) if p.name == "inner_top"), None)
    if waistcoat and in_p is not None and in_p.src is not None:
        # Tuck inner blouse shoulder cap cleanly inward under sleeveless waistcoat armholes
        sh_in = (D.arm[in_p.src] > 0.20) & (D.arm[in_p.src] < 0.65) & (in_p.V[:, 1] > D.y["waist"] + 0.06)
        if sh_in.any():
            in_p.V[sh_in] -= D.N[in_p.src][sh_in] * 0.0060
    # 2. Inner dress tie & folded inner shirt collar when wearing blazer or waistcoat
    if tie_col:
        yt, yb = D.y["neck"] - 0.045, D.y["waist"] + 0.03
        t_pts = snap_on_trunk(D, [(0.0, y, D.neck_z + 0.16) for y in np.linspace(yt, yb, 7)],
                              offset=0.0042, piece_names=("inner_top",), clamp_z_front=True)
        Vt = []
        for k, p_t in enumerate(t_pts):
            w = 0.014 + 0.016 * k / 6
            Vt += [(p_t[0] - w, p_t[1], p_t[2]), (p_t[0] + w, p_t[1], p_t[2])]
        Ft = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(6)]
        Vt, Ft = two_sided(Vt, Ft, back=0.003)
        D.add_mesh("tie", Vt, Ft, tie_col, D.nearest_w(Vt), ratio=1.0)
        Vk, Fk = P(bevel(box(0.020, 0.020, 0.009), 0.003, 1), _m(*(t_pts[0] + [0.0, 0.005, 0.002])))
        D.add_mesh("tie", Vk, Fk, tie_col, "spine", ratio=1.0)
        tb_p = 0.55 * t_pts[2] + 0.45 * t_pts[3] + np.array([0.002, 0.0, 0.0024])
        Vtb, Ftb = P(bevel(box(0.028, 0.0042, 0.0048), 0.0008, 1), _m(*tb_p, -0.06, 0, 0))
        D.add_mesh("badge", Vtb, Ftb, "#d8dde4", "spine", mat=0, ratio=1.0)
    # 3. Outer jacket/coat shell with true open front V/vertical slit (slit_w) so inner layer physically shows
    hem_out = D.y["waist"] - (0.052 if skirt_len > 0.02 else (0.068 if waistcoat else 0.085))
    out_sl = 9.0 if waistcoat else (D.y["wrist"] + 0.025 if sleeve == "long" else (D.y["wrist"] + 0.068 if sleeve == "rolled" else D.y["elbow"] + 0.07))
    raw_m = D.top(hem_out, out_sl, neck=(0.042 if waistcoat else neck), front_drop=(0.125 if waistcoat else front_drop))
    cut_w = max(slit_w, 0.056)
    yb_slit = y_open_bot if y_open_bot is not None else hem_out - 0.01
    u_cut = np.clip((D.y["neck"] - 0.045 - D.V[:, 1]) / 0.157, 0.0, 1.0)
    cut_x = cut_w if slit_w > 0.060 else np.minimum(cut_w, 0.044 - 0.014 * u_cut)
    front_cut = (
        (D.N[:, 2] > 0.15)
        & (D.V[:, 2] > D.neck_z - 0.035)
        & (np.abs(D.V[:, 0]) < cut_x)
        & (D.V[:, 1] >= yb_slit)
    )
    out_m = raw_m & ~front_cut
    if waistcoat:
        out_m &= (D.arm < 0.36)
    D.garment("top", out_m, outer_col, tint=outer_tint, off=(0.0175 if waistcoat else 0.0160), cover=False,
              hem_flare=(D.y["waist"], hem_out, 0.009), ratio=0.85, smooth=4,
              cloth_sim=False, solidify=0.0, fab=outer_fab, open_front=True)
    D.skin_tuck |= out_m & ~D.armhole_keep
    if not waistcoat:
        D.covered |= out_m & (D.arm >= 0.52) & (D.V[:, 1] >= out_sl + 0.035)
    # Keep top inner open rim cleanly behind lapel inner edge so V-slit stays clean while notches stay solidly backed
    top_p = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    if top_p is not None and slit_w <= 0.060:
        m_rim = (D.arm[top_p.src] < 0.55) if top_p.src is not None else np.ones(len(top_p.V), bool)
        for vi_t in np.nonzero(m_rim)[0]:
            vx, vy, vz = float(top_p.V[vi_t, 0]), float(top_p.V[vi_t, 1]), float(top_p.V[vi_t, 2])
            if vz > D.neck_z + 0.015 and vy >= yb_slit - 0.005 and abs(vx) > 0.001:
                u_v = float(np.clip((D.y["neck"] - 0.045 - vy) / 0.157, 0.0, 1.0))
                x_lap_in = 0.048 - 0.016 * u_v
                if abs(vx) < x_lap_in + 0.004:
                    top_p.V[vi_t, 0] = (1.0 if vx >= 0 else -1.0) * (x_lap_in + 0.006)
    # Smooth sleeveless armhole border FIRST, then push top clear of body + inner_top and clamp covered inner_top strictly inside top
    if top_p is not None:
        if waistcoat:
            r_arm = HU.border_rings(len(top_p.V), top_p.F, 1)
            arm_b = (r_arm == 0) & (np.abs(top_p.V[:, 0]) > 0.09) & (top_p.V[:, 1] > D.y["waist"] + 0.04)
            if arm_b.any():
                adj_a = [[] for _ in range(len(top_p.V))]
                for f_ in top_p.F:
                    for a_, b_ in zip(f_, f_[1:] + f_[:1]):
                        adj_a[a_].append(b_); adj_a[b_].append(a_)
                for _ in range(4):
                    Vp_n = top_p.V.copy()
                    for vi_a in np.nonzero(arm_b)[0]:
                        nbs = [u for u in adj_a[vi_a] if arm_b[u]]
                        if len(nbs) >= 2:
                            Vp_n[vi_a] = 0.5 * top_p.V[vi_a] + 0.5 * top_p.V[nbs].mean(0)
                    top_p.V[arm_b] = Vp_n[arm_b]
        tr_b_all = D.inbody & (D.arm < 0.85)
        Vb_a, Nb_a = D.V[tr_b_all], D.N[tr_b_all]
        tr_b = D.inbody & (D.arm < 0.45)
        Vb, Nb = D.V[tr_b], D.N[tr_b]
        mask_sh = np.ones(len(top_p.V), bool) if waistcoat else ((D.arm[top_p.src] < 0.85) if top_p.src is not None else np.ones(len(top_p.V), bool))
        mask_out = np.ones(len(top_p.V), bool) if waistcoat else ((D.arm[top_p.src] < 0.55) if top_p.src is not None else np.ones(len(top_p.V), bool))
        for idx_o in np.nonzero(mask_sh)[0]:
            p = top_p.V[idx_o]
            j = int(np.argmin(((Vb_a - p) ** 2).sum(1)))
            dist = float(((p - Vb_a[j]) * Nb_a[j]).sum())
            d_nk = float(np.hypot(p[0], p[2] - D.neck_z))
            nk_prox = float(np.clip(1.0 - (d_nk - D.neck_r) / 0.095, 0.0, 1.0)) * float(np.clip((p[1] - (D.y["shoulder"] - 0.04)) / 0.08, 0.0, 1.0))
            trap_up = float(np.clip((Nb_a[j, 1] - 0.14) / 0.50, 0.0, 1.0)) * float(np.clip((p[1] - (D.y["shoulder"] - 0.02)) / 0.06, 0.0, 1.0))
            sh_taper = max(nk_prox, trap_up)
            is_core = bool(mask_out[idx_o])
            base_clr = 0.0220 if (waistcoat or (is_core and p[2] > D.neck_z + 0.03 and abs(p[0]) < cut_w + 0.06)) else (0.0185 if is_core else 0.0150)
            min_clr = base_clr * (1.0 - sh_taper) + 0.0132 * sh_taper
            if dist < min_clr:
                top_p.V[idx_o] += Nb_a[j] * (min_clr - dist)
            elif sh_taper > 0.12 and dist > min_clr + 0.0012:
                top_p.V[idx_o] -= Nb_a[j] * min(0.0095, (dist - (min_clr + 0.0012)) * 0.90 * sh_taper)
        # Smoothly settle open-front upper neck/shoulder edge down onto trapezius so shoulders never look boxy in TOP view
        r_top0 = HU.border_rings(len(top_p.V), top_p.F, 1)
        nk_edge = (r_top0 == 0) & mask_out & (top_p.V[:, 1] > D.y["shoulder"] - 0.02) & (np.hypot(top_p.V[:, 0], top_p.V[:, 2] - D.neck_z) < D.neck_r + 0.085)
        if nk_edge.sum() >= 6:
            adj_nk = [[] for _ in range(len(top_p.V))]
            for f_ in top_p.F:
                for a_, b_ in zip(f_, f_[1:] + f_[:1]):
                    adj_nk[a_].append(b_); adj_nk[b_].append(a_)
            for _ in range(4):
                Vn_k = top_p.V.copy()
                for vi_k in np.nonzero(nk_edge)[0]:
                    nbs_k = [u for u in adj_nk[vi_k] if nk_edge[u]]
                    if len(nbs_k) >= 2:
                        Vn_k[vi_k] = 0.45 * top_p.V[vi_k] + 0.55 * top_p.V[nbs_k].mean(0)
                top_p.V[nk_edge] = Vn_k[nk_edge]
        if in_p is not None:
            # Keep hidden inner-top back neckline tucked cleanly inside outer jacket collar
            in_back_nk = (in_p.V[:, 2] < D.neck_z + 0.01) & (in_p.V[:, 1] > D.y["shoulder"] + 0.01) & (np.hypot(in_p.V[:, 0], in_p.V[:, 2] - D.neck_z) < D.neck_r + 0.06)
            if in_back_nk.any():
                in_p.V[in_back_nk, 1] -= 0.008
            Ni_in = HU.vnormals(in_p.V, in_p.F)
            in_tr = (D.arm[in_p.src] < (0.45 if waistcoat else 0.50)) if in_p.src is not None else np.ones(len(in_p.V), bool)
            Vt_in, Nt_in = in_p.V[in_tr], Ni_in[in_tr]
            if len(Vt_in):
                for idx_o in np.nonzero(mask_out)[0]:
                    p = top_p.V[idx_o]
                    d2 = ((Vt_in - p) ** 2).sum(1)
                    j_in = int(np.argmin(d2))
                    if d2[j_in] < 0.038 ** 2:
                        dist_in = float(((p - Vt_in[j_in]) * Nt_in[j_in]).sum())
                        nk_p_in = max(
                            float(np.clip((p[1] - (D.y["shoulder"] - 0.03)) / 0.08, 0.0, 1.0)) * float(np.clip(1.0 - (np.hypot(p[0], p[2] - D.neck_z) - D.neck_r) / 0.085, 0.0, 1.0)),
                            float(np.clip((Nt_in[j_in, 1] - 0.18) / 0.55, 0.0, 1.0)) * float(np.clip((p[1] - (D.y["shoulder"] - 0.02)) / 0.06, 0.0, 1.0)),
                        )
                        req_in = 0.0108 * (1.0 - 0.62 * nk_p_in)
                        if dist_in < req_in:
                            top_p.V[idx_o] += Nt_in[j_in] * (req_in - dist_in)
            Vt_top = top_p.V[mask_out]
            if len(Vt_top):
                top_ylo = float(Vt_top[:, 1].min()) + 0.005
                try:
                    from mathutils import Vector
                    from mathutils.bvhtree import BVHTree
                    bvh_mask = mask_out if waistcoat else ((D.arm[top_p.src] < 0.58) if top_p.src is not None else mask_out)
                    polys_top = [list(map(int, t)) for t in top_p.F if bvh_mask[t[0]] and bvh_mask[t[1]] and bvh_mask[t[2]]]
                    bvh_top = BVHTree.FromPolygons([Vector(v) for v in top_p.V], polys_top) if polys_top else None
                except ImportError:
                    bvh_top = None
                if bvh_top is not None:
                    for idx_i in np.nonzero(in_tr)[0]:
                        p = in_p.V[idx_i]
                        if p[1] >= D.y["neck"] - 0.055 or p[1] < top_ylo:
                            continue
                        if p[2] > D.neck_z + 0.02 and abs(p[0]) < cut_w - 0.006 and p[1] >= yb_slit - 0.015:
                            continue
                        jb = int(np.argmin(((Vb - p) ** 2).sum(1)))
                        nb = Vector(Nb[jb])
                        lo, _, _, do = bvh_top.ray_cast(Vector(p) - nb * 0.001, nb, 0.045)
                        li, _, _, di = bvh_top.ray_cast(Vector(p) + nb * 0.001, -nb, 0.045)
                        hit = None
                        if li is not None and (lo is None or di < do):
                            hit = li
                        elif lo is not None and (do - 0.001) < 0.0115:
                            hit = lo
                        if hit is not None:
                            new_p = np.array(hit, dtype=float) - Nb[jb] * 0.0115
                            jb2 = int(np.argmin(((Vb - new_p) ** 2).sum(1)))
                            d_skin = float(((new_p - Vb[jb2]) * Nb[jb2]).sum())
                            if d_skin < 0.0028:
                                new_p = new_p + Nb[jb2] * (0.0028 - d_skin)
                            in_p.V[idx_i] = new_p
                else:
                    Nt_top = HU.vnormals(top_p.V, top_p.F)
                    Nt_top_m = Nt_top[mask_out]
                    for idx_i in np.nonzero(in_tr)[0]:
                        p = in_p.V[idx_i]
                        if p[1] >= D.y["neck"] - 0.055 or p[1] < top_ylo:
                            continue
                        if p[2] > D.neck_z + 0.02 and abs(p[0]) < cut_w - 0.006 and p[1] >= yb_slit - 0.015:
                            continue
                        d2 = ((Vt_top - p) ** 2).sum(1)
                        j_t = int(np.argmin(d2))
                        dvec = p - Vt_top[j_t]
                        sep2 = float(d2[j_t])
                        dist_t = float((dvec * Nt_top_m[j_t]).sum())
                        if max(0.0, sep2 - dist_t * dist_t) < 0.024 ** 2 and dist_t > -0.0115:
                            new_p = p - Nt_top_m[j_t] * (dist_t + 0.0115)
                            jb = int(np.argmin(((Vb - new_p) ** 2).sum(1)))
                            d_skin = float(((new_p - Vb[jb]) * Nb[jb]).sum())
                            if d_skin < 0.0028:
                                new_p = new_p + Nb[jb] * (0.0028 - d_skin)
                            in_p.V[idx_i] = new_p
    # 4. Crisp 3D notched lapels framing the open front edge cleanly outside top/inner_top
    lcol = lapel_col if lapel_col is not None else outer_col
    ltint = outer_tint if lapel_col is None else 0
    # 7-station notched lapel profile: (u along drop, inner_x, outer_x) — crisp collar-to-lapel V-notch at u=0.24
    lap_prof = (
        (0.00, 0.048, 0.068),
        (0.16, 0.047, 0.074),
        (0.24, 0.046, 0.055),
        (0.34, 0.044, 0.089),
        (0.56, 0.040, 0.082),
        (0.80, 0.036, 0.070),
        (1.00, 0.032, 0.056),
    )
    if in_p is not None and top_p is not None:
        # Cull completely covered inner_top torso/back/underarm faces so hidden inner layers can never poke through top/lapels
        iv = in_p.V
        iarm = D.arm[in_p.src] if in_p.src is not None else np.zeros(len(iv))
        keep_v = (
            ((iv[:, 2] > D.neck_z - 0.020) & (np.abs(iv[:, 0]) < cut_w + 0.016) & (iv[:, 1] >= yb_slit - 0.030))
            | ((iarm < 0.35) & (iv[:, 1] >= D.y["neck"] - 0.072) & (np.hypot(iv[:, 0], iv[:, 2] - D.neck_z) < D.neck_r + 0.060))
        )
        if waistcoat:
            keep_v |= (iarm >= 0.30) | (iv[:, 1] < hem_out + 0.022)
        keep_idx = [i for i, f in enumerate(in_p.F) if keep_v[f[0]] or keep_v[f[1]] or keep_v[f[2]]]
        if keep_idx:
            keep_f = [in_p.F[i] for i in keep_idx]
            used = sorted({vi for f in keep_f for vi in f})
            remap = {vi: k for k, vi in enumerate(used)}
            u_arr = np.array(used, dtype=int)
            in_p.V = in_p.V[u_arr]
            in_p.C = in_p.C[u_arr]
            in_p.W = in_p.W[u_arr]
            in_p.tint = in_p.tint[u_arr]
            if in_p.src is not None:
                in_p.src = in_p.src[u_arr]
            if in_p.keep is not None:
                in_p.keep = in_p.keep[u_arr]
            if in_p.fabv is not None:
                in_p.fabv = in_p.fabv[u_arr]
            if in_p.FU is not None:
                in_p.FU = [in_p.FU[i] for i in keep_idx]
            in_p.F = [tuple(remap[vi] for vi in f) for f in keep_f]
    bvh_top_front = _front_bvh(D, ("top",), arm_limit=0.55)
    bvh_in_front = _front_bvh(D, ("inner_top",), arm_limit=0.50)
    for sx in (1, -1):
        # Upsample 2x along lapel height preserving sharp notch corners, plus center strip across width
        pts_in_raw = [(sx * xi, D.y["neck"] - 0.045 - 0.157 * u, D.neck_z + 0.16) for u, xi, _ in lap_prof]
        pts_out_raw = [(sx * xo, D.y["neck"] - 0.049 - 0.157 * u, D.neck_z + 0.16) for u, _, xo in lap_prof]
        pts_in, pts_out = [], []
        for k_s in range(len(pts_in_raw)):
            pts_in.append(pts_in_raw[k_s])
            pts_out.append(pts_out_raw[k_s])
            if k_s + 1 < len(pts_in_raw):
                pts_in.append(tuple(0.5 * (a + b) for a, b in zip(pts_in_raw[k_s], pts_in_raw[k_s + 1])))
                pts_out.append(tuple(0.5 * (a + b) for a, b in zip(pts_out_raw[k_s], pts_out_raw[k_s + 1])))
        pts_mid = [tuple(0.5 * (a + b) for a, b in zip(pi_p, po_p)) for pi_p, po_p in zip(pts_in, pts_out)]
        lap_in = snap_front_over(D, pts_in, offset=0.0140, piece_names=("inner_top",), z_min=D.neck_z)
        lap_in_t = snap_front_over(D, pts_in, offset=0.0045, piece_names=("top",), z_min=D.neck_z)
        lap_in[:, 2] = np.maximum(lap_in[:, 2], lap_in_t[:, 2])
        lap_mid = snap_front_over(D, pts_mid, offset=0.0152, piece_names=("inner_top",), z_min=D.neck_z)
        lap_mid_t = snap_front_over(D, pts_mid, offset=0.0052, piece_names=("top",), z_min=D.neck_z)
        lap_mid[:, 2] = np.maximum(lap_mid[:, 2], lap_mid_t[:, 2])
        lap_out = snap_front_over(D, pts_out, offset=0.0160, piece_names=("inner_top",), z_min=D.neck_z)
        lap_out_t = snap_front_over(D, pts_out, offset=0.0056, piece_names=("top",), z_min=D.neck_z)
        lap_out[:, 2] = np.maximum(lap_out[:, 2], lap_out_t[:, 2])
        # Seat upper shoulder corner of lapels/waistcoat cleanly closer onto shoulder curve (no TOP-view wing jut)
        u_lp = np.linspace(0.0, 1.0, len(pts_in))
        top_pull = np.clip((0.28 - u_lp) / 0.28, 0.0, 1.0) * 0.0042
        lap_in[:, 2] -= top_pull
        lap_mid[:, 2] -= top_pull
        lap_out[:, 2] -= top_pull * 1.25
        n_st = len(pts_in)
        Vl_f = np.vstack([lap_in, lap_mid, lap_out])
        if bvh_top_front is not None:
            Vl_f = lift_front_clear(Vl_f, bvh_top_front, min_gap=0.0036, z_min=D.neck_z)
        # Keep +Z outward winding on BOTH lapels so two_sided() extrudes back wall cleanly inward (-Z)
        if sx == 1:
            Fl = (
                [(k, k + 1, k + n_st + 1, k + n_st) for k in range(n_st - 1)]
                + [(n_st + k, n_st + k + 1, 2 * n_st + k + 1, 2 * n_st + k) for k in range(n_st - 1)]
            )
        else:
            Fl = (
                [(k, k + n_st, k + n_st + 1, k + 1) for k in range(n_st - 1)]
                + [(n_st + k, 2 * n_st + k, 2 * n_st + k + 1, n_st + k + 1) for k in range(n_st - 1)]
            )
        # Tuck any chest triangles of top inside lapel footprint cleanly behind lapel front before solidifying
        if top_p is not None:
            try:
                from mathutils import Vector
                from mathutils.bvhtree import BVHTree
                bvh_lap_side = BVHTree.FromPolygons([Vector(v) for v in Vl_f], Fl)
                m_tp = (D.arm[top_p.src] < 0.55) if top_p.src is not None else np.ones(len(top_p.V), bool)
                y_l0, y_l1 = float(Vl_f[:, 1].min()) - 0.008, float(Vl_f[:, 1].max()) + 0.008
                Vb_chk = D.V[D.inbody & (D.arm < 0.45)]
                for idx_tp in np.nonzero(m_tp)[0]:
                    vp = top_p.V[idx_tp]
                    if vp[2] <= D.neck_z + 0.015 or vp[1] < y_l0 or vp[1] > y_l1 or vp[0] * sx < 0.01:
                        continue
                    hl, _, _, _ = bvh_lap_side.ray_cast(Vector((float(vp[0]), float(vp[1]), 0.5)), Vector((0.0, 0.0, -1.0)), 1.0)
                    if hl is not None and vp[2] > float(hl.z) - 0.0048:
                        new_z = float(hl.z) - 0.0052
                        jb = int(np.argmin(((Vb_chk - vp) ** 2).sum(1)))
                        min_sz = float(Vb_chk[jb, 2]) + 0.015
                        top_p.V[idx_tp, 2] = max(new_z, min_sz)
                        if top_p.V[idx_tp, 2] > float(hl.z) - 0.0038:
                            # If chest bone sits unusually far forward, lift lapel to preserve clearance
                            pass
            except ImportError:
                bvh_lap_side = None
        bvh_top_front = _front_bvh(D, ("top",), arm_limit=0.55)
        if bvh_top_front is not None:
            Vl_f = lift_front_clear(Vl_f, bvh_top_front, min_gap=0.0034, z_min=D.neck_z)
        Vl, Fl = two_sided([tuple(p) for p in Vl_f], Fl, back=0.0024)
        D.add_mesh("lapel", Vl, Fl, lcol, D.nearest_w(Vl), tint=ltint, fab=outer_fab, ratio=1.0)
        if lapel_trim:
            lap_out_post = Vl_f[2 * n_st:]
            pip_pts = lap_out_post + np.array([sx * 0.0008, 0.0, 0.0018])
            Vlt, Flt = P(sweep(pip_pts.tolist(), 0.0024, 6), _m())
            try:
                from mathutils import Vector
                from mathutils.bvhtree import BVHTree
                bvh_lap_post = BVHTree.FromPolygons([Vector(v) for v in Vl], Fl)
                Vlt = [tuple(v) for v in lift_front_clear(Vlt, bvh_lap_post, min_gap=0.0008, z_min=D.neck_z)]
            except ImportError:
                pass
            D.add_mesh("piping", Vlt, Flt, lapel_trim, D.nearest_w(Vlt), fab="cotton", ratio=1.0)
    # 5. Twin contoured curved waist/chest flap pockets & flush blazer/overshirt buttons
    for sx in (1, -1):
        xs_pf = np.linspace(sx * 0.064, sx * 0.118, 4)
        if sx < 0:
            xs_pf = xs_pf[::-1]
        ys_pf = np.linspace(D.y["waist"] + 0.004, D.y["waist"] + 0.026, 2)
        g_pf = snap_on_trunk(D, [(xp, yp, D.neck_z + 0.16) for yp in ys_pf for xp in xs_pf], offset=0.0016, piece_names=("top",), clamp_z_front=True)
        Fp_pf = [(i, i + 1, 5 + i, 4 + i) for i in range(3)]
        V_pk, F_pk = two_sided(g_pf.tolist(), Fp_pf, back=0.0024)
        D.add_mesh("pocket_flap", V_pk, F_pk, outer_col, D.nearest_w(V_pk), tint=outer_tint, fab=outer_fab, ratio=1.0)
    # Breast welt pocket with crisp folded handkerchief accent on suit blazers / waistcoats
    if tie_col and not skirt_len:
        xs_wp = np.linspace(0.064, 0.108, 3)
        ys_wp = np.linspace(D.y["neck"] - 0.152, D.y["neck"] - 0.138, 2)
        g_wp = snap_on_trunk(D, [(xp, yp, D.neck_z + 0.16) for yp in ys_wp for xp in xs_wp], offset=0.0020, piece_names=("top", "lapel"), clamp_z_front=True)
        V_wp, F_wp = two_sided(g_wp.tolist(), [(0, 1, 4, 3), (1, 2, 5, 4)], back=0.0022)
        g_sq = snap_on_trunk(D, [(xp, yp + 0.006, D.neck_z + 0.16) for yp in ys_wp for xp in np.linspace(0.072, 0.100, 3)], offset=0.0016, piece_names=("top", "lapel"), clamp_z_front=True)
        V_sq, F_sq = two_sided(g_sq.tolist(), [(0, 1, 4, 3), (1, 2, 5, 4)], back=0.0018)
        D.add_mesh("pocket_flap", V_wp, F_wp, outer_col, D.nearest_w(V_wp), tint=outer_tint, fab=outer_fab, ratio=1.0)
        D.add_mesh("badge", V_sq, F_sq, tie_col, "spine", fab="silk", ratio=1.0)

    def _add_flush_button(px, py, col_b, r_b=0.0054):
        bp_b = snap_on_trunk(D, [(px, py, D.neck_z + 0.16)], offset=0.0012, piece_names=("top",), clamp_z_front=True)[0]
        Vt_b, Nt_b = trunk_pts(D, ("top",))
        jb_b = int(np.argmin(((Vt_b - bp_b) ** 2).sum(1)))
        nb_b = Nt_b[jb_b] / max(float(np.linalg.norm(Nt_b[jb_b])), 1e-6)
        ry_b = atan2(float(nb_b[0]), max(float(nb_b[2]), 0.25))
        rx_b = -atan2(float(nb_b[1]), max(float(nb_b[2]), 0.25))
        Vb, Fb = P(sphere(r_b, 6, 4), _m(*bp_b, rx_b, ry_b, 0.0, 1.0, 1.0, 0.40))
        D.add_mesh("button", Vb, Fb, col_b, "spine", mat=0)

    if double_breasted:
        for sx in (-0.034, 0.034):
            for k in range(4):
                _add_flush_button(sx, D.y["neck"] - 0.15 - 0.058 * k, "#dcdad0", 0.0058)
    else:
        btn_col = "#e2be4a" if (waistcoat and lapel_trim) else "#26282e"
        btn_r = 0.0048 if waistcoat else 0.0054
        y_btns = [D.y["waist"] + 0.072 - 0.042 * k for k in range(3)] if waistcoat else [D.y["waist"] + 0.068 - 0.052 * k for k in range(2)]
        Vt_chk, _ = trunk_pts(D, ("top",))
        for yb_k in y_btns:
            mid_hit = Vt_chk[(np.abs(Vt_chk[:, 0]) < 0.026) & (np.abs(Vt_chk[:, 1] - yb_k) < 0.022) & (Vt_chk[:, 2] > D.neck_z + 0.02)]
            if len(mid_hit):
                _add_flush_button(0.0, yb_k, btn_col, btn_r)
            else:
                # Open-to-hem jacket: place buttons neatly on the solid wearer-left front edge, never across empty chest air
                rim_hit = Vt_chk[(Vt_chk[:, 0] > 0.020) & (np.abs(Vt_chk[:, 1] - yb_k) < 0.028) & (Vt_chk[:, 2] > D.neck_z + 0.02)]
                xb_edge = (float(rim_hit[:, 0].min()) + 0.016) if len(rim_hit) else (cut_w + 0.018)
                _add_flush_button(xb_edge, yb_k, btn_col, btn_r)
    # 6. Lower coat skirt (medical coat or long blazer tail) joined flush onto outer top hem
    if skirt_len > 0.02:
        drape, drape_cloth, skirt_w = _HELPERS["drape"], _HELPERS["drape_cloth"], _HELPERS["skirt_w"]
        y0 = D.y["waist"] - 0.022
        y1 = y0 - skirt_len
        trunk_v = top_p.V[D.arm[top_p.src] < 0.45] if (top_p is not None and top_p.src is not None) else D.V[D.B.body]
        top_hem_m = np.abs(trunk_v[:, 1] - (y0 - 0.014)) < 0.024
        top_hem = trunk_v[top_hem_m]
        top_c_avg = float(top_p.C[D.arm[top_p.src] < 0.45][top_hem_m].mean()) if (top_p is not None and top_p.src is not None and top_hem_m.any()) else 0.90
        V_s, F_s = drape(D, y0, y1, -pi + 0.48, pi - 0.48, 0.028, back=True, rows=12, cols=22, widen=0.052, below=D.arm)
        if len(top_hem):
            ctr_h = top_hem[:, [0, 2]].mean(0)
            for row_i in range(5):
                sl_r = V_s[row_i * 22:(row_i + 1) * 22]
                u_b = (4 - row_i) / 4.0
                t_blend = u_b * u_b * (3.0 - 2.0 * u_b)
                for ci in range(22):
                    p = sl_r[ci]
                    ang_p = np.arctan2(p[0] - ctr_h[0], p[2] - ctr_h[1])
                    ang_t = np.arctan2(top_hem[:, 0] - ctr_h[0], top_hem[:, 2] - ctr_h[1])
                    hit = top_hem[np.abs((ang_t - ang_p + pi) % (2 * pi) - pi) < 0.28]
                    if len(hit):
                        r_hem = float(np.hypot(hit[:, 0] - ctr_h[0], hit[:, 2] - ctr_h[1]).max()) + 0.0018
                        r_p = float(np.hypot(p[0] - ctr_h[0], p[2] - ctr_h[1]))
                        if r_p > 1e-4:
                            r_tgt = r_p * (1.0 - t_blend) + max(r_hem, r_p) * t_blend
                            sc = r_tgt / r_p
                            sl_r[ci, 0] = ctr_h[0] + (p[0] - ctr_h[0]) * sc
                            sl_r[ci, 2] = ctr_h[1] + (p[2] - ctr_h[1]) * sc
        # Gently constrain lateral under-arm skirt flare so hands and handheld props clear coat hems cleanly
        x_lim = min(0.146, max(0.140, float(np.abs(top_hem[:, 0]).max()))) if len(top_hem) else 0.146
        for vi_s in range(len(V_s)):
            vx, vz = float(V_s[vi_s, 0]), float(V_s[vi_s, 2])
            if abs(vx) > x_lim and V_s[vi_s, 1] < y0 - 0.02:
                V_s[vi_s, 0] = (1.0 if vx >= 0 else -1.0) * x_lim
        Ws = skirt_w(D, V_s, y0, mode="split")
        pin_s = np.where(V_s[:, 1] > y0 - 0.03, 1.0, 0.2)
        V_s2, F_s2, W_s2, C_s2, FU_s2 = drape_cloth(D, V_s, F_s, W, Ws, tint=outer_tint, fab=outer_fab, solidify=0.0030, pin_mask=pin_s, cloth_sim=False, fold_amp=0.0006, apply_folds=False)
        C_s2 = C_s2 * HU.folds(V_s2, F_s2, D.y)[:, None]
        if top_c_avg > 0.5:
            seam_t = np.clip((y0 + 0.01 - V_s2[:, 1]) / 0.09, 0.0, 1.0)
            C_s2 *= (top_c_avg / max(float(C_s2[V_s2[:, 1] > y0 - 0.03].mean()) if (V_s2[:, 1] > y0 - 0.03).any() else top_c_avg, 0.5) * (1.0 - seam_t) + 1.0 * seam_t)[:, None]
        D.add_mesh("coat_skirt", V_s2, F_s2, W, W_s2, colors=C_s2.clip(0.0, 1.0), tint=outer_tint, ratio=1.0, fab=outer_fab, FU=FU_s2)


def vest_tailored(D, col, fab="hivis", tint=1, off=0.022, pockets=2, front_zip=True,
                  stripes=None, shoulder_braces=False, stripe_col="#e8eef3"):
    """Sleeveless 3D safety / guide / photographer vest hugging cleanly over an inner shirt."""
    hem = D.y["hip"] - 0.025
    D.garment("vest", D.top(hem, 9.0, 0.045, 0.090) & (D.arm < 0.12) & (np.abs(D.V[:, 0]) < 0.136), col, tint=tint, off=off, cover=False,
              ratio=0.62, smooth=4, cloth_sim=False, solidify=0.0028, fab=fab)
    vest_p = next((p for p in reversed(D.pieces) if p.name == "vest"), None)
    if vest_p is None:
        return
    # Tuck underlying torso shirt cleanly inside vest so spine/lumbar curves never z-fight or bleed through
    top_under = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    if top_under is not None:
        bvh_vs = _trunk_bvh(D, ("vest",), arm_limit=0.45)
        if bvh_vs is not None:
            from mathutils import Vector
            m_tu = (D.arm[top_under.src] < 0.38) if top_under.src is not None else np.ones(len(top_under.V), bool)
            Vb_k = D.V[D.inbody & (D.arm < 0.45)]
            Nb_k = D.N[D.inbody & (D.arm < 0.45)]
            v_ylo = float(vest_p.V[:, 1].min()) + 0.006
            for vi_t in np.nonzero(m_tu)[0]:
                vp = top_under.V[vi_t]
                if vp[1] < v_ylo or vp[1] > D.y["neck"] - 0.085:
                    continue
                loc, n_v, _, _ = bvh_vs.find_nearest(Vector((float(vp[0]), float(vp[1]), float(vp[2]))))
                if loc is None:
                    continue
                jb = int(np.argmin(((Vb_k - vp) ** 2).sum(1)))
                nb_k = Nb_k[jb]
                d_out = float(np.dot(vp - np.array([loc.x, loc.y, loc.z]), nb_k))
                if d_out > -0.0105:
                    np_new = vp - nb_k * (d_out + 0.0105)
                    d_sk = float(np.dot(np_new - Vb_k[jb], nb_k))
                    if d_sk < 0.0030:
                        np_new = np_new + nb_k * (0.0030 - d_sk)
                    top_under.V[vi_t] = np_new
    V_vs, N_vs = vest_p.V, HU.vnormals(vest_p.V, vest_p.F)
    for y_mid in (stripes or ()):
        sl_m = np.abs(V_vs[:, 1] - y_mid) < 0.042
        sl, sn = V_vs[sl_m], N_vs[sl_m]
        if len(sl) < 6:
            continue
        cx, cz = float(sl[:, 0].mean()), float(sl[:, 2].mean())
        ang_v = np.arctan2(sl[:, 0] - cx, sl[:, 2] - cz)
        hh, n_seg = 0.015, 28
        top_pts, bot_pts = [], []
        for i in range(n_seg):
            a = 2 * pi * i / n_seg
            near = np.abs((ang_v - a + pi) % (2 * pi) - pi) < 0.26
            if near.any():
                kb = int(np.argmax(np.hypot(sl[near, 0] - cx, sl[near, 2] - cz)))
                pt, nrm = sl[near][kb], sn[near][kb]
                nrm = nrm / max(np.linalg.norm(nrm), 1e-6)
                surf = np.array([pt[0], y_mid, pt[2]]) + nrm * 0.0062
            else:
                r_m = float(np.hypot(sl[:, 0] - cx, sl[:, 2] - cz).mean()) + 0.0062
                surf = np.array([cx + r_m * sin(a), y_mid, cz + r_m * cos(a)])
            top_pts.append(surf + [0.0, hh, 0.0])
            bot_pts.append(surf - [0.0, hh, 0.0])
        top_pts, bot_pts = np.array(top_pts), np.array(bot_pts)
        for _ in range(2):
            top_pts = (np.roll(top_pts, 1, 0) + 2 * top_pts + np.roll(top_pts, -1, 0)) / 4
            bot_pts = (np.roll(bot_pts, 1, 0) + 2 * bot_pts + np.roll(bot_pts, -1, 0)) / 4
        for arr in (top_pts, bot_pts):
            for i in range(n_seg):
                j = int(np.argmin(((V_vs - arr[i]) ** 2).sum(1)))
                d = float(((arr[i] - V_vs[j]) * N_vs[j]).sum())
                if d < 0.0052:
                    arr[i] += N_vs[j] * (0.0052 - d)
        V_b, F_b = [], []
        for i in range(n_seg):
            V_b += [tuple(bot_pts[i]), tuple(top_pts[i])]
            i2 = (i + 1) % n_seg
            F_b.append((2 * i, 2 * i2, 2 * i2 + 1, 2 * i + 1))
        V_b, F_b = two_sided(V_b, F_b, back=0.002)
        D.add_mesh("band", V_b, F_b, stripe_col, D.nearest_w(V_b), ratio=1.0, fab="plastic")
    if shoulder_braces:
        for sx in (1, -1):
            pts_sh = []
            for u in np.linspace(0.0, 1.0, 17):
                ang_u = -0.25 + u * 3.64
                px = sx * (0.092 + 0.014 * sin(u * pi))
                py = D.y["waist"] + 0.13 + 0.19 * sin(u * pi)
                pz = D.neck_z + 0.13 * cos(ang_u)
                m = np.abs(V_vs[:, 0] - px) < 0.036
                if m.any():
                    band = V_vs[m]
                    nb = N_vs[m]
                    j = int(np.argmin(((band - [px, py, pz]) ** 2).sum(1)))
                    nrm = nb[j] / max(np.linalg.norm(nb[j]), 1e-6)
                    pts_sh.append(band[j] + nrm * 0.0056)
            if len(pts_sh) >= 6:
                # Flat contoured reflective ribbon strap across front->shoulder->back (matches horizontal bands)
                pts_arr = np.asarray(pts_sh, dtype=float)
                V_sh, F_sh = [], []
                hw = 0.013
                for k_s in range(len(pts_arr)):
                    tg = pts_arr[min(len(pts_arr) - 1, k_s + 1)] - pts_arr[max(0, k_s - 1)]
                    tg /= max(np.linalg.norm(tg), 1e-6)
                    j_n = int(np.argmin(((V_vs - pts_arr[k_s]) ** 2).sum(1)))
                    nrm = N_vs[j_n] / max(np.linalg.norm(N_vs[j_n]), 1e-6)
                    lat = np.cross(tg, nrm)
                    lat /= max(np.linalg.norm(lat), 1e-6)
                    V_sh.extend([tuple(pts_arr[k_s] - lat * hw), tuple(pts_arr[k_s] + lat * hw)])
                F_sh = [(2 * k_s, 2 * k_s + 1, 2 * k_s + 3, 2 * k_s + 2) for k_s in range(len(pts_arr) - 1)]
                V_sh, F_sh = two_sided(V_sh, F_sh, back=0.0022)
                D.add_mesh("vest_stripe", V_sh, F_sh, stripe_col, D.nearest_w(V_sh), ratio=1.0, fab="plastic")
    if front_zip:
        yz_top = D.y["neck"] - 0.105
        z_pts = snap_on_trunk(D, [(0.0, y, D.neck_z + 0.16) for y in np.linspace(yz_top, hem + 0.015, 6)], offset=0.0032, piece_names=("vest",), clamp_z_front=True)
        V_zp, F_zp = P(sweep(z_pts.tolist(), 0.005, 5), _m())
        D.add_mesh("zipper", V_zp, F_zp, "#26282e", D.nearest_w(V_zp), ratio=1.0, fab="plastic")
        Vp_t, Fp_t = P(bevel(box(0.010, 0.022, 0.006), 0.0015, 1), _m(*(z_pts[0] + [0.0, -0.005, 0.004])))
        D.add_mesh("buckle", Vp_t, Fp_t, "#cfd4dc", "spine", mat=0, ratio=1.0)
    if pockets >= 2:
        y_pk_lo = D.y["waist"] - 0.026
        for sx in (1, -1):
            pt_l = snap_on_trunk(D, [(sx * 0.095, y_pk_lo, D.neck_z + 0.16)], offset=0.0076, piece_names=("vest",), clamp_z_front=True)[0]
            Vp, Fp = P(bevel(box(0.056, 0.068, 0.010), 0.0022, 1), _m(*pt_l, 0, sx * 0.18, 0))
            D.add_mesh("pocket", Vp, Fp, col, D.nearest_w(Vp), tint=tint, fab=fab, ratio=1.0)
            Vf, Ff = P(bevel(box(0.060, 0.018, 0.006), 0.0018, 1), _m(*(pt_l + [0.0, 0.036, 0.0095]), 0, sx * 0.18, 0))
            D.add_mesh("pocket_flap", Vf, Ff, col, D.nearest_w(Vf), tint=tint, fab=fab, ratio=1.0)
            Vb, Fb = P(sphere(0.0038, 6, 4), _m(*(pt_l + [0.0, 0.034, 0.0135])))
            D.add_mesh("pocket_btn", Vb, Fb, "#26282e", D.nearest_w(Vb), mat=0)
    if pockets >= 4:
        for sx in (1, -1):
            pt_u = snap_on_trunk(D, [(sx * 0.088, D.y["neck"] - 0.175, D.neck_z + 0.16)], offset=0.0072, piece_names=("vest",), clamp_z_front=True)[0]
            Vp, Fp = P(bevel(box(0.048, 0.054, 0.009), 0.002, 1), _m(*pt_u, 0, sx * 0.16, 0))
            D.add_mesh("pocket", Vp, Fp, col, D.nearest_w(Vp), tint=tint, fab=fab, ratio=1.0)
            Vf, Ff = P(bevel(box(0.052, 0.016, 0.006), 0.0016, 1), _m(*(pt_u + [0.0, 0.030, 0.0085]), 0, sx * 0.16, 0))
            D.add_mesh("pocket_flap", Vf, Ff, col, D.nearest_w(Vf), tint=tint, fab=fab, ratio=1.0)


def apron_tailored(D, col, fab="canvas", tint=2, neck_strap=True, waist_only=False, pocket=True, off=0.012):
    """Tailored front apron (trunk-hugged chest/waist bib + BVH-hugged neck/waist straps + contoured pocket)."""
    skirt = _HELPERS["skirt"]
    y_top = (D.y["waist"] + 0.02) if waist_only else (D.y["neck"] - 0.145)
    y_bot = D.y["knee"] - 0.02
    th_r = 0.78 if waist_only else 0.75
    skirt(D, y_top, y_bot, col, tint=tint, off=off, flare=0.028, th=(-th_r, th_r), cols=14, rows=16, name="apron", fab=fab, ratio=1.0)
    ap_p = next((p for p in reversed(D.pieces) if p.name == "apron"), None)
    if ap_p is None:
        return
    def _ap_w(V_pts):
        pts = np.asarray(V_pts, dtype=float)
        if not len(ap_p.V) or ap_p.W is None:
            return D.nearest_w(pts)
        return np.array([ap_p.W[int(np.argmin(((ap_p.V - pt) ** 2).sum(1)))] for pt in pts], dtype=float)
    # Hug upper/waist apron rows cleanly over top/trousers so heavy torsos never tent outward at the belly
    bvh_under = _front_bvh(D, ("top", "trousers"), arm_limit=0.45, z_cut=-1.0)
    if bvh_under is not None and len(ap_p.V):
        from mathutils import Vector
        V_ap = np.array(ap_p.V, dtype=float, copy=True)
        tr_pts_u, _ = trunk_pts(D, ("top", "trousers"), all_pieces=True)
        cz_u = float(tr_pts_u[:, 2].mean()) if len(tr_pts_u) else float(D.neck_z)
        y_hug_lo = D.y["waist"] - 0.12
        for vi_a in range(len(V_ap)):
            vy = V_ap[vi_a, 1]
            if vy < y_hug_lo or V_ap[vi_a, 2] < cz_u - 0.02:
                continue
            dx, dz = V_ap[vi_a, 0], V_ap[vi_a, 2] - cz_u
            rv = float(np.hypot(dx, dz))
            if rv < 0.04:
                continue
            ux, uz = dx / rv, dz / rv
            hit, _, _, _ = bvh_under.ray_cast(Vector((ux * 0.45, vy, cz_u + uz * 0.45)), Vector((-ux, 0.0, -uz)), 0.42)
            if hit is not None and abs(float(hit.y) - vy) < 0.03:
                r_un = float(np.hypot(float(hit.x), float(hit.z) - cz_u))
                t_w = float(np.clip((vy - y_hug_lo) / 0.14, 0.0, 1.0))
                r_min = r_un + 0.0065
                r_max = r_un + 0.011 + 0.004 * (1.0 - t_w)
                if rv < r_min:
                    V_ap[vi_a, 0] = ux * r_min
                    V_ap[vi_a, 2] = cz_u + uz * r_min
                elif rv > r_max:
                    r_new = max(r_min, rv * (1.0 - 0.85 * t_w) + r_max * (0.85 * t_w))
                    V_ap[vi_a, 0] = ux * r_new
                    V_ap[vi_a, 2] = cz_u + uz * r_new
        ap_p.V = V_ap
    if not waist_only and neck_strap:
        # Dense neck strap rising smoothly from bib corners around collar/nape
        xs_n = [-0.092, -0.092, -0.084, -0.076, -0.050, 0.0, 0.050, 0.076, 0.084, 0.092, 0.092]
        ys_n = [y_top - 0.002, y_top + 0.045, y_top + 0.090, D.y["neck"] - 0.015, D.y["neck"] + 0.008, D.y["neck"] + 0.015,
                D.y["neck"] + 0.008, D.y["neck"] - 0.015, y_top + 0.090, y_top + 0.045, y_top - 0.002]
        zs_n = [D.neck_z + 0.14, D.neck_z + 0.13, D.neck_z + 0.10, D.neck_z + 0.03, D.neck_z - 0.04, D.neck_z - 0.065,
                D.neck_z - 0.04, D.neck_z + 0.03, D.neck_z + 0.10, D.neck_z + 0.13, D.neck_z + 0.14]
        st_l = snap_on_trunk(D, list(zip(xs_n, ys_n, zs_n)), offset=0.0095, piece_names=("collar", "top"), all_pieces=True)
        Vs, Fs = P(sweep(st_l.tolist(), 0.0042, 5), _m())
        D.add_mesh("strap", Vs, Fs, col, _ap_w(Vs), tint=tint, fab="leather", ratio=1.0)
        for sx in (1, -1):
            bp = snap_on_trunk(D, [(sx * 0.088, y_top + 0.002, D.neck_z + 0.16)], offset=0.0020, piece_names=("apron",), clamp_z_front=True)[0]
            Vb, Fb = P(bevel(box(0.014, 0.016, 0.005), 0.0012, 1), _m(*bp))
            D.add_mesh("buckle", Vb, Fb, "#b99a54", _ap_w(Vb), mat=0, ratio=1.0)
    # Dense 24-pt waist tie hugging apron/top smoothly + subtle rear knot
    tie_pts = []
    for k in range(25):
        a = -pi + 2 * pi * k / 24
        tie_pts.append((0.16 * sin(a), D.y["waist"] - 0.015, D.neck_z + 0.13 * cos(a)))
    st_w = snap_on_trunk(D, tie_pts, offset=0.0014, piece_names=("apron", "top"), all_pieces=True)
    Vw, Fw = P(sweep(st_w.tolist(), 0.0030, 5), _m())
    D.add_mesh("strap", Vw, Fw, col, _ap_w(Vw), tint=tint, fab=fab, ratio=1.0)
    kp = snap_on_trunk(D, [(0.0, D.y["waist"] - 0.018, D.neck_z - 0.15)], offset=0.0018, piece_names=("apron", "top"))[0]
    Vk, Fk = P(bevel(box(0.016, 0.012, 0.0055), 0.0015, 1), _m(*kp))
    D.add_mesh("buckle", Vk, Fk, col, _ap_w(Vk), tint=tint, fab=fab, ratio=1.0)
    if pocket:
        # Curved apron patch pocket snapped grid-by-grid onto apron front curvature (zero flat protruding slab)
        trim_col = "#28221e" if col != "#2b231e" else "#5c4a38"
        xs_pk = np.linspace(-0.058, 0.058, 4)
        ys_pk = np.linspace(D.y["waist"] - 0.140, D.y["waist"] - 0.056, 3)
        grid_pk = snap_on_trunk(D, [(xp, yp, D.neck_z + 0.18) for yp in ys_pk for xp in xs_pk], offset=0.0068, piece_names=("apron",), clamp_z_front=True)
        Fp_g = [(j * 4 + i, j * 4 + i + 1, (j + 1) * 4 + i + 1, (j + 1) * 4 + i) for j in range(2) for i in range(3)]
        Vp, Fp = two_sided(grid_pk.tolist(), Fp_g, back=0.0020)
        D.add_mesh("pocket", Vp, Fp, col, _ap_w(Vp), tint=tint, fab=fab, ratio=1.0)
        ft_pts = snap_on_trunk(D, [(xp, D.y["waist"] - 0.055, D.neck_z + 0.18) for xp in np.linspace(-0.060, 0.060, 5)], offset=0.0085, piece_names=("apron",), clamp_z_front=True)
        Vt, Ft = P(sweep(ft_pts.tolist(), 0.0036, 5), _m())
        D.add_mesh("pocket_flap", Vt, Ft, trim_col, _ap_w(Vt), fab="leather", ratio=1.0)
        dv_pts = snap_on_trunk(D, [(0.0, yp, D.neck_z + 0.18) for yp in np.linspace(D.y["waist"] - 0.138, D.y["waist"] - 0.058, 4)], offset=0.0085, piece_names=("apron",), clamp_z_front=True)
        Vd, Fd = P(sweep(dv_pts.tolist(), 0.0022, 4), _m())
        D.add_mesh("pocket_flap", Vd, Fd, trim_col, _ap_w(Vd), fab="leather", ratio=1.0)
        for sx in (1, -1):
            rp_k = ft_pts[0 if sx < 0 else -1]
            Vr, Fr = P(sphere(0.0030, 6, 4), _m(*(rp_k + [0.0, 0.0, 0.0024])))
            D.add_mesh("pocket_btn", Vr, Fr, "#c8a454", _ap_w(Vr), mat=0)
    if not waist_only:
        bib_pts = snap_on_trunk(D, [(x, y_top - 0.004, D.neck_z + 0.16) for x in np.linspace(-0.090, 0.090, 7)],
                                offset=0.0020, piece_names=("apron",), clamp_z_front=True)
        Vbh, Fbh = P(sweep(bib_pts.tolist(), 0.0032, 5), _m())
        D.add_mesh("piping", Vbh, Fbh, "#28221e" if col != "#2b231e" else "#5c4a38", _ap_w(Vbh), fab="leather", ratio=1.0)


def utility_belt(D, belt_col="#231e1b", buckle_col="#d8b23c", off=0.014, star_buckle=False,
                 holster=False, baton=False, radio=False, canteen=False, pouches=0,
                 tool_loops=False, rag=False, support_belt=False, barber_holster=False):
    """3D duty/utility belt seated cleanly outside waist garments with slim hardware & mission pouches."""
    y = D.y["waist"] - 0.032
    bh = 0.056 if support_belt else 0.018
    D.garment("belt", D.bottom(y + bh, y - bh), belt_col, off=off, cover=False, ratio=0.45, fab="leather")
    belt_p = next((p for p in reversed(D.pieces) if p.name == "belt"), None)
    under_names = ("vest", "apron", "top", "trousers")
    under_cov = [q for q in D.pieces if q.name in under_names and q.V[:, 1].min() < y + 0.015 and q.V[:, 1].max() > y - bh - 0.01]
    if belt_p is not None and under_cov:
        # Push utility belt cleanly +4mm outside any apron, coat, vest, or shirt covering the waist
        bvh_u = _trunk_bvh(D, under_names, arm_limit=0.48, all_pieces=True)
        Vt_u, Nt_u = trunk_pts(D, under_names, all_pieces=True)
        Vb_c = D.V[D.inbody & (D.arm < 0.45)]
        Nb_c = D.N[D.inbody & (D.arm < 0.45)]
        for vi_b in range(len(belt_p.V)):
            pb = belt_p.V[vi_b]
            jb = int(np.argmin(((Vb_c - pb) ** 2).sum(1)))
            nb_b = Nb_c[jb]
            if bvh_u is not None:
                from mathutils import Vector
                loc, _, _, _ = bvh_u.find_nearest(Vector((float(pb[0]), float(pb[1]), float(pb[2]))))
                if loc is not None:
                    d_u = float(np.dot(pb - np.array([loc.x, loc.y, loc.z]), nb_b))
                    if d_u < 0.0040:
                        belt_p.V[vi_b] = pb + nb_b * (0.0040 - d_u)
                    continue
            ju = int(np.argmin(((Vt_u - pb) ** 2).sum(1)))
            d_u = float(np.dot(pb - Vt_u[ju], Nt_u[ju]))
            if d_u < 0.0040:
                belt_p.V[vi_b] = pb + Nt_u[ju] * (0.0040 - d_u)
    bz = snap_on_trunk(D, [(0.0, y, D.neck_z + 0.16)], offset=0.0024, piece_names=("belt", "trousers", "top"), clamp_z_front=True)[0]
    V_bk, F_bk = P(bevel(box(0.046, 0.032, 0.0055), 0.0014, 1), _m(*bz))
    D.add_mesh("buckle", V_bk, F_bk, buckle_col, "hips", mat=0)
    V_bi, F_bi = P(bevel(box(0.032, 0.020, 0.0038), 0.0010, 1), _m(*(bz + [0.0, 0.0, 0.0016])))
    D.add_mesh("buckle", V_bi, F_bi, "#2a241e" if star_buckle else "#1e1b18", "hips", fab="leather", ratio=1.0)
    V_bp, F_bp = P(box(0.0050, 0.022, 0.0036), _m(*(bz + [0.0, 0.0, 0.0028])))
    D.add_mesh("buckle", V_bp, F_bp, buckle_col, "hips", mat=0)
    # Slim contoured leather keeper loops hugged strictly onto belt
    for ang_l in (-0.95, -0.45, 0.45, 0.95):
        lp = snap_on_trunk(D, [(0.16 * sin(ang_l), y, D.neck_z + 0.14 * cos(ang_l))], offset=0.0016, piece_names=("belt", "trousers"))[0]
        Vl, Fl = P(bevel(box(0.0075, bh * 1.06, 0.0048), 0.0010, 1), _m(*lp, 0, ang_l, 0))
        D.add_mesh("buckle", Vl, Fl, belt_col, D.nearest_w(Vl), fab="leather", ratio=1.0)
    if star_buckle:
        Vs, Fs = P(cyl(0.011, 0.011, 0.005, 10), _m(*(bz + [0.0, 0.0, 0.0058]), pi / 2, 0, 0))
        D.add_mesh("buckle_star", Vs, Fs, "#e4ba3b", "hips", mat=0)
        Vst, Fst = P(cyl(0.006, 0.003, 0.004, 5), _m(*(bz + [0.0, 0.0, 0.0075]), pi / 2, 0, 0))
        D.add_mesh("buckle_star", Vst, Fst, "#f4d258", "hips", mat=0)
    if holster:
        hp = snap_on_trunk(D, [(-0.152, y - 0.025, D.neck_z + 0.01)], offset=0.014, piece_names=("belt", "vest", "trousers"))[0]
        Vh, Fh = P(bevel(box(0.032, 0.095, 0.052), 0.005, 1), _m(*hp))
        D.add_mesh("holster", Vh, Fh, "#1e1a18", D.nearest_w(Vh), fab="leather")
        Vf, Ff = P(bevel(box(0.024, 0.022, 0.054), 0.003, 1), _m(*(hp + [-0.008, 0.052, 0.002])))
        D.add_mesh("pocket_flap", Vf, Ff, "#181513", D.nearest_w(Vf), fab="leather")
    if baton:
        bp = snap_on_trunk(D, [(0.155, y - 0.11, D.neck_z + 0.005)], offset=0.014, piece_names=("belt", "trousers"))[0]
        Vb, Fb = P(cyl(0.013, 0.011, 0.30, 8), _m(*bp, 0.08, 0, -0.05))
        D.add_mesh("holster", Vb, Fb, "#1c1e22", D.nearest_w(Vb), fab="plastic")
    if radio:
        rp = snap_on_trunk(D, [(0.148, y + 0.018, D.neck_z + 0.03)], offset=0.015, piece_names=("belt", "vest", "trousers"))[0]
        Vr, Fr = P(bevel(box(0.028, 0.082, 0.042), 0.004, 1), _m(*rp))
        D.add_mesh("holster", Vr, Fr, "#202226", D.nearest_w(Vr), fab="plastic")
        Va, Fa = P(cyl(0.004, 0.003, 0.068, 6), _m(*(rp + [0.0, 0.068, -0.008])))
        D.add_mesh("holster", Va, Fa, "#181a1c", D.nearest_w(Va), fab="plastic")
    if canteen:
        cp = snap_on_trunk(D, [(-0.158, y - 0.020, D.neck_z - 0.01)], offset=0.018, piece_names=("belt", "trousers"))[0]
        Vc, Fc = P(bevel(box(0.042, 0.105, 0.072), 0.008, 1), _m(*cp))
        D.add_mesh("holster", Vc, Fc, "#4e5c3e", D.nearest_w(Vc), fab="canvas")
        Vcp, Fcp = P(cyl(0.012, 0.012, 0.016, 8), _m(*(cp + [0.0, 0.056, 0.0])))
        D.add_mesh("buckle", Vcp, Fcp, "#282e22", D.nearest_w(Vcp), fab="plastic")
    has_vest = any(p.name == "vest" and len(p.V) for p in D.pieces)
    for pi_idx in range(pouches):
        sx = 1 if pi_idx % 2 == 0 else -1
        px_p = sx * (0.146 + 0.024 * (pi_idx // 2)) if has_vest else sx * (0.115 + 0.03 * (pi_idx // 2))
        pz_p = (D.neck_z - 0.030) if (has_vest and tool_loops) else ((D.neck_z + 0.010) if has_vest else (D.neck_z + 0.09))
        pp = snap_on_trunk(D, [(px_p, y - 0.015, pz_p)], offset=0.016, piece_names=("belt", "vest", "top", "trousers"))[0]
        p_yaw = sx * (1.25 if has_vest else 0.45)
        Vp, Fp = P(bevel(box(0.048, 0.068, 0.032), 0.004, 1), _m(*pp, 0, p_yaw, 0))
        D.add_mesh("holster", Vp, Fp, "#5c442c" if tool_loops else "#4e5c3e", D.nearest_w(Vp), fab="leather" if tool_loops else "canvas")
        Vf, Ff = P(bevel(box(0.052, 0.020, 0.034), 0.003, 1), _m(*(pp + [sx * 0.003, 0.042, 0.0]), 0, p_yaw, 0))
        D.add_mesh("pocket_flap", Vf, Ff, "#4a3622" if tool_loops else "#424e34", D.nearest_w(Vf), fab="leather" if tool_loops else "canvas")
    if tool_loops:
        for sx, tc in ((0.148, "#c83228"), (-0.148, "#e2b228")):
            tp = snap_on_trunk(D, [(sx, y - 0.015, D.neck_z + 0.04)], offset=0.016, piece_names=("belt", "trousers"))[0]
            Vt, Ft = P(cyl(0.008, 0.007, 0.095, 6), _m(*tp))
            D.add_mesh("holster", Vt, Ft, tc, "hips", fab="plastic")
            Vtl, Ftl = P(box(0.006, 0.036, 0.014), _m(*(tp + [0.0, 0.052, 0.0])))
            D.add_mesh("buckle", Vtl, Ftl, "#b8bec6", "hips", mat=0)
    if rag:
        # Drape folded shop wiping cloth cleanly down thigh rather than a rigid sticking-out block
        rag_rows = []
        for ry_r in np.linspace(y - 0.004, y - 0.145, 5):
            row_pts = snap_on_trunk(D, [(0.162, float(ry_r), D.neck_z + dz_r) for dz_r in (-0.020, 0.008, 0.036)],
                                    offset=0.0024, piece_names=("belt", "trousers", "top"), all_pieces=True)
            rag_rows.append(row_pts)
        Vr_g = [tuple(pt) for rw in rag_rows for pt in rw]
        Fr_g = [(r * 3 + c, r * 3 + c + 1, (r + 1) * 3 + c + 1, (r + 1) * 3 + c) for r in range(4) for c in range(2)]
        Vr, Fr = two_sided(Vr_g, Fr_g, back=0.0024)
        D.add_mesh("rag", Vr, Fr, "#b8b2a2", D.nearest_w(Vr), fab="cotton")
    if barber_holster:
        bp = snap_on_trunk(D, [(-0.152, y - 0.05, D.neck_z + 0.02)], offset=0.014, piece_names=("belt", "trousers"))[0]
        Vb, Fb = P(bevel(box(0.028, 0.115, 0.064), 0.004, 1), _m(*bp))
        D.add_mesh("holster", Vb, Fb, "#34261e", "hips", fab="leather")
        Vsc, Fsc = P(cyl(0.004, 0.004, 0.06, 6), _m(*(bp + [0.0, 0.06, 0.01]), 0, 0, 0.15))
        D.add_mesh("buckle", Vsc, Fsc, "#c0c5cc", "hips", mat=0)
        Vcb, Fcb = P(box(0.004, 0.070, 0.020), _m(*(bp + [-0.004, 0.056, -0.015])))
        D.add_mesh("buckle", Vcb, Fcb, "#242220", "hips", fab="plastic")


def _foot_last_profile(fp: np.ndarray, style: str, sh: float):
    """Build conservative anatomical asymmetric XZ planform + dorsal arch heights strictly enveloping bare toes."""
    z0_raw, z1_raw = float(fp[:, 2].min()), float(fp[:, 2].max())
    foot_len = max(0.14, z1_raw - z0_raw)
    pad_heel = 0.0065
    pad_toe = 0.0070 if style == "dress" else (0.0062 if style in ("sneakers", "boots") else 0.0056)
    pad_x = 0.0068 if style in ("boots", "clogs") else 0.0060
    z0 = z0_raw - pad_heel
    z1 = z1_raw + pad_toe
    fd = z1 - z0
    low_fp = fp[fp[:, 1] < ANKLE + 0.012]
    if len(low_fp) < 8:
        low_fp = fp
    u_raw = [0.06, 0.22, 0.42, 0.62, 0.78, 0.88]
    xl_s, xr_s, yt_s = [], [], []
    for uk in u_raw:
        zu = z0_raw + uk * foot_len
        sl = low_fp[np.abs(low_fp[:, 2] - zu) < 0.14 * foot_len]
        if len(sl) < 3:
            sl = low_fp
        xl_s.append(float(sl[:, 0].min()) - pad_x)
        xr_s.append(float(sl[:, 0].max()) + pad_x)
        yt_s.append(float(sl[:, 1].max()) + 0.0065)
    # Enforce convex outer arch/ball envelope so narrow bare-toe gaps never cause inward indentations
    cx_toe = 0.5 * (xl_s[4] + xr_s[4])
    bw_toe = 0.5 * (xr_s[4] - xl_s[4])
    toe_w95 = bw_toe * (0.62 if style == "dress" else (0.78 if style in ("sneakers", "boots") else 0.76))
    zs_m = np.array([z0, z0 + 0.10 * fd, z0 + 0.26 * fd, z0 + 0.44 * fd, z0 + 0.64 * fd, z0 + 0.80 * fd, z0 + 0.91 * fd, z0 + 0.97 * fd, z1])
    w_heel = 0.5 * (xr_s[0] - xl_s[0])
    cx_heel = 0.5 * (xl_s[0] + xr_s[0])
    xl_m = np.array([cx_heel - 0.68 * w_heel, xl_s[0], xl_s[1], 0.5 * xl_s[2] + 0.5 * min(xl_s[1], xl_s[3]), xl_s[3], xl_s[4], cx_toe - 0.92 * bw_toe, cx_toe - toe_w95, cx_toe - 0.22 * toe_w95])
    xr_m = np.array([cx_heel + 0.68 * w_heel, xr_s[0], xr_s[1], 0.5 * xr_s[2] + 0.5 * max(xr_s[1], xr_s[3]), xr_s[3], xr_s[4], cx_toe + 0.92 * bw_toe, cx_toe + toe_w95, cx_toe + 0.22 * toe_w95])
    # Ensure every measured low_fp point fits comfortably inside [xl_m(z), xr_m(z)]
    for zi_p, xi_p in zip(low_fp[:, 2], low_fp[:, 0]):
        xl_cur = float(np.interp(zi_p, zs_m, xl_m))
        xr_cur = float(np.interp(zi_p, zs_m, xr_m))
        if xi_p - pad_x < xl_cur:
            k = int(np.argmin(np.abs(zs_m - zi_p)))
            xl_m[k] = min(xl_m[k], float(xi_p - pad_x))
        if xi_p + pad_x > xr_cur:
            k = int(np.argmin(np.abs(zs_m - zi_p)))
            xr_m[k] = max(xr_m[k], float(xi_p + pad_x))
    yt_top = np.array([
        max(sh + 0.022, yt_s[0] * 0.85),
        max(sh + 0.024, yt_s[0]),
        max(sh + 0.032, yt_s[1]),
        max(sh + 0.044, yt_s[2]),
        max(sh + 0.034, yt_s[3]),
        max(sh + 0.026, max(yt_s[4], yt_s[5])),
        max(sh + 0.021, yt_s[5] + 0.002),
        sh + 0.015,
        sh + 0.008,
    ])
    return z0, z1, fd, zs_m, xl_m, xr_m, yt_top


def _sample_shoe_perimeter(zs_m, xl_m, xr_m, yt_m):
    """Return 24-vertex CCW shoe planform ring (k=0 heel, 1..5 -X quarter, 6..18 forefoot+toe tip k=12, 19..23 +X quarter) + heights."""
    # Back half u_t from -X throat (0.44) -> heel (0.0) -> +X throat (0.44): 13 points (t=0..12, t=6 heel)
    us_r = np.array([0.44, 0.36, 0.27, 0.17, 0.08, 0.03, 0.0, 0.03, 0.08, 0.17, 0.27, 0.36, 0.44])
    zs_r = zs_m[0] + us_r * (zs_m[-1] - zs_m[0])
    pts_r = []
    ys_r = []
    for i, (u, zv) in enumerate(zip(us_r, zs_r)):
        xl = float(np.interp(zv, zs_m, xl_m))
        xr = float(np.interp(zv, zs_m, xr_m))
        yv = float(np.interp(zv, zs_m, yt_m))
        if i < 5:
            x = xl
        elif i == 5:
            x = 0.85 * xl + 0.15 * xr
        elif i == 6:
            x = 0.5 * (xl + xr)
        elif i == 7:
            x = 0.15 * xl + 0.85 * xr
        else:
            x = xr
        pts_r.append((x, zv))
        ys_r.append(yv)
    # Front half u_f from -X throat (0.44) -> toe tip (1.0) -> +X throat (0.44): 13 points sharing endpoints
    us_f = np.array([0.44, 0.56, 0.68, 0.80, 0.90, 0.96, 1.0, 0.96, 0.90, 0.80, 0.68, 0.56, 0.44])
    zs_f = zs_m[0] + us_f * (zs_m[-1] - zs_m[0])
    pts_f = []
    ys_f = []
    for i, (u, zv) in enumerate(zip(us_f, zs_f)):
        xl = float(np.interp(zv, zs_m, xl_m))
        xr = float(np.interp(zv, zs_m, xr_m))
        yv = float(np.interp(zv, zs_m, yt_m))
        if i < 6:
            x = xl
        elif i == 6:
            x = 0.5 * (xl + xr)
        else:
            x = xr
        pts_f.append((x, zv))
        ys_f.append(yv)
    # Order CCW 24 points: 0=heel(r6), 1..5=r7..r11(+X), 6=r12/f12(+X throat), 7..11=f11..f7(+X toe), 12=f6(toe tip),
    # 13..17=f5..f1(-X toe), 18=f0/r0(-X throat), 19..23=r1..r5(-X quarter)
    # Wait: verify CCW (-X->+Z->+X->-Z): -X quarter(0->19? NO!):
    # Reverse order so k=0 heel, 1..5=-X quarter(r5..r1), 6=-X throat(r0/f0), 7..11=-X forefoot(f1..f5), 12=toe(f6),
    # 13..17=+X forefoot(f7..f11), 18=+X throat(f12/r12), 19..23=+X quarter(r11..r7).
    ring_xz = (
        [pts_r[6]] + [pts_r[i] for i in range(5, 0, -1)] + [pts_r[0]]
        + [pts_f[i] for i in range(1, 6)] + [pts_f[6]]
        + [pts_f[i] for i in range(7, 12)] + [pts_f[12]]
        + [pts_r[i] for i in range(11, 6, -1)]
    )
    ring_y = (
        [ys_r[6]] + [ys_r[i] for i in range(5, 0, -1)] + [ys_r[0]]
        + [ys_f[i] for i in range(1, 6)] + [ys_f[6]]
        + [ys_f[i] for i in range(7, 12)] + [ys_f[12]]
        + [ys_r[i] for i in range(11, 6, -1)]
    )
    return ring_xz, ring_y


def _ankle_collar_ring(D, fp, leg_pts, y_collar: float, pad: float, n_pts: int = 16):
    """Measure ankle/lower-calf cross-section at y_collar and return padded outer + tucked inner rings."""
    band = leg_pts[np.abs(leg_pts[:, 1] - y_collar) < 0.024]
    if len(band) < 6:
        band = fp
    acx = float(0.5 * (band[:, 0].min() + band[:, 0].max()))
    acz = float(0.5 * (band[:, 2].min() + band[:, 2].max()))
    ang_b = np.arctan2(band[:, 0] - acx, band[:, 2] - acz)
    r_b = np.hypot(band[:, 0] - acx, band[:, 2] - acz)
    out_pts, in_pts = [], []
    # Match collar loop traversal CCW from top (+Y): k=0 center-front(angle=0), rotating toward -X?
    # Wait: atan2(x, z): x=-r -> angle=-pi/2, z=-r -> angle=+-pi, x=+r -> angle=+pi/2.
    # For CCW looking down -Y: (-X->+Z->+X->-Z): from front (0) -> +X (+pi/2) -> back (pi) -> -X (-pi/2) -> front!
    # Check: (0,+r)->(+r,0)->(0,-r)->(-r,0): cross((r,-r),(0,-r)) -> clockwise! Wait:
    # From front (+Z) toward -X -> -Z -> +X -> +Z IS CCW when viewed from +Y!
    # (-X, 0) -> (0, +Z): (-r,0) -> (0,r); in RHS with +Y up: +Z x +X = +Y! So (+Z -> +X -> -Z -> -X) is CLOCKWISE from +Y,
    # whereas (+Z -> -X -> -Z -> +X) is COUNTER-CLOCKWISE from +Y!
    rads = []
    for k in range(n_pts):
        ang = -2.0 * pi * k / n_pts  # 0 (front +Z) -> -pi/2 (-X) -> -pi (back -Z) -> -3pi/2 (+X) == CCW from +Y!
        da = np.abs((ang_b - ang + pi) % (2 * pi) - pi)
        near = da < 0.45
        rk = float(r_b[near].max()) if near.any() else float(r_b.mean())
        rads.append(max(0.036, rk))
    rads = np.array(rads)
    rads = 0.25 * np.roll(rads, 1) + 0.50 * rads + 0.25 * np.roll(rads, -1)
    for k in range(n_pts):
        ang = -2.0 * pi * k / n_pts
        sn, cs = sin(ang), cos(ang)
        out_pts.append((acx + (rads[k] + pad) * sn, y_collar, acz + (rads[k] + pad) * cs))
        in_pts.append((acx + max(0.022, rads[k] - 0.0025) * sn, y_collar - 0.018, acz + max(0.022, rads[k] - 0.0025) * cs))
    return out_pts, in_pts, acx, acz


def _build_closed_shoe_upper(D, fp, leg_pts, style: str, col: str, sh: float, boot_h: float, tint: int, fab: str, s: str):
    """Build a watertight sculpted closed 3D shoe/boot upper (zero bare toes) + weights + colors."""
    z0, z1, fd, zs_m, xl_m, xr_m, yt_m = _foot_last_profile(fp, style, sh)
    ring_xz, ring_y = _sample_shoe_perimeter(zs_m, xl_m, xr_m, yt_m)
    m_r = len(ring_xz)  # 24 points CCW from heel(0) -> -X throat(6) -> toe tip(12) -> +X throat(18) -> heel
    y_top = sh + 0.0014
    y_seam = 0.0012  # grounded cleanly inside outsole (LOD0) while grounding LOD2 at y=0.0012!
    y_collar = (ANKLE + boot_h) if style == "boots" else (ANKLE + 0.032 if style == "sneakers" else (ANKLE * 0.64 if style == "clogs" else ANKLE + 0.016))
    y_throat = max(float(0.5 * (ring_y[6] + ring_y[18])), y_top + 0.026)

    cx_m = float(np.mean([px for px, _ in ring_xz]))
    cz_m = float(np.mean([pz for _, pz in ring_xz]))
    toe_rk = lambda zv: 0.0048 * (max(0.0, (zv - (z0 + 0.80 * fd)) / max(1e-4, 0.20 * fd)) ** 1.5)
    ring0 = [(px * 0.94 + cx_m * 0.06, y_seam + toe_rk(pz), pz * 0.98 + cz_m * 0.02) for px, pz in ring_xz]
    ring1 = [(px, y_top + 0.0035 + toe_rk(pz) + 0.20 * max(0.0, ring_y[i] - y_top), pz) for i, (px, pz) in enumerate(ring_xz)]
    ring2 = []
    for i, (px, pz) in enumerate(ring_xz):
        if 7 <= i <= 17:
            # Curve forefoot walls smoothly inward/upward onto toe dome edges
            t_in = 0.24 if i != 12 else 0.34
            vx = px * (1.0 - t_in) + cx_m * t_in
            vz = pz - 0.005 * (1.0 if i == 12 else 0.5)
            vy = max(ring1[i][1] + 0.003, 0.58 * ring_y[i] + 0.42 * y_top)
            ring2.append((vx, vy, vz))
        else:
            vx = px * 0.93 + cx_m * 0.07
            vy = min(y_collar - 0.005, max(ring1[i][1] + 0.006, 0.55 * y_collar + 0.45 * y_top))
            ring2.append((vx, vy, pz * 0.97 + cz_m * 0.03))

    # Build dorsal vamp/toe-cap centerline bridging indices k=6..12 (-X) with k=18..12 (+X) seamlessly!
    # Pairs: m=0 throat (6, 18), m=1 (7, 17), m=2 (8, 16), m=3 (9, 15), m=4 (10, 14), m=5 (11, 13), m=6 toe center (12)
    V = list(ring0) + list(ring1) + list(ring2)  # 0..23, 24..47, 48..71
    F = []
    # 1. Flat ground-closing base cap on ring0 (points -Y outward so LOD2 silhouette is watertight)
    for k in range(1, 11):
        F.append((k, 24 - k, 23 - k, k + 1))
    F.append((0, 23, 1, 0))
    F[-1] = (0, 23, 24 - 1, 1)  # Fix exact quad at heel: actually span k=0..11 cleanly:
    F.pop()
    F.append((0, 23, 22, 1) if False else (0, 1, 23))
    F.append((11, 12, 13))
    # 2. Lower wall strips ring0 -> ring1 and ring1 -> ring2 (exact CCW outward winding)
    for base in (0, m_r):
        for k in range(m_r):
            k2 = (k + 1) % m_r
            F.append((base + k, base + k2, base + m_r + k2, base + m_r + k))

    # 3. Closed forefoot toe dome & vamp (ring2[6..18] -> mid_L/R -> dorsal_crest[0..5] -> ring2[12])
    midL_idx, midR_idx, crest_idx = [], [], []
    base2 = 2 * m_r
    for m in range(6):
        li, ri = 6 + m, 18 - m
        pl = np.asarray(ring2[li], dtype=float)
        pr = np.asarray(ring2[ri], dtype=float)
        z_avg = 0.5 * (pl[2] + pr[2])
        x_mid = 0.5 * (pl[0] + pr[0])
        # Dorsal arch crown height smoothly above measured foot slice height + shoe-last bulge
        u_d = m / 5.0
        y_raw_top = max(float(ring_y[li]), float(ring_y[ri]))
        y_crest = max(y_raw_top + 0.0022, y_throat * (1.0 - 0.62 * (u_d ** 1.25)) + (y_top + 0.011) * (0.62 * (u_d ** 1.25)))
        if style == "clogs" and m >= 2:
            y_crest += 0.0035
        mid_y = 0.58 * y_crest + 0.42 * float(pl[1])
        ml = (0.58 * pl[0] + 0.42 * x_mid, mid_y, 0.55 * pl[2] + 0.45 * z_avg)
        mr = (0.58 * pr[0] + 0.42 * x_mid, mid_y, 0.55 * pr[2] + 0.45 * z_avg)
        mc = (x_mid, y_crest, z_avg)
        midL_idx.append(len(V)); V.append(ml)
        crest_idx.append(len(V)); V.append(mc)
        midR_idx.append(len(V)); V.append(mr)
    for m in range(5):
        l0, l1 = base2 + 6 + m, base2 + 6 + m + 1
        r0, r1 = base2 + 18 - m, base2 + 18 - (m + 1)
        # CCW looking from +Y above: (-X back l0 -> -X front l1 -> midL1 -> midL0) etc.
        F.append((l0, l1, midL_idx[m + 1], midL_idx[m]))
        F.append((midL_idx[m], midL_idx[m + 1], crest_idx[m + 1], crest_idx[m]))
        F.append((crest_idx[m], crest_idx[m + 1], midR_idx[m + 1], midR_idx[m]))
        F.append((midR_idx[m], midR_idx[m + 1], r1, r0))
    # Stitch toe-nose triangle fan cleanly between m=5 row and ring2[12] toe tip
    p_tip = base2 + 12
    F.append((base2 + 11, p_tip, midL_idx[5]))
    F.append((midL_idx[5], p_tip, crest_idx[5]))
    F.append((crest_idx[5], p_tip, midR_idx[5]))
    F.append((midR_idx[5], p_tip, base2 + 13))

    # 4. Closed 16-vertex throat/ankle opening loop (CCW from +Y: front_center -> -X throat -> heel -> +X throat -> front_center)
    # Specifically match exact shared vertices:
    # crest[0] (front center) -> midL[0] -> ring2[6] -> ring2[5..0] -> ring2[23..18] -> midR[0] -> back to crest[0] (wait: trace 16 unique indices!)
    loop_throat = (
        [crest_idx[0], midL_idx[0]]
        + [base2 + i for i in range(6, -1, -1)]
        + [base2 + i for i in range(23, 17, -1)]
        + [midR_idx[0]]
    )  # 1 + 1 + 7 + 6 + 1 = 16 exact vertices matching _ankle_collar_ring CCW!
    pad_c = 0.0068 if style == "boots" else (0.0062 if style == "sneakers" else 0.0048)
    collar_out, collar_in, acx, acz = _ankle_collar_ring(D, fp, leg_pts, y_collar, pad_c, n_pts=len(loop_throat))
    # Add intermediate quarter/collar transition ring + shaft rings for boots
    n_c = len(loop_throat)
    shaft_rings = []
    if style == "boots":
        for frac in (0.45, 0.78, 1.0):
            yf = max(y_throat + 0.004, (y_throat * (1.0 - frac) + y_collar * frac))
            r_sh, _, _, _ = _ankle_collar_ring(D, fp, leg_pts, yf, pad_c + (0.0012 if frac == 1.0 else 0.0), n_pts=n_c)
            shaft_rings.append(r_sh)
    else:
        ym = 0.52 * y_throat + 0.48 * y_collar if style != "clogs" else y_collar
        if style == "clogs":
            # Keep closed front instep higher & molded low heel rim for clog silhouette
            clog_ring = []
            for k in range(n_c):
                pt_t = np.asarray(V[loop_throat[k]], dtype=float)
                pt_c = np.asarray(collar_out[k], dtype=float)
                w_front = max(0.0, cos(-2.0 * pi * k / n_c))
                yc_k = y_collar * (1.0 - 0.65 * w_front) + (y_throat + 0.004) * (0.65 * w_front)
                clog_ring.append((0.75 * pt_c[0] + 0.25 * pt_t[0], max(pt_t[1] + 0.002, yc_k), 0.75 * pt_c[2] + 0.25 * pt_t[2]))
            shaft_rings.append(clog_ring)
        else:
            r_mid, _, _, _ = _ankle_collar_ring(D, fp, leg_pts, ym, pad_c * 0.92, n_pts=n_c)
            shaft_rings.append(r_mid)
            shaft_rings.append(collar_out)

    # Top rolled padded collar lip + recessed dark interior lining ring
    top_r = shaft_rings[-1]
    lip_r = []
    for k in range(n_c):
        px, py, pz = top_r[k]
        lx, ly, lz = collar_in[k]
        lip_r.append((0.72 * px + 0.28 * lx, py + 0.0022, 0.72 * pz + 0.28 * lz))
    shaft_rings.append(lip_r)
    in_start_ring = len(shaft_rings)  # inner lining color begins here
    shaft_rings.append(collar_in)

    prev_idx = loop_throat
    ring_start_vert = len(V)
    for r_pts in shaft_rings:
        cur_idx = list(range(len(V), len(V) + n_c))
        V.extend(r_pts)
        for k in range(n_c):
            k2 = (k + 1) % n_c
            # CCW loop_throat (front->-X->back->+X): moving up (+Y) uses (prev[k], prev[k2], cur[k2], cur[k])?
            # Check at k=0 (front): prev[1] is -X, prev[0] is +Z -> e1=(-X, 0, -Z)?? Wait: tangent from 0->1 is (-X), upward is (+Y): (-X) x (+Y) = -Z (INWARD)!
            # So outward +Z at front requires (cur[k], cur[k2], prev[k2], prev[k]) or (prev[k], cur[k], cur[k2], prev[k2])!
            # Check (prev[k], cur[k], cur[k2], prev[k2]): e1 = +Y, e2 = -X -> +Y x -X = +Z (OUTWARD!!)!
            F.append((prev_idx[k], cur_idx[k], cur_idx[k2], prev_idx[k2]))
        prev_idx = cur_idx

    V_arr = np.asarray(V, dtype=float)
    base_rgb = HU.hexc(col)
    lining_rgb = HU.hexc("#1a191c")
    C_arr = np.tile(base_rgb, (len(V_arr), 1))
    # Subtle heel/toe shading + clean dark interior collar lining
    in_v0 = ring_start_vert + in_start_ring * n_c
    C_arr[in_v0:] = lining_rgb
    C_arr[:m_r] *= 0.80  # recessed welt seam crease

    W_arr = np.zeros((len(V_arr), HU.NB), dtype=float)
    if style == "boots" and boot_h > 0.04:
        t_calf = np.clip((V_arr[:, 1] - (ANKLE + 0.015)) / max(0.035, boot_h - 0.015), 0.0, 1.0)
        t_sm = t_calf * t_calf * (3.0 - 2.0 * t_calf)
        W_arr[:, HU.BI[f"foot_{s}"]] = 1.0 - t_sm
        W_arr[:, HU.BI[f"shin_{s}"]] = t_sm
    else:
        W_arr[:, HU.BI[f"foot_{s}"]] = 1.0
    C_arr *= HU.folds(V_arr, F, D.y)[:, None]
    upper_name = "shoes" if style == "dress" else style
    D.add_mesh(upper_name, V_arr, F, col, W_arr, tint=tint, colors=C_arr.clip(0.0, 1.0), ratio=0.90, fab=fab)
    return z0, z1, fd, zs_m, xl_m, xr_m, yt_m, y_collar


def footwear(D, style="sneakers", col="#26282e", sole_col="#e6e4de", boot_h=0.105, tint=0):
    """5 distinct ground-safe 3D contoured anatomical footwear silhouettes (dress, sneakers, boots, clogs, sandals)."""
    if style == "sandals":
        _HELPERS["sandals"](D, col)
        return
    B = D.B
    fab_upper = "canvas" if style == "sneakers" else ("plastic" if style == "clogs" else "leather")
    y_cover_hi = (ANKLE + boot_h - 0.018) if style == "boots" else (ANKLE + 0.014 if style == "sneakers" else (ANKLE * 0.50 if style == "clogs" else ANKLE + 0.004))
    y_tuck_hi = (ANKLE + boot_h - 0.005) if style == "boots" else (ANKLE + 0.025 if style == "sneakers" else (ANKLE * 0.58 if style == "clogs" else ANKLE + 0.012))
    D.covered |= HU.erode(D.feet(y_cover_hi), B.nbr, 1)
    D.skin_tuck |= D.feet(y_tuck_hi)
    sh = 0.012 if style == "sneakers" else (0.014 if style in ("boots", "clogs") else 0.007)
    y_lo = 0.0000
    y_hi = y_lo + sh
    y_wlt = y_lo + sh * 0.72
    y_top = y_hi + 0.0014

    for s in "LR":
        f_idx = B.body[B.W18[B.body, HU.BI[f"foot_{s}"]] > 0.45]
        leg_idx = B.body[(B.W18[B.body, HU.BI[f"shin_{s}"]] + B.W18[B.body, HU.BI[f"foot_{s}"]]) > 0.45]
        fp = D.V[f_idx]
        leg_pts = D.V[leg_idx]
        z0, z1, fd, zs_m, xl_m, xr_m, _, y_collar = _build_closed_shoe_upper(D, fp, leg_pts, style, col, sh, boot_h, tint, fab_upper, s)

        # Smooth dense 12x15 anatomical contoured outsole grid strictly wider than upper at y = 0.0000 (+4.8mm toe-spring rocker)
        sole_lip = 0.0022 if style in ("sneakers", "boots", "clogs") else 0.0018
        us_p = np.array([0.0, 0.12, 0.28, 0.48, 0.68, 0.75, 0.81, 0.87, 0.92, 0.96, 0.985, 1.0])
        zs_p = z0 + us_p * fd
        nx_g, nz_g = 15, len(zs_p)
        tx_g = np.linspace(0.0, 1.0, nx_g)
        toe_rk = lambda zv: 0.0048 * (max(0.0, (zv - (z0 + 0.80 * fd)) / max(1e-4, 0.20 * fd)) ** 1.5)
        bot_pts, top_pts_g = [], []
        for zv in zs_p:
            xl_z = float(np.interp(zv, zs_m, xl_m)) - sole_lip
            xr_z = float(np.interp(zv, zs_m, xr_m)) + sole_lip
            cx_z = 0.5 * (xl_z + xr_z)
            dy_r = toe_rk(float(zv))
            for tx in tx_g:
                px = xl_z * (1.0 - tx) + xr_z * tx
                bot_pts.append((px, y_lo + dy_r, float(zv)))
                top_pts_g.append((cx_z + (px - cx_z) * 0.94, y_top + dy_r, float(0.5 * (z0 + z1) + (zv - 0.5 * (z0 + z1)) * 0.985)))
        ring_xz = (
            [(float(np.interp(zv, zs_m, xl_m)) - sole_lip, float(zv)) for zv in zs_p]
            + [(float(np.interp(zv, zs_m, xr_m)) + sole_lip, float(zv)) for zv in reversed(zs_p)]
        )
        m_r = len(ring_xz)
        cx = float(np.mean([px for px, _ in ring_xz]))
        cz = 0.5 * (z0 + z1)
        welt_xz = [(cx + (px - cx) * 1.035, cz + (pz - cz) * 1.012) for px, pz in ring_xz]
        seam_xz = [(cx + (px - cx) * 0.94, cz + (pz - cz) * 0.985) for px, pz in ring_xz]
        # Build dense side-welt loop + top/bottom grid vertices cleanly
        n_grid = nz_g * nx_g
        V_s = (
            [(px, y_lo + toe_rk(pz), pz) for px, pz in ring_xz]
            + [(px, y_wlt + toe_rk(pz), pz) for px, pz in welt_xz]
            + [(px, y_top + toe_rk(pz), pz) for px, pz in seam_xz]
            + bot_pts
            + top_pts_g
        )
        F_s = []
        for k in range(m_r):
            k2 = (k + 1) % m_r
            F_s.append((k, k2, k2 + m_r, k + m_r))
            F_s.append((k + m_r, k2 + m_r, k2 + 2 * m_r, k + 2 * m_r))
        b_off = 3 * m_r
        t_off = b_off + n_grid
        for j in range(nz_g - 1):
            for i in range(nx_g - 1):
                i00 = b_off + j * nx_g + i
                i10 = i00 + 1
                i01 = i00 + nx_g
                i11 = i01 + 1
                F_s.append((i00, i10, i11, i01))  # -Y outward bottom
                t00 = t_off + j * nx_g + i
                F_s.append((t00, t00 + nx_g, t00 + nx_g + 1, t00 + 1))  # +Y outward top
        s_col = sole_col if style == "sneakers" else ("#1a191b" if style in ("boots", "dress") else col)
        sc_rgb = HU.hexc(s_col)
        wlt_rgb = HU.hexc("#362b23") if style == "dress" else sc_rgb
        C_s = (
            [sc_rgb * 0.78] * m_r
            + [wlt_rgb * (1.02 if style == "sneakers" else 1.08)] * m_r
            + [sc_rgb * 0.68] * m_r
            + [sc_rgb * 0.78] * n_grid
            + [sc_rgb * 0.68] * n_grid
        )
        D.add_mesh("sole", V_s, F_s, s_col, f"foot_{s}", colors=C_s, fab="plastic", mat=0, ratio=1.0)
        z_hb = z0 + 0.15 * fd
        w_hb = float(np.interp(z_hb, zs_m, xr_m) - np.interp(z_hb, zs_m, xl_m))
        cx_hb = 0.5 * float(np.interp(z_hb, zs_m, xr_m) + np.interp(z_hb, zs_m, xl_m))
        if style in ("dress", "boots"):
            V_hb, F_hb = P(bevel(box(0.86 * w_hb, 0.010, 0.24 * fd), 0.002, 1), _m(cx_hb, y_lo + 0.005, z_hb))
            D.add_mesh("sole", V_hb, F_hb, "#161517", f"foot_{s}", fab="plastic", mat=0, ratio=1.0)

        fw = float(np.max(xr_m) - np.min(xl_m))
        inst_z = z0 + 0.56 * fd
        inst_w = float(np.interp(inst_z, zs_m, xr_m) - np.interp(inst_z, zs_m, xl_m))
        cx_inst = 0.5 * float(np.interp(inst_z, zs_m, xr_m) + np.interp(inst_z, zs_m, xl_m))
        inst = fp[np.abs(fp[:, 2] - inst_z) < 0.028]
        y_inst = float(inst[:, 1].max()) + 0.0085 if len(inst) else (ANKLE * 0.68)
        if style in ("sneakers", "boots"):
            for lk in range(3):
                lz = z0 + (0.48 + lk * 0.11) * fd
                li = fp[np.abs(fp[:, 2] - lz) < 0.020]
                ly = max(float(li[:, 1].max()) + 0.0085 if len(li) else y_inst - lk * 0.010, y_top + 0.020)
                cx_l = 0.5 * float(np.interp(lz, zs_m, xr_m) + np.interp(lz, zs_m, xl_m))
                Vl, Fl = P(bevel(box(0.38 * inst_w, 0.0055, 0.010), 0.0012, 1), _m(cx_l, ly, lz, 0.26, 0, 0))
                D.add_mesh("shoe_trim", Vl, Fl, "#ecebe4" if style == "sneakers" else "#2a241e", f"foot_{s}", fab="cotton", ratio=1.0)
            cx_t = 0.5 * float(np.interp(z0 + 0.90 * fd, zs_m, xr_m) + np.interp(z0 + 0.90 * fd, zs_m, xl_m))
            xl_t = float(np.interp(z0 + 0.80 * fd, zs_m, xl_m))
            xr_t = float(np.interp(z0 + 0.80 * fd, zs_m, xr_m))
            toe_pts = [(xl_t + 0.004, y_hi + 0.003, z0 + 0.80 * fd),
                       (cx_t, y_hi + 0.005, z1 - 0.003),
                       (xr_t - 0.004, y_hi + 0.003, z0 + 0.80 * fd)]
            Vtc, Ftc = P(sweep(toe_pts, 0.0042, 5), _m())
            D.add_mesh("shoe_trim", Vtc, Ftc, sole_col if style == "sneakers" else "#161517", f"foot_{s}", fab="plastic", ratio=1.0)
            if style == "boots":
                for hk in range(2):
                    for ex in (1, -1):
                        Vh, Fh = P(sphere(0.0032, 6, 4), _m(cx_inst + ex * 0.022, ANKLE + 0.028 + hk * 0.026, z0 + 0.34 * fd))
                        D.add_mesh("buckle", Vh, Fh, "#b89c4c", f"foot_{s}", mat=0)
            Vc, Fc = P(cyl(0.048, 0.050, 0.016, 12), _m(cx_hb, y_collar - 0.006, z0 + 0.24 * fd))
            D.add_mesh("shoe_trim", Vc, Fc, "#1c1e22" if style == "boots" else sole_col, f"foot_{s}", fab="leather" if style == "boots" else "cotton", ratio=1.0)
        elif style == "dress":
            Vs, Fs = P(bevel(box(0.54 * inst_w, 0.005, 0.014), 0.0012, 1), _m(cx_inst, y_inst, inst_z, 0.24, 0, 0))
            D.add_mesh("shoe_trim", Vs, Fs, "#141212", f"foot_{s}", fab="leather", ratio=1.0)
            tz_c = z0 + 0.72 * fd
            ti = fp[np.abs(fp[:, 2] - tz_c) < 0.020]
            ty_c = max(float(ti[:, 1].max()) + 0.007 if len(ti) else (y_hi + 0.018), y_hi + 0.018)
            cx_ct = 0.5 * float(np.interp(tz_c, zs_m, xr_m) + np.interp(tz_c, zs_m, xl_m))
            w_ct = float(np.interp(tz_c, zs_m, xr_m) - np.interp(tz_c, zs_m, xl_m))
            Vct, Fct = P(bevel(box(0.62 * w_ct, 0.004, 0.008), 0.001, 1), _m(cx_ct, ty_c, tz_c, 0.20, 0, 0))
            D.add_mesh("shoe_trim", Vct, Fct, "#141212", f"foot_{s}", fab="leather", ratio=1.0)
        elif style == "clogs":
            Vc, Fc = P(bevel(box(0.72 * fw, 0.012, 0.016), 0.002, 1), _m(cx_hb, ANKLE * 0.54, z0 + 0.14 * fd))
            D.add_mesh("shoe_trim", Vc, Fc, "#1c1e22", f"foot_{s}", fab="plastic", ratio=1.0)


def lanyard(D, card_col="#ffffff", strap_col="#1e4682", holder_col=None, accent_col=None, show_card=True):
    """ID badge on chest hanging cleanly from neck lanyard cord over inner shirt or outer coat."""
    yc, zc = D.y["neck"] - 0.01, D.neck_z
    has_inner = any(p.name == "inner_top" for p in D.pieces)
    has_scarf = any(p.name == "scarf_knot" for p in D.pieces)
    over_pieces = ("collar", "inner_top", "scarf_knot", "scarf_red", "tie", "top", "vest", "lapel", "piping", "zipper")
    v_join = yc - (0.215 if has_scarf else 0.195)
    x_mid = 0.024 if has_inner else 0.042
    neck_pts = snap_front_over(D, [(-0.052, yc - 0.018, zc + 0.02), (0.0, yc + 0.01, zc - 0.06), (0.052, yc - 0.018, zc + 0.02)],
                               offset=0.0026, piece_names=over_pieces, z_min=D.neck_z - 0.01)
    fr_r = snap_front_over(D, [
        (0.0, v_join, zc + 0.16),
        (-0.012, v_join + 0.036, zc + 0.16),
        (-x_mid, yc - 0.112, zc + 0.16),
        (-0.040, yc - 0.058, zc + 0.14),
        (-0.050, yc - 0.032, zc + 0.08),
    ], offset=0.0026, piece_names=over_pieces, z_min=D.neck_z - 0.01)
    fr_l = snap_front_over(D, [
        (0.050, yc - 0.032, zc + 0.08),
        (0.040, yc - 0.058, zc + 0.14),
        (x_mid, yc - 0.112, zc + 0.16),
        (0.012, v_join + 0.036, zc + 0.16),
        (0.0, v_join, zc + 0.16),
    ], offset=0.0026, piece_names=over_pieces, z_min=D.neck_z - 0.01)
    pts_r = np.vstack([fr_r, neck_pts, fr_l])
    Vl, Fl = P(sweep(pts_r.tolist(), 0.0024, 5), _m())
    over_bvh = _front_bvh(D, over_pieces)
    Vl = [tuple(v) for v in lift_front_clear(Vl, over_bvh, min_gap=0.0014, z_min=D.neck_z - 0.006, y_max=yc - 0.008)]
    D.add_mesh("lanyard", Vl, Fl, strap_col, D.nearest_w(Vl), fab="cotton", ratio=1.0)
    if not show_card:
        return
    y_card = yc - (0.242 if has_scarf else 0.222)
    bp = snap_front_over(D, [(0.0, y_card, zc + 0.16)], offset=0.0042, piece_names=over_pieces)[0]
    Vt, Nt = trunk_pts(D, over_pieces, all_pieces=True)
    j = int(np.argmin(((Vt - bp) ** 2).sum(1)))
    nrm = Nt[j] / max(np.linalg.norm(Nt[j]), 1e-6)
    tilt_x = -atan2(nrm[1], max(nrm[2], 0.25)) * 0.70
    M_b = _m(*bp, tilt_x, 0.0, 0.0)
    hcol = holder_col or strap_col
    acol = accent_col or strap_col
    # Silver lanyard clasp clip + colored protective badge holder + crisp inner ID card & header stripe
    Vcl, Fcl = P(box(0.011, 0.010, 0.0065), M_b @ _m(0.0, 0.032, 0.001))
    Vh, Fh = P(bevel(box(0.048, 0.062, 0.0055), 0.0016, 1), M_b)
    Vc, Fc = P(box(0.040, 0.052, 0.0024), M_b @ _m(0.0, 0.0, 0.0026))
    Vhd, Fhd = P(box(0.038, 0.011, 0.0018), M_b @ _m(0.0, 0.018, 0.0036))
    Vph, Fph = P(box(0.013, 0.017, 0.0016), M_b @ _m(-0.010, -0.003, 0.0036))
    if over_bvh is not None:
        # Compute uniform minimum +Z shift so whole card + holder moves cleanly together as a rigid planar unit
        from mathutils import Vector
        need = 0.0
        for v in Vh + Vcl:
            h, _, _, _ = over_bvh.ray_cast(Vector((float(v[0]), float(v[1]), 0.5)), Vector((0.0, 0.0, -1.0)), 1.0)
            if h is not None and v[2] < float(h.z) + 0.0014:
                need = max(need, float(h.z) + 0.0014 - v[2])
        if need > 0.0:
            dz_shift = np.array([0.0, 0.0, need])
            Vcl = [tuple(np.asarray(v) + dz_shift) for v in Vcl]
            Vh = [tuple(np.asarray(v) + dz_shift) for v in Vh]
            Vc = [tuple(np.asarray(v) + dz_shift) for v in Vc]
            Vhd = [tuple(np.asarray(v) + dz_shift) for v in Vhd]
            Vph = [tuple(np.asarray(v) + dz_shift) for v in Vph]
    D.add_mesh("badge", Vcl, Fcl, "#c8ced6", "spine", mat=0, ratio=1.0)
    D.add_mesh("badge", Vh, Fh, hcol, "spine", mat=0, ratio=1.0)
    D.add_mesh("badge", Vc, Fc, card_col, "spine", mat=0, ratio=1.0)
    D.add_mesh("badge", Vhd, Fhd, acol, "spine", mat=0, ratio=1.0)
    D.add_mesh("badge", Vph, Fph, strap_col, "spine", mat=0, ratio=1.0)


def _build_flat_closed_strap(loop_pts: np.ndarray, nrms: np.ndarray, half_w: float, z_bot: float, z_top: float):
    """Extrude a dense closed bevel-free tailored flat ribbon along (loop_pts, outward nrms) with outward CCW quads."""
    n = len(loop_pts)
    V, F = [], []
    for k in range(n):
        p = loop_pts[k]
        nk = nrms[k] / max(float(np.linalg.norm(nrms[k])), 1e-6)
        tk = loop_pts[(k + 1) % n] - loop_pts[(k - 1) % n]
        tk = tk / max(float(np.linalg.norm(tk)), 1e-6)
        wk = np.cross(tk, nk)
        wk = wk / max(float(np.linalg.norm(wk)), 1e-6)
        p_out_l = p + wk * half_w + nk * z_top
        p_out_r = p - wk * half_w + nk * z_top
        p_in_r = p - wk * half_w + nk * z_bot
        p_in_l = p + wk * half_w + nk * z_bot
        V.extend([tuple(p_out_l), tuple(p_out_r), tuple(p_in_r), tuple(p_in_l)])
    for k in range(n):
        k2 = (k + 1) % n
        b0, b1 = 4 * k, 4 * k2
        for c in range(4):
            c2 = (c + 1) % 4
            F.append((b0 + c, b1 + c, b1 + c2, b0 + c2))
    return V, F


def cross_sash(D, col="#b5ec42", stripe_col="#eef2f5"):
    """Dense flat tailored Sam Browne cross-sash (CSGT) cleanly hugging right shoulder, chest, back, and left waist."""
    y_sh, y_ws, zc = D.y["shoulder"] + 0.068, D.y["waist"] + 0.016, D.neck_z
    n_h = 14
    front_pts, back_pts = [], []
    for k in range(n_h):
        u = k / (n_h - 1)
        x = -0.092 * (1.0 - u) + 0.146 * u - 0.016 * sin(pi * u)
        y = (y_sh - 0.014 * sin(0.5 * pi * u)) * (1.0 - u) + y_ws * u
        front_pts.append((x, y, zc + (0.04 if u < 0.10 else 0.16)))
    for k in range(1, n_h - 1):
        u = k / (n_h - 1)
        x = 0.146 * (1.0 - u) - 0.092 * u + 0.016 * sin(pi * u)
        y = y_ws * (1.0 - u) + (y_sh + 0.004) * u
        back_pts.append((x, y, zc - 0.16))
    sf = snap_on_trunk(D, front_pts, offset=0.0020, piece_names=("top", "epaulette", "pocket", "pocket_flap"), clamp_z_front=True, all_pieces=True)
    sb = snap_on_trunk(D, back_pts, offset=0.0020, piece_names=("top", "epaulette"), clamp_z_front=False, all_pieces=True)
    pts = np.vstack([sf, sb])
    bvh = _front_bvh(D, ("top", "epaulette", "pocket", "pocket_flap"), arm_limit=0.50, z_cut=-1.0)
    Vt, Nt = trunk_pts(D, ("top", "epaulette", "pocket", "pocket_flap"), all_pieces=True)
    from mathutils import Vector
    for _ in range(3):
        pts = 0.25 * np.roll(pts, 1, 0) + 0.50 * pts + 0.25 * np.roll(pts, -1, 0)
        for i in range(len(pts)):
            if bvh is not None:
                loc, nrm, _, _ = bvh.find_nearest(Vector(pts[i]))
                if loc is not None:
                    nv = np.array([float(nrm.x), float(nrm.y), float(nrm.z)], dtype=float)
                    nv /= max(float(np.linalg.norm(nv)), 1e-6)
                    pts[i] = np.array([float(loc.x), float(loc.y), float(loc.z)], dtype=float) + nv * 0.0018
                    continue
            j = int(np.argmin(((Vt - pts[i]) ** 2).sum(1)))
            nv = Nt[j] / max(float(np.linalg.norm(Nt[j])), 1e-6)
            pts[i] = Vt[j] + nv * 0.0020
    # Compute smooth outward surface normals along the closed strap
    nrms = np.empty_like(pts)
    for i in range(len(pts)):
        if bvh is not None:
            loc, nrm, _, _ = bvh.find_nearest(Vector(pts[i]))
            if loc is not None:
                nv = np.array([float(nrm.x), float(nrm.y), float(nrm.z)], dtype=float)
                nrms[i] = nv / max(float(np.linalg.norm(nv)), 1e-6)
                continue
        j = int(np.argmin(((Vt - pts[i]) ** 2).sum(1)))
        nrms[i] = Nt[j] / max(float(np.linalg.norm(Nt[j])), 1e-6)
    nrms = 0.25 * np.roll(nrms, 1, 0) + 0.50 * nrms + 0.25 * np.roll(nrms, -1, 0)
    Vs, Fs = _build_flat_closed_strap(pts, nrms, half_w=0.0175, z_bot=-0.0006, z_top=0.0024)
    D.add_mesh("sash_cross", Vs, Fs, col, D.nearest_w(Vs), fab="hivis", ratio=1.0)
    Vs2, Fs2 = _build_flat_closed_strap(pts, nrms, half_w=0.0068, z_bot=0.0020, z_top=0.0036)
    D.add_mesh("piping", Vs2, Fs2, stripe_col, D.nearest_w(Vs2), fab="plastic", ratio=1.0)


def satchel_bag(D, col="#6e543a", side=1):
    """Crossbody messenger/courier satchel bag slung cleanly across chest to opposite hip with flat BVH-snapped strap."""
    y_hip = D.y["waist"] - 0.05
    hp = snap_on_trunk(D, [(side * 0.165, y_hip, D.neck_z + 0.01)], offset=0.018, piece_names=("trousers", "vest", "top"))[0]
    Vb, Fb = P(bevel(box(0.058, 0.19, 0.22), 0.010, 2), _m(*hp, 0, 0, -side * 0.06))
    D.add_mesh("bag", Vb, Fb, col, "hips", fab="canvas", ratio=1.0)
    Vf, Ff = P(bevel(box(0.062, 0.11, 0.226), 0.008, 2), _m(*(hp + [side * 0.004, 0.042, 0.0]), 0, 0, -side * 0.06))
    D.add_mesh("pocket_flap", Vf, Ff, col, "hips", fab="canvas", ratio=1.0)
    # Dense 26-pt flat crossbody ribbon hugged smoothly over vest/top/trousers into bag top seam
    y_sh = D.y["shoulder"] + 0.070
    front_raw, back_raw = [], []
    n_h = 13
    for k in range(n_h):
        u = k / (n_h - 1)
        x = (-side * 0.085) * (1.0 - u) + hp[0] * u
        y = y_sh * (1.0 - u) + (hp[1] + 0.082) * u - 0.025 * sin(pi * u)
        z = (D.neck_z + 0.04) * (1.0 - u) + (hp[2] + 0.04) * u + 0.13 * sin(pi * u)
        front_raw.append((x, y, z))
    for k in range(1, n_h - 1):
        u = k / (n_h - 1)
        x = hp[0] * (1.0 - u) + (-side * 0.085) * u
        y = (hp[1] + 0.082) * (1.0 - u) + y_sh * u - 0.022 * sin(pi * u)
        z = (hp[2] - 0.04) * (1.0 - u) + (D.neck_z - 0.05) * u - 0.12 * sin(pi * u)
        back_raw.append((x, y, z))
    st_f = snap_on_trunk(D, front_raw, offset=0.0020, piece_names=("vest", "top", "trousers"), clamp_z_front=True, all_pieces=True)
    st_b = snap_on_trunk(D, back_raw, offset=0.0020, piece_names=("vest", "top", "trousers"), all_pieces=True)
    # Pin strap ends directly to the bag top edge so no chord gap opens above the bag
    st_f[-1] = np.array([hp[0], hp[1] + 0.082, hp[2] + 0.04], dtype=float)
    st_b[0] = np.array([hp[0], hp[1] + 0.082, hp[2] - 0.04], dtype=float)
    pts = np.vstack([st_f, st_b])
    Vt, Nt = trunk_pts(D, ("vest", "top", "trousers"), all_pieces=True)
    nrms = np.empty_like(pts)
    for i in range(len(pts)):
        j = int(np.argmin(((Vt - pts[i]) ** 2).sum(1)))
        nrms[i] = Nt[j] / max(float(np.linalg.norm(Nt[j])), 1e-6)
    nrms = 0.25 * np.roll(nrms, 1, 0) + 0.50 * nrms + 0.25 * np.roll(nrms, -1, 0)
    Vs, Fs = _build_flat_closed_strap(pts, nrms, half_w=0.0135, z_bot=-0.0005, z_top=0.0022)
    D.add_mesh("strap", Vs, Fs, "#4a3828", D.nearest_w(Vs), fab="canvas", ratio=1.0)


def delivery_box(D, col="#e85824", trim="#22252b"):
    """Square insulated thermal delivery backpack mounted cleanly behind shoulders (`shipper`)."""
    top_p = next((p for p in reversed(D.pieces) if p.name in ("top", "vest")), None)
    S = top_p.V if top_p is not None else D.V[D.B.body]
    z_bk = float(S[np.abs(S[:, 1] - D.y["waist"] - 0.12) < 0.08, 2].min())
    yc = D.y["waist"] + 0.12
    zc = z_bk - 0.128
    Vb, Fb = P(bevel(box(0.28, 0.34, 0.25), 0.016, 2), _m(0.0, yc, zc))
    D.add_mesh("backpack", Vb, Fb, col, "spine", fab="raincoat", ratio=1.0)
    Vt, Ft = P(bevel(box(0.286, 0.028, 0.256), 0.006, 2), _m(0.0, yc + 0.12, zc))
    D.add_mesh("piping", Vt, Ft, trim, "spine", fab="plastic", ratio=1.0)
    for sx in (1, -1):
        p_top = snap_on_trunk(D, [(sx * 0.105, yc + 0.14, z_bk),
                                  (sx * 0.085, D.y["shoulder"] + 0.072, D.neck_z + 0.01)], offset=0.0105, piece_names=("vest", "top"))
        p_fr = snap_on_trunk(D, [(sx * 0.095, D.y["neck"] - 0.09, D.neck_z + 0.14),
                                 (sx * 0.108, D.y["neck"] - 0.17, D.neck_z + 0.14)], offset=0.0125, piece_names=("vest", "top"), clamp_z_front=True)
        p_bot = snap_on_trunk(D, [(sx * 0.122, D.y["waist"] + 0.04, D.neck_z - 0.02),
                                  (sx * 0.112, yc - 0.11, z_bk)], offset=0.0105, piece_names=("vest", "top"))
        pts = np.vstack([[(sx * 0.124, yc + 0.14, zc + 0.120)], p_top, p_fr, p_bot, [(sx * 0.124, yc - 0.11, zc + 0.120)]])
        Vs, Fs = P(sweep(pts.tolist(), 0.0085, 6), _m())
        D.add_mesh("strap", Vs, Fs, trim, D.nearest_w(Vs), fab="canvas", ratio=1.0)


def dslr_camera(D):
    """3D DSLR camera with protruding lens slung over neck onto sternum (`artist_photographer`)."""
    lanyard(D, card_col="#1a1c20", strap_col="#1e2024", show_card=False)
    cp = snap_on_trunk(D, [(0.0, D.y["neck"] - 0.22, D.neck_z + 0.16)], offset=0.026, piece_names=("vest", "top"), clamp_z_front=True)[0]
    Vc, Fc = P(bevel(box(0.088, 0.056, 0.046), 0.005, 2), _m(*cp))
    D.add_mesh("camera", Vc, Fc, "#1c1e22", "spine", fab="plastic", ratio=1.0)
    Vl, Fl = P(cyl(0.022, 0.024, 0.042, 12), _m(*(cp + [0.0, -0.003, 0.034]), pi / 2, 0, 0))
    D.add_mesh("camera", Vl, Fl, "#282c32", "spine", mat=0, ratio=1.0)
    Vg, Fg = P(cyl(0.017, 0.017, 0.005, 10), _m(*(cp + [0.0, -0.003, 0.054]), pi / 2, 0, 0))
    D.add_mesh("camera", Vg, Fg, "#264666", "spine", mat=0, ratio=1.0)


def shoulder_towel(D, col="#ebe6dc", side=-1, checkered=False):
    """Draped cotton work towel hugging shoulder crest curvature (`cyclo_driver`, `porter`)."""
    ys_chest = D.y["neck"] - 0.145
    y_sh = D.y["shoulder"] + 0.068
    raw_mid = []
    n_len = 21
    for k in range(n_len):
        u = k / (n_len - 1)
        if u <= 0.5:
            t = u * 2.0
            y_k = ys_chest * (1.0 - t) + y_sh * t
            z_k = (D.neck_z + 0.14) * (1.0 - t) + (D.neck_z + 0.02) * t + 0.04 * sin(pi * t)
        else:
            t = (u - 0.5) * 2.0
            y_k = y_sh * (1.0 - t) + (ys_chest - 0.01) * t
            z_k = (D.neck_z + 0.02) * (1.0 - t) + (D.neck_z - 0.14) * t - 0.04 * sin(pi * t)
        raw_mid.append((side * 0.094, y_k, z_k))
    grid_pts = []
    for k, (xm, ym, zm) in enumerate(raw_mid):
        row = snap_on_trunk(D, [(xm + dx, ym, zm) for dx in (-0.026, 0.0, 0.026)], offset=0.0056, piece_names=("top",))
        row[1] = snap_on_trunk(D, [(xm, ym, zm)], offset=0.0070, piece_names=("top",))[0]
        grid_pts.append(row)
    Vt_g = [tuple(pt) for rw in grid_pts for pt in rw]
    # Keep every towel vertex strictly proud of top scapulae/shoulder surface
    bvh_tw = _trunk_bvh(D, ("top",), arm_limit=0.55)
    if bvh_tw is not None:
        from mathutils import Vector
        Vt_top, Nt_top = trunk_pts(D, ("top",))
        for vi_w in range(len(Vt_g)):
            pw = np.asarray(Vt_g[vi_w], dtype=float)
            loc, hn, _, _ = bvh_tw.find_nearest(Vector((float(pw[0]), float(pw[1]), float(pw[2]))))
            if loc is not None:
                loc_a = np.array([float(loc.x), float(loc.y), float(loc.z)], dtype=float)
                jw = int(np.argmin(((Vt_top - loc_a) ** 2).sum(1)))
                nw = Nt_top[jw] / max(float(np.linalg.norm(Nt_top[jw])), 1e-6)
                dw = float(np.dot(pw - loc_a, nw))
                if dw < 0.0054:
                    pw = loc_a + nw * 0.0054
                    Vt_g[vi_w] = tuple(pw)
    Ft_g = [(k * 3 + c, k * 3 + c + 1, (k + 1) * 3 + c + 1, (k + 1) * 3 + c) for k in range(n_len - 1) for c in range(2)]
    Vt, Ft = two_sided(Vt_g, Ft_g, back=0.0018)
    D.add_mesh("towel", Vt, Ft, col, D.nearest_w(Vt), fab="cotton", ratio=1.0)
    if checkered:
        tp = D.pieces[-1]
        chk = np.where((np.floor(tp.V[:, 0] * 60) + np.floor(tp.V[:, 1] * 60) + np.floor(tp.V[:, 2] * 60)) % 2 == 0, 1.0, 0.42)
        tp.C *= chk[:, None]


def hand_briefcase(D, col="#221e1b"):
    """Leather briefcase gripped cleanly in right hand (`businessman`), safe above ground and clear of thigh."""
    x, y, z = REST["hand_R"][0], REST["hand_R"][1] - GRIP, REST["hand_R"][2]
    yb = max(0.36, y - 0.13)
    Vb, Fb = P(bevel(box(0.072, 0.25, 0.34), 0.012, 2), _m(x - 0.022, yb, z))
    Vh, Fh = P(bevel(box(0.022, 0.04, 0.095), 0.004, 2), _m(x - 0.008, max(0.49, y + 0.005), z))
    # Bridge straps spanning handle ends to top corners so briefcase & grip weld cleanly within <1cm of palm
    V_all = list(Vb) + list(Vh)
    n_b = len(Vb)
    F_all = [tuple(f) for f in Fb] + [tuple(int(i) + n_b for i in f) for f in Fh]
    V_br, F_br = P(box(0.024, 0.016, 0.30), _m(x - 0.015, yb + 0.125, z))
    n_br = len(V_all)
    V_all += list(V_br)
    F_all += [tuple(int(i) + n_br for i in f) for f in F_br]
    D.add_mesh("bag", V_all, F_all, col, "hand_R", mat=0, ratio=1.0)


def hand_blueprint(D, col="#f2f3f5"):
    """Rolled architectural blueprint cylinder gripped forward-down cleanly in right hand (`engineer`)."""
    x, y, z = REST["hand_R"][0], REST["hand_R"][1] - GRIP, REST["hand_R"][2]
    m_bp = _m(x - 0.003, max(0.45, y - 0.008), z + 0.028, 1.15, 0, -0.06)
    V1, F1 = P(cyl(0.024, 0.024, 0.21, 10), m_bp @ _m(0, -0.105, 0))
    V2, F2 = P(cyl(0.024, 0.024, 0.21, 10), m_bp @ _m(0, 0.105, 0))
    n1 = len(V1)
    D.add_mesh("bag", list(V1) + list(V2), [tuple(f) for f in F1] + [tuple(int(i) + n1 for i in f) for f in F2], col, "hand_R", mat=0, ratio=1.0)
    Vb, Fb = P(cyl(0.026, 0.026, 0.024, 10), m_bp)
    D.add_mesh("band", Vb, Fb, "#c82828", "hand_R", mat=0, ratio=1.0)


def hand_folder(D, col="#7e5b40"):
    """Lesson binder/folder gripped cleanly along outer right palm/fingers (`teacher_f`, `teacher_m`)."""
    x, y, z = REST["hand_R"][0], REST["hand_R"][1] - GRIP, REST["hand_R"][2]
    yf = max(0.42, y - 0.045)
    Vf, Ff = P(bevel(box(0.024, 0.25, 0.20), 0.004, 1), _m(x + 0.003, yf, z + 0.020, 0.0, 0.0, -0.06))
    # Spine rib inside palm grip so folder attaches within <8mm of hand_R
    Vs, Fs = P(bevel(box(0.028, 0.045, 0.14), 0.003, 1), _m(x + 0.007, y - 0.002, z + 0.015, 0.0, 0.0, -0.06))
    V_f = list(Vf) + list(Vs); n_f = len(Vf)
    F_f = [tuple(f) for f in Ff] + [tuple(int(i) + n_f for i in f) for f in Fs]
    D.add_mesh("bag", V_f, F_f, col, "hand_R", mat=0, ratio=1.0)


def hand_clipboard(D, board_col="#3a3028", paper_col="#f3f2ec", clip_col="#c6ccd4"):
    """Clinical / inspection clipboard with silver spring clip & white form gripped cleanly outside coats."""
    x, y, z = REST["hand_R"][0], REST["hand_R"][1] - GRIP, REST["hand_R"][2]
    yc = max(0.44, y - 0.045)
    Vb, Fb = P(bevel(box(0.012, 0.24, 0.18), 0.003, 1), _m(x - 0.004, yc, z + 0.022, 0.0, 0.0, -0.08))
    D.add_mesh("bag", Vb, Fb, board_col, "hand_R", mat=0, ratio=1.0)
    Vp, Fp = P(box(0.004, 0.20, 0.155), _m(x - 0.011, yc - 0.005, z + 0.022, 0.0, 0.0, -0.08))
    D.add_mesh("clipboard_paper", Vp, Fp, paper_col, "hand_R", mat=0, ratio=1.0)
    Vc, Fc = P(bevel(box(0.008, 0.026, 0.065), 0.0015, 1), _m(x - 0.013, yc + 0.105, z + 0.022, 0.0, 0.0, -0.08))
    D.add_mesh("badge", Vc, Fc, clip_col, "hand_R", mat=0, ratio=1.0)


def chest_pockets(D, col=W, tint=1, fab="cotton", flaps=True, pens=False, side="both", piece_names=("top",)):
    """Curved 3D chest pockets (conformed grid welt + optional flaps & pens) hugged onto dress/work shirts."""
    py = D.y["neck"] - 0.188
    sides = (1, -1) if side == "both" else ((1,) if side in ("L", 1) else (-1,))
    for sx in sides:
        xs_pk = np.linspace(sx * 0.060, sx * 0.108, 4)
        if sx < 0:
            xs_pk = xs_pk[::-1]
        ys_pk = np.linspace(py - 0.028, py + 0.026, 3)
        g_pk = snap_on_trunk(D, [(xp, yp, D.neck_z + 0.16) for yp in ys_pk for xp in xs_pk], offset=0.0014, piece_names=piece_names, clamp_z_front=True)
        Fp_g = [(j * 4 + i, j * 4 + i + 1, (j + 1) * 4 + i + 1, (j + 1) * 4 + i) for j in range(2) for i in range(3)]
        Vp, Fp = two_sided(g_pk.tolist(), Fp_g, back=0.0022)
        D.add_mesh("pocket", Vp, Fp, col, D.nearest_w(Vp), tint=tint, fab=fab, ratio=1.0)
        if flaps:
            xs_fl = np.linspace(sx * 0.058, sx * 0.110, 4)
            if sx < 0:
                xs_fl = xs_fl[::-1]
            ys_fl = np.linspace(py + 0.014, py + 0.032, 2)
            g_fl = snap_on_trunk(D, [(xp, yp, D.neck_z + 0.16) for yp in ys_fl for xp in xs_fl], offset=0.0024, piece_names=piece_names, clamp_z_front=True)
            Vf, Ff = two_sided(g_fl.tolist(), [(i, i + 1, 5 + i, 4 + i) for i in range(3)], back=0.0022)
            D.add_mesh("pocket_flap", Vf, Ff, col, D.nearest_w(Vf), tint=tint, fab=fab, ratio=1.0)
            bp_fl = snap_on_trunk(D, [(sx * 0.084, py + 0.020, D.neck_z + 0.16)], offset=0.0028, piece_names=piece_names, clamp_z_front=True)[0]
            Vb, Fb = P(sphere(0.0034, 6, 4), _m(*bp_fl, 0, 0, 0, 1.0, 1.0, 0.45))
            D.add_mesh("pocket_btn", Vb, Fb, "#dcd6c8", "spine", mat=0)
        else:
            xs_wl = np.linspace(sx * 0.059, sx * 0.109, 4)
            if sx < 0:
                xs_wl = xs_wl[::-1]
            ys_wl = np.linspace(py + 0.020, py + 0.030, 2)
            g_wl = snap_on_trunk(D, [(xp, yp, D.neck_z + 0.16) for yp in ys_wl for xp in xs_wl], offset=0.0022, piece_names=piece_names, clamp_z_front=True)
            Vw, Fw = two_sided(g_wl.tolist(), [(i, i + 1, 5 + i, 4 + i) for i in range(3)], back=0.0020)
            D.add_mesh("pocket_flap", Vw, Fw, col, D.nearest_w(Vw), tint=tint, fab=fab, ratio=1.0)
        if pens and (sx > 0 or side != "both"):
            pt = snap_on_trunk(D, [(sx * 0.084, py, D.neck_z + 0.16)], offset=0.0024, piece_names=piece_names, clamp_z_front=True)[0]
            for k, pc in enumerate(("#1a4d94", "#c82c2c")):
                px_off = (k - 0.5) * 0.013
                Vpn, Fpn = P(cyl(0.0032, 0.0028, 0.044, 6), _m(*(pt + [px_off, 0.030, 0.0018]), -0.05, sx * 0.18, -0.06 * sx))
                D.add_mesh("badge", Vpn, Fpn, pc, "spine", mat=0, ratio=1.0)
                Vcl, Fcl = P(box(0.0022, 0.020, 0.0026), _m(*(pt + [px_off, 0.028, 0.0044]), -0.05, sx * 0.18, -0.06 * sx))
                D.add_mesh("badge", Vcl, Fcl, "#d4d8de", "spine", mat=0, ratio=1.0)


def whistle_cord(D, cord_col="#e4e8ee", tip_col="#d0d6de"):
    """Uniform whistle lanyard cord routed snugly from left shoulder epaulette cleanly to left chest pocket."""
    ys = np.linspace(D.y["shoulder"] + 0.055, D.y["neck"] - 0.168, 7)
    xs = np.linspace(0.115, 0.082, 7)
    zs = [D.neck_z + (0.03 if k == 0 else 0.16) for k in range(7)]
    pts_w = snap_on_trunk(D, list(zip(xs, ys, zs)), offset=0.0022, piece_names=("top",), clamp_z_front=True)
    pts_w[0] = snap_on_trunk(D, [(0.115, D.y["shoulder"] + 0.055, D.neck_z + 0.03)], offset=0.0022, piece_names=("top",))[0]
    Vw, Fw = P(sweep(pts_w.tolist(), 0.0028, 5), _m())
    D.add_mesh("whistle_cord", Vw, Fw, cord_col, D.nearest_w(Vw), fab="cotton", ratio=1.0)
    Vt, Ft = P(cyl(0.0055, 0.0055, 0.018, 6), _m(*(pts_w[-1] + [0.0, -0.004, 0.002])))
    D.add_mesh("chest_badge", Vt, Ft, tip_col, "spine", mat=0, ratio=1.0)


def neck_scarf(D, col="#c42b38", accent="#e8c85a", chef_style=False):
    """Tailored knotted silk neckerchief (bank teller / office blouse bow / chef kerchief)."""
    base_piece = "inner_top" if any(p.name == "inner_top" for p in D.pieces) else "top"
    has_collar = any(p.name == "collar" for p in D.pieces)
    r_nk = D.neck_r + (0.019 if has_collar else 0.016)
    y_nk = D.y["neck"] - (0.005 if has_collar else 0.012)
    raw_ring = [(r_nk * sin(2 * pi * k / 24), y_nk - 0.010 * max(0.0, cos(2 * pi * k / 24)), D.neck_z + r_nk * cos(2 * pi * k / 24)) for k in range(24)]
    pts = snap_on_trunk(D, raw_ring, offset=0.0046, piece_names=("collar", base_piece), all_pieces=True)
    pts[:, 1] = np.maximum(pts[:, 1], D.y["neck"] - 0.042)
    V_r, F_r = P(sweep(pts.tolist(), 0.0052, 5), _m())
    D.add_mesh("scarf_red", V_r, F_r, col, D.nearest_w(V_r), fab="silk", ratio=1.0)
    pts_f = pts[pts[:, 2] > D.neck_z]
    front = pts_f[np.argmin(np.abs(pts_f[:, 0]))].copy() if len(pts_f) else pts[np.argmax(pts[:, 2])].copy()
    front[0] = 0.0
    Vk, Fk = P(sphere(0.011, 8, 5), _m(front[0], front[1] - 0.006, front[2] + 0.005, 0, 0, 0, 1.1, 0.85, 0.75))
    D.add_mesh("scarf_knot", Vk, Fk, col, "spine", fab="silk", ratio=1.0)
    for sx in (1, -1):
        drop = 0.048 if chef_style else 0.068
        raw_t = [(sx * (0.007 + k * 0.005), front[1] - 0.008 - k * (drop / 3.0), front[2] + 0.02) for k in range(4)]
        sn = snap_on_trunk(D, raw_t, offset=0.0055, clamp_z_front=True)
        Vt = []
        for k, pk in enumerate(sn):
            hw = 0.009 + k * 0.0025
            Vt.extend([(pk[0] - hw, pk[1], pk[2]), (pk[0] + hw, pk[1], pk[2])])
        Ft = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(3)]
        Vt, Ft = two_sided(Vt, Ft, back=0.0025)
        D.add_mesh("scarf_tails", Vt, Ft, accent if (chef_style and sx < 0) else col, D.nearest_w(Vt), fab="silk", ratio=1.0)


def dress_skirt(D, col=W, tint=2, fab="wool", length="knee"):
    """Tailored office/service skirt hanging smoothly from waist cleanly above or below knees."""
    skirt = _HELPERS["skirt"]
    y1 = D.y["knee"] + (0.045 if length == "knee" else -0.06)
    skirt(D, D.y["waist"] - 0.01, y1, col, tint=tint, off=0.016, flare=0.022 if length == "knee" else 0.040, fab=fab, rows=10, cols=22)


def sleeve_cuff(D, col=W, tint=1, fab="cotton", y_cuff=None, h=0.024, out=0.0038):
    """Crisp rolled or rib-knit sleeve cuff rings fitted around both forearms/wrists."""
    top_p = next((p for p in reversed(D.pieces) if p.name == "top"), None)
    V_src = top_p.V if top_p is not None else D.V[D.B.body]
    yc = y_cuff if y_cuff is not None else (D.y["wrist"] + 0.036)
    for s in ("L", "R"):
        sx = 1.0 if s == "L" else -1.0
        sl = V_src[(np.abs(V_src[:, 1] - yc) < 0.026) & (V_src[:, 0] * sx > 0.08)]
        if len(sl) < 6:
            Vb = D.V[D.B.body]
            sl = Vb[(np.abs(Vb[:, 1] - yc) < 0.026) & (Vb[:, 0] * sx > 0.08)]
        if len(sl) < 6:
            continue
        cx, cz = float(sl[:, 0].mean()), float(sl[:, 2].mean())
        V_c, F_c = [], []
        n_s = 12
        for i in range(n_s):
            a = 2 * pi * i / n_s
            da = np.abs((np.arctan2(sl[:, 0] - cx, sl[:, 2] - cz) - a + pi) % (2 * pi) - pi)
            near = da < 0.42
            r = (float(np.hypot(sl[near, 0] - cx, sl[near, 2] - cz).max()) if near.any() else float(np.hypot(sl[:, 0] - cx, sl[:, 2] - cz).mean())) + out
            V_c.extend([(cx + r * sin(a), yc - h * 0.5, cz + r * cos(a)),
                        (cx + r * sin(a), yc + h * 0.5, cz + r * cos(a))])
        for i in range(n_s):
            i2 = (i + 1) % n_s
            F_c.append((2 * i, 2 * i2, 2 * i2 + 1, 2 * i + 1))
        V_c, F_c = two_sided(V_c, F_c, back=0.002)
        D.add_mesh("cuff", V_c, F_c, col, f"forearm_{s}", tint=tint, fab=fab, ratio=1.0)


def wristwatch(D, side="L", band_col="#23252a", case_col="#c6cad0", dial_col="#eef0f2", smart=False):
    """Slim wristwatch or smartwatch fitted snugly onto wrist (band + beveled metallic case + dial)."""
    B = D.B
    sx = 1.0 if side == "L" else -1.0
    yc = D.y["wrist"] + 0.022
    w_arm = B.W18[B.body, HU.BI[f"forearm_{side}"]] + B.W18[B.body, HU.BI[f"hand_{side}"]]
    sl = D.V[B.body][(w_arm > 0.45) & (np.abs(D.V[B.body, 1] - yc) < 0.018)]
    if len(sl) < 6:
        return
    cx, cz = float(sl[:, 0].mean()), float(sl[:, 2].mean())
    n_s = 12
    h_b = 0.011
    V_w, F_w = [], []
    rx_out = 0.0
    for i in range(n_s):
        a = 2 * pi * i / n_s
        da = np.abs((np.arctan2(sl[:, 0] - cx, sl[:, 2] - cz) - a + pi) % (2 * pi) - pi)
        near = da < 0.45
        r = (float(np.hypot(sl[near, 0] - cx, sl[near, 2] - cz).max()) if near.any() else float(np.hypot(sl[:, 0] - cx, sl[:, 2] - cz).mean())) + 0.0024
        if abs(sin(a)) > 0.85 and sx * sin(a) > 0:
            rx_out = max(rx_out, r)
        V_w.extend([(cx + r * sin(a), yc - h_b * 0.5, cz + r * cos(a)),
                    (cx + r * sin(a), yc + h_b * 0.5, cz + r * cos(a))])
    for i in range(n_s):
        i2 = (i + 1) % n_s
        F_w.append((2 * i, 2 * i2, 2 * i2 + 1, 2 * i + 1))
    V_w, F_w = two_sided(V_w, F_w, back=0.0018)
    D.add_mesh("watch_band", V_w, F_w, band_col, f"forearm_{side}", fab="leather" if not smart else "plastic", ratio=1.0)
    wx = cx + sx * (max(rx_out, 0.025) + 0.0015)
    if smart:
        Vc, Fc = P(bevel(box(0.005, 0.020, 0.018), 0.0014, 1), _m(wx, yc, cz + 0.002))
        D.add_mesh("watch_case", Vc, Fc, case_col, f"forearm_{side}", mat=0, ratio=1.0)
        Vd, Fd = P(box(0.002, 0.015, 0.013), _m(wx + sx * 0.0020, yc, cz + 0.002))
        D.add_mesh("watch_dial", Vd, Fd, dial_col, f"forearm_{side}", mat=0, ratio=1.0)
    else:
        Vc, Fc = P(cyl(0.0115, 0.0120, 0.0045, 10), _m(wx, yc, cz + 0.002, 0, 0, sx * pi / 2))
        D.add_mesh("watch_case", Vc, Fc, case_col, f"forearm_{side}", mat=0, ratio=1.0)
        Vd, Fd = P(cyl(0.0090, 0.0090, 0.0015, 10), _m(wx + sx * 0.0020, yc, cz + 0.002, 0, 0, sx * pi / 2))
        D.add_mesh("watch_dial", Vd, Fd, dial_col, f"forearm_{side}", mat=0, ratio=1.0)


def zipper_pull(D, pt, col="#c2c7ce", tab_col="#23262c"):
    """Metallic zipper slider body & dangling pull tab seated cleanly at top of a front jacket zipper."""
    p = np.asarray(pt, dtype=float)
    Vs, Fs = P(bevel(box(0.010, 0.012, 0.006), 0.0015, 1), _m(*(p + [0.0, 0.0, 0.0035])))
    D.add_mesh("zipper_pull", Vs, Fs, col, "spine", mat=0, ratio=1.0)
    Vt, Ft = P(bevel(box(0.007, 0.018, 0.0035), 0.0008, 1), _m(*(p + [0.0, -0.011, 0.0055]), -0.22, 0, 0))
    D.add_mesh("zipper_pull", Vt, Ft, tab_col, "spine", mat=0, ratio=1.0)
