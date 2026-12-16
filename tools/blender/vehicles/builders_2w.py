"""Builders for all 172 two-wheeled vehicles (packs veh_01_bicycles through veh_04b_moto_yamaha_suzuki).

Every model is authored directly in real-world meters using catalog specs (`dims_m`, `wheelbase_m`,
`wheel_r`, `seat_h`, `seats`, `style`) so dimensions, wheelbase, wheel radius, seat height,
grip reach, foot/pedal placement, steering pivot, rear plate, and kickstand kinematics align cleanly.

Coordinate convention: +X = left (kickstand side), +Y = up (ground y = 0), +Z = forward.
"""
from __future__ import annotations

from math import atan2, cos, pi, sin, sqrt

from vehicles.core import (
    Asset,
    M,
    box,
    cyl,
    hs_subd,
    lathe,
    loft,
    rsec,
    solid_loft,
    sweep,
)


def _clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def _coil_spring(A, mat, x, y0, z0, y1, z1, r=0.022, coils=4):
    """Stacked shock spring rings + central damper rod along (x,y0,z0)->(x,y1,z1)."""
    A.add(sweep([(x, y0, z0), (x, y1, z1)], r * 0.38, 6), "steel_dark")
    dy, dz = y1 - y0, z1 - z0
    ang_x = atan2(-dz, dy)
    for k in range(coils):
        t = 0.18 + 0.64 * k / max(1, coils - 1)
        A.add(cyl(r, r, 0.011, 8), mat, M(x, y0 + dy * t, z0 + dz * t, ang_x))


def _arc_fender(A, cz, cy, r_in, r_out, a0, a1, w_base, mat="paint", tint=1, steps=8, w_flare=0.028):
    """Smooth curved mudguard arc around wheel center (0, cy, cz) without SubD bloat."""
    secs = []
    for k in range(steps + 1):
        t = k / steps
        a = a0 + (a1 - a0) * t
        sa, ca = sin(a), cos(a)
        wf = w_base + w_flare * sin(t * pi)
        secs.append([
            (-wf * 0.50, cy + sa * r_in, cz + ca * r_in),
            (-wf * 0.36, cy + sa * r_out, cz + ca * r_out),
            (wf * 0.36, cy + sa * r_out, cz + ca * r_out),
            (wf * 0.50, cy + sa * r_in, cz + ca * r_in),
        ])
    A.add(loft(secs), mat, tint=tint)


def _slim_mudguard(A, cz, cy, r_arc, a0, a1, rad=0.020, mat="paint", tint=1, steps=10):
    """Thin curved bicycle/moped steel mudguard strip + twin stays."""
    pts = [(0.0, cy + sin(a0 + (a1 - a0) * k / steps) * r_arc, cz + cos(a0 + (a1 - a0) * k / steps) * r_arc)
           for k in range(steps + 1)]
    A.add(sweep(pts, rad, 6, scale_y=0.28), mat, tint=tint)
    am = a0 + (a1 - a0) * 0.55
    for sx in (1, -1):
        A.add(sweep([(sx * 0.036, cy, cz), (sx * 0.022, cy + sin(am) * r_arc, cz + cos(am) * r_arc)], 0.0035, 4), "chrome")


def _mirror_pair(A, gx, gy, gz, stem_h=0.140, out_x=0.055, round_shape=False, body_mat="plastic_black", sides=(1, -1)):
    """Left/right rearview mirrors with stalks and chrome reflective faces."""
    for sx in sides:
        p0 = (sx * (gx - 0.048), gy + 0.020, gz + 0.014)
        p1 = (sx * (gx - 0.012), gy + stem_h * 0.65, gz + 0.018)
        p2 = (sx * (gx + out_x), gy + stem_h, gz + 0.022)
        A.add(sweep([p0, p1, p2], 0.0045, 5), "steel_dark")
        mx, my, mz = sx * (gx + out_x + 0.014), gy + stem_h + 0.005, gz + 0.022
        if round_shape:
            A.add(cyl(0.038, 0.032, 0.014, 10), "chrome" if body_mat == "chrome" else body_mat,
                  M(mx, my, mz, pi / 2, -sx * 0.22, -sx * 0.10))
            A.add(cyl(0.032, 0.032, 0.004, 10), "chrome",
                  M(mx, my, mz - 0.006, pi / 2, -sx * 0.22, -sx * 0.10))
        else:
            A.add(box(0.095, 0.050, 0.020), body_mat, M(mx, my, mz, 0.0, -sx * 0.22, -sx * 0.10), bev=0.004)
            A.add(box(0.082, 0.038, 0.004), "chrome",
                  M(mx, my, mz - 0.009, 0.0, -sx * 0.22, -sx * 0.10), flat=True)


def _add_plate_pad(B, b, pad_y, pad_z, tilt=0.26, size=(0.16, 0.118)):
    """Rear fender license plate backing pad + exact outward plate_R anchor."""
    b.add(box(size[0] + 0.012, size[1] + 0.045, 0.016), "plastic_black", M(0.0, pad_y, pad_z, tilt), bev=0.003)
    off = 0.011
    B.plate("R", (0.0, pad_y + sin(tilt) * off, pad_z - cos(tilt) * off),
            rot=(-tilt, pi, 0.0), size=size)


def _add_round_lamp(A, x, y, z, r=0.068, depth=0.082, shell_mat="chrome", rim_mat="chrome", led=False, pitch=0.0):
    """Round bullet/bucket headlamp with rim bezel and luminous glass_lamp face."""
    prof = [(0.0, 0.0), (r * 0.65, depth * 0.12), (r * 0.94, depth * 0.50), (r, depth * 0.88), (r * 0.88, depth)]
    A.add(lathe(prof, 10), shell_mat, M(x, y, z - depth * 0.5, pi / 2 + pitch, 0, 0))
    if rim_mat != shell_mat:
        A.add(cyl(r * 1.03, r * 1.03, 0.012, 10), rim_mat,
              M(x, y - sin(pitch) * depth * 0.45, z + cos(pitch) * depth * 0.45, pi / 2 + pitch))
    lmat = "led_drl" if led else "glass_lamp"
    A.add(cyl(r * 0.86, r * 0.86, 0.010, 10), lmat,
          M(x, y - sin(pitch) * depth * 0.48, z + cos(pitch) * depth * 0.48, pi / 2 + pitch))


def _add_rect_lamp(A, x, y, z, w=0.13, h=0.075, d=0.06, shell_mat="plastic_black", led=False, pitch=-0.12):
    """Square/rectangular headlamp bucket + bezel + lens."""
    A.add(box(w + 0.016, h + 0.014, d), shell_mat, M(x, y, z, pitch), bev=0.005)
    A.add(box(w, h, 0.014), "led_drl" if led else "glass_lamp",
          M(x, y - sin(pitch) * (d * 0.46), z + cos(pitch) * (d * 0.46), pitch), bev=0.003)


def _add_fork(st, rw, zf, head_y, head_z, fork_x=0.068, tube_r=0.019, slider_r=0.024,
              upper_mat="chrome", lower_mat="alu", usd=False, caliper_mat="plastic_red",
              has_disc=True, trailing_link=False, boot=False):
    """Telescopic, USD, or trailing-link front fork + triple clamps + optional stationary left caliper."""
    rake = atan2(head_z - zf, head_y - rw)
    mid_y = rw + (head_y - rw) * 0.54
    mid_z = zf + (head_z - zf) * 0.54
    if trailing_link:
        for sx in (1, -1):
            st.add(sweep([(sx * fork_x, rw + 0.02, zf - 0.04), (sx * fork_x, head_y - 0.02, head_z)],
                         slider_r * 1.05, 7), lower_mat, tint=(1 if lower_mat == "paint" else 0))
            st.add(sweep([(sx * fork_x, rw, zf), (sx * fork_x, rw + 0.03, zf - 0.05)], 0.013, 5), "alu")
            st.add(sweep([(sx * (fork_x + 0.012), rw + 0.02, zf - 0.03),
                          (sx * (fork_x + 0.012), rw + 0.14, zf - 0.06)], 0.011, 5), "chrome")
        st.add(box(fork_x * 2 + 0.04, 0.030, 0.054), "steel_dark", M(0, head_y - 0.01, head_z, rake), bev=0.004)
        return

    top_r, bot_r = (slider_r, tube_r) if usd else (tube_r, slider_r)
    top_m, bot_m = (upper_mat, lower_mat) if usd else (upper_mat, lower_mat)
    for sx in (1, -1):
        st.add(sweep([(sx * fork_x, rw, zf), (sx * fork_x, mid_y, mid_z)], bot_r, 8),
               bot_m, tint=(1 if bot_m == "paint" else 0))
        st.add(sweep([(sx * fork_x, mid_y, mid_z), (sx * fork_x, head_y, head_z)], top_r, 8),
               top_m, tint=(1 if top_m == "paint" else 0))
        if boot:
            _coil_spring(st, "rubber", sx * fork_x, mid_y - 0.02, mid_z + 0.01, mid_y + 0.09, mid_z - 0.03,
                         r=tube_r * 1.32, coils=4)
        st.add(cyl(0.015, 0.015, 0.022, 6), "alu", M(sx * fork_x, rw, zf, 0, 0, pi / 2))

    st.add(box(fork_x * 2 + 0.042, 0.024, 0.056), "steel_dark", M(0, head_y, head_z, rake), bev=0.004)
    st.add(box(fork_x * 2 + 0.042, 0.026, 0.058), "steel_dark", M(0, mid_y, mid_z, rake), bev=0.004)
    if has_disc and caliper_mat:
        st.add(box(0.030, 0.070, 0.042), caliper_mat,
               M(fork_x * 0.72, rw + 0.055, zf - 0.055, -0.35), bev=0.004)


def _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright", grip_mat="rubber",
                    bar_mat="chrome", levers=True, mirrors=True, handguards=False,
                    mirror_round=False, mirror_body="plastic_black", bar_r=0.0125,
                    mirror_sides=(1, -1), mirror_stem=0.140):
    """Handlebar stem/riser, bar geometry (upright/flat/drop/clipon/cruiser/winged), grips, levers, mirrors."""
    if style == "drop":
        stem_z = max(head_z + 0.04, gz - 0.065)
        st.add(sweep([(0, head_y, head_z), (0, gy + 0.01, head_z + 0.01), (0, gy + 0.01, stem_z)], 0.013, 6), bar_mat)
        pts = [
            (-gx, gy - 0.11, gz - 0.03),
            (-gx, gy - 0.09, gz + 0.05),
            (-gx, gy - 0.01, gz + 0.04),
            (-gx, gy + 0.01, stem_z),
            (0.0, gy + 0.01, stem_z),
            (gx, gy + 0.01, stem_z),
            (gx, gy - 0.01, gz + 0.04),
            (gx, gy - 0.09, gz + 0.05),
            (gx, gy - 0.11, gz - 0.03),
        ]
        st.add(sweep(pts, 0.011, 6), bar_mat)
        for sx in (1, -1):
            st.add(sweep([(sx * gx, gy - 0.11, gz - 0.03), (sx * gx, gy - 0.09, gz + 0.05),
                          (sx * gx, gy - 0.01, gz + 0.04)], 0.013, 6), grip_mat)
            st.add(box(0.024, 0.040, 0.052), "rubber", M(sx * gx, gy + 0.015, gz + 0.015, 0.25), bev=0.004)
            st.add(sweep([(sx * gx, gy - 0.005, gz + 0.045), (sx * gx, gy - 0.075, gz + 0.062)], 0.0045, 5), "alu")
        return

    if style == "clipon":
        for sx in (1, -1):
            st.add(sweep([(sx * 0.065, head_y - 0.01, head_z), (sx * gx, gy, gz)], bar_r, 6), "alu")
            st.add(cyl(0.018, 0.018, 0.11, 8), grip_mat, M(sx * gx, gy, gz, 0, -sx * 0.22, -sx * 0.12 + pi / 2))
            st.add(cyl(0.016, 0.016, 0.016, 6), "chrome", M(sx * (gx + 0.06), gy - 0.008, gz - 0.012, 0, -sx * 0.22, pi / 2))
            if levers:
                st.add(sweep([(sx * (gx - 0.04), gy - 0.005, gz + 0.038),
                              (sx * (gx + 0.035), gy - 0.012, gz + 0.048)], 0.0045, 5), "alu")
        return

    st.add(sweep([(0, head_y, head_z), (0, gy - 0.02, gz + 0.025)], 0.014, 6), bar_mat)
    if style == "flat":
        pts = [(-gx - 0.02, gy, gz), (-gx * 0.45, gy + 0.005, gz + 0.02), (0, gy - 0.01, gz + 0.025),
               (gx * 0.45, gy + 0.005, gz + 0.02), (gx + 0.02, gy, gz)]
    elif style == "cruiser":
        pts = [(-gx - 0.02, gy, gz - 0.02), (-gx * 0.65, gy - 0.03, gz + 0.06), (-gx * 0.25, gy - 0.09, gz + 0.11),
               (0, gy - 0.09, gz + 0.11),
               (gx * 0.25, gy - 0.09, gz + 0.11), (gx * 0.65, gy - 0.03, gz + 0.06), (gx + 0.02, gy, gz - 0.02)]
    elif style == "winged":
        pts = [(-gx - 0.02, gy, gz - 0.01), (-gx * 0.55, gy + 0.025, gz + 0.05), (0, gy - 0.015, gz + 0.07),
               (gx * 0.55, gy + 0.025, gz + 0.05), (gx + 0.02, gy, gz - 0.01)]
    else:
        pts = [(-gx - 0.015, gy, gz - 0.01), (-gx * 0.48, gy + 0.01, gz + 0.03), (0, gy - 0.015, gz + 0.04),
               (gx * 0.48, gy + 0.01, gz + 0.03), (gx + 0.015, gy, gz - 0.01)]
    st.add(sweep(pts, bar_r, 6), bar_mat)

    for sx in (1, -1):
        st.add(cyl(0.0185, 0.0185, 0.11, 8), grip_mat, M(sx * gx, gy, gz, 0, sx * 0.12, pi / 2))
        st.add(cyl(0.017, 0.017, 0.015, 6), "chrome", M(sx * (gx + 0.060), gy, gz - 0.005, 0, sx * 0.12, pi / 2))
        if levers:
            st.add(box(0.028, 0.022, 0.036), "plastic_black", M(sx * (gx - 0.062), gy + 0.005, gz + 0.018), bev=0.003)
            st.add(sweep([(sx * (gx - 0.048), gy - 0.006, gz + 0.040),
                          (sx * (gx + 0.030), gy - 0.009, gz + 0.054)], 0.0045, 4), "alu")
        if handguards:
            st.add(box(0.14, 0.062, 0.042), "plastic_black",
                   M(sx * gx, gy + 0.005, gz + 0.065, -0.20, sx * 0.16), bev=0.006)
    if mirrors:
        _mirror_pair(st, gx, gy, gz, stem_h=mirror_stem, round_shape=mirror_round,
                     body_mat=mirror_body, sides=mirror_sides)


def _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.082, gear_z=None, gear_y=None):
    """Working articulated bicycle/moped crankset + chainring + opposing pedals + chain lines."""
    arm_r = sqrt(ped_dy * ped_dy + ped_dz * ped_dz)
    crank_a = Asset(f"{B.vid}_crank", B.vid, ground=False, pbr=True)
    crank_a.add(cyl(chain_r, chain_r, 0.008, 14), "alu", M(0.056, 0, 0, 0, 0, pi / 2))
    crank_a.add(cyl(0.015, 0.015, 2 * fx + 0.016, 6), "steel", M(0, 0, 0, 0, 0, pi / 2))
    crank_a.add(sweep([(fx, 0, 0), (fx, ped_dy, ped_dz)], 0.0095, 5), "alu")
    crank_a.add(sweep([(-fx, 0, 0), (-fx, -ped_dy, -ped_dz)], 0.0095, 5), "alu")

    ped_l = Asset(f"{B.vid}_pedal_L", B.vid, ground=False, pbr=True)
    ped_l.add(box(0.082, 0.020, 0.084), "rubber", M(0.015, 0, 0), bev=0.003)
    ped_l.add(cyl(0.006, 0.006, 0.032, 5), "steel", M(-0.012, 0, 0, 0, 0, pi / 2))

    ped_r = Asset(f"{B.vid}_pedal_R", B.vid, ground=False, pbr=True)
    ped_r.add(box(0.082, 0.020, 0.084), "rubber", M(-0.015, 0, 0), bev=0.003)
    ped_r.add(cyl(0.006, 0.006, 0.032, 5), "steel", M(0.012, 0, 0, 0, 0, pi / 2))

    B.set_crank(bb, arm_r, {"L": (fx + 0.02, ped_dy, ped_dz), "R": (-(fx + 0.02), -ped_dy, -ped_dz)},
                crank_a, ped_l, ped_r)

    if gear_z is not None and gear_y is not None:
        b.add(cyl(0.034, 0.034, 0.014, 10), "steel", M(0.056, gear_y, gear_z, 0, 0, pi / 2))
        b.add(sweep([(0.058, bb[1] + chain_r * 0.85, bb[2]), (0.058, gear_y + 0.030, gear_z)], 0.0045, 4), "steel_dark")
        b.add(sweep([(0.058, bb[1] - chain_r * 0.85, bb[2]), (0.058, gear_y - 0.030, gear_z)], 0.0045, 4), "steel_dark")


def _add_bike_rack(b, rw, zr, cargo_bamboo=False, pannier_bars=False):
    """Rear bicycle/moped steel carrier rack + optional Thồ pannier bars & bamboo baskets."""
    ry = rw * 2.0 + 0.055
    for sx in (1, -1):
        b.add(sweep([(sx * 0.078, ry, zr - 0.14), (sx * 0.078, ry, zr + 0.18)], 0.0065, 5), "chrome")
        b.add(sweep([(sx * 0.078, ry - 0.01, zr + 0.15), (sx * 0.052, rw, zr)], 0.0055, 5), "chrome")
        b.add(sweep([(sx * 0.078, ry - 0.01, zr - 0.12), (sx * 0.052, rw, zr)], 0.0055, 5), "chrome")
    for z in (-0.12, 0.0, 0.12):
        b.add(box(0.156, 0.008, 0.016), "chrome", M(0, ry, zr + z), flat=True)
    b.add(box(0.115, 0.009, 0.15), "steel_dark", M(0, ry + 0.009, zr + 0.01), flat=True)
    b.add(box(0.038, 0.028, 0.014), "lens_red", M(0, ry - 0.012, zr - 0.15))
    if pannier_bars:
        for sx in (1, -1):
            b.add(sweep([(sx * 0.145, ry - 0.02, zr - 0.14), (sx * 0.145, ry - 0.02, zr + 0.18),
                         (sx * 0.145, rw + 0.05, zr + 0.12), (sx * 0.145, rw + 0.05, zr - 0.12),
                         (sx * 0.145, ry - 0.02, zr - 0.14)], 0.0065, 5), "steel_dark")
    if cargo_bamboo:
        for sx in (1, -1):
            creel = loft([rsec(0.13, rw + 0.03, rw + 0.27, zr - 0.14, 0.03),
                          rsec(0.15, rw + 0.02, rw + 0.28, zr, 0.04),
                          rsec(0.13, rw + 0.03, rw + 0.27, zr + 0.14, 0.03)])
            b.add(creel, "bamboo", M(sx * 0.175, 0, 0))
            b.add(box(0.155, 0.014, 0.29), "bamboo_old", M(sx * 0.175, rw + 0.275, zr), flat=True)


def _add_bike_basket(st, gy, gz, wf, rw, rattan=False):
    """Hollow open-top front wire or woven basket mounted on steer."""
    bc_y, bc_z = gy - 0.16, gz + 0.18
    mat = "rattan" if rattan else "chrome"
    rim_mat = "wood_dark" if rattan else "chrome"
    st.add(box(0.22, 0.014, 0.16), mat, M(0, bc_y - 0.075, bc_z), bev=0.003)
    if rattan:
        for sx in (1, -1):
            st.add(box(0.015, 0.15, 0.17), mat, M(sx * 0.12, bc_y, bc_z, 0, 0, -sx * 0.12), bev=0.003)
        for dz, tilt in ((-0.082, -0.12), (0.085, 0.12)):
            st.add(box(0.24, 0.15, 0.015), mat, M(0, bc_y, bc_z + dz, tilt), bev=0.003)
    else:
        for yr, w_r, d_r in ((bc_y + 0.072, 0.26, 0.19), (bc_y, 0.24, 0.17)):
            pts = [(-w_r * 0.5, yr, bc_z - d_r * 0.5), (w_r * 0.5, yr, bc_z - d_r * 0.5),
                   (w_r * 0.5, yr, bc_z + d_r * 0.5), (-w_r * 0.5, yr, bc_z + d_r * 0.5),
                   (-w_r * 0.5, yr, bc_z - d_r * 0.5)]
            st.add(sweep(pts, 0.0055, 5), rim_mat)
        for sx in (-1, 0, 1):
            for sz in (-1, 1):
                st.add(sweep([(sx * 0.11, bc_y - 0.072, bc_z + sz * 0.076),
                              (sx * 0.125, bc_y + 0.072, bc_z + sz * 0.092)], 0.0035, 4), rim_mat)
        for sx in (-1, 1):
            st.add(sweep([(sx * 0.11, bc_y - 0.072, bc_z),
                          (sx * 0.125, bc_y + 0.072, bc_z)], 0.0035, 4), rim_mat)
    for sx in (1, -1):
        st.add(sweep([(sx * 0.06, rw, wf), (sx * 0.09, bc_y - 0.075, bc_z)], 0.005, 4), "chrome")


def _add_muffler(b, sx, p_engine, p_mid, muf_center, muf_len=0.38, r_front=0.028, r_back=0.036,
                 pitch=0.14, pipe_r=0.015, pipe_mat="chrome", can_mat="steel_dark", shield_mat="chrome"):
    """Exhaust header sweeping cleanly into the exact axial front cap of a pitched muffler + heat shield."""
    mx, my, mz = muf_center
    entry = (mx, my - (muf_len * 0.46) * sin(pitch), mz + (muf_len * 0.46) * cos(pitch))
    b.add(sweep([p_engine, p_mid, entry], pipe_r, 6), pipe_mat)
    b.add(cyl(r_front, r_back, muf_len, 10), can_mat, M(mx, my, mz, pi / 2 - pitch))
    if shield_mat:
        b.add(box(0.016, r_back * 1.22, muf_len * 0.65), shield_mat,
              M(mx + sx * (r_back + 0.005), my + 0.004, mz, -pitch), bev=0.003)


def _emit_bike_anchors(B, seat_pos, seat2_pos, gx, gy, gz, fx, fy, fz):
    B.anchors["seat"] = tuple(round(c, 4) for c in seat_pos)
    if seat2_pos is not None:
        B.anchors["seat2"] = tuple(round(c, 4) for c in seat2_pos)
    B.anchors["grip_l"] = (round(gx, 4), round(gy, 4), round(gz, 4))
    B.anchors["grip_r"] = (round(-gx, 4), round(gy, 4), round(gz, 4))
    B.anchors["foot_l"] = (round(fx, 4), round(fy, 4), round(fz, 4))
    B.anchors["foot_r"] = (round(-fx, 4), round(fy, 4), round(fz, 4))


# ===================================================================================================
# 1. BICYCLE DIAMOND (classic French/VN roadsters, Thồ cargo, aero road racers, hybrids)
# ===================================================================================================
def _build_bicycle_diamond(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}
    vid = sp["id"]

    zf = wb * 0.49
    zr = zf - wb
    is_drop = bool(st_spec.get("dropbar"))
    is_aero = bool(st_spec.get("aero_tube"))
    is_flat = bool(st_spec.get("flatbar"))
    is_double = bool(st_spec.get("double_top_tube"))

    seat_z = zr + wb * (0.37 if is_drop else 0.34)
    head_z = zf - (0.25 if is_drop else 0.22)
    head_y = _clamp(sh - 0.02 if is_drop else H - 0.16, rw + 0.38, sh + 0.08)
    rake = atan2(head_z - zf, head_y - rw)

    B.steer = dict(pos=(0, rw, zf), rake=rake)
    w_style = st_spec.get("wheel", "bicycle_city")
    tw = 0.028 if w_style == "bicycle_road" else 0.036
    B.wheel("wheel_f", (0, rw, zf), rw, tw, under="steer", style=w_style)
    B.wheel("wheel_r", (0, rw, zr), rw, tw, style=w_style)

    b = B.part("body", ground=True)
    st = B.part("steer")

    bb_y = max(0.245, rw - 0.055)
    bb_z = seat_z + 0.125
    bb = (0.0, bb_y, bb_z)
    seat_clust = (0.0, sh - (0.09 if is_drop else 0.11), seat_z + 0.03)
    head_top = (0.0, head_y, head_z)
    head_bot = (0.0, head_y - 0.14, head_z + 0.04)

    for sx in (1, -1):
        b_fork = 0.015 if is_aero else 0.012
        st.add(sweep([(sx * 0.048, rw, zf), (sx * 0.024, head_bot[1] - 0.03, head_bot[2] - 0.01)], b_fork, 6),
               "paint", tint=1)
        st.add(cyl(0.010, 0.010, 0.016, 6), "alu", M(sx * 0.048, rw, zf, 0, 0, pi / 2))
    st.add(sweep([(0, head_bot[1] - 0.02, head_bot[2]), head_top], 0.019, 7), "paint", tint=1)

    tr_main = 0.020 if is_aero else 0.015
    if is_aero:
        dt_secs = [
            rsec(0.034, bb[1] - 0.02, bb[1] + 0.02, bb[2], 0.010),
            rsec(0.040, (bb[1] + head_bot[1]) * 0.5 - 0.03, (bb[1] + head_bot[1]) * 0.5 + 0.03, (bb[2] + head_bot[2]) * 0.5, 0.012),
            rsec(0.036, head_bot[1] - 0.02, head_bot[1] + 0.02, head_bot[2], 0.010),
        ]
        b.add(loft(dt_secs), "paint", tint=1)
        b.add(sweep([head_top, seat_clust], 0.018, 7, scale_y=1.25), "paint", tint=1)
    else:
        b.add(sweep([head_bot, bb], tr_main, 7), "paint", tint=1)
        b.add(sweep([head_top, seat_clust], 0.014, 7), "paint", tint=1)
        if is_double:
            b.add(sweep([(0, head_top[1] - 0.055, head_top[2] + 0.016),
                         (0, seat_clust[1] - 0.065, seat_clust[2] + 0.02)], 0.013, 6), "paint", tint=1)

    b.add(sweep([bb, seat_clust], tr_main * 0.95, 7), "paint", tint=1)
    b.add(sweep([head_bot, head_top], 0.020, 8), "paint", tint=1)
    b.add(cyl(0.022, 0.022, 0.072, 8), "paint", M(bb[0], bb[1], bb[2], 0, 0, pi / 2), tint=1)

    if st_spec.get("alloy_lug") or "peugeot" in vid:
        lug_c = "alu" if st_spec.get("alloy_lug") else "#1d2026"
        for pt in (head_top, head_bot):
            b.add(cyl(0.023, 0.023, 0.022, 8), lug_c, M(*pt, rake))
        if vid == "bike_peugeot_ca_vang":
            for k in range(3):
                t = 0.25 + k * 0.22
                b.add(cyl(0.018, 0.018, 0.026, 8), "#eae6da" if k % 2 == 0 else "#1c1f24",
                      M(0, bb[1] + (seat_clust[1] - bb[1]) * t, bb[2] + (seat_clust[2] - bb[2]) * t, -0.22))

    st_drop = 0.09 if is_aero else 0.0
    for sx in (1, -1):
        b.add(sweep([(sx * 0.036, bb[1], bb[2]), (sx * 0.050, rw, zr)], 0.010, 6), "paint", tint=1)
        b.add(sweep([(sx * 0.024, seat_clust[1] - st_drop, seat_clust[2] - 0.01),
                     (sx * 0.050, rw, zr)], 0.0085, 6), "paint", tint=1)

    b.add(cyl(0.012, 0.012, (sh - seat_clust[1]) + 0.04, 7),
          "plastic_black" if (is_drop or is_flat or is_aero) else "chrome",
          M(0, (sh + seat_clust[1]) * 0.5 - 0.01, seat_z + 0.015, -0.20))
    if is_drop or is_flat or is_aero:
        sad = loft([rsec(0.042, sh - 0.032, sh, seat_z + 0.13, 0.016),
                    rsec(0.088, sh - 0.032, sh, seat_z + 0.02, 0.022),
                    rsec(0.128, sh - 0.030, sh + 0.004, seat_z - 0.11, 0.022)])
        b.add(hs_subd(sad, 1, 0.0), "vinyl")
    else:
        sad = loft([rsec(0.055, sh - 0.042, sh, seat_z + 0.12, 0.02),
                    rsec(0.115, sh - 0.042, sh, seat_z + 0.01, 0.03),
                    rsec(0.165, sh - 0.042, sh + 0.005, seat_z - 0.11, 0.03)])
        b.add(hs_subd(sad, 1, 0.0), "leather_tan" if "peugeot" in vid else "vinyl")
        for sx in (1, -1):
            b.add(cyl(0.014, 0.014, 0.038, 7), "chrome", M(sx * 0.045, sh - 0.052, seat_z - 0.065))

    gx = _clamp(W * 0.43, 0.19, 0.30)
    if is_drop:
        gy = _clamp(sh + 0.07, rw + 0.45, H - 0.02)
        gz = min(head_z + 0.085, seat_z + 0.44)
        bar_style = "drop"
        grip_mat = "rubber"
    elif is_flat:
        gy = _clamp(sh + 0.13, rw + 0.50, H - 0.03)
        gz = seat_z + 0.40
        bar_style = "flat"
        grip_mat = "rubber"
    else:
        gy = _clamp(H - 0.025, sh + 0.18, sh + 0.28)
        gz = seat_z + 0.37
        bar_style = "upright"
        grip_mat = "leather_tan" if "peugeot" in vid else "rubber"

    _add_handlebars(st, gx, gy, gz, head_y, head_z, style=bar_style, grip_mat=grip_mat,
                    bar_mat="plastic_black" if (is_aero or is_flat) else "chrome",
                    levers=True, mirrors=False, bar_r=0.0115)
    if st_spec.get("bell"):
        st.add(cyl(0.020, 0.016, 0.018, 8), "chrome", M(0.10, gy + 0.025, gz + 0.01))

    fx = 0.145
    arm_r = _clamp(bb_y - 0.10, 0.135, 0.165)
    ped_dy, ped_dz = 0.025, sqrt(arm_r * arm_r - 0.025 * 0.025)
    _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.078, gear_z=zr, gear_y=rw)
    if st_spec.get("chain_guard"):
        b.add(box(0.030, 0.125, 0.40), "paint",
              M(0.062, (bb[1] + rw) * 0.5, (bb[2] + zr) * 0.5), tint=1, bev=0.005)

    if st_spec.get("mudguard"):
        _slim_mudguard(b, zr, rw, rw + 0.028, 0.40, 2.70)
        _slim_mudguard(st, zf, rw, rw + 0.028, 0.45, 2.55)
    if st_spec.get("rack"):
        _add_bike_rack(b, rw, zr, cargo_bamboo=bool(st_spec.get("cargo_bamboo")),
                       pannier_bars=bool(st_spec.get("pannier_bars")))
    if st_spec.get("lamp") == "chrome_round":
        _add_round_lamp(st, 0.0, rw + rw + 0.075, zf + 0.095, r=0.034, depth=0.065, shell_mat="chrome")
    if st_spec.get("dynamo"):
        b.add(cyl(0.016, 0.012, 0.075, 8), "chrome", M(-0.048, rw + 0.14, zr - 0.08, 0.35, 0, -0.35))

    B.set_kickstand(pivot_pos=(0.062, max(0.20, rw - 0.08), zr + 0.24), fx=0.21, fz_off=-0.14, lean_rz=-0.145, strut_r=0.008)
    _emit_bike_anchors(B, (0.0, sh, seat_z), None, gx, gy, gz, fx + 0.02, bb[1] + ped_dy, bb[2] + ped_dz)


# ===================================================================================================
# 2. BICYCLE STEP-THROUGH (Thống Nhất LD/New, Peugeot Nữ Mixte, Maruishi, BTWIN / e-bike)
# ===================================================================================================
def _build_bicycle_stepthrough(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}
    vid = sp["id"]

    zf = wb * 0.49
    zr = zf - wb
    seat_z = zr + wb * 0.34
    head_z = zf - 0.22
    head_y = _clamp(H - 0.18, rw + 0.38, sh + 0.08)
    rake = atan2(head_z - zf, head_y - rw)

    B.steer = dict(pos=(0, rw, zf), rake=rake)
    w_style = st_spec.get("wheel", "bicycle_city")
    B.wheel("wheel_f", (0, rw, zf), rw, 0.036, under="steer", style=w_style)
    B.wheel("wheel_r", (0, rw, zr), rw, 0.036, style=w_style)

    b = B.part("body", ground=True)
    st = B.part("steer")

    bb = (0.0, max(0.245, rw - 0.055), seat_z + 0.13)
    seat_clust = (0.0, sh - 0.10, seat_z + 0.03)
    head_top = (0.0, head_y, head_z)
    head_bot = (0.0, head_y - 0.14, head_z + 0.04)

    for sx in (1, -1):
        st.add(sweep([(sx * 0.048, rw, zf), (sx * 0.024, head_bot[1] - 0.03, head_bot[2] - 0.01)], 0.012, 6),
               "paint", tint=1)
    st.add(sweep([(0, head_bot[1] - 0.02, head_bot[2]), head_top], 0.019, 7), "paint", tint=1)

    b.add(sweep([head_bot, head_top], 0.020, 8), "paint", tint=1)
    b.add(sweep([bb, seat_clust], 0.016, 7), "paint", tint=1)
    b.add(cyl(0.022, 0.022, 0.072, 8), "paint", M(bb[0], bb[1], bb[2], 0, 0, pi / 2), tint=1)

    if st_spec.get("mixte"):
        b.add(sweep([head_bot, (0, bb[1] + 0.08, bb[2] + 0.08), bb], 0.016, 7), "paint", tint=1)
        for sx in (1, -1):
            b.add(sweep([(sx * 0.016, head_top[1] - 0.02, head_top[2]),
                         (sx * 0.026, seat_clust[1] - 0.10, seat_clust[2]),
                         (sx * 0.050, rw, zr)], 0.011, 6), "paint", tint=1)
            b.add(sweep([(sx * 0.036, bb[1], bb[2]), (sx * 0.050, rw, zr)], 0.010, 6), "paint", tint=1)
    else:
        mid_z = (head_bot[2] + bb[2]) * 0.45
        b.add(sweep([head_bot, (0, bb[1] + 0.12, mid_z), (0, bb[1] + 0.04, bb[2] + 0.04), bb], 0.017, 7),
              "paint", tint=1)
        b.add(sweep([(0, head_top[1] - 0.04, head_top[2] + 0.01),
                     (0, bb[1] + 0.22, mid_z - 0.02),
                     (0, bb[1] + 0.15, seat_clust[2] + 0.03)], 0.013, 6), "paint", tint=1)
        for sx in (1, -1):
            b.add(sweep([(sx * 0.036, bb[1], bb[2]), (sx * 0.050, rw, zr)], 0.010, 6), "paint", tint=1)
            b.add(sweep([(sx * 0.024, seat_clust[1], seat_clust[2] - 0.01), (sx * 0.050, rw, zr)], 0.009, 6),
                  "paint", tint=1)

    b.add(cyl(0.012, 0.012, 0.11, 7), "chrome", M(0, sh - 0.05, seat_z + 0.015, -0.20))
    sad = loft([rsec(0.055, sh - 0.042, sh, seat_z + 0.12, 0.02),
                rsec(0.115, sh - 0.042, sh, seat_z + 0.01, 0.03),
                rsec(0.165, sh - 0.042, sh + 0.005, seat_z - 0.11, 0.03)])
    b.add(hs_subd(sad, 1, 0.0), "leather_tan" if "peugeot" in vid else "vinyl")
    for sx in (1, -1):
        b.add(cyl(0.014, 0.014, 0.038, 7), "chrome", M(sx * 0.045, sh - 0.052, seat_z - 0.065))

    gx = _clamp(W * 0.43, 0.22, 0.28)
    gy = _clamp(H - 0.025, sh + 0.18, sh + 0.27)
    gz = seat_z + 0.36
    _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright",
                    grip_mat="leather_tan" if "peugeot" in vid else "rubber",
                    bar_mat="chrome", levers=True, mirrors=False, bar_r=0.0115)
    if st_spec.get("bell"):
        st.add(cyl(0.020, 0.016, 0.018, 8), "chrome", M(0.10, gy + 0.025, gz + 0.01))
    if st_spec.get("basket"):
        _add_bike_basket(st, gy, gz, zf, rw, rattan=("peugeot" in vid))

    fx = 0.145
    arm_r = _clamp(bb[1] - 0.10, 0.135, 0.160)
    ped_dy, ped_dz = 0.025, sqrt(arm_r * arm_r - 0.025 * 0.025)
    _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.076, gear_z=zr, gear_y=rw)
    if st_spec.get("chain_guard") or not st_spec.get("mixte"):
        b.add(box(0.032, 0.130, 0.40), "paint",
              M(0.062, (bb[1] + rw) * 0.5, (bb[2] + zr) * 0.5), tint=1, bev=0.005)
    if st_spec.get("mudguard"):
        _slim_mudguard(b, zr, rw, rw + 0.028, 0.40, 2.70)
        _slim_mudguard(st, zf, rw, rw + 0.028, 0.45, 2.55)
    if st_spec.get("rack"):
        _add_bike_rack(b, rw, zr)

    if st_spec.get("ebike") or st_spec.get("battery_pack"):
        b.add(box(0.11, 0.065, 0.29), "plastic_black", M(0, rw * 2.0 + 0.02, zr), bev=0.006)
        b.add(cyl(0.068, 0.068, 0.048, 10), "alu", M(0, rw, zr, 0, 0, pi / 2))
        _add_round_lamp(st, 0.0, gy - 0.18, gz + 0.24, r=0.030, depth=0.050, shell_mat="plastic_black", led=True)
    elif st_spec.get("basket"):
        _add_round_lamp(st, 0.055, rw + 0.14, zf + 0.06, r=0.028, depth=0.052, shell_mat="chrome")

    B.set_kickstand(pivot_pos=(0.062, max(0.20, rw - 0.08), zr + 0.24), fx=0.21, fz_off=-0.14, lean_rz=-0.145, strut_r=0.008)
    _emit_bike_anchors(B, (0.0, sh, seat_z), None, gx, gy, gz, fx + 0.02, bb[1] + ped_dy, bb[2] + ped_dz)


# ===================================================================================================
# 3. BICYCLE MTB & E-BIKE (Trek/Giant/Rockrider/VinFast DrgnFly)
# ===================================================================================================
def _build_bicycle_mtb_ebike(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}
    vid = sp["id"]

    zf = wb * 0.49
    zr = zf - wb
    is_ebike = bool(st_spec.get("ebike") or st_spec.get("battery_pack"))
    is_fat = bool(st_spec.get("fat_tire"))

    seat_z = zr + wb * 0.34
    head_z = zf - 0.25
    head_y = _clamp(sh + 0.03, rw + 0.40, H - 0.12)
    rake = atan2(head_z - zf, head_y - rw)

    B.steer = dict(pos=(0, rw, zf), rake=rake)
    tw = 0.078 if is_fat else 0.054
    B.wheel("wheel_f", (0, rw, zf), rw, tw, under="steer", style="bicycle_mtb")
    B.wheel("wheel_r", (0, rw, zr), rw, tw, style="bicycle_mtb")

    b = B.part("body", ground=True)
    st = B.part("steer")

    bb = (0.0, max(0.26, rw - 0.05), seat_z + 0.13)
    seat_clust = (0.0, sh - 0.14, seat_z + 0.03)
    head_top = (0.0, head_y, head_z)
    head_bot = (0.0, head_y - 0.13, head_z + 0.04)

    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.062 if is_fat else 0.052,
              tube_r=0.015, slider_r=0.020, upper_mat="chrome_dark",
              lower_mat="plastic_black", usd=False, caliper_mat="steel_dark", has_disc=True)
    st.add(box(0.11 if is_fat else 0.092, 0.022, 0.028), "plastic_black",
           M(0, rw + rw * 0.92, zf - 0.07, rake), flat=True)

    dt_secs = [
        rsec(0.044, bb[1] - 0.025, bb[1] + 0.025, bb[2], 0.012),
        rsec(0.052 if is_ebike else 0.044, (bb[1] + head_bot[1]) * 0.5 - 0.035,
             (bb[1] + head_bot[1]) * 0.5 + 0.035, (bb[2] + head_bot[2]) * 0.5, 0.014),
        rsec(0.042, head_bot[1] - 0.025, head_bot[1] + 0.025, head_bot[2], 0.012),
    ]
    b.add(loft(dt_secs), "paint", tint=1)
    b.add(sweep([head_top, seat_clust], 0.020, 7, scale_y=1.15), "paint", tint=1)
    b.add(sweep([bb, seat_clust], 0.018, 7), "paint", tint=1)
    b.add(sweep([head_bot, head_top], 0.024, 8), "paint", tint=1)
    b.add(cyl(0.026, 0.026, 0.078, 8), "paint", M(bb[0], bb[1], bb[2], 0, 0, pi / 2), tint=1)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.042, bb[1], bb[2]), (sx * 0.058, rw, zr)], 0.012, 6), "paint", tint=1)
        b.add(sweep([(sx * 0.028, seat_clust[1] - 0.04, seat_clust[2] - 0.01),
                     (sx * 0.058, rw, zr)], 0.010, 6), "paint", tint=1)

    if is_ebike:
        if vid == "ebike_vinfast":
            pod = loft([
                rsec(0.11, bb[1] + 0.05, bb[1] + 0.24, bb[2] - 0.03, 0.022),
                rsec(0.11, bb[1] + 0.14, bb[1] + 0.36, head_bot[2] - 0.12, 0.022),
            ])
            b.add(pod, "plastic_black", bev=0.006)
            b.add(box(0.118, 0.055, 0.14), "alu", M(0, bb[1] + 0.22, (bb[2] + head_bot[2]) * 0.5 - 0.04, 0.45), flat=True)
        else:
            b.add(box(0.068, 0.082, 0.34), "plastic_black",
                  M(0, (bb[1] + head_bot[1]) * 0.5 + 0.02, (bb[2] + head_bot[2]) * 0.5 - 0.02, -0.72), bev=0.006)
        b.add(cyl(0.078, 0.078, 0.058, 10), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
        b.add(cyl(0.052, 0.052, 0.095, 10), "steel_dark", M(0, bb[1], bb[2], 0, 0, pi / 2))

    b.add(cyl(0.013, 0.013, (sh - seat_clust[1]) + 0.04, 7), "steel_dark",
          M(0, (sh + seat_clust[1]) * 0.5 - 0.01, seat_z + 0.015, -0.20))
    sad = loft([rsec(0.046, sh - 0.036, sh, seat_z + 0.12, 0.018),
                rsec(0.098, sh - 0.036, sh, seat_z + 0.01, 0.024),
                rsec(0.142, sh - 0.034, sh + 0.006, seat_z - 0.11, 0.024)])
    b.add(hs_subd(sad, 1, 0.0), "vinyl")

    gx = _clamp(W * 0.44, 0.26, 0.32)
    gy = _clamp(H - 0.03, sh + 0.10, sh + 0.21)
    gz = seat_z + 0.40
    _add_handlebars(st, gx, gy, gz, head_y, head_z, style="flat", grip_mat="rubber",
                    bar_mat="steel_dark", levers=True, mirrors=False, bar_r=0.0125)
    if st_spec.get("lamp") == "led":
        _add_round_lamp(st, 0.0, head_y + 0.05, head_z + 0.10, r=0.042 if vid == "ebike_vinfast" else 0.028,
                        depth=0.058, shell_mat="plastic_black", led=True)

    if st_spec.get("mudguard"):
        _slim_mudguard(b, zr, rw, rw + 0.036, 0.55, 2.55, rad=0.026, mat="plastic_black", tint=0)
        _slim_mudguard(st, zf, rw, rw + 0.036, 0.65, 2.35, rad=0.026, mat="plastic_black", tint=0)
    if st_spec.get("rack"):
        _add_bike_rack(b, rw, zr)

    fx = 0.152
    arm_r = _clamp(bb[1] - 0.105, 0.140, 0.165)
    ped_dy, ped_dz = 0.025, sqrt(arm_r * arm_r - 0.025 * 0.025)
    _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.072, gear_z=zr, gear_y=rw)
    b.add(box(0.022, 0.062, 0.032), "steel_dark", M(-0.060, rw - 0.045, zr + 0.01), bev=0.003)

    B.set_kickstand(pivot_pos=(0.070, max(0.20, rw - 0.08), zr + 0.25), fx=0.22, fz_off=-0.14, lean_rz=-0.145, strut_r=0.009)
    _emit_bike_anchors(B, (0.0, sh, seat_z), None, gx, gy, gz, fx + 0.02, bb[1] + ped_dy, bb[2] + ped_dz)


# ===================================================================================================
# 4. MOPED VINTAGE (Mobylette AV3/AV7/AV89, VéloSolex 330/380/460, Peugeot 103, Puch, Sachs, PC50)
# ===================================================================================================
def _build_moped_vintage(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}

    zf = wb * 0.49
    zr = zf - wb
    is_solex = bool(st_spec.get("front_wheel_engine"))
    has_pedals = bool(st_spec.get("pedals"))
    is_under_tank = bool(st_spec.get("under_tank"))

    seat_z = zr + wb * 0.34
    head_z = zf - 0.24
    head_y = _clamp(sh + 0.04, rw + 0.42, H - 0.14)
    rake = atan2(head_z - zf, head_y - rw)

    B.steer = dict(pos=(0, rw, zf), rake=rake)
    w_style = st_spec.get("wheel", "wire")
    tw = 0.038 if w_style == "bicycle_city" else 0.056
    B.wheel("wheel_f", (0, rw, zf), rw, tw, under="steer", style=w_style, seg=16)
    B.wheel("wheel_r", (0, rw, zr), rw, tw * 1.05, style=w_style, seg=16)

    b = B.part("body", ground=True)
    st = B.part("steer")

    bb = (0.0, max(0.23, rw - 0.04), seat_z + 0.14)
    seat_clust = (0.0, sh - 0.10, seat_z + 0.02)
    head_top = (0.0, head_y, head_z)
    head_bot = (0.0, head_y - 0.15, head_z + 0.04)

    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.052, tube_r=0.015, slider_r=0.018,
              upper_mat="paint", lower_mat="paint", trailing_link=(not is_solex), caliper_mat=None, has_disc=False)
    _slim_mudguard(st, zf, rw, rw + 0.032, 0.45, 2.55, rad=0.026, mat="paint", tint=1)
    _slim_mudguard(b, zr, rw, rw + 0.034, 0.38, 2.68, rad=0.028, mat="paint", tint=1)

    gx = _clamp(W * 0.42, 0.24, 0.29)
    gy = _clamp(H - 0.03, sh + 0.18, sh + 0.24)
    gz = seat_z + 0.37
    # Vintage mopeds had a compact single left mirror (keeps total height tight to catalog H ~0.98m)
    _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright", grip_mat="rubber",
                    bar_mat="chrome", levers=True, mirrors=True, mirror_round=True,
                    mirror_body="chrome", mirror_sides=(1,), mirror_stem=0.055)

    if is_solex:
        eng_y, eng_z = rw + rw + 0.095, zf + 0.035
        st.add(box(0.11, 0.095, 0.105), "alu", M(0, eng_y, eng_z), bev=0.008)
        for k in range(3):
            st.add(box(0.088, 0.008, 0.084), "steel_dark", M(0, eng_y + 0.055 + k * 0.016, eng_z), flat=True)
        st.add(cyl(0.052, 0.052, 0.026, 10), "steel_dark", M(0.064, eng_y, eng_z, 0, 0, pi / 2))
        st.add(box(0.068, 0.095, 0.075), "plastic_black", M(-0.072, eng_y + 0.01, eng_z - 0.01), bev=0.008)
        st.add(sweep([(-0.04, eng_y, eng_z), (-0.055, rw - 0.02, zf - 0.10)], 0.011, 5), "steel_dark")
        _add_round_lamp(st, 0.0, eng_y + 0.03, eng_z + 0.08, r=0.034, depth=0.055, shell_mat="plastic_black")
        b.add(sweep([head_bot, (0, bb[1] + 0.12, (head_bot[2] + bb[2]) * 0.5), bb], 0.020, 7), "paint", tint=1)
        b.add(sweep([bb, seat_clust], 0.017, 7), "paint", tint=1)
        b.add(sweep([head_bot, head_top], 0.022, 7), "paint", tint=1)
    else:
        _add_round_lamp(st, 0.0, head_y + 0.03, head_z + 0.095, r=0.054, depth=0.075, shell_mat="chrome")
        st.add(cyl(0.024, 0.024, 0.032, 8), "plastic_black", M(0, head_y + 0.08, head_z + 0.06, -0.45))
        spine = loft([
            rsec(0.062, head_bot[1] - 0.04, head_top[1] - 0.01, head_bot[2], 0.016),
            rsec(0.076, bb[1] + 0.10, bb[1] + 0.24, (head_bot[2] + bb[2]) * 0.45, 0.020),
            rsec(0.115, bb[1] + 0.04, seat_clust[1] - 0.04, seat_clust[2], 0.028),
            rsec(0.095, rw + 0.14, sh - 0.09, zr + 0.06, 0.022),
        ])
        b.add(hs_subd(spine, 1, 0.0), "paint", tint=1)
        b.add(sweep([head_bot, head_top], 0.024, 7), "paint", tint=1)
        if is_under_tank:
            b.add(cyl(0.052, 0.052, 0.22, 10), "paint", M(0, sh - 0.16, seat_z - 0.12, pi / 2 - 0.25), tint=1)
        else:
            tank = loft([
                rsec(0.11, head_top[1] - 0.10, head_top[1] - 0.01, head_top[2] - 0.02, 0.03),
                rsec(0.15, head_top[1] - 0.14, head_top[1] - 0.02, (head_top[2] + bb[2]) * 0.52, 0.04),
                rsec(0.09, bb[1] + 0.22, bb[1] + 0.30, bb[2] + 0.06, 0.02),
            ])
            b.add(hs_subd(tank, 1, 0.0), "paint", tint=1)
        for sx in (1, -1):
            b.add(box(0.022, 0.12, 0.28), "leather_cream",
                  M(sx * 0.074, bb[1] + 0.14, bb[2] - 0.05, -0.35), bev=0.004)
        b.add(box(0.16, 0.12, 0.18), "alu", M(0, bb[1] + 0.03, bb[2] + 0.04), bev=0.008)
        for k in range(3):
            b.add(box(0.11, 0.009, 0.09), "steel_dark", M(0, bb[1] + 0.10 + k * 0.016, bb[2] + 0.12, 0.35), flat=True)
        _add_muffler(b, -1, (-0.04, bb[1] + 0.04, bb[2] + 0.12), (-0.10, 0.20, 0.02),
                     (-0.11, 0.21, zr - 0.02), muf_len=0.34, r_front=0.022, r_back=0.026,
                     pitch=0.02, pipe_r=0.013, pipe_mat="chrome", can_mat="chrome", shield_mat=None)

    for sx in (1, -1):
        b.add(sweep([(sx * 0.045, bb[1], bb[2]), (sx * 0.058, rw, zr)], 0.011, 6), "paint", tint=1)
        if not is_solex:
            _coil_spring(b, "chrome", sx * 0.072, rw + 0.02, zr + 0.01, sh - 0.14, zr + 0.04, r=0.018, coils=4)
        else:
            b.add(sweep([(sx * 0.026, seat_clust[1], seat_clust[2]), (sx * 0.055, rw, zr)], 0.009, 5), "paint", tint=1)

    b.add(cyl(0.013, 0.013, 0.11, 7), "chrome", M(0, sh - 0.05, seat_z + 0.01))
    sad = loft([rsec(0.068, sh - 0.045, sh, seat_z + 0.12, 0.02),
                rsec(0.145, sh - 0.045, sh, seat_z, 0.035),
                rsec(0.195, sh - 0.045, sh + 0.006, seat_z - 0.12, 0.04)])
    b.add(hs_subd(sad, 1, 0.0), "vinyl")
    _add_bike_rack(b, rw, zr)

    if has_pedals:
        fx = 0.155
        arm_r = _clamp(bb[1] - 0.09, 0.125, 0.155)
        ped_dy, ped_dz = 0.025, sqrt(arm_r * arm_r - 0.025 * 0.025)
        _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.068, gear_z=zr, gear_y=rw)
        fy, fz = bb[1] + ped_dy, bb[2] + ped_dz
        fx_out = fx + 0.02
    else:
        fx_out, fy, fz = 0.17, max(0.24, rw - 0.02), bb[2] + 0.06
        for sx in (1, -1):
            b.add(cyl(0.011, 0.011, 0.06, 5), "steel", M(sx * (fx_out - 0.03), fy, fz, 0, 0, pi / 2))
            b.add(box(0.08, 0.026, 0.030), "rubber", M(sx * fx_out, fy, fz), bev=0.003)

    _add_plate_pad(B, b, pad_y=rw + 0.10, pad_z=zr - rw - 0.04, tilt=0.26, size=(0.15, 0.11))
    B.set_kickstand(pivot_pos=(0.075, max(0.20, rw - 0.06), zr + 0.25), fx=0.23, fz_off=-0.15, lean_rz=-0.145, strut_r=0.009)
    _emit_bike_anchors(B, (0.0, sh, seat_z), None, gx, gy, gz, fx_out, fy, fz)


# ===================================================================================================
# 5. SCOOTER CLASSIC STEEL & MODERN SCOOTERS (Vespa ACMA/Sprint, Lambretta, SH, Vision, Klara S)
# ===================================================================================================
def _build_scooter(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}
    vid = sp["id"]

    zf = wb * 0.48
    zr = zf - wb
    is_modern = bool(st_spec.get("modern_sc") or vid in ("moto_sym_attila", "moto_sym_tuscany", "honda_spacy"))
    is_lam = bool(st_spec.get("lambretta"))
    is_ev = bool(st_spec.get("ev"))
    has_tunnel = bool(st_spec.get("backbone_tunnel") or st_spec.get("maxi"))

    seat_z = zr + wb * 0.36
    seat2_z = max(zr - rw * 0.25, seat_z - 0.42)
    head_z = zf - 0.22
    head_y = _clamp(sh + 0.16, rw + 0.50, H - 0.14)
    rake = atan2(head_z - zf, head_y - rw)

    B.steer = dict(pos=(0, rw, zf), rake=rake)
    w_style = st_spec.get("wheel", "steel_cap")
    tw_f = _clamp(rw * 0.40, 0.088, 0.115)
    tw_r = tw_f * 1.12
    B.wheel("wheel_f", (0, rw, zf), rw, tw_f, under="steer", style=w_style, seg=16)
    B.wheel("wheel_r", (0, rw, zr), rw, tw_r, style=w_style, seg=16)

    b = B.part("body", ground=True)
    st = B.part("steer")
    bg = B.part("glass")
    sg = B.part("steer_glass")

    fy = max(0.24, rw + 0.045)
    gx = _clamp(W * 0.42, 0.26, 0.32)
    gy = _clamp(sh + 0.22, rw + 0.64, H - 0.13)
    gz = _clamp(zf - 0.36, seat_z + 0.34, seat_z + 0.44)

    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.056, tube_r=0.017, slider_r=0.022,
              upper_mat="steel_dark", lower_mat="alu", trailing_link=(not is_modern),
              caliper_mat=("plastic_red" if is_modern else None), has_disc=is_modern)
    if is_lam:
        _arc_fender(b, zf, rw, rw + 0.042, rw + 0.072, 0.55, 2.15, tw_f + 0.045, w_flare=0.045)
    else:
        _arc_fender(st, zf, rw, rw + 0.032, rw + 0.062, 0.38, 2.35, tw_f + 0.032, w_flare=0.035)
        if st_spec.get("fender_lamp"):
            _add_round_lamp(st, 0.0, rw + rw + 0.095, zf + 0.06, r=0.046, depth=0.072, shell_mat="paint")

    fb_w = _clamp(W * 0.54, 0.34, 0.44)
    fb_z0 = seat_z + 0.04
    fb_z1 = min(zf - rw - 0.038, seat_z + 0.46)
    fb_len = max(0.20, fb_z1 - fb_z0)
    b.add(box(fb_w, 0.044, fb_len), "paint" if not is_modern else "plastic_black",
          M(0, fy - 0.022, (fb_z0 + fb_z1) * 0.5), tint=(0 if is_modern else 1), bev=0.008)
    b.add(loft([
        rsec(fb_w * 0.90, fy - 0.12, fy - 0.01, fb_z0 - 0.06, 0.04),
        rsec(fb_w * 0.96, fy - 0.13, fy - 0.01, (fb_z0 + fb_z1) * 0.5, 0.05),
        rsec(fb_w * 0.86, fy - 0.13, fy - 0.01, fb_z1, 0.05),
    ]), "paint", tint=1)
    for k in range(3):
        b.add(box(fb_w * 0.72, 0.007, 0.026), "rubber",
              M(0, fy + 0.002, fb_z0 + 0.05 + k * min(0.075, fb_len * 0.24)), flat=True)
    if has_tunnel:
        b.add(loft([
            rsec(0.15, fy - 0.01, fy + 0.18, fb_z0 + 0.02, 0.04),
            rsec(0.16, fy - 0.01, fy + 0.21, (fb_z0 + fb_z1) * 0.5 + 0.02, 0.04),
            rsec(0.18, fy - 0.01, fy + 0.26, fb_z1 + 0.02, 0.04),
        ]), "paint", tint=1)
    else:
        b.add(box(0.11, 0.048, max(0.16, fb_len - 0.05)),
              "plastic_black" if is_modern else "paint",
              M(0, fy + 0.018, (fb_z0 + fb_z1) * 0.5), tint=(0 if is_modern else 1), bev=0.008)

    ap_w = _clamp(W * 0.56, 0.36, 0.46)
    ap_top = gy - 0.08
    ap_mid_y = max(rw * 2.0 + 0.08, (fy + ap_top) * 0.56)
    apron = loft([
        rsec(fb_w * 0.82, fy - 0.10, fy + 0.04, fb_z1 - 0.02, 0.05),
        rsec(ap_w * 0.94, fy + 0.04, ap_mid_y, fb_z1 + 0.04, 0.09),
        rsec(ap_w * 0.98, ap_mid_y, ap_top - 0.04, zf - 0.05, 0.09),
        rsec(ap_w * 0.66, ap_top - 0.04, ap_top + 0.06, zf - 0.13, 0.07),
    ])
    b.add(hs_subd(apron, 1, 0.0), "paint", tint=1)
    b.add(box(ap_w * 0.78, max(0.20, ap_top - fy - 0.06), 0.042),
          "plastic_black" if is_modern else "paint",
          M(0, (fy + ap_top) * 0.5, (fb_z1 + zf - 0.16) * 0.5, -0.26), tint=(0 if is_modern else 1), bev=0.008)

    ap_f_y, ap_f_z = max(ap_mid_y + 0.02, (fy + ap_top) * 0.62), zf - 0.045
    if st_spec.get("sh_grille"):
        b.add(box(0.21, 0.14, 0.036), "plastic_black", M(0, ap_f_y, ap_f_z, -0.25), bev=0.006)
        for k in range(3):
            b.add(box(0.15 - k * 0.025, 0.008, 0.014), "chrome", M(0, ap_f_y + 0.04 - k * 0.026, ap_f_z + 0.016 - k * 0.005, -0.25), flat=True)
        b.add(box(0.14, 0.068, 0.024), "glass_lamp", M(0, ap_f_y - 0.032, ap_f_z + 0.010, -0.25), bev=0.004)
    elif st_spec.get("dual_head"):
        for sx in (1, -1):
            b.add(box(0.095, 0.062, 0.032), "led_drl",
                  M(sx * 0.075, ap_f_y + 0.02, ap_f_z + 0.01, -0.22, sx * 0.25), bev=0.004)
            b.add(sweep([(sx * 0.025, ap_f_y + 0.06, ap_f_z + 0.015), (sx * 0.15, ap_f_y + 0.11, ap_f_z - 0.03)],
                        0.008, 5), "glass_lamp")
    elif st_spec.get("v_drl"):
        for sx in (1, -1):
            b.add(sweep([(0.0, ap_f_y + 0.06, ap_f_z + 0.02), (sx * 0.055, ap_f_y + 0.14, ap_f_z - 0.01)], 0.007, 5), "chrome")
            b.add(sweep([(sx * 0.065, ap_f_y + 0.03, ap_f_z + 0.008), (sx * 0.145, ap_f_y + 0.08, ap_f_z - 0.035)],
                        0.009, 5), "led_drl")
    elif not is_modern or vid == "moto_vespa_sprint":
        b.add(box(0.072, 0.28, 0.026), "paint" if not is_modern else "plastic_black",
              M(0, ap_f_y + 0.04, ap_f_z + 0.008, -0.24), tint=(1 if not is_modern else 0), bev=0.005)
        for k in range(3):
            b.add(box(0.044, 0.009, 0.014), "chrome", M(0, ap_f_y - 0.03 + k * 0.022, ap_f_z + 0.016, -0.24), flat=True)
    else:
        b.add(box(0.11, 0.20, 0.026), "plastic_black", M(0, ap_f_y + 0.03, ap_f_z + 0.008, -0.24), bev=0.004)
        b.add(box(0.065, 0.018, 0.010), "chrome", M(0, ap_f_y + 0.09, ap_f_z + 0.022, -0.24), flat=True)
        for sx in (1, -1):
            b.add(box(0.045, 0.072, 0.022), "lens_amber",
                  M(sx * (ap_w * 0.34), ap_f_y + 0.02, ap_f_z - 0.02, -0.22, sx * 0.28), bev=0.004)

    cowl_w = _clamp(W * 0.56 if st_spec.get("plump") else W * 0.52, 0.35, 0.45)
    if is_lam:
        rear_core = loft([
            rsec(0.24, fy, sh - 0.04, fb_z0 + 0.04, 0.05),
            rsec(0.28, fy + 0.10, sh - 0.02, seat_z - 0.16, 0.07),
            rsec(0.18, sh - 0.18, sh - 0.02, zr - 0.22, 0.05),
        ])
        b.add(hs_subd(rear_core, 1, 0.0), "paint", tint=1)
        for sx in (1, -1):
            pod = loft([
                rsec(0.08, fy + 0.08, sh - 0.12, seat_z + 0.04, 0.024),
                rsec(0.11, rw + 0.04, sh - 0.06, seat_z - 0.22, 0.032),
                rsec(0.07, rw + 0.08, sh - 0.08, zr - 0.16, 0.022),
            ])
            b.add(hs_subd(pod, 1, 0.0), "paint", M(sx * 0.145, 0, 0), tint=1)
    elif not is_modern or vid == "moto_vespa_sprint":
        rear_cowl = loft([
            rsec(0.26, fy - 0.02, fy + 0.16, fb_z0 + 0.06, 0.06),
            rsec(cowl_w * 0.92, fy + 0.04, sh - 0.03, seat_z + 0.02, 0.09),
            rsec(cowl_w * 1.04, rw - 0.02, sh - 0.02, seat_z - 0.26, 0.12),
            rsec(cowl_w * 0.88, rw + 0.04, sh - 0.02, zr - 0.14, 0.10),
            rsec(0.20, sh - 0.18, sh - 0.03, zr - rw * 0.92, 0.05),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        if st_spec.get("spare_rear"):
            tail_z_sp = zr - rw * 0.94
            b.add(cyl(rw * 0.86, rw * 0.86, 0.075, 14), "tyre", M(0.0, sh - 0.14, tail_z_sp - 0.045, pi / 2, 0, 0))
            b.add(cyl(rw * 0.58, rw * 0.58, 0.082, 14), "paint", M(0.0, sh - 0.14, tail_z_sp - 0.045, pi / 2, 0, 0), tint=1)
            b.add(cyl(0.024, 0.024, 0.090, 8), "chrome", M(0.0, sh - 0.14, tail_z_sp - 0.045, pi / 2, 0, 0))
            b.add(box(0.08, 0.032, 0.055), "chrome", M(0.0, sh - 0.14, tail_z_sp - 0.015), flat=True)
    else:
        rear_cowl = loft([
            rsec(0.28, fy - 0.02, fy + 0.16, fb_z0 + 0.06, 0.06),
            rsec(cowl_w * 0.90, fy + 0.02, sh - 0.03, seat_z + 0.02, 0.09),
            rsec(cowl_w * 0.98, fy + 0.08, sh - 0.02, seat_z - 0.24, 0.11),
            rsec(cowl_w * 0.84, sh - 0.22, sh - 0.01, zr - 0.12, 0.09),
            rsec(0.20, sh - 0.18, sh - 0.02, zr - rw * 0.92, 0.05),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        if is_ev:
            for sx in (1, -1):
                b.add(sweep([(sx * (cowl_w * 0.46), sh - 0.08, seat_z - 0.04),
                             (sx * (cowl_w * 0.50), sh - 0.18, seat_z - 0.12),
                             (sx * (cowl_w * 0.48), sh - 0.17, zr - 0.04)], 0.018, 6), "alu")

    seat_mat = "leather_tan" if (vid in ("moto_vespa_sprint", "honda_sh", "honda_vision", "yamaha_grande") or not is_modern) else "vinyl"
    seat_l = loft([
        rsec(0.24, sh - 0.08, sh + 0.005, seat_z + 0.16, 0.045),
        rsec(0.29, sh - 0.08, sh + 0.005, seat_z - 0.12, 0.055),
        rsec(0.25, sh - 0.07, sh + 0.045, seat2_z - 0.10, 0.05),
    ])
    b.add(hs_subd(seat_l, 1, 0.0), seat_mat)
    b.add(sweep([(-0.115, sh, seat2_z - 0.06), (-0.125, sh + 0.032, zr - 0.18),
                 (0.125, sh + 0.032, zr - 0.18), (0.115, sh, seat2_z - 0.06)], 0.013, 6),
          "alu" if is_modern else "chrome")

    tail_z = zr - rw * 0.94
    lamp_y = (rw + 0.19) if st_spec.get("spare_rear") else (sh - 0.105)
    b.add(box(0.145, 0.064, 0.038), "lens_red", M(0, lamp_y, tail_z, -0.15), bev=0.005)
    for sx in (1, -1):
        b.add(box(0.036, 0.044, 0.028), "lens_amber", M(sx * 0.095, lamp_y, tail_z + 0.012, -0.15, sx * 0.2))
    _add_plate_pad(B, b, pad_y=rw + 0.09, pad_z=tail_z - 0.02, tilt=0.24, size=(0.16, 0.118))

    if is_ev:
        for sx in (1, -1):
            b.add(box(0.046, 0.088, wb * 0.44), "alu", M(sx * (tw_r * 0.55 + 0.03), rw + 0.01, zr * 0.52), bev=0.008)
            _coil_spring(b, "chrome", sx * 0.105, rw + 0.04, zr + 0.03, sh - 0.16, zr + 0.07, r=0.021, coils=4)
        b.add(cyl(rw * 0.56, rw * 0.56, tw_r * 0.85, 12), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
    else:
        b.add(box(0.095, 0.115, 0.36), "alu", M(0.10, rw + 0.01, zr * 0.5 + 0.02), bev=0.012)
        b.add(box(0.078, 0.085, 0.22), "plastic_black", M(0.11, rw + 0.125, zr * 0.5 + 0.02), bev=0.008)
        for sx in (1, -1):
            _coil_spring(b, "chrome", sx * 0.108, rw + 0.04, zr + 0.02, sh - 0.15, zr + 0.06, r=0.022, coils=4)
        _add_muffler(b, -1, (-0.075, 0.25, -0.02), (-0.13, 0.22, zr + 0.22),
                     (-0.138, rw + 0.03, zr + 0.02), muf_len=0.38, r_front=0.038, r_back=0.044,
                     pitch=0.16, pipe_r=0.015, pipe_mat="steel_dark", can_mat="steel_dark",
                     shield_mat=("chrome" if not is_modern else "alu"))

    if not st_spec.get("fender_lamp"):
        _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright", grip_mat="rubber",
                        bar_mat="plastic_black", levers=True, mirrors=True,
                        mirror_round=(not is_modern or vid in ("moto_vespa_sprint", "yamaha_janus", "moto_vinfast_evo200")),
                        mirror_body=("chrome" if not is_modern else "plastic_black"))
        cowl = loft([
            rsec(0.22, gy - 0.035, gy + 0.055, gz - 0.02, 0.035),
            rsec(0.38, gy - 0.030, gy + 0.065, gz + 0.035, 0.045),
            rsec(0.20, gy - 0.025, gy + 0.048, gz + 0.11, 0.035),
        ])
        st.add(hs_subd(cowl, 1, 0.0), "paint", tint=1)
        st.add(box(0.125, 0.044, 0.016), "plastic_black", M(0, gy + 0.040, gz + 0.02, -0.60), flat=True)
        if st_spec.get("sh_grille"):
            for sx in (1, -1):
                st.add(sweep([(0.0, gy + 0.01, gz + 0.115), (sx * 0.095, gy + 0.035, gz + 0.085)], 0.009, 5), "led_drl")
            sg.add(solid_loft([
                [(-0.09, gy + 0.025, gz + 0.09), (-0.075, gy + 0.135, gz + 0.025)],
                [(0.0, gy + 0.032, gz + 0.11), (0.0, gy + 0.145, gz + 0.040)],
                [(0.09, gy + 0.025, gz + 0.09), (0.075, gy + 0.135, gz + 0.025)],
            ], 0.007), "glass")
        elif st_spec.get("round_head") or st_spec.get("ev"):
            _add_round_lamp(st, 0.0, gy + 0.01, gz + 0.11, r=0.055, depth=0.05, shell_mat="chrome", led=is_ev)
        elif st_spec.get("hex_head") or st_spec.get("trap_head"):
            _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.11, w=0.115, h=0.076, d=0.036, shell_mat="chrome", led=is_modern)
        elif not st_spec.get("dual_head"):
            _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.11, w=0.135, h=0.078, d=0.038, shell_mat="plastic_black", led=is_modern)
    else:
        _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright", grip_mat="rubber",
                        bar_mat="chrome", levers=True, mirrors=True, mirror_round=True, mirror_body="chrome")

    if st_spec.get("windscreen"):
        ws_top = _clamp(H - 0.02, gy + 0.22, gy + 0.42)
        bg.add(solid_loft([
            [(-0.18, gy + 0.02, gz + 0.10), (-0.15, ws_top, gz - 0.04)],
            [(0.0, gy + 0.04, gz + 0.15), (0.0, ws_top + 0.03, gz - 0.01)],
            [(0.18, gy + 0.02, gz + 0.10), (0.15, ws_top, gz - 0.04)],
        ], 0.008), "glass")

    B.set_kickstand(pivot_pos=(0.115, max(0.19, rw - 0.04), -0.16), fx=0.27, fz_off=-0.16, lean_rz=-0.145, strut_r=0.011)
    _emit_bike_anchors(B, (0.0, sh, seat_z), (0.0, sh + 0.04, seat2_z), gx, gy, gz, 0.165, fy + 0.01, seat_z + 0.34)


# ===================================================================================================
# 6. UNDERBONE CUB / WAVE / SIRIUS / EXCITER / WINNER X / XÌ-PO
# ===================================================================================================
def _build_underbone(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}
    vid = sp["id"]

    zf = wb * 0.49
    zr = zf - wb
    is_retro = bool(st_spec.get("retro_cub"))
    is_hyper = bool(st_spec.get("hyper_underbone"))
    is_sq = bool(st_spec.get("sq_head"))
    is_sporty = bool(st_spec.get("sporty_cowl") or is_hyper)

    seat_z = zr + wb * 0.34
    seat2_z = max(zr - rw * 0.25, seat_z - 0.41)
    head_z = zf - 0.23
    head_y = _clamp(sh + 0.15, rw + 0.50, H - 0.14)
    rake = atan2(head_z - zf, head_y - rw)

    B.steer = dict(pos=(0, rw, zf), rake=rake)
    w_style = st_spec.get("wheel", "wire")
    tw_f = 0.088 if is_hyper else 0.072
    tw_r = 0.108 if is_hyper else 0.082
    B.wheel("wheel_f", (0, rw, zf), rw, tw_f, under="steer", style=w_style, seg=16)
    B.wheel("wheel_r", (0, rw, zr), rw, tw_r, style=w_style, seg=16)

    b = B.part("body", ground=True)
    st = B.part("steer")

    fy = max(0.25, rw + 0.03)
    fx = 0.175
    fz = seat_z + (0.20 if is_hyper else 0.28)
    gx = _clamp(W * 0.42, 0.25, 0.30)
    gy = _clamp(sh + 0.21, rw + 0.62, H - 0.10)
    gz = _clamp(zf - 0.36, seat_z + 0.34, seat_z + 0.42)

    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.062, tube_r=0.017, slider_r=0.022,
              upper_mat="paint" if is_retro else "chrome",
              lower_mat="paint" if is_retro else ("plastic_black" if is_hyper else "alu"),
              trailing_link=(is_retro and vid != "honda_ct125"),
              caliper_mat=("plastic_red" if not is_retro else None),
              has_disc=(not is_retro or vid == "honda_ct125"))
    _arc_fender(st, zf, rw, rw + 0.035, rw + 0.064, 0.40, 2.38, tw_f + 0.032, w_flare=0.032)

    z_wing_f = min(head_z - 0.02, zf - rw - 0.035)
    b.add(sweep([(0, head_y, head_z), (0, 0.56, z_wing_f - 0.06), (0, 0.42, -0.02),
                 (0, 0.54, seat_z - 0.12), (0, sh - 0.06, zr + 0.06)], 0.036, 7), "paint", tint=1)

    if is_retro:
        rear_cowl = loft([
            rsec(0.15, 0.40, 0.54, 0.02, 0.04),
            rsec(0.22, fy + 0.07, sh - 0.04, seat_z + 0.04, 0.05),
            rsec(0.26, sh - 0.18, sh - 0.03, seat_z - 0.22, 0.06),
            rsec(0.17, sh - 0.15, sh - 0.03, zr - rw * 0.90, 0.04),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        if st_spec.get("legshield"):
            for sx in (1, -1):
                wing = loft([
                    [(sx * 0.04, 0.34, z_wing_f - 0.03), (sx * 0.155, 0.35, z_wing_f - 0.04), (sx * 0.145, 0.37, z_wing_f - 0.085), (sx * 0.04, 0.36, z_wing_f - 0.075)],
                    [(sx * 0.05, 0.54, z_wing_f + 0.02), (sx * 0.190, 0.55, z_wing_f - 0.01), (sx * 0.175, 0.56, z_wing_f - 0.065), (sx * 0.05, 0.55, z_wing_f - 0.055)],
                    [(sx * 0.04, 0.72, head_z - 0.02), (sx * 0.145, 0.73, head_z - 0.05), (sx * 0.135, 0.74, head_z - 0.075), (sx * 0.04, 0.73, head_z - 0.065)],
                ])
                b.add(wing, "#efead8")
            b.add(box(0.095, 0.24, 0.042), "paint", M(0, 0.68, head_z - 0.02, -0.22), tint=1, bev=0.006)
            b.add(box(0.065, 0.052, 0.014), "chrome", M(0, 0.74, head_z, -0.22), flat=True)
    elif is_hyper:
        nose_w = 0.28
        nose = loft([
            rsec(0.16, fy + 0.04, fy + 0.20, z_wing_f - 0.04, 0.04),
            rsec(nose_w, max(rw * 2.0 + 0.06, fy + 0.18), head_y - 0.06, head_z + 0.12, 0.06),
            rsec(0.20, head_y - 0.14, head_y + 0.04, head_z + 0.04, 0.04),
        ])
        b.add(hs_subd(nose, 1, 0.0), "paint", tint=1)
        for sx in (1, -1):
            b.add(box(0.082, 0.052, 0.028), "led_drl",
                  M(sx * 0.068, head_y - 0.09, head_z + 0.13, -0.22, sx * 0.26), bev=0.004)
            shroud_grid = [
                [(sx * 0.115, 0.28, z_wing_f - 0.04), (sx * 0.105, 0.29, 0.02), (sx * 0.080, 0.31, -0.04)],
                [(sx * 0.138, 0.44, z_wing_f - 0.02), (sx * 0.128, 0.45, 0.04), (sx * 0.092, 0.46, -0.02)],
                [(sx * 0.125, 0.57, z_wing_f), (sx * 0.120, 0.57, 0.05), (sx * 0.088, 0.55, -0.01)],
            ]
            b.add(solid_loft(shroud_grid, thick=0.024), "paint", tint=1)
        b.add(box(0.16, 0.075, 0.26), "plastic_black", M(0, 0.22, 0.04), bev=0.008)
        rear_cowl = loft([
            rsec(0.18, 0.44, 0.58, 0.04, 0.04),
            rsec(0.26, sh - 0.16, sh - 0.02, seat_z - 0.12, 0.06),
            rsec(0.24, sh - 0.14, sh + 0.02, seat2_z - 0.06, 0.05),
            rsec(0.13, sh - 0.08, sh + 0.04, zr - 0.18, 0.03),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
    else:
        ap_w = 0.24 if st_spec.get("fat_apron") else 0.18
        neck = loft([
            rsec(ap_w * 0.78, 0.56, 0.68, z_wing_f, 0.04),
            rsec(ap_w, max(rw * 2.0 + 0.06, 0.64), 0.82, head_z + 0.08, 0.05),
            rsec(0.13, 0.72, 0.88, head_z + 0.01, 0.04),
        ])
        b.add(neck, "paint", tint=1)
        b.add(box(0.105, 0.24, 0.024), "plastic_black", M(0, 0.67, head_z + 0.06, -0.18), bev=0.004)
        for sx in (1, -1):
            wing = loft([
                [(sx * 0.05, 0.36, z_wing_f - 0.05), (sx * 0.135, 0.37, z_wing_f - 0.06), (sx * 0.128, 0.39, z_wing_f - 0.15), (sx * 0.05, 0.38, z_wing_f - 0.15)],
                [(sx * 0.06, 0.54, z_wing_f + 0.01), (sx * 0.175, 0.55, z_wing_f - 0.02), (sx * 0.165, 0.56, z_wing_f - 0.13), (sx * 0.06, 0.55, z_wing_f - 0.13)],
                [(sx * 0.05, 0.71, head_z - 0.02), (sx * 0.142, 0.72, head_z - 0.05), (sx * 0.132, 0.73, head_z - 0.13), (sx * 0.05, 0.72, head_z - 0.12)],
            ])
            b.add(wing, "#eae6da" if vid == "honda_wave_alpha" else "paint",
                  tint=(0 if vid == "honda_wave_alpha" else 1))
        rear_cowl = loft([
            rsec(0.17, 0.42, 0.56, 0.04, 0.04),
            rsec(0.24, fy + 0.08, sh - 0.03, seat_z + 0.04, 0.06),
            rsec(0.29, sh - 0.17, sh - 0.02, seat_z - 0.22, 0.07),
            rsec(0.18, sh - 0.14, sh - 0.02, zr - rw * 0.88, 0.04),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)

    b.add(box(0.20, 0.14, 0.22), "alu", M(0, 0.27, fz - 0.12), bev=0.012)
    b.add(cyl(0.064, 0.064, 0.22, 10), "alu", M(0, 0.265, fz - 0.12, 0, 0, pi / 2))
    if is_hyper:
        for k in range(4):
            b.add(box(0.12, 0.011, 0.095), "steel_dark", M(0, 0.34 + k * 0.018, fz + 0.01, -0.25), flat=True)
        b.add(box(0.15, 0.14, 0.032), "plastic_black", M(0, 0.40, 0.12, 0.28), bev=0.004)
        for sx in (1, -1):
            b.add(sweep([(sx * 0.085, rw, zr), (sx * 0.085, 0.31, fz - 0.14)], 0.018, 6), "steel_dark")
        _coil_spring(b, "plastic_red", 0.0, rw + 0.08, zr + 0.20, sh - 0.14, zr + 0.26, r=0.026, coils=4)
    else:
        for k in range(4):
            b.add(box(0.12, 0.085, 0.008), "steel_dark", M(0, 0.31 + k * 0.016, fz + 0.03 + k * 0.024, 0.32), flat=True)
        b.add(loft([
            rsec(0.044, rw - 0.045, rw + 0.045, fz - 0.10, 0.012),
            rsec(0.048, rw - 0.070, rw + 0.070, zr, 0.016),
        ]), "paint" if is_retro else "alu", tint=(1 if is_retro else 0))
        for sx in (1, -1):
            b.add(sweep([(sx * 0.078, rw, zr), (sx * 0.078, 0.31, fz - 0.14)], 0.014, 5), "steel_dark")
            _coil_spring(b, "chrome", sx * 0.104, rw + 0.03, zr + 0.02, sh - 0.12, zr + 0.06, r=0.022, coils=4)

    for sx in (1, -1):
        b.add(cyl(0.010, 0.010, 0.062, 5), "steel", M(sx * (fx - 0.03), fy - 0.02, fz, 0, 0, pi / 2))
        b.add(box(0.088, 0.030, 0.034), "rubber", M(sx * (fx + 0.02), fy - 0.02, fz), bev=0.004)

    if st_spec.get("high_exhaust"):
        _add_muffler(b, -1, (-0.07, 0.29, fz + 0.04), (-0.12, 0.44, 0.02),
                     (-0.135, sh - 0.14, zr - 0.05), muf_len=0.32, r_front=0.028, r_back=0.030,
                     pitch=0.0, pipe_r=0.015, pipe_mat="chrome", can_mat="steel_dark", shield_mat="chrome")
    else:
        pitch_u = 0.24 if is_hyper else 0.12
        _add_muffler(b, -1, (-0.075, 0.29, fz + 0.04), (-0.13, 0.20, 0.0),
                     (-0.140, 0.27, zr - 0.02), muf_len=0.40, r_front=0.028, r_back=0.034,
                     pitch=pitch_u, pipe_r=0.015, pipe_mat="chrome",
                     can_mat=("chrome" if is_retro else "steel_dark"),
                     shield_mat=("chrome" if not is_hyper else "alu"))

    if is_retro and vid != "honda_dream_ii" and vid != "moto_daelim_citi":
        sad = loft([rsec(0.18, sh - 0.07, sh + 0.002, seat_z + 0.14, 0.04),
                    rsec(0.24, sh - 0.07, sh + 0.002, seat_z - 0.14, 0.05)])
        b.add(hs_subd(sad, 1, 0.0), "vinyl")
        _add_bike_rack(b, rw, zr)
        seat2_y = rw * 2.0 + 0.065
    else:
        sad = loft([rsec(0.21, sh - 0.07, sh + 0.002, seat_z + 0.15, 0.04),
                    rsec(0.25, sh - 0.07, sh + 0.002, seat_z - 0.15, 0.05),
                    rsec(0.20, sh - 0.06, sh + (0.045 if is_hyper else 0.022), seat2_z - 0.08, 0.04)])
        b.add(hs_subd(sad, 1, 0.0), "vinyl")
        b.add(sweep([(-0.11, sh + 0.005, seat2_z - 0.04), (-0.11, sh + 0.025, zr - 0.14),
                     (0.11, sh + 0.025, zr - 0.14), (0.11, sh + 0.005, seat2_z - 0.04)], 0.011, 5),
              "alu" if is_sporty else "chrome")
        seat2_y = sh + (0.045 if is_hyper else 0.02)

    tail_z = zr - rw * 0.90
    b.add(box(0.115, 0.056, 0.034), "lens_red", M(0, sh - 0.085, tail_z, -0.15), bev=0.005)
    for sx in (1, -1):
        b.add(box(0.034, 0.040, 0.026), "lens_amber", M(sx * 0.085, sh - 0.085, tail_z + 0.01, -0.15, sx * 0.2))
    _add_plate_pad(B, b, pad_y=rw + 0.13, pad_z=tail_z - 0.02, tilt=0.25, size=(0.16, 0.118))

    _add_handlebars(st, gx, gy, gz, head_y, head_z,
                    style=("winged" if st_spec.get("winged_bar") else "upright"),
                    grip_mat="rubber", bar_mat="steel_dark", levers=True, mirrors=True,
                    mirror_round=is_retro, mirror_body=("chrome" if is_retro else "plastic_black"))
    st.add(loft([
        rsec(0.18, gy - 0.025, gy + 0.052, gz - 0.01, 0.035),
        rsec(0.26, gy - 0.025, gy + 0.055, gz + 0.055, 0.040),
        rsec(0.16, gy - 0.020, gy + 0.042, gz + 0.13, 0.030),
    ]), "paint", tint=1)
    st.add(box(0.115, 0.040, 0.014), "plastic_black", M(0, gy + 0.038, gz + 0.02, -0.60), flat=True)
    if is_retro and not is_sq:
        _add_round_lamp(st, 0.0, gy + 0.01, gz + 0.11, r=0.052, depth=0.04, shell_mat="chrome")
    elif is_sq:
        _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.11, w=0.115, h=0.068, d=0.032, shell_mat="chrome")
    elif is_hyper:
        _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.115, w=0.105, h=0.042, d=0.028, shell_mat="plastic_black", led=True)
    else:
        _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.12, w=0.13, h=0.072, d=0.032, shell_mat="plastic_black")
        for sx in (1, -1):
            st.add(box(0.034, 0.046, 0.020), "lens_amber", M(sx * 0.09, gy + 0.01, gz + 0.115, -0.15, sx * 0.24))

    B.set_kickstand(pivot_pos=(0.095, max(0.20, rw - 0.05), -0.17), fx=0.25, fz_off=-0.16, lean_rz=-0.145, strut_r=0.010)
    _emit_bike_anchors(B, (0.0, sh, seat_z), (0.0, seat2_y, seat2_z), gx, gy, gz, fx + 0.02, fy, fz)


# ===================================================================================================
# 7. MOTO STANDARD & RETRO (Honda 67, CD, CG, Win, Minsk, Simson, Rebel, GN125, GZ150, Moto Guzzi)
# ===================================================================================================
def _build_moto_standard_retro(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}
    vid = sp["id"]

    zf = wb * 0.49
    zr = zf - wb
    is_cruiser = bool(st_spec.get("cruiser") or st_spec.get("low_seat"))
    is_mini = bool(st_spec.get("mini") or st_spec.get("t_frame"))
    is_vtwin = bool(st_spec.get("v_twin_trans"))
    is_sq = bool(st_spec.get("sq_head"))

    seat_z = zr + wb * (0.30 if is_cruiser else 0.34)
    seat2_z = max(zr - rw * 0.24, seat_z - 0.39) if sp.get("seats", 1) >= 2 else None
    head_z = zf - (0.34 if is_cruiser else 0.18 if is_mini else 0.25)
    head_y = _clamp(sh + (0.14 if is_cruiser else 0.12), rw + 0.32, H - 0.14)
    rake = atan2(head_z - zf, head_y - rw)

    B.steer = dict(pos=(0, rw, zf), rake=rake)
    w_style = st_spec.get("wheel", "wire")
    tw_f = 0.102 if is_cruiser else 0.084
    tw_r = 0.128 if is_cruiser else 0.096
    B.wheel("wheel_f", (0, rw, zf), rw, tw_f, under="steer", style=w_style, seg=16)
    B.wheel("wheel_r", (0, rw, zr), rw, tw_r, style=w_style, seg=16)

    b = B.part("body", ground=True)
    st = B.part("steer")
    sg = B.part("steer_glass")

    fy = max(0.23, rw - (0.04 if is_cruiser else 0.01))
    fx = 0.195 if is_cruiser else 0.180
    fz = seat_z + (0.40 if is_cruiser else 0.20)
    gx = _clamp(W * 0.43, 0.25, 0.34)
    gy = _clamp(sh + (0.28 if is_cruiser else 0.22), rw + 0.56, H - 0.12)
    gz = _clamp(zf - (0.58 if is_cruiser else 0.36), seat_z + 0.33, seat_z + 0.44)

    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.072, tube_r=0.018, slider_r=0.023,
              upper_mat="chrome", lower_mat="alu", boot=(not is_cruiser),
              caliper_mat="steel_dark" if w_style != "steel_cap" else None, has_disc=(w_style != "steel_cap"))
    fend_mat = "paint" if (is_cruiser or is_mini or vid in ("moto_minsk_125", "moto_simson_s51")) else "chrome"
    _arc_fender(st, zf, rw, rw + 0.036, rw + 0.064, 0.42, 2.35, tw_f + 0.035,
                mat=fend_mat, tint=(1 if fend_mat == "paint" else 0))

    if st_spec.get("t_frame"):
        tf = loft([
            rsec(0.14, head_y - 0.14, head_y, head_z, 0.03),
            rsec(0.16, sh - 0.16, sh - 0.01, (head_z + seat_z) * 0.5, 0.04),
            rsec(0.14, sh - 0.16, sh - 0.01, zr + 0.06, 0.03),
        ])
        b.add(hs_subd(tf, 1, 0.0), "paint", tint=1)
    else:
        b.add(sweep([(0, head_y, head_z), (0, sh + 0.04, seat_z + 0.28),
                     (0, sh - 0.03, seat_z + 0.10), (0, sh - 0.05, zr + 0.04)], 0.022, 6), "steel_dark")
        b.add(sweep([(0, head_y - 0.10, head_z + 0.03), (0, 0.24, seat_z + 0.30),
                     (0, 0.24, seat_z + 0.04), (0, sh - 0.05, seat_z + 0.06)], 0.018, 6), "steel_dark")
        tk_y = sh + 0.04
        tk_w = 0.27 if is_cruiser else 0.21 if is_mini else 0.23
        tank = loft([
            rsec(0.12, tk_y - 0.06, tk_y + 0.06, seat_z + 0.12, 0.03),
            rsec(tk_w, tk_y - 0.05, tk_y + 0.14, (seat_z + head_z) * 0.50, 0.06),
            rsec(tk_w * 0.86, tk_y - 0.02, tk_y + 0.14, head_z - 0.02, 0.05),
            rsec(0.11, tk_y + 0.01, tk_y + 0.08, head_z + 0.05, 0.03),
        ])
        b.add(hs_subd(tank, 1, 0.0), "paint", tint=1)
        if st_spec.get("chrome_tank"):
            for sx in (1, -1):
                b.add(box(0.022, 0.095, 0.18), "chrome",
                      M(sx * (tk_w * 0.48), tk_y + 0.04, (seat_z + head_z) * 0.50), bev=0.004)

    eng_z = seat_z + 0.24
    b.add(box(0.21, 0.16, 0.23), "alu", M(0, 0.29, eng_z), bev=0.012)
    if is_vtwin:
        for sx in (1, -1):
            b.add(cyl(0.062, 0.058, 0.16, 10), "alu", M(sx * 0.13, 0.42, eng_z + 0.02, 0.20, 0, sx * 0.72))
            for k in range(3):
                b.add(cyl(0.072, 0.072, 0.010, 10), "steel_dark",
                      M(sx * (0.11 + k * 0.025), 0.40 + k * 0.028, eng_z + 0.02, 0.20, 0, sx * 0.72))
    else:
        for k in range(4):
            b.add(box(0.14, 0.010, 0.12), "steel_dark" if vid != "honda_cg" else "alu",
                  M(0, 0.38 + k * 0.022, eng_z + 0.02), flat=True)

    for sx in (1, -1):
        b.add(sweep([(sx * 0.082, rw, zr), (sx * 0.082, 0.28, eng_z - 0.10)], 0.015, 6), "steel_dark")
        _coil_spring(b, "chrome", sx * 0.110, rw + 0.03, zr + 0.02, sh - 0.08, zr + 0.06, r=0.023, coils=4)
        b.add(box(0.024, 0.12, 0.20), "paint", M(sx * 0.098, sh - 0.14, seat_z + 0.02), tint=1, bev=0.005)

    pipes = (-1, 1) if st_spec.get("twin_pipe") else (-1,)
    for sx in pipes:
        if st_spec.get("high_exhaust"):
            _add_muffler(b, sx, (sx * 0.06, 0.42, eng_z + 0.08), (sx * 0.12, sh - 0.10, seat_z),
                         (sx * 0.135, sh - 0.10, zr - 0.05), muf_len=0.34, r_front=0.028, r_back=0.030,
                         pitch=0.0, pipe_r=0.015, pipe_mat="chrome", can_mat="steel_dark", shield_mat="chrome")
        else:
            _add_muffler(b, sx, (sx * 0.06, 0.42, eng_z + 0.08), (sx * 0.12, 0.21, eng_z + 0.04),
                         (sx * 0.138, 0.24, zr - 0.04), muf_len=0.42, r_front=0.028, r_back=0.036,
                         pitch=0.06, pipe_r=0.015, pipe_mat="chrome", can_mat="chrome", shield_mat=None)

    for sx in (1, -1):
        b.add(cyl(0.011, 0.011, 0.068, 5), "steel", M(sx * (fx - 0.03), fy - 0.01, fz, 0, 0, pi / 2))
        b.add(box(0.086, 0.028, 0.034), "rubber", M(sx * (fx + 0.02), fy - 0.01, fz), bev=0.004)

    if seat2_z is None:
        sad = loft([rsec(0.18, sh - 0.07, sh + 0.002, seat_z + 0.14, 0.04),
                    rsec(0.24, sh - 0.07, sh + 0.002, seat_z - 0.16, 0.05)])
        b.add(hs_subd(sad, 1, 0.0), "vinyl")
    else:
        p_lift = 0.065 if is_cruiser else 0.006 if st_spec.get("flat_seat") else 0.025
        sad = loft([rsec(0.21, sh - 0.07, sh + 0.002, seat_z + 0.16, 0.04),
                    rsec(0.26, sh - 0.07, sh + 0.002, seat_z - 0.14, 0.05),
                    rsec(0.22, sh - 0.06, sh + p_lift, seat2_z - 0.10, 0.04)])
        b.add(hs_subd(sad, 1, 0.0), "vinyl")
        if is_cruiser and st_spec.get("saddlebags"):
            b.add(sweep([(-0.11, sh, seat2_z - 0.08), (-0.11, sh + 0.24, seat2_z - 0.18),
                         (0.11, sh + 0.24, seat2_z - 0.18), (0.11, sh, seat2_z - 0.08)], 0.011, 5), "chrome")
            for sx in (1, -1):
                b.add(box(0.13, 0.20, 0.30), "leather_black", M(sx * 0.21, rw + 0.10, zr + 0.02), bev=0.012)

    if st_spec.get("rack_rear"):
        _add_bike_rack(b, rw, zr)

    _arc_fender(b, zr, rw, rw + 0.042, rw + 0.068, 0.35, 2.50, tw_r + 0.04,
                mat="paint" if (is_cruiser or is_mini) else "chrome",
                tint=(1 if (is_cruiser or is_mini) else 0))
    tail_z = zr - rw * 0.92
    b.add(box(0.095, 0.052, 0.036), "lens_red", M(0, rw + 0.18, tail_z, -0.15), bev=0.005)
    for sx in (1, -1):
        b.add(cyl(0.018, 0.018, 0.032, 7), "lens_amber", M(sx * 0.09, rw + 0.18, tail_z + 0.01, pi / 2))
    _add_plate_pad(B, b, pad_y=rw + 0.08, pad_z=tail_z - 0.02, tilt=0.25, size=(0.16, 0.118))

    _add_handlebars(st, gx, gy, gz, head_y, head_z,
                    style=("cruiser" if is_cruiser else "upright"),
                    grip_mat="rubber", bar_mat="chrome", levers=True, mirrors=True,
                    mirror_round=True, mirror_body="chrome")
    if is_sq:
        _add_rect_lamp(st, 0.0, head_y + 0.03, head_z + 0.09, w=0.135, h=0.086, d=0.072, shell_mat="chrome")
    else:
        _add_round_lamp(st, 0.0, head_y + 0.02, head_z + 0.095, r=0.068 if not is_mini else 0.052,
                        depth=0.088, shell_mat="chrome", led=(vid == "yamaha_xsr"))
    for sx in (-1, 1):
        st.add(cyl(0.026, 0.026, 0.032, 8), "chrome", M(sx * 0.036, head_y + 0.09, head_z + 0.03, -0.45))
        st.add(cyl(0.018, 0.018, 0.032, 7), "lens_amber", M(sx * 0.105, head_y + 0.02, head_z + 0.08, pi / 2))
    if st_spec.get("windscreen"):
        ws_top = _clamp(H - 0.02, gy + 0.12, gy + 0.30)
        sg.add(solid_loft([
            [(-0.18, head_y + 0.06, head_z + 0.08), (-0.15, ws_top, gz + 0.04)],
            [(0.0, head_y + 0.08, head_z + 0.13), (0.0, ws_top + 0.02, gz + 0.08)],
            [(0.18, head_y + 0.06, head_z + 0.08), (0.15, ws_top, gz + 0.04)],
        ], 0.008), "glass")

    B.set_kickstand(pivot_pos=(0.105, max(0.20, rw - 0.05), -0.18), fx=0.26, fz_off=-0.16, lean_rz=-0.145, strut_r=0.011)
    s2 = (0.0, sh + (0.065 if is_cruiser else 0.015), seat2_z) if seat2_z is not None else None
    _emit_bike_anchors(B, (0.0, sh, seat_z), s2, gx, gy, gz, fx + 0.02, fy, fz)


# ===================================================================================================
# 8. MOTO SPORT / NAKED / ADV (CBR, R15, Ninja, Hayabusa, MT-15, CB, Z900, Versys, ADV 350)
# ===================================================================================================
def _build_moto_sport_adv(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}

    zf = wb * 0.49
    zr = zf - wb
    is_fairing = bool(st_spec.get("fairing"))
    is_adv = bool(st_spec.get("adv"))
    is_maxi_adv = bool(is_adv and st_spec.get("maxi"))
    is_mini = bool(st_spec.get("mini"))

    seat_z = zr + wb * 0.34
    seat2_z = max(zr - rw * 0.25, seat_z - 0.40) if sp.get("seats", 1) >= 2 else None
    head_z = zf - (0.18 if is_mini else 0.26)
    head_y = _clamp(sh + (0.12 if is_adv else 0.06), rw + 0.40, H - 0.16)
    rake = atan2(head_z - zf, head_y - rw)

    B.steer = dict(pos=(0, rw, zf), rake=rake)
    w_style = st_spec.get("wheel", "sport")
    tw_f = 0.105 if not is_mini else 0.090
    tw_r = 0.148 if (is_fairing or st_spec.get("streetfighter")) else 0.132
    B.wheel("wheel_f", (0, rw, zf), rw, tw_f, under="steer", style=w_style, seg=16)
    B.wheel("wheel_r", (0, rw, zr), rw, tw_r, style=w_style, seg=16)

    b = B.part("body", ground=True)
    st = B.part("steer")
    bg = B.part("glass")

    fy = max(0.26, rw - 0.02)
    fx = 0.185
    fz = seat_z + (0.34 if is_maxi_adv else 0.10 if is_fairing else 0.18)
    gx = _clamp(W * 0.43, 0.24, 0.34)
    if is_fairing:
        gy = _clamp(sh + 0.14, rw + 0.56, H - 0.18)
        gz = _clamp(zf - 0.38, seat_z + 0.36, seat_z + 0.44)
    elif is_adv:
        gy = _clamp(sh + 0.26, rw + 0.68, H - 0.25)
        gz = _clamp(zf - 0.40, seat_z + 0.34, seat_z + 0.43)
    else:
        gy = _clamp(sh + 0.21, rw + 0.60, H - 0.12)
        gz = _clamp(zf - 0.36, seat_z + 0.34, seat_z + 0.43)

    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.078, tube_r=0.020, slider_r=0.025,
              upper_mat="#c89e36" if (is_fairing or st_spec.get("streetfighter") or is_mini) else "chrome_dark",
              lower_mat="chrome", usd=True, caliper_mat="plastic_red", has_disc=True)
    _arc_fender(st, zf, rw, rw + 0.036, rw + 0.062, 0.45, 2.30, tw_f + 0.03,
                mat="paint" if not is_adv else "plastic_black", tint=(0 if is_adv else 1))

    _add_handlebars(st, gx, gy, gz, head_y, head_z,
                    style=("clipon" if is_fairing else "flat"),
                    grip_mat="rubber", bar_mat="steel_dark", levers=True,
                    mirrors=(not is_fairing and not is_adv), handguards=is_adv,
                    mirror_round=bool(st_spec.get("round_head")), mirror_body="plastic_black")

    if is_maxi_adv:
        fb_z0, fb_z1 = seat_z + 0.08, min(zf - rw - 0.04, seat_z + 0.48)
        b.add(loft([
            rsec(0.32, fy - 0.08, fy + 0.16, fb_z0, 0.06),
            rsec(0.36, fy - 0.08, fy + 0.22, fb_z1, 0.07),
        ]), "plastic_black")
        b.add(loft([
            rsec(0.18, fy + 0.02, fy + 0.24, fb_z0 + 0.02, 0.04),
            rsec(0.22, fy + 0.02, fy + 0.30, fb_z1, 0.05),
        ]), "paint", tint=1)
        b.add(box(0.095, 0.11, 0.38), "alu", M(0.11, rw + 0.02, zr * 0.5), bev=0.010)
        for sx in (1, -1):
            _coil_spring(b, "#c89e36", sx * 0.118, rw + 0.04, zr + 0.02, sh - 0.14, zr + 0.06, r=0.024, coils=4)
    else:
        for sx in (1, -1):
            b.add(sweep([(sx * 0.08, head_y - 0.06, head_z), (sx * 0.11, sh - 0.04, seat_z + 0.16)], 0.018, 6), "alu")
            b.add(sweep([(sx * 0.08, head_y - 0.14, head_z + 0.02), (sx * 0.10, 0.28, seat_z + 0.16)], 0.015, 6), "steel_dark")
        tk_y = sh + 0.05
        tank = loft([
            rsec(0.14, tk_y - 0.06, tk_y + 0.08, seat_z + 0.12, 0.03),
            rsec(0.32 if st_spec.get("hayabusa") else 0.27, tk_y - 0.06, tk_y + 0.16, (seat_z + head_z) * 0.50, 0.07),
            rsec(0.24, tk_y - 0.02, tk_y + 0.14, head_z - 0.04, 0.05),
        ])
        b.add(hs_subd(tank, 1, 0.0), "paint", tint=1)

        eng_z = seat_z + 0.24
        b.add(box(0.24, 0.18, 0.24), "steel_dark", M(0, 0.30, eng_z), bev=0.012)
        b.add(box(0.20, 0.15, 0.035), "plastic_black", M(0, 0.44, eng_z + 0.16, 0.25), bev=0.004)
        if st_spec.get("four_pipe"):
            for ix in (-0.075, -0.025, 0.025, 0.075):
                b.add(sweep([(ix, 0.42, eng_z + 0.12), (ix, 0.20, eng_z + 0.14), (ix * 0.8, 0.20, 0.0)], 0.012, 5), "chrome")
        for sx in (1, -1):
            b.add(box(0.036, 0.062, wb * 0.42), "alu", M(sx * 0.095, rw + 0.01, zr * 0.5 + 0.02), bev=0.004)
        _coil_spring(b, "plastic_red", 0.0, rw + 0.08, zr + 0.22, sh - 0.12, zr + 0.28, r=0.026, coils=4)

    if is_fairing or is_adv:
        nose_z = zf + (0.04 if st_spec.get("hayabusa") else 0.0)
        z_fair_lo = min(seat_z + 0.28, zf - rw - 0.04)
        mid_fair_y = max(rw * 2.0 + 0.08, head_y - 0.04)
        fairing = loft([
            rsec(0.24, fy + 0.04, head_y - 0.10, z_fair_lo, 0.06),
            rsec(0.38 if st_spec.get("hayabusa") else 0.34, mid_fair_y - 0.12, head_y + 0.04, zf - 0.12, 0.09),
            rsec(0.24, mid_fair_y - 0.08, head_y + 0.08, nose_z + 0.02, 0.05),
        ])
        b.add(hs_subd(fairing, 1, 0.0), "paint", tint=1)
        if not is_adv:
            b.add(box(0.20, 0.10, 0.34), "plastic_black", M(0, 0.22, 0.06), bev=0.008)
        if st_spec.get("beak"):
            b.add(loft([
                rsec(0.18, head_y - 0.12, head_y - 0.04, zf - 0.04, 0.03),
                rsec(0.11, head_y - 0.15, head_y - 0.09, zf + 0.16, 0.02),
            ]), "paint", tint=1)
        if st_spec.get("m1_duct"):
            b.add(box(0.085, 0.052, 0.045), "plastic_black", M(0, head_y - 0.03, nose_z + 0.03, -0.25), bev=0.004)
        if st_spec.get("dual_head") or is_adv:
            for sx in (1, -1):
                b.add(box(0.088, 0.046, 0.028), "led_drl",
                      M(sx * 0.072, head_y - 0.03, nose_z + 0.03, -0.22, sx * 0.22), bev=0.004)
        else:
            _add_rect_lamp(b, 0.0, head_y - 0.03, nose_z + 0.03, w=0.13, h=0.068, d=0.028, shell_mat="plastic_black", led=True)
        ws_top = _clamp(H - 0.02, head_y + 0.18, head_y + (0.48 if is_adv else 0.26))
        bg.add(solid_loft([
            [(-0.15, head_y + 0.05, nose_z - 0.02), (-0.12, ws_top, zf - 0.18)],
            [(0.0, head_y + 0.08, nose_z + 0.04), (0.0, ws_top + 0.03, zf - 0.14)],
            [(0.15, head_y + 0.05, nose_z - 0.02), (0.12, ws_top, zf - 0.18)],
        ], 0.008), "glass")
        _mirror_pair(b, 0.14, head_y + 0.10, nose_z - 0.08, stem_h=0.11, out_x=0.09, body_mat="plastic_black")
    else:
        for sx in (1, -1):
            b.add(box(0.048, 0.18, 0.18), "paint",
                  M(sx * 0.145, sh - 0.03, head_z - 0.08, -0.25), tint=1, bev=0.006)
        if st_spec.get("round_head"):
            _add_round_lamp(st, 0.0, head_y + 0.01, head_z + 0.10, r=0.070, depth=0.088, shell_mat="chrome")
        else:
            _add_rect_lamp(st, 0.0, head_y + 0.01, head_z + 0.105, w=0.14, h=0.082, d=0.068, shell_mat="plastic_black", led=True)
            st.add(box(0.16, 0.11, 0.05), "paint", M(0, head_y + 0.03, head_z + 0.08, -0.35), tint=1, bev=0.006)

    pipes = (-1, 1) if st_spec.get("twin_pipe") else (-1,)
    for sx in pipes:
        _add_muffler(b, sx, (sx * 0.06, 0.36, 0.12), (sx * 0.12, 0.21, 0.02),
                     (sx * 0.15, 0.30, zr - 0.04), muf_len=0.40,
                     r_front=0.032, r_back=(0.044 if st_spec.get("hayabusa") else 0.036),
                     pitch=0.28, pipe_r=0.016, pipe_mat="steel_dark", can_mat="steel_dark", shield_mat="alu")

    for sx in (1, -1):
        b.add(cyl(0.011, 0.011, 0.064, 5), "alu", M(sx * (fx - 0.03), fy - 0.01, fz, 0, 0, pi / 2))
        b.add(box(0.084, 0.026, 0.032), "rubber", M(sx * (fx + 0.02), fy - 0.01, fz), bev=0.003)

    tail_cowl = loft([
        rsec(0.22, sh - 0.14, sh - 0.02, seat_z - 0.06, 0.05),
        rsec(0.24, sh - 0.12, sh + 0.04, (seat2_z if seat2_z else seat_z - 0.28), 0.05),
        rsec(0.12, sh - 0.02, sh + 0.08, zr - 0.18, 0.03),
    ])
    b.add(hs_subd(tail_cowl, 1, 0.0), "paint", tint=1)
    if seat2_z is None:
        sad = loft([rsec(0.18, sh - 0.06, sh + 0.002, seat_z + 0.14, 0.04),
                    rsec(0.23, sh - 0.06, sh + 0.005, seat_z - 0.18, 0.04)])
        b.add(hs_subd(sad, 1, 0.0), "vinyl")
    else:
        sad = loft([rsec(0.20, sh - 0.06, sh + 0.002, seat_z + 0.14, 0.04),
                    rsec(0.25, sh - 0.06, sh + 0.002, seat_z - 0.13, 0.05),
                    rsec(0.19, sh - 0.04, sh + 0.085, seat2_z - 0.08, 0.04)])
        b.add(hs_subd(sad, 1, 0.0), "vinyl")
        if st_spec.get("hayabusa"):
            b.add(box(0.20, 0.095, 0.24), "paint", M(0, sh + 0.085, seat2_z - 0.04, -0.15), tint=1, bev=0.016)

    if is_adv:
        _add_bike_rack(b, rw, zr)

    tail_z = zr - rw * 0.88
    b.add(box(0.11, 0.044, 0.030), "lens_red", M(0, sh + 0.01, zr - 0.20, -0.25), bev=0.004)
    b.add(sweep([(0.0, sh - 0.02, zr - 0.18), (0.0, rw + 0.18, tail_z - 0.02)], 0.014, 5), "plastic_black")
    _add_plate_pad(B, b, pad_y=rw + 0.16, pad_z=tail_z - 0.03, tilt=0.30, size=(0.16, 0.118))

    B.set_kickstand(pivot_pos=(0.110, max(0.20, rw - 0.04), -0.18), fx=0.27, fz_off=-0.16, lean_rz=-0.145, strut_r=0.011)
    s2 = (0.0, sh + 0.085, seat2_z) if seat2_z is not None else None
    _emit_bike_anchors(B, (0.0, sh, seat_z), s2, gx, gy, gz, fx + 0.02, fy, fz)


# ===================================================================================================
# ENTRY POINT
# ===================================================================================================
_BUILDERS = {
    "bicycle_diamond": _build_bicycle_diamond,
    "bicycle_stepthrough": _build_bicycle_stepthrough,
    "bicycle_mtb_ebike": _build_bicycle_mtb_ebike,
    "moped_vintage": _build_moped_vintage,
    "scooter_classic_steel": _build_scooter,
    "underbone_cub_wave": _build_underbone,
    "moto_standard_retro": _build_moto_standard_retro,
    "moto_sport_adv": _build_moto_sport_adv,
}


def build_2w(B, sp):
    """Build any of the 172 two-wheeled vehicle specs in `catalog.py`."""
    bname = sp["builder"]
    fn = _BUILDERS.get(bname)
    if fn is None:
        raise ValueError(f"Unsupported 2W builder '{bname}' for vehicle '{sp.get('id')}'")
    return fn(B, sp)
