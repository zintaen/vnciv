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


def snap_on_trunk(D, pts, offset=0.004, piece_names=("top",), clamp_z_front=False, all_pieces=False):
    """Project (N, 3) points onto nearest torso garment surface + outward normal offset."""
    Vt, Nt = trunk_pts(D, piece_names, all_pieces=all_pieces)
    pts = np.asarray(pts, dtype=float)
    out = np.empty_like(pts)
    front_m = Vt[:, 2] > D.neck_z
    for i, p in enumerate(pts):
        if clamp_z_front and front_m.any():
            cand, cand_n = Vt[front_m], Nt[front_m]
            d2 = (cand[:, 0] - p[0]) ** 2 + (cand[:, 1] - p[1]) ** 2
            top4 = np.argsort(d2)[:min(4, len(cand))]
            w = 1.0 / np.maximum(np.sqrt(d2[top4]), 1e-4)
            w /= w.sum()
            surf = (cand[top4] * w[:, None]).sum(0)
            nrm = (cand_n[top4] * w[:, None]).sum(0)
            nrm /= max(np.linalg.norm(nrm), 1e-6)
            out[i] = np.array([p[0], p[1], surf[2]]) + nrm * offset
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
    D.garment(
        "trousers",
        D.bottom(waist or D.y["waist"] - 0.01, cuff or (ANKLE + 0.042)),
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
    hem_out = D.y["waist"] - (0.036 if skirt_len > 0.02 else (0.068 if waistcoat else 0.085))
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
        out_m &= (D.arm < 0.42)
    D.garment("top", out_m, outer_col, tint=outer_tint, off=0.022, cover=False,
              hem_flare=(D.y["waist"], hem_out, 0.010), ratio=0.85, smooth=4,
              cloth_sim=False, solidify=0.0, fab=outer_fab, open_front=True)
    D.skin_tuck |= out_m & ~D.armhole_keep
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
        tr_b = D.inbody & (D.arm < 0.45)
        Vb, Nb = D.V[tr_b], D.N[tr_b]
        mask_out = np.ones(len(top_p.V), bool) if waistcoat else ((D.arm[top_p.src] < 0.55) if top_p.src is not None else np.ones(len(top_p.V), bool))
        for idx_o in np.nonzero(mask_out)[0]:
            p = top_p.V[idx_o]
            j = int(np.argmin(((Vb - p) ** 2).sum(1)))
            dist = float(((p - Vb[j]) * Nb[j]).sum())
            min_clr = 0.0275 if (waistcoat or (p[2] > D.neck_z + 0.03 and abs(p[0]) < cut_w + 0.06)) else 0.0245
            if dist < min_clr:
                top_p.V[idx_o] += Nb[j] * (min_clr - dist)
        if in_p is not None:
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
                        if dist_in < 0.0115:
                            top_p.V[idx_o] += Nt_in[j_in] * (0.0115 - dist_in)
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
        lap_in = snap_front_over(D, pts_in, offset=0.0180, piece_names=("inner_top",), z_min=D.neck_z)
        lap_in_t = snap_front_over(D, pts_in, offset=0.0068, piece_names=("top",), z_min=D.neck_z)
        lap_in[:, 2] = np.maximum(lap_in[:, 2], lap_in_t[:, 2])
        lap_mid = snap_front_over(D, pts_mid, offset=0.0195, piece_names=("inner_top",), z_min=D.neck_z)
        lap_mid_t = snap_front_over(D, pts_mid, offset=0.0074, piece_names=("top",), z_min=D.neck_z)
        lap_mid[:, 2] = np.maximum(lap_mid[:, 2], lap_mid_t[:, 2])
        lap_out = snap_front_over(D, pts_out, offset=0.0210, piece_names=("inner_top",), z_min=D.neck_z)
        lap_out_t = snap_front_over(D, pts_out, offset=0.0080, piece_names=("top",), z_min=D.neck_z)
        lap_out[:, 2] = np.maximum(lap_out[:, 2], lap_out_t[:, 2])
        n_st = len(pts_in)
        Vl_f = np.vstack([lap_in, lap_mid, lap_out])
        if bvh_top_front is not None:
            Vl_f = lift_front_clear(Vl_f, bvh_top_front, min_gap=0.0055, z_min=D.neck_z)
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
            Vl_f = lift_front_clear(Vl_f, bvh_top_front, min_gap=0.0052, z_min=D.neck_z)
        Vl, Fl = two_sided([tuple(p) for p in Vl_f], Fl, back=0.0028)
        D.add_mesh("lapel", Vl, Fl, lcol, D.nearest_w(Vl), tint=ltint, fab=outer_fab, ratio=1.0)
        if lapel_trim:
            lap_out_post = Vl_f[2 * n_st:]
            pip_pts = lap_out_post + np.array([sx * 0.0012, 0.0, 0.0026])
            Vlt, Flt = P(sweep(pip_pts.tolist(), 0.0030, 6), _m())
            try:
                from mathutils import Vector
                from mathutils.bvhtree import BVHTree
                bvh_lap_post = BVHTree.FromPolygons([Vector(v) for v in Vl], Fl)
                Vlt = [tuple(v) for v in lift_front_clear(Vlt, bvh_lap_post, min_gap=0.0012, z_min=D.neck_z)]
            except ImportError:
                pass
            D.add_mesh("piping", Vlt, Flt, lapel_trim, D.nearest_w(Vlt), fab="cotton", ratio=1.0)
    # 5. Twin hip/chest flap pockets & blazer buttons
    for sx in (1, -1):
        pk_p = snap_on_trunk(D, [(sx * 0.092, D.y["waist"] + 0.015, D.neck_z + 0.16)], offset=0.0035, clamp_z_front=True)[0]
        V_pk, F_pk = P(bevel(box(0.056, 0.022, 0.009), 0.002, 1), _m(*pk_p, 0, sx * 0.18, 0))
        D.add_mesh("pocket_flap", V_pk, F_pk, outer_col, D.nearest_w(V_pk), tint=outer_tint, fab=outer_fab, ratio=1.0)
    # Breast welt pocket with crisp folded handkerchief accent on suit blazers / waistcoats
    if tie_col and not skirt_len:
        wp_p = snap_front_over(D, [(0.086, D.y["neck"] - 0.145, D.neck_z + 0.16)], offset=0.0072, piece_names=("top", "lapel"))[0]
        V_wp, F_wp = P(bevel(box(0.046, 0.014, 0.007), 0.0018, 1), _m(*wp_p, 0, 0.18, 0.04))
        V_sq, F_sq = P(bevel(box(0.028, 0.010, 0.005), 0.0012, 1), _m(*(wp_p + [0.0, 0.008, 0.001]), 0, 0.18, 0.08))
        bvh_wp = _front_bvh(D, ("top", "lapel"))
        V_wp = [tuple(v) for v in lift_front_clear(V_wp, bvh_wp, min_gap=0.0020, z_min=D.neck_z)]
        V_sq = [tuple(v) for v in lift_front_clear(V_sq, bvh_wp, min_gap=0.0025, z_min=D.neck_z)]
        D.add_mesh("pocket_flap", V_wp, F_wp, outer_col, D.nearest_w(V_wp), tint=outer_tint, fab=outer_fab, ratio=1.0)
        D.add_mesh("badge", V_sq, F_sq, tie_col, "spine", fab="silk", ratio=1.0)
    if double_breasted:
        for sx in (-0.032, 0.032):
            pts = snap_on_trunk(D, [(sx, D.y["neck"] - 0.15 - 0.058 * k, D.neck_z + 0.16) for k in range(4)], offset=0.0035, clamp_z_front=True)
            for bp in pts:
                Vb, Fb = P(sphere(0.006, 6, 4), _m(*bp, 0, 0, 0, 1.0, 1.0, 0.55))
                D.add_mesh("button", Vb, Fb, "#dcdad0", "spine", mat=0)
    elif not waistcoat:
        for bp in snap_on_trunk(D, [(0.0, D.y["waist"] + 0.07 - 0.055 * k, D.neck_z + 0.16) for k in range(2)], offset=0.0035, clamp_z_front=True):
            Vb, Fb = P(sphere(0.0056, 6, 4), _m(*bp, 0, 0, 0, 1.0, 1.0, 0.50))
            D.add_mesh("button", Vb, Fb, "#26282e", "spine", mat=0)
    else:
        for bp in snap_on_trunk(D, [(0.0, D.y["waist"] + 0.09 - 0.042 * k, D.neck_z + 0.16) for k in range(3)], offset=0.0038, clamp_z_front=True):
            Vb, Fb = P(sphere(0.0050, 6, 4), _m(*bp, 0, 0, 0, 1.0, 1.0, 0.50))
            D.add_mesh("button", Vb, Fb, "#e2be4a" if lapel_trim else "#26282e", "spine", mat=0)
    # 6. Lower coat skirt (medical coat or long blazer tail) joined flush onto outer top hem
    if skirt_len > 0.02:
        drape, drape_cloth, skirt_w = _HELPERS["drape"], _HELPERS["drape_cloth"], _HELPERS["skirt_w"]
        y0 = D.y["waist"] - 0.032
        y1 = y0 - skirt_len
        trunk_v = top_p.V[D.arm[top_p.src] < 0.45] if (top_p is not None and top_p.src is not None) else D.V[D.B.body]
        top_hem_m = np.abs(trunk_v[:, 1] - y0) < 0.025
        top_hem = trunk_v[top_hem_m]
        top_c_avg = float(top_p.C[D.arm[top_p.src] < 0.45][top_hem_m].mean()) if (top_p is not None and top_p.src is not None and top_hem_m.any()) else 0.90
        V_s, F_s = drape(D, y0, y1, -pi + 0.24, pi - 0.24, 0.022, back=True, rows=12, cols=22, widen=0.04, below=D.arm)
        if len(top_hem):
            ctr_h = top_hem[:, [0, 2]].mean(0)
            for row_i in range(4):
                sl_r = V_s[row_i * 22:(row_i + 1) * 22]
                t_blend = (3 - row_i) / 3.0
                for ci in range(22):
                    p = sl_r[ci]
                    ang_p = np.arctan2(p[0] - ctr_h[0], p[2] - ctr_h[1])
                    ang_t = np.arctan2(top_hem[:, 0] - ctr_h[0], top_hem[:, 2] - ctr_h[1])
                    hit = top_hem[np.abs((ang_t - ang_p + pi) % (2 * pi) - pi) < 0.28]
                    if len(hit):
                        r_hem = float(np.hypot(hit[:, 0] - ctr_h[0], hit[:, 2] - ctr_h[1]).mean()) + 0.0006
                        r_p = float(np.hypot(p[0] - ctr_h[0], p[2] - ctr_h[1]))
                        if r_p > 1e-4:
                            r_tgt = r_p * (1.0 - t_blend) + r_hem * t_blend
                            sc = r_tgt / r_p
                            sl_r[ci, 0] = ctr_h[0] + (p[0] - ctr_h[0]) * sc
                            sl_r[ci, 2] = ctr_h[1] + (p[2] - ctr_h[1]) * sc
        Ws = skirt_w(D, V_s, y0)
        pin_s = np.where(V_s[:, 1] > y0 - 0.03, 1.0, 0.2)
        V_s2, F_s2, W_s2, C_s2, FU_s2 = drape_cloth(D, V_s, F_s, W, Ws, tint=outer_tint, fab=outer_fab, solidify=0.0030, pin_mask=pin_s, cloth_sim=False, fold_amp=0.0006, apply_folds=False)
        C_s2 = C_s2 * HU.folds(V_s2, F_s2, D.y)[:, None]
        if top_c_avg > 0.5:
            seam_t = np.clip((y0 + 0.01 - V_s2[:, 1]) / 0.09, 0.0, 1.0)
            C_s2 *= (top_c_avg / max(float(C_s2[V_s2[:, 1] > y0 - 0.03].mean()) if (V_s2[:, 1] > y0 - 0.03).any() else top_c_avg, 0.5) * (1.0 - seam_t) + 1.0 * seam_t)[:, None]
        D.add_mesh("coat_skirt", V_s2, F_s2, W, W_s2, colors=C_s2.clip(0.0, 1.0), tint=outer_tint, ratio=0.72, fab=outer_fab, FU=FU_s2)


def vest_tailored(D, col, fab="hivis", tint=1, off=0.022, pockets=2, front_zip=True,
                  stripes=None, shoulder_braces=False, stripe_col="#e8eef3"):
    """Sleeveless 3D safety / guide / photographer vest hugging cleanly over an inner shirt."""
    hem = D.y["hip"] - 0.025
    D.garment("vest", D.top(hem, 9.0, 0.045, 0.090), col, tint=tint, off=off, cover=False,
              ratio=0.62, smooth=4, cloth_sim=False, solidify=0.0028, fab=fab)
    vest_p = next((p for p in reversed(D.pieces) if p.name == "vest"), None)
    if vest_p is None:
        return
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
                surf = np.array([pt[0], y_mid, pt[2]]) + nrm * 0.0042
            else:
                r_m = float(np.hypot(sl[:, 0] - cx, sl[:, 2] - cz).mean()) + 0.0042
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
                if d < 0.0035:
                    arr[i] += N_vs[j] * (0.0035 - d)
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
            pt_l = snap_on_trunk(D, [(sx * 0.095, y_pk_lo, D.neck_z + 0.16)], offset=0.0048, piece_names=("vest",), clamp_z_front=True)[0]
            Vp, Fp = P(bevel(box(0.056, 0.068, 0.012), 0.0025, 1), _m(*pt_l, 0, sx * 0.18, 0))
            D.add_mesh("pocket", Vp, Fp, col, D.nearest_w(Vp), tint=tint, fab=fab, ratio=1.0)
            Vf, Ff = P(bevel(box(0.060, 0.020, 0.015), 0.002, 1), _m(*(pt_l + [0.0, 0.029, 0.002]), 0, sx * 0.18, 0))
            D.add_mesh("pocket_flap", Vf, Ff, col, D.nearest_w(Vf), tint=tint, fab=fab, ratio=1.0)
            Vb, Fb = P(sphere(0.0038, 6, 4), _m(*(pt_l + [0.0, 0.026, 0.010])))
            D.add_mesh("pocket_btn", Vb, Fb, "#26282e", D.nearest_w(Vb), mat=0)
    if pockets >= 4:
        for sx in (1, -1):
            pt_u = snap_on_trunk(D, [(sx * 0.088, D.y["neck"] - 0.175, D.neck_z + 0.16)], offset=0.005, piece_names=("vest",), clamp_z_front=True)[0]
            Vp, Fp = P(bevel(box(0.048, 0.054, 0.010), 0.002, 1), _m(*pt_u, 0, sx * 0.16, 0))
            D.add_mesh("pocket", Vp, Fp, col, D.nearest_w(Vp), tint=tint, fab=fab, ratio=1.0)
            Vf, Ff = P(bevel(box(0.052, 0.018, 0.012), 0.0018, 1), _m(*(pt_u + [0.0, 0.024, 0.002]), 0, sx * 0.16, 0))
            D.add_mesh("pocket_flap", Vf, Ff, col, D.nearest_w(Vf), tint=tint, fab=fab, ratio=1.0)


def apron_tailored(D, col, fab="canvas", tint=2, neck_strap=True, waist_only=False, pocket=True, off=0.028):
    """Tailored front apron (wide +-0.105m chest bib + neck loop strap w/ adjuster + waist tie knot + pocket)."""
    skirt = _HELPERS["skirt"]
    y_top = (D.y["waist"] + 0.02) if waist_only else (D.y["neck"] - 0.145)
    y_bot = D.y["knee"] - 0.02
    th_r = 0.78 if waist_only else 0.75
    skirt(D, y_top, y_bot, col, tint=tint, off=off, flare=0.018, th=(-th_r, th_r), cols=12, rows=10, name="apron", fab=fab)
    ap_p = next((p for p in reversed(D.pieces) if p.name == "apron"), None)
    if ap_p is None:
        return
    if not waist_only and neck_strap:
        # Neck strap rising from wide bib upper corners around nape
        st_l = snap_on_trunk(D, [(-0.095, y_top, D.neck_z + 0.14), (-0.072, D.y["neck"] + 0.005, D.neck_z + 0.03),
                                 (0.0, D.y["neck"] + 0.015, D.neck_z - 0.065), (0.072, D.y["neck"] + 0.005, D.neck_z + 0.03),
                                 (0.095, y_top, D.neck_z + 0.14)], offset=0.004, piece_names=("top",))
        Vs, Fs = P(sweep(st_l.tolist(), 0.0055, 5), _m())
        D.add_mesh("strap", Vs, Fs, col, D.nearest_w(Vs), tint=tint, fab="leather", ratio=1.0)
        for sx in (1, -1):
            bp = st_l[0 if sx < 0 else -1]
            Vb, Fb = P(bevel(box(0.014, 0.016, 0.008), 0.0015, 1), _m(*(bp + [0.0, 0.004, 0.003])))
            D.add_mesh("buckle", Vb, Fb, "#b99a54", "spine", mat=0, ratio=1.0)
    # Waist tie wrapping around trunk + clean side/front bow tie knot
    tie_pts = []
    for k in range(13):
        a = -pi + 2 * pi * k / 12
        tie_pts.append((0.16 * sin(a), D.y["waist"] - 0.015, D.neck_z + 0.13 * cos(a)))
    st_w = snap_on_trunk(D, tie_pts, offset=0.005, piece_names=("apron", "top"))
    Vw, Fw = P(sweep(st_w.tolist(), 0.0052, 5), _m())
    D.add_mesh("strap", Vw, Fw, col, D.nearest_w(Vw), tint=tint, fab=fab, ratio=1.0)
    kp = snap_on_trunk(D, [(0.0, D.y["waist"] - 0.02, D.neck_z - 0.15)], offset=0.007, piece_names=("apron", "top"))[0]
    Vk, Fk = P(bevel(box(0.024, 0.018, 0.016), 0.003, 1), _m(*kp))
    D.add_mesh("buckle", Vk, Fk, col, D.nearest_w(Vk), tint=tint, fab=fab, ratio=1.0)
    if pocket:
        pk_p = snap_on_trunk(D, [(0.0, D.y["waist"] - 0.10, D.neck_z + 0.16)], offset=0.006, piece_names=("apron",), clamp_z_front=True)[0]
        trim_col = "#28221e" if col != "#2b231e" else "#5c4a38"
        Vp, Fp = P(bevel(box(0.122, 0.090, 0.012), 0.0025, 1), _m(*pk_p))
        D.add_mesh("pocket", Vp, Fp, col, D.nearest_w(Vp), tint=tint, fab=fab, ratio=1.0)
        Vt, Ft = P(bevel(box(0.126, 0.013, 0.014), 0.002, 1), _m(*(pk_p + [0.0, 0.039, 0.001])))
        D.add_mesh("pocket_flap", Vt, Ft, trim_col, D.nearest_w(Vt), fab="leather", ratio=1.0)
        # Vertical center pocket divider seam + metallic corner tack rivets
        Vd, Fd = P(bevel(box(0.0048, 0.084, 0.0045), 0.001, 1), _m(*(pk_p + [0.0, -0.001, 0.0065])))
        D.add_mesh("pocket_flap", Vd, Fd, trim_col, D.nearest_w(Vd), fab="leather", ratio=1.0)
        for sx in (1, -1):
            Vr, Fr = P(sphere(0.0032, 6, 4), _m(*(pk_p + [sx * 0.056, 0.039, 0.0085])))
            D.add_mesh("pocket_btn", Vr, Fr, "#c8a454", "hips", mat=0)
    if not waist_only:
        bib_pts = snap_on_trunk(D, [(x, y_top - 0.004, D.neck_z + 0.16) for x in np.linspace(-0.090, 0.090, 5)],
                                offset=0.004, piece_names=("apron",), clamp_z_front=True)
        Vbh, Fbh = P(sweep(bib_pts.tolist(), 0.0038, 5), _m())
        D.add_mesh("piping", Vbh, Fbh, "#28221e" if col != "#2b231e" else "#5c4a38", D.nearest_w(Vbh), fab="leather", ratio=1.0)


def utility_belt(D, belt_col="#231e1b", buckle_col="#d8b23c", off=0.014, star_buckle=False,
                 holster=False, baton=False, radio=False, canteen=False, pouches=0,
                 tool_loops=False, rag=False, support_belt=False, barber_holster=False):
    """3D duty/utility belt with metallic buckle, belt keeper loops, and mission equipment pouches."""
    y = D.y["waist"] - 0.032
    bh = 0.068 if support_belt else 0.020
    D.garment("belt", D.bottom(y + bh, y - bh), belt_col, off=off, cover=False, ratio=0.45, fab="leather")
    bz = snap_on_trunk(D, [(0.0, y, D.neck_z + 0.16)], offset=0.008, piece_names=("belt", "trousers", "top"), clamp_z_front=True)[0]
    V_bk, F_bk = P(bevel(box(0.050, 0.036, 0.009), 0.002, 1), _m(*bz))
    D.add_mesh("buckle", V_bk, F_bk, buckle_col, "hips", mat=0)
    V_bi, F_bi = P(bevel(box(0.036, 0.022, 0.006), 0.0012, 1), _m(*(bz + [0.0, 0.0, 0.0028])))
    D.add_mesh("buckle", V_bi, F_bi, "#2a241e" if star_buckle else "#1e1b18", "hips", fab="leather", ratio=1.0)
    V_bp, F_bp = P(box(0.0055, 0.026, 0.006), _m(*(bz + [0.0, 0.0, 0.0048])))
    D.add_mesh("buckle", V_bp, F_bp, buckle_col, "hips", mat=0)
    # 3D leather keeper loops around front/sides of belt
    for ang_l in (-0.95, -0.45, 0.45, 0.95):
        lp = snap_on_trunk(D, [(0.16 * sin(ang_l), y, D.neck_z + 0.14 * cos(ang_l))], offset=0.006, piece_names=("belt", "trousers"))[0]
        Vl, Fl = P(bevel(box(0.010, bh * 1.15, 0.010), 0.0015, 1), _m(*lp, 0, ang_l, 0))
        D.add_mesh("buckle", Vl, Fl, belt_col, D.nearest_w(Vl), fab="leather", ratio=1.0)
    if star_buckle:
        Vs, Fs = P(cyl(0.011, 0.011, 0.005, 10), _m(*(bz + [0.0, 0.0, 0.0058]), pi / 2, 0, 0))
        D.add_mesh("buckle_star", Vs, Fs, "#e4ba3b", "hips", mat=0)
        Vst, Fst = P(cyl(0.006, 0.003, 0.004, 5), _m(*(bz + [0.0, 0.0, 0.0075]), pi / 2, 0, 0))
        D.add_mesh("buckle_star", Vst, Fst, "#f4d258", "hips", mat=0)
    if holster:
        hp = snap_on_trunk(D, [(-0.152, y - 0.025, D.neck_z + 0.01)], offset=0.014, piece_names=("belt", "trousers"))[0]
        Vh, Fh = P(bevel(box(0.032, 0.095, 0.052), 0.005, 1), _m(*hp))
        D.add_mesh("holster", Vh, Fh, "#1e1a18", "hips", fab="leather")
        Vf, Ff = P(bevel(box(0.036, 0.038, 0.056), 0.004, 1), _m(*(hp + [-0.002, 0.030, 0.004])))
        D.add_mesh("pocket_flap", Vf, Ff, "#181513", "hips", fab="leather")
    if baton:
        bp = snap_on_trunk(D, [(0.155, y - 0.11, D.neck_z + 0.005)], offset=0.014, piece_names=("belt", "trousers"))[0]
        Vb, Fb = P(cyl(0.013, 0.011, 0.30, 8), _m(*bp, 0.08, 0, -0.05))
        D.add_mesh("holster", Vb, Fb, "#1c1e22", "hips", fab="plastic")
    if radio:
        rp = snap_on_trunk(D, [(0.148, y + 0.018, D.neck_z + 0.03)], offset=0.015, piece_names=("belt", "trousers"))[0]
        Vr, Fr = P(bevel(box(0.028, 0.082, 0.042), 0.004, 1), _m(*rp))
        D.add_mesh("holster", Vr, Fr, "#202226", "hips", fab="plastic")
        Va, Fa = P(cyl(0.004, 0.003, 0.068, 6), _m(*(rp + [0.0, 0.068, -0.008])))
        D.add_mesh("holster", Va, Fa, "#181a1c", "hips", fab="plastic")
    if canteen:
        cp = snap_on_trunk(D, [(-0.158, y - 0.020, D.neck_z - 0.01)], offset=0.018, piece_names=("belt", "trousers"))[0]
        Vc, Fc = P(bevel(box(0.042, 0.105, 0.072), 0.008, 1), _m(*cp))
        D.add_mesh("holster", Vc, Fc, "#4e5c3e", "hips", fab="canvas")
        Vcp, Fcp = P(cyl(0.012, 0.012, 0.016, 8), _m(*(cp + [0.0, 0.056, 0.0])))
        D.add_mesh("buckle", Vcp, Fcp, "#282e22", "hips", fab="plastic")
    for pi_idx in range(pouches):
        sx = 1 if pi_idx % 2 == 0 else -1
        pp = snap_on_trunk(D, [(sx * (0.115 + 0.03 * (pi_idx // 2)), y - 0.015, D.neck_z + 0.09)], offset=0.013, piece_names=("belt", "trousers"))[0]
        Vp, Fp = P(bevel(box(0.048, 0.074, 0.036), 0.004, 1), _m(*pp, 0, sx * 0.45, 0))
        D.add_mesh("holster", Vp, Fp, "#5c442c" if tool_loops else "#4e5c3e", "hips", fab="leather" if tool_loops else "canvas")
        Vf, Ff = P(bevel(box(0.052, 0.026, 0.040), 0.003, 1), _m(*(pp + [0.0, 0.026, 0.0]), 0, sx * 0.45, 0))
        D.add_mesh("pocket_flap", Vf, Ff, "#4a3622" if tool_loops else "#424e34", "hips", fab="leather" if tool_loops else "canvas")
    if tool_loops:
        for sx, tc in ((0.148, "#c83228"), (-0.148, "#e2b228")):
            tp = snap_on_trunk(D, [(sx, y - 0.015, D.neck_z + 0.04)], offset=0.016, piece_names=("belt", "trousers"))[0]
            Vt, Ft = P(cyl(0.008, 0.007, 0.095, 6), _m(*tp))
            D.add_mesh("holster", Vt, Ft, tc, "hips", fab="plastic")
            Vtl, Ftl = P(box(0.006, 0.036, 0.014), _m(*(tp + [0.0, 0.052, 0.0])))
            D.add_mesh("buckle", Vtl, Ftl, "#b8bec6", "hips", mat=0)
    if rag:
        rp = snap_on_trunk(D, [(0.148, y - 0.08, D.neck_z + 0.02)], offset=0.012, piece_names=("belt", "trousers"))[0]
        Vr, Fr = P(bevel(box(0.018, 0.14, 0.068), 0.003, 1), _m(*rp, 0.08, 0, 0.08))
        D.add_mesh("rag", Vr, Fr, "#b8b2a2", "hips", fab="cotton")
    if barber_holster:
        bp = snap_on_trunk(D, [(-0.152, y - 0.05, D.neck_z + 0.02)], offset=0.014, piece_names=("belt", "trousers"))[0]
        Vb, Fb = P(bevel(box(0.028, 0.115, 0.064), 0.004, 1), _m(*bp))
        D.add_mesh("holster", Vb, Fb, "#34261e", "hips", fab="leather")
        Vsc, Fsc = P(cyl(0.004, 0.004, 0.06, 6), _m(*(bp + [0.0, 0.06, 0.01]), 0, 0, 0.15))
        D.add_mesh("buckle", Vsc, Fsc, "#c0c5cc", "hips", mat=0)
        Vcb, Fcb = P(box(0.004, 0.070, 0.020), _m(*(bp + [-0.004, 0.056, -0.015])))
        D.add_mesh("buckle", Vcb, Fcb, "#242220", "hips", fab="plastic")


def footwear(D, style="sneakers", col="#26282e", sole_col="#e6e4de", boot_h=0.105, tint=0):
    """5 distinct ground-safe 3D contoured multi-tier footwear silhouettes (dress, sneakers, boots, clogs, sandals)."""
    if style == "sandals":
        _HELPERS["sandals"](D, col)
        return
    if style == "boots":
        D.garment("boots", D.feet(ANKLE + boot_h), col, tint=tint, off=0.0095, ratio=0.32, floor=0.0, fab="leather")
    elif style == "sneakers":
        D.garment("sneakers", D.feet(ANKLE + 0.042), col, tint=tint, off=0.0085, ratio=0.28, floor=0.0, fab="canvas")
    elif style == "clogs":
        D.garment("clogs", D.feet(ANKLE + 0.025), col, tint=tint, off=0.0095, ratio=0.26, floor=0.0, fab="plastic")
    else:  # dress shoes
        D.garment("shoes", D.feet(ANKLE + 0.032), col, tint=tint, off=0.0075, ratio=0.24, floor=0.0, fab="leather")
    B = D.B
    for s in "LR":
        f_idx = B.body[B.W18[B.body, HU.BI[f"foot_{s}"]] > 0.5]
        fp = D.V[f_idx]
        x0, x1 = float(fp[:, 0].min()) - 0.005, float(fp[:, 0].max()) + 0.005
        z0, z1 = float(fp[:, 2].min()) - 0.005, float(fp[:, 2].max()) + 0.007
        cx, fw, fd = 0.5 * (x0 + x1), max(0.06, x1 - x0), max(0.16, z1 - z0)
        # Anatomical contoured outsole profile along foot length (heel -> narrow arch -> wide ball -> tapered toe)
        prof = [
            (z0, 0.34 * fw),
            (z0 + 0.20 * fd, 0.38 * fw),
            (z0 + 0.42 * fd, 0.31 * fw),
            (z0 + 0.68 * fd, 0.49 * fw),
            (z0 + 0.88 * fd, 0.43 * fw),
            (z1, 0.24 * fw),
        ]
        sh = 0.012 if style in ("sneakers", "boots") else (0.014 if style == "clogs" else 0.007)
        y_lo = 0.0005
        y_hi = y_lo + sh
        y_wlt = y_lo + sh * 0.72
        y_top = y_hi + 0.0014
        n_p = len(prof)
        # Closed rounded perimeter around prof with stepped outsole welt bevel
        ring_xz = [(cx - w_i, z_i) for z_i, w_i in prof] + [(cx + w_i, z_i) for z_i, w_i in reversed(prof)]
        m_r = len(ring_xz)
        z_mid = 0.5 * (z0 + z1)
        welt_xz = [(cx + (px - cx) * 1.045, z_mid + (pz - z_mid) * 1.016) for px, pz in ring_xz]
        seam_xz = [(cx + (px - cx) * 0.94, z_mid + (pz - z_mid) * 0.985) for px, pz in ring_xz]
        V_s = (
            [(px, y_lo, pz) for px, pz in ring_xz]
            + [(px, y_wlt, pz) for px, pz in welt_xz]
            + [(px, y_top, pz) for px, pz in seam_xz]
        )
        F_s = []
        for k in range(m_r):
            k2 = (k + 1) % m_r
            F_s.append((k, k2, k2 + m_r, k + m_r))
            F_s.append((k + m_r, k2 + m_r, k2 + 2 * m_r, k + 2 * m_r))
        # Bottom & top caps (quad strips between left/right pairs)
        for k in range(n_p - 1):
            r0, r1 = k, k + 1
            l0, l1 = m_r - 1 - k, m_r - 2 - k
            F_s.append((r0, l0, l1, r1))
            F_s.append((r0 + 2 * m_r, r1 + 2 * m_r, l1 + 2 * m_r, l0 + 2 * m_r))
        F_s.append((0, 1, m_r - 2, m_r - 1))
        F_s.append((n_p - 1 + 2 * m_r, n_p + 2 * m_r, n_p + 1 + 2 * m_r, n_p - 2 + 2 * m_r))
        s_col = sole_col if style == "sneakers" else ("#1a191b" if style in ("boots", "dress") else col)
        sc_rgb = HU.hexc(s_col)
        wlt_rgb = HU.hexc("#362b23") if style == "dress" else sc_rgb
        C_s = (
            [sc_rgb * 0.78] * m_r
            + [wlt_rgb * (1.02 if style == "sneakers" else 1.08)] * m_r
            + [sc_rgb * 0.68] * m_r
        )
        D.add_mesh("sole", V_s, F_s, s_col, f"foot_{s}", colors=C_s, fab="plastic", ratio=1.0)
        # Heel block on dress shoes / boots for clean profile silhouette
        if style in ("dress", "boots"):
            V_hb, F_hb = P(bevel(box(0.68 * fw, 0.010, 0.24 * fd), 0.002, 1), _m(cx, y_lo + 0.005, z0 + 0.14 * fd))
            D.add_mesh("sole", V_hb, F_hb, "#161517", f"foot_{s}", fab="plastic", ratio=1.0)
        # Upper collar cuff & instep trim / laces / dress monk strap
        inst_z = z0 + 0.56 * fd
        inst = fp[np.abs(fp[:, 2] - inst_z) < 0.028]
        y_inst = float(inst[:, 1].max()) + 0.007 if len(inst) else (ANKLE * 0.65)
        if style in ("sneakers", "boots"):
            # Crisp 3 lace cross-bars + padded tongue accent + eyelet/toe-cap trim
            for lk in range(3):
                lz = z0 + (0.48 + lk * 0.11) * fd
                li = fp[np.abs(fp[:, 2] - lz) < 0.020]
                ly = float(li[:, 1].max()) + 0.0075 if len(li) else y_inst - lk * 0.010
                Vl, Fl = P(bevel(box(0.36 * fw, 0.0055, 0.010), 0.0012, 1), _m(cx, ly, lz, 0.28, 0, 0))
                D.add_mesh("shoe_trim", Vl, Fl, "#ecebe4" if style == "sneakers" else "#2a241e", f"foot_{s}", fab="cotton", ratio=1.0)
            # Toe-cap bumper / welt seam along front toe
            toe_pts = [(cx - 0.34 * fw, y_hi + 0.003, z0 + 0.78 * fd),
                       (cx, y_hi + 0.005, z1 - 0.003),
                       (cx + 0.34 * fw, y_hi + 0.003, z0 + 0.78 * fd)]
            Vtc, Ftc = P(sweep(toe_pts, 0.0045, 5), _m())
            D.add_mesh("shoe_trim", Vtc, Ftc, sole_col if style == "sneakers" else "#161517", f"foot_{s}", fab="plastic", ratio=1.0)
            if style == "boots":
                for hk in range(2):
                    for ex in (1, -1):
                        Vh, Fh = P(sphere(0.0032, 6, 4), _m(cx + ex * 0.022, ANKLE + 0.028 + hk * 0.026, z0 + 0.34 * fd))
                        D.add_mesh("buckle", Vh, Fh, "#b89c4c", f"foot_{s}", mat=0)
            # Top ankle collar cuff around boot/sneaker opening
            y_cuff = (ANKLE + boot_h - 0.010) if style == "boots" else (ANKLE + 0.036)
            Vc, Fc = P(cyl(0.044, 0.046, 0.018, 12), _m(cx, y_cuff, z0 + 0.22 * fd))
            D.add_mesh("shoe_trim", Vc, Fc, "#1c1e22" if style == "boots" else sole_col, f"foot_{s}", fab="leather" if style == "boots" else "cotton", ratio=1.0)
        elif style == "dress":
            # Crisp dress-shoe instep strap + stitched cap-toe seam + sole welt rim
            Vs, Fs = P(bevel(box(0.54 * fw, 0.005, 0.014), 0.0012, 1), _m(cx, y_inst, inst_z, 0.25, 0, 0))
            D.add_mesh("shoe_trim", Vs, Fs, "#141212", f"foot_{s}", fab="leather", ratio=1.0)
            tz_c = z0 + 0.72 * fd
            ti = fp[np.abs(fp[:, 2] - tz_c) < 0.020]
            ty_c = float(ti[:, 1].max()) + 0.006 if len(ti) else (y_hi + 0.016)
            Vct, Fct = P(bevel(box(0.56 * fw, 0.004, 0.008), 0.001, 1), _m(cx, ty_c, tz_c, 0.22, 0, 0))
            D.add_mesh("shoe_trim", Vct, Fct, "#141212", f"foot_{s}", fab="leather", ratio=1.0)
        elif style == "clogs":
            # Kitchen/hospital clog heel strap arc
            Vc, Fc = P(bevel(box(0.68 * fw, 0.012, 0.016), 0.002, 1), _m(cx, ANKLE * 0.55, z0 + 0.12 * fd))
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
                               offset=0.0062, piece_names=over_pieces, z_min=D.neck_z - 0.01)
    fr_r = snap_front_over(D, [
        (0.0, v_join, zc + 0.16),
        (-0.012, v_join + 0.036, zc + 0.16),
        (-x_mid, yc - 0.112, zc + 0.16),
        (-0.040, yc - 0.058, zc + 0.14),
        (-0.050, yc - 0.032, zc + 0.08),
    ], offset=0.0062, piece_names=over_pieces, z_min=D.neck_z - 0.01)
    fr_l = snap_front_over(D, [
        (0.050, yc - 0.032, zc + 0.08),
        (0.040, yc - 0.058, zc + 0.14),
        (x_mid, yc - 0.112, zc + 0.16),
        (0.012, v_join + 0.036, zc + 0.16),
        (0.0, v_join, zc + 0.16),
    ], offset=0.0062, piece_names=over_pieces, z_min=D.neck_z - 0.01)
    pts_r = np.vstack([fr_r, neck_pts, fr_l])
    Vl, Fl = P(sweep(pts_r.tolist(), 0.0028, 5), _m())
    over_bvh = _front_bvh(D, over_pieces)
    Vl = [tuple(v) for v in lift_front_clear(Vl, over_bvh, min_gap=0.0026, z_min=D.neck_z - 0.006, y_max=yc - 0.008)]
    D.add_mesh("lanyard", Vl, Fl, strap_col, D.nearest_w(Vl), fab="cotton", ratio=1.0)
    if not show_card:
        return
    y_card = yc - (0.242 if has_scarf else 0.222)
    bp = snap_front_over(D, [(0.0, y_card, zc + 0.16)], offset=0.0096, piece_names=over_pieces)[0]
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
            if h is not None and v[2] < float(h.z) + 0.0026:
                need = max(need, float(h.z) + 0.0026 - v[2])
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


def cross_sash(D, col="#b5ec42", stripe_col="#eef2f5"):
    """Diagonal reflective chest & back Sam Browne cross-sash (CSGT) from right shoulder to left hip."""
    y_sh, y_ws, zc = D.y["shoulder"] + 0.055, D.y["waist"] - 0.01, D.neck_z
    front_pts = [
        (-0.095, y_sh, zc + 0.05),
        (-0.070, D.y["neck"] - 0.08, zc + 0.14),
        (-0.035, D.y["neck"] - 0.15, zc + 0.15),
        (0.005, 0.5 * (D.y["neck"] + D.y["waist"]) - 0.02, zc + 0.15),
        (0.055, y_ws + 0.09, zc + 0.14),
        (0.105, y_ws + 0.04, zc + 0.11),
        (0.148, y_ws, zc + 0.01),
    ]
    back_pts = [
        (0.145, y_ws, zc - 0.03),
        (0.095, y_ws + 0.05, zc - 0.12),
        (0.045, y_ws + 0.10, zc - 0.14),
        (0.0, 0.5 * (D.y["neck"] + D.y["waist"]), zc - 0.15),
        (-0.045, D.y["neck"] - 0.12, zc - 0.14),
        (-0.075, D.y["neck"] - 0.06, zc - 0.12),
        (-0.095, y_sh + 0.01, zc - 0.04),
    ]
    sf = snap_on_trunk(D, front_pts, offset=0.0115, piece_names=("top",), clamp_z_front=True)
    sb = snap_on_trunk(D, back_pts, offset=0.0115, piece_names=("top",), clamp_z_front=False)
    loop = np.vstack([sf, sb, sf[:1]])
    Vs, Fs = P(sweep(loop.tolist(), 0.0095, 6), _m())
    D.add_mesh("sash_cross", Vs, Fs, col, D.nearest_w(Vs), fab="hivis", ratio=1.0)
    Vs2, Fs2 = P(sweep((loop + np.array([0.0, 0.0, 0.002])).tolist(), 0.0042, 5), _m())
    D.add_mesh("piping", Vs2, Fs2, stripe_col, D.nearest_w(Vs2), fab="plastic", ratio=1.0)


def satchel_bag(D, col="#6e543a", side=1):
    """Crossbody messenger/courier satchel bag slung cleanly across chest to opposite hip."""
    y_hip = D.y["waist"] - 0.06
    hp = snap_on_trunk(D, [(side * 0.175, y_hip, D.neck_z + 0.01)], offset=0.026, piece_names=("trousers", "vest", "top"))[0]
    Vb, Fb = P(bevel(box(0.058, 0.19, 0.22), 0.010, 2), _m(*hp, 0, 0, -side * 0.06))
    D.add_mesh("bag", Vb, Fb, col, "hips", fab="canvas", ratio=1.0)
    Vf, Ff = P(bevel(box(0.062, 0.11, 0.226), 0.008, 2), _m(*(hp + [side * 0.004, 0.042, 0.0]), 0, 0, -side * 0.06))
    D.add_mesh("pocket_flap", Vf, Ff, col, "hips", fab="canvas", ratio=1.0)
    # Crossbody strap from opposite shoulder across chest/back (snaps outside vest or top) to bag
    st_f = snap_on_trunk(D, [(-side * 0.085, D.y["shoulder"] + 0.075, D.neck_z + 0.05),
                             (-side * 0.042, D.y["neck"] - 0.12, D.neck_z + 0.15),
                             (0.015 * side, D.y["neck"] - 0.19, D.neck_z + 0.15),
                             (side * 0.085, D.y["waist"] + 0.05, D.neck_z + 0.12),
                             (side * 0.128, D.y["waist"] + 0.02, D.neck_z + 0.07),
                             (hp[0], hp[1] + 0.08, hp[2] + 0.04)], offset=0.0110, piece_names=("vest", "top"), clamp_z_front=True)
    st_b = snap_on_trunk(D, [(hp[0], hp[1] + 0.08, hp[2] - 0.04),
                             (side * 0.115, D.y["waist"] + 0.04, D.neck_z - 0.09),
                             (0.0, D.y["neck"] - 0.17, D.neck_z - 0.14),
                             (-side * 0.085, D.y["shoulder"] + 0.075, D.neck_z - 0.06)], offset=0.0110, piece_names=("vest", "top"))
    all_pts = np.vstack([st_f, st_b, st_f[:1]])
    Vs, Fs = P(sweep(all_pts.tolist(), 0.0075, 6), _m())
    D.add_mesh("strap", Vs, Fs, "#4a3828", D.nearest_w(Vs), fab="canvas", ratio=1.0)


def delivery_box(D, col="#e85824", trim="#22252b"):
    """Square insulated thermal delivery backpack mounted cleanly behind shoulders (`shipper`)."""
    top_p = next((p for p in reversed(D.pieces) if p.name in ("top", "vest")), None)
    S = top_p.V if top_p is not None else D.V[D.B.body]
    z_bk = float(S[np.abs(S[:, 1] - D.y["waist"] - 0.12) < 0.08, 2].min())
    yc = D.y["waist"] + 0.12
    zc = z_bk - 0.145
    Vb, Fb = P(bevel(box(0.32, 0.34, 0.27), 0.016, 2), _m(0.0, yc, zc))
    D.add_mesh("backpack", Vb, Fb, col, "spine", fab="raincoat", ratio=1.0)
    Vt, Ft = P(bevel(box(0.326, 0.028, 0.276), 0.006, 2), _m(0.0, yc + 0.12, zc))
    D.add_mesh("piping", Vt, Ft, trim, "spine", fab="plastic", ratio=1.0)
    for sx in (1, -1):
        p_top = snap_on_trunk(D, [(sx * 0.10, yc + 0.14, z_bk),
                                  (sx * 0.085, D.y["shoulder"] + 0.072, D.neck_z + 0.01)], offset=0.0120, piece_names=("vest", "top"))
        p_fr = snap_on_trunk(D, [(sx * 0.095, D.y["neck"] - 0.09, D.neck_z + 0.14),
                                 (sx * 0.108, D.y["neck"] - 0.17, D.neck_z + 0.14)], offset=0.0125, piece_names=("vest", "top"), clamp_z_front=True)
        p_bot = snap_on_trunk(D, [(sx * 0.125, D.y["waist"] + 0.04, D.neck_z - 0.02),
                                  (sx * 0.11, yc - 0.11, z_bk)], offset=0.0120, piece_names=("vest", "top"))
        pts = np.vstack([p_top, p_fr, p_bot])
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
    """Draped cotton work towel folded smoothly over shoulder (`cyclo_driver`, `porter`)."""
    pts = snap_on_trunk(D, [(side * 0.092, D.y["neck"] - 0.14, D.neck_z + 0.15),
                            (side * 0.095, D.y["shoulder"] + 0.07, D.neck_z + 0.05),
                            (side * 0.090, D.y["shoulder"] + 0.075, D.neck_z - 0.04),
                            (side * 0.092, D.y["neck"] - 0.15, D.neck_z - 0.14)], offset=0.0065, piece_names=("top",))
    Vt, Ft = [], []
    for k, pt in enumerate(pts):
        Vt.extend([tuple(pt + [-0.028, 0.0, 0.0]), tuple(pt + [0.028, 0.0, 0.0])])
    for k in range(len(pts) - 1):
        Ft.append((2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2))
    Vt, Ft = two_sided(Vt, Ft, back=0.004)
    D.add_mesh("towel", Vt, Ft, col, D.nearest_w(Vt), fab="cotton", ratio=1.0)
    if checkered:
        tp = D.pieces[-1]
        chk = np.where((np.floor(tp.V[:, 0] * 60) + np.floor(tp.V[:, 1] * 60) + np.floor(tp.V[:, 2] * 60)) % 2 == 0, 1.0, 0.42)
        tp.C *= chk[:, None]


def hand_briefcase(D, col="#221e1b"):
    """Leather briefcase gripped cleanly in right hand (`businessman`), safe above ground."""
    x, y, z = REST["hand_R"][0], REST["hand_R"][1] - GRIP, REST["hand_R"][2]
    Vb, Fb = P(bevel(box(0.075, 0.25, 0.34), 0.012, 2), _m(x - 0.015, max(0.36, y - 0.13), z))
    D.add_mesh("bag", Vb, Fb, col, "hand_R", fab="leather", ratio=1.0)
    Vh, Fh = P(bevel(box(0.022, 0.04, 0.095), 0.004, 2), _m(x - 0.012, max(0.49, y + 0.005), z))
    D.add_mesh("bag", Vh, Fh, col, "hand_R", fab="leather", ratio=1.0)


def hand_blueprint(D, col="#f2f3f5"):
    """Rolled architectural blueprint cylinder gripped forward-down cleanly in right hand (`engineer`)."""
    x, y, z = REST["hand_R"][0], REST["hand_R"][1] - GRIP, REST["hand_R"][2]
    Vt, Ft = P(cyl(0.024, 0.024, 0.42, 10), _m(x + 0.006, max(0.45, y - 0.012), z + 0.032, 1.15, 0, 0))
    D.add_mesh("bag", Vt, Ft, col, "hand_R", fab="cotton", ratio=1.0)
    Vb, Fb = P(cyl(0.026, 0.026, 0.022, 10), _m(x + 0.006, max(0.45, y - 0.012), z + 0.032, 1.15, 0, 0))
    D.add_mesh("band", Vb, Fb, "#c82828", "hand_R", fab="plastic", ratio=1.0)


def hand_folder(D, col="#7e5b40"):
    """Lesson binder/folder gripped cleanly along right palm/fingers (`teacher_f`, `teacher_m`)."""
    x, y, z = REST["hand_R"][0], REST["hand_R"][1] - GRIP, REST["hand_R"][2]
    Vf, Ff = P(bevel(box(0.024, 0.25, 0.20), 0.004, 1), _m(x + 0.002, max(0.42, y - 0.055), z + 0.025))
    D.add_mesh("bag", Vf, Ff, col, "hand_R", fab="leather", ratio=1.0)


def hand_clipboard(D, board_col="#3a3028", paper_col="#f3f2ec", clip_col="#c6ccd4"):
    """Clinical / inspection clipboard with silver spring clip & white form gripped in right hand."""
    x, y, z = REST["hand_R"][0], REST["hand_R"][1] - GRIP, REST["hand_R"][2]
    yc = max(0.44, y - 0.045)
    Vb, Fb = P(bevel(box(0.012, 0.24, 0.18), 0.003, 1), _m(x + 0.003, yc, z + 0.025, 0.0, 0.0, -0.04))
    D.add_mesh("bag", Vb, Fb, board_col, "hand_R", fab="plastic", ratio=1.0)
    Vp, Fp = P(box(0.004, 0.20, 0.155), _m(x - 0.004, yc - 0.005, z + 0.025, 0.0, 0.0, -0.04))
    D.add_mesh("clipboard_paper", Vp, Fp, paper_col, "hand_R", fab="cotton", ratio=1.0)
    Vc, Fc = P(bevel(box(0.008, 0.026, 0.065), 0.0015, 1), _m(x - 0.006, yc + 0.105, z + 0.025, 0.0, 0.0, -0.04))
    D.add_mesh("badge", Vc, Fc, clip_col, "hand_R", mat=0, ratio=1.0)


def chest_pockets(D, col=W, tint=1, fab="cotton", flaps=True, pens=False, side="both", piece_names=("top",)):
    """Raised 3D chest pockets (welt hem, optional buttoned flaps + pen trim w/ clips) conformed onto dress/work shirts."""
    py = D.y["neck"] - 0.188
    sides = (1, -1) if side == "both" else ((1,) if side in ("L", 1) else (-1,))
    for sx in sides:
        pt = snap_on_trunk(D, [(sx * 0.084, py, D.neck_z + 0.16)], offset=0.0040, piece_names=piece_names, clamp_z_front=True)[0]
        Vp, Fp = P(bevel(box(0.052, 0.058, 0.008), 0.0018, 1), _m(*pt, -0.05, sx * 0.18, 0))
        D.add_mesh("pocket", Vp, Fp, col, D.nearest_w(Vp), tint=tint, fab=fab, ratio=1.0)
        if flaps:
            Vf, Ff = P(bevel(box(0.056, 0.020, 0.010), 0.0015, 1), _m(*(pt + [0.0, 0.024, 0.002]), -0.05, sx * 0.18, 0))
            D.add_mesh("pocket_flap", Vf, Ff, col, D.nearest_w(Vf), tint=tint, fab=fab, ratio=1.0)
            Vb, Fb = P(sphere(0.0036, 6, 4), _m(*(pt + [0.0, 0.020, 0.008])))
            D.add_mesh("pocket_btn", Vb, Fb, "#dcd6c8", "spine", mat=0)
        else:
            Vw, Fw = P(bevel(box(0.054, 0.010, 0.0095), 0.0012, 1), _m(*(pt + [0.0, 0.026, 0.001]), -0.05, sx * 0.18, 0))
            D.add_mesh("pocket_flap", Vw, Fw, col, D.nearest_w(Vw), tint=tint, fab=fab, ratio=1.0)
        if pens and (sx > 0 or side != "both"):
            for k, pc in enumerate(("#1a4d94", "#c82c2c")):
                px_off = (k - 0.5) * 0.013
                Vpn, Fpn = P(cyl(0.0032, 0.0028, 0.046, 6), _m(*(pt + [px_off, 0.032, 0.0052]), -0.05, sx * 0.18, -0.06 * sx))
                D.add_mesh("badge", Vpn, Fpn, pc, "spine", mat=0, ratio=1.0)
                Vcl, Fcl = P(box(0.0022, 0.022, 0.0028), _m(*(pt + [px_off, 0.030, 0.0088]), -0.05, sx * 0.18, -0.06 * sx))
                D.add_mesh("badge", Vcl, Fcl, "#d4d8de", "spine", mat=0, ratio=1.0)


def whistle_cord(D, cord_col="#e4e8ee", tip_col="#d0d6de"):
    """Uniform whistle lanyard cord routed from left shoulder epaulette cleanly to left chest pocket."""
    p_sh = snap_on_trunk(D, [(0.115, D.y["shoulder"] + 0.055, D.neck_z + 0.03)], offset=0.006, piece_names=("top",))[0]
    p_md = snap_on_trunk(D, [(0.105, D.y["neck"] - 0.105, D.neck_z + 0.15)], offset=0.0055, piece_names=("top",), clamp_z_front=True)[0]
    p_pk = snap_on_trunk(D, [(0.082, D.y["neck"] - 0.168, D.neck_z + 0.16)], offset=0.0055, piece_names=("top",), clamp_z_front=True)[0]
    Vw, Fw = P(sweep([tuple(p_sh), tuple(p_md), tuple(p_pk)], 0.0032, 5), _m())
    D.add_mesh("whistle_cord", Vw, Fw, cord_col, D.nearest_w(Vw), fab="cotton", ratio=1.0)
    Vt, Ft = P(cyl(0.0055, 0.0055, 0.018, 6), _m(*(p_pk + [0.0, -0.004, 0.002])))
    D.add_mesh("chest_badge", Vt, Ft, tip_col, "spine", mat=0, ratio=1.0)


def neck_scarf(D, col="#c42b38", accent="#e8c85a", chef_style=False):
    """Tailored knotted silk neckerchief (bank teller / office blouse bow / chef kerchief)."""
    base_piece = "inner_top" if any(p.name == "inner_top" for p in D.pieces) else "top"
    pts = _HELPERS["neck_loop"](D, base_piece, lift=0.002, out=0.008)
    pts = snap_on_trunk(D, pts, offset=0.0055, piece_names=("collar", base_piece), all_pieces=True)
    V_r, F_r = P(sweep(pts.tolist(), 0.0055, 5), _m())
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
