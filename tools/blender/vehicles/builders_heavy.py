"""Builders for Pack 14 (veh_14_heavy_bus_truck): all 27 buses, coaches, Iveco Daily minibus,
box/reefer/tarpaulin trucks, 40ft container tractor-trailers, 8x4 dump trucks, concrete mixers,
garbage compactors, and articulated knuckle-boom crane trucks.
"""
from __future__ import annotations

from math import atan2, cos, hypot, pi, sin

import bmesh
from vehicles.core import (
    CAR,
    M,
    Asset,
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
    wheel_styled,
    xf,
)


def _recalc_outward(part):
    """Ensure closed manifold mesh faces point strictly outward (safe for arbitrary loft twists)."""
    V, F = part
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in V]
    for f in F:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.index_update()
    V2 = [tuple(v.co) for v in bm.verts]
    F2 = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V2, F2


def _interp_prof(prof, z_val):
    """Piecewise-linear interpolation of radius `r` at axial coordinate `z_val` on a lathe profile [(r, z), ...]."""
    pts = sorted(prof, key=lambda p: p[1])
    if z_val <= pts[0][1]:
        return pts[0][0]
    if z_val >= pts[-1][1]:
        return pts[-1][0]
    for (r0, z0), (r1, z1) in zip(pts, pts[1:]):
        if z0 <= z_val <= z1:
            t = (z_val - z0) / max(1e-6, z1 - z0)
            return r0 + (r1 - r0) * t
    return pts[-1][0]


def _arch_well(b, Wd, rw, wz, ar, h0, depth=0.36, n=10):
    """Open-bottom semicircular wheelhouse arch liner + inner bulkhead."""
    ymin = h0 + 0.012
    for sx in (1, -1):
        x_out, x_in = sx * (Wd * 0.5 - 0.015), sx * (Wd * 0.5 - depth)
        secs = []
        for k in range(n + 1):
            a = -0.15 + (pi + 0.30) * k / n
            yy = max(ymin, rw + sin(a) * ar)
            zz = wz + cos(a) * ar
            secs.append((yy, zz))
        V, F = [], []
        for yy, zz in secs:
            V.extend([
                (x_out, yy, zz),
                (x_in, yy, zz),
                (x_in, min(rw + ar * 1.15, yy + 0.05), zz),
                (x_out, min(rw + ar * 1.15, yy + 0.05), zz),
            ])
        for k in range(n):
            b0, b1 = k * 4, (k + 1) * 4
            for i in range(4):
                i2 = (i + 1) % 4
                quad = (b0 + i, b1 + i, b1 + i2, b0 + i2)
                F.append(quad if sx < 0 else quad[::-1])
        F.extend([(0, 1, 2, 3)[::sx], (n * 4, n * 4 + 3, n * 4 + 2, n * 4 + 1)[::sx]])
        b.add((V, F), "wheel_liner", flat=True)
        b.add(box(0.025, ar * 0.90, ar * 1.90), "wheel_liner", M(x_in, (ymin + rw + ar) * 0.5, wz), flat=True)
        b.add(box(depth, 0.028, ar * 1.40), "wheel_liner", M(0.5 * (x_out + x_in), rw + ar + 0.005, wz), flat=True)


def _add_heavy_projector_headlamp(b, g, sx, x, y, z, w=0.26, h=0.12, d=0.046,
                                  rot_x=0.0, rot_y=0.0, quad_round=False, drl_brow=True):
    """Recessed heavy-vehicle projector headlamp cluster: dark gloss housing, twin chrome projector bezels, LED DRL & glass cover."""
    hm = M(x, y, z, rot_x, rot_y, 0.0)
    b.add(hs_bevel(box(w + 0.022, h + 0.022, d), 0.008, 2), "grille_gloss", hm)
    b.add(box(w, h, 0.016), "grille_cavity", hm @ M(0, 0, d * 0.34), flat=True)
    r_p = min(h * 0.31, w * 0.16)
    offs = (-w * 0.22, w * 0.20)
    for idx_p, ox in enumerate(offs):
        rr = r_p * (1.0 if idx_p == 0 else 0.86)
        pm = hm @ M(sx * ox, 0.0, d * 0.42, pi / 2, 0.0, 0.0)
        b.add(cyl(rr * 1.24, rr * 1.12, 0.014, 12), "chrome", pm)
        b.add(cyl(rr * 0.88, rr * 0.88, 0.016, 12), "grille_gloss", pm @ M(0, 0.003, 0))
        b.add(cyl(rr * 0.66, rr * 0.54, 0.016, 12), "glass_lamp" if quad_round else "glass", pm @ M(0, 0.007, 0))
    if drl_brow:
        b.add(box(w * 0.88, max(0.012, h * 0.12), 0.012), "led_drl", hm @ M(0, -h * 0.38, d * 0.44), flat=True)
    if g is not None:
        g.add(box(w + 0.006, h + 0.006, 0.006), "glass", hm @ M(0, 0, d * 0.52), flat=True)


def _add_heavy_rear_arch_liner(b, sx, wx_r, rw, zr, ax_cfg="4x2"):
    """Curved matte dark wheelhouse arch splash fender & inner apron clearing inner dual rear tires cleanly."""
    ar_r = rw + 0.075
    n_arc = 9
    w_arch = 0.56
    x_inner_clear = max(0.18, wx_r - 0.42)
    z_centers = (zr - 0.68, zr + 0.68) if ax_cfg in ("6x4", "8x4") else (zr,)
    for cz in z_centers:
        pts_o = []
        pts_i = []
        for k in range(n_arc + 1):
            a = 0.24 + (pi - 0.48) * k / n_arc
            yy = max(rw * 0.92, rw + sin(a) * ar_r)
            zz = cz + cos(a) * ar_r
            pts_o.append((sx * (wx_r + w_arch * 0.48), yy, zz))
            pts_i.append((sx * x_inner_clear, yy, zz))
        b.add(solid_loft([pts_o, pts_i], thick=0.022), "wheel_liner")
    b.add(box(0.036, rw * 0.90, (2.05 if ax_cfg in ("6x4", "8x4") else 0.72)),
          "wheel_liner", M(sx * (x_inner_clear - 0.018), rw * 1.15, zr), flat=True)


def _add_dual_wipers(b, width, y_cowl, z_cowl, y_top, z_top, blade_len=0.52, is_bus=False, glass_curve=0.0):
    """Add sculpted dual windshield wipers; buses receive articulated twin-link pantograph arms & claw bridges."""
    dy = max(0.08, y_top - y_cowl)
    dz_back = max(0.0, z_cowl - z_top)
    rake = atan2(dz_back, dy)
    hyp = hypot(dy, dz_back)
    ny, nz = dz_back / hyp, dy / hyp
    ty, tz = dy / hyp, -dz_back / hyp

    def _glass_z(x, y):
        t = max(0.0, min(1.0, (y - y_cowl) / dy))
        return z_cowl + t * (z_top - z_cowl) - glass_curve * x * x

    arm_len = min(0.48 if is_bus else 0.38, dy * (0.48 if is_bus else 0.44))
    b_len = min(blade_len, width * 0.36)
    for sx in (-1, 1):
        px = sx * width * (0.25 if is_bus else 0.24)
        py = y_cowl + ty * 0.025
        pz = _glass_z(px, py) + nz * 0.020
        b.add(cyl(0.017, 0.021, 0.024, 8), "plastic_black", M(px, py, pz, pi / 2 - rake))
        b.add(cyl(0.008, 0.008, 0.030, 8), "chrome", M(px, py, pz + nz * 0.004, pi / 2 - rake))

        if is_bus:
            # Pantograph twin-link wiper linkage: cowl spindle plinth + parallel arms + mid cross-brace + 4-claw blade
            px = sx * width * 0.24
            py = y_cowl + ty * 0.025
            pz = _glass_z(px, py) + nz * 0.022
            px2 = px + sx * 0.072
            pz2 = _glass_z(px2, py) + nz * 0.020
            b.add(hs_bevel(box(0.118, 0.038, 0.032), 0.006, 2), "plastic_black", M(px + sx * 0.036, py, pz - nz * 0.004, -rake))
            b.add(cyl(0.020, 0.024, 0.028, 8), "plastic_black", M(px, py, pz, pi / 2 - rake))
            b.add(cyl(0.014, 0.016, 0.024, 8), "plastic_black", M(px2, py, pz2, pi / 2 - rake))
            b.add(cyl(0.009, 0.009, 0.034, 8), "chrome", M(px, py, pz + nz * 0.005, pi / 2 - rake))

            bus_arm_len = min(0.38, dy * 0.29)
            bus_b_len = min(blade_len, width * 0.29)
            hx = sx * width * 0.21
            hy = py + ty * bus_arm_len
            hz = _glass_z(hx, hy) + nz * 0.026
            mx, my = 0.5 * (px + hx), 0.5 * (py + hy)
            mz = _glass_z(mx, my) + nz * 0.030
            b.add(sweep([(px, py + ty * 0.015, pz + nz * 0.004), (mx, my, mz), (hx, hy, hz)], 0.0125, 6), "steel_dark")

            hx2 = hx + sx * 0.056
            hy2 = hy - ty * 0.024
            hz2 = _glass_z(hx2, hy2) + nz * 0.025
            mx2, my2 = 0.5 * (px2 + hx2), 0.5 * (py + hy2)
            mz2 = _glass_z(mx2, my2) + nz * 0.028
            b.add(sweep([(px2, py + ty * 0.015, pz2 + nz * 0.004), (mx2, my2, mz2), (hx2, hy2, hz2)], 0.0085, 6), "steel_dark")
            # Mid-arm pantograph cross-brace & lower spring elbow collar
            b.add(sweep([(mx, my, mz), (mx2, my2, mz2)], 0.0075, 6), "steel_dark")
            b.add(cyl(0.015, 0.015, 0.034, 8), "plastic_black", M(px + sx * 0.004, py + ty * 0.06, pz + nz * 0.008, pi / 2 - rake))

            # Clevis knuckle head & chrome pivot pin
            b.add(hs_bevel(box(0.072, 0.032, 0.024), 0.005, 2), "steel_dark", M(hx + sx * 0.026, hy, hz, -rake, 0, -sx * 0.14))
            b.add(cyl(0.008, 0.008, 0.030, 6), "chrome", M(hx, hy, hz + nz * 0.004, pi / 2 - rake))

            # Curved multi-claw wiper blade + articulated bridge yokes hugging curved glass
            blade_pts = []
            for k in range(5):
                u = -0.5 + k / 4.0
                bx = hx + u * bus_b_len
                by = hy - sx * u * bus_b_len * 0.16
                bz = _glass_z(bx, by) + nz * 0.016
                blade_pts.append((bx, by, bz))
            b.add(sweep(blade_pts, 0.0095, 6), "rubber")
            bridge_pts = [(p[0], p[1] + ty * 0.006, p[2] + nz * 0.009) for p in blade_pts[1:4]]
            b.add(sweep(bridge_pts, 0.0068, 6), "steel_dark")
            for p_cl in (blade_pts[1], blade_pts[2], blade_pts[3]):
                b.add(box(0.016, 0.014, 0.018), "steel_dark", M(p_cl[0], p_cl[1] + ty * 0.003, p_cl[2] + nz * 0.005, -rake), flat=True)
        else:
            b.add(cyl(0.022, 0.026, 0.068, 8), "plastic_black", M(px, py - ty * 0.020, pz - nz * 0.018, pi / 2 - rake))
            b.add(box(0.044, 0.056, 0.056), "plastic_black", M(px, py - 0.018, pz - 0.024, -rake), flat=True)
            ang_a = sx * 0.24
            bx = px - sin(ang_a) * arm_len
            by = py + cos(ang_a) * arm_len * ty
            bz = _glass_z(bx, by) + nz * 0.007
            b.add(sweep([(px, py, pz + nz * 0.004), (bx, by, bz + nz * 0.004)], 0.0085, 6), "steel_dark")
            b.add(box(0.050, 0.026, 0.024), "steel_dark", M(bx, by, bz + nz * 0.003, -rake, 0, sx * 0.14), flat=True)
            b.add(box(b_len, 0.022, 0.014), "rubber", M(bx, by, bz, -rake, 0, sx * 0.14), flat=True)


def _add_vn_hazard_bumper(b, width, y_bumper, z_bumper, depth=0.08):
    """Build steel rear underrun bumper beam with Vietnamese red/white diagonal reflective chevron strip."""
    b.add(box(width, 0.13, depth), "steel_dark", M(0, y_bumper, z_bumper), flat=True)
    span = width * 0.92
    x_start = -span * 0.5
    n_seg = max(8, int(round(span / 0.11)))
    if n_seg % 2 == 1:
        n_seg += 1
    dx = span / n_seg
    sk = min(0.065, dx * 0.65)
    y_lo, y_hi = y_bumper - 0.044, y_bumper + 0.044
    z_in = z_bumper - depth * 0.5 + 0.002
    z_out = z_bumper - depth * 0.5 - 0.010
    # Dark backing rail framing the reflective chevron tape
    b.add(box(span + 0.02, 0.100, 0.012), "plastic_black", M(0, y_bumper, z_bumper - depth * 0.5 - 0.002), flat=True)
    for k in range(n_seg):
        x0 = x_start + k * dx
        x1 = x0 + dx - 0.004
        # Clamp top slant endpoints inside [-span*0.5, +span*0.5]
        xt0 = min(span * 0.5, x0 + sk)
        xt1 = min(span * 0.5, x1 + sk)
        if xt1 - xt0 < 0.012:
            continue
        V = [
            (x0, y_lo, z_in), (x1, y_lo, z_in), (xt1, y_hi, z_in), (xt0, y_hi, z_in),
            (x0, y_lo, z_out), (x1, y_lo, z_out), (xt1, y_hi, z_out), (xt0, y_hi, z_out),
        ]
        F = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        b.add((V, F), "sign_red" if k % 2 == 0 else "sign_white", flat=True)


def _add_corrugated_panel_x(b, x_wall, sx, y0, y1, z0, z1, pitch=0.18, depth=0.016, mat="#e6e9ed", tint=0):
    """Build watertight corrugated trapezoidal vertical-rib strips along wall `x_wall` with exact quad topology."""
    span = z1 - z0
    if span < 0.30 or y1 <= y0 + 0.10:
        return
    n = max(8, int(round(span / pitch)))
    dz = span / n
    x_in = x_wall - sx * 0.004
    x_hi = x_wall + sx * depth
    V, F = [], []
    for k in range(n):
        za = z0 + k * dz
        pts = [
            (x_in, za + dz * 0.14),
            (x_hi, za + dz * 0.30),
            (x_hi, za + dz * 0.66),
            (x_in, za + dz * 0.82),
        ]
        o = len(V)
        for px, pz in pts:
            V.append((px, y0, pz))
        for px, pz in pts:
            V.append((px, y1, pz))
        F.extend([
            (o + 0, o + 1, o + 5, o + 4),
            (o + 1, o + 2, o + 6, o + 5),
            (o + 2, o + 3, o + 7, o + 6),
            (o + 3, o + 0, o + 4, o + 7),
            (o + 3, o + 2, o + 1, o + 0),
            (o + 4, o + 5, o + 6, o + 7),
        ])
    b.add((V, F), mat, flat=True, tint=tint)


def _add_corrugated_roof_y(b, x0, x1, y_roof, z0, z1, pitch=0.24, depth=0.012, mat="#e6e9ed", tint=0):
    """Build watertight corrugated trapezoidal transverse roof ribs from `z0` to `z1`."""
    span = z1 - z0
    if span < 0.40 or x1 <= x0 + 0.20:
        return
    n = max(8, int(round(span / pitch)))
    dz = span / n
    y_in = y_roof - 0.004
    y_hi = y_roof + depth
    V, F = [], []
    for k in range(n):
        za = z0 + k * dz
        pts = [
            (y_in, za + dz * 0.18),
            (y_hi, za + dz * 0.34),
            (y_hi, za + dz * 0.66),
            (y_in, za + dz * 0.82),
        ]
        o = len(V)
        for py, pz in pts:
            V.append((x0, py, pz))
        for py, pz in pts:
            V.append((x1, py, pz))
        F.extend([
            (o + 0, o + 1, o + 5, o + 4),
            (o + 1, o + 2, o + 6, o + 5),
            (o + 2, o + 3, o + 7, o + 6),
            (o + 3, o + 0, o + 4, o + 7),
            (o + 3, o + 2, o + 1, o + 0),
            (o + 4, o + 5, o + 6, o + 7),
        ])
    b.add((V, F), mat, flat=True, tint=tint)


def _add_steering_wheel(B, pos, tilt=-0.62, r=0.20):
    """Tilted commercial bus/truck steering wheel authored in world space at `B.steering`."""
    B.steering = dict(pos=pos, tilt=tilt)
    sw = B.part("steering")
    wm = M(pos[0], pos[1], pos[2], tilt, 0.0, 0.0)
    sw.add(sweep([(r * cos(t * pi / 6), r * sin(t * pi / 6), 0.0) for t in range(13)], 0.018, 8), "rubber", wm)
    sw.add(cyl(0.042, 0.042, 0.06, 10), "plastic_black", wm @ M(0, 0, 0, pi / 2, 0, 0))
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(r * 0.88, 0.026, 0.018), "alu", wm @ M(cos(t) * r * 0.45, sin(t) * r * 0.45, 0.0, 0, 0, t), flat=True)


def _add_side_wall_segments(b, sx, x_wall, y_lo, y_hi, z_start, z_end, holes, mat="paint", tint=1, thick=0.055, taper_bot=0.0):
    """Build longitudinal exterior wall segments skipping horizontal `holes` [(z0, z1, arch_r, arch_cy), ...].
    When `taper_bot > 0`, profiles curve gently inward near `y_lo` for a sculpted non-brick body skirt.
    """
    pts = sorted(holes, key=lambda h: h[0])
    cur_z = z_start
    x_in = x_wall - sx * thick
    for h_z0, h_z1, arch_r, arch_cy in pts:
        hz0 = max(z_start, h_z0)
        hz1 = min(z_end, h_z1)
        if hz0 > cur_z + 0.04:
            if taper_bot > 0.002 and (y_hi - y_lo) > 0.25:
                y_m = y_lo + (y_hi - y_lo) * 0.30
                x_b = x_wall - sx * taper_bot
                prof = [
                    (x_b, y_lo, cur_z), (x_wall, y_m, cur_z), (x_wall, y_hi, cur_z),
                    (x_in, y_hi, cur_z), (x_in, y_lo, cur_z),
                ]
                sec_a = prof
                sec_b = [(px, py, hz0) for px, py, _ in prof]
                b.add(loft([sec_a, sec_b]), mat, flat=True, tint=tint)
            else:
                b.add(box(thick, y_hi - y_lo, hz0 - cur_z), mat, M(x_wall - sx * thick * 0.5, 0.5 * (y_lo + y_hi), 0.5 * (cur_z + hz0)), flat=True, tint=tint)
        if arch_r > 0 and hz1 > hz0 + 0.04:
            # Curved semicircular arch cutout spandrels above wheel arch (`n=6` sub-segments)
            n_sp = 6
            for k in range(n_sp):
                zz0 = hz0 + (hz1 - hz0) * k / n_sp
                zz1 = hz0 + (hz1 - hz0) * (k + 1) / n_sp
                zc = 0.5 * (zz0 + zz1)
                dz = zc - 0.5 * (hz0 + hz1)
                y_arc = arch_cy + (max(0.0, arch_r * arch_r - dz * dz) ** 0.5)
                y_arch_top = min(y_hi - 0.04, max(y_lo + 0.04, y_arc))
                if y_hi > y_arch_top + 0.03:
                    b.add(box(thick, y_hi - y_arch_top, zz1 - zz0 + 0.004), mat,
                          M(x_wall - sx * thick * 0.5, 0.5 * (y_arch_top + y_hi), zc), flat=True, tint=tint)
        cur_z = max(cur_z, hz1)
    if z_end > cur_z + 0.04:
        if taper_bot > 0.002 and (y_hi - y_lo) > 0.25:
            y_m = y_lo + (y_hi - y_lo) * 0.30
            x_b = x_wall - sx * taper_bot
            prof = [
                (x_b, y_lo, cur_z), (x_wall, y_m, cur_z), (x_wall, y_hi, cur_z),
                (x_in, y_hi, cur_z), (x_in, y_lo, cur_z),
            ]
            b.add(loft([prof, [(px, py, z_end) for px, py, _ in prof]]), mat, flat=True, tint=tint)
        else:
            b.add(box(thick, y_hi - y_lo, z_end - cur_z), mat, M(x_wall - sx * thick * 0.5, 0.5 * (y_lo + y_hi), 0.5 * (cur_z + z_end)), flat=True, tint=tint)


def _add_side_marker_lamp(b, sx, x_surf, y, z, w=0.068, h=0.030):
    """Add a warm amber side-rail clearance marker lamp with dark beveled housing & trim clips."""
    b.add(hs_bevel(box(0.014, h + 0.014, w + 0.018), 0.004, 2), "plastic_black", M(x_surf + sx * 0.002, y, z))
    for sz in (-1, 1):
        b.add(box(0.012, h + 0.004, 0.008), "alu", M(x_surf + sx * 0.004, y, z + sz * (w * 0.52)), flat=True)
    b.add(hs_bevel(box(0.016, h, w), 0.004, 2), "lens_amber", M(x_surf + sx * 0.007, y, z))


def _add_side_t_handle_latch(b, sx, x_surf, y, z, w_bar=0.092, tilt_z=0.0):
    """Add a recessed chrome T-handle compression latch inside a dark pocket on coach luggage bays."""
    s = 1.0 if sx >= 0 else -1.0
    wm = M(x_surf + s * 0.006, y, z, 0.0, 0.0, tilt_z)
    b.add(hs_bevel(box(0.020, 0.070, w_bar + 0.028), 0.005, 2), "plastic_black", wm @ M(-s * 0.002, 0.0, 0.0))
    b.add(box(0.012, 0.050, w_bar + 0.006), "#101216", wm @ M(s * 0.004, 0.0, 0.0), flat=True)
    b.add(cyl(0.011, 0.012, 0.020, 8), "chrome", wm @ M(s * 0.009, 0.0, 0.0, 0.0, 0.0, pi / 2))
    b.add(box(0.012, 0.016, w_bar), "chrome", wm @ M(s * 0.017, 0.0, 0.0), flat=True)
    b.add(cyl(0.006, 0.006, 0.014, 6), "steel_dark", wm @ M(s * 0.019, 0.0, 0.0, 0.0, 0.0, pi / 2))


def _add_convex_mirror_pod(asset, sx, pos, size=(0.062, 0.106, 0.096), rot_x=0.22, rot_y=None):
    """Add a rounded wide-angle convex spotter mirror housing with a domed chrome mirror lens."""
    ry = (sx * 0.14) if rot_y is None else rot_y
    wm = M(pos[0], pos[1], pos[2], rot_x, ry, 0.0)
    w_x, h_y, d_z = size
    asset.add(hs_bevel(box(w_x, h_y, d_z), min(0.018, w_x * 0.30), 2), "plastic_black", wm)
    r_glass = min(w_x, h_y) * 0.42
    dome_prof = [(0.0, 0.0), (r_glass * 0.96, 0.0), (r_glass * 0.72, 0.007), (0.0, 0.011)]
    lens_m = wm @ M(0.0, 0.0, -d_z * 0.48, -pi / 2, 0.0, 0.0, 1.0, 1.0, h_y / max(0.02, w_x))
    asset.add(lathe(dome_prof, 12), "mirror_glass", lens_m)


def _add_roof_hatch(b, yc, zc, w=0.70, l=0.60, mat="paint", tint=1):
    """Add a raised bus roof emergency escape hatch lid with rubber frame, hinges, and red release handle."""
    b.add(box(w, 0.036, l), "plastic_black", M(0, yc + 0.008, zc), flat=True)
    b.add(hs_bevel(box(w - 0.06, 0.034, l - 0.06), 0.010, 2), mat, M(0, yc + 0.026, zc), tint=tint)
    for hx in (-w * 0.24, w * 0.24):
        b.add(box(0.06, 0.024, 0.045), "steel_dark", M(hx, yc + 0.032, zc - l * 0.44), flat=True)
    b.add(box(0.15, 0.020, 0.040), "sign_red", M(0, yc + 0.044, zc + l * 0.34), flat=True)


def _add_ac_pod_side_louvers(b, x_flank, sx, y_c, z_centers, vent_h, vent_l):
    """Add recessed dark-backed slatted intake louver bays along rooftop AC pod flanks."""
    n_slats = 5
    fr_t = 0.016
    for vz in z_centers:
        # Deep dark intake recess backing
        b.add(box(0.024, vent_h - fr_t, vent_l - fr_t), "#0c0e13", M(x_flank - sx * 0.002, y_c, vz), flat=True)
        # Beveled dark perimeter frame rails (top, bottom, fore, aft + center vertical mullion brace)
        b.add(box(0.026, fr_t, vent_l + fr_t), "plastic_black", M(x_flank + sx * 0.008, y_c + vent_h * 0.5, vz), flat=True)
        b.add(box(0.026, fr_t, vent_l + fr_t), "plastic_black", M(x_flank + sx * 0.008, y_c - vent_h * 0.5, vz), flat=True)
        for sz in (-1, 1):
            b.add(box(0.026, vent_h + fr_t, fr_t), "plastic_black", M(x_flank + sx * 0.008, y_c, vz + sz * vent_l * 0.5), flat=True)
        b.add(box(0.018, vent_h - fr_t * 0.5, 0.012), "steel_dark", M(x_flank + sx * 0.005, y_c, vz), flat=True)
        # Crisp pitched horizontal intake louver slats inside recess
        for ks in range(n_slats):
            sy = y_c - (vent_h * 0.34) + ks * (vent_h * 0.68 / max(1, n_slats - 1))
            b.add(box(0.018, 0.009, vent_l - fr_t * 1.4), "alu", M(x_flank + sx * 0.008, sy, vz, 0, 0, sx * 0.44), flat=True)


def _add_ac_pod_top_louvers(b, x_c, y_top, z_c, w_louv, l_louv, n_slats=6):
    """Add recessed rooftop AC condenser intake/exhaust louver grille bays on top of the HVAC pod."""
    fr_t = 0.018
    # Dark recessed plenum tray + 4-sided raised protective grille frame + longitudinal tie rib
    b.add(box(w_louv - fr_t, 0.016, l_louv - fr_t), "#0c0e13", M(x_c, y_top - 0.004, z_c), flat=True)
    for sx in (-1, 1):
        b.add(box(fr_t, 0.018, l_louv + fr_t), "plastic_black", M(x_c + sx * w_louv * 0.5, y_top + 0.003, z_c), flat=True)
    for sz in (-1, 1):
        b.add(box(w_louv + fr_t, 0.018, fr_t), "plastic_black", M(x_c, y_top + 0.003, z_c + sz * l_louv * 0.5), flat=True)
    b.add(box(0.016, 0.014, l_louv - fr_t), "steel_dark", M(x_c, y_top + 0.004, z_c), flat=True)
    for ks in range(n_slats):
        sz = z_c - l_louv * 0.38 + ks * (l_louv * 0.76 / max(1, n_slats - 1))
        b.add(box(w_louv - fr_t * 1.3, 0.010, 0.022), "alu", M(x_c, y_top + 0.003, sz, 0.42, 0.0, 0.0), flat=True)


def _add_bus_emerg_door_button(b, x_wall, y_btn, z_btn):
    """Add exterior yellow-bezel emergency door release button housing beside a curb-side bus door."""
    b.add(hs_bevel(box(0.018, 0.110, 0.084), 0.004, 2), "plastic_black", M(x_wall - 0.004, y_btn, z_btn))
    b.add(box(0.014, 0.088, 0.064), "sign_yellow", M(x_wall - 0.009, y_btn, z_btn), flat=True)
    b.add(cyl(0.022, 0.024, 0.014, 10), "chrome", M(x_wall - 0.013, y_btn - 0.006, z_btn, 0, 0, -pi / 2))
    b.add(cyl(0.017, 0.018, 0.016, 10), "sign_red", M(x_wall - 0.016, y_btn - 0.006, z_btn, 0, 0, -pi / 2))
    b.add(box(0.014, 0.012, 0.044), "plastic_black", M(x_wall - 0.012, y_btn + 0.028, z_btn), flat=True)


def _add_hvac_grille_fan(b, x, y_top, z, r_fan=0.20):
    """Add a recessed HVAC condenser fan well with raised shroud collar, pitched blades, and grille rings."""
    shroud_pts = [(x + sin(2 * pi * i / 18) * r_fan * 1.04, y_top + 0.002, z + cos(2 * pi * i / 18) * r_fan * 1.04) for i in range(19)]
    b.add(sweep(shroud_pts, 0.014, 6), "plastic_black")
    b.add(cyl(r_fan, r_fan, 0.024, 16), "#101216", M(x, y_top - 0.006, z))
    b.add(cyl(r_fan * 0.25, r_fan * 0.27, 0.022, 12), "steel_dark", M(x, y_top - 0.001, z))
    for k in range(6):
        ang = 2 * pi * k / 6
        bx = x + sin(ang) * r_fan * 0.54
        bz = z + cos(ang) * r_fan * 0.54
        b.add(box(r_fan * 0.22, 0.008, r_fan * 0.58), "alu", M(bx, y_top - 0.001, bz, 0.0, ang, 0.34), flat=True)
    # Protective circular grille ring + orthogonal mesh guard bars
    ring_pts = [(x + sin(2 * pi * i / 16) * r_fan * 0.94, y_top + 0.008, z + cos(2 * pi * i / 16) * r_fan * 0.94) for i in range(17)]
    b.add(sweep(ring_pts, 0.010, 6), "steel_dark")
    inner_pts = [(x + sin(2 * pi * i / 12) * r_fan * 0.56, y_top + 0.008, z + cos(2 * pi * i / 12) * r_fan * 0.56) for i in range(13)]
    b.add(sweep(inner_pts, 0.007, 5), "alu")
    b.add(box(r_fan * 1.88, 0.011, 0.014), "steel_dark", M(x, y_top + 0.008, z), flat=True)
    b.add(box(0.014, 0.011, r_fan * 1.88), "steel_dark", M(x, y_top + 0.008, z), flat=True)


def _add_roof_lightbar(b, g, y_base, z_c, width=0.88):
    """Add an aerodynamic warning lightbar with translucent glass dome and amber/red/blue reflector pods."""
    b.add(hs_bevel(box(width, 0.024, 0.175), 0.006, 2), "plastic_black", M(0, y_base + 0.012, z_c))
    for sx in (1, -1):
        b.add(box(0.075, 0.022, 0.14), "steel_dark", M(sx * width * 0.36, y_base + 0.002, z_c), flat=True)
    # Center opaque divider + open parabolic chrome reflector bowls + vivid amber/red/blue internal pods
    b.add(box(0.055, 0.052, 0.125), "plastic_black", M(0, y_base + 0.046, z_c), flat=True)
    pods = (
        (-width * 0.33, 0.18, "lens_amber"),
        (-width * 0.13, 0.13, "lens_red"),
        (width * 0.13, 0.13, "#2a78f0"),
        (width * 0.33, 0.18, "lens_amber"),
    )
    for px, pw, pmat in pods:
        b.add(box(pw + 0.024, 0.016, 0.120), "chrome", M(px, y_base + 0.028, z_c), flat=True)
        b.add(box(pw + 0.024, 0.042, 0.014), "chrome", M(px, y_base + 0.042, z_c - 0.052), flat=True)
        b.add(hs_bevel(box(pw, 0.046, 0.088), 0.008, 2), pmat, M(px, y_base + 0.048, z_c + 0.004))
    # Translucent polycarbonate outer lens housing (`glass` mesh)
    g.add(hs_bevel(box(width * 0.98, 0.074, 0.172), 0.018, 2), "glass", M(0, y_base + 0.055, z_c))


def _add_twin_chrome_air_horns(b, x_off, y_roof, z_pos, scale=1.0, dual_tone=False):
    """Add twin spun-chrome roof trumpet air-horns with mounting pedestals and recessed dark horn throats."""
    offsets = ((0.0, 1.0), (-0.068 * scale, 0.78)) if dual_tone else ((0.0, 1.0),)
    horn_base = [
        (0.0, -0.15), (0.014, -0.145), (0.015, -0.11),
        (0.010, -0.10), (0.012, 0.02), (0.024, 0.10),
        (0.039, 0.165), (0.041, 0.175), (0.034, 0.175), (0.0, 0.16),
    ]
    for sx in (1, -1):
        for dx, hs in offsets:
            sc = scale * hs
            hx = sx * (x_off + dx)
            hy = y_roof + 0.040 * scale
            hz = z_pos - (0.03 * scale if hs < 1.0 else 0.0)
            prof = [(r * sc, z * sc) for r, z in horn_base]
            b.add(lathe(prof, 14), "chrome", M(hx, hy, hz, pi / 2))
            b.add(cyl(0.024 * sc, 0.010 * sc, 0.048 * sc, 12), "#14161a", M(hx, hy, hz + 0.145 * sc, pi / 2))
            for pz in (-0.08 * sc, 0.03 * sc):
                b.add(box(0.022 * sc, 0.048 * scale, 0.026 * sc), "steel_dark", M(hx, y_roof + 0.018 * scale, hz + pz), flat=True)
                b.add(cyl(0.015 * sc, 0.015 * sc, 0.018 * scale, 8), "chrome", M(hx, hy, hz + pz, pi / 2))


def _add_led_marquee_box(b, g, pos, size, rot_x=0.0, side_x=0, route_blocks=4):
    """Build a 4-sided recessed dark LED destination matrix housing frame with amber digits & flush cover."""
    w, h, d = size
    wm = M(pos[0], pos[1], pos[2], rot_x, 0.0, 0.0)
    if side_x != 0:
        # Curb-side (-X) marquee oriented perpendicular to X
        s = 1.0 if side_x > 0 else -1.0
        b.add(hs_bevel(box(d, h, w), 0.006, 2), "plastic_black", wm)
        b.add(box(0.012, h - 0.022, w - 0.022), "#080a0e", wm @ M(s * (d * 0.34), 0, 0), flat=True)
        for sy in (-1, 1):
            b.add(box(d * 0.55, 0.014, w + 0.012), "steel_dark", wm @ M(s * (d * 0.30), sy * h * 0.49, 0), flat=True)
        for sz in (-1, 1):
            b.add(box(d * 0.55, h + 0.012, 0.016), "steel_dark", wm @ M(s * (d * 0.30), 0, sz * w * 0.49), flat=True)
        # Route badge square + 2-row segmented amber LED text bars inside recess
        b.add(box(0.014, h * 0.62, w * 0.18), "lens_amber", wm @ M(s * (d * 0.42), 0, w * 0.33), flat=True)
        for row_y in (h * 0.15, -h * 0.16):
            for kb in range(route_blocks):
                bz = w * 0.14 - kb * (w * 0.54 / max(1, route_blocks))
                b.add(box(0.014, h * 0.21, w * 0.10), "lens_amber", wm @ M(s * (d * 0.42), row_y, bz), flat=True)
        g.add(hs_bevel(box(0.014, h * 0.86, w * 0.92), 0.004, 2), "glass", wm @ M(s * (d * 0.50 + 0.005), 0, 0))
    else:
        # Front / rear destination matrix housing frame (4-sided outer bezel + inner alu trim lip + recessed matrix)
        b.add(hs_bevel(box(w + 0.032, h + 0.028, d), 0.008, 2), "plastic_black", wm)
        b.add(box(w - 0.028, h - 0.024, 0.016), "#080a0e", wm @ M(0, 0, d * 0.34), flat=True)
        for sy in (-1, 1):
            b.add(box(w + 0.028, 0.016, d * 0.56), "alu", wm @ M(0, sy * h * 0.48, d * 0.28), flat=True)
        for sx in (-1, 1):
            b.add(box(0.020, h + 0.024, d * 0.56), "alu", wm @ M(sx * w * 0.49, 0, d * 0.28), flat=True)
        # Inner divider bar separating route number badge from destination text blocks
        b.add(box(0.012, h - 0.026, d * 0.30), "steel_dark", wm @ M(-w * 0.21, 0, d * 0.38), flat=True)
        b.add(box(w * 0.17, h * 0.62, 0.014), "lens_amber", wm @ M(-w * 0.34, 0, d * 0.43), flat=True)
        for row_y in (h * 0.15, -h * 0.16):
            for kb in range(route_blocks):
                bx = -w * 0.11 + kb * (w * 0.56 / max(1, route_blocks))
                b.add(box(w * 0.095, h * 0.20, 0.014), "lens_amber", wm @ M(bx, row_y, d * 0.43), flat=True)
        g.add(hs_bevel(box(w * 0.94, h * 0.84, 0.014), 0.005, 2), "glass", wm @ M(0, 0, d * 0.52 + 0.004))


def _add_bus_overhead_interior(intr, hw, L, y_floor, y_roof, row_zs, is_ev=False, is_coach=False, is_mobihome=False):
    """Build interior overhead luggage racks, safety grab poles, and dangling hand-straps visible through glazing."""
    pole_mat = "sign_yellow" if is_ev else ("chrome" if is_coach else "alu")
    z_span_0 = max(-L * 0.44, row_zs[-1] - 0.15)
    z_span_1 = min(L * 0.36, row_zs[0] + 0.45)
    span_l = max(1.2, z_span_1 - z_span_0)
    span_zc = 0.5 * (z_span_0 + z_span_1)

    if is_coach and not is_mobihome:
        # Intercity coach overhead parcel/luggage racks along both upper sidewalls + stowed carry-on bags
        rack_y = y_roof - 0.34
        rack_x = hw - 0.24
        for sx in (1, -1):
            intr.add(hs_bevel(box(0.32, 0.042, span_l), 0.012, 2), "leather_cream", M(sx * rack_x, rack_y, span_zc))
            intr.add(cyl(0.014, 0.014, span_l, 8), "chrome", M(sx * (rack_x - 0.15), rack_y + 0.042, span_zc, pi / 2))
            for k in range(4):
                bz = z_span_0 + 0.35 + k * (span_l - 0.70) / 3.0
                intr.add(box(0.024, 0.18, 0.032), "alu", M(sx * (rack_x - 0.12), rack_y + 0.10, bz), flat=True)
                intr.add(box(0.18, 0.024, 0.08), "plastic_black", M(sx * rack_x, rack_y - 0.026, bz), flat=True)
                if k % 2 == 0:
                    bag_col = "#2d4a6e" if (k + (1 if sx > 0 else 0)) % 2 == 0 else "#7c3f2c"
                    intr.add(hs_bevel(box(0.24, 0.15, 0.42), 0.024, 2), bag_col, M(sx * rack_x, rack_y + 0.095, bz + 0.18))
        # Front entry safety grab rail stanchions
        for sx in (1, -1):
            intr.add(cyl(0.015, 0.015, y_roof - y_floor - 0.22, 8), "chrome", M(sx * 0.44, 0.5 * (y_roof + y_floor) - 0.11, z_span_1 + 0.18))
        return

    if is_mobihome:
        # Sleeper coach: high ceiling parcel valance shelves + central chrome grab rails cleanly above upper bunks
        val_y = y_roof - 0.16
        for sx in (1, -1):
            intr.add(hs_bevel(box(0.22, 0.035, span_l), 0.010, 2), "leather_cream", M(sx * (hw - 0.16), val_y, span_zc))
            intr.add(cyl(0.013, 0.013, span_l, 8), "chrome", M(sx * (hw - 0.27), val_y + 0.02, span_zc, pi / 2))
            intr.add(cyl(0.014, 0.014, span_l, 8), "chrome", M(sx * 0.38, y_roof - 0.18, span_zc, pi / 2))
            for rz in (row_zs[0], row_zs[len(row_zs) // 2], row_zs[-1]):
                intr.add(cyl(0.014, 0.014, y_roof - y_floor - 0.22, 6), "chrome", M(sx * 0.38, 0.5 * (y_roof + y_floor) - 0.11, rz + 0.24))
        return

    # City buses & Iveco Daily: twin overhead grab poles + dangling loop hand-straps + vertical stanchions + side parcel coves
    rail_y = y_roof - 0.24
    rail_x = min(0.44, hw * 0.40)
    n_straps = max(4, int(round(span_l / 0.72)))
    for sx in (1, -1):
        intr.add(cyl(0.015, 0.015, span_l, 8), pole_mat, M(sx * rail_x, rail_y, span_zc, pi / 2, 0, 0))
        intr.add(box(0.16, 0.028, span_l), "#d4dae2", M(sx * (hw - 0.13), y_roof - 0.14, span_zc), flat=True)
        for rz in (row_zs[0], row_zs[len(row_zs) // 2], row_zs[-1]):
            intr.add(cyl(0.015, 0.015, y_roof - y_floor - 0.24, 6), pole_mat, M(sx * rail_x, 0.5 * (y_roof + y_floor) - 0.12, rz + 0.22))
        for ks in range(n_straps):
            sz = z_span_0 + 0.32 + ks * (span_l - 0.64) / max(1, n_straps - 1)
            intr.add(box(0.014, 0.14, 0.022), "plastic_black", M(sx * rail_x, rail_y - 0.08, sz), flat=True)
            intr.add(box(0.018, 0.082, 0.072), "sign_yellow" if is_ev else "plastic_black", M(sx * rail_x, rail_y - 0.18, sz), flat=True)
            intr.add(box(0.022, 0.038, 0.038), "#dce2ea", M(sx * rail_x, rail_y - 0.18, sz), flat=True)


def _add_bus_stepwell(b, hw, h0, y_floor, z0, z1, depth=0.38):
    """Build enclosed recessed boarding stepwell with safety yellow step nosings and curved grab bars."""
    dw = z1 - z0
    zc = 0.5 * (z0 + z1)
    y_s1 = h0 + 0.06
    y_s2 = 0.5 * (h0 + y_floor)
    x_in = -(hw - depth)
    # Step treads + vertical risers + yellow anti-slip nosing strips
    b.add(box(depth * 0.55, 0.036, dw), "steel_dark", M(-(hw - depth * 0.28), y_s1 - 0.012, zc), flat=True)
    b.add(box(0.032, 0.020, dw - 0.03), "sign_yellow", M(-(hw - 0.030), y_s1 + 0.006, zc), flat=True)
    b.add(box(0.032, max(0.06, y_s2 - y_s1), dw), "plastic_black", M(-(hw - depth * 0.52), 0.5 * (y_s1 + y_s2), zc), flat=True)
    b.add(box(depth * 0.52, 0.036, dw), "steel_dark", M(-(hw - depth * 0.74), y_s2 - 0.012, zc), flat=True)
    b.add(box(0.032, 0.020, dw - 0.03), "sign_yellow", M(-(hw - depth * 0.52), y_s2 + 0.006, zc), flat=True)
    b.add(box(0.032, max(0.06, y_floor - y_s2), dw), "plastic_black", M(x_in + 0.016, 0.5 * (y_s2 + y_floor), zc), flat=True)
    # Enclosed stairwell bulkhead walls (front, rear, inner backing)
    wh = max(0.18, y_floor - h0)
    yc = 0.5 * (h0 + y_floor)
    for wz in (z0 + 0.016, z1 - 0.016):
        b.add(box(depth, wh, 0.030), "plastic_black", M(-(hw - depth * 0.5), yc, wz), flat=True)
    # Safety yellow tubular boarding handrail grab bars on both door jambs
    for gz in (z0 + 0.065, z1 - 0.065):
        b.add(sweep([
            (-(hw - 0.11), y_s1 + 0.16, gz),
            (-(hw - 0.11), y_floor + 0.24, gz),
            (-(hw - 0.22), y_floor + 0.68, gz),
            (-(hw - 0.28), y_floor + 0.84, gz),
        ], 0.015, 6), "sign_yellow")


def _add_bus_door(B, name, x_side, y_bot, y_top, z0, z1, tinted=True, slide_z=None):
    """Authentic double-leaf pneumatic plug-sliding bus door (`kind='slide'`) with twin glass panes."""
    dw = z1 - z0
    dh = y_top - y_bot
    ymid = 0.5 * (y_bot + y_top)
    zc = 0.5 * (z0 + z1)
    sz_dir = slide_z if slide_z is not None else -(dw * 0.90)
    piv = B.add_hinged_door(name, hinge_pos=(x_side, ymid, zc), kind="slide", slide_dir=(-0.068, 0.0, sz_dir))
    dp = piv.part()
    # Lower painted/black kick skirt, upper black DLO header, slim center bi-leaf seal, side jambs
    dp.add(box(0.042, 0.28, dw - 0.015), "paint" if tinted else "plastic_black", M(x_side, y_bot + 0.14, zc), flat=True, tint=1 if tinted else 0)
    dp.add(box(0.042, 0.10, dw - 0.015), "plastic_black", M(x_side, y_top - 0.05, zc), flat=True)
    for pz in (z0 + 0.032, zc, z1 - 0.032):
        dp.add(box(0.042, dh - 0.04, 0.042 if pz != zc else 0.030), "plastic_black", M(x_side, ymid, pz), flat=True)
    # Interior vertical safety yellow boarding grab rail
    dp.add(cyl(0.013, 0.013, dh * 0.58, 8), "sign_yellow", M(x_side + 0.038, ymid - 0.04, zc + dw * 0.16))
    # Twin tall clear glass panes (for double-leaf bus door)
    gh = dh - 0.42
    for gz in (z0 + dw * 0.27, z0 + dw * 0.73):
        piv.glass().add(box(0.018, gh, dw * 0.41), "glass", M(x_side, y_bot + 0.29 + gh * 0.5, gz))


def _brand_bus_fascia(b, g, vid, st, Wd, h0, y_belt, y_roof, H, z_f, z_r, z_ws_bot=None, z_ws_top=None, is_double_tier=False):
    """Add brand-distinctive front/rear grilles, glass-covered lit LED destination boxes, wipers & mirrors."""
    is_ev = bool(st.get("ev") or st.get("v_drl"))
    is_coach = bool(st.get("coach"))
    zf_face = z_f + 0.012
    zr_face = z_r - 0.012
    if z_ws_bot is None:
        z_ws_bot = z_f - 0.04
    if z_ws_top is None:
        z_ws_top = z_f - (0.34 if is_coach else 0.26)

    # Sculpted contoured front & rear bumpers + license plates
    b.add(hs_bevel(box(Wd * 0.93, 0.22, 0.12), 0.028, 2), "paint" if is_ev else "plastic_black", M(0, h0 + 0.12, zf_face - 0.03), tint=1 if is_ev else 0)
    b.add(hs_bevel(box(Wd * 0.93, 0.22, 0.12), 0.028, 2), "paint" if is_ev else "plastic_black", M(0, h0 + 0.13, zr_face + 0.03), tint=1 if is_ev else 0)
    b.add(box(0.54, 0.126, 0.016), "plastic_black", M(0, h0 + 0.12, zf_face + 0.028), flat=True)
    b.add(box(0.35, 0.180, 0.016), "plastic_black", M(0, h0 + 0.15, zr_face - 0.028), flat=True)

    # Stacked vertical LED taillight clusters on ALL 10 buses (outer black bezel + red bar + amber turn + clear reverse + lower reflectors)
    for sx in (1, -1):
        cx = sx * (Wd * 0.425)
        b.add(hs_bevel(box(0.115, 0.46, 0.046), 0.012, 2), "grille_gloss", M(cx, h0 + 0.56, zr_face + 0.004))
        for dy_led in (-0.068, 0.0, 0.068):
            b.add(hs_bevel(box(0.072, 0.046, 0.028), 0.004, 1), "lens_red", M(cx, h0 + 0.66 + dy_led, zr_face - 0.014))
        b.add(box(0.070, 0.092, 0.026), "lens_amber", M(cx, h0 + 0.49, zr_face - 0.014), flat=True)
        b.add(box(0.070, 0.072, 0.026), "glass_lamp", M(cx, h0 + 0.39, zr_face - 0.014), flat=True)
        b.add(box(0.16, 0.032, 0.016), "sign_red", M(sx * (Wd * 0.34), h0 + 0.14, zr_face - 0.032), flat=True)

    # Rear louvered engine compartment door + recessed panel seam, hinges & twin T-handle latches on ALL 10 buses
    eng_y0 = h0 + 0.27
    eng_y1 = h0 + (0.78 if is_coach else 0.72)
    eng_w = Wd * 0.64
    b.add(box(eng_w, 0.018, 0.018), "plastic_black", M(0, eng_y1, zr_face + 0.002), flat=True)
    b.add(box(eng_w, 0.016, 0.018), "plastic_black", M(0, eng_y0, zr_face + 0.002), flat=True)
    for sx in (1, -1):
        b.add(box(0.018, eng_y1 - eng_y0, 0.018), "plastic_black", M(sx * eng_w * 0.5, 0.5 * (eng_y0 + eng_y1), zr_face + 0.002), flat=True)
        # Upper engine hatch hinge knuckles
        b.add(box(0.048, 0.026, 0.022), "steel_dark", M(sx * eng_w * 0.36, eng_y1 + 0.004, zr_face - 0.002), flat=True)
        b.add(cyl(0.009, 0.009, 0.052, 8), "chrome", M(sx * eng_w * 0.36, eng_y1 + 0.004, zr_face - 0.008, 0, 0, pi / 2))
        # Recessed engine-hatch T-handle compression latch pocket + chrome T-bar
        lx_lat = sx * eng_w * 0.34
        ly_lat = eng_y0 + 0.115
        b.add(hs_bevel(box(0.112, 0.068, 0.018), 0.005, 2), "plastic_black", M(lx_lat, ly_lat, zr_face + 0.002))
        b.add(box(0.090, 0.048, 0.012), "grille_gloss", M(lx_lat, ly_lat, zr_face - 0.002), flat=True)
        b.add(cyl(0.011, 0.012, 0.020, 8), "chrome", M(lx_lat, ly_lat, zr_face - 0.008, pi / 2))
        b.add(box(0.076, 0.014, 0.012), "chrome", M(lx_lat, ly_lat, zr_face - 0.016), flat=True)
        b.add(cyl(0.006, 0.006, 0.014, 6), "steel_dark", M(lx_lat, ly_lat, zr_face - 0.018, pi / 2))
    n_louv = 6 if is_coach else 5
    for k in range(n_louv):
        ly = eng_y0 + 0.06 + k * ((eng_y1 - eng_y0 - 0.14) / max(1, n_louv - 1))
        b.add(box(eng_w * 0.78, 0.024, 0.028), "steel_dark", M(0, ly, zr_face - 0.008, 0.24), flat=True)
    if not is_ev:
        for sx in (1, -1):
            b.add(cyl(0.036, 0.036, 0.14, 10), "chrome", M(sx * 0.58, h0 + 0.08, zr_face - 0.025, pi / 2))

    if is_ev:
        # VinBus (bus_vinbus_thaco_6view_v2): glossy black mask + chrome V-wing + V-DRL + quad round headlamps
        b.add(hs_bevel(box(Wd * 0.88, 0.32, 0.04), 0.015, 2), "plastic_black", M(0, h0 + 0.50, zf_face - 0.01))
        for sx in (1, -1):
            b.add(sweep([(0.0, h0 + 0.43, zf_face + 0.018), (sx * Wd * 0.38, h0 + 0.56, zf_face - 0.005)], 0.014, 6), "chrome")
            b.add(sweep([(0.0, h0 + 0.41, zf_face + 0.016), (sx * Wd * 0.38, h0 + 0.54, zf_face - 0.006)], 0.009, 6), "led_drl")
            for off_x in (0.29, 0.37):
                pm_v = M(sx * (Wd * off_x), h0 + 0.36, zf_face + 0.004, pi / 2)
                b.add(cyl(0.040, 0.040, 0.024, 12), "grille_gloss", pm_v)
                b.add(cyl(0.034, 0.036, 0.028, 12), "chrome", pm_v @ M(0, 0.002, 0))
                b.add(cyl(0.026, 0.024, 0.032, 12), "glass_lamp", pm_v @ M(0, 0.004, 0))
            b.add(box(0.07, 0.06, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.41, zf_face - 0.01), flat=True)
            b.add(sweep([(0.0, h0 + 0.86, zr_face - 0.012), (sx * 0.18, h0 + 0.96, zr_face)], 0.012, 6), "chrome")
        # Rear black upper wrap surround on VinBus
        b.add(box(Wd * 0.84, 0.22, 0.022), "grille_gloss", M(0, h0 + 0.90, zr_face + 0.002), flat=True)
    elif "mercedes" in vid:
        b.add(hs_bevel(box(Wd * 0.58, 0.28, 0.035), 0.010, 2), "grille_gloss", M(0, h0 + 0.48, zf_face - 0.005))
        for k in range(3):
            b.add(box(Wd * 0.54, 0.018, 0.020), "chrome", M(0, h0 + 0.39 + k * 0.085, zf_face + 0.012), flat=True)
        r_st = 0.088
        b.add(sweep([(r_st * cos(a), h0 + 0.50 + r_st * sin(a), zf_face + 0.018) for a in [2 * pi * i / 14 for i in range(15)]], 0.010, 6), "chrome")
        for a in (pi * 0.5, pi * 1.167, pi * 1.833):
            b.add(sweep([(0.0, h0 + 0.50, zf_face + 0.018), (r_st * cos(a), h0 + 0.50 + r_st * sin(a), zf_face + 0.018)], 0.008, 6), "chrome")
        for sx in (1, -1):
            _add_heavy_projector_headlamp(b, g, sx, sx * (Wd * 0.36), h0 + 0.36, zf_face - 0.012, w=0.26, h=0.115, d=0.044)
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.43), h0 + 0.36, zf_face - 0.01), flat=True)
    elif "hyundai" in vid:
        b.add(hs_bevel(box(Wd * 0.84, 0.28, 0.035), 0.012, 2), "grille_gloss", M(0, h0 + 0.48, zf_face - 0.005))
        for sx in (1, -1):
            b.add(sweep([(0.0, h0 + 0.54, zf_face + 0.018), (sx * Wd * 0.38, h0 + 0.45, zf_face - 0.002)], 0.018, 6), "chrome")
            b.add(sweep([(0.0, h0 + 0.44, zf_face + 0.014), (sx * Wd * 0.28, h0 + 0.38, zf_face)], 0.012, 6), "chrome")
            _add_heavy_projector_headlamp(b, g, sx, sx * (Wd * 0.36), h0 + 0.34, zf_face - 0.012, w=0.27, h=0.13, d=0.046)
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.34, zf_face - 0.01), flat=True)
    elif "hino" in vid:
        b.add(hs_bevel(box(Wd * 0.64, 0.24, 0.035), 0.012, 2), "grille_gloss", M(0, h0 + 0.44, zf_face - 0.005))
        for sx in (1, -1):
            b.add(sweep([(0.0, h0 + 0.44, zf_face + 0.014), (sx * Wd * 0.30, h0 + 0.50, zf_face)], 0.014, 6), "chrome")
            _add_heavy_projector_headlamp(b, g, sx, sx * (Wd * 0.35), h0 + 0.36, zf_face - 0.012, w=0.27, h=0.12, d=0.046)
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.36, zf_face - 0.01), flat=True)
    elif "isuzu" in vid:
        b.add(hs_bevel(box(Wd * 0.62, 0.24, 0.035), 0.010, 2), "grille_gloss", M(0, h0 + 0.44, zf_face - 0.005))
        for k in range(2):
            b.add(box(Wd * 0.56, 0.034, 0.020), "chrome", M(0, h0 + 0.38 + k * 0.10, zf_face + 0.012), flat=True)
        for sx in (1, -1):
            _add_heavy_projector_headlamp(b, g, sx, sx * (Wd * 0.35), h0 + 0.36, zf_face - 0.012, w=0.25, h=0.12, d=0.046)
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.36, zf_face - 0.01), flat=True)
    else:
        b.add(hs_bevel(box(Wd * 0.68, 0.26, 0.035), 0.012, 2), "grille_gloss", M(0, h0 + 0.46, zf_face - 0.005))
        for k in range(3):
            b.add(box(Wd * (0.60 - k * 0.05), 0.020, 0.020), "chrome", M(0, h0 + 0.38 + k * 0.07, zf_face + 0.012), flat=True)
        b.add(cyl(0.065, 0.065, 0.020, 14), "chrome", M(0, h0 + 0.48, zf_face + 0.016, pi / 2))
        for sx in (1, -1):
            _add_heavy_projector_headlamp(b, g, sx, sx * (Wd * 0.35), h0 + 0.37, zf_face - 0.012, w=0.28, h=0.125, d=0.046)
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.37, zf_face - 0.01), flat=True)

    # Glass-covered illuminated top-windshield LED route destination matrix housing frame on ALL 10 buses
    if is_double_tier:
        led_y = y_belt + 0.89
        led_z = 0.5 * (z_ws_bot + z_ws_top) + 0.044
        led_rx = 0.02
    else:
        led_y = y_roof - 0.125
        t_led = max(0.0, min(1.0, (led_y - y_belt) / max(0.2, y_roof - y_belt)))
        led_z = z_ws_bot + (z_ws_top - z_ws_bot) * t_led + 0.014
        led_rx = -atan2(z_ws_bot - z_ws_top, max(0.2, y_roof - y_belt)) * 0.45
    _add_led_marquee_box(b, g, (0.0, led_y, led_z), (Wd * 0.72, 0.185, 0.052), rot_x=led_rx, side_x=0, route_blocks=4)
    if not is_coach:
        # Compact rear glass-covered lit amber route number LED display
        _add_led_marquee_box(b, g, (0.0, y_roof - 0.12, zr_face + 0.032), (Wd * 0.56, 0.155, 0.045), rot_x=pi, side_x=0, route_blocks=3)

    # Dual articulated pantograph windshield wipers hugging the raked front glass + curved tubular "rabbit-ear" coach mirrors
    ws_top_y = (y_belt + 0.78) if is_double_tier else (y_roof - 0.02)
    ws_top_z = 0.5 * (z_ws_bot + z_ws_top) if is_double_tier else z_ws_top
    _add_dual_wipers(b, Wd, y_belt + 0.02, z_ws_bot + 0.01, ws_top_y, ws_top_z + 0.01, blade_len=0.62, is_bus=True, glass_curve=0.018)

    hw = Wd * 0.5
    m_x_in = hw - 0.02
    m_x_out = hw + 0.066
    for sx in (1, -1):
        # Dual-arm upper & lower tubular bow mirror brackets with A-pillar mounting escutcheons
        for py, pz in ((y_roof - 0.04, zf_face - 0.24), (y_roof - 0.13, zf_face - 0.21),
                       (y_roof - 0.31, zf_face - 0.18), (y_roof - 0.44, zf_face - 0.18)):
            b.add(box(0.024, 0.040, 0.044), "plastic_black", M(sx * (hw - 0.010), py, pz), flat=True)
        b.add(sweep([
            (sx * m_x_in, y_roof - 0.04, zf_face - 0.24),
            (sx * (hw + 0.052), y_roof + 0.055, zf_face - 0.04),
            (sx * m_x_out, y_roof + 0.032, zf_face + 0.15),
            (sx * m_x_out, y_roof - 0.08, zf_face + 0.16),
        ], 0.012, 6), "steel_dark")
        b.add(sweep([
            (sx * m_x_in, y_roof - 0.13, zf_face - 0.21),
            (sx * (hw + 0.038), y_roof - 0.045, zf_face + 0.01),
            (sx * m_x_out, y_roof - 0.095, zf_face + 0.15),
        ], 0.0095, 6), "steel_dark")
        b.add(sweep([
            (sx * (hw - 0.015), y_roof - 0.44, zf_face - 0.18),
            (sx * (hw + 0.048), y_roof - 0.40, zf_face + 0.02),
            (sx * m_x_out, y_roof - 0.36, zf_face + 0.14),
        ], 0.011, 6), "steel_dark")
        b.add(sweep([
            (sx * (hw - 0.015), y_roof - 0.31, zf_face - 0.18),
            (sx * (hw + 0.042), y_roof - 0.30, zf_face + 0.03),
            (sx * m_x_out, y_roof - 0.30, zf_face + 0.14),
        ], 0.009, 6), "steel_dark")
        # Primary tall beveled coach mirror head + reflective mirror glass + amber blinker edge + articulated neck
        b.add(hs_bevel(box(0.056, 0.24, 0.106), 0.012, 2), "grille_gloss", M(sx * m_x_out, y_roof - 0.19, zf_face + 0.16))
        b.add(box(0.044, 0.20, 0.012), "mirror_glass", M(sx * m_x_out, y_roof - 0.19, zf_face + 0.104), flat=True)
        b.add(box(0.012, 0.12, 0.014), "lens_amber", M(sx * (m_x_out + sx * 0.026), y_roof - 0.19, zf_face + 0.19), flat=True)
        b.add(cyl(0.011, 0.011, 0.06, 6), "steel_dark", M(sx * m_x_out, y_roof - 0.33, zf_face + 0.15))
        # Lower convex wide-angle spotter mirror pod with curved mirror lens
        _add_convex_mirror_pod(b, sx, (sx * m_x_out, y_roof - 0.40, zf_face + 0.15), size=(0.062, 0.106, 0.096), rot_x=0.22)
        if sx < 0 or is_coach:
            # Forward-swept convex kerbside/blindspot pod perched on upper bow elbow
            b.add(hs_bevel(box(0.058, 0.068, 0.078), 0.016, 2), "grille_gloss", M(sx * (m_x_out - 0.01), y_roof + 0.030, zf_face + 0.18, 0.42))
            b.add(cyl(0.024, 0.024, 0.010, 10), "mirror_glass", M(sx * (m_x_out - 0.01), y_roof - 0.003, zf_face + 0.18, 0.42))


def _build_iveco_van(B, sp):
    """Dedicated semi-bonnet Iveco Daily Plus Minibus with retracted dash, driver door_fl,
    plug-sliding passenger door_f, and openable glassed rear barn doors trunk_l/trunk_r.
    """
    L, Wd, H = sp["dims_m"]
    wb = sp["wheelbase_m"]
    rw = sp["wheel_r"]

    Wd_body = Wd - 0.14  # Keep side mirrors cleanly inside Wd (2.17 m)
    hw = Wd_body * 0.5
    h0 = 0.24
    ar = rw + 0.075
    z_front = L * 0.5 - 0.03
    z_rear = -L * 0.5 + 0.03
    zf = z_front - 0.96
    zr = zf - wb

    y_floor = h0 + 0.28
    y_belt = 1.24
    y_roof_cap = H - 0.10
    y_roof = y_roof_cap - 0.14

    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (hw - 0.12), rw, zf), rw, 0.22, steer=True, style="heavy", rim="alloy_silver", side=sx)
        B.wheel("wheel_r" + nm, (sx * (hw - 0.20), rw, zr), rw, 0.22, style="heavy", rim="alloy_silver", dual=True, side=sx)

    b = B.part("body", ground=True)
    g = B.part("glass")
    intr = B.part("interior")

    z_ws_bot = zf - 0.16
    z_ws_top = z_ws_bot - 0.44
    z_cab_b = zf - 1.10

    # Undercarriage pan + curved front/rear wheel wells
    b.add(box(Wd_body * 0.88, 0.06, L * 0.90), "steel_dark", M(0, h0 + 0.03, -0.05), flat=True)
    for wz in (zf, zr):
        _arch_well(b, Wd_body, rw, wz, ar, h0, depth=0.32)
        for sx in (1, -1):
            arch_pts = [(sx * (hw + 0.006), max(h0 + 0.012, rw + sin(a) * ar), wz + cos(a) * ar)
                        for a in [0.15 + (pi - 0.30) * k / 8 for k in range(9)]]
            b.add(sweep(arch_pts, 0.028, 6), "plastic_black")

    # Right-side (-X) sliding passenger boarding door cleanly behind B-pillar & quarter glass
    df_z1 = min(zf - ar - 0.04, z_ws_top - 0.08)
    df_z0 = df_z1 - 0.88
    door_f_span = (df_z0, df_z1)

    # Left (+X) wall behind driver door + right (-X) wall ahead/behind sliding door (up to front wheel arch)
    holes_l = [(zr - ar, zr + ar, ar, rw), (z_cab_b, z_ws_bot - 0.02, 0.0, 0.0)]
    holes_r = [(zr - ar, zr + ar, ar, rw), (df_z0, df_z1, 0.0, 0.0)]
    _add_side_wall_segments(b, 1, hw, h0, y_belt, z_rear + 0.08, zf - ar + 0.02, holes_l, taper_bot=0.04)
    _add_side_wall_segments(b, -1, -hw, h0, y_belt, z_rear + 0.08, zf - ar + 0.02, holes_r, taper_bot=0.04)

    # Sculpted European semi-bonnet Iveco Daily nose hood (clear of wheel arch & blended smoothly into fenders/A-pillars)
    def _iveco_nose_sec(w, y0, y1, z, c, crown=0.022):
        x = w * 0.5
        c = min(c, max(0.01, x * 0.85), max(0.01, (y1 - y0) * 0.42))
        return [
            (x, y0 + c, z),
            (x, y1 - c * 1.15, z),
            (x - c * 0.85, y1 - crown * 0.2, z),
            (0.0, y1 + crown, z),
            (-x + c * 0.85, y1 - crown * 0.2, z),
            (-x, y1 - c * 1.15, z),
            (-x, y0 + c, z),
            (-x + c * 0.75, y0, z),
            (x - c * 0.75, y0, z),
        ]

    y_arch_top = rw + ar * 0.96
    nose_secs = [
        _iveco_nose_sec(Wd_body * 0.86, h0 + 0.14, y_belt - 0.38, z_front, 0.22, 0.018),
        _iveco_nose_sec(Wd_body * 0.94, h0 + 0.14, y_belt - 0.24, z_front - 0.22, 0.22, 0.026),
        _iveco_nose_sec(Wd_body * 0.98, h0 + 0.10, y_belt - 0.15, zf + ar + 0.04, 0.20, 0.024),
        _iveco_nose_sec(Wd_body * 0.995, y_arch_top, y_belt - 0.04, zf + 0.08, 0.16, 0.016),
        _iveco_nose_sec(Wd_body * 0.995, y_arch_top, y_belt + 0.015, z_ws_bot + 0.02, 0.14, 0.010),
        _iveco_nose_sec(Wd_body * 0.99, y_arch_top, y_belt + 0.02, zf - ar - 0.02, 0.12, 0.006),
    ]
    b.add(hs_subd(loft(nose_secs), 1, 0.010), "paint", tint=1)
    # Smooth curved front fender spandrel loft bridging circular arch eyebrow seamlessly up into nose_secs
    for sx in (1, -1):
        arch_sp_secs = []
        for k in range(7):
            zc = (zf - ar) + (2 * ar) * k / 6
            y_arc = rw + (max(0.0, ar * ar - (zc - zf) ** 2) ** 0.5)
            t_hood = max(0.0, (zc - z_ws_bot) / max(0.1, z_front - z_ws_bot))
            y_top_sp = min(y_belt - 0.36 * t_hood - 0.05, y_arch_top + 0.03)
            y_lo_sp = min(y_arc, y_top_sp - 0.01)
            arch_sp_secs.append([
                (sx * (hw - 0.065), y_lo_sp, zc),
                (sx * (hw - 0.012), y_lo_sp, zc),
                (sx * (hw - 0.025), y_top_sp, zc),
                (sx * (hw - 0.065), y_top_sp, zc),
            ])
        b.add(loft(arch_sp_secs, caps=True), "paint", flat=True, tint=1)

    # Flush curved wrap-around Iveco bumper + sculpted lower chin lip + curved central step & fog-lamp pockets
    def _iveco_z_arc(x_val):
        u_x = min(1.2, abs(x_val) / max(0.2, hw))
        return z_front + 0.024 - 0.072 * (u_x ** 2.1)

    bmp_secs = []
    for fz, w_sc, y_lo, y_hi, c_r, crw in (
        (z_front + 0.022, 0.82, h0 + 0.025, h0 + 0.210, 0.18, 0.018),
        (z_front - 0.030, 0.90, h0 + 0.020, h0 + 0.212, 0.18, 0.016),
        (z_front - 0.105, 0.95, h0 + 0.020, h0 + 0.212, 0.16, 0.010),
        (z_front - 0.200, 0.985, h0 + 0.020, h0 + 0.205, 0.14, 0.005),
        (z_front - 0.300, 0.995, h0 + 0.020, h0 + 0.200, 0.12, 0.002),
    ):
        bmp_secs.append(_iveco_nose_sec(Wd_body * w_sc, y_lo, y_hi, fz, c_r, crw))
    b.add(hs_subd(loft(bmp_secs), 1, 0.010), "plastic_black")
    # Sculpted curved lower chin spoiler skirt following parabolic wrap arc
    chin_secs = [
        _iveco_nose_sec(Wd_body * 0.78, h0 + 0.006, h0 + 0.036, z_front + 0.028, 0.16, 0.014),
        _iveco_nose_sec(Wd_body * 0.92, h0 + 0.006, h0 + 0.036, z_front - 0.120, 0.16, 0.008),
        _iveco_nose_sec(Wd_body * 0.96, h0 + 0.008, h0 + 0.034, z_front - 0.260, 0.14, 0.002),
    ]
    b.add(hs_subd(loft(chin_secs), 1, 0.006), "#14171c")

    # Curved central front bumper windshield-access step pocket hugging front arc
    st_secs, st_cav_secs = [], []
    for k in range(5):
        tx = -0.28 + 0.56 * k / 4.0
        zc = _iveco_z_arc(tx)
        st_secs.append([
            (tx, h0 + 0.028, zc - 0.022), (tx, h0 + 0.106, zc - 0.022),
            (tx, h0 + 0.106, zc + 0.012), (tx, h0 + 0.028, zc + 0.012),
        ])
        if 0 < k < 4:
            tx_c = -0.24 + 0.48 * (k - 1) / 2.0
            zc_c = _iveco_z_arc(tx_c)
            st_cav_secs.append([
                (tx_c, h0 + 0.038, zc_c - 0.006), (tx_c, h0 + 0.094, zc_c - 0.006),
                (tx_c, h0 + 0.094, zc_c + 0.014), (tx_c, h0 + 0.038, zc_c + 0.014),
            ])
    b.add(hs_bevel(loft(st_secs, caps=True), 0.006, 2), "plastic_black")
    b.add(loft(st_cav_secs, caps=True), "#0a0c10", flat=True)
    for kx in range(-2, 3):
        tx = kx * 0.095
        b.add(box(0.028, 0.010, 0.032), "alu", M(tx, h0 + 0.044, _iveco_z_arc(tx) + 0.012, 0.0, -atan2(-0.144 * tx / (hw * hw), 1.0), 0.0), flat=True)

    # Smooth smile-contoured lower bumper fog-lamp pockets wrapping bumper corner curvature (`sx = ±1`)
    for sx in (1, -1):
        fog_frm_secs, fog_cav_secs = [], []
        n_fp = 5
        for k in range(n_fp):
            u = k / (n_fp - 1)  # 0 = inner edge -> 1 = outer corner
            px = sx * (hw * (0.42 + 0.42 * u))
            pz = _iveco_z_arc(px)
            # Swept smile-curve lift toward outer bumper corner
            yc = h0 + 0.096 + 0.024 * (u ** 1.35)
            hh = 0.046 - 0.006 * u
            fog_frm_secs.append([
                (px, yc - hh, pz - 0.048),
                (px, yc + hh, pz - 0.048),
                (px, yc + hh, pz + 0.012),
                (px, yc - hh, pz + 0.012),
            ])
            fog_cav_secs.append([
                (px, yc - hh * 0.70, pz - 0.008),
                (px, yc + hh * 0.70, pz - 0.008),
                (px, yc + hh * 0.70, pz + 0.015),
                (px, yc - hh * 0.70, pz + 0.015),
            ])
        frm_raw = loft(fog_frm_secs, caps=True)
        cav_raw = loft(fog_cav_secs, caps=True)
        if sx < 0:
            frm_raw = (frm_raw[0], [f[::-1] for f in frm_raw[1]])
            cav_raw = (cav_raw[0], [f[::-1] for f in cav_raw[1]])
        b.add(hs_bevel(frm_raw, 0.008, 2), "plastic_black")
        b.add(cav_raw, "#0b0d12", flat=True)
        # Curved horizontal louver ribs & honeycomb mesh following bumper wrap tangent
        for u_rib in (0.18, 0.40):
            px_r = sx * (hw * (0.42 + 0.42 * u_rib))
            pz_r = _iveco_z_arc(px_r) + 0.013
            yc_r = h0 + 0.096 + 0.024 * (u_rib ** 1.35)
            yaw_r = atan2(-0.144 * px_r / (hw * hw), 1.0)
            for hy in (-0.016, 0.0, 0.016):
                b.add(box(0.092, 0.007, 0.012), "steel_dark", M(px_r, yc_r + hy, pz_r, 0.0, yaw_r, sx * 0.10), flat=True)
            for d_off in (-0.022, 0.0, 0.022):
                b.add(box(0.007, 0.056, 0.010), "steel_dark", M(px_r + sx * d_off, yc_r, pz_r, 0.0, yaw_r, 0.45), flat=True)
                b.add(box(0.007, 0.056, 0.010), "steel_dark", M(px_r + sx * d_off, yc_r, pz_r, 0.0, yaw_r, -0.45), flat=True)
        # Flush round chrome fog-lamp bezel & recessed glass lens angled cleanly along corner tangent
        u_lamp = 0.72
        px_l = sx * (hw * (0.42 + 0.42 * u_lamp))
        pz_l = _iveco_z_arc(px_l) + 0.011
        yc_l = h0 + 0.096 + 0.024 * (u_lamp ** 1.35)
        yaw_l = atan2(-0.144 * px_l / (hw * hw), 1.0)
        b.add(cyl(0.036, 0.038, 0.018, 14), "chrome", M(px_l, yc_l, pz_l, pi / 2, yaw_l, 0.0))
        b.add(cyl(0.028, 0.030, 0.020, 14), "glass_lamp", M(px_l, yc_l, pz_l + 0.002, pi / 2, yaw_l, 0.0))
    b.add(box(0.54, 0.116, 0.016), "plastic_black", M(0, h0 + 0.176, z_front + 0.026), flat=True)
    B.plate("F", (0.0, h0 + 0.176, z_front + 0.038), rot=(0.0, 0.0, 0.0), size=(0.52, 0.100))
    # Lower radiator grille right above curved fog bumper: beveled housing + dark cavity + horizontal honeycomb mesh slats
    def _iveco_nose_z(x_val):
        u_x = min(1.0, abs(x_val) / max(0.2, hw * 0.72))
        return z_front + 0.004 - 0.022 * (u_x ** 2.2)

    lgr_y0, lgr_y1 = h0 + 0.244, h0 + 0.362
    lgr_yc = 0.5 * (lgr_y0 + lgr_y1)
    lgr_h = lgr_y1 - lgr_y0
    lgr_hw = Wd_body * 0.27
    lgr_frm_secs, lgr_cav_secs = [], []
    for k in range(5):
        px = -lgr_hw + 2.0 * lgr_hw * k / 4.0
        pz = _iveco_nose_z(px)
        lgr_frm_secs.append([
            (px, lgr_y0, pz - 0.016), (px, lgr_y1, pz - 0.016),
            (px, lgr_y1 - 0.004, pz + 0.014), (px, lgr_y0 + 0.004, pz + 0.014),
        ])
        if 0 < k < 4:
            cx = -(lgr_hw * 0.92) + 2.0 * (lgr_hw * 0.92) * (k - 1) / 2.0
            cz = _iveco_nose_z(cx)
            lgr_cav_secs.append([
                (cx, lgr_y0 + 0.012, cz - 0.004), (cx, lgr_y1 - 0.012, cz - 0.004),
                (cx, lgr_y1 - 0.012, cz + 0.015), (cx, lgr_y0 + 0.012, cz + 0.015),
            ])
    b.add(hs_bevel(loft(lgr_frm_secs, caps=True), 0.005, 2), "plastic_black")
    b.add(loft(lgr_cav_secs, caps=True), "#080a0e", flat=True)
    # 4 crisp horizontal honeycomb mesh slats following front nose curvature + diagonal honeycomb cells
    for ks in range(4):
        sy = lgr_y0 + 0.022 + ks * ((lgr_h - 0.044) / 3.0)
        slat_secs = []
        for k in range(5):
            px = -(lgr_hw * 0.90) + 2.0 * (lgr_hw * 0.90) * k / 4.0
            pz = _iveco_nose_z(px) + 0.016
            slat_secs.append([
                (px, sy - 0.0040, pz - 0.006), (px, sy + 0.0040, pz - 0.006),
                (px, sy + 0.0032, pz + 0.005), (px, sy - 0.0032, pz + 0.005),
            ])
        b.add(loft(slat_secs, caps=True), "steel" if ks in (1, 2) else "steel_dark", flat=True)
    n_hc = 14
    hc_span = lgr_hw * 1.72
    for kh in range(n_hc):
        hx = -hc_span * 0.5 + (kh + 0.5) * (hc_span / n_hc)
        hz = _iveco_nose_z(hx) + 0.016
        hyaw = atan2(-0.048 * hx / max(0.04, hw * hw * 0.52), 1.0)
        for ang_hc in (0.68, -0.68):
            b.add(box(0.0065, lgr_h - 0.014, 0.008), "steel_dark", M(hx, lgr_yc, hz, 0.0, hyaw, ang_hc), flat=True)
    # Contoured upper radiator grille flush on front nose (`z_front`) + 3 crisp chrome bars + cowl plenum fairing
    gr_tilt = -0.04
    gr_y, gr_z = h0 + 0.460, z_front - 0.004
    b.add(hs_bevel(box(Wd_body * 0.48, 0.145, 0.030), 0.008, 2), "steel_dark", M(0, gr_y, gr_z, gr_tilt))
    b.add(box(Wd_body * 0.44, 0.118, 0.018), "grille_cavity", M(0, gr_y, gr_z + 0.010, gr_tilt), flat=True)
    for k in range(3):
        b.add(box(Wd_body * 0.42, 0.015, 0.016), "chrome", M(0, gr_y - 0.038 + k * 0.038, gr_z + 0.015 - k * 0.001, gr_tilt), flat=True)
    # Smooth cowl scuttle fairing bridging rear hood edge seamlessly into curved windshield base inside A-pillars
    b.add(hs_subd(loft([
        _iveco_nose_sec(Wd_body * 0.86, y_belt - 0.02, y_belt + 0.032, z_ws_bot + 0.09, 0.12, 0.008),
        _iveco_nose_sec(Wd_body * 0.84, y_belt - 0.01, y_belt + 0.040, z_ws_bot - 0.01, 0.10, 0.006),
    ]), 1, 0.008), "plastic_black")
    for sx in (1, -1):
        _add_heavy_projector_headlamp(b, g, sx, sx * (hw * 0.69), h0 + 0.40, z_front - 0.18,
                                      w=0.26, h=0.105, d=0.050, rot_x=-0.24, rot_y=sx * 0.22)
        b.add(box(0.08, 0.075, 0.035), "lens_amber", M(sx * (hw * 0.84), h0 + 0.40, z_front - 0.23, -0.16, sx * 0.30), flat=True)
        b.add(hs_bevel(box(0.095, 0.42, 0.045), 0.010, 2), "plastic_black", M(sx * (hw - 0.14), h0 + 0.54, z_rear + 0.005))
        b.add(hs_bevel(box(0.060, 0.19, 0.026), 0.005, 2), "lens_red", M(sx * (hw - 0.14), h0 + 0.63, z_rear - 0.012))
        b.add(box(0.060, 0.085, 0.024), "lens_amber", M(sx * (hw - 0.14), h0 + 0.48, z_rear - 0.012), flat=True)
        b.add(box(0.060, 0.070, 0.024), "glass_lamp", M(sx * (hw - 0.14), h0 + 0.39, z_rear - 0.012), flat=True)

    # Rear lower bumper + rear corner pillars + smoothly tapered curved A-pillars bridging cowl into roof cantrail
    b.add(hs_bevel(box(Wd_body * 0.96, 0.20, 0.12), 0.022, 2), "plastic_black", M(0, h0 + 0.12, z_rear + 0.03))
    for sx in (1, -1):
        b.add(box(0.11, y_roof - h0, 0.14), "paint", M(sx * (hw - 0.055), 0.5 * (h0 + y_roof), z_rear + 0.07), flat=True, tint=1)
        b.add(sweep([
            (sx * (hw - 0.035), y_belt - 0.01, z_ws_bot + 0.02),
            (sx * (hw - 0.048), 0.5 * (y_belt + y_roof), 0.5 * (z_ws_bot + z_ws_top) + 0.01),
            (sx * (hw - 0.068), y_roof + 0.025, z_ws_top),
        ], 0.048, 8), "paint", tint=1)
        b.add(box(0.08, 0.14, z_ws_top - z_rear - 0.04), "paint", M(sx * (hw - 0.04), y_roof + 0.03, 0.5 * (z_ws_top + z_rear)), flat=True, tint=1)
    # Rear upper header above barn doors
    b.add(box(Wd_body - 0.12, 0.12, 0.12), "paint", M(0, y_roof + 0.02, z_rear + 0.06), flat=True, tint=1)

    # Side glass + DLO mullions (leaving driver door_fl & passenger door_f apertures clear!)
    win_h = y_roof - y_belt - 0.04
    win_yc = 0.5 * (y_belt + y_roof)
    g.add(box(0.020, win_h, (z_cab_b - 0.04) - (z_rear + 0.14)), "glass", M(hw - 0.025, win_yc, 0.5 * (z_cab_b + z_rear + 0.10)))
    g.add(box(0.020, win_h, (df_z0 - 0.02) - (z_rear + 0.14)), "glass", M(-(hw - 0.025), win_yc, 0.5 * (df_z0 + z_rear + 0.12)))
    # Fixed right-side front passenger cab window + sloped A-pillar quarter glass
    b.add(box(0.042, win_h + 0.06, 0.06), "plastic_black", M(-(hw - 0.020), win_yc, df_z1 + 0.02), flat=True)
    b.add(box(0.042, win_h + 0.06, 0.05), "plastic_black", M(-(hw - 0.020), win_yc, z_ws_top - 0.02), flat=True)
    if z_ws_top > df_z1 + 0.04:
        g.add(box(0.020, win_h, z_ws_top - df_z1), "glass", M(-(hw - 0.025), win_yc, 0.5 * (df_z1 + z_ws_top)))
    q_pts_r = [
        (-(hw - 0.033), y_belt + 0.01, z_ws_top - 0.02),
        (-(hw - 0.015), y_belt + 0.01, z_ws_top - 0.02),
        (-(hw - 0.015), y_belt + 0.01, z_ws_bot - 0.03),
        (-(hw - 0.033), y_belt + 0.01, z_ws_bot - 0.03),
    ]
    q_top_r = [
        (-(hw - 0.033), y_roof - 0.03, z_ws_top - 0.02),
        (-(hw - 0.015), y_roof - 0.03, z_ws_top - 0.02),
        (-(hw - 0.020), y_roof - 0.03, z_ws_top + 0.03),
        (-(hw - 0.038), y_roof - 0.03, z_ws_top + 0.03),
    ]
    g.add(loft([q_pts_r, q_top_r]), "glass")
    b.add(box(0.045, 0.042, z_ws_bot - df_z1), "plastic_black", M(-(hw - 0.022), y_belt + 0.01, 0.5 * (df_z1 + z_ws_bot)), flat=True)
    for mz in (-2.20, -1.25, -0.35, 0.32):
        b.add(hs_bevel(box(0.042, win_h + 0.04, 0.078), 0.008, 2), "plastic_black", M(hw - 0.014, win_yc, mz))
        if not (df_z0 - 0.06 <= mz <= df_z1 + 0.06):
            b.add(hs_bevel(box(0.042, win_h + 0.04, 0.078), 0.008, 2), "plastic_black", M(-(hw - 0.014), win_yc, mz))

    # Glass-covered side LED route destination marquee behind sliding passenger door
    _add_led_marquee_box(b, g, (-(hw - 0.018), y_belt + 0.12, df_z0 - 0.40), (0.44, 0.12, 0.030), side_x=-1, route_blocks=3)

    # Raked curved front windshield + articulated pantograph wipers + glass-covered front LED route marquee
    ws_grid = [[(wx, y_belt + 0.02, z_ws_bot + 0.01 - 0.02 * wx * wx), (wx * 0.94, y_roof - 0.02, z_ws_top + 0.01 - 0.02 * wx * wx)]
               for wx in (-hw + 0.07, -hw * 0.3, hw * 0.3, hw - 0.07)]
    g.add(solid_loft(ws_grid, 0.016), "glass")
    _add_dual_wipers(b, Wd_body, y_belt + 0.02, z_ws_bot + 0.01, y_roof - 0.02, z_ws_top + 0.01, blade_len=0.46, is_bus=True, glass_curve=0.020)
    _add_led_marquee_box(b, g, (0.0, y_roof - 0.135, z_ws_top + 0.070), (Wd_body * 0.56, 0.145, 0.048), rot_x=-0.30, side_x=0, route_blocks=3)

    # Rounded sculpted roof shell + sleek low-profile AC pod (top = H) with recessed slatted flank & top louvers
    roof_secs = [
        rsec(Wd_body * 0.90, y_roof, y_roof_cap - 0.06, z_rear, 0.16),
        rsec(Wd_body * 0.96, y_roof, y_roof_cap, z_rear + 0.35, 0.18),
        rsec(Wd_body * 0.96, y_roof, y_roof_cap + 0.02, 0.0, 0.18),
        rsec(Wd_body * 0.94, y_roof, y_roof_cap, z_ws_top + 0.05, 0.18),
        rsec(Wd_body * 0.86, y_roof, y_roof_cap - 0.08, z_ws_top + 0.18, 0.14),
    ]
    b.add(hs_subd(loft(roof_secs), 1, 0.012), "paint", tint=1)
    pod_h = H - y_roof_cap
    b.add(hs_subd(loft([
        rsec(Wd_body * 0.44, y_roof_cap - 0.02, y_roof_cap + pod_h * 0.55, -1.65, 0.08),
        rsec(Wd_body * 0.54, y_roof_cap - 0.02, H, -1.25, 0.10),
        rsec(Wd_body * 0.54, y_roof_cap - 0.02, H, 0.35, 0.10),
        rsec(Wd_body * 0.44, y_roof_cap - 0.02, y_roof_cap + pod_h * 0.55, 0.75, 0.08),
    ]), 1, 0.010), "#eef0f4")
    for kz in (-0.95, -0.45, 0.05):
        _add_hvac_grille_fan(b, 0.0, H, kz, r_fan=0.17)
    for sx in (1, -1):
        _add_ac_pod_side_louvers(b, sx * (Wd_body * 0.268), sx, y_roof_cap + pod_h * 0.52, (-0.95, -0.45, 0.05), pod_h * 0.62, 0.32)
        _add_ac_pod_top_louvers(b, sx * (Wd_body * 0.18), H, -0.45, Wd_body * 0.12, 0.78, n_slats=6)
    _add_roof_hatch(b, y_roof_cap + 0.015, -2.30, w=0.58, l=0.50, mat="#eef0f4", tint=0)
    _add_twin_chrome_air_horns(b, Wd_body * 0.25, y_roof_cap - 0.01, z_ws_top - 0.16, scale=0.82, dual_tone=False)
    # Side orange marker lamps along lower Iveco skirt + front fender amber repeater markers
    for sx in (1, -1):
        _add_side_marker_lamp(b, sx, sx * (hw * 0.995), 1.02, zf - 0.06, w=0.074, h=0.032)
        for mz in (-2.45, -1.10, 0.15):
            if not (sx < 0 and df_z0 - 0.10 <= mz <= df_z1 + 0.10) and abs(mz - zf) > ar + 0.08 and abs(mz - zr) > ar + 0.08:
                _add_side_marker_lamp(b, sx, sx * hw, h0 + 0.16, mz)
    # Exterior emergency door release trim button beside passenger sliding door
    _add_bus_emerg_door_button(b, -hw, y_belt - 0.14, df_z0 - 0.075)

    # Openable left driver cab door (`door_fl`) + sloped A-pillar quarter glass + tucked mirrors
    dh_len = (z_ws_bot - 0.02) - z_cab_b
    dh_zc = 0.5 * (z_ws_bot - 0.02 + z_cab_b)
    dh_lo = y_belt - (h0 + 0.06)
    dh_yc = (h0 + 0.06) + dh_lo * 0.5
    dl = B.add_hinged_door("door_fl", hinge_pos=(hw - 0.02, dh_yc, z_ws_bot - 0.02), open_axis="y", open_angle=-1.05)
    dlp = dl.part()
    dlp.add(hs_bevel(box(0.052, dh_lo, dh_len), 0.009, 2), "paint", M(hw - 0.02, dh_yc, dh_zc), tint=1)
    dlp.add(box(0.020, dh_lo * 0.80, dh_len * 0.84), "plastic_black", M(hw - 0.048, dh_yc, dh_zc), flat=True)
    dlp.add(box(0.022, 0.028, 0.13), "plastic_black", M(hw + 0.01, y_belt - 0.12, z_cab_b + 0.14), flat=True)
    dlp.add(box(0.034, win_h, 0.042), "plastic_black", M(hw - 0.025, win_yc, z_cab_b + 0.021), flat=True)
    dlp.add(box(0.034, win_h, 0.036), "plastic_black", M(hw - 0.025, win_yc, z_ws_top - 0.02), flat=True)
    dlp.add(box(0.034, 0.042, z_ws_top - z_cab_b + 0.04), "plastic_black", M(hw - 0.025, y_roof - 0.03, 0.5 * (z_cab_b + z_ws_top)), flat=True)
    dlp.add(sweep([(hw - 0.025, y_belt + 0.01, z_ws_bot - 0.03), (hw - 0.025, y_roof - 0.03, z_ws_top - 0.01)], 0.020, 6), "plastic_black")
    dlp.add(box(0.036, 0.038, dh_len), "plastic_black", M(hw - 0.024, y_belt + 0.01, dh_zc), flat=True)
    dl_g = dl.glass()
    dl_g.add(box(0.016, win_h - 0.04, max(0.28, z_ws_top - z_cab_b - 0.04)), "glass", M(hw - 0.025, win_yc, 0.5 * (z_cab_b + z_ws_top)))
    q_pts_l = [
        (hw - 0.017, y_belt + 0.01, z_ws_top - 0.02),
        (hw - 0.033, y_belt + 0.01, z_ws_top - 0.02),
        (hw - 0.033, y_belt + 0.01, z_ws_bot - 0.03),
        (hw - 0.017, y_belt + 0.01, z_ws_bot - 0.03),
    ]
    q_top_l = [
        (hw - 0.017, y_roof - 0.03, z_ws_top - 0.02),
        (hw - 0.033, y_roof - 0.03, z_ws_top - 0.02),
        (hw - 0.038, y_roof - 0.03, z_ws_top + 0.02),
        (hw - 0.022, y_roof - 0.03, z_ws_top + 0.02),
    ]
    dl_g.add(loft([q_pts_l, q_top_l]), "glass")
    mx = Wd * 0.5 - 0.026
    # Driver door (+X) and curb-side A-pillar (-X): dual-arm bow brackets + main mirror + lower convex spotter pod
    for asset, sx in ((dlp, 1), (b, -1)):
        for py, pz in ((y_belt + 0.03, z_ws_bot - 0.08), (y_belt + 0.31, z_ws_bot - 0.12)):
            asset.add(box(0.022, 0.034, 0.038), "plastic_black", M(sx * (hw - 0.012), py, pz), flat=True)
        asset.add(sweep([
            (sx * (hw - 0.01), y_belt + 0.31, z_ws_bot - 0.12),
            (sx * (hw + 0.035), y_belt + 0.33, z_ws_bot - 0.04),
            (sx * mx, y_belt + 0.30, z_ws_bot + 0.01),
        ], 0.010, 6), "steel_dark")
        asset.add(sweep([
            (sx * (hw - 0.01), y_belt + 0.23, z_ws_bot - 0.10),
            (sx * (hw + 0.028), y_belt + 0.24, z_ws_bot - 0.03),
            (sx * mx, y_belt + 0.24, z_ws_bot + 0.01),
        ], 0.0085, 6), "steel_dark")
        asset.add(sweep([
            (sx * (hw - 0.01), y_belt + 0.03, z_ws_bot - 0.08),
            (sx * (hw + 0.030), y_belt + 0.05, z_ws_bot - 0.02),
            (sx * mx, y_belt + 0.08, z_ws_bot + 0.01),
        ], 0.010, 6), "steel_dark")
        asset.add(hs_bevel(box(0.048, 0.18, 0.092), 0.010, 2), "grille_gloss", M(sx * mx, y_belt + 0.21, z_ws_bot + 0.01))
        asset.add(box(0.038, 0.15, 0.012), "mirror_glass", M(sx * mx, y_belt + 0.21, z_ws_bot - 0.036), flat=True)
        _add_convex_mirror_pod(asset, sx, (sx * mx, y_belt + 0.06, z_ws_bot + 0.01), size=(0.048, 0.082, 0.084), rot_x=0.22)

    # Openable right-side passenger sliding door (`door_f`) + enclosed stepwell + yellow handrails
    _add_bus_stepwell(b, hw, h0, y_floor, df_z0, df_z1, depth=0.34)
    _add_bus_door(B, "door_f", -(hw - 0.022), h0 + 0.05, y_roof - 0.04, df_z0, df_z1, tinted=True, slide_z=-0.84)

    # Openable glassed rear barn doors (`trunk_l` / `trunk_r`) filling full rear aperture
    b_hw = hw - 0.10
    bd_h = y_roof - 0.04 - y_floor
    bd_ymid = 0.5 * (y_floor + y_roof - 0.04)
    for name, sx, ang in (("trunk_l", 1, -1.85), ("trunk_r", -1, 1.85)):
        th = B.add_trunk(name, hinge_pos=(sx * b_hw, bd_ymid, z_rear + 0.04), open_axis="y", open_angle=ang, kind="barn")
        tp = th.part()
        dw = b_hw - 0.015
        xc = sx * (b_hw * 0.5)
        tp.add(hs_bevel(box(dw, y_belt - y_floor, 0.048), 0.006, 2), "paint", M(xc, 0.5 * (y_floor + y_belt), z_rear + 0.04), tint=1)
        tp.add(box(0.06, win_h + 0.02, 0.045), "paint", M(sx * (b_hw - 0.03), win_yc, z_rear + 0.04), flat=True, tint=1)
        tp.add(box(0.05, win_h + 0.02, 0.045), "paint", M(sx * 0.03, win_yc, z_rear + 0.04), flat=True, tint=1)
        tp.add(box(dw, 0.06, 0.045), "paint", M(xc, y_roof - 0.06, z_rear + 0.04), flat=True, tint=1)
        th.glass().add(box(dw - 0.10, win_h - 0.08, 0.018), "glass", M(xc, win_yc, z_rear + 0.04))
    B.plate("R", (-b_hw * 0.45, h0 + 0.32, z_rear - 0.015), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

    # Hollow interior + retracted cockpit dashboard strictly behind windshield (`imax_z < z_ws_bot - 0.08`)
    intr.add(box(Wd_body - 0.14, 0.05, L - 0.85), "carpet", M(0, y_floor - 0.02, -0.20), flat=True)
    sx_d = Wd_body * 0.25
    seat_y = y_floor + CAR["seat_h"]
    seat_z = z_ws_bot - 0.72
    wc = CAR["wheel_c"]
    intr.add(hs_bevel(box(0.46, 0.10, 0.44), 0.02, 2), "vinyl", M(sx_d, seat_y - 0.05, seat_z - 0.04))
    intr.add(hs_bevel(box(0.44, 0.58, 0.09), 0.02, 2), "vinyl", M(sx_d, seat_y + 0.27, seat_z - 0.26, -0.12))
    # Dashboard bounded inside [seat_z + 0.36 .. z_ws_bot - 0.10]
    dash_z0 = seat_z + wc[2] + 0.04
    dash_z1 = z_ws_bot - 0.10
    intr.add(hs_bevel(box(Wd_body * 0.84, 0.38, max(0.22, dash_z1 - dash_z0)), 0.02, 2), "plastic_black",
             M(0, y_floor + 0.32, 0.5 * (dash_z0 + dash_z1)))
    B.anchors["seat"] = (sx_d, seat_y, seat_z)
    _add_steering_wheel(B, (sx_d + wc[0], seat_y + wc[1], seat_z + wc[2]), tilt=-0.56, r=0.18)

    # 2+1 / 2+2 passenger rows behind cockpit
    row_zs = [0.20, -0.70, -1.60, -2.45]
    row_x = Wd_body * 0.25
    for rz in row_zs:
        for sx in (1, -1):
            intr.add(box(0.68, 0.10, 0.40), "#265a8c", M(sx * row_x, seat_y - 0.05, rz), flat=True)
            intr.add(box(0.66, 0.52, 0.08), "#265a8c", M(sx * row_x, seat_y + 0.24, rz - 0.19, -0.10), flat=True)
    B.anchors["seat2"] = (-row_x, seat_y, row_zs[0])
    B.anchors["seat3"] = (row_x, seat_y, row_zs[min(1, len(row_zs) - 1)])
    B.anchors["seat4"] = (-row_x, seat_y, row_zs[min(2, len(row_zs) - 1)])
    _add_bus_overhead_interior(intr, hw, L, y_floor, y_roof, row_zs, is_ev=False, is_coach=False, is_mobihome=False)


def _build_bus(B, sp):
    """Build all 10 City Buses, Electric VinBuses & High-Deck Coaches (plus Iveco Daily dispatch)."""
    vid = sp["id"]
    st = sp.get("style", {})
    if st.get("nose_cab") or vid == "van_iveco_daily":
        _build_iveco_van(B, sp)
        return

    L, Wd, H = sp["dims_m"]
    wb = sp["wheelbase_m"]
    rw = sp["wheel_r"]
    doors = tuple(st.get("doors") or ())
    is_ev = bool(st.get("ev") or st.get("v_drl"))
    is_coach = bool(st.get("coach"))
    is_mobihome = "mobihome" in vid
    has_ac = bool(st.get("ac_pod") or is_coach)

    # Body shell width slightly narrower than mirror-to-mirror spec width Wd so rabbit-ear mirrors stay within Wd!
    Wd_body = Wd - 0.18
    hw = Wd_body * 0.5

    h0 = max(0.28, rw * 0.62)
    ar = rw + 0.095
    zf = L * 0.5 - max(0.90, 0.21 * L)
    zr = zf - wb

    y_floor = max(2 * rw + 0.08, h0 + 0.72) if is_coach else h0 + 0.38
    y_belt = y_floor + (0.42 if is_mobihome else 0.62 if is_coach else 0.54)
    y_roof_cap = H - (0.20 if has_ac else 0.08)
    y_roof = y_roof_cap - 0.20

    bus_rim = "alloy_silver" if (is_coach or is_ev) else "alu"
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (hw - 0.14), rw, zf), rw, 0.29, steer=True, style="heavy", rim=bus_rim, side=sx)
        B.wheel("wheel_r" + nm, (sx * (hw - 0.22), rw, zr), rw, 0.29, style="heavy", rim=bus_rim, dual=True, side=sx)

    b = B.part("body", ground=True)
    g = B.part("glass")
    intr = B.part("interior")

    z_front = L * 0.5 - 0.03
    z_rear = -L * 0.5 + 0.03

    # Undercarriage pan + wheelhouse wells + flush arch eyebrow lips
    b.add(box(Wd_body * 0.86, 0.07, L * 0.92), "steel_dark", M(0, h0 + 0.035, 0), flat=True)
    for wz in (zf, zr):
        _arch_well(b, Wd_body, rw, wz, ar, h0, depth=0.36)
        for sx in (1, -1):
            arch_pts = [(sx * (hw + 0.004), max(h0 + 0.015, rw + sin(a) * ar), wz + cos(a) * ar)
                        for a in [0.15 + (pi - 0.30) * k / 8 for k in range(9)]]
            b.add(sweep(arch_pts, 0.026, 6), "plastic_black")

    # Door apertures on right side (-X)
    door_specs = []
    if "door_f" in doors:
        dw = 0.82 if L < 7.0 else 0.94
        if z_front - (zf + ar) >= dw + 0.32:
            dzc = 0.5 * ((zf + ar + 0.08) + (z_front - 0.22))
        else:
            dzc = zf - ar - 0.08 - dw * 0.5
        door_specs.append(("door_f", dzc - dw * 0.5, dzc + dw * 0.5))
    if "door_m" in doors:
        dw_m = 1.08
        dzc_m = max(zr + ar + 0.20 + dw_m * 0.5, min(zf - ar - 0.20 - dw_m * 0.5, 0.05))
        door_specs.append(("door_m", dzc_m - dw_m * 0.5, dzc_m + dw_m * 0.5))

    # Openable underfloor luggage bays on Mobihome coach (`luggage_l` / `luggage_r`) between axles
    lug_z0 = zr + ar + 0.22
    lug_z1 = zf - ar - 0.22
    lug_y0 = h0 + 0.06
    lug_y1 = y_floor - 0.06
    if is_mobihome and (lug_z1 - lug_z0) > 1.8:
        holes_l = [(zr - ar, zr + ar, ar, rw), (lug_z0, lug_z1, 0.0, 0.0), (zf - ar, zf + ar, ar, rw)]
        holes_r = list(holes_l) + [(z0, z1, 0.0, 0.0) for _, z0, z1 in door_specs]
        # Hollow recessed underfloor luggage bay cavity + suitcases inside
        b.add(box(Wd_body - 0.18, 0.04, lug_z1 - lug_z0), "steel_dark", M(0, lug_y0, 0.5 * (lug_z0 + lug_z1)), flat=True)
        b.add(box(0.06, lug_y1 - lug_y0, lug_z1 - lug_z0), "steel_dark", M(0, 0.5 * (lug_y0 + lug_y1), 0.5 * (lug_z0 + lug_z1)), flat=True)
        for kz in range(2):
            lz0 = lug_z0 + kz * (lug_z1 - lug_z0) * 0.5 + 0.04
            lz1 = lug_z0 + (kz + 1) * (lug_z1 - lug_z0) * 0.5 - 0.04
            b.add(box(Wd_body - 0.24, lug_y1 - lug_y0, 0.04), "steel_dark", M(0, 0.5 * (lug_y0 + lug_y1), lz0), flat=True)
            b.add(box(Wd_body - 0.24, lug_y1 - lug_y0, 0.04), "steel_dark", M(0, 0.5 * (lug_y0 + lug_y1), lz1), flat=True)
        for dname, sx, ang, lbl in (("luggage_l", 1, 1.45, "Cốp hành lý trái"), ("luggage_r", -1, -1.45, "Cốp hành lý phải")):
            lh = B.pivot(dname, pos=(sx * hw, lug_y1, 0.5 * (lug_z0 + lug_z1)),
                         extras={"joint": "special", "label": lbl, "openAxis": "z", "openAngle": ang})
            lp = lh.part()
            for kz in range(2):
                lz0 = lug_z0 + kz * (lug_z1 - lug_z0) * 0.5 + 0.02
                lz1 = lug_z0 + (kz + 1) * (lug_z1 - lug_z0) * 0.5 - 0.02
                lzc = 0.5 * (lz0 + lz1)
                lp.add(hs_bevel(box(0.045, lug_y1 - lug_y0 - 0.02, lz1 - lz0), 0.008, 2), "paint",
                       M(sx * (hw - 0.022), 0.5 * (lug_y0 + lug_y1), lzc), tint=1)
                _add_side_t_handle_latch(lp, sx, sx * hw, lug_y0 + 0.12, lzc, w_bar=0.104)
    else:
        holes_l = [(zr - ar, zr + ar, ar, rw), (zf - ar, zf + ar, ar, rw)]
        holes_r = list(holes_l) + [(z0, z1, 0.0, 0.0) for _, z0, z1 in door_specs]
        if is_coach:
            y_m_sk = h0 + (y_belt - h0) * 0.30
            y_lat = min(y_m_sk - 0.02, h0 + 0.24)
            x_lat = hw - 0.045 * max(0.0, 1.0 - (y_lat - h0) / max(0.05, y_m_sk - h0))
            t_sk = atan2(0.045, max(0.05, y_m_sk - h0))
            bay_span = zf - zr - 2 * ar - 0.70
            for sx in (1, -1):
                for kz in range(3):
                    lz = zr + ar + 0.35 + kz * bay_span / 2.0
                    if lz < zf - ar - 0.25:
                        b.add(box(0.015, 0.015, 0.90), "steel_dark", M(sx * (hw + 0.002), h0 + 0.52, lz), flat=True)
                        _add_side_t_handle_latch(b, sx, sx * x_lat, y_lat, lz, w_bar=0.094, tilt_z=-sx * t_sk)
                for ks in range(2):
                    sz_seam = zr + ar + 0.35 + (ks + 0.5) * bay_span / 2.0
                    if sz_seam < zf - ar - 0.25:
                        b.add(box(0.014, max(0.28, (y_floor - h0) - 0.14), 0.014), "plastic_black",
                              M(sx * (hw - 0.016), 0.5 * (h0 + y_floor), sz_seam, 0.0, 0.0, -sx * t_sk * 0.5), flat=True)

    # Sculpted body side skirts with curved arch cutouts, gentle rocker taper, and orange side marker lamps
    _add_side_wall_segments(b, 1, hw, h0, y_belt, z_rear + 0.16, z_front - 0.18, holes_l, taper_bot=0.045)
    _add_side_wall_segments(b, -1, -hw, h0, y_belt, z_rear + 0.16, z_front - 0.18, holes_r, taper_bot=0.045)
    n_mk = max(4, int(round(L / 2.2)))
    for sx in (1, -1):
        for km in range(n_mk):
            mz = z_rear + 0.45 + km * (L - 0.96) / max(1, n_mk - 1)
            if abs(mz - zr) <= ar + 0.12 or abs(mz - zf) <= ar + 0.12:
                continue
            if sx < 0 and any(z0 - 0.12 <= mz <= z1 + 0.12 for _, z0, z1 in door_specs):
                continue
            if is_mobihome and (lug_z0 - 0.08 <= mz <= lug_z1 + 0.08):
                continue
            _add_side_marker_lamp(b, sx, sx * (hw - 0.004), h0 + 0.16, mz)

    # Enclosed recessed boarding stepwells with safety yellow grab bars + double-leaf pneumatic plug-sliding doors
    y_door_top = y_roof - 0.04
    for dname, z0, z1 in door_specs:
        _add_bus_stepwell(b, hw, h0, y_floor, z0, z1, depth=0.38)
        _add_bus_door(B, dname, -(hw - 0.022), h0 + 0.05, y_door_top, z0, z1, tinted=not is_ev)
        _add_bus_emerg_door_button(b, -hw, y_belt - 0.14, z0 - 0.075)

    # Sculpted rounded front & rear nose shells (curved corner radii `c=0.22`)
    b.add(hs_subd(loft([
        rsec(Wd_body * 0.90, h0 + 0.06, y_belt + 0.01, z_front, 0.20),
        rsec(Wd_body, h0, y_belt + 0.02, z_front - 0.20, 0.20),
    ]), 1, 0.012), "paint", tint=1)
    b.add(hs_subd(loft([
        rsec(Wd_body * 0.92, h0 + 0.08, y_belt + 0.01, z_rear, 0.20),
        rsec(Wd_body, h0, y_belt + 0.02, z_rear + 0.20, 0.20),
    ]), 1, 0.012), "paint", tint=1)

    z_ws_bot = z_front - 0.04
    z_ws_top = z_front - (0.34 if is_coach else 0.26)

    # Curved A/D pillars + cantrail + continuous black DLO side window surround (`bus_vinbus_thaco_6view_v2`)
    for sx in (1, -1):
        b.add(sweep([(sx * (hw - 0.07), y_belt, z_ws_bot - 0.05), (sx * (hw - 0.11), y_roof + 0.03, z_ws_top)], 0.055, 6), "paint", tint=1)
        b.add(hs_bevel(box(0.11, y_roof - y_belt + 0.04, 0.22), 0.018, 2), "paint", M(sx * (hw - 0.06), 0.5 * (y_belt + y_roof), z_rear + 0.12), tint=1)
        b.add(box(0.09, 0.12, z_ws_top - z_rear - 0.08), "paint", M(sx * (hw - 0.06), y_roof + 0.03, 0.5 * (z_ws_top + z_rear)), flat=True, tint=1)

    # Flush dark DLO window border, beveled dark pill mullions & upper transom rails
    win_h = y_roof - y_belt - 0.04
    win_yc = 0.5 * (y_belt + y_roof)
    z_pan_0 = z_rear + 0.18
    z_pan_1 = z_ws_top - 0.04
    pan_len = z_pan_1 - z_pan_0
    pan_zc = 0.5 * (z_pan_0 + z_pan_1)
    y_transom = y_belt + 0.5 * win_h if is_mobihome else (y_roof - win_h * 0.27)

    # Left (+X) continuous panoramic window strip + dark DLO framing + horizontal transom + pill mullions
    g.add(box(0.020, win_h, pan_len), "glass", M(hw - 0.028, win_yc, pan_zc))
    b.add(box(0.028, 0.055, pan_len + 0.04), "plastic_black", M(hw - 0.020, y_belt + 0.026, pan_zc), flat=True)
    b.add(box(0.028, 0.055, pan_len + 0.04), "plastic_black", M(hw - 0.020, y_roof - 0.026, pan_zc), flat=True)
    b.add(box(0.032, 0.038, pan_len), "plastic_black", M(hw - 0.017, y_transom, pan_zc), flat=True)
    # Rear quarter black glass-wrap masks + rear-side engine cooling louvers
    for sx in (1, -1):
        b.add(box(0.044, win_h + 0.05, 0.18), "plastic_black", M(sx * (hw - 0.022), win_yc, z_rear + 0.13), flat=True)
        for kl in range(5):
            ly = h0 + 0.30 + kl * 0.065
            b.add(box(0.016, 0.022, 0.52), "steel_dark", M(sx * (hw - 0.002), ly, z_rear + 0.52), flat=True)

    n_bays = max(4, int(round(L / 1.55)))
    for k in range(1, n_bays):
        mz = z_rear + 0.22 + k * ((z_ws_top - z_rear - 0.36) / n_bays)
        b.add(hs_bevel(box(0.038, win_h + 0.05, 0.088), 0.010, 2), "plastic_black", M(hw - 0.016, win_yc, mz))
        if not any(z0 - 0.06 <= mz <= z1 + 0.06 for _, z0, z1 in door_specs):
            b.add(hs_bevel(box(0.038, win_h + 0.05, 0.088), 0.010, 2), "plastic_black", M(-(hw - 0.016), win_yc, mz))

    # Right (-X) window segments, door-jamb vertical frames, DLO rails & transom bars bridged cleanly into pillars
    for _, z0, z1 in door_specs:
        for z_jp in (z0 - 0.018, z1 + 0.018):
            b.add(hs_bevel(box(0.042, win_h + 0.06, 0.048), 0.008, 2), "plastic_black", M(-(hw - 0.018), win_yc, z_jp))
    cur_z = z_rear + 0.14
    for _, z0, z1 in sorted(door_specs, key=lambda d: d[1]):
        if z0 > cur_z + 0.08:
            sl = z0 - cur_z + 0.02
            sc = 0.5 * (cur_z + z0)
            g.add(box(0.020, win_h, z0 - cur_z), "glass", M(-(hw - 0.028), win_yc, sc))
            b.add(box(0.028, 0.055, sl), "plastic_black", M(-(hw - 0.020), y_belt + 0.026, sc), flat=True)
            b.add(box(0.028, 0.055, sl), "plastic_black", M(-(hw - 0.020), y_roof - 0.026, sc), flat=True)
            b.add(box(0.032, 0.038, sl), "plastic_black", M(-(hw - 0.017), y_transom, sc), flat=True)
        cur_z = max(cur_z, z1)
    if z_ws_top - 0.04 > cur_z + 0.08:
        seg_l = (z_ws_top - 0.01) - cur_z + 0.02
        seg_c = 0.5 * (cur_z + z_ws_top - 0.01)
        g.add(box(0.020, win_h, (z_ws_top - 0.04) - cur_z), "glass", M(-(hw - 0.028), win_yc, 0.5 * (cur_z + z_ws_top - 0.04)))
        b.add(box(0.028, 0.055, seg_l), "plastic_black", M(-(hw - 0.020), y_belt + 0.026, seg_c), flat=True)
        b.add(box(0.028, 0.055, seg_l), "plastic_black", M(-(hw - 0.020), y_roof - 0.026, seg_c), flat=True)
        b.add(box(0.032, 0.038, seg_l), "plastic_black", M(-(hw - 0.017), y_transom, seg_c), flat=True)
    # Glass-covered illuminated side LED route destination marquee placed cleanly inside open curb-side window bay
    if door_specs:
        df_z0, df_z1 = door_specs[0][1], door_specs[0][2]
        cand_z = None
        if z_ws_top - 0.20 > df_z1 + 0.64:
            cand_z = df_z1 + 0.42
        else:
            z_cand = df_z0 - 0.44
            if z_cand > zr + ar + 0.25 and not any(z0 - 0.34 <= z_cand <= z1 + 0.34 for _, z0, z1 in door_specs):
                cand_z = z_cand
        if cand_z is not None:
            _add_led_marquee_box(b, g, (-(hw - 0.018), y_belt + 0.125, cand_z), (0.56 if L >= 8.0 else 0.44, 0.135, 0.032), side_x=-1, route_blocks=4)

    # Front windshield: 2-tier panoramic sleeper windshield on Mobihome vs curved panoramic on all other buses
    if is_mobihome:
        y_split_lo = y_belt + 0.78
        y_split_hi = y_belt + 1.00
        z_split = 0.5 * (z_ws_bot + z_ws_top)
        # Lower driver windshield + middle painted brow divider + upper panoramic sleeper windshield
        ws_lo = [[(wx, y_belt + 0.02, z_ws_bot + 0.01 - 0.018 * wx * wx),
                  (wx * 0.97, y_split_lo, z_split + 0.01 - 0.018 * wx * wx)]
                 for wx in (-hw + 0.08, -hw * 0.3, hw * 0.3, hw - 0.08)]
        ws_hi = [[(wx * 0.97, y_split_hi, z_split - 0.01 - 0.018 * wx * wx),
                  (wx * 0.93, y_roof - 0.02, z_ws_top + 0.01 - 0.018 * wx * wx)]
                 for wx in (-hw + 0.08, -hw * 0.3, hw * 0.3, hw - 0.08)]
        g.add(solid_loft(ws_lo, 0.018), "glass")
        g.add(solid_loft(ws_hi, 0.018), "glass")
        b.add(hs_bevel(box(Wd_body * 0.92, y_split_hi - y_split_lo + 0.02, 0.14), 0.02, 2), "paint",
              M(0, 0.5 * (y_split_lo + y_split_hi), z_split - 0.03), tint=1)
        # Sleeper-bus mid-level side sash accent dividing lower & upper scenic windows
        for sx in (1, -1):
            b.add(box(0.036, 0.055, pan_len), "paint", M(sx * (hw - 0.015), y_transom, pan_zc), flat=True, tint=1)
    else:
        ws_grid = [[(wx, y_belt + 0.02, z_ws_bot + 0.01 - 0.018 * wx * wx),
                    (wx * 0.94, y_roof - 0.02, z_ws_top + 0.01 - 0.018 * wx * wx)]
                   for wx in (-hw + 0.08, -hw * 0.3, hw * 0.3, hw - 0.08)]
        g.add(solid_loft(ws_grid, 0.018), "glass")

    # Rear glass window (with black DLO surround)
    b.add(box(Wd_body * 0.86, win_h - 0.02, 0.030), "plastic_black", M(0, win_yc + 0.02, z_rear + 0.04), flat=True)
    g.add(box(Wd_body * 0.78, win_h - 0.10, 0.022), "glass", M(0, win_yc + 0.02, z_rear + 0.02))

    # Sculpted aerodynamic rounded roof shell with gently sloped front & rear brow (`c = 0.22`)
    roof_secs = [
        rsec(Wd_body * 0.86, y_roof, y_roof_cap - 0.10, z_rear, 0.18),
        rsec(Wd_body * 0.94, y_roof, y_roof_cap, z_rear + 0.45, 0.22),
        rsec(Wd_body * 0.95, y_roof, y_roof_cap + 0.02, 0.0, 0.22),
        rsec(Wd_body * 0.94, y_roof, y_roof_cap, z_ws_top - 0.25, 0.22),
        rsec(Wd_body * 0.84, y_roof, y_roof_cap - 0.12, z_ws_top + 0.10, 0.18),
    ]
    b.add(hs_subd(loft(roof_secs), 1, 0.014), "paint", tint=1)

    if is_ev:
        # VinBus (bus_vinbus_thaco_6view_v2): cyan roof swoosh + diagonal silver/cyan lower skirt waves hugging taper_bot cleanly
        z_f_in = zf - ar - 0.14
        z_r_in = zr + ar + 0.14
        z_mid_hi = min(z_f_in - 0.18, 0.65 if "door_m" in doors else 0.10)
        z_mid_lo = max(z_r_in + 0.18, -0.56 if "door_m" in doors else -0.10)
        y_m_eb = h0 + 0.30 * (y_belt - h0)
        def _eb_wall_x(yy):
            if yy >= y_m_eb:
                return hw + 0.005
            t_w = max(0.0, min(1.0, (yy - h0) / max(0.05, y_m_eb - h0)))
            return (hw - 0.045 * (1.0 - t_w)) + 0.005
        y_st0, y_st1 = h0 + 0.10, y_belt - 0.06
        for sx in (1, -1):
            b.add(hs_bevel(box(0.022, 0.036, L * 0.54), 0.007, 2), "#00a89c",
                  M(sx * (hw - 0.028), y_roof + 0.016, -L * 0.08))
            pts_sil, pts_teal = [], []
            for k_s in range(5):
                t_s = k_s / 4.0
                yy_s = y_st0 + (y_st1 - y_st0) * t_s
                xw_s = sx * _eb_wall_x(yy_s)
                pts_sil.append((xw_s, yy_s, z_f_in + (z_mid_hi - z_f_in) * t_s))
                pts_teal.append((xw_s, yy_s, z_r_in + (z_mid_lo - z_r_in) * t_s))
            b.add(sweep(pts_sil, 0.011, 6), "#d8dfe6")
            b.add(sweep(pts_teal, 0.011, 6), "#00a89c")
    else:
        for sx in (1, -1):
            _add_side_wall_segments(b, sx, hw + 0.003, y_belt - 0.22, y_belt - 0.10, z_rear + 0.20, z_front - 0.22,
                                    holes_r if sx < 0 else holes_l, mat="#f2f0e8", tint=0, thick=0.014)

    # Streamlined sloped aerodynamic rooftop AC / battery pod (top = H) with detailed HVAC grille fans & emergency hatches
    if has_ac:
        pod_h = H - y_roof_cap
        pod_l = min(L * 0.44, 3.6)
        pod_zc = -L * 0.04
        ac_secs = [
            rsec(Wd_body * 0.48, y_roof_cap - 0.02, y_roof_cap + pod_h * 0.45, pod_zc - pod_l * 0.52, 0.10),
            rsec(Wd_body * 0.60, y_roof_cap - 0.02, H, pod_zc - pod_l * 0.34, 0.12),
            rsec(Wd_body * 0.60, y_roof_cap - 0.02, H, pod_zc + pod_l * 0.34, 0.12),
            rsec(Wd_body * 0.48, y_roof_cap - 0.02, y_roof_cap + pod_h * 0.45, pod_zc + pod_l * 0.52, 0.10),
        ]
        b.add(hs_subd(loft(ac_secs), 1, 0.012), "paint" if is_ev else "#dcdfe4", tint=1 if is_ev else 0)
        for k in range(3):
            _add_hvac_grille_fan(b, 0.0, H, pod_zc - 0.58 + k * 0.58, r_fan=0.20)
        # Recessed slatted HVAC condenser intake louver vents along pod flanks & top evaporator bays
        z_louvs = [pod_zc - pod_l * 0.24 + kl * (pod_l * 0.16) for kl in range(4)]
        for sx in (1, -1):
            _add_ac_pod_side_louvers(b, sx * (Wd_body * 0.296), sx, y_roof_cap + pod_h * 0.50, z_louvs, pod_h * 0.48, 0.32)
            _add_ac_pod_top_louvers(b, sx * (Wd_body * 0.195), H, pod_zc, Wd_body * 0.13, pod_l * 0.42, n_slats=7)
        if pod_l >= 2.2:
            for sz_t in (-1, 1):
                _add_ac_pod_top_louvers(b, 0.0, H, pod_zc + sz_t * pod_l * 0.32, Wd_body * 0.34, 0.34, n_slats=4)
        # Roof emergency escape hatches ahead and behind the AC pod
        hz_f = min(z_ws_top - 0.72, pod_zc + pod_l * 0.52 + 0.52)
        if hz_f > pod_zc + pod_l * 0.52 + 0.32 and hz_f < z_ws_top - 0.38:
            _add_roof_hatch(b, y_roof_cap + 0.016, hz_f, w=0.68, l=0.58, mat="paint" if is_ev else "#eef0f3", tint=1 if is_ev else 0)
        hz_r = max(z_rear + 0.85, pod_zc - pod_l * 0.52 - 0.52)
        if hz_r < pod_zc - pod_l * 0.52 - 0.32 and hz_r > z_rear + 0.42:
            _add_roof_hatch(b, y_roof_cap + 0.016, hz_r, w=0.68, l=0.58, mat="paint" if is_ev else "#eef0f3", tint=1 if is_ev else 0)
    else:
        _add_roof_hatch(b, y_roof_cap + 0.016, 0.45, w=0.68, l=0.58, mat="paint", tint=1)
        _add_roof_hatch(b, y_roof_cap + 0.016, -1.65, w=0.68, l=0.58, mat="paint", tint=1)

    _add_twin_chrome_air_horns(b, Wd_body * 0.27, y_roof_cap + 0.014, z_ws_top - 0.44, scale=1.0 if L >= 8.0 else 0.85, dual_tone=is_coach)
    _brand_bus_fascia(b, g, vid, st, Wd_body, h0, y_belt, y_roof, H, z_front, z_rear, z_ws_bot=z_ws_bot, z_ws_top=z_ws_top, is_double_tier=is_mobihome)
    B.plate("F", (0.0, h0 + 0.12, z_front + 0.048), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))
    B.plate("R", (0.0, h0 + 0.15, z_rear - 0.048), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

    # Full hollow interior: floor, cockpit, driver seat, 2x2 passenger rows / visible double-deck sleeper bunks
    intr.add(box(Wd_body - 0.14, 0.055, L - 0.40), "carpet", M(0, y_floor - 0.025, 0), flat=True)
    sx_d = Wd_body * 0.28
    seat_y = y_floor + CAR["seat_h"]
    seat_z = z_front - 1.15
    intr.add(hs_bevel(box(0.48, 0.11, 0.46), 0.02, 2), "vinyl", M(sx_d, seat_y - 0.05, seat_z - 0.04))
    intr.add(hs_bevel(box(0.46, 0.62, 0.10), 0.02, 2), "vinyl", M(sx_d, seat_y + 0.28, seat_z - 0.28, -0.12))
    wc = CAR["wheel_c"]
    intr.add(hs_bevel(box(Wd_body * 0.84, 0.44, 0.36), 0.02, 2), "plastic_black", M(0, y_floor + 0.36, seat_z + wc[2] + 0.30))
    intr.add(box(0.76, 0.86, 0.04), "steel_dark", M(sx_d - 0.05, y_floor + 0.45, seat_z - 0.44), flat=True)
    B.anchors["seat"] = (sx_d, seat_y, seat_z)
    _add_steering_wheel(B, (sx_d + wc[0], seat_y + wc[1], seat_z + wc[2]), tilt=-0.62, r=0.20)

    row_z0 = min(seat_z - 1.20, zf - ar - 0.28) if not is_coach else (seat_z - 1.35)
    row_z1 = (zr + ar + 0.28) if not is_coach else (z_rear + 0.85)
    if row_z0 - row_z1 < 1.2:
        row_z0 = seat_z - 1.10
        row_z1 = z_rear + 0.95
    n_rows = max(4 if is_mobihome else 3, int((row_z0 - row_z1) / (1.08 if is_mobihome else 0.92)))
    row_col = "#7a2c2c" if is_coach else "#265a8c"
    row_x = Wd_body * (0.31 if is_mobihome else 0.25)
    row_y = y_floor + CAR["seat_h"]
    row_zs = [row_z0 - k * (row_z0 - row_z1) / max(1, n_rows - 1) for k in range(n_rows)]
    if is_mobihome:
        # Visible double-deck sleeper bunks aligned with lower & upper scenic windows!
        y_lo_pan = y_belt + 0.12
        y_hi_pan = y_transom + 0.14
        for rz in row_zs:
            for bx in (-row_x, 0.0, row_x):
                bunk_w = 0.56 if bx != 0.0 else 0.50
                for y_pan in (y_lo_pan, y_hi_pan):
                    # Dark burgundy frame + cream leather sleeper mattress + reclined backrest + pillow
                    intr.add(box(bunk_w + 0.04, 0.055, 0.64), "#5b1e24", M(bx, y_pan - 0.025, rz), flat=True)
                    intr.add(hs_bevel(box(bunk_w, 0.065, 0.58), 0.015, 2), "leather_cream", M(bx, y_pan + 0.03, rz + 0.02))
                    intr.add(hs_bevel(box(bunk_w, 0.44, 0.075), 0.015, 2), "leather_cream", M(bx, y_pan + 0.24, rz - 0.30, -0.42))
                    intr.add(hs_bevel(box(bunk_w * 0.68, 0.11, 0.075), 0.016, 2), "#f2ece0", M(bx, y_pan + 0.40, rz - 0.36, -0.42))
                # Upper-deck chrome safety guardrail along bunk side
                intr.add(cyl(0.012, 0.012, 0.54, 6), "chrome", M(bx + (0.28 if bx <= 0 else -0.28), y_hi_pan + 0.14, rz, pi / 2, 0, 0))
            # Vertical stainless bunk stanchion posts visible through scenic windows
            for sx in (1, -1):
                intr.add(cyl(0.014, 0.014, y_hi_pan - y_floor + 0.32, 6), "chrome", M(sx * 0.42, 0.5 * (y_floor + y_hi_pan) + 0.10, rz + 0.24))
    else:
        for rz in row_zs:
            for sx in (1, -1):
                intr.add(box(0.72, 0.11, 0.42), row_col, M(sx * row_x, row_y - 0.05, rz), flat=True)
                intr.add(box(0.70, 0.56, 0.09), row_col, M(sx * row_x, row_y + 0.25, rz - 0.20, -0.10), flat=True)
    _add_bus_overhead_interior(intr, hw, L, y_floor, y_roof, row_zs, is_ev=is_ev, is_coach=is_coach, is_mobihome=is_mobihome)

    B.anchors["seat2"] = (-row_x, row_y, row_zs[0])
    B.anchors["seat3"] = (row_x, row_y, row_zs[min(1, len(row_zs) - 1)])
    B.anchors["seat4"] = (-row_x, row_y, row_zs[min(2, len(row_zs) - 1)])


def _add_leaf_spring_pack(b, x, y_axle, y_rail_bot, z_axle, half_span=0.46, n_leaves=5, inverted=False, rail_x=None):
    """Build a multi-leaf steel spring pack with arched stacked blades, frame hangers, and axle U-bolts."""
    # Arch endpoints connect to chassis hanger brackets; center saddles onto axle housing
    y_hanger = y_rail_bot - 0.03
    y_center = (y_axle + 0.22) if inverted else (y_axle + 0.06)
    y_end = (y_axle + 0.06) if inverted else y_hanger
    n_seg = 6
    leaf_h = 0.016
    for li in range(n_leaves):
        frac = 1.0 - li * (0.58 / max(1, n_leaves))
        hs = half_span * frac
        dy_off = li * leaf_h * (-1.0 if inverted else 1.0)
        pts = []
        for k in range(n_seg + 1):
            u = -1.0 + 2.0 * k / n_seg
            yy = y_center + (y_end - y_center) * (u * u) + dy_off
            pts.append((x, yy, z_axle + u * hs))
        secs = []
        for px, py, pz in pts:
            secs.append([
                (px - 0.032, py - leaf_h * 0.45, pz),
                (px + 0.032, py - leaf_h * 0.45, pz),
                (px + 0.032, py + leaf_h * 0.45, pz),
                (px - 0.032, py + leaf_h * 0.45, pz),
            ])
        b.add(loft(secs, caps=True), "steel_dark", flat=True)
    # Front/rear frame hanger brackets & shackle pins (or tandem axle saddle pads when inverted)
    for sz in (-1, 1):
        hz = z_axle + sz * half_span
        if inverted:
            b.add(box(0.088, 0.065, 0.14), "steel", M(x, y_axle + 0.04, hz), flat=True)
        else:
            hh = max(0.06, (y_rail_bot + 0.06) - (y_end - 0.02))
            b.add(box(0.080, hh, 0.085), "steel_dark", M(x, 0.5 * (y_rail_bot + 0.06 + y_end - 0.02), hz), flat=True)
            b.add(cyl(0.018, 0.018, 0.10, 8), "galv", M(x, y_end, hz, 0, 0, pi / 2))
            if rail_x is not None and abs(abs(x) - rail_x) > 0.04:
                sx_sign = 1.0 if x >= 0 else -1.0
                bx = sx_sign * 0.5 * (abs(x) + rail_x)
                b.add(box(abs(rail_x - abs(x)) + 0.06, 0.055, 0.075), "steel_dark", M(bx, y_rail_bot, hz), flat=True)
    # Center U-bolt clamping saddle & vertical galvanized U-bolt legs (or central tandem trunnion bracket)
    if inverted:
        th_h = max(0.08, (y_rail_bot + 0.05) - (y_center - 0.06))
        b.add(box(0.11, th_h, 0.20), "steel_dark", M(x, 0.5 * (y_rail_bot + 0.05 + y_center - 0.06), z_axle), flat=True)
        b.add(cyl(0.048, 0.048, 0.16, 10), "steel", M(x, y_center - 0.02, z_axle, 0, 0, pi / 2))
    else:
        b.add(box(0.095, 0.036, 0.14), "galv", M(x, y_center + n_leaves * leaf_h + 0.01, z_axle), flat=True)
        for dz in (-0.045, 0.045):
            b.add(cyl(0.010, 0.010, n_leaves * leaf_h + 0.09, 6), "galv", M(x, y_center + 0.5 * n_leaves * leaf_h, z_axle + dz))


def _add_air_suspension_bellows(b, x, y_bot, y_top, z_pos, r_b=0.105):
    """Build a double-convoluted rubber air-suspension bellows with steel girdle ring and alu end-plates."""
    h = max(0.10, y_top - y_bot)
    yc = 0.5 * (y_bot + y_top)
    hh = h * 0.5
    prof = [
        (0.0, -hh), (r_b * 0.86, -hh), (r_b * 1.02, -hh * 0.62), (r_b * 0.78, -hh * 0.08),
        (r_b * 0.78, hh * 0.08), (r_b * 1.02, hh * 0.62), (r_b * 0.86, hh), (0.0, hh),
    ]
    b.add(lathe(prof, 14), "rubber", M(x, yc, z_pos))
    b.add(cyl(r_b * 0.82, r_b * 0.82, h * 0.12, 12), "steel", M(x, yc, z_pos))
    b.add(cyl(r_b * 0.92, r_b * 0.92, 0.022, 12), "alu", M(x, y_top - 0.008, z_pos))
    b.add(cyl(r_b * 0.86, r_b * 0.86, 0.026, 12), "alu", M(x, y_bot + 0.010, z_pos))


def _add_slung_spare_tire_cradle(b, r_w, w_w, x_c, y_c, z_c, rim="alu"):
    """Build a detailed spare tire slung horizontally inside a welded underbody steel carrier cradle."""
    sp_sub = Asset("_spare_sub", b.pack, ground=False, pbr=True)
    wheel_styled(sp_sub, r_w, w_w, style="heavy", rim=rim, side=1, seg=16, concave=False, valve=True)
    V_s, F_s = xf((sp_sub.V, sp_sub.F), M(x_c, y_c, z_c, 0, 0, -pi / 2))
    o = len(b.V)
    b.V.extend(V_s); b.UV.extend([None] * len(V_s)); b.FL.extend([0.0] * len(V_s)); b.NN.extend([None] * len(V_s))
    for fi, f in enumerate(F_s):
        b.F.append(tuple(idx + o for idx in f))
        b.fc.append(sp_sub.fc[fi]); b.ft.append(sp_sub.ft[fi]); b.ff.append(sp_sub.ff[fi])
        b.fuv.append(None); b.fmat.append(None); b.flamp.append(0)
    # Welded underbody steel cradle channels, retaining cross-straps, and vertical J-bolt hangers
    y_bot = y_c - w_w * 0.5 - 0.016
    y_top = y_c + w_w * 0.5 + 0.14
    for sx in (1, -1):
        b.add(box(0.044, 0.032, r_w * 2.16), "steel_dark", M(x_c + sx * r_w * 0.42, y_bot, z_c), flat=True)
        b.add(box(r_w * 1.96, 0.028, 0.048), "steel_dark", M(x_c, y_bot - 0.012, z_c + sx * r_w * 0.40), flat=True)
        for sz in (1, -1):
            b.add(cyl(0.011, 0.011, y_top - y_bot, 6), "galv", M(x_c + sx * r_w * 0.88, 0.5 * (y_bot + y_top), z_c + sz * r_w * 0.40))
    b.add(box(r_w * 0.72, 0.036, 0.11), "alu", M(x_c, y_bot - 0.014, z_c), flat=True)


def _perforated_step_plate(w_x, h_y, len_z, nx=2, nz=4):
    """Build a solid stamped aluminum step plate with real punched rectangular perforations (`nx * nz` slots)."""
    hx0, hx1 = -w_x * 0.5, w_x * 0.5
    hz0, hz1 = -len_z * 0.5, len_z * 0.5
    hy = h_y * 0.5
    mx = w_x * 0.14
    rx = w_x * 0.14
    slot_w = max(0.010, (w_x - 2.0 * mx - max(0, nx - 1) * rx) / max(1, nx))
    mz = len_z * 0.09
    rz = len_z * 0.075
    slot_l = max(0.014, (len_z - 2.0 * mz - max(0, nz - 1) * rz) / max(1, nz))

    xs = [hx0, hx0 + mx]
    for i in range(nx):
        xs.append(xs[-1] + slot_w)
        xs.append(xs[-1] + (mx if i == nx - 1 else rx))
    xs[-1] = hx1

    zs = [hz0, hz0 + mz]
    for j in range(nz):
        zs.append(zs[-1] + slot_l)
        zs.append(zs[-1] + (mz if j == nz - 1 else rz))
    zs[-1] = hz1

    nx_c, nz_c = len(xs) - 1, len(zs) - 1
    stride = nz_c + 1
    n_grid = (nx_c + 1) * stride
    V = [(xs[ix], -hy, zs[iz]) for ix in range(nx_c + 1) for iz in range(nz_c + 1)]
    V += [(xs[ix], hy, zs[iz]) for ix in range(nx_c + 1) for iz in range(nz_c + 1)]

    def is_solid(ix, iz):
        if ix < 0 or ix >= nx_c or iz < 0 or iz >= nz_c:
            return False
        return not (ix % 2 == 1 and iz % 2 == 1)

    F = []
    for ix in range(nx_c):
        for iz in range(nz_c):
            if not is_solid(ix, iz):
                continue
            b00 = ix * stride + iz
            b10 = (ix + 1) * stride + iz
            b11 = (ix + 1) * stride + iz + 1
            b01 = ix * stride + iz + 1
            t00, t10, t11, t01 = n_grid + b00, n_grid + b10, n_grid + b11, n_grid + b01
            F.append((t00, t01, t11, t10))
            F.append((b00, b10, b11, b01))
            if not is_solid(ix - 1, iz):
                F.append((b00, b01, t01, t00))
            if not is_solid(ix + 1, iz):
                F.append((b11, b10, t10, t11))
            if not is_solid(ix, iz - 1):
                F.append((b10, b00, t00, t10))
            if not is_solid(ix, iz + 1):
                F.append((b01, b11, t11, t01))
    return _recalc_outward((V, F))


def _add_serrated_boarding_steps(b, sx, cab_hw, y_cab_floor, z_cab_b, zf, ar_f, z_ws_bot):
    """Build multi-tier recessed perforated cab entry steps with punched tread plates & lower suspended stirrup."""
    z_max = min(z_ws_bot - 0.16, zf - ar_f * 0.88)
    z_min = z_cab_b + 0.15
    step_l = min(0.38, max(0.24, z_max - z_min))
    step_z = 0.5 * (z_min + z_max)
    x_step = sx * (cab_hw - 0.015)
    y_tiers = [y_cab_floor - 0.17]
    if y_cab_floor >= 0.84:
        y_tiers.append(y_cab_floor - 0.36)
    y_top_well = y_cab_floor - 0.02
    y_bot_well = y_tiers[-1] - 0.02
    # Deep recessed dark stepwell backing + beveled side pocket cheek plates + top cab sill liner
    b.add(box(0.028, y_top_well - y_bot_well + 0.02, step_l + 0.04), "#111317",
          M(sx * (cab_hw - 0.072), 0.5 * (y_top_well + y_bot_well), step_z), flat=True)
    b.add(box(0.11, 0.022, step_l + 0.04), "plastic_black",
          M(sx * (cab_hw - 0.024), y_top_well + 0.008, step_z), flat=True)
    for sz in (-1, 1):
        b.add(box(0.115, y_top_well - y_bot_well + 0.025, 0.022), "steel_dark",
              M(sx * (cab_hw - 0.022), 0.5 * (y_top_well + y_bot_well), step_z + sz * (step_l * 0.5 + 0.01)), flat=True)
    # Perforated stamped aluminum tread plates with punched holes & outer C-channel grip lip
    plate_mesh = _perforated_step_plate(0.116, 0.013, step_l * 0.90, nx=2, nz=4)
    for yt in y_tiers:
        b.add(plate_mesh, "alu", M(x_step, yt, step_z), flat=True)
        b.add(box(0.018, 0.024, step_l * 0.92), "alu", M(sx * (cab_hw + 0.036), yt + 0.003, step_z), flat=True)
        for sz in (-1, 1):
            b.add(box(0.122, 0.024, 0.016), "steel_dark", M(x_step, yt + 0.002, step_z + sz * step_l * 0.46), flat=True)
            b.add(cyl(0.006, 0.006, 0.022, 6), "galv", M(sx * (cab_hw + 0.036), yt + 0.003, step_z + sz * step_l * 0.46, 0, 0, pi / 2))
        for kz in range(5):
            rz = step_z - step_l * 0.36 + kz * (step_l * 0.72 / 4.0)
            b.add(box(0.092, 0.006, 0.010), "galv", M(x_step, yt + 0.009, rz), flat=True)
    if y_cab_floor >= 1.00:
        # Heavy-cab 3rd lower flexible-suspended perforated entry stirrup step below cab sill
        y_low = y_cab_floor - 0.55
        low_plate = _perforated_step_plate(0.108, 0.013, step_l * 0.84, nx=2, nz=4)
        b.add(low_plate, "alu", M(x_step + sx * 0.004, y_low, step_z), flat=True)
        b.add(box(0.018, 0.024, step_l * 0.86), "alu", M(sx * (cab_hw + 0.040), y_low + 0.003, step_z), flat=True)
        for sz in (-1, 1):
            hz = step_z + sz * step_l * 0.39
            b.add(box(0.014, 0.21, 0.034), "rubber", M(x_step + sx * 0.002, 0.5 * (y_tiers[-1] + y_low), hz), flat=True)
            b.add(box(0.022, 0.034, 0.042), "steel_dark", M(x_step + sx * 0.002, y_low + 0.012, hz), flat=True)
            b.add(cyl(0.006, 0.006, 0.026, 6), "galv", M(x_step + sx * 0.002, y_low + 0.012, hz, 0, 0, pi / 2))


def _add_diesel_fuel_tank(b, rail_x, tank_x, y_tank, tank_z, tank_len, tank_w, tank_h):
    """Build strapped ribbed aluminum D-section diesel tank with rubber-lined straps, J-brackets & locking cap."""
    hl = tank_len * 0.5
    c_r = min(0.070, tank_h * 0.24)

    def _d_ring(w_r, h_r, z_r, x_c, y_c, c_rad):
        return [(px + x_c, py, pz) for px, py, pz in rsec(w_r, y_c - h_r * 0.5, y_c + h_r * 0.5, z_r, c=c_rad)]

    body_secs = [
        _d_ring(tank_w * 0.88, tank_h * 0.88, tank_z - hl, tank_x, y_tank, c_r * 0.85),
        _d_ring(tank_w, tank_h, tank_z - hl + 0.022, tank_x, y_tank, c_r),
        _d_ring(tank_w, tank_h, tank_z + hl - 0.022, tank_x, y_tank, c_r),
        _d_ring(tank_w * 0.88, tank_h * 0.88, tank_z + hl, tank_x, y_tank, c_r * 0.85),
    ]
    b.add(_recalc_outward(loft(body_secs, caps=True)), "alu")
    for sz in (-1, 1):
        b.add(cyl(tank_h * 0.34, tank_h * 0.34, 0.014, 12), "chrome_dark", M(tank_x, y_tank, tank_z + sz * (hl - 0.004), pi / 2))
    b.add(cyl(0.014, 0.014, 0.018, 6), "brass", M(tank_x, y_tank - tank_h * 0.5 - 0.006, tank_z - hl * 0.55))

    # Circumferential pressed stiffening ribs along aluminum shell (interleaved cleanly with straps)
    rib_fracs = (-0.42, -0.14, 0.14, 0.42) if tank_len >= 0.85 else (-0.40, 0.0, 0.40)
    for rf in rib_fracs:
        rz = tank_z + rf * tank_len
        rib_secs = [
            _d_ring(tank_w + 0.014, tank_h + 0.014, rz - 0.010, tank_x, y_tank, c_r + 0.004),
            _d_ring(tank_w + 0.014, tank_h + 0.014, rz + 0.010, tank_x, y_tank, c_r + 0.004),
        ]
        b.add(_recalc_outward(loft(rib_secs, caps=True)), "alu")

    # Heavy chassis hanger J-brackets, rubber chafe pads, steel mounting straps & bottom T-bolt tensioners
    strap_fracs = (-0.29, 0.29)
    arm_w = max(0.06, tank_x - rail_x)
    for sf in strap_fracs:
        sz = tank_z + sf * tank_len
        pad_secs = [
            _d_ring(tank_w + 0.014, tank_h + 0.014, sz - 0.023, tank_x, y_tank, c_r + 0.004),
            _d_ring(tank_w + 0.014, tank_h + 0.014, sz + 0.023, tank_x, y_tank, c_r + 0.004),
        ]
        strap_secs = [
            _d_ring(tank_w + 0.026, tank_h + 0.026, sz - 0.015, tank_x, y_tank, c_r + 0.008),
            _d_ring(tank_w + 0.026, tank_h + 0.026, sz + 0.015, tank_x, y_tank, c_r + 0.008),
        ]
        b.add(_recalc_outward(loft(pad_secs, caps=True)), "rubber", flat=True)
        b.add(_recalc_outward(loft(strap_secs, caps=True)), "steel_dark", flat=True)
        b.add(box(arm_w, 0.036, 0.044), "steel_dark", M(0.5 * (rail_x + tank_x), y_tank + tank_h * 0.5 + 0.014, sz), flat=True)
        b.add(box(arm_w * 0.72, 0.034, 0.044), "steel_dark", M(rail_x + arm_w * 0.36, y_tank - tank_h * 0.5 - 0.012, sz), flat=True)
        b.add(box(0.032, tank_h + 0.056, 0.044), "steel_dark", M(rail_x + 0.045, y_tank, sz), flat=True)
        for by_bolt in (y_tank + 0.07, y_tank - 0.07):
            b.add(cyl(0.009, 0.009, 0.048, 6), "galv", M(rail_x + 0.032, by_bolt, sz, 0, 0, pi / 2))
        b.add(box(0.034, 0.032, 0.038), "steel_dark", M(tank_x + tank_w * 0.14, y_tank - tank_h * 0.5 - 0.014, sz), flat=True)
        b.add(cyl(0.009, 0.009, 0.048, 6), "galv", M(tank_x + tank_w * 0.14, y_tank - tank_h * 0.5 - 0.022, sz))

    # Locking diesel filler neck, knurled locking cap with keyhole turret & fuel-level sender lines
    x_cap = tank_x + tank_w * 0.21
    y_top = y_tank + tank_h * 0.5
    z_cap = tank_z + tank_len * 0.22
    b.add(cyl(0.042, 0.046, 0.024, 12), "alu", M(x_cap, y_top + 0.010, z_cap))
    b.add(cyl(0.049, 0.047, 0.024, 12), "chrome", M(x_cap, y_top + 0.028, z_cap))
    b.add(cyl(0.052, 0.052, 0.010, 12), "chrome_dark", M(x_cap, y_top + 0.022, z_cap))
    b.add(box(0.088, 0.011, 0.020), "chrome", M(x_cap, y_top + 0.042, z_cap), flat=True)
    b.add(cyl(0.016, 0.016, 0.014, 10), "steel_dark", M(x_cap, y_top + 0.046, z_cap))
    b.add(cyl(0.009, 0.009, 0.016, 8), "brass", M(x_cap, y_top + 0.047, z_cap))
    b.add(box(0.004, 0.006, 0.012), "#101216", M(x_cap, y_top + 0.053, z_cap), flat=True)
    b.add(box(0.018, 0.016, 0.014), "galv", M(x_cap + 0.048, y_top + 0.028, z_cap), flat=True)
    z_send = tank_z - tank_len * 0.08
    b.add(cyl(0.030, 0.030, 0.012, 10), "steel_dark", M(tank_x - tank_w * 0.14, y_top + 0.004, z_send))
    for dz_f in (-0.014, 0.014):
        b.add(cyl(0.008, 0.008, 0.018, 6), "brass", M(tank_x - tank_w * 0.14, y_top + 0.014, z_send + dz_f))
        b.add(sweep([
            (tank_x - tank_w * 0.14, y_top + 0.020, z_send + dz_f),
            (tank_x - tank_w * 0.36, y_top + 0.034, z_send + dz_f),
            (rail_x + 0.03, y_top - 0.04, z_send + dz_f),
        ], 0.008, 5), "rubber")


def _add_air_brake_cylinders(b, rail_x, x_air, y_frame, air_z, air_len, r_air=0.100):
    """Build dual stacked domed air-brake receiver cylinders with alu clamp straps, brass drain cocks & hoses."""
    hl = air_len * 0.5
    dome_l = min(0.052, hl * 0.22)
    vessel_prof = [
        (0.0, -hl), (r_air * 0.58, -hl + dome_l * 0.22), (r_air * 0.90, -hl + dome_l * 0.60),
        (r_air, -hl + dome_l), (r_air, hl - dome_l),
        (r_air * 0.90, hl - dome_l * 0.60), (r_air * 0.58, hl - dome_l * 0.22), (0.0, hl),
    ]
    vessel_mesh = _recalc_outward(lathe(vessel_prof, 14))
    ay_offs = (-0.05, -0.26)
    for ay_off in ay_offs:
        yc = y_frame + ay_off
        b.add(vessel_mesh, "steel_dark", M(x_air, yc, air_z, pi / 2))
        for sz in (-1, 1):
            b.add(cyl(r_air + 0.004, r_air + 0.004, 0.016, 14), "alu", M(x_air, yc, air_z + sz * (hl - dome_l * 1.05), pi / 2))
            b.add(cyl(0.018, 0.018, 0.028, 8), "brass", M(x_air, yc, air_z + sz * (hl + 0.010), pi / 2))
        # Bottom condensation drain petcock valve + pull tab
        b.add(cyl(0.011, 0.009, 0.026, 6), "brass", M(x_air, yc - r_air - 0.011, air_z))
        b.add(box(0.008, 0.014, 0.026), "galv", M(x_air, yc - r_air - 0.024, air_z), flat=True)
    # Pneumatic crossover jumper hose between upper/lower receivers + feed line into chassis rail
    b.add(sweep([
        (x_air, y_frame + ay_offs[0], air_z + hl + 0.020),
        (x_air - 0.05, y_frame + 0.5 * (ay_offs[0] + ay_offs[1]), air_z + hl + 0.045),
        (x_air, y_frame + ay_offs[1], air_z + hl + 0.020),
    ], 0.009, 5), "rubber")
    b.add(sweep([
        (x_air, y_frame + ay_offs[0], air_z - hl - 0.016),
        (-rail_x - 0.04, y_frame + ay_offs[0] + 0.04, air_z - hl + 0.06),
    ], 0.009, 5), "rubber")
    # Chassis saddle hanger brackets & contoured alu wrap straps clamping both cylinders
    arm_w = max(0.06, abs(x_air) - rail_x)
    for off_z in (-air_len * 0.27, air_len * 0.27):
        sz = air_z + off_z
        b.add(box(arm_w, 0.36, 0.036), "steel_dark", M(-(rail_x + arm_w * 0.5), y_frame - 0.155, sz), flat=True)
        b.add(cyl(0.009, 0.009, 0.048, 6), "galv", M(-rail_x - 0.032, y_frame - 0.155, sz, 0, 0, pi / 2))
        for ay_off in ay_offs:
            yc = y_frame + ay_off
            b.add(cyl(r_air + 0.009, r_air + 0.009, 0.026, 14), "alu", M(x_air, yc, sz, pi / 2))
            b.add(box(0.024, 0.024, 0.028), "steel_dark", M(x_air - r_air - 0.010, yc, sz), flat=True)
            b.add(cyl(0.006, 0.006, 0.034, 6), "galv", M(x_air - r_air - 0.014, yc, sz))


def _add_battery_box(b, rail_x, x_bat, y_bat, bat_z, bat_w, bat_h, bat_len):
    """Build steel-tray mounted battery box with ribbed body, overhanging lid & twin exterior T-handle draw latches."""
    # Welded lower tray & chassis bracket arms bolted to -rail_x
    arm_w = max(0.06, abs(x_bat) - rail_x)
    b.add(box(bat_w + 0.028, 0.026, bat_len + 0.028), "steel_dark", M(x_bat, y_bat - bat_h * 0.5 - 0.008, bat_z), flat=True)
    for sz in (-1, 1):
        bz = bat_z + sz * (bat_len * 0.34)
        b.add(box(arm_w, 0.034, 0.040), "steel_dark", M(-(rail_x + arm_w * 0.5), y_bat - bat_h * 0.5 - 0.008, bz), flat=True)
        b.add(cyl(0.009, 0.009, 0.044, 6), "galv", M(-rail_x - 0.032, y_bat - bat_h * 0.5 - 0.008, bz, 0, 0, pi / 2))
    # Ribbed housing + overhanging removable top cover lid + warning decal & master disconnect switch
    b.add(hs_bevel(box(bat_w, bat_h, bat_len), 0.014, 2), "plastic_black", M(x_bat, y_bat, bat_z))
    x_out = x_bat - bat_w * 0.5
    for kz in (-1, 0, 1):
        b.add(box(0.012, bat_h * 0.64, 0.022), "#17191d", M(x_out - 0.004, y_bat - 0.012, bat_z + kz * bat_len * 0.24), flat=True)
    y_lid = y_bat + bat_h * 0.5 - 0.012
    b.add(hs_bevel(box(bat_w + 0.024, 0.044, bat_len + 0.024), 0.010, 2), "steel_dark", M(x_bat, y_lid, bat_z))
    b.add(box(0.008, 0.020, bat_len * 0.34), "sign_yellow", M(x_out - 0.012, y_lid, bat_z), flat=True)
    b.add(cyl(0.016, 0.016, 0.024, 8), "sign_red", M(x_out - 0.008, y_bat - 0.03, bat_z + bat_len * 0.44, 0, 0, pi / 2))
    # Twin exterior spring-loaded T-handle draw latches on outboard (-X) face
    for sz in (-1, 1):
        lz = bat_z + sz * (bat_len * 0.31)
        b.add(box(0.014, 0.024, 0.032), "alu", M(x_out - 0.014, y_lid - 0.004, lz), flat=True)
        b.add(box(0.014, 0.048, 0.032), "alu", M(x_out - 0.009, y_bat - 0.010, lz), flat=True)
        b.add(cyl(0.0045, 0.0045, 0.068, 6), "chrome", M(x_out - 0.016, y_bat + 0.036, lz))
        b.add(box(0.016, 0.056, 0.022), "rubber", M(x_out - 0.018, y_bat - 0.018, lz, 0, 0, 0.14), flat=True)
        b.add(box(0.018, 0.018, 0.044), "rubber", M(x_out - 0.022, y_bat - 0.044, lz), flat=True)
        b.add(cyl(0.005, 0.005, 0.038, 6), "chrome", M(x_out - 0.016, y_bat + 0.006, lz, pi / 2))


def _add_hazard_triangle_placard(b, x, y, z, size=0.17, rot_y=0.0):
    """Build a crisp triangular rear reflective hazard placard inside a dark steel bevel frame facing -Z."""
    h = size * 0.866
    ym_b = -h * 0.35
    ym_t = h * 0.65
    hw_b = size * 0.5
    wm = M(x, y, z, 0.0, rot_y, 0.0)
    # Beveled dark steel mounting frame plate + corner fastener rivets
    b.add(hs_bevel(box(size * 1.18, size * 1.06, 0.012), 0.004, 2), "steel_dark", wm @ M(0.0, h * 0.14, -0.002))
    for rx in (-size * 0.48, size * 0.48):
        for ry in (ym_b - size * 0.08, ym_t + size * 0.06):
            b.add(cyl(0.005, 0.005, 0.006, 6), "alu", wm @ M(rx, ry, -0.009, pi / 2))
    for sc, dz0, dz1, mat_k in (
        (1.03, -0.005, -0.012, "steel_dark"),
        (0.92, -0.011, -0.017, "sign_red"),
        (0.56, -0.016, -0.022, "sign_yellow"),
    ):
        V = [
            (-hw_b * sc, ym_b * sc, dz0), (hw_b * sc, ym_b * sc, dz0), (0.0, ym_t * sc, dz0),
            (-hw_b * sc, ym_b * sc, dz1), (hw_b * sc, ym_b * sc, dz1), (0.0, ym_t * sc, dz1),
        ]
        F = [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
        b.add((V, F), mat_k, wm, flat=True)


def _add_truck_led_taillight(b, sx, x, y, z, w=0.34, h=0.115):
    """Build a recessed multi-chamber LED tail-light assembly inside a dark steel bevel housing facing -Z."""
    b.add(hs_bevel(box(w + 0.036, h + 0.032, 0.056), 0.007, 2), "steel_dark", M(x, y, z))
    b.add(box(w, h, 0.018), "grille_gloss", M(x, y, z - 0.022), flat=True)
    # Recessed protective frame lip around chambers (top, bottom, sides, vertical chamber dividers)
    for dy in (-h * 0.5, h * 0.5):
        b.add(box(w + 0.024, 0.014, 0.026), "plastic_black", M(x, y + dy, z - 0.024), flat=True)
    for dx in (-w * 0.5, w * 0.5, -w * 0.04, w * 0.24):
        b.add(box(0.014, h + 0.014, 0.026), "plastic_black", M(x + sx * dx, y, z - 0.024), flat=True)
    # Outboard red twin-bar stop/tail chamber, middle amber indicator chamber, inboard clear reverse chamber
    for dy in (-h * 0.19, h * 0.19):
        b.add(box(w * 0.40, h * 0.30, 0.014), "lens_red", M(x + sx * (w * 0.26), y + dy, z - 0.026), flat=True)
    b.add(box(w * 0.22, h * 0.72, 0.014), "lens_amber", M(x - sx * (w * 0.10), y, z - 0.026), flat=True)
    b.add(box(w * 0.20, h * 0.72, 0.014), "glass_lamp", M(x - sx * (w * 0.36), y, z - 0.026), flat=True)


def _add_ribbed_mudflap(b, x, y_bot, y_top, z, width=0.52, chevron=False):
    """Build a heavy truck rear rubber mudflap with steel clamp bar, molded ribs, and reflective chevron or white strip."""
    h = y_top - y_bot
    yc = 0.5 * (y_bot + y_top)
    b.add(box(width, h, 0.018), "rubber", M(x, yc, z), flat=True)
    # Top steel mounting clamp strap + 3 galvanized bolt heads
    b.add(box(width + 0.016, 0.032, 0.028), "steel_dark", M(x, y_top - 0.014, z), flat=True)
    for bx in (-width * 0.36, 0.0, width * 0.36):
        b.add(cyl(0.008, 0.008, 0.034, 6), "galv", M(x + bx, y_top - 0.014, z, pi / 2))
    # Raised perimeter frame & 7 vertical molded anti-spray ribs proud on both faces
    for rx in (-width * 0.47, width * 0.47):
        b.add(box(0.026, h - 0.03, 0.026), "#15161a", M(x + rx, yc, z), flat=True)
    n_ribs = 7
    rib_span = width * 0.78
    rib_y0 = y_bot + (0.115 if chevron else 0.060)
    rib_y1 = y_top - 0.036
    for kr in range(n_ribs):
        rx = -rib_span * 0.5 + kr * (rib_span / (n_ribs - 1))
        b.add(box(0.020, max(0.08, rib_y1 - rib_y0), 0.030), "#16181c", M(x + rx, 0.5 * (rib_y0 + rib_y1), z), flat=True)
    if chevron:
        # High-visibility symmetric red/white diagonal reflective V-chevron band on lower rear face (-Z)
        yc0, yc1 = y_bot + 0.016, y_bot + 0.102
        span_h = width * 0.43
        b.add(box(width - 0.024, (yc1 - yc0) + 0.016, 0.012), "plastic_black", M(x, 0.5 * (yc0 + yc1), z - 0.009), flat=True)
        z_in, z_out = z - 0.007, z - 0.018
        n_pair = 3
        dx = span_h / n_pair
        sk = dx * 0.58
        for side_c in (-1, 1):
            for k in range(n_pair):
                # Outer-to-inner diagonal stripes slanting upward toward mudflap centerline (`x`)
                x0 = x + side_c * (k * dx)
                x1 = x + side_c * ((k + 1) * dx - 0.004)
                xt0 = x + side_c * max(0.0, k * dx - sk)
                xt1 = x + side_c * max(0.0, (k + 1) * dx - 0.004 - sk)
                if side_c < 0:
                    xa, xb, xta, xtb = x1, x0, xt1, xt0
                else:
                    xa, xb, xta, xtb = x0, x1, xt0, xt1
                if abs(xb - xa) < 0.012:
                    continue
                V_c = [
                    (xa, yc0, z_in), (xb, yc0, z_in), (xtb, yc1, z_in), (xta, yc1, z_in),
                    (xa, yc0, z_out), (xb, yc0, z_out), (xtb, yc1, z_out), (xta, yc1, z_out),
                ]
                F_c = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
                b.add(_recalc_outward((V_c, F_c)), "sign_red" if k % 2 == 0 else "sign_white", flat=True)
    else:
        b.add(box(width - 0.02, 0.034, 0.028), "sign_white", M(x, y_bot + 0.024, z - 0.002), flat=True)


def _add_cab_back_snorkel(b, x_snk, z_cab_b, y_lo, y_top):
    """Add cab-back vertical air-intake snorkel riser, air-filter canister, bracket straps & flared rain-hood."""
    z_snk = z_cab_b - 0.055
    can_y = y_lo + 0.18
    # Lower horizontal air-cleaner canister drum + galvanized retaining bands
    b.add(cyl(0.115, 0.115, 0.34, 12), "steel_dark", M(x_snk - 0.06, can_y, z_snk, 0, 0, pi / 2))
    for bx in (-0.16, 0.04):
        b.add(cyl(0.122, 0.122, 0.022, 12), "galv", M(x_snk + bx, can_y, z_snk, 0, 0, pi / 2))
    # Vertical beveled intake riser duct + cab mounting standoff brackets
    duct_y0 = can_y + 0.06
    duct_y1 = max(duct_y0 + 0.30, y_top - 0.12)
    duct_h = duct_y1 - duct_y0
    duct_yc = 0.5 * (duct_y0 + duct_y1)
    b.add(hs_bevel(box(0.145, duct_h, 0.092), 0.016, 2), "plastic_black", M(x_snk, duct_yc, z_snk))
    for by in (duct_y0 + duct_h * 0.28, duct_y0 + duct_h * 0.72):
        b.add(box(0.165, 0.028, 0.115), "galv", M(x_snk, by, z_snk + 0.015), flat=True)
    # Flared cyclonic rain-hood scoop & recessed slotted intake screen
    b.add(hs_bevel(box(0.195, 0.135, 0.135), 0.018, 2), "plastic_black", M(x_snk, duct_y1 + 0.06, z_snk))
    b.add(box(0.16, 0.085, 0.018), "#101216", M(x_snk, duct_y1 + 0.05, z_snk - 0.062), flat=True)
    for kl in range(3):
        b.add(box(0.14, 0.010, 0.020), "alu", M(x_snk, duct_y1 + 0.024 + kl * 0.026, z_snk - 0.066), flat=True)


def _add_dock_bump_stops(b, box_w, y_c, z_rear_edge, rail_x=None):
    """Build twin heavy molded rubber dock bump-stops with bolted steel brackets flanking rear frames."""
    bx = box_w * 0.44
    for sx in (1, -1):
        px = sx * bx
        b.add(box(0.115, 0.175, 0.048), "steel_dark", M(px, y_c, z_rear_edge + 0.014), flat=True)
        b.add(hs_bevel(box(0.090, 0.145, 0.072), 0.012, 2), "rubber", M(px, y_c, z_rear_edge - 0.020))
        b.add(box(0.094, 0.022, 0.028), "#15161a", M(px, y_c, z_rear_edge - 0.044), flat=True)
        for dy in (-0.068, 0.068):
            b.add(cyl(0.009, 0.009, 0.022, 6), "galv", M(px, y_c + dy, z_rear_edge - 0.002, pi / 2))
        if rail_x is not None and bx - rail_x > 0.06:
            b.add(box(bx - rail_x + 0.08, 0.095, 0.055), "steel_dark",
                  M(sx * 0.5 * (bx + rail_x), y_c, z_rear_edge + 0.028), flat=True)


def _add_rear_plate_lamp_hood(b, x, y_plate_top, z_plate_face):
    """Build compact hooded rear license-plate lamp housings above the rear plate."""
    b.add(box(0.24, 0.020, 0.016), "steel_dark", M(x, y_plate_top + 0.014, z_plate_face + 0.006), flat=True)
    for sx in (-1, 1):
        px = x + sx * 0.082
        b.add(hs_bevel(box(0.066, 0.026, 0.044), 0.006, 2), "plastic_black",
              M(px, y_plate_top + 0.020, z_plate_face - 0.014, -0.18))
        b.add(box(0.048, 0.012, 0.024), "glass_lamp",
              M(px, y_plate_top + 0.009, z_plate_face - 0.018, -0.18), flat=True)


def _add_tractor_suzie_hoses(b, y_frame, z_cab_b, c_z1, cy0):
    """Add raised diamond-plate catwalk deck strip, pogo-stick gantry mast, and coiled suzie hoses behind tractor cab."""
    # Raised diamond-plate catwalk deck strip resting on chassis cross-bearers behind sleeper cab
    cw_z0, cw_z1 = z_cab_b - 0.58, z_cab_b - 0.08
    cw_zc = 0.5 * (cw_z0 + cw_z1)
    cw_l = cw_z1 - cw_z0
    y_deck = y_frame + 0.095
    for bz in (cw_z0 + 0.06, cw_zc, cw_z1 - 0.06):
        b.add(box(1.18, 0.042, 0.052), "steel_dark", M(0.0, y_frame + 0.062, bz), flat=True)
    b.add(box(1.24, 0.022, cw_l), "galv", M(0.0, y_deck, cw_zc), flat=True)
    for sz in (-1, 1):
        b.add(box(1.26, 0.032, 0.024), "steel_dark", M(0.0, y_deck + 0.004, cw_zc + sz * (cw_l * 0.5 - 0.010)), flat=True)
    for sx in (-1, 1):
        b.add(box(0.024, 0.032, cw_l), "steel_dark", M(sx * 0.62, y_deck + 0.004, cw_zc), flat=True)
    # Driver-side (+X) intermediate boarding step onto raised catwalk
    b.add(box(0.18, 0.020, 0.28), "alu", M(0.68, y_frame + 0.025, cw_zc), flat=True)
    # Raised diamond-plate chevron tread cleats across the catwalk deck
    for kx in range(11):
        tx = -0.52 + kx * 0.104
        for kz in range(4):
            tz = cw_z0 + 0.075 + kz * ((cw_l - 0.15) / 3.0)
            b.add(box(0.038, 0.010, 0.012), "alu", M(tx, y_deck + 0.013, tz, 0.0, 0.68 if (kx + kz) % 2 == 0 else -0.68, 0.0), flat=True)
    # Upright steel pogo-stick hose gantry mast + chrome hanger crossbar bolted to catwalk
    mast_z = z_cab_b - 0.24
    mast_y0 = y_deck + 0.01
    mast_y1 = y_frame + 1.20
    b.add(box(0.12, 0.016, 0.12), "steel_dark", M(0.0, mast_y0 + 0.008, mast_z), flat=True)
    b.add(cyl(0.022, 0.026, mast_y1 - mast_y0, 8), "steel_dark", M(0, 0.5 * (mast_y0 + mast_y1), mast_z))
    b.add(box(0.36, 0.026, 0.028), "chrome", M(0, mast_y1, mast_z), flat=True)
    # Glad-hand coupler bracket on trailer front bulkhead
    y_glad = cy0 + 0.16
    z_glad = c_z1 + 0.03
    b.add(box(0.42, 0.075, 0.040), "steel_dark", M(0, y_glad, z_glad - 0.01), flat=True)
    for hx, mat_k, r_tube, n_turns in (
        (0.13, "sign_red", 0.0085, 6.5),
        (-0.13, "sign_blue", 0.0085, 6.5),
        (0.0, "plastic_black", 0.0068, 5.5),
    ):
        b.add(cyl(0.020, 0.020, 0.034, 8), "brass", M(hx, y_glad, z_glad + 0.012, pi / 2))
        b.add(cyl(0.018, 0.018, 0.032, 8), "alu", M(hx, mast_y1 - 0.04, mast_z - 0.015, pi / 2))
        pts = []
        n_pts = 44
        for k in range(n_pts + 1):
            t = k / n_pts
            ang = 2 * pi * n_turns * t
            env = sin(pi * t)
            r_coil = 0.038 * env
            px = hx + cos(ang) * r_coil
            py = (mast_y1 - 0.04) * (1.0 - t) + y_glad * t - 0.18 * env + sin(ang) * r_coil * 0.65
            pz = (mast_z - 0.02) * (1.0 - t) + (z_glad + 0.02) * t + sin(ang) * r_coil * 0.45
            pts.append((px, py, pz))
        b.add(sweep(pts, r_tube, 5), mat_k)


def _add_tucked_chock_blocks(b, sx, x_mount, y_mount, z_mount):
    """Build twin safety-yellow triangular wheel chock blocks tucked in a steel underbody holder bracket."""
    b.add(box(0.18, 0.026, 0.38), "steel_dark", M(x_mount, y_mount - 0.01, z_mount), flat=True)
    b.add(box(0.024, 0.14, 0.38), "steel_dark", M(x_mount - sx * 0.08, y_mount + 0.06, z_mount), flat=True)
    for dz in (-0.095, 0.095):
        zc = z_mount + dz
        V = [
            (x_mount - 0.07, y_mount + 0.004, zc - 0.075),
            (x_mount + 0.07, y_mount + 0.004, zc - 0.075),
            (x_mount + 0.07, y_mount + 0.004, zc + 0.075),
            (x_mount - 0.07, y_mount + 0.004, zc + 0.075),
            (x_mount - 0.07, y_mount + 0.125, zc - 0.045),
            (x_mount + 0.07, y_mount + 0.125, zc - 0.045),
        ]
        F = [(0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 5), (3, 0, 4), (2, 3, 4, 5)]
        b.add((V, F), "sign_yellow", flat=True)
        b.add(box(0.145, 0.018, 0.14), "rubber", M(x_mount, y_mount + 0.008, zc), flat=True)
        b.add(box(0.020, 0.024, 0.065), "chrome", M(x_mount + sx * 0.076, y_mount + 0.07, zc - 0.04), flat=True)


def _build_truck_cab_and_chassis(B, sp, cab_len, z_front, z_rear, ax_cfg="4x2", sleeper=False, nose_semi=False, deflector=False, beacon=False, skip_rear_plate=False, spare_mid=False):
    """Build detailed hollow forward-control truck cab (curved wheelhouse arches, boarding steps,
    stepped-belt door windows, brand grille, tucked mirrors) + ladder frame + axles + rear lights.
    """
    vid = sp["id"]
    L, Wd, H = sp["dims_m"]
    wb = sp["wheelbase_m"]
    rw = sp["wheel_r"]

    # Keep cargo box <= 0.94*Wd, cab <= 0.89*Wd, and outer mirror face cleanly inside Wd!
    cab_w = Wd * (0.88 if Wd < 2.2 else 0.90)
    cab_hw = cab_w * 0.5

    zf = z_front - (0.96 if nose_semi else max(0.72, cab_len * 0.45))
    zr = zf - wb

    wx_f = cab_hw - 0.14
    wx_r = Wd * 0.46 - 0.22
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * wx_f, rw, zf), rw, 0.24, steer=True, style="heavy", side=sx)
    if ax_cfg == "8x4":
        for sx, nm in ((1, "l"), (-1, "r")):
            B.wheel("wheel_f2" + nm, (sx * wx_f, rw, zf - 1.38), rw, 0.24, steer=True, style="heavy", side=sx)
    if ax_cfg in ("6x4", "8x4"):
        for sx, nm in ((1, "l"), (-1, "r")):
            B.wheel("wheel_r" + nm, (sx * wx_r, rw, zr + 0.68), rw, 0.26, style="heavy", dual=True, side=sx)
            B.wheel("wheel_r2" + nm, (sx * wx_r, rw, zr - 0.68), rw, 0.26, style="heavy", dual=True, side=sx)
    else:
        for sx, nm in ((1, "l"), (-1, "r")):
            B.wheel("wheel_r" + nm, (sx * wx_r, rw, zr), rw, 0.26, style="heavy", dual=True, side=sx)

    b = B.part("body", ground=True)
    g = B.part("glass")
    intr = B.part("interior")

    z_cab_b = z_front - cab_len
    y_frame = max(2 * rw - 0.04, 0.64)
    y_cab_floor = max(2 * rw + 0.05, y_frame + 0.12)
    y_belt = y_cab_floor + 0.58
    cab_roof_y = min(H - (0.36 if deflector else 0.08), y_cab_floor + (1.72 if sleeper else 1.44))
    if "howo_container40" in vid:
        cab_roof_y = H - 0.42
    cab_roof_y = max(cab_roof_y, y_cab_floor + 0.44 + 0.92)

    # Exposed steel ladder frame rails kept strictly inboard of dual rear tires + mudflaps & chassis hardware
    inner_dual_in = wx_r - 0.26 * 1.06 - 0.26 * 0.45
    rail_x = max(0.22, min(Wd * 0.21, inner_dual_in - 0.068))
    rail_len = (z_front - 0.14) - (z_rear + 0.06)
    rail_zc = 0.5 * (z_front - 0.14 + z_rear + 0.06)
    z_mud_r = (zr - 0.68 if ax_cfg in ("6x4", "8x4") else zr) - rw - 0.18
    for sx in (1, -1):
        b.add(box(0.085, 0.18, rail_len), "steel_dark", M(sx * rail_x, y_frame - 0.06, rail_zc), flat=True)
        _add_heavy_rear_arch_liner(b, sx, wx_r, rw, zr, ax_cfg=ax_cfg)
        # Hanging weighted ribbed rear mudflap + chevron or white anti-spray strip (strictly y >= 0.15m)
        flap_y_bot = max(0.16, rw * 0.36)
        flap_y_top = rw + rw * 0.46
        has_chev = vid in ("truck_hino_500", "truck_foton_auman", "truck_howo_dump", "truck_howo_container40", "truck_sinotruk_mixer")
        _add_ribbed_mudflap(b, sx * wx_r, flap_y_bot, flap_y_top, z_mud_r, width=0.52, chevron=has_chev)
        # Front-wheel lower splash mudflap + top hanger stay anchored up to cab sill (clear of boarding stepwell)
        z_mud_f = zf - rw - 0.015
        y_mud_f = max(0.25, rw * 0.60)
        b.add(box(0.30, 0.22, 0.020), "rubber", M(sx * wx_f, y_mud_f, z_mud_f, 0.16), flat=True)
        b.add(box(0.18, max(0.10, (y_cab_floor - y_mud_f) * 0.8), 0.032), "steel_dark",
              M(sx * (wx_f - 0.04), 0.5 * (y_cab_floor + y_mud_f), z_mud_f), flat=True)

    # Under-chassis multi-leaf spring packs & rear air-suspension bellows
    y_rail_bot = y_frame - 0.15
    spring_x_f = rail_x - 0.02
    spring_x_r = max(0.155, min(rail_x - 0.02, inner_dual_in - 0.038))
    f_axles = (zf, zf - 1.38) if ax_cfg == "8x4" else (zf,)
    for sx in (1, -1):
        for fax in f_axles:
            _add_leaf_spring_pack(b, sx * spring_x_f, rw, y_rail_bot, fax, half_span=0.44, n_leaves=4, inverted=False, rail_x=rail_x)
        if ax_cfg in ("6x4", "8x4"):
            _add_leaf_spring_pack(b, sx * spring_x_r, rw, y_rail_bot, zr, half_span=0.72, n_leaves=7, inverted=True, rail_x=rail_x)
            _add_air_suspension_bellows(b, sx * spring_x_r, rw + 0.08, y_rail_bot + 0.02, zr - 0.94, r_b=0.105)
        else:
            _add_leaf_spring_pack(b, sx * spring_x_r, rw, y_rail_bot, zr, half_span=0.48, n_leaves=6, inverted=False, rail_x=rail_x)
            if rw >= 0.40:
                _add_air_suspension_bellows(b, sx * spring_x_r, rw + 0.06, y_rail_bot + 0.02, zr - 0.34, r_b=0.095)

    # Clear inter-axle span (never clips 8x4 second steer axle, 6x4/8x4 tandem drive, or crane outriggers!)
    zf_clear = (zf - 1.38 if ax_cfg == "8x4" else zf) - rw - 0.14
    zr_clear = (zr + 0.68 if ax_cfg in ("6x4", "8x4") else zr) + rw + 0.14
    if "crane" in vid:
        zf_clear = min(zf_clear, z_cab_b - 0.72)
    avail_tank = max(0.50, zf_clear - zr_clear)
    tank_z = 0.5 * (zf_clear + zr_clear)
    is_heavy = Wd >= 2.25
    if spare_mid:
        tank_len = min(0.76, avail_tank * 0.44)
        tank_z_fuel = zf_clear - tank_len * 0.5 - 0.12
    else:
        tank_len = min(1.10 if is_heavy else 0.92, avail_tank * 0.74)
        tank_z_fuel = tank_z
    # +X side: Strapped ribbed aluminum D-section diesel tank with locking cap & fuel lines
    tank_w = 0.38 if is_heavy else 0.28
    tank_h = 0.34 if is_heavy else 0.26
    tank_x = rail_x + (0.28 if is_heavy else 0.17)
    y_tank = y_frame - (0.16 if is_heavy else 0.13)
    _add_diesel_fuel_tank(b, rail_x, tank_x, y_tank, tank_z_fuel, tank_len, tank_w, tank_h)
    # Slung underbody spare-tire carrier cradle (mid-chassis when rear overhang is occupied, else rear overhang!)
    if spare_mid:
        _add_slung_spare_tire_cradle(b, rw, 0.22, rail_x + 0.06, max(0.34 + 0.11, y_frame - 0.20), zr_clear + rw + 0.08)
    elif not skip_rear_plate:
        z_spare = 0.5 * ((z_mud_r - 0.04) + (z_rear + 0.10))
        y_spare = max(0.28 + 0.11, y_frame - 0.20)
        _add_slung_spare_tire_cradle(b, rw, 0.22, 0.0, y_spare, z_spare)
    # -X side: Dual domed air-brake receiver cylinders & latched side battery box (non-overlapping Z spans)
    air_len = min(0.66, avail_tank * 0.44)
    bat_len = min(0.46, max(0.32, avail_tank * 0.30))
    has_bat = avail_tank >= air_len + bat_len + 0.18
    air_z = (zf_clear - air_len * 0.5 - 0.06) if has_bat else (tank_z + (avail_tank - air_len) * 0.20)
    x_air = -(rail_x + (0.23 if is_heavy else 0.16))
    _add_air_brake_cylinders(b, rail_x, x_air, y_frame, air_z, air_len, r_air=0.100 if is_heavy else 0.084)
    if has_bat:
        bat_z = zr_clear + bat_len * 0.5 + 0.06
        x_bat = -(rail_x + (0.25 if is_heavy else 0.17))
        _add_battery_box(b, rail_x, x_bat, y_frame - 0.13, bat_z, 0.28 if is_heavy else 0.22, 0.26 if is_heavy else 0.22, bat_len)

    # Side twin-rail aluminum underrun protection bars (`truck_hino_isuzu_6view`)
    bar_z0 = zr_clear + 0.04
    bar_z1 = zf_clear - 0.04
    bar_len = bar_z1 - bar_z0
    if bar_len > 0.42:
        bar_zc = 0.5 * (bar_z0 + bar_z1)
        bar_x = Wd * 0.45 - 0.01
        bar_y_lo = max(0.38, y_frame - 0.26)
        bar_y_hi = bar_y_lo + 0.16
        for sx in (1, -1):
            for by in (bar_y_lo, bar_y_hi):
                b.add(hs_bevel(box(0.032, 0.082, bar_len), 0.008, 2), "alu", M(sx * bar_x, by, bar_zc))
            for sz_b in (bar_z0 + bar_len * 0.22, bar_z1 - bar_len * 0.22):
                b.add(box(bar_x - rail_x, 0.045, 0.045), "steel_dark", M(sx * 0.5 * (bar_x + rail_x), bar_y_hi - 0.04, sz_b), flat=True)
                b.add(box(0.036, 0.24, 0.042), "steel_dark", M(sx * (bar_x - 0.022), bar_y_lo + 0.08, sz_b), flat=True)
            # Orange side marker lamps mounted along lower chassis underrun skirt
            n_cm = 3 if bar_len > 1.8 else 2
            for km in range(n_cm):
                mz = bar_z0 + 0.22 + km * (bar_len - 0.44) / max(1, n_cm - 1)
                _add_side_marker_lamp(b, sx, sx * (bar_x + 0.014), bar_y_lo, mz, w=0.062, h=0.028)

    b.add(cyl(0.042, 0.042, zf - zr, 8), "steel_dark", M(0, rw + 0.08, 0.5 * (zf + zr), pi / 2))
    r_ax_zs = (zr - 0.68, zr, zr + 0.68) if ax_cfg in ("6x4", "8x4") else (zr,)
    for ax_z in r_ax_zs:
        b.add(cyl(0.065, 0.065, Wd * 0.68, 10), "steel_dark", M(0, rw, ax_z, 0, 0, pi / 2))
        for sx in (1, -1):
            shk_h = max(0.08, y_rail_bot - rw)
            b.add(cyl(0.022, 0.022, shk_h + 0.06, 8), "steel_dark", M(sx * spring_x_r, rw + shk_h * 0.5, ax_z))
    b.add(sphere(min(0.145, max(0.115, rw * 0.31)), 10, 6), "steel_dark", M(0, rw, zr))
    if not skip_rear_plate:
        y_bmp_r = max(0.35, y_frame - 0.24)
        y_lit_r = max(0.50, y_frame - 0.07)
        _add_vn_hazard_bumper(b, Wd * 0.86, y_bmp_r, z_rear + 0.06)
        for sx in (1, -1):
            _add_truck_led_taillight(b, sx, sx * (Wd * 0.32), y_lit_r, z_rear + 0.034, w=0.33, h=0.115)
        b.add(box(0.35, 0.180, 0.016), "plastic_black", M(0, y_lit_r - 0.01, z_rear + 0.016), flat=True)
        B.plate("R", (0.0, y_lit_r - 0.01, z_rear + 0.004), rot=(0.0, pi, 0.0), size=(0.33, 0.165))
        _add_rear_plate_lamp_hood(b, 0.0, y_lit_r + 0.080, z_rear + 0.004)

    # Forward-control cab front fascia + curved front wheel arches + entry step pockets
    z_nose = z_front
    z_ws_bot = z_front - (0.34 if nose_semi else 0.12)
    z_ws_top = z_ws_bot - (0.34 if nose_semi else 0.25)
    ar_f = rw + 0.085
    y_cab_sill = y_cab_floor - 0.14

    nose_secs = [
        rsec(cab_w * 0.90, y_cab_sill + 0.04, y_belt - (0.14 if nose_semi else 0.02), z_nose - 0.02, 0.14),
        rsec(cab_w, y_cab_sill + 0.02, y_belt + 0.02, z_ws_bot, 0.14),
    ]
    b.add(hs_subd(loft(nose_secs), 1, 0.010), "paint", tint=1)

    # Molded front cab bumper + fog pockets + front plate + headlamps + corner indicators
    bmp_y = y_cab_sill
    is_rugged = ("howo" in vid or "sinotruk" in vid)
    b.add(hs_bevel(box(cab_w * 0.98, 0.22, 0.14), 0.024, 2), "steel_dark" if is_rugged else "paint", M(0, bmp_y, z_nose - 0.02), tint=0 if is_rugged else 1)
    b.add(box(0.54, 0.126, 0.016), "plastic_black", M(0, bmp_y, z_nose + 0.050), flat=True)
    B.plate("F", (0.0, bmp_y, z_nose + 0.062), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))
    for sx in (1, -1):
        _add_heavy_projector_headlamp(b, g, sx, sx * (cab_hw * 0.72), y_cab_floor + 0.04, z_nose - 0.018,
                                      w=0.22, h=0.11, d=0.042, quad_round=is_rugged)
        b.add(box(0.075, 0.095, 0.03), "lens_amber", M(sx * (cab_hw * 0.87), y_cab_floor + 0.04, z_nose - 0.02), flat=True)
        b.add(cyl(0.032, 0.032, 0.020, 10), "grille_gloss", M(sx * (cab_hw * 0.72), bmp_y - 0.02, z_nose + 0.046, pi / 2))
        b.add(cyl(0.024, 0.024, 0.024, 10), "glass_lamp", M(sx * (cab_hw * 0.72), bmp_y - 0.02, z_nose + 0.048, pi / 2))
        # Curved front cab wheelhouse arch liner + black fender eyebrow + cab boarding step pocket behind wheel
        _arch_well(b, cab_w, rw, zf, ar_f, y_cab_sill - 0.04, depth=0.28, n=8)
        arch_pts = [(sx * (cab_hw + 0.004), max(y_cab_sill - 0.04, rw + sin(a) * ar_f), zf + cos(a) * ar_f)
                    for a in [0.15 + (pi - 0.30) * k / 8 for k in range(9)]]
        b.add(sweep(arch_pts, 0.024, 6), "rubber_trim")
        # Multi-tier serrated perforated cab boarding steps behind front wheel + cheek vent pocket
        _add_serrated_boarding_steps(b, sx, cab_hw, y_cab_floor, z_cab_b, zf, ar_f, z_ws_bot)
        b.add(box(0.10, 0.22, 0.05), "grille_cavity", M(sx * (cab_hw - 0.045), y_cab_floor + 0.26, z_nose - 0.08), flat=True)

    # Distinct brand grille signatures with high-contrast recessed dark mesh cavity & inner louver slats
    gr_y = y_cab_floor + 0.28
    if "hino" in vid:
        b.add(hs_bevel(box(cab_w * 0.58, 0.25, 0.034), 0.010, 2), "steel_dark", M(0, gr_y, z_nose + 0.004))
        b.add(box(cab_w * 0.52, 0.20, 0.020), "grille_cavity", M(0, gr_y, z_nose + 0.013), flat=True)
        for ks in range(3):
            b.add(box(cab_w * 0.48, 0.012, 0.014), "grille_gloss", M(0, gr_y - 0.06 + ks * 0.055, z_nose + 0.018), flat=True)
        for sx in (1, -1):
            b.add(sweep([(0.0, gr_y - 0.04, z_nose + 0.024), (sx * cab_w * 0.27, gr_y + 0.05, z_nose + 0.010)], 0.013, 6), "chrome")
        b.add(box(cab_w * 0.46, 0.026, 0.018), "chrome", M(0, gr_y + 0.075, z_nose + 0.018), flat=True)
        b.add(cyl(0.048, 0.048, 0.020, 12), "chrome", M(0, gr_y + 0.03, z_nose + 0.026, pi / 2))
    elif "isuzu" in vid:
        b.add(hs_bevel(box(cab_w * 0.62, 0.24, 0.032), 0.010, 2), "steel_dark", M(0, gr_y, z_nose + 0.004))
        b.add(box(cab_w * 0.56, 0.19, 0.018), "grille_cavity", M(0, gr_y, z_nose + 0.013), flat=True)
        for k in range(2):
            b.add(hs_bevel(box(cab_w * 0.54, 0.038, 0.022), 0.005, 2), "chrome", M(0, gr_y - 0.052 + k * 0.104, z_nose + 0.021))
        for vx in (-0.12, 0.12):
            b.add(box(0.024, 0.18, 0.022), "grille_gloss", M(vx * cab_w, gr_y, z_nose + 0.025), flat=True)
    elif "fuso" in vid:
        b.add(hs_bevel(box(cab_w * 0.62, 0.27, 0.034), 0.012, 2), "steel_dark", M(0, gr_y, z_nose + 0.004))
        b.add(box(cab_w * 0.55, 0.22, 0.018), "grille_cavity", M(0, gr_y, z_nose + 0.013), flat=True)
        for ks in range(3):
            b.add(box(cab_w * 0.50, 0.012, 0.014), "grille_gloss", M(0, gr_y - 0.06 + ks * 0.06, z_nose + 0.018), flat=True)
        for sx in (1, -1):
            b.add(sweep([(sx * 0.06, gr_y + 0.04, z_nose + 0.022), (sx * cab_w * 0.28, gr_y - 0.04, z_nose + 0.010)], 0.012, 6), "chrome")
        b.add(box(0.072, 0.072, 0.022), "chrome", M(0, gr_y + 0.05, z_nose + 0.024, 0, 0, pi / 4), flat=True)
    elif "hyundai" in vid:
        b.add(hs_bevel(box(cab_w * 0.60, 0.25, 0.032), 0.010, 2), "steel_dark", M(0, gr_y - 0.02, z_nose + 0.004))
        b.add(box(cab_w * 0.54, 0.20, 0.018), "grille_cavity", M(0, gr_y - 0.02, z_nose + 0.013), flat=True)
        for ks in range(4):
            b.add(box(cab_w * 0.49, 0.012, 0.014), "steel", M(0, gr_y - 0.09 + ks * 0.046, z_nose + 0.019), flat=True)
        b.add(hs_bevel(box(cab_w * 0.55, 0.030, 0.022), 0.005, 2), "chrome", M(0, gr_y + 0.08, z_nose + 0.021))
        for sx in (1, -1):
            b.add(sweep([(0.0, gr_y + 0.07, z_nose + 0.024), (sx * cab_w * 0.25, gr_y - 0.06, z_nose + 0.014)], 0.009, 6), "chrome")
    elif "kia" in vid:
        b.add(hs_bevel(box(cab_w * 0.58, 0.19, 0.032), 0.010, 2), "steel_dark", M(0, gr_y - 0.02, z_nose + 0.004))
        b.add(box(cab_w * 0.52, 0.14, 0.018), "grille_cavity", M(0, gr_y - 0.02, z_nose + 0.013), flat=True)
        for ks in range(3):
            b.add(box(cab_w * 0.48, 0.010, 0.014), "steel_dark", M(0, gr_y - 0.06 + ks * 0.04, z_nose + 0.018), flat=True)
        for kx in range(-3, 4):
            b.add(box(0.012, 0.11, 0.014), "grille_gloss", M(kx * cab_w * 0.062, gr_y - 0.02, z_nose + 0.019), flat=True)
        for sy in (1, -1):
            b.add(sweep([(-cab_w * 0.26, gr_y - 0.02 + sy * 0.07, z_nose + 0.016),
                         (0.0, gr_y - 0.02 + sy * 0.045, z_nose + 0.024),
                         (cab_w * 0.26, gr_y - 0.02 + sy * 0.07, z_nose + 0.016)], 0.010, 6), "chrome")
    elif "thaco" in vid:
        b.add(hs_bevel(box(cab_w * 0.60, 0.25, 0.032), 0.010, 2), "steel_dark", M(0, gr_y, z_nose + 0.004))
        b.add(box(cab_w * 0.54, 0.20, 0.018), "grille_cavity", M(0, gr_y, z_nose + 0.013), flat=True)
        for ks in range(3):
            b.add(box(cab_w * 0.50, 0.011, 0.014), "grille_gloss", M(0, gr_y - 0.07 + ks * 0.065, z_nose + 0.018), flat=True)
        for k in range(2):
            b.add(hs_bevel(box(cab_w * 0.52, 0.026, 0.022), 0.004, 2), "chrome", M(0, gr_y - 0.04 + k * 0.09, z_nose + 0.022))
        b.add(cyl(0.048, 0.048, 0.022, 12), "chrome", M(0, gr_y + 0.02, z_nose + 0.025, pi / 2))
    elif "faw" in vid:
        b.add(hs_bevel(box(cab_w * 0.56, 0.38, 0.034), 0.010, 2), "steel_dark", M(0, gr_y + 0.04, z_nose + 0.004))
        b.add(box(cab_w * 0.50, 0.32, 0.018), "grille_cavity", M(0, gr_y + 0.04, z_nose + 0.013), flat=True)
        for kx in range(-2, 3):
            b.add(hs_bevel(box(0.024, 0.30, 0.022), 0.004, 2), "chrome", M(kx * cab_w * 0.09, gr_y + 0.04, z_nose + 0.021))
    elif "foton" in vid:
        b.add(hs_bevel(box(cab_w * 0.64, 0.38, 0.034), 0.010, 2), "steel_dark", M(0, gr_y + 0.04, z_nose + 0.004))
        b.add(box(cab_w * 0.58, 0.32, 0.018), "grille_cavity", M(0, gr_y + 0.04, z_nose + 0.013), flat=True)
        for k in range(3):
            b.add(hs_bevel(box(cab_w * (0.44 + k * 0.07), 0.028, 0.022), 0.005, 2), "chrome", M(0, gr_y - 0.06 + k * 0.10, z_nose + 0.022))
    else:
        b.add(hs_bevel(box(cab_w * 0.58, 0.42, 0.034), 0.010, 2), "steel_dark", M(0, gr_y + 0.06, z_nose + 0.004))
        b.add(box(cab_w * 0.52, 0.36, 0.018), "grille_cavity", M(0, gr_y + 0.06, z_nose + 0.013), flat=True)
        for k in range(4):
            b.add(hs_bevel(box(cab_w * (0.50 - k * 0.035), 0.026, 0.022), 0.004, 2), "chrome", M(0, gr_y - 0.08 + k * 0.09, z_nose + 0.022))
    if "howo_dump" in vid or "sinotruk_mixer" in vid or "howo_container40" in vid:
        _add_cab_back_snorkel(b, cab_hw - 0.055, z_cab_b, y_cab_floor + 0.08, cab_roof_y - 0.04)

    # Cab A-pillars, B-pillars, vertical boarding grab handles, rear bulkhead + sculpted roof + aerodynamic sun-visor brow
    for sx in (1, -1):
        b.add(sweep([(sx * (cab_hw - 0.04), y_belt, z_ws_bot), (sx * (cab_hw - 0.055), cab_roof_y - 0.04, z_ws_top)], 0.046, 6), "paint", tint=1)
        b.add(box(0.08, cab_roof_y - y_cab_floor + 0.06, 0.20), "paint", M(sx * (cab_hw - 0.04), 0.5 * (cab_roof_y + y_cab_floor - 0.06), z_cab_b + 0.10), flat=True, tint=1)
        b.add(box(0.055, 0.18, 0.14), "paint", M(sx * (cab_hw - 0.025), y_cab_floor - 0.02, z_cab_b + 0.08), flat=True, tint=1)
        b.add(box(0.055, 0.18, 0.12), "paint", M(sx * (cab_hw - 0.025), y_cab_floor - 0.02, z_cab_b + 0.36), flat=True, tint=1)
        _add_side_marker_lamp(b, sx, sx * (cab_hw + 0.002), y_cab_floor - 0.02, z_cab_b + 0.22, w=0.058, h=0.026)
        # Vertical cab boarding grab handle on fixed B-pillar behind door + standoff pegs
        gh_y0, gh_y1 = y_belt - 0.18, y_belt + 0.36
        gh_z = z_cab_b + 0.12
        gh_x = sx * (cab_hw + 0.022)
        b.add(cyl(0.012, 0.012, gh_y1 - gh_y0, 8), "chrome", M(gh_x, 0.5 * (gh_y0 + gh_y1), gh_z))
        for gy in (gh_y0 + 0.03, gh_y1 - 0.03):
            b.add(box(0.030, 0.022, 0.024), "plastic_black", M(sx * (cab_hw + 0.008), gy, gh_z), flat=True)
        # Chrome A-pillar exterior door boarding grab handles + mounting standoffs
        ag_p0 = (sx * (cab_hw + 0.008), y_belt + 0.06, z_ws_bot + 0.015)
        ag_p1 = (sx * (cab_hw - 0.008), cab_roof_y - 0.18, z_ws_top + 0.06)
        b.add(sweep([ag_p0, ag_p1], 0.011, 8), "chrome")
        for px, py, pz in (ag_p0, ag_p1):
            b.add(box(0.028, 0.022, 0.024), "plastic_black", M(px - sx * 0.012, py, pz), flat=True)
        # Twin under-windshield maintenance grab handles on forward-control cabs (`truck_hino_isuzu_6view`)
        if not nose_semi:
            gx_m = sx * cab_hw * 0.44
            b.add(box(cab_w * 0.16, 0.020, 0.024), "plastic_black", M(gx_m, y_belt - 0.04, z_ws_bot + 0.06), flat=True)
            for dsx in (-1, 1):
                b.add(box(0.024, 0.020, 0.056), "plastic_black", M(gx_m + dsx * (cab_w * 0.065), y_belt - 0.04, z_ws_bot + 0.034), flat=True)
    b.add(box(cab_w, y_belt - y_cab_floor + 0.14, 0.06), "paint", M(0, 0.5 * (y_belt + y_cab_floor), z_cab_b + 0.03), flat=True, tint=1)
    b.add(box(cab_w, 0.14, 0.06), "paint", M(0, cab_roof_y - 0.07, z_cab_b + 0.03), flat=True, tint=1)
    g.add(box(cab_w * 0.62, cab_roof_y - y_belt - 0.20, 0.020), "glass", M(0, 0.5 * (cab_roof_y + y_belt), z_cab_b + 0.03))

    b.add(hs_subd(loft([rsec(cab_w * 0.96, cab_roof_y - 0.08, cab_roof_y, z_cab_b + 0.02, 0.09),
                        rsec(cab_w * 0.92, cab_roof_y - 0.08, cab_roof_y, z_ws_top + 0.04, 0.09)]), 1, 0.010), "paint", tint=1)
    # Aerodynamic contoured cab sun-visor brow above windshield on ALL 16 trucks
    vis_y0 = cab_roof_y - 0.095
    vis_y1 = cab_roof_y - 0.025
    b.add(hs_subd(loft([
        rsec(cab_w * 0.92, vis_y0 + 0.02, vis_y1, z_ws_top - 0.02, 0.04),
        rsec(cab_w * 0.88, vis_y0, vis_y0 + 0.045, z_ws_top + 0.13, 0.04),
    ]), 1, 0.008), "plastic_black")
    for sx in (-1, 0, 1):
        if sleeper or sx != 0:
            b.add(box(0.052, 0.018, 0.022), "lens_amber", M(sx * cab_w * 0.28, vis_y0 + 0.025, z_ws_top + 0.132), flat=True)
    if deflector:
        def_h = min(0.46, max(0.18, H - cab_roof_y - 0.06))
        b.add(hs_subd(loft([rsec(cab_w * 0.88, cab_roof_y, cab_roof_y + def_h, z_cab_b + 0.08, 0.08),
                            rsec(cab_w * 0.80, cab_roof_y, cab_roof_y + 0.05, z_ws_top + 0.12, 0.06)]), 1, 0.008), "paint", tint=1)
    if beacon:
        _add_roof_lightbar(b, g, cab_roof_y, z_ws_top - 0.14, width=min(0.96, cab_w * 0.54))

    # Front windshield glass + sculpted dual wipers hugging the raked glass
    ws_grid = [[(wx, y_belt + 0.02, z_ws_bot + 0.01), (wx * 0.96, cab_roof_y - 0.05, z_ws_top + 0.01)]
               for wx in (-cab_hw + 0.06, -cab_hw * 0.3, cab_hw * 0.3, cab_hw - 0.06)]
    g.add(solid_loft(ws_grid, 0.016), "glass")
    _add_dual_wipers(b, cab_w, y_belt + 0.02, z_ws_bot + 0.01, cab_roof_y - 0.05, z_ws_top + 0.01, blade_len=0.46)

    # Openable cab doors `door_fl` / `door_fr` cleared over front wheel arch with stepped curb window & tucked mirrors!
    z_dh_f = z_ws_bot - 0.03
    z_dh_b = z_cab_b + 0.20
    d_len = z_dh_f - z_dh_b
    d_zc = 0.5 * (z_dh_f + z_dh_b)
    d_y0 = max(y_cab_floor - 0.02, rw + ar_f * 0.58)
    d_h_lo = y_belt - d_y0
    d_yc = d_y0 + d_h_lo * 0.5
    win_h = cab_roof_y - y_belt - 0.08
    mx_outer = Wd * 0.5 - 0.034  # Mirrors sit strictly inside dims_m[1]!
    for dname, sx, ang in (("door_fl", 1, -1.05), ("door_fr", -1, 1.05)):
        dh = B.add_hinged_door(dname, hinge_pos=(sx * (cab_hw - 0.02), d_yc, z_dh_f), open_axis="y", open_angle=ang)
        dp = dh.part()
        # Main lower door skin clear above front wheel arch + stepped lower curb-window dip near front
        dp.add(hs_bevel(box(0.052, d_h_lo, d_len * 0.56), 0.008, 2), "paint", M(sx * (cab_hw - 0.02), d_yc, z_dh_b + d_len * 0.28), tint=1)
        dp.add(hs_bevel(box(0.052, max(0.24, d_h_lo - 0.14), d_len * 0.44), 0.008, 2), "paint",
               M(sx * (cab_hw - 0.02), d_y0 + max(0.24, d_h_lo - 0.14) * 0.5, z_dh_f - d_len * 0.22), tint=1)
        dp.add(box(0.020, d_h_lo * 0.72, d_len * 0.80), "plastic_black", M(sx * (cab_hw - 0.048), d_yc, d_zc), flat=True)
        dp.add(box(0.016, 0.044, 0.128), "grille_gloss", M(sx * (cab_hw - 0.002), y_belt - 0.10, z_dh_b + 0.16), flat=True)
        dp.add(hs_bevel(box(0.018, 0.022, 0.116), 0.004, 2), "steel_dark", M(sx * (cab_hw + 0.012), y_belt - 0.10, z_dh_b + 0.16))
        dp.add(cyl(0.0055, 0.0055, 0.008, 8), "chrome", M(sx * (cab_hw + 0.006), y_belt - 0.10, z_dh_b + 0.115, 0, 0, pi / 2))
        dp.add(box(0.034, win_h, 0.044), "plastic_black", M(sx * (cab_hw - 0.025), y_belt + win_h * 0.5, z_dh_b + 0.022), flat=True)
        dp.add(box(0.034, 0.044, d_len * 0.82), "plastic_black", M(sx * (cab_hw - 0.025), cab_roof_y - 0.06, d_zc - 0.04), flat=True)
        dh.glass().add(box(0.016, win_h - 0.03, d_len * 0.80), "glass", M(sx * (cab_hw - 0.025), y_belt + win_h * 0.48, d_zc - 0.03))
        # Stepped curb-window glass pane at front of door
        dh.glass().add(box(0.016, 0.16, d_len * 0.36), "glass", M(sx * (cab_hw - 0.025), y_belt - 0.05, z_dh_f - d_len * 0.22))
        # Tucked twin-arm commercial truck mirror assembly + passenger-door lower kerb-view spotter mirror
        mx = sx * mx_outer
        y_m_main = y_belt + 0.24 if sx < 0 else y_belt + 0.22
        h_m_main = 0.23 if sx < 0 else 0.26
        dp.add(sweep([(sx * (cab_hw - 0.01), y_belt + 0.06, z_dh_f - 0.04), (mx, y_belt + 0.12, z_dh_f + 0.04)], 0.011, 6), "steel_dark")
        dp.add(sweep([(sx * (cab_hw - 0.02), cab_roof_y - 0.12, z_dh_f - 0.10), (mx, cab_roof_y - 0.16, z_dh_f + 0.04)], 0.011, 6), "steel_dark")
        dp.add(hs_bevel(box(0.056, h_m_main, 0.105), 0.010, 2), "grille_gloss", M(mx, y_m_main, z_dh_f + 0.05))
        dp.add(box(0.044, h_m_main - 0.04, 0.012), "mirror_glass", M(mx, y_m_main, z_dh_f - 0.001), flat=True)
        dp.add(box(0.010, 0.08, 0.012), "lens_amber", M(mx + sx * 0.026, y_m_main, z_dh_f + 0.075), flat=True)
        if sx < 0:
            # Passenger-door lower kerb-view convex spotter mirror angled downward toward kerb & front tire
            kx_m = -(mx_outer - 0.006)
            dp.add(box(0.020, 0.032, 0.034), "plastic_black", M(-(cab_hw - 0.012), y_belt + 0.02, z_dh_f - 0.04), flat=True)
            dp.add(sweep([
                (-(cab_hw - 0.01), y_belt + 0.02, z_dh_f - 0.04),
                (-(cab_hw + 0.026), y_belt - 0.01, z_dh_f + 0.02),
                (kx_m, y_belt + 0.01, z_dh_f + 0.055),
            ], 0.009, 6), "steel_dark")
            _add_convex_mirror_pod(dp, -1, (kx_m, y_belt + 0.01, z_dh_f + 0.055), size=(0.070, 0.084, 0.068), rot_x=0.34, rot_y=-0.26)

    # Hollow cab interior
    intr.add(box(cab_w - 0.14, 0.05, cab_len - 0.16), "carpet", M(0, y_cab_floor - 0.02, 0.5 * (z_ws_bot + z_cab_b)), flat=True)
    intr.add(box(0.36, 0.18, cab_len * 0.55), "plastic_black", M(0, y_cab_floor + 0.09, 0.5 * (z_ws_bot + z_cab_b)), flat=True)
    sx_d = cab_hw * 0.48
    seat_y = y_cab_floor + 0.44
    seat_z = z_cab_b + (0.62 if sleeper else 0.44)
    wc = CAR["wheel_c"]
    dash_z0 = seat_z + wc[2] + 0.14
    dash_z1 = z_ws_bot - 0.06
    intr.add(hs_bevel(box(cab_w - 0.22, 0.22, max(0.24, dash_z1 - dash_z0)), 0.02, 2), "plastic_black",
             M(0, y_cab_floor + 0.27, 0.5 * (dash_z0 + dash_z1)))
    intr.add(sweep([(0.04, y_cab_floor + 0.16, seat_z + 0.14), (0.06, y_cab_floor + 0.46, seat_z + 0.18)], 0.012, 6), "steel_dark")
    ped_h = max(0.08, (seat_y - 0.08) - y_cab_floor)
    for sx_s in (sx_d, -sx_d):
        intr.add(box(0.30, ped_h, 0.32), "steel_dark", M(sx_s, y_cab_floor + ped_h * 0.5, seat_z - 0.02), flat=True)
        intr.add(cyl(0.055, 0.055, ped_h, 8), "steel_dark", M(sx_s, y_cab_floor + ped_h * 0.5, seat_z - 0.02))
        intr.add(hs_bevel(box(0.44, 0.10, 0.44), 0.02, 2), "vinyl", M(sx_s, seat_y - 0.04, seat_z - 0.02))
        intr.add(hs_bevel(box(0.42, 0.56, 0.09), 0.02, 2), "vinyl", M(sx_s, seat_y + 0.26, seat_z - 0.25, -0.10))
        intr.add(box(0.22, 0.14, 0.07), "vinyl", M(sx_s, seat_y + 0.58, seat_z - 0.30, -0.10), flat=True)
    B.anchors["seat"] = (sx_d, seat_y, seat_z)
    B.anchors["seat2"] = (-sx_d, seat_y, seat_z)
    _add_steering_wheel(B, (sx_d + wc[0], seat_y + wc[1], seat_z + wc[2]), tilt=-0.65, r=0.19)

    return b, g, intr, y_frame, zf, zr, z_cab_b


def _add_cargo_barn_doors(B, box_w, y0, y1, z_rear, mat="paint", tint=1, twin_rods=False, ribbed=False):
    """Openable double rear cargo/container barn doors `trunk_l` & `trunk_r` with hinges & galvanized locking rods."""
    hw = box_w * 0.5 - 0.03
    dh = y1 - y0 - 0.06
    ymid = 0.5 * (y0 + y1)
    for name, sx, ang in (("trunk_l", 1, -1.85), ("trunk_r", -1, 1.85)):
        th = B.add_trunk(name, hinge_pos=(sx * hw, ymid, z_rear), open_axis="y", open_angle=ang, kind="barn")
        tp = th.part()
        dw = hw - 0.02
        xc = sx * (hw * 0.5)
        tp.add(hs_bevel(box(dw, dh, 0.048), 0.006, 2), mat, M(xc, ymid, z_rear), tint=tint)
        if ribbed:
            for kr in range(4):
                rx = sx * (0.12 + kr * (dw - 0.22) / 3.0)
                tp.add(box(0.055, dh - 0.14, 0.016), mat, M(rx, ymid, z_rear - 0.026), flat=True, tint=tint)
        rod_xs = (sx * (hw * 0.24), sx * (hw * 0.66)) if twin_rods else (sx * (hw * 0.26),)
        for rdx in rod_xs:
            tp.add(cyl(0.013, 0.013, dh * 0.90, 8), "galv", M(rdx, ymid, z_rear - 0.038))
            tp.add(box(0.09, 0.030, 0.024), "chrome", M(rdx - sx * 0.04, ymid - dh * 0.22, z_rear - 0.046), flat=True)
        # 4 heavy door hinge straps on outer door edge + triangular rear reflective hazard placard
        for kh in range(4):
            hy = y0 + 0.18 + kh * (dh - 0.30) / 3.0
            tp.add(box(0.11, 0.032, 0.022), "galv", M(sx * (hw - 0.06), hy, z_rear - 0.026), flat=True)
        _add_hazard_triangle_placard(tp, sx * (hw * 0.68), y0 + 0.22, z_rear - 0.026, size=0.16)


def _build_box_truck(B, sp):
    """Build all 11 Hino/Isuzu/Fuso/Hyundai/Kia/Thaco/FAW/Foton Box, Reefer & Tarpaulin trucks."""
    st = sp.get("style", {})
    L, Wd, H = sp["dims_m"]
    btype = st.get("body_type", "box")
    is_reefer = bool(st.get("reefer_unit") or btype == "reefer")
    is_tarp = btype == "tarpaulin"
    sleeper = L >= 7.5
    nose_semi = "porter" in sp["id"] or "frontier" in sp["id"]
    cab_len = 1.95 if sleeper else (1.72 if nose_semi else 1.75)
    box_w = Wd * 0.94  # Cargo box slightly narrower than mirror-to-mirror spec Wd

    b, _, _, y_frame, zf, zr, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, cab_len, L * 0.5 - 0.03, -L * 0.5 + 0.03,
        ax_cfg="4x2", sleeper=sleeper, nose_semi=nose_semi,
        deflector=(btype == "box" and not nose_semi),
    )
    if is_tarp:
        _add_tucked_chock_blocks(b, 1, Wd * 0.425, y_frame + 0.02, zr + sp["wheel_r"] + 0.34)

    z_b1 = z_cab_b - 0.10
    z_b0 = -L * 0.5 + 0.05
    b_len = z_b1 - z_b0
    b_zc = 0.5 * (z_b0 + z_b1)
    y_bed = y_frame + 0.18
    y_top = H - 0.02
    box_h = y_top - y_bed

    b.add(box(box_w - 0.04, 0.06, b_len), "steel_dark", M(0, y_bed, b_zc), flat=True)
    for k in range(5):
        px = (-0.36 + k * 0.18) * (box_w - 0.08)
        b.add(box((box_w - 0.12) * 0.16, 0.022, b_len - 0.08), "wood_weathered", M(px, y_bed + 0.038, b_zc), flat=True)

    if sp["id"] in ("truck_hino_500", "truck_foton_auman"):
        _add_dock_bump_stops(b, box_w, y_frame + 0.09, z_b0 - 0.02, rail_x=Wd * 0.21)

    if is_tarp:
        side_h = box_h * 0.34
        b.add(box(box_w - 0.04, side_h, 0.045), "paint", M(0, y_bed + side_h * 0.5, z_b1 - 0.022), flat=True, tint=1)
        for sx in (1, -1):
            b.add(box(0.045, side_h, b_len), "paint", M(sx * (box_w * 0.5 - 0.025), y_bed + side_h * 0.5, b_zc), flat=True, tint=1)
            b.add(box(0.024, 0.038, b_len - 0.06), "galv", M(sx * (box_w * 0.5 + 0.002), y_bed + side_h - 0.02, b_zc), flat=True)
            b.add(box(0.024, 0.038, b_len - 0.06), "galv", M(sx * (box_w * 0.5 + 0.002), y_bed + 0.04, b_zc), flat=True)
            for lz in (z_b0 + 0.28, b_zc, z_b1 - 0.28):
                _add_side_marker_lamp(b, sx, sx * (box_w * 0.5 + 0.012), y_bed + 0.04, lz, w=0.065, h=0.028)
            for kz in range(6):
                rz = z_b0 + 0.10 + kz * (b_len - 0.20) / 5
                b.add(box(0.058, side_h + 0.04, 0.042), "steel_dark", M(sx * (box_w * 0.5 - 0.022), y_bed + side_h * 0.5, rz), flat=True)
        tarp_col = "#2f5e42" if "hino" in sp["id"] or "kia" in sp["id"] else "#2b4f78"
        tarp_y0 = y_bed + side_h
        tarp_h = y_top - tarp_y0
        for sx in (1, -1):
            b.add(box(0.038, tarp_h - 0.12, b_len), tarp_col, M(sx * (box_w * 0.5 - 0.022), tarp_y0 + (tarp_h - 0.12) * 0.5, b_zc), flat=True)
            for kb in range(max(6, int(b_len / 0.55))):
                bz = z_b0 + 0.22 + kb * (b_len - 0.44) / max(1, int(b_len / 0.55) - 1)
                b.add(box(0.022, 0.10, 0.026), "steel_dark", M(sx * (box_w * 0.5 - 0.002), tarp_y0 + 0.02, bz), flat=True)
        b.add(box(box_w - 0.04, tarp_h - 0.10, 0.04), tarp_col, M(0, tarp_y0 + (tarp_h - 0.10) * 0.5, z_b1 - 0.02), flat=True)
        b.add(hs_subd(loft([rsec(box_w - 0.04, y_top - 0.16, y_top, z_b0, 0.12),
                            rsec(box_w - 0.04, y_top - 0.16, y_top, z_b1, 0.12)]), 1, 0.01), tarp_col)
        if st.get("trunk", "cargo_double") == "cargo_double":
            _add_cargo_barn_doors(B, box_w, y_bed + 0.04, y_top - 0.12, z_b0 + 0.02, mat=tarp_col, tint=0)
    else:
        wall_col = "#f4f5f7" if is_reefer else "#e6e9ed"
        b.add(box(box_w - 0.04, box_h, 0.05), wall_col, M(0, y_bed + box_h * 0.5, z_b1 - 0.025), flat=True)
        b.add(box(box_w - 0.02, 0.055, b_len), wall_col, M(0, y_top - 0.028, b_zc), flat=True)
        for sx in (1, -1):
            b.add(box(0.048, box_h, b_len), wall_col, M(sx * (box_w * 0.5 - 0.024), y_bed + box_h * 0.5, b_zc), flat=True)
            b.add(box(0.055, 0.06, b_len + 0.02), "galv", M(sx * (box_w * 0.5 - 0.022), y_top - 0.02, b_zc), flat=True)
            b.add(box(0.055, 0.06, b_len + 0.02), "galv", M(sx * (box_w * 0.5 - 0.022), y_bed + 0.03, b_zc), flat=True)
            if not is_reefer:
                _add_corrugated_panel_x(b, sx * (box_w * 0.5), sx, y_bed + 0.07, y_top - 0.06, z_b0 + 0.08, z_b1 - 0.08,
                                        pitch=0.19, depth=0.014, mat=wall_col, tint=0)
            n_cl = 4 if b_len > 4.6 else 3
            for kc in range(n_cl):
                lz = z_b0 + 0.30 + kc * (b_len - 0.60) / max(1, n_cl - 1)
                _add_side_marker_lamp(b, sx, sx * (box_w * 0.5 + 0.004), y_bed + 0.03, lz, w=0.064, h=0.028)
            for lz in (z_b0 + 0.24, z_b1 - 0.24):
                _add_side_marker_lamp(b, sx, sx * (box_w * 0.5 + 0.004), y_top - 0.04, lz, w=0.056, h=0.024)
        if not is_reefer:
            _add_corrugated_roof_y(b, -box_w * 0.46, box_w * 0.46, y_top, z_b0 + 0.10, z_b1 - 0.10, pitch=0.24, depth=0.010, mat=wall_col, tint=0)
        for sx in (1, -1):
            b.add(box(0.07, box_h, 0.06), "galv", M(sx * (box_w * 0.5 - 0.035), y_bed + box_h * 0.5, z_b0 + 0.03), flat=True)
        if is_reefer:
            b.add(hs_subd(box(box_w * 0.68, 0.44, 0.46), 1, 0.03), "#f4f5f7", M(0, y_top - 0.28, z_b1 + 0.22))
            b.add(box(box_w * 0.54, 0.26, 0.03), "plastic_black", M(0, y_top - 0.28, z_b1 + 0.45), flat=True)
            for sx_f in (-0.16, 0.16):
                b.add(cyl(0.085, 0.085, 0.024, 12), "alu", M(sx_f * box_w, y_top - 0.28, z_b1 + 0.46, pi / 2))
        if st.get("trunk", "cargo_double") == "cargo_double":
            _add_cargo_barn_doors(B, box_w, y_bed + 0.04, y_top - 0.04, z_b0 + 0.02, mat=wall_col, tint=0)


def _build_container_truck(B, sp):
    """Build 15.2m Howo Sitrak 6x4 Tractor + 40ft Corrugated ISO Container Semi-Trailer."""
    L, Wd, H = sp["dims_m"]
    z_front = L * 0.5 - 0.03
    z_rear = -L * 0.5 + 0.03
    z_trac_rear = z_front - 6.10
    box_w = Wd * 0.94

    b, _, _, y_frame, _, _, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 2.25, z_front, z_trac_rear,
        ax_cfg="6x4", sleeper=True, nose_semi=False, deflector=True, skip_rear_plate=True,
    )
    b.add(cyl(0.46, 0.48, 0.12, 16), "steel_dark", M(0, y_frame + 0.10, z_trac_rear + 0.45))

    tr_z1 = z_cab_b - 0.65
    tr_z0 = z_rear
    tr_len = tr_z1 - tr_z0
    tr_zc = 0.5 * (tr_z0 + tr_z1)
    rw = sp["wheel_r"]
    wx_r = Wd * 0.46 - 0.22
    tr_inner_dual_in = wx_r - 0.26 * 1.06 - 0.26 * 0.45
    tr_rail_x = max(0.22, min(box_w * 0.24, tr_inner_dual_in - 0.080))
    for i, tz in enumerate((tr_z0 + 1.25, tr_z0 + 2.55, tr_z0 + 3.85), 1):
        b.add(cyl(0.060, 0.060, box_w * 0.62, 10), "steel_dark", M(0, rw, tz, 0, 0, pi / 2))
        for sx, nm in ((1, "l"), (-1, "r")):
            B.wheel(f"wheel_t{i}{nm}", (sx * wx_r, rw, tz), rw, 0.26, style="heavy", dual=True, side=sx)
            _add_air_suspension_bellows(b, sx * max(0.18, tr_rail_x - 0.04), rw + 0.02, y_frame + 0.04, tz - 0.18, r_b=0.100)
            b.add(box(0.065, 0.065, 0.46), "steel_dark", M(sx * tr_rail_x, rw + 0.08, tz + 0.14, 0.16), flat=True)
            b.add(cyl(0.026, 0.026, max(0.12, y_frame + 0.08 - rw), 8), "steel_dark",
                  M(sx * tr_rail_x, 0.5 * (y_frame + 0.08 + rw), tz))
    t_bar_z0 = tr_z0 + 3.85 + rw + 0.18
    t_land_z = min(tr_z1 - 2.30, z_trac_rear - 1.25)
    t_bar_z1 = t_land_z - 0.18
    t_bar_zc = 0.5 * (t_bar_z0 + t_bar_z1)
    t_bar_len = t_bar_z1 - t_bar_z0
    _add_slung_spare_tire_cradle(b, rw, 0.24, 0.0, max(0.38, y_frame - 0.16), t_bar_zc - 0.45)
    _add_tucked_chock_blocks(b, 1, box_w * 0.425, y_frame + 0.04, t_bar_z0 + 0.30)
    for sx in (1, -1):
        b.add(box(0.11, 0.24, tr_len), "steel_dark", M(sx * tr_rail_x, y_frame + 0.14, tr_zc), flat=True)
        b.add(box(0.12, y_frame - 0.22, 0.12), "steel_dark", M(sx * (box_w * 0.30), 0.5 * (y_frame + 0.28), t_land_z), flat=True)
        b.add(box(max(0.10, box_w * 0.30 - tr_rail_x + 0.10), 0.09, 0.14), "steel_dark",
              M(sx * 0.5 * (box_w * 0.30 + tr_rail_x), y_frame + 0.06, t_land_z), flat=True)
        b.add(box(0.16, 0.04, 0.18), "steel_dark", M(sx * (box_w * 0.30), 0.30, t_land_z), flat=True)
        # Trailer tridem rubber fender arch + weighted ribbed rear mudflap with reflective chevrons
        b.add(box(0.54, 0.045, 3.85), "rubber", M(sx * wx_r, rw + rw + 0.06, tr_z0 + 2.55), flat=True)
        flap_z = tr_z0 + 1.25 - rw - 0.18
        _add_ribbed_mudflap(b, sx * wx_r, max(0.16, rw * 0.36), rw + rw * 0.46, flap_z, width=0.52, chevron=True)
        # Twin-rail trailer side aluminum underrun protection bars bridged directly to tr_rail_x
        tr_by_lo = max(0.38, y_frame - 0.28)
        tr_by_hi = max(0.54, y_frame - 0.12)
        for by in (tr_by_lo, tr_by_hi):
            b.add(hs_bevel(box(0.034, 0.085, t_bar_len), 0.008, 2), "alu", M(sx * (box_w * 0.46), by, t_bar_zc))
        for sz_b in (t_bar_z0 + t_bar_len * 0.22, t_bar_zc, t_bar_z1 - t_bar_len * 0.22):
            b.add(box(0.056, 0.28, 0.045), "steel_dark", M(sx * (box_w * 0.455), max(0.46, y_frame - 0.20), sz_b), flat=True)
            b.add(box(max(0.08, box_w * 0.462 - tr_rail_x), 0.045, 0.045), "steel_dark",
                  M(sx * 0.5 * (box_w * 0.462 + tr_rail_x), tr_by_hi - 0.03, sz_b), flat=True)
            b.add(box(0.055, max(0.08, (y_frame + 0.06) - (tr_by_hi - 0.05)), 0.055), "steel_dark",
                  M(sx * tr_rail_x, 0.5 * (y_frame + 0.06 + tr_by_hi - 0.05), sz_b), flat=True)
        for km in range(4):
            mz = t_bar_z0 + 0.35 + km * (t_bar_len - 0.70) / 3.0
            _add_side_marker_lamp(b, sx, sx * (box_w * 0.475), max(0.38, y_frame - 0.28), mz, w=0.070, h=0.030)
    # Vietnamese red/white diagonal reflective rear trailer bumper + steel rear crossmember beam + taillights + plate
    _add_vn_hazard_bumper(b, box_w * 0.92, max(0.36, y_frame - 0.26), tr_z0 + 0.04, depth=0.10)
    b.add(box(box_w * 0.94, 0.18, 0.10), "steel_dark", M(0, y_frame + 0.02, tr_z0 + 0.060), flat=True)
    for sx in (1, -1):
        _add_truck_led_taillight(b, sx, sx * (box_w * 0.36), y_frame - 0.02, tr_z0 + 0.025, w=0.36, h=0.115)
    b.add(box(0.35, 0.180, 0.016), "plastic_black", M(0, y_frame - 0.03, tr_z0 + 0.012), flat=True)
    B.plate("R", (0.0, y_frame - 0.03, tr_z0 - 0.002), rot=(0.0, pi, 0.0), size=(0.33, 0.165))
    _add_rear_plate_lamp_hood(b, 0.0, y_frame + 0.060, tr_z0 - 0.002)
    _add_dock_bump_stops(b, box_w, y_frame + 0.13, tr_z0 + 0.02, rail_x=tr_rail_x)

    c_z0, c_z1 = tr_z0 + 0.08, tr_z0 + 12.15
    c_len = c_z1 - c_z0
    c_zc = 0.5 * (c_z0 + c_z1)
    cy0 = y_frame + 0.28
    _add_tractor_suzie_hoses(b, y_frame, z_cab_b, c_z1, cy0)
    cy1 = H - 0.02
    ch = cy1 - cy0
    # Recessed container floor/side wall skin inside heavier longitudinal top/bottom rails so 38mm corrugations read crisply
    x_skin = box_w * 0.5 - 0.024
    x_rail = box_w * 0.5 + 0.014
    b.add(box(box_w - 0.04, 0.06, c_len), "wood_weathered", M(0, cy0 + 0.03, c_zc), flat=True)
    b.add(box(box_w - 0.02, 0.075, c_len), "paint", M(0, cy1 - 0.035, c_zc), flat=True, tint=1)
    b.add(box(box_w - 0.06, ch - 0.06, 0.05), "paint", M(0, 0.5 * (cy0 + cy1), c_z1 - 0.035), flat=True, tint=1)
    # Front bulkhead vertical steel corrugations
    n_frib = 8
    f_span = box_w - 0.26
    for kf in range(n_frib):
        fx = -f_span * 0.5 + (kf + 0.5) * (f_span / n_frib)
        b.add(box(0.08, ch - 0.18, 0.028), "paint", M(fx, 0.5 * (cy0 + cy1), c_z1 - 0.004), flat=True, tint=1)
    for sx in (1, -1):
        b.add(box(0.048, ch - 0.12, c_len - 0.12), "paint", M(sx * (x_skin - 0.022), 0.5 * (cy0 + cy1), c_zc), flat=True, tint=1)
        # Heavy longitudinal upper header & lower sill container rails + front/rear structural corner posts
        b.add(box(0.095, 0.095, c_len - 0.14), "paint", M(sx * (x_rail - 0.045), cy1 - 0.045, c_zc), flat=True, tint=1)
        b.add(box(0.095, 0.110, c_len - 0.14), "paint", M(sx * (x_rail - 0.045), cy0 + 0.050, c_zc), flat=True, tint=1)
        b.add(box(0.110, ch - 0.16, 0.130), "paint", M(sx * (x_rail - 0.052), 0.5 * (cy0 + cy1), c_z0 + 0.065), flat=True, tint=1)
        b.add(box(0.110, ch - 0.16, 0.130), "paint", M(sx * (x_rail - 0.052), 0.5 * (cy0 + cy1), c_z1 - 0.065), flat=True, tint=1)
        # Deep 38mm watertight ISO corrugated trapezoidal side ribs inside the frame rails
        _add_corrugated_panel_x(b, sx * x_skin, sx, cy0 + 0.10, cy1 - 0.09, c_z0 + 0.16, c_z1 - 0.16,
                                pitch=0.21, depth=0.038, mat="paint", tint=1)
        for km in range(5):
            mz = c_z0 + 0.65 + km * (c_len - 1.30) / 4.0
            _add_side_marker_lamp(b, sx, sx * (x_rail + 0.002), cy0 + 0.04, mz, w=0.068, h=0.028)
        # Detailed ISO 1161 corner twist-lock castings (chamfered steel block + dark aperture pockets + chassis twist-locks)
        for cz in (c_z0 + 0.08, c_z1 - 0.08):
            is_rear = cz < c_zc
            cz_face = cz - 0.092 if is_rear else cz + 0.092
            for cy in (cy0 + 0.085, cy1 - 0.085):
                cx_cast = sx * (x_rail - 0.050)
                b.add(hs_bevel(box(0.160, 0.172, 0.184), 0.010, 2), "steel_dark", M(cx_cast, cy, cz))
                # Outer side & end recessed oval/stadium ISO twist-lock apertures
                b.add(box(0.016, 0.088, 0.058), "#090b0f", M(sx * (x_rail + 0.026), cy, cz), flat=True)
                b.add(box(0.022, 0.108, 0.080), "steel", M(sx * (x_rail + 0.018), cy, cz), flat=True)
                b.add(box(0.058, 0.088, 0.016), "#090b0f", M(cx_cast, cy, cz_face), flat=True)
                b.add(box(0.080, 0.108, 0.022), "steel", M(cx_cast, cy, cz_face - (-0.008 if is_rear else 0.008)), flat=True)
                if cy > cy0 + 0.5:
                    b.add(box(0.064, 0.016, 0.096), "#090b0f", M(cx_cast, cy + 0.084, cz), flat=True)
            # Bottom trailer bolster outrigger + yellow twist-lock collar + articulated locking lever handle
            b.add(box(0.24, 0.085, 0.22), "steel_dark", M(sx * (x_rail - 0.07), cy0 - 0.045, cz), flat=True)
            b.add(cyl(0.048, 0.054, 0.060, 10), "sign_yellow", M(sx * (x_rail - 0.050), cy0 - 0.018, cz))
            b.add(cyl(0.011, 0.011, 0.11, 8), "chrome", M(sx * (x_rail + 0.015), cy0 - 0.055, cz, 0.0, 0.0, pi / 2))
            b.add(box(0.020, 0.105, 0.024), "sign_red", M(sx * (x_rail + 0.055), cy0 - 0.095, cz, 0.0, 0.0, sx * 0.22), flat=True)
    _add_corrugated_roof_y(b, -box_w * 0.45, box_w * 0.45, cy1, c_z0 + 0.18, c_z1 - 0.18, pitch=0.26, depth=0.014, mat="paint", tint=1)
    _add_cargo_barn_doors(B, box_w, cy0 + 0.05, cy1 - 0.05, c_z0 + 0.03, mat="paint", tint=1, twin_rods=True, ribbed=True)


def _build_dump_truck(B, sp):
    """Build 8x4 Howo 4 chân Dump Truck with hinged lifting dump_bed & telescoping 2-stage hydraulic ram."""
    L, Wd, H = sp["dims_m"]
    box_w = Wd * 0.94
    b, _, _, y_frame, _, zr, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 2.05, L * 0.5 - 0.03, -L * 0.5 + 0.03,
        ax_cfg="8x4", sleeper=True, nose_semi=False, deflector=False,
    )
    _add_tucked_chock_blocks(b, 1, Wd * 0.425, y_frame - 0.01, zr + 0.68 + sp["wheel_r"] + 0.38)
    z_b1 = z_cab_b - 0.18
    z_b0 = -L * 0.5 + 0.18
    b_len = z_b1 - z_b0
    b_zc = 0.5 * (z_b0 + z_b1)
    h_bed = y_frame + 0.18
    y_top = H - 0.06
    bed_h = y_top - h_bed

    z_hinge = z_b0 + 0.15
    d_z_ram = min(4.35, b_len * 0.70)
    z_bed_ram = z_hinge + d_z_ram
    y_bed_ram = h_bed + 0.06
    # Exact 2-bar collinear hydraulic hoist between chassis trunnion and dump bed floor bracket
    open_ang = -0.52
    dy_open = 0.06 * cos(open_ang) - d_z_ram * sin(open_ang)
    dz_open = 0.06 * sin(open_ang) + d_z_ram * cos(open_ang)
    y_bed_open = h_bed + dy_open
    z_bed_open = z_hinge + dz_open
    z_chas_ram = z_bed_open - 0.85
    y_chas_ram = y_frame - 0.04

    ang_closed = atan2(z_bed_ram - z_chas_ram, y_bed_ram - y_chas_ram)
    ang_open = atan2(z_bed_open - z_chas_ram, y_bed_open - y_chas_ram)
    dist_closed = hypot(z_bed_ram - z_chas_ram, y_bed_ram - y_chas_ram)
    dist_open = hypot(z_bed_open - z_chas_ram, y_bed_open - y_chas_ram)
    barrel_len = min(dist_closed - 0.06, dist_open * 0.55)
    piston_len = min(dist_closed - 0.06, dist_open * 0.62)

    # Twin chassis trunnion barrels (`dump_ram`) + machined gland collars + hydraulic reservoir + lines
    b.add(cyl(0.060, 0.060, Wd * 0.50, 10), "steel_dark", M(0, y_chas_ram, z_chas_ram, 0, 0, pi / 2))
    b.add(hs_bevel(box(0.28, 0.26, 0.42), 0.025, 2), "steel_dark", M(Wd * 0.28, y_frame + 0.02, z_b1 - 0.26))
    b.add(cyl(0.024, 0.024, 0.035, 8), "chrome", M(Wd * 0.28, y_frame + 0.16, z_b1 - 0.16))
    ram_h = B.pivot("dump_ram", pos=(0.0, y_chas_ram, z_chas_ram),
                    extras={"joint": "special", "label": "Ty ben thủy lực", "openAxis": "x", "openAngle": ang_open - ang_closed})
    rp = ram_h.part()
    for sx in (1, -1):
        rx_ram = sx * 0.22
        rp.add(cyl(0.080, 0.094, barrel_len, 12), "steel_dark",
               M(rx_ram, y_chas_ram + 0.5 * barrel_len * cos(ang_closed),
                 z_chas_ram + 0.5 * barrel_len * sin(ang_closed), ang_closed))
        rp.add(cyl(0.098, 0.098, 0.065, 12), "alu",
               M(rx_ram, y_chas_ram + (barrel_len - 0.04) * cos(ang_closed),
                 z_chas_ram + (barrel_len - 0.04) * sin(ang_closed), ang_closed))
        rp.add(cyl(0.072, 0.072, 0.08, 10), "steel", M(rx_ram, y_chas_ram, z_chas_ram, 0, 0, pi / 2))

    # Dump bed pivot + collinear multi-stage telescoping chrome/steel piston (`dump_piston`)
    dh = B.pivot("dump_bed", pos=(0.0, h_bed, z_hinge),
                 extras={"joint": "special", "label": "Nâng ben", "openAxis": "x", "openAngle": open_ang})
    dp = dh.part()
    ph_rod = B.pivot("dump_piston", parent="dump_bed", pos=(0.0, 0.06, d_z_ram),
                     extras={"joint": "special", "label": "Piston ben", "openAxis": "x", "openAngle": (ang_open - ang_closed) - open_ang})
    pp = ph_rod.part()
    for sx in (1, -1):
        rx_ram = sx * 0.22
        pp.add(cyl(0.064, 0.072, piston_len * 0.58, 12), "steel",
               M(rx_ram, y_bed_ram - 0.29 * piston_len * cos(ang_closed),
                 z_bed_ram - 0.29 * piston_len * sin(ang_closed), ang_closed))
        pp.add(cyl(0.048, 0.056, piston_len, 12), "chrome",
               M(rx_ram, y_bed_ram - 0.5 * piston_len * cos(ang_closed),
                 z_bed_ram - 0.5 * piston_len * sin(ang_closed), ang_closed))
        pp.add(cyl(0.070, 0.070, 0.045, 10), "alu",
               M(rx_ram, y_bed_ram - 0.58 * piston_len * cos(ang_closed),
                 z_bed_ram - 0.58 * piston_len * sin(ang_closed), ang_closed))
    dp.add(cyl(0.058, 0.058, 0.62, 10), "steel_dark", M(0, y_bed_ram, z_bed_ram, 0, 0, pi / 2))
    # Visible front-bulkhead multi-stage steel hydraulic hoist column & protective doghouse collar behind cab
    dp.add(box(0.36, bed_h * 0.78, 0.16), "steel_dark", M(0, h_bed + bed_h * 0.44, z_b1 - 0.02), flat=True)
    dp.add(cyl(0.115, 0.125, bed_h * 0.72, 12), "steel", M(0, h_bed + bed_h * 0.42, z_b1 + 0.02))
    dp.add(cyl(0.082, 0.090, bed_h * 0.84, 12), "chrome", M(0, h_bed + bed_h * 0.48, z_b1 + 0.02))
    dp.add(box(0.32, 0.08, 0.18), "alu", M(0, h_bed + bed_h * 0.86, z_b1 + 0.01), flat=True)

    # Hollow heavy steel U-ribbed dump body + cab shield canopy + reinforced hinged rear dump tailgate
    dp.add(box(box_w - 0.08, 0.08, b_len), "steel_dark", M(0, h_bed + 0.04, b_zc), flat=True)
    dp.add(box(box_w - 0.06, bed_h, 0.07), "paint", M(0, h_bed + bed_h * 0.5, z_b1 - 0.035), flat=True, tint=1)
    dp.add(hs_bevel(box(box_w - 0.04, 0.08, 0.55), 0.012, 2), "paint", M(0, y_top, z_b1 + 0.22, -0.10), tint=1)
    th = B.pivot("trunk", parent="dump_bed", pos=(0.0, bed_h - 0.04, -0.11),
                 extras={"joint": "trunk", "trunkKind": "tailgate", "openAxis": "x", "openAngle": 0.72})
    tp = th.part()
    tp.add(box(box_w - 0.10, bed_h * 0.92, 0.06), "paint", M(0, h_bed + bed_h * 0.48, z_b0 + 0.03), flat=True, tint=1)
    tp.add(box(box_w - 0.08, 0.07, 0.08), "steel_dark", M(0, h_bed + bed_h * 0.92, z_b0 + 0.03), flat=True)
    for hy in (h_bed + bed_h * 0.26, h_bed + bed_h * 0.58):
        tp.add(box(box_w - 0.12, 0.065, 0.032), "paint", M(0, hy, z_b0 - 0.008), flat=True, tint=1)
    for kx in (-1, 0, 1):
        tp.add(box(0.075, bed_h * 0.86, 0.036), "paint", M(kx * (box_w * 0.30), h_bed + bed_h * 0.48, z_b0 - 0.010), flat=True, tint=1)
    for sx in (1, -1):
        # Upper tailgate hinge pivot ears + chrome pins + side lock bars
        dp.add(box(0.08, 0.14, 0.14), "steel_dark", M(sx * (box_w * 0.5 - 0.04), h_bed + bed_h * 0.93, z_b0 + 0.06), flat=True)
        tp.add(box(0.065, 0.13, 0.11), "steel_dark", M(sx * (box_w * 0.5 - 0.07), h_bed + bed_h * 0.92, z_b0 + 0.04), flat=True)
        tp.add(cyl(0.022, 0.022, 0.13, 8), "chrome", M(sx * (box_w * 0.5 - 0.06), h_bed + bed_h * 0.93, z_b0 + 0.04, 0, 0, pi / 2))
        tp.add(cyl(0.014, 0.014, bed_h * 0.72, 8), "galv", M(sx * (box_w * 0.5 - 0.05), h_bed + bed_h * 0.44, z_b0 - 0.018))
        _add_hazard_triangle_placard(tp, sx * (box_w * 0.36), h_bed + bed_h * 0.22, z_b0 - 0.022, size=0.17)
        dp.add(box(0.075, 0.095, 0.12), "steel_dark", M(sx * (box_w * 0.5 - 0.05), h_bed + 0.05, z_b0 + 0.06), flat=True)
        dp.add(box(0.06, bed_h, b_len), "paint", M(sx * (box_w * 0.5 - 0.04), h_bed + bed_h * 0.5, b_zc), flat=True, tint=1)
        dp.add(box(0.09, 0.08, b_len + 0.04), "paint", M(sx * (box_w * 0.5 - 0.03), y_top - 0.02, b_zc), flat=True, tint=1)
        for kz in range(5):
            rz = z_b0 + 0.20 + kz * (b_len - 0.40) / 4
            dp.add(box(0.09, bed_h, 0.11), "paint", M(sx * (box_w * 0.5 - 0.02), h_bed + bed_h * 0.5, rz), flat=True, tint=1)
        for lz in (z_b0 + 0.36, b_zc, z_b1 - 0.36):
            _add_side_marker_lamp(dp, sx, sx * (box_w * 0.5 + 0.004), h_bed + 0.10, lz, w=0.065, h=0.028)
    b.add(cyl(0.06, 0.06, box_w * 0.65, 10), "steel_dark", M(0, h_bed, z_hinge, 0, 0, pi / 2))


def _build_mixer_truck(B, sp):
    """Build 6x4 Sinotruk Howo Concrete Mixer Truck (`<= 9.2m` length, open hollow mouth with twin
    helical internal mixing paddles, flush exterior helix, roller cradle & flared funnel extension).
    """
    L, Wd, H = sp["dims_m"]
    rw = sp["wheel_r"]
    b, _, _, y_frame, _, zr, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 2.00, L * 0.5 - 0.03, -L * 0.5 + 0.06,
        ax_cfg="6x4", sleeper=True, nose_semi=False, deflector=False,
    )
    _add_tucked_chock_blocks(b, 1, Wd * 0.425, y_frame - 0.01, zr + 0.68 + rw + 0.38)
    wx_r = Wd * 0.46 - 0.22
    for sx in (1, -1):
        b.add(box(0.17, 0.22, 0.045), "steel_dark", M(sx * (Wd * 0.36), y_frame + 0.04, -L * 0.5 + 0.095), flat=True)
        _add_hazard_triangle_placard(b, sx * (Wd * 0.36), y_frame + 0.08, -L * 0.5 + 0.070, size=0.16)
        # Side-rail amber clearance marker lamps mounted along mixer rear fender skirts
        for mz in (zr - 0.85, zr + 0.85):
            b.add(box(0.04, 0.04, 0.12), "steel_dark", M(sx * (wx_r + 0.24), rw + rw + 0.06, mz), flat=True)
            _add_side_marker_lamp(b, sx, sx * (wx_r + 0.26), rw + rw + 0.06, mz, w=0.064, h=0.028)
    z_m1 = z_cab_b - 0.14
    z_m0 = -L * 0.5 + 0.58
    tilt = 0.18
    h_drum = y_frame + 1.18
    z_drum = 0.5 * (z_m1 - 0.25 + z_m0 + 0.35)
    outer_prof = [
        (0.56, -2.68),
        (0.92, -1.80),
        (1.15, -0.68),
        (1.16, 0.52),
        (0.92, 1.65),
        (0.46, 2.52),
        (0.0, 2.68),
    ]
    inner_prof = [
        (0.0, -1.35),
        (0.58, -1.65),
        (0.42, -2.28),
        (0.49, -2.68),
    ]
    drum_prof = inner_prof + outer_prof
    # Exact world-space rear mouth (-2.68) & roller track (-1.78) positions on drum axis
    wy_mouth = h_drum + 2.68 * sin(tilt)
    wz_mouth = z_drum - 2.68 * cos(tilt)
    wy_ring = h_drum + 1.78 * sin(tilt)
    wz_ring = z_drum - 1.78 * cos(tilt)
    r_ring = _interp_prof(outer_prof, -1.78) + 0.032

    # Subframe rails, front gearbox pedestal + pressurized wash-down water tank, rear roller A-frame & access ladder
    b.add(box(Wd * 0.46, 0.12, z_m1 - z_m0), "steel_dark", M(0, y_frame + 0.08, 0.5 * (z_m1 + z_m0)), flat=True)
    b.add(hs_bevel(box(0.75, 1.05, 0.50), 0.03, 2), "steel_dark", M(0, y_frame + 0.62, z_m1 - 0.26))
    y_tank = y_frame + 1.48
    z_tank = z_m1 + 0.02
    tank_prof = [
        (0.0, -0.66), (0.14, -0.64), (0.215, -0.58), (0.235, -0.48),
        (0.235, 0.48), (0.215, 0.58), (0.14, 0.64), (0.0, 0.66),
    ]
    b.add(lathe(tank_prof, 18), "alu", M(0, y_tank, z_tank, 0, 0, pi / 2))
    # Twin saddle cradle brackets + steel clamping straps + top pressure filler cap + sight gauge + washdown hose
    for sx_s in (-0.36, 0.36):
        b.add(box(0.06, 0.34, 0.34), "steel_dark", M(sx_s, y_tank - 0.24, z_tank), flat=True)
        b.add(cyl(0.242, 0.242, 0.036, 18), "steel_dark", M(sx_s, y_tank, z_tank, 0, 0, pi / 2))
    b.add(cyl(0.055, 0.055, 0.07, 10), "steel_dark", M(-0.18, y_tank + 0.24, z_tank))
    b.add(cyl(0.065, 0.060, 0.03, 10), "sign_red", M(-0.18, y_tank + 0.28, z_tank))
    b.add(cyl(0.024, 0.024, 0.06, 8), "brass", M(0.18, y_tank + 0.24, z_tank))
    # Clear/blue water-level sight tube on left (+X) domed tank head + coiled wash hose
    b.add(cyl(0.012, 0.012, 0.28, 8), "#2a78f0", M(0.66, y_tank, z_tank + 0.06))
    for sy_g in (-0.13, 0.13):
        b.add(box(0.05, 0.020, 0.024), "brass", M(0.635, y_tank + sy_g, z_tank + 0.06), flat=True)
    b.add(sweep([(0.56, y_tank - 0.16, z_tank - 0.08), (0.62, y_frame + 0.65, z_m1 - 0.34), (0.58, y_frame + 0.25, wz_ring + 0.45)], 0.014, 6), "rubber")
    # Rear steel access ladder & upper platform guardrail beside charging hopper (+X)
    lad_x = 0.54
    for dx_r in (-0.13, 0.13):
        b.add(cyl(0.015, 0.015, (wy_mouth + 0.32) - (y_frame + 0.05), 8), "steel_dark",
              M(lad_x + dx_r, 0.5 * (wy_mouth + 0.32 + y_frame + 0.05), wz_mouth - 0.16))
    for kr in range(6):
        ry_l = y_frame + 0.24 + kr * ((wy_mouth + 0.16 - y_frame - 0.24) / 5.0)
        b.add(cyl(0.010, 0.010, 0.26, 6), "alu", M(lad_x, ry_l, wz_mouth - 0.16, 0, 0, pi / 2))
    b.add(box(0.34, 0.026, 0.32), "galv", M(lad_x - 0.04, wy_mouth + 0.22, wz_mouth - 0.14), flat=True)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.42, y_frame + 0.12, wz_ring + 0.72), (sx * 0.46, wy_ring - r_ring * 0.68, wz_ring)], 0.056, 6), "steel_dark")
        b.add(sweep([(sx * 0.42, y_frame + 0.12, wz_mouth - 0.16), (sx * 0.46, wy_ring - r_ring * 0.68, wz_ring)], 0.056, 6), "steel_dark")
        b.add(cyl(0.11, 0.11, 0.12, 10), "steel_dark", M(sx * 0.46, wy_ring - r_ring * 0.70, wz_ring, 0, 0, pi / 2))
    # Rear roller cradle crossbeam + flared charging hopper funnel extension + open U-channel chute with machined hinge
    b.add(box(1.06, 0.14, 0.16), "steel_dark", M(0, wy_ring - r_ring * 0.78, wz_ring), flat=True)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.44, wy_ring - r_ring * 0.76, wz_ring), (sx * 0.26, wy_mouth - 0.14, wz_mouth - 0.08)], 0.042, 6), "steel_dark")
    # Open-top flared charging funnel hopper & upper funnel extension rim above rear drum mouth
    funnel_prof = [
        (0.0, -0.22), (0.14, -0.18), (0.28, 0.08), (0.37, 0.24),
        (0.40, 0.24), (0.31, 0.08), (0.18, -0.24), (0.0, -0.26),
    ]
    b.add(lathe(funnel_prof, 16), "steel_dark", M(0, wy_mouth + 0.44, wz_mouth - 0.18, -0.22))
    from vehicles.core import _revolve_ring_x
    ext_prof = [(0.365, -0.02), (0.395, 0.10), (0.425, 0.10), (0.395, -0.02)]
    b.add(_revolve_ring_x(ext_prof, 16), "#d46624", M(0, wy_mouth + 0.674, wz_mouth - 0.232, -0.22, 0, pi / 2))
    b.add(hs_bevel(box(0.24, 0.14, 0.30), 0.018, 2), "steel_dark", M(0, wy_mouth + 0.20, wz_mouth - 0.06, 0.36))

    # Open U-channel concrete discharge chute + swivel kingpin yoke + machined side-clevis fold hinge
    def _add_u_chute(w_ch, h_ch, l_ch, t_ch, wm_ch, mat_ch):
        b.add(box(w_ch, t_ch, l_ch), mat_ch, wm_ch @ M(0, -h_ch * 0.5, 0), flat=True)
        for sx_c in (1, -1):
            b.add(box(t_ch, h_ch, l_ch), mat_ch, wm_ch @ M(sx_c * (w_ch * 0.5 - t_ch * 0.5), 0.0, 0), flat=True)
            b.add(box(t_ch * 1.5, t_ch * 0.9, l_ch), "alu", wm_ch @ M(sx_c * (w_ch * 0.5 + t_ch * 0.2), h_ch * 0.5, 0), flat=True)

    ch_ang = -0.54
    ch_piv_y = wy_mouth - 0.16
    ch_piv_z = wz_mouth - 0.08
    ch_len = 0.72
    ch_end_y = ch_piv_y + ch_len * sin(ch_ang)
    ch_end_z = ch_piv_z - ch_len * cos(ch_ang)
    # Swivel turret yoke & hydraulic chute-elevation jack under main chute
    b.add(cyl(0.068, 0.075, 0.18, 12), "steel_dark", M(0, ch_piv_y + 0.04, ch_piv_z + 0.04))
    b.add(box(0.32, 0.10, 0.14), "steel_dark", M(0, ch_piv_y - 0.02, ch_piv_z + 0.02), flat=True)
    b.add(cyl(0.036, 0.042, 0.26, 8), "steel_dark", M(0, ch_piv_y - 0.22, ch_piv_z - 0.10, 0.62))
    b.add(cyl(0.022, 0.022, 0.22, 8), "chrome", M(0, ch_piv_y - 0.12, ch_piv_z - 0.20, 0.62))
    _add_u_chute(0.30, 0.13, ch_len, 0.022, M(0, 0.5 * (ch_piv_y + ch_end_y), 0.5 * (ch_piv_z + ch_end_z), ch_ang), "steel_dark")

    ex_ang = -0.42
    ex_len = 0.48
    ex_end_y = ch_end_y + ex_len * sin(ex_ang)
    ex_end_z = ch_end_z - ex_len * cos(ex_ang)
    _add_u_chute(0.25, 0.11, ex_len, 0.020, M(0, 0.5 * (ch_end_y + ex_end_y), 0.5 * (ch_end_z + ex_end_z), ex_ang), "#d46624")
    # Twin machined hinge clevis cheek plates, stepped chrome hinge shaft, collars & side clamp wingnut
    for sx_h in (1, -1):
        b.add(hs_bevel(box(0.024, 0.115, 0.135), 0.005, 2), "steel", M(sx_h * 0.155, ch_end_y + 0.01, ch_end_z))
        b.add(cyl(0.032, 0.032, 0.030, 10), "alu", M(sx_h * 0.172, ch_end_y + 0.01, ch_end_z, 0, 0, pi / 2))
    b.add(cyl(0.018, 0.018, 0.37, 10), "chrome", M(0, ch_end_y + 0.01, ch_end_z, 0, 0, pi / 2))
    b.add(box(0.024, 0.095, 0.030), "sign_red", M(0.192, ch_end_y + 0.035, ch_end_z, 0.35), flat=True)
    b.add(cyl(0.016, 0.016, 0.42, 8), "chrome", M(0.16, wy_mouth - 0.16, wz_mouth - 0.22, 0.32))

    mh = B.pivot("mixer_drum", pos=(0.0, h_drum, z_drum), rot=(tilt, 0.0, 0.0),
                 extras={"joint": "special", "label": "Xoay bồn trộn", "openAxis": "z", "openAngle": 6.283})
    mp = mh.part()
    mp.add(lathe(drum_prof, 32), "paint", M(0, h_drum, z_drum, pi / 2 + tilt), tint=1)
    # Bolted inspection manhole hatch cover & structural belly weld bands on mixer drum
    for z_band in (-0.68, 0.52):
        rb = _interp_prof(outer_prof, z_band) + 0.016
        band_pts = [(rb * cos(2 * pi * k / 20), h_drum + rb * sin(2 * pi * k / 20) * cos(tilt) - z_band * sin(tilt),
                     z_drum + rb * sin(2 * pi * k / 20) * sin(tilt) + z_band * cos(tilt)) for k in range(21)]
        mp.add(sweep(band_pts, 0.016, 6), "steel_dark")
    z_man = -0.10
    t_man = (z_man - (-2.54)) / 4.90
    ang_man = 0.5 * pi + t_man * 3.8 * pi
    r_man = _interp_prof(outer_prof, z_man) + 0.012
    mx_h = r_man * cos(ang_man)
    my_h = h_drum + r_man * sin(ang_man) * cos(tilt) - z_man * sin(tilt)
    mz_h = z_drum + r_man * sin(ang_man) * sin(tilt) + z_man * cos(tilt)
    mp.add(cyl(0.20, 0.22, 0.045, 14), "steel_dark", M(mx_h, my_h, mz_h, tilt, 0.0, ang_man - pi / 2))
    mp.add(cyl(0.17, 0.17, 0.052, 14), "#d46624", M(mx_h + 0.008 * cos(ang_man), my_h + 0.008 * sin(ang_man) * cos(tilt), mz_h + 0.008 * sin(ang_man) * sin(tilt), tilt, 0.0, ang_man - pi / 2))

    # Twin helical spiral internal mixing paddles extending crisply out to the open rear drum mouth
    inner_lut = [(0.58, -1.50), (0.58, -1.65), (0.42, -2.28), (0.49, -2.68)]
    for phase in (0.0, pi):
        paddle_secs = []
        for k in range(21):
            t = k / 20.0
            zz_loc = -1.52 - t * 1.14
            r_wall = _interp_prof(inner_lut, zz_loc)
            r_tip = max(0.16, r_wall - 0.17)
            ang = phase + t * 2.6 * pi
            ca, sa = cos(ang), sin(ang)
            tx, ty = -sa * 0.014, ca * 0.014
            sec = []
            for rr, off in ((r_wall + 0.01, -1.0), (r_tip, -1.0), (r_tip, 1.0), (r_wall + 0.01, 1.0)):
                lx = rr * ca + tx * off
                ly = rr * sa + ty * off
                lz = zz_loc + off * 0.012
                wy = h_drum + ly * cos(tilt) - lz * sin(tilt)
                wz = z_drum + ly * sin(tilt) + lz * cos(tilt)
                sec.append((lx, wy, wz))
            paddle_secs.append(sec)
        mp.add(_recalc_outward(loft(paddle_secs, caps=True)), "steel", flat=True)

    # Twin sculpted 3D rectangular-beveled exterior helical spiral drum fins wrapping cleanly onto outer drum shell
    n_hel = 64
    for phase in (0.0, pi):
        fin_secs = []
        base_pts = []
        for k in range(n_hel + 1):
            t = k / n_hel
            zz_loc = -2.54 + t * 4.90
            r_surf = _interp_prof(outer_prof, zz_loc)
            ang = phase + t * 3.8 * pi
            ca, sa = cos(ang), sin(ang)
            ur_y = sa * cos(tilt)
            ur_z = sa * sin(tilt)
            bx, by, bz = r_surf * ca, h_drum + r_surf * sa * cos(tilt) - zz_loc * sin(tilt), z_drum + r_surf * sa * sin(tilt) + zz_loc * cos(tilt)
            base_pts.append((bx, by, bz))
            r_in = r_surf - 0.024
            r_out = r_surf + 0.068
            w_in = 0.028
            w_out = 0.020
            fin_secs.append([
                (r_in * ca, h_drum + r_in * ur_y - (zz_loc - w_in) * sin(tilt), z_drum + r_in * ur_z + (zz_loc - w_in) * cos(tilt)),
                (r_in * ca, h_drum + r_in * ur_y - (zz_loc + w_in) * sin(tilt), z_drum + r_in * ur_z + (zz_loc + w_in) * cos(tilt)),
                (r_out * ca, h_drum + r_out * ur_y - (zz_loc + w_out) * sin(tilt), z_drum + r_out * ur_z + (zz_loc + w_out) * cos(tilt)),
                (r_out * ca, h_drum + r_out * ur_y - (zz_loc - w_out) * sin(tilt), z_drum + r_out * ur_z + (zz_loc - w_out) * cos(tilt)),
            ])
        mp.add(_recalc_outward(loft(fin_secs, caps=True)), "#d46624", flat=True)
    # Rear roller track ring hugging the drum directly over the A-frame rollers
    ring_pts = []
    for k in range(21):
        a = 2 * pi * k / 20
        lx, ly, lz = r_ring * cos(a), r_ring * sin(a), -1.78
        ring_pts.append((lx, h_drum + ly * cos(tilt) - lz * sin(tilt), z_drum + ly * sin(tilt) + lz * cos(tilt)))
    mp.add(sweep(ring_pts, 0.036, 6), "steel_dark")


def _build_garbage_truck(B, sp):
    """Build Hino Urban Garbage Compactor Truck with lifting rear `compactor` hopper."""
    L, Wd, H = sp["dims_m"]
    box_w = Wd * 0.94
    b, _, _, y_frame, _, _, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 1.80, L * 0.5 - 0.03, -L * 0.5 + 0.03,
        ax_cfg="4x2", sleeper=False, nose_semi=False, deflector=False, beacon=True, spare_mid=True,
    )
    z_b1 = z_cab_b - 0.14
    z_hop_hinge = -L * 0.5 + 1.05
    b_len = z_b1 - z_hop_hinge
    b_zc = 0.5 * (z_b1 + z_hop_hinge)
    y0 = y_frame + 0.08
    y_top = H - 0.04
    bh = y_top - y0

    b.add(hs_bevel(box(box_w - 0.06, bh, b_len), 0.04, 2), "paint", M(0, 0.5 * (y0 + y_top), b_zc), tint=1)
    for sx in (1, -1):
        for kz in range(4):
            rz = z_hop_hinge + 0.25 + kz * (b_len - 0.50) / 3
            b.add(box(0.04, bh - 0.16, 0.08), "paint", M(sx * (box_w * 0.5 - 0.015), 0.5 * (y0 + y_top), rz), flat=True, tint=1)
        b.add(box(0.02, 0.10, b_len * 0.85), "sign_yellow", M(sx * (box_w * 0.5 - 0.015), y0 + 0.22, b_zc), flat=True)
        b.add(box(0.028, 0.048, b_len * 0.92), "steel_dark", M(sx * (box_w * 0.5 - 0.024), y0 + 0.09, b_zc), flat=True)
        # Upper body-to-tailgate hydraulic lift trunnion bracket + steel hardline hydraulic tubing
        b.add(box(0.075, 0.085, 0.14), "steel_dark", M(sx * (box_w * 0.45), y_top - 0.08, z_hop_hinge + 0.14), flat=True)
        b.add(cyl(0.024, 0.024, 0.08, 8), "chrome", M(sx * (box_w * 0.45), y_top - 0.08, z_hop_hinge + 0.12, 0, 0, pi / 2))
        b.add(sweep([
            (sx * (box_w * 0.47), y_top - 0.08, z_b1 - 0.16),
            (sx * (box_w * 0.47), y_top - 0.08, z_hop_hinge + 0.10),
        ], 0.011, 6), "alu")
        for lz in (z_hop_hinge + 0.35, b_zc, z_b1 - 0.35):
            _add_side_marker_lamp(b, sx, sx * (box_w * 0.5 - 0.010), y0 + 0.09, lz, w=0.064, h=0.028)

    ch = B.pivot("compactor", pos=(0.0, y_top - 0.06, z_hop_hinge),
                 extras={"joint": "trunk", "trunkKind": "hatch", "openAxis": "x", "openAngle": 0.72})
    cp = ch.part()
    cg = ch.glass()
    hop_z0 = -L * 0.5 + 0.06
    cp.add(hs_subd(loft([
        rsec(box_w - 0.14, y0 + 0.12, y_top - 0.42, hop_z0, 0.08),
        rsec(box_w - 0.08, y0 - 0.02, y_top - 0.02, z_hop_hinge, 0.08),
    ]), 1, 0.012), "paint", tint=1)
    cp.add(box(box_w * 0.78, 0.22, 0.34), "steel_dark", M(0, y0 + 0.14, hop_z0 + 0.14), flat=True)
    cp.add(box(box_w * 0.76, 0.055, 0.08), "sign_yellow", M(0, y0 + 0.25, hop_z0 + 0.02), flat=True)
    for sx in (1, -1):
        # Twin rear worker riding step platforms & vertical grab poles
        cp.add(box(0.24, 0.04, 0.22), "steel_dark", M(sx * (box_w * 0.36), y0 - 0.04, hop_z0 + 0.14), flat=True)
        cp.add(cyl(0.018, 0.018, 0.75, 8), "chrome", M(sx * (box_w * 0.45), y0 + 0.52, hop_z0 + 0.08))
        _add_hazard_triangle_placard(cp, sx * (box_w * 0.36), y0 + 0.36, hop_z0 - 0.008, size=0.16)
        # Twin prominent inclined hopper compaction hydraulic rams along side channels (`sx = ±1`)
        ram_x = sx * (box_w * 0.475)
        p_top = (ram_x, y_top - 0.32, z_hop_hinge - 0.12)
        p_bot = (ram_x, y0 + 0.42, hop_z0 + 0.20)
        dy_r, dz_r = p_top[1] - p_bot[1], p_top[2] - p_bot[2]
        ang_r = atan2(dz_r, dy_r)
        len_r = hypot(dy_r, dz_r)
        # Upper trunnion clevis & lower packer-arm pivot lug
        cp.add(hs_bevel(box(0.11, 0.14, 0.15), 0.012, 2), "steel_dark", M(*p_top))
        cp.add(hs_bevel(box(0.11, 0.14, 0.15), 0.012, 2), "steel_dark", M(*p_bot))
        cp.add(cyl(0.022, 0.022, 0.14, 8), "chrome", M(*p_top, 0, 0, pi / 2))
        cp.add(cyl(0.022, 0.022, 0.14, 8), "chrome", M(*p_bot, 0, 0, pi / 2))
        # Outer cylinder barrel (upper 56% of stroke) + machined aluminum gland collar + hard-chrome piston rod (lower 48%)
        cyl_l = len_r * 0.56
        rod_l = len_r * 0.48
        cy_bar = p_top[1] - 0.5 * cyl_l * (dy_r / len_r)
        cz_bar = p_top[2] - 0.5 * cyl_l * (dz_r / len_r)
        cp.add(cyl(0.056, 0.060, cyl_l, 12), "steel_dark", M(ram_x, cy_bar, cz_bar, ang_r))
        gy_c = p_top[1] - cyl_l * (dy_r / len_r)
        gz_c = p_top[2] - cyl_l * (dz_r / len_r)
        cp.add(cyl(0.064, 0.064, 0.055, 12), "alu", M(ram_x, gy_c, gz_c, ang_r))
        cy_rod = p_bot[1] + 0.5 * rod_l * (dy_r / len_r)
        cz_rod = p_bot[2] + 0.5 * rod_l * (dz_r / len_r)
        cp.add(cyl(0.036, 0.036, rod_l, 12), "chrome", M(ram_x, cy_rod, cz_rod, ang_r))
        # Hydraulic rubber jumper hoses connecting cylinder port into hopper bulkhead
        cp.add(sweep([
            (ram_x - sx * 0.03, p_top[1] - 0.10, p_top[2] - 0.05),
            (ram_x + sx * 0.03, p_top[1] - 0.04, p_top[2] - 0.14),
            (ram_x - sx * 0.05, p_top[1] + 0.05, p_top[2] - 0.02),
        ], 0.011, 6), "rubber")

    # Rear upper warning beacon bar + twin rotating amber strobe beacons & brush guard above compactor brow
    z_rb = z_hop_hinge - 0.16
    y_rb = y_top - 0.02
    rb_w = box_w * 0.78
    cp.add(box(rb_w, 0.030, 0.16), "steel_dark", M(0, y_rb, z_rb), flat=True)
    for sx_b in (-1, 1):
        cp.add(box(0.05, 0.075, 0.12), "steel_dark", M(sx_b * rb_w * 0.36, y_rb - 0.045, z_rb), flat=True)
        bx_st = sx_b * rb_w * 0.44
        cp.add(cyl(0.068, 0.074, 0.032, 12), "plastic_black", M(bx_st, y_rb + 0.024, z_rb))
        cp.add(cyl(0.044, 0.050, 0.068, 12), "lens_amber", M(bx_st, y_rb + 0.056, z_rb))
        cg.add(cyl(0.058, 0.064, 0.088, 12), "glass", M(bx_st, y_rb + 0.066, z_rb))
    # Central rear amber/red LED traffic-advisor lightbar + protective steel guard rail
    cp.add(hs_bevel(box(rb_w * 0.62, 0.070, 0.115), 0.010, 2), "plastic_black", M(0, y_rb + 0.048, z_rb))
    for kb in range(-2, 3):
        bmat = "lens_red" if abs(kb) == 1 else "lens_amber"
        cp.add(box(0.11, 0.044, 0.022), bmat, M(kb * (rb_w * 0.11), y_rb + 0.048, z_rb - 0.054), flat=True)
    cp.add(sweep([(-rb_w * 0.50, y_rb + 0.01, z_rb - 0.085), (-rb_w * 0.48, y_rb + 0.115, z_rb - 0.085),
                  (rb_w * 0.48, y_rb + 0.115, z_rb - 0.085), (rb_w * 0.50, y_rb + 0.01, z_rb - 0.085)], 0.010, 6), "steel_dark")


def _build_crane_truck(B, sp):
    """Build Hyundai / Hino Knuckle-Boom Crane Truck reaching ~3.23m height with articulated
    telescoping outer jib (`crane_jib`) and gravity-plumb vertical hook (`crane_hook`).
    """
    L, Wd, H = sp["dims_m"]
    box_w = Wd * 0.94
    b, _, _, y_frame, _, zr, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 1.85, L * 0.5 - 0.03, -L * 0.5 + 0.03,
        ax_cfg="4x2", sleeper=False, nose_semi=False, deflector=False, beacon=True,
    )
    _add_tucked_chock_blocks(b, 1, Wd * 0.425, y_frame + 0.02, zr + sp["wheel_r"] + 0.34)
    z_crane = z_cab_b - 0.48
    z_b1 = z_crane - 0.45
    z_b0 = -L * 0.5 + 0.06
    b_len = z_b1 - z_b0
    b_zc = 0.5 * (z_b0 + z_b1)
    y_bed = y_frame + 0.18
    side_h = 0.46

    # Front telescoping crane stabilizer outriggers + multi-layered articulated outrigger pads + rear stabilizer jacks
    b.add(box(box_w * 0.86, 0.18, 0.26), "steel_dark", M(0, y_frame + 0.08, z_crane), flat=True)
    b.add(box(box_w * 0.94, 0.14, 0.20), "sign_yellow", M(0, y_frame + 0.08, z_crane), flat=True)
    for sx in (1, -1):
        ox = sx * (box_w * 0.45)
        b.add(cyl(0.082, 0.088, 0.44, 12), "steel_dark", M(ox, y_frame - 0.02, z_crane))
        b.add(cyl(0.094, 0.094, 0.045, 12), "alu", M(ox, y_frame - 0.23, z_crane))
        b.add(cyl(0.056, 0.056, 0.16, 12), "chrome", M(ox, y_frame - 0.31, z_crane))
        b.add(sphere(0.046, 10, 6), "steel", M(ox, y_frame - 0.36, z_crane))
        # Articulated ribbed steel & yellow hazard-striped outrigger foot pad + rubber sole + grab handle
        b.add(hs_bevel(box(0.30, 0.048, 0.30), 0.008, 2), "sign_yellow", M(ox, y_frame - 0.39, z_crane))
        b.add(box(0.24, 0.028, 0.24), "steel_dark", M(ox, y_frame - 0.36, z_crane), flat=True)
        b.add(box(0.31, 0.018, 0.31), "rubber", M(ox, y_frame - 0.42, z_crane), flat=True)
        b.add(box(0.022, 0.018, 0.12), "chrome", M(ox + sx * 0.155, y_frame - 0.39, z_crane), flat=True)
    # Rear auxiliary stabilizer outrigger jack legs & foot pads flanking rear chassis frame
    z_ost_r = z_b0 + 0.16
    b.add(box(box_w * 0.78, 0.12, 0.18), "steel_dark", M(0, y_frame - 0.02, z_ost_r), flat=True)
    for sx in (1, -1):
        ox_r = sx * (box_w * 0.40)
        b.add(cyl(0.058, 0.064, 0.30, 10), "steel_dark", M(ox_r, y_frame - 0.10, z_ost_r))
        b.add(cyl(0.040, 0.040, 0.12, 10), "chrome", M(ox_r, y_frame - 0.26, z_ost_r))
        b.add(hs_bevel(box(0.24, 0.040, 0.24), 0.006, 2), "sign_yellow", M(ox_r, y_frame - 0.32, z_ost_r))
        b.add(box(0.25, 0.016, 0.25), "rubber", M(ox_r, y_frame - 0.345, z_ost_r), flat=True)
    # Hydraulic stabilizer & crane control-valve bank consoles cleanly outboard on +X (main 6-spool) & -X (2-spool aux)
    vx_m = box_w * 0.485
    vy_m = y_frame + 0.23
    # Mounting bracket tying chassis/outrigger cross-beam to outboard +X operator valve console
    b.add(box(0.14, 0.040, 0.44), "steel_dark", M(box_w * 0.45, vy_m - 0.075, z_crane), flat=True)
    b.add(hs_bevel(box(0.105, 0.13, 0.46), 0.008, 2), "steel_dark", M(vx_m, vy_m, z_crane))
    b.add(box(0.112, 0.022, 0.45), "sign_yellow", M(vx_m + 0.006, vy_m + 0.056, z_crane), flat=True)
    # Sectional spool bank dividers, tie-rod flange end plates & tubular lever guard hoop
    for sz_end in (-0.235, 0.235):
        b.add(box(0.118, 0.145, 0.018), "alu", M(vx_m, vy_m, z_crane + sz_end), flat=True)
        b.add(cyl(0.010, 0.010, 0.028, 6), "brass", M(vx_m + 0.02, vy_m + 0.03, z_crane + sz_end, pi / 2))
    b.add(sweep([
        (vx_m - 0.02, vy_m + 0.06, z_crane - 0.24),
        (vx_m + 0.055, vy_m + 0.24, z_crane - 0.24),
        (vx_m + 0.055, vy_m + 0.24, z_crane + 0.24),
        (vx_m - 0.02, vy_m + 0.06, z_crane + 0.24),
    ], 0.010, 6), "steel_dark")
    for kl in range(6):
        lz = z_crane - 0.18 + kl * 0.072
        is_stab = kl < 2  # Forward 2 levers operate left/right hydraulic stabilizer jacks (red safety knobs)
        b.add(box(0.112, 0.136, 0.010), "#15171c", M(vx_m, vy_m, lz - 0.034), flat=True)
        b.add(cyl(0.018, 0.022, 0.042, 8), "rubber", M(vx_m + 0.012, vy_m + 0.082, lz, 0.0, 0.0, -0.18))
        b.add(cyl(0.009, 0.009, 0.19, 6), "chrome", M(vx_m + 0.035, vy_m + 0.17, lz, 0.0, 0.0, -0.26))
        b.add(sphere(0.016, 8, 6), "plastic_red" if is_stab else "plastic_black", M(vx_m + 0.060, vy_m + 0.26, lz))
        b.add(cyl(0.012, 0.012, 0.024, 6), "brass", M(vx_m - 0.015, vy_m - 0.078, lz))
    # Hydraulic pressure jumper hoses from stabilizer valve manifold into +X stabilizer beam & jack cylinder
    for hz_off in (-0.17, -0.10):
        b.add(sweep([
            (vx_m - 0.015, vy_m - 0.082, z_crane + hz_off),
            (vx_m + 0.025, y_frame + 0.08, z_crane + hz_off * 0.5),
            (box_w * 0.45 + 0.04, y_frame + 0.03, z_crane + 0.04),
        ], 0.010, 6), "rubber")
    # Opposite-side (-X) twin-spool auxiliary hydraulic stabilizer control-valve station
    vx_aux = -box_w * 0.485
    b.add(box(0.14, 0.036, 0.20), "steel_dark", M(-box_w * 0.45, vy_m - 0.075, z_crane), flat=True)
    b.add(hs_bevel(box(0.095, 0.115, 0.18), 0.008, 2), "steel_dark", M(vx_aux, vy_m - 0.01, z_crane))
    b.add(box(0.102, 0.020, 0.17), "sign_yellow", M(vx_aux - 0.005, vy_m + 0.042, z_crane), flat=True)
    for kl in range(2):
        lz = z_crane - 0.042 + kl * 0.084
        b.add(cyl(0.016, 0.020, 0.036, 8), "rubber", M(vx_aux - 0.010, vy_m + 0.068, lz, 0.0, 0.0, 0.18))
        b.add(cyl(0.0085, 0.0085, 0.17, 6), "chrome", M(vx_aux - 0.030, vy_m + 0.145, lz, 0.0, 0.0, 0.24))
        b.add(sphere(0.015, 8, 6), "plastic_red", M(vx_aux - 0.052, vy_m + 0.225, lz))
        b.add(sweep([
            (vx_aux + 0.015, vy_m - 0.075, lz),
            (-(box_w * 0.45 + 0.04), y_frame + 0.02, z_crane + lz * 0.0 + (0.04 if kl == 0 else -0.04)),
        ], 0.009, 6), "rubber")

    b.add(box(box_w - 0.04, 0.07, b_len), "steel_dark", M(0, y_bed, b_zc), flat=True)
    for k in range(5):
        px = (-0.36 + k * 0.18) * (box_w - 0.08)
        b.add(box((box_w - 0.12) * 0.16, 0.022, b_len - 0.08), "wood_weathered", M(px, y_bed + 0.045, b_zc), flat=True)
    for sx in (1, -1):
        b.add(box(0.05, side_h, b_len), "paint", M(sx * (box_w * 0.5 - 0.025), y_bed + side_h * 0.5 + 0.03, b_zc), flat=True, tint=1)
        for lz in (z_b0 + 0.35, b_zc, z_b1 - 0.35):
            _add_side_marker_lamp(b, sx, sx * (box_w * 0.5 + 0.004), y_bed + 0.08, lz, w=0.064, h=0.028)
    b.add(box(box_w - 0.04, side_h, 0.05), "paint", M(0, y_bed + side_h * 0.5 + 0.03, z_b1 - 0.025), flat=True, tint=1)
    b.add(box(box_w - 0.04, side_h, 0.05), "paint", M(0, y_bed + side_h * 0.5 + 0.03, z_b0 + 0.025), flat=True, tint=1)
    for sx in (1, -1):
        _add_hazard_triangle_placard(b, sx * (box_w * 0.36), y_bed + side_h * 0.50 + 0.03, z_b0 - 0.002, size=0.16)
    _add_dock_bump_stops(b, box_w, y_frame + 0.11, z_b0 - 0.02, rail_x=Wd * 0.21)

    b.add(hs_bevel(box(box_w * 0.88, 0.30, 0.62), 0.02, 2), "steel_dark", M(0, y_bed + 0.12, z_crane))

    # Slewing turret (`crane_turret`) -> inner boom (`crane_boom`) -> outer telescoping jib (`crane_jib`) -> vertical hook (`crane_hook`)
    y_tur = y_bed + 0.28
    y_boom_piv = y_bed + 1.54  # ~2.64 m column
    th = B.pivot("crane_turret", pos=(0.0, y_tur, z_crane),
                 extras={"joint": "special", "label": "Quay cần cẩu", "openAxis": "y", "openAngle": 1.05})
    tp = th.part()
    tp.add(cyl(0.20, 0.24, y_boom_piv - y_tur + 0.12, 12), "paint", M(0, 0.5 * (y_tur + y_boom_piv), z_crane), tint=1)
    tp.add(hs_bevel(box(0.30, 0.34, 0.34), 0.02, 2), "steel_dark", M(0, y_boom_piv, z_crane))

    # Inner boom rises cleanly to knuckle peak ~3.18m (parent-local pos relative to crane_turret!)
    y_knuckle = H - 0.14
    z_knuckle = z_crane - 1.45
    ang_boom = 0.42
    bh = B.pivot("crane_boom", parent="crane_turret", pos=(0.0, y_boom_piv - y_tur, 0.0),
                 extras={"joint": "special", "label": "Nâng cần chính", "openAxis": "x", "openAngle": ang_boom})
    bp = bh.part()
    boom_tilt = atan2(y_knuckle - y_boom_piv, z_crane - z_knuckle)
    boom_len1 = hypot(z_crane - z_knuckle, y_knuckle - y_boom_piv)
    bp.add(hs_bevel(box(0.22, 0.24, boom_len1 + 0.12), 0.015, 2), "paint",
           M(0, 0.5 * (y_boom_piv + y_knuckle), 0.5 * (z_crane + z_knuckle), boom_tilt), tint=1)
    bp.add(sweep([(0.0, y_boom_piv - 0.22, z_crane - 0.10), (0.0, y_knuckle - 0.12, z_knuckle + 0.25)], 0.052, 8), "chrome")
    bp.add(hs_bevel(box(0.26, 0.26, 0.26), 0.02, 2), "steel_dark", M(0, y_knuckle, z_knuckle))

    # Spring-retractable hydraulic hose reel drum + coiled hydraulic hoses mounted on +X side of main boom (`bp`)
    rx_reel = 0.175
    ry_reel = y_boom_piv + (y_knuckle - y_boom_piv) * 0.46 + 0.05
    rz_reel = z_crane + (z_knuckle - z_crane) * 0.46
    bp.add(box(0.11, 0.12, 0.16), "steel_dark", M(rx_reel - 0.04, ry_reel, rz_reel, boom_tilt), flat=True)
    bp.add(cyl(0.036, 0.036, 0.18, 10), "alu", M(rx_reel, ry_reel, rz_reel, 0, 0, pi / 2))
    bp.add(cyl(0.026, 0.026, 0.045, 8), "brass", M(rx_reel + 0.085, ry_reel, rz_reel, 0, 0, pi / 2))
    for dx_fl in (-0.068, 0.068):
        bp.add(cyl(0.195, 0.195, 0.014, 18), "steel_dark", M(rx_reel + dx_fl, ry_reel, rz_reel, 0, 0, pi / 2))
        bp.add(cyl(0.165, 0.165, 0.016, 18), "sign_yellow", M(rx_reel + dx_fl, ry_reel, rz_reel, 0, 0, pi / 2))
        bp.add(cyl(0.075, 0.075, 0.018, 14), "steel_dark", M(rx_reel + dx_fl, ry_reel, rz_reel, 0, 0, pi / 2))
    # Stacked coiled hydraulic rubber hoses inside reel drum flanges
    for kh in range(5):
        hx_coil = rx_reel - 0.044 + kh * 0.022
        bp.add(cyl(0.155, 0.155, 0.019, 18), "rubber", M(hx_coil, ry_reel, rz_reel, 0, 0, pi / 2))
    # Twin routed pressure hoses from hose reel up into knuckle hydraulic block + steel P-clamps
    for dy_hs in (-0.018, 0.018):
        bp.add(sweep([
            (rx_reel - 0.02, ry_reel + 0.13 + dy_hs, rz_reel - 0.04),
            (rx_reel - 0.03, y_knuckle + 0.06 + dy_hs, z_knuckle + 0.24),
            (0.12, y_knuckle + 0.05 + dy_hs, z_knuckle + 0.06),
        ], 0.012, 6), "rubber")
        bp.add(cyl(0.018, 0.018, 0.028, 8), "brass", M(0.12, y_knuckle + 0.05 + dy_hs, z_knuckle + 0.06, 0, 0, pi / 2))

    # Outer articulated telescoping jib (`crane_jib`) with parent-local pos relative to crane_boom
    ang_jib = -0.18
    jh = B.pivot("crane_jib", parent="crane_boom", pos=(0.0, y_knuckle - y_boom_piv, z_knuckle - z_crane),
                 extras={"joint": "special", "label": "Vươn cần phụ", "openAxis": "x", "openAngle": ang_jib})
    jp = jh.part()
    z_tip = z_knuckle - min(2.35, b_len * 0.48)
    y_tip = y_knuckle - 0.34
    jib_tilt = atan2(y_tip - y_knuckle, z_knuckle - z_tip)
    jib_len = hypot(z_knuckle - z_tip, y_knuckle - y_tip)
    jp.add(hs_bevel(box(0.18, 0.20, jib_len * 0.65), 0.012, 2), "paint",
           M(0, y_knuckle + (y_tip - y_knuckle) * 0.32, z_knuckle + (z_tip - z_knuckle) * 0.32, jib_tilt), tint=1)
    jp.add(hs_bevel(box(0.13, 0.15, jib_len * 0.45), 0.010, 2), "sign_yellow",
           M(0, y_knuckle + (y_tip - y_knuckle) * 0.78, z_knuckle + (z_tip - z_knuckle) * 0.78, jib_tilt))
    jp.add(sweep([(0.0, y_knuckle + 0.14, z_knuckle - 0.10), (0.0, y_tip + 0.16, z_knuckle - 0.95)], 0.036, 8), "chrome")
    # Hydraulic hoses running along +X flank of outer telescoping jib + guide clamps
    jp.add(sweep([
        (0.115, y_knuckle + 0.04, z_knuckle - 0.06),
        (0.105, y_knuckle + (y_tip - y_knuckle) * 0.50 + 0.05, z_knuckle + (z_tip - z_knuckle) * 0.50),
        (0.085, y_tip + 0.05, z_tip + 0.36),
    ], 0.010, 6), "rubber")
    for uf in (0.28, 0.58):
        jp.add(box(0.030, 0.036, 0.024), "steel_dark",
               M(0.100, y_knuckle + (y_tip - y_knuckle) * uf + 0.045, z_knuckle + (z_tip - z_knuckle) * uf), flat=True)

    # Counter-rotated hook block (`ang_hook = -(ang_boom + ang_jib) = -0.24`) at parent-local jib tip!
    hh = B.pivot("crane_hook", parent="crane_jib", pos=(0.0, y_tip - y_knuckle, z_tip - z_knuckle),
                 extras={"joint": "special", "label": "Móc cẩu", "openAxis": "x", "openAngle": -(ang_boom + ang_jib)})
    hp = hh.part()
    hp.add(cyl(0.016, 0.016, 0.42, 8), "steel_dark", M(0, y_tip - 0.21, z_tip))
    hp.add(hs_bevel(box(0.14, 0.20, 0.10), 0.015, 2), "steel_dark", M(0, y_tip - 0.46, z_tip))
    hp.add(sweep([(0.0, y_tip - 0.56, z_tip), (0.0, y_tip - 0.68, z_tip + 0.05), (0.0, y_tip - 0.64, z_tip + 0.11)], 0.018, 6), "chrome")


def build_heavy(B, sp):
    """Entry point for all 27 vehicles in Pack 14 (veh_14_heavy_bus_truck)."""
    bname = sp["builder"]
    if bname in ("bus_city", "bus_coach"):
        _build_bus(B, sp)
    elif bname == "truck_box":
        _build_box_truck(B, sp)
    elif bname == "truck_container":
        _build_container_truck(B, sp)
    elif bname == "truck_dump":
        _build_dump_truck(B, sp)
    elif bname == "truck_mixer":
        _build_mixer_truck(B, sp)
    elif bname == "truck_garbage":
        _build_garbage_truck(B, sp)
    elif bname == "truck_crane":
        _build_crane_truck(B, sp)
    else:
        raise ValueError(f"Unknown heavy builder: {bname}")
