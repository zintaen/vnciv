"""Builders for Pack 05 (veh_05_trikes): all 7 Vietnamese historical & modern 3-wheelers.

Covers:
  - `trike_xichlo`: Triporteur Peugeot (box_cargo + pedals), Xích lô đạp (canopy + pedals), Xích lô máy (canopy + engine)
  - `trike_xe_lam`: Xe Lam Lambretta (Saigon), Vespa Apé (Piaggio flatbed), Tuk-Tuk EV (open cab + canopy)
  - `trike_ba_gac`: Xe ba gác máy (motorized cargo trike with openable drop tailgate & shaft drive)
"""
from __future__ import annotations

from math import atan2, cos, hypot, pi, sin

from vehicles.core import (
    CAR,
    Asset,
    M,
    box,
    cyl,
    hs_bevel,
    hs_subd,
    lathe,
    loft,
    rsec,
    solid_loft,
    sphere,
    sweep,
)


def _coil_spring(A, mat, x, y0, z0, y1, z1, r=0.022, coils=5):
    """Helical shock coil spring + central damper shaft + end clevis mounts."""
    dy, dz = y1 - y0, z1 - z0
    ln = hypot(dy, dz) or 1e-4
    ang_x = atan2(-dz, dy)
    A.add(sweep([(x, y0, z0), (x, y1, z1)], r * 0.36, 6), "steel_dark")
    A.add(cyl(r * 0.56, r * 0.56, r * 0.90, 8), "alu", M(x, y0, z0, 0, 0, pi / 2))
    A.add(cyl(r * 0.56, r * 0.56, r * 0.90, 8), "alu", M(x, y1, z1, 0, 0, pi / 2))
    u_y, u_z = dy / ln, dz / ln
    e2_y, e2_z = -u_z, u_y
    n_pts = max(16, coils * 5)
    pts = []
    for k in range(n_pts + 1):
        u = k / n_pts
        t = 0.14 + 0.72 * u
        a = 2.0 * pi * coils * u
        pts.append((x + cos(a) * r * 0.88, y0 + dy * t + sin(a) * r * 0.88 * e2_y, z0 + dz * t + sin(a) * r * 0.88 * e2_z))
    A.add(sweep(pts, max(0.0038, r * 0.21), 5), mat)


def _add_quilted_cushion(A, w, h, d, center, pitch=0.0, mat="cushion_oxblood", seam_mat="cushion_seam", nx=3, nz=2):
    """Plush beveled leather cushion with piped border, symmetric diamond quilt seams & recessed tuft buttons."""
    cx, cy, cz = center
    m_base = M(cx, cy, cz, pitch)
    A.add(hs_bevel(box(w, h, d), min(0.018, h * 0.25), 2), mat, m_base)
    hw, hh, hd = w * 0.47, h * 0.495, d * 0.47
    A.add(sweep([(-hw, hh, -hd), (hw, hh, -hd), (hw, hh, hd), (-hw, hh, hd), (-hw, hh, -hd)], 0.0052, 4), seam_mat, m_base)
    # Analytic symmetric diamond grid: U = x/dx, V = z/dz with lines U+V=2k and U-V=2m intersecting at even (U,V)
    u_lim, v_lim = w * 0.43, d * 0.42
    nx_c, nz_c = max(2, int(nx)), max(2, int(nz))
    dx, dz = u_lim / nx_c, v_lim / nz_c

    def _clip_diag(slope, offset):
        pts = []
        # V = slope * U + offset on [-nx_c, nx_c] x [-nz_c, nz_c]
        for uu in (-nx_c, nx_c):
            vv = slope * uu + offset
            if -nz_c - 1e-6 <= vv <= nz_c + 1e-6:
                pts.append((uu, max(-nz_c, min(nz_c, vv))))
        for vv in (-nz_c, nz_c):
            uu = (vv - offset) / slope
            if -nx_c - 1e-6 <= uu <= nx_c + 1e-6:
                pts.append((max(-nx_c, min(nx_c, uu)), vv))
        # Deduplicate corner hits
        uniq = []
        for p in pts:
            if not any(abs(p[0] - q[0]) < 1e-4 and abs(p[1] - q[1]) < 1e-4 for q in uniq):
                uniq.append(p)
        if len(uniq) == 2:
            p0, p1 = uniq
            if hypot((p1[0] - p0[0]) * dx, (p1[1] - p0[1]) * dz) > 0.03:
                A.add(sweep([
                    (p0[0] * dx, hh + 0.0018, p0[1] * dz),
                    (p1[0] * dx, hh + 0.0018, p1[1] * dz),
                ], 0.0030, 4), seam_mat, m_base)

    max_k = (nx_c + nz_c) // 2
    for k in range(-max_k, max_k + 1):
        _clip_diag(-1.0, 2.0 * k)
        _clip_diag(1.0, 2.0 * k)
    # Recessed tuft buttons placed precisely at every interior diamond crossing (iu + iv even)
    for iu in range(-nx_c + 1, nx_c):
        for iv in range(-nz_c + 1, nz_c):
            if (iu + iv) % 2 == 0:
                bx, bz = iu * dx, iv * dz
                A.add(cyl(0.0082, 0.0082, 0.0045, 8), seam_mat, m_base @ M(bx, hh + 0.0012, bz))
                A.add(cyl(0.0052, 0.0052, 0.0058, 6), "plastic_black", m_base @ M(bx, hh + 0.0018, bz))


def _add_canopy_fringe(A, w_half, y_edge, z0, z1, n_sc=12, mat_a="canvas_green", mat_b="canvas_cream", tint_a=0, tint_b=0, drop=0.034, sides_only=False):
    """Tight pleated striped canvas awning valance + fine scalloped hem along canopy eaves."""
    seg_z = (z1 - z0) / n_sc
    for sx in (1, -1):
        for k in range(n_sc):
            zz = z0 + (k + 0.5) * seg_z
            mat = mat_a if k % 2 == 0 else mat_b
            tt = tint_a if k % 2 == 0 else tint_b
            A.add(box(0.013, drop * 0.54, seg_z * 0.96), mat, M(sx * w_half, y_edge - drop * 0.24, zz), flat=True, tint=tt)
            A.add(cyl(min(seg_z * 0.44, drop * 0.42), min(seg_z * 0.44, drop * 0.42), 0.011, 8), mat,
                  M(sx * w_half, y_edge - drop * 0.52, zz, 0, 0, pi / 2), tint=tt)
    if sides_only:
        return
    nx_sc = max(8, int(round(n_sc * 0.85)))
    seg_x = (w_half * 1.94) / nx_sc
    for zz in (z0, z1):
        for k in range(nx_sc):
            xx = -w_half * 0.97 + (k + 0.5) * seg_x
            mat = mat_a if k % 2 == 0 else mat_b
            tt = tint_a if k % 2 == 0 else tint_b
            A.add(box(seg_x * 0.96, drop * 0.54, 0.013), mat, M(xx, y_edge - drop * 0.24, zz), flat=True, tint=tt)
            A.add(cyl(min(seg_x * 0.44, drop * 0.42), min(seg_x * 0.44, drop * 0.42), 0.011, 8), mat,
                  M(xx, y_edge - drop * 0.52, zz, pi / 2), tint=tt)


def _add_vintage_lamp(A, x, y, z, r=0.045, depth=0.068, shell_mat="chrome", visor=True,
                      visor_mat=None, rim_mat="chrome"):
    """Vintage bullet chrome/brass headlamp with stepped rim, curved hood visor & glowing lens."""
    prof = [(0.0, 0.0), (r * 0.58, depth * 0.14), (r * 0.92, depth * 0.48), (r, depth * 0.86), (r * 0.90, depth)]
    A.add(lathe(prof, 12), shell_mat, M(x, y, z - depth * 0.42, pi / 2))
    A.add(cyl(r * 1.05, r * 1.05, 0.012, 12), rim_mat, M(x, y, z + depth * 0.45, pi / 2))
    A.add(cyl(r * 0.88, r * 0.88, 0.010, 12), "glass_lamp", M(x, y, z + depth * 0.50, pi / 2))
    if visor:
        vm = visor_mat or rim_mat
        rv = r * 1.05
        z0 = z + depth * 0.39
        z1 = z + depth * 0.56 + 0.032
        hood_grid = []
        for k in range(9):
            a = -1.75 + 3.50 * k / 8.0
            ca, sa = cos(a), sin(a)
            droop = max(0.0, ca) * 0.010
            fwd = 0.006 + max(0.0, ca) * 0.010
            hood_grid.append([
                (x + sa * rv, y + ca * rv, z0),
                (x + sa * rv * 1.01, y + ca * rv * 0.99, 0.5 * (z0 + z1)),
                (x + sa * rv * 0.98, y + ca * rv - droop, z1 + fwd),
            ])
        A.add(solid_loft(hood_grid, 0.0045), vm)


def _add_side_reflectors_and_tie_hooks(b, x_wall, y_refl, z_refl_list, y_hook, z_hook_list,
                                       y_top_hook=None, z_top_hooks=()):
    """Side amber cargo-bed reflector bars + forged steel rope tie-hooks along side rails."""
    for sx in (1, -1):
        for zr_p in z_refl_list:
            b.add(box(0.012, 0.028, 0.112), "plastic_black", M(sx * (x_wall + 0.003), y_refl, zr_p), bev=0.002)
            b.add(box(0.007, 0.018, 0.094), "lens_amber", M(sx * (x_wall + 0.007), y_refl, zr_p), flat=True)
            for dz_r in (-0.050, 0.050):
                b.add(cyl(0.0024, 0.0024, 0.006, 6), "chrome", M(sx * (x_wall + 0.008), y_refl, zr_p + dz_r, 0, 0, pi / 2))
        for zh_p in z_hook_list:
            b.add(box(0.008, 0.022, 0.028), "steel_dark", M(sx * (x_wall + 0.002), y_hook + 0.006, zh_p), flat=True)
            b.add(sweep([
                (sx * (x_wall + 0.004), y_hook + 0.004, zh_p - 0.009),
                (sx * (x_wall + 0.018), y_hook - 0.008, zh_p - 0.006),
                (sx * (x_wall + 0.020), y_hook - 0.010, zh_p),
                (sx * (x_wall + 0.018), y_hook - 0.008, zh_p + 0.006),
                (sx * (x_wall + 0.004), y_hook + 0.004, zh_p + 0.009),
            ], 0.0040, 5), "steel_dark")
        if y_top_hook is not None:
            for zt_p in z_top_hooks:
                b.add(sweep([
                    (sx * (x_wall + 0.004), y_top_hook, zt_p - 0.010),
                    (sx * (x_wall + 0.018), y_top_hook - 0.006, zt_p),
                    (sx * (x_wall + 0.004), y_top_hook, zt_p + 0.010),
                ], 0.0038, 5), "chrome")


def _fender_arc(A, cx, cy, cz, r_in, r_out, hw, a0, a1, n=7, mat="paint", tint=1):
    """Curved wheel mudguard spanning angles [a0, a1] around X axle at (cx, cy, cz)."""
    secs = []
    for k in range(n):
        a = a0 + (a1 - a0) * k / (n - 1)
        sa, ca = sin(a), cos(a)
        secs.append([
            (cx - hw, cy + sa * r_in, cz + ca * r_in),
            (cx - hw * 0.78, cy + sa * r_out, cz + ca * r_out),
            (cx + hw * 0.78, cy + sa * r_out, cz + ca * r_out),
            (cx + hw, cy + sa * r_in, cz + ca * r_in),
        ])
    A.add(hs_subd(loft(secs), 1, 0.004), mat, tint=tint)


def _add_steering_wheel(B, pos, tilt=-0.52, r=0.145, handlebar_style=False):
    """Create tilted steering wheel or vintage handlebar tiller in world space at `B.steering`."""
    B.steering = dict(pos=pos, tilt=tilt)
    sw = B.part("steering")
    wm = M(pos[0], pos[1], pos[2], tilt, 0.0, 0.0)
    if handlebar_style:
        sw.add(cyl(0.022, 0.024, 0.06, 10), "plastic_black", wm @ M(0, 0, 0, pi / 2, 0, 0))
        sw.add(sweep([(-r * 1.15, -0.02, 0.02), (-r * 0.55, 0.01, 0.0), (0, 0, 0),
                      (r * 0.55, 0.01, 0.0), (r * 1.15, -0.02, 0.02)], 0.012, 8), "chrome", wm)
        for sx in (1, -1):
            sw.add(cyl(0.018, 0.018, 0.095, 10), "rubber", wm @ M(sx * r * 0.98, -0.01, 0.015, 0, 0, pi / 2))
    else:
        sw.add(sweep([(r * cos(t * pi / 6), r * sin(t * pi / 6), 0.0) for t in range(13)], 0.016, 8), "rubber", wm)
        sw.add(cyl(0.032, 0.032, 0.05, 10), "plastic_black", wm @ M(0, 0, 0, pi / 2, 0, 0))
        for t in (0.0, pi, 1.5 * pi):
            sw.add(box(r * 0.85, 0.022, 0.016), "alu", wm @ M(cos(t) * r * 0.45, sin(t) * r * 0.45, 0.0, 0, 0, t), flat=True)


def _add_rear_lamps(A, cx, y, z, span_x=0.38):
    """Crisp dual rear red brake + amber turn signal cluster."""
    for sx in (1, -1):
        A.add(box(0.16, 0.064, 0.038), "steel_dark", M(sx * span_x, y, z), flat=True)
        A.add(box(0.088, 0.048, 0.018), "lens_red", M(sx * (span_x + 0.032), y, z - 0.018), flat=True)
        A.add(box(0.050, 0.048, 0.018), "lens_amber", M(sx * (span_x - 0.045), y, z - 0.018), flat=True)


def _add_rain_curtain_bundle(A, x, y, z0, z1, r=0.022, body_mat="canvas_green", strap_mat="leather_tan", n_straps=3):
    """Rolled waterproof canvas side rain-curtain bundle with buckled retaining straps under canopy eaves."""
    zc = 0.5 * (z0 + z1)
    blen = max(0.20, z1 - z0)
    h = blen * 0.5
    prof = [
        (0.0, -h),
        (r * 0.72, -h + 0.008),
        (r * 0.98, -h + 0.04),
        (r * 1.02, -h * 0.4),
        (r * 0.96, 0.0),
        (r * 1.02, h * 0.4),
        (r * 0.98, h - 0.04),
        (r * 0.72, h - 0.008),
        (0.0, h),
    ]
    A.add(lathe(prof, 10), body_mat, M(x, y, zc, pi / 2))
    # Dark inner spiral roll core caps at ends
    for zz in (z0 + 0.004, z1 - 0.004):
        A.add(cyl(r * 0.46, r * 0.46, 0.008, 8), "plastic_black", M(x, y, zz, pi / 2))
    # Buckled retaining straps looping around the rolled bundle up to the canopy frame bar
    for k in range(n_straps):
        sz = z0 + blen * ((k + 0.5) / n_straps)
        A.add(cyl(r * 1.10, r * 1.10, 0.018, 10), strap_mat, M(x, y, sz, pi / 2))
        A.add(box(0.008, r * 1.6, 0.016), strap_mat, M(x, y + r * 0.95, sz), flat=True)
        A.add(box(0.010, 0.014, 0.018), "chrome", M(x + (r * 1.08 if x >= 0 else -r * 1.08), y, sz), flat=True)


def _add_slotted_deck_rails(A, w, y_top, z0, z1, n_slats=5, wood_mat="wood_weathered",
                            rail_mat="rubber", cross_cleats=True):
    """Crisp beveled wooden deck slats with drainage gaps, steel/rubber wear strips, cross cleats & carriage bolts."""
    zc = 0.5 * (z0 + z1)
    blen = max(0.12, z1 - z0)
    pitch_x = w / max(1, n_slats)
    slat_w = pitch_x * 0.78
    for k in range(n_slats):
        px = -w * 0.5 + (k + 0.5) * pitch_x
        plank_mat = wood_mat if k % 2 == 0 else ("wood" if wood_mat == "wood_weathered" else wood_mat)
        A.add(box(slat_w, 0.018, blen), plank_mat, M(px, y_top, zc), bev=0.0028)
        A.add(box(0.016, 0.008, blen - 0.025), rail_mat, M(px, y_top + 0.011, zc), bev=0.0015)
        for bz in (z0 + 0.032, zc, z1 - 0.032):
            A.add(cyl(0.0042, 0.0042, 0.005, 6), "chrome", M(px, y_top + 0.0155, bz))
    if cross_cleats:
        for zz in (z0 + 0.030, z1 - 0.030):
            A.add(box(w, 0.011, 0.026), "steel_dark", M(0, y_top + 0.011, zz), bev=0.002)
            for bx in (-w * 0.36, 0.0, w * 0.36):
                A.add(cyl(0.0048, 0.0048, 0.006, 6), "chrome", M(bx, y_top + 0.017, zz))


def _add_corner_markers(A, x_front, y_front, z_front, x_rear, y_rear, z_rear):
    """Amber front-corner and red rear-corner safety marker reflectors with dark housing bezels."""
    for sx in (1, -1):
        A.add(box(0.018, 0.028, 0.048), "plastic_black", M(sx * x_front, y_front, z_front), bev=0.002)
        A.add(box(0.010, 0.020, 0.036), "lens_amber", M(sx * (x_front + 0.006), y_front, z_front), flat=True)
        A.add(box(0.018, 0.028, 0.048), "plastic_black", M(sx * x_rear, y_rear, z_rear), bev=0.002)
        A.add(box(0.010, 0.020, 0.036), "lens_red", M(sx * (x_rear + 0.006), y_rear, z_rear), flat=True)


def _add_fork_reflectors(st, fork_x, y, z, pitch=0.0):
    """Amber side reflectors on front fork legs."""
    for sx in (1, -1):
        m = M(sx * fork_x, y, z, pitch)
        st.add(box(0.008, 0.034, 0.018), "plastic_black", m, bev=0.002)
        st.add(box(0.005, 0.026, 0.013), "lens_amber", m @ M(sx * 0.003, 0, 0), flat=True)


def _add_squeeze_bulb_horn(A, pos, rot_x=-0.06, rot_y=0.0, base_m=None):
    """Vintage flared chrome trumpet horn with black rubber squeeze bulb & handlebar clamp."""
    m = (base_m @ M(*pos, rot_x, rot_y, 0.0)) if base_m is not None else M(*pos, rot_x, rot_y, 0.0)
    A.add(cyl(0.014, 0.014, 0.012, 8), "steel_dark", m @ M(0, 0, 0, 0, 0, pi / 2))
    A.add(box(0.010, 0.022, 0.012), "chrome", m @ M(0, 0.010, 0), flat=True)
    # Tapered chrome trumpet horn barrel pointing forward (+Z)
    prof_horn = [(0.006, -0.016), (0.008, 0.012), (0.014, 0.044), (0.029, 0.068), (0.032, 0.075)]
    A.add(lathe(prof_horn, 14), "chrome", m @ M(0, 0.020, 0, pi / 2))
    A.add(cyl(0.024, 0.009, 0.014, 12), "plastic_black", m @ M(0, 0.020, 0.066, pi / 2))
    # Chrome ferrule + pear-shaped rubber squeeze bulb behind
    A.add(cyl(0.009, 0.009, 0.008, 10), "chrome", m @ M(0, 0.020, -0.018, pi / 2))
    prof_bulb = [(0.0, -0.066), (0.018, -0.056), (0.024, -0.042), (0.017, -0.026), (0.008, -0.018)]
    A.add(lathe(prof_bulb, 12), "rubber", m @ M(0, 0.020, 0, pi / 2))


def _add_rear_mudflap(b, x, y_top, z, w=0.14, h=0.15, tilt=0.14, mount_y=None):
    """Hanging rubber mudflap behind rear tire with steel/alloy strap clamp, bolts & safety reflector strip."""
    if mount_y is not None and mount_y > y_top + 0.01:
        for sx in (1, -1):
            b.add(box(0.016, mount_y - y_top + 0.01, 0.010), "steel_dark",
                  M(x + sx * (w * 0.34), 0.5 * (mount_y + y_top), z + 0.004), flat=True)
    mt = M(x, y_top, z, tilt)
    b.add(box(w + 0.012, 0.020, 0.014), "alu", mt, flat=True)
    for sx in (1, -1):
        b.add(cyl(0.0038, 0.0038, 0.018, 6), "chrome", mt @ M(sx * (w * 0.34), 0.0, 0.0, pi / 2))
    b.add(box(w, h, 0.010), "rubber", mt @ M(0.0, -h * 0.5, 0.0), flat=True)
    b.add(box(w * 0.88, 0.016, 0.012), "plastic_black", mt @ M(0.0, -h + 0.012, 0.0), flat=True)
    b.add(box(w * 0.56, 0.012, 0.006), "lens_red", mt @ M(0.0, -h + 0.028, -0.005), flat=True)


def _add_canopy_knuckle(b, pos, sx=1.0, r=0.014, lock_knob=False):
    """Forged alloy clevis hinge knuckle + chrome pivot pin + optional outboard thumb locking knob."""
    px, py, pz = pos
    b.add(box(0.020, r * 2.1, r * 1.9), "alu", M(px, py, pz), bev=0.002)
    b.add(cyl(r * 0.85, r * 0.85, 0.026, 8), "chrome", M(px, py, pz, 0, 0, pi / 2))
    b.add(cyl(r * 0.42, r * 0.42, 0.030, 6), "steel_dark", M(px, py, pz, 0, 0, pi / 2))
    if lock_knob:
        b.add(cyl(r * 0.72, r * 0.72, 0.012, 8), "plastic_black", M(px + sx * 0.018, py, pz, 0, 0, pi / 2))


def _add_canopy_folding_brace(b, p_lo, p_hi, sx=1.0, bow_z=0.030, r=0.008):
    """Articulated 2-piece hinged scissor folding support stay with central locking knuckle."""
    p_mid = (
        0.5 * (p_lo[0] + p_hi[0]) + sx * 0.008,
        0.5 * (p_lo[1] + p_hi[1]),
        0.5 * (p_lo[2] + p_hi[2]) + bow_z,
    )
    b.add(sweep([p_lo, p_mid], r, 6), "chrome")
    b.add(sweep([p_mid, p_hi], r, 6), "chrome")
    _add_canopy_knuckle(b, p_lo, sx=sx, r=r * 1.5, lock_knob=False)
    _add_canopy_knuckle(b, p_mid, sx=sx, r=r * 1.6, lock_knob=True)
    _add_canopy_knuckle(b, p_hi, sx=sx, r=r * 1.5, lock_knob=False)


def _add_brass_bell(A, pos, clamp_r=0.015, rot_x=0.0, rot_z=0.0, base_m=None):
    """Domed polished brass warning bell with clamp band, thumb clapper lever & finial nut."""
    m = (base_m @ M(*pos, rot_x, 0.0, rot_z)) if base_m is not None else M(*pos, rot_x, 0.0, rot_z)
    A.add(cyl(clamp_r, clamp_r, 0.013, 8), "steel_dark", m @ M(0, -0.010, 0, 0, 0, pi / 2))
    A.add(box(0.010, 0.012, 0.012), "steel_dark", m @ M(0, -0.002, 0), flat=True)
    prof_bell = [(0.023, 0.002), (0.022, 0.009), (0.016, 0.016), (0.007, 0.020), (0.0, 0.021)]
    A.add(lathe(prof_bell, 14), "brass", m)
    A.add(cyl(0.0045, 0.0045, 0.005, 8), "brass", m @ M(0, 0.022, 0))
    A.add(box(0.016, 0.004, 0.022), "steel_dark", m @ M(-0.018, 0.001, -0.012, 0, 0.35), flat=True)
    A.add(cyl(0.0045, 0.0045, 0.006, 6), "brass", m @ M(-0.022, 0.003, -0.020))


def _add_leaf_spring_pack(b, x, y_axle, z_axle, half_len=0.26, arch_drop=0.042, n_leaves=3,
                          upward_arch=False, frame_y=None):
    """Semi-elliptic multi-leaf spring pack with end shackle hangers & U-bolt axle clamp plates."""
    sgn = 1.0 if upward_arch else -1.0
    n_pts = 9
    for li in range(n_leaves):
        lh = half_len * (1.0 - li * 0.17)
        y_off = -sgn * li * 0.011
        pts = []
        for k in range(n_pts):
            u = -1.0 + 2.0 * k / (n_pts - 1)
            zz = z_axle + u * lh
            # Parabolic semi-elliptic bow: center touches axle seat, ends arch cleanly to chassis hangers
            yy = y_axle + y_off + sgn * arch_drop * (u * u)
            pts.append((x, yy, zz))
        b.add(sweep(pts, 0.016 if li == 0 else 0.014, 4, scale_y=0.28), "steel_dark")
    # Forward & rear spring eye shackles / chassis hanger brackets
    end_y = y_axle + sgn * arch_drop
    h_top = frame_y if frame_y is not None else (end_y + (0.036 if sgn > 0 else -0.010))
    for sz in (1, -1):
        ez = z_axle + sz * half_len
        b.add(cyl(0.011, 0.011, 0.040, 8), "chrome", M(x, end_y, ez, 0, 0, pi / 2))
        if abs(h_top - end_y) > 0.012:
            b.add(box(0.038, abs(h_top - end_y) + 0.016, 0.020), "steel_dark",
                  M(x, 0.5 * (h_top + end_y), ez), flat=True)
    # Central axle U-bolt saddle & bottom clamp plate
    b.add(box(0.044, 0.016, 0.068), "alu", M(x, y_axle - sgn * 0.014, z_axle), flat=True)
    for dz in (-0.022, 0.022):
        b.add(sweep([(x - 0.022, y_axle + 0.018, z_axle + dz),
                     (x - 0.022, y_axle - 0.022, z_axle + dz),
                     (x + 0.022, y_axle - 0.022, z_axle + dz),
                     (x + 0.022, y_axle + 0.018, z_axle + dz)], 0.0042, 4), "chrome")


def _build_xichlo(B, sp):
    """Build Xích lô đạp, Xích lô máy, and French Triporteur Peugeot."""
    st = sp.get("style", {})
    L, Wd, H = sp["dims_m"]
    wb = sp["wheelbase_m"]
    rw = sp["wheel_r"]
    pedals = bool(st.get("pedals"))
    canopy = bool(st.get("canopy"))
    box_cargo = bool(st.get("box_cargo"))
    has_engine = bool(st.get("engine"))

    # Wheel placement strictly inside [-L/2, +L/2]
    zr = -L * 0.5 + rw + 0.045
    zf = zr + wb
    wx = Wd * 0.5 - 0.042
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * wx, rw, zf), rw, 0.046, steer=True, style="wire", side=sx, seg=24)
    B.wheel("wheel_r", (0.0, rw, zr), rw, 0.052, style="wire", seg=24)

    # Rear rider saddle + handlebar grips aligned to BIKE ride/pedal ergonomics
    seat_y = 0.78
    seat_z = zr + 0.16
    S = (0.0, seat_y, seat_z)
    gx, gy, gz = 0.28, seat_y + 0.28, seat_z + 0.36
    head_z = gz + 0.06
    B.steer = dict(pos=(0.0, seat_y - 0.04, head_z), rake=-0.16)
    st_part = B.part("steer")
    st_part.add(sweep([(0.0, gy, gz + 0.015), (0.0, 0.64, head_z)], 0.015, 10), "chrome")
    st_part.add(sweep([(-gx - 0.02, gy, gz), (-gx * 0.45, gy + 0.012, gz + 0.025), (0, gy - 0.01, gz + 0.032),
                       (gx * 0.45, gy + 0.012, gz + 0.025), (gx + 0.02, gy, gz)], 0.014, 10), "chrome")
    for sx in (1, -1):
        gm = M(sx * gx, gy, gz, 0, 0, pi / 2)
        st_part.add(cyl(0.021, 0.021, 0.11, 10), "rubber", gm)
        st_part.add(cyl(0.019, 0.019, 0.012, 10), "chrome", gm @ M(0, -sx * 0.060, 0))
        st_part.add(box(0.024, 0.018, 0.028), "plastic_black", M(sx * (gx - 0.056), gy + 0.004, gz + 0.018), bev=0.003)
        st_part.add(sweep([(sx * (gx - 0.05), gy - 0.008, gz + 0.03), (sx * (gx + 0.025), gy - 0.010, gz + 0.05)], 0.0052, 6, scale_y=0.45), "alu")
        st_part.add(cyl(0.0065, 0.0065, 0.008, 6), "alu", M(sx * (gx + 0.025), gy - 0.010, gz + 0.05))
    _add_brass_bell(st_part, (0.115, gy + 0.008, gz + 0.026), clamp_r=0.015)
    _add_squeeze_bulb_horn(st_part, (-0.155, gy + 0.004, gz + 0.018), rot_x=-0.06, rot_y=-0.12)
    if box_cargo or canopy:
        # Vintage left chrome rearview mirror with reflective glass lens
        st_part.add(sweep([(gx - 0.05, gy + 0.015, gz + 0.01), (gx - 0.03, gy + 0.12, gz + 0.018)], 0.0045, 5), "chrome")
        st_part.add(cyl(0.036, 0.032, 0.012, 10), "chrome", M(gx - 0.03, gy + 0.135, gz + 0.02, pi / 2, -0.18, -0.08))
        st_part.add(cyl(0.030, 0.030, 0.004, 12), "mirror_glass", M(gx - 0.03, gy + 0.135, gz + 0.013, pi / 2, -0.18, -0.08))

    b = B.part("body", ground=True)
    # Headtube lug & swan-neck under-frame uniting rear bicycle triangle with front axle
    b.add(cyl(0.023, 0.023, 0.16, 10), "paint", M(0.0, 0.71, head_z, -0.16), tint=1)
    bb = (0.0, 0.34, seat_z + 0.22)
    spine_mid = (0.0, 0.44, 0.06)
    for p, q in ((spine_mid, bb), (bb, (0.0, seat_y - 0.08, seat_z)),
                 (spine_mid, (0.0, 0.68, head_z)), ((0.0, 0.68, head_z), (0.0, seat_y - 0.08, seat_z))):
        b.add(sweep([p, q], 0.020, 10), "paint", tint=1)

    # Front axle, twin semi-elliptic leaf springs & curved front mudguards (strictly clear of tub floor)
    b.add(cyl(0.017, 0.017, wx * 2.0, 10), "steel_dark", M(0, rw, zf, 0, 0, pi / 2))
    spring_x = wx - 0.145
    y_tub_bot = rw + 0.048
    for sx in (1, -1):
        _add_leaf_spring_pack(b, sx * spring_x, rw + 0.014, zf, half_len=0.20, arch_drop=0.028,
                              n_leaves=3, upward_arch=False, frame_y=rw - 0.012)
        b.add(sweep([(sx * (spring_x - 0.02), rw + 0.014, zf + 0.16),
                     (sx * (spring_x - 0.05), rw + 0.025, 0.12), spine_mid], 0.014, 8), "paint", tint=1)
        # Perforated front brake rotor + stationary mechanical brake caliper + backing plate on each front wheel
        w_asset = B.wheels[0 if sx > 0 else 1]["asset"]
        xr = -sx * 0.026
        r_rot = 0.082
        r_in_rot = r_rot * 0.62
        w_asset.add(sweep([(xr, sin(2 * pi * k / 16) * (r_rot - 0.003), cos(2 * pi * k / 16) * (r_rot - 0.003))
                           for k in range(17)], 0.0038, 4, scale_y=0.55), "rotor_steel")
        w_asset.add(sweep([(xr, sin(2 * pi * k / 16) * (r_in_rot + 0.003), cos(2 * pi * k / 16) * (r_in_rot + 0.003))
                           for k in range(17)], 0.0040, 4, scale_y=0.55), "rotor_steel")
        for k in range(10):
            a_r = 2 * pi * k / 10
            sa_r, ca_r = sin(a_r), cos(a_r)
            w_asset.add(box(0.0035, 0.009, r_rot - r_in_rot - 0.004), "rotor_steel",
                        M(xr, sa_r * (r_in_rot + r_rot) * 0.5, ca_r * (r_in_rot + r_rot) * 0.5, -a_r), flat=True)
            a_h = a_r + pi / 10
            w_asset.add(cyl(0.0038, 0.0038, 0.0048, 6), "wheel_liner",
                        M(xr, sin(a_h) * (r_rot - 0.013), cos(a_h) * (r_rot - 0.013), 0, 0, pi / 2))
        w_asset.add(cyl(0.024, 0.024, 0.008, 10), "steel_dark", M(xr, 0, 0, 0, 0, pi / 2))
        b.add(cyl(0.044, 0.044, 0.016, 12), "alu", M(sx * (wx - 0.032), rw, zf, 0, 0, pi / 2))
        b.add(box(0.024, 0.056, 0.038), "steel_dark", M(sx * (wx - 0.026), rw + 0.052, zf - 0.046, 0.45), bev=0.004)
        b.add(cyl(0.008, 0.008, 0.027, 8), "chrome", M(sx * (wx - 0.026), rw + 0.052, zf - 0.046, 0, 0, pi / 2))
        b.add(box(0.012, 0.044, 0.014), "chrome", M(sx * (wx - 0.042), rw + 0.022, zf - 0.014, -0.25), flat=True)
        b.add(sweep([(0.0, rw - 0.02, zf - 0.09), (sx * (wx - 0.040), rw + 0.038, zf - 0.020)], 0.0042, 5), "steel_dark")
        _fender_arc(b, sx * wx, rw, zf, rw + 0.026, rw + 0.048, 0.036, 0.30, 2.60, n=8, mat="chrome" if not canopy else "paint", tint=(0 if not canopy else 1))
        for fa in (0.72, 2.18):
            b.add(sweep([(sx * (wx - 0.032), rw, zf),
                         (sx * wx, rw + sin(fa) * (rw + 0.036), zf + cos(fa) * (rw + 0.036))], 0.0045, 5), "chrome")
    # Driver under-spine brake pushrod + equalizer clevis connecting foot pedal / brake arm to front axle
    b.add(sweep([(-0.042, bb[1] - 0.02, bb[2] + 0.08), (0.0, spine_mid[1] - 0.025, spine_mid[2]),
                 (0.0, rw - 0.02, zf - 0.09)], 0.0048, 5), "steel_dark")
    b.add(cyl(0.010, 0.010, 0.046, 8), "alu", M(0.0, rw - 0.02, zf - 0.09, 0, 0, pi / 2))
    b.add(box(0.042, 0.012, 0.028), "rubber", M(-0.095, bb[1] - 0.01, bb[2] + 0.14), bev=0.003)
    b.add(sweep([(-0.095, bb[1] - 0.01, bb[2] + 0.14), (-0.042, bb[1] - 0.02, bb[2] + 0.08)], 0.0055, 5), "chrome")

    if box_cargo:
        # 1950s French Triporteur Peugeot wooden/steel front cargo crate with beveled planks & forged lid hinges
        z_box0, z_box1 = 0.04, zf + 0.28
        zc_b = 0.5 * (z_box0 + z_box1)
        blen = z_box1 - z_box0
        bw = wx * 1.48
        y0_b, y1_b = 0.40, 0.80
        # Steel chassis cradle + recessed dark inner box liner + beveled wooden slatted cargo walls & corner rivets
        b.add(box(bw, 0.035, blen), "steel_dark", M(0, y0_b, zc_b), bev=0.004)
        b.add(box(bw - 0.052, y1_b - y0_b - 0.025, blen - 0.045), "wheel_liner", M(0, 0.5 * (y0_b + y1_b), zc_b), flat=True)
        for sx in (1, -1):
            for kz in range(3):
                yp = y0_b + 0.08 + kz * 0.11
                pmat = "wood_weathered" if kz != 1 else "wood"
                b.add(box(0.024, 0.094, blen - 0.024), pmat, M(sx * (bw * 0.5 - 0.012), yp, zc_b), bev=0.003)
                for rz_b in (z_box0 + 0.020, z_box1 - 0.020):
                    b.add(cyl(0.0045, 0.0045, 0.012, 6), "chrome", M(sx * (bw * 0.5 + 0.004), yp, rz_b, 0, 0, pi / 2))
            b.add(box(0.032, y1_b - y0_b + 0.02, 0.034), "steel_dark", M(sx * (bw * 0.5 - 0.012), 0.5 * (y0_b + y1_b), z_box0 + 0.016), bev=0.003)
            b.add(box(0.032, y1_b - y0_b + 0.02, 0.034), "steel_dark", M(sx * (bw * 0.5 - 0.012), 0.5 * (y0_b + y1_b), z_box1 - 0.016), bev=0.003)
            b.add(box(0.034, 0.028, blen + 0.02), "paint", M(sx * (bw * 0.5 - 0.01), y1_b, zc_b), bev=0.003, tint=1)
        for zz in (z_box0 + 0.014, z_box1 - 0.014):
            for kz in range(3):
                yp = y0_b + 0.08 + kz * 0.11
                pmat = "wood_weathered" if kz != 1 else "wood"
                b.add(box(bw - 0.024, 0.094, 0.024), pmat, M(0, yp, zz), bev=0.003)
                for rx_b in (-bw * 0.44, bw * 0.44):
                    b.add(cyl(0.0045, 0.0045, 0.012, 6), "chrome", M(rx_b, yp, zz + (0.014 if zz > zc_b else -0.014), pi / 2))
        # Hinged metal/wood lid + crisp beveled wood slats + forged rear strap hinges + front leather/brass clasp hasps
        b.add(hs_bevel(box(bw + 0.012, 0.034, blen + 0.012), 0.008, 2), "paint", M(0, y1_b + 0.018, zc_b), tint=1)
        _add_slotted_deck_rails(b, bw - 0.10, y1_b + 0.035, z_box0 + 0.055, z_box1 - 0.055,
                                n_slats=5, wood_mat="wood_weathered", rail_mat="steel_dark", cross_cleats=True)
        for sx in (1, -1):
            hx = sx * (bw * 0.30)
            # Rear forged iron lid strap hinges (pivot barrel + chrome pin + top & back leaves + rivets)
            b.add(cyl(0.011, 0.011, 0.052, 8), "steel_dark", M(hx, y1_b + 0.024, z_box0 - 0.008, 0, 0, pi / 2))
            b.add(cyl(0.0052, 0.0052, 0.060, 6), "chrome", M(hx, y1_b + 0.024, z_box0 - 0.008, 0, 0, pi / 2))
            b.add(box(0.034, 0.010, 0.115), "steel_dark", M(hx, y1_b + 0.036, z_box0 + 0.048), bev=0.002)
            b.add(box(0.034, 0.095, 0.012), "steel_dark", M(hx, y1_b - 0.026, z_box0 - 0.006), bev=0.002)
            for rz_h in (z_box0 + 0.025, z_box0 + 0.075):
                b.add(cyl(0.004, 0.004, 0.006, 6), "chrome", M(hx, y1_b + 0.042, rz_h))
            # Front leather hold-down straps + brass buckle hasps
            b.add(box(0.032, 0.048, 0.088), "leather_tan", M(sx * 0.18, y1_b + 0.022, z_box1 - 0.028), bev=0.003)
            b.add(box(0.036, 0.028, 0.016), "brass", M(sx * 0.18, y1_b - 0.002, z_box1 + 0.014), bev=0.002)
            b.add(box(0.024, 0.018, 0.010), "steel_dark", M(sx * 0.18, y1_b + 0.036, z_box1 + 0.004), bev=0.002)
        _add_corner_markers(b, bw * 0.504, y1_b - 0.05, z_box1 - 0.05, bw * 0.504, y1_b - 0.05, z_box0 + 0.05)
        b.add(sweep([(-0.28, 0.40, z_box1), (-0.26, 0.44, L * 0.5 - 0.02), (0.26, 0.44, L * 0.5 - 0.02), (0.28, 0.40, z_box1)], 0.013, 6), "steel_dark")
        _add_vintage_lamp(b, 0.0, 0.50, L * 0.5 - 0.035, r=0.046, depth=0.065, shell_mat="chrome", visor=True)
    else:
        # Classic Vietnamese Xích lô sculpted carriage tub + recessed slotted deck floor + diamond cushion + striped canopy
        z_tub0, z_tub1 = 0.06, zf + 0.18
        zt_mid = 0.5 * (z_tub0 + z_tub1)
        tub_w = wx * 1.68
        y_tub_bot = rw + 0.04
        b.add(hs_subd(loft([rsec(tub_w, y_tub_bot, 0.435, z_tub0, 0.05), rsec(tub_w, y_tub_bot, 0.435, z_tub1, 0.05)]), 1, 0.010), "paint", tint=1)
        b.add(hs_bevel(box(tub_w + 0.02, 0.44, 0.060), 0.014, 2), "paint", M(0, 0.72, z_tub0 + 0.02, -0.18), tint=1)
        for sx in (1, -1):
            b.add(hs_bevel(box(0.042, 0.28, z_tub1 - z_tub0 - 0.04), 0.009, 2), "paint", M(sx * (tub_w * 0.5), 0.57, zt_mid), tint=1)
            b.add(sweep([(sx * (tub_w * 0.51), 0.74, z_tub0 + 0.06), (sx * (tub_w * 0.51), 0.74, z_tub1 - 0.18),
                         (sx * (tub_w * 0.51), 0.66, z_tub1 + 0.02)], 0.018, 8), "chrome")
        _add_corner_markers(b, tub_w * 0.526, 0.64, z_tub1 - 0.03, tub_w * 0.526, 0.56, z_tub0 + 0.05)
        # Diamond-quilted buttoned burgundy passenger cushion (top at y=0.50m -> head_top=1.31m) + quilted backrest
        _add_quilted_cushion(b, tub_w - 0.10, 0.085, 0.48, (0, 0.458, zt_mid - 0.04), pitch=0.0, nx=4, nz=3)
        _add_quilted_cushion(b, tub_w - 0.12, 0.060, 0.40, (0, 0.73, z_tub0 + 0.08), pitch=pi / 2 - 0.18, nx=4, nz=3)
        # Slotted wooden/rubber floor deck rails in carriage footwell + stepped front footboard
        _add_slotted_deck_rails(b, tub_w - 0.14, 0.438, zt_mid + 0.20, z_tub1 - 0.03,
                                n_slats=5, wood_mat="wood_weathered", rail_mat="rubber", cross_cleats=False)
        b.add(box(tub_w - 0.16, 0.024, 0.26), "steel_dark", M(0, 0.245, z_tub1 + 0.12, -0.08), flat=True)
        for k in range(5):
            px = (-0.40 + k * 0.20) * (tub_w - 0.20)
            b.add(box(0.068, 0.014, 0.24), "wood_weathered", M(px, 0.260, z_tub1 + 0.12, -0.08), flat=True)
            b.add(box(0.016, 0.008, 0.22), "rubber", M(px, 0.270, z_tub1 + 0.12, -0.08), flat=True)
        for sx in (1, -1):
            b.add(sweep([(sx * (tub_w * 0.34), y_tub_bot + 0.02, z_tub1 - 0.04), (sx * (tub_w * 0.34), 0.245, z_tub1 + 0.20)], 0.014, 6), "paint", tint=1)
        # Front smoothly curved wrap-around chrome/painted carriage bumper bar + overriders + bullet headlamp
        z_bmp_end = z_tub1 + 0.16
        z_bmp_tip = L * 0.5 - 0.028
        bmp_pts = []
        for k in range(11):
            a = -0.5 * pi + pi * (k / 10.0)
            bx = sin(a) * 0.30
            bz = z_bmp_end + cos(a) * max(0.08, z_bmp_tip - z_bmp_end)
            by = 0.255 + 0.082 * (cos(a) ** 0.7)
            bmp_pts.append((bx, by, bz))
        b.add(sweep(bmp_pts, 0.0135, 8), "chrome")
        for sx in (1, -1):
            b.add(sweep([(sx * 0.22, 0.245, z_tub1 + 0.18), (sx * 0.16, 0.325, z_bmp_tip - 0.025)], 0.0095, 6), "steel_dark")
            b.add(box(0.026, 0.044, 0.026), "rubber", M(sx * 0.15, 0.330, z_bmp_tip - 0.022), bev=0.004)
        b.add(box(0.026, 0.040, 0.022), "chrome", M(0, 0.36, L * 0.5 - 0.035), flat=True)
        _add_vintage_lamp(b, 0.0, 0.40, L * 0.5 - 0.035, r=0.044, depth=0.065, shell_mat="chrome",
                          visor=True, visor_mat="brass", rim_mat="brass")
        B.anchors["seat2"] = (0.0, 0.50, zt_mid - 0.06)

        if canopy:
            # Iconic Hanoi/Saigon striped green & cream folding canopy raised cleanly (>=15cm headroom above head_top=1.31m)
            can_peak = max(H + 0.08, 1.46)
            h_can_base = can_peak - 0.27
            n_stripes = 7
            z_can_b, z_can_m, z_can_f = z_tub0 + 0.02, zt_mid - 0.06, zt_mid + 0.22
            for si in range(n_stripes):
                a0, a1 = pi * si / n_stripes, pi * (si + 1) / n_stripes
                s_grid = []
                for k in range(3):
                    a = a0 + (a1 - a0) * k / 2
                    s_grid.append([
                        ((tub_w * 0.52) * cos(a), h_can_base + 0.270 * sin(a), z_can_b),
                        ((tub_w * 0.52) * cos(a), h_can_base + 0.015 + 0.270 * sin(a), z_can_m),
                        ((tub_w * 0.52) * cos(a), h_can_base + 0.030 + 0.270 * sin(a), z_can_f),
                    ])
                b.add(solid_loft(s_grid, 0.008), "canvas_green" if si % 2 == 0 else "canvas_cream")
            # Scalloped striped awning fringe trim + front lip + 5 curved chrome inner ribs + V-struts + rolled side rain curtains
            _add_canopy_fringe(b, tub_w * 0.52, h_can_base + 0.010, z_can_b + 0.01, z_can_f - 0.01, n_sc=9, drop=0.032, sides_only=True)
            for sx in (1, -1):
                _add_rain_curtain_bundle(b, sx * (tub_w * 0.49), h_can_base - 0.008, z_can_b + 0.04, z_can_f - 0.04,
                                         r=0.020, body_mat="canvas_green", strap_mat="leather_tan", n_straps=3)
            b.add(sweep([((tub_w * 0.525) * cos(a), h_can_base + 0.012 + 0.275 * sin(a), z_can_f)
                         for a in [i * pi / 12 for i in range(13)]], 0.012, 6), "canvas_cream")
            for kz in range(5):
                t_r = kz / 4.0
                bz = z_can_b + 0.02 + (z_can_f - z_can_b - 0.05) * t_r
                dy_z = 0.025 * t_r
                b.add(sweep([((tub_w * 0.50) * cos(a), h_can_base + dy_z + 0.260 * sin(a), bz)
                             for a in [i * pi / 12 for i in range(13)]], 0.0085, 6), "chrome")
            for sx in (1, -1):
                p_f_lo = (sx * (tub_w * 0.51), 0.72, z_tub1 - 0.14)
                p_f_hi = (sx * (tub_w * 0.50), h_can_base + 0.025, z_can_f - 0.03)
                p_b_lo = (sx * (tub_w * 0.51), 0.72, z_tub0 + 0.06)
                p_b_hi = (sx * (tub_w * 0.50), h_can_base, z_can_b + 0.02)
                p_m_hi = (sx * (tub_w * 0.50), h_can_base + 0.015, z_can_m)
                # Articulated folding canopy bows + mid-height knee joints & scissor folding spreader
                _add_canopy_folding_brace(b, p_f_lo, p_f_hi, sx=sx, bow_z=0.028, r=0.0085)
                _add_canopy_folding_brace(b, p_b_lo, p_b_hi, sx=sx, bow_z=-0.026, r=0.0085)
                b.add(sweep([p_f_lo, p_m_hi], 0.007, 5), "chrome")
                _add_canopy_knuckle(b, p_m_hi, sx=sx, r=0.012, lock_knob=False)
                p_f_mid = (0.5 * (p_f_lo[0] + p_f_hi[0]) + sx * 0.008, 0.5 * (p_f_lo[1] + p_f_hi[1]), 0.5 * (p_f_lo[2] + p_f_hi[2]) + 0.028)
                _add_canopy_folding_brace(b, p_f_mid, p_m_hi, sx=sx, bow_z=-0.022, r=0.0065)

    # Rear triangle stays, spoke-stayed mudguard, hanging mudflap, sprung leather saddle, tubular luggage rack, taillight & plate
    for sx in (1, -1):
        b.add(sweep([(sx * 0.040, bb[1], bb[2]), (sx * 0.055, rw, zr)], 0.013, 8), "paint", tint=1)
        b.add(sweep([(sx * 0.032, seat_y - 0.08, seat_z), (sx * 0.055, rw, zr)], 0.011, 8), "paint", tint=1)
        for fa in (0.70, 2.22):
            b.add(sweep([(sx * 0.048, rw, zr), (sx * 0.032, rw + sin(fa) * (rw + 0.038), zr + cos(fa) * (rw + 0.038))], 0.0042, 4), "chrome")
    _fender_arc(b, 0.0, rw, zr, rw + 0.026, rw + 0.050, 0.042, 0.30, 2.82, n=11, mat="paint", tint=1)
    _add_rear_mudflap(b, 0.0, rw + sin(2.80) * (rw + 0.038), zr + cos(2.80) * (rw + 0.038) - 0.004, w=0.088, h=0.17, tilt=0.14)
    b.add(cyl(0.013, 0.013, 0.09, 8), "chrome", M(0, seat_y - 0.05, seat_z + 0.01))
    b.add(hs_subd(loft([
        rsec(0.070, seat_y - 0.038, seat_y, seat_z + 0.12, 0.018),
        rsec(0.145, seat_y - 0.042, seat_y, seat_z + 0.01, 0.026),
        rsec(0.220, seat_y - 0.042, seat_y + 0.005, seat_z - 0.11, 0.030),
    ]), 1, 0.006), "leather_tan")
    b.add(sweep([
        (-0.022, seat_y - 0.001, seat_z + 0.11),
        (-0.060, seat_y - 0.001, seat_z + 0.01),
        (-0.094, seat_y + 0.004, seat_z - 0.096),
        (0.0, seat_y + 0.006, seat_z - 0.106),
        (0.094, seat_y + 0.004, seat_z - 0.096),
        (0.060, seat_y - 0.001, seat_z + 0.01),
        (0.022, seat_y - 0.001, seat_z + 0.11),
    ], 0.0026, 4), "stitch_tan")
    b.add(sweep([(0.0, seat_y + 0.001, seat_z + 0.06), (0.0, seat_y + 0.004, seat_z - 0.07)], 0.0034, 4), "leather_dark")
    for rx, rz in ((-0.072, -0.098), (-0.036, -0.104), (0.0, -0.106), (0.036, -0.104), (0.072, -0.098)):
        b.add(cyl(0.0042, 0.0042, 0.0045, 6), "brass", M(rx, seat_y + 0.006, seat_z + rz))
    for sx in (1, -1):
        b.add(sweep([(sx * 0.024, seat_y - 0.044, seat_z + 0.07), (sx * 0.052, seat_y - 0.062, seat_z - 0.07)], 0.0042, 4), "chrome")
        _coil_spring(b, "chrome", sx * 0.052, seat_y - 0.06, seat_z - 0.07, seat_y - 0.02, seat_z - 0.07, r=0.015, coils=3)
    # Open tubular chrome rear luggage rack over rear wheel
    ry_rk = rw * 2 + 0.05
    b.add(sweep([(-0.085, ry_rk, zr + 0.16), (-0.085, ry_rk, zr - 0.15), (0.085, ry_rk, zr - 0.15), (0.085, ry_rk, zr + 0.16)], 0.007, 6), "chrome")
    for rx_r in (-0.042, 0.0, 0.042):
        b.add(sweep([(rx_r, ry_rk, zr - 0.15), (rx_r, ry_rk, zr + 0.16)], 0.005, 5), "chrome")
    for rz_r in (-0.09, 0.02, 0.13):
        b.add(sweep([(-0.085, ry_rk, zr + rz_r), (0.085, ry_rk, zr + rz_r)], 0.005, 5), "chrome")
    for sx in (1, -1):
        b.add(sweep([(sx * 0.085, ry_rk - 0.01, zr - 0.12), (sx * 0.055, rw, zr)], 0.006, 6), "chrome")
        b.add(sweep([(sx * 0.085, ry_rk - 0.01, zr + 0.14), (sx * 0.055, rw, zr)], 0.006, 6), "chrome")

    if pedals:
        # Working crankset + opposing crank arms + counter-rotating pedals + drive chain
        fx = 0.145
        dy0, dz0 = 0.042, 0.145
        arm_r = hypot(dy0, dz0)
        dx_c = -0.052
        crank_a = Asset(f"{B.vid}_crank", B.vid, ground=False, pbr=True)
        crank_a.add(sweep([(dx_c, sin(2 * pi * k / 24) * 0.072, cos(2 * pi * k / 24) * 0.072) for k in range(25)], 0.0052, 4, scale_y=0.55), "alu")
        crank_a.add(sweep([(dx_c - 0.005, sin(2 * pi * k / 20) * 0.077, cos(2 * pi * k / 20) * 0.077) for k in range(21)], 0.0046, 4, scale_y=0.45), "chrome")
        for k in range(5):
            a = 2 * pi * k / 5
            crank_a.add(sweep([(dx_c, sin(a) * 0.016, cos(a) * 0.016), (dx_c, sin(a) * 0.068, cos(a) * 0.068)], 0.0055, 4), "alu")
            crank_a.add(cyl(0.0038, 0.0038, 0.008, 6), "chrome", M(dx_c, sin(a) * 0.062, cos(a) * 0.062, 0, 0, pi / 2))
        crank_a.add(cyl(0.022, 0.022, 0.012, 10), "alu", M(dx_c, 0, 0, 0, 0, pi / 2))
        crank_a.add(cyl(0.015, 0.015, 2 * fx + 0.02, 8), "steel", M(0, 0, 0, 0, 0, pi / 2))
        crank_a.add(sweep([(fx, 0, 0), (fx, dy0, dz0)], 0.010, 6), "alu")
        crank_a.add(sweep([(-fx, 0, 0), (-fx, -dy0, -dz0)], 0.010, 6), "alu")
        # Classic painted/chrome upper chain guard fairing along drive chain
        b.add(sweep([
            (dx_c - 0.004, bb[1] - 0.015, bb[2] + 0.076),
            (dx_c - 0.004, bb[1] + 0.068, bb[2] + 0.036),
            (dx_c - 0.004, bb[1] + 0.074, bb[2] - 0.030),
            (dx_c - 0.004, 0.5 * (bb[1] + rw) + 0.045, 0.5 * (bb[2] + zr)),
            (dx_c - 0.004, rw + 0.034, zr + 0.024),
        ], 0.016, 5, scale_y=0.35), "paint", tint=1)
        # Rear caliper brake on xích lô rear axle + rotor
        w_rear = B.wheels[2]["asset"]
        w_rear.add(sweep([(0.026, sin(2 * pi * k / 14) * 0.068, cos(2 * pi * k / 14) * 0.068) for k in range(15)], 0.0036, 4, scale_y=0.55), "rotor_steel")
        for k in range(8):
            a_rr = 2 * pi * k / 8
            w_rear.add(box(0.0035, 0.008, 0.022), "rotor_steel", M(0.026, sin(a_rr) * 0.055, cos(a_rr) * 0.055, -a_rr), flat=True)
            w_rear.add(cyl(0.0032, 0.0032, 0.0046, 6), "wheel_liner", M(0.026, sin(a_rr + 0.2) * 0.058, cos(a_rr + 0.2) * 0.058, 0, 0, pi / 2))
        b.add(box(0.022, 0.048, 0.034), "steel_dark", M(0.026, rw + 0.044, zr + 0.040, -0.45), bev=0.004)
        ped_l = Asset(f"{B.vid}_pedal_L", B.vid, ground=False, pbr=True)
        ped_l.add(hs_bevel(box(0.086, 0.022, 0.092), 0.004, 2), "rubber", M(0.015, 0, 0))
        ped_l.add(cyl(0.006, 0.006, 0.036, 6), "steel", M(-0.012, 0, 0, 0, 0, pi / 2))
        ped_r = Asset(f"{B.vid}_pedal_R", B.vid, ground=False, pbr=True)
        ped_r.add(hs_bevel(box(0.086, 0.022, 0.092), 0.004, 2), "rubber", M(-0.015, 0, 0))
        ped_r.add(cyl(0.006, 0.006, 0.036, 6), "steel", M(0.012, 0, 0, 0, 0, pi / 2))
        B.set_crank(bb, arm_r, {"L": (fx + 0.02, dy0, dz0), "R": (-(fx + 0.02), -dy0, -dz0)}, crank_a, ped_l, ped_r)
        b.add(cyl(0.028, 0.028, 0.012, 12), "steel", M(dx_c, rw, zr, 0, 0, pi / 2))
        b.add(sweep([(dx_c, bb[1] + 0.06, bb[2]), (dx_c, rw + 0.024, zr)], 0.005, 6), "steel_dark")
        b.add(sweep([(dx_c, bb[1] - 0.06, bb[2]), (dx_c, rw - 0.024, zr)], 0.005, 6), "steel_dark")
        B.anchors["foot_l"] = (fx + 0.02, bb[1] + dy0, bb[2] + dz0)
        B.anchors["foot_r"] = (-(fx + 0.02), bb[1] - dy0, bb[2] - dz0)
    else:
        # Motorized xích lô máy: compact engine block, cooling fins, clutch cover, tapered chrome muffler & tank
        if has_engine:
            b.add(hs_bevel(box(0.20, 0.16, 0.22), 0.016, 2), "alu", M(0, bb[1] - 0.02, bb[2] + 0.02))
            for sx in (1, -1):
                b.add(cyl(0.056, 0.056, 0.028, 10), "alu", M(sx * 0.104, bb[1] - 0.02, bb[2] + 0.02, 0, 0, pi / 2))
            for kf in range(6):
                b.add(box(0.145, 0.008, 0.125), "steel_dark", M(0, bb[1] + 0.055 + kf * 0.015, bb[2] + 0.04), flat=True)
            b.add(sweep([(-0.09, bb[1], bb[2]), (-0.13, 0.22, zr + 0.15)], 0.015, 8), "chrome")
            b.add(cyl(0.032, 0.036, 0.30, 12), "chrome", M(-0.135, 0.25, zr - 0.01, pi / 2 - 0.06))
            b.add(cyl(0.036, 0.020, 0.065, 12), "steel_dark", M(-0.135, 0.26, zr - 0.19, pi / 2 - 0.06))
            b.add(hs_subd(box(0.16, 0.13, 0.26), 1, 0.015), "paint", M(0, 0.66, head_z - 0.18), tint=1)
        for sx in (1, -1):
            b.add(cyl(0.011, 0.011, 0.06, 6), "steel", M(sx * 0.14, seat_y - 0.40, seat_z + 0.35, 0, 0, pi / 2))
            b.add(hs_bevel(box(0.09, 0.026, 0.038), 0.005, 2), "rubber", M(sx * 0.175, seat_y - 0.40, seat_z + 0.35))
        B.anchors["foot_l"] = (0.17, seat_y - 0.40, seat_z + 0.35)
        B.anchors["foot_r"] = (-0.17, seat_y - 0.40, seat_z + 0.35)

    B.anchors["seat"] = S
    B.anchors["grip_l"] = (gx, gy, gz)
    B.anchors["grip_r"] = (-gx, gy, gz)

    # Rear taillight & license plate anchored cleanly to rear mudguard and luggage rack
    pz_r = min(-L * 0.5 + 0.015, zr - rw - 0.02)
    b.add(sweep([(0.0, ry_rk, zr - 0.14), (0.0, 0.62, pz_r + 0.03), (0.0, 0.48, pz_r + 0.015)], 0.0085, 6), "steel_dark")
    b.add(box(0.032, 0.16, 0.016), "steel_dark", M(0, 0.55, pz_r + 0.022), flat=True)
    b.add(box(0.08, 0.045, 0.03), "lens_red", M(0, 0.62, pz_r + 0.03), flat=True)
    b.add(box(0.20, 0.15, 0.014), "plastic_black", M(0, 0.48, pz_r + 0.015), flat=True)
    B.plate("R", (0.0, 0.48, pz_r), rot=(0.0, pi, 0.0), size=(0.19, 0.14))


def _build_xe_lam(B, sp):
    """Build Xe Lam Lambretta, Vespa Apé, and Tourist Tuk-Tuk EV."""
    st = sp.get("style", {})
    L, Wd, H = sp["dims_m"]
    wb = sp["wheelbase_m"]
    rw = sp["wheel_r"]
    doors = tuple(st.get("doors") or ())
    open_cab = bool(st.get("open_cab"))
    flat_bed = bool(st.get("flat_bed"))
    has_trunk = st.get("trunk") == "tailgate"

    zf = L * 0.5 - rw - 0.10
    zr = zf - wb
    w_rear_x = Wd * 0.5 - 0.075
    w_style = "alloy5" if open_cab else "steel_cap"

    B.steer = dict(pos=(0.0, rw, zf), rake=-0.24)
    B.wheel("wheel_f", (0.0, rw, zf), rw, 0.11, under="steer", style=w_style)
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_r" + nm, (sx * w_rear_x, rw, zr), rw, 0.12, style=w_style, side=sx)

    # Front fork, twin chrome fender stays & curved painted mudguard under steer pivot
    st_part = B.part("steer")
    st_part.add(sweep([(0.055, rw, zf), (0.055, rw + 0.36, zf - 0.09)], 0.020, 8), "alu")
    st_part.add(sweep([(-0.055, rw, zf), (-0.055, rw + 0.36, zf - 0.09)], 0.020, 8), "alu")
    _add_fork_reflectors(st_part, 0.078, rw + 0.14, zf - 0.035, -0.24)
    _fender_arc(st_part, 0.0, rw, zf, rw + 0.035, rw + 0.068, 0.085, 0.25, 2.35, n=8, mat="paint", tint=1)
    for sx in (1, -1):
        st_part.add(sweep([(sx * 0.055, rw, zf), (sx * 0.072, rw + 0.06, zf + rw + 0.04)], 0.0045, 4), "chrome")

    b = B.part("body", ground=True)
    g = B.part("glass")
    intr = B.part("interior")

    z_cab_f = zf - 0.02
    z_cab_b = zf - 1.04
    z_bed0 = z_cab_b - 0.04
    z_bed1 = -L * 0.5 + 0.06
    y_floor = rw + 0.10
    y_belt = 0.85
    cab_w = Wd * 0.86 if open_cab else Wd * 0.88
    upper_col = "paint" if open_cab else "crema_cream"
    upper_tint = 1 if open_cab else 0

    # Unified smooth 6-station curved SubD front legshield apron wrapping continuously into door cheeks
    z_fw_wall = z_cab_f + 0.08
    z_cheek_b = z_cab_f - 0.14
    z_nose_tip = L * 0.5 - 0.016
    u_nose = (-1.0, -0.82, -0.58, -0.30, 0.0, 0.30, 0.58, 0.82, 1.0)
    nose_cols = [[] for _ in u_nose]
    ap_stations = [
        (y_floor - 0.030, cab_w * 0.47, z_cheek_b, z_fw_wall + 0.04, z_nose_tip - 0.045, 0.016),
        (y_floor + 0.070, cab_w * 0.495, z_cheek_b, z_fw_wall + 0.08, z_nose_tip - 0.008, 0.024),
        (y_floor + 0.220, cab_w * 0.505, z_cheek_b, z_fw_wall + 0.10, z_nose_tip, 0.026),
        (y_belt - 0.160, cab_w * 0.495, z_cheek_b, z_fw_wall + 0.09, z_nose_tip - 0.012, 0.022),
        (y_belt - 0.040, cab_w * 0.480, z_cheek_b, z_fw_wall + 0.06, z_nose_tip - 0.048, 0.016),
        (y_belt + 0.038, cab_w * 0.460, z_cheek_b, z_fw_wall + 0.01, z_nose_tip - 0.096, 0.010),
    ]
    for yy, hw, zb, zm, zf_p, cr in ap_stations:
        for ci, u in enumerate(u_nose):
            au = abs(u)
            if au >= 0.82:
                t_side = (au - 0.82) / 0.18
                zz = zm - (zm - zb) * t_side
                xx = (1.0 if u > 0 else -1.0) * hw * (0.98 + 0.02 * sin(t_side * pi * 0.5))
            else:
                t_arc = au / 0.82
                zz = zm + (zf_p - zm) * ((1.0 - t_arc ** 2.0) ** 0.72) + cr * max(0.0, cos(t_arc * pi * 0.5)) ** 1.3
                xx = u * hw * 1.19
                if abs(xx) > hw:
                    xx = (1.0 if xx > 0 else -1.0) * hw
            nose_cols[ci].append((xx, yy, zz))
    nose_mesh = hs_subd(solid_loft(nose_cols, 0.024), 1, 0.0)
    b.add(nose_mesh, "paint", tint=1)
    # Smooth curved wrap-around tubular front bumper bar + overrider pads + classic headlamp + horn grille crest
    bmp_f_pts = []
    z_bf0 = z_fw_wall + 0.01
    z_bf1 = L * 0.5 - 0.016
    for k in range(11):
        a = -0.5 * pi + pi * (k / 10.0)
        bx = sin(a) * (cab_w * 0.45)
        bz = z_bf0 + cos(a) * max(0.06, z_bf1 - z_bf0)
        bmp_f_pts.append((bx, y_floor + 0.035, bz))
    b.add(sweep(bmp_f_pts, 0.016, 8), "chrome" if not open_cab else "plastic_black")
    for sx in (1, -1):
        b.add(sweep([(sx * (cab_w * 0.26), y_floor + 0.02, z_bf0), (sx * (cab_w * 0.22), y_floor + 0.035, z_bf1 - 0.03)], 0.010, 6), "steel_dark")
        b.add(hs_bevel(box(0.032, 0.060, 0.032), 0.005, 2), "rubber", M(sx * (cab_w * 0.20), y_floor + 0.042, z_bf1 - 0.020))
    if open_cab:
        for sx in (1, -1):
            _add_vintage_lamp(b, sx * 0.24, y_belt - 0.08, L * 0.5 - 0.04, r=0.048, depth=0.055, shell_mat="chrome", visor=False)
        # Recessed lower front grille bezel pocket + louvered horizontal & vertical grille slat bars on Tuk-Tuk EV
        y_gr = 0.515
        gr_pts = [v[2] for v in nose_mesh[0] if abs(v[0]) < 0.18 and 0.42 < v[1] < 0.60]
        z_gr = max(gr_pts) if gr_pts else (L * 0.5 - 0.035)
        w_out, h_out = 0.39, 0.165
        w_in, h_in = 0.34, 0.125
        for px, py, bw, bh in (
            (0.0, y_gr + (h_out + h_in) * 0.25, w_out, (h_out - h_in) * 0.5),
            (0.0, y_gr - (h_out + h_in) * 0.25, w_out, (h_out - h_in) * 0.5),
            (-(w_out + w_in) * 0.25, y_gr, (w_out - w_in) * 0.5, h_in),
            ((w_out + w_in) * 0.25, y_gr, (w_out - w_in) * 0.5, h_in),
        ):
            b.add(box(bw, bh, 0.024), "plastic_black", M(px, py, z_gr + 0.008), bev=0.004)
        b.add(box(w_in + 0.01, h_in + 0.01, 0.008), "grille_cavity", M(0.0, y_gr, z_gr + 0.002), flat=True)
        for ky in range(4):
            ys = y_gr - 0.042 + ky * 0.028
            b.add(box(w_in - 0.016, 0.009, 0.014), "alu" if ky in (1, 2) else "steel_dark",
                  M(0.0, ys, z_gr + 0.009, -0.18), flat=True)
        for kx in (-0.095, 0.0, 0.095):
            b.add(box(0.010, h_in - 0.008, 0.011), "steel_dark", M(kx, y_gr, z_gr + 0.007), flat=True)
    else:
        _add_vintage_lamp(b, 0.0, y_belt - 0.06, L * 0.5 - 0.03, r=0.058, depth=0.065, shell_mat="chrome", visor=True)
        b.add(hs_bevel(box(0.14, 0.15, 0.026), 0.006, 2), "alu", M(0, y_belt - 0.22, L * 0.5 - 0.02))
        for k in range(3):
            b.add(box(0.012, 0.12, 0.014), "chrome", M(-0.036 + k * 0.036, y_belt - 0.22, L * 0.5 - 0.006), flat=True)
    for sx in (1, -1):
        pts_sig = [v[2] for v in nose_mesh[0] if abs(v[0] - sx * cab_w * 0.34) < 0.06 and abs(v[1] - (y_belt - 0.04)) < 0.05]
        z_sig = max(pts_sig) if pts_sig else (L * 0.5 - 0.09)
        b.add(box(0.058, 0.052, 0.046), "plastic_black", M(sx * (cab_w * 0.34), y_belt - 0.04, z_sig - 0.008, 0, sx * 0.28), bev=0.004)
        b.add(box(0.048, 0.040, 0.036), "lens_amber", M(sx * (cab_w * 0.34), y_belt - 0.04, z_sig, 0, sx * 0.28), flat=True)

    # Curved upper cab windshield frame, A/B pillars, perimeter window mullions & domed cab roof (leaving OPEN door apertures!)
    y_cab_top = H - 0.06 if open_cab else H - 0.03 if flat_bed else H - 0.10
    z_ws_bot = z_fw_wall - 0.04
    z_ws_top = z_fw_wall - 0.22
    b.add(hs_subd(loft([
        rsec(cab_w * 0.88, y_belt - 0.01, y_belt + 0.055, z_ws_bot + 0.04, 0.08),
        rsec(cab_w * 0.94, y_belt - 0.01, y_belt + 0.055, z_ws_bot - 0.04, 0.06),
    ]), 1, 0.006), upper_col, tint=upper_tint)
    a_rad = 0.032 if open_cab else 0.028
    b_w, b_d = (0.058, 0.072) if open_cab else (0.052, 0.064)
    for sx in (1, -1):
        b.add(sweep([(sx * cab_w * 0.45, y_belt + 0.03, z_ws_bot), (sx * cab_w * 0.42, y_cab_top - 0.04, z_ws_top)], a_rad, 8), upper_col, tint=upper_tint)
        b.add(hs_bevel(box(b_w, y_cab_top - y_floor, b_d), 0.010, 2), upper_col, M(sx * (cab_w * 0.46), 0.5 * (y_cab_top + y_floor), z_cab_b + 0.03), tint=upper_tint)
        # Cab door sill step
        b.add(box(0.08, 0.045, z_ws_bot - z_cab_b - 0.08), "paint", M(sx * (cab_w * 0.46), y_floor + 0.01, 0.5 * (z_ws_bot + z_cab_b) - 0.04), flat=True, tint=1)

    # Curved wrap windshield glass + continuous dark rubber perimeter window gasket mullions + wiper
    ws_xs = [-cab_w * 0.42, -cab_w * 0.14, cab_w * 0.14, cab_w * 0.42]
    ws_grid = [[(wx, y_belt + 0.05, z_ws_bot + 0.02 - 0.06 * (wx * wx)), (wx * 0.94, y_cab_top - 0.05, z_ws_top + 0.02 - 0.06 * (wx * wx))]
               for wx in ws_xs]
    g.add(solid_loft(ws_grid, 0.012), "glass")
    b.add(sweep([(wx, y_belt + 0.05, z_ws_bot + 0.022 - 0.06 * (wx * wx)) for wx in ws_xs], 0.012, 6), "rubber")
    b.add(sweep([(wx * 0.94, y_cab_top - 0.05, z_ws_top + 0.022 - 0.06 * (wx * wx)) for wx in ws_xs], 0.012, 6), "rubber")
    for sx in (1, -1):
        wx_b = sx * cab_w * 0.42
        b.add(sweep([
            (wx_b, y_belt + 0.05, z_ws_bot + 0.022 - 0.06 * (wx_b * wx_b)),
            (wx_b * 0.94, y_cab_top - 0.05, z_ws_top + 0.022 - 0.06 * (wx_b * wx_b)),
        ], 0.011, 6), "rubber")
    b.add(box(0.38, 0.014, 0.014), "rubber", M(0.12, y_belt + 0.10, z_ws_bot + 0.02, 0, 0, 0.24), flat=True)
    # Domed SubD cab roof cap
    cab_roof = loft([
        rsec(cab_w * 0.90, y_cab_top - 0.055, y_cab_top + 0.015, z_cab_b, 0.10),
        rsec(cab_w * 0.92, y_cab_top - 0.055, y_cab_top + 0.030, 0.5 * (z_cab_b + z_ws_top), 0.12),
        rsec(cab_w * 0.86, y_cab_top - 0.055, y_cab_top + 0.015, z_ws_top + 0.05, 0.12),
    ])
    b.add(hs_subd(cab_roof, 1, 0.008), upper_col, tint=upper_tint)
    if open_cab:
        # Sunvisor brow overhanging windshield on Tuk-Tuk
        b.add(hs_bevel(box(cab_w * 0.90, 0.05, 0.24), 0.012, 2), "paint", M(0, y_cab_top - 0.01, z_ws_top + 0.14, 0.12), tint=1)

    # Rear cab bulkhead below cab window + rubber-framed rear window mullion surround
    b.add(box(cab_w * 0.94, y_belt - y_floor, 0.055), "paint", M(0, 0.5 * (y_belt + y_floor), z_cab_b), flat=True, tint=1)
    if not open_cab:
        b.add(box(cab_w * 0.92, 0.06, 0.055), upper_col, M(0, y_cab_top - 0.06, z_cab_b), flat=True, tint=upper_tint)
        rw_w = cab_w * 0.72
        rw_h = y_cab_top - y_belt - 0.10
        rw_y = 0.5 * (y_cab_top + y_belt) - 0.02
        g.add(box(rw_w, rw_h, 0.018), "glass", M(0, rw_y, z_cab_b))
        for ry_m in (rw_y - rw_h * 0.5, rw_y + rw_h * 0.5):
            b.add(box(rw_w + 0.026, 0.018, 0.026), "rubber", M(0, ry_m, z_cab_b), bev=0.003)
        for sx in (1, -1):
            b.add(box(0.018, rw_h + 0.022, 0.026), "rubber", M(sx * rw_w * 0.5, rw_y, z_cab_b), bev=0.003)

    # Openable half-doors on Xe Lam & Vespa Apé (`door_fl`, `door_fr`) with complete 4-sided mullions & quarter-vent bar
    if "door_fl" in doors or "door_fr" in doors:
        z_dh_f = z_ws_bot - 0.04
        z_dh_b = z_cab_b + 0.06
        d_len = z_dh_f - z_dh_b
        d_zc = 0.5 * (z_dh_f + z_dh_b)
        d_h_lo = y_belt - (y_floor + 0.03)
        d_yc = (y_floor + 0.03) + d_h_lo * 0.5
        for dname, sx, ang in (("door_fl", 1, -1.12), ("door_fr", -1, 1.12)):
            if dname not in doors:
                continue
            dh = B.add_hinged_door(dname, hinge_pos=(sx * (cab_w * 0.47), d_yc, z_dh_f), open_axis="y", open_angle=ang)
            dp = dh.part()
            # Lower painted steel skin + interior card + chrome pull handle + mirror
            dp.add(hs_bevel(box(0.042, d_h_lo, d_len), 0.009, 2), "paint", M(sx * (cab_w * 0.47), d_yc, d_zc), tint=1)
            dp.add(box(0.018, d_h_lo * 0.78, d_len * 0.84), "leather_tan", M(sx * (cab_w * 0.45), d_yc, d_zc), flat=True)
            dp.add(box(0.020, 0.022, 0.11), "chrome", M(sx * (cab_w * 0.495), y_belt - 0.08, z_dh_b + 0.12), flat=True)
            # Full 4-sided window sash frame + rubber beltline seal + vertical quarter-light mullion divider
            win_h = y_cab_top - y_belt - 0.08
            win_yc = y_belt + win_h * 0.48
            win_zf = z_dh_f - 0.08
            win_zb = z_dh_b + 0.018
            win_zc = 0.5 * (win_zf + win_zb)
            win_len = win_zf - win_zb
            dx_w = sx * (cab_w * 0.46)
            dp.add(box(0.028, win_h, 0.032), upper_col, M(dx_w, y_belt + win_h * 0.5, win_zb), bev=0.004, tint=upper_tint)
            dp.add(sweep([(dx_w, y_belt + 0.01, z_dh_f - 0.02), (dx_w, y_cab_top - 0.06, win_zf)], 0.014, 6), upper_col, tint=upper_tint)
            dp.add(box(0.028, 0.030, win_len + 0.04), upper_col, M(dx_w, y_cab_top - 0.06, win_zc), bev=0.004, tint=upper_tint)
            dp.add(box(0.030, 0.020, d_len * 0.94), "rubber", M(dx_w, y_belt + 0.010, d_zc), bev=0.003)
            # Vertical quarter-vent mullion post + inner rubber window channel trim
            z_qv = win_zf - win_len * 0.28
            dp.add(box(0.024, win_h - 0.03, 0.018), "rubber", M(dx_w, win_yc, z_qv), bev=0.002)
            dp.add(box(0.022, 0.014, win_len), "rubber", M(dx_w, y_cab_top - 0.075, win_zc), flat=True)
            dh.glass().add(box(0.014, win_h - 0.04, win_len - 0.02), "glass", M(dx_w, win_yc, win_zc))
            # Exterior side mirror on front door corner
            dp.add(sweep([(sx * (cab_w * 0.48), y_belt + 0.04, z_dh_f - 0.06), (sx * (cab_w * 0.55), y_belt + 0.12, z_dh_f - 0.05)], 0.007, 6), "chrome")
            dp.add(hs_bevel(box(0.042, 0.10, 0.060), 0.008, 2), "plastic_black", M(sx * (cab_w * 0.55), y_belt + 0.14, z_dh_f - 0.05))
    elif open_cab:
        # Open-cab Tuk-Tuk tubular side entry safety rails + side mirrors
        for sx in (1, -1):
            b.add(sweep([(sx * (cab_w * 0.47), y_floor + 0.18, z_ws_bot - 0.08),
                         (sx * (cab_w * 0.47), y_floor + 0.24, z_cab_b + 0.04)], 0.014, 6), "chrome")
            b.add(sweep([(sx * (cab_w * 0.47), y_belt + 0.06, z_ws_bot - 0.04), (sx * (cab_w * 0.54), y_belt + 0.14, z_ws_bot - 0.03)], 0.007, 6), "steel_dark")
            b.add(hs_bevel(box(0.042, 0.10, 0.06), 0.008, 2), "plastic_black", M(sx * (cab_w * 0.54), y_belt + 0.16, z_ws_bot - 0.03))

    # Cab hollow interior, high-tucked dashboard (clear of CAR feet at seat_z+0.60+0.16!), driver seat & steering
    intr.add(box(cab_w * 0.86, 0.04, z_fw_wall - z_cab_b + 0.02), "carpet", M(0, y_floor, 0.5 * (z_fw_wall + z_cab_b)), flat=True)
    for rk in range(4):
        rx = (-0.28 + rk * 0.186) * cab_w
        intr.add(box(0.018, 0.008, (z_fw_wall - z_cab_b) * 0.55), "rubber",
                 M(rx, y_floor + 0.023, 0.5 * (z_fw_wall + z_cab_b) + 0.08), flat=True)
    intr.add(hs_bevel(box(cab_w * 0.74, 0.14, 0.14), 0.02, 2), "plastic_black", M(0, y_belt - 0.04, z_ws_bot - 0.02))
    intr.add(cyl(0.042, 0.042, 0.02, 12), "alu", M(0, y_belt + 0.01, z_ws_bot - 0.09, pi / 2 - 0.4))
    # Floor brake pedal + pushrod clevis into underbody brake balance rod
    ped_pos = (0.115, y_floor + 0.065, z_ws_bot - 0.16)
    intr.add(box(0.048, 0.026, 0.036), "rubber", M(*ped_pos, -0.35), bev=0.003)
    intr.add(sweep([(ped_pos[0], ped_pos[1], ped_pos[2]), (ped_pos[0] - 0.01, y_floor - 0.02, z_ws_bot - 0.12),
                    (0.0, rw + 0.035, z_ws_bot - 0.20)], 0.007, 6), "steel_dark")
    seat_y = y_floor + 0.18
    seat_z = z_cab_b + 0.22
    intr.add(hs_bevel(box(0.46, 0.095, 0.40), 0.02, 2), "vinyl", M(0, seat_y - 0.04, seat_z))
    intr.add(hs_bevel(box(0.44, 0.46, 0.085), 0.018, 2), "vinyl", M(0, seat_y + 0.21, seat_z - 0.17, -0.08))
    B.anchors["seat"] = (0.0, seat_y, seat_z)
    wc = CAR["wheel_c"]
    _add_steering_wheel(B, (0.0, seat_y + wc[1], seat_z + wc[2]), tilt=-0.52, r=0.145, handlebar_style=not open_cab)
    if not open_cab:
        wm_h = M(0.0, seat_y + wc[1], seat_z + wc[2], -0.52, 0.0, 0.0)
        _add_squeeze_bulb_horn(B.part("steering"), (0.112, 0.024, 0.016), rot_x=0.44, rot_y=0.0, base_m=wm_h)
        _add_brass_bell(B.part("steering"), (-0.112, 0.024, 0.016), clamp_r=0.013, rot_x=0.44, base_m=wm_h)
    else:
        b.add(sweep([(0.06, y_belt - 0.02, z_ws_bot - 0.02), (0.145, y_belt + 0.04, z_ws_bot - 0.05)], 0.006, 5), "chrome")
        _add_squeeze_bulb_horn(b, (0.145, y_belt + 0.04, z_ws_bot - 0.05), rot_x=-0.06, rot_y=0.14)
        b.add(sweep([(-0.06, y_belt - 0.02, z_ws_bot - 0.02), (-0.145, y_belt + 0.03, z_ws_bot - 0.05)], 0.006, 5), "chrome")
        _add_brass_bell(b, (-0.145, y_belt + 0.04, z_ws_bot - 0.05), clamp_r=0.013)

    # Underbody chassis frame, brake pushrods + equalizer, rear differential axle, arched 3-leaf springs & EV/ICE units
    for sx in (1, -1):
        b.add(box(0.048, 0.065, L * 0.72), "steel_dark", M(sx * 0.26, rw + 0.12, zr + 0.45), flat=True)
        for z_br in (z_bed0 - 0.08, 0.5 * (z_bed0 + z_bed1), z_bed1 + 0.10):
            br_h = max(0.06, y_floor + 0.09 - (rw + 0.11))
            b.add(box(0.056, br_h, 0.065), "steel_dark", M(sx * 0.26, rw + 0.11 + br_h * 0.5, z_br), flat=True)
        b.add(box(0.56, 0.048, 0.055), "steel_dark", M(0, y_floor - 0.010, z_cab_b + 0.12), flat=True)
        _add_leaf_spring_pack(b, sx * 0.34, rw + 0.028, zr, half_len=0.25, arch_drop=0.044,
                              n_leaves=3, upward_arch=True, frame_y=rw + 0.088)
        # Rear drum backing plate, brake cam arm & steel brake pushrod from central equalizer
        b.add(cyl(0.068, 0.068, 0.026, 12), "alu", M(sx * (w_rear_x - 0.068), rw, zr, 0, 0, pi / 2))
        b.add(box(0.014, 0.052, 0.016), "chrome", M(sx * (w_rear_x - 0.082), rw + 0.026, zr + 0.016, 0.22), flat=True)
        b.add(sweep([(0.0, rw + 0.035, zr + 0.16), (sx * (w_rear_x - 0.082), rw + 0.046, zr + 0.022)], 0.0046, 5), "steel_dark")
    b.add(sweep([(0.0, rw + 0.035, z_ws_bot - 0.20), (0.0, rw + 0.035, zr + 0.16)], 0.0062, 6), "steel_dark")
    b.add(cyl(0.012, 0.012, 0.060, 8), "alu", M(0.0, rw + 0.035, zr + 0.16, 0, 0, pi / 2))
    b.add(cyl(0.032, 0.032, (w_rear_x - 0.05) * 2, 10), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
    b.add(sphere(0.072, 10, 6), "steel_dark", M(0, rw, zr))
    if open_cab:
        # Tuk-Tuk EV: underbody battery tray & electric drive unit (strictly NO exhaust pipe!)
        b.add(hs_bevel(box(0.44, 0.11, 0.48), 0.012, 2), "plastic_black", M(0, rw + 0.05, zr + 0.52))
        b.add(cyl(0.062, 0.062, 0.22, 10), "alu", M(0, rw + 0.02, zr + 0.20, 0, 0, pi / 2))
    else:
        b.add(cyl(0.042, 0.042, 0.30, 12), "steel_dark", M(-0.18, rw + 0.06, zr + 0.26, pi / 2))
        b.add(cyl(0.042, 0.022, 0.07, 10), "chrome", M(-0.18, rw + 0.06, zr + 0.08, pi / 2))
    b.add(cyl(rw * 0.85, rw * 0.85, 0.09, 14), "tyre", M(0, rw + 0.04, zr))

    # Rear cargo/passenger bed notched cleanly around rear wheel wells + slotted deck rails + wheel-arch flares
    bed_w = Wd - 0.04
    bed_len = z_bed0 - z_bed1
    bed_zc = 0.5 * (z_bed0 + z_bed1)
    y_bed = y_floor + 0.06
    z_wa_f = min(z_bed0 - 0.04, zr + rw + 0.055)
    z_wa_b = max(z_bed1 + 0.04, zr - rw - 0.055)
    x_well_in = w_rear_x - 0.088
    well_top = max(y_bed + 0.04, rw * 2.0 + 0.052)
    # Split bed floor cleanly into front full-width bay, center bay between rear wheels, and rear full-width bay
    if z_bed0 > z_wa_f + 0.02:
        b.add(box(bed_w, 0.048, z_bed0 - z_wa_f), "steel_dark", M(0, y_bed - 0.024, 0.5 * (z_bed0 + z_wa_f)), flat=True)
        _add_slotted_deck_rails(b, bed_w - 0.08, y_bed + 0.004, z_wa_f + 0.02, z_bed0 - 0.03,
                                n_slats=5, wood_mat="wood_weathered", rail_mat="rubber", cross_cleats=True)
    b.add(box(x_well_in * 2.0, 0.048, z_wa_f - z_wa_b + 0.02), "steel_dark",
          M(0, y_bed - 0.024, 0.5 * (z_wa_f + z_wa_b)), flat=True)
    _add_slotted_deck_rails(b, x_well_in * 1.90, y_bed + 0.004, z_wa_b + 0.01, z_wa_f - 0.01,
                            n_slats=3, wood_mat="wood_weathered", rail_mat="rubber", cross_cleats=False)
    if z_wa_b > z_bed1 + 0.02:
        b.add(box(bed_w, 0.048, z_wa_b - z_bed1), "steel_dark", M(0, y_bed - 0.024, 0.5 * (z_wa_b + z_bed1)), flat=True)
        _add_slotted_deck_rails(b, bed_w - 0.08, y_bed + 0.004, z_bed1 + 0.03, z_wa_b - 0.02,
                                n_slats=5, wood_mat="wood_weathered", rail_mat="rubber", cross_cleats=True)
    # Sculpted inner wheel-well tubs & curved outer wheel-arch flares cleanly clearing the rear tires
    side_h = 0.34 if flat_bed else 0.40
    y_side_top = y_bed + side_h
    well_w = (bed_w * 0.5) - x_well_in
    for sx in (1, -1):
        # Inner steel wheel-well housing box top + inner vertical wall (no overlap into tire space!)
        b.add(box(0.024, well_top - y_bed + 0.02, z_wa_f - z_wa_b), "steel_dark",
              M(sx * x_well_in, 0.5 * (well_top + y_bed), zr), flat=True)
        b.add(box(well_w, 0.024, z_wa_f - z_wa_b), "paint",
              M(sx * (x_well_in + well_w * 0.5), well_top, zr), flat=True, tint=1)
        _fender_arc(b, sx * w_rear_x, rw, zr, rw + 0.034, rw + 0.060, 0.072, 0.16, 2.98, n=10,
                    mat="rubber" if open_cab else "paint", tint=(0 if open_cab else 1))
        # Outer bed side walls split neatly around wheel-arch opening
        if z_bed0 > z_wa_f + 0.02:
            b.add(hs_bevel(box(0.038, well_top - y_bed, z_bed0 - z_wa_f), 0.006, 2), "paint",
                  M(sx * (bed_w * 0.5 - 0.02), 0.5 * (well_top + y_bed), 0.5 * (z_bed0 + z_wa_f)), tint=1)
        if z_wa_b > z_bed1 + 0.02:
            b.add(hs_bevel(box(0.038, well_top - y_bed, z_wa_b - z_bed1), 0.006, 2), "paint",
                  M(sx * (bed_w * 0.5 - 0.02), 0.5 * (well_top + y_bed), 0.5 * (z_wa_b + z_bed1)), tint=1)
        if y_side_top > well_top + 0.02:
            b.add(hs_bevel(box(0.038, y_side_top - well_top, bed_len), 0.006, 2), "paint",
                  M(sx * (bed_w * 0.5 - 0.02), 0.5 * (y_side_top + well_top), bed_zc), tint=1)
    b.add(box(bed_w, side_h + 0.04, 0.036), "paint", M(0, y_bed + side_h * 0.5, z_bed0), flat=True, tint=1)
    _add_corner_markers(b, cab_w * 0.480, y_floor + 0.16, z_fw_wall + 0.036, bed_w * 0.496, y_bed + 0.24, z_bed1 + 0.04)

    if flat_bed:
        # Vespa Apé cargo rack + side amber cargo-bed reflector bars & rope tie-hooks + lower bed bench (`seat2`)
        _add_side_reflectors_and_tie_hooks(
            b, bed_w * 0.5 - 0.001,
            y_refl=y_bed + 0.21,
            z_refl_list=(0.5 * (z_bed0 + z_wa_f), 0.5 * (z_wa_b + z_bed1)),
            y_hook=y_side_top - 0.036,
            z_hook_list=(z_bed0 - 0.10, z_wa_f + 0.04, z_wa_b - 0.04, z_bed1 + 0.10),
        )
        b.add(sweep([(-bed_w * 0.44, y_bed + side_h, z_bed0), (-bed_w * 0.44, y_cab_top - 0.10, z_bed0),
                     (bed_w * 0.44, y_cab_top - 0.10, z_bed0), (bed_w * 0.44, y_bed + side_h, z_bed0)], 0.016, 6), "steel_dark")
        bench_z = zr - 0.08
        b.add(box(0.42, 0.22, 0.32), "steel_dark", M(0, y_bed + 0.11, bench_z), flat=True)
        b.add(hs_bevel(box(0.48, 0.085, 0.38), 0.018, 2), "vinyl", M(0, y_bed + 0.25, bench_z))
        B.anchors["seat2"] = (0.0, y_bed + 0.29, bench_z)
    elif open_cab:
        # Tuk-Tuk forward-facing rear 2-passenger quilted bench (`seat2`/`seat3` at y_bed + 0.29 -> >=15cm headroom) + ribbed canopy + fringe
        b.add(box(bed_w - 0.18, 0.21, 0.38), "steel_dark", M(0, y_bed + 0.105, zr - 0.08), flat=True)
        _add_quilted_cushion(b, bed_w - 0.14, 0.095, 0.42, (0, y_bed + 0.245, zr - 0.08), mat="vinyl", seam_mat="wheel_liner", nx=4, nz=2)
        _add_quilted_cushion(b, bed_w - 0.16, 0.075, 0.38, (0, y_bed + 0.47, zr - 0.29), pitch=pi / 2 - 0.14, mat="vinyl", seam_mat="wheel_liner", nx=4, nz=2)
        b.add(box(bed_w, 0.38, 0.04), "paint", M(0, y_bed + 0.21, z_bed1), flat=True, tint=1)
        B.anchors["seat2"] = (0.25, y_bed + 0.29, zr - 0.08)
        B.anchors["seat3"] = (-0.25, y_bed + 0.29, zr - 0.08)
        for sx in (1, -1):
            px_p = sx * (bed_w * 0.46)
            # Continuous upper roof cant-rail tying cab B-pillar cleanly back through all 3 canopy pillars
            b.add(sweep([
                (sx * (cab_w * 0.45), y_cab_top - 0.05, z_cab_b + 0.03),
                (px_p, H - 0.084, z_bed0 + 0.02),
                (px_p, H - 0.084, z_bed1 + 0.06),
            ], 0.021, 8), "paint", tint=1)
            for pz in (z_bed0 - 0.08, bed_zc, z_bed1 + 0.08):
                p_lo = (px_p, y_bed + side_h, pz)
                p_hi = (px_p, H - 0.084, pz)
                b.add(cyl(0.024, 0.022, H - y_bed - 0.34, 10), "paint", M(px_p, 0.5 * (H + y_bed + 0.28), pz), tint=1)
                b.add(cyl(0.032, 0.036, 0.038, 10), "steel_dark", M(px_p, y_bed + side_h + 0.016, pz))
                b.add(cyl(0.029, 0.029, 0.028, 10), "alu", M(px_p, H - 0.098, pz))
                _add_canopy_knuckle(b, (p_lo[0], 0.5 * (p_lo[1] + p_hi[1]), pz), sx=sx, r=0.013, lock_knob=True)
            _add_canopy_folding_brace(b, (px_p, H - 0.34, bed_zc), (px_p, H - 0.092, z_bed0 - 0.14), sx=sx, bow_z=-0.02, r=0.0075)
            _add_canopy_folding_brace(b, (px_p, H - 0.34, bed_zc), (px_p, H - 0.092, z_bed1 + 0.14), sx=sx, bow_z=0.02, r=0.0075)
        can_secs = [rsec(bed_w * 0.96, H - 0.085, H, zz, 0.09) for zz in (z_bed1 - 0.04, bed_zc, z_bed0 + 0.04)]
        b.add(hs_subd(loft(can_secs), 1, 0.010), "paint", tint=1)
        for rz_t in (z_bed1 + 0.04, z_bed1 + bed_len * 0.35, z_bed1 + bed_len * 0.65, z_bed0 - 0.04):
            b.add(sweep([(-bed_w * 0.46, H - 0.088, rz_t), (0.0, H - 0.068, rz_t), (bed_w * 0.46, H - 0.088, rz_t)], 0.013, 8), "steel_dark")
        _add_canopy_fringe(b, bed_w * 0.48, H - 0.084, z_bed1 - 0.02, z_bed0 + 0.02, n_sc=14,
                           mat_a="paint", mat_b="crema_cream", tint_a=1, tint_b=0, drop=0.032)
        for sx in (1, -1):
            _add_rain_curtain_bundle(b, sx * (bed_w * 0.44), H - 0.115, z_bed1 + 0.06, z_bed0 - 0.06,
                                     r=0.024, body_mat="canvas_green", strap_mat="plastic_black", n_straps=4)
        rb_pts = []
        for k in range(11):
            a = -0.5 * pi + pi * (k / 10.0)
            bx = sin(a) * (bed_w * 0.47)
            bz = z_bed1 - 0.01 - cos(a) * 0.08
            rb_pts.append((bx, y_floor - 0.065, bz))
        b.add(sweep(rb_pts, 0.016, 8), "chrome")
        for sx in (1, -1):
            b.add(box(0.032, 0.048, 0.028), "rubber", M(sx * (bed_w * 0.22), y_floor - 0.060, z_bed1 - 0.085), bev=0.004)
    else:
        # Xe Lam Lambretta U-bench + quilted rear cushions (`seat2`/`seat3` at y=0.67m, raised ribbed canopy H_can=1.68m -> 13cm headroom)
        H_can = max(H + 0.06, 1.68)
        seat_p_y = y_bed + 0.29
        seat_p_z = zr - 0.12
        for sx in (1, -1):
            # Side bench skirt kept strictly inboard of wheel-well tubs above wheel arch top
            b.add(box(0.18, 0.21, bed_len - 0.22), "steel_dark", M(sx * (x_well_in - 0.095), y_bed + 0.105, bed_zc), flat=True)
            _add_quilted_cushion(b, 0.24, 0.075, bed_len - 0.18, (sx * (bed_w * 0.36), max(y_bed + 0.245, well_top + 0.038), bed_zc), mat="vinyl", seam_mat="wheel_liner", nx=2, nz=4)
            b.add(hs_bevel(box(0.06, 0.24, bed_len - 0.22), 0.012, 2), "vinyl", M(sx * (bed_w * 0.46), y_bed + 0.44, bed_zc))
            for pz in (z_bed0 - 0.05, bed_zc, z_bed1 + 0.05):
                p_lo = (sx * (bed_w * 0.47), y_bed + side_h, pz)
                p_hi = (sx * (bed_w * 0.47), H_can - 0.068, pz)
                b.add(cyl(0.015, 0.015, H_can - y_bed - 0.32, 8), upper_col, M(sx * (bed_w * 0.47), 0.5 * (H_can + y_bed + 0.24), pz))
                _add_canopy_knuckle(b, p_lo, sx=sx, r=0.014, lock_knob=False)
                _add_canopy_knuckle(b, (p_lo[0], 0.5 * (p_lo[1] + p_hi[1]), pz), sx=sx, r=0.015, lock_knob=True)
                _add_canopy_knuckle(b, p_hi, sx=sx, r=0.014, lock_knob=False)
            _add_canopy_folding_brace(b, (sx * (bed_w * 0.47), H_can - 0.34, bed_zc), (sx * (bed_w * 0.47), H_can - 0.078, z_bed0 - 0.12), sx=sx, bow_z=-0.02, r=0.007)
            _add_canopy_folding_brace(b, (sx * (bed_w * 0.47), H_can - 0.34, bed_zc), (sx * (bed_w * 0.47), H_can - 0.078, z_bed1 + 0.12), sx=sx, bow_z=0.02, r=0.007)
            b.add(box(0.032, 0.13, bed_len - 0.06), upper_col, M(sx * (bed_w * 0.47), y_bed + 0.56, bed_zc), flat=True)
            b.add(sweep([(sx * (bed_w * 0.44), y_bed + side_h, z_bed1 + 0.02),
                         (sx * (bed_w * 0.44), y_bed + side_h + 0.18, z_bed1 + 0.02)], 0.010, 5), "chrome")
        for sx in (1, -1):
            b.add(box(0.38, 0.21, 0.36), "steel_dark", M(sx * 0.25, y_bed + 0.105, seat_p_z), flat=True)
            _add_quilted_cushion(b, 0.40, 0.08, 0.38, (sx * 0.25, seat_p_y - 0.038, seat_p_z), mat="vinyl", seam_mat="wheel_liner", nx=2, nz=2)
            _add_quilted_cushion(b, 0.38, 0.075, 0.36, (sx * 0.25, seat_p_y + 0.19, seat_p_z - 0.19), pitch=pi / 2 - 0.10, mat="vinyl", seam_mat="wheel_liner", nx=2, nz=2)
        # Arched striped canopy roof + curved interior structural ribs + scalloped fringe valance
        roof_secs = [rsec(bed_w * 0.98, H_can - 0.065, H_can, zz, 0.11) for zz in (z_bed1 - 0.04, bed_zc, z_bed0 + 0.04)]
        b.add(hs_subd(loft(roof_secs), 1, 0.010), upper_col)
        n_st_x = 9
        for si in range(n_st_x):
            x_a = -bed_w * 0.46 + si * (bed_w * 0.92 / n_st_x)
            x_b = x_a + (bed_w * 0.92 / n_st_x)
            b.add(box(x_b - x_a, 0.012, bed_len + 0.04), "paint" if si % 2 == 0 else "crema_cream",
                  M(0.5 * (x_a + x_b), H_can + 0.004, bed_zc), flat=True, tint=(1 if si % 2 == 0 else 0))
        for rz_c in (z_bed1 + 0.04, z_bed1 + bed_len * 0.35, z_bed1 + bed_len * 0.65, z_bed0 - 0.04):
            b.add(sweep([(-bed_w * 0.46, H_can - 0.068, rz_c), (0.0, H_can - 0.052, rz_c), (bed_w * 0.46, H_can - 0.068, rz_c)], 0.009, 6), "chrome")
        _add_canopy_fringe(b, bed_w * 0.49, H_can - 0.064, z_bed1 - 0.01, z_bed0 + 0.01, n_sc=16,
                           mat_a="paint", mat_b="crema_cream", tint_a=1, tint_b=0, drop=0.034)
        for sx in (1, -1):
            _add_rain_curtain_bundle(b, sx * (bed_w * 0.44), H_can - 0.095, z_bed1 + 0.06, z_bed0 - 0.06,
                                     r=0.024, body_mat="canvas_green", strap_mat="leather_tan", n_straps=4)
        rb_pts = []
        for k in range(11):
            a = -0.5 * pi + pi * (k / 10.0)
            bx = sin(a) * (bed_w * 0.42)
            bz = z_bed1 - 0.005 - cos(a) * 0.065
            rb_pts.append((bx, y_floor - 0.065, bz))
        b.add(sweep(rb_pts, 0.015, 8), "chrome")
        for sx in (1, -1):
            b.add(box(0.030, 0.044, 0.026), "rubber", M(sx * (bed_w * 0.20), y_floor - 0.060, z_bed1 - 0.068), bev=0.004)
        B.anchors["seat2"] = (0.25, seat_p_y, seat_p_z)
        B.anchors["seat3"] = (-0.25, seat_p_y, seat_p_z)

    if flat_bed:
        rb_pts = []
        for k in range(11):
            a = -0.5 * pi + pi * (k / 10.0)
            bx = sin(a) * (bed_w * 0.42)
            bz = z_bed1 - 0.005 - cos(a) * 0.065
            rb_pts.append((bx, y_floor - 0.065, bz))
        b.add(sweep(rb_pts, 0.015, 8), "chrome")

    # Openable drop rear `trunk` tailgate on Xe Lam & Vespa Apé
    if has_trunk:
        tg_w = bed_w - 0.08
        tg_h = side_h - 0.04
        th = B.add_trunk("trunk", hinge_pos=(0.0, y_bed, z_bed1), open_axis="x", open_angle=-1.46, kind="tailgate")
        tp = th.part()
        tp.add(hs_bevel(box(tg_w, tg_h, 0.036), 0.006, 2), "paint", M(0, y_bed + tg_h * 0.5, z_bed1), tint=1)
        tp.add(box(tg_w * 0.88, 0.026, 0.046), "steel_dark", M(0, y_bed + tg_h, z_bed1), flat=True)
        tp.add(box(0.14, 0.022, 0.020), "chrome", M(0, y_bed + tg_h - 0.06, z_bed1 - 0.02), flat=True)

    _add_rear_lamps(b, 0.0, y_bed + 0.04, z_bed1 - 0.02, span_x=bed_w * 0.36)
    for sx in (1, -1):
        _add_rear_mudflap(b, sx * w_rear_x, rw + 0.04, zr - rw - 0.035, w=0.155, h=0.15, tilt=0.14, mount_y=y_bed - 0.02)
    b.add(box(0.20, 0.15, 0.014), "plastic_black", M(bed_w * 0.32, y_bed - 0.10, z_bed1 - 0.02), flat=True)
    B.plate("R", (bed_w * 0.32, y_bed - 0.10, z_bed1 - 0.032), rot=(0.0, pi, 0.0), size=(0.19, 0.14))


def _build_ba_gac(B, sp):
    """Build Xe ba gác máy (motorized cargo trike with telescopic fork, driveshaft & openable tailgate)."""
    L, Wd, H = sp["dims_m"]
    wb = sp["wheelbase_m"]
    rw = sp["wheel_r"]

    zf = L * 0.5 - rw - 0.05
    zr = zf - wb
    w_rear_x = Wd * 0.5 - 0.10
    S = (0.0, 0.78, zf - 0.88)
    gx, gy, gz = 0.295, S[1] + 0.283, S[2] + 0.366
    head_pt = (0.0, gy - 0.10, zf - 0.28)
    rake = atan2(head_pt[2] - zf, head_pt[1] - rw)

    B.steer = dict(pos=(0.0, rw, zf), rake=rake)
    B.wheel("wheel_f", (0.0, rw, zf), rw, 0.095, under="steer", style="steel_cap")
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_r" + nm, (sx * w_rear_x, rw, zr), rw, 0.125, style="steel_cap", side=sx)

    # Moto front fork, rubber gaiters, gauges, vintage chrome headlamp, blinkers, handlebars & mirrors
    st_part = B.part("steer")
    st_part.add(sweep([(-gx - 0.02, gy, gz), (-gx * 0.45, gy + 0.01, gz + 0.02), (0, gy - 0.01, gz + 0.03),
                       (gx * 0.45, gy + 0.01, gz + 0.02), (gx + 0.02, gy, gz)], 0.015, 10), "chrome")
    for sx in (1, -1):
        gm = M(sx * gx, gy, gz, 0, 0, pi / 2)
        st_part.add(cyl(0.023, 0.023, 0.115, 10), "rubber", gm)
        st_part.add(cyl(0.020, 0.020, 0.012, 10), "alu", gm @ M(0, -sx * 0.062, 0))
        st_part.add(box(0.028, 0.022, 0.032), "plastic_black", M(sx * (gx - 0.062), gy + 0.008, gz + 0.018), bev=0.003)
        st_part.add(sweep([(sx * (gx - 0.052), gy - 0.006, gz + 0.036), (sx * (gx + 0.032), gy - 0.010, gz + 0.052)], 0.0052, 6, scale_y=0.45), "alu")
        st_part.add(cyl(0.0068, 0.0068, 0.008, 6), "alu", M(sx * (gx + 0.032), gy - 0.010, gz + 0.052))
        st_part.add(sweep([(sx * 0.072, rw, zf), (sx * 0.072, gy - 0.08, gz + 0.10)], 0.022, 10), "chrome")
        st_part.add(cyl(0.028, 0.028, 0.18, 10), "rubber", M(sx * 0.072, rw + 0.22, zf - 0.08, rake))
        st_part.add(sweep([(sx * (gx - 0.05), gy + 0.02, gz + 0.02), (sx * (gx + 0.04), gy + 0.18, gz + 0.03)], 0.0055, 6), "chrome")
        st_part.add(hs_bevel(box(0.095, 0.062, 0.028), 0.006, 2), "plastic_black", M(sx * (gx + 0.05), gy + 0.20, gz + 0.03))
        st_part.add(sweep([(sx * 0.082, gy - 0.04, gz + 0.11), (sx * 0.132, gy - 0.035, gz + 0.12)], 0.0055, 5), "chrome")
        st_part.add(cyl(0.018, 0.015, 0.026, 8), "chrome", M(sx * 0.135, gy - 0.035, gz + 0.12, pi / 2))
        st_part.add(cyl(0.016, 0.016, 0.014, 8), "lens_amber", M(sx * 0.135, gy - 0.035, gz + 0.134, pi / 2))
        st_part.add(sweep([(sx * 0.068, rw, zf), (sx * 0.068, rw + 0.08, zf + rw + 0.04)], 0.0045, 4), "chrome")
    _add_fork_reflectors(st_part, 0.096, rw + 0.10, zf - 0.035, rake)
    _add_squeeze_bulb_horn(st_part, (-0.165, gy + 0.008, gz + 0.018), rot_x=-0.06, rot_y=-0.12)
    # Chrome-bezeled rectangular/round vintage headlamp + twin chrome speedometer pods + spoke fender
    st_part.add(hs_bevel(box(0.185, 0.115, 0.088), 0.014, 2), "chrome", M(0, gy - 0.04, gz + 0.13, -0.14))
    st_part.add(box(0.145, 0.082, 0.022), "glass_lamp", M(0, gy - 0.04, gz + 0.175, -0.14), flat=True)
    for sx in (1, -1):
        st_part.add(cyl(0.032, 0.028, 0.034, 12), "chrome", M(sx * 0.042, gy + 0.04, gz + 0.08, -0.45))
        st_part.add(cyl(0.026, 0.026, 0.008, 12), "cluster_bg", M(sx * 0.042, gy + 0.056, gz + 0.072, -0.45))
    _fender_arc(st_part, 0.0, rw, zf, rw + 0.038, rw + 0.066, 0.064, 0.42, 2.38, n=7, mat="paint", tint=1)

    b = B.part("body", ground=True)
    # Moto backbone, leg-shield mud aprons, teardrop tank, finned vertical engine, tapered muffler & saddle
    b.add(sweep([(0, 0.84, zf - 0.31), (0, 0.50, S[2] + 0.22), (0, 0.42, S[2]), (0, S[1] - 0.08, S[2] - 0.18)], 0.040, 10), "paint", tint=1)
    for sx in (1, -1):
        b.add(hs_bevel(box(0.16, 0.34, 0.045), 0.01, 2), "paint", M(sx * 0.18, 0.62, zf - 0.38, 0, sx * 0.15), tint=1)
    tank = loft([rsec(0.18, 0.66, 0.78, S[2] + 0.10, 0.04), rsec(0.28, 0.68, 0.86, S[2] + 0.32, 0.07), rsec(0.18, 0.72, 0.86, S[2] + 0.52, 0.05)])
    b.add(hs_subd(tank, 1, 0.008), "paint", tint=1)
    b.add(hs_bevel(box(0.22, 0.22, 0.24), 0.018, 2), "alu", M(0, 0.36, S[2] + 0.26))
    for sx in (1, -1):
        b.add(cyl(0.065, 0.065, 0.036, 12), "alu", M(sx * 0.118, 0.34, S[2] + 0.26, 0, 0, pi / 2))
    for k in range(6):
        b.add(box(0.16, 0.009, 0.145), "steel_dark", M(0, 0.48 + k * 0.017, S[2] + 0.28), flat=True)
    b.add(sweep([(-0.08, 0.44, S[2] + 0.34), (-0.14, 0.25, S[2] + 0.14)], 0.015, 6), "chrome")
    b.add(cyl(0.034, 0.032, 0.38, 12), "chrome", M(-0.15, 0.26, S[2] - 0.08, pi / 2 - 0.05))
    b.add(cyl(0.032, 0.018, 0.07, 12), "steel_dark", M(-0.15, 0.27, S[2] - 0.30, pi / 2 - 0.05))
    b.add(hs_subd(loft([rsec(0.26, S[1] - 0.065, S[1], S[2] + 0.14, 0.04),
                        rsec(0.26, S[1] - 0.065, S[1], S[2] - 0.20, 0.04)]), 1, 0.008), "vinyl")
    for sx in (1, -1):
        b.add(cyl(0.012, 0.012, 0.07, 8), "steel", M(sx * 0.14, S[1] - 0.40, S[2] + 0.35, 0, 0, pi / 2))
        b.add(hs_bevel(box(0.09, 0.030, 0.038), 0.005, 2), "rubber", M(sx * 0.175, S[1] - 0.40, S[2] + 0.35))

    # Rear chassis C-rails, driveshaft + differential, multi-leaf springs, coil shocks & rear mudguards
    z_bed0 = S[2] - 0.20
    z_bed1 = -L * 0.5 + 0.04
    bed_zc = 0.5 * (z_bed0 + z_bed1)
    bed_len = z_bed0 - z_bed1
    bed_w = Wd - 0.06
    for sx in (1, -1):
        b.add(box(0.050, 0.065, bed_len + 0.24), "steel_dark", M(sx * 0.33, 0.42, bed_zc + 0.12), flat=True)
        b.add(sweep([(sx * 0.33, 0.42, z_bed0), (sx * 0.09, 0.42, S[2] + 0.10)], 0.022, 6), "steel_dark")
        for li in range(3):
            b.add(box(0.042, 0.012, 0.56 - li * 0.10), "steel_dark", M(sx * 0.33, rw + 0.055 - li * 0.014, zr), flat=True)
        _coil_spring(b, "chrome", sx * 0.37, rw + 0.02, zr - 0.04, 0.46, zr - 0.04, r=0.024, coils=5)
        rf_pts = [(sx * w_rear_x, rw + sin(a) * (rw + 0.052), zr + cos(a) * (rw + 0.052)) for a in [0.45 + 2.39 * k / 11 for k in range(12)]]
        b.add(sweep(rf_pts, 0.074, 8, scale_y=0.22), "steel_dark")
        _add_rear_mudflap(b, sx * w_rear_x, rw + sin(2.82) * (rw + 0.052), zr + cos(2.82) * (rw + 0.052), w=0.165, h=0.20, tilt=0.14)
    b.add(cyl(0.024, 0.024, (S[2] + 0.12) - zr, 8), "steel_dark", M(0, rw + 0.04, 0.5 * (S[2] + 0.12 + zr), pi / 2))
    b.add(cyl(0.034, 0.034, w_rear_x * 1.85, 10), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
    b.add(sphere(0.078, 10, 6), "steel_dark", M(0, rw, zr))

    # Crisp drop-side steel cargo bed with beveled wooden bed slats, forged drop-side/tailgate hinges & latches
    y_bed = 0.49
    b.add(box(bed_w, 0.055, bed_len), "steel_dark", M(0, y_bed, bed_zc), flat=True)
    _add_slotted_deck_rails(b, bed_w - 0.08, y_bed + 0.032, z_bed1 + 0.04, z_bed0 - 0.04,
                            n_slats=6, wood_mat="wood_weathered", rail_mat="steel_dark", cross_cleats=True)
    _add_corner_markers(b, bed_w * 0.502, y_bed + 0.16, z_bed0 - 0.06, bed_w * 0.502, y_bed + 0.16, z_bed1 + 0.05)
    side_h = 0.28
    for sx in (1, -1):
        b.add(box(0.032, side_h, bed_len), "paint", M(sx * (bed_w * 0.5 - 0.016), y_bed + side_h * 0.5 + 0.02, bed_zc), bev=0.003, tint=1)
        b.add(box(0.042, 0.028, bed_len + 0.02), "paint", M(sx * (bed_w * 0.5 - 0.012), y_bed + side_h + 0.14, bed_zc), bev=0.003, tint=1)
        for kz in range(4):
            pz = z_bed1 + 0.04 + kz * (bed_len - 0.08) / 3
            b.add(box(0.046, side_h + 0.16, 0.034), "paint", M(sx * (bed_w * 0.5 - 0.012), y_bed + (side_h + 0.14) * 0.5, pz), bev=0.003, tint=1)
            # Forged drop-side bottom hinge knuckle + chrome hinge pin + vertical strap
            b.add(cyl(0.011, 0.011, 0.044, 8), "steel_dark", M(sx * (bed_w * 0.5 + 0.004), y_bed + 0.022, pz, pi / 2))
            b.add(cyl(0.0052, 0.0052, 0.054, 6), "chrome", M(sx * (bed_w * 0.5 + 0.004), y_bed + 0.022, pz, pi / 2))
            b.add(box(0.010, 0.085, 0.024), "steel_dark", M(sx * (bed_w * 0.5 + 0.002), y_bed + 0.068, pz), bev=0.002)
        # Rear corner tailgate toggle-latch lever & pin bracket
        b.add(box(0.022, 0.046, 0.028), "steel_dark", M(sx * (bed_w * 0.5 + 0.006), y_bed + side_h - 0.01, z_bed1 + 0.02), bev=0.002)
        b.add(sweep([
            (sx * (bed_w * 0.5 + 0.012), y_bed + side_h - 0.01, z_bed1 + 0.02),
            (sx * (bed_w * 0.5 + 0.024), y_bed + side_h - 0.06, z_bed1 + 0.04),
        ], 0.0045, 5), "chrome")
    # Side amber cargo-bed reflector bars (centered in front/rear wall bays) & rope tie-hooks along side rails
    bay_len = (bed_len - 0.08) / 3.0
    _add_side_reflectors_and_tie_hooks(
        b, bed_w * 0.5,
        y_refl=y_bed + side_h * 0.52 + 0.02,
        z_refl_list=(z_bed1 + 0.04 + 0.5 * bay_len, z_bed1 + 0.04 + 2.5 * bay_len),
        y_hook=y_bed + 0.036,
        z_hook_list=(z_bed1 + 0.04 + 0.35 * bay_len, z_bed1 + 0.04 + 1.50 * bay_len, z_bed1 + 0.04 + 2.65 * bay_len),
        y_top_hook=y_bed + side_h + 0.12,
        z_top_hooks=(z_bed1 + 0.04 + 0.5 * bay_len, z_bed1 + 0.04 + 1.5 * bay_len, z_bed1 + 0.04 + 2.5 * bay_len),
    )
    # Front bulkhead & headache rack rising cleanly to H with padded rider backrest
    b.add(box(bed_w, side_h + 0.06, 0.036), "paint", M(0, y_bed + side_h * 0.5 + 0.03, z_bed0), flat=True, tint=1)
    b.add(sweep([(-bed_w * 0.46, y_bed + side_h, z_bed0), (-bed_w * 0.44, H - 0.02, z_bed0),
                 (bed_w * 0.44, H - 0.02, z_bed0), (bed_w * 0.46, y_bed + side_h, z_bed0)], 0.020, 8), "paint", tint=1)
    b.add(hs_bevel(box(0.24, 0.36, 0.06), 0.012, 2), "vinyl", M(0, 1.06, z_bed0 + 0.03))

    # Openable drop rear tailgate (`trunk`) with 3 forged hinge knuckles, vertical straps & locking catches
    th = B.add_trunk("trunk", hinge_pos=(0.0, y_bed + 0.02, z_bed1), open_axis="x", open_angle=-1.48, kind="tailgate")
    tp = th.part()
    tp.add(box(bed_w - 0.04, side_h, 0.034), "paint", M(0, y_bed + side_h * 0.5 + 0.02, z_bed1), bev=0.003, tint=1)
    tp.add(box(bed_w - 0.02, 0.028, 0.044), "steel_dark", M(0, y_bed + side_h + 0.02, z_bed1), bev=0.003)
    tp.add(box(0.16, 0.022, 0.020), "chrome", M(0, y_bed + side_h - 0.06, z_bed1 - 0.02), bev=0.002)
    for hx_t in (-bed_w * 0.32, 0.0, bed_w * 0.32):
        b.add(cyl(0.011, 0.011, 0.056, 8), "steel_dark", M(hx_t, y_bed + 0.020, z_bed1 - 0.004, 0, 0, pi / 2))
        tp.add(cyl(0.0055, 0.0055, 0.068, 6), "chrome", M(hx_t, y_bed + 0.020, z_bed1 - 0.004, 0, 0, pi / 2))
        tp.add(box(0.028, 0.14, 0.010), "steel_dark", M(hx_t, y_bed + 0.092, z_bed1 - 0.019), bev=0.002)
        for ry_t in (y_bed + 0.062, y_bed + 0.132):
            tp.add(cyl(0.004, 0.004, 0.008, 6), "chrome", M(hx_t, ry_t, z_bed1 - 0.023, pi / 2))
    for sx in (1, -1):
        tp.add(box(0.032, 0.028, 0.014), "alu", M(sx * (bed_w * 0.45), y_bed + side_h - 0.015, z_bed1 - 0.016), bev=0.002)

    _add_rear_lamps(b, 0.0, y_bed - 0.04, z_bed1 - 0.02, span_x=bed_w * 0.34)
    b.add(box(0.205, 0.155, 0.015), "plastic_black", M(0, y_bed - 0.06, z_bed1 - 0.018), flat=True)
    B.plate("R", (0.0, y_bed - 0.06, z_bed1 - 0.030), rot=(0.0, pi, 0.0), size=(0.19, 0.14))

    # Raised 0.36 m slatted wooden cargo seat bench on open steel frame so floor slats remain cleanly visible (`seat2`)
    for sx in (1, -1):
        b.add(box(0.028, 0.28, 0.28), "steel_dark", M(sx * 0.19, y_bed + 0.16, bed_zc - 0.10), flat=True)
    b.add(hs_bevel(box(0.46, 0.052, 0.32), 0.010, 2), "wood", M(0, y_bed + 0.34, bed_zc - 0.10))
    B.anchors["seat"] = S
    B.anchors["seat2"] = (0.0, y_bed + 0.37, bed_zc - 0.10)
    B.anchors["grip_l"] = (gx, gy, gz)
    B.anchors["grip_r"] = (-gx, gy, gz)
    B.anchors["foot_l"] = (0.17, S[1] - 0.40, S[2] + 0.35)
    B.anchors["foot_r"] = (-0.17, S[1] - 0.40, S[2] + 0.35)


def build_3w(B, sp):
    """Entry point for all 7 vehicles in Pack 05 (veh_05_trikes)."""
    bname = sp["builder"]
    if bname == "trike_xichlo":
        _build_xichlo(B, sp)
    elif bname == "trike_xe_lam":
        _build_xe_lam(B, sp)
    elif bname == "trike_ba_gac":
        _build_ba_gac(B, sp)
    else:
        raise ValueError(f"Unknown 3W builder: {bname}")
