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


def _coil_spring(A, mat, x, y0, z0, y1, z1, r=0.022, coils=4):
    """Compact stacked shock spring coils + central damper shaft."""
    A.add(sweep([(x, y0, z0), (x, y1, z1)], r * 0.40, 6), "steel_dark")
    dy, dz = y1 - y0, z1 - z0
    ang_x = atan2(-dz, dy)
    for k in range(coils):
        t = 0.18 + 0.64 * k / max(1, coils - 1)
        A.add(cyl(r, r, 0.011, 10), mat, M(x, y0 + dy * t, z0 + dz * t, ang_x))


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
        st_part.add(cyl(0.021, 0.021, 0.11, 10), "rubber", M(sx * gx, gy, gz, 0, 0, pi / 2))
        st_part.add(sweep([(sx * (gx - 0.05), gy - 0.008, gz + 0.03), (sx * (gx + 0.02), gy - 0.010, gz + 0.05)], 0.0055, 6), "alu")
    st_part.add(cyl(0.020, 0.016, 0.018, 12), "gold_leaf", M(0.11, gy + 0.025, gz + 0.015))
    if box_cargo or canopy:
        # Vintage left chrome rearview mirror (matches classic VN xichlo / Peugeot triporteur height)
        st_part.add(sweep([(gx - 0.05, gy + 0.015, gz + 0.01), (gx - 0.03, gy + 0.12, gz + 0.018)], 0.0045, 5), "chrome")
        st_part.add(cyl(0.036, 0.032, 0.012, 10), "chrome", M(gx - 0.03, gy + 0.135, gz + 0.02, pi / 2, -0.18, -0.08))

    b = B.part("body", ground=True)
    # Headtube lug & swan-neck under-frame uniting rear bicycle triangle with front axle
    b.add(cyl(0.023, 0.023, 0.16, 10), "paint", M(0.0, 0.71, head_z, -0.16), tint=1)
    bb = (0.0, 0.34, seat_z + 0.22)
    spine_mid = (0.0, 0.44, 0.06)
    for p, q in ((spine_mid, bb), (bb, (0.0, seat_y - 0.08, seat_z)),
                 (spine_mid, (0.0, 0.68, head_z)), ((0.0, 0.68, head_z), (0.0, seat_y - 0.08, seat_z))):
        b.add(sweep([p, q], 0.020, 10), "paint", tint=1)

    # Front axle, twin semi-elliptic leaf springs & curved front mudguards
    b.add(cyl(0.017, 0.017, wx * 2.0, 10), "steel_dark", M(0, rw, zf, 0, 0, pi / 2))
    spring_x = wx - 0.12
    for sx in (1, -1):
        b.add(sweep([(sx * spring_x, rw, zf - 0.22), (sx * spring_x, rw + 0.065, zf), (sx * spring_x, rw, zf + 0.22)], 0.012, 6), "steel_dark")
        b.add(sweep([(sx * spring_x, rw + 0.065, zf + 0.18), (sx * spring_x, 0.36, 0.12), spine_mid], 0.015, 8), "paint", tint=1)
        _fender_arc(b, sx * wx, rw, zf, rw + 0.026, rw + 0.048, 0.036, 0.35, 2.55, n=8, mat="chrome", tint=0)
        b.add(sweep([(sx * (wx - 0.032), rw, zf), (sx * wx, rw + rw + 0.03, zf)], 0.005, 5), "chrome")

    if box_cargo:
        # 1950s French Triporteur Peugeot wooden/steel front cargo crate
        z_box0, z_box1 = 0.04, zf + 0.28
        zc_b = 0.5 * (z_box0 + z_box1)
        blen = z_box1 - z_box0
        bw = wx * 1.48
        y0_b, y1_b = 0.40, 0.80
        # Steel chassis cradle + wooden slatted cargo walls & top lid
        b.add(box(bw, 0.035, blen), "steel_dark", M(0, y0_b, zc_b), flat=True)
        for sx in (1, -1):
            for kz in range(3):
                yp = y0_b + 0.08 + kz * 0.11
                b.add(box(0.024, 0.095, blen - 0.02), "wood_weathered", M(sx * (bw * 0.5 - 0.012), yp, zc_b), flat=True)
            b.add(box(0.030, y1_b - y0_b + 0.02, 0.032), "steel_dark", M(sx * (bw * 0.5 - 0.012), 0.5 * (y0_b + y1_b), z_box0 + 0.016), flat=True)
            b.add(box(0.030, y1_b - y0_b + 0.02, 0.032), "steel_dark", M(sx * (bw * 0.5 - 0.012), 0.5 * (y0_b + y1_b), z_box1 - 0.016), flat=True)
            b.add(box(0.032, 0.028, blen + 0.02), "paint", M(sx * (bw * 0.5 - 0.01), y1_b, zc_b), flat=True, tint=1)
        for zz in (z_box0 + 0.014, z_box1 - 0.014):
            for kz in range(3):
                yp = y0_b + 0.08 + kz * 0.11
                b.add(box(bw - 0.02, 0.095, 0.024), "wood_weathered", M(0, yp, zz), flat=True)
        # Hinged metal/wood lid slightly crowned + leather straps + chrome badge + front bumper & round lamp
        b.add(hs_bevel(box(bw + 0.01, 0.032, blen + 0.01), 0.008, 2), "paint", M(0, y1_b + 0.018, zc_b), tint=1)
        for sx in (1, -1):
            b.add(box(0.032, 0.042, 0.12), "leather_tan", M(sx * 0.18, y1_b + 0.02, z_box1 - 0.04), flat=True)
        b.add(sweep([(-0.28, 0.40, z_box1), (-0.26, 0.44, L * 0.5 - 0.02), (0.26, 0.44, L * 0.5 - 0.02), (0.28, 0.40, z_box1)], 0.013, 6), "steel_dark")
        b.add(cyl(0.048, 0.048, 0.055, 12), "chrome", M(0, 0.50, L * 0.5 - 0.04, pi / 2))
        b.add(sphere(0.042, 10, 6), "glass_lamp", M(0, 0.50, L * 0.5 - 0.01))
    else:
        # Classic Vietnamese Xích lô sculpted carriage tub + lower cushion + recessed footboard + tall folding striped canopy
        z_tub0, z_tub1 = 0.06, zf + 0.18
        zt_mid = 0.5 * (z_tub0 + z_tub1)
        tub_w = wx * 1.68
        y_tub_bot = rw + 0.04
        b.add(hs_subd(loft([rsec(tub_w, y_tub_bot, 0.54, z_tub0, 0.05), rsec(tub_w, y_tub_bot, 0.54, z_tub1, 0.05)]), 1, 0.010), "paint", tint=1)
        b.add(hs_bevel(box(tub_w + 0.02, 0.44, 0.060), 0.014, 2), "paint", M(0, 0.72, z_tub0 + 0.02, -0.18), tint=1)
        for sx in (1, -1):
            b.add(hs_bevel(box(0.042, 0.24, z_tub1 - z_tub0 - 0.06), 0.009, 2), "paint", M(sx * (tub_w * 0.5), 0.60, zt_mid), tint=1)
            b.add(sweep([(sx * (tub_w * 0.51), 0.74, z_tub0 + 0.06), (sx * (tub_w * 0.51), 0.74, z_tub1 - 0.18),
                         (sx * (tub_w * 0.51), 0.66, z_tub1 + 0.02)], 0.018, 8), "chrome")
            b.add(box(0.032, 0.040, 0.052), "lens_amber", M(sx * (tub_w * 0.52), 0.65, z_tub1 - 0.02), flat=True)
        # Tufted burgundy passenger cushion (top at y=0.50m -> head_top=1.31m) + backrest + forward stepped footboard
        b.add(hs_bevel(box(tub_w - 0.10, 0.085, 0.48), 0.020, 2), "#7a262c", M(0, 0.458, zt_mid - 0.04))
        b.add(hs_bevel(box(tub_w - 0.12, 0.40, 0.060), 0.016, 2), "#7a262c", M(0, 0.73, z_tub0 + 0.08, -0.18))
        for rx in (-0.22, -0.07, 0.07, 0.22):
            b.add(box(0.012, 0.34, 0.015), "#54181c", M(rx, 0.73, z_tub0 + 0.112, -0.18), flat=True)
        # Stepped footboard ahead of front axle at y=0.25m + side supports
        b.add(box(tub_w - 0.16, 0.028, 0.26), "wood_weathered", M(0, 0.25, z_tub1 + 0.12, -0.08), flat=True)
        for sx in (1, -1):
            b.add(sweep([(sx * (tub_w * 0.40), y_tub_bot + 0.02, z_tub1 - 0.04), (sx * (tub_w * 0.40), 0.25, z_tub1 + 0.20)], 0.013, 6), "paint", tint=1)
        # Front swan-neck carriage bumper bar + brass bullet lamp
        b.add(sweep([(-0.28, 0.25, z_tub1 + 0.22), (-0.22, 0.34, L * 0.5 - 0.03),
                     (0.22, 0.34, L * 0.5 - 0.03), (0.28, 0.25, z_tub1 + 0.22)], 0.014, 8), "paint", tint=1)
        b.add(cyl(0.044, 0.044, 0.042, 12), "gold_leaf", M(0, 0.38, L * 0.5 - 0.04, pi / 2))
        b.add(sphere(0.038, 10, 6), "glass_lamp", M(0, 0.38, L * 0.5 - 0.015))
        B.anchors["seat2"] = (0.0, 0.50, zt_mid - 0.06)

        if canopy:
            # Iconic Hanoi/Saigon striped green & cream folding canopy raised cleanly (>=12cm headroom above head_top=1.31m)
            can_peak = max(H + 0.06, 1.44)
            h_can_base = can_peak - 0.28
            n_stripes = 7
            z_can_b, z_can_m, z_can_f = z_tub0 + 0.02, zt_mid - 0.06, zt_mid + 0.22
            for si in range(n_stripes):
                a0, a1 = pi * si / n_stripes, pi * (si + 1) / n_stripes
                s_grid = []
                for k in range(3):
                    a = a0 + (a1 - a0) * k / 2
                    s_grid.append([
                        ((tub_w * 0.52) * cos(a), h_can_base + 0.275 * sin(a), z_can_b),
                        ((tub_w * 0.52) * cos(a), h_can_base + 0.015 + 0.275 * sin(a), z_can_m),
                        ((tub_w * 0.52) * cos(a), h_can_base + 0.030 + 0.275 * sin(a), z_can_f),
                    ])
                b.add(solid_loft(s_grid, 0.008), "#265341" if si % 2 == 0 else "#ede7d5")
            b.add(sweep([((tub_w * 0.525) * cos(a), h_can_base + 0.01 + 0.28 * sin(a), z_can_f)
                         for a in [i * pi / 12 for i in range(13)]], 0.012, 6), "#ede7d5")
            for bz, dy_z in ((z_can_b + 0.02, 0.0), (z_can_m, 0.015), (z_can_f - 0.03, 0.025)):
                b.add(sweep([((tub_w * 0.50) * cos(a), h_can_base + dy_z + 0.265 * sin(a), bz)
                             for a in [i * pi / 12 for i in range(13)]], 0.009, 6), "chrome")
            for sx in (1, -1):
                b.add(sweep([(sx * (tub_w * 0.51), 0.72, z_tub1 - 0.14), (sx * (tub_w * 0.50), h_can_base + 0.025, z_can_f - 0.03)], 0.009, 6), "chrome")
                b.add(sweep([(sx * (tub_w * 0.51), 0.72, z_tub0 + 0.06), (sx * (tub_w * 0.50), h_can_base, z_can_b + 0.02)], 0.009, 6), "chrome")

    # Rear triangle stays, mudguard, sprung leather saddle, rack, taillight & rear plate
    for sx in (1, -1):
        b.add(sweep([(sx * 0.040, bb[1], bb[2]), (sx * 0.055, rw, zr)], 0.013, 8), "paint", tint=1)
        b.add(sweep([(sx * 0.032, seat_y - 0.08, seat_z), (sx * 0.055, rw, zr)], 0.011, 8), "paint", tint=1)
    _fender_arc(b, 0.0, rw, zr, rw + 0.026, rw + 0.050, 0.042, 0.35, 2.55, n=10, mat="paint", tint=1)
    b.add(cyl(0.013, 0.013, 0.09, 8), "chrome", M(0, seat_y - 0.05, seat_z + 0.01))
    b.add(hs_subd(loft([rsec(0.13, seat_y - 0.04, seat_y, seat_z + 0.10, 0.02),
                        rsec(0.22, seat_y - 0.04, seat_y, seat_z - 0.11, 0.03)]), 1, 0.008), "leather_tan")
    for sx in (1, -1):
        _coil_spring(b, "chrome", sx * 0.052, seat_y - 0.06, seat_z - 0.07, seat_y - 0.02, seat_z - 0.07, r=0.015, coils=3)
    # Rear luggage rack over rear wheel
    for sx in (1, -1):
        b.add(sweep([(sx * 0.085, rw * 2 + 0.05, zr - 0.15), (sx * 0.085, rw * 2 + 0.05, zr + 0.16)], 0.007, 6), "chrome")
        b.add(sweep([(sx * 0.085, rw * 2 + 0.04, zr - 0.12), (sx * 0.055, rw, zr)], 0.006, 6), "chrome")
    b.add(box(0.17, 0.012, 0.28), "chrome", M(0, rw * 2 + 0.05, zr + 0.01), flat=True)

    if pedals:
        # Working crankset + opposing crank arms + counter-rotating pedals + drive chain
        fx = 0.145
        dy0, dz0 = 0.042, 0.145
        arm_r = hypot(dy0, dz0)
        crank_a = Asset(f"{B.vid}_crank", B.vid, ground=False, pbr=True)
        crank_a.add(cyl(0.070, 0.070, 0.010, 18), "alu", M(0.055, 0, 0, 0, 0, pi / 2))
        crank_a.add(cyl(0.015, 0.015, 2 * fx + 0.02, 8), "steel", M(0, 0, 0, 0, 0, pi / 2))
        crank_a.add(sweep([(fx, 0, 0), (fx, dy0, dz0)], 0.010, 6), "alu")
        crank_a.add(sweep([(-fx, 0, 0), (-fx, -dy0, -dz0)], 0.010, 6), "alu")
        ped_l = Asset(f"{B.vid}_pedal_L", B.vid, ground=False, pbr=True)
        ped_l.add(hs_bevel(box(0.086, 0.022, 0.092), 0.004, 2), "rubber", M(0.015, 0, 0))
        ped_l.add(cyl(0.006, 0.006, 0.036, 6), "steel", M(-0.012, 0, 0, 0, 0, pi / 2))
        ped_r = Asset(f"{B.vid}_pedal_R", B.vid, ground=False, pbr=True)
        ped_r.add(hs_bevel(box(0.086, 0.022, 0.092), 0.004, 2), "rubber", M(-0.015, 0, 0))
        ped_r.add(cyl(0.006, 0.006, 0.036, 6), "steel", M(0.012, 0, 0, 0, 0, pi / 2))
        B.set_crank(bb, arm_r, {"L": (fx + 0.02, dy0, dz0), "R": (-(fx + 0.02), -dy0, -dz0)}, crank_a, ped_l, ped_r)
        b.add(cyl(0.028, 0.028, 0.012, 12), "steel", M(0.055, rw, zr, 0, 0, pi / 2))
        b.add(sweep([(0.055, bb[1] + 0.06, bb[2]), (0.055, rw + 0.024, zr)], 0.005, 6), "steel_dark")
        b.add(sweep([(0.055, bb[1] - 0.06, bb[2]), (0.055, rw - 0.024, zr)], 0.005, 6), "steel_dark")
        B.anchors["foot_l"] = (fx + 0.02, bb[1] + dy0, bb[2] + dz0)
        B.anchors["foot_r"] = (-(fx + 0.02), bb[1] - dy0, bb[2] - dz0)
    else:
        # Motorized xích lô máy: compact engine block, cooling fins, exhaust pipe, fuel tank & footpegs
        if has_engine:
            b.add(hs_bevel(box(0.20, 0.16, 0.22), 0.016, 2), "alu", M(0, bb[1] - 0.02, bb[2] + 0.02))
            for kf in range(4):
                b.add(box(0.14, 0.012, 0.12), "steel_dark", M(0, bb[1] + 0.06 + kf * 0.018, bb[2] + 0.04), flat=True)
            b.add(sweep([(-0.09, bb[1], bb[2]), (-0.13, 0.22, zr + 0.15)], 0.015, 8), "chrome")
            b.add(cyl(0.032, 0.036, 0.36, 12), "chrome", M(-0.135, 0.25, zr - 0.02, pi / 2 - 0.06))
            b.add(hs_subd(box(0.16, 0.13, 0.26), 1, 0.015), "paint", M(0, 0.66, head_z - 0.18), tint=1)
        for sx in (1, -1):
            b.add(cyl(0.011, 0.011, 0.06, 6), "steel", M(sx * 0.14, seat_y - 0.40, seat_z + 0.35, 0, 0, pi / 2))
            b.add(hs_bevel(box(0.09, 0.026, 0.038), 0.005, 2), "rubber", M(sx * 0.175, seat_y - 0.40, seat_z + 0.35))
        B.anchors["foot_l"] = (0.17, seat_y - 0.40, seat_z + 0.35)
        B.anchors["foot_r"] = (-0.17, seat_y - 0.40, seat_z + 0.35)

    B.anchors["seat"] = S
    B.anchors["grip_l"] = (gx, gy, gz)
    B.anchors["grip_r"] = (-gx, gy, gz)

    # Rear taillight & license plate
    pz_r = min(-L * 0.5 + 0.015, zr - rw - 0.02)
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

    # Front fork & curved painted mudguard under steer pivot
    st_part = B.part("steer")
    st_part.add(sweep([(0.055, rw, zf), (0.055, rw + 0.36, zf - 0.09)], 0.020, 8), "alu")
    st_part.add(sweep([(-0.055, rw, zf), (-0.055, rw + 0.36, zf - 0.09)], 0.020, 8), "alu")
    _fender_arc(st_part, 0.0, rw, zf, rw + 0.035, rw + 0.068, 0.085, 0.25, 2.35, n=8, mat="paint", tint=1)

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
    upper_col = "paint" if open_cab else "#ebe5d6"
    upper_tint = 1 if open_cab else 0

    # Sculpted rounded Lambretta/Piaggio legshield nose cowl OUTSIDE hollow footwell (z_fw_wall = z_cab_f + 0.08)
    z_fw_wall = z_cab_f + 0.08
    nose_secs = [
        rsec(cab_w * 0.76, y_floor - 0.04, y_belt - 0.06, L * 0.5 - 0.02, 0.16),
        rsec(cab_w * 0.96, y_floor - 0.03, y_belt + 0.02, z_fw_wall + 0.10, 0.20),
        rsec(cab_w, y_floor - 0.02, y_belt + 0.03, z_fw_wall, 0.16),
    ]
    b.add(hs_subd(loft(nose_secs), 1, 0.010), "paint", tint=1)
    # Curved wrap-around front cheek wings framing the hollow cab footwell back to A-pillars
    for sx in (1, -1):
        cheek_grid = [
            [(sx * (cab_w * 0.44), y_floor, z_fw_wall + 0.02), (sx * (cab_w * 0.48), y_floor, z_cab_f - 0.14)],
            [(sx * (cab_w * 0.49), y_belt - 0.12, z_fw_wall + 0.02), (sx * (cab_w * 0.49), y_belt - 0.08, z_cab_f - 0.14)],
            [(sx * (cab_w * 0.47), y_belt + 0.03, z_fw_wall), (sx * (cab_w * 0.47), y_belt + 0.03, z_cab_f - 0.14)],
        ]
        b.add(solid_loft(cheek_grid, 0.032), "paint", tint=1)
    # Front bumper bar & classic round headlamp + horn grille crest
    b.add(hs_bevel(box(cab_w * 0.62, 0.055, 0.06), 0.012, 2), "chrome" if not open_cab else "plastic_black", M(0, y_floor + 0.04, L * 0.5 - 0.02))
    if open_cab:
        for sx in (1, -1):
            b.add(cyl(0.052, 0.056, 0.045, 12), "chrome", M(sx * 0.24, y_belt - 0.08, L * 0.5 - 0.04, pi / 2))
            b.add(sphere(0.045, 10, 6), "glass_lamp", M(sx * 0.24, y_belt - 0.08, L * 0.5 - 0.02))
    else:
        b.add(cyl(0.062, 0.066, 0.05, 14), "chrome", M(0, y_belt - 0.06, L * 0.5 - 0.03, pi / 2))
        b.add(sphere(0.054, 10, 6), "glass_lamp", M(0, y_belt - 0.06, L * 0.5 - 0.008))
        b.add(hs_bevel(box(0.14, 0.15, 0.026), 0.006, 2), "alu", M(0, y_belt - 0.22, L * 0.5 - 0.02))
        for k in range(3):
            b.add(box(0.012, 0.12, 0.014), "chrome", M(-0.036 + k * 0.036, y_belt - 0.22, L * 0.5 - 0.006), flat=True)
    for sx in (1, -1):
        b.add(box(0.052, 0.045, 0.034), "lens_amber", M(sx * (cab_w * 0.34), y_belt - 0.04, L * 0.5 - 0.06, 0, sx * 0.28), flat=True)

    # Curved upper cab windshield frame, A/B pillars, and domed cab roof (leaving OPEN door apertures!)
    y_cab_top = H - 0.06 if open_cab else H - 0.03 if flat_bed else H - 0.10
    z_ws_bot = z_fw_wall - 0.04
    z_ws_top = z_fw_wall - 0.22
    b.add(hs_subd(loft([
        rsec(cab_w * 0.88, y_belt - 0.01, y_belt + 0.055, z_ws_bot + 0.04, 0.08),
        rsec(cab_w * 0.94, y_belt - 0.01, y_belt + 0.055, z_ws_bot - 0.04, 0.06),
    ]), 1, 0.006), upper_col, tint=upper_tint)
    for sx in (1, -1):
        b.add(sweep([(sx * cab_w * 0.45, y_belt + 0.03, z_ws_bot), (sx * cab_w * 0.42, y_cab_top - 0.04, z_ws_top)], 0.026, 8), upper_col, tint=upper_tint)
        b.add(hs_bevel(box(0.052, y_cab_top - y_floor, 0.062), 0.010, 2), upper_col, M(sx * (cab_w * 0.46), 0.5 * (y_cab_top + y_floor), z_cab_b + 0.03), tint=upper_tint)
        # Cab door sill step
        b.add(box(0.08, 0.045, z_ws_bot - z_cab_b - 0.08), "paint", M(sx * (cab_w * 0.46), y_floor + 0.01, 0.5 * (z_ws_bot + z_cab_b) - 0.04), flat=True, tint=1)

    # Curved wrap windshield glass + wiper + rear cab bulkhead wall & rear cab window
    ws_grid = [[(wx, y_belt + 0.05, z_ws_bot + 0.02 - 0.06 * (wx * wx)), (wx * 0.94, y_cab_top - 0.05, z_ws_top + 0.02 - 0.06 * (wx * wx))]
               for wx in (-cab_w * 0.42, -cab_w * 0.14, cab_w * 0.14, cab_w * 0.42)]
    g.add(solid_loft(ws_grid, 0.012), "glass")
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

    # Rear cab bulkhead below cab window (and rear window frame)
    b.add(box(cab_w * 0.94, y_belt - y_floor, 0.055), "paint", M(0, 0.5 * (y_belt + y_floor), z_cab_b), flat=True, tint=1)
    if not open_cab:
        b.add(box(cab_w * 0.92, 0.06, 0.055), upper_col, M(0, y_cab_top - 0.06, z_cab_b), flat=True, tint=upper_tint)
        g.add(box(cab_w * 0.72, y_cab_top - y_belt - 0.10, 0.018), "glass", M(0, 0.5 * (y_cab_top + y_belt) - 0.02, z_cab_b))

    # Openable half-doors on Xe Lam & Vespa Apé (`door_fl`, `door_fr`)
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
            # Upper window frame + clear side door glass
            win_h = y_cab_top - y_belt - 0.08
            dp.add(box(0.026, win_h, 0.032), upper_col, M(sx * (cab_w * 0.46), y_belt + win_h * 0.5, z_dh_b + 0.016), flat=True, tint=upper_tint)
            dp.add(box(0.026, 0.032, d_len * 0.76), upper_col, M(sx * (cab_w * 0.46), y_cab_top - 0.06, d_zc - 0.04), flat=True, tint=upper_tint)
            dh.glass().add(box(0.014, win_h - 0.04, d_len * 0.72), "glass", M(sx * (cab_w * 0.46), y_belt + win_h * 0.48, d_zc - 0.03))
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
    intr.add(hs_bevel(box(cab_w * 0.74, 0.14, 0.14), 0.02, 2), "plastic_black", M(0, y_belt - 0.04, z_ws_bot - 0.02))
    intr.add(cyl(0.042, 0.042, 0.02, 12), "alu", M(0, y_belt + 0.01, z_ws_bot - 0.09, pi / 2 - 0.4))
    intr.add(sweep([(0.12, y_floor + 0.02, z_ws_bot - 0.20), (0.14, y_floor + 0.28, z_ws_bot - 0.24)], 0.009, 6), "steel_dark")
    seat_y = y_floor + 0.18
    seat_z = z_cab_b + 0.22
    intr.add(hs_bevel(box(0.46, 0.095, 0.40), 0.02, 2), "vinyl", M(0, seat_y - 0.04, seat_z))
    intr.add(hs_bevel(box(0.44, 0.46, 0.085), 0.018, 2), "vinyl", M(0, seat_y + 0.21, seat_z - 0.17, -0.08))
    B.anchors["seat"] = (0.0, seat_y, seat_z)
    wc = CAR["wheel_c"]
    _add_steering_wheel(B, (0.0, seat_y + wc[1], seat_z + wc[2]), tilt=-0.52, r=0.145, handlebar_style=not open_cab)

    # Underbody chassis frame, rear differential axle, leaf springs, muffler & under-bed spare tire
    for sx in (1, -1):
        b.add(box(0.048, 0.065, L * 0.72), "steel_dark", M(sx * 0.26, rw + 0.12, zr + 0.45), flat=True)
        for li in range(3):
            b.add(box(0.042, 0.012, 0.56 - li * 0.10), "steel_dark", M(sx * 0.36, rw + 0.065 - li * 0.014, zr), flat=True)
    b.add(cyl(0.032, 0.032, (w_rear_x - 0.05) * 2, 10), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
    b.add(sphere(0.072, 10, 6), "steel_dark", M(0, rw, zr))
    b.add(cyl(0.042, 0.042, 0.36, 10), "steel", M(-0.18, rw + 0.06, zr + 0.26, pi / 2))
    b.add(cyl(rw * 0.85, rw * 0.85, 0.09, 14), "tyre", M(0, rw + 0.04, zr))

    # Rear cargo/passenger bed + canopy + tailgate
    bed_w = Wd - 0.04
    bed_len = z_bed0 - z_bed1
    bed_zc = 0.5 * (z_bed0 + z_bed1)
    y_bed = y_floor + 0.06
    b.add(box(bed_w, 0.055, bed_len), "steel_dark", M(0, y_bed - 0.025, bed_zc), flat=True)
    for k in range(5):
        px = (-0.40 + k * 0.20) * bed_w
        b.add(box(bed_w * 0.17, 0.018, bed_len - 0.06), "wood_weathered", M(px, y_bed + 0.01, bed_zc), flat=True)
    # Rear wheel arches in bed side skirts
    side_h = 0.34 if flat_bed else 0.40
    for sx in (1, -1):
        b.add(hs_bevel(box(0.038, side_h, bed_len), 0.006, 2), "paint", M(sx * (bed_w * 0.5 - 0.02), y_bed + side_h * 0.5, bed_zc), tint=1)
        b.add(box(0.028, 0.055, 0.42), "rubber", M(sx * (bed_w * 0.5 + 0.006), rw + rw + 0.04, zr), flat=True)
    b.add(box(bed_w, side_h + 0.04, 0.036), "paint", M(0, y_bed + side_h * 0.5, z_bed0), flat=True, tint=1)

    if flat_bed:
        # Vespa Apé cargo rack + lower rear bed passenger bench (`seat2` at y_bed + 0.29 -> head_top=1.47m < 1.56m roof)
        b.add(sweep([(-bed_w * 0.44, y_bed + side_h, z_bed0), (-bed_w * 0.44, y_cab_top - 0.10, z_bed0),
                     (bed_w * 0.44, y_cab_top - 0.10, z_bed0), (bed_w * 0.44, y_bed + side_h, z_bed0)], 0.016, 6), "steel_dark")
        bench_z = zr - 0.08
        b.add(box(0.42, 0.22, 0.32), "steel_dark", M(0, y_bed + 0.11, bench_z), flat=True)
        b.add(hs_bevel(box(0.48, 0.085, 0.38), 0.018, 2), "vinyl", M(0, y_bed + 0.25, bench_z))
        B.anchors["seat2"] = (0.0, y_bed + 0.29, bench_z)
    elif open_cab:
        # Tuk-Tuk forward-facing rear 2-passenger bench (`seat2`/`seat3` at y_bed + 0.29 -> 15+cm headroom) + canopy
        b.add(box(bed_w - 0.18, 0.21, 0.38), "steel_dark", M(0, y_bed + 0.105, zr - 0.08), flat=True)
        b.add(hs_bevel(box(bed_w - 0.14, 0.095, 0.42), 0.020, 2), "vinyl", M(0, y_bed + 0.245, zr - 0.08))
        b.add(hs_bevel(box(bed_w - 0.16, 0.38, 0.075), 0.018, 2), "vinyl", M(0, y_bed + 0.47, zr - 0.29, -0.14))
        b.add(box(bed_w, 0.38, 0.04), "paint", M(0, y_bed + 0.21, z_bed1), flat=True, tint=1)
        B.anchors["seat2"] = (0.25, y_bed + 0.29, zr - 0.08)
        B.anchors["seat3"] = (-0.25, y_bed + 0.29, zr - 0.08)
        # Canopy supports & multi-ribbed Tuk-Tuk roof up to H
        for sx in (1, -1):
            for pz in (z_bed0 - 0.08, z_bed1 + 0.08):
                b.add(cyl(0.016, 0.016, H - y_bed - 0.34, 8), "chrome", M(sx * (bed_w * 0.46), 0.5 * (H + y_bed + 0.28), pz))
        can_secs = [rsec(bed_w * 0.96, H - 0.09, H, zz, 0.09) for zz in (z_bed1 - 0.04, bed_zc, z_bed0 + 0.04)]
        b.add(hs_subd(loft(can_secs), 1, 0.010), "paint", tint=1)
        b.add(hs_bevel(box(bed_w * 0.88, 0.04, 0.14), 0.01, 2), "chrome", M(0, y_floor - 0.07, z_bed1 - 0.05))
    else:
        # Xe Lam Lambretta U-bench + forward-facing rear passenger cushions (`seat2`/`seat3` at y=0.67m, raised canopy H_can=1.66m -> 14cm headroom)
        H_can = max(H + 0.04, 1.66)
        seat_p_y = y_bed + 0.29
        seat_p_z = zr - 0.12
        for sx in (1, -1):
            b.add(box(0.24, 0.21, bed_len - 0.22), "steel_dark", M(sx * (bed_w * 0.38), y_bed + 0.105, bed_zc), flat=True)
            b.add(hs_bevel(box(0.26, 0.075, bed_len - 0.18), 0.016, 2), "vinyl", M(sx * (bed_w * 0.38), y_bed + 0.245, bed_zc))
            b.add(hs_bevel(box(0.06, 0.24, bed_len - 0.22), 0.012, 2), "vinyl", M(sx * (bed_w * 0.47), y_bed + 0.44, bed_zc))
            for pz in (z_bed0 - 0.05, bed_zc, z_bed1 + 0.05):
                b.add(cyl(0.015, 0.015, H_can - y_bed - 0.32, 8), upper_col, M(sx * (bed_w * 0.47), 0.5 * (H_can + y_bed + 0.24), pz))
            b.add(box(0.032, 0.13, bed_len - 0.06), upper_col, M(sx * (bed_w * 0.47), y_bed + 0.56, bed_zc), flat=True)
        # Forward-facing dual passenger cushions & rear backrests so seat2/seat3 (+Z forward) sit comfortably clear of bulkhead & sides
        for sx in (1, -1):
            b.add(box(0.38, 0.21, 0.36), "steel_dark", M(sx * 0.25, y_bed + 0.105, seat_p_z), flat=True)
            b.add(hs_bevel(box(0.40, 0.08, 0.38), 0.018, 2), "vinyl", M(sx * 0.25, seat_p_y - 0.038, seat_p_z))
            b.add(hs_bevel(box(0.38, 0.36, 0.075), 0.016, 2), "vinyl", M(sx * 0.25, seat_p_y + 0.19, seat_p_z - 0.19, -0.10))
        # Arched canopy roof & striped valance
        roof_secs = [rsec(bed_w * 0.98, H_can - 0.075, H_can, zz, 0.11) for zz in (z_bed1 - 0.04, bed_zc, z_bed0 + 0.04)]
        b.add(hs_subd(loft(roof_secs), 1, 0.010), upper_col)
        for sx in (1, -1):
            for k in range(7):
                zz = z_bed1 + 0.08 + k * (bed_len - 0.16) / 6
                b.add(box(0.022, 0.09, (bed_len - 0.16) / 7), "paint" if k % 2 == 0 else "#ebe5d6",
                      M(sx * (bed_w * 0.49), H_can - 0.10, zz), flat=True, tint=(1 if k % 2 == 0 else 0))
        # Rear boarding footstep
        b.add(box(bed_w * 0.62, 0.028, 0.18), "steel_dark", M(0, y_floor - 0.08, -L * 0.5 + 0.04), flat=True)
        B.anchors["seat2"] = (0.25, seat_p_y, seat_p_z)
        B.anchors["seat3"] = (-0.25, seat_p_y, seat_p_z)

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

    # Moto front fork, rubber gaiters, gauges, headlamp, handlebars & mirrors
    st_part = B.part("steer")
    st_part.add(sweep([(-gx - 0.02, gy, gz), (-gx * 0.45, gy + 0.01, gz + 0.02), (0, gy - 0.01, gz + 0.03),
                       (gx * 0.45, gy + 0.01, gz + 0.02), (gx + 0.02, gy, gz)], 0.015, 10), "chrome")
    for sx in (1, -1):
        st_part.add(cyl(0.023, 0.023, 0.115, 10), "rubber", M(sx * gx, gy, gz, 0, 0, pi / 2))
        st_part.add(sweep([(sx * 0.072, rw, zf), (sx * 0.072, gy - 0.08, gz + 0.10)], 0.022, 10), "chrome")
        st_part.add(cyl(0.028, 0.028, 0.18, 10), "rubber", M(sx * 0.072, rw + 0.22, zf - 0.08, rake))
        st_part.add(sweep([(sx * (gx - 0.05), gy + 0.02, gz + 0.02), (sx * (gx + 0.04), gy + 0.18, gz + 0.03)], 0.0055, 6), "steel_dark")
        st_part.add(hs_bevel(box(0.095, 0.062, 0.028), 0.006, 2), "plastic_black", M(sx * (gx + 0.05), gy + 0.20, gz + 0.03))
        st_part.add(box(0.046, 0.052, 0.024), "lens_amber", M(sx * 0.11, gy - 0.04, gz + 0.15, -0.15, sx * 0.2), flat=True)
    # Square moto headlamp housing + twin speedo gauges + front fender
    st_part.add(hs_bevel(box(0.18, 0.11, 0.09), 0.012, 2), "plastic_black", M(0, gy - 0.04, gz + 0.13, -0.14))
    st_part.add(box(0.145, 0.082, 0.022), "glass_lamp", M(0, gy - 0.04, gz + 0.175, -0.14), flat=True)
    for sx in (1, -1):
        st_part.add(cyl(0.032, 0.032, 0.028, 10), "chrome", M(sx * 0.042, gy + 0.04, gz + 0.08, -0.4))
    _fender_arc(st_part, 0.0, rw, zf, rw + 0.038, rw + 0.066, 0.064, 0.42, 2.38, n=7, mat="paint", tint=1)

    b = B.part("body", ground=True)
    # Moto backbone, leg-shield mud aprons, teardrop tank, vertical engine, exhaust & saddle
    b.add(sweep([(0, 0.84, zf - 0.31), (0, 0.50, S[2] + 0.22), (0, 0.42, S[2]), (0, S[1] - 0.08, S[2] - 0.18)], 0.040, 10), "paint", tint=1)
    for sx in (1, -1):
        b.add(hs_bevel(box(0.16, 0.34, 0.045), 0.01, 2), "paint", M(sx * 0.18, 0.62, zf - 0.38, 0, sx * 0.15), tint=1)
    tank = loft([rsec(0.18, 0.66, 0.78, S[2] + 0.10, 0.04), rsec(0.28, 0.68, 0.86, S[2] + 0.32, 0.07), rsec(0.18, 0.72, 0.86, S[2] + 0.52, 0.05)])
    b.add(hs_subd(tank, 1, 0.008), "paint", tint=1)
    b.add(hs_bevel(box(0.22, 0.22, 0.24), 0.018, 2), "alu", M(0, 0.36, S[2] + 0.26))
    for k in range(5):
        b.add(box(0.15, 0.012, 0.14), "steel_dark", M(0, 0.49 + k * 0.020, S[2] + 0.28), flat=True)
    b.add(cyl(0.034, 0.030, 0.44, 12), "chrome", M(-0.15, 0.26, S[2] - 0.10, pi / 2 - 0.05))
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
        b.add(box(0.050, 0.065, bed_len), "steel_dark", M(sx * 0.33, 0.42, bed_zc), flat=True)
        for li in range(3):
            b.add(box(0.042, 0.012, 0.56 - li * 0.10), "steel_dark", M(sx * 0.33, rw + 0.055 - li * 0.014, zr), flat=True)
        _coil_spring(b, "chrome", sx * 0.37, rw + 0.02, zr - 0.04, 0.46, zr - 0.04, r=0.024, coils=4)
        rf_pts = [(sx * w_rear_x, rw + sin(a) * (rw + 0.052), zr + cos(a) * (rw + 0.052)) for a in [0.45 + 2.24 * k / 10 for k in range(11)]]
        b.add(sweep(rf_pts, 0.074, 8, scale_y=0.22), "steel_dark")
    b.add(cyl(0.024, 0.024, (S[2] + 0.12) - zr, 8), "steel_dark", M(0, rw + 0.04, 0.5 * (S[2] + 0.12 + zr), pi / 2))
    b.add(cyl(0.034, 0.034, w_rear_x * 1.85, 10), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
    b.add(sphere(0.078, 10, 6), "steel_dark", M(0, rw, zr))

    # Crisp drop-side steel cargo bed with vertical stake ribs, top rails & tall front headache rack
    y_bed = 0.49
    b.add(box(bed_w, 0.055, bed_len), "steel_dark", M(0, y_bed, bed_zc), flat=True)
    for k in range(5):
        px = (-0.38 + k * 0.19) * bed_w
        b.add(box(bed_w * 0.16, 0.020, bed_len - 0.06), "wood_weathered", M(px, y_bed + 0.032, bed_zc), flat=True)
    side_h = 0.28
    for sx in (1, -1):
        b.add(box(0.032, side_h, bed_len), "paint", M(sx * (bed_w * 0.5 - 0.016), y_bed + side_h * 0.5 + 0.02, bed_zc), flat=True, tint=1)
        b.add(box(0.042, 0.028, bed_len + 0.02), "paint", M(sx * (bed_w * 0.5 - 0.012), y_bed + side_h + 0.14, bed_zc), flat=True, tint=1)
        for kz in range(4):
            pz = z_bed1 + 0.04 + kz * (bed_len - 0.08) / 3
            b.add(box(0.046, side_h + 0.16, 0.034), "paint", M(sx * (bed_w * 0.5 - 0.012), y_bed + (side_h + 0.14) * 0.5, pz), flat=True, tint=1)
    # Front bulkhead & headache rack rising cleanly to H with padded rider backrest
    b.add(box(bed_w, side_h + 0.06, 0.036), "paint", M(0, y_bed + side_h * 0.5 + 0.03, z_bed0), flat=True, tint=1)
    b.add(sweep([(-bed_w * 0.46, y_bed + side_h, z_bed0), (-bed_w * 0.44, H - 0.02, z_bed0),
                 (bed_w * 0.44, H - 0.02, z_bed0), (bed_w * 0.46, y_bed + side_h, z_bed0)], 0.020, 8), "paint", tint=1)
    b.add(hs_bevel(box(0.24, 0.36, 0.06), 0.012, 2), "vinyl", M(0, 1.06, z_bed0 + 0.03))

    # Openable drop rear tailgate (`trunk`)
    th = B.add_trunk("trunk", hinge_pos=(0.0, y_bed + 0.02, z_bed1), open_axis="x", open_angle=-1.48, kind="tailgate")
    tp = th.part()
    tp.add(box(bed_w - 0.04, side_h, 0.034), "paint", M(0, y_bed + side_h * 0.5 + 0.02, z_bed1), flat=True, tint=1)
    tp.add(box(bed_w - 0.02, 0.028, 0.044), "steel_dark", M(0, y_bed + side_h + 0.02, z_bed1), flat=True)
    tp.add(box(0.16, 0.022, 0.020), "chrome", M(0, y_bed + side_h - 0.06, z_bed1 - 0.02), flat=True)

    _add_rear_lamps(b, 0.0, y_bed - 0.04, z_bed1 - 0.02, span_x=bed_w * 0.34)
    b.add(box(0.205, 0.155, 0.015), "plastic_black", M(0, y_bed - 0.06, z_bed1 - 0.018), flat=True)
    B.plate("R", (0.0, y_bed - 0.06, z_bed1 - 0.030), rot=(0.0, pi, 0.0), size=(0.19, 0.14))

    # Raised 0.36 m wooden cargo seat box inside bed (`seat2`) so passenger feet rest cleanly on y_bed + 0.01 m
    b.add(hs_bevel(box(0.50, 0.36, 0.34), 0.015, 2), "wood", M(0, y_bed + 0.19, bed_zc - 0.10))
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
