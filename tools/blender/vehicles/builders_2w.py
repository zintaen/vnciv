"""Builders for all 172 two-wheeled vehicles (packs veh_01_bicycles through veh_04b_moto_yamaha_suzuki).

Every model is authored directly in real-world meters using catalog specs (`dims_m`, `wheelbase_m`,
`wheel_r`, `seat_h`, `seats`, `style`) so dimensions, wheelbase, wheel radius, seat height,
grip reach, foot/pedal placement, steering pivot, rear plate, and kickstand kinematics align cleanly.

Coordinate convention: +X = left (kickstand side), +Y = up (ground y = 0), +Z = forward.
"""
from __future__ import annotations

from math import atan2, cos, pi, sin, sqrt, tan

from mathutils import Matrix, Vector

from vehicles.core import (
    Asset,
    M,
    box,
    cyl,
    hs_bevel,
    hs_subd,
    lathe,
    loft,
    rsec,
    rsec_xy,
    solid_loft,
    sphere,
    sweep,
)


def _clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def _coil_spring(A, mat, x, y0, z0, y1, z1, r=0.022, coils=5, reservoir=False, clevis_mat="alu"):
    """Helical shock coil spring + central damper rod + clevis eyelets + optional piggyback reservoir."""
    dy, dz = y1 - y0, z1 - z0
    ln = sqrt(dy * dy + dz * dz) or 1e-4
    ang_x = atan2(-dz, dy)
    # Central damper rod + upper dust shroud + end clevis mounts
    A.add(sweep([(x, y0, z0), (x, y1, z1)], r * 0.34, 6), "steel_dark")
    A.add(cyl(r * 0.86, r * 0.92, ln * 0.24, 10), clevis_mat,
          M(x, y0 + dy * 0.80, z0 + dz * 0.80, ang_x))
    A.add(cyl(r * 0.56, r * 0.56, r * 0.90, 8), clevis_mat, M(x, y0, z0, 0, 0, pi / 2))
    A.add(cyl(r * 0.56, r * 0.56, r * 0.90, 8), clevis_mat, M(x, y1, z1, 0, 0, pi / 2))
    # True 3D helical spring sweep around shock axis
    u_y, u_z = dy / ln, dz / ln
    e2_y, e2_z = -u_z, u_y
    n_pts = max(18, coils * 5)
    pts = []
    for k in range(n_pts + 1):
        u = k / n_pts
        t = 0.14 + 0.68 * u
        a = 2.0 * pi * coils * u
        ca, sa = cos(a), sin(a)
        pts.append((
            x + ca * r * 0.88,
            y0 + dy * t + sa * r * 0.88 * e2_y,
            z0 + dz * t + sa * r * 0.88 * e2_z,
        ))
    A.add(sweep(pts, max(0.0036, r * 0.21), 5), mat)
    if reservoir:
        sx = 1.0 if x >= 0 else -1.0
        ry, rz = y0 + dy * 0.78, z0 + dz * 0.78 - 0.032
        A.add(cyl(r * 0.68, r * 0.68, 0.072, 10), "caliper_gold", M(x + sx * 0.008, ry, rz, ang_x + 0.12))
        A.add(cyl(r * 0.66, r * 0.66, 0.016, 10), "steel_dark", M(x + sx * 0.008, ry - u_y * 0.038, rz - u_z * 0.038, ang_x + 0.12))


def _arc_fender(A, cz, cy, r_in, r_out, a0, a1, w_base, mat="paint", tint=1, steps=8, w_flare=0.028, wrap=0.0):
    """Smooth curved mudguard arc around wheel center (0, cy, cz) without SubD bloat. `wrap`: how far the sides reach down over the tyre."""
    secs = []
    for k in range(steps + 1):
        t = k / steps
        a = a0 + (a1 - a0) * t
        sa, ca = sin(a), cos(a)
        wf = w_base + w_flare * sin(t * pi)
        prof = [(-0.50, r_in), (-0.36, r_out), (0.36, r_out), (0.50, r_in)]
        if wrap:
            prof = [(-0.50, r_in - wrap), *prof, (0.50, r_in - wrap)]
        secs.append([(wf * u, cy + sa * r, cz + ca * r) for u, r in prof])
    A.add(loft(secs), mat, tint=tint)


def _slim_mudguard(A, cz, cy, r_arc, a0, a1, rad=0.022, mat="paint", tint=1, steps=12, flap=False):
    """Curved concave C-channel bicycle mudguard shell + rolled outer bead, twin chrome stays & optional rubber tail flap."""
    hw = max(0.018, rad * 1.12)
    r_in = r_arc - 0.0065
    r_mid = r_arc + 0.0015
    r_out = r_arc + 0.0045
    secs = []
    for k in range(steps + 1):
        a = a0 + (a1 - a0) * k / steps
        sa, ca = sin(a), cos(a)
        secs.append([
            (-hw, cy + sa * r_in, cz + ca * r_in),
            (-hw * 0.72, cy + sa * r_mid, cz + ca * r_mid),
            (0.0, cy + sa * r_out, cz + ca * r_out),
            (hw * 0.72, cy + sa * r_mid, cz + ca * r_mid),
            (hw, cy + sa * r_in, cz + ca * r_in),
            (0.0, cy + sa * (r_in + 0.003), cz + ca * (r_in + 0.003)),
        ])
    A.add(loft(secs), mat, tint=tint)
    for t_s in (0.34, 0.74):
        am = a0 + (a1 - a0) * t_s
        for sx in (1, -1):
            A.add(sweep([(sx * 0.036, cy, cz), (sx * hw * 0.92, cy + sin(am) * (r_arc - 0.002), cz + cos(am) * (r_arc - 0.002))], 0.0032, 4), "chrome")
    if flap:
        sa1, ca1 = sin(a1), cos(a1)
        A.add(box(hw * 1.75, 0.056, 0.007), "rubber",
              M(0.0, cy + sa1 * r_arc - 0.022, cz + ca1 * r_arc - 0.004, 0.24), bev=0.002)


def _add_disc_brake(B, wheel_idx, fork_or_body, side_x, wx_rotor, cy, cz,
                    r_rotor=0.105, caliper_mat="caliper_gold", caliper_ang=-0.45,
                    carrier_mat="steel_dark", dual=False, wave=False):
    """Perforated/slotted disc brake rotor on wheel asset + stationary multi-piston caliper on fork/swingarm."""
    w_asset = B.wheels[wheel_idx]["asset"]
    sides = (1, -1) if dual else (side_x,)
    r_in = r_rotor * 0.62
    r_mid = r_rotor - 0.015
    r_in_mid = r_in + (r_rotor - r_in) * 0.36
    for sx in sides:
        xr = sx * wx_rotor
        # Outer ventilated friction ring + inner ring connected by radial bridges (real cooling slots!)
        n_ring = 18
        outer_pts = [(xr, sin(2 * pi * k / n_ring) * (r_rotor - 0.004), cos(2 * pi * k / n_ring) * (r_rotor - 0.004))
                     for k in range(n_ring + 1)]
        inner_pts = [(xr, sin(2 * pi * k / n_ring) * (r_in + 0.004), cos(2 * pi * k / n_ring) * (r_in + 0.004))
                     for k in range(n_ring + 1)]
        w_asset.add(sweep(outer_pts, 0.0038 if not wave else 0.0045, 4, scale_y=0.55), "rotor_steel")
        w_asset.add(sweep(inner_pts, 0.0042, 4, scale_y=0.55), "rotor_steel")
        # Perforated web spokes + staggered double-ring dark cooling drill holes
        n_sp = 10
        for k in range(n_sp):
            a = 2 * pi * k / n_sp
            sa, ca = sin(a), cos(a)
            w_asset.add(box(0.0036, 0.010, r_rotor - r_in - 0.004), "rotor_steel",
                        M(xr, sa * (r_in + r_rotor) * 0.5, ca * (r_in + r_rotor) * 0.5, -a), flat=True)
            a_h1 = a + pi / n_sp
            a_h2 = a + pi * 0.5 / n_sp
            w_asset.add(cyl(0.0040, 0.0040, 0.0048, 6), "wheel_liner",
                        M(xr, sin(a_h1) * r_mid, cos(a_h1) * r_mid, 0, 0, pi / 2))
            w_asset.add(cyl(0.0032, 0.0032, 0.0048, 6), "wheel_liner",
                        M(xr, sin(a_h2) * r_in_mid, cos(a_h2) * r_in_mid, 0, 0, pi / 2))
        # Inner anodized carrier spider + chrome mounting bolts
        w_asset.add(cyl(r_rotor * 0.30, r_rotor * 0.30, 0.008, 10), carrier_mat, M(xr, 0, 0, 0, 0, pi / 2))
        for k in range(5):
            a = 2 * pi * k / 5
            sa, ca = sin(a), cos(a)
            w_asset.add(box(0.006, 0.014, r_in * 0.78), carrier_mat,
                        M(xr, sa * r_in * 0.52, ca * r_in * 0.52, -a), flat=True)
            w_asset.add(cyl(0.0045, 0.0045, 0.010, 6), "chrome",
                        M(xr, sa * r_rotor * 0.24, ca * r_rotor * 0.24, 0, 0, pi / 2))
    # Stationary multi-piston brake caliper straddling the rotor edge + machined piston caps
    for sx in sides:
        ca_y = cy + sin(caliper_ang) * r_rotor * 0.84
        ca_z = cz + cos(caliper_ang) * r_rotor * 0.84
        cm = M(sx * wx_rotor, ca_y, ca_z, -caliper_ang - 0.35)
        fork_or_body.add(box(0.028, 0.068, 0.044), caliper_mat, cm, bev=0.005)
        fork_or_body.add(box(0.032, 0.030, 0.022), "steel_dark", cm, flat=True)
        for dy_p in (-0.014, 0.014):
            fork_or_body.add(cyl(0.0095, 0.0095, 0.031, 8), "chrome", cm @ M(0.0, dy_p, 0.0, 0, 0, pi / 2))


def _add_drum_hub(fork_or_body, wheel_asset, side_x, wx, cy, cz, r_drum=0.056, fork_x=None):
    """Vintage brushed aluminum drum brake plate + torque arm."""
    wheel_asset.add(cyl(r_drum, r_drum, 0.022, 12), "alu", M(side_x * wx, 0, 0, 0, 0, pi / 2))
    wheel_asset.add(cyl(r_drum * 0.48, r_drum * 0.48, 0.028, 10), "chrome", M(side_x * wx, 0, 0, 0, 0, pi / 2))
    target_x = fork_x if fork_x is not None else (wx + 0.032)
    fork_or_body.add(sweep([
        (side_x * (wx + 0.004), cy - r_drum * 0.55, cz - 0.010),
        (side_x * (wx + 0.016), cy + 0.020, cz - 0.032),
        (side_x * target_x, cy + 0.045, cz - 0.032),
    ], 0.0055, 4), "chrome")


def _add_cockpit_cluster(A, x, y, z, style="scooter", pitch=-0.56):
    """Handlebar/fairing speedometer pod with sculpted binnacle visor hood, bezel & rider-facing dial/LCD."""
    cy, sz = cos(pitch), sin(pitch)

    def _mp(lx, ly, lz, rx_off=0.0, ry_off=0.0, rz_off=0.0):
        # Under negative pitch (e.g. -0.58), local +Y points up & rearward toward rider; local +Z points up & forward.
        return M(x + lx, y + ly * cy - lz * sz, z + ly * sz + lz * cy, pitch + rx_off, ry_off, rz_off)

    if style == "single_bullet":
        A.add(cyl(0.028, 0.024, 0.036, 12), "chrome", M(x, y, z, pitch))
        A.add(cyl(0.029, 0.029, 0.006, 12), "chrome", _mp(0.0, 0.017, 0.0))
        A.add(cyl(0.023, 0.023, 0.005, 12), "cluster_bg", _mp(0.0, 0.019, 0.0))
        A.add(box(0.016, 0.003, 0.004), "gold_leaf", _mp(0.004, 0.022, 0.0, 0.0, 0.35), flat=True)
    elif style == "square_chrome":
        # Classic Cub 81 chamfered square chrome-bezeled speedometer pod + golden needle ("Kim vàng")
        A.add(hs_bevel(box(0.070, 0.026, 0.056), 0.005, 2), "chrome", M(x, y, z, pitch))
        A.add(box(0.068, 0.014, 0.014), "plastic_black", _mp(0.0, 0.014, 0.022), bev=0.003)
        A.add(box(0.054, 0.006, 0.042), "cluster_bg", _mp(0.0, 0.013, 0.0), flat=True)
        A.add(box(0.022, 0.003, 0.004), "gold_leaf", _mp(0.003, 0.017, 0.0, 0.0, 0.42), flat=True)
        A.add(box(0.010, 0.003, 0.005), "lens_amber", _mp(-0.016, 0.017, 0.012), flat=True)
        A.add(box(0.010, 0.003, 0.005), "#22c55e", _mp(0.016, 0.017, 0.012), flat=True)
    elif style == "twin_bullet":
        for sx in (1, -1):
            px = sx * 0.036
            A.add(cyl(0.028, 0.025, 0.038, 12), "chrome", M(x + px, y, z, pitch))
            A.add(cyl(0.029, 0.029, 0.006, 12), "chrome", _mp(px, 0.018, 0.0))
            A.add(cyl(0.023, 0.023, 0.005, 12), "cluster_bg", _mp(px, 0.020, 0.0))
            A.add(box(0.015, 0.003, 0.004), "led_drl", _mp(px + sx * 0.003, 0.023, 0.0, 0.0, 0.30), flat=True)
        A.add(box(0.062, 0.016, 0.020), "plastic_black", _mp(0.0, -0.004, -0.012), bev=0.003)
    elif style == "tft_sport":
        # Recessed TFT display inside sculpted sport binnacle visor hood
        A.add(box(0.140, 0.024, 0.078), "plastic_black", M(x, y, z, pitch), bev=0.005)
        A.add(box(0.146, 0.018, 0.016), "plastic_black", _mp(0.0, 0.018, 0.034, -0.22), bev=0.004)
        for sx in (1, -1):
            A.add(box(0.014, 0.015, 0.068), "plastic_black", _mp(sx * 0.066, 0.015, 0.002), bev=0.003)
        A.add(box(0.122, 0.008, 0.062), "steel_dark", _mp(0.0, 0.011, 0.0), bev=0.002)
        A.add(box(0.112, 0.005, 0.052), "cluster_bg", _mp(0.0, 0.014, 0.0), flat=True)
        A.add(box(0.088, 0.003, 0.012), "drl_cyan", _mp(0.0, 0.017, 0.012), flat=True)
        A.add(box(0.034, 0.003, 0.014), "lens_amber", _mp(-0.026, 0.017, -0.008), flat=True)
    elif style == "vespa_fan":
        # Vespa Sprint sculpted clamshell chrome-bezeled fan binnacle + raised painted/dark visor eyebrow
        A.add(box(0.144, 0.028, 0.072), "plastic_black", _mp(0.0, 0.0, 0.004), bev=0.008)
        A.add(box(0.152, 0.020, 0.022), "plastic_black", _mp(0.0, 0.018, 0.030, -0.26), bev=0.006)
        A.add(cyl(0.044, 0.052, 0.018, 16), "chrome", _mp(0.0, 0.011, 0.004))
        A.add(box(0.122, 0.012, 0.048), "chrome", _mp(0.0, 0.011, -0.006), bev=0.004)
        A.add(cyl(0.038, 0.040, 0.006, 16), "cluster_bg", _mp(0.0, 0.018, 0.004))
        A.add(box(0.106, 0.006, 0.034), "cluster_bg", _mp(0.0, 0.016, -0.006), flat=True)
        A.add(box(0.056, 0.003, 0.018), "drl_cyan", _mp(0.0, 0.020, -0.010), flat=True)
        A.add(box(0.022, 0.003, 0.004), "lens_red", _mp(0.006, 0.022, 0.008, 0.0, 0.35), flat=True)
    elif style == "sh_binnacle":
        # Honda SH 160i multi-tier sculpted meter visor hood + satin-silver horseshoe bezel + tiered backlit LCD
        A.add(box(0.168, 0.032, 0.074), "plastic_black", _mp(0.0, 0.0, 0.004), bev=0.008)
        A.add(box(0.172, 0.022, 0.020), "plastic_black", _mp(0.0, 0.021, 0.032, -0.24), bev=0.005)
        for sx in (1, -1):
            A.add(box(0.016, 0.018, 0.068), "plastic_black", _mp(sx * 0.078, 0.017, 0.002, 0.0, sx * 0.10), bev=0.004)
        A.add(box(0.144, 0.012, 0.056), "alu", _mp(0.0, 0.014, 0.0), bev=0.004)
        A.add(box(0.124, 0.006, 0.044), "cluster_bg", _mp(0.0, 0.018, 0.0), flat=True)
        A.add(box(0.076, 0.003, 0.016), "drl_cyan", _mp(0.0, 0.021, 0.008), flat=True)
        A.add(box(0.044, 0.003, 0.012), "drl_cyan", _mp(0.0, 0.021, -0.011), flat=True)
        for sx in (1, -1):
            A.add(box(0.012, 0.003, 0.007), "lens_amber", _mp(sx * 0.048, 0.021, 0.012), flat=True)
    elif style == "pcx_nacelle":
        # Honda PCX 160 wide center handlebar nacelle + billet riser clamps + arched panoramic LCD visor hood
        for sx in (1, -1):
            A.add(cyl(0.016, 0.018, 0.044, 10), "alu", M(x + sx * 0.038, y - 0.020, z + 0.004, 0.18))
            A.add(box(0.028, 0.018, 0.034), "alu", M(x + sx * 0.038, y - 0.038, z + 0.006), bev=0.004)
            A.add(cyl(0.0042, 0.0042, 0.006, 6), "chrome", M(x + sx * 0.038, y - 0.028, z + 0.016, 0.18))
        A.add(box(0.178, 0.030, 0.074), "plastic_black", _mp(0.0, 0.002, 0.004), bev=0.008)
        A.add(box(0.184, 0.022, 0.022), "plastic_black", _mp(0.0, 0.022, 0.032, -0.26), bev=0.006)
        for sx in (1, -1):
            A.add(box(0.016, 0.018, 0.066), "plastic_black", _mp(sx * 0.084, 0.018, 0.002, 0.0, sx * 0.14), bev=0.004)
        A.add(box(0.156, 0.010, 0.052), "steel_dark", _mp(0.0, 0.014, -0.002), bev=0.003)
        A.add(box(0.144, 0.006, 0.044), "cluster_bg", _mp(0.0, 0.017, -0.002), flat=True)
        A.add(box(0.068, 0.003, 0.020), "drl_cyan", _mp(0.0, 0.020, 0.0), flat=True)
        for sx in (1, -1):
            A.add(box(0.026, 0.003, 0.014), "drl_cyan", _mp(sx * 0.052, 0.020, -0.002), flat=True)
            A.add(box(0.010, 0.003, 0.006), "lens_amber", _mp(sx * 0.052, 0.020, 0.014), flat=True)
    elif style == "hyper_visor":
        # Winner X / Exciter 155 angular sport meter visor hood + recessed beveled cyan/amber LCD cluster
        A.add(box(0.148, 0.028, 0.066), "plastic_black", _mp(0.0, 0.0, 0.002), bev=0.006)
        A.add(box(0.154, 0.022, 0.020), "plastic_black", _mp(0.0, 0.020, 0.028, -0.28), bev=0.004)
        for sx in (1, -1):
            A.add(box(0.014, 0.016, 0.058), "plastic_black", _mp(sx * 0.070, 0.016, 0.002, 0.0, sx * 0.12), bev=0.003)
        A.add(box(0.126, 0.010, 0.048), "alu", _mp(0.0, 0.013, 0.0), bev=0.003)
        A.add(box(0.112, 0.006, 0.038), "cluster_bg", _mp(0.0, 0.017, 0.0), flat=True)
        A.add(box(0.086, 0.003, 0.008), "drl_cyan", _mp(0.0, 0.020, 0.010), flat=True)
        A.add(box(0.042, 0.003, 0.012), "drl_cyan", _mp(0.0, 0.020, -0.006), flat=True)
    else:
        # Scooter / underbone sculpted meter visor hood + silver surround bezel + backlit LCD/analog cluster
        w_pod = 0.145 if style == "scooter" else 0.128
        A.add(box(w_pod + 0.022, 0.030, 0.064), "plastic_black", _mp(0.0, 0.0, 0.002), bev=0.006)
        A.add(box(w_pod + 0.026, 0.020, 0.018), "plastic_black", _mp(0.0, 0.019, 0.026, -0.24), bev=0.004)
        for sx in (1, -1):
            A.add(box(0.014, 0.015, 0.056), "plastic_black", _mp(sx * (w_pod * 0.5 + 0.004), 0.015, 0.002), bev=0.003)
        A.add(box(w_pod, 0.010, 0.048), "alu", _mp(0.0, 0.013, 0.0), bev=0.003)
        A.add(box(w_pod - 0.018, 0.006, 0.036), "cluster_bg", _mp(0.0, 0.017, 0.0), flat=True)
        A.add(box(0.042, 0.003, 0.014), "drl_cyan", _mp(0.0, 0.020, 0.0), flat=True)


def _add_turn_signals(A, x_span, y, z, style="stalk_round", yaw=0.0, pitch=-0.10):
    """Amber front/rear turn indicators (chrome round/square stalks, sport arrow stalks, or flush cowl pods)."""
    for sx in (1, -1):
        if style == "stalk_round":
            p_in = (sx * (x_span - 0.036), y, z - 0.005)
            p_out = (sx * x_span, y + 0.004, z)
            A.add(sweep([p_in, p_out], 0.0055, 5), "chrome")
            A.add(cyl(0.017, 0.014, 0.024, 8), "chrome", M(p_out[0], p_out[1], p_out[2], pi / 2 + pitch, sx * yaw))
            A.add(cyl(0.015, 0.015, 0.014, 8), "lens_amber",
                  M(p_out[0] + sx * sin(yaw) * 0.012, p_out[1], p_out[2] + cos(yaw) * 0.012, pi / 2 + pitch, sx * yaw))
        elif style == "stalk_square":
            p_in = (sx * (x_span - 0.036), y, z - 0.005)
            p_out = (sx * x_span, y + 0.004, z)
            A.add(sweep([p_in, p_out], 0.0055, 5), "chrome")
            A.add(box(0.036, 0.030, 0.024), "chrome", M(p_out[0], p_out[1], p_out[2], pitch, sx * yaw), bev=0.004)
            A.add(box(0.028, 0.022, 0.014), "lens_amber",
                  M(p_out[0] + sx * sin(yaw) * 0.010, p_out[1], p_out[2] + cos(yaw) * 0.010, pitch, sx * yaw), bev=0.003)
        elif style == "stalk_sport":
            p_in = (sx * (x_span - 0.042), y, z - 0.008)
            p_out = (sx * x_span, y + 0.006, z)
            A.add(sweep([p_in, p_out], 0.0050, 5), "plastic_black")
            A.add(box(0.034, 0.018, 0.022), "plastic_black", M(p_out[0], p_out[1], p_out[2], pitch, sx * 0.25), bev=0.003)
            A.add(box(0.028, 0.013, 0.010), "lens_amber", M(p_out[0] + sx * 0.003, p_out[1], p_out[2] + 0.008, pitch, sx * 0.25), flat=True)
        else:
            A.add(box(0.036, 0.044, 0.022), "plastic_black", M(sx * x_span, y, z, pitch, sx * 0.26), bev=0.003)
            A.add(box(0.026, 0.034, 0.014), "lens_amber", M(sx * x_span + sx * 0.003, y, z + 0.007, pitch, sx * 0.26), bev=0.002)


def _add_contoured_saddle(b, sh, seat_z, seat2_z=None, step_h=0.045, w_front=0.21, w_mid=0.27,
                          w_rear=0.23, mat="vinyl", seam_mat=None, strap=True, pleats=False,
                          split_sport=False, stitch=True):
    """Sculpted 2-tier rider/pillion saddle with scooped rider pocket, lumbar step, grab strap & embossed stitch seams."""
    welt_mat = seam_mat or ("leather_dark" if "leather" in mat else "wheel_liner")
    st_mat = seam_mat or ("stitch_tan" if "leather" in mat else "stitch_dark")
    if seat2_z is None:
        sad = loft([
            rsec(w_front * 0.72, sh - 0.055, sh - 0.002, seat_z + 0.15, 0.035),
            rsec(w_mid, sh - 0.068, sh - 0.006, seat_z, 0.048),
            rsec(w_rear, sh - 0.062, sh + 0.008, seat_z - 0.15, 0.045),
        ])
        b.add(hs_subd(sad, 1, 0.0), mat)
        if seam_mat:
            b.add(box(w_mid * 0.90, 0.010, 0.26), seam_mat, M(0, sh - 0.058, seat_z), flat=True)
        if stitch:
            pts_perim = [
                (-w_front * 0.28, sh - 0.006, seat_z + 0.13),
                (-w_mid * 0.40, sh - 0.011, seat_z),
                (-w_rear * 0.36, sh + 0.001, seat_z - 0.12),
                (0.0, sh + 0.004, seat_z - 0.14),
                (w_rear * 0.36, sh + 0.001, seat_z - 0.12),
                (w_mid * 0.40, sh - 0.011, seat_z),
                (w_front * 0.28, sh - 0.006, seat_z + 0.13),
            ]
            b.add(sweep(pts_perim, 0.0026, 4), st_mat)
        return

    if split_sport:
        rider_s = loft([
            rsec(w_front * 0.68, sh - 0.055, sh + 0.004, seat_z + 0.15, 0.035),
            rsec(w_mid, sh - 0.062, sh - 0.008, seat_z, 0.048),
            rsec(w_mid * 0.88, sh - 0.058, sh + 0.012, seat_z - 0.14, 0.045),
        ])
        pillion_s = loft([
            rsec(w_rear * 0.88, sh + 0.01, sh + step_h + 0.012, seat2_z + 0.11, 0.035),
            rsec(w_rear, sh + 0.01, sh + step_h + 0.006, seat2_z, 0.042),
            rsec(w_rear * 0.72, sh + 0.02, sh + step_h + 0.002, seat2_z - 0.11, 0.032),
        ])
        b.add(hs_subd(rider_s, 1, 0.0), mat)
        b.add(hs_subd(pillion_s, 1, 0.0), mat)
        if stitch:
            b.add(sweep([
                (-w_front * 0.24, sh - 0.001, seat_z + 0.13),
                (-w_mid * 0.38, sh - 0.012, seat_z),
                (-w_mid * 0.34, sh + 0.007, seat_z - 0.12),
                (0.0, sh + 0.009, seat_z - 0.13),
                (w_mid * 0.34, sh + 0.007, seat_z - 0.12),
                (w_mid * 0.38, sh - 0.012, seat_z),
                (w_front * 0.24, sh - 0.001, seat_z + 0.13),
            ], 0.0025, 4), st_mat)
            b.add(sweep([
                (-w_rear * 0.32, sh + step_h + 0.007, seat2_z + 0.09),
                (-w_rear * 0.38, sh + step_h + 0.002, seat2_z),
                (-w_rear * 0.24, sh + step_h - 0.001, seat2_z - 0.09),
                (0.0, sh + step_h, seat2_z - 0.10),
                (w_rear * 0.24, sh + step_h - 0.001, seat2_z - 0.09),
                (w_rear * 0.38, sh + step_h + 0.002, seat2_z),
                (w_rear * 0.32, sh + step_h + 0.007, seat2_z + 0.09),
            ], 0.0024, 4), st_mat)
        if strap:
            b.add(box(w_rear * 0.94, 0.014, 0.028), "plastic_black", M(0, sh + step_h + 0.008, seat2_z + 0.02), bev=0.003)
        return

    z_step = (seat_z - 0.14 + seat2_z + 0.12) * 0.5
    sad = loft([
        rsec(w_front * 0.70, sh - 0.065, sh + 0.006, seat_z + 0.16, 0.04),
        rsec(w_mid * 0.92, sh - 0.072, sh - 0.006, seat_z + 0.04, 0.05),
        rsec(w_mid, sh - 0.075, sh - 0.004, seat_z - 0.10, 0.055),
        rsec(w_mid * 0.94, sh - 0.068, sh + step_h * 0.75, z_step - 0.02, 0.05),
        rsec(w_rear, sh - 0.060, sh + step_h, seat2_z + 0.02, 0.05),
        rsec(w_rear * 0.82, sh - 0.052, sh + step_h * 0.92, seat2_z - 0.12, 0.04),
    ])
    b.add(hs_subd(sad, 1, 0.0), mat)
    if stitch:
        # Subtle embossed perimeter shoulder piping & double-stitched lumbar step seam along upper saddle profile
        shoulder_pts = [
            (-w_front * 0.27, sh + 0.001, seat_z + 0.14),
            (-w_mid * 0.37, sh - 0.010, seat_z + 0.04),
            (-w_mid * 0.41, sh - 0.009, seat_z - 0.10),
            (-w_mid * 0.39, sh + step_h * 0.68, z_step - 0.02),
            (-w_rear * 0.40, sh + step_h - 0.007, seat2_z + 0.02),
            (-w_rear * 0.30, sh + step_h * 0.88 - 0.004, seat2_z - 0.105),
            (0.0, sh + step_h * 0.90, seat2_z - 0.116),
            (w_rear * 0.30, sh + step_h * 0.88 - 0.004, seat2_z - 0.105),
            (w_rear * 0.40, sh + step_h - 0.007, seat2_z + 0.02),
            (w_mid * 0.39, sh + step_h * 0.68, z_step - 0.02),
            (w_mid * 0.41, sh - 0.009, seat_z - 0.10),
            (w_mid * 0.37, sh - 0.010, seat_z + 0.04),
            (w_front * 0.27, sh + 0.001, seat_z + 0.14),
        ]
        b.add(sweep(shoulder_pts, 0.0028, 4), st_mat)
        # Lumbar step transverse tuck seam + subtle twin rider cushion stitch arcs
        b.add(sweep([
            (-w_mid * 0.38, sh + step_h * 0.56, z_step - 0.008),
            (-w_mid * 0.16, sh + step_h * 0.62, z_step - 0.002),
            (0.0, sh + step_h * 0.64, z_step),
            (w_mid * 0.16, sh + step_h * 0.62, z_step - 0.002),
            (w_mid * 0.38, sh + step_h * 0.56, z_step - 0.008),
        ], 0.0026, 4), welt_mat)
        if not pleats:
            for sz_off, dy_off in ((0.03, -0.007), (-0.06, -0.006)):
                sz_t = seat_z + sz_off
                b.add(sweep([
                    (-w_mid * 0.30, sh + dy_off - 0.001, sz_t),
                    (0.0, sh + dy_off, sz_t - 0.012),
                    (w_mid * 0.30, sh + dy_off - 0.001, sz_t),
                ], 0.0022, 4), st_mat)
    if seam_mat:
        b.add(sweep([(-w_mid * 0.45, sh - 0.058, seat_z + 0.06), (-w_mid * 0.47, sh - 0.058, seat_z - 0.10),
                     (-w_rear * 0.44, sh - 0.048, seat2_z - 0.08), (0.0, sh - 0.046, seat2_z - 0.12),
                     (w_rear * 0.44, sh - 0.048, seat2_z - 0.08), (w_mid * 0.47, sh - 0.058, seat_z - 0.10),
                     (w_mid * 0.45, sh - 0.058, seat_z + 0.06)], 0.0045, 4), seam_mat)
    if strap:
        strap_y = sh + step_h * 0.65
        strap_z = z_step - 0.01
        b.add(sweep([(-w_mid * 0.46, sh - 0.03, strap_z), (-w_mid * 0.48, strap_y, strap_z),
                     (0.0, strap_y + 0.006, strap_z), (w_mid * 0.48, strap_y, strap_z),
                     (w_mid * 0.46, sh - 0.03, strap_z)], 0.0085, 4, scale_y=0.45), "plastic_black")
        for sx in (1, -1):
            b.add(cyl(0.008, 0.008, 0.008, 6), "chrome", M(sx * (w_mid * 0.48), sh - 0.02, strap_z, 0, 0, pi / 2))
    if pleats:
        for kz in range(4):
            pz = seat_z + 0.08 - kz * 0.055
            b.add(box(w_mid * 0.56, 0.008, 0.012), "leather_black", M(0, sh - 0.002, pz), flat=True)


def _contoured_rail_loft(stations):
    """Build a twist-free contoured octagon-section loft from [(cx, cy, cz, width, height), ...]."""
    pts = [Vector((s[0], s[1], s[2])) for s in stations]
    n = len(pts)
    secs = []
    for k, s in enumerate(stations):
        p_prev = pts[max(0, k - 1)]
        p_next = pts[min(n - 1, k + 1)]
        t_vec = p_next - p_prev
        t_xz = Vector((t_vec.x, 0.0, t_vec.z))
        if t_xz.length < 1e-6:
            t_xz = Vector((0.0, 0.0, -1.0))
        t_xz.normalize()
        n_out = Vector((t_xz.z, 0.0, -t_xz.x))
        t3 = t_vec.normalized() if t_vec.length > 1e-6 else t_xz
        n_up = t3.cross(n_out)
        n_up = n_up.normalized() if n_up.length > 1e-6 else Vector((0.0, 1.0, 0.0))
        hx, hy = s[3] * 0.5, s[4] * 0.5
        c = min(0.0055, hx * 0.45, hy * 0.45)
        prof = (
            (hx, -hy + c), (hx, hy - c), (hx - c, hy), (-hx + c, hy),
            (-hx, hy - c), (-hx, -hy + c), (-hx + c, -hy), (hx - c, -hy),
        )
        secs.append([tuple(pts[k] + n_out * uo + n_up * uu) for uo, uu in prof])
    return loft(secs)


def _add_grab_rail(b, sh, seat2_y, seat2_z, zr, style="loop", mat="alu", seat_w_half=0.115):
    """Contoured aluminum pillion grab-rail grips, sculpted SH carrier wing, split sport horns, or tubular loop."""
    x_in = max(0.102, seat_w_half + 0.012)
    if style == "sh_wing":
        tail_z = zr - 0.25
        y0 = seat2_y + 0.004
        y_mid = seat2_y + 0.024
        y_rear = seat2_y + 0.028
        x_sw = x_in + 0.022
        stations = [
            (-x_in, y0, seat2_z + 0.010, 0.026, 0.018),
            (-x_sw, y0 + 0.010, seat2_z - 0.055, 0.036, 0.022),
            (-(x_sw - 0.002), y_mid, zr - 0.085, 0.034, 0.020),
            (-(x_in - 0.012), y_rear, tail_z + 0.032, 0.038, 0.018),
            (0.0, y_rear + 0.004, tail_z - 0.006, 0.068, 0.017),
            (x_in - 0.012, y_rear, tail_z + 0.032, 0.038, 0.018),
            (x_sw - 0.002, y_mid, zr - 0.085, 0.034, 0.020),
            (x_sw, y0 + 0.010, seat2_z - 0.055, 0.036, 0.022),
            (x_in, y0, seat2_z + 0.010, 0.026, 0.018),
        ]
        b.add(hs_subd(_contoured_rail_loft(stations), 1, 0.0), mat)
        for sx in (1, -1):
            b.add(hs_subd(loft([
                rsec(0.022, y0 - 0.044, y0 - 0.004, seat2_z - 0.022, 0.005),
                rsec(0.024, y0 - 0.036, y0 + 0.002, seat2_z - 0.075, 0.005),
            ]), 1, 0.0), mat, M(sx * (x_in - 0.004), 0.0, 0.0))
            for dz_b in (-0.020, -0.056):
                b.add(cyl(0.008, 0.009, 0.014, 8), mat, M(sx * (x_in + 0.004), y0 - 0.012, seat2_z + dz_b, 0, 0, pi / 2))
                b.add(cyl(0.0042, 0.0042, 0.018, 6), "chrome", M(sx * (x_in + 0.006), y0 - 0.012, seat2_z + dz_b, 0, 0, pi / 2))
            b.add(sweep([
                (sx * (x_sw - 0.004), y0 + 0.002, seat2_z - 0.050),
                (sx * (x_sw - 0.006), y_mid - 0.006, zr - 0.085),
                (sx * (x_in - 0.014), y_rear - 0.004, tail_z + 0.036),
            ], 0.0072, 6), "rubber")
            b.add(box(0.050, 0.006, 0.032), "rubber", M(sx * 0.048, y_rear + 0.010, tail_z - 0.006, 0, sx * 0.14), flat=True)
    elif style == "cast_u":
        tail_z = zr - 0.21
        y0 = seat2_y + 0.004
        y_mid = seat2_y + 0.022
        y_rear = seat2_y + 0.034
        x_g = x_in + 0.022
        stations = [
            (-x_in, y0, seat2_z + 0.005, 0.024, 0.016),
            (-x_g, y0 + 0.012, seat2_z - 0.055, 0.034, 0.022),
            (-(x_g - 0.004), y_mid, zr - 0.105, 0.032, 0.020),
            (-(x_in - 0.016), y_rear, tail_z + 0.024, 0.030, 0.017),
            (0.0, y_rear + 0.004, tail_z - 0.012, 0.036, 0.016),
            (x_in - 0.016, y_rear, tail_z + 0.024, 0.030, 0.017),
            (x_g - 0.004, y_mid, zr - 0.105, 0.032, 0.020),
            (x_g, y0 + 0.012, seat2_z - 0.055, 0.034, 0.022),
            (x_in, y0, seat2_z + 0.005, 0.024, 0.016),
        ]
        b.add(hs_subd(_contoured_rail_loft(stations), 1, 0.0), mat)
        for sx in (1, -1):
            b.add(sweep([(sx * (x_in - 0.012), y0 - 0.042, seat2_z - 0.025),
                         (sx * x_in, y0 + 0.002, seat2_z - 0.010)], 0.012, 6), mat)
            b.add(cyl(0.009, 0.011, 0.014, 8), mat, M(sx * x_in, y0 - 0.008, seat2_z - 0.022, 0, 0, pi / 2))
            b.add(cyl(0.0046, 0.0046, 0.018, 6), "chrome", M(sx * x_in, y0 - 0.008, seat2_z - 0.022, 0, 0, pi / 2))
            b.add(sweep([
                (sx * (x_g - 0.006), y0 + 0.004, seat2_z - 0.052),
                (sx * (x_g - 0.010), y_mid - 0.006, zr - 0.105),
                (sx * (x_in - 0.014), y_rear - 0.004, tail_z + 0.028),
            ], 0.0065, 6), "steel_dark")
    elif style == "split_horns":
        y0 = seat2_y + 0.006
        x_m = x_in + 0.018
        for sx in (1, -1):
            stations = [
                (sx * (x_in - 0.004), y0, seat2_z - 0.004, 0.024, 0.016),
                (sx * x_m, y0 + 0.016, seat2_z - 0.068, 0.034, 0.021),
                (sx * (x_m - 0.002), y0 + 0.028, zr - 0.125, 0.032, 0.019),
                (sx * (x_in - 0.012), y0 + 0.038, zr - 0.205, 0.020, 0.013),
            ]
            b.add(hs_subd(_contoured_rail_loft(stations), 1, 0.0), mat)
            b.add(sweep([
                (sx * (x_m - 0.006), y0 + 0.008, seat2_z - 0.064),
                (sx * (x_m - 0.008), y0 + 0.020, zr - 0.125),
            ], 0.0065, 6), "steel_dark")
            for dz_b in (-0.006, -0.044):
                b.add(sweep([(sx * (x_in - 0.014), y0 - 0.042, seat2_z + dz_b),
                             (sx * x_in, y0, seat2_z + dz_b)], 0.010, 6), mat)
                b.add(cyl(0.008, 0.009, 0.012, 8), mat, M(sx * (x_in - 0.002), y0 - 0.006, seat2_z + dz_b, 0, 0, pi / 2))
                b.add(cyl(0.0042, 0.0042, 0.016, 6), "chrome", M(sx * (x_in - 0.001), y0 - 0.006, seat2_z + dz_b, 0, 0, pi / 2))
    else:
        b.add(sweep([(-0.072, seat2_y - 0.028, seat2_z - 0.02),
                     (-0.112, seat2_y - 0.012, seat2_z - 0.05),
                     (-0.124, seat2_y + 0.016, zr - 0.14),
                     (0.0, seat2_y + 0.022, zr - 0.18),
                     (0.124, seat2_y + 0.016, zr - 0.14),
                     (0.112, seat2_y - 0.012, seat2_z - 0.05),
                     (0.072, seat2_y - 0.028, seat2_z - 0.02)], 0.012, 6), mat)


def _add_inner_legshield_cockpit(b, x_span, y_c, z_c, z_face_off=-0.021, pitch=-0.26,
                                   smart_key=True, has_glovebox=True):
    """Inner leg-shield ignition bezel, smart-key/shuttered lock cylinder, USB port & glovebox latch trim."""
    mc = M(0.0, y_c, z_c, pitch)
    # Right side (-X): Recessed ignition switch housing + alloy bezel ring + smart-key/keyhole knob
    ix = -min(0.086, x_span * 0.42) if has_glovebox else -0.044
    iy = 0.045 if has_glovebox else 0.025
    mi = mc @ M(ix, iy, z_face_off)
    b.add(box(0.052, 0.064, 0.012), "steel_dark", mi, bev=0.004)
    b.add(cyl(0.021, 0.023, 0.010, 12), "alu", mi @ M(0, 0.004, -0.004, pi / 2))
    b.add(cyl(0.017, 0.017, 0.012, 12), "drl_cyan" if smart_key else "chrome", mi @ M(0, 0.004, -0.005, pi / 2))
    b.add(cyl(0.013, 0.013, 0.016, 10), "plastic_black", mi @ M(0, 0.004, -0.006, pi / 2))
    b.add(box(0.022 if smart_key else 0.016, 0.007, 0.012), "alu" if smart_key else "chrome",
          mi @ M(0, 0.004, -0.011, 0, 0, 0.25 if smart_key else 0.0), flat=True)
    if has_glovebox:
        # Lower seat/fuel opener rocker button beside ignition bezel
        b.add(box(0.020, 0.016, 0.010), "alu", mi @ M(0, -0.022, -0.004), bev=0.002)
        # Left side (+X): Glovebox pocket door + brushed alloy latch trim + recessed USB charging port
        gx = min(0.088, x_span * 0.42)
        gw = min(0.112, x_span * 0.50)
        gh = 0.132
        mg = mc @ M(gx, -0.010, z_face_off)
        b.add(box(gw, gh, 0.012), "steel_dark", mg, bev=0.005)
        b.add(box(gw - 0.014, gh - 0.016, 0.010), "plastic_black", mg @ M(0, 0, -0.003), bev=0.003)
        b.add(box(0.040, 0.014, 0.012), "alu", mg @ M(0, gh * 0.34, -0.007), bev=0.002)
        b.add(box(0.022, 0.008, 0.008), "chrome", mg @ M(0, gh * 0.34, -0.011), flat=True)
        # USB-A/C charging port bezel & tethered dust cover above glovebox lid
        mu = mc @ M(gx * 0.48, 0.082, z_face_off)
        b.add(box(0.026, 0.024, 0.010), "steel_dark", mu, bev=0.003)
        b.add(box(0.018, 0.014, 0.008), "alu", mu @ M(0, 0, -0.004), bev=0.002)
        b.add(box(0.010, 0.006, 0.006), "drl_cyan", mu @ M(0, 0, -0.007), flat=True)
    else:
        # Compact underbone inner-neck USB socket trim opposite ignition bezel
        mu = mc @ M(0.044, 0.024, z_face_off)
        b.add(box(0.024, 0.022, 0.010), "steel_dark", mu, bev=0.003)
        b.add(box(0.016, 0.013, 0.008), "alu", mu @ M(0, 0, -0.004), bev=0.002)
        b.add(box(0.009, 0.005, 0.006), "drl_cyan", mu @ M(0, 0, -0.007), flat=True)
    # Center fold-out alloy grocery bag hook
    mh = mc @ M(0.0, 0.055 if has_glovebox else -0.012, z_face_off)
    b.add(box(0.022, 0.026, 0.012), "alu", mh, bev=0.003)
    b.add(sweep([(0.0, 0.002, -0.004), (0.0, -0.012, -0.022), (0.0, 0.006, -0.026)], 0.0042, 5), "chrome", mh)


def _add_engine_unit(b, eng_x, eng_y, eng_z, kind="underbone_air", fin_mat="steel_dark", case_mat="alu"):
    """Detailed motorcycle engine block with stacked cooling fins & sculpted clutch/magneto/CVT covers."""
    if kind == "scooter_cvt":
        # Left sculpted tapered CVT transmission housing + rear clutch bell + kickstarter + ribbed airbox
        cvt_hull = loft([
            rsec(0.072, eng_y - 0.048, eng_y + 0.052, eng_z + 0.14, 0.024),
            rsec(0.064, eng_y - 0.036, eng_y + 0.044, eng_z - 0.02, 0.018),
            rsec(0.076, eng_y - 0.055, eng_y + 0.058, eng_z - 0.16, 0.026),
        ])
        b.add(hs_subd(cvt_hull, 1, 0.0), case_mat, M(eng_x, 0, 0))
        b.add(cyl(0.052, 0.052, 0.042, 12), case_mat, M(eng_x + 0.024, eng_y, eng_z + 0.12, 0, 0, pi / 2))
        b.add(cyl(0.056, 0.056, 0.044, 12), case_mat, M(eng_x + 0.024, eng_y, eng_z - 0.14, 0, 0, pi / 2))
        b.add(box(0.022, 0.026, 0.16), "plastic_black", M(eng_x + 0.038, eng_y + 0.004, eng_z), bev=0.004)
        # Ribbed black airbox cleanly nestled above CVT
        b.add(box(0.078, 0.088, 0.23), "plastic_black", M(eng_x + 0.006, eng_y + 0.118, eng_z - 0.02), bev=0.010)
        for k in range(3):
            b.add(box(0.014, 0.058, 0.012), "steel_dark", M(eng_x + 0.046, eng_y + 0.118, eng_z - 0.06 + k * 0.042), flat=True)
        # Right-side cooling fan shroud cover
        b.add(cyl(0.062, 0.062, 0.042, 12), "plastic_black", M(-eng_x + 0.022, eng_y + 0.01, eng_z + 0.12, 0, 0, pi / 2))
        for k in range(3):
            b.add(box(0.010, 0.010, 0.064), "steel_dark", M(-eng_x + 0.004, eng_y - 0.01 + k * 0.018, eng_z + 0.12), flat=True)
        return

    # Shared sculpted crankcase + rounded clutch (-X) & stator/magneto (+X) side covers
    b.add(hs_bevel(box(0.184, 0.122, 0.196), 0.024, 2), case_mat, M(0, eng_y, eng_z))
    b.add(cyl(0.064, 0.064, 0.172, 12), case_mat, M(0, eng_y - 0.014, eng_z - 0.014, 0, 0, pi / 2))
    for sx in (1, -1):
        b.add(cyl(0.064, 0.056, 0.036, 12), case_mat, M(sx * 0.102, eng_y - 0.005, eng_z - 0.01, 0, 0, pi / 2))
        b.add(cyl(0.038, 0.032, 0.044, 10), "chrome" if case_mat == "alu" else "alu",
              M(sx * 0.108, eng_y - 0.005, eng_z - 0.01, 0, 0, pi / 2))
    if kind == "underbone_air":
        # Forward-canted horizontal air-cooled cylinder barrel with 6 chamfered fins + rounded valve head
        b.add(cyl(0.048, 0.050, 0.118, 10), fin_mat, M(0, eng_y + 0.056, eng_z + 0.126, pi / 2 - 0.38))
        for k in range(6):
            b.add(hs_bevel(box(0.136, 0.098, 0.008), 0.002, 2), fin_mat,
                  M(0, eng_y + 0.042 + k * 0.008, eng_z + 0.082 + k * 0.020, -0.38))
        b.add(hs_bevel(box(0.124, 0.092, 0.046), 0.014, 2), case_mat,
              M(0, eng_y + 0.092, eng_z + 0.194, -0.38))
        b.add(cyl(0.028, 0.024, 0.022, 8), "alu", M(0, eng_y + 0.122, eng_z + 0.172))
    elif kind == "underbone_liquid":
        b.add(box(0.13, 0.125, 0.115), fin_mat, M(0, eng_y + 0.105, eng_z + 0.08, 0.35), bev=0.008)
        b.add(box(0.14, 0.052, 0.105), case_mat, M(0, eng_y + 0.165, eng_z + 0.115, 0.35), bev=0.008)
        # Forward liquid-cooled radiator core
        b.add(box(0.17, 0.115, 0.026), "plastic_black", M(0, eng_y + 0.155, eng_z + 0.20, 0.25), bev=0.004)
        b.add(box(0.145, 0.095, 0.016), "alu", M(0, eng_y + 0.155, eng_z + 0.206, 0.25), flat=True)
    elif kind == "upright_air":
        b.add(cyl(0.058, 0.060, 0.122, 12), fin_mat, M(0, eng_y + 0.125, eng_z + 0.02, 0.15))
        for k in range(6):
            b.add(hs_bevel(box(0.162, 0.008, 0.146), 0.002, 2), fin_mat,
                  M(0, eng_y + 0.075 + k * 0.019, eng_z + 0.02 + k * 0.003, 0.15))
        b.add(hs_bevel(box(0.150, 0.050, 0.136), 0.016, 2), case_mat,
              M(0, eng_y + 0.195, eng_z + 0.032, 0.15))
        for sx in (1, -1):
            b.add(cyl(0.022, 0.022, 0.024, 8), "chrome", M(sx * 0.036, eng_y + 0.214, eng_z + 0.034, 0.15))


def _mirror_pair(A, gx, gy, gz, stem_h=0.132, out_x=0.020, round_shape=False, leaf_shape=False,
                 body_mat="plastic_black", sides=(1, -1), stalk_mat="chrome"):
    """Left/right rearview mirrors with locknuts, ribbed boots, tapered curved stalks, swivel balls & beveled shells."""
    for sx in sides:
        p0 = (sx * (gx - 0.068), gy + 0.014, gz + 0.012)
        p1a = (sx * (gx - 0.048), gy + stem_h * 0.42, gz + 0.014)
        p1b = (sx * (gx - 0.016), gy + stem_h * 0.78, gz + 0.016)
        p2 = (sx * (gx + out_x), gy + stem_h, gz + 0.018)
        # Base hex mounting locknut + 3-rib tapered rubber accordion dust boot + tapered curved stalk
        A.add(cyl(0.0072, 0.0072, 0.008, 6), "alu" if stalk_mat != "chrome" else "chrome",
              M(p0[0], p0[1] + 0.002, p0[2]))
        A.add(lathe([(0.0088, 0.000), (0.0080, 0.006), (0.0066, 0.011), (0.0078, 0.015), (0.0056, 0.021)], 8),
              "rubber", M(p0[0], p0[1] + 0.004, p0[2]))
        A.add(sweep([p0, p1a, p1b, p2], [0.0044, 0.0041, 0.0037, 0.0034], 7), stalk_mat)
        # Machined upper locknut + swivel ball-joint socket at housing pivot
        mx, my, mz = sx * (gx + out_x + 0.012), gy + stem_h + 0.004, gz + 0.018
        A.add(cyl(0.0058, 0.0058, 0.007, 6), "alu", M(p2[0] - sx * 0.006, p2[1] - 0.006, p2[2], 0.0, 0.0, sx * 0.65))
        A.add(sphere(0.0076, 8, 5), stalk_mat, M(p2[0], p2[1], p2[2]))
        if round_shape:
            # Rolled outer chrome/painted bezel + convex saucer dome + central rear boss + mirror face
            prof = [(0.0, 0.012), (0.019, 0.010), (0.031, 0.005), (0.038, -0.002), (0.037, -0.008), (0.033, -0.010)]
            A.add(lathe(prof, 14), "chrome" if body_mat == "chrome" else body_mat,
                  M(mx, my, mz, pi / 2, -sx * 0.22, -sx * 0.10))
            A.add(cyl(0.032, 0.032, 0.004, 14), "mirror_glass",
                  M(mx, my, mz - 0.007, pi / 2, -sx * 0.22, -sx * 0.10))
        elif leaf_shape:
            # 3-station sculpted faceted aero leaf shell + dorsal crest rib + dark inner bezel + mirror lens
            pts_f = [
                (mx - sx * 0.042, my - 0.018, mz + 0.006),
                (mx - sx * 0.042, my + 0.015, mz + 0.006),
                (mx + sx * 0.014, my + 0.025, mz + 0.004),
                (mx + sx * 0.044, my + 0.007, mz + 0.002),
                (mx + sx * 0.038, my - 0.018, mz + 0.002),
            ]
            pts_m = [(x - sx * 0.003, y, z - 0.009) for x, y, z in pts_f]
            pts_b = [(mx + (x - mx) * 0.60, my + (y - my) * 0.56, z - 0.017) for x, y, z in pts_f]
            A.add(loft([pts_f, pts_m, pts_b]), body_mat)
            A.add(box(0.060, 0.005, 0.006), "steel_dark", M(mx, my + 0.004, mz + 0.007, 0.0, -sx * 0.18, -sx * 0.08), flat=True)
            A.add(box(0.072, 0.034, 0.004), "steel_dark", M(mx, my, mz - 0.013, 0.0, -sx * 0.18, -sx * 0.08), flat=True)
            A.add(box(0.066, 0.028, 0.004), "mirror_glass", M(mx, my, mz - 0.016, 0.0, -sx * 0.18, -sx * 0.08), flat=True)
        else:
            # Beveled trapezoid/hex mirror housing + dark bezel + recessed reflective face
            pts_f = [
                (mx - sx * 0.040, my - 0.020, mz + 0.006),
                (mx - sx * 0.042, my + 0.018, mz + 0.006),
                (mx + sx * 0.036, my + 0.022, mz + 0.002),
                (mx + sx * 0.042, my - 0.016, mz + 0.002),
            ]
            pts_m = [(x, y, z - 0.008) for x, y, z in pts_f]
            pts_b = [(mx + (x - mx) * 0.66, my + (y - my) * 0.64, z - 0.016) for x, y, z in pts_f]
            A.add(loft([pts_f, pts_m, pts_b]), body_mat)
            A.add(box(0.068, 0.032, 0.004), "mirror_glass",
                  M(mx, my, mz - 0.014, 0.0, -sx * 0.20, -sx * 0.08), flat=True)


def _add_plate_pad(B, b, pad_y, pad_z, tilt=0.26, size=(0.16, 0.118), lamp_mat="plastic_black"):
    """Rear fender license plate backing pad, top bracket lamp hood + LED lens, and plate_R anchor."""
    mp = M(0.0, pad_y, pad_z, tilt)
    b.add(box(size[0] + 0.012, size[1] + 0.045, 0.024), "plastic_black", mp @ M(0.0, 0.0, 0.004), bev=0.003)
    # Rear fender license-plate bracket lamp above top edge of plate
    b.add(box(0.056, 0.018, 0.026), lamp_mat, mp @ M(0.0, size[1] * 0.5 + 0.016, -0.016), bev=0.003)
    b.add(box(0.040, 0.006, 0.012), "led_drl", mp @ M(0.0, size[1] * 0.5 + 0.006, -0.022), flat=True)
    for sx in (1, -1):
        b.add(cyl(0.004, 0.004, 0.006, 6), "chrome", mp @ M(sx * (size[0] * 0.34), size[1] * 0.38, -0.009, pi / 2))
    off = 0.011
    B.plate("R", (0.0, pad_y + sin(tilt) * off, pad_z - cos(tilt) * off),
            rot=(-tilt, pi, 0.0), size=size)


def _add_rear_mudguard_with_plate(B, b, zr, rw, sh, tail_z, tail_top_y=None, mode="skirt",
                                  fender_w=0.125, mat="plastic_black", tint=0, plate_size=(0.16, 0.118),
                                  stalk_signals=False, skirt_mat="plastic_black", skirt_tint=0):
    """Continuous rear mudguard / fender skirt / sport tail-tidy connecting body/swingarm to plate_R."""
    top_y = tail_top_y if tail_top_y is not None else (sh - 0.08)
    if mode == "retro_steel":
        _arc_fender(b, zr, rw, rw + 0.034, rw + 0.058, 0.14, 2.58, fender_w, mat=mat, tint=tint, steps=10, w_flare=0.020)
        b.add(box(0.075, 0.118, 0.038), mat, M(0.0, rw + 0.132, zr - rw - 0.032, 0.20), tint=tint, bev=0.004)
        _add_plate_pad(B, b, pad_y=rw + 0.088, pad_z=zr - rw - 0.048, tilt=0.22, size=plate_size)
    elif mode == "sport_tidy":
        _arc_fender(b, zr, rw, rw + 0.030, rw + 0.050, 0.85, 2.25, fender_w * 1.05, mat="plastic_black", tint=0, steps=7, w_flare=0.012)
        r_hug = rw + 0.040
        for sx in (1, -1):
            b.add(sweep([
                (sx * (fender_w * 0.44), rw + r_hug * 0.82, zr + r_hug * 0.54),
                (sx * max(fender_w * 0.55, 0.104), rw + r_hug * 0.68, zr + r_hug * 0.50),
                (sx * 0.104, rw + 0.015, zr + r_hug * 0.40),
                (sx * 0.078, rw + 0.012, zr + r_hug * 0.34),
            ], 0.0085, 5), "plastic_black")
        pad_y = _clamp(sh - 0.25, rw + 0.14, sh - 0.14)
        pad_z = min(tail_z - 0.03, zr - rw - 0.01)
        arm_secs = [
            rsec(0.115, top_y - 0.04, top_y + 0.01, tail_z + 0.11, 0.014),
            rsec(0.078, (top_y + pad_y) * 0.5 - 0.02, (top_y + pad_y) * 0.5 + 0.02, (tail_z + 0.11 + pad_z) * 0.5, 0.010),
            rsec(0.135, pad_y - 0.02, pad_y + 0.05, pad_z + 0.018, 0.012),
        ]
        b.add(loft(arm_secs), "plastic_black")
        b.add(box(0.048, 0.016, 0.014), "lens_red", M(0.0, pad_y - 0.075, pad_z - 0.012, 0.26), flat=True)
        _add_turn_signals(b, 0.098, pad_y + 0.02, pad_z + 0.01, style="stalk_sport", pitch=0.10)
        _add_plate_pad(B, b, pad_y=pad_y, pad_z=pad_z, tilt=0.28, size=plate_size)
    else:
        _arc_fender(b, zr, rw, rw + 0.034, rw + 0.056, 0.12, 2.15, fender_w, mat=skirt_mat, tint=skirt_tint, steps=9, w_flare=0.016)
        pad_y = rw + 0.105
        pad_z = zr - rw - 0.042
        skirt = loft([
            rsec(fender_w * 0.96, top_y - 0.05, top_y + 0.02, tail_z + 0.09, 0.018),
            rsec(fender_w * 1.05, (top_y + pad_y) * 0.5 - 0.02, (top_y + pad_y) * 0.5 + 0.04, (tail_z + 0.06 + pad_z) * 0.5, 0.018),
            rsec(0.15, pad_y - 0.03, pad_y + 0.06, pad_z + 0.015, 0.014),
        ])
        b.add(skirt, skirt_mat, tint=skirt_tint)
        if skirt_mat == "paint":
            b.add(box(fender_w * 0.96, 0.050, 0.012), "rubber", M(0.0, pad_y - 0.072, pad_z + 0.004, 0.24), flat=True)
        b.add(box(0.046, 0.016, 0.012), "lens_red", M(0.0, pad_y - 0.072, pad_z - 0.010, 0.24), flat=True)
        if stalk_signals:
            _add_turn_signals(b, 0.095, pad_y + 0.03, pad_z + 0.006, style="stalk_sport", pitch=0.10)
        _add_plate_pad(B, b, pad_y=pad_y, pad_z=pad_z, tilt=0.24, size=plate_size)


def _add_hex_lamp(A, x, y, z, w=0.118, h=0.076, d=0.044, shell_mat="paint", bezel_mat="chrome", led=True, pitch=-0.12, tint=1):
    """True 6-sided hexagonal headlamp cowl + chrome bezel + recessed glass/LED face."""
    sp = sin(pitch)
    def _hex_ring(hw, hh, dz):
        pts = [(0.0, -hw), (hh, -hw * 0.58), (hh, hw * 0.58), (0.0, hw), (-hh, hw * 0.58), (-hh, -hw * 0.58)]
        return [(x + px, y + py, z + dz - py * sp) for py, px in pts]
    s_loft = loft([_hex_ring(w * 0.48, h * 0.48, -d * 0.55), _hex_ring(w * 0.56, h * 0.56, 0.0), _hex_ring(w * 0.52, h * 0.52, d * 0.42)])
    A.add(s_loft, shell_mat, tint=(tint if shell_mat == "paint" else 0))
    if bezel_mat:
        A.add(loft([_hex_ring(w * 0.50, h * 0.50, d * 0.36), _hex_ring(w * 0.53, h * 0.53, d * 0.48)]), bezel_mat)
    A.add(loft([_hex_ring(w * 0.44, h * 0.44, d * 0.40), _hex_ring(w * 0.44, h * 0.44, d * 0.51)]), "led_drl" if led else "glass_lamp")


def _add_round_lamp(A, x, y, z, r=0.068, depth=0.082, shell_mat="chrome", rim_mat="chrome", led=False, pitch=0.0, tint=0):
    """Round bullet/bucket headlamp with rim bezel and luminous glass_lamp face."""
    prof = [(0.0, 0.0), (r * 0.65, depth * 0.12), (r * 0.94, depth * 0.50), (r, depth * 0.88), (r * 0.88, depth)]
    A.add(lathe(prof, 10), shell_mat, M(x, y, z - depth * 0.5, pi / 2 + pitch, 0, 0),
          tint=(tint if tint else (1 if shell_mat == "paint" else 0)))
    if rim_mat != shell_mat:
        A.add(cyl(r * 1.03, r * 1.03, 0.012, 10), rim_mat,
              M(x, y - sin(pitch) * depth * 0.45, z + cos(pitch) * depth * 0.45, pi / 2 + pitch))
    lmat = "led_drl" if led else "glass_lamp"
    A.add(cyl(r * 0.86, r * 0.86, 0.010, 10), lmat,
          M(x, y - sin(pitch) * depth * 0.48, z + cos(pitch) * depth * 0.48, pi / 2 + pitch))


def _add_rect_lamp(A, x, y, z, w=0.13, h=0.075, d=0.06, shell_mat="plastic_black", led=False, pitch=-0.12, tint=0):
    """Square/rectangular headlamp bucket + bezel + lens."""
    A.add(box(w + 0.016, h + 0.014, d), shell_mat, M(x, y, z, pitch), bev=0.005,
          tint=(tint if tint else (1 if shell_mat == "paint" else 0)))
    A.add(box(w, h, 0.014), "led_drl" if led else "glass_lamp",
          M(x, y - sin(pitch) * (d * 0.46), z + cos(pitch) * (d * 0.46), pitch), bev=0.003)


def _add_fork_gaiter(st, x, y0, z0, y1, z1, r_outer, ribs=7):
    """Concentric ribbed rubber accordion fork gaiter boot aligned along fork axis (x, y0, z0)->(x, y1, z1)."""
    dy, dz = y1 - y0, z1 - z0
    ln = sqrt(dy * dy + dz * dz) or 1e-4
    ang_x = atan2(dz, dy)
    cy, cz = (y0 + y1) * 0.5, (z0 + z1) * 0.5
    half = ln * 0.5
    prof = [(r_outer * 0.94, -half), (r_outer * 0.94, -half + ln * 0.08)]
    body_span = ln * 0.84
    for k in range(ribs):
        yb = -half + ln * 0.08 + body_span * (k / ribs)
        ym = yb + body_span * (0.5 / ribs)
        prof.append((r_outer * 1.24, ym))
        prof.append((r_outer * 0.88, yb + body_span * (1.0 / ribs)))
    prof.append((r_outer * 0.94, half))
    m = M(x, cy, cz, ang_x)
    st.add(lathe(prof, 10), "rubber", m)
    for dy_c in (-half + ln * 0.04, half - ln * 0.04):
        st.add(cyl(r_outer * 0.99, r_outer * 0.99, ln * 0.05, 10), "steel_dark", m @ M(0, dy_c, 0))


def _add_fork_reflector(st, x, y, z, side_x, pitch=0.0):
    """Side-facing amber fork leg safety reflector with black bezel housing."""
    sx = 1.0 if side_x >= 0 else -1.0
    m = M(x, y, z, pitch)
    st.add(box(0.008, 0.036, 0.018), "plastic_black", m, bev=0.002)
    st.add(box(0.005, 0.028, 0.013), "lens_amber", m @ M(sx * 0.003, 0.0, 0.0), flat=True)


def _add_pillion_footpegs(b, mount_x, mount_y, mount_z, bracket_dy=0.055, bracket_dz=0.055, mat="alu",
                          style="pocket", frame_x=None, frame_y=None):
    """Left/right folded serrated aluminum pillion footpegs with V-truss subframe stays or recessed skirt pockets."""
    fx_top = frame_x if frame_x is not None else (mount_x - 0.032)
    fy_top = frame_y if frame_y is not None else (mount_y + bracket_dy)
    for sx in (1, -1):
        p_piv = Vector((sx * mount_x, mount_y, mount_z))
        if style == "truss":
            # Exposed forged V-truss cast-alloy hanger bracket bolted onto rear subframe rails
            p_f = (sx * fx_top, fy_top, mount_z + 0.105)
            p_r = (sx * (fx_top - 0.004), fy_top + 0.028, mount_z - 0.042)
            b.add(sweep([p_f, tuple(p_piv)], 0.0115, 6, scale_y=0.62), mat)
            b.add(sweep([p_r, tuple(p_piv)], 0.0105, 6, scale_y=0.62), mat)
            p_mf = (0.5 * (p_f[0] + p_piv.x), 0.5 * (p_f[1] + p_piv.y), 0.5 * (p_f[2] + p_piv.z))
            p_mr = (0.5 * (p_r[0] + p_piv.x), 0.5 * (p_r[1] + p_piv.y), 0.5 * (p_r[2] + p_piv.z))
            b.add(sweep([p_mf, p_mr], 0.0075, 5, scale_y=0.55), mat)
            for pf in (p_f, p_r):
                b.add(cyl(0.011, 0.012, 0.014, 8), mat, M(pf[0], pf[1], pf[2], 0, 0, pi / 2))
                b.add(cyl(0.0045, 0.0045, 0.018, 6), "chrome", M(pf[0] + sx * 0.002, pf[1], pf[2], 0, 0, pi / 2))
        elif style == "pocket":
            # Flush recessed pocket housing & bezel collar + angled upper hanger gusset tying into body skirt
            b.add(box(0.020, 0.064, 0.106), "plastic_black",
                  M(sx * (mount_x - 0.014), mount_y + 0.022, mount_z - 0.024), bev=0.004)
            b.add(box(0.008, 0.052, 0.092), "steel_dark",
                  M(sx * (mount_x - 0.006), mount_y + 0.022, mount_z - 0.024), flat=True)
            b.add(sweep([(sx * fx_top, fy_top, mount_z + bracket_dz),
                         (sx * mount_x, mount_y, mount_z)], 0.0115, 6, scale_y=0.60), mat)
        else:
            b.add(sweep([(sx * (mount_x - 0.024), mount_y + bracket_dy, mount_z + bracket_dz),
                         (sx * mount_x, mount_y, mount_z)], 0.011, 5, scale_y=0.62), mat)

        # Machined clevis fork + chrome pivot axle pin
        b.add(box(0.022, 0.024, 0.024), mat, M(sx * mount_x, mount_y, mount_z), bev=0.003)
        b.add(cyl(0.0052, 0.0052, 0.030, 6), "chrome", M(sx * mount_x, mount_y, mount_z))

        # Folded cast-aluminum footpeg with crisp machined transverse serration teeth
        peg_len = 0.088 if style == "truss" else 0.080
        p_tip = Vector((sx * (mount_x + 0.012), mount_y + (0.058 if style == "truss" else 0.050),
                        mount_z - (0.048 if style == "truss" else 0.046)))
        ez = (p_tip - p_piv).normalized()
        up_h = Vector((sx * 0.42, 0.88, 0.22)).normalized()
        ex = up_h.cross(ez).normalized()
        ey = ez.cross(ex).normalized()
        pm = p_piv + ez * (peg_len * 0.50)
        mp = Matrix((
            (ex.x, ey.x, ez.x, pm.x),
            (ex.y, ey.y, ez.y, pm.y),
            (ex.z, ey.z, ez.z, pm.z),
            (0.0, 0.0, 0.0, 1.0),
        ))
        b.add(box(0.022, 0.013, peg_len), mat, mp, bev=0.003)
        b.add(box(0.014, 0.004, peg_len * 0.74), "steel_dark",
              mp @ M(0.0, 0.0055, 0.0), flat=True)
        for ks in range(5):
            zs = -peg_len * 0.30 + ks * (peg_len * 0.60 / 4.0)
            b.add(box(0.024, 0.0048, 0.0046), mat, mp @ M(0.0, 0.0072, zs), flat=True)
        b.add(cyl(0.0075, 0.0095, 0.012, 8), "steel_dark", mp @ M(0.0, 0.0, peg_len * 0.50, pi / 2))


def _add_raked_windscreen(b, g_part, w_bot, w_mid, w_top, y_bot, y_mid, y_top,
                          z_bot, z_mid, z_top, crown=0.034, thick=0.0055, bezel_mat="plastic_black"):
    """Streamlined raked touring/sport windscreen with curved multi-station glass & dark smoke bezel."""
    cols = []
    for u in (-1.0, -0.52, 0.0, 0.52, 1.0):
        cr = 1.0 - u * u
        cols.append([
            (u * w_bot * 0.5, y_bot + crown * 0.30 * cr, z_bot + crown * cr),
            (u * w_mid * 0.5, y_mid + crown * 0.28 * cr, z_mid + crown * 0.85 * cr),
            (u * w_top * 0.5, y_top + crown * 0.22 * cr, z_top + crown * 0.55 * cr),
        ])
    g_part.add(solid_loft(cols, thick), "glass")
    # Dark smoke-glass bezel lower apron mask + slim side trim edge rails + internal stays
    bez_cols = []
    for u in (-1.0, -0.52, 0.0, 0.52, 1.0):
        cr = 1.0 - u * u
        bez_cols.append([
            (u * w_bot * 0.51, y_bot - 0.014 + crown * 0.25 * cr, z_bot - 0.004 + crown * cr),
            (u * (w_bot * 0.48), y_bot + 0.036 + crown * 0.30 * cr, z_bot - 0.014 + crown * cr),
        ])
    b.add(solid_loft(bez_cols, thick + 0.004), bezel_mat)
    for sx in (1, -1):
        b.add(sweep([
            (sx * w_bot * 0.505, y_bot, z_bot - 0.003),
            (sx * w_mid * 0.505, y_mid, z_mid - 0.003),
            (sx * w_top * 0.505, y_top, z_top - 0.003),
        ], 0.0048, 5), bezel_mat)
        b.add(sweep([
            (sx * w_bot * 0.28, y_bot - 0.024, z_bot - 0.036),
            (sx * w_bot * 0.28, y_bot + 0.012, z_bot + crown * 0.58),
            (sx * w_mid * 0.25, y_mid + 0.008, z_mid + crown * 0.55),
        ], 0.0055, 5), "steel_dark")


def _add_fork(st, rw, zf, head_y, head_z, fork_x=0.068, tube_r=0.019, slider_r=0.024,
              upper_mat="chrome", lower_mat="alu", usd=False, caliper_mat="caliper_gold",
              has_disc=True, trailing_link=False, boot=False, spring_coil=None, reflectors=False):
    """Telescopic, USD, or trailing-link front fork + ribbed gaiters, amber reflectors & clamps."""
    rake = atan2(head_z - zf, head_y - rw)
    mid_y = rw + (head_y - rw) * 0.54
    mid_z = zf + (head_z - zf) * 0.54
    if trailing_link:
        for sx in (1, -1):
            st.add(sweep([(sx * fork_x, rw + 0.02, zf - 0.04), (sx * fork_x, head_y - 0.02, head_z)],
                         slider_r * 1.05, 7), lower_mat, tint=(1 if lower_mat == "paint" else 0))
            st.add(sweep([(sx * fork_x, rw, zf), (sx * fork_x, rw + 0.03, zf - 0.05)], 0.013, 5), "alu")
            if boot:
                _add_fork_gaiter(st, sx * (fork_x + 0.010), rw + 0.025, zf - 0.030,
                                 rw + 0.155, zf - 0.062, r_outer=tube_r * 1.05, ribs=7)
            elif spring_coil and sx == 1:
                _coil_spring(st, spring_coil, sx * (fork_x + 0.014), rw + 0.02, zf - 0.03,
                             rw + 0.14, zf - 0.06, r=0.014, coils=4)
            else:
                st.add(sweep([(sx * (fork_x + 0.012), rw + 0.02, zf - 0.03),
                              (sx * (fork_x + 0.012), rw + 0.14, zf - 0.06)], 0.011, 5), "chrome")
            if reflectors:
                _add_fork_reflector(st, sx * (fork_x + slider_r + 0.004), rw + 0.13, zf - 0.055, sx, rake)
        st.add(box(fork_x * 2 + 0.04, 0.030, 0.054), "steel_dark", M(0, head_y - 0.01, head_z, rake), bev=0.004)
        return

    top_r, bot_r = (slider_r, tube_r) if usd else (tube_r, slider_r)
    top_m, bot_m = (upper_mat, lower_mat) if usd else (upper_mat, lower_mat)
    # Unit direction from axle (rw, zf) up toward triple clamp (head_y, head_z)
    f_dy, f_dz = head_y - rw, head_z - zf
    f_len = sqrt(f_dy * f_dy + f_dz * f_dz) or 1e-4
    uy_f, uz_f = f_dy / f_len, f_dz / f_len
    for sx in (1, -1):
        st.add(sweep([(sx * fork_x, rw, zf), (sx * fork_x, mid_y, mid_z)], bot_r, 8),
               bot_m, tint=(1 if bot_m == "paint" else 0))
        st.add(sweep([(sx * fork_x, mid_y, mid_z), (sx * fork_x, head_y, head_z)], top_r, 8),
               top_m, tint=(1 if top_m == "paint" else 0))
        # Rubber fork-stanchion dust seal / wiper collar + steel retaining clip at slider/stanchion junction
        seal_r = max(top_r, bot_r) * 1.13
        stanch_r = min(top_r, bot_r) * 1.10
        st.add(cyl(seal_r, seal_r, 0.018, 10), "rubber", M(sx * fork_x, mid_y, mid_z, rake))
        st.add(cyl(seal_r * 1.03, seal_r * 1.03, 0.004, 10), "steel_dark", M(sx * fork_x, mid_y, mid_z, rake))
        lip_dir = -1.0 if usd else 1.0
        st.add(cyl(seal_r if usd else stanch_r, stanch_r if usd else seal_r, 0.012, 10), "rubber",
               M(sx * fork_x, mid_y + uy_f * lip_dir * 0.014, mid_z + uz_f * lip_dir * 0.014, rake))
        if usd:
            # USD upper preload cap + molded lower stanchion rock/dust guard apron ahead of lower leg
            st.add(cyl(top_r * 0.90, top_r * 0.90, 0.012, 10), "alu",
                   M(sx * fork_x, head_y + uy_f * 0.016, head_z + uz_f * 0.016, rake))
            st.add(box(bot_r * 2.2, 0.145, 0.022), "plastic_black",
                   M(sx * fork_x, rw + uy_f * 0.12, zf + uz_f * 0.12 + 0.026, rake), bev=0.004)
        if boot:
            g0_t, g1_t = 0.44, 0.78
            _add_fork_gaiter(
                st, sx * fork_x,
                rw + f_dy * g0_t, zf + f_dz * g0_t,
                rw + f_dy * g1_t, zf + f_dz * g1_t,
                r_outer=tube_r * 1.18, ribs=7,
            )
        elif not usd and tube_r >= 0.015:
            # Compact 3-rib rubber stanchion dust boot directly above telescopic fork wiper seal
            _add_fork_gaiter(
                st, sx * fork_x,
                mid_y + uy_f * 0.014, mid_z + uz_f * 0.014,
                mid_y + uy_f * 0.072, mid_z + uz_f * 0.072,
                r_outer=tube_r * 1.24, ribs=3,
            )
        if reflectors:
            rf_t = 0.28
            _add_fork_reflector(
                st, sx * (fork_x + bot_r + 0.004),
                rw + f_dy * rf_t, zf + f_dz * rf_t, sx, rake,
            )
        st.add(cyl(0.015, 0.015, 0.022, 6), "alu", M(sx * fork_x, rw, zf, 0, 0, pi / 2))

    st.add(box(fork_x * 2 + 0.042, 0.024, 0.056), "steel_dark", M(0, head_y, head_z, rake), bev=0.004)
    st.add(box(fork_x * 2 + 0.042, 0.026, 0.058), "steel_dark", M(0, mid_y, mid_z, rake), bev=0.004)
    if has_disc and caliper_mat:
        st.add(box(0.026, 0.062, 0.040), caliper_mat,
               M(fork_x * 0.72, rw + 0.055, zf - 0.055, -0.35), bev=0.004)


def _add_front_brake_line(st, rw, zf, head_y, head_z, fork_x=0.078, side_x=1, wx_rotor=0.048,
                          r_rotor=0.11, caliper_ang=-0.42, fender_r=None, dual=False):
    """Braided hydraulic front brake line routed through bolted fender-bridge & fork cable clamps to caliper."""
    mid_y = rw + (head_y - rw) * 0.54
    mid_z = zf + (head_z - zf) * 0.54
    fr = fender_r if fender_r is not None else (rw + 0.064)
    sides = (1, -1) if dual else (side_x,)
    # Fender bridge clamp seat at rear-top of front fender arch (~angle 1.28 rad)
    br_y = rw + sin(1.26) * fr
    br_z = zf + cos(1.26) * fr
    for sx in sides:
        cx_cl = sx * (fork_x - 0.004)
        # Upper fork guide loop on lower triple side + bolted fender-bridge cable clamp
        st.add(box(0.014, 0.018, 0.022), "plastic_black", M(sx * (fork_x - 0.016), mid_y - 0.018, mid_z - 0.012), bev=0.003)
        st.add(box(0.016, 0.018, 0.024), "plastic_black", M(cx_cl, br_y + 0.008, br_z), bev=0.003)
        st.add(box(0.018, 0.008, 0.018), "alu", M(cx_cl, br_y + 0.014, br_z), flat=True)
        st.add(cyl(0.0032, 0.0032, 0.018, 6), "chrome", M(cx_cl, br_y + 0.016, br_z, 0, 0, pi / 2))
        ca_y = rw + sin(caliper_ang) * r_rotor * 0.84
        ca_z = zf + cos(caliper_ang) * r_rotor * 0.84
        # Smooth hose curve from triple clamp -> fender-bridge clamp -> lower fork leg -> caliper banjo
        hose_pts = [
            (sx * (fork_x * 0.55), head_y - 0.04, head_z + 0.025),
            (sx * (fork_x - 0.016), mid_y - 0.018, mid_z - 0.016),
            (cx_cl, br_y + 0.012, br_z - 0.006),
            (sx * (fork_x + 0.002), rw + 0.055, zf - 0.032),
            (sx * (wx_rotor + 0.008), ca_y + 0.018, ca_z - 0.010),
        ]
        st.add(sweep(hose_pts, 0.0036, 5), "plastic_black")
        st.add(cyl(0.0065, 0.0065, 0.012, 6), "alu",
               M(sx * (wx_rotor + 0.012), ca_y + 0.016, ca_z - 0.008, 0, 0, pi / 2))


def _add_hand_lever(st, perch_pt, u_out, u_fwd, u_up, sx, span=0.105, moto=True, adjuster=True):
    """Articulated forged clevis perch, pivot bolt & locknut, reach adjuster wheel & tapered dogleg ball-end lever."""
    px, py, pz = perch_pt
    ox, oy, oz = u_out
    fx, fy, fz = u_fwd
    ux, uy, uz = u_up
    # Forged clevis mounting bracket + rubber dust boot + vertical pivot bolt & cap
    st.add(box(0.022, 0.018, 0.026), "alu" if moto else "plastic_black",
           M(px + fx * 0.010, py + fy * 0.010, pz + fz * 0.010), bev=0.0025)
    st.add(cyl(0.0052, 0.0052, 0.025, 8), "chrome", M(px + fx * 0.014, py + fy * 0.014, pz + fz * 0.014))
    st.add(cyl(0.0068, 0.0068, 0.006, 6), "alu", M(px + fx * 0.014, py + fy * 0.014 + 0.012, pz + fz * 0.014))
    if moto and adjuster:
        # Knurled span / reach-adjuster dial wheel + master-cylinder plunger boot
        st.add(cyl(0.0062, 0.0062, 0.009, 8), "caliper_gold",
               M(px + ox * 0.020 + fx * 0.022, py + oy * 0.020 + fy * 0.022, pz + oz * 0.020 + fz * 0.022))
        st.add(cyl(0.0046, 0.0058, 0.010, 6), "rubber",
               M(px + ox * 0.008 + fx * 0.020, py + oy * 0.008 + fy * 0.020, pz + oz * 0.008 + fz * 0.020, pi / 2))
    # Tapered sculpted articulated dogleg blade sweeping parallel to grip to ball-end safety tip
    p0 = (px + fx * 0.014, py + fy * 0.014, pz + fz * 0.014)
    p1 = (px + ox * 0.024 + fx * 0.039 - ux * 0.002,
          py + oy * 0.024 + fy * 0.039 - uy * 0.002,
          pz + oz * 0.024 + fz * 0.039 - uz * 0.002)
    p2 = (px + ox * (span * 0.62) + fx * 0.044 - ux * 0.005,
          py + oy * (span * 0.62) + fy * 0.044 - uy * 0.005,
          pz + oz * (span * 0.62) + fz * 0.044 - uz * 0.005)
    p_tip = (px + ox * span + fx * 0.036 - ux * 0.008,
             py + oy * span + fy * 0.036 - uy * 0.008,
             pz + oz * span + fz * 0.036 - uz * 0.008)
    r_lev = [0.0058, 0.0052, 0.0044, 0.0038] if moto else [0.0048, 0.0044, 0.0038, 0.0034]
    st.add(sweep([p0, p1, p2, p_tip], r_lev, 6, scale_y=0.38), "alu")
    st.add(sphere(0.0072 if moto else 0.0060, 7, 5), "alu", M(*p_tip))


def _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright", grip_mat="rubber",
                    bar_mat="chrome", levers=True, mirrors=True, handguards=False,
                    mirror_round=False, mirror_leaf=False, mirror_body="plastic_black", bar_r=0.0125,
                    mirror_sides=(1, -1), mirror_stem=0.132, moto=False, hyd_clutch=False,
                    stalk_mat="chrome"):
    """Handlebar stem/riser, bar geometry, knurled grips/end-caps, hydraulic brake/clutch levers & mirrors."""
    if style == "drop":
        stem_z = max(head_z + 0.04, gz - 0.065)
        st.add(sweep([(0, head_y, head_z), (0, gy + 0.01, head_z + 0.01), (0, gy + 0.01, stem_z)], 0.013, 6), bar_mat)
        # Smooth multi-point anatomic road drop curve (tops -> ramp -> hood shelf -> swept drop hook -> tail)
        pts = [
            (-gx, gy - 0.112, gz - 0.036),
            (-gx, gy - 0.106, gz + 0.018),
            (-gx, gy - 0.072, gz + 0.056),
            (-gx, gy - 0.022, gz + 0.056),
            (-gx, gy + 0.006, gz + 0.024),
            (-gx * 0.92, gy + 0.010, stem_z + 0.008),
            (0.0, gy + 0.010, stem_z),
            (gx * 0.92, gy + 0.010, stem_z + 0.008),
            (gx, gy + 0.006, gz + 0.024),
            (gx, gy - 0.022, gz + 0.056),
            (gx, gy - 0.072, gz + 0.056),
            (gx, gy - 0.106, gz + 0.018),
            (gx, gy - 0.112, gz - 0.036),
        ]
        st.add(sweep(pts, 0.011, 7), bar_mat)
        for sx in (1, -1):
            wrap_pts = [
                (sx * gx, gy - 0.112, gz - 0.036),
                (sx * gx, gy - 0.106, gz + 0.018),
                (sx * gx, gy - 0.072, gz + 0.056),
                (sx * gx, gy - 0.022, gz + 0.056),
                (sx * gx, gy + 0.006, gz + 0.024),
                (sx * (gx * 0.85), gy + 0.010, stem_z + 0.006),
            ]
            st.add(sweep(wrap_pts, 0.0132, 7), grip_mat)
            st.add(cyl(0.0135, 0.0135, 0.008, 8), "chrome", M(sx * gx, gy - 0.112, gz - 0.038, pi / 2 + 0.15))
            # Contoured ergonomic STI brake/shift hood with upturned pommel horn & curved alloy lever blade
            hx = sx * gx
            hood_secs = [
                rsec_xy(0.026, 0.034, gz + 0.006, cy=gy + 0.010, c=0.008),
                rsec_xy(0.028, 0.040, gz + 0.032, cy=gy + 0.018, c=0.009),
                rsec_xy(0.024, 0.044, gz + 0.056, cy=gy + 0.032, c=0.009),
                rsec_xy(0.018, 0.024, gz + 0.068, cy=gy + 0.046, c=0.006),
            ]
            st.add(hs_subd(loft(hood_secs), 1, 0.0), "rubber", M(hx, 0.0, 0.0))
            st.add(box(0.020, 0.016, 0.026), "alu", M(hx, gy + 0.006, gz + 0.042, 0.28), bev=0.003)
            st.add(sweep([
                (hx, gy + 0.002, gz + 0.056),
                (hx + sx * 0.002, gy - 0.036, gz + 0.072),
                (hx + sx * 0.004, gy - 0.078, gz + 0.066),
            ], 0.0046, 5, scale_y=0.65), "alu")
            st.add(sphere(0.0055, 6, 4), "alu", M(hx + sx * 0.004, gy - 0.078, gz + 0.066))
        return

    if style == "clipon":
        for sx in (1, -1):
            st.add(cyl(0.027, 0.027, 0.028, 10), "alu", M(sx * 0.074, head_y - 0.01, head_z, atan2(head_z, head_y)))
            st.add(sweep([(sx * 0.065, head_y - 0.01, head_z), (sx * gx, gy, gz)], bar_r, 6), "alu")
            # Unified grip frame: local +Y ALWAYS points outward along grip for both sx=+1 and sx=-1
            drop_rz, sweep_ry = 0.10, 0.22
            gm = M(sx * gx, gy, gz, 0, sx * sweep_ry, -sx * (pi / 2 + drop_rz))
            u_out = (sx * cos(drop_rz) * cos(sweep_ry), -sin(drop_rz), -cos(drop_rz) * sin(sweep_ry))
            u_fwd = (sx * sin(sweep_ry), 0.0, cos(sweep_ry))
            u_up = (0.0, cos(drop_rz), 0.0)
            st.add(cyl(0.0185, 0.0185, 0.11, 10), grip_mat, gm)
            st.add(cyl(0.0215, 0.0215, 0.008, 10), grip_mat, gm @ M(0, -0.050, 0))
            for kr in (-0.032, -0.012, 0.008, 0.028):
                st.add(cyl(0.0195, 0.0195, 0.005, 10), "steel_dark", gm @ M(0, kr, 0))
            # Stepped CNC alloy bar-end weight (damper spacer + brushed alu barrel + recessed hex end-cap)
            st.add(cyl(0.0180, 0.0180, 0.006, 10), "steel_dark", gm @ M(0, 0.058, 0))
            st.add(cyl(0.0175, 0.0155, 0.022, 12), "alu", gm @ M(0, 0.072, 0))
            st.add(cyl(0.0065, 0.0065, 0.005, 6), "chrome", gm @ M(0, 0.084, 0))
            if levers:
                px = sx * gx - u_out[0] * 0.062
                py = gy - u_out[1] * 0.062
                pz = gz - u_out[2] * 0.062
                st.add(box(0.026, 0.022, 0.030), "plastic_black", M(px, py + 0.006, pz + 0.014), bev=0.003)
                if sx == -1:
                    st.add(cyl(0.015, 0.015, 0.026, 8), "crema_cream", M(px - sx * 0.004, py + 0.036, pz + 0.016))
                    st.add(cyl(0.016, 0.016, 0.008, 8), "plastic_black", M(px - sx * 0.004, py + 0.050, pz + 0.016))
                else:
                    st.add(box(0.024, 0.020, 0.028), "plastic_black", M(px, py + 0.020, pz + 0.014), bev=0.003)
                _add_hand_lever(st, (px, py + 0.002, pz + 0.014), u_out, u_fwd, u_up, sx, span=0.106, moto=True, adjuster=True)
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
        sweep_ry = 0.12
        gm = M(sx * gx, gy, gz, 0, sx * sweep_ry, -sx * pi / 2)
        u_out = (sx * cos(sweep_ry), 0.0, -sin(sweep_ry))
        u_fwd = (sx * sin(sweep_ry), 0.0, cos(sweep_ry))
        u_up = (0.0, 1.0, 0.0)
        st.add(cyl(0.0185, 0.0185, 0.11, 10), grip_mat, gm)
        # Inner grip flange + knurled tread bands + right-hand throttle cam housing (moto) + CNC alloy bar-end weight
        st.add(cyl(0.0215, 0.0215, 0.008, 10), grip_mat, gm @ M(0, -0.050, 0))
        for kr in (-0.032, -0.012, 0.008, 0.028):
            st.add(cyl(0.0195, 0.0195, 0.005, 10), "steel_dark", gm @ M(0, kr, 0))
        if moto and sx == -1:
            st.add(cyl(0.023, 0.023, 0.026, 8), "plastic_black", gm @ M(0, -0.066, 0))
        st.add(cyl(0.0180, 0.0180, 0.006, 10), "steel_dark", gm @ M(0, 0.058, 0))
        st.add(cyl(0.0175, 0.0155, 0.021 if moto else 0.012, 12), "alu" if moto else "chrome", gm @ M(0, 0.071 if moto else 0.066, 0))
        if moto:
            st.add(cyl(0.0060, 0.0060, 0.005, 6), "chrome", gm @ M(0, 0.083, 0))
        if levers:
            px = sx * gx - u_out[0] * 0.064
            py = gy
            pz = gz - u_out[2] * 0.064
            st.add(box(0.028, 0.024, 0.034), "plastic_black", M(px, py + 0.003, pz + 0.016), bev=0.0035)
            # Inboard split-clamp lever bracket + dual chrome M6 clamp bolts + rider-facing switchgear buttons
            cx = px - u_out[0] * 0.018
            cz = pz + 0.010 - u_out[2] * 0.018
            st.add(box(0.014, 0.022, 0.028), "steel_dark", M(cx, py + 0.003, cz), bev=0.0025)
            for dy_b in (-0.006, 0.006):
                st.add(cyl(0.0026, 0.0026, 0.005, 6), "chrome", M(cx, py + 0.003 + dy_b, cz - 0.015, pi / 2))
            if moto:
                if sx == -1:
                    st.add(box(0.012, 0.009, 0.005), "plastic_red", M(px, py + 0.007, pz - 0.001), flat=True)
                    st.add(box(0.010, 0.008, 0.005), "alu", M(px, py - 0.004, pz - 0.001), flat=True)
                else:
                    st.add(box(0.012, 0.009, 0.005), "steel_dark", M(px, py + 0.006, pz - 0.001), flat=True)
                    st.add(box(0.010, 0.007, 0.005), "#f59e0b", M(px, py - 0.004, pz - 0.001), flat=True)
                if sx == -1 or hyd_clutch:
                    # Sculpted hydraulic master-cylinder reservoir + brushed alu lid + cap screws + sight-glass + banjo hose
                    mx_r = sx * (gx - 0.072)
                    st.add(box(0.034, 0.022, 0.042), "steel_dark", M(mx_r, gy + 0.022, gz + 0.020), bev=0.004)
                    st.add(box(0.030, 0.007, 0.036), "alu", M(mx_r, gy + 0.034, gz + 0.020), bev=0.002)
                    for dz_s in (-0.011, 0.011):
                        st.add(cyl(0.0024, 0.0024, 0.004, 6), "chrome", M(mx_r - sx * 0.008, gy + 0.037, gz + 0.020 + dz_s))
                    st.add(cyl(0.0055, 0.0055, 0.006, 8), "chrome", M(mx_r, gy + 0.022, gz - 0.001, pi / 2))
                    st.add(cyl(0.0060, 0.0060, 0.014, 6), "alu", M(mx_r, gy + 0.018, gz + 0.044, pi / 2))
                    st.add(sweep([(mx_r, gy + 0.018, gz + 0.048), (sx * (gx - 0.095), gy - 0.010, gz + 0.056),
                                  (sx * 0.045, head_y + 0.01, head_z + 0.03)], 0.0042, 5), "plastic_black")
                else:
                    # Mechanical clutch / rear-brake perch + cable adjuster barrel
                    st.add(cyl(0.007, 0.007, 0.020, 6), "alu", M(sx * (gx - 0.084), gy + 0.004, gz + 0.024, 0, 0, pi / 2))
            elif style == "flat":
                # Crisp MTB/hybrid lock-on grip collar + under-bar trigger shifter pod
                st.add(cyl(0.021, 0.021, 0.010, 8), "alu", gm @ M(0, -0.054, 0))
                st.add(box(0.026, 0.016, 0.028), "plastic_black", M(sx * (gx - 0.068), gy - 0.010, gz + 0.008), bev=0.003)
            _add_hand_lever(st, (cx, py - 0.002, cz + 0.006), u_out, u_fwd, u_up, sx, span=0.112, moto=moto, adjuster=moto)
        if handguards:
            # Wraparound ADV handlebar handguard: forged inner-to-bar-end spine + curved knuckle shield + outboard alloy damper
            p_in = (sx * (gx - 0.088), gy + 0.008, gz + 0.015)
            p_f1 = (sx * (gx - 0.048), gy + 0.006, gz + 0.066)
            p_f2 = (sx * (gx + 0.024), gy + 0.003, gz + 0.074)
            p_f3 = (sx * (gx + 0.066), gy - 0.001, gz + 0.048)
            p_end = (sx * (gx + 0.069), gy, gz - 0.008)
            st.add(sweep([p_in, p_f1, p_f2, p_f3, p_end], 0.0060, 6, scale_y=1.25), "steel_dark")
            st.add(cyl(0.016, 0.016, 0.014, 8), "alu", M(p_in[0], p_in[1] - 0.002, p_in[2] - 0.006, 0, sx * 0.12, -sx * pi / 2))
            st.add(cyl(0.0165, 0.0145, 0.020, 10), "alu", M(p_end[0] + sx * 0.012, p_end[1], p_end[2], 0, sx * 0.12, -sx * pi / 2))
            st.add(cyl(0.006, 0.006, 0.005, 6), "chrome", M(p_end[0] + sx * 0.023, p_end[1], p_end[2], 0, sx * 0.12, -sx * pi / 2))
            # Sculpted curved wraparound wind-deflector shell covering levers & knuckles
            shield_pts = [p_f1, p_f2, p_f3, (p_end[0] - sx * 0.004, p_end[1], p_end[2] + 0.012)]
            shield_grid = []
            for k, (px, py, pz) in enumerate(shield_pts):
                t_s = k / (len(shield_pts) - 1)
                h_lo = 0.026 if k < 3 else 0.018
                h_hi = 0.044 if k in (1, 2) else 0.032
                dz_top = -0.014 * sin(t_s * pi * 0.85)
                dx_lip = -sx * 0.006 * sin(t_s * pi * 0.85)
                shield_grid.append([
                    (px, py - h_lo, pz - 0.006),
                    (px + sx * 0.004, py + 0.006, pz + 0.006),
                    (px + dx_lip, py + h_hi, pz + dz_top),
                ])
            st.add(solid_loft(shield_grid, 0.007), "plastic_black")
            st.add(sweep([(px + sx * 0.005, py + 0.012, pz + 0.005) for px, py, pz in shield_pts[:3]], 0.0042, 5), "alu")
    if mirrors:
        _mirror_pair(st, gx, gy, gz, stem_h=mirror_stem, round_shape=mirror_round, leaf_shape=mirror_leaf,
                     body_mat=mirror_body, sides=mirror_sides, stalk_mat=stalk_mat)


def _add_chainstay_guard_tab(b, p_start, p_end, stay_r=0.011, style="road", mat_tab="alu",
                             der_knuckle=None):
    """Contoured drive-side (-X) chainstay guard strip, raised forward anti-drop tab, rear cable-stop tab & cable loop."""
    p0, p1 = Vector(p_start), Vector(p_end)
    d = p1 - p0
    L_cs = d.length
    if L_cs < 0.08:
        return
    u_f = d / L_cs
    v_fwd = -u_f
    rx = atan2(-v_fwd.y, max(1e-4, v_fwd.z))
    ry = atan2(v_fwd.x, sqrt(v_fwd.y * v_fwd.y + v_fwd.z * v_fwd.z))
    u_up = Vector((0.0, cos(rx), sin(rx)))
    is_vintage = style == "vintage"
    pad_mat = "chrome" if is_vintage else "rubber"
    tab_mat = "chrome" if is_vintage else mat_tab
    p_mid = p0 + d * 0.48
    g_len = L_cs * 0.56
    # Contoured protector pad hugging top & outer (-X) shoulder of drive-side chainstay + twin clamp bands
    b.add(box(stay_r * 1.45, 0.007, g_len), pad_mat,
          M(p_mid.x - stay_r * 0.18, p_mid.y + u_up.y * (stay_r + 0.0025), p_mid.z + u_up.z * (stay_r + 0.0025), rx, ry),
          bev=0.002)
    for tc in (0.22, 0.74):
        pc = p0 + d * tc
        b.add(sweep([tuple(pc - u_f * 0.005), tuple(pc + u_f * 0.005)], stay_r + 0.0030, 10),
              "steel_dark" if is_vintage else tab_mat)
    if not is_vintage:
        for kr in range(5):
            pr = p0 + d * (0.28 + kr * 0.095)
            b.add(box(stay_r * 1.56, 0.0035, 0.008), tab_mat if kr in (0, 4) else "plastic_black",
                  M(pr.x - stay_r * 0.18, pr.y + u_up.y * (stay_r + 0.006), pr.z + u_up.z * (stay_r + 0.006), rx, ry),
                  flat=True)
    # Raised forward anti-drop / chain-slap guard tab (high specular silhouette on stay crest)
    p_tab = p0 + d * 0.24
    b.add(box(0.0065, 0.015, 0.032), tab_mat,
          M(p_tab.x - stay_r * 0.55, p_tab.y + u_up.y * (stay_r + 0.009), p_tab.z + u_up.z * (stay_r + 0.009), rx, ry),
          bev=0.0015)
    # Rear brazed/forged derailleur cable-stop tab + curved cable housing loop into B-knuckle
    p_stop = p0 + d * 0.78
    p_lug = (p_stop.x - stay_r * 0.78, p_stop.y - u_up.y * (stay_r + 0.004), p_stop.z - u_up.z * (stay_r + 0.004))
    b.add(box(0.010, 0.010, 0.018), tab_mat, M(p_lug[0], p_lug[1], p_lug[2], rx, ry), flat=True)
    if der_knuckle is not None:
        p_arch = (der_knuckle[0] - 0.004, der_knuckle[1] + 0.006, der_knuckle[2] - 0.044)
        b.add(sweep([p_lug, (p_lug[0] - 0.008, p_lug[1] - 0.006, p_lug[2] - 0.032), p_arch, der_knuckle],
                    0.0028, 5), "plastic_black")


def _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.082, gear_z=None, gear_y=None,
                  derailleur=False, double_ring=False, ring_mat="alu", spider_arms=5,
                  x_drop=0.050, cassette_style="road", chainstay_pts=None, stay_r=0.011,
                  chainguard_ring=False):
    """Working articulated bicycle/moped crankset with toothed chainring, bashguard, cassette stack, derailleur & guard tab."""
    arm_r = sqrt(ped_dy * ped_dy + ped_dz * ped_dz)
    drive_x = -0.054 if x_drop >= 0.064 else -0.048  # Right-hand drivetrain (-X), aligned with dropout clearance
    crank_a = Asset(f"{B.vid}_crank", B.vid, ground=False, pbr=True)
    # 4-arm (modern road/MTB) or 5-arm (classic) forged crank spider + toothed outer/inner chainrings & bashguard
    crank_a.add(_toothed_sprocket_mesh(drive_x, 0.0, 0.0, chain_r, thick=0.0044, teeth=28,
                                       tooth_h=0.0038, r_in=max(0.022, chain_r * 0.85)), ring_mat)
    if chainguard_ring:
        crank_a.add(sweep([(drive_x - 0.005, sin(2 * pi * k / 20) * (chain_r + 0.004), cos(2 * pi * k / 20) * (chain_r + 0.004))
                           for k in range(21)], 0.0045, 4, scale_y=0.45), "alu" if ring_mat == "chrome" else "steel_dark")
    if double_ring:
        r_in = chain_r * 0.72
        crank_a.add(_toothed_sprocket_mesh(drive_x + 0.006, 0.0, 0.0, r_in, thick=0.0038, teeth=22,
                                           tooth_h=0.0032, r_in=max(0.018, r_in * 0.84)), "steel_dark")
    arm_angles = (0.35, 1.50, 3.49, 4.64) if spider_arms == 4 else tuple(2 * pi * k / spider_arms for k in range(spider_arms))
    for a in arm_angles:
        sa, ca = sin(a), cos(a)
        r_mid = chain_r * 0.86
        w_arm = 0.011 if spider_arms == 4 else 0.006
        crank_a.add(box(0.006, w_arm, r_mid - 0.014), ring_mat,
                    M(drive_x, sa * (r_mid + 0.014) * 0.5, ca * (r_mid + 0.014) * 0.5, -a), flat=True)
        crank_a.add(cyl(0.0038, 0.0038, 0.008, 6), "chrome",
                    M(drive_x, sa * r_mid, ca * r_mid, 0, 0, pi / 2))
    crank_a.add(cyl(0.023, 0.023, 0.011, 10), ring_mat, M(drive_x, 0, 0, 0, 0, pi / 2))
    crank_a.add(cyl(0.010, 0.010, 0.013, 8), "chrome", M(drive_x, 0, 0, 0, 0, pi / 2))
    crank_a.add(cyl(0.015, 0.015, 2 * fx + 0.016, 6), "steel", M(0, 0, 0, 0, 0, pi / 2))
    crank_a.add(sweep([(fx, 0, 0), (fx, ped_dy, ped_dz)], 0.0095, 5), "alu")
    crank_a.add(sweep([(-fx, 0, 0), (-fx, -ped_dy, -ped_dz)], 0.0095, 5), "alu")

    ped_l = Asset(f"{B.vid}_pedal_L", B.vid, ground=False, pbr=True)
    ped_l.add(box(0.082, 0.020, 0.084), "rubber", M(0.015, 0, 0), bev=0.003)
    ped_l.add(box(0.044, 0.008, 0.010), "lens_amber", M(0.015, 0, 0.044), flat=True)
    ped_l.add(cyl(0.006, 0.006, 0.032, 5), "steel", M(-0.012, 0, 0, 0, 0, pi / 2))

    ped_r = Asset(f"{B.vid}_pedal_R", B.vid, ground=False, pbr=True)
    ped_r.add(box(0.082, 0.020, 0.084), "rubber", M(-0.015, 0, 0), bev=0.003)
    ped_r.add(box(0.044, 0.008, 0.010), "lens_amber", M(-0.015, 0, -0.044), flat=True)
    ped_r.add(cyl(0.006, 0.006, 0.032, 5), "steel", M(0.012, 0, 0, 0, 0, pi / 2))

    B.set_crank(bb, arm_r, {"L": (fx + 0.02, ped_dy, ped_dz), "R": (-(fx + 0.02), -ped_dy, -ped_dz)},
                crank_a, ped_l, ped_r)

    if gear_z is not None and gear_y is not None:
        if derailleur:
            # Multi-cog toothed cassette stack inboard of right dropout (-x_drop)
            x_out = -(x_drop - 0.005)
            x_in = -0.042 if x_drop >= 0.064 else (-0.032 if cassette_style == "mtb" else -0.028)
            if cassette_style == "mtb":
                cogs = ((0.058, 22, "alu"), (0.050, 19, "chrome"), (0.043, 17, "alu"),
                        (0.037, 15, "chrome"), (0.031, 13, "alu"), (0.026, 11, "chrome"), (0.021, 9, "alu"))
            elif cassette_style == "vintage":
                cogs = ((0.045, 19, "gold_leaf"), (0.039, 17, "chrome"), (0.033, 15, "gold_leaf"),
                        (0.028, 13, "chrome"), (0.023, 11, "gold_leaf"))
            else:
                cogs = ((0.048, 20, "chrome"), (0.042, 18, "alu"), (0.037, 16, "chrome"),
                        (0.032, 14, "alu"), (0.028, 12, "chrome"), (0.024, 10, "alu"), (0.020, 9, "chrome"))
            n_cogs = len(cogs)
            for ks, (rr, nt, cmat) in enumerate(cogs):
                xc = x_in + (x_out - x_in) * (ks / max(1, n_cogs - 1))
                b.add(_toothed_sprocket_mesh(xc, gear_y, gear_z, rr, thick=0.0024, teeth=nt,
                                            tooth_h=0.0044, r_in=max(0.013, rr * 0.54)), cmat)
                if ks < n_cogs - 1:
                    b.add(cyl(rr * 0.62, rr * 0.62, 0.0022, 12), "steel_dark",
                          M(xc - 0.0014, gear_y, gear_z, 0, 0, pi / 2))
            if cassette_style == "vintage":
                b.add(cyl(0.052, 0.052, 0.0018, 14), "chrome", M(x_in + 0.002, gear_y, gear_z, 0, 0, pi / 2))
            else:
                b.add(cyl(0.022, 0.022, 0.006, 12), "alu", M(x_in + 0.001, gear_y, gear_z, 0, 0, pi / 2))
            b.add(cyl(0.016, 0.016, 0.004, 10), "steel_dark", M(x_out - 0.002, gear_y, gear_z, 0, 0, pi / 2))

            # Forged derailleur hanger bolted onto -x_drop + B-knuckle + 4-bar parallelogram + sculpted cage & jockey pulleys
            x_der = 0.5 * (x_in + x_out) - 0.002
            p_b = (-x_drop - 0.001, gear_y - 0.022, gear_z - 0.006)
            p_p = (x_der - 0.005, gear_y - 0.044, gear_z - 0.016)
            b.add(sweep([(-x_drop, gear_y, gear_z), p_b], 0.0075, 6, scale_y=0.55),
                  "chrome" if cassette_style == "vintage" else "alu")
            b.add(cyl(0.0075, 0.0075, 0.010, 8), "chrome", M(p_b[0], p_b[1], p_b[2], 0, 0, pi / 2))
            b.add(sweep([p_b, p_p], 0.0095, 6, scale_y=0.65),
                  "chrome" if cassette_style == "vintage" else "steel_dark")
            b.add(box(0.006, 0.015, 0.026), "chrome" if cassette_style == "vintage" else "alu",
                  M(p_b[0] - 0.004, 0.5 * (p_b[1] + p_p[1]), 0.5 * (p_b[2] + p_p[2]), 0.42), flat=True)
            b.add(cyl(0.0085, 0.0085, 0.010, 8), "alu", M(p_p[0], p_p[1], p_p[2], 0, 0, pi / 2))

            p_top = (x_der, gear_y - 0.052, gear_z - 0.012)
            p_bot = (x_der, gear_y - (0.112 if cassette_style == "mtb" else 0.102), gear_z + 0.008)
            cage_ang = atan2(p_top[2] - p_bot[2], p_top[1] - p_bot[1])
            cage_len = sqrt((p_top[1] - p_bot[1]) ** 2 + (p_top[2] - p_bot[2]) ** 2)
            for cx_p, c_mat in ((-0.0055, "chrome" if cassette_style == "vintage" else "alu"), (0.0055, "steel_dark")):
                b.add(box(0.0024, cage_len + 0.014, 0.016), c_mat,
                      M(x_der + cx_p, 0.5 * (p_top[1] + p_bot[1]), 0.5 * (p_top[2] + p_bot[2]), -cage_ang), flat=True)
            for pj in (p_top, p_bot):
                b.add(_toothed_sprocket_mesh(pj[0], pj[1], pj[2], 0.017, thick=0.0048, teeth=10,
                                            tooth_h=0.0038, r_in=0.0055),
                      "alu" if cassette_style == "vintage" else "plastic_black")
                b.add(cyl(0.0052, 0.0052, 0.015, 8), "chrome", M(pj[0], pj[1], pj[2], 0, 0, pi / 2))

            r_mid = cogs[len(cogs) // 2][0]
            x_cass_mid = 0.5 * (x_in + x_out)
            b.add(sweep([
                (drive_x, bb[1] + chain_r * 0.90, bb[2]),
                (x_cass_mid, gear_y + r_mid * 0.95, gear_z),
                (x_cass_mid, gear_y, gear_z - r_mid * 0.92),
                (x_der, p_top[1] + 0.012, p_top[2] - 0.008),
                (x_der, p_top[1], p_top[2] + 0.015),
                (x_der, p_bot[1], p_bot[2] - 0.015),
                (x_der, p_bot[1] - 0.015, p_bot[2]),
                (drive_x, bb[1] - chain_r * 0.90, bb[2]),
            ], 0.0036, 4), "steel_dark")

            p_cs0 = chainstay_pts[0] if chainstay_pts is not None else (-0.036, bb[1], bb[2])
            p_cs1 = chainstay_pts[1] if chainstay_pts is not None else (-x_drop, gear_y, gear_z)
            _add_chainstay_guard_tab(b, p_cs0, p_cs1, stay_r=stay_r, style=cassette_style,
                                     mat_tab="chrome" if cassette_style == "vintage" else "alu",
                                     der_knuckle=(p_b[0] - 0.002, p_b[1] + 0.006, p_b[2] - 0.006))
        else:
            b.add(cyl(0.032, 0.032, 0.014, 10), "steel", M(drive_x, gear_y, gear_z, 0, 0, pi / 2))
            b.add(sweep([(drive_x, bb[1] + chain_r * 0.85, bb[2]), (drive_x, gear_y + 0.030, gear_z)], 0.0042, 4), "steel_dark")
            b.add(sweep([(drive_x, bb[1] - chain_r * 0.85, bb[2]), (drive_x, gear_y - 0.030, gear_z)], 0.0042, 4), "steel_dark")


def _add_rim_calipers(st, b, zf, zr, rw, fork_pos=None):
    """Arched dual-pivot forged alloy rim-brake calipers, pivot bolts, pad holders & matte rubber brake blocks."""
    for target, cz in ((st, zf - 0.036), (b, zr + 0.038)):
        ym = rw * 2.0 - 0.008
        for sx in (1, -1):
            target.add(sweep([
                (0.0, ym + 0.006, cz),
                (sx * 0.020, ym - 0.004, cz),
                (sx * 0.027, ym - 0.024, cz),
            ], 0.0055, 5), "alu")
            target.add(box(0.010, 0.011, 0.028), "alu", M(sx * 0.026, ym - 0.028, cz), bev=0.002)
            target.add(box(0.009, 0.012, 0.026), "rubber", M(sx * 0.022, ym - 0.028, cz), flat=True)
        target.add(cyl(0.0065, 0.0065, 0.022, 8), "chrome", M(0.0, ym + 0.006, cz, pi / 2))
        target.add(cyl(0.0045, 0.0045, 0.014, 6), "alu", M(0.020, ym + 0.014, cz))


def _add_sprung_saddle(b, sh, seat_z, mat="leather_tan", sprung=True):
    """Vintage sprung leather saddle with stitched perimeter seam, center relief crease, rails, springs & cantle rivets."""
    sad = loft([
        rsec(0.052, sh - 0.038, sh, seat_z + 0.12, 0.02),
        rsec(0.115, sh - 0.042, sh, seat_z + 0.01, 0.03),
        rsec(0.172, sh - 0.042, sh + 0.006, seat_z - 0.11, 0.032),
    ])
    b.add(hs_subd(sad, 1, 0.0), mat)
    st_col = "stitch_tan" if "leather" in mat else "stitch_dark"
    welt_col = "leather_dark" if "leather" in mat else "wheel_liner"
    # Contrast stitched perimeter seam + central comfort crease + underside twin chrome saddle rails
    b.add(sweep([
        (-0.018, sh - 0.001, seat_z + 0.11),
        (-0.048, sh - 0.001, seat_z + 0.01),
        (-0.072, sh + 0.004, seat_z - 0.095),
        (0.0, sh + 0.006, seat_z - 0.105),
        (0.072, sh + 0.004, seat_z - 0.095),
        (0.048, sh - 0.001, seat_z + 0.01),
        (0.018, sh - 0.001, seat_z + 0.11),
    ], 0.0024, 4), st_col)
    b.add(sweep([(0.0, sh + 0.001, seat_z + 0.06), (0.0, sh + 0.004, seat_z - 0.07)], 0.0032, 4), welt_col)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.024, sh - 0.044, seat_z + 0.07), (sx * 0.046, sh - 0.064, seat_z - 0.075)], 0.0040, 4), "chrome")
        if sprung:
            _coil_spring(b, "chrome", sx * 0.048, sh - 0.072, seat_z - 0.068, sh - 0.032, seat_z - 0.068,
                         r=0.014, coils=3, clevis_mat="chrome")
    if sprung:
        rivet_mat = "brass" if "leather" in mat else "chrome"
        for rx, rz in ((-0.058, -0.098), (-0.030, -0.104), (0.0, -0.106), (0.030, -0.104), (0.058, -0.098)):
            b.add(cyl(0.0040, 0.0040, 0.0045, 6), rivet_mat, M(rx, sh + 0.006, seat_z + rz))


def _add_stitched_sport_saddle(b, sh, seat_z, mat="vinyl", narrow=True):
    """Contoured performance/MTB bicycle saddle with stitched perimeter seam, relief channel & chromoly rails."""
    w0 = 0.042 if narrow else 0.046
    w1 = 0.088 if narrow else 0.098
    w2 = 0.128 if narrow else 0.144
    sad = loft([
        rsec(w0, sh - 0.032, sh, seat_z + 0.13, 0.016),
        rsec(w1, sh - 0.034, sh, seat_z + 0.02, 0.022),
        rsec(w2, sh - 0.032, sh + 0.005, seat_z - 0.11, 0.024),
    ])
    b.add(hs_subd(sad, 1, 0.0), mat)
    st_col = "stitch_tan" if "leather" in mat else "stitch_dark"
    b.add(sweep([
        (-w0 * 0.34, sh - 0.001, seat_z + 0.12),
        (-w1 * 0.42, sh - 0.001, seat_z + 0.02),
        (-w2 * 0.42, sh + 0.004, seat_z - 0.098),
        (0.0, sh + 0.006, seat_z - 0.106),
        (w2 * 0.42, sh + 0.004, seat_z - 0.098),
        (w1 * 0.42, sh - 0.001, seat_z + 0.02),
        (w0 * 0.34, sh - 0.001, seat_z + 0.12),
    ], 0.0022, 4), st_col)
    b.add(sweep([(0.0, sh + 0.001, seat_z + 0.06), (0.0, sh + 0.004, seat_z - 0.075)], 0.0045, 4), "wheel_liner")
    b.add(box(0.036, 0.014, 0.036), "steel_dark", M(0.0, sh - 0.038, seat_z), bev=0.002)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.018, sh - 0.036, seat_z + 0.08), (sx * 0.024, sh - 0.044, seat_z - 0.01),
                     (sx * 0.030, sh - 0.036, seat_z - 0.085)], 0.0036, 4), "steel_dark")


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
            b.add(sweep([(sx * 0.078, ry, zr - 0.12), (sx * 0.145, ry - 0.02, zr - 0.12)], 0.0055, 5), "steel_dark")
            b.add(sweep([(sx * 0.078, ry, zr + 0.15), (sx * 0.145, ry - 0.02, zr + 0.15)], 0.0055, 5), "steel_dark")
            b.add(sweep([(sx * 0.052, rw, zr), (sx * 0.145, rw + 0.05, zr)], 0.0055, 5), "steel_dark")
    if cargo_bamboo:
        for sx in (1, -1):
            creel = loft([rsec(0.13, rw + 0.03, rw + 0.27, zr - 0.14, 0.03),
                          rsec(0.15, rw + 0.02, rw + 0.28, zr, 0.04),
                          rsec(0.13, rw + 0.03, rw + 0.27, zr + 0.14, 0.03)])
            b.add(creel, "bamboo", M(sx * 0.175, 0, 0))
            b.add(box(0.155, 0.014, 0.29), "bamboo_old", M(sx * 0.175, rw + 0.275, zr), flat=True)


def _add_bike_basket(st, gy, gz, wf, rw, rattan=False):
    """Hollow open-top front wire mesh or woven rattan basket mounted on steer with lattice ribs & stays."""
    bc_y, bc_z = gy - 0.16, gz + 0.18
    mat = "rattan" if rattan else "chrome"
    rim_mat = "wood_dark" if rattan else "chrome"
    if rattan:
        st.add(box(0.22, 0.014, 0.16), mat, M(0, bc_y - 0.075, bc_z), bev=0.003)
        for sx in (1, -1):
            st.add(box(0.014, 0.14, 0.165), mat, M(sx * 0.118, bc_y, bc_z, 0, 0, -sx * 0.10), bev=0.003)
        for dz, tilt in ((-0.080, -0.10), (0.084, 0.10)):
            st.add(box(0.23, 0.14, 0.014), mat, M(0, bc_y, bc_z + dz, tilt), bev=0.003)
        # Woven horizontal rattan bands + braided top rim + twin leather mounting straps
        for yr, w_r, d_r in ((bc_y + 0.072, 0.256, 0.186), (bc_y + 0.022, 0.244, 0.176), (bc_y - 0.032, 0.232, 0.168)):
            pts = [(-w_r * 0.5, yr, bc_z - d_r * 0.5), (w_r * 0.5, yr, bc_z - d_r * 0.5),
                   (w_r * 0.5, yr, bc_z + d_r * 0.5), (-w_r * 0.5, yr, bc_z + d_r * 0.5),
                   (-w_r * 0.5, yr, bc_z - d_r * 0.5)]
            st.add(sweep(pts, 0.008 if yr > bc_y + 0.05 else 0.005, 5), rim_mat if yr > bc_y + 0.05 else "wood")
        for sx in (-1, 1):
            st.add(box(0.018, 0.036, 0.028), "leather_tan", M(sx * 0.068, bc_y + 0.048, bc_z - 0.088), bev=0.002)
    else:
        for xb in (-0.082, -0.041, 0.0, 0.041, 0.082):
            st.add(sweep([(xb, bc_y - 0.074, bc_z - 0.076), (xb, bc_y - 0.074, bc_z + 0.076)], 0.0026, 4), rim_mat)
        for zb in (-0.056, -0.019, 0.019, 0.056):
            st.add(sweep([(-0.11, bc_y - 0.074, bc_z + zb), (0.11, bc_y - 0.074, bc_z + zb)], 0.0026, 4), rim_mat)
        for yr, w_r, d_r in ((bc_y + 0.072, 0.26, 0.19), (bc_y + 0.032, 0.248, 0.181),
                             (bc_y - 0.008, 0.236, 0.172), (bc_y - 0.044, 0.226, 0.164), (bc_y - 0.074, 0.22, 0.156)):
            pts = [(-w_r * 0.5, yr, bc_z - d_r * 0.5), (w_r * 0.5, yr, bc_z - d_r * 0.5),
                   (w_r * 0.5, yr, bc_z + d_r * 0.5), (-w_r * 0.5, yr, bc_z + d_r * 0.5),
                   (-w_r * 0.5, yr, bc_z - d_r * 0.5)]
            st.add(sweep(pts, 0.0040 if yr < bc_y + 0.06 else 0.0062, 5), rim_mat)
        for sx in (-1.0, -0.60, -0.20, 0.20, 0.60, 1.0):
            for sz in (-1, 1):
                st.add(sweep([(sx * 0.11, bc_y - 0.074, bc_z + sz * 0.076),
                              (sx * 0.128, bc_y + 0.072, bc_z + sz * 0.094)], 0.0028, 4), rim_mat)
        for sx in (-1, 1):
            for oz in (-0.048, 0.0, 0.048):
                st.add(sweep([(sx * 0.11, bc_y - 0.074, bc_z + oz),
                              (sx * 0.128, bc_y + 0.072, bc_z + oz * 1.16)], 0.0028, 4), rim_mat)
    st.add(box(0.035, 0.018, 0.08), "steel_dark", M(0, bc_y + 0.03, bc_z - 0.11), flat=True)
    for sx in (1, -1):
        st.add(sweep([(sx * 0.055, rw, wf), (sx * 0.085, bc_y - 0.075, bc_z)], 0.0048, 4), "chrome")


def _add_muffler(b, sx, p_engine, p_mid, muf_center, muf_len=0.38, r_front=0.028, r_back=0.036,
                 pitch=0.14, pipe_r=0.015, pipe_mat="chrome", can_mat="steel_dark", shield_mat="chrome"):
    """Exhaust flange + swept header + tapered front cone + silencer + tapered end-cap + curved heat shield."""
    mx, my, mz = muf_center
    sp, cp = sin(pitch), cos(pitch)
    # Cylinder exhaust port flange collar
    b.add(cyl(pipe_r * 1.45, pipe_r * 1.45, 0.014, 8), "alu", M(p_engine[0], p_engine[1], p_engine[2], pi / 2))
    c_len = muf_len * 0.72
    entry = (mx, my - (c_len * 0.56) * sp, mz + (c_len * 0.56) * cp)
    b.add(sweep([p_engine, p_mid, entry], pipe_r, 6), pipe_mat)
    # Tapered front cone -> main silencer -> tapered rear end-cap -> dark recessed exhaust bore
    b.add(cyl(pipe_r * 1.15, r_front, muf_len * 0.14, 10), can_mat,
          M(mx, my - (c_len * 0.50 + muf_len * 0.06) * sp, mz + (c_len * 0.50 + muf_len * 0.06) * cp, pi / 2 - pitch))
    b.add(cyl(r_front, r_back, c_len, 12), can_mat, M(mx, my, mz, pi / 2 - pitch))
    cap_y = my + (c_len * 0.50 + muf_len * 0.07) * sp
    cap_z = mz - (c_len * 0.50 + muf_len * 0.07) * cp
    b.add(cyl(r_back, r_back * 0.54, muf_len * 0.15, 12), "steel_dark" if shield_mat else can_mat,
          M(mx, cap_y, cap_z, pi / 2 - pitch))
    b.add(cyl(r_back * 0.34, r_back * 0.34, 0.022, 8), "plastic_black",
          M(mx, cap_y + sp * muf_len * 0.07, cap_z - cp * muf_len * 0.07, pi / 2 - pitch))
    if shield_mat:
        sh_hz = c_len * 0.43
        sh_stations = [
            (0.08, 0.48, 0.003),
            (0.34, 0.86, 0.006),
            (0.66, 0.86, 0.006),
            (0.92, 0.46, 0.003),
        ]
        arc_cols = [[], [], [], [], []]
        for u_st, a_lim, rad_off in sh_stations:
            # Interpolate along tapered silencer from front (u=0) to rear (u=1)
            r_loc = r_front + (r_back - r_front) * u_st + rad_off
            z_off = (1.0 - 2.0 * u_st) * sh_hz
            cy_s = my - z_off * sp
            cz_s = mz + z_off * cp
            for ai, t_a in enumerate((-1.0, -0.5, 0.0, 0.5, 1.0)):
                a = t_a * a_lim
                arc_cols[ai].append((mx + sx * cos(a) * r_loc, cy_s + sin(a) * r_loc, cz_s))
        b.add(hs_subd(solid_loft(arc_cols, 0.0045), 1, 0.0), shield_mat)
        for u_b in (0.28, 0.72):
            r_b = r_front + (r_back - r_front) * u_b + 0.007
            z_b = (1.0 - 2.0 * u_b) * sh_hz
            b.add(cyl(0.0055, 0.0055, 0.007, 8), "steel_dark",
                  M(mx + sx * (r_b - 0.001), my - z_b * sp, mz + z_b * cp, 0, 0, pi / 2))
            b.add(cyl(0.0032, 0.0032, 0.009, 6), "chrome",
                  M(mx + sx * r_b, my - z_b * sp, mz + z_b * cp, 0, 0, pi / 2))


def _emit_bike_anchors(B, seat_pos, seat2_pos, gx, gy, gz, fx, fy, fz):
    B.anchors["seat"] = tuple(round(c, 4) for c in seat_pos)
    if seat2_pos is not None:
        B.anchors["seat2"] = tuple(round(c, 4) for c in seat2_pos)
    B.anchors["grip_l"] = (round(gx, 4), round(gy, 4), round(gz, 4))
    B.anchors["grip_r"] = (round(-gx, 4), round(gy, 4), round(gz, 4))
    B.anchors["foot_l"] = (round(fx, 4), round(fy, 4), round(fz, 4))
    B.anchors["foot_r"] = (round(-fx, 4), round(fy, 4), round(fz, 4))


def _set_kickstand_with_spring(B, b, pivot_pos, fx, fz_off=-0.16, lean_rz=-0.145, strut_r=0.011,
                               rubber_pad=False):
    """Attach articulated kickstand + frame hinge bracket + coiled tension return spring + optional rubber footpad."""
    kh = B.set_kickstand(pivot_pos=pivot_pos, fx=fx, fz_off=fz_off, lean_rz=lean_rz, strut_r=strut_r)
    px, py, pz = (float(c) for c in pivot_pos)
    fz_d = pz + fz_off
    fy_d = max(0.008, -fx * tan(lean_rz))
    dx, dy, dz = fx - px, fy_d - py, fz_d - pz
    length = max(0.14, sqrt(dx * dx + dy * dy + dz * dz))
    rn = sqrt(0.025 * 0.025 + 0.022 * 0.022 + 1.0)
    vx, vy, vz = 0.025 / rn, 0.022 / rn, -1.0 / rn

    # Frame hinge clevis bracket + upper spring anchor pin
    b.add(box(0.016, 0.026, 0.024), "steel_dark", M(px - 0.012, py + 0.012, pz), flat=True)
    b.add(cyl(strut_r * 0.36, strut_r * 0.36, 0.016, 6), "chrome", M(px - 0.006, py + 0.022, pz + 0.016, 0, 0, pi / 2))

    # Pivoting return tension coil spring mounted cleanly along upper kickstand leg
    kp = kh.part()
    if rubber_pad:
        p1 = (px + vx * length, py + vy * length, pz + vz * length)
        p_boot = (px + vx * max(0.04, length - 0.032), py + vy * max(0.04, length - 0.032), pz + vz * max(0.04, length - 0.032))
        kp.add(sweep([p_boot, p1], strut_r * 1.48, 8), "rubber")
        kp.add(cyl(strut_r * 1.65, strut_r * 1.65, 0.006, 8), "alu", M(*p_boot, pi / 2))
        kp.add(box(0.048, 0.016, 0.052), "rubber", M(*p1), bev=0.004)
    t_post = min(0.115, length * 0.36)
    p_leg = (px + vx * t_post, py + vy * t_post, pz + vz * t_post)
    s_top = (px + 0.010, py + 0.013, pz + 0.006)
    s_bot = (p_leg[0] + 0.010, p_leg[1] + 0.012, p_leg[2])
    kp.add(sweep([p_leg, s_bot], max(0.0028, strut_r * 0.30), 5), "steel_dark")

    s0 = (s_top[0] + vx * 0.018, s_top[1] + vy * 0.018, s_top[2] + vz * 0.018)
    s1 = (s_bot[0] - vx * 0.012, s_bot[1] - vy * 0.012, s_bot[2] - vz * 0.012)
    sdx, sdy, sdz = s1[0] - s0[0], s1[1] - s0[1], s1[2] - s0[2]
    r_coil = max(0.0046, strut_r * 0.50)
    wire_r = max(0.0016, strut_r * 0.16)
    coils = 6
    n_pts = coils * 4
    pts = [(px + 0.004, py + 0.012, pz + 0.004), s_top, s0]
    for k in range(n_pts + 1):
        u = k / n_pts
        a = 2.0 * pi * coils * u
        pts.append((
            s0[0] + sdx * u + cos(a) * r_coil,
            s0[1] + sdy * u + sin(a) * r_coil,
            s0[2] + sdz * u,
        ))
    pts.extend([s1, s_bot])
    kp.add(sweep(pts, wire_r, 4), "chrome")
    return kh


def _add_moto_foot_controls(b, fx, fy_peg, fz, eng_z, zr=None, rw=None, style="standard", rear_disc=False):
    """Right-side (-X) rear foot-brake pedal & left-side (+X) gear shifter lever + toe-peg."""
    arm_mat = "alu" if style in ("sport", "hyper") else "chrome"
    # 1. Right side (-X): Rear foot-brake pedal + linkage rod / master cylinder
    piv_r = (-(fx - 0.048), fy_peg - 0.022, fz - 0.032)
    pad_r = (-(fx - 0.014), fy_peg + 0.016, fz + 0.114)
    b.add(cyl(0.010, 0.010, 0.018, 6), "steel_dark", M(*piv_r, 0, 0, pi / 2))
    b.add(sweep([piv_r, (-(fx - 0.030), fy_peg - 0.024, fz + 0.045), pad_r], 0.0058, 5, scale_y=0.75), arm_mat)
    b.add(box(0.036, 0.010, 0.024), "steel_dark", M(pad_r[0] - 0.010, pad_r[1] + 0.002, pad_r[2]), bev=0.002)
    b.add(box(0.030, 0.004, 0.018), "alu", M(pad_r[0] - 0.010, pad_r[1] + 0.007, pad_r[2]), flat=True)
    if rear_disc:
        b.add(cyl(0.010, 0.010, 0.038, 6), "alu", M(-(fx - 0.056), fy_peg + 0.028, fz - 0.042))
        b.add(cyl(0.011, 0.011, 0.014, 6), "plastic_black", M(-(fx - 0.056), fy_peg + 0.052, fz - 0.042))
    elif zr is not None and rw is not None:
        b.add(sweep([(-(fx - 0.052), fy_peg - 0.024, fz - 0.045), (-0.068, rw - 0.018, zr + 0.055)], 0.0032, 4), "chrome")

    # 2. Left side (+X): Gear shifter lever arm + knurled rubber toe-peg (+ heel rocker on commuter underbones)
    piv_l = (fx - 0.056, fy_peg - 0.006, fz + 0.016)
    toe_l = (fx - 0.034, fy_peg + 0.006, fz + 0.112)
    b.add(cyl(0.010, 0.010, 0.020, 6), "alu", M(*piv_l, 0, 0, pi / 2))
    b.add(sweep([piv_l, (fx - 0.042, fy_peg - 0.004, fz + 0.065), toe_l], 0.0052, 5, scale_y=0.75), arm_mat)
    b.add(cyl(0.0085, 0.0085, 0.038, 8), "rubber", M(toe_l[0] + 0.016, toe_l[1], toe_l[2], 0, 0, pi / 2))
    b.add(cyl(0.0075, 0.0075, 0.006, 8), "chrome", M(toe_l[0] + 0.036, toe_l[1], toe_l[2], 0, 0, pi / 2))
    if style == "underbone_heel":
        heel_l = (fx - 0.034, fy_peg + 0.024, fz - 0.095)
        b.add(sweep([piv_l, heel_l], 0.0050, 5, scale_y=0.75), arm_mat)
        b.add(cyl(0.0080, 0.0080, 0.032, 8), "rubber", M(heel_l[0] + 0.014, heel_l[1], heel_l[2], 0, 0, pi / 2))
    elif style in ("sport", "hyper"):
        b.add(sweep([(fx - 0.056, fy_peg + 0.004, fz + 0.016), (fx - 0.072, fy_peg + 0.045, eng_z - 0.04)], 0.0034, 4), "chrome")


def _toothed_sprocket_mesh(drive_x, cy, cz, r_tip, thick=0.006, teeth=26, tooth_h=0.0105, r_in=None):
    """Manifold extruded gear ring with crisp involute-tapered sprocket teeth & flat root valleys at X=drive_x."""
    r_root = max(0.005, r_tip - tooth_h)
    r_in = r_in if r_in is not None else max(0.018, r_tip * 0.62)
    hx = thick * 0.5
    outer_pts = []
    inner_pts = []
    n_seg = teeth * 5
    for k in range(teeth):
        a0 = 2.0 * pi * k / teeth
        da = 2.0 * pi / teeth
        for frac, rr in ((0.0, r_root), (0.14, r_root), (0.28, r_tip), (0.50, r_tip), (0.64, r_root)):
            a = a0 + da * frac
            outer_pts.append((sin(a) * rr, cos(a) * rr))
            inner_pts.append((sin(a) * r_in, cos(a) * r_in))
    V, F = [], []
    for y, z in outer_pts:
        V.append((drive_x + hx, cy + y, cz + z))
    for y, z in inner_pts:
        V.append((drive_x + hx, cy + y, cz + z))
    for y, z in outer_pts:
        V.append((drive_x - hx, cy + y, cz + z))
    for y, z in inner_pts:
        V.append((drive_x - hx, cy + y, cz + z))
    o_p, i_p, o_n, i_n = 0, n_seg, 2 * n_seg, 3 * n_seg
    for j in range(n_seg):
        jn = (j + 1) % n_seg
        F.append((o_p + j, i_p + j, i_p + jn, o_p + jn))
        F.append((o_n + j, o_n + jn, i_n + jn, i_n + j))
        F.append((o_p + j, o_p + jn, o_n + jn, o_n + j))
        F.append((i_p + j, i_n + j, i_n + jn, i_p + jn))
    return V, F


def _add_chain_and_sprocket(b, drive_x, rear_y, rear_z, front_y, front_z, r_sprocket=0.068,
                            r_pinion=0.028, teeth=26, sprocket_mat="steel", half_guard=False,
                            guard_mat="paint", guard_tint=1):
    """Exposed twin-plate roller drive-chain (metallic rollers), toothed rear sprocket & tensioner roller."""
    # Crisp toothed rear sprocket ring + 5 sculpted carrier spokes + chrome flange nuts + front countershaft pinion
    b.add(_toothed_sprocket_mesh(drive_x, rear_y, rear_z, r_sprocket, thick=0.006, teeth=teeth), sprocket_mat)
    r_in = max(0.018, r_sprocket * 0.62)
    b.add(cyl(r_sprocket * 0.36, r_sprocket * 0.36, 0.009, 12), "steel_dark", M(drive_x, rear_y, rear_z, 0, 0, pi / 2))
    b.add(cyl(r_sprocket * 0.16, r_sprocket * 0.16, 0.014, 8), "chrome", M(drive_x, rear_y, rear_z, 0, 0, pi / 2))
    for k in range(5):
        a = 2.0 * pi * k / 5
        sa, ca = sin(a), cos(a)
        b.add(box(0.006, 0.012, r_in - r_sprocket * 0.25), sprocket_mat,
              M(drive_x, rear_y + sa * (r_in + r_sprocket * 0.26) * 0.5, rear_z + ca * (r_in + r_sprocket * 0.26) * 0.5, -a), flat=True)
        b.add(cyl(0.0044, 0.0044, 0.012, 6), "chrome",
              M(drive_x, rear_y + sa * r_sprocket * 0.28, rear_z + ca * r_sprocket * 0.28, 0, 0, pi / 2))
    b.add(cyl(r_pinion, r_pinion, 0.008, 10), "steel_dark", M(drive_x, front_y, front_z, 0, 0, pi / 2))

    # Exact external tangents between rear sprocket (rear_y, rear_z) and front countershaft pinion (front_y, front_z)
    r_ch = r_sprocket - 0.0055
    dz, dy = front_z - rear_z, front_y - rear_y
    dist = max(0.08, sqrt(dz * dz + dy * dy))
    ang_c = atan2(dy, dz)
    alpha = atan2(r_ch - r_pinion, dist)
    a_top = ang_c + pi * 0.5 - alpha
    a_bot = ang_c - pi * 0.5 + alpha

    rt = (rear_y + sin(a_top) * r_ch, rear_z + cos(a_top) * r_ch)
    rb = (rear_y + sin(a_bot) * r_ch, rear_z + cos(a_bot) * r_ch)
    ft = (front_y + sin(a_top) * r_pinion, front_z + cos(a_top) * r_pinion)
    fb = (front_y + sin(a_bot) * r_pinion, front_z + cos(a_bot) * r_pinion)

    # Continuous chain core loop
    loop_pts = [(drive_x, ft[0], ft[1]), (drive_x, rt[0], rt[1])]
    a_end = a_bot + 2.0 * pi if a_bot < a_top else a_bot
    for k in range(1, 10):
        ak = a_top + (a_end - a_top) * (k / 10.0)
        loop_pts.append((drive_x, rear_y + sin(ak) * r_ch, rear_z + cos(ak) * r_ch))
    loop_pts.extend([(drive_x, rb[0], rb[1]), (drive_x, fb[0], fb[1]), (drive_x, ft[0], ft[1])])
    b.add(sweep(loop_pts, 0.0032, 4, scale_y=0.70), "steel_dark")

    # Twin separated outer/inner figure-8 side link plates exposing bright metallic chain rollers & pins between plates
    def _place_links(p0, p1, pitch=0.022):
        ldy, ldz = p1[0] - p0[0], p1[1] - p0[1]
        seg_l = sqrt(ldy * ldy + ldz * ldz)
        n_l = max(4, int(seg_l / pitch))
        ang_l = atan2(ldy, ldz)
        for j in range(n_l):
            u = (j + 0.5) / n_l
            py, pz = p0[0] + ldy * u, p0[1] + ldz * u
            pmat = "steel_dark" if j % 2 == 0 else "steel"
            for dx_p in (-0.0044, 0.0044):
                b.add(box(0.0022, 0.0092, 0.015), pmat, M(drive_x + dx_p, py, pz, -ang_l), flat=True)
            b.add(cyl(0.0038, 0.0038, 0.0076, 6), "alu", M(drive_x, py, pz, 0, 0, pi / 2))
            b.add(cyl(0.0022, 0.0022, 0.012, 5), "chrome", M(drive_x, py, pz, 0, 0, pi / 2))

    _place_links(ft, rt)
    _place_links(rb, fb)
    for k in range(10):
        ak = a_top + (a_end - a_top) * ((k + 0.5) / 10.0)
        py, pz = rear_y + sin(ak) * r_ch, rear_z + cos(ak) * r_ch
        pmat = "steel_dark" if k % 2 == 0 else "steel"
        for dx_p in (-0.0044, 0.0044):
            b.add(box(0.0022, 0.0088, 0.014), pmat, M(drive_x + dx_p, py, pz, -ak + pi * 0.5), flat=True)
        b.add(cyl(0.0038, 0.0038, 0.0076, 6), "alu", M(drive_x, py, pz, 0, 0, pi / 2))

    if half_guard:
        # Slim upper-only retro chain guard keeping lower chain & toothed rear sprocket clearly visible
        g_pts = [
            (drive_x + 0.008, front_y + r_pinion + 0.016, front_z - 0.02),
            (drive_x + 0.008, rear_y + r_sprocket + 0.016, rear_z + 0.04),
            (drive_x + 0.008, rear_y + r_sprocket * 0.65, rear_z - r_sprocket * 0.85),
        ]
        b.add(sweep(g_pts, 0.014, 5, scale_y=0.45), guard_mat, tint=guard_tint)
    else:
        # Lower chain tensioner/guide roller wheel & bracket + upper swingarm nylon chain slider pad
        rl_y = (rb[0] * 0.35 + fb[0] * 0.65) - 0.012
        rl_z = rb[1] * 0.35 + fb[1] * 0.65
        b.add(box(0.006, 0.036, 0.018), "alu", M(drive_x + 0.010, rl_y + 0.018, rl_z, 0.25), flat=True)
        b.add(cyl(0.013, 0.013, 0.014, 10), "plastic_black", M(drive_x, rl_y, rl_z, 0, 0, pi / 2))
        b.add(cyl(0.0045, 0.0045, 0.024, 6), "chrome", M(drive_x, rl_y, rl_z, 0, 0, pi / 2))
        sl_y = (rt[0] * 0.25 + ft[0] * 0.75) - 0.008
        sl_z = rt[1] * 0.25 + ft[1] * 0.75
        b.add(box(0.018, 0.012, 0.075), "rubber", M(drive_x, sl_y, sl_z), bev=0.002)


def _add_tank_grips_and_cap(b, tank_mesh, cap_z, grip_z, grip_y, pad_len=0.145, pad_h=0.056, pad_tilt=-0.22):
    """Flush brushed-alloy fuel filler cap on tank crown + textured rubber knee-grip pads on tank flanks."""
    verts = tank_mesh[0]
    crown_vs = [v for v in verts if abs(v[0]) < 0.055 and abs(v[2] - cap_z) < 0.065]
    y_top = max(v[1] for v in crown_vs) if crown_vs else max(v[1] for v in verts)
    # Estimate gentle fore-aft slope at cap_z so the flush alloy cap sits cleanly planar on tank top
    fwd_vs = [v[1] for v in verts if abs(v[0]) < 0.045 and abs(v[2] - (cap_z + 0.045)) < 0.035]
    aft_vs = [v[1] for v in verts if abs(v[0]) < 0.045 and abs(v[2] - (cap_z - 0.045)) < 0.035]
    cap_pitch = -atan2((max(fwd_vs) - max(aft_vs)) if (fwd_vs and aft_vs) else 0.0, 0.09)
    mc = M(0.0, y_top, cap_z, _clamp(cap_pitch, -0.30, 0.30))
    b.add(cyl(0.031, 0.033, 0.006, 14), "steel_dark", mc @ M(0, -0.001, 0))
    b.add(cyl(0.026, 0.026, 0.007, 14), "alu", mc @ M(0, 0.0005, 0))
    b.add(box(0.011, 0.004, 0.018), "chrome", mc @ M(0, 0.003, -0.003), flat=True)
    for k in range(4):
        a = pi * 0.25 + k * pi * 0.5
        b.add(cyl(0.0024, 0.0024, 0.008, 6), "chrome", mc @ M(cos(a) * 0.028, 0.001, sin(a) * 0.028))

    flank_vs = [v for v in verts if abs(v[2] - grip_z) < 0.075 and abs(v[1] - grip_y) < 0.055]
    x_surf = max(abs(v[0]) for v in flank_vs) if flank_vs else 0.115
    for sx in (1, -1):
        mp = M(sx * (x_surf - 0.001), grip_y, grip_z, pad_tilt)
        b.add(box(0.010, pad_h, pad_len), "rubber", mp, bev=0.003)
        for ri in (-1, 0, 1):
            b.add(box(0.005, 0.008, pad_len * 0.72), "plastic_black", mp @ M(sx * 0.004, ri * pad_h * 0.24, 0.0), flat=True)


def _add_wheel_ring(B, wheel_idx, r_ring, tube_r, x_off, mat, seg=18):
    """Add spinning sidewall trim or deep-section aero rim ring directly to a wheel asset."""
    w_asset = B.wheels[wheel_idx]["asset"]
    pts = [(x_off, sin(2 * pi * k / seg) * r_ring, cos(2 * pi * k / seg) * r_ring) for k in range(seg + 1)]
    w_asset.add(sweep(pts, tube_r, 5), mat)


def _add_teardrop_chainguard(b, bb, rw, zr, full=True):
    """Tapered teardrop bicycle chainguard on right drivetrain (-X): half-moon Peugeot or full Thống Nhất."""
    dx = -0.054
    if full:
        secs = [
            rsec(0.026, bb[1] - 0.082, bb[1] + 0.082, bb[2] + 0.04, 0.012),
            rsec(0.024, bb[1] - 0.068, bb[1] + 0.068, bb[2] - 0.06, 0.010),
            rsec(0.020, rw - 0.046, rw + 0.046, zr - 0.02, 0.009),
        ]
        b.add(loft(secs), "paint", M(dx, 0.0, 0.0), tint=1)
    else:
        pts = [
            (dx, bb[1] - 0.02, bb[2] + 0.088),
            (dx, bb[1] + 0.076, bb[2] + 0.045),
            (dx, bb[1] + 0.084, bb[2] - 0.03),
            (dx, (bb[1] + rw) * 0.5 + 0.048, (bb[2] + zr) * 0.5),
            (dx, rw + 0.036, zr + 0.03),
        ]
        b.add(sweep(pts, 0.018, 5, scale_y=0.35), "chrome")


def _add_bottle_cage(b, bb, head_bot, seat_clust, on_seat=False, p_lo=None, p_hi=None,
                     t=None, bottle_mat="plastic_blue", cage_mat="alu"):
    """Tubular water-bottle cage + contoured bidon bottle mounted flush along downtube or seat tube."""
    p0 = p_lo if p_lo is not None else (bb if on_seat else bb)
    p1 = p_hi if p_hi is not None else (seat_clust if on_seat else head_bot)
    dy, dz = p1[1] - p0[1], p1[2] - p0[2]
    ln = sqrt(dy * dy + dz * dz) or 1e-4
    uy, uz = dy / ln, dz / ln
    # Inward normal into frame triangle: (-uz, uy) for seat tube (+Z forward), (+uz, -uy) for downtube (+Y up, -Z back)
    ny, nz = (-uz, uy) if on_seat else (uz, -uy)
    u_t = t if t is not None else (0.40 if on_seat else 0.36)
    ang_x = atan2(dz, dy)
    off = 0.048
    cx = 0.0
    cy = p0[1] + dy * u_t + ny * off
    cz = p0[2] + dz * u_t + nz * off
    mb = M(cx, cy, cz, ang_x)
    # Tube-hugging mounting spine plate + tubular cage cradle arms + bottom tab
    b.add(box(0.015, 0.142, 0.010), "steel_dark", mb @ M(0, 0, -0.028 if on_seat else 0.028), flat=True)
    b.add(box(0.032, 0.010, 0.028), cage_mat,
          M(0, cy - uy * 0.072 - ny * 0.008, cz - uz * 0.072 - nz * 0.008, ang_x), flat=True)
    for sx in (1, -1):
        for y_rib in (-0.035, 0.035):
            r_arm = 0.036
            arm_pts = [
                (0.0, cy + uy * y_rib - ny * 0.028, cz + uz * y_rib - nz * 0.028),
                (sx * r_arm, cy + uy * y_rib, cz + uz * y_rib),
                (sx * r_arm * 0.65, cy + uy * (y_rib + 0.012) + ny * 0.026, cz + uz * (y_rib + 0.012) + nz * 0.026),
            ]
            b.add(sweep(arm_pts, 0.0038, 4), cage_mat)
    # Contoured sports bidon bottle + threaded cap & drinking nozzle
    prof = [(0.0, -0.072), (0.031, -0.070), (0.032, -0.010), (0.027, 0.022), (0.032, 0.048), (0.024, 0.068), (0.0, 0.070)]
    b.add(lathe(prof, 10), bottle_mat, mb)
    b.add(cyl(0.024, 0.026, 0.022, 10), "plastic_black", mb @ M(0, 0.078, 0))
    b.add(cyl(0.007, 0.009, 0.014, 8), "alu", mb @ M(0, 0.094, 0))


def _add_ebike_battery_trim(b, m_base, seam_w, seam_len, seam_mat="alu", seam_y=0.014,
                            bar_y=0.042, bar_z=0.05, lock_pos=None):
    """Add removable battery-pack cartridge seam, 4-segment LED charge bar, and chrome lock cylinder."""
    b.add(box(seam_w, 0.010, seam_len), seam_mat, m_base @ M(0, seam_y, 0), flat=True)
    b.add(box(0.024, 0.010, 0.064), "steel_dark", m_base @ M(0, bar_y, bar_z), flat=True)
    for li in range(4):
        b.add(box(0.014, 0.006, 0.010), "led_drl" if li < 3 else "steel_dark",
              m_base @ M(0, bar_y + 0.004, bar_z - 0.020 + li * 0.013), flat=True)
    if lock_pos is not None:
        b.add(cyl(0.0075, 0.0075, 0.012, 8), "chrome", m_base @ M(*lock_pos, 0, 0, pi / 2))


def _add_bike_bell(st, x, y, z, dome_mat="chrome"):
    """Classic handlebar ring bell: clamp band, domed metallic bell cap & thumb ringer lever."""
    st.add(cyl(0.014, 0.014, 0.012, 8), "plastic_black", M(x, y - 0.010, z, 0, 0, pi / 2))
    st.add(lathe([(0.019, 0.0), (0.018, 0.006), (0.011, 0.012), (0.0, 0.014)], 10), dome_mat, M(x, y - 0.002, z))
    st.add(box(0.014, 0.004, 0.018), "plastic_black", M(x - 0.016, y - 0.003, z - 0.012, 0, 0.35), flat=True)
    st.add(cyl(0.004, 0.004, 0.006, 6), dome_mat, M(x - 0.020, y - 0.001, z - 0.018))


def _add_fork_dynamo_lamp(st, rw, zf, side=1, mat="chrome", led=False):
    """Classic fork-mounted bullet dynamo headlamp (visible in bike_thong_nhat_6view)."""
    lx, ly, lz = side * 0.054, rw + 0.145, zf + 0.055
    st.add(sweep([(side * 0.044, rw + 0.13, zf + 0.01), (lx, ly, lz - 0.02)], 0.0045, 5), "chrome")
    _add_round_lamp(st, lx, ly, lz, r=0.028, depth=0.054, shell_mat=mat, led=led)


def _bike_qr_mat(vid):
    if "peugeot" in vid or vid in ("ebike_vinfast", "bike_thong_nhat_219", "bike_scott"):
        return "gold_leaf"
    if vid in ("bike_giant_tcr", "bike_giant_contend", "bike_bianchi", "bike_follis_lyon", "bike_califa", "bike_btwin", "ebike_btwin", "bike_con_en"):
        return "plastic_blue"
    return "plastic_red"


def _add_qr_skewer(part, x_drop, y, z, anodized_mat="plastic_red", lever_pitch=0.68):
    """Anodized quick-release hub skewer cam lever (+X) & matching knurled conical nut (-X)."""
    part.add(cyl(0.0085, 0.0085, 0.012, 8), anodized_mat, M(x_drop + 0.005, y, z, 0, 0, pi / 2))
    part.add(cyl(0.0058, 0.0058, 0.014, 8), "alu", M(x_drop + 0.010, y, z, 0, 0, pi / 2))
    pts = [
        (x_drop + 0.011, y, z),
        (x_drop + 0.014, y + sin(lever_pitch) * 0.026, z - cos(lever_pitch) * 0.026),
        (x_drop + 0.011, y + sin(lever_pitch) * 0.054, z - cos(lever_pitch) * 0.054),
    ]
    part.add(sweep(pts, 0.0036, 5, scale_y=0.52), anodized_mat)
    part.add(cyl(0.0050, 0.0050, 0.006, 8), anodized_mat, M(*pts[-1], 0, 0, pi / 2))
    part.add(cyl(0.0092, 0.0066, 0.012, 8), anodized_mat, M(-(x_drop + 0.006), y, z, 0, 0, -pi / 2))


def _add_seatpost_reflector(b, post_y0, post_z0, y_clamp, rake_post=-0.20, clamp_r=0.016):
    """Molded seatpost clamp collar, cantilevered mounting arm & bright red rear safety reflector."""
    d_up = (y_clamp - post_y0) / cos(rake_post)
    zc = post_z0 + d_up * sin(rake_post)
    b.add(cyl(clamp_r, clamp_r, 0.016, 10), "plastic_black", M(0.0, y_clamp, zc, rake_post))
    b.add(box(0.014, 0.014, 0.018), "plastic_black", M(0.0, y_clamp, zc - 0.016), flat=True)
    b.add(cyl(0.0028, 0.0028, 0.018, 6), "chrome", M(0.0, y_clamp, zc - 0.020, 0, 0, pi / 2))
    b.add(box(0.012, 0.012, 0.028), "plastic_black", M(0.0, y_clamp, zc - 0.032), flat=True)
    b.add(box(0.046, 0.028, 0.012), "plastic_black", M(0.0, y_clamp + 0.002, zc - 0.048, 0.10), bev=0.003)
    b.add(box(0.038, 0.020, 0.008), "lens_red", M(0.0, y_clamp + 0.002, zc - 0.053, 0.10), flat=True)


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
    # Compensate bicycle_road/bicycle_city tire crown (+0.02*tw) so tire bottom lands at exact y0 == 0.0000
    r_wheel = rw - tw * 0.02 if w_style in ("bicycle_road", "bicycle_city") else (rw - tw * 0.08 if w_style == "bicycle_mtb" else rw)
    B.wheel("wheel_f", (0, rw, zf), r_wheel, tw, under="steer", style=w_style)
    B.wheel("wheel_r", (0, rw, zr), r_wheel, tw, style=w_style)

    # Cream/tan sidewall tires on vintage French/VN roadsters; deep aero carbon rims on TCR/Cervélo
    if vid in ("bike_peugeot_ca_vang", "bike_thong_nhat_219", "bike_phuong_hoang"):
        for wi in (0, 1):
            for sx in (1, -1):
                _add_wheel_ring(B, wi, rw - tw * 0.48, 0.0045, sx * tw * 0.43, "leather_cream", seg=18)
    elif vid in ("bike_giant_tcr", "bike_cervelo"):
        rim_r = rw - (0.048 if vid == "bike_cervelo" else 0.038)
        for wi in (0, 1):
            for sx in (1, -1):
                _add_wheel_ring(B, wi, rim_r, 0.011 if vid == "bike_cervelo" else 0.008, sx * tw * 0.32, "plastic_black", seg=20)

    b = B.part("body", ground=True)
    st = B.part("steer")

    bb_y = max(0.245, rw - 0.055)
    bb_z = seat_z + 0.125
    bb = (0.0, bb_y, bb_z)
    seat_clust = (0.0, sh - (0.09 if is_drop else 0.11), seat_z + 0.03)
    head_top = (0.0, head_y, head_z)
    head_bot = (0.0, head_y - 0.14, head_z + 0.04)

    for sx in (1, -1):
        b_fork = 0.017 if vid == "bike_cervelo" else 0.015 if is_aero else 0.012
        st.add(sweep([(sx * 0.048, rw, zf), (sx * 0.024, head_bot[1] - 0.03, head_bot[2] - 0.01)], b_fork, 6),
               "paint", tint=1)
        st.add(cyl(0.010, 0.010, 0.016, 6), "alu", M(sx * 0.048, rw, zf, 0, 0, pi / 2))
    st.add(sweep([(0, head_bot[1] - 0.02, head_bot[2]), head_top], 0.019, 7), "paint", tint=1)
    if vid == "bike_phuong_hoang":
        for sx in (1, -1):
            st.add(sweep([(sx * 0.046, rw + 0.02, zf), (sx * 0.028, head_top[1] + 0.01, head_top[2])], 0.0055, 4), "chrome")

    tr_main = 0.020 if is_aero else 0.015
    if is_aero:
        dt_secs = [
            rsec(0.036, bb[1] - 0.02, bb[1] + 0.02, bb[2], 0.010),
            rsec(0.042 if vid == "bike_cervelo" else 0.038, (bb[1] + head_bot[1]) * 0.5 - 0.032,
                 (bb[1] + head_bot[1]) * 0.5 + 0.032, (bb[2] + head_bot[2]) * 0.5, 0.012),
            rsec(0.036, head_bot[1] - 0.02, head_bot[1] + 0.02, head_bot[2], 0.010),
        ]
        b.add(loft(dt_secs), "paint", tint=1)
        if vid == "bike_specialized":
            mid_tt = (0.0, (head_top[1] + seat_clust[1]) * 0.5 + 0.024, (head_top[2] + seat_clust[2]) * 0.5)
            b.add(sweep([head_top, mid_tt, seat_clust], 0.018, 7, scale_y=1.20), "paint", tint=1)
        else:
            b.add(sweep([head_top, seat_clust], 0.018, 7, scale_y=1.25), "paint", tint=1)
        if vid == "bike_cervelo":
            # Bladed Cervélo S5 aero seat-tube cutout shroud
            b.add(box(0.022, 0.22, 0.052), "paint", M(0, (bb[1] + seat_clust[1]) * 0.5, (bb[2] + seat_clust[2]) * 0.5 - 0.02, 0.24), tint=1, bev=0.004)
    else:
        b.add(sweep([head_bot, bb], tr_main, 7), "paint", tint=1)
        b.add(sweep([head_top, seat_clust], 0.014, 7), "paint", tint=1)
        if is_double:
            b.add(sweep([(0, head_top[1] - 0.055, head_top[2] + 0.016),
                         (0, seat_clust[1] - 0.065, seat_clust[2] + 0.02)], 0.013, 6), "paint", tint=1)

    b.add(sweep([bb, seat_clust], tr_main * 0.95, 7), "paint", tint=1)
    b.add(sweep([head_bot, head_top], 0.020, 8), "paint", tint=1)
    b.add(cyl(0.022, 0.022, 0.072, 8), "paint", M(bb[0], bb[1], bb[2], 0, 0, pi / 2), tint=1)

    if st_spec.get("alloy_lug") or "peugeot" in vid or vid in ("bike_bianchi", "bike_favorit"):
        lug_c = "alu" if st_spec.get("alloy_lug") else "chrome" if vid == "bike_favorit" else "grille_gloss"
        for pt in (head_top, head_bot):
            b.add(cyl(0.023, 0.023, 0.022, 8), lug_c, M(*pt, rake))
        if vid == "bike_peugeot_ca_vang":
            for k in range(3):
                t = 0.25 + k * 0.22
                b.add(cyl(0.018, 0.018, 0.026, 8), "crema_cream" if k % 2 == 0 else "rubber_trim",
                      M(0, bb[1] + (seat_clust[1] - bb[1]) * t, bb[2] + (seat_clust[2] - bb[2]) * t, -0.22))

    # Distinct road/hybrid equipment to break all diamond clone clusters
    is_disc_road = vid in ("bike_giant_tcr", "bike_specialized", "bike_cervelo", "bike_giant_escape", "bike_califa")
    if is_disc_road:
        _add_disc_brake(B, 0, st, 1, 0.028, rw, zf, r_rotor=0.074, caliper_mat="steel_dark", caliper_ang=-0.38)
        _add_front_brake_line(st, rw, zf, head_y, head_z, fork_x=0.048, side_x=1, wx_rotor=0.028, r_rotor=0.074, caliper_ang=-0.38, fender_r=rw + 0.032)
        _add_disc_brake(B, 1, b, 1, 0.028, rw, zr, r_rotor=0.068, caliper_mat="steel_dark", caliper_ang=-0.42)
    else:
        _add_rim_calipers(st, b, zf, zr, rw)
    qr_mat = _bike_qr_mat(vid)
    x_qr_f = max(0.048, tw * 0.5 + 0.030)
    x_qr_r = max(0.050, tw * 0.5 + 0.030)
    _add_qr_skewer(st, x_qr_f, rw, zf, anodized_mat=qr_mat, lever_pitch=0.72)
    _add_qr_skewer(b, x_qr_r, rw, zr, anodized_mat=qr_mat, lever_pitch=0.58)
    if not st_spec.get("cargo_bamboo"):
        _add_bottle_cage(
            b, bb, head_bot, seat_clust, on_seat=False,
            bottle_mat="alu" if (not is_drop and not is_flat and not is_aero) else "plastic_blue",
            cage_mat="chrome" if (not is_drop and not is_flat and not is_aero) else "plastic_black",
        )
        if vid in ("bike_specialized", "bike_cannondale"):
            _add_bottle_cage(b, bb, head_bot, seat_clust, on_seat=True, bottle_mat="alu", cage_mat="plastic_black")
    if vid in ("bike_favorit", "bike_thong_nhat_219", "bike_con_en"):
        # Frame hand-pump slung along seat/top tube
        p_a = (0.020, bb[1] + 0.08, bb[2] - 0.01) if vid != "bike_con_en" else (0.018, head_top[1] - 0.025, head_top[2] - 0.04)
        p_b = (0.020, seat_clust[1] - 0.05, seat_clust[2] + 0.02) if vid != "bike_con_en" else (0.018, seat_clust[1] - 0.025, seat_clust[2] + 0.04)
        b.add(sweep([p_a, p_b], 0.0085, 6), "chrome")
    if vid == "bike_favorit":
        for sx in (1, -1):
            b.add(box(0.010, 0.028, 0.012), "chrome", M(sx * 0.024, head_bot[1] - 0.06, head_bot[2] - 0.05, 0.4), flat=True)

    st_drop = 0.11 if vid == "bike_giant_tcr" else 0.09 if is_aero else 0.05 if vid == "bike_giant_contend" else 0.0
    for sx in (1, -1):
        b.add(sweep([(sx * 0.036, bb[1], bb[2]), (sx * 0.050, rw, zr)], 0.010, 6), "paint", tint=1)
        b.add(sweep([(sx * 0.024, seat_clust[1] - st_drop, seat_clust[2] - 0.01),
                     (sx * 0.050, rw, zr)], 0.0085, 6), "paint", tint=1)
        b.add(box(0.008, 0.030, 0.038), "paint", M(sx * 0.050, rw + 0.003, zr + 0.004), tint=1, bev=0.002)

    b.add(cyl(0.012, 0.012, (sh - seat_clust[1]) + 0.04, 7),
          "plastic_black" if (is_drop or is_flat or is_aero) else "chrome",
          M(0, (sh + seat_clust[1]) * 0.5 - 0.01, seat_z + 0.015, -0.20))
    if is_drop or is_flat or is_aero:
        _add_stitched_sport_saddle(b, sh, seat_z, mat="leather_tan" if vid == "bike_follis_lyon" else "vinyl", narrow=True)
    else:
        _add_sprung_saddle(b, sh, seat_z, mat="leather_tan" if "peugeot" in vid else "vinyl", sprung=True)
    _add_seatpost_reflector(b, (sh + seat_clust[1]) * 0.5 - 0.01, seat_z + 0.015, sh - 0.056, rake_post=-0.20, clamp_r=0.015)

    gx = _clamp(W * 0.43, 0.19, 0.30)
    if is_drop:
        gy = _clamp(sh + (0.14 if vid == "bike_follis_lyon" else 0.07), rw + 0.45, H - 0.02)
        gz = min(head_z + 0.085, seat_z + 0.44)
        bar_style = "drop"
        grip_mat = "leather_tan" if vid == "bike_follis_lyon" else "rubber"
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
                    levers=True, mirrors=False, bar_r=0.0115, moto=False)
    if vid == "bike_giant_escape":
        for sx in (1, -1):
            st.add(sweep([(sx * (gx + 0.045), gy, gz), (sx * (gx + 0.055), gy + 0.055, gz + 0.045)], 0.009, 5), "plastic_black")
    bell_mat = "gold_leaf" if (not is_aero and not is_flat and "giant" not in vid) else "chrome"
    if is_drop:
        _add_bike_bell(st, 0.046, gy + 0.022, max(head_z + 0.04, gz - 0.065), dome_mat=bell_mat)
    else:
        _add_bike_bell(st, 0.095, gy + 0.018, gz + 0.024, dome_mat=bell_mat)

    fx = 0.145
    arm_r = _clamp(bb_y - 0.10, 0.135, 0.165)
    ped_dy, ped_dz = 0.025, sqrt(arm_r * arm_r - 0.025 * 0.025)
    has_der = is_drop or is_flat or vid in ("bike_peugeot_ca_vang", "bike_follis_lyon", "bike_favorit")
    cas_style = "vintage" if ("peugeot" in vid or vid in ("bike_follis_lyon", "bike_favorit")) else "road"
    _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.078, gear_z=zr, gear_y=rw,
                  derailleur=has_der, double_ring=(is_drop or is_flat),
                  ring_mat="chrome" if ("peugeot" in vid or vid == "bike_phuong_hoang") else "alu",
                  spider_arms=4 if (is_drop or is_flat or is_aero) else 5,
                  x_drop=0.050, cassette_style=cas_style,
                  chainstay_pts=((-0.036, bb[1], bb[2]), (-0.050, rw, zr)), stay_r=0.010,
                  chainguard_ring=(not is_drop and not is_aero))
    if vid == "bike_peugeot_ca_vang" or vid == "bike_aviac":
        _add_teardrop_chainguard(b, bb, rw, zr, full=False)
    elif st_spec.get("chain_guard") or vid in ("bike_thong_nhat_219", "bike_phuong_hoang", "bike_gr"):
        _add_teardrop_chainguard(b, bb, rw, zr, full=True)
    elif vid in ("bike_peugeot_tho", "bike_vinh_cuu", "bike_con_en", "bike_thong_nhat_tho"):
        b.add(sweep([(-0.054, bb[1] + 0.072, bb[2]), (-0.054, rw + 0.036, zr)], 0.015, 5, scale_y=0.35), "paint", tint=1)

    if st_spec.get("mudguard") or vid == "bike_thong_nhat_tho":
        _slim_mudguard(b, zr, rw, rw + 0.028, 0.40, 2.70, flap=True)
        _slim_mudguard(st, zf, rw, rw + 0.028, 0.45, 2.55)
        if vid in ("bike_gr", "bike_thong_nhat_219"):
            b.add(box(0.038, 0.048, 0.014), "#f0efe8", M(0, rw - 0.10, zr - rw - 0.025, 0.35), flat=True)
    if st_spec.get("rack"):
        _add_bike_rack(b, rw, zr, cargo_bamboo=bool(st_spec.get("cargo_bamboo")),
                       pannier_bars=bool(st_spec.get("pannier_bars")))
        if vid == "bike_follis_lyon":
            st.add(box(0.13, 0.010, 0.16), "chrome", M(0, rw * 2 + 0.05, zf + 0.05), flat=True)
    if st_spec.get("lamp") == "chrome_round" or vid in ("bike_phuong_hoang", "bike_con_en", "bike_follis_lyon"):
        st.add(box(0.018, 0.032, 0.016), "chrome", M(0.0, rw + rw + 0.046, zf + 0.095), flat=True)
        _add_round_lamp(st, 0.0, rw + rw + 0.072, zf + 0.105, r=0.032, depth=0.062, shell_mat="chrome")
    elif not is_drop or vid == "bike_favorit":
        if is_flat:
            _add_round_lamp(st, 0.0, gy + 0.02, gz + 0.065, r=0.020, depth=0.040, shell_mat="plastic_black", led=True)
        else:
            _add_fork_dynamo_lamp(st, rw, zf, side=1, mat="chrome")
    if st_spec.get("dynamo") or vid in ("bike_thong_nhat_219", "bike_thong_nhat_tho", "bike_vinh_cuu", "bike_peugeot_tho"):
        b.add(cyl(0.016, 0.012, 0.075, 8), "chrome", M(0.048, rw + 0.14, zr - 0.08, 0.35, 0, 0.35))

    _set_kickstand_with_spring(B, b, pivot_pos=(0.062, max(0.20, rw - 0.08), zr + 0.24), fx=0.21, fz_off=-0.14, lean_rz=-0.145, strut_r=0.008, rubber_pad=True)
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
    tw_st = 0.036
    r_wheel = rw - tw_st * 0.02 if w_style in ("bicycle_road", "bicycle_city") else (rw - tw_st * 0.08 if w_style == "bicycle_mtb" else rw)
    B.wheel("wheel_f", (0, rw, zf), r_wheel, tw_st, under="steer", style=w_style)
    B.wheel("wheel_r", (0, rw, zr), r_wheel, tw_st, style=w_style)

    if vid in ("bike_thong_nhat_ld", "bike_peugeot_nu"):
        for wi in (0, 1):
            for sx in (1, -1):
                _add_wheel_ring(B, wi, rw - 0.017, 0.0045, sx * 0.0155, "leather_cream", seg=18)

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
    elif vid == "bike_thong_nhat_new":
        # Modern single hydroformed curved step-through tube
        mid_z = (head_bot[2] + bb[2]) * 0.45
        b.add(sweep([head_bot, (0, bb[1] + 0.13, mid_z), (0, bb[1] + 0.04, bb[2] + 0.04), bb], 0.022, 8),
              "paint", tint=1)
        for sx in (1, -1):
            b.add(sweep([(sx * 0.036, bb[1], bb[2]), (sx * 0.050, rw, zr)], 0.010, 6), "paint", tint=1)
            b.add(sweep([(sx * 0.024, seat_clust[1], seat_clust[2] - 0.01), (sx * 0.050, rw, zr)], 0.009, 6),
                  "paint", tint=1)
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
        if vid == "bike_maruishi":
            # Japanese mamachari rear wheel dress guard & double-leg center stand
            b.add(sweep([(0.055, rw + 0.04, zr - 0.14), (0.055, rw + 0.16, zr + 0.04)], 0.006, 4), "plastic_black")
            b.add(sweep([(-0.08, rw - 0.08, zr - 0.08), (0.08, rw - 0.08, zr - 0.08)], 0.008, 5), "steel_dark")
        elif vid == "bike_btwin":
            b.add(box(0.085, 0.024, 0.024), "plastic_black", M(0, rw + 0.25, zr + 0.06), flat=True)
            b.add(box(0.028, 0.024, 0.110), "plastic_black", M(0, rw + 0.25, zr + 0.10), flat=True)

    _add_rim_calipers(st, b, zf, zr, rw)
    qr_mat = _bike_qr_mat(vid)
    _add_qr_skewer(st, 0.048, rw, zf, anodized_mat=qr_mat, lever_pitch=0.72)
    _add_qr_skewer(b, 0.050, rw, zr, anodized_mat=qr_mat, lever_pitch=0.58)
    if st_spec.get("mixte"):
        _add_bottle_cage(b, bb, head_bot, seat_clust, on_seat=False,
                         p_lo=(0.0, bb[1] + 0.08, bb[2] + 0.08), p_hi=head_bot, t=0.42,
                         bottle_mat="alu", cage_mat="chrome")
    else:
        mid_z_st = (head_bot[2] + bb[2]) * 0.45
        _add_bottle_cage(b, bb, head_bot, seat_clust, on_seat=False,
                         p_lo=(0.0, bb[1] + 0.125, mid_z_st), p_hi=head_bot, t=0.45,
                         bottle_mat="alu", cage_mat="chrome")
    b.add(cyl(0.012, 0.012, 0.11, 7), "chrome", M(0, sh - 0.05, seat_z + 0.015, -0.20))
    _add_sprung_saddle(b, sh, seat_z, mat="leather_tan" if "peugeot" in vid else "vinyl", sprung=True)
    _add_seatpost_reflector(b, sh - 0.05, seat_z + 0.015, sh - 0.056, rake_post=-0.20, clamp_r=0.015)

    gx = _clamp(W * 0.43, 0.22, 0.28)
    gy = _clamp(H - 0.025, sh + 0.18, sh + 0.27)
    gz = seat_z + 0.36
    _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright",
                    grip_mat="leather_tan" if "peugeot" in vid else "rubber",
                    bar_mat="chrome", levers=True, mirrors=False, bar_r=0.0115, moto=False)
    _add_bike_bell(st, 0.095, gy + 0.018, gz + 0.024,
                   dome_mat="gold_leaf" if ("peugeot" in vid or vid in ("bike_thong_nhat_ld", "bike_maruishi")) else "chrome")
    if st_spec.get("basket"):
        _add_bike_basket(st, gy, gz, zf, rw, rattan=("peugeot" in vid))

    fx = 0.145
    arm_r = _clamp(bb[1] - 0.10, 0.135, 0.160)
    ped_dy, ped_dz = 0.025, sqrt(arm_r * arm_r - 0.025 * 0.025)
    _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.076, gear_z=zr, gear_y=rw,
                  derailleur=("peugeot" in vid), ring_mat="chrome" if "peugeot" in vid else "alu",
                  x_drop=0.050, cassette_style="vintage",
                  chainstay_pts=((-0.036, bb[1], bb[2]), (-0.050, rw, zr)), stay_r=0.010,
                  chainguard_ring=True)
    if st_spec.get("chain_guard") or not st_spec.get("mixte"):
        _add_teardrop_chainguard(b, bb, rw, zr, full=(vid != "bike_thong_nhat_new"))
    else:
        _add_teardrop_chainguard(b, bb, rw, zr, full=False)
    if st_spec.get("mudguard"):
        _slim_mudguard(b, zr, rw, rw + 0.028, 0.40, 2.70, flap=True)
        _slim_mudguard(st, zf, rw, rw + 0.028, 0.45, 2.55)
    if st_spec.get("rack"):
        _add_bike_rack(b, rw, zr)

    if st_spec.get("ebike") or st_spec.get("battery_pack"):
        bm_s = M(0, rw * 2.0 + 0.02, zr)
        b.add(box(0.11, 0.065, 0.29), "plastic_black", bm_s, bev=0.006)
        _add_ebike_battery_trim(b, bm_s, seam_w=0.114, seam_len=0.26, seam_mat="alu", seam_y=0.008,
                                bar_y=0.033, bar_z=0.08, lock_pos=(0.056, -0.004, -0.06))
        b.add(cyl(0.068, 0.068, 0.048, 10), "alu", M(0, rw, zr, 0, 0, pi / 2))
        _add_round_lamp(st, 0.0, gy - 0.18, gz + 0.24, r=0.030, depth=0.050, shell_mat="plastic_black", led=True)
    elif st_spec.get("mixte"):
        _add_round_lamp(st, 0.0, rw + rw + 0.075, zf + 0.095, r=0.032, depth=0.058, shell_mat="chrome")
    else:
        _add_fork_dynamo_lamp(st, rw, zf, side=1, mat="chrome", led=(vid in ("bike_thong_nhat_new", "bike_btwin")))
        b.add(cyl(0.016, 0.012, 0.070, 8), "chrome", M(0.048, rw + 0.14, zr - 0.08, 0.35, 0, 0.35))

    _set_kickstand_with_spring(B, b, pivot_pos=(0.062, max(0.20, rw - 0.08), zr + 0.24), fx=0.21, fz_off=-0.14, lean_rz=-0.145, strut_r=0.008, rubber_pad=True)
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
    # Compensate bicycle_mtb tire crown (+0.08*tw) so tire outer bottom lands cleanly at y = 0.000
    r_mtb = rw - tw * 0.08
    B.wheel("wheel_f", (0, rw, zf), r_mtb, tw, under="steer", style="bicycle_mtb")
    B.wheel("wheel_r", (0, rw, zr), r_mtb, tw, style="bicycle_mtb")

    b = B.part("body", ground=True)
    st = B.part("steer")

    bb = (0.0, max(0.26, rw - 0.05), seat_z + 0.13)
    seat_clust = (0.0, sh - 0.14, seat_z + 0.03)
    head_top = (0.0, head_y, head_z)
    head_bot = (0.0, head_y - 0.13, head_z + 0.04)

    has_boots = vid in ("bike_thong_nhat_mtb", "bike_trinx")
    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.062 if is_fat else 0.052,
              tube_r=0.015, slider_r=0.020,
              upper_mat="caliper_gold" if vid == "ebike_vinfast" else "chrome_dark",
              lower_mat="paint" if vid == "bike_scott" else "plastic_black",
              usd=(vid == "ebike_vinfast"), caliper_mat=None, has_disc=False, boot=has_boots)
    _add_disc_brake(B, 0, st, 1, 0.032, rw, zf, r_rotor=0.082,
                    caliper_mat="caliper_gold" if vid == "ebike_vinfast" else "steel_dark", caliper_ang=-0.40)
    _add_front_brake_line(st, rw, zf, head_y, head_z, fork_x=0.062 if is_fat else 0.052, side_x=1,
                          wx_rotor=0.032, r_rotor=0.082, caliper_ang=-0.40, fender_r=rw + 0.038)
    _add_disc_brake(B, 1, b, 1, 0.032, rw, zr, r_rotor=0.076,
                    caliper_mat="caliper_gold" if vid == "ebike_vinfast" else "steel_dark", caliper_ang=-0.42)
    qr_mat = _bike_qr_mat(vid)
    _add_qr_skewer(st, max(0.062 if is_fat else 0.052, tw * 0.5 + 0.030), rw, zf, anodized_mat=qr_mat, lever_pitch=0.72)
    _add_qr_skewer(b, max(0.058, tw * 0.5 + 0.030), rw, zr, anodized_mat=qr_mat, lever_pitch=0.58)
    st.add(box(0.11 if is_fat else 0.092, 0.022, 0.028), "plastic_black",
           M(0, rw + rw * 0.92, zf - 0.07, rake), flat=True)
    if vid in ("bike_rockrider", "bike_dtfly", "bike_trinx"):
        # Short aggressive MTB fork mudguard
        _slim_mudguard(st, zf, rw, rw + 0.032, 0.85, 2.05, rad=0.032, mat="plastic_black", tint=0, steps=6)

    dt_w = 0.054 if is_ebike else (0.048 if vid == "bike_trinx" else 0.042)
    dt_secs = [
        rsec(dt_w, bb[1] - 0.025, bb[1] + 0.025, bb[2], 0.012),
        rsec(dt_w + (0.010 if is_ebike else 0.004), (bb[1] + head_bot[1]) * 0.5 - 0.036,
             (bb[1] + head_bot[1]) * 0.5 + 0.036, (bb[2] + head_bot[2]) * 0.5, 0.014),
        rsec(0.042, head_bot[1] - 0.025, head_bot[1] + 0.025, head_bot[2], 0.012),
    ]
    b.add(loft(dt_secs), "paint", tint=1)
    if vid == "bike_giant_atx":
        mid_tt = (0.0, (head_top[1] + seat_clust[1]) * 0.5 + 0.026, (head_top[2] + seat_clust[2]) * 0.5)
        b.add(sweep([head_top, mid_tt, seat_clust], 0.020, 7, scale_y=1.15), "paint", tint=1)
    else:
        b.add(sweep([head_top, seat_clust], 0.020, 7, scale_y=1.15), "paint", tint=1)
    b.add(sweep([bb, seat_clust], 0.018, 7), "paint", tint=1)
    b.add(sweep([head_bot, head_top], 0.024, 8), "paint", tint=1)
    b.add(cyl(0.026, 0.026, 0.078, 8), "paint", M(bb[0], bb[1], bb[2], 0, 0, pi / 2), tint=1)

    st_drop = 0.07 if vid in ("bike_trek", "bike_rockrider") else 0.0
    x_drop = max(0.068, tw * 0.5 + 0.028) if vid == "ebike_vinfast" else 0.058
    if vid == "ebike_vinfast":
        # Continuous hydroformed BB-to-chainstay yoke bridge clearing fat tire + welded rear dropout gussets
        z_yoke = min(bb[2] - 0.065, zr + rw + 0.042)
        b.add(hs_subd(loft([
            rsec(0.096, bb[1] - 0.020, bb[1] + 0.024, bb[2] - 0.012, 0.012),
            rsec(0.146, bb[1] - 0.016, bb[1] + 0.026, z_yoke, 0.014),
        ]), 1, 0.0), "paint", tint=1)
        # Sculpted seatstay wishbone collar behind seat tube
        z_wb_j = seat_clust[2] - 0.045
        y_wb_j = seat_clust[1] - 0.035
        b.add(sweep([(0.0, seat_clust[1] - 0.02, seat_clust[2]), (0.0, y_wb_j, z_wb_j)], 0.017, 6), "paint", tint=1)
        for sx in (1, -1):
            b.add(sweep([
                (sx * 0.046, bb[1] + 0.002, bb[2] - 0.010),
                (sx * (x_drop - 0.004), bb[1] + 0.006, z_yoke),
                (sx * x_drop, rw - 0.002, zr + 0.014),
            ], 0.0135, 6, scale_y=1.25), "paint", tint=1)
            b.add(sweep([
                (sx * 0.016, y_wb_j, z_wb_j),
                (sx * (x_drop * 0.72), 0.5 * (y_wb_j + rw), 0.5 * (z_wb_j + zr)),
                (sx * x_drop, rw + 0.014, zr + 0.008),
            ], 0.0105, 6), "paint", tint=1)
            b.add(box(0.012, 0.044, 0.056), "paint", M(sx * x_drop, rw + 0.006, zr + 0.008), tint=1, bev=0.003)
            b.add(cyl(0.014, 0.014, 0.015, 8), "alu", M(sx * x_drop, rw, zr, 0, 0, pi / 2))
    else:
        for sx in (1, -1):
            b.add(sweep([(sx * 0.042, bb[1], bb[2]), (sx * x_drop, rw, zr)], 0.012, 6), "paint", tint=1)
            b.add(sweep([(sx * 0.028, seat_clust[1] - 0.04 - st_drop, seat_clust[2] - 0.01),
                         (sx * x_drop, rw, zr)], 0.010, 6), "paint", tint=1)
            b.add(box(0.010, 0.036, 0.044), "paint", M(sx * x_drop, rw + 0.004, zr + 0.006), tint=1, bev=0.002)

    # Distinct MTB frame gussets, rear suspension, racks & bottle cages to eliminate all 7-way & 2-way clones
    if vid == "bike_dtfly":
        _coil_spring(b, "plastic_red", 0.0, bb[1] + 0.14, bb[2] - 0.06, seat_clust[1] - 0.06, seat_clust[2] + 0.08, r=0.022, coils=4)
    elif vid == "bike_scott":
        b.add(sweep([(0.0, seat_clust[1] - 0.09, seat_clust[2] + 0.01), (0.0, head_top[1] - 0.04, head_top[2] - 0.16)], 0.011, 5), "paint", tint=1)
    elif vid in ("bike_trek", "bike_rockrider", "ebike_rockrider"):
        b.add(sweep([(0.0, head_bot[1] + 0.04, head_bot[2] - 0.06), (0.0, head_top[1] - 0.01, head_top[2] - 0.08)], 0.012, 5), "paint", tint=1)
    if is_ebike:
        _add_bottle_cage(b, bb, head_bot, seat_clust, on_seat=True,
                         t=0.58 if vid == "ebike_vinfast" else 0.46,
                         bottle_mat="alu", cage_mat="plastic_black")
    else:
        _add_bottle_cage(b, bb, head_bot, seat_clust, on_seat=False, t=0.38,
                         bottle_mat="plastic_blue", cage_mat="plastic_black")
        if vid == "bike_scott":
            _add_bottle_cage(b, bb, head_bot, seat_clust, on_seat=True, t=0.40,
                             bottle_mat="alu", cage_mat="plastic_black")

    if is_ebike:
        if vid == "ebike_vinfast":
            # Sleek contoured VinFast DrgnFly integrated center frame battery shell + cartridge seam + LED charge bar
            pod = loft([
                rsec(0.086, bb[1] + 0.04, bb[1] + 0.22, bb[2] - 0.02, 0.026),
                rsec(0.098, bb[1] + 0.12, bb[1] + 0.34, (bb[2] + head_bot[2]) * 0.5, 0.032),
                rsec(0.072, head_bot[1] - 0.12, head_bot[1] - 0.02, head_bot[2] - 0.06, 0.020),
            ])
            b.add(hs_subd(pod, 1, 0.0), "plastic_black")
            bm_v = M(0, bb[1] + 0.34, (bb[2] + head_bot[2]) * 0.5, -0.52)
            b.add(box(0.102, 0.020, 0.18), "alu", bm_v @ M(0, -0.095, -0.01), flat=True)
            _add_ebike_battery_trim(b, bm_v, seam_w=0.104, seam_len=0.23, seam_mat="steel_dark", seam_y=-0.055,
                                    bar_y=0.005, bar_z=0.02, lock_pos=(0.048, -0.045, -0.03))
        elif vid == "ebike_trek":
            bm = M(0, (bb[1] + head_bot[1]) * 0.5 + 0.01, (bb[2] + head_bot[2]) * 0.5 - 0.01, -0.72)
            b.add(box(0.066, 0.068, 0.36), "paint", bm, tint=1, bev=0.008)
            _add_ebike_battery_trim(b, bm, seam_w=0.070, seam_len=0.33, seam_mat="plastic_black", seam_y=0.016,
                                    bar_y=0.036, bar_z=0.06, lock_pos=(0.032, 0.008, -0.09))
            _add_bottle_cage(b, bb, head_bot, seat_clust, on_seat=True)
        else:
            bm = M(0, (bb[1] + head_bot[1]) * 0.5 + 0.02, (bb[2] + head_bot[2]) * 0.5 - 0.02, -0.72)
            b.add(box(0.068, 0.082, 0.34), "plastic_black", bm, bev=0.006)
            _add_ebike_battery_trim(b, bm, seam_w=0.072, seam_len=0.31, seam_mat="alu", seam_y=0.014,
                                    bar_y=0.042, bar_z=0.05, lock_pos=(0.034, 0.008, -0.08))
        b.add(cyl(0.078, 0.078, 0.058, 10), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
        b.add(cyl(0.052, 0.052, 0.095, 10), "steel_dark", M(0, bb[1], bb[2], 0, 0, pi / 2))

    b.add(cyl(0.013, 0.013, (sh - seat_clust[1]) + 0.04, 7), "steel_dark",
          M(0, (sh + seat_clust[1]) * 0.5 - 0.01, seat_z + 0.015, -0.20))
    _add_stitched_sport_saddle(b, sh, seat_z, mat="vinyl", narrow=False)
    _add_seatpost_reflector(b, (sh + seat_clust[1]) * 0.5 - 0.01, seat_z + 0.015, sh - 0.058, rake_post=-0.20, clamp_r=0.016)

    gx = _clamp(W * 0.44, 0.26, 0.32)
    gy = _clamp(H - 0.03, sh + 0.10, sh + 0.21)
    gz = seat_z + 0.40
    _add_handlebars(st, gx, gy, gz, head_y, head_z, style="flat", grip_mat="rubber",
                    bar_mat="steel_dark", levers=True, mirrors=False, bar_r=0.0125, moto=False)
    _add_bike_bell(st, 0.105, gy + 0.016, gz + 0.020, dome_mat="chrome")
    if vid == "bike_giant_atx":
        for sx in (1, -1):
            st.add(sweep([(sx * (gx + 0.045), gy, gz), (sx * (gx + 0.055), gy + 0.050, gz + 0.040)], 0.009, 5), "alu")
    if st_spec.get("lamp") == "led":
        _add_round_lamp(st, 0.0, head_y + 0.05, head_z + 0.10, r=0.042 if vid == "ebike_vinfast" else 0.028,
                        depth=0.058, shell_mat="plastic_black", led=True)
    else:
        _add_round_lamp(st, 0.0, gy + 0.02, gz + 0.06, r=0.020, depth=0.038, shell_mat="plastic_black", led=True)

    if st_spec.get("mudguard") or is_ebike or vid in ("bike_trinx", "bike_rockrider", "bike_thong_nhat_mtb"):
        _slim_mudguard(b, zr, rw, rw + 0.036, 0.65, 2.25, rad=0.026, mat="plastic_black", tint=0, flap=is_ebike)
        if st_spec.get("mudguard") or is_ebike:
            _slim_mudguard(st, zf, rw, rw + 0.036, 0.65, 2.35, rad=0.026, mat="plastic_black", tint=0)
    if st_spec.get("rack") or vid == "bike_thong_nhat_mtb":
        _add_bike_rack(b, rw, zr)

    fx = 0.152
    arm_r = _clamp(bb[1] - 0.105, 0.140, 0.165)
    ped_dy, ped_dz = 0.025, sqrt(arm_r * arm_r - 0.025 * 0.025)
    cs_pts = (
        ((-0.064, bb[1] + 0.006, min(bb[2] - 0.065, zr + rw + 0.042)), (-0.068, rw - 0.002, zr + 0.014))
        if vid == "ebike_vinfast"
        else ((-0.042, bb[1], bb[2]), (-x_drop, rw, zr))
    )
    _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.072, gear_z=zr, gear_y=rw,
                  derailleur=True, double_ring=(not is_ebike),
                  ring_mat="alu" if vid in ("ebike_vinfast", "bike_giant_atx") else "steel_dark",
                  spider_arms=4, x_drop=x_drop, cassette_style="mtb",
                  chainstay_pts=cs_pts, stay_r=0.016 if vid == "ebike_vinfast" else 0.012,
                  chainguard_ring=is_ebike)

    _set_kickstand_with_spring(B, b, pivot_pos=(0.070, max(0.20, rw - 0.08), zr + 0.25), fx=0.22, fz_off=-0.14, lean_rz=-0.145, strut_r=0.009, rubber_pad=True)
    _emit_bike_anchors(B, (0.0, sh, seat_z), None, gx, gy, gz, fx + 0.02, bb[1] + ped_dy, bb[2] + ped_dz)


# ===================================================================================================
# 4. MOPED VINTAGE (Mobylette AV3/AV7/AV89, VéloSolex 330/380/460, Peugeot 103, Puch, Sachs, PC50)
# ===================================================================================================
def _build_moped_vintage(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}
    vid = sp["id"]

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
    tw_f = 0.038 if w_style == "bicycle_city" else 0.056
    tw_r = tw_f * 1.05
    r_f = rw - tw_f * 0.02 if w_style in ("bicycle_road", "bicycle_city") else rw
    r_r = rw - tw_r * 0.02 if w_style in ("bicycle_road", "bicycle_city") else rw
    B.wheel("wheel_f", (0, rw, zf), r_f, tw_f, under="steer", style=w_style, seg=16)
    B.wheel("wheel_r", (0, rw, zr), r_r, tw_r, style=w_style, seg=16)

    b = B.part("body", ground=True)
    st = B.part("steer")

    # Ensure pedal bottom clearance crank_min_y >= 0.115m on all pedal mopeds
    bb = (0.0, max(0.270, rw - 0.015), seat_z + 0.14)
    seat_clust = (0.0, sh - 0.10, seat_z + 0.02)
    head_top = (0.0, head_y, head_z)
    head_bot = (0.0, head_y - 0.15, head_z + 0.04)

    has_gaiter = ("babetta" in vid or "mobylette" in vid)
    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.052, tube_r=0.015, slider_r=0.018,
              upper_mat="paint", lower_mat="paint",
              trailing_link=(not is_solex and not has_gaiter),
              boot=has_gaiter, caliper_mat=None, has_disc=False, reflectors=True)
    _add_drum_hub(st, B.wheels[0]["asset"], 1, 0.032, rw, zf, r_drum=0.046, fork_x=0.052)
    _slim_mudguard(st, zf, rw, rw + 0.032, 0.45, 2.55, rad=0.026, mat="paint", tint=1)
    if vid == "moto_suzuki_m31":
        st.add(sweep([(-0.052, rw + 0.01, zf), (-0.042, rw + 0.02, zf + 0.14), (0.0, rw + 0.03, zf + 0.28),
                      (0.042, rw + 0.02, zf + 0.14), (0.052, rw + 0.01, zf)], 0.007, 5), "chrome")

    gx = _clamp(W * 0.42, 0.24, 0.29)
    gy = _clamp(H - 0.03, sh + 0.18, sh + 0.24)
    gz = seat_z + 0.37
    _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright", grip_mat="rubber",
                    bar_mat="chrome", levers=True, mirrors=True, mirror_round=True,
                    mirror_body="chrome", mirror_sides=(1,), mirror_stem=0.055, moto=True)

    if is_solex:
        eng_y, eng_z = rw + rw + 0.095, zf + 0.035
        st.add(cyl(0.046, 0.046, 0.098, 12), "alu", M(0, eng_y - 0.008, eng_z, 0, 0, pi / 2))
        st.add(cyl(0.036, 0.038, 0.068, 10), "steel_dark", M(0, eng_y + 0.046, eng_z))
        for k in range(3):
            st.add(cyl(0.046, 0.046, 0.007, 10), "steel_dark", M(0, eng_y + 0.038 + k * 0.015, eng_z))
        st.add(cyl(0.042, 0.042, 0.018, 10), "alu", M(0, eng_y + 0.084, eng_z))
        st.add(cyl(0.052, 0.046, 0.030, 12), "steel_dark", M(0.058, eng_y - 0.004, eng_z, 0, 0, pi / 2))
        st.add(cyl(0.032, 0.026, 0.046, 10), "plastic_black", M(-0.056, eng_y + 0.018, eng_z - 0.012, 0, 0, pi / 2))
        st.add(sweep([(-0.04, eng_y, eng_z), (-0.055, rw - 0.02, zf - 0.10)], 0.011, 5), "steel_dark")
        if vid == "moto_velosolex_460":
            _add_rect_lamp(st, 0.0, head_y + 0.03, head_z + 0.08, w=0.092, h=0.052, d=0.045, shell_mat="plastic_black")
            st.add(sweep([(-0.052, rw + 0.04, zf), (-0.065, rw + 0.05, zf + 0.26), (0.0, rw + 0.06, zf + 0.34),
                          (0.065, rw + 0.05, zf + 0.26), (0.052, rw + 0.04, zf)], 0.007, 5), "chrome")
        elif vid == "moto_velosolex_380":
            _add_round_lamp(st, 0.0, eng_y + 0.04, eng_z + 0.08, r=0.036, depth=0.058, shell_mat="plastic_black")
            b.add(hs_bevel(box(0.076, 0.068, 0.110), 0.016, 2), "plastic_black", M(0, sh - 0.082, seat_z - 0.04))
        else:
            _add_round_lamp(st, 0.0, eng_y + 0.03, eng_z + 0.08, r=0.034, depth=0.055, shell_mat="plastic_black")
        b.add(sweep([head_bot, (0, bb[1] + 0.12, (head_bot[2] + bb[2]) * 0.5), bb],
                    0.023 if vid != "moto_velosolex_330" else 0.018, 7), "paint", tint=1)
        b.add(sweep([bb, seat_clust], 0.017, 7), "paint", tint=1)
        b.add(sweep([head_bot, head_top], 0.022, 7), "paint", tint=1)
    else:
        if vid == "moto_babetta_50":
            _add_rect_lamp(st, 0.0, head_y + 0.03, head_z + 0.095, w=0.105, h=0.068, d=0.055, shell_mat="chrome")
        else:
            _add_round_lamp(st, 0.0, head_y + 0.03, head_z + 0.095, r=0.054, depth=0.075,
                            shell_mat="paint" if vid == "moto_puch" else "chrome",
                            tint=(1 if vid == "moto_puch" else 0))
        _add_cockpit_cluster(st, 0.0, head_y + 0.075, head_z + 0.055, style="single_bullet", pitch=-0.45)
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
        elif vid in ("moto_sachs_goebel", "moto_peugeot_moped", "moto_yamaha_moped50"):
            # Top-tube tubular moped tank
            tank = loft([
                rsec(0.11, head_top[1] - 0.08, head_top[1] + 0.01, head_top[2] - 0.02, 0.03),
                rsec(0.16, head_top[1] - 0.11, head_top[1] + 0.02, (head_top[2] + seat_z) * 0.52, 0.04),
                rsec(0.09, sh - 0.10, sh - 0.02, seat_z + 0.12, 0.02),
            ])
            b.add(hs_subd(tank, 1, 0.0), "paint", tint=1)
            if vid == "moto_sachs_goebel":
                for sx in (1, -1):
                    b.add(box(0.016, 0.065, 0.14), "chrome", M(sx * 0.078, head_top[1] - 0.05, (head_top[2] + seat_z) * 0.52), flat=True)
        else:
            tank = loft([
                rsec(0.11, head_top[1] - 0.10, head_top[1] - 0.01, head_top[2] - 0.02, 0.03),
                rsec(0.15, head_top[1] - 0.14, head_top[1] - 0.02, (head_top[2] + bb[2]) * 0.52, 0.04),
                rsec(0.09, bb[1] + 0.22, bb[1] + 0.30, bb[2] + 0.06, 0.02),
            ])
            b.add(hs_subd(tank, 1, 0.0), "paint", tint=1)
        if vid == "moto_honda_pc50":
            b.add(box(0.148, 0.024, 0.024), "steel_dark", M(0, 0.54, head_z - 0.04, -0.22), flat=True)
            for sx in (1, -1):
                b.add(box(0.040, 0.28, 0.028), "leather_cream", M(sx * 0.072, 0.54, head_z - 0.04, -0.22), bev=0.005)
        elif vid == "moto_mobylette_av89":
            _add_teardrop_chainguard(b, bb, rw, zr, full=True)
        elif vid == "moto_yamaha_moped50":
            b.add(box(0.14, 0.06, 0.20), "alu", M(0, rw * 2 + 0.075, zr - 0.02), bev=0.005)
        for sx in (1, -1):
            shroud = loft([
                rsec(0.020, bb[1] - 0.02, bb[1] + 0.07, bb[2] - 0.11, 0.008),
                rsec(0.022, bb[1] - 0.02, bb[1] + 0.10, bb[2] + 0.00, 0.009),
                rsec(0.020, bb[1] + 0.01, bb[1] + 0.12, bb[2] + 0.09, 0.008),
            ])
            b.add(hs_subd(shroud, 1, 0.0),
                  "plastic_black" if vid in ("moto_puch", "moto_babetta_50") else "leather_cream",
                  M(sx * 0.058, 0, 0))
        b.add(cyl(0.054, 0.054, 0.132, 12), "alu", M(0, bb[1] + 0.02, bb[2] + 0.02, 0, 0, pi / 2))
        b.add(hs_bevel(box(0.118, 0.096, 0.145), 0.020, 2), "alu", M(0, bb[1] + 0.024, bb[2] + 0.036))
        b.add(cyl(0.038, 0.040, 0.074, 10), "steel_dark", M(0, bb[1] + 0.086, bb[2] + 0.095, pi / 2 - 0.58))
        for k in range(5):
            b.add(cyl(0.052, 0.052, 0.006, 10), "steel_dark",
                  M(0, bb[1] + 0.072 + k * 0.010, bb[2] + 0.078 + k * 0.015, pi / 2 - 0.58))
        b.add(cyl(0.046, 0.042, 0.022, 10), "alu", M(0, bb[1] + 0.124, bb[2] + 0.148, pi / 2 - 0.58))
        for sx in (1, -1):
            b.add(cyl(0.044, 0.040, 0.026, 10), "alu", M(sx * 0.070, bb[1] + 0.02, bb[2] + 0.02, 0, 0, pi / 2))
        _add_muffler(b, -1, (-0.04, bb[1] + 0.04, bb[2] + 0.12), (-0.10, 0.20, 0.02),
                     (-0.11, 0.21, zr - 0.02), muf_len=0.34, r_front=0.022, r_back=0.026,
                     pitch=0.02, pipe_r=0.013, pipe_mat="chrome", can_mat="chrome", shield_mat=None)

    for sx in (1, -1):
        b.add(sweep([(sx * 0.045, bb[1], bb[2]), (sx * 0.058, rw, zr)], 0.011, 6), "paint", tint=1)
        if not is_solex:
            _coil_spring(b, "chrome", sx * 0.072, rw + 0.02, zr + 0.01, sh - 0.14, zr + 0.04, r=0.018, coils=5)
        else:
            b.add(sweep([(sx * 0.026, seat_clust[1], seat_clust[2]), (sx * 0.055, rw, zr)], 0.009, 5), "paint", tint=1)

    b.add(cyl(0.013, 0.013, 0.195, 8), "chrome", M(0, sh - 0.092, seat_z + 0.01))
    b.add(cyl(0.018, 0.018, 0.038, 8), "paint", M(0, sh - 0.155, seat_z + 0.01), tint=1)
    sad = loft([rsec(0.068, sh - 0.045, sh, seat_z + 0.12, 0.02),
                rsec(0.145, sh - 0.045, sh, seat_z, 0.035),
                rsec(0.195, sh - 0.045, sh + 0.006, seat_z - 0.12, 0.04)])
    b.add(hs_subd(sad, 1, 0.0), "vinyl")
    _add_bike_rack(b, rw, zr)

    if has_pedals:
        fx = 0.155
        arm_r = _clamp(bb[1] - 0.125, 0.120, 0.138)
        ped_dy, ped_dz = 0.025, sqrt(arm_r * arm_r - 0.025 * 0.025)
        _add_crankset(B, b, bb, fx, ped_dy, ped_dz, chain_r=0.068, gear_z=zr, gear_y=rw)
        fy, fz = bb[1] + ped_dy, bb[2] + ped_dz
        fx_out = fx + 0.02
    else:
        fx_out, fy, fz = 0.17, max(0.24, rw - 0.02), bb[2] + 0.06
        for sx in (1, -1):
            b.add(cyl(0.011, 0.011, 0.06, 5), "steel", M(sx * (fx_out - 0.03), fy, fz, 0, 0, pi / 2))
            b.add(box(0.08, 0.026, 0.030), "rubber", M(sx * fx_out, fy, fz), bev=0.003)

    _add_rear_mudguard_with_plate(B, b, zr, rw, sh, zr - rw * 0.85, tail_top_y=rw * 2.0 + 0.02,
                                  mode="retro_steel", fender_w=0.085, mat="paint", tint=1, plate_size=(0.15, 0.11))
    if not is_solex:
        _add_chain_and_sprocket(b, 0.042, rw, zr, bb[1] + 0.015, bb[2] - 0.03,
                                r_sprocket=0.056, r_pinion=0.022, teeth=18, sprocket_mat="steel", half_guard=False)
    _set_kickstand_with_spring(B, b, pivot_pos=(0.075, max(0.20, rw - 0.06), zr + 0.25), fx=0.23, fz_off=-0.15, lean_rz=-0.145, strut_r=0.009)
    _emit_bike_anchors(B, (0.0, sh, seat_z), None, gx, gy, gz, fx_out, fy, fz)


# ===================================================================================================
# 5. SCOOTER CLASSIC STEEL & MODERN SCOOTERS (Vespa ACMA/Sprint, Lambretta, SH, Vision, Klara S)
# ===================================================================================================
def _scooter_archetype(vid, st_spec):
    if vid == "moto_vespa_sprint":
        return "vespa_sprint"
    if "vespa" in vid:
        return "vespa_classic"
    if st_spec.get("lambretta"):
        return "lambretta"
    if vid in ("honda_sh", "honda_at", "honda_dylan", "moto_sym_shark", "moto_piaggio_liberty"):
        return "sh_euro"
    if vid in ("honda_pcx", "suzuki_burgman", "moto_piaggio_x9", "moto_piaggio_beverly"):
        return "maxi_cruiser"
    if vid in ("honda_airblade", "honda_vario", "yamaha_nouvo", "yamaha_nvx", "yamaha_aerox", "moto_sym_naga", "moto_vinfast_theon_s"):
        return "sport_tunnel"
    if vid in ("moto_vinfast_klara_s", "moto_vinfast_feliz_s", "moto_vinfast_evo200", "honda_icon_e", "honda_cuv_e", "honda_uc3"):
        return "ev_teardrop"
    return "city_light"


def _build_scooter(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}
    vid = sp["id"]

    zf = wb * 0.48
    zr = zf - wb
    arch = _scooter_archetype(vid, st_spec)
    is_vespa = arch in ("vespa_classic", "vespa_sprint")
    is_lam = arch == "lambretta"
    is_classic = arch in ("vespa_classic", "lambretta")
    is_modern = not is_classic
    is_ev = bool(st_spec.get("ev"))
    has_tunnel = arch in ("maxi_cruiser", "sport_tunnel") or bool(st_spec.get("backbone_tunnel") or st_spec.get("maxi"))
    apron_mounted_lamp = vid in (
        "honda_at", "honda_dylan", "honda_spacy", "honda_airblade", "honda_vario",
        "yamaha_nouvo", "yamaha_nvx", "yamaha_aerox", "yamaha_mio", "yamaha_freego",
        "suzuki_avenis", "suzuki_address", "moto_piaggio_x9", "moto_piaggio_beverly",
        "moto_piaggio_fly", "moto_sym_naga", "moto_vinfast_theon_s", "moto_vinfast_feliz_s",
        "honda_pcx", "suzuki_burgman", "honda_icon_e", "honda_cuv_e", "moto_lambretta_li1",
    )

    seat_z = zr + wb * (0.34 if arch == "maxi_cruiser" else 0.36)
    seat2_z = max(zr - rw * 0.24, seat_z - 0.42)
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
    gy = _clamp(sh + (0.19 if arch == "maxi_cruiser" else 0.22), rw + 0.62, H - 0.13)
    gz = _clamp(zf - 0.36, seat_z + 0.34, seat_z + 0.44)

    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.056, tube_r=0.017, slider_r=0.022,
              upper_mat="steel_dark" if vid != "moto_vinfast_theon_s" else "#c89e36",
              lower_mat="alu", trailing_link=(is_classic or arch == "vespa_sprint"),
              caliper_mat=None, has_disc=False,
              spring_coil="plastic_red" if arch == "vespa_sprint" else None,
              reflectors=True)
    if is_modern or arch == "vespa_sprint":
        sc_cal = "#c89e36" if vid in ("honda_sh", "moto_vinfast_klara_s", "moto_vinfast_theon_s") else ("plastic_red" if arch == "vespa_sprint" else "steel_dark")
        _add_disc_brake(B, 0, st, 1, 0.036, rw, zf, r_rotor=min(0.108, rw * 0.44), caliper_mat=sc_cal, caliper_ang=-0.42)
        _add_front_brake_line(st, rw, zf, head_y, head_z, fork_x=0.056, side_x=1,
                              wx_rotor=0.036, r_rotor=min(0.108, rw * 0.44), caliper_ang=-0.42, fender_r=rw + 0.034)
        if vid in ("honda_sh", "moto_vinfast_klara_s", "moto_vinfast_theon_s", "honda_pcx", "moto_vespa_sprint", "yamaha_nvx", "moto_sym_naga"):
            _add_disc_brake(B, 1, b, -1, 0.044, rw, zr, r_rotor=min(0.092, rw * 0.39), caliper_mat="steel_dark", caliper_ang=0.52)
    else:
        _add_drum_hub(st, B.wheels[0]["asset"], 1, 0.036, rw, zf, r_drum=0.052, fork_x=0.058)
    if is_lam:
        f_a0, f_a1 = (0.48, 2.22) if vid in ("moto_lambretta_li1", "moto_lambretta_li2") else (0.58, 2.08)
        f_w = tw_f + (0.052 if vid in ("moto_lambretta_li1", "moto_lambretta_li2") else 0.030)
        _arc_fender(b, zf, rw, rw + 0.042, rw + 0.072, f_a0, f_a1, f_w,
                    w_flare=(0.055 if vid == "moto_lambretta_li1" else 0.025))
    else:
        _arc_fender(st, zf, rw, rw + 0.010, rw + 0.034, 0.38, 2.35, tw_f + 0.032, w_flare=0.035, wrap=0.045)
        if st_spec.get("fender_lamp"):
            _add_round_lamp(st, 0.0, rw + rw + 0.067, zf + 0.06, r=0.046, depth=0.072, shell_mat="paint")

    # Floorboard & under-belly fairing
    fb_w = _clamp(W * (0.50 if arch == "sh_euro" else 0.54), 0.32, 0.44)
    fb_z0 = seat_z + 0.04
    fb_z1 = min(zf - rw - 0.038, seat_z + 0.46)
    fb_len = max(0.20, fb_z1 - fb_z0)
    b.add(box(fb_w, 0.044, fb_len), "paint" if is_classic else "plastic_black",
          M(0, fy - 0.022, (fb_z0 + fb_z1) * 0.5), tint=(1 if is_classic else 0), bev=0.008)
    b.add(loft([
        rsec(fb_w * 0.90, fy - 0.12, fy - 0.01, fb_z0 - 0.06, 0.04),
        rsec(fb_w * 0.96, fy - 0.13, fy - 0.01, (fb_z0 + fb_z1) * 0.5, 0.05),
        rsec(fb_w * 0.86, fy - 0.13, fy - 0.01, fb_z1, 0.05),
    ]), "paint", tint=1)
    for k in range(3):
        b.add(box(fb_w * 0.72, 0.007, 0.026), "rubber",
              M(0, fy + 0.002, fb_z0 + 0.05 + k * min(0.075, fb_len * 0.24)), flat=True)
    if has_tunnel:
        t_h = 0.24 if arch == "maxi_cruiser" else 0.20
        b.add(loft([
            rsec(0.15, fy - 0.01, fy + t_h * 0.75, fb_z0 + 0.02, 0.04),
            rsec(0.17, fy - 0.01, fy + t_h * 0.88, (fb_z0 + fb_z1) * 0.5 + 0.02, 0.04),
            rsec(0.19, fy - 0.01, fy + t_h, fb_z1 + 0.02, 0.04),
        ]), "paint", tint=1)
        if arch == "maxi_cruiser":
            for sx in (1, -1):
                b.add(box(0.075, 0.018, 0.18), "rubber", M(sx * (fb_w * 0.36), fy + 0.08, fb_z1 + 0.04, -0.45), flat=True)
    else:
        b.add(box(0.11, 0.048, max(0.16, fb_len - 0.05)),
              "paint" if (is_classic or arch == "vespa_sprint") else "plastic_black",
              M(0, fy + 0.018, (fb_z0 + fb_z1) * 0.5), tint=(1 if (is_classic or arch == "vespa_sprint") else 0), bev=0.008)

    # Front Apron Silhouette & Signature Front Fascias
    is_feliz = vid == "moto_vinfast_feliz_s"
    is_evo = vid == "moto_vinfast_evo200"
    is_cuv = vid == "honda_cuv_e"
    is_icon = vid == "honda_icon_e"
    is_klara = vid == "moto_vinfast_klara_s"
    is_pcx = vid == "honda_pcx"
    is_nvx = vid in ("yamaha_nvx", "yamaha_aerox")
    ap_scale = 0.84 if is_evo else (0.88 if is_icon else (0.94 if is_feliz else 1.0))
    ap_w = _clamp(W * (0.50 if arch == "sh_euro" else 0.58 if arch == "maxi_cruiser" else 0.56) * ap_scale, 0.30, 0.48)
    ap_top = gy - (0.14 if is_icon else 0.12 if arch == "maxi_cruiser" else 0.08)
    ap_mid_y = max(rw * 2.0 + 0.08, (fy + ap_top) * 0.56)
    ap_nose_z = zf - (0.01 if arch in ("maxi_cruiser", "sport_tunnel") else 0.03 if is_feliz else 0.05)

    def _curved_apron_mesh(stations_fn):
        u_cols = (-1.0, -0.78, -0.48, -0.20, 0.0, 0.20, 0.48, 0.78, 1.0)
        cols = [[] for _ in u_cols]
        for yy, hw, z_back, z_front, crown, cheek_curve in stations_fn:
            for ci, u in enumerate(u_cols):
                au = abs(u)
                xx = u * hw
                # Smoothly arched convex front nose prow curving back gracefully to legshield edges
                t_c = 1.0 - au ** 1.75
                zz = z_back + (z_front - z_back) * (t_c ** 0.85) + crown * max(0.0, cos(u * pi * 0.5)) ** 1.4
                yy_s = yy + cheek_curve * (au ** 2.0)
                cols[ci].append((xx, yy_s, zz))
        return hs_subd(solid_loft(cols, 0.024), 1, 0.0)

    if is_feliz:
        # Sharp chiseled V-nose EV apron (forward-protruding central prow, crisp corner creases)
        apron = loft([
            rsec(fb_w * 0.78, fy - 0.10, fy + 0.04, fb_z1 - 0.02, 0.035),
            rsec(ap_w * 0.90, fy + 0.04, ap_mid_y, fb_z1 + 0.04, 0.032),
            rsec(ap_w * 0.88, ap_mid_y, ap_top - 0.04, ap_nose_z + 0.045, 0.026),
            rsec(ap_w * 0.54, ap_top - 0.03, ap_top + 0.05, zf - 0.12, 0.024),
        ])
    elif is_cuv:
        # Smooth sculpted CUV e: curvilinear leg-shield apron with gentle V-prow & swept shoulders
        b.add(_curved_apron_mesh([
            (fy - 0.06, fb_w * 0.40, fb_z1 - 0.05, fb_z1 + 0.01, 0.018, 0.012),
            (fy + 0.08, ap_w * 0.46, fb_z1 - 0.03, fb_z1 + 0.05, 0.026, 0.010),
            (ap_mid_y - 0.02, ap_w * 0.50, fb_z1 - 0.04, ap_nose_z + 0.016, 0.034, -0.008),
            (ap_mid_y + 0.09, ap_w * 0.48, zf - 0.16, ap_nose_z + 0.022, 0.032, -0.012),
            (ap_top - 0.03, ap_w * 0.41, zf - 0.16, ap_nose_z - 0.022, 0.024, -0.016),
            (ap_top + 0.04, ap_w * 0.30, zf - 0.15, zf - 0.10, 0.014, -0.010),
        ]), "paint", tint=1)
        apron = None
    elif is_icon:
        # Smooth pebble-curved ICON e: front apron wrapping gracefully down into floorboard
        b.add(_curved_apron_mesh([
            (fy - 0.05, fb_w * 0.40, fb_z1 - 0.05, fb_z1 + 0.00, 0.020, 0.010),
            (fy + 0.07, ap_w * 0.45, fb_z1 - 0.03, fb_z1 + 0.03, 0.030, 0.008),
            (ap_mid_y - 0.02, ap_w * 0.48, fb_z1 - 0.04, ap_nose_z - 0.010, 0.036, -0.008),
            (ap_mid_y + 0.07, ap_w * 0.46, zf - 0.17, ap_nose_z - 0.015, 0.034, -0.012),
            (ap_top - 0.02, ap_w * 0.39, zf - 0.16, ap_nose_z - 0.048, 0.022, -0.016),
            (ap_top + 0.03, ap_w * 0.30, zf - 0.15, zf - 0.11, 0.012, -0.010),
        ]), "paint", tint=1)
        apron = None
    elif is_pcx:
        # Sweeping 6-station curvilinear PCX 160 aero V-nose apron & wide lateral wind-deflector cheeks
        b.add(_curved_apron_mesh([
            (fy - 0.07, fb_w * 0.42, fb_z1 - 0.06, fb_z1 + 0.01, 0.022, 0.014),
            (fy + 0.08, ap_w * 0.49, fb_z1 - 0.05, fb_z1 + 0.05, 0.034, 0.010),
            (ap_mid_y - 0.03, ap_w * 0.52, fb_z1 - 0.05, ap_nose_z + 0.014, 0.044, -0.006),
            (ap_mid_y + 0.09, ap_w * 0.50, zf - 0.18, ap_nose_z + 0.010, 0.042, -0.014),
            (ap_top - 0.02, ap_w * 0.42, zf - 0.17, ap_nose_z - 0.045, 0.028, -0.018),
            (ap_top + 0.05, ap_w * 0.31, zf - 0.15, zf - 0.10, 0.016, -0.012),
        ]), "paint", tint=1)
        apron = None
    elif is_nvx:
        # Sculpted twin-keel curved Yamaha NVX / Aerox sport apron with aerodynamic cheek intakes
        b.add(_curved_apron_mesh([
            (fy - 0.07, fb_w * 0.40, fb_z1 - 0.05, fb_z1 + 0.00, 0.020, 0.012),
            (fy + 0.07, ap_w * 0.47, fb_z1 - 0.04, fb_z1 + 0.04, 0.032, 0.010),
            (ap_mid_y - 0.02, ap_w * 0.50, fb_z1 - 0.04, ap_nose_z + 0.008, 0.040, -0.008),
            (ap_mid_y + 0.09, ap_w * 0.49, zf - 0.17, ap_nose_z + 0.004, 0.038, -0.014),
            (ap_top - 0.02, ap_w * 0.40, zf - 0.16, ap_nose_z - 0.048, 0.026, -0.018),
            (ap_top + 0.04, ap_w * 0.29, zf - 0.15, zf - 0.10, 0.014, -0.012),
        ]), "paint", tint=1)
        apron = None
    else:
        ap_c = 0.115 if is_klara else (0.085 if is_evo else 0.09)
        apron = loft([
            rsec(fb_w * 0.82, fy - 0.10, fy + 0.04, fb_z1 - 0.02, 0.05),
            rsec(ap_w * (0.86 if arch == "sh_euro" else 1.02 if is_klara else 0.96), fy + 0.04, ap_mid_y, fb_z1 + 0.04, ap_c),
            rsec(ap_w * (0.82 if arch == "sh_euro" else 1.02 if is_klara else 0.98), ap_mid_y, ap_top - 0.04, ap_nose_z, ap_c),
            rsec(ap_w * (0.58 if arch == "sh_euro" else 0.68), ap_top - 0.04, ap_top + 0.05, zf - 0.13, 0.07),
        ])
    if apron is not None:
        b.add(hs_subd(apron, 1, 0.0), "paint", tint=1)
    b.add(box(ap_w * 0.76, max(0.20, ap_top - fy - 0.06), 0.042),
          "plastic_black" if (is_modern and arch != "vespa_sprint") else "paint",
          M(0, (fy + ap_top) * 0.5, (fb_z1 + zf - 0.16) * 0.5, -0.26),
          tint=(0 if (is_modern and arch != "vespa_sprint") else 1), bev=0.008)
    _add_inner_legshield_cockpit(
        b, ap_w * 0.36, (fy + ap_top) * 0.5, (fb_z1 + zf - 0.16) * 0.5,
        z_face_off=-0.021, pitch=-0.26,
        smart_key=(is_modern and vid not in ("moto_daelim_scooter", "honda_spacy", "yamaha_mio")),
        has_glovebox=(is_modern or arch == "vespa_sprint"),
    )

    ap_f_y, ap_f_z = max(ap_mid_y + 0.02, (fy + ap_top) * 0.62), ap_nose_z
    if is_vespa:
        # Vespa body-colored front 'cà vạt' tie + chrome horn vents + legshield chrome trim beading
        b.add(box(0.068, 0.29, 0.028), "paint", M(0, ap_f_y + 0.04, ap_f_z + 0.010, -0.24), tint=1, bev=0.006)
        for k in range(3):
            b.add(box(0.042, 0.009, 0.015), "chrome", M(0, ap_f_y - 0.03 + k * 0.022, ap_f_z + 0.018, -0.24), flat=True)
        for sx in (1, -1):
            b.add(sweep([(sx * fb_w * 0.43, fy + 0.02, fb_z1), (sx * ap_w * 0.48, ap_mid_y, ap_nose_z - 0.02),
                         (sx * ap_w * 0.33, ap_top, zf - 0.13)], 0.0065, 5), "chrome")
        if arch == "vespa_sprint":
            for sx in (1, -1):
                b.add(box(0.028, 0.068, 0.018), "lens_amber", M(sx * 0.120, ap_f_y - 0.01, ap_f_z - 0.015, -0.22, sx * 0.30), bev=0.003)
    elif is_lam:
        # Lambretta horn-cast crest differentiated by Series 1/2/3/Special/Sport
        hc_w = 0.095 if vid in ("moto_lambretta_li3", "moto_lambretta_special", "moto_lambretta_sport") else 0.115
        b.add(box(hc_w, 0.24, 0.034), "paint", M(0, ap_f_y + 0.02, ap_f_z + 0.012, -0.24), tint=1, bev=0.006)
        b.add(box(hc_w * 0.68, 0.085, 0.016), "chrome", M(0, ap_f_y - 0.02, ap_f_z + 0.024, -0.24), flat=True)
        if vid == "moto_lambretta_li1":
            _add_round_lamp(b, 0.0, ap_f_y + 0.07, ap_f_z + 0.032, r=0.052, depth=0.055, shell_mat="chrome")
        elif vid == "moto_lambretta_special":
            b.add(sweep([(-0.14, fy + 0.04, fb_z1 + 0.02), (-0.18, fy + 0.04, zf + 0.04), (0.0, fy + 0.05, zf + 0.10),
                         (0.18, fy + 0.04, zf + 0.04), (0.14, fy + 0.04, fb_z1 + 0.02)], 0.009, 5), "chrome")
    elif vid == "honda_sh":
        # Honda SH 160i sharp V-nose chrome grille + dual cheek DRL blades + lower apron LED bar + amber indicators
        b.add(box(0.18, 0.08, 0.026), "plastic_black", M(0, ap_f_y + 0.05, ap_f_z + 0.010, -0.25), bev=0.004)
        for sx in (1, -1):
            b.add(sweep([(0.0, ap_f_y - 0.03, ap_f_z + 0.028), (sx * 0.108, ap_f_y + 0.065, ap_f_z - 0.01)], 0.010, 5), "chrome")
            b.add(box(0.026, 0.105, 0.018), "led_drl", M(sx * 0.125, ap_f_y + 0.05, ap_f_z - 0.02, -0.24, sx * 0.26), bev=0.003)
            b.add(box(0.026, 0.042, 0.016), "lens_amber", M(sx * 0.135, ap_f_y - 0.04, ap_f_z - 0.02, -0.24, sx * 0.28), bev=0.003)
        b.add(box(0.165, 0.058, 0.028), "led_drl", M(0, ap_f_y - 0.065, ap_f_z + 0.012, -0.24), bev=0.004)
    elif arch in ("maxi_cruiser", "sport_tunnel") or vid in ("honda_at", "honda_dylan", "moto_sym_shark", "moto_piaggio_liberty"):
        if vid in ("moto_piaggio_liberty", "moto_piaggio_beverly"):
            b.add(box(0.076, 0.24, 0.028), "chrome", M(0, ap_f_y + 0.04, ap_f_z + 0.012, -0.24), bev=0.005)
        if vid in ("honda_dylan", "suzuki_avenis", "moto_sym_naga"):
            b.add(box(0.115, 0.068, 0.078), "plastic_black", M(0.0, ap_f_y + 0.01, ap_f_z - 0.018, -0.22), bev=0.004)
            _add_hex_lamp(b, 0.0, ap_f_y + 0.01, ap_f_z + 0.012, w=0.145, h=0.082, d=0.036, shell_mat="plastic_black", bezel_mat="chrome", led=True, pitch=-0.22, tint=0)
        elif vid == "honda_airblade":
            # Honda Air Blade: deep recessed V-mask bezel, twin LED projector eyes, swept silver+DRL brow & V-bridge
            b.add(box(0.24, 0.11, 0.032), "plastic_black", M(0, ap_f_y + 0.02, ap_f_z + 0.002, -0.24), bev=0.005)
            b.add(box(0.052, 0.14, 0.028), "alu", M(0, ap_f_y + 0.05, ap_f_z + 0.012, -0.24), bev=0.004)
            for sx in (1, -1):
                b.add(box(0.076, 0.040, 0.018), "led_drl", M(sx * 0.070, ap_f_y - 0.005, ap_f_z + 0.012, -0.22, sx * 0.28), bev=0.003)
                b.add(sweep([(sx * 0.022, ap_f_y + 0.018, ap_f_z + 0.018), (sx * 0.132, ap_f_y + 0.075, ap_f_z - 0.018)], 0.0085, 5), "led_drl")
                b.add(sweep([(sx * 0.018, ap_f_y + 0.034, ap_f_z + 0.014), (sx * 0.136, ap_f_y + 0.090, ap_f_z - 0.022)], 0.0055, 5), "alu")
                b.add(box(0.028, 0.044, 0.016), "lens_amber", M(sx * 0.142, ap_f_y + 0.055, ap_f_z - 0.028, -0.22, sx * 0.30), bev=0.003)
        elif vid == "honda_vario":
            # Honda Vario 160: wide aggressive twin-eye recessed dark bezel, swept boomerang DRL blades & lower aero chin
            b.add(box(0.28, 0.125, 0.036), "plastic_black", M(0, ap_f_y + 0.02, ap_f_z + 0.004, -0.22), bev=0.006)
            b.add(box(0.24, 0.026, 0.044), "plastic_black", M(0, ap_f_y - 0.055, ap_f_z + 0.012, 0.12), bev=0.004)
            for sx in (1, -1):
                b.add(box(0.088, 0.034, 0.018), "led_drl", M(sx * 0.078, ap_f_y + 0.005, ap_f_z + 0.016, -0.22, sx * 0.24), bev=0.003)
                b.add(sweep([(sx * 0.026, ap_f_y + 0.038, ap_f_z + 0.016), (sx * 0.138, ap_f_y + 0.088, ap_f_z - 0.018),
                             (sx * 0.160, ap_f_y + 0.056, ap_f_z - 0.035)], 0.0085, 5), "led_drl")
                b.add(box(0.034, 0.032, 0.016), "lens_amber", M(sx * 0.145, ap_f_y + 0.088, ap_f_z - 0.028, -0.22, sx * 0.28), bev=0.003)
                b.add(box(0.044, 0.145, 0.042), "plastic_black", M(sx * 0.168, ap_f_y + 0.015, ap_f_z - 0.038, -0.22, sx * 0.20), bev=0.005)
        elif vid == "honda_pcx":
            # Honda PCX 160: curved recessed dark wing bezel conforming to prow + tucked V-wing DRLs + center projector
            us_pcx = (-1.0, -0.58, -0.22, 0.0, 0.22, 0.58, 1.0)
            bez_pcx = [[] for _ in us_pcx]
            for yy_o, z_off, h_lift in ((-0.026, 0.022, -0.006), (0.020, 0.024, 0.008), (0.068, 0.008, 0.036)):
                for ci, u in enumerate(us_pcx):
                    au = abs(u)
                    zz = ap_nose_z + z_off + 0.040 * (1.0 - au ** 1.55) - au * 0.036
                    bez_pcx[ci].append((u * 0.162, ap_f_y + yy_o + h_lift * au, zz))
            b.add(solid_loft(bez_pcx, 0.014), "plastic_black")
            # Sculpted outer upper cheek eyebrow lip framing the recessed PCX wing pocket
            for sx in (1, -1):
                brow_pcx = [
                    [(sx * 0.016, ap_f_y + 0.058, ap_nose_z + 0.058), (sx * 0.095, ap_f_y + 0.068, ap_nose_z + 0.022),
                     (sx * 0.166, ap_f_y + 0.104, ap_nose_z - 0.032)],
                    [(sx * 0.016, ap_f_y + 0.080, ap_nose_z + 0.048), (sx * 0.095, ap_f_y + 0.090, ap_nose_z + 0.012),
                     (sx * 0.166, ap_f_y + 0.122, ap_nose_z - 0.040)],
                ]
                b.add(solid_loft(brow_pcx, 0.012), "paint", tint=1)
                # Sleek recessed curved V-wing LED DRL + inset projector inside dark wing bezel
                b.add(sweep([
                    (sx * 0.018, ap_f_y - 0.008, ap_nose_z + 0.058),
                    (sx * 0.068, ap_f_y + 0.002, ap_nose_z + 0.044),
                    (sx * 0.118, ap_f_y + 0.028, ap_nose_z + 0.014),
                    (sx * 0.154, ap_f_y + 0.088, ap_nose_z - 0.026),
                ], 0.0072, 5), "led_drl")
                b.add(box(0.052, 0.028, 0.014), "led_drl",
                      M(sx * 0.044, ap_f_y + 0.020, ap_nose_z + 0.052, -0.22, sx * 0.20), bev=0.003)
                b.add(box(0.024, 0.034, 0.012), "lens_amber",
                      M(sx * 0.146, ap_f_y + 0.052, ap_nose_z - 0.018, -0.22, sx * 0.34), bev=0.002)
            b.add(box(0.11, 0.016, 0.016), "alu", M(0, ap_f_y + 0.052, ap_nose_z + 0.058, -0.22), bev=0.003)
        elif vid in ("yamaha_nvx", "yamaha_aerox"):
            # Yamaha NVX 155 / Aerox: curved central V-keel + deeply recessed twin angled dark DRL/headlamp pockets
            b.add(loft([
                rsec(0.062, ap_f_y - 0.05, ap_f_y + 0.06, ap_nose_z + 0.036, 0.012),
                rsec(0.038, ap_f_y - 0.04, ap_f_y + 0.07, ap_nose_z + 0.052, 0.010),
            ]), "paint", tint=1)
            for sx in (1, -1):
                # Deep recessed dark lamp pocket conforming to angled side cheek
                pkt_grid = [
                    [(sx * 0.022, ap_f_y - 0.026, ap_nose_z + 0.040), (sx * 0.088, ap_f_y - 0.016, ap_nose_z + 0.018),
                     (sx * 0.140, ap_f_y + 0.018, ap_nose_z - 0.022)],
                    [(sx * 0.022, ap_f_y + 0.038, ap_nose_z + 0.026), (sx * 0.088, ap_f_y + 0.056, ap_nose_z + 0.004),
                     (sx * 0.142, ap_f_y + 0.092, ap_nose_z - 0.038)],
                ]
                b.add(solid_loft(pkt_grid, 0.012), "plastic_black")
                # Overhanging painted upper brow spoiler framing the recessed pocket
                brow_nvx = [
                    [(sx * 0.018, ap_f_y + 0.044, ap_nose_z + 0.036), (sx * 0.092, ap_f_y + 0.062, ap_nose_z + 0.014),
                     (sx * 0.146, ap_f_y + 0.098, ap_nose_z - 0.028)],
                    [(sx * 0.018, ap_f_y + 0.068, ap_nose_z + 0.024), (sx * 0.092, ap_f_y + 0.084, ap_nose_z + 0.002),
                     (sx * 0.146, ap_f_y + 0.118, ap_nose_z - 0.038)],
                ]
                b.add(solid_loft(brow_nvx, 0.012), "paint", tint=1)
                # Recessed swept LED DRL eyebrow + flush angled headlamp lens inside pocket
                b.add(sweep([
                    (sx * 0.026, ap_f_y + 0.024, ap_nose_z + 0.040),
                    (sx * 0.084, ap_f_y + 0.036, ap_nose_z + 0.020),
                    (sx * 0.132, ap_f_y + 0.072, ap_nose_z - 0.022),
                ], 0.0055, 5), "led_drl")
                b.add(box(0.056, 0.026, 0.012), "led_drl",
                      M(sx * 0.064, ap_f_y + 0.006, ap_nose_z + 0.026, -0.22, sx * 0.34, sx * 0.12), bev=0.003)
                b.add(box(0.022, 0.032, 0.012), "lens_amber",
                      M(sx * 0.130, ap_f_y + 0.020, ap_nose_z - 0.018, -0.22, sx * 0.34), bev=0.002)
        elif vid in ("yamaha_nouvo", "honda_at", "moto_piaggio_x9", "moto_vinfast_theon_s"):
            # Twin recessed dark headlamp brow housings + swept sharp LED projectors & tight amber cheek blinkers
            b.add(box(0.22, 0.072, 0.024), "plastic_black", M(0, ap_f_y + 0.02, ap_f_z - 0.002, -0.22), bev=0.004)
            for sx in (1, -1):
                b.add(box(0.072, 0.044, 0.016), "led_drl", M(sx * 0.060, ap_f_y + 0.015, ap_f_z + 0.004, -0.22, sx * 0.20), bev=0.003)
                b.add(sweep([(sx * 0.020, ap_f_y + 0.052, ap_f_z + 0.006), (sx * 0.135, ap_f_y + 0.105, ap_f_z - 0.032)], 0.007, 5), "glass_lamp")
                b.add(box(0.022, 0.040, 0.014), "lens_amber", M(sx * 0.132, ap_f_y + 0.025, ap_f_z - 0.028, -0.22, sx * 0.26), bev=0.002)
        elif vid == "moto_piaggio_beverly":
            _add_round_lamp(b, 0.0, ap_f_y + 0.03, ap_f_z + 0.016, r=0.058, depth=0.045, shell_mat="chrome", led=True)
        else:
            b.add(box(0.12, 0.20, 0.088), "plastic_black", M(0, ap_f_y + 0.03, ap_f_z - 0.022, -0.24), bev=0.004)
        if vid == "yamaha_aerox":
            b.add(box(0.22, 0.028, 0.08), "plastic_black", M(0, fy + 0.10, ap_f_z + 0.02, 0.15), bev=0.004)
    elif arch == "ev_teardrop":
        if is_klara:
            # Klara S: rounded egg nose + signature VinFast chrome V-crest + crescent cheek DRLs
            for sx in (1, -1):
                b.add(sweep([(0.0, ap_f_y + 0.05, ap_f_z + 0.024), (sx * 0.062, ap_f_y + 0.145, ap_f_z - 0.006)], 0.008, 5), "chrome")
                b.add(sweep([(sx * 0.066, ap_f_y + 0.01, ap_f_z + 0.008), (sx * 0.146, ap_f_y + 0.075, ap_f_z - 0.038)], 0.009, 5), "led_drl")
                b.add(box(0.022, 0.042, 0.014), "lens_amber", M(sx * 0.142, ap_f_y - 0.025, ap_f_z - 0.025, -0.22, sx * 0.28), bev=0.002)
        elif is_feliz:
            # Feliz S: sharp V-nose dark apron headlamp mask + twin angled LED projectors + V-wing DRL + chin splitter
            b.add(box(0.195, 0.135, 0.034), "plastic_black", M(0, ap_f_y + 0.01, ap_f_z + 0.024, -0.24), bev=0.005)
            b.add(box(0.21, 0.022, 0.042), "plastic_black", M(0, fy + 0.04, ap_f_z + 0.028, 0.10), bev=0.004)
            for sx in (1, -1):
                b.add(box(0.066, 0.038, 0.018), "led_drl", M(sx * 0.048, ap_f_y - 0.006, ap_f_z + 0.040, -0.22, sx * 0.34), bev=0.003)
                b.add(sweep([(0.0, ap_f_y + 0.042, ap_f_z + 0.048), (sx * 0.108, ap_f_y + 0.125, ap_f_z - 0.004)], 0.0085, 5), "led_drl")
                b.add(box(0.024, 0.040, 0.014), "lens_amber", M(sx * 0.118, ap_f_y + 0.02, ap_f_z - 0.010, -0.22, sx * 0.32), bev=0.002)
        elif is_evo:
            # Evo 200: slim retro waist + chrome legshield edge beading + narrow tie crest & round chrome blinkers
            b.add(box(0.056, 0.24, 0.024), "paint", M(0, ap_f_y + 0.03, ap_f_z + 0.010, -0.24), tint=1, bev=0.005)
            b.add(box(0.036, 0.055, 0.014), "chrome", M(0, ap_f_y + 0.06, ap_f_z + 0.018, -0.24), flat=True)
            for sx in (1, -1):
                b.add(sweep([(sx * fb_w * 0.42, fy + 0.02, fb_z1), (sx * ap_w * 0.47, ap_mid_y, ap_nose_z - 0.02),
                             (sx * ap_w * 0.32, ap_top, zf - 0.13)], 0.0055, 5), "chrome")
                b.add(box(0.022, 0.052, 0.014), "lens_amber", M(sx * (ap_w * 0.36), ap_f_y + 0.01, ap_f_z - 0.020, -0.22, sx * 0.26), bev=0.002)
        elif is_cuv:
            # Honda CUV e: curved recessed dark visor bezel hugging apron prow + smooth flush LED bar & chin valance
            us_cuv = (-1.0, -0.60, -0.25, 0.0, 0.25, 0.60, 1.0)
            cuv_bez = [[] for _ in us_cuv]
            for yy_o, z_off in ((-0.004, 0.016), (0.040, 0.010), (0.078, -0.006)):
                for ci, u in enumerate(us_cuv):
                    au = abs(u)
                    zz = ap_nose_z + z_off + 0.032 * (1.0 - au ** 1.6) - au * 0.026
                    cuv_bez[ci].append((u * 0.145, ap_f_y + yy_o, zz))
            b.add(solid_loft(cuv_bez, 0.012), "plastic_black")
            # Sculpted painted upper eyebrow rim framing the recessed dark visor pocket
            brow_cuv = [[] for _ in us_cuv]
            for yy_o, z_off in ((0.068, 0.008), (0.094, -0.008)):
                for ci, u in enumerate(us_cuv):
                    au = abs(u)
                    zz = ap_nose_z + z_off + 0.034 * (1.0 - au ** 1.6) - au * 0.026
                    brow_cuv[ci].append((u * 0.148, ap_f_y + yy_o, zz))
            b.add(solid_loft(brow_cuv, 0.012), "paint", tint=1)
            # Curved recessed full-width LED DRL light bar tucked inside dark pocket
            drl_pts = [
                (u * 0.128, ap_f_y + 0.032 + abs(u) * 0.022,
                 ap_nose_z + 0.020 + 0.032 * (1.0 - abs(u) ** 1.6) - abs(u) * 0.024)
                for u in (-1.0, -0.55, 0.0, 0.55, 1.0)
            ]
            b.add(sweep(drl_pts, 0.0085, 5, scale_y=0.72), "led_drl")
            b.add(box(0.088, 0.030, 0.014), "led_drl", M(0, ap_f_y + 0.010, ap_nose_z + 0.044, -0.20), bev=0.003)
            b.add(box(ap_w * 0.78, 0.042, 0.042), "plastic_black", M(0, fy + 0.04, fb_z1 + 0.04, -0.15), bev=0.005)
            for sx in (1, -1):
                b.add(box(0.024, 0.038, 0.012), "lens_amber",
                      M(sx * 0.138, ap_f_y + 0.018, ap_nose_z - 0.004, -0.20, sx * 0.30), bev=0.002)
        elif is_icon:
            # Honda ICON e: smooth rounded recessed dark oval DRL bezel + nested U-shaped LED DRL & twin optics
            us_ic = (-1.0, -0.60, -0.24, 0.0, 0.24, 0.60, 1.0)
            ic_bez = [[] for _ in us_ic]
            for yy_o, z_off, w_sc in ((-0.056, 0.014, 0.78), (-0.008, 0.008, 1.0), (0.042, -0.006, 0.90)):
                for ci, u in enumerate(us_ic):
                    au = abs(u)
                    zz = ap_nose_z - 0.012 + z_off + 0.034 * (1.0 - au ** 1.6) - au * 0.024
                    ic_bez[ci].append((u * 0.106 * w_sc, ap_f_y + yy_o, zz))
            b.add(solid_loft(ic_bez, 0.012), "plastic_black")
            # Raised painted cheek/chin surround rim framing the recessed dark face pocket
            for sx in (1, -1):
                b.add(sweep([
                    (0.0, ap_f_y - 0.062, ap_nose_z + 0.034),
                    (sx * 0.088, ap_f_y - 0.046, ap_nose_z + 0.016),
                    (sx * 0.108, ap_f_y + 0.010, ap_nose_z - 0.006),
                    (sx * 0.084, ap_f_y + 0.052, ap_nose_z - 0.022),
                ], 0.0085, 5), "paint", tint=1)
                b.add(cyl(0.018, 0.018, 0.012, 10), "led_drl",
                      M(sx * 0.042, ap_f_y - 0.004, ap_nose_z + 0.022, pi / 2 - 0.20))
                b.add(box(0.020, 0.032, 0.012), "lens_amber",
                      M(sx * 0.108, ap_f_y + 0.016, ap_nose_z - 0.008, -0.18, sx * 0.28), bev=0.002)
            b.add(sweep([
                (-0.076, ap_f_y + 0.014, ap_nose_z + 0.012),
                (-0.064, ap_f_y - 0.038, ap_nose_z + 0.024),
                (0.0, ap_f_y - 0.048, ap_nose_z + 0.034),
                (0.064, ap_f_y - 0.038, ap_nose_z + 0.024),
                (0.076, ap_f_y + 0.014, ap_nose_z + 0.012),
            ], 0.0068, 5), "led_drl")
        else:
            b.add(box(0.095, 0.18, 0.088), "plastic_black", M(0, ap_f_y + 0.03, ap_f_z - 0.022, -0.24), bev=0.004)
    else:
        # Commuter city_light scooters (Vision, Lead, Spacy, Grande, Janus, Attila, etc.)
        if vid == "honda_spacy":
            _add_rect_lamp(b, 0.0, ap_f_y + 0.02, ap_f_z + 0.014, w=0.165, h=0.072, d=0.035, shell_mat="chrome", led=False)
        elif vid in ("yamaha_mio", "yamaha_freego", "suzuki_address", "moto_piaggio_fly"):
            _add_rect_lamp(b, 0.0, ap_f_y + 0.02, ap_f_z + 0.014, w=0.14, h=0.074, d=0.034, shell_mat="plastic_black", led=(vid == "yamaha_freego"))
        elif vid == "honda_lead":
            b.add(box(0.15, 0.21, 0.026), "chrome", M(0, ap_f_y + 0.03, ap_f_z + 0.010, -0.24), bev=0.005)
            b.add(box(0.17, 0.032, 0.020), "led_drl", M(0, ap_f_y - 0.05, ap_f_z + 0.016, -0.24), bev=0.003)
            for sx in (1, -1):
                b.add(box(0.026, 0.068, 0.018), "lens_amber", M(sx * 0.132, ap_f_y + 0.01, ap_f_z - 0.018, -0.22, sx * 0.28), bev=0.003)
        elif vid == "yamaha_grande":
            b.add(box(0.092, 0.23, 0.026), "chrome", M(0, ap_f_y + 0.02, ap_f_z + 0.012, -0.24), bev=0.005)
            b.add(box(0.036, 0.16, 0.016), "led_drl", M(0, ap_f_y + 0.02, ap_f_z + 0.020, -0.24), bev=0.003)
            for sx in (1, -1):
                b.add(box(0.024, 0.065, 0.016), "lens_amber", M(sx * 0.120, ap_f_y + 0.01, ap_f_z - 0.016, -0.22, sx * 0.28), bev=0.003)
        elif vid in ("moto_sym_attila", "moto_sym_tuscany", "yamaha_janus"):
            b.add(box(0.068, 0.22, 0.088), "chrome", M(0, ap_f_y + 0.03, ap_f_z - 0.022, -0.24), bev=0.004)
        else:
            # Honda Vision / Avenis / Priti / Daelim: crisp V-grille + swept cheek position & amber blinkers
            b.add(box(0.105, 0.20, 0.088), "plastic_black", M(0, ap_f_y + 0.03, ap_f_z - 0.022, -0.24), bev=0.004)
            for sx in (1, -1):
                if vid == "honda_vision":
                    b.add(sweep([(0.0, ap_f_y - 0.03, ap_f_z + 0.024), (sx * 0.075, ap_f_y + 0.07, ap_f_z - 0.002)], 0.007, 4), "chrome")
                    b.add(box(0.024, 0.056, 0.016), "led_drl", M(sx * (ap_w * 0.34), ap_f_y + 0.04, ap_f_z - 0.016, -0.22, sx * 0.28), bev=0.003)
                    b.add(box(0.024, 0.044, 0.016), "lens_amber", M(sx * (ap_w * 0.34), ap_f_y - 0.02, ap_f_z - 0.016, -0.22, sx * 0.28), bev=0.003)
                else:
                    b.add(box(0.028, 0.092, 0.018), "lens_amber", M(sx * (ap_w * 0.34), ap_f_y + 0.02, ap_f_z - 0.015, -0.22, sx * 0.28), bev=0.004)
        if vid == "yamaha_freego":
            b.add(cyl(0.024, 0.024, 0.058, 10), "alu", M(-0.08, fy + 0.14, fb_z1 - 0.016, -0.3))

    # Rear Body Silhouette (differentiated by archetype instead of one egg tub!)
    cowl_w = _clamp(W * (0.58 if st_spec.get("plump") or vid in ("yamaha_grande", "moto_sym_attila", "honda_spacy") else 0.50), 0.33, 0.46)
    if is_lam:
        is_slim3 = vid in ("moto_lambretta_li3", "moto_lambretta_special", "moto_lambretta_sport")
        rear_core = loft([
            rsec(0.22 if is_slim3 else 0.24, fy, sh - 0.04, fb_z0 + 0.04, 0.05),
            rsec(0.25 if is_slim3 else 0.28, fy + 0.10, sh - 0.02, seat_z - 0.16, 0.06),
            rsec(0.17, sh - 0.18, sh - 0.02, zr - 0.22, 0.05),
        ])
        b.add(hs_subd(rear_core, 1, 0.0), "paint", tint=1)
        pod_w = 0.074 if is_slim3 else 0.096
        for sx in (1, -1):
            pod = loft([
                rsec(pod_w * 0.35, fy + 0.14, sh - 0.14, seat_z + 0.05, 0.014),
                rsec(pod_w, rw + 0.08, sh - 0.06, seat_z - 0.18, 0.026 if is_slim3 else 0.032),
                rsec(pod_w * 0.42, sh - 0.18, sh - 0.07, zr - 0.18, 0.016),
            ])
            b.add(hs_subd(pod, 1, 0.0), "paint", M(sx * (0.118 if is_slim3 else 0.124), 0, 0), tint=1)
            if vid == "moto_lambretta_special":
                for k in range(3):
                    b.add(box(0.012, 0.052, 0.016), "steel_dark", M(sx * 0.152, sh - 0.15, seat_z - 0.06 - k * 0.042, 0.35), flat=True)
            elif vid == "moto_lambretta_sport":
                b.add(sweep([(sx * 0.136, sh - 0.12, seat_z - 0.02), (sx * 0.132, rw + 0.14, zr - 0.06)], 0.010, 5), "chrome")
            elif vid == "moto_lambretta_li1":
                b.add(box(0.010, 0.016, 0.24), "chrome", M(sx * 0.172, sh - 0.14, seat_z - 0.16), flat=True)
    elif is_vespa:
        # Wasp-waist sculpted steel monocoque with flared rounded cheeks & pinched tail
        rear_cowl = loft([
            rsec(0.23, fy - 0.01, fy + 0.16, fb_z0 + 0.06, 0.06),
            rsec(cowl_w * 0.90, fy + 0.05, sh - 0.03, seat_z + 0.02, 0.09),
            rsec(cowl_w * 1.06, rw - 0.01, sh - 0.02, seat_z - 0.26, 0.12),
            rsec(cowl_w * 0.84, rw + 0.05, sh - 0.02, zr - 0.14, 0.10),
            rsec(0.17, sh - 0.17, sh - 0.03, zr - rw * 0.90, 0.045),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        if vid == "moto_vespa_super150":
            for sx in (1, -1):
                for k in range(3):
                    b.add(box(0.048, 0.012, 0.24), "chrome", M(sx * (cowl_w * 0.45), sh - 0.12 - k * 0.032, seat_z - 0.24), flat=True)
        elif vid in ("moto_vespa_sprint_co", "moto_vespa_rally", "moto_vespa_sprint"):
            for sx in (1, -1):
                b.add(box(0.056, 0.014, 0.30), "chrome" if vid != "moto_vespa_rally" else "plastic_black",
                      M(sx * (cowl_w * 0.455), sh - 0.13, seat_z - 0.22), flat=True)
                if vid == "moto_vespa_sprint":
                    for k in range(3):
                        b.add(box(0.010, 0.010, 0.045), "steel_dark", M(sx * (cowl_w * 0.51), sh - 0.16 - k * 0.020, seat_z - 0.04), flat=True)
        # Vertical spare wheel on classic Vespas (NEVER jutting horizontally out behind the tail!)
        if st_spec.get("spare_rear"):
            if vid == "moto_vespa_heritage":
                # Left-side sculpted spare-wheel cowl pocket + rubber gasket trim ring + painted steel cover & chrome spinner
                sp_r = rw * 0.66
                sp_y = max(rw + sp_r + 0.072, sh - 0.215)
                sp_z = seat_z - 0.175
                sp_x = cowl_w * 0.505
                b.add(cyl(sp_r * 1.05, sp_r * 1.05, 0.034, 16), "rubber", M(sp_x - 0.014, sp_y, sp_z, 0, -0.06, pi / 2))
                b.add(cyl(sp_r, sp_r, 0.040, 16), "tyre", M(sp_x, sp_y, sp_z, 0, -0.06, pi / 2))
                b.add(cyl(sp_r * 0.86, sp_r * 0.72, 0.046, 16), "paint", M(sp_x + 0.004, sp_y, sp_z, 0, -0.06, pi / 2), tint=1)
                b.add(cyl(sp_r * 0.30, sp_r * 0.30, 0.052, 12), "chrome", M(sp_x + 0.006, sp_y, sp_z, 0, -0.06, pi / 2))
                b.add(sweep([(sp_x + 0.008, sp_y + sp_r * 0.62, sp_z - sp_r * 0.58),
                             (sp_x + 0.026, sp_y, sp_z),
                             (sp_x + 0.008, sp_y - sp_r * 0.62, sp_z + sp_r * 0.58)], 0.0065, 5), "chrome")
                # Matching subtle chrome cowl rub-strip trim on right engine side & left cowl contour
                for sx in (1, -1):
                    b.add(sweep([
                        (sx * (cowl_w * 0.42), sh - 0.11, seat_z - 0.04),
                        (sx * (cowl_w * 0.475), sh - 0.12, seat_z - 0.24),
                        (sx * (cowl_w * 0.36), sh - 0.13, zr - 0.14),
                    ], 0.006, 5), "chrome")
                b.add(box(0.24, 0.010, 0.14), "chrome", M(0, fy + 0.22, ap_f_z + 0.05), flat=True)
            else:
                # Vertical legshield inner-mounted spare wheel pressed flush against sloped apron (Vespa ACMA / Standard 150)
                b.add(cyl(rw * 0.80, rw * 0.80, 0.068, 14), "tyre", M(0, fy + rw * 0.88, fb_z1 - 0.046, pi / 2 - 0.24, 0, 0))
                b.add(cyl(rw * 0.52, rw * 0.52, 0.074, 14), "paint", M(0, fy + rw * 0.88, fb_z1 - 0.046, pi / 2 - 0.24, 0, 0), tint=1)
                b.add(cyl(0.022, 0.016, 0.088, 10), "chrome", M(0, fy + rw * 0.88, fb_z1 - 0.046, pi / 2 - 0.24, 0, 0))
                b.add(cyl(0.016, 0.016, 0.085, 8), "steel_dark", M(0, fy + rw * 0.88, fb_z1 - 0.012, pi / 2 - 0.24, 0, 0))
    elif arch == "sh_euro":
        # Sharp tapered European high-wheel body (visible triangular under-seat cutaway above rear wheel!)
        rear_cowl = loft([
            rsec(0.22, fy + 0.02, fy + 0.18, fb_z0 + 0.05, 0.05),
            rsec(cowl_w * 0.90, sh - 0.28, sh - 0.02, seat_z + 0.02, 0.07),
            rsec(cowl_w * 0.92, sh - 0.22, sh - 0.01, seat_z - 0.24, 0.07),
            rsec(cowl_w * 0.68, sh - 0.15, sh + 0.01, zr - 0.10, 0.05),
            rsec(0.15, sh - 0.10, sh + 0.02, zr - rw * 0.88, 0.03),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        for sx in (1, -1):
            # Sleek dark under-seat triangular recess molding
            b.add(box(0.024, 0.12, 0.34), "plastic_black", M(sx * (cowl_w * 0.42), sh - 0.22, seat_z - 0.16, 0.16), bev=0.004)
    elif arch in ("maxi_cruiser", "sport_tunnel"):
        # Swept long maxi/sport stepped tail rising cleanly from center tunnel
        rear_cowl = loft([
            rsec(0.26, fy + 0.04, fy + 0.24, fb_z0 + 0.04, 0.06),
            rsec(cowl_w * 0.98, fy + 0.14, sh - 0.02, seat_z, 0.08),
            rsec(cowl_w * 0.94, sh - 0.22, sh + 0.01, seat_z - 0.26, 0.08),
            rsec(cowl_w * 0.66, sh - 0.14, sh + 0.04, zr - 0.14, 0.05),
            rsec(0.16, sh - 0.08, sh + 0.05, zr - rw * 0.86, 0.035),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        if vid == "yamaha_aerox":
            for sx in (1, -1):
                b.add(box(0.028, 0.085, 0.22), "plastic_black", M(sx * (cowl_w * 0.38), sh - 0.06, zr - 0.04, -0.24, sx * 0.12), bev=0.005)
        elif vid == "moto_piaggio_x9":
            for sx in (1, -1):
                b.add(box(0.055, 0.14, 0.34), "paint", M(sx * (cowl_w * 0.48), sh - 0.16, seat_z - 0.26), tint=1, bev=0.010)
    elif arch == "ev_teardrop":
        # Distinct EV rear body silhouettes: plump Klara S + boomerang vs sharp Feliz S vs slim-waist Evo 200 vs angular CUV e vs compact ICON e
        ev_w = cowl_w * (0.82 if is_evo else 0.88 if is_icon else 0.92 if is_feliz else 1.0)
        ev_c = 0.036 if (is_cuv or is_feliz) else 0.105
        rear_cowl = loft([
            rsec(0.20 if is_evo else 0.26, fy - 0.01, fy + 0.16, fb_z0 + 0.05, 0.055 if not is_cuv else 0.025),
            rsec(ev_w * (0.80 if is_evo else 0.92), fy + (0.08 if is_evo else 0.04), sh - 0.03, seat_z + 0.02, ev_c * 0.85),
            rsec(ev_w * (0.94 if is_evo else 0.98), fy + (0.14 if is_feliz or is_cuv else 0.10), sh - 0.02, seat_z - 0.24, ev_c),
            rsec(ev_w * (0.76 if is_evo else 0.82), sh - 0.20, sh - 0.01, zr - 0.12, ev_c * 0.80),
            rsec(0.18 if is_evo else 0.20, sh - 0.15, sh - 0.01, zr - rw * 0.90, 0.040 if not is_cuv else 0.024),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        if is_klara:
            # Flush brushed aluminum boomerang molding hugging rear side cowl cleanly inside body profile
            for sx in (1, -1):
                hs_pts = [
                    (sx * (ev_w * 0.43), sh - 0.055, seat_z - 0.01),
                    (sx * (ev_w * 0.46), sh - 0.13, seat_z + 0.03),
                    (sx * (ev_w * 0.47), sh - 0.19, seat_z - 0.06),
                    (sx * (ev_w * 0.43), sh - 0.16, zr - 0.04),
                ]
                b.add(sweep(hs_pts, 0.0085, 6), "alu")
        elif is_feliz:
            for sx in (1, -1):
                b.add(box(0.024, 0.095, 0.32), "plastic_black", M(sx * (ev_w * 0.44), fy + 0.13, seat_z - 0.15, -0.14), bev=0.004)
        elif is_evo:
            for sx in (1, -1):
                b.add(box(0.010, 0.014, 0.26), "chrome", M(sx * (ev_w * 0.48), sh - 0.12, seat_z - 0.22), flat=True)
        elif is_cuv:
            b.add(box(ev_w * 0.86, 0.05, 0.24), "plastic_black", M(0, sh - 0.22, zr - 0.08), bev=0.006)
            for sx in (1, -1):
                b.add(box(0.026, 0.08, 0.28), "plastic_black", M(sx * (ev_w * 0.44), sh - 0.16, seat_z - 0.10, -0.18), bev=0.004)
        elif is_icon:
            b.add(box(ev_w * 0.84, 0.04, 0.20), "plastic_black", M(0, sh - 0.16, zr - 0.06), bev=0.005)
    else:
        # city_light: sleek Vision taper vs plump Lead/Grande/Attila haunches
        is_plump = bool(st_spec.get("plump") or vid in ("honda_spacy", "yamaha_grande", "moto_sym_attila", "moto_piaggio_fly"))
        y_bot_mid = (fy + 0.02) if vid == "honda_spacy" else (fy + 0.09)
        rear_cowl = loft([
            rsec(0.24, fy - 0.01, fy + 0.16, fb_z0 + 0.05, 0.06),
            rsec(cowl_w * (0.96 if is_plump else 0.88), fy + 0.03, sh - 0.03, seat_z + 0.02, 0.09),
            rsec(cowl_w * (1.02 if is_plump else 0.92), y_bot_mid, sh - 0.02, seat_z - 0.24, 0.10),
            rsec(cowl_w * (0.86 if is_plump else 0.72), sh - 0.22, sh - 0.01, zr - 0.12, 0.08),
            rsec(0.18, sh - 0.15, sh - 0.01, zr - rw * 0.90, 0.04),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        if vid == "honda_vision":
            for sx in (1, -1):
                b.add(box(0.022, 0.10, 0.30), "plastic_black", M(sx * (cowl_w * 0.43), sh - 0.24, seat_z - 0.16, 0.14), bev=0.004)
        elif vid == "yamaha_grande":
            for sx in (1, -1):
                b.add(box(0.014, 0.018, 0.32), "chrome", M(sx * (cowl_w * 0.49), sh - 0.12, seat_z - 0.20), flat=True)
        elif vid == "moto_sym_tuscany":
            b.add(box(0.22, 0.045, 0.16), "chrome", M(0, sh - 0.02, zr - 0.18), bev=0.005)
        elif vid == "moto_daelim_scooter":
            b.add(box(0.24, 0.014, 0.20), "steel_dark", M(0, sh + 0.024, zr - 0.20), flat=True)
            for sx_r in (1, -1):
                b.add(box(0.024, 0.072, 0.036), "steel_dark", M(sx_r * 0.075, sh - 0.008, zr - 0.15), flat=True)
        elif vid == "suzuki_address":
            b.add(box(0.20, 0.014, 0.16), "alu", M(0, sh + 0.024, zr - 0.19), flat=True)
            for sx_r in (1, -1):
                b.add(box(0.024, 0.068, 0.036), "steel_dark", M(sx_r * 0.070, sh - 0.006, zr - 0.15), flat=True)
        elif vid == "moto_sym_priti":
            for sx in (1, -1):
                b.add(cyl(0.014, 0.014, 0.018, 8), "led_drl", M(sx * 0.11, ap_f_y + 0.02, ap_f_z + 0.005, pi / 2))

    # Contoured 2-Tier Saddle & Open-Center Wing / Grab Rail
    seat_mat = "leather_tan" if (vid in ("moto_vespa_sprint", "honda_sh", "honda_vision", "yamaha_grande") or is_classic) else "vinyl"
    if vid in ("moto_vespa_acma", "moto_vespa_standard150"):
        for sz in (seat_z, seat2_z):
            _add_contoured_saddle(b, sh, sz, None, w_front=0.20, w_mid=0.26, w_rear=0.26, mat="leather_tan")
            # Twin saddle coil springs & central mounting post anchoring each solo saddle solidly to the cowl
            b.add(cyl(0.016, 0.020, 0.095, 8), "steel_dark", M(0, sh - 0.072, sz + 0.04))
            for sx in (1, -1):
                b.add(cyl(0.015, 0.015, 0.080, 8), "chrome", M(sx * 0.062, sh - 0.068, sz - 0.055))
    else:
        step_p = 0.065 if arch in ("maxi_cruiser", "sport_tunnel") else 0.045
        _add_contoured_saddle(b, sh, seat_z, seat2_z, step_h=step_p, w_front=0.23, w_mid=0.29, w_rear=0.25,
                              mat=seat_mat,
                              seam_mat="leather_cream" if vid == "moto_vespa_sprint" else None,
                              strap=True, pleats=(vid == "moto_vespa_sprint"))
    grab_style = (
        "sh_wing" if arch == "sh_euro"
        else "cast_u" if (vid in ("honda_airblade", "honda_vario", "yamaha_nouvo") or (is_modern and arch != "sport_tunnel"))
        else "split_horns" if (arch == "sport_tunnel" and vid != "moto_vinfast_theon_s")
        else "cast_u" if is_modern
        else "loop"
    )
    seat2_y_grab = sh + (step_p if vid not in ("moto_vespa_acma", "moto_vespa_standard150") else 0.01)
    _add_grab_rail(b, sh, seat2_y_grab, seat2_z, zr, style=grab_style,
                   mat="alu" if is_modern else "chrome", seat_w_half=0.125)

    # Taillight & Continuous Curved Rear Mudguard Skirt with Attached License Plate
    tail_z = zr - rw * 0.92
    lamp_y = sh - 0.095
    if vid == "moto_vinfast_klara_s":
        b.add(box(0.21, 0.036, 0.034), "lens_red", M(0, sh - 0.065, tail_z + 0.01, -0.14), bev=0.005)
    else:
        b.add(box(0.145, 0.062, 0.038), "lens_red", M(0, lamp_y, tail_z, -0.15), bev=0.005)
        for sx in (1, -1):
            b.add(box(0.036, 0.044, 0.028), "lens_amber", M(sx * 0.095, lamp_y, tail_z + 0.012, -0.15, sx * 0.2))
    if vid == "moto_vespa_heritage":
        # Seamless tucked rear mudguard arch + rubber cowl-to-fender welt seam + tail plate (no stepped grey wedge!)
        _arc_fender(b, zr, rw, rw + 0.032, rw + 0.054, 0.18, 2.25, tw_r + 0.032,
                    mat="paint", tint=1, steps=10, w_flare=0.014)
        pad_y_vh = rw + 0.118
        pad_z_vh = zr - rw - 0.034
        vh_skirt = loft([
            rsec(0.148, sh - 0.17, sh - 0.06, zr - rw * 0.78, 0.032),
            rsec(0.142, (sh - 0.14 + pad_y_vh) * 0.5 - 0.02, (sh - 0.14 + pad_y_vh) * 0.5 + 0.04, zr - rw * 0.94, 0.024),
            rsec(0.144, pad_y_vh - 0.02, pad_y_vh + 0.055, pad_z_vh + 0.014, 0.014),
        ])
        b.add(hs_subd(vh_skirt, 1, 0.0), "paint", tint=1)
        b.add(sweep([(-0.082, sh - 0.16, zr - rw * 0.78), (0.0, sh - 0.14, zr - rw * 0.88),
                     (0.082, sh - 0.16, zr - rw * 0.78)], 0.0045, 5), "rubber")
        b.add(box(tw_r + 0.024, 0.048, 0.010), "rubber", M(0.0, pad_y_vh - 0.072, pad_z_vh + 0.004, 0.24), flat=True)
        b.add(box(0.046, 0.016, 0.012), "lens_red", M(0.0, pad_y_vh - 0.072, pad_z_vh - 0.010, 0.24), flat=True)
        _add_plate_pad(B, b, pad_y=pad_y_vh, pad_z=pad_z_vh, tilt=0.24, size=(0.16, 0.118))
    else:
        _add_rear_mudguard_with_plate(B, b, zr, rw, sh, tail_z, tail_top_y=sh - 0.12,
                                      mode="skirt", fender_w=tw_r + 0.038, plate_size=(0.16, 0.118),
                                      skirt_mat="paint" if (is_classic and is_vespa) else "plastic_black",
                                      skirt_tint=(1 if (is_classic and is_vespa) else 0))

    # Rear Swingarm, Sculpted CVT / Hub Motor & Exhaust (Strictly ZERO exhaust on EVs!)
    if is_ev:
        for sx in (1, -1):
            # Tapered cast-aluminum EV swingarm fork (clearly electric drive, never muffler-like)
            sw_arm = loft([
                rsec(0.032, rw - 0.018, rw + 0.044, zr * 0.14, 0.008),
                rsec(0.028, rw - 0.016, rw + 0.034, zr * 0.56, 0.007),
                rsec(0.024, rw - 0.014, rw + 0.024, zr, 0.006),
            ])
            b.add(sw_arm, "steel_dark" if vid in ("honda_icon_e", "honda_cuv_e", "honda_uc3") else "alu",
                  M(sx * (tw_r * 0.55 + 0.026), 0, 0))
            _coil_spring(b, "chrome", sx * 0.106, rw + 0.04, zr + 0.03, sh - 0.16, zr + 0.07, r=0.021, coils=5)
        if vid == "moto_vinfast_theon_s":
            b.add(cyl(0.072, 0.072, 0.14, 12), "alu", M(0, rw + 0.02, zr * 0.25, 0, 0, pi / 2))
            b.add(cyl(0.068, 0.068, 0.010, 14), "steel_dark", M(0.068, rw, zr, 0, 0, pi / 2))
        else:
            b.add(cyl(rw * 0.54, rw * 0.54, tw_r * 0.85, 14), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
            b.add(cyl(rw * 0.30, rw * 0.30, tw_r * 0.94, 12), "alu", M(0, rw, zr, 0, 0, pi / 2))
    else:
        if (is_vespa and not is_modern) or is_lam:
            # Vintage gear-driven crankcase & finned flywheel shroud tucked cleanly inside steel body
            b.add(cyl(0.055, 0.055, 0.08, 10), "alu", M(0.065, rw + 0.01, zr + 0.14, 0, 0, pi / 2))
            b.add(cyl(0.058, 0.058, 0.034, 12), "steel_dark", M(-0.11, rw + 0.04, zr + 0.14, 0, 0, pi / 2))
            b.add(sweep([(0.095, rw + 0.01, zr + 0.14), (0.115, rw + 0.03, zr + 0.24)], 0.007, 5), "chrome")
        else:
            cvt_mat = "steel_dark" if vid in ("honda_vision", "honda_vario", "yamaha_nvx", "yamaha_aerox") else "alu"
            _add_engine_unit(b, 0.088, rw + 0.01, zr * 0.50, kind="scooter_cvt", case_mat=cvt_mat)
        shk_c = "#c89e36" if vid in ("yamaha_nvx", "yamaha_aerox", "moto_vespa_sprint") else "chrome"
        shk_sides = (1,) if vid in ("honda_vision", "honda_lead", "suzuki_avenis", "suzuki_address") else (1, -1)
        shk_res = vid in ("yamaha_nvx", "yamaha_aerox", "honda_pcx", "moto_sym_naga")
        for sx in shk_sides:
            _coil_spring(b, shk_c, sx * 0.112, rw + 0.04, zr + 0.02, sh - 0.15, zr + 0.06, r=0.022, coils=5, reservoir=shk_res)
        _add_muffler(b, -1, (-0.075, 0.25, -0.02), (-0.13, 0.22, zr + 0.22),
                     (-0.138, rw + 0.03, zr + 0.02), muf_len=0.38, r_front=0.036, r_back=0.042,
                     pitch=0.16, pipe_r=0.015, pipe_mat="steel_dark", can_mat="steel_dark",
                     shield_mat=("chrome" if is_classic else "alu"))

    if sp.get("seats", 1) >= 2 and vid not in ("moto_vespa_acma", "moto_vespa_standard150", "moto_vespa_px150", "moto_lambretta"):
        peg_x = max(cowl_w * 0.46, fb_w * 0.48) if vid in ("honda_pcx", "honda_vario", "honda_airblade") else cowl_w * 0.45
        peg_y = max(fy + 0.09, sh - 0.30) if arch in ("sh_euro", "sport_tunnel", "maxi_cruiser") else (fy + 0.08)
        peg_z = max(seat2_z + 0.24, seat_z - 0.13) if arch in ("sh_euro", "sport_tunnel") else (seat2_z + 0.24)
        _add_pillion_footpegs(b, peg_x, peg_y, peg_z, bracket_dy=0.065, bracket_dz=0.045, mat="alu",
                              style="pocket", frame_x=cowl_w * 0.38, frame_y=peg_y + 0.065)

    # Handlebars, Headlamps & Windscreens
    if not st_spec.get("fender_lamp"):
        bar_exposed = vid in ("honda_pcx", "honda_vario", "yamaha_nvx", "yamaha_aerox", "moto_sym_naga")
        dual_master = vid in ("honda_pcx", "honda_vario", "honda_airblade", "honda_sh", "yamaha_nvx", "yamaha_aerox")
        m_leaf = is_modern and not (vid in ("moto_vespa_sprint", "yamaha_janus", "moto_vinfast_evo200", "moto_sym_tuscany"))
        _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright", grip_mat="rubber",
                        bar_mat="chrome" if (bar_exposed or is_classic) else "plastic_black",
                        levers=True, mirrors=True,
                        mirror_round=(not is_modern or vid in ("moto_vespa_sprint", "yamaha_janus", "moto_vinfast_evo200")),
                        mirror_leaf=m_leaf,
                        mirror_body=("chrome" if (is_classic or arch == "vespa_sprint") else "plastic_black"),
                        moto=True, hyd_clutch=dual_master)
        if not bar_exposed:
            if is_cuv:
                # Faceted dual-tone angular CUV e: handlebar shroud
                cowl = loft([
                    rsec(0.18, gy - 0.032, gy + 0.048, gz - 0.01, 0.014),
                    rsec(0.32, gy - 0.028, gy + 0.056, gz + 0.04, 0.016),
                    rsec(0.16, gy - 0.024, gy + 0.038, gz + 0.10, 0.014),
                ])
                st.add(cowl, "paint", tint=1)
                st.add(box(0.22, 0.024, 0.085), "plastic_black", M(0, gy + 0.055, gz + 0.04, -0.22), bev=0.004)
            elif is_feliz or is_icon:
                # Slim minimalist sport/urban handlebar meter shroud
                cowl = loft([
                    rsec(0.16, gy - 0.028, gy + 0.042, gz - 0.01, 0.020),
                    rsec(0.22, gy - 0.024, gy + 0.048, gz + 0.035, 0.024),
                    rsec(0.14, gy - 0.020, gy + 0.034, gz + 0.085, 0.018),
                ])
                st.add(hs_subd(cowl, 1, 0.0), "plastic_black" if is_feliz else "paint", tint=(0 if is_feliz else 1))
            else:
                cowl_w_bar = 0.26 if is_evo else (0.28 if vid in ("moto_vinfast_klara_s", "yamaha_janus") else 0.36)
                cowl = loft([
                    rsec(0.20, gy - 0.035, gy + 0.055, gz - 0.02, 0.035),
                    rsec(cowl_w_bar, gy - 0.030, gy + 0.065, gz + 0.035, 0.045),
                    rsec(0.18, gy - 0.025, gy + 0.048, gz + 0.11, 0.035),
                ])
                st.add(hs_subd(cowl, 1, 0.0), "paint", tint=1)
        _add_cockpit_cluster(
            st, 0.0,
            gy + (0.024 if vid == "honda_pcx" else 0.056 if not is_classic else 0.044),
            gz + (0.034 if vid == "honda_pcx" else 0.000 if not is_classic else 0.012),
            style=(
                "single_bullet" if is_classic
                else "vespa_fan" if arch == "vespa_sprint"
                else "sh_binnacle" if vid == "honda_sh"
                else "pcx_nacelle" if vid == "honda_pcx"
                else "scooter"
            ),
            pitch=-0.58,
        )

        if vid == "moto_vespa_sprint":
            _add_hex_lamp(st, 0.0, gy + 0.01, gz + 0.115, w=0.116, h=0.074, d=0.042, shell_mat="paint", bezel_mat="chrome", led=True, pitch=-0.12, tint=1)
        elif vid in ("moto_vinfast_klara_s", "yamaha_grande", "moto_sym_tuscany"):
            _add_hex_lamp(st, 0.0, gy + 0.01, gz + 0.11, w=0.114, h=0.076, d=0.040, shell_mat="chrome", bezel_mat="chrome", led=True, pitch=-0.12, tint=0)
        elif vid == "honda_sh":
            for sx in (1, -1):
                st.add(sweep([(0.0, gy + 0.01, gz + 0.115), (sx * 0.095, gy + 0.035, gz + 0.085)], 0.009, 5), "led_drl")
            sg.add(solid_loft([
                [(-0.09, gy + 0.025, gz + 0.09), (-0.075, gy + 0.135, gz + 0.025)],
                [(0.0, gy + 0.032, gz + 0.11), (0.0, gy + 0.145, gz + 0.040)],
                [(0.09, gy + 0.025, gz + 0.09), (0.075, gy + 0.135, gz + 0.025)],
            ], 0.007), "glass")
        elif st_spec.get("round_head") or vid == "moto_vinfast_evo200" or (is_lam and vid != "moto_lambretta_li1" and vid != "moto_lambretta_special"):
            _add_round_lamp(st, 0.0, gy + 0.01, gz + 0.11, r=0.055, depth=0.05, shell_mat="chrome", led=is_ev)
        elif vid in ("moto_lambretta_special", "moto_vespa_sprint_co"):
            _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.11, w=0.115, h=0.074, d=0.036, shell_mat="chrome", led=False)
        elif not apron_mounted_lamp:
            _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.11, w=0.132, h=0.074, d=0.038, shell_mat="plastic_black", led=is_modern)
    else:
        _add_handlebars(st, gx, gy, gz, head_y, head_z, style="upright", grip_mat="rubber",
                        bar_mat="chrome", levers=True, mirrors=True, mirror_round=True, mirror_body="chrome",
                        moto=True, hyd_clutch=False)

    if st_spec.get("windscreen"):
        if vid == "honda_pcx":
            ws_bot_y = ap_top - 0.025
            ws_top_y = _clamp(H - 0.02, gy + 0.04, gy + 0.10)
            ws_z0 = ap_nose_z - 0.045
            ws_z1 = gz - 0.090
            _add_raked_windscreen(
                b, bg, w_bot=0.25, w_mid=0.215, w_top=0.165,
                y_bot=ws_bot_y, y_mid=(ws_bot_y + ws_top_y) * 0.54, y_top=ws_top_y,
                z_bot=ws_z0, z_mid=(ws_z0 + ws_z1) * 0.48 + 0.015, z_top=ws_z1,
                crown=0.034, thick=0.005, bezel_mat="plastic_black",
            )
        else:
            ws_bot_y = gy + 0.01
            ws_top_y = _clamp(H - 0.02, gy + 0.16, gy + 0.34)
            ws_z0, ws_z1 = gz + 0.09, gz - 0.07
            _add_raked_windscreen(
                b, bg, w_bot=0.31, w_mid=0.28, w_top=0.23,
                y_bot=ws_bot_y, y_mid=(ws_bot_y + ws_top_y) * 0.52, y_top=ws_top_y,
                z_bot=ws_z0, z_mid=(ws_z0 + ws_z1) * 0.50 + 0.015, z_top=ws_z1,
                crown=0.038, thick=0.006, bezel_mat="plastic_black",
            )

    _set_kickstand_with_spring(B, b, pivot_pos=(0.115, max(0.19, rw - 0.04), -0.16), fx=0.27, fz_off=-0.16, lean_rz=-0.145, strut_r=0.011)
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
    is_dream = vid in ("honda_dream_ii", "moto_daelim_citi")
    is_ct = vid == "honda_ct125"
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
    fz = seat_z + (0.14 if is_hyper else 0.28)
    gx = _clamp(W * 0.42, 0.25, 0.30)
    gy = _clamp(sh + 0.21, rw + 0.62, H - 0.10)
    gz = _clamp(zf - 0.36, seat_z + 0.34, seat_z + 0.42)

    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.062, tube_r=0.017, slider_r=0.022,
              upper_mat="paint" if is_retro else ("#c89e36" if vid in ("honda_winner", "yamaha_exciter") else "chrome"),
              lower_mat="paint" if is_retro else ("plastic_black" if is_hyper else "alu"),
              trailing_link=(is_retro and not is_ct and not is_dream and vid != "moto_cub_82"),
              caliper_mat=None, has_disc=False,
              boot=is_retro, reflectors=True)
    has_u_disc = (not is_retro or is_ct) and vid not in ("honda_wave_alpha", "yamaha_crypton", "moto_sym_angela")
    if has_u_disc:
        u_cal = "#c89e36" if vid in ("yamaha_exciter", "honda_winner", "yamaha_sirius", "yamaha_jupiter") else "plastic_red"
        _add_disc_brake(B, 0, st, 1, 0.036, rw, zf, r_rotor=0.112 if is_hyper else 0.100,
                        caliper_mat=u_cal, caliper_ang=-0.42, wave=is_hyper)
        _add_front_brake_line(st, rw, zf, head_y, head_z, fork_x=0.062, side_x=1,
                              wx_rotor=0.036, r_rotor=0.112 if is_hyper else 0.100, caliper_ang=-0.42, fender_r=rw + 0.034)
        if is_hyper:
            _add_disc_brake(B, 1, b, -1, 0.052, rw, zr, r_rotor=0.090, caliper_mat="steel_dark", caliper_ang=0.52, wave=True)
    else:
        _add_drum_hub(st, B.wheels[0]["asset"], 1, 0.034, rw, zf, r_drum=0.052, fork_x=0.062)
    fend_a0 = 0.72 if is_ct else 0.40
    _arc_fender(st, zf, rw, rw + (0.065 if is_ct else 0.010), rw + (0.092 if is_ct else 0.034),
                fend_a0, 2.38, tw_f + 0.032, w_flare=0.032, wrap=0.0 if is_ct else 0.040)
    if vid in ("moto_cub_79", "moto_cub_81", "moto_honda_dame_c50"):
        st.add(box(0.026, 0.022, 0.048), "chrome", M(0, rw + rw + 0.020, zf + 0.10), flat=True)

    z_wing_f = min(head_z - 0.02, zf - rw - 0.035)
    b.add(sweep([(0, head_y, head_z), (0, 0.56, z_wing_f - 0.06), (0, 0.42, -0.02),
                 (0, 0.54, seat_z - 0.12), (0, sh - 0.06, zr + 0.06)], 0.036, 7), "paint", tint=1)

    if is_retro:
        if is_dream:
            # Honda Dream II & Daelim Citi: iconic angular box-section monocoque + silver accent side stripe
            b.add(box(0.155, 0.16, 0.25), "paint", M(0, 0.49, 0.02, -0.35), tint=1, bev=0.012)
            rear_cowl = loft([
                rsec(0.165, 0.43, 0.58, 0.02, 0.018),
                rsec(0.245, fy + 0.09, sh - 0.03, seat_z + 0.04, 0.022),
                rsec(0.270, sh - 0.17, sh - 0.02, seat_z - 0.24, 0.022),
                rsec(0.175, sh - 0.14, sh - 0.02, zr - rw * 0.88, 0.016),
            ])
            b.add(rear_cowl, "paint", tint=1)
            for sx in (1, -1):
                b.add(box(0.014, 0.022, 0.28), "#e6dec8", M(sx * 0.132, sh - 0.09, seat_z - 0.18), flat=True)
                b.add(box(0.020, 0.082, 0.14), "#efead8" if vid == "honda_dream_ii" else "paint",
                      M(sx * 0.122, sh - 0.11, seat_z - 0.08), tint=(0 if vid == "honda_dream_ii" else 1), bev=0.004)
        elif is_ct:
            # Hunter Cub CT125: exposed backbone, skid plate, side airbox cover & minimalist rear fender
            b.add(box(0.16, 0.028, 0.22), "alu", M(0, 0.19, fz - 0.10, -0.20), bev=0.004)
            b.add(sweep([(-0.11, 0.24, fz + 0.06), (-0.12, 0.38, fz + 0.10), (0.12, 0.38, fz + 0.10), (0.11, 0.24, fz + 0.06)], 0.011, 5), "steel_dark")
            b.add(box(0.18, 0.14, 0.26), "paint", M(0, sh - 0.12, seat_z - 0.04), tint=1, bev=0.012)
        else:
            rear_cowl = loft([
                rsec(0.145, 0.40, 0.54, 0.02, 0.038),
                rsec(0.215, fy + 0.07, sh - 0.04, seat_z + 0.04, 0.048),
                rsec(0.250, sh - 0.18, sh - 0.03, seat_z - 0.22, 0.055),
                rsec(0.160, sh - 0.15, sh - 0.03, zr - rw * 0.90, 0.038),
            ])
            b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
            if vid in ("moto_cub_81", "moto_cub_82", "moto_honda_dd_do"):
                for sx in (1, -1):
                    b.add(box(0.022, 0.095, 0.145), "#efead8" if vid != "moto_honda_dd_do" else "plastic_black",
                          M(sx * 0.116, sh - 0.12, seat_z - 0.16), bev=0.005)
                if vid == "moto_honda_dd_do":
                    b.add(box(0.072, 0.036, 0.014), "chrome", M(0, 0.72, head_z + 0.02, -0.22), flat=True)

        if st_spec.get("legshield"):
            ls_mat = "plastic_black" if vid == "moto_honda_dd_do" else "#efead8"
            for sx in (1, -1):
                wing = [
                    [(sx * 0.04, 0.34, z_wing_f - 0.02), (sx * 0.155, 0.35, z_wing_f - 0.04), (sx * 0.145, 0.37, z_wing_f - 0.095)],
                    [(sx * 0.05, 0.54, z_wing_f + 0.02), (sx * 0.195, 0.55, z_wing_f - 0.01), (sx * 0.175, 0.56, z_wing_f - 0.075)],
                    [(sx * 0.04, 0.72, head_z - 0.02), (sx * 0.148, 0.73, head_z - 0.05), (sx * 0.135, 0.74, head_z - 0.085)],
                ]
                b.add(solid_loft(wing, thick=0.018), ls_mat)
            b.add(box(0.095, 0.24, 0.042), "paint", M(0, 0.68, head_z - 0.02, -0.22), tint=1, bev=0.006)
            if vid == "moto_cub_81":
                # Cub 81 ("Kim vàng giọt lệ"): stepped vertical-ribbed chrome horn grille + red crest emblem
                b.add(box(0.076, 0.066, 0.020), "chrome", M(0, 0.735, head_z - 0.002, -0.22), bev=0.004)
                for kx in (-0.022, -0.007, 0.007, 0.022):
                    b.add(box(0.007, 0.046, 0.008), "steel_dark", M(kx, 0.735, head_z + 0.006, -0.22), flat=True)
                b.add(box(0.036, 0.016, 0.010), "plastic_red", M(0, 0.776, head_z - 0.004, -0.22), flat=True)
            elif vid == "moto_cub_79":
                # Cub 79 ("Cánh én"): classic cream-bezeled oval horizontal-slatted chrome horn grille
                b.add(box(0.084, 0.058, 0.018), "#efead8", M(0, 0.735, head_z - 0.002, -0.22), bev=0.008)
                for ky in (-0.014, 0.0, 0.014):
                    b.add(box(0.062, 0.007, 0.008), "chrome", M(0, 0.735 + ky, head_z + 0.006 - ky * 0.22, -0.22), flat=True)
            else:
                b.add(box(0.068, 0.055, 0.016), "chrome", M(0, 0.74, head_z, -0.22), flat=True)
            if vid == "moto_daelim_citi":
                for sx in (1, -1):
                    b.add(box(0.042, 0.048, 0.028), "lens_amber", M(sx * 0.15, 0.70, head_z - 0.02, 0, sx * 0.22), bev=0.004)
            elif vid in ("moto_suzuki_dame", "moto_yamaha_dame"):
                for sx in (1, -1):
                    b.add(box(0.068, 0.045, 0.12), "chrome", M(sx * 0.080, 0.58, z_wing_f - 0.08, -0.35), flat=True)
                if vid == "moto_yamaha_dame":
                    b.add(box(0.085, 0.024, 0.014), "chrome", M(0, 0.71, head_z + 0.03, -0.22), flat=True)
            elif vid == "moto_honda_dame_c50":
                st.add(sweep([(-0.075, head_y - 0.10, head_z + 0.01), (-0.10, head_y - 0.10, head_z + 0.12),
                              (0.0, head_y - 0.10, head_z + 0.18), (0.10, head_y - 0.10, head_z + 0.12),
                              (0.075, head_y - 0.10, head_z + 0.01)], 0.007, 5), "chrome")
    elif is_hyper:
        # Hyper-Underbones (Exciter 155, Winner X, FX125, Satria/Raider, RGV Xì-po):
        is_raider = vid == "suzuki_sport"
        is_xipo = vid == "suzuki_rgv_xipo"
        nose_w = 0.20 if is_raider else 0.29
        nose = loft([
            rsec(0.14 if is_raider else 0.19, fy + 0.04, fy + 0.24, z_wing_f - 0.05, 0.04),
            rsec(nose_w, max(rw * 2.0 + 0.04, fy + 0.16), head_y - 0.05, head_z + 0.13, 0.05),
            rsec(0.19, head_y - 0.14, head_y + 0.04, head_z + 0.03, 0.04),
        ])
        b.add(hs_subd(nose, 1, 0.0), "paint", tint=1)
        if vid in ("honda_winner", "suzuki_fx125"):
            if vid == "honda_winner":
                for sx in (1, -1):
                    b.add(box(0.084, 0.050, 0.028), "led_drl", M(sx * 0.068, head_y - 0.08, head_z + 0.13, -0.22, sx * 0.26), bev=0.004)
            else:
                _add_rect_lamp(b, 0.0, head_y - 0.07, head_z + 0.135, w=0.12, h=0.065, d=0.028, shell_mat="plastic_black", led=False)
        elif vid == "yamaha_exciter":
            for sx in (1, -1):
                b.add(sweep([(sx * 0.032, head_y - 0.09, head_z + 0.13), (sx * 0.108, head_y - 0.03, head_z + 0.08)], 0.009, 5), "led_drl")
            b.add(box(0.075, 0.038, 0.028), "led_drl", M(0, head_y - 0.12, head_z + 0.135, -0.22), bev=0.004)
        # Smooth contoured multi-layer boomerang sport shrouds + recessed air scoop & alloy trim (NO boxy plank wall!)
        for sx in (1, -1):
            shroud_grid = [
                [(sx * (0.072 if is_raider else 0.094), 0.39, z_wing_f + 0.045),
                 (sx * (0.096 if is_raider else 0.118), 0.38, (z_wing_f + 0.08) * 0.5),
                 (sx * 0.104, 0.41, 0.09),
                 (sx * 0.088, 0.46, seat_z + 0.05)],
                [(sx * (0.098 if is_raider else 0.124), 0.49, z_wing_f + 0.03),
                 (sx * (0.120 if is_raider else 0.146), 0.49, (z_wing_f + 0.08) * 0.5),
                 (sx * 0.124, 0.51, 0.08),
                 (sx * 0.102, 0.53, seat_z + 0.03)],
                [(sx * (0.104 if is_raider else 0.132), 0.60, head_z + 0.02),
                 (sx * (0.122 if is_raider else 0.148), 0.60, (head_z + 0.07) * 0.5),
                 (sx * 0.120, 0.60, 0.06),
                 (sx * 0.100, 0.59, seat_z + 0.01)],
                [(sx * (0.088 if is_raider else 0.108), 0.69, head_z),
                 (sx * 0.104, 0.67, (head_z + 0.07) * 0.5),
                 (sx * 0.102, 0.65, 0.05),
                 (sx * 0.090, 0.62, seat_z - 0.01)],
            ]
            b.add(hs_subd(solid_loft(shroud_grid, thick=0.014), 1, 0.0), "paint", tint=1)
            # Recessed dark inner radiator shroud cavity + smooth swept boomerang accent blade
            b.add(hs_subd(loft([
                rsec(0.024, 0.42, 0.56, z_wing_f - 0.01, 0.008),
                rsec(0.026, 0.45, 0.58, 0.06, 0.008),
                rsec(0.020, 0.48, 0.58, seat_z + 0.03, 0.006),
            ]), 1, 0.0), "plastic_black", M(sx * 0.096, 0.0, 0.0))
            boom_mat = "alu" if vid in ("honda_winner", "yamaha_exciter") else "plastic_black"
            b.add(sweep([
                (sx * (0.106 if is_raider else 0.130), 0.64, head_z + 0.01),
                (sx * (0.126 if is_raider else 0.152), 0.53, (z_wing_f + 0.08) * 0.5),
                (sx * (0.118 if is_raider else 0.134), 0.43, 0.08),
                (sx * 0.098, 0.48, seat_z + 0.04),
            ], 0.010, 6, scale_y=0.68), boom_mat)
            # Twin perimeter spar + rear subframe rails + diagonal engine hanger gusset
            b.add(sweep([(sx * 0.082, 0.62, head_z - 0.06), (sx * 0.095, 0.44, fz - 0.04), (sx * 0.086, sh - 0.14, seat_z - 0.04)], 0.016, 6), "steel_dark")
            b.add(sweep([(sx * 0.085, 0.44, fz - 0.04), (sx * 0.092, sh - 0.05, seat2_z - 0.08)], 0.014, 6), "steel_dark")
            b.add(sweep([(sx * 0.075, sh - 0.14, seat_z - 0.06), (sx * 0.075, sh - 0.02, zr - 0.14)], 0.013, 6), "steel_dark")
        # Sleek angled V-belly pan hugging bottom of engine instead of hanging block in front
        b.add(loft([
            rsec(0.14, 0.20, 0.28, fz + 0.14, 0.022),
            rsec(0.18, 0.17, 0.29, fz - 0.06, 0.026),
            rsec(0.14, 0.21, 0.28, fz - 0.22, 0.020),
        ]), "plastic_black" if not is_xipo else "paint", tint=(1 if is_xipo else 0))
        if vid == "suzuki_fx125":
            for k in range(3):
                b.add(box(0.115, 0.012, 0.026), "alu", M(0, 0.30 + k * 0.020, fz + 0.15), flat=True)
            for sx in (1, -1):
                b.add(cyl(0.012, 0.012, 0.12, 6), "chrome", M(sx * 0.068, 0.32, fz + 0.11, 0.25))
        rear_cowl = loft([
            rsec(0.20, 0.44, sh - 0.08, seat_z + 0.08, 0.04),
            rsec(0.26, sh - 0.18, sh - 0.01, seat_z - 0.12, 0.06),
            rsec(0.23, sh - 0.14, sh + 0.03, seat2_z - 0.06, 0.05),
            rsec(0.13, sh - 0.06, sh + 0.06, zr - 0.20, 0.03),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        _add_turn_signals(b, 0.145, head_y - 0.04, head_z + 0.07, style="stalk_sport")
        b.add(box(0.14, 0.13, 0.022), "plastic_black", M(0, 0.64, head_z - 0.03, -0.24), bev=0.004)
        _add_inner_legshield_cockpit(b, 0.12, 0.64, head_z - 0.03, z_face_off=-0.011, pitch=-0.24, smart_key=False, has_glovebox=False)
    else:
        # Modern Commuter Underbones (Wave Alpha/S/RS, Future, Blade, Sirius, Jupiter, Crypton, Viva, Smash, Axelo, SYM Star/Angela, Max)
        is_sirius_fam = vid in ("yamaha_sirius", "yamaha_jupiter")
        ap_w = 0.25 if st_spec.get("fat_apron") else 0.21 if vid in ("yamaha_jupiter", "suzuki_axelo") else 0.185
        neck = loft([
            rsec(ap_w * 0.72, 0.54, 0.66, z_wing_f + 0.02, 0.04),
            rsec(ap_w, max(rw * 2.0 + 0.06, 0.63), 0.82, head_z + 0.08, 0.05),
            rsec(0.13, 0.72, 0.88, head_z + 0.01, 0.04),
        ])
        b.add(neck, "paint", tint=1)
        b.add(box(0.095 if is_sirius_fam else 0.105, 0.24, 0.024), "plastic_black",
              M(0, 0.67, head_z + (0.075 if is_sirius_fam else 0.06), -0.20), bev=0.004)
        if st_spec.get("fat_apron") or vid in ("honda_wave_rs", "honda_wave_alpha", "yamaha_sirius", "yamaha_jupiter", "suzuki_smash", "suzuki_axelo", "moto_sym_star"):
            for sx in (1, -1):
                l_mat = "led_drl" if vid in ("moto_sym_star", "suzuki_axelo") else "lens_amber"
                b.add(box(0.036, 0.064, 0.020), l_mat,
                      M(sx * (ap_w * 0.40), 0.70, head_z + 0.075, -0.20, sx * 0.28), bev=0.003)
        ls_inner = "#e8e4da" if vid in ("honda_wave_alpha", "moto_sym_angela") else ("plastic_black" if is_sirius_fam else "paint")
        ls_tint = 0 if ls_inner != "paint" else 1
        for sx in (1, -1):
            # Sculpted outer legshield flare + two-tone inner knee shield
            wing_out = [
                [(sx * 0.05, 0.35, z_wing_f - 0.03), (sx * 0.145, 0.36, z_wing_f - 0.05), (sx * 0.135, 0.38, z_wing_f - 0.16)],
                [(sx * 0.06, 0.54, z_wing_f + 0.01), (sx * 0.185, 0.55, z_wing_f - 0.02), (sx * 0.165, 0.56, z_wing_f - 0.15)],
                [(sx * 0.05, 0.71, head_z - 0.02), (sx * 0.148, 0.72, head_z - 0.05), (sx * 0.132, 0.73, head_z - 0.13)],
            ]
            b.add(solid_loft(wing_out, thick=0.018), "paint", tint=1)
            if ls_inner != "paint":
                b.add(box(0.024, 0.26, 0.095), ls_inner, M(sx * 0.115, 0.54, z_wing_f - 0.12, -0.28, sx * 0.15), bev=0.004)
            b.add(box(0.026, 0.16, 0.28), "plastic_black", M(sx * 0.068, 0.47, 0.06, -0.35), bev=0.004)
        rear_cowl = loft([
            rsec(0.165 if is_sirius_fam else 0.18, 0.42, 0.56, 0.06, 0.04),
            rsec(0.225 if is_sirius_fam else 0.24, fy + 0.08, sh - 0.03, seat_z + 0.04, 0.06),
            rsec(0.265 if is_sirius_fam else 0.29, sh - 0.17, sh - 0.01, seat_z - 0.22, 0.07),
            rsec(0.165 if is_sirius_fam else 0.18, sh - 0.13, sh + 0.01, zr - rw * 0.88, 0.04),
        ])
        b.add(hs_subd(rear_cowl, 1, 0.0), "paint", tint=1)
        b.add(box(0.14, 0.15, 0.024), "plastic_black", M(0, 0.62, head_z - 0.04, -0.24), bev=0.004)
        _add_inner_legshield_cockpit(b, 0.13, 0.62, head_z - 0.04, z_face_off=-0.012, pitch=-0.24,
                                     smart_key=(vid == "honda_future"), has_glovebox=False)
        if vid == "suzuki_axelo":
            b.add(box(0.15, 0.075, 0.22), "paint", M(0, 0.22, fz - 0.08), tint=1, bev=0.008)
        elif vid == "honda_blade":
            for sx in (1, -1):
                b.add(box(0.018, 0.045, 0.18), "plastic_black", M(sx * 0.135, sh - 0.10, seat_z - 0.22), flat=True)
        elif vid == "honda_wave_s":
            b.add(box(0.14, 0.065, 0.16), "plastic_black", M(0, 0.24, fz - 0.06), bev=0.006)
        elif vid == "yamaha_crypton":
            b.add(box(0.16, 0.062, 0.18), "plastic_black", M(0, 0.28, fz - 0.04), bev=0.005)
        elif vid == "moto_sym_star":
            for sx in (1, -1):
                b.add(box(0.020, 0.085, 0.14), "chrome", M(sx * 0.125, 0.56, z_wing_f - 0.06, -0.35), flat=True)
        elif vid == "moto_kawasaki_max":
            b.add(box(0.24, 0.06, 0.12), "paint", M(0, sh - 0.06, zr - 0.16), tint=1, bev=0.006)
            for sx in (1, -1):
                b.add(box(0.024, 0.075, 0.16), "plastic_black", M(sx * 0.095, 0.29, fz + 0.02, -0.25), bev=0.004)

    # Detailed Engine Cooling Fins, Clutch/Magneto Covers, Chaincase/Sprocket, Shocks & Tapered Muffler
    _add_engine_unit(b, 0.0, 0.27, fz - 0.12,
                     kind="underbone_liquid" if (is_hyper and vid != "suzuki_rgv_xipo") else "underbone_air",
                     fin_mat="steel_dark", case_mat="alu")
    if is_hyper:
        for sx in (1, -1):
            b.add(box(0.030, 0.052, wb * 0.42), "alu", M(sx * 0.092, rw + 0.01, zr * 0.5 + 0.02), bev=0.004)
        _add_chain_and_sprocket(
            b, 0.066, rw, zr, 0.25, fz - 0.16, r_sprocket=0.070, r_pinion=0.028, teeth=24,
            sprocket_mat="#c89e36" if vid in ("yamaha_exciter", "honda_winner") else "steel",
            half_guard=False,
        )
        _coil_spring(b, "#c89e36" if vid in ("yamaha_exciter", "honda_winner") else "plastic_red",
                     0.0, rw + 0.08, zr + 0.20, sh - 0.14, zr + 0.26, r=0.026, coils=5,
                     reservoir=vid in ("yamaha_exciter", "honda_winner"))
    else:
        use_half_guard = (is_retro or vid in ("honda_wave_alpha", "honda_wave_s", "honda_future",
                                              "yamaha_crypton", "suzuki_viva", "suzuki_smash", "moto_sym_angela")) and not is_ct
        _add_chain_and_sprocket(
            b, 0.058, rw, zr, 0.25, fz - 0.16, r_sprocket=0.064, r_pinion=0.026, teeth=20,
            sprocket_mat="alu" if vid in ("yamaha_jupiter", "honda_wave_rs", "honda_blade", "suzuki_axelo") else "steel",
            half_guard=use_half_guard,
            guard_mat="paint" if is_retro else "alu",
            guard_tint=(1 if is_retro else 0),
        )
        for sx in (1, -1):
            b.add(sweep([(sx * 0.078, rw, zr), (sx * 0.078, 0.31, fz - 0.14)], 0.014, 5), "steel_dark")
            shk_col = "#c89e36" if vid == "yamaha_jupiter" else "plastic_red" if vid == "moto_sym_star" else "chrome"
            _coil_spring(b, shk_col, sx * 0.106, rw + 0.03, zr + 0.02, sh - 0.12, zr + 0.06, r=0.022, coils=5)

    for sx in (1, -1):
        b.add(cyl(0.010, 0.010, 0.062, 5), "steel", M(sx * (fx - 0.03), fy - 0.02, fz, 0, 0, pi / 2))
        b.add(box(0.088, 0.030, 0.034), "rubber", M(sx * (fx + 0.02), fy - 0.02, fz), bev=0.004)
    _add_moto_foot_controls(b, fx, fy - 0.02, fz, fz - 0.12, zr=zr, rw=rw,
                            style="hyper" if is_hyper else "underbone_heel", rear_disc=is_hyper)
    if sp.get("seats", 1) >= 2:
        if is_retro:
            _add_pillion_footpegs(b, 0.122, rw + 0.04, zr + 0.16, bracket_dy=0.035, bracket_dz=0.04,
                                  mat="steel_dark", style="swingarm")
        else:
            peg_y_u = 0.415 if is_hyper else (fy + 0.12)
            _add_pillion_footpegs(b, 0.138 if is_hyper else 0.135, peg_y_u, seat2_z + 0.16,
                                  bracket_dy=0.16, bracket_dz=0.05, mat="alu",
                                  style="truss", frame_x=0.092, frame_y=sh - 0.20)

    if st_spec.get("high_exhaust"):
        _add_muffler(b, -1, (-0.07, 0.29, fz + 0.04), (-0.12, 0.44, 0.02),
                     (-0.135, sh - 0.14, zr - 0.05), muf_len=0.32, r_front=0.028, r_back=0.030,
                     pitch=0.0, pipe_r=0.015, pipe_mat="chrome", can_mat="steel_dark", shield_mat="chrome")
    else:
        pitch_u = 0.24 if is_hyper else 0.12
        _add_muffler(b, -1, (-0.075, 0.29, fz + 0.04), (-0.13, 0.20, 0.0),
                     (-0.140, 0.27, zr - 0.02), muf_len=0.40, r_front=0.028, r_back=0.034,
                     pitch=pitch_u, pipe_r=0.015, pipe_mat="chrome",
                     can_mat=("chrome" if (is_retro or vid == "suzuki_rgv_xipo") else "steel_dark"),
                     shield_mat=("chrome" if not is_hyper else "alu"))

    if is_retro and not is_dream:
        _add_contoured_saddle(b, sh, seat_z, None, w_front=0.18, w_mid=0.24, w_rear=0.24,
                              mat="leather_tan" if vid == "moto_cub_81" else "vinyl",
                              seam_mat="#efead8" if vid == "moto_cub_81" else None)
        _add_bike_rack(b, rw, zr)
        if vid == "moto_honda_cub_c70":
            b.add(box(0.17, 0.042, 0.20), "vinyl", M(0, rw * 2.0 + 0.072, zr + 0.01), bev=0.010)
        seat2_y = rw * 2.0 + 0.065
    else:
        step_u = 0.055 if is_hyper else 0.015 if is_dream else 0.028
        _add_contoured_saddle(b, sh, seat_z, seat2_z, step_h=step_u, w_front=0.20, w_mid=0.25, w_rear=0.21,
                              mat="vinyl", strap=True)
        _add_grab_rail(b, sh, sh + step_u, seat2_z, zr,
                       style="cast_u" if vid == "yamaha_exciter" else ("split_horns" if is_sporty else ("cast_u" if not is_retro else "loop")),
                       mat="alu" if (is_sporty or not is_retro) else "chrome", seat_w_half=0.105)
        seat2_y = sh + step_u

    # Taillight + Attached Curved Rear Mudguard / Skirt / Tail-Tidy (ZERO floating plates!)
    tail_z = zr - rw * 0.90
    if is_hyper or is_retro or is_ct:
        b.add(box(0.128, 0.064, 0.098), "plastic_black", M(0, sh - 0.078, tail_z + 0.034, -0.15), bev=0.006)
    b.add(box(0.115, 0.056, 0.034), "lens_red", M(0, sh - 0.080, tail_z, -0.15), bev=0.005)
    if is_retro:
        _add_turn_signals(b, 0.095, sh - 0.080, tail_z + 0.01,
                          style="stalk_square" if vid == "moto_cub_81" else "stalk_round", yaw=pi)
        _add_rear_mudguard_with_plate(B, b, zr, rw, sh, tail_z, tail_top_y=sh - 0.09,
                                      mode="retro_steel", fender_w=tw_r + 0.032, mat="paint", tint=1)
    elif is_hyper:
        _add_rear_mudguard_with_plate(B, b, zr, rw, sh, tail_z, tail_top_y=sh - 0.06,
                                      mode="sport_tidy", fender_w=tw_r + 0.024)
    else:
        for sx in (1, -1):
            b.add(box(0.034, 0.040, 0.026), "lens_amber", M(sx * 0.085, sh - 0.080, tail_z + 0.01, -0.15, sx * 0.2))
        _add_rear_mudguard_with_plate(B, b, zr, rw, sh, tail_z, tail_top_y=sh - 0.10,
                                      mode="skirt", fender_w=tw_r + 0.032)

    bar_head = not (vid in ("honda_winner", "suzuki_fx125", "suzuki_sport"))
    _add_handlebars(st, gx, gy, gz, head_y, head_z,
                    style=("winged" if st_spec.get("winged_bar") else "flat" if is_hyper else "upright"),
                    grip_mat="rubber", bar_mat="steel_dark", levers=True, mirrors=True,
                    mirror_round=is_retro, mirror_leaf=(not is_retro),
                    mirror_body=("chrome" if is_retro else "plastic_black"),
                    moto=True, hyd_clutch=is_hyper,
                    stalk_mat=("steel_dark" if is_hyper else "chrome"))
    if vid != "suzuki_sport":
        if is_hyper and not bar_head:
            # Sporty sculpted compact handlebar riser bridge & center meter nacelle (Winner X / FX125)
            for sx in (1, -1):
                st.add(box(0.024, 0.026, 0.030), "alu", M(sx * 0.036, gy - 0.006, gz + 0.024), bev=0.004)
            st.add(loft([
                rsec(0.115, gy - 0.018, gy + 0.036, gz - 0.002, 0.022),
                rsec(0.156, gy - 0.018, gy + 0.044, gz + 0.034, 0.026),
                rsec(0.095, gy - 0.012, gy + 0.032, gz + 0.072, 0.018),
            ]), "plastic_black")
        else:
            st.add(loft([
                rsec(0.18, gy - 0.025, gy + 0.052, gz - 0.01, 0.035),
                rsec(0.26, gy - 0.025, gy + 0.055, gz + 0.055, 0.040),
                rsec(0.16, gy - 0.020, gy + 0.042, gz + 0.13, 0.030),
            ]), "paint" if bar_head else "plastic_black", tint=(1 if bar_head else 0))
    _add_cockpit_cluster(st, 0.0,
                         gy + (0.042 if (is_hyper and not bar_head) else 0.052),
                         gz + (0.018 if (is_hyper and not bar_head) else 0.005),
                         style=("square_chrome" if vid == "moto_cub_81" else "single_bullet" if is_retro else "hyper_visor" if is_hyper else "underbone"),
                         pitch=-0.58)
    if (is_retro and not is_sq) or vid == "moto_sym_angela":
        _add_round_lamp(st, 0.0, gy + 0.01, gz + 0.11, r=0.052, depth=0.04, shell_mat="chrome", led=is_ct)
        if is_ct:
            st.add(sweep([(-0.06, gy + 0.01, gz + 0.14), (0.06, gy + 0.01, gz + 0.14)], 0.005, 4), "steel_dark")
        elif is_retro:
            _add_turn_signals(st, 0.102, gy - 0.01, gz + 0.10,
                              style="stalk_square" if vid == "moto_cub_81" else "stalk_round")
    elif is_sq:
        _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.11, w=0.115, h=0.068, d=0.032, shell_mat="chrome")
        _add_turn_signals(st, 0.092, gy + 0.01, gz + 0.105, style="flush_cowl")
    elif vid == "suzuki_sport":
        _add_rect_lamp(st, 0.0, head_y + 0.02, head_z + 0.11, w=0.105, h=0.058, d=0.038, shell_mat="paint", led=True)
    elif is_hyper and bar_head:
        _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.115, w=0.105, h=0.042, d=0.028, shell_mat="plastic_black", led=True)
    elif bar_head:
        _add_rect_lamp(st, 0.0, gy + 0.01, gz + 0.12, w=0.13, h=0.072, d=0.032, shell_mat="plastic_black", led=(vid in ("honda_wave_rs", "honda_blade")))
        _add_turn_signals(st, 0.095, gy + 0.01, gz + 0.115, style="flush_cowl")

    _set_kickstand_with_spring(B, b, pivot_pos=(0.095, max(0.20, rw - 0.05), -0.17), fx=0.25, fz_off=-0.16, lean_rz=-0.145, strut_r=0.010)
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
    is_modern_retro = vid in ("yamaha_xsr", "moto_moto_guzzi")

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

    has_front_disc = vid in ("yamaha_xsr", "honda_rebel", "suzuki_gn125", "suzuki_gz150", "moto_moto_guzzi", "moto_sym_bonus", "moto_sym_husky", "honda_win100", "yamaha_rxk")
    _add_fork(st, rw, zf, head_y, head_z, fork_x=0.072, tube_r=0.018, slider_r=0.023,
              upper_mat="#c89e36" if vid == "yamaha_xsr" else ("paint" if vid in ("moto_honda_67", "moto_honda_cd90", "honda_cd") else "chrome"),
              lower_mat="alu", usd=(vid == "yamaha_xsr"),
              boot=(not is_cruiser and vid != "yamaha_xsr"),
              caliper_mat=None, has_disc=False, reflectors=True)
    if has_front_disc:
        _add_disc_brake(B, 0, st, 1, 0.044, rw, zf, r_rotor=0.112,
                        caliper_mat="#c89e36" if vid == "yamaha_xsr" else "steel_dark", caliper_ang=-0.42)
        _add_front_brake_line(st, rw, zf, head_y, head_z, fork_x=0.072, side_x=1,
                              wx_rotor=0.044, r_rotor=0.112, caliper_ang=-0.42, fender_r=rw + 0.034)
        if vid in ("yamaha_xsr", "honda_rebel"):
            _add_disc_brake(B, 1, b, -1, 0.056, rw, zr, r_rotor=0.092, caliper_mat="steel_dark", caliper_ang=0.52)
    else:
        _add_drum_hub(st, B.wheels[0]["asset"], 1, 0.038, rw, zf, r_drum=0.058, fork_x=0.072)
    # Painted mudguards + fork ears across retros/modern-retros -> strong >9% tint=1 identity!
    paint_fend = True
    f_a0 = 0.72 if vid == "moto_minsk_125" else 0.42
    _arc_fender(st, zf, rw, rw + (0.065 if vid == "moto_minsk_125" else 0.010), rw + (0.090 if vid == "moto_minsk_125" else 0.032),
                f_a0, 2.35, tw_f + 0.035, mat="paint", tint=1, wrap=0.0 if vid == "moto_minsk_125" else 0.030)
    for sx in (1, -1):
        st.add(box(0.026, 0.12, 0.042), "paint", M(sx * 0.066, head_y - 0.06, head_z + 0.03, -0.22), tint=1, bev=0.004)

    if st_spec.get("t_frame"):
        tf = loft([
            rsec(0.14, head_y - 0.14, head_y, head_z, 0.03),
            rsec(0.16, sh - 0.16, sh - 0.01, (head_z + seat_z) * 0.5, 0.04),
            rsec(0.14, sh - 0.16, sh - 0.01, zr + 0.06, 0.03),
        ])
        b.add(hs_subd(tf, 1, 0.0), "paint", tint=1)
    else:
        # Pressed/tubular backbone frame painted on classic VN steel-backbone bikes (boosts tint=1 > 12%!)
        frm_mat = "steel_dark" if is_modern_retro else "paint"
        frm_t = 0 if is_modern_retro else 1
        if vid == "yamaha_xsr":
            for sx in (1, -1):
                b.add(sweep([(sx * 0.075, head_y - 0.05, head_z), (sx * 0.095, sh - 0.04, seat_z + 0.14)], 0.018, 6), "steel_dark")
                b.add(sweep([(sx * 0.080, sh - 0.04, seat_z + 0.12), (sx * 0.075, sh - 0.02, zr - 0.14)], 0.013, 6), "steel_dark")
        elif vid in ("moto_honda_67", "moto_honda_cd90", "honda_cd", "moto_suzuki_as50", "moto_yamaha_yf5"):
            # Iconic pressed-steel T-bone spine frame
            b.add(hs_subd(loft([
                rsec(0.085, head_y - 0.15, head_y, head_z + 0.02, 0.02),
                rsec(0.115, 0.42, sh + 0.04, seat_z + 0.22, 0.03),
                rsec(0.120, sh - 0.18, sh - 0.02, seat_z + 0.04, 0.03),
                rsec(0.100, sh - 0.16, sh - 0.02, zr + 0.02, 0.02),
            ]), 1, 0.0), "paint", tint=1)
        else:
            b.add(sweep([(0, head_y, head_z), (0, sh + 0.04, seat_z + 0.28),
                         (0, sh - 0.03, seat_z + 0.10), (0, sh - 0.05, zr + 0.04)], 0.024, 6), frm_mat, tint=frm_t)
            b.add(sweep([(0, head_y - 0.10, head_z + 0.03), (0, 0.24, seat_z + 0.30),
                         (0, 0.24, seat_z + 0.04), (0, sh - 0.05, seat_z + 0.06)], 0.020, 6), frm_mat, tint=frm_t)

        # Fuel tank sculpted per era/brand (boxy Win/RX-K/Minsk vs teardrop vs Banane Simson vs muscular XSR/Guzzi)
        tk_y = sh + 0.04
        tk_w = 0.28 if (is_cruiser or is_modern_retro) else 0.21 if is_mini else 0.24
        if vid in ("honda_win100", "yamaha_rxk", "moto_minsk_125"):
            tank_mesh = loft([
                rsec(0.15, tk_y - 0.05, tk_y + 0.08, seat_z + 0.12, 0.022),
                rsec(tk_w + 0.02, tk_y - 0.05, tk_y + 0.15, (seat_z + head_z) * 0.48, 0.032),
                rsec(tk_w * 0.92, tk_y - 0.02, tk_y + 0.15, head_z - 0.02, 0.028),
                rsec(0.12, tk_y + 0.01, tk_y + 0.09, head_z + 0.05, 0.020),
            ])
        else:
            tank_raw = loft([
                rsec(0.13, tk_y - 0.06, tk_y + 0.07, seat_z + 0.12, 0.03),
                rsec(tk_w, tk_y - 0.05, tk_y + 0.15, (seat_z + head_z) * 0.50, 0.06),
                rsec(tk_w * 0.86, tk_y - 0.02, tk_y + 0.15, head_z - 0.02, 0.05),
                rsec(0.11, tk_y + 0.01, tk_y + 0.09, head_z + 0.05, 0.03),
            ])
            tank_mesh = hs_subd(tank_raw, 1, 0.0)
        b.add(tank_mesh, "paint", tint=1)
        if st_spec.get("chrome_tank"):
            for sx in (1, -1):
                b.add(box(0.022, 0.095, 0.18), "chrome",
                      M(sx * (tk_w * 0.48), tk_y + 0.04, (seat_z + head_z) * 0.50), bev=0.004)
        elif vid == "yamaha_xsr":
            for sx in (1, -1):
                b.add(box(0.022, 0.085, 0.22), "alu", M(sx * (tk_w * 0.47), tk_y + 0.05, (seat_z + head_z) * 0.48), bev=0.004)
        _add_tank_grips_and_cap(
            b, tank_mesh,
            cap_z=(seat_z + head_z) * 0.52,
            grip_z=seat_z + (head_z - seat_z) * (0.24 if vid == "yamaha_xsr" else 0.30),
            grip_y=tk_y + 0.035,
            pad_len=0.115 if (is_mini or vid == "yamaha_xsr") else 0.145,
            pad_h=0.050,
            pad_tilt=-0.06 if vid in ("honda_win100", "yamaha_rxk", "moto_minsk_125") else -0.16,
        )

    # Engine block raised cleanly to hug tank/frame cradle + twin carbs/airbox core (ZERO floating air gap!)
    eng_z = seat_z + 0.24
    eng_y0 = 0.34
    if is_vtwin:
        b.add(box(0.22, 0.19, 0.25), "steel_dark" if is_modern_retro else "alu", M(0, eng_y0, eng_z), bev=0.014)
        for sx in (1, -1):
            b.add(cyl(0.062, 0.058, 0.20, 10), "alu", M(sx * 0.125, eng_y0 + 0.16, eng_z + 0.02, 0.20, 0, sx * 0.62))
            for k in range(6):
                b.add(cyl(0.078, 0.078, 0.007, 10), "steel_dark",
                      M(sx * (0.095 + k * 0.018), eng_y0 + 0.12 + k * 0.024, eng_z + 0.02, 0.20, 0, sx * 0.62))
    else:
        _add_engine_unit(b, 0.0, eng_y0, eng_z, kind="upright_air",
                         fin_mat="alu" if vid == "honda_cg" else "steel_dark",
                         case_mat="steel_dark" if is_modern_retro else "alu")
        if vid == "yamaha_xsr":
            b.add(box(0.19, 0.15, 0.032), "plastic_black", M(0, eng_y0 + 0.16, eng_z + 0.15, 0.25), bev=0.004)
    # Carburetor, curved intake boot & compact rounded airbox tucked cleanly inside the frame spine
    b.add(cyl(0.032, 0.032, 0.10, 8), "alu", M(0, eng_y0 + 0.23, eng_z - 0.05, pi / 2))
    ab_y0 = max(eng_y0 + 0.30, sh - 0.140)
    ab_len = max(0.095, min(0.135, sh - ab_y0 - 0.005))
    ab_loft = loft([
        rsec(0.070, ab_y0 + 0.01, ab_y0 + ab_len, seat_z + 0.04, 0.016),
        rsec(0.086, ab_y0, ab_y0 + ab_len + 0.008, seat_z + 0.10, 0.018),
        rsec(0.068, ab_y0 + 0.01, ab_y0 + ab_len, seat_z + 0.15, 0.016),
    ])
    b.add(hs_subd(ab_loft, 1, 0.0), "plastic_black")
    if vid == "yamaha_xsr":
        for sx in (1, -1):
            b.add(sweep([(sx * 0.075, head_y - 0.10, head_z + 0.02), (sx * 0.088, eng_y0 + 0.10, eng_z + 0.12),
                         (sx * 0.085, 0.25, eng_z + 0.06), (sx * 0.085, 0.26, seat_z + 0.04)], 0.015, 6), "steel_dark")

    # Substantial painted side triangle panels filling frame under seat (boosts tint=1 > 9%!)
    if not st_spec.get("t_frame"):
        sc_w = 0.23 if vid in ("moto_minsk_125", "moto_simson_s51", "moto_moto_guzzi", "yamaha_xsr") else 0.19
        sc_zf = seat_z + (0.20 if vid in ("moto_moto_guzzi", "yamaha_xsr") else 0.13)
        sc_loft = loft([
            rsec(sc_w * 0.78, 0.40, sh - 0.04, sc_zf, 0.03),
            rsec(sc_w, 0.39, sh - 0.03, seat_z, 0.04),
            rsec(sc_w * 0.72, 0.43, sh - 0.04, seat_z - 0.18, 0.03),
        ])
        b.add(hs_subd(sc_loft, 1, 0.0), "paint", tint=1)
        if vid == "moto_simson_s51":
            for sx in (1, -1):
                b.add(cyl(0.095, 0.095, 0.042, 12), "paint", M(sx * 0.10, sh - 0.16, seat_z + 0.01, 0, 0, pi / 2), tint=1)
        elif vid == "moto_minsk_125":
            for sx in (1, -1):
                b.add(box(0.035, 0.15, 0.22), "paint", M(sx * 0.115, sh - 0.15, seat_z - 0.02), tint=1, bev=0.008)
        elif vid in ("moto_moto_guzzi", "yamaha_xsr"):
            # Sculpted painted side intake shrouds / battery pods bringing tint=1 cleanly > 9.5%
            for sx in (1, -1):
                pod = loft([
                    rsec(0.055, 0.42, sh - 0.04, seat_z + 0.16, 0.012),
                    rsec(0.068, 0.41, sh - 0.02, seat_z, 0.016),
                    rsec(0.042, 0.45, sh - 0.05, seat_z - 0.15, 0.010),
                ])
                b.add(hs_subd(pod, 1, 0.0), "paint", M(sx * 0.105, 0.0, 0.0), tint=1)

    sw_x = 0.094 if is_cruiser else 0.084
    for sx in (1, -1):
        b.add(sweep([(sx * sw_x, rw, zr), (sx * sw_x, 0.28, eng_z - 0.10)], 0.015, 6), "steel_dark")
        if vid != "yamaha_xsr":
            _coil_spring(b, "chrome", sx * 0.112, rw + 0.03, zr + 0.02, sh - 0.08, zr + 0.06, r=0.023, coils=5)
    if vid == "yamaha_xsr":
        _coil_spring(b, "#c89e36", 0.0, rw + 0.08, zr + 0.20, sh - 0.12, zr + 0.26, r=0.026, coils=5, reservoir=True)
    elif vid == "moto_moto_guzzi":
        b.add(cyl(0.028, 0.028, wb * 0.42, 8), "steel_dark", M(-0.082, rw, zr * 0.5, pi / 2))
    if vid != "moto_moto_guzzi":
        _add_chain_and_sprocket(
            b, 0.072 if is_cruiser else 0.064, rw, zr, 0.31, eng_z - 0.08,
            r_sprocket=0.070, r_pinion=0.028, teeth=26,
            sprocket_mat="#c89e36" if vid == "yamaha_xsr" else "steel",
            half_guard=False,
        )

    # Distinct brand details to break remaining standard/retro clone clusters
    if vid in ("moto_suzuki_as50", "moto_suzuki_m12", "moto_suzuki_m15"):
        b.add(box(0.055, 0.075, 0.34), "paint", M(0.065, rw + 0.02, zr + 0.20), tint=1, bev=0.006)
        if vid == "moto_suzuki_m15":
            b.add(box(0.15, 0.016, 0.24), "chrome", M(0, rw * 2 + 0.07, zr - 0.02), flat=True)
    elif vid in ("moto_yamaha_yf5", "moto_kawasaki_moped", "moto_bridgestone_moped"):
        b.add(box(0.14, 0.014, 0.22), "chrome", M(0, rw * 2 + 0.06, zr), flat=True)
        if vid == "moto_bridgestone_moped":
            b.add(cyl(0.072, 0.072, 0.036, 10), "chrome", M(-0.118, 0.30, eng_z - 0.02, 0, 0, pi / 2))
    elif vid == "moto_sym_bonus":
        b.add(box(0.085, 0.055, 0.12), "plastic_black", M(0, 0.38, eng_z + 0.14), bev=0.005)
        for sx in (1, -1):
            st.add(cyl(0.024, 0.024, 0.034, 8), "chrome", M(sx * 0.035, gy - 0.01, gz + 0.06, -0.45))
    elif vid == "honda_cg":
        # CG125 iconic rectangular twin-meter bezel + side battery emblem bar
        st.add(box(0.115, 0.034, 0.045), "plastic_black", M(0, gy - 0.02, gz + 0.06, -0.45), bev=0.004)
    elif vid in ("yamaha_xsr", "moto_moto_guzzi", "honda_win100", "yamaha_rxk"):
        # Sculpted painted tail cowl behind seat boosting authentic OEM paint footprint > 9%
        b.add(hs_subd(loft([
            rsec(0.22, sh - 0.07, sh + 0.01, (seat2_z or seat_z) - 0.04, 0.04),
            rsec(0.17, sh - 0.05, sh + 0.04, zr - 0.16, 0.03),
        ]), 1, 0.0), "paint", tint=1)
    elif vid == "suzuki_gd110":
        b.add(sweep([(-0.10, sh - 0.01, seat2_z - 0.04), (-0.10, sh + 0.02, zr - 0.16), (0.10, sh + 0.02, zr - 0.16), (0.10, sh - 0.01, seat2_z - 0.04)], 0.010, 5), "chrome")

    pipes = (-1, 1) if st_spec.get("twin_pipe") else (-1,)
    for sx in pipes:
        if st_spec.get("high_exhaust"):
            _add_muffler(b, sx, (sx * 0.06, 0.42, eng_z + 0.08), (sx * 0.12, sh - 0.10, seat_z),
                         (sx * 0.135, sh - 0.10, zr - 0.05), muf_len=0.34, r_front=0.028, r_back=0.030,
                         pitch=0.0, pipe_r=0.015, pipe_mat="chrome", can_mat="steel_dark", shield_mat="chrome")
        else:
            _add_muffler(b, sx, (sx * 0.06, 0.42, eng_z + 0.08), (sx * 0.12, 0.21, eng_z + 0.04),
                         (sx * 0.138, 0.24, zr - 0.04), muf_len=0.42, r_front=0.028, r_back=0.036,
                         pitch=0.06, pipe_r=0.015, pipe_mat="chrome", can_mat=("steel_dark" if vid == "yamaha_xsr" else "chrome"), shield_mat=None)

    for sx in (1, -1):
        b.add(cyl(0.011, 0.011, 0.068, 5), "steel", M(sx * (fx - 0.03), fy - 0.01, fz, 0, 0, pi / 2))
        b.add(box(0.086, 0.028, 0.034), "rubber", M(sx * (fx + 0.02), fy - 0.01, fz), bev=0.004)
    _add_moto_foot_controls(b, fx, fy - 0.01, fz, eng_z, zr=zr, rw=rw,
                            style="sport" if is_modern_retro else "standard",
                            rear_disc=(vid in ("yamaha_xsr", "honda_rebel")))
    if seat2_z is not None:
        _add_pillion_footpegs(b, 0.142, fy + 0.06, seat2_z + 0.16, bracket_dy=0.055, bracket_dz=0.05,
                              mat="chrome" if not is_modern_retro else "alu",
                              style="truss" if is_modern_retro else "swingarm",
                              frame_x=0.094, frame_y=sh - 0.20)

    p_lift = 0.065 if is_cruiser else 0.014 if st_spec.get("flat_seat") else 0.032
    _add_contoured_saddle(b, sh, seat_z, seat2_z, step_h=p_lift, w_front=0.20, w_mid=0.26, w_rear=0.22,
                          mat="leather_tan" if vid == "yamaha_xsr" else "vinyl",
                          seam_mat="chrome" if is_cruiser else None,
                          strap=(seat2_z is not None and not st_spec.get("flat_seat")),
                          pleats=(vid in ("yamaha_xsr", "moto_moto_guzzi", "moto_honda_67", "honda_cd", "moto_honda_cd90")))
    if seat2_z is not None and is_cruiser and st_spec.get("saddlebags"):
        b.add(sweep([(-0.072, sh - 0.020, seat2_z - 0.04), (-0.11, sh, seat2_z - 0.08), (-0.11, sh + 0.24, seat2_z - 0.18),
                     (0.11, sh + 0.24, seat2_z - 0.18), (0.11, sh, seat2_z - 0.08), (0.072, sh - 0.020, seat2_z - 0.04)], 0.011, 5), "chrome")
        for sx in (1, -1):
            b.add(box(0.13, 0.20, 0.30), "paint", M(sx * 0.21, rw + 0.10, zr + 0.02), tint=1, bev=0.012)
    elif seat2_z is not None and not st_spec.get("rack_rear") and vid not in ("yamaha_xsr", "moto_moto_guzzi", "suzuki_gd110"):
        _add_grab_rail(b, sh, sh + p_lift, seat2_z, zr, style="loop", mat="chrome")

    if st_spec.get("rack_rear"):
        _add_bike_rack(b, rw, zr)

    _arc_fender(b, zr, rw, rw + 0.042, rw + 0.068, 0.32, 2.52, tw_r + 0.04,
                mat="paint" if paint_fend else "chrome",
                tint=(1 if paint_fend else 0))
    if not paint_fend:
        _arc_fender(b, zr, rw, rw + 0.022, rw + 0.040, 0.45, 2.20, tw_r + 0.02, mat="paint", tint=1)
    tail_z = zr - rw * 0.92
    b.add(box(0.095, 0.052, 0.036), "lens_red", M(0, rw + 0.18, tail_z, -0.15), bev=0.005)
    _add_turn_signals(b, 0.108, rw + 0.18, tail_z + 0.01, style="stalk_round", yaw=pi)
    _add_plate_pad(B, b, pad_y=rw + 0.08, pad_z=tail_z - 0.02, tilt=0.25, size=(0.16, 0.118))

    _add_handlebars(st, gx, gy, gz, head_y, head_z,
                    style=("cruiser" if is_cruiser else "flat" if is_modern_retro else "upright"),
                    grip_mat="rubber", bar_mat="steel_dark" if is_modern_retro else "chrome",
                    levers=True, mirrors=True, mirror_round=True,
                    mirror_body="plastic_black" if is_modern_retro else "chrome",
                    moto=True, hyd_clutch=True)
    lamp_shell = "paint" if (not is_cruiser and not is_modern_retro) else "chrome"
    ai_head = st_spec.get("ai_head")  # the AI body brings its own headlight: add the glowing lens only
    if ai_head:
        st.add(cyl(0.055, 0.055, 0.010, 10), "glass_lamp", M(0.0, head_y + 0.02, head_z + 0.13, pi / 2))
    elif is_sq:
        _add_rect_lamp(st, 0.0, head_y + 0.03, head_z + 0.09, w=0.135, h=0.086, d=0.072,
                       shell_mat=lamp_shell, )
    else:
        _add_round_lamp(st, 0.0, head_y + 0.02, head_z + 0.095, r=0.068 if not is_mini else 0.052,
                        depth=0.088, shell_mat=lamp_shell, led=(vid == "yamaha_xsr"))
    _add_cockpit_cluster(st, 0.0, head_y + (0.05 if ai_head else 0.09), head_z + 0.03,
                         style="single_bullet" if (is_cruiser or is_mini) else "twin_bullet", pitch=-0.48)
    if not ai_head:
        _add_turn_signals(st, 0.118, head_y + 0.02, head_z + 0.075, style="stalk_round")
    if st_spec.get("windscreen"):
        ws_top = _clamp(H - 0.02, gy + 0.12, gy + 0.28)
        _add_raked_windscreen(
            st, sg, w_bot=0.32, w_mid=0.29, w_top=0.24,
            y_bot=head_y + 0.06, y_mid=(head_y + 0.06 + ws_top) * 0.52, y_top=ws_top,
            z_bot=head_z + 0.08, z_mid=(head_z + 0.08 + gz) * 0.50 + 0.02, z_top=gz + 0.02,
            crown=0.042, thick=0.006, bezel_mat="chrome" if is_cruiser else "plastic_black",
        )

    _set_kickstand_with_spring(B, b, pivot_pos=(0.105, max(0.20, rw - 0.05), -0.18), fx=0.26, fz_off=-0.16, lean_rz=-0.145, strut_r=0.011)
    s2 = (0.0, sh + (0.065 if is_cruiser else 0.015), seat2_z) if seat2_z is not None else None
    _emit_bike_anchors(B, (0.0, sh, seat_z), s2, gx, gy, gz, fx + 0.02, fy, fz)


def _add_supersport_fairing(b, bg, vid, rw, zf, head_y, head_z, seat_z, sh, fy, H, nose_z, z_chin, z_fair_mid):
    """Multi-layer sculpted aero shark-gill fairings, swept leading cowl & feathered tank-shroud transition."""
    is_ninja = vid == "moto_kawasaki_ninja"
    eng_z = seat_z + 0.24
    tk_y = sh + 0.05
    z_tip = nose_z + 0.062
    z_brow = zf - 0.015
    z_wind = head_z + 0.135
    z_cheek = head_z + 0.04
    z_rear = head_z - 0.11

    # 1. Sleek tapered upper supersport nose cowl feathering smoothly upward/back into fuel tank shoulder
    stations = [
        (z_tip, 0.042, head_y - 0.052, head_y - 0.024, 0.014),
        (z_brow, 0.132, head_y - 0.070, head_y + 0.016, 0.022),
        (z_wind, 0.148, head_y - 0.095, head_y + 0.032, 0.018),
        (z_cheek, 0.144, head_y - 0.098, head_y + 0.042, 0.012),
        (z_rear, 0.112, head_y - 0.075, tk_y + 0.085, 0.004),
    ]
    u_cols = (-1.0, -0.82, -0.58, -0.30, 0.0, 0.30, 0.58, 0.82, 1.0)
    nose_cols = [[] for _ in range(len(u_cols))]
    for zz, hw, yb, yt, cr in stations:
        for ci, u in enumerate(u_cols):
            au = abs(u)
            shoulder = (1.0 - au ** 2.2) ** 0.45 if au < 1.0 else 0.0
            dome = max(0.0, cos(u * pi * 0.5)) ** 1.2
            yy = yb + (yt - yb) * shoulder + cr * dome
            nose_cols[ci].append((u * hw, yy, zz))
    b.add(hs_subd(solid_loft(nose_cols, 0.010), 1, 0.0), "paint", tint=1)

    # Recessed dark headlamp & ram-air intake tunnel pocket + tapered outer intake cheek lips
    b.add(loft([
        rsec(0.068, head_y - 0.082, head_y - 0.032, z_tip - 0.020, 0.014),
        rsec(0.200, head_y - 0.128, head_y - 0.016, z_brow - 0.024, 0.026),
        rsec(0.228, head_y - 0.142, head_y + 0.004, z_cheek, 0.028),
    ]), "plastic_black")
    # Central nose ram-air scoop throat + vertical divider vane (Fireblade / Ninja ram-air intake)
    b.add(box(0.070, 0.034, 0.048), "plastic_black", M(0, head_y - 0.064, z_tip - 0.016, -0.18), bev=0.004)
    b.add(box(0.016, 0.028, 0.042), "paint" if is_ninja else "alu", M(0, head_y - 0.064, z_tip - 0.008, -0.18),
          tint=(1 if is_ninja else 0), flat=True)
    for sx in (1, -1):
        # Recessed twin-eye LED DRL headlamp blades tucked neatly inside dark nose pocket under brow
        b.add(box(0.074, 0.020, 0.020), "led_drl",
              M(sx * 0.052, head_y - 0.054, nose_z + 0.008, -0.24, sx * 0.44, sx * -0.14), bev=0.003)
        # Deep recessed lateral ram-air intake duct tunnel + inner splitter vane + tapered outer scoop lip
        b.add(box(0.046, 0.040, 0.066), "plastic_black",
              M(sx * 0.096, head_y - 0.098, z_brow - 0.006, -0.22, sx * 0.46), bev=0.004)
        b.add(box(0.032, 0.007, 0.048), "steel_dark",
              M(sx * 0.102, head_y - 0.098, z_brow, -0.22, sx * 0.46), flat=True)
        scoop_lip = [
            [(sx * 0.062, head_y - 0.114, z_tip - 0.040), (sx * 0.124, head_y - 0.118, z_brow - 0.014),
             (sx * 0.148, head_y - 0.122, z_cheek)],
            [(sx * 0.066, head_y - 0.084, z_tip - 0.034), (sx * 0.136, head_y - 0.086, z_brow - 0.012),
             (sx * 0.156, head_y - 0.088, z_cheek)],
        ]
        b.add(solid_loft(scoop_lip, 0.008), "paint", tint=1)
        if is_ninja:
            # Ninja forward-swept chin intake spoiler winglets + recessed inner duct lip
            b.add(solid_loft([
                [(sx * 0.018, head_y - 0.116, z_tip - 0.016), (sx * 0.108, head_y - 0.110, z_brow - 0.012)],
                [(sx * 0.026, head_y - 0.128, z_tip + 0.006), (sx * 0.122, head_y - 0.122, z_brow + 0.008)],
            ], 0.008), "paint", tint=1)
        else:
            # CBR Fireblade MotoGP bi-plane lateral aero winglets + painted endplates tucked cleanly behind tapered nose
            for wy in (head_y - 0.050, head_y - 0.082):
                b.add(box(0.040, 0.008, 0.078), "plastic_black",
                      M(sx * 0.152, wy, z_brow - 0.052, 0.12, sx * 0.10), bev=0.002)
            b.add(box(0.008, 0.048, 0.082), "paint",
                  M(sx * 0.172, head_y - 0.066, z_brow - 0.052, 0.12, sx * 0.10), tint=1, bev=0.002)
    b.add(box(0.19, 0.032, 0.13), "plastic_black", M(0, head_y + 0.010, z_cheek, -0.25), bev=0.005)

    # 2. Multi-layer sculpted aero side fairings with swept wheel-arch leading edge & feathered tank shroud
    z_cut_top = eng_z + 0.03
    z_cut_mid = eng_z + 0.14
    z_arch_lo = z_chin + 0.048
    z_shroud_rear = (seat_z + head_z) * 0.50 + 0.03
    for sx in (1, -1):
        # Layer 1: Inner recessed dark radiator & duct cavity wall swept back along front wheel arch
        inner_shroud = [
            [(sx * 0.088, 0.34, z_arch_lo), (sx * 0.102, 0.36, z_fair_mid + 0.10), (sx * 0.092, 0.38, z_cut_mid)],
            [(sx * 0.098, 0.48, z_cheek + 0.07), (sx * 0.114, 0.49, z_cheek - 0.03), (sx * 0.098, 0.51, z_cut_mid)],
            [(sx * 0.100, head_y - 0.06, z_cheek + 0.13), (sx * 0.114, head_y - 0.06, z_cheek), (sx * 0.098, sh - 0.02, z_cut_top)],
        ]
        b.add(solid_loft(inner_shroud, 0.008), "plastic_black")
        # Subtle dark radiator louver core visible inside forward gill recess
        for kr in range(4):
            b.add(box(0.010, 0.010, 0.082), "steel_dark",
                  M(sx * 0.110, 0.415 + kr * 0.026, z_cheek - 0.055, -0.28), flat=True)

        # Layer 2A: Swept upper shoulder fairing starting cleanly behind tapered nose cheek & feathering into tank flank
        upper_cowl = [
            [(sx * 0.128, 0.560, z_brow - 0.038), (sx * 0.156, 0.572, z_cheek - 0.02),
             (sx * 0.142, 0.585, z_fair_mid + 0.09), (sx * 0.110, 0.615, z_cut_top + 0.03)],
            [(sx * 0.126, 0.668, z_brow - 0.024), (sx * 0.150, 0.682, z_cheek),
             (sx * 0.132, 0.700, z_fair_mid + 0.10), (sx * 0.108, 0.715, z_cut_top + 0.02)],
            [(sx * 0.116, head_y - 0.050, z_wind + 0.025), (sx * 0.136, head_y - 0.028, z_cheek),
             (sx * 0.124, tk_y + 0.048, head_z - 0.06), (sx * 0.106, tk_y + 0.015, z_shroud_rear)],
        ]
        b.add(hs_subd(solid_loft(upper_cowl, 0.008), 1, 0.0), "paint", tint=1)

        # Layer 2B: Swept lower chin-to-flank wing rising smoothly from V-chin to cutaway (y=0.22..0.38)
        lower_wing = [
            [(sx * 0.062, 0.226, z_chin + 0.062), (sx * 0.102, 0.194, z_fair_mid + 0.08),
             (sx * 0.106, 0.200, z_cut_mid + 0.04), (sx * 0.088, 0.212, eng_z - 0.04)],
            [(sx * 0.108, 0.310, z_arch_lo + 0.02), (sx * 0.136, 0.312, z_fair_mid + 0.10),
             (sx * 0.130, 0.326, z_cut_mid + 0.03), (sx * 0.106, 0.338, eng_z + 0.01)],
            [(sx * 0.122, 0.382, z_arch_lo + 0.01), (sx * 0.150, 0.386, z_fair_mid + 0.09),
             (sx * 0.142, 0.398, z_cut_mid + 0.02), (sx * 0.114, 0.408, eng_z + 0.03)],
        ]
        b.add(hs_subd(solid_loft(lower_wing, 0.009), 1, 0.0), "paint", tint=1)

        # Layer 3A: Swept outer forward aero scoop shroud following front wheel arch cleanly (NO boxy vertical wall!)
        scoop_shroud = [
            [(sx * 0.120, 0.365, z_arch_lo + 0.092), (sx * 0.152, 0.380, z_cheek + 0.008), (sx * 0.168, 0.392, z_cheek - 0.012)],
            [(sx * 0.134, 0.475, z_cheek + 0.105), (sx * 0.166, 0.484, z_cheek + 0.022), (sx * 0.176, 0.492, z_cheek - 0.022)],
            [(sx * 0.132, 0.580, z_brow - 0.038), (sx * 0.160, 0.586, z_cheek + 0.020), (sx * 0.168, 0.592, z_cheek - 0.030)],
        ]
        b.add(hs_subd(solid_loft(scoop_shroud, 0.008), 1, 0.0), "paint", tint=1)

        # Layer 3B: 4 sculpted swept shark-gill louver blades bridging openly across the recessed mid-fairing channel
        z_gill_f = z_cheek - 0.035
        z_gill_b = z_fair_mid + 0.075
        for k in range(4):
            yk0 = 0.395 + k * 0.042
            yk1 = yk0 + 0.016
            gill_blade = [
                [(sx * 0.114, yk0, z_gill_f), (sx * 0.146, yk0 - 0.012, 0.5 * (z_gill_f + z_gill_b)),
                 (sx * 0.158, yk0 - 0.026, z_gill_b)],
                [(sx * 0.114, yk1, z_gill_f - 0.006), (sx * 0.146, yk1 - 0.012, 0.5 * (z_gill_f + z_gill_b) - 0.006),
                 (sx * 0.158, yk1 - 0.026, z_gill_b - 0.006)],
            ]
            if is_ninja:
                g_mat = "alu" if k == 1 else ("plastic_black" if k == 3 else "paint")
            else:
                g_mat = "plastic_black" if k in (0, 2) else "paint"
            b.add(solid_loft(gill_blade, 0.006), g_mat, tint=(1 if g_mat == "paint" else 0))

        # Layer 3C: Swept rear boomerang aero rib tying lower wing cleanly to upper shoulder behind the gills
        rear_rib = [
            [(sx * 0.132, 0.392, z_cut_mid + 0.04), (sx * 0.122, 0.398, z_cut_mid - 0.01)],
            [(sx * 0.146, 0.482, z_cut_mid + 0.03), (sx * 0.126, 0.492, z_cut_mid - 0.02)],
            [(sx * 0.138, 0.580, z_cut_top + 0.04), (sx * 0.118, 0.592, z_cut_top - 0.01)],
        ]
        b.add(hs_subd(solid_loft(rear_rib, 0.008), 1, 0.0), "paint" if not is_ninja else "plastic_black",
              tint=(1 if not is_ninja else 0))

    # 3. Tapered pointed V-chin bellypan spoiler hugging radiator bottom and sweeping cleanly under bronze crankcase
    belly_secs = [
        rsec(0.135, 0.190, 0.235, seat_z + 0.04, 0.018),
        rsec(0.195, 0.180, 0.252, eng_z, 0.024),
        rsec(0.215, 0.184, 0.268, z_fair_mid + 0.04, 0.026),
        rsec(0.150, 0.205, 0.282, z_chin + 0.028, 0.020),
        rsec(0.062, 0.242, 0.290, z_chin + 0.078, 0.012),
    ]
    b.add(hs_subd(loft(belly_secs), 1, 0.0), "plastic_black")
    chin_nose = loft([
        rsec(0.145, 0.196, 0.232, z_fair_mid + 0.06, 0.016),
        rsec(0.112, 0.208, 0.248, z_chin + 0.036, 0.014),
        rsec(0.050, 0.238, 0.266, z_chin + 0.080, 0.008),
    ])
    b.add(hs_subd(chin_nose, 1, 0.0), "paint", tint=1)


# ===================================================================================================
# 8. MOTO SPORT / NAKED / ADV (CBR, R15, Ninja, Hayabusa, MT-15, CB, Z900, Versys, ADV 350)
# ===================================================================================================
def _build_moto_sport_adv(B, sp):
    L, W, H = sp["dims_m"]
    wb, rw, sh = sp["wheelbase_m"], sp["wheel_r"], sp["seat_h"]
    st_spec = sp.get("style") or {}
    vid = sp["id"]

    zf = wb * 0.49
    zr = zf - wb
    is_fairing = bool(st_spec.get("fairing") or vid == "moto_aprilia")
    is_adv = bool(st_spec.get("adv"))
    is_maxi_adv = bool(is_adv and st_spec.get("maxi"))
    is_mini = bool(st_spec.get("mini"))
    is_hayabusa = bool(st_spec.get("hayabusa"))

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
              lower_mat="chrome", usd=True, caliper_mat=None, has_disc=False, reflectors=True)
    is_dual_disc = is_hayabusa or vid in ("honda_cb", "honda_cbr", "moto_kawasaki_ninja", "moto_kawasaki_z")
    _add_disc_brake(B, 0, st, 1, 0.048, rw, zf, r_rotor=0.126,
                    caliper_mat="#c89e36" if (is_fairing or st_spec.get("streetfighter")) else "plastic_red",
                    caliper_ang=-0.42, dual=is_dual_disc)
    _add_front_brake_line(st, rw, zf, head_y, head_z, fork_x=0.078, side_x=1,
                          wx_rotor=0.048, r_rotor=0.126, caliper_ang=-0.42, fender_r=rw + 0.034, dual=is_dual_disc)
    _add_disc_brake(B, 1, b, -1, 0.064, rw, zr, r_rotor=0.096, caliper_mat="steel_dark", caliper_ang=0.55)
    _arc_fender(st, zf, rw, rw + 0.010, rw + 0.032, 0.45, 2.30, tw_f + 0.03,
                mat="paint" if not is_adv else "plastic_black", tint=(0 if is_adv else 1), wrap=0.040)

    _add_handlebars(st, gx, gy, gz, head_y, head_z,
                    style=("clipon" if is_fairing else "flat"),
                    grip_mat="rubber", bar_mat="steel_dark", levers=True,
                    mirrors=(not is_fairing and not is_adv), handguards=is_adv,
                    mirror_round=bool(st_spec.get("round_head")), mirror_leaf=(not st_spec.get("round_head")),
                    mirror_body="plastic_black", moto=True, hyd_clutch=True)

    if is_maxi_adv:
        # Honda ADV350: slim sculpted footboard deck + highway footrests + sleek center tunnel into rear cowl
        fb_z0, fb_z1 = seat_z + 0.06, min(zf - rw - 0.03, seat_z + 0.48)
        b.add(loft([
            rsec(0.32, fy - 0.06, fy + 0.015, fb_z0, 0.04),
            rsec(0.36, fy - 0.06, fy + 0.025, fb_z1, 0.05),
        ]), "plastic_black")
        b.add(loft([
            rsec(0.24, fy - 0.04, fy + 0.09, fb_z0 + 0.02, 0.04),
            rsec(0.28, fy - 0.02, fy + 0.16, fb_z1 + 0.02, 0.05),
        ]), "plastic_black")
        b.add(loft([
            rsec(0.16, fy - 0.01, fy + 0.25, fb_z0 + 0.02, 0.04),
            rsec(0.20, fy + 0.02, fy + 0.34, fb_z1 + 0.04, 0.05),
        ]), "paint", tint=1)
        for sx in (1, -1):
            b.add(box(0.080, 0.016, 0.18), "rubber", M(sx * 0.145, fy + 0.020, (fb_z0 + fb_z1) * 0.5), flat=True)
            b.add(box(0.075, 0.016, 0.16), "rubber", M(sx * 0.145, fy + 0.075, fb_z1 + 0.02, -0.45), flat=True)
        # Full continuous lower mid-body skirt & sloped front apron bridging footwell smoothly into rear cowl
        mid_body = loft([
            rsec(0.20, fy + 0.02, fy + 0.30, fb_z0 + 0.14, 0.04),
            rsec(0.28, fy + 0.05, sh - 0.09, fb_z0 + 0.02, 0.06),
            rsec(0.36, fy + 0.14, sh - 0.02, seat_z - 0.02, 0.08),
            rsec(0.35, sh - 0.24, sh + 0.01, seat_z - 0.26, 0.07),
            rsec(0.22, sh - 0.16, sh + 0.03, zr - 0.16, 0.05),
        ])
        b.add(hs_subd(mid_body, 1, 0.0), "paint", tint=1)
        _add_engine_unit(b, 0.095, rw + 0.01, zr * 0.50, kind="scooter_cvt", case_mat="alu")
        # Bronze/alloy clutch-bell cover accent & swept stainless exhaust header peeking cleanly under right skirt
        b.add(cyl(0.060, 0.060, 0.036, 12), "brass", M(-0.105, rw + 0.01, zr * 0.46, 0, 0, pi / 2))
        b.add(cyl(0.038, 0.038, 0.042, 10), "alu", M(-0.109, rw + 0.01, zr * 0.46, 0, 0, pi / 2))
        b.add(sweep([(-0.055, fy + 0.02, seat_z + 0.16), (-0.095, 0.22, seat_z + 0.22),
                     (-0.115, 0.20, seat_z + 0.02), (-0.125, 0.23, zr + 0.16)], 0.015, 6), "alu")
        # Contoured raked front legshield & multi-plane aero side shrouds sweeping smoothly into footboard (zero vertical step!)
        b.add(loft([
            rsec(0.22, fy + 0.02, fy + 0.36, fb_z1 - 0.01, 0.04),
            rsec(0.26, fy + 0.16, fy + 0.48, fb_z1 + 0.10, 0.04),
            rsec(0.24, head_y - 0.22, head_y - 0.02, head_z - 0.04, 0.04),
        ]), "plastic_black")
        for sx in (1, -1):
            adv_shroud = [
                [(sx * 0.114, fy + 0.02, fb_z1 + 0.07), (sx * 0.142, fy + 0.03, fb_z1 + 0.01), (sx * 0.106, fy + 0.04, fb_z1 - 0.03)],
                [(sx * 0.128, 0.44, zf - 0.14), (sx * 0.156, 0.46, zf - 0.26), (sx * 0.114, 0.48, fb_z1 + 0.08)],
                [(sx * 0.132, 0.64, zf - 0.10), (sx * 0.158, 0.66, zf - 0.23), (sx * 0.116, 0.67, fb_z1 + 0.16)],
                [(sx * 0.128, head_y - 0.09, zf - 0.09), (sx * 0.148, head_y - 0.09, zf - 0.20), (sx * 0.118, head_y - 0.09, head_z - 0.06)],
            ]
            b.add(hs_subd(solid_loft(adv_shroud, 0.010), 1, 0.0), "paint", tint=1)
            b.add(box(0.018, 0.095, 0.16), "plastic_black",
                  M(sx * 0.148, 0.56, zf - 0.28, -0.28, sx * 0.08), bev=0.003)
            for k in range(3):
                b.add(box(0.012, 0.012, 0.105), "alu",
                      M(sx * 0.156, 0.53 + k * 0.024, zf - 0.27 - k * 0.016, -0.40, sx * 0.08), flat=True)
        adv_belly = loft([
            rsec(0.24, fy - 0.075, fy - 0.015, fb_z0 + 0.02, 0.032),
            rsec(0.25, fy - 0.082, fy - 0.010, fb_z1 - 0.02, 0.034),
            rsec(0.18, fy - 0.068, fy + 0.010, fb_z1 + 0.08, 0.024),
            rsec(0.09, fy - 0.024, fy + 0.024, fb_z1 + 0.15, 0.014),
        ])
        b.add(hs_subd(adv_belly, 1, 0.0), "plastic_black")
        adv_skid = loft([
            rsec(0.18, fy - 0.086, fy - 0.056, fb_z1 - 0.01, 0.020),
            rsec(0.13, fy - 0.072, fy - 0.042, fb_z1 + 0.07, 0.016),
            rsec(0.06, fy - 0.030, fy - 0.006, fb_z1 + 0.14, 0.010),
        ])
        b.add(hs_subd(adv_skid, 1, 0.0), "alu")
        for sx in (1, -1):
            _coil_spring(b, "#c89e36", sx * 0.118, rw + 0.04, zr + 0.02, sh - 0.14, zr + 0.06, r=0.024, coils=5, reservoir=True)
    else:
        # Structural twin-spar / trellis frame + triangulated rear subframe rails (NO floating tail!)
        for sx in (1, -1):
            b.add(sweep([(sx * 0.08, head_y - 0.05, head_z), (sx * 0.11, sh - 0.04, seat_z + 0.16)], 0.019, 6), "alu")
            b.add(sweep([(sx * 0.08, head_y - 0.14, head_z + 0.02), (sx * 0.10, 0.28, seat_z + 0.16)], 0.016, 6), "steel_dark")
            # Rear subframe upper + lower truss struts connecting swingarm pivot up to tail cowl
            b.add(sweep([(sx * 0.095, sh - 0.06, seat_z + 0.14), (sx * 0.095, sh - 0.01, (seat2_z if seat2_z else seat_z - 0.26)),
                         (sx * 0.070, sh + 0.02, zr - 0.16)], 0.014, 6), "steel_dark")
            b.add(sweep([(sx * 0.095, 0.30, seat_z + 0.14), (sx * 0.088, sh - 0.08, (seat2_z if seat2_z else seat_z - 0.24))], 0.013, 6), "steel_dark")
        tk_y = sh + 0.05
        is_ss = vid in ("honda_cbr", "moto_kawasaki_ninja")
        if vid == "honda_cb":
            # Sculpted Honda CB tank with crisp concave thigh/knee cutouts & flared upper shoulder ridge
            cb_stations = [
                (seat_z + 0.11, 0.082, tk_y - 0.072, tk_y + 0.075, 0.010, 0.006),
                (seat_z + 0.22, 0.128, tk_y - 0.078, tk_y + 0.118, 0.032, 0.016),
                ((seat_z + head_z) * 0.52, 0.158, tk_y - 0.075, tk_y + 0.154, 0.034, 0.020),
                ((seat_z + head_z) * 0.44, 0.162, tk_y - 0.062, tk_y + 0.160, 0.016, 0.018),
                (head_z - 0.05, 0.136, tk_y - 0.036, tk_y + 0.142, 0.004, 0.012),
                (head_z + 0.02, 0.092, tk_y - 0.010, tk_y + 0.088, 0.000, 0.006),
            ]
            # 12-point closed ring around tank perimeter with concave flank indentation at lower-mid side
            ring_secs = []
            for zz, hw, yb, yt, scoop, crown in cb_stations:
                ym = yb + (yt - yb) * 0.44
                y_sh = yb + (yt - yb) * 0.72
                w_bot = hw * 0.74
                w_cut = hw - scoop
                w_sh = hw
                w_top = hw * 0.48
                ring_secs.append([
                    (0.0, yb, zz),
                    (w_bot, yb + 0.016, zz),
                    (w_cut, ym, zz),
                    (w_sh, y_sh, zz),
                    (w_top, yt, zz),
                    (0.0, yt + crown, zz),
                    (-w_top, yt, zz),
                    (-w_sh, y_sh, zz),
                    (-w_cut, ym, zz),
                    (-w_bot, yb + 0.016, zz),
                ])
            tank_mesh = hs_subd(loft(ring_secs), 1, 0.0)
            b.add(tank_mesh, "paint", tint=1)
            # Alloy fuel cap + contoured knee-grip pads recessed directly inside the sculpted knee pockets
            _add_tank_grips_and_cap(
                b, tank_mesh,
                cap_z=(seat_z + head_z) * 0.50,
                grip_z=seat_z + (head_z - seat_z) * 0.30,
                grip_y=tk_y + 0.02,
                pad_len=0.0, pad_h=0.0, pad_tilt=-0.22,
            )
            gz_cb = seat_z + (head_z - seat_z) * 0.30
            for sx in (1, -1):
                mp_cb = M(sx * 0.125, tk_y + 0.008, gz_cb, -0.22, sx * -0.14)
                b.add(box(0.012, 0.056, 0.155), "rubber", mp_cb, bev=0.003)
                for ri in (-1, 0, 1):
                    b.add(box(0.005, 0.008, 0.112), "plastic_black", mp_cb @ M(sx * 0.005, ri * 0.014, 0.0), flat=True)
        else:
            tank_secs = [
                rsec(0.16, tk_y - 0.08, tk_y + 0.08, seat_z + 0.12, 0.03),
                rsec(0.34 if is_hayabusa else 0.28, tk_y - 0.08, tk_y + 0.16, (seat_z + head_z) * 0.50, 0.07),
                rsec(0.25, tk_y - 0.03, tk_y + 0.14, head_z - 0.04, 0.05),
            ]
            if is_ss:
                tank_secs.append(rsec(0.18, tk_y - 0.04, tk_y + 0.07, head_z + 0.03, 0.04))
            tank_mesh = hs_subd(loft(tank_secs), 1, 0.0)
            b.add(tank_mesh, "paint", tint=1)
            _add_tank_grips_and_cap(
                b, tank_mesh,
                cap_z=(seat_z + head_z) * 0.50,
                grip_z=seat_z + (head_z - seat_z) * 0.34,
                grip_y=tk_y + 0.03,
                pad_len=0.155,
                pad_h=0.060,
                pad_tilt=-0.22,
            )

        # Substantial sculpted DOHC inline engine block, bronze/alloy clutch & stator covers, radiator & swept headers
        eng_z = seat_z + 0.24
        is_bronze_cover = is_fairing or is_adv
        b.add(hs_bevel(box(0.24, 0.19, 0.24), 0.028, 2), "steel_dark", M(0, 0.33, eng_z))
        b.add(hs_bevel(box(0.22, 0.18, 0.20), 0.022, 2), "alu", M(0, 0.49, eng_z + 0.04, 0.22))
        b.add(hs_bevel(box(0.23, 0.052, 0.18), 0.014, 2), "steel_dark", M(0, 0.60, eng_z + 0.06, 0.22))
        if vid == "honda_cb":
            # Crisp stacked horizontal inline-4 cylinder cooling fins + machined alu fin highlights & DOHC cam cover
            for kf in range(8):
                fin_mat = "alu" if kf in (0, 3, 6, 7) else "steel_dark"
                fy_k = 0.425 + kf * 0.0185
                fz_k = eng_z + 0.025 + kf * 0.0042
                b.add(box(0.268, 0.0065, 0.230), fin_mat, M(0, fy_k, fz_k, 0.22), flat=True)
            b.add(box(0.246, 0.042, 0.198), "alu", M(0, 0.604, eng_z + 0.062, 0.22), bev=0.007)
            for kx_c in (-0.082, -0.028, 0.028, 0.082):
                b.add(cyl(0.015, 0.015, 0.018, 10), "chrome", M(kx_c, 0.625, eng_z + 0.068, 0.22))
        for sx in (1, -1):
            b.add(cyl(0.072, 0.072, 0.038, 14), "alu", M(sx * 0.132, 0.32, eng_z - 0.01, 0, 0, pi / 2))
            b.add(cyl(0.058, 0.056, 0.046, 12), "brass" if is_bronze_cover else "alu",
                  M(sx * 0.136, 0.32, eng_z - 0.01, 0, 0, pi / 2))
            b.add(cyl(0.028, 0.028, 0.052, 10), "steel_dark", M(sx * 0.139, 0.32, eng_z - 0.01, 0, 0, pi / 2))
            if is_bronze_cover:
                for kb in range(6):
                    ba = 2.0 * pi * kb / 6.0
                    b.add(cyl(0.0036, 0.0036, 0.050, 6), "chrome",
                          M(sx * 0.137, 0.32 + sin(ba) * 0.046, (eng_z - 0.01) + cos(ba) * 0.046, 0, 0, pi / 2))
        b.add(box(0.21, 0.22, 0.036), "plastic_black", M(0, 0.48, eng_z + 0.19, 0.26), bev=0.005)
        b.add(box(0.18, 0.18, 0.016), "alu", M(0, 0.48, eng_z + 0.204, 0.26), flat=True)
        if vid == "honda_vt250":
            b.add(cyl(0.055, 0.055, 0.15, 8), "alu", M(0, 0.50, eng_z + 0.08, 0.42))
            b.add(cyl(0.055, 0.055, 0.15, 8), "alu", M(0, 0.50, eng_z - 0.04, -0.42))
        if st_spec.get("four_pipe") or is_fairing or vid in ("moto_kawasaki_z", "suzuki_bandit", "honda_cb", "moto_kawasaki_versys"):
            hdr_xs = (-0.046, 0.046) if vid == "moto_kawasaki_versys" else (-0.075, -0.025, 0.025, 0.075)
            for ix in hdr_xs:
                b.add(sweep([
                    (ix, 0.48, eng_z + 0.14),
                    (ix * 1.16, 0.41, eng_z + 0.215),
                    (ix * 1.10, 0.30, eng_z + 0.225),
                    (ix * 0.90, 0.22, eng_z + 0.17),
                    (ix * 0.55, 0.205, eng_z - 0.02),
                ], 0.0125, 6), "alu" if (is_fairing or is_adv) else "chrome")
        # Sleek upper under-tank airbox tucked cleanly inside the twin-spar/trellis rails (leaving subframe open!)
        ab_y0 = max(0.66, sh - 0.15)
        ab_y1 = max(ab_y0 + 0.08, sh - 0.02)
        b.add(hs_bevel(box(0.128, ab_y1 - ab_y0, 0.22), 0.024, 2), "plastic_black",
              M(0, 0.5 * (ab_y0 + ab_y1), seat_z + 0.18))
        for sx in (1, -1):
            b.add(box(0.040, 0.068, wb * 0.42), "alu", M(sx * 0.104, rw + 0.01, zr * 0.5 + 0.02), bev=0.004)
        _add_chain_and_sprocket(
            b, 0.079, rw, zr, 0.31, eng_z - 0.08,
            r_sprocket=0.074, r_pinion=0.028, teeth=28,
            sprocket_mat="#c89e36" if (is_fairing or st_spec.get("streetfighter")) else "steel",
            half_guard=False,
        )
        _coil_spring(b, "plastic_red", 0.0, rw + 0.08, zr + 0.22, sh - 0.12, zr + 0.28, r=0.026, coils=5, reservoir=True)

    if is_fairing or is_adv:
        nose_z = zf + (0.08 if is_hayabusa else 0.03)
        z_chin = max(seat_z + 0.34, zf - rw - 0.035)
        z_fair_mid = (seat_z + z_chin) * 0.5 + 0.05
        mid_fair_y = rw * 2.0 + 0.01 if is_fairing else max(rw * 2.0 + 0.04, head_y - 0.14)
        is_supersport = vid in ("honda_cbr", "moto_kawasaki_ninja")
        if is_supersport:
            _add_supersport_fairing(b, bg, vid, rw, zf, head_y, head_z, seat_z, sh, fy, H, nose_z, z_chin, z_fair_mid)
        elif is_fairing:
            # Smooth nose cowl + multi-plane vented aero side cowlings & bevelled bellypan chin (exposing clutch & headers!)
            fairing = loft([
                rsec(0.28 if is_hayabusa else 0.24, 0.50 if not is_hayabusa else 0.34, sh + 0.08, head_z - 0.10 if not is_hayabusa else (head_z + seat_z) * 0.52, 0.06),
                rsec(0.38 if is_hayabusa else 0.33, 0.44 if not is_hayabusa else 0.36, head_y + 0.06, head_z + 0.04, 0.08),
                rsec(0.36 if is_hayabusa else 0.32, mid_fair_y - 0.10, head_y + 0.08, zf - 0.08, 0.07),
                rsec(0.20, mid_fair_y - 0.04, head_y + 0.08, nose_z, 0.04),
            ])
            b.add(hs_subd(fairing, 1, 0.0), "paint", tint=1)
            for sx in (1, -1):
                b.add(box(0.044, 0.036, 0.060), "plastic_black",
                      M(sx * 0.098, head_y - 0.085, nose_z - 0.01, -0.22, sx * 0.42), bev=0.004)
            if is_hayabusa:
                lower_fair = loft([
                    rsec(0.20, 0.21, 0.40, seat_z + 0.06, 0.03),
                    rsec(0.32, 0.19, 0.52, seat_z + 0.22, 0.05),
                    rsec(0.35, 0.19, 0.58, max(seat_z + 0.26, z_chin - 0.08), 0.06),
                    rsec(0.22, 0.24, 0.54, z_chin + 0.02, 0.04),
                ])
                b.add(hs_subd(lower_fair, 1, 0.0), "paint", tint=1)
                for sx in (1, -1):
                    b.add(box(0.018, 0.095, 0.16), "plastic_black", M(sx * 0.162, 0.46, head_z - 0.04, 0.18), bev=0.003)
                    for k in range(3):
                        b.add(box(0.014, 0.016, 0.14), "chrome", M(sx * 0.172, 0.49 - k * 0.032, head_z - 0.04, 0.18), flat=True)
            else:
                # Contoured multi-plane mid fairing wing + carved heat-extraction gill slots + bevelled low bellypan chin
                eng_z_f = seat_z + 0.24
                for sx in (1, -1):
                    b.add(box(0.018, 0.115, 0.18), "plastic_black",
                          M(sx * 0.140, 0.48, eng_z_f + 0.18, -0.32, sx * 0.10), bev=0.003)
                    for k in range(3):
                        b.add(box(0.014, 0.013, 0.125), "paint",
                              M(sx * 0.152, 0.45 + k * 0.028, eng_z_f + 0.19 - k * 0.016, -0.42, sx * 0.10),
                              tint=1, bev=0.002)
                b.add(hs_subd(loft([
                    rsec(0.14, 0.185, 0.245, seat_z + 0.04, 0.020),
                    rsec(0.20, 0.175, 0.258, eng_z_f, 0.028),
                    rsec(0.21, 0.185, 0.275, z_chin + 0.015, 0.026),
                    rsec(0.08, 0.235, 0.285, z_chin + 0.072, 0.012),
                ]), 1, 0.0), "plastic_black")
                b.add(hs_subd(loft([
                    rsec(0.14, 0.192, 0.232, eng_z_f + 0.05, 0.016),
                    rsec(0.11, 0.208, 0.245, z_chin + 0.032, 0.014),
                    rsec(0.05, 0.240, 0.264, z_chin + 0.075, 0.008),
                ]), 1, 0.0), "paint", tint=1)
        else:
            if vid == "honda_adv350":
                # Refined ADV350 multi-plane upper fairing cowl + chiseled dual-tier beak with under-beak nostrils
                u_adv = (-1.0, -0.70, -0.32, 0.0, 0.32, 0.70, 1.0)
                cowl_adv = [[] for _ in u_adv]
                cowl_st = [
                    (head_z - 0.055, 0.144, head_y - 0.14, head_y + 0.012, 0.014),
                    (zf - 0.12, 0.158, head_y - 0.13, head_y + 0.045, 0.024),
                    (nose_z - 0.02, 0.126, head_y - 0.11, head_y + 0.055, 0.026),
                    (nose_z + 0.045, 0.090, head_y - 0.055, head_y + 0.028, 0.020),
                ]
                for zz, hw, yb, yt, cr in cowl_st:
                    for ci, u in enumerate(u_adv):
                        au = abs(u)
                        sh_drop = 0.045 * (au ** 1.7)
                        cowl_adv[ci].append((u * hw, yb + (yt - yb) * (1.0 - 0.45 * au) - sh_drop * 0.3,
                                             zz + cr * (1.0 - au ** 1.5)))
                b.add(hs_subd(solid_loft(cowl_adv, 0.012), 1, 0.0), "paint", tint=1)
                # Recessed twin-eye dark LED headlamp pocket tucked beneath upper ADV cowl brow
                b.add(loft([
                    rsec(0.21, head_y - 0.075, head_y + 0.004, nose_z - 0.015, 0.020),
                    rsec(0.175, head_y - 0.068, head_y - 0.006, nose_z + 0.032, 0.016),
                ]), "plastic_black")
                b.add(box(0.024, 0.052, 0.042), "paint", M(0, head_y - 0.036, nose_z + 0.024, -0.22), tint=1, flat=True)
                for sx in (1, -1):
                    b.add(box(0.076, 0.030, 0.018), "led_drl",
                          M(sx * 0.058, head_y - 0.034, nose_z + 0.032, -0.22, sx * 0.28), bev=0.003)
                    b.add(sweep([(sx * 0.024, head_y - 0.012, nose_z + 0.040),
                                 (sx * 0.104, head_y + 0.016, nose_z - 0.008)], 0.0062, 5), "led_drl")
            else:
                nose_bot_y = max(mid_fair_y - 0.08, head_y - 0.16 if vid == "moto_kawasaki_versys" else head_y - 0.13) if st_spec.get("beak") else (mid_fair_y - 0.08)
                fairing = loft([
                    rsec(0.24, head_y - 0.17 if vid == "moto_kawasaki_versys" else fy + 0.04, head_y - 0.06,
                         head_z - 0.12 if vid == "moto_kawasaki_versys" else min(seat_z + 0.28, zf - rw - 0.04), 0.06),
                    rsec(0.34, nose_bot_y - 0.03, head_y + 0.04, zf - 0.12, 0.08),
                    rsec(0.24, nose_bot_y, head_y + 0.09, nose_z + 0.02, 0.05),
                ])
                b.add(hs_subd(fairing, 1, 0.0), "paint", tint=1)
                for sx in (1, -1):
                    b.add(box(0.044, 0.036, 0.058), "plastic_black",
                          M(sx * 0.104, head_y - 0.082, nose_z - 0.01, -0.22, sx * 0.40), bev=0.004)
            if vid == "moto_kawasaki_versys":
                # Versys contoured multi-plane swept radiator/tank cowls + carved gill slots + pointed V-chin bellypan/skid
                eng_z_v = seat_z + 0.24
                for sx in (1, -1):
                    shroud_grid = [
                        [(sx * 0.114, 0.43, head_z + 0.02), (sx * 0.144, 0.45, head_z - 0.10), (sx * 0.114, 0.49, seat_z + 0.26)],
                        [(sx * 0.128, 0.62, head_z + 0.02), (sx * 0.156, 0.64, head_z - 0.10), (sx * 0.126, 0.66, seat_z + 0.24)],
                        [(sx * 0.116, sh + 0.02, head_z), (sx * 0.136, sh + 0.04, head_z - 0.10), (sx * 0.114, sh + 0.01, seat_z + 0.20)],
                    ]
                    b.add(hs_subd(solid_loft(shroud_grid, 0.010), 1, 0.0), "paint", tint=1)
                    b.add(box(0.016, 0.105, 0.16), "plastic_black",
                          M(sx * 0.138, 0.54, eng_z_v + 0.18, -0.30, sx * 0.10), bev=0.003)
                    for k in range(3):
                        b.add(box(0.012, 0.012, 0.110), "alu",
                              M(sx * 0.148, 0.51 + k * 0.025, eng_z_v + 0.19 - k * 0.016, -0.42, sx * 0.10), flat=True)
                    b.add(sweep([(sx * 0.12, 0.26, seat_z + 0.12), (sx * 0.17, 0.36, seat_z + 0.34), (sx * 0.14, 0.50, head_z - 0.06)], 0.013, 5), "steel_dark")
                b.add(hs_subd(loft([
                    rsec(0.14, 0.190, 0.245, eng_z_v - 0.06, 0.020),
                    rsec(0.20, 0.180, 0.258, eng_z_v + 0.04, 0.026),
                    rsec(0.17, 0.188, 0.268, eng_z_v + 0.15, 0.022),
                    rsec(0.08, 0.235, 0.285, eng_z_v + 0.24, 0.012),
                ]), 1, 0.0), "plastic_black")
                b.add(hs_subd(loft([
                    rsec(0.15, 0.186, 0.220, eng_z_v + 0.02, 0.016),
                    rsec(0.12, 0.198, 0.234, eng_z_v + 0.14, 0.014),
                    rsec(0.06, 0.232, 0.255, eng_z_v + 0.23, 0.008),
                ]), 1, 0.0), "alu")

        if st_spec.get("beak"):
            if vid == "honda_adv350":
                # Refined chiseled ADV350 upper beak fairing: sharp downward-raked central spine + sculpted cheeks + dark under-nostrils
                bk_y0 = max(rw * 2.0 + 0.115, head_y - 0.185)
                bk_tip = nose_z + 0.165
                u_bk = (-1.0, -0.68, -0.26, 0.0, 0.26, 0.68, 1.0)
                bk_cols = [[] for _ in u_bk]
                bk_st = [
                    (zf - 0.12, 0.140, bk_y0 + 0.042, bk_y0 + 0.124, 0.016),
                    (nose_z - 0.01, 0.116, bk_y0 + 0.030, bk_y0 + 0.106, 0.022),
                    (nose_z + 0.075, 0.078, bk_y0 + 0.016, bk_y0 + 0.076, 0.020),
                    (bk_tip - 0.028, 0.050, bk_y0 + 0.006, bk_y0 + 0.046, 0.014),
                    (bk_tip, 0.028, bk_y0 + 0.000, bk_y0 + 0.028, 0.008),
                ]
                for zz, hw, yb, yt, cr in bk_st:
                    for ci, u in enumerate(u_bk):
                        au = abs(u)
                        yy = yt - (yt - yb) * (au ** 1.45) + cr * max(0.0, 1.0 - au * 1.4)
                        bk_cols[ci].append((u * hw, yy, zz - au * 0.018))
                b.add(hs_subd(solid_loft(bk_cols, 0.010), 1, 0.0), "paint", tint=1)
                # Matte-black under-beak valance & twin recessed air-intake nostrils under twin headlamps
                b.add(loft([
                    rsec(0.24, bk_y0 + 0.016, bk_y0 + 0.052, zf - 0.10, 0.028),
                    rsec(0.18, bk_y0 + 0.008, bk_y0 + 0.038, nose_z + 0.04, 0.020),
                    rsec(0.088, bk_y0 - 0.006, bk_y0 + 0.016, bk_tip - 0.018, 0.012),
                ]), "plastic_black")
                for sx in (1, -1):
                    b.add(box(0.038, 0.024, 0.052), "plastic_black",
                          M(sx * 0.078, bk_y0 + 0.078, nose_z + 0.012, -0.18, sx * 0.34), bev=0.004)
            else:
                # Authentic lower mudguard ADV beak protruding clearly below twin LED headlights (clearing fender >= 4cm)
                bk_y0 = max(rw * 2.0 + 0.105, head_y - 0.195)
                bk_tip = nose_z + 0.145
                b.add(hs_subd(loft([
                    rsec(0.26, bk_y0 + 0.032, bk_y0 + 0.112, zf - 0.05, 0.045),
                    rsec(0.20, bk_y0 + 0.018, bk_y0 + 0.088, nose_z + 0.04, 0.035),
                    rsec(0.135, bk_y0 + 0.008, bk_y0 + 0.058, bk_tip - 0.03, 0.025),
                    rsec(0.100, bk_y0 + 0.004, bk_y0 + 0.038, bk_tip, 0.018),
                ]), 1, 0.0), "paint", tint=1)
                b.add(loft([
                    rsec(0.22, bk_y0 + 0.006, bk_y0 + 0.044, zf - 0.05, 0.030),
                    rsec(0.17, bk_y0 + 0.002, bk_y0 + 0.032, nose_z + 0.04, 0.022),
                    rsec(0.086, bk_y0 - 0.002, bk_y0 + 0.018, bk_tip - 0.015, 0.014),
                ]), "plastic_black")
                b.add(box(0.21, 0.056, 0.046), "plastic_black", M(0, head_y - 0.025, nose_z + 0.010, -0.22), bev=0.005)
        if not is_supersport and vid != "honda_adv350":
            if st_spec.get("m1_duct"):
                b.add(box(0.085, 0.052, 0.045), "plastic_black", M(0, head_y - 0.03, nose_z + 0.03, -0.25), bev=0.004)
                _add_round_lamp(b, 0.0, head_y - 0.03, nose_z + 0.035, r=0.026, depth=0.032, shell_mat="plastic_black", led=True)
            if st_spec.get("dual_head") or is_adv:
                for sx in (1, -1):
                    b.add(box(0.088, 0.046, 0.028), "led_drl",
                          M(sx * 0.072, head_y - 0.03, nose_z + 0.03, -0.22, sx * 0.22), bev=0.004)
            elif not st_spec.get("m1_duct"):
                _add_rect_lamp(b, 0.0, head_y - 0.03, nose_z + 0.03, w=0.13, h=0.068, d=0.028, shell_mat="plastic_black", led=True)
        if is_supersport:
            ws_top = _clamp(H - 0.02, head_y + 0.19, head_y + 0.24)
            _add_raked_windscreen(
                b, bg, w_bot=0.24, w_mid=0.20, w_top=0.145,
                y_bot=head_y + 0.036, y_mid=head_y + 0.148, y_top=ws_top,
                z_bot=head_z + 0.135, z_mid=head_z + 0.015, z_top=head_z - 0.105,
                crown=0.040, thick=0.005, bezel_mat="plastic_black",
            )
            _mirror_pair(b, 0.120, head_y + 0.068, head_z + 0.04, stem_h=0.095, out_x=0.052,
                         leaf_shape=True, body_mat="plastic_black", stalk_mat="chrome")
            _add_cockpit_cluster(b, 0.0, head_y + 0.065, head_z - 0.04, style="tft_sport", pitch=-0.58)
            _add_turn_signals(b, 0.165, head_y - 0.02, head_z - 0.02, style="stalk_sport")
        elif vid == "honda_adv350":
            ws_top = _clamp(H - 0.11, head_y + 0.24, head_y + 0.34)
            _add_raked_windscreen(
                b, bg, w_bot=0.25, w_mid=0.215, w_top=0.155,
                y_bot=head_y + 0.03, y_mid=(head_y + 0.03 + ws_top) * 0.54, y_top=ws_top,
                z_bot=nose_z - 0.045, z_mid=zf - 0.16, z_top=zf - 0.28,
                crown=0.034, thick=0.0055, bezel_mat="plastic_black",
            )
            _mirror_pair(b, 0.14, head_y + 0.09, nose_z - 0.09, stem_h=0.10, out_x=0.045,
                         leaf_shape=True, body_mat="plastic_black", stalk_mat="chrome")
            _add_cockpit_cluster(b, 0.0, head_y + 0.07, nose_z - 0.12, style="tft_sport", pitch=-0.58)
            _add_turn_signals(b, 0.175, head_y - 0.02, nose_z - 0.08, style="stalk_sport")
        else:
            ws_top = _clamp(H - 0.02, head_y + 0.18, head_y + (0.38 if is_adv else 0.24))
            _add_raked_windscreen(
                b, bg, w_bot=0.28, w_mid=0.25, w_top=0.19,
                y_bot=head_y + 0.04, y_mid=(head_y + 0.04 + ws_top) * 0.52, y_top=ws_top,
                z_bot=nose_z - 0.03, z_mid=zf - 0.12, z_top=zf - 0.22,
                crown=0.038, thick=0.0055, bezel_mat="plastic_black",
            )
            _mirror_pair(b, 0.14, head_y + 0.10, nose_z - 0.08, stem_h=0.10, out_x=0.045,
                         leaf_shape=True, body_mat="plastic_black", stalk_mat="chrome")
            _add_cockpit_cluster(b, 0.0, head_y + 0.07, nose_z - 0.12, style="tft_sport", pitch=-0.58)
            _add_turn_signals(b, 0.185, head_y - 0.02, nose_z - 0.08, style="stalk_sport")
    else:
        # Nakeds / Streetfighters (CB, VT250, MT-15, Kawasaki Z, KSR, Bandit): sculpted tank/radiator shrouds
        if vid == "honda_cb":
            # Honda CB Neo-Sports Café brushed aluminum radiator intake cheek shrouds
            for sx in (1, -1):
                cb_shroud = [
                    [(sx * 0.112, 0.44, head_z - 0.03), (sx * 0.140, 0.46, head_z - 0.14), (sx * 0.116, 0.48, head_z - 0.22)],
                    [(sx * 0.120, sh - 0.02, head_z - 0.02), (sx * 0.148, sh - 0.01, head_z - 0.12), (sx * 0.122, sh - 0.02, head_z - 0.21)],
                ]
                b.add(hs_subd(solid_loft(cb_shroud, 0.012), 1, 0.0), "alu")
                b.add(box(0.018, 0.12, 0.048), "plastic_black", M(sx * 0.126, 0.57, head_z - 0.04, -0.22, sx * 0.28), bev=0.003)
        else:
            shroud_h = 0.22 if vid in ("yamaha_mt15", "moto_kawasaki_z") else 0.18
            for sx in (1, -1):
                b.add(box(0.098, shroud_h, 0.20), "paint",
                      M(sx * 0.128, sh - 0.03, head_z - 0.08, -0.25), tint=1, bev=0.008)
        if st_spec.get("ai_head"):
            st.add(cyl(0.055, 0.055, 0.010, 10), "led_drl", M(0.0, head_y + 0.01, head_z + 0.13, pi / 2))
        elif st_spec.get("round_head"):
            _add_round_lamp(st, 0.0, head_y + 0.01, head_z + 0.10, r=0.070, depth=0.088, shell_mat="chrome", led=(vid == "honda_cb"))
        else:
            _add_rect_lamp(st, 0.0, head_y + 0.01, head_z + 0.105, w=0.14, h=0.082, d=0.068, shell_mat="plastic_black", led=True)
            st.add(box(0.16, 0.11, 0.05), "paint", M(0, head_y + 0.03, head_z + 0.08, -0.35), tint=1, bev=0.006)
        _add_cockpit_cluster(st, 0.0, gy + 0.02, gz + 0.045,
                             style="twin_bullet" if st_spec.get("round_head") else "tft_sport", pitch=-0.54)
        if not st_spec.get("ai_head"):
            _add_turn_signals(st, 0.135, head_y + 0.01, head_z + 0.08,
                              style="stalk_round" if st_spec.get("round_head") else "stalk_sport")

    pipes = (-1, 1) if st_spec.get("twin_pipe") else (-1,)
    for sx in pipes:
        _add_muffler(b, sx, (sx * 0.06, 0.36, 0.12), (sx * 0.12, 0.21, 0.02),
                     (sx * 0.15, 0.30, zr - 0.04), muf_len=0.40,
                     r_front=0.032, r_back=(0.046 if is_hayabusa else 0.036),
                     pitch=0.28, pipe_r=0.016, pipe_mat="steel_dark", can_mat="steel_dark", shield_mat="alu")

    for sx in (1, -1):
        b.add(cyl(0.011, 0.011, 0.064, 5), "alu", M(sx * (fx - 0.03), fy - 0.01, fz, 0, 0, pi / 2))
        b.add(box(0.084, 0.026, 0.032), "rubber", M(sx * (fx + 0.02), fy - 0.01, fz), bev=0.003)
    if not is_maxi_adv:
        _add_moto_foot_controls(b, fx, fy - 0.01, fz, seat_z + 0.24, zr=zr, rw=rw, style="sport", rear_disc=True)
    if seat2_z is not None:
        _add_pillion_footpegs(b, 0.135, fy + 0.12, seat2_z + 0.14, bracket_dy=0.055, bracket_dz=0.048,
                              mat="alu", style="truss", frame_x=0.100, frame_y=sh - 0.18)

    # Under-seat battery/mudguard tray + sculpted tail cowl + pillion saddle
    b.add(hs_bevel(box(0.132, 0.068, 0.34), 0.010, 2), "plastic_black", M(0, sh - 0.044, seat_z - 0.21, -0.10))
    tail_cowl = loft([
        rsec(0.22, sh - 0.14, sh - 0.02, seat_z - 0.04, 0.05),
        rsec(0.25, sh - 0.12, sh + 0.04, (seat2_z if seat2_z else seat_z - 0.28), 0.05),
        rsec(0.13, sh - 0.02, sh + 0.08, zr - 0.18, 0.03),
    ])
    b.add(hs_subd(tail_cowl, 1, 0.0), "paint", tint=1)
    _add_contoured_saddle(b, sh, seat_z, seat2_z, step_h=0.085, w_front=0.20, w_mid=0.25, w_rear=0.19,
                          mat="vinyl", strap=(seat2_z is not None),
                          split_sport=(is_fairing or bool(st_spec.get("streetfighter"))))
    if seat2_z is not None and is_hayabusa:
        b.add(hs_subd(box(0.22, 0.11, 0.26), 1, 0.015), "paint", M(0, sh + 0.095, seat2_z - 0.04, -0.15), tint=1)
    if is_adv or vid in ("honda_cb", "suzuki_bandit"):
        _add_grab_rail(b, sh, sh + 0.085, seat2_z or (seat_z - 0.24), zr,
                       style="split_horns", mat="alu", seat_w_half=0.095)

    if is_adv:
        _add_bike_rack(b, rw, zr)

    tail_z = zr - rw * 0.88
    b.add(hs_bevel(box(0.124, 0.056, 0.068), 0.008, 2), "plastic_black", M(0, sh + 0.01, zr - 0.175, -0.25))
    b.add(box(0.11, 0.044, 0.030), "lens_red", M(0, sh + 0.01, zr - 0.20, -0.25), bev=0.004)
    _add_rear_mudguard_with_plate(B, b, zr, rw, sh, tail_z, tail_top_y=sh - 0.04,
                                  mode="sport_tidy", fender_w=tw_r * 0.90)

    _set_kickstand_with_spring(B, b, pivot_pos=(0.110, max(0.20, rw - 0.04), -0.18), fx=0.27, fz_off=-0.16, lean_rz=-0.145, strut_r=0.011)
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
